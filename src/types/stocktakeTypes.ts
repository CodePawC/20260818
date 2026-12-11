/**
 * 年度固定资产清查盘点批次（Stocktake Campaign）类型定义
 * 闭环：创建盘点批次 -> 逐台扫码/在位核验 -> 产出相符/移位/盘亏/盘盈差异清单 -> 核销纠偏反写台账 -> 导出年度清查报告
 */

export type StocktakeItemStatus = 'unverified' | 'matched' | 'relocated' | 'missing';

export type StocktakeCampaignStatus = 'in_progress' | 'reconciling' | 'completed';

export interface StocktakeItemRecord {
  equipmentId: string;
  assetNo: string;
  sn: string;
  name: string;
  model: string;
  bookDepartment: string;
  bookLocation: string;
  bookValue: number;
  status: StocktakeItemStatus;
  actualDepartment?: string;
  actualLocation?: string;
  verifyMethod?: 'qr_scan' | 'manual_check';
  verifiedBy?: string;
  verifiedAt?: string;
  discrepancyNote?: string;
  resolved?: boolean;
  resolutionAction?: 'update_ledger_location' | 'write_off_pending' | 'confirmed_no_change';
  resolvedBy?: string;
  resolvedAt?: string;
  resolutionNote?: string;
}

export interface StocktakeSurplusRecord {
  id: string;
  name: string;
  model: string;
  sn?: string;
  foundDepartment: string;
  foundLocation: string;
  estimatedValue: number;
  foundBy: string;
  foundAt: string;
  remark?: string;
  resolved?: boolean;
  resolutionNote?: string;
}

export interface StocktakeCampaign {
  id: string;
  title: string;
  fiscalYear: number;
  scopeType: 'hospital' | 'department';
  targetDepartment?: string;
  status: StocktakeCampaignStatus;
  createdBy: string;
  createdAt: string;
  deadlineDate: string;
  completedAt?: string;
  completedBy?: string;
  items: StocktakeItemRecord[];
  surplusItems: StocktakeSurplusRecord[];
}

export interface StocktakeCampaignSummary {
  totalBookCount: number;
  totalBookValue: number;
  verifiedCount: number;
  unverifiedCount: number;
  matchedCount: number;
  relocatedCount: number;
  missingCount: number;
  surplusCount: number;
  resolvedDiscrepancyCount: number;
  unresolvedDiscrepancyCount: number;
  completionRatePct: number;
}
