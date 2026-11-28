import React, { useState, useMemo } from 'react';
import { SystemStats, MedicalEquipment } from '../types';
import { ShieldCheck, Wrench, AlertTriangle, Coins, Layers, ExternalLink, ArrowUpRight, CheckCircle2, Landmark, Wind } from 'lucide-react';
import { RepairExpenseDetailModal } from './RepairExpenseDetailModal';
import { MonthlyFinanceReportModal } from './MonthlyFinanceReportModal';

interface StatsOverviewProps {
  stats: SystemStats;
  equipmentList?: MedicalEquipment[];
  onFilterByStatus?: (status: string) => void;
  activeStatusFilter?: string;
  includeNonMedicalSpecial?: boolean;
  onToggleIncludeNonMedicalSpecial?: (checked: boolean) => void;
  nonMedicalSpecialCount?: number;
}

export const StatsOverview: React.FC<StatsOverviewProps> = ({
  stats,
  equipmentList = [],
  onFilterByStatus,
  activeStatusFilter,
  includeNonMedicalSpecial = false,
  onToggleIncludeNonMedicalSpecial,
  nonMedicalSpecialCount = 0,
}) => {
  const [timeScope, setTimeScope] = useState<'all' | 'year' | 'month' | 'day'>('all');
  const [selectedYear, setSelectedYear] = useState<string>('2026');
  const [selectedMonth, setSelectedMonth] = useState<string>('2026-08');
  const [selectedDate, setSelectedDate] = useState<string>('2026-08-07');
  const [isModalOpen, setIsModalOpen] = useState<boolean>(false);
  const [isFinanceReportOpen, setIsFinanceReportOpen] = useState<boolean>(false);

  // Extract available years, months, and dates from equipment list
  const { years, months } = useMemo(() => {
    const yearSet = new Set<string>();
    const monthSet = new Set<string>();

    equipmentList.forEach((eq) => {
      eq.repairRecords?.forEach((rec) => {
        const dStr = (rec.faultDate || rec.completionDate || '').replace(/\//g, '-');
        if (dStr) {
          if (dStr.length >= 7) monthSet.add(dStr.slice(0, 7));
          if (dStr.length >= 4) yearSet.add(dStr.slice(0, 4));
        }
      });
    });

    const sortedYears = Array.from(yearSet).sort().reverse();
    const sortedMonths = Array.from(monthSet).sort().reverse();

    return {
      years: sortedYears.length > 0 ? sortedYears : ['2026', '2025'],
      months: sortedMonths.length > 0 ? sortedMonths : ['2026-08', '2026-05', '2026-03']
    };
  }, [equipmentList]);

  // Compute expense for selected scope
  const { currentExpense, recordCount } = useMemo(() => {
    let cost = 0;
    let count = 0;

    equipmentList.forEach((eq) => {
      eq.repairRecords?.forEach((rec) => {
        const rDate = (rec.faultDate || rec.completionDate || '').replace(/\//g, '-');

        let matched = false;
        if (timeScope === 'all') {
          matched = true;
        } else if (timeScope === 'year' && rDate.startsWith(selectedYear)) {
          matched = true;
        } else if (timeScope === 'month' && rDate.startsWith(selectedMonth)) {
          matched = true;
        } else if (timeScope === 'day' && rDate === selectedDate) {
          matched = true;
        }

        if (matched) {
          cost += rec.cost || 0;
          count += 1;
        }
      });
    });

    return { currentExpense: cost, recordCount: count };
  }, [timeScope, selectedYear, selectedMonth, selectedDate, equipmentList]);

  const normalRate = stats.totalCount ? Math.round((stats.normalCount / stats.totalCount) * 100) : 100;
  const maintRate = stats.totalCount ? Math.round((stats.maintenanceCount / stats.totalCount) * 100) : 0;
  const faultRate = stats.totalCount ? Math.round((stats.faultCount / stats.totalCount) * 100) : 0;

  return (
    <>
      {onToggleIncludeNonMedicalSpecial && nonMedicalSpecialCount > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2 rounded-2xl bg-[var(--app-surface)] border border-[var(--app-border)] shadow-[var(--app-shadow-card)] text-[0.78rem] shrink-0">
          <div className="flex items-center gap-2 text-[var(--app-text-secondary)]">
            <Wind className="w-3.5 h-3.5 text-[var(--app-accent)] shrink-0" />
            <span>
              资产口径：{includeNonMedicalSpecial ? '医疗器械 + 非医特殊设备' : '仅统计医疗器械（已自动剔除非医特殊设备）'}
            </span>
          </div>
          <label className="inline-flex items-center gap-2 font-medium text-[var(--app-text)] cursor-pointer select-none">
            <input
              type="checkbox"
              checked={includeNonMedicalSpecial}
              onChange={(e) => onToggleIncludeNonMedicalSpecial(e.target.checked)}
              className="rounded border-[var(--app-border-strong)] accent-[var(--app-accent)] cursor-pointer"
            />
            <span>包含非医特殊设备</span>
            <span className="font-mono tabular-nums text-[var(--app-text-muted)]">({nonMedicalSpecialCount}台)</span>
          </label>
        </div>
      )}

      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3 sm:gap-3.5 shrink-0">
        
        {/* 1. 全院在册资产总数 */}
        <div 
          onClick={() => onFilterByStatus?.('')}
          className={`relative bg-[var(--app-surface)] p-4 rounded-2xl border transition-all duration-200 cursor-pointer flex flex-col justify-between overflow-hidden group min-h-[104px] shadow-[var(--app-shadow-card)] ${
            activeStatusFilter === '' 
              ? 'border-[var(--app-accent)] ring-2 ring-[var(--app-accent-soft)]' 
              : 'border-[var(--app-border)] hover:border-[var(--app-border-strong)]'
          }`}
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-[0.8rem] font-medium text-[var(--app-text-muted)] whitespace-nowrap">在册资产总数</span>
            <Layers className="w-4 h-4 text-[var(--app-accent)] opacity-80 shrink-0" />
          </div>

          <div className="mt-2 flex items-baseline justify-between gap-2">
            <div className="flex items-baseline gap-1 font-mono tabular-nums">
              <span className="text-[1.75rem] leading-none font-semibold text-[var(--app-text)] tracking-tight">{stats.totalCount}</span>
              <span className="text-[0.75rem] text-[var(--app-text-muted)] font-normal">台</span>
            </div>
            <span className="text-[0.74rem] text-[var(--app-text-secondary)] font-mono tabular-nums shrink-0">
              原值 ￥{(stats.totalValue / 10000).toFixed(1)}万
            </span>
          </div>

          <div className="mt-2.5 flex items-center justify-between text-[0.72rem] text-[var(--app-text-muted)]">
            <span>全部在册台账</span>
            <span className="font-mono tabular-nums text-[var(--app-accent)] font-medium">100%</span>
          </div>
        </div>

        {/* 2. 正常在位运行中 */}
        <div 
          onClick={() => onFilterByStatus?.('正常运行')}
          className={`relative bg-[var(--app-surface)] p-4 rounded-2xl border transition-all duration-200 cursor-pointer flex flex-col justify-between overflow-hidden group min-h-[104px] shadow-[var(--app-shadow-card)] ${
            activeStatusFilter === '正常运行' 
              ? 'border-emerald-500 ring-2 ring-emerald-500/15' 
              : 'border-[var(--app-border)] hover:border-[var(--app-border-strong)]'
          }`}
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-[0.8rem] font-medium text-[var(--app-text-muted)] whitespace-nowrap">正常运行中</span>
            <ShieldCheck className="w-4 h-4 text-emerald-500 shrink-0" />
          </div>

          <div className="mt-2 flex items-baseline justify-between gap-2">
            <div className="flex items-baseline gap-1 font-mono tabular-nums">
              <span className="text-[1.75rem] leading-none font-semibold text-emerald-600 dark:text-emerald-400 tracking-tight">{stats.normalCount}</span>
              <span className="text-[0.75rem] text-[var(--app-text-muted)] font-normal">台</span>
            </div>
            <span className="text-[0.74rem] font-medium text-emerald-600 dark:text-emerald-400 font-mono tabular-nums shrink-0">
              完好率 {normalRate}%
            </span>
          </div>

          <div className="mt-2.5">
            <div className="w-full bg-[var(--app-surface-subtle)] rounded-full h-1 overflow-hidden">
              <div 
                className="bg-emerald-500 h-1 rounded-full transition-all duration-500" 
                style={{ width: `${normalRate}%` }}
              />
            </div>
          </div>
        </div>

        {/* 3. 预防维护/例行定标中 */}
        <div 
          onClick={() => onFilterByStatus?.('维护保养中')}
          className={`relative bg-[var(--app-surface)] p-4 rounded-2xl border transition-all duration-200 cursor-pointer flex flex-col justify-between overflow-hidden group min-h-[104px] shadow-[var(--app-shadow-card)] ${
            activeStatusFilter === '维护保养中' 
              ? 'border-amber-500 ring-2 ring-amber-500/15' 
              : 'border-[var(--app-border)] hover:border-[var(--app-border-strong)]'
          }`}
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-[0.8rem] font-medium text-[var(--app-text-muted)] whitespace-nowrap">维护与定标</span>
            <Wrench className="w-4 h-4 text-amber-500 shrink-0" />
          </div>

          <div className="mt-2 flex items-baseline justify-between gap-2">
            <div className="flex items-baseline gap-1 font-mono tabular-nums">
              <span className="text-[1.75rem] leading-none font-semibold text-amber-600 dark:text-amber-400 tracking-tight">{stats.maintenanceCount}</span>
              <span className="text-[0.75rem] text-[var(--app-text-muted)] font-normal">台</span>
            </div>
            <span className="text-[0.74rem] font-medium text-amber-600 dark:text-amber-400 font-mono tabular-nums shrink-0">
              占比 {maintRate}%
            </span>
          </div>

          <div className="mt-2.5">
            <div className="w-full bg-[var(--app-surface-subtle)] rounded-full h-1 overflow-hidden">
              <div 
                className="bg-amber-500 h-1 rounded-full transition-all duration-500" 
                style={{ width: `${Math.min(maintRate * 3, 100)}%` }}
              />
            </div>
          </div>
        </div>

        {/* 4. 故障待修 */}
        <div 
          onClick={() => onFilterByStatus?.('故障待修')}
          className={`relative bg-[var(--app-surface)] p-4 rounded-2xl border transition-all duration-200 cursor-pointer flex flex-col justify-between overflow-hidden group min-h-[104px] shadow-[var(--app-shadow-card)] ${
            activeStatusFilter === '故障待修' 
              ? 'border-rose-500 ring-2 ring-rose-500/15' 
              : 'border-[var(--app-border)] hover:border-[var(--app-border-strong)]'
          }`}
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-[0.8rem] font-medium text-[var(--app-text-muted)] whitespace-nowrap">故障待闭环</span>
            <AlertTriangle className={`w-4 h-4 shrink-0 ${stats.faultCount > 0 ? 'text-rose-500' : 'text-[var(--app-text-muted)]'}`} />
          </div>

          <div className="mt-2 flex items-baseline justify-between gap-2">
            <div className="flex items-baseline gap-1 font-mono tabular-nums">
              <span className={`text-[1.75rem] leading-none font-semibold tracking-tight ${stats.faultCount > 0 ? 'text-rose-600 dark:text-rose-400' : 'text-[var(--app-text)]'}`}>
                {stats.faultCount}
              </span>
              <span className="text-[0.75rem] text-[var(--app-text-muted)] font-normal">台</span>
            </div>
            <span className={`text-[0.74rem] font-medium shrink-0 ${stats.faultCount > 0 ? 'text-rose-600 dark:text-rose-400' : 'text-[var(--app-text-muted)]'}`}>
              {stats.faultCount > 0 ? '急需派工' : '无未决故障'}
            </span>
          </div>

          <div className="mt-2.5 flex items-center justify-between text-[0.72rem]">
            <span className="text-[var(--app-text-muted)]">{stats.faultCount > 0 ? '已暂停使用' : '全部可用'}</span>
            <span className={`font-mono tabular-nums font-medium ${stats.faultCount > 0 ? 'text-rose-600 dark:text-rose-400' : 'text-emerald-600 dark:text-emerald-400'}`}>
              故障率 {faultRate}%
            </span>
          </div>
        </div>

        {/* 5. 维保费用与工单支出 */}
        <div className="relative bg-[var(--app-surface)] p-4 rounded-2xl border border-[var(--app-border)] hover:border-[var(--app-border-strong)] shadow-[var(--app-shadow-card)] transition-all duration-200 flex flex-col justify-between overflow-hidden min-h-[104px]">
          <div className="flex items-center justify-between gap-1.5">
            <span className="text-[0.8rem] font-medium text-[var(--app-text-muted)] whitespace-nowrap">维保费用核算</span>

            {/* Apple 分段控制器 */}
            <div className="flex items-center bg-[var(--app-surface-subtle)] p-0.5 rounded-lg text-[0.7rem] font-medium shrink-0 border border-[var(--app-border-subtle)]">
              <button
                type="button"
                onClick={() => setTimeScope('all')}
                className={`px-2 py-0.5 rounded-md transition cursor-pointer ${timeScope === 'all' ? 'bg-[var(--app-surface)] text-[var(--app-text)] font-semibold shadow-2xs' : 'text-[var(--app-text-muted)] hover:text-[var(--app-text)]'}`}
              >
                全期
              </button>
              <button
                type="button"
                onClick={() => setTimeScope('year')}
                className={`px-2 py-0.5 rounded-md transition cursor-pointer ${timeScope === 'year' ? 'bg-[var(--app-surface)] text-[var(--app-text)] font-semibold shadow-2xs' : 'text-[var(--app-text-muted)] hover:text-[var(--app-text)]'}`}
              >
                年
              </button>
              <button
                type="button"
                onClick={() => setTimeScope('month')}
                className={`px-2 py-0.5 rounded-md transition cursor-pointer ${timeScope === 'month' ? 'bg-[var(--app-surface)] text-[var(--app-text)] font-semibold shadow-2xs' : 'text-[var(--app-text-muted)] hover:text-[var(--app-text)]'}`}
              >
                月
              </button>
            </div>
          </div>

          {timeScope !== 'all' && (
            <div className="mt-1.5 flex items-center gap-1">
              {timeScope === 'year' && (
                <select
                  value={selectedYear}
                  onChange={(e) => setSelectedYear(e.target.value)}
                  className="w-full text-[0.74rem] font-medium py-1 px-2 bg-[var(--app-surface-subtle)] border border-[var(--app-border)] text-[var(--app-text)] rounded-lg focus:outline-hidden cursor-pointer"
                >
                  {years.map((y) => (
                    <option key={y} value={y}>{y}年度维保支出</option>
                  ))}
                </select>
              )}
              {timeScope === 'month' && (
                <select
                  value={selectedMonth}
                  onChange={(e) => setSelectedMonth(e.target.value)}
                  className="w-full text-[0.74rem] font-medium py-1 px-2 bg-[var(--app-surface-subtle)] border border-[var(--app-border)] text-[var(--app-text)] rounded-lg focus:outline-hidden cursor-pointer"
                >
                  {months.map((m) => (
                    <option key={m} value={m}>{m}月度维保支出</option>
                  ))}
                </select>
              )}
            </div>
          )}

          <div 
            className="mt-2 flex items-baseline justify-between gap-2 cursor-pointer group/exp"
            onClick={() => setIsModalOpen(true)}
            title="点击展开全院维保发票明细核算单"
          >
            <div className="flex items-baseline gap-0.5 font-mono tabular-nums min-w-0">
              <span className="text-[0.75rem] font-medium text-[var(--app-text-muted)] notranslate" translate="no">￥</span>
              <span className="text-[1.55rem] sm:text-[1.75rem] leading-none font-semibold text-[var(--app-text)] tracking-tight group-hover/exp:text-[var(--app-accent)] transition truncate notranslate" translate="no">
                {currentExpense.toLocaleString()}
              </span>
            </div>
            <span className="text-[0.74rem] text-[var(--app-text-muted)] font-mono tabular-nums shrink-0">
              {recordCount} 笔
            </span>
          </div>

          <div className="mt-2.5 flex items-center justify-between text-[0.72rem]">
            <button
              type="button"
              onClick={() => setIsModalOpen(true)}
              className="text-[var(--app-accent)] hover:opacity-80 font-medium inline-flex items-center gap-0.5 cursor-pointer"
              title="查看明细账单"
            >
              <span>费用明细</span>
              <ArrowUpRight className="w-3 h-3" />
            </button>
            <button
              type="button"
              onClick={() => setIsFinanceReportOpen(true)}
              className="text-[var(--app-text-secondary)] hover:text-[var(--app-text)] font-medium inline-flex items-center gap-0.5 cursor-pointer"
              title="生成提交财务科的付款资金准备月度请款单"
            >
              <span>财务请款</span>
              <ArrowUpRight className="w-3 h-3" />
            </button>
          </div>
        </div>

      </div>

      {/* 维保费用审计与明细弹窗 */}
      <RepairExpenseDetailModal
        isOpen={isModalOpen}
        onClose={() => setIsModalOpen(false)}
        equipmentList={equipmentList}
        timeScope={timeScope}
        selectedYear={selectedYear}
        selectedMonth={selectedMonth}
        selectedDate={selectedDate}
      />

      {/* 财务请款单月度报表模态框 */}
      <MonthlyFinanceReportModal
        isOpen={isFinanceReportOpen}
        onClose={() => setIsFinanceReportOpen(false)}
        equipmentList={equipmentList}
        initialYear={selectedYear || '2026'}
        initialMonth={selectedMonth ? selectedMonth.split('-')[1] : '08'}
        initialScopeMode={timeScope === 'month' ? 'single_month' : 'cumulative_month_end'}
      />
    </>
  );
};
