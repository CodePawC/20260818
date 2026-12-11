import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Building2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Download,
  ExternalLink,
  FileSpreadsheet,
  LayoutPanelTop,
  Plus,
  Printer,
  RefreshCw,
  Search,
  Table2,
  X
} from 'lucide-react';
import type { MedicalEquipment } from '../../types';
import type {
  DepartmentUtilizationDeviceItem,
  DepartmentUtilizationPayload,
  DepartmentUtilizationRow,
  UtilizationDataSource,
  UtilizationLoadTier
} from '../../types/enterpriseExtensionTypes';

interface DepartmentUtilizationPanelProps {
  equipmentList?: MedicalEquipment[];
  onViewDeviceDetail?: (device: MedicalEquipment) => void;
  onQuickLogUsage?: (equipmentId: string) => void;
  onUsageLogged?: () => void;
  refreshTrigger?: number;
  showToast?: (message: string, type?: 'success' | 'info' | 'warning') => void;
}

const LOAD_TIER_META: Record<
  UtilizationLoadTier,
  { label: string; textClass: string; barClass: string; advice: string }
> = {
  overload: {
    label: '高负荷满载',
    textClass: 'text-rose-700',
    barClass: 'bg-rose-600',
    advice: '本科室设备整体负荷偏高（≥80%），建议排查临床排队瓶颈、优化错峰排班或纳入年度增配评估。'
  },
  optimal: {
    label: '高效运行',
    textClass: 'text-emerald-700',
    barClass: 'bg-emerald-600',
    advice: '本科室设备利用率处于 50%–79% 理想效能区间，建议保持常规预防性维护与每日开机自检。'
  },
  moderate: {
    label: '中低负荷',
    textClass: 'text-amber-700',
    barClass: 'bg-amber-500',
    advice: '本科室部分时段存在机时富余，可评估开放院内跨科共享调配或联合排程提升资产产出。'
  },
  underutilized: {
    label: '低效闲置',
    textClass: 'text-slate-600',
    barClass: 'bg-slate-400',
    advice: '本科室设备整体处于低负荷区间（<25%），建议核实闲置原因，必要时申请调拨或封存停提折旧。'
  },
  offline: {
    label: '停机/封存',
    textClass: 'text-rose-600',
    barClass: 'bg-slate-300',
    advice: '设备当前处于故障待修或封存停用状态，未产出临床有效机时。'
  }
};

const DATA_SOURCE_LABEL: Record<UtilizationDataSource, { text: string; className: string }> = {
  telemetry_logged: { text: '开机日志实测', className: 'text-emerald-700' },
  roi_monthly: { text: 'HIS/PACS月报', className: 'text-blue-700' },
  status_estimated: { text: '状态推算参考', className: 'text-slate-400' }
};

const csvCell = (val: unknown): string => {
  const raw = String(val ?? '').replace(/\r?\n/g, ' ');
  const safe = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  return `"${safe.replace(/"/g, '""')}"`;
};

const formatWan = (amount: number): string => {
  const wan = (Number(amount) || 0) / 10000;
  return `${wan.toLocaleString('zh-CN', { minimumFractionDigits: 1, maximumFractionDigits: 1 })}万`;
};

export const DepartmentUtilizationPanel: React.FC<DepartmentUtilizationPanelProps> = ({
  equipmentList = [],
  onViewDeviceDetail,
  onQuickLogUsage,
  onUsageLogged,
  refreshTrigger = 0,
  showToast
}) => {
  const [scope, setScope] = useState<'all' | 'month'>('all');
  const [month, setMonth] = useState<string>(() => new Date().toISOString().slice(0, 7));
  const [sortBy, setSortBy] = useState<'util_desc' | 'util_asc' | 'count_desc' | 'hours_desc' | 'name_asc'>(
    'util_desc'
  );
  const [viewMode, setViewMode] = useState<'per_dept_page' | 'hospital_matrix'>('per_dept_page');
  const [deptSearch, setDeptSearch] = useState<string>('');

  const [data, setData] = useState<DepartmentUtilizationPayload | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);

  // 当前展示的「单科专页」页码与科室名
  const [currentPageIndex, setCurrentPageIndex] = useState<number>(0);

  // 当前科室页内的单机筛选
  const [deviceSubFilter, setDeviceSubFilter] = useState<'all' | 'telemetry' | 'overload' | 'low_or_offline'>('all');
  const [deviceKeyword, setDeviceKeyword] = useState<string>('');

  // 内置轻量快捷开机登记弹窗
  const [quickLogTarget, setQuickLogTarget] = useState<DepartmentUtilizationDeviceItem | null>(null);
  const [logDate, setLogDate] = useState<string>(() => new Date().toISOString().slice(0, 10));
  const [logRunHours, setLogRunHours] = useState<string>('6.5');
  const [logExamCount, setLogExamCount] = useState<string>('18');
  const [logRevenue, setLogRevenue] = useState<string>('2400');
  const [logDowntime, setLogDowntime] = useState<string>('0');
  const [logPreUsePassed, setLogPreUsePassed] = useState<boolean>(true);
  const [logSaving, setLogSaving] = useState<boolean>(false);

  const fetchUtilization = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const qs = new URLSearchParams({ scope, month });
      const res = await fetch(`/api/enterprise/department-utilization?${qs.toString()}`);
      const json = await res.json();
      if (!res.ok || !json?.success) {
        throw new Error(json?.error || '加载科室设备使用率分析失败');
      }
      setData(json.data);
    } catch (err: any) {
      setError(err?.message || '无法加载科室设备利用率数据');
    } finally {
      setLoading(false);
    }
  }, [scope, month]);

  useEffect(() => {
    void fetchUtilization();
  }, [fetchUtilization, refreshTrigger]);

  // 排序后的全部科室页列表
  const orderedDepartments = useMemo(() => {
    if (!data) return [];
    const q = deptSearch.trim().toLowerCase();
    const list = q
      ? data.departments.filter(d => d.department.toLowerCase().includes(q))
      : data.departments;

    return [...list].sort((a, b) => {
      if (sortBy === 'util_asc') return a.utilizationRatePct - b.utilizationRatePct;
      if (sortBy === 'count_desc') return b.totalActiveCount - a.totalActiveCount;
      if (sortBy === 'hours_desc') return b.totalRunHours - a.totalRunHours;
      if (sortBy === 'name_asc') return a.department.localeCompare(b.department, 'zh-CN');
      return b.utilizationRatePct - a.utilizationRatePct;
    });
  }, [data, deptSearch, sortBy]);

  // 全院利用率排名映射（固定按利用率降序，用于专页展示「全院第 X 名」）
  const hospitalRankMap = useMemo(() => {
    const map = new Map<string, number>();
    if (!data) return map;
    [...data.departments]
      .sort((a, b) => b.utilizationRatePct - a.utilizationRatePct)
      .forEach((d, idx) => map.set(d.department, idx + 1));
    return map;
  }, [data]);

  // 页码边界修正
  useEffect(() => {
    if (orderedDepartments.length === 0) {
      setCurrentPageIndex(0);
    } else if (currentPageIndex >= orderedDepartments.length) {
      setCurrentPageIndex(0);
    }
  }, [orderedDepartments.length, currentPageIndex]);

  // 切换科室页时重置单机子筛选
  useEffect(() => {
    setDeviceSubFilter('all');
    setDeviceKeyword('');
  }, [currentPageIndex]);

  // 支持键盘左右方向键翻页（不在输入框聚焦时生效）
  useEffect(() => {
    if (viewMode !== 'per_dept_page' || orderedDepartments.length <= 1) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (e.key === 'ArrowLeft') {
        setCurrentPageIndex(p => (p > 0 ? p - 1 : orderedDepartments.length - 1));
      } else if (e.key === 'ArrowRight') {
        setCurrentPageIndex(p => (p < orderedDepartments.length - 1 ? p + 1 : 0));
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [viewMode, orderedDepartments.length]);

  const currentDept: DepartmentUtilizationRow | null =
    orderedDepartments[currentPageIndex] || null;
  const prevDept =
    orderedDepartments.length > 1
      ? orderedDepartments[(currentPageIndex - 1 + orderedDepartments.length) % orderedDepartments.length]
      : null;
  const nextDept =
    orderedDepartments.length > 1
      ? orderedDepartments[(currentPageIndex + 1) % orderedDepartments.length]
      : null;

  const filteredCurrentDevices = useMemo(() => {
    if (!currentDept) return [];
    const q = deviceKeyword.trim().toLowerCase();
    return currentDept.devices.filter(d => {
      if (deviceSubFilter === 'telemetry' && d.dataSource === 'status_estimated') return false;
      if (deviceSubFilter === 'overload' && d.loadTier !== 'overload') return false;
      if (
        deviceSubFilter === 'low_or_offline' &&
        d.loadTier !== 'underutilized' &&
        d.loadTier !== 'offline' &&
        d.loadTier !== 'moderate'
      ) {
        return false;
      }
      if (q) {
        const hay = `${d.name} ${d.model} ${d.assetNo} ${d.location} ${d.status}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [currentDept, deviceSubFilter, deviceKeyword]);

  const handleOpenDeviceLog = (dev: DepartmentUtilizationDeviceItem) => {
    if (onQuickLogUsage) {
      onQuickLogUsage(dev.equipmentId);
      return;
    }
    setQuickLogTarget(dev);
    setLogDate(new Date().toISOString().slice(0, 10));
    setLogRunHours('6.5');
    setLogExamCount('18');
    setLogRevenue('2400');
    setLogDowntime('0');
    setLogPreUsePassed(true);
  };

  const handleSaveQuickLog = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!quickLogTarget) return;
    setLogSaving(true);
    try {
      const res = await fetch('/api/lifecycle/usage-logs', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          equipmentId: quickLogTarget.equipmentId,
          equipmentName: quickLogTarget.name,
          equipmentModel: quickLogTarget.model,
          department: quickLogTarget.department,
          logDate,
          shift: '全天汇总',
          preUseCheckPassed: logPreUsePassed,
          runHours: Math.max(0, Number(logRunHours) || 0),
          examCount: Math.max(0, Math.floor(Number(logExamCount) || 0)),
          actualRevenue: Math.max(0, Number(logRevenue) || 0),
          downtimeMinutes: Math.max(0, Math.floor(Number(logDowntime) || 0)),
          source: 'manual'
        })
      });
      const json = await res.json();
      if (!res.ok || !json?.success) throw new Error(json?.error || '保存开机运行日志失败');
      showToast?.(`已录入【${quickLogTarget.name}】开机工时并实时刷新本科室利用率`, 'success');
      setQuickLogTarget(null);
      onUsageLogged?.();
      await fetchUtilization();
    } catch (err: any) {
      showToast?.(err?.message || '保存开机运行日志失败', 'warning');
    } finally {
      setLogSaving(false);
    }
  };

  const handleExportCurrentDeptCsv = () => {
    if (!data || !currentDept) return;
    const headers = [
      '统计口径',
      '所属科室',
      '资产编号',
      '设备名称',
      '规格型号',
      '使用位置',
      '运行状态',
      '资产原值(元)',
      '数据来源',
      '实测开机时长(h)',
      '诊疗/检查人次',
      '实绩收入(元)',
      '非计划停机(分钟)',
      '开机自检合格率(%)',
      '单机利用率(%)',
      '负荷分级'
    ];
    const periodLabel = scope === 'month' ? `${data.month}月度` : '全周期累计';
    const rows = currentDept.devices.map(d => [
      periodLabel,
      currentDept.department,
      d.assetNo,
      d.name,
      d.model,
      d.location,
      d.status,
      d.purchasePrice,
      DATA_SOURCE_LABEL[d.dataSource].text,
      d.loggedRunHours.toFixed(1),
      d.examCount,
      d.actualRevenue,
      d.downtimeMinutes,
      d.preUsePassRate !== null ? d.preUsePassRate : '-',
      d.utilizationRatePct.toFixed(1),
      LOAD_TIER_META[d.loadTier].label
    ]);
    const csv = '\uFEFF' + [headers, ...rows].map(r => r.map(csvCell).join(',')).join('\r\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${currentDept.department}_设备使用情况与利用率明细_${scope === 'month' ? data.month : '全周期'}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleExportHospitalCsv = () => {
    if (!data) return;
    const headers = [
      '统计口径',
      '科室名称',
      '在用设备总数(台)',
      '正常运行(台)',
      '故障待修(台)',
      '维护保养(台)',
      '封存停用(台)',
      '外借共享(台)',
      '设备完好率(%)',
      '综合利用率(%)',
      '负荷诊断分级',
      '实测覆盖设备数(台)',
      '实测覆盖率(%)',
      '累计实测开机时长(h)',
      '累计诊疗/检查人次',
      '累计实绩收入(元)',
      '科室资产原值(元)'
    ];
    const periodLabel = scope === 'month' ? `${data.month}月度` : '全周期累计';
    const rows = orderedDepartments.map(r => [
      periodLabel,
      r.department,
      r.totalActiveCount,
      r.normalCount,
      r.faultCount,
      r.maintenanceCount,
      r.sealedCount,
      r.lentOutCount,
      r.intactRatePct.toFixed(1),
      r.utilizationRatePct.toFixed(1),
      LOAD_TIER_META[r.loadTier].label,
      r.telemetryCoveredCount,
      r.telemetryCoveragePct.toFixed(1),
      r.totalRunHours.toFixed(1),
      r.totalExamCount,
      r.totalRevenue,
      r.totalAssetValue
    ]);
    const csv = '\uFEFF' + [headers, ...rows].map(r => r.map(csvCell).join(',')).join('\r\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `全院各科室设备利用率汇总_${scope === 'month' ? data.month : '全周期'}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  if (loading && !data) {
    return (
      <div className="bg-white border border-slate-200 rounded-xl p-8 text-center text-xs text-slate-500">
        <RefreshCw className="w-4 h-4 animate-spin inline-block mr-2 text-blue-600" />
        正在按科室分页汇总设备在用状态、开机工时与综合利用率指标…
      </div>
    );
  }

  if (error) {
    return (
      <div className="bg-white border border-rose-200 rounded-xl p-5 flex items-center justify-between gap-3">
        <div className="text-xs text-rose-700 flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
        <button
          type="button"
          onClick={() => void fetchUtilization()}
          className="px-3 py-1.5 text-xs font-medium bg-white border border-slate-300 rounded-lg hover:bg-slate-50 whitespace-nowrap shrink-0 cursor-pointer"
        >
          重试加载
        </button>
      </div>
    );
  }

  if (!data) return null;

  const { summary } = data;

  return (
    <div className="space-y-4">
      {/* 顶部控制条：翻页切换 + 统计口径 + 排序 + 视图模式 */}
      <div className="bg-white border border-slate-200 rounded-xl p-3.5 space-y-3 print:hidden">
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          {/* 左侧：科室逐页切换器 */}
          <div className="flex flex-wrap items-center gap-2">
            {viewMode === 'per_dept_page' && orderedDepartments.length > 0 && (
              <div className="inline-flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() =>
                    setCurrentPageIndex(p => (p > 0 ? p - 1 : orderedDepartments.length - 1))
                  }
                  className="h-8 px-2.5 text-xs font-medium text-slate-700 bg-white hover:bg-slate-50 border border-slate-300 rounded-lg inline-flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer"
                  title="上一科室（支持键盘左箭头）"
                >
                  <ChevronLeft className="w-3.5 h-3.5" />
                  上一科
                </button>

                <select
                  value={currentPageIndex}
                  onChange={e => setCurrentPageIndex(Number(e.target.value))}
                  className="h-8 px-2.5 text-xs font-semibold text-slate-900 border border-slate-300 rounded-lg bg-white min-w-[230px]"
                >
                  {orderedDepartments.map((d, idx) => (
                    <option key={d.department} value={idx}>
                      第 {idx + 1}/{orderedDepartments.length} 页 · {d.department} ({d.utilizationRatePct.toFixed(1)}%)
                    </option>
                  ))}
                </select>

                <button
                  type="button"
                  onClick={() =>
                    setCurrentPageIndex(p => (p < orderedDepartments.length - 1 ? p + 1 : 0))
                  }
                  className="h-8 px-2.5 text-xs font-medium text-slate-700 bg-white hover:bg-slate-50 border border-slate-300 rounded-lg inline-flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer"
                  title="下一科室（支持键盘右箭头）"
                >
                  下一科
                  <ChevronRight className="w-3.5 h-3.5" />
                </button>
              </div>
            )}

            {/* 时间口径 */}
            <div className="inline-flex p-0.5 bg-slate-100 rounded-lg text-xs">
              <button
                type="button"
                onClick={() => setScope('all')}
                className={`px-2.5 py-1.5 rounded-md font-medium whitespace-nowrap cursor-pointer ${
                  scope === 'all' ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                全周期汇总
              </button>
              <button
                type="button"
                onClick={() => setScope('month')}
                className={`px-2.5 py-1.5 rounded-md font-medium whitespace-nowrap cursor-pointer ${
                  scope === 'month' ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                按月度查看
              </button>
            </div>

            {scope === 'month' && (
              <input
                type="month"
                value={month}
                onChange={e => setMonth(e.target.value)}
                className="h-8 px-2 text-xs border border-slate-300 rounded-lg font-mono tabular-nums bg-white"
              />
            )}

            <select
              value={sortBy}
              onChange={e => setSortBy(e.target.value as any)}
              className="h-8 px-2.5 text-xs border border-slate-300 rounded-lg bg-white text-slate-700"
            >
              <option value="util_desc">排序：利用率由高到低</option>
              <option value="util_asc">排序：利用率由低到高</option>
              <option value="count_desc">排序：在用设备台数</option>
              <option value="hours_desc">排序：实测开机总时长</option>
              <option value="name_asc">排序：科室名称拼音</option>
            </select>

            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={deptSearch}
                onChange={e => {
                  setDeptSearch(e.target.value);
                  setCurrentPageIndex(0);
                }}
                placeholder="筛选科室..."
                className="h-8 pl-8 pr-2.5 text-xs border border-slate-300 rounded-lg w-36 focus:outline-none focus:border-blue-500"
              />
            </div>
          </div>

          {/* 右侧：视图切换与导出 */}
          <div className="flex items-center gap-2 shrink-0 flex-wrap">
            <div className="inline-flex border border-slate-300 rounded-lg overflow-hidden text-xs">
              <button
                type="button"
                onClick={() => setViewMode('per_dept_page')}
                className={`px-2.5 h-8 font-medium inline-flex items-center gap-1 whitespace-nowrap cursor-pointer ${
                  viewMode === 'per_dept_page'
                    ? 'bg-slate-900 text-white'
                    : 'bg-white text-slate-600 hover:bg-slate-50'
                }`}
              >
                <LayoutPanelTop className="w-3.5 h-3.5" />
                每科一页专览
              </button>
              <button
                type="button"
                onClick={() => setViewMode('hospital_matrix')}
                className={`px-2.5 h-8 font-medium inline-flex items-center gap-1 whitespace-nowrap cursor-pointer ${
                  viewMode === 'hospital_matrix'
                    ? 'bg-slate-900 text-white'
                    : 'bg-white text-slate-600 hover:bg-slate-50'
                }`}
              >
                <Table2 className="w-3.5 h-3.5" />
                全院科室总表
              </button>
            </div>

            {viewMode === 'per_dept_page' && currentDept && (
              <button
                type="button"
                onClick={() => window.print()}
                className="h-8 px-2.5 text-xs font-medium text-slate-700 bg-white hover:bg-slate-50 border border-slate-300 rounded-lg inline-flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Printer className="w-3.5 h-3.5" />
                打印本页
              </button>
            )}

            <button
              type="button"
              onClick={handleExportHospitalCsv}
              className="h-8 px-2.5 text-xs font-medium text-slate-700 bg-white hover:bg-slate-50 border border-slate-300 rounded-lg inline-flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              导出全院 CSV
            </button>

            <button
              type="button"
              onClick={() => void fetchUtilization()}
              className="h-8 px-2.5 text-xs font-medium text-slate-700 bg-white hover:bg-slate-50 border border-slate-300 rounded-lg inline-flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              刷新
            </button>
          </div>
        </div>

        {/* 科室页签直达索引条（每科一页快速切换） */}
        {viewMode === 'per_dept_page' && orderedDepartments.length > 0 && (
          <div className="pt-2.5 border-t border-slate-100 flex items-center gap-1.5 overflow-x-auto pb-0.5">
            <span className="text-[11px] font-medium text-slate-400 whitespace-nowrap shrink-0 mr-1">
              科室专页 ({orderedDepartments.length})：
            </span>
            {orderedDepartments.map((d, idx) => {
              const active = idx === currentPageIndex;
              const tier = LOAD_TIER_META[d.loadTier];
              return (
                <button
                  key={d.department}
                  type="button"
                  onClick={() => setCurrentPageIndex(idx)}
                  className={`px-2.5 py-1 text-xs rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer inline-flex items-center gap-1.5 ${
                    active
                      ? 'bg-slate-900 text-white font-semibold'
                      : 'bg-slate-50 hover:bg-slate-100 text-slate-700 border border-slate-200'
                  }`}
                >
                  <span>{d.department}</span>
                  <span
                    className={`font-mono tabular-nums text-[11px] ${
                      active ? 'text-slate-200' : tier.textClass
                    }`}
                  >
                    {d.utilizationRatePct.toFixed(0)}%
                  </span>
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* 视图 A：每科一页独立展示专页 */}
      {viewMode === 'per_dept_page' ? (
        !currentDept ? (
          <div className="bg-white border border-slate-200 rounded-xl p-12 text-center text-xs text-slate-400">
            当前筛选条件下无匹配科室，请清空科室搜索关键词。
          </div>
        ) : (
          (() => {
            const tier = LOAD_TIER_META[currentDept.loadTier];
            const rank = hospitalRankMap.get(currentDept.department) || currentPageIndex + 1;
            const deltaVsHospital =
              Math.round((currentDept.utilizationRatePct - summary.hospitalUtilizationRatePct) * 10) / 10;

            const overloadCount = currentDept.devices.filter(d => d.loadTier === 'overload').length;
            const optimalCount = currentDept.devices.filter(d => d.loadTier === 'optimal').length;
            const moderateCount = currentDept.devices.filter(d => d.loadTier === 'moderate').length;
            const lowOrOffCount = currentDept.devices.filter(
              d => d.loadTier === 'underutilized' || d.loadTier === 'offline'
            ).length;

            const totalActive = Math.max(1, currentDept.totalActiveCount);
            const normalPct = (currentDept.normalCount / totalActive) * 100;
            const maintPct = (currentDept.maintenanceCount / totalActive) * 100;
            const faultPct = (currentDept.faultCount / totalActive) * 100;
            const sealedPct = (currentDept.sealedCount / totalActive) * 100;

            const topHotDevices = currentDept.devices.slice(0, 3);
            const attentionDevices = currentDept.devices
              .filter(d => d.status === '故障待修' || d.isSealed || d.utilizationRatePct < 30)
              .slice(0, 3);

            return (
              <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
                {/* 1. 单科专页报头 */}
                <div className="px-6 py-5 border-b border-slate-200 flex flex-col md:flex-row md:items-center justify-between gap-4">
                  <div className="space-y-1">
                    <div className="flex items-center gap-2 text-xs text-slate-500 font-mono tabular-nums">
                      <span>
                        科室专页 {String(currentPageIndex + 1).padStart(2, '0')} /{' '}
                        {String(orderedDepartments.length).padStart(2, '0')}
                      </span>
                      <span>·</span>
                      <span>
                        统计口径：{scope === 'month' ? `${data.month} 月度` : '全周期累计'}（基准{' '}
                        {data.benchmarkHoursPerDay}h/日 · {data.benchmarkHoursPerMonth}h/月）
                      </span>
                    </div>
                    <div className="flex items-center gap-2.5 flex-wrap">
                      <Building2 className="w-5 h-5 text-slate-700 shrink-0" />
                      <h2 className="text-xl font-bold text-slate-900 tracking-tight">
                        {currentDept.department} — 设备使用情况与利用率报告
                      </h2>
                    </div>
                    <p className="text-xs text-slate-600">{tier.advice}</p>
                  </div>

                  {/* 右侧核心利用率主读数 */}
                  <div className="flex items-center gap-6 shrink-0 border-t md:border-t-0 pt-3 md:pt-0 border-slate-100">
                    <div className="text-left md:text-right">
                      <div className="text-[11px] text-slate-500">全院利用率排名</div>
                      <div className="text-sm font-bold font-mono tabular-nums text-slate-900 mt-0.5">
                        第 {rank} / {summary.departmentCount} 名
                      </div>
                      <div
                        className={`text-[11px] font-mono tabular-nums mt-0.5 ${
                          deltaVsHospital >= 0 ? 'text-emerald-700' : 'text-amber-700'
                        }`}
                      >
                        较院均 ({summary.hospitalUtilizationRatePct.toFixed(1)}%){' '}
                        {deltaVsHospital >= 0 ? `+${deltaVsHospital.toFixed(1)}%` : `${deltaVsHospital.toFixed(1)}%`}
                      </div>
                    </div>

                    <div className="h-10 w-px bg-slate-200 hidden md:block" />

                    <div className="text-right">
                      <div className={`text-3xl font-bold font-mono tabular-nums leading-none ${tier.textClass}`}>
                        {currentDept.utilizationRatePct.toFixed(1)}%
                      </div>
                      <div className={`text-xs font-semibold mt-1 ${tier.textClass}`}>{tier.label}</div>
                    </div>
                  </div>
                </div>

                {/* 2. 本科室 6 项核心指标横条（单层线框，无嵌套卡片） */}
                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 divide-y sm:divide-y-0 sm:divide-x divide-slate-200 border-b border-slate-200 bg-slate-50/40">
                  <div className="p-4">
                    <div className="text-[11px] text-slate-500">在用设备总数</div>
                    <div className="mt-1 text-lg font-bold font-mono tabular-nums text-slate-900">
                      {currentDept.totalActiveCount} <span className="text-xs font-normal text-slate-500">台</span>
                    </div>
                    <div className="mt-0.5 text-[11px] text-slate-500 font-mono tabular-nums">
                      报废销账 {currentDept.scrappedCount} 台
                    </div>
                  </div>

                  <div className="p-4">
                    <div className="text-[11px] text-slate-500">设备在用完好率</div>
                    <div className="mt-1 text-lg font-bold font-mono tabular-nums text-emerald-700">
                      {currentDept.intactRatePct.toFixed(1)}%
                    </div>
                    <div className="mt-0.5 text-[11px] text-slate-500 font-mono tabular-nums">
                      正常 {currentDept.normalCount} · 故障{' '}
                      <span className={currentDept.faultCount > 0 ? 'text-rose-600 font-semibold' : ''}>
                        {currentDept.faultCount}
                      </span>
                    </div>
                  </div>

                  <div className="p-4">
                    <div className="text-[11px] text-slate-500">在用资产总原值</div>
                    <div className="mt-1 text-lg font-bold font-mono tabular-nums text-slate-900">
                      ¥{formatWan(currentDept.totalAssetValue)}
                    </div>
                    <div className="mt-0.5 text-[11px] text-slate-500 font-mono tabular-nums">
                      实测覆盖 {currentDept.telemetryCoveredCount}/{currentDept.totalActiveCount} 台
                    </div>
                  </div>

                  <div className="p-4">
                    <div className="text-[11px] text-slate-500">实测累计开机时长</div>
                    <div className="mt-1 text-lg font-bold font-mono tabular-nums text-blue-700">
                      {currentDept.totalRunHours.toFixed(1)}{' '}
                      <span className="text-xs font-normal text-slate-500">h</span>
                    </div>
                    <div className="mt-0.5 text-[11px] text-slate-500 font-mono tabular-nums">
                      非计划停机 {currentDept.totalDowntimeMinutes} 分钟
                    </div>
                  </div>

                  <div className="p-4">
                    <div className="text-[11px] text-slate-500">累计诊疗/检查人次</div>
                    <div className="mt-1 text-lg font-bold font-mono tabular-nums text-slate-900">
                      {currentDept.totalExamCount.toLocaleString('zh-CN')}
                    </div>
                    <div className="mt-0.5 text-[11px] text-slate-500 font-mono tabular-nums">
                      未闭环在修工单 {currentDept.openWorkOrderCount} 单
                    </div>
                  </div>

                  <div className="p-4">
                    <div className="text-[11px] text-slate-500">实测业务收入</div>
                    <div className="mt-1 text-lg font-bold font-mono tabular-nums text-slate-900">
                      ¥{formatWan(currentDept.totalRevenue)}
                    </div>
                    <div className="mt-0.5 text-[11px] text-slate-500 font-mono tabular-nums">
                      实测均率{' '}
                      {currentDept.telemetryAvgUtilizationPct !== null
                        ? `${currentDept.telemetryAvgUtilizationPct.toFixed(1)}%`
                        : '待登记'}
                    </div>
                  </div>
                </div>

                {/* 3. 双栏可视化分析区：左-利用率标尺与负荷分层 / 右-设备运行状态构成与重点提示 */}
                <div className="grid grid-cols-1 lg:grid-cols-2 divide-y lg:divide-y-0 lg:divide-x divide-slate-200 border-b border-slate-200">
                  {/* 左栏：本科室利用率标尺 + 负荷分层 */}
                  <div className="p-5 space-y-4">
                    <div>
                      <div className="flex items-center justify-between text-xs mb-2">
                        <span className="font-bold text-slate-900">科室利用率标尺与院均对标</span>
                        <span className="font-mono tabular-nums text-slate-500">
                          全院均值 {summary.hospitalUtilizationRatePct.toFixed(1)}%
                        </span>
                      </div>
                      <div className="relative h-4 bg-slate-100 rounded-sm overflow-hidden">
                        <div
                          className={`h-full ${tier.barClass} transition-all duration-200`}
                          style={{ width: `${Math.min(100, Math.max(2, currentDept.utilizationRatePct))}%` }}
                        />
                        {/* 50% / 80% 基准线 */}
                        <div className="absolute top-0 bottom-0 w-px bg-slate-400/70" style={{ left: '50%' }} />
                        <div className="absolute top-0 bottom-0 w-px bg-rose-500/70" style={{ left: '80%' }} />
                        {/* 全院均值刻度线 */}
                        <div
                          className="absolute top-0 bottom-0 w-0.5 bg-slate-900"
                          style={{ left: `${Math.min(99, Math.max(1, summary.hospitalUtilizationRatePct))}%` }}
                          title={`全院平均利用率 ${summary.hospitalUtilizationRatePct.toFixed(1)}%`}
                        />
                      </div>
                      <div className="mt-1.5 flex items-center justify-between text-[11px] text-slate-400 font-mono tabular-nums">
                        <span>0%</span>
                        <span>25% 闲置线</span>
                        <span>50% 达标线</span>
                        <span>80% 满载线</span>
                        <span>100%</span>
                      </div>
                    </div>

                    {/* 科室内设备负荷分层分布 */}
                    <div className="space-y-2 pt-1">
                      <div className="text-xs font-bold text-slate-900">本科室设备负荷区间分布</div>
                      {[
                        {
                          label: '高负荷满载 (≥80%)',
                          count: overloadCount,
                          barClass: 'bg-rose-600',
                          textClass: 'text-rose-700'
                        },
                        {
                          label: '高效运行 (50%–79%)',
                          count: optimalCount,
                          barClass: 'bg-emerald-600',
                          textClass: 'text-emerald-700'
                        },
                        {
                          label: '中低负荷 (25%–49%)',
                          count: moderateCount,
                          barClass: 'bg-amber-500',
                          textClass: 'text-amber-700'
                        },
                        {
                          label: '低效闲置 / 停机 (<25%)',
                          count: lowOrOffCount,
                          barClass: 'bg-slate-400',
                          textClass: 'text-slate-600'
                        }
                      ].map(row => {
                        const pct = Math.round((row.count / totalActive) * 100);
                        return (
                          <div key={row.label} className="flex items-center gap-3 text-xs">
                            <span className="w-40 text-slate-600 shrink-0">{row.label}</span>
                            <div className="flex-1 h-2 bg-slate-100 rounded-xs overflow-hidden">
                              <div className={`h-full ${row.barClass}`} style={{ width: `${pct}%` }} />
                            </div>
                            <span
                              className={`w-20 text-right font-mono tabular-nums font-medium shrink-0 ${row.textClass}`}
                            >
                              {row.count} 台 ({pct}%)
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  </div>

                  {/* 右栏：设备实时状态结构 + 重点关注单机 */}
                  <div className="p-5 space-y-4">
                    <div>
                      <div className="flex items-center justify-between text-xs mb-2">
                        <span className="font-bold text-slate-900">本科室设备实时运行状态分布</span>
                        <span className="font-mono tabular-nums text-slate-500">
                          外借共享 {currentDept.lentOutCount} 台
                        </span>
                      </div>
                      <div className="h-4 bg-slate-100 rounded-sm overflow-hidden flex">
                        {normalPct > 0 && (
                          <div
                            className="bg-emerald-500 h-full"
                            style={{ width: `${normalPct}%` }}
                            title={`正常运行 ${currentDept.normalCount} 台`}
                          />
                        )}
                        {maintPct > 0 && (
                          <div
                            className="bg-blue-500 h-full"
                            style={{ width: `${maintPct}%` }}
                            title={`维护保养中 ${currentDept.maintenanceCount} 台`}
                          />
                        )}
                        {faultPct > 0 && (
                          <div
                            className="bg-rose-500 h-full"
                            style={{ width: `${faultPct}%` }}
                            title={`故障待修 ${currentDept.faultCount} 台`}
                          />
                        )}
                        {sealedPct > 0 && (
                          <div
                            className="bg-slate-400 h-full"
                            style={{ width: `${sealedPct}%` }}
                            title={`已封存停用 ${currentDept.sealedCount} 台`}
                          />
                        )}
                      </div>
                      <div className="mt-2 grid grid-cols-4 gap-2 text-xs font-mono tabular-nums">
                        <div>
                          <span className="text-emerald-700 font-semibold">正常 {currentDept.normalCount}</span>
                          <span className="text-slate-400 ml-1">({Math.round(normalPct)}%)</span>
                        </div>
                        <div>
                          <span className="text-blue-700 font-semibold">维保 {currentDept.maintenanceCount}</span>
                          <span className="text-slate-400 ml-1">({Math.round(maintPct)}%)</span>
                        </div>
                        <div>
                          <span className={currentDept.faultCount > 0 ? 'text-rose-600 font-semibold' : 'text-slate-600'}>
                            故障 {currentDept.faultCount}
                          </span>
                          <span className="text-slate-400 ml-1">({Math.round(faultPct)}%)</span>
                        </div>
                        <div>
                          <span className="text-slate-600 font-semibold">封存 {currentDept.sealedCount}</span>
                          <span className="text-slate-400 ml-1">({Math.round(sealedPct)}%)</span>
                        </div>
                      </div>
                    </div>

                    {/* 高负荷主力设备 vs 需关注低效/故障设备 */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-1 border-t border-slate-100 text-xs">
                      <div className="space-y-1.5">
                        <div className="font-bold text-slate-800">本科室高负荷主力 TOP 3</div>
                        {topHotDevices.map(d => (
                          <div key={d.equipmentId} className="flex items-center justify-between gap-2">
                            <span className="text-slate-700 truncate" title={d.name}>
                              {d.name}
                            </span>
                            <span
                              className={`font-mono tabular-nums font-semibold shrink-0 ${
                                LOAD_TIER_META[d.loadTier].textClass
                              }`}
                            >
                              {d.utilizationRatePct.toFixed(1)}%
                            </span>
                          </div>
                        ))}
                      </div>

                      <div className="space-y-1.5">
                        <div className="font-bold text-slate-800">停机 / 低效需关注设备</div>
                        {attentionDevices.length === 0 ? (
                          <div className="text-emerald-700">本科室当前无停机或明显闲置设备</div>
                        ) : (
                          attentionDevices.map(d => (
                            <div key={d.equipmentId} className="flex items-center justify-between gap-2">
                              <span className="text-slate-700 truncate" title={d.name}>
                                {d.name}
                              </span>
                              <span className="font-mono tabular-nums text-rose-600 shrink-0">
                                {d.status === '故障待修'
                                  ? '故障待修'
                                  : d.isSealed
                                    ? '已封存'
                                    : `${d.utilizationRatePct.toFixed(1)}%`}
                              </span>
                            </div>
                          ))
                        )}
                      </div>
                    </div>
                  </div>
                </div>

                {/* 4. 本科室逐台设备使用情况明细表 */}
                <div className="px-5 py-3 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2.5 bg-slate-50/50">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-xs font-bold text-slate-900">
                      {currentDept.department} · 逐台设备使用与利用率清单 ({filteredCurrentDevices.length} 台)
                    </span>
                    <div className="inline-flex p-0.5 bg-slate-200/70 rounded-md text-[11px]">
                      {[
                        { key: 'all', label: `全部 (${currentDept.devices.length})` },
                        { key: 'telemetry', label: `仅实测 (${currentDept.telemetryCoveredCount})` },
                        { key: 'overload', label: `高负荷 (${overloadCount})` },
                        { key: 'low_or_offline', label: `中低/停机 (${moderateCount + lowOrOffCount})` }
                      ].map(f => (
                        <button
                          key={f.key}
                          type="button"
                          onClick={() => setDeviceSubFilter(f.key as any)}
                          className={`px-2 py-1 rounded font-medium whitespace-nowrap cursor-pointer ${
                            deviceSubFilter === f.key
                              ? 'bg-white text-slate-900 shadow-2xs'
                              : 'text-slate-600 hover:text-slate-900'
                          }`}
                        >
                          {f.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="flex items-center gap-2 print:hidden">
                    <div className="relative">
                      <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                      <input
                        type="text"
                        value={deviceKeyword}
                        onChange={e => setDeviceKeyword(e.target.value)}
                        placeholder="搜索本科室设备/型号/资产号..."
                        className="h-7 pl-8 pr-2.5 text-xs border border-slate-300 rounded-md w-52 bg-white focus:outline-none focus:border-blue-500"
                      />
                    </div>
                    <button
                      type="button"
                      onClick={handleExportCurrentDeptCsv}
                      className="h-7 px-2.5 text-xs font-medium text-slate-700 bg-white hover:bg-slate-50 border border-slate-300 rounded-md inline-flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      <FileSpreadsheet className="w-3.5 h-3.5" />
                      导出本科室明细
                    </button>
                  </div>
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="bg-slate-50 border-b border-slate-200 text-slate-600">
                        <th className="py-2.5 px-4 font-semibold">设备名称 / 型号 / 位置</th>
                        <th className="py-2.5 px-3 font-semibold">资产编号 / 原值</th>
                        <th className="py-2.5 px-3 font-semibold">实时状态</th>
                        <th className="py-2.5 px-3 font-semibold">数据来源</th>
                        <th className="py-2.5 px-3 font-semibold text-right">实测开机(h)</th>
                        <th className="py-2.5 px-3 font-semibold text-right">诊疗人次</th>
                        <th className="py-2.5 px-3 font-semibold text-right">停机 / 自检</th>
                        <th className="py-2.5 px-3 font-semibold w-44">单机利用率</th>
                        <th className="py-2.5 px-4 font-semibold text-right print:hidden">操作</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {filteredCurrentDevices.length === 0 ? (
                        <tr>
                          <td colSpan={9} className="py-10 text-center text-slate-400">
                            当前过滤条件下本科室无匹配设备。
                          </td>
                        </tr>
                      ) : (
                        filteredCurrentDevices.map(dev => {
                          const dTier = LOAD_TIER_META[dev.loadTier];
                          const srcMeta = DATA_SOURCE_LABEL[dev.dataSource];
                          const matchedEq = equipmentList.find(e => e.id === dev.equipmentId);

                          return (
                            <tr key={dev.equipmentId} className="hover:bg-slate-50/70">
                              <td className="py-2.5 px-4 max-w-xs">
                                <div className="font-semibold text-slate-900 truncate" title={dev.name}>
                                  {dev.name}
                                </div>
                                <div className="text-[11px] text-slate-500 truncate">
                                  {dev.model} · {dev.location}
                                </div>
                              </td>
                              <td className="py-2.5 px-3 font-mono tabular-nums whitespace-nowrap">
                                <div className="text-slate-800">{dev.assetNo}</div>
                                <div className="text-[11px] text-slate-400">¥{formatWan(dev.purchasePrice)}</div>
                              </td>
                              <td className="py-2.5 px-3 whitespace-nowrap">
                                <span
                                  className={`font-medium ${
                                    dev.status === '故障待修'
                                      ? 'text-rose-600 font-semibold'
                                      : dev.isSealed
                                        ? 'text-amber-700'
                                        : dev.status === '维护保养中'
                                          ? 'text-blue-700'
                                          : 'text-emerald-700'
                                  }`}
                                >
                                  {dev.status}
                                </span>
                                {dev.isLentOut && dev.lentToDepartment && (
                                  <div className="text-[11px] text-indigo-600">外借至 {dev.lentToDepartment}</div>
                                )}
                                {dev.openRepairCount > 0 && (
                                  <div className="text-[11px] text-rose-600">在修工单 {dev.openRepairCount}</div>
                                )}
                              </td>
                              <td className="py-2.5 px-3 whitespace-nowrap">
                                <div className={`font-medium ${srcMeta.className}`}>{srcMeta.text}</div>
                                {dev.lastUsedDate && (
                                  <div className="text-[11px] text-slate-400 font-mono">{dev.lastUsedDate}</div>
                                )}
                              </td>
                              <td className="py-2.5 px-3 text-right font-mono tabular-nums font-medium text-blue-700">
                                {dev.loggedRunHours > 0 ? `${dev.loggedRunHours.toFixed(1)} h` : '—'}
                              </td>
                              <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-800">
                                {dev.examCount > 0 ? dev.examCount.toLocaleString('zh-CN') : '—'}
                              </td>
                              <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-500 whitespace-nowrap">
                                {dev.downtimeMinutes > 0 ? (
                                  <span className="text-rose-600">{dev.downtimeMinutes}分</span>
                                ) : (
                                  '0分'
                                )}
                                {' / '}
                                {dev.preUsePassRate !== null ? `${dev.preUsePassRate}%` : '—'}
                              </td>
                              <td className="py-2.5 px-3">
                                <div className="flex items-center gap-2">
                                  <div className="flex-1 h-2 bg-slate-100 rounded-xs overflow-hidden">
                                    <div
                                      className={`h-full ${dTier.barClass}`}
                                      style={{
                                        width: `${Math.min(
                                          100,
                                          Math.max(dev.utilizationRatePct > 0 ? 3 : 0, dev.utilizationRatePct)
                                        )}%`
                                      }}
                                    />
                                  </div>
                                  <span
                                    className={`font-mono tabular-nums font-bold w-12 text-right ${dTier.textClass}`}
                                  >
                                    {dev.utilizationRatePct.toFixed(1)}%
                                  </span>
                                </div>
                              </td>
                              <td className="py-2.5 px-4 text-right whitespace-nowrap print:hidden">
                                <div className="inline-flex items-center gap-2.5">
                                  <button
                                    type="button"
                                    onClick={() => handleOpenDeviceLog(dev)}
                                    className="text-xs font-medium text-blue-700 hover:text-blue-900 inline-flex items-center gap-0.5 cursor-pointer"
                                  >
                                    <Plus className="w-3.5 h-3.5" />
                                    登记工时
                                  </button>
                                  {onViewDeviceDetail && matchedEq && (
                                    <button
                                      type="button"
                                      onClick={() => onViewDeviceDetail(matchedEq)}
                                      className="text-xs font-medium text-slate-600 hover:text-slate-900 inline-flex items-center gap-0.5 cursor-pointer"
                                    >
                                      档案
                                      <ExternalLink className="w-3 h-3" />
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

                {/* 5. 单科专页底部翻页栏 */}
                {orderedDepartments.length > 1 && (
                  <div className="px-5 py-3.5 border-t border-slate-200 bg-slate-50/70 flex items-center justify-between gap-3 print:hidden">
                    <button
                      type="button"
                      onClick={() =>
                        setCurrentPageIndex(p => (p > 0 ? p - 1 : orderedDepartments.length - 1))
                      }
                      className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-white hover:bg-slate-100 border border-slate-300 rounded-lg inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                    >
                      <ChevronLeft className="w-3.5 h-3.5" />
                      <span>上一科室：{prevDept?.department}</span>
                    </button>

                    <div className="text-xs font-mono tabular-nums text-slate-500">
                      第 <strong className="text-slate-900">{currentPageIndex + 1}</strong> /{' '}
                      {orderedDepartments.length} 页（支持键盘 ← / → 切换科室）
                    </div>

                    <button
                      type="button"
                      onClick={() =>
                        setCurrentPageIndex(p => (p < orderedDepartments.length - 1 ? p + 1 : 0))
                      }
                      className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-white hover:bg-slate-100 border border-slate-300 rounded-lg inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                    >
                      <span>下一科室：{nextDept?.department}</span>
                      <ChevronRight className="w-3.5 h-3.5" />
                    </button>
                  </div>
                )}
              </div>
            );
          })()
        )
      ) : (
        /* 视图 B：全院科室总览对比表（点击任意行直达该科室专页） */
        <div className="space-y-4">
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="bg-white border border-slate-200 rounded-xl p-4">
              <div className="text-xs text-slate-500">全院设备综合利用率</div>
              <div className="mt-1.5 text-2xl font-bold font-mono tabular-nums text-slate-900">
                {summary.hospitalUtilizationRatePct.toFixed(1)}%
              </div>
              <div className="mt-1 text-[11px] text-slate-500 font-mono tabular-nums">
                {summary.departmentCount} 个科室 · 实测覆盖 {summary.telemetryCoveredDevices}/
                {summary.totalActiveDevices} 台
              </div>
            </div>
            <div className="bg-white border border-slate-200 rounded-xl p-4">
              <div className="text-xs text-slate-500">全院设备完好率</div>
              <div className="mt-1.5 text-2xl font-bold font-mono tabular-nums text-emerald-700">
                {summary.hospitalIntactRatePct.toFixed(1)}%
              </div>
              <div className="mt-1 text-[11px] text-slate-500 font-mono tabular-nums">
                正常 {summary.normalDevices} · 故障 {summary.faultDevices} · 维保 {summary.maintenanceDevices}
              </div>
            </div>
            <div className="bg-white border border-slate-200 rounded-xl p-4">
              <div className="text-xs text-slate-500">实测总开机与诊疗人次</div>
              <div className="mt-1.5 text-2xl font-bold font-mono tabular-nums text-blue-700">
                {summary.totalRunHours.toFixed(1)} h
              </div>
              <div className="mt-1 text-[11px] text-slate-500 font-mono tabular-nums">
                {summary.totalExamCount.toLocaleString('zh-CN')} 人次 · 收入 ¥{formatWan(summary.totalRevenue)}
              </div>
            </div>
            <div className="bg-white border border-slate-200 rounded-xl p-4">
              <div className="text-xs text-slate-500">科室负荷分级统计</div>
              <div className="mt-1.5 text-lg font-bold font-mono tabular-nums text-slate-900">
                <span className="text-rose-700">高负荷 {summary.overloadDeptCount}</span> ·{' '}
                <span className="text-emerald-700">高效 {summary.optimalDeptCount}</span> ·{' '}
                <span className="text-amber-700">低效 {summary.underutilizedDeptCount}</span>
              </div>
              <div className="mt-1 text-[11px] text-slate-500">点击下方任意科室行进入单科专页</div>
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-slate-600">
                    <th className="py-2.5 px-3 font-semibold">页码</th>
                    <th className="py-2.5 px-3 font-semibold">科室名称</th>
                    <th className="py-2.5 px-3 font-semibold text-right">在用台数</th>
                    <th className="py-2.5 px-3 font-semibold text-right">正常 / 故障 / 维保 / 封存</th>
                    <th className="py-2.5 px-3 font-semibold text-right">设备完好率</th>
                    <th className="py-2.5 px-3 font-semibold text-right">实测开机(h)</th>
                    <th className="py-2.5 px-3 font-semibold text-right">诊疗人次</th>
                    <th className="py-2.5 px-3 font-semibold w-44">综合利用率</th>
                    <th className="py-2.5 px-3 font-semibold">负荷诊断</th>
                    <th className="py-2.5 px-3 font-semibold text-right">操作</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {orderedDepartments.map((r, idx) => {
                    const tier = LOAD_TIER_META[r.loadTier];
                    return (
                      <tr key={r.department} className="hover:bg-slate-50/70">
                        <td className="py-2.5 px-3 font-mono tabular-nums text-slate-400">
                          第 {String(idx + 1).padStart(2, '0')} 页
                        </td>
                        <td className="py-2.5 px-3 font-semibold text-slate-900 whitespace-nowrap">
                          {r.department}
                          <div className="text-[11px] font-normal font-mono text-slate-400">
                            原值 ¥{formatWan(r.totalAssetValue)}
                          </div>
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums font-semibold text-slate-900">
                          {r.totalActiveCount}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums whitespace-nowrap text-slate-600">
                          <span className="text-emerald-700">{r.normalCount}</span>
                          {' / '}
                          <span className={r.faultCount > 0 ? 'text-rose-600 font-semibold' : ''}>
                            {r.faultCount}
                          </span>
                          {' / '}
                          <span>{r.maintenanceCount}</span>
                          {' / '}
                          <span>{r.sealedCount}</span>
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-800">
                          {r.intactRatePct.toFixed(1)}%
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums text-blue-700 font-medium">
                          {r.totalRunHours.toFixed(1)}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-800">
                          {r.totalExamCount.toLocaleString('zh-CN')}
                        </td>
                        <td className="py-2.5 px-3">
                          <div className="flex items-center gap-2">
                            <div className="flex-1 h-2 bg-slate-100 rounded-xs overflow-hidden">
                              <div
                                className={`h-full ${tier.barClass}`}
                                style={{ width: `${Math.min(100, Math.max(2, r.utilizationRatePct))}%` }}
                              />
                            </div>
                            <span
                              className={`font-mono tabular-nums font-bold w-12 text-right ${tier.textClass}`}
                            >
                              {r.utilizationRatePct.toFixed(1)}%
                            </span>
                          </div>
                        </td>
                        <td className={`py-2.5 px-3 font-medium whitespace-nowrap ${tier.textClass}`}>
                          {tier.label}
                        </td>
                        <td className="py-2.5 px-3 text-right whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => {
                              setCurrentPageIndex(idx);
                              setViewMode('per_dept_page');
                            }}
                            className="px-2.5 py-1 text-xs font-medium text-blue-700 hover:bg-blue-50 border border-blue-200 rounded whitespace-nowrap cursor-pointer"
                          >
                            打开科室专页
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* 快捷开机工时补录弹窗 */}
      {quickLogTarget && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4 print:hidden">
          <div className="bg-white rounded-xl border border-slate-200 max-w-md w-full p-5 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div>
                <h3 className="text-sm font-bold text-slate-900 flex items-center gap-1.5">
                  <Clock className="w-4 h-4 text-blue-600" />
                  <span>补录单机开机运行实绩</span>
                </h3>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  {quickLogTarget.department} · {quickLogTarget.name} ({quickLogTarget.assetNo})
                </p>
              </div>
              <button
                type="button"
                onClick={() => setQuickLogTarget(null)}
                className="text-slate-400 hover:text-slate-600 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveQuickLog} className="space-y-3 text-xs">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-medium text-slate-700 mb-1">使用日期</label>
                  <input
                    type="date"
                    value={logDate}
                    onChange={e => setLogDate(e.target.value)}
                    required
                    className="w-full px-2.5 py-2 border border-slate-300 rounded-lg font-mono"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">当日开机时长 (小时)</label>
                  <input
                    type="number"
                    min="0"
                    max="24"
                    step="0.5"
                    value={logRunHours}
                    onChange={e => setLogRunHours(e.target.value)}
                    required
                    className="w-full px-2.5 py-2 border border-slate-300 rounded-lg font-mono"
                  />
                </div>
              </div>

              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block font-medium text-slate-700 mb-1">检查/治疗人次</label>
                  <input
                    type="number"
                    min="0"
                    value={logExamCount}
                    onChange={e => setLogExamCount(e.target.value)}
                    className="w-full px-2.5 py-2 border border-slate-300 rounded-lg font-mono"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">实绩收入 (元)</label>
                  <input
                    type="number"
                    min="0"
                    value={logRevenue}
                    onChange={e => setLogRevenue(e.target.value)}
                    className="w-full px-2.5 py-2 border border-slate-300 rounded-lg font-mono"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">异常停机 (分钟)</label>
                  <input
                    type="number"
                    min="0"
                    value={logDowntime}
                    onChange={e => setLogDowntime(e.target.value)}
                    className="w-full px-2.5 py-2 border border-slate-300 rounded-lg font-mono"
                  />
                </div>
              </div>

              <label className="flex items-center gap-2 text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={logPreUsePassed}
                  onChange={e => setLogPreUsePassed(e.target.checked)}
                />
                <span>开机前外观、报警联锁与质控自检正常通过</span>
              </label>

              <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setQuickLogTarget(null)}
                  className="px-3.5 py-2 text-xs font-medium text-slate-600 border border-slate-200 rounded-lg hover:bg-slate-50 cursor-pointer"
                >
                  取消
                </button>
                <button
                  type="submit"
                  disabled={logSaving}
                  className="px-4 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg cursor-pointer disabled:opacity-50"
                >
                  {logSaving ? '保存并重算中...' : '保存并刷新本科室利用率'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
