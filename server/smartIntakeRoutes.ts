import type { Express } from 'express';
import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
import type { MedicalEquipment } from '../src/types';

export interface SmartIntakeRouteDeps {
  getEquipment: () => MedicalEquipment[];
}

const SMART_INTAKE_MODEL = 'gemini-4-hydrogen';
const SMART_INTAKE_FALLBACK_MODEL = 'gemini-3.5-flash-lite';

const createGeminiClient = (): GoogleGenAI => {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    const err = new Error('服务端尚未配置 GEMINI_API_KEY，无法调用 AI 深度补全引擎，请先检查服务端环境变量配置。') as Error & { statusCode?: number };
    err.statusCode = 503;
    throw err;
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build'
      }
    }
  });
};

export function registerSmartIntakeRoutes(app: Express, deps: SmartIntakeRouteDeps) {
  app.post('/api/equipment/smart-intake-infer', async (req, res) => {
    try {
      const {
        name = '',
        model = '',
        sn = '',
        manufacturer = '',
        registrationNo = '',
        usageLocation = '',
        inboundDate = '',
        categoryCandidates = [],
        departmentNames = [],
        engineerCandidates = []
      } = req.body || {};

      const cleanName = String(name).trim();
      const cleanModel = String(model).trim();
      const cleanReg = String(registrationNo).trim();

      if (!cleanName && !cleanModel && !cleanReg) {
        return res.status(400).json({
          success: false,
          error: '请至少填写设备名称、规格型号或注册证号后再使用 AI 深度识别'
        });
      }

      const ai = createGeminiClient();

      // 从在册台账提取少量相似设备作为医院实务上下文参考
      const lowName = cleanName.toLowerCase();
      const allEq = deps.getEquipment().filter(e => e.categoryNo !== '99');
      const similarSamples = allEq
        .filter(e => {
          const en = (e.name || '').toLowerCase();
          return (
            (lowName.length >= 2 && (en.includes(lowName) || lowName.includes(en))) ||
            (cleanReg.length >= 6 && (e.registrationNo || '').includes(cleanReg))
          );
        })
        .slice(0, 8)
        .map(e => ({
          name: e.name,
          model: e.model,
          category: `${e.categoryNo || ''} ${e.category || ''}`.trim(),
          level1: e.level1Category || '',
          level2: e.level2Category || '',
          department: e.department || '',
          manager: e.manager || ''
        }));

      const compactCategories = (Array.isArray(categoryCandidates) ? categoryCandidates : [])
        .slice(0, 120)
        .map((c: any) => ({
          id: String(c.id || ''),
          code: String(c.categoryCode || ''),
          cat: String(c.categoryName || ''),
          l1: String(c.level1Name || ''),
          l2: String(c.level2Name || '')
        }));

      const compactDepts = (Array.isArray(departmentNames) ? departmentNames : [])
        .slice(0, 120)
        .map((d: any) => String(d || '').trim())
        .filter(Boolean);

      const compactEngineers = (Array.isArray(engineerCandidates) ? engineerCandidates : [])
        .slice(0, 30)
        .map((e: any) => ({
          name: String(e.name || ''),
          dept: String(e.departmentName || ''),
          role: String(e.role || ''),
          specialties: Array.isArray(e.specialties) ? e.specialties.slice(0, 4) : []
        }));

      const prompt = [
        '你是中国三级/二级甲等医院医学工程处资深医疗设备建档专家。请根据待入库设备信息，结合国家 NMPA《医疗器械分类目录》主数据、本院科室目录、医工专长与历史台账参考，完成精准归口与字段补全。',
        '严格要求：',
        '1. categoryMasterId 必须优先从「本院 NMPA 分类主数据候选」的 id 中精确选择最匹配的一项；若确无完全匹配项，再给出标准 categoryCode(01-22)、level1Category、level2Category。',
        '2. recommendedDepartment 必须从「本院标准科室清单」中选择完全一致的科室名称。',
        '3. recommendedManager 必须从「医工责任人候选」中选择完全一致的姓名。',
        '4. manufactureDate 仅在可从序列号/铭牌规则明确解析出合法日期时返回 YYYY-MM-DD，否则留空字符串。',
        '5. suggestedManufacturer 仅在型号/名称可明确识别生产厂家且输入厂家为空时返回。',
        '6. productValidityYears 返回该类医疗设备的常规设计使用年限整数（通常 5~10 年）。',
        '',
        `待入库设备：${JSON.stringify({
          name: cleanName,
          model: cleanModel,
          sn: String(sn).trim(),
          manufacturer: String(manufacturer).trim(),
          registrationNo: cleanReg,
          usageLocation: String(usageLocation).trim(),
          inboundDate: String(inboundDate).trim()
        })}`,
        `本院历史相似设备参考：${JSON.stringify(similarSamples)}`,
        `本院 NMPA 分类主数据候选：${JSON.stringify(compactCategories)}`,
        `本院标准科室清单：${JSON.stringify(compactDepts)}`,
        `医工责任人候选：${JSON.stringify(compactEngineers)}`
      ].join('\n');

      const baseConfig: Record<string, any> = {
        thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            categoryMasterId: { type: Type.STRING, description: '命中的主数据项 id，可为空' },
            categoryCode: { type: Type.STRING, description: 'NMPA 2位大类码，如 06、07、08' },
            level1Category: { type: Type.STRING, description: '一级分类名称' },
            level2Category: { type: Type.STRING, description: '二级分类名称' },
            riskClass: { type: Type.STRING, description: 'I类 / II类 / III类' },
            categoryReason: { type: Type.STRING, description: '分类判定依据，25字以内' },
            recommendedDepartment: { type: Type.STRING, description: '推荐本院标准使用科室名称' },
            departmentReason: { type: Type.STRING, description: '科室推荐依据，25字以内' },
            recommendedManager: { type: Type.STRING, description: '推荐责任工程师姓名' },
            managerReason: { type: Type.STRING, description: '责任人分配依据，25字以内' },
            manufactureDate: { type: Type.STRING, description: '若可从SN明确解析则返回 YYYY-MM-DD，否则空字符串' },
            suggestedManufacturer: { type: Type.STRING, description: '若可从型号/品名识别原厂则返回厂家名，否则空字符串' },
            productValidityYears: { type: Type.INTEGER, description: '建议设计使用寿命年数，如 8 或 10' }
          }
        }
      };

      let response: any = null;
      const modelChain = [
        { model: SMART_INTAKE_MODEL, useThinking: true },
        { model: SMART_INTAKE_FALLBACK_MODEL, useThinking: false }
      ];
      let lastErr: any = null;
      for (let idx = 0; idx < modelChain.length; idx++) {
        const item = modelChain[idx];
        const cfg = { ...baseConfig };
        if (!item.useThinking) delete cfg.thinkingConfig;
        try {
          response = await ai.models.generateContent({
            model: item.model,
            contents: prompt,
            config: cfg
          });
          lastErr = null;
          break;
        } catch (callErr: any) {
          lastErr = callErr;
          const st = Number(callErr?.statusCode || callErr?.status || 0);
          const msg = String(callErr?.message || '').toLowerCase();
          const transient = st === 503 || st === 429 || st >= 500 || msg.includes('unavailable') || msg.includes('high demand');
          if (!transient || idx === modelChain.length - 1) throw callErr;
        }
      }
      if (lastErr || !response) throw lastErr || new Error('AI 推理服务无响应');

      const rawText = (response.text || '{}').trim();
      const parsed = JSON.parse(rawText);

      return res.json({
        success: true,
        data: parsed
      });
    } catch (err: any) {
      const status = Number(err?.statusCode || err?.status || 500);
      console.error('[Smart Intake AI Infer Error]', err?.message || err);
      return res.status(status >= 400 && status < 600 ? status : 500).json({
        success: false,
        error: err?.message || 'AI 智能入库推演失败'
      });
    }
  });
}
