import QRCode from 'qrcode';
import { MedicalEquipment } from '../types';
import { getEquipmentValidityInfo } from './validityUtils';

export type BadgeStyleMode = 'caoliao_mint' | 'caoliao_official' | 'asset_thermal';
export type BadgePaperMode = 'a4_sheet' | 'thermal_roll' | 'niimbot_b32';
export type BuiltInBadgeSizePresetId = '50x25' | '50x30' | '60x40' | '70x40' | '70x50' | '80x50' | '90x60';
export type BadgeSizePresetId = BuiltInBadgeSizePresetId | (string & {});

export interface BadgeSizePreset {
  id: BadgeSizePresetId;
  label: string;
  widthMm: number;
  heightMm: number;
  desc: string;
  isCustom?: boolean;
  paperColor?: 'white' | 'yellow';
}

export const BADGE_SIZE_PRESETS: BadgeSizePreset[] = [
  { id: '50x25', label: '50×25mm', widthMm: 50, heightMm: 25, desc: 'P50*25-600 黄色热转印', paperColor: 'yellow' },
  { id: '50x30', label: '50×30mm', widthMm: 50, heightMm: 30, desc: '精臣小号标签', paperColor: 'white' },
  { id: '60x40', label: '60×40mm', widthMm: 60, heightMm: 40, desc: 'V60*40-320 白色 PVC', paperColor: 'white' },
  { id: '70x40', label: '70×40mm', widthMm: 70, heightMm: 40, desc: '精臣 B32 常用', paperColor: 'white' },
  { id: '70x50', label: '70×50mm', widthMm: 70, heightMm: 50, desc: '常规标识牌', paperColor: 'white' },
  { id: '80x50', label: '80×50mm', widthMm: 80, heightMm: 50, desc: '大号标签贴', paperColor: 'white' },
  { id: '90x60', label: '90×60mm', widthMm: 90, heightMm: 60, desc: '大型设备标牌', paperColor: 'white' }
];

const CUSTOM_SIZE_CACHE_KEY = 'medtech_custom_badge_sizes_v1';
let customBadgeSizesMemory: BadgeSizePreset[] = [];

export function loadCustomBadgeSizePresets(): BadgeSizePreset[] {
  if (customBadgeSizesMemory.length > 0) return customBadgeSizesMemory;
  try {
    const raw = localStorage.getItem(CUSTOM_SIZE_CACHE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        customBadgeSizesMemory = parsed
          .filter(
            (p) =>
              p &&
              typeof p.id === 'string' &&
              Number.isFinite(Number(p.widthMm)) &&
              Number.isFinite(Number(p.heightMm))
          )
          .map((p) => ({
            id: String(p.id),
            label: String(p.label || `${p.widthMm}×${p.heightMm}mm`),
            widthMm: Math.max(15, Math.min(200, Number(p.widthMm))),
            heightMm: Math.max(10, Math.min(200, Number(p.heightMm))),
            desc: String(p.desc || '自定义规格'),
            isCustom: true,
            paperColor: p.paperColor === 'yellow' ? 'yellow' : 'white'
          }));
        return customBadgeSizesMemory;
      }
    }
  } catch {
    // ignore storage errors
  }
  return customBadgeSizesMemory;
}

export function setCustomBadgeSizePresetsCache(list: BadgeSizePreset[]): void {
  customBadgeSizesMemory = list.map((p) => ({ ...p, isCustom: true }));
  try {
    localStorage.setItem(CUSTOM_SIZE_CACHE_KEY, JSON.stringify(customBadgeSizesMemory));
  } catch {
    // ignore storage errors
  }
}

export function getAllBadgeSizePresets(): BadgeSizePreset[] {
  const custom = loadCustomBadgeSizePresets();
  const seen = new Set(BADGE_SIZE_PRESETS.map((p) => p.id));
  const merged = [...BADGE_SIZE_PRESETS];
  for (const c of custom) {
    if (!seen.has(c.id)) {
      seen.add(c.id);
      merged.push(c);
    }
  }
  return merged;
}

export interface BadgePrintItem {
  id: string;
  name: string;
  model?: string;
  sn?: string;
  registrationNo?: string;
  department?: string;
  category?: string;
  assetNo?: string;
  internalNo?: string;
  enableDate?: string;
  codeId?: string;
  caoliaoUrl?: string;
  qrDataUrl?: string;
  officialImageUrl?: string;
  uploadedImageUrl?: string;
  isCertifiedOverdue?: boolean;
  overdueFilingNo?: string;
  overdueValidUntil?: string;
  /** 设备全量字段字典，供 B32 模板任意字段变量 {{fieldKey}} 动态替换 */
  rawFields?: Record<string, string>;
}

export interface BadgeCustomTemplateElement {
  id: string;
  type: 'graph' | 'line' | 'text' | 'qrCode';
  visible: boolean;
  x: number;
  y: number;
  width: number;
  height: number;
  rotate: 0 | 90 | 180 | 270;
  textTemplate?: string;
  fontSize?: number;
  fontFamily?: string;
  bold?: boolean;
  italic?: boolean;
  alignH?: 0 | 1 | 2;
  alignV?: 0 | 1 | 2;
  lineType?: 1 | 2;
  lineWidth?: number;
}

export interface BadgeCustomTemplateSpec {
  widthMm: number;
  heightMm: number;
  defaultFontFamily?: string;
  elements: BadgeCustomTemplateElement[];
  resolveText: (templateStr: string, item: BadgePrintItem) => string;
  resolveFontCss: (fontId?: string) => string;
}

export type SystemDriverPageSizeMode = 'driver_managed' | 'exact_css';

export type OfficePaperSizeId = 'A4' | 'A5' | 'B5' | 'Letter';
export type OfficeOrientation = 'portrait' | 'landscape';
export type OfficeCutMarkStyle = 'none' | 'dashed' | 'crop_marks';
export type OfficeGridAlign = 'center' | 'top_left';

export interface OfficePaperSpec {
  id: OfficePaperSizeId;
  label: string;
  widthMm: number;
  heightMm: number;
}

export const OFFICE_PAPER_SPECS: OfficePaperSpec[] = [
  { id: 'A4', label: 'A4 (210×297mm)', widthMm: 210, heightMm: 297 },
  { id: 'A5', label: 'A5 (148×210mm)', widthMm: 148, heightMm: 210 },
  { id: 'B5', label: 'B5 (176×250mm)', widthMm: 176, heightMm: 250 },
  { id: 'Letter', label: 'Letter (215.9×279.4mm)', widthMm: 215.9, heightMm: 279.4 }
];

export interface A4OfficePrintSettings {
  paperSize: OfficePaperSizeId;
  orientation: OfficeOrientation;
  marginTopMm: number;
  marginBottomMm: number;
  marginLeftMm: number;
  marginRightMm: number;
  gapXMm: number;
  gapYMm: number;
  /** 0 表示根据纸张与间距自动计算最大列数 */
  columns: number;
  /** 0 表示根据纸张与间距自动计算最大行数 */
  rows: number;
  align: OfficeGridAlign;
  cardRotate: 0 | 90;
  /** 出血位 (mm)，0~5mm，向成品四边外延底色与背景 */
  bleedMm: number;
  cutMarkStyle: OfficeCutMarkStyle;
  /** 整页水平偏移校准 (mm)，正值向右、负值向左 */
  offsetXMm: number;
  /** 整页垂直偏移校准 (mm)，正值向下、负值向上 */
  offsetYMm: number;
  /** 首页起始跳过格数（适配已撕掉前几张的半张不干胶贴纸） */
  skipStartSlots: number;
}

export const DEFAULT_A4_OFFICE_SETTINGS: A4OfficePrintSettings = {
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
  cardRotate: 0,
  bleedMm: 0,
  cutMarkStyle: 'crop_marks',
  offsetXMm: 0,
  offsetYMm: 0,
  skipStartSlots: 0
};

const OFFICE_SETTINGS_STORAGE_KEY = 'medtech_a4_office_print_settings_v1';

function clampNumber(val: unknown, min: number, max: number, fallback: number): number {
  const num = Number(val);
  if (!Number.isFinite(num)) return fallback;
  return Math.round(Math.max(min, Math.min(max, num)) * 10) / 10;
}

export function normalizeA4OfficeSettings(
  raw?: Partial<A4OfficePrintSettings> | null
): A4OfficePrintSettings {
  const s = raw || {};
  const validPapers: OfficePaperSizeId[] = ['A4', 'A5', 'B5', 'Letter'];
  const validCutMarks: OfficeCutMarkStyle[] = ['none', 'dashed', 'crop_marks'];
  return {
    paperSize: validPapers.includes(s.paperSize as OfficePaperSizeId)
      ? (s.paperSize as OfficePaperSizeId)
      : DEFAULT_A4_OFFICE_SETTINGS.paperSize,
    orientation: s.orientation === 'landscape' ? 'landscape' : 'portrait',
    marginTopMm: clampNumber(s.marginTopMm, 0, 40, DEFAULT_A4_OFFICE_SETTINGS.marginTopMm),
    marginBottomMm: clampNumber(s.marginBottomMm, 0, 40, DEFAULT_A4_OFFICE_SETTINGS.marginBottomMm),
    marginLeftMm: clampNumber(s.marginLeftMm, 0, 40, DEFAULT_A4_OFFICE_SETTINGS.marginLeftMm),
    marginRightMm: clampNumber(s.marginRightMm, 0, 40, DEFAULT_A4_OFFICE_SETTINGS.marginRightMm),
    gapXMm: clampNumber(s.gapXMm, 0, 30, DEFAULT_A4_OFFICE_SETTINGS.gapXMm),
    gapYMm: clampNumber(s.gapYMm, 0, 30, DEFAULT_A4_OFFICE_SETTINGS.gapYMm),
    columns: Math.max(0, Math.min(10, Math.floor(Number(s.columns) || 0))),
    rows: Math.max(0, Math.min(20, Math.floor(Number(s.rows) || 0))),
    align: s.align === 'top_left' ? 'top_left' : 'center',
    cardRotate: s.cardRotate === 90 ? 90 : 0,
    bleedMm: clampNumber(s.bleedMm, 0, 5, DEFAULT_A4_OFFICE_SETTINGS.bleedMm),
    cutMarkStyle: validCutMarks.includes(s.cutMarkStyle as OfficeCutMarkStyle)
      ? (s.cutMarkStyle as OfficeCutMarkStyle)
      : DEFAULT_A4_OFFICE_SETTINGS.cutMarkStyle,
    offsetXMm: clampNumber(s.offsetXMm, -25, 25, DEFAULT_A4_OFFICE_SETTINGS.offsetXMm),
    offsetYMm: clampNumber(s.offsetYMm, -25, 25, DEFAULT_A4_OFFICE_SETTINGS.offsetYMm),
    skipStartSlots: Math.max(0, Math.min(80, Math.floor(Number(s.skipStartSlots) || 0)))
  };
}

export function loadA4OfficePrintSettings(): A4OfficePrintSettings {
  try {
    const raw = localStorage.getItem(OFFICE_SETTINGS_STORAGE_KEY);
    if (raw) {
      return normalizeA4OfficeSettings(JSON.parse(raw));
    }
  } catch {
    // ignore storage errors
  }
  return { ...DEFAULT_A4_OFFICE_SETTINGS };
}

export function saveA4OfficePrintSettings(settings: A4OfficePrintSettings): void {
  try {
    localStorage.setItem(OFFICE_SETTINGS_STORAGE_KEY, JSON.stringify(settings));
  } catch {
    // ignore storage errors
  }
}

export interface OfficeImpositionSlot {
  index: number;
  row: number;
  col: number;
  xMm: number;
  yMm: number;
}

export interface OfficeImpositionLayout {
  sheetWidthMm: number;
  sheetHeightMm: number;
  innerWidthMm: number;
  innerHeightMm: number;
  trimWidthMm: number;
  trimHeightMm: number;
  cardBaseWidthMm: number;
  cardBaseHeightMm: number;
  bleedMm: number;
  cols: number;
  rows: number;
  autoCols: number;
  autoRows: number;
  perPage: number;
  gridWidthMm: number;
  gridHeightMm: number;
  baseOriginXMm: number;
  baseOriginYMm: number;
  originXMm: number;
  originYMm: number;
  overflowsSheet: boolean;
  bleedOverlapsGap: boolean;
  effectiveSkipSlots: number;
  slots: OfficeImpositionSlot[];
}

export function computeOfficeImpositionLayout(
  preset: BadgeSizePreset,
  rawSettings?: Partial<A4OfficePrintSettings> | null
): OfficeImpositionLayout {
  const s = normalizeA4OfficeSettings(rawSettings);
  const paper = OFFICE_PAPER_SPECS.find((p) => p.id === s.paperSize) || OFFICE_PAPER_SPECS[0];
  const sheetWidthMm = s.orientation === 'landscape' ? paper.heightMm : paper.widthMm;
  const sheetHeightMm = s.orientation === 'landscape' ? paper.widthMm : paper.heightMm;

  const innerWidthMm = Math.max(10, sheetWidthMm - s.marginLeftMm - s.marginRightMm);
  const innerHeightMm = Math.max(10, sheetHeightMm - s.marginTopMm - s.marginBottomMm);

  const cardBaseWidthMm = preset.widthMm;
  const cardBaseHeightMm = preset.heightMm;
  const trimWidthMm = s.cardRotate === 90 ? cardBaseHeightMm : cardBaseWidthMm;
  const trimHeightMm = s.cardRotate === 90 ? cardBaseWidthMm : cardBaseHeightMm;
  const bleedMm = s.bleedMm;

  const autoCols = Math.max(
    1,
    Math.floor((innerWidthMm - bleedMm * 2 + s.gapXMm + 0.05) / (trimWidthMm + s.gapXMm))
  );
  const autoRows = Math.max(
    1,
    Math.floor((innerHeightMm - bleedMm * 2 + s.gapYMm + 0.05) / (trimHeightMm + s.gapYMm))
  );

  const cols = s.columns > 0 ? s.columns : autoCols;
  const rows = s.rows > 0 ? s.rows : autoRows;
  const perPage = Math.max(1, cols * rows);

  const gridWidthMm = cols * trimWidthMm + Math.max(0, cols - 1) * s.gapXMm;
  const gridHeightMm = rows * trimHeightMm + Math.max(0, rows - 1) * s.gapYMm;

  const baseOriginXMm =
    s.align === 'center'
      ? s.marginLeftMm + (innerWidthMm - gridWidthMm) / 2
      : s.marginLeftMm + bleedMm;
  const baseOriginYMm =
    s.align === 'center'
      ? s.marginTopMm + (innerHeightMm - gridHeightMm) / 2
      : s.marginTopMm + bleedMm;

  const originXMm = Math.round((baseOriginXMm + s.offsetXMm) * 100) / 100;
  const originYMm = Math.round((baseOriginYMm + s.offsetYMm) * 100) / 100;

  const minX = originXMm - bleedMm;
  const minY = originYMm - bleedMm;
  const maxX = originXMm + gridWidthMm + bleedMm;
  const maxY = originYMm + gridHeightMm + bleedMm;

  const overflowsSheet =
    minX < -0.1 || minY < -0.1 || maxX > sheetWidthMm + 0.1 || maxY > sheetHeightMm + 0.1;

  const bleedOverlapsGap =
    bleedMm > 0 &&
    ((cols > 1 && s.gapXMm + 0.05 < bleedMm * 2) || (rows > 1 && s.gapYMm + 0.05 < bleedMm * 2));

  const effectiveSkipSlots = Math.min(perPage - 1, s.skipStartSlots);

  const slots: OfficeImpositionSlot[] = [];
  for (let r = 0; r < rows; r += 1) {
    for (let c = 0; c < cols; c += 1) {
      slots.push({
        index: r * cols + c,
        row: r,
        col: c,
        xMm: Math.round((originXMm + c * (trimWidthMm + s.gapXMm)) * 100) / 100,
        yMm: Math.round((originYMm + r * (trimHeightMm + s.gapYMm)) * 100) / 100
      });
    }
  }

  return {
    sheetWidthMm,
    sheetHeightMm,
    innerWidthMm,
    innerHeightMm,
    trimWidthMm,
    trimHeightMm,
    cardBaseWidthMm,
    cardBaseHeightMm,
    bleedMm,
    cols,
    rows,
    autoCols,
    autoRows,
    perPage,
    gridWidthMm,
    gridHeightMm,
    baseOriginXMm,
    baseOriginYMm,
    originXMm,
    originYMm,
    overflowsSheet,
    bleedOverlapsGap,
    effectiveSkipSlots,
    slots
  };
}

export interface BadgePrintOptions {
  styleMode: BadgeStyleMode;
  paperMode: BadgePaperMode;
  sizePreset: BadgeSizePresetId;
  copies?: number;
  showCutLines?: boolean;
  documentTitle?: string;
  customTemplate?: BadgeCustomTemplateSpec;
  offsetXMm?: number;
  offsetYMm?: number;
  rotate?: 0 | 90 | 180 | 270;
  /** 系统驱动打印时的页面尺寸策略：driver_managed 解锁浏览器纸张下拉框以匹配 Windows 驱动纸张；exact_css 强制 @page 尺寸 */
  pageSizeMode?: SystemDriverPageSizeMode;
  /** A4 办公打印的排版、出血、裁切线与整体偏移配置 */
  officeLayout?: Partial<A4OfficePrintSettings>;
}

export interface SystemDriverPrinterProfile {
  id: string;
  name: string;
  note?: string;
  sizePreset: BadgeSizePresetId;
  consumableId?: string;
  offsetXMm: number;
  offsetYMm: number;
  rotate: 0 | 90 | 180 | 270;
  copies: number;
  templateId?: string | null;
  pageSizeMode?: SystemDriverPageSizeMode;
  isCustom?: boolean;
}

const SYS_DRIVER_PRINTERS_KEY = 'medtech_sys_driver_printers_v1';
const SYS_DRIVER_ACTIVE_ID_KEY = 'medtech_sys_driver_active_id_v1';

export const DEFAULT_SYSTEM_DRIVER_PRINTERS: SystemDriverPrinterProfile[] = [
  {
    id: 'sys_b32_driver',
    name: '精臣 B32 (系统驱动)',
    note: '热转印 · 60×40mm PVC',
    sizePreset: '60x40',
    consumableId: 'v60x40_white',
    offsetXMm: 0,
    offsetYMm: 0,
    rotate: 0,
    copies: 1,
    templateId: null
  },
  {
    id: 'sys_thermal_driver',
    name: '精臣热敏机 K3/B21/B3S (系统驱动)',
    note: '热敏 · 50×30mm 间隙纸',
    sizePreset: '50x30',
    offsetXMm: 0,
    offsetYMm: 0,
    rotate: 0,
    copies: 1,
    templateId: null
  },
  {
    id: 'sys_generic_driver',
    name: '其他驱动标签机 (斑马/佳博/得力)',
    note: '通用标签驱动',
    sizePreset: '60x40',
    offsetXMm: 0,
    offsetYMm: 0,
    rotate: 0,
    copies: 1,
    templateId: null
  }
];

export function loadSystemDriverPrinters(): SystemDriverPrinterProfile[] {
  try {
    const raw = localStorage.getItem(SYS_DRIVER_PRINTERS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed) && parsed.length > 0) {
        return parsed.filter((p) => p && typeof p.id === 'string' && typeof p.name === 'string');
      }
    }
  } catch {
    // ignore storage errors
  }
  return DEFAULT_SYSTEM_DRIVER_PRINTERS.map((p) => ({ ...p }));
}

export function saveSystemDriverPrinters(list: SystemDriverPrinterProfile[]): void {
  try {
    localStorage.setItem(SYS_DRIVER_PRINTERS_KEY, JSON.stringify(list));
  } catch {
    // ignore storage errors
  }
}

export function loadActiveSystemDriverPrinterId(list: SystemDriverPrinterProfile[]): string {
  try {
    const saved = localStorage.getItem(SYS_DRIVER_ACTIVE_ID_KEY);
    if (saved && list.some((p) => p.id === saved)) return saved;
  } catch {
    // ignore
  }
  return list[0]?.id || DEFAULT_SYSTEM_DRIVER_PRINTERS[0].id;
}

export function saveActiveSystemDriverPrinterId(id: string): void {
  try {
    localStorage.setItem(SYS_DRIVER_ACTIVE_ID_KEY, id);
  } catch {
    // ignore
  }
}

export interface SavedBadgePrintPrefs {
  paperMode: BadgePaperMode;
  sizePreset: BadgeSizePresetId;
  showCutLines: boolean;
}

const PRINT_PREFS_STORAGE_KEY = 'medtech_badge_print_prefs_v1';

export function loadBadgePrintPrefs(): SavedBadgePrintPrefs {
  try {
    const raw = localStorage.getItem(PRINT_PREFS_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      const allSizeIds = getAllBadgeSizePresets().map((p) => p.id);
      const validPapers: BadgePaperMode[] = ['a4_sheet', 'thermal_roll', 'niimbot_b32'];
      const candidateSize = typeof parsed.sizePreset === 'string' ? parsed.sizePreset : '';
      return {
        paperMode: validPapers.includes(parsed.paperMode) ? parsed.paperMode : 'a4_sheet',
        sizePreset:
          allSizeIds.includes(candidateSize) || /^custom_/.test(candidateSize)
            ? candidateSize
            : '60x40',
        showCutLines: typeof parsed.showCutLines === 'boolean' ? parsed.showCutLines : true
      };
    }
  } catch {
    // ignore storage errors
  }
  return {
    paperMode: 'a4_sheet',
    sizePreset: '60x40',
    showCutLines: true
  };
}

export function saveBadgePrintPrefs(prefs: SavedBadgePrintPrefs): void {
  try {
    localStorage.setItem(PRINT_PREFS_STORAGE_KEY, JSON.stringify(prefs));
  } catch {
    // ignore storage errors
  }
}

export function getBadgeSizePreset(id: BadgeSizePresetId): BadgeSizePreset {
  const all = getAllBadgeSizePresets();
  const found = all.find((p) => p.id === id);
  if (found) return found;
  const dimMatch = String(id || '').match(/(\d+(?:\.\d+)?)\s*[xX*×]\s*(\d+(?:\.\d+)?)/);
  if (dimMatch) {
    const w = Math.max(15, Math.min(200, Number(dimMatch[1])));
    const h = Math.max(10, Math.min(200, Number(dimMatch[2])));
    if (Number.isFinite(w) && Number.isFinite(h)) {
      return { id, label: `${w}×${h}mm`, widthMm: w, heightMm: h, desc: '自定义规格', isCustom: true };
    }
  }
  return BADGE_SIZE_PRESETS.find((p) => p.id === '60x40') || BADGE_SIZE_PRESETS[0];
}

export function isNumericCaoliaoCodeId(codeId?: string | null): boolean {
  return /^\d{5,20}$/.test(String(codeId || '').trim());
}

export function buildBadgePrintItemFromEquipment(
  eq: MedicalEquipment,
  extras?: { qrDataUrl?: string; officialImageUrl?: string }
): BadgePrintItem {
  const vInfo = getEquipmentValidityInfo(eq);
  const isCertifiedOverdue = Boolean(vInfo.dualBadge && vInfo.isFilingActive && eq.overdueFiling);
  const displayName = eq.caoliaoProductName || eq.name;
  const displayCategory = eq.caoliaoCategory || eq.category || '医疗器械';
  const rawFields: Record<string, string> = {};

  // 自动收集设备对象上所有可打印的基础字段
  for (const [k, v] of Object.entries(eq as unknown as Record<string, unknown>)) {
    if (typeof v === 'string' && v.trim()) {
      rawFields[k] = v.trim();
    } else if (typeof v === 'number' && Number.isFinite(v)) {
      rawFields[k] = k === 'purchasePrice' ? `¥${v.toLocaleString('zh-CN')}元` : String(v);
    }
  }

  rawFields.id = eq.id || '';
  rawFields.name = displayName || '-';
  rawFields.equipmentName = eq.name || '-';
  rawFields.model = eq.model || '-';
  rawFields.sn = eq.sn || '-';
  rawFields.assetNo = eq.assetNo || eq.id || '-';
  rawFields.internalNo = eq.internalNo || '-';
  rawFields.department = eq.department || '-';
  rawFields.ownerDepartment = eq.ownerDepartment || eq.department || '-';
  rawFields.usageLocation = eq.usageLocation || eq.location || '-';
  rawFields.location = eq.location || eq.usageLocation || '-';
  rawFields.building = eq.building || '-';
  rawFields.floor = eq.floor || '-';
  rawFields.nursePhone = eq.nursePhone || '-';
  rawFields.manager = eq.manager || '-';
  rawFields.assetOwnership = eq.assetOwnership || '医院自有';
  rawFields.category = displayCategory;
  rawFields.level1Category = eq.level1Category || '-';
  rawFields.level2Category = eq.level2Category || '-';
  rawFields.registrationNo = eq.registrationNo || '未登记';
  rawFields.nonMedicalCertNo = eq.nonMedicalCertNo || '-';
  rawFields.specialTag = eq.specialTag || '-';
  rawFields.manufacturer = eq.manufacturer || '-';
  rawFields.supplier = eq.supplier || '-';
  rawFields.contractNo = eq.contractNo || '-';
  rawFields.purchasePrice =
    typeof eq.purchasePrice === 'number' && Number.isFinite(eq.purchasePrice)
      ? `¥${eq.purchasePrice.toLocaleString('zh-CN')}元`
      : '-';
  rawFields.purchaseDate = eq.purchaseDate || '-';
  rawFields.manufactureDate = eq.manufactureDate || '-';
  rawFields.enableDate = eq.enableDate || '-';
  rawFields.productValidity = eq.productValidity ? `${eq.productValidity}年` : '-';
  rawFields.warrantyUntil = eq.warrantyUntil || '-';
  rawFields.status = eq.status || '-';
  rawFields.calibration = eq.calibration || '-';
  rawFields.calibrationType = eq.calibrationType || '-';
  rawFields.calibrationUnit = eq.calibrationUnit || '-';
  rawFields.lastCalibrationDate = eq.lastCalibrationDate || '-';
  rawFields.nextCalibrationDate = eq.nextCalibrationDate || '-';
  rawFields.calibrationCertificateNo = eq.calibrationCertificateNo || '-';
  rawFields.lastMaintenanceDate = eq.lastMaintenanceDate || '-';
  rawFields.nextMaintenanceDate = eq.nextMaintenanceDate || '-';
  rawFields.codeId = eq.codeId || '-';
  rawFields.caoliaoCodeName = eq.caoliaoCodeName || '-';
  rawFields.overdueFilingNo = eq.overdueFiling?.filingNo || '-';
  rawFields.overdueValidUntil = eq.overdueFiling?.validUntil || '-';

  return {
    id: eq.id,
    name: displayName,
    model: eq.model,
    sn: eq.sn,
    registrationNo: eq.registrationNo,
    department: eq.department,
    category: displayCategory,
    assetNo: eq.assetNo || eq.id,
    internalNo: eq.internalNo,
    enableDate: eq.enableDate,
    codeId: eq.codeId,
    caoliaoUrl: eq.caoliaoUrl,
    qrDataUrl: extras?.qrDataUrl,
    officialImageUrl: extras?.officialImageUrl,
    uploadedImageUrl: eq.caoliaoLabelImageUrl,
    isCertifiedOverdue,
    overdueFilingNo: eq.overdueFiling?.filingNo,
    overdueValidUntil: eq.overdueFiling?.validUntil,
    rawFields
  };
}

function escapeHtml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

async function resolveQrDataUrl(item: BadgePrintItem): Promise<string> {
  if (item.qrDataUrl) return item.qrDataUrl;
  const numericId = isNumericCaoliaoCodeId(item.codeId) ? String(item.codeId).trim() : '';
  const payload =
    item.caoliaoUrl ||
    (numericId
      ? `https://cli.im/code/${numericId}`
      : `ID:${item.id}|SN:${item.sn || ''}|DEPT:${item.department || ''}`);
  try {
    return await QRCode.toDataURL(payload, {
      width: 400,
      margin: 1,
      errorCorrectionLevel: 'M',
      color: { dark: '#000000', light: '#FFFFFF' }
    });
  } catch {
    return '';
  }
}

function renderCardInnerHtml(
  item: BadgePrintItem,
  qrSrc: string,
  styleMode: BadgeStyleMode,
  preset: BadgeSizePreset,
  bleedMm = 0
): string {
  const numericId = isNumericCaoliaoCodeId(item.codeId) ? String(item.codeId).trim() : '';
  const hasRealCode = Boolean(numericId || (item.caoliaoUrl && /^https?:\/\//i.test(item.caoliaoUrl)));
  const imageSrc = item.officialImageUrl || item.uploadedImageUrl || '';
  const hasBleedClass = bleedMm > 0 ? ' has-bleed' : '';
  const bleedStyle = `--bleed:${bleedMm}mm;`;

  if (styleMode === 'caoliao_official' && imageSrc) {
    return `
      <div class="official-card${hasBleedClass}" style="${bleedStyle}">
        <img src="${escapeHtml(imageSrc)}" alt="${escapeHtml(item.name)}" />
      </div>
    `;
  }

  if (styleMode === 'asset_thermal') {
    const scale = preset.widthMm / 80;
    const innerThermal = `
      <div class="thermal-card ${item.isCertifiedOverdue ? 'certified' : ''}" style="--s:${scale.toFixed(3)}">
        <div class="thermal-head">
          <span class="hosp">五莲县人民医院 · 医学装备科</span>
          <span class="badge">${item.isCertifiedOverdue ? '超期准用合格' : '医疗设备标识卡'}</span>
        </div>
        ${
          item.isCertifiedOverdue && item.overdueFilingNo
            ? `<div class="overdue-bar">72h稳定性合格·备案:${escapeHtml(item.overdueFilingNo)} 至 ${escapeHtml(item.overdueValidUntil || '-')}</div>`
            : ''
        }
        <div class="thermal-body">
          <div class="thermal-qr">
            ${qrSrc ? `<img src="${qrSrc}" alt="QR" />` : ''}
            <div class="qr-cap">${hasRealCode ? '微信扫码报修' : '院内溯源码'}</div>
          </div>
          <div class="thermal-info">
            <div><b>设备名称：</b>${escapeHtml(item.name || '-')}</div>
            <div><b>资产编号：</b>${escapeHtml(item.assetNo || item.id)}</div>
            ${item.internalNo ? `<div><b>科内编号：</b>${escapeHtml(item.internalNo)}</div>` : ''}
            <div><b>规格型号：</b>${escapeHtml(item.model || '-')}</div>
            <div><b>使用科室：</b>${escapeHtml(item.department || '-')}</div>
            <div><b>出厂编号：</b>${escapeHtml(item.sn || '-')}</div>
          </div>
        </div>
        <div class="thermal-foot">
          <span>启用：${escapeHtml(item.enableDate || '-')}</span>
          <span>${numericId ? `code_id: ${escapeHtml(numericId)}` : '院内资产码'}</span>
        </div>
      </div>
    `;
    return bleedMm > 0
      ? `<div class="thermal-bleed-wrap" style="${bleedStyle}">${innerThermal}</div>`
      : innerThermal;
  }

  // Default: caoliao_mint (五莲县人民医院设备管理标识牌)
  const scale = preset.widthMm / 60;
  return `
    <div class="mint-card${hasBleedClass}" style="--s:${scale.toFixed(3)};${bleedStyle}">
      <div class="mint-head">
        <div class="emblem">
          <svg viewBox="0 0 40 40" xmlns="http://www.w3.org/2000/svg">
            <circle cx="20" cy="20" r="18" fill="none" stroke="#ffffff" stroke-width="1.6" opacity="0.9" />
            <rect x="17" y="10" width="6" height="20" rx="1" fill="#ffffff" />
            <rect x="10" y="17" width="20" height="6" rx="1" fill="#ffffff" />
          </svg>
        </div>
        <div class="head-text">
          <div class="head-title">五莲县人民医院设备管理标识</div>
          <div class="head-sub">类别：${escapeHtml(item.category || '医疗器械')}</div>
        </div>
      </div>
      <div class="mint-body">
        <div class="mint-info">
          <div><span>设备名称：</span><strong>${escapeHtml(item.name || '-')}</strong></div>
          <div><span>设备型号：</span><strong>${escapeHtml(item.model || '-')}</strong></div>
          <div><span>出厂编号：</span><strong>${escapeHtml(item.sn || '-')}</strong></div>
          <div><span>注册证编号：</span><strong>${escapeHtml(item.registrationNo || '未登记')}</strong></div>
          <div><span>使用科室：</span><strong>${escapeHtml(item.department || '-')}</strong></div>
        </div>
        <div class="mint-qr">
          ${qrSrc ? `<img src="${qrSrc}" alt="QR" />` : ''}
        </div>
      </div>
    </div>
  `;
}

function renderOfficeCropMarksHtml(bleedMm: number): string {
  const offset = Math.round((bleedMm + 0.8) * 100) / 100;
  const len = 3.2;
  const far = Math.round((offset + len) * 100) / 100;
  return `
    <span class="crop-mark" style="left:-${far}mm;top:0;width:${len}mm;border-top:0.22mm solid #334155;"></span>
    <span class="crop-mark" style="left:0;top:-${far}mm;height:${len}mm;border-left:0.22mm solid #334155;"></span>
    <span class="crop-mark" style="right:-${far}mm;top:0;width:${len}mm;border-top:0.22mm solid #334155;"></span>
    <span class="crop-mark" style="right:0;top:-${far}mm;height:${len}mm;border-left:0.22mm solid #334155;"></span>
    <span class="crop-mark" style="left:-${far}mm;bottom:0;width:${len}mm;border-top:0.22mm solid #334155;"></span>
    <span class="crop-mark" style="left:0;bottom:-${far}mm;height:${len}mm;border-left:0.22mm solid #334155;"></span>
    <span class="crop-mark" style="right:-${far}mm;bottom:0;width:${len}mm;border-top:0.22mm solid #334155;"></span>
    <span class="crop-mark" style="right:0;bottom:-${far}mm;height:${len}mm;border-left:0.22mm solid #334155;"></span>
  `;
}

function waitForImages(doc: Document, timeoutMs = 2000): Promise<void> {
  const imgs = Array.from(doc.querySelectorAll('img'));
  if (imgs.length === 0) return Promise.resolve();

  return new Promise((resolve) => {
    let remaining = imgs.length;
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      resolve();
    };
    const timer = window.setTimeout(finish, timeoutMs);

    const onOneDone = () => {
      remaining -= 1;
      if (remaining <= 0) {
        window.clearTimeout(timer);
        finish();
      }
    };

    for (const img of imgs) {
      if (img.complete && img.naturalWidth > 0) {
        onOneDone();
      } else {
        img.addEventListener('load', onOneDone, { once: true });
        img.addEventListener('error', onOneDone, { once: true });
      }
    }
  });
}

let sharedPrintIframe: HTMLIFrameElement | null = null;

function renderCustomTemplateCardHtml(
  item: BadgePrintItem,
  qrSrc: string,
  spec: BadgeCustomTemplateSpec
): string {
  const parts: string[] = [];

  for (const el of spec.elements) {
    if (!el.visible) continue;
    const x = Number(el.x) || 0;
    const y = Number(el.y) || 0;
    const w = Math.max(0.5, Number(el.width) || 1);
    const h = Math.max(0.25, Number(el.height) || 1);
    const elRotate = el.rotate ? `transform:rotate(${el.rotate}deg);` : '';

    if (el.type === 'graph') {
      const lw = el.lineWidth || 0.35;
      parts.push(
        `<div style="position:absolute;left:${x}mm;top:${y}mm;width:${w}mm;height:${h}mm;border:${lw}mm solid #000;${elRotate}"></div>`
      );
    } else if (el.type === 'line') {
      const borderStyle = el.lineType === 2 ? 'dashed' : 'solid';
      const lw = Math.max(0.25, h);
      parts.push(
        `<div style="position:absolute;left:${x}mm;top:${y}mm;width:${w}mm;height:0;border-top:${lw}mm ${borderStyle} #000;${elRotate}"></div>`
      );
    } else if (el.type === 'qrCode') {
      if (qrSrc) {
        parts.push(
          `<img src="${qrSrc}" alt="QR" style="position:absolute;left:${x}mm;top:${y}mm;width:${w}mm;height:${h}mm;display:block;object-fit:contain;image-rendering:pixelated;${elRotate}" />`
        );
      }
    } else if (el.type === 'text') {
      const resolved = spec.resolveText(el.textTemplate || '', item).trim();
      if (!resolved) continue;
      const fontSizeMm = Math.max(1.4, Number(el.fontSize) || 2.4);
      const fontCss = spec.resolveFontCss(el.fontFamily || spec.defaultFontFamily);
      const justify = el.alignH === 1 ? 'center' : el.alignH === 2 ? 'flex-end' : 'flex-start';
      const align = el.alignV === 0 ? 'flex-start' : el.alignV === 2 ? 'flex-end' : 'center';
      const weight = el.bold ? 700 : 400;
      const style = el.italic ? 'italic' : 'normal';
      parts.push(
        `<div class="tpl-text" style="position:absolute;left:${x}mm;top:${y}mm;width:${w}mm;height:${h}mm;display:flex;align-items:${align};justify-content:${justify};overflow:hidden;font-family:${escapeHtml(fontCss)};font-size:${fontSizeMm}mm;font-weight:${weight};font-style:${style};line-height:1.1;color:#000;${elRotate}"><span class="tpl-text-inner" style="white-space:nowrap;display:inline-block;transform-origin:${el.alignH === 1 ? 'center' : el.alignH === 2 ? 'right' : 'left'} center;">${escapeHtml(resolved)}</span></div>`
      );
    }
  }

  return `
    <div class="badge-slot">
      <div class="thermal-stage">
        <div class="tpl-canvas">${parts.join('')}</div>
      </div>
    </div>
  `;
}

export async function printEquipmentBadges(
  items: BadgePrintItem[],
  options: BadgePrintOptions
): Promise<void> {
  if (!items || items.length === 0) return;

  const preset = getBadgeSizePreset(options.sizePreset);
  const copies = Math.max(1, Math.min(20, Math.floor(options.copies || 1)));
  const isThermalRoll = options.paperMode === 'thermal_roll';
  const showCutLines = options.showCutLines !== false;
  const offsetXMm = isThermalRoll && Number.isFinite(Number(options.offsetXMm)) ? Number(options.offsetXMm) : 0;
  const offsetYMm = isThermalRoll && Number.isFinite(Number(options.offsetYMm)) ? Number(options.offsetYMm) : 0;
  const rotate = isThermalRoll && (options.rotate === 90 || options.rotate === 180 || options.rotate === 270) ? options.rotate : 0;
  const isQuarterTurn = rotate === 90 || rotate === 270;
  const slotW = isThermalRoll && isQuarterTurn ? preset.heightMm : preset.widthMm;
  const slotH = isThermalRoll && isQuarterTurn ? preset.widthMm : preset.heightMm;

  const stageTransform = !isThermalRoll
    ? 'none'
    : rotate === 90
      ? `translate(${preset.heightMm + offsetXMm}mm, ${offsetYMm}mm) rotate(90deg)`
      : rotate === 180
        ? `translate(${preset.widthMm + offsetXMm}mm, ${preset.heightMm + offsetYMm}mm) rotate(180deg)`
        : rotate === 270
          ? `translate(${offsetXMm}mm, ${preset.widthMm + offsetYMm}mm) rotate(270deg)`
          : offsetXMm !== 0 || offsetYMm !== 0
            ? `translate(${offsetXMm}mm, ${offsetYMm}mm)`
            : 'none';

  // Ensure every badge has a crisp QR code before writing HTML
  const resolvedQrs = await Promise.all(items.map((item) => resolveQrDataUrl(item)));

  const useCustomTemplate = Boolean(
    isThermalRoll && options.customTemplate && options.styleMode !== 'caoliao_official'
  );

  // Office sheet imposition configuration (A4 / A5 / B5 / Letter)
  const officeSettings = normalizeA4OfficeSettings({
    ...(options.officeLayout || {}),
    ...(options.officeLayout?.cutMarkStyle === undefined
      ? { cutMarkStyle: showCutLines ? 'crop_marks' : 'none' }
      : {})
  });
  const officeLayout = computeOfficeImpositionLayout(preset, officeSettings);

  let bodyContentHtml = '';
  let pageCss = '';
  let iframeW = `${slotW}mm`;
  let iframeH = `${slotH}mm`;

  if (isThermalRoll) {
    const expandedCards: string[] = [];
    for (let i = 0; i < items.length; i += 1) {
      let html: string;
      if (useCustomTemplate && options.customTemplate) {
        html = renderCustomTemplateCardHtml(items[i], resolvedQrs[i], options.customTemplate);
      } else {
        const inner = renderCardInnerHtml(items[i], resolvedQrs[i], options.styleMode, preset, 0);
        html = `<div class="badge-slot"><div class="thermal-stage">${inner}</div></div>`;
      }
      for (let c = 0; c < copies; c += 1) {
        expandedCards.push(html);
      }
    }
    bodyContentHtml = `<div class="sheet">${expandedCards.join('')}</div>`;
    const pageSizeMode: SystemDriverPageSizeMode = options.pageSizeMode || 'driver_managed';
    pageCss =
      pageSizeMode === 'exact_css'
        ? `@page { size: ${slotW}mm ${slotH}mm; margin: 0; }`
        : `@page { margin: 0; }`;
  } else {
    // A4 / Office sheet exact multi-page imposition with bleed, crop marks & global offset
    const bleed = officeLayout.bleedMm;
    const expandedEntries: { item: BadgePrintItem; qr: string }[] = [];
    for (let i = 0; i < items.length; i += 1) {
      for (let c = 0; c < copies; c += 1) {
        expandedEntries.push({ item: items[i], qr: resolvedQrs[i] });
      }
    }

    const paddedSlots: ({ item: BadgePrintItem; qr: string } | null)[] = [
      ...Array.from({ length: officeLayout.effectiveSkipSlots }, () => null),
      ...expandedEntries
    ];

    const totalPages = Math.max(1, Math.ceil(paddedSlots.length / officeLayout.perPage));
    const pageHtmlList: string[] = [];
    const artworkW = officeLayout.cardBaseWidthMm + bleed * 2;
    const artworkH = officeLayout.cardBaseHeightMm + bleed * 2;
    const bleedBoxW = officeLayout.trimWidthMm + bleed * 2;
    const bleedBoxH = officeLayout.trimHeightMm + bleed * 2;
    const rotatedArtworkTransform =
      officeSettings.cardRotate === 90
        ? `transform-origin: top left; transform: translate(${artworkH}mm, 0) rotate(90deg);`
        : '';

    for (let p = 0; p < totalPages; p += 1) {
      const startIdx = p * officeLayout.perPage;
      const cellParts: string[] = [];
      for (let sIdx = 0; sIdx < officeLayout.slots.length; sIdx += 1) {
        const entry = paddedSlots[startIdx + sIdx];
        if (!entry) continue;
        const slot = officeLayout.slots[sIdx];
        const cardInner = renderCardInnerHtml(
          entry.item,
          entry.qr,
          options.styleMode,
          preset,
          bleed
        );
        const marksHtml =
          officeSettings.cutMarkStyle === 'crop_marks'
            ? renderOfficeCropMarksHtml(bleed)
            : officeSettings.cutMarkStyle === 'dashed'
              ? '<div class="office-trim-dashed"></div>'
              : '';

        cellParts.push(`
          <div class="office-cell" style="left:${slot.xMm}mm;top:${slot.yMm}mm;width:${officeLayout.trimWidthMm}mm;height:${officeLayout.trimHeightMm}mm;">
            <div class="office-bleed-box" style="left:-${bleed}mm;top:-${bleed}mm;width:${bleedBoxW}mm;height:${bleedBoxH}mm;">
              <div class="office-card-stage" style="width:${artworkW}mm;height:${artworkH}mm;${rotatedArtworkTransform}">
                ${cardInner}
              </div>
            </div>
            ${marksHtml}
          </div>
        `);
      }

      pageHtmlList.push(`<div class="office-page">${cellParts.join('')}</div>`);
    }

    bodyContentHtml = pageHtmlList.join('');
    pageCss = `@page { size: ${officeLayout.sheetWidthMm}mm ${officeLayout.sheetHeightMm}mm; margin: 0; }`;
    iframeW = `${officeLayout.sheetWidthMm}mm`;
    iframeH = `${officeLayout.sheetHeightMm}mm`;
  }

  const htmlDoc = `<!DOCTYPE html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8" />
  <title>${escapeHtml(options.documentTitle || '五莲县人民医院设备管理标识牌打印')}</title>
  <style>
    ${pageCss}
    * {
      box-sizing: border-box;
      -webkit-print-color-adjust: exact !important;
      print-color-adjust: exact !important;
    }
    html, body {
      margin: 0;
      padding: 0;
      background: #ffffff;
      color: #0f172a;
      font-family: "PingFang SC", "Microsoft YaHei", "Hiragino Sans GB", system-ui, sans-serif;
      ${isThermalRoll ? `width: ${slotW}mm;` : `width: ${officeLayout.sheetWidthMm}mm;`}
    }
    .sheet {
      display: block;
      width: ${slotW}mm;
    }
    .office-page {
      position: relative;
      width: ${officeLayout.sheetWidthMm}mm;
      height: calc(${officeLayout.sheetHeightMm}mm - 0.25mm);
      background: #ffffff;
      overflow: hidden;
      page-break-after: always;
      break-after: page;
      page-break-inside: avoid;
      break-inside: avoid;
    }
    .office-page:last-child {
      page-break-after: auto;
      break-after: auto;
    }
    .office-cell {
      position: absolute;
    }
    .office-bleed-box {
      position: absolute;
      overflow: hidden;
    }
    .office-card-stage {
      position: relative;
    }
    .office-trim-dashed {
      position: absolute;
      inset: 0;
      border: 0.22mm dashed #94a3b8;
      pointer-events: none;
      z-index: 6;
    }
    .crop-mark {
      position: absolute;
      display: block;
      pointer-events: none;
      z-index: 6;
    }
    .badge-slot {
      width: ${slotW}mm;
      height: calc(${slotH}mm - 0.25mm);
      position: relative;
      page-break-after: always;
      break-after: page;
      page-break-inside: avoid;
      break-inside: avoid;
      overflow: hidden;
    }
    .badge-slot:last-child {
      page-break-after: auto;
      break-after: auto;
    }
    .thermal-stage {
      width: ${preset.widthMm}mm;
      height: ${preset.heightMm}mm;
      position: relative;
      transform-origin: top left;
      transform: ${stageTransform};
    }
    .tpl-canvas {
      position: relative;
      width: 100%;
      height: 100%;
      background: #ffffff;
      overflow: hidden;
    }

    /* Official / Uploaded full-bleed image badge */
    .official-card {
      width: 100%;
      height: 100%;
      border: ${isThermalRoll ? 'none' : '0.25mm solid #cbd5e1'};
      border-radius: ${isThermalRoll ? '0' : '1.5mm'};
      overflow: hidden;
      background: #ffffff;
      display: flex;
      align-items: center;
      justify-content: center;
    }
    .official-card.has-bleed {
      border: none;
      border-radius: 0;
    }
    .official-card img {
      width: 100%;
      height: 100%;
      object-fit: contain;
      display: block;
    }
    .official-card.has-bleed img {
      object-fit: cover;
    }

    /* Mint Hospital Standard Badge */
    .mint-card {
      --bleed: 0mm;
      width: 100%;
      height: 100%;
      border: ${isThermalRoll ? '0.25mm solid #94a3b8' : '0.35mm solid #64748b'};
      border-radius: ${isThermalRoll ? '1.2mm' : '2mm'};
      overflow: hidden;
      display: flex;
      flex-direction: column;
      background: #ffffff;
    }
    .mint-card.has-bleed {
      border: none;
      border-radius: 0;
    }
    .mint-head {
      height: calc(12.2mm * var(--s) + var(--bleed));
      background: #ffffff;
      padding: calc(1.4mm * var(--s) + var(--bleed)) calc(2.4mm * var(--s) + var(--bleed)) calc(1.4mm * var(--s)) calc(2.4mm * var(--s) + var(--bleed));
      display: flex;
      align-items: center;
      gap: calc(2mm * var(--s));
      border-bottom: 0.25mm solid #e2e8f0;
      flex-shrink: 0;
    }
    .emblem {
      width: calc(7.4mm * var(--s));
      height: calc(7.4mm * var(--s));
      border-radius: 50%;
      background: #047857;
      display: flex;
      align-items: center;
      justify-content: center;
      flex-shrink: 0;
      padding: calc(0.6mm * var(--s));
    }
    .emblem svg {
      width: 100%;
      height: 100%;
      display: block;
    }
    .head-text {
      min-width: 0;
      flex: 1;
    }
    .head-title {
      font-size: calc(8.6pt * var(--s));
      font-weight: 800;
      line-height: 1.15;
      color: #0f172a;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .head-sub {
      font-size: calc(6pt * var(--s));
      color: #334155;
      margin-top: calc(0.45mm * var(--s));
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .mint-body {
      flex: 1;
      background: #8BC7B8;
      padding: calc(1.8mm * var(--s)) calc(2.4mm * var(--s) + var(--bleed)) calc(1.8mm * var(--s) + var(--bleed)) calc(2.4mm * var(--s) + var(--bleed));
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: calc(2mm * var(--s));
      min-height: 0;
    }
    .mint-info {
      flex: 1;
      min-width: 0;
      font-size: calc(6.1pt * var(--s));
      line-height: 1.46;
      color: #0f172a;
    }
    .mint-info div {
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .mint-info span {
      color: #1e293b;
      font-weight: 500;
    }
    .mint-info strong {
      font-weight: 700;
    }
    .mint-qr {
      width: calc(19.5mm * var(--s));
      height: calc(19.5mm * var(--s));
      background: #ffffff;
      border-radius: calc(1.4mm * var(--s));
      padding: calc(1mm * var(--s));
      flex-shrink: 0;
      display: flex;
      align-items: center;
      justify-content: center;
    }
    .mint-qr img {
      width: 100%;
      height: 100%;
      display: block;
      object-fit: contain;
    }

    /* High-Contrast Monochrome Thermal Badge */
    .thermal-bleed-wrap {
      width: 100%;
      height: 100%;
      padding: var(--bleed);
      background: #ffffff;
    }
    .thermal-card {
      width: 100%;
      height: 100%;
      border: 0.55mm solid #0f172a;
      border-radius: 1.8mm;
      padding: calc(2.2mm * var(--s));
      display: flex;
      flex-direction: column;
      justify-content: space-between;
      background: #ffffff;
    }
    .thermal-card.certified {
      border-color: #065f46;
    }
    .thermal-head {
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 1.5mm;
      border-bottom: 0.4mm solid #0f172a;
      padding-bottom: calc(1.1mm * var(--s));
      margin-bottom: calc(1.4mm * var(--s));
    }
    .thermal-head .hosp {
      font-size: calc(8pt * var(--s));
      font-weight: 800;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .thermal-head .badge {
      font-size: calc(6pt * var(--s));
      font-weight: 700;
      background: #0f172a;
      color: #ffffff;
      padding: calc(0.4mm * var(--s)) calc(1.4mm * var(--s));
      border-radius: 0.8mm;
      white-space: nowrap;
      flex-shrink: 0;
    }
    .thermal-card.certified .badge {
      background: #065f46;
    }
    .overdue-bar {
      background: #ecfdf5;
      border: 0.25mm solid #10b981;
      color: #064e3b;
      font-size: calc(5.6pt * var(--s));
      font-weight: 700;
      padding: calc(0.6mm * var(--s)) calc(1.2mm * var(--s));
      border-radius: 0.8mm;
      margin-bottom: calc(1.2mm * var(--s));
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .thermal-body {
      display: flex;
      gap: calc(2.2mm * var(--s));
      align-items: center;
      flex: 1;
      min-height: 0;
    }
    .thermal-qr {
      width: calc(21mm * var(--s));
      text-align: center;
      flex-shrink: 0;
      border: 0.25mm solid #cbd5e1;
      border-radius: 1mm;
      padding: calc(1mm * var(--s));
    }
    .thermal-qr img {
      width: calc(18mm * var(--s));
      height: calc(18mm * var(--s));
      display: block;
      margin: 0 auto;
    }
    .qr-cap {
      font-size: calc(5.4pt * var(--s));
      font-weight: 700;
      margin-top: calc(0.45mm * var(--s));
    }
    .thermal-info {
      flex: 1;
      min-width: 0;
      font-size: calc(6.5pt * var(--s));
      line-height: 1.4;
    }
    .thermal-info div {
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .thermal-foot {
      margin-top: calc(1.2mm * var(--s));
      padding-top: calc(0.9mm * var(--s));
      border-top: 0.25mm dashed #94a3b8;
      font-size: calc(5.6pt * var(--s));
      color: #475569;
      display: flex;
      justify-content: space-between;
      gap: 2mm;
    }
  </style>
</head>
<body>
  ${bodyContentHtml}
</body>
</html>`;

  if (!sharedPrintIframe || !document.body.contains(sharedPrintIframe)) {
    const iframe = document.createElement('iframe');
    iframe.setAttribute('aria-hidden', 'true');
    iframe.style.position = 'fixed';
    iframe.style.left = '-10000px';
    iframe.style.top = '0';
    iframe.style.border = '0';
    iframe.style.opacity = '0';
    iframe.style.pointerEvents = 'none';
    document.body.appendChild(iframe);
    sharedPrintIframe = iframe;
  }
  sharedPrintIframe.style.width = iframeW;
  sharedPrintIframe.style.height = iframeH;

  const win = sharedPrintIframe.contentWindow;
  const doc = win?.document;
  if (!win || !doc) return;

  doc.open();
  doc.write(htmlDoc);
  doc.close();

  await waitForImages(doc, 2200);

  // 对自定义模板中的超长文字执行等比缩放，确保与画布所见即所得一致且不截断
  if (useCustomTemplate) {
    const textBoxes = Array.from(doc.querySelectorAll('.tpl-text')) as HTMLElement[];
    for (const box of textBoxes) {
      const inner = box.querySelector('.tpl-text-inner') as HTMLElement | null;
      if (!inner) continue;
      const boxW = box.clientWidth;
      const innerW = inner.scrollWidth;
      if (boxW > 0 && innerW > boxW + 1) {
        const ratio = Math.max(0.45, (boxW - 1) / innerW);
        inner.style.transform = `scale(${ratio.toFixed(3)})`;
      }
    }
  }

  await new Promise((r) => window.setTimeout(r, 80));

  win.focus();
  win.print();
}
