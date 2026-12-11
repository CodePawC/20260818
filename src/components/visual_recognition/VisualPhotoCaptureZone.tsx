import React, { useEffect, useRef, useState } from 'react';
import { Camera, Upload, Trash2, X, CheckCircle2, AlertCircle, Image as ImageIcon, Plus } from 'lucide-react';
import {
  VISUAL_ANGLE_LABELS,
  type VisualPhotoAngle
} from '../../types/visualRecognitionTypes';
import {
  captureVideoFrameToDataUrl,
  compressImageFileToDataUrl
} from '../../utils/imageCompression';

export interface CapturedPhotoItem {
  id: string;
  dataUrl: string;
  sizeKb?: number;
  angle: VisualPhotoAngle;
  caption?: string;
}

interface VisualPhotoCaptureZoneProps {
  photos: CapturedPhotoItem[];
  onChange: (next: CapturedPhotoItem[]) => void;
  maxPhotos?: number;
  defaultAngle?: VisualPhotoAngle;
  showAngleSelector?: boolean;
  title?: string;
  subtitle?: string;
  compact?: boolean;
  layout?: 'row' | 'stacked' | 'compact_slot';
  hideControlsWhenFilled?: boolean;
  disabled?: boolean;
}

export const VisualPhotoCaptureZone: React.FC<VisualPhotoCaptureZoneProps> = ({
  photos,
  onChange,
  maxPhotos = 1,
  defaultAngle = 'exterior',
  showAngleSelector = false,
  title = '设备照片',
  subtitle = '',
  compact = false,
  layout = 'row',
  hideControlsWhenFilled = false,
  disabled = false
}) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const cameraInputRef = useRef<HTMLInputElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);

  const [compressing, setCompressing] = useState(false);
  const [captureError, setCaptureError] = useState<string | null>(null);
  const [isDragOver, setIsDragOver] = useState(false);
  const [liveCameraOpen, setLiveCameraOpen] = useState(false);
  const [cameraStarting, setCameraStarting] = useState(false);

  const stopCameraStream = () => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach(t => t.stop());
      streamRef.current = null;
    }
    setLiveCameraOpen(false);
    setCameraStarting(false);
  };

  useEffect(() => {
    return () => {
      if (streamRef.current) {
        streamRef.current.getTracks().forEach(t => t.stop());
      }
    };
  }, []);

  const appendFiles = async (files: FileList | File[]) => {
    if (disabled) return;
    const arr = Array.from(files);
    if (arr.length === 0) return;

    const remaining = maxPhotos === 1 ? 1 : Math.max(0, maxPhotos - photos.length);
    if (remaining <= 0) {
      setCaptureError(`最多仅可保留 ${maxPhotos} 张照片，请先移除已有照片后再添加`);
      return;
    }

    setCaptureError(null);
    setCompressing(true);
    try {
      const targetFiles = arr.slice(0, remaining);
      const newlyAdded: CapturedPhotoItem[] = [];
      for (const file of targetFiles) {
        const res = await compressImageFileToDataUrl(file, { maxEdge: 1280, quality: 0.84 });
        newlyAdded.push({
          id: `CAP-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
          dataUrl: res.dataUrl,
          sizeKb: res.sizeKb,
          angle: defaultAngle as VisualPhotoAngle
        });
      }
      if (maxPhotos === 1) {
        onChange(newlyAdded.slice(0, 1));
      } else {
        onChange([...photos, ...newlyAdded].slice(0, maxPhotos));
      }
    } catch (err: any) {
      setCaptureError(err?.message || '图片处理失败，请重试');
    } finally {
      setCompressing(false);
    }
  };

  const openLiveCamera = async () => {
    if (disabled) return;
    setCaptureError(null);

    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      cameraInputRef.current?.click();
      return;
    }

    setCameraStarting(true);
    setLiveCameraOpen(true);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: { ideal: 'environment' },
          width: { ideal: 1280 },
          height: { ideal: 720 }
        },
        audio: false
      });
      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play();
      }
    } catch {
      stopCameraStream();
      cameraInputRef.current?.click();
    } finally {
      setCameraStarting(false);
    }
  };

  const handleTakeSnapshot = () => {
    if (!videoRef.current) return;
    try {
      const snap = captureVideoFrameToDataUrl(videoRef.current, { maxEdge: 1280, quality: 0.86 });
      const item: CapturedPhotoItem = {
        id: `SNAP-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
        dataUrl: snap.dataUrl,
        sizeKb: snap.sizeKb,
        angle: defaultAngle as VisualPhotoAngle
      };
      if (maxPhotos === 1) {
        onChange([item]);
        stopCameraStream();
      } else {
        const next = [...photos, item].slice(0, maxPhotos);
        onChange(next);
        if (next.length >= maxPhotos) {
          stopCameraStream();
        }
      }
    } catch (err: any) {
      setCaptureError(err?.message || '拍照截取失败');
    }
  };

  const handleRemove = (id: string) => {
    onChange(photos.filter(p => p.id !== id));
  };

  const handleAngleChange = (id: string, angle: VisualPhotoAngle) => {
    onChange(photos.map(p => (p.id === id ? { ...p, angle } : p)));
  };

  const canAddMore = maxPhotos === 1 || photos.length < maxPhotos;
  const isCompactSlot = layout === 'compact_slot';
  const shouldHideDropzone = (isCompactSlot || hideControlsWhenFilled) && photos.length > 0;

  return (
    <div className={isCompactSlot ? 'space-y-1.5' : 'space-y-2.5'}>
      {/* Always keep native file inputs mounted even when visual buttons are hidden */}
      <input
        ref={fileInputRef}
        type="file"
        accept="image/jpeg,image/png,image/webp,image/*"
        multiple={maxPhotos > 1}
        className="hidden"
        onChange={(e) => {
          if (e.target.files?.length) {
            void appendFiles(e.target.files);
          }
          e.target.value = '';
        }}
      />
      <input
        ref={cameraInputRef}
        type="file"
        accept="image/*"
        capture="environment"
        className="hidden"
        onChange={(e) => {
          if (e.target.files?.length) {
            void appendFiles(e.target.files);
          }
          e.target.value = '';
        }}
      />

      {isCompactSlot ? (
        <div
          onDragOver={(e) => {
            e.preventDefault();
            if (!disabled) setIsDragOver(true);
          }}
          onDragLeave={() => setIsDragOver(false)}
          onDrop={(e) => {
            e.preventDefault();
            setIsDragOver(false);
            if (!disabled && e.dataTransfer.files?.length) {
              void appendFiles(e.dataTransfer.files);
            }
          }}
          className={`rounded-lg border transition-colors ${
            isDragOver
              ? 'border-[var(--app-accent)] bg-[var(--app-accent-soft)]'
              : photos.length > 0
              ? 'border-[var(--app-border)] bg-[var(--app-surface)]'
              : 'border-dashed border-slate-300/90 dark:border-slate-700 bg-[var(--app-surface-subtle)]/70'
          } p-2.5 space-y-2`}
        >
          {/* Compact 1-line header */}
          <div className="flex items-center justify-between gap-2 min-h-[18px]">
            <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400 truncate">
              {title}
            </span>
            <div className="flex items-center gap-1.5 shrink-0">
              {photos.length > 0 && canAddMore && !disabled && (
                <>
                  <button
                    type="button"
                    disabled={compressing}
                    onClick={openLiveCamera}
                    title="继续拍照"
                    className="w-5 h-5 rounded hover:bg-[var(--app-surface-subtle)] text-slate-400 hover:text-[var(--app-accent)] flex items-center justify-center transition-colors cursor-pointer"
                  >
                    <Camera className="w-3 h-3" />
                  </button>
                  <button
                    type="button"
                    disabled={compressing}
                    onClick={() => fileInputRef.current?.click()}
                    title="继续上传"
                    className="w-5 h-5 rounded hover:bg-[var(--app-surface-subtle)] text-slate-400 hover:text-[var(--app-accent)] flex items-center justify-center transition-colors cursor-pointer"
                  >
                    <Plus className="w-3 h-3" />
                  </button>
                </>
              )}
              <span className="text-[10px] font-mono tabular-nums text-slate-400">
                {photos.length}/{maxPhotos}
              </span>
            </div>
          </div>

          {/* Empty state: crisp dual compact triggers (hidden immediately once uploaded) */}
          {!shouldHideDropzone ? (
            <div className="grid grid-cols-2 gap-1.5">
              <button
                type="button"
                disabled={disabled || compressing || !canAddMore}
                onClick={openLiveCamera}
                className="h-8 px-2 rounded-md text-[11px] font-medium bg-[var(--app-surface)] hover:border-[var(--app-accent)] hover:text-[var(--app-accent)] disabled:opacity-50 text-slate-700 dark:text-slate-200 border border-[var(--app-border)] transition-colors flex items-center justify-center gap-1 cursor-pointer whitespace-nowrap"
              >
                <Camera className="w-3.5 h-3.5 shrink-0" />
                <span>拍照</span>
              </button>
              <button
                type="button"
                disabled={disabled || compressing || !canAddMore}
                onClick={() => fileInputRef.current?.click()}
                className="h-8 px-2 rounded-md text-[11px] font-medium bg-[var(--app-surface)] hover:border-[var(--app-accent)] hover:text-[var(--app-accent)] disabled:opacity-50 text-slate-700 dark:text-slate-200 border border-[var(--app-border)] transition-colors flex items-center justify-center gap-1 cursor-pointer whitespace-nowrap"
              >
                <Upload className="w-3.5 h-3.5 shrink-0" />
                <span>{compressing ? '处理中' : '上传'}</span>
              </button>
            </div>
          ) : (
            /* Filled state: clean compact thumbnails only, zero bulky upload buttons */
            <div
              className={`grid gap-1.5 ${
                photos.length === 1
                  ? 'grid-cols-1'
                  : photos.length === 2
                  ? 'grid-cols-2'
                  : 'grid-cols-3'
              }`}
            >
              {photos.map((photo, idx) => (
                <div
                  key={photo.id}
                  className="group rounded-md border border-[var(--app-border)] bg-[var(--app-surface-subtle)] overflow-hidden flex flex-col"
                >
                  <div className={`relative bg-slate-100/80 dark:bg-slate-900/60 ${photos.length === 1 ? 'h-24' : 'h-20'}`}>
                    <img
                      src={photo.dataUrl}
                      alt={`采集照片 ${idx + 1}`}
                      className="w-full h-full object-contain"
                    />
                    <button
                      type="button"
                      disabled={disabled}
                      onClick={() => handleRemove(photo.id)}
                      className="absolute top-1 right-1 w-5 h-5 rounded bg-slate-900/65 hover:bg-rose-600 text-white flex items-center justify-center transition-colors cursor-pointer"
                      title="移除照片"
                    >
                      <X className="w-3 h-3" />
                    </button>
                    {photo.sizeKb && (
                      <span className="absolute bottom-1 left-1 px-1 py-0.5 rounded bg-black/55 text-white text-[9px] font-mono tabular-nums leading-none">
                        {photo.sizeKb}KB
                      </span>
                    )}
                  </div>
                  {showAngleSelector && (
                    <div className="px-1 py-1 border-t border-[var(--app-border)] bg-[var(--app-surface)]">
                      <select
                        value={photo.angle}
                        disabled={disabled}
                        onChange={(e) => handleAngleChange(photo.id, e.target.value as VisualPhotoAngle)}
                        className="w-full px-1 py-0.5 rounded border border-transparent hover:border-[var(--app-border)] bg-transparent text-[var(--app-text-secondary)] text-[10px] focus:outline-none"
                      >
                        {(Object.keys(VISUAL_ANGLE_LABELS) as VisualPhotoAngle[]).map(k => (
                          <option key={k} value={k}>
                            {VISUAL_ANGLE_LABELS[k]}
                          </option>
                        ))}
                      </select>
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      ) : (
        <>
          {/* Standard Dropzone & Controls (hidden if hideControlsWhenFilled && photos.length > 0) */}
          {!shouldHideDropzone && (
            <div
              onDragOver={(e) => {
                e.preventDefault();
                if (!disabled) setIsDragOver(true);
              }}
              onDragLeave={() => setIsDragOver(false)}
              onDrop={(e) => {
                e.preventDefault();
                setIsDragOver(false);
                if (!disabled && e.dataTransfer.files?.length) {
                  void appendFiles(e.dataTransfer.files);
                }
              }}
              className={`rounded-xl border transition ${
                isDragOver
                  ? 'border-[var(--app-accent)] bg-[var(--app-accent-soft)]'
                  : 'border-dashed border-[var(--app-border-strong)] bg-[var(--app-surface-subtle)]'
              } ${compact ? 'p-2.5' : 'p-3.5'}`}
            >
              <div
                className={
                  layout === 'stacked'
                    ? 'space-y-2.5'
                    : 'flex flex-col sm:flex-row sm:items-center justify-between gap-2.5'
                }
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="w-7 h-7 rounded-lg bg-[var(--app-surface)] border border-[var(--app-border)] flex items-center justify-center shrink-0 text-[var(--app-accent)]">
                    <ImageIcon className="w-3.5 h-3.5" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="text-xs font-semibold text-[var(--app-text)] flex items-center justify-between gap-2">
                      <span className="truncate">{title}</span>
                      <span className="text-[11px] font-mono tabular-nums text-[var(--app-text-muted)] font-normal shrink-0">
                        {photos.length}/{maxPhotos}
                      </span>
                    </div>
                    {subtitle?.trim() && (
                      <p className="text-[11px] text-[var(--app-text-muted)] mt-0.5 leading-relaxed">
                        {subtitle}
                      </p>
                    )}
                  </div>
                </div>

                <div
                  className={
                    layout === 'stacked'
                      ? 'grid grid-cols-2 gap-2'
                      : 'flex items-center gap-1.5 shrink-0'
                  }
                >
                  <button
                    type="button"
                    disabled={disabled || compressing || !canAddMore}
                    onClick={openLiveCamera}
                    className="h-8 px-2.5 rounded-lg text-xs font-medium bg-[var(--app-accent-solid)] hover:bg-[var(--app-accent-hover)] disabled:opacity-50 text-white transition flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap"
                  >
                    <Camera className="w-3.5 h-3.5" />
                    <span>{maxPhotos === 1 && photos.length > 0 ? '重拍' : '拍照'}</span>
                  </button>
                  <button
                    type="button"
                    disabled={disabled || compressing || !canAddMore}
                    onClick={() => fileInputRef.current?.click()}
                    className="h-8 px-2.5 rounded-lg text-xs font-medium bg-[var(--app-surface)] hover:bg-[var(--app-surface-hover)] disabled:opacity-50 text-[var(--app-text)] border border-[var(--app-border)] transition flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap"
                  >
                    <Upload className="w-3.5 h-3.5" />
                    <span>{compressing ? '压缩中...' : '上传'}</span>
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* Photo Previews */}
          {photos.length > 0 && (
            <div
              className={`grid gap-2 ${
                maxPhotos === 1 ? 'grid-cols-1' : 'grid-cols-2 sm:grid-cols-3'
              }`}
            >
              {photos.map((photo, idx) => (
                <div
                  key={photo.id}
                  className="rounded-xl border border-[var(--app-border)] bg-[var(--app-surface)] overflow-hidden flex flex-col"
                >
                  <div className={`relative bg-[var(--app-surface-subtle)] ${maxPhotos === 1 ? 'h-44' : 'h-28'}`}>
                    <img
                      src={photo.dataUrl}
                      alt={`采集照片 ${idx + 1}`}
                      className="w-full h-full object-contain"
                    />
                    <button
                      type="button"
                      disabled={disabled}
                      onClick={() => handleRemove(photo.id)}
                      className="absolute top-1.5 right-1.5 w-6 h-6 rounded-md bg-black/65 hover:bg-black/85 text-white flex items-center justify-center transition cursor-pointer"
                      title="移除照片"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                    {photo.sizeKb && (
                      <span className="absolute bottom-1.5 left-1.5 px-1.5 py-0.5 rounded bg-black/60 text-white text-[10px] font-mono tabular-nums">
                        {photo.sizeKb} KB
                      </span>
                    )}
                  </div>
                  {showAngleSelector && (
                    <div className="p-1.5 border-t border-[var(--app-border)] bg-[var(--app-surface)]">
                      <select
                        value={photo.angle}
                        disabled={disabled}
                        onChange={(e) => handleAngleChange(photo.id, e.target.value as VisualPhotoAngle)}
                        className="w-full px-2 py-1 rounded-md border border-[var(--app-border)] bg-[var(--app-surface-subtle)] text-[var(--app-text)] text-xs"
                      >
                        {(Object.keys(VISUAL_ANGLE_LABELS) as VisualPhotoAngle[]).map(k => (
                          <option key={k} value={k}>
                            {VISUAL_ANGLE_LABELS[k]}
                          </option>
                        ))}
                      </select>
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </>
      )}

      {captureError && (
        <div className="px-2.5 py-1.5 rounded-lg border border-rose-200 dark:border-rose-900/60 bg-rose-50 dark:bg-rose-950/30 text-rose-700 dark:text-rose-300 text-[11px] flex items-center gap-1.5">
          <AlertCircle className="w-3.5 h-3.5 shrink-0" />
          <span>{captureError}</span>
        </div>
      )}

      {/* Live Camera Modal */}
      {liveCameraOpen && (
        <div className="fixed inset-0 z-[120] bg-black/75 flex items-center justify-center p-4">
          <div className="w-full max-w-2xl rounded-2xl bg-[var(--app-surface)] border border-[var(--app-border)] overflow-hidden shadow-2xl">
            <div className="px-4 py-3 border-b border-[var(--app-border)] flex items-center justify-between">
              <div className="flex items-center gap-2 text-sm font-semibold text-[var(--app-text)]">
                <Camera className="w-4 h-4 text-[var(--app-accent)]" />
                <span>实时摄像头取景（已拍摄 {photos.length}/{maxPhotos} 张）</span>
              </div>
              <button
                type="button"
                onClick={stopCameraStream}
                className="p-1 rounded-lg hover:bg-[var(--app-surface-subtle)] text-[var(--app-text-muted)] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="relative bg-black aspect-video flex items-center justify-center">
              <video
                ref={videoRef}
                playsInline
                muted
                autoPlay
                className="w-full h-full object-contain"
              />
              {cameraStarting && (
                <div className="absolute inset-0 flex items-center justify-center text-white text-xs bg-black/50">
                  正在开启摄像头...
                </div>
              )}
            </div>
            <div className="px-4 py-3 border-t border-[var(--app-border)] flex items-center justify-between gap-3">
              <span className="text-xs text-[var(--app-text-muted)]">
                拍摄光学视管时建议将色环与角度标识置于画面中央；拍摄铭牌时保持文字清晰无强烈反光。
              </span>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={stopCameraStream}
                  className="px-3 py-1.5 rounded-lg border border-[var(--app-border)] text-xs font-medium text-[var(--app-text-secondary)] hover:bg-[var(--app-surface-subtle)] cursor-pointer"
                >
                  完成关闭
                </button>
                <button
                  type="button"
                  disabled={cameraStarting || !canAddMore}
                  onClick={handleTakeSnapshot}
                  className="px-4 py-1.5 rounded-lg bg-[var(--app-accent-solid)] hover:bg-[var(--app-accent-hover)] disabled:opacity-50 text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
                >
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  <span>拍照截取</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
