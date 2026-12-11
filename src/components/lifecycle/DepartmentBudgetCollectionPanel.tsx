import React, { useState, useEffect, useMemo, useCallback } from 'react';
import {
  Plus,
  RefreshCw,
  Download,
  CheckCircle2,
  XCircle,
  X,
  Building2,
  ListChecks,
  Search,
  ArrowRight
} from 'lucide-react';
import type { AuthUser } from '../../types';
import type { ApprovalApplication } from '../../types/approvalTypes';
import type {
  DepartmentBudgetProposal,
  DepartmentBudgetRollupRow,
  DeptBudgetCategory,
  DeptBudgetProposalStatus
} from '../../types/enterpriseExtensionTypes';
import { canApproveFinanceOrAuditByPolicy, canManageMasterDataByPolicy } from '../../utils/rbacPolicy';

interface DepartmentBudgetCollectionPanelProps {
  currentUser?: AuthUser;
  departments?: string[];
  onBudgetMerged?: () => void;
  onLaunchProcurementApproval?: (prefill: Partial<ApprovalApplication>) => void;
  showToast?: (message: string, type?: 'success' | 'info' | 'warning') => void;
}

const CATEGORY_LABELS: Record<DeptBudgetCategory, string> = {
  equipment_purchase: '设备购置与更新',
  maintenance_repair: '维保与大修经费',
  metrology_calibration: '计量与质控检测'
};

const STATUS_META: Record<DeptBudgetProposalStatus, { label: string; color: string }> = {
  draft: { label: '草稿编制中', color: 'text-slate-500' },
  submitted: { label: '待财务/装备科审核', color: 'text-amber-700' },
  dept_approved: { label: '科室已审待院批', color: 'text-blue-700' },
  finance_approved: { label: '已批复并入预算池', color: 'text-emerald-700' },
  rejected: { label: '已驳回退改', color: 'text-rose-600' }
};

const PRIORITY_LABELS: Record<'critical' | 'high' | 'normal', { label: string; color: string }> = {
  critical: { label: '临床急需', color: 'text-rose-700 font-semibold' },
  high: { label: '重点保障', color: 'text-amber-700 font-medium' },
  normal: { label: '常规更新', color: 'text-slate-600' }
};

function escapeCsvCell(val: unknown): string {
  const s = String(val ?? '');
  const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
  return `"${safe.replace(/"/g, '""')}"`;
}

function formatWan(amount: number): string {
  const wan = (Number(amount) || 0) / 10000;
  return `${wan.toLocaleString('zh-CN', { minimumFractionDigits: 1, maximumFractionDigits: 1 })} 万`;
}

export const DepartmentBudgetCollectionPanel: React.FC<DepartmentBudgetCollectionPanelProps> = ({
  currentUser,
  departments = [],
  onBudgetMerged,
  onLaunchProcurementApproval,
  showToast
}) => {
  const canApprove = useMemo(
    () => canApproveFinanceOrAuditByPolicy(currentUser) || canManageMasterDataByPolicy(currentUser),
    [currentUser]
  );

  const currentYear = new Date().getFullYear();
  const [fiscalYearFilter, setFiscalYearFilter] = useState<string>('all');
  const [deptFilter, setDeptFilter] = useState<string>('all');
  const [keyword, setKeyword] = useState<string>('');
  const [viewMode, setViewMode] = useState<'rollup' | 'proposals'>('rollup');

  const [loading, setLoading] = useState<boolean>(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [proposals, setProposals] = useState<DepartmentBudgetProposal[]>([]);
  const [rollup, setRollup] = useState<DepartmentBudgetRollupRow[]>([]);
  const [summary, setSummary] = useState({
    totalProposals: 0,
    departmentCount: 0,
    totalSubmitted: 0,
    totalApproved: 0,
    pendingReviewCount: 0
  });

  // 填报弹窗
  const [isSubmitOpen, setIsSubmitOpen] = useState<boolean>(false);
  const [submitting, setSubmitting] = useState<boolean>(false);
  const [formYear, setFormYear] = useState<number>(currentYear + 1);
  const [formDept, setFormDept] = useState<string>(currentUser?.departmentName || '医学影像科');
  const [formCategory, setFormCategory] = useState<DeptBudgetCategory>('equipment_purchase');
  const [formItemName, setFormItemName] = useState<string>('');
  const [formSpecHint, setFormSpecHint] = useState<string>('');
  const [formQty, setFormQty] = useState<string>('1');
  const [formUnitPrice, setFormUnitPrice] = useState<string>('150000');
  const [formPriority, setFormPriority] = useState<'critical' | 'high' | 'normal'>('high');
  const [formExpectedVol, setFormExpectedVol] = useState<string>('');
  const [formJustification, setFormJustification] = useState<string>('');

  // 批复弹窗
  const [reviewingItem, setReviewingItem] = useState<DepartmentBudgetProposal | null>(null);
  const [reviewDecision, setReviewDecision] = useState<'finance_approved' | 'rejected'>('finance_approved');
  const [reviewAmount, setReviewAmount] = useState<string>('');
  const [reviewComment, setReviewComment] = useState<string>('');
  const [mergeIntoPool, setMergeIntoPool] = useState<boolean>(true);
  const [reviewSaving, setReviewSaving] = useState<boolean>(false);
  const [batchApproving, setBatchApproving] = useState<boolean>(false);

  const fetchData = useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const qs = new URLSearchParams();
      if (fiscalYearFilter !== 'all') qs.set('fiscalYear', fiscalYearFilter);
      if (deptFilter !== 'all') qs.set('department', deptFilter);
      const res = await fetch(`/api/enterprise/dept-budgets?${qs.toString()}`);
      const json = await res.json();
      if (!res.ok || !json?.success) throw new Error(json?.error || '读取科室年度预算收集数据失败');
      setProposals(json.data?.proposals || []);
      setRollup(json.data?.departmentRollup || []);
      if (json.data?.summary) setSummary(json.data.summary);
    } catch (err: any) {
      setErrorMsg(err?.message || '读取科室年度预算收集数据失败');
    } finally {
      setLoading(false);
    }
  }, [fiscalYearFilter, deptFilter]);

  useEffect(() => {
    void fetchData();
  }, [fetchData]);

  const allDeptOptions = useMemo(() => {
    const set = new Set<string>(departments.filter(Boolean));
    proposals.forEach(p => {
      if (p.department) set.add(p.department);
    });
    ['医学影像科', '重症医学科(ICU)', '检验科', '手术室', '急诊医学科', '心内科', '呼吸与危重症医学科', '超声医学科'].forEach(d =>
      set.add(d)
    );
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'zh-CN'));
  }, [departments, proposals]);

  const yearOptions = useMemo(() => {
    const set = new Set<number>([currentYear, currentYear + 1]);
    proposals.forEach(p => set.add(p.fiscalYear));
    return Array.from(set).sort((a, b) => b - a);
  }, [currentYear, proposals]);

  const filteredProposals = useMemo(() => {
    const q = keyword.trim().toLowerCase();
    if (!q) return proposals;
    return proposals.filter(p =>
      `${p.id} ${p.department} ${p.itemName} ${p.specHint || ''} ${p.applicantName} ${p.justification}`
        .toLowerCase()
        .includes(q)
    );
  }, [proposals, keyword]);

  const handleSubmitProposal = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!formDept.trim() || !formItemName.trim()) {
      showToast?.('请填写申报科室和设备/项目名称', 'warning');
      return;
    }
    setSubmitting(true);
    try {
      const res = await fetch('/api/enterprise/dept-budgets', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fiscalYear: formYear,
          department: formDept.trim(),
          category: formCategory,
          itemName: formItemName.trim(),
          specHint: formSpecHint.trim() || undefined,
          quantity: Number(formQty) || 1,
          unitPrice: Number(formUnitPrice) || 0,
          priority: formPriority,
          expectedAnnualVolume: formExpectedVol ? Number(formExpectedVol) : undefined,
          justification: formJustification.trim() || '临床业务增量及老旧设备更新需求'
        })
      });
      const json = await res.json();
      if (!res.ok || !json?.success) throw new Error(json?.error || '提交申报失败');
      setIsSubmitOpen(false);
      setFormItemName('');
      setFormSpecHint('');
      setFormJustification('');
      setFormExpectedVol('');
      showToast?.(`已提交 ${formDept} ${formYear} 年度预算申报`, 'success');
      await fetchData();
    } catch (err: any) {
      showToast?.(err?.message || '提交申报失败', 'warning');
    } finally {
      setSubmitting(false);
    }
  };

  const openReviewModal = (item: DepartmentBudgetProposal, defaultDecision: 'finance_approved' | 'rejected') => {
    setReviewingItem(item);
    setReviewDecision(defaultDecision);
    setReviewAmount(String(item.approvedAmount ?? item.totalAmount));
    setReviewComment(defaultDecision === 'finance_approved' ? '同意纳入年度预算池统筹安排' : '');
    setMergeIntoPool(true);
  };

  const handleConfirmReview = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reviewingItem) return;
    setReviewSaving(true);
    try {
      const res = await fetch(`/api/enterprise/dept-budgets/${encodeURIComponent(reviewingItem.id)}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          status: reviewDecision,
          approvedAmount: reviewDecision === 'finance_approved' ? Number(reviewAmount) || 0 : undefined,
          reviewComment: reviewComment.trim(),
          mergeIntoBudgetPool: reviewDecision === 'finance_approved' ? mergeIntoPool : false
        })
      });
      const json = await res.json();
      if (!res.ok || !json?.success) throw new Error(json?.error || '审核操作失败');
      setReviewingItem(null);
      if (reviewDecision === 'finance_approved' && json.data?.linkedBudgetPoolName) {
        showToast?.(`已批复并自动并入年度预算池【${json.data.linkedBudgetPoolName}】`, 'success');
        onBudgetMerged?.();
      } else {
        showToast?.(reviewDecision === 'finance_approved' ? '已批复该科室预算申报' : '已驳回该预算申报', 'info');
      }
      await fetchData();
    } catch (err: any) {
      showToast?.(err?.message || '审核操作失败', 'warning');
    } finally {
      setReviewSaving(false);
    }
  };

  const handleBatchApprovePending = async () => {
    if (batchApproving || summary.pendingReviewCount <= 0) return;
    setBatchApproving(true);
    try {
      const res = await fetch('/api/enterprise/dept-budgets/batch-approve', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fiscalYear: fiscalYearFilter !== 'all' ? Number(fiscalYearFilter) : undefined,
          department: deptFilter !== 'all' ? deptFilter : undefined
        })
      });
      const json = await res.json();
      if (!res.ok || !json?.success) throw new Error(json?.error || '批量批复失败');
      if (json.approvedCount > 0) {
        showToast?.(
          `已一键批量批复 ${json.approvedCount} 项科室预算申报（合计 ¥${Number(json.totalApprovedAmount || 0).toLocaleString('zh-CN')}）并自动并入年度预算池`,
          'success'
        );
        onBudgetMerged?.();
      } else {
        showToast?.('当前筛选条件下没有待审核的预算申报项', 'info');
      }
      await fetchData();
    } catch (err: any) {
      showToast?.(err?.message || '批量批复失败', 'warning');
    } finally {
      setBatchApproving(false);
    }
  };

  const handleExportCsv = () => {
    const headers = [
      '申报单号',
      '预算年度',
      '申报科室',
      '预算科目',
      '设备/项目名称',
      '参考型号规格',
      '数量',
      '预估单价(元)',
      '申报总额(元)',
      '优先级',
      '预计年检查人次',
      '审核状态',
      '核定批复金额(元)',
      '并入年度预算池',
      '申报人',
      '申报理由'
    ];
    const rows = filteredProposals.map(p => [
      p.id,
      p.fiscalYear,
      p.department,
      CATEGORY_LABELS[p.category],
      p.itemName,
      p.specHint || '',
      p.quantity,
      p.unitPrice,
      p.totalAmount,
      PRIORITY_LABELS[p.priority].label,
      p.expectedAnnualVolume ?? '',
      STATUS_META[p.status].label,
      p.approvedAmount ?? '',
      p.linkedBudgetPoolName || '',
      p.applicantName,
      p.justification
    ]);
    const csv = '\uFEFF' + [headers, ...rows].map(r => r.map(escapeCsvCell).join(',')).join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `科室年度设备预算收集汇总_${fiscalYearFilter === 'all' ? '全年度' : fiscalYearFilter}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-4">
      {/* 4 项核心 KPI */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="bg-white p-4 rounded-xl border border-slate-200">
          <div className="text-[11px] font-medium text-slate-500">已收集科室申报项</div>
          <div className="mt-1.5 text-xl font-bold font-mono tabular-nums text-slate-900">
            {summary.totalProposals} <span className="text-xs font-normal text-slate-500">项</span>
          </div>
          <div className="mt-1 text-[11px] text-slate-400">
            待财务/院级审核 <span className="font-mono text-amber-700 font-semibold">{summary.pendingReviewCount}</span> 项
          </div>
        </div>
        <div className="bg-white p-4 rounded-xl border border-slate-200">
          <div className="text-[11px] font-medium text-slate-500">已参与填报科室数</div>
          <div className="mt-1.5 text-xl font-bold font-mono tabular-nums text-slate-900">
            {summary.departmentCount} <span className="text-xs font-normal text-slate-500">个科室</span>
          </div>
          <div className="mt-1 text-[11px] text-slate-400">自下而上汇总年度预算需求</div>
        </div>
        <div className="bg-white p-4 rounded-xl border border-slate-200">
          <div className="text-[11px] font-medium text-slate-500">各科室申报总金额</div>
          <div className="mt-1.5 text-xl font-bold font-mono tabular-nums text-slate-900">
            ¥{formatWan(summary.totalSubmitted)}
          </div>
          <div className="mt-1 text-[11px] text-slate-400 font-mono tabular-nums">
            ¥{summary.totalSubmitted.toLocaleString('zh-CN')}
          </div>
        </div>
        <div className="bg-white p-4 rounded-xl border border-slate-200">
          <div className="text-[11px] font-medium text-slate-500">已批复并入年度预算池</div>
          <div className="mt-1.5 text-xl font-bold font-mono tabular-nums text-emerald-700">
            ¥{formatWan(summary.totalApproved)}
          </div>
          <div className="mt-1 text-[11px] text-slate-400 tabular-nums">
            全院批复率{' '}
            <span className="font-mono font-semibold text-slate-700">
              {summary.totalSubmitted > 0
                ? `${Math.round((summary.totalApproved / summary.totalSubmitted) * 1000) / 10}%`
                : '0%'}
            </span>
          </div>
        </div>
      </div>

      {/* 工具栏 */}
      <div className="bg-white rounded-xl border border-slate-200 p-3 flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-lg border border-slate-200 p-0.5 bg-slate-50">
            <button
              type="button"
              onClick={() => setViewMode('rollup')}
              className={`px-3 py-1.5 text-xs font-semibold rounded-md inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer ${
                viewMode === 'rollup' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Building2 className="w-3.5 h-3.5" />
              各科室汇总表 ({rollup.length})
            </button>
            <button
              type="button"
              onClick={() => setViewMode('proposals')}
              className={`px-3 py-1.5 text-xs font-semibold rounded-md inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer ${
                viewMode === 'proposals' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <ListChecks className="w-3.5 h-3.5" />
              预算申报明细 ({filteredProposals.length})
            </button>
          </div>

          <select
            value={fiscalYearFilter}
            onChange={e => setFiscalYearFilter(e.target.value)}
            className="px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg bg-white text-slate-700"
          >
            <option value="all">全部预算年度</option>
            {yearOptions.map(y => (
              <option key={y} value={String(y)}>
                {y} 年度
              </option>
            ))}
          </select>

          <select
            value={deptFilter}
            onChange={e => setDeptFilter(e.target.value)}
            className="px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg bg-white text-slate-700"
          >
            <option value="all">全部申报科室</option>
            {allDeptOptions.map(d => (
              <option key={d} value={d}>
                {d}
              </option>
            ))}
          </select>

          {viewMode === 'proposals' && (
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={keyword}
                onChange={e => setKeyword(e.target.value)}
                placeholder="搜索设备名称/单号/申报人..."
                className="pl-8 pr-3 py-1.5 text-xs border border-slate-300 rounded-lg w-52 focus:outline-none focus:border-blue-500"
              />
            </div>
          )}
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => void fetchData()}
            className="px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-white hover:bg-slate-50 border border-slate-300 rounded-lg inline-flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            刷新
          </button>
          <button
            type="button"
            onClick={handleExportCsv}
            className="px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-white hover:bg-slate-50 border border-slate-300 rounded-lg inline-flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            导出收集台账 CSV
          </button>
          {canApprove && summary.pendingReviewCount > 0 && (
            <button
              type="button"
              disabled={batchApproving}
              onClick={() => void handleBatchApprovePending()}
              className="px-3 py-1.5 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
            >
              <CheckCircle2 className="w-3.5 h-3.5" />
              {batchApproving ? '批复入池中...' : `一键批量批复待审 (${summary.pendingReviewCount})`}
            </button>
          )}
          <button
            type="button"
            onClick={() => setIsSubmitOpen(true)}
            className="px-3 py-1.5 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            科室填报年度预算
          </button>
        </div>
      </div>

      {errorMsg && (
        <div className="p-3 rounded-lg bg-rose-50 border border-rose-200 text-xs text-rose-700 flex items-center justify-between">
          <span>{errorMsg}</span>
          <button
            type="button"
            onClick={() => void fetchData()}
            className="px-2.5 py-1 bg-white border border-rose-200 rounded font-medium cursor-pointer"
          >
            重试
          </button>
        </div>
      )}

      {/* 视图 1：各科室年度预算汇总表 */}
      {viewMode === 'rollup' ? (
        <div className="bg-white rounded-xl border border-slate-200 overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-slate-600">
                <th className="py-2.5 px-3 font-semibold">年度</th>
                <th className="py-2.5 px-3 font-semibold">申报科室</th>
                <th className="py-2.5 px-3 font-semibold text-right">申报项数</th>
                <th className="py-2.5 px-3 font-semibold text-right">待审 / 已批 / 驳回</th>
                <th className="py-2.5 px-3 font-semibold text-right">科室申报总额</th>
                <th className="py-2.5 px-3 font-semibold text-right">核定批复金额</th>
                <th className="py-2.5 px-3 font-semibold">批复率</th>
                <th className="py-2.5 px-3 font-semibold text-right">操作</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading && rollup.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-10 text-center text-slate-400">
                    正在汇总全院各科室年度预算数据...
                  </td>
                </tr>
              ) : rollup.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-10 text-center text-slate-400">
                    暂无科室年度预算申报记录，点击右上角「科室填报年度预算」发起收集。
                  </td>
                </tr>
              ) : (
                rollup.map(r => (
                  <tr key={`${r.fiscalYear}-${r.department}`} className="hover:bg-slate-50/70">
                    <td className="py-2.5 px-3 font-mono font-semibold text-slate-800">{r.fiscalYear}</td>
                    <td className="py-2.5 px-3 font-semibold text-slate-900">{r.department}</td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums">{r.proposalCount}</td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                      <span className="text-amber-700">{r.pendingCount}</span>
                      {' / '}
                      <span className="text-emerald-700">{r.approvedCount}</span>
                      {' / '}
                      <span className="text-rose-600">{r.rejectedCount}</span>
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-900 font-semibold">
                      ¥{r.submittedAmount.toLocaleString('zh-CN')}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums text-emerald-700 font-semibold">
                      ¥{r.approvedAmount.toLocaleString('zh-CN')}
                    </td>
                    <td className="py-2.5 px-3 w-40">
                      <div className="flex items-center gap-2">
                        <div className="flex-1 h-1.5 bg-slate-100 rounded-full overflow-hidden">
                          <div
                            className="h-full bg-emerald-600 rounded-full"
                            style={{ width: `${Math.min(100, r.approvalRatePct)}%` }}
                          />
                        </div>
                        <span className="font-mono tabular-nums text-[11px] text-slate-600 w-10 text-right">
                          {r.approvalRatePct}%
                        </span>
                      </div>
                    </td>
                    <td className="py-2.5 px-3 text-right">
                      <button
                        type="button"
                        onClick={() => {
                          setDeptFilter(r.department);
                          setFiscalYearFilter(String(r.fiscalYear));
                          setViewMode('proposals');
                        }}
                        className="px-2.5 py-1 text-xs font-medium text-blue-700 hover:bg-blue-50 border border-blue-200 rounded whitespace-nowrap cursor-pointer"
                      >
                        查看明细与批复
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      ) : (
        /* 视图 2：申报明细表 */
        <div className="bg-white rounded-xl border border-slate-200 overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-slate-600">
                <th className="py-2.5 px-3 font-semibold">年度 / 科室</th>
                <th className="py-2.5 px-3 font-semibold">预算科目与设备项目</th>
                <th className="py-2.5 px-3 font-semibold text-right">数量 × 单价</th>
                <th className="py-2.5 px-3 font-semibold text-right">申报总额</th>
                <th className="py-2.5 px-3 font-semibold">优先级与理由</th>
                <th className="py-2.5 px-3 font-semibold">审核与入池状态</th>
                <th className="py-2.5 px-3 font-semibold text-right">操作</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredProposals.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-10 text-center text-slate-400">
                    当前筛选条件下无预算申报明细。
                  </td>
                </tr>
              ) : (
                filteredProposals.map(p => (
                  <tr key={p.id} className="hover:bg-slate-50/70 align-top">
                    <td className="py-2.5 px-3 whitespace-nowrap">
                      <div className="font-mono font-semibold text-slate-900">{p.fiscalYear} 年度</div>
                      <div className="text-slate-700 font-medium">{p.department}</div>
                      <div className="text-[11px] text-slate-400 font-mono">{p.id}</div>
                    </td>
                    <td className="py-2.5 px-3 max-w-xs">
                      <div className="font-semibold text-slate-900">{p.itemName}</div>
                      <div className="text-[11px] text-slate-500 mt-0.5">
                        {CATEGORY_LABELS[p.category]}
                        {p.specHint ? ` · ${p.specHint}` : ''}
                      </div>
                      <div className="text-[11px] text-slate-400 mt-0.5">
                        申报人：{p.applicantName}
                        {p.expectedAnnualVolume ? ` · 预计年服务 ${p.expectedAnnualVolume.toLocaleString()} 人次` : ''}
                      </div>
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums whitespace-nowrap text-slate-700">
                      {p.quantity} × ¥{p.unitPrice.toLocaleString('zh-CN')}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums whitespace-nowrap">
                      <div className="font-semibold text-slate-900">¥{p.totalAmount.toLocaleString('zh-CN')}</div>
                      {p.approvedAmount !== undefined && (
                        <div className="text-[11px] text-emerald-700">
                          核定 ¥{p.approvedAmount.toLocaleString('zh-CN')}
                        </div>
                      )}
                    </td>
                    <td className="py-2.5 px-3 max-w-xs">
                      <div className={PRIORITY_LABELS[p.priority].color}>{PRIORITY_LABELS[p.priority].label}</div>
                      <div className="text-[11px] text-slate-500 mt-0.5 line-clamp-2" title={p.justification}>
                        {p.justification}
                      </div>
                    </td>
                    <td className="py-2.5 px-3 whitespace-nowrap">
                      <div className={`font-semibold ${STATUS_META[p.status].color}`}>
                        {STATUS_META[p.status].label}
                      </div>
                      {p.linkedBudgetPoolName && (
                        <div className="text-[11px] text-slate-500 mt-0.5 max-w-[190px] truncate" title={p.linkedBudgetPoolName}>
                          入池：{p.linkedBudgetPoolName}
                        </div>
                      )}
                      {p.reviewComment && (
                        <div className="text-[11px] text-slate-400 mt-0.5 max-w-[190px] truncate" title={p.reviewComment}>
                          意见：{p.reviewComment}
                        </div>
                      )}
                    </td>
                    <td className="py-2.5 px-3 text-right whitespace-nowrap">
                      {canApprove && (p.status === 'submitted' || p.status === 'dept_approved' || p.status === 'draft') ? (
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => openReviewModal(p, 'finance_approved')}
                            className="px-2.5 py-1 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded inline-flex items-center gap-1 cursor-pointer"
                          >
                            <CheckCircle2 className="w-3 h-3" />
                            批复入池
                          </button>
                          <button
                            type="button"
                            onClick={() => openReviewModal(p, 'rejected')}
                            className="px-2 py-1 text-xs font-medium text-rose-700 bg-rose-50 hover:bg-rose-100 border border-rose-200 rounded inline-flex items-center gap-1 cursor-pointer"
                          >
                            <XCircle className="w-3 h-3" />
                            驳回
                          </button>
                        </div>
                      ) : p.status === 'finance_approved' && onLaunchProcurementApproval && p.category === 'equipment_purchase' ? (
                        <button
                          type="button"
                          onClick={() =>
                            onLaunchProcurementApproval({
                              department: p.department,
                              equipmentName: p.itemName,
                              estimatedBudget: p.approvedAmount ?? p.totalAmount,
                              quantity: p.quantity,
                              budgetPoolId: p.linkedBudgetPoolId,
                              budgetPoolName: p.linkedBudgetPoolName,
                              reason: `[${p.fiscalYear}年度批复预算 ${p.id}] ${p.justification}`
                            })
                          }
                          className="px-2.5 py-1 text-xs font-semibold text-blue-700 bg-blue-50 hover:bg-blue-100 border border-blue-200 rounded inline-flex items-center gap-1 whitespace-nowrap cursor-pointer"
                        >
                          <span>带预算发起采购论证</span>
                          <ArrowRight className="w-3 h-3" />
                        </button>
                      ) : (
                        <span className="text-[11px] text-slate-400">
                          {p.reviewedBy ? `${p.reviewedBy} · ${p.reviewedAt?.slice(0, 10) || ''}` : '等待审核'}
                        </span>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      )}

      {/* 弹窗 1：科室填报年度预算 */}
      {isSubmitOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-xl border border-slate-200 max-w-lg w-full p-6 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="text-base font-bold text-slate-900">科室填报年度设备预算需求</h3>
              <button
                type="button"
                onClick={() => setIsSubmitOpen(false)}
                className="text-slate-400 hover:text-slate-600 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleSubmitProposal} className="space-y-3 text-xs">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-medium text-slate-700 mb-1">申报年度</label>
                  <input
                    type="number"
                    required
                    min={2024}
                    max={2035}
                    value={formYear}
                    onChange={e => setFormYear(Number(e.target.value))}
                    className="w-full p-2 border border-slate-300 rounded-lg font-mono"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">申报科室</label>
                  <input
                    type="text"
                    list="dept-budget-list"
                    required
                    value={formDept}
                    onChange={e => setFormDept(e.target.value)}
                    className="w-full p-2 border border-slate-300 rounded-lg"
                    placeholder="选择或输入科室名称"
                  />
                  <datalist id="dept-budget-list">
                    {allDeptOptions.map(d => (
                      <option key={d} value={d} />
                    ))}
                  </datalist>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-medium text-slate-700 mb-1">预算科目</label>
                  <select
                    value={formCategory}
                    onChange={e => setFormCategory(e.target.value as DeptBudgetCategory)}
                    className="w-full p-2 border border-slate-300 rounded-lg bg-white"
                  >
                    <option value="equipment_purchase">设备购置与更新</option>
                    <option value="maintenance_repair">维保与大修经费</option>
                    <option value="metrology_calibration">计量与质控检测</option>
                  </select>
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">紧急优先级</label>
                  <select
                    value={formPriority}
                    onChange={e => setFormPriority(e.target.value as 'critical' | 'high' | 'normal')}
                    className="w-full p-2 border border-slate-300 rounded-lg bg-white"
                  >
                    <option value="critical">临床急需（核心抢救/停机替代）</option>
                    <option value="high">重点保障（学科建设/业务增量）</option>
                    <option value="normal">常规更新（老旧梯次替换）</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block font-medium text-slate-700 mb-1">拟申购设备 / 预算项目名称</label>
                <input
                  type="text"
                  required
                  value={formItemName}
                  onChange={e => setFormItemName(e.target.value)}
                  placeholder="如：无创呼吸机、床旁便携超声、CT 年度全保续签"
                  className="w-full p-2 border border-slate-300 rounded-lg"
                />
              </div>

              <div>
                <label className="block font-medium text-slate-700 mb-1">规格配置要求 / 建议参考机型（选填）</label>
                <input
                  type="text"
                  value={formSpecHint}
                  onChange={e => setFormSpecHint(e.target.value)}
                  placeholder="如：双探头彩色多普勒、含心脏/腹部探头"
                  className="w-full p-2 border border-slate-300 rounded-lg"
                />
              </div>

              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block font-medium text-slate-700 mb-1">数量 (台/项)</label>
                  <input
                    type="number"
                    required
                    min={1}
                    max={500}
                    value={formQty}
                    onChange={e => setFormQty(e.target.value)}
                    className="w-full p-2 border border-slate-300 rounded-lg font-mono"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">预估单价 (元)</label>
                  <input
                    type="number"
                    required
                    min={1}
                    step="0.01"
                    value={formUnitPrice}
                    onChange={e => setFormUnitPrice(e.target.value)}
                    className="w-full p-2 border border-slate-300 rounded-lg font-mono"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">预计年服务人次</label>
                  <input
                    type="number"
                    min={0}
                    value={formExpectedVol}
                    onChange={e => setFormExpectedVol(e.target.value)}
                    placeholder="选填"
                    className="w-full p-2 border border-slate-300 rounded-lg font-mono"
                  />
                </div>
              </div>

              <div className="p-2.5 rounded-lg bg-slate-50 border border-slate-200 flex items-center justify-between">
                <span className="text-slate-600">自动核算本项申报总额</span>
                <span className="font-mono font-bold text-slate-900 text-sm tabular-nums">
                  ¥{((Number(formQty) || 0) * (Number(formUnitPrice) || 0)).toLocaleString('zh-CN')}
                </span>
              </div>

              <div>
                <label className="block font-medium text-slate-700 mb-1">临床必要性与效益说明</label>
                <textarea
                  rows={3}
                  required
                  value={formJustification}
                  onChange={e => setFormJustification(e.target.value)}
                  placeholder="说明现有设备负荷、老旧报废情况及新增业务量预期..."
                  className="w-full p-2 border border-slate-300 rounded-lg"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setIsSubmitOpen(false)}
                  className="px-3.5 py-2 text-xs font-medium text-slate-600 bg-white border border-slate-300 rounded-lg cursor-pointer"
                >
                  取消
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="px-4 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg disabled:opacity-50 cursor-pointer"
                >
                  {submitting ? '正在提交...' : '提交科室年度预算'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* 弹窗 2：财务/装备科审核批复并入年度预算池 */}
      {reviewingItem && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-xl border border-slate-200 max-w-md w-full p-6 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="text-base font-bold text-slate-900">
                {reviewDecision === 'finance_approved' ? '批复科室预算并并入年度预算池' : '驳回科室预算申报'}
              </h3>
              <button
                type="button"
                onClick={() => setReviewingItem(null)}
                className="text-slate-400 hover:text-slate-600 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-3 rounded-lg bg-slate-50 border border-slate-200 text-xs space-y-1">
              <div className="font-semibold text-slate-900">
                {reviewingItem.fiscalYear} 年度 · {reviewingItem.department} · {reviewingItem.itemName}
              </div>
              <div className="text-slate-600 font-mono tabular-nums">
                原申报总额：¥{reviewingItem.totalAmount.toLocaleString('zh-CN')}（{reviewingItem.quantity} 台/项）
              </div>
            </div>
            <form onSubmit={handleConfirmReview} className="space-y-3 text-xs">
              {reviewDecision === 'finance_approved' && (
                <>
                  <div>
                    <label className="block font-medium text-slate-700 mb-1">财务最终核定金额 (元)</label>
                    <input
                      type="number"
                      required
                      min={1}
                      step="0.01"
                      value={reviewAmount}
                      onChange={e => setReviewAmount(e.target.value)}
                      className="w-full p-2 border border-slate-300 rounded-lg font-mono font-semibold"
                    />
                  </div>
                  <label className="flex items-start gap-2 p-2.5 rounded-lg bg-emerald-50/70 border border-emerald-200 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={mergeIntoPool}
                      onChange={e => setMergeIntoPool(e.target.checked)}
                      className="mt-0.5"
                    />
                    <span className="text-emerald-900">
                      批复通过后自动并入 / 生成「{reviewingItem.fiscalYear}年度 {reviewingItem.department}{' '}
                      {CATEGORY_LABELS[reviewingItem.category]}」正式年度预算池
                    </span>
                  </label>
                </>
              )}
              <div>
                <label className="block font-medium text-slate-700 mb-1">审核批复意见</label>
                <textarea
                  rows={3}
                  required={reviewDecision === 'rejected'}
                  value={reviewComment}
                  onChange={e => setReviewComment(e.target.value)}
                  placeholder={reviewDecision === 'rejected' ? '请说明退回原因与修改要求...' : '可选填核减或排期建议'}
                  className="w-full p-2 border border-slate-300 rounded-lg"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setReviewingItem(null)}
                  className="px-3.5 py-2 text-xs font-medium text-slate-600 bg-white border border-slate-300 rounded-lg cursor-pointer"
                >
                  取消
                </button>
                <button
                  type="submit"
                  disabled={reviewSaving}
                  className={`px-4 py-2 text-xs font-semibold text-white rounded-lg disabled:opacity-50 cursor-pointer ${
                    reviewDecision === 'finance_approved'
                      ? 'bg-emerald-700 hover:bg-emerald-800'
                      : 'bg-rose-600 hover:bg-rose-700'
                  }`}
                >
                  {reviewSaving ? '正在处理...' : reviewDecision === 'finance_approved' ? '确认批复并入池' : '确认驳回'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
