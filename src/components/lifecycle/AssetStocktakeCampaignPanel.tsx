import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  ClipboardCheck,
  Download,
  MapPin,
  Plus,
  QrCode,
  RefreshCw,
  Search,
  AlertTriangle,
  CheckSquare,
  FileSpreadsheet,
  ArrowRightLeft,
  Camera,
  X
} from 'lucide-react';
import type { AuthUser, DepartmentMaster, MedicalEquipment } from '../../types';
import { RoomVisionStocktakePanel } from '../visual_recognition/RoomVisionStocktakePanel';
import type {
  StocktakeCampaign,
  StocktakeCampaignSummary,
  StocktakeItemRecord,
  StocktakeItemStatus
} from '../../types/stocktakeTypes';
import {
  COMPONENT_ROLE_LABELS,
  NON_FIXED_REASON_LABELS,
  type EquipmentFinanceIndexEntry
} from '../../types/financeFixedAssetTypes';
import {
  canApproveFinanceOrAuditByPolicy,
  canManageMasterDataByPolicy,
  resolveRoleArchetype
} from '../../utils/rbacPolicy';

type EnrichedCampaign = StocktakeCampaign & { summary: StocktakeCampaignSummary };

interface AssetStocktakeCampaignPanelProps {
  currentUser: AuthUser;
  departments: DepartmentMaster[];
  equipmentList?: MedicalEquipment[];
}

const csvCell = (val: unknown): string => {
  const raw = String(val ?? '').replace(/\r?\n/g, ' ');
  const safe = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  return `"${safe.replace(/"/g, '""')}"`;
};

const STATUS_META: Record<StocktakeItemStatus, { label: string; cls: string }> = {
  unverified: { label: '待核验', cls: 'text-slate-600 bg-slate-100 border-slate-200' },
  matched: { label: '在位相符', cls: 'text-emerald-700 bg-emerald-50 border-emerald-200' },
  relocated: { label: '移位差异', cls: 'text-amber-700 bg-amber-50 border-amber-200' },
  missing: { label: '盘亏待查', cls: 'text-rose-700 bg-rose-50 border-rose-200' }
};

export const AssetStocktakeCampaignPanel: React.FC<AssetStocktakeCampaignPanelProps> = ({
  currentUser,
  departments,
  equipmentList: propEquipmentList
}) => {
  const [fallbackEquipment, setFallbackEquipment] = useState<MedicalEquipment[]>([]);
  const [showRoomVisionModal, setShowRoomVisionModal] = useState(false);
  const [campaigns, setCampaigns] = useState<EnrichedCampaign[]>([]);
  const [selectedId, setSelectedId] = useState<string>('');
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const [statusFilter, setStatusFilter] = useState<'all' | StocktakeItemStatus | 'discrepancy'>('all');
  const [financeFilter, setFinanceFilter] = useState<'all' | 'matched' | 'unmatched' | 'exempt'>('all');
  const [financeIndex, setFinanceIndex] = useState<Record<string, EquipmentFinanceIndexEntry>>({});
  const [searchKeyword, setSearchKeyword] = useState('');
  const [quickScanInput, setQuickScanInput] = useState('');
  const [busyKey, setBusyKey] = useState<string | null>(null);

  // Create campaign modal
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [newTitle, setNewTitle] = useState('');
  const [newYear, setNewYear] = useState(String(new Date().getFullYear()));
  const [newScope, setNewScope] = useState<'hospital' | 'department'>('hospital');
  const [newDept, setNewDept] = useState('');
  const [newDeadline, setNewDeadline] = useState(`${new Date().getFullYear()}-12-20`);

  // Relocate modal
  const [relocateTarget, setRelocateTarget] = useState<StocktakeItemRecord | null>(null);
  const [relocateDept, setRelocateDept] = useState('');
  const [relocateLoc, setRelocateLoc] = useState('');
  const [relocateNote, setRelocateNote] = useState('');

  // Surplus modal
  const [showSurplusModal, setShowSurplusModal] = useState(false);
  const [surplusName, setSurplusName] = useState('');
  const [surplusModel, setSurplusModel] = useState('');
  const [surplusSn, setSurplusSn] = useState('');
  const [surplusDept, setSurplusDept] = useState('');
  const [surplusLoc, setSurplusLoc] = useState('');
  const [surplusVal, setSurplusVal] = useState('');
  const [surplusRemark, setSurplusRemark] = useState('');

  const canManage = useMemo(
    () =>
      canManageMasterDataByPolicy(currentUser) ||
      canApproveFinanceOrAuditByPolicy(currentUser) ||
      resolveRoleArchetype(currentUser) === 'engineer',
    [currentUser]
  );

  const deptNames = useMemo(() => {
    const set = new Set<string>();
    departments.forEach(d => {
      if (d?.name) set.add(d.name);
    });
    return Array.from(set);
  }, [departments]);

  const fetchCampaigns = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch('/api/stocktake/campaigns');
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json.error || '加载盘点批次失败');
      }
      const list: EnrichedCampaign[] = Array.isArray(json.data) ? json.data : [];
      setCampaigns(list);
      setSelectedId(prev => (prev && list.some(c => c.id === prev) ? prev : list[0]?.id || ''));
    } catch (e: any) {
      setError(e?.message || '无法加载资产盘点数据');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void fetchCampaigns();
    fetch('/api/finance-fixed-assets/equipment-index')
      .then(r => r.json())
      .then(json => {
        if (json?.success && json.data && typeof json.data === 'object') {
          setFinanceIndex(json.data);
        }
      })
      .catch(() => {});
    if (!propEquipmentList || propEquipmentList.length === 0) {
      fetch('/api/equipment')
        .then(r => r.json())
        .then(data => {
          if (Array.isArray(data)) setFallbackEquipment(data);
        })
        .catch(() => {});
    }
  }, [fetchCampaigns, propEquipmentList]);

  const effectiveEquipmentList = useMemo(
    () => (propEquipmentList && propEquipmentList.length > 0 ? propEquipmentList : fallbackEquipment),
    [propEquipmentList, fallbackEquipment]
  );

  const activeCampaign = useMemo(
    () => campaigns.find(c => c.id === selectedId) || campaigns[0] || null,
    [campaigns, selectedId]
  );

  const replaceCampaign = (updated: EnrichedCampaign) => {
    setCampaigns(prev => prev.map(c => (c.id === updated.id ? updated : c)));
  };

  const handleCreateCampaign = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusyKey('create');
    setNotice(null);
    try {
      const res = await fetch('/api/stocktake/campaigns', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: newTitle.trim() || undefined,
          fiscalYear: Number(newYear) || new Date().getFullYear(),
          scopeType: newScope,
          targetDepartment: newScope === 'department' ? newDept : undefined,
          deadlineDate: newDeadline
        })
      });
      const json = await res.json();
      if (!res.ok || !json.success) throw new Error(json.error || '创建失败');
      const created: EnrichedCampaign = json.data;
      setCampaigns(prev => [created, ...prev]);
      setSelectedId(created.id);
      setShowCreateModal(false);
      setNewTitle('');
      setNotice({ type: 'success', text: `已生成盘点批次【${created.title}】，共锁定 ${created.summary.totalBookCount} 台在账资产` });
    } catch (err: any) {
      setNotice({ type: 'error', text: err?.message || '创建盘点批次失败' });
    } finally {
      setBusyKey(null);
    }
  };

  const verifyItem = async (
    payload: {
      equipmentId?: string;
      scanCode?: string;
      status: StocktakeItemStatus;
      actualDepartment?: string;
      actualLocation?: string;
      verifyMethod?: 'qr_scan' | 'manual_check';
      discrepancyNote?: string;
    },
    key: string
  ) => {
    if (!activeCampaign) return;
    setBusyKey(key);
    setNotice(null);
    try {
      const res = await fetch(`/api/stocktake/campaigns/${encodeURIComponent(activeCampaign.id)}/verify-item`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
      const json = await res.json();
      if (!res.ok || !json.success) throw new Error(json.error || '核验提交失败');
      replaceCampaign(json.data);
      const label = STATUS_META[payload.status]?.label || payload.status;
      setNotice({
        type: 'success',
        text: `已标记【${json.item?.name || payload.equipmentId || payload.scanCode}】为「${label}」`
      });
    } catch (err: any) {
      setNotice({ type: 'error', text: err?.message || '核验失败' });
    } finally {
      setBusyKey(null);
    }
  };

  const handleQuickScanSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const code = quickScanInput.trim();
    if (!code) return;
    await verifyItem({ scanCode: code, status: 'matched', verifyMethod: 'qr_scan' }, 'quick-scan');
    setQuickScanInput('');
  };

  const handleRelocateSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!relocateTarget) return;
    await verifyItem(
      {
        equipmentId: relocateTarget.equipmentId,
        status: 'relocated',
        actualDepartment: relocateDept.trim() || relocateTarget.bookDepartment,
        actualLocation: relocateLoc.trim() || relocateTarget.bookLocation,
        discrepancyNote: relocateNote.trim()
      },
      `relocate-${relocateTarget.equipmentId}`
    );
    setRelocateTarget(null);
    setRelocateNote('');
  };

  const handleSurplusSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeCampaign) return;
    setBusyKey('surplus');
    setNotice(null);
    try {
      const res = await fetch(`/api/stocktake/campaigns/${encodeURIComponent(activeCampaign.id)}/surplus`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: surplusName.trim(),
          model: surplusModel.trim(),
          sn: surplusSn.trim() || undefined,
          foundDepartment: surplusDept.trim(),
          foundLocation: surplusLoc.trim(),
          estimatedValue: Number(surplusVal) || 0,
          remark: surplusRemark.trim() || undefined
        })
      });
      const json = await res.json();
      if (!res.ok || !json.success) throw new Error(json.error || '盘盈登记失败');
      replaceCampaign(json.data);
      setShowSurplusModal(false);
      setSurplusName('');
      setSurplusModel('');
      setSurplusSn('');
      setSurplusLoc('');
      setSurplusVal('');
      setSurplusRemark('');
      setNotice({ type: 'success', text: `已登记盘盈账外实物【${json.surplus?.name}】` });
    } catch (err: any) {
      setNotice({ type: 'error', text: err?.message || '盘盈登记失败' });
    } finally {
      setBusyKey(null);
    }
  };

  const handleResolveDiscrepancy = async (opts: {
    equipmentId?: string;
    surplusId?: string;
    action?: 'update_ledger_location' | 'write_off_pending' | 'confirmed_no_change';
    resolutionNote?: string;
    finalizeCampaign?: boolean;
  }) => {
    if (!activeCampaign) return;
    const key = opts.finalizeCampaign
      ? 'finalize'
      : `resolve-${opts.equipmentId || opts.surplusId}`;
    setBusyKey(key);
    setNotice(null);
    try {
      const res = await fetch(`/api/stocktake/campaigns/${encodeURIComponent(activeCampaign.id)}/resolve`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(opts)
      });
      const json = await res.json();
      if (!res.ok || !json.success) throw new Error(json.error || '差异核销失败');
      replaceCampaign(json.data);
      if (json.ledgerUpdatedCount > 0) {
        window.dispatchEvent(new CustomEvent('medtech:equipment-updated'));
        window.dispatchEvent(new CustomEvent('medical_equipment_updated'));
      }
      setNotice({
        type: 'success',
        text: opts.finalizeCampaign
          ? `盘点批次【${activeCampaign.title}】已正式归档结案`
          : json.ledgerUpdatedCount > 0
            ? '差异已核销，设备主台账科室与存放位置已同步纠偏'
            : '盘点差异记录已完成核销说明归档'
      });
    } catch (err: any) {
      setNotice({ type: 'error', text: err?.message || '核销操作失败' });
    } finally {
      setBusyKey(null);
    }
  };

  const handleExportReportCsv = () => {
    if (!activeCampaign) return;
    const headers = [
      '盘点批次号',
      '资产编号',
      '设备编号',
      '设备名称',
      '规格型号',
      '账面原值(元)',
      '账面科室',
      '账面存放位置',
      '盘点状态',
      '实盘科室',
      '实盘位置',
      '核验人',
      '核验时间',
      '差异备注',
      '核销状态',
      '核销说明'
    ];
    const rows = activeCampaign.items.map(it => [
      activeCampaign.id,
      it.assetNo,
      it.equipmentId,
      it.name,
      it.model,
      it.bookValue.toFixed(2),
      it.bookDepartment,
      it.bookLocation,
      STATUS_META[it.status]?.label || it.status,
      it.actualDepartment || '',
      it.actualLocation || '',
      it.verifiedBy || '',
      it.verifiedAt || '',
      it.discrepancyNote || '',
      it.status === 'relocated' || it.status === 'missing' ? (it.resolved ? '已核销' : '待核销') : '无差异',
      it.resolutionNote || ''
    ]);
    (activeCampaign.surplusItems || []).forEach(sp => {
      rows.push([
        activeCampaign.id,
        '账外盘盈',
        sp.id,
        sp.name,
        sp.model,
        sp.estimatedValue.toFixed(2),
        '—',
        '—',
        '盘盈(账外实物)',
        sp.foundDepartment,
        sp.foundLocation,
        sp.foundBy,
        sp.foundAt,
        sp.remark || '',
        sp.resolved ? '已转补录' : '待补录建账',
        sp.resolutionNote || ''
      ]);
    });
    const csv = '\uFEFF' + [headers, ...rows].map(r => r.map(csvCell).join(',')).join('\r\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `年度固定资产清查盘点报告_${activeCampaign.id}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const filteredItems = useMemo(() => {
    if (!activeCampaign) return [];
    const kw = searchKeyword.trim().toLowerCase();
    return activeCampaign.items.filter(it => {
      if (statusFilter === 'discrepancy') {
        if (it.status !== 'relocated' && it.status !== 'missing') return false;
      } else if (statusFilter !== 'all' && it.status !== statusFilter) {
        return false;
      }
      const fin = financeIndex[it.equipmentId];
      if (financeFilter === 'matched' && fin?.reconciliationStatus !== 'matched') return false;
      if (financeFilter === 'exempt' && fin?.reconciliationStatus !== 'exempt_non_fixed') return false;
      if (
        financeFilter === 'unmatched' &&
        fin &&
        fin.reconciliationStatus !== 'unmatched_asset_without_book'
      ) {
        return false;
      }
      if (!kw) return true;
      const finCardsText = (fin?.cards || []).map(c => `${c.cardNo} ${c.assetName}`).join(' ').toLowerCase();
      return (
        it.name.toLowerCase().includes(kw) ||
        it.assetNo.toLowerCase().includes(kw) ||
        it.equipmentId.toLowerCase().includes(kw) ||
        it.sn.toLowerCase().includes(kw) ||
        it.bookDepartment.toLowerCase().includes(kw) ||
        finCardsText.includes(kw)
      );
    });
  }, [activeCampaign, statusFilter, financeFilter, financeIndex, searchKeyword]);

  if (loading && campaigns.length === 0) {
    return (
      <div className="bg-white border border-slate-200 rounded-md p-8 text-center text-sm text-slate-500">
        <RefreshCw className="w-5 h-5 animate-spin inline-block mr-2 text-blue-600" />
        正在加载年度固定资产清查盘点批次…
      </div>
    );
  }

  if (error) {
    return (
      <div className="bg-white border border-rose-200 rounded-md p-6 flex items-center justify-between">
        <div className="text-sm text-rose-700 flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
        <button
          onClick={() => void fetchCampaigns()}
          className="px-3 py-1.5 text-xs font-medium bg-white border border-slate-300 rounded hover:bg-slate-50 whitespace-nowrap shrink-0"
        >
          重试加载
        </button>
      </div>
    );
  }

  const summary = activeCampaign?.summary;
  const isCompleted = activeCampaign?.status === 'completed';

  return (
    <div className="space-y-4">
      {/* Header & Campaign Switcher */}
      <div className="bg-white border border-slate-200 rounded-md p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3 min-w-0">
          <ClipboardCheck className="w-5 h-5 text-blue-600 shrink-0" />
          <div>
            <h2 className="text-sm font-semibold text-slate-900">年度固定资产清查盘点闭环</h2>
            <p className="text-xs text-slate-500">
              批次锁定在账快照 → 逐台扫码/在位核验 → 移位/盘亏/盘盈差异核销 → 纠偏反写台账与清查报告导出
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            value={activeCampaign?.id || ''}
            onChange={e => setSelectedId(e.target.value)}
            className="h-8 px-2.5 text-xs border border-slate-300 rounded bg-white text-slate-800 max-w-xs"
          >
            {campaigns.map(c => (
              <option key={c.id} value={c.id}>
                [{c.status === 'completed' ? '已结案' : '盘点中'}] {c.title} ({c.summary.completionRatePct}%)
              </option>
            ))}
          </select>

          {canManage && (
            <button
              onClick={() => setShowCreateModal(true)}
              className="h-8 px-3 text-xs font-medium bg-blue-600 text-white rounded hover:bg-blue-700 inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
            >
              <Plus className="w-3.5 h-3.5" />
              新建盘点批次
            </button>
          )}

          {activeCampaign && !isCompleted && (
            <button
              type="button"
              onClick={() => setShowRoomVisionModal(true)}
              className="h-8 px-3 text-xs font-medium bg-indigo-50 border border-indigo-200 text-indigo-700 rounded hover:bg-indigo-100 inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
              title="拍摄房间全景照片，AI 清点房间内所有医疗设备并与盘点批次核对"
            >
              <Camera className="w-3.5 h-3.5" />
              房间全景视觉盘点
            </button>
          )}

          {activeCampaign && !isCompleted && (
            <button
              onClick={() => setShowSurplusModal(true)}
              className="h-8 px-3 text-xs font-medium bg-white border border-slate-300 text-slate-700 rounded hover:bg-slate-50 inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
            >
              <Plus className="w-3.5 h-3.5" />
              登记盘盈实物
            </button>
          )}

          {activeCampaign && (
            <button
              onClick={handleExportReportCsv}
              className="h-8 px-3 text-xs font-medium bg-white border border-slate-300 text-slate-700 rounded hover:bg-slate-50 inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
            >
              <Download className="w-3.5 h-3.5" />
              导出年度清查报告 CSV
            </button>
          )}

          {canManage && activeCampaign && !isCompleted && (
            <button
              disabled={busyKey === 'finalize'}
              onClick={() => void handleResolveDiscrepancy({ finalizeCampaign: true })}
              className="h-8 px-3 text-xs font-medium bg-emerald-600 text-white rounded hover:bg-emerald-700 disabled:opacity-50 inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
            >
              <CheckSquare className="w-3.5 h-3.5" />
              结案归档
            </button>
          )}
        </div>
      </div>

      {notice && (
        <div
          className={`px-3.5 py-2.5 text-xs rounded-md border flex items-center justify-between ${
            notice.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
              : 'bg-rose-50 border-rose-200 text-rose-800'
          }`}
        >
          <span>{notice.text}</span>
          <button onClick={() => setNotice(null)} className="p-0.5 hover:opacity-75">
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {activeCampaign && summary && (
        <>
          {/* 5 KPI Summary Strip */}
          <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
            <div className="bg-white border border-slate-200 rounded-md p-3.5">
              <div className="text-xs text-slate-500">应盘在账设备</div>
              <div className="mt-1 text-xl font-semibold text-slate-900 tabular-nums">
                {summary.totalBookCount} <span className="text-xs font-normal text-slate-500">台</span>
              </div>
              <div className="mt-1 text-[11px] text-slate-500 tabular-nums">
                原值 ¥{(summary.totalBookValue / 10000).toFixed(2)} 万
              </div>
            </div>

            <div className="bg-white border border-slate-200 rounded-md p-3.5">
              <div className="text-xs text-slate-500">盘点完成进度</div>
              <div className="mt-1 text-xl font-semibold text-blue-700 tabular-nums">
                {summary.completionRatePct}%
              </div>
              <div className="mt-1.5 h-1.5 bg-slate-100 rounded-sm overflow-hidden">
                <div
                  className="h-full bg-blue-600 transition-all"
                  style={{ width: `${Math.min(100, summary.completionRatePct)}%` }}
                />
              </div>
            </div>

            <div className="bg-white border border-slate-200 rounded-md p-3.5">
              <div className="text-xs text-slate-500">账实相符（在位）</div>
              <div className="mt-1 text-xl font-semibold text-emerald-700 tabular-nums">
                {summary.matchedCount} <span className="text-xs font-normal text-slate-500">台</span>
              </div>
              <div className="mt-1 text-[11px] text-slate-500 tabular-nums">
                待核验 {summary.unverifiedCount} 台
              </div>
            </div>

            <div className="bg-white border border-slate-200 rounded-md p-3.5">
              <div className="text-xs text-slate-500">移位 / 盘亏差异</div>
              <div className="mt-1 text-xl font-semibold text-amber-700 tabular-nums">
                {summary.relocatedCount + summary.missingCount}{' '}
                <span className="text-xs font-normal text-slate-500">项</span>
              </div>
              <div className="mt-1 text-[11px] text-slate-500 tabular-nums">
                移位 {summary.relocatedCount} · 盘亏 {summary.missingCount}
              </div>
            </div>

            <div className="bg-white border border-slate-200 rounded-md p-3.5">
              <div className="text-xs text-slate-500">盘盈实物 / 待核销</div>
              <div className="mt-1 text-xl font-semibold text-slate-900 tabular-nums">
                {summary.surplusCount} /{' '}
                <span className={summary.unresolvedDiscrepancyCount > 0 ? 'text-rose-600' : 'text-emerald-600'}>
                  {summary.unresolvedDiscrepancyCount}
                </span>
              </div>
              <div className="mt-1 text-[11px] text-slate-500">
                截止日期 {activeCampaign.deadlineDate}
              </div>
            </div>
          </div>

          {/* Quick Barcode / QR Scanner Input + Filters */}
          <div className="bg-white border border-slate-200 rounded-md p-3.5 flex flex-wrap items-center justify-between gap-3">
            {!isCompleted && (
              <form onSubmit={handleQuickScanSubmit} className="flex items-center gap-2 flex-1 min-w-[260px]">
                <div className="relative flex-1 max-w-md">
                  <QrCode className="w-4 h-4 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={quickScanInput}
                    onChange={e => setQuickScanInput(e.target.value)}
                    placeholder="扫码枪/输入资产号、设备编号或序列号，回车一键确认在位相符…"
                    className="w-full h-8 pl-8 pr-3 text-xs border border-slate-300 rounded focus:outline-none focus:border-blue-500"
                  />
                </div>
                <button
                  type="submit"
                  disabled={!quickScanInput.trim() || busyKey === 'quick-scan'}
                  className="h-8 px-3 text-xs font-medium bg-slate-900 text-white rounded hover:bg-slate-800 disabled:opacity-40 whitespace-nowrap shrink-0"
                >
                  扫码核验相符
                </button>
              </form>
            )}

            <div className="flex flex-wrap items-center gap-2">
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={searchKeyword}
                  onChange={e => setSearchKeyword(e.target.value)}
                  placeholder="筛选设备/科室/资产号…"
                  className="h-8 pl-8 pr-2.5 text-xs border border-slate-300 rounded w-48 focus:outline-none focus:border-blue-500"
                />
              </div>

              <select
                value={financeFilter}
                onChange={e => setFinanceFilter(e.target.value as any)}
                className="h-8 px-2 text-xs border border-slate-300 rounded bg-white text-slate-700 focus:outline-none focus:border-blue-500"
              >
                <option value="all">全部财务账卡</option>
                <option value="matched">已关联财务卡片</option>
                <option value="unmatched">有物无账（待查）</option>
                <option value="exempt">已标定非固资</option>
              </select>

              <div className="inline-flex border border-slate-300 rounded overflow-hidden text-xs">
                {(
                  [
                    ['all', '全部'],
                    ['unverified', '待核验'],
                    ['matched', '相符'],
                    ['discrepancy', '差异项']
                  ] as const
                ).map(([val, lbl]) => (
                  <button
                    key={val}
                    onClick={() => setStatusFilter(val)}
                    className={`px-2.5 h-8 font-medium whitespace-nowrap ${
                      statusFilter === val
                        ? 'bg-slate-900 text-white'
                        : 'bg-white text-slate-600 hover:bg-slate-50'
                    }`}
                  >
                    {lbl}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Main Book Asset Stocktake Table */}
          <div className="bg-white border border-slate-200 rounded-md overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-slate-600">
                    <th className="py-2.5 px-3 font-medium">资产号 / 设备名称</th>
                    <th className="py-2.5 px-3 font-medium">关联财务卡片（对账状态）</th>
                    <th className="py-2.5 px-3 font-medium">账面科室与位置</th>
                    <th className="py-2.5 px-3 font-medium text-right">账面原值</th>
                    <th className="py-2.5 px-3 font-medium">盘点状态</th>
                    <th className="py-2.5 px-3 font-medium">实盘核验详情 / 差异核销</th>
                    <th className="py-2.5 px-3 font-medium text-right">操作</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredItems.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="py-10 text-center text-slate-400">
                        当前筛选条件下无资产盘点明细
                      </td>
                    </tr>
                  ) : (
                    filteredItems.map(item => {
                      const meta = STATUS_META[item.status] || STATUS_META.unverified;
                      const isDiscrepancy = item.status === 'relocated' || item.status === 'missing';
                      const fin = financeIndex[item.equipmentId];
                      return (
                        <tr key={item.equipmentId} className="hover:bg-slate-50/70">
                          <td className="py-2.5 px-3">
                            <div className="font-medium text-slate-900">{item.name}</div>
                            <div className="text-[11px] text-slate-500 font-mono mt-0.5">
                              {item.assetNo} {item.sn ? `· SN:${item.sn}` : ''}
                            </div>
                          </td>
                          <td className="py-2.5 px-3">
                            {fin && fin.cards.length > 0 ? (
                              <div className="space-y-0.5">
                                <div className="font-mono tabular-nums text-emerald-700 font-medium">
                                  {fin.cards[0].cardNo}
                                  {fin.cards.length > 1 ? ` (+${fin.cards.length - 1}卡)` : ''}
                                </div>
                                <div className="text-[11px] text-slate-500 font-mono tabular-nums">
                                  {fin.cards[0].relationType === 'one_to_many_bundle'
                                    ? `1:N成套 · ${COMPONENT_ROLE_LABELS[fin.cards[0].componentRole]} (${fin.cards[0].allocationRatio}%)`
                                    : fin.cards[0].relationType === 'many_to_one_upgrade'
                                    ? 'N:1原值追加'
                                    : '1:1已平账'}
                                </div>
                              </div>
                            ) : fin?.reconciliationStatus === 'exempt_non_fixed' && fin.classification ? (
                              <div className="text-[11px] text-slate-600">
                                非固资 · {NON_FIXED_REASON_LABELS[fin.classification.reason]}
                              </div>
                            ) : (
                              <div className="text-[11px] text-amber-700 font-medium">有物无账 · 暂未绑卡</div>
                            )}
                          </td>
                          <td className="py-2.5 px-3 text-slate-700">
                            <div>{item.bookDepartment}</div>
                            <div className="text-[11px] text-slate-500 flex items-center gap-1 mt-0.5">
                              <MapPin className="w-3 h-3 text-slate-400" />
                              {item.bookLocation}
                            </div>
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-800">
                            ¥{item.bookValue.toLocaleString('zh-CN', { minimumFractionDigits: 2 })}
                          </td>
                          <td className="py-2.5 px-3">
                            <span className={`inline-block px-2 py-0.5 border rounded text-[11px] font-medium ${meta.cls}`}>
                              {meta.label}
                            </span>
                            {isDiscrepancy && (
                              <div className="mt-1 text-[11px]">
                                {item.resolved ? (
                                  <span className="text-emerald-700 font-medium">已核销纠偏</span>
                                ) : (
                                  <span className="text-rose-600 font-medium">待核销处理</span>
                                )}
                              </div>
                            )}
                          </td>
                          <td className="py-2.5 px-3 text-slate-600">
                            {item.verifiedAt ? (
                              <div>
                                <span className="text-slate-700">{item.verifiedBy}</span>
                                <span className="text-slate-400 ml-1.5 tabular-nums">{item.verifiedAt}</span>
                              </div>
                            ) : (
                              <span className="text-slate-400">尚未现场核验</span>
                            )}
                            {item.status === 'relocated' && (
                              <div className="text-[11px] text-amber-700 mt-0.5 flex items-center gap-1">
                                <ArrowRightLeft className="w-3 h-3 shrink-0" />
                                实盘位置：{item.actualDepartment} / {item.actualLocation}
                              </div>
                            )}
                            {item.discrepancyNote && (
                              <div className="text-[11px] text-slate-500 mt-0.5">备注：{item.discrepancyNote}</div>
                            )}
                            {item.resolved && item.resolutionNote && (
                              <div className="text-[11px] text-emerald-700 mt-0.5">
                                核销：{item.resolutionNote}（{item.resolvedBy}）
                              </div>
                            )}
                          </td>
                          <td className="py-2.5 px-3 text-right">
                            <div className="inline-flex items-center gap-1.5 flex-wrap justify-end">
                              {!isCompleted && item.status !== 'matched' && (
                                <button
                                  disabled={busyKey === `match-${item.equipmentId}`}
                                  onClick={() =>
                                    void verifyItem(
                                      { equipmentId: item.equipmentId, status: 'matched' },
                                      `match-${item.equipmentId}`
                                    )
                                  }
                                  className="px-2 py-1 text-[11px] font-medium border border-emerald-200 bg-emerald-50 text-emerald-700 rounded hover:bg-emerald-100 whitespace-nowrap"
                                >
                                  在位相符
                                </button>
                              )}
                              {!isCompleted && (
                                <button
                                  onClick={() => {
                                    setRelocateTarget(item);
                                    setRelocateDept(item.actualDepartment || item.bookDepartment);
                                    setRelocateLoc(item.actualLocation || item.bookLocation);
                                    setRelocateNote(item.discrepancyNote || '');
                                  }}
                                  className="px-2 py-1 text-[11px] font-medium border border-amber-200 bg-amber-50 text-amber-700 rounded hover:bg-amber-100 whitespace-nowrap"
                                >
                                  移位登记
                                </button>
                              )}
                              {!isCompleted && item.status !== 'missing' && (
                                <button
                                  disabled={busyKey === `miss-${item.equipmentId}`}
                                  onClick={() =>
                                    void verifyItem(
                                      {
                                        equipmentId: item.equipmentId,
                                        status: 'missing',
                                        discrepancyNote: '现场未见实物，待科室协查核实'
                                      },
                                      `miss-${item.equipmentId}`
                                    )
                                  }
                                  className="px-2 py-1 text-[11px] font-medium border border-rose-200 bg-rose-50 text-rose-700 rounded hover:bg-rose-100 whitespace-nowrap"
                                >
                                  标记盘亏
                                </button>
                              )}
                              {canManage && isDiscrepancy && !item.resolved && (
                                <button
                                  disabled={busyKey === `resolve-${item.equipmentId}`}
                                  onClick={() =>
                                    void handleResolveDiscrepancy({
                                      equipmentId: item.equipmentId,
                                      action:
                                        item.status === 'relocated'
                                          ? 'update_ledger_location'
                                          : 'write_off_pending',
                                      resolutionNote:
                                        item.status === 'relocated'
                                          ? '核实确已调拨移位，已同步更新主台账科室与存放位置'
                                          : '已启动科室盘亏调查与报损审核流程'
                                    })
                                  }
                                  className="px-2 py-1 text-[11px] font-medium bg-blue-600 text-white rounded hover:bg-blue-700 whitespace-nowrap"
                                >
                                  {item.status === 'relocated' ? '核销并纠偏台账' : '确认核销说明'}
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {/* Surplus (账外实物盘盈) Table */}
          {activeCampaign.surplusItems && activeCampaign.surplusItems.length > 0 && (
            <div className="bg-white border border-slate-200 rounded-md overflow-hidden">
              <div className="px-4 py-2.5 bg-slate-50 border-b border-slate-200 flex items-center justify-between">
                <div className="text-xs font-semibold text-slate-800 flex items-center gap-1.5">
                  <FileSpreadsheet className="w-4 h-4 text-blue-600" />
                  盘盈登记清单（账外实物，共 {activeCampaign.surplusItems.length} 项）
                </div>
              </div>
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-200 text-slate-500">
                    <th className="py-2 px-3 font-medium">盘盈编号 / 设备名称</th>
                    <th className="py-2 px-3 font-medium">发现科室与位置</th>
                    <th className="py-2 px-3 font-medium text-right">估价</th>
                    <th className="py-2 px-3 font-medium">登记信息</th>
                    <th className="py-2 px-3 font-medium text-right">核销状态</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {activeCampaign.surplusItems.map(sp => (
                    <tr key={sp.id}>
                      <td className="py-2 px-3">
                        <div className="font-medium text-slate-900">{sp.name}</div>
                        <div className="text-[11px] text-slate-500 font-mono">
                          {sp.id} · {sp.model} {sp.sn ? `· SN:${sp.sn}` : ''}
                        </div>
                      </td>
                      <td className="py-2 px-3 text-slate-700">
                        {sp.foundDepartment} / {sp.foundLocation}
                      </td>
                      <td className="py-2 px-3 text-right font-mono tabular-nums">
                        ¥{sp.estimatedValue.toLocaleString('zh-CN', { minimumFractionDigits: 2 })}
                      </td>
                      <td className="py-2 px-3 text-slate-600">
                        {sp.foundBy} · {sp.foundAt}
                        {sp.remark ? <div className="text-[11px] text-slate-500">{sp.remark}</div> : null}
                      </td>
                      <td className="py-2 px-3 text-right">
                        {sp.resolved ? (
                          <span className="text-emerald-700 font-medium inline-flex items-center gap-1">
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            已转补录建账
                          </span>
                        ) : canManage ? (
                          <button
                            disabled={busyKey === `resolve-${sp.id}`}
                            onClick={() =>
                              void handleResolveDiscrepancy({
                                surplusId: sp.id,
                                resolutionNote: '已核实账外实物归属，移交资产科补录固定资产台账'
                              })
                            }
                            className="px-2 py-1 text-[11px] font-medium bg-blue-600 text-white rounded hover:bg-blue-700 whitespace-nowrap"
                          >
                            确认移交补录
                          </button>
                        ) : (
                          <span className="text-amber-700">待资产科核销</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}

      {/* Create Campaign Modal */}
      {showCreateModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4">
          <form
            onSubmit={handleCreateCampaign}
            className="bg-white border border-slate-200 rounded-md w-full max-w-md shadow-lg overflow-hidden"
          >
            <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between">
              <h3 className="text-sm font-semibold text-slate-900">新建固定资产清查盘点批次</h3>
              <button type="button" onClick={() => setShowCreateModal(false)} className="text-slate-400 hover:text-slate-600">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-4 space-y-3 text-xs">
              <div>
                <label className="block text-slate-600 mb-1">盘点批次名称（留空则自动生成）</label>
                <input
                  type="text"
                  value={newTitle}
                  onChange={e => setNewTitle(e.target.value)}
                  placeholder="例如：2026年度全院医疗设备固定资产清查"
                  className="w-full h-8 px-2.5 border border-slate-300 rounded"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-slate-600 mb-1">盘点年度</label>
                  <input
                    type="number"
                    value={newYear}
                    onChange={e => setNewYear(e.target.value)}
                    className="w-full h-8 px-2.5 border border-slate-300 rounded tabular-nums"
                  />
                </div>
                <div>
                  <label className="block text-slate-600 mb-1">计划截止日期</label>
                  <input
                    type="date"
                    value={newDeadline}
                    onChange={e => setNewDeadline(e.target.value)}
                    className="w-full h-8 px-2.5 border border-slate-300 rounded tabular-nums"
                  />
                </div>
              </div>
              <div>
                <label className="block text-slate-600 mb-1">盘点范围</label>
                <select
                  value={newScope}
                  onChange={e => setNewScope(e.target.value as 'hospital' | 'department')}
                  className="w-full h-8 px-2.5 border border-slate-300 rounded bg-white"
                >
                  <option value="hospital">全院在账有效设备（不含已报废）</option>
                  <option value="department">指定科室专项盘点</option>
                </select>
              </div>
              {newScope === 'department' && (
                <div>
                  <label className="block text-slate-600 mb-1">选择目标科室</label>
                  <select
                    required
                    value={newDept}
                    onChange={e => setNewDept(e.target.value)}
                    className="w-full h-8 px-2.5 border border-slate-300 rounded bg-white"
                  >
                    <option value="">请选择科室…</option>
                    {deptNames.map(d => (
                      <option key={d} value={d}>
                        {d}
                      </option>
                    ))}
                  </select>
                </div>
              )}
            </div>
            <div className="px-4 py-3 bg-slate-50 border-t border-slate-200 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowCreateModal(false)}
                className="h-8 px-3 text-xs border border-slate-300 rounded bg-white text-slate-700"
              >
                取消
              </button>
              <button
                type="submit"
                disabled={busyKey === 'create'}
                className="h-8 px-3 text-xs font-medium bg-blue-600 text-white rounded hover:bg-blue-700 disabled:opacity-50"
              >
                锁定账面快照并生成
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Relocate Modal */}
      {relocateTarget && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4">
          <form
            onSubmit={handleRelocateSubmit}
            className="bg-white border border-slate-200 rounded-md w-full max-w-md shadow-lg overflow-hidden"
          >
            <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between">
              <h3 className="text-sm font-semibold text-slate-900">登记资产移位差异</h3>
              <button type="button" onClick={() => setRelocateTarget(null)} className="text-slate-400 hover:text-slate-600">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-4 space-y-3 text-xs">
              <div className="p-2.5 bg-slate-50 border border-slate-200 rounded">
                <div className="font-medium text-slate-900">{relocateTarget.name}</div>
                <div className="text-slate-500 mt-0.5">
                  账面：{relocateTarget.bookDepartment} / {relocateTarget.bookLocation}
                </div>
              </div>
              <div>
                <label className="block text-slate-600 mb-1">实盘所在科室</label>
                <input
                  required
                  list="stocktake-dept-list"
                  value={relocateDept}
                  onChange={e => setRelocateDept(e.target.value)}
                  className="w-full h-8 px-2.5 border border-slate-300 rounded"
                />
                <datalist id="stocktake-dept-list">
                  {deptNames.map(d => (
                    <option key={d} value={d} />
                  ))}
                </datalist>
              </div>
              <div>
                <label className="block text-slate-600 mb-1">实盘存放位置</label>
                <input
                  required
                  value={relocateLoc}
                  onChange={e => setRelocateLoc(e.target.value)}
                  placeholder="例如：住院部3楼ICU病区东侧"
                  className="w-full h-8 px-2.5 border border-slate-300 rounded"
                />
              </div>
              <div>
                <label className="block text-slate-600 mb-1">移位原因备注</label>
                <input
                  value={relocateNote}
                  onChange={e => setRelocateNote(e.target.value)}
                  placeholder="例如：科室借调或病房搬迁"
                  className="w-full h-8 px-2.5 border border-slate-300 rounded"
                />
              </div>
            </div>
            <div className="px-4 py-3 bg-slate-50 border-t border-slate-200 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setRelocateTarget(null)}
                className="h-8 px-3 text-xs border border-slate-300 rounded bg-white text-slate-700"
              >
                取消
              </button>
              <button
                type="submit"
                className="h-8 px-3 text-xs font-medium bg-amber-600 text-white rounded hover:bg-amber-700"
              >
                提交移位差异
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Surplus Modal */}
      {showSurplusModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4">
          <form
            onSubmit={handleSurplusSubmit}
            className="bg-white border border-slate-200 rounded-md w-full max-w-md shadow-lg overflow-hidden"
          >
            <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between">
              <h3 className="text-sm font-semibold text-slate-900">登记账外实物（资产盘盈）</h3>
              <button type="button" onClick={() => setShowSurplusModal(false)} className="text-slate-400 hover:text-slate-600">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-4 space-y-3 text-xs">
              <div>
                <label className="block text-slate-600 mb-1">设备名称 *</label>
                <input
                  required
                  value={surplusName}
                  onChange={e => setSurplusName(e.target.value)}
                  placeholder="例如：多参数心电监护仪"
                  className="w-full h-8 px-2.5 border border-slate-300 rounded"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-slate-600 mb-1">规格型号</label>
                  <input
                    value={surplusModel}
                    onChange={e => setSurplusModel(e.target.value)}
                    className="w-full h-8 px-2.5 border border-slate-300 rounded"
                  />
                </div>
                <div>
                  <label className="block text-slate-600 mb-1">机身序列号 (SN)</label>
                  <input
                    value={surplusSn}
                    onChange={e => setSurplusSn(e.target.value)}
                    className="w-full h-8 px-2.5 border border-slate-300 rounded font-mono"
                  />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-slate-600 mb-1">发现科室 *</label>
                  <input
                    required
                    list="surplus-dept-list"
                    value={surplusDept}
                    onChange={e => setSurplusDept(e.target.value)}
                    className="w-full h-8 px-2.5 border border-slate-300 rounded"
                  />
                  <datalist id="surplus-dept-list">
                    {deptNames.map(d => (
                      <option key={d} value={d} />
                    ))}
                  </datalist>
                </div>
                <div>
                  <label className="block text-slate-600 mb-1">估价金额 (元)</label>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    value={surplusVal}
                    onChange={e => setSurplusVal(e.target.value)}
                    className="w-full h-8 px-2.5 border border-slate-300 rounded tabular-nums"
                  />
                </div>
              </div>
              <div>
                <label className="block text-slate-600 mb-1">发现位置</label>
                <input
                  value={surplusLoc}
                  onChange={e => setSurplusLoc(e.target.value)}
                  placeholder="例如：急诊抢救室备用设备柜"
                  className="w-full h-8 px-2.5 border border-slate-300 rounded"
                />
              </div>
              <div>
                <label className="block text-slate-600 mb-1">来源线索说明</label>
                <input
                  value={surplusRemark}
                  onChange={e => setSurplusRemark(e.target.value)}
                  placeholder="例如：捐赠设备或早期漏登账设备"
                  className="w-full h-8 px-2.5 border border-slate-300 rounded"
                />
              </div>
            </div>
            <div className="px-4 py-3 bg-slate-50 border-t border-slate-200 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowSurplusModal(false)}
                className="h-8 px-3 text-xs border border-slate-300 rounded bg-white text-slate-700"
              >
                取消
              </button>
              <button
                type="submit"
                disabled={busyKey === 'surplus'}
                className="h-8 px-3 text-xs font-medium bg-blue-600 text-white rounded hover:bg-blue-700 disabled:opacity-50"
              >
                确认登记盘盈
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Room Panoramic Vision Stocktake Modal */}
      {showRoomVisionModal && activeCampaign && (
        <div
          className="fixed inset-0 z-[105] bg-black/55 backdrop-blur-[2px] flex items-center justify-center p-3 sm:p-5"
          onClick={() => setShowRoomVisionModal(false)}
        >
          <div
            className="w-full max-w-5xl max-h-[90vh] rounded-2xl border border-[var(--app-border)] bg-[var(--app-bg)] shadow-2xl flex flex-col overflow-hidden"
            onClick={e => e.stopPropagation()}
          >
            <div className="px-5 py-3.5 border-b border-[var(--app-border)] bg-[var(--app-surface)] flex items-center justify-between gap-3 shrink-0">
              <div className="flex items-center gap-2">
                <Camera className="w-4 h-4 text-[var(--app-accent)]" />
                <h3 className="text-sm font-semibold text-[var(--app-text)]">
                  房间全景视觉盘点 · {activeCampaign.title}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setShowRoomVisionModal(false)}
                className="p-1.5 rounded-lg hover:bg-[var(--app-surface-subtle)] text-[var(--app-text-muted)] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-4 sm:p-5 overflow-y-auto flex-1">
              <RoomVisionStocktakePanel
                departments={departments}
                equipmentList={effectiveEquipmentList}
                initialCampaignId={activeCampaign.id}
                initialDepartment={activeCampaign.targetDepartment || ''}
                onStocktakeCommitted={(updated) => {
                  if (updated) {
                    replaceCampaign(updated);
                    setNotice({
                      type: 'success',
                      text: `房间全景视觉盘点核对结果已写入批次【${updated.title}】，当前完成率 ${updated.summary.completionRatePct}%`
                    });
                  } else {
                    void fetchCampaigns();
                  }
                }}
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
