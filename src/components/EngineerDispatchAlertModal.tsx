import React, { useState } from 'react';
import { createPortal } from 'react-dom';
import {
  BellRing,
  CheckCircle2,
  MapPin,
  Phone,
  Wrench,
  Clock,
  ArrowRight,
  X,
  Building2,
  FileText
} from 'lucide-react';
import { AuthUser, HospitalNotice } from '../types';

interface EngineerDispatchAlertModalProps {
  notice: HospitalNotice;
  currentUser: AuthUser | null;
  pendingCount?: number;
  onAcceptOrder: (notice: HospitalNotice) => Promise<void> | void;
  onOpenDispatchHall: (notice: HospitalNotice) => Promise<void> | void;
  onDismiss: (notice: HospitalNotice) => Promise<void> | void;
}

const PRIORITY_LABEL: Record<string, { label: string; textClass: string }> = {
  P1_CRITICAL: { label: 'P1 特急生命支持 · 15分钟SLA', textClass: 'text-rose-700 dark:text-rose-400' },
  P2_URGENT: { label: 'P2 紧急优先 · 30分钟SLA', textClass: 'text-amber-700 dark:text-amber-400' },
  P3_STANDARD: { label: 'P3 标准常规 · 2小时SLA', textClass: 'text-blue-700 dark:text-blue-400' },
  P4_PLANNED: { label: 'P4 计划维护', textClass: 'text-slate-600 dark:text-slate-400' }
};

export const EngineerDispatchAlertModal: React.FC<EngineerDispatchAlertModalProps> = ({
  notice,
  currentUser,
  pendingCount = 1,
  onAcceptOrder,
  onOpenDispatchHall,
  onDismiss
}) => {
  const [isAccepting, setIsAccepting] = useState(false);
  const [desktopPerm, setDesktopPerm] = useState<string>(() => {
    if (typeof window !== 'undefined' && 'Notification' in window) {
      return window.Notification.permission;
    }
    return 'unsupported';
  });

  const meta = notice.dispatchMeta;
  const isPreDispatch = Boolean(meta?.isPreDispatch);
  const priorityInfo = PRIORITY_LABEL[meta?.priority || 'P2_URGENT'] || PRIORITY_LABEL.P2_URGENT;

  const handleRequestDesktopPermission = async () => {
    try {
      if (typeof window === 'undefined' || !('Notification' in window)) return;
      const perm = await window.Notification.requestPermission();
      setDesktopPerm(perm);
    } catch {
      // ignore sandbox errors
    }
  };

  const handleAcceptClick = async () => {
    if (isAccepting) return;
    setIsAccepting(true);
    try {
      await onAcceptOrder(notice);
    } finally {
      setIsAccepting(false);
    }
  };

  const modalContent = (
    <div
      className="apple-modal-backdrop z-[150]"
      onClick={() => onDismiss(notice)}
      role="dialog"
      aria-modal="true"
      aria-label={isPreDispatch ? '新预派工拟定协同通知' : '新维修派工任务指令'}
    >
      <div
        className="apple-modal-panel apple-modal-sm"
        onClick={(e) => e.stopPropagation()}
      >
        {/* 顶部标题栏 */}
        <div className="apple-modal-header">
          <div className="flex items-start gap-3 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-[var(--app-accent-soft)] border border-[var(--app-accent-border)] text-[var(--app-accent)] flex items-center justify-center shrink-0 mt-0.5">
              <BellRing className="w-4.5 h-4.5" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h3 className="text-[0.95rem] font-semibold text-[var(--app-text)] tracking-[-0.015em]">
                  {isPreDispatch ? '新预派工拟定协同通知' : '新维修派工任务指令'}
                </h3>
                {pendingCount > 1 && (
                  <span className="text-[11px] font-mono tabular-nums text-amber-600 dark:text-amber-400 font-semibold">
                    共 {pendingCount} 条待响应
                  </span>
                )}
              </div>
              <div className="mt-0.5 text-xs text-[var(--app-text-muted)] font-mono tabular-nums break-all">
                工单 {meta?.workOrderId || notice.relatedWorkOrderId || notice.id} · {meta?.dispatchTime || notice.createdAt}
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={() => onDismiss(notice)}
            className="apple-close-btn"
            aria-label="稍后处理"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* 主体信息区（可垂直滚动，永不截断底部按钮） */}
        <div className="p-5 flex-1 min-h-0 overflow-y-auto overscroll-contain space-y-4">
          {/* 优先级与接收人确认行 */}
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs pb-3 border-b border-[var(--app-border)]">
            <span className={`font-semibold ${priorityInfo.textClass}`}>
              {priorityInfo.label}
            </span>
            <span className="text-[var(--app-text-muted)]">
              指派工程师：<strong className="text-[var(--app-text)]">{currentUser?.name || notice.targetUserNames?.[0] || '值班工程师'}</strong>
            </span>
          </div>

          {/* 设备与报修科室明细 */}
          <div className="space-y-2.5">
            <div className="flex items-start justify-between gap-3 flex-wrap">
              <div className="min-w-0">
                <div className="text-[0.95rem] font-semibold text-[var(--app-text)] break-words">
                  {meta?.equipmentName || notice.title}
                </div>
                {meta?.equipmentModel && (
                  <div className="text-xs font-mono text-[var(--app-text-muted)] mt-0.5 break-all">
                    型号：{meta.equipmentModel}
                  </div>
                )}
              </div>
              {meta?.dispatchChannel === 'outsourced' && meta?.externalPartner && (
                <span className="text-xs font-medium text-amber-700 dark:text-amber-400 shrink-0">
                  外协协同 · {meta.externalPartner}
                </span>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs text-[var(--app-text-secondary)] pt-1">
              <div className="flex items-center gap-1.5 min-w-0">
                <Building2 className="w-3.5 h-3.5 text-[var(--app-text-muted)] shrink-0" />
                <span className="truncate">{meta?.department || '临床科室'}</span>
              </div>
              <div className="flex items-center gap-1.5 min-w-0">
                <MapPin className="w-3.5 h-3.5 text-[var(--app-text-muted)] shrink-0" />
                <span className="truncate">{meta?.location || '科室使用现场'}</span>
              </div>
              {(meta?.reporterName || meta?.reporterPhone) && (
                <div className="flex items-center gap-1.5 min-w-0">
                  <Phone className="w-3.5 h-3.5 text-[var(--app-text-muted)] shrink-0" />
                  <span className="font-mono tabular-nums break-all">
                    报修人：{meta.reporterName || '临床医护'}{meta.reporterPhone ? ` · ${meta.reporterPhone}` : ''}
                  </span>
                </div>
              )}
              <div className="flex items-center gap-1.5 min-w-0">
                <Clock className="w-3.5 h-3.5 text-[var(--app-text-muted)] shrink-0" />
                <span className="truncate">签发调度：{meta?.dispatcherName || notice.senderName}</span>
              </div>
            </div>
          </div>

          {/* 故障现象与调度指令 */}
          <div className="px-3.5 py-3 rounded-xl bg-[var(--app-surface-subtle)] border border-[var(--app-border)] space-y-2 text-xs">
            <div className="flex items-start gap-2">
              <Wrench className="w-3.5 h-3.5 text-[var(--app-text-muted)] shrink-0 mt-0.5" />
              <div className="min-w-0 break-words leading-relaxed">
                <span className="text-[var(--app-text-muted)]">故障现象：</span>
                <span className="text-[var(--app-text)] font-medium">
                  {meta?.faultDescription || notice.content}
                </span>
              </div>
            </div>
            {meta?.dispatchNotes && (
              <div className="flex items-start gap-2 pt-1.5 border-t border-[var(--app-border)]">
                <FileText className="w-3.5 h-3.5 text-[var(--app-text-muted)] shrink-0 mt-0.5" />
                <div className="min-w-0 break-words leading-relaxed">
                  <span className="text-[var(--app-text-muted)]">调度指令：</span>
                  <span className="text-[var(--app-text-secondary)]">{meta.dispatchNotes}</span>
                </div>
              </div>
            )}
          </div>

          {desktopPerm === 'default' && (
            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[var(--app-text-muted)] pt-1">
              <span>开启浏览器桌面提醒，切换页面或后台挂机时也能即时收到派工弹窗</span>
              <button
                type="button"
                onClick={handleRequestDesktopPermission}
                className="text-[var(--app-accent)] font-medium hover:underline whitespace-nowrap cursor-pointer"
              >
                开启桌面提醒
              </button>
            </div>
          )}
        </div>

        {/* 底部操作按钮（固定不折叠，自动换行防裁剪） */}
        <div className="apple-modal-footer flex-wrap gap-2">
          <button
            type="button"
            onClick={() => onDismiss(notice)}
            className="px-3 py-1.5 rounded-lg text-xs font-medium text-[var(--app-text-secondary)] hover:bg-[var(--app-surface-hover)] transition-colors cursor-pointer whitespace-nowrap"
          >
            稍后处理
          </button>

          <div className="flex items-center flex-wrap gap-2">
            <button
              type="button"
              onClick={() => onOpenDispatchHall(notice)}
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-[var(--app-border)] bg-[var(--app-surface)] text-xs font-medium text-[var(--app-text)] hover:bg-[var(--app-surface-hover)] transition-colors cursor-pointer whitespace-nowrap"
            >
              前往调度大厅
              <ArrowRight className="w-3.5 h-3.5" />
            </button>

            <button
              type="button"
              disabled={isAccepting}
              onClick={handleAcceptClick}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap"
            >
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              {isAccepting
                ? '提交中...'
                : isPreDispatch
                  ? '签收并参与方案讨论'
                  : '立即接单响应'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );

  if (typeof document !== 'undefined' && document.body) {
    return createPortal(modalContent, document.body);
  }
  return modalContent;
};
