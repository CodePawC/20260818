import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  ChevronLeft,
  ChevronRight,
  Eye,
  EyeOff,
  Minus,
  Plus,
  RotateCcw,
  RotateCw
} from 'lucide-react';
import {
  A4OfficePrintSettings,
  BadgePrintItem,
  BadgeSizePreset,
  BadgeSizePresetId,
  BadgeStyleMode,
  OFFICE_PAPER_SPECS,
  OfficeCutMarkStyle,
  OfficeOrientation,
  OfficePaperSizeId,
  computeOfficeImpositionLayout,
  getBadgeSizePreset,
  isNumericCaoliaoCodeId
} from '../utils/badgePrintEngine';

interface A4OfficePrintWorkspaceProps {
  items: BadgePrintItem[];
  styleMode: BadgeStyleMode;
  sizePreset: BadgeSizePresetId;
  allSizePresets: BadgeSizePreset[];
  onSizePresetChange: (nextSize: BadgeSizePresetId) => void;
  copies: number;
  onCopiesChange: (copies: number) => void;
  settings: A4OfficePrintSettings;
  onSettingsChange: (patch: Partial<A4OfficePrintSettings>) => void;
  onResetSettings: () => void;
}

type ZoomOption = 'fit' | 0.75 | 1 | 1.25;

const CARD_REF_PX_PER_MM = 5;

function round1(n: number): number {
  return Math.round(n * 10) / 10;
}

function clampMm(n: number, min: number, max: number): number {
  return round1(Math.max(min, Math.min(max, n)));
}

interface PreviewBadgeArtworkProps {
  item: BadgePrintItem;
  styleMode: BadgeStyleMode;
  preset: BadgeSizePreset;
  bleedMm: number;
}

const PreviewBadgeArtwork: React.FC<PreviewBadgeArtworkProps> = ({
  item,
  styleMode,
  preset,
  bleedMm
}) => {
  const numericId = isNumericCaoliaoCodeId(item.codeId) ? String(item.codeId).trim() : '';
  const hasRealCode = Boolean(
    numericId || (item.caoliaoUrl && /^https?:\/\//i.test(item.caoliaoUrl))
  );
  const imageSrc = item.officialImageUrl || item.uploadedImageUrl || '';
  const bPx = bleedMm * CARD_REF_PX_PER_MM;

  if (styleMode === 'caoliao_official') {
    return (
      <div
        className="w-full h-full bg-white flex items-center justify-center overflow-hidden"
        style={{
          border: bleedMm > 0 ? 'none' : '1px solid #cbd5e1',
          borderRadius: bleedMm > 0 ? 0 : 6
        }}
      >
        {imageSrc ? (
          <img
            src={imageSrc}
            alt={item.name}
            referrerPolicy="no-referrer"
            className="w-full h-full block"
            style={{ objectFit: bleedMm > 0 ? 'cover' : 'contain' }}
          />
        ) : (
          <div className="text-center px-3 text-slate-400" style={{ fontSize: 10 }}>
            <div className="font-semibold text-slate-600 truncate">{item.name}</div>
            <div>{numericId ? '云端原图未加载' : '待生成草料码'}</div>
          </div>
        )}
      </div>
    );
  }

  if (styleMode === 'asset_thermal') {
    const s = preset.widthMm / 80;
    const inner = (
      <div
        className="w-full h-full bg-white flex flex-col justify-between overflow-hidden"
        style={{
          border: `${Math.max(1.5, 2.2 * s)}px solid ${item.isCertifiedOverdue ? '#065f46' : '#0f172a'}`,
          borderRadius: 7 * s,
          padding: 11 * s
        }}
      >
        <div
          className="flex items-center justify-between gap-2 shrink-0"
          style={{
            borderBottom: `${Math.max(1.2, 1.8 * s)}px solid #0f172a`,
            paddingBottom: 5.5 * s,
            marginBottom: 6.5 * s
          }}
        >
          <span
            className="font-extrabold text-slate-900 truncate"
            style={{ fontSize: 13.5 * s, lineHeight: 1.15 }}
          >
            五莲县人民医院 · 医学装备科
          </span>
          <span
            className="font-bold text-white shrink-0 whitespace-nowrap"
            style={{
              fontSize: 10 * s,
              backgroundColor: item.isCertifiedOverdue ? '#065f46' : '#0f172a',
              padding: `${2 * s}px ${7 * s}px`,
              borderRadius: 4 * s
            }}
          >
            {item.isCertifiedOverdue ? '超期准用合格' : '医疗设备标识卡'}
          </span>
        </div>

        <div className="flex items-center flex-1 min-h-0" style={{ gap: 11 * s }}>
          <div
            className="shrink-0 text-center bg-slate-50 flex flex-col items-center justify-center"
            style={{
              width: 105 * s,
              border: '1px solid #cbd5e1',
              borderRadius: 5 * s,
              padding: 5 * s
            }}
          >
            {item.qrDataUrl ? (
              <img
                src={item.qrDataUrl}
                alt="QR"
                className="block object-contain"
                style={{ width: 88 * s, height: 88 * s }}
              />
            ) : (
              <div style={{ width: 88 * s, height: 88 * s }} className="bg-slate-200" />
            )}
            <div
              className="font-bold text-slate-800 whitespace-nowrap"
              style={{ fontSize: 9 * s, marginTop: 2.5 * s }}
            >
              {hasRealCode ? '微信扫码报修' : '院内溯源码'}
            </div>
          </div>

          <div
            className="flex-1 min-w-0 text-slate-900"
            style={{ fontSize: 11 * s, lineHeight: 1.4 }}
          >
            <div className="truncate">
              <b>设备名称：</b>
              {item.name || '-'}
            </div>
            <div className="truncate">
              <b>资产编号：</b>
              {item.assetNo || item.id}
            </div>
            {item.internalNo && (
              <div className="truncate">
                <b>科内编号：</b>
                {item.internalNo}
              </div>
            )}
            <div className="truncate">
              <b>规格型号：</b>
              {item.model || '-'}
            </div>
            <div className="truncate">
              <b>使用科室：</b>
              {item.department || '-'}
            </div>
            <div className="truncate">
              <b>出厂编号：</b>
              {item.sn || '-'}
            </div>
          </div>
        </div>

        <div
          className="flex items-center justify-between text-slate-600 shrink-0"
          style={{
            marginTop: 5 * s,
            paddingTop: 4.5 * s,
            borderTop: '1px dashed #94a3b8',
            fontSize: 9.4 * s
          }}
        >
          <span className="truncate">启用：{item.enableDate || '-'}</span>
          <span className="truncate">{numericId ? `code_id: ${numericId}` : '院内资产码'}</span>
        </div>
      </div>
    );

    if (bleedMm > 0) {
      return (
        <div className="w-full h-full bg-white" style={{ padding: bPx }}>
          {inner}
        </div>
      );
    }
    return inner;
  }

  // Default: caoliao_mint (标准绿标，出血时自动外延顶白与底绿)
  const s = preset.widthMm / 60;
  return (
    <div
      className="w-full h-full flex flex-col overflow-hidden bg-white"
      style={{
        border: bleedMm > 0 ? 'none' : '1.4px solid #64748b',
        borderRadius: bleedMm > 0 ? 0 : 8
      }}
    >
      <div
        className="flex items-center shrink-0 bg-white"
        style={{
          height: 61 * s + bPx,
          paddingTop: 7 * s + bPx,
          paddingBottom: 7 * s,
          paddingLeft: 12 * s + bPx,
          paddingRight: 12 * s + bPx,
          gap: 10 * s,
          borderBottom: '1px solid #e2e8f0'
        }}
      >
        <div
          className="rounded-full flex items-center justify-center shrink-0"
          style={{
            width: 37 * s,
            height: 37 * s,
            backgroundColor: '#047857',
            padding: 3 * s
          }}
        >
          <svg viewBox="0 0 40 40" className="w-full h-full block" aria-hidden="true">
            <circle cx="20" cy="20" r="18" fill="none" stroke="#ffffff" strokeWidth="1.6" opacity="0.9" />
            <rect x="17" y="10" width="6" height="20" rx="1" fill="#ffffff" />
            <rect x="10" y="17" width="20" height="6" rx="1" fill="#ffffff" />
          </svg>
        </div>
        <div className="min-w-0 flex-1">
          <div
            className="font-extrabold text-slate-900 truncate"
            style={{ fontSize: 15 * s, lineHeight: 1.15 }}
          >
            五莲县人民医院设备管理标识
          </div>
          <div
            className="text-slate-700 truncate"
            style={{ fontSize: 10.5 * s, marginTop: 2.2 * s }}
          >
            类别：{item.category || '医疗器械'}
          </div>
        </div>
      </div>

      <div
        className="flex-1 flex items-center justify-between min-h-0"
        style={{
          backgroundColor: '#8BC7B8',
          paddingTop: 9 * s,
          paddingBottom: 9 * s + bPx,
          paddingLeft: 12 * s + bPx,
          paddingRight: 12 * s + bPx,
          gap: 10 * s
        }}
      >
        <div
          className="flex-1 min-w-0 text-slate-950"
          style={{ fontSize: 10.8 * s, lineHeight: 1.46 }}
        >
          <div className="truncate">
            <span className="text-slate-800 font-medium">设备名称：</span>
            <strong>{item.name || '-'}</strong>
          </div>
          <div className="truncate">
            <span className="text-slate-800 font-medium">设备型号：</span>
            <strong>{item.model || '-'}</strong>
          </div>
          <div className="truncate">
            <span className="text-slate-800 font-medium">出厂编号：</span>
            <strong>{item.sn || '-'}</strong>
          </div>
          <div className="truncate">
            <span className="text-slate-800 font-medium">注册证编号：</span>
            <strong>{item.registrationNo || '未登记'}</strong>
          </div>
          <div className="truncate">
            <span className="text-slate-800 font-medium">使用科室：</span>
            <strong>{item.department || '-'}</strong>
          </div>
        </div>
        <div
          className="bg-white shrink-0 flex items-center justify-center"
          style={{
            width: 97 * s,
            height: 97 * s,
            borderRadius: 7 * s,
            padding: 5 * s
          }}
        >
          {item.qrDataUrl ? (
            <img src={item.qrDataUrl} alt="QR" className="w-full h-full object-contain block" />
          ) : (
            <div className="w-full h-full bg-slate-100" />
          )}
        </div>
      </div>
    </div>
  );
};

export const A4OfficePrintWorkspace: React.FC<A4OfficePrintWorkspaceProps> = ({
  items,
  styleMode,
  sizePreset,
  allSizePresets,
  onSizePresetChange,
  copies,
  onCopiesChange,
  settings,
  onSettingsChange,
  onResetSettings
}) => {
  const [currentPage, setCurrentPage] = useState(0);
  const [zoom, setZoom] = useState<ZoomOption>('fit');
  const [showGuides, setShowGuides] = useState(true);
  const [lockMargins, setLockMargins] = useState(
    settings.marginTopMm === settings.marginBottomMm &&
      settings.marginTopMm === settings.marginLeftMm &&
      settings.marginTopMm === settings.marginRightMm
  );

  const activePreset = useMemo(() => getBadgeSizePreset(sizePreset), [sizePreset]);
  const layout = useMemo(
    () => computeOfficeImpositionLayout(activePreset, settings),
    [activePreset, settings]
  );

  const expandedItems = useMemo(() => {
    const out: BadgePrintItem[] = [];
    const safeCopies = Math.max(1, Math.min(20, Math.floor(copies || 1)));
    for (const item of items) {
      for (let c = 0; c < safeCopies; c += 1) {
        out.push(item);
      }
    }
    return out;
  }, [items, copies]);

  const paddedSlots = useMemo<(BadgePrintItem | null)[]>(
    () => [
      ...Array.from({ length: layout.effectiveSkipSlots }, () => null),
      ...expandedItems
    ],
    [layout.effectiveSkipSlots, expandedItems]
  );

  const totalPages = Math.max(1, Math.ceil(paddedSlots.length / layout.perPage));
  const safePage = Math.min(currentPage, totalPages - 1);

  useEffect(() => {
    if (currentPage > totalPages - 1) {
      setCurrentPage(Math.max(0, totalPages - 1));
    }
  }, [currentPage, totalPages]);

  // 预览缩放比例：适应视图时将纸张自动缩放进桌面画布区域
  const baseFitPxPerMm = useMemo(() => {
    const maxW = 580;
    const maxH = 540;
    return Math.min(maxW / layout.sheetWidthMm, maxH / layout.sheetHeightMm);
  }, [layout.sheetWidthMm, layout.sheetHeightMm]);

  const pxPerMm = zoom === 'fit' ? baseFitPxPerMm : baseFitPxPerMm * zoom;
  const sheetPxW = Math.round(layout.sheetWidthMm * pxPerMm);
  const sheetPxH = Math.round(layout.sheetHeightMm * pxPerMm);
  const rulerSize = 20;

  const horizontalTicks = useMemo(() => {
    const step = layout.sheetWidthMm > 230 ? 30 : 20;
    const ticks: number[] = [];
    for (let mm = 0; mm <= layout.sheetWidthMm; mm += step) {
      ticks.push(mm);
    }
    return ticks;
  }, [layout.sheetWidthMm]);

  const verticalTicks = useMemo(() => {
    const step = layout.sheetHeightMm > 230 ? 30 : 20;
    const ticks: number[] = [];
    for (let mm = 0; mm <= layout.sheetHeightMm; mm += step) {
      ticks.push(mm);
    }
    return ticks;
  }, [layout.sheetHeightMm]);

  const updateMargin = (
    side: 'marginTopMm' | 'marginBottomMm' | 'marginLeftMm' | 'marginRightMm',
    rawVal: number
  ) => {
    const v = clampMm(rawVal, 0, 40);
    if (lockMargins) {
      onSettingsChange({
        marginTopMm: v,
        marginBottomMm: v,
        marginLeftMm: v,
        marginRightMm: v
      });
    } else {
      onSettingsChange({ [side]: v });
    }
  };

  const applyQuickPreset = (presetKey: 'standard' | 'bleed_cut' | 'compact' | 'sticker_3x6') => {
    if (presetKey === 'standard') {
      setLockMargins(true);
      onSettingsChange({
        paperSize: 'A4',
        orientation: 'portrait',
        marginTopMm: 10,
        marginBottomMm: 10,
        marginLeftMm: 10,
        marginRightMm: 10,
        gapXMm: 5,
        gapYMm: 5,
        columns: 0,
        rows: 0,
        align: 'center',
        bleedMm: 0,
        cutMarkStyle: 'crop_marks'
      });
    } else if (presetKey === 'bleed_cut') {
      setLockMargins(true);
      onSettingsChange({
        paperSize: 'A4',
        orientation: 'portrait',
        marginTopMm: 10,
        marginBottomMm: 10,
        marginLeftMm: 10,
        marginRightMm: 10,
        gapXMm: 6,
        gapYMm: 6,
        columns: 0,
        rows: 0,
        align: 'center',
        bleedMm: 2,
        cutMarkStyle: 'crop_marks'
      });
    } else if (presetKey === 'compact') {
      setLockMargins(true);
      onSettingsChange({
        paperSize: 'A4',
        orientation: 'portrait',
        marginTopMm: 6,
        marginBottomMm: 6,
        marginLeftMm: 6,
        marginRightMm: 6,
        gapXMm: 1,
        gapYMm: 1,
        columns: 0,
        rows: 0,
        align: 'center',
        bleedMm: 0,
        cutMarkStyle: 'dashed'
      });
    } else {
      setLockMargins(false);
      onSizePresetChange('60x40');
      onSettingsChange({
        paperSize: 'A4',
        orientation: 'portrait',
        marginTopMm: 12,
        marginBottomMm: 12,
        marginLeftMm: 10,
        marginRightMm: 10,
        gapXMm: 5,
        gapYMm: 5,
        columns: 3,
        rows: 6,
        align: 'center',
        cardRotate: 0,
        bleedMm: 0,
        cutMarkStyle: 'none'
      });
    }
  };

  const pageStartIndex = safePage * layout.perPage;
  const artworkScale = pxPerMm / CARD_REF_PX_PER_MM;
  const bleedMm = layout.bleedMm;
  const artworkW = layout.cardBaseWidthMm + bleedMm * 2;
  const artworkH = layout.cardBaseHeightMm + bleedMm * 2;
  const bleedBoxW = layout.trimWidthMm + bleedMm * 2;
  const bleedBoxH = layout.trimHeightMm + bleedMm * 2;

  return (
    <div className="grid grid-cols-1 lg:grid-cols-[336px_minmax(0,1fr)] gap-5 items-start">
      {/* 左侧：A4 办公排版、出血与整体偏移校准面板 */}
      <div className="bg-white border border-slate-200 rounded-xl divide-y divide-slate-200/80 text-xs">
        {/* 1. 纸张、标牌尺寸与快捷排版方案 */}
        <div className="p-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h4 className="font-semibold text-slate-900">纸张与标牌规格</h4>
            <button
              type="button"
              onClick={onResetSettings}
              className="text-[11px] text-slate-500 hover:text-slate-900 inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
            >
              <RotateCcw className="w-3 h-3" />
              <span>恢复默认</span>
            </button>
          </div>

          <div className="grid grid-cols-[1fr_auto] gap-2">
            <select
              value={settings.paperSize}
              onChange={(e) =>
                onSettingsChange({ paperSize: e.target.value as OfficePaperSizeId })
              }
              className="h-8 px-2.5 rounded-lg border border-slate-200 bg-white text-xs font-medium text-slate-800 focus:outline-none focus:border-blue-600"
              aria-label="选择办公纸张"
            >
              {OFFICE_PAPER_SPECS.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.label}
                </option>
              ))}
            </select>

            <div className="inline-flex bg-slate-100 p-0.5 rounded-lg">
              {(['portrait', 'landscape'] as OfficeOrientation[]).map((ori) => (
                <button
                  key={ori}
                  type="button"
                  onClick={() => onSettingsChange({ orientation: ori })}
                  className={`px-2.5 py-1 rounded-md text-xs font-medium transition cursor-pointer whitespace-nowrap ${
                    settings.orientation === ori
                      ? 'bg-white text-slate-900 shadow-2xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {ori === 'portrait' ? '纵向' : '横向'}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-[1fr_auto] gap-2">
            <select
              value={sizePreset}
              onChange={(e) => onSizePresetChange(e.target.value)}
              className="h-8 px-2.5 rounded-lg border border-slate-200 bg-white font-mono text-xs text-slate-800 focus:outline-none focus:border-blue-600"
              aria-label="选择标牌成品尺寸"
            >
              {allSizePresets.map((preset) => (
                <option key={preset.id} value={preset.id}>
                  标牌：{preset.label}
                </option>
              ))}
            </select>

            <button
              type="button"
              onClick={() =>
                onSettingsChange({ cardRotate: settings.cardRotate === 90 ? 0 : 90 })
              }
              title="将单张标牌顺时针旋转 90°，便于竖排多拼"
              className={`h-8 px-2.5 rounded-lg border text-xs font-medium inline-flex items-center gap-1 transition cursor-pointer whitespace-nowrap ${
                settings.cardRotate === 90
                  ? 'border-slate-900 bg-slate-900 text-white'
                  : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
              }`}
            >
              <RotateCw className="w-3.5 h-3.5" />
              <span>{settings.cardRotate === 90 ? '90°竖排' : '0°横排'}</span>
            </button>
          </div>

          <div className="flex items-center justify-between gap-2">
            <span className="text-slate-600">每台打印份数</span>
            <div className="inline-flex items-center border border-slate-200 rounded-lg overflow-hidden bg-white">
              <button
                type="button"
                onClick={() => onCopiesChange(Math.max(1, copies - 1))}
                className="w-7 h-7 flex items-center justify-center text-slate-600 hover:bg-slate-100 cursor-pointer"
                aria-label="减少份数"
              >
                <Minus className="w-3.5 h-3.5" />
              </button>
              <input
                type="number"
                min={1}
                max={20}
                value={copies}
                onChange={(e) =>
                  onCopiesChange(Math.max(1, Math.min(20, Number(e.target.value) || 1)))
                }
                className="w-11 h-7 text-center font-mono tabular-nums font-semibold text-slate-900 border-x border-slate-200 focus:outline-none"
              />
              <button
                type="button"
                onClick={() => onCopiesChange(Math.min(20, copies + 1))}
                className="w-7 h-7 flex items-center justify-center text-slate-600 hover:bg-slate-100 cursor-pointer"
                aria-label="增加份数"
              >
                <Plus className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-1.5 pt-0.5">
            <button
              type="button"
              onClick={() => applyQuickPreset('standard')}
              className="h-7 px-2 rounded-md border border-slate-200 bg-slate-50 hover:bg-slate-100 text-[11px] font-medium text-slate-700 cursor-pointer whitespace-nowrap"
            >
              标准拼版
            </button>
            <button
              type="button"
              onClick={() => applyQuickPreset('bleed_cut')}
              className="h-7 px-2 rounded-md border border-slate-200 bg-slate-50 hover:bg-slate-100 text-[11px] font-medium text-slate-700 cursor-pointer whitespace-nowrap"
            >
              2mm出血+裁切线
            </button>
            <button
              type="button"
              onClick={() => applyQuickPreset('compact')}
              className="h-7 px-2 rounded-md border border-slate-200 bg-slate-50 hover:bg-slate-100 text-[11px] font-medium text-slate-700 cursor-pointer whitespace-nowrap"
            >
              紧凑省纸拼版
            </button>
            <button
              type="button"
              onClick={() => applyQuickPreset('sticker_3x6')}
              className="h-7 px-2 rounded-md border border-slate-200 bg-slate-50 hover:bg-slate-100 text-[11px] font-medium text-slate-700 cursor-pointer whitespace-nowrap"
            >
              3×6 不干胶模切
            </button>
          </div>
        </div>

        {/* 2. 拼版网格、间距与页边距 */}
        <div className="p-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h4 className="font-semibold text-slate-900">排版网格与边距</h4>
            <div className="inline-flex bg-slate-100 p-0.5 rounded-md">
              <button
                type="button"
                onClick={() => onSettingsChange({ align: 'center' })}
                className={`px-2 py-0.5 rounded text-[11px] font-medium cursor-pointer whitespace-nowrap ${
                  settings.align === 'center'
                    ? 'bg-white text-slate-900 shadow-2xs'
                    : 'text-slate-600'
                }`}
              >
                居中
              </button>
              <button
                type="button"
                onClick={() => onSettingsChange({ align: 'top_left' })}
                className={`px-2 py-0.5 rounded text-[11px] font-medium cursor-pointer whitespace-nowrap ${
                  settings.align === 'top_left'
                    ? 'bg-white text-slate-900 shadow-2xs'
                    : 'text-slate-600'
                }`}
              >
                左上对齐
              </button>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <label className="space-y-1">
              <span className="text-[11px] text-slate-500">列数（0=自动 {layout.autoCols}）</span>
              <input
                type="number"
                min={0}
                max={10}
                value={settings.columns}
                onChange={(e) =>
                  onSettingsChange({
                    columns: Math.max(0, Math.min(10, Math.floor(Number(e.target.value) || 0)))
                  })
                }
                className="w-full h-7.5 px-2 rounded-lg border border-slate-200 font-mono tabular-nums text-xs text-slate-900 focus:outline-none focus:border-blue-600"
              />
            </label>
            <label className="space-y-1">
              <span className="text-[11px] text-slate-500">行数（0=自动 {layout.autoRows}）</span>
              <input
                type="number"
                min={0}
                max={20}
                value={settings.rows}
                onChange={(e) =>
                  onSettingsChange({
                    rows: Math.max(0, Math.min(20, Math.floor(Number(e.target.value) || 0)))
                  })
                }
                className="w-full h-7.5 px-2 rounded-lg border border-slate-200 font-mono tabular-nums text-xs text-slate-900 focus:outline-none focus:border-blue-600"
              />
            </label>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <label className="space-y-1">
              <span className="text-[11px] text-slate-500">水平间距 (mm)</span>
              <input
                type="number"
                step={0.5}
                min={0}
                max={30}
                value={settings.gapXMm}
                onChange={(e) =>
                  onSettingsChange({ gapXMm: clampMm(Number(e.target.value) || 0, 0, 30) })
                }
                className="w-full h-7.5 px-2 rounded-lg border border-slate-200 font-mono tabular-nums text-xs text-slate-900 focus:outline-none focus:border-blue-600"
              />
            </label>
            <label className="space-y-1">
              <span className="text-[11px] text-slate-500">垂直间距 (mm)</span>
              <input
                type="number"
                step={0.5}
                min={0}
                max={30}
                value={settings.gapYMm}
                onChange={(e) =>
                  onSettingsChange({ gapYMm: clampMm(Number(e.target.value) || 0, 0, 30) })
                }
                className="w-full h-7.5 px-2 rounded-lg border border-slate-200 font-mono tabular-nums text-xs text-slate-900 focus:outline-none focus:border-blue-600"
              />
            </label>
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <span className="text-[11px] text-slate-500">页边距 上 / 下 / 左 / 右 (mm)</span>
              <label className="inline-flex items-center gap-1 text-[11px] text-slate-600 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={lockMargins}
                  onChange={(e) => {
                    const checked = e.target.checked;
                    setLockMargins(checked);
                    if (checked) {
                      onSettingsChange({
                        marginBottomMm: settings.marginTopMm,
                        marginLeftMm: settings.marginTopMm,
                        marginRightMm: settings.marginTopMm
                      });
                    }
                  }}
                  className="accent-blue-600 cursor-pointer"
                />
                <span>四边同步</span>
              </label>
            </div>
            <div className="grid grid-cols-4 gap-1.5">
              {(
                [
                  ['marginTopMm', '上'],
                  ['marginBottomMm', '下'],
                  ['marginLeftMm', '左'],
                  ['marginRightMm', '右']
                ] as const
              ).map(([key, label]) => (
                <div key={key} className="relative">
                  <span className="absolute left-1.5 top-1/2 -translate-y-1/2 text-[10px] text-slate-400 pointer-events-none">
                    {label}
                  </span>
                  <input
                    type="number"
                    step={0.5}
                    min={0}
                    max={40}
                    value={settings[key]}
                    onChange={(e) => updateMargin(key, Number(e.target.value) || 0)}
                    className="w-full h-7.5 pl-5 pr-1 rounded-lg border border-slate-200 font-mono tabular-nums text-xs text-slate-900 focus:outline-none focus:border-blue-600"
                  />
                </div>
              ))}
            </div>
          </div>

          <div className="flex items-center justify-between gap-2 pt-0.5">
            <span className="text-slate-600">首页跳过前 N 格</span>
            <div className="inline-flex items-center gap-1.5">
              <input
                type="number"
                min={0}
                max={Math.max(0, layout.perPage - 1)}
                value={layout.effectiveSkipSlots}
                onChange={(e) =>
                  onSettingsChange({
                    skipStartSlots: Math.max(
                      0,
                      Math.min(layout.perPage - 1, Math.floor(Number(e.target.value) || 0))
                    )
                  })
                }
                className="w-14 h-7 px-2 text-center rounded-lg border border-slate-200 font-mono tabular-nums text-xs text-slate-900 focus:outline-none focus:border-blue-600"
              />
              {layout.effectiveSkipSlots > 0 && (
                <button
                  type="button"
                  onClick={() => onSettingsChange({ skipStartSlots: 0 })}
                  className="text-[11px] text-blue-600 hover:underline cursor-pointer"
                >
                  清零
                </button>
              )}
            </div>
          </div>
        </div>

        {/* 3. 出血位与裁切辅助线 */}
        <div className="p-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h4 className="font-semibold text-slate-900">出血与裁切线</h4>
            <span className="font-mono tabular-nums text-[11px] text-slate-500">
              {settings.bleedMm > 0 ? `+${settings.bleedMm.toFixed(1)}mm 外延` : '无出血'}
            </span>
          </div>

          <div className="flex items-center gap-2">
            <div className="inline-flex items-center border border-slate-200 rounded-lg overflow-hidden bg-white shrink-0">
              <button
                type="button"
                onClick={() =>
                  onSettingsChange({ bleedMm: clampMm(settings.bleedMm - 0.5, 0, 5) })
                }
                className="w-7 h-7 flex items-center justify-center text-slate-600 hover:bg-slate-100 cursor-pointer"
                aria-label="减小出血"
              >
                <Minus className="w-3.5 h-3.5" />
              </button>
              <input
                type="number"
                step={0.5}
                min={0}
                max={5}
                value={settings.bleedMm}
                onChange={(e) =>
                  onSettingsChange({ bleedMm: clampMm(Number(e.target.value) || 0, 0, 5) })
                }
                className="w-12 h-7 text-center font-mono tabular-nums font-semibold text-slate-900 border-x border-slate-200 focus:outline-none"
              />
              <button
                type="button"
                onClick={() =>
                  onSettingsChange({ bleedMm: clampMm(settings.bleedMm + 0.5, 0, 5) })
                }
                className="w-7 h-7 flex items-center justify-center text-slate-600 hover:bg-slate-100 cursor-pointer"
                aria-label="增大出血"
              >
                <Plus className="w-3.5 h-3.5" />
              </button>
            </div>

            <div className="flex items-center gap-1 flex-1 justify-end">
              {[0, 1, 2, 3].map((val) => (
                <button
                  key={val}
                  type="button"
                  onClick={() => {
                    const patch: Partial<A4OfficePrintSettings> = { bleedMm: val };
                    if (val > 0 && settings.gapXMm < val * 2) {
                      patch.gapXMm = Math.max(settings.gapXMm, val * 2 + 2);
                    }
                    if (val > 0 && settings.gapYMm < val * 2) {
                      patch.gapYMm = Math.max(settings.gapYMm, val * 2 + 2);
                    }
                    onSettingsChange(patch);
                  }}
                  className={`h-7 px-2 rounded-md font-mono text-[11px] font-medium border transition cursor-pointer ${
                    settings.bleedMm === val
                      ? 'border-slate-900 bg-slate-900 text-white'
                      : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  {val}mm
                </button>
              ))}
            </div>
          </div>

          {layout.bleedOverlapsGap && (
            <div className="px-2.5 py-2 rounded-lg bg-amber-50 border border-amber-200 text-[11px] text-amber-900 flex items-center justify-between gap-2">
              <span>出血位大于卡片间距的一半，相邻出血区会重叠。</span>
              <button
                type="button"
                onClick={() =>
                  onSettingsChange({
                    gapXMm: Math.max(settings.gapXMm, round1(settings.bleedMm * 2 + 2)),
                    gapYMm: Math.max(settings.gapYMm, round1(settings.bleedMm * 2 + 2))
                  })
                }
                className="px-2 py-0.5 rounded bg-amber-700 hover:bg-amber-800 text-white font-semibold shrink-0 cursor-pointer whitespace-nowrap"
              >
                自动调大间距
              </button>
            </div>
          )}

          <div className="grid grid-cols-3 gap-1 bg-slate-100 p-0.5 rounded-lg">
            {(
              [
                ['crop_marks', '四角裁切线'],
                ['dashed', '虚线边框'],
                ['none', '无辅助线']
              ] as [OfficeCutMarkStyle, string][]
            ).map(([mode, label]) => (
              <button
                key={mode}
                type="button"
                onClick={() => onSettingsChange({ cutMarkStyle: mode })}
                className={`py-1 rounded-md text-[11px] font-medium transition cursor-pointer whitespace-nowrap ${
                  settings.cutMarkStyle === mode
                    ? 'bg-white text-slate-900 shadow-2xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        {/* 4. 整页整体偏移校准 */}
        <div className="p-4 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <h4 className="font-semibold text-slate-900">整页整体偏移校准</h4>
            {(settings.offsetXMm !== 0 || settings.offsetYMm !== 0) && (
              <button
                type="button"
                onClick={() => onSettingsChange({ offsetXMm: 0, offsetYMm: 0 })}
                className="text-[11px] text-blue-600 hover:underline cursor-pointer whitespace-nowrap"
              >
                偏移归零
              </button>
            )}
          </div>

          <div className="flex items-center justify-between gap-2">
            <span className="text-slate-600 whitespace-nowrap">水平偏移 X (mm)</span>
            <div className="inline-flex items-center border border-slate-200 rounded-lg overflow-hidden bg-white">
              <button
                type="button"
                onClick={() =>
                  onSettingsChange({ offsetXMm: clampMm(settings.offsetXMm - 0.5, -25, 25) })
                }
                title="整体向左移动 0.5mm"
                className="w-7 h-7 flex items-center justify-center text-slate-600 hover:bg-slate-100 cursor-pointer"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
              </button>
              <input
                type="number"
                step={0.5}
                min={-25}
                max={25}
                value={settings.offsetXMm}
                onChange={(e) =>
                  onSettingsChange({ offsetXMm: clampMm(Number(e.target.value) || 0, -25, 25) })
                }
                className="w-14 h-7 text-center font-mono tabular-nums font-semibold text-slate-900 border-x border-slate-200 focus:outline-none"
              />
              <button
                type="button"
                onClick={() =>
                  onSettingsChange({ offsetXMm: clampMm(settings.offsetXMm + 0.5, -25, 25) })
                }
                title="整体向右移动 0.5mm"
                className="w-7 h-7 flex items-center justify-center text-slate-600 hover:bg-slate-100 cursor-pointer"
              >
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          <div className="flex items-center justify-between gap-2">
            <span className="text-slate-600 whitespace-nowrap">垂直偏移 Y (mm)</span>
            <div className="inline-flex items-center border border-slate-200 rounded-lg overflow-hidden bg-white">
              <button
                type="button"
                onClick={() =>
                  onSettingsChange({ offsetYMm: clampMm(settings.offsetYMm - 0.5, -25, 25) })
                }
                title="整体向上移动 0.5mm"
                className="w-7 h-7 flex items-center justify-center text-slate-600 hover:bg-slate-100 cursor-pointer"
              >
                <ArrowUp className="w-3.5 h-3.5" />
              </button>
              <input
                type="number"
                step={0.5}
                min={-25}
                max={25}
                value={settings.offsetYMm}
                onChange={(e) =>
                  onSettingsChange({ offsetYMm: clampMm(Number(e.target.value) || 0, -25, 25) })
                }
                className="w-14 h-7 text-center font-mono tabular-nums font-semibold text-slate-900 border-x border-slate-200 focus:outline-none"
              />
              <button
                type="button"
                onClick={() =>
                  onSettingsChange({ offsetYMm: clampMm(settings.offsetYMm + 0.5, -25, 25) })
                }
                title="整体向下移动 0.5mm"
                className="w-7 h-7 flex items-center justify-center text-slate-600 hover:bg-slate-100 cursor-pointer"
              >
                <ArrowDown className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          <p className="text-[11px] text-slate-500 leading-relaxed">
            用于修正激光/喷墨打印机进纸误差或对齐模切不干胶纸：正值向右/向下，负值向左/向上。
          </p>
        </div>
      </div>

      {/* 右侧：毫米级所见即所得多页拼版预览画布 */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden flex flex-col min-w-0">
        {/* 预览顶部工具栏 */}
        <div className="px-4 py-2.5 border-b border-slate-200 bg-slate-50/70 flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="flex flex-wrap items-center gap-1.5 text-slate-600 font-mono tabular-nums">
            <span className="font-sans font-semibold text-slate-900">
              {settings.paperSize} {settings.orientation === 'portrait' ? '纵向' : '横向'}
            </span>
            <span aria-hidden="true">·</span>
            <span>
              {layout.sheetWidthMm}×{layout.sheetHeightMm}mm
            </span>
            <span aria-hidden="true">·</span>
            <span>
              {layout.cols}列×{layout.rows}行 ({layout.perPage}张/页)
            </span>
            <span aria-hidden="true">·</span>
            <span>共 {expandedItems.length} 张 / {totalPages} 页</span>
          </div>

          <div className="flex items-center gap-2">
            {/* 页码切换 */}
            <div className="inline-flex items-center border border-slate-200 rounded-lg bg-white overflow-hidden">
              <button
                type="button"
                disabled={safePage <= 0}
                onClick={() => setCurrentPage((p) => Math.max(0, p - 1))}
                className="w-7 h-7 flex items-center justify-center text-slate-600 hover:bg-slate-100 disabled:opacity-40 cursor-pointer"
                aria-label="上一页"
              >
                <ChevronLeft className="w-3.5 h-3.5" />
              </button>
              <span className="px-2 font-mono tabular-nums text-[11px] font-semibold text-slate-800 whitespace-nowrap">
                {safePage + 1} / {totalPages} 页
              </span>
              <button
                type="button"
                disabled={safePage >= totalPages - 1}
                onClick={() => setCurrentPage((p) => Math.min(totalPages - 1, p + 1))}
                className="w-7 h-7 flex items-center justify-center text-slate-600 hover:bg-slate-100 disabled:opacity-40 cursor-pointer"
                aria-label="下一页"
              >
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            </div>

            {/* 缩放比例 */}
            <div className="inline-flex bg-slate-100 p-0.5 rounded-lg">
              {(
                [
                  ['fit', '适应'],
                  [0.75, '75%'],
                  [1, '100%'],
                  [1.25, '125%']
                ] as [ZoomOption, string][]
              ).map(([z, label]) => (
                <button
                  key={String(z)}
                  type="button"
                  onClick={() => setZoom(z)}
                  className={`px-2 py-0.5 rounded-md text-[11px] font-medium transition cursor-pointer whitespace-nowrap ${
                    zoom === z ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-600'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            {/* 参考线显隐 */}
            <button
              type="button"
              onClick={() => setShowGuides((v) => !v)}
              className={`h-7 px-2 rounded-lg border text-[11px] font-medium inline-flex items-center gap-1 transition cursor-pointer whitespace-nowrap ${
                showGuides
                  ? 'border-blue-200 bg-blue-50 text-blue-700'
                  : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
              }`}
            >
              {showGuides ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
              <span>参考线</span>
            </button>
          </div>
        </div>

        {/* 越界警告条 */}
        {layout.overflowsSheet && (
          <div className="px-4 py-2 bg-rose-50 border-b border-rose-200 text-xs text-rose-800 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 font-medium">
              <AlertTriangle className="w-3.5 h-3.5 text-rose-600 shrink-0" />
              <span>
                当前排版（含出血与整体偏移）已超出 {settings.paperSize} 纸张边界，打印时边缘会被裁剪。
              </span>
            </div>
            <button
              type="button"
              onClick={() => onSettingsChange({ columns: 0, rows: 0, offsetXMm: 0, offsetYMm: 0 })}
              className="px-2.5 py-1 rounded bg-rose-600 hover:bg-rose-700 text-white text-[11px] font-semibold cursor-pointer whitespace-nowrap"
            >
              自动适配纸张
            </button>
          </div>
        )}

        {/* 纸张画布舞台 */}
        <div className="bg-slate-200/75 p-5 overflow-auto flex justify-center items-start min-h-[540px] max-h-[640px]">
          <div
            className="relative shrink-0 select-none"
            style={{
              width: sheetPxW + rulerSize,
              height: sheetPxH + rulerSize
            }}
          >
            {/* 左上角单位标尺 */}
            <div
              className="absolute left-0 top-0 flex items-center justify-center text-[9px] font-mono text-slate-500 bg-slate-100 border-r border-b border-slate-300"
              style={{ width: rulerSize, height: rulerSize }}
            >
              mm
            </div>

            {/* 顶部水平标尺 */}
            <div
              className="absolute top-0 bg-slate-100 border-b border-slate-300 overflow-hidden"
              style={{ left: rulerSize, width: sheetPxW, height: rulerSize }}
            >
              {horizontalTicks.map((mm) => (
                <div
                  key={mm}
                  className="absolute top-0 bottom-0 border-l border-slate-300 text-[9px] font-mono tabular-nums text-slate-500 pl-0.5 leading-[18px]"
                  style={{ left: mm * pxPerMm }}
                >
                  {mm}
                </div>
              ))}
            </div>

            {/* 左侧垂直标尺 */}
            <div
              className="absolute left-0 bg-slate-100 border-r border-slate-300 overflow-hidden"
              style={{ top: rulerSize, width: rulerSize, height: sheetPxH }}
            >
              {verticalTicks.map((mm) => (
                <div
                  key={mm}
                  className="absolute left-0 right-0 border-t border-slate-300 text-[8px] font-mono tabular-nums text-slate-500 text-center leading-none pt-0.5"
                  style={{ top: mm * pxPerMm }}
                >
                  {mm}
                </div>
              ))}
            </div>

            {/* 真实比例办公纸张画布 */}
            <div
              className="absolute bg-white shadow-md border border-slate-300 overflow-hidden"
              style={{
                left: rulerSize,
                top: rulerSize,
                width: sheetPxW,
                height: sheetPxH
              }}
            >
              {/* 页边距参考框（仅预览显示，不打印） */}
              {showGuides && (
                <div
                  className="absolute pointer-events-none border border-dashed border-sky-400/70"
                  style={{
                    left: settings.marginLeftMm * pxPerMm,
                    top: settings.marginTopMm * pxPerMm,
                    width: layout.innerWidthMm * pxPerMm,
                    height: layout.innerHeightMm * pxPerMm
                  }}
                />
              )}

              {/* 网格中的所有标牌槽位 */}
              {layout.slots.map((slot) => {
                const globalIndex = pageStartIndex + slot.index;
                const isSkipped = safePage === 0 && slot.index < layout.effectiveSkipSlots;
                const badgeItem = paddedSlots[globalIndex] || null;
                const cellLeft = slot.xMm * pxPerMm;
                const cellTop = slot.yMm * pxPerMm;
                const cellW = layout.trimWidthMm * pxPerMm;
                const cellH = layout.trimHeightMm * pxPerMm;
                const cropGapPx = (bleedMm + 0.8) * pxPerMm;
                const cropLenPx = Math.max(4, 3.2 * pxPerMm);
                const cropFarPx = cropGapPx + cropLenPx;

                if (!badgeItem) {
                  return (
                    <button
                      key={slot.index}
                      type="button"
                      disabled={safePage !== 0}
                      onClick={() => {
                        if (safePage === 0) {
                          onSettingsChange({
                            skipStartSlots: isSkipped ? slot.index : slot.index
                          });
                        }
                      }}
                      title={
                        safePage === 0
                          ? `第 ${slot.row + 1} 行第 ${slot.col + 1} 列：点击设为首页起始打印格`
                          : `第 ${slot.row + 1} 行第 ${slot.col + 1} 列（空位）`
                      }
                      className={`absolute flex flex-col items-center justify-center text-center transition ${
                        isSkipped
                          ? 'bg-slate-100/90 border border-dashed border-slate-300 text-slate-400 hover:border-blue-400 hover:text-blue-600 cursor-pointer'
                          : safePage === 0
                            ? 'bg-slate-50/40 border border-dashed border-slate-200 text-slate-300 hover:border-blue-400 hover:text-blue-600 cursor-pointer'
                            : 'border border-dashed border-slate-200/70 text-slate-300 cursor-default'
                      }`}
                      style={{
                        left: cellLeft,
                        top: cellTop,
                        width: cellW,
                        height: cellH
                      }}
                    >
                      <span className="font-mono text-[9px] leading-tight">
                        {isSkipped ? `跳过 #${slot.index + 1}` : `#${slot.index + 1}`}
                      </span>
                    </button>
                  );
                }

                return (
                  <div
                    key={slot.index}
                    title={`${badgeItem.name}（第 ${slot.row + 1} 行第 ${slot.col + 1} 列，成品 ${layout.trimWidthMm}×${layout.trimHeightMm}mm${bleedMm > 0 ? `，出血 +${bleedMm}mm` : ''}）`}
                    className="absolute"
                    style={{
                      left: cellLeft,
                      top: cellTop,
                      width: cellW,
                      height: cellH
                    }}
                  >
                    {/* 出血渲染层 */}
                    <div
                      className="absolute overflow-hidden"
                      style={{
                        left: -bleedMm * pxPerMm,
                        top: -bleedMm * pxPerMm,
                        width: bleedBoxW * pxPerMm,
                        height: bleedBoxH * pxPerMm
                      }}
                    >
                      <div
                        style={{
                          width: artworkW * CARD_REF_PX_PER_MM,
                          height: artworkH * CARD_REF_PX_PER_MM,
                          transformOrigin: 'top left',
                          transform:
                            settings.cardRotate === 90
                              ? `translate(${artworkH * pxPerMm}px, 0px) rotate(90deg) scale(${artworkScale})`
                              : `scale(${artworkScale})`
                        }}
                      >
                        <PreviewBadgeArtwork
                          item={badgeItem}
                          styleMode={styleMode}
                          preset={activePreset}
                          bleedMm={bleedMm}
                        />
                      </div>
                    </div>

                    {/* 预览专用的出血外边界提示线（红虚线，实际打印不输出） */}
                    {showGuides && bleedMm > 0 && (
                      <div
                        className="absolute pointer-events-none border border-dashed border-rose-500/80 z-10"
                        style={{
                          left: -bleedMm * pxPerMm,
                          top: -bleedMm * pxPerMm,
                          width: bleedBoxW * pxPerMm,
                          height: bleedBoxH * pxPerMm
                        }}
                      />
                    )}

                    {/* 预览专用的成品裁切边界提示（有出血且未选虚线框时用淡蓝细线提示净尺寸） */}
                    {showGuides && bleedMm > 0 && settings.cutMarkStyle !== 'dashed' && (
                      <div className="absolute inset-0 pointer-events-none border border-sky-500/70 z-10" />
                    )}

                    {/* 实际打印会输出的虚线裁切边框 */}
                    {settings.cutMarkStyle === 'dashed' && (
                      <div className="absolute inset-0 pointer-events-none border border-dashed border-slate-500 z-20" />
                    )}

                    {/* 实际打印会输出的四角裁切标记 */}
                    {settings.cutMarkStyle === 'crop_marks' && (
                      <>
                        <span
                          className="absolute pointer-events-none bg-slate-700 z-20"
                          style={{ left: -cropFarPx, top: 0, width: cropLenPx, height: 1 }}
                        />
                        <span
                          className="absolute pointer-events-none bg-slate-700 z-20"
                          style={{ left: 0, top: -cropFarPx, width: 1, height: cropLenPx }}
                        />
                        <span
                          className="absolute pointer-events-none bg-slate-700 z-20"
                          style={{ right: -cropFarPx, top: 0, width: cropLenPx, height: 1 }}
                        />
                        <span
                          className="absolute pointer-events-none bg-slate-700 z-20"
                          style={{ right: 0, top: -cropFarPx, width: 1, height: cropLenPx }}
                        />
                        <span
                          className="absolute pointer-events-none bg-slate-700 z-20"
                          style={{ left: -cropFarPx, bottom: 0, width: cropLenPx, height: 1 }}
                        />
                        <span
                          className="absolute pointer-events-none bg-slate-700 z-20"
                          style={{ left: 0, bottom: -cropFarPx, width: 1, height: cropLenPx }}
                        />
                        <span
                          className="absolute pointer-events-none bg-slate-700 z-20"
                          style={{ right: -cropFarPx, bottom: 0, width: cropLenPx, height: 1 }}
                        />
                        <span
                          className="absolute pointer-events-none bg-slate-700 z-20"
                          style={{ right: 0, bottom: -cropFarPx, width: 1, height: cropLenPx }}
                        />
                      </>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        </div>

        {/* 底部精简图例与打印提醒 */}
        <div className="px-4 py-2 border-t border-slate-200 bg-slate-50/70 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500">
          <div className="flex flex-wrap items-center gap-2 font-mono tabular-nums">
            <span>
              原点 ({layout.originXMm.toFixed(1)}, {layout.originYMm.toFixed(1)})mm
            </span>
            <span aria-hidden="true">·</span>
            <span>
              偏移 X:{settings.offsetXMm > 0 ? '+' : ''}
              {settings.offsetXMm.toFixed(1)} Y:{settings.offsetYMm > 0 ? '+' : ''}
              {settings.offsetYMm.toFixed(1)}mm
            </span>
            {bleedMm > 0 && (
              <>
                <span aria-hidden="true">·</span>
                <span className="text-rose-700">红虚线=出血区(+{bleedMm.toFixed(1)}mm)</span>
              </>
            )}
          </div>
          <span className="text-slate-500">
            系统打印弹窗请设为「实际大小 100% / 无边距」以确保毫米级对齐
          </span>
        </div>
      </div>
    </div>
  );
};
