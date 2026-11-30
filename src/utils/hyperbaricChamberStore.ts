// ============================================================================
// 医用氧舱维护、压缩空气水分/油气人工实测与年检必备资料库持久化存储
// 依据：TSG 24-2015《氧舱安全技术监察规程》、GB/T 12130《医用空气加压氧舱》、GB 50751《医用气体工程技术规范》
// ============================================================================

export const HYPERBARIC_CHAMBER_UPDATED_EVENT = 'medtech:hyperbaric-chamber-updated';

const AIR_QUALITY_TESTS_KEY = 'med_hyperbaric_air_quality_tests_v1';
const SELF_INSPECTIONS_KEY = 'med_hyperbaric_self_inspections_v1';
const ANNUAL_DOSSIER_KEY = 'med_hyperbaric_annual_dossier_v1';
const CHAMBER_PROFILE_KEY = 'med_hyperbaric_chamber_profile_v1';

// 法定标准限值（GB 50751-2012 / GB/T 12130-2020 / ISO 8573-1:2010 压缩空气品质）
export const AIR_QUALITY_STANDARDS = {
  maxDewPointC: -20, // 露点温度 ≤ -20℃ (常压露点)
  maxMoistureMgM3: 67, // 含水量 ≤ 67 mg/Nm³
  minTempC: 5, // 压缩空气采样温度下限 ℃
  maxTempC: 40, // 压缩空气采样温度上限 ℃
  maxOilVaporMgM3: 0.1, // 油气/油雾含量 ≤ 0.10 mg/Nm³
  // 颗粒物限值（个/m³，ISO 8573-1 Class 1 洁净优级 / Class 2 医用呼吸压缩空气合格基准）
  particleClass1: {
    p01to05: 20000, // 0.1 < d ≤ 0.5 μm
    p05to10: 400, // 0.5 < d ≤ 1.0 μm
    p10to50: 10 // 1.0 < d ≤ 5.0 μm
  },
  particleClass2: {
    p01to05: 400000, // 0.1 < d ≤ 0.5 μm
    p05to10: 6000, // 0.5 < d ≤ 1.0 μm
    p10to50: 100 // 1.0 < d ≤ 5.0 μm
  },
  recommendedTestCycleDays: 30, // 建议每月至少检测 1 次
  maxStaticResistanceOhm: 4.0, // 防静电接地电阻 ≤ 4.0 Ω
  maxViewportYears: 10, // 有机玻璃观察窗满 10 年强制更换
  maxViewportCycles: 5000 // 或累计加压满 5000 次强制更换
} as const;

export type ParticleIsoClass = 'ISO 1级' | 'ISO 2级' | '超标';

export interface HyperbaricChamberProfile {
  chamberName: string;
  model: string;
  manufacturer: string;
  department: string;
  location: string;
  registrationCode: string; // 20位特种设备代码
  regCertNo: string; // 特种设备使用登记证号
  designPressureMPa: number;
  workingPressureMPa: number;
  seatCount: number;
  commissionDate: string;
  inspectionAgency: string;
  lastAnnualInspectDate: string;
  nextAnnualInspectDate: string;
  viewportInstallDate: string;
  viewportAccumulatedCycles: number;
  safetyManager: string;
  chiefOperator: string;
}

export interface StoredFileAttachment {
  id: string;
  fileName: string;
  mimeType: string;
  dataUrl: string;
  uploadedAt: string;
  uploadedBy?: string;
}

export interface AirQualityManualTestRecord {
  id: string;
  voucherCode: string; // 原始检测单据编号
  testedAt: string; // YYYY-MM-DD HH:mm
  samplePoint: string; // 检测采样点（氧舱压缩空气总管 / 全院医用压缩空气站出口）
  dewPointC: number; // 实测常压露点 ℃（≤ -20℃ 合格）
  moistureMgM3: number; // 实测含水量 mg/Nm³（≤ 67 mg/Nm³ 合格）
  temperatureC: number; // 实测压缩空气温度 ℃（仪器人工抄录）
  moisturePass: boolean;
  moistureMethod: string; // 检测仪表/检测管型号
  oilVaporMgM3: number; // 实测油气/油雾含量 mg/Nm³（≤ 0.10 mg/Nm³ 合格）
  oilPass: boolean;
  oilMethod: string;
  /** 颗粒物计数（个/m³，仪器人工抄录三通道） */
  particle01to05: number; // 0.1 < d ≤ 0.5 μm
  particle05to10: number; // 0.5 < d ≤ 1.0 μm
  particle10to50: number; // 1.0 < d ≤ 5.0 μm
  particlePass: boolean;
  particleIsoClass: ParticleIsoClass;
  overallPass: boolean;
  inspector: string; // 现场检测/抄录人
  reviewer: string; // 复核确认人
  fieldPhotoDataUrl?: string; // 现场检测仪屏幕/检测管拍照
  fieldPhotoName?: string;
  voucherDataUrl?: string; // 工作人员保留的原始纸质检测单据拍照/PDF扫描件
  voucherFileName?: string;
  voucherMimeType?: string;
  voucherRetainedLocation: string; // 纸质原件留存位置/档案盒号
  notes?: string;
}

export type SelfInspectCategoryKey =
  | 'vessel_structure'
  | 'safety_accessories'
  | 'air_oxygen_supply'
  | 'electrical_grounding'
  | 'staff_records';

export interface SelfInspectionChecklistTemplateItem {
  id: string;
  category: SelfInspectCategoryKey;
  categoryTitle: string;
  code: string;
  title: string;
  requirement: string;
  defaultValueHint?: string;
  isAirQualityLink?: 'moisture' | 'oil';
}

export interface SelfInspectionItemResult {
  itemId: string;
  code: string;
  category: SelfInspectCategoryKey;
  title: string;
  requirement: string;
  result: 'pass' | 'rectify' | 'na';
  measuredValue?: string;
  remark?: string;
}

export interface HyperbaricSelfInspectionRecord {
  id: string;
  reportNo: string;
  inspectionType: '月度定期巡检' | '季度自查' | '年度安全自查报告' | '特检院迎检前专项自查';
  inspectDate: string; // YYYY-MM-DD
  chamberName: string;
  inspector: string;
  reviewer: string;
  chamberCyclesAtInspect: number;
  staticResistanceOhm: number;
  oxygenAlarmThresholdPct: number;
  linkedAirTestId?: string;
  airDewPointC?: number;
  airMoistureMgM3?: number;
  airOilVaporMgM3?: number;
  items: SelfInspectionItemResult[];
  passCount: number;
  rectifyCount: number;
  naCount: number;
  overallConclusion: '合格' | '限期整改' | '停用整改';
  rectificationNotes?: string;
  fieldPhotos: StoredFileAttachment[];
  signedVoucher?: StoredFileAttachment; // 纸质签字自查报告原始扫描/拍照件
  createdAt: string;
}

export interface HyperbaricAnnualDossierItem {
  id: string;
  orderNo: string; // '01' ~ '10'
  title: string;
  category: '注册与出厂文件' | '检验与自查报告' | '安全附件与计量' | '压缩空气品质原件' | '人员持证与演练';
  regulationRef: string;
  mandatory: boolean;
  requirementDesc: string;
  status: 'ready' | 'expiring' | 'missing';
  docNo: string;
  expiryDate?: string; // 选填：有有效期的证照/校验报告
  physicalArchiveRef: string; // 纸质原始单据归档盒号
  updatedBy: string;
  updatedAt: string;
  notes?: string;
  attachments: StoredFileAttachment[];
  autoLinkType?: 'air_quality_vouchers' | 'self_inspection_reports';
}

// ============================================================================
// 《医用氧舱安全自查报告》标准巡检项目模板（20项，5大法定章节）
// ============================================================================

export const HYPERBARIC_SELF_INSPECTION_TEMPLATE: SelfInspectionChecklistTemplateItem[] = [
  // 一、舱体结构与承压部件
  {
    id: 'HC-01',
    category: 'vessel_structure',
    categoryTitle: '一、舱体结构与承压部件',
    code: '1.1',
    title: '氧舱舱体外观、焊缝及防腐涂层',
    requirement: '舱体表面无明显锈蚀、鼓包、变形、机械损伤，焊缝及接管角焊缝无裂纹泄漏',
    defaultValueHint: '外观完好，无锈蚀渗漏'
  },
  {
    id: 'HC-02',
    category: 'vessel_structure',
    categoryTitle: '一、舱体结构与承压部件',
    code: '1.2',
    title: '主舱门、过渡舱门及递物筒联锁装置',
    requirement: '舱门密封圈无老化龟裂，递物筒双门机械安全联锁灵敏可靠（带压不可开启）',
    defaultValueHint: '联锁有效，密封良好'
  },
  {
    id: 'HC-03',
    category: 'vessel_structure',
    categoryTitle: '一、舱体结构与承压部件',
    code: '1.3',
    title: '观察窗与照明窗有机玻璃状态及寿命',
    requirement: '有机玻璃透光清晰无银纹/裂纹；使用年限≤10年且累计加压次数≤5000次',
    defaultValueHint: '无银纹老化，未超年限/次数'
  },
  {
    id: 'HC-04',
    category: 'vessel_structure',
    categoryTitle: '一、舱体结构与承压部件',
    code: '1.4',
    title: '配套压缩空气储气罐本体及排污阀',
    requirement: '储气罐本体完好无渗漏，底部排污阀启闭顺畅，已落实班前/每日排水排油',
    defaultValueHint: '已排污，罐体无异常'
  },

  // 二、安全附件与紧急保护装置
  {
    id: 'HC-05',
    category: 'safety_accessories',
    categoryTitle: '二、安全附件与紧急保护装置',
    code: '2.1',
    title: '氧舱及储气罐安全阀校验状态',
    requirement: '安全阀铅封完好、整定压力符合设计要求，年度校验在有效期内',
    defaultValueHint: '校验有效，铅封完好'
  },
  {
    id: 'HC-06',
    category: 'safety_accessories',
    categoryTitle: '二、安全附件与紧急保护装置',
    code: '2.2',
    title: '压力表（控制台/舱内/供氧/储气罐）检定',
    requirement: '精度不低于1.6级、表盘刻度清晰、工作压力红线标注明确，半年强检有效',
    defaultValueHint: '半年检定有效，零位准确'
  },
  {
    id: 'HC-07',
    category: 'safety_accessories',
    categoryTitle: '二、安全附件与紧急保护装置',
    code: '2.3',
    title: '舱内测氧仪校准及高氧报警功能',
    requirement: '测氧仪计量校准有效，氧浓度达23%时声光报警灵敏，氧传感器未超效期',
    defaultValueHint: '实测空气20.9%，23%报警正常'
  },
  {
    id: 'HC-08',
    category: 'safety_accessories',
    categoryTitle: '二、安全附件与紧急保护装置',
    code: '2.4',
    title: '紧急泄压阀与应急呼吸吸氧装具',
    requirement: '紧急泄压阀动作顺畅（规定时间内可降至常压），应急面罩完好清洁无漏气',
    defaultValueHint: '泄压响应正常，面罩完好'
  },
  {
    id: 'HC-09',
    category: 'safety_accessories',
    categoryTitle: '二、安全附件与紧急保护装置',
    code: '2.5',
    title: '舱内消防水喷淋灭火系统',
    requirement: '消防水罐液位≥80%、驱动气源压力达标，舱内/外手动触发阀及喷头无堵塞',
    defaultValueHint: '水位正常，压力达标'
  },

  // 三、供排气、压缩空气品质与供氧系统
  {
    id: 'HC-10',
    category: 'air_oxygen_supply',
    categoryTitle: '三、供排气与压缩空气品质系统',
    code: '3.1',
    title: '无油空压机、冷干机及三级精密过滤器',
    requirement: '主备无油空压机切换正常、冷干机露点稳定、三级精密滤芯压差正常无超期',
    defaultValueHint: '运行平稳，滤芯压差正常'
  },
  {
    id: 'HC-11',
    category: 'air_oxygen_supply',
    categoryTitle: '三、供排气与压缩空气品质系统',
    code: '3.2',
    title: '医用压缩空气水分（露点/含水量）人工实测',
    requirement: '人工实测常压露点≤-20℃（或含水量≤67 mg/m³），已拍照录入并留存原始单据',
    defaultValueHint: '露点 ≤ -20℃',
    isAirQualityLink: 'moisture'
  },
  {
    id: 'HC-12',
    category: 'air_oxygen_supply',
    categoryTitle: '三、供排气与压缩空气品质系统',
    code: '3.3',
    title: '医用压缩空气油气/油雾含量人工实测',
    requirement: '人工实测油气/油雾含量≤0.10 mg/m³，无异味，已拍照录入并留存原始检测单据',
    defaultValueHint: '油气 ≤ 0.10 mg/m³',
    isAirQualityLink: 'oil'
  },
  {
    id: 'HC-13',
    category: 'air_oxygen_supply',
    categoryTitle: '三、供排气与压缩空气品质系统',
    code: '3.4',
    title: '供氧管路、减压器及排氧室外排放口',
    requirement: '氧气管路严格禁油、压力0.40–0.60 MPa稳定无泄漏，排氧口高于屋面且远离火源',
    defaultValueHint: '供氧0.45 MPa，严密禁油'
  },

  // 四、电气安全、防静电与通讯监控
  {
    id: 'HC-14',
    category: 'electrical_grounding',
    categoryTitle: '四、电气安全、防静电与通讯监控',
    code: '4.1',
    title: '舱内电气隔离与安全电压（≤24V）',
    requirement: '舱内照明采用外照式冷光源，舱内线路及设备电压严格≤24V，无裸露及打火隐患',
    defaultValueHint: '外照明正常，舱内电压≤24V'
  },
  {
    id: 'HC-15',
    category: 'electrical_grounding',
    categoryTitle: '四、电气安全、防静电与通讯监控',
    code: '4.2',
    title: '舱体与管路防静电接地电阻检测',
    requirement: '防静电接地线连接牢固，实测接地电阻≤4.0Ω；舱内采用阻燃防静电织物',
    defaultValueHint: '实测 ≤ 4.0Ω'
  },
  {
    id: 'HC-16',
    category: 'electrical_grounding',
    categoryTitle: '四、电气安全、防静电与通讯监控',
    code: '4.3',
    title: '双向对讲通讯、应急呼叫与视频监控',
    requirement: '控制台与舱内双向对讲清晰无杂音，监控无盲区，应急UPS断电切换照明通讯有效',
    defaultValueHint: '音画清晰，UPS备用正常'
  },
  {
    id: 'HC-17',
    category: 'electrical_grounding',
    categoryTitle: '四、电气安全、防静电与通讯监控',
    code: '4.4',
    title: '舱内专用空调及温湿度控制',
    requirement: '外置式冷水机组运行稳定，舱内温度18–26℃可控，无冷媒泄漏及滴水',
    defaultValueHint: '舱温22.5℃，运行正常'
  },

  // 五、人员持证、管理制度与运行台账
  {
    id: 'HC-18',
    category: 'staff_records',
    categoryTitle: '五、人员持证与运行管理台账',
    code: '5.1',
    title: '操舱人员、维护人员及安全管理员持证上岗',
    requirement: '均持有有效期内《特种设备作业人员证》及卫生健康部门高压氧上岗培训合格证',
    defaultValueHint: '全员持证，均在有效期内'
  },
  {
    id: 'HC-19',
    category: 'staff_records',
    categoryTitle: '五、人员持证与运行管理台账',
    code: '5.2',
    title: '氧舱运行日志、进舱安检与维护记录',
    requirement: '每班记录完整连续，严格落实进舱禁带火种/易燃物安检，维保记录签字齐全',
    defaultValueHint: '台账连续完整，安检到位'
  },
  {
    id: 'HC-20',
    category: 'staff_records',
    categoryTitle: '五、人员持证与运行管理台账',
    code: '5.3',
    title: '氧舱安全制度与年度应急救援演练',
    requirement: '操作规程及警示标识上墙清晰，每年至少开展1次停电/火灾/应急减压演练并留档',
    defaultValueHint: '制度上墙，已开展年度演练'
  }
];

// ============================================================================
// 预置五莲县人民医院医用氧舱真实业务口径种子数据
// ============================================================================

const DEFAULT_CHAMBER_PROFILE: HyperbaricChamberProfile = {
  chamberName: '医用空气加压氧舱（16人双舱四门）',
  model: 'YC2800/0.3-16VII',
  manufacturer: '烟台宏远氧业股份有限公司',
  department: '康复医学科 / 高压氧治疗中心',
  location: '医技综合楼 1F 西侧高压氧室',
  registrationCode: '21903711212021070001',
  regCertNo: '容17鲁L00319(25)',
  designPressureMPa: 0.3,
  workingPressureMPa: 0.2,
  seatCount: 16,
  commissionDate: '2021-08-16',
  inspectionAgency: '日照市特种设备检验科学研究院',
  lastAnnualInspectDate: '2026-01-20',
  nextAnnualInspectDate: '2027-01-20',
  viewportInstallDate: '2021-08-16',
  viewportAccumulatedCycles: 2486,
  safetyManager: '王建国',
  chiefOperator: '周敏'
};

const DEFAULT_AIR_QUALITY_TESTS: AirQualityManualTestRecord[] = [
  {
    id: 'AQ-20261125-01',
    voucherCode: 'KQPZ-20261125-01',
    testedAt: '2026-11-25 09:30',
    samplePoint: '医用氧舱无油空压储气罐出口总管（含全院压缩空气支路复核）',
    dewPointC: -28.4,
    moistureMgM3: 38.5,
    temperatureC: 21.4,
    moisturePass: true,
    moistureMethod: 'SUTO S600 压缩空气质量检测仪（人工抄录）',
    oilVaporMgM3: 0.03,
    oilPass: true,
    oilMethod: 'SUTO S600 光离子油雾传感器 + 德尔格检测盒复核',
    particle01to05: 1240,
    particle05to10: 68,
    particle10to50: 4,
    particlePass: true,
    particleIsoClass: 'ISO 1级',
    overallPass: true,
    inspector: '王建国',
    reviewer: '周敏',
    voucherRetainedLocation: '高压氧室资料柜 A-03 盒（2026年压缩空气品质检测原件）',
    notes: '三级精密过滤器压差正常，冷干机运行稳定，仪器含水量/温度/三通道颗粒物读数已人工抄录并复核留档。'
  },
  {
    id: 'AQ-20261024-01',
    voucherCode: 'KQPZ-20261024-01',
    testedAt: '2026-10-24 10:15',
    samplePoint: '医用氧舱无油空压储气罐出口总管',
    dewPointC: -26.8,
    moistureMgM3: 44.2,
    temperatureC: 22.1,
    moisturePass: true,
    moistureMethod: 'SUTO S600 压缩空气质量检测仪（人工抄录）',
    oilVaporMgM3: 0.04,
    oilPass: true,
    oilMethod: 'SUTO S600 光离子油雾传感器 + 德尔格检测盒复核',
    particle01to05: 1860,
    particle05to10: 94,
    particle10to50: 6,
    particlePass: true,
    particleIsoClass: 'ISO 1级',
    overallPass: true,
    inspector: '赵永强',
    reviewer: '王建国',
    voucherRetainedLocation: '高压氧室资料柜 A-03 盒（2026年压缩空气品质检测原件）',
    notes: '储气罐排污完毕后取样抄录，含水量、气体温度与三档颗粒物均达 ISO 8573-1 一级标准。'
  },
  {
    id: 'AQ-20260922-01',
    voucherCode: 'KQPZ-20260922-01',
    testedAt: '2026-09-22 14:40',
    samplePoint: '全院医用压缩空气站主出口（联动氧舱供气端）',
    dewPointC: -24.5,
    moistureMgM3: 52.0,
    temperatureC: 23.6,
    moisturePass: true,
    moistureMethod: 'SUTO S600 压缩空气质量检测仪（人工抄录）',
    oilVaporMgM3: 0.05,
    oilPass: true,
    oilMethod: '德尔格压缩空气油雾检测盒',
    particle01to05: 3420,
    particle05to10: 152,
    particle10to50: 8,
    particlePass: true,
    particleIsoClass: 'ISO 1级',
    overallPass: true,
    inspector: '王建国',
    reviewer: '李明强',
    voucherRetainedLocation: '高压氧室资料柜 A-03 盒（2026年压缩空气品质检测原件）',
    notes: '秋季高湿天气后复查，已清洗冷干机冷凝器滤网，含水量及颗粒物稳定达标。'
  }
];

function buildDefaultSelfInspectionItems(): SelfInspectionItemResult[] {
  return HYPERBARIC_SELF_INSPECTION_TEMPLATE.map((tpl) => {
    let measuredValue = tpl.defaultValueHint || '正常';
    if (tpl.id === 'HC-03') measuredValue = '已用5.3年 / 累计2486次（达标）';
    if (tpl.id === 'HC-11') measuredValue = '露点 -28.4℃ / 含水 38.5 mg/m³（单号 KQPZ-20261125-01）';
    if (tpl.id === 'HC-12') measuredValue = '油气 0.03 mg/m³（单号 KQPZ-20261125-01）';
    if (tpl.id === 'HC-15') measuredValue = '实测 2.1 Ω（≤4.0Ω）';
    return {
      itemId: tpl.id,
      code: tpl.code,
      category: tpl.category,
      title: tpl.title,
      requirement: tpl.requirement,
      result: 'pass',
      measuredValue,
      remark: ''
    };
  });
}

const DEFAULT_SELF_INSPECTIONS: HyperbaricSelfInspectionRecord[] = [
  {
    id: 'HCSI-202611-01',
    reportNo: 'WL-YYYC-ZC-202611',
    inspectionType: '月度定期巡检',
    inspectDate: '2026-11-25',
    chamberName: DEFAULT_CHAMBER_PROFILE.chamberName,
    inspector: '王建国',
    reviewer: '周敏',
    chamberCyclesAtInspect: 2486,
    staticResistanceOhm: 2.1,
    oxygenAlarmThresholdPct: 23.0,
    linkedAirTestId: 'AQ-20261125-01',
    airDewPointC: -28.4,
    airMoistureMgM3: 38.5,
    airOilVaporMgM3: 0.03,
    items: buildDefaultSelfInspectionItems(),
    passCount: 20,
    rectifyCount: 0,
    naCount: 0,
    overallConclusion: '合格',
    rectificationNotes: '全项20条自查项目均符合 TSG 24-2015 与 GB/T 12130 要求，压缩空气水分/油气原始检测单据已归档 A-03 盒。',
    fieldPhotos: [],
    createdAt: '2026-11-25 11:10'
  }
];

const DEFAULT_ANNUAL_DOSSIER: HyperbaricAnnualDossierItem[] = [
  {
    id: 'DOSS-01',
    orderNo: '01',
    title: '特种设备使用登记证（医用氧舱本体 + 配套储气罐）',
    category: '注册与出厂文件',
    regulationRef: 'TSG 08 / TSG 24-2015',
    mandatory: true,
    requirementDesc: '需提供氧舱本体及配套压缩空气储气罐《特种设备使用登记证》原件及复印件、使用登记表。',
    status: 'ready',
    docNo: '容17鲁L00319(25) / 容17鲁L00320(25)',
    physicalArchiveRef: '年检资料主卷 A-01 盒',
    updatedBy: '王建国',
    updatedAt: '2026-11-10',
    notes: '使用标志已张贴于控制台显著位置。',
    attachments: []
  },
  {
    id: 'DOSS-02',
    orderNo: '02',
    title: '氧舱及储气罐出厂技术资料与竣工图',
    category: '注册与出厂文件',
    regulationRef: 'TSG 24-2015 第二章',
    mandatory: true,
    requirementDesc: '含产品合格证、产品质量证明书、特种设备制造监督检验证书、竣工总图、供氧/电气原理图及安装监检报告。',
    status: 'ready',
    docNo: 'HY-YC2800-2021-016',
    physicalArchiveRef: '设备原始技术档案柜 B-01 卷',
    updatedBy: '王建国',
    updatedAt: '2026-10-15',
    notes: '原厂竣工图与安装监检原件齐全。',
    attachments: []
  },
  {
    id: 'DOSS-03',
    orderNo: '03',
    title: '上年度《医用氧舱定期检验报告》及整改闭环证明',
    category: '检验与自查报告',
    regulationRef: 'TSG 24-2015 第五章',
    mandatory: true,
    requirementDesc: '市特检院出具的上一周期定期检验报告原件；若存在检验意见通知书，须附整改见证材料与复检报告。',
    status: 'ready',
    docNo: 'RZ-TJJY-YC-2026-0042',
    expiryDate: '2027-01-20',
    physicalArchiveRef: '年检资料主卷 A-01 盒',
    updatedBy: '王建国',
    updatedAt: '2026-01-25',
    notes: '上年度检验结论合格，建议2026年12月下旬向市特检院提前报检。',
    attachments: []
  },
  {
    id: 'DOSS-04',
    orderNo: '04',
    title: '《医用氧舱年度安全自查报告》（签字盖章原件）',
    category: '检验与自查报告',
    regulationRef: '医用氧舱安全管理规定',
    mandatory: true,
    requirementDesc: '按自查报告5大章节20项逐条开展年度自查，由维护人员、科室负责人及分管院领导签字并加盖医院公章。',
    status: 'ready',
    docNo: 'WL-YYYC-ZC-202611',
    expiryDate: '2027-01-20',
    physicalArchiveRef: '年检资料主卷 A-02 盒',
    updatedBy: '王建国',
    updatedAt: '2026-11-25',
    notes: '已自动联动系统内定期巡检自查记录，可一键打印签章后上传扫描件。',
    attachments: [],
    autoLinkType: 'self_inspection_reports'
  },
  {
    id: 'DOSS-05',
    orderNo: '05',
    title: '安全阀校验报告与压力表计量检定证书',
    category: '安全附件与计量',
    regulationRef: 'TSG 21 / JJG 52',
    mandatory: true,
    requirementDesc: '氧舱本体及储气罐安全阀年度校验报告（1年有效）；舱内、控制台、供氧及储气罐压力表半年度检定证书（6个月有效）。',
    status: 'expiring',
    docNo: 'RZ-AQF-2026-0118 / RZ-JL-2026-0612',
    expiryDate: '2026-12-12',
    physicalArchiveRef: '年检资料主卷 A-02 盒',
    updatedBy: '王建国',
    updatedAt: '2026-06-15',
    notes: '控制台与储气罐压力表半年检定将于12月12日到期，需提前安排送市计量院复检！',
    attachments: []
  },
  {
    id: 'DOSS-06',
    orderNo: '06',
    title: '舱内测氧仪计量检定/校准证书及高氧报警测试记录',
    category: '安全附件与计量',
    regulationRef: 'GB/T 12130-2020',
    mandatory: true,
    requirementDesc: '主舱与过渡舱测氧仪年度校准证书，附氧传感器更换记录及氧浓度超23%声光报警实测记录。',
    status: 'ready',
    docNo: 'RZ-JL-O2-2026-0208',
    expiryDate: '2027-02-08',
    physicalArchiveRef: '年检资料主卷 A-02 盒',
    updatedBy: '周敏',
    updatedAt: '2026-02-12',
    attachments: []
  },
  {
    id: 'DOSS-07',
    orderNo: '07',
    title: '医用压缩空气品质检测原始单据（水分露点 + 油气/油雾）',
    category: '压缩空气品质原件',
    regulationRef: 'GB 50751 / GB/T 12130',
    mandatory: true,
    requirementDesc: '保留工作人员人工检测医用压缩空气水分（露点≤-20℃）与油气含量（≤0.10mg/m³）的原始纸质检测单据、现场显色管/仪表照片及年度第三方检验单。',
    status: 'ready',
    docNo: 'KQPZ-20261125-01 等 3 份',
    expiryDate: '2026-12-25',
    physicalArchiveRef: '高压氧室资料柜 A-03 盒',
    updatedBy: '王建国',
    updatedAt: '2026-11-25',
    notes: '与“压缩空气水分/油气手动检测”台账自动同步，建议迎检前留存近12个月连续原始单据。',
    attachments: [],
    autoLinkType: 'air_quality_vouchers'
  },
  {
    id: 'DOSS-08',
    orderNo: '08',
    title: '观察窗与照明窗有机玻璃材质证明及累计加压次数台账',
    category: '注册与出厂文件',
    regulationRef: 'TSG 24-2015 第4.3条',
    mandatory: true,
    requirementDesc: '有机玻璃出厂合格证、老化性能材质证明、安装更换日期证明及累计加压次数统计表（满10年或满5000次必须更换）。',
    status: 'ready',
    docNo: 'PMMA-2021-0816 / 累计2486次',
    expiryDate: '2031-08-16',
    physicalArchiveRef: '设备原始技术档案柜 B-01 卷',
    updatedBy: '周敏',
    updatedAt: '2026-11-25',
    notes: '当前使用约5.3年，累计加压2486次，距更换红线安全余量充足。',
    attachments: []
  },
  {
    id: 'DOSS-09',
    orderNo: '09',
    title: '电气绝缘与防静电接地电阻检测报告（≤4Ω）',
    category: '安全附件与计量',
    regulationRef: 'GB/T 12130 / TSG 24-2015',
    mandatory: true,
    requirementDesc: '舱体、供氧/压缩空气管道防静电接地电阻年度实测报告（要求≤4.0Ω）及舱内24V安全电压绝缘电阻测试记录。',
    status: 'missing',
    docNo: '待上传2026年度正式检测报告',
    expiryDate: '2026-12-31',
    physicalArchiveRef: '年检资料主卷 A-04 盒',
    updatedBy: '王建国',
    updatedAt: '2026-11-20',
    notes: '医工自测接地电阻为2.1Ω，尚缺年度正式签章版接地电阻检测报告扫描件，需在年检前补传！',
    attachments: []
  },
  {
    id: 'DOSS-10',
    orderNo: '10',
    title: '作业人员特种设备证、维护人员证、运行日志与应急演练记录',
    category: '人员持证与演练',
    regulationRef: 'TSG 24-2015 / 医用氧舱安全管理规定',
    mandatory: true,
    requirementDesc: '操舱人员、维护人员特种设备作业证与安全管理员证复印件（在有效期内），近一年运行维护日志及年度应急救援演练图文记录。',
    status: 'ready',
    docNo: 'WL-YC-RY-2026（3人持证）',
    expiryDate: '2027-06-20',
    physicalArchiveRef: '年检资料主卷 A-04 盒',
    updatedBy: '周敏',
    updatedAt: '2026-11-05',
    notes: '操舱员周敏、安全员王建国、维护员赵永强证件均在有效期内；2026年10月已完成停电应急减压演练。',
    attachments: []
  }
];

// ============================================================================
// 工具函数：事件广播、标准判定、图片压缩与原始单据读取
// ============================================================================

export function broadcastHyperbaricChamberUpdated(): void {
  try {
    window.dispatchEvent(new CustomEvent(HYPERBARIC_CHAMBER_UPDATED_EVENT));
  } catch {
    // ignore in non-browser environment
  }
}

export function evaluateAirQualityPass(
  dewPointC: number,
  moistureMgM3: number,
  oilVaporMgM3: number,
  particle01to05: number = 0,
  particle05to10: number = 0,
  particle10to50: number = 0,
  temperatureC: number = 22
) {
  const moisturePass =
    Number.isFinite(dewPointC) &&
    dewPointC <= AIR_QUALITY_STANDARDS.maxDewPointC &&
    Number.isFinite(moistureMgM3) &&
    moistureMgM3 >= 0 &&
    moistureMgM3 <= AIR_QUALITY_STANDARDS.maxMoistureMgM3;
  const oilPass =
    Number.isFinite(oilVaporMgM3) &&
    oilVaporMgM3 >= 0 &&
    oilVaporMgM3 <= AIR_QUALITY_STANDARDS.maxOilVaporMgM3;
  const tempPass =
    Number.isFinite(temperatureC) &&
    temperatureC >= AIR_QUALITY_STANDARDS.minTempC &&
    temperatureC <= AIR_QUALITY_STANDARDS.maxTempC;

  const p01Valid = Number.isFinite(particle01to05) && particle01to05 >= 0;
  const p05Valid = Number.isFinite(particle05to10) && particle05to10 >= 0;
  const p10Valid = Number.isFinite(particle10to50) && particle10to50 >= 0;

  const isClass1 =
    p01Valid &&
    p05Valid &&
    p10Valid &&
    particle01to05 <= AIR_QUALITY_STANDARDS.particleClass1.p01to05 &&
    particle05to10 <= AIR_QUALITY_STANDARDS.particleClass1.p05to10 &&
    particle10to50 <= AIR_QUALITY_STANDARDS.particleClass1.p10to50;

  const isClass2 =
    p01Valid &&
    p05Valid &&
    p10Valid &&
    particle01to05 <= AIR_QUALITY_STANDARDS.particleClass2.p01to05 &&
    particle05to10 <= AIR_QUALITY_STANDARDS.particleClass2.p05to10 &&
    particle10to50 <= AIR_QUALITY_STANDARDS.particleClass2.p10to50;

  const particleIsoClass: ParticleIsoClass = isClass1 ? 'ISO 1级' : isClass2 ? 'ISO 2级' : '超标';
  const particlePass = isClass1 || isClass2;

  return {
    moisturePass,
    oilPass,
    tempPass,
    particlePass,
    particleIsoClass,
    overallPass: moisturePass && oilPass && particlePass && tempPass
  };
}

export type AirQualityAlertLevel = 'normal' | 'warning' | 'alarm';

export interface AirQualityAlarmSummary {
  level: AirQualityAlertLevel;
  moistureLevel: AirQualityAlertLevel;
  tempLevel: AirQualityAlertLevel;
  oilLevel: AirQualityAlertLevel;
  p01Level: AirQualityAlertLevel;
  p05Level: AirQualityAlertLevel;
  p10Level: AirQualityAlertLevel;
  exceededItems: string[];
  warningItems: string[];
}

export function getAirQualityAlarmSummary(
  rec: AirQualityManualTestRecord | null
): AirQualityAlarmSummary {
  if (!rec) {
    return {
      level: 'normal',
      moistureLevel: 'normal',
      tempLevel: 'normal',
      oilLevel: 'normal',
      p01Level: 'normal',
      p05Level: 'normal',
      p10Level: 'normal',
      exceededItems: [],
      warningItems: []
    };
  }

  const exceededItems: string[] = [];
  const warningItems: string[] = [];

  // 1. 含水量 & 常压露点
  let moistureLevel: AirQualityAlertLevel = 'normal';
  if (
    rec.moistureMgM3 > AIR_QUALITY_STANDARDS.maxMoistureMgM3 ||
    rec.dewPointC > AIR_QUALITY_STANDARDS.maxDewPointC
  ) {
    moistureLevel = 'alarm';
    if (rec.moistureMgM3 > AIR_QUALITY_STANDARDS.maxMoistureMgM3) {
      exceededItems.push(`含水量 ${rec.moistureMgM3.toFixed(1)} mg/Nm³ (>67)`);
    }
    if (rec.dewPointC > AIR_QUALITY_STANDARDS.maxDewPointC) {
      exceededItems.push(`露点 ${rec.dewPointC.toFixed(1)}℃ (>-20℃)`);
    }
  } else if (rec.moistureMgM3 >= 55 || rec.dewPointC >= -23) {
    moistureLevel = 'warning';
    warningItems.push(`含水量 ${rec.moistureMgM3.toFixed(1)} mg/Nm³ 临近限值`);
  }

  // 2. 气体温度 (5–40℃ 正常, <10 或 >35 警戒)
  let tempLevel: AirQualityAlertLevel = 'normal';
  if (
    rec.temperatureC < AIR_QUALITY_STANDARDS.minTempC ||
    rec.temperatureC > AIR_QUALITY_STANDARDS.maxTempC
  ) {
    tempLevel = 'alarm';
    exceededItems.push(`温度 ${rec.temperatureC.toFixed(1)}℃ (超5–40℃)`);
  } else if (rec.temperatureC < 10 || rec.temperatureC > 35) {
    tempLevel = 'warning';
    warningItems.push(`温度 ${rec.temperatureC.toFixed(1)}℃ 偏离常态`);
  }

  // 3. 油气含量 (≤0.10 合格, ≥0.08 警戒)
  let oilLevel: AirQualityAlertLevel = 'normal';
  if (rec.oilVaporMgM3 > AIR_QUALITY_STANDARDS.maxOilVaporMgM3) {
    oilLevel = 'alarm';
    exceededItems.push(`油气 ${rec.oilVaporMgM3.toFixed(2)} mg/Nm³ (>0.10)`);
  } else if (rec.oilVaporMgM3 >= 0.08) {
    oilLevel = 'warning';
    warningItems.push(`油气 ${rec.oilVaporMgM3.toFixed(2)} mg/Nm³ 临近限值`);
  }

  // 4. 颗粒物三通道 (Class 1 优良 / Class 2 橙色关注 / 超 Class 2 红色报警)
  const p01Level: AirQualityAlertLevel =
    rec.particle01to05 > AIR_QUALITY_STANDARDS.particleClass2.p01to05
      ? 'alarm'
      : rec.particle01to05 > AIR_QUALITY_STANDARDS.particleClass1.p01to05
        ? 'warning'
        : 'normal';
  if (p01Level === 'alarm') {
    exceededItems.push(`0.1<d≤0.5: ${rec.particle01to05.toLocaleString()} 个/m³`);
  } else if (p01Level === 'warning') {
    warningItems.push(`0.1<d≤0.5 处于 ISO 2级`);
  }

  const p05Level: AirQualityAlertLevel =
    rec.particle05to10 > AIR_QUALITY_STANDARDS.particleClass2.p05to10
      ? 'alarm'
      : rec.particle05to10 > AIR_QUALITY_STANDARDS.particleClass1.p05to10
        ? 'warning'
        : 'normal';
  if (p05Level === 'alarm') {
    exceededItems.push(`0.5<d≤1.0: ${rec.particle05to10.toLocaleString()} 个/m³`);
  } else if (p05Level === 'warning') {
    warningItems.push(`0.5<d≤1.0 处于 ISO 2级`);
  }

  const p10Level: AirQualityAlertLevel =
    rec.particle10to50 > AIR_QUALITY_STANDARDS.particleClass2.p10to50
      ? 'alarm'
      : rec.particle10to50 > AIR_QUALITY_STANDARDS.particleClass1.p10to50
        ? 'warning'
        : 'normal';
  if (p10Level === 'alarm') {
    exceededItems.push(`1.0<d≤5.0: ${rec.particle10to50.toLocaleString()} 个/m³`);
  } else if (p10Level === 'warning') {
    warningItems.push(`1.0<d≤5.0 处于 ISO 2级`);
  }

  const level: AirQualityAlertLevel =
    exceededItems.length > 0 ? 'alarm' : warningItems.length > 0 ? 'warning' : 'normal';

  return {
    level,
    moistureLevel,
    tempLevel,
    oilLevel,
    p01Level,
    p05Level,
    p10Level,
    exceededItems,
    warningItems
  };
}

/**
 * 压缩图片文件为轻量 DataURL（控制 localStorage 占用），PDF 原样读取（限 2.5MB 以内）
 */
export async function readVoucherOrPhotoFile(
  file: File,
  options: { maxWidth?: number; quality?: number; allowPdf?: boolean } = {}
): Promise<{ dataUrl: string; fileName: string; mimeType: string }> {
  const { maxWidth = 1280, quality = 0.8, allowPdf = true } = options;
  const isPdf = file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf');
  const isImage = file.type.startsWith('image/');

  if (isPdf) {
    if (!allowPdf) {
      throw new Error('此处仅支持上传图片格式（JPG/PNG/WEBP）');
    }
    if (file.size > 2.5 * 1024 * 1024) {
      throw new Error('PDF 原始单据大小请控制在 2.5MB 以内，或拍照上传图片格式');
    }
    const dataUrl = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || ''));
      reader.onerror = () => reject(new Error('读取 PDF 文件失败'));
      reader.readAsDataURL(file);
    });
    return { dataUrl, fileName: file.name, mimeType: 'application/pdf' };
  }

  if (!isImage) {
    throw new Error('请上传图片（JPG/PNG）或 PDF 格式文件');
  }

  const rawDataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('读取图片失败'));
    reader.readAsDataURL(file);
  });

  // 使用 Canvas 等比缩放压缩图片，避免超出浏览器 localStorage 配额
  try {
    const compressed = await new Promise<string>((resolve, reject) => {
      const img = new Image();
      img.onload = () => {
        const scale = img.width > maxWidth ? maxWidth / img.width : 1;
        const targetW = Math.max(1, Math.round(img.width * scale));
        const targetH = Math.max(1, Math.round(img.height * scale));
        const canvas = document.createElement('canvas');
        canvas.width = targetW;
        canvas.height = targetH;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(rawDataUrl);
          return;
        }
        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(0, 0, targetW, targetH);
        ctx.drawImage(img, 0, 0, targetW, targetH);
        resolve(canvas.toDataURL('image/jpeg', quality));
      };
      img.onerror = () => reject(new Error('图片解码失败'));
      img.src = rawDataUrl;
    });
    return { dataUrl: compressed, fileName: file.name, mimeType: 'image/jpeg' };
  } catch {
    return { dataUrl: rawDataUrl, fileName: file.name, mimeType: file.type || 'image/jpeg' };
  }
}

// ============================================================================
// CRUD 持久化读写接口
// ============================================================================

export function loadChamberProfile(): HyperbaricChamberProfile {
  try {
    const raw = localStorage.getItem(CHAMBER_PROFILE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object' && parsed.chamberName) {
        return { ...DEFAULT_CHAMBER_PROFILE, ...parsed };
      }
    }
  } catch {}
  return DEFAULT_CHAMBER_PROFILE;
}

export function saveChamberProfile(profile: HyperbaricChamberProfile): void {
  try {
    localStorage.setItem(CHAMBER_PROFILE_KEY, JSON.stringify(profile));
    broadcastHyperbaricChamberUpdated();
  } catch {}
}

function normalizeAirQualityRecord(raw: Partial<AirQualityManualTestRecord>, index: number): AirQualityManualTestRecord {
  const seed = DEFAULT_AIR_QUALITY_TESTS[index] || DEFAULT_AIR_QUALITY_TESTS[0];
  const dewPointC = Number.isFinite(Number(raw.dewPointC)) ? Number(raw.dewPointC) : seed.dewPointC;
  const moistureMgM3 = Number.isFinite(Number(raw.moistureMgM3)) ? Number(raw.moistureMgM3) : seed.moistureMgM3;
  const temperatureC = Number.isFinite(Number(raw.temperatureC)) ? Number(raw.temperatureC) : seed.temperatureC;
  const oilVaporMgM3 = Number.isFinite(Number(raw.oilVaporMgM3)) ? Number(raw.oilVaporMgM3) : seed.oilVaporMgM3;
  const particle01to05 = Number.isFinite(Number(raw.particle01to05)) ? Number(raw.particle01to05) : seed.particle01to05;
  const particle05to10 = Number.isFinite(Number(raw.particle05to10)) ? Number(raw.particle05to10) : seed.particle05to10;
  const particle10to50 = Number.isFinite(Number(raw.particle10to50)) ? Number(raw.particle10to50) : seed.particle10to50;

  const evaluated = evaluateAirQualityPass(
    dewPointC,
    moistureMgM3,
    oilVaporMgM3,
    particle01to05,
    particle05to10,
    particle10to50,
    temperatureC
  );

  return {
    ...seed,
    ...raw,
    dewPointC,
    moistureMgM3,
    temperatureC,
    oilVaporMgM3,
    particle01to05,
    particle05to10,
    particle10to50,
    moisturePass: evaluated.moisturePass,
    oilPass: evaluated.oilPass,
    particlePass: evaluated.particlePass,
    particleIsoClass: evaluated.particleIsoClass,
    overallPass: evaluated.overallPass
  };
}

export function loadAirQualityTests(): AirQualityManualTestRecord[] {
  try {
    const raw = localStorage.getItem(AIR_QUALITY_TESTS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed) && parsed.length > 0) {
        return parsed.map((item, idx) => normalizeAirQualityRecord(item, idx));
      }
    }
  } catch {}
  return DEFAULT_AIR_QUALITY_TESTS;
}

export function saveAirQualityTests(records: AirQualityManualTestRecord[]): boolean {
  try {
    localStorage.setItem(AIR_QUALITY_TESTS_KEY, JSON.stringify(records));
    broadcastHyperbaricChamberUpdated();
    return true;
  } catch {
    return false;
  }
}

export function getLatestAirQualityTest(): AirQualityManualTestRecord | null {
  const list = loadAirQualityTests();
  if (!list.length) return null;
  const sorted = [...list].sort((a, b) => b.testedAt.localeCompare(a.testedAt));
  return sorted[0] || null;
}

export function loadSelfInspections(): HyperbaricSelfInspectionRecord[] {
  try {
    const raw = localStorage.getItem(SELF_INSPECTIONS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed) && parsed.length > 0) return parsed;
    }
  } catch {}
  return DEFAULT_SELF_INSPECTIONS;
}

export function saveSelfInspections(records: HyperbaricSelfInspectionRecord[]): boolean {
  try {
    localStorage.setItem(SELF_INSPECTIONS_KEY, JSON.stringify(records));
    broadcastHyperbaricChamberUpdated();
    return true;
  } catch {
    return false;
  }
}

export function loadAnnualDossier(): HyperbaricAnnualDossierItem[] {
  try {
    const raw = localStorage.getItem(ANNUAL_DOSSIER_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed) && parsed.length > 0) return parsed;
    }
  } catch {}
  return DEFAULT_ANNUAL_DOSSIER;
}

export function saveAnnualDossier(items: HyperbaricAnnualDossierItem[]): boolean {
  try {
    localStorage.setItem(ANNUAL_DOSSIER_KEY, JSON.stringify(items));
    broadcastHyperbaricChamberUpdated();
    return true;
  } catch {
    return false;
  }
}
