import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  Copy,
  Download,
  ExternalLink,
  Image as ImageIcon,
  Layers,
  LayoutGrid,
  Monitor,
  Palette,
  RotateCcw,
  Save,
  ShieldCheck,
  Trash2,
  Type,
  Upload,
} from 'lucide-react';
import {
  DEFAULT_WALLBOARD_SETTINGS,
  WALLBOARD_ACCENT_SWATCHES,
  WALLBOARD_ANNOUNCEMENT_TEMPLATES,
  WALLBOARD_FONT_PRESETS,
  WALLBOARD_LAYOUT_PRESETS,
  WALLBOARD_PERSPECTIVES,
  WALLBOARD_THEME_PRESETS,
  WallboardCardSurfaceStyle,
  WallboardColumnLayoutId,
  WallboardDepartmentMode,
  WallboardFontPresetId,
  WallboardLogoBgStyle,
  WallboardLogoFit,
  WallboardLogoSize,
  WallboardMetricFontScale,
  WallboardPerspectiveId,
  WallboardSettings,
  WallboardThemePresetId,
  buildWallboardPerspectiveUrl,
  fetchWallboardSettingsFromServer,
  loadWallboardSettings,
  normalizeWallboardSettings,
  saveWallboardSettingsToServer,
} from '../../utils/wallboardSettingsStore';
import { DEFAULT_DEPARTMENTS } from '../../utils/masterData';

interface WallboardConfigViewProps {
  onOpenWallboard?: () => void;
}

const MAX_LOGO_BYTES = 2 * 1024 * 1024; // 2 MB

const DefaultRadarPreviewIcon: React.FC<{ className?: string }> = ({ className = 'w-5 h-5' }) => (
  <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
    <circle cx="12" cy="12" r="9.5" stroke="currentColor" strokeWidth="1.5" strokeOpacity="0.3" />
    <circle cx="12" cy="12" r="5.5" stroke="currentColor" strokeWidth="1.5" strokeOpacity="0.6" />
    <path
      d="M12 2.5V6M12 18V21.5M2.5 12H6M18 12H21.5"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeOpacity="0.45"
    />
    <path d="M12 12L18.2 6.8" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
    <circle cx="12" cy="12" r="2.1" fill="currentColor" />
  </svg>
);

export const WallboardConfigView: React.FC<WallboardConfigViewProps> = ({ onOpenWallboard }) => {
  const [settings, setSettings] = useState<WallboardSettings>(() => loadWallboardSettings());
  const [isSaving, setIsSaving] = useState(false);
  const [statusMessage, setStatusMessage] = useState<{
    type: 'success' | 'error' | 'info';
    text: string;
  } | null>(null);
  const [copiedUrl, setCopiedUrl] = useState(false);
  const [copiedPerspectiveId, setCopiedPerspectiveId] = useState<string | null>(null);
  const [isDraggingLogo, setIsDraggingLogo] = useState(false);

  const clinicalDepartmentOptions = useMemo(() => {
    const names = DEFAULT_DEPARTMENTS.filter(
      (d) => d.category === '临床病区' || d.category === '医技科室' || d.category === '门急诊'
    ).map((d) => d.name);
    return Array.from(new Set(names));
  }, []);

  const logoInputRef = useRef<HTMLInputElement | null>(null);
  const importInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    let active = true;
    fetchWallboardSettingsFromServer().then((remote) => {
      if (active && remote) {
        setSettings(remote);
      }
    });
    return () => {
      active = false;
    };
  }, []);

  const activeTheme = WALLBOARD_THEME_PRESETS[settings.themePreset];
  const activeFont = WALLBOARD_FONT_PRESETS[settings.fontFamily];

  const wallboardUrl = useMemo(() => {
    if (typeof window === 'undefined') return '?mode=wallboard';
    const u = new URL(window.location.href);
    u.search = '?mode=wallboard';
    u.hash = '';
    return u.toString();
  }, []);

  const flashStatus = (type: 'success' | 'error' | 'info', text: string) => {
    setStatusMessage({ type, text });
    window.setTimeout(() => {
      setStatusMessage((prev) => (prev?.text === text ? null : prev));
    }, 3500);
  };

  const updateField = <K extends keyof WallboardSettings>(key: K, value: WallboardSettings[K]) => {
    setSettings((prev) => ({ ...prev, [key]: value }));
  };

  const handleSelectTheme = (presetId: WallboardThemePresetId) => {
    const preset = WALLBOARD_THEME_PRESETS[presetId];
    setSettings((prev) => ({
      ...prev,
      themePreset: presetId,
      accentColor: preset.defaultAccent,
    }));
  };

  const processLogoFile = (file: File) => {
    const allowedTypes = ['image/png', 'image/jpeg', 'image/jpg', 'image/webp', 'image/gif', 'image/svg+xml'];
    if (!allowedTypes.includes(file.type)) {
      flashStatus('error', '仅支持 PNG、JPG、WebP、GIF 或 SVG 格式的院徽/Logo 图片。');
      return;
    }
    if (file.size > MAX_LOGO_BYTES) {
      flashStatus('error', '图片大小不能超过 2MB，请压缩后重新上传。');
      return;
    }

    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      if (!result) {
        flashStatus('error', '读取图片文件失败，请重试。');
        return;
      }

      // If raster image is large (>400KB), gently resize to max 320x320 PNG for crisp TV rendering & fast sync
      if (file.type !== 'image/svg+xml' && file.size > 400 * 1024) {
        const img = new Image();
        img.onload = () => {
          const maxDim = 320;
          const ratio = Math.min(1, maxDim / Math.max(img.width, img.height));
          const canvas = document.createElement('canvas');
          canvas.width = Math.max(1, Math.round(img.width * ratio));
          canvas.height = Math.max(1, Math.round(img.height * ratio));
          const ctx = canvas.getContext('2d');
          if (ctx) {
            ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
            const compressed = canvas.toDataURL('image/png');
            updateField('logoDataUrl', compressed);
            flashStatus('success', '院徽图片已自动高清优化并载入，点击“保存并同步大屏”生效。');
          } else {
            updateField('logoDataUrl', result);
            flashStatus('success', '院徽图片已载入，点击“保存并同步大屏”生效。');
          }
        };
        img.onerror = () => {
          updateField('logoDataUrl', result);
        };
        img.src = result;
      } else {
        updateField('logoDataUrl', result);
        flashStatus('success', '院徽图片已载入，点击“保存并同步大屏”立即同步到所有投屏端。');
      }
    };
    reader.readAsDataURL(file);
  };

  const handleSave = async (openAfter = false) => {
    setIsSaving(true);
    try {
      const { savedRemote, data } = await saveWallboardSettingsToServer(settings);
      setSettings(data);
      flashStatus(
        'success',
        savedRemote
          ? '大屏配置已保存并同步至服务端，所有投屏电视将在下次轮询自动更新。'
          : '大屏配置已保存至本机浏览器并即时生效。'
      );
      if (openAfter && onOpenWallboard) {
        onOpenWallboard();
      }
    } finally {
      setIsSaving(false);
    }
  };

  const handleResetDefaults = () => {
    setSettings({ ...DEFAULT_WALLBOARD_SETTINGS });
    flashStatus('info', '已恢复为系统推荐默认配置，点击“保存并同步大屏”覆盖当前设置。');
  };

  const handleCopyLink = async () => {
    try {
      await navigator.clipboard.writeText(wallboardUrl);
      setCopiedUrl(true);
      window.setTimeout(() => setCopiedUrl(false), 2000);
    } catch {
      const input = document.createElement('input');
      input.value = wallboardUrl;
      document.body.appendChild(input);
      input.select();
      document.execCommand('copy');
      document.body.removeChild(input);
      setCopiedUrl(true);
      window.setTimeout(() => setCopiedUrl(false), 2000);
    }
  };

  const handleCopyPerspectiveLink = async (
    key: string,
    url: string
  ) => {
    try {
      await navigator.clipboard.writeText(url);
    } catch {
      const input = document.createElement('input');
      input.value = url;
      document.body.appendChild(input);
      input.select();
      document.execCommand('copy');
      document.body.removeChild(input);
    }
    setCopiedPerspectiveId(key);
    window.setTimeout(() => {
      setCopiedPerspectiveId((prev) => (prev === key ? null : prev));
    }, 2000);
  };

  const toggleCarouselPerspective = (id: WallboardPerspectiveId) => {
    setSettings((prev) => {
      const exists = prev.carouselPerspectives.includes(id);
      if (exists && prev.carouselPerspectives.length <= 1) return prev;
      const next = exists
        ? prev.carouselPerspectives.filter((item) => item !== id)
        : [...prev.carouselPerspectives, id];
      return { ...prev, carouselPerspectives: next };
    });
  };

  const handleExportJson = () => {
    const blob = new Blob([JSON.stringify(settings, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `wallboard-config-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleImportJson = (file: File) => {
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(String(reader.result || '{}'));
        const normalized = normalizeWallboardSettings(parsed);
        setSettings(normalized);
        flashStatus('success', '已导入配置文件，核对预览效果后点击“保存并同步大屏”。');
      } catch {
        flashStatus('error', '配置文件格式无效，请选择本系统导出的 JSON 文件。');
      }
    };
    reader.readAsText(file);
  };

  const previewLogoBoxPx =
    settings.logoSize === 'sm' ? 'w-8 h-8' : settings.logoSize === 'lg' ? 'w-11 h-11' : 'w-9 h-9';

  const previewMetricFontClass =
    settings.metricFontScale === 'compact'
      ? 'text-[17px]'
      : settings.metricFontScale === 'large'
        ? 'text-[22px]'
        : 'text-[19px]';

  const previewCardShadow =
    settings.cardSurfaceStyle === 'crisp'
      ? 'shadow-none'
      : settings.cardSurfaceStyle === 'elevated'
        ? 'shadow-[0_4px_16px_rgba(15,23,42,0.08)]'
        : 'shadow-[0_2px_10px_rgba(15,23,42,0.035)]';

  return (
    <div className="w-full space-y-5">
      {/* ==================== 顶部操作工具栏 ==================== */}
      <div className="bg-white rounded-xl border border-slate-200 px-5 py-3.5 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <Monitor className="w-4.5 h-4.5 text-[#0071E3]" />
            <h2 className="text-[15px] font-bold text-slate-900">
              实时指挥大屏显示与投屏配置中心
            </h2>
          </div>
          <p className="text-xs text-slate-500 mt-0.5">
            自定义院徽 Logo、大屏名称、主题配色、字体字号、三栏比例及 7×24 小时电视投屏防烧屏策略，保存后自动同步至所有免登录投屏端。
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={handleCopyLink}
            className="px-3 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-medium text-slate-700 inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
          >
            {copiedUrl ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5 text-slate-500" />}
            <span>{copiedUrl ? '已复制投屏链接' : '复制免登录投屏链接'}</span>
          </button>

          <button
            type="button"
            onClick={handleExportJson}
            className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-medium text-slate-600 inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5" />
            <span>导出配置</span>
          </button>

          <button
            type="button"
            onClick={() => importInputRef.current?.click()}
            className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-medium text-slate-600 inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
          >
            <Upload className="w-3.5 h-3.5" />
            <span>导入配置</span>
          </button>
          <input
            ref={importInputRef}
            type="file"
            accept="application/json"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) handleImportJson(f);
              e.target.value = '';
            }}
          />

          <button
            type="button"
            onClick={handleResetDefaults}
            className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-medium text-slate-600 inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>恢复默认</span>
          </button>

          <button
            type="button"
            onClick={() => void handleSave(false)}
            disabled={isSaving}
            className="px-3.5 py-1.5 rounded-lg bg-[#0071E3] hover:bg-[#0077ED] disabled:opacity-50 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
          >
            <Save className="w-3.5 h-3.5" />
            <span>{isSaving ? '正在同步…' : '保存并同步大屏'}</span>
          </button>

          {onOpenWallboard && (
            <button
              type="button"
              onClick={() => void handleSave(true)}
              disabled={isSaving}
              className="px-3.5 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 disabled:opacity-50 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
            >
              <ExternalLink className="w-3.5 h-3.5" />
              <span>保存并打开大屏</span>
            </button>
          )}
        </div>
      </div>

      {statusMessage && (
        <div
          className={`px-4 py-2.5 rounded-xl border text-xs font-medium flex items-center justify-between ${
            statusMessage.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
              : statusMessage.type === 'error'
                ? 'bg-rose-50 border-rose-200 text-rose-800'
                : 'bg-blue-50 border-blue-200 text-blue-800'
          }`}
        >
          <span>{statusMessage.text}</span>
          <button
            type="button"
            onClick={() => setStatusMessage(null)}
            className="text-[11px] opacity-70 hover:opacity-100 cursor-pointer"
          >
            关闭
          </button>
        </div>
      )}

      {/* ==================== 实时所见即所得微缩预览条 ==================== */}
      <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
        <div className="px-4 py-2 border-b border-slate-100 flex items-center justify-between text-xs text-slate-500">
          <span className="font-semibold text-slate-700">
            实时大屏视觉预览（所见即所得）
          </span>
          <span className="font-mono tabular-nums text-[11px]">
            布局 {WALLBOARD_LAYOUT_PRESETS[settings.columnLayout].ratioLabel} ·{' '}
            {settings.autoFitResolution ? '跨分辨率等比锁定(1920×1080)' : '固定像素模式'} ×
            {Math.round(settings.displayScale * 100)}% · 刷新 {settings.refreshIntervalSec}s
          </span>
        </div>

        <div
          className="p-4 transition-colors duration-200"
          style={{
            backgroundColor: activeTheme.canvasBg,
            fontFamily: activeFont.cssFamily,
            color: activeTheme.textPrimary,
          }}
        >
          {/* Preview Header */}
          <div
            className={`rounded-xl px-4 py-2.5 flex items-center justify-between gap-4 border ${previewCardShadow}`}
            style={{
              backgroundColor: activeTheme.headerBg,
              borderColor: activeTheme.headerBorder,
            }}
          >
            <div className="flex items-center gap-3 min-w-0">
              {settings.logoDataUrl ? (
                <div
                  className={`${previewLogoBoxPx} rounded-[10px] flex items-center justify-center overflow-hidden shrink-0 ${
                    settings.logoBgStyle === 'white'
                      ? 'bg-white border border-slate-200 p-1'
                      : settings.logoBgStyle === 'accent'
                        ? 'p-1'
                        : ''
                  }`}
                  style={
                    settings.logoBgStyle === 'accent'
                      ? { backgroundColor: settings.accentColor }
                      : undefined
                  }
                >
                  <img
                    src={settings.logoDataUrl}
                    alt="医院大屏Logo预览"
                    className={`w-full h-full ${
                      settings.logoFit === 'cover' ? 'object-cover' : 'object-contain'
                    }`}
                  />
                </div>
              ) : (
                <div
                  className={`${previewLogoBoxPx} rounded-[10px] text-white flex items-center justify-center shrink-0`}
                  style={{
                    background: `linear-gradient(135deg, ${settings.accentColor} 0%, #0EA5E9 100%)`,
                  }}
                >
                  <DefaultRadarPreviewIcon className="w-5 h-5" />
                </div>
              )}

              <div className="min-w-0">
                <div className="flex items-baseline gap-2.5 min-w-0">
                  <span
                    className="font-semibold tracking-[-0.02em] truncate leading-tight"
                    style={{
                      fontSize: `${settings.titleFontSizePx}px`,
                      color: activeTheme.textPrimary,
                    }}
                  >
                    {settings.hospitalName} · {settings.mainTitle}
                  </span>
                  {settings.showSubtitle && settings.subtitle && (
                    <span
                      className="hidden xl:inline text-[11.5px] truncate"
                      style={{ color: activeTheme.textSecondary }}
                    >
                      {settings.subtitle}
                    </span>
                  )}
                </div>
              </div>
            </div>

            <div className="flex items-center gap-3 shrink-0">
              {settings.showHeaderAlerts && (
                <span className="hidden md:inline text-[11px] font-semibold text-[#DC2626] pr-3 border-r border-[#FECACA]">
                  P1急修 1项 · 重症ICU
                </span>
              )}
              <div className="text-right leading-tight hidden sm:block">
                <div className="text-[11.5px] font-medium" style={{ color: activeTheme.textPrimary }}>
                  2026年11月29日 星期日 ·{' '}
                  <span style={{ color: settings.accentColor }} className="font-semibold">
                    值守正常
                  </span>
                </div>
                <div className="text-[10px] font-mono tabular-nums" style={{ color: activeTheme.textSecondary }}>
                  维修在岗 4 人 · 供气站 24H · {settings.defaultMuted ? '静音监测' : '声光告警就绪'}
                </div>
              </div>
              <div
                className="pl-3 border-l font-semibold font-mono tabular-nums leading-none"
                style={{
                  borderColor: activeTheme.headerBorder,
                  fontSize: `${Math.min(30, settings.clockFontSizePx)}px`,
                  color: activeTheme.textPrimary,
                }}
              >
                {settings.showClockSeconds ? '09:42:18' : '09:42'}
              </div>
            </div>
          </div>

          {/* Optional Announcement Banner Preview */}
          {settings.announcementEnabled && settings.announcementText && (
            <div
              className="mt-2 rounded-lg px-3.5 py-1.5 border text-[11.5px] font-medium flex items-center justify-between gap-3"
              style={{
                backgroundColor: activeTheme.headerBg,
                borderColor: activeTheme.cardBorder,
                color: activeTheme.textPrimary,
              }}
            >
              <div className="flex items-center gap-2 min-w-0">
                <span
                  className="text-[10.5px] font-bold shrink-0"
                  style={{ color: settings.accentColor }}
                >
                  运行公告
                </span>
                <span className="truncate">{settings.announcementText}</span>
              </div>
              <span className="text-[10px] font-mono shrink-0" style={{ color: activeTheme.textSecondary }}>
                置顶播报
              </span>
            </div>
          )}

          {/* Mini 3-Column & 5-KPI Preview */}
          <div className="mt-2.5 grid grid-cols-12 gap-2.5">
            <div
              className={`col-span-3 rounded-xl bg-white border px-3 py-2 flex flex-col justify-between ${previewCardShadow}`}
              style={{ borderColor: activeTheme.cardBorder }}
            >
              <span className="text-[11px] font-semibold">左侧监测与值班区</span>
              <span className="text-[10px] mt-1 font-mono" style={{ color: activeTheme.textSecondary }}>
                宽占比 {WALLBOARD_LAYOUT_PRESETS[settings.columnLayout].ratioLabel.split(':')[0].trim()}
              </span>
            </div>

            <div
              className={`col-span-6 rounded-xl bg-white border px-3 py-2 ${previewCardShadow}`}
              style={{ borderColor: activeTheme.cardBorder }}
            >
              <div className="grid grid-cols-5 divide-x divide-slate-200/80 text-center font-mono tabular-nums">
                {[
                  { label: '生命支持', val: '100.0%', accent: '#059669' },
                  { label: '全院完好', val: '98.4%', accent: settings.accentColor },
                  { label: '特种设备', val: '100.0%', accent: '#059669' },
                  { label: '射线装置', val: '100.0%', accent: '#059669' },
                  { label: '工单闭环', val: '97.2%', accent: activeTheme.textPrimary },
                ].map((k) => (
                  <div key={k.label} className="px-1">
                    <div className="text-[9.5px] font-sans text-slate-500 truncate">{k.label}</div>
                    <div
                      className={`${previewMetricFontClass} font-semibold leading-tight mt-0.5`}
                      style={{ color: k.accent }}
                    >
                      {k.val}
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <div
              className={`col-span-3 rounded-xl bg-white border px-3 py-2 flex flex-col justify-between ${previewCardShadow}`}
              style={{ borderColor: activeTheme.cardBorder }}
            >
              <span className="text-[11px] font-semibold">右侧应急与热力全景</span>
              <span className="text-[10px] mt-1 font-mono" style={{ color: activeTheme.textSecondary }}>
                宽占比 {WALLBOARD_LAYOUT_PRESETS[settings.columnLayout].ratioLabel.split(':')[2].trim()}（与左侧等宽）
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* ==================== 配置主体：2 列均衡架构 ==================== */}
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-5 items-start">
        {/* ---------- 左列：1. 品牌与 Logo 上传 + 2. 视觉配色与质感 ---------- */}
        <div className="space-y-5">
          {/* Card 1: 名称设置与 Logo 图片上传 */}
          <section className="bg-white rounded-xl border border-slate-200 p-5 space-y-4">
            <div className="flex items-center gap-2 pb-2.5 border-b border-slate-100">
              <ImageIcon className="w-4 h-4 text-[#0071E3]" />
              <h3 className="text-sm font-bold text-slate-900">1. 大屏名称与医院院徽 Logo 设置</h3>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  医院 / 机构名称
                </label>
                <input
                  type="text"
                  value={settings.hospitalName}
                  onChange={(e) => updateField('hospitalName', e.target.value)}
                  maxLength={40}
                  placeholder="例如：五莲县人民医院"
                  className="w-full px-3 py-2 rounded-lg border border-slate-200 text-xs text-slate-900 focus:outline-none focus:border-[#0071E3]"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  大屏主标题名称
                </label>
                <input
                  type="text"
                  value={settings.mainTitle}
                  onChange={(e) => updateField('mainTitle', e.target.value)}
                  maxLength={50}
                  placeholder="例如：AI 医学装备态势感知指挥大屏"
                  className="w-full px-3 py-2 rounded-lg border border-slate-200 text-xs text-slate-900 focus:outline-none focus:border-[#0071E3]"
                />
              </div>
            </div>

            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="text-xs font-semibold text-slate-700">顶部副标题描述</label>
                <label className="inline-flex items-center gap-1.5 text-xs text-slate-600 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={settings.showSubtitle}
                    onChange={(e) => updateField('showSubtitle', e.target.checked)}
                    className="rounded border-slate-300 text-[#0071E3] focus:ring-[#0071E3]"
                  />
                  <span>在大屏顶栏显示副标题</span>
                </label>
              </div>
              <input
                type="text"
                value={settings.subtitle}
                disabled={!settings.showSubtitle}
                onChange={(e) => updateField('subtitle', e.target.value)}
                maxLength={90}
                placeholder="全院装备态势感知 · 供气与维修双轨值守 · AI 主动风险研判"
                className="w-full px-3 py-2 rounded-lg border border-slate-200 text-xs text-slate-900 disabled:bg-slate-50 disabled:text-slate-400 focus:outline-none focus:border-[#0071E3]"
              />
            </div>

            {/* Logo Upload Dropzone */}
            <div className="space-y-3 pt-1">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-slate-700">
                  医院院徽 / 大屏 Logo 图片上传
                </span>
                {settings.logoDataUrl && (
                  <button
                    type="button"
                    onClick={() => updateField('logoDataUrl', '')}
                    className="text-xs text-rose-600 hover:text-rose-700 inline-flex items-center gap-1 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>清除图片（恢复默认图标）</span>
                  </button>
                )}
              </div>

              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  setIsDraggingLogo(true);
                }}
                onDragLeave={() => setIsDraggingLogo(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setIsDraggingLogo(false);
                  const file = e.dataTransfer.files?.[0];
                  if (file) processLogoFile(file);
                }}
                className={`rounded-xl border-2 border-dashed p-4 transition flex flex-col sm:flex-row items-center gap-4 ${
                  isDraggingLogo
                    ? 'border-[#0071E3] bg-blue-50/50'
                    : 'border-slate-200 bg-slate-50/60 hover:border-slate-300'
                }`}
              >
                <div className="w-16 h-16 rounded-xl bg-white border border-slate-200 flex items-center justify-center overflow-hidden shrink-0 p-1.5">
                  {settings.logoDataUrl ? (
                    <img
                      src={settings.logoDataUrl}
                      alt="已上传Logo"
                      className={`w-full h-full ${
                        settings.logoFit === 'cover' ? 'object-cover' : 'object-contain'
                      }`}
                    />
                  ) : (
                    <div
                      className="w-11 h-11 rounded-[10px] text-white flex items-center justify-center"
                      style={{
                        background: `linear-gradient(135deg, ${settings.accentColor} 0%, #0EA5E9 100%)`,
                      }}
                    >
                      <DefaultRadarPreviewIcon className="w-6 h-6" />
                    </div>
                  )}
                </div>

                <div className="flex-1 min-w-0 text-center sm:text-left">
                  <div className="text-xs font-semibold text-slate-800">
                    {settings.logoDataUrl ? '已上传自定义院徽 Logo' : '拖拽图片到此处，或点击上传医院院徽'}
                  </div>
                  <p className="text-[11px] text-slate-500 mt-0.5">
                    推荐透明底 PNG 或矢量 SVG（1:1 比例效果最佳），支持 JPG / WebP，单文件不超过 2MB。
                  </p>
                  <div className="mt-2.5 flex flex-wrap items-center justify-center sm:justify-start gap-2">
                    <button
                      type="button"
                      onClick={() => logoInputRef.current?.click()}
                      className="px-3 py-1.5 rounded-lg bg-white border border-slate-300 hover:border-[#0071E3] text-xs font-medium text-slate-800 inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <Upload className="w-3.5 h-3.5 text-[#0071E3]" />
                      <span>{settings.logoDataUrl ? '更换 Logo 图片' : '选择图片文件'}</span>
                    </button>
                  </div>
                  <input
                    ref={logoInputRef}
                    type="file"
                    accept="image/png,image/jpeg,image/webp,image/gif,image/svg+xml"
                    className="hidden"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) processLogoFile(f);
                      e.target.value = '';
                    }}
                  />
                </div>
              </div>

              {/* Logo Display Fine-Tuning */}
              <div className="grid grid-cols-3 gap-2.5">
                <div>
                  <span className="block text-[11px] font-medium text-slate-600 mb-1">Logo 尺寸</span>
                  <div className="grid grid-cols-3 gap-1 p-0.5 bg-slate-100 rounded-lg">
                    {(
                      [
                        { id: 'sm', label: '小' },
                        { id: 'md', label: '中' },
                        { id: 'lg', label: '大' },
                      ] as Array<{ id: WallboardLogoSize; label: string }>
                    ).map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => updateField('logoSize', opt.id)}
                        className={`py-1 rounded-md text-xs font-medium transition cursor-pointer ${
                          settings.logoSize === opt.id
                            ? 'bg-white text-slate-900 shadow-2xs'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <span className="block text-[11px] font-medium text-slate-600 mb-1">衬底样式</span>
                  <div className="grid grid-cols-3 gap-1 p-0.5 bg-slate-100 rounded-lg">
                    {(
                      [
                        { id: 'transparent', label: '透明' },
                        { id: 'white', label: '白框' },
                        { id: 'accent', label: '主色' },
                      ] as Array<{ id: WallboardLogoBgStyle; label: string }>
                    ).map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => updateField('logoBgStyle', opt.id)}
                        className={`py-1 rounded-md text-xs font-medium transition cursor-pointer ${
                          settings.logoBgStyle === opt.id
                            ? 'bg-white text-slate-900 shadow-2xs'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <span className="block text-[11px] font-medium text-slate-600 mb-1">缩放适配</span>
                  <div className="grid grid-cols-2 gap-1 p-0.5 bg-slate-100 rounded-lg">
                    {(
                      [
                        { id: 'contain', label: '完整' },
                        { id: 'cover', label: '铺满' },
                      ] as Array<{ id: WallboardLogoFit; label: string }>
                    ).map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => updateField('logoFit', opt.id)}
                        className={`py-1 rounded-md text-xs font-medium transition cursor-pointer ${
                          settings.logoFit === opt.id
                            ? 'bg-white text-slate-900 shadow-2xs'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            </div>
          </section>

          {/* Card 2: 配色方案与界面质感 */}
          <section className="bg-white rounded-xl border border-slate-200 p-5 space-y-4">
            <div className="flex items-center gap-2 pb-2.5 border-b border-slate-100">
              <Palette className="w-4 h-4 text-[#0071E3]" />
              <h3 className="text-sm font-bold text-slate-900">2. 视觉配色与大屏材质风格</h3>
            </div>

            <div>
              <span className="block text-xs font-semibold text-slate-700 mb-2">
                医工场景配色方案（均满足高对比医疗视读标准）
              </span>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {Object.values(WALLBOARD_THEME_PRESETS).map((preset) => {
                  const selected = settings.themePreset === preset.id;
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      onClick={() => handleSelectTheme(preset.id)}
                      className={`text-left rounded-xl border p-3 transition cursor-pointer ${
                        selected
                          ? 'border-[#0071E3] bg-blue-50/30 ring-1 ring-[#0071E3]/25'
                          : 'border-slate-200 hover:border-slate-300 bg-white'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-bold text-slate-900">{preset.name}</span>
                        <div className="flex items-center gap-1 shrink-0">
                          <span
                            className="w-3.5 h-3.5 rounded-full border border-slate-300"
                            style={{ backgroundColor: preset.canvasBg }}
                          />
                          <span
                            className="w-3.5 h-3.5 rounded-full border border-slate-300"
                            style={{ backgroundColor: preset.headerBg }}
                          />
                          <span
                            className="w-3.5 h-3.5 rounded-full"
                            style={{ backgroundColor: preset.defaultAccent }}
                          />
                        </div>
                      </div>
                      <p className="text-[11px] text-slate-500 mt-1">{preset.desc}</p>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-1">
              <div>
                <span className="block text-xs font-semibold text-slate-700 mb-2">
                  医院品牌强调主色
                </span>
                <div className="flex flex-wrap items-center gap-2">
                  {WALLBOARD_ACCENT_SWATCHES.map((sw) => {
                    const active = settings.accentColor.toLowerCase() === sw.color.toLowerCase();
                    return (
                      <button
                        key={sw.color}
                        type="button"
                        onClick={() => updateField('accentColor', sw.color)}
                        title={sw.name}
                        className={`w-7 h-7 rounded-full border-2 flex items-center justify-center transition cursor-pointer ${
                          active ? 'border-slate-900 scale-105' : 'border-white shadow-xs'
                        }`}
                        style={{ backgroundColor: sw.color }}
                      >
                        {active && <Check className="w-3.5 h-3.5 text-white" />}
                      </button>
                    );
                  })}

                  <label
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-slate-200 bg-slate-50 text-[11px] font-mono text-slate-700 cursor-pointer hover:border-slate-300"
                    title="自定义十六进制颜色"
                  >
                    <input
                      type="color"
                      value={settings.accentColor}
                      onChange={(e) => updateField('accentColor', e.target.value)}
                      className="w-4 h-4 rounded border-0 bg-transparent cursor-pointer p-0"
                    />
                    <span>{settings.accentColor.toUpperCase()}</span>
                  </label>
                </div>
              </div>

              <div>
                <span className="block text-xs font-semibold text-slate-700 mb-2">
                  卡片边界与投影质感
                </span>
                <div className="grid grid-cols-3 gap-1 p-1 bg-slate-100 rounded-lg">
                  {(
                    [
                      { id: 'standard', label: '标准柔和' },
                      { id: 'crisp', label: 'LED高锐' },
                      { id: 'elevated', label: '立体微影' },
                    ] as Array<{ id: WallboardCardSurfaceStyle; label: string }>
                  ).map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => updateField('cardSurfaceStyle', opt.id)}
                      className={`py-1.5 rounded-md text-xs font-medium transition cursor-pointer ${
                        settings.cardSurfaceStyle === opt.id
                          ? 'bg-white text-slate-900 shadow-2xs'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </section>
        </div>

        {/* ---------- 右列：3. 字体与视距字号 + 4. 布局与 7x24 运控专业项 ---------- */}
        <div className="space-y-5">
          {/* Card 3: 字体与字号视距控制 */}
          <section className="bg-white rounded-xl border border-slate-200 p-5 space-y-4">
            <div className="flex items-center gap-2 pb-2.5 border-b border-slate-100">
              <Type className="w-4 h-4 text-[#0071E3]" />
              <h3 className="text-sm font-bold text-slate-900">3. 字体风格与远距视读字号设置</h3>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {Object.values(WALLBOARD_FONT_PRESETS).map((font) => {
                const selected = settings.fontFamily === font.id;
                return (
                  <button
                    key={font.id}
                    type="button"
                    onClick={() => updateField('fontFamily', font.id as WallboardFontPresetId)}
                    className={`text-left rounded-xl border p-3 transition cursor-pointer ${
                      selected
                        ? 'border-[#0071E3] bg-blue-50/30 ring-1 ring-[#0071E3]/25'
                        : 'border-slate-200 hover:border-slate-300 bg-white'
                    }`}
                  >
                    <div
                      className="text-xs font-bold text-slate-900"
                      style={{ fontFamily: font.cssFamily }}
                    >
                      {font.name}
                    </div>
                    <div className="text-[11px] text-slate-500 mt-0.5">{font.desc}</div>
                  </button>
                );
              })}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-1">
              <div>
                <div className="flex items-center justify-between text-xs mb-1.5">
                  <span className="font-semibold text-slate-700">主标题字号</span>
                  <span className="font-mono tabular-nums font-bold text-[#0071E3]">
                    {settings.titleFontSizePx}px
                  </span>
                </div>
                <input
                  type="range"
                  min={16}
                  max={25}
                  step={1}
                  value={settings.titleFontSizePx}
                  onChange={(e) => updateField('titleFontSizePx', Number(e.target.value))}
                  className="w-full accent-[#0071E3] cursor-pointer"
                />
                <div className="flex justify-between text-[10px] text-slate-400 font-mono">
                  <span>16px</span>
                  <span>19px(标准)</span>
                  <span>25px</span>
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between text-xs mb-1.5">
                  <span className="font-semibold text-slate-700">顶栏时钟字号</span>
                  <span className="font-mono tabular-nums font-bold text-[#0071E3]">
                    {settings.clockFontSizePx}px
                  </span>
                </div>
                <input
                  type="range"
                  min={22}
                  max={34}
                  step={1}
                  value={settings.clockFontSizePx}
                  onChange={(e) => updateField('clockFontSizePx', Number(e.target.value))}
                  className="w-full accent-[#0071E3] cursor-pointer"
                />
                <div className="flex justify-between text-[10px] text-slate-400 font-mono">
                  <span>22px</span>
                  <span>28px(标准)</span>
                  <span>34px</span>
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-1">
              <div>
                <span className="block text-xs font-semibold text-slate-700 mb-1.5">
                  三甲核心指标数字字号
                </span>
                <div className="grid grid-cols-3 gap-1 p-1 bg-slate-100 rounded-lg">
                  {(
                    [
                      { id: 'compact', label: '紧凑 19px' },
                      { id: 'standard', label: '标准 21px' },
                      { id: 'large', label: '醒目 24px' },
                    ] as Array<{ id: WallboardMetricFontScale; label: string }>
                  ).map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => updateField('metricFontScale', opt.id)}
                      className={`py-1.5 rounded-md text-xs font-medium transition cursor-pointer ${
                        settings.metricFontScale === opt.id
                          ? 'bg-white text-slate-900 shadow-2xs'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <span className="block text-xs font-semibold text-slate-700 mb-1.5">
                  视距微调倍率（叠加在自适应基准之上）
                </span>
                <div className="grid grid-cols-6 gap-1 p-1 bg-slate-100 rounded-lg font-mono">
                  {[0.85, 0.9, 0.95, 1, 1.05, 1.1].map((scale) => (
                    <button
                      key={scale}
                      type="button"
                      onClick={() => updateField('displayScale', scale)}
                      className={`py-1.5 rounded-md text-[11px] font-semibold transition cursor-pointer ${
                        settings.displayScale === scale
                          ? 'bg-white text-[#0071E3] shadow-2xs'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      {Math.round(scale * 100)}%
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {/* 跨分辨率阻尼自适应锁定 + 标准字号阶梯参考 */}
            <div className="rounded-xl bg-slate-50 border border-slate-200/80 p-3 space-y-2">
              <div className="flex items-start justify-between gap-3">
                <label className="inline-flex items-start gap-2 text-xs text-slate-800 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={settings.autoFitResolution}
                    onChange={(e) => updateField('autoFitResolution', e.target.checked)}
                    className="mt-0.5 rounded border-slate-300 text-[#0071E3]"
                  />
                  <span>
                    <strong className="font-semibold text-slate-900">
                      启用跨分辨率智能阻尼适配（1080P 1:1 · 2K 柔和 1.08× · 4K 1.40×）
                    </strong>
                    <span className="block text-[11px] text-slate-500 mt-0.5">
                      低于 1080P 自动收缩防溢出；2560×1440 等 2K 屏采用柔和阻尼不虚胖放大，多余高分像素留给图表与热力图，同时彻底隔离工作台字号偏移。
                    </span>
                  </span>
                </label>
              </div>
              <div className="pt-1.5 border-t border-slate-200/70 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[10.5px] font-mono tabular-nums text-slate-600">
                <span className="font-sans font-semibold text-slate-700">标准字号阶梯：</span>
                <span>微标/热力 9.5px</span>
                <span className="text-slate-300">·</span>
                <span>标签 10.5px</span>
                <span className="text-slate-300">·</span>
                <span>正文 11.5px</span>
                <span className="text-slate-300">·</span>
                <span>子标题 12.5px</span>
                <span className="text-slate-300">·</span>
                <span>面板标题 14px</span>
                <span className="text-slate-300">·</span>
                <span>主值 16px</span>
                <span className="text-slate-300">·</span>
                <span>遥测 18px</span>
                <span className="text-slate-300">·</span>
                <span>
                  三甲KPI {settings.metricFontScale === 'compact' ? 19 : settings.metricFontScale === 'large' ? 24 : 21}px
                </span>
              </div>
            </div>
          </section>

          {/* Card 4: 布局比例、刷新频率、公告播报与 7x24 运控策略 */}
          <section className="bg-white rounded-xl border border-slate-200 p-5 space-y-4">
            <div className="flex items-center justify-between pb-2.5 border-b border-slate-100">
              <div className="flex items-center gap-2">
                <LayoutGrid className="w-4 h-4 text-[#0071E3]" />
                <h3 className="text-sm font-bold text-slate-900">
                  4. 医院指挥中心实战运控项（布局 · 轮询 · 公告 · 护屏）
                </h3>
              </div>
            </div>

            {/* 3-Column Ratio */}
            <div>
              <span className="block text-xs font-semibold text-slate-700 mb-2">
                三栏对称布局比例（左右严格等宽）
              </span>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                {Object.values(WALLBOARD_LAYOUT_PRESETS).map((lay) => {
                  const selected = settings.columnLayout === lay.id;
                  return (
                    <button
                      key={lay.id}
                      type="button"
                      onClick={() => updateField('columnLayout', lay.id as WallboardColumnLayoutId)}
                      className={`text-left rounded-xl border p-2.5 transition cursor-pointer ${
                        selected
                          ? 'border-[#0071E3] bg-blue-50/30 ring-1 ring-[#0071E3]/25'
                          : 'border-slate-200 hover:border-slate-300 bg-white'
                      }`}
                    >
                      <div className="text-xs font-bold text-slate-900">{lay.name}</div>
                      <div className="text-[11px] font-mono font-semibold text-[#0071E3] mt-0.5">
                        {lay.ratioLabel}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Refresh Interval */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <span className="block text-xs font-semibold text-slate-700 mb-1.5">
                  后台静默刷新频率
                </span>
                <div className="grid grid-cols-4 gap-1 p-1 bg-slate-100 rounded-lg font-mono">
                  {[15, 30, 60, 120].map((sec) => (
                    <button
                      key={sec}
                      type="button"
                      onClick={() => updateField('refreshIntervalSec', sec)}
                      className={`py-1.5 rounded-md text-xs font-semibold transition cursor-pointer ${
                        settings.refreshIntervalSec === sec
                          ? 'bg-white text-[#0071E3] shadow-2xs'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      {sec}s
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex flex-col justify-center">
                <span className="block text-xs font-semibold text-slate-700 mb-1.5">
                  7×24 硬件护屏与告警开关
                </span>
                <div className="grid grid-cols-2 gap-y-1.5 gap-x-2 text-xs text-slate-700">
                  <label className="inline-flex items-center gap-1.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={settings.showHeaderAlerts}
                      onChange={(e) => updateField('showHeaderAlerts', e.target.checked)}
                      className="rounded border-slate-300 text-[#0071E3]"
                    />
                    <span>顶栏急修/空质红警</span>
                  </label>
                  <label className="inline-flex items-center gap-1.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={settings.defaultMuted}
                      onChange={(e) => updateField('defaultMuted', e.target.checked)}
                      className="rounded border-slate-300 text-[#0071E3]"
                    />
                    <span>大屏默认静音启动</span>
                  </label>
                  <label className="inline-flex items-center gap-1.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={settings.showClockSeconds}
                      onChange={(e) => updateField('showClockSeconds', e.target.checked)}
                      className="rounded border-slate-300 text-[#0071E3]"
                    />
                    <span>时钟显示秒数</span>
                  </label>
                  <label className="inline-flex items-center gap-1.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={settings.keepScreenAwake}
                      onChange={(e) => updateField('keepScreenAwake', e.target.checked)}
                      className="rounded border-slate-300 text-[#0071E3]"
                    />
                    <span>防休眠常亮锁</span>
                  </label>
                  <label className="inline-flex items-center gap-1.5 cursor-pointer col-span-2">
                    <input
                      type="checkbox"
                      checked={settings.screenBurnInProtection}
                      onChange={(e) => updateField('screenBurnInProtection', e.target.checked)}
                      className="rounded border-slate-300 text-[#0071E3]"
                    />
                    <span>OLED / LED 7×24 防烧屏微像素偏移（每 5 分钟 ±1px）</span>
                  </label>
                </div>
              </div>
            </div>

            {/* Inspection / Duty Announcement Strip */}
            <div className="pt-2 border-t border-slate-100 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-800 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={settings.announcementEnabled}
                    onChange={(e) => updateField('announcementEnabled', e.target.checked)}
                    className="rounded border-slate-300 text-[#0071E3]"
                  />
                  <span>启用大屏置顶欢迎语 / 值守公告栏（迎检、评审、应急通知）</span>
                </label>

                <div className="flex items-center gap-1.5">
                  {WALLBOARD_ANNOUNCEMENT_TEMPLATES.map((tpl) => (
                    <button
                      key={tpl.label}
                      type="button"
                      onClick={() => {
                        updateField('announcementEnabled', true);
                        updateField('announcementText', tpl.text);
                      }}
                      className="px-2 py-0.5 rounded-md bg-slate-100 hover:bg-slate-200 text-[11px] font-medium text-slate-700 cursor-pointer"
                    >
                      {tpl.label}
                    </button>
                  ))}
                </div>
              </div>

              <input
                type="text"
                value={settings.announcementText}
                disabled={!settings.announcementEnabled}
                onChange={(e) => updateField('announcementText', e.target.value)}
                maxLength={140}
                placeholder="输入大屏置顶公告或评审迎检欢迎词…"
                className="w-full px-3 py-2 rounded-lg border border-slate-200 text-xs text-slate-900 disabled:bg-slate-50 disabled:text-slate-400 focus:outline-none focus:border-[#0071E3]"
              />
            </div>

            {/* Deployment Tip */}
            <div className="rounded-lg bg-slate-50 border border-slate-200/80 px-3.5 py-2.5 flex items-start gap-2.5 text-[11px] text-slate-600">
              <ShieldCheck className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
              <div className="leading-relaxed">
                <strong className="text-slate-800">医院电视免登录投屏说明：</strong>
                将右侧链接{' '}
                <code className="px-1.5 py-0.5 rounded bg-white border border-slate-200 font-mono text-[10.5px] text-slate-800">
                  ?mode=wallboard
                </code>{' '}
                设为大厅电视浏览器开机首页，运维中心修改名称、Logo、配色或迎检公告并保存后，所有大屏端会自动拉取最新配置，无需现场重启或重新登录。
              </div>
            </div>
          </section>
        </div>
      </div>

      {/* ==================== Card 5: 多视角分屏投屏、自动轮播与独立免登录链接中心 ==================== */}
      <section className="bg-white rounded-xl border border-slate-200 p-5 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-3 border-b border-slate-100">
          <div className="flex items-center gap-2">
            <Layers className="w-4 h-4 text-[#0071E3]" />
            <div>
              <h3 className="text-sm font-bold text-slate-900">
                5. 多视角指挥大屏分屏投屏、自动轮播与独立链接中心（7 大角色视角）
              </h3>
              <p className="text-[11px] text-slate-500 mt-0.5">
                支持为院长办公会、医工值班室、临床护士站、三甲评审现场分别配置独立免登录专屏链接，或开启大屏自动定时轮播（支持大屏悬停一键切换及键盘 ← / → / 空格 控制）。
              </p>
            </div>
          </div>
        </div>

        {/* 5.1 Default Startup Perspective + Carousel Controls */}
        <div className="grid grid-cols-1 xl:grid-cols-2 gap-5">
          {/* Left: Default Startup Perspective */}
          <div className="space-y-2.5">
            <span className="block text-xs font-semibold text-slate-700">
              默认启动视角（访问 <code className="font-mono text-[11px] text-[#0071E3]">?mode=wallboard</code> 时默认展示）
            </span>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {WALLBOARD_PERSPECTIVES.map((p) => {
                const selected = settings.defaultPerspective === p.id;
                return (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => updateField('defaultPerspective', p.id)}
                    className={`text-left rounded-xl border p-2.5 transition cursor-pointer ${
                      selected
                        ? 'border-[#0071E3] bg-blue-50/35 ring-1 ring-[#0071E3]/25'
                        : 'border-slate-200 hover:border-slate-300 bg-white'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-bold text-slate-900">{p.label}</span>
                      {selected && (
                        <span className="text-[10px] font-semibold text-[#0071E3] shrink-0">
                          默认
                        </span>
                      )}
                    </div>
                    <div className="text-[10.5px] text-slate-500 mt-0.5 truncate">{p.audience}</div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Right: Carousel & Clinical Department Lock Settings */}
          <div className="space-y-4">
            {/* Auto Carousel Config */}
            <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 space-y-3">
              <div className="flex items-center justify-between gap-3">
                <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-800 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={settings.carouselEnabled}
                    onChange={(e) => updateField('carouselEnabled', e.target.checked)}
                    className="rounded border-slate-300 text-[#0071E3]"
                  />
                  <span>启用多视角定时自动轮播</span>
                </label>

                <div className="flex items-center gap-1 p-0.5 bg-white border border-slate-200 rounded-lg font-mono">
                  {[30, 60, 120, 300].map((sec) => (
                    <button
                      key={sec}
                      type="button"
                      onClick={() => updateField('carouselIntervalSec', sec)}
                      className={`px-2 py-0.5 rounded-md text-[11px] font-semibold transition cursor-pointer ${
                        settings.carouselIntervalSec === sec
                          ? 'bg-[#0071E3] text-white'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      {sec >= 60 ? `${sec / 60}分` : `${sec}秒`}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <span className="block text-[11px] text-slate-600 mb-1.5">
                  参与自动轮播的视角序列（至少保留 1 项）：
                </span>
                <div className="flex flex-wrap gap-1.5">
                  {WALLBOARD_PERSPECTIVES.map((p) => {
                    const checked = settings.carouselPerspectives.includes(p.id);
                    return (
                      <button
                        key={`car-${p.id}`}
                        type="button"
                        onClick={() => toggleCarouselPerspective(p.id)}
                        className={`px-2.5 py-1 rounded-lg border text-[11px] font-medium transition cursor-pointer ${
                          checked
                            ? 'bg-[#0071E3] text-white border-[#0071E3]'
                            : 'bg-white text-slate-600 border-slate-200 hover:border-slate-300'
                        }`}
                      >
                        {p.shortName}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            {/* Clinical Department Perspective Lock / Auto-Rotate */}
            <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-semibold text-slate-800">
                  临床科室视角展示模式
                </span>
                <div className="grid grid-cols-2 gap-1 p-0.5 bg-white border border-slate-200 rounded-lg">
                  {(
                    [
                      { id: 'rotate_priority', label: '重点科室自动轮播' },
                      { id: 'locked', label: '锁定单一科室专屏' },
                    ] as Array<{ id: WallboardDepartmentMode; label: string }>
                  ).map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => updateField('departmentMode', opt.id)}
                      className={`px-2.5 py-1 rounded-md text-[11px] font-medium transition cursor-pointer ${
                        settings.departmentMode === opt.id
                          ? 'bg-[#0071E3] text-white'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex items-center gap-2.5">
                <label className="text-[11px] font-medium text-slate-600 shrink-0">
                  锁定目标科室：
                </label>
                <select
                  value={settings.lockedDepartment}
                  onChange={(e) => {
                    updateField('lockedDepartment', e.target.value);
                    if (e.target.value) updateField('departmentMode', 'locked');
                  }}
                  className="flex-1 px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-xs text-slate-800 focus:outline-none focus:border-[#0071E3]"
                >
                  <option value="">自动匹配重点临床科室（ICU / 手术室 / 急诊等）</option>
                  {clinicalDepartmentOptions.map((dept) => (
                    <option key={dept} value={dept}>
                      {dept}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          </div>
        </div>

        {/* 5.2 Independent Multi-TV No-Login URL Matrix */}
        <div className="pt-2 border-t border-slate-100 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-semibold text-slate-800">
              各视角独立免登录投屏链接（多电视分屏部署直接复制设为浏览器首页）
            </span>
            <button
              type="button"
              onClick={() =>
                void handleCopyPerspectiveLink(
                  'carousel_all',
                  buildWallboardPerspectiveUrl(settings.defaultPerspective, { rotate: true })
                )
              }
              className="px-2.5 py-1 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 text-[11px] font-medium text-slate-700 inline-flex items-center gap-1 cursor-pointer"
            >
              {copiedPerspectiveId === 'carousel_all' ? (
                <Check className="w-3.5 h-3.5 text-emerald-600" />
              ) : (
                <Copy className="w-3.5 h-3.5 text-slate-500" />
              )}
              <span>
                {copiedPerspectiveId === 'carousel_all' ? '已复制自动轮播链接' : '复制多视角轮播链接 (?rotate=1)'}
              </span>
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-2.5">
            {WALLBOARD_PERSPECTIVES.map((p) => {
              const targetUrl = buildWallboardPerspectiveUrl(p.id, {
                dept:
                  p.id === 'department' && settings.lockedDepartment
                    ? settings.lockedDepartment
                    : undefined,
              });
              const isCopied = copiedPerspectiveId === p.id;
              return (
                <div
                  key={`url-${p.id}`}
                  className="rounded-xl border border-slate-200 bg-slate-50/50 px-3 py-2.5 flex flex-col justify-between gap-2"
                >
                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-bold text-slate-900">{p.label}</span>
                      <span className="text-[10px] font-mono text-slate-500">view={p.id}</span>
                    </div>
                    <div className="text-[11px] text-slate-500 mt-0.5 truncate">{p.audience}</div>
                  </div>
                  <div className="flex items-center gap-1.5 pt-1 border-t border-slate-200/70">
                    <button
                      type="button"
                      onClick={() => void handleCopyPerspectiveLink(p.id, targetUrl)}
                      className="flex-1 py-1 px-2 rounded-lg bg-white border border-slate-200 hover:border-[#0071E3] text-[11px] font-medium text-slate-700 inline-flex items-center justify-center gap-1 cursor-pointer"
                    >
                      {isCopied ? (
                        <Check className="w-3 h-3 text-emerald-600" />
                      ) : (
                        <Copy className="w-3 h-3 text-slate-500" />
                      )}
                      <span>{isCopied ? '已复制链接' : '复制专屏链接'}</span>
                    </button>
                    <a
                      href={targetUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="py-1 px-2.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-[11px] font-medium inline-flex items-center gap-1"
                    >
                      <ExternalLink className="w-3 h-3" />
                      <span>预览</span>
                    </a>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </section>
    </div>
  );
};

export default WallboardConfigView;
