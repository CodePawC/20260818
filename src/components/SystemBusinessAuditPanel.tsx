import React, { useState, useEffect, useCallback } from 'react';
import {
  ShieldCheck,
  RefreshCw,
  Download,
  Search,
  ChevronDown,
  ChevronUp
} from 'lucide-react';
import type { BusinessAuditLogEntry, BusinessAuditModule } from '../types/enterpriseExtensionTypes';

const MODULE_OPTIONS: Array<{ value: '' | BusinessAuditModule; label: string }> = [
  { value: '', label: '全部业务模块' },
  { value: 'budget_collection', label: '科室年度预算收集与批复' },
  { value: 'maintenance_contract', label: '维保服务合同管理' },
  { value: 'asset_change', label: '固定资产变动单审批' },
  { value: 'pm_execution', label: 'PM预防性维护派单与签字' },
  { value: 'large_device_permit', label: '甲/乙类大型设备配置许可证' },
  { value: 'roi_revenue', label: '单机效益实绩核算录入' },
  { value: 'fixed_asset_inbound', label: '固定资产入库与财务对账' },
  { value: 'stocktake', label: '年度资产盘点清查' },
  { value: 'work_order_parts', label: '工单领料与备件出库' },
  { value: 'equipment_ledger', label: '医疗设备主台账变更' },
  { value: 'radiation_safety', label: '辐射安全与放射防护管理' }
];

function escapeCsvCell(val: unknown): string {
  const s = String(val ?? '');
  const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
  return `"${safe.replace(/"/g, '""')}"`;
}

export const SystemBusinessAuditPanel: React.FC = () => {
  const [logs, setLogs] = useState<BusinessAuditLogEntry[]>([]);
  const [total, setTotal] = useState<number>(0);
  const [loading, setLoading] = useState<boolean>(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [moduleFilter, setModuleFilter] = useState<string>('');
  const [keyword, setKeyword] = useState<string>('');
  const [expandedId, setExpandedId] = useState<string | null>(null);

  const fetchLogs = useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const qs = new URLSearchParams();
      if (moduleFilter) qs.set('module', moduleFilter);
      if (keyword.trim()) qs.set('keyword', keyword.trim());
      qs.set('limit', '300');
      const res = await fetch(`/api/enterprise/audit-logs?${qs.toString()}`);
      const json = await res.json();
      if (!res.ok || !json?.success) throw new Error(json?.error || '读取业务审计日志失败');
      setLogs(json.data || []);
      setTotal(Number(json.total ?? (json.data || []).length));
    } catch (err: any) {
      setErrorMsg(err?.message || '读取业务审计日志失败（仅管理员及财务审计角色可查阅）');
    } finally {
      setLoading(false);
    }
  }, [moduleFilter, keyword]);

  useEffect(() => {
    void fetchLogs();
  }, [fetchLogs]);

  const handleExportCsv = () => {
    const headers = [
      '审计流水号',
      '操作时间',
      '业务模块',
      '操作动作',
      '业务对象类型',
      '业务对象编号',
      '业务对象名称',
      '操作人',
      '角色',
      '变更摘要',
      '变更前快照',
      '变更后快照'
    ];
    const rows = logs.map(l => [
      l.id,
      l.timestamp,
      l.moduleLabel,
      l.action,
      l.entityType,
      l.entityId,
      l.entityName,
      l.operatorName,
      l.operatorRole,
      l.summary,
      l.beforeSnapshot ? JSON.stringify(l.beforeSnapshot) : '',
      l.afterSnapshot ? JSON.stringify(l.afterSnapshot) : ''
    ]);
    const csv = '\uFEFF' + [headers, ...rows].map(r => r.map(escapeCsvCell).join(',')).join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `全院业务操作不可篡改审计追踪_${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-4">
      {/* 头部说明与检索条 */}
      <div className="bg-white rounded-xl border border-slate-200 p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-bold text-slate-900 flex items-center gap-1.5">
              <ShieldCheck className="w-4 h-4 text-emerald-700" />
              全院业务级不可篡改操作审计追踪中心
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              持久留存预算批复、维保合同、固定资产调拨/增资/封存变动单、PM 签字完工、配置许可证及单机效益录入的前后快照（支持财政/卫健/医保飞检溯源）
            </p>
          </div>
          <div className="text-xs text-slate-500 font-mono tabular-nums">
            命中 <strong className="text-slate-900">{logs.length}</strong> / 共留存{' '}
            <strong className="text-slate-900">{total}</strong> 条审计流水
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100">
          <div className="flex flex-wrap items-center gap-2">
            <select
              value={moduleFilter}
              onChange={e => setModuleFilter(e.target.value)}
              className="px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg bg-white text-slate-700"
            >
              {MODULE_OPTIONS.map(opt => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={keyword}
                onChange={e => setKeyword(e.target.value)}
                placeholder="搜索单号、设备名、操作人或摘要..."
                className="pl-8 pr-3 py-1.5 text-xs border border-slate-300 rounded-lg w-64 focus:outline-none focus:border-blue-500"
              />
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => void fetchLogs()}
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
              导出审计追踪 CSV
            </button>
          </div>
        </div>
      </div>

      {errorMsg && (
        <div className="p-3.5 rounded-lg bg-rose-50 border border-rose-200 text-xs text-rose-700">
          {errorMsg}
        </div>
      )}

      {/* 审计流水列表 */}
      <div className="bg-white rounded-xl border border-slate-200 overflow-x-auto">
        <table className="w-full text-left border-collapse text-xs">
          <thead>
            <tr className="border-b border-slate-200 bg-slate-50 text-slate-600">
              <th className="py-2.5 px-3 font-semibold">时间 / 流水号</th>
              <th className="py-2.5 px-3 font-semibold">业务模块与动作</th>
              <th className="py-2.5 px-3 font-semibold">业务对象</th>
              <th className="py-2.5 px-3 font-semibold">操作人 / 角色</th>
              <th className="py-2.5 px-3 font-semibold">变更摘要</th>
              <th className="py-2.5 px-3 font-semibold text-right">前后快照</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {loading && logs.length === 0 ? (
              <tr>
                <td colSpan={6} className="py-10 text-center text-slate-400">
                  正在加载全院业务审计日志...
                </td>
              </tr>
            ) : logs.length === 0 ? (
              <tr>
                <td colSpan={6} className="py-10 text-center text-slate-400">
                  暂无匹配的业务操作审计记录。
                </td>
              </tr>
            ) : (
              logs.map(log => {
                const hasDiff = Boolean(log.beforeSnapshot || log.afterSnapshot);
                const isExpanded = expandedId === log.id;
                return (
                  <React.Fragment key={log.id}>
                    <tr className="hover:bg-slate-50/70 align-top">
                      <td className="py-2.5 px-3 font-mono tabular-nums whitespace-nowrap">
                        <div className="text-slate-900 font-medium">{log.timestamp}</div>
                        <div className="text-[11px] text-slate-400">{log.id}</div>
                      </td>
                      <td className="py-2.5 px-3 whitespace-nowrap">
                        <div className="font-semibold text-slate-800">{log.moduleLabel}</div>
                        <div className="text-[11px] font-mono text-blue-700 mt-0.5">{log.action}</div>
                      </td>
                      <td className="py-2.5 px-3 max-w-[220px]">
                        <div className="font-medium text-slate-900 truncate" title={log.entityName}>
                          {log.entityName}
                        </div>
                        <div className="text-[11px] font-mono text-slate-400 mt-0.5">{log.entityId}</div>
                      </td>
                      <td className="py-2.5 px-3 whitespace-nowrap">
                        <div className="font-medium text-slate-900">{log.operatorName}</div>
                        <div className="text-[11px] text-slate-500 mt-0.5">{log.operatorRole}</div>
                      </td>
                      <td className="py-2.5 px-3 text-slate-700 max-w-md">{log.summary}</td>
                      <td className="py-2.5 px-3 text-right whitespace-nowrap">
                        {hasDiff ? (
                          <button
                            type="button"
                            onClick={() => setExpandedId(isExpanded ? null : log.id)}
                            className="px-2 py-1 text-xs font-medium text-blue-700 hover:bg-blue-50 border border-blue-200 rounded inline-flex items-center gap-1 cursor-pointer"
                          >
                            {isExpanded ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
                            {isExpanded ? '收起' : '对比'}
                          </button>
                        ) : (
                          <span className="text-[11px] text-slate-400">—</span>
                        )}
                      </td>
                    </tr>
                    {isExpanded && hasDiff && (
                      <tr className="bg-slate-50/90">
                        <td colSpan={6} className="px-4 py-3">
                          <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-[11px]">
                            <div className="bg-white border border-slate-200 rounded-lg p-2.5">
                              <div className="font-semibold text-slate-600 mb-1">变更前快照 (Before)</div>
                              <pre className="font-mono text-slate-700 whitespace-pre-wrap break-all">
                                {log.beforeSnapshot ? JSON.stringify(log.beforeSnapshot, null, 2) : '（新建记录，无变更前快照）'}
                              </pre>
                            </div>
                            <div className="bg-white border border-slate-200 rounded-lg p-2.5">
                              <div className="font-semibold text-emerald-700 mb-1">变更后快照 (After)</div>
                              <pre className="font-mono text-slate-800 whitespace-pre-wrap break-all">
                                {log.afterSnapshot ? JSON.stringify(log.afterSnapshot, null, 2) : '（无变更后快照）'}
                              </pre>
                            </div>
                          </div>
                        </td>
                      </tr>
                    )}
                  </React.Fragment>
                );
              })
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
};
