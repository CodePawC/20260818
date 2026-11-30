import React, { useEffect, useState } from 'react';
import { CheckCircle2, Loader2, Sparkles, X } from 'lucide-react';
import {
  AdverseEventRecord,
  AdverseEventSeverity,
  CausalityConclusion,
} from '../../types/adverseEventTypes';
import {
  ADVERSE_EVENTS_UPDATED_EVENT,
  AiMdrDraftPayload,
  SuspectedAdverseEventSignal,
  buildDefaultDraftFromSignal,
  createAdverseEventRecordFromDraft,
} from '../../utils/aiAdverseEventSensor';
import { loadStoredAdverseEvents, saveStoredAdverseEvents } from '../../utils/adverseEventData';

interface AiMdrGeneratorModalProps {
  hospitalName: string;
  signals: SuspectedAdverseEventSignal[];
  initialSignalId?: string;
  onClose: () => void;
  onCreated: (record: AdverseEventRecord) => void;
}

const SEVERITY_OPTIONS: Array<{ value: AdverseEventSeverity; label: string; deadlineHint: string }> = [
  { value: 'serious_injury', label: '严重伤害', deadlineHint: '7日内法定直报' },
  { value: 'potential_serious_harm', label: '潜在严重伤害 (Near-Miss)', deadlineHint: '7日内警戒直报' },
  { value: 'other', label: '其他不良事件', deadlineHint: '20日内常规监测' },
];

const CAUSALITY_OPTIONS: Array<{ value: CausalityConclusion; label: string }> = [
  { value: 'definite', label: '肯定相关' },
  { value: 'probable', label: '很可能相关' },
  { value: 'possible', label: '可能相关' },
];

export const AiMdrGeneratorModal: React.FC<AiMdrGeneratorModalProps> = ({
  hospitalName,
  signals,
  initialSignalId,
  onClose,
  onCreated,
}) => {
  const [selectedId, setSelectedId] = useState<string>(
    () => initialSignalId || signals[0]?.id || ''
  );

  const activeSignal =
    signals.find((s) => s.id === selectedId) || signals[0] || null;

  const [draft, setDraft] = useState<AiMdrDraftPayload>(() =>
    activeSignal
      ? buildDefaultDraftFromSignal(activeSignal)
      : {
          title: '',
          severity: 'potential_serious_harm',
          harmDescription: '',
          faultPhenomenon: '',
          immediateAction: '',
          causalityConclusion: 'probable',
          capaTitle: '',
          capaDescription: '',
        }
  );

  const [isAiDrafting, setIsAiDrafting] = useState(false);
  const [aiModelLabel, setAiModelLabel] = useState<string>('');
  const [aiError, setAiError] = useState<string>('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [createdRecord, setCreatedRecord] = useState<AdverseEventRecord | null>(null);

  // Sync baseline draft whenever user switches suspected signal
  useEffect(() => {
    if (!activeSignal) return;
    setDraft(buildDefaultDraftFromSignal(activeSignal));
    setAiModelLabel('');
    setAiError('');
    setCreatedRecord(null);
  }, [activeSignal?.id]);

  // Capture ESC so closing modal does not exit the wallboard
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [onClose]);

  const handleRunGeminiDraft = async () => {
    if (!activeSignal || isAiDrafting) return;
    setIsAiDrafting(true);
    setAiError('');
    try {
      const res = await fetch('/api/ai/adverse-event-draft', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          hospitalName,
          equipmentName: activeSignal.equipmentName,
          equipmentModel: activeSignal.equipmentModel,
          department: activeSignal.department,
          deviceRiskClass: activeSignal.deviceRiskClass,
          faultSummary: activeSignal.faultSummary,
          triggerSignals: activeSignal.triggerSignals,
          severity: draft.severity,
        }),
      });
      const payload = await res.json().catch(() => ({}));
      if (!res.ok || !payload?.success || !payload?.data) {
        setAiError(payload?.error || `AI 拟稿服务暂时不可用（HTTP ${res.status}），您可直接审校下方结构化初稿并保存。`);
        return;
      }
      const d = payload.data as Partial<AiMdrDraftPayload>;
      setDraft((prev) => ({
        title: d.title || prev.title,
        severity:
          d.severity === 'serious_injury' ||
          d.severity === 'potential_serious_harm' ||
          d.severity === 'other'
            ? d.severity
            : prev.severity,
        harmDescription: d.harmDescription || prev.harmDescription,
        faultPhenomenon: d.faultPhenomenon || prev.faultPhenomenon,
        immediateAction: d.immediateAction || prev.immediateAction,
        causalityConclusion:
          d.causalityConclusion === 'definite' ||
          d.causalityConclusion === 'probable' ||
          d.causalityConclusion === 'possible'
            ? d.causalityConclusion
            : prev.causalityConclusion,
        capaTitle: d.capaTitle || prev.capaTitle,
        capaDescription: d.capaDescription || prev.capaDescription,
      }));
      setAiModelLabel(payload.model || 'gemini-4-hydrogen');
    } catch {
      setAiError('网络连接异常，暂未能调用 AI 拟稿接口，您可直接编辑结构化初稿后提交。');
    } finally {
      setIsAiDrafting(false);
    }
  };

  const handleConfirmGenerate = async () => {
    if (!activeSignal || isSubmitting) return;
    setIsSubmitting(true);
    try {
      const newRecord = createAdverseEventRecordFromDraft(
        activeSignal,
        draft,
        '医工质控 · AI感知',
        aiModelLabel || undefined
      );

      // Persist to localStorage immediately
      const existing = loadStoredAdverseEvents();
      const updated = [newRecord, ...existing.filter((e) => e.id !== newRecord.id)];
      saveStoredAdverseEvents(updated);

      // Sync to backend persistent store
      await fetch('/api/adverse-events', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(newRecord),
      }).catch(() => {});

      window.dispatchEvent(new CustomEvent(ADVERSE_EVENTS_UPDATED_EVENT));
      setCreatedRecord(newRecord);
      onCreated(newRecord);
    } finally {
      setIsSubmitting(false);
    }
  };

  if (!activeSignal) return null;

  return (
    <div
      className="fixed inset-0 z-[130] bg-slate-900/35 backdrop-blur-[3px] flex items-center justify-center p-4 select-text"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="医疗器械不良事件 AI 感知与直报生成"
    >
      <div
        className="w-full max-w-[780px] max-h-[88vh] bg-white border border-[#E5E5EA] rounded-[20px] shadow-[0_24px_64px_rgba(15,23,42,0.22)] flex flex-col overflow-hidden text-[#1D1D1F]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Apple Sheet Header */}
        <div className="px-6 py-4 bg-[#F9F9FB] border-b border-[#E5E5EA] flex items-center justify-between gap-4 shrink-0">
          <div className="min-w-0">
            <h3 className="text-[16px] font-semibold text-[#1D1D1F] tracking-[-0.02em]">
              医疗器械不良事件 AI 感知与直报生成
            </h3>
            <p className="text-[12px] text-[#6E6E73] mt-0.5">
              仅限未超期在用医疗器械 · 依据《医疗器械不良事件监测和再评价管理办法》自动映射台账与法定直报时限
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-8 h-8 rounded-full hover:bg-[#E5E5EA]/70 text-[#6E6E73] hover:text-[#1D1D1F] flex items-center justify-center shrink-0 cursor-pointer"
            aria-label="关闭窗口"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 min-h-0 overflow-y-auto px-6 py-4 space-y-4">
          {/* Signal Selector Tabs (if multiple suspected signals) */}
          {signals.length > 1 && (
            <div className="space-y-1.5">
              <div className="text-[11.5px] font-semibold text-[#6E6E73]">
                AI 实时嗅探疑似信号（仅限未超期设备 · 共 {signals.length} 项）
              </div>
              <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
                {signals.map((sig) => {
                  const isActive = sig.id === activeSignal.id;
                  return (
                    <button
                      key={sig.id}
                      type="button"
                      onClick={() => setSelectedId(sig.id)}
                      className={`px-3 py-1.5 rounded-[8px] text-[11.5px] font-medium whitespace-nowrap shrink-0 border transition-colors cursor-pointer ${
                        isActive
                          ? 'bg-[#0071E3] text-white border-[#0071E3]'
                          : 'bg-[#F5F5F7] text-[#3A3A3C] border-[#E5E5EA] hover:bg-[#EBEBF0]'
                      }`}
                    >
                      {sig.department} · {sig.equipmentName} ({sig.confidencePct}%)
                      {sig.alreadyReportedId ? ' · 已建档' : ''}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Device Telemetry Summary Strip */}
          <div className="rounded-[12px] bg-[#F5F5F7]/85 border border-[#E5E5EA] px-4 py-3 flex flex-wrap items-center justify-between gap-3">
            <div className="space-y-0.5 min-w-0">
              <div className="text-[13px] font-semibold text-[#1D1D1F]">
                {activeSignal.equipmentName}
                <span className="text-[#6E6E73] font-normal ml-2 font-mono text-[12px]">
                  {activeSignal.equipmentModel}
                </span>
              </div>
              <div className="text-[11.5px] text-[#6E6E73] flex flex-wrap items-center gap-x-2 gap-y-0.5">
                <span>{activeSignal.department}</span>
                <span aria-hidden="true">·</span>
                <span className="font-mono tabular-nums">
                  {activeSignal.deviceRiskClass}类管理
                </span>
                <span aria-hidden="true">·</span>
                <span className="font-mono tabular-nums">
                  资产号 {activeSignal.equipmentAssetNo || '未编'}
                </span>
                <span aria-hidden="true">·</span>
                <span className="text-[#0071E3] font-semibold font-mono tabular-nums">
                  AI 置信度 {activeSignal.confidencePct}%
                </span>
              </div>
            </div>

            <button
              type="button"
              onClick={() => void handleRunGeminiDraft()}
              disabled={isAiDrafting}
              className="px-3.5 py-2 rounded-[9px] bg-[#1D1D1F] hover:bg-[#3A3A3C] disabled:opacity-60 text-white text-[12px] font-medium flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
            >
              {isAiDrafting ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Sparkles className="w-3.5 h-3.5 text-[#38BDF8]" />
              )}
              <span>{isAiDrafting ? 'AI 智能拟稿中...' : 'AI 深度生成合规初稿'}</span>
            </button>
          </div>

          {aiError && (
            <div className="rounded-[10px] bg-[#FFFBEB] border border-[#FDE68A] px-3.5 py-2 text-[12px] text-[#B45309]">
              {aiError}
            </div>
          )}

          {aiModelLabel && !aiError && (
            <div className="rounded-[10px] bg-[#F0F7FF] border border-[#CFE3FF] px-3.5 py-2 text-[12px] text-[#0071E3] flex items-center justify-between">
              <span>已完成医疗器械不良事件 AI 结构化拟稿，请复核后一键写入直报中心。</span>
              <span className="font-mono text-[11px] text-[#6E6E73]">{aiModelLabel}</span>
            </div>
          )}

          {createdRecord && (
            <div className="rounded-[10px] bg-[#F0FDF4] border border-[#BBF7D0] px-4 py-3 text-[12.5px] text-[#15803D] flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 shrink-0" />
                <span>
                  已成功生成并写入「医疗器械不良事件直报中心」，直报编号：
                  <strong className="font-mono ml-1">{createdRecord.id}</strong>
                </span>
              </div>
              <span className="text-[11.5px] font-mono tabular-nums text-[#15803D]">
                法定截止 {createdRecord.statutoryDeadline.slice(0, 10)}
              </span>
            </div>
          )}

          {/* Structured Editable Statutory MDR Form */}
          <div className="grid grid-cols-12 gap-3.5">
            <div className="col-span-12">
              <label className="block text-[11.5px] font-semibold text-[#515154] mb-1">
                不良事件规范标题
              </label>
              <input
                type="text"
                value={draft.title}
                onChange={(e) => setDraft({ ...draft, title: e.target.value })}
                className="w-full rounded-[9px] border border-[#D2D2D7] bg-white px-3 py-2 text-[13px] text-[#1D1D1F] focus:outline-none focus:border-[#0071E3]"
              />
            </div>

            <div className="col-span-7">
              <label className="block text-[11.5px] font-semibold text-[#515154] mb-1">
                严重程度与法定直报时限
              </label>
              <select
                value={draft.severity}
                onChange={(e) =>
                  setDraft({ ...draft, severity: e.target.value as AdverseEventSeverity })
                }
                className="w-full rounded-[9px] border border-[#D2D2D7] bg-white px-3 py-2 text-[13px] text-[#1D1D1F] focus:outline-none focus:border-[#0071E3]"
              >
                {SEVERITY_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label} — {opt.deadlineHint}
                  </option>
                ))}
              </select>
            </div>

            <div className="col-span-5">
              <label className="block text-[11.5px] font-semibold text-[#515154] mb-1">
                五项准则因果初评
              </label>
              <select
                value={draft.causalityConclusion}
                onChange={(e) =>
                  setDraft({
                    ...draft,
                    causalityConclusion: e.target.value as CausalityConclusion,
                  })
                }
                className="w-full rounded-[9px] border border-[#D2D2D7] bg-white px-3 py-2 text-[13px] text-[#1D1D1F] focus:outline-none focus:border-[#0071E3]"
              >
                {CAUSALITY_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="col-span-12">
              <label className="block text-[11.5px] font-semibold text-[#515154] mb-1">
                临床潜在伤害 / 险失情景表述
              </label>
              <textarea
                rows={2}
                value={draft.harmDescription}
                onChange={(e) => setDraft({ ...draft, harmDescription: e.target.value })}
                className="w-full rounded-[9px] border border-[#D2D2D7] bg-white px-3 py-2 text-[12.5px] text-[#1D1D1F] leading-relaxed focus:outline-none focus:border-[#0071E3]"
              />
            </div>

            <div className="col-span-6">
              <label className="block text-[11.5px] font-semibold text-[#515154] mb-1">
                器械故障现象
              </label>
              <textarea
                rows={2}
                value={draft.faultPhenomenon}
                onChange={(e) => setDraft({ ...draft, faultPhenomenon: e.target.value })}
                className="w-full rounded-[9px] border border-[#D2D2D7] bg-white px-3 py-2 text-[12.5px] text-[#1D1D1F] leading-relaxed focus:outline-none focus:border-[#0071E3]"
              />
            </div>

            <div className="col-span-6">
              <label className="block text-[11.5px] font-semibold text-[#515154] mb-1">
                现场隔离与应急处置
              </label>
              <textarea
                rows={2}
                value={draft.immediateAction}
                onChange={(e) => setDraft({ ...draft, immediateAction: e.target.value })}
                className="w-full rounded-[9px] border border-[#D2D2D7] bg-white px-3 py-2 text-[12.5px] text-[#1D1D1F] leading-relaxed focus:outline-none focus:border-[#0071E3]"
              />
            </div>

            <div className="col-span-12 pt-1 border-t border-[#F2F2F7]">
              <label className="block text-[11.5px] font-semibold text-[#515154] mb-1">
                拟建纠偏与预防措施（CAPA）
              </label>
              <input
                type="text"
                value={draft.capaTitle}
                onChange={(e) => setDraft({ ...draft, capaTitle: e.target.value })}
                className="w-full rounded-[9px] border border-[#D2D2D7] bg-white px-3 py-2 text-[12.5px] text-[#1D1D1F] focus:outline-none focus:border-[#0071E3]"
              />
            </div>
          </div>
        </div>

        {/* Apple Sheet Footer */}
        <div className="px-6 py-3.5 bg-[#F9F9FB] border-t border-[#E5E5EA] flex items-center justify-between gap-3 shrink-0">
          <div className="text-[11.5px] text-[#6E6E73]">
            触发特征：{activeSignal.triggerSignals.join(' · ')}
          </div>
          <div className="flex items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-[9px] border border-[#D2D2D7] bg-white hover:bg-[#F5F5F7] text-[12.5px] font-medium text-[#1D1D1F] cursor-pointer"
            >
              {createdRecord ? '完成关闭' : '取消'}
            </button>
            {!createdRecord && (
              <button
                type="button"
                onClick={() => void handleConfirmGenerate()}
                disabled={isSubmitting || !draft.title.trim()}
                className="px-4 py-2 rounded-[9px] bg-[#0071E3] hover:bg-[#0077ED] disabled:opacity-60 text-white text-[12.5px] font-medium flex items-center gap-1.5 cursor-pointer"
              >
                {isSubmitting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                <span>确认生成并写入直报中心</span>
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};

export default AiMdrGeneratorModal;
