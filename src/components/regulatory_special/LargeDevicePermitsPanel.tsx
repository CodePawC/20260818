import React, { useState, useEffect, useMemo, useCallback } from 'react';
import {
  Plus,
  RefreshCw,
  Download,
  ShieldCheck,
  AlertTriangle,
  X,
  Search
} from 'lucide-react';
import type { MedicalEquipment } from '../../types';
import type {
  AllocationPermitLevel,
  LargeDeviceAllocationPermit
} from '../../types/enterpriseExtensionTypes';

interface LargeDevicePermitsPanelProps {
  equipmentList: MedicalEquipment[];
  onShowToast?: (message: string, type?: 'success' | 'warning' | 'error' | 'info') => void;
}

const STATUS_META: Record<LargeDeviceAllocationPermit['status'], { label: string; color: string }> = {
  valid: { label: '合法持证在用', color: 'text-emerald-700' },
  expiring_soon: { label: '90天内临期', color: 'text-amber-700' },
  expired: { label: '许可证已超期', color: 'text-rose-600' },
  pending_install: { label: '已获批待装机绑定', color: 'text-blue-700' }
};

function escapeCsvCell(val: unknown): string {
  const s = String(val ?? '');
  const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
  return `"${safe.replace(/"/g, '""')}"`;
}

export const LargeDevicePermitsPanel: React.FC<LargeDevicePermitsPanelProps> = ({
  equipmentList,
  onShowToast
}) => {
  const [permits, setPermits] = useState<LargeDeviceAllocationPermit[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [levelFilter, setLevelFilter] = useState<'all' | AllocationPermitLevel>('all');
  const [keyword, setKeyword] = useState<string>('');

  // 新增配置证弹窗
  const [isAddOpen, setIsAddOpen] = useState<boolean>(false);
  const [saving, setSaving] = useState<boolean>(false);
  const [formLevel, setFormLevel] = useState<AllocationPermitLevel>('class_b');
  const [formPermitNo, setFormPermitNo] = useState<string>('');
  const [formCategory, setFormCategory] = useState<string>('64排及以上X线计算机断层扫描仪(CT)');
  const [formAuthority, setFormAuthority] = useState<string>('山东省卫生健康委员会');
  const [formEqId, setFormEqId] = useState<string>('');
  const [formEqName, setFormEqName] = useState<string>('');
  const [formModel, setFormModel] = useState<string>('');
  const [formDept, setFormDept] = useState<string>('医学影像科');
  const [formIssueDate, setFormIssueDate] = useState<string>(() => new Date().toISOString().slice(0, 10));
  const [formValidUntil, setFormValidUntil] = useState<string>(() => {
    const d = new Date();
    d.setFullYear(d.getFullYear() + 10);
    return d.toISOString().slice(0, 10);
  });
  const [formInstallDeadline, setFormInstallDeadline] = useState<string>('');
  const [formNotes, setFormNotes] = useState<string>('');

  const fetchPermits = useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const res = await fetch('/api/enterprise/large-device-permits');
      const json = await res.json();
      if (!res.ok || !json?.success) throw new Error(json?.error || '读取大型医用设备配置许可证失败');
      setPermits(json.data || []);
    } catch (err: any) {
      setErrorMsg(err?.message || '读取大型医用设备配置许可证失败');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void fetchPermits();
  }, [fetchPermits]);

  const largeDevices = useMemo(
    () =>
      equipmentList
        .filter(e => e.status !== '停用/报废')
        .sort((a, b) => (Number(b.purchasePrice) || 0) - (Number(a.purchasePrice) || 0))
        .slice(0, 60),
    [equipmentList]
  );

  const filteredPermits = useMemo(() => {
    const q = keyword.trim().toLowerCase();
    return permits.filter(p => {
      if (levelFilter !== 'all' && p.permitLevel !== levelFilter) return false;
      if (q) {
        const hay = `${p.permitNo} ${p.deviceCategory} ${p.equipmentName} ${p.department} ${p.approvalAuthority}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [permits, levelFilter, keyword]);

  const kpis = useMemo(() => {
    const classA = permits.filter(p => p.permitLevel === 'class_a').length;
    const classB = permits.filter(p => p.permitLevel === 'class_b').length;
    const bound = permits.filter(p => Boolean(p.equipmentId)).length;
    const alertCnt = permits.filter(p => p.status === 'expiring_soon' || p.status === 'expired').length;
    return { classA, classB, bound, alertCnt };
  }, [permits]);

  const handleCreatePermit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!formPermitNo.trim() || !formCategory.trim() || !formEqName.trim()) {
      onShowToast?.('请填写许可证号、品目类别与设备名称', 'warning');
      return;
    }
    setSaving(true);
    try {
      const res = await fetch('/api/enterprise/large-device-permits', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          permitLevel: formLevel,
          permitNo: formPermitNo.trim(),
          deviceCategory: formCategory.trim(),
          approvalAuthority: formAuthority.trim(),
          equipmentId: formEqId || undefined,
          equipmentName: formEqName.trim(),
          model: formModel.trim() || undefined,
          department: formDept.trim() || '医学影像科',
          issueDate: formIssueDate,
          validUntil: formValidUntil,
          installDeadline: formInstallDeadline || undefined,
          notes: formNotes.trim() || undefined
        })
      });
      const json = await res.json();
      if (!res.ok || !json?.success) throw new Error(json?.error || '登记配置许可证失败');
      setIsAddOpen(false);
      setFormPermitNo('');
      setFormEqId('');
      setFormEqName('');
      setFormModel('');
      setFormNotes('');
      onShowToast?.(`已登记大型医用设备配置许可证 ${json.data?.permitNo || ''}`, 'success');
      await fetchPermits();
    } catch (err: any) {
      onShowToast?.(err?.message || '登记配置许可证失败', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleExportCsv = () => {
    const headers = [
      '配置级别',
      '配置许可证编号',
      '大型医用设备品目类别',
      '审批发证机关',
      '绑定设备名称',
      '型号',
      '使用科室',
      '发证日期',
      '有效期至',
      '持证状态',
      '备注'
    ];
    const rows = filteredPermits.map(p => [
      p.permitLevel === 'class_a' ? '甲类大型医用设备' : '乙类大型医用设备',
      p.permitNo,
      p.deviceCategory,
      p.approvalAuthority,
      p.equipmentName,
      p.model || '',
      p.department,
      p.issueDate,
      p.validUntil,
      STATUS_META[p.status].label,
      p.notes || ''
    ]);
    const csv = '\uFEFF' + [headers, ...rows].map(r => r.map(escapeCsvCell).join(',')).join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `甲乙类大型医用设备配置许可证台账_${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="p-4 space-y-4">
      {/* 4 项扁平 KPI */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="bg-white rounded-xl border border-slate-200 p-3.5">
          <div className="text-[11px] text-slate-500">甲类配置许可证（国家卫健委）</div>
          <div className="mt-1 text-xl font-bold font-mono tabular-nums text-slate-900">{kpis.classA}</div>
        </div>
        <div className="bg-white rounded-xl border border-slate-200 p-3.5">
          <div className="text-[11px] text-slate-500">乙类配置许可证（省级卫健委）</div>
          <div className="mt-1 text-xl font-bold font-mono tabular-nums text-blue-700">{kpis.classB}</div>
        </div>
        <div className="bg-white rounded-xl border border-slate-200 p-3.5">
          <div className="text-[11px] text-slate-500">已绑机合规投用</div>
          <div className="mt-1 text-xl font-bold font-mono tabular-nums text-emerald-700">{kpis.bound}</div>
        </div>
        <div className="bg-white rounded-xl border border-slate-200 p-3.5">
          <div className="text-[11px] text-slate-500">90天内临期 / 超期告警</div>
          <div className={`mt-1 text-xl font-bold font-mono tabular-nums ${kpis.alertCnt > 0 ? 'text-rose-600' : 'text-emerald-700'}`}>
            {kpis.alertCnt}
          </div>
        </div>
      </div>

      {/* 操作条 */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <select
            value={levelFilter}
            onChange={e => setLevelFilter(e.target.value as any)}
            className="px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg bg-white text-slate-700"
          >
            <option value="all">全部级别 (甲类+乙类)</option>
            <option value="class_a">仅甲类大型设备</option>
            <option value="class_b">仅乙类大型设备</option>
          </select>
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={keyword}
              onChange={e => setKeyword(e.target.value)}
              placeholder="搜索配置证号/品目/绑定设备..."
              className="pl-8 pr-3 py-1.5 text-xs border border-slate-300 rounded-lg w-60 bg-white"
            />
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => void fetchPermits()}
            className="px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-white hover:bg-slate-50 border border-slate-300 rounded-lg inline-flex items-center gap-1 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            刷新
          </button>
          <button
            type="button"
            onClick={handleExportCsv}
            className="px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-white hover:bg-slate-50 border border-slate-300 rounded-lg inline-flex items-center gap-1 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            导出卫健迎检表
          </button>
          <button
            type="button"
            onClick={() => setIsAddOpen(true)}
            className="px-3 py-1.5 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg inline-flex items-center gap-1.5 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            登记甲/乙类配置许可证
          </button>
        </div>
      </div>

      {errorMsg && (
        <div className="p-3 rounded-lg bg-rose-50 border border-rose-200 text-xs text-rose-700">{errorMsg}</div>
      )}

      {/* 台账表 */}
      <div className="bg-white rounded-xl border border-slate-200 overflow-x-auto">
        <table className="w-full text-left border-collapse text-xs">
          <thead>
            <tr className="border-b border-slate-200 bg-slate-50 text-slate-600">
              <th className="py-2.5 px-3 font-semibold">级别 / 配置许可证编号</th>
              <th className="py-2.5 px-3 font-semibold">大型设备品目与发证机关</th>
              <th className="py-2.5 px-3 font-semibold">绑定在用设备与科室</th>
              <th className="py-2.5 px-3 font-semibold">发证日期 / 有效期至</th>
              <th className="py-2.5 px-3 font-semibold">合规状态</th>
              <th className="py-2.5 px-3 font-semibold">备注</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {loading && permits.length === 0 ? (
              <tr>
                <td colSpan={6} className="py-10 text-center text-slate-400">
                  正在加载甲/乙类大型医用设备配置许可证...
                </td>
              </tr>
            ) : filteredPermits.length === 0 ? (
              <tr>
                <td colSpan={6} className="py-10 text-center text-slate-400">
                  暂无符合条件的配置许可证记录。
                </td>
              </tr>
            ) : (
              filteredPermits.map(p => (
                <tr key={p.id} className="hover:bg-slate-50/70 align-top">
                  <td className="py-3 px-3 whitespace-nowrap">
                    <div className={`font-semibold ${p.permitLevel === 'class_a' ? 'text-rose-700' : 'text-blue-700'}`}>
                      {p.permitLevel === 'class_a' ? '甲类配置许可证' : '乙类配置许可证'}
                    </div>
                    <div className="font-mono text-slate-900 font-semibold mt-0.5">{p.permitNo}</div>
                  </td>
                  <td className="py-3 px-3">
                    <div className="font-medium text-slate-900">{p.deviceCategory}</div>
                    <div className="text-[11px] text-slate-500 mt-0.5">{p.approvalAuthority}</div>
                  </td>
                  <td className="py-3 px-3">
                    <div className="font-semibold text-slate-900">{p.equipmentName}</div>
                    <div className="text-[11px] text-slate-500 mt-0.5">
                      {p.department}
                      {p.model ? ` · ${p.model}` : ''}
                      {p.equipmentId ? ` · 资产ID ${p.equipmentId}` : ' · 尚未绑定实机'}
                    </div>
                  </td>
                  <td className="py-3 px-3 font-mono tabular-nums whitespace-nowrap text-slate-700">
                    <div>发证：{p.issueDate}</div>
                    <div className="text-slate-900 font-semibold mt-0.5">有效至：{p.validUntil}</div>
                  </td>
                  <td className="py-3 px-3 whitespace-nowrap">
                    <span className={`inline-flex items-center gap-1 font-semibold ${STATUS_META[p.status].color}`}>
                      {p.status === 'valid' ? (
                        <ShieldCheck className="w-3.5 h-3.5" />
                      ) : (
                        <AlertTriangle className="w-3.5 h-3.5" />
                      )}
                      {STATUS_META[p.status].label}
                    </span>
                  </td>
                  <td className="py-3 px-3 text-slate-500 max-w-xs">{p.notes || '—'}</td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {/* 登记配置许可证弹窗 */}
      {isAddOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-xl border border-slate-200 max-w-lg w-full p-6 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="text-base font-bold text-slate-900">登记甲/乙类大型医用设备配置许可证</h3>
              <button
                type="button"
                onClick={() => setIsAddOpen(false)}
                className="text-slate-400 hover:text-slate-600 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleCreatePermit} className="space-y-3 text-xs">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-medium text-slate-700 mb-1">配置管理级别</label>
                  <select
                    value={formLevel}
                    onChange={e => {
                      const lv = e.target.value as AllocationPermitLevel;
                      setFormLevel(lv);
                      setFormAuthority(lv === 'class_a' ? '国家卫生健康委员会' : '山东省卫生健康委员会');
                    }}
                    className="w-full p-2 border border-slate-300 rounded-lg bg-white"
                  >
                    <option value="class_b">乙类大型医用设备（省级卫健委审批）</option>
                    <option value="class_a">甲类大型医用设备（国家卫健委审批）</option>
                  </select>
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">配置许可证编号</label>
                  <input
                    type="text"
                    required
                    value={formPermitNo}
                    onChange={e => setFormPermitNo(e.target.value)}
                    placeholder="如：鲁卫乙配证〔2026〕第018号"
                    className="w-full p-2 border border-slate-300 rounded-lg font-mono"
                  />
                </div>
              </div>

              <div>
                <label className="block font-medium text-slate-700 mb-1">大型医用设备品目类别</label>
                <input
                  type="text"
                  required
                  value={formCategory}
                  onChange={e => setFormCategory(e.target.value)}
                  placeholder="如：64排及以上CT / 1.5T及以上MR / 直线加速器 / 手术机器人"
                  className="w-full p-2 border border-slate-300 rounded-lg"
                />
              </div>

              <div>
                <label className="block font-medium text-slate-700 mb-1">审批发证机关</label>
                <input
                  type="text"
                  required
                  value={formAuthority}
                  onChange={e => setFormAuthority(e.target.value)}
                  className="w-full p-2 border border-slate-300 rounded-lg"
                />
              </div>

              <div>
                <label className="block font-medium text-slate-700 mb-1">关联院内大型设备台账（选填，未装机可留空）</label>
                <select
                  value={formEqId}
                  onChange={e => {
                    const id = e.target.value;
                    setFormEqId(id);
                    const eq = largeDevices.find(x => x.id === id);
                    if (eq) {
                      setFormEqName(eq.name);
                      setFormModel(eq.model || '');
                      setFormDept(eq.department || '医学影像科');
                    }
                  }}
                  className="w-full p-2 border border-slate-300 rounded-lg bg-white"
                >
                  <option value="">-- 暂不绑定（获批待装机） --</option>
                  {largeDevices.map(eq => (
                    <option key={eq.id} value={eq.id}>
                      {eq.name} ({eq.model || '-'}) · {eq.department} · ¥{(eq.purchasePrice || 0).toLocaleString()}
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-medium text-slate-700 mb-1">拟配/在用设备名称</label>
                  <input
                    type="text"
                    required
                    value={formEqName}
                    onChange={e => setFormEqName(e.target.value)}
                    className="w-full p-2 border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">使用科室</label>
                  <input
                    type="text"
                    required
                    value={formDept}
                    onChange={e => setFormDept(e.target.value)}
                    className="w-full p-2 border border-slate-300 rounded-lg"
                  />
                </div>
              </div>

              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block font-medium text-slate-700 mb-1">发证日期</label>
                  <input
                    type="date"
                    required
                    value={formIssueDate}
                    onChange={e => setFormIssueDate(e.target.value)}
                    className="w-full p-2 border border-slate-300 rounded-lg font-mono"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">有效期至</label>
                  <input
                    type="date"
                    required
                    value={formValidUntil}
                    onChange={e => setFormValidUntil(e.target.value)}
                    className="w-full p-2 border border-slate-300 rounded-lg font-mono"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">最晚装机期限</label>
                  <input
                    type="date"
                    value={formInstallDeadline}
                    onChange={e => setFormInstallDeadline(e.target.value)}
                    className="w-full p-2 border border-slate-300 rounded-lg font-mono"
                  />
                </div>
              </div>

              <div>
                <label className="block font-medium text-slate-700 mb-1">备注说明</label>
                <input
                  type="text"
                  value={formNotes}
                  onChange={e => setFormNotes(e.target.value)}
                  placeholder="如：含辐射安全许可证联动核验"
                  className="w-full p-2 border border-slate-300 rounded-lg"
                />
              </div>

              <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setIsAddOpen(false)}
                  className="px-3.5 py-2 text-xs font-medium text-slate-600 bg-white border border-slate-300 rounded-lg cursor-pointer"
                >
                  取消
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-4 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg disabled:opacity-50 cursor-pointer"
                >
                  {saving ? '保存中...' : '确认登记配置证'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
