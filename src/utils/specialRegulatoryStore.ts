import {
  MedicalEquipment,
  NonMedicalSubCategory,
  NonMedicalCertType,
  LaminarAnnualInspectionRecord,
  SpecialEquipmentProfile,
  SpecialEquipmentCategory,
  SafetyAccessoryItem,
  SpecialEquipmentOperator,
  SpecialInspectionRectificationLog,
  RadiationDeviceProfile,
  RadiationRoomRecord,
  RadiationLicenseRecord,
  RadiationStaffDoseRecord
} from '../types';
import { isLaminarPurificationEquipment, isNonMedicalSpecialEquipment } from './laminarFilterUtils';

// ============================================================================
// 日期到期与预警状态统一计算工具
// ============================================================================

export interface DueStatusInfo {
  daysRemaining: number | null;
  level: 'overdue' | 'due_soon' | 'normal' | 'unknown';
  label: string;
}

export function getDueStatus(nextDate?: string, warnDays = 30): DueStatusInfo {
  if (!nextDate) {
    return { daysRemaining: null, level: 'unknown', label: '未排期' };
  }
  const normalized = nextDate.replace(/\//g, '-').trim();
  const target = new Date(`${normalized}T23:59:59`);
  if (isNaN(target.getTime())) {
    return { daysRemaining: null, level: 'unknown', label: '日期异常' };
  }
  const now = new Date();
  const diffMs = target.getTime() - now.getTime();
  const days = Math.ceil(diffMs / (1000 * 60 * 60 * 24));
  if (days < 0) {
    return { daysRemaining: days, level: 'overdue', label: `已超期 ${Math.abs(days)} 天` };
  }
  if (days <= warnDays) {
    return { daysRemaining: days, level: 'due_soon', label: `剩余 ${days} 天` };
  }
  return { daysRemaining: days, level: 'normal', label: `有效 (${days}天)` };
}

export function addMonthsToDate(baseDateStr: string, months: number): string {
  const normalized = (baseDateStr || '').replace(/\//g, '-').trim();
  const d = normalized ? new Date(normalized) : new Date();
  if (isNaN(d.getTime())) return '';
  d.setMonth(d.getMonth() + months);
  return d.toISOString().slice(0, 10);
}

// ============================================================================
// CSV 迎检清单通用导出工具
// ============================================================================

export function exportRowsToCsv(filename: string, headers: string[], rows: (string | number | undefined | null)[][]): void {
  const escapeCell = (val: string | number | undefined | null) => {
    const str = val == null ? '' : String(val);
    if (/[",\n\r]/.test(str)) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  };
  const csvLines = [
    headers.map(escapeCell).join(','),
    ...rows.map(row => row.map(escapeCell).join(','))
  ];
  const blob = new Blob(['\uFEFF' + csvLines.join('\r\n')], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename.endsWith('.csv') ? filename : `${filename}.csv`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

// ============================================================================
// 非医设备精细分类 & 双属性医疗器械智能联动识别
// ============================================================================

export const NON_MEDICAL_SUBCATEGORY_META: Record<
  NonMedicalSubCategory,
  { label: string; shortLabel: string; description: string; regulatoryRef: string }
> = {
  medical_gas_water: {
    label: '医用气体与水处理系统',
    shortLabel: '医用气水系统',
    description: '中心供氧、负压吸引、压缩空气、血透/供应室/内镜纯水处理系统',
    regulatoryRef: 'GB 50751 / YY 0572'
  },
  cold_chain_aux: {
    label: '医用冷链与非医辅助',
    shortLabel: '冷链与辅助',
    description: '药品/疫苗/血浆医用冰箱、超低温冰箱、生物安全柜、超净工作台、UPS电源',
    regulatoryRef: 'GSP冷链 / YY 0569'
  },
  disinfection_weixiao: {
    label: '卫消证字消毒感控设备',
    shortLabel: '卫消证字感控',
    description: '持《消毒产品卫生安全评价报告》“卫消证字”的空气消毒机、清洗消毒设备',
    regulatoryRef: '卫消证字 / 消毒管理办法'
  },
  laminar_cleanroom: {
    label: '层流净化设施',
    shortLabel: '层流净化',
    description: '手术室/ICU/供应室洁净空调新风机组、循环机组及高效末端送风装置',
    regulatoryRef: 'GB 50333 医院洁净手术部规范'
  },
  special_non_medical: {
    label: '纯非医特种设备',
    shortLabel: '纯非医特种',
    description: '无医疗器械注册证的医用直梯/病床梯、液氧储罐、医用气体压力管道等',
    regulatoryRef: '《特种设备安全法》'
  },
  other_non_medical: {
    label: '其他非医配套资产',
    shortLabel: '其他非医配套',
    description: '医用气动物流、手术示教终端、呼叫对讲及后勤共管非医设备',
    regulatoryRef: '医院固定资产与后勤共管口径'
  }
};

export const NON_MEDICAL_CERT_TYPE_LABELS: Record<NonMedicalCertType, string> = {
  weixiao: '卫消证字 (消毒产品备案)',
  special_equip_reg: '特种设备使用登记证',
  metrology_calibration: '计量校准/温湿度验证报告',
  industrial_license: '工业生产许可 / 3C / 合格证',
  none_facility: '无单独注册证工程配套'
};

export function classifyNonMedicalSubCategory(eq: Partial<MedicalEquipment>): NonMedicalSubCategory {
  if (eq.nonMedicalSubCategory) return eq.nonMedicalSubCategory;
  if (isLaminarPurificationEquipment(eq)) return 'laminar_cleanroom';

  const text = `${eq.name || ''} ${eq.category || ''} ${eq.level1Category || ''} ${eq.level2Category || ''} ${eq.specialTag || ''} ${eq.nonMedicalCertNo || ''}`;
  if (eq.nonMedicalCertType === 'weixiao' || /卫消证|空气消毒|臭氧消毒|紫外线消毒|等离子消毒|床单位消毒|过氧化氢空间消毒/.test(text)) {
    return 'disinfection_weixiao';
  }
  if (/液氧|电梯|直梯|病床梯|压力管道|锅炉|空压储气罐/.test(text)) {
    return 'special_non_medical';
  }
  if (/供氧|汇流排|负压吸引|压缩空气|制氧|纯水|反渗透|软水|水处理|RO水/.test(text)) {
    return 'medical_gas_water';
  }
  if (/冰箱|冷链|冰柜|冷库|阴凉库|生物安全柜|超净工作台|UPS|不间断电源|恒温箱|干燥箱|水浴锅|天平/.test(text)) {
    return 'cold_chain_aux';
  }
  return 'other_non_medical';
}

export function isSpecialEquipmentCandidate(eq: Partial<MedicalEquipment>): boolean {
  if (!eq) return false;
  if (eq.regulatoryDomains?.includes('special_equipment')) return true;
  if (eq.nonMedicalSubCategory === 'special_non_medical') return true;
  const text = `${eq.name || ''} ${eq.model || ''} ${eq.category || ''} ${eq.level1Category || ''} ${eq.level2Category || ''} ${eq.caoliaoTemplateName || ''} ${eq.specialTag || ''}`;
  return /灭菌器|脉动真空|压力蒸汽|高压蒸汽|高压氧舱|液氧|压力容器|压力管道|电梯|直梯|病床梯|特种设备|蒸汽发生器|锅炉/.test(text);
}

export function inferSpecialCategory(eq: Partial<MedicalEquipment>): SpecialEquipmentCategory {
  const text = `${eq.name || ''} ${eq.category || ''} ${eq.specialTag || ''}`;
  if (/高压氧/.test(text)) return 'hyperbaric_chamber';
  if (/灭菌|脉动真空|压力蒸汽|高压蒸汽/.test(text)) return 'sterilizer_vessel';
  if (/电梯|直梯|病床梯/.test(text)) return 'elevator';
  if (/管道|管网/.test(text)) return 'pressure_pipeline';
  return 'pressure_vessel';
}

export function isRadiationDeviceCandidate(eq: Partial<MedicalEquipment>): boolean {
  if (!eq) return false;
  if (eq.regulatoryDomains?.includes('radiation_device')) return true;
  const text = `${eq.name || ''} ${eq.model || ''} ${eq.category || ''} ${eq.level1Category || ''} ${eq.level2Category || ''} ${eq.specialTag || ''}`;
  if (/超声|彩超|B超|心电|脑电|内窥镜|内镜|呼吸机|监护仪|麻醉机|层流|过滤器/.test(text) && !/射线|CT|DR|DSA|C型臂|C臂|牙片|CBCT|钼靶|骨密度/.test(text)) {
    return false;
  }
  return /(\bCT\b|\bDR\b|\bDSA\b|CBCT|X射线|X光|C型臂|C臂|牙片机|口腔全景|乳腺钼靶|钼靶|双能X|骨密度|数字胃肠|碎石机|直线加速器|模拟定位机|放射|核医学|PET)/i.test(text);
}

// ============================================================================
// 预置医院真实口径非医设备样本（与设备主库按ID无损融合，彻底与医疗器械隔离）
// ============================================================================

export function buildDefaultNonMedicalSeedEquipment(): MedicalEquipment[] {
  return [
    {
      id: 'NM-GAS-001',
      assetCategoryType: 'non_medical_special',
      nonMedicalSubCategory: 'medical_gas_water',
      nonMedicalCertType: 'special_equip_reg',
      nonMedicalCertNo: '容17鲁L00182(26)',
      regulatoryDomains: ['special_equipment'],
      specialTag: '非医设备 · 医用气体生命支持 · 特种压力容器',
      assetNo: 'FY-GAS-2021-001',
      assetOwnership: '医院自有',
      internalNo: 'GAS-01',
      category: '非医设备 · 医用气体与纯水',
      level1Category: '医用中心供氧系统',
      level2Category: '低温液氧储罐及汽化汇流排',
      name: '全院医用中心供氧站 (10m³低温液氧储罐+自动切换汇流排)',
      model: 'CFL-10/0.8 + XY-2×10',
      enableDate: '2021-05-18',
      manufactureDate: '2021-03-10',
      productValidity: '15年',
      sn: 'LY-20210310-088',
      manufacturer: '山东圣阳医用气体工程有限公司',
      calibration: 'No',
      calibrationType: '免计量',
      department: '后勤保障/医用气体站',
      ownerDepartment: '医学工程处',
      building: '医用气体站独立院房',
      floor: '1F',
      usageLocation: '院区东北角独立液氧站',
      manager: '王建国',
      status: '正常运行',
      purchasePrice: 485000,
      supplier: '山东圣阳医用气体工程有限公司',
      lastMaintenanceDate: '2026-09-20',
      nextMaintenanceDate: '2026-12-20',
      repairCount: 0,
      repairRecords: [],
      statusLogs: []
    },
    {
      id: 'NM-GAS-002',
      assetCategoryType: 'non_medical_special',
      nonMedicalSubCategory: 'medical_gas_water',
      nonMedicalCertType: 'industrial_license',
      nonMedicalCertNo: 'GB50751-2022-YYS',
      specialTag: '非医设备 · 医用气体生命支持',
      assetNo: 'FY-GAS-2022-004',
      assetOwnership: '医院自有',
      internalNo: 'GAS-02',
      category: '非医设备 · 医用气体与纯水',
      level1Category: '中心负压吸引系统',
      level2Category: '三泵水环/油润滑负压吸引机组',
      name: '住院楼中心负压吸引与医用压缩空气双联机组',
      model: 'SV-300B / KY-120',
      enableDate: '2022-04-12',
      manufactureDate: '2022-01-25',
      productValidity: '12年',
      sn: 'FY-20220125-302',
      manufacturer: '江苏康泰医用工程有限公司',
      calibration: 'No',
      calibrationType: '免计量',
      department: '后勤保障/医用气体站',
      ownerDepartment: '医学工程处',
      building: '综合病房楼地下机房',
      floor: 'B1',
      usageLocation: '病房楼B1负压与空压机房',
      manager: '王建国',
      status: '正常运行',
      purchasePrice: 368000,
      lastMaintenanceDate: '2026-10-15',
      nextMaintenanceDate: '2026-12-15',
      repairCount: 0,
      repairRecords: [],
      statusLogs: []
    },
    {
      id: 'NM-WAT-001',
      assetCategoryType: 'non_medical_special',
      nonMedicalSubCategory: 'medical_gas_water',
      nonMedicalCertType: 'metrology_calibration',
      nonMedicalCertNo: 'YY0572-RO-202609',
      specialTag: '非医设备 · 血透反渗透纯水系统',
      assetNo: 'FY-WAT-2023-001',
      assetOwnership: '医院自有',
      internalNo: 'WAT-01',
      category: '非医设备 · 医用气体与纯水',
      level1Category: '医用纯水处理系统',
      level2Category: '双级反渗透(RO)热消毒纯水机',
      name: '血液净化中心双级反渗透热消毒纯水处理系统 (60床位)',
      model: 'CWP-3000H 双级RO',
      enableDate: '2023-02-15',
      manufactureDate: '2022-11-18',
      productValidity: '10年',
      sn: 'RO-20221118-060',
      manufacturer: '成都康福来水处理设备有限公司',
      calibration: 'No',
      calibrationType: '免计量',
      department: '血液净化中心',
      ownerDepartment: '血液净化中心',
      building: '综合病房楼',
      floor: '4F',
      usageLocation: '综合病房楼4F 血透纯水间',
      manager: '李明强',
      status: '正常运行',
      purchasePrice: 520000,
      lastMaintenanceDate: '2026-11-01',
      nextMaintenanceDate: '2026-12-05',
      repairCount: 0,
      repairRecords: [],
      statusLogs: []
    },
    {
      id: 'NM-WAT-002',
      assetCategoryType: 'non_medical_special',
      nonMedicalSubCategory: 'medical_gas_water',
      nonMedicalCertType: 'metrology_calibration',
      nonMedicalCertNo: 'WS310-CSSD-202610',
      specialTag: '非医设备 · 供应室与内镜纯化水',
      assetNo: 'FY-WAT-2023-008',
      assetOwnership: '医院自有',
      internalNo: 'WAT-02',
      category: '非医设备 · 医用气体与纯水',
      level1Category: '医用纯水处理系统',
      level2Category: '消毒供应中心纯化水主机',
      name: '消毒供应中心清洗用纯化水与软水制备系统 (1500L/H)',
      model: 'CSSD-RO-1500',
      enableDate: '2023-06-20',
      manufactureDate: '2023-04-12',
      productValidity: '10年',
      sn: 'CSW-20230412-015',
      manufacturer: '山东新华医疗器械股份有限公司',
      calibration: 'No',
      calibrationType: '免计量',
      department: '消毒供应中心',
      ownerDepartment: '消毒供应中心',
      building: '医技综合楼',
      floor: '2F',
      usageLocation: '消毒供应中心水处理间',
      manager: '李明强',
      status: '正常运行',
      purchasePrice: 186000,
      lastMaintenanceDate: '2026-10-20',
      nextMaintenanceDate: '2027-01-20',
      repairCount: 0,
      repairRecords: [],
      statusLogs: []
    },
    {
      id: 'NM-CLD-001',
      assetCategoryType: 'non_medical_special',
      nonMedicalSubCategory: 'cold_chain_aux',
      nonMedicalCertType: 'metrology_calibration',
      nonMedicalCertNo: 'CAL-RZ-2026-0412',
      specialTag: '非医设备 · GSP冷链温控验证',
      assetNo: 'FY-CLD-2022-011',
      assetOwnership: '医院自有',
      internalNo: 'CLD-01',
      category: '非医设备 · 医用冷链与辅助',
      level1Category: '医用冷链储藏设备',
      level2Category: '2~8℃药品/疫苗冷藏柜',
      name: '药剂科双门药品冷藏柜 (2~8℃带无线冷链监测探头)',
      model: 'HYC-940',
      enableDate: '2022-08-10',
      manufactureDate: '2022-06-01',
      productValidity: '10年',
      sn: 'HR-940-22060198',
      manufacturer: '青岛海尔生物医疗股份有限公司',
      calibration: 'Yes',
      calibrationType: '定期校准(自费)',
      department: '药剂科',
      ownerDepartment: '药剂科',
      building: '门诊医技楼',
      floor: '1F',
      usageLocation: '门诊西药房冷链区',
      manager: '张晓丽',
      status: '正常运行',
      purchasePrice: 26800,
      lastMaintenanceDate: '2026-06-15',
      nextMaintenanceDate: '2026-12-10',
      repairCount: 0,
      repairRecords: [],
      statusLogs: []
    },
    {
      id: 'NM-CLD-002',
      assetCategoryType: 'non_medical_special',
      nonMedicalSubCategory: 'cold_chain_aux',
      nonMedicalCertType: 'metrology_calibration',
      nonMedicalCertNo: 'CAL-RZ-2026-0519',
      specialTag: '非医设备 · 超低温样本与试剂存储',
      assetNo: 'FY-CLD-2024-003',
      assetOwnership: '医院自有',
      internalNo: 'CLD-02',
      category: '非医设备 · 医用冷链与辅助',
      level1Category: '医用冷链储藏设备',
      level2Category: '-86℃超低温保存箱',
      name: '检验科 -86℃ 双压缩机超低温样本保存箱 (728L)',
      model: 'DW-86L728J',
      enableDate: '2024-01-20',
      manufactureDate: '2023-11-12',
      productValidity: '10年',
      sn: 'HR-86L-23111207',
      manufacturer: '青岛海尔生物医疗股份有限公司',
      calibration: 'Yes',
      calibrationType: '定期校准(自费)',
      department: '检验科',
      ownerDepartment: '检验科',
      building: '门诊医技楼',
      floor: '2F',
      usageLocation: '检验科分子生物样本室',
      manager: '张晓丽',
      status: '正常运行',
      purchasePrice: 68500,
      lastMaintenanceDate: '2026-07-10',
      nextMaintenanceDate: '2027-01-10',
      repairCount: 0,
      repairRecords: [],
      statusLogs: []
    },
    {
      id: 'NM-AUX-001',
      assetCategoryType: 'non_medical_special',
      nonMedicalSubCategory: 'cold_chain_aux',
      nonMedicalCertType: 'metrology_calibration',
      nonMedicalCertNo: 'YY0569-2026-BSC03',
      specialTag: '非医设备 · 生物安全二级防护',
      assetNo: 'FY-AUX-2023-016',
      assetOwnership: '医院自有',
      internalNo: 'BSC-01',
      category: '非医设备 · 医用冷链与辅助',
      level1Category: '实验室防护设备',
      level2Category: 'II级A2型生物安全柜',
      name: '检验科微生物室 II级A2型生物安全柜 (1.5米双人)',
      model: 'BSC-1500IIA2-X',
      enableDate: '2023-03-28',
      manufactureDate: '2023-01-19',
      productValidity: '10年',
      sn: 'BK-BSC-23011942',
      manufacturer: '山东博科生物产业有限公司',
      calibration: 'Yes',
      calibrationType: '定期校准(自费)',
      department: '检验科',
      ownerDepartment: '检验科',
      building: '门诊医技楼',
      floor: '2F',
      usageLocation: '检验科细菌培养室',
      manager: '李明强',
      status: '正常运行',
      purchasePrice: 32000,
      lastMaintenanceDate: '2025-11-12',
      nextMaintenanceDate: '2026-11-12',
      repairCount: 0,
      repairRecords: [],
      statusLogs: []
    },
    {
      id: 'NM-AUX-002',
      assetCategoryType: 'non_medical_special',
      nonMedicalSubCategory: 'cold_chain_aux',
      nonMedicalCertType: 'industrial_license',
      nonMedicalCertNo: 'CCC-20220109-8812',
      specialTag: '非医设备 · 关键医疗设备应急备电',
      assetNo: 'FY-UPS-2022-002',
      assetOwnership: '医院自有',
      internalNo: 'UPS-01',
      category: '非医设备 · 医用冷链与辅助',
      level1Category: '医用应急电源保障',
      level2Category: '在线式UPS不间断电源',
      name: '手术室与ICU核心保障 80kVA 三进三出在线式 UPS 电源系统',
      model: 'NXa 80kVA',
      enableDate: '2022-07-01',
      manufactureDate: '2022-04-18',
      productValidity: '10年',
      sn: 'VT-80K-22041809',
      manufacturer: '维谛技术有限公司 (Vertiv)',
      calibration: 'No',
      calibrationType: '免计量',
      department: '麻醉手术科',
      ownerDepartment: '医学工程处',
      building: '外科大楼',
      floor: '5F',
      usageLocation: '外科大楼5F手术部配电间',
      manager: '王建国',
      status: '正常运行',
      purchasePrice: 145000,
      lastMaintenanceDate: '2026-09-01',
      nextMaintenanceDate: '2026-12-01',
      repairCount: 0,
      repairRecords: [],
      statusLogs: []
    },
    {
      id: 'NM-WX-001',
      assetCategoryType: 'non_medical_special',
      nonMedicalSubCategory: 'disinfection_weixiao',
      nonMedicalCertType: 'weixiao',
      nonMedicalCertNo: '鲁卫消证字(2022)第0712号',
      specialTag: '非医设备 · 卫消证字感控设备',
      assetNo: 'FY-WX-2024-005',
      assetOwnership: '医院自有',
      internalNo: 'WX-01',
      category: '非医设备 · 卫消证字感控',
      level1Category: '空气消毒感控设备',
      level2Category: '医用等离子动态空气消毒机',
      name: '急诊抢救室壁挂式医用等离子空气消毒机 (100m³循环)',
      model: 'KDSJ-Y1000',
      enableDate: '2024-03-10',
      manufactureDate: '2024-01-08',
      productValidity: '8年',
      sn: 'LA-KDS-24010815',
      manufacturer: '成都老肯医疗科技股份有限公司',
      calibration: 'No',
      calibrationType: '免计量',
      department: '急诊医学科',
      ownerDepartment: '急诊医学科',
      building: '急诊楼',
      floor: '1F',
      usageLocation: '急诊抢救大厅',
      manager: '陈敏',
      status: '正常运行',
      purchasePrice: 9800,
      lastMaintenanceDate: '2026-08-15',
      nextMaintenanceDate: '2027-02-15',
      repairCount: 0,
      repairRecords: [],
      statusLogs: []
    },
    {
      id: 'NM-WX-002',
      assetCategoryType: 'non_medical_special',
      nonMedicalSubCategory: 'disinfection_weixiao',
      nonMedicalCertType: 'weixiao',
      nonMedicalCertNo: '川卫消证字(2023)第0094号',
      specialTag: '非医设备 · 卫消证字感控设备',
      assetNo: 'FY-WX-2024-012',
      assetOwnership: '医院自有',
      internalNo: 'WX-02',
      category: '非医设备 · 卫消证字感控',
      level1Category: '病床终末消毒设备',
      level2Category: '床单位臭氧/解析消毒机',
      name: 'ICU 重症监护病区移动式床单位臭氧消毒机',
      model: 'LK/CJD-200',
      enableDate: '2024-05-22',
      manufactureDate: '2024-03-14',
      productValidity: '8年',
      sn: 'LA-CJD-24031408',
      manufacturer: '成都老肯医疗科技股份有限公司',
      calibration: 'No',
      calibrationType: '免计量',
      department: '重症医学科(ICU)',
      ownerDepartment: '重症医学科(ICU)',
      building: '综合病房楼',
      floor: '3F',
      usageLocation: 'ICU 污洗消毒间',
      manager: '陈敏',
      status: '正常运行',
      purchasePrice: 14200,
      lastMaintenanceDate: '2026-09-10',
      nextMaintenanceDate: '2026-12-10',
      repairCount: 0,
      repairRecords: [],
      statusLogs: []
    },
    {
      id: 'NM-SPC-001',
      assetCategoryType: 'non_medical_special',
      nonMedicalSubCategory: 'special_non_medical',
      nonMedicalCertType: 'special_equip_reg',
      nonMedicalCertNo: '梯11鲁L02819(25)',
      regulatoryDomains: ['special_equipment'],
      specialTag: '非医设备 · 纯非医特种设备(医用病床梯)',
      assetNo: 'FY-ELV-2021-001',
      assetOwnership: '医院自有',
      internalNo: 'ELV-01',
      category: '非医设备 · 纯非医特种设备',
      level1Category: '医用电梯',
      level2Category: '1600kg 病床医用直梯',
      name: '外科住院大楼 1# 手术急救专用医用病床电梯 (1600kg)',
      model: 'LEHY-MRL 1600kg 1.75m/s',
      enableDate: '2021-09-01',
      manufactureDate: '2021-06-15',
      productValidity: '15年',
      sn: 'SHM-210615-001',
      manufacturer: '上海三菱电梯有限公司',
      calibration: 'No',
      calibrationType: '免计量',
      department: '后勤保障/特种设备组',
      ownerDepartment: '总务后勤科',
      building: '外科大楼',
      floor: '1F-12F',
      usageLocation: '外科大楼西侧急救梯井',
      manager: '王建国',
      status: '正常运行',
      purchasePrice: 420000,
      lastMaintenanceDate: '2026-11-10',
      nextMaintenanceDate: '2026-11-25',
      repairCount: 0,
      repairRecords: [],
      statusLogs: []
    }
  ];
}

// ============================================================================
// 1. 层流洁净室年度第三方检测记录持久化
// ============================================================================

const LAMINAR_INSPECTION_KEY = 'med_laminar_annual_inspections_v1';

const DEFAULT_LAMINAR_INSPECTIONS: LaminarAnnualInspectionRecord[] = [
  {
    id: 'LAM-INSP-01',
    roomId: 'OR-01',
    roomName: '1号百级洁净手术间 (骨科/关节置换)',
    department: '麻醉手术科',
    cleanlinessGrade: '百级(I级)',
    testDate: '2026-01-18',
    nextDueDate: '2027-01-18',
    agencyName: '山东省建筑工程质量检验检测中心 (CMA)',
    reportNo: 'SDJZ-JJ-2026-0118',
    pressureDiffPa: 14.5,
    temperatureRange: '22.4 ℃',
    humidityRange: '48 %',
    airChangeRate: '截面风速 0.28 m/s',
    particleResult: '合格',
    settlingBacteriaResult: '合格',
    conclusion: '合格',
    notes: '符合 GB 50333-2013 I级特别洁净手术室标准'
  },
  {
    id: 'LAM-INSP-02',
    roomId: 'OR-02',
    roomName: '2号千级洁净手术间 (普外/腔镜)',
    department: '麻醉手术科',
    cleanlinessGrade: '千级(II级)',
    testDate: '2026-01-18',
    nextDueDate: '2027-01-18',
    agencyName: '山东省建筑工程质量检验检测中心 (CMA)',
    reportNo: 'SDJZ-JJ-2026-0119',
    pressureDiffPa: 11.2,
    temperatureRange: '23.0 ℃',
    humidityRange: '51 %',
    airChangeRate: '32 次/h',
    particleResult: '合格',
    settlingBacteriaResult: '合格',
    conclusion: '合格'
  },
  {
    id: 'LAM-INSP-03',
    roomId: 'OR-03',
    roomName: '3号千级洁净手术间 (神经外科)',
    department: '麻醉手术科',
    cleanlinessGrade: '千级(II级)',
    testDate: '2025-12-15',
    nextDueDate: '2026-12-15',
    agencyName: '日照市疾控与第三方洁净检测联合站 (CMA)',
    reportNo: 'RZJK-JJ-2025-1215',
    pressureDiffPa: 10.6,
    temperatureRange: '22.8 ℃',
    humidityRange: '50 %',
    airChangeRate: '30 次/h',
    particleResult: '合格',
    settlingBacteriaResult: '合格',
    conclusion: '合格',
    notes: '临近年度复检周期，已预约12月上旬复检'
  },
  {
    id: 'LAM-INSP-04',
    roomId: 'OR-05',
    roomName: '5号万级洁净手术间 (妇产/常规)',
    department: '麻醉手术科',
    cleanlinessGrade: '万级(III级)',
    testDate: '2025-11-10',
    nextDueDate: '2026-11-10',
    agencyName: '日照市疾控与第三方洁净检测联合站 (CMA)',
    reportNo: 'RZJK-JJ-2025-1110',
    pressureDiffPa: 8.8,
    temperatureRange: '23.5 ℃',
    humidityRange: '54 %',
    airChangeRate: '22 次/h',
    particleResult: '合格',
    settlingBacteriaResult: '合格',
    conclusion: '限期整改',
    notes: '已超年度复检日期，建议结合高效滤网更换同步安排第三方复测'
  },
  {
    id: 'LAM-INSP-05',
    roomId: 'CSSD-CLEAN',
    roomName: '消毒供应中心检查包装及灭菌区',
    department: '消毒供应中心',
    cleanlinessGrade: '十万级(IV级)',
    testDate: '2026-04-22',
    nextDueDate: '2027-04-22',
    agencyName: '山东省建筑工程质量检验检测中心 (CMA)',
    reportNo: 'SDJZ-JJ-2026-0422',
    pressureDiffPa: 9.2,
    temperatureRange: '21.8 ℃',
    humidityRange: '49 %',
    airChangeRate: '16 次/h',
    particleResult: '合格',
    settlingBacteriaResult: '合格',
    conclusion: '合格'
  }
];

export function loadLaminarAnnualInspections(): LaminarAnnualInspectionRecord[] {
  try {
    const raw = localStorage.getItem(LAMINAR_INSPECTION_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed) && parsed.length > 0) return parsed;
    }
  } catch {}
  return DEFAULT_LAMINAR_INSPECTIONS;
}

export function saveLaminarAnnualInspections(list: LaminarAnnualInspectionRecord[]): void {
  try {
    localStorage.setItem(LAMINAR_INSPECTION_KEY, JSON.stringify(list));
  } catch {}
}

// ============================================================================
// 2. 特种设备监管档案（设备台账扩展 + 安全附件 + 持证人员 + 定检记录）
// ============================================================================

const SPECIAL_PROFILES_KEY = 'med_special_equipment_profiles_v1';
const SPECIAL_ACCESSORIES_KEY = 'med_special_safety_accessories_v1';
const SPECIAL_OPERATORS_KEY = 'med_special_operators_v1';
const SPECIAL_LOGS_KEY = 'med_special_inspection_logs_v1';

const DEFAULT_SPECIAL_PROFILES: SpecialEquipmentProfile[] = [
  {
    id: 'SP-STER-01',
    isDualTrackMedical: true,
    assetName: '脉动真空压力蒸汽灭菌器 (1# 800L 承压)',
    model: 'XG1.D-0.8B',
    sn: 'XH-20200814-01',
    manufacturer: '山东新华医疗器械股份有限公司',
    department: '消毒供应中心',
    location: '医技楼2F 供应室灭菌区',
    category: 'sterilizer_vessel',
    registrationCode: '21103711212020080011',
    regCertNo: '容17鲁L00846(25)',
    inspectionAgency: '日照市特种设备检验科学研究院',
    lastInspectDate: '2026-03-18',
    nextInspectDate: '2027-03-18',
    inspectConclusion: '合格',
    safetyManager: '王建国',
    status: '在用',
    notes: '快开门式压力容器，需同步校验安全阀与压力表'
  },
  {
    id: 'SP-STER-02',
    isDualTrackMedical: true,
    assetName: '脉动真空压力蒸汽灭菌器 (2# 800L 承压)',
    model: 'XG1.D-0.8B',
    sn: 'XH-20200814-02',
    manufacturer: '山东新华医疗器械股份有限公司',
    department: '消毒供应中心',
    location: '医技楼2F 供应室灭菌区',
    category: 'sterilizer_vessel',
    registrationCode: '21103711212020080012',
    regCertNo: '容17鲁L00847(25)',
    inspectionAgency: '日照市特种设备检验科学研究院',
    lastInspectDate: '2025-12-12',
    nextInspectDate: '2026-12-12',
    inspectConclusion: '合格',
    safetyManager: '王建国',
    status: '在用',
    notes: '即将到期，需提前 15 日向市特检院报检'
  },
  {
    id: 'SP-LOX-01',
    linkedEquipmentId: 'NM-GAS-001',
    isDualTrackMedical: false,
    assetName: '10m³ 低温绝热液氧储罐',
    model: 'CFL-10/0.8',
    sn: 'LY-20210310-088',
    manufacturer: '山东圣阳医用气体工程有限公司',
    department: '后勤保障/医用气体站',
    location: '院区东北角液氧站',
    category: 'pressure_vessel',
    registrationCode: '21303711212021050003',
    regCertNo: '容17鲁L00182(26)',
    inspectionAgency: '日照市特种设备检验科学研究院',
    lastInspectDate: '2026-05-20',
    nextInspectDate: '2027-05-20',
    inspectConclusion: '合格',
    safetyManager: '王建国',
    status: '在用',
    notes: '纯非医特种压力容器，每日巡检真空度与液位压力'
  },
  {
    id: 'SP-PIPE-01',
    isDualTrackMedical: false,
    assetName: '全院医用中心供氧主干压力管道 (GC2级)',
    model: 'DN32/DN25 脱脂紫铜管 1280m',
    sn: 'GC2-WL-2021-01',
    manufacturer: '山东圣阳医用气体工程有限公司',
    department: '后勤保障/医用气体站',
    location: '液氧站至门诊/外科/综合病房楼管井',
    category: 'pressure_pipeline',
    registrationCode: '81203711212021060009',
    regCertNo: '管17鲁L00042(25)',
    inspectionAgency: '日照市特种设备检验科学研究院',
    lastInspectDate: '2026-06-10',
    nextInspectDate: '2027-06-10',
    inspectConclusion: '合格',
    safetyManager: '王建国',
    status: '在用'
  },
  {
    id: 'SP-ELV-01',
    linkedEquipmentId: 'NM-SPC-001',
    isDualTrackMedical: false,
    assetName: '外科住院大楼 1# 手术急救专用医用病床电梯',
    model: 'LEHY-MRL 1600kg',
    sn: 'SHM-210615-001',
    manufacturer: '上海三菱电梯有限公司',
    department: '后勤保障/特种设备组',
    location: '外科大楼西侧急救梯井',
    category: 'elevator',
    registrationCode: '31103711212021090018',
    regCertNo: '梯11鲁L02819(25)',
    inspectionAgency: '日照市特种设备检验科学研究院',
    lastInspectDate: '2025-11-18',
    nextInspectDate: '2026-11-18',
    inspectConclusion: '监督运行',
    safetyManager: '王建国',
    status: '在用',
    notes: '年检已超期，需立即联系市特检院完成年度检验并粘贴合格标志'
  }
];

const DEFAULT_SAFETY_ACCESSORIES: SafetyAccessoryItem[] = [
  {
    id: 'ACC-001',
    parentProfileId: 'SP-STER-01',
    parentDeviceName: '脉动真空压力蒸汽灭菌器 (1# 800L)',
    department: '消毒供应中心',
    accessoryType: 'safety_valve',
    codeNo: 'AQF-548-01',
    specModel: 'A28H-16C DN20',
    setPressureOrRange: '整定压力 0.25 MPa',
    calibrationAgency: '日照市特种设备检验科学研究院',
    lastCalDate: '2026-03-15',
    nextCalDate: '2027-03-15',
    certNo: 'RZ-AQF-2026-0548',
    status: '有效'
  },
  {
    id: 'ACC-002',
    parentProfileId: 'SP-STER-01',
    parentDeviceName: '脉动真空压力蒸汽灭菌器 (1# 800L)',
    department: '消毒供应中心',
    accessoryType: 'pressure_gauge',
    codeNo: 'YLB-548-02',
    specModel: 'Y-100 精度1.6级',
    setPressureOrRange: '-0.1 ~ 0.5 MPa',
    calibrationAgency: '日照市计量科学研究院',
    lastCalDate: '2026-06-10',
    nextCalDate: '2026-12-10',
    certNo: 'RZ-JL-2026-0912',
    status: '临期预警',
    notes: '压力表法定检定周期 6 个月，即将到期'
  },
  {
    id: 'ACC-003',
    parentProfileId: 'SP-STER-02',
    parentDeviceName: '脉动真空压力蒸汽灭菌器 (2# 800L)',
    department: '消毒供应中心',
    accessoryType: 'safety_valve',
    codeNo: 'AQF-549-01',
    specModel: 'A28H-16C DN20',
    setPressureOrRange: '整定压力 0.25 MPa',
    calibrationAgency: '日照市特种设备检验科学研究院',
    lastCalDate: '2025-11-10',
    nextCalDate: '2026-11-10',
    certNo: 'RZ-AQF-2025-1102',
    status: '超期停用',
    notes: '已超校验期，需送检更换备用校验阀'
  },
  {
    id: 'ACC-004',
    parentProfileId: 'SP-LOX-01',
    parentDeviceName: '10m³ 低温绝热液氧储罐',
    department: '后勤保障/医用气体站',
    accessoryType: 'safety_valve',
    codeNo: 'AQF-LOX-A1/A2',
    specModel: 'DA22F-16P 双联切换阀',
    setPressureOrRange: '整定压力 0.84 MPa',
    calibrationAgency: '日照市特种设备检验科学研究院',
    lastCalDate: '2026-05-18',
    nextCalDate: '2027-05-18',
    certNo: 'RZ-AQF-2026-0711',
    status: '有效'
  },
  {
    id: 'ACC-005',
    parentProfileId: 'SP-LOX-01',
    parentDeviceName: '10m³ 低温绝热液氧储罐',
    department: '后勤保障/医用气体站',
    accessoryType: 'pressure_gauge',
    codeNo: 'YLB-LOX-01',
    specModel: 'YO-100 禁油氧气压力表',
    setPressureOrRange: '0 ~ 1.6 MPa',
    calibrationAgency: '日照市计量科学研究院',
    lastCalDate: '2026-07-02',
    nextCalDate: '2027-01-02',
    certNo: 'RZ-JL-2026-1024',
    status: '有效'
  }
];

const DEFAULT_SPECIAL_OPERATORS: SpecialEquipmentOperator[] = [
  {
    id: 'OP-001',
    name: '王建国',
    employeeNo: 'WL-YG-012',
    department: '医学工程处 / 特种设备安全组',
    certType: '特种设备安全管理 (A)',
    certNo: '371121198405120018',
    issuingAuthority: '日照市行政审批服务局',
    issueDate: '2023-06-20',
    nextReviewDate: '2027-06-20',
    phone: '13963318802',
    status: '持证上岗'
  },
  {
    id: 'OP-002',
    name: '刘海燕',
    employeeNo: 'WL-GY-004',
    department: '消毒供应中心',
    certType: '快开门式压力容器操作 (R1)',
    certNo: '371121198810042241',
    issuingAuthority: '日照市市场监督管理局',
    issueDate: '2022-12-18',
    nextReviewDate: '2026-12-18',
    phone: '13863327719',
    status: '待复审'
  },
  {
    id: 'OP-003',
    name: '孙明涛',
    employeeNo: 'WL-GY-009',
    department: '消毒供应中心',
    certType: '快开门式压力容器操作 (R1)',
    certNo: '371121199103271135',
    issuingAuthority: '日照市市场监督管理局',
    issueDate: '2024-04-12',
    nextReviewDate: '2028-04-12',
    phone: '15063350129',
    status: '持证上岗'
  },
  {
    id: 'OP-004',
    name: '赵永强',
    employeeNo: 'WL-HQ-021',
    department: '后勤保障/医用气体站',
    certType: '快开门式压力容器操作 (R1) + 气瓶充装',
    certNo: '371121198207190813',
    issuingAuthority: '日照市市场监督管理局',
    issueDate: '2023-09-05',
    nextReviewDate: '2027-09-05',
    phone: '13792045561',
    status: '持证上岗'
  }
];

const DEFAULT_SPECIAL_LOGS: SpecialInspectionRectificationLog[] = [
  {
    id: 'SPLOG-001',
    profileId: 'SP-STER-01',
    deviceName: '脉动真空压力蒸汽灭菌器 (1# 800L 承压)',
    department: '消毒供应中心',
    inspectDate: '2026-03-18',
    agencyName: '日照市特种设备检验科学研究院',
    reportNo: 'RZ-TJJY-2026-0846',
    findingType: '定期全面检验',
    conclusion: '合格',
    summary: '快开门安全联锁装置动作可靠，夹套与内室壁厚测厚达标，安全阀及压力表均在校验有效期内。',
    operatorName: '王建国'
  },
  {
    id: 'SPLOG-002',
    profileId: 'SP-LOX-01',
    deviceName: '10m³ 低温绝热液氧储罐',
    department: '后勤保障/医用气体站',
    inspectDate: '2026-05-20',
    agencyName: '日照市特种设备检验科学研究院',
    reportNo: 'RZ-TJJY-2026-1129',
    findingType: '年度检查',
    conclusion: '已整改复检合格',
    summary: '初检发现静电接地电阻偏高，已更换接地极并复测至 2.4Ω，复检结论合格。',
    operatorName: '赵永强'
  }
];

export function loadSpecialProfiles(): SpecialEquipmentProfile[] {
  try {
    const raw = localStorage.getItem(SPECIAL_PROFILES_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed) && parsed.length > 0) return parsed;
    }
  } catch {}
  return DEFAULT_SPECIAL_PROFILES;
}
export function saveSpecialProfiles(list: SpecialEquipmentProfile[]): void {
  try {
    localStorage.setItem(SPECIAL_PROFILES_KEY, JSON.stringify(list));
  } catch {}
}

export function loadSafetyAccessories(): SafetyAccessoryItem[] {
  try {
    const raw = localStorage.getItem(SPECIAL_ACCESSORIES_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed) && parsed.length > 0) return parsed;
    }
  } catch {}
  return DEFAULT_SAFETY_ACCESSORIES;
}
export function saveSafetyAccessories(list: SafetyAccessoryItem[]): void {
  try {
    localStorage.setItem(SPECIAL_ACCESSORIES_KEY, JSON.stringify(list));
  } catch {}
}

export function loadSpecialOperators(): SpecialEquipmentOperator[] {
  try {
    const raw = localStorage.getItem(SPECIAL_OPERATORS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed) && parsed.length > 0) return parsed;
    }
  } catch {}
  return DEFAULT_SPECIAL_OPERATORS;
}
export function saveSpecialOperators(list: SpecialEquipmentOperator[]): void {
  try {
    localStorage.setItem(SPECIAL_OPERATORS_KEY, JSON.stringify(list));
  } catch {}
}

export function loadSpecialLogs(): SpecialInspectionRectificationLog[] {
  try {
    const raw = localStorage.getItem(SPECIAL_LOGS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed) && parsed.length > 0) return parsed;
    }
  } catch {}
  return DEFAULT_SPECIAL_LOGS;
}
export function saveSpecialLogs(list: SpecialInspectionRectificationLog[]): void {
  try {
    localStorage.setItem(SPECIAL_LOGS_KEY, JSON.stringify(list));
  } catch {}
}

// ============================================================================
// 3. 射线装置与辐射场所档案（装置台账 + 机房场所 + 核心双证 + 人员剂量）
// ============================================================================

const RAD_DEVICES_KEY = 'med_radiation_devices_v1';
const RAD_ROOMS_KEY = 'med_radiation_rooms_v1';
const RAD_LICENSES_KEY = 'med_radiation_licenses_v1';
const RAD_DOSES_KEY = 'med_radiation_staff_doses_v1';

const DEFAULT_RAD_ROOMS: RadiationRoomRecord[] = [
  {
    id: 'RAD-RM-01',
    roomCode: 'FS-CT-01',
    roomName: '影像科 1# 64排螺旋CT机房',
    buildingFloor: '门诊医技楼 1F 放射西区',
    department: '医学影像科',
    roomType: 'CT 诊断机房',
    leadEquivalentWall: '3.0 mmPb',
    leadEquivalentDoor: '3.0 mmPb',
    leadEquivalentWindow: '3.0 mmPb 铅玻璃',
    eiaApprovalNo: '日环审(五)〔2021〕18号',
    lastShieldingTestDate: '2026-04-12',
    nextShieldingTestDate: '2027-04-12',
    shieldingAgency: '山东省职业卫生与放射防护检测中心',
    shieldingConclusion: '合格',
    interlockCheckedDate: '2026-11-15',
    interlockStatus: '正常',
    notes: '门机联锁、电离辐射警告标志、工作指示灯及个人防护铅衣配置齐备'
  },
  {
    id: 'RAD-RM-02',
    roomCode: 'FS-DR-01',
    roomName: '影像科 1# 数字化DR摄影机房',
    buildingFloor: '门诊医技楼 1F 放射东区',
    department: '医学影像科',
    roomType: 'DR 摄影机房',
    leadEquivalentWall: '2.0 mmPb',
    leadEquivalentDoor: '2.0 mmPb',
    leadEquivalentWindow: '2.0 mmPb 铅玻璃',
    eiaApprovalNo: '日环审(五)〔2020〕09号',
    lastShieldingTestDate: '2025-12-10',
    nextShieldingTestDate: '2026-12-10',
    shieldingAgency: '日照市放射卫生技术服务机构',
    shieldingConclusion: '合格',
    interlockCheckedDate: '2026-11-15',
    interlockStatus: '正常',
    notes: '年度场所防护复测临近，已列入12月检测批次'
  },
  {
    id: 'RAD-RM-03',
    roomCode: 'FS-DSA-01',
    roomName: '介入导管室 (DSA II类射线装置场所)',
    buildingFloor: '外科大楼 4F 介入中心',
    department: '介入导管室',
    roomType: 'DSA 血管造影机房',
    leadEquivalentWall: '3.0 mmPb',
    leadEquivalentDoor: '3.0 mmPb',
    leadEquivalentWindow: '3.0 mmPb 铅玻璃',
    eiaApprovalNo: '日环辐审〔2022〕05号',
    lastShieldingTestDate: '2026-05-08',
    nextShieldingTestDate: '2027-05-08',
    shieldingAgency: '山东省职业卫生与放射防护检测中心',
    shieldingConclusion: '合格',
    interlockCheckedDate: '2026-11-20',
    interlockStatus: '正常',
    notes: '属 II 类射线装置重点监控场所，配置床侧铅帘与悬吊铅屏风'
  },
  {
    id: 'RAD-RM-04',
    roomCode: 'KQ-CBCT-01',
    roomName: '口腔科 CBCT 及牙片机专用防护室',
    buildingFloor: '门诊楼 3F 口腔诊疗区',
    department: '口腔科',
    roomType: '口腔 CBCT 机房',
    leadEquivalentWall: '2.0 mmPb',
    leadEquivalentDoor: '2.0 mmPb',
    leadEquivalentWindow: '2.0 mmPb 铅玻璃',
    eiaApprovalNo: '日环审(五)〔2023〕27号',
    lastShieldingTestDate: '2025-11-05',
    nextShieldingTestDate: '2026-11-05',
    shieldingAgency: '日照市放射卫生技术服务机构',
    shieldingConclusion: '超期',
    interlockCheckedDate: '2026-11-10',
    interlockStatus: '正常',
    notes: '场所屏蔽年度检测已超期，需尽快完成复检备案'
  },
  {
    id: 'RAD-RM-05',
    roomCode: 'OR-CARM-01',
    roomName: '手术部 1# 骨科铅防护手术间 (C型臂专用)',
    buildingFloor: '外科大楼 5F 洁净手术部',
    department: '麻醉手术科',
    roomType: '铅防护复合手术间',
    leadEquivalentWall: '2.5 mmPb',
    leadEquivalentDoor: '2.5 mmPb 电动气密铅门',
    leadEquivalentWindow: '2.5 mmPb',
    eiaApprovalNo: '日环审(五)〔2021〕41号',
    lastShieldingTestDate: '2026-03-22',
    nextShieldingTestDate: '2027-03-22',
    shieldingAgency: '山东省职业卫生与放射防护检测中心',
    shieldingConclusion: '合格',
    interlockCheckedDate: '2026-11-18',
    interlockStatus: '正常'
  }
];

const DEFAULT_RAD_LICENSES: RadiationLicenseRecord[] = [
  {
    id: 'LIC-RAD-01',
    licenseType: 'radiation_safety',
    licenseName: '《辐射安全许可证》',
    licenseNo: '鲁环辐证[L0128]',
    issuingAuthority: '日照市生态环境局 (省生态环境厅监制)',
    scopeSummary: '使用 II 类射线装置（医用血管造影X射线机 DSA 1台）；使用 III 类射线装置（医用CT、DR、C型臂、口腔CBCT、牙片机、骨密度仪等共 14 台）',
    issueDate: '2022-06-15',
    expiryDate: '2027-06-14',
    lastAnnualCheckDate: '2026-01-20',
    nextAnnualCheckDate: '2027-01-20',
    status: '有效',
    notes: '全国核技术利用辐射安全申报系统年度评估报告已按期上传'
  },
  {
    id: 'LIC-RAD-02',
    licenseType: 'radiology_diagnosis',
    licenseName: '《放射诊疗许可证》',
    licenseNo: '鲁卫放证字(2021)第371121001号',
    issuingAuthority: '五莲县卫生健康局 / 日照市卫生健康委员会',
    scopeSummary: '许可开展项目：X射线影像诊断、介入放射学（DSA心脏与外周介入）',
    issueDate: '2021-12-20',
    expiryDate: '2026-12-20',
    lastAnnualCheckDate: '2025-12-18',
    nextAnnualCheckDate: '2026-12-18',
    status: '临期延续',
    notes: '即将满校验/延续周期，请汇总本年度稳定性检测与职业健康体检档案办理延续'
  }
];

const DEFAULT_RAD_STAFF_DOSES: RadiationStaffDoseRecord[] = [
  {
    id: 'DOSE-01',
    staffName: '周志远',
    employeeNo: 'WL-YX-001',
    department: '医学影像科',
    roleTitle: '副主任技师 / 放射防护负责人',
    radiologyCertNo: '371121-FS-20190012',
    lastHealthExamDate: '2025-04-15',
    nextHealthExamDate: '2027-04-15',
    latestQuarter: '2026年Q3',
    quarterDoseMsV: 0.18,
    annualCumulativeDoseMsV: 0.54,
    annualLimitMsV: 20,
    status: '正常'
  },
  {
    id: 'DOSE-02',
    staffName: '韩明辉',
    employeeNo: 'WL-JR-005',
    department: '介入导管室',
    roleTitle: '介入主治医师',
    radiologyCertNo: '371121-FS-20200038',
    lastHealthExamDate: '2024-12-12',
    nextHealthExamDate: '2026-12-12',
    latestQuarter: '2026年Q3',
    quarterDoseMsV: 1.65,
    annualCumulativeDoseMsV: 5.25,
    annualLimitMsV: 20,
    status: '关注(超调查水平)'
  },
  {
    id: 'DOSE-03',
    staffName: '徐丽娜',
    employeeNo: 'WL-YX-014',
    department: '医学影像科',
    roleTitle: '主管技师 (CT/DR岗)',
    radiologyCertNo: '371121-FS-20210067',
    lastHealthExamDate: '2025-08-20',
    nextHealthExamDate: '2027-08-20',
    latestQuarter: '2026年Q3',
    quarterDoseMsV: 0.14,
    annualCumulativeDoseMsV: 0.42,
    annualLimitMsV: 20,
    status: '正常'
  },
  {
    id: 'DOSE-04',
    staffName: '宋文博',
    employeeNo: 'WL-KQ-008',
    department: '口腔科',
    roleTitle: '口腔主治医师 (CBCT兼管)',
    radiologyCertNo: '371121-FS-20220019',
    lastHealthExamDate: '2024-12-08',
    nextHealthExamDate: '2026-12-08',
    latestQuarter: '2026年Q3',
    quarterDoseMsV: 0.08,
    annualCumulativeDoseMsV: 0.24,
    annualLimitMsV: 20,
    status: '体检临期'
  }
];

export function loadRadiationDevices(): RadiationDeviceProfile[] {
  try {
    const raw = localStorage.getItem(RAD_DEVICES_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) return parsed;
    }
  } catch {}
  return [];
}
export function saveRadiationDevices(list: RadiationDeviceProfile[]): void {
  try {
    localStorage.setItem(RAD_DEVICES_KEY, JSON.stringify(list));
  } catch {}
}

export function loadRadiationRooms(): RadiationRoomRecord[] {
  try {
    const raw = localStorage.getItem(RAD_ROOMS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed) && parsed.length > 0) return parsed;
    }
  } catch {}
  return DEFAULT_RAD_ROOMS;
}
export function saveRadiationRooms(list: RadiationRoomRecord[]): void {
  try {
    localStorage.setItem(RAD_ROOMS_KEY, JSON.stringify(list));
  } catch {}
}

export function loadRadiationLicenses(): RadiationLicenseRecord[] {
  try {
    const raw = localStorage.getItem(RAD_LICENSES_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed) && parsed.length > 0) return parsed;
    }
  } catch {}
  return DEFAULT_RAD_LICENSES;
}
export function saveRadiationLicenses(list: RadiationLicenseRecord[]): void {
  try {
    localStorage.setItem(RAD_LICENSES_KEY, JSON.stringify(list));
  } catch {}
}

export function loadRadiationStaffDoses(): RadiationStaffDoseRecord[] {
  try {
    const raw = localStorage.getItem(RAD_DOSES_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed) && parsed.length > 0) return parsed;
    }
  } catch {}
  return DEFAULT_RAD_STAFF_DOSES;
}
export function saveRadiationStaffDoses(list: RadiationStaffDoseRecord[]): void {
  try {
    localStorage.setItem(RAD_DOSES_KEY, JSON.stringify(list));
  } catch {}
}

/**
 * 将医疗器械主台账中的双属性射线装置自动联动同步为 RadiationDeviceProfile 列表，
 * 与本地存储的自定义扩展参数按 linkedEquipmentId 无缝合并。
 */
export function mergeLinkedRadiationDevices(
  equipmentList: MedicalEquipment[],
  savedProfiles: RadiationDeviceProfile[],
  rooms: RadiationRoomRecord[]
): RadiationDeviceProfile[] {
  const savedByLinkedId = new Map<string, RadiationDeviceProfile>();
  const standalone: RadiationDeviceProfile[] = [];

  for (const p of savedProfiles) {
    if (p.linkedEquipmentId) {
      savedByLinkedId.set(p.linkedEquipmentId, p);
    } else {
      standalone.push(p);
    }
  }

  const linkedList: RadiationDeviceProfile[] = [];
  const candidates = equipmentList.filter(eq => !isNonMedicalSpecialEquipment(eq) && isRadiationDeviceCandidate(eq));

  for (const eq of candidates) {
    const existing = savedByLinkedId.get(eq.id);
    if (existing) {
      linkedList.push({
        ...existing,
        deviceName: eq.name,
        model: eq.model || existing.model,
        sn: eq.sn || existing.sn,
        manufacturer: eq.manufacturer || existing.manufacturer,
        department: eq.department || existing.department,
        isDualTrackMedical: true
      });
      continue;
    }

    const upper = `${eq.name || ''} ${eq.model || ''}`.toUpperCase();
    const isClassII = /DSA|血管造影|介入|直线加速器/.test(upper);
    const isCT = /\bCT\b|体层/.test(upper) && !/CBCT/.test(upper);
    const isDental = /CBCT|牙片|口腔/.test(upper);
    const isCArm = /C型臂|C臂/.test(upper);

    const matchedRoom =
      rooms.find(r => (isClassII && r.roomType.includes('DSA')) || (isCT && r.roomType.includes('CT')) || (isDental && r.roomType.includes('CBCT')) || (isCArm && r.roomType.includes('手术'))) ||
      rooms.find(r => r.roomType.includes('DR')) ||
      rooms[0];

    const lastTest = eq.lastCalibrationDate || eq.lastMaintenanceDate || '2026-03-15';
    const nextTest = eq.nextCalibrationDate || addMonthsToDate(lastTest, 12) || '2027-03-15';
    const due = getDueStatus(nextTest);

    linkedList.push({
      id: `RAD-LINK-${eq.id}`,
      linkedEquipmentId: eq.id,
      isDualTrackMedical: true,
      deviceName: eq.name,
      model: eq.model || '-',
      sn: eq.sn || '-',
      manufacturer: eq.manufacturer || '-',
      department: eq.department || '医学影像科',
      roomId: matchedRoom?.id,
      roomName: eq.usageLocation || matchedRoom?.roomName || '放射诊疗机房',
      deviceClass: isClassII ? 'II类射线装置' : 'III类射线装置',
      maxVoltageKv: isCT ? 140 : isClassII ? 125 : isDental ? 90 : 125,
      maxCurrentMa: isCT ? 660 : isClassII ? 1000 : isDental ? 15 : 500,
      ecoFilingStatus: '已纳入辐射安全许可',
      stabilityTestStandard: isCT ? 'WS 519-2019 (CT质控规范)' : isClassII ? 'WS 76-2020 (DSA/透视)' : isDental ? 'WS 818-2023 (口腔X射线)' : 'WS 76-2020 (DR摄影规范)',
      stabilityAgency: '山东省职业卫生与放射防护检测中心',
      lastStabilityTestDate: lastTest,
      nextStabilityTestDate: nextTest,
      stabilityConclusion: due.level === 'overdue' ? '超期停用' : '合格',
      status: eq.status === '故障待修' ? '停机校准' : eq.status === '停用/报废' ? '封存待报废' : '在用'
    });
  }

  return [...linkedList, ...standalone];
}

/**
 * 将医疗器械主台账中的双属性特种设备（灭菌器、高压氧舱等）自动联动同步为 SpecialEquipmentProfile 列表，
 * 与本地存储的特种设备档案（含电梯、液氧储罐、压力管道等纯非医特种设备）无缝合并。
 */
export function mergeLinkedSpecialEquipment(
  equipmentList: MedicalEquipment[],
  savedProfiles: SpecialEquipmentProfile[]
): SpecialEquipmentProfile[] {
  const savedByLinkedId = new Map<string, SpecialEquipmentProfile>();
  const savedBySn = new Set<string>();
  const result: SpecialEquipmentProfile[] = [];

  for (const p of savedProfiles) {
    if (p.linkedEquipmentId) {
      savedByLinkedId.set(p.linkedEquipmentId, p);
    }
    if (p.sn) savedBySn.add(p.sn.trim().toUpperCase());
  }

  const matchedLinkedIds = new Set<string>();

  // 1. 先处理主设备库中具备特种设备属性的记录（含双属性医械如灭菌器/高压氧舱 & 已入主库的纯非医特种如电梯/液氧罐）
  const candidates = equipmentList.filter(eq => isSpecialEquipmentCandidate(eq));
  for (const eq of candidates) {
    const existing = savedByLinkedId.get(eq.id);
    const isMedical = !isNonMedicalSpecialEquipment(eq);
    if (existing) {
      matchedLinkedIds.add(eq.id);
      result.push({
        ...existing,
        isDualTrackMedical: isMedical,
        assetName: eq.name,
        model: eq.model || existing.model,
        sn: eq.sn || existing.sn,
        manufacturer: eq.manufacturer || existing.manufacturer,
        department: eq.department || existing.department
      });
      continue;
    }

    if (eq.sn && savedBySn.has(eq.sn.trim().toUpperCase())) {
      continue;
    }

    const cat = inferSpecialCategory(eq);
    const lastInsp = eq.lastCalibrationDate || eq.lastMaintenanceDate || '2026-03-10';
    const nextInsp = eq.nextCalibrationDate || addMonthsToDate(lastInsp, 12) || '2027-03-10';
    result.push({
      id: `SP-LINK-${eq.id}`,
      linkedEquipmentId: eq.id,
      isDualTrackMedical: isMedical,
      assetName: eq.name,
      model: eq.model || '-',
      sn: eq.sn || '-',
      manufacturer: eq.manufacturer || '-',
      department: eq.department || '消毒供应中心',
      location: eq.usageLocation || eq.location || `${eq.building || ''} ${eq.floor || ''}`.trim() || '-',
      category: cat,
      registrationCode: `2110371121${eq.id.replace(/\D/g, '').padStart(10, '0').slice(-10)}`,
      regCertNo: eq.nonMedicalCertNo || `容17鲁L${eq.id.replace(/\D/g, '').padStart(5, '0').slice(-5)}(26)`,
      inspectionAgency: '日照市特种设备检验科学研究院',
      lastInspectDate: lastInsp,
      nextInspectDate: nextInsp,
      inspectConclusion: getDueStatus(nextInsp).level === 'overdue' ? '限期整改' : '合格',
      safetyManager: eq.manager || '王建国',
      status: eq.status === '故障待修' ? '维修整改中' : eq.status === '停用/报废' ? '停用待检' : '在用'
    });
  }

  // 2. 补充独立登记或预设的特种设备档案
  for (const p of savedProfiles) {
    if (p.linkedEquipmentId && matchedLinkedIds.has(p.linkedEquipmentId)) continue;
    result.push(p);
  }

  return result;
}
