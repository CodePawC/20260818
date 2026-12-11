import React, { useState, useEffect, useMemo, useCallback } from 'react';
import {
  Plus,
  RefreshCw,
  Download,
  ShieldCheck,
  AlertTriangle,
  Search,
  Edit3,
  X
} from 'lucide-react';
import type { AuthUser, MedicalEquipment } from '../../types';
import type {
  MaintenanceContractStatus,
  MaintenanceCoverageType,
  MaintenanceServiceContract
} from '../../types/enterpriseExtensionTypes';
import { canApproveFinanceOrAuditByPolicy, canManageMasterDataByPolicy } from '../../utils/rbacPolicy';

interface MaintenanceContractsPanelProps {
  currentUser?: AuthUser | null;
  showToast?: (message: string, type?: 'success' | 'info' | 'warning') => void;
}

const COVERAGE_LABELS: Record<MaintenanceCoverageType, string> = {
  full_warranty: '全保（人工+常规备件）',
  tube_included: '顶级全保（含球管/探测器/探头）',
  tech_support: '技术保（人工+PM+备件折扣）',
  labor_only: '人工保（仅人工与巡检）'
};

const STATUS_META: Record<MaintenanceContractStatus, { label: string; color: string }> = {
  active: { label: '在保有效', color: 'text-emerald-700' },
  expiring_soon: { label: '60天内临期', color: 'text-amber-700' },
  expired: { label: '已过保脱保', color: 'text-rose-600' },
  terminated: { label: '已提前终止', color: 'text-slate-500' }
};

function escapeCsvCell(val: unknown): string {
  const s = String(val ?? '');
  const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
  return `"${safe.replace(/"/g, '""')}"`;
}

function calcDaysLeft(dateStr: string): number | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(dateStr || ''));
  if (!m) return null;
  const dt = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  return Math.ceil((dt.getTime() - Date.now()) / (24 * 60 * 60 * 1000));
}

export const MaintenanceContractsPanel: React.FC<MaintenanceContractsPanelProps> = ({
  currentUser,
  showToast
}) => {
  const canManage = useMemo(
    () => canApproveFinanceOrAuditByPolicy(currentUser) || canManageMasterDataByPolicy(currentUser),
    [currentUser]
  );

  const [contracts, setContracts] = useState<MaintenanceServiceContract[]>([]);
  const [equipmentList, setEquipmentList] = useState<MedicalEquipment[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [keyword, setKeyword] = useState<string>('');
  const [statusFilter, setStatusFilter] = useState<string>('all');

  // 新增合同弹窗
  const [isCreateOpen, setIsCreateOpen] = useState<boolean>(false);
  const [saving, setSaving] = useState<boolean>(false);
  const [eqSearch, setEqSearch] = useState<string>('');
  const [formContractNo, setFormContractNo] = useState<string>('');
  const [formTitle, setFormTitle] = useState<string>('');
  const [formVendor, setFormVendor] = useState<string>('');
  const [formContact, setFormContact] = useState<string>('');
  const [formPhone, setFormPhone] = useState<string>('');
  const [formCoverage, setFormCoverage] = useState<MaintenanceCoverageType>('full_warranty');
  const [formStartDate, setFormStartDate] = useState<string>(() => new Date().toISOString().slice(0, 10));
  const [formEndDate, setFormEndDate] = useState<string>(() => {
    const d = new Date();
    d.setFullYear(d.getFullYear() + 1);
    return d.toISOString().slice(0, 10);
  });
  const [formAnnualFee, setFormAnnualFee] = useState<string>('180000');
  const [formPromisedUptime, setFormPromisedUptime] = useState<string>('95');
  const [formSlaHours, setFormSlaHours] = useState<string>('4');
  const [formPmTimes, setFormPmTimes] = useState<string>('4');
  const [formCoveredIds, setFormCoveredIds] = useState<string[]>([]);
  const [formNotes, setFormNotes] = useState<string>('');

  // 开机率考核 / 续保更新弹窗
  const [editingContract, setEditingContract] = useState<MaintenanceServiceContract | null>(null);
  const [editUptime, setEditUptime] = useState<string>('98');
  const [editEndDate, setEditEndDate] = useState<string>('');
  const [editFee, setEditFee] = useState<string>('');
  const [editStatus, setEditStatus] = useState<MaintenanceContractStatus>('active');
  const [editNotes, setEditNotes] = useState<string>('');

  const fetchData = useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const [cRes, eRes] = await Promise.all([
        fetch('/api/enterprise/maintenance-contracts'),
        fetch('/api/equipment')
      ]);
      const cJson = await cRes.json();
      if (!cRes.ok || !cJson?.success) throw new Error(cJson?.error || '读取维保服务合同失败');
      setContracts(cJson.data || []);
      if (eRes.ok) {
        const eJson = await eRes.json();
        const list = Array.isArray(eJson) ? eJson : Array.isArray(eJson?.data) ? eJson.data : [];
        setEquipmentList(list.filter((eq: MedicalEquipment) => eq.status !== '停用/报废'));
      }
    } catch (err: any) {
      setErrorMsg(err?.message || '读取维保服务合同失败');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void fetchData();
  }, [fetchData]);

  const kpis = useMemo(() => {
    const activeList = contracts.filter(c => c.status === 'active' || c.status === 'expiring_soon');
    const coveredSet = new Set<string>();
    activeList.forEach(c => (c.coveredEquipmentIds || []).forEach(id => coveredSet.add(id)));
    const annualFeeTotal = activeList.reduce((s, c) => s + (Number(c.annualFee) || 0), 0);
    const expiringCount = contracts.filter(c => c.status === 'expiring_soon' || c.status === 'expired').length;
    const breachCount = activeList.filter(c => c.actualUptimePct < c.promisedUptimePct).length;
    return {
      activeCount: activeList.length,
      coveredDeviceCount: coveredSet.size,
      annualFeeTotal,
      expiringCount,
      breachCount
    };
  }, [contracts]);

  const filteredContracts = useMemo(() => {
    const q = keyword.trim().toLowerCase();
    return contracts.filter(c => {
      if (statusFilter !== 'all' && c.status !== statusFilter) return false;
      if (q) {
        const hay = `${c.contractNo} ${c.title} ${c.vendorName} ${(c.coveredEquipmentNames || []).join(' ')}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [contracts, keyword, statusFilter]);

  const filteredEquipPicker = useMemo(() => {
    const q = eqSearch.trim().toLowerCase();
    return equipmentList
      .filter(eq => {
        if (!q) return true;
        return `${eq.name} ${eq.assetNo || ''} ${eq.model || ''} ${eq.department || ''}`.toLowerCase().includes(q);
      })
      .slice(0, 40);
  }, [equipmentList, eqSearch]);

  const toggleEquipId = (id: string) => {
    setFormCoveredIds(prev => (prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id]));
  };

  const handleCreateContract = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!formTitle.trim() || !formVendor.trim()) {
      showToast?.('请填写合同名称和维保服务商', 'warning');
      return;
    }
    setSaving(true);
    try {
      const res = await fetch('/api/enterprise/maintenance-contracts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contractNo: formContractNo.trim() || undefined,
          title: formTitle.trim(),
          vendorName: formVendor.trim(),
          vendorContact: formContact.trim(),
          vendorPhone: formPhone.trim(),
          coverageType: formCoverage,
          startDate: formStartDate,
          endDate: formEndDate,
          annualFee: Number(formAnnualFee) || 0,
          promisedUptimePct: Number(formPromisedUptime) || 95,
          responseSlaHours: Number(formSlaHours) || 4,
          pmTimesPerYear: Number(formPmTimes) || 2,
          coveredEquipmentIds: formCoveredIds,
          notes: formNotes.trim() || undefined
        })
      });
      const json = await res.json();
      if (!res.ok || !json?.success) throw new Error(json?.error || '新增维保合同失败');
      setIsCreateOpen(false);
      setFormContractNo('');
      setFormTitle('');
      setFormVendor('');
      setFormCoveredIds([]);
      setFormNotes('');
      showToast?.('已新建维保服务合同，报修工单将自动判保提醒', 'success');
      await fetchData();
    } catch (err: any) {
      showToast?.(err?.message || '新增维保合同失败', 'warning');
    } finally {
      setSaving(false);
    }
  };

  const openEditModal = (c: MaintenanceServiceContract) => {
    setEditingContract(c);
    setEditUptime(String(c.actualUptimePct));
    setEditEndDate(c.endDate);
    setEditFee(String(c.annualFee));
    setEditStatus(c.status);
    setEditNotes(c.notes || '');
  };

  const handleUpdateContract = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingContract) return;
    setSaving(true);
    try {
      const res = await fetch(`/api/enterprise/maintenance-contracts/${encodeURIComponent(editingContract.id)}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          actualUptimePct: Number(editUptime),
          endDate: editEndDate,
          annualFee: Number(editFee) || editingContract.annualFee,
          status: editStatus,
          notes: editNotes.trim()
        })
      });
      const json = await res.json();
      if (!res.ok || !json?.success) throw new Error(json?.error || '更新维保合同失败');
      setEditingContract(null);
      showToast?.('已更新维保合同与开机率考核记录', 'success');
      await fetchData();
    } catch (err: any) {
      showToast?.(err?.message || '更新维保合同失败', 'warning');
    } finally {
      setSaving(false);
    }
  };

  const handleExportCsv = () => {
    const headers = [
      '合同编号',
      '维保合同名称',
      '维保服务商',
      '保障级别',
      '起保日期',
      '到期日期',
      '年维保费(元)',
      '承诺开机率(%)',
      '实际开机率(%)',
      '响应SLA(小时)',
      '年PM次数',
      '覆盖设备清单',
      '当前状态'
    ];
    const rows = filteredContracts.map(c => [
      c.contractNo,
      c.title,
      c.vendorName,
      COVERAGE_LABELS[c.coverageType],
      c.startDate,
      c.endDate,
      c.annualFee,
      c.promisedUptimePct,
      c.actualUptimePct,
      c.responseSlaHours,
      c.pmTimesPerYear,
      (c.coveredEquipmentNames || []).join('；'),
      STATUS_META[c.status].label
    ]);
    const csv = '\uFEFF' + [headers, ...rows].map(r => r.map(escapeCsvCell).join(',')).join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `全院维保服务合同专项台账_${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="p-5 space-y-4">
      {/* 4 项扁平 KPI 条 */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="bg-white rounded-xl border border-slate-200 p-4">
          <div className="text-[11px] font-medium text-slate-500">在保维保合同</div>
          <div className="mt-1.5 text-xl font-bold font-mono tabular-nums text-slate-900">
            {kpis.activeCount} <span className="text-xs font-normal text-slate-500">份</span>
          </div>
          <div className="mt-1 text-[11px] text-slate-500">
            覆盖在用设备 <span className="font-mono font-semibold text-emerald-700">{kpis.coveredDeviceCount}</span> 台
          </div>
        </div>
        <div className="bg-white rounded-xl border border-slate-200 p-4">
          <div className="text-[11px] font-medium text-slate-500">在保年维保总费用</div>
          <div className="mt-1.5 text-xl font-bold font-mono tabular-nums text-slate-900">
            ¥{(kpis.annualFeeTotal / 10000).toLocaleString('zh-CN', { minimumFractionDigits: 1, maximumFractionDigits: 1 })} 万
          </div>
          <div className="mt-1 text-[11px] text-slate-400 font-mono tabular-nums">
            月均摊销 ¥{Math.round(kpis.annualFeeTotal / 12).toLocaleString('zh-CN')}
          </div>
        </div>
        <div className="bg-white rounded-xl border border-slate-200 p-4">
          <div className="text-[11px] font-medium text-slate-500">临期续保 / 脱保预警</div>
          <div className={`mt-1.5 text-xl font-bold font-mono tabular-nums ${kpis.expiringCount > 0 ? 'text-amber-700' : 'text-emerald-700'}`}>
            {kpis.expiringCount} <span className="text-xs font-normal text-slate-500">份</span>
          </div>
          <div className="mt-1 text-[11px] text-slate-400">60天内到期自动同步至全院风险中心</div>
        </div>
        <div className="bg-white rounded-xl border border-slate-200 p-4">
          <div className="text-[11px] font-medium text-slate-500">开机率 SLA 未达标</div>
          <div className={`mt-1.5 text-xl font-bold font-mono tabular-nums ${kpis.breachCount > 0 ? 'text-rose-600' : 'text-emerald-700'}`}>
            {kpis.breachCount} <span className="text-xs font-normal text-slate-500">份</span>
          </div>
          <div className="mt-1 text-[11px] text-slate-400">实际开机率低于合同承诺线自动标红</div>
        </div>
      </div>

      {/* 操作栏 */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={keyword}
              onChange={e => setKeyword(e.target.value)}
              placeholder="搜索合同号/维保商/覆盖设备..."
              className="pl-8 pr-3 py-1.5 text-xs border border-slate-300 rounded-lg w-60 bg-white focus:outline-none focus:border-blue-500"
            />
          </div>
          <select
            value={statusFilter}
            onChange={e => setStatusFilter(e.target.value)}
            className="px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg bg-white text-slate-700"
          >
            <option value="all">全部维保状态</option>
            <option value="active">在保有效</option>
            <option value="expiring_soon">60天内临期</option>
            <option value="expired">已过保脱保</option>
            <option value="terminated">已终止</option>
          </select>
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
            导出 CSV
          </button>
          {canManage && (
            <button
              type="button"
              onClick={() => setIsCreateOpen(true)}
              className="px-3 py-1.5 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              新增维保服务合同
            </button>
          )}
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

      {/* 维保合同台账表 */}
      <div className="bg-white rounded-xl border border-slate-200 overflow-x-auto">
        <table className="w-full text-left border-collapse text-xs">
          <thead>
            <tr className="border-b border-slate-200 bg-slate-50 text-slate-600">
              <th className="py-2.5 px-3 font-semibold">合同编号 / 名称</th>
              <th className="py-2.5 px-3 font-semibold">维保商与保障级别</th>
              <th className="py-2.5 px-3 font-semibold">绑定覆盖设备</th>
              <th className="py-2.5 px-3 font-semibold text-right">年维保费</th>
              <th className="py-2.5 px-3 font-semibold text-right">开机率 SLA 考核</th>
              <th className="py-2.5 px-3 font-semibold">维保有效期与状态</th>
              <th className="py-2.5 px-3 font-semibold text-right">操作</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {loading && contracts.length === 0 ? (
              <tr>
                <td colSpan={7} className="py-10 text-center text-slate-400">
                  正在加载维保服务合同台账...
                </td>
              </tr>
            ) : filteredContracts.length === 0 ? (
              <tr>
                <td colSpan={7} className="py-10 text-center text-slate-400">
                  暂无符合条件的维保服务合同记录。
                </td>
              </tr>
            ) : (
              filteredContracts.map(c => {
                const daysLeft = calcDaysLeft(c.endDate);
                const uptimeBreach = c.actualUptimePct < c.promisedUptimePct;
                return (
                  <tr key={c.id} className="hover:bg-slate-50/70 align-top">
                    <td className="py-3 px-3 max-w-[220px]">
                      <div className="font-mono font-semibold text-slate-900">{c.contractNo}</div>
                      <div className="font-medium text-slate-800 mt-0.5">{c.title}</div>
                      <div className="text-[11px] text-slate-400 mt-0.5">
                        响应 SLA ≤ {c.responseSlaHours}h · 年 PM {c.pmTimesPerYear} 次
                      </div>
                    </td>
                    <td className="py-3 px-3">
                      <div className="font-semibold text-slate-900">{c.vendorName}</div>
                      <div className="text-[11px] text-blue-700 font-medium mt-0.5">
                        {COVERAGE_LABELS[c.coverageType]}
                      </div>
                      {(c.vendorContact || c.vendorPhone) && (
                        <div className="text-[11px] text-slate-400 mt-0.5 font-mono">
                          {c.vendorContact} {c.vendorPhone}
                        </div>
                      )}
                    </td>
                    <td className="py-3 px-3 max-w-[240px]">
                      <div className="font-semibold text-slate-800 font-mono">
                        共 {c.coveredEquipmentIds?.length || 0} 台绑定设备
                      </div>
                      <div className="text-[11px] text-slate-500 mt-0.5 space-y-0.5">
                        {(c.coveredEquipmentNames || []).slice(0, 3).map((nm, i) => (
                          <div key={i} className="truncate" title={nm}>
                            · {nm}
                          </div>
                        ))}
                        {(c.coveredEquipmentNames || []).length > 3 && (
                          <div className="text-slate-400">等 {c.coveredEquipmentNames.length} 台</div>
                        )}
                      </div>
                    </td>
                    <td className="py-3 px-3 text-right font-mono tabular-nums whitespace-nowrap">
                      <div className="font-semibold text-slate-900">¥{c.annualFee.toLocaleString('zh-CN')}</div>
                      <div className="text-[11px] text-slate-400">
                        月摊 ¥{Math.round(c.annualFee / 12).toLocaleString('zh-CN')}
                      </div>
                    </td>
                    <td className="py-3 px-3 text-right font-mono tabular-nums whitespace-nowrap">
                      <div className={`font-semibold ${uptimeBreach ? 'text-rose-600' : 'text-emerald-700'}`}>
                        实测 {c.actualUptimePct}%
                      </div>
                      <div className="text-[11px] text-slate-500">承诺 ≥ {c.promisedUptimePct}%</div>
                      {uptimeBreach && (
                        <div className="text-[11px] text-rose-600 font-medium inline-flex items-center gap-0.5 mt-0.5">
                          <AlertTriangle className="w-3 h-3" />
                          触发顺延/扣款
                        </div>
                      )}
                    </td>
                    <td className="py-3 px-3 whitespace-nowrap">
                      <div className={`font-semibold ${STATUS_META[c.status].color}`}>
                        {STATUS_META[c.status].label}
                      </div>
                      <div className="text-[11px] text-slate-500 font-mono tabular-nums mt-0.5">
                        {c.startDate} 至 {c.endDate}
                      </div>
                      {daysLeft !== null && c.status !== 'terminated' && (
                        <div className={`text-[11px] font-mono mt-0.5 ${daysLeft < 0 ? 'text-rose-600' : daysLeft <= 60 ? 'text-amber-700' : 'text-slate-400'}`}>
                          {daysLeft < 0 ? `已超期 ${Math.abs(daysLeft)} 天` : `剩余 ${daysLeft} 天`}
                        </div>
                      )}
                    </td>
                    <td className="py-3 px-3 text-right whitespace-nowrap">
                      {canManage ? (
                        <button
                          type="button"
                          onClick={() => openEditModal(c)}
                          className="px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100 border border-slate-300 rounded inline-flex items-center gap-1 cursor-pointer"
                        >
                          <Edit3 className="w-3 h-3" />
                          考核 / 续保
                        </button>
                      ) : (
                        <span className="text-[11px] text-slate-400 inline-flex items-center gap-1">
                          <ShieldCheck className="w-3.5 h-3.5 text-emerald-600" />
                          自动判保中
                        </span>
                      )}
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      {/* 新增维保合同弹窗 */}
      {isCreateOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-xl border border-slate-200 max-w-2xl w-full max-h-[90vh] flex flex-col">
            <div className="flex items-center justify-between px-6 py-4 border-b border-slate-100 shrink-0">
              <h3 className="text-base font-bold text-slate-900">新增设备维保服务合同</h3>
              <button
                type="button"
                onClick={() => setIsCreateOpen(false)}
                className="text-slate-400 hover:text-slate-600 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleCreateContract} className="p-6 space-y-3 text-xs overflow-y-auto">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-medium text-slate-700 mb-1">维保合同编号（留空自动生成）</label>
                  <input
                    type="text"
                    value={formContractNo}
                    onChange={e => setFormContractNo(e.target.value)}
                    placeholder="如 WL-WB-2026-009"
                    className="w-full p-2 border border-slate-300 rounded-lg font-mono"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">保障级别</label>
                  <select
                    value={formCoverage}
                    onChange={e => setFormCoverage(e.target.value as MaintenanceCoverageType)}
                    className="w-full p-2 border border-slate-300 rounded-lg bg-white"
                  >
                    <option value="tube_included">顶级全保（含球管/探测器/探头）</option>
                    <option value="full_warranty">全保（含人工+全部常规备件）</option>
                    <option value="tech_support">技术保（含人工+定期PM，备件另购）</option>
                    <option value="labor_only">人工保（仅含现场人工与巡检）</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block font-medium text-slate-700 mb-1">合同标题</label>
                <input
                  type="text"
                  required
                  value={formTitle}
                  onChange={e => setFormTitle(e.target.value)}
                  placeholder="如：西门子 64 排螺旋 CT 年度顶级全保服务协议"
                  className="w-full p-2 border border-slate-300 rounded-lg"
                />
              </div>

              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block font-medium text-slate-700 mb-1">维保服务商</label>
                  <input
                    type="text"
                    required
                    value={formVendor}
                    onChange={e => setFormVendor(e.target.value)}
                    placeholder="原厂或第三方维保公司"
                    className="w-full p-2 border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">工程师联系人</label>
                  <input
                    type="text"
                    value={formContact}
                    onChange={e => setFormContact(e.target.value)}
                    className="w-full p-2 border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">24h 报修电话</label>
                  <input
                    type="text"
                    value={formPhone}
                    onChange={e => setFormPhone(e.target.value)}
                    className="w-full p-2 border border-slate-300 rounded-lg font-mono"
                  />
                </div>
              </div>

              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block font-medium text-slate-700 mb-1">起保日期</label>
                  <input
                    type="date"
                    required
                    value={formStartDate}
                    onChange={e => setFormStartDate(e.target.value)}
                    className="w-full p-2 border border-slate-300 rounded-lg font-mono"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">到期日期</label>
                  <input
                    type="date"
                    required
                    value={formEndDate}
                    onChange={e => setFormEndDate(e.target.value)}
                    className="w-full p-2 border border-slate-300 rounded-lg font-mono"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">年维保费 (元)</label>
                  <input
                    type="number"
                    required
                    min={0}
                    step="0.01"
                    value={formAnnualFee}
                    onChange={e => setFormAnnualFee(e.target.value)}
                    className="w-full p-2 border border-slate-300 rounded-lg font-mono"
                  />
                </div>
              </div>

              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block font-medium text-slate-700 mb-1">承诺开机率 (%)</label>
                  <input
                    type="number"
                    min={50}
                    max={100}
                    step="0.1"
                    value={formPromisedUptime}
                    onChange={e => setFormPromisedUptime(e.target.value)}
                    className="w-full p-2 border border-slate-300 rounded-lg font-mono"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">响应 SLA (小时)</label>
                  <input
                    type="number"
                    min={1}
                    value={formSlaHours}
                    onChange={e => setFormSlaHours(e.target.value)}
                    className="w-full p-2 border border-slate-300 rounded-lg font-mono"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">年约定 PM 次数</label>
                  <input
                    type="number"
                    min={0}
                    value={formPmTimes}
                    onChange={e => setFormPmTimes(e.target.value)}
                    className="w-full p-2 border border-slate-300 rounded-lg font-mono"
                  />
                </div>
              </div>

              {/* 绑定设备多选器 */}
              <div className="border border-slate-200 rounded-lg p-3 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-slate-800">
                    绑定承保设备（已选 {formCoveredIds.length} 台，报修时将自动触发在保判别）
                  </span>
                  <input
                    type="text"
                    value={eqSearch}
                    onChange={e => setEqSearch(e.target.value)}
                    placeholder="过滤设备名称/资产号/科室..."
                    className="px-2.5 py-1 border border-slate-300 rounded text-xs w-52"
                  />
                </div>
                <div className="max-h-36 overflow-y-auto divide-y divide-slate-100 border border-slate-100 rounded">
                  {filteredEquipPicker.map(eq => {
                    const checked = formCoveredIds.includes(eq.id);
                    return (
                      <label
                        key={eq.id}
                        className={`flex items-center justify-between px-2.5 py-1.5 cursor-pointer hover:bg-slate-50 ${
                          checked ? 'bg-blue-50/50' : ''
                        }`}
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => toggleEquipId(eq.id)}
                          />
                          <span className="font-medium text-slate-800 truncate">{eq.name}</span>
                          <span className="text-slate-400 font-mono text-[11px]">{eq.assetNo || eq.id}</span>
                        </div>
                        <span className="text-slate-500 shrink-0 ml-2">{eq.department}</span>
                      </label>
                    );
                  })}
                </div>
              </div>

              <div>
                <label className="block font-medium text-slate-700 mb-1">合同备注 / 违约顺延条款</label>
                <textarea
                  rows={2}
                  value={formNotes}
                  onChange={e => setFormNotes(e.target.value)}
                  placeholder="如：年度开机率每低于95%一个百分点，维保期免费顺延5天"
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
                  {saving ? '正在保存...' : '保存维保合同'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* 开机率考核与续保弹窗 */}
      {editingContract && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-xl border border-slate-200 max-w-md w-full p-6 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="text-base font-bold text-slate-900">开机率 SLA 考核与续保更新</h3>
              <button
                type="button"
                onClick={() => setEditingContract(null)}
                className="text-slate-400 hover:text-slate-600 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-3 rounded-lg bg-slate-50 border border-slate-200 text-xs">
              <div className="font-semibold text-slate-900">
                {editingContract.contractNo} · {editingContract.title}
              </div>
              <div className="text-slate-500 mt-0.5">
                维保商：{editingContract.vendorName} · 承诺开机率 ≥ {editingContract.promisedUptimePct}%
              </div>
            </div>
            <form onSubmit={handleUpdateContract} className="space-y-3 text-xs">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-medium text-slate-700 mb-1">实际监测开机率 (%)</label>
                  <input
                    type="number"
                    required
                    min={0}
                    max={100}
                    step="0.1"
                    value={editUptime}
                    onChange={e => setEditUptime(e.target.value)}
                    className="w-full p-2 border border-slate-300 rounded-lg font-mono font-semibold"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">合同到期日（支持续保顺延）</label>
                  <input
                    type="date"
                    required
                    value={editEndDate}
                    onChange={e => setEditEndDate(e.target.value)}
                    className="w-full p-2 border border-slate-300 rounded-lg font-mono"
                  />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-medium text-slate-700 mb-1">年维保费 (元)</label>
                  <input
                    type="number"
                    min={0}
                    step="0.01"
                    value={editFee}
                    onChange={e => setEditFee(e.target.value)}
                    className="w-full p-2 border border-slate-300 rounded-lg font-mono"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">合同状态</label>
                  <select
                    value={editStatus}
                    onChange={e => setEditStatus(e.target.value as MaintenanceContractStatus)}
                    className="w-full p-2 border border-slate-300 rounded-lg bg-white"
                  >
                    <option value="active">在保有效</option>
                    <option value="terminated">提前终止</option>
                  </select>
                </div>
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">考核与续保说明</label>
                <textarea
                  rows={2}
                  value={editNotes}
                  onChange={e => setEditNotes(e.target.value)}
                  className="w-full p-2 border border-slate-300 rounded-lg"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setEditingContract(null)}
                  className="px-3.5 py-2 text-xs font-medium text-slate-600 bg-white border border-slate-300 rounded-lg cursor-pointer"
                >
                  取消
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-4 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg disabled:opacity-50 cursor-pointer"
                >
                  {saving ? '保存中...' : '保存考核更新'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
