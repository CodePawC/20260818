import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  BellRing,
  CheckCircle2,
  RefreshCw,
  Search,
  ShieldAlert
} from 'lucide-react';
import type { ActiveTab } from '../../types';

export type RiskTodoCategory =
  | 'warranty_expiring'
  | 'calibration_overdue'
  | 'training_cert_expiring'
  | 'commissioning_pending'
  | 'fixed_asset_pending_erp'
  | 'high_repair_ratio'
  | 'spare_part_low_stock'
  | 'maint_contract_expiring'
  | 'large_permit_expiring'
  | 'license_expiring';

export type RiskTodoSeverity = 'critical' | 'warning' | 'info';

export interface RiskTodoItem {
  id: string;
  category: RiskTodoCategory;
  categoryLabel: string;
  severity: RiskTodoSeverity;
  title: string;
  subtitle: string;
  department: string;
  dueDate?: string;
  daysDelta?: number;
  metricText?: string;
  targetTab: ActiveTab;
  actionLabel: string;
}

export interface RiskTodosResponse {
  generatedAt: string;
  totals: {
    all: number;
    critical: number;
    warning: number;
    info: number;
  };
  byCategory: Record<RiskTodoCategory, number>;
  items: RiskTodoItem[];
}

interface RiskTodoCenterPanelProps {
  onNavigateTab?: (tab: ActiveTab) => void;
}

const CATEGORY_META: Array<{ key: RiskTodoCategory; label: string }> = [
  { key: 'calibration_overdue', label: '强检/计量超期与临期' },
  { key: 'maint_contract_expiring', label: '维保合同临期/脱保' },
  { key: 'large_permit_expiring', label: '大型设备配置证效期' },
  { key: 'license_expiring', label: '首营证照/注册证效期' },
  { key: 'commissioning_pending', label: '新机待验收转固' },
  { key: 'fixed_asset_pending_erp', label: '待财务建卡入账' },
  { key: 'spare_part_low_stock', label: '备件低库存预警' },
  { key: 'high_repair_ratio', label: '高维保占比(>40%)' },
  { key: 'warranty_expiring', label: '质保到期与临期' },
  { key: 'training_cert_expiring', label: '培训上岗证到期' }
];

const SEVERITY_META: Record<RiskTodoSeverity, { label: string; cls: string }> = {
  critical: { label: '紧急处理', cls: 'text-rose-700 bg-rose-50 border-rose-200' },
  warning: { label: '限期预警', cls: 'text-amber-700 bg-amber-50 border-amber-200' },
  info: { label: '常规提醒', cls: 'text-blue-700 bg-blue-50 border-blue-200' }
};

export const RiskTodoCenterPanel: React.FC<RiskTodoCenterPanelProps> = ({ onNavigateTab }) => {
  const [data, setData] = useState<RiskTodosResponse | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);

  const [severityFilter, setSeverityFilter] = useState<'all' | RiskTodoSeverity>('all');
  const [categoryFilter, setCategoryFilter] = useState<'all' | RiskTodoCategory>('all');
  const [keyword, setKeyword] = useState<string>('');

  const fetchTodos = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch('/api/lifecycle/risk-todos');
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json.error || '加载全院风险与到期预警中心失败');
      }
      setData(json.data);
    } catch (e: any) {
      setError(e?.message || '无法加载预警待办数据');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void fetchTodos();
  }, [fetchTodos]);

  const filteredItems = useMemo(() => {
    if (!data) return [];
    const kw = keyword.trim().toLowerCase();
    return data.items.filter(it => {
      if (severityFilter !== 'all' && it.severity !== severityFilter) return false;
      if (categoryFilter !== 'all' && it.category !== categoryFilter) return false;
      if (!kw) return true;
      return (
        it.title.toLowerCase().includes(kw) ||
        it.subtitle.toLowerCase().includes(kw) ||
        it.department.toLowerCase().includes(kw) ||
        it.categoryLabel.toLowerCase().includes(kw)
      );
    });
  }, [data, severityFilter, categoryFilter, keyword]);

  if (loading && !data) {
    return (
      <div className="bg-white border border-slate-200 rounded-xl p-8 text-center text-sm text-slate-500">
        <RefreshCw className="w-5 h-5 animate-spin inline-block mr-2 text-blue-600" />
        正在聚合全院设备质保、法定计量、培训授权、转固建卡与备件库存风险待办…
      </div>
    );
  }

  if (error) {
    return (
      <div className="bg-white border border-rose-200 rounded-xl p-6 flex items-center justify-between">
        <div className="text-sm text-rose-700 flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
        <button
          onClick={() => void fetchTodos()}
          className="px-3 py-1.5 text-xs font-medium bg-white border border-slate-300 rounded hover:bg-slate-50 whitespace-nowrap shrink-0"
        >
          重试聚合
        </button>
      </div>
    );
  }

  if (!data) return null;

  return (
    <div className="space-y-4">
      {/* Top KPI Summary */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-[11px] font-medium text-slate-500">全院跨模块风险待办总数</div>
          <div className="mt-1.5 text-2xl font-bold font-mono tabular-nums text-slate-900">
            {data.totals.all}
          </div>
          <div className="mt-1 text-[11px] text-slate-400">实时扫描 7 大生命周期风控维度</div>
        </div>

        <div className="bg-white border border-rose-200 rounded-xl p-4">
          <div className="text-[11px] font-medium text-rose-700 flex items-center gap-1">
            <ShieldAlert className="w-3.5 h-3.5" />
            紧急高危待办（立即处置）
          </div>
          <div className="mt-1.5 text-2xl font-bold font-mono tabular-nums text-rose-700">
            {data.totals.critical}
          </div>
          <div className="mt-1 text-[11px] text-rose-600/80">含计量已超期、备件断货、高维保红线</div>
        </div>

        <div className="bg-white border border-amber-200 rounded-xl p-4">
          <div className="text-[11px] font-medium text-amber-700 flex items-center gap-1">
            <BellRing className="w-3.5 h-3.5" />
            限期预警待办（60天内）
          </div>
          <div className="mt-1.5 text-2xl font-bold font-mono tabular-nums text-amber-700">
            {data.totals.warning}
          </div>
          <div className="mt-1 text-[11px] text-amber-700/80">含质保/证书临期、待转固建卡、低库存</div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-col justify-between">
          <div>
            <div className="text-[11px] font-medium text-slate-500">常规提醒与最近扫描</div>
            <div className="mt-1.5 text-2xl font-bold font-mono tabular-nums text-blue-700">
              {data.totals.info}
            </div>
          </div>
          <div className="mt-1 flex items-center justify-between text-[11px] text-slate-400">
            <span className="tabular-nums">{data.generatedAt}</span>
            <button
              type="button"
              onClick={() => void fetchTodos()}
              className="text-blue-600 hover:text-blue-700 font-medium inline-flex items-center gap-1 cursor-pointer"
            >
              <RefreshCw className="w-3 h-3" />
              重新扫描
            </button>
          </div>
        </div>
      </div>

      {/* 7 Category Interactive Filter Matrix */}
      <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2">
        {CATEGORY_META.map(cat => {
          const count = data.byCategory[cat.key] || 0;
          const active = categoryFilter === cat.key;
          return (
            <button
              key={cat.key}
              type="button"
              onClick={() => setCategoryFilter(active ? 'all' : cat.key)}
              className={`p-2.5 rounded-lg border text-left transition-colors cursor-pointer ${
                active
                  ? 'bg-slate-900 text-white border-slate-900'
                  : 'bg-white border-slate-200 hover:border-blue-300 text-slate-800'
              }`}
            >
              <div className={`text-[11px] truncate ${active ? 'text-slate-300' : 'text-slate-500'}`}>
                {cat.label}
              </div>
              <div className="mt-1 text-lg font-bold font-mono tabular-nums">{count}</div>
            </button>
          );
        })}
      </div>

      {/* Filter Toolbar + Actionable Table */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="p-3.5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex border border-slate-300 rounded-lg overflow-hidden text-xs">
              {(
                [
                  ['all', `全部 (${data.totals.all})`],
                  ['critical', `紧急 (${data.totals.critical})`],
                  ['warning', `预警 (${data.totals.warning})`],
                  ['info', `提醒 (${data.totals.info})`]
                ] as const
              ).map(([val, lbl]) => (
                <button
                  key={val}
                  type="button"
                  onClick={() => setSeverityFilter(val)}
                  className={`px-2.5 h-8 font-medium whitespace-nowrap cursor-pointer ${
                    severityFilter === val
                      ? 'bg-slate-900 text-white'
                      : 'bg-white text-slate-600 hover:bg-slate-50'
                  }`}
                >
                  {lbl}
                </button>
              ))}
            </div>

            {categoryFilter !== 'all' && (
              <button
                type="button"
                onClick={() => setCategoryFilter('all')}
                className="h-8 px-2.5 text-xs bg-slate-100 text-slate-700 rounded-lg hover:bg-slate-200 whitespace-nowrap cursor-pointer"
              >
                清除维度筛选 ×
              </button>
            )}
          </div>

          <div className="relative w-full sm:w-64">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={keyword}
              onChange={e => setKeyword(e.target.value)}
              placeholder="搜索设备、科室、单号或风险项…"
              className="w-full h-8 pl-8 pr-3 text-xs border border-slate-300 rounded-lg focus:outline-none focus:border-blue-500"
            />
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-slate-600">
                <th className="py-2.5 px-4 font-medium">风险等级 / 分类</th>
                <th className="py-2.5 px-3 font-medium">风险待办事项与详情</th>
                <th className="py-2.5 px-3 font-medium">归口科室</th>
                <th className="py-2.5 px-3 font-medium">关键指标 / 截止期</th>
                <th className="py-2.5 px-4 font-medium text-right">直达处置</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredItems.length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-12 text-center text-slate-500">
                    <CheckCircle2 className="w-5 h-5 text-emerald-600 inline-block mr-1.5" />
                    当前筛选范围内全院生命周期运行平稳，无积压风险待办
                  </td>
                </tr>
              ) : (
                filteredItems.map(item => {
                  const sev = SEVERITY_META[item.severity] || SEVERITY_META.info;
                  return (
                    <tr key={item.id} className="hover:bg-slate-50/70">
                      <td className="py-3 px-4 whitespace-nowrap">
                        <span className={`inline-block px-2 py-0.5 border rounded text-[11px] font-medium ${sev.cls}`}>
                          {sev.label}
                        </span>
                        <div className="text-[11px] text-slate-500 mt-1">{item.categoryLabel}</div>
                      </td>
                      <td className="py-3 px-3">
                        <div className="font-semibold text-slate-900">{item.title}</div>
                        <div className="text-[11px] text-slate-500 mt-0.5">{item.subtitle}</div>
                      </td>
                      <td className="py-3 px-3 text-slate-700 whitespace-nowrap">{item.department}</td>
                      <td className="py-3 px-3 whitespace-nowrap">
                        {item.metricText && (
                          <div className="font-mono font-medium text-slate-800 tabular-nums">{item.metricText}</div>
                        )}
                        {item.dueDate && (
                          <div className="text-[11px] text-slate-500 tabular-nums mt-0.5">日期 {item.dueDate}</div>
                        )}
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => onNavigateTab?.(item.targetTab)}
                          className="px-2.5 py-1.5 text-xs font-medium bg-white border border-slate-300 text-slate-800 rounded hover:bg-slate-50 inline-flex items-center gap-1 whitespace-nowrap cursor-pointer"
                        >
                          {item.actionLabel}
                          <ArrowRight className="w-3 h-3" />
                        </button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
