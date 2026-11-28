import React, { useMemo, useState } from 'react';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Cell
} from 'recharts';
import { ChevronDown, ChevronUp, X } from 'lucide-react';
import {
  ContractWithStats,
  ProjectClosureSummary
} from '../../types/contractInvoiceTypes';

export type ProgressBucketKey = 'full' | 'partial' | 'zero';

export interface ChartContractFilter {
  year: string; // e.g. '2026' or 'all'
  mode: 'project' | 'progress';
  projectId?: string;
  projectLabel?: string;
  progressBucket?: ProgressBucketKey;
  progressLabel?: string;
}

interface ComplianceVerificationOverviewChartProps {
  contracts: ContractWithStats[];
  projectClosures: ProjectClosureSummary[];
  activeFilter: ChartContractFilter | null;
  onApplyFilter: (filter: ChartContractFilter | null) => void;
}

interface ProjectBarDatum {
  key: string;
  projectId: string;
  shortLabel: string;
  projectName: string;
  department: string;
  contractCount: number;
  contractTotalAmount: number;
  invoicedAmount: number;
  remainingAmount: number;
  reimbursementRate: number;
  invoiceCount: number;
}

interface ProgressBarDatum {
  key: ProgressBucketKey;
  label: string;
  projectCount: number;
  contractCount: number;
  contractTotalAmount: number;
  invoicedAmount: number;
  remainingAmount: number;
  reimbursementRate: number;
}

export function extractContractFiscalYear(contract: ContractWithStats): string {
  const candidates = [contract.signedDate, contract.startDate, contract.createdAt];
  for (const raw of candidates) {
    const m = String(raw || '').match(/(20\d{2})/);
    if (m) return m[1];
  }
  return String(new Date().getFullYear());
}

export function resolveContractProgressBucket(contract: ContractWithStats): ProgressBucketKey {
  if (contract.invoicingRate >= 100 || (contract.totalAmount > 0 && contract.invoicedAmount >= contract.totalAmount - 0.01)) {
    return 'full';
  }
  if (contract.invoicedAmount > 0) {
    return 'partial';
  }
  return 'zero';
}

const PROGRESS_BUCKET_META: Record<ProgressBucketKey, { label: string; shortLabel: string }> = {
  full: { label: '已全额报销闭环 (100%)', shortLabel: '全额闭环 (100%)' },
  partial: { label: '分期报销进行中 (1%–99%)', shortLabel: '分期报销中' },
  zero: { label: '已签约待开票 (0%)', shortLabel: '待开票 (0%)' }
};

const formatWanCurrency = (value: number): string => {
  if (value >= 10000) {
    const wan = value / 10000;
    return `¥${wan % 1 === 0 ? wan.toFixed(0) : wan.toFixed(1)}万`;
  }
  return `¥${value.toLocaleString('zh-CN')}`;
};

const formatFullCurrency = (value: number): string =>
  `¥${Number(value || 0).toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

export const ComplianceVerificationOverviewChart: React.FC<ComplianceVerificationOverviewChartProps> = ({
  contracts,
  projectClosures,
  activeFilter,
  onApplyFilter
}) => {
  const currentYearStr = String(new Date().getFullYear());

  // Determine available years from contracts (always include currentYearStr)
  const yearOptions = useMemo(() => {
    const years = new Set<string>([currentYearStr]);
    contracts.forEach(c => years.add(extractContractFiscalYear(c)));
    return Array.from(years).sort((a, b) => Number(b) - Number(a));
  }, [contracts, currentYearStr]);

  const [selectedYear, setSelectedYear] = useState<string>(currentYearStr);
  const [viewMode, setViewMode] = useState<'project' | 'progress'>('project');
  const [collapsed, setCollapsed] = useState(false);

  const closureMap = useMemo(() => {
    const map = new Map<string, ProjectClosureSummary>();
    projectClosures.forEach(p => map.set(p.projectId, p));
    return map;
  }, [projectClosures]);

  // Contracts within selected fiscal year
  const scopedContracts = useMemo(() => {
    if (selectedYear === 'all') return contracts;
    return contracts.filter(c => extractContractFiscalYear(c) === selectedYear);
  }, [contracts, selectedYear]);

  // Aggregate by linked project for BarChart (mode = 'project')
  const projectBarData = useMemo<ProjectBarDatum[]>(() => {
    const map = new Map<string, ProjectBarDatum>();
    scopedContracts.forEach(con => {
      const pid = con.primaryProjectId || con.linkedProjectIds[0] || con.id;
      const closure = closureMap.get(pid);
      const existing = map.get(pid);
      if (existing) {
        existing.contractCount += 1;
        existing.contractTotalAmount += con.totalAmount;
        existing.invoicedAmount += con.invoicedAmount;
        existing.remainingAmount += con.remainingAmount;
        existing.invoiceCount += con.invoiceCount;
        existing.reimbursementRate =
          existing.contractTotalAmount > 0
            ? Math.min(100, Math.round((existing.invoicedAmount / existing.contractTotalAmount) * 100))
            : 0;
      } else {
        const pName = closure?.projectName || con.primaryProjectName || con.contractName;
        const compactTitle = pName.length > 10 ? `${pName.slice(0, 10)}…` : pName;
        map.set(pid, {
          key: pid,
          projectId: pid,
          shortLabel: `#${pid} ${compactTitle}`,
          projectName: pName,
          department: closure?.department || con.department,
          contractCount: 1,
          contractTotalAmount: con.totalAmount,
          invoicedAmount: con.invoicedAmount,
          remainingAmount: con.remainingAmount,
          reimbursementRate:
            con.totalAmount > 0 ? Math.min(100, Math.round((con.invoicedAmount / con.totalAmount) * 100)) : 0,
          invoiceCount: con.invoiceCount
        });
      }
    });
    return Array.from(map.values()).sort((a, b) => b.contractTotalAmount - a.contractTotalAmount);
  }, [scopedContracts, closureMap]);

  // Aggregate by reimbursement progress distribution for BarChart (mode = 'progress')
  const progressBarData = useMemo<ProgressBarDatum[]>(() => {
    const buckets: Record<ProgressBucketKey, {
      projectIds: Set<string>;
      contractCount: number;
      contractTotalAmount: number;
      invoicedAmount: number;
      remainingAmount: number;
    }> = {
      full: { projectIds: new Set(), contractCount: 0, contractTotalAmount: 0, invoicedAmount: 0, remainingAmount: 0 },
      partial: { projectIds: new Set(), contractCount: 0, contractTotalAmount: 0, invoicedAmount: 0, remainingAmount: 0 },
      zero: { projectIds: new Set(), contractCount: 0, contractTotalAmount: 0, invoicedAmount: 0, remainingAmount: 0 }
    };

    scopedContracts.forEach(con => {
      const bucketKey = resolveContractProgressBucket(con);
      const b = buckets[bucketKey];
      b.contractCount += 1;
      b.contractTotalAmount += con.totalAmount;
      b.invoicedAmount += con.invoicedAmount;
      b.remainingAmount += con.remainingAmount;
      con.linkedProjectIds.forEach(pid => b.projectIds.add(pid));
    });

    return (['full', 'partial', 'zero'] as ProgressBucketKey[]).map(key => {
      const b = buckets[key];
      return {
        key,
        label: PROGRESS_BUCKET_META[key].shortLabel,
        projectCount: b.projectIds.size,
        contractCount: b.contractCount,
        contractTotalAmount: b.contractTotalAmount,
        invoicedAmount: b.invoicedAmount,
        remainingAmount: b.remainingAmount,
        reimbursementRate:
          b.contractTotalAmount > 0
            ? Math.min(100, Math.round((b.invoicedAmount / b.contractTotalAmount) * 100))
            : 0
      };
    });
  }, [scopedContracts]);

  const yearSummary = useMemo(() => {
    const totalContract = scopedContracts.reduce((sum, c) => sum + c.totalAmount, 0);
    const totalInvoiced = scopedContracts.reduce((sum, c) => sum + c.invoicedAmount, 0);
    const overallRate = totalContract > 0 ? Math.min(100, Math.round((totalInvoiced / totalContract) * 100)) : 0;
    const fullyClosedContracts = scopedContracts.filter(c => resolveContractProgressBucket(c) === 'full').length;
    return {
      projectCount: projectBarData.length,
      contractCount: scopedContracts.length,
      totalContract,
      totalInvoiced,
      overallRate,
      fullyClosedContracts
    };
  }, [scopedContracts, projectBarData]);

  const handleProjectBarClick = (datum: ProjectBarDatum | undefined) => {
    if (!datum) return;
    const isSame =
      activeFilter?.mode === 'project' &&
      activeFilter.projectId === datum.projectId &&
      activeFilter.year === selectedYear;
    if (isSame) {
      onApplyFilter(null);
      return;
    }
    onApplyFilter({
      year: selectedYear,
      mode: 'project',
      projectId: datum.projectId,
      projectLabel: `项目 #${datum.projectId} · ${datum.projectName}`
    });
  };

  const handleProgressBarClick = (datum: ProgressBarDatum | undefined) => {
    if (!datum || datum.contractCount === 0) return;
    const isSame =
      activeFilter?.mode === 'progress' &&
      activeFilter.progressBucket === datum.key &&
      activeFilter.year === selectedYear;
    if (isSame) {
      onApplyFilter(null);
      return;
    }
    onApplyFilter({
      year: selectedYear,
      mode: 'progress',
      progressBucket: datum.key,
      progressLabel: PROGRESS_BUCKET_META[datum.key].label
    });
  };

  const handleYearChange = (nextYear: string) => {
    setSelectedYear(nextYear);
    if (activeFilter) {
      onApplyFilter(null);
    }
  };

  const activeProjectId = activeFilter?.mode === 'project' ? activeFilter.projectId : undefined;
  const activeProgressBucket = activeFilter?.mode === 'progress' ? activeFilter.progressBucket : undefined;

  return (
    <section
      aria-label="合规核验概览图表"
      className="border-b border-slate-200 bg-white shrink-0"
    >
      {/* Header Row */}
      <div className="px-5 py-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1 min-w-0">
          <h3 className="text-sm font-semibold text-slate-900 whitespace-nowrap">
            合规核验概览
          </h3>
          <div className="text-xs text-slate-500 flex flex-wrap items-center gap-1.5 font-mono tabular-nums">
            <span>{selectedYear === 'all' ? '全部年度' : `${selectedYear}年度`}已关联 {yearSummary.projectCount} 项</span>
            <span className="text-slate-300" aria-hidden="true">·</span>
            <span>合同总额 {formatFullCurrency(yearSummary.totalContract)}</span>
            <span className="text-slate-300" aria-hidden="true">·</span>
            <span className="text-emerald-700 font-medium">
              已报销 {formatFullCurrency(yearSummary.totalInvoiced)} ({yearSummary.overallRate}%)
            </span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {/* Interactive Chart Dimension Switcher */}
          <div className="inline-flex items-center p-0.5 bg-slate-100 rounded-lg">
            <button
              type="button"
              onClick={() => setViewMode('project')}
              className={`px-2.5 py-1 text-xs font-medium rounded-md transition whitespace-nowrap shrink-0 cursor-pointer ${
                viewMode === 'project'
                  ? 'bg-white text-slate-900 shadow-2xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              按关联项目对比
            </button>
            <button
              type="button"
              onClick={() => setViewMode('progress')}
              className={`px-2.5 py-1 text-xs font-medium rounded-md transition whitespace-nowrap shrink-0 cursor-pointer ${
                viewMode === 'progress'
                  ? 'bg-white text-slate-900 shadow-2xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              按报销进度分布
            </button>
          </div>

          {/* Fiscal Year Selector */}
          <select
            value={selectedYear}
            onChange={e => handleYearChange(e.target.value)}
            aria-label="选择统计年度"
            className="px-2.5 py-1 text-xs bg-white border border-slate-200 rounded-lg text-slate-700 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
          >
            {yearOptions.map(yr => (
              <option key={yr} value={yr}>
                {yr === currentYearStr ? `${yr} 年度（本年度）` : `${yr} 年度`}
              </option>
            ))}
            <option value="all">全部年度合计</option>
          </select>

          <button
            type="button"
            onClick={() => setCollapsed(prev => !prev)}
            className="px-2.5 py-1 text-xs font-medium text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded-lg transition inline-flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer"
          >
            {collapsed ? (
              <>
                <ChevronDown className="w-3.5 h-3.5" />
                <span>展开图表</span>
              </>
            ) : (
              <>
                <ChevronUp className="w-3.5 h-3.5" />
                <span>收起</span>
              </>
            )}
          </button>
        </div>
      </div>

      {/* Chart Canvas & Legend / Progress Breakdown */}
      {!collapsed && (
        <div className="px-5 pb-4 pt-1">
          {/* Active Filter Feedback Strip or Quiet Click Hint */}
          <div className="flex flex-wrap items-center justify-between gap-2 mb-3 text-xs">
            <div className="flex flex-wrap items-center gap-4 text-slate-600">
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-xs bg-blue-600 inline-block" aria-hidden="true" />
                <span>合同总额</span>
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-xs bg-emerald-600 inline-block" aria-hidden="true" />
                <span>已报销发票额</span>
              </span>
              <span className="text-slate-400">
                提示：点击任意柱条即可自动切换并过滤下方对应合同列表
              </span>
            </div>

            {activeFilter && (
              <div className="flex items-center gap-2 text-blue-800 font-medium">
                <span>
                  已联动过滤：
                  {activeFilter.mode === 'project'
                    ? activeFilter.projectLabel
                    : activeFilter.progressLabel}
                </span>
                <button
                  type="button"
                  onClick={() => onApplyFilter(null)}
                  className="text-slate-600 hover:text-slate-900 inline-flex items-center gap-0.5 underline cursor-pointer whitespace-nowrap"
                >
                  <X className="w-3.5 h-3.5" />
                  <span>清除联动</span>
                </button>
              </div>
            )}
          </div>

          {scopedContracts.length === 0 ? (
            <div className="py-8 border border-dashed border-slate-200 rounded-lg text-center space-y-2">
              <div className="text-xs font-medium text-slate-700">
                {selectedYear} 年度暂无已关联项目的正式合同数据
              </div>
              <button
                type="button"
                onClick={() => handleYearChange('all')}
                className="text-xs font-medium text-blue-700 hover:underline cursor-pointer"
              >
                切换查看全部年度分布
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-stretch">
              {/* Left: Interactive Recharts BarChart */}
              <div className="xl:col-span-8 h-[220px] min-w-0">
                <ResponsiveContainer width="100%" height="100%">
                  {viewMode === 'project' ? (
                    <BarChart
                      data={projectBarData}
                      margin={{ top: 8, right: 16, left: 4, bottom: 4 }}
                      barGap={6}
                      barCategoryGap="28%"
                    >
                      <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                      <XAxis
                        dataKey="shortLabel"
                        tick={{ fontSize: 11, fill: '#475569' }}
                        axisLine={{ stroke: '#CBD5E1' }}
                        tickLine={false}
                      />
                      <YAxis
                        tickFormatter={formatWanCurrency}
                        tick={{ fontSize: 11, fill: '#64748B' }}
                        axisLine={false}
                        tickLine={false}
                        width={68}
                      />
                      <Tooltip
                        cursor={{ fill: '#F1F5F9' }}
                        content={({ active, payload }) => {
                          if (!active || !payload || payload.length === 0) return null;
                          const item = payload[0]?.payload as ProjectBarDatum | undefined;
                          if (!item) return null;
                          return (
                            <div className="bg-white border border-slate-200 rounded-lg shadow-md px-3.5 py-2.5 text-xs space-y-1.5 max-w-[280px]">
                              <div className="font-semibold text-slate-900">
                                项目 #{item.projectId} · {item.projectName}
                              </div>
                              <div className="text-[11px] text-slate-500">
                                {item.department} · 关联 {item.contractCount} 份合同 / {item.invoiceCount} 张发票
                              </div>
                              <div className="pt-1 border-t border-slate-100 space-y-1 font-mono tabular-nums">
                                <div className="flex items-center justify-between gap-4">
                                  <span className="text-slate-600">合同总额</span>
                                  <span className="font-semibold text-slate-900">
                                    {formatFullCurrency(item.contractTotalAmount)}
                                  </span>
                                </div>
                                <div className="flex items-center justify-between gap-4">
                                  <span className="text-slate-600">已报销发票额</span>
                                  <span className="font-semibold text-emerald-700">
                                    {formatFullCurrency(item.invoicedAmount)}
                                  </span>
                                </div>
                                <div className="flex items-center justify-between gap-4">
                                  <span className="text-slate-600">待开票余额</span>
                                  <span className="text-amber-700">
                                    {formatFullCurrency(item.remainingAmount)}
                                  </span>
                                </div>
                                <div className="flex items-center justify-between gap-4">
                                  <span className="text-slate-600">报销进度</span>
                                  <span className="font-semibold text-blue-700">
                                    {item.reimbursementRate}%
                                  </span>
                                </div>
                              </div>
                              <div className="pt-1 text-[11px] text-blue-600">
                                点击柱条自动过滤该项目合同列表
                              </div>
                            </div>
                          );
                        }}
                      />
                      <Bar
                        dataKey="contractTotalAmount"
                        name="合同总额"
                        radius={[4, 4, 0, 0]}
                        maxBarSize={42}
                        className="cursor-pointer"
                        onClick={barData => handleProjectBarClick(barData?.payload as ProjectBarDatum | undefined)}
                      >
                        {projectBarData.map(entry => {
                          const isSelected = !activeProjectId || activeProjectId === entry.projectId;
                          return (
                            <Cell
                              key={`con-${entry.projectId}`}
                              fill="#2563EB"
                              fillOpacity={isSelected ? 1 : 0.32}
                              stroke={activeProjectId === entry.projectId ? '#1E3A8A' : 'none'}
                              strokeWidth={activeProjectId === entry.projectId ? 1.5 : 0}
                            />
                          );
                        })}
                      </Bar>
                      <Bar
                        dataKey="invoicedAmount"
                        name="已报销发票额"
                        radius={[4, 4, 0, 0]}
                        maxBarSize={42}
                        className="cursor-pointer"
                        onClick={barData => handleProjectBarClick(barData?.payload as ProjectBarDatum | undefined)}
                      >
                        {projectBarData.map(entry => {
                          const isSelected = !activeProjectId || activeProjectId === entry.projectId;
                          return (
                            <Cell
                              key={`inv-${entry.projectId}`}
                              fill="#059669"
                              fillOpacity={isSelected ? 1 : 0.32}
                              stroke={activeProjectId === entry.projectId ? '#065F46' : 'none'}
                              strokeWidth={activeProjectId === entry.projectId ? 1.5 : 0}
                            />
                          );
                        })}
                      </Bar>
                    </BarChart>
                  ) : (
                    <BarChart
                      data={progressBarData}
                      margin={{ top: 8, right: 16, left: 4, bottom: 4 }}
                      barGap={8}
                      barCategoryGap="30%"
                    >
                      <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                      <XAxis
                        dataKey="label"
                        tick={{ fontSize: 11, fill: '#475569' }}
                        axisLine={{ stroke: '#CBD5E1' }}
                        tickLine={false}
                      />
                      <YAxis
                        tickFormatter={formatWanCurrency}
                        tick={{ fontSize: 11, fill: '#64748B' }}
                        axisLine={false}
                        tickLine={false}
                        width={68}
                      />
                      <Tooltip
                        cursor={{ fill: '#F1F5F9' }}
                        content={({ active, payload }) => {
                          if (!active || !payload || payload.length === 0) return null;
                          const item = payload[0]?.payload as ProgressBarDatum | undefined;
                          if (!item) return null;
                          return (
                            <div className="bg-white border border-slate-200 rounded-lg shadow-md px-3.5 py-2.5 text-xs space-y-1.5 max-w-[260px]">
                              <div className="font-semibold text-slate-900">
                                {PROGRESS_BUCKET_META[item.key].label}
                              </div>
                              <div className="text-[11px] text-slate-500">
                                覆盖 {item.projectCount} 个项目 · {item.contractCount} 份合同
                              </div>
                              <div className="pt-1 border-t border-slate-100 space-y-1 font-mono tabular-nums">
                                <div className="flex items-center justify-between gap-4">
                                  <span className="text-slate-600">合同总额</span>
                                  <span className="font-semibold text-slate-900">
                                    {formatFullCurrency(item.contractTotalAmount)}
                                  </span>
                                </div>
                                <div className="flex items-center justify-between gap-4">
                                  <span className="text-slate-600">已报销发票额</span>
                                  <span className="font-semibold text-emerald-700">
                                    {formatFullCurrency(item.invoicedAmount)}
                                  </span>
                                </div>
                                <div className="flex items-center justify-between gap-4">
                                  <span className="text-slate-600">报销进度</span>
                                  <span className="font-semibold text-blue-700">
                                    {item.reimbursementRate}%
                                  </span>
                                </div>
                              </div>
                              {item.contractCount > 0 && (
                                <div className="pt-1 text-[11px] text-blue-600">
                                  点击柱条自动过滤该进度区间的合同列表
                                </div>
                              )}
                            </div>
                          );
                        }}
                      />
                      <Bar
                        dataKey="contractTotalAmount"
                        name="合同总额"
                        radius={[4, 4, 0, 0]}
                        maxBarSize={46}
                        className="cursor-pointer"
                        onClick={barData => handleProgressBarClick(barData?.payload as ProgressBarDatum | undefined)}
                      >
                        {progressBarData.map(entry => {
                          const isSelected = !activeProgressBucket || activeProgressBucket === entry.key;
                          return (
                            <Cell
                              key={`pcon-${entry.key}`}
                              fill="#2563EB"
                              fillOpacity={isSelected ? 1 : 0.32}
                              stroke={activeProgressBucket === entry.key ? '#1E3A8A' : 'none'}
                              strokeWidth={activeProgressBucket === entry.key ? 1.5 : 0}
                            />
                          );
                        })}
                      </Bar>
                      <Bar
                        dataKey="invoicedAmount"
                        name="已报销发票额"
                        radius={[4, 4, 0, 0]}
                        maxBarSize={46}
                        className="cursor-pointer"
                        onClick={barData => handleProgressBarClick(barData?.payload as ProgressBarDatum | undefined)}
                      >
                        {progressBarData.map(entry => {
                          const isSelected = !activeProgressBucket || activeProgressBucket === entry.key;
                          return (
                            <Cell
                              key={`pinv-${entry.key}`}
                              fill="#059669"
                              fillOpacity={isSelected ? 1 : 0.32}
                              stroke={activeProgressBucket === entry.key ? '#065F46' : 'none'}
                              strokeWidth={activeProgressBucket === entry.key ? 1.5 : 0}
                            />
                          );
                        })}
                      </Bar>
                    </BarChart>
                  )}
                </ResponsiveContainer>
              </div>

              {/* Right: Interactive Reimbursement Progress Distribution List (Click to Filter Too) */}
              <div className="xl:col-span-4 border-t xl:border-t-0 xl:border-l border-slate-200 pt-3 xl:pt-0 xl:pl-5 flex flex-col justify-between">
                <div>
                  <div className="text-xs font-semibold text-slate-800 mb-2">
                    发票报销进度分布（点击筛合同）
                  </div>
                  <div className="divide-y divide-slate-100">
                    {progressBarData.map(bucket => {
                      const isBucketSelected = activeProgressBucket === bucket.key;
                      const sharePercent =
                        yearSummary.totalContract > 0
                          ? Math.round((bucket.contractTotalAmount / yearSummary.totalContract) * 100)
                          : 0;
                      return (
                        <button
                          key={bucket.key}
                          type="button"
                          disabled={bucket.contractCount === 0}
                          onClick={() => handleProgressBarClick(bucket)}
                          className={`w-full py-2.5 text-left transition rounded-md px-2 -mx-2 ${
                            bucket.contractCount === 0
                              ? 'opacity-50 cursor-not-allowed'
                              : isBucketSelected
                                ? 'bg-blue-50/80 cursor-pointer'
                                : 'hover:bg-slate-50 cursor-pointer'
                          }`}
                        >
                          <div className="flex items-center justify-between text-xs gap-2">
                            <span
                              className={`font-medium ${
                                isBucketSelected ? 'text-blue-800' : 'text-slate-800'
                              }`}
                            >
                              {bucket.label}
                            </span>
                            <span className="font-mono tabular-nums text-slate-900 font-semibold">
                              {bucket.contractCount} 份 · {formatFullCurrency(bucket.contractTotalAmount)}
                            </span>
                          </div>
                          <div className="mt-1.5 h-1.5 w-full bg-slate-100 rounded-full overflow-hidden">
                            <div
                              className={`h-full rounded-full transition-all ${
                                bucket.key === 'full'
                                  ? 'bg-emerald-600'
                                  : bucket.key === 'partial'
                                    ? 'bg-blue-600'
                                    : 'bg-amber-500'
                              }`}
                              style={{ width: `${sharePercent}%` }}
                            />
                          </div>
                          <div className="mt-1 flex items-center justify-between text-[11px] text-slate-500 font-mono tabular-nums">
                            <span>已报销 {formatFullCurrency(bucket.invoicedAmount)}</span>
                            <span>占合同总额 {sharePercent}%</span>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="pt-2.5 mt-2 border-t border-slate-100 flex items-center justify-between text-[11px] text-slate-500 font-mono tabular-nums">
                  <span>全额闭环合同 {yearSummary.fullyClosedContracts} / {yearSummary.contractCount} 份</span>
                  <span>综合报销率 {yearSummary.overallRate}%</span>
                </div>
              </div>
            </div>
          )}
        </div>
      )}
    </section>
  );
};
