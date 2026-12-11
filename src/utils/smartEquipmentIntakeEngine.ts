import type {
  DepartmentMaster,
  MedicalEquipment,
  NmpaCategoryMasterItem,
  StaffPersonMaster
} from '../types';
import type { ProcurementContractRecord } from '../types/contractInvoiceTypes';
import {
  DEFAULT_NMPA_CATEGORY_MASTER,
  NMPA_22_MAIN_CATEGORIES,
  matchEquipmentToNmpaCategory
} from './nmpaCategoryData';
import { INITIAL_PROCUREMENT_CONTRACTS } from './contractInvoiceEngine';
import { parseUdiBarcode } from './udiParser';

export interface SmartFieldInference<T> {
  value: T;
  confidence: 'high' | 'medium' | 'low';
  source: string;
  reason: string;
}

export interface SmartCategoryResult {
  categoryNo: string;
  category: string;
  level1No: string;
  level1Category: string;
  level2No: string;
  level2Category: string;
  riskClass?: string;
  productValidity?: string;
  depreciationYears?: number;
  matchedItem?: NmpaCategoryMasterItem;
}

export interface SmartIntakeInferenceInput {
  name?: string;
  model?: string;
  sn?: string;
  manufacturer?: string;
  registrationNo?: string;
  usageLocation?: string;
  inboundDate?: string;
  contractNo?: string;
  selectedDepartment?: string;
  allEquipment?: MedicalEquipment[];
  departments: DepartmentMaster[];
  staff: StaffPersonMaster[];
  categoryMaster?: NmpaCategoryMasterItem[];
  contracts?: ProcurementContractRecord[];
}

export interface SmartIntakeInferenceResult {
  inboundDate: string;
  category?: SmartFieldInference<SmartCategoryResult>;
  department?: SmartFieldInference<DepartmentMaster>;
  alternativeDepartments: DepartmentMaster[];
  manager?: SmartFieldInference<{ name: string; staff?: StaffPersonMaster }>;
  manufactureDate: SmartFieldInference<string>;
  enableDate: SmartFieldInference<string>;
  purchaseDate: SmartFieldInference<string>;
  matchedContract?: {
    contract: ProcurementContractRecord;
    score: number;
    reason: string;
  };
  parsedRegistration?: {
    approvalYear?: string;
    riskClass?: 'I类' | 'II类' | 'III类';
    categoryCode?: string;
  };
}

/**
 * 将各种常见日期字符串统一标准化为 HTML input[type="date"] 要求的 YYYY-MM-DD
 */
export function normalizeToIsoDate(raw?: string | null, fallback = ''): string {
  if (!raw) return fallback;
  const s = String(raw).trim();
  if (!s) return fallback;

  // YYYY-MM-DD or YYYY/M/D or YYYY.M.D
  const m = s.match(/^(\d{4})[-/.年](\d{1,2})[-/.月](\d{1,2})/);
  if (m) {
    const y = Number(m[1]);
    const mo = Number(m[2]);
    const d = Number(m[3]);
    if (y >= 1980 && y <= 2099 && mo >= 1 && mo <= 12 && d >= 1 && d <= 31) {
      return `${y}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
    }
  }

  // YYYY-MM or YYYY/MM
  const ym = s.match(/^(\d{4})[-/.年](\d{1,2})$/);
  if (ym) {
    const y = Number(ym[1]);
    const mo = Number(ym[2]);
    if (y >= 1980 && y <= 2099 && mo >= 1 && mo <= 12) {
      return `${y}-${String(mo).padStart(2, '0')}-01`;
    }
  }

  // 8 位纯数字 YYYYMMDD
  const compact = s.match(/^((?:19|20)\d{2})(0[1-9]|1[0-2])(0[1-9]|[12]\d|3[01])$/);
  if (compact) {
    return `${compact[1]}-${compact[2]}-${compact[3]}`;
  }

  return fallback;
}

export function getTodayIsoDate(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function shiftIsoDate(isoDate: string, deltaDays: number): string {
  const norm = normalizeToIsoDate(isoDate, getTodayIsoDate());
  const parts = norm.split('-').map(Number);
  const dt = new Date(parts[0], (parts[1] || 1) - 1, parts[2] || 1);
  dt.setDate(dt.getDate() + deltaDays);
  const y = dt.getFullYear();
  const m = String(dt.getMonth() + 1).padStart(2, '0');
  const d = String(dt.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/**
 * 加载本地缓存与默认采购合同台账
 */
export function loadHospitalProcurementContracts(): ProcurementContractRecord[] {
  const keys = [
    'medtech_procurement_contracts_v1',
    'medtech_contract_invoice_contracts_v1',
    'med_procurement_contracts_v1'
  ];
  for (const key of keys) {
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        const raw = window.localStorage.getItem(key);
        if (raw) {
          const parsed = JSON.parse(raw);
          if (Array.isArray(parsed) && parsed.length > 0) {
            return parsed;
          }
        }
      }
    } catch {
      // ignore storage read error
    }
  }
  return INITIAL_PROCUREMENT_CONTRACTS;
}

/**
 * 解析中国国家药监局医疗器械注册证编号结构
 * 例：国械注准20223070123 / 鲁械注准20212090156 / 国械注进20193061234
 * 规则：年份(4位) + 管理类别(1/2/3) + 分类目录大类码(2位, 2018年后启用01~22新版目录) + 流水号(4位)
 */
export function parseNmpaRegistrationNo(regNo?: string): {
  approvalYear?: string;
  riskClass?: 'I类' | 'II类' | 'III类';
  categoryCode?: string;
} | undefined {
  const clean = String(regNo || '').replace(/\s+/g, '').trim();
  if (!clean) return undefined;

  const m = clean.match(/(?:械注[准进许]|械备)\s*(20\d{2})(\d)(\d{2})\d{3,5}/);
  if (!m) return undefined;

  const approvalYear = m[1];
  const riskDigit = m[2];
  const catCode = m[3];
  const riskClass =
    riskDigit === '3' ? 'III类' : riskDigit === '2' ? 'II类' : riskDigit === '1' ? 'I类' : undefined;

  const yearNum = Number(approvalYear);
  const catNum = Number(catCode);
  const validNewCatalogCode =
    yearNum >= 2018 && catNum >= 1 && catNum <= 22 ? catCode.padStart(2, '0') : undefined;

  return {
    approvalYear,
    riskClass,
    categoryCode: validNewCatalogCode
  };
}

/**
 * 从序列号(SN)或 UDI 条码中智能解析出厂日期
 */
export function inferManufactureDateFromSn(
  snRaw?: string,
  inboundDateInput?: string,
  contractSignedDate?: string
): SmartFieldInference<string> {
  const inbound = normalizeToIsoDate(inboundDateInput, getTodayIsoDate());
  const today = getTodayIsoDate();
  const maxAllowed = inbound > today ? inbound : today;
  const sn = String(snRaw || '').trim();

  const isPlausibleMfgDate = (iso: string): boolean => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return false;
    const [y, m, d] = iso.split('-').map(Number);
    if (y < 2005 || y > Number(maxAllowed.slice(0, 4))) return false;
    if (m < 1 || m > 12 || d < 1 || d > 31) return false;
    return iso <= maxAllowed;
  };

  if (sn) {
    // 1. 尝试标准 UDI 解析（识别 (11)YYMMDD 生产日期）
    if (sn.includes('(11)') || sn.startsWith('01') || sn.startsWith('MA.')) {
      const udi = parseUdiBarcode(sn);
      if (udi.manufacturingDate && isPlausibleMfgDate(udi.manufacturingDate)) {
        return {
          value: udi.manufacturingDate,
          confidence: 'high',
          source: 'UDI解析',
          reason: `从 UDI 应用标识符 (11) 自动解析生产日期 ${udi.manufacturingDate}`
        };
      }
    }

    // 2. 识别显式 YYYY-MM-DD / YYYY/MM/DD / YYYY.MM.DD
    const explicitFull = sn.match(/(20[0-3]\d)[-/.](0[1-9]|1[0-2])[-/.](0[1-9]|[12]\d|3[01])/);
    if (explicitFull) {
      const iso = `${explicitFull[1]}-${explicitFull[2]}-${explicitFull[3]}`;
      if (isPlausibleMfgDate(iso)) {
        return {
          value: iso,
          confidence: 'high',
          source: 'SN日期码',
          reason: `从序列号日期段提取出厂日期 ${iso}`
        };
      }
    }

    // 3. 识别连续 8 位 YYYYMMDD（如 EQ-20260301-09 / MAU-01-20220310）
    const compact8 = sn.match(/(?:^|[^0-9])(20[0-3]\d)(0[1-9]|1[0-2])(0[1-9]|[12]\d|3[01])(?:[^0-9]|$)/);
    if (compact8) {
      const iso = `${compact8[1]}-${compact8[2]}-${compact8[3]}`;
      if (isPlausibleMfgDate(iso)) {
        return {
          value: iso,
          confidence: 'high',
          source: 'SN日期码',
          reason: `从序列号 ${compact8[1]}${compact8[2]}${compact8[3]} 解析出厂日期`
        };
      }
    }

    // 4. 识别 ISO 周编号 YYYY-Www 或 YYYYWww（常见进口铭牌）
    const weekMatch = sn.match(/(20[0-3]\d)[-_]?W(0[1-9]|[1-4]\d|5[0-3])/i);
    if (weekMatch) {
      const y = Number(weekMatch[1]);
      const w = Number(weekMatch[2]);
      const jan4 = new Date(y, 0, 4);
      const dayOfWeek = jan4.getDay() || 7;
      const monday = new Date(jan4);
      monday.setDate(jan4.getDate() - dayOfWeek + 1 + (w - 1) * 7);
      const iso = `${monday.getFullYear()}-${String(monday.getMonth() + 1).padStart(2, '0')}-${String(monday.getDate()).padStart(2, '0')}`;
      if (isPlausibleMfgDate(iso)) {
        return {
          value: iso,
          confidence: 'medium',
          source: 'SN周码',
          reason: `从序列号 ${weekMatch[1]}年第${w}周 换算出厂日期`
        };
      }
    }

    // 5. 识别 6 位 YYYYMM（如 SN2025090123）
    const compact6 = sn.match(/(?:^|[^0-9])(20[1-3]\d)(0[1-9]|1[0-2])(?:\d{2,6}|[^0-9]|$)/);
    if (compact6) {
      const iso = `${compact6[1]}-${compact6[2]}-01`;
      if (isPlausibleMfgDate(iso)) {
        return {
          value: iso,
          confidence: 'medium',
          source: 'SN年月码',
          reason: `从序列号年月段 ${compact6[1]}-${compact6[2]} 自动推算（可按铭牌微调日）`
        };
      }
    }

    // 6. 识别短横线分隔 YY-MM（如 200-20-06-041-I -> 2020-06-01）
    const dashYyMm = sn.match(/-(1[5-9]|2[0-9])-(0[1-9]|1[0-2])-/);
    if (dashYyMm) {
      const iso = `20${dashYyMm[1]}-${dashYyMm[2]}-01`;
      if (isPlausibleMfgDate(iso)) {
        return {
          value: iso,
          confidence: 'medium',
          source: 'SN短年月',
          reason: `从序列号分段 ${dashYyMm[1]}-${dashYyMm[2]} 推算出厂月份`
        };
      }
    }
  }

  // 7. 无明确日期码时：默认按入库日（或合同签约日）前 30 天自动预填，保证非空且合理
  const anchor =
    contractSignedDate && normalizeToIsoDate(contractSignedDate) && normalizeToIsoDate(contractSignedDate) <= inbound
      ? normalizeToIsoDate(contractSignedDate)
      : inbound;
  const fallbackDate = shiftIsoDate(anchor, -30);
  return {
    value: fallbackDate,
    confidence: 'low',
    source: '默认推算',
    reason: `SN未含标准日期码，按${anchor === inbound ? '入库日' : '合同签约日'}前30天预填（可核对铭牌修改）`
  };
}

/**
 * 扩展医疗器械同义词与专科关键词词典（补充并覆盖全院 22 大类常见设备）
 */
const EXTENDED_NMPA_HINTS: Array<{
  keywords: string[];
  categoryCode: string;
  level1Keyword?: string;
  level2Keyword?: string;
  defaultLevel1: string;
  defaultLevel2: string;
}> = [
  { keywords: ['光学视管', '光学内窥镜', '硬性内窥镜', '腹腔镜', '宫腔镜', '关节镜', '膀胱镜', '鼻窦镜', '耳镜', '输尿管镜', '胸腔镜', '椎间孔镜'], categoryCode: '06', level1Keyword: '医用内窥镜', level2Keyword: '光学内窥镜', defaultLevel1: '医用内窥镜', defaultLevel2: '光学内窥镜' },
  { keywords: ['电子胃镜', '电子肠镜', '胃镜', '肠镜', '支气管镜', '胆道镜', '十二指肠镜', '电子内窥镜', '内窥镜'], categoryCode: '06', level1Keyword: '医用内窥镜', level2Keyword: '电子内窥镜', defaultLevel1: '医用内窥镜', defaultLevel2: '电子内窥镜' },
  { keywords: ['图像处理器', '内窥镜主机', '摄像主机', '冷光源', '气腹机', '膨宫泵', '腔镜主机'], categoryCode: '06', level1Keyword: '内窥镜功能供给', defaultLevel1: '内窥镜功能供给装置', defaultLevel2: '电子内窥镜图像处理器' },
  { keywords: ['彩超', '超声诊断', 'B超', '多普勒超声', '便携超声', '掌上超声', '经颅多普勒', '超声'], categoryCode: '06', level1Keyword: '超声', defaultLevel1: '超声影像诊断设备', defaultLevel2: '彩色多普勒超声诊断仪' },
  { keywords: ['骨密度', 'DXA'], categoryCode: '06', level1Keyword: '骨密度', defaultLevel1: '骨密度测定设备', defaultLevel2: '双能X射线/超声骨密度仪' },
  { keywords: ['核磁', '磁共振', 'MRI', 'MR'], categoryCode: '06', level1Keyword: '磁共振', defaultLevel1: '磁共振成像设备', defaultLevel2: '超导型磁共振成像系统 (MRI)' },
  { keywords: ['CT', 'DR', 'X射线', '拍片机', '数字胃肠', 'C臂', 'C型臂', '钼靶', '口腔全景', 'CBCT', 'DSA', '血管造影'], categoryCode: '06', level1Keyword: '射线', defaultLevel1: '诊断X射线机', defaultLevel2: '数字X射线摄影系统 (DR)' },
  { keywords: ['听力计', '耳声发射', '听力筛查', '声导抗', '中耳分析'], categoryCode: '07', level1Keyword: '电声学', defaultLevel1: '电声学测量、分析设备', defaultLevel2: '听力计 / 耳声发射仪' },
  { keywords: ['体温计', '额温枪', '耳温枪', '红外体温', '电子体温'], categoryCode: '07', level1Keyword: '体温', defaultLevel1: '体温测量设备', defaultLevel2: '医用电子/红外体温计' },
  { keywords: ['中央监护', '遥测监护', '睡眠监测', '多导睡眠', '动态血压', '动态心电', 'Holter', '胎心监护', '肺功能', '脑电图', '肌电图'], categoryCode: '07', level1Keyword: '中央监护', defaultLevel1: '遥测和中央监护设备', defaultLevel2: '中央监护系统' },
  { keywords: ['心电图机', '心电图', '心电'], categoryCode: '07', level1Keyword: '心电', defaultLevel1: '心电诊断设备', defaultLevel2: '多道心电图机' },
  { keywords: ['监护仪', '多参数监护', '血压计', '血氧仪', '监护'], categoryCode: '07', level1Keyword: '监护', defaultLevel1: '监护设备', defaultLevel2: '病人监护设备 (多参数监护仪)' },
  { keywords: ['除颤仪', '除颤监护', '体外除颤', '除颤', 'AED', '心肺复苏'], categoryCode: '08', level1Keyword: '急救', defaultLevel1: '急救设备', defaultLevel2: '除颤监护仪 (AED)' },
  { keywords: ['麻醉机', '麻醉工作站', '麻醉'], categoryCode: '08', level1Keyword: '麻醉', defaultLevel1: '麻醉器械', defaultLevel2: '麻醉机' },
  { keywords: ['制氧机', '空气压缩机', '空压机', '可视喉镜', '喉镜', '高流量', '湿化治疗'], categoryCode: '08', level1Keyword: '辅助装置', defaultLevel1: '呼吸、麻醉、急救设备辅助装置', defaultLevel2: '医用制氧机 / 空压机 / 可视喉镜' },
  { keywords: ['呼吸机', '无创呼吸机', '有创呼吸机', '转运呼吸机'], categoryCode: '08', level1Keyword: '呼吸', defaultLevel1: '呼吸设备', defaultLevel2: '治疗呼吸机' },
  { keywords: ['理疗仪', '中频', '低频', '电刺激', '干扰电'], categoryCode: '09', level1Keyword: '电疗', defaultLevel1: '电疗设备/器具', defaultLevel2: '低中频脉冲理疗仪' },
  { keywords: ['红外线', '烤灯', 'TDP', '特定电磁波', '热辐射', '蜡疗', '冷疗', '亚低温', '控温毯', '升温毯'], categoryCode: '09', level1Keyword: '温热', defaultLevel1: '温热(冷)治疗设备/器具', defaultLevel2: '红外线/热辐射治疗设备' },
  { keywords: ['激光治疗', '蓝光', '红蓝光', '光疗', '紫外线治疗', '光子嫩肤', '强脉冲光', '点阵激光'], categoryCode: '09', level1Keyword: '光治疗', defaultLevel1: '光治疗设备', defaultLevel2: '激光 / 蓝光 / 红蓝光治疗仪' },
  { keywords: ['冲击波', '气压治疗', '空气波', '加压治疗', '排痰机', '振动排痰'], categoryCode: '09', level1Keyword: '力疗', defaultLevel1: '力疗设备/器具', defaultLevel2: '冲击波 / 加压 / 牵引治疗设备' },
  { keywords: ['微波治疗', '超短波', '短波治疗', '经颅磁', '磁疗', '磁刺激', 'TMS'], categoryCode: '09', level1Keyword: '高频/磁疗', defaultLevel1: '高频/磁疗设备', defaultLevel2: '微波 / 超短波 / 经颅磁刺激治疗仪' },
  { keywords: ['血透机', '血液透析', 'CRRT', '血滤', '血液灌流', '透析水处理', '采血秤', '血浆融浆机', '体外循环', '血透'], categoryCode: '10', level1Keyword: '血液净化', defaultLevel1: '血液净化及腹膜透析设备', defaultLevel2: '血液透析设备' },
  { keywords: ['灭菌器', '高压蒸汽', '脉动真空', '过氧化氢低温等离子', '环氧乙烷', '清洗消毒器', '超声清洗机', '空气消毒机', '煮沸消毒', '封口机', '消毒机', '灭菌'], categoryCode: '11', level1Keyword: '灭菌', defaultLevel1: '湿热消毒灭菌设备', defaultLevel2: '压力蒸汽灭菌器' },
  { keywords: ['起搏器', '程控仪', '有源植入', '心脏收缩力调节'], categoryCode: '12', level1Keyword: '心脏节律', defaultLevel1: '心脏节律管理与神经调控设备', defaultLevel2: '植入式起搏器程控仪及配套设备' },
  { keywords: ['吸引器', '吸痰器', '负压吸引', '雾化器', '洗胃机', '冲洗器', '灌洗'], categoryCode: '14', level1Keyword: '吸引', defaultLevel1: '清洗、灌洗、吸引、给药器械', defaultLevel2: '电动吸引器 / 医用雾化器' },
  { keywords: ['止血仪', '止血器', '止血带', '气压止血'], categoryCode: '14', level1Keyword: '止血', defaultLevel1: '止血器具', defaultLevel2: '电动气压止血仪 / 有源止血器' },
  { keywords: ['输液泵', '微量注射泵', '注射泵', '营养泵', '镇痛泵', '胰岛素泵', '输液加温'], categoryCode: '14', level1Keyword: '输液', defaultLevel1: '血管内输液器械', defaultLevel2: '输液泵 / 注射泵' },
  { keywords: ['婴儿培养箱', '暖箱', '辐射保暖台', '辐射台', '新生儿抢救台'], categoryCode: '18', level1Keyword: '保育', defaultLevel1: '围产与新生儿保育设备', defaultLevel2: '婴儿培养箱 / 辐射保暖台' },
  { keywords: ['手术床', '电动手术台', '手术台'], categoryCode: '15', level1Keyword: '手术台', defaultLevel1: '手术台', defaultLevel2: '电动手术台' },
  { keywords: ['病床', '电动病床', '护理床', '产床', '翻身床'], categoryCode: '15', level1Keyword: '病床', defaultLevel1: '医用病床', defaultLevel2: '电动病床 / 重症监护病床' },
  { keywords: ['推车', '抢救车', '治疗车', '转运车', '担架车', '耳鼻喉综合治疗台', '诊疗台', '诊疗椅', '吊塔', '医用吊桥'], categoryCode: '15', level1Keyword: '转运', defaultLevel1: '患者转运与诊疗承载器械', defaultLevel2: '医用推车 / 抢救车 / 诊疗台' },
  { keywords: ['裂隙灯', '眼底相机', '眼底照相', 'OCT', '眼压计', '验光仪', '视野计', '角膜地形图', '眼科显微镜', '白内障超声乳化', '眼用A/B超', '眼科'], categoryCode: '16', level1Keyword: '眼科', defaultLevel1: '眼科诊断设备', defaultLevel2: '裂隙灯显微镜 / 眼底相机 / OCT' },
  { keywords: ['牙科综合治疗机', '口腔综合治疗台', '牙椅', '种植机', '洁牙机', '光固化机', '根管测量', '口腔扫描', '高速涡轮手机', '牙科', '口腔'], categoryCode: '17', level1Keyword: '口腔', defaultLevel1: '口腔治疗设备', defaultLevel2: '牙科综合治疗机' },
  { keywords: ['阴道镜', '利普刀', 'LEEP', '产后康复', '盆底肌', '盆底康复', '人流吸引', '胎儿多普勒', '妇产'], categoryCode: '18', level1Keyword: '妇产科', defaultLevel1: '妇产科诊断与治疗器械', defaultLevel2: '电子阴道镜 / 利普刀 / 盆底康复仪' },
  { keywords: ['牵引床', '颈腰椎牵引', '下肢康复', '步态训练', '站立床', '起立床', '吞咽障碍', '上下肢主被动', 'CPM', '康复训练', '康复'], categoryCode: '19', level1Keyword: '康复', defaultLevel1: '运动与牵引康复训练器械', defaultLevel2: '牵引床 / 步态与肢体康复训练系统' },
  { keywords: ['中医定向透药', '熏蒸床', '中药熏蒸', '艾灸仪', '艾灸', '电针仪', '电针', '针灸', '脉象仪', '舌面象', '中医'], categoryCode: '20', level1Keyword: '中医', defaultLevel1: '中医治疗设备', defaultLevel2: '中药熏蒸床 / 艾灸仪 / 电针仪' },
  { keywords: ['监护软件', '辅助诊断软件', 'PACS', '医用软件', '影像工作站'], categoryCode: '21', level1Keyword: '软件', defaultLevel1: '数据处理与决策支持软件', defaultLevel2: '计算机辅助诊断/分析软件' },
  { keywords: ['医用冰箱', '冷藏箱', '冷冻箱', '低温保存箱', '血液冰箱', '药品冰箱', '生物安全柜', '洁净工作台', '超净工作台', '冰箱'], categoryCode: '22', level1Keyword: '冷藏', defaultLevel1: '医用冷藏与生物安全防护设备', defaultLevel2: '医用冷藏箱(冰箱) / 生物安全柜 / 洁净工作台' },
  { keywords: ['血气分析', '血气仪', '电解质分析', '血糖仪', '糖化血红蛋白'], categoryCode: '22', level1Keyword: '血气', defaultLevel1: '电解质及血气分析设备', defaultLevel2: '血气分析仪 / 便携式血糖仪' },
  { keywords: ['生化分析仪', '血细胞分析仪', '血球仪', '化学发光', '免疫分析', '凝血分析', '尿液分析', 'PCR', '核酸提取', '离心机', '酶标仪', '洗板机', '显微镜', '切片机', '脱水机', '包埋机', '血型分析', '微生物鉴定'], categoryCode: '22', level1Keyword: '分析', defaultLevel1: '临床检验分析与前处理设备', defaultLevel2: '医用离心机 / 酶标仪 / 显微镜' },
  { keywords: ['高频电刀', '超声刀', '等离子刀', '能量平台', '手术无影灯', '无影灯', '手术动力', '电钻', '铣刀', '双极电凝', '电刀', '手术定位'], categoryCode: '01', level1Keyword: '高频', defaultLevel1: '高频/射频手术设备及附件', defaultLevel2: '高频手术设备' },
  { keywords: ['电生理', '射频消融', '耳声阻抗', '神经监测'], categoryCode: '03', level1Keyword: '神经和心血管', defaultLevel1: '神经和心血管手术器械-电极/导管', defaultLevel2: '心脏电生理标测与消融设备' },
  { keywords: ['直线加速器', '放疗', '后装治疗', '伽马刀', '模拟定位机', '医用影像显示终端', '医用显示器'], categoryCode: '05', level1Keyword: '放射治疗', defaultLevel1: '放射治疗设备', defaultLevel2: '医用电子直线加速器' }
];

/**
 * 在主数据中根据已有字段对齐到标准 NmpaCategoryMasterItem
 */
function resolveCategoryToMaster(
  raw: {
    categoryNo?: string;
    category?: string;
    level1No?: string;
    level1Category?: string;
    level2No?: string;
    level2Category?: string;
  },
  master: NmpaCategoryMasterItem[]
): SmartCategoryResult | null {
  const rawCatNo = String(raw.categoryNo || '').trim();
  const catNo = rawCatNo ? rawCatNo.padStart(2, '0') : '';
  const catText = String(raw.category || '').trim();
  const l1Text = String(raw.level1Category || '').trim();
  const l2Text = String(raw.level2Category || '').trim();

  // 1. 优先精确命中二级或一级分类
  const matched = master.find(
    c =>
      (c.categoryCode === catNo || (catText && (c.categoryName === catText || c.categoryName.includes(catText)))) &&
      ((l2Text && (c.level2Name === l2Text || c.level2Name.includes(l2Text) || l2Text.includes(c.level2Name))) ||
        (l1Text && (c.level1Name === l1Text || c.level1Name.includes(l1Text) || l1Text.includes(c.level1Name))))
  );

  if (matched) {
    return {
      categoryNo: matched.categoryCode,
      category: matched.categoryName,
      level1No: matched.level1Code,
      level1Category: matched.level1Name,
      level2No: matched.level2Code,
      level2Category: matched.level2Name,
      riskClass: matched.riskClass,
      depreciationYears: matched.defaultDepreciationYears,
      productValidity: matched.defaultDepreciationYears ? String(matched.defaultDepreciationYears) : undefined,
      matchedItem: matched
    };
  }

  // 2. 若历史档案自带真实一二级分类名称，优先保留其真实一二级名称，并用 NMPA 22大类规范大类名称
  const mainMeta = NMPA_22_MAIN_CATEGORIES.find(
    m => m.code === catNo || m.shortName === catText || m.name === catText || (catText && catText.includes(m.shortName))
  );

  if (mainMeta && l1Text) {
    return {
      categoryNo: mainMeta.code,
      category: mainMeta.name,
      level1No: raw.level1No || `${mainMeta.code}-01`,
      level1Category: l1Text,
      level2No: raw.level2No || '01',
      level2Category: l2Text || l1Text
    };
  }

  // 3. 若无具体一二级文本，再按大类编码取主数据首项
  if (catNo && /^\d{2}$/.test(catNo)) {
    const firstInCat = master.find(c => c.categoryCode === catNo);
    if (firstInCat) {
      return {
        categoryNo: firstInCat.categoryCode,
        category: firstInCat.categoryName,
        level1No: firstInCat.level1Code,
        level1Category: firstInCat.level1Name,
        level2No: firstInCat.level2Code,
        level2Category: firstInCat.level2Name,
        riskClass: firstInCat.riskClass,
        depreciationYears: firstInCat.defaultDepreciationYears,
        productValidity: firstInCat.defaultDepreciationYears ? String(firstInCat.defaultDepreciationYears) : undefined,
        matchedItem: firstInCat
      };
    }
  }

  if (mainMeta) {
    return {
      categoryNo: mainMeta.code,
      category: mainMeta.name,
      level1No: raw.level1No || `${mainMeta.code}-01`,
      level1Category: l1Text || mainMeta.shortName,
      level2No: raw.level2No || '01',
      level2Category: l2Text || l1Text || mainMeta.shortName
    };
  }

  return null;
}

/**
 * 智能识别 NMPA 大类 / 一级分类 / 二级分类
 */
export function inferNmpaClassification(params: {
  name?: string;
  model?: string;
  registrationNo?: string;
  allEquipment?: MedicalEquipment[];
  categoryMaster?: NmpaCategoryMasterItem[];
}): SmartFieldInference<SmartCategoryResult> | undefined {
  // 始终合并默认 NMPA 22大类主数据，避免旧版 localStorage 缓存缺少部分大类导致识别失败
  const master = (() => {
    const base = params.categoryMaster && params.categoryMaster.length > 0 ? [...params.categoryMaster] : [];
    const ids = new Set(base.map(c => c.id));
    for (const defItem of DEFAULT_NMPA_CATEGORY_MASTER) {
      if (!ids.has(defItem.id)) {
        base.push(defItem);
        ids.add(defItem.id);
      }
    }
    return base;
  })();

  const name = String(params.name || '').trim();
  const model = String(params.model || '').trim();
  const regNo = String(params.registrationNo || '').trim();
  const allEq = (params.allEquipment || []).filter(e => e.categoryNo !== '99');

  if (!name && !model && !regNo) return undefined;

  const parsedReg = parseNmpaRegistrationNo(regNo);

  // Tier 1: 历史在册同注册证设备（最权威）
  if (regNo && regNo.length >= 8) {
    const cleanReg = regNo.replace(/\s+/g, '').toLowerCase();
    const sameReg = allEq.find(
      e => e.registrationNo && e.registrationNo.replace(/\s+/g, '').toLowerCase() === cleanReg && e.categoryNo
    );
    if (sameReg) {
      const resolved = resolveCategoryToMaster(sameReg, master);
      if (resolved) {
        return {
          value: {
            ...resolved,
            riskClass: parsedReg?.riskClass || resolved.riskClass
          },
          confidence: 'high',
          source: '同证历史台账',
          reason: `匹配院内同注册证在册设备「${sameReg.name}」的 NMPA 三级分类`
        };
      }
    }
  }

  // Tier 2: NMPA 分类主数据关键词引擎（若注册证已解出大类码，则优先在该大类内匹配）
  const narrowedMaster = parsedReg?.categoryCode
    ? master.filter(c => c.categoryCode === parsedReg.categoryCode)
    : [];

  if (narrowedMaster.length > 0 && (name || model)) {
    const narrowedMatch = matchEquipmentToNmpaCategory(name, model, narrowedMaster);
    if (narrowedMatch.matchedItem) {
      const item = narrowedMatch.matchedItem;
      return {
        value: {
          categoryNo: item.categoryCode,
          category: item.categoryName,
          level1No: item.level1Code,
          level1Category: item.level1Name,
          level2No: item.level2Code,
          level2Category: item.level2Name,
          riskClass: parsedReg?.riskClass || item.riskClass,
          depreciationYears: item.defaultDepreciationYears,
          productValidity: item.defaultDepreciationYears ? String(item.defaultDepreciationYears) : undefined,
          matchedItem: item
        },
        confidence: 'high',
        source: '注册证+主数据',
        reason: `注册证大类码[${parsedReg?.categoryCode}]结合${narrowedMatch.reason}`
      };
    }
  }

  // Tier 3: 全量 NMPA 主数据匹配
  if (name || model) {
    const fullMatch = matchEquipmentToNmpaCategory(name, model, master);
    if (fullMatch.matchedItem && fullMatch.score >= 10) {
      const item = fullMatch.matchedItem;
      return {
        value: {
          categoryNo: item.categoryCode,
          category: item.categoryName,
          level1No: item.level1Code,
          level1Category: item.level1Name,
          level2No: item.level2Code,
          level2Category: item.level2Name,
          riskClass: parsedReg?.riskClass || item.riskClass,
          depreciationYears: item.defaultDepreciationYears,
          productValidity: item.defaultDepreciationYears ? String(item.defaultDepreciationYears) : undefined,
          matchedItem: item
        },
        confidence: fullMatch.score >= 20 ? 'high' : 'medium',
        source: 'NMPA主数据',
        reason: fullMatch.reason
      };
    }
  }

  // Tier 4: 历史在册同名/同型号设备众数匹配（支持 2 字及以上常用简称如 彩超/胃镜/病床）
  if (name.length >= 2 && allEq.length > 0) {
    const lowName = name.toLowerCase();
    const lowModel = model.toLowerCase();
    const similar = allEq.filter(e => {
      const en = (e.name || '').toLowerCase();
      const em = (e.model || '').toLowerCase();
      const l2 = (e.level2Category || '').toLowerCase();
      if (!en) return false;
      return (
        en === lowName ||
        (lowModel.length >= 3 && em === lowModel) ||
        (lowName.length >= 2 && (en.includes(lowName) || l2.includes(lowName))) ||
        (lowName.length >= 3 && lowName.includes(en))
      );
    });

    if (similar.length > 0) {
      const freq = new Map<string, { count: number; sample: MedicalEquipment }>();
      for (const eq of similar) {
        const key = `${eq.categoryNo || ''}|${eq.level1Category || ''}|${eq.level2Category || ''}`;
        const prev = freq.get(key);
        if (prev) prev.count += 1;
        else freq.set(key, { count: 1, sample: eq });
      }
      const best = Array.from(freq.values()).sort((a, b) => b.count - a.count)[0];
      if (best?.sample) {
        const resolved = resolveCategoryToMaster(best.sample, master);
        if (resolved) {
          return {
            value: {
              ...resolved,
              riskClass: parsedReg?.riskClass || resolved.riskClass
            },
            confidence: best.count >= 2 ? 'high' : 'medium',
            source: '院内同类台账',
            reason: `参考院内 ${best.count} 台同类在册设备「${best.sample.name}」的分类归口`
          };
        }
      }
    }
  }

  // Tier 5: 扩展临床器械同义词词典（含全 22 大类兜底一级/二级分类）
  const combined = `${name} ${model}`.toLowerCase();
  for (const hint of EXTENDED_NMPA_HINTS) {
    const hit = hint.keywords.find(kw => combined.includes(kw.toLowerCase()));
    if (hit) {
      const candidates = master.filter(c => c.categoryCode === hint.categoryCode);
      const picked =
        (hint.level2Keyword && candidates.find(c => c.level2Name.includes(hint.level2Keyword!))) ||
        (hint.level1Keyword && candidates.find(c => c.level1Name.includes(hint.level1Keyword!))) ||
        candidates[0];
      if (picked) {
        return {
          value: {
            categoryNo: picked.categoryCode,
            category: picked.categoryName,
            level1No: picked.level1Code,
            level1Category: picked.level1Name,
            level2No: picked.level2Code,
            level2Category: picked.level2Name,
            riskClass: parsedReg?.riskClass || picked.riskClass,
            depreciationYears: picked.defaultDepreciationYears,
            productValidity: picked.defaultDepreciationYears ? String(picked.defaultDepreciationYears) : undefined,
            matchedItem: picked
          },
          confidence: 'medium',
          source: '器械知识库',
          reason: `识别品名特征「${hit}」，归口至 ${picked.categoryName}`
        };
      }
      const mainMeta = NMPA_22_MAIN_CATEGORIES.find(m => m.code === hint.categoryCode);
      if (mainMeta) {
        return {
          value: {
            categoryNo: mainMeta.code,
            category: mainMeta.name,
            level1No: `${mainMeta.code}-01`,
            level1Category: hint.defaultLevel1,
            level2No: '01',
            level2Category: hint.defaultLevel2,
            riskClass: parsedReg?.riskClass || 'II类'
          },
          confidence: 'medium',
          source: '器械知识库',
          reason: `识别品名特征「${hit}」，归口至 ${mainMeta.name}`
        };
      }
    }
  }

  // Tier 6: 仅依据注册证 2 位大类码回退匹配
  if (parsedReg?.categoryCode) {
    const byCode = master.find(c => c.categoryCode === parsedReg.categoryCode);
    if (byCode) {
      return {
        value: {
          categoryNo: byCode.categoryCode,
          category: byCode.categoryName,
          level1No: byCode.level1Code,
          level1Category: byCode.level1Name,
          level2No: byCode.level2Code,
          level2Category: byCode.level2Name,
          riskClass: parsedReg.riskClass || byCode.riskClass,
          depreciationYears: byCode.defaultDepreciationYears,
          productValidity: byCode.defaultDepreciationYears ? String(byCode.defaultDepreciationYears) : undefined,
          matchedItem: byCode
        },
        confidence: 'medium',
        source: '注册证大类码',
        reason: `由注册证号编码段自动识别大类 ${byCode.categoryName}（请复核一二级分类）`
      };
    }
    const mainMeta = NMPA_22_MAIN_CATEGORIES.find(m => m.code === parsedReg.categoryCode);
    if (mainMeta) {
      return {
        value: {
          categoryNo: mainMeta.code,
          category: mainMeta.name,
          level1No: `${mainMeta.code}-01`,
          level1Category: mainMeta.shortName,
          level2No: '01',
          level2Category: mainMeta.shortName,
          riskClass: parsedReg.riskClass || 'II类'
        },
        confidence: 'medium',
        source: '注册证大类码',
        reason: `由注册证号编码段自动识别大类 ${mainMeta.name}（请复核一二级分类）`
      };
    }
  }

  return undefined;
}

/**
 * 临床专科 -> 医院科室关键词映射表
 */
const DEVICE_TO_DEPT_RULES: Array<{
  deviceKeywords: string[];
  deptKeywords: string[];
  reasonTag: string;
}> = [
  { deviceKeywords: ['麻醉机', '无影灯', '手术床', '电动手术台', '高频电刀', '超声刀', '腹腔镜', '光学视管', '关节镜', '等离子刀', '能量平台', '手术动力', '吊塔'], deptKeywords: ['麻醉手术', '手术室'], reasonTag: '手术室专用器械' },
  { deviceKeywords: ['彩超', 'B超', '超声诊断', '多普勒超声'], deptKeywords: ['超声', '特检'], reasonTag: '超声影像专科设备' },
  { deviceKeywords: ['CT', 'DR', 'X射线', '磁共振', 'MRI', '核磁', '钼靶', '数字胃肠', '影像显示'], deptKeywords: ['医学影像', '影像科', '放射'], reasonTag: '放射影像专科设备' },
  { deviceKeywords: ['DSA', '血管造影'], deptKeywords: ['介入', '导管室', '医学影像'], reasonTag: '介入导管室设备' },
  { deviceKeywords: ['直线加速器', '放疗', '后装治疗', '模拟定位'], deptKeywords: ['放疗', '肿瘤'], reasonTag: '放疗专科设备' },
  { deviceKeywords: ['生化分析', '血细胞', '血球仪', '化学发光', '免疫分析', '凝血分析', 'PCR', '核酸', '离心机', '生物安全柜', '尿液分析'], deptKeywords: ['检验', '临床检验'], reasonTag: '检验科常规分析仪器' },
  { deviceKeywords: ['病理', '切片机', '脱水机', '包埋机', '染色机'], deptKeywords: ['病理'], reasonTag: '病理科制片设备' },
  { deviceKeywords: ['胃镜', '肠镜', '电子内窥镜', '内镜清洗'], deptKeywords: ['内镜', '消化'], reasonTag: '内镜中心/消化科设备' },
  { deviceKeywords: ['牙椅', '口腔综合治疗', '牙科', '种植机', '洁牙机', 'CBCT', '口腔全景', '光固化'], deptKeywords: ['口腔'], reasonTag: '口腔专科设备' },
  { deviceKeywords: ['裂隙灯', '眼底', 'OCT', '眼压计', '验光', '视野计', '眼科', '超声乳化'], deptKeywords: ['眼科'], reasonTag: '眼科专科设备' },
  { deviceKeywords: ['血透', '血液透析', '透析水处理', '血滤'], deptKeywords: ['血液净化', '血透', '肾病'], reasonTag: '血液净化专科设备' },
  { deviceKeywords: ['灭菌器', '脉动真空', '低温等离子', '清洗消毒器', '封口机', '超声清洗'], deptKeywords: ['消毒供应', '供应室'], reasonTag: '消毒供应中心设备' },
  { deviceKeywords: ['胎心监护', '产床', '胎儿多普勒', '宫腔镜', '阴道镜', '利普刀', 'LEEP', '盆底', '母婴'], deptKeywords: ['产科', '妇科', '产房', '母婴'], reasonTag: '妇产专科设备' },
  { deviceKeywords: ['婴儿培养箱', '辐射保暖台', '蓝光', '耳声发射', '新生儿'], deptKeywords: ['新生儿', '儿科', '产科', '母婴'], reasonTag: '儿科/新生儿专科设备' },
  { deviceKeywords: ['呼吸机', 'CRRT', '血气分析', '亚低温', '有创血压'], deptKeywords: ['重症医学', 'ICU', '急诊'], reasonTag: '重症生命支持设备' },
  { deviceKeywords: ['除颤', 'AED', '心肺复苏', '洗胃机', '转运呼吸机'], deptKeywords: ['急诊', '重症医学', 'ICU'], reasonTag: '急救抢救设备' },
  { deviceKeywords: ['牵引', '中频', '低频', '冲击波', '康复', '吞咽', '经颅磁', 'CPM', '理疗', '熏蒸', '艾灸'], deptKeywords: ['康复医学', '理疗', '中医'], reasonTag: '康复理疗专科设备' },
  { deviceKeywords: ['心电图', '动态心电', '肌电图', '脑电图', '经颅多普勒', '肺功能'], deptKeywords: ['功能检查', '心电', '心血管'], reasonTag: '功能检查专科设备' },
  { deviceKeywords: ['监护仪', '输液泵', '注射泵', '雾化器', '血糖仪', '血压计'], deptKeywords: ['重症医学', '急诊', '麻醉手术'], reasonTag: '临床通用监护/注输设备' },
  { deviceKeywords: ['红蓝光', '光子嫩肤', '点阵激光', '皮肤镜', '伍德灯'], deptKeywords: ['皮肤', '美容'], reasonTag: '皮肤美容专科设备' },
  { deviceKeywords: ['支气管镜', '无创呼吸机', '高流量湿化'], deptKeywords: ['呼吸', '重症医学'], reasonTag: '呼吸专科设备' },
  { deviceKeywords: ['膀胱镜', '输尿管镜', '碎石', '钬激光'], deptKeywords: ['泌尿'], reasonTag: '泌尿外科专科设备' },
  { deviceKeywords: ['鼻窦镜', '耳内镜', '纯音听力', '声导抗', '耳鼻喉综合治疗台'], deptKeywords: ['耳鼻喉', '五官'], reasonTag: '耳鼻喉专科设备' }
];

const NMPA_CATEGORY_TO_DEPT_KEYWORDS: Record<string, string[]> = {
  '01': ['麻醉手术', '手术室'],
  '05': ['放疗', '肿瘤'],
  '06': ['医学影像', '超声', '麻醉手术'],
  '07': ['重症医学', '功能检查', '急诊'],
  '08': ['重症医学', '急诊', '麻醉手术'],
  '09': ['康复医学', '理疗', '皮肤'],
  '10': ['血液净化', '血透', '内分泌风湿肾病'],
  '11': ['消毒供应', '供应室'],
  '14': ['急诊', '重症医学'],
  '15': ['麻醉手术', '急诊'],
  '16': ['眼科'],
  '17': ['口腔'],
  '18': ['妇科', '产科', '产房'],
  '19': ['康复医学', '老年康复'],
  '20': ['中医', '理疗'],
  '22': ['检验', '病理']
};

function findBestDepartmentByKeywords(
  deptKeywords: string[],
  departments: DepartmentMaster[]
): DepartmentMaster[] {
  const hits: DepartmentMaster[] = [];
  const seen = new Set<string>();
  for (const kw of deptKeywords) {
    const lowKw = kw.toLowerCase();
    for (const d of departments) {
      if (seen.has(d.id)) continue;
      if (d.name.toLowerCase().includes(lowKw)) {
        hits.push(d);
        seen.add(d.id);
      }
    }
  }
  return hits;
}

/**
 * 智能匹配采购合同（按合同号 / 设备名 / 厂家 / 科室）
 */
export function matchProcurementContractForIntake(params: {
  name?: string;
  model?: string;
  manufacturer?: string;
  department?: string;
  contractNo?: string;
  contracts?: ProcurementContractRecord[];
}): { contract: ProcurementContractRecord; score: number; reason: string } | undefined {
  const list = params.contracts && params.contracts.length > 0
    ? params.contracts
    : loadHospitalProcurementContracts();

  const equipmentContracts = list.filter(c => c.contractType === 'equipment_procurement' || !c.contractType);
  if (equipmentContracts.length === 0) return undefined;

  const explicitNo = String(params.contractNo || '').trim().toLowerCase();
  if (explicitNo) {
    const exact = equipmentContracts.find(
      c => c.contractNo.toLowerCase() === explicitNo || c.id.toLowerCase() === explicitNo
    );
    if (exact) {
      return {
        contract: exact,
        score: 100,
        reason: `已精确关联合同 ${exact.contractNo}`
      };
    }
  }

  const name = String(params.name || '').trim().toLowerCase();
  const model = String(params.model || '').trim().toLowerCase();
  const mfr = String(params.manufacturer || '').trim().toLowerCase();
  const dept = String(params.department || '').trim().toLowerCase();
  if (name.length < 2) return undefined;

  // 提取中文词干（>=2字）和英文/数字型号词干
  const tokens = Array.from(
    new Set(
      `${name} ${model}`
        .split(/[\s\-_/（）()【】,，、]+/)
        .map(t => t.trim())
        .filter(t => t.length >= 2)
    )
  );

  let best: { contract: ProcurementContractRecord; score: number; reason: string } | undefined;

  for (const c of equipmentContracts) {
    const hay = `${c.contractName} ${c.primaryProjectName} ${c.remarks || ''}`.toLowerCase();
    let score = 0;
    const reasons: string[] = [];

    if (hay.includes(name)) {
      score += 45;
      reasons.push('合同标的含设备名');
    } else {
      let tokenHits = 0;
      for (const tok of tokens) {
        if (tok.length >= 2 && hay.includes(tok)) {
          score += Math.min(20, tok.length * 4);
          tokenHits++;
        }
      }
      if (tokenHits > 0) reasons.push(`命中${tokenHits}项合同标的关键词`);
    }

    if (model.length >= 3 && hay.includes(model)) {
      score += 25;
      reasons.push('命中设备型号');
    }

    if (mfr.length >= 2 && c.vendorName && c.vendorName.toLowerCase().includes(mfr.slice(0, 4))) {
      score += 15;
      reasons.push('供应商/厂家吻合');
    }

    if (dept && c.department && (c.department.toLowerCase().includes(dept) || dept.includes(c.department.toLowerCase()))) {
      score += 15;
      reasons.push('申购科室一致');
    }

    if (score >= 38 && (!best || score > best.score)) {
      best = {
        contract: c,
        score,
        reason: `自动匹配采购合同 ${c.contractNo}（${reasons.join('、')}）`
      };
    }
  }

  return best;
}

/**
 * 智能识别使用科室（同时给出候补科室建议）
 */
export function inferDepartmentForIntake(params: {
  name?: string;
  model?: string;
  registrationNo?: string;
  usageLocation?: string;
  categoryNo?: string;
  matchedContract?: ProcurementContractRecord;
  allEquipment?: MedicalEquipment[];
  departments: DepartmentMaster[];
}): {
  primary?: SmartFieldInference<DepartmentMaster>;
  alternatives: DepartmentMaster[];
} {
  const depts = params.departments || [];
  if (depts.length === 0) return { alternatives: [] };

  const candidates: Array<{
    dept: DepartmentMaster;
    score: number;
    confidence: 'high' | 'medium' | 'low';
    source: string;
    reason: string;
  }> = [];

  const pushCandidate = (
    dept: DepartmentMaster | undefined,
    score: number,
    confidence: 'high' | 'medium' | 'low',
    source: string,
    reason: string
  ) => {
    if (!dept) return;
    const existing = candidates.find(c => c.dept.id === dept.id);
    if (existing) {
      if (score > existing.score) {
        existing.score = score;
        existing.confidence = confidence;
        existing.source = source;
        existing.reason = reason;
      }
    } else {
      candidates.push({ dept, score, confidence, source, reason });
    }
  };

  // 1. 匹配到的采购合同申购科室（最高优先级）
  if (params.matchedContract?.department) {
    const cDept = depts.find(
      d => d.name === params.matchedContract!.department || d.name.includes(params.matchedContract!.department)
    );
    pushCandidate(
      cDept,
      98,
      'high',
      '采购合同',
      `与采购合同 ${params.matchedContract.contractNo} 申购科室一致`
    );
  }

  // 2. 设备名称或使用场所文本中直接含院内科室名称（如“手术室-高清腹腔镜”、“ICU监护仪”）
  const textHint = `${params.name || ''} ${params.usageLocation || ''}`.trim();
  if (textHint.length >= 2) {
    const sortedByLen = [...depts].sort((a, b) => b.name.length - a.name.length);
    for (const d of sortedByLen) {
      const shortCore = d.name.replace(/科$|室$|中心$|病区$/, '');
      if (textHint.includes(d.name)) {
        pushCandidate(d, 95, 'high', '名称/场所直出', `设备名称或场所明确包含「${d.name}」`);
        break;
      } else if (shortCore.length >= 2 && textHint.includes(shortCore)) {
        pushCandidate(d, 82, 'high', '名称/场所线索', `文本包含科室特征词「${shortCore}」`);
      }
    }
  }

  // 3. 历史在册同类/同证设备分布统计（医院真实使用科室规律）
  const name = String(params.name || '').trim().toLowerCase();
  const regNo = String(params.registrationNo || '').trim().toLowerCase();
  const allEq = params.allEquipment || [];
  if ((name.length >= 2 || regNo.length >= 8) && allEq.length > 0) {
    const deptCounts = new Map<string, number>();
    for (const eq of allEq) {
      if (!eq.department) continue;
      const en = (eq.name || '').toLowerCase();
      const er = (eq.registrationNo || '').toLowerCase();
      let weight = 0;
      if (regNo.length >= 8 && er === regNo) weight = 4;
      else if (name.length >= 2 && en === name) weight = 3;
      else if (name.length >= 3 && (en.includes(name) || name.includes(en))) weight = 1;
      if (weight > 0) {
        deptCounts.set(eq.department, (deptCounts.get(eq.department) || 0) + weight);
      }
    }

    const ranked = Array.from(deptCounts.entries()).sort((a, b) => b[1] - a[1]);
    ranked.slice(0, 4).forEach(([deptName, weight], idx) => {
      const matched = depts.find(d => d.name === deptName || d.name.includes(deptName) || deptName.includes(d.name));
      if (matched) {
        pushCandidate(
          matched,
          idx === 0 ? Math.min(90, 70 + weight * 2) : 64 - idx * 4,
          idx === 0 && weight >= 3 ? 'high' : 'medium',
          '院内台账分布',
          `院内同类设备集中配备于「${matched.name}」`
        );
      }
    });
  }

  // 4. 专科器械 -> 临床科室映射规则
  const combined = `${params.name || ''} ${params.model || ''}`.toLowerCase();
  if (combined.trim().length >= 2) {
    for (const rule of DEVICE_TO_DEPT_RULES) {
      const hitKw = rule.deviceKeywords.find(kw => combined.includes(kw.toLowerCase()));
      if (hitKw) {
        const matchedDepts = findBestDepartmentByKeywords(rule.deptKeywords, depts);
        matchedDepts.slice(0, 3).forEach((d, idx) => {
          pushCandidate(
            d,
            idx === 0 ? 78 : 62 - idx * 4,
            idx === 0 ? 'high' : 'medium',
            '专科设备规则',
            `${rule.reasonTag}（命中「${hitKw}」）`
          );
        });
        break;
      }
    }
  }

  // 5. NMPA 大类码 -> 默认科室兜底
  if (params.categoryNo && NMPA_CATEGORY_TO_DEPT_KEYWORDS[params.categoryNo]) {
    const matchedDepts = findBestDepartmentByKeywords(NMPA_CATEGORY_TO_DEPT_KEYWORDS[params.categoryNo], depts);
    matchedDepts.slice(0, 2).forEach((d, idx) => {
      pushCandidate(
        d,
        55 - idx * 5,
        'medium',
        'NMPA大类推荐',
        `按 NMPA [${params.categoryNo}] 大类常规临床使用科室推荐`
      );
    });
  }

  candidates.sort((a, b) => b.score - a.score);
  const top = candidates[0];
  return {
    primary: top
      ? {
          value: top.dept,
          confidence: top.confidence,
          source: top.source,
          reason: top.reason
        }
      : undefined,
    alternatives: candidates.slice(1, 4).map(c => c.dept)
  };
}

/**
 * 智能分配设备责任人（综合科室默认责任工程师、院内台账同科室/同类分管习惯、医工专长与负荷）
 */
export function inferResponsibleManager(params: {
  departmentName?: string;
  categoryNo?: string;
  categoryName?: string;
  equipmentName?: string;
  departments: DepartmentMaster[];
  staff: StaffPersonMaster[];
  allEquipment?: MedicalEquipment[];
}): SmartFieldInference<{ name: string; staff?: StaffPersonMaster }> | undefined {
  const deptName = String(params.departmentName || '').trim();
  const departments = params.departments || [];
  const staff = params.staff || [];
  const allEq = params.allEquipment || [];

  const matchedDept = departments.find(d => d.name === deptName);
  const findStaffByName = (name?: string) =>
    name ? staff.find(s => s.name === name || s.name.includes(name)) : undefined;

  // 1. 优先参考院内同科室 + 同大类的历史真实分管工程师（如麻醉手术科高频由孙志强/崔伟分管）
  if (deptName && allEq.length > 0) {
    const sameDeptEq = allEq.filter(e => e.department === deptName && e.manager && e.manager.trim());
    if (sameDeptEq.length > 0) {
      const sameDeptAndCat = params.categoryNo
        ? sameDeptEq.filter(e => e.categoryNo === params.categoryNo)
        : [];
      const pool = sameDeptAndCat.length > 0 ? sameDeptAndCat : sameDeptEq;
      const counts = new Map<string, number>();
      for (const eq of pool) {
        const m = eq.manager!.trim();
        counts.set(m, (counts.get(m) || 0) + 1);
      }
      const topEntry = Array.from(counts.entries()).sort((a, b) => b[1] - a[1])[0];
      if (topEntry) {
        const [mgrName, cnt] = topEntry;
        const person = findStaffByName(mgrName);
        if (!person || person.status === 'active') {
          return {
            value: { name: mgrName, staff: person },
            confidence: 'high',
            source: sameDeptAndCat.length > 0 ? '科室+大类分管' : '科室片区责任',
            reason:
              sameDeptAndCat.length > 0
                ? `「${deptName}」该类设备当前由 ${mgrName} 分管（在管 ${cnt} 台）`
                : `「${deptName}」在册设备主要由 ${mgrName} 负责（在管 ${cnt} 台）`
          };
        }
      }
    }
  }

  // 2. 科室主数据配置的默认责任工程师 (defaultManager)
  if (matchedDept?.defaultManager) {
    const person = findStaffByName(matchedDept.defaultManager);
    return {
      value: { name: matchedDept.defaultManager, staff: person },
      confidence: 'high',
      source: '科室主数据',
      reason: `「${matchedDept.name}」主数据配置默认专管工程师为 ${matchedDept.defaultManager}`
    };
  }

  // 3. 按医工工程师专长领域匹配 (specialties / serviceScope)
  const engineeringStaff = staff.filter(
    s =>
      s.status === 'active' &&
      (s.stakeholderCategory === 'hospital_engineering' ||
        s.role === '维修工程师' ||
        s.role === '设备管理员' ||
        s.isEquipmentAdmin)
  );

  const deviceText = `${params.equipmentName || ''} ${params.categoryName || ''}`.toLowerCase();
  if (engineeringStaff.length > 0 && deviceText.trim()) {
    let bestEng: { person: StaffPersonMaster; score: number; hit: string } | undefined;
    for (const eng of engineeringStaff) {
      const specText = `${(eng.specialties || []).join(' ')} ${eng.serviceScope || ''}`.toLowerCase();
      let score = 0;
      let hit = '';
      const probes = [
        { kws: ['放射', 'ct', 'dr', 'dsa', '影像', 'x射线', '磁共振'], label: '放射影像专长' },
        { kws: ['呼吸', '急救', '除颤', '麻醉', '监护', '生命支持'], label: '急救生命支持专长' },
        { kws: ['检验', '生化', '血球', '发光', 'pcr'], label: '检验分析设备专长' },
        { kws: ['手术', '电刀', '内窥镜', '腹腔镜', '视管'], label: '手术与内镜专长' },
        { kws: ['计量', '强检', '血压', '心电'], label: '计量强检专长' }
      ];
      for (const p of probes) {
        if (p.kws.some(k => deviceText.includes(k)) && p.kws.some(k => specText.includes(k))) {
          score += 20;
          hit = p.label;
        }
      }
      if (eng.departmentName === deptName) {
        score += 15;
        hit = hit || '本科室设备管理员';
      }
      if (score > (bestEng?.score || 0)) {
        bestEng = { person: eng, score, hit };
      }
    }
    if (bestEng && bestEng.score > 0) {
      return {
        value: { name: bestEng.person.name, staff: bestEng.person },
        confidence: 'medium',
        source: '工程师专长',
        reason: `匹配医工专长「${bestEng.hit}」，智能指派 ${bestEng.person.name}`
      };
    }
  }

  // 4. 兜底分配设备科在岗首选工程师
  const primaryEng =
    engineeringStaff.find(s => s.isPrimaryContact && s.stakeholderCategory === 'hospital_engineering') ||
    engineeringStaff[0];
  if (primaryEng) {
    return {
      value: { name: primaryEng.name, staff: primaryEng },
      confidence: 'low',
      source: '设备科默认分配',
      reason: `默认分配医学工程处主责工程师 ${primaryEng.name}`
    };
  }

  return undefined;
}

/**
 * 综合一键智能推演（用于新增设备入库登记实时联动）
 */
export function runSmartEquipmentIntakeInference(
  input: SmartIntakeInferenceInput
): SmartIntakeInferenceResult {
  const inboundDate = normalizeToIsoDate(input.inboundDate, getTodayIsoDate());
  const parsedRegistration = parseNmpaRegistrationNo(input.registrationNo);

  // 1. NMPA 分类目录（大类 / 一级分类 / 二级分类）
  const category = inferNmpaClassification({
    name: input.name,
    model: input.model,
    registrationNo: input.registrationNo,
    allEquipment: input.allEquipment,
    categoryMaster: input.categoryMaster
  });

  // 2. 采购合同自动匹配
  const matchedContract = matchProcurementContractForIntake({
    name: input.name,
    model: input.model,
    manufacturer: input.manufacturer,
    department: input.selectedDepartment,
    contractNo: input.contractNo,
    contracts: input.contracts
  });

  // 3. 使用科室智能识别
  const deptRes = inferDepartmentForIntake({
    name: input.name,
    model: input.model,
    registrationNo: input.registrationNo,
    usageLocation: input.usageLocation,
    categoryNo: category?.value.categoryNo || parsedRegistration?.categoryCode,
    matchedContract: matchedContract?.contract,
    allEquipment: input.allEquipment,
    departments: input.departments
  });

  const resolvedDeptName = input.selectedDepartment || deptRes.primary?.value.name;

  // 4. 设备责任人智能分配
  const manager = inferResponsibleManager({
    departmentName: resolvedDeptName,
    categoryNo: category?.value.categoryNo || parsedRegistration?.categoryCode,
    categoryName: category?.value.category,
    equipmentName: input.name,
    departments: input.departments,
    staff: input.staff,
    allEquipment: input.allEquipment
  });

  // 5. 购入日期：有匹配合同时取合同签约日，无合同数据默认同入库日期
  const contractSignedIso = normalizeToIsoDate(matchedContract?.contract.signedDate);
  const purchaseDate: SmartFieldInference<string> = contractSignedIso
    ? {
        value: contractSignedIso,
        confidence: 'high',
        source: '采购合同',
        reason: `已关联合同 ${matchedContract!.contract.contractNo}，购入日期取签约日 ${contractSignedIso}`
      }
    : {
        value: inboundDate,
        confidence: 'high',
        source: '默认同入库日',
        reason: '未匹配到采购合同数据，默认购入日期为入库日期'
      };

  // 6. 临床启用日期：默认等于入库日期
  const enableDate: SmartFieldInference<string> = {
    value: inboundDate,
    confidence: 'high',
    source: '默认同入库日',
    reason: '新机验收建档默认临床启用日期为入库日期'
  };

  // 7. 出厂日期：优先 UDI / SN 日期码解析，否则按入库前30天合理预填
  const manufactureDate = inferManufactureDateFromSn(
    input.sn,
    inboundDate,
    contractSignedIso || undefined
  );

  return {
    inboundDate,
    category,
    department: deptRes.primary,
    alternativeDepartments: deptRes.alternatives,
    manager,
    manufactureDate,
    enableDate,
    purchaseDate,
    matchedContract,
    parsedRegistration
  };
}
