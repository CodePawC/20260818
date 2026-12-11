import React, { useState, useEffect, useMemo, useCallback } from 'react';
import {
  Plus,
  RefreshCw,
  Download,
  CheckCircle2,
  XCircle,
  ArrowRight,
  X,
  Search
} from 'lucide-react';
import type { AuthUser, MedicalEquipment } from '../../types';
import type {
  AssetChangeOrder,
  AssetChangeOrderStatus,
  AssetChangeType
} from '../../types/enterpriseExtensionTypes';
import { canApproveFinanceOrAuditByPolicy, canManageMasterDataByPolicy } from '../../utils/rbacPolicy';

interface AssetChangeOrdersPanelProps {
  equipmentList: MedicalEquipment[];
  currentUser?: AuthUser;
  onApprovedSync?: () => void;
  showToast?: (message: string, type?: 'success' | 'info' | 'warning') => void;
}

const CHANGE_TYPE_LABELS: Record<AssetChangeType, string> = {
  department_transfer: '跨科室永久调拨',
  value_upgrade: '升级改造增资/调值',
  seal_unseal: '闲置封存 / 重新启封',
  ownership_change: '资产产权归属变更'
};

const STATUS_META: Record<AssetChangeOrderStatus, { label: string; color: string }> = {
  pending_approval: { label: '待财务/装备科审批', color: 'text-amber-700' },
  approved: { label: '已批准并同步台账', color: 'text-emerald-700' },
  rejected: { label: '已驳回退改', color: 'text-rose-600' }
};

function escapeCsvCell(val: unknown): string {
  const s = String(val ?? '');
  const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
  return `"${safe.replace(/"/g, '""')}"`;
}

export const AssetChangeOrdersPanel: React.FC<AssetChangeOrdersPanelProps> = ({
  equipmentList,
  currentUser,
  onApprovedSync,
  showToast
}) => {
  const canApprove = useMemo(
    () => canApproveFinanceOrAuditByPolicy(currentUser) || canManageMasterDataByPolicy(currentUser),
    [currentUser]
  );

  const [orders, setOrders] = useState<AssetChangeOrder[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [typeFilter, setTypeFilter] = useState<string>('all');
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [keyword, setKeyword] = useState<string>('');

  // 新建变动单弹窗
  const [isCreateOpen, setIsCreateOpen] = useState<boolean>(false);
  const [saving, setSaving] = useState<boolean>(false);
  const [eqSearch, setEqSearch] = useState<string>('');
  const [formEqId, setFormEqId] = useState<string>('');
  const [formType, setFormType] = useState<AssetChangeType>('department_transfer');
  const [formTargetDept, setFormTargetDept] = useState<string>('');
  const [formTargetLoc, setFormTargetLoc] = useState<string>('');
  const [formValueDelta, setFormValueDelta] = useState<string>('50000');
  const [formSealAction, setFormSealAction] = useState<'seal' | 'unseal'>('seal');
  const [formTargetOwnership, setFormTargetOwnership] = useState<string>('医院自有');
  const [formReason, setFormReason] = useState<string>('');
  const [formAttachmentRef, setFormAttachmentRef] = useState<string>('');

  // 审核弹窗
  const [reviewOrder, setReviewOrder] = useState<AssetChangeOrder | null>(null);
  const [reviewDecision, setReviewDecision] = useState<'approved' | 'rejected'>('approved');
  const [reviewNote, setReviewNote] = useState<string>('');

  const fetchOrders = useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const res = await fetch('/api/enterprise/asset-change-orders');
      const json = await res.json();
      if (!res.ok || !json?.success) throw new Error(json?.error || '读取固定资产变动单失败');
      setOrders(json.data || []);
    } catch (err: any) {
      setErrorMsg(err?.message || '读取固定资产变动单失败');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void fetchOrders();
  }, [fetchOrders]);

  const activeEquipList = useMemo(
    () => equipmentList.filter(e => e.status !== '停用/报废'),
    [equipmentList]
  );

  const selectedEq = useMemo(
    () => activeEquipList.find(e => e.id === formEqId) || null,
    [activeEquipList, formEqId]
  );

  const pickerEquipList = useMemo(() => {
    const q = eqSearch.trim().toLowerCase();
    return activeEquipList
      .filter(e =>
        !q ? true : `${e.name} ${e.assetNo || ''} ${e.department || ''} ${e.sn || ''}`.toLowerCase().includes(q)
      )
      .slice(0, 40);
  }, [activeEquipList, eqSearch]);

  const departments = useMemo(
    () =>
      Array.from(
        new Set<string>(
          activeEquipList
            .map(e => e.department)
            .filter((d): d is string => typeof d === 'string' && d.trim().length > 0)
        )
      ).sort((a, b) => a.localeCompare(b, 'zh-CN')),
    [activeEquipList]
  );

  const filteredOrders = useMemo(() => {
    const q = keyword.trim().toLowerCase();
    return orders.filter(o => {
      if (typeFilter !== 'all' && o.changeType !== typeFilter) return false;
      if (statusFilter !== 'all' && o.status !== statusFilter) return false;
      if (q) {
        const hay = `${o.orderNo} ${o.equipmentName} ${o.assetNo} ${o.currentDepartment} ${o.targetDepartment || ''} ${o.reason}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [orders, typeFilter, statusFilter, keyword]);

  const kpis = useMemo(() => {
    const pending = orders.filter(o => o.status === 'pending_approval').length;
    const approved = orders.filter(o => o.status === 'approved').length;
    const sealed = orders.filter(
      o => o.status === 'approved' && o.changeType === 'seal_unseal' && o.sealAction === 'seal'
    ).length;
    return { total: orders.length, pending, approved, sealed };
  }, [orders]);

  const handleSubmitOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!formEqId || !formReason.trim()) {
      showToast?.('请选择目标设备并填写变动依据', 'warning');
      return;
    }
    setSaving(true);
    try {
      const res = await fetch('/api/enterprise/asset-change-orders', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          changeType: formType,
          equipmentId: formEqId,
          targetDepartment: formType === 'department_transfer' ? formTargetDept.trim() : undefined,
          targetLocation: formType === 'department_transfer' ? formTargetLoc.trim() : undefined,
          valueDelta: formType === 'value_upgrade' ? Number(formValueDelta) || 0 : undefined,
          sealAction: formType === 'seal_unseal' ? formSealAction : undefined,
          targetOwnership: formType === 'ownership_change' ? formTargetOwnership.trim() : undefined,
          reason: formReason.trim(),
          attachmentRef: formAttachmentRef.trim() || undefined
        })
      });
      const json = await res.json();
      if (!res.ok || !json?.success) throw new Error(json?.error || '提交变动申请单失败');
      setIsCreateOpen(false);
      setFormEqId('');
      setFormReason('');
      setFormAttachmentRef('');
      showToast?.(`已提交固定资产变动单 ${json.data?.orderNo || ''}`, 'success');
      await fetchOrders();
    } catch (err: any) {
      showToast?.(err?.message || '提交变动申请单失败', 'warning');
    } finally {
      setSaving(false);
    }
  };

  const handleConfirmReview = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reviewOrder) return;
    setSaving(true);
    try {
      const res = await fetch(`/api/enterprise/asset-change-orders/${encodeURIComponent(reviewOrder.id)}/review`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          decision: reviewDecision,
          reviewNote: reviewNote.trim()
        })
      });
      const json = await res.json();
      if (!res.ok || !json?.success) throw new Error(json?.error || '审批变动单失败');
      setReviewOrder(null);
      if (reviewDecision === 'approved') {
        window.dispatchEvent(new Event('medical_equipment_updated'));
        window.dispatchEvent(new Event('medtech:equipment-updated'));
        onApprovedSync?.();
        showToast?.('已批准变动单，设备台账、固定资产入库原值与折旧状态已联动更新', 'success');
      } else {
        showToast?.('已驳回该资产变动单', 'info');
      }
      await fetchOrders();
    } catch (err: any) {
      showToast?.(err?.message || '审批变动单失败', 'warning');
    } finally {
      setSaving(false);
    }
  };

  const handleExportCsv = () => {
    const headers = [
      '变动单号',
      '变动类型',
      '资产编号',
      '设备名称',
      '变动前信息',
      '变动后信息',
      '变动原因',
      '审批状态',
      '是否联动财务入库单',
      '申请人',
      '审批人',
      '审批时间'
    ];
    const rows = filteredOrders.map(o => {
      let beforeText = '';
      let afterText = '';
      if (o.changeType === 'department_transfer') {
        beforeText = `${o.currentDepartment}/${o.currentLocation}`;
        afterText = `${o.targetDepartment || '-'}/${o.targetLocation || '-'}`;
      } else if (o.changeType === 'value_upgrade') {
        beforeText = `原值 ¥${o.currentValue.toLocaleString()}`;
        afterText = `调后 ¥${(o.targetValue ?? o.currentValue).toLocaleString()} (变动 ${o.valueDelta ?? 0})`;
      } else if (o.changeType === 'seal_unseal') {
        beforeText = o.currentStatus;
        afterText = o.sealAction === 'seal' ? '闲置封存(暂停折旧)' : '重新启封(恢复折旧)';
      } else {
        beforeText = o.currentOwnership;
        afterText = o.targetOwnership || '医院自有';
      }
      return [
        o.orderNo,
        CHANGE_TYPE_LABELS[o.changeType],
        o.assetNo,
        o.equipmentName,
        beforeText,
        afterText,
        o.reason,
        STATUS_META[o.status].label,
        o.financeSynced ? '已同步财务入库单' : '未同步/无入库单',
        o.applicantName,
        o.approverName || '',
        o.approvedAt || ''
      ];
    });
    const csv = '\uFEFF' + [headers, ...rows].map(r => r.map(escapeCsvCell).join(',')).join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `固定资产正式变动单台账_${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-4">
      {/* 4 项扁平 KPI */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="bg-white rounded-xl border border-slate-200 p-4">
          <div className="text-[11px] font-medium text-slate-500">正式资产变动单总数</div>
          <div className="mt-1.5 text-xl font-bold font-mono tabular-nums text-slate-900">{kpis.total}</div>
          <div className="mt-1 text-[11px] text-slate-400">调拨 / 增资 / 封存启封 / 产权变更</div>
        </div>
        <div className="bg-white rounded-xl border border-slate-200 p-4">
          <div className="text-[11px] font-medium text-slate-500">待财务 / 装备科审批</div>
          <div className={`mt-1.5 text-xl font-bold font-mono tabular-nums ${kpis.pending > 0 ? 'text-amber-700' : 'text-emerald-700'}`}>
            {kpis.pending}
          </div>
          <div className="mt-1 text-[11px] text-slate-400">批准后自动写回台账与审计日志</div>
        </div>
        <div className="bg-white rounded-xl border border-slate-200 p-4">
          <div className="text-[11px] font-medium text-slate-500">已批复生效执行</div>
          <div className="mt-1.5 text-xl font-bold font-mono tabular-nums text-emerald-700">{kpis.approved}</div>
          <div className="mt-1 text-[11px] text-slate-400">自动联动更新固定资产入库原值与科室</div>
        </div>
        <div className="bg-white rounded-xl border border-slate-200 p-4">
          <div className="text-[11px] font-medium text-slate-500">闲置封存停提折旧</div>
          <div className="mt-1.5 text-xl font-bold font-mono tabular-nums text-slate-900">{kpis.sealed}</div>
          <div className="mt-1 text-[11px] text-slate-400">月度折旧核算自动按 0 元停提</div>
        </div>
      </div>

      {/* 筛选与工具栏 */}
      <div className="bg-white rounded-xl border border-slate-200 p-3 flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={keyword}
              onChange={e => setKeyword(e.target.value)}
              placeholder="搜索单号/设备名/资产号/科室..."
              className="pl-8 pr-3 py-1.5 text-xs border border-slate-300 rounded-lg w-56 focus:outline-none focus:border-blue-500"
            />
          </div>
          <select
            value={typeFilter}
            onChange={e => setTypeFilter(e.target.value)}
            className="px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg bg-white text-slate-700"
          >
            <option value="all">全部变动类型</option>
            <option value="department_transfer">跨科室永久调拨</option>
            <option value="value_upgrade">升级改造增资/调值</option>
            <option value="seal_unseal">闲置封存 / 重新启封</option>
            <option value="ownership_change">资产产权归属变更</option>
          </select>
          <select
            value={statusFilter}
            onChange={e => setStatusFilter(e.target.value)}
            className="px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg bg-white text-slate-700"
          >
            <option value="all">全部审批状态</option>
            <option value="pending_approval">待审批</option>
            <option value="approved">已批准生效</option>
            <option value="rejected">已驳回</option>
          </select>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => void fetchOrders()}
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
            导出变动台账
          </button>
          <button
            type="button"
            onClick={() => setIsCreateOpen(true)}
            className="px-3 py-1.5 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            发起资产变动单
          </button>
        </div>
      </div>

      {errorMsg && (
        <div className="p-3 rounded-lg bg-rose-50 border border-rose-200 text-xs text-rose-700">
          {errorMsg}
        </div>
      )}

      {/* 变动单表格 */}
      <div className="bg-white rounded-xl border border-slate-200 overflow-x-auto">
        <table className="w-full text-left border-collapse text-xs">
          <thead>
            <tr className="border-b border-slate-200 bg-slate-50 text-slate-600">
              <th className="py-2.5 px-3 font-semibold">变动单号 / 类型</th>
              <th className="py-2.5 px-3 font-semibold">目标医疗设备</th>
              <th className="py-2.5 px-3 font-semibold">变动前 → 变动后对比</th>
              <th className="py-2.5 px-3 font-semibold">变动依据与经办</th>
              <th className="py-2.5 px-3 font-semibold">审批与财务联动</th>
              <th className="py-2.5 px-3 font-semibold text-right">操作</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {loading && orders.length === 0 ? (
              <tr>
                <td colSpan={6} className="py-10 text-center text-slate-400">
                  正在加载固定资产变动单...
                </td>
              </tr>
            ) : filteredOrders.length === 0 ? (
              <tr>
                <td colSpan={6} className="py-10 text-center text-slate-400">
                  暂无固定资产正式变动单记录。
                </td>
              </tr>
            ) : (
              filteredOrders.map(o => (
                <tr key={o.id} className="hover:bg-slate-50/70 align-top">
                  <td className="py-3 px-3 whitespace-nowrap">
                    <div className="font-mono font-semibold text-slate-900">{o.orderNo}</div>
                    <div className="text-[11px] text-blue-700 font-medium mt-0.5">
                      {CHANGE_TYPE_LABELS[o.changeType]}
                    </div>
                  </td>
                  <td className="py-3 px-3">
                    <div className="font-semibold text-slate-900">{o.equipmentName}</div>
                    <div className="text-[11px] font-mono text-slate-500 mt-0.5">
                      资产号 {o.assetNo} · 原值 ¥{o.currentValue.toLocaleString('zh-CN')}
                    </div>
                  </td>
                  <td className="py-3 px-3">
                    {o.changeType === 'department_transfer' && (
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="text-slate-600">{o.currentDepartment} ({o.currentLocation})</span>
                        <ArrowRight className="w-3 h-3 text-slate-400 shrink-0" />
                        <span className="font-semibold text-slate-900">
                          {o.targetDepartment || o.currentDepartment} ({o.targetLocation || o.currentLocation})
                        </span>
                      </div>
                    )}
                    {o.changeType === 'value_upgrade' && (
                      <div className="flex items-center gap-1.5 flex-wrap font-mono tabular-nums">
                        <span className="text-slate-600">¥{o.currentValue.toLocaleString('zh-CN')}</span>
                        <ArrowRight className="w-3 h-3 text-slate-400 shrink-0" />
                        <span className="font-semibold text-blue-700">
                          ¥{(o.targetValue ?? o.currentValue).toLocaleString('zh-CN')}
                        </span>
                        <span className="text-[11px] text-slate-500">
                          ({(o.valueDelta ?? 0) >= 0 ? '+' : ''}¥{(o.valueDelta ?? 0).toLocaleString('zh-CN')})
                        </span>
                      </div>
                    )}
                    {o.changeType === 'seal_unseal' && (
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="text-slate-600">{o.currentStatus}</span>
                        <ArrowRight className="w-3 h-3 text-slate-400 shrink-0" />
                        <span className={`font-semibold ${o.sealAction === 'seal' ? 'text-amber-700' : 'text-emerald-700'}`}>
                          {o.sealAction === 'seal' ? '闲置封存（暂停计提月折旧）' : '重新启封投用（恢复计提折旧）'}
                        </span>
                      </div>
                    )}
                    {o.changeType === 'ownership_change' && (
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="text-slate-600">{o.currentOwnership}</span>
                        <ArrowRight className="w-3 h-3 text-slate-400 shrink-0" />
                        <span className="font-semibold text-slate-900">{o.targetOwnership || '医院自有'}</span>
                      </div>
                    )}
                  </td>
                  <td className="py-3 px-3 max-w-xs">
                    <div className="text-slate-700 line-clamp-2" title={o.reason}>{o.reason}</div>
                    <div className="text-[11px] text-slate-400 mt-0.5 font-mono">
                      申请：{o.applicantName} · {o.appliedAt}
                    </div>
                  </td>
                  <td className="py-3 px-3 whitespace-nowrap">
                    <div className={`font-semibold ${STATUS_META[o.status].color}`}>
                      {STATUS_META[o.status].label}
                    </div>
                    {o.status === 'approved' && (
                      <div className="text-[11px] text-slate-500 mt-0.5">
                        {o.financeSynced ? '已同步财务固定资产入库单' : '已更新设备总台账'}
                      </div>
                    )}
                    {o.approverName && (
                      <div className="text-[11px] text-slate-400 font-mono mt-0.5">
                        {o.approverName} · {o.approvedAt?.slice(0, 10)}
                      </div>
                    )}
                  </td>
                  <td className="py-3 px-3 text-right whitespace-nowrap">
                    {canApprove && o.status === 'pending_approval' ? (
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => {
                            setReviewOrder(o);
                            setReviewDecision('approved');
                            setReviewNote('核对无误，同意正式变更并联动台账与折旧核算');
                          }}
                          className="px-2.5 py-1 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded inline-flex items-center gap-1 cursor-pointer"
                        >
                          <CheckCircle2 className="w-3 h-3" />
                          批准生效
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setReviewOrder(o);
                            setReviewDecision('rejected');
                            setReviewNote('');
                          }}
                          className="px-2 py-1 text-xs font-medium text-rose-700 bg-rose-50 hover:bg-rose-100 border border-rose-200 rounded inline-flex items-center gap-1 cursor-pointer"
                        >
                          <XCircle className="w-3 h-3" />
                          驳回
                        </button>
                      </div>
                    ) : (
                      <span className="text-[11px] text-slate-400">{o.reviewNote || '—'}</span>
                    )}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {/* 新建资产变动单弹窗 */}
      {isCreateOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-xl border border-slate-200 max-w-lg w-full max-h-[90vh] flex flex-col">
            <div className="flex items-center justify-between px-6 py-4 border-b border-slate-100 shrink-0">
              <h3 className="text-base font-bold text-slate-900">发起固定资产正式变动申请单</h3>
              <button
                type="button"
                onClick={() => setIsCreateOpen(false)}
                className="text-slate-400 hover:text-slate-600 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleSubmitOrder} className="p-6 space-y-3 text-xs overflow-y-auto">
              <div>
                <label className="block font-medium text-slate-700 mb-1">变动类型</label>
                <select
                  value={formType}
                  onChange={e => setFormType(e.target.value as AssetChangeType)}
                  className="w-full p-2 border border-slate-300 rounded-lg bg-white font-medium"
                >
                  <option value="department_transfer">1. 院内跨科室永久调拨（更新科室/位置及财务入库单）</option>
                  <option value="value_upgrade">2. 升级改造增资/调值（调整原值与月度折旧基数）</option>
                  <option value="seal_unseal">3. 闲置封存 / 重新启封（暂停或恢复月度折旧计提）</option>
                  <option value="ownership_change">4. 资产产权变更（科研/捐赠/投放转医院自有）</option>
                </select>
              </div>

              <div>
                <label className="block font-medium text-slate-700 mb-1">检索并选择变动设备</label>
                <input
                  type="text"
                  value={eqSearch}
                  onChange={e => setEqSearch(e.target.value)}
                  placeholder="输入设备名、资产号或科室过滤..."
                  className="w-full p-2 border border-slate-300 rounded-lg mb-1.5"
                />
                <select
                  required
                  value={formEqId}
                  onChange={e => {
                    const id = e.target.value;
                    setFormEqId(id);
                    const eq = activeEquipList.find(x => x.id === id);
                    if (eq) {
                      setFormTargetDept(eq.department || '');
                      setFormTargetLoc(eq.location || '');
                    }
                  }}
                  className="w-full p-2 border border-slate-300 rounded-lg bg-white"
                >
                  <option value="">-- 请选择固定资产设备 --</option>
                  {pickerEquipList.map(eq => (
                    <option key={eq.id} value={eq.id}>
                      [{eq.assetNo || eq.id}] {eq.name} · {eq.department} · ¥{(eq.purchasePrice || 0).toLocaleString()}
                    </option>
                  ))}
                </select>
              </div>

              {selectedEq && (
                <div className="p-2.5 rounded-lg bg-slate-50 border border-slate-200 text-[11px] text-slate-600 font-mono">
                  当前状态：{selectedEq.department} / {selectedEq.location || '-'} · 原值 ¥
                  {(selectedEq.purchasePrice || 0).toLocaleString()} · 产权 {selectedEq.assetOwnership || '医院自有'}
                </div>
              )}

              {formType === 'department_transfer' && (
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block font-medium text-slate-700 mb-1">调入目标科室</label>
                    <input
                      type="text"
                      list="aco-dept-list"
                      required
                      value={formTargetDept}
                      onChange={e => setFormTargetDept(e.target.value)}
                      className="w-full p-2 border border-slate-300 rounded-lg"
                    />
                    <datalist id="aco-dept-list">
                      {departments.map(d => (
                        <option key={d} value={d} />
                      ))}
                    </datalist>
                  </div>
                  <div>
                    <label className="block font-medium text-slate-700 mb-1">调入存放机房/病区</label>
                    <input
                      type="text"
                      value={formTargetLoc}
                      onChange={e => setFormTargetLoc(e.target.value)}
                      placeholder="如：门诊二楼208室"
                      className="w-full p-2 border border-slate-300 rounded-lg"
                    />
                  </div>
                </div>
              )}

              {formType === 'value_upgrade' && (
                <div>
                  <label className="block font-medium text-slate-700 mb-1">
                    资产原值增减额 (元，增资填正数，调减填负数)
                  </label>
                  <input
                    type="number"
                    required
                    step="0.01"
                    value={formValueDelta}
                    onChange={e => setFormValueDelta(e.target.value)}
                    className="w-full p-2 border border-slate-300 rounded-lg font-mono font-semibold"
                  />
                  {selectedEq && (
                    <div className="text-[11px] text-blue-700 font-mono mt-1">
                      变动后新原值：¥
                      {Math.max(0, (Number(selectedEq.purchasePrice) || 0) + (Number(formValueDelta) || 0)).toLocaleString('zh-CN')}
                    </div>
                  )}
                </div>
              )}

              {formType === 'seal_unseal' && (
                <div>
                  <label className="block font-medium text-slate-700 mb-1">封存 / 启封动作</label>
                  <select
                    value={formSealAction}
                    onChange={e => setFormSealAction(e.target.value as 'seal' | 'unseal')}
                    className="w-full p-2 border border-slate-300 rounded-lg bg-white"
                  >
                    <option value="seal">申请闲置封存（批准后暂停计提月度折旧）</option>
                    <option value="unseal">申请重新启封投用（批准后恢复正常计提月度折旧）</option>
                  </select>
                </div>
              )}

              {formType === 'ownership_change' && (
                <div>
                  <label className="block font-medium text-slate-700 mb-1">变更后产权归属</label>
                  <select
                    value={formTargetOwnership}
                    onChange={e => setFormTargetOwnership(e.target.value)}
                    className="w-full p-2 border border-slate-300 rounded-lg bg-white"
                  >
                    <option value="医院自有">医院自有</option>
                    <option value="政府划拨">政府划拨</option>
                    <option value="社会捐赠">社会捐赠</option>
                    <option value="科研项目">科研项目</option>
                    <option value="厂商投放">厂商投放</option>
                  </select>
                </div>
              )}

              <div>
                <label className="block font-medium text-slate-700 mb-1">变动原因与院办/财务依据</label>
                <textarea
                  rows={3}
                  required
                  value={formReason}
                  onChange={e => setFormReason(e.target.value)}
                  placeholder="如：因新院区影像机房扩建调拨 / 加装心脏成像软件模块升级增资..."
                  className="w-full p-2 border border-slate-300 rounded-lg"
                />
              </div>

              <div>
                <label className="block font-medium text-slate-700 mb-1">审批纪要/合同凭证索引（选填）</label>
                <input
                  type="text"
                  value={formAttachmentRef}
                  onChange={e => setFormAttachmentRef(e.target.value)}
                  placeholder="如：院办会议纪要〔2026〕14号"
                  className="w-full p-2 border border-slate-300 rounded-lg"
                />
              </div>

              <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setIsCreateOpen(false)}
                  className="px-3.5 py-2 text-xs font-medium text-slate-600 bg-white border border-slate-300 rounded-lg cursor-pointer"
                >
                  取消
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-4 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg disabled:opacity-50 cursor-pointer"
                >
                  {saving ? '提交中...' : '提交资产变动申请'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* 审批确认弹窗 */}
      {reviewOrder && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-xl border border-slate-200 max-w-md w-full p-6 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="text-base font-bold text-slate-900">
                {reviewDecision === 'approved' ? '批准执行固定资产变动单' : '驳回固定资产变动单'}
              </h3>
              <button
                type="button"
                onClick={() => setReviewOrder(null)}
                className="text-slate-400 hover:text-slate-600 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-3 rounded-lg bg-slate-50 border border-slate-200 text-xs space-y-1">
              <div className="font-semibold text-slate-900">
                {reviewOrder.orderNo} · {CHANGE_TYPE_LABELS[reviewOrder.changeType]}
              </div>
              <div className="text-slate-600">
                设备：{reviewOrder.equipmentName} ({reviewOrder.assetNo})
              </div>
              <div className="text-slate-500">理由：{reviewOrder.reason}</div>
            </div>
            <form onSubmit={handleConfirmReview} className="space-y-3 text-xs">
              <div>
                <label className="block font-medium text-slate-700 mb-1">审批意见</label>
                <textarea
                  rows={3}
                  required={reviewDecision === 'rejected'}
                  value={reviewNote}
                  onChange={e => setReviewNote(e.target.value)}
                  className="w-full p-2 border border-slate-300 rounded-lg"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setReviewOrder(null)}
                  className="px-3.5 py-2 text-xs font-medium text-slate-600 bg-white border border-slate-300 rounded-lg cursor-pointer"
                >
                  取消
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className={`px-4 py-2 text-xs font-semibold text-white rounded-lg disabled:opacity-50 cursor-pointer ${
                    reviewDecision === 'approved'
                      ? 'bg-emerald-700 hover:bg-emerald-800'
                      : 'bg-rose-600 hover:bg-rose-700'
                  }`}
                >
                  {saving ? '处理中...' : reviewDecision === 'approved' ? '确认批准并同步台账' : '确认驳回'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
