export type FinanceAssetBookStatus = 'in_use' | 'pending_scrap' | 'disposed' | 'idle';

export type FinanceCardAuditResolution =
  | 'unreviewed'
  | 'pending_writeoff'
  | 'transferred_pending'
  | 'resolved_manual';

export type AssetMappingRelationType =
  | 'one_to_one'
  | 'one_to_many_bundle'
  | 'many_to_one_upgrade';

export type AssetComponentRole =
  | 'primary_host'
  | 'independent_component'
  | 'accessory'
  | 'upgrade_module';

export type NonFixedAssetReason =
  | 'low_value_non_fixed'
  | 'vendor_placed_loan'
  | 'donated_research'
  | 'under_construction'
  | 'suspected_missing_card'
  | 'other_exempt';

export interface FinanceFixedAssetCard {
  id: string;
  cardNo: string;
  assetName: string;
  model?: string;
  brand?: string;
  manufacturer?: string;
  sn?: string;
  gbCategoryCode?: string;
  gbCategoryName?: string;
  originalValue: number;
  accumulatedDepreciation: number;
  netBookValue: number;
  depreciationYears?: number;
  depreciationStatus?: string;
  accountingDate?: string;
  department: string;
  location?: string;
  voucherNo?: string;
  fundingSource?: string;
  bookStatus: FinanceAssetBookStatus;
  auditResolution?: FinanceCardAuditResolution;
  auditNote?: string;
  importBatchId?: string;
  sourceType: 'excel_import' | 'manual' | 'erp_inbound' | 'seed_demo';
  createdBy?: string;
  createdAt: string;
  updatedAt: string;
}

export interface AssetEquipmentMappingLink {
  id: string;
  cardId: string;
  equipmentId: string;
  relationType: AssetMappingRelationType;
  componentRole: AssetComponentRole;
  allocatedAmount: number;
  allocationRatio: number;
  matchSource: 'auto_confirmed' | 'manual';
  confidenceScore?: number;
  matchReasons?: string[];
  remark?: string;
  confirmedBy: string;
  confirmedAt: string;
}

export interface NonFixedAssetClassification {
  equipmentId: string;
  reason: NonFixedAssetReason;
  note?: string;
  updatedBy: string;
  updatedAt: string;
}

export interface FinanceImportBatch {
  id: string;
  fileName: string;
  importMode: 'merge_by_card_no' | 'replace_all';
  totalRows: number;
  insertedCount: number;
  updatedCount: number;
  skippedCount: number;
  operatorName: string;
  importedAt: string;
}

export interface ComponentRepairRollupItem {
  equipmentId: string;
  equipmentName: string;
  model?: string;
  sn?: string;
  registrationNo?: string;
  componentRole: AssetComponentRole;
  allocatedAmount: number;
  allocationRatio: number;
  repairCount: number;
  repairCostTotal: number;
  downtimeHoursTotal: number;
  lastRepairDate?: string;
  recentRepairs: Array<{
    id: string;
    date: string;
    description: string;
    cost: number;
    status: string;
    source: 'work_order' | 'history';
  }>;
}

export interface EnrichedFinanceCard extends FinanceFixedAssetCard {
  links: Array<
    AssetEquipmentMappingLink & {
      equipmentName: string;
      equipmentModel?: string;
      equipmentSn?: string;
      equipmentRegistrationNo?: string;
      equipmentDepartment?: string;
      equipmentStatus?: string;
      equipmentPurchasePrice: number;
    }
  >;
  reconciliationStatus: 'matched_balanced' | 'matched_unbalanced' | 'book_without_asset';
  effectiveRelationType: AssetMappingRelationType | 'unmatched';
  allocatedTotal: number;
  allocationDiff: number;
  allocationBalanced: boolean;
  totalRepairCount: number;
  totalRepairCost: number;
  totalDowntimeHours: number;
  repairToValueRatio: number;
  componentRepairBreakdown: ComponentRepairRollupItem[];
}

export interface MatchSuggestionCardBrief {
  id: string;
  cardNo: string;
  assetName: string;
  model?: string;
  sn?: string;
  department: string;
  originalValue: number;
  accountingDate?: string;
}

export interface MatchSuggestionEquipmentBrief {
  id: string;
  name: string;
  model?: string;
  sn?: string;
  registrationNo?: string;
  department: string;
  purchasePrice: number;
  purchaseDate?: string;
  suggestedRole: AssetComponentRole;
  suggestedAmount: number;
  suggestedRatio: number;
}

export interface FinanceMatchSuggestion {
  id: string;
  suggestionType: AssetMappingRelationType;
  tier: 'high' | 'medium' | 'bundle';
  confidence: number;
  cards: MatchSuggestionCardBrief[];
  equipments: MatchSuggestionEquipmentBrief[];
  reasons: string[];
  amountDiff: number;
}

export interface UnmatchedEquipmentRow {
  id: string;
  name: string;
  model?: string;
  sn?: string;
  assetNo?: string;
  registrationNo?: string;
  manufacturer?: string;
  department: string;
  location?: string;
  purchasePrice: number;
  purchaseDate?: string;
  status: string;
  assetOwnership?: string;
  classification?: NonFixedAssetClassification;
}

export interface FinanceReconciliationKpi {
  totalCardCount: number;
  totalOriginalValue: number;
  totalNetBookValue: number;
  matchedCardCount: number;
  matchedOriginalValue: number;
  cardMatchRate: number;
  valueMatchRate: number;
  oneToOneCount: number;
  oneToManyBundleCount: number;
  manyToOneUpgradeCount: number;
  unbalancedBundleCount: number;
  bookWithoutAssetCount: number;
  bookWithoutAssetValue: number;
  assetWithoutBookTotalCount: number;
  assetWithoutBookUnclassifiedCount: number;
  assetWithoutBookExemptCount: number;
  pendingSuggestionCount: number;
  highConfidenceSuggestionCount: number;
}

export interface FinanceFixedAssetOverviewPayload {
  kpi: FinanceReconciliationKpi;
  cards: EnrichedFinanceCard[];
  links: AssetEquipmentMappingLink[];
  suggestions: FinanceMatchSuggestion[];
  unmatchedEquipments: UnmatchedEquipmentRow[];
  importBatches: FinanceImportBatch[];
  ignoredSuggestionIds: string[];
  updatedAt: string;
}

export interface EquipmentFinanceIndexEntry {
  equipmentId: string;
  reconciliationStatus: 'matched' | 'exempt_non_fixed' | 'unmatched_asset_without_book';
  primaryCardNo?: string;
  totalAllocatedValue: number;
  totalCardOriginalValue: number;
  totalCardNetValue: number;
  cards: Array<{
    linkId: string;
    cardId: string;
    cardNo: string;
    assetName: string;
    voucherNo?: string;
    accountingDate?: string;
    originalValue: number;
    netBookValue: number;
    depreciationStatus?: string;
    relationType: AssetMappingRelationType;
    componentRole: AssetComponentRole;
    allocatedAmount: number;
    allocationRatio: number;
    allocationBalanced: boolean;
    totalBundleRepairCost: number;
    totalBundleRepairCount: number;
    siblingEquipments: Array<{
      equipmentId: string;
      name: string;
      model?: string;
      registrationNo?: string;
      componentRole: AssetComponentRole;
      allocatedAmount: number;
      allocationRatio: number;
    }>;
  }>;
  classification?: NonFixedAssetClassification;
}

export const BOOK_STATUS_LABELS: Record<FinanceAssetBookStatus, string> = {
  in_use: '在用',
  pending_scrap: '待报废',
  disposed: '已处置核销',
  idle: '闲置待调'
};

export const AUDIT_RESOLUTION_LABELS: Record<FinanceCardAuditResolution, string> = {
  unreviewed: '待核查',
  pending_writeoff: '拟提请报废销账',
  transferred_pending: '待科室移交核对',
  resolved_manual: '已人工核实说明'
};

export const RELATION_TYPE_LABELS: Record<AssetMappingRelationType, string> = {
  one_to_one: '1对1 标准单机',
  one_to_many_bundle: '1对多 成套拆分',
  many_to_one_upgrade: '多对1 原值追加'
};

export const COMPONENT_ROLE_LABELS: Record<AssetComponentRole, string> = {
  primary_host: '主资产',
  independent_component: '核心配件(独立证)',
  accessory: '附属组件',
  upgrade_module: '升级增购件'
};

export const NON_FIXED_REASON_LABELS: Record<NonFixedAssetReason, string> = {
  low_value_non_fixed: '低值非固资(未达门槛)',
  vendor_placed_loan: '试剂投放/厂商借用',
  donated_research: '接受捐赠/科研专项',
  under_construction: '在建未转固',
  suspected_missing_card: '疑似漏建卡·待补录',
  other_exempt: '其他合规非固资'
};
