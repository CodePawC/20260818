import type { MedicalEquipment, TerminalAssetRecord } from '../../types';

/**
 * 统一打印模块支持的资产域类型（可扩展：未来可继续注册耗材、后勤家具、计量器具等）
 */
export type PrintableAssetDomain = 'medical' | 'non_medical' | 'terminal';

export interface PrintDomainConfig {
  id: PrintableAssetDomain;
  label: string;
  shortLabel: string;
  caoliaoTemplateId: string;
  mintEndpoint: string;
  mintPayloadKey: 'equipmentIds' | 'terminalIds';
  description: string;
}

export interface OpenPrintModalOptions {
  domain?: PrintableAssetDomain;
  title?: string;
  onUpdated?: (updatedItems: MedicalEquipment[]) => void;
}

export interface PrintCenterContextValue {
  /** 打开通用标牌打印弹窗（传入任意已适配的资产列表） */
  openEquipmentPrint: (
    items: MedicalEquipment[],
    options?: OpenPrintModalOptions
  ) => void;
  /** 打开电脑及 PDA 终端标牌打印弹窗（自动完成终端字段映射与草料终端生码接口绑定） */
  openTerminalPrint: (
    terminals: TerminalAssetRecord[],
    onUpdated?: (updatedEquipmentItems: MedicalEquipment[]) => void
  ) => void;
  /** 跳转到独立全页面「标牌打印中心」（可指定默认资产域） */
  openPrintCenterPage: (domain?: PrintableAssetDomain) => void;
  /** 关闭当前打开的全局打印弹窗 */
  closePrintModal: () => void;
}
