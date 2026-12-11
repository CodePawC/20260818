import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Building2,
  CheckCircle2,
  Download,
  RefreshCw,
  Search
} from 'lucide-react';

export interface DepreciationLineItem {
  equipmentId: string;
  assetNo: string;
  equipmentName: string;
  model: string;
  department: string;
  gbCategoryCode: string;
  gbCategoryName: string;
  fundingSource: string;
  enableDate: string;
  originalValue: number;
  depreciationYears: number;
  totalMonths: number;
  elapsedMonths: number;
  monthlyDepreciation: number;
  accumulatedDepreciation: number;
  netBookValue: number;
  isFullyDepreciated: boolean;
  isSealed?: boolean;
  voucherNo: string;
  inboundStatus: string;
  financeAssetCardNo: string;
  financeVoucherNo: string;
  financeCardReconciled: boolean;
}

export interface DepreciationDepartmentBreakdown {
  department: string;
  assetCount: number;
  reconciledCount: number;
  originalValue: number;
  monthlyDepreciation: number;
  accumulatedDepreciation: number;
  netBookValue: number;
}

export interface DepreciationLedgerResponse {
  month: string;
  totals: {
    assetCount: number;
    reconciledCount: number;
    unreconciledCount: number;
    reconciledRatePct: number;
    fullyDepreciatedCount: number;
    originalValue: number;
    monthlyDepreciation: number;
    accumulatedDepreciation: number;
    netBookValue: number;
  };
  byDepartment: DepreciationDepartmentBreakdown[];
  byFundingSource: Array<{
    fundingSource: string;
    assetCount: number;
    originalValue: number;
    monthlyDepreciation: number;
    netBookValue: number;
  }>;
  items: DepreciationLineItem[];
}

const csvCell = (val: unknown): string => {
  const raw = String(val ?? '').replace(/\r?\n/g, ' ');
  const safe = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  return `"${safe.replace(/"/g, '""')}"`;
};

const formatYuan = (n: number) =>
  `¥${(Number(n) || 0).toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

export const FixedAssetDepreciationPanel: React.FC = () => {
  const [month, setMonth] = useState<string>(() => new Date().toISOString().slice(0, 7));
  const [departmentFilter, setDepartmentFilter] = useState<string>('all');
  const [reconcileFilter, setReconcileFilter] = useState<'all' | 'reconciled' | 'unreconciled' | 'sealed'>('all');
  const [keyword, setKeyword] = useState<string>('');
  const [viewTab, setViewTab] = useState<'items' | 'departments'>('items');

  const [data, setData] = useState<DepreciationLedgerResponse | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);

  const fetchLedger = useCallback(async (targetMonth: string) => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(
        `/api/fixed-asset-inbound/depreciation-ledger?month=${encodeURIComponent(targetMonth)}`
      );
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json.error || '加载固定资产月度折旧台账失败');
      }
      setData(json.data);
    } catch (e: any) {
      setError(e?.message || '无法加载折旧计提数据');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void fetchLedger(month);
  }, [fetchLedger, month]);

  const departments = useMemo(() => {
    if (!data) return [];
    return data.byDepartment.map(d => d.department);
  }, [data]);

  const sealedCount = useMemo(() => {
    if (!data) return 0;
    return data.items.filter(it => Boolean(it.isSealed)).length;
  }, [data]);

  const filteredItems = useMemo(() => {
    if (!data) return [];
    const kw = keyword.trim().toLowerCase();
    return data.items.filter(it => {
      if (departmentFilter !== 'all' && it.department !== departmentFilter) return false;
      if (reconcileFilter === 'reconciled' && !it.financeCardReconciled) return false;
      if (reconcileFilter === 'unreconciled' && it.financeCardReconciled) return false;
      if (reconcileFilter === 'sealed' && !it.isSealed) return false;
      if (!kw) return true;
      return (
        it.equipmentName.toLowerCase().includes(kw) ||
        it.assetNo.toLowerCase().includes(kw) ||
        it.department.toLowerCase().includes(kw) ||
        it.financeAssetCardNo.toLowerCase().includes(kw) ||
        it.gbCategoryName.toLowerCase().includes(kw)
      );
    });
  }, [data, departmentFilter, reconcileFilter, keyword]);

  const handleExportCsv = () => {
    if (!data) return;
    const headers = [
      '折旧期间',
      '资产编号',
      '设备名称',
      '规格型号',
      '使用科室',
      '国标分类编码',
      '国标分类名称',
      '资金来源',
      '启用/转固日期',
      '资产原值(元)',
      '折旧年限(年)',
      '已提月数',
      '本月计提折旧(元)',
      '折旧状态',
      '期末累计折旧(元)',
      '期末账面净值(元)',
      '入库单号',
      '财务卡片号',
      '财务入账凭证号',
      '卡片对账状态'
    ];
    const rows = filteredItems.map(it => [
      data.month,
      it.assetNo,
      it.equipmentName,
      it.model,
      it.department,
      it.gbCategoryCode,
      it.gbCategoryName,
      it.fundingSource,
      it.enableDate,
      it.originalValue.toFixed(2),
      it.depreciationYears,
      `${it.elapsedMonths}/${it.totalMonths}`,
      it.monthlyDepreciation.toFixed(2),
      it.isSealed ? '已封存停提折旧' : it.isFullyDepreciated ? '已提足折旧' : '正常计提',
      it.accumulatedDepreciation.toFixed(2),
      it.netBookValue.toFixed(2),
      it.voucherNo || '待生成',
      it.financeAssetCardNo || '未回写',
      it.financeVoucherNo || '',
      it.financeCardReconciled ? '已对账入账' : '待财务建卡对账'
    ]);
    const csv = '\uFEFF' + [headers, ...rows].map(r => r.map(csvCell).join(',')).join('\r\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `固定资产月度折旧计提与财务对账表_${data.month}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  if (loading && !data) {
    return (
      <div className="bg-white border border-slate-200 rounded-md p-8 text-center text-sm text-slate-500">
        <RefreshCw className="w-5 h-5 animate-spin inline-block mr-2 text-blue-600" />
        正在按政府会计准则计算 {month} 月度固定资产折旧台账…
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
          onClick={() => void fetchLedger(month)}
          className="px-3 py-1.5 text-xs font-medium bg-white border border-slate-300 rounded hover:bg-slate-50 whitespace-nowrap shrink-0"
        >
          重新计算
        </button>
      </div>
    );
  }

  if (!data) return null;

  return (
    <div className="space-y-4">
      {/* Controls Bar */}
      <div className="bg-white border border-slate-200 rounded-md p-3.5 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2.5">
          <div className="flex items-center gap-1.5 text-xs">
            <span className="text-slate-600 font-medium whitespace-nowrap">计提期间:</span>
            <input
              type="month"
              value={month}
              onChange={e => setMonth(e.target.value)}
              className="h-8 px-2 border border-slate-300 rounded text-xs tabular-nums"
            />
          </div>

          <select
            value={departmentFilter}
            onChange={e => setDepartmentFilter(e.target.value)}
            className="h-8 px-2.5 text-xs border border-slate-300 rounded bg-white text-slate-800"
          >
            <option value="all">全部科室 ({departments.length})</option>
            {departments.map(d => (
              <option key={d} value={d}>
                {d}
              </option>
            ))}
          </select>

          <select
            value={reconcileFilter}
            onChange={e =>
              setReconcileFilter(e.target.value as 'all' | 'reconciled' | 'unreconciled' | 'sealed')
            }
            className="h-8 px-2.5 text-xs border border-slate-300 rounded bg-white text-slate-800"
          >
            <option value="all">全部对账与折旧状态</option>
            <option value="reconciled">仅看财务已建卡对账</option>
            <option value="unreconciled">仅看待财务建卡对账</option>
            <option value="sealed">仅看已封存停提折旧 ({sealedCount})</option>
          </select>

          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={keyword}
              onChange={e => setKeyword(e.target.value)}
              placeholder="搜索资产号/名称/财务卡片号…"
              className="h-8 pl-8 pr-2.5 text-xs border border-slate-300 rounded w-52"
            />
          </div>
        </div>

        <div className="flex items-center gap-2">
          <div className="inline-flex border border-slate-300 rounded overflow-hidden text-xs">
            <button
              onClick={() => setViewTab('items')}
              className={`px-2.5 h-8 font-medium whitespace-nowrap ${
                viewTab === 'items' ? 'bg-slate-900 text-white' : 'bg-white text-slate-600 hover:bg-slate-50'
              }`}
            >
              逐台折旧明细
            </button>
            <button
              onClick={() => setViewTab('departments')}
              className={`px-2.5 h-8 font-medium whitespace-nowrap ${
                viewTab === 'departments' ? 'bg-slate-900 text-white' : 'bg-white text-slate-600 hover:bg-slate-50'
              }`}
            >
              按科室汇总对账
            </button>
          </div>

          <button
            onClick={handleExportCsv}
            className="h-8 px-3 text-xs font-medium bg-white border border-slate-300 text-slate-700 rounded hover:bg-slate-50 inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
          >
            <Download className="w-3.5 h-3.5" />
            导出月度折旧对账表 CSV
          </button>
        </div>
      </div>

      {/* 4 Financial KPI Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="bg-white border border-slate-200 rounded-md p-3.5">
          <div className="text-xs text-slate-500">在账固定资产原值总额</div>
          <div className="mt-1 text-lg font-semibold text-slate-900 font-mono tabular-nums">
            {formatYuan(data.totals.originalValue)}
          </div>
          <div className="mt-1 text-[11px] text-slate-500 tabular-nums">
            计提范围 {data.totals.assetCount} 台 · 已提足 {data.totals.fullyDepreciatedCount} 台
            {sealedCount > 0 && (
              <span className="text-amber-700 font-medium"> · 封存停提 {sealedCount} 台</span>
            )}
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-md p-3.5">
          <div className="text-xs text-slate-500">{data.month} 本月应提折旧</div>
          <div className="mt-1 text-lg font-semibold text-blue-700 font-mono tabular-nums">
            {formatYuan(data.totals.monthlyDepreciation)}
          </div>
          <div className="mt-1 text-[11px] text-slate-500">
            政府会计制度 · 年限平均法（净残值率 0%）
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-md p-3.5">
          <div className="text-xs text-slate-500">期末累计折旧 / 账面净值</div>
          <div className="mt-1 text-lg font-semibold text-slate-900 font-mono tabular-nums">
            {formatYuan(data.totals.netBookValue)}
          </div>
          <div className="mt-1 text-[11px] text-slate-500 font-mono tabular-nums">
            累计已提 {formatYuan(data.totals.accumulatedDepreciation)}
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-md p-3.5">
          <div className="text-xs text-slate-500">财务卡片号对账率</div>
          <div className="mt-1 text-lg font-semibold text-emerald-700 tabular-nums">
            {data.totals.reconciledRatePct}%
          </div>
          <div className="mt-1 text-[11px] text-slate-500 tabular-nums">
            已回写 {data.totals.reconciledCount} 台 · 待建卡 {data.totals.unreconciledCount} 台
          </div>
        </div>
      </div>

      {/* Funding Source Compact Strip */}
      {data.byFundingSource.length > 0 && (
        <div className="bg-white border border-slate-200 rounded-md p-3 flex flex-wrap items-center gap-x-6 gap-y-2 text-xs">
          <span className="font-semibold text-slate-700">按资金来源归集：</span>
          {data.byFundingSource.map(f => (
            <div key={f.fundingSource} className="flex items-center gap-1.5 tabular-nums">
              <span className="text-slate-600">{f.fundingSource}</span>
              <span className="text-slate-400">({f.assetCount}台)</span>
              <span className="font-mono font-medium text-slate-900">
                本月折旧 {formatYuan(f.monthlyDepreciation)}
              </span>
            </div>
          ))}
        </div>
      )}

      {viewTab === 'departments' ? (
        <div className="bg-white border border-slate-200 rounded-md overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-slate-600">
                  <th className="py-2.5 px-3 font-medium">使用科室</th>
                  <th className="py-2.5 px-3 font-medium text-right">固定资产台数</th>
                  <th className="py-2.5 px-3 font-medium text-right">财务建卡对账</th>
                  <th className="py-2.5 px-3 font-medium text-right">资产原值合计</th>
                  <th className="py-2.5 px-3 font-medium text-right">本月计提折旧</th>
                  <th className="py-2.5 px-3 font-medium text-right">累计已提折旧</th>
                  <th className="py-2.5 px-3 font-medium text-right">期末账面净值</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {data.byDepartment.map(row => (
                  <tr key={row.department} className="hover:bg-slate-50/70">
                    <td className="py-2.5 px-3 font-medium text-slate-900 flex items-center gap-1.5">
                      <Building2 className="w-3.5 h-3.5 text-slate-400" />
                      {row.department}
                    </td>
                    <td className="py-2.5 px-3 text-right tabular-nums">{row.assetCount}</td>
                    <td className="py-2.5 px-3 text-right tabular-nums">
                      <span className={row.reconciledCount === row.assetCount ? 'text-emerald-700 font-medium' : 'text-amber-700'}>
                        {row.reconciledCount} / {row.assetCount}
                      </span>
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums">{formatYuan(row.originalValue)}</td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums text-blue-700 font-medium">
                      {formatYuan(row.monthlyDepreciation)}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-600">
                      {formatYuan(row.accumulatedDepreciation)}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums font-medium text-slate-900">
                      {formatYuan(row.netBookValue)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ) : (
        <div className="bg-white border border-slate-200 rounded-md overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-slate-600">
                  <th className="py-2.5 px-3 font-medium">资产号 / 设备名称</th>
                  <th className="py-2.5 px-3 font-medium">科室 / 资金来源 / 国标分类</th>
                  <th className="py-2.5 px-3 font-medium text-right">资产原值</th>
                  <th className="py-2.5 px-3 font-medium text-right">已提 / 总月数</th>
                  <th className="py-2.5 px-3 font-medium text-right">本月折旧</th>
                  <th className="py-2.5 px-3 font-medium text-right">累计折旧 / 净值</th>
                  <th className="py-2.5 px-3 font-medium">财务卡片号对账</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredItems.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="py-10 text-center text-slate-400">
                      当前筛选条件下无固定资产折旧明细
                    </td>
                  </tr>
                ) : (
                  filteredItems.map(it => (
                    <tr key={it.equipmentId} className="hover:bg-slate-50/70">
                      <td className="py-2.5 px-3">
                        <div className="font-medium text-slate-900">{it.equipmentName}</div>
                        <div className="text-[11px] text-slate-500 font-mono mt-0.5">
                          {it.assetNo} · 启用 {it.enableDate}
                        </div>
                      </td>
                      <td className="py-2.5 px-3">
                        <div className="text-slate-800">{it.department} · {it.fundingSource}</div>
                        <div className="text-[11px] text-slate-500 mt-0.5">
                          {it.gbCategoryCode} {it.gbCategoryName}
                        </div>
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-900">
                        {formatYuan(it.originalValue)}
                      </td>
                      <td className="py-2.5 px-3 text-right tabular-nums">
                        <span className="font-mono text-slate-800">{it.elapsedMonths}/{it.totalMonths}</span>
                        {it.isFullyDepreciated && (
                          <div className="text-[10px] text-slate-400">已提足折旧</div>
                        )}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums font-medium">
                        {it.isSealed ? (
                          <div>
                            <div className="text-amber-700">¥0.00</div>
                            <div className="text-[10px] font-sans text-amber-700">已封存(暂停折旧)</div>
                          </div>
                        ) : (
                          <span className="text-blue-700">{formatYuan(it.monthlyDepreciation)}</span>
                        )}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                        <div className="text-slate-900">{formatYuan(it.netBookValue)}</div>
                        <div className="text-[11px] text-slate-500">累提 {formatYuan(it.accumulatedDepreciation)}</div>
                      </td>
                      <td className="py-2.5 px-3">
                        {it.financeCardReconciled ? (
                          <div className="text-emerald-700">
                            <div className="font-mono font-medium flex items-center gap-1">
                              <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                              {it.financeAssetCardNo}
                            </div>
                            {it.financeVoucherNo && (
                              <div className="text-[11px] text-slate-500 font-mono">凭证 {it.financeVoucherNo}</div>
                            )}
                          </div>
                        ) : (
                          <div className="text-amber-700">
                            <div className="font-medium">待财务建卡回写</div>
                            <div className="text-[11px] text-slate-500 font-mono">{it.voucherNo || '未生成入库单'}</div>
                          </div>
                        )}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
};
