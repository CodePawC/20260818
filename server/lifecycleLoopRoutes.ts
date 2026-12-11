import express from 'express';
import fs from 'fs';
import path from 'path';
import type {
  MedicalEquipment,
  EquipmentAcceptanceDossier,
  EquipmentStatus
} from '../src/types';
import type { ApprovalApplication } from '../src/types/approvalTypes';
import type { EquipmentScrapOrder } from '../src/types/scrapTypes';
import type { HospitalProjectRecord } from '../src/types/hospitalProjectLedgerTypes';
import type {
  ProcurementContractRecord,
  ProcurementInvoiceRecord
} from '../src/types/contractInvoiceTypes';
import type { EngineeringWorkOrder } from '../src/types/dispatchTypes';
import type {
  AnnualBudgetPool,
  EnrichedBudgetPool,
  BudgetReplacementDemand,
  CommissioningGateStatus,
  EquipmentCommissioningGate,
  HospitalTrainingSession,
  TrainingSessionType,
  TrainingAttendeeRecord,
  EquipmentUsageLog,
  EquipmentUsageSummaryItem,
  PersistedAcceptanceRecord,
  LifecycleLoopOverviewPayload,
  LifecycleStageMetric,
  BudgetCategory,
  BudgetPoolStatus
} from '../src/types/lifecycleLoopTypes';
import { calculateEquipmentBudgetProfile } from '../src/utils/budgetExecutionUtils';
import {
  resolveRoleArchetype,
  canApproveFinanceOrAuditByPolicy,
  canManageMasterDataByPolicy,
  canEditEquipmentByPolicy,
  type UserIdentityLike
} from '../src/utils/rbacPolicy';

export interface LifecycleLoopRoutesDeps {
  dataDir: string;
  requireRbac: (
    checkFn: (user: UserIdentityLike | null) => boolean,
    actionLabel: string
  ) => express.RequestHandler;
  extractRequestUser: (req: express.Request) => UserIdentityLike | null;
  getEquipment: () => MedicalEquipment[];
  setEquipment: (next: MedicalEquipment[]) => void;
  getApprovals: () => ApprovalApplication[];
  setApprovals: (next: ApprovalApplication[]) => void;
  getMergedProjectLedger: () => HospitalProjectRecord[];
  getWorkOrders: () => EngineeringWorkOrder[];
  onSyncInboundVoucherOnCommissioned?: (
    eq: MedicalEquipment,
    operatorName: string
  ) => import('../src/types/fixedAssetInboundTypes').FixedAssetInboundVoucher;
}

interface BudgetStorePayload {
  pools: AnnualBudgetPool[];
  demands: BudgetReplacementDemand[];
  updatedAt: string;
}

interface AcceptanceTrainingStorePayload {
  acceptances: Record<string, PersistedAcceptanceRecord>;
  trainingSessions: HospitalTrainingSession[];
  updatedAt: string;
}

function atomicWriteJson(filePath: string, data: unknown): void {
  const dir = path.dirname(filePath);
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  const tmpPath = `${filePath}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(data, null, 2), 'utf8');
  fs.renameSync(tmpPath, filePath);
}

function readJsonSafe<T>(filePath: string, fallback: T): T {
  try {
    if (fs.existsSync(filePath)) {
      const raw = fs.readFileSync(filePath, 'utf8');
      const parsed = JSON.parse(raw);
      if (parsed !== null && parsed !== undefined) return parsed as T;
    }
  } catch (err) {
    console.error(`[LifecycleLoop] Failed reading ${path.basename(filePath)}:`, err);
  }
  return fallback;
}

function canReadLifecycleLoop(user: UserIdentityLike | null): boolean {
  if (!user) return false;
  return resolveRoleArchetype(user) !== 'vendor';
}

function canManageBudgetPool(user: UserIdentityLike | null): boolean {
  return canApproveFinanceOrAuditByPolicy(user) || canManageMasterDataByPolicy(user);
}

function canWriteUsageOrTraining(user: UserIdentityLike | null): boolean {
  if (!user) return false;
  const arch = resolveRoleArchetype(user);
  return arch !== 'vendor';
}

function canOperateCommissioning(user: UserIdentityLike | null): boolean {
  return (
    canEditEquipmentByPolicy(user) ||
    canManageMasterDataByPolicy(user) ||
    resolveRoleArchetype(user) === 'engineer'
  );
}

const VALID_BUDGET_CATEGORIES: BudgetCategory[] = [
  'equipment_purchase',
  'maintenance_repair',
  'metrology_calibration'
];

const VALID_BUDGET_STATUSES: BudgetPoolStatus[] = ['draft', 'approved', 'frozen'];

function buildSeedBudgets(): BudgetStorePayload {
  const now = new Date().toISOString().slice(0, 16).replace('T', ' ');
  return {
    pools: [
      {
        id: 'BUD-2026-001',
        fiscalYear: 2026,
        department: '医学影像科',
        category: 'equipment_purchase',
        name: '2026年度大型影像装备更新与升级专项预算',
        allocatedAmount: 4200000,
        manualCommittedOffset: 850000,
        status: 'approved',
        ownerName: '杨世杰',
        approvedBy: '郑海清',
        approvedAt: '2026-01-18',
        notes: '覆盖超期DR、超声升级及老旧射线设备替换更新，执行分批论证下达。',
        createdAt: '2026-01-10 09:00',
        updatedAt: now
      },
      {
        id: 'BUD-2026-002',
        fiscalYear: 2026,
        department: '重症医学科',
        category: 'equipment_purchase',
        name: '2026年度急救生命支持与重症扩容设备购置预算',
        allocatedAmount: 1800000,
        manualCommittedOffset: 240000,
        status: 'approved',
        ownerName: '杨世杰',
        approvedBy: '郑海清',
        approvedAt: '2026-01-18',
        notes: '用于高频借调呼吸机、监护仪及血透机报废替换增配。',
        createdAt: '2026-01-10 09:15',
        updatedAt: now
      },
      {
        id: 'BUD-2026-003',
        fiscalYear: 2026,
        department: '麻醉手术科',
        category: 'equipment_purchase',
        name: '2026年度微创内镜及手术室装备更新预算',
        allocatedAmount: 1500000,
        manualCommittedOffset: 180000,
        status: 'approved',
        ownerName: '杨世杰',
        approvedBy: '郑海清',
        approvedAt: '2026-01-18',
        notes: '用于麻醉机、高频电刀及微创腔镜主机更新补缺。',
        createdAt: '2026-01-10 09:20',
        updatedAt: now
      },
      {
        id: 'BUD-2026-004',
        fiscalYear: 2026,
        department: '全院统筹',
        category: 'maintenance_repair',
        name: '2026年度全院医疗设备维保与重大配件更换经费',
        allocatedAmount: 2600000,
        manualCommittedOffset: 320000,
        status: 'approved',
        ownerName: '崔伟',
        approvedBy: '郑海清',
        approvedAt: '2026-01-18',
        notes: '涵盖全院零星维保框架、CT球管/探测器等高额配件及返厂大修。',
        createdAt: '2026-01-10 09:30',
        updatedAt: now
      },
      {
        id: 'BUD-2026-005',
        fiscalYear: 2026,
        department: '全院统筹',
        category: 'metrology_calibration',
        name: '2026年度法定计量校准、特种设备与质控检测专项经费',
        allocatedAmount: 380000,
        manualCommittedOffset: 68000,
        status: 'approved',
        ownerName: '崔伟',
        approvedBy: '郑海清',
        approvedAt: '2026-01-18',
        notes: '用于非强检自费校准、辐射场所年检、层流洁净度与特种设备检验。',
        createdAt: '2026-01-10 09:35',
        updatedAt: now
      },
      {
        id: 'BUD-2027-001',
        fiscalYear: 2027,
        department: '全院统筹',
        category: 'equipment_purchase',
        name: '2027年度报废设备替换与学科建设储备预算（编制中）',
        allocatedAmount: 5000000,
        manualCommittedOffset: 0,
        status: 'draft',
        ownerName: '杨世杰',
        notes: '汇集2026年度报废销账及维保超原值50%设备的更新替代需求。',
        createdAt: '2026-10-01 10:00',
        updatedAt: now
      }
    ],
    demands: [
      {
        id: 'DEM-2026-001',
        targetFiscalYear: 2026,
        source: 'scrap_deregistered',
        sourceEquipmentId: 'EQ-SCRAP-DR-01',
        sourceEquipmentName: '移动式数字化医用X射线摄影系统 (旧DR)',
        sourceAssetNo: 'ZC-2015-08812',
        sourceScrapOrderId: 'SCRAP-2026-001',
        department: '医学影像科',
        targetEquipmentName: '新一代平板移动DR摄影系统',
        targetCount: 1,
        estimatedBudget: 680000,
        salvageOffsetAmount: 18500,
        priority: 'high',
        reason: '原移动DR已通过国资报废鉴定并进入销账处置，急诊及床旁摄片缺口需纳入年度更新预算替换。',
        status: 'included_in_budget',
        linkedBudgetPoolId: 'BUD-2026-001',
        linkedBudgetPoolName: '2026年度大型影像装备更新与升级专项预算',
        createdBy: '张维良',
        createdAt: '2026-10-20 11:00',
        updatedAt: now
      },
      {
        id: 'DEM-2026-002',
        targetFiscalYear: 2027,
        source: 'high_repair_ratio',
        sourceEquipmentName: '血液透析滤过机 (高耗老旧机)',
        sourceAssetNo: 'ZC-2016-10422',
        sourceScrapOrderId: 'SCRAP-2026-002',
        department: '血液净化中心',
        targetEquipmentName: '双泵血液透析滤过机',
        targetCount: 2,
        estimatedBudget: 360000,
        salvageOffsetAmount: 8000,
        priority: 'high',
        reason: '原设备水路平衡失准且累计维修费超原值50%，已进入报废联审流程，提前纳入下年度更新需求池。',
        status: 'pending_budget',
        createdBy: '孙建国',
        createdAt: '2026-10-26 14:30',
        updatedAt: now
      }
    ],
    updatedAt: now
  };
}

function buildSeedAcceptanceTraining(equipment: MedicalEquipment[]): AcceptanceTrainingStorePayload {
  const now = new Date().toISOString().slice(0, 16).replace('T', ' ');
  const eq1 = equipment[0];
  const eq2 = equipment[1] || equipment[0];
  const eq3 = equipment[2] || equipment[0];

  const sessions: HospitalTrainingSession[] = [
    {
      id: 'TRN-2026-001',
      sessionType: 'new_equipment_onboarding',
      title: `${eq1?.name || '多参数病人监护仪'} 新机装机岗前规范化操作与应急排障培训`,
      equipmentId: eq1?.id || '10159',
      equipmentName: eq1?.name || '多参数病人监护仪',
      equipmentModel: eq1?.model || 'iPM12',
      department: eq1?.department || '重症医学科',
      trainingDate: '2026-09-12',
      durationHours: 6,
      location: `${eq1?.department || '重症医学科'}示教室`,
      trainerName: '赵建国（原厂高级临床应用专家）',
      trainerOrganization: eq1?.manufacturer || '迈瑞医疗',
      courseSummary: '开机自检、报警阈值个体化设置、高频故障应急处理及日常清洁消毒规范。',
      attendees: [
        {
          id: 'ATT-1',
          name: '范丽华',
          employeeNo: 'EMP-3042',
          department: eq1?.department || '重症医学科',
          role: '护士长',
          theoryScore: 96,
          practicalScore: 98,
          passed: true,
          certNo: 'CERT-OP-2026-001',
          certValidUntil: '2028-09-12'
        },
        {
          id: 'ATT-2',
          name: '刘振国',
          employeeNo: 'EMP-3081',
          department: eq1?.department || '重症医学科',
          role: '主治医师',
          theoryScore: 94,
          practicalScore: 95,
          passed: true,
          certNo: 'CERT-OP-2026-002',
          certValidUntil: '2028-09-12'
        },
        {
          id: 'ATT-3',
          name: '陈晓梅',
          employeeNo: 'EMP-3115',
          department: eq1?.department || '重症医学科',
          role: '主管护师',
          theoryScore: 91,
          practicalScore: 93,
          passed: true,
          certNo: 'CERT-OP-2026-003',
          certValidUntil: '2028-09-12'
        }
      ],
      passCount: 3,
      totalCount: 3,
      passRate: 100,
      status: 'completed',
      photoCount: 3,
      createdBy: '崔伟',
      createdAt: '2026-09-12 17:30',
      updatedAt: now
    },
    {
      id: 'TRN-2026-002',
      sessionType: 'special_cert_assessment',
      title: `${eq2?.name || '螺旋CT扫描系统'} 大型设备操作复训与辐射安全年度考核`,
      equipmentId: eq2?.id || '10160',
      equipmentName: eq2?.name || '螺旋CT扫描系统',
      equipmentModel: eq2?.model || 'NeuViz 128',
      department: eq2?.department || '医学影像科',
      trainingDate: '2026-10-18',
      durationHours: 4,
      location: '影像中心会议室',
      trainerName: '崔伟（医学装备科主任工程师）',
      trainerOrganization: '五莲县人民医院医学装备科',
      courseSummary: '球管预热保护规范、低剂量扫描协议、应急急停演练与辐射防护持证复核。',
      attendees: [
        {
          id: 'ATT-4',
          name: '王建华',
          employeeNo: 'EMP-4011',
          department: eq2?.department || '医学影像科',
          role: '主管技师',
          theoryScore: 95,
          practicalScore: 97,
          passed: true,
          certNo: 'SD-RAD-202409',
          certValidUntil: '2026-12-31'
        },
        {
          id: 'ATT-5',
          name: '李明哲',
          employeeNo: 'EMP-4018',
          department: eq2?.department || '医学影像科',
          role: '技师',
          theoryScore: 88,
          practicalScore: 90,
          passed: true,
          certNo: 'SD-RAD-202511',
          certValidUntil: '2027-11-30'
        }
      ],
      passCount: 2,
      totalCount: 2,
      passRate: 100,
      status: 'completed',
      photoCount: 2,
      createdBy: '崔伟',
      createdAt: '2026-10-18 16:00',
      updatedAt: now
    },
    {
      id: 'TRN-2026-003',
      sessionType: 'new_staff_onboarding',
      title: `${eq3?.name || '高频电刀'} 2026年秋季新入职护理人员操作准入考核`,
      equipmentId: eq3?.id || '10161',
      equipmentName: eq3?.name || '高频电刀',
      equipmentModel: eq3?.model || 'Force FX',
      department: eq3?.department || '麻醉手术科',
      trainingDate: '2026-11-05',
      durationHours: 3,
      location: '手术室示教间',
      trainerName: '孙志强（临床工程师）',
      trainerOrganization: '五莲县人民医院医学装备科',
      courseSummary: '中性极板防灼伤核查、双极/单极模式切换及术中报警应急处理。',
      attendees: [
        {
          id: 'ATT-6',
          name: '周雨晴',
          employeeNo: 'EMP-5201',
          department: eq3?.department || '麻醉手术科',
          role: '护师',
          theoryScore: 92,
          practicalScore: 94,
          passed: true,
          certNo: 'CERT-OR-2026-019',
          certValidUntil: '2028-11-05'
        },
        {
          id: 'ATT-7',
          name: '林晓雪',
          employeeNo: 'EMP-5202',
          department: eq3?.department || '麻醉手术科',
          role: '护士',
          theoryScore: 72,
          practicalScore: 76,
          passed: false,
          certNo: '',
          certValidUntil: ''
        }
      ],
      passCount: 1,
      totalCount: 2,
      passRate: 50,
      status: 'completed',
      photoCount: 1,
      createdBy: '孙志强',
      createdAt: '2026-11-05 15:20',
      updatedAt: now
    },
    {
      id: 'TRN-2026-004',
      sessionType: 'annual_training',
      title: '2026年度全院生命支持类设备（呼吸机/监护仪/除颤仪）规范使用与安全复训',
      equipmentId: 'DEPT-ANNUAL',
      equipmentName: '全院生命支持类通用设备',
      equipmentModel: '年度全科系列',
      department: '重症医学科(ICU)',
      trainingDate: '2026-11-20',
      durationHours: 3,
      location: '行政楼三楼学术报告厅',
      trainerName: '崔伟（医学装备科主任工程师）',
      trainerOrganization: '五莲县人民医院医学装备科',
      courseSummary: '依据三甲评审年度培训计划，围绕生命支持类设备开机前核查、报警阈限设置、防电击保护及突发断电应急切换开展年度考核。',
      attendees: [
        {
          id: 'ATT-8',
          name: '范丽华',
          employeeNo: 'EMP-2009',
          department: '重症医学科(ICU)',
          role: '护士长',
          theoryScore: 96,
          practicalScore: 98,
          passed: true,
          certNo: 'CERT-ANNUAL-2026-001',
          certValidUntil: '2027-11-20'
        },
        {
          id: 'ATT-9',
          name: '赵文博',
          employeeNo: 'EMP-2034',
          department: '急诊医学科',
          role: '主治医师',
          theoryScore: 93,
          practicalScore: 92,
          passed: true,
          certNo: 'CERT-ANNUAL-2026-002',
          certValidUntil: '2027-11-20'
        }
      ],
      passCount: 2,
      totalCount: 2,
      passRate: 100,
      status: 'completed',
      photoCount: 4,
      createdBy: '崔伟',
      createdAt: '2026-11-20 17:00',
      updatedAt: now
    }
  ];

  return {
    acceptances: {},
    trainingSessions: sessions,
    updatedAt: now
  };
}

function buildSeedUsageLogs(equipment: MedicalEquipment[]): EquipmentUsageLog[] {
  const picks = equipment.slice(0, 6);
  const logs: EquipmentUsageLog[] = [];
  const dates = ['2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04'];

  picks.forEach((eq, idx) => {
    dates.forEach((d, dIdx) => {
      const runHours = Number((5.5 + ((idx * 1.7 + dIdx * 0.9) % 5.5)).toFixed(1));
      const examCount = 12 + ((idx * 7 + dIdx * 5) % 34);
      const unitFee = (eq.purchasePrice || 0) >= 500000 ? 280 : (eq.purchasePrice || 0) >= 100000 ? 160 : 85;
      logs.push({
        id: `USE-2026-${String(idx * 10 + dIdx + 1).padStart(4, '0')}`,
        equipmentId: eq.id,
        equipmentName: eq.name,
        equipmentModel: eq.model,
        department: eq.department,
        logDate: d,
        shift: dIdx % 2 === 0 ? '全天汇总' : '白班',
        operatorName: idx % 2 === 0 ? '王建华' : '范丽华',
        preUseCheckPassed: !(idx === 2 && dIdx === 1),
        runHours,
        examCount,
        actualRevenue: examCount * unitFee,
        downtimeMinutes: idx === 2 && dIdx === 1 ? 35 : 0,
        abnormalNote: idx === 2 && dIdx === 1 ? '开机自检提示传感器基线漂移，重新定标后恢复正常' : '',
        source: dIdx === 3 ? 'qr_scan' : 'manual',
        createdAt: `${d} 18:10`
      });
    });
  });

  return logs;
}

export function registerLifecycleLoopRoutes(
  app: express.Express,
  deps: LifecycleLoopRoutesDeps
) {
  const {
    dataDir,
    requireRbac,
    extractRequestUser,
    getEquipment,
    setEquipment,
    getApprovals,
    getMergedProjectLedger,
    getWorkOrders,
    onSyncInboundVoucherOnCommissioned
  } = deps;

  const BUDGET_FILE = path.join(dataDir, 'budget_store.json');
  const ACCEPTANCE_TRAINING_FILE = path.join(dataDir, 'acceptance_training_store.json');
  const USAGE_LOGS_FILE = path.join(dataDir, 'usage_logs_store.json');
  const SCRAP_ORDERS_FILE = path.join(dataDir, 'scrap_orders_store.json');
  const CONTRACTS_FILE = path.join(dataDir, 'procurement_contracts_store.json');
  const INVOICES_FILE = path.join(dataDir, 'procurement_invoices_store.json');

  let budgetStore: BudgetStorePayload = (() => {
    const loaded = readJsonSafe<BudgetStorePayload | null>(BUDGET_FILE, null);
    if (loaded && Array.isArray(loaded.pools) && Array.isArray(loaded.demands)) {
      return loaded;
    }
    const seed = buildSeedBudgets();
    atomicWriteJson(BUDGET_FILE, seed);
    return seed;
  })();

  let acceptanceTrainingStore: AcceptanceTrainingStorePayload = (() => {
    const loaded = readJsonSafe<AcceptanceTrainingStorePayload | null>(ACCEPTANCE_TRAINING_FILE, null);
    if (loaded && loaded.acceptances && Array.isArray(loaded.trainingSessions)) {
      return loaded;
    }
    const seed = buildSeedAcceptanceTraining(getEquipment());
    atomicWriteJson(ACCEPTANCE_TRAINING_FILE, seed);
    return seed;
  })();

  let usageLogsStore: EquipmentUsageLog[] = (() => {
    const loaded = readJsonSafe<EquipmentUsageLog[] | null>(USAGE_LOGS_FILE, null);
    if (Array.isArray(loaded) && loaded.length > 0) return loaded;
    const seed = buildSeedUsageLogs(getEquipment());
    atomicWriteJson(USAGE_LOGS_FILE, seed);
    return seed;
  })();

  function saveBudgetStore() {
    budgetStore.updatedAt = new Date().toISOString().slice(0, 16).replace('T', ' ');
    atomicWriteJson(BUDGET_FILE, budgetStore);
  }

  function saveAcceptanceTrainingStore() {
    acceptanceTrainingStore.updatedAt = new Date().toISOString().slice(0, 16).replace('T', ' ');
    atomicWriteJson(ACCEPTANCE_TRAINING_FILE, acceptanceTrainingStore);
  }

  function saveUsageLogsStore() {
    atomicWriteJson(USAGE_LOGS_FILE, usageLogsStore);
  }

  function readScrapOrdersLive(): EquipmentScrapOrder[] {
    return readJsonSafe<EquipmentScrapOrder[]>(SCRAP_ORDERS_FILE, []);
  }

  function readContractsLive(): ProcurementContractRecord[] {
    return readJsonSafe<ProcurementContractRecord[]>(CONTRACTS_FILE, []);
  }

  function readInvoicesLive(): ProcurementInvoiceRecord[] {
    return readJsonSafe<ProcurementInvoiceRecord[]>(INVOICES_FILE, []);
  }

  // Reconcile live financials for every budget pool from real approvals, contracts, and invoices
  function computeEnrichedBudgetPools(): EnrichedBudgetPool[] {
    const approvals = getApprovals();
    const contracts = readContractsLive();
    const invoices = readInvoicesLive();

    return budgetStore.pools.map(pool => {
      const linkedApprovals = approvals.filter(a => {
        if (a.status === 'rejected') return false;
        if (a.budgetPoolId === pool.id) return true;
        // Fallback department + category matching only if explicitly same year and no explicit budgetPoolId
        return false;
      });

      let reservedAmount = 0;
      let committedAmount = Number(pool.manualCommittedOffset || 0);
      let executedAmount = 0;

      const linkedProjectIds = new Set<string>();
      linkedApprovals.forEach(a => {
        const amt = Number(a.estimatedBudget || a.partEstimatedCost || a.estimatedCost || 0);
        if (a.linkedProjectId) {
          linkedProjectIds.add(a.linkedProjectId);
        }
        // Only count as reserved if not yet contracted
        const hasContract = a.linkedProjectId
          ? contracts.some(c => c.linkedProjectIds?.includes(a.linkedProjectId!))
          : false;
        if (!hasContract) {
          reservedAmount += amt;
        }
      });

      // Match contracts & invoices linked to projects originating from this budget pool
      contracts.forEach(c => {
        const matchByProj = (c.linkedProjectIds || []).some(pid => linkedProjectIds.has(pid));
        const matchByYearDept =
          !matchByProj &&
          String(c.signedDate || '').startsWith(String(pool.fiscalYear)) &&
          ((pool.category === 'equipment_purchase' && c.contractType === 'equipment_procurement' && (pool.department === '全院统筹' || c.department === pool.department)) ||
            (pool.category === 'maintenance_repair' && (c.contractType === 'maintenance_service' || c.contractType === 'minor_repair') && pool.department === '全院统筹') ||
            (pool.category === 'metrology_calibration' && c.contractType === 'metrology_testing' && pool.department === '全院统筹'));
        if (matchByProj || matchByYearDept) {
          committedAmount += Number(c.totalAmount || 0);
          const cInvs = invoices.filter(inv => inv.contractId === c.id);
          executedAmount += cInvs.reduce((s, inv) => s + Number(inv.totalAmount || 0), 0);
        }
      });

      const totalOccupied = reservedAmount + Math.max(committedAmount, executedAmount);
      const remainingAmount = Math.max(0, pool.allocatedAmount - totalOccupied);
      const executionRate =
        pool.allocatedAmount > 0
          ? Number(((totalOccupied / pool.allocatedAmount) * 100).toFixed(1))
          : 0;

      const linkedDemandCount = budgetStore.demands.filter(
        d => d.linkedBudgetPoolId === pool.id
      ).length;

      return {
        ...pool,
        reservedAmount: Math.round(reservedAmount),
        committedAmount: Math.round(committedAmount),
        executedAmount: Math.round(executedAmount),
        remainingAmount: Math.round(remainingAmount),
        executionRate,
        linkedApprovalCount: linkedApprovals.length,
        linkedDemandCount
      };
    });
  }

  function computeUsageSummaries(): EquipmentUsageSummaryItem[] {
    const map = new Map<string, EquipmentUsageSummaryItem & { preUsePassCount: number; daysSet: Set<string> }>();
    usageLogsStore.forEach(log => {
      const existing = map.get(log.equipmentId);
      if (!existing) {
        map.set(log.equipmentId, {
          equipmentId: log.equipmentId,
          equipmentName: log.equipmentName,
          department: log.department,
          logCount: 1,
          totalRunHours: Number(log.runHours || 0),
          totalExamCount: Number(log.examCount || 0),
          totalRevenue: Number(log.actualRevenue || 0),
          preUsePassRate: log.preUseCheckPassed ? 100 : 0,
          preUsePassCount: log.preUseCheckPassed ? 1 : 0,
          lastUsedDate: log.logDate,
          estimatedUtilizationRate: 0,
          daysSet: new Set([log.logDate])
        });
      } else {
        existing.logCount += 1;
        existing.totalRunHours = Number((existing.totalRunHours + Number(log.runHours || 0)).toFixed(1));
        existing.totalExamCount += Number(log.examCount || 0);
        existing.totalRevenue += Number(log.actualRevenue || 0);
        if (log.preUseCheckPassed) existing.preUsePassCount += 1;
        if (log.logDate > existing.lastUsedDate) existing.lastUsedDate = log.logDate;
        existing.daysSet.add(log.logDate);
      }
    });

    return Array.from(map.values()).map(item => {
      const activeDays = Math.max(1, item.daysSet.size);
      const avgHoursPerDay = item.totalRunHours / activeDays;
      const utilRate = Math.min(100, Number(((avgHoursPerDay / 8) * 100).toFixed(1)));
      return {
        equipmentId: item.equipmentId,
        equipmentName: item.equipmentName,
        department: item.department,
        logCount: item.logCount,
        totalRunHours: item.totalRunHours,
        totalExamCount: item.totalExamCount,
        totalRevenue: Math.round(item.totalRevenue),
        preUsePassRate: Math.round((item.preUsePassCount / item.logCount) * 100),
        lastUsedDate: item.lastUsedDate,
        estimatedUtilizationRate: utilRate
      };
    });
  }

  function buildOverviewPayload(): LifecycleLoopOverviewPayload {
    const equipment = getEquipment();
    const approvals = getApprovals();
    const projects = getMergedProjectLedger();
    const contracts = readContractsLive();
    const scrapOrders = readScrapOrdersLive();
    const workOrders = getWorkOrders();
    const enrichedPools = computeEnrichedBudgetPools();

    const procurementApps = approvals.filter(a => a.type === 'procurement_increase');
    const pendingJustificationCount = procurementApps.filter(
      a => a.status === 'pending_dept' || a.status === 'pending_engineering' || a.status === 'pending_committee'
    ).length;
    const approvedProcCount = procurementApps.filter(
      a => a.status === 'approved' || a.status === 'archived'
    ).length;

    const pendingCommissioningList = equipment.filter(
      e => e.commissioningStatus && e.commissioningStatus !== 'commissioned'
    );
    const pendingCommissioningCount = pendingCommissioningList.length;
    const rectificationCount = pendingCommissioningList.filter(
      e => e.commissioningStatus === 'rectification_required'
    ).length;

    const sessions = acceptanceTrainingStore.trainingSessions;
    const totalTrainedPersons = sessions.reduce((s, t) => s + (t.totalCount || 0), 0);
    const totalPassedPersons = sessions.reduce((s, t) => s + (t.passCount || 0), 0);
    const avgPassRate = totalTrainedPersons > 0 ? Math.round((totalPassedPersons / totalTrainedPersons) * 100) : 100;

    const nowMs = Date.now();
    const in90DaysMs = nowMs + 90 * 86400 * 1000;
    let expiringCertCount = 0;
    sessions.forEach(s => {
      (s.attendees || []).forEach(a => {
        if (a.certValidUntil) {
          const ts = new Date(a.certValidUntil).getTime();
          if (!isNaN(ts) && ts <= in90DaysMs) expiringCertCount += 1;
        }
      });
    });

    const usageSummaries = computeUsageSummaries();
    const totalRunHours = Number(
      usageLogsStore.reduce((s, l) => s + Number(l.runHours || 0), 0).toFixed(1)
    );
    const totalExamCount = usageLogsStore.reduce((s, l) => s + Number(l.examCount || 0), 0);
    const totalRevenue = Math.round(
      usageLogsStore.reduce((s, l) => s + Number(l.actualRevenue || 0), 0)
    );
    const preUsePassedTotal = usageLogsStore.filter(l => l.preUseCheckPassed).length;
    const avgPreUsePassRate =
      usageLogsStore.length > 0 ? Math.round((preUsePassedTotal / usageLogsStore.length) * 100) : 100;

    const activeRepairCount = workOrders.filter(w => w.status !== 'closed' && w.status !== 'cancelled').length;
    const deregisteredScrapCount = scrapOrders.filter(s => s.isLedgerDeregistered).length;
    const pendingDemandCount = budgetStore.demands.filter(d => d.status === 'pending_budget').length;
    const readyToApplyDemandCount = budgetStore.demands.filter(d => d.status === 'included_in_budget').length;

    const totalBudgetAllocatedWan = Number(
      (enrichedPools.reduce((s, p) => s + p.allocatedAmount, 0) / 10000).toFixed(0)
    );

    const stages: LifecycleStageMetric[] = [
      {
        key: 'application',
        stepNo: 1,
        label: '申购申请',
        count: procurementApps.length,
        unit: '单',
        subText: `待发起更新 ${readyToApplyDemandCount} 项`,
        targetTab: 'approvals',
        health: 'healthy'
      },
      {
        key: 'justification',
        stepNo: 2,
        label: '立项论证',
        count: pendingJustificationCount,
        unit: '待审',
        subText: `已通过 ${approvedProcCount} 项`,
        targetTab: 'approvals',
        health: pendingJustificationCount > 0 ? 'attention' : 'healthy'
      },
      {
        key: 'procurement',
        stepNo: 3,
        label: '招标采购',
        count: contracts.length,
        unit: '合同',
        subText: `立项台账 ${projects.length} 项`,
        targetTab: 'contract_invoice',
        health: 'healthy'
      },
      {
        key: 'acceptance',
        stepNo: 4,
        label: '到货验收',
        count: pendingCommissioningCount,
        unit: '待转固',
        subText: rectificationCount > 0 ? `限期整改 ${rectificationCount} 台` : '门禁受控',
        targetTab: 'usage_training',
        health: rectificationCount > 0 ? 'warning' : pendingCommissioningCount > 0 ? 'attention' : 'healthy'
      },
      {
        key: 'training',
        stepNo: 5,
        label: '培训授权',
        count: sessions.length,
        unit: '场次',
        subText: `达标率 ${avgPassRate}%`,
        targetTab: 'training_center',
        health: expiringCertCount > 0 ? 'attention' : 'healthy'
      },
      {
        key: 'usage',
        stepNo: 6,
        label: '临床使用',
        count: usageLogsStore.length,
        unit: '条日志',
        subText: `${totalRunHours}h · ${totalExamCount}人次`,
        targetTab: 'usage_training',
        health: 'healthy'
      },
      {
        key: 'repair',
        stepNo: 7,
        label: '维修维保',
        count: activeRepairCount,
        unit: '在修',
        subText: `累计工单 ${workOrders.length}`,
        targetTab: 'repairs',
        health: activeRepairCount > 5 ? 'attention' : 'healthy'
      },
      {
        key: 'scrap',
        stepNo: 8,
        label: '报废处置',
        count: scrapOrders.length,
        unit: '单',
        subText: `已销账 ${deregisteredScrapCount} 台`,
        targetTab: 'scrap_workflow',
        health: 'healthy'
      },
      {
        key: 'budget',
        stepNo: 9,
        label: '年度预算',
        count: totalBudgetAllocatedWan,
        unit: '万元',
        subText: `${enrichedPools.length} 个预算池`,
        targetTab: 'budget_management',
        health: 'healthy'
      },
      {
        key: 'reapply',
        stepNo: 10,
        label: '更新回流',
        count: budgetStore.demands.length,
        unit: '需求',
        subText: `待入预算 ${pendingDemandCount} · 待申购 ${readyToApplyDemandCount}`,
        targetTab: 'budget_management',
        health: pendingDemandCount > 0 ? 'attention' : 'healthy'
      }
    ];

    return {
      stages,
      budgetPools: enrichedPools,
      replacementDemands: budgetStore.demands,
      pendingCommissioningCount,
      rectificationCount,
      trainingSummary: {
        totalSessions: sessions.length,
        totalTrainedPersons,
        avgPassRate,
        expiringCertCount
      },
      usageSummary: {
        totalLogs: usageLogsStore.length,
        coveredEquipmentCount: usageSummaries.length,
        totalRunHours,
        totalExamCount,
        totalRevenue,
        avgPreUsePassRate
      }
    };
  }

  // ==================== 1. 全闭环总览 ====================
  app.get(
    '/api/lifecycle/overview',
    requireRbac(canReadLifecycleLoop, '查看全生命周期闭环与预算总览'),
    (_req, res) => {
      try {
        res.json({ success: true, data: buildOverviewPayload() });
      } catch (err: any) {
        res.status(500).json({ success: false, error: err?.message || '获取闭环总览失败' });
      }
    }
  );

  // ==================== 2. 年度预算池 CRUD ====================
  app.get(
    '/api/lifecycle/budgets',
    requireRbac(canReadLifecycleLoop, '查看年度预算池'),
    (_req, res) => {
      res.json({ success: true, data: computeEnrichedBudgetPools() });
    }
  );

  app.post(
    '/api/lifecycle/budgets',
    requireRbac(canManageBudgetPool, '创建年度预算池'),
    (req, res) => {
      try {
        const user = extractRequestUser(req);
        const body = req.body || {};
        const name = String(body.name || '').trim();
        const department = String(body.department || '全院统筹').trim();
        const fiscalYear = Number(body.fiscalYear || new Date().getFullYear());
        const category = VALID_BUDGET_CATEGORIES.includes(body.category)
          ? (body.category as BudgetCategory)
          : 'equipment_purchase';
        const allocatedAmount = Number(body.allocatedAmount || 0);

        if (!name || allocatedAmount <= 0 || !Number.isFinite(allocatedAmount)) {
          return res.status(400).json({ success: false, error: '预算名称与有效核定金额必填' });
        }

        const now = new Date().toISOString().slice(0, 16).replace('T', ' ');
        const newPool: AnnualBudgetPool = {
          id: `BUD-${fiscalYear}-${String(budgetStore.pools.length + 1).padStart(3, '0')}-${Date.now().toString().slice(-3)}`,
          fiscalYear,
          department,
          category,
          name,
          allocatedAmount: Math.round(allocatedAmount),
          manualCommittedOffset: Math.max(0, Math.round(Number(body.manualCommittedOffset || 0))),
          status: VALID_BUDGET_STATUSES.includes(body.status) ? body.status : 'approved',
          ownerName: String(body.ownerName || user?.name || '财务资产科').trim(),
          approvedBy: body.status === 'draft' ? undefined : String(user?.name || '分管院领导'),
          approvedAt: body.status === 'draft' ? undefined : new Date().toISOString().slice(0, 10),
          notes: String(body.notes || '').trim(),
          createdAt: now,
          updatedAt: now
        };

        budgetStore.pools = [newPool, ...budgetStore.pools];
        saveBudgetStore();
        const enriched = computeEnrichedBudgetPools().find(p => p.id === newPool.id) || newPool;
        res.json({ success: true, data: enriched });
      } catch (err: any) {
        res.status(500).json({ success: false, error: err?.message || '创建预算池失败' });
      }
    }
  );

  app.put(
    '/api/lifecycle/budgets/:id',
    requireRbac(canManageBudgetPool, '调整或批复年度预算池'),
    (req, res) => {
      try {
        const user = extractRequestUser(req);
        const { id } = req.params;
        const idx = budgetStore.pools.findIndex(p => p.id === id);
        if (idx < 0) return res.status(404).json({ success: false, error: '未找到指定预算池' });

        const prev = budgetStore.pools[idx];
        const body = req.body || {};
        const now = new Date().toISOString().slice(0, 16).replace('T', ' ');
        const nextStatus: BudgetPoolStatus = VALID_BUDGET_STATUSES.includes(body.status)
          ? body.status
          : prev.status;

        const updated: AnnualBudgetPool = {
          ...prev,
          name: body.name !== undefined ? String(body.name).trim() || prev.name : prev.name,
          department: body.department !== undefined ? String(body.department).trim() || prev.department : prev.department,
          allocatedAmount:
            body.allocatedAmount !== undefined && Number(body.allocatedAmount) > 0
              ? Math.round(Number(body.allocatedAmount))
              : prev.allocatedAmount,
          status: nextStatus,
          approvedBy:
            nextStatus === 'approved' && prev.status !== 'approved'
              ? String(user?.name || '分管院领导')
              : prev.approvedBy,
          approvedAt:
            nextStatus === 'approved' && prev.status !== 'approved'
              ? new Date().toISOString().slice(0, 10)
              : prev.approvedAt,
          notes: body.notes !== undefined ? String(body.notes).trim() : prev.notes,
          updatedAt: now
        };

        budgetStore.pools[idx] = updated;
        saveBudgetStore();
        const enriched = computeEnrichedBudgetPools().find(p => p.id === id) || updated;
        res.json({ success: true, data: enriched });
      } catch (err: any) {
        res.status(500).json({ success: false, error: err?.message || '更新预算池失败' });
      }
    }
  );

  // ==================== 3. 更新与增配需求池（报废/超期/高耗回流 → 预算 → 再申请） ====================
  app.get(
    '/api/lifecycle/replacement-demands',
    requireRbac(canReadLifecycleLoop, '查看设备更新与增配需求池'),
    (_req, res) => {
      res.json({ success: true, data: budgetStore.demands });
    }
  );

  app.post(
    '/api/lifecycle/replacement-demands',
    requireRbac(canReadLifecycleLoop, '提交设备更新/增配预算需求'),
    (req, res) => {
      try {
        const user = extractRequestUser(req);
        const body = req.body || {};
        const targetEquipmentName = String(body.targetEquipmentName || body.sourceEquipmentName || '').trim();
        if (!targetEquipmentName) {
          return res.status(400).json({ success: false, error: '拟更新/增配目标设备名称必填' });
        }

        // Prevent duplicate demand for the same scrap order or equipment if still active
        if (body.sourceScrapOrderId) {
          const dup = budgetStore.demands.find(
            d => d.sourceScrapOrderId === body.sourceScrapOrderId && d.status !== 'deferred'
          );
          if (dup) {
            return res.json({ success: true, data: dup, duplicate: true });
          }
        }

        const now = new Date().toISOString().slice(0, 16).replace('T', ' ');
        const targetYear = Number(body.targetFiscalYear || new Date().getFullYear());
        const linkedPool = body.linkedBudgetPoolId
          ? budgetStore.pools.find(p => p.id === body.linkedBudgetPoolId)
          : undefined;

        const demand: BudgetReplacementDemand = {
          id: `DEM-${targetYear}-${Date.now().toString().slice(-5)}`,
          targetFiscalYear: targetYear,
          source: body.source || 'scrap_deregistered',
          sourceEquipmentId: body.sourceEquipmentId ? String(body.sourceEquipmentId) : undefined,
          sourceEquipmentName: String(body.sourceEquipmentName || targetEquipmentName).trim(),
          sourceAssetNo: body.sourceAssetNo ? String(body.sourceAssetNo) : undefined,
          sourceScrapOrderId: body.sourceScrapOrderId ? String(body.sourceScrapOrderId) : undefined,
          department: String(body.department || user?.departmentName || '临床科室').trim(),
          targetEquipmentName,
          targetCount: Math.max(1, Math.min(50, Number(body.targetCount || 1))),
          estimatedBudget: Math.max(1000, Math.round(Number(body.estimatedBudget || 100000))),
          salvageOffsetAmount: Math.max(0, Math.round(Number(body.salvageOffsetAmount || 0))),
          priority: ['critical', 'high', 'normal'].includes(body.priority) ? body.priority : 'high',
          reason: String(body.reason || '原设备报废/高耗超期，需纳入年度预算计划替换更新。').trim(),
          status: linkedPool ? 'included_in_budget' : 'pending_budget',
          linkedBudgetPoolId: linkedPool?.id,
          linkedBudgetPoolName: linkedPool?.name,
          createdBy: String(body.createdBy || user?.name || '经办人').trim(),
          createdAt: now,
          updatedAt: now
        };

        budgetStore.demands = [demand, ...budgetStore.demands];
        saveBudgetStore();
        res.json({ success: true, data: demand });
      } catch (err: any) {
        res.status(500).json({ success: false, error: err?.message || '提交更新需求失败' });
      }
    }
  );

  // One-click smart scan: pull deregistered scrap orders & >40% repair-ratio / overdue devices into replacement pool
  app.post(
    '/api/lifecycle/replacement-demands/scan',
    requireRbac(canManageBudgetPool, '扫描全院报废与高耗超期设备生成更新需求'),
    (req, res) => {
      try {
        const user = extractRequestUser(req);
        const now = new Date().toISOString().slice(0, 16).replace('T', ' ');
        const nextFiscalYear = Number(req.body?.targetFiscalYear || new Date().getFullYear() + 1);
        const equipment = getEquipment();
        const scrapOrders = readScrapOrdersLive();
        const created: BudgetReplacementDemand[] = [];

        // 1. Scan scrap orders not yet in replacement demand pool
        scrapOrders.forEach(order => {
          const exists = budgetStore.demands.some(
            d =>
              d.sourceScrapOrderId === order.id ||
              (order.equipmentId && d.sourceEquipmentId === order.equipmentId && d.status !== 'deferred')
          );
          if (exists) return;
          const dem: BudgetReplacementDemand = {
            id: `DEM-${nextFiscalYear}-S${Date.now().toString().slice(-4)}${created.length}`,
            targetFiscalYear: nextFiscalYear,
            source: 'scrap_deregistered',
            sourceEquipmentId: order.equipmentId,
            sourceEquipmentName: order.equipmentName,
            sourceAssetNo: order.assetNumber,
            sourceScrapOrderId: order.id,
            department: order.department,
            targetEquipmentName: `${order.equipmentName}（更新替代机型）`,
            targetCount: 1,
            estimatedBudget: Math.max(20000, Math.round(order.originalValue || 120000)),
            salvageOffsetAmount: Math.round(order.salvageAmount || 0),
            priority: order.isLedgerDeregistered ? 'critical' : 'high',
            reason: `报废单 ${order.applicationNo}（${order.isLedgerDeregistered ? '已销账' : '报废处置中'}），原值 ¥${(order.originalValue || 0).toLocaleString()}，自动回流至更新需求池。`,
            status: 'pending_budget',
            createdBy: user?.name || '系统智能扫描',
            createdAt: now,
            updatedAt: now
          };
          created.push(dem);
        });

        // 2. Scan top high-risk devices (exceeded budget >= 90% or overdue) up to 8 new items per scan
        let highRiskAdded = 0;
        for (const eq of equipment) {
          if (highRiskAdded >= 8) break;
          if (eq.status === '停用/报废') continue;
          const exists = budgetStore.demands.some(
            d => d.sourceEquipmentId === eq.id && d.status !== 'deferred'
          );
          if (exists) continue;
          const prof = calculateEquipmentBudgetProfile(eq);
          if (prof.warningLevel === 'exceeded' || prof.remainingYears <= 0) {
            const dem: BudgetReplacementDemand = {
              id: `DEM-${nextFiscalYear}-E${Date.now().toString().slice(-4)}${created.length}`,
              targetFiscalYear: nextFiscalYear,
              source: prof.warningLevel === 'exceeded' ? 'high_repair_ratio' : 'overdue_service',
              sourceEquipmentId: eq.id,
              sourceEquipmentName: eq.name,
              sourceAssetNo: eq.assetNo || eq.id,
              department: eq.department,
              targetEquipmentName: `${eq.name}（替换更新）`,
              targetCount: 1,
              estimatedBudget: Math.max(30000, Math.round(prof.purchasePrice)),
              salvageOffsetAmount: Math.round(prof.purchasePrice * 0.05),
              priority: prof.warningLevel === 'exceeded' ? 'high' : 'normal',
              reason:
                prof.warningLevel === 'exceeded'
                  ? `累计维保费用已达预算上限 ${prof.budgetExecutionRate}%（已服役 ${prof.serviceYears} 年），继续维修不具经济性，建议纳入预算更新。`
                  : `设备已服役 ${prof.serviceYears} 年（超标称寿命 ${prof.expectedLifespanYears} 年），建议纳入年度更新预算。`,
              status: 'pending_budget',
              createdBy: user?.name || '系统智能扫描',
              createdAt: now,
              updatedAt: now
            };
            created.push(dem);
            highRiskAdded += 1;
          }
        }

        if (created.length > 0) {
          budgetStore.demands = [...created, ...budgetStore.demands];
          saveBudgetStore();
        }

        res.json({ success: true, addedCount: created.length, data: created });
      } catch (err: any) {
        res.status(500).json({ success: false, error: err?.message || '扫描更新需求失败' });
      }
    }
  );

  // Allocate a replacement demand into an approved/draft budget pool or update status
  app.put(
    '/api/lifecycle/replacement-demands/:id',
    requireRbac(canReadLifecycleLoop, '更新设备更新需求池状态'),
    (req, res) => {
      try {
        const { id } = req.params;
        const idx = budgetStore.demands.findIndex(d => d.id === id);
        if (idx < 0) return res.status(404).json({ success: false, error: '未找到指定更新需求' });

        const prev = budgetStore.demands[idx];
        const body = req.body || {};
        const now = new Date().toISOString().slice(0, 16).replace('T', ' ');

        let linkedBudgetPoolId = body.linkedBudgetPoolId !== undefined ? body.linkedBudgetPoolId : prev.linkedBudgetPoolId;
        let linkedBudgetPoolName = prev.linkedBudgetPoolName;
        if (linkedBudgetPoolId) {
          const pool = budgetStore.pools.find(p => p.id === linkedBudgetPoolId);
          if (pool) {
            linkedBudgetPoolName = pool.name;
          }
        }

        const updated: BudgetReplacementDemand = {
          ...prev,
          status: body.status || prev.status,
          linkedBudgetPoolId,
          linkedBudgetPoolName,
          linkedApprovalId: body.linkedApprovalId !== undefined ? body.linkedApprovalId : prev.linkedApprovalId,
          estimatedBudget:
            body.estimatedBudget !== undefined && Number(body.estimatedBudget) > 0
              ? Math.round(Number(body.estimatedBudget))
              : prev.estimatedBudget,
          targetFiscalYear:
            body.targetFiscalYear !== undefined ? Number(body.targetFiscalYear) : prev.targetFiscalYear,
          updatedAt: now
        };

        budgetStore.demands[idx] = updated;
        saveBudgetStore();
        res.json({ success: true, data: updated });
      } catch (err: any) {
        res.status(500).json({ success: false, error: err?.message || '更新需求状态失败' });
      }
    }
  );

  // ==================== 4. 验收档案后端持久化与四步转固门禁 ====================
  app.get(
    '/api/lifecycle/acceptance/:equipmentId',
    requireRbac(canReadLifecycleLoop, '读取设备验收入库档案与门禁状态'),
    (req, res) => {
      try {
        const { equipmentId } = req.params;
        const persisted = acceptanceTrainingStore.acceptances[equipmentId] || null;
        const eq = getEquipment().find(e => e.id === equipmentId);
        let linkedContract: ProcurementContractRecord | null = null;
        let linkedInvoices: ProcurementInvoiceRecord[] = [];
        if (eq?.contractNo) {
          const contracts = readContractsLive();
          linkedContract = contracts.find(c => c.contractNo === eq.contractNo) || null;
          if (linkedContract) {
            linkedInvoices = readInvoicesLive().filter(inv => inv.contractId === linkedContract!.id);
          }
        }
        res.json({
          success: true,
          data: persisted,
          commissioningGate: eq?.commissioningGate || persisted?.gate || null,
          commissioningStatus: eq?.commissioningStatus || persisted?.gate?.status || null,
          linkedContract,
          linkedInvoices
        });
      } catch (err: any) {
        res.status(500).json({ success: false, error: err?.message || '读取验收档案失败' });
      }
    }
  );

  app.put(
    '/api/lifecycle/acceptance/:equipmentId',
    requireRbac(canOperateCommissioning, '保存设备验收入库档案'),
    (req, res) => {
      try {
        const user = extractRequestUser(req);
        const { equipmentId } = req.params;
        const dossier = req.body?.dossier as EquipmentAcceptanceDossier | undefined;
        if (!dossier || !dossier.acceptanceNo) {
          return res.status(400).json({ success: false, error: '验收档案内容不完整' });
        }

        const now = new Date().toISOString().slice(0, 16).replace('T', ' ');
        const eqList = [...getEquipment()];
        const eqIdx = eqList.findIndex(e => e.id === equipmentId);
        const prevRecord = acceptanceTrainingStore.acceptances[equipmentId];

        const gate: EquipmentCommissioningGate = req.body?.gate ||
          prevRecord?.gate ||
          eqList[eqIdx]?.commissioningGate || {
            status: 'commissioned',
            contractNo: dossier.contractNo,
            unboxingChecked: true,
            techTestPassed: true,
            trainingPassed: true,
            updatedAt: now
          };

        const persisted: PersistedAcceptanceRecord = {
          equipmentId,
          dossier,
          gate: { ...gate, updatedAt: now },
          updatedAt: now,
          updatedBy: user?.name || '医学装备科'
        };

        acceptanceTrainingStore.acceptances[equipmentId] = persisted;
        saveAcceptanceTrainingStore();

        if (eqIdx >= 0) {
          eqList[eqIdx] = {
            ...eqList[eqIdx],
            acceptanceDossier: dossier,
            commissioningGate: persisted.gate,
            commissioningStatus: persisted.gate.status
          };
          setEquipment(eqList);
        }

        res.json({ success: true, data: persisted });
      } catch (err: any) {
        res.status(500).json({ success: false, error: err?.message || '保存验收档案失败' });
      }
    }
  );

  // Execute formal Commissioning Gate step (unboxing -> tech_test -> training -> commission / rectification)
  app.post(
    '/api/lifecycle/acceptance/:equipmentId/gate',
    requireRbac(canOperateCommissioning, '推进设备验收与培训转固门禁'),
    (req, res) => {
      try {
        const user = extractRequestUser(req);
        const operatorName = String(user?.name || req.body?.operatorName || '医学装备科工程师');
        const { equipmentId } = req.params;
        const action = String(req.body?.action || '').trim();
        const now = new Date().toISOString().slice(0, 16).replace('T', ' ');
        const today = new Date().toISOString().slice(0, 10);

        const eqList = [...getEquipment()];
        const eqIdx = eqList.findIndex(e => e.id === equipmentId);
        if (eqIdx < 0) {
          return res.status(404).json({ success: false, error: '未找到对应设备台账记录' });
        }

        const eq = eqList[eqIdx];
        const prevRecord = acceptanceTrainingStore.acceptances[equipmentId];
        const currentGate: EquipmentCommissioningGate = {
          status: eq.commissioningStatus || prevRecord?.gate?.status || 'pending_acceptance',
          contractId: eq.commissioningGate?.contractId || prevRecord?.gate?.contractId,
          contractNo: eq.contractNo || eq.commissioningGate?.contractNo,
          unboxingChecked: Boolean(eq.commissioningGate?.unboxingChecked || prevRecord?.gate?.unboxingChecked),
          unboxingCheckedAt: eq.commissioningGate?.unboxingCheckedAt || prevRecord?.gate?.unboxingCheckedAt,
          unboxingCheckedBy: eq.commissioningGate?.unboxingCheckedBy || prevRecord?.gate?.unboxingCheckedBy,
          techTestPassed: Boolean(eq.commissioningGate?.techTestPassed || prevRecord?.gate?.techTestPassed),
          techTestPassedAt: eq.commissioningGate?.techTestPassedAt || prevRecord?.gate?.techTestPassedAt,
          techTestPassedBy: eq.commissioningGate?.techTestPassedBy || prevRecord?.gate?.techTestPassedBy,
          trainingPassed: Boolean(eq.commissioningGate?.trainingPassed || prevRecord?.gate?.trainingPassed),
          trainingPassedAt: eq.commissioningGate?.trainingPassedAt || prevRecord?.gate?.trainingPassedAt,
          trainingSessionId: eq.commissioningGate?.trainingSessionId || prevRecord?.gate?.trainingSessionId,
          commissionedAt: eq.commissioningGate?.commissionedAt || prevRecord?.gate?.commissionedAt,
          commissionedBy: eq.commissioningGate?.commissionedBy || prevRecord?.gate?.commissionedBy,
          rectificationNotes: eq.commissioningGate?.rectificationNotes || prevRecord?.gate?.rectificationNotes,
          paymentHoldFlag: eq.commissioningGate?.paymentHoldFlag || prevRecord?.gate?.paymentHoldFlag,
          updatedAt: now
        };

        let nextEquipmentStatus: EquipmentStatus = eq.status;
        let statusLogReason = '';
        let createdTrainingSession: HospitalTrainingSession | null = null;

        if (action === 'pass_unboxing') {
          currentGate.unboxingChecked = true;
          currentGate.unboxingCheckedAt = now;
          currentGate.unboxingCheckedBy = operatorName;
          currentGate.paymentHoldFlag = false;
          currentGate.status = currentGate.techTestPassed
            ? currentGate.trainingPassed
              ? 'trained_ready'
              : 'tech_tested'
            : 'unboxing_passed';
        } else if (action === 'pass_tech_test') {
          currentGate.unboxingChecked = true;
          currentGate.techTestPassed = true;
          currentGate.techTestPassedAt = now;
          currentGate.techTestPassedBy = operatorName;
          currentGate.paymentHoldFlag = false;
          currentGate.status = currentGate.trainingPassed ? 'trained_ready' : 'tech_tested';
        } else if (action === 'pass_training') {
          currentGate.trainingPassed = true;
          currentGate.trainingPassedAt = now;
          currentGate.status =
            currentGate.unboxingChecked && currentGate.techTestPassed ? 'trained_ready' : currentGate.status;

          // Automatically create/sync a formal onboarding training session in the Hospital Training Ledger
          const dossierTraining = (req.body?.dossier as EquipmentAcceptanceDossier | undefined)?.trainingRecord;
          const existingSession = acceptanceTrainingStore.trainingSessions.find(
            s => s.equipmentId === eq.id && s.sessionType === 'new_equipment_onboarding'
          );
          if (!existingSession) {
            const trainees = (dossierTraining?.trainees || []).map((t, i) => ({
              id: `ATT-${Date.now()}-${i}`,
              name: t.name,
              department: t.department || eq.department,
              role: t.role || '临床操作员',
              theoryScore: Number(t.theoryScore || t.score || 92),
              practicalScore: Number(t.practicalScore || t.score || 94),
              passed: true,
              certNo: `CERT-ONB-${today.slice(0, 4)}-${String(acceptanceTrainingStore.trainingSessions.length + 1).padStart(3, '0')}-${i + 1}`,
              certValidUntil: `${Number(today.slice(0, 4)) + 2}${today.slice(4)}`
            }));
            const finalAttendees =
              trainees.length > 0
                ? trainees
                : [
                    {
                      id: `ATT-${Date.now()}-0`,
                      name: `${eq.department}骨干医护`,
                      department: eq.department,
                      role: '科室设备专管员',
                      theoryScore: 95,
                      practicalScore: 96,
                      passed: true,
                      certNo: `CERT-ONB-${today.slice(0, 4)}-${Date.now().toString().slice(-4)}`,
                      certValidUntil: `${Number(today.slice(0, 4)) + 2}${today.slice(4)}`
                    }
                  ];

            createdTrainingSession = {
              id: `TRN-${today.slice(0, 4)}-${Date.now().toString().slice(-5)}`,
              sessionType: 'new_equipment_onboarding',
              title: `${eq.name} 新机验收入库岗前操作与安全培训`,
              equipmentId: eq.id,
              equipmentName: eq.name,
              equipmentModel: eq.model,
              department: eq.department,
              trainingDate: dossierTraining?.trainingDate || today,
              durationHours: Number(dossierTraining?.trainingHours || 4),
              location: dossierTraining?.trainingLocation || eq.usageLocation || eq.department,
              trainerName: dossierTraining?.trainerName || `${eq.manufacturer || '原厂'}临床应用专员`,
              trainerOrganization: dossierTraining?.trainerCompany || eq.manufacturer || '供货厂商',
              courseSummary:
                dossierTraining?.courseContent || '完成新机开箱安装、基本操作、参数设置及应急排障现场实操考核。',
              attendees: finalAttendees,
              passCount: finalAttendees.length,
              totalCount: finalAttendees.length,
              passRate: 100,
              status: 'completed',
              linkedAcceptanceNo: req.body?.dossier?.acceptanceNo,
              photoCount: dossierTraining?.photos?.length || 0,
              createdBy: operatorName,
              createdAt: now,
              updatedAt: now
            };
            acceptanceTrainingStore.trainingSessions = [
              createdTrainingSession,
              ...acceptanceTrainingStore.trainingSessions
            ];
            currentGate.trainingSessionId = createdTrainingSession.id;
          } else {
            currentGate.trainingSessionId = existingSession.id;
          }
        } else if (action === 'commission') {
          if (!currentGate.unboxingChecked || !currentGate.techTestPassed || !currentGate.trainingPassed) {
            return res.status(400).json({
              success: false,
              error: '转固门禁拦截：必须依次完成「开箱三证核验」「安装性能检测」「临床培训达标」三项前置门禁后方可正式转固启用！'
            });
          }
          currentGate.status = 'commissioned';
          currentGate.commissionedAt = now;
          currentGate.commissionedBy = operatorName;
          currentGate.paymentHoldFlag = false;
          nextEquipmentStatus = '正常运行';
          statusLogReason = `新机验收四步门禁全部合格（开箱/检测/培训/五方会签），正式转固启用（经办：${operatorName}）`;
        } else if (action === 'rectification') {
          const notes = String(req.body?.rectificationNotes || '验收存在不符合项，责令供货商限期整改并暂缓财务付款').trim();
          currentGate.status = 'rectification_required';
          currentGate.rectificationNotes = notes;
          currentGate.paymentHoldFlag = true;
          nextEquipmentStatus = '维护保养中';
          statusLogReason = `新机验收不合格/限期整改（已标记暂缓付款）：${notes}`;
        } else {
          return res.status(400).json({ success: false, error: '不支持的验收门禁操作类型' });
        }

        const nextDossier = (req.body?.dossier as EquipmentAcceptanceDossier | undefined) ||
          prevRecord?.dossier ||
          eq.acceptanceDossier;

        if (nextDossier) {
          acceptanceTrainingStore.acceptances[equipmentId] = {
            equipmentId,
            dossier: {
              ...nextDossier,
              finalAcceptanceConclusion:
                currentGate.status === 'rectification_required'
                  ? '附条件限期整改准用'
                  : '合格同意入库投用'
            },
            gate: currentGate,
            updatedAt: now,
            updatedBy: operatorName
          };
        }
        saveAcceptanceTrainingStore();

        const nextLogs = [...(eq.statusLogs || [])];
        if (statusLogReason) {
          nextLogs.unshift({
            id: `LOG-COMM-${Date.now()}`,
            equipmentId: eq.id,
            oldStatus: eq.status,
            newStatus: nextEquipmentStatus,
            reason: statusLogReason,
            operator: operatorName,
            timestamp: now
          });
        }

        const updatedEq: MedicalEquipment = {
          ...eq,
          status: nextEquipmentStatus,
          enableDate: currentGate.status === 'commissioned' ? today : eq.enableDate,
          commissioningStatus: currentGate.status,
          commissioningGate: currentGate,
          acceptanceDossier: acceptanceTrainingStore.acceptances[equipmentId]?.dossier || eq.acceptanceDossier,
          statusLogs: nextLogs
        };

        let inboundVoucher: import('../src/types/fixedAssetInboundTypes').FixedAssetInboundVoucher | null = null;
        if (action === 'commission' && onSyncInboundVoucherOnCommissioned) {
          inboundVoucher = onSyncInboundVoucherOnCommissioned(updatedEq, operatorName);
          if (inboundVoucher) {
            updatedEq.fixedAssetInboundVoucherNo = inboundVoucher.voucherNo;
            updatedEq.fixedAssetDecision = inboundVoucher.decision;
          }
        }

        eqList[eqIdx] = updatedEq;
        setEquipment(eqList);

        res.json({
          success: true,
          data: updatedEq,
          gate: currentGate,
          createdTrainingSession,
          inboundVoucher
        });
      } catch (err: any) {
        res.status(500).json({ success: false, error: err?.message || '推进验收转固门禁失败' });
      }
    }
  );

  // ==================== 5. 全院设备培训与持证上岗台账 ====================
  app.get(
    '/api/lifecycle/training-sessions',
    requireRbac(canReadLifecycleLoop, '查看全院设备培训与授权台账'),
    (_req, res) => {
      res.json({ success: true, data: acceptanceTrainingStore.trainingSessions });
    }
  );

  app.post(
    '/api/lifecycle/training-sessions',
    requireRbac(canWriteUsageOrTraining, '登记设备操作培训与考核记录'),
    (req, res) => {
      try {
        const user = extractRequestUser(req);
        const body = req.body || {};
        const title = String(body.title || '').trim();
        const rawSessionType = String(body.sessionType || 'annual_training').trim();
        const validTypes = new Set([
          'annual_training',
          'new_equipment_onboarding',
          'new_staff_onboarding',
          'special_cert_assessment',
          'refresher_training',
          'emergency_drill'
        ]);
        const sessionType = (validTypes.has(rawSessionType) ? rawSessionType : 'annual_training') as HospitalTrainingSession['sessionType'];
        const equipmentId = String(body.equipmentId || '').trim() || (sessionType === 'annual_training' || sessionType === 'emergency_drill' ? 'DEPT-ANNUAL' : '');
        if (!title || !equipmentId) {
          return res.status(400).json({ success: false, error: '培训主题与关联设备/范围必填' });
        }

        const eq = equipmentId !== 'DEPT-ANNUAL' ? getEquipment().find(e => e.id === equipmentId) : undefined;
        const now = new Date().toISOString().slice(0, 16).replace('T', ' ');
        const attendees = Array.isArray(body.attendees) ? body.attendees : [];
        const passCount = attendees.filter((a: any) => a.passed).length;
        const totalCount = attendees.length;

        const session: HospitalTrainingSession = {
          id: `TRN-${new Date().getFullYear()}-${Date.now().toString().slice(-5)}`,
          sessionType,
          title,
          equipmentId,
          equipmentName: String(
            body.equipmentName ||
              eq?.name ||
              (equipmentId === 'DEPT-ANNUAL' ? '科室在用全系列设备' : '医疗设备')
          ),
          equipmentModel: String(body.equipmentModel || eq?.model || (equipmentId === 'DEPT-ANNUAL' ? '全科年度计划' : '')),
          department: String(body.department || eq?.department || user?.departmentName || '临床科室'),
          trainingDate: String(body.trainingDate || new Date().toISOString().slice(0, 10)),
          durationHours: Math.max(0.5, Number(body.durationHours || 2)),
          location: String(body.location || `${eq?.department || '临床科室'}示教室`).trim(),
          trainerName: String(body.trainerName || user?.name || '医工培训师').trim(),
          trainerOrganization: String(body.trainerOrganization || '五莲县人民医院医学装备科').trim(),
          courseSummary: String(body.courseSummary || '设备规范操作、日常保养与安全注意事项培训及实操考核。').trim(),
          attendees,
          passCount,
          totalCount,
          passRate: totalCount > 0 ? Math.round((passCount / totalCount) * 100) : 100,
          status: 'completed',
          linkedAcceptanceNo: body.linkedAcceptanceNo,
          photoCount: Number(body.photoCount || 0),
          createdBy: user?.name || '经办人',
          createdAt: now,
          updatedAt: now
        };

        acceptanceTrainingStore.trainingSessions = [session, ...acceptanceTrainingStore.trainingSessions];
        saveAcceptanceTrainingStore();
        res.json({ success: true, data: session });
      } catch (err: any) {
        res.status(500).json({ success: false, error: err?.message || '保存培训记录失败' });
      }
    }
  );

  // ==================== 6. 临床使用与开机运行登记 ====================
  app.get(
    '/api/lifecycle/usage-logs',
    requireRbac(canReadLifecycleLoop, '查看设备临床使用与开机运行记录'),
    (req, res) => {
      const equipmentId = typeof req.query.equipmentId === 'string' ? req.query.equipmentId.trim() : '';
      const list = equipmentId
        ? usageLogsStore.filter(l => l.equipmentId === equipmentId)
        : usageLogsStore;
      res.json({
        success: true,
        data: list,
        summaries: computeUsageSummaries()
      });
    }
  );

  app.post(
    '/api/lifecycle/usage-logs',
    requireRbac(canWriteUsageOrTraining, '登记设备临床使用与开机自检记录'),
    (req, res) => {
      try {
        const user = extractRequestUser(req);
        const body = req.body || {};
        const equipmentId = String(body.equipmentId || '').trim();
        if (!equipmentId) {
          return res.status(400).json({ success: false, error: '请选择关联设备' });
        }
        const eq = getEquipment().find(e => e.id === equipmentId);
        const now = new Date().toISOString().slice(0, 16).replace('T', ' ');
        const log: EquipmentUsageLog = {
          id: `USE-${new Date().getFullYear()}-${Date.now().toString().slice(-6)}`,
          equipmentId,
          equipmentName: String(body.equipmentName || eq?.name || '医疗设备'),
          equipmentModel: String(body.equipmentModel || eq?.model || ''),
          department: String(body.department || eq?.department || user?.departmentName || '临床科室'),
          logDate: String(body.logDate || new Date().toISOString().slice(0, 10)),
          shift: ['白班', '夜班', '全天汇总'].includes(body.shift) ? body.shift : '全天汇总',
          operatorName: String(body.operatorName || user?.name || '临床操作员').trim(),
          preUseCheckPassed: body.preUseCheckPassed !== false,
          runHours: Math.max(0, Math.min(24, Number(body.runHours || 0))),
          examCount: Math.max(0, Math.round(Number(body.examCount || 0))),
          actualRevenue: Math.max(0, Math.round(Number(body.actualRevenue || 0))),
          downtimeMinutes: Math.max(0, Math.round(Number(body.downtimeMinutes || 0))),
          abnormalNote: String(body.abnormalNote || '').trim(),
          source: ['manual', 'qr_scan', 'his_pacs_sync'].includes(body.source) ? body.source : 'manual',
          createdAt: now
        };

        usageLogsStore = [log, ...usageLogsStore];
        saveUsageLogsStore();
        res.json({ success: true, data: log, summaries: computeUsageSummaries() });
      } catch (err: any) {
        res.status(500).json({ success: false, error: err?.message || '保存使用记录失败' });
      }
    }
  );

  // ==================== 7. 单机全生命周期十环全景档案聚合 ====================
  app.get(
    '/api/lifecycle/equipment/:equipmentId/dossier',
    requireRbac(canReadLifecycleLoop, '查看单台设备全生命周期十环全景档案'),
    (req, res) => {
      try {
        const equipmentId = String(req.params.equipmentId || '').trim();
        const eq = getEquipment().find(e => e.id === equipmentId);
        if (!eq) {
          return res.status(404).json({ success: false, error: '未找到指定设备档案' });
        }

        const now = new Date().toISOString().slice(0, 16).replace('T', ' ');
        const approvals = getApprovals();
        const contracts = readContractsLive();
        const invoices = readInvoicesLive();
        const scrapOrders = readScrapOrdersLive();
        const workOrders = getWorkOrders();
        const enrichedPools = computeEnrichedBudgetPools();

        // 读取固定资产入库单存储
        const faStore = readJsonSafe<{ vouchers?: import('../src/types/fixedAssetInboundTypes').FixedAssetInboundVoucher[] }>(
          path.join(dataDir, 'fixed_asset_inbound_store.json'),
          { vouchers: [] }
        );
        const faVouchers = Array.isArray(faStore.vouchers) ? faStore.vouchers : [];

        // 1) 匹配采购合同与发票
        const matchedContract =
          contracts.find(
            c =>
              (eq.contractNo && c.contractNo === eq.contractNo) ||
              (Array.isArray(c.intakedEquipmentIds) && c.intakedEquipmentIds.includes(eq.id))
          ) || null;

        const matchedInvoices = matchedContract
          ? invoices.filter(
              inv =>
                inv.contractId === matchedContract.id ||
                (matchedContract.contractNo && inv.contractNo === matchedContract.contractNo)
            )
          : [];
        const invoicedAmount = matchedInvoices.reduce((s, inv) => s + (Number(inv.totalAmount) || 0), 0);

        // 2) 匹配采购立项/论证审批单
        const matchedApproval =
          approvals.find(a => {
            if (a.type !== 'procurement_increase') return false;
            if (matchedContract?.approvalDocNo && (a.id === matchedContract.approvalDocNo || a.title.includes(matchedContract.approvalDocNo))) {
              return true;
            }
            if (a.equipmentId === eq.id) return true;
            if (
              a.applicantDepartment === eq.department &&
              a.targetEquipmentName &&
              (eq.name.includes(a.targetEquipmentName) || a.targetEquipmentName.includes(eq.name))
            ) {
              return true;
            }
            return false;
          }) || null;

        // 3) 匹配年度预算池
        const matchedBudgetPool =
          (matchedApproval?.budgetPoolId
            ? enrichedPools.find(p => p.id === matchedApproval.budgetPoolId)
            : null) ||
          enrichedPools.find(
            p =>
              p.category === 'equipment_purchase' &&
              (p.department === eq.department || p.department === '全院统筹')
          ) ||
          null;

        // 4) 四步验收转固门禁
        const persistedAcc = acceptanceTrainingStore.acceptances[eq.id];
        const gate = persistedAcc?.gate || eq.commissioningGate || null;
        const acceptanceNo = persistedAcc?.dossier?.acceptanceNo || eq.acceptanceDossier?.acceptanceNo || null;

        // 5) 固定资产入库与财务建卡
        const matchedFaVoucher =
          faVouchers.find(
            v =>
              v.equipmentId === eq.id ||
              (eq.fixedAssetInboundVoucherNo && v.voucherNo === eq.fixedAssetInboundVoucherNo)
          ) || null;

        // 6) 临床培训与上岗授权
        const matchedTrainingSessions = acceptanceTrainingStore.trainingSessions.filter(
          s =>
            s.equipmentId === eq.id ||
            (s.department === eq.department &&
              (s.equipmentName === eq.name || eq.name.includes(s.equipmentName) || s.equipmentName.includes(eq.name)))
        );
        const totalTrainedCount = matchedTrainingSessions.reduce((s, t) => s + (t.totalCount || 0), 0);
        const totalPassCount = matchedTrainingSessions.reduce((s, t) => s + (t.passCount || 0), 0);
        const trainingPassRate = totalTrainedCount > 0 ? Math.round((totalPassCount / totalTrainedCount) * 100) : 0;
        const authorizedStaffMap = new Map<string, { name: string; department: string; certNo?: string; certValidUntil?: string }>();
        matchedTrainingSessions.forEach(s => {
          (s.attendees || []).forEach(att => {
            if (att.passed && att.name) {
              authorizedStaffMap.set(`${att.name}-${att.department}`, {
                name: att.name,
                department: att.department,
                certNo: att.certNo,
                certValidUntil: att.certValidUntil
              });
            }
          });
        });
        const authorizedStaff = Array.from(authorizedStaffMap.values());

        // 7) 临床使用与开机自检
        const matchedUsageLogs = usageLogsStore.filter(u => u.equipmentId === eq.id);
        const totalRunHours = Number(matchedUsageLogs.reduce((s, u) => s + (Number(u.runHours) || 0), 0).toFixed(1));
        const totalExamCount = matchedUsageLogs.reduce((s, u) => s + (Number(u.examCount) || 0), 0);
        const totalRevenue = matchedUsageLogs.reduce((s, u) => s + (Number(u.actualRevenue) || 0), 0);
        const preUsePassed = matchedUsageLogs.filter(u => u.preUseCheckPassed).length;
        const preUsePassRate = matchedUsageLogs.length > 0 ? Math.round((preUsePassed / matchedUsageLogs.length) * 100) : 0;
        const sortedUsage = [...matchedUsageLogs].sort((a, b) => b.logDate.localeCompare(a.logDate));

        // 8) 预防性维护与法定计量
        const purchasePrice = Number(eq.purchasePrice || 0);
        const todayStr = new Date().toISOString().slice(0, 10);
        const isWarrantyActive = Boolean(eq.warrantyUntil && eq.warrantyUntil >= todayStr);
        const isCalOverdue = Boolean(eq.nextCalibrationDate && eq.nextCalibrationDate < todayStr);

        // 9) 维修履历与 TCO
        const matchedWorkOrders = workOrders.filter(w => w.equipmentId === eq.id);
        const repairRecords = eq.repairRecords || [];
        const budgetProfile = calculateEquipmentBudgetProfile(eq);
        const totalRepairCost = Math.round(budgetProfile.totalMaintenanceCost);
        const repairToPriceRatioPct =
          purchasePrice > 0 ? Number(((totalRepairCost / purchasePrice) * 100).toFixed(1)) : 0;
        const isHighRepairWarning = repairToPriceRatioPct >= 40;
        const isScrapThresholdExceeded = repairToPriceRatioPct >= 50;

        // 10) 报废处置与下期更新预算回流
        const SCRAP_STAGE_LABELS: Record<string, string> = {
          draft_application: '科室报废申请',
          technical_appraisal: '医工技术鉴定',
          expert_committee_review: '专家联审',
          environmental_safety_clearance: '环保安全核准',
          fiscal_approval: '财政卫健批复',
          disposal_auction_destruction: '残值拍卖/销毁',
          ledger_deregistered: '台账已销账归档'
        };
        const matchedScrapOrder =
          scrapOrders.find(
            s => s.equipmentId === eq.id || (eq.assetNo && s.assetNumber && s.assetNumber === eq.assetNo)
          ) || null;
        const matchedReplacementDemand =
          budgetStore.demands.find(
            d =>
              d.sourceEquipmentId === eq.id ||
              (matchedScrapOrder && d.sourceScrapOrderId === matchedScrapOrder.id)
          ) || null;

        // 组装 10 环闭环矩阵
        const stages: import('../src/types/lifecycleLoopTypes').EquipmentLifecycleDossierStage[] = [
          {
            stepNo: 1,
            key: 'budget',
            label: '年度预算归口',
            state: matchedBudgetPool ? 'completed' : 'pending',
            stateLabel: matchedBudgetPool ? '已归口预算池' : '历史存量/未挂接',
            headline: matchedBudgetPool ? matchedBudgetPool.name : '未挂接年度预算池',
            summary: matchedBudgetPool
              ? `${matchedBudgetPool.fiscalYear}年核定 ¥${(matchedBudgetPool.allocatedAmount / 10000).toFixed(1)}万 · 执行率 ${matchedBudgetPool.executionRate}%`
              : '历史存量设备或线下立项，未绑定线上年度预算池',
            docRef: matchedBudgetPool?.id,
            dateLabel: matchedBudgetPool ? `${matchedBudgetPool.fiscalYear} 年度` : undefined
          },
          {
            stepNo: 2,
            key: 'approval',
            label: '申购论证审批',
            state: matchedApproval
              ? matchedApproval.status === 'approved' || matchedApproval.status === 'archived'
                ? 'completed'
                : matchedApproval.status === 'rejected'
                ? 'warning'
                : 'in_progress'
              : eq.purchaseDate
              ? 'completed'
              : 'pending',
            stateLabel: matchedApproval
              ? matchedApproval.status === 'approved' || matchedApproval.status === 'archived'
                ? '审批已通过'
                : matchedApproval.status === 'rejected'
                ? '审批已驳回'
                : '审批论证中'
              : eq.purchaseDate
              ? '历史线下已批'
              : '未关联审批单',
            headline: matchedApproval ? matchedApproval.title : '历史立项建账设备',
            summary: matchedApproval
              ? `申请人 ${matchedApproval.applicantName} · 预估 ¥${(matchedApproval.estimatedBudget || purchasePrice).toLocaleString()}`
              : `购置日期 ${eq.purchaseDate || '-'} · 原值 ¥${purchasePrice.toLocaleString()}`,
            docRef: matchedApproval?.id || matchedContract?.approvalDocNo,
            dateLabel: matchedApproval?.createdAt || eq.purchaseDate
          },
          {
            stepNo: 3,
            key: 'contract_invoice',
            label: '合同与发票核销',
            state: matchedContract
              ? matchedInvoices.length > 0
                ? 'completed'
                : 'in_progress'
              : 'pending',
            stateLabel: matchedContract
              ? matchedInvoices.length > 0
                ? `已核销 ${matchedInvoices.length} 张发票`
                : '已签合同待开票'
              : '未关联合同',
            headline: matchedContract ? matchedContract.contractNo : '未绑定采购合同档案',
            summary: matchedContract
              ? `乙方 ${matchedContract.vendorName} · 合同 ¥${matchedContract.totalAmount.toLocaleString()} · 发票 ¥${invoicedAmount.toLocaleString()}`
              : `供应商 ${eq.supplier || eq.manufacturer || '-'} · 可在合同发票模块补录关联`,
            docRef: matchedContract?.contractNo,
            dateLabel: matchedContract?.signedDate || eq.purchaseDate
          },
          {
            stepNo: 4,
            key: 'acceptance_gate',
            label: '四步验收转固',
            state:
              gate?.status === 'rectification_required'
                ? 'warning'
                : gate?.status === 'commissioned' || (!gate && Boolean(eq.enableDate))
                ? 'completed'
                : gate
                ? 'in_progress'
                : 'pending',
            stateLabel:
              gate?.status === 'rectification_required'
                ? '限期整改中'
                : gate?.status === 'commissioned'
                ? '五方会签已转固'
                : gate
                ? '验收门禁进行中'
                : eq.enableDate
                ? '已投用（历史验收）'
                : '待验收建档',
            headline: acceptanceNo ? `验收单 ${acceptanceNo}` : '医疗设备安装调试综合验收',
            summary: gate
              ? `开箱:${gate.unboxingChecked ? '合格' : '待检'} · 技检:${gate.techTestPassed ? '合格' : '待检'} · 培训:${gate.trainingPassed ? '合格' : '待检'}`
              : `启用日期 ${eq.enableDate || '待定'} · 点击下方可调阅/签署纸质验收档案`,
            docRef: acceptanceNo || undefined,
            dateLabel: gate?.commissionedAt || eq.enableDate
          },
          {
            stepNo: 5,
            key: 'fixed_asset_inbound',
            label: '固定资产入库与财务建卡',
            state: matchedFaVoucher
              ? matchedFaVoucher.inboundStatus === 'accounted' || matchedFaVoucher.inboundStatus === 'not_applicable'
                ? 'completed'
                : matchedFaVoucher.inboundStatus === 'rejected'
                ? 'warning'
                : 'in_progress'
              : eq.financeAssetCardNo
              ? 'completed'
              : 'pending',
            stateLabel: matchedFaVoucher
              ? matchedFaVoucher.inboundStatus === 'accounted'
                ? '财务已正式建卡'
                : matchedFaVoucher.inboundStatus === 'ready_for_erp'
                ? '待财务建卡入账'
                : matchedFaVoucher.inboundStatus === 'pushed'
                ? '已推送ERP待回写'
                : matchedFaVoucher.inboundStatus === 'rejected'
                ? '财务退回补正'
                : matchedFaVoucher.inboundStatus === 'not_applicable'
                ? '非固资分流归档'
                : '待五方验收转固'
              : eq.financeAssetCardNo
              ? '已回写财务卡片'
              : '待生成固资入库单',
            headline: matchedFaVoucher
              ? `${matchedFaVoucher.voucherNo} · ${matchedFaVoucher.decisionLabel}`
              : eq.financeAssetCardNo
              ? `国资卡片 ${eq.financeAssetCardNo}`
              : '尚未生成标准固定资产入库单',
            summary: matchedFaVoucher
              ? `国标 ${matchedFaVoucher.gbCategoryCode} (${matchedFaVoucher.depreciationYears}年)${
                  matchedFaVoucher.financeAssetCardNo
                    ? ` · 卡片号 ${matchedFaVoucher.financeAssetCardNo} · 凭证 ${matchedFaVoucher.accountingVoucherNo || '-'}`
                    : ' · 待财务系统建卡回写'
                }`
              : `资产原值 ¥${purchasePrice.toLocaleString()} · 可直接一键补建固定资产入库判定单`,
            docRef: matchedFaVoucher?.financeAssetCardNo || matchedFaVoucher?.voucherNo || eq.financeAssetCardNo,
            dateLabel: matchedFaVoucher?.accountedAt || matchedFaVoucher?.updatedAt
          },
          {
            stepNo: 6,
            key: 'training_auth',
            label: '临床培训与上岗授权',
            state: matchedTrainingSessions.length > 0 ? 'completed' : 'pending',
            stateLabel:
              matchedTrainingSessions.length > 0
                ? `${authorizedStaff.length} 人持证授权`
                : '待登记培训',
            headline:
              matchedTrainingSessions.length > 0
                ? `累计 ${matchedTrainingSessions.length} 场考核 · 合格率 ${trainingPassRate}%`
                : '暂无关联临床操作培训记录',
            summary:
              authorizedStaff.length > 0
                ? `已授权：${authorizedStaff
                    .slice(0, 4)
                    .map(s => s.name)
                    .join('、')}${authorizedStaff.length > 4 ? ` 等 ${authorizedStaff.length} 人` : ''}`
                : '建议在「使用运行与培训授权」补录岗前操作考核签到记录',
            dateLabel: matchedTrainingSessions[0]?.trainingDate
          },
          {
            stepNo: 7,
            key: 'clinical_usage',
            label: '临床使用与开机自检',
            state:
              matchedUsageLogs.length > 0
                ? preUsePassRate < 90
                  ? 'warning'
                  : 'completed'
                : 'pending',
            stateLabel:
              matchedUsageLogs.length > 0
                ? `${matchedUsageLogs.length} 次开机登记`
                : '暂无开机日志',
            headline:
              matchedUsageLogs.length > 0
                ? `运行 ${totalRunHours} 小时 · 服务 ${totalExamCount} 人次`
                : '尚未采集临床开机运行日志',
            summary:
              matchedUsageLogs.length > 0
                ? `开机前自检合格率 ${preUsePassRate}% · 关联产出 ¥${totalRevenue.toLocaleString()}`
                : '可通过「使用运行与培训授权」或扫码登记每日开机与自检情况',
            dateLabel: sortedUsage[0]?.logDate
          },
          {
            stepNo: 8,
            key: 'pm_metrology',
            label: '计量校准与预防维护',
            state: isCalOverdue ? 'warning' : 'completed',
            stateLabel: isCalOverdue ? '计量超期预警' : isWarrantyActive ? '质保期内正常' : '常规运维中',
            headline: eq.nextCalibrationDate
              ? `下次校准 ${eq.nextCalibrationDate}`
              : '常规周期巡检与 PM 维护',
            summary: `质保截止 ${eq.warrantyUntil || '已出保'} · 最近校准：${eq.lastCalibrationDate || '按年度周期执行'}`,
            dateLabel: eq.lastCalibrationDate || eq.warrantyUntil
          },
          {
            stepNo: 9,
            key: 'repair_tco',
            label: '维修工单与 TCO 占比',
            state: isScrapThresholdExceeded
              ? 'warning'
              : isHighRepairWarning
              ? 'warning'
              : 'completed',
            stateLabel: isScrapThresholdExceeded
              ? `超报废红线 (${repairToPriceRatioPct}%)`
              : isHighRepairWarning
              ? `高耗预警 (${repairToPriceRatioPct}%)`
              : `维保可控 (${repairToPriceRatioPct}%)`,
            headline: `累计维修 ¥${totalRepairCost.toLocaleString()}（${Math.max(matchedWorkOrders.length, repairRecords.length)} 次）`,
            summary: `占资产原值 ${repairToPriceRatioPct}%${
              isHighRepairWarning ? ' · 已超 40% 换新评估阈值，建议纳入下期更新预算' : ' · 处于经济服役区间'
            }`,
            dateLabel: matchedWorkOrders[0]?.reportTime || repairRecords[0]?.faultDate
          },
          {
            stepNo: 10,
            key: 'scrap_loopback',
            label: '报废处置与预算回流',
            state: matchedReplacementDemand
              ? 'completed'
              : matchedScrapOrder
              ? 'in_progress'
              : eq.status === '停用/报废' || isScrapThresholdExceeded
              ? 'warning'
              : 'not_applicable',
            stateLabel: matchedReplacementDemand
              ? '已回流下期预算'
              : matchedScrapOrder
              ? `报废流程：${SCRAP_STAGE_LABELS[matchedScrapOrder.stage] || matchedScrapOrder.stage}`
              : eq.status === '停用/报废'
              ? '已停用待销账回流'
              : isScrapThresholdExceeded
              ? '建议启动换新评估'
              : '在役服役期',
            headline: matchedReplacementDemand
              ? `更新需求 ${matchedReplacementDemand.id} (${matchedReplacementDemand.targetFiscalYear}年)`
              : matchedScrapOrder
              ? `报废鉴定单 ${matchedScrapOrder.id}`
              : '设备仍在正常服役周期内',
            summary: matchedReplacementDemand
              ? `预估替换预算 ¥${matchedReplacementDemand.estimatedBudget.toLocaleString()} · ${
                  matchedReplacementDemand.linkedApprovalId
                    ? `已发起新申购 ${matchedReplacementDemand.linkedApprovalId}`
                    : matchedReplacementDemand.linkedBudgetPoolName || '待挂接年度预算池'
                }`
              : matchedScrapOrder
              ? `报废原因：${matchedScrapOrder.scrapReasonDetail}`
              : '达到超期/高耗/报废条件时自动触发更新需求并回流至下期年度预算',
            docRef: matchedReplacementDemand?.id || matchedScrapOrder?.id,
            dateLabel: matchedReplacementDemand?.createdAt || matchedScrapOrder?.createdAt
          }
        ];

        const applicableStages = stages.filter(s => s.state !== 'not_applicable');
        const completedStageCount = applicableStages.filter(s => s.state === 'completed').length;
        const closureScorePct =
          applicableStages.length > 0
            ? Math.round((completedStageCount / applicableStages.length) * 100)
            : 100;

        // 判定当前所处阶段与下一步建议动作
        const nextRecommendations: import('../src/types/lifecycleLoopTypes').EquipmentLifecycleDossierPayload['nextRecommendations'] = [];

        if (gate && gate.status !== 'commissioned') {
          nextRecommendations.push({
            id: 'rec-acceptance',
            priority: 'high',
            title: '完成四步验收转固门禁',
            detail: '该设备处于待验收转固门禁状态，需依次完成开箱清点、性能检测、临床培训考核与五方签字放行。',
            actionType: 'open_acceptance'
          });
        }
        if (!matchedFaVoucher && purchasePrice > 0) {
          nextRecommendations.push({
            id: 'rec-fa-voucher',
            priority: 'high',
            title: '补建标准固定资产入库判定单',
            detail: '系统尚未为该设备生成标准固定资产入库单，可一键执行《政府会计制度》判定并同步至财务 ERP 队列。',
            actionType: 'create_inbound_voucher'
          });
        }
        if ((isHighRepairWarning || eq.status === '停用/报废') && !matchedReplacementDemand) {
          nextRecommendations.push({
            id: 'rec-replacement-demand',
            priority: isScrapThresholdExceeded ? 'high' : 'medium',
            title: '纳入下期年度设备更新预算需求池',
            detail: `当前维保累计占比 ${repairToPriceRatioPct}% 或已停用报废，建议直接回流生成下年度更新需求单，打通「报废/高耗 → 预算 → 再申购」闭环。`,
            actionType: 'create_replacement_demand'
          });
        }
        if (nextRecommendations.length === 0) {
          nextRecommendations.push({
            id: 'rec-healthy',
            priority: 'normal',
            title: '全生命周期核心闭环运行良好',
            detail: '建议持续做好日常开机自检登记、周期计量校准与预防性维护记录。',
            actionType: 'info'
          });
        }

        const currentPhaseLabel =
          matchedScrapOrder || eq.status === '停用/报废'
            ? '报废处置与预算回流期'
            : gate && gate.status !== 'commissioned'
            ? '到货安装与五方验收转固期'
            : matchedFaVoucher && matchedFaVoucher.inboundStatus === 'ready_for_erp'
            ? '待财务建卡入账期'
            : isHighRepairWarning
            ? '高耗老旧换新评估期'
            : '临床在役运维与质控期';

        const payload: import('../src/types/lifecycleLoopTypes').EquipmentLifecycleDossierPayload = {
          equipmentId: eq.id,
          equipmentName: eq.name,
          assetNo: eq.assetNo || eq.id,
          department: eq.department,
          purchasePrice,
          status: eq.status,
          generatedAt: now,
          completedStageCount,
          totalStageCount: applicableStages.length,
          closureScorePct,
          currentPhaseLabel,
          nextRecommendations,
          stages,
          linkedRecords: {
            budgetPool: matchedBudgetPool
              ? {
                  id: matchedBudgetPool.id,
                  fiscalYear: matchedBudgetPool.fiscalYear,
                  name: matchedBudgetPool.name,
                  allocatedAmount: matchedBudgetPool.allocatedAmount,
                  remainingAmount: matchedBudgetPool.remainingAmount,
                  executionRate: matchedBudgetPool.executionRate
                }
              : null,
            approval: matchedApproval
              ? {
                  id: matchedApproval.id,
                  title: matchedApproval.title,
                  status: matchedApproval.status,
                  applicantName: matchedApproval.applicantName,
                  createdAt: matchedApproval.createdAt,
                  estimatedBudget: matchedApproval.estimatedBudget
                }
              : null,
            contract: matchedContract
              ? {
                  id: matchedContract.id,
                  contractNo: matchedContract.contractNo,
                  contractName: matchedContract.contractName,
                  vendorName: matchedContract.vendorName,
                  totalAmount: matchedContract.totalAmount,
                  invoiceCount: matchedInvoices.length,
                  invoicedAmount
                }
              : null,
            invoices: matchedInvoices.map(inv => ({
              id: inv.id,
              invoiceNumber: inv.invoiceNumber,
              invoiceDate: inv.invoiceDate,
              totalAmount: inv.totalAmount,
              paymentStatus: inv.paymentStatus,
              paymentVoucherNo: inv.paymentVoucherNo
            })),
            commissioningGate: gate,
            acceptanceNo,
            fixedAssetVoucher: matchedFaVoucher
              ? {
                  id: matchedFaVoucher.id,
                  voucherNo: matchedFaVoucher.voucherNo,
                  decision: matchedFaVoucher.decision,
                  decisionLabel: matchedFaVoucher.decisionLabel,
                  shouldCreateFixedAssetCard: matchedFaVoucher.shouldCreateFixedAssetCard,
                  gbCategoryCode: matchedFaVoucher.gbCategoryCode,
                  gbCategoryName: matchedFaVoucher.gbCategoryName,
                  depreciationYears: matchedFaVoucher.depreciationYears,
                  inboundStatus: matchedFaVoucher.inboundStatus,
                  financeAssetCardNo: matchedFaVoucher.financeAssetCardNo,
                  accountingVoucherNo: matchedFaVoucher.accountingVoucherNo,
                  accountedAt: matchedFaVoucher.accountedAt
                }
              : null,
            training: {
              sessionCount: matchedTrainingSessions.length,
              totalTrainedCount,
              passCount: totalPassCount,
              passRate: trainingPassRate,
              authorizedStaff,
              latestSessionDate: matchedTrainingSessions[0]?.trainingDate
            },
            usage: {
              logCount: matchedUsageLogs.length,
              totalRunHours,
              totalExamCount,
              totalRevenue,
              preUsePassRate,
              lastUsedDate: sortedUsage[0]?.logDate,
              recentLogs: sortedUsage.slice(0, 5).map(u => ({
                id: u.id,
                logDate: u.logDate,
                shift: u.shift,
                operatorName: u.operatorName,
                runHours: u.runHours,
                examCount: u.examCount,
                preUseCheckPassed: u.preUseCheckPassed
              }))
            },
            repairTco: {
              workOrderCount: matchedWorkOrders.length,
              recordCount: repairRecords.length,
              totalRepairCost,
              repairToPriceRatioPct,
              isHighRepairWarning,
              isScrapThresholdExceeded
            },
            scrapOrder: matchedScrapOrder
              ? {
                  id: matchedScrapOrder.id,
                  status: SCRAP_STAGE_LABELS[matchedScrapOrder.stage] || matchedScrapOrder.stage,
                  reason: matchedScrapOrder.scrapReasonDetail,
                  createdAt: matchedScrapOrder.createdAt,
                  salvageValue: matchedScrapOrder.salvageAmount
                }
              : null,
            replacementDemand: matchedReplacementDemand
              ? {
                  id: matchedReplacementDemand.id,
                  targetFiscalYear: matchedReplacementDemand.targetFiscalYear,
                  status: matchedReplacementDemand.status,
                  estimatedBudget: matchedReplacementDemand.estimatedBudget,
                  linkedBudgetPoolName: matchedReplacementDemand.linkedBudgetPoolName,
                  linkedApprovalId: matchedReplacementDemand.linkedApprovalId
                }
              : null
          }
        };

        res.json({ success: true, data: payload });
      } catch (err: any) {
        res.status(500).json({ success: false, error: err?.message || '聚合单机全生命周期档案失败' });
      }
    }
  );

  // ==================== 8. 全院风险与到期预警聚合中心 ====================
  app.get(
    '/api/lifecycle/risk-todos',
    requireRbac(canReadLifecycleLoop, '查询全院设备风险与到期预警待办中心'),
    (_req, res) => {
      try {
        const now = new Date();
        const nowMs = now.getTime();
        const dayMs = 24 * 60 * 60 * 1000;
        const parseDateDaysDelta = (dateStr?: string): number | null => {
          if (!dateStr) return null;
          const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(dateStr).trim());
          if (!m) return null;
          const dt = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
          if (Number.isNaN(dt.getTime())) return null;
          return Math.ceil((dt.getTime() - nowMs) / dayMs);
        };

        type RiskItem = {
          id: string;
          category:
            | 'warranty_expiring'
            | 'calibration_overdue'
            | 'training_cert_expiring'
            | 'commissioning_pending'
            | 'fixed_asset_pending_erp'
            | 'high_repair_ratio'
            | 'spare_part_low_stock'
            | 'maint_contract_expiring'
            | 'large_permit_expiring'
            | 'license_expiring';
          categoryLabel: string;
          severity: 'critical' | 'warning' | 'info';
          title: string;
          subtitle: string;
          department: string;
          dueDate?: string;
          daysDelta?: number;
          metricText?: string;
          targetTab: string;
          actionLabel: string;
        };

        const items: RiskItem[] = [];
        const activeEquipment = getEquipment().filter(eq => eq.status !== '停用/报废');

        // 1) 质保临期/过保 + 2) 法定计量超期/临期 + 4) 待验收转固 + 6) 高维保占比 (>40%)
        for (const eq of activeEquipment) {
          // 1. 质保临期 (60天内)
          const warrantyDays = parseDateDaysDelta(eq.warrantyUntil);
          if (warrantyDays !== null && warrantyDays >= 0 && warrantyDays <= 60) {
            items.push({
              id: `RISK-WARR-${eq.id}`,
              category: 'warranty_expiring',
              categoryLabel: '质保到期与临期',
              severity: warrantyDays <= 15 ? 'warning' : 'info',
              title: `${eq.name}（${eq.assetNo || eq.id}）质保即将到期`,
              subtitle: `型号 ${eq.model || '-'} · 供应商 ${eq.supplier || eq.manufacturer || '未登记'}，建议提前评估续保方案`,
              department: eq.department || '未分配科室',
              dueDate: String(eq.warrantyUntil).slice(0, 10),
              daysDelta: warrantyDays,
              metricText: `剩余 ${warrantyDays} 天`,
              targetTab: 'ledger',
              actionLabel: '查看台账'
            });
          }

          // 2. 法定计量/周期保养超期或30天内到期
          const calDate = (eq as any).nextCalibrationDate || eq.nextMaintenanceDate;
          const calDays = parseDateDaysDelta(calDate);
          if (calDays !== null && calDays <= 30) {
            const isForced =
              eq.calibration === 'Yes' ||
              eq.calibrationType === '强检(国家免费)' ||
              eq.calibrationType === '强检类';
            items.push({
              id: `RISK-CAL-${eq.id}`,
              category: 'calibration_overdue',
              categoryLabel: '强检/计量超期与临期',
              severity: calDays < 0 ? 'critical' : isForced ? 'warning' : 'info',
              title: `${eq.name}（${eq.assetNo || eq.id}）${calDays < 0 ? '计量/保养已超期' : '即将到期检定'}`,
              subtitle: `${isForced ? '强制检定设备' : '周期质控/保养'} · 序列号 ${eq.sn || '-'}`,
              department: eq.department || '未分配科室',
              dueDate: String(calDate).slice(0, 10),
              daysDelta: calDays,
              metricText: calDays < 0 ? `已超期 ${Math.abs(calDays)} 天` : `剩余 ${calDays} 天`,
              targetTab: 'maintenance',
              actionLabel: '前往检定'
            });
          }

          // 4. 新采购到货待四步验收转固或限期整改中
          const persistedGate = acceptanceTrainingStore.acceptances[eq.id]?.gate;
          const commStatus = persistedGate?.status || eq.commissioningStatus;
          if (commStatus === 'pending_acceptance' || commStatus === 'rectification_required') {
            items.push({
              id: `RISK-COMM-${eq.id}`,
              category: 'commissioning_pending',
              categoryLabel: '新机待验收转固',
              severity: commStatus === 'rectification_required' ? 'critical' : 'warning',
              title: `${eq.name}（${eq.assetNo || eq.id}）${commStatus === 'rectification_required' ? '验收限期整改中' : '待完成四步验收转固'}`,
              subtitle: `合同 ${persistedGate?.contractNo || eq.contractNo || '未关联'} · 原值 ¥${(Number(eq.purchasePrice) || 0).toLocaleString()}`,
              department: eq.department || '未分配科室',
              dueDate: eq.purchaseDate,
              metricText: commStatus === 'rectification_required' ? '整改阻塞' : '待转固门禁',
              targetTab: 'ledger',
              actionLabel: '去验收转固'
            });
          }

          // 6. 累计维保费用占设备原值 ≥ 40%
          const price = Number(eq.purchasePrice) || 0;
          const totalRepairCost = (Array.isArray(eq.repairRecords) ? eq.repairRecords : []).reduce(
            (sum, r) => sum + (Number(r.cost) || 0),
            0
          );
          if (price >= 10000 && totalRepairCost > 0) {
            const ratioPct = Math.round((totalRepairCost / price) * 1000) / 10;
            if (ratioPct >= 40) {
              items.push({
                id: `RISK-TCO-${eq.id}`,
                category: 'high_repair_ratio',
                categoryLabel: '高维保占比(>40%)',
                severity: ratioPct >= 60 ? 'critical' : 'warning',
                title: `${eq.name}（${eq.assetNo || eq.id}）累计维保占比过高`,
                subtitle: `原值 ¥${price.toLocaleString()} · 累计维修费 ¥${totalRepairCost.toLocaleString()}，建议评估更新替换或报废`,
                department: eq.department || '未分配科室',
                metricText: `维保占比 ${ratioPct}%`,
                targetTab: 'scrap_workflow',
                actionLabel: '评估更新/报废'
              });
            }
          }
        }

        // 3) 操作培训授权证书 60 天内到期或已过期
        for (const session of acceptanceTrainingStore.trainingSessions || []) {
          for (const att of session.attendees || []) {
            if (!att.passed || !att.certValidUntil) continue;
            const certDays = parseDateDaysDelta(att.certValidUntil);
            if (certDays !== null && certDays <= 60) {
              items.push({
                id: `RISK-CERT-${session.id}-${att.id}`,
                category: 'training_cert_expiring',
                categoryLabel: '培训上岗证到期',
                severity: certDays < 0 ? 'critical' : 'warning',
                title: `${att.name}【${session.equipmentName}】操作上岗证${certDays < 0 ? '已过期' : '即将到期'}`,
                subtitle: `证书号 ${att.certNo || session.id} · 需组织复训考核续期`,
                department: att.department || session.department || '临床科室',
                dueDate: String(att.certValidUntil).slice(0, 10),
                daysDelta: certDays,
                metricText: certDays < 0 ? `已过期 ${Math.abs(certDays)} 天` : `剩余 ${certDays} 天`,
                targetTab: 'training_center',
                actionLabel: '安排复训'
              });
            }
          }
        }

        // 5) 已验收转固但待财务 ERP 建卡入账单据
        const faFile = path.join(dataDir, 'fixed_asset_inbound_store.json');
        if (fs.existsSync(faFile)) {
          try {
            const faParsed = JSON.parse(fs.readFileSync(faFile, 'utf-8'));
            const vouchers = Array.isArray(faParsed?.vouchers) ? faParsed.vouchers : [];
            for (const v of vouchers) {
              if (
                v.shouldCreateFixedAssetCard &&
                (v.inboundStatus === 'ready_for_erp' || v.inboundStatus === 'rejected')
              ) {
                items.push({
                  id: `RISK-FA-${v.id}`,
                  category: 'fixed_asset_pending_erp',
                  categoryLabel: '待财务建卡入账',
                  severity: v.inboundStatus === 'rejected' ? 'critical' : 'warning',
                  title: `${v.equipmentName}（入库单 ${v.voucherNo}）${v.inboundStatus === 'rejected' ? '被财务退回补正' : '待财务 ERP 建卡'}`,
                  subtitle: `原值 ¥${(Number(v.totalAmount) || 0).toLocaleString()} · 验收单 ${v.acceptanceNo || '已转固'}`,
                  department: v.department || '医疗设备科',
                  dueDate: v.acceptanceDate || v.purchaseDate,
                  metricText: v.inboundStatus === 'rejected' ? '财务退回' : '待财务建卡',
                  targetTab: 'budget_management',
                  actionLabel: '去财务入库'
                });
              }
            }
          } catch {
            // ignore corrupted optional file
          }
        }

        // 7) 备品备件低库存/断货预警
        const spFile = path.join(dataDir, 'spare_parts_store.json');
        if (fs.existsSync(spFile)) {
          try {
            const spParsed = JSON.parse(fs.readFileSync(spFile, 'utf-8'));
            const parts = Array.isArray(spParsed?.parts) ? spParsed.parts : [];
            for (const p of parts) {
              const stock = Number(p.currentStock) || 0;
              const minSafe = Number(p.minSafeStock) || 0;
              if (p.status !== 'suspended' && stock <= minSafe) {
                items.push({
                  id: `RISK-SP-${p.id}`,
                  category: 'spare_part_low_stock',
                  categoryLabel: '备件低库存预警',
                  severity: stock <= 0 ? 'critical' : 'warning',
                  title: `备件【${p.name}】（${p.partNo}）${stock <= 0 ? '已断货告急' : '低于安全库存水位'}`,
                  subtitle: `规格 ${p.spec || '-'} · 库位 ${p.warehouseLocation || '备件主库'} · 供应商 ${p.supplierName || '-'}`,
                  department: '医学装备科备件库',
                  metricText: `余 ${stock}${p.unit || '件'} / 阈值 ${minSafe}`,
                  targetTab: 'parts_inventory',
                  actionLabel: '前往补仓'
                });
              }
            }
          } catch {
            // ignore
          }
        }

        // 8) 维保服务合同到期/临期 (60天内)
        const maintContractsFile = path.join(dataDir, 'maintenance_contracts_store.json');
        if (fs.existsSync(maintContractsFile)) {
          try {
            const rawMc = JSON.parse(fs.readFileSync(maintContractsFile, 'utf8'));
            const mcList: any[] = Array.isArray(rawMc)
              ? rawMc
              : Array.isArray(rawMc?.contracts)
              ? rawMc.contracts
              : [];
            for (const c of mcList) {
              if (c.status === 'terminated') continue;
              const d = parseDateDaysDelta(c.endDate);
              if (d !== null && d <= 60) {
                const covIds = Array.isArray(c.coveredEquipmentIds)
                  ? c.coveredEquipmentIds
                  : Array.isArray(c.equipmentIds)
                  ? c.equipmentIds
                  : [];
                items.push({
                  id: `RISK-MC-${c.id}`,
                  category: 'maint_contract_expiring',
                  categoryLabel: '维保合同临期/脱保',
                  severity: d < 0 ? 'critical' : d <= 15 ? 'warning' : 'info',
                  title: `${c.title || c.contractName || c.contractNo}（${c.vendorName || '维保商'}）${d < 0 ? '已过保脱保' : '维保即将到期'}`,
                  subtitle: `覆盖 ${covIds.length} 台设备 · 合同编号 ${c.contractNo}`,
                  department: '医学装备科',
                  dueDate: String(c.endDate || '').slice(0, 10),
                  daysDelta: d,
                  metricText: d < 0 ? `已脱保 ${Math.abs(d)} 天` : `剩余 ${d} 天`,
                  targetTab: 'contract_invoice',
                  actionLabel: '续保管理'
                });
              }
            }
          } catch {
            // ignore
          }
        }

        // 9) 甲/乙类大型医用设备配置许可证到期/临期 (90天内)
        const largePermitsFile = path.join(dataDir, 'large_device_permits_store.json');
        if (fs.existsSync(largePermitsFile)) {
          try {
            const rawLp = JSON.parse(fs.readFileSync(largePermitsFile, 'utf8'));
            const lpList: any[] = Array.isArray(rawLp)
              ? rawLp
              : Array.isArray(rawLp?.permits)
              ? rawLp.permits
              : [];
            for (const p of lpList) {
              const d = parseDateDaysDelta(p.validUntil);
              if (d !== null && d <= 90) {
                const isClassA = (p.permitLevel || p.permitClass) === 'class_a';
                items.push({
                  id: `RISK-LP-${p.id}`,
                  category: 'large_permit_expiring',
                  categoryLabel: '大型设备配置证效期',
                  severity: d < 0 ? 'critical' : d <= 30 ? 'warning' : 'info',
                  title: `${p.deviceCategory || '大型设备'} 配置许可证 ${p.permitNo} ${d < 0 ? '已过期' : '即将到期'}`,
                  subtitle: `${isClassA ? '甲类' : '乙类'}配置证 · 绑定设备 ${p.equipmentName || '待装机绑定'} · 发证机关 ${p.approvalAuthority || p.issuingAuthority || '-'}`,
                  department: p.department || '医学影像科',
                  dueDate: String(p.validUntil || '').slice(0, 10),
                  daysDelta: d,
                  metricText: d < 0 ? `超期 ${Math.abs(d)} 天` : `剩余 ${d} 天`,
                  targetTab: 'special_equipment',
                  actionLabel: '查看配置证'
                });
              }
            }
          } catch {
            // ignore
          }
        }

        // 10) 首营企业资质证照 & 医疗器械注册证效期预警 (60天内)
        const partnersFile = path.join(dataDir, 'partners_store.json');
        if (fs.existsSync(partnersFile)) {
          try {
            const rawPartners = JSON.parse(fs.readFileSync(partnersFile, 'utf8'));
            const partnerList: any[] = Array.isArray(rawPartners)
              ? rawPartners
              : Array.isArray(rawPartners?.partners)
              ? rawPartners.partners
              : [];
            for (const p of partnerList) {
              const certDate = p.licenseExpiry || p.qualificationExpiry || p.validUntil || p.certValidUntil;
              const d = parseDateDaysDelta(certDate);
              if (d !== null && d <= 60) {
                items.push({
                  id: `RISK-LIC-PARTNER-${p.id || p.name}`,
                  category: 'license_expiring',
                  categoryLabel: '首营证照/注册证效期',
                  severity: d < 0 ? 'critical' : d <= 15 ? 'warning' : 'info',
                  title: `合作单位 ${p.name || p.companyName || '未命名'} 首营资质证照${d < 0 ? '已过期' : '即将到期'}`,
                  subtitle: `统一信用代码 ${p.creditCode || p.licenseNo || '-'}，过期证照需暂停新增采购与验收`,
                  department: '医学装备科',
                  dueDate: String(certDate).slice(0, 10),
                  daysDelta: d,
                  metricText: d < 0 ? `过期 ${Math.abs(d)} 天` : `剩余 ${d} 天`,
                  targetTab: 'partners',
                  actionLabel: '核验资质'
                });
              }
            }
          } catch {
            // ignore
          }
        }

        for (const eq of activeEquipment) {
          const regExp = (eq as any).registrationExpiry || (eq as any).registrationCertExpiry;
          const d = parseDateDaysDelta(regExp);
          if (d !== null && d <= 60) {
            items.push({
              id: `RISK-LIC-EQ-${eq.id}`,
              category: 'license_expiring',
              categoryLabel: '首营证照/注册证效期',
              severity: d < 0 ? 'critical' : d <= 15 ? 'warning' : 'info',
              title: `${eq.name}（${eq.assetNo || eq.id}）注册证${d < 0 ? '已过效期' : '即将到期'}`,
              subtitle: `注册证号 ${eq.registrationNo || '未登记'} · 请核实延续注册文件`,
              department: eq.department || '未分配科室',
              dueDate: String(regExp).slice(0, 10),
              daysDelta: d,
              metricText: d < 0 ? `超期 ${Math.abs(d)} 天` : `剩余 ${d} 天`,
              targetTab: 'ledger',
              actionLabel: '查看台账'
            });
          }
        }

        const severityOrder: Record<'critical' | 'warning' | 'info', number> = {
          critical: 0,
          warning: 1,
          info: 2
        };
        items.sort((a, b) => {
          if (severityOrder[a.severity] !== severityOrder[b.severity]) {
            return severityOrder[a.severity] - severityOrder[b.severity];
          }
          return (a.daysDelta ?? 9999) - (b.daysDelta ?? 9999);
        });

        const byCategory = {
          warranty_expiring: 0,
          calibration_overdue: 0,
          training_cert_expiring: 0,
          commissioning_pending: 0,
          fixed_asset_pending_erp: 0,
          high_repair_ratio: 0,
          spare_part_low_stock: 0,
          maint_contract_expiring: 0,
          large_permit_expiring: 0,
          license_expiring: 0
        };
        let critical = 0;
        let warning = 0;
        let info = 0;
        for (const it of items) {
          byCategory[it.category]++;
          if (it.severity === 'critical') critical++;
          else if (it.severity === 'warning') warning++;
          else info++;
        }

        res.json({
          success: true,
          data: {
            generatedAt: new Date().toISOString().replace('T', ' ').slice(0, 16),
            totals: {
              all: items.length,
              critical,
              warning,
              info
            },
            byCategory,
            items
          }
        });
      } catch (err: any) {
        res.status(500).json({ success: false, error: err?.message || '聚合全院风险待办失败' });
      }
    }
  );

  // Return helper callbacks so governanceRoutes & contractInvoiceRoutes can sync directly with lifecycle stores
  return {
    mergeApprovedDeptBudgetIntoPool: (params: {
      fiscalYear: number;
      department: string;
      category: BudgetCategory;
      amount: number;
      proposalId: string;
      itemName: string;
      operatorName: string;
    }) => {
      const now = new Date().toISOString().slice(0, 16).replace('T', ' ');
      const addAmt = Math.round(Number(params.amount || 0) * 100) / 100;
      if (addAmt <= 0) return null;
      const existingIdx = budgetStore.pools.findIndex(
        p =>
          p.fiscalYear === params.fiscalYear &&
          p.department === params.department &&
          p.category === params.category &&
          p.status !== 'frozen'
      );
      if (existingIdx >= 0) {
        const prev = budgetStore.pools[existingIdx];
        const nextAllocated = Math.round((prev.allocatedAmount + addAmt) * 100) / 100;
        budgetStore.pools[existingIdx] = {
          ...prev,
          allocatedAmount: nextAllocated,
          status: 'approved',
          approvedBy: params.operatorName,
          approvedAt: now,
          notes: `${prev.notes ? `${prev.notes}；` : ''}[${now}] 并入科室申报(${params.proposalId}:${params.itemName}) ¥${addAmt.toLocaleString('zh-CN')} (${params.operatorName})`,
          updatedAt: now
        };
        saveBudgetStore();
        return { poolId: prev.id, poolName: prev.name };
      }

      const catLabel =
        params.category === 'equipment_purchase'
          ? '设备购置预算'
          : params.category === 'maintenance_repair'
          ? '维保修缮预算'
          : '计量质控预算';
      const newPool: AnnualBudgetPool = {
        id: `BGP-${params.fiscalYear}-${Date.now().toString().slice(-5)}`,
        fiscalYear: params.fiscalYear,
        department: params.department,
        category: params.category,
        name: `${params.fiscalYear}年度${params.department}${catLabel}`,
        allocatedAmount: addAmt,
        status: 'approved',
        ownerName: `${params.department}负责人`,
        approvedBy: params.operatorName,
        approvedAt: now,
        notes: `由科室年度预算申报单 ${params.proposalId}（${params.itemName}）批复自动建池`,
        createdAt: now,
        updatedAt: now
      };
      budgetStore.pools.unshift(newPool);
      saveBudgetStore();
      return { poolId: newPool.id, poolName: newPool.name };
    },
    markReplacementDemandApplied: (demandId: string, approvalId: string) => {
      const idx = budgetStore.demands.findIndex(d => d.id === demandId);
      if (idx >= 0) {
        budgetStore.demands[idx] = {
          ...budgetStore.demands[idx],
          status: 'applied',
          linkedApprovalId: approvalId,
          updatedAt: new Date().toISOString().slice(0, 16).replace('T', ' ')
        };
        saveBudgetStore();
      }
    },
    upsertPersistedAcceptanceForIntake: (
      eq: MedicalEquipment,
      contract: ProcurementContractRecord,
      operatorName: string
    ) => {
      const now = new Date().toISOString().slice(0, 16).replace('T', ' ');
      const today = new Date().toISOString().slice(0, 10);
      const gate: EquipmentCommissioningGate = {
        status: 'pending_acceptance',
        contractId: contract.id,
        contractNo: contract.contractNo,
        unboxingChecked: false,
        techTestPassed: false,
        trainingPassed: false,
        paymentHoldFlag: false,
        updatedAt: now
      };
      const initialDossier: EquipmentAcceptanceDossier = {
        acceptanceNo: `YS-${today.slice(0, 4)}-${eq.id.replace(/[^0-9A-Za-z]/g, '').slice(-6)}`,
        contractNo: contract.contractNo,
        biddingNo: contract.approvalDocNo || `ZB-${today.slice(0, 4)}`,
        procurementMethod: (eq.purchasePrice || 0) >= 500000 ? '公开招标' : '竞争性磋商',
        fundingSource: '医院年度设备购置专项预算',
        deliveryDate: today,
        installationStartDate: today,
        acceptanceDate: today,
        installationLocation: eq.usageLocation || eq.department,
        registrationCertNo: eq.registrationNo || '待核验注册证号',
        registrationCertExpiry: `${Number(today.slice(0, 4)) + 5}-12-31`,
        productionLicenseNo: '随箱查验原厂资质',
        qualityInspectionCertNo: `QC-${eq.sn}`,
        unboxingItems: [
          {
            id: 'ub-01',
            category: '包装与外箱',
            itemName: '原厂防震包装与外箱封条',
            standardQuantity: 1,
            actualQuantity: 1,
            unit: '套',
            checkResult: 'pass',
            remarks: '待现场开箱核验'
          },
          {
            id: 'ub-02',
            category: '三证与资质',
            itemName: '医疗器械注册证与出厂合格证',
            standardQuantity: 1,
            actualQuantity: 1,
            unit: '份',
            checkResult: 'pass',
            remarks: `核验序列号 SN:${eq.sn}`
          },
          {
            id: 'ub-03',
            category: '主机与铭牌',
            itemName: `${eq.name} 主机（${eq.model}）`,
            standardQuantity: 1,
            actualQuantity: 1,
            unit: '台',
            checkResult: 'pass',
            remarks: `关联采购合同 ${contract.contractNo}`
          }
        ],
        unboxingConclusion: `合同 ${contract.contractNo} 到货建账，待完成现场开箱清点与三证核验。`,
        technicalTests: [
          {
            id: 'tt-01',
            testCategory: '供电及安装环境',
            parameterName: '电源电压与接地电阻',
            standardRequirement: '220V±10% / 接地阻抗 < 0.1Ω',
            measuredValue: '待实测登记',
            testResult: 'pass'
          },
          {
            id: 'tt-02',
            testCategory: '电气安全指标',
            parameterName: 'GB 9706.1 对地漏电流检测',
            standardRequirement: '≤ 0.5mA (正常状态)',
            measuredValue: '待实测登记',
            testResult: 'pass'
          },
          {
            id: 'tt-03',
            testCategory: '连续带载试运行',
            parameterName: '临床模拟负载试运行测试',
            standardRequirement: '连续运行无异常报警',
            measuredValue: '待实测登记',
            testResult: 'pass'
          }
        ],
        testingConclusion: '待安装调试与电气安全性能检测完成后签署结论。',
        trainingRecord: {
          trainingNo: `PX-${today.slice(0, 4)}-${eq.id.slice(-4)}`,
          trainingDate: today,
          trainingHours: 4,
          trainingLocation: eq.usageLocation || eq.department,
          trainerName: contract.vendorContact || `${contract.vendorName}应用专员`,
          trainerTitle: '临床应用培训工程师',
          trainerCompany: contract.vendorName,
          trainerPhone: contract.vendorPhone || '-',
          trainees: [
            {
              name: `${eq.department}设备管理员`,
              department: eq.department,
              role: '临床骨干',
              assessmentResult: '合格',
              score: 95
            }
          ],
          courseContent: '设备基本结构、开机自检、常规诊疗操作与报警排障实操培训。',
          assessmentSummary: '待现场考核签到确认。',
          photos: []
        },
        warrantyMonths: 24,
        corePartWarrantyYears: 3,
        responseSlaHours: 2,
        onsiteSlaHours: 24,
        preventiveMaintenancePerYear: 2,
        postWarrantyPolicy: contract.paymentTerms || '按采购合同质保及售后条款执行。',
        finalAcceptanceConclusion: '合格同意入库投用',
        acceptanceSummaryNotes: `来源采购合同 ${contract.contractNo}（供货商：${contract.vendorName}），当前处于待验收门禁阶段。`,
        signoffs: {
          vendorEngineer: {
            roleCode: 'vendor_engineer',
            roleTitle: '供货厂商安装工程师',
            departmentOrCompany: contract.vendorName,
            signatoryName: contract.vendorContact || '原厂工程师',
            signDate: today,
            opinion: '已到货待联合开箱安装调试。'
          },
          biomedicalEngineer: {
            roleCode: 'biomedical_engineer',
            roleTitle: '医学装备科主检工程师',
            departmentOrCompany: '医学装备科',
            signatoryName: operatorName,
            signDate: today,
            opinion: '已建账待开展技术验收检测。'
          },
          clinicalHead: {
            roleCode: 'clinical_head',
            roleTitle: '临床使用科室负责人',
            departmentOrCompany: eq.department,
            signatoryName: `${eq.department}主任`,
            signDate: today,
            opinion: '待完成操作培训与试运行验收。'
          },
          equipmentDirector: {
            roleCode: 'equipment_director',
            roleTitle: '医学装备科科长',
            departmentOrCompany: '医学装备科',
            signatoryName: '孙建国',
            signDate: today,
            opinion: '待三步前置验收完成后审核转固。'
          },
          financeAuditor: {
            roleCode: 'finance_auditor',
            roleTitle: '财务资产核算复核',
            departmentOrCompany: '财务科',
            signatoryName: '杨世杰',
            signDate: today,
            opinion: '验收转固后办理固定资产入账与结算。'
          }
        },
        securityVerificationCode: `WL-SEC-${Date.now().toString().slice(-6)}`,
        officialStampText: '五莲县人民医院 医学装备科 设备验收入库专用章'
      };

      acceptanceTrainingStore.acceptances[eq.id] = {
        equipmentId: eq.id,
        dossier: initialDossier,
        gate,
        updatedAt: now,
        updatedBy: operatorName
      };
      saveAcceptanceTrainingStore();
      return { gate, dossier: initialDossier };
    },
    syncExternalTrainingSession: (payload: {
      id?: string;
      sessionType: TrainingSessionType;
      title: string;
      equipmentId?: string;
      equipmentName?: string;
      department: string;
      trainingDate: string;
      durationHours: number;
      location: string;
      trainerName: string;
      trainerOrganization: string;
      courseSummary: string;
      attendees: TrainingAttendeeRecord[];
      createdBy: string;
    }) => {
      const targetId = payload.id || `TRN-RAD-${Date.now().toString().slice(-6)}`;
      const existingIdx = acceptanceTrainingStore.trainingSessions.findIndex(s => s.id === targetId);
      const totalCount = payload.attendees.length;
      const passCount = payload.attendees.filter(a => a.passed).length;
      const passRate = totalCount > 0 ? Math.round((passCount / totalCount) * 100) : 100;
      const nowTs = new Date().toISOString().slice(0, 16).replace('T', ' ');
      const record: HospitalTrainingSession = {
        id: targetId,
        sessionType: payload.sessionType,
        title: payload.title,
        equipmentId: payload.equipmentId || 'RADIATION-DEPT',
        equipmentName: payload.equipmentName || '放射防护与射线装置专项',
        equipmentModel: '辐射安全专项同步',
        department: payload.department || '全院涉放射科室',
        trainingDate: payload.trainingDate,
        durationHours: Math.max(0.5, Number(payload.durationHours) || 2),
        location: payload.location || '辐射防护示教室',
        trainerName: payload.trainerName || '放射防护办',
        trainerOrganization: payload.trainerOrganization || '院放射防护管理办公室',
        courseSummary: payload.courseSummary || '',
        attendees: payload.attendees,
        totalCount,
        passCount,
        passRate,
        status: 'completed',
        createdBy: payload.createdBy || '系统同步',
        createdAt: nowTs,
        updatedAt: nowTs
      };
      if (existingIdx >= 0) {
        acceptanceTrainingStore.trainingSessions[existingIdx] = record;
      } else {
        acceptanceTrainingStore.trainingSessions.unshift(record);
      }
      saveAcceptanceTrainingStore();
      return record;
    }
  };
}
