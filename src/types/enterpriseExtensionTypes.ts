/**
 * 医院医疗设备管理系统 — 成熟三甲标杆扩展模块类型定义
 * 涵盖：
 * 0. 科室年度预算收集与汇总批复 (DepartmentBudgetProposal)
 * 1. 维保服务合同台账与自动判保 (MaintenanceServiceContract)
 * 2. 固定资产正式变动单 (AssetChangeOrder)
 * 3. 预防性维护标准化作业模板与执行闭环 (PmChecklistTemplate / PmExecutionOrder)
 * 4. 甲/乙类大型医用设备配置许可证 (LargeDeviceAllocationPermit)
 * 5. 业务级全操作审计日志 (BusinessAuditLogEntry)
 * 6. 单机效益实绩月度录入与真实成本直连 (RoiMonthlyRevenueRecord / LiveRoiLedgerRow)
 */

// ==================== 0. 科室年度预算收集 ====================
export type DeptBudgetProposalStatus =
  | 'draft'
  | 'submitted'
  | 'dept_approved'
  | 'finance_approved'
  | 'rejected';

export type DeptBudgetCategory =
  | 'equipment_purchase'
  | 'maintenance_repair'
  | 'metrology_calibration';

export interface DepartmentBudgetProposal {
  id: string;
  fiscalYear: number;
  department: string;
  applicantName: string;
  category: DeptBudgetCategory;
  itemName: string;
  specHint?: string;
  quantity: number;
  unitPrice: number;
  totalAmount: number;
  priority: 'critical' | 'high' | 'normal';
  justification: string;
  expectedAnnualVolume?: number;
  status: DeptBudgetProposalStatus;
  approvedAmount?: number;
  reviewComment?: string;
  reviewedBy?: string;
  reviewedAt?: string;
  linkedBudgetPoolId?: string;
  linkedBudgetPoolName?: string;
  createdAt: string;
  updatedAt: string;
}

export interface DepartmentBudgetRollupRow {
  department: string;
  fiscalYear: number;
  proposalCount: number;
  submittedAmount: number;
  approvedAmount: number;
  pendingCount: number;
  approvedCount: number;
  rejectedCount: number;
  approvalRatePct: number;
}

// ==================== 1. 维保服务合同台账 ====================
export type MaintenanceCoverageType =
  | 'full_warranty'   // 全保（含人工+全部常规备件）
  | 'tube_included'   // 顶级全保（含球管/探测器/探头等核心大件）
  | 'tech_support'    // 技术保（含人工+定期PM，备件折扣另购）
  | 'labor_only';     // 人工保（仅含现场人工与巡检）

export type MaintenanceContractStatus = 'active' | 'expiring_soon' | 'expired' | 'terminated';

export interface MaintenanceServiceContract {
  id: string;
  contractNo: string;
  title: string;
  vendorName: string;
  vendorContact: string;
  vendorPhone: string;
  coverageType: MaintenanceCoverageType;
  startDate: string;          // YYYY-MM-DD
  endDate: string;            // YYYY-MM-DD
  annualFee: number;          // 年维保费 (元)
  promisedUptimePct: number;  // 承诺开机率 (如 95)
  actualUptimePct: number;    // 实际监测开机率 (如 97.4)
  responseSlaHours: number;   // 响应时限 (小时)
  pmTimesPerYear: number;     // 合同约定年PM保养次数
  coveredEquipmentIds: string[];
  coveredEquipmentNames: string[];
  status: MaintenanceContractStatus;
  notes?: string;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

// ==================== 2. 固定资产正式变动单 ====================
export type AssetChangeType =
  | 'department_transfer' // 院内跨科室永久调拨
  | 'value_upgrade'       // 升级改造增资（原值变动）
  | 'seal_unseal'         // 闲置封存停提折旧 / 重新启封
  | 'ownership_change';   // 捐赠/科研/投放转医院自有

export type AssetChangeOrderStatus = 'pending_approval' | 'approved' | 'rejected';

export interface AssetChangeOrder {
  id: string;
  orderNo: string;
  changeType: AssetChangeType;
  equipmentId: string;
  equipmentName: string;
  assetNo: string;
  currentDepartment: string;
  currentLocation: string;
  currentValue: number;
  currentStatus: string;
  currentOwnership: string;
  targetDepartment?: string;
  targetLocation?: string;
  valueDelta?: number;         // 增资/减资额（元，可正可负）
  targetValue?: number;
  sealAction?: 'seal' | 'unseal';
  targetOwnership?: string;
  reason: string;
  attachmentRef?: string;
  status: AssetChangeOrderStatus;
  applicantName: string;
  appliedAt: string;
  approverName?: string;
  approvedAt?: string;
  reviewNote?: string;
  financeSynced?: boolean;
}

// ==================== 3. 预防性维护标准化作业模板与执行闭环 ====================
export interface PmChecklistItemTemplate {
  id: string;
  section: string;         // 如：外观结构 / 气路电池 / 电气安全 / 性能定标
  label: string;
  standardSpec: string;    // 合格标准
  requiresValue?: boolean;
  unit?: string;
}

export interface PmChecklistTemplate {
  id: string;
  categoryKey: string;
  categoryName: string;
  matchKeywords: string[];
  defaultCycleDays: number;
  standardRef: string;     // 如 GB 9706.1 / WS/T 657
  items: PmChecklistItemTemplate[];
}

export interface PmChecklistItemResult {
  itemId: string;
  section: string;
  label: string;
  standardSpec: string;
  result: 'pass' | 'fail' | 'na';
  measuredValue?: string;
  note?: string;
}

export interface PmExecutionOrder {
  id: string;
  orderNo: string;
  equipmentId: string;
  equipmentName: string;
  assetNo: string;
  sn: string;
  department: string;
  templateId: string;
  templateName: string;
  dueDate: string;
  status: 'pending' | 'completed';
  checklistResults: PmChecklistItemResult[];
  electricalGroundOhm?: string;
  leakageCurrentMa?: string;
  conclusion?: 'pass' | 'pass_with_watch' | 'fail_to_repair';
  summaryNotes?: string;
  engineerName?: string;
  completedAt?: string;
  nextDueDate?: string;
  createdAt: string;
}

// ==================== 4. 甲/乙类大型医用设备配置许可证 ====================
export type AllocationPermitLevel = 'class_a' | 'class_b';

export interface LargeDeviceAllocationPermit {
  id: string;
  permitLevel: AllocationPermitLevel;
  permitNo: string;
  deviceCategory: string;      // 如 64排及以上X线计算机断层扫描仪(CT) / 1.5T及以上MR / DSA / 直线加速器
  approvalAuthority: string;   // 如 国家卫生健康委员会 / 山东省卫生健康委员会
  equipmentId?: string;
  equipmentName: string;
  model?: string;
  department: string;
  issueDate: string;
  validUntil: string;
  installDeadline?: string;
  status: 'valid' | 'expiring_soon' | 'expired' | 'pending_install';
  notes?: string;
  updatedBy: string;
  updatedAt: string;
}

// ==================== 5. 业务级全操作审计日志 ====================
export type BusinessAuditModule =
  | 'budget_collection'
  | 'maintenance_contract'
  | 'asset_change'
  | 'pm_execution'
  | 'large_device_permit'
  | 'fixed_asset_inbound'
  | 'stocktake'
  | 'work_order_parts'
  | 'roi_revenue'
  | 'equipment_ledger'
  | 'radiation_safety';

export interface BusinessAuditLogEntry {
  id: string;
  timestamp: string;
  module: BusinessAuditModule;
  moduleLabel: string;
  action: string;
  entityType: string;
  entityId: string;
  entityName: string;
  operatorId: string;
  operatorName: string;
  operatorRole: string;
  summary: string;
  beforeSnapshot?: Record<string, unknown>;
  afterSnapshot?: Record<string, unknown>;
}

// ==================== 6. 单机效益实绩月度录入与真实成本直连 ====================
export interface RoiMonthlyRevenueRecord {
  id: string;
  equipmentId: string;
  month: string;             // YYYY-MM
  examCount: number;         // 本月检查/治疗人次
  grossRevenue: number;      // 本月毛收入 (元)
  consumableCost: number;    // 本月专机耗材成本 (元)
  operatingHours: number;    // 本月有效开机时长 (小时)
  remark?: string;
  updatedBy: string;
  updatedAt: string;
}

export interface LiveRoiLedgerRow {
  equipmentId: string;
  assetNo: string;
  equipmentName: string;
  model: string;
  department: string;
  enableDate: string;
  purchasePrice: number;
  depreciationYears: number;
  month: string;
  examCount: number;
  grossRevenue: number;
  consumableCost: number;
  monthlyDepreciation: number;    // 真实月度折旧
  monthlyRepairAndParts: number;  // 真实工单维修+备件实耗
  monthlyMaintContractShare: number; // 关联维保合同月摊销
  totalMonthlyCost: number;
  monthlyNetProfit: number;
  annualizedRoiPct: number;
  paybackYears: number | null;
  operatingHours: number;
  hasManualRevenueEntry: boolean;
  permitNo?: string;
}

// ==================== 7. 科室设备使用情况与利用率全景 ====================
export type UtilizationDataSource = 'telemetry_logged' | 'roi_monthly' | 'status_estimated';

export type UtilizationLoadTier =
  | 'overload'       // ≥ 80% 高负荷满载
  | 'optimal'        // 50% ~ 79.9% 高效运行
  | 'moderate'       // 25% ~ 49.9% 中低负荷
  | 'underutilized'  // < 25% 低效闲置
  | 'offline';       // 故障停机 / 封存停用

export interface DepartmentUtilizationDeviceItem {
  equipmentId: string;
  assetNo: string;
  name: string;
  model: string;
  department: string;
  location: string;
  status: string;
  purchasePrice: number;
  isSealed: boolean;
  isLentOut: boolean;
  lentToDepartment?: string;
  utilizationRatePct: number;
  dataSource: UtilizationDataSource;
  loggedRunHours: number;
  activeDays: number;
  examCount: number;
  actualRevenue: number;
  downtimeMinutes: number;
  preUsePassRate: number | null;
  lastUsedDate: string | null;
  openRepairCount: number;
  loadTier: UtilizationLoadTier;
}

export interface DepartmentUtilizationRow {
  department: string;
  totalActiveCount: number;
  scrappedCount: number;
  normalCount: number;
  faultCount: number;
  maintenanceCount: number;
  sealedCount: number;
  lentOutCount: number;
  totalAssetValue: number;
  intactRatePct: number;
  utilizationRatePct: number;
  telemetryCoveredCount: number;
  telemetryCoveragePct: number;
  telemetryAvgUtilizationPct: number | null;
  totalRunHours: number;
  totalExamCount: number;
  totalRevenue: number;
  totalDowntimeMinutes: number;
  openWorkOrderCount: number;
  loadTier: Exclude<UtilizationLoadTier, 'offline'>;
  overloadDeviceCount: number;
  underutilizedDeviceCount: number;
  devices: DepartmentUtilizationDeviceItem[];
}

export interface DepartmentUtilizationPayload {
  month: string;
  scope: 'month' | 'all';
  benchmarkHoursPerDay: number;
  benchmarkHoursPerMonth: number;
  summary: {
    departmentCount: number;
    totalActiveDevices: number;
    normalDevices: number;
    faultDevices: number;
    maintenanceDevices: number;
    sealedDevices: number;
    lentOutDevices: number;
    hospitalIntactRatePct: number;
    hospitalUtilizationRatePct: number;
    telemetryCoveredDevices: number;
    telemetryCoveragePct: number;
    totalRunHours: number;
    totalExamCount: number;
    totalRevenue: number;
    totalAssetValue: number;
    overloadDeptCount: number;
    optimalDeptCount: number;
    underutilizedDeptCount: number;
  };
  departments: DepartmentUtilizationRow[];
}

