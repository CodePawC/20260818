import React, { useState, useEffect, useMemo, useCallback } from 'react';
import {
  Activity,
  GraduationCap,
  ShieldCheck,
  Plus,
  Search,
  RefreshCw,
  X,
  ClipboardCheck
} from 'lucide-react';
import type { AuthUser, MedicalEquipment } from '../../types';
import type {
  CommissioningGateStatus,
  EquipmentUsageLog,
  EquipmentUsageSummaryItem
} from '../../types/lifecycleLoopTypes';
import { EquipmentAcceptanceModal } from '../EquipmentAcceptanceModal';
import { DepartmentUtilizationPanel } from './DepartmentUtilizationPanel';

interface UsageAndTrainingCenterViewProps {
  equipmentList: MedicalEquipment[];
  currentUser?: AuthUser;
  onEquipmentUpdated?: (updated: MedicalEquipment) => void;
  onViewDeviceDetail?: (device: MedicalEquipment) => void;
  onNavigateToTraining?: () => void;
  showToast?: (message: string, type?: 'success' | 'info' | 'warning') => void;
}

const GATE_STATUS_LABELS: Record<CommissioningGateStatus, string> = {
  pending_acceptance: '待开箱三证核验',
  unboxing_passed: '已开箱 · 待安装性能检测',
  tech_tested: '已检测 · 待临床培训考核',
  trained_ready: '三步齐备 · 待五方转固启用',
  commissioned: '已完成转固启用',
  rectification_required: '不合格 · 限期整改（暂缓付款）'
};

export const UsageAndTrainingCenterView: React.FC<UsageAndTrainingCenterViewProps> = ({
  equipmentList,
  currentUser,
  onEquipmentUpdated,
  onViewDeviceDetail,
  onNavigateToTraining,
  showToast
}) => {
  const [activeSubTab, setActiveSubTab] = useState<'dept_utilization' | 'usage' | 'commissioning'>('dept_utilization');
  const [utilizationRefreshTick, setUtilizationRefreshTick] = useState<number>(0);
  const [loading, setLoading] = useState<boolean>(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [usageLogs, setUsageLogs] = useState<EquipmentUsageLog[]>([]);
  const [usageSummaries, setUsageSummaries] = useState<EquipmentUsageSummaryItem[]>([]);

  // 筛选状态
  const [usageSearch, setUsageSearch] = useState<string>('');
  const [showCommissionedHistory, setShowCommissionedHistory] = useState<boolean>(false);

  // 打开验收与培训门禁弹窗
  const [acceptanceEquipment, setAcceptanceEquipment] = useState<MedicalEquipment | null>(null);
  const [acceptanceInitialMode, setAcceptanceInitialMode] = useState<'paper' | 'training_paper' | 'unboxing' | 'technical'>('paper');

  // 新建使用日志弹窗
  const [isLogModalOpen, setIsLogModalOpen] = useState<boolean>(false);
  const [logEqSearch, setLogEqSearch] = useState<string>('');
  const [logEquipmentId, setLogEquipmentId] = useState<string>('');
  const [logDate, setLogDate] = useState<string>(() => new Date().toISOString().slice(0, 10));
  const [logShift, setLogShift] = useState<'白班' | '夜班' | '全天汇总'>('全天汇总');
  const [logPreUsePassed, setLogPreUsePassed] = useState<boolean>(true);
  const [logRunHours, setLogRunHours] = useState<string>('7.5');
  const [logExamCount, setLogExamCount] = useState<string>('24');
  const [logRevenue, setLogRevenue] = useState<string>('3840');
  const [logDowntime, setLogDowntime] = useState<string>('0');
  const [logAbnormalNote, setLogAbnormalNote] = useState<string>('');
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);

  const fetchAllData = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const usageRes = await fetch('/api/lifecycle/usage-logs');
      const usageJson = await usageRes.json();
      if (!usageRes.ok || !usageJson?.success) {
        throw new Error(usageJson?.error || '读取临床使用日志失败');
      }
      setUsageLogs(usageJson.data || []);
      setUsageSummaries(usageJson.summaries || []);
    } catch (err: any) {
      setLoadError(err?.message || '数据加载异常');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void fetchAllData();
  }, [fetchAllData]);

  // 待转固门禁队列
  const pendingCommissioningEquipment = useMemo(
    () =>
      equipmentList.filter(
        eq => eq.commissioningStatus && eq.commissioningStatus !== 'commissioned'
      ),
    [equipmentList]
  );

  const commissionedEquipment = useMemo(
    () =>
      equipmentList.filter(
        eq => eq.commissioningStatus === 'commissioned' || Boolean(eq.commissioningGate)
      ),
    [equipmentList]
  );

  // 如果存在待转固设备且用户切入页面，优先展示提示计数
  const usageStats = useMemo(() => {
    const totalLogs = usageLogs.length;
    const totalHours = Number(usageLogs.reduce((s, l) => s + Number(l.runHours || 0), 0).toFixed(1));
    const totalExams = usageLogs.reduce((s, l) => s + Number(l.examCount || 0), 0);
    const totalRevenue = Math.round(usageLogs.reduce((s, l) => s + Number(l.actualRevenue || 0), 0));
    const passed = usageLogs.filter(l => l.preUseCheckPassed).length;
    const passRate = totalLogs > 0 ? Math.round((passed / totalLogs) * 100) : 100;
    return { totalLogs, totalHours, totalExams, totalRevenue, passRate };
  }, [usageLogs]);

  const filteredUsageLogs = useMemo(() => {
    if (!usageSearch.trim()) return usageLogs;
    const q = usageSearch.trim().toLowerCase();
    return usageLogs.filter(
      l =>
        l.equipmentName.toLowerCase().includes(q) ||
        l.department.toLowerCase().includes(q) ||
        l.operatorName.toLowerCase().includes(q) ||
        l.logDate.includes(q)
    );
  }, [usageLogs, usageSearch]);

  const filteredUsageSummaries = useMemo(() => {
    if (!usageSearch.trim()) return usageSummaries;
    const q = usageSearch.trim().toLowerCase();
    return usageSummaries.filter(
      s =>
        s.equipmentName.toLowerCase().includes(q) ||
        s.department.toLowerCase().includes(q)
    );
  }, [usageSummaries, usageSearch]);

  const logEquipmentOptions = useMemo(() => {
    const q = logEqSearch.trim().toLowerCase();
    const active = equipmentList.filter(e => e.status !== '停用/报废');
    if (!q) return active.slice(0, 80);
    return active
      .filter(
        e =>
          e.name.toLowerCase().includes(q) ||
          e.department.toLowerCase().includes(q) ||
          (e.assetNo || '').toLowerCase().includes(q) ||
          (e.model || '').toLowerCase().includes(q)
      )
      .slice(0, 80);
  }, [equipmentList, logEqSearch]);

  // 提交使用运行日志
  const handleSubmitUsageLog = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!logEquipmentId) {
      showToast?.('请先选择要登记的在用设备', 'warning');
      return;
    }
    const eq = equipmentList.find(item => item.id === logEquipmentId);
    setIsSubmitting(true);
    try {
      const res = await fetch('/api/lifecycle/usage-logs', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          equipmentId: logEquipmentId,
          equipmentName: eq?.name,
          equipmentModel: eq?.model,
          department: eq?.department,
          logDate,
          shift: logShift,
          operatorName: currentUser?.name || '临床操作员',
          preUseCheckPassed: logPreUsePassed,
          runHours: Number(logRunHours) || 0,
          examCount: Number(logExamCount) || 0,
          actualRevenue: Number(logRevenue) || 0,
          downtimeMinutes: Number(logDowntime) || 0,
          abnormalNote: logAbnormalNote.trim(),
          source: 'manual'
        })
      });
      const json = await res.json();
      if (!res.ok || !json?.success) {
        throw new Error(json?.error || '提交使用日志失败');
      }
      setIsLogModalOpen(false);
      setLogAbnormalNote('');
      showToast?.(`已登记【${eq?.name || '设备'}】临床开机与使用运行日志`, 'success');
      setUtilizationRefreshTick(t => t + 1);
      await fetchAllData();
    } catch (err: any) {
      showToast?.(err?.message || '保存使用日志失败', 'warning');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="space-y-5 pb-12">
      {/* 顶部标题栏 */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 bg-white p-5 rounded-xl border border-slate-200">
        <div className="flex items-center gap-3">
          <div className="w-9 h-9 rounded-lg bg-blue-600 text-white flex items-center justify-center shrink-0">
            <Activity className="w-4.5 h-4.5" />
          </div>
          <div>
            <h1 className="text-lg font-bold text-slate-900 tracking-tight">
              各科室设备使用情况与利用率中心
            </h1>
            <p className="text-xs text-slate-500">
              每科独立一页呈现设备利用率、完好率与单机运行实绩，联动临床开机流水登记与新机四步转固门禁
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0 flex-wrap">
          <button
            type="button"
            onClick={() => void fetchAllData()}
            disabled={loading}
            className="px-3 py-2 text-xs font-medium text-slate-700 bg-white hover:bg-slate-50 border border-slate-200 rounded-lg inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            刷新数据
          </button>
          {onNavigateToTraining && (
            <button
              type="button"
              onClick={onNavigateToTraining}
              className="px-3 py-2 text-xs font-semibold text-blue-700 bg-blue-50 hover:bg-blue-100 border border-blue-200 rounded-lg inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <GraduationCap className="w-3.5 h-3.5" />
              前往设备培训中心
            </button>
          )}
          <button
            type="button"
            onClick={() => setIsLogModalOpen(true)}
            className="px-3.5 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            登记开机使用日志
          </button>
        </div>
      </div>

      {/* 子视图切换栏 */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-2">
        <div className="flex items-center gap-1.5 flex-wrap">
          <button
            type="button"
            onClick={() => setActiveSubTab('dept_utilization')}
            className={`px-3.5 py-2 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              activeSubTab === 'dept_utilization'
                ? 'bg-slate-900 text-white'
                : 'bg-white text-slate-600 border border-slate-200 hover:text-slate-900'
            }`}
          >
            科室利用率报告（每科一页）
          </button>
          <button
            type="button"
            onClick={() => setActiveSubTab('usage')}
            className={`px-3.5 py-2 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              activeSubTab === 'usage'
                ? 'bg-slate-900 text-white'
                : 'bg-white text-slate-600 border border-slate-200 hover:text-slate-900'
            }`}
          >
            开机使用流水登记 ({usageLogs.length})
          </button>
          <button
            type="button"
            onClick={() => setActiveSubTab('commissioning')}
            className={`px-3.5 py-2 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer inline-flex items-center gap-1.5 ${
              activeSubTab === 'commissioning'
                ? 'bg-slate-900 text-white'
                : 'bg-white text-slate-600 border border-slate-200 hover:text-slate-900'
            }`}
          >
            <span>到货待验收与转固门禁</span>
            <span className="font-mono tabular-nums">({pendingCommissioningEquipment.length})</span>
          </button>
        </div>
      </div>

      {loadError && (
        <div className="p-4 rounded-lg bg-rose-50 border border-rose-200 text-xs text-rose-700 flex items-center justify-between">
          <span>{loadError}</span>
          <button
            type="button"
            onClick={() => void fetchAllData()}
            className="px-2.5 py-1 bg-white border border-rose-200 rounded text-rose-700 font-medium cursor-pointer"
          >
            重试
          </button>
        </div>
      )}

      {/* 子视图 0：全院各科室设备使用情况与利用率全景 */}
      {activeSubTab === 'dept_utilization' && (
        <DepartmentUtilizationPanel
          equipmentList={equipmentList}
          onViewDeviceDetail={onViewDeviceDetail}
          onQuickLogUsage={equipmentId => {
            setLogEquipmentId(equipmentId);
            setIsLogModalOpen(true);
          }}
          onUsageLogged={() => void fetchAllData()}
          refreshTrigger={utilizationRefreshTick}
          showToast={showToast}
        />
      )}

      {/* 子视图 1：临床使用与开机运行登记 */}
      {activeSubTab === 'usage' && (
        <div className="space-y-4">
          <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
            <div className="bg-white p-4 rounded-xl border border-slate-200">
              <div className="text-[11px] font-medium text-slate-500">累计使用登记条数</div>
              <div className="mt-1.5 text-xl font-bold font-mono tabular-nums text-slate-900">
                {usageStats.totalLogs} 条
              </div>
              <div className="mt-1 text-[11px] text-slate-400">覆盖 {usageSummaries.length} 台设备</div>
            </div>
            <div className="bg-white p-4 rounded-xl border border-slate-200">
              <div className="text-[11px] font-medium text-slate-500">累计开机运行时长</div>
              <div className="mt-1.5 text-xl font-bold font-mono tabular-nums text-blue-700">
                {usageStats.totalHours} h
              </div>
              <div className="mt-1 text-[11px] text-slate-400">真实临床工作量采集</div>
            </div>
            <div className="bg-white p-4 rounded-xl border border-slate-200">
              <div className="text-[11px] font-medium text-slate-500">累计诊疗/检查人次</div>
              <div className="mt-1.5 text-xl font-bold font-mono tabular-nums text-slate-900">
                {usageStats.totalExams.toLocaleString()} 人次
              </div>
              <div className="mt-1 text-[11px] text-slate-400">可反哺单机效益与扩容评估</div>
            </div>
            <div className="bg-white p-4 rounded-xl border border-slate-200">
              <div className="text-[11px] font-medium text-slate-500">实收业务金额汇总</div>
              <div className="mt-1.5 text-xl font-bold font-mono tabular-nums text-emerald-700">
                ¥{usageStats.totalRevenue.toLocaleString()}
              </div>
              <div className="mt-1 text-[11px] text-slate-400">含手动登记与扫码采集</div>
            </div>
            <div className="bg-white p-4 rounded-xl border border-slate-200">
              <div className="text-[11px] font-medium text-slate-500">开机前自检合格率</div>
              <div className="mt-1.5 text-xl font-bold font-mono tabular-nums text-indigo-700">
                {usageStats.passRate}%
              </div>
              <div className="mt-1 text-[11px] text-slate-400">开机外观与安全联锁核查</div>
            </div>
          </div>

          {/* 搜索条 */}
          <div className="flex items-center justify-between gap-3">
            <h2 className="text-sm font-bold text-slate-900">单机开机负荷与使用实绩汇总</h2>
            <div className="relative w-64">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={usageSearch}
                onChange={e => setUsageSearch(e.target.value)}
                placeholder="搜索设备、科室、操作员或日期..."
                className="w-full pl-8 pr-3 py-1.5 text-xs bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-blue-500"
              />
            </div>
          </div>

          {/* 单机汇总表 */}
          <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left border-collapse">
                <thead className="bg-slate-50 text-slate-600 font-semibold border-b border-slate-200">
                  <tr>
                    <th className="py-3 px-4">设备名称与归属科室</th>
                    <th className="py-3 px-3 text-right">登记次数</th>
                    <th className="py-3 px-3 text-right">累计开机时长</th>
                    <th className="py-3 px-3 text-right">诊疗人次</th>
                    <th className="py-3 px-3 text-right">实收金额</th>
                    <th className="py-3 px-3 w-40">推算日均负荷</th>
                    <th className="py-3 px-3 text-right">自检合格率</th>
                    <th className="py-3 px-4 text-right">最近使用日期</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {filteredUsageSummaries.length === 0 ? (
                    <tr>
                      <td colSpan={8} className="py-8 text-center text-slate-400">
                        暂无单机使用汇总记录
                      </td>
                    </tr>
                  ) : (
                    filteredUsageSummaries.map(item => (
                      <tr key={item.equipmentId} className="hover:bg-slate-50/70">
                        <td className="py-3 px-4">
                          <div className="font-semibold text-slate-900">{item.equipmentName}</div>
                          <div className="text-[11px] text-slate-500">{item.department} · ID {item.equipmentId}</div>
                        </td>
                        <td className="py-3 px-3 text-right font-mono tabular-nums text-slate-700">
                          {item.logCount}
                        </td>
                        <td className="py-3 px-3 text-right font-mono tabular-nums font-semibold text-blue-700">
                          {item.totalRunHours} h
                        </td>
                        <td className="py-3 px-3 text-right font-mono tabular-nums text-slate-800">
                          {item.totalExamCount.toLocaleString()}
                        </td>
                        <td className="py-3 px-3 text-right font-mono tabular-nums text-emerald-700 font-semibold">
                          ¥{item.totalRevenue.toLocaleString()}
                        </td>
                        <td className="py-3 px-3">
                          <div className="flex items-center justify-between text-[11px] font-mono tabular-nums mb-1">
                            <span>{item.estimatedUtilizationRate}%</span>
                          </div>
                          <div className="w-full h-1.5 bg-slate-200 rounded-full overflow-hidden">
                            <div
                              className={`h-full rounded-full ${
                                item.estimatedUtilizationRate >= 85
                                  ? 'bg-amber-500'
                                  : item.estimatedUtilizationRate >= 50
                                  ? 'bg-blue-600'
                                  : 'bg-slate-400'
                              }`}
                              style={{ width: `${Math.min(100, item.estimatedUtilizationRate)}%` }}
                            />
                          </div>
                        </td>
                        <td className="py-3 px-3 text-right font-mono tabular-nums">
                          <span className={item.preUsePassRate < 100 ? 'text-amber-700 font-semibold' : 'text-emerald-700'}>
                            {item.preUsePassRate}%
                          </span>
                        </td>
                        <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-500">
                          {item.lastUsedDate}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {/* 临床使用明细日志 */}
          <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between">
              <h3 className="text-xs font-bold text-slate-900">临床开机自检与使用登记明细</h3>
              <span className="text-[11px] text-slate-400 font-mono tabular-nums">
                共 {filteredUsageLogs.length} 条记录
              </span>
            </div>
            <div className="overflow-x-auto max-h-[380px]">
              <table className="w-full text-xs text-left border-collapse">
                <thead className="sticky top-0 bg-slate-50 text-slate-600 font-semibold border-b border-slate-200">
                  <tr>
                    <th className="py-2.5 px-4">日期与班次</th>
                    <th className="py-2.5 px-3">设备与科室</th>
                    <th className="py-2.5 px-3">操作人</th>
                    <th className="py-2.5 px-3 text-right">开机时长</th>
                    <th className="py-2.5 px-3 text-right">诊疗人次</th>
                    <th className="py-2.5 px-3 text-right">业务收入</th>
                    <th className="py-2.5 px-3">开机自检</th>
                    <th className="py-2.5 px-4">异常与备注</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {filteredUsageLogs.length === 0 ? (
                    <tr>
                      <td colSpan={8} className="py-8 text-center text-slate-400">
                        暂无临床使用日志记录
                      </td>
                    </tr>
                  ) : (
                    filteredUsageLogs.map(log => (
                      <tr key={log.id} className="hover:bg-slate-50/70">
                        <td className="py-2.5 px-4 whitespace-nowrap">
                          <div className="font-mono tabular-nums font-semibold text-slate-800">{log.logDate}</div>
                          <div className="text-[11px] text-slate-400">{log.shift} · {log.id}</div>
                        </td>
                        <td className="py-2.5 px-3">
                          <div className="font-semibold text-slate-900">{log.equipmentName}</div>
                          <div className="text-[11px] text-slate-500">
                            {log.department}{log.equipmentModel ? ` · ${log.equipmentModel}` : ''}
                          </div>
                        </td>
                        <td className="py-2.5 px-3 text-slate-700 whitespace-nowrap">{log.operatorName}</td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-900 whitespace-nowrap">
                          {log.runHours} h
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-800 whitespace-nowrap">
                          {log.examCount}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums text-emerald-700 whitespace-nowrap">
                          ¥{log.actualRevenue.toLocaleString()}
                        </td>
                        <td className="py-2.5 px-3 whitespace-nowrap">
                          {log.preUseCheckPassed ? (
                            <span className="text-emerald-700 font-semibold">合格</span>
                          ) : (
                            <span className="text-rose-600 font-semibold">
                              异常{log.downtimeMinutes ? ` (${log.downtimeMinutes}分)` : ''}
                            </span>
                          )}
                        </td>
                        <td className="py-2.5 px-4 text-slate-500 max-w-xs truncate" title={log.abnormalNote || ''}>
                          {log.abnormalNote || '正常开机运行'}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* 子视图 2：到货待验收与转固门禁队列 */}
      {activeSubTab === 'commissioning' && (
        <div className="space-y-4">
          <div className="bg-white rounded-xl border border-slate-200 p-4 flex flex-wrap items-center justify-between gap-3">
            <div>
              <div className="text-sm font-bold text-slate-900">新采购到货设备四步转固门禁队列</div>
              <div className="text-xs text-slate-500 mt-0.5">
                凡经「合同发票管理」到货建账的新设备均自动进入待验收门禁，需依次完成开箱核验、性能检测与临床培训达标后方可转固启用为「正常运行」
              </div>
            </div>
            <label className="inline-flex items-center gap-2 text-xs text-slate-600 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={showCommissionedHistory}
                onChange={e => setShowCommissionedHistory(e.target.checked)}
                className="rounded border-slate-300 text-blue-600"
              />
              <span>同时显示已转固完成的历史记录 ({commissionedEquipment.length})</span>
            </label>
          </div>

          {(() => {
            const list = showCommissionedHistory
              ? [...pendingCommissioningEquipment, ...commissionedEquipment.filter(c => c.commissioningStatus === 'commissioned')]
              : pendingCommissioningEquipment;

            if (list.length === 0) {
              return (
                <div className="bg-white rounded-xl border border-slate-200 p-10 text-center space-y-2">
                  <ShieldCheck className="w-8 h-8 text-emerald-500 mx-auto" />
                  <div className="text-sm font-semibold text-slate-800">当前无滞留的待验收转固设备</div>
                  <p className="text-xs text-slate-500 max-w-md mx-auto">
                    在「合同发票管理」执行采购合同到货建账后，新设备会自动进入本门禁队列等待四步验收与岗前培训放行。
                  </p>
                </div>
              );
            }

            return (
              <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
                <div className="overflow-x-auto">
                  <table className="w-full text-xs text-left border-collapse">
                    <thead className="bg-slate-50 text-slate-600 font-semibold border-b border-slate-200">
                      <tr>
                        <th className="py-3 px-4">新机设备与来源合同</th>
                        <th className="py-3 px-3">科室 / 原值</th>
                        <th className="py-3 px-3">四步门禁完成度</th>
                        <th className="py-3 px-3">当前门禁结论</th>
                        <th className="py-3 px-4 text-right">门禁操作</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200">
                      {list.map(eq => {
                        const gate = eq.commissioningGate;
                        const status: CommissioningGateStatus =
                          eq.commissioningStatus || gate?.status || 'pending_acceptance';
                        const isRectification = status === 'rectification_required';
                        const isDone = status === 'commissioned';

                        return (
                          <tr key={eq.id} className="hover:bg-slate-50/70">
                            <td className="py-3.5 px-4">
                              <div className="font-semibold text-slate-900">{eq.name}</div>
                              <div className="text-[11px] text-slate-500 mt-0.5 font-mono">
                                {eq.assetNo || eq.id} · {eq.model} · 合同 {eq.contractNo || gate?.contractNo || '未绑定'}
                              </div>
                            </td>
                            <td className="py-3.5 px-3">
                              <div className="text-slate-800 font-medium">{eq.department}</div>
                              <div className="text-[11px] font-mono tabular-nums text-slate-500">
                                ¥{(eq.purchasePrice || 0).toLocaleString()} · 状态 {eq.status}
                              </div>
                            </td>
                            <td className="py-3.5 px-3">
                              <div className="flex items-center gap-3 text-[11px]">
                                <span className={gate?.unboxingChecked ? 'text-emerald-700 font-semibold' : 'text-slate-400'}>
                                  {gate?.unboxingChecked ? '✓' : '○'} 开箱三证
                                </span>
                                <span className={gate?.techTestPassed ? 'text-emerald-700 font-semibold' : 'text-slate-400'}>
                                  {gate?.techTestPassed ? '✓' : '○'} 性能检测
                                </span>
                                <span className={gate?.trainingPassed ? 'text-emerald-700 font-semibold' : 'text-slate-400'}>
                                  {gate?.trainingPassed ? '✓' : '○'} 岗前培训
                                </span>
                                <span className={isDone ? 'text-emerald-700 font-semibold' : 'text-slate-400'}>
                                  {isDone ? '✓' : '○'} 五方转固
                                </span>
                              </div>
                              {isRectification && gate?.rectificationNotes && (
                                <div className="text-[11px] text-rose-600 mt-1">
                                  整改要求：{gate.rectificationNotes}
                                </div>
                              )}
                            </td>
                            <td className="py-3.5 px-3 whitespace-nowrap">
                              <span
                                className={`font-semibold ${
                                  isDone
                                    ? 'text-emerald-700'
                                    : isRectification
                                    ? 'text-rose-600'
                                    : 'text-amber-700'
                                }`}
                              >
                                {GATE_STATUS_LABELS[status]}
                              </span>
                            </td>
                            <td className="py-3.5 px-4 text-right whitespace-nowrap space-x-1.5">
                              <button
                                type="button"
                                onClick={() => {
                                  setAcceptanceEquipment(eq);
                                  setAcceptanceInitialMode('paper');
                                }}
                                className="px-2.5 py-1.5 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-lg inline-flex items-center gap-1 whitespace-nowrap cursor-pointer"
                              >
                                <ClipboardCheck className="w-3.5 h-3.5" />
                                {isDone ? '查看验收档案' : '打开验收与培训门禁'}
                              </button>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            );
          })()}
        </div>
      )}

      {/* 弹窗 1：登记设备临床使用与开机日志 */}
      {isLogModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white rounded-xl border border-slate-200 max-w-lg w-full p-6 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="text-base font-bold text-slate-900">登记设备临床使用与开机自检日志</h3>
              <button
                type="button"
                onClick={() => setIsLogModalOpen(false)}
                className="text-slate-400 hover:text-slate-600 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleSubmitUsageLog} className="space-y-3 text-xs">
              <div>
                <label className="block font-medium text-slate-700 mb-1">检索并选择目标设备</label>
                <input
                  type="text"
                  value={logEqSearch}
                  onChange={e => setLogEqSearch(e.target.value)}
                  placeholder="输入设备名/科室/编号快速过滤..."
                  className="w-full p-2 mb-1.5 border border-slate-200 rounded-lg text-xs"
                />
                <select
                  required
                  value={logEquipmentId}
                  onChange={e => setLogEquipmentId(e.target.value)}
                  className="w-full p-2 border border-slate-300 rounded-lg bg-white"
                >
                  <option value="">-- 请选择在用医疗设备 --</option>
                  {logEquipmentOptions.map(eq => (
                    <option key={eq.id} value={eq.id}>
                      [{eq.department}] {eq.name} ({eq.assetNo || eq.id} · {eq.model})
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-medium text-slate-700 mb-1">使用日期</label>
                  <input
                    type="date"
                    required
                    value={logDate}
                    onChange={e => setLogDate(e.target.value)}
                    className="w-full p-2 border border-slate-300 rounded-lg font-mono"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">班次统计口径</label>
                  <select
                    value={logShift}
                    onChange={e => setLogShift(e.target.value as '白班' | '夜班' | '全天汇总')}
                    className="w-full p-2 border border-slate-300 rounded-lg bg-white"
                  >
                    <option value="全天汇总">全天汇总</option>
                    <option value="白班">白班</option>
                    <option value="夜班">夜班</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block font-medium text-slate-700 mb-1">开机时长 (小时)</label>
                  <input
                    type="number"
                    step="0.5"
                    min={0}
                    max={24}
                    required
                    value={logRunHours}
                    onChange={e => setLogRunHours(e.target.value)}
                    className="w-full p-2 border border-slate-300 rounded-lg font-mono"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">诊疗/检查人次</label>
                  <input
                    type="number"
                    min={0}
                    required
                    value={logExamCount}
                    onChange={e => setLogExamCount(e.target.value)}
                    className="w-full p-2 border border-slate-300 rounded-lg font-mono"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">实收业务金额 (元)</label>
                  <input
                    type="number"
                    min={0}
                    value={logRevenue}
                    onChange={e => setLogRevenue(e.target.value)}
                    className="w-full p-2 border border-slate-300 rounded-lg font-mono"
                  />
                </div>
              </div>

              <div className="flex items-center justify-between p-2.5 bg-slate-50 rounded-lg border border-slate-200">
                <label className="inline-flex items-center gap-2 cursor-pointer font-medium text-slate-800">
                  <input
                    type="checkbox"
                    checked={logPreUsePassed}
                    onChange={e => setLogPreUsePassed(e.target.checked)}
                    className="rounded border-slate-300 text-emerald-600"
                  />
                  <span>开机前外观、供电及安全自检合格</span>
                </label>
                {!logPreUsePassed && (
                  <div className="flex items-center gap-1.5">
                    <span className="text-slate-500">停机(分)</span>
                    <input
                      type="number"
                      min={0}
                      value={logDowntime}
                      onChange={e => setLogDowntime(e.target.value)}
                      className="w-16 p-1 border border-slate-300 rounded font-mono text-right"
                    />
                  </div>
                )}
              </div>

              <div>
                <label className="block font-medium text-slate-700 mb-1">运行情况与异常说明（选填）</label>
                <textarea
                  rows={2}
                  value={logAbnormalNote}
                  onChange={e => setLogAbnormalNote(e.target.value)}
                  placeholder="如有开机报警、耗材更换或偶发停机，请简要说明..."
                  className="w-full p-2 border border-slate-300 rounded-lg"
                />
              </div>

              <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setIsLogModalOpen(false)}
                  className="px-4 py-2 border border-slate-200 rounded-lg text-slate-600 cursor-pointer"
                >
                  取消
                </button>
                <button
                  type="submit"
                  disabled={isSubmitting}
                  className="px-4 py-2 bg-slate-900 hover:bg-slate-800 text-white rounded-lg font-semibold cursor-pointer disabled:opacity-50"
                >
                  {isSubmitting ? '保存中...' : '确认登记'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* 复用验收入库与四步转固门禁模态框 */}
      <EquipmentAcceptanceModal
        isOpen={Boolean(acceptanceEquipment)}
        onClose={() => setAcceptanceEquipment(null)}
        equipment={acceptanceEquipment}
        initialViewMode={acceptanceInitialMode}
        onEquipmentUpdated={updated => {
          setAcceptanceEquipment(updated);
          onEquipmentUpdated?.(updated);
          void fetchAllData();
          showToast?.(`设备【${updated.name}】验收与转固门禁状态已同步云端`, 'success');
        }}
      />
    </div>
  );
};
