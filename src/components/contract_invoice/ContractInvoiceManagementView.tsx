import React, { useState, useEffect, useMemo, useCallback } from 'react';
import {
  Search,
  RefreshCw,
  Plus,
  Upload,
  CheckCircle2,
  ShieldAlert,
  FileText,
  ArrowRight,
  Eye,
  Lock,
  X,
  Clock
} from 'lucide-react';
import { AuthUser, MedicalEquipment } from '../../types';
import {
  ContractWithStats,
  ProcurementInvoiceRecord,
  ProjectClosureSummary
} from '../../types/contractInvoiceTypes';
import {
  CONTRACT_STATUS_LABELS,
  CONTRACT_TYPE_LABELS
} from '../../utils/contractInvoiceEngine';
import {
  canAddEquipment,
  canViewProjectLedger,
  canOperateProjectLedger,
  canManageMasterData,
  isDepartmentRestricted
} from '../../utils/authUtils';
import { Pagination } from '../Pagination';
import { CreateContractModal } from './CreateContractModal';
import { CreateInvoiceModal } from './CreateInvoiceModal';
import { ContractInvoiceDetailDrawer } from './ContractInvoiceDetailDrawer';
import { ProjectLinkageDrilldownView } from './ProjectLinkageDrilldownView';
import {
  ComplianceVerificationOverviewChart,
  ChartContractFilter,
  extractContractFiscalYear,
  resolveContractProgressBucket
} from './ComplianceVerificationOverviewChart';
import { MaintenanceContractsPanel } from './MaintenanceContractsPanel';

interface OverviewStats {
  contractCount: number;
  invoiceCount: number;
  totalContractAmount: number;
  totalInvoicedAmount: number;
  pendingContractBalance: number;
  closedProjectCount: number;
  eligibleProjectCount: number;
  totalProjectCount: number;
}

interface ContractInvoiceManagementViewProps {
  currentUser?: AuthUser | null;
  focusedProjectId?: string | null;
  onClearFocusedProject?: () => void;
  onNavigateToProjectLedger: (projectId?: string) => void;
  onNavigateToApprovals?: () => void;
  onEquipmentIntaked?: (items: MedicalEquipment[]) => void;
  onJumpToEquipmentLedger?: (keyword: string) => void;
  showToast?: (message: string, type?: 'success' | 'info' | 'warning') => void;
}

export const ContractInvoiceManagementView: React.FC<ContractInvoiceManagementViewProps> = ({
  currentUser,
  focusedProjectId,
  onClearFocusedProject,
  onNavigateToProjectLedger,
  onNavigateToApprovals,
  onEquipmentIntaked,
  onJumpToEquipmentLedger,
  showToast
}) => {
  const deptRestricted = isDepartmentRestricted(currentUser);
  const hasMasterDataRole = canManageMasterData(currentUser);
  const canView = !deptRestricted && hasMasterDataRole && canViewProjectLedger(currentUser);
  const canOperate = !deptRestricted && hasMasterDataRole && canOperateProjectLedger(currentUser);

  const [activeTab, setActiveTab] = useState<
    'closure' | 'project_drilldown' | 'contracts' | 'invoices' | 'maintenance_contracts'
  >('closure');
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [contracts, setContracts] = useState<ContractWithStats[]>([]);
  const [invoices, setInvoices] = useState<ProcurementInvoiceRecord[]>([]);
  const [projectClosures, setProjectClosures] = useState<ProjectClosureSummary[]>([]);
  const [stats, setStats] = useState<OverviewStats>({
    contractCount: 0,
    invoiceCount: 0,
    totalContractAmount: 0,
    totalInvoicedAmount: 0,
    pendingContractBalance: 0,
    closedProjectCount: 0,
    eligibleProjectCount: 0,
    totalProjectCount: 0
  });

  // Search & filters
  const [keyword, setKeyword] = useState('');
  const [stageFilter, setStageFilter] = useState<'all' | 'has_docs' | 'closed' | 'in_progress' | 'ready_for_contract' | 'blocked_prereq'>('has_docs');
  const [bindingFilter, setBindingFilter] = useState<'all' | 'contract' | 'small_project_direct'>('all');
  const [activeFocusProjectId, setActiveFocusProjectId] = useState<string | null>(focusedProjectId || null);
  const [chartFilter, setChartFilter] = useState<ChartContractFilter | null>(null);

  // Pagination for closure tab
  const [closurePage, setClosurePage] = useState(1);
  const [closurePageSize, setClosurePageSize] = useState(15);

  // Modals & Drawer
  const [isCreateContractOpen, setIsCreateContractOpen] = useState(false);
  const [contractModalProjectId, setContractModalProjectId] = useState<string | null>(null);
  const [isCreateInvoiceOpen, setIsCreateInvoiceOpen] = useState(false);
  const [invoiceModalContractId, setInvoiceModalContractId] = useState<string | null>(null);
  const [invoiceModalProjectId, setInvoiceModalProjectId] = useState<string | null>(null);

  const [drawerMode, setDrawerMode] = useState<'contract' | 'invoice' | null>(null);
  const [drawerContractId, setDrawerContractId] = useState<string | null>(null);
  const [drawerInvoiceId, setDrawerInvoiceId] = useState<string | null>(null);

  useEffect(() => {
    if (focusedProjectId) {
      setActiveFocusProjectId(focusedProjectId);
      setActiveTab('closure');
      setStageFilter('all');
      setClosurePage(1);
    }
  }, [focusedProjectId]);

  const fetchOverview = useCallback(async () => {
    if (!canView) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setErrorMsg(null);
    try {
      const res = await fetch('/api/contract-invoice/overview');
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json.success) {
        setErrorMsg(json.error || '加载合同与发票闭环数据失败');
        return;
      }
      setContracts(Array.isArray(json.data?.contracts) ? json.data.contracts : []);
      setInvoices(Array.isArray(json.data?.invoices) ? json.data.invoices : []);
      setProjectClosures(Array.isArray(json.data?.projectClosures) ? json.data.projectClosures : []);
      if (json.data?.stats) {
        setStats(json.data.stats);
      }
    } catch (err: any) {
      setErrorMsg(err?.message || '网络异常，请点击刷新重试');
    } finally {
      setLoading(false);
    }
  }, [canView]);

  useEffect(() => {
    fetchOverview();
    const handleExternalUpdate = () => {
      fetchOverview();
    };
    window.addEventListener('medtech:project-ledger-updated', handleExternalUpdate);
    return () => {
      window.removeEventListener('medtech:project-ledger-updated', handleExternalUpdate);
    };
  }, [fetchOverview, currentUser?.id, currentUser?.role]);

  useEffect(() => {
    setClosurePage(1);
  }, [keyword, stageFilter, activeFocusProjectId]);

  const filteredClosures = useMemo(() => {
    const kw = keyword.trim().toLowerCase();
    return projectClosures.filter(item => {
      if (activeFocusProjectId && item.projectId !== activeFocusProjectId) return false;
      if (!activeFocusProjectId) {
        if (stageFilter === 'has_docs' && item.contractCount === 0 && item.invoiceCount === 0) return false;
        if (
          stageFilter !== 'all' &&
          stageFilter !== 'has_docs' &&
          item.closureStage !== stageFilter
        ) {
          return false;
        }
      }
      if (!kw) return true;
      return (
        item.projectId.toLowerCase().includes(kw) ||
        item.projectName.toLowerCase().includes(kw) ||
        item.department.toLowerCase().includes(kw) ||
        item.prerequisite.vendorName.toLowerCase().includes(kw)
      );
    });
  }, [projectClosures, keyword, stageFilter, activeFocusProjectId]);

  const paginatedClosures = useMemo(() => {
    const start = (closurePage - 1) * closurePageSize;
    return filteredClosures.slice(start, start + closurePageSize);
  }, [filteredClosures, closurePage, closurePageSize]);

  const filteredContracts = useMemo(() => {
    const kw = keyword.trim().toLowerCase();
    return contracts.filter(c => {
      if (activeFocusProjectId && !c.linkedProjectIds.includes(activeFocusProjectId)) return false;
      if (chartFilter) {
        if (chartFilter.year !== 'all' && extractContractFiscalYear(c) !== chartFilter.year) {
          return false;
        }
        if (chartFilter.mode === 'project' && chartFilter.projectId) {
          if (
            c.primaryProjectId !== chartFilter.projectId &&
            !c.linkedProjectIds.includes(chartFilter.projectId)
          ) {
            return false;
          }
        }
        if (chartFilter.mode === 'progress' && chartFilter.progressBucket) {
          if (resolveContractProgressBucket(c) !== chartFilter.progressBucket) {
            return false;
          }
        }
      }
      if (!kw) return true;
      return (
        c.contractNo.toLowerCase().includes(kw) ||
        c.contractName.toLowerCase().includes(kw) ||
        c.vendorName.toLowerCase().includes(kw) ||
        c.department.toLowerCase().includes(kw) ||
        c.linkedProjectIds.some(pid => pid.toLowerCase().includes(kw))
      );
    });
  }, [contracts, keyword, activeFocusProjectId, chartFilter]);

  const filteredInvoices = useMemo(() => {
    const kw = keyword.trim().toLowerCase();
    return invoices.filter(inv => {
      if (activeFocusProjectId && inv.projectId !== activeFocusProjectId) return false;
      if (bindingFilter !== 'all' && inv.bindingMode !== bindingFilter) return false;
      if (!kw) return true;
      return (
        inv.invoiceNumber.toLowerCase().includes(kw) ||
        inv.sellerName.toLowerCase().includes(kw) ||
        inv.projectName.toLowerCase().includes(kw) ||
        inv.projectId.toLowerCase().includes(kw) ||
        (inv.contractNo || '').toLowerCase().includes(kw) ||
        (inv.remarks || '').toLowerCase().includes(kw) ||
        inv.itemName.toLowerCase().includes(kw)
      );
    });
  }, [invoices, keyword, bindingFilter, activeFocusProjectId]);

  const drawerContract = useMemo(
    () => contracts.find(c => c.id === drawerContractId) || null,
    [contracts, drawerContractId]
  );
  const drawerInvoice = useMemo(
    () => invoices.find(i => i.id === drawerInvoiceId) || null,
    [invoices, drawerInvoiceId]
  );
  const drawerProjectClosure = useMemo(() => {
    const pid = drawerMode === 'contract' ? drawerContract?.primaryProjectId : drawerInvoice?.projectId;
    return pid ? projectClosures.find(p => p.projectId === pid) || null : null;
  }, [drawerMode, drawerContract, drawerInvoice, projectClosures]);

  const drawerPeerInvoices = useMemo(() => {
    if (drawerMode === 'contract' && drawerContract) {
      return invoices.filter(i => i.bindingMode === 'contract' && i.contractId === drawerContract.id);
    }
    if (drawerMode === 'invoice' && drawerInvoice?.contractId) {
      return invoices.filter(i => i.contractId === drawerInvoice.contractId);
    }
    return [];
  }, [drawerMode, drawerContract, drawerInvoice, invoices]);

  if (!canView) {
    return (
      <div className="w-full flex-1 bg-white rounded-xl border border-slate-200 p-10 flex flex-col items-center justify-center text-center space-y-3">
        <div className="w-12 h-12 rounded-full bg-amber-50 text-amber-600 flex items-center justify-center">
          <Lock className="w-6 h-6" />
        </div>
        <h3 className="text-base font-semibold text-slate-900">受控财务合规模块（仅限指定管理角色）</h3>
        <p className="text-xs text-slate-500 max-w-md">
          合同与发票全链条闭环台账涉及采购金额、供应商结算与全电发票底账，仅限系统管理员与医学工程主管查看及核销。
        </p>
      </div>
    );
  }

  return (
    <div className="w-full min-w-0 flex-1 min-h-0 bg-white rounded-xl border border-slate-200 flex flex-col overflow-hidden">
      {/* Header Toolbar */}
      <div className="px-5 py-4 border-b border-slate-200 flex flex-col lg:flex-row lg:items-center justify-between gap-4 shrink-0">
        <div className="min-w-0">
          <h2 className="text-base font-semibold text-slate-900">合同与发票全链条闭环管理中心</h2>
          <p className="text-xs text-slate-500 mt-0.5">
            严格执行“申请 → 项目台账 → 定标预批 → 合同签订 → 发票核销”强绑定准入，杜绝孤儿合同、孤儿发票与重复报销
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={fetchOverview}
            className="px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg transition inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>刷新</span>
          </button>

          {canOperate && (
            <>
              <button
                type="button"
                onClick={() => {
                  setContractModalProjectId(activeFocusProjectId);
                  setIsCreateContractOpen(true);
                }}
                className="px-3.5 py-2 text-xs font-medium text-slate-800 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg transition inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>登记关联合同</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setInvoiceModalContractId(null);
                  setInvoiceModalProjectId(activeFocusProjectId);
                  setIsCreateInvoiceOpen(true);
                }}
                className="px-3.5 py-2 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-lg transition inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Upload className="w-3.5 h-3.5" />
                <span>上传 / 登记发票</span>
              </button>
            </>
          )}
        </div>
      </div>

      {/* Focused Project Banner (When navigated from Project Ledger) */}
      {activeFocusProjectId && (
        <div className="px-5 py-2.5 bg-blue-50/70 border-b border-blue-200 flex flex-wrap items-center justify-between gap-2 text-xs shrink-0">
          <div className="text-blue-900 flex items-center gap-2">
            <span className="font-semibold">当前聚焦项目 #{activeFocusProjectId}</span>
            <span aria-hidden="true">·</span>
            <span>
              {projectClosures.find(p => p.projectId === activeFocusProjectId)?.projectName || '设备项目台账记录'}
            </span>
          </div>
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => onNavigateToProjectLedger(activeFocusProjectId)}
              className="text-blue-700 hover:text-blue-900 font-medium inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
            >
              <span>返回项目台账详情</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => {
                setActiveFocusProjectId(null);
                onClearFocusedProject?.();
              }}
              className="text-slate-600 hover:text-slate-900 inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
            >
              <X className="w-3.5 h-3.5" />
              <span>查看全院</span>
            </button>
          </div>
        </div>
      )}

      {/* 5-Metric Flat KPI Strip (Single Elevation, Tabular Numerals) */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 divide-y sm:divide-y-0 sm:divide-x divide-slate-200 border-b border-slate-200 bg-slate-50/60 shrink-0">
        <div className="px-5 py-3.5">
          <div className="text-xs text-slate-500">在册合同总额</div>
          <div className="text-lg font-semibold font-mono tabular-nums text-slate-900 mt-1">
            ¥{stats.totalContractAmount.toLocaleString('zh-CN', { minimumFractionDigits: 2 })}
          </div>
          <div className="text-xs text-slate-500 mt-0.5 font-mono tabular-nums">
            共 {stats.contractCount} 份正式合同
          </div>
        </div>

        <div className="px-5 py-3.5">
          <div className="text-xs text-slate-500">已核销发票总额</div>
          <div className="text-lg font-semibold font-mono tabular-nums text-emerald-700 mt-1">
            ¥{stats.totalInvoicedAmount.toLocaleString('zh-CN', { minimumFractionDigits: 2 })}
          </div>
          <div className="text-xs text-slate-500 mt-0.5 font-mono tabular-nums">
            共 {stats.invoiceCount} 张合规票据
          </div>
        </div>

        <div className="px-5 py-3.5">
          <div className="text-xs text-slate-500">合同待开票余额</div>
          <div className="text-lg font-semibold font-mono tabular-nums text-amber-700 mt-1">
            ¥{stats.pendingContractBalance.toLocaleString('zh-CN', { minimumFractionDigits: 2 })}
          </div>
          <div className="text-xs text-slate-500 mt-0.5">支持分期补录与防超额拦截</div>
        </div>

        <div className="px-5 py-3.5">
          <div className="text-xs text-slate-500">手续达标准予签约项目</div>
          <div className="text-lg font-semibold font-mono tabular-nums text-slate-900 mt-1">
            {stats.eligibleProjectCount} <span className="text-xs font-normal text-slate-500">/ {stats.totalProjectCount}</span>
          </div>
          <div className="text-xs text-slate-500 mt-0.5">无审批预批自动拦截建档</div>
        </div>

        <div className="px-5 py-3.5">
          <div className="text-xs text-slate-500">全链条闭环项目</div>
          <div className="text-lg font-semibold font-mono tabular-nums text-blue-700 mt-1">
            {stats.closedProjectCount} <span className="text-xs font-normal text-slate-500">项</span>
          </div>
          <div className="text-xs text-slate-500 mt-0.5">孤儿合同 0 · 重复报销 0</div>
        </div>
      </div>

      {/* Compliance Verification Overview Chart (Recharts BarChart -> Click to Filter Contracts) */}
      {!loading && !errorMsg && (
        <ComplianceVerificationOverviewChart
          contracts={contracts}
          projectClosures={projectClosures}
          activeFilter={chartFilter}
          onApplyFilter={nextFilter => {
            setChartFilter(nextFilter);
            if (nextFilter) {
              setActiveTab('contracts');
            }
          }}
        />
      )}

      {/* Segmented View Tabs & Search Filter Bar */}
      <div className="px-5 py-3 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3 shrink-0 bg-white">
        <div className="inline-flex items-center p-1 bg-slate-100 rounded-lg max-w-full overflow-x-auto">
          <button
            type="button"
            onClick={() => setActiveTab('closure')}
            className={`px-3 py-1.5 text-xs font-medium rounded-md transition whitespace-nowrap shrink-0 cursor-pointer ${
              activeTab === 'closure'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            项目手续闭环总览 ({filteredClosures.length})
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('project_drilldown')}
            className={`px-3 py-1.5 text-xs font-medium rounded-md transition whitespace-nowrap shrink-0 cursor-pointer ${
              activeTab === 'project_drilldown'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            项目关联穿透 ({projectClosures.length})
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('contracts')}
            className={`px-3 py-1.5 text-xs font-medium rounded-md transition whitespace-nowrap shrink-0 cursor-pointer ${
              activeTab === 'contracts'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            合同台账管理 ({filteredContracts.length})
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('invoices')}
            className={`px-3 py-1.5 text-xs font-medium rounded-md transition whitespace-nowrap shrink-0 cursor-pointer ${
              activeTab === 'invoices'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            电子发票核验池 ({filteredInvoices.length})
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('maintenance_contracts')}
            className={`px-3 py-1.5 text-xs font-medium rounded-md transition whitespace-nowrap shrink-0 cursor-pointer ${
              activeTab === 'maintenance_contracts'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            维保服务合同台账
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2 w-full xl:w-auto">
          <div className="relative flex-1 sm:flex-none min-w-[210px]">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-2.5" />
            <input
              type="text"
              value={keyword}
              onChange={e => setKeyword(e.target.value)}
              placeholder="搜索项目号、合同号、发票号或供应商..."
              className="w-full sm:w-64 pl-8 pr-3 py-1.5 text-xs bg-white border border-slate-200 rounded-lg text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
            />
          </div>

          {activeTab === 'closure' && !activeFocusProjectId && (
            <select
              value={stageFilter}
              onChange={e => setStageFilter(e.target.value as any)}
              className="px-3 py-1.5 text-xs bg-white border border-slate-200 rounded-lg text-slate-700 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
            >
              <option value="has_docs">已建合同/发票项目（默认聚焦）</option>
              <option value="all">全部设备台账项目 ({projectClosures.length})</option>
              <option value="closed">已完成全链条闭环</option>
              <option value="in_progress">分期核销进行中</option>
              <option value="ready_for_contract">手续已齐 · 待签合同/开票</option>
              <option value="blocked_prereq">前置手续未齐 · 拦截待补办</option>
            </select>
          )}

          {activeTab === 'invoices' && (
            <select
              value={bindingFilter}
              onChange={e => setBindingFilter(e.target.value as any)}
              className="px-3 py-1.5 text-xs bg-white border border-slate-200 rounded-lg text-slate-700 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
            >
              <option value="all">全部绑定模式</option>
              <option value="contract">关联正式合同</option>
              <option value="small_project_direct">小额免签合同直连</option>
            </select>
          )}
        </div>
      </div>

      {/* Main Content Viewport */}
      <div className="flex-1 min-h-0 flex flex-col overflow-hidden">
        {errorMsg ? (
          <div className="p-8 text-center space-y-3">
            <div className="text-sm font-medium text-rose-700">{errorMsg}</div>
            <button
              type="button"
              onClick={fetchOverview}
              className="px-4 py-2 text-xs font-medium text-white bg-blue-600 hover:bg-blue-700 rounded-lg cursor-pointer"
            >
              重新加载
            </button>
          </div>
        ) : loading ? (
          <div className="p-5 space-y-3">
            {Array.from({ length: 6 }).map((_, idx) => (
              <div key={idx} className="h-11 bg-slate-100 rounded-lg animate-pulse" />
            ))}
          </div>
        ) : (
          <>
            {/* ==================== TAB 1: Project Closure Matrix ==================== */}
            {activeTab === 'closure' && (
              <div className="max-h-[calc(100vh-280px)] min-h-[280px] overflow-auto relative panoramic-scrollbar">
                {paginatedClosures.length === 0 ? (
                  <div className="p-12 text-center space-y-3">
                    <FileText className="w-8 h-8 text-slate-300 mx-auto" />
                    <div className="text-sm font-medium text-slate-700">当前筛选条件下暂无匹配的项目闭环记录</div>
                    <p className="text-xs text-slate-500">可切换筛选条件查看全院 445 项设备台账，或直接登记关联合同与发票</p>
                  </div>
                ) : (
                  <table className="w-full min-w-[1040px] text-left text-xs border-collapse">
                    <thead className="sticky top-0 z-10 bg-slate-50 border-b border-slate-200 text-slate-500 shadow-2xs">
                      <tr>
                        <th className="py-2.5 px-4 font-medium">项目台账 / 归属科室</th>
                        <th className="py-2.5 px-3 font-medium">立项申请</th>
                        <th className="py-2.5 px-3 font-medium">定标 / 预批手续</th>
                        <th className="py-2.5 px-3 font-medium">关联合同</th>
                        <th className="py-2.5 px-3 font-medium">关联电子发票</th>
                        <th className="py-2.5 px-3 font-medium text-right">核定预算 / 已核销</th>
                        <th className="py-2.5 px-4 font-medium text-right">闭环操作</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {paginatedClosures.map(row => {
                        const rowContracts = contracts.filter(c => c.linkedProjectIds.includes(row.projectId));
                        const rowInvoices = invoices.filter(i => i.projectId === row.projectId);
                        return (
                          <tr key={row.projectId} className="hover:bg-slate-50/80 transition-colors">
                            <td className="py-3 px-4 max-w-[280px]">
                              <div className="flex items-center gap-2">
                                <button
                                  type="button"
                                  onClick={() => onNavigateToProjectLedger(row.projectId)}
                                  className="font-mono tabular-nums font-semibold text-blue-700 hover:underline cursor-pointer shrink-0"
                                >
                                  #{row.projectId}
                                </button>
                                <span className="font-medium text-slate-900 truncate" title={row.projectName}>
                                  {row.projectName}
                                </span>
                              </div>
                              <div className="text-[11px] text-slate-500 mt-0.5 truncate">
                                {row.department} · {row.prerequisite.vendorName || row.category}
                              </div>
                            </td>

                            <td className="py-3 px-3 whitespace-nowrap">
                              {row.prerequisite.hasApproval ? (
                                <div className="text-emerald-700 font-medium inline-flex items-center gap-1">
                                  <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                                  <span>{row.prerequisite.approvalDocLabel}</span>
                                </div>
                              ) : (
                                <div className="text-rose-600 font-medium inline-flex items-center gap-1">
                                  <ShieldAlert className="w-3.5 h-3.5 shrink-0" />
                                  <span>缺少申请审批</span>
                                </div>
                              )}
                            </td>

                            <td className="py-3 px-3">
                              {row.prerequisite.hasPreApproval && row.prerequisite.hasPricingCompliance ? (
                                <div className="text-emerald-700 font-medium inline-flex items-center gap-1 whitespace-nowrap">
                                  <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                                  <span>{row.prerequisite.preApprovalDocLabel}</span>
                                </div>
                              ) : (
                                <div className="text-rose-600 text-[11px] max-w-[200px]">
                                  {row.prerequisite.blockingReasons[0] || '待补齐预批与定标手续'}
                                </div>
                              )}
                            </td>

                            <td className="py-3 px-3">
                              {rowContracts.length > 0 ? (
                                <div className="space-y-0.5">
                                  {rowContracts.map(con => (
                                    <button
                                      key={con.id}
                                      type="button"
                                      onClick={() => {
                                        setDrawerContractId(con.id);
                                        setDrawerInvoiceId(null);
                                        setDrawerMode('contract');
                                      }}
                                      className="block font-mono text-blue-700 hover:underline text-left cursor-pointer"
                                    >
                                      {con.contractNo}
                                    </button>
                                  ))}
                                </div>
                              ) : rowInvoices.some(i => i.bindingMode === 'small_project_direct') ? (
                                <span className="text-slate-500">小额免签合同</span>
                              ) : (
                                <span className="text-slate-400">未登记合同</span>
                              )}
                            </td>

                            <td className="py-3 px-3">
                              {rowInvoices.length > 0 ? (
                                <div className="space-y-0.5">
                                  {rowInvoices.map(inv => (
                                    <button
                                      key={inv.id}
                                      type="button"
                                      onClick={() => {
                                        setDrawerInvoiceId(inv.id);
                                        setDrawerContractId(null);
                                        setDrawerMode('invoice');
                                      }}
                                      className="block font-mono tabular-nums text-slate-800 hover:text-blue-700 hover:underline text-left cursor-pointer"
                                      title={`${inv.remarks || inv.itemName} (¥${inv.totalAmount.toFixed(2)})`}
                                    >
                                      {inv.invoiceNumber} · ¥{inv.totalAmount.toLocaleString('zh-CN', { minimumFractionDigits: 2 })}
                                    </button>
                                  ))}
                                </div>
                              ) : (
                                <span className="text-slate-400">待开票核销</span>
                              )}
                            </td>

                            <td className="py-3 px-3 text-right font-mono tabular-nums whitespace-nowrap">
                              <div className="text-slate-900 font-semibold">
                                ¥{row.invoicedTotalAmount.toLocaleString('zh-CN', { minimumFractionDigits: 2 })}
                              </div>
                              <div className="text-[11px] text-slate-400">
                                预算 ¥{row.approvedAmount.toLocaleString('zh-CN', { minimumFractionDigits: 2 })}
                              </div>
                            </td>

                            <td className="py-3 px-4 text-right whitespace-nowrap">
                              <div className="inline-flex items-center gap-2">
                                {!row.prerequisite.canCreateContract ? (
                                  <button
                                    type="button"
                                    onClick={() => onNavigateToProjectLedger(row.projectId)}
                                    className="text-rose-600 hover:text-rose-800 font-medium cursor-pointer"
                                  >
                                    去补办前置手续
                                  </button>
                                ) : (
                                  <>
                                    {canOperate && rowContracts.length === 0 && !row.prerequisite.canCreateDirectInvoice && (
                                      <button
                                        type="button"
                                        onClick={() => {
                                          setContractModalProjectId(row.projectId);
                                          setIsCreateContractOpen(true);
                                        }}
                                        className="text-blue-600 hover:text-blue-800 font-medium cursor-pointer"
                                      >
                                        登记合同
                                      </button>
                                    )}
                                    {canOperate && (rowContracts.length > 0 || row.prerequisite.canCreateDirectInvoice) && (
                                      <button
                                        type="button"
                                        onClick={() => {
                                          setInvoiceModalContractId(rowContracts[0]?.id || null);
                                          setInvoiceModalProjectId(row.projectId);
                                          setIsCreateInvoiceOpen(true);
                                        }}
                                        className="text-blue-600 hover:text-blue-800 font-medium cursor-pointer"
                                      >
                                        录入发票
                                      </button>
                                    )}
                                    <button
                                      type="button"
                                      onClick={() => onNavigateToProjectLedger(row.projectId)}
                                      className="text-slate-500 hover:text-slate-900 cursor-pointer"
                                    >
                                      台账
                                    </button>
                                  </>
                                )}
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                )}
              </div>
            )}

            {/* ==================== TAB 1B: Project Linkage Drilldown ==================== */}
            {activeTab === 'project_drilldown' && (
              <ProjectLinkageDrilldownView
                projectClosures={projectClosures}
                contracts={contracts}
                invoices={invoices}
                keyword={keyword}
                activeFocusProjectId={activeFocusProjectId}
                canOperate={canOperate}
                onOpenContractDetail={contractId => {
                  setDrawerContractId(contractId);
                  setDrawerInvoiceId(null);
                  setDrawerMode('contract');
                }}
                onOpenInvoiceDetail={invoiceId => {
                  setDrawerInvoiceId(invoiceId);
                  setDrawerContractId(null);
                  setDrawerMode('invoice');
                }}
                onOpenCreateContract={projectId => {
                  setContractModalProjectId(projectId);
                  setIsCreateContractOpen(true);
                }}
                onOpenCreateInvoice={(projectId, contractId) => {
                  setInvoiceModalProjectId(projectId);
                  setInvoiceModalContractId(contractId || null);
                  setIsCreateInvoiceOpen(true);
                }}
                onNavigateToProjectLedger={onNavigateToProjectLedger}
              />
            )}

            {/* ==================== TAB 2: Contracts Ledger ==================== */}
            {activeTab === 'contracts' && (
              <div className="flex flex-col min-h-0">
                {chartFilter && (
                  <div className="px-5 py-2 bg-blue-50/70 border-b border-blue-200 flex flex-wrap items-center justify-between gap-2 text-xs shrink-0">
                    <div className="text-blue-900">
                      <span className="font-semibold">图表联动过滤生效</span>
                      <span className="mx-1.5 text-blue-300" aria-hidden="true">·</span>
                      <span>
                        {chartFilter.year === 'all' ? '全部年度' : `${chartFilter.year}年度`} /{' '}
                        {chartFilter.mode === 'project'
                          ? chartFilter.projectLabel
                          : chartFilter.progressLabel}
                      </span>
                      <span className="mx-1.5 text-blue-300" aria-hidden="true">·</span>
                      <span className="font-mono tabular-nums">命中 {filteredContracts.length} 份合同</span>
                    </div>
                    <button
                      type="button"
                      onClick={() => setChartFilter(null)}
                      className="text-blue-700 hover:text-blue-900 font-medium inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
                    >
                      <X className="w-3.5 h-3.5" />
                      <span>显示全部合同</span>
                    </button>
                  </div>
                )}
                {filteredContracts.length === 0 ? (
                  <div className="p-12 text-center space-y-3">
                    <FileText className="w-8 h-8 text-slate-300 mx-auto" />
                    <div className="text-sm font-medium text-slate-700">暂无匹配的正式合同档案</div>
                    {canOperate && (
                      <button
                        type="button"
                        onClick={() => {
                          setContractModalProjectId(activeFocusProjectId);
                          setIsCreateContractOpen(true);
                        }}
                        className="px-4 py-2 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-lg cursor-pointer"
                      >
                        登记首份关联合同
                      </button>
                    )}
                  </div>
                ) : (
                  <div className="max-h-[calc(100vh-280px)] min-h-[280px] overflow-auto relative panoramic-scrollbar">
                  <table className="w-full min-w-[1040px] text-left text-xs border-collapse">
                    <thead className="sticky top-0 z-10 bg-slate-50 border-b border-slate-200 text-slate-500 shadow-2xs">
                      <tr>
                        <th className="py-2.5 px-4 font-medium">合同编号 / 名称</th>
                        <th className="py-2.5 px-3 font-medium">前置绑定项目与预批</th>
                        <th className="py-2.5 px-3 font-medium">乙方单位</th>
                        <th className="py-2.5 px-3 font-medium text-right">合同总额</th>
                        <th className="py-2.5 px-3 font-medium">累计开票核销进度</th>
                        <th className="py-2.5 px-3 font-medium">履约周期 / 状态</th>
                        <th className="py-2.5 px-4 font-medium text-right">操作</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {filteredContracts.map(con => (
                        <tr key={con.id} className="hover:bg-slate-50/80 transition-colors">
                          <td className="py-3 px-4 max-w-[280px]">
                            <div className="font-mono font-semibold text-slate-900">{con.contractNo}</div>
                            <div className="text-slate-700 truncate mt-0.5" title={con.contractName}>
                              {con.contractName}
                            </div>
                            <div className="text-[11px] text-slate-400 mt-0.5">
                              {CONTRACT_TYPE_LABELS[con.contractType]} · {con.department}
                            </div>
                          </td>

                          <td className="py-3 px-3">
                            <div className="flex flex-wrap items-center gap-1.5">
                              {con.linkedProjectIds.map(pid => (
                                <button
                                  key={pid}
                                  type="button"
                                  onClick={() => onNavigateToProjectLedger(pid)}
                                  className="font-mono font-semibold text-blue-700 hover:underline cursor-pointer"
                                >
                                  项目 #{pid}
                                </button>
                              ))}
                            </div>
                            <div className="text-[11px] text-slate-500 mt-0.5">
                              {con.approvalDocNo} · {con.preApprovalDocNo}
                            </div>
                          </td>

                          <td className="py-3 px-3 max-w-[200px]">
                            <div className="font-medium text-slate-800 truncate" title={con.vendorName}>
                              {con.vendorName}
                            </div>
                            <div className="font-mono text-[11px] text-slate-400 mt-0.5">
                              {con.vendorCreditCode || '-'}
                            </div>
                          </td>

                          <td className="py-3 px-3 text-right font-mono tabular-nums font-semibold text-slate-900 whitespace-nowrap">
                            ¥{con.totalAmount.toLocaleString('zh-CN', { minimumFractionDigits: 2 })}
                          </td>

                          <td className="py-3 px-3 min-w-[180px]">
                            <div className="flex items-center justify-between text-[11px] font-mono tabular-nums mb-1">
                              <span className="text-slate-700">
                                ¥{con.invoicedAmount.toLocaleString('zh-CN', { minimumFractionDigits: 2 })} ({con.invoiceCount}张)
                              </span>
                              <span className="font-semibold text-slate-900">{con.invoicingRate}%</span>
                            </div>
                            <div className="h-1.5 w-full bg-slate-100 rounded-full overflow-hidden">
                              <div
                                className={`h-full rounded-full ${
                                  con.invoicingRate >= 100 ? 'bg-emerald-600' : 'bg-blue-600'
                                }`}
                                style={{ width: `${Math.min(100, con.invoicingRate)}%` }}
                              />
                            </div>
                            {con.remainingAmount > 0 && (
                              <div className="text-[11px] text-amber-700 font-mono tabular-nums mt-0.5">
                                余 ¥{con.remainingAmount.toLocaleString('zh-CN', { minimumFractionDigits: 2 })}
                              </div>
                            )}
                          </td>

                          <td className="py-3 px-3 whitespace-nowrap">
                            <div className="text-slate-800 font-medium">{CONTRACT_STATUS_LABELS[con.status]}</div>
                            <div className="font-mono tabular-nums text-[11px] text-slate-400 mt-0.5">
                              {con.startDate} ~ {con.endDate}
                            </div>
                          </td>

                          <td className="py-3 px-4 text-right whitespace-nowrap">
                            <div className="inline-flex items-center gap-2.5">
                              <button
                                type="button"
                                onClick={() => {
                                  setDrawerContractId(con.id);
                                  setDrawerInvoiceId(null);
                                  setDrawerMode('contract');
                                }}
                                className="text-blue-600 hover:text-blue-800 font-medium inline-flex items-center gap-1 cursor-pointer"
                              >
                                <Eye className="w-3.5 h-3.5" />
                                <span>穿透详情</span>
                              </button>
                              {canOperate && con.remainingAmount > 0 && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setInvoiceModalContractId(con.id);
                                    setInvoiceModalProjectId(con.primaryProjectId);
                                    setIsCreateInvoiceOpen(true);
                                  }}
                                  className="text-slate-700 hover:text-blue-700 font-medium cursor-pointer"
                                >
                                  补录发票
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  </div>
                )}
              </div>
            )}

            {/* ==================== TAB 3: Electronic Invoices Pool ==================== */}
            {activeTab === 'invoices' && (
              <div className="max-h-[calc(100vh-280px)] min-h-[280px] overflow-auto relative panoramic-scrollbar">
                {filteredInvoices.length === 0 ? (
                  <div className="p-12 text-center space-y-3">
                    <FileText className="w-8 h-8 text-slate-300 mx-auto" />
                    <div className="text-sm font-medium text-slate-700">暂无匹配的电子发票核验记录</div>
                    {canOperate && (
                      <button
                        type="button"
                        onClick={() => {
                          setInvoiceModalContractId(null);
                          setInvoiceModalProjectId(activeFocusProjectId);
                          setIsCreateInvoiceOpen(true);
                        }}
                        className="px-4 py-2 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-lg cursor-pointer"
                      >
                        上传全电 PDF 发票
                      </button>
                    )}
                  </div>
                ) : (
                  <table className="w-full min-w-[1100px] text-left text-xs border-collapse">
                    <thead className="sticky top-0 z-10 bg-slate-50 border-b border-slate-200 text-slate-500 shadow-2xs">
                      <tr>
                        <th className="py-2.5 px-4 font-medium">发票号码 / 开票日期</th>
                        <th className="py-2.5 px-3 font-medium">前置绑定关系</th>
                        <th className="py-2.5 px-3 font-medium">销售方 / 应税明细与备注</th>
                        <th className="py-2.5 px-3 font-medium text-right">不含税 / 税额</th>
                        <th className="py-2.5 px-3 font-medium text-right">价税合计</th>
                        <th className="py-2.5 px-3 font-medium">四重核验 / 付款状态</th>
                        <th className="py-2.5 px-4 font-medium text-right">操作</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {filteredInvoices.map(inv => {
                        const allChecksOk =
                          inv.verificationChecks.buyerMatch &&
                          inv.verificationChecks.mathValid &&
                          inv.verificationChecks.duplicateFree &&
                          inv.verificationChecks.budgetWithinLimit;
                        return (
                          <tr key={inv.id} className="hover:bg-slate-50/80 transition-colors">
                            <td className="py-3 px-4 whitespace-nowrap">
                              <div className="font-mono tabular-nums font-semibold text-slate-900">
                                {inv.invoiceNumber}
                              </div>
                              <div className="text-[11px] text-slate-500 mt-0.5 font-mono tabular-nums">
                                {inv.invoiceDate} · {inv.invoiceType}
                              </div>
                            </td>

                            <td className="py-3 px-3">
                              <div className="flex items-center gap-1.5 flex-wrap">
                                <button
                                  type="button"
                                  onClick={() => onNavigateToProjectLedger(inv.projectId)}
                                  className="font-mono font-semibold text-blue-700 hover:underline cursor-pointer"
                                >
                                  项目 #{inv.projectId}
                                </button>
                                <span className="text-slate-300">/</span>
                                {inv.bindingMode === 'contract' && inv.contractId ? (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setDrawerContractId(inv.contractId!);
                                      setDrawerInvoiceId(null);
                                      setDrawerMode('contract');
                                    }}
                                    className="font-mono text-slate-700 hover:text-blue-700 hover:underline cursor-pointer"
                                  >
                                    {inv.contractNo}
                                  </button>
                                ) : (
                                  <span className="text-amber-700 font-medium">小额免签直连</span>
                                )}
                              </div>
                              <div className="text-[11px] text-slate-500 truncate max-w-[210px] mt-0.5" title={inv.projectName}>
                                {inv.department} · {inv.projectName}
                              </div>
                            </td>

                            <td className="py-3 px-3 max-w-[260px]">
                              <div className="font-medium text-slate-900 truncate" title={inv.sellerName}>
                                {inv.sellerName}
                              </div>
                              <div className="text-[11px] text-slate-600 truncate mt-0.5" title={inv.remarks || inv.itemName}>
                                {inv.remarks || inv.itemName}
                              </div>
                            </td>

                            <td className="py-3 px-3 text-right font-mono tabular-nums whitespace-nowrap text-slate-600">
                              <div>¥{inv.amountWithoutTax.toLocaleString('zh-CN', { minimumFractionDigits: 2 })}</div>
                              <div className="text-[11px] text-slate-400">
                                税 {(inv.taxRate * 100).toFixed(0)}% · ¥{inv.taxAmount.toLocaleString('zh-CN', { minimumFractionDigits: 2 })}
                              </div>
                            </td>

                            <td className="py-3 px-3 text-right font-mono tabular-nums font-semibold text-slate-900 whitespace-nowrap">
                              ¥{inv.totalAmount.toLocaleString('zh-CN', { minimumFractionDigits: 2 })}
                            </td>

                            <td className="py-3 px-3 whitespace-nowrap">
                              <div className="flex items-center gap-1.5">
                                {allChecksOk ? (
                                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                                ) : (
                                  <Clock className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                                )}
                                <span className="font-medium text-slate-800">{inv.paymentStatus}</span>
                              </div>
                              <div className="text-[11px] text-slate-400 mt-0.5">
                                {allChecksOk ? '抬头/算术/防重/额度全通过' : '需人工复核'}
                                {inv.fileUrl ? ' · 含原件PDF' : ''}
                              </div>
                            </td>

                            <td className="py-3 px-4 text-right whitespace-nowrap">
                              <button
                                type="button"
                                onClick={() => {
                                  setDrawerInvoiceId(inv.id);
                                  setDrawerContractId(null);
                                  setDrawerMode('invoice');
                                }}
                                className="text-blue-600 hover:text-blue-800 font-medium inline-flex items-center gap-1 cursor-pointer"
                              >
                                <Eye className="w-3.5 h-3.5" />
                                <span>{inv.fileUrl ? '查验PDF / 核销' : '详情 / 核销'}</span>
                              </button>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                )}
              </div>
            )}

            {activeTab === 'maintenance_contracts' && (
              <MaintenanceContractsPanel currentUser={currentUser} showToast={showToast} />
            )}
          </>
        )}
      </div>

      {/* Pagination for Closure Tab */}
      {activeTab === 'closure' && !loading && filteredClosures.length > 0 && (
        <Pagination
          currentPage={closurePage}
          pageSize={closurePageSize}
          totalCount={filteredClosures.length}
          onPageChange={setClosurePage}
          onPageSizeChange={sz => {
            setClosurePageSize(sz);
            setClosurePage(1);
          }}
        />
      )}

      {/* Modals & Detail Drawer */}
      <CreateContractModal
        isOpen={isCreateContractOpen}
        onClose={() => setIsCreateContractOpen(false)}
        projectClosures={projectClosures}
        initialProjectId={contractModalProjectId}
        onSuccess={fetchOverview}
        onJumpToProjectLedger={pid => onNavigateToProjectLedger(pid)}
        showToast={showToast}
      />

      <CreateInvoiceModal
        isOpen={isCreateInvoiceOpen}
        onClose={() => setIsCreateInvoiceOpen(false)}
        contracts={contracts}
        projectClosures={projectClosures}
        existingInvoices={invoices}
        initialContractId={invoiceModalContractId}
        initialProjectId={invoiceModalProjectId}
        onSuccess={fetchOverview}
        onOpenCreateContract={pid => {
          setContractModalProjectId(pid || null);
          setIsCreateContractOpen(true);
        }}
        onJumpToProjectLedger={pid => onNavigateToProjectLedger(pid)}
        showToast={showToast}
      />

      <ContractInvoiceDetailDrawer
        mode={drawerMode}
        contract={drawerContract}
        invoice={drawerInvoice}
        projectClosure={drawerProjectClosure}
        peerInvoices={drawerPeerInvoices}
        allContracts={contracts}
        onClose={() => setDrawerMode(null)}
        onSelectInvoice={inv => {
          setDrawerInvoiceId(inv.id);
          setDrawerContractId(null);
          setDrawerMode('invoice');
        }}
        onSelectContract={con => {
          setDrawerContractId(con.id);
          setDrawerInvoiceId(null);
          setDrawerMode('contract');
        }}
        onOpenAddInvoiceForContract={cid => {
          setInvoiceModalContractId(cid);
          setInvoiceModalProjectId(null);
          setIsCreateInvoiceOpen(true);
        }}
        onJumpToProjectLedger={pid => onNavigateToProjectLedger(pid)}
        onRefresh={fetchOverview}
        showToast={showToast}
        canIntakeEquipment={canAddEquipment(currentUser)}
        onEquipmentIntaked={onEquipmentIntaked}
        onJumpToEquipmentLedger={onJumpToEquipmentLedger}
      />
    </div>
  );
};
