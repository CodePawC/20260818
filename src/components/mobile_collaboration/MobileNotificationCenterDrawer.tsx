import React, { useState, useEffect, useMemo } from 'react';
import {
  X,
  Bell,
  Smartphone,
  MessageSquare,
  CheckCircle2,
  Clock,
  RefreshCw,
  QrCode,
  ChevronRight,
  Radio
} from 'lucide-react';
import {
  MobileNotificationRecord,
  MobilePushActionOption
} from '../../types/mobileNotificationTypes';
import {
  loadPushLogs,
  handleMobileActionExecution
} from '../../utils/mobileNotificationData';
import { AuthUser, HospitalNotice } from '../../types';
import {
  doesNoticeMatchUser,
  hasUserAckNotice,
  isDispatchNoticeForUser
} from '../../utils/noticeUtils';

interface MobileNotificationCenterDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  onNavigateToMobileCollaboration: () => void;
  currentUserName?: string;
  currentUser?: AuthUser | null;
  onAcceptDispatchNotice?: (notice: HospitalNotice) => Promise<void> | void;
  onOpenDispatchOrder?: (workOrderId: string) => void;
}

export const MobileNotificationCenterDrawer: React.FC<MobileNotificationCenterDrawerProps> = ({
  isOpen,
  onClose,
  onNavigateToMobileCollaboration,
  currentUserName = '当班医工',
  currentUser = null,
  onAcceptDispatchNotice,
  onOpenDispatchOrder
}) => {
  const [logs, setLogs] = useState<MobileNotificationRecord[]>([]);
  const [dispatchNotices, setDispatchNotices] = useState<HospitalNotice[]>([]);
  const [acceptingNoticeId, setAcceptingNoticeId] = useState<string | null>(null);
  const [filterChannel, setFilterChannel] = useState<'all' | 'actionable' | 'wecom' | 'dingtalk' | 'pda'>('all');
  const [feedbackToast, setFeedbackToast] = useState<{ msg: string; type: 'success' | 'info' } | null>(null);

  const refreshDispatchNotices = async () => {
    try {
      const res = await fetch('/api/notices');
      const json = await res.json();
      if (json.success && Array.isArray(json.data)) {
        const list = (json.data as HospitalNotice[]).filter(
          n => n.targetScope === 'specific_user' && (!currentUser || doesNoticeMatchUser(n, currentUser))
        );
        setDispatchNotices(list.slice(0, 12));
      }
    } catch {
      // ignore offline
    }
  };

  const refreshLogs = () => {
    setLogs(loadPushLogs());
    void refreshDispatchNotices();
  };

  useEffect(() => {
    if (isOpen) {
      refreshLogs();
    }
  }, [isOpen, currentUser?.id, currentUser?.name]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  useEffect(() => {
    const handlePushEvent = () => refreshLogs();
    window.addEventListener('med_tech_mobile_push_event', handlePushEvent);
    window.addEventListener('med_tech_mobile_action_executed', handlePushEvent);
    window.addEventListener('hospital_notices_updated', handlePushEvent);
    return () => {
      window.removeEventListener('med_tech_mobile_push_event', handlePushEvent);
      window.removeEventListener('med_tech_mobile_action_executed', handlePushEvent);
      window.removeEventListener('hospital_notices_updated', handlePushEvent);
    };
  }, []);

  const handleExecuteAction = (record: MobileNotificationRecord, action: MobilePushActionOption) => {
    const res = handleMobileActionExecution(record.id, action, currentUserName);
    if (res.success) {
      setFeedbackToast({ msg: res.message, type: 'success' });
      refreshLogs();
      setTimeout(() => setFeedbackToast(null), 3500);
    }
  };

  const filteredLogs = useMemo(() => {
    if (filterChannel === 'actionable') {
      return logs.filter(l => l.isActionable && l.status !== 'actioned');
    }
    if (filterChannel === 'wecom') return logs.filter(l => l.channel === 'wecom');
    if (filterChannel === 'dingtalk') return logs.filter(l => l.channel === 'dingtalk');
    if (filterChannel === 'pda') return logs.filter(l => l.channel === 'pda');
    return logs;
  }, [logs, filterChannel]);

  const actionableCount = useMemo(() => {
    return logs.filter(l => l.isActionable && l.status !== 'actioned').length;
  }, [logs]);

  if (!isOpen) return null;

  return (
    <div
      className="apple-drawer-backdrop"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="全院移动协同通知中心"
    >
      <div
        className="apple-drawer-sheet apple-drawer-sm"
        onClick={e => e.stopPropagation()}
      >
        {/* 抽屉头部 */}
        <div className="apple-modal-header">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-[11px] bg-[var(--app-accent-soft)] border border-[var(--app-accent-border)] text-[var(--app-accent)] flex items-center justify-center shrink-0">
              <Smartphone className="w-4.5 h-4.5" strokeWidth={2} />
            </div>
            <div className="min-w-0">
              <h2 className="text-[0.95rem] font-semibold text-[var(--app-text)] tracking-[-0.015em] truncate">
                移动协同通知中心
              </h2>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={refreshLogs}
              className="apple-close-btn"
              title="刷新消息流"
              aria-label="刷新消息流"
            >
              <RefreshCw className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={onClose}
              className="apple-close-btn"
              title="关闭 (ESC)"
              aria-label="关闭通知中心"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Toast 反馈提示条 */}
        {feedbackToast && (
          <div className="px-4 py-2.5 bg-emerald-50/90 dark:bg-emerald-500/15 border-b border-emerald-200/80 dark:border-emerald-500/30 text-emerald-800 dark:text-emerald-300 text-xs flex items-center gap-2 shrink-0">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span className="flex-1 font-medium">{feedbackToast.msg}</span>
          </div>
        )}

        {/* Apple 分段筛选栏 */}
        <div className="px-4 py-2.5 bg-[var(--app-surface-subtle)]/55 border-b border-[var(--app-border)] flex items-center gap-1 overflow-x-auto text-xs shrink-0">
          {[
            { key: 'all' as const, label: `全部 (${logs.length})` },
            { key: 'actionable' as const, label: actionableCount > 0 ? `待办 (${actionableCount})` : '待办' },
            { key: 'wecom' as const, label: '企业微信', icon: MessageSquare },
            { key: 'dingtalk' as const, label: '钉钉', icon: Radio },
            { key: 'pda' as const, label: '移动PDA', icon: QrCode }
          ].map(tab => {
            const active = filterChannel === tab.key;
            const Icon = tab.icon;
            return (
              <button
                key={tab.key}
                type="button"
                onClick={() => setFilterChannel(tab.key)}
                className={`px-2.5 py-1.5 rounded-[9px] font-medium transition-all shrink-0 inline-flex items-center gap-1 cursor-pointer ${
                  active
                    ? 'bg-[var(--app-surface)] text-[var(--app-text)] shadow-2xs border border-[var(--app-border)] font-semibold'
                    : 'text-[var(--app-text-secondary)] hover:text-[var(--app-text)] hover:bg-[var(--app-surface-hover)] border border-transparent'
                }`}
              >
                {Icon && <Icon className="w-3.5 h-3.5 text-[var(--app-accent)]" />}
                <span className="tabular-nums">{tab.label}</span>
              </button>
            );
          })}
        </div>

        {/* 消息滚动列表 */}
        <div className="flex-1 min-h-0 overflow-y-auto p-4 space-y-3 custom-scrollbar">
          {/* 实时工程师定向派工消息专区 */}
          {dispatchNotices.length > 0 && (
            <div className="space-y-2 pb-3 border-b border-[var(--app-border)]">
              <div className="flex items-center justify-between text-[11px] font-semibold text-[var(--app-text-secondary)]">
                <span>实时工程师派工消息 ({dispatchNotices.length})</span>
                <span className="font-mono text-[var(--app-text-muted)]">服务端实时推送</span>
              </div>
              {dispatchNotices.map((dn) => {
                const isMine = isDispatchNoticeForUser(dn, currentUser);
                const isAcked = hasUserAckNotice(dn, currentUser) || (dn.readReceipts || []).some(r => r.acknowledged);
                const woId = dn.dispatchMeta?.workOrderId || dn.relatedWorkOrderId;
                return (
                  <div
                    key={dn.id}
                    className="rounded-xl p-3 border border-[var(--app-border)] bg-[var(--app-surface)] space-y-2"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="text-xs font-semibold text-[var(--app-text)] leading-snug">
                        {dn.title}
                      </div>
                      <span
                        className={`text-[11px] font-medium shrink-0 ${
                          isAcked
                            ? 'text-emerald-700 dark:text-emerald-400'
                            : 'text-rose-600 dark:text-rose-400'
                        }`}
                      >
                        {isAcked ? '已接单/签收' : '待响应'}
                      </span>
                    </div>
                    <p className="text-xs text-[var(--app-text-secondary)] leading-relaxed">
                      {dn.content}
                    </p>
                    <div className="flex items-center justify-between gap-2 pt-1 text-[11px] text-[var(--app-text-muted)] font-mono tabular-nums">
                      <span>
                        指派：{dn.targetUserNames?.join('、') || '工程师'} · {dn.createdAt}
                      </span>
                      <div className="flex items-center gap-1.5 font-sans">
                        {woId && onOpenDispatchOrder && (
                          <button
                            type="button"
                            onClick={() => onOpenDispatchOrder(woId)}
                            className="px-2 py-1 rounded-md border border-[var(--app-border)] text-[var(--app-text-secondary)] hover:bg-[var(--app-surface-hover)] cursor-pointer"
                          >
                            查看工单
                          </button>
                        )}
                        {!isAcked && isMine && onAcceptDispatchNotice && (
                          <button
                            type="button"
                            disabled={acceptingNoticeId === dn.id}
                            onClick={async () => {
                              setAcceptingNoticeId(dn.id);
                              try {
                                await onAcceptDispatchNotice(dn);
                                setFeedbackToast({ msg: `已接单响应工单 ${woId || ''}`, type: 'success' });
                                await refreshDispatchNotices();
                              } finally {
                                setAcceptingNoticeId(null);
                              }
                            }}
                            className="px-2.5 py-1 rounded-md bg-blue-600 hover:bg-blue-700 text-white font-medium cursor-pointer disabled:opacity-50"
                          >
                            {acceptingNoticeId === dn.id ? '提交中...' : dn.dispatchMeta?.isPreDispatch ? '签收协同' : '立即接单'}
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {filteredLogs.length === 0 && dispatchNotices.length === 0 ? (
            <div className="h-64 flex flex-col items-center justify-center text-center p-6 text-[var(--app-text-muted)]">
              <Bell className="w-9 h-9 mb-2.5 opacity-40" strokeWidth={1.5} />
              <p className="text-sm font-medium text-[var(--app-text-secondary)]">暂无当前分类的推送记录</p>
              <p className="text-xs mt-1">产生派工、审批或应急借调时将实时同步至此</p>
            </div>
          ) : (
            filteredLogs.map(item => {
              const isP1 = item.priority === 'P1_CRITICAL';
              const isP2 = item.priority === 'P2_URGENT';
              const isActioned = item.status === 'actioned';

              return (
                <div
                  key={item.id}
                  className={`rounded-[14px] p-3.5 border transition-colors ${
                    isP1
                      ? 'bg-[#FF3B30]/[0.05] border-[#FF3B30]/25'
                      : isP2
                      ? 'bg-amber-500/[0.06] border-amber-500/25'
                      : 'bg-[var(--app-surface)] border-[var(--app-border)]'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2 text-[11px]">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-semibold text-[var(--app-accent)]">
                        {item.channel === 'wecom' && '企业微信'}
                        {item.channel === 'dingtalk' && '钉钉'}
                        {item.channel === 'pda' && '移动护理PDA'}
                        {item.channel === 'sms' && '紧急短信'}
                      </span>
                      <span className="text-[var(--app-text-muted)]">·</span>
                      <span className={`font-semibold ${
                        isP1
                          ? 'text-[#D70015] dark:text-[#FF6961]'
                          : isP2
                          ? 'text-amber-700 dark:text-amber-300'
                          : 'text-[var(--app-text-muted)]'
                      }`}>
                        {item.priority === 'P1_CRITICAL' ? 'P1 极高' : item.priority === 'P2_URGENT' ? 'P2 紧急' : 'P3 常规'}
                      </span>
                      <span className="text-[var(--app-text-muted)] font-mono tabular-nums">
                        {item.timestamp.split(' ')[1]}
                      </span>
                    </div>

                    {isActioned ? (
                      <span className="inline-flex items-center gap-1 text-emerald-600 dark:text-emerald-400 font-medium shrink-0">
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        <span>已处置</span>
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 text-amber-600 dark:text-amber-400 font-medium shrink-0">
                        <Clock className="w-3.5 h-3.5" />
                        <span>待响应</span>
                      </span>
                    )}
                  </div>

                  <h3 className="text-[13px] font-semibold text-[var(--app-text)] mt-2 leading-snug">
                    {item.title}
                  </h3>
                  <p className="text-xs text-[var(--app-text-secondary)] mt-1 leading-relaxed">
                    {item.summary}
                  </p>

                  {(item.equipmentName || item.department) && (
                    <div className="mt-2.5 pt-2 border-t border-[var(--app-border-subtle)] grid grid-cols-2 gap-x-2 gap-y-1 text-[11px] text-[var(--app-text-muted)]">
                      {item.equipmentName && (
                        <div className="truncate">
                          机具：<span className="text-[var(--app-text)] font-medium">{item.equipmentName}</span>
                        </div>
                      )}
                      {item.department && (
                        <div className="truncate">
                          科室：<span className="text-[var(--app-text)] font-medium">{item.department}</span>
                        </div>
                      )}
                      {item.location && (
                        <div className="col-span-2 truncate">
                          地点：<span className="text-[var(--app-text-secondary)]">{item.location}</span>
                        </div>
                      )}
                    </div>
                  )}

                  {isActioned && item.actionTaken && (
                    <div className="mt-2.5 px-2.5 py-1.5 rounded-[9px] bg-emerald-50/80 dark:bg-emerald-500/12 border border-emerald-200/70 dark:border-emerald-500/25 text-[11px] text-emerald-800 dark:text-emerald-300 flex items-center justify-between gap-2">
                      <span className="font-medium truncate">{item.actionTaken}</span>
                      {item.responseDurationSeconds && (
                        <span className="text-[10.5px] shrink-0 font-mono tabular-nums opacity-85">
                          {item.responseDurationSeconds}s
                        </span>
                      )}
                    </div>
                  )}

                  {!isActioned && item.actions && item.actions.length > 0 && (
                    <div className="mt-3 pt-2.5 border-t border-[var(--app-border-subtle)] flex flex-wrap items-center gap-2">
                      {item.actions.map(act => (
                        <button
                          key={act.key}
                          type="button"
                          onClick={() => handleExecuteAction(item, act)}
                          className={`px-3 py-1.5 rounded-[9px] text-xs font-semibold cursor-pointer transition active:scale-[0.98] inline-flex items-center gap-1.5 ${
                            act.color === 'success'
                              ? 'bg-emerald-600 hover:bg-emerald-500 text-white'
                              : act.color === 'danger'
                              ? 'bg-[#FF3B30] hover:bg-[#E02D23] text-white'
                              : act.color === 'warning'
                              ? 'bg-amber-600 hover:bg-amber-500 text-white'
                              : 'bg-[var(--app-accent-solid)] hover:bg-[var(--app-accent-hover)] text-white'
                          }`}
                        >
                          <span>{act.label}</span>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>

        {/* 抽屉底部快捷栏 */}
        <div className="apple-modal-footer text-xs">
          <span className="text-[var(--app-text-muted)]">
            共 <strong className="text-[var(--app-text)] font-mono tabular-nums">{logs.length}</strong> 条协同消息
          </span>

          <button
            type="button"
            onClick={() => {
              onClose();
              onNavigateToMobileCollaboration();
            }}
            className="h-8.5 px-3.5 rounded-[10px] bg-[var(--app-accent-solid)] hover:bg-[var(--app-accent-hover)] text-white text-xs font-semibold transition inline-flex items-center gap-1 cursor-pointer"
          >
            <span>打开移动协同大厅</span>
            <ChevronRight className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>
    </div>
  );
};
