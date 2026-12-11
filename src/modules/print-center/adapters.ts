import type { MedicalEquipment, TerminalAssetRecord, TerminalDeviceType } from '../../types';
import type { PrintDomainConfig, PrintableAssetDomain } from './types';

export const TERMINAL_TYPE_LABELS: Record<TerminalDeviceType, string> = {
  desktop_pc: '台式计算机',
  handheld_pda: '手持终端 / PDA',
  workstation: '临床工作站',
  server: '院内服务器',
  mobile_cart: '笔记本 / 查房车',
  kiosk_other: '自助 / 打印终端'
};

/**
 * 资产域标牌打印与草料生码配置注册表
 * 新增任意资产域时只需在此注册一份声明式配置，即可复用整套标牌打印、模板编辑与草料生码能力。
 */
export const PRINT_DOMAIN_REGISTRY: Record<PrintableAssetDomain, PrintDomainConfig> = {
  medical: {
    id: 'medical',
    label: '医疗器械',
    shortLabel: '医械',
    caoliaoTemplateId: '131886095',
    mintEndpoint: '/api/caoliao/v2/create-codes',
    mintPayloadKey: 'equipmentIds',
    description: '医疗器械标准活码与 60×40 / 50×30 医院标识标牌'
  },
  non_medical: {
    id: 'non_medical',
    label: '非医设备',
    shortLabel: '非医',
    caoliaoTemplateId: '131886095',
    mintEndpoint: '/api/caoliao/v2/create-codes',
    mintPayloadKey: 'equipmentIds',
    description: '非医与特种保障资产标识标牌（支持医用气水、冷链、层流等）'
  },
  terminal: {
    id: 'terminal',
    label: '电脑及PDA终端',
    shortLabel: '终端',
    caoliaoTemplateId: '362574628',
    mintEndpoint: '/api/terminals/mint-caoliao',
    mintPayloadKey: 'terminalIds',
    description: '院内台式机、临床工作站与手持 PDA 活码及贴码标牌'
  }
};

export const PRINT_DOMAIN_LIST: PrintDomainConfig[] = [
  PRINT_DOMAIN_REGISTRY.medical,
  PRINT_DOMAIN_REGISTRY.non_medical,
  PRINT_DOMAIN_REGISTRY.terminal
];

export function getPrintDomainConfig(domain: PrintableAssetDomain = 'medical'): PrintDomainConfig {
  return PRINT_DOMAIN_REGISTRY[domain] || PRINT_DOMAIN_REGISTRY.medical;
}

export function hasRealCaoliaoCode(item: { codeId?: string; caoliaoUrl?: string }): boolean {
  const numericId = /^\d{5,20}$/.test(String(item.codeId || '').trim());
  const hasUrl = Boolean(item.caoliaoUrl && /^https?:\/\//i.test(item.caoliaoUrl));
  return numericId || hasUrl;
}

/**
 * 统一适配器：将电脑及 PDA 终端记录转换为标准标牌打印对象（保留 IP、主机名、硬件配置等专属字段）
 */
export function adaptTerminalToPrintableEquipment(t: TerminalAssetRecord): MedicalEquipment {
  const typeLabel = TERMINAL_TYPE_LABELS[t.terminalType] || t.terminalType || '信息终端';
  const mapped: MedicalEquipment & Record<string, unknown> = {
    id: t.id,
    name: t.name,
    model: t.model || '-',
    sn: t.sn || '-',
    assetNo: t.serialFlowNo || t.id,
    internalNo: t.serialFlowNo || undefined,
    category: '电脑及终端',
    categoryNo: '99',
    department: t.department || '未分配科室',
    manager: t.custodian || '信息科/医工科',
    status:
      t.status === '故障待修'
        ? '故障待修'
        : t.status === '停用/待报废'
          ? '停用/报废'
          : '正常运行',
    purchaseDate: t.enableDate || '',
    enableDate: t.enableDate || '',
    purchasePrice: 0,
    manufacturer: t.manufacturer || typeLabel,
    supplier: '',
    warrantyUntil: '',
    lastMaintenanceDate: '',
    nextMaintenanceDate: '',
    location: t.location || t.department || '-',
    usageLocation: t.location || undefined,
    repairCount: 0,
    repairRecords: [],
    statusLogs: [],
    codeId: t.codeId,
    caoliaoUrl: t.caoliaoUrl,
    caoliaoCodeName: t.caoliaoCodeName || t.name,
    caoliaoTemplateName: t.caoliaoTemplateName || '电脑及终端',
    caoliaoStatus: t.caoliaoStatus || '正常',
    assetCategoryType: 'non_medical_special',
    terminalTypeLabel: typeLabel,
    serialFlowNo: t.serialFlowNo || '-',
    ipAddress: t.ipAddress || '-',
    hostname: t.hostname || '-',
    cpuSpec: t.cpuSpec || '-',
    hostLevel: t.hostLevel || '-',
    displayInterface: t.displayInterface || '-',
    osVersion: t.osVersion || '-',
    notes: t.notes || ''
  };
  return mapped;
}

/**
 * 模板设计与打印机调试用的默认示例资产（当打印队列为空时展示，方便直接编辑并保存永久模板）
 */
export function createSamplePrintableEquipment(domain: PrintableAssetDomain): MedicalEquipment {
  if (domain === 'terminal') {
    return adaptTerminalToPrintableEquipment({
      id: 'SAMPLE-TERM-001',
      name: '临床医生工作站（示例）',
      terminalType: 'desktop_pc',
      manufacturer: '联想',
      model: '启天 M455',
      sn: 'PC20260001',
      serialFlowNo: 'ZD-001',
      department: '重症医学科(ICU)',
      location: 'ICU 医生办公室 1 号工位',
      custodian: '信息科',
      status: '在用正常',
      enableDate: new Date().toISOString().slice(0, 10),
      ipAddress: '10.12.18.21',
      hostname: 'ICU-DOC-01',
      cpuSpec: 'Intel i5-12400 / 16G / 512G SSD',
      hostLevel: 'A',
      displayInterface: 'HDMI-DP',
      osVersion: 'Windows 11 专业版',
      caoliaoTemplateName: '电脑及终端',
      caoliaoStatus: '正常'
    });
  }

  if (domain === 'non_medical') {
    return {
      id: 'SAMPLE-NM-001',
      name: '医用低温冷藏箱（示例）',
      model: 'DW-40L262',
      sn: 'NM20260001',
      assetNo: 'FY-2026-001',
      internalNo: '01',
      category: '非医设备',
      categoryNo: '99',
      department: '检验科',
      manager: '张工',
      status: '正常运行',
      purchaseDate: new Date().toISOString().slice(0, 10),
      enableDate: new Date().toISOString().slice(0, 10),
      purchasePrice: 12800,
      manufacturer: '海尔生物医疗',
      supplier: '示例供应商',
      warrantyUntil: '',
      lastMaintenanceDate: '',
      nextMaintenanceDate: '',
      location: '门诊楼3F 检验科冷库',
      repairCount: 0,
      repairRecords: [],
      statusLogs: [],
      assetCategoryType: 'non_medical_special'
    };
  }

  return {
    id: 'SAMPLE-MED-001',
    name: '多参数病人监护仪（示例）',
    model: 'ePM 12M',
    sn: 'MR20260001',
    assetNo: 'WL-07-0001',
    internalNo: '01',
    category: '医用诊察和监护器械',
    categoryNo: '07',
    department: '重症医学科(ICU)',
    manager: '崔伟',
    status: '正常运行',
    purchaseDate: new Date().toISOString().slice(0, 10),
    enableDate: new Date().toISOString().slice(0, 10),
    purchasePrice: 28500,
    manufacturer: '深圳迈瑞生物医疗电子股份有限公司',
    supplier: '示例供应商',
    warrantyUntil: '',
    lastMaintenanceDate: '',
    nextMaintenanceDate: '',
    location: '1号楼 综合楼 ICU 1床',
    repairCount: 0,
    repairRecords: [],
    statusLogs: []
  };
}
