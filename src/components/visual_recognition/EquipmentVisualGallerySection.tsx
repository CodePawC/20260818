import React, { useCallback, useEffect, useState } from 'react';
import {
  Camera,
  Sparkles,
  Trash2,
  RefreshCw,
  CheckCircle2,
  AlertCircle,
  Plus,
  Eye,
  X,
  Pencil,
  Save
} from 'lucide-react';
import {
  VISUAL_ANGLE_HINTS,
  VISUAL_ANGLE_LABELS,
  type EquipmentVisualRecord,
  type VisualPhotoAngle
} from '../../types/visualRecognitionTypes';
import {
  VisualPhotoCaptureZone,
  type CapturedPhotoItem
} from './VisualPhotoCaptureZone';
import { parseApiJsonResponse } from '../../utils/safeApiJson';

interface EquipmentVisualGallerySectionProps {
  equipmentId: string;
  equipmentName: string;
  canEdit?: boolean;
  onMainPhotoSynced?: (newImageUrl: string) => void;
  onLibraryChanged?: () => void;
}

const STANDARD_ANGLE_SLOTS: Array<{ key: VisualPhotoAngle; short: string }> = [
  { key: 'exterior', short: '整机外观' },
  { key: 'color_ring', short: '色环/角度' },
  { key: 'tip_interface', short: '前端/接口' },
  { key: 'nameplate', short: '铭牌特写' },
  { key: 'kit_case', short: '收纳/成套' }
];

const OPTICAL_RING_PRESETS = [
  { label: '绿环 0°', colorRing: '绿色色环', scopeAngle: '0°', dot: 'bg-emerald-500' },
  { label: '红环 12°', colorRing: '红色色环', scopeAngle: '12°', dot: 'bg-rose-500' },
  { label: '蓝环 30°', colorRing: '蓝色色环', scopeAngle: '30°', dot: 'bg-blue-500' },
  { label: '黄环 45°', colorRing: '黄色色环', scopeAngle: '45°', dot: 'bg-amber-400' },
  { label: '橙环 70°', colorRing: '橙色色环', scopeAngle: '70°', dot: 'bg-orange-500' }
];

export const EquipmentVisualGallerySection: React.FC<EquipmentVisualGallerySectionProps> = ({
  equipmentId,
  equipmentName,
  canEdit = true,
  onMainPhotoSynced,
  onLibraryChanged
}) => {
  const [record, setRecord] = useState<EquipmentVisualRecord | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ type: 'success' | 'warning' | 'error'; text: string } | null>(null);

  const [showUploadBox, setShowUploadBox] = useState(false);
  const [pendingPhotos, setPendingPhotos] = useState<CapturedPhotoItem[]>([]);
  const [selectedAngle, setSelectedAngle] = useState<VisualPhotoAngle>('exterior');
  const [caption, setCaption] = useState('');
  const [syncToMainPhoto, setSyncToMainPhoto] = useState(true);
  const [autoAnalyze, setAutoAnalyze] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [analyzing, setAnalyzing] = useState(false);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);

  // Manual visual fingerprint editing state
  const [editingProfile, setEditingProfile] = useState(false);
  const [savingProfile, setSavingProfile] = useState(false);
  const [pfInstrumentType, setPfInstrumentType] = useState('');
  const [pfColorRing, setPfColorRing] = useState('');
  const [pfScopeAngle, setPfScopeAngle] = useState('');
  const [pfShaftSpecs, setPfShaftSpecs] = useState('');
  const [pfBodyColors, setPfBodyColors] = useState('');
  const [pfFeatures, setPfFeatures] = useState('');

  const syncProfileForm = useCallback((rec: EquipmentVisualRecord | null) => {
    const p = rec?.profile;
    setPfInstrumentType(p?.instrumentType || equipmentName);
    setPfColorRing(p?.colorRing || '');
    setPfScopeAngle(p?.scopeAngle || '');
    setPfShaftSpecs(p?.shaftSpecs || '');
    setPfBodyColors((p?.bodyColors || []).join('、'));
    setPfFeatures((p?.distinctiveFeatures || []).join('，'));
  }, [equipmentName]);

  const fetchRecord = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/visual-recognition/equipment/${encodeURIComponent(equipmentId)}`);
      const json = await parseApiJsonResponse(res, '加载设备视觉参考图库失败');
      if (!res.ok || !json.success) {
        throw new Error(json.error || '加载设备视觉参考图库失败');
      }
      setRecord(json.data);
      syncProfileForm(json.data);
    } catch (err: any) {
      setError(err?.message || '无法加载视觉图库');
    } finally {
      setLoading(false);
    }
  }, [equipmentId, syncProfileForm]);

  useEffect(() => {
    setShowUploadBox(false);
    setEditingProfile(false);
    setPendingPhotos([]);
    setNotice(null);
    void fetchRecord();
  }, [fetchRecord]);

  const handleSaveReferences = async () => {
    if (pendingPhotos.length === 0) return;
    setSubmitting(true);
    setNotice(null);
    try {
      const res = await fetch(`/api/visual-recognition/equipment/${encodeURIComponent(equipmentId)}/references`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          photos: pendingPhotos.map((p, idx) => ({
            angle: p.angle || selectedAngle,
            imageDataUrl: p.dataUrl,
            caption: caption.trim() || undefined,
            isPrimary: syncToMainPhoto && idx === 0
          })),
          syncToMainPhoto,
          autoAnalyze
        })
      });
      const json = await parseApiJsonResponse(res, '上传参考图失败');
      if (!res.ok || !json.success) {
        throw new Error(json.error || '上传参考图失败');
      }
      setRecord(json.data);
      syncProfileForm(json.data);
      if (syncToMainPhoto && pendingPhotos[0]?.dataUrl) {
        onMainPhotoSynced?.(pendingPhotos[0].dataUrl);
      }
      onLibraryChanged?.();
      setPendingPhotos([]);
      setCaption('');
      setShowUploadBox(false);
      if (json.aiWarning) {
        setNotice({
          type: 'warning',
          text: `已保存 ${json.addedCount} 张参考图，但自动视觉指纹提炼暂未完成：${json.aiWarning}`
        });
      } else {
        setNotice({
          type: 'success',
          text: `已保存 ${json.addedCount} 张多角度视觉参考图${autoAnalyze ? '并更新设备视觉指纹' : ''}`
        });
      }
    } catch (err: any) {
      setNotice({ type: 'error', text: err?.message || '保存视觉参考图失败' });
    } finally {
      setSubmitting(false);
    }
  };

  const handleSaveManualProfile = async () => {
    setSavingProfile(true);
    setNotice(null);
    try {
      const res = await fetch(`/api/visual-recognition/equipment/${encodeURIComponent(equipmentId)}/profile`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          instrumentType: pfInstrumentType.trim() || equipmentName,
          colorRing: pfColorRing.trim(),
          scopeAngle: pfScopeAngle.trim(),
          shaftSpecs: pfShaftSpecs.trim(),
          bodyColors: pfBodyColors.split(/[、,，/\s]+/).map(s => s.trim()).filter(Boolean),
          distinctiveFeatures: pfFeatures.split(/[、,，;；\n]+/).map(s => s.trim()).filter(Boolean)
        })
      });
      const json = await parseApiJsonResponse(res, '保存视觉指纹失败');
      if (!res.ok || !json.success) {
        throw new Error(json.error || '保存视觉指纹失败');
      }
      setRecord(json.data);
      syncProfileForm(json.data);
      setEditingProfile(false);
      onLibraryChanged?.();
      setNotice({ type: 'success', text: '已保存人工标注的设备视觉指纹特征，以图识物将立即生效。' });
    } catch (err: any) {
      setNotice({ type: 'error', text: err?.message || '保存视觉指纹失败' });
    } finally {
      setSavingProfile(false);
    }
  };

  const handleAnalyzeProfile = async () => {
    setAnalyzing(true);
    setNotice(null);
    try {
      const res = await fetch(`/api/visual-recognition/equipment/${encodeURIComponent(equipmentId)}/analyze-profile`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' }
      });
      const json = await parseApiJsonResponse(res, '提炼视觉指纹失败');
      if (!res.ok || !json.success) {
        throw new Error(json.error || '提炼视觉指纹失败');
      }
      setRecord(json.data);
      syncProfileForm(json.data);
      onLibraryChanged?.();
      setNotice({ type: 'success', text: '已完成 AI 多角度视觉指纹提炼。' });
    } catch (err: any) {
      setNotice({ type: 'error', text: err?.message || '提炼视觉指纹失败' });
    } finally {
      setAnalyzing(false);
    }
  };

  const handleDeleteRef = async (refId: string) => {
    setNotice(null);
    try {
      const res = await fetch(
        `/api/visual-recognition/equipment/${encodeURIComponent(equipmentId)}/references/${encodeURIComponent(refId)}`,
        { method: 'DELETE' }
      );
      const json = await parseApiJsonResponse(res, '删除参考图失败');
      if (!res.ok || !json.success) {
        throw new Error(json.error || '删除失败');
      }
      setRecord(json.data);
      onLibraryChanged?.();
      setNotice({ type: 'success', text: '已移除该角度参考照片' });
    } catch (err: any) {
      setNotice({ type: 'error', text: err?.message || '删除参考图失败' });
    }
  };

  const refs = record?.references || [];
  const profile = record?.profile || null;
  const coveredAngleSet = new Set(refs.map(r => r.angle));

  return (
    <div className="rounded-xl border border-[var(--app-border)] bg-[var(--app-surface)] overflow-hidden">
      {/* Compact Header */}
      <div className="px-3.5 py-2.5 border-b border-[var(--app-border)] bg-[var(--app-surface-subtle)] flex items-center justify-between gap-2 flex-wrap">
        <div className="flex items-center gap-2 min-w-0">
          <Camera className="w-4 h-4 text-[var(--app-accent)] shrink-0" />
          <h4 className="text-xs font-semibold text-[var(--app-text)] truncate">
            多角度视觉参考图库与指纹
          </h4>
          <span className="text-[11px] font-mono tabular-nums text-[var(--app-text-muted)]">
            {refs.length} 张 · {coveredAngleSet.size}/5 角度
          </span>
        </div>
        <div className="flex items-center gap-1.5">
          {canEdit && (
            <button
              type="button"
              onClick={() => setEditingProfile(prev => !prev)}
              className="px-2 py-1 rounded-lg border border-[var(--app-border)] bg-[var(--app-surface)] hover:bg-[var(--app-surface-hover)] text-[var(--app-text-secondary)] text-[11px] font-medium flex items-center gap-1 cursor-pointer whitespace-nowrap"
            >
              <Pencil className="w-3 h-3" />
              <span>{editingProfile ? '取消编辑' : '标注指纹'}</span>
            </button>
          )}
          {canEdit && refs.length > 0 && (
            <button
              type="button"
              disabled={analyzing}
              onClick={handleAnalyzeProfile}
              className="px-2 py-1 rounded-lg border border-[var(--app-accent-border)] bg-[var(--app-accent-soft)] text-[var(--app-accent)] text-[11px] font-medium hover:opacity-90 disabled:opacity-50 flex items-center gap-1 cursor-pointer whitespace-nowrap"
            >
              <Sparkles className={`w-3 h-3 ${analyzing ? 'animate-spin' : ''}`} />
              <span>{analyzing ? '提炼中...' : 'AI 提炼'}</span>
            </button>
          )}
          {canEdit && (
            <button
              type="button"
              onClick={() => setShowUploadBox(prev => !prev)}
              className="px-2.5 py-1 rounded-lg bg-[var(--app-accent-solid)] hover:bg-[var(--app-accent-hover)] text-white text-[11px] font-medium flex items-center gap-1 cursor-pointer whitespace-nowrap"
            >
              <Plus className="w-3 h-3" />
              <span>{showUploadBox ? '收起' : '补录参考图'}</span>
            </button>
          )}
        </div>
      </div>

      <div className="p-3.5 space-y-3">
        {/* 5-Angle Coverage Strip (click any missing angle to jump directly into upload for that angle) */}
        <div className="grid grid-cols-5 gap-1.5">
          {STANDARD_ANGLE_SLOTS.map(slot => {
            const hasAngle = coveredAngleSet.has(slot.key);
            return (
              <button
                key={slot.key}
                type="button"
                disabled={!canEdit}
                onClick={() => {
                  if (!canEdit) return;
                  setSelectedAngle(slot.key);
                  setShowUploadBox(true);
                }}
                className={`px-2 py-1.5 rounded-lg border text-[11px] font-medium transition flex items-center justify-center gap-1 cursor-pointer ${
                  hasAngle
                    ? 'border-emerald-200 dark:border-emerald-900/70 bg-emerald-50/70 dark:bg-emerald-950/30 text-emerald-700 dark:text-emerald-300'
                    : 'border-dashed border-[var(--app-border)] bg-[var(--app-surface-subtle)] text-[var(--app-text-muted)] hover:border-[var(--app-accent-border)] hover:text-[var(--app-accent)]'
                }`}
                title={hasAngle ? `已录入「${slot.short}」，点击可继续补充` : `尚未录入「${slot.short}」，点击快速补拍`}
              >
                {hasAngle ? <CheckCircle2 className="w-3 h-3 shrink-0" /> : <Plus className="w-3 h-3 shrink-0" />}
                <span className="truncate">{slot.short}</span>
              </button>
            );
          })}
        </div>

        {notice && (
          <div
            className={`px-3 py-2 rounded-lg border text-xs flex items-center justify-between gap-2 ${
              notice.type === 'success'
                ? 'border-emerald-200 dark:border-emerald-900/60 bg-emerald-50 dark:bg-emerald-950/30 text-emerald-700 dark:text-emerald-300'
                : notice.type === 'warning'
                  ? 'border-amber-200 dark:border-amber-900/60 bg-amber-50 dark:bg-amber-950/30 text-amber-800 dark:text-amber-300'
                  : 'border-rose-200 dark:border-rose-900/60 bg-rose-50 dark:bg-rose-950/30 text-rose-700 dark:text-rose-300'
            }`}
          >
            <div className="flex items-center gap-1.5">
              {notice.type === 'success' ? (
                <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
              ) : (
                <AlertCircle className="w-3.5 h-3.5 shrink-0" />
              )}
              <span>{notice.text}</span>
            </div>
            <button type="button" onClick={() => setNotice(null)} className="cursor-pointer opacity-70 hover:opacity-100">
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {error && (
          <div className="px-3 py-2 rounded-lg border border-rose-200 bg-rose-50 text-rose-700 text-xs flex items-center justify-between">
            <span>{error}</span>
            <button type="button" onClick={() => void fetchRecord()} className="underline cursor-pointer">
              重试
            </button>
          </div>
        )}

        {/* Inline Manual Visual Fingerprint Editor */}
        {editingProfile && canEdit && (
          <div className="p-3 rounded-xl border border-[var(--app-accent-border)] bg-[var(--app-surface-subtle)] space-y-2.5 text-xs">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <span className="font-semibold text-[var(--app-text)]">手工标注/微调视觉指纹（光学视管与小器械速标）</span>
              <div className="flex items-center gap-1 flex-wrap">
                {OPTICAL_RING_PRESETS.map(p => (
                  <button
                    key={p.label}
                    type="button"
                    onClick={() => {
                      setPfColorRing(p.colorRing);
                      setPfScopeAngle(p.scopeAngle);
                    }}
                    className="px-1.5 py-0.5 rounded border border-[var(--app-border)] bg-[var(--app-surface)] hover:border-[var(--app-accent)] text-[10px] text-[var(--app-text-secondary)] inline-flex items-center gap-1 cursor-pointer"
                  >
                    <span className={`w-2 h-2 rounded-full ${p.dot}`} />
                    <span>{p.label}</span>
                  </button>
                ))}
              </div>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
              <div>
                <label className="text-[11px] text-[var(--app-text-muted)] block mb-0.5">器械外观类别</label>
                <input
                  type="text"
                  value={pfInstrumentType}
                  onChange={e => setPfInstrumentType(e.target.value)}
                  className="w-full px-2 py-1 rounded-md border border-[var(--app-border)] bg-[var(--app-surface)] text-[var(--app-text)] text-xs"
                />
              </div>
              <div>
                <label className="text-[11px] text-[var(--app-text-muted)] block mb-0.5">色环颜色</label>
                <input
                  type="text"
                  value={pfColorRing}
                  onChange={e => setPfColorRing(e.target.value)}
                  placeholder="如：蓝色色环"
                  className="w-full px-2 py-1 rounded-md border border-[var(--app-border)] bg-[var(--app-surface)] text-[var(--app-text)] text-xs"
                />
              </div>
              <div>
                <label className="text-[11px] text-[var(--app-text-muted)] block mb-0.5">视向角度</label>
                <input
                  type="text"
                  value={pfScopeAngle}
                  onChange={e => setPfScopeAngle(e.target.value)}
                  placeholder="如：0° / 30° / 70°"
                  className="w-full px-2 py-1 rounded-md border border-[var(--app-border)] bg-[var(--app-surface)] text-[var(--app-text)] text-xs font-mono"
                />
              </div>
              <div>
                <label className="text-[11px] text-[var(--app-text-muted)] block mb-0.5">管径 / 尺寸规格</label>
                <input
                  type="text"
                  value={pfShaftSpecs}
                  onChange={e => setPfShaftSpecs(e.target.value)}
                  placeholder="如：Ø4mm × 175mm"
                  className="w-full px-2 py-1 rounded-md border border-[var(--app-border)] bg-[var(--app-surface)] text-[var(--app-text)] text-xs font-mono"
                />
              </div>
              <div>
                <label className="text-[11px] text-[var(--app-text-muted)] block mb-0.5">机身主色（顿号分隔）</label>
                <input
                  type="text"
                  value={pfBodyColors}
                  onChange={e => setPfBodyColors(e.target.value)}
                  placeholder="如：银色、黑色"
                  className="w-full px-2 py-1 rounded-md border border-[var(--app-border)] bg-[var(--app-surface)] text-[var(--app-text)] text-xs"
                />
              </div>
              <div>
                <label className="text-[11px] text-[var(--app-text-muted)] block mb-0.5">关键辨识特征（逗号分隔）</label>
                <input
                  type="text"
                  value={pfFeatures}
                  onChange={e => setPfFeatures(e.target.value)}
                  placeholder="如：Karl Storz目镜座，冷光源侧接口"
                  className="w-full px-2 py-1 rounded-md border border-[var(--app-border)] bg-[var(--app-surface)] text-[var(--app-text)] text-xs"
                />
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setEditingProfile(false)}
                className="px-2.5 py-1 rounded-md border border-[var(--app-border)] bg-[var(--app-surface)] text-[11px] text-[var(--app-text-secondary)] cursor-pointer"
              >
                取消
              </button>
              <button
                type="button"
                disabled={savingProfile}
                onClick={() => void handleSaveManualProfile()}
                className="px-3 py-1 rounded-md bg-[var(--app-accent-solid)] hover:bg-[var(--app-accent-hover)] disabled:opacity-50 text-white text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer"
              >
                <Save className="w-3 h-3" />
                <span>{savingProfile ? '保存中...' : '保存视觉指纹'}</span>
              </button>
            </div>
          </div>
        )}

        {/* Upload Drawer */}
        {showUploadBox && canEdit && (
          <div className="p-3 rounded-xl border border-[var(--app-border)] bg-[var(--app-surface-subtle)] space-y-2.5">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <div>
                <label className="block text-[11px] font-medium text-[var(--app-text-secondary)] mb-1">
                  拍摄角度类型
                </label>
                <select
                  value={selectedAngle}
                  onChange={(e) => setSelectedAngle(e.target.value as VisualPhotoAngle)}
                  className="w-full px-2.5 py-1.5 rounded-lg border border-[var(--app-border)] bg-[var(--app-surface)] text-[var(--app-text)] text-xs"
                >
                  {(Object.keys(VISUAL_ANGLE_LABELS) as VisualPhotoAngle[]).map(k => (
                    <option key={k} value={k}>
                      {VISUAL_ANGLE_LABELS[k]}
                    </option>
                  ))}
                </select>
                <p className="text-[10px] text-[var(--app-text-muted)] mt-0.5">
                  {VISUAL_ANGLE_HINTS[selectedAngle]}
                </p>
              </div>
              <div>
                <label className="block text-[11px] font-medium text-[var(--app-text-secondary)] mb-1">
                  外观备注（可选）
                </label>
                <input
                  type="text"
                  value={caption}
                  onChange={(e) => setCaption(e.target.value)}
                  placeholder="例如：蓝色色环 30° 关节镜视管"
                  className="w-full px-2.5 py-1.5 rounded-lg border border-[var(--app-border)] bg-[var(--app-surface)] text-[var(--app-text)] text-xs"
                />
              </div>
            </div>

            <VisualPhotoCaptureZone
              photos={pendingPhotos}
              onChange={setPendingPhotos}
              maxPhotos={4}
              defaultAngle={selectedAngle}
              showAngleSelector={true}
              compact={true}
              title={`为「${equipmentName}」采集参考照`}
              subtitle="自动压缩上传，建议覆盖整机、色环与铭牌"
            />

            <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
              <div className="flex flex-wrap items-center gap-3 text-[11px] text-[var(--app-text-secondary)]">
                <label className="inline-flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={syncToMainPhoto}
                    onChange={(e) => setSyncToMainPhoto(e.target.checked)}
                    className="rounded border-[var(--app-border)]"
                  />
                  <span>同步首张为设备主外观照</span>
                </label>
                <label className="inline-flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={autoAnalyze}
                    onChange={(e) => setAutoAnalyze(e.target.checked)}
                    className="rounded border-[var(--app-border)]"
                  />
                  <span>保存后自动 AI 提炼指纹</span>
                </label>
              </div>

              <button
                type="button"
                disabled={submitting || pendingPhotos.length === 0}
                onClick={handleSaveReferences}
                className="px-3 py-1.5 rounded-lg bg-[var(--app-accent-solid)] hover:bg-[var(--app-accent-hover)] disabled:opacity-50 text-white text-xs font-semibold cursor-pointer"
              >
                {submitting ? '正在保存...' : `保存 ${pendingPhotos.length} 张参考图`}
              </button>
            </div>
          </div>
        )}

        {/* Structured Visual Profile */}
        {profile && !editingProfile && (
          <div className="p-2.5 rounded-xl border border-[var(--app-border)] bg-[var(--app-surface-subtle)] space-y-2 text-xs">
            <div className="flex items-center justify-between gap-2">
              <span className="font-semibold text-[var(--app-text)]">
                视觉指纹 · {profile.instrumentType}
              </span>
              <span className="text-[10px] font-mono tabular-nums text-[var(--app-text-muted)]">
                {profile.updatedBy ? `${profile.updatedBy} · ` : ''}{profile.updatedAt}
              </span>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
              <div className="px-2 py-1.5 rounded-lg bg-[var(--app-surface)] border border-[var(--app-border)]">
                <span className="text-[10px] text-[var(--app-text-muted)] block">视管色环</span>
                <span className="font-medium text-[var(--app-text)]">{profile.colorRing || '—'}</span>
              </div>
              <div className="px-2 py-1.5 rounded-lg bg-[var(--app-surface)] border border-[var(--app-border)]">
                <span className="text-[10px] text-[var(--app-text-muted)] block">视向角度</span>
                <span className="font-mono font-medium text-[var(--app-text)]">{profile.scopeAngle || '—'}</span>
              </div>
              <div className="px-2 py-1.5 rounded-lg bg-[var(--app-surface)] border border-[var(--app-border)]">
                <span className="text-[10px] text-[var(--app-text-muted)] block">管径 / 尺寸</span>
                <span className="font-medium text-[var(--app-text)]">{profile.shaftSpecs || '—'}</span>
              </div>
              <div className="px-2 py-1.5 rounded-lg bg-[var(--app-surface)] border border-[var(--app-border)]">
                <span className="text-[10px] text-[var(--app-text-muted)] block">机身主色</span>
                <span className="font-medium text-[var(--app-text)]">
                  {profile.bodyColors.length > 0 ? profile.bodyColors.join('、') : '—'}
                </span>
              </div>
            </div>
            {profile.distinctiveFeatures.length > 0 && (
              <div className="flex flex-wrap items-center gap-1">
                {profile.distinctiveFeatures.map((feat, i) => (
                  <span
                    key={i}
                    className="px-1.5 py-0.5 rounded border border-[var(--app-border)] bg-[var(--app-surface)] text-[10px] text-[var(--app-text-secondary)]"
                  >
                    {feat}
                  </span>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Reference Photos Grid */}
        {loading ? (
          <div className="py-5 flex items-center justify-center gap-2 text-xs text-[var(--app-text-muted)]">
            <RefreshCw className="w-3.5 h-3.5 animate-spin" />
            <span>正在加载多角度参考图库...</span>
          </div>
        ) : refs.length === 0 ? (
          <div className="py-4 px-3 rounded-xl border border-dashed border-[var(--app-border)] flex flex-col sm:flex-row items-center justify-between gap-2 text-xs">
            <div className="text-[var(--app-text-muted)]">
              暂无参考图，点击上方任意角度槽位（如「整机外观」「色环/角度」）即可快速补拍入库。
            </div>
            {canEdit && (
              <button
                type="button"
                onClick={() => setShowUploadBox(true)}
                className="px-2.5 py-1 rounded-lg bg-[var(--app-accent-soft)] border border-[var(--app-accent-border)] text-[var(--app-accent)] text-[11px] font-medium shrink-0 cursor-pointer"
              >
                立即补拍首张参考图
              </button>
            )}
          </div>
        ) : (
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
            {refs.map(ref => (
              <div
                key={ref.id}
                className="rounded-xl border border-[var(--app-border)] bg-[var(--app-surface-subtle)] overflow-hidden flex flex-col"
              >
                <div className="relative h-28 bg-black/5 dark:bg-black/30 group">
                  <img
                    src={ref.imageDataUrl}
                    alt={VISUAL_ANGLE_LABELS[ref.angle]}
                    className="w-full h-full object-contain cursor-pointer"
                    onClick={() => setPreviewUrl(ref.imageDataUrl)}
                  />
                  <div className="absolute top-1.5 left-1.5 px-1.5 py-0.5 rounded bg-black/65 text-white text-[10px] font-medium">
                    {VISUAL_ANGLE_LABELS[ref.angle]}
                  </div>
                  <div className="absolute top-1.5 right-1.5 flex items-center gap-1 opacity-90 sm:opacity-0 group-hover:opacity-100 transition">
                    <button
                      type="button"
                      onClick={() => setPreviewUrl(ref.imageDataUrl)}
                      className="w-6 h-6 rounded bg-black/70 text-white flex items-center justify-center cursor-pointer"
                      title="查看大图"
                    >
                      <Eye className="w-3.5 h-3.5" />
                    </button>
                    {canEdit && (
                      <button
                        type="button"
                        onClick={() => void handleDeleteRef(ref.id)}
                        className="w-6 h-6 rounded bg-rose-600/90 text-white flex items-center justify-center cursor-pointer"
                        title="删除参考图"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>
                <div className="px-2 py-1.5 text-[10px] bg-[var(--app-surface)] border-t border-[var(--app-border)] flex items-center justify-between gap-1">
                  <span className="text-[var(--app-text)] font-medium truncate">
                    {ref.caption || ref.uploadedBy}
                  </span>
                  <span className="text-[var(--app-text-muted)] font-mono tabular-nums shrink-0">
                    {ref.uploadedAt.slice(5, 16)}
                  </span>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Lightbox */}
      {previewUrl && (
        <div
          className="fixed inset-0 z-[130] bg-black/80 flex items-center justify-center p-4"
          onClick={() => setPreviewUrl(null)}
        >
          <div className="relative max-w-4xl max-h-[85vh]" onClick={e => e.stopPropagation()}>
            <img
              src={previewUrl}
              alt="参考图放大预览"
              className="max-w-full max-h-[85vh] rounded-xl object-contain"
            />
            <button
              type="button"
              onClick={() => setPreviewUrl(null)}
              className="absolute -top-3 -right-3 w-8 h-8 rounded-full bg-white text-slate-900 shadow-lg flex items-center justify-center cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
