import React, { useMemo, useState } from 'react';
import {
  Search,
  Sparkles,
  Wrench,
  Eye,
  PlusCircle,
  CheckCircle2,
  AlertCircle,
  ScanLine,
  Building2,
  Layers,
  Clock,
  Camera,
  RotateCcw,
  X
} from 'lucide-react';
import type { DepartmentMaster, MedicalEquipment } from '../../types';
import {
  VISUAL_ANGLE_LABELS,
  type VisualActivityLogEntry,
  type VisualLibraryOverviewItem,
  type VisualPhotoAngle,
  type VisualSearchCandidate,
  type VisualSearchResponse
} from '../../types/visualRecognitionTypes';
import {
  VisualPhotoCaptureZone,
  type CapturedPhotoItem
} from './VisualPhotoCaptureZone';
import { parseApiJsonResponse } from '../../utils/safeApiJson';

interface VisualSearchPanelProps {
  equipmentList: MedicalEquipment[];
  departments: DepartmentMaster[];
  defaultDepartment?: string;
  libraryOverview?: VisualLibraryOverviewItem[];
  recentLogs?: VisualActivityLogEntry[];
  onInspectEquipment?: (equipment: MedicalEquipment) => void;
  onReportRepair?: (equipment: MedicalEquipment) => void;
  onManageEquipmentLibrary?: (equipmentId: string) => void;
  onLibraryChanged?: () => void;
  compact?: boolean;
}

const CONFIDENCE_META: Record<'high' | 'medium' | 'possible', { label: string; cls: string }> = {
  high: {
    label: '高度匹配',
    cls: 'text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-900'
  },
  medium: {
    label: '较可能匹配',
    cls: 'text-amber-800 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/40 border-amber-200 dark:border-amber-900'
  },
  possible: {
    label: '疑似候选',
    cls: 'text-[var(--app-text-secondary)] bg-[var(--app-surface-subtle)] border-[var(--app-border)]'
  }
};

const SCOPE_QUICK_CUES = [
  { label: '绿环 0°', text: '绿色色环 0°直视光学视管', dot: 'bg-emerald-500' },
  { label: '红环 12°', text: '红色色环 12°光学视管', dot: 'bg-rose-500' },
  { label: '蓝环 30°', text: '蓝色色环 30°斜视光学视管', dot: 'bg-blue-500' },
  { label: '黄环 45°', text: '黄色色环 45°光学视管', dot: 'bg-amber-400' },
  { label: '橙环 70°', text: '橙色色环 70°光学视管', dot: 'bg-orange-500' },
  { label: '无铭牌小器械', text: '无序列号小型手术/内镜器械', dot: 'bg-slate-400' }
];

export const VisualSearchPanel: React.FC<VisualSearchPanelProps> = ({
  equipmentList,
  departments,
  defaultDepartment = '',
  libraryOverview = [],
  recentLogs = [],
  onInspectEquipment,
  onReportRepair,
  onManageEquipmentLibrary,
  onLibraryChanged,
  compact = false
}) => {
  const [photos, setPhotos] = useState<CapturedPhotoItem[]>([]);
  const [department, setDepartment] = useState(defaultDepartment);
  const [categoryKeyword, setCategoryKeyword] = useState('');
  const [extraHint, setExtraHint] = useState('');
  const [quickFilterText, setQuickFilterText] = useState('');

  const [searching, setSearching] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<VisualSearchResponse | null>(null);

  const [savingRefForId, setSavingRefForId] = useState<string | null>(null);
  const [savedRefIds, setSavedRefIds] = useState<Record<string, boolean>>({});
  const [appendAngleById, setAppendAngleById] = useState<Record<string, VisualPhotoAngle>>({});
  const [actionNotice, setActionNotice] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [lightboxUrl, setLightboxUrl] = useState<string | null>(null);

  const deptOptions = useMemo(() => {
    const set = new Set<string>();
    departments.forEach(d => d.name && set.add(d.name));
    equipmentList.forEach(e => e.department && set.add(e.department));
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'zh-CN'));
  }, [departments, equipmentList]);

  const categoryOptions = useMemo(() => {
    const set = new Set<string>();
    equipmentList.forEach(e => e.category && set.add(e.category));
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'zh-CN'));
  }, [equipmentList]);

  const eqMap = useMemo(() => {
    const map = new Map<string, MedicalEquipment>();
    equipmentList.forEach(e => map.set(e.id, e));
    return map;
  }, [equipmentList]);

  const libraryMap = useMemo(() => {
    const map = new Map<string, VisualLibraryOverviewItem>();
    libraryOverview.forEach(item => map.set(item.equipmentId, item));
    return map;
  }, [libraryOverview]);

  // Scoped optical scopes & small instruments quick reference directory (fills right pane with real actionable hospital data before search)
  const quickReferenceDevices = useMemo(() => {
    const kw = quickFilterText.trim().toLowerCase();
    return equipmentList
      .filter(eq => {
        if (eq.status === '停用/报废') return false;
        if (department && eq.department !== department) return false;
        if (categoryKeyword && !(eq.category || '').includes(categoryKeyword)) return false;
        if (kw) {
          const lib = libraryMap.get(eq.id);
          const hay = `${eq.name} ${eq.model || ''} ${eq.sn || ''} ${eq.department || ''} ${lib?.profile?.colorRing || ''} ${lib?.profile?.scopeAngle || ''}`.toLowerCase();
          if (!hay.includes(kw)) return false;
        }
        return true;
      })
      .sort((a, b) => {
        const libA = libraryMap.get(a.id);
        const libB = libraryMap.get(b.id);
        const refDiff = (libB?.referenceCount || 0) - (libA?.referenceCount || 0);
        if (refDiff !== 0) return refDiff;
        const smallA = /视管|内镜|内窥镜|关节镜|腹腔镜|宫腔镜|镜头|探头|电刀|器械|手柄/.test(a.name) ? 1 : 0;
        const smallB = /视管|内镜|内窥镜|关节镜|腹腔镜|宫腔镜|镜头|探头|电刀|器械|手柄/.test(b.name) ? 1 : 0;
        if (smallB !== smallA) return smallB - smallA;
        return a.name.localeCompare(b.name, 'zh-CN');
      })
      .slice(0, 18);
  }, [equipmentList, department, categoryKeyword, quickFilterText, libraryMap]);

  const scopedCount = useMemo(() => {
    return equipmentList.filter(eq => {
      if (eq.status === '停用/报废') return false;
      if (department && eq.department !== department) return false;
      if (categoryKeyword && !(eq.category || '').includes(categoryKeyword)) return false;
      return true;
    }).length;
  }, [equipmentList, department, categoryKeyword]);

  const handleToggleCue = (cueText: string) => {
    setExtraHint(prev => {
      if (prev.includes(cueText)) {
        return prev.replace(cueText, '').replace(/[，,\s]+/g, ' ').trim();
      }
      return prev.trim() ? `${prev.trim()}，${cueText}` : cueText;
    });
  };

  const handleRunSearch = async () => {
    if (photos.length === 0) {
      setError('请先拍摄或选择一张待识别器械的照片');
      return;
    }
    setSearching(true);
    setError(null);
    setActionNotice(null);
    try {
      const res = await fetch('/api/visual-recognition/search', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          imageDataUrl: photos[0].dataUrl,
          department: department || undefined,
          category: categoryKeyword || undefined,
          extraHint: extraHint.trim() || undefined
        })
      });
      const json = await parseApiJsonResponse(res, '以图识物检索失败');
      if (!res.ok || !json.success) {
        throw new Error(json.error || '以图识物检索失败');
      }
      setResult(json.data as VisualSearchResponse);
      setSavedRefIds({});
      onLibraryChanged?.();
    } catch (err: any) {
      setError(err?.message || '视觉检索服务暂时不可用，请稍后重试');
    } finally {
      setSearching(false);
    }
  };

  const handleAppendAsReference = async (candidate: VisualSearchCandidate) => {
    if (!photos[0]?.dataUrl) return;
    const angle = appendAngleById[candidate.equipmentId] || 'exterior';
    setSavingRefForId(candidate.equipmentId);
    setActionNotice(null);
    try {
      const res = await fetch(
        `/api/visual-recognition/equipment/${encodeURIComponent(candidate.equipmentId)}/references`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            photos: [
              {
                angle,
                imageDataUrl: photos[0].dataUrl,
                caption: '以图识物现场核对后补充归档'
              }
            ],
            autoAnalyze: true
          })
        }
      );
      const json = await parseApiJsonResponse(res, '补充参考图失败');
      if (!res.ok || !json.success) {
        throw new Error(json.error || '补充参考图失败');
      }
      setSavedRefIds(prev => ({ ...prev, [candidate.equipmentId]: true }));
      onLibraryChanged?.();
      setActionNotice({
        type: 'success',
        text: `已将现场照补充为【${candidate.name}】的「${VISUAL_ANGLE_LABELS[angle]}」参考图，后续识别将更精准。`
      });
    } catch (err: any) {
      setActionNotice({ type: 'error', text: err?.message || '补充参考图失败' });
    } finally {
      setSavingRefForId(null);
    }
  };

  return (
    <div className={`grid grid-cols-1 ${compact ? 'lg:grid-cols-12' : 'xl:grid-cols-12'} gap-3 items-start`}>
      {/* Left Column: Capture & Optical Scope Quick Cues */}
      <div className={`${compact ? 'lg:col-span-5' : 'xl:col-span-5'} rounded-xl border border-[var(--app-border)] bg-[var(--app-surface)] p-3.5 space-y-3`}>
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 min-w-0">
            <ScanLine className="w-4 h-4 text-[var(--app-accent)] shrink-0" />
            <h3 className="text-xs font-semibold text-[var(--app-text)] truncate">
              以图识物 · 光学视管与小器械比对检索
            </h3>
          </div>
          {(photos.length > 0 || result) && (
            <button
              type="button"
              onClick={() => {
                setPhotos([]);
                setResult(null);
                setError(null);
                setActionNotice(null);
              }}
              className="text-[11px] text-[var(--app-text-muted)] hover:text-[var(--app-text)] inline-flex items-center gap-1 cursor-pointer shrink-0"
            >
              <RotateCcw className="w-3 h-3" />
              <span>重置</span>
            </button>
          )}
        </div>

        <VisualPhotoCaptureZone
          photos={photos}
          onChange={(next) => {
            setPhotos(next);
            setError(null);
          }}
          maxPhotos={1}
          compact={true}
          title="拍摄或上传待识别器械照片"
          subtitle="建议露出光学视管色环/角度标识、探头接口或机身轮廓"
          disabled={searching}
        />

        {/* Scope Filters */}
        <div className="grid grid-cols-2 gap-2">
          <div>
            <label className="text-[11px] font-medium text-[var(--app-text-secondary)] flex items-center gap-1 mb-1">
              <Building2 className="w-3 h-3 text-[var(--app-text-muted)]" />
              <span>限定科室</span>
            </label>
            <select
              value={department}
              onChange={(e) => setDepartment(e.target.value)}
              disabled={searching}
              className="w-full px-2 py-1.5 rounded-lg border border-[var(--app-border)] bg-[var(--app-surface-subtle)] text-[var(--app-text)] text-xs"
            >
              <option value="">全院在用 ({equipmentList.filter(e => e.status !== '停用/报废').length})</option>
              {deptOptions.map(d => (
                <option key={d} value={d}>{d}</option>
              ))}
            </select>
          </div>
          <div>
            <label className="text-[11px] font-medium text-[var(--app-text-secondary)] flex items-center gap-1 mb-1">
              <Layers className="w-3 h-3 text-[var(--app-text-muted)]" />
              <span>限定器械分类</span>
            </label>
            <select
              value={categoryKeyword}
              onChange={(e) => setCategoryKeyword(e.target.value)}
              disabled={searching}
              className="w-full px-2 py-1.5 rounded-lg border border-[var(--app-border)] bg-[var(--app-surface-subtle)] text-[var(--app-text)] text-xs"
            >
              <option value="">全部分类</option>
              {categoryOptions.map(c => (
                <option key={c} value={c}>{c}</option>
              ))}
            </select>
          </div>
        </div>

        {/* Optical Scope Standard Color-Ring Quick Cues */}
        <div className="space-y-1.5">
          <div className="flex items-center justify-between text-[11px]">
            <span className="font-medium text-[var(--app-text-secondary)]">光学视管色环 / 现场快捷线索点选</span>
            <span className="font-mono tabular-nums text-[var(--app-text-muted)]">检索池 {scopedCount} 台</span>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {SCOPE_QUICK_CUES.map(cue => {
              const active = extraHint.includes(cue.text);
              return (
                <button
                  key={cue.label}
                  type="button"
                  disabled={searching}
                  onClick={() => handleToggleCue(cue.text)}
                  className={`px-2 py-1 rounded-md border text-[11px] inline-flex items-center gap-1.5 transition cursor-pointer ${
                    active
                      ? 'border-[var(--app-accent-border)] bg-[var(--app-accent-soft)] text-[var(--app-accent)] font-medium'
                      : 'border-[var(--app-border)] bg-[var(--app-surface-subtle)] hover:bg-[var(--app-surface-hover)] text-[var(--app-text-secondary)]'
                  }`}
                >
                  <span className={`w-2 h-2 rounded-full shrink-0 ${cue.dot}`} />
                  <span>{cue.label}</span>
                </button>
              );
            })}
          </div>
          <input
            type="text"
            value={extraHint}
            onChange={(e) => setExtraHint(e.target.value)}
            disabled={searching}
            placeholder="可补充位置、管径或特征（如：手术室3号间、Ø4mm、Karl Storz）"
            className="w-full px-2.5 py-1.5 rounded-lg border border-[var(--app-border)] bg-[var(--app-surface-subtle)] text-[var(--app-text)] text-xs placeholder:text-[var(--app-text-muted)]"
          />
        </div>

        {error && (
          <div className="p-2.5 rounded-lg border border-rose-200 dark:border-rose-900/60 bg-rose-50 dark:bg-rose-950/30 text-rose-700 dark:text-rose-300 text-xs flex items-start gap-2">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{error}</span>
          </div>
        )}

        <button
          type="button"
          disabled={searching || photos.length === 0}
          onClick={() => void handleRunSearch()}
          className="w-full py-2 px-4 rounded-xl bg-[var(--app-accent-solid)] hover:bg-[var(--app-accent-hover)] disabled:opacity-50 text-white text-xs font-semibold transition flex items-center justify-center gap-2 cursor-pointer"
        >
          {searching ? (
            <>
              <Sparkles className="w-3.5 h-3.5 animate-spin" />
              <span>正在提取视觉指纹并比对多角度图库...</span>
            </>
          ) : (
            <>
              <Search className="w-3.5 h-3.5" />
              <span>开始 AI 以图识物检索</span>
            </>
          )}
        </button>
      </div>

      {/* Right Column: Live Results OR Actionable Reference Directory + Recent Activity */}
      <div className={`${compact ? 'lg:col-span-7' : 'xl:col-span-7'} space-y-3`}>
        {actionNotice && (
          <div
            className={`px-3 py-2 rounded-xl border text-xs flex items-center gap-2 ${
              actionNotice.type === 'success'
                ? 'border-emerald-200 dark:border-emerald-900/60 bg-emerald-50 dark:bg-emerald-950/30 text-emerald-700 dark:text-emerald-300'
                : 'border-rose-200 dark:border-rose-900/60 bg-rose-50 dark:bg-rose-950/30 text-rose-700 dark:text-rose-300'
            }`}
          >
            {actionNotice.type === 'success' ? (
              <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
            ) : (
              <AlertCircle className="w-3.5 h-3.5 shrink-0" />
            )}
            <span>{actionNotice.text}</span>
          </div>
        )}

        {searching ? (
          <div className="rounded-xl border border-[var(--app-border)] bg-[var(--app-surface)] p-6 text-center space-y-2.5">
            <div className="w-9 h-9 rounded-xl bg-[var(--app-accent-soft)] border border-[var(--app-accent-border)] text-[var(--app-accent)] mx-auto flex items-center justify-center">
              <Sparkles className="w-4 h-4 animate-pulse" />
            </div>
            <div className="text-xs font-semibold text-[var(--app-text)]">
              两阶段多模态视觉比对执行中
            </div>
            <p className="text-[11px] text-[var(--app-text-muted)] max-w-md mx-auto">
              阶段一：提取色环、角度标识、轮廓与丝印指纹 → 阶段二：调取候选设备多角度参考图进行并排相似度精排...
            </p>
          </div>
        ) : !result ? (
          /* Dense, Useful Right Workbench Before Search (Zero Dead Whitespace!) */
          <div className="space-y-3">
            {/* Scoped Quick-Reference Small Instruments & Visual-Ready Pool */}
            <div className="rounded-xl border border-[var(--app-border)] bg-[var(--app-surface)] overflow-hidden">
              <div className="px-3.5 py-2.5 border-b border-[var(--app-border)] bg-[var(--app-surface-subtle)] flex items-center justify-between gap-2 flex-wrap">
                <div className="text-xs font-semibold text-[var(--app-text)] flex items-center gap-1.5">
                  <Camera className="w-3.5 h-3.5 text-[var(--app-accent)]" />
                  <span>当前检索池 · 高频视管与已建视觉档案速查</span>
                  <span className="text-[11px] font-mono tabular-nums text-[var(--app-text-muted)] font-normal">
                    ({scopedCount} 台)
                  </span>
                </div>
                <input
                  type="text"
                  value={quickFilterText}
                  onChange={e => setQuickFilterText(e.target.value)}
                  placeholder="快速过滤名称/型号/色环..."
                  className="px-2.5 py-1 rounded-lg border border-[var(--app-border)] bg-[var(--app-surface)] text-[11px] text-[var(--app-text)] w-44"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 divide-y sm:divide-y-0 sm:gap-px bg-[var(--app-border)] max-h-[340px] overflow-y-auto">
                {quickReferenceDevices.map(eq => {
                  const lib = libraryMap.get(eq.id);
                  const thumb = lib?.primaryImageUrl || (eq.imageUrl && eq.imageUrl.startsWith('data:image/') ? eq.imageUrl : undefined);
                  return (
                    <div
                      key={eq.id}
                      className="p-2.5 bg-[var(--app-surface)] hover:bg-[var(--app-surface-subtle)] transition flex items-center gap-2.5"
                    >
                      <div className="w-11 h-11 rounded-lg border border-[var(--app-border)] bg-[var(--app-surface-subtle)] shrink-0 overflow-hidden flex items-center justify-center">
                        {thumb ? (
                          <img
                            src={thumb}
                            alt={eq.name}
                            className="w-full h-full object-contain cursor-pointer"
                            onClick={() => setLightboxUrl(thumb)}
                          />
                        ) : (
                          <Camera className="w-3.5 h-3.5 text-[var(--app-text-muted)] opacity-45" />
                        )}
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between gap-1.5">
                          <span className="text-xs font-semibold text-[var(--app-text)] truncate" title={eq.name}>
                            {eq.name}
                          </span>
                          <span className="text-[10px] font-mono tabular-nums text-[var(--app-accent)] shrink-0">
                            {lib?.referenceCount || 0}图
                          </span>
                        </div>
                        <div className="text-[10px] text-[var(--app-text-muted)] truncate font-mono">
                          {eq.department} · {eq.model || '—'}
                        </div>
                        <div className="flex items-center justify-between gap-1 mt-1">
                          <div className="flex items-center gap-1 truncate">
                            {lib?.profile?.colorRing && (
                              <span className="px-1 py-0.2 rounded border border-[var(--app-border)] bg-[var(--app-surface-subtle)] text-[10px] text-[var(--app-text-secondary)]">
                                {lib.profile.colorRing}
                              </span>
                            )}
                            {lib?.profile?.scopeAngle && (
                              <span className="px-1 py-0.2 rounded border border-[var(--app-border)] bg-[var(--app-surface-subtle)] text-[10px] font-mono text-[var(--app-text-secondary)]">
                                {lib.profile.scopeAngle}
                              </span>
                            )}
                          </div>
                          <div className="flex items-center gap-1 shrink-0">
                            {onManageEquipmentLibrary && (
                              <button
                                type="button"
                                onClick={() => onManageEquipmentLibrary(eq.id)}
                                className="px-1.5 py-0.5 rounded border border-[var(--app-border)] bg-[var(--app-surface)] hover:border-[var(--app-accent)] text-[10px] text-[var(--app-text-secondary)] cursor-pointer"
                              >
                                补图
                              </button>
                            )}
                            {onInspectEquipment && (
                              <button
                                type="button"
                                onClick={() => onInspectEquipment(eq)}
                                className="px-1.5 py-0.5 rounded border border-[var(--app-border)] bg-[var(--app-surface)] hover:border-[var(--app-accent)] text-[10px] text-[var(--app-text-secondary)] cursor-pointer"
                              >
                                档案
                              </button>
                            )}
                          </div>
                        </div>
                      </div>
                    </div>
                  );
                })}
                {quickReferenceDevices.length === 0 && (
                  <div className="col-span-2 p-5 text-center text-xs text-[var(--app-text-muted)] bg-[var(--app-surface)]">
                    当前筛选范围内暂无匹配设备
                  </div>
                )}
              </div>
            </div>

            {/* Recent Visual Recognition Activity Log */}
            <div className="rounded-xl border border-[var(--app-border)] bg-[var(--app-surface)] overflow-hidden">
              <div className="px-3.5 py-2 border-b border-[var(--app-border)] bg-[var(--app-surface-subtle)] flex items-center justify-between text-xs">
                <span className="font-semibold text-[var(--app-text)] flex items-center gap-1.5">
                  <Clock className="w-3.5 h-3.5 text-[var(--app-text-muted)]" />
                  <span>近期视觉识物与盘点履历</span>
                </span>
                <span className="text-[11px] font-mono tabular-nums text-[var(--app-text-muted)]">
                  最近 {Math.min(recentLogs.length, 6)} 条
                </span>
              </div>
              {recentLogs.length === 0 ? (
                <div className="px-3.5 py-3 text-[11px] text-[var(--app-text-muted)] flex items-center justify-between gap-2">
                  <span>尚无视觉识别记录。在左侧拍照或选图即可开始光学视管检索、全景清点或铭牌解析。</span>
                </div>
              ) : (
                <div className="divide-y divide-[var(--app-border)]">
                  {recentLogs.slice(0, 6).map(log => {
                    const matchedEq = log.matchedEquipmentId ? eqMap.get(log.matchedEquipmentId) : undefined;
                    return (
                      <div key={log.id} className="px-3.5 py-2 flex items-center justify-between gap-2 text-xs">
                        <div className="min-w-0 flex-1">
                          <div className="text-[11px] text-[var(--app-text)] truncate">{log.summary}</div>
                          <div className="text-[10px] text-[var(--app-text-muted)] font-mono tabular-nums">
                            {log.createdAt} · {log.operatorName}{log.department ? ` · ${log.department}` : ''}
                          </div>
                        </div>
                        {matchedEq && onInspectEquipment && (
                          <button
                            type="button"
                            onClick={() => onInspectEquipment(matchedEq)}
                            className="px-2 py-0.5 rounded border border-[var(--app-border)] bg-[var(--app-surface-subtle)] hover:bg-[var(--app-surface-hover)] text-[10px] text-[var(--app-text-secondary)] shrink-0 cursor-pointer"
                          >
                            查看档案
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        ) : (
          <>
            {/* Extracted Visual Fingerprint Summary */}
            <div className="rounded-xl border border-[var(--app-border)] bg-[var(--app-surface)] p-3.5 space-y-2">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <div className="text-xs font-semibold text-[var(--app-text)] flex items-center gap-1.5">
                  <Sparkles className="w-3.5 h-3.5 text-[var(--app-accent)]" />
                  <span>AI 视觉特征提取结果</span>
                </div>
                <span className="text-[11px] font-mono tabular-nums text-[var(--app-text-muted)]">
                  扫描 {result.scannedPoolCount} 台 · 图库视觉比对 {result.comparedReferenceCount} 张
                </span>
              </div>
              <p className="text-xs text-[var(--app-text-secondary)] leading-snug">
                {result.queryFingerprint.summary}
              </p>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5 text-xs">
                <div className="px-2 py-1.5 rounded-lg bg-[var(--app-surface-subtle)] border border-[var(--app-border)]">
                  <span className="text-[10px] text-[var(--app-text-muted)] block">识别品类</span>
                  <span className="font-medium text-[var(--app-text)] truncate block">
                    {result.queryFingerprint.suspectedName || result.queryFingerprint.instrumentCategory || '—'}
                  </span>
                </div>
                <div className="px-2 py-1.5 rounded-lg bg-[var(--app-surface-subtle)] border border-[var(--app-border)]">
                  <span className="text-[10px] text-[var(--app-text-muted)] block">色环 / 视向角</span>
                  <span className="font-mono font-medium text-[var(--app-text)] truncate block">
                    {[result.queryFingerprint.colorRing, result.queryFingerprint.scopeAngle].filter(Boolean).join(' · ') || '—'}
                  </span>
                </div>
                <div className="px-2 py-1.5 rounded-lg bg-[var(--app-surface-subtle)] border border-[var(--app-border)]">
                  <span className="text-[10px] text-[var(--app-text-muted)] block">品牌 / 型号线索</span>
                  <span className="font-medium text-[var(--app-text)] truncate block">
                    {[result.queryFingerprint.suspectedBrand, result.queryFingerprint.suspectedModel].filter(Boolean).join(' ') || '—'}
                  </span>
                </div>
                <div className="px-2 py-1.5 rounded-lg bg-[var(--app-surface-subtle)] border border-[var(--app-border)]">
                  <span className="text-[10px] text-[var(--app-text-muted)] block">可见文字/编号</span>
                  <span className="font-mono font-medium text-[var(--app-text)] truncate block" title={result.queryFingerprint.readableText || ''}>
                    {result.queryFingerprint.readableText || '无清晰可见文字'}
                  </span>
                </div>
              </div>
            </div>

            {/* Ranked Candidates */}
            <div className="space-y-2.5">
              <div className="flex items-center justify-between">
                <h4 className="text-xs font-semibold text-[var(--app-text)]">
                  台账视觉匹配候选排序（共 {result.candidates.length} 项，点击照片可放大核对）
                </h4>
              </div>

              {result.candidates.length === 0 ? (
                <div className="rounded-xl border border-[var(--app-border)] bg-[var(--app-surface)] p-5 text-center space-y-1">
                  <p className="text-xs font-medium text-[var(--app-text)]">
                    当前筛选范围内未匹配到高度相似的台账设备
                  </p>
                  <p className="text-[11px] text-[var(--app-text-muted)]">
                    建议将科室切换为「全院在用」重新比对，或在「视觉参考图库」中为常用视管补充参考照。
                  </p>
                </div>
              ) : (
                result.candidates.map((cand, index) => {
                  const meta = CONFIDENCE_META[cand.confidenceLevel];
                  const eq = eqMap.get(cand.equipmentId);
                  const isSaved = Boolean(savedRefIds[cand.equipmentId]);
                  const selectedAngle = appendAngleById[cand.equipmentId] || 'exterior';

                  return (
                    <div
                      key={cand.equipmentId}
                      className="rounded-xl border border-[var(--app-border)] bg-[var(--app-surface)] p-3 space-y-2.5"
                    >
                      <div className="flex items-start justify-between gap-2 flex-wrap">
                        <div className="min-w-0">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="text-xs font-mono font-bold text-[var(--app-text-muted)] tabular-nums">
                              #{index + 1}
                            </span>
                            <span className="text-xs font-semibold text-[var(--app-text)]">
                              {cand.name}
                            </span>
                            <span className={`px-1.5 py-0.5 rounded border text-[10px] font-medium ${meta.cls}`}>
                              {meta.label} · <span className="font-mono tabular-nums">{cand.score}%</span>
                            </span>
                          </div>
                          <div className="text-[11px] text-[var(--app-text-muted)] mt-0.5 flex flex-wrap items-center gap-x-2.5 gap-y-0.5 font-mono">
                            <span>{cand.department || '—'}</span>
                            <span>型号:{cand.model || '—'}</span>
                            <span>SN:{cand.sn || '无'}</span>
                            <span>资产号:{cand.assetNo}</span>
                          </div>
                        </div>

                        <div className="flex items-center gap-1.5 shrink-0">
                          {eq && onInspectEquipment && (
                            <button
                              type="button"
                              onClick={() => onInspectEquipment(eq)}
                              className="px-2 py-1 rounded-lg border border-[var(--app-border)] bg-[var(--app-surface-subtle)] hover:bg-[var(--app-surface-hover)] text-[var(--app-text)] text-[11px] font-medium flex items-center gap-1 cursor-pointer whitespace-nowrap"
                            >
                              <Eye className="w-3 h-3" />
                              <span>查看档案</span>
                            </button>
                          )}
                          {eq && onReportRepair && (
                            <button
                              type="button"
                              onClick={() => onReportRepair(eq)}
                              className="px-2 py-1 rounded-lg bg-[var(--app-accent-solid)] hover:bg-[var(--app-accent-hover)] text-white text-[11px] font-medium flex items-center gap-1 cursor-pointer whitespace-nowrap"
                            >
                              <Wrench className="w-3 h-3" />
                              <span>发起报修</span>
                            </button>
                          )}
                        </div>
                      </div>

                      <div className="grid grid-cols-1 md:grid-cols-12 gap-2.5 items-start pt-2 border-t border-[var(--app-border)]">
                        <div className="md:col-span-5 grid grid-cols-2 gap-1.5">
                          <div className="rounded-lg border border-[var(--app-border)] bg-[var(--app-surface-subtle)] overflow-hidden">
                            <div className="h-20 bg-black/5 flex items-center justify-center">
                              {photos[0]?.dataUrl && (
                                <img
                                  src={photos[0].dataUrl}
                                  alt="现场拍图"
                                  onClick={() => setLightboxUrl(photos[0].dataUrl)}
                                  className="w-full h-full object-contain cursor-pointer"
                                />
                              )}
                            </div>
                            <div className="px-1.5 py-0.5 text-[10px] text-center text-[var(--app-text-muted)] border-t border-[var(--app-border)]">
                              现场拍图
                            </div>
                          </div>
                          <div className="rounded-lg border border-[var(--app-border)] bg-[var(--app-surface-subtle)] overflow-hidden">
                            <div className="h-20 bg-black/5 flex items-center justify-center">
                              {cand.referenceImageUrl ? (
                                <img
                                  src={cand.referenceImageUrl}
                                  alt="图库参考图"
                                  onClick={() => setLightboxUrl(cand.referenceImageUrl!)}
                                  className="w-full h-full object-contain cursor-pointer"
                                />
                              ) : (
                                <span className="text-[10px] text-[var(--app-text-muted)] px-1.5 text-center">
                                  暂无参考图
                                </span>
                              )}
                            </div>
                            <div className="px-1.5 py-0.5 text-[10px] text-center text-[var(--app-text-muted)] border-t border-[var(--app-border)] truncate">
                              {cand.referenceAngle
                                ? VISUAL_ANGLE_LABELS[cand.referenceAngle]
                                : `图库 (${cand.referenceCount}张)`}
                            </div>
                          </div>
                        </div>

                        <div className="md:col-span-7 space-y-1.5 text-xs">
                          <ul className="space-y-0.5 text-[11px] text-[var(--app-text-muted)] list-disc list-inside">
                            {cand.matchReasons.map((r, ri) => (
                              <li key={ri}>{r}</li>
                            ))}
                          </ul>

                          <div className="pt-1 flex flex-wrap items-center gap-1.5">
                            <select
                              value={selectedAngle}
                              onChange={(e) =>
                                setAppendAngleById(prev => ({
                                  ...prev,
                                  [cand.equipmentId]: e.target.value as VisualPhotoAngle
                                }))
                              }
                              disabled={isSaved || savingRefForId === cand.equipmentId}
                              className="px-2 py-0.5 rounded-md border border-[var(--app-border)] bg-[var(--app-surface-subtle)] text-[11px] text-[var(--app-text)]"
                            >
                              {(Object.keys(VISUAL_ANGLE_LABELS) as VisualPhotoAngle[]).map(k => (
                                <option key={k} value={k}>
                                  {VISUAL_ANGLE_LABELS[k]}
                                </option>
                              ))}
                            </select>
                            <button
                              type="button"
                              disabled={isSaved || savingRefForId === cand.equipmentId}
                              onClick={() => void handleAppendAsReference(cand)}
                              className="px-2 py-0.5 rounded-md border border-[var(--app-accent-border)] bg-[var(--app-accent-soft)] text-[var(--app-accent)] text-[11px] font-medium hover:opacity-90 disabled:opacity-60 flex items-center gap-1 cursor-pointer whitespace-nowrap"
                            >
                              {isSaved ? (
                                <>
                                  <CheckCircle2 className="w-3 h-3" />
                                  <span>已补充至图库</span>
                                </>
                              ) : (
                                <>
                                  <PlusCircle className="w-3 h-3" />
                                  <span>
                                    {savingRefForId === cand.equipmentId ? '入库中...' : '确认是此设备并补充参考图'}
                                  </span>
                                </>
                              )}
                            </button>
                          </div>
                        </div>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </>
        )}
      </div>

      {/* Photo Lightbox */}
      {lightboxUrl && (
        <div
          className="fixed inset-0 z-[130] bg-black/80 flex items-center justify-center p-4"
          onClick={() => setLightboxUrl(null)}
        >
          <div className="relative max-w-4xl max-h-[85vh]" onClick={e => e.stopPropagation()}>
            <img src={lightboxUrl} alt="放大预览" className="max-w-full max-h-[85vh] rounded-xl object-contain" />
            <button
              type="button"
              onClick={() => setLightboxUrl(null)}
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
