export type AssetAccountingDecision =
  | 'fixed_asset'            // 纳入固定资产核算（需财务建卡转固）
  | 'low_value_durable'      // 低值耐用品台账（不入固定资产）
  | 'consumable_expense'     // 费用化/低值易耗品（直接计入科室成本）
  | 'external_memo_asset'    // 投放/租赁/试用备查台账（非自有产权，禁转固）
  | 'original_value_upgrade'; // 既有固定资产原值调增（升级改造/加装模块）

export type AssetValuationBasis =
  | 'medical_specialized'    // 医疗专用设备（≥1,500元）
  | 'general_equipment'      // 通用设备/IT终端（≥1,000元）
  | 'bulk_durable'           // 大批同类耐用物资
  | 'upgrade_module';        // 已有设备功能升级/扩建改造

export type AssetFundingSource =
  | '财政拨款'
  | '医院自筹'
  | '科教专项'
  | '接受捐赠'
  | '调拨划转';

export type FixedAssetInboundStatus =
  | 'pending_commissioning'  // 已建账待五方验收转固
  | 'ready_for_erp'          // 五方转固完成 · 待财务/国资系统入账
  | 'pushed'                 // 已推送至外部财务/国资系统待回写
  | 'accounted'              // 财务已正式入账建卡（已回写卡片号与凭证号）
  | 'rejected'               // 财务退回补正
  | 'not_applicable';        // 判定不入固定资产（低值/投放/费用化分流）

export interface CapitalizationEvaluationInput {
  equipmentName: string;
  category?: string;
  unitPrice: number;
  quantity?: number;
  expectedLifespanYears?: number;
  assetOwnership?: string;
  valuationBasis?: AssetValuationBasis;
  isBulkPurchase?: boolean;
  isUpgradeToExisting?: boolean;
}

export interface CapitalizationEvaluationResult {
  decision: AssetAccountingDecision;
  decisionLabel: string;
  shouldCreateFixedAssetCard: boolean;
  thresholdYuan: number;
  matchedRules: string[];
  accountingHint: string;
  gbCategoryCode: string;
  gbCategoryName: string;
  defaultDepreciationYears: number;
  depreciationMethod: '年限平均法(直线折旧)' | '一次性摊销' | '不计提折旧';
  residualRate: number; // 0-100 (%)
}

export interface FixedAssetInboundInvoiceLine {
  invoiceId?: string;
  invoiceNumber: string;
  invoiceDate?: string;
  totalAmount: number;
  taxAmount?: number;
}

export interface FixedAssetInboundVoucher {
  id: string;                 // e.g. "FA-IN-2026-0001"
  voucherNo: string;          // 固定资产入库单号
  equipmentId: string;
  equipmentName: string;
  model: string;
  sn: string;
  assetNo: string;            // 院内临时/正式资产号
  registrationNo?: string;
  manufacturer: string;
  supplier: string;
  department: string;
  usageLocation: string;
  assetOwnership: string;
  valuationBasis: AssetValuationBasis;
  decision: AssetAccountingDecision;
  decisionLabel: string;
  shouldCreateFixedAssetCard: boolean;
  matchedRules: string[];
  isManualOverride?: boolean;
  overrideReason?: string;
  gbCategoryCode: string;     // GB/T 14885 固定资产国标分类编码
  gbCategoryName: string;
  fundingSource: AssetFundingSource;
  quantity: number;
  unitPrice: number;
  totalAmount: number;
  taxRate?: number;
  taxAmount?: number;
  netAmount?: number;
  depreciationMethod: '年限平均法(直线折旧)' | '一次性摊销' | '不计提折旧';
  depreciationYears: number;
  residualRate: number;
  purchaseDate: string;
  enableDate?: string;
  warrantyUntil?: string;
  acceptanceNo?: string;
  acceptanceDate?: string;
  commissioningStatus?: string;
  contractId?: string;
  contractNo?: string;
  invoices: FixedAssetInboundInvoiceLine[];
  invoiceTotalAmount: number;
  inboundStatus: FixedAssetInboundStatus;
  erpSystemName?: string;
  financeAssetCardNo?: string;  // 财务/国资系统回写的正式资产卡片号
  accountingVoucherNo?: string; // 财务入账会计凭证号
  accountedAt?: string;
  erpRejectionReason?: string;
  pushAttempts: number;
  lastPushAt?: string;
  lastPushStatus?: 'success' | 'failed';
  lastPushMessage?: string;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

export interface FixedAssetErpIntegrationConfig {
  enabled: boolean;
  erpSystemName: string;       // 如：医院财务ERP/国有资产管理系统(用友/望海/久其)
  webhookUrl: string;          // 外部推送接收地址（严格限公网HTTPS，禁止内网回环）
  autoPushOnCommissioned: boolean;
  hospitalOrgCode: string;     // 医疗机构组织机构/统一社会信用代码
  hospitalOrgName: string;
  updatedAt: string;
  updatedBy: string;
}

export interface FixedAssetPushLog {
  id: string;
  voucherId: string;
  voucherNo: string;
  equipmentName: string;
  targetUrl: string;
  triggerType: 'manual' | 'auto_commissioned' | 'erp_callback';
  status: 'success' | 'failed';
  httpStatus?: number;
  message: string;
  operatorName: string;
  createdAt: string;
}
