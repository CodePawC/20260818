import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertTriangle,
  Wrench,
  X,
  User,
  Building2,
  ArrowRight,
  Volume2,
  VolumeX,
  CheckCircle2,
  FileText,
  QrCode,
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
  onClose,
  onFastDispatch,
  onViewLogs,
  onViewEquipmentDetail,
  onViewRepairDetail,
  equipmentList = [],
  currentUser
}) => {
  const [isSoundMuted, setIsSoundMuted] = useState<boolean>(false);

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
      gain1.gain.setValueAtTime(0.16, now);
      gain1.gain.exponentialRampToValueAtTime(0.001, now + 0.35);
      osc1.connect(gain1);
      gain1.connect(ctx.destination);
      osc1.start(now);
      osc1.stop(now + 0.35);

      const osc2 = ctx.createOscillator();
      const gain2 = ctx.createGain();
      osc2.type = 'sine';
      osc2.frequency.setValueAtTime(1320, now + 0.12);
      gain2.gain.setValueAtTime(0.20, now + 0.12);
      gain2.gain.exponentialRampToValueAtTime(0.001, now + 0.55);
      osc2.connect(gain2);
      gain2.connect(ctx.destination);
      osc2.start(now + 0.12);
      osc2.stop(now + 0.55);
    } catch {
      // 忽略音频自动播放策略拦截
    }
  };

  useEffect(() => {
    if (alert && !alert.isRead) {
      playAlertChime();
    }
  }, [alert?.id]);

  if (!alert) return null;

  const matchedDevice = equipmentList.find(e => e.id === alert.equipmentId);
  const isP1 = alert.urgency === 'P1';
  const allowDispatch = canDispatchWorkOrder(currentUser);
  const allowDiscuss = canParticipateDispatchDiscussion(currentUser);

  const popupContent = (
    <div
      role="alertdialog"
      aria-label="收到临床扫码现场报修"
      className="fixed top-3 right-3 sm:top-4 sm:right-4 z-[140] w-[min(436px,calc(100vw-1.5rem))] max-h-[calc(100dvh-1.5rem)] sm:max-h-[calc(100dvh-2rem)] flex flex-col apple-floating-toast rounded-[20px] overflow-hidden"
    >
      {/* 顶部克制语义状态条 */}
      <div
        className={`h-1 w-full shrink-0 ${
          isP1 ? 'bg-[#FF3B30]' : 'bg-amber-500'
        }`}
      />

      {/* 标题栏 */}
      <div className="px-4 py-3 border-b border-[var(--app-border)] flex items-center justify-between gap-2 bg-[var(--apple-sheet-header)] shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          <div className={`w-7 h-7 rounded-[9px] flex items-center justify-center shrink-0 ${
            isP1
              ? 'bg-[#FF3B30]/[0.12] text-[#D70015] dark:text-[#FF6961]'
              : 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
          }`}>
            <QrCode className="w-3.5 h-3.5" />
          </div>
          <div className="min-w-0">
            <div className="text-xs font-semibold text-[var(--app-text)] truncate">
              收到临床扫码现场报修
            </div>
            <div className="text-[11px] font-mono tabular-nums text-[var(--app-text-muted)] truncate">
              {alert.urgency} · {isP1 ? '特急 15 分钟' : '紧急 30 分钟'} · {alert.timestamp}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={() => setIsSoundMuted(!isSoundMuted)}
            className="w-7 h-7 rounded-full flex items-center justify-center text-[var(--app-text-muted)] hover:text-[var(--app-text)] hover:bg-[var(--app-surface-hover)] transition cursor-pointer"
            title={isSoundMuted ? '已静音' : '声音提醒已开启'}
            aria-label="切换声音提醒"
          >
            {isSoundMuted ? <VolumeX className="w-3.5 h-3.5" /> : <Volume2 className="w-3.5 h-3.5" />}
          </button>
          <button
            type="button"
            onClick={onClose}
            className="w-7 h-7 rounded-full flex items-center justify-center text-[var(--app-text-muted)] hover:text-[var(--app-text)] hover:bg-[var(--app-surface-hover)] transition cursor-pointer"
            title="关闭提醒"
            aria-label="关闭报修提醒"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* 主体内容（支持内部滚动，小屏与长故障描述均完整展示） */}
      <div className="p-4 text-xs space-y-3 flex-1 min-h-0 overflow-y-auto overscroll-contain">
        <div>
          <h4 className="font-semibold text-[14px] text-[var(--app-text)] tracking-[-0.01em] break-words">
            {alert.equipmentName}
          </h4>
          <div className="flex items-center flex-wrap gap-x-2 gap-y-0.5 mt-1 text-[11px] text-[var(--app-text-muted)] font-mono tabular-nums">
            <span>工单 <strong className="text-[var(--app-accent)] font-semibold">{alert.workOrderId}</strong></span>
            <span>·</span>
            <span className="break-all">{alert.rawRecordNo || '扫码直报'}</span>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 bg-[var(--app-surface-subtle)] p-3 rounded-[12px] border border-[var(--app-border-subtle)] text-[11px]">
          <div className="min-w-0">
            <span className="text-[var(--app-text-muted)] block">报修科室</span>
            <div className="font-semibold text-[var(--app-text)] flex items-center gap-1 mt-0.5">
              <Building2 className="w-3 h-3 text-[var(--app-accent)] shrink-0" />
              <span className="truncate">{alert.department}</span>
            </div>
          </div>

          <div className="min-w-0">
            <span className="text-[var(--app-text-muted)] block">报修人员</span>
            <div className="font-semibold text-[var(--app-text)] flex items-center gap-1 mt-0.5">
              <User className="w-3 h-3 text-[var(--app-accent)] shrink-0" />
              <span className="truncate">{alert.reporterName || '医护人员'}</span>
            </div>
            {alert.reporterPhone && (
              <div className="font-mono tabular-nums text-[10.5px] text-[var(--app-text-muted)] mt-0.5 break-all">
                {alert.reporterPhone}
              </div>
            )}
          </div>
        </div>

        <div className="space-y-1">
          <span className="text-[11px] text-[var(--app-text-muted)] font-medium block">故障现象</span>
          <div className="p-2.5 rounded-[12px] bg-[#FF3B30]/[0.06] border border-[#FF3B30]/18 text-[var(--app-text)] text-xs leading-relaxed break-words">
            {alert.faultDescription}
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
          <div className="flex items-center gap-1.5 min-w-0">
            {matchedDevice ? (
              <>
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                <span className="text-emerald-700 dark:text-emerald-300 font-medium truncate">台账已关联 {matchedDevice.id}</span>
              </>
            ) : (
              <>
                <AlertTriangle className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400 shrink-0" />
                <span className="text-amber-700 dark:text-amber-300 font-medium">设备待人工核验</span>
              </>
            )}
          </div>
          {onViewLogs && (
            <button
              type="button"
              onClick={onViewLogs}
              className="text-[var(--app-accent)] hover:underline font-medium inline-flex items-center gap-0.5 cursor-pointer shrink-0 whitespace-nowrap"
            >
              <span>接口日志</span>
              <ArrowRight className="w-3 h-3" />
            </button>
          )}
        </div>
      </div>

      {/* 底部操作栏（固定底栏，自动换行，防止按钮被截断） */}
      <div className="px-4 py-3 bg-[var(--apple-sheet-footer)] border-t border-[var(--app-border)] flex flex-wrap items-center justify-between gap-2 shrink-0">
        <button
          type="button"
          onClick={onClose}
          className="px-2.5 py-1.5 text-[var(--app-text-secondary)] hover:text-[var(--app-text)] hover:bg-[var(--app-surface-hover)] rounded-[9px] text-xs font-medium transition cursor-pointer whitespace-nowrap"
        >
          稍后处置
        </button>

        <div className="flex items-center flex-wrap gap-1.5 justify-end">
          {onViewRepairDetail && (
            <button
              type="button"
              onClick={() => {
                onClose();
                onViewRepairDetail(alert);
              }}
              className="px-2.5 py-1.5 bg-[var(--app-surface)] hover:bg-[var(--app-surface-hover)] text-[var(--app-text)] border border-[var(--app-border)] rounded-[9px] text-xs font-medium transition inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
            >
              <Eye className="w-3.5 h-3.5 text-[var(--app-accent)] shrink-0" />
              <span>详情</span>
            </button>
          )}

          {matchedDevice && onViewEquipmentDetail && (
            <button
              type="button"
              onClick={() => {
                onClose();
                onViewEquipmentDetail(matchedDevice);
              }}
              className="px-2.5 py-1.5 bg-[var(--app-surface)] hover:bg-[var(--app-surface-hover)] text-[var(--app-text)] border border-[var(--app-border)] rounded-[9px] text-xs font-medium transition inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
            >
              <FileText className="w-3 h-3 text-[var(--app-text-muted)] shrink-0" />
              <span>档案</span>
            </button>
          )}

          {allowDiscuss && (
            <button
              type="button"
              onClick={() => {
                onClose();
                onFastDispatch(matchedDevice, alert);
              }}
              className="px-3 py-1.5 bg-[#FF3B30] hover:bg-[#E02D23] text-white rounded-[9px] text-xs font-semibold transition inline-flex items-center gap-1 cursor-pointer active:scale-[0.98] whitespace-nowrap"
            >
              <Wrench className="w-3.5 h-3.5 shrink-0" />
              <span>{allowDispatch ? '立即派工' : '参与讨论'}</span>
            </button>
          )}
        </div>
      </div>
    </div>
  );

  if (typeof document !== 'undefined' && document.body) {
    return createPortal(popupContent, document.body);
  }
  return popupContent;
};
