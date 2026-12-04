import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertTriangle,
  Wrench,
  X,
  ArrowRight,
  Volume2,
  VolumeX,
  CheckCircle2,
  ChevronUp,
  Eye
} from 'lucide-react';
import { MedicalEquipment, AuthUser } from '../types';
import { canDispatchWorkOrder, canParticipateDispatchDiscussion } from '../utils/authUtils';

export interface RepairAlertData {
  id: string;
  timestamp: string;
  workOrderId: string;
  equipmentId: string;
  equipmentName: string;
  department: string;
  sn?: string;
  reporterName: string;
  reporterPhone: string;
  faultDescription: string;
  urgency: 'P1' | 'P2' | 'P3';
  source: string;
  isRead: boolean;
  rawRecordNo?: string;
  photoUrl?: string;
}

interface RepairAlertPopupModalProps {
  alert: RepairAlertData | null;
  isOpen?: boolean;
  onClose: () => void;
  onFastDispatch: (device?: MedicalEquipment, alertData?: RepairAlertData) => void;
  onViewLogs?: () => void;
  onViewEquipmentDetail?: (device: MedicalEquipment) => void;
  onViewRepairDetail?: (alert: RepairAlertData) => void;
  equipmentList?: MedicalEquipment[];
  currentUser?: AuthUser | null;
}

export const RepairAlertPopupModal: React.FC<RepairAlertPopupModalProps> = ({
  alert,
  isOpen = true,
  onClose,
  onFastDispatch,
  onViewLogs,
  onViewEquipmentDetail,
  onViewRepairDetail,
  equipmentList = [],
  currentUser
}) => {
  const [isSoundMuted, setIsSoundMuted] = useState<boolean>(false);
  const [caretRightPx, setCaretRightPx] = useState<number>(68);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const lastChimedIdRef = useRef<string>('');

  const playAlertChime = () => {
    if (isSoundMuted) return;
    try {
      const AudioContext = window.AudioContext || (window as any).webkitAudioContext;
      if (!AudioContext) return;
      const ctx = new AudioContext();
      const now = ctx.currentTime;

      const osc1 = ctx.createOscillator();
      const gain1 = ctx.createGain();
      osc1.type = 'sine';
      osc1.frequency.setValueAtTime(880, now);
      gain1.gain.setValueAtTime(0.14, now);
      gain1.gain.exponentialRampToValueAtTime(0.001, now + 0.32);
      osc1.connect(gain1);
      gain1.connect(ctx.destination);
      osc1.start(now);
      osc1.stop(now + 0.32);

      const osc2 = ctx.createOscillator();
      const gain2 = ctx.createGain();
      osc2.type = 'sine';
      osc2.frequency.setValueAtTime(1320, now + 0.12);
      gain2.gain.setValueAtTime(0.18, now + 0.12);
      gain2.gain.exponentialRampToValueAtTime(0.001, now + 0.5);
      osc2.connect(gain2);
      gain2.connect(ctx.destination);
      osc2.start(now + 0.12);
      osc2.stop(now + 0.5);
    } catch {
      // 忽略浏览器自动播放策略拦截
    }
  };

  useEffect(() => {
    if (isOpen && alert && !alert.isRead && lastChimedIdRef.current !== alert.id) {
      lastChimedIdRef.current = alert.id;
      playAlertChime();
    }
  }, [isOpen, alert?.id, alert?.isRead]);

  // ESC 快捷键收起至顶栏入口
  useEffect(() => {
    if (!isOpen || !alert) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, alert, onClose]);

  // 动态对齐右上角顶栏「报修提醒」触发按钮，形成清晰的物理归属指向
  useLayoutEffect(() => {
    if (!isOpen || !alert) return;
    const updateCaretPosition = () => {
      const anchor = document.querySelector<HTMLElement>('[data-repair-alert-anchor="true"]');
      const panel = containerRef.current;
      if (!anchor || !panel) return;
      const anchorRect = anchor.getBoundingClientRect();
      const panelRect = panel.getBoundingClientRect();
      const anchorCenterX = anchorRect.left + anchorRect.width / 2;
      const offsetFromRight = panelRect.right - anchorCenterX;
      const clamped = Math.max(20, Math.min(panelRect.width - 24, offsetFromRight));
      setCaretRightPx(Math.round(clamped));
    };

    updateCaretPosition();
    window.addEventListener('resize', updateCaretPosition);
    return () => window.removeEventListener('resize', updateCaretPosition);
  }, [isOpen, alert?.id]);

  if (!isOpen || !alert) return null;

  const matchedDevice = equipmentList.find(e => e.id === alert.equipmentId);
  const isP1 = alert.urgency === 'P1';
  const isP2 = alert.urgency === 'P2';
  const allowDispatch = canDispatchWorkOrder(currentUser);
  const allowDiscuss = canParticipateDispatchDiscussion(currentUser);

  const urgencyLabel = isP1 ? 'P1 特急' : isP2 ? 'P2 紧急' : 'P3 常规';
  const urgencyDotClass = isP1
    ? 'bg-[#FF3B30]'
    : isP2
      ? 'bg-amber-500'
      : 'bg-[var(--app-accent)]';
  const urgencyTextClass = isP1
    ? 'text-[#D70015] dark:text-[#FF6961]'
    : isP2
      ? 'text-amber-700 dark:text-amber-300'
      : 'text-[var(--app-accent)]';

  const popupContent = (
    <div
      ref={containerRef}
      role="dialog"
      aria-label="临床报修提醒"
      className="fixed top-[62px] right-4 sm:right-6 z-[110] w-[min(392px,calc(100vw-2rem))] max-h-[calc(100dvh-5rem)] flex flex-col"
    >
      {/* 指向顶栏「报修提醒」按钮的锚点指示三角 */}
      <div
        aria-hidden="true"
        style={{ right: `${caretRightPx - 6}px` }}
        className="w-3 h-3 rotate-45 bg-[var(--app-surface)] border-l border-t border-[var(--app-border-strong)] absolute -top-[6px] z-10 pointer-events-none"
      />

      <div className="relative flex flex-col rounded-[14px] bg-[var(--app-surface)] border border-[var(--app-border-strong)] shadow-[0_18px_48px_-12px_rgba(15,23,42,0.22)] dark:shadow-[0_24px_56px_-12px_rgba(0,0,0,0.68)] overflow-hidden">
        {/* 顶栏 */}
        <div className="px-4 py-3 border-b border-[var(--app-border-subtle)] flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            <span className={`w-2 h-2 rounded-full shrink-0 ${urgencyDotClass}`} />
            <span className="text-[0.8125rem] font-semibold text-[var(--app-text)] whitespace-nowrap">
              临床报修提醒
            </span>
            <span className={`text-[0.75rem] font-medium whitespace-nowrap ${urgencyTextClass}`}>
              {urgencyLabel}
            </span>
          </div>

          <div className="flex items-center gap-1 shrink-0">
            <span className="text-[0.72rem] font-mono tabular-nums text-[var(--app-text-muted)] mr-1 hidden sm:inline">
              {alert.timestamp}
            </span>
            <button
              type="button"
              onClick={() => setIsSoundMuted(prev => !prev)}
              className="w-7 h-7 rounded-[7px] flex items-center justify-center text-[var(--app-text-muted)] hover:text-[var(--app-text)] hover:bg-[var(--app-surface-hover)] transition-colors cursor-pointer"
              title={isSoundMuted ? '开启提示音' : '静音提示'}
              aria-label="切换声音提醒"
            >
              {isSoundMuted ? <VolumeX className="w-3.5 h-3.5" /> : <Volume2 className="w-3.5 h-3.5" />}
            </button>
            <button
              type="button"
              onClick={onClose}
              className="w-7 h-7 rounded-[7px] flex items-center justify-center text-[var(--app-text-muted)] hover:text-[var(--app-text)] hover:bg-[var(--app-surface-hover)] transition-colors cursor-pointer"
              title="收起至右上角「报修提醒」"
              aria-label="收起报修提醒"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {/* 主体内容 */}
        <div className="px-4 py-3.5 space-y-3 flex-1 min-h-0 overflow-y-auto overscroll-contain">
          {/* 设备与工单号 */}
          <div>
            <h4 className="text-[0.9375rem] font-semibold text-[var(--app-text)] tracking-[-0.015em] leading-snug break-words">
              {alert.equipmentName}
            </h4>
            <div className="flex items-center flex-wrap gap-x-2 gap-y-0.5 mt-1 text-[0.75rem] text-[var(--app-text-muted)] font-mono tabular-nums">
              <span className="text-[var(--app-accent)] font-medium">{alert.workOrderId}</span>
              {alert.rawRecordNo && (
                <>
                  <span>·</span>
                  <span className="break-all">{alert.rawRecordNo}</span>
                </>
              )}
              <span className="sm:hidden">· {alert.timestamp}</span>
            </div>
          </div>

          {/* 科室与报修人（极简双列） */}
          <div className="grid grid-cols-2 gap-3 pt-2.5 border-t border-[var(--app-border-subtle)] text-[0.78rem]">
            <div className="min-w-0">
              <div className="text-[0.7rem] text-[var(--app-text-muted)]">报修科室</div>
              <div className="font-medium text-[var(--app-text)] truncate mt-0.5">
                {alert.department}
              </div>
            </div>
            <div className="min-w-0">
              <div className="text-[0.7rem] text-[var(--app-text-muted)]">报修人</div>
              <div className="font-medium text-[var(--app-text)] truncate mt-0.5">
                {alert.reporterName || '临床医护'}
                {alert.reporterPhone && (
                  <span className="font-mono tabular-nums font-normal text-[var(--app-text-muted)] ml-1.5 text-[0.72rem]">
                    {alert.reporterPhone}
                  </span>
                )}
              </div>
            </div>
          </div>

          {/* 故障现象 */}
          <div className="rounded-[10px] bg-[var(--app-surface-subtle)] border border-[var(--app-border-subtle)] px-3 py-2.5">
            <div className="text-[0.7rem] text-[var(--app-text-muted)] mb-1">故障描述</div>
            <p className="text-[0.8125rem] leading-[1.55] text-[var(--app-text)] break-words">
              {alert.faultDescription}
            </p>
          </div>

          {/* 台账关联与日志直达 */}
          <div className="flex items-center justify-between gap-2 text-[0.75rem]">
            {matchedDevice ? (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onViewEquipmentDetail?.(matchedDevice);
                }}
                disabled={!onViewEquipmentDetail}
                className="inline-flex items-center gap-1.5 min-w-0 text-emerald-700 dark:text-emerald-400 hover:underline disabled:no-underline cursor-pointer disabled:cursor-default"
              >
                <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                <span className="truncate font-mono tabular-nums">台账 {matchedDevice.id}</span>
              </button>
            ) : (
              <span className="inline-flex items-center gap-1.5 text-amber-700 dark:text-amber-300">
                <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                <span>设备待人工核验</span>
              </span>
            )}

            {onViewLogs && (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onViewLogs();
                }}
                className="text-[var(--app-text-muted)] hover:text-[var(--app-accent)] font-medium inline-flex items-center gap-0.5 transition-colors cursor-pointer shrink-0 whitespace-nowrap"
              >
                <span>回调日志</span>
                <ArrowRight className="w-3 h-3" />
              </button>
            )}
          </div>
        </div>

        {/* 底部操作栏 */}
        <div className="px-4 py-3 bg-[var(--app-surface-subtle)]/70 border-t border-[var(--app-border-subtle)] flex items-center justify-between gap-2 shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="h-8 px-2.5 rounded-[8px] text-[0.78rem] font-medium text-[var(--app-text-secondary)] hover:text-[var(--app-text)] hover:bg-[var(--app-surface-hover)] inline-flex items-center gap-1 transition-colors cursor-pointer whitespace-nowrap"
            title="收起后可随时点击右上角「报修提醒」再次查看"
          >
            <ChevronUp className="w-3.5 h-3.5 text-[var(--app-text-muted)]" />
            <span>收起至顶栏</span>
          </button>

          <div className="flex items-center gap-2 shrink-0">
            {onViewRepairDetail && (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onViewRepairDetail(alert);
                }}
                className="h-8 px-3 rounded-[8px] bg-[var(--app-surface)] hover:bg-[var(--app-surface-hover)] text-[var(--app-text)] border border-[var(--app-border)] text-[0.78rem] font-medium transition-colors inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
              >
                <Eye className="w-3.5 h-3.5 text-[var(--app-text-muted)] shrink-0" />
                <span>详情</span>
              </button>
            )}

            {allowDiscuss && (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onFastDispatch(matchedDevice, alert);
                }}
                className={`h-8 px-3.5 rounded-[8px] text-white text-[0.78rem] font-medium transition-all inline-flex items-center gap-1.5 cursor-pointer active:scale-[0.98] whitespace-nowrap ${
                  isP1
                    ? 'bg-[#D70015] hover:bg-[#B80012]'
                    : 'bg-[var(--app-accent)] hover:opacity-95'
                }`}
              >
                <Wrench className="w-3.5 h-3.5 shrink-0" />
                <span>{allowDispatch ? '立即派工' : '参与讨论'}</span>
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );

  if (typeof document !== 'undefined' && document.body) {
    return createPortal(popupContent, document.body);
  }
  return popupContent;
};
