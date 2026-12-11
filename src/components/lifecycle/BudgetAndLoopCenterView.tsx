import React, { useState, useEffect, useMemo, useCallback } from 'react';
import {
  Wallet,
  RefreshCw,
  Plus,
  Search,
  CheckCircle2,
  Lock,
  ArrowRight,
  Sparkles,
  SlidersHorizontal,
  FilePlus2,
  X,
  AlertTriangle,
  ExternalLink
} from 'lucide-react';
import type { ActiveTab, AuthUser, MedicalEquipment } from '../../types';
import type { ApprovalApplication } from '../../types/approvalTypes';
import type {
  BudgetCategory,
  BudgetPoolStatus,
  BudgetReplacementDemand,
  EnrichedBudgetPool,
  LifecycleLoopOverviewPayload,
  ReplacementDemandSource,
  ReplacementDemandStatus
} from '../../types/lifecycleLoopTypes';
import { canApproveFinanceOrAuditByPolicy, canManageMasterDataByPolicy } from '../../utils/rbacPolicy';
import { FixedAssetInboundPanel } from './FixedAssetInboundPanel';
import { RiskTodoCenterPanel } from './RiskTodoCenterPanel';
import { DepartmentBudgetCollectionPanel } from './DepartmentBudgetCollectionPanel';

interface BudgetAndLoopCenterViewProps {
  equipmentList?: MedicalEquipment[];
  currentUser?: AuthUser;
  onNavigateTab?: (tab: ActiveTab) => void;
  onLaunchProcurementApproval?: (prefill: Partial<ApprovalApplication>) => void;
  showToast?: (message: string, type?: 'success' | 'info' | 'warning') => void;
}

const CATEGORY_LABELS: Record<BudgetCategory, string> = {
  equipment_purchase: '设备购置与更新',
  maintenance_repair: '维保与大修经费',
  metrology_calibration: '计量与质控检测'
};

const POOL_STATUS_LABELS: Record<BudgetPoolStatus, string> = {
  draft: '编制中',
  approved: '已批复生效',
  frozen: '已冻结'
};

const DEMAND_SOURCE_LABELS: Record<ReplacementDemandSource, string> = {
  scrap_deregistered: '报废销账回流',
  overdue_service: '超期服役老旧',
  high_repair_ratio: '高维保占比(>40%)',
  high_load_expansion: '高负荷/高频借调扩容'
};

const DEMAND_STATUS_LABELS: Record<ReplacementDemandStatus, string> = {
  pending_budget: '待纳入预算',
  included_in_budget: '已入预算待申购',
  applied: '已发起采购论证',
  deferred: '已暂缓/调剂'
};

function formatWan(amount: number): string {
  const wan = amount / 10000;
  return `${wan.toLocaleString('zh-CN', { minimumFractionDigits: 1, maximumFractionDigits: 1 })} 万`;
}

export const BudgetAndLoopCenterView: React.FC<BudgetAndLoopCenterViewProps> = ({
  equipmentList = [],
  currentUser,
  onNavigateTab,
  onLaunchProcurementApproval,
  showToast
}) => {
  const canManageBudgets = useMemo(
    () => canApproveFinanceOrAuditByPolicy(currentUser) || canManageMasterDataByPolicy(currentUser),
    [currentUser]
  );

  const [overview, setOverview] = useState<LifecycleLoopOverviewPayload | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [activeSubTab, setActiveSubTab] = useState<
    'pools' | 'dept_collection' | 'demands' | 'fixed_asset_inbound' | 'risk_todos'
  >('pools');

  // 预算池筛选
  const [yearFilter, setYearFilter] = useState<string>('all');
  const [categoryFilter, setCategoryFilter] = useState<string>('all');
  const [poolSearch, setPoolSearch] = useState<string>('');

  // 需求池筛选
  const [demandStatusFilter, setDemandStatusFilter] = useState<string>('all');
  const [demandSourceFilter, setDemandSourceFilter] = useState<string>('all');
  const [demandSearch, setDemandSearch] = useState<string>('');

  // 扫描与操作状态
  const [isScanning, setIsScanning] = useState<boolean>(false);
  const [isSaving, setIsSaving] = useState<boolean>(false);

  // 新建预算池弹窗
  const [isCreatePoolOpen, setIsCreatePoolOpen] = useState<boolean>(false);
  const [newPoolYear, setNewPoolYear] = useState<number>(new Date().getFullYear());
  const [newPoolDept, setNewPoolDept] = useState<string>('全院统筹');
  const [newPoolCategory, setNewPoolCategory] = useState<BudgetCategory>('equipment_purchase');
  const [newPoolName, setNewPoolName] = useState<string>('');
  const [newPoolAmount, setNewPoolAmount] = useState<string>('1200000');
  const [newPoolStatus, setNewPoolStatus] = useState<BudgetPoolStatus>('approved');
  const [newPoolNotes, setNewPoolNotes] = useState<string>('');

  // 调整预算池弹窗
  const [editingPool, setEditingPool] = useState<EnrichedBudgetPool | null>(null);
  const [editPoolAmount, setEditPoolAmount] = useState<string>('');
  const [editPoolStatus, setEditPoolStatus] = useState<BudgetPoolStatus>('approved');
  const [editPoolNotes, setEditPoolNotes] = useState<string>('');

  // 手工登记更新需求弹窗
  const [isCreateDemandOpen, setIsCreateDemandOpen] = useState<boolean>(false);
  const [newDemYear, setNewDemYear] = useState<number>(new Date().getFullYear());
  const [newDemSource, setNewDemSource] = useState<ReplacementDemandSource>('high_load_expansion');
  const [newDemDept, setNewDemDept] = useState<string>(currentUser?.departmentName || '医学影像科');
  const [newDemTargetName, setNewDemTargetName] = useState<string>('');
  const [newDemCount, setNewDemCount] = useState<string>('1');
  const [newDemBudget, setNewDemBudget] = useState<string>('350000');
  const [newDemPriority, setNewDemPriority] = useState<'critical' | 'high' | 'normal'>('high');
  const [newDemReason, setNewDemReason] = useState<string>('');

  // 分配预算池弹窗
  const [allocatingDemand, setAllocatingDemand] = useState<BudgetReplacementDemand | null>(null);
  const [selectedPoolIdForDemand, setSelectedPoolIdForDemand] = useState<string>('');

  const fetchOverview = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const res = await fetch('/api/lifecycle/overview');
      const json = await res.json();
      if (!res.ok || !json?.success) {
        throw new Error(json?.error || '读取年度预算与全闭环数据失败');
      }
      setOverview(json.data as LifecycleLoopOverviewPayload);
    } catch (err: any) {
      setLoadError(err?.message || '网络异常，请稍后重试');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void fetchOverview();
  }, [fetchOverview]);

  const pools = overview?.budgetPools || [];
  const demands = overview?.replacementDemands || [];

  const availableYears = useMemo(() => {
    const years = new Set<number>();
    pools.forEach(p => years.add(p.fiscalYear));
    return Array.from(years).sort((a, b) => b - a);
  }, [pools]);

  const filteredPools = useMemo(() => {
    return pools.filter(p => {
      if (yearFilter !== 'all' && String(p.fiscalYear) !== yearFilter) return false;
      if (categoryFilter !== 'all' && p.category !== categoryFilter) return false;
      if (poolSearch.trim()) {
        const q = poolSearch.trim().toLowerCase();
        const hit =
          p.name.toLowerCase().includes(q) ||
          p.department.toLowerCase().includes(q) ||
          p.id.toLowerCase().includes(q) ||
          p.ownerName.toLowerCase().includes(q);
        if (!hit) return false;
      }
      return true;
    });
  }, [pools, yearFilter, categoryFilter, poolSearch]);

  const poolTotals = useMemo(() => {
    return filteredPools.reduce(
      (acc, p) => {
        acc.allocated += p.allocatedAmount;
        acc.reserved += p.reservedAmount;
        acc.committed += p.committedAmount;
        acc.executed += p.executedAmount;
        acc.remaining += p.remainingAmount;
        return acc;
      },
      { allocated: 0, reserved: 0, committed: 0, executed: 0, remaining: 0 }
    );
  }, [filteredPools]);

  const filteredDemands = useMemo(() => {
    return demands.filter(d => {
      if (demandStatusFilter !== 'all' && d.status !== demandStatusFilter) return false;
      if (demandSourceFilter !== 'all' && d.source !== demandSourceFilter) return false;
      if (demandSearch.trim()) {
        const q = demandSearch.trim().toLowerCase();
        const hit =
          d.targetEquipmentName.toLowerCase().includes(q) ||
          d.sourceEquipmentName.toLowerCase().includes(q) ||
          d.department.toLowerCase().includes(q) ||
          d.id.toLowerCase().includes(q) ||
          (d.sourceScrapOrderId || '').toLowerCase().includes(q);
        if (!hit) return false;
      }
      return true;
    });
  }, [demands, demandStatusFilter, demandSourceFilter, demandSearch]);

  const purchasePoolsForAllocation = useMemo(
    () => pools.filter(p => p.category === 'equipment_purchase' && p.status !== 'frozen'),
    [pools]
  );

  // 创建预算池
  const handleCreatePool = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newPoolName.trim() || Number(newPoolAmount) <= 0) {
      showToast?.('请填写预算名称与有效的核定金额', 'warning');
      return;
    }
    setIsSaving(true);
    try {
      const res = await fetch('/api/lifecycle/budgets', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fiscalYear: newPoolYear,
          department: newPoolDept.trim() || '全院统筹',
          category: newPoolCategory,
          name: newPoolName.trim(),
          allocatedAmount: Number(newPoolAmount),
          status: newPoolStatus,
          ownerName: currentUser?.name || '财务资产科',
          notes: newPoolNotes.trim()
        })
      });
      const json = await res.json();
      if (!res.ok || !json?.success) {
        throw new Error(json?.error || '创建年度预算池失败');
      }
      setIsCreatePoolOpen(false);
      setNewPoolName('');
      setNewPoolNotes('');
      showToast?.(`已创建年度预算池「${json.data.name}」`, 'success');
      await fetchOverview();
    } catch (err: any) {
      showToast?.(err?.message || '创建失败', 'warning');
    } finally {
      setIsSaving(false);
    }
  };

  // 更新/批复/冻结预算池
  const handleUpdatePool = async (poolId: string, payload: Record<string, unknown>, successText: string) => {
    setIsSaving(true);
    try {
      const res = await fetch(`/api/lifecycle/budgets/${encodeURIComponent(poolId)}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
      const json = await res.json();
      if (!res.ok || !json?.success) {
        throw new Error(json?.error || '更新预算池失败');
      }
      setEditingPool(null);
      showToast?.(successText, 'success');
      await fetchOverview();
    } catch (err: any) {
      showToast?.(err?.message || '操作失败', 'warning');
    } finally {
      setIsSaving(false);
    }
  };

  // 智能扫描全院报废与高耗超期设备
  const handleScanReplacementDemands = async () => {
    setIsScanning(true);
    try {
      const res = await fetch('/api/lifecycle/replacement-demands/scan', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ targetFiscalYear: new Date().getFullYear() + 1 })
      });
      const json = await res.json();
      if (!res.ok || !json?.success) {
        throw new Error(json?.error || '扫描失败');
      }
      const addedCount = Number(json.addedCount || 0);
      showToast?.(
        addedCount > 0
          ? `智能扫描完成，新增 ${addedCount} 条报废/高耗超期设备更新需求`
          : '智能扫描完成，当前报废与高耗超期设备均已在需求池中',
        addedCount > 0 ? 'success' : 'info'
      );
      setActiveSubTab('demands');
      await fetchOverview();
    } catch (err: any) {
      showToast?.(err?.message || '扫描更新需求失败', 'warning');
    } finally {
      setIsScanning(false);
    }
  };

  // 手工登记更新需求
  const handleCreateDemand = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newDemTargetName.trim()) {
      showToast?.('请填写拟更新或增配设备名称', 'warning');
      return;
    }
    setIsSaving(true);
    try {
      const res = await fetch('/api/lifecycle/replacement-demands', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          targetFiscalYear: newDemYear,
          source: newDemSource,
          sourceEquipmentName: newDemTargetName.trim(),
          targetEquipmentName: newDemTargetName.trim(),
          department: newDemDept.trim() || '临床科室',
          targetCount: Number(newDemCount) || 1,
          estimatedBudget: Number(newDemBudget) || 100000,
          priority: newDemPriority,
          reason: newDemReason.trim() || '临床业务量增长及现有设备老化，需纳入年度预算计划更新增配。'
        })
      });
      const json = await res.json();
      if (!res.ok || !json?.success) {
        throw new Error(json?.error || '登记更新需求失败');
      }
      setIsCreateDemandOpen(false);
      setNewDemTargetName('');
      setNewDemReason('');
      showToast?.(`已登记更新需求【${json.data.id}】`, 'success');
      await fetchOverview();
    } catch (err: any) {
      showToast?.(err?.message || '登记失败', 'warning');
    } finally {
      setIsSaving(false);
    }
  };

  // 将更新需求纳入指定年度预算池
  const handleConfirmAllocateDemand = async () => {
    if (!allocatingDemand || !selectedPoolIdForDemand) {
      showToast?.('请选择目标年度预算池', 'warning');
      return;
    }
    setIsSaving(true);
    try {
      const res = await fetch(`/api/lifecycle/replacement-demands/${encodeURIComponent(allocatingDemand.id)}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          status: 'included_in_budget',
          linkedBudgetPoolId: selectedPoolIdForDemand
        })
      });
      const json = await res.json();
      if (!res.ok || !json?.success) {
        throw new Error(json?.error || '纳入预算池失败');
      }
      setAllocatingDemand(null);
      setSelectedPoolIdForDemand('');
      showToast?.(`需求【${allocatingDemand.targetEquipmentName}】已纳入年度预算池，可直接发起申购论证`, 'success');
      await fetchOverview();
    } catch (err: any) {
      showToast?.(err?.message || '操作失败', 'warning');
    } finally {
      setIsSaving(false);
    }
  };

  // 暂缓需求
  const handleDeferDemand = async (demand: BudgetReplacementDemand) => {
    try {
      const res = await fetch(`/api/lifecycle/replacement-demands/${encodeURIComponent(demand.id)}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status: 'deferred' })
      });
      const json = await res.json();
      if (!res.ok || !json?.success) throw new Error(json?.error || '更新状态失败');
      showToast?.(`已将【${demand.targetEquipmentName}】标记为暂缓/调剂解决`, 'info');
      await fetchOverview();
    } catch (err: any) {
      showToast?.(err?.message || '操作失败', 'warning');
    }
  };

  // 一键带预算发起采购申请（预算 -> 再到申请）
  const handleLaunchApprovalFromDemand = (demand: BudgetReplacementDemand) => {
    if (!onLaunchProcurementApproval) return;
    const matchedPool = pools.find(p => p.id === demand.linkedBudgetPoolId);
    onLaunchProcurementApproval({
      type: 'procurement_increase',
      applicantDepartment: demand.department,
      applicantName: currentUser?.name || demand.createdBy,
      targetEquipmentName: demand.targetEquipmentName,
      estimatedBudget: demand.estimatedBudget,
      budgetPoolId: demand.linkedBudgetPoolId,
      budgetPoolName: demand.linkedBudgetPoolName || matchedPool?.name,
      budgetAvailableSnapshot: matchedPool?.remainingAmount,
      sourceReplacementDemandId: demand.id,
      sourceScrapOrderId: demand.sourceScrapOrderId,
      clinicalNecessityReason: `[预算更新回流 ${demand.id}] ${demand.reason}${
        demand.salvageOffsetAmount ? `（原机残值参考 ¥${demand.salvageOffsetAmount.toLocaleString()}）` : ''
      }`
    });
  };

  return (
    <div className="space-y-5 pb-12">
      {/* 顶部标题与全局动作 */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 bg-white p-5 rounded-xl border border-slate-200">
        <div className="space-y-1">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-lg bg-slate-900 text-white flex items-center justify-center shrink-0">
              <Wallet className="w-4.5 h-4.5" />
            </div>
            <div>
              <h1 className="text-lg font-bold text-slate-900 tracking-tight">
                年度预算管控与全生命周期更新闭环
              </h1>
              <p className="text-xs text-slate-500">
                统筹年度设备购置/维保/计量预算池、实时核销合同与发票占额，并将报废与高耗老旧设备自动回流至下期预算与申购论证
              </p>
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0 flex-wrap">
          <button
            type="button"
            onClick={() => void fetchOverview()}
            disabled={loading}
            className="px-3 py-2 text-xs font-medium text-slate-700 bg-white hover:bg-slate-50 border border-slate-200 rounded-lg inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            刷新实况
          </button>
          {canManageBudgets && (
            <button
              type="button"
              onClick={() => void handleScanReplacementDemands()}
              disabled={isScanning}
              className="px-3 py-2 text-xs font-semibold text-blue-700 bg-blue-50 hover:bg-blue-100 border border-blue-200 rounded-lg inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
            >
              <Sparkles className="w-3.5 h-3.5" />
              {isScanning ? '全院扫描中...' : '智能扫描报废与高耗超期'}
            </button>
          )}
          {canManageBudgets && (
            <button
              type="button"
              onClick={() => setIsCreatePoolOpen(true)}
              className="px-3.5 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              新建年度预算池
            </button>
          )}
        </div>
      </div>

      {/* 全生命周期 10 环实时监控条 */}
      <div className="bg-white rounded-xl border border-slate-200 p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="text-xs font-semibold text-slate-800">
            全生命周期十环闭环运行态势
            <span className="text-slate-400 font-normal ml-2">
              点击任一节点可直达对应业务模块
            </span>
          </div>
          {overview && (
            <div className="text-xs text-slate-500 tabular-nums">
              待转固门禁 <strong className="text-slate-800">{overview.pendingCommissioningCount}</strong> 台
              {' · '}
              培训达标率 <strong className="text-emerald-700">{overview.trainingSummary.avgPassRate}%</strong>
              {' · '}
              临床开机自检合格率 <strong className="text-blue-700">{overview.usageSummary.avgPreUsePassRate}%</strong>
            </div>
          )}
        </div>

        {loadError ? (
          <div className="p-4 rounded-lg bg-rose-50 border border-rose-200 text-xs text-rose-700 flex items-center justify-between">
            <span>{loadError}</span>
            <button
              type="button"
              onClick={() => void fetchOverview()}
              className="px-2.5 py-1 bg-white border border-rose-200 rounded text-rose-700 font-medium cursor-pointer"
            >
              重试
            </button>
          </div>
        ) : loading && !overview ? (
          <div className="grid grid-cols-2 sm:grid-cols-5 lg:grid-cols-10 gap-2">
            {Array.from({ length: 10 }).map((_, idx) => (
              <div key={idx} className="h-20 rounded-lg bg-slate-100 animate-pulse" />
            ))}
          </div>
        ) : (
          <div className="grid grid-cols-2 sm:grid-cols-5 lg:grid-cols-10 gap-2">
            {(overview?.stages || []).map((stage) => {
              const healthAccent =
                stage.health === 'warning'
                  ? 'border-rose-300 bg-rose-50/50 hover:border-rose-400'
                  : stage.health === 'attention'
                  ? 'border-amber-300 bg-amber-50/40 hover:border-amber-400'
                  : 'border-slate-200 bg-slate-50/50 hover:border-blue-300 hover:bg-blue-50/30';
              return (
                <button
                  key={stage.key}
                  type="button"
                  onClick={() => onNavigateTab?.(stage.targetTab as ActiveTab)}
                  className={`text-left p-2.5 rounded-lg border transition-colors cursor-pointer flex flex-col justify-between min-h-[82px] ${healthAccent}`}
                >
                  <div className="flex items-center justify-between gap-1">
                    <span className="text-[11px] font-semibold text-slate-700 truncate">
                      {stage.stepNo}. {stage.label}
                    </span>
                    <ArrowRight className="w-3 h-3 text-slate-400 shrink-0" />
                  </div>
                  <div className="mt-1.5 flex items-baseline gap-1 tabular-nums">
                    <span className="text-lg font-bold text-slate-900 font-mono leading-none">
                      {stage.count}
                    </span>
                    <span className="text-[10px] text-slate-500">{stage.unit}</span>
                  </div>
                  <div className="mt-1 text-[10px] text-slate-500 truncate" title={stage.subText}>
                    {stage.subText}
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* 子视图切换栏 */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-2">
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setActiveSubTab('pools')}
            className={`px-3.5 py-2 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              activeSubTab === 'pools'
                ? 'bg-slate-900 text-white'
                : 'bg-white text-slate-600 border border-slate-200 hover:text-slate-900'
            }`}
          >
            年度预算池与执行台账 ({pools.length})
          </button>
          <button
            type="button"
            onClick={() => setActiveSubTab('dept_collection')}
            className={`px-3.5 py-2 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              activeSubTab === 'dept_collection'
                ? 'bg-slate-900 text-white'
                : 'bg-white text-slate-600 border border-slate-200 hover:text-slate-900'
            }`}
          >
            科室年度预算收集与批复
          </button>
          <button
            type="button"
            onClick={() => setActiveSubTab('demands')}
            className={`px-3.5 py-2 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              activeSubTab === 'demands'
                ? 'bg-slate-900 text-white'
                : 'bg-white text-slate-600 border border-slate-200 hover:text-slate-900'
            }`}
          >
            更新与增配需求池 ({demands.length})
          </button>
          <button
            type="button"
            onClick={() => setActiveSubTab('fixed_asset_inbound')}
            className={`px-3.5 py-2 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              activeSubTab === 'fixed_asset_inbound'
                ? 'bg-slate-900 text-white'
                : 'bg-white text-slate-600 border border-slate-200 hover:text-slate-900'
            }`}
          >
            固定资产入库与财务接口
          </button>
          <button
            type="button"
            onClick={() => setActiveSubTab('risk_todos')}
            className={`px-3.5 py-2 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer inline-flex items-center gap-1.5 ${
              activeSubTab === 'risk_todos'
                ? 'bg-slate-900 text-white'
                : 'bg-white text-slate-600 border border-slate-200 hover:text-slate-900'
            }`}
          >
            <AlertTriangle className="w-3.5 h-3.5 text-amber-500" />
            全院风险与到期预警中心
          </button>
        </div>

        {activeSubTab === 'demands' && (
          <button
            type="button"
            onClick={() => setIsCreateDemandOpen(true)}
            className="px-3 py-1.5 text-xs font-semibold text-slate-800 bg-white hover:bg-slate-50 border border-slate-300 rounded-lg inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            手工登记更新/增配需求
          </button>
        )}
      </div>

      {/* 子视图 A：年度预算池管理 */}
      {activeSubTab === 'pools' && (
        <div className="space-y-4">
          {/* 5项核心财务汇总 KPI */}
          <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
            <div className="bg-white p-4 rounded-xl border border-slate-200">
              <div className="text-[11px] font-medium text-slate-500">筛选核定年度预算</div>
              <div className="mt-1.5 text-xl font-bold font-mono tabular-nums text-slate-900">
                ¥{formatWan(poolTotals.allocated)}
              </div>
              <div className="mt-1 text-[11px] text-slate-400">共 {filteredPools.length} 个预算池</div>
            </div>
            <div className="bg-white p-4 rounded-xl border border-slate-200">
              <div className="text-[11px] font-medium text-slate-500">审批立项冻结占额</div>
              <div className="mt-1.5 text-xl font-bold font-mono tabular-nums text-amber-700">
                ¥{formatWan(poolTotals.reserved)}
              </div>
              <div className="mt-1 text-[11px] text-slate-400">关联未签合同申购单</div>
            </div>
            <div className="bg-white p-4 rounded-xl border border-slate-200">
              <div className="text-[11px] font-medium text-slate-500">已签合同占用金额</div>
              <div className="mt-1.5 text-xl font-bold font-mono tabular-nums text-blue-700">
                ¥{formatWan(poolTotals.committed)}
              </div>
              <div className="mt-1 text-[11px] text-slate-400">含历史结转与履约合同</div>
            </div>
            <div className="bg-white p-4 rounded-xl border border-slate-200">
              <div className="text-[11px] font-medium text-slate-500">发票已核销金额</div>
              <div className="mt-1.5 text-xl font-bold font-mono tabular-nums text-indigo-700">
                ¥{formatWan(poolTotals.executed)}
              </div>
              <div className="mt-1 text-[11px] text-slate-400">实时汇总合同发票台账</div>
            </div>
            <div className="bg-white p-4 rounded-xl border border-slate-200">
              <div className="text-[11px] font-medium text-slate-500">剩余可用预算额度</div>
              <div className="mt-1.5 text-xl font-bold font-mono tabular-nums text-emerald-700">
                ¥{formatWan(poolTotals.remaining)}
              </div>
              <div className="mt-1 text-[11px] text-slate-400">可供新发起采购论证挂接</div>
            </div>
          </div>

          {/* 过滤条与预算池主表 */}
          <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
            <div className="p-3.5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2.5">
              <div className="flex flex-wrap items-center gap-2">
                <select
                  value={yearFilter}
                  onChange={e => setYearFilter(e.target.value)}
                  className="py-1.5 px-2.5 text-xs border border-slate-200 rounded-lg bg-white text-slate-700"
                >
                  <option value="all">全部预算年度</option>
                  {availableYears.map(y => (
                    <option key={y} value={String(y)}>{y} 年度</option>
                  ))}
                </select>
                <select
                  value={categoryFilter}
                  onChange={e => setCategoryFilter(e.target.value)}
                  className="py-1.5 px-2.5 text-xs border border-slate-200 rounded-lg bg-white text-slate-700"
                >
                  <option value="all">全部科目类别</option>
                  <option value="equipment_purchase">设备购置与更新</option>
                  <option value="maintenance_repair">维保与大修经费</option>
                  <option value="metrology_calibration">计量与质控检测</option>
                </select>
              </div>
              <div className="relative w-full sm:w-64">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={poolSearch}
                  onChange={e => setPoolSearch(e.target.value)}
                  placeholder="搜索预算名称、科室、编号..."
                  className="w-full pl-8 pr-3 py-1.5 text-xs border border-slate-200 rounded-lg focus:outline-none focus:border-blue-500"
                />
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left border-collapse">
                <thead className="bg-slate-50 text-slate-600 font-semibold border-b border-slate-200">
                  <tr>
                    <th className="py-3 px-4">预算项目与归口</th>
                    <th className="py-3 px-3 text-right">核定总额</th>
                    <th className="py-3 px-3 text-right">立项冻结 / 合同占额</th>
                    <th className="py-3 px-3 text-right">发票已核销</th>
                    <th className="py-3 px-3 text-right">剩余可用</th>
                    <th className="py-3 px-3 w-44">执行进度</th>
                    <th className="py-3 px-3">状态</th>
                    <th className="py-3 px-4 text-right">操作</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {filteredPools.length === 0 ? (
                    <tr>
                      <td colSpan={8} className="py-10 text-center text-slate-400">
                        暂无符合条件的年度预算池记录
                      </td>
                    </tr>
                  ) : (
                    filteredPools.map(pool => {
                      const barColor =
                        pool.executionRate >= 90
                          ? 'bg-rose-500'
                          : pool.executionRate >= 70
                          ? 'bg-amber-500'
                          : 'bg-blue-600';
                      const statusColor =
                        pool.status === 'approved'
                          ? 'text-emerald-700'
                          : pool.status === 'frozen'
                          ? 'text-rose-700'
                          : 'text-amber-700';

                      return (
                        <tr key={pool.id} className="hover:bg-slate-50/70 transition-colors">
                          <td className="py-3.5 px-4">
                            <div className="font-semibold text-slate-900">{pool.name}</div>
                            <div className="text-[11px] text-slate-500 mt-0.5">
                              {pool.id} · {pool.fiscalYear}年 · {pool.department} · {CATEGORY_LABELS[pool.category]} · 责任人 {pool.ownerName}
                            </div>
                            {(pool.linkedApprovalCount > 0 || pool.linkedDemandCount > 0) && (
                              <div className="text-[11px] text-slate-400 mt-0.5">
                                已关联申购单 {pool.linkedApprovalCount} 笔 · 挂接更新需求 {pool.linkedDemandCount} 项
                              </div>
                            )}
                          </td>
                          <td className="py-3.5 px-3 text-right font-mono tabular-nums font-semibold text-slate-900 whitespace-nowrap">
                            ¥{pool.allocatedAmount.toLocaleString()}
                          </td>
                          <td className="py-3.5 px-3 text-right font-mono tabular-nums whitespace-nowrap">
                            <div className="text-amber-700">冻 ¥{pool.reservedAmount.toLocaleString()}</div>
                            <div className="text-blue-700 text-[11px]">合 ¥{pool.committedAmount.toLocaleString()}</div>
                          </td>
                          <td className="py-3.5 px-3 text-right font-mono tabular-nums text-indigo-700 whitespace-nowrap">
                            ¥{pool.executedAmount.toLocaleString()}
                          </td>
                          <td className="py-3.5 px-3 text-right font-mono tabular-nums font-bold text-emerald-700 whitespace-nowrap">
                            ¥{pool.remainingAmount.toLocaleString()}
                          </td>
                          <td className="py-3.5 px-3">
                            <div className="flex items-center justify-between text-[11px] font-mono tabular-nums mb-1">
                              <span className="text-slate-600">{pool.executionRate}%</span>
                              {pool.executionRate >= 90 && (
                                <span className="text-rose-600 font-semibold">近上限</span>
                              )}
                            </div>
                            <div className="w-full h-1.5 bg-slate-200 rounded-full overflow-hidden">
                              <div
                                className={`h-full rounded-full ${barColor}`}
                                style={{ width: `${Math.min(100, pool.executionRate)}%` }}
                              />
                            </div>
                          </td>
                          <td className="py-3.5 px-3 whitespace-nowrap">
                            <span className={`font-semibold ${statusColor}`}>
                              {POOL_STATUS_LABELS[pool.status]}
                            </span>
                          </td>
                          <td className="py-3.5 px-4 text-right whitespace-nowrap space-x-1.5">
                            {canManageBudgets && pool.status === 'draft' && (
                              <button
                                type="button"
                                disabled={isSaving}
                                onClick={() =>
                                  void handleUpdatePool(
                                    pool.id,
                                    { status: 'approved' },
                                    `预算池「${pool.name}」已批复生效`
                                  )
                                }
                                className="px-2.5 py-1 text-xs font-medium text-white bg-emerald-600 hover:bg-emerald-700 rounded inline-flex items-center gap-1 whitespace-nowrap cursor-pointer"
                              >
                                <CheckCircle2 className="w-3 h-3" />
                                批复生效
                              </button>
                            )}
                            {canManageBudgets && (
                              <button
                                type="button"
                                onClick={() => {
                                  setEditingPool(pool);
                                  setEditPoolAmount(String(pool.allocatedAmount));
                                  setEditPoolStatus(pool.status);
                                  setEditPoolNotes(pool.notes || '');
                                }}
                                className="px-2.5 py-1 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded inline-flex items-center gap-1 whitespace-nowrap cursor-pointer"
                              >
                                <SlidersHorizontal className="w-3 h-3" />
                                调整
                              </button>
                            )}
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* 子视图 B：更新与增配需求池（报废/超期/高耗 -> 预算 -> 再申请） */}
      {activeSubTab === 'demands' && (
        <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
          <div className="p-3.5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2.5">
            <div className="flex flex-wrap items-center gap-2">
              <select
                value={demandStatusFilter}
                onChange={e => setDemandStatusFilter(e.target.value)}
                className="py-1.5 px-2.5 text-xs border border-slate-200 rounded-lg bg-white text-slate-700"
              >
                <option value="all">全部流转状态</option>
                <option value="pending_budget">待纳入预算</option>
                <option value="included_in_budget">已入预算待申购</option>
                <option value="applied">已发起采购论证</option>
                <option value="deferred">已暂缓/调剂</option>
              </select>
              <select
                value={demandSourceFilter}
                onChange={e => setDemandSourceFilter(e.target.value)}
                className="py-1.5 px-2.5 text-xs border border-slate-200 rounded-lg bg-white text-slate-700"
              >
                <option value="all">全部触发来源</option>
                <option value="scrap_deregistered">报废销账回流</option>
                <option value="high_repair_ratio">高维保占比(&gt;40%)</option>
                <option value="overdue_service">超期服役老旧</option>
                <option value="high_load_expansion">高负荷/高频借调扩容</option>
              </select>
            </div>

            <div className="relative w-full sm:w-64">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={demandSearch}
                onChange={e => setDemandSearch(e.target.value)}
                placeholder="搜索设备名称、科室、报废单号..."
                className="w-full pl-8 pr-3 py-1.5 text-xs border border-slate-200 rounded-lg focus:outline-none focus:border-blue-500"
              />
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left border-collapse">
              <thead className="bg-slate-50 text-slate-600 font-semibold border-b border-slate-200">
                <tr>
                  <th className="py-3 px-4">需求单与拟更新目标</th>
                  <th className="py-3 px-3">触发来源与原设备</th>
                  <th className="py-3 px-3 text-right">预估更新预算</th>
                  <th className="py-3 px-3">归口年度预算池</th>
                  <th className="py-3 px-3">状态</th>
                  <th className="py-3 px-4 text-right">闭环动作</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {filteredDemands.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-10 text-center text-slate-400">
                      暂无更新需求，可点击上方「智能扫描报废与高耗超期」自动汇聚全院更新需求
                    </td>
                  </tr>
                ) : (
                  filteredDemands.map(demand => {
                    const statusTextColor =
                      demand.status === 'applied'
                        ? 'text-emerald-700'
                        : demand.status === 'included_in_budget'
                        ? 'text-blue-700'
                        : demand.status === 'deferred'
                        ? 'text-slate-400'
                        : 'text-amber-700';

                    return (
                      <tr key={demand.id} className="hover:bg-slate-50/70 transition-colors">
                        <td className="py-3.5 px-4 max-w-sm">
                          <div className="font-semibold text-slate-900">
                            {demand.targetEquipmentName}
                            {demand.targetCount > 1 && (
                              <span className="ml-1.5 font-mono text-slate-500">×{demand.targetCount}</span>
                            )}
                          </div>
                          <div className="text-[11px] text-slate-500 mt-0.5">
                            {demand.id} · {demand.targetFiscalYear}年计划 · {demand.department} · 优先级
                            {demand.priority === 'critical' ? '紧急' : demand.priority === 'high' ? '高' : '常规'}
                          </div>
                          <div className="text-[11px] text-slate-500 mt-1 line-clamp-2">{demand.reason}</div>
                        </td>
                        <td className="py-3.5 px-3">
                          <div className="font-medium text-slate-800">{DEMAND_SOURCE_LABELS[demand.source]}</div>
                          <div className="text-[11px] text-slate-500 mt-0.5">
                            {demand.sourceEquipmentName}
                            {demand.sourceAssetNo ? ` · ${demand.sourceAssetNo}` : ''}
                          </div>
                          {demand.sourceScrapOrderId && (
                            <div className="text-[11px] font-mono text-rose-600 mt-0.5">
                              报废关联 {demand.sourceScrapOrderId}
                            </div>
                          )}
                        </td>
                        <td className="py-3.5 px-3 text-right font-mono tabular-nums whitespace-nowrap">
                          <div className="font-semibold text-slate-900">
                            ¥{demand.estimatedBudget.toLocaleString()}
                          </div>
                          {demand.salvageOffsetAmount ? (
                            <div className="text-[11px] text-emerald-700">
                              残值参考 ¥{demand.salvageOffsetAmount.toLocaleString()}
                            </div>
                          ) : null}
                        </td>
                        <td className="py-3.5 px-3 max-w-[200px]">
                          {demand.linkedBudgetPoolName ? (
                            <div>
                              <div className="font-medium text-slate-800 truncate" title={demand.linkedBudgetPoolName}>
                                {demand.linkedBudgetPoolName}
                              </div>
                              <div className="text-[11px] font-mono text-slate-400">{demand.linkedBudgetPoolId}</div>
                            </div>
                          ) : (
                            <span className="text-slate-400">尚未挂接预算池</span>
                          )}
                        </td>
                        <td className="py-3.5 px-3 whitespace-nowrap">
                          <span className={`font-semibold ${statusTextColor}`}>
                            {DEMAND_STATUS_LABELS[demand.status]}
                          </span>
                          {demand.linkedApprovalId && (
                            <div className="text-[11px] font-mono text-slate-500 mt-0.5">
                              {demand.linkedApprovalId}
                            </div>
                          )}
                        </td>
                        <td className="py-3.5 px-4 text-right whitespace-nowrap space-x-1.5">
                          {demand.status === 'pending_budget' && (
                            <>
                              <button
                                type="button"
                                onClick={() => {
                                  setAllocatingDemand(demand);
                                  const preferred =
                                    purchasePoolsForAllocation.find(
                                      p => p.department === demand.department || p.department === '全院统筹'
                                    ) || purchasePoolsForAllocation[0];
                                  setSelectedPoolIdForDemand(preferred?.id || '');
                                }}
                                className="px-2.5 py-1 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded inline-flex items-center gap-1 whitespace-nowrap cursor-pointer"
                              >
                                <Wallet className="w-3 h-3" />
                                纳入预算池
                              </button>
                              <button
                                type="button"
                                onClick={() => void handleDeferDemand(demand)}
                                className="px-2 py-1 text-xs font-medium text-slate-600 bg-slate-100 hover:bg-slate-200 rounded whitespace-nowrap cursor-pointer"
                              >
                                暂缓
                              </button>
                            </>
                          )}

                          {demand.status === 'included_in_budget' && onLaunchProcurementApproval && (
                            <button
                              type="button"
                              onClick={() => handleLaunchApprovalFromDemand(demand)}
                              className="px-2.5 py-1 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded inline-flex items-center gap-1 whitespace-nowrap cursor-pointer"
                            >
                              <FilePlus2 className="w-3 h-3" />
                              带预算发起采购申请
                            </button>
                          )}

                          {demand.status === 'applied' && (
                            <button
                              type="button"
                              onClick={() => onNavigateTab?.('approvals')}
                              className="px-2.5 py-1 text-xs font-medium text-emerald-700 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 rounded inline-flex items-center gap-1 whitespace-nowrap cursor-pointer"
                            >
                              <ExternalLink className="w-3 h-3" />
                              查看审批单
                            </button>
                          )}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* 子视图 A2：各科室年度预算收集与汇总批复 */}
      {activeSubTab === 'dept_collection' && (
        <DepartmentBudgetCollectionPanel
          currentUser={currentUser}
          departments={Array.from(new Set(equipmentList.map(e => e.department).filter(Boolean)))}
          onBudgetMerged={() => void fetchOverview()}
          onLaunchProcurementApproval={onLaunchProcurementApproval}
          showToast={showToast}
        />
      )}

      {/* 子视图 C：固定资产入库判定、单据台账与财务 ERP 对接接口 */}
      {activeSubTab === 'fixed_asset_inbound' && (
        <FixedAssetInboundPanel
          equipmentList={equipmentList}
          currentUser={currentUser}
          showToast={showToast}
        />
      )}

      {/* 子视图 D：全院风险与到期预警聚合中心 */}
      {activeSubTab === 'risk_todos' && (
        <RiskTodoCenterPanel onNavigateTab={onNavigateTab} />
      )}

      {/* 弹窗 1：新建年度预算池 */}
      {isCreatePoolOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white rounded-xl border border-slate-200 max-w-lg w-full p-6 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="text-base font-bold text-slate-900">新建年度设备预算池</h3>
              <button
                type="button"
                onClick={() => setIsCreatePoolOpen(false)}
                className="text-slate-400 hover:text-slate-600 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleCreatePool} className="space-y-3 text-xs">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-medium text-slate-700 mb-1">预算年度</label>
                  <input
                    type="number"
                    required
                    min={2024}
                    max={2035}
                    value={newPoolYear}
                    onChange={e => setNewPoolYear(Number(e.target.value))}
                    className="w-full p-2 border border-slate-300 rounded-lg font-mono"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">预算科目类别</label>
                  <select
                    value={newPoolCategory}
                    onChange={e => setNewPoolCategory(e.target.value as BudgetCategory)}
                    className="w-full p-2 border border-slate-300 rounded-lg bg-white"
                  >
                    <option value="equipment_purchase">设备购置与更新</option>
                    <option value="maintenance_repair">维保与大修经费</option>
                    <option value="metrology_calibration">计量与质控检测</option>
                  </select>
                </div>
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">预算项目名称</label>
                <input
                  type="text"
                  required
                  value={newPoolName}
                  onChange={e => setNewPoolName(e.target.value)}
                  placeholder="例如：2027年度心内科介入装备更新专项预算"
                  className="w-full p-2 border border-slate-300 rounded-lg"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-medium text-slate-700 mb-1">归口科室 / 全院统筹</label>
                  <input
                    type="text"
                    required
                    value={newPoolDept}
                    onChange={e => setNewPoolDept(e.target.value)}
                    className="w-full p-2 border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">核定年度总额 (元)</label>
                  <input
                    type="number"
                    required
                    min={1000}
                    step={1000}
                    value={newPoolAmount}
                    onChange={e => setNewPoolAmount(e.target.value)}
                    className="w-full p-2 border border-slate-300 rounded-lg font-mono"
                  />
                </div>
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">初始状态</label>
                <select
                  value={newPoolStatus}
                  onChange={e => setNewPoolStatus(e.target.value as BudgetPoolStatus)}
                  className="w-full p-2 border border-slate-300 rounded-lg bg-white"
                >
                  <option value="approved">已批复生效（允许申购挂接）</option>
                  <option value="draft">编制中（储备计划）</option>
                </select>
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">预算说明</label>
                <textarea
                  rows={2}
                  value={newPoolNotes}
                  onChange={e => setNewPoolNotes(e.target.value)}
                  placeholder="资金来源、覆盖设备范围及支出约束说明..."
                  className="w-full p-2 border border-slate-300 rounded-lg"
                />
              </div>
              <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setIsCreatePoolOpen(false)}
                  className="px-4 py-2 border border-slate-200 rounded-lg text-slate-600 hover:bg-slate-50 cursor-pointer"
                >
                  取消
                </button>
                <button
                  type="submit"
                  disabled={isSaving}
                  className="px-4 py-2 bg-slate-900 hover:bg-slate-800 text-white rounded-lg font-semibold cursor-pointer disabled:opacity-50"
                >
                  {isSaving ? '保存中...' : '确认创建'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* 弹窗 2：调整预算池额度与状态 */}
      {editingPool && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white rounded-xl border border-slate-200 max-w-md w-full p-6 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="text-base font-bold text-slate-900">调整年度预算额度与状态</h3>
              <button
                type="button"
                onClick={() => setEditingPool(null)}
                className="text-slate-400 hover:text-slate-600 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-3 bg-slate-50 rounded-lg text-xs space-y-1">
              <div className="font-semibold text-slate-900">{editingPool.name}</div>
              <div className="text-slate-500 font-mono tabular-nums">
                当前已占额：冻结 ¥{editingPool.reservedAmount.toLocaleString()} · 合同 ¥{editingPool.committedAmount.toLocaleString()}
              </div>
            </div>
            <div className="space-y-3 text-xs">
              <div>
                <label className="block font-medium text-slate-700 mb-1">核定年度总额 (元)</label>
                <input
                  type="number"
                  min={1000}
                  step={1000}
                  value={editPoolAmount}
                  onChange={e => setEditPoolAmount(e.target.value)}
                  className="w-full p-2 border border-slate-300 rounded-lg font-mono"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">预算池状态</label>
                <select
                  value={editPoolStatus}
                  onChange={e => setEditPoolStatus(e.target.value as BudgetPoolStatus)}
                  className="w-full p-2 border border-slate-300 rounded-lg bg-white"
                >
                  <option value="draft">编制中</option>
                  <option value="approved">已批复生效</option>
                  <option value="frozen">已冻结（暂停新增立项）</option>
                </select>
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">调整备注</label>
                <textarea
                  rows={2}
                  value={editPoolNotes}
                  onChange={e => setEditPoolNotes(e.target.value)}
                  className="w-full p-2 border border-slate-300 rounded-lg"
                />
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setEditingPool(null)}
                className="px-4 py-2 border border-slate-200 rounded-lg text-slate-600 text-xs cursor-pointer"
              >
                取消
              </button>
              <button
                type="button"
                disabled={isSaving}
                onClick={() =>
                  void handleUpdatePool(
                    editingPool.id,
                    {
                      allocatedAmount: Number(editPoolAmount),
                      status: editPoolStatus,
                      notes: editPoolNotes
                    },
                    `已更新预算池「${editingPool.name}」`
                  )
                }
                className="px-4 py-2 bg-slate-900 hover:bg-slate-800 text-white rounded-lg text-xs font-semibold cursor-pointer disabled:opacity-50"
              >
                保存调整
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 弹窗 3：手工登记更新/增配需求 */}
      {isCreateDemandOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white rounded-xl border border-slate-200 max-w-lg w-full p-6 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="text-base font-bold text-slate-900">登记设备更新与扩容预算需求</h3>
              <button
                type="button"
                onClick={() => setIsCreateDemandOpen(false)}
                className="text-slate-400 hover:text-slate-600 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleCreateDemand} className="space-y-3 text-xs">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-medium text-slate-700 mb-1">拟纳入预算年度</label>
                  <input
                    type="number"
                    required
                    min={2025}
                    max={2035}
                    value={newDemYear}
                    onChange={e => setNewDemYear(Number(e.target.value))}
                    className="w-full p-2 border border-slate-300 rounded-lg font-mono"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">需求触发来源</label>
                  <select
                    value={newDemSource}
                    onChange={e => setNewDemSource(e.target.value as ReplacementDemandSource)}
                    className="w-full p-2 border border-slate-300 rounded-lg bg-white"
                  >
                    <option value="high_load_expansion">高负荷/高频借调扩容</option>
                    <option value="overdue_service">超期服役老旧更新</option>
                    <option value="high_repair_ratio">高维保占比(&gt;40%)</option>
                    <option value="scrap_deregistered">报废销账设备替代</option>
                  </select>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-medium text-slate-700 mb-1">需求科室</label>
                  <input
                    type="text"
                    required
                    value={newDemDept}
                    onChange={e => setNewDemDept(e.target.value)}
                    className="w-full p-2 border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">优先级</label>
                  <select
                    value={newDemPriority}
                    onChange={e => setNewDemPriority(e.target.value as 'critical' | 'high' | 'normal')}
                    className="w-full p-2 border border-slate-300 rounded-lg bg-white"
                  >
                    <option value="critical">紧急（直接影响临床救治）</option>
                    <option value="high">高（年度重点更新）</option>
                    <option value="normal">常规（储备规划）</option>
                  </select>
                </div>
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">拟更新/增配设备名称</label>
                <input
                  type="text"
                  required
                  value={newDemTargetName}
                  onChange={e => setNewDemTargetName(e.target.value)}
                  placeholder="例如：高端便携式彩色多普勒超声诊断仪"
                  className="w-full p-2 border border-slate-300 rounded-lg"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-medium text-slate-700 mb-1">拟购置数量 (台/套)</label>
                  <input
                    type="number"
                    min={1}
                    max={50}
                    value={newDemCount}
                    onChange={e => setNewDemCount(e.target.value)}
                    className="w-full p-2 border border-slate-300 rounded-lg font-mono"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">预估预算金额 (元)</label>
                  <input
                    type="number"
                    required
                    min={1000}
                    step={1000}
                    value={newDemBudget}
                    onChange={e => setNewDemBudget(e.target.value)}
                    className="w-full p-2 border border-slate-300 rounded-lg font-mono"
                  />
                </div>
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">更新/扩容依据说明</label>
                <textarea
                  rows={3}
                  value={newDemReason}
                  onChange={e => setNewDemReason(e.target.value)}
                  placeholder="说明临床开机负荷、老旧设备故障频次或应急借调缺口..."
                  className="w-full p-2 border border-slate-300 rounded-lg"
                />
              </div>
              <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setIsCreateDemandOpen(false)}
                  className="px-4 py-2 border border-slate-200 rounded-lg text-slate-600 cursor-pointer"
                >
                  取消
                </button>
                <button
                  type="submit"
                  disabled={isSaving}
                  className="px-4 py-2 bg-slate-900 hover:bg-slate-800 text-white rounded-lg font-semibold cursor-pointer disabled:opacity-50"
                >
                  确认登记
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* 弹窗 4：将更新需求纳入年度预算池 */}
      {allocatingDemand && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white rounded-xl border border-slate-200 max-w-md w-full p-6 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="text-base font-bold text-slate-900">将更新需求纳入年度预算池</h3>
              <button
                type="button"
                onClick={() => setAllocatingDemand(null)}
                className="text-slate-400 hover:text-slate-600 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-3 bg-slate-50 rounded-lg text-xs space-y-1">
              <div className="font-semibold text-slate-900">{allocatingDemand.targetEquipmentName}</div>
              <div className="text-slate-500">
                {allocatingDemand.department} · 预估预算 ¥{allocatingDemand.estimatedBudget.toLocaleString()}
              </div>
            </div>
            <div className="space-y-2 text-xs">
              <label className="block font-medium text-slate-700">选择拟挂接的设备购置预算池</label>
              {purchasePoolsForAllocation.length === 0 ? (
                <div className="p-3 bg-amber-50 border border-amber-200 rounded-lg text-amber-800 flex items-center gap-2">
                  <AlertTriangle className="w-4 h-4 shrink-0" />
                  <span>当前尚无可用设备购置预算池，请先新建预算池。</span>
                </div>
              ) : (
                <select
                  value={selectedPoolIdForDemand}
                  onChange={e => setSelectedPoolIdForDemand(e.target.value)}
                  className="w-full p-2 border border-slate-300 rounded-lg bg-white"
                >
                  <option value="">-- 请选择年度预算池 --</option>
                  {purchasePoolsForAllocation.map(p => (
                    <option key={p.id} value={p.id}>
                      [{p.fiscalYear}年·{p.department}] {p.name}（剩余 ¥{p.remainingAmount.toLocaleString()}）
                    </option>
                  ))}
                </select>
              )}
            </div>
            <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setAllocatingDemand(null)}
                className="px-4 py-2 border border-slate-200 rounded-lg text-slate-600 text-xs cursor-pointer"
              >
                取消
              </button>
              <button
                type="button"
                disabled={!selectedPoolIdForDemand || isSaving}
                onClick={() => void handleConfirmAllocateDemand()}
                className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-lg text-xs font-semibold cursor-pointer disabled:opacity-50"
              >
                确认纳入预算池
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
