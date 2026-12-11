import type { EquipmentAcceptanceDossier } from '../types';

export type BudgetCategory =
  | 'equipment_purchase'    // 设备购置与更新预算（资本性）
  | 'maintenance_repair'    // 维保与大修预算（费用性）
  | 'metrology_calibration'; // 计量检定与质控预算（费用性）

export type BudgetPoolStatus = 'draft' | 'approved' | 'frozen';

export interface AnnualBudgetPool {
  id: string;                 // e.g. "BUD-2026-001"
  fiscalYear: number;         // e.g. 2026
  department: string;         // 归口科室或 "全院统筹"
  category: BudgetCategory;
  name: string;               // 预算项目名称
  allocatedAmount: number;    // 核定年度预算总额 (元)
  manualCommittedOffset?: number; // 历史结转已占用 (元)
  status: BudgetPoolStatus;
  ownerName: string;          // 预算责任人
  approvedBy?: string;
  approvedAt?: string;
  notes?: string;
  createdAt: string;
  updatedAt: string;
}

export interface EnrichedBudgetPool extends AnnualBudgetPool {
  reservedAmount: number;     // 审批立项中冻结金额 (元)
  committedAmount: number;    // 已签合同占用金额 (元)
  executedAmount: number;     // 已开票付款核销金额 (元)
  remainingAmount: number;    // 剩余可用额度 (元)
  executionRate: number;      // (冻结+合同+核销去重后占额) / 核定额度 %
  linkedApprovalCount: number;
  linkedDemandCount: number;
}

export type ReplacementDemandSource =
  | 'scrap_deregistered'      // 报废销账设备回流
  | 'overdue_service'         // 超期服役老旧设备
  | 'high_repair_ratio'       // 维保超原值40%/50%高耗设备
  | 'high_load_expansion';    // 临床高负荷/高频借调扩容

export type ReplacementDemandStatus =
  | 'pending_budget'          // 待纳入年度预算
  | 'included_in_budget'      // 已纳入年度预算池（待发起申购）
  | 'applied'                 // 已发起采购论证申请
  | 'deferred';               // 暂缓/调剂解决

export interface BudgetReplacementDemand {
  id: string;                 // e.g. "DEM-2026-001"
  targetFiscalYear: number;   // 拟纳入预算年度 e.g. 2026 / 2027
  source: ReplacementDemandSource;
  sourceEquipmentId?: string;
  sourceEquipmentName: string;
  sourceAssetNo?: string;
  sourceScrapOrderId?: string;
  department: string;
  targetEquipmentName: string; // 拟更新/增配目标设备
  targetCount: number;
  estimatedBudget: number;    // 预估更新采购预算 (元)
  salvageOffsetAmount?: number; // 原设备残值抵扣参考 (元)
  priority: 'critical' | 'high' | 'normal';
  reason: string;
  status: ReplacementDemandStatus;
  linkedBudgetPoolId?: string;
  linkedBudgetPoolName?: string;
  linkedApprovalId?: string;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

export type CommissioningGateStatus =
  | 'pending_acceptance'      // 到货待开箱验收
  | 'unboxing_passed'         // 开箱与三证已核验
  | 'tech_tested'             // 安装调试与电气/性能检测通过
  | 'trained_ready'           // 临床培训考核已达标
  | 'commissioned'            // 五方会签通过 · 正式转固启用
  | 'rectification_required'; // 验收不合格 · 限期整改/暂缓付款

export interface EquipmentCommissioningGate {
  status: CommissioningGateStatus;
  contractId?: string;
  contractNo?: string;
  unboxingChecked: boolean;
  unboxingCheckedAt?: string;
  unboxingCheckedBy?: string;
  techTestPassed: boolean;
  techTestPassedAt?: string;
  techTestPassedBy?: string;
  trainingPassed: boolean;
  trainingPassedAt?: string;
  trainingSessionId?: string;
  commissionedAt?: string;
  commissionedBy?: string;
  rectificationNotes?: string;
  paymentHoldFlag?: boolean;
  updatedAt: string;
}

export type TrainingSessionType =
  | 'annual_training'          // 年度计划培训（全院/科室年度常规复训）
  | 'new_equipment_onboarding' // 使用前培训（新机装机及投入临床使用前岗前培训）
  | 'new_staff_onboarding'     // 新入职/转科人员准入培训
  | 'special_cert_assessment'  // 大型/高风险设备持证考核
  | 'refresher_training'       // 周期复训与规范巩固
  | 'emergency_drill';         // 故障复盘与应急演练

export interface TrainingAttendeeRecord {
  id: string;
  name: string;
  employeeNo?: string;
  department: string;
  role: string;
  theoryScore: number;
  practicalScore: number;
  passed: boolean;
  certNo?: string;
  certValidUntil?: string;
}

export interface HospitalTrainingSession {
  id: string;                  // e.g. "TRN-2026-001"
  sessionType: TrainingSessionType;
  title: string;
  equipmentId: string;
  equipmentName: string;
  equipmentModel?: string;
  department: string;
  trainingDate: string;        // YYYY-MM-DD
  durationHours: number;
  location: string;
  trainerName: string;
  trainerOrganization: string;
  courseSummary: string;
  attendees: TrainingAttendeeRecord[];
  passCount: number;
  totalCount: number;
  passRate: number;            // 0-100
  status: 'scheduled' | 'completed';
  linkedAcceptanceNo?: string;
  photoCount?: number;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

export interface EquipmentUsageLog {
  id: string;                  // e.g. "USE-2026-0001"
  equipmentId: string;
  equipmentName: string;
  equipmentModel?: string;
  department: string;
  logDate: string;             // YYYY-MM-DD
  shift: '白班' | '夜班' | '全天汇总';
  operatorName: string;
  preUseCheckPassed: boolean;  // 开机前安全与外观自检合格
  runHours: number;            // 实际开机运行时长 (小时)
  examCount: number;           // 完成诊疗/检查/治疗人次
  actualRevenue: number;       // 实际产生业务收入 (元)
  downtimeMinutes?: number;    // 异常停机分钟数
  abnormalNote?: string;
  source: 'manual' | 'qr_scan' | 'his_pacs_sync';
  createdAt: string;
}

export interface EquipmentUsageSummaryItem {
  equipmentId: string;
  equipmentName: string;
  department: string;
  logCount: number;
  totalRunHours: number;
  totalExamCount: number;
  totalRevenue: number;
  preUsePassRate: number;      // %
  lastUsedDate: string;
  estimatedUtilizationRate: number; // 基于日均8小时推算 %
}

export interface PersistedAcceptanceRecord {
  equipmentId: string;
  dossier: EquipmentAcceptanceDossier;
  gate: EquipmentCommissioningGate;
  updatedAt: string;
  updatedBy: string;
}

export interface LifecycleStageMetric {
  key: string;
  stepNo: number;
  label: string;
  count: number;
  unit: string;
  subText: string;
  targetTab: string;
  health: 'healthy' | 'attention' | 'warning';
}

export interface LifecycleLoopOverviewPayload {
  stages: LifecycleStageMetric[];
  budgetPools: EnrichedBudgetPool[];
  replacementDemands: BudgetReplacementDemand[];
  pendingCommissioningCount: number;
  rectificationCount: number;
  trainingSummary: {
    totalSessions: number;
    totalTrainedPersons: number;
    avgPassRate: number;
    expiringCertCount: number;
  };
  usageSummary: {
    totalLogs: number;
    coveredEquipmentCount: number;
    totalRunHours: number;
    totalExamCount: number;
    totalRevenue: number;
    avgPreUsePassRate: number;
  };
}

export type DossierStageState = 'completed' | 'in_progress' | 'pending' | 'warning' | 'not_applicable';

export interface EquipmentLifecycleDossierStage {
  stepNo: number;
  key:
    | 'budget'
    | 'approval'
    | 'contract_invoice'
    | 'acceptance_gate'
    | 'fixed_asset_inbound'
    | 'training_auth'
    | 'clinical_usage'
    | 'pm_metrology'
    | 'repair_tco'
    | 'scrap_loopback';
  label: string;
  state: DossierStageState;
  stateLabel: string;
  headline: string;
  summary: string;
  docRef?: string;
  dateLabel?: string;
  metrics?: Array<{ label: string; value: string }>;
}

export interface EquipmentLifecycleDossierPayload {
  equipmentId: string;
  equipmentName: string;
  assetNo: string;
  department: string;
  purchasePrice: number;
  status: string;
  generatedAt: string;
  completedStageCount: number;
  totalStageCount: number;
  closureScorePct: number;
  currentPhaseLabel: string;
  nextRecommendations: Array<{
    id: string;
    priority: 'high' | 'medium' | 'normal';
    title: string;
    detail: string;
    actionType:
      | 'open_acceptance'
      | 'create_inbound_voucher'
      | 'create_replacement_demand'
      | 'open_repair'
      | 'info';
  }>;
  stages: EquipmentLifecycleDossierStage[];
  linkedRecords: {
    budgetPool?: {
      id: string;
      fiscalYear: number;
      name: string;
      allocatedAmount: number;
      remainingAmount: number;
      executionRate: number;
    } | null;
    approval?: {
      id: string;
      title: string;
      status: string;
      applicantName: string;
      createdAt: string;
      estimatedBudget?: number;
    } | null;
    contract?: {
      id: string;
      contractNo: string;
      contractName: string;
      vendorName: string;
      totalAmount: number;
      invoiceCount: number;
      invoicedAmount: number;
    } | null;
    invoices: Array<{
      id: string;
      invoiceNumber: string;
      invoiceDate: string;
      totalAmount: number;
      paymentStatus: string;
      paymentVoucherNo?: string;
    }>;
    commissioningGate?: EquipmentCommissioningGate | null;
    acceptanceNo?: string | null;
    fixedAssetVoucher?: {
      id: string;
      voucherNo: string;
      decision: string;
      decisionLabel: string;
      shouldCreateFixedAssetCard: boolean;
      gbCategoryCode: string;
      gbCategoryName: string;
      depreciationYears: number;
      inboundStatus: string;
      financeAssetCardNo?: string;
      accountingVoucherNo?: string;
      accountedAt?: string;
    } | null;
    training: {
      sessionCount: number;
      totalTrainedCount: number;
      passCount: number;
      passRate: number;
      authorizedStaff: Array<{ name: string; department: string; certNo?: string; certValidUntil?: string }>;
      latestSessionDate?: string;
    };
    usage: {
      logCount: number;
      totalRunHours: number;
      totalExamCount: number;
      totalRevenue: number;
      preUsePassRate: number;
      lastUsedDate?: string;
      recentLogs: Array<{
        id: string;
        logDate: string;
        shift: string;
        operatorName: string;
        runHours: number;
        examCount: number;
        preUseCheckPassed: boolean;
      }>;
    };
    repairTco: {
      workOrderCount: number;
      recordCount: number;
      totalRepairCost: number;
      repairToPriceRatioPct: number;
      isHighRepairWarning: boolean;
      isScrapThresholdExceeded: boolean;
    };
    scrapOrder?: {
      id: string;
      status: string;
      reason: string;
      createdAt: string;
      salvageValue?: number;
    } | null;
    replacementDemand?: {
      id: string;
      targetFiscalYear: number;
      status: string;
      estimatedBudget: number;
      linkedBudgetPoolName?: string;
      linkedApprovalId?: string;
    } | null;
  };
}

