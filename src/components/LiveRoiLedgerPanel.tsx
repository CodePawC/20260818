import React, { useState, useEffect, useMemo, useCallback } from 'react';
import {
  RefreshCw,
  Download,
  Edit3,
  X,
  FileSpreadsheet,
  Search
} from 'lucide-react';
import type { LiveRoiLedgerRow } from '../types/enterpriseExtensionTypes';

function escapeCsvCell(val: unknown): string {
  const s = String(val ?? '');
  const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
  return `"${safe.replace(/"/g, '""')}"`;
}

function formatWan(val: number): string {
  return `${((Number(val) || 0) / 10000).toLocaleString('zh-CN', {
    minimumFractionDigits: 1,
    maximumFractionDigits: 1
  })} 万`;
}

export const LiveRoiLedgerPanel: React.FC = () => {
  const [month, setMonth] = useState<string>(() => new Date().toISOString().slice(0, 7));
  const [minPrice, setMinPrice] = useState<number>(100000);
  const [keyword, setKeyword] = useState<string>('');

  const [rows, setRows] = useState<LiveRoiLedgerRow[]>([]);
  const [totals, setTotals] = useState({
    deviceCount: 0,
    enteredCount: 0,
    assetValue: 0,
    totalExams: 0,
    grossRevenue: 0,
    monthlyDepreciation: 0,
    monthlyRepairAndParts: 0,
    monthlyMaintContractShare: 0,
    totalMonthlyCost: 0,
    monthlyNetProfit: 0
  });
  const [loading, setLoading] = useState<boolean>(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // 月度 HIS/PACS 实绩录入弹窗
  const [editingRow, setEditingRow] = useState<LiveRoiLedgerRow | null>(null);
  const [formExams, setFormExams] = useState<string>('');
  const [formGross, setFormGross] = useState<string>('');
  const [formConsumable, setFormConsumable] = useState<string>('');
  const [formHours, setFormHours] = useState<string>('');
  const [formRemark, setFormRemark] = useState<string>('');
  const [saving, setSaving] = useState<boolean>(false);

  const fetchLedger = useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const res = await fetch(`/api/enterprise/roi-ledger?month=${encodeURIComponent(month)}&minPrice=${minPrice}`);
      const json = await res.json();
      if (!res.ok || !json?.success) throw new Error(json?.error || '读取单机效益实绩核算台账失败');
      setRows(json.data?.rows || []);
      if (json.data?.totals) setTotals(json.data.totals);
    } catch (err: any) {
      setErrorMsg(err?.message || '读取单机效益实绩核算台账失败');
    } finally {
      setLoading(false);
    }
  }, [month, minPrice]);

  useEffect(() => {
    void fetchLedger();
  }, [fetchLedger]);

  const filteredRows = useMemo(() => {
    const q = keyword.trim().toLowerCase();
    if (!q) return rows;
    return rows.filter(r =>
      `${r.assetNo} ${r.equipmentName} ${r.model} ${r.department} ${r.permitNo || ''}`.toLowerCase().includes(q)
    );
  }, [rows, keyword]);

  const openEditModal = (r: LiveRoiLedgerRow) => {
    setEditingRow(r);
    setFormExams(String(r.examCount));
    setFormGross(String(r.grossRevenue));
    setFormConsumable(String(r.consumableCost));
    setFormHours(String(r.operatingHours));
    setFormRemark('');
  };

  const handleSaveRevenue = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingRow) return;
    setSaving(true);
    try {
      const res = await fetch('/api/enterprise/roi-revenue', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          equipmentId: editingRow.equipmentId,
          month,
          examCount: Number(formExams) || 0,
          grossRevenue: Number(formGross) || 0,
          consumableCost: Number(formConsumable) || 0,
          operatingHours: Number(formHours) || 0,
          remark: formRemark.trim() || undefined
        })
      });
      const json = await res.json();
      if (!res.ok || !json?.success) throw new Error(json?.error || '保存实绩数据失败');
      setEditingRow(null);
      setNotice(`已保存 ${editingRow.equipmentName} ${month} 月 HIS/PACS 实绩并实时重算单机净收益`);
      setTimeout(() => setNotice(null), 4000);
      await fetchLedger();
    } catch (err: any) {
      setErrorMsg(err?.message || '保存实绩数据失败');
    } finally {
      setSaving(false);
    }
  };

  const exportFinanceAssetAnnualCsv = () => {
    const headers = [
      '核算期间',
      '资产编号',
      '医疗设备名称',
      '规格型号',
      '使用科室',
      '启用日期',
      '资产原值(元)',
      '折旧年限(年)',
      '本月计提折旧(元)',
      '本月维修与备件实耗(元)',
      '在保维保合同月摊销(元)',
      '本月专机耗材成本(元)',
      '本月运行总成本(元)',
      '本月毛收入(元)',
      '本月净收益(元)',
      '数据来源口径'
    ];
    const dataRows = filteredRows.map(r => [
      r.month,
      r.assetNo,
      r.equipmentName,
      r.model,
      r.department,
      r.enableDate,
      r.purchasePrice,
      r.depreciationYears,
      r.monthlyDepreciation,
      r.monthlyRepairAndParts,
      r.monthlyMaintContractShare,
      r.consumableCost,
      r.totalMonthlyCost,
      r.grossRevenue,
      r.monthlyNetProfit,
      r.hasManualRevenueEntry ? 'HIS/PACS实绩已核对' : '基准测算参考值'
    ]);
    const csv = '\uFEFF' + [headers, ...dataRows].map(r => r.map(escapeCsvCell).join(',')).join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `财政国资医疗设备效益与折旧年报_${month}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const exportHealthCommissionLargeQuarterlyCsv = () => {
    const largeOnly = filteredRows.filter(r => r.purchasePrice >= 500000);
    const targetList = largeOnly.length > 0 ? largeOnly : filteredRows;
    const headers = [
      '统计月份',
      '大型设备配置许可证号',
      '资产编号',
      '大型医用设备名称',
      '规格型号',
      '配置科室',
      '购置原值(万元)',
      '本月检查/治疗人次',
      '本月有效开机时长(小时)',
      '本月检查毛收入(万元)',
      '本月折旧+维保总成本(万元)',
      '年化投资回报率ROI(%)',
      '动态投资回收期(年)'
    ];
    const dataRows = targetList.map(r => [
      r.month,
      r.permitNo || '免证/待登记',
      r.assetNo,
      r.equipmentName,
      r.model,
      r.department,
      (r.purchasePrice / 10000).toFixed(2),
      r.examCount,
      r.operatingHours,
      (r.grossRevenue / 10000).toFixed(2),
      (r.totalMonthlyCost / 10000).toFixed(2),
      r.annualizedRoiPct,
      r.paybackYears ?? '未盈利'
    ]);
    const csv = '\uFEFF' + [headers, ...dataRows].map(r => r.map(escapeCsvCell).join(',')).join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `卫健大型医用设备使用效益季报_${month}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-4">
      {/* 5 项实绩核算 KPI */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
        <div className="bg-white rounded-xl border border-slate-200 p-4">
          <div className="text-[11px] text-slate-500">纳入实绩核算原值</div>
          <div className="mt-1 text-xl font-bold font-mono tabular-nums text-slate-900">
            ¥{formatWan(totals.assetValue)}
          </div>
          <div className="mt-0.5 text-[11px] text-slate-400 font-mono">
            共 {totals.deviceCount} 台（已录实绩 {totals.enteredCount} 台）
          </div>
        </div>
        <div className="bg-white rounded-xl border border-slate-200 p-4">
          <div className="text-[11px] text-slate-500">本月临床毛收入</div>
          <div className="mt-1 text-xl font-bold font-mono tabular-nums text-emerald-700">
            ¥{formatWan(totals.grossRevenue)}
          </div>
          <div className="mt-0.5 text-[11px] text-slate-400 font-mono">
            累计服务 {totals.totalExams.toLocaleString()} 人次
          </div>
        </div>
        <div className="bg-white rounded-xl border border-slate-200 p-4">
          <div className="text-[11px] text-slate-500">真实月度折旧总额</div>
          <div className="mt-1 text-xl font-bold font-mono tabular-nums text-slate-900">
            ¥{formatWan(totals.monthlyDepreciation)}
          </div>
          <div className="mt-0.5 text-[11px] text-slate-400">直连固定资产折旧年限与封存状态</div>
        </div>
        <div className="bg-white rounded-xl border border-slate-200 p-4">
          <div className="text-[11px] text-slate-500">维保实耗与合同月摊</div>
          <div className="mt-1 text-xl font-bold font-mono tabular-nums text-amber-700">
            ¥{((totals.monthlyRepairAndParts + totals.monthlyMaintContractShare) / 10000).toFixed(2)} 万
          </div>
          <div className="mt-0.5 text-[11px] text-slate-400 font-mono">
            维修备件 ¥{totals.monthlyRepairAndParts.toLocaleString()} · 合同月摊 ¥
            {Math.round(totals.monthlyMaintContractShare).toLocaleString()}
          </div>
        </div>
        <div className="bg-white rounded-xl border border-slate-200 p-4">
          <div className="text-[11px] text-slate-500">本月单机净收益合计</div>
          <div
            className={`mt-1 text-xl font-bold font-mono tabular-nums ${
              totals.monthlyNetProfit >= 0 ? 'text-blue-700' : 'text-rose-600'
            }`}
          >
            ¥{formatWan(totals.monthlyNetProfit)}
          </div>
          <div className="mt-0.5 text-[11px] text-slate-400">毛收入 − 折旧 − 维修备件 − 维保 − 专耗</div>
        </div>
      </div>

      {/* 筛选与国资/卫健监管报表一键导出栏 */}
      <div className="bg-white rounded-xl border border-slate-200 p-3 flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <input
            type="month"
            value={month}
            onChange={e => setMonth(e.target.value)}
            className="px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg font-mono bg-white"
          />
          <select
            value={minPrice}
            onChange={e => setMinPrice(Number(e.target.value))}
            className="px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg bg-white text-slate-700"
          >
            <option value={500000}>仅 ≥50万 大型医用设备</option>
            <option value={100000}>≥10万 重点诊疗设备</option>
            <option value={0}>全部在用医疗设备</option>
          </select>
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={keyword}
              onChange={e => setKeyword(e.target.value)}
              placeholder="搜索设备名/资产号/科室/配置证..."
              className="pl-8 pr-3 py-1.5 text-xs border border-slate-300 rounded-lg w-56"
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void fetchLedger()}
            className="px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-white hover:bg-slate-50 border border-slate-300 rounded-lg inline-flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            刷新重算
          </button>
          <button
            type="button"
            onClick={exportFinanceAssetAnnualCsv}
            className="px-3 py-1.5 text-xs font-semibold text-slate-800 bg-white hover:bg-slate-50 border border-slate-300 rounded-lg inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <FileSpreadsheet className="w-3.5 h-3.5 text-blue-600" />
            导出《财政国资医疗设备年报》
          </button>
          <button
            type="button"
            onClick={exportHealthCommissionLargeQuarterlyCsv}
            className="px-3 py-1.5 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            导出《卫健大型设备使用效益季报》
          </button>
        </div>
      </div>

      {notice && (
        <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-xs text-emerald-800 font-medium">
          {notice}
        </div>
      )}
      {errorMsg && (
        <div className="p-3 rounded-lg bg-rose-50 border border-rose-200 text-xs text-rose-700">
          {errorMsg}
        </div>
      )}

      {/* 单机实绩明细表 */}
      <div className="bg-white rounded-xl border border-slate-200 overflow-x-auto">
        <table className="w-full text-left border-collapse text-xs">
          <thead>
            <tr className="border-b border-slate-200 bg-slate-50 text-slate-600">
              <th className="py-2.5 px-3 font-semibold">设备信息 / 科室</th>
              <th className="py-2.5 px-3 font-semibold text-right">资产原值</th>
              <th className="py-2.5 px-3 font-semibold text-right">本月人次 / 毛收入</th>
              <th className="py-2.5 px-3 font-semibold text-right">真实月折旧</th>
              <th className="py-2.5 px-3 font-semibold text-right">维修备件 + 维保月摊</th>
              <th className="py-2.5 px-3 font-semibold text-right">本月净收益 / 年化 ROI</th>
              <th className="py-2.5 px-3 font-semibold text-right">操作</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {loading && rows.length === 0 ? (
              <tr>
                <td colSpan={7} className="py-10 text-center text-slate-400">
                  正在直连月度折旧、维修备件实耗与维保合同核算单机效益...
                </td>
              </tr>
            ) : filteredRows.length === 0 ? (
              <tr>
                <td colSpan={7} className="py-10 text-center text-slate-400">
                  当前筛选条件下暂无纳入核算的在用设备。
                </td>
              </tr>
            ) : (
              filteredRows.map(r => (
                <tr key={r.equipmentId} className="hover:bg-slate-50/70 align-top">
                  <td className="py-3 px-3">
                    <div className="font-semibold text-slate-900">{r.equipmentName}</div>
                    <div className="text-[11px] text-slate-500 mt-0.5 font-mono">
                      {r.department} · {r.assetNo} · {r.model}
                    </div>
                    {r.permitNo && (
                      <div className="text-[11px] text-blue-700 font-mono mt-0.5">配置证：{r.permitNo}</div>
                    )}
                  </td>
                  <td className="py-3 px-3 text-right font-mono tabular-nums whitespace-nowrap">
                    <div className="font-semibold text-slate-900">¥{r.purchasePrice.toLocaleString('zh-CN')}</div>
                    <div className="text-[11px] text-slate-400">{r.depreciationYears} 年折旧</div>
                  </td>
                  <td className="py-3 px-3 text-right font-mono tabular-nums whitespace-nowrap">
                    <div className="font-semibold text-emerald-700">¥{r.grossRevenue.toLocaleString('zh-CN')}</div>
                    <div className="text-[11px] text-slate-500">
                      {r.examCount.toLocaleString()} 人次 · {r.operatingHours}h
                    </div>
                    <div className={`text-[10px] mt-0.5 ${r.hasManualRevenueEntry ? 'text-emerald-700 font-medium' : 'text-slate-400'}`}>
                      {r.hasManualRevenueEntry ? '已录入 HIS/PACS 实绩' : '基准测算值'}
                    </div>
                  </td>
                  <td className="py-3 px-3 text-right font-mono tabular-nums whitespace-nowrap text-slate-800">
                    ¥{r.monthlyDepreciation.toLocaleString('zh-CN')}
                  </td>
                  <td className="py-3 px-3 text-right font-mono tabular-nums whitespace-nowrap">
                    <div className="text-slate-900">
                      ¥{(r.monthlyRepairAndParts + r.monthlyMaintContractShare).toLocaleString('zh-CN')}
                    </div>
                    <div className="text-[11px] text-slate-400">
                      工单 ¥{r.monthlyRepairAndParts.toLocaleString()} / 维保 ¥{r.monthlyMaintContractShare.toLocaleString()}
                    </div>
                    <div className="text-[11px] text-slate-400">专耗 ¥{r.consumableCost.toLocaleString()}</div>
                  </td>
                  <td className="py-3 px-3 text-right font-mono tabular-nums whitespace-nowrap">
                    <div className={`font-bold ${r.monthlyNetProfit >= 0 ? 'text-blue-700' : 'text-rose-600'}`}>
                      ¥{r.monthlyNetProfit.toLocaleString('zh-CN')}
                    </div>
                    <div className="text-[11px] text-slate-600 mt-0.5">
                      年化 ROI {r.annualizedRoiPct}% · 回收 {r.paybackYears ? `${r.paybackYears}年` : '—'}
                    </div>
                  </td>
                  <td className="py-3 px-3 text-right whitespace-nowrap">
                    <button
                      type="button"
                      onClick={() => openEditModal(r)}
                      className="px-2.5 py-1 text-xs font-medium text-blue-700 hover:bg-blue-50 border border-blue-200 rounded inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Edit3 className="w-3 h-3" />
                      录入本月实绩
                    </button>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {/* 录入单机月度 HIS/PACS 实绩弹窗 */}
      {editingRow && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-xl border border-slate-200 max-w-md w-full p-6 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="text-base font-bold text-slate-900">录入 {month} 单机临床实绩</h3>
              <button
                type="button"
                onClick={() => setEditingRow(null)}
                className="text-slate-400 hover:text-slate-600 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-3 rounded-lg bg-slate-50 border border-slate-200 text-xs space-y-1">
              <div className="font-semibold text-slate-900">
                {editingRow.equipmentName} ({editingRow.department})
              </div>
              <div className="text-slate-500 font-mono">
                当月真实折旧 ¥{editingRow.monthlyDepreciation.toLocaleString()} · 维修备件 ¥
                {editingRow.monthlyRepairAndParts.toLocaleString()} · 维保月摊 ¥
                {editingRow.monthlyMaintContractShare.toLocaleString()}
              </div>
            </div>
            <form onSubmit={handleSaveRevenue} className="space-y-3 text-xs">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-medium text-slate-700 mb-1">本月检查/治疗人次</label>
                  <input
                    type="number"
                    required
                    min={0}
                    value={formExams}
                    onChange={e => setFormExams(e.target.value)}
                    className="w-full p-2 border border-slate-300 rounded-lg font-mono"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">本月有效开机时长 (小时)</label>
                  <input
                    type="number"
                    required
                    min={0}
                    step="0.5"
                    value={formHours}
                    onChange={e => setFormHours(e.target.value)}
                    className="w-full p-2 border border-slate-300 rounded-lg font-mono"
                  />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-medium text-slate-700 mb-1">HIS/PACS 本月毛收入 (元)</label>
                  <input
                    type="number"
                    required
                    min={0}
                    step="0.01"
                    value={formGross}
                    onChange={e => setFormGross(e.target.value)}
                    className="w-full p-2 border border-slate-300 rounded-lg font-mono font-semibold"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">本月专机耗材成本 (元)</label>
                  <input
                    type="number"
                    required
                    min={0}
                    step="0.01"
                    value={formConsumable}
                    onChange={e => setFormConsumable(e.target.value)}
                    className="w-full p-2 border border-slate-300 rounded-lg font-mono"
                  />
                </div>
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">核对备注（选填）</label>
                <input
                  type="text"
                  value={formRemark}
                  onChange={e => setFormRemark(e.target.value)}
                  placeholder="如：已与财务科及 PACS 统计月报核对一致"
                  className="w-full p-2 border border-slate-300 rounded-lg"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setEditingRow(null)}
                  className="px-3.5 py-2 text-xs font-medium text-slate-600 bg-white border border-slate-300 rounded-lg cursor-pointer"
                >
                  取消
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-4 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg disabled:opacity-50 cursor-pointer"
                >
                  {saving ? '保存中...' : '保存实绩并重算'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
