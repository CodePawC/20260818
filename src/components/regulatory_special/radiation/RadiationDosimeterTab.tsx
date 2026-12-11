import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ClipboardList,
  Download,
  RefreshCw,
  RotateCcw,
  Search,
  Send,
  X
} from 'lucide-react';
import type {
  DosimeterCycleStatus,
  DosimeterExchangeRecord,
  RadiationWorkerDossier
} from '../../../types/radiationSafetyTypes';
import { getDueStatus } from '../../../utils/specialRegulatoryStore';

interface RadiationDosimeterTabProps {
  dosimeters: DosimeterExchangeRecord[];
  workers: RadiationWorkerDossier[];
  quarters: string[];
  activeQuarter: string;
  canManage: boolean;
  onRefresh: () => Promise<void>;
  showToast?: (message: string, type?: 'success' | 'warning' | 'error' | 'info') => void;
}

const CYCLE_STATUS_META: Record<DosimeterCycleStatus, { label: string; textClass: string }> = {
  pending_issue: { label: '待领取佩戴', textClass: 'text-amber-700' },
  wearing: { label: '正常佩戴中', textClass: 'text-blue-700' },
  pending_collect: { label: '到期/换发待回收', textClass: 'text-amber-700' },
  sent_to_lab: { label: '已送检待出报告', textClass: 'text-indigo-700' },
  reported: { label: '已出读数报告', textClass: 'text-emerald-700' },
  lost_reissued: { label: '遗失损坏已补发', textClass: 'text-slate-400' }
};

const neutralizeCsvCell = (value: unknown): string => {
  const s = String(value ?? '');
  const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
  return `"${safe.replace(/"/g, '""')}"`;
};

const nextQuarterLabel = (current: string): string => {
  const m = /^(\d{4})-Q([1-4])$/.exec(current);
  if (!m) {
    const now = new Date();
    return `${now.getFullYear()}-Q${Math.floor(now.getMonth() / 3) + 1}`;
  }
  const y = Number(m[1]);
  const q = Number(m[2]);
  return q === 4 ? `${y + 1}-Q1` : `${y}-Q${q + 1}`;
};

export const RadiationDosimeterTab: React.FC<RadiationDosimeterTabProps> = ({
  dosimeters,
  workers,
  quarters,
  activeQuarter,
  canManage,
  onRefresh,
  showToast
}) => {
  const [selectedQuarter, setSelectedQuarter] = useState<string>(activeQuarter);
  const [statusFilter, setStatusFilter] = useState<'all' | DosimeterCycleStatus>('all');
  const [keyword, setKeyword] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  // 发起新季度 90 天批量换发弹窗
  const [isBatchOpen, setIsBatchOpen] = useState(false);
  const [batchQuarter, setBatchQuarter] = useState(() => nextQuarterLabel(activeQuarter));
  const [batchStartDate, setBatchStartDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [batchLabAgency, setBatchLabAgency] = useState('山东省职业卫生与放射防护检测中心');
  const [batchMarkIssuedNow, setBatchMarkIssuedNow] = useState(false);

  // 读数回填弹窗
  const [reportTarget, setReportTarget] = useState<DosimeterExchangeRecord | null>(null);
  const [doseInput, setDoseInput] = useState('0.18');
  const [reportDateInput, setReportDateInput] = useState(() => new Date().toISOString().slice(0, 10));
  const [investigationInput, setInvestigationInput] = useState('');

  // 遗失/损坏补发弹窗
  const [reissueTarget, setReissueTarget] = useState<DosimeterExchangeRecord | null>(null);
  const [reissueBadgeNo, setReissueBadgeNo] = useState('');
  const [reissueReason, setReissueReason] = useState('临床作业期间剂量计卡扣破损，申请同季度补发');

  // 批量勾选流转与批量读数录入
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [isBatchReportOpen, setIsBatchReportOpen] = useState(false);
  const [batchReportDate, setBatchReportDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [batchReportRows, setBatchReportRows] = useState<
    Array<{ id: string; staffName: string; department: string; badgeNo: string; quarter: string; doseMsV: string; investigationNote: string }>
  >([]);

  const workerMap = useMemo(() => {
    const map = new Map<string, RadiationWorkerDossier>();
    workers.forEach(w => map.set(w.id, w));
    return map;
  }, [workers]);

  const effectiveQuarter = selectedQuarter || activeQuarter;

  const filteredRecords = useMemo(() => {
    const q = keyword.trim().toLowerCase();
    return dosimeters.filter(d => {
      if (effectiveQuarter !== 'all' && d.quarter !== effectiveQuarter) return false;
      if (statusFilter !== 'all' && d.status !== statusFilter) return false;
      if (q) {
        const hay = `${d.staffName} ${d.employeeNo} ${d.department} ${d.badgeNo} ${d.quarter}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [dosimeters, effectiveQuarter, statusFilter, keyword]);

  const quarterCounters = useMemo(() => {
    const list = effectiveQuarter === 'all' ? dosimeters : dosimeters.filter(d => d.quarter === effectiveQuarter);
    return {
      total: list.length,
      pendingIssue: list.filter(d => d.status === 'pending_issue').length,
      wearing: list.filter(d => d.status === 'wearing').length,
      pendingCollect: list.filter(d => d.status === 'pending_collect').length,
      sentToLab: list.filter(d => d.status === 'sent_to_lab').length,
      reported: list.filter(d => d.status === 'reported').length
    };
  }, [dosimeters, effectiveQuarter]);

  const selectableFilteredIds = useMemo(
    () => filteredRecords.filter(r => r.status !== 'reported' && r.status !== 'lost_reissued').map(r => r.id),
    [filteredRecords]
  );

  const reportEligibleRecords = useMemo(() => {
    const list = effectiveQuarter === 'all' ? dosimeters : dosimeters.filter(d => d.quarter === effectiveQuarter);
    return list.filter(d => d.status === 'sent_to_lab' || d.status === 'pending_collect');
  }, [dosimeters, effectiveQuarter]);

  const toggleSelectRow = (id: string) => {
    setSelectedIds(prev => (prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id]));
  };

  const toggleSelectAll = () => {
    if (selectableFilteredIds.length === 0) return;
    const allSelected = selectableFilteredIds.every(id => selectedIds.includes(id));
    setSelectedIds(allSelected ? [] : selectableFilteredIds);
  };

  const handleBatchStatusUpdate = async (ids: string[], nextStatus: DosimeterCycleStatus) => {
    if (ids.length === 0) return;
    setIsSubmitting(true);
    try {
      const res = await fetch('/api/radiation-safety/dosimeters/batch-status', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ids, status: nextStatus })
      });
      const json = await res.json();
      if (!res.ok || !json?.success) throw new Error(json?.error || '批量流转失败');
      setSelectedIds([]);
      showToast?.(
        `已批量将 ${json.data.updatedCount} 枚剂量计更新为「${CYCLE_STATUS_META[nextStatus].label}」`,
        'success'
      );
      await onRefresh();
    } catch (err: any) {
      showToast?.(err?.message || '批量更新失败', 'error');
    } finally {
      setIsSubmitting(false);
    }
  };

  const openBatchReportModal = () => {
    const targets = reportEligibleRecords;
    if (targets.length === 0) {
      showToast?.('当前批次暂无「待回收」或「已送检」的待回填剂量计', 'info');
      return;
    }
    setBatchReportDate(new Date().toISOString().slice(0, 10));
    setBatchReportRows(
      targets.map(r => ({
        id: r.id,
        staffName: r.staffName,
        department: r.department,
        badgeNo: r.badgeNo,
        quarter: r.quarter,
        doseMsV: typeof r.doseMsV === 'number' ? String(r.doseMsV) : '0.18',
        investigationNote: r.investigationNote || ''
      }))
    );
    setIsBatchReportOpen(true);
  };

  const handleSubmitBatchReport = async (e: React.FormEvent) => {
    e.preventDefault();
    const validItems = batchReportRows
      .filter(r => r.doseMsV.trim() !== '' && Number.isFinite(Number(r.doseMsV)))
      .map(r => ({
        id: r.id,
        doseMsV: Number(r.doseMsV),
        investigationNote: r.investigationNote.trim()
      }));
    if (validItems.length === 0) {
      showToast?.('请至少填写一条有效剂量数值', 'warning');
      return;
    }
    setIsSubmitting(true);
    try {
      const res = await fetch('/api/radiation-safety/dosimeters/batch-report', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ reportDate: batchReportDate, items: validItems })
      });
      const json = await res.json();
      if (!res.ok || !json?.success) throw new Error(json?.error || '批量回填失败');
      setIsBatchReportOpen(false);
      setSelectedIds([]);
      showToast?.(
        `已批量回填 ${json.data.updatedCount} 份检测读数，同步更新 ${json.data.workerCount} 人职业健康档案${
          json.data.alertCount > 0 ? `（其中 ${json.data.alertCount} 人达调查水平预警）` : ''
        }`,
        json.data.alertCount > 0 ? 'warning' : 'success'
      );
      await onRefresh();
    } catch (err: any) {
      showToast?.(err?.message || '批量回填失败', 'error');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleBatchQuarter = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSubmitting(true);
    try {
      const res = await fetch('/api/radiation-safety/dosimeters/batch-quarter', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          quarter: batchQuarter.trim(),
          cycleStartDate: batchStartDate,
          labAgency: batchLabAgency.trim(),
          markIssuedNow: batchMarkIssuedNow
        })
      });
      const json = await res.json();
      if (!res.ok || !json?.success) throw new Error(json?.error || '发起批量换发失败');
      setIsBatchOpen(false);
      setSelectedQuarter(json.data.quarter);
      showToast?.(
        `已发起 ${json.data.quarter} 批量换发：生成 ${json.data.createdCount} 枚新计，${json.data.markedPendingCollect} 枚上期旧计转入待回收`,
        'success'
      );
      await onRefresh();
    } catch (err: any) {
      showToast?.(err?.message || '发起批量换发失败', 'error');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleQuickStatus = async (rec: DosimeterExchangeRecord, nextStatus: DosimeterCycleStatus) => {
    try {
      const res = await fetch(`/api/radiation-safety/dosimeters/${encodeURIComponent(rec.id)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status: nextStatus })
      });
      const json = await res.json();
      if (!res.ok || !json?.success) throw new Error(json?.error || '状态流转失败');
      showToast?.(`「${rec.staffName}」剂量计 ${rec.badgeNo} 已更新为 ${CYCLE_STATUS_META[nextStatus].label}`, 'success');
      await onRefresh();
    } catch (err: any) {
      showToast?.(err?.message || '更新失败', 'error');
    }
  };

  const handleSubmitDoseReading = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reportTarget) return;
    setIsSubmitting(true);
    try {
      const res = await fetch(`/api/radiation-safety/dosimeters/${encodeURIComponent(reportTarget.id)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          status: 'reported',
          doseMsV: Number(doseInput),
          reportDate: reportDateInput,
          investigationNote: investigationInput.trim()
        })
      });
      const json = await res.json();
      if (!res.ok || !json?.success) throw new Error(json?.error || '回填剂量读数失败');
      setReportTarget(null);
      setInvestigationInput('');
      showToast?.(
        `已回填「${reportTarget.staffName}」${reportTarget.quarter} 个人剂量 ${Number(doseInput).toFixed(2)} mSv，并同步累加至职业健康档案`,
        'success'
      );
      await onRefresh();
    } catch (err: any) {
      showToast?.(err?.message || '回填失败', 'error');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleSubmitReissue = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reissueTarget) return;
    setIsSubmitting(true);
    try {
      const res = await fetch(`/api/radiation-safety/dosimeters/${encodeURIComponent(reissueTarget.id)}/reissue`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          newBadgeNo: reissueBadgeNo.trim() || undefined,
          reason: reissueReason.trim()
        })
      });
      const json = await res.json();
      if (!res.ok || !json?.success) throw new Error(json?.error || '补发剂量计失败');
      setReissueTarget(null);
      setReissueBadgeNo('');
      showToast?.(`已为「${reissueTarget.staffName}」补发新剂量计 ${json.data.badgeNo}`, 'success');
      await onRefresh();
    } catch (err: any) {
      showToast?.(err?.message || '补发失败', 'error');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleExportCsv = () => {
    const headers = [
      '监测季度', '90天周期起', '90天周期止', '姓名', '工号', '科室',
      '剂量计编号', '类型', '流转状态', '发放日期', '回收日期', '送检日期',
      '本季读数(mSv)', '年累计剂量(mSv)', '超调查水平预警', '调查说明'
    ];
    const rows = filteredRecords.map(d => {
      const w = workerMap.get(d.workerId);
      return [
        d.quarter,
        d.cycleStartDate,
        d.cycleEndDate,
        d.staffName,
        d.employeeNo,
        d.department,
        d.badgeNo,
        d.badgeType,
        CYCLE_STATUS_META[d.status].label,
        d.issuedDate || '',
        d.collectedDate || '',
        d.sentToLabDate || '',
        typeof d.doseMsV === 'number' ? d.doseMsV.toFixed(2) : '',
        w ? w.annualCumulativeDoseMsV.toFixed(2) : '',
        d.overInvestigation || (w && w.annualCumulativeDoseMsV >= 5) ? '超调查水平(>=5mSv)' : '正常',
        d.investigationNote || d.reissueReason || ''
      ];
    });
    const csv = '\uFEFF' + [headers, ...rows].map(r => r.map(neutralizeCsvCell).join(',')).join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `个人剂量计更换与监测台账_${effectiveQuarter}_${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    showToast?.('已导出个人剂量计季度换发与监测报告 CSV', 'success');
  };

  return (
    <div className="space-y-3.5">
      {/* 季度批次状态摘要条 + 工具栏 */}
      <div className="px-4 pt-3 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex flex-wrap items-center gap-2">
            <select
              value={effectiveQuarter}
              onChange={e => setSelectedQuarter(e.target.value)}
              className="px-3 py-1.5 text-xs font-semibold bg-white border border-slate-300 rounded-lg text-slate-900 font-mono cursor-pointer"
            >
              {quarters.map(q => (
                <option key={q} value={q}>监测批次 {q}（90天标准周期）</option>
              ))}
              <option value="all">全部历史季度</option>
            </select>
            <select
              value={statusFilter}
              onChange={e => setStatusFilter(e.target.value as 'all' | DosimeterCycleStatus)}
              className="px-2.5 py-1.5 text-xs bg-white border border-slate-200 rounded-lg text-slate-700 cursor-pointer"
            >
              <option value="all">全部流转状态</option>
              <option value="pending_issue">待领取佩戴 ({quarterCounters.pendingIssue})</option>
              <option value="wearing">正常佩戴中 ({quarterCounters.wearing})</option>
              <option value="pending_collect">待回收 ({quarterCounters.pendingCollect})</option>
              <option value="sent_to_lab">已送检待出报告 ({quarterCounters.sentToLab})</option>
              <option value="reported">已出读数报告 ({quarterCounters.reported})</option>
            </select>
            <div className="relative min-w-[190px]">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={keyword}
                onChange={e => setKeyword(e.target.value)}
                placeholder="搜索人员、科室、剂量计号..."
                className="w-full pl-8 pr-3 py-1.5 text-xs bg-white border border-slate-200 rounded-lg text-slate-800 focus:outline-none focus:border-blue-500"
              />
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0 flex-wrap">
            {canManage && reportEligibleRecords.length > 0 && (
              <button
                type="button"
                onClick={openBatchReportModal}
                className="px-3 py-1.5 text-xs font-semibold text-blue-700 bg-blue-50 hover:bg-blue-100 border border-blue-200 rounded-lg inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <ClipboardList className="w-3.5 h-3.5" />
                批量回填读数 ({reportEligibleRecords.length})
              </button>
            )}
            <button
              type="button"
              onClick={handleExportCsv}
              className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-white hover:bg-slate-50 border border-slate-200 rounded-lg inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              导出本季清单
            </button>
            {canManage && (
              <button
                type="button"
                onClick={() => {
                  setBatchQuarter(nextQuarterLabel(activeQuarter));
                  setIsBatchOpen(true);
                }}
                className="px-3.5 py-1.5 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                发起新季度批量换发
              </button>
            )}
          </div>
        </div>

        {/* 勾选批量流转操作条 */}
        {canManage && selectedIds.length > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 bg-slate-900 text-white rounded-lg text-xs">
            <span>
              已勾选 <strong className="font-mono tabular-nums">{selectedIds.length}</strong> 枚个人剂量计
            </span>
            <div className="flex items-center gap-2 flex-wrap">
              <button
                type="button"
                disabled={isSubmitting}
                onClick={() => void handleBatchStatusUpdate(selectedIds, 'wearing')}
                className="px-2.5 py-1 bg-blue-600 hover:bg-blue-500 text-white rounded font-medium whitespace-nowrap cursor-pointer disabled:opacity-50"
              >
                批量签领发放
              </button>
              <button
                type="button"
                disabled={isSubmitting}
                onClick={() => void handleBatchStatusUpdate(selectedIds, 'pending_collect')}
                className="px-2.5 py-1 bg-amber-600 hover:bg-amber-500 text-white rounded font-medium whitespace-nowrap cursor-pointer disabled:opacity-50"
              >
                批量转待回收
              </button>
              <button
                type="button"
                disabled={isSubmitting}
                onClick={() => void handleBatchStatusUpdate(selectedIds, 'sent_to_lab')}
                className="px-2.5 py-1 bg-indigo-600 hover:bg-indigo-500 text-white rounded font-medium whitespace-nowrap cursor-pointer disabled:opacity-50"
              >
                批量回收送检
              </button>
              <button
                type="button"
                onClick={() => setSelectedIds([])}
                className="px-2 py-1 text-slate-300 hover:text-white cursor-pointer"
              >
                取消选择
              </button>
            </div>
          </div>
        )}

        {/* 批次流转数字概览（无胶囊纯文本细线排布） */}
        <div className="flex flex-wrap items-center gap-x-5 gap-y-1 text-xs text-slate-600 pt-2 border-t border-slate-100">
          <span>
            批次总计 <strong className="font-mono tabular-nums text-slate-900">{quarterCounters.total}</strong> 枚
          </span>
          <span>·</span>
          <span>
            待领取 <strong className="font-mono tabular-nums text-amber-700">{quarterCounters.pendingIssue}</strong>
          </span>
          <span>·</span>
          <span>
            佩戴中 <strong className="font-mono tabular-nums text-blue-700">{quarterCounters.wearing}</strong>
          </span>
          <span>·</span>
          <span>
            待回收 <strong className="font-mono tabular-nums text-amber-700">{quarterCounters.pendingCollect}</strong>
          </span>
          <span>·</span>
          <span>
            已送检 <strong className="font-mono tabular-nums text-indigo-700">{quarterCounters.sentToLab}</strong>
          </span>
          <span>·</span>
          <span>
            已出读数 <strong className="font-mono tabular-nums text-emerald-700">{quarterCounters.reported}</strong>
          </span>
          <span className="ml-auto text-[11px] text-slate-400">
            法规红线：佩戴周期 ≤ 90 天 · 院内调查水平 5 mSv/年 · 国家限值 20 mSv/年
          </span>
        </div>
      </div>

      {/* 个人剂量计更换主表 */}
      <div className="overflow-x-auto border-t border-slate-200">
        <table className="w-full text-xs text-left border-collapse min-w-[1140px]">
          <thead className="bg-slate-50 text-slate-600 font-semibold border-b border-slate-200">
            <tr>
              {canManage && (
                <th className="py-2.5 pl-4 pr-1 w-8">
                  <input
                    type="checkbox"
                    aria-label="全选待办剂量计"
                    checked={
                      selectableFilteredIds.length > 0 &&
                      selectableFilteredIds.every(id => selectedIds.includes(id))
                    }
                    onChange={toggleSelectAll}
                    className="rounded border-slate-300 text-blue-600 cursor-pointer"
                  />
                </th>
              )}
              <th className="py-2.5 px-4 whitespace-nowrap">人员 / 科室</th>
              <th className="py-2.5 px-3 whitespace-nowrap">剂量计编号 / 佩戴方式</th>
              <th className="py-2.5 px-3 whitespace-nowrap">90天监测周期与到期</th>
              <th className="py-2.5 px-3 whitespace-nowrap">流转状态</th>
              <th className="py-2.5 px-3 text-right whitespace-nowrap">本季读数 Hp(10)</th>
              <th className="py-2.5 px-3 text-right whitespace-nowrap">年累计与预警</th>
              <th className="py-2.5 px-4 text-right whitespace-nowrap">流转与读数操作</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-200">
            {filteredRecords.length === 0 ? (
              <tr>
                <td colSpan={canManage ? 8 : 7} className="py-12 text-center text-slate-400">
                  当前监测周期暂无个人剂量计记录
                </td>
              </tr>
            ) : (
              filteredRecords.map(rec => {
                const st = CYCLE_STATUS_META[rec.status];
                const due = getDueStatus(rec.cycleEndDate, 15);
                const worker = workerMap.get(rec.workerId);
                const annual = worker?.annualCumulativeDoseMsV ?? 0;
                const overInvestigate = rec.overInvestigation || annual >= 5;
                const isOverdueActive =
                  rec.status !== 'reported' && rec.status !== 'lost_reissued' && due.level === 'overdue';
                const canSelect = rec.status !== 'reported' && rec.status !== 'lost_reissued';
                const dosePct = Math.min(100, Math.round((annual / 20) * 100));

                return (
                  <tr key={rec.id} className="hover:bg-slate-50/70 transition-colors">
                    {canManage && (
                      <td className="py-3 pl-4 pr-1 w-8">
                        {canSelect ? (
                          <input
                            type="checkbox"
                            aria-label={`选择 ${rec.staffName} 的剂量计`}
                            checked={selectedIds.includes(rec.id)}
                            onChange={() => toggleSelectRow(rec.id)}
                            className="rounded border-slate-300 text-blue-600 cursor-pointer"
                          />
                        ) : null}
                      </td>
                    )}
                    <td className="py-3 px-4 whitespace-nowrap">
                      <div className="font-semibold text-slate-900">{rec.staffName}</div>
                      <div className="text-[11px] text-slate-500 mt-0.5">
                        {rec.department} · {rec.employeeNo}
                      </div>
                    </td>
                    <td className="py-3 px-3 whitespace-nowrap">
                      <div className="font-mono tabular-nums font-semibold text-slate-900">{rec.badgeNo}</div>
                      <div className="text-[11px] text-slate-500 mt-0.5">
                        {rec.quarter} · {rec.badgeType}
                      </div>
                    </td>
                    <td className="py-3 px-3 whitespace-nowrap">
                      <div className="font-mono tabular-nums text-slate-800">
                        {rec.cycleStartDate} ~ {rec.cycleEndDate}
                      </div>
                      <div
                        className={`text-[11px] mt-0.5 inline-flex items-center gap-1 ${
                          isOverdueActive
                            ? 'text-rose-600 font-semibold'
                            : rec.status === 'reported'
                            ? 'text-emerald-700'
                            : due.level === 'due_soon'
                            ? 'text-amber-700 font-medium'
                            : 'text-slate-500'
                        }`}
                      >
                        {isOverdueActive && <AlertTriangle className="w-3 h-3" />}
                        <span>
                          {rec.status === 'reported'
                            ? `报告出具 ${rec.reportDate || ''}`
                            : isOverdueActive
                            ? `超90天未换：${due.label}`
                            : due.label}
                        </span>
                      </div>
                    </td>
                    <td className="py-3 px-3 whitespace-nowrap">
                      <div className={`font-semibold ${st.textClass}`}>{st.label}</div>
                      <div className="text-[11px] text-slate-400 font-mono tabular-nums mt-0.5">
                        {rec.sentToLabDate
                          ? `送检 ${rec.sentToLabDate}`
                          : rec.issuedDate
                          ? `发放 ${rec.issuedDate}`
                          : '尚未签领'}
                      </div>
                    </td>
                    <td className="py-3 px-3 text-right font-mono tabular-nums whitespace-nowrap">
                      {typeof rec.doseMsV === 'number' ? (
                        <span className={`font-semibold ${rec.doseMsV >= 1.25 ? 'text-amber-700' : 'text-slate-900'}`}>
                          {rec.doseMsV.toFixed(2)} mSv
                        </span>
                      ) : (
                        <span className="text-slate-400">待回填</span>
                      )}
                    </td>
                    <td className="py-3 px-3 text-right font-mono tabular-nums whitespace-nowrap">
                      <div className={`font-semibold ${annual >= 20 ? 'text-rose-600' : overInvestigate ? 'text-amber-700' : 'text-slate-800'}`}>
                        {annual.toFixed(2)} / 20 mSv
                      </div>
                      <div className="w-28 ml-auto h-1.5 bg-slate-100 rounded-full overflow-hidden relative my-1">
                        <div
                          className={`h-full rounded-full ${
                            annual >= 20 ? 'bg-rose-600' : overInvestigate ? 'bg-amber-500' : 'bg-emerald-600'
                          }`}
                          style={{ width: `${dosePct}%` }}
                        />
                        <div
                          className="absolute top-0 bottom-0 left-1/4 w-px bg-amber-600/70"
                          title="5 mSv 院内调查水平"
                        />
                      </div>
                      <div className={`text-[11px] ${overInvestigate ? 'text-amber-700 font-semibold' : 'text-emerald-700'}`}>
                        {annual >= 20 ? '超国家年限值' : overInvestigate ? '超5mSv调查水平' : '剂量正常'}
                      </div>
                    </td>
                    <td className="py-3 px-4 text-right whitespace-nowrap">
                      {canManage ? (
                        <div className="inline-flex items-center gap-2">
                          {rec.status === 'pending_issue' && (
                            <button
                              type="button"
                              onClick={() => void handleQuickStatus(rec, 'wearing')}
                              className="px-2.5 py-1 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-md cursor-pointer"
                            >
                              确认签领发放
                            </button>
                          )}
                          {rec.status === 'wearing' && (
                            <>
                              <button
                                type="button"
                                onClick={() => void handleQuickStatus(rec, 'pending_collect')}
                                className="text-xs font-medium text-amber-700 hover:underline cursor-pointer"
                              >
                                标记待回收
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setReissueTarget(rec);
                                  setReissueBadgeNo(`${rec.badgeNo}-R1`);
                                }}
                                className="text-xs font-medium text-slate-500 hover:text-slate-900 inline-flex items-center gap-0.5 cursor-pointer"
                              >
                                <RotateCcw className="w-3 h-3" />
                                遗失补发
                              </button>
                            </>
                          )}
                          {rec.status === 'pending_collect' && (
                            <button
                              type="button"
                              onClick={() => void handleQuickStatus(rec, 'sent_to_lab')}
                              className="px-2.5 py-1 text-xs font-semibold text-indigo-700 bg-indigo-50 hover:bg-indigo-100 border border-indigo-200 rounded-md inline-flex items-center gap-1 cursor-pointer"
                            >
                              <Send className="w-3 h-3" />
                              回收并送检
                            </button>
                          )}
                          {(rec.status === 'sent_to_lab' || rec.status === 'pending_collect') && (
                            <button
                              type="button"
                              onClick={() => {
                                setReportTarget(rec);
                                setDoseInput('0.18');
                                setReportDateInput(new Date().toISOString().slice(0, 10));
                                setInvestigationInput(rec.investigationNote || '');
                              }}
                              className="px-2.5 py-1 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-md cursor-pointer"
                            >
                              回填读数
                            </button>
                          )}
                          {rec.status === 'reported' && (
                            <span className="text-[11px] text-emerald-700 inline-flex items-center gap-1">
                              <CheckCircle2 className="w-3.5 h-3.5" />
                              已同步档案
                            </span>
                          )}
                          {rec.status === 'lost_reissued' && (
                            <span className="text-[11px] text-slate-400">已作废补发</span>
                          )}
                        </div>
                      ) : (
                        <span className="text-[11px] text-slate-400">仅防护办操作</span>
                      )}
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      {/* 弹窗：发起新季度 90 天批量换发 */}
      {isBatchOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/45 backdrop-blur-[1px] flex items-center justify-center p-4">
          <div className="bg-white rounded-xl border border-slate-200 max-w-md w-full p-5 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <h3 className="text-sm font-bold text-slate-900">发起新一期 90 天季度个人剂量计批量换发</h3>
              <button type="button" onClick={() => setIsBatchOpen(false)} className="text-slate-400 hover:text-slate-700 cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleBatchQuarter} className="space-y-3 text-xs">
              <div className="p-3 bg-slate-50 border border-slate-200 rounded-lg text-slate-600 leading-relaxed">
                系统将为全院所有「在岗监测」放射工作人员一键生成新一期剂量计编号（默认 90 天监测周期），同时将上一期仍在佩戴中的旧剂量计自动置为「待回收送检」。
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-medium text-slate-700 mb-1">新监测季度 *</label>
                  <input
                    required
                    value={batchQuarter}
                    onChange={e => setBatchQuarter(e.target.value)}
                    placeholder="如 2027-Q1"
                    className="w-full p-2 border border-slate-300 rounded-lg font-mono"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">周期开始日期 *</label>
                  <input
                    type="date"
                    required
                    value={batchStartDate}
                    onChange={e => setBatchStartDate(e.target.value)}
                    className="w-full p-2 border border-slate-300 rounded-lg font-mono"
                  />
                </div>
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">第三方个人剂量检测机构</label>
                <input
                  required
                  value={batchLabAgency}
                  onChange={e => setBatchLabAgency(e.target.value)}
                  className="w-full p-2 border border-slate-300 rounded-lg"
                />
              </div>
              <label className="inline-flex items-center gap-2 text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={batchMarkIssuedNow}
                  onChange={e => setBatchMarkIssuedNow(e.target.checked)}
                  className="rounded border-slate-300 text-blue-600"
                />
                <span>生成同时标记为「已发放佩戴中」（不勾选则进入待领取清单）</span>
              </label>
              <div className="flex justify-end gap-2 pt-3 border-t border-slate-200">
                <button type="button" onClick={() => setIsBatchOpen(false)} className="px-3.5 py-1.5 border border-slate-200 rounded-lg text-slate-600 cursor-pointer">取消</button>
                <button type="submit" disabled={isSubmitting} className="px-4 py-1.5 bg-slate-900 hover:bg-slate-800 text-white rounded-lg font-semibold cursor-pointer disabled:opacity-50">
                  {isSubmitting ? '批量生成中...' : '确认发起批量换发'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* 弹窗：回填第三方个人剂量检测读数 */}
      {reportTarget && (
        <div className="fixed inset-0 z-50 bg-slate-900/45 backdrop-blur-[1px] flex items-center justify-center p-4">
          <div className="bg-white rounded-xl border border-slate-200 max-w-md w-full p-5 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <h3 className="text-sm font-bold text-slate-900">
                回填个人剂量读数 · {reportTarget.staffName} ({reportTarget.quarter})
              </h3>
              <button type="button" onClick={() => setReportTarget(null)} className="text-slate-400 hover:text-slate-700 cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleSubmitDoseReading} className="space-y-3 text-xs">
              <div className="text-slate-600 font-mono">
                剂量计编号：{reportTarget.badgeNo} · 机构：{reportTarget.labAgency || '省放射防护检测中心'}
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-medium text-slate-700 mb-1">深部个人剂量当量 Hp(10) (mSv) *</label>
                  <input
                    type="number"
                    step="0.01"
                    min={0}
                    max={500}
                    required
                    value={doseInput}
                    onChange={e => setDoseInput(e.target.value)}
                    className="w-full p-2 border border-slate-300 rounded-lg font-mono"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">报告出具日期</label>
                  <input
                    type="date"
                    required
                    value={reportDateInput}
                    onChange={e => setReportDateInput(e.target.value)}
                    className="w-full p-2 border border-slate-300 rounded-lg font-mono"
                  />
                </div>
              </div>
              {Number(doseInput) >= 1.25 && (
                <div className="p-2.5 bg-amber-50 border border-amber-200 rounded-lg text-amber-800">
                  单季读数已达 ≥ 1.25 mSv（年化超 5 mSv 院内调查水平），请填写现场核查与防护改进说明。
                </div>
              )}
              <div>
                <label className="block font-medium text-slate-700 mb-1">异常剂量核查与备注（选填）</label>
                <textarea
                  rows={2}
                  value={investigationInput}
                  onChange={e => setInvestigationInput(e.target.value)}
                  placeholder="例如：核查铅衣佩戴位置、手术台次分布或复检安排..."
                  className="w-full p-2 border border-slate-300 rounded-lg"
                />
              </div>
              <div className="flex justify-end gap-2 pt-3 border-t border-slate-200">
                <button type="button" onClick={() => setReportTarget(null)} className="px-3.5 py-1.5 border border-slate-200 rounded-lg text-slate-600 cursor-pointer">取消</button>
                <button type="submit" disabled={isSubmitting} className="px-4 py-1.5 bg-slate-900 hover:bg-slate-800 text-white rounded-lg font-semibold cursor-pointer disabled:opacity-50">
                  {isSubmitting ? '保存中...' : '确认回填并同步档案'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* 弹窗：遗失/损坏补发剂量计 */}
      {reissueTarget && (
        <div className="fixed inset-0 z-50 bg-slate-900/45 backdrop-blur-[1px] flex items-center justify-center p-4">
          <div className="bg-white rounded-xl border border-slate-200 max-w-md w-full p-5 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <h3 className="text-sm font-bold text-slate-900">
                遗失 / 损坏补发个人剂量计 · {reissueTarget.staffName}
              </h3>
              <button type="button" onClick={() => setReissueTarget(null)} className="text-slate-400 hover:text-slate-700 cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleSubmitReissue} className="space-y-3 text-xs">
              <div className="text-slate-500">原剂量计编号：<span className="font-mono text-slate-800">{reissueTarget.badgeNo}</span>（补发后自动作废留痕）</div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">新补发剂量计编号 *</label>
                <input required value={reissueBadgeNo} onChange={e => setReissueBadgeNo(e.target.value)} className="w-full p-2 border border-slate-300 rounded-lg font-mono" />
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">补发原因说明 *</label>
                <textarea required rows={2} value={reissueReason} onChange={e => setReissueReason(e.target.value)} className="w-full p-2 border border-slate-300 rounded-lg" />
              </div>
              <div className="flex justify-end gap-2 pt-3 border-t border-slate-200">
                <button type="button" onClick={() => setReissueTarget(null)} className="px-3.5 py-1.5 border border-slate-200 rounded-lg text-slate-600 cursor-pointer">取消</button>
                <button type="submit" disabled={isSubmitting} className="px-4 py-1.5 bg-slate-900 hover:bg-slate-800 text-white rounded-lg font-semibold cursor-pointer disabled:opacity-50">
                  {isSubmitting ? '处理中...' : '确认补发新计'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
      {/* 弹窗：批量录入第三方个人剂量检测报告读数 */}
      {isBatchReportOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/45 backdrop-blur-[1px] flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white rounded-xl border border-slate-200 max-w-3xl w-full p-5 space-y-4 my-6">
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <div>
                <h3 className="text-sm font-bold text-slate-900">
                  批量回填个人剂量检测报告读数（{batchReportRows.length} 枚待回填）
                </h3>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  一次录入整批第三方检测报告 Hp(10) 读数，保存后自动累加至各位人员职业健康档案并判定 5 mSv 调查水平
                </p>
              </div>
              <button type="button" onClick={() => setIsBatchReportOpen(false)} className="text-slate-400 hover:text-slate-700 cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleSubmitBatchReport} className="space-y-3 text-xs">
              <div className="flex items-center gap-3">
                <label className="font-medium text-slate-700 whitespace-nowrap">统一报告出具日期</label>
                <input
                  type="date"
                  required
                  value={batchReportDate}
                  onChange={e => setBatchReportDate(e.target.value)}
                  className="p-1.5 border border-slate-300 rounded-lg font-mono"
                />
              </div>
              <div className="max-h-72 overflow-y-auto border border-slate-200 rounded-lg">
                <table className="w-full text-xs text-left border-collapse">
                  <thead className="bg-slate-50 text-slate-600 font-semibold sticky top-0 border-b border-slate-200">
                    <tr>
                      <th className="py-2 px-3">人员 / 科室</th>
                      <th className="py-2 px-3">剂量计编号</th>
                      <th className="py-2 px-3 w-32">Hp(10) mSv *</th>
                      <th className="py-2 px-3">异常核查说明（≥1.25 建议填写）</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {batchReportRows.map((row, idx) => {
                      const valNum = Number(row.doseMsV);
                      const isHigh = Number.isFinite(valNum) && valNum >= 1.25;
                      return (
                        <tr key={row.id} className={isHigh ? 'bg-amber-50/50' : ''}>
                          <td className="py-2 px-3">
                            <div className="font-semibold text-slate-900">{row.staffName}</div>
                            <div className="text-[11px] text-slate-500">{row.department}</div>
                          </td>
                          <td className="py-2 px-3 font-mono tabular-nums text-slate-700">
                            {row.badgeNo} · {row.quarter}
                          </td>
                          <td className="py-2 px-3">
                            <input
                              type="number"
                              step="0.01"
                              min={0}
                              max={500}
                              required
                              value={row.doseMsV}
                              onChange={e =>
                                setBatchReportRows(prev =>
                                  prev.map((r, i) => (i === idx ? { ...r, doseMsV: e.target.value } : r))
                                )
                              }
                              className={`w-24 p-1.5 border rounded font-mono tabular-nums ${
                                isHigh ? 'border-amber-400 bg-white text-amber-800 font-semibold' : 'border-slate-300'
                              }`}
                            />
                          </td>
                          <td className="py-2 px-3">
                            <input
                              value={row.investigationNote}
                              onChange={e =>
                                setBatchReportRows(prev =>
                                  prev.map((r, i) => (i === idx ? { ...r, investigationNote: e.target.value } : r))
                                )
                              }
                              placeholder={isHigh ? '建议说明高剂量核查情况...' : '选填'}
                              className="w-full p-1.5 border border-slate-200 rounded bg-white"
                            />
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              <div className="flex justify-end gap-2 pt-3 border-t border-slate-200">
                <button type="button" onClick={() => setIsBatchReportOpen(false)} className="px-3.5 py-1.5 border border-slate-200 rounded-lg text-slate-600 cursor-pointer">
                  取消
                </button>
                <button type="submit" disabled={isSubmitting} className="px-4 py-1.5 bg-slate-900 hover:bg-slate-800 text-white rounded-lg font-semibold cursor-pointer disabled:opacity-50">
                  {isSubmitting ? '批量同步中...' : `确认回填 ${batchReportRows.length} 份读数并同步档案`}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
