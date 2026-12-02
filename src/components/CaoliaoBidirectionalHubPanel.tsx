import React, { useEffect, useMemo, useState } from 'react';
import {
  RefreshCw,
  RotateCcw,
  Play,
  Eye,
  ShieldCheck,
  Search,
  ChevronDown,
  ChevronUp,
  Smartphone,
  CheckCircle2,
  AlertTriangle,
  X,
  ArrowUpRight,
  Radar
} from 'lucide-react';
import {
  CaoliaoBidirectionalOverview,
  CaoliaoOpenApiCapabilitySnapshot,
  CaoliaoWritebackMode,
  CaoliaoWritebackScenario,
  CaoliaoWritebackTask
} from '../types/caoliaoBidirectionalTypes';
import {
  CAOLIAO_WRITEBACK_UPDATED_EVENT,
  SCENARIO_META,
  WRITEBACK_CHANNEL_LABEL,
  WRITEBACK_MODE_META,
  WRITEBACK_STATUS_META,
  fetchOpenApiCapabilities,
  fetchWritebackQueue,
  replayWritebackTask,
  retryFailedWritebacks,
  runScenarioWritebackTest,
  saveBidirectionalConfig
} from '../utils/caoliaoWritebackClient';
import { CaoliaoMobileScanPreviewModal } from './CaoliaoMobileScanPreviewModal';

interface CaoliaoBidirectionalHubPanelProps {
  overview: CaoliaoBidirectionalOverview | null;
  isLoadingOverview?: boolean;
  onRefreshOverview: () => Promise<void> | void;
  onNavigateToRoutes?: () => void;
  onShowToast?: (type: 'success' | 'error', text: string) => void;
}

const SCENARIO_LIST: CaoliaoWritebackScenario[] = [
  'approval',
  'work_order',
  'equipment_ledger',
  'inspection_pm',
  'loan_scrap'
];

function formatDateTime(iso?: string): string {
  if (!iso) return '—';
  try {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return iso;
    return d.toLocaleString('zh-CN', {
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false
    });
  } catch {
    return iso;
  }
}

export const CaoliaoBidirectionalHubPanel: React.FC<CaoliaoBidirectionalHubPanelProps> = ({
  overview,
  isLoadingOverview = false,
  onRefreshOverview,
  onNavigateToRoutes,
  onShowToast
}) => {
  const [tasks, setTasks] = useState<CaoliaoWritebackTask[]>([]);
  const [isLoadingQueue, setIsLoadingQueue] = useState(false);
  const [scenarioFilter, setScenarioFilter] = useState<'all' | CaoliaoWritebackScenario>('all');
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [keyword, setKeyword] = useState('');

  const [isUpdatingPolicy, setIsUpdatingPolicy] = useState(false);
  const [isRetryingAll, setIsRetryingAll] = useState(false);
  const [testingScenario, setTestingScenario] = useState<CaoliaoWritebackScenario | null>(null);
  const [replayingTaskId, setReplayingTaskId] = useState<string | null>(null);

  // OpenAPI V2 能力探测
  const [capabilitySnapshot, setCapabilitySnapshot] = useState<CaoliaoOpenApiCapabilitySnapshot | null>(null);
  const [isProbingCapabilities, setIsProbingCapabilities] = useState(false);
  const [showCapabilityPanel, setShowCapabilityPanel] = useState(false);

  // 详情抽屉与微信扫码预览
  const [selectedTask, setSelectedTask] = useState<CaoliaoWritebackTask | null>(null);
  const [mobilePreviewTask, setMobilePreviewTask] = useState<CaoliaoWritebackTask | null>(null);

  const loadQueue = async () => {
    setIsLoadingQueue(true);
    try {
      const list = await fetchWritebackQueue({
        scenario: scenarioFilter,
        status: statusFilter,
        keyword: keyword.trim() || undefined,
        limit: 120
      });
      setTasks(list);
    } catch (err: any) {
      onShowToast?.('error', err?.message || '加载写回队列失败');
    } finally {
      setIsLoadingQueue(false);
    }
  };

  useEffect(() => {
    loadQueue();
  }, [scenarioFilter, statusFilter]);

  useEffect(() => {
    const handler = () => {
      loadQueue();
      onRefreshOverview();
    };
    window.addEventListener(CAOLIAO_WRITEBACK_UPDATED_EVENT, handler);
    return () => window.removeEventListener(CAOLIAO_WRITEBACK_UPDATED_EVENT, handler);
  }, [scenarioFilter, statusFilter, keyword]);

  const handleModeChange = async (nextMode: CaoliaoWritebackMode) => {
    if (!overview || overview.policy.mode === nextMode) return;
    setIsUpdatingPolicy(true);
    try {
      await saveBidirectionalConfig({
        writebackPolicy: { mode: nextMode }
      });
      await onRefreshOverview();
      onShowToast?.('success', `双向同步模式已切换为「${WRITEBACK_MODE_META[nextMode].label}」`);
    } catch (err: any) {
      onShowToast?.('error', err?.message || '切换执行模式失败');
    } finally {
      setIsUpdatingPolicy(false);
    }
  };

  const handleToggleGlobal = async () => {
    if (!overview) return;
    setIsUpdatingPolicy(true);
    try {
      const nextEnabled = !overview.policy.globalEnabled;
      await saveBidirectionalConfig({
        writebackPolicy: { globalEnabled: nextEnabled }
      });
      await onRefreshOverview();
      onShowToast?.('success', nextEnabled ? '已开启全院业务变更自动写回草料' : '已暂停自动写回（主库业务照常运行）');
    } catch (err: any) {
      onShowToast?.('error', err?.message || '更新总开关失败');
    } finally {
      setIsUpdatingPolicy(false);
    }
  };

  const handleProbeCapabilities = async (force = true) => {
    setIsProbingCapabilities(true);
    setShowCapabilityPanel(true);
    try {
      const snap = await fetchOpenApiCapabilities(force);
      setCapabilitySnapshot(snap);
      onShowToast?.('success', `OpenAPI V2 探测完成，共识别 ${snap.totalRpcEndpoints} 个官方 RPC 能力`);
    } catch (err: any) {
      onShowToast?.('error', err?.message || '探测草料 OpenAPI V2 能力失败');
    } finally {
      setIsProbingCapabilities(false);
    }
  };

  const handleRetryFailed = async () => {
    setIsRetryingAll(true);
    try {
      const result = await retryFailedWritebacks({ includeOffline: true });
      await loadQueue();
      await onRefreshOverview();
      onShowToast?.('success', result.message);
    } catch (err: any) {
      onShowToast?.('error', err?.message || '批量重试失败');
    } finally {
      setIsRetryingAll(false);
    }
  };

  const handleQuickTestScenario = async (scenario: CaoliaoWritebackScenario) => {
    setTestingScenario(scenario);
    try {
      const mode = overview?.policy.mode === 'live' ? 'live' : 'dry_run';
      const res = await runScenarioWritebackTest({ scenario, forceMode: mode });
      await loadQueue();
      await onRefreshOverview();
      onShowToast?.('success', res.message || `场景「${SCENARIO_META[scenario].shortLabel}」写回测试已完成`);
    } catch (err: any) {
      onShowToast?.('error', err?.message || '触发场景联调测试失败');
    } finally {
      setTestingScenario(null);
    }
  };

  const handleReplayTask = async (taskId: string, forceMode?: CaoliaoWritebackMode) => {
    setReplayingTaskId(taskId);
    try {
      const updated = await replayWritebackTask(taskId, forceMode ? { forceMode } : undefined);
      setSelectedTask((prev) => (prev?.taskId === taskId ? updated : prev));
      await loadQueue();
      await onRefreshOverview();
      onShowToast?.('success', `任务 ${taskId} 重放完成（状态：${WRITEBACK_STATUS_META[updated.status]?.label || updated.status}）`);
    } catch (err: any) {
      onShowToast?.('error', err?.message || '重放任务失败');
    } finally {
      setReplayingTaskId(null);
    }
  };

  const kpiData = useMemo(() => {
    const stats = overview?.stats;
    const total = stats?.totalTasks ?? 0;
    const ok = (stats?.succeededCount ?? 0) + (stats?.dryRunCount ?? 0);
    const passRate = total > 0 ? `${((ok / total) * 100).toFixed(1)}%` : '100.0%';
    const pendingTotal = (stats?.failedCount ?? 0) + (stats?.heldOfflineCount ?? 0) + (stats?.queuedCount ?? 0);
    const linked = overview?.linkedEquipmentCount ?? 0;
    const totalEq = overview?.totalEquipmentCount ?? 0;
    const linkRate = totalEq > 0 ? `${((linked / totalEq) * 100).toFixed(1)}%` : '0.0%';
    return { total, ok, passRate, pendingTotal, linked, totalEq, linkRate };
  }, [overview]);

  const currentMode: CaoliaoWritebackMode = overview?.policy.mode || 'dry_run';

  return (
    <div className="space-y-4">
      {/* 1. 主权架构与运行模式控制条 */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-3.5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
              <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                本系统主库 → 草料活码受控双向写回引擎
              </h3>
              <span className="text-xs text-slate-400">·</span>
              <span className="text-xs text-slate-600 dark:text-slate-300">
                API Key：{overview?.apiKeyConfigured ? `已配置（${overview.apiKeySource === 'env' ? '环境变量' : '服务端密钥库'}）` : '未配置（自动降级干跑演练）'}
              </span>
              <span className="text-xs text-slate-400">·</span>
              <span className="inline-flex items-center gap-1 text-xs text-emerald-700 dark:text-emerald-400 font-medium">
                <ShieldCheck className="w-3.5 h-3.5" />
                等保隐私自动脱敏已启用
              </span>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
              {WRITEBACK_MODE_META[currentMode].summary}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {/* 执行模式分段切换 */}
            <div className="inline-flex items-center p-0.5 rounded-lg bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700">
              {(['dry_run', 'live', 'offline_hold'] as CaoliaoWritebackMode[]).map((mode) => {
                const active = currentMode === mode;
                return (
                  <button
                    key={mode}
                    type="button"
                    disabled={isUpdatingPolicy}
                    onClick={() => handleModeChange(mode)}
                    className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
                      active
                        ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                    }`}
                  >
                    {WRITEBACK_MODE_META[mode].shortLabel}
                  </button>
                );
              })}
            </div>

            <button
              type="button"
              disabled={isUpdatingPolicy || !overview}
              onClick={handleToggleGlobal}
              className={`px-3 py-1.5 rounded-lg border text-xs font-medium transition-colors whitespace-nowrap ${
                overview?.policy.globalEnabled
                  ? 'border-emerald-200 dark:border-emerald-800 bg-emerald-50/70 dark:bg-emerald-950/30 text-emerald-700 dark:text-emerald-300'
                  : 'border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300'
              }`}
            >
              自动写回：{overview?.policy.globalEnabled ? '运行中' : '已暂停'}
            </button>

            <button
              type="button"
              onClick={() => handleProbeCapabilities(true)}
              disabled={isProbingCapabilities}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 transition-colors whitespace-nowrap"
            >
              <Radar className={`w-3.5 h-3.5 ${isProbingCapabilities ? 'animate-spin' : ''}`} />
              探测 OpenAPI V2
            </button>

            <button
              type="button"
              onClick={handleRetryFailed}
              disabled={isRetryingAll || kpiData.pendingTotal === 0}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 disabled:opacity-40 text-xs font-medium transition-opacity whitespace-nowrap"
            >
              <RotateCcw className={`w-3.5 h-3.5 ${isRetryingAll ? 'animate-spin' : ''}`} />
              批量补推 ({kpiData.pendingTotal})
            </button>
          </div>
        </div>

        {/* 2. 四格平铺核心 KPI 指标条 */}
        <div className="grid grid-cols-2 lg:grid-cols-4 border border-slate-200 dark:border-slate-800 rounded-lg divide-y lg:divide-y-0 lg:divide-x divide-slate-200 dark:divide-slate-800">
          <div className="px-4 py-3">
            <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">累计双向写回任务</div>
            <div className="mt-1 flex items-baseline gap-2">
              <span className="text-xl font-bold text-slate-900 dark:text-slate-100 font-mono tabular-nums">
                {kpiData.total}
              </span>
              <span className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                今日 +{overview?.stats.todayCount ?? 0}
              </span>
            </div>
          </div>

          <div className="px-4 py-3">
            <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">实网 / 演练通过率</div>
            <div className="mt-1 flex items-baseline gap-2">
              <span className="text-xl font-bold text-emerald-700 dark:text-emerald-400 font-mono tabular-nums">
                {kpiData.passRate}
              </span>
              <span className="text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                均值 {overview?.stats.avgLatencyMs ?? 0}ms
              </span>
            </div>
          </div>

          <div className="px-4 py-3">
            <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">待补推与异常队列</div>
            <div className="mt-1 flex items-baseline gap-2">
              <span
                className={`text-xl font-bold font-mono tabular-nums ${
                  (overview?.stats.failedCount ?? 0) > 0
                    ? 'text-rose-600 dark:text-rose-400'
                    : 'text-slate-900 dark:text-slate-100'
                }`}
              >
                {kpiData.pendingTotal}
              </span>
              <span className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                失败 {overview?.stats.failedCount ?? 0} · 暂存 {overview?.stats.heldOfflineCount ?? 0}
              </span>
            </div>
          </div>

          <div className="px-4 py-3">
            <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">台账绑码率与隐私拦截</div>
            <div className="mt-1 flex items-baseline gap-2">
              <span className="text-xl font-bold text-slate-900 dark:text-slate-100 font-mono tabular-nums">
                {kpiData.linkRate}
              </span>
              <span className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                脱敏 {overview?.stats.piiRedactedTotal ?? 0} 处
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* 3. OpenAPI V2 实时能力清单（折叠/展开面板） */}
      {showCapabilityPanel && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <span className="text-xs font-bold text-slate-900 dark:text-slate-100">
                草料 OpenAPI V2 官方能力探测报告
              </span>
              {capabilitySnapshot && (
                <span className="text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                  v{capabilitySnapshot.specVersion || '2.0'} · 共 {capabilitySnapshot.totalRpcEndpoints} 个 RPC 接口 · {formatDateTime(capabilitySnapshot.probedAt)}
                </span>
              )}
            </div>
            <button
              type="button"
              onClick={() => setShowCapabilityPanel((v) => !v)}
              className="text-xs text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 inline-flex items-center gap-1"
            >
              收起 <ChevronUp className="w-3.5 h-3.5" />
            </button>
          </div>

          {isProbingCapabilities && !capabilitySnapshot ? (
            <div className="text-xs text-slate-500 py-4">正在连接 https://open.cli.im/openapi.json 探测最新能力...</div>
          ) : capabilitySnapshot ? (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-slate-600 dark:text-slate-300">
                <span>
                  规范可达性：
                  <strong className={capabilitySnapshot.openapiSpecReachable ? 'text-emerald-700 dark:text-emerald-400' : 'text-amber-600'}>
                    {capabilitySnapshot.openapiSpecReachable ? '在线实时连通' : '已使用本地基线'}
                  </strong>
                </span>
                <span>·</span>
                <span>动态记录写入：{capabilitySnapshot.supportsRecordWrite ? '支持 (record/addRecord)' : '不可用'}</span>
                <span>·</span>
                <span>活码子码编辑：{capabilitySnapshot.supportsSubcodeEdit ? '支持 (qrcodeChildren/edit)' : '不可用'}</span>
                <span>·</span>
                <span>批量生码/标牌：{capabilitySnapshot.supportsBatchMint ? '支持' : '不可用'}</span>
                {capabilitySnapshot.organizationName && (
                  <>
                    <span>·</span>
                    <span>草料组织：{capabilitySnapshot.organizationName}</span>
                  </>
                )}
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2.5">
                {capabilitySnapshot.endpointGroups.map((grp) => (
                  <div
                    key={grp.group}
                    className="px-3 py-2 rounded-lg bg-slate-50 dark:bg-slate-800/60 border border-slate-200/80 dark:border-slate-700/70"
                  >
                    <div className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                      {grp.label}
                      <span className="ml-1.5 font-mono text-[11px] font-normal text-slate-400">
                        ({grp.methods.length})
                      </span>
                    </div>
                    <div className="mt-1 text-[11px] font-mono text-slate-500 dark:text-slate-400 break-all">
                      {grp.methods.join(' · ')}
                    </div>
                  </div>
                ))}
              </div>
              {capabilitySnapshot.probeNote && (
                <div className="text-[11px] text-slate-500 dark:text-slate-400">{capabilitySnapshot.probeNote}</div>
              )}
            </div>
          ) : null}
        </div>
      )}

      {/* 4. 五大核心业务场景一键联调验证条 */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl px-4 py-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <span className="text-xs font-semibold text-slate-800 dark:text-slate-200">
            五大场景端到端联调：
          </span>
          <span className="text-xs text-slate-500 dark:text-slate-400">
            点击任意场景即刻用真实已绑码设备执行「脱敏 → 映射 → 写回入队」
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          {SCENARIO_LIST.map((key) => {
            const busy = testingScenario === key;
            const count = overview?.stats.byScenario?.[key]?.total ?? 0;
            return (
              <button
                key={key}
                type="button"
                disabled={busy}
                onClick={() => handleQuickTestScenario(key)}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-800/70 hover:bg-blue-50 dark:hover:bg-blue-950/40 hover:border-blue-300 dark:hover:border-blue-700 text-xs font-medium text-slate-700 dark:text-slate-200 transition-colors whitespace-nowrap"
              >
                {busy ? <RefreshCw className="w-3 h-3 animate-spin text-blue-600" /> : <Play className="w-3 h-3 text-blue-600" />}
                {SCENARIO_META[key].shortLabel}
                <span className="text-[11px] font-mono tabular-nums text-slate-400">{count}</span>
              </button>
            );
          })}
          {onNavigateToRoutes && (
            <button
              type="button"
              onClick={onNavigateToRoutes}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline whitespace-nowrap"
            >
              配置映射 <ArrowUpRight className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* 5. Outbox 持久化写回任务队列 */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
        {/* 筛选工具条 */}
        <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-1 overflow-x-auto">
            <button
              type="button"
              onClick={() => setScenarioFilter('all')}
              className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
                scenarioFilter === 'all'
                  ? 'bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900'
                  : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
            >
              全部场景
            </button>
            {SCENARIO_LIST.map((key) => (
              <button
                key={key}
                type="button"
                onClick={() => setScenarioFilter(key)}
                className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
                  scenarioFilter === key
                    ? 'bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900'
                    : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                {SCENARIO_META[key].shortLabel}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-2">
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="px-2.5 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200"
            >
              <option value="all">全部状态</option>
              <option value="succeeded">实网已写回</option>
              <option value="dry_run">演练验证通过</option>
              <option value="held_offline">脱机暂存待推</option>
              <option value="failed">写回失败</option>
              <option value="skipped_unlinked">未绑码跳过</option>
            </select>

            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={keyword}
                onChange={(e) => setKeyword(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && loadQueue()}
                placeholder="搜设备/单号/活码 ID"
                className="w-44 pl-8 pr-2.5 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-200 focus:outline-none focus:ring-2 focus:ring-blue-500/30"
              />
            </div>

            <button
              type="button"
              onClick={() => {
                loadQueue();
                onRefreshOverview();
              }}
              disabled={isLoadingQueue || isLoadingOverview}
              className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors"
              title="刷新任务队列"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isLoadingQueue ? 'animate-spin' : ''}`} />
            </button>
          </div>
        </div>

        {/* 队列数据表 */}
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-slate-50/80 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-800 text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                <th className="py-2.5 px-4">时间 / 任务号</th>
                <th className="py-2.5 px-4">场景与触发事件</th>
                <th className="py-2.5 px-4">关联设备与草料活码</th>
                <th className="py-2.5 px-4">写回状态与通道</th>
                <th className="py-2.5 px-4">隐私脱敏 / 耗时</th>
                <th className="py-2.5 px-4 text-right">操作</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
              {tasks.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-10 text-center text-slate-400">
                    {isLoadingQueue ? '正在加载写回任务队列...' : '当前筛选条件下暂无草料写回记录'}
                  </td>
                </tr>
              ) : (
                tasks.map((task) => {
                  const statusMeta = WRITEBACK_STATUS_META[task.status];
                  const scenarioMeta = SCENARIO_META[task.scenario];
                  const isReplaying = replayingTaskId === task.taskId;
                  return (
                    <tr
                      key={task.taskId}
                      className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40 transition-colors"
                    >
                      <td className="py-3 px-4 whitespace-nowrap">
                        <div className="font-mono tabular-nums text-slate-800 dark:text-slate-200">
                          {formatDateTime(task.updatedAt || task.createdAt)}
                        </div>
                        <div className="text-[11px] font-mono text-slate-400 mt-0.5">
                          {task.businessEntityId} · {task.operatorName}
                        </div>
                      </td>

                      <td className="py-3 px-4 max-w-[280px]">
                        <div className="font-semibold text-slate-900 dark:text-slate-100 truncate">
                          {task.eventLabel}
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate mt-0.5">
                          {scenarioMeta?.shortLabel || task.scenario} · {task.businessTitle}
                        </div>
                      </td>

                      <td className="py-3 px-4 max-w-[220px]">
                        <div className="font-medium text-slate-800 dark:text-slate-200 truncate">
                          {task.equipmentName}
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400 font-mono truncate mt-0.5">
                          {task.department} · {task.codeId ? `活码 ${task.codeId}` : '未绑码'}
                        </div>
                      </td>

                      <td className="py-3 px-4 whitespace-nowrap">
                        <div className={`font-semibold ${statusMeta?.toneClass || 'text-slate-700'}`}>
                          {statusMeta?.label || task.status}
                        </div>
                        <div className="text-[11px] text-slate-400 mt-0.5">
                          {task.writeChannel === 'subcode_edit'
                            ? '子码属性更新'
                            : task.writeChannel === 'dual'
                              ? '双通道联动'
                              : '动态表单记录'}
                          {task.attempts > 1 ? ` · 重试${task.attempts}次` : ''}
                        </div>
                      </td>

                      <td className="py-3 px-4 whitespace-nowrap font-mono tabular-nums">
                        <div className="text-slate-700 dark:text-slate-300">
                          {task.piiRedactedCount > 0 ? (
                            <span className="text-emerald-700 dark:text-emerald-400 font-medium">
                              已脱敏 {task.piiRedactedCount} 处
                            </span>
                          ) : (
                            <span className="text-slate-400">无敏感项</span>
                          )}
                        </div>
                        <div className="text-[11px] text-slate-400 mt-0.5">{task.latencyMs}ms</div>
                      </td>

                      <td className="py-3 px-4 whitespace-nowrap text-right">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => setMobilePreviewTask(task)}
                            className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
                            title="查看临床微信扫码展示效果"
                          >
                            <Smartphone className="w-3.5 h-3.5" />
                            扫码视图
                          </button>
                          <button
                            type="button"
                            onClick={() => setSelectedTask(task)}
                            className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
                          >
                            <Eye className="w-3.5 h-3.5" />
                            详情
                          </button>
                          <button
                            type="button"
                            disabled={isReplaying}
                            onClick={() => handleReplayTask(task.taskId)}
                            className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-slate-200 dark:border-slate-700 text-blue-600 dark:text-blue-400 hover:bg-blue-50 dark:hover:bg-blue-950/40 transition-colors"
                            title="重新执行此写回任务"
                          >
                            <RotateCcw className={`w-3.5 h-3.5 ${isReplaying ? 'animate-spin' : ''}`} />
                            重放
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* 任务报文与等保脱敏详情抽屉 */}
      {selectedTask && (
        <div
          className="fixed inset-0 z-[115] bg-slate-950/50 backdrop-blur-[1px] flex justify-end"
          onClick={() => setSelectedTask(null)}
        >
          <div
            className="w-full max-w-xl h-full bg-white dark:bg-slate-900 border-l border-slate-200 dark:border-slate-800 flex flex-col shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
              <div>
                <h4 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                  写回任务审计详情 · {selectedTask.taskId}
                </h4>
                <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 font-mono">
                  幂等键：{selectedTask.idempotencyKey}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setSelectedTask(null)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-5 space-y-4 text-xs">
              {/* 基础元数据 */}
              <div className="grid grid-cols-2 gap-3 pb-4 border-b border-slate-100 dark:border-slate-800">
                <div>
                  <span className="text-slate-400 block">业务场景</span>
                  <span className="font-semibold text-slate-900 dark:text-slate-100">
                    {SCENARIO_META[selectedTask.scenario]?.label}
                  </span>
                </div>
                <div>
                  <span className="text-slate-400 block">当前状态</span>
                  <span className={`font-semibold ${WRITEBACK_STATUS_META[selectedTask.status]?.toneClass}`}>
                    {WRITEBACK_STATUS_META[selectedTask.status]?.label}
                  </span>
                </div>
                <div>
                  <span className="text-slate-400 block">设备与科室</span>
                  <span className="text-slate-800 dark:text-slate-200">
                    {selectedTask.equipmentName} · {selectedTask.department}
                  </span>
                </div>
                <div>
                  <span className="text-slate-400 block">草料活码 ID / 通道</span>
                  <span className="font-mono text-slate-800 dark:text-slate-200">
                    {selectedTask.codeId || '未绑码'} · {WRITEBACK_CHANNEL_LABEL[selectedTask.writeChannel]}
                  </span>
                </div>
              </div>

              {selectedTask.errorMessage && (
                <div className="px-3.5 py-2.5 rounded-lg bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300 flex items-start gap-2">
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{selectedTask.errorMessage}</span>
                </div>
              )}

              {/* 等保脱敏审计 */}
              <div className="px-3.5 py-2.5 rounded-lg bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700">
                <div className="flex items-center justify-between font-medium text-slate-800 dark:text-slate-200">
                  <span className="inline-flex items-center gap-1.5">
                    <ShieldCheck className="w-4 h-4 text-emerald-600" />
                    等保 2.0 隐私出境脱敏审查
                  </span>
                  <span className="font-mono tabular-nums text-emerald-700 dark:text-emerald-400">
                    拦截 {selectedTask.piiRedactedCount} 处
                  </span>
                </div>
                <div className="mt-1 text-slate-500 dark:text-slate-400">
                  {selectedTask.piiRedactedCount > 0
                    ? `已自动替换类型：${selectedTask.piiRedactedTypes.join('、')}`
                    : '未检出身份证号、住院号、患者姓名或明文手机号，已放行结构化设备运维报文。'}
                </div>
              </div>

              {/* 脱敏后写回报文 */}
              <div>
                <div className="font-semibold text-slate-800 dark:text-slate-200 mb-1.5">
                  脱敏后发送至草料 OpenAPI V2 报文 (Sanitized Payload)
                </div>
                <pre className="p-3 rounded-lg bg-slate-950 text-slate-100 font-mono text-[11px] overflow-x-auto leading-relaxed">
                  {JSON.stringify(selectedTask.sanitizedPayload || {}, null, 2)}
                </pre>
              </div>

              {/* 草料响应回执 */}
              {selectedTask.caoliaoResponse && (
                <div>
                  <div className="font-semibold text-slate-800 dark:text-slate-200 mb-1.5">
                    草料接口回执 / 演练模拟回执
                  </div>
                  <pre className="p-3 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-200 font-mono text-[11px] overflow-x-auto leading-relaxed">
                    {JSON.stringify(selectedTask.caoliaoResponse, null, 2)}
                  </pre>
                </div>
              )}
            </div>

            <div className="px-5 py-3 border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/60 flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => setMobilePreviewTask(selectedTask)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-600 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-white dark:hover:bg-slate-800"
              >
                <Smartphone className="w-3.5 h-3.5" />
                预览微信扫码效果
              </button>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={replayingTaskId === selectedTask.taskId}
                  onClick={() => handleReplayTask(selectedTask.taskId, 'dry_run')}
                  className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-600 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-white dark:hover:bg-slate-800"
                >
                  演练重放
                </button>
                <button
                  type="button"
                  disabled={replayingTaskId === selectedTask.taskId}
                  onClick={() => handleReplayTask(selectedTask.taskId, 'live')}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-medium"
                >
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  实网补推
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* 微信扫码端预览弹窗 */}
      {mobilePreviewTask && (
        <CaoliaoMobileScanPreviewModal
          isOpen={!!mobilePreviewTask}
          onClose={() => setMobilePreviewTask(null)}
          equipmentName={mobilePreviewTask.equipmentName}
          equipmentModel={mobilePreviewTask.equipmentModel}
          department={mobilePreviewTask.department}
          equipmentId={mobilePreviewTask.equipmentId}
          codeId={mobilePreviewTask.codeId}
          businessEntityId={mobilePreviewTask.businessEntityId}
          initialTasks={[mobilePreviewTask]}
          onTriggerSyncNow={async () => {
            await handleReplayTask(mobilePreviewTask.taskId);
          }}
          syncButtonLabel="重放同步此节点"
        />
      )}
    </div>
  );
};
