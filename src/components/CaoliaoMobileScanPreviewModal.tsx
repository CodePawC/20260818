import React, { useEffect, useState } from 'react';
import {
  X,
  QrCode,
  ShieldCheck,
  RefreshCw,
  CheckCircle2,
  Clock,
  AlertTriangle,
  Send,
  Smartphone
} from 'lucide-react';
import { CaoliaoWritebackTask } from '../types/caoliaoBidirectionalTypes';
import {
  CAOLIAO_WRITEBACK_UPDATED_EVENT,
  SCENARIO_META,
  WRITEBACK_STATUS_META,
  fetchWritebackQueue
} from '../utils/caoliaoWritebackClient';

interface CaoliaoMobileScanPreviewModalProps {
  isOpen: boolean;
  onClose: () => void;
  equipmentName: string;
  equipmentModel?: string;
  department?: string;
  equipmentId?: string;
  codeId?: string;
  businessEntityId?: string;
  initialTasks?: CaoliaoWritebackTask[];
  onTriggerSyncNow?: () => Promise<void> | void;
  syncButtonLabel?: string;
}

const EMPHASIS_TEXT_CLASS: Record<string, string> = {
  normal: 'text-slate-900 dark:text-slate-100',
  positive: 'text-emerald-700 dark:text-emerald-400 font-medium',
  warning: 'text-amber-700 dark:text-amber-400 font-medium',
  danger: 'text-rose-700 dark:text-rose-400 font-medium',
  accent: 'text-blue-700 dark:text-blue-400 font-medium'
};

function formatShortTime(iso?: string): string {
  if (!iso) return '—';
  try {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return iso;
    return d.toLocaleString('zh-CN', {
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false
    });
  } catch {
    return iso;
  }
}

export const CaoliaoMobileScanPreviewModal: React.FC<CaoliaoMobileScanPreviewModalProps> = ({
  isOpen,
  onClose,
  equipmentName,
  equipmentModel,
  department,
  equipmentId,
  codeId,
  businessEntityId,
  initialTasks,
  onTriggerSyncNow,
  syncButtonLabel = '立即同步最新进展至草料'
}) => {
  const [tasks, setTasks] = useState<CaoliaoWritebackTask[]>(initialTasks || []);
  const [isLoading, setIsLoading] = useState(false);
  const [isSyncing, setIsSyncing] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const loadTasks = async () => {
    if (!businessEntityId && !equipmentId && !codeId) {
      setTasks(initialTasks || []);
      return;
    }
    setIsLoading(true);
    try {
      const list = await fetchWritebackQueue({
        businessEntityId: businessEntityId || undefined,
        equipmentId: !businessEntityId ? equipmentId : undefined,
        codeId: !businessEntityId && !equipmentId ? codeId : undefined,
        limit: 30
      });
      if (list.length > 0) {
        setTasks(list);
      } else if (initialTasks && initialTasks.length > 0) {
        setTasks(initialTasks);
      } else {
        setTasks([]);
      }
    } catch {
      if (initialTasks) setTasks(initialTasks);
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    if (!isOpen) return;
    loadTasks();
    const handler = () => {
      loadTasks();
    };
    window.addEventListener(CAOLIAO_WRITEBACK_UPDATED_EVENT, handler);
    return () => window.removeEventListener(CAOLIAO_WRITEBACK_UPDATED_EVENT, handler);
  }, [isOpen, businessEntityId, equipmentId, codeId]);

  if (!isOpen) return null;

  const resolvedCodeId = codeId || tasks.find((t) => t.codeId)?.codeId;
  const totalRedacted = tasks.reduce((acc, t) => acc + (t.piiRedactedCount || 0), 0);

  const handleSyncClick = async () => {
    if (!onTriggerSyncNow) return;
    setIsSyncing(true);
    setNotice(null);
    try {
      await onTriggerSyncNow();
      await loadTasks();
      setNotice('已触发最新状态写回并刷新扫码视图');
    } catch (err: any) {
      setNotice(err?.message || '同步触发失败');
    } finally {
      setIsSyncing(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[120] bg-slate-950/60 backdrop-blur-[2px] flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-[440px] max-h-[90vh] flex flex-col bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-2xl shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* 顶部模拟微信扫码标题栏 */}
        <div className="px-4 py-3 bg-slate-900 text-white flex items-center justify-between shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            <Smartphone className="w-4 h-4 text-emerald-400 shrink-0" />
            <div className="min-w-0">
              <div className="text-sm font-semibold truncate">草料活码 · 临床微信扫码视角</div>
              <div className="text-[11px] text-slate-400 font-mono truncate">
                五莲县人民医院医疗设备主库回写展示
              </div>
            </div>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={loadTasks}
              disabled={isLoading}
              className="p-1.5 rounded-lg text-slate-300 hover:text-white hover:bg-slate-800 transition-colors"
              title="刷新扫码展示数据"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? 'animate-spin' : ''}`} />
            </button>
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-lg text-slate-300 hover:text-white hover:bg-slate-800 transition-colors"
              title="关闭预览"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* 活码身份抬头条 */}
        <div className="px-5 py-4 bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-700 shrink-0">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <h3 className="text-base font-bold text-slate-900 dark:text-slate-100 leading-snug">
                {equipmentName}
              </h3>
              <div className="mt-1 text-xs text-slate-500 dark:text-slate-400 flex flex-wrap items-center gap-x-2 gap-y-0.5">
                <span>{department || '临床科室'}</span>
                {equipmentModel && (
                  <>
                    <span>·</span>
                    <span className="font-mono">{equipmentModel}</span>
                  </>
                )}
              </div>
            </div>
            <div className="w-10 h-10 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 flex items-center justify-center shrink-0">
              <QrCode className="w-5 h-5 text-slate-700 dark:text-slate-200" />
            </div>
          </div>

          <div className="mt-3 pt-2.5 border-t border-slate-200/80 dark:border-slate-700/80 flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400">
            <span className="font-mono tabular-nums">
              活码 ID：{resolvedCodeId || '尚未绑定草料活码'}
            </span>
            <span className="flex items-center gap-1 text-emerald-700 dark:text-emerald-400 font-medium">
              <ShieldCheck className="w-3.5 h-3.5" />
              {totalRedacted > 0 ? `已自动脱敏 ${totalRedacted} 处隐私` : '等保脱敏已启用'}
            </span>
          </div>
        </div>

        {/* 扫码动态记录时间轴 */}
        <div className="flex-1 overflow-y-auto px-5 py-4 space-y-4 bg-white dark:bg-slate-900">
          {notice && (
            <div className="px-3 py-2 rounded-lg bg-blue-50 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-800 text-xs text-blue-700 dark:text-blue-300">
              {notice}
            </div>
          )}

          {isLoading && tasks.length === 0 ? (
            <div className="py-12 text-center text-xs text-slate-400">正在加载草料扫码记录...</div>
          ) : tasks.length === 0 ? (
            <div className="py-10 text-center space-y-2">
              <Clock className="w-7 h-7 text-slate-300 dark:text-slate-600 mx-auto" />
              <div className="text-sm font-medium text-slate-700 dark:text-slate-300">
                该设备/单据暂无已回写的草料动态记录
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                当院内发生审批签批、维修派工验收、巡检保养或台账状态变更时，系统会自动将进展脱敏同步至此扫码页。
              </p>
            </div>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {tasks.map((task) => {
                const scenarioMeta = SCENARIO_META[task.scenario];
                const statusMeta = WRITEBACK_STATUS_META[task.status];
                return (
                  <div key={task.taskId} className="py-3.5 first:pt-0 last:pb-0">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                          {task.eventLabel}
                        </div>
                        <div className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                          {scenarioMeta?.shortLabel || task.scenario} · {task.businessEntityId} · {formatShortTime(task.completedAt || task.createdAt)}
                        </div>
                      </div>
                      <span className={`text-[11px] font-medium shrink-0 ${statusMeta?.toneClass || 'text-slate-500'}`}>
                        {statusMeta?.label || task.status}
                      </span>
                    </div>

                    {Array.isArray(task.mobilePreviewLines) && task.mobilePreviewLines.length > 0 && (
                      <div className="mt-2.5 pl-3 border-l border-slate-200 dark:border-slate-700 space-y-1.5">
                        {task.mobilePreviewLines.map((line, idx) => (
                          <div key={`${task.taskId}-line-${idx}`} className="flex items-baseline justify-between gap-3 text-xs">
                            <span className="text-slate-500 dark:text-slate-400 shrink-0">{line.label}</span>
                            <span className={`text-right break-all ${EMPHASIS_TEXT_CLASS[line.emphasis || 'normal']}`}>
                              {line.value}
                            </span>
                          </div>
                        ))}
                      </div>
                    )}

                    <div className="mt-2 flex items-center justify-between text-[11px] text-slate-400 dark:text-slate-500">
                      <span>经办人：{task.operatorName}</span>
                      {task.status === 'failed' && task.errorMessage ? (
                        <span className="text-rose-600 dark:text-rose-400 flex items-center gap-1 truncate max-w-[200px]">
                          <AlertTriangle className="w-3 h-3 shrink-0" />
                          {task.errorMessage}
                        </span>
                      ) : (
                        <span className="flex items-center gap-1 text-emerald-600 dark:text-emerald-400">
                          <CheckCircle2 className="w-3 h-3" />
                          主库权威校验
                        </span>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* 底部操作栏 */}
        <div className="px-4 py-3 bg-slate-50 dark:bg-slate-800/70 border-t border-slate-200 dark:border-slate-700 flex items-center justify-between gap-2 shrink-0">
          <div className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
            共 {tasks.length} 条扫码动态
          </div>
          <div className="flex items-center gap-2">
            {onTriggerSyncNow && (
              <button
                type="button"
                onClick={handleSyncClick}
                disabled={isSyncing}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white text-xs font-medium transition-colors"
              >
                <Send className="w-3.5 h-3.5" />
                {isSyncing ? '同步中...' : syncButtonLabel}
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-600 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
            >
              关闭
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
