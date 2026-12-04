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
        targetTab: 'usage_training',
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
        const equipmentId = String(body.equipmentId || '').trim();
        if (!title || !equipmentId) {
          return res.status(400).json({ success: false, error: '培训主题与关联设备必填' });
        }

        const eq = getEquipment().find(e => e.id === equipmentId);
        const now = new Date().toISOString().slice(0, 16).replace('T', ' ');
        const attendees = Array.isArray(body.attendees) ? body.attendees : [];
        const passCount = attendees.filter((a: any) => a.passed).length;
        const totalCount = attendees.length;

        const session: HospitalTrainingSession = {
          id: `TRN-${new Date().getFullYear()}-${Date.now().toString().slice(-5)}`,
          sessionType: body.sessionType || 'refresher_training',
          title,
          equipmentId,
          equipmentName: String(body.equipmentName || eq?.name || '医疗设备'),
          equipmentModel: String(body.equipmentModel || eq?.model || ''),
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

  // Return helper callbacks so governanceRoutes & contractInvoiceRoutes can sync directly with lifecycle stores
  return {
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
    }
  };
}
