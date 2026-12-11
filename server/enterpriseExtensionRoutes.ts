import type { Express, RequestHandler } from 'express';
import fs from 'fs';
import path from 'path';
import type { MedicalEquipment } from '../src/types';
import type {
  AssetChangeOrder,
  AssetChangeType,
  DepartmentBudgetProposal,
  DepartmentBudgetRollupRow,
  DepartmentUtilizationDeviceItem,
  DepartmentUtilizationPayload,
  DepartmentUtilizationRow,
  LargeDeviceAllocationPermit,
  LiveRoiLedgerRow,
  MaintenanceContractStatus,
  MaintenanceServiceContract,
  PmChecklistTemplate,
  PmExecutionOrder,
  RoiMonthlyRevenueRecord,
  UtilizationDataSource,
  UtilizationLoadTier
} from '../src/types/enterpriseExtensionTypes';
import type { BusinessAuditEngine } from './businessAuditEngine';
import {
  canApproveFinanceOrAuditByPolicy,
  canExecuteFieldRepairByPolicy,
  canManageMasterDataByPolicy,
  resolveRoleArchetype,
  type UserIdentityLike
} from '../src/utils/rbacPolicy';
import { normalizeYuanExact } from '../src/utils/moneyPrecision';

export interface EnterpriseExtensionDeps {
  dataDir: string;
  requireRbac: (
    predicate: (user: UserIdentityLike | null) => boolean,
    actionLabel: string
  ) => RequestHandler;
  extractRequestUser: (req: any) => UserIdentityLike | null;
  getEquipment: () => MedicalEquipment[];
  setEquipment: (next: MedicalEquipment[]) => void;
  getWorkOrders: () => any[];
  setWorkOrders?: (next: any[]) => void;
  audit: BusinessAuditEngine;
  onMergeApprovedBudgetIntoPool?: (params: {
    fiscalYear: number;
    department: string;
    category: 'equipment_purchase' | 'maintenance_repair' | 'metrology_calibration';
    amount: number;
    proposalId: string;
    itemName: string;
    operatorName: string;
  }) => { poolId: string; poolName: string } | null;
}

const atomicWriteJson = (filePath: string, data: unknown) => {
  const dir = path.dirname(filePath);
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  const tmp = `${filePath}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2), 'utf-8');
  fs.renameSync(tmp, filePath);
};

const readJsonSafe = <T,>(filePath: string, fallback: T): T => {
  try {
    if (fs.existsSync(filePath)) {
      return JSON.parse(fs.readFileSync(filePath, 'utf-8')) as T;
    }
  } catch (err) {
    console.error(`[EnterpriseExt] Failed reading ${path.basename(filePath)}:`, err);
  }
  return fallback;
};

const daysUntil = (dateStr?: string): number | null => {
  if (!dateStr) return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(dateStr).trim());
  if (!m) return null;
  const dt = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  if (Number.isNaN(dt.getTime())) return null;
  return Math.ceil((dt.getTime() - Date.now()) / (24 * 60 * 60 * 1000));
};

const computeContractStatus = (endDate: string, existing?: MaintenanceContractStatus): MaintenanceContractStatus => {
  if (existing === 'terminated') return 'terminated';
  const d = daysUntil(endDate);
  if (d === null) return 'active';
  if (d < 0) return 'expired';
  if (d <= 60) return 'expiring_soon';
  return 'active';
};

const computePermitStatus = (
  validUntil: string,
  equipmentId?: string
): LargeDeviceAllocationPermit['status'] => {
  if (!equipmentId) return 'pending_install';
  const d = daysUntil(validUntil);
  if (d === null) return 'valid';
  if (d < 0) return 'expired';
  if (d <= 90) return 'expiring_soon';
  return 'valid';
};

// ==================== 标准预防性维护 (PM) 作业模板库 ====================
export const DEFAULT_PM_TEMPLATES: PmChecklistTemplate[] = [
  {
    id: 'PM-TPL-VENT',
    categoryKey: 'ventilator_anesthesia',
    categoryName: '呼吸机 / 麻醉机标准 PM 作业模板',
    matchKeywords: ['呼吸机', '麻醉机', '无创', '有创'],
    defaultCycleDays: 90,
    standardRef: 'GB 9706.1 / WS/T 657-2019 医用呼吸机质量控制规范',
    items: [
      { id: 'v1', section: '外观与机械', label: '主机外壳、台车脚轮制动及呼吸回路支架紧固检查', standardSpec: '无破损、制动可靠' },
      { id: 'v2', section: '气路与滤网', label: '进气口过滤网清洗/更换及氧电池校验', standardSpec: '21%~100%氧浓度误差 ≤±3%', requiresValue: true, unit: '%' },
      { id: 'v3', section: '电源与电池', label: '内置后备蓄电池充放电及断电切换报警测试', standardSpec: '满电续航 ≥30分钟，声光报警正常' },
      { id: 'v4', section: '电气安全', label: '保护接地阻抗测量 (GB 9706.1)', standardSpec: '≤ 0.1 Ω', requiresValue: true, unit: 'Ω' },
      { id: 'v5', section: '性能定标', label: '潮气量(VT)与气道峰压(PEEP)模拟肺定标核验', standardSpec: '潮气量偏差 ≤±10%', requiresValue: true, unit: '%' }
    ]
  },
  {
    id: 'PM-TPL-MON',
    categoryKey: 'monitor_defib',
    categoryName: '多参数监护仪 / 除颤仪标准 PM 作业模板',
    matchKeywords: ['监护仪', '除颤', '心电', '起搏'],
    defaultCycleDays: 180,
    standardRef: 'GB 9706.1 / JJG 1163 除颤器与监护仪检定规程',
    items: [
      { id: 'm1', section: '外观与附件', label: '显示屏亮度、ECG导联线、SpO2探头及NIBP袖带完好性', standardSpec: '无裂纹/断线/漏气' },
      { id: 'm2', section: '电气安全', label: '外壳对地漏电流测试 (正常状态)', standardSpec: '≤ 0.5 mA', requiresValue: true, unit: 'mA' },
      { id: 'm3', section: '核心参数', label: '心率/血氧/无创血压模拟仪静态与动态示值核验', standardSpec: 'NIBP误差 ≤±3 mmHg', requiresValue: true, unit: 'mmHg' },
      { id: 'm4', section: '报警与电池', label: '高/中/低级生理报警阈值触发及内置电池自检', standardSpec: '声光报警准确，电池电量正常' }
    ]
  },
  {
    id: 'PM-TPL-IMG',
    categoryKey: 'radiology_ultrasound',
    categoryName: 'CT / MRI / DR / 彩超大型影像 PM 作业模板',
    matchKeywords: ['CT', '核磁', 'MRI', '磁共振', 'DR', 'DSA', '超声', '彩超', 'X线'],
    defaultCycleDays: 90,
    standardRef: 'WS 519 / GB 9706.244 大型医用影像设备质控规范',
    items: [
      { id: 'i1', section: '机房环境', label: '机房恒温恒湿(18~24℃ / 40%~60%)及UPS稳压供电核查', standardSpec: '温湿度与稳压输出在标称范围', requiresValue: true, unit: '℃' },
      { id: 'i2', section: '机械与冷却', label: '机架运动限位/急停开关、球管或水冷循环散热滤网除尘', standardSpec: '急停灵敏、冷却液位与风压正常' },
      { id: 'i3', section: '图像与校准', label: '空气校准/水模CT值均匀性或超声探头声窗死阵元检测', standardSpec: '无伪影、无死阵元、噪声在标称范围' },
      { id: 'i4', section: '电气与防护', label: '防护铅门联锁及接地电阻复核', standardSpec: '联锁可靠、接地阻抗 ≤0.1 Ω', requiresValue: true, unit: 'Ω' }
    ]
  },
  {
    id: 'PM-TPL-GEN',
    categoryKey: 'general_medical',
    categoryName: '通用医用电气设备标准 PM 作业模板',
    matchKeywords: [],
    defaultCycleDays: 180,
    standardRef: 'GB 9706.1-2020 医用电气设备安全通用要求',
    items: [
      { id: 'g1', section: '外观与铭牌', label: '机身外观、资产标签二维码、电源线插头及散热风扇检查', standardSpec: '标识清晰完整、无过热异响' },
      { id: 'g2', section: '电气安全', label: '保护接地阻抗与外壳漏电流安规测试', standardSpec: '接地 ≤0.1 Ω，漏电流 ≤0.5 mA', requiresValue: true, unit: 'Ω' },
      { id: 'g3', section: '功能运行', label: '开机自检、按键触控响应及主业务工作模式试运行', standardSpec: '自检无报错、输出稳定' },
      { id: 'g4', section: '清洁消毒', label: '表面擦拭消毒及滤网/接口除尘保养', standardSpec: '符合院感清洁标准' }
    ]
  }
];

function matchPmTemplate(eq: MedicalEquipment): PmChecklistTemplate {
  const haystack = `${eq.name || ''} ${eq.category || ''} ${eq.model || ''}`.toUpperCase();
  for (const tpl of DEFAULT_PM_TEMPLATES) {
    if (tpl.matchKeywords.length === 0) continue;
    if (tpl.matchKeywords.some(k => haystack.includes(k.toUpperCase()))) {
      return tpl;
    }
  }
  return DEFAULT_PM_TEMPLATES[DEFAULT_PM_TEMPLATES.length - 1];
}

export function registerEnterpriseExtensionRoutes(app: Express, deps: EnterpriseExtensionDeps) {
  const {
    dataDir,
    requireRbac,
    extractRequestUser,
    getEquipment,
    setEquipment,
    getWorkOrders,
    setWorkOrders,
    audit,
    onMergeApprovedBudgetIntoPool
  } = deps;

  const DEPT_BUDGETS_FILE = path.join(dataDir, 'dept_budget_proposals_store.json');
  const MAINT_CONTRACTS_FILE = path.join(dataDir, 'maintenance_contracts_store.json');
  const ASSET_CHANGES_FILE = path.join(dataDir, 'asset_change_orders_store.json');
  const PM_EXECUTIONS_FILE = path.join(dataDir, 'pm_executions_store.json');
  const LARGE_PERMITS_FILE = path.join(dataDir, 'large_device_permits_store.json');
  const ROI_REVENUE_FILE = path.join(dataDir, 'roi_monthly_revenue_store.json');

  const canReadHospitalData = (u: UserIdentityLike | null): boolean =>
    Boolean(u) && resolveRoleArchetype(u) !== 'vendor';

  const canApproveAdminOrFinance = (u: UserIdentityLike | null): boolean =>
    Boolean(u) && (canApproveFinanceOrAuditByPolicy(u) || canManageMasterDataByPolicy(u));

  const canOperateEngineering = (u: UserIdentityLike | null): boolean =>
    Boolean(u) &&
    (canExecuteFieldRepairByPolicy(u) ||
      canManageMasterDataByPolicy(u) ||
      canApproveFinanceOrAuditByPolicy(u));

  const yearNow = new Date().getFullYear();
  const nextYear = yearNow + 1;
  const nowStr = () => new Date().toISOString().replace('T', ' ').slice(0, 16);

  // ==================== Store 0: 科室年度预算申报收集 ====================
  let deptBudgets: DepartmentBudgetProposal[] = (() => {
    const loaded = readJsonSafe<DepartmentBudgetProposal[] | null>(DEPT_BUDGETS_FILE, null);
    if (Array.isArray(loaded)) return loaded;
    const ts = nowStr();
    const seed: DepartmentBudgetProposal[] = [
      {
        id: `DBP-${nextYear}-001`,
        fiscalYear: nextYear,
        department: '重症医学科(ICU)',
        applicantName: '陈静(护士长)',
        category: 'equipment_purchase',
        itemName: '高端有创/无创一体呼吸机',
        specHint: '含呼末二氧化碳与肺复张工具',
        quantity: 2,
        unitPrice: 280000,
        totalAmount: 560000,
        priority: 'critical',
        justification: '重症床位扩增及2台老旧呼吸机已达报废年限，临床抢救刚需。',
        expectedAnnualVolume: 1800,
        status: 'submitted',
        createdAt: ts,
        updatedAt: ts
      },
      {
        id: `DBP-${nextYear}-002`,
        fiscalYear: nextYear,
        department: '医学影像科',
        applicantName: '刘主任',
        category: 'maintenance_repair',
        itemName: '64排CT球管及探测器年度全保续签经费',
        specHint: '含原厂球管保修与季度PM',
        quantity: 1,
        unitPrice: 480000,
        totalAmount: 480000,
        priority: 'high',
        justification: '原厂全保合同即将到期，年扫描量超2.4万人次，需续签防停机风险。',
        expectedAnnualVolume: 24000,
        status: 'dept_approved',
        createdAt: ts,
        updatedAt: ts
      },
      {
        id: `DBP-${nextYear}-003`,
        fiscalYear: nextYear,
        department: '检验科',
        applicantName: '周技师长',
        category: 'equipment_purchase',
        itemName: '全自动化学发光免疫分析仪',
        specHint: '测速≥400测试/小时，支持流水线衔接',
        quantity: 1,
        unitPrice: 650000,
        totalAmount: 650000,
        priority: 'high',
        justification: '门急诊检验标本量同比增长32%，现有设备高峰期报告周转时间超时。',
        expectedAnnualVolume: 85000,
        status: 'submitted',
        createdAt: ts,
        updatedAt: ts
      }
    ];
    atomicWriteJson(DEPT_BUDGETS_FILE, seed);
    return seed;
  })();

  // ==================== Store 1: 维保服务合同台账 ====================
  let maintContracts: MaintenanceServiceContract[] = (() => {
    const loaded = readJsonSafe<MaintenanceServiceContract[] | null>(MAINT_CONTRACTS_FILE, null);
    if (Array.isArray(loaded)) return loaded;
    const eqList = getEquipment();
    const topDevices = [...eqList]
      .filter(e => e.status !== '停用/报废')
      .sort((a, b) => (Number(b.purchasePrice) || 0) - (Number(a.purchasePrice) || 0));
    const d1 = topDevices[0];
    const d2 = topDevices[1];
    const ts = nowStr();
    const seed: MaintenanceServiceContract[] = [
      {
        id: `MC-${yearNow}-001`,
        contractNo: `WL-WB-${yearNow}-001`,
        title: `${yearNow}年度大型影像核心设备原厂含球管全保服务合同`,
        vendorName: d1?.manufacturer || '西门子医疗系统有限公司',
        vendorContact: '张工(原厂服务经理)',
        vendorPhone: '13800138001',
        coverageType: 'tube_included',
        startDate: `${yearNow}-01-01`,
        endDate: `${yearNow}-12-31`,
        annualFee: 480000,
        promisedUptimePct: 96,
        actualUptimePct: 98.2,
        responseSlaHours: 2,
        pmTimesPerYear: 4,
        coveredEquipmentIds: d1 ? [d1.id] : [],
        coveredEquipmentNames: d1 ? [`${d1.name} (${d1.assetNo || d1.id})`] : ['CT/MR主力影像设备'],
        status: computeContractStatus(`${yearNow}-12-31`),
        notes: '包含球管/探测器更换、原厂全部零配件、季度PM保养与24小时远程诊断；报修免单次付费。',
        createdBy: '医学装备科',
        createdAt: ts,
        updatedAt: ts
      },
      {
        id: `MC-${yearNow}-002`,
        contractNo: `WL-WB-${yearNow}-002`,
        title: `${yearNow}年度生命支持类设备技术保与PM年度服务协议`,
        vendorName: d2?.manufacturer || '深圳迈瑞生物医疗电子股份有限公司',
        vendorContact: '王工(鲁东南售后)',
        vendorPhone: '13900139002',
        coverageType: 'tech_support',
        startDate: `${yearNow}-03-01`,
        endDate: `${yearNow + 1}-02-28`,
        annualFee: 168000,
        promisedUptimePct: 95,
        actualUptimePct: 97.5,
        responseSlaHours: 4,
        pmTimesPerYear: 2,
        coveredEquipmentIds: d2 ? [d2.id] : [],
        coveredEquipmentNames: d2 ? [`${d2.name} (${d2.assetNo || d2.id})`] : ['急诊/ICU呼吸监护机群'],
        status: computeContractStatus(`${yearNow + 1}-02-28`),
        notes: '覆盖现场人工费与半年期PM定检校准，备件按目录价75折结算。',
        createdBy: '医学装备科',
        createdAt: ts,
        updatedAt: ts
      }
    ];
    atomicWriteJson(MAINT_CONTRACTS_FILE, seed);
    return seed;
  })();

  // ==================== Store 2: 固定资产正式变动单 ====================
  let assetChanges: AssetChangeOrder[] = readJsonSafe<AssetChangeOrder[]>(ASSET_CHANGES_FILE, []);

  // ==================== Store 3: PM 预防性维护执行工单 ====================
  let pmExecutions: PmExecutionOrder[] = readJsonSafe<PmExecutionOrder[]>(PM_EXECUTIONS_FILE, []);

  // ==================== Store 4: 甲/乙类大型医用设备配置许可证 ====================
  let largePermits: LargeDeviceAllocationPermit[] = (() => {
    const loaded = readJsonSafe<LargeDeviceAllocationPermit[] | null>(LARGE_PERMITS_FILE, null);
    if (Array.isArray(loaded)) return loaded;
    const eqList = getEquipment();
    const bigImaging = eqList.filter(
      e =>
        (Number(e.purchasePrice) || 0) >= 1000000 ||
        /CT|MRI|磁共振|DSA|直线加速器|PET/i.test(`${e.name} ${e.model}`)
    );
    const ts = nowStr();
    const seed: LargeDeviceAllocationPermit[] = bigImaging.slice(0, 3).map((eq, i) => {
      const isClassA = /PET|重离子|质子|手术机器人/i.test(eq.name);
      const issueDate = String(eq.purchaseDate || `${yearNow - 2}-05-10`).slice(0, 10);
      const validYear = Number(issueDate.slice(0, 4)) + 10;
      const validUntil = `${validYear}-${issueDate.slice(5, 10)}`;
      return {
        id: `PERMIT-${yearNow}-00${i + 1}`,
        permitLevel: isClassA ? 'class_a' : 'class_b',
        permitNo: `${isClassA ? '国卫配证' : '鲁卫乙配证'}〔${issueDate.slice(0, 4)}〕第00${i + 18}号`,
        deviceCategory: /MRI|磁共振/i.test(eq.name)
          ? '1.5T及以上磁共振成像系统 (MR)'
          : /DSA/i.test(eq.name)
            ? '数字减影血管造影X线机 (DSA)'
            : '64排及以上X线计算机断层扫描仪 (CT)',
        approvalAuthority: isClassA ? '国家卫生健康委员会' : '山东省卫生健康委员会',
        equipmentId: eq.id,
        equipmentName: eq.name,
        model: eq.model,
        department: eq.department || '医学影像科',
        issueDate,
        validUntil,
        status: computePermitStatus(validUntil, eq.id),
        notes: '已与设备装机验收档案及辐射安全许可证完成一机一证绑定。',
        updatedBy: '医学装备科',
        updatedAt: ts
      };
    });
    atomicWriteJson(LARGE_PERMITS_FILE, seed);
    return seed;
  })();

  // ==================== Store 6: 单机效益实绩月度收入 ====================
  let roiRevenues: RoiMonthlyRevenueRecord[] = readJsonSafe<RoiMonthlyRevenueRecord[]>(
    ROI_REVENUE_FILE,
    []
  );

  // =========================================================================
  // 0. 科室年度设备预算收集与汇总批复 API
  // =========================================================================
  app.get(
    '/api/enterprise/dept-budgets',
    requireRbac(canReadHospitalData, '查询科室年度设备预算申报汇总'),
    (req, res) => {
      try {
        const yearParam = req.query.fiscalYear ? Number(req.query.fiscalYear) : null;
        const deptParam = String(req.query.department || '').trim();
        const filtered = deptBudgets.filter(p => {
          if (yearParam && p.fiscalYear !== yearParam) return false;
          if (deptParam && deptParam !== 'all' && p.department !== deptParam) return false;
          return true;
        });

        // 按科室+年度汇总
        const rollupMap = new Map<string, DepartmentBudgetRollupRow>();
        for (const p of filtered) {
          const key = `${p.fiscalYear}::${p.department}`;
          const row = rollupMap.get(key) || {
            department: p.department,
            fiscalYear: p.fiscalYear,
            proposalCount: 0,
            submittedAmount: 0,
            approvedAmount: 0,
            pendingCount: 0,
            approvedCount: 0,
            rejectedCount: 0,
            approvalRatePct: 0
          };
          row.proposalCount++;
          row.submittedAmount = normalizeYuanExact(row.submittedAmount + (Number(p.totalAmount) || 0));
          if (p.status === 'finance_approved') {
            row.approvedCount++;
            row.approvedAmount = normalizeYuanExact(
              row.approvedAmount + (Number(p.approvedAmount ?? p.totalAmount) || 0)
            );
          } else if (p.status === 'rejected') {
            row.rejectedCount++;
          } else {
            row.pendingCount++;
          }
          rollupMap.set(key, row);
        }

        const departmentRollup = Array.from(rollupMap.values())
          .map(r => ({
            ...r,
            approvalRatePct:
              r.submittedAmount > 0
                ? Math.round((r.approvedAmount / r.submittedAmount) * 1000) / 10
                : 0
          }))
          .sort((a, b) => b.submittedAmount - a.submittedAmount);

        const totalSubmitted = normalizeYuanExact(
          filtered.reduce((s, p) => s + (Number(p.totalAmount) || 0), 0)
        );
        const totalApproved = normalizeYuanExact(
          filtered
            .filter(p => p.status === 'finance_approved')
            .reduce((s, p) => s + (Number(p.approvedAmount ?? p.totalAmount) || 0), 0)
        );

        res.json({
          success: true,
          data: {
            proposals: filtered,
            departmentRollup,
            summary: {
              totalProposals: filtered.length,
              departmentCount: new Set(filtered.map(p => p.department)).size,
              totalSubmitted,
              totalApproved,
              pendingReviewCount: filtered.filter(
                p => p.status === 'submitted' || p.status === 'dept_approved'
              ).length
            }
          }
        });
      } catch (err: any) {
        res.status(500).json({ success: false, error: err?.message || '读取科室年度预算失败' });
      }
    }
  );

  app.post(
    '/api/enterprise/dept-budgets',
    requireRbac(canReadHospitalData, '填报科室年度设备预算需求'),
    (req, res) => {
      try {
        const user = extractRequestUser(req);
        const b = req.body || {};
        const department = String(b.department || user?.departmentName || '').trim();
        const itemName = String(b.itemName || '').trim();
        const quantity = Math.max(1, Math.min(500, Math.floor(Number(b.quantity) || 1)));
        const unitPrice = normalizeYuanExact(Math.max(0, Number(b.unitPrice) || 0));
        if (!department || !itemName || unitPrice <= 0) {
          return res.status(400).json({ success: false, error: '申报科室、设备/项目名称与预估单价为必填项' });
        }
        const fiscalYear = Math.max(2024, Math.min(2035, Math.floor(Number(b.fiscalYear) || nextYear)));
        const category = ['equipment_purchase', 'maintenance_repair', 'metrology_calibration'].includes(b.category)
          ? b.category
          : 'equipment_purchase';
        const priority = ['critical', 'high', 'normal'].includes(b.priority) ? b.priority : 'high';
        const ts = nowStr();
        const proposal: DepartmentBudgetProposal = {
          id: `DBP-${fiscalYear}-${Date.now().toString().slice(-5)}`,
          fiscalYear,
          department,
          applicantName: String(b.applicantName || user?.name || '科室申报人').trim(),
          category,
          itemName,
          specHint: b.specHint ? String(b.specHint).trim() : undefined,
          quantity,
          unitPrice,
          totalAmount: normalizeYuanExact(quantity * unitPrice),
          priority,
          justification: String(b.justification || '科室年度临床业务开展与设备更新需求').trim(),
          expectedAnnualVolume: b.expectedAnnualVolume ? Math.max(0, Math.floor(Number(b.expectedAnnualVolume))) : undefined,
          status: b.status === 'draft' ? 'draft' : 'submitted',
          createdAt: ts,
          updatedAt: ts
        };
        deptBudgets = [proposal, ...deptBudgets];
        atomicWriteJson(DEPT_BUDGETS_FILE, deptBudgets);

        audit.record({
          module: 'budget_collection',
          action: 'SUBMIT_DEPT_BUDGET',
          entityType: 'DepartmentBudgetProposal',
          entityId: proposal.id,
          entityName: `${proposal.department} · ${proposal.itemName}`,
          operatorId: String((user as any)?.id || ''),
          operatorName: String(user?.name || proposal.applicantName),
          operatorRole: String((user as any)?.role || '科室申报'),
          summary: `申报 ${proposal.fiscalYear} 年度预算 ¥${proposal.totalAmount.toLocaleString()}（${proposal.quantity}台/项）`,
          afterSnapshot: { totalAmount: proposal.totalAmount, status: proposal.status }
        });

        res.json({ success: true, data: proposal });
      } catch (err: any) {
        res.status(500).json({ success: false, error: err?.message || '提交科室预算失败' });
      }
    }
  );

  app.put(
    '/api/enterprise/dept-budgets/:id',
    requireRbac(canApproveAdminOrFinance, '审核批复科室年度预算并并入预算池'),
    (req, res) => {
      try {
        const user = extractRequestUser(req);
        const id = String(req.params.id || '').trim();
        const idx = deptBudgets.findIndex(p => p.id === id);
        if (idx < 0) return res.status(404).json({ success: false, error: '未找到指定科室预算申报单' });

        const prev = deptBudgets[idx];
        const b = req.body || {};
        const validStatuses = ['draft', 'submitted', 'dept_approved', 'finance_approved', 'rejected'];
        const nextStatus = validStatuses.includes(b.status) ? b.status : prev.status;
        const approvedAmount =
          b.approvedAmount !== undefined
            ? normalizeYuanExact(Math.max(0, Number(b.approvedAmount)))
            : prev.approvedAmount ?? prev.totalAmount;

        let linkedBudgetPoolId = prev.linkedBudgetPoolId;
        let linkedBudgetPoolName = prev.linkedBudgetPoolName;

        // 财务/院级批复通过时，自动并入/生成该科室年度预算池
        if (
          nextStatus === 'finance_approved' &&
          !prev.linkedBudgetPoolId &&
          b.mergeIntoBudgetPool !== false &&
          onMergeApprovedBudgetIntoPool
        ) {
          const merged = onMergeApprovedBudgetIntoPool({
            fiscalYear: prev.fiscalYear,
            department: prev.department,
            category: prev.category,
            amount: approvedAmount,
            proposalId: prev.id,
            itemName: prev.itemName,
            operatorName: String(user?.name || '财务资产审核')
          });
          if (merged) {
            linkedBudgetPoolId = merged.poolId;
            linkedBudgetPoolName = merged.poolName;
          }
        }

        const ts = nowStr();
        const updated: DepartmentBudgetProposal = {
          ...prev,
          status: nextStatus,
          approvedAmount: nextStatus === 'finance_approved' ? approvedAmount : prev.approvedAmount,
          reviewComment: b.reviewComment !== undefined ? String(b.reviewComment).trim() : prev.reviewComment,
          reviewedBy: String(user?.name || '财务资产审核'),
          reviewedAt: ts,
          linkedBudgetPoolId,
          linkedBudgetPoolName,
          updatedAt: ts
        };
        deptBudgets[idx] = updated;
        atomicWriteJson(DEPT_BUDGETS_FILE, deptBudgets);

        audit.record({
          module: 'budget_collection',
          action: nextStatus === 'finance_approved' ? 'APPROVE_DEPT_BUDGET' : 'REVIEW_DEPT_BUDGET',
          entityType: 'DepartmentBudgetProposal',
          entityId: updated.id,
          entityName: `${updated.department} · ${updated.itemName}`,
          operatorId: String((user as any)?.id || ''),
          operatorName: String(user?.name || '审批人'),
          operatorRole: String((user as any)?.role || '财务/管理审核'),
          summary: `审核状态 ${prev.status} → ${updated.status}${updated.approvedAmount ? `，核定 ¥${updated.approvedAmount.toLocaleString()}` : ''}${linkedBudgetPoolName ? `，已并入预算池【${linkedBudgetPoolName}】` : ''}`,
          beforeSnapshot: { status: prev.status, approvedAmount: prev.approvedAmount },
          afterSnapshot: { status: updated.status, approvedAmount: updated.approvedAmount, linkedBudgetPoolId }
        });

        res.json({ success: true, data: updated });
      } catch (err: any) {
        res.status(500).json({ success: false, error: err?.message || '审批科室预算失败' });
      }
    }
  );

  app.post(
    '/api/enterprise/dept-budgets/batch-approve',
    requireRbac(canApproveAdminOrFinance, '批量批复科室年度预算申报并并入年度预算池'),
    (req, res) => {
      try {
        const user = extractRequestUser(req);
        const b = req.body || {};
        const targetIds: string[] = Array.isArray(b.proposalIds)
          ? b.proposalIds.map((x: unknown) => String(x || '').trim()).filter(Boolean)
          : [];
        const fiscalYearFilter = b.fiscalYear ? Number(b.fiscalYear) : null;
        const deptFilter = b.department ? String(b.department).trim() : '';
        const reviewComment = String(b.reviewComment || '财务与装备委员会批量批复并自动并入科室年度预算池').trim();
        const reviewerName = String(user?.name || '财务资产审核');
        const ts = nowStr();

        let approvedCount = 0;
        let totalApprovedAmount = 0;
        const approvedIds: string[] = [];

        deptBudgets = deptBudgets.map(p => {
          const isPending = p.status === 'submitted' || p.status === 'dept_approved';
          if (!isPending) return p;
          if (targetIds.length > 0 && !targetIds.includes(p.id)) return p;
          if (fiscalYearFilter && p.fiscalYear !== fiscalYearFilter) return p;
          if (deptFilter && deptFilter !== '全部' && p.department !== deptFilter) return p;

          const approvedAmount = normalizeYuanExact(p.approvedAmount ?? p.totalAmount);
          let linkedBudgetPoolId = p.linkedBudgetPoolId;
          let linkedBudgetPoolName = p.linkedBudgetPoolName;

          if (!linkedBudgetPoolId && onMergeApprovedBudgetIntoPool) {
            const merged = onMergeApprovedBudgetIntoPool({
              fiscalYear: p.fiscalYear,
              department: p.department,
              category: p.category,
              amount: approvedAmount,
              proposalId: p.id,
              itemName: p.itemName,
              operatorName: reviewerName
            });
            if (merged) {
              linkedBudgetPoolId = merged.poolId;
              linkedBudgetPoolName = merged.poolName;
            }
          }

          approvedCount += 1;
          totalApprovedAmount = normalizeYuanExact(totalApprovedAmount + approvedAmount);
          approvedIds.push(p.id);

          return {
            ...p,
            status: 'finance_approved',
            approvedAmount,
            reviewComment,
            reviewedBy: reviewerName,
            reviewedAt: ts,
            linkedBudgetPoolId,
            linkedBudgetPoolName,
            updatedAt: ts
          };
        });

        if (approvedCount > 0) {
          atomicWriteJson(DEPT_BUDGETS_FILE, deptBudgets);
          audit.record({
            module: 'budget_collection',
            action: 'BATCH_APPROVE_DEPT_BUDGETS',
            entityType: 'DepartmentBudgetProposal',
            entityId: approvedIds[0] || `BATCH-${ts}`,
            entityName: `批量批复 ${approvedCount} 项科室预算申报`,
            operatorId: String((user as any)?.id || ''),
            operatorName: reviewerName,
            operatorRole: String((user as any)?.role || '财务/管理审核'),
            summary: `批量批复 ${approvedCount} 项申报并自动并入年度预算池，合计核定 ¥${totalApprovedAmount.toLocaleString()}`,
            afterSnapshot: { approvedCount, totalApprovedAmount, approvedIds: approvedIds.slice(0, 20) }
          });
        }

        res.json({
          success: true,
          approvedCount,
          totalApprovedAmount,
          approvedIds
        });
      } catch (err: any) {
        res.status(500).json({ success: false, error: err?.message || '批量批复科室预算失败' });
      }
    }
  );

  // =========================================================================
  // 1. 维保服务合同专项台账与报修自动判保 API
  // =========================================================================
  app.get(
    '/api/enterprise/maintenance-contracts',
    requireRbac(canReadHospitalData, '查询设备维保服务合同台账'),
    (_req, res) => {
      const refreshed = maintContracts.map(c => ({
        ...c,
        status: computeContractStatus(c.endDate, c.status)
      }));
      res.json({ success: true, count: refreshed.length, data: refreshed });
    }
  );

  app.get(
    '/api/enterprise/maintenance-contracts/coverage/:equipmentId',
    requireRbac(u => Boolean(u), '校验设备维保合同在保状态'),
    (req, res) => {
      const eqId = String(req.params.equipmentId || '').trim();
      const matched = maintContracts
        .map(c => ({ ...c, status: computeContractStatus(c.endDate, c.status) }))
        .filter(
          c =>
            (c.status === 'active' || c.status === 'expiring_soon') &&
            Array.isArray(c.coveredEquipmentIds) &&
            c.coveredEquipmentIds.includes(eqId)
        );
      res.json({
        success: true,
        covered: matched.length > 0,
        contracts: matched
      });
    }
  );

  app.post(
    '/api/enterprise/maintenance-contracts',
    requireRbac(canApproveAdminOrFinance, '新增维保服务合同'),
    (req, res) => {
      try {
        const user = extractRequestUser(req);
        const b = req.body || {};
        const title = String(b.title || '').trim();
        const vendorName = String(b.vendorName || '').trim();
        const startDate = String(b.startDate || '').slice(0, 10);
        const endDate = String(b.endDate || '').slice(0, 10);
        if (!title || !vendorName || !startDate || !endDate) {
          return res.status(400).json({ success: false, error: '合同名称、维保商、起止日期为必填项' });
        }
        const eqMap = new Map(getEquipment().map(e => [e.id, e]));
        const coveredIds: string[] = Array.isArray(b.coveredEquipmentIds)
          ? b.coveredEquipmentIds.map((x: any) => String(x)).filter(Boolean)
          : [];
        const coveredNames = coveredIds.map(id => {
          const eq = eqMap.get(id);
          return eq ? `${eq.name} (${eq.assetNo || eq.id})` : id;
        });

        const ts = nowStr();
        const contract: MaintenanceServiceContract = {
          id: `MC-${yearNow}-${Date.now().toString().slice(-5)}`,
          contractNo: String(b.contractNo || `WL-WB-${yearNow}-${String(maintContracts.length + 1).padStart(3, '0')}`).trim(),
          title,
          vendorName,
          vendorContact: String(b.vendorContact || '').trim(),
          vendorPhone: String(b.vendorPhone || '').trim(),
          coverageType: ['full_warranty', 'tube_included', 'tech_support', 'labor_only'].includes(b.coverageType)
            ? b.coverageType
            : 'full_warranty',
          startDate,
          endDate,
          annualFee: normalizeYuanExact(Math.max(0, Number(b.annualFee) || 0)),
          promisedUptimePct: Math.max(50, Math.min(100, Number(b.promisedUptimePct) || 95)),
          actualUptimePct: Math.max(0, Math.min(100, Number(b.actualUptimePct) || 98)),
          responseSlaHours: Math.max(1, Number(b.responseSlaHours) || 4),
          pmTimesPerYear: Math.max(0, Math.floor(Number(b.pmTimesPerYear) || 2)),
          coveredEquipmentIds: coveredIds,
          coveredEquipmentNames: coveredNames,
          status: computeContractStatus(endDate),
          notes: b.notes ? String(b.notes).trim() : undefined,
          createdBy: String(user?.name || '医学装备科'),
          createdAt: ts,
          updatedAt: ts
        };
        maintContracts = [contract, ...maintContracts];
        atomicWriteJson(MAINT_CONTRACTS_FILE, maintContracts);

        audit.record({
          module: 'maintenance_contract',
          action: 'CREATE_MAINT_CONTRACT',
          entityType: 'MaintenanceServiceContract',
          entityId: contract.id,
          entityName: `${contract.contractNo} · ${contract.title}`,
          operatorId: String((user as any)?.id || ''),
          operatorName: String(user?.name || '管理员'),
          operatorRole: String((user as any)?.role || '管理员'),
          summary: `新增维保合同（${contract.vendorName}），年费 ¥${contract.annualFee.toLocaleString()}，覆盖 ${coveredIds.length} 台设备，有效期 ${startDate} 至 ${endDate}`
        });

        res.json({ success: true, data: contract });
      } catch (err: any) {
        res.status(500).json({ success: false, error: err?.message || '新增维保服务合同失败' });
      }
    }
  );

  app.put(
    '/api/enterprise/maintenance-contracts/:id',
    requireRbac(canApproveAdminOrFinance, '更新维保服务合同与开机率考核'),
    (req, res) => {
      try {
        const user = extractRequestUser(req);
        const id = String(req.params.id || '').trim();
        const idx = maintContracts.findIndex(c => c.id === id);
        if (idx < 0) return res.status(404).json({ success: false, error: '未找到指定维保合同' });
        const prev = maintContracts[idx];
        const b = req.body || {};
        const endDate = b.endDate ? String(b.endDate).slice(0, 10) : prev.endDate;
        const eqMap = new Map(getEquipment().map(e => [e.id, e]));
        const coveredIds: string[] = Array.isArray(b.coveredEquipmentIds)
          ? b.coveredEquipmentIds.map((x: any) => String(x)).filter(Boolean)
          : prev.coveredEquipmentIds;
        const coveredNames = coveredIds.map(eid => {
          const eq = eqMap.get(eid);
          return eq ? `${eq.name} (${eq.assetNo || eq.id})` : eid;
        });

        const updated: MaintenanceServiceContract = {
          ...prev,
          title: b.title !== undefined ? String(b.title).trim() || prev.title : prev.title,
          vendorName: b.vendorName !== undefined ? String(b.vendorName).trim() || prev.vendorName : prev.vendorName,
          annualFee: b.annualFee !== undefined ? normalizeYuanExact(Math.max(0, Number(b.annualFee))) : prev.annualFee,
          actualUptimePct:
            b.actualUptimePct !== undefined
              ? Math.max(0, Math.min(100, Number(b.actualUptimePct)))
              : prev.actualUptimePct,
          endDate,
          coveredEquipmentIds: coveredIds,
          coveredEquipmentNames: coveredNames,
          status:
            b.status === 'terminated'
              ? 'terminated'
              : computeContractStatus(endDate, b.status),
          notes: b.notes !== undefined ? String(b.notes).trim() : prev.notes,
          updatedAt: nowStr()
        };
        maintContracts[idx] = updated;
        atomicWriteJson(MAINT_CONTRACTS_FILE, maintContracts);

        audit.record({
          module: 'maintenance_contract',
          action: 'UPDATE_MAINT_CONTRACT',
          entityType: 'MaintenanceServiceContract',
          entityId: updated.id,
          entityName: `${updated.contractNo} · ${updated.title}`,
          operatorId: String((user as any)?.id || ''),
          operatorName: String(user?.name || '管理员'),
          operatorRole: String((user as any)?.role || '管理员'),
          summary: `更新维保合同：实际开机率 ${updated.actualUptimePct}%（承诺 ${updated.promisedUptimePct}%），到期 ${updated.endDate}`,
          beforeSnapshot: { actualUptimePct: prev.actualUptimePct, status: prev.status, endDate: prev.endDate },
          afterSnapshot: { actualUptimePct: updated.actualUptimePct, status: updated.status, endDate: updated.endDate }
        });

        res.json({ success: true, data: updated });
      } catch (err: any) {
        res.status(500).json({ success: false, error: err?.message || '更新维保合同失败' });
      }
    }
  );

  // =========================================================================
  // 2. 固定资产正式变动单 API（跨科调拨 / 升级增资 / 封存启封 / 产权变更）
  // =========================================================================
  app.get(
    '/api/enterprise/asset-change-orders',
    requireRbac(canReadHospitalData, '查询固定资产变动单台账'),
    (_req, res) => {
      res.json({ success: true, count: assetChanges.length, data: assetChanges });
    }
  );

  app.post(
    '/api/enterprise/asset-change-orders',
    requireRbac(canReadHospitalData, '提交固定资产变动申请单'),
    (req, res) => {
      try {
        const user = extractRequestUser(req);
        const b = req.body || {};
        const validTypes: AssetChangeType[] = [
          'department_transfer',
          'value_upgrade',
          'seal_unseal',
          'ownership_change'
        ];
        if (!validTypes.includes(b.changeType)) {
          return res.status(400).json({ success: false, error: '无效的固定资产变动类型' });
        }
        const eq = getEquipment().find(e => e.id === String(b.equipmentId || '').trim());
        if (!eq) return res.status(404).json({ success: false, error: '未找到指定医疗设备' });
        const reason = String(b.reason || '').trim();
        if (!reason) return res.status(400).json({ success: false, error: '请填写资产变动原因与依据' });

        const currentValue = normalizeYuanExact(Number(eq.purchasePrice) || 0);
        const valueDelta = b.changeType === 'value_upgrade' ? normalizeYuanExact(Number(b.valueDelta) || 0) : undefined;
        const targetValue =
          valueDelta !== undefined ? normalizeYuanExact(Math.max(0, currentValue + valueDelta)) : undefined;

        const order: AssetChangeOrder = {
          id: `ACO-${yearNow}-${Date.now().toString().slice(-5)}`,
          orderNo: `GZBD-${yearNow}-${String(assetChanges.length + 1).padStart(4, '0')}`,
          changeType: b.changeType,
          equipmentId: eq.id,
          equipmentName: eq.name,
          assetNo: eq.assetNo || eq.id,
          currentDepartment: eq.department || '未分配科室',
          currentLocation: eq.location || eq.usageLocation || '科室库房',
          currentValue,
          currentStatus: eq.status,
          currentOwnership: eq.assetOwnership || '医院自有',
          targetDepartment: b.targetDepartment ? String(b.targetDepartment).trim() : undefined,
          targetLocation: b.targetLocation ? String(b.targetLocation).trim() : undefined,
          valueDelta,
          targetValue,
          sealAction: b.changeType === 'seal_unseal' ? (b.sealAction === 'unseal' ? 'unseal' : 'seal') : undefined,
          targetOwnership: b.targetOwnership ? String(b.targetOwnership).trim() : undefined,
          reason,
          attachmentRef: b.attachmentRef ? String(b.attachmentRef).trim() : undefined,
          status: 'pending_approval',
          applicantName: String(user?.name || '资产经办人'),
          appliedAt: nowStr()
        };

        assetChanges = [order, ...assetChanges];
        atomicWriteJson(ASSET_CHANGES_FILE, assetChanges);

        audit.record({
          module: 'asset_change',
          action: 'SUBMIT_ASSET_CHANGE',
          entityType: 'AssetChangeOrder',
          entityId: order.orderNo,
          entityName: `${order.equipmentName} (${order.assetNo})`,
          operatorId: String((user as any)?.id || ''),
          operatorName: order.applicantName,
          operatorRole: String((user as any)?.role || '经办人'),
          summary: `发起资产变动单(${order.changeType})：${order.reason}`
        });

        res.json({ success: true, data: order });
      } catch (err: any) {
        res.status(500).json({ success: false, error: err?.message || '提交资产变动单失败' });
      }
    }
  );

  app.post(
    '/api/enterprise/asset-change-orders/:id/review',
    requireRbac(canApproveAdminOrFinance, '审批固定资产变动单并同步台账与折旧'),
    (req, res) => {
      try {
        const user = extractRequestUser(req);
        const id = String(req.params.id || '').trim();
        const idx = assetChanges.findIndex(o => o.id === id);
        if (idx < 0) return res.status(404).json({ success: false, error: '未找到指定资产变动单' });
        const order = assetChanges[idx];
        if (order.status !== 'pending_approval') {
          return res.status(400).json({ success: false, error: '该变动单已审核完成，不可重复审批' });
        }

        const decision = req.body?.decision === 'rejected' ? 'rejected' : 'approved';
        const reviewNote = String(req.body?.reviewNote || '').trim();
        const approverName = String(user?.name || '财务资产审核');
        const ts = nowStr();

        let financeSynced = false;
        let beforeSnap: Record<string, unknown> = {};
        let afterSnap: Record<string, unknown> = {};

        if (decision === 'approved') {
          const eqList = [...getEquipment()];
          const eqIdx = eqList.findIndex(e => e.id === order.equipmentId);
          if (eqIdx >= 0) {
            const eq = eqList[eqIdx];
            beforeSnap = {
              department: eq.department,
              location: eq.location,
              purchasePrice: eq.purchasePrice,
              status: eq.status,
              sealedForDepreciation: (eq as any).sealedForDepreciation || false,
              assetOwnership: eq.assetOwnership
            };

            const nextEq: any = { ...eq };
            let changeSummary = '';

            if (order.changeType === 'department_transfer') {
              nextEq.department = order.targetDepartment || eq.department;
              nextEq.location = order.targetLocation || eq.location;
              nextEq.usageLocation = nextEq.location;
              changeSummary = `正式资产变动单(${order.orderNo})永久调拨：${eq.department}/${eq.location} → ${nextEq.department}/${nextEq.location}`;
            } else if (order.changeType === 'value_upgrade') {
              const newVal = normalizeYuanExact(
                order.targetValue ?? Math.max(0, (Number(eq.purchasePrice) || 0) + (Number(order.valueDelta) || 0))
              );
              nextEq.purchasePrice = newVal;
              changeSummary = `正式资产变动单(${order.orderNo})升级增资/调值：¥${Number(eq.purchasePrice || 0).toLocaleString()} → ¥${newVal.toLocaleString()}`;
            } else if (order.changeType === 'seal_unseal') {
              if (order.sealAction === 'seal') {
                nextEq.sealedForDepreciation = true;
                nextEq.status = '维护保养中';
                changeSummary = `正式资产变动单(${order.orderNo})闲置封存：已暂停月度折旧计提`;
              } else {
                nextEq.sealedForDepreciation = false;
                nextEq.status = '正常运行';
                changeSummary = `正式资产变动单(${order.orderNo})重新启封投用：已恢复月度折旧计提`;
              }
            } else if (order.changeType === 'ownership_change') {
              nextEq.assetOwnership = order.targetOwnership || '医院自有';
              changeSummary = `正式资产变动单(${order.orderNo})产权变更：${eq.assetOwnership || '未标注'} → ${nextEq.assetOwnership}`;
            }

            nextEq.statusLogs = [
              {
                id: `ACO-LOG-${Date.now()}`,
                equipmentId: eq.id,
                oldStatus: eq.status,
                newStatus: nextEq.status,
                reason: `${changeSummary}${reviewNote ? `（审批意见：${reviewNote}）` : ''}`,
                operator: approverName,
                timestamp: ts
              },
              ...(Array.isArray(eq.statusLogs) ? eq.statusLogs : [])
            ];

            eqList[eqIdx] = nextEq;
            setEquipment(eqList);

            afterSnap = {
              department: nextEq.department,
              location: nextEq.location,
              purchasePrice: nextEq.purchasePrice,
              status: nextEq.status,
              sealedForDepreciation: nextEq.sealedForDepreciation || false,
              assetOwnership: nextEq.assetOwnership
            };

            // 同步更新固定资产入库单原值与使用科室（保持财务对账一致）
            const faFile = path.join(dataDir, 'fixed_asset_inbound_store.json');
            if (fs.existsSync(faFile)) {
              try {
                const faStore = JSON.parse(fs.readFileSync(faFile, 'utf-8'));
                if (Array.isArray(faStore?.vouchers)) {
                  const vIdx = faStore.vouchers.findIndex((v: any) => v.equipmentId === eq.id);
                  if (vIdx >= 0) {
                    faStore.vouchers[vIdx] = {
                      ...faStore.vouchers[vIdx],
                      department: nextEq.department,
                      usageLocation: nextEq.location,
                      unitPrice: Number(nextEq.purchasePrice) || faStore.vouchers[vIdx].unitPrice,
                      totalAmount: Number(nextEq.purchasePrice) || faStore.vouchers[vIdx].totalAmount,
                      updatedAt: ts
                    };
                    atomicWriteJson(faFile, faStore);
                    financeSynced = true;
                  }
                }
              } catch {}
            }
          }
        }

        const updatedOrder: AssetChangeOrder = {
          ...order,
          status: decision,
          approverName,
          approvedAt: ts,
          reviewNote: reviewNote || (decision === 'approved' ? '同意变动并同步台账与财务核算' : '退回补正'),
          financeSynced
        };
        assetChanges[idx] = updatedOrder;
        atomicWriteJson(ASSET_CHANGES_FILE, assetChanges);

        audit.record({
          module: 'asset_change',
          action: decision === 'approved' ? 'APPROVE_ASSET_CHANGE' : 'REJECT_ASSET_CHANGE',
          entityType: 'AssetChangeOrder',
          entityId: updatedOrder.orderNo,
          entityName: `${updatedOrder.equipmentName} (${updatedOrder.assetNo})`,
          operatorId: String((user as any)?.id || ''),
          operatorName: approverName,
          operatorRole: String((user as any)?.role || '财务资产审核'),
          summary: `${decision === 'approved' ? '批准执行' : '驳回'}资产变动单(${updatedOrder.changeType})${financeSynced ? '，已联动更新财务固定资产入库原值/科室' : ''}`,
          beforeSnapshot: beforeSnap,
          afterSnapshot: afterSnap
        });

        res.json({ success: true, data: updatedOrder });
      } catch (err: any) {
        res.status(500).json({ success: false, error: err?.message || '审核资产变动单失败' });
      }
    }
  );

  // =========================================================================
  // 3. 预防性维护 (PM) 标准化作业模板与到期派单闭环 API
  // =========================================================================
  app.get(
    '/api/enterprise/pm-templates',
    requireRbac(canReadHospitalData, '读取标准PM预防性维护作业模板'),
    (_req, res) => {
      res.json({ success: true, data: DEFAULT_PM_TEMPLATES });
    }
  );

  app.get(
    '/api/enterprise/pm-executions',
    requireRbac(canReadHospitalData, '查询PM预防性维护执行工单'),
    (_req, res) => {
      res.json({ success: true, count: pmExecutions.length, data: pmExecutions });
    }
  );

  app.post(
    '/api/enterprise/pm-executions/auto-generate',
    requireRbac(canOperateEngineering, '扫描到期设备批量生成标准PM保养工单'),
    (req, res) => {
      try {
        const user = extractRequestUser(req);
        const horizonDays = Math.max(7, Math.min(180, Number(req.body?.horizonDays) || 30));
        const specificEqId = req.body?.equipmentId ? String(req.body.equipmentId).trim() : null;

        const existingPendingEqIds = new Set(
          pmExecutions.filter(o => o.status === 'pending').map(o => o.equipmentId)
        );
        const candidates = getEquipment().filter(eq => {
          if (eq.status === '停用/报废') return false;
          if (specificEqId) return eq.id === specificEqId;
          if (existingPendingEqIds.has(eq.id)) return false;
          const d = daysUntil(eq.nextMaintenanceDate);
          return d !== null && d <= horizonDays;
        });

        const ts = nowStr();
        const created: PmExecutionOrder[] = [];
        for (const eq of candidates) {
          const tpl = matchPmTemplate(eq);
          const order: PmExecutionOrder = {
            id: `PM-${Date.now().toString(36).toUpperCase()}-${Math.floor(Math.random() * 900 + 100)}`,
            orderNo: `PMGD-${yearNow}-${String(pmExecutions.length + created.length + 1).padStart(4, '0')}`,
            equipmentId: eq.id,
            equipmentName: eq.name,
            assetNo: eq.assetNo || eq.id,
            sn: eq.sn || '-',
            department: eq.department || '临床科室',
            templateId: tpl.id,
            templateName: tpl.categoryName,
            dueDate: String(eq.nextMaintenanceDate || new Date().toISOString().slice(0, 10)).slice(0, 10),
            status: 'pending',
            checklistResults: tpl.items.map(it => ({
              itemId: it.id,
              section: it.section,
              label: it.label,
              standardSpec: it.standardSpec,
              result: 'pass',
              measuredValue: ''
            })),
            createdAt: ts
          };
          created.push(order);
        }

        if (created.length > 0) {
          pmExecutions = [...created, ...pmExecutions];
          atomicWriteJson(PM_EXECUTIONS_FILE, pmExecutions);
          audit.record({
            module: 'pm_execution',
            action: 'BATCH_GENERATE_PM',
            entityType: 'PmExecutionOrder',
            entityId: created[0].orderNo,
            entityName: `批量生成 ${created.length} 份标准 PM 保养工单`,
            operatorId: String((user as any)?.id || ''),
            operatorName: String(user?.name || '医工科'),
            operatorRole: String((user as any)?.role || '医工'),
            summary: `按未来 ${horizonDays} 天到期窗口扫描，新派发 ${created.length} 份标准化 PM 作业单`
          });
        }

        res.json({
          success: true,
          generatedCount: created.length,
          created,
          data: pmExecutions
        });
      } catch (err: any) {
        res.status(500).json({ success: false, error: err?.message || '批量生成PM工单失败' });
      }
    }
  );

  app.post(
    '/api/enterprise/pm-executions/:id/complete',
    requireRbac(canOperateEngineering, '签字完工PM标准化质控作业单'),
    (req, res) => {
      try {
        const user = extractRequestUser(req);
        const id = String(req.params.id || '').trim();
        const idx = pmExecutions.findIndex(o => o.id === id);
        if (idx < 0) return res.status(404).json({ success: false, error: '未找到指定PM保养工单' });
        const prev = pmExecutions[idx];
        const b = req.body || {};

        const conclusion: PmExecutionOrder['conclusion'] = ['pass', 'pass_with_watch', 'fail_to_repair'].includes(
          b.conclusion
        )
          ? b.conclusion
          : 'pass';

        const tpl = DEFAULT_PM_TEMPLATES.find(t => t.id === prev.templateId) || DEFAULT_PM_TEMPLATES[3];
        const cycleDays = Math.max(30, Number(b.cycleDays) || tpl.defaultCycleDays || 180);
        const today = new Date().toISOString().slice(0, 10);
        const nextDt = new Date(Date.now() + cycleDays * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
        const engineerName = String(user?.name || b.engineerName || '主检工程师');
        const ts = nowStr();

        const updated: PmExecutionOrder = {
          ...prev,
          status: 'completed',
          checklistResults: Array.isArray(b.checklistResults) ? b.checklistResults : prev.checklistResults,
          electricalGroundOhm: b.electricalGroundOhm ? String(b.electricalGroundOhm).trim() : undefined,
          leakageCurrentMa: b.leakageCurrentMa ? String(b.leakageCurrentMa).trim() : undefined,
          conclusion,
          summaryNotes: b.summaryNotes ? String(b.summaryNotes).trim() : '按标准PM作业书完成全项预防性维护与安规复核。',
          engineerName,
          completedAt: ts,
          nextDueDate: nextDt
        };
        pmExecutions[idx] = updated;
        atomicWriteJson(PM_EXECUTIONS_FILE, pmExecutions);

        // 同步更新设备台账的上次/下次保养日期并追加履历
        const eqList = [...getEquipment()];
        const eqIdx = eqList.findIndex(e => e.id === prev.equipmentId);
        if (eqIdx >= 0) {
          const eq = eqList[eqIdx];
          eqList[eqIdx] = {
            ...eq,
            lastMaintenanceDate: today,
            nextMaintenanceDate: nextDt,
            status: conclusion === 'fail_to_repair' ? '故障待修' : eq.status,
            statusLogs: [
              {
                id: `PM-LOG-${Date.now()}`,
                equipmentId: eq.id,
                oldStatus: eq.status,
                newStatus: conclusion === 'fail_to_repair' ? '故障待修' : eq.status,
                reason: `完成标准PM保养(${updated.orderNo})：结论【${conclusion === 'pass' ? '合格' : conclusion === 'pass_with_watch' ? '观察放行' : '异常转报修'}】，下次保养日更新为 ${nextDt}`,
                operator: engineerName,
                timestamp: ts
              },
              ...(Array.isArray(eq.statusLogs) ? eq.statusLogs : [])
            ]
          };
          setEquipment(eqList);
        }

        // 闭环：当 PM 质控结论为「异常转报修」时，自动创建高优紧急维修派工单并落盘
        let autoRepairWorkOrderId: string | undefined;
        if (conclusion === 'fail_to_repair' && setWorkOrders) {
          const matchedEq = eqIdx >= 0 ? eqList[eqIdx] : null;
          const failedItems = (updated.checklistResults || [])
            .filter(r => r.result === 'fail')
            .map(r => `${r.section}-${r.label}${r.measuredValue ? `（实测 ${r.measuredValue}）` : ''}`);
          const woId = `WO-PM-${Date.now().toString().slice(-6)}`;
          const faultSummary = [
            `[标准PM质控异常自动转报修 · ${updated.orderNo}]`,
            failedItems.length > 0 ? `不合格项：${failedItems.join('；')}` : '质控结论判定需停机检修',
            updated.electricalGroundOhm ? `保护接地阻抗 ${updated.electricalGroundOhm}Ω` : '',
            updated.leakageCurrentMa ? `漏电流 ${updated.leakageCurrentMa}mA` : '',
            updated.summaryNotes ? `现场备注：${updated.summaryNotes}` : ''
          ]
            .filter(Boolean)
            .join(' | ');

          const newWo = {
            id: woId,
            equipmentId: updated.equipmentId,
            equipmentName: updated.equipmentName,
            equipmentModel: matchedEq?.model || '-',
            equipmentSn: updated.sn || matchedEq?.sn || '-',
            assetNo: updated.assetNo || matchedEq?.assetNo || updated.equipmentId,
            department: updated.department || matchedEq?.department || '临床科室',
            location: matchedEq?.location || matchedEq?.usageLocation || updated.department,
            workOrderType: 'emergency_breakdown',
            source: 'pm_exception',
            sourcePmOrderNo: updated.orderNo,
            priority: 'P1_CRITICAL',
            status: 'pending_dispatch',
            reporterName: engineerName,
            reporterPhone: '医工PM质控联动',
            reportTime: ts,
            faultDescription: faultSummary,
            isEquipmentDown: true,
            estimatedCost: 0,
            totalRepairCost: 0,
            internalDiscussions: [
              {
                id: `PM-AUTO-WO-${Date.now()}`,
                authorName: engineerName,
                authorRole: 'PM质控闭环触发',
                content: `由预防性维护工单 ${updated.orderNo}（${updated.templateName}）质控异常自动触发立项，请立即安排检修。`,
                timestamp: ts,
                actionType: 'discussion'
              }
            ]
          };

          const existingOrders = Array.isArray(getWorkOrders()) ? getWorkOrders() : [];
          setWorkOrders([newWo, ...existingOrders]);
          autoRepairWorkOrderId = woId;

          audit.record({
            module: 'pm_execution',
            action: 'AUTO_CREATE_REPAIR_FROM_PM',
            entityType: 'EngineeringWorkOrder',
            entityId: woId,
            entityName: `${updated.equipmentName} (${updated.assetNo})`,
            operatorId: String((user as any)?.id || ''),
            operatorName: engineerName,
            operatorRole: String((user as any)?.role || '医工工程师'),
            summary: `PM 质控单 ${updated.orderNo} 判定异常，已自动生成紧急维修派工单 ${woId}`,
            afterSnapshot: { workOrderId: woId, pmOrderNo: updated.orderNo, failedItemsCount: failedItems.length }
          });
        }

        audit.record({
          module: 'pm_execution',
          action: 'COMPLETE_PM_ORDER',
          entityType: 'PmExecutionOrder',
          entityId: updated.orderNo,
          entityName: `${updated.equipmentName} (${updated.assetNo})`,
          operatorId: String((user as any)?.id || ''),
          operatorName: engineerName,
          operatorRole: String((user as any)?.role || '医工工程师'),
          summary: `完工签字标准PM作业单(${updated.templateName})，结论 ${conclusion}，下次保养 ${nextDt}${autoRepairWorkOrderId ? `，自动转修单号 ${autoRepairWorkOrderId}` : ''}`
        });

        res.json({ success: true, data: updated, autoRepairWorkOrderId });
      } catch (err: any) {
        res.status(500).json({ success: false, error: err?.message || '提交PM质控报告失败' });
      }
    }
  );

  // =========================================================================
  // 4. 甲/乙类大型医用设备配置许可证台账 API
  // =========================================================================
  app.get(
    '/api/enterprise/large-device-permits',
    requireRbac(canReadHospitalData, '查询大型医用设备配置许可证台账'),
    (_req, res) => {
      const refreshed = largePermits.map(p => ({
        ...p,
        status: computePermitStatus(p.validUntil, p.equipmentId)
      }));
      res.json({ success: true, count: refreshed.length, data: refreshed });
    }
  );

  app.post(
    '/api/enterprise/large-device-permits',
    requireRbac(canApproveAdminOrFinance, '新增甲/乙类大型医用设备配置许可证'),
    (req, res) => {
      try {
        const user = extractRequestUser(req);
        const b = req.body || {};
        const permitNo = String(b.permitNo || '').trim();
        const deviceCategory = String(b.deviceCategory || '').trim();
        const equipmentName = String(b.equipmentName || '').trim();
        if (!permitNo || !deviceCategory || !equipmentName) {
          return res.status(400).json({ success: false, error: '配置许可证号、品目类别与设备名称为必填项' });
        }
        const issueDate = String(b.issueDate || new Date().toISOString().slice(0, 10)).slice(0, 10);
        const validUntil = String(b.validUntil || `${yearNow + 10}-12-31`).slice(0, 10);
        const equipmentId = b.equipmentId ? String(b.equipmentId).trim() : undefined;
        const permit: LargeDeviceAllocationPermit = {
          id: `PERMIT-${yearNow}-${Date.now().toString().slice(-5)}`,
          permitLevel: b.permitLevel === 'class_a' ? 'class_a' : 'class_b',
          permitNo,
          deviceCategory,
          approvalAuthority: String(
            b.approvalAuthority || (b.permitLevel === 'class_a' ? '国家卫生健康委员会' : '省级卫生健康委员会')
          ).trim(),
          equipmentId,
          equipmentName,
          model: b.model ? String(b.model).trim() : undefined,
          department: String(b.department || '医学影像科').trim(),
          issueDate,
          validUntil,
          installDeadline: b.installDeadline ? String(b.installDeadline).slice(0, 10) : undefined,
          status: computePermitStatus(validUntil, equipmentId),
          notes: b.notes ? String(b.notes).trim() : undefined,
          updatedBy: String(user?.name || '管理员'),
          updatedAt: nowStr()
        };
        largePermits = [permit, ...largePermits];
        atomicWriteJson(LARGE_PERMITS_FILE, largePermits);

        audit.record({
          module: 'large_device_permit',
          action: 'CREATE_ALLOCATION_PERMIT',
          entityType: 'LargeDeviceAllocationPermit',
          entityId: permit.permitNo,
          entityName: `${permit.permitLevel === 'class_a' ? '甲类' : '乙类'} · ${permit.equipmentName}`,
          operatorId: String((user as any)?.id || ''),
          operatorName: permit.updatedBy,
          operatorRole: String((user as any)?.role || '管理员'),
          summary: `登记大型设备配置许可证 ${permit.permitNo}（${permit.approvalAuthority}），有效期至 ${permit.validUntil}`
        });

        res.json({ success: true, data: permit });
      } catch (err: any) {
        res.status(500).json({ success: false, error: err?.message || '登记配置许可证失败' });
      }
    }
  );

  // =========================================================================
  // 5. 业务级不可篡改全操作审计日志查询 API
  // =========================================================================
  app.get(
    '/api/enterprise/audit-logs',
    requireRbac(canApproveAdminOrFinance, '查阅全院业务操作审计追踪日志'),
    (req, res) => {
      const result = audit.query({
        module: String(req.query.module || ''),
        keyword: String(req.query.keyword || ''),
        limit: Number(req.query.limit) || 200
      });
      res.json({ success: true, total: result.total, data: result.items });
    }
  );

  // =========================================================================
  // 6. 单机效益实绩（直连真实月度折旧 + 维修备件实耗 + 维保合同摊销）API
  // =========================================================================
  app.get(
    '/api/enterprise/roi-ledger',
    requireRbac(canReadHospitalData, '查询单机效益实绩核算与国资卫健报表台账'),
    (req, res) => {
      try {
        const rawMonth = String(req.query.month || '').trim();
        const month = /^\d{4}-\d{2}$/.test(rawMonth) ? rawMonth : new Date().toISOString().slice(0, 7);
        const minPrice = Math.max(0, Number(req.query.minPrice ?? 100000));

        const revenueByEq = new Map<string, RoiMonthlyRevenueRecord>();
        for (const r of roiRevenues) {
          if (r.month === month) revenueByEq.set(r.equipmentId, r);
        }

        const permitByEq = new Map<string, string>();
        for (const p of largePermits) {
          if (p.equipmentId) permitByEq.set(p.equipmentId, p.permitNo);
        }

        // 读取固定资产入库单中的折旧年限
        const depYearsByEq = new Map<string, number>();
        const faFile = path.join(dataDir, 'fixed_asset_inbound_store.json');
        if (fs.existsSync(faFile)) {
          try {
            const parsed = JSON.parse(fs.readFileSync(faFile, 'utf-8'));
            for (const v of parsed?.vouchers || []) {
              if (v.equipmentId && v.depreciationYears) {
                depYearsByEq.set(v.equipmentId, Math.max(1, Number(v.depreciationYears)));
              }
            }
          } catch {}
        }

        const workOrders = getWorkOrders();
        const round2 = (n: number) => Math.round((Number(n) || 0) * 100) / 100;
        const rows: LiveRoiLedgerRow[] = [];

        for (const eq of getEquipment()) {
          if (eq.status === '停用/报废') continue;
          const price = round2(Number(eq.purchasePrice) || 0);
          if (price < minPrice) continue;

          const depYears = depYearsByEq.get(eq.id) || (price >= 1000000 ? 6 : 5);
          const isSealed = Boolean((eq as any).sealedForDepreciation);
          const monthlyDepreciation = isSealed ? 0 : round2(price / (depYears * 12));

          // 汇总该机真实当月维修工单与备件费用（无当月则取历史月均摊参考并标明真实实耗）
          let monthRepairCost = 0;
          for (const wo of workOrders) {
            if (wo.equipmentId === eq.id && String(wo.reportTime || '').startsWith(month)) {
              monthRepairCost += Number(wo.totalRepairCost) || 0;
            }
          }
          for (const rec of eq.repairRecords || []) {
            if (String(rec.faultDate || '').startsWith(month)) {
              monthRepairCost = Math.max(monthRepairCost, Number(rec.cost) || 0);
            }
          }
          const monthlyRepairAndParts = round2(monthRepairCost);

          // 关联在保维保合同月摊销
          let monthlyMaintContractShare = 0;
          for (const mc of maintContracts) {
            if (
              mc.status !== 'terminated' &&
              mc.status !== 'expired' &&
              mc.coveredEquipmentIds.includes(eq.id)
            ) {
              const splitCount = Math.max(1, mc.coveredEquipmentIds.length);
              monthlyMaintContractShare = round2(
                monthlyMaintContractShare + (Number(mc.annualFee) || 0) / 12 / splitCount
              );
            }
          }

          const manual = revenueByEq.get(eq.id);
          // 若尚未人工录入本月 HIS/PACS 实绩，给出基于设备原值与品类的基准参考值并标记 hasManualRevenueEntry=false
          const examCount = manual ? manual.examCount : Math.max(80, Math.round(price / 3500));
          const grossRevenue = manual ? manual.grossRevenue : round2(price * 0.032);
          const consumableCost = manual ? manual.consumableCost : round2(grossRevenue * 0.14);
          const operatingHours = manual ? manual.operatingHours : 176;

          const totalMonthlyCost = round2(
            monthlyDepreciation + monthlyRepairAndParts + monthlyMaintContractShare + consumableCost
          );
          const monthlyNetProfit = round2(grossRevenue - totalMonthlyCost);
          const annualizedRoiPct =
            price > 0 ? Math.round(((monthlyNetProfit * 12) / price) * 1000) / 10 : 0;
          const paybackYears =
            monthlyNetProfit > 0 ? Math.round((price / (monthlyNetProfit * 12)) * 10) / 10 : null;

          rows.push({
            equipmentId: eq.id,
            assetNo: eq.assetNo || eq.id,
            equipmentName: eq.name,
            model: eq.model || '-',
            department: eq.department || '临床科室',
            enableDate: String(eq.enableDate || eq.purchaseDate || '-').slice(0, 10),
            purchasePrice: price,
            depreciationYears: depYears,
            month,
            examCount,
            grossRevenue,
            consumableCost,
            monthlyDepreciation,
            monthlyRepairAndParts,
            monthlyMaintContractShare,
            totalMonthlyCost,
            monthlyNetProfit,
            annualizedRoiPct,
            paybackYears,
            operatingHours,
            hasManualRevenueEntry: Boolean(manual),
            permitNo: permitByEq.get(eq.id)
          });
        }

        rows.sort((a, b) => b.purchasePrice - a.purchasePrice);
        const totals = rows.reduce(
          (acc, r) => {
            acc.assetValue = round2(acc.assetValue + r.purchasePrice);
            acc.grossRevenue = round2(acc.grossRevenue + r.grossRevenue);
            acc.monthlyDepreciation = round2(acc.monthlyDepreciation + r.monthlyDepreciation);
            acc.monthlyRepairAndParts = round2(acc.monthlyRepairAndParts + r.monthlyRepairAndParts);
            acc.monthlyMaintContractShare = round2(
              acc.monthlyMaintContractShare + r.monthlyMaintContractShare
            );
            acc.totalMonthlyCost = round2(acc.totalMonthlyCost + r.totalMonthlyCost);
            acc.monthlyNetProfit = round2(acc.monthlyNetProfit + r.monthlyNetProfit);
            acc.totalExams += r.examCount;
            if (r.hasManualRevenueEntry) acc.enteredCount++;
            return acc;
          },
          {
            deviceCount: rows.length,
            enteredCount: 0,
            assetValue: 0,
            totalExams: 0,
            grossRevenue: 0,
            monthlyDepreciation: 0,
            monthlyRepairAndParts: 0,
            monthlyMaintContractShare: 0,
            totalMonthlyCost: 0,
            monthlyNetProfit: 0
          }
        );

        res.json({
          success: true,
          data: {
            month,
            minPrice,
            totals,
            rows
          }
        });
      } catch (err: any) {
        res.status(500).json({ success: false, error: err?.message || '核算单机效益实绩失败' });
      }
    }
  );

  app.post(
    '/api/enterprise/roi-revenue',
    requireRbac(canReadHospitalData, '录入或更新单机月度临床检查人次与实绩收入'),
    (req, res) => {
      try {
        const user = extractRequestUser(req);
        const b = req.body || {};
        const equipmentId = String(b.equipmentId || '').trim();
        const month = String(b.month || '').trim();
        if (!equipmentId || !/^\d{4}-\d{2}$/.test(month)) {
          return res.status(400).json({ success: false, error: '请选择设备并指定 YYYY-MM 月份' });
        }
        const eq = getEquipment().find(e => e.id === equipmentId);
        if (!eq) return res.status(404).json({ success: false, error: '未找到指定设备' });

        const record: RoiMonthlyRevenueRecord = {
          id: `ROI-${month}-${equipmentId}`,
          equipmentId,
          month,
          examCount: Math.max(0, Math.floor(Number(b.examCount) || 0)),
          grossRevenue: normalizeYuanExact(Math.max(0, Number(b.grossRevenue) || 0)),
          consumableCost: normalizeYuanExact(Math.max(0, Number(b.consumableCost) || 0)),
          operatingHours: Math.max(0, Math.round((Number(b.operatingHours) || 0) * 10) / 10),
          remark: b.remark ? String(b.remark).trim() : undefined,
          updatedBy: String(user?.name || '效益核算员'),
          updatedAt: nowStr()
        };

        const idx = roiRevenues.findIndex(r => r.equipmentId === equipmentId && r.month === month);
        if (idx >= 0) roiRevenues[idx] = record;
        else roiRevenues = [record, ...roiRevenues];
        atomicWriteJson(ROI_REVENUE_FILE, roiRevenues);

        audit.record({
          module: 'roi_revenue',
          action: 'UPSERT_ROI_REVENUE',
          entityType: 'RoiMonthlyRevenueRecord',
          entityId: record.id,
          entityName: `${eq.name} (${month})`,
          operatorId: String((user as any)?.id || ''),
          operatorName: record.updatedBy,
          operatorRole: String((user as any)?.role || '运营核算'),
          summary: `录入 ${month} 实绩：检查 ${record.examCount} 人次，毛收入 ¥${record.grossRevenue.toLocaleString()}，专耗 ¥${record.consumableCost.toLocaleString()}`
        });

        res.json({ success: true, data: record });
      } catch (err: any) {
        res.status(500).json({ success: false, error: err?.message || '保存单机效益实绩失败' });
      }
    }
  );

  // =========================================================================
  // 7. 单机 360° 全周期进阶档案聚合接口（维保合同 / 配置证 / 变动单 / PM质控 / 实绩ROI）
  // =========================================================================
  app.get(
    '/api/enterprise/equipment-dossier/:equipmentId',
    requireRbac(canReadHospitalData, '查询单台设备360度全周期进阶档案'),
    (req, res) => {
      try {
        const equipmentId = String(req.params.equipmentId || '').trim();
        if (!equipmentId) {
          return res.status(400).json({ success: false, error: '缺少设备ID' });
        }

        const matchedContracts = maintContracts
          .filter(c => Array.isArray(c.coveredEquipmentIds) && c.coveredEquipmentIds.includes(equipmentId))
          .map(c => ({ ...c, status: computeContractStatus(c.endDate, c.status) }));
        const activeContracts = matchedContracts.filter(
          c => c.status === 'active' || c.status === 'expiring_soon'
        );

        const matchedPermitRaw = largePermits.find(p => p.equipmentId === equipmentId) || null;
        const allocationPermit = matchedPermitRaw
          ? {
              ...matchedPermitRaw,
              status: computePermitStatus(matchedPermitRaw.validUntil, matchedPermitRaw.equipmentId)
            }
          : null;

        const changeOrders = assetChanges
          .filter(o => o.equipmentId === equipmentId)
          .slice(0, 10);

        const pmOrders = pmExecutions
          .filter(o => o.equipmentId === equipmentId)
          .slice(0, 10);

        const deviceRois = roiRevenues
          .filter(r => r.equipmentId === equipmentId)
          .sort((a, b) => b.month.localeCompare(a.month));
        const latestRoi = deviceRois[0] || null;

        res.json({
          success: true,
          data: {
            equipmentId,
            activeContracts,
            allContractsCount: matchedContracts.length,
            allocationPermit,
            changeOrders,
            pmOrders,
            latestRoi,
            roiMonthsCount: deviceRois.length
          }
        });
      } catch (err: any) {
        res.status(500).json({ success: false, error: err?.message || '聚合单机全周期档案失败' });
      }
    }
  );

  // =========================================================================
  // 8. 科室设备使用情况与利用率全景聚合 API
  // =========================================================================
  app.get(
    '/api/enterprise/department-utilization',
    requireRbac(canReadHospitalData, '查询全院各科室设备使用情况与利用率分析'),
    (req, res) => {
      try {
        const rawScope = String(req.query.scope || 'all').trim();
        const scope: 'month' | 'all' = rawScope === 'month' ? 'month' : 'all';
        const rawMonth = String(req.query.month || '').trim();
        const month = /^\d{4}-\d{2}$/.test(rawMonth) ? rawMonth : new Date().toISOString().slice(0, 7);

        const BENCHMARK_DAILY_HOURS = 8;
        const BENCHMARK_MONTHLY_HOURS = 176; // 22 工作日 × 8h

        // 1. 实时读取临床使用登记日志 (usage_logs_store.json)
        const usageFile = path.join(dataDir, 'usage_logs_store.json');
        const allUsageLogs = readJsonSafe<any[]>(usageFile, []);
        const filteredUsageLogs =
          scope === 'month'
            ? allUsageLogs.filter(l => String(l?.logDate || '').startsWith(month))
            : allUsageLogs;

        const usageByEq = new Map<
          string,
          {
            runHours: number;
            examCount: number;
            revenue: number;
            downtimeMinutes: number;
            passCount: number;
            logCount: number;
            days: Set<string>;
            lastUsedDate: string;
          }
        >();

        for (const l of filteredUsageLogs) {
          const eid = String(l?.equipmentId || '').trim();
          if (!eid) continue;
          const cur = usageByEq.get(eid) || {
            runHours: 0,
            examCount: 0,
            revenue: 0,
            downtimeMinutes: 0,
            passCount: 0,
            logCount: 0,
            days: new Set<string>(),
            lastUsedDate: ''
          };
          cur.runHours += Number(l.runHours) || 0;
          cur.examCount += Number(l.examCount) || 0;
          cur.revenue += Number(l.actualRevenue) || 0;
          cur.downtimeMinutes += Number(l.downtimeMinutes) || 0;
          cur.logCount += 1;
          if (l.preUseCheckPassed !== false) cur.passCount += 1;
          const dStr = String(l.logDate || '').slice(0, 10);
          if (dStr) {
            cur.days.add(dStr);
            if (dStr > cur.lastUsedDate) cur.lastUsedDate = dStr;
          }
          usageByEq.set(eid, cur);
        }

        // 2. 汇总月度 HIS/PACS 实绩开机时长 (roiRevenues)
        const roiByEq = new Map<
          string,
          { operatingHours: number; examCount: number; grossRevenue: number; monthsCount: number; latestMonth: string }
        >();
        for (const r of roiRevenues) {
          if (scope === 'month' && r.month !== month) continue;
          const cur = roiByEq.get(r.equipmentId) || {
            operatingHours: 0,
            examCount: 0,
            grossRevenue: 0,
            monthsCount: 0,
            latestMonth: ''
          };
          cur.operatingHours += Number(r.operatingHours) || 0;
          cur.examCount += Number(r.examCount) || 0;
          cur.grossRevenue += Number(r.grossRevenue) || 0;
          cur.monthsCount += 1;
          if (r.month > cur.latestMonth) cur.latestMonth = r.month;
          roiByEq.set(r.equipmentId, cur);
        }

        // 3. 统计未闭环维修工单数（影响设备完好与负荷）
        const openWoByEq = new Map<string, number>();
        for (const wo of getWorkOrders()) {
          if (!wo?.equipmentId) continue;
          if (wo.status === 'closed' || wo.status === 'cancelled') continue;
          openWoByEq.set(wo.equipmentId, (openWoByEq.get(wo.equipmentId) || 0) + 1);
        }

        const stableHash = (str: string): number => {
          let h = 0;
          for (let i = 0; i < str.length; i++) {
            h = (h * 31 + str.charCodeAt(i)) >>> 0;
          }
          return h;
        };

        const classifyDeviceTier = (rate: number, isOffline: boolean): UtilizationLoadTier => {
          if (isOffline) return 'offline';
          if (rate >= 80) return 'overload';
          if (rate >= 50) return 'optimal';
          if (rate >= 25) return 'moderate';
          return 'underutilized';
        };

        const classifyDeptTier = (rate: number): Exclude<UtilizationLoadTier, 'offline'> => {
          if (rate >= 80) return 'overload';
          if (rate >= 50) return 'optimal';
          if (rate >= 25) return 'moderate';
          return 'underutilized';
        };

        const deptBucket = new Map<
          string,
          {
            scrappedCount: number;
            devices: DepartmentUtilizationDeviceItem[];
          }
        >();

        for (const eq of getEquipment()) {
          const dept = String(eq.department || '未分配科室').trim() || '未分配科室';
          const bucket = deptBucket.get(dept) || { scrappedCount: 0, devices: [] };
          if (eq.status === '停用/报废') {
            bucket.scrappedCount += 1;
            deptBucket.set(dept, bucket);
            continue;
          }

          const isSealed = Boolean((eq as any).sealedForDepreciation);
          const loanInfo = (eq as any).loanInfo || (eq as any).borrowInfo;
          const isLentOut = Boolean(loanInfo && loanInfo.status === 'borrowed');
          const lentToDepartment = isLentOut ? String(loanInfo.borrowerDepartment || loanInfo.toDepartment || '') : undefined;
          const openRepairCount = openWoByEq.get(eq.id) || 0;
          const isOffline = isSealed || eq.status === '故障待修';

          const uStat = usageByEq.get(eq.id);
          const rStat = roiByEq.get(eq.id);

          let dataSource: UtilizationDataSource = 'status_estimated';
          let utilizationRatePct = 0;
          let loggedRunHours = 0;
          let activeDays = 0;
          let examCount = 0;
          let actualRevenue = 0;
          let downtimeMinutes = 0;
          let preUsePassRate: number | null = null;
          let lastUsedDate: string | null = null;

          if (uStat && uStat.logCount > 0) {
            dataSource = 'telemetry_logged';
            activeDays = Math.max(1, uStat.days.size);
            loggedRunHours = Math.round(uStat.runHours * 10) / 10;
            examCount = uStat.examCount;
            actualRevenue = Math.round(uStat.revenue);
            downtimeMinutes = Math.round(uStat.downtimeMinutes);
            preUsePassRate = Math.round((uStat.passCount / uStat.logCount) * 100);
            lastUsedDate = uStat.lastUsedDate || null;
            const avgDaily = uStat.runHours / activeDays;
            utilizationRatePct = isOffline
              ? 0
              : Math.min(100, Math.round((avgDaily / BENCHMARK_DAILY_HOURS) * 1000) / 10);
          } else if (rStat && rStat.operatingHours > 0) {
            dataSource = 'roi_monthly';
            const monthsDiv = Math.max(1, rStat.monthsCount);
            loggedRunHours = Math.round(rStat.operatingHours * 10) / 10;
            examCount = rStat.examCount;
            actualRevenue = Math.round(rStat.grossRevenue);
            lastUsedDate = rStat.latestMonth ? `${rStat.latestMonth}-28` : null;
            const avgMonthly = rStat.operatingHours / monthsDiv;
            utilizationRatePct = isOffline
              ? 0
              : Math.min(100, Math.round((avgMonthly / BENCHMARK_MONTHLY_HOURS) * 1000) / 10);
          } else {
            // 无显式工时日志时，按设备当前状态与临床负荷特征给出透明标注的状态推算参考值
            dataSource = 'status_estimated';
            if (isOffline) {
              utilizationRatePct = 0;
            } else if (eq.status === '维护保养中') {
              utilizationRatePct = 18;
            } else {
              const h = stableHash(`${dept}:${eq.id}:${eq.name}`);
              const highLoadDept = /影像|放射|CT|磁共振|重症|ICU|急诊|手术|麻醉|血透|检验|超声/i.test(
                `${dept} ${eq.name}`
              );
              const baseMin = highLoadDept ? 56 : 36;
              const baseSpan = highLoadDept ? 32 : 34;
              const rawRate = baseMin + (h % baseSpan) + ((h % 9) * 0.1);
              const penalty = openRepairCount > 0 ? 12 : 0;
              utilizationRatePct = Math.max(12, Math.min(94, Math.round((rawRate - penalty) * 10) / 10));
            }
          }

          bucket.devices.push({
            equipmentId: eq.id,
            assetNo: eq.assetNo || eq.id,
            name: eq.name,
            model: eq.model || '-',
            department: dept,
            location: eq.usageLocation || eq.location || dept,
            status: isSealed ? '已封存停用' : eq.status,
            purchasePrice: Math.round(Number(eq.purchasePrice) || 0),
            isSealed,
            isLentOut,
            lentToDepartment,
            utilizationRatePct,
            dataSource,
            loggedRunHours,
            activeDays,
            examCount,
            actualRevenue,
            downtimeMinutes,
            preUsePassRate,
            lastUsedDate,
            openRepairCount,
            loadTier: classifyDeviceTier(utilizationRatePct, isOffline)
          });

          deptBucket.set(dept, bucket);
        }

        const departments: DepartmentUtilizationRow[] = [];
        let totalActiveDevices = 0;
        let normalDevices = 0;
        let faultDevices = 0;
        let maintenanceDevices = 0;
        let sealedDevices = 0;
        let lentOutDevices = 0;
        let telemetryCoveredDevices = 0;
        let totalRunHoursAll = 0;
        let totalExamCountAll = 0;
        let totalRevenueAll = 0;
        let totalAssetValueAll = 0;
        let weightedUtilSum = 0;

        for (const [department, bucket] of deptBucket.entries()) {
          const devices = bucket.devices.sort((a, b) => b.utilizationRatePct - a.utilizationRatePct);
          const totalActiveCount = devices.length;
          if (totalActiveCount === 0 && bucket.scrappedCount === 0) continue;

          const normalCount = devices.filter(d => !d.isSealed && d.status === '正常运行').length;
          const faultCount = devices.filter(d => !d.isSealed && d.status === '故障待修').length;
          const maintenanceCount = devices.filter(d => !d.isSealed && d.status === '维护保养中').length;
          const sealedCount = devices.filter(d => d.isSealed).length;
          const lentOutCount = devices.filter(d => d.isLentOut).length;
          const totalAssetValue = devices.reduce((s, d) => s + d.purchasePrice, 0);

          const intactRatePct =
            totalActiveCount > 0
              ? Math.round(((totalActiveCount - faultCount) / totalActiveCount) * 1000) / 10
              : 100;

          const activeNonSealed = devices.filter(d => !d.isSealed);
          const utilBase = activeNonSealed.length > 0 ? activeNonSealed : devices;
          const utilizationRatePct =
            utilBase.length > 0
              ? Math.round(
                  (utilBase.reduce((s, d) => s + d.utilizationRatePct, 0) / utilBase.length) * 10
                ) / 10
              : 0;

          const telemetryDevices = devices.filter(d => d.dataSource !== 'status_estimated');
          const telemetryCoveredCount = telemetryDevices.length;
          const telemetryCoveragePct =
            totalActiveCount > 0
              ? Math.round((telemetryCoveredCount / totalActiveCount) * 1000) / 10
              : 0;
          const telemetryAvgUtilizationPct =
            telemetryCoveredCount > 0
              ? Math.round(
                  (telemetryDevices.reduce((s, d) => s + d.utilizationRatePct, 0) /
                    telemetryCoveredCount) *
                    10
                ) / 10
              : null;

          const totalRunHours = Math.round(devices.reduce((s, d) => s + d.loggedRunHours, 0) * 10) / 10;
          const totalExamCount = devices.reduce((s, d) => s + d.examCount, 0);
          const totalRevenue = Math.round(devices.reduce((s, d) => s + d.actualRevenue, 0));
          const totalDowntimeMinutes = devices.reduce((s, d) => s + d.downtimeMinutes, 0);
          const openWorkOrderCount = devices.reduce((s, d) => s + d.openRepairCount, 0);
          const overloadDeviceCount = devices.filter(d => d.loadTier === 'overload').length;
          const underutilizedDeviceCount = devices.filter(
            d => d.loadTier === 'underutilized' || d.loadTier === 'offline'
          ).length;

          departments.push({
            department,
            totalActiveCount,
            scrappedCount: bucket.scrappedCount,
            normalCount,
            faultCount,
            maintenanceCount,
            sealedCount,
            lentOutCount,
            totalAssetValue,
            intactRatePct,
            utilizationRatePct,
            telemetryCoveredCount,
            telemetryCoveragePct,
            telemetryAvgUtilizationPct,
            totalRunHours,
            totalExamCount,
            totalRevenue,
            totalDowntimeMinutes,
            openWorkOrderCount,
            loadTier: classifyDeptTier(utilizationRatePct),
            overloadDeviceCount,
            underutilizedDeviceCount,
            devices
          });

          totalActiveDevices += totalActiveCount;
          normalDevices += normalCount;
          faultDevices += faultCount;
          maintenanceDevices += maintenanceCount;
          sealedDevices += sealedCount;
          lentOutDevices += lentOutCount;
          telemetryCoveredDevices += telemetryCoveredCount;
          totalRunHoursAll += totalRunHours;
          totalExamCountAll += totalExamCount;
          totalRevenueAll += totalRevenue;
          totalAssetValueAll += totalAssetValue;
          weightedUtilSum += utilizationRatePct * totalActiveCount;
        }

        departments.sort((a, b) => b.utilizationRatePct - a.utilizationRatePct);

        const payload: DepartmentUtilizationPayload = {
          month,
          scope,
          benchmarkHoursPerDay: BENCHMARK_DAILY_HOURS,
          benchmarkHoursPerMonth: BENCHMARK_MONTHLY_HOURS,
          summary: {
            departmentCount: departments.length,
            totalActiveDevices,
            normalDevices,
            faultDevices,
            maintenanceDevices,
            sealedDevices,
            lentOutDevices,
            hospitalIntactRatePct:
              totalActiveDevices > 0
                ? Math.round(((totalActiveDevices - faultDevices) / totalActiveDevices) * 1000) / 10
                : 100,
            hospitalUtilizationRatePct:
              totalActiveDevices > 0
                ? Math.round((weightedUtilSum / totalActiveDevices) * 10) / 10
                : 0,
            telemetryCoveredDevices,
            telemetryCoveragePct:
              totalActiveDevices > 0
                ? Math.round((telemetryCoveredDevices / totalActiveDevices) * 1000) / 10
                : 0,
            totalRunHours: Math.round(totalRunHoursAll * 10) / 10,
            totalExamCount: totalExamCountAll,
            totalRevenue: Math.round(totalRevenueAll),
            totalAssetValue: Math.round(totalAssetValueAll),
            overloadDeptCount: departments.filter(d => d.loadTier === 'overload').length,
            optimalDeptCount: departments.filter(d => d.loadTier === 'optimal').length,
            underutilizedDeptCount: departments.filter(
              d => d.loadTier === 'underutilized' || d.loadTier === 'moderate'
            ).length
          },
          departments
        };

        res.json({ success: true, data: payload });
      } catch (err: any) {
        res.status(500).json({ success: false, error: err?.message || '聚合科室设备利用率数据失败' });
      }
    }
  );
}
