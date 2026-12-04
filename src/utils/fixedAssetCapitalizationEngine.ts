import type {
  AssetAccountingDecision,
  AssetValuationBasis,
  CapitalizationEvaluationInput,
  CapitalizationEvaluationResult
} from '../types/fixedAssetInboundTypes';

interface GbCategoryGuess {
  code: string;
  name: string;
  depreciationYears: number;
}

/**
 * 根据设备名称与类别自动推荐 GB/T 14885 国标固定资产分类编码与公立医院标准折旧年限
 */
export function inferGbFixedAssetCategory(
  equipmentName: string,
  category?: string,
  valuationBasis?: AssetValuationBasis
): GbCategoryGuess {
  const text = `${equipmentName || ''} ${category || ''}`.toLowerCase();

  if (valuationBasis === 'general_equipment' || /(电脑|计算机|工作站|服务器|pda|打印机|扫描枪|平板)/.test(text)) {
    return { code: 'A02010100', name: '通用办公与信息化电子设备', depreciationYears: 5 };
  }
  if (/(ct|核磁|mri|磁共振|dsa|dr|x射线|x光|乳腺机|c臂|胃肠机|骨密度)/.test(text)) {
    return { code: 'A02320300', name: '医用射线与大型影像诊断设备', depreciationYears: 8 };
  }
  if (/(超声|b超|彩超|多普勒)/.test(text)) {
    return { code: 'A02320400', name: '医用超声诊断设备', depreciationYears: 6 };
  }
  if (/(内镜|胃镜|肠镜|腹腔镜|支气管镜|宫腔镜|膀胱镜|腔镜)/.test(text)) {
    return { code: 'A02320500', name: '医用内窥镜与微创诊疗设备', depreciationYears: 6 };
  }
  if (/(生化|免疫|血球|血凝|pcr|核酸|离心机|酶标|尿液|微生物|检验|质谱)/.test(text)) {
    return { code: 'A02320700', name: '临床检验分析仪器', depreciationYears: 5 };
  }
  if (/(呼吸机|监护仪|除颤|心电|血透|透析|注射泵|输液泵|ecmo|抢救|急救)/.test(text)) {
    return { code: 'A02321200', name: '急救、生命支持及监护设备', depreciationYears: 6 };
  }
  if (/(麻醉|电刀|手术床|无影灯|超声刀|手术机器人|电凝)/.test(text)) {
    return { code: 'A02320100', name: '手术室及麻醉专用设备', depreciationYears: 6 };
  }
  if (/(灭菌|消毒|清洗机|层流|氧舱|制氧|低温等离子)/.test(text)) {
    return { code: 'A02322500', name: '消毒灭菌及医用保障设备', depreciationYears: 8 };
  }
  if (/(康复|理疗|牵引|激光|微波|治疗仪)/.test(text)) {
    return { code: 'A02321900', name: '物理治疗及康复医学设备', depreciationYears: 6 };
  }
  return { code: 'A02329900', name: '其他医疗专用仪器设备', depreciationYears: 6 };
}

export const ASSET_DECISION_LABELS: Record<AssetAccountingDecision, string> = {
  fixed_asset: '入库固定资产（财务转固建卡）',
  low_value_durable: '入低值耐用品台账（不入固资）',
  consumable_expense: '费用化/低值易耗品（不入固资）',
  external_memo_asset: '投放/租赁备查台账（禁转固）',
  original_value_upgrade: '既有固定资产原值调增（升级改造）'
};

/**
 * 依据《政府会计制度》与公立医院国有资产管理规范，自动判定采购安装设备/器械的资产入账口径：
 * 1. 非医院自有产权（投放/租赁/试用/借用）→ 仅入备查台账，禁止财务转固；
 * 2. 既有设备重大功能升级/加装模块 → 走既有资产原值调增；
 * 3. 医疗专用设备单价 ≥ 1,500 元且预计寿命 > 1 年 → 固定资产；
 * 4. 通用设备单价 ≥ 1,000 元且预计寿命 > 1 年 → 固定资产；
 * 5. 大批同类耐用物资（数量 ≥ 5 且总价 ≥ 5,000 元且寿命 > 1 年）→ 固定资产；
 * 6. 未达固资阈值但耐用年限 > 1 年且单价 ≥ 200 元 → 低值耐用品；
 * 7. 其余归入费用化/低值易耗品。
 */
export function evaluateFixedAssetCapitalization(
  input: CapitalizationEvaluationInput
): CapitalizationEvaluationResult {
  const unitPrice = Math.max(0, Number(input.unitPrice) || 0);
  const quantity = Math.max(1, Math.round(Number(input.quantity) || 1));
  const totalAmount = unitPrice * quantity;
  const lifespan = Number(input.expectedLifespanYears ?? 5);
  const ownership = String(input.assetOwnership || '医院自有').trim();
  const valuationBasis: AssetValuationBasis =
    input.valuationBasis ||
    (/(电脑|计算机|工作站|服务器|pda|打印机|办公|非医)/.test(
      `${input.equipmentName || ''} ${input.category || ''}`.toLowerCase()
    )
      ? 'general_equipment'
      : 'medical_specialized');

  const gb = inferGbFixedAssetCategory(input.equipmentName, input.category, valuationBasis);
  const thresholdYuan = valuationBasis === 'general_equipment' ? 1000 : 1500;
  const matchedRules: string[] = [];

  // 规则 1：产权校验（非自有产权不得做医院固定资产转固）
  if (/(投放|租赁|试用|借用|代管|厂商自有)/.test(ownership)) {
    matchedRules.push(`产权属性为「${ownership}」，非医院自有产权`);
    matchedRules.push('依据《政府会计准则第3号——固定资产》，无所有权资产不得计入固定资产总账');
    return {
      decision: 'external_memo_asset',
      decisionLabel: ASSET_DECISION_LABELS.external_memo_asset,
      shouldCreateFixedAssetCard: false,
      thresholdYuan,
      matchedRules,
      accountingHint: '仅登记医工运行与质控备查台账，不向财务系统发起固定资产入库建卡。',
      gbCategoryCode: gb.code,
      gbCategoryName: gb.name,
      defaultDepreciationYears: 0,
      depreciationMethod: '不计提折旧',
      residualRate: 0
    };
  }

  // 规则 2：既有大型设备重大技术升级/模块扩建
  if (input.isUpgradeToExisting || valuationBasis === 'upgrade_module') {
    matchedRules.push('属于对医院既有在用固定资产的重大功能升级/加装模块');
    matchedRules.push('应办理既有固定资产原值调增单，而非新建独立资产卡片');
    return {
      decision: 'original_value_upgrade',
      decisionLabel: ASSET_DECISION_LABELS.original_value_upgrade,
      shouldCreateFixedAssetCard: true,
      thresholdYuan,
      matchedRules,
      accountingHint: '验收通过后推送财务系统办理原资产卡片价值调增，并重新测算剩余折旧年限。',
      gbCategoryCode: gb.code,
      gbCategoryName: gb.name,
      defaultDepreciationYears: gb.depreciationYears,
      depreciationMethod: '年限平均法(直线折旧)',
      residualRate: 0
    };
  }

  // 规则 3：单价 + 预计使用年限达标
  if (lifespan > 1 && unitPrice >= thresholdYuan) {
    matchedRules.push(
      `${valuationBasis === 'general_equipment' ? '通用设备' : '医疗专用设备'}单价 ¥${unitPrice.toLocaleString()} ≥ ¥${thresholdYuan.toLocaleString()} 固资红线`
    );
    matchedRules.push(`预计使用年限 ${lifespan} 年 (>1年) 且产权归属「${ownership}」`);
    return {
      decision: 'fixed_asset',
      decisionLabel: ASSET_DECISION_LABELS.fixed_asset,
      shouldCreateFixedAssetCard: true,
      thresholdYuan,
      matchedRules,
      accountingHint: '需依次完成开箱核验、性能检测、临床培训与五方会签后，自动生成固定资产入库单并推送财务建卡。',
      gbCategoryCode: gb.code,
      gbCategoryName: gb.name,
      defaultDepreciationYears: lifespan > 1 ? Math.round(lifespan) : gb.depreciationYears,
      depreciationMethod: '年限平均法(直线折旧)',
      residualRate: 0
    };
  }

  // 规则 4：大批同类耐用物资
  if (
    lifespan > 1 &&
    (input.isBulkPurchase || valuationBasis === 'bulk_durable') &&
    quantity >= 5 &&
    totalAmount >= 5000
  ) {
    matchedRules.push(`单价虽低于 ¥${thresholdYuan}，但成批购置 ${quantity} 台/套（合计 ¥${totalAmount.toLocaleString()} ≥ ¥5,000）`);
    matchedRules.push('符合《政府会计制度》大批同类耐用物资纳入固定资产管理口径');
    return {
      decision: 'fixed_asset',
      decisionLabel: ASSET_DECISION_LABELS.fixed_asset,
      shouldCreateFixedAssetCard: true,
      thresholdYuan,
      matchedRules,
      accountingHint: '按大批同类固定资产办理验收转固与入库建卡，建议财务按批次卡片或逐台卡片核算。',
      gbCategoryCode: gb.code,
      gbCategoryName: gb.name,
      defaultDepreciationYears: Math.max(3, Math.round(lifespan)),
      depreciationMethod: '年限平均法(直线折旧)',
      residualRate: 0
    };
  }

  // 规则 5：未达固资阈值但耐用超过 1 年 → 低值耐用品
  if (lifespan > 1 && unitPrice >= 200) {
    matchedRules.push(`单价 ¥${unitPrice.toLocaleString()} 低于固定资产标准线（¥${thresholdYuan}）`);
    matchedRules.push(`预计使用年限 ${lifespan} 年 (>1年)，归入科室低值耐用品台账管理`);
    return {
      decision: 'low_value_durable',
      decisionLabel: ASSET_DECISION_LABELS.low_value_durable,
      shouldCreateFixedAssetCard: false,
      thresholdYuan,
      matchedRules,
      accountingHint: '不办理固定资产财务转固；财务按一次性摊销计入当期业务支出，医工端保留科室耐用品实物台账。',
      gbCategoryCode: gb.code,
      gbCategoryName: gb.name,
      defaultDepreciationYears: 1,
      depreciationMethod: '一次性摊销',
      residualRate: 0
    };
  }

  // 规则 6：低值易耗品/常规维修配件费用化
  matchedRules.push(`单价 ¥${unitPrice.toLocaleString()} 且不符合固定资产或低值耐用品入账标准`);
  matchedRules.push('按低值易耗品或当期维保成本直接费用化核算');
  return {
    decision: 'consumable_expense',
    decisionLabel: ASSET_DECISION_LABELS.consumable_expense,
    shouldCreateFixedAssetCard: false,
    thresholdYuan,
    matchedRules,
    accountingHint: '不进入固定资产入库队列，财务凭发票与验收单直接做费用报销核销。',
    gbCategoryCode: gb.code,
    gbCategoryName: gb.name,
    defaultDepreciationYears: 0,
    depreciationMethod: '一次性摊销',
    residualRate: 0
  };
}
