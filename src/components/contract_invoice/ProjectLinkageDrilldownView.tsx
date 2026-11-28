import React, { useMemo, useState, useEffect } from 'react';
import {
  ChevronDown,
  ChevronRight,
  ArrowUpRight,
  FileText,
  CheckCircle2,
  ShieldAlert,
  Plus
} from 'lucide-react';
import {
  ContractWithStats,
  ProcurementInvoiceRecord,
  ProjectClosureSummary
} from '../../types/contractInvoiceTypes';
import { CONTRACT_STATUS_LABELS, CONTRACT_TYPE_LABELS } from '../../utils/contractInvoiceEngine';
import { Pagination } from '../Pagination';

type LinkageFilter = 'all' | 'has_contracts' | 'has_invoices' | 'unlinked';
type SortMode = 'linked_first' | 'invoiced_desc' | 'budget_desc' | 'id_desc';

interface ProjectLinkageDrilldownViewProps {
  projectClosures: ProjectClosureSummary[];
  contracts: ContractWithStats[];
  invoices: ProcurementInvoiceRecord[];
  keyword: string;
  activeFocusProjectId: string | null;
  canOperate: boolean;
  onOpenContractDetail: (contractId: string) => void;
  onOpenInvoiceDetail: (invoiceId: string) => void;
  onOpenCreateContract: (projectId: string) => void;
  onOpenCreateInvoice: (projectId: string, contractId?: string | null) => void;
  onNavigateToProjectLedger: (projectId: string) => void;
}

const CLOSURE_STAGE_META: Record<
  ProjectClosureSummary['closureStage'],
  { label: string; textClass: string }
> = {
  closed: { label: '已闭环核销', textClass: 'text-emerald-700' },
  in_progress: { label: '分期核销中', textClass: 'text-blue-700' },
  ready_for_contract: { label: '手续已齐 · 待建档', textClass: 'text-slate-700' },
  blocked_prereq: { label: '前置手续待补办', textClass: 'text-rose-600' }
};

export const ProjectLinkageDrilldownView: React.FC<ProjectLinkageDrilldownViewProps> = ({
  projectClosures,
  contracts,
  invoices,
  keyword,
  activeFocusProjectId,
  canOperate,
  onOpenContractDetail,
  onOpenInvoiceDetail,
  onOpenCreateContract,
  onOpenCreateInvoice,
  onNavigateToProjectLedger
}) => {
  const [linkageFilter, setLinkageFilter] = useState<LinkageFilter>('all');
  const [departmentFilter, setDepartmentFilter] = useState<string>('all');
  const [sortMode, setSortMode] = useState<SortMode>('linked_first');
  const [expandedProjectIds, setExpandedProjectIds] = useState<Record<string, boolean>>({});
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(15);

  // Build O(1) lookup maps for project -> contracts & invoices
  const contractsByProject = useMemo(() => {
    const map = new Map<string, ContractWithStats[]>();
    contracts.forEach(con => {
      con.linkedProjectIds.forEach(pid => {
        const list = map.get(pid) || [];
        list.push(con);
        map.set(pid, list);
      });
    });
    return map;
  }, [contracts]);

  const invoicesByProject = useMemo(() => {
    const map = new Map<string, ProcurementInvoiceRecord[]>();
    invoices.forEach(inv => {
      const list = map.get(inv.projectId) || [];
      list.push(inv);
      map.set(inv.projectId, list);
    });
    return map;
  }, [invoices]);

  // Distinct departments for filter dropdown
  const departmentOptions = useMemo(() => {
    const set = new Set<string>();
    projectClosures.forEach(p => {
      if (p.department?.trim()) set.add(p.department.trim());
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'zh-CN'));
  }, [projectClosures]);

  // Auto-expand focused project if navigated with a focusedProjectId
  useEffect(() => {
    if (activeFocusProjectId) {
      setExpandedProjectIds(prev => ({ ...prev, [activeFocusProjectId]: true }));
      setLinkageFilter('all');
      setDepartmentFilter('all');
      setPage(1);
    }
  }, [activeFocusProjectId]);

  useEffect(() => {
    setPage(1);
  }, [keyword, linkageFilter, departmentFilter, sortMode, activeFocusProjectId]);

  const counts = useMemo(() => {
    let hasContracts = 0;
    let hasInvoices = 0;
    let unlinked = 0;
    projectClosures.forEach(p => {
      if (p.contractCount > 0) hasContracts++;
      if (p.invoiceCount > 0) hasInvoices++;
      if (p.contractCount === 0 && p.invoiceCount === 0) unlinked++;
    });
    return {
      all: projectClosures.length,
      hasContracts,
      hasInvoices,
      unlinked
    };
  }, [projectClosures]);

  const filteredRows = useMemo(() => {
    const kw = keyword.trim().toLowerCase();
    const list = projectClosures.filter(item => {
      if (activeFocusProjectId && item.projectId !== activeFocusProjectId) return false;
      if (!activeFocusProjectId) {
        if (linkageFilter === 'has_contracts' && item.contractCount === 0) return false;
        if (linkageFilter === 'has_invoices' && item.invoiceCount === 0) return false;
        if (linkageFilter === 'unlinked' && (item.contractCount > 0 || item.invoiceCount > 0)) return false;
        if (departmentFilter !== 'all' && item.department !== departmentFilter) return false;
      }
      if (!kw) return true;
      const rowContracts = contractsByProject.get(item.projectId) || [];
      const rowInvoices = invoicesByProject.get(item.projectId) || [];
      return (
        item.projectId.toLowerCase().includes(kw) ||
        item.projectName.toLowerCase().includes(kw) ||
        item.department.toLowerCase().includes(kw) ||
        item.category.toLowerCase().includes(kw) ||
        (item.prerequisite.vendorName || '').toLowerCase().includes(kw) ||
        rowContracts.some(
          c => c.contractNo.toLowerCase().includes(kw) || c.contractName.toLowerCase().includes(kw)
        ) ||
        rowInvoices.some(i => i.invoiceNumber.toLowerCase().includes(kw))
      );
    });

    return [...list].sort((a, b) => {
      if (sortMode === 'linked_first') {
        const scoreA = (a.contractCount > 0 ? 4 : 0) + (a.invoiceCount > 0 ? 2 : 0) + (a.prerequisite.canCreateContract ? 1 : 0);
        const scoreB = (b.contractCount > 0 ? 4 : 0) + (b.invoiceCount > 0 ? 2 : 0) + (b.prerequisite.canCreateContract ? 1 : 0);
        if (scoreB !== scoreA) return scoreB - scoreA;
        if (b.invoicedTotalAmount !== a.invoicedTotalAmount) return b.invoicedTotalAmount - a.invoicedTotalAmount;
        return b.approvedAmount - a.approvedAmount;
      }
      if (sortMode === 'invoiced_desc') {
        if (b.invoicedTotalAmount !== a.invoicedTotalAmount) return b.invoicedTotalAmount - a.invoicedTotalAmount;
        return b.contractCount - a.contractCount;
      }
      if (sortMode === 'budget_desc') {
        return b.approvedAmount - a.approvedAmount;
      }
      const numA = Number(a.projectId.replace(/[^\d]/g, '')) || 0;
      const numB = Number(b.projectId.replace(/[^\d]/g, '')) || 0;
      return numB - numA;
    });
  }, [
    projectClosures,
    activeFocusProjectId,
    linkageFilter,
    departmentFilter,
    keyword,
    sortMode,
    contractsByProject,
    invoicesByProject
  ]);

  const summaryTotals = useMemo(() => {
    let linkedContractTotalCount = 0;
    let linkedInvoiceTotalAmount = 0;
    let linkedInvoiceTotalCount = 0;
    let projectsWithContract = 0;
    filteredRows.forEach(r => {
      linkedContractTotalCount += r.contractCount;
      linkedInvoiceTotalAmount += r.invoicedTotalAmount;
      linkedInvoiceTotalCount += r.invoiceCount;
      if (r.contractCount > 0) projectsWithContract++;
    });
    return {
      projectCount: filteredRows.length,
      projectsWithContract,
      linkedContractTotalCount,
      linkedInvoiceTotalCount,
      linkedInvoiceTotalAmount
    };
  }, [filteredRows]);

  const paginatedRows = useMemo(() => {
    const start = (page - 1) * pageSize;
    return filteredRows.slice(start, start + pageSize);
  }, [filteredRows, page, pageSize]);

  const toggleExpand = (projectId: string) => {
    setExpandedProjectIds(prev => ({
      ...prev,
      [projectId]: !prev[projectId]
    }));
  };

  const handleContractJump = (projectId: string, rowContracts: ContractWithStats[]) => {
    if (rowContracts.length === 1) {
      onOpenContractDetail(rowContracts[0].id);
      return;
    }
    if (rowContracts.length > 1) {
      setExpandedProjectIds(prev => ({ ...prev, [projectId]: true }));
    }
  };

  return (
    <div className="flex flex-col min-h-full">
      {/* Sub-toolbar: Linkage Filters, Department & Sort + Unboxed Summary Metrics */}
      <div className="px-5 py-3 border-b border-slate-200 bg-slate-50/50 flex flex-col xl:flex-row xl:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          {!activeFocusProjectId && (
            <>
              <div className="inline-flex items-center p-0.5 bg-slate-200/70 rounded-lg">
                <button
                  type="button"
                  onClick={() => setLinkageFilter('all')}
                  className={`px-2.5 py-1 text-xs font-medium rounded-md transition whitespace-nowrap shrink-0 cursor-pointer ${
                    linkageFilter === 'all'
                      ? 'bg-white text-slate-900 shadow-2xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  全部项目 ({counts.all})
                </button>
                <button
                  type="button"
                  onClick={() => setLinkageFilter('has_contracts')}
                  className={`px-2.5 py-1 text-xs font-medium rounded-md transition whitespace-nowrap shrink-0 cursor-pointer ${
                    linkageFilter === 'has_contracts'
                      ? 'bg-white text-slate-900 shadow-2xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  已关联合同 ({counts.hasContracts})
                </button>
                <button
                  type="button"
                  onClick={() => setLinkageFilter('has_invoices')}
                  className={`px-2.5 py-1 text-xs font-medium rounded-md transition whitespace-nowrap shrink-0 cursor-pointer ${
                    linkageFilter === 'has_invoices'
                      ? 'bg-white text-slate-900 shadow-2xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  已有开票 ({counts.hasInvoices})
                </button>
                <button
                  type="button"
                  onClick={() => setLinkageFilter('unlinked')}
                  className={`px-2.5 py-1 text-xs font-medium rounded-md transition whitespace-nowrap shrink-0 cursor-pointer ${
                    linkageFilter === 'unlinked'
                      ? 'bg-white text-slate-900 shadow-2xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  待关联建档 ({counts.unlinked})
                </button>
              </div>

              <select
                value={departmentFilter}
                onChange={e => setDepartmentFilter(e.target.value)}
                aria-label="按归属科室筛选"
                className="px-2.5 py-1.5 text-xs bg-white border border-slate-200 rounded-lg text-slate-700 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
              >
                <option value="all">全部科室 ({departmentOptions.length})</option>
                {departmentOptions.map(dept => (
                  <option key={dept} value={dept}>
                    {dept}
                  </option>
                ))}
              </select>
            </>
          )}

          <select
            value={sortMode}
            onChange={e => setSortMode(e.target.value as SortMode)}
            aria-label="项目列表排序方式"
            className="px-2.5 py-1.5 text-xs bg-white border border-slate-200 rounded-lg text-slate-700 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
          >
            <option value="linked_first">排序：已关联项目优先</option>
            <option value="invoiced_desc">排序：关联发票总额降序</option>
            <option value="budget_desc">排序：项目核定预算降序</option>
            <option value="id_desc">排序：项目编号降序</option>
          </select>
        </div>

        {/* Clean Unboxed Metadata Summary */}
        <div className="flex flex-wrap items-center gap-2 text-xs text-slate-600 font-mono tabular-nums">
          <span>
            当前列表 <strong className="text-slate-900">{summaryTotals.projectCount}</strong> 项
          </span>
          <span className="text-slate-300" aria-hidden="true">·</span>
          <span>
            关联合同 <strong className="text-blue-700">{summaryTotals.linkedContractTotalCount}</strong> 份
          </span>
          <span className="text-slate-300" aria-hidden="true">·</span>
          <span>
            关联发票总额 <strong className="text-emerald-700">¥{summaryTotals.linkedInvoiceTotalAmount.toLocaleString('zh-CN', { minimumFractionDigits: 2 })}</strong>（{summaryTotals.linkedInvoiceTotalCount} 张）
          </span>
        </div>
      </div>

      {/* Main Project-Contract-Invoice Penetration Table */}
      <div className="max-h-[calc(100vh-300px)] min-h-[280px] overflow-auto relative panoramic-scrollbar flex-1">
        {paginatedRows.length === 0 ? (
          <div className="p-12 text-center space-y-3">
            <FileText className="w-8 h-8 text-slate-300 mx-auto" />
            <div className="text-sm font-medium text-slate-700">未找到符合条件的项目台账记录</div>
            <p className="text-xs text-slate-500">请尝试清空搜索关键词或切换关联状态筛选</p>
            {(linkageFilter !== 'all' || departmentFilter !== 'all') && (
              <button
                type="button"
                onClick={() => {
                  setLinkageFilter('all');
                  setDepartmentFilter('all');
                }}
                className="px-3.5 py-1.5 text-xs font-medium text-blue-700 bg-blue-50 hover:bg-blue-100 rounded-lg transition cursor-pointer"
              >
                重置筛选查看全部项目
              </button>
            )}
          </div>
        ) : (
          <table className="w-full min-w-[1060px] text-left text-xs border-collapse">
            <thead className="sticky top-0 z-10 bg-slate-50 border-b border-slate-200 text-slate-500 shadow-2xs">
              <tr>
                <th className="py-2.5 pl-4 pr-2 font-medium w-9" aria-label="展开穿透明细" />
                <th className="py-2.5 px-3 font-medium">项目台账 / 归属科室与供应商</th>
                <th className="py-2.5 px-3 font-medium whitespace-nowrap">前置手续 / 闭环阶段</th>
                <th className="py-2.5 px-3 font-medium text-right whitespace-nowrap">核定预算</th>
                <th className="py-2.5 px-3 font-medium text-right whitespace-nowrap">关联合同数</th>
                <th className="py-2.5 px-3 font-medium text-right whitespace-nowrap">关联发票总额</th>
                <th className="py-2.5 px-4 font-medium text-right whitespace-nowrap">穿透跳转</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {paginatedRows.map(row => {
                const rowContracts = contractsByProject.get(row.projectId) || [];
                const rowInvoices = invoicesByProject.get(row.projectId) || [];
                const isExpanded = Boolean(expandedProjectIds[row.projectId]);
                const hasLinkedDocs = rowContracts.length > 0 || rowInvoices.length > 0;
                const stageMeta = CLOSURE_STAGE_META[row.closureStage];
                const invoicedRatio =
                  row.approvedAmount > 0
                    ? Math.min(100, Math.round((row.invoicedTotalAmount / row.approvedAmount) * 100))
                    : row.invoicedTotalAmount > 0
                      ? 100
                      : 0;

                return (
                  <React.Fragment key={row.projectId}>
                    <tr
                      className={`transition-colors ${
                        isExpanded ? 'bg-blue-50/40' : 'hover:bg-slate-50/80'
                      }`}
                    >
                      {/* Expand Toggle */}
                      <td className="py-3 pl-4 pr-2 align-middle">
                        <button
                          type="button"
                          onClick={() => toggleExpand(row.projectId)}
                          aria-label={isExpanded ? '收起关联穿透明细' : '展开关联穿透明细'}
                          title={hasLinkedDocs ? '展开查看关联合同与发票明细' : '展开查看项目前置手续与建档入口'}
                          className={`p-1 rounded transition cursor-pointer ${
                            hasLinkedDocs
                              ? 'text-slate-600 hover:text-blue-700 hover:bg-blue-100/60'
                              : 'text-slate-300 hover:text-slate-600 hover:bg-slate-100'
                          }`}
                        >
                          {isExpanded ? (
                            <ChevronDown className="w-4 h-4" />
                          ) : (
                            <ChevronRight className="w-4 h-4" />
                          )}
                        </button>
                      </td>

                      {/* Project ID, Name & Unboxed Metadata */}
                      <td className="py-3 px-3 max-w-[340px]">
                        <div className="flex items-center gap-2 min-w-0">
                          <button
                            type="button"
                            onClick={() => onNavigateToProjectLedger(row.projectId)}
                            className="font-mono tabular-nums font-semibold text-blue-700 hover:underline shrink-0 cursor-pointer"
                            title="前往设备项目台账查看该项目"
                          >
                            #{row.projectId}
                          </button>
                          <span className="font-medium text-slate-900 truncate" title={row.projectName}>
                            {row.projectName}
                          </span>
                        </div>
                        <div className="text-[11px] text-slate-500 mt-0.5 truncate">
                          <span>{row.department}</span>
                          <span className="mx-1.5 text-slate-300" aria-hidden="true">·</span>
                          <span>{row.category || '医疗设备项目'}</span>
                          {row.prerequisite.vendorName && (
                            <>
                              <span className="mx-1.5 text-slate-300" aria-hidden="true">·</span>
                              <span className="text-slate-600">{row.prerequisite.vendorName}</span>
                            </>
                          )}
                        </div>
                      </td>

                      {/* Prerequisites & Closure Stage */}
                      <td className="py-3 px-3 whitespace-nowrap">
                        <div className={`font-medium inline-flex items-center gap-1 ${stageMeta.textClass}`}>
                          {row.prerequisite.canCreateContract ? (
                            <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                          ) : (
                            <ShieldAlert className="w-3.5 h-3.5 shrink-0" />
                          )}
                          <span>{stageMeta.label}</span>
                        </div>
                        <div className="text-[11px] text-slate-500 mt-0.5">
                          {row.prerequisite.hasApproval ? row.prerequisite.approvalDocLabel : '缺立项批复'}
                          <span className="mx-1 text-slate-300" aria-hidden="true">/</span>
                          {row.prerequisite.hasPreApproval ? row.prerequisite.preApprovalDocLabel : '缺费用预批'}
                        </div>
                      </td>

                      {/* Approved Budget */}
                      <td className="py-3 px-3 text-right font-mono tabular-nums whitespace-nowrap">
                        <div className="font-medium text-slate-800">
                          ¥{row.approvedAmount.toLocaleString('zh-CN', { minimumFractionDigits: 2 })}
                        </div>
                      </td>

                      {/* Inline Linked Contract Count -> Clickable to Jump to Contract Detail */}
                      <td className="py-3 px-3 text-right font-mono tabular-nums whitespace-nowrap">
                        {rowContracts.length > 0 ? (
                          <div className="flex flex-col items-end">
                            <button
                              type="button"
                              onClick={() => handleContractJump(row.projectId, rowContracts)}
                              className="inline-flex items-center gap-1 font-semibold text-blue-700 hover:text-blue-900 hover:underline cursor-pointer"
                              title={
                                rowContracts.length === 1
                                  ? `点击直接查看合同详情：${rowContracts[0].contractNo}`
                                  : `该项目关联 ${rowContracts.length} 份合同，点击展开并跳转合同详情`
                              }
                            >
                              <span>{rowContracts.length} 份合同</span>
                              <ArrowUpRight className="w-3.5 h-3.5 shrink-0" />
                            </button>
                            <div className="text-[11px] text-slate-500 mt-0.5">
                              总额 ¥{row.contractsTotalAmount.toLocaleString('zh-CN', { minimumFractionDigits: 2 })}
                            </div>
                          </div>
                        ) : rowInvoices.some(i => i.bindingMode === 'small_project_direct') ? (
                          <div className="flex flex-col items-end">
                            <span className="text-slate-600 font-medium">0 份</span>
                            <span className="text-[11px] text-amber-700 mt-0.5">小额免签直连</span>
                          </div>
                        ) : (
                          <div className="flex flex-col items-end">
                            <span className="text-slate-400">0 份</span>
                            <span className="text-[11px] text-slate-400 mt-0.5">未关联建档</span>
                          </div>
                        )}
                      </td>

                      {/* Inline Linked Invoice Total Amount */}
                      <td className="py-3 px-3 text-right font-mono tabular-nums whitespace-nowrap">
                        <div className="flex flex-col items-end">
                          {rowInvoices.length > 0 ? (
                            <button
                              type="button"
                              onClick={() =>
                                rowInvoices.length === 1
                                  ? onOpenInvoiceDetail(rowInvoices[0].id)
                                  : toggleExpand(row.projectId)
                              }
                              className="font-semibold text-emerald-700 hover:text-emerald-900 hover:underline cursor-pointer"
                              title={
                                rowInvoices.length === 1
                                  ? `点击查验发票详情：${rowInvoices[0].invoiceNumber}`
                                  : `共 ${rowInvoices.length} 张关联发票，点击展开查看明细`
                              }
                            >
                              ¥{row.invoicedTotalAmount.toLocaleString('zh-CN', { minimumFractionDigits: 2 })}
                            </button>
                          ) : (
                            <span className="text-slate-400">¥0.00</span>
                          )}
                          <div className="text-[11px] text-slate-500 mt-0.5 flex items-center gap-1.5">
                            <span>{row.invoiceCount} 张发票</span>
                            {row.approvedAmount > 0 && row.invoicedTotalAmount > 0 && (
                              <>
                                <span className="text-slate-300" aria-hidden="true">·</span>
                                <span>{invoicedRatio}%</span>
                              </>
                            )}
                          </div>
                        </div>
                      </td>

                      {/* Row Penetration Actions */}
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        <div className="inline-flex items-center justify-end gap-3">
                          {rowContracts.length === 1 ? (
                            <button
                              type="button"
                              onClick={() => onOpenContractDetail(rowContracts[0].id)}
                              className="text-blue-700 hover:text-blue-900 font-medium inline-flex items-center gap-0.5 cursor-pointer whitespace-nowrap"
                            >
                              <span>合同详情</span>
                              <ArrowUpRight className="w-3.5 h-3.5 shrink-0" />
                            </button>
                          ) : rowContracts.length > 1 ? (
                            <button
                              type="button"
                              onClick={() => toggleExpand(row.projectId)}
                              className="text-blue-700 hover:text-blue-900 font-medium inline-flex items-center gap-0.5 cursor-pointer whitespace-nowrap"
                            >
                              <span>选择合同 ({rowContracts.length})</span>
                            </button>
                          ) : canOperate && row.prerequisite.canCreateContract ? (
                            <button
                              type="button"
                              onClick={() => onOpenCreateContract(row.projectId)}
                              className="text-blue-600 hover:text-blue-800 font-medium inline-flex items-center gap-0.5 cursor-pointer whitespace-nowrap"
                            >
                              <Plus className="w-3.5 h-3.5 shrink-0" />
                              <span>登记合同</span>
                            </button>
                          ) : (
                            <span className="text-slate-400">暂无合同</span>
                          )}

                          <button
                            type="button"
                            onClick={() => onNavigateToProjectLedger(row.projectId)}
                            className="text-slate-500 hover:text-slate-900 cursor-pointer whitespace-nowrap"
                          >
                            项目台账
                          </button>
                        </div>
                      </td>
                    </tr>

                    {/* Expanded Inline Penetration Row: Linked Contracts & Invoices Breakdown */}
                    {isExpanded && (
                      <tr className="bg-slate-50/70">
                        <td colSpan={7} className="px-6 py-4 border-t border-slate-200/80">
                          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                            {/* Column 1: Linked Contracts List */}
                            <div className="min-w-0">
                              <div className="flex items-center justify-between pb-2 border-b border-slate-200">
                                <span className="text-xs font-semibold text-slate-800">
                                  关联合同明细（{rowContracts.length} 份）
                                </span>
                                {canOperate && row.prerequisite.canCreateContract && (
                                  <button
                                    type="button"
                                    onClick={() => onOpenCreateContract(row.projectId)}
                                    className="text-xs font-medium text-blue-700 hover:text-blue-900 inline-flex items-center gap-1 cursor-pointer"
                                  >
                                    <Plus className="w-3.5 h-3.5" />
                                    <span>新增关联合同</span>
                                  </button>
                                )}
                              </div>

                              {rowContracts.length === 0 ? (
                                <div className="py-4 text-xs text-slate-500">
                                  {row.prerequisite.canCreateDirectInvoice
                                    ? '本项目符合小额免签合同直连政策，可直接关联发票核销，也可补充登记正式合同。'
                                    : row.prerequisite.canCreateContract
                                      ? '前置审批与预批手续已齐备，尚未登记正式采购/维保合同。'
                                      : `受合规准入拦截：${row.prerequisite.blockingReasons.join('；')}`}
                                </div>
                              ) : (
                                <div className="divide-y divide-slate-200/70">
                                  {rowContracts.map(con => (
                                    <div
                                      key={con.id}
                                      className="py-2.5 flex items-center justify-between gap-3"
                                    >
                                      <div className="min-w-0 flex-1">
                                        <div className="flex items-center gap-2">
                                          <button
                                            type="button"
                                            onClick={() => onOpenContractDetail(con.id)}
                                            className="font-mono font-semibold text-blue-700 hover:underline cursor-pointer shrink-0"
                                          >
                                            {con.contractNo}
                                          </button>
                                          <span className="text-slate-900 font-medium truncate" title={con.contractName}>
                                            {con.contractName}
                                          </span>
                                        </div>
                                        <div className="text-[11px] text-slate-500 mt-0.5 truncate">
                                          {CONTRACT_TYPE_LABELS[con.contractType]} · {con.vendorName} · {CONTRACT_STATUS_LABELS[con.status]}
                                        </div>
                                      </div>

                                      <div className="text-right font-mono tabular-nums shrink-0">
                                        <div className="text-slate-900 font-semibold">
                                          ¥{con.totalAmount.toLocaleString('zh-CN', { minimumFractionDigits: 2 })}
                                        </div>
                                        <div className="text-[11px] text-slate-500">
                                          已开票 {con.invoicingRate}%（{con.invoiceCount} 张）
                                        </div>
                                      </div>

                                      <button
                                        type="button"
                                        onClick={() => onOpenContractDetail(con.id)}
                                        className="px-2.5 py-1.5 text-xs font-medium text-blue-700 bg-white border border-blue-200 hover:bg-blue-50 rounded-md inline-flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer"
                                      >
                                        <span>查看合同详情</span>
                                        <ArrowUpRight className="w-3.5 h-3.5" />
                                      </button>
                                    </div>
                                  ))}
                                </div>
                              )}
                            </div>

                            {/* Column 2: Linked Invoices List */}
                            <div className="min-w-0">
                              <div className="flex items-center justify-between pb-2 border-b border-slate-200">
                                <span className="text-xs font-semibold text-slate-800">
                                  关联电子发票明细（{rowInvoices.length} 张 · 合计 ¥{row.invoicedTotalAmount.toLocaleString('zh-CN', { minimumFractionDigits: 2 })}）
                                </span>
                                {canOperate && (rowContracts.length > 0 || row.prerequisite.canCreateDirectInvoice) && (
                                  <button
                                    type="button"
                                    onClick={() => onOpenCreateInvoice(row.projectId, rowContracts[0]?.id || null)}
                                    className="text-xs font-medium text-blue-700 hover:text-blue-900 inline-flex items-center gap-1 cursor-pointer"
                                  >
                                    <Plus className="w-3.5 h-3.5" />
                                    <span>上传 / 录入发票</span>
                                  </button>
                                )}
                              </div>

                              {rowInvoices.length === 0 ? (
                                <div className="py-4 text-xs text-slate-500">
                                  暂未登记关联电子发票。
                                </div>
                              ) : (
                                <div className="divide-y divide-slate-200/70">
                                  {rowInvoices.map(inv => (
                                    <div
                                      key={inv.id}
                                      className="py-2.5 flex items-center justify-between gap-3"
                                    >
                                      <div className="min-w-0 flex-1">
                                        <div className="flex items-center gap-2">
                                          <button
                                            type="button"
                                            onClick={() => onOpenInvoiceDetail(inv.id)}
                                            className="font-mono tabular-nums font-semibold text-slate-900 hover:text-blue-700 hover:underline cursor-pointer shrink-0"
                                          >
                                            {inv.invoiceNumber}
                                          </button>
                                          <span className="text-[11px] text-slate-500 font-mono tabular-nums shrink-0">
                                            {inv.invoiceDate}
                                          </span>
                                        </div>
                                        <div className="text-[11px] text-slate-500 mt-0.5 truncate">
                                          {inv.sellerName} · {inv.bindingMode === 'contract' ? `合同 ${inv.contractNo || '-'}` : '小额免签直连'} · {inv.paymentStatus}
                                        </div>
                                      </div>

                                      <div className="text-right font-mono tabular-nums shrink-0">
                                        <div className="text-emerald-700 font-semibold">
                                          ¥{inv.totalAmount.toLocaleString('zh-CN', { minimumFractionDigits: 2 })}
                                        </div>
                                        <div className="text-[11px] text-slate-400">
                                          税额 ¥{inv.taxAmount.toLocaleString('zh-CN', { minimumFractionDigits: 2 })}
                                        </div>
                                      </div>

                                      <button
                                        type="button"
                                        onClick={() => onOpenInvoiceDetail(inv.id)}
                                        className="px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-md whitespace-nowrap shrink-0 cursor-pointer"
                                      >
                                        票据详情
                                      </button>
                                    </div>
                                  ))}
                                </div>
                              )}
                            </div>
                          </div>
                        </td>
                      </tr>
                    )}
                  </React.Fragment>
                );
              })}
            </tbody>
          </table>
        )}
      </div>

      {/* Pagination */}
      {filteredRows.length > 0 && (
        <Pagination
          currentPage={page}
          pageSize={pageSize}
          totalCount={filteredRows.length}
          onPageChange={setPage}
          onPageSizeChange={sz => {
            setPageSize(sz);
            setPage(1);
          }}
        />
      )}
    </div>
  );
};
