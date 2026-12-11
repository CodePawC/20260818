import type { ActiveTab, TerminalDeviceType } from '../../types';

/**
 * 统一资产入库模块支持的资产域类型
 * 未来扩展后勤家具、应急物资、耗材库等新域时，只需在此扩展联合类型并注册一份配置。
 */
export type EquipmentIntakeDomain = 'medical' | 'non_medical' | 'terminal';

export interface AssetIntakeDomainConfig {
  id: EquipmentIntakeDomain;
  label: string;
  shortLabel: string;
  entityLabel: string;
  ledgerTab: ActiveTab;
  ledgerLabel: string;
  batchPrefix: 'RK' | 'FY' | 'ZD';
  intakeEndpoint: string;
  caoliaoTemplateId: string;
  caoliaoMintEndpoint: string;
  caoliaoMintPayloadKey: 'equipmentIds' | 'terminalIds';
  pasteMode: 'equipment' | 'terminal';
  capabilities: {
    supportsNmpaClassification: boolean;
    supportsNonMedicalCert: boolean;
    supportsNetworkFields: boolean;
    supportsVisualReference: boolean;
    supportsContractMatch: boolean;
  };
}

export const ASSET_INTAKE_DOMAINS: Record<EquipmentIntakeDomain, AssetIntakeDomainConfig> = {
  medical: {
    id: 'medical',
    label: '医疗器械',
    shortLabel: '医械',
    entityLabel: '医疗设备',
    ledgerTab: 'ledger',
    ledgerLabel: '医疗器械台账',
    batchPrefix: 'RK',
    intakeEndpoint: '/api/equipment/batch-intake',
    caoliaoTemplateId: '131886095',
    caoliaoMintEndpoint: '/api/caoliao/v2/create-codes',
    caoliaoMintPayloadKey: 'equipmentIds',
    pasteMode: 'equipment',
    capabilities: {
      supportsNmpaClassification: true,
      supportsNonMedicalCert: false,
      supportsNetworkFields: false,
      supportsVisualReference: true,
      supportsContractMatch: true
    }
  },
  non_medical: {
    id: 'non_medical',
    label: '非医设备',
    shortLabel: '非医',
    entityLabel: '非医设备',
    ledgerTab: 'non_medical_ledger',
    ledgerLabel: '非医设备台账',
    batchPrefix: 'FY',
    intakeEndpoint: '/api/equipment/batch-intake',
    caoliaoTemplateId: '131886095',
    caoliaoMintEndpoint: '/api/caoliao/v2/create-codes',
    caoliaoMintPayloadKey: 'equipmentIds',
    pasteMode: 'equipment',
    capabilities: {
      supportsNmpaClassification: false,
      supportsNonMedicalCert: true,
      supportsNetworkFields: false,
      supportsVisualReference: true,
      supportsContractMatch: true
    }
  },
  terminal: {
    id: 'terminal',
    label: '电脑及PDA终端',
    shortLabel: '终端',
    entityLabel: '电脑/PDA终端',
    ledgerTab: 'terminal_management',
    ledgerLabel: '电脑及 PDA 终端台账',
    batchPrefix: 'ZD',
    intakeEndpoint: '/api/terminals/batch-intake',
    caoliaoTemplateId: '362574628',
    caoliaoMintEndpoint: '/api/terminals/mint-caoliao',
    caoliaoMintPayloadKey: 'terminalIds',
    pasteMode: 'terminal',
    capabilities: {
      supportsNmpaClassification: false,
      supportsNonMedicalCert: false,
      supportsNetworkFields: true,
      supportsVisualReference: false,
      supportsContractMatch: false
    }
  }
};

export const ASSET_INTAKE_DOMAIN_LIST: AssetIntakeDomainConfig[] = [
  ASSET_INTAKE_DOMAINS.medical,
  ASSET_INTAKE_DOMAINS.non_medical,
  ASSET_INTAKE_DOMAINS.terminal
];

export function getIntakeDomainConfig(
  domain: EquipmentIntakeDomain = 'medical'
): AssetIntakeDomainConfig {
  return ASSET_INTAKE_DOMAINS[domain] || ASSET_INTAKE_DOMAINS.medical;
}

export function inferTerminalTypeFromText(name?: string, model?: string): TerminalDeviceType {
  const s = `${name || ''} ${model || ''}`.toLowerCase();
  if (/pda|手持|移动护理|掌上|扫码终端|优博讯|东大集成|urovo|seuic|zebra/.test(s)) {
    return 'handheld_pda';
  }
  if (/服务器|server|机架|存储节点/.test(s)) return 'server';
  if (/工作站|workstation|阅片|pacs|影像主机/.test(s)) return 'workstation';
  if (/笔记本|查房车|平板|ipad|laptop|thinkpad/.test(s)) return 'mobile_cart';
  if (/自助|打印机|叫号|一体机|排队|壁挂/.test(s)) return 'kiosk_other';
  return 'desktop_pc';
}

export function inferTerminalBrandFromText(name?: string, model?: string): string {
  const s = `${name || ''} ${model || ''}`.toLowerCase();
  if (/联想|lenovo|启天|扬天|think/.test(s)) return '联想 Lenovo';
  if (/戴尔|dell|optiplex/.test(s)) return '戴尔 Dell';
  if (/惠普|hp|prodesk|elitedesk/.test(s)) return '惠普 HP';
  if (/华为|huawei|擎云/.test(s)) return '华为 Huawei';
  if (/优博讯|urovo/.test(s)) return '优博讯 Urovo';
  if (/东大集成|seuic|autoID/i.test(s)) return '东大集成 SEUIC';
  if (/斑马|zebra/.test(s)) return '斑马 Zebra';
  if (/浪潮|inspur/.test(s)) return '浪潮 Inspur';
  if (/清华同方|同方/.test(s)) return '清华同方';
  if (/方正/.test(s)) return '方正';
  return '';
}
