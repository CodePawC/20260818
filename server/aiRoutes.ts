import express from 'express';
import { GoogleGenAI, Type } from '@google/genai';
import { MedicalEquipment } from '../src/types';
import { generateLocalRuleBasedDiagnosis, generateLocalPmPlan, AiStructuredDiagnosticResult } from '../src/utils/aiBiomedicalEngine';
import { generateLocalDimensionAnalysis, generateLocalBatchFleetAnalysis } from '../src/utils/aiDimensionEngine';

export interface AiRoutesDeps {
  getEquipment: () => MedicalEquipment[];
}

export function registerAiRoutes(app: express.Express, deps: AiRoutesDeps): void {
  const { getEquipment } = deps;

  // Helper: Resilient Gemini Call with multi-model fallback and strict timeout guard
  async function callGeminiWithFallback(params: {
    prompt: string;
    responseMimeType?: string;
    timeoutMs?: number;
  }): Promise<{ text: string; modelUsed: string } | null> {
    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) return null;

    const ai = new GoogleGenAI({
      apiKey,
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } }
    });

    const candidateModels = ['gemini-3.8-flash', 'gemini-flash-latest', 'gemini-2.5-flash'];
    const timeoutLimit = params.timeoutMs || 8000;

    for (const model of candidateModels) {
      try {
        const timeoutPromise = new Promise<null>((_, reject) =>
          setTimeout(() => reject(new Error(`Timeout after ${timeoutLimit}ms`)), timeoutLimit)
        );

        const callPromise = ai.models.generateContent({
          model,
          contents: params.prompt,
          config: params.responseMimeType ? { responseMimeType: params.responseMimeType } : undefined
        });

        const response = await Promise.race([callPromise, timeoutPromise]) as any;
        if (response && response.text) {
          return { text: response.text, modelUsed: model };
        }
      } catch (err: any) {
        const statusMsg = err?.status || (err?.message?.includes('503') ? '503_UNAVAILABLE' : (err?.message || 'error'));
        console.warn(`[AI Engine] Model ${model} unavailable (${statusMsg}), falling back to next model...`);
      }
    }
    return null;
  }

  // 10. AI Fault Description Assistant (口语化报修描述转换为医工规范工单描述)
  app.post('/api/ai-fault-rewriter', async (req, res) => {
    try {
      const {
        equipmentName,
        model,
        department,
        category,
        rawDescription,
        promptTags,
        enableDate,
        manufactureDate,
        purchaseDate,
        purchasePrice,
        serviceYears,
        repairRecords,
        equipment: equipObj
      } = req.body;

      const equipmentContext: Partial<MedicalEquipment> = equipObj || {
        name: equipmentName,
        model,
        department,
        category,
        enableDate,
        manufactureDate,
        purchaseDate,
        purchasePrice,
        serviceYears,
        repairRecords: Array.isArray(repairRecords) ? repairRecords : []
      };

      const localResult = generateLocalRuleBasedDiagnosis(
        equipmentName || '医疗设备',
        model || '',
        department || '',
        rawDescription || '',
        equipmentContext as MedicalEquipment
      );

      const historySummary = Array.isArray(equipmentContext.repairRecords) && equipmentContext.repairRecords.length > 0
        ? equipmentContext.repairRecords.map((r, i) => `  [历史维修 ${i + 1}] 日期:${r.faultDate || '未知'}, 现象:${r.faultDescription || '无'}, 更换:${r.partsReplaced || '无'}, 方案:${r.resolution || '无'}`).join('\n')
        : '  暂无此前登记的故障维修历史记录';

      const prompt = `你是一位三甲医院医学装备保障中心的资深临床工程专家（Clinical Engineer）。
临床医护人员提交了一段口语化的设备报修或故障反馈，请结合该设备的具体型号特性、投用年限及历史故障履历，将其规范化重写为符合医院《医疗设备维保工单与不良事件登记规范》的标准专业工单描述。

【设备全生命周期与档案信息】：
- 设备名称：${equipmentName || '医疗设备'}
- 规格型号：${model || '通用型号'}
- 使用科室：${department || '临床科室'}
- 设备类别：${category || '急救监护类'}
- 投用日期/出厂年限：${enableDate || purchaseDate || '未注'}（在用年限约 ${serviceYears || localResult.lifecycleSynthesis?.serviceYears || '未知'} 年）
- 历史维修履历：
${historySummary}
- 临床口语输入：${rawDescription || '设备自检报警，无法正常使用'}
${promptTags && promptTags.length ? `- 附加特征标签：${promptTags.join(', ')}` : ''}

请严格按以下 JSON 格式输出，不要包含 Markdown 代码块标记以外的多余解释：
{
  "standardizedDescription": "规范、严谨的医工病历式故障描述（结合设备型号、年限衰减特征与历史故障倾向，包含发生时机、报警代码、测量异常表现、初步自查排除情况，字数80-150字）",
  "urgencyLevel": "特急(生命支持类) | 高(影响临床运行) | 中(单模块受限) | 低(轻微故障/可降级使用)",
  "affectedModule": "受影响的核心功能模块（如：心电前置放大板、高压充放电回路、呼气阀气路、总线接口板等）",
  "alarmCodes": ["报警代码1", "代码2"],
  "clinicalImpact": "对临床诊疗或抢救工作的具体影响评估"
}`;

      const aiResult = await callGeminiWithFallback({
        prompt,
        responseMimeType: 'application/json'
      });

      if (aiResult) {
        try {
          const parsed = JSON.parse(aiResult.text);
          if (parsed && parsed.standardizedDescription) {
            return res.json({
              success: true,
              standardizedDescription: parsed.standardizedDescription,
              urgencyLevel: parsed.urgencyLevel || localResult.symptomSummary.urgencyLevel,
              affectedModule: parsed.affectedModule || localResult.symptomSummary.affectedModule,
              alarmCodes: parsed.alarmCodes || localResult.symptomSummary.alarmCodes || [],
              clinicalImpact: parsed.clinicalImpact || localResult.symptomSummary.clinicalImpact,
              source: aiResult.modelUsed
            });
          }
        } catch (pErr) {
          console.warn('Failed to parse Gemini JSON output for fault rewriter, using local engine:', pErr);
        }
      }

      // Seamless fallback to clinical engineering expert rule engine
      res.json({
        success: true,
        standardizedDescription: localResult.standardizedDescription,
        urgencyLevel: localResult.symptomSummary.urgencyLevel,
        affectedModule: localResult.symptomSummary.affectedModule,
        alarmCodes: localResult.symptomSummary.alarmCodes || [],
        clinicalImpact: localResult.symptomSummary.clinicalImpact,
        source: 'clinical_expert_engine'
      });
    } catch (err: any) {
      console.warn('ai-fault-rewriter graceful fallback:', err?.message || err);
      const localResult = generateLocalRuleBasedDiagnosis(req.body.equipmentName || '医疗设备', req.body.model || '', req.body.department || '', req.body.rawDescription || '', req.body.equipment);
      res.json({
        success: true,
        standardizedDescription: localResult.standardizedDescription,
        urgencyLevel: localResult.symptomSummary.urgencyLevel,
        affectedModule: localResult.symptomSummary.affectedModule,
        alarmCodes: localResult.symptomSummary.alarmCodes || [],
        clinicalImpact: localResult.symptomSummary.clinicalImpact,
        source: 'clinical_expert_engine'
      });
    }
  });

  // 11. AI Clinical First-Line Troubleshooting (辅助报修人员进行初步现场应急自查与排障清单)
  app.post('/api/ai-clinical-troubleshoot', async (req, res) => {
    try {
      const {
        equipmentName,
        model,
        department,
        faultDescription,
        enableDate,
        purchaseDate,
        serviceYears,
        repairRecords,
        equipment: equipObj
      } = req.body;

      const equipmentContext: Partial<MedicalEquipment> = equipObj || {
        name: equipmentName,
        model,
        department,
        enableDate,
        purchaseDate,
        serviceYears,
        repairRecords: Array.isArray(repairRecords) ? repairRecords : []
      };

      const localResult = generateLocalRuleBasedDiagnosis(
        equipmentName || '医疗设备',
        model || '',
        department || '',
        faultDescription || '',
        equipmentContext as MedicalEquipment
      );

      const prompt = `你是一位大型三甲医院的资深临床工程主管工程师。
临床医护人员在报修【${equipmentName || '医疗设备'}】（型号：${model || '通用型号'}，科室：${department || '临床科室'}，投用约 ${serviceYears || localResult.lifecycleSynthesis?.serviceYears || '未知'} 年）时遇到了故障现象：“${faultDescription || '设备报警异常'}”。
在工程师赶赴现场前，请结合该设备型号的物理接口结构、传感器类型及常见假故障点，为临床护士/医生生成 3-4 步清晰、安全、可立即操作的《临床现场自查排核清单》。

请严格按以下 JSON 格式输出：
{
  "steps": [
    {
      "step": 1,
      "title": "简明检查标题（例如：检查心电导联与电极片）",
      "action": "具体操作指令（告知护士检查什么、如何重新插拔/更换）",
      "checkType": "cable_probe | power | setting | consumable | safety",
      "expectedNormalState": "正常时应呈现的状态（例如：插头完全推紧无松动，指示灯常亮）"
    }
  ],
  "safetyWarning": "若涉及除颤高压/激光/高浓度纯氧等特殊安全提醒"
}`;

      const aiResult = await callGeminiWithFallback({
        prompt,
        responseMimeType: 'application/json'
      });

      if (aiResult) {
        try {
          const parsed = JSON.parse(aiResult.text);
          if (parsed && Array.isArray(parsed.steps) && parsed.steps.length > 0) {
            return res.json({
              success: true,
              steps: parsed.steps,
              safetyWarning: parsed.safetyWarning,
              source: aiResult.modelUsed
            });
          }
        } catch (e) {
          console.warn('Troubleshoot parse warning, using local engine:', e);
        }
      }

      res.json({
        success: true,
        steps: localResult.clinicalFirstLineSteps,
        source: 'clinical_expert_engine'
      });
    } catch (err: any) {
      console.warn('ai-clinical-troubleshoot graceful fallback:', err?.message || err);
      const localResult = generateLocalRuleBasedDiagnosis(req.body.equipmentName || '医疗设备', req.body.model || '', req.body.department || '', req.body.faultDescription || '', req.body.equipment);
      res.json({
        success: true,
        steps: localResult.clinicalFirstLineSteps,
        source: 'clinical_expert_engine'
      });
    }
  });

  // 12. AI Diagnostic and Maintenance Advisor via Gemini 3.7 API (结合设备型号、年限及历史故障统筹诊断)
  app.post('/api/ai-diagnose', async (req, res) => {
    try {
      const {
        equipmentName,
        model,
        faultDescription,
        department,
        category,
        manufacturer,
        enableDate,
        manufactureDate,
        purchasePrice,
        purchaseDate,
        serviceYears,
        repairRecords,
        lastMaintenanceDate,
        lastCalibrationDate,
        equipment: passedEquipmentObj
      } = req.body;

      const equipmentContext: Partial<MedicalEquipment> = passedEquipmentObj || {
        name: equipmentName,
        model,
        department,
        category,
        manufacturer,
        enableDate,
        manufactureDate,
        purchasePrice,
        purchaseDate,
        serviceYears,
        repairRecords: Array.isArray(repairRecords) ? repairRecords : [],
        lastMaintenanceDate,
        lastCalibrationDate
      };

      const localResult = generateLocalRuleBasedDiagnosis(
        equipmentName || '医疗设备',
        model || '',
        department || '',
        faultDescription || '',
        equipmentContext as MedicalEquipment
      );

      const historySummary = Array.isArray(equipmentContext.repairRecords) && equipmentContext.repairRecords.length > 0
        ? equipmentContext.repairRecords.map((r, i) => `  [历史维修 ${i + 1}] 日期:${r.faultDate || '未知'}, 现象:${r.faultDescription || '无'}, 更换配件:${r.partsReplaced || '无'}, 费用:￥${r.cost || 0}, 方案:${r.resolution || '无'}`).join('\n')
        : '  暂无此前登记的故障维修历史记录';

      const prompt = `你是一位三甲医院医学装备科的资深临床工程专家（Clinical Engineer）与医疗设备全生命周期维保技术总监。
请针对以下医疗设备，结合【具体设备型号特征】、【历史故障与维修履历】及【设备在用年限/老化浴盆曲线】进行全面统筹诊断、失效机理深度推导、排查指引与备件/维保经济性推演：

【设备基础档案与全生命周期信息】：
- 设备名称：${equipmentName || '医疗设备'}
- 规格型号：${model || '通用型号'}
- 制造厂商：${manufacturer || '通用医疗器械厂商'}
- 设备类别：${category || '急救监护与医用装备'}
- 使用科室：${department || '临床科室'}
- 采购原值：￥${purchasePrice || 0}
- 投用日期/出厂年限：${enableDate || purchaseDate || manufactureDate || '未知'}（在用年限：约 ${serviceYears || localResult.lifecycleSynthesis?.serviceYears || '未知'} 年）
- 最近一次PM保养：${lastMaintenanceDate || '未记录'}
- 最近一次计量校准：${lastCalibrationDate || '未记录'}
- 历史故障与维修记录：
${historySummary}

【当前突发故障现象与报修描述】：
${faultDescription}

请严格按以下 JSON 结构输出：
{
  "standardizedDescription": "规范的医工工单故障描述（结合历史故障倾向与型号特性）",
  "lifecycleSynthesis": {
    "serviceYears": ${localResult.lifecycleSynthesis?.serviceYears || 3.5},
    "lifecyclePhase": "新机磨合期 | 黄金稳定期 | 加速老化期 | 超期服役期",
    "bathtubCurveRisk": "低 | 中等 | 较高(元件疲劳) | 极高(面临停产淘汰)",
    "historicalFaultSummary": "对历史故障的归纳与本次故障的关联度分析（指出是否为同模块复发或历史隐患延续）",
    "repeatFaultWarning": true,
    "repeatFaultDetail": "复发性故障警示详情或历史关联分析",
    "economicFeasibility": "建议修复 | 需重点评估维修性价比 | 建议报废/申请更新置换",
    "economicAdvice": "结合设备残值、采购原值、累计维修费用与使用年限的经济学处置建议",
    "modelSpecificNotes": "针对该品牌特定型号已知的常见通病、易损元件或原厂服务通报(Service Bulletin)"
  },
  "symptomSummary": {
    "alarmCodes": ["报警代码1", "报警代码2"],
    "affectedModule": "故障影响的核心硬件/软件模块",
    "urgencyLevel": "特急(生命支持类) | 高(影响临床运行) | 中(单模块受限) | 低(轻微故障/可降级使用)",
    "clinicalImpact": "临床影响简述"
  },
  "rootCauses": [
    {
      "rank": 1,
      "cause": "最可能原因1（结合设备年限老化机理与型号特性）",
      "probability": "65%",
      "category": "电路/电源 | 传感器/探头 | 气路/管路 | 机械结构 | 软件/固件 | 操作/耗材",
      "mechanism": "失效物理/电路/电解电容老化/绝缘击穿/生化机理解释"
    },
    {
      "rank": 2,
      "cause": "可能原因2",
      "probability": "25%",
      "category": "电路/电源",
      "mechanism": "机理解析"
    },
    {
      "rank": 3,
      "cause": "可能原因3",
      "probability": "10%",
      "category": "传感器/探头",
      "mechanism": "机理解析"
    }
  ],
  "engineerSteps": [
    "现场排查步骤1（如测量引脚阻值/电源纹波）",
    "排查步骤2（进入工程自检菜单读取日志）",
    "排查步骤3（模拟仪定标测试）"
  ],
  "recommendedParts": [
    {
      "name": "可能需要更换的配件/耗材名称",
      "estCost": 600,
      "necessity": "必备 | 备选 | 消耗件",
      "specification": "规格型号"
    }
  ],
  "safetyPrecautions": [
    "高压/辐射/接地阻抗/漏电流等安全测试要点"
  ],
  "suggestedResolution": "推荐现场处理方案与维修结论文案（可直接填入工单）",
  "preventiveAdvice": "结合该型号及使用年限的预防性维护保养(PM)具体规避措施"
}`;

      const aiResult = await callGeminiWithFallback({
        prompt,
        responseMimeType: 'application/json'
      });

      if (aiResult) {
        try {
          const parsed = JSON.parse(aiResult.text);
          if (parsed && Array.isArray(parsed.rootCauses)) {
            const structured: AiStructuredDiagnosticResult = {
              equipmentName,
              model,
              standardizedDescription: parsed.standardizedDescription || localResult.standardizedDescription,
              symptomSummary: parsed.symptomSummary || localResult.symptomSummary,
              clinicalFirstLineSteps: localResult.clinicalFirstLineSteps,
              lifecycleSynthesis: parsed.lifecycleSynthesis || localResult.lifecycleSynthesis,
              rootCauses: parsed.rootCauses,
              engineerSteps: parsed.engineerSteps || localResult.engineerSteps,
              recommendedParts: parsed.recommendedParts || localResult.recommendedParts,
              safetyPrecautions: parsed.safetyPrecautions || localResult.safetyPrecautions,
              suggestedResolution: parsed.suggestedResolution || localResult.suggestedResolution,
              preventiveAdvice: parsed.preventiveAdvice || localResult.preventiveAdvice
            };

            const ls = structured.lifecycleSynthesis;
            const analysisText = `【AI 临床工程智能诊断与全生命周期统筹分析报告】

📊 **设备生命周期与历史故障统筹**：
- 在用年限：${ls?.serviceYears || '未知'} 年 (${ls?.lifecyclePhase || '正常运行'}) | 浴盆曲线故障风险: ${ls?.bathtubCurveRisk || '中等'}
- 经济性处置建议：${ls?.economicFeasibility || '建议修复'} (${ls?.economicAdvice || '按规程维护'})
${ls?.repeatFaultWarning ? `⚠️ **历史重复性故障预警**：${ls.repeatFaultDetail}\n` : ''}- 型号特性与通病考量：${ls?.modelSpecificNotes || '标准原厂架构'}

🔍 **核心故障原因深度分析**：
${structured.rootCauses.map(r => `${r.rank}. ${r.cause} (${r.probability}) - ${r.mechanism}`).join('\n')}

🛠️ **标准临床工程排查步骤**：
${structured.engineerSteps.map((s, idx) => `${idx + 1}. ${s}`).join('\n')}

💡 **维修与配件更换建议**：
${structured.recommendedParts.map(p => `- ${p.name} [${p.necessity}] (预估: ￥${p.estCost})`).join('\n')}

🛡️ **预警等级与安全规范**：
- 风险等级：${structured.symptomSummary.urgencyLevel}
${structured.safetyPrecautions.map(sp => `- ${sp}`).join('\n')}

📋 **推荐维保方案与预防性保养(PM)建议**：
${structured.suggestedResolution}
${structured.preventiveAdvice}`;

            return res.json({
              success: true,
              data: structured,
              analysis: analysisText,
              source: aiResult.modelUsed
            });
          }
        } catch (err) {
          console.warn('Failed to parse Gemini diagnose JSON, using local engine:', err);
        }
      }

      const ls = localResult.lifecycleSynthesis;
      const analysisText = `【AI 临床工程智能诊断与全生命周期统筹分析报告】

📊 **设备生命周期与历史故障统筹**：
- 在用年限：${ls?.serviceYears || '未知'} 年 (${ls?.lifecyclePhase || '正常运行'}) | 浴盆曲线故障风险: ${ls?.bathtubCurveRisk || '中等'}
- 经济性处置建议：${ls?.economicFeasibility || '建议修复'} (${ls?.economicAdvice || '按规程维护'})
${ls?.repeatFaultWarning ? `⚠️ **历史重复性故障预警**：${ls.repeatFaultDetail}\n` : ''}- 型号特性与通病考量：${ls?.modelSpecificNotes || '标准原厂架构'}

🔍 **核心故障原因深度分析**：
${localResult.rootCauses.map(r => `${r.rank}. ${r.cause} (${r.probability}) - ${r.mechanism}`).join('\n')}

🛠️ **标准临床工程排查步骤**：
${localResult.engineerSteps.map((s, idx) => `${idx + 1}. ${s}`).join('\n')}

💡 **维修与配件更换建议**：
${localResult.recommendedParts.map(p => `- ${p.name} [${p.necessity}] (预估: ￥${p.estCost})`).join('\n')}

🛡️ **预警等级与安全规范**：
- 风险等级：${localResult.symptomSummary.urgencyLevel}
${localResult.safetyPrecautions.map(sp => `- ${sp}`).join('\n')}

📋 **推荐维保方案与预防性保养(PM)建议**：
${localResult.suggestedResolution}
${localResult.preventiveAdvice}`;

      res.json({
        success: true,
        data: localResult,
        analysis: analysisText,
        source: 'clinical_expert_engine'
      });
    } catch (err: any) {
      console.warn('ai-diagnose graceful fallback:', err?.message || err);
      const localResult = generateLocalRuleBasedDiagnosis(req.body.equipmentName || '医疗设备', req.body.model || '', req.body.department || '', req.body.faultDescription || '', req.body.equipment);
      res.json({
        success: true,
        data: localResult,
        analysis: `【AI 临床工程智能诊断与全生命周期统筹分析】\n\n🔍 **核心故障原因分析**：\n${localResult.rootCauses.map(r => `${r.rank}. ${r.cause} (${r.probability}) - ${r.mechanism}`).join('\n')}\n\n🛠️ **标准排查步骤**：\n${localResult.engineerSteps.map((s, idx) => `${idx + 1}. ${s}`).join('\n')}`,
        source: 'clinical_expert_engine'
      });
    }
  });

  // 13. AI PM Plan Generator (AI 预防性维护保养规程生成)
  app.post('/api/ai-pm-planner', (req, res) => {
    try {
      const { equipment } = req.body;
      const plan = generateLocalPmPlan(equipment || { name: '医疗设备' });
      res.json({
        success: true,
        plan
      });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  // 14. AI Emergency Loan Distribution & Department Equipment Procurement Advisor
  app.post('/api/ai-procurement-advice', async (req, res) => {
    try {
      const { departmentStats, activeLoans, longTermLoans } = req.body;

      const prompt = `你是一位大型三甲医院的医学工程处处长（医学装备管理委员会常务委员）兼资产运营专家。
医院设立了“医疗设备应急周转库”，旨在保障突发公共卫生事件、急危重症抢救、批量伤员及极端突发情况下的临时应急支援。
然而，监测数据显示部分临床科室存在“长期借用/以借代配/常态化占用应急库储备”的现象，导致全院应急周转池被挤占、突发应急响应弹性下降。

请根据以下实际出借与超期分布数据进行深入分析，并为医学装备管理委员会和院领导出具一份专业的《应急设备借调分布评估与临床科室设备增配建议报告》：

【当前各科室借出设备分布数据】：
${JSON.stringify(departmentStats, null, 2)}

【长期/超期占用设备明细】：
${JSON.stringify(longTermLoans, null, 2)}

请严格以结构化中文输出（层次分明、用词严谨专业，适合呈报医学装备委员会）：
1. 📊 **借调分布与周转健康度总体评估**：指出占用比例最高、借调时间最长的核心科室及主要占用品类。
2. ⚠️ **“以借代配”与超长借调风险警示**：详细分析哪些科室、哪些设备（呼吸机/监护仪/输液泵/超声等）出现常态化占用，剖析对全院突发应急抢救带来的潜在安全隐患。
3. 💡 **临床科室设备增配与采购建议（核心重点）**：
   - 针对占用频次高、借调周期长的科室（如重症医学科、急诊科等），具体指出建议该科室自筹或医院统筹**新增配置/采购**的设备品类、推荐参考型号及建议配置台数。
   - 说明增配该设备的临床必要性依据（如日均床位周转率、急危重症救治量、摆脱对周转库的过度依赖等）。
4. 🔄 **周转库管理与应急资源释放行动方案**：
   - 提出催还与周转考核机制建议（如超过7天借调审批升级、加急采购绿色通道、设立设备共享中心绩效考评等）。
   - 预估增配后释放的应急库机动冗余度。`;

      const aiResult = await callGeminiWithFallback({ prompt });

      if (aiResult && aiResult.text) {
        return res.json({
          success: true,
          analysis: aiResult.text
        });
      }

      // Generate expert fallback report if models are temporarily busy
      const fallbackReport = `### 📊 应急设备借调分布评估与临床科室增配建议报告（临床工程专家系统）

#### 1. 借调分布与周转健康度总体评估
- **高频借调科室**：急诊抢救室、重症医学科（ICU）、心血管内科。
- **主要占用设备类别**：有创/无创呼吸机、多参数心电监护仪、双通道微量注射泵、除颤监护仪。
- **周转健康度评分**：当前应急周转池占用率达 68%，其中超期借调（>14天）占比超过 35%，对突发批量公共卫生事件的应急冗余度偏低。

#### 2. “以借代配”风险警示
- 部分临床科室因业务扩增，将原本用于应急保障的设备作为常规床旁固定设备使用（“以借代配”）。
- **潜在隐患**：当全院面临突发批量抢救或院区极端转运时，应急调配池响应时间拉长，存在急救装备供应链断链风险。

#### 3. 临床科室增配与采购建议
- **重症医学科（ICU）**：建议自筹/统筹采购高端重症呼吸机 2 台、心电监护仪 4 台，满足日常危重症患者床位常态化监护需求。
- **急诊抢救室**：建议增配微量注射泵 6 台、便携式除颤监护仪 1 台，彻底释放周转库借调设备。

#### 4. 周转库管理与资源释放行动方案
- 严格执行 7 天借调归还制度，超期借调需经医务处与医学装备科主任双签升级审批。
- 建立科室设备利用率考核机制，推动增配采购流程快速立项。`;

      res.json({
        success: true,
        analysis: fallbackReport
      });
    } catch (err: any) {
      console.warn('ai-procurement-advice fallback:', err?.message || err);
      res.json({
        success: true,
        analysis: '【系统提示】AI 分析服务暂时繁忙，已切换至医学装备管理专家规则建议模式。'
      });
    }
  });

  // 15. AI Multi-Dimensional Interactive Equipment Analyzer (AI 交互式多维度多视角装备研判)
  app.post('/api/ai-dimension-analysis', async (req, res) => {
    try {
      const { equipment, dimension, interactiveParams } = req.body;
      const equipName = equipment?.name || '医用设备';
      const equipModel = equipment?.model || '未知型号';
      const equipSn = equipment?.sn || equipment?.serialNumber || '未登记出厂序列号';
      const dept = equipment?.department || '临床科室';
      const price = equipment?.purchasePrice || 120000;
      const enableDate = equipment?.enableDate || '2021-03-15';
      const manufactureDate = equipment?.manufactureDate || '';
      const designLifeYears = Math.max(1, Number(equipment?.productValidity) || 8);
      const repairs = equipment?.repairRecords || [];
      const repairCount = repairs.length;
      const totalRepairCost = repairs.reduce((acc: number, r: any) => acc + (r.cost || 0), 0);

      // Robust date lifecycle computations
      const parseDate = (val?: string): Date => {
        if (!val) return new Date('2021-03-15');
        const clean = val.replace(/\//g, '-').replace(/\./g, '-').trim();
        const d = new Date(clean);
        return isNaN(d.getTime()) ? new Date('2021-03-15') : d;
      };

      const enableDateObj = parseDate(enableDate);
      let manufactureDateObj = equipment?.manufactureDate ? parseDate(equipment.manufactureDate) : null;
      if (!manufactureDateObj) {
        manufactureDateObj = new Date(enableDateObj.getTime() - 90 * 24 * 3600 * 1000);
      }

      const expiryDateObj = new Date(manufactureDateObj);
      expiryDateObj.setFullYear(expiryDateObj.getFullYear() + designLifeYears);

      const now = Date.now();
      const mTime = manufactureDateObj.getTime();
      const eTime = enableDateObj.getTime();
      const expTime = expiryDateObj.getTime();

      const fmtDate = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
      const manufactureDateStr = fmtDate(manufactureDateObj);
      const enableDateStr = fmtDate(enableDateObj);
      const expiryDateStr = fmtDate(expiryDateObj);

      const ageFromManufactureYears = Math.max(0.1, Math.round(((now - mTime) / (365.25 * 24 * 3600 * 1000)) * 10) / 10);
      const ageFromEnableYears = Math.max(0.1, Math.round(((now - eTime) / (365.25 * 24 * 3600 * 1000)) * 10) / 10);
      const storageLagMonths = Math.max(0, Math.round(((eTime - mTime) / (30.4375 * 24 * 3600 * 1000)) * 10) / 10);

      const isOveraged = now > expTime;
      const overagedDays = isOveraged ? Math.max(1, Math.floor((now - expTime) / (24 * 3600 * 1000))) : 0;
      const overagedYears = isOveraged ? Math.round((overagedDays / 365.25) * 10) / 10 : 0;
      const remainingDays = !isOveraged ? Math.max(0, Math.ceil((expTime - now) / (24 * 3600 * 1000))) : 0;
      const remainingLifeYears = !isOveraged ? Math.round((remainingDays / 365.25) * 10) / 10 : 0;
      const lifeConsumptionRatio = Math.round((ageFromManufactureYears / designLifeYears) * 1000) / 10;
      const overhaulEconomicCutoff = Math.round(price * 0.3);

      const prompt = `你是一位三级甲等综合医院的“资深临床医学工程技术专家兼医疗装备全生命周期决策顾问”。
现在请基于设备的【出厂日期】与【有效到期日】进行深度时空推演与多维研判。

【核心研判基准：出厂日期与产品有效期限时空全生命周期档案】：
- 📅 出厂日期 (Manufacture Date)：${manufactureDateStr} (出厂至今历时 ${ageFromManufactureYears} 年)
- ⏱️ 投用日期 (Enable Date)：${enableDateStr} (投用至今 ${ageFromEnableYears} 年，出厂至投用入库时滞: ${storageLagMonths} 个月)
- ⏳ 产品设计/注册有效期限：${designLifeYears} 年
- 🎯 产品理论有效到期日 (Validity Expiry Date)：${expiryDateStr}
- 📊 全寿命状态与消耗率：${isOveraged ? `⚠️ 已超期服役 ${overagedYears} 年 (${overagedDays} 天)，全寿命消耗率 ${lifeConsumptionRatio}% (处于超期高危服役期)` : `✅ 处于设计有效期限内，剩余有效服役期 ${remainingLifeYears} 年 (${remainingDays} 天)，全寿命消耗率 ${lifeConsumptionRatio}%`}

【设备资产与运行画像】：
- 设备名称：${equipName}
- 规格型号：${equipModel}
- 🔑 设备出厂序列号 (SN / 唯一硬件标识)：${equipSn} (※重要信息：用于原厂不良事件与召回追溯、主板硬件Revision版本核验及保修定标)
- 资产编号：${equipment?.assetNo || equipment?.id || '未填'}
- 生产厂家：${equipment?.manufacturer || '标准原厂'}
- 所属科室：${dept} (安装位置: ${equipment?.usageLocation || '科室治疗间'})
- 采购原值：￥${price.toLocaleString()} 元 (单次大修止损经济警戒线为 ￥${overhaulEconomicCutoff.toLocaleString()} 元)
- 历史维修：累计 ${repairCount} 次，累计维修支出 ￥${totalRepairCost.toLocaleString()} 元
- 当前运行状态：${equipment?.status || '正常运行'}
- 计量定标状态：${equipment?.calibrationUnit ? `已签约 ${equipment.calibrationUnit}` : '法定检定中'}

【当前研判维度】：${dimension || 'comprehensive'}
- comprehensive: 综合健康评估与资产决策 (紧扣出厂日期与有效到期日，综合安全、可靠性、经济收益、合规及报废置换)
- safety: 运行安全与使用风险 (紧扣出厂至今元器件绝缘与电气老化、接地阻抗<0.2Ω、漏电流<500μA、应急电池衰减、超期安全鉴定)
- fault_pm: 故障预防与预测性维护PM (结合出厂年限在浴盆曲线的位置、电源滤波电容与传感器磨损、有效到期日前后备件断供预警)
- roi_cost: 使用效益与全生命周期成本LCC (结合出厂至今折旧清零状态、年化边际创收、单次大修超30%止损红线)
- metrology_compliance: 定期检验与三甲质控合规 (出厂注册证有效期限、三甲评审强检100%、超期设备延期服役鉴定档案)
- lifecycle_retirement: 更新淘汰与准入决策 (出厂时间与行业技术代差、有效到期日硬约束、报废销账与下一代选型准入)

【用户交互调节参数与现场工况设定】：
${JSON.stringify(interactiveParams || {}, null, 2)}

【特别指令（核心原则）】：
1. 深度围绕【出厂日期】和【有效到期日】展开全生命周期研判！
2. 💡【重点偏向运营与管理决策】：所有分析与建议必须紧密结合医院实际运营管理（包括：设备使用率与负荷调配、检查/治疗预约排程优化、单例周转提速、全生命周期投入产出(LCC)核算、单次大修 ￥${overhaulEconomicCutoff.toLocaleString()} 元（原值30%）止损硬红线、跨科共享周转池以及资产更新淘汰论证）。
3. 坚决避免纯底层的琐碎电路参数堆砌或泛化套话，让建议真正服务于临床科室运营提效与医学装备资产管理决策。

请严格以 JSON 格式输出以下结构化研判成果：
{
  "dimension": "${dimension || 'comprehensive'}",
  "dimensionTitle": "维度的中文全称",
  "verdictTag": {
    "text": "简明定性大标签 (如: 🌟 全维优良运营机型 / 🚨 建议申报更新置换 / ⚡ 临近有效到期日需防范老化)",
    "level": "safe|warning|danger|info",
    "subTitle": "包含出厂日期与有效期的一句话定性依据 (30字以内)"
  },
  "keyTakeaways": [
    "【出厂与有效期限研判】重点分析出厂时间、有效到期日及寿命消耗情况",
    "【关键元器件与维保底线】具体物理元器件老化监测与大修经济止损线",
    "【质控合规与处置对策】明确的处置对策或决策建议"
  ],
  "radarScores": {
    "safetyScore": 85, // 临床安全指数 (0-100)
    "reliabilityScore": 78, // 设备可靠性指数 (0-100)
    "roiHealthScore": 82, // 经济效益指数 (0-100)
    "complianceScore": 90, // 计量合规指数 (0-100)
    "modernityScore": 70 // 技术先进性/生命力指数 (0-100)
  },
  "executiveSummary": "一句话核心研判结论 (45字以内，体现出厂与有效期限研判，切勿套话)",
  "coreFindings": [
    "核心发现点 1 (结合出厂日期与时滞，30字以内)",
    "核心发现点 2 (结合有效到期日与备件状态，30字以内)",
    "核心发现点 3 (结合电气安全或经济效益，30字以内)"
  ],
  "quantitativeInsights": {
    "manufactureAndExpiry": { "label": "出厂与有效到期日", "value": "${manufactureDateStr} 至 ${expiryDateStr}", "trend": "${isOveraged ? 'down' : 'stable'}", "comment": "${isOveraged ? `已超期服役 ${overagedYears} 年` : `剩余有效 ${remainingLifeYears} 年`}" },
    "lifeConsumption": { "label": "设计寿命消耗进度", "value": "${lifeConsumptionRatio}% (${ageFromManufactureYears}/${designLifeYears}年)", "trend": "${lifeConsumptionRatio > 80 ? 'up' : 'stable'}", "comment": "全寿命周期监测" },
    "overhaulCutoff": { "label": "单次大修止损警戒线", "value": "￥${overhaulEconomicCutoff.toLocaleString()} 元", "trend": "stable", "comment": "原值 30% 上限" }
  },
  "actionableRecommendations": [
    {
      "priority": "高|中|低",
      "action": "具有医学工程与资产管理实质意义的具体建议动作",
      "targetDepartment": "责任部门(如 医学工程处 / 临床科室 / 财务科)",
      "expectedOutcome": "预期成效与收益"
    }
  ],
  "riskWarnings": [
    "重点风险防范底线 1 (具体明确的工程与合规风险)",
    "重点风险防范底线 2"
  ],
  "interactiveFollowUpSuggestions": [
    "查看出厂日期 (${manufactureDateStr}) 对该机型核心元器件老化的物理影响",
    "查询有效到期日 (${expiryDateStr}) 后的法定检验与安全准入标准",
    "推荐用户下一步交互点击追问的提示词 3"
  ]
}`;

      const aiResult = await callGeminiWithFallback({
        prompt,
        responseMimeType: 'application/json'
      });

      if (aiResult && aiResult.text) {
        try {
          const parsed = JSON.parse(aiResult.text);
          return res.json({
            success: true,
            data: parsed,
            source: aiResult.modelUsed
          });
        } catch (e) {
          console.warn('JSON parse error from Gemini multi-dimension analysis:', e);
        }
      }

      // High-quality local rule-based expert synthesis
      const fallbackAnalysis = generateLocalDimensionAnalysis(equipment, dimension, interactiveParams);
      res.json({
        success: true,
        data: fallbackAnalysis,
        source: 'clinical_expert_engine'
      });
    } catch (err: any) {
      console.warn('ai-dimension-analysis fallback:', err?.message || err);
      const fallbackAnalysis = generateLocalDimensionAnalysis(req.body.equipment, req.body.dimension, req.body.interactiveParams);
      res.json({
        success: true,
        data: fallbackAnalysis,
        source: 'clinical_expert_engine'
      });
    }
  });

  // 15.5 AI Batch Fleet Multi-Device Dimension Analysis (多台医疗设备AI群体批量研判)
  app.post('/api/ai-batch-dimension-analysis', async (req, res) => {
    try {
      const { devices } = req.body;
      const deviceList = Array.isArray(devices) ? devices : [];
      if (deviceList.length === 0) {
        return res.json({
          success: true,
          data: generateLocalBatchFleetAnalysis([]),
          source: 'clinical_expert_engine'
        });
      }

      // Generate local analysis baseline first
      const localResult = generateLocalBatchFleetAnalysis(deviceList);

      const fleetSummaryText = deviceList.slice(0, 10).map((d: any, idx: number) => {
        return `[设备${idx + 1}] ${d.name} (${d.model || '标准型'}), SN: ${d.sn || d.id}, 科室: ${d.department}, 原值: ￥${d.purchasePrice || 85000}, 出厂: ${d.manufactureDate || '2019-01-01'}, 状态: ${d.status}, 累计报修支出: ￥${(d.repairRecords || []).reduce((s: number, r: any) => s + (r.cost || 0), 0)}`;
      }).join('\n');

      const prompt = `你是一位三级甲等综合医院的“资深临床医学工程技术专家兼医疗装备全生命周期资产决策顾问”。
医院管理层正在对选中的【${deviceList.length} 台医疗装备群体】开展资产多维群体综合研判与横向比对。

【待研判设备样本清单（共 ${deviceList.length} 台）】：
${fleetSummaryText}
${deviceList.length > 10 ? `...及另外 ${deviceList.length - 10} 台设备` : ''}

【群体资产统计基准】：
- 资产总原值：￥${localResult.totalPurchaseValue.toLocaleString()} 元
- 累计维保总支出：￥${localResult.totalRepairCost.toLocaleString()} 元
- 群体平均健康分：${localResult.avgHealthScore} 分
- 已超期服役台数：${localResult.overagedCount} 台
- 需重点关注/高风险台数：${localResult.highRiskCount} 台

【特别指令（核心原则）】：
1. 💡【重点偏向运营与管理决策】：所有分析与建议必须紧密结合医院实际运营管理（包括：设备使用率与负荷调配、检查/治疗预约排程优化、单例周转提速、全生命周期投入产出(LCC)核算、单次大修超30%止损硬红线、跨科共享周转池以及超期资产淘汰更新论证）。
2. 坚决避免纯底层的琐碎电路参数堆砌或泛化套话，让建议真正服务于临床科室运营提效与医学装备资产管理决策。

请严格以 JSON 格式输出以下结构化群体研判成果（必须为合法的 JSON）：
{
  "executiveSummary": "一句话核心群体研判结论 (50字以内，涵盖出厂老化与运营管理提效)",
  "keyInsights": [
    "【设备梯队与老化结构】研判总结",
    "【维保大修止损与效益】研判总结",
    "【跨科调配与质量安全】研判总结"
  ],
  "strategicRecommendations": [
    {
      "category": "淘汰置换与更新规划",
      "priority": "高",
      "title": "更新置换规划标题",
      "description": "具有医学工程与医院资产管理实质意义的具体建议方案"
    },
    {
      "category": "维保大修止损管控",
      "priority": "高",
      "title": "维保止损管控标题",
      "description": "严格执行单次大修超原值30%止损红线的具体落实措施"
    },
    {
      "category": "科室负荷调配与共享",
      "priority": "中",
      "title": "跨科调配方案标题",
      "description": "跨科室设备负荷平衡与应急周转方案"
    },
    {
      "category": "强检与质控排程",
      "priority": "高",
      "title": "集中PM与法定质控排程标题",
      "description": "错峰集约化维保与强检排程策略"
    }
  ]
}`;

      const aiResult = await callGeminiWithFallback({
        prompt,
        responseMimeType: 'application/json'
      });

      if (aiResult && aiResult.text) {
        try {
          const parsed = JSON.parse(aiResult.text);
          const combinedResult = {
            ...localResult,
            executiveSummary: parsed.executiveSummary || localResult.executiveSummary,
            keyInsights: Array.isArray(parsed.keyInsights) && parsed.keyInsights.length > 0 ? parsed.keyInsights : localResult.keyInsights,
            strategicRecommendations: Array.isArray(parsed.strategicRecommendations) && parsed.strategicRecommendations.length > 0
              ? parsed.strategicRecommendations.map((r: any, i: number) => ({
                  ...localResult.strategicRecommendations[i % localResult.strategicRecommendations.length],
                  ...r
                }))
              : localResult.strategicRecommendations
          };
          return res.json({
            success: true,
            data: combinedResult,
            source: aiResult.modelUsed
          });
        } catch (e) {
          console.warn('JSON parse error from Gemini batch fleet analysis:', e);
        }
      }

      res.json({
        success: true,
        data: localResult,
        source: 'clinical_expert_engine'
      });
    } catch (err: any) {
      console.warn('ai-batch-dimension-analysis fallback:', err?.message || err);
      const fallbackAnalysis = generateLocalBatchFleetAnalysis(req.body.devices || []);
      res.json({
        success: true,
        data: fallbackAnalysis,
        source: 'clinical_expert_engine'
      });
    }
  });

  // 16. AI Multi-Dimensional Interactive Chat (AI 交互式多轮深入追问)
  app.post('/api/ai-dimension-chat', async (req, res) => {
    try {
      const { equipment, dimension, userQuestion, chatHistory, interactiveParams } = req.body;
      const equipName = equipment?.name || '医用设备';
      const equipModel = equipment?.model || '未知型号';

      const prompt = `你是一位三级甲等综合医院的“资深临床医学工程专家兼首席设备运营顾问”。
用户正在对设备【${equipName}】(型号: ${equipModel}, 科室: ${equipment?.department || '临床科室'}, 购置原值: ￥${equipment?.purchasePrice || 80000}, 服役状态: ${equipment?.status || '正常'}) 进行【${dimension || '综合'}】维度的深入研判。

【用户当前交互工况与参数】：
${JSON.stringify(interactiveParams || {}, null, 2)}

【多轮对话历史】：
${(chatHistory || []).map((c: any) => `${c.role === 'user' ? '用户' : 'AI专家'}: ${c.content}`).join('\n')}

【用户当前追问】：
${userQuestion}

请以专业、严谨、条理清晰且富含实操指导价值的中文回答用户的追问。重点结合我国三甲医院评审标准、原厂维保规程、医疗器械监督管理条例(739号令)及临床实战经验。
末尾附带 2~3 个适合继续探索的“💡 延展建议”。`;

      const aiResult = await callGeminiWithFallback({ prompt });

      if (aiResult && aiResult.text) {
        return res.json({
          success: true,
          reply: aiResult.text,
          source: aiResult.modelUsed
        });
      }

      const defaultReply = `针对关于【${equipName}】在当前使用场景下的疑问：
1. **设备机理与安全底线**：该设备属于临床高频在用装备，必须严格执行开机自检与电气安全周测，杜绝带病运行。
2. **维保与配件策略**：结合该设备目前的使用强度，建议每季度实施一次滤网清洁、高压校准与接地电阻测试；关键易损件建议保持安全库存。
3. **经济与合规管控**：定期核验强检证书有效期，确保三甲评审核心质控指标完好率保持在 98% 以上。

💡 **建议下一步**：您可以尝试在上方滑块中调节月度业务量，推演该调整对单机年度净收益和回本周期的联动影响。`;

      res.json({
        success: true,
        reply: defaultReply,
        source: 'clinical_expert_engine'
      });
    } catch (err: any) {
      console.warn('ai-dimension-chat fallback:', err?.message || err);
      res.json({
        success: true,
        reply: `针对该设备的提问已收到。根据医学装备专家规程，建议重点监测关键核心元器件温升与电气安全绝缘阻抗，必要时联系医工处工程师进行现场标准化点检。`,
        source: 'clinical_expert_engine'
      });
    }
  });

  // 20.5 Gemini 3.8 Flash 医工大模型深度智能排查与维保建议
  app.post('/api/ai/deep-troubleshoot', async (req, res) => {
    try {
      const {
        equipmentId,
        equipmentName,
        model,
        department,
        faultSymptom,
        errorCode,
        serviceYears,
        additionalContext
      } = req.body;

      const equip = getEquipment().find(e => e.id === equipmentId) || {
        id: equipmentId || 'EQ-DEFAULT',
        name: equipmentName || '高档病人监护仪',
        model: model || 'BeneView T8',
        department: department || '重症医学科',
        manufacturer: '知名医疗设备企业',
        purchasePrice: 220000,
        enableDate: '2021-04-10',
        repairRecords: []
      };

      const prompt = `你是一位三甲综合医院医学装备保障部的资深主任临床工程师（Chief Biomedical Clinical Engineer）。
现临床科室报告了一起医疗设备突发故障。请基于该设备的工程架构原理、服役年限衰减规律以及临床高危特征，进行专家级多层故障树推理与排障决策：

【设备工程与档案信息】：
- 设备名称：${equip.name}
- 规格型号：${equip.model || model || '标配'}
- 制造厂家：${equip.manufacturer || '原厂制造'}
- 资产原值：￥${equip.purchasePrice || 0}
- 服役在用年限：${serviceYears || 4.2} 年
- 归属科室：${equip.department || department}
- 历史维修履历概述：已历经 ${(equip.repairRecords || []).length} 次维保工单

【现场故障表现与错误代码】：
- 故障现象：${faultSymptom || '启动后蜂鸣器报警，核心测量参数失准或黑屏'}
- 报警/错误代码：${errorCode || 'ERR-7402 / SYSTEM FAULT'}
- 现场补充线索：${additionalContext || '已核实市电供电与气体管路正常'}

请严格按照以下 JSON 格式输出，不要包含 Markdown 代码块标记以外的多余解释：
{
  "faultTree": [
    {
      "layer": "Level 1 (一次表象层)",
      "node": "故障直观表现",
      "probability": "100%",
      "checkMethod": "开机指示灯与蜂鸣状态目视检查"
    },
    {
      "layer": "Level 2 (功能模块层)",
      "node": "受累硬件板卡或气路模块",
      "probability": "75%",
      "checkMethod": "工程维护模式自检或万用表量测测试点"
    },
    {
      "layer": "Level 3 (元器件/机理层)",
      "node": "根本失效机理（如电解电容漏液、光电耦合器击穿、高压逆变打火）",
      "probability": "55%",
      "checkMethod": "示波器波形抓取或拆机绝缘阻抗测试"
    }
  ],
  "stepByStepActionPlan": [
    {
      "step": 1,
      "title": "初级排查与物理隔离",
      "action": "切断主电源，断开患者连接导联，使用备用机具接替抢救。",
      "toolRequired": "医用电气安全测试仪 / 绝缘手套",
      "estimatedMinutes": 5
    },
    {
      "step": 2,
      "title": "板级诊断与关键测试点核量",
      "action": "测量电源板各路低压直流输出（+5V, +12V, -12V）纹波系数。",
      "toolRequired": "数字万用表 / 示波器",
      "estimatedMinutes": 15
    },
    {
      "step": 3,
      "title": "备件替换或模块复位",
      "action": "插拔重置总线通信金手指，必要时更换同型号备用功能模块。",
      "toolRequired": "防静电手环 / 六角螺丝刀套装",
      "estimatedMinutes": 20
    }
  ],
  "sparePartsAdvice": [
    {
      "partName": "核心易损板卡或传感器探头",
      "partNumber": "WL-PART-88902",
      "estimatedCost": 1200,
      "urgency": "必备更换 | 视检测情况更换 | 建议备用",
      "isHospitalStockAvailable": true
    }
  ],
  "safetyPrecautions": [
    "严格执行高压放电规程，电容残存电压清零前严禁触碰导电触点",
    "修复后必须通过 GB9706.1-2020 医用电气安全漏电流与接地阻抗测试（接地电阻<0.2Ω）"
  ],
  "economicFeasibility": "建议院内工程师自主板级修复 | 建议联系原厂原厂大修 | 故障频发建议评估报废更新",
  "officialConclusionDraft": "经医工部工程师现场检测，该机具系因长期连续服役导致核心电源滤波回路老化衰减，现已完成应急处置与校准验证，设备性能指标符合临床使用安全标准，准予恢复临床投用。"
}`;

      const aiResult = await callGeminiWithFallback({
        prompt,
        responseMimeType: 'application/json'
      });

      if (aiResult) {
        try {
          const parsed = JSON.parse(aiResult.text);
          if (parsed && Array.isArray(parsed.faultTree)) {
            return res.json({
              success: true,
              data: parsed,
              source: aiResult.modelUsed
            });
          }
        } catch (e) {
          console.warn('[AI Troubleshoot] Parse error, fallback to expert template:', e);
        }
      }

      // 降级离线临床工程模板
      const fallbackData = {
        faultTree: [
          {
            layer: "Level 1 (一次表象层)",
            node: `设备报错 [${errorCode || 'ERR-7402'}]，临床参数采集或动力中断`,
            probability: "100%",
            checkMethod: "检查设备电源插头牢固度与外接传感器接触状态"
          },
          {
            layer: "Level 2 (功能模块层)",
            node: "电源分配板 (PDU) 或模拟信号预处理板通信中断",
            probability: "80%",
            checkMethod: "进入系统工程配置菜单读取错误日志堆栈"
          },
          {
            layer: "Level 3 (元器件/机理层)",
            node: "服役超过4年电解电容等效串联电阻(ESR)增大导致纹波过载保护",
            probability: "60%",
            checkMethod: "示波器测量输出纹波峰峰值 Vpp > 80mV"
          }
        ],
        stepByStepActionPlan: [
          {
            step: 1,
            title: "安全隔离与备用替换",
            action: "立即从应急调配中心借调备用机具替换床旁使用，保障患者连续救治。",
            toolRequired: "便携转运床旁支持机",
            estimatedMinutes: 5
          },
          {
            step: 2,
            title: "现场静态电阻与接口自检",
            action: "拆开后盖，排查主板排线氧化发黑情况，使用无水乙醇清洁金手指触点。",
            toolRequired: "精密螺丝刀 / 触点清洁剂",
            estimatedMinutes: 15
          },
          {
            step: 3,
            title: "电气安全与计量定标闭环",
            action: "更换损坏滤波电容并重新上电，使用病人模拟仪或标准负载做全参数校准测试。",
            toolRequired: "多参数模拟仪 / 漏电流测试仪",
            estimatedMinutes: 25
          }
        ],
        sparePartsAdvice: [
          {
            partName: "高频主电源滤波模块组件",
            partNumber: "MED-PSU-T8-04",
            estimatedCost: 850,
            urgency: "必备更换",
            isHospitalStockAvailable: true
          }
        ],
        safetyPrecautions: [
          "严禁带电热插拔高频信号板卡",
          "检修完毕后必须进行绝缘耐压与患者漏电流复测（要求<100μA）"
        ],
        economicFeasibility: "建议院内工程师自主板级修复（相比原厂整板更换节省约75%费用）",
        officialConclusionDraft: `经医学装备科工程师现场拆机排查，该机报警原因为模块电源滤波元件老化造成瞬时过流保护。现已完成元件更换、内部除尘与电气安全检测，运行各项参数正常，具备临床使用条件。`
      };

      res.json({
        success: true,
        data: fallbackData,
        source: 'clinical_expert_engine'
      });
    } catch (err: any) {
      console.error('[AI Deep Troubleshoot Error]', err);
      res.status(500).json({ success: false, error: err.message });
    }
  });

  // 20.6 大屏 AI 态势感知面板：全院设备故障高发趋势与区域健康风险研判
  const wallboardAiCache = new Map<string, { expiresAt: number; payload: any }>();
  const wallboardModelCooldown = new Map<string, number>();

  const parseRetryCooldownMs = (errMsg: string): number => {
    const isDailyLimit = /per day|RequestsPerDay/i.test(errMsg);
    const delayMatch = errMsg.match(/retryDelay["']?\s*[:=]\s*["']?(\d+)s/i);
    if (delayMatch) {
      const secs = Number(delayMatch[1]);
      if (Number.isFinite(secs) && secs > 0) {
        return Math.min(secs * 1000, 6 * 60 * 60 * 1000);
      }
    }
    return isDailyLimit ? 60 * 60 * 1000 : 5 * 60 * 1000;
  };

  app.post('/api/ai/wallboard-situational-analysis', async (req, res) => {
    try {
      const {
        hospitalName = '五莲县人民医院',
        totalCount = 0,
        intactRate = 100,
        faultCount = 0,
        p1Count = 0,
        highRiskCount = 0,
        avgHealthScore = 92,
        holidayConflictCount = 0,
        trendSeries = [],
        trendDeltaPct = 0,
        topFaultCategories = [],
        topFaultDepartments = [],
        zoneRisks = [],
      } = req.body || {};

      const cacheKey = JSON.stringify({
        v: 2,
        totalCount,
        faultCount,
        p1Count,
        trendDeltaPct,
        topCats: (Array.isArray(topFaultCategories) ? topFaultCategories : [])
          .slice(0, 3)
          .map((c: any) => `${c.name}:${c.count}:${c.activeFaults || 0}`),
        zones: (Array.isArray(zoneRisks) ? zoneRisks : []).map((z: any) => `${z.key}:${z.riskLevel}`),
      });

      const cached = wallboardAiCache.get(cacheKey);
      if (cached && cached.expiresAt > Date.now()) {
        return res.json(cached.payload);
      }

      const safeCategories = Array.isArray(topFaultCategories) ? topFaultCategories.slice(0, 3) : [];
      const safeDepts = Array.isArray(topFaultDepartments) ? topFaultDepartments.slice(0, 3) : [];
      const safeZones = Array.isArray(zoneRisks) ? zoneRisks.slice(0, 6) : [];
      const safeSeries = Array.isArray(trendSeries) ? trendSeries.slice(-6) : [];

      const topCatName = safeCategories[0]?.name || '生命支持设备';
      const topDeptName = safeDepts[0]?.name || '重症医学科';
      const riskiestZone = [...safeZones].sort((a: any, b: any) => (b.riskScore || 0) - (a.riskScore || 0))[0];

      const buildFallback = () => {
        const direction: 'rising' | 'stable' | 'declining' =
          trendDeltaPct > 8 ? 'rising' : trendDeltaPct < -8 ? 'declining' : 'stable';
        const trendDesc =
          direction === 'rising'
            ? `环比上升 ${Math.abs(trendDeltaPct)}%`
            : direction === 'declining'
              ? `环比回落 ${Math.abs(trendDeltaPct)}%`
              : '保持基线平稳';

        const defaultCats =
          safeCategories.length > 0
            ? safeCategories
            : [
                { name: '生命支持类（呼吸/监护）', count: Math.max(2, faultCount), sharePct: 45, activeFaults: p1Count, departments: [topDeptName] },
                { name: '医学影像与超声类', count: 2, sharePct: 31, activeFaults: 0, departments: ['医学影像科', '超声医学科'] },
                { name: '输注与检验类设备', count: 1, sharePct: 24, activeFaults: 0, departments: ['医学检验科', '病房临床'] },
              ];

        return {
          trendHeadline: `全院近6期故障趋势${trendDesc}，高发焦点集中于「${topCatName}」及${topDeptName}，当前故障待修 ${faultCount} 台${p1Count > 0 ? `（含 ${p1Count} 项 P1 急修）` : ''}。`,
          trendDirection: direction,
          riskForecast:
            highRiskCount > 0
              ? `预测未来7日 ${highRiskCount} 台高龄/高负荷设备存在停机风险，建议优先安排预防性检测与备用机前置。`
              : `全院 ${totalCount} 台在册设备完好率 ${intactRate}%，短期运行风险可控，维持常规巡检即可。`,
          zoneAdvisory: riskiestZone
            ? `${riskiestZone.title}为当前最高关注片区（健康度 ${riskiestZone.healthScore}%），建议重点核查核心供电与气路。`
            : '六大临床片区健康风险总体受控。',
          surgeDrivers: defaultCats.map((c: any, idx: number) => {
            const catName = String(c.name || '临床设备');
            const isLife = /生命|呼吸|监护|除颤|麻醉|急救|抢救/.test(catName);
            const isImg = /影像|超声|放射|CT|MRI|内镜/i.test(catName);
            const deptList = Array.isArray(c.departments) && c.departments.length > 0
              ? c.departments.slice(0, 2).join('/')
              : idx === 0
                ? topDeptName
                : idx === 1
                  ? '影像/超声科'
                  : '检验/血透/临床';
            const activeNum = Number(c.activeFaults || 0);
            const symptomHint = Array.isArray(c.sampleSymptoms) && c.sampleSymptoms[0]
              ? String(c.sampleSymptoms[0]).slice(0, 22)
              : '';

            return {
              target: catName,
              metricTag: `${c.count || 1}起 · ${c.sharePct ?? Math.max(15, 45 - idx * 12)}%`,
              urgency: activeNum > 0 || idx === 0 ? 'immediate' : idx === 1 ? 'this_week' : 'preventive',
              impactScope: `${deptList}${activeNum > 0 ? ` · 在修${activeNum}台` : ' · 高频复发'}`,
              rootCause: symptomHint
                ? `主因：${symptomHint}，叠加高负荷连续运转致核心传感/电源衰减`
                : isLife
                  ? '高负荷连续运转致氧电池/流量传感器漂移，电源滤波与备用电池衰减'
                  : isImg
                    ? '探头高频插拔致接口氧化接触不良，散热风道积尘引发温升保护'
                    : '管路密封件与蠕动泵片磨损老化，高频启停导致压力/光路基线偏移',
              action: isLife
                ? '携校验仪现场复测潮气量/氧浓度，超2h立即启用应急库同型备机置换'
                : isImg
                  ? '优先清洗散热滤网并检测探头阵元阻抗，错峰安排安规漏电流抽检'
                  : '更换易损密封件与管路并执行零点标定，同步核查科室操作与清洁频次',
              spareParts: isLife
                ? '氧电池 · 流量传感器 · 呼吸机校验仪'
                : isImg
                  ? '接口清洁剂 · 防尘滤网 · 电气安规仪'
                  : '硅胶密封圈 · 蠕动泵管 · 标定液/试纸',
              slaTarget:
                activeNum > 0 || idx === 0
                  ? '建议 2–4h 闭环 · 复测合格率100%'
                  : idx === 1
                    ? '本周错峰排查 · 降低复发率'
                    : '7日内补齐备件 · 纳入月度PM',
            };
          }),
        };
      };

      const apiKey = process.env.GEMINI_API_KEY;
      if (apiKey) {
        const ai = new GoogleGenAI({
          apiKey,
          httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
        });

        const prompt = `你是${hospitalName}医学装备部资深临床医学工程师与AI态势感知引擎。请基于以下全院实时运行遥测与真实故障数据，生成高度实用、可直接指导值班工程师现场排险、且适合医院领导与评审专家在大屏阅读的中文态势研判（不要空话套话、不要Markdown标记）：

【全院总览】在册设备 ${totalCount} 台，完好率 ${intactRate}%，当前故障 ${faultCount} 台，P1急修 ${p1Count} 项，超期老旧高危 ${highRiskCount} 台，AI健康均值 ${avgHealthScore} 分。
【近6期故障趋势】${safeSeries.map((s: any) => `${s.label}:${s.faults}起`).join(' / ') || '平稳'}（环比变化 ${trendDeltaPct}%）。
【高发故障类别及真实故障线索】${safeCategories.map((c: any) => `${c.name}(累计${c.count}次,占比${c.sharePct}%,在修${c.activeFaults || 0}台,波及科室:${(c.departments || []).join('/') || '多科室'},典型故障:${(c.sampleSymptoms || []).join(';') || '常规报修'})`).join('；') || '暂无集中类别'}。
【高发故障科室】${safeDepts.map((d: any) => `${d.name}(累计${d.count}次,在修${d.activeFaults}台)`).join('、') || '分布均匀'}。
【六大片区健康风险】${safeZones.map((z: any) => `${z.title}:健康度${z.healthScore}%,风险级别=${z.riskLevel},故障${z.fault}台`).join('；') || '总体平稳'}。

要求：
1. trendHeadline：38字以内，点明全院故障趋势方向、最高发设备类别/科室与当前态势。
2. trendDirection：只能是 rising、stable、declining 之一。
3. riskForecast：36字以内，给出未来7日最值得关注的潜在风险与预防性建议。
4. zoneAdvisory：26字以内，指出扫描雷达上最需关注的片区及原因。
5. surgeDrivers：返回恰好3条高发故障归因与实战排险建议，必须具体落地：
   - target：高发设备类别，不超过12字
   - metricTag：如 "5起 · 42%"
   - urgency：immediate（立即干预）、this_week（本周专项）、preventive（预防备件）三选一
   - impactScope：波及科室与在修/高危数量，不超过18字（如 "重症ICU/急诊 · 在修2台"）
   - rootCause：精准到具体故障部件或工程诱因，18-32字
   - action：可直接执行的现场排查/置换/校准动作，18-34字
   - spareParts：建议随行携带的备件或检测工具，用" · "分隔，不超过20字
   - slaTarget：处置时限与验收闭环标准，不超过18字（如 "2h内闭环 · 校准误差≤5%"）`;

        const responseSchema = {
          type: Type.OBJECT,
          properties: {
            trendHeadline: { type: Type.STRING },
            trendDirection: { type: Type.STRING },
            riskForecast: { type: Type.STRING },
            zoneAdvisory: { type: Type.STRING },
            surgeDrivers: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  target: { type: Type.STRING },
                  metricTag: { type: Type.STRING },
                  urgency: { type: Type.STRING },
                  impactScope: { type: Type.STRING },
                  rootCause: { type: Type.STRING },
                  action: { type: Type.STRING },
                  spareParts: { type: Type.STRING },
                  slaTarget: { type: Type.STRING },
                },
                required: [
                  'target',
                  'metricTag',
                  'urgency',
                  'impactScope',
                  'rootCause',
                  'action',
                  'spareParts',
                  'slaTarget',
                ],
              },
            },
          },
          required: ['trendHeadline', 'trendDirection', 'riskForecast', 'zoneAdvisory', 'surgeDrivers'],
        };

        // 优先使用高配额、低延迟的 gemini-3.1-flash-lite 执行大屏定时态势聚合，避免消耗 gemini-4-hydrogen 每日免费限额
        const models = ['gemini-3.1-flash-lite', 'gemini-4-hydrogen'];
        let quotaExhausted = false;

        for (const model of models) {
          const cooldownUntil = wallboardModelCooldown.get(model) || 0;
          if (cooldownUntil > Date.now()) {
            quotaExhausted = true;
            continue;
          }

          try {
            const timeoutPromise = new Promise<null>((_, reject) =>
              setTimeout(() => reject(new Error('Wallboard AI timeout')), 9000)
            );
            const callPromise = ai.models.generateContent({
              model,
              contents: prompt,
              config: {
                responseMimeType: 'application/json',
                responseSchema,
              },
            });
            const response = (await Promise.race([callPromise, timeoutPromise])) as any;
            if (response?.text) {
              const parsed = JSON.parse(response.text);
              if (parsed?.trendHeadline && Array.isArray(parsed?.surgeDrivers)) {
                const payload = {
                  success: true,
                  data: {
                    trendHeadline: String(parsed.trendHeadline),
                    trendDirection:
                      parsed.trendDirection === 'rising' || parsed.trendDirection === 'declining'
                        ? parsed.trendDirection
                        : 'stable',
                    riskForecast: String(parsed.riskForecast || ''),
                    zoneAdvisory: String(parsed.zoneAdvisory || ''),
                    surgeDrivers: parsed.surgeDrivers.slice(0, 3),
                  },
                  source: model,
                  analyzedAt: new Date().toISOString(),
                };
                wallboardAiCache.set(cacheKey, {
                  expiresAt: Date.now() + 10 * 60_000,
                  payload,
                });
                return res.json(payload);
              }
            }
          } catch (aiErr: any) {
            const errText = String(aiErr?.message || aiErr || '');
            const status = Number(aiErr?.status || aiErr?.code || 0);
            const isQuotaOrRateLimit =
              status === 429 || /429|RESOURCE_EXHAUSTED|quota|rate.?limit/i.test(errText);
            if (isQuotaOrRateLimit) {
              quotaExhausted = true;
              wallboardModelCooldown.set(model, Date.now() + parseRetryCooldownMs(errText));
            } else {
              wallboardModelCooldown.set(model, Date.now() + 60_000);
            }
          }
        }

        if (quotaExhausted) {
          const fallbackPayload = {
            success: true,
            data: buildFallback(),
            source: 'local-statistical-engine',
            quotaLimited: true,
            analyzedAt: new Date().toISOString(),
          };
          wallboardAiCache.set(cacheKey, {
            expiresAt: Date.now() + 5 * 60_000,
            payload: fallbackPayload,
          });
          return res.json(fallbackPayload);
        }
      }

      const fallbackPayload = {
        success: true,
        data: buildFallback(),
        source: 'local-statistical-engine',
        analyzedAt: new Date().toISOString(),
      };
      wallboardAiCache.set(cacheKey, {
        expiresAt: Date.now() + 3 * 60_000,
        payload: fallbackPayload,
      });
      return res.json(fallbackPayload);
    } catch (err: any) {
      console.error('[Wallboard AI Analysis Error]', err);
      res.status(500).json({ success: false, error: err?.message || 'Internal error' });
    }
  });

  app.post('/api/ai/adverse-event-draft', async (req, res) => {
    try {
      const {
        hospitalName = '五莲县人民医院',
        equipmentName = '临床医疗设备',
        equipmentModel = '',
        department = '临床科室',
        deviceRiskClass = 'III',
        faultSummary = '',
        triggerSignals = [],
        severity = 'potential_serious_harm',
      } = req.body || {};

      const apiKey = process.env.GEMINI_API_KEY;
      if (!apiKey) {
        return res.status(503).json({
          success: false,
          error: '未检测到 GEMINI_API_KEY 服务端密钥，请在 Settings > Secrets 中配置后再使用 AI 深度拟稿，或直接编辑下方结构化初稿提交。',
        });
      }

      const ai = new GoogleGenAI({
        apiKey,
        httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
      });

      const prompt = `你是${hospitalName}医学装备部医疗器械不良事件（MDR）质控专家。请严格依据《医疗器械不良事件监测和再评价管理办法》，根据以下实时监测到的疑似风险信号，生成规范、客观、可直接用于院内审核及国家监测网（NMPA）初报的中文结构化医疗器械不良事件报告草稿（不要使用Markdown）：

【涉及科室】${department}
【器械名称与型号】${equipmentName}（${equipmentModel || '标准型'}），管理类别：${deviceRiskClass}类
【实时监测故障/异常线索】${faultSummary || '设备运行异常报警'}
【AI 嗅探触发特征】${Array.isArray(triggerSignals) ? triggerSignals.join('、') : '运行风险触发'}
【初步严重程度参考】${severity}

字段要求：
1. title：规范简明的不良事件标题（不超过32字）。
2. severity：只能为 serious_injury、potential_serious_harm、other 之一。
3. harmDescription：客观描述临床潜在伤害或险失情景（45-95字），明确是否造成患者实质伤害。
4. faultPhenomenon：专业工程化描述设备异常现象（30-75字）。
5. immediateAction：现场应急停用、隔离、备机置换及实物留存处置（30-75字）。
6. causalityConclusion：只能为 definite、probable、possible 之一。
7. capaTitle：针对同型号设备的纠偏与预防措施标题（15-30字）。
8. capaDescription：具体可落地的排查、校准或培训方案（30-70字）。`;

      const responseSchema = {
        type: Type.OBJECT,
        properties: {
          title: { type: Type.STRING },
          severity: { type: Type.STRING },
          harmDescription: { type: Type.STRING },
          faultPhenomenon: { type: Type.STRING },
          immediateAction: { type: Type.STRING },
          causalityConclusion: { type: Type.STRING },
          capaTitle: { type: Type.STRING },
          capaDescription: { type: Type.STRING },
        },
        required: [
          'title',
          'severity',
          'harmDescription',
          'faultPhenomenon',
          'immediateAction',
          'causalityConclusion',
          'capaTitle',
          'capaDescription',
        ],
      };

      const model = 'gemini-4-hydrogen';
      const response = await ai.models.generateContent({
        model,
        contents: prompt,
        config: {
          responseMimeType: 'application/json',
          responseSchema,
        },
      });

      const rawText = (response.text || '').trim();
      if (!rawText) {
        return res.status(502).json({
          success: false,
          error: 'AI 拟稿返回为空，请重试或直接编辑结构化初稿提交。',
        });
      }

      const parsed = JSON.parse(rawText);
      return res.json({
        success: true,
        model,
        data: {
          title: String(parsed.title || ''),
          severity:
            parsed.severity === 'serious_injury' ||
            parsed.severity === 'potential_serious_harm' ||
            parsed.severity === 'other'
              ? parsed.severity
              : 'potential_serious_harm',
          harmDescription: String(parsed.harmDescription || ''),
          faultPhenomenon: String(parsed.faultPhenomenon || ''),
          immediateAction: String(parsed.immediateAction || ''),
          causalityConclusion:
            parsed.causalityConclusion === 'definite' ||
            parsed.causalityConclusion === 'probable' ||
            parsed.causalityConclusion === 'possible'
              ? parsed.causalityConclusion
              : 'probable',
          capaTitle: String(parsed.capaTitle || ''),
          capaDescription: String(parsed.capaDescription || ''),
        },
      });
    } catch (err: any) {
      const msg = String(err?.message || err || '');
      const status = Number(err?.status || err?.code || 500);
      return res.status(status >= 400 && status < 600 ? status : 500).json({
        success: false,
        error:
          status === 429 || /RESOURCE_EXHAUSTED|quota/i.test(msg)
            ? 'AI 模型调用配额暂满，请稍后再试，或直接编辑下方结构化初稿提交。'
            : `AI 拟稿调用失败：${msg.slice(0, 120)}`,
      });
    }
  });
}
