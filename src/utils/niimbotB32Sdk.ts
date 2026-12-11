/**
 * 精臣 (NIIMBOT) PC 端 Web SDK V4.0.6 客户端与 B32 (300dpi 热转印) 医院标识牌排版引擎
 * 通信目标：本机精臣打印服务 jcPrinterSdk.exe (默认 ws://127.0.0.1:37989)
 */

import {
  BadgePrintItem,
  BadgeSizePresetId,
  BadgeStyleMode,
  getBadgeSizePreset,
  isNumericCaoliaoCodeId,
  setCustomBadgeSizePresetsCache
} from './badgePrintEngine';
import { cloneDefaultB32PersistentConfig } from './defaultBadgePrintConfig';

export const NIIMBOT_DEFAULT_WS_URL = 'ws://127.0.0.1:37989';
export const NIIMBOT_B32_DPI_SCALE = 11.81; // 300dpi = 11.81 dots/mm (V4.0.6 Section 3.8)
export const NIIMBOT_203_DPI_SCALE = 8; // 203dpi = 8 dots/mm
export const NIIMBOT_B32_MAX_PRINT_WIDTH_MM = 72;

export type NiimbotPrinterModelId =
  | 'B32'
  | 'M2'
  | 'B50'
  | 'B11'
  | 'B3S'
  | 'B21'
  | 'K3'
  | 'B4'
  | 'B18'
  | 'D110'
  | 'CUSTOM_NIIMBOT';

export interface NiimbotPrinterProfile {
  id: NiimbotPrinterModelId;
  name: string;
  shortLabel: string;
  dpi: 203 | 300;
  dpiScale: number;
  maxWidthMm: number;
  printMode: NiimbotPrintMode; // 1: 热敏, 2: 热转印
  printModeLabel: string;
  minDensity: number;
  maxDensity: number;
  defaultDensity: number;
  supportsWifi?: boolean;
  allowManualPrintMode?: boolean;
}

/**
 * 严格对齐精臣 PC 端 Web SDK V4.0.6 官方规范（startJob 浓度区间与热敏/热转印模式）
 */
export const NIIMBOT_PRINTER_MODELS: NiimbotPrinterProfile[] = [
  {
    id: 'B32',
    name: '精臣 B32 / Z401 / B32R (300dpi 热转印 · 最大72mm)',
    shortLabel: '精臣 B32/Z401',
    dpi: 300,
    dpiScale: 11.81,
    maxWidthMm: 72,
    printMode: 2,
    printModeLabel: '热转印',
    minDensity: 1,
    maxDensity: 15,
    defaultDensity: 13
  },
  {
    id: 'M2',
    name: '精臣 M2 / M3 (300dpi 热转印 · 最大48mm)',
    shortLabel: '精臣 M2/M3',
    dpi: 300,
    dpiScale: 11.81,
    maxWidthMm: 48,
    printMode: 2,
    printModeLabel: '热转印',
    minDensity: 1,
    maxDensity: 5,
    defaultDensity: 3
  },
  {
    id: 'B50',
    name: '精臣 B50 / B50W (203dpi 热转印 · 最大48mm)',
    shortLabel: '精臣 B50/B50W',
    dpi: 203,
    dpiScale: 8,
    maxWidthMm: 48,
    printMode: 2,
    printModeLabel: '热转印',
    minDensity: 1,
    maxDensity: 15,
    defaultDensity: 8
  },
  {
    id: 'B11',
    name: '精臣 B11 (203dpi 热敏 · 最大48mm)',
    shortLabel: '精臣 B11',
    dpi: 203,
    dpiScale: 8,
    maxWidthMm: 48,
    printMode: 1,
    printModeLabel: '热敏',
    minDensity: 1,
    maxDensity: 15,
    defaultDensity: 8
  },
  {
    id: 'B3S',
    name: '精臣 B3S / B3S_P / B31 (203dpi 热敏 · 最大72mm)',
    shortLabel: '精臣 B3S/B31',
    dpi: 203,
    dpiScale: 8,
    maxWidthMm: 72,
    printMode: 1,
    printModeLabel: '热敏',
    minDensity: 1,
    maxDensity: 5,
    defaultDensity: 3
  },
  {
    id: 'B21',
    name: '精臣 B21 / B21Pro / B21S / B1 / B203 (203dpi 热敏 · 最大48mm)',
    shortLabel: '精臣 B21/B1',
    dpi: 203,
    dpiScale: 8,
    maxWidthMm: 48,
    printMode: 1,
    printModeLabel: '热敏',
    minDensity: 1,
    maxDensity: 5,
    defaultDensity: 3
  },
  {
    id: 'K3',
    name: '精臣 K3 / K3W / K2 (203dpi 热敏 · 最大80mm · 支持WiFi)',
    shortLabel: '精臣 K3/K3W',
    dpi: 203,
    dpiScale: 8,
    maxWidthMm: 80,
    printMode: 1,
    printModeLabel: '热敏',
    minDensity: 1,
    maxDensity: 5,
    defaultDensity: 3,
    supportsWifi: true
  },
  {
    id: 'B4',
    name: '精臣 B4 (203dpi 热敏 · 最大104mm)',
    shortLabel: '精臣 B4',
    dpi: 203,
    dpiScale: 8,
    maxWidthMm: 104,
    printMode: 1,
    printModeLabel: '热敏',
    minDensity: 1,
    maxDensity: 5,
    defaultDensity: 3
  },
  {
    id: 'B18',
    name: '精臣 B18 (203dpi 热转印 · 最大15mm)',
    shortLabel: '精臣 B18',
    dpi: 203,
    dpiScale: 8,
    maxWidthMm: 15,
    printMode: 2,
    printModeLabel: '热转印',
    minDensity: 1,
    maxDensity: 3,
    defaultDensity: 2
  },
  {
    id: 'D110',
    name: '精臣 D110 / D11 / D101 / B16 (203dpi 热敏 · 最大15mm)',
    shortLabel: '精臣 D110/D11',
    dpi: 203,
    dpiScale: 8,
    maxWidthMm: 15,
    printMode: 1,
    printModeLabel: '热敏',
    minDensity: 1,
    maxDensity: 3,
    defaultDensity: 2
  },
  {
    id: 'CUSTOM_NIIMBOT',
    name: '其他精臣型号 (手动指定热敏/热转印)',
    shortLabel: '其他精臣机型',
    dpi: 203,
    dpiScale: 8,
    maxWidthMm: 80,
    printMode: 1,
    printModeLabel: '自定义',
    minDensity: 1,
    maxDensity: 15,
    defaultDensity: 3,
    allowManualPrintMode: true
  }
];

export function getNiimbotPrinterProfile(modelId?: NiimbotPrinterModelId | string): NiimbotPrinterProfile {
  return (
    NIIMBOT_PRINTER_MODELS.find((m) => m.id === modelId) ||
    NIIMBOT_PRINTER_MODELS[0]
  );
}

export function inferNiimbotModelFromPrinterName(printerName: string): NiimbotPrinterModelId | null {
  const upper = String(printerName || '').toUpperCase();
  if (!upper) return null;
  if (upper.includes('B32') || upper.includes('Z401')) return 'B32';
  if (upper.includes('M2') || upper.includes('M3')) return 'M2';
  if (upper.includes('B50')) return 'B50';
  if (upper.includes('B11')) return 'B11';
  if (upper.includes('B3S') || upper.includes('B31')) return 'B3S';
  if (upper.includes('K3') || upper.includes('K2')) return 'K3';
  if (upper.startsWith('B4-') || upper.startsWith('B4_') || upper.includes('B4_')) return 'B4';
  if (upper.includes('B21') || upper.includes('B203') || upper.startsWith('B1-') || upper.startsWith('B1_')) return 'B21';
  if (upper.includes('B18')) return 'B18';
  if (upper.includes('D110') || upper.includes('D101') || upper.includes('D11') || upper.includes('B16')) return 'D110';
  return null;
}

export type NiimbotPaperType = 1 | 2 | 3 | 4 | 5 | 6 | 10;
export type NiimbotPrintMode = 1 | 2; // 1: 热敏, 2: 热转印
export type NiimbotRotate = 0 | 90 | 180 | 270;
export type NiimbotRenderMode = 'vector' | 'image';

export const NIIMBOT_PAPER_TYPE_OPTIONS: { value: NiimbotPaperType; label: string }[] = [
  { value: 1, label: '间隙纸' },
  { value: 2, label: '黑标纸' },
  { value: 3, label: '连续纸' },
  { value: 4, label: '定孔纸' },
  { value: 5, label: '透明纸' },
  { value: 6, label: '标牌' },
  { value: 10, label: '黑标间隙纸' }
];

export const NIIMBOT_ROTATE_OPTIONS: { value: NiimbotRotate; label: string }[] = [
  { value: 0, label: '0° 横向' },
  { value: 90, label: '90° 旋转' },
  { value: 180, label: '180° 倒置' },
  { value: 270, label: '270° 旋转' }
];

/** V4.0.6 第六章错误码中文映射 */
export const NIIMBOT_ERROR_MAP: Record<number, string> = {
  0: '成功',
  [-1]: '指令执行失败',
  [-2]: '打印机忙碌中，请稍后重试',
  [-3]: '打印机参数不受支持，请核对所选打印机型号、打印模式（热敏/热转印）与浓度范围',
  1: '打印机盒盖已打开，请合上上盖',
  2: '打印机缺纸，请装入标签纸',
  3: '打印机电量不足，请连接电源或充电',
  4: '打印机电池异常',
  5: '打印已手动停止',
  6: '打印数据异常',
  7: '打印头温度过高，请稍等冷却后重试',
  8: '走纸异常，请检查标签纸安装与纸张类型',
  9: '打印机正在执行其他打印任务',
  10: '未检测到打印头',
  11: '环境温度过低',
  12: '打印头松动，请重新压紧上盖',
  13: '未检测到碳带，请确认热转印碳带已正确安装',
  14: '耗材不匹配，请检查碳带与标签纸型号',
  15: '碳带已用完，请更换新碳带',
  16: '不支持当前所选纸张类型',
  17: '设置纸张类型失败',
  18: '设置打印模式失败，请确认所选机型与热敏/热转印模式匹配',
  19: '设置打印浓度失败，请核对当前机型支持的浓度范围',
  20: '写入 RFID 失败',
  21: '边距参数错误',
  22: '打印机通信超时，请检查 USB 连接线',
  23: '打印机已断开连接，请重新连接',
  24: '画板参数设置错误',
  25: '旋转角度参数错误',
  26: '排版 JSON 参数错误',
  27: '出纸异常，请检查标签纸定位',
  28: '请核对所选纸张类型与纸卷是否一致',
  29: '碳带与打印模式不匹配，请切换为热转印或热敏对应机型',
  30: '打印浓度不支持，请调整至当前机型允许的浓度范围',
  31: '不支持当前打印模式（请确认热敏/热转印机型选择是否正确）',
  32: '标签材质设置异常，请重新设置',
  33: '不支持该标签材质，请更换或重新设置',
  34: '不支持 RFID 写入',
  50: '未识别的标签耗材',
  51: '未识别的碳带与标签耗材',
  52: '打印机固件接收数据超时',
  53: '非专用色带，请更换适配色带',
  58: '非正品耗材（标签与色带均未识别）',
  59: '非正品色带（色带未识别）',
  60: '耗材已超出使用限制',
  61: '色带已超出使用限制',
  62: '非正品标签（标签未识别）',
  63: '标签已超出使用限制',
  255: '打印服务未知异常'
};

export function formatNiimbotError(errorCode: number, fallbackInfo?: string): string {
  const infoText = typeof fallbackInfo === 'string' ? fallbackInfo.trim() : '';
  const lowerInfo = infoText.toLowerCase();
  if (lowerInfo.includes('setprintmode')) {
    return `设置打印模式失败：当前连接的打印机不支持所选热敏/热转印模式，请核对上方「打印机型号」与已连接的 USB 设备是否一致 (${infoText})`;
  }
  if (lowerInfo.includes('setprintdensity')) {
    return `设置打印浓度失败：当前浓度超出该打印机支持范围 (${infoText})`;
  }
  if (lowerInfo.includes('setprintlabeltype')) {
    return `设置纸张类型失败：该打印机不支持当前纸张类型 (${infoText})`;
  }
  if (errorCode in NIIMBOT_ERROR_MAP) {
    if (errorCode === -1 && infoText) {
      return `${NIIMBOT_ERROR_MAP[errorCode]}：${infoText} (错误码 ${errorCode})`;
    }
    return `${NIIMBOT_ERROR_MAP[errorCode]} (错误码 ${errorCode})`;
  }
  return infoText
    ? `打印异常: ${infoText} (错误码 ${errorCode})`
    : `打印异常 (错误码 ${errorCode})`;
}

export interface NiimbotConsumablePreset {
  id: string;
  code: string;
  material: string;
  paperTypeLabel: string;
  sizePreset: BadgeSizePresetId;
  widthMm: number;
  heightMm: number;
  paperType: NiimbotPaperType;
  printMode: NiimbotPrintMode;
  defaultDensity: number;
  paperColor: 'white' | 'yellow';
  isCustom?: boolean;
}

export const NIIMBOT_CONSUMABLE_PRESETS: NiimbotConsumablePreset[] = [
  {
    id: 'v60x40_white',
    code: 'V60*40-320 白色',
    material: '白色 PVC',
    paperTypeLabel: '间隙纸',
    sizePreset: '60x40',
    widthMm: 60,
    heightMm: 40,
    paperType: 1,
    printMode: 2,
    defaultDensity: 13,
    paperColor: 'white'
  },
  {
    id: 'p50x25_yellow',
    code: 'P50*25-600 黄色',
    material: '黄色热转印纸',
    paperTypeLabel: '间隙纸',
    sizePreset: '50x25',
    widthMm: 50,
    heightMm: 25,
    paperType: 1,
    printMode: 2,
    defaultDensity: 10,
    paperColor: 'yellow'
  }
];

export interface NiimbotSizeCalibration {
  offsetXMm: number;
  offsetYMm: number;
  density: number;
  paperType: NiimbotPaperType;
  rotate: NiimbotRotate;
}

export interface NiimbotB32Settings {
  printerModel: NiimbotPrinterModelId; // 默认 B32，支持精臣全系列型号切换
  density: number; // 浓度（按所选机型自动限定范围）
  paperType: NiimbotPaperType; // 默认 1 (间隙纸)
  printMode: NiimbotPrintMode; // 1: 热敏, 2: 热转印
  rotate: NiimbotRotate; // 默认 0
  renderMode: NiimbotRenderMode; // 默认 'vector'
  offsetXMm: number; // 打印水平偏移校准 (mm), -10 ~ +10
  offsetYMm: number; // 打印垂直偏移校准 (mm), -10 ~ +10
  consumableId?: string;
  calibrationBySize?: Record<string, NiimbotSizeCalibration>;
  modelByPrinterName?: Record<string, NiimbotPrinterModelId>;
  wsUrl: string;
}

const B32_PREFS_STORAGE_KEY = 'medtech_niimbot_b32_prefs_v1';

export const DEFAULT_NIIMBOT_B32_SETTINGS: NiimbotB32Settings = {
  printerModel: 'B32',
  density: 13,
  paperType: 1,
  printMode: 2,
  rotate: 0,
  renderMode: 'vector',
  offsetXMm: 0,
  offsetYMm: 0,
  consumableId: 'v60x40_white',
  calibrationBySize: {},
  modelByPrinterName: {},
  wsUrl: NIIMBOT_DEFAULT_WS_URL
};

function clampOffsetMm(raw: unknown): number {
  const n = Number(raw);
  if (!Number.isFinite(n)) return 0;
  return Math.round(Math.max(-10, Math.min(10, n)) * 10) / 10;
}

export function loadNiimbotB32Settings(): NiimbotB32Settings {
  try {
    const raw = localStorage.getItem(B32_PREFS_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      const validPaperTypes: NiimbotPaperType[] = [1, 2, 3, 4, 5, 6, 10];
      const validRotates: NiimbotRotate[] = [0, 90, 180, 270];
      const profile = getNiimbotPrinterProfile(parsed.printerModel);
      const density = Number(parsed.density);
      const parsedPrintMode: NiimbotPrintMode =
        parsed.printMode === 1 || parsed.printMode === 2 ? parsed.printMode : profile.printMode;
      return {
        printerModel: profile.id,
        density: Number.isFinite(density)
          ? Math.max(profile.minDensity, Math.min(profile.maxDensity, Math.round(density)))
          : profile.defaultDensity,
        paperType: validPaperTypes.includes(parsed.paperType) ? parsed.paperType : 1,
        printMode: profile.allowManualPrintMode ? parsedPrintMode : profile.printMode,
        rotate: validRotates.includes(parsed.rotate) ? parsed.rotate : 0,
        renderMode: parsed.renderMode === 'image' ? 'image' : 'vector',
        offsetXMm: clampOffsetMm(parsed.offsetXMm),
        offsetYMm: clampOffsetMm(parsed.offsetYMm),
        consumableId: typeof parsed.consumableId === 'string' ? parsed.consumableId : 'v60x40_white',
        calibrationBySize:
          parsed.calibrationBySize && typeof parsed.calibrationBySize === 'object'
            ? parsed.calibrationBySize
            : {},
        modelByPrinterName:
          parsed.modelByPrinterName && typeof parsed.modelByPrinterName === 'object'
            ? parsed.modelByPrinterName
            : {},
        wsUrl: typeof parsed.wsUrl === 'string' && parsed.wsUrl.startsWith('ws')
          ? parsed.wsUrl
          : NIIMBOT_DEFAULT_WS_URL
      };
    }
  } catch {
    // ignore storage errors
  }
  return { ...DEFAULT_NIIMBOT_B32_SETTINGS };
}

export function saveNiimbotB32Settings(settings: NiimbotB32Settings): void {
  try {
    localStorage.setItem(B32_PREFS_STORAGE_KEY, JSON.stringify(settings));
  } catch {
    // ignore storage errors
  }
}

export type B32FontFamilyId =
  | 'default'
  | 'Microsoft YaHei'
  | 'SimHei'
  | 'SimSun'
  | 'KaiTi'
  | 'FangSong'
  | 'Arial'
  | 'Consolas';

export const B32_FONT_OPTIONS: { id: B32FontFamilyId; label: string; css: string }[] = [
  { id: 'default', label: '精臣默认 (矢量)', css: '"Microsoft YaHei", "PingFang SC", sans-serif' },
  { id: 'Microsoft YaHei', label: '微软雅黑', css: '"Microsoft YaHei", "PingFang SC", "Noto Sans SC", sans-serif' },
  { id: 'SimHei', label: '黑体', css: '"SimHei", "Heiti SC", "STHeiti", sans-serif' },
  { id: 'SimSun', label: '宋体', css: '"SimSun", "Songti SC", "STSong", serif' },
  { id: 'KaiTi', label: '楷体', css: '"KaiTi", "Kaiti SC", "STKaiti", serif' },
  { id: 'FangSong', label: '仿宋', css: '"FangSong", "STFangsong", serif' },
  { id: 'Arial', label: 'Arial 英文', css: 'Arial, Helvetica, sans-serif' },
  { id: 'Consolas', label: '等宽数字', css: 'Consolas, "Courier New", monospace' }
];

export function getB32FontCss(fontFamily?: B32FontFamilyId): string {
  const found = B32_FONT_OPTIONS.find((f) => f.id === fontFamily);
  return found ? found.css : B32_FONT_OPTIONS[0].css;
}

export type B32TemplateElementType = 'text' | 'qrCode' | 'line' | 'graph';

export interface B32TemplateElement {
  id: string;
  label: string;
  type: B32TemplateElementType;
  visible: boolean;
  x: number; // mm
  y: number; // mm
  width: number; // mm
  height: number; // mm
  rotate: NiimbotRotate;
  textTemplate?: string;
  fontFamily?: B32FontFamilyId;
  fontSize?: number; // mm
  bold?: boolean;
  italic?: boolean;
  alignH?: 0 | 1 | 2;
  alignV?: 0 | 1 | 2;
  lineWidth?: number; // mm
  lineType?: 1 | 2; // 1: 实线, 2: 虚线
  graphType?: 1 | 2 | 3 | 4; // 3: 矩形
  custom?: boolean;
}

export interface B32LabelTemplate {
  sizePreset: BadgeSizePresetId;
  widthMm: number;
  heightMm: number;
  paperColor: 'white' | 'yellow';
  defaultFontFamily?: B32FontFamilyId;
  elements: B32TemplateElement[];
}

export interface SavedB32TemplateRecord {
  id: string;
  name: string;
  sizePreset: BadgeSizePresetId;
  widthMm: number;
  heightMm: number;
  paperColor: 'white' | 'yellow';
  paperType: NiimbotPaperType;
  defaultDensity?: number;
  template: B32LabelTemplate;
  updatedAt: string;
}

export interface B32PersistentConfig {
  savedTemplates: SavedB32TemplateRecord[];
  customPaperPresets: NiimbotConsumablePreset[];
  activeTemplateBySize: Record<string, string>;
  updatedAt?: string;
}

export interface B32TemplateVariableDef {
  token: string;
  key: string;
  label: string;
  group: '基础标识' | '科室位置' | '分类资质' | '厂家采购' | '计量运维' | '终端硬件';
  prefix: string;
}

export const B32_TEMPLATE_VARIABLES: B32TemplateVariableDef[] = [
  // 基础标识
  { token: '{{name}}', key: 'name', label: '设备名称', group: '基础标识', prefix: '名称：' },
  { token: '{{model}}', key: 'model', label: '规格型号', group: '基础标识', prefix: '型号：' },
  { token: '{{sn}}', key: 'sn', label: '出厂编号', group: '基础标识', prefix: '编号：' },
  { token: '{{assetNo}}', key: 'assetNo', label: '资产编号', group: '基础标识', prefix: '资产：' },
  { token: '{{internalNo}}', key: 'internalNo', label: '科内编号', group: '基础标识', prefix: '科内号：' },
  { token: '{{id}}', key: 'id', label: '系统ID', group: '基础标识', prefix: 'ID：' },
  { token: '{{codeId}}', key: 'codeId', label: '活码编号', group: '基础标识', prefix: '活码：' },
  { token: '{{assetOwnership}}', key: 'assetOwnership', label: '资产归属', group: '基础标识', prefix: '归属：' },
  // 科室位置
  { token: '{{department}}', key: 'department', label: '使用科室', group: '科室位置', prefix: '科室：' },
  { token: '{{ownerDepartment}}', key: 'ownerDepartment', label: '产权科室', group: '科室位置', prefix: '产权：' },
  { token: '{{usageLocation}}', key: 'usageLocation', label: '使用场所', group: '科室位置', prefix: '场所：' },
  { token: '{{location}}', key: 'location', label: '存放位置', group: '科室位置', prefix: '位置：' },
  { token: '{{building}}', key: 'building', label: '所在楼宇', group: '科室位置', prefix: '楼宇：' },
  { token: '{{floor}}', key: 'floor', label: '所在楼层', group: '科室位置', prefix: '楼层：' },
  { token: '{{nursePhone}}', key: 'nursePhone', label: '科室电话', group: '科室位置', prefix: '电话：' },
  { token: '{{manager}}', key: 'manager', label: '责任人', group: '科室位置', prefix: '责任人：' },
  // 分类资质
  { token: '{{category}}', key: 'category', label: '设备类别', group: '分类资质', prefix: '类别：' },
  { token: '{{level1Category}}', key: 'level1Category', label: '一级分类', group: '分类资质', prefix: '一类：' },
  { token: '{{level2Category}}', key: 'level2Category', label: '二级分类', group: '分类资质', prefix: '二类：' },
  { token: '{{registrationNo}}', key: 'registrationNo', label: '注册证号', group: '分类资质', prefix: '注册证：' },
  { token: '{{nonMedicalCertNo}}', key: 'nonMedicalCertNo', label: '非医凭证号', group: '分类资质', prefix: '凭证：' },
  { token: '{{specialTag}}', key: 'specialTag', label: '特殊标签', group: '分类资质', prefix: '标签：' },
  // 厂家采购
  { token: '{{manufacturer}}', key: 'manufacturer', label: '生产厂家', group: '厂家采购', prefix: '厂家：' },
  { token: '{{supplier}}', key: 'supplier', label: '供应商', group: '厂家采购', prefix: '供商：' },
  { token: '{{contractNo}}', key: 'contractNo', label: '合同编号', group: '厂家采购', prefix: '合同：' },
  { token: '{{purchasePrice}}', key: 'purchasePrice', label: '购入价格', group: '厂家采购', prefix: '原值：' },
  { token: '{{purchaseDate}}', key: 'purchaseDate', label: '购入日期', group: '厂家采购', prefix: '购入：' },
  { token: '{{manufactureDate}}', key: 'manufactureDate', label: '出厂日期', group: '厂家采购', prefix: '出厂：' },
  { token: '{{enableDate}}', key: 'enableDate', label: '投用日期', group: '厂家采购', prefix: '启用：' },
  { token: '{{productValidity}}', key: 'productValidity', label: '使用年限', group: '厂家采购', prefix: '年限：' },
  { token: '{{warrantyUntil}}', key: 'warrantyUntil', label: '保修到期', group: '厂家采购', prefix: '保修至：' },
  // 计量运维
  { token: '{{status}}', key: 'status', label: '运行状态', group: '计量运维', prefix: '状态：' },
  { token: '{{calibrationType}}', key: 'calibrationType', label: '计量类型', group: '计量运维', prefix: '计量：' },
  { token: '{{lastCalibrationDate}}', key: 'lastCalibrationDate', label: '上次校准', group: '计量运维', prefix: '上次检定：' },
  { token: '{{nextCalibrationDate}}', key: 'nextCalibrationDate', label: '下次校准', group: '计量运维', prefix: '检定到期：' },
  { token: '{{calibrationCertificateNo}}', key: 'calibrationCertificateNo', label: '计量证号', group: '计量运维', prefix: '计量证：' },
  { token: '{{nextMaintenanceDate}}', key: 'nextMaintenanceDate', label: '下次维保', group: '计量运维', prefix: '维保到期：' },
  { token: '{{overdueOrCode}}', key: 'overdueOrCode', label: '活码/超期备案', group: '计量运维', prefix: '' },
  { token: '{{overdueValidUntil}}', key: 'overdueValidUntil', label: '准用截止日', group: '计量运维', prefix: '准用至：' },
  { token: '{{scanHint}}', key: 'scanHint', label: '扫码提示', group: '计量运维', prefix: '' },
  // 终端硬件（电脑及手持 PDA 专属字段）
  { token: '{{terminalTypeLabel}}', key: 'terminalTypeLabel', label: '终端类型', group: '终端硬件', prefix: '类型：' },
  { token: '{{serialFlowNo}}', key: 'serialFlowNo', label: '流水号', group: '终端硬件', prefix: '流水号：' },
  { token: '{{ipAddress}}', key: 'ipAddress', label: 'IP地址', group: '终端硬件', prefix: 'IP：' },
  { token: '{{hostname}}', key: 'hostname', label: '主机名', group: '终端硬件', prefix: '主机名：' },
  { token: '{{cpuSpec}}', key: 'cpuSpec', label: 'CPU处理器', group: '终端硬件', prefix: 'CPU：' },
  { token: '{{hostLevel}}', key: 'hostLevel', label: '主机等级', group: '终端硬件', prefix: '等级：' },
  { token: '{{displayInterface}}', key: 'displayInterface', label: '显示接口', group: '终端硬件', prefix: '接口：' },
  { token: '{{osVersion}}', key: 'osVersion', label: '操作系统', group: '终端硬件', prefix: '系统：' }
];

const B32_TEMPLATE_STORAGE_PREFIX = 'medtech_niimbot_b32_tpl_v1_';
const B32_PERMANENT_CONFIG_KEY = 'medtech_niimbot_b32_permanent_cfg_v1';

export function resolveB32FieldValue(fieldKey: string, item: BadgePrintItem): string {
  const numericId = isNumericCaoliaoCodeId(item.codeId) ? String(item.codeId).trim() : '';
  const overdueOrCode =
    item.isCertifiedOverdue && item.overdueFilingNo
      ? `超期准用·备案:${item.overdueFilingNo}`
      : numericId
        ? `活码:${numericId}`
        : `编号:${item.assetNo || item.id}`;
  const scanHint = numericId || item.caoliaoUrl ? '微信扫码报修/档案' : '院内资产溯源码';
  const assetWithInternal = `${item.assetNo || item.id}${item.internalNo ? ` (${item.internalNo})` : ''}`;

  const computed: Record<string, string> = {
    name: item.name || '-',
    model: item.model || '-',
    sn: item.sn || item.assetNo || '-',
    department: item.department || '-',
    assetNo: assetWithInternal,
    internalNo: item.internalNo || '-',
    registrationNo: item.registrationNo || '未登记',
    codeId: numericId || item.assetNo || item.id,
    overdueOrCode,
    scanHint,
    category: item.category || '医疗器械',
    enableDate: item.enableDate || '-',
    id: item.id || '-',
    overdueFilingNo: item.overdueFilingNo || '-',
    overdueValidUntil: item.overdueValidUntil || '-'
  };

  if (fieldKey in computed) return computed[fieldKey];
  if (item.rawFields && fieldKey in item.rawFields) {
    return item.rawFields[fieldKey] || '-';
  }
  return '-';
}

export function resolveB32TextTemplate(templateStr: string, item: BadgePrintItem): string {
  if (!templateStr) return '';
  return templateStr.replace(/\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g, (_match, key: string) =>
    resolveB32FieldValue(key, item)
  );
}

function syncCustomPapersToEngine(customPaperPresets: NiimbotConsumablePreset[]): void {
  setCustomBadgeSizePresetsCache(
    customPaperPresets.map((p) => ({
      id: p.sizePreset,
      label: `${p.widthMm}×${p.heightMm}mm`,
      widthMm: p.widthMm,
      heightMm: p.heightMm,
      desc: `${p.code} · ${p.material}`,
      isCustom: true,
      paperColor: p.paperColor
    }))
  );
}

export function loadB32PersistentConfigLocal(): B32PersistentConfig {
  try {
    const raw = localStorage.getItem(B32_PERMANENT_CONFIG_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      const savedTemplates = Array.isArray(parsed?.savedTemplates) ? parsed.savedTemplates : [];
      const customPaperPresets = Array.isArray(parsed?.customPaperPresets)
        ? parsed.customPaperPresets
        : [];
      const activeTemplateBySize =
        parsed?.activeTemplateBySize && typeof parsed.activeTemplateBySize === 'object'
          ? parsed.activeTemplateBySize
          : {};
      if (savedTemplates.length > 0 || customPaperPresets.length > 0) {
        syncCustomPapersToEngine(customPaperPresets);
        return {
          savedTemplates,
          customPaperPresets,
          activeTemplateBySize,
          updatedAt: parsed?.updatedAt
        };
      }
    }
  } catch {
    // ignore storage errors
  }
  const fallback = cloneDefaultB32PersistentConfig();
  syncCustomPapersToEngine(fallback.customPaperPresets);
  return fallback;
}

export function saveB32PersistentConfigLocal(config: B32PersistentConfig): void {
  syncCustomPapersToEngine(config.customPaperPresets);
  try {
    localStorage.setItem(B32_PERMANENT_CONFIG_KEY, JSON.stringify(config));
  } catch {
    // ignore storage errors
  }
}

export async function fetchB32PersistentConfigFromServer(): Promise<B32PersistentConfig> {
  const local = loadB32PersistentConfigLocal();
  try {
    const resp = await fetch('/api/badge-print-config');
    if (!resp.ok) return local;
    const json = await resp.json();
    const serverData = json?.data;
    if (
      serverData &&
      Array.isArray(serverData.savedTemplates) &&
      Array.isArray(serverData.customPaperPresets)
    ) {
      // 合并策略：若服务端已有数据优先使用服务端；若服务端为空且本地有数据则保留本地
      const hasServerData =
        serverData.savedTemplates.length > 0 || serverData.customPaperPresets.length > 0;
      const hasLocalData =
        local.savedTemplates.length > 0 || local.customPaperPresets.length > 0;
      if (hasServerData || !hasLocalData) {
        const merged: B32PersistentConfig = {
          savedTemplates: serverData.savedTemplates,
          customPaperPresets: serverData.customPaperPresets,
          activeTemplateBySize:
            serverData.activeTemplateBySize && typeof serverData.activeTemplateBySize === 'object'
              ? serverData.activeTemplateBySize
              : local.activeTemplateBySize,
          updatedAt: serverData.updatedAt
        };
        saveB32PersistentConfigLocal(merged);
        return merged;
      }
    }
  } catch {
    // offline or local dev fallback
  }
  return local;
}

export async function saveB32PersistentConfigToServer(
  config: B32PersistentConfig
): Promise<{ syncedToServer: boolean; error?: string }> {
  const payload: B32PersistentConfig = {
    ...config,
    updatedAt: new Date().toISOString()
  };
  saveB32PersistentConfigLocal(payload);
  try {
    const resp = await fetch('/api/badge-print-config', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
    if (!resp.ok) {
      const errJson = await resp.json().catch(() => ({}));
      return {
        syncedToServer: false,
        error: errJson?.error || `HTTP ${resp.status}`
      };
    }
    return { syncedToServer: true };
  } catch (err: any) {
    return { syncedToServer: false, error: err?.message || '网络异常' };
  }
}

export interface NiimbotUsbPrinter {
  name: string;
  port: number;
}

export interface NiimbotPrintProgress {
  currentPage: number;
  totalPages: number;
  currentCopy: number;
  copiesPerPage: number;
  completedTotal: number;
  totalCount: number;
}

export interface NiimbotDiagnosticStep {
  key: 'websocket' | 'printers' | 'select' | 'init';
  label: string;
  status: 'idle' | 'running' | 'ok' | 'error';
  detail?: string;
}

export interface NiimbotTraceEntry {
  time: string;
  dir: 'TX' | 'RX';
  apiName: string;
  summary: string;
}

export interface NiimbotSdkState {
  wsConnected: boolean;
  isConnecting: boolean;
  activeWsUrl: string;
  printers: NiimbotUsbPrinter[];
  wifiPrinters: { deviceName: string; tcpPort: number; ipAddress?: string }[];
  selectedPrinter: string;
  connectionType: 'usb' | 'wifi';
  printerConnected: boolean;
  sdkInitialized: boolean;
  coverOpen: boolean | null;
  batteryLevel: number | null;
  detectedHardwareMode: 'thermal_transfer' | null;
  ribbonRfidStatus: number | null;
  hardwareModeByPrinter: Record<string, 'thermal' | 'thermal_transfer'>;
  isPrinting: boolean;
  printProgress: NiimbotPrintProgress | null;
  lastError: string | null;
  failedStep: 'websocket' | 'printers' | 'select' | 'init' | null;
  isEmbeddedIframe: boolean;
  isHttpsPage: boolean;
  diagnosticSteps: NiimbotDiagnosticStep[];
  traceLogs: NiimbotTraceEntry[];
}

interface SdkResponseMessage {
  apiName?: string;
  resultAck?: {
    errorCode?: number | string;
    info?: any;
    result?: any;
    callback?: {
      name?: string;
      printerName?: string;
    };
    printPages?: number;
    printCopies?: number;
    printQuantity?: number;
    onPrintPageCompleted?: number;
  };
}

type DrawElement =
  | { type: 'text'; json: Record<string, any> }
  | { type: 'qrCode'; json: Record<string, any> }
  | { type: 'line'; json: Record<string, any> }
  | { type: 'graph'; json: Record<string, any> }
  | { type: 'image'; json: Record<string, any> };

interface B32DrawingBoardPayload {
  board: {
    width: number;
    height: number;
    rotate: NiimbotRotate;
    path: string;
    verticalShift: number;
    HorizontalShift: number;
  };
  elements: DrawElement[];
}

function parseErrorCode(raw: unknown): number {
  if (typeof raw === 'number' && Number.isFinite(raw)) return raw;
  if (typeof raw === 'string') {
    const n = Number(raw.trim());
    if (Number.isFinite(n)) return n;
  }
  return -1;
}

function resolveQrPayload(item: BadgePrintItem): string {
  const numericId = isNumericCaoliaoCodeId(item.codeId) ? String(item.codeId).trim() : '';
  return (
    item.caoliaoUrl ||
    (numericId
      ? `https://cli.im/code/${numericId}`
      : `ID:${item.id}|SN:${item.sn || ''}|DEPT:${item.department || ''}`)
  );
}

/**
 * 将图片按 B32 300dpi (11.81 px/mm) 1:1 渲染到纯白底 Canvas 并去除 base64 数据头
 * 遵循《PC 端 Web SDK-内容排版》4.1 / 4.2：防止透明或深色底打印成黑块
 */
async function rasterizeImageForB32(
  imageUrl: string,
  widthMm: number,
  heightMm: number,
  dpiScale: number = NIIMBOT_B32_DPI_SCALE
): Promise<string> {
  const pixelW = Math.max(60, Math.round(widthMm * dpiScale));
  const pixelH = Math.max(60, Math.round(heightMm * dpiScale));

  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.crossOrigin = 'anonymous';
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error('标识牌原图加载失败，无法转为打印图像'));
    el.src = imageUrl;
  });

  const canvas = document.createElement('canvas');
  canvas.width = pixelW;
  canvas.height = pixelH;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('浏览器 Canvas 初始化失败');

  // 必须先铺纯白底，避免透明背景在热敏/热转印下变成整块黑底
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, pixelW, pixelH);

  const pad = Math.round(Math.min(pixelW, pixelH) * 0.02);
  const availW = pixelW - pad * 2;
  const availH = pixelH - pad * 2;
  const scale = Math.min(availW / img.width, availH / img.height);
  const drawW = Math.round(img.width * scale);
  const drawH = Math.round(img.height * scale);
  const drawX = Math.round((pixelW - drawW) / 2);
  const drawY = Math.round((pixelH - drawH) / 2);

  ctx.drawImage(img, drawX, drawY, drawW, drawH);
  const dataUrl = canvas.toDataURL('image/png');
  return dataUrl.replace(/^data:image\/[a-zA-Z0-9+.-]+;base64,/, '');
}

/**
 * 将自定义字体文本框按目标机型 DPI (300dpi=11.81 / 203dpi=8) 1:1 渲染为高对比度白底黑字位图
 * 解决精臣 V4.0.6 SDK DrawLableText.fontFamily 官方声明「暂不生效」的限制，让自选字体在实机真实生效
 */
function rasterizeTextBoxForB32(params: {
  text: string;
  widthMm: number;
  heightMm: number;
  fontSizeMm: number;
  fontFamily: B32FontFamilyId;
  bold: boolean;
  italic: boolean;
  alignH: 0 | 1 | 2;
  alignV: 0 | 1 | 2;
  dpiScale?: number;
}): string {
  const scale = params.dpiScale || NIIMBOT_B32_DPI_SCALE;
  const pixelW = Math.max(16, Math.round(params.widthMm * scale));
  const pixelH = Math.max(12, Math.round(params.heightMm * scale));
  const canvas = document.createElement('canvas');
  canvas.width = pixelW;
  canvas.height = pixelH;
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';

  // 纯白底防止热敏/热转印黑块
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, pixelW, pixelH);

  const cssFamily = getB32FontCss(params.fontFamily);
  const weight = params.bold ? '700' : '400';
  const style = params.italic ? 'italic' : 'normal';
  const padX = Math.max(2, Math.round(pixelW * 0.01));
  const maxTextW = Math.max(8, pixelW - padX * 2);

  // 初始字号并自动等比缩放（对齐 SDK lineMode: 6）
  let fontPx = Math.max(10, Math.min(pixelH * 0.9, params.fontSizeMm * scale * 0.96));
  const buildFont = (px: number) => `${style} ${weight} ${px.toFixed(1)}px ${cssFamily}`;
  ctx.font = buildFont(fontPx);
  const measured = ctx.measureText(params.text).width;
  if (measured > maxTextW && measured > 0) {
    fontPx = Math.max(9, fontPx * (maxTextW / measured));
    ctx.font = buildFont(fontPx);
  }

  ctx.fillStyle = '#000000';
  ctx.textBaseline = 'middle';
  let drawX = padX;
  if (params.alignH === 1) {
    ctx.textAlign = 'center';
    drawX = pixelW / 2;
  } else if (params.alignH === 2) {
    ctx.textAlign = 'right';
    drawX = pixelW - padX;
  } else {
    ctx.textAlign = 'left';
    drawX = padX;
  }

  let drawY = pixelH / 2;
  if (params.alignV === 0) {
    ctx.textBaseline = 'top';
    drawY = Math.max(1, Math.round(pixelH * 0.06));
  } else if (params.alignV === 2) {
    ctx.textBaseline = 'bottom';
    drawY = pixelH - Math.max(1, Math.round(pixelH * 0.06));
  }

  ctx.fillText(params.text, drawX, drawY);
  const dataUrl = canvas.toDataURL('image/png');
  return dataUrl.replace(/^data:image\/[a-zA-Z0-9+.-]+;base64,/, '');
}

function roundMm(n: number): number {
  return Math.round(n * 100) / 100;
}

/**
 * 按纸张尺寸与版式生成默认可编辑 B32 标签模板（含 P50*25-600 黄色紧凑版、V60*40-320 白色标准版及自定义规格）
 */
export function createDefaultB32Template(
  sizePreset: BadgeSizePresetId,
  styleMode: BadgeStyleMode
): B32LabelTemplate {
  const preset = getBadgeSizePreset(sizePreset);
  const W = preset.widthMm;
  const H = preset.heightMm;
  const paperColor: 'white' | 'yellow' =
    preset.paperColor || (sizePreset === '50x25' ? 'yellow' : 'white');

  const headerTitle =
    styleMode === 'asset_thermal'
      ? '五莲县人民医院 · 医学装备科'
      : H <= 26
        ? '五莲县人民医院设备标识'
        : '五莲县人民医院设备管理标识';

  // P50*25-600 黄色热转印等 25mm 超紧凑标签专属高清晰排版
  if (H <= 26) {
    const margin = 1.0;
    const innerW = W - margin * 2;
    const innerH = H - margin * 2;
    const headerH = 4.6;
    const dividerY = roundMm(margin + headerH);
    const bodyTop = roundMm(dividerY + 0.7);
    const bodyH = roundMm(H - margin - bodyTop - 0.5);
    const qrSize = roundMm(Math.min(bodyH - 0.2, 15.2));
    const qrX = roundMm(W - margin - qrSize - 0.9);
    const qrY = roundMm(bodyTop + Math.max(0, (bodyH - qrSize) / 2));
    const textX = roundMm(margin + 1.0);
    const textW = roundMm(qrX - textX - 1.0);
    const compactRows: { id: string; label: string; textTemplate: string; bold: boolean }[] = [
      { id: 'field_name', label: '设备名称', textTemplate: '名称：{{name}}', bold: true },
      { id: 'field_model', label: '规格型号', textTemplate: '型号：{{model}}', bold: false },
      { id: 'field_dept', label: '使用科室', textTemplate: '科室：{{department}}', bold: false },
      { id: 'field_sn', label: '出厂编号', textTemplate: '编号：{{sn}}', bold: false }
    ];
    const rowH = roundMm(bodyH / compactRows.length);

    return {
      sizePreset,
      widthMm: W,
      heightMm: H,
      paperColor,
      elements: [
        {
          id: 'outer_frame',
          label: '外框边框',
          type: 'graph',
          visible: true,
          x: margin,
          y: margin,
          width: roundMm(innerW),
          height: roundMm(innerH),
          rotate: 0,
          lineWidth: 0.3,
          lineType: 1,
          graphType: 3
        },
        {
          id: 'header_title',
          label: '抬头标题',
          type: 'text',
          visible: true,
          x: roundMm(margin + 0.8),
          y: roundMm(margin + 0.3),
          width: roundMm(innerW - 1.6),
          height: roundMm(headerH - 0.5),
          rotate: 0,
          textTemplate: headerTitle,
          fontSize: 2.35,
          bold: true,
          alignH: 1,
          alignV: 1
        },
        {
          id: 'header_divider',
          label: '抬头分隔线',
          type: 'line',
          visible: true,
          x: roundMm(margin + 0.2),
          y: dividerY,
          width: roundMm(innerW - 0.4),
          height: 0.25,
          rotate: 0,
          lineType: 1
        },
        {
          id: 'qr_code',
          label: '二维码',
          type: 'qrCode',
          visible: true,
          x: qrX,
          y: qrY,
          width: qrSize,
          height: qrSize,
          rotate: 0
        },
        ...compactRows.map((row, idx) => ({
          id: row.id,
          label: row.label,
          type: 'text' as const,
          visible: true,
          x: textX,
          y: roundMm(bodyTop + idx * rowH),
          width: textW,
          height: rowH,
          rotate: 0 as NiimbotRotate,
          textTemplate: row.textTemplate,
          fontSize: row.bold ? 2.1 : 1.95,
          bold: row.bold,
          alignH: 0 as 0 | 1 | 2,
          alignV: 1 as 0 | 1 | 2
        }))
      ]
    };
  }

  // V60*40-320 白色 PVC 及其他标准尺寸默认排版
  const margin = W <= 50 ? 1.5 : 2.0;
  const innerW = W - margin * 2;
  const innerH = H - margin * 2;
  const isCompact = W <= 50 || H <= 32;

  const headerH = roundMm(Math.max(5.8, H * 0.21));
  const headerY = roundMm(margin + 0.6);
  const titleFontSize = isCompact ? 2.8 : W >= 70 ? 3.8 : 3.2;
  const dividerY = roundMm(margin + headerH);

  const bodyTop = roundMm(dividerY + 1.2);
  const footerH = isCompact ? 3.2 : 4.2;
  const bodyH = roundMm(H - margin - footerH - bodyTop - 0.6);

  const qrSize = roundMm(Math.min(bodyH - 0.4, innerW * 0.36, isCompact ? 15.5 : 22));
  const qrX = roundMm(W - margin - qrSize - 1.4);
  const qrY = roundMm(bodyTop + Math.max(0, (bodyH - qrSize) / 2));

  const textX = roundMm(margin + 1.6);
  const textW = roundMm(qrX - textX - 1.5);

  const rows: { id: string; label: string; textTemplate: string; bold: boolean }[] = [
    { id: 'field_name', label: '设备名称', textTemplate: '名称：{{name}}', bold: true },
    { id: 'field_model', label: '规格型号', textTemplate: '型号：{{model}}', bold: false },
    { id: 'field_sn', label: '出厂编号', textTemplate: '编号：{{sn}}', bold: false },
    { id: 'field_dept', label: '使用科室', textTemplate: '科室：{{department}}', bold: false }
  ];

  if (!isCompact) {
    if (styleMode === 'asset_thermal') {
      rows.push({ id: 'field_extra', label: '资产编号', textTemplate: '资产：{{assetNo}}', bold: false });
    } else {
      rows.push({ id: 'field_extra', label: '注册证号', textTemplate: '注册证：{{registrationNo}}', bold: false });
    }
  }

  const rowH = roundMm(bodyH / rows.length);
  const baseFont = isCompact ? 2.2 : W >= 70 ? 2.9 : 2.55;
  const footLineY = roundMm(H - margin - footerH);

  return {
    sizePreset,
    widthMm: W,
    heightMm: H,
    paperColor,
    elements: [
      {
        id: 'outer_frame',
        label: '外框边框',
        type: 'graph',
        visible: true,
        x: roundMm(margin),
        y: roundMm(margin),
        width: roundMm(innerW),
        height: roundMm(innerH),
        rotate: 0,
        lineWidth: 0.35,
        lineType: 1,
        graphType: 3
      },
      {
        id: 'header_title',
        label: '抬头标题',
        type: 'text',
        visible: true,
        x: roundMm(margin + 1.4),
        y: headerY,
        width: roundMm(innerW - 2.8),
        height: roundMm(headerH - 0.8),
        rotate: 0,
        textTemplate: headerTitle,
        fontSize: titleFontSize,
        bold: true,
        alignH: 1,
        alignV: 1
      },
      {
        id: 'header_divider',
        label: '抬头分隔线',
        type: 'line',
        visible: true,
        x: roundMm(margin + 0.3),
        y: dividerY,
        width: roundMm(innerW - 0.6),
        height: 0.35,
        rotate: 0,
        lineType: 1
      },
      {
        id: 'qr_code',
        label: '二维码',
        type: 'qrCode',
        visible: true,
        x: qrX,
        y: qrY,
        width: qrSize,
        height: qrSize,
        rotate: 0
      },
      ...rows.map((row, idx) => ({
        id: row.id,
        label: row.label,
        type: 'text' as const,
        visible: true,
        x: textX,
        y: roundMm(bodyTop + idx * rowH),
        width: textW,
        height: rowH,
        rotate: 0 as NiimbotRotate,
        textTemplate: row.textTemplate,
        fontSize: row.bold ? roundMm(baseFont + 0.25) : baseFont,
        bold: row.bold,
        alignH: 0 as 0 | 1 | 2,
        alignV: 1 as 0 | 1 | 2
      })),
      {
        id: 'footer_divider',
        label: '底部分隔虚线',
        type: 'line',
        visible: true,
        x: roundMm(margin + 0.8),
        y: footLineY,
        width: roundMm(innerW - 1.6),
        height: 0.25,
        rotate: 0,
        lineType: 2
      },
      {
        id: 'footer_left',
        label: '左下溯源码',
        type: 'text',
        visible: true,
        x: roundMm(margin + 1.4),
        y: roundMm(footLineY + 0.35),
        width: roundMm(innerW * 0.56),
        height: roundMm(footerH - 0.55),
        rotate: 0,
        textTemplate: '{{overdueOrCode}}',
        fontSize: isCompact ? 1.8 : 2.1,
        bold: false,
        alignH: 0,
        alignV: 1
      },
      {
        id: 'footer_right',
        label: '右下扫码提示',
        type: 'text',
        visible: true,
        x: roundMm(margin + innerW * 0.56),
        y: roundMm(footLineY + 0.35),
        width: roundMm(innerW * 0.44 - 1.4),
        height: roundMm(footerH - 0.55),
        rotate: 0,
        textTemplate: '{{scanHint}}',
        fontSize: isCompact ? 1.8 : 2.1,
        bold: false,
        alignH: 2,
        alignV: 1
      }
    ]
  };
}

function getTemplateStorageKey(sizePreset: BadgeSizePresetId, styleMode: BadgeStyleMode): string {
  const normalizedStyle = styleMode === 'asset_thermal' ? 'asset_thermal' : 'caoliao_mint';
  return `${B32_TEMPLATE_STORAGE_PREFIX}${sizePreset}_${normalizedStyle}`;
}

export function loadB32Template(
  sizePreset: BadgeSizePresetId,
  styleMode: BadgeStyleMode
): B32LabelTemplate {
  const fallback = createDefaultB32Template(sizePreset, styleMode);
  try {
    const raw = localStorage.getItem(getTemplateStorageKey(sizePreset, styleMode));
    if (!raw) return fallback;
    const parsed = JSON.parse(raw);
    if (
      parsed &&
      parsed.sizePreset === sizePreset &&
      Array.isArray(parsed.elements) &&
      parsed.elements.length > 0
    ) {
      return {
        ...fallback,
        ...parsed,
        widthMm: fallback.widthMm,
        heightMm: fallback.heightMm,
        elements: parsed.elements
      };
    }
  } catch {
    // ignore corrupted template
  }
  return fallback;
}

export function saveB32Template(template: B32LabelTemplate, styleMode: BadgeStyleMode): void {
  try {
    localStorage.setItem(
      getTemplateStorageKey(template.sizePreset, styleMode),
      JSON.stringify(template)
    );
  } catch {
    // ignore storage errors
  }
}

export function resetB32Template(
  sizePreset: BadgeSizePresetId,
  styleMode: BadgeStyleMode
): B32LabelTemplate {
  try {
    localStorage.removeItem(getTemplateStorageKey(sizePreset, styleMode));
  } catch {
    // ignore
  }
  return createDefaultB32Template(sizePreset, styleMode);
}

/**
 * 为精臣 B32 (300dpi 热转印) 构建毫米级精准排版数据
 * 结合自定义可编辑模板 + 水平/垂直偏移校准 (offsetXMm, offsetYMm)
 * 文本采用 lineMode: 6（宽高固定，内容超长自动等比缩小）
 */
export async function buildB32DrawingPayload(
  item: BadgePrintItem,
  options: {
    sizePreset: BadgeSizePresetId;
    styleMode: BadgeStyleMode;
    rotate: NiimbotRotate;
    renderMode: NiimbotRenderMode;
    offsetXMm?: number;
    offsetYMm?: number;
    template?: B32LabelTemplate;
    printerModel?: NiimbotPrinterModelId;
  }
): Promise<B32DrawingBoardPayload> {
  const preset = getBadgeSizePreset(options.sizePreset);
  const profile = getNiimbotPrinterProfile(options.printerModel);
  const dpiScale = profile.dpiScale;
  const W = preset.widthMm;
  const H = preset.heightMm;
  const offsetX = clampOffsetMm(options.offsetXMm ?? 0);
  const offsetY = clampOffsetMm(options.offsetYMm ?? 0);

  const board = {
    width: W,
    height: H,
    rotate: options.rotate,
    path: 'ZT001.ttf',
    verticalShift: 0,
    HorizontalShift: 0
  };

  // 若处于云端原图 / 已上传原图且选择了图像模式，使用 DrawLableImage 打印 1:1 白底图像并叠加偏移校准
  const imageSource = item.officialImageUrl || item.uploadedImageUrl || '';
  if ((options.styleMode === 'caoliao_official' || options.renderMode === 'image') && imageSource) {
    const base64Body = await rasterizeImageForB32(imageSource, W, H, dpiScale);
    return {
      board,
      elements: [
        {
          type: 'image',
          json: {
            x: roundMm(offsetX),
            y: roundMm(offsetY),
            width: W,
            height: H,
            rotate: 0,
            imageProcessingType: 0,
            imageProcessingValue: 127,
            imageData: base64Body
          }
        }
      ]
    };
  }

  const tpl = options.template || loadB32Template(options.sizePreset, options.styleMode);
  const qrPayload = resolveQrPayload(item);
  const elements: DrawElement[] = [];

  for (const el of tpl.elements) {
    if (!el.visible) continue;
    const drawX = roundMm(el.x + offsetX);
    const drawY = roundMm(el.y + offsetY);

    if (el.type === 'graph') {
      elements.push({
        type: 'graph',
        json: {
          x: drawX,
          y: drawY,
          width: roundMm(Math.max(1, el.width)),
          height: roundMm(Math.max(1, el.height)),
          rotate: el.rotate || 0,
          cornerRadius: 0,
          lineWidth: roundMm(el.lineWidth ?? 0.35),
          lineType: el.lineType ?? 1,
          graphType: el.graphType ?? 3,
          dashwidth: [1, 1]
        }
      });
    } else if (el.type === 'line') {
      elements.push({
        type: 'line',
        json: {
          x: drawX,
          y: drawY,
          width: roundMm(Math.max(0.5, el.width)),
          height: roundMm(Math.max(0.15, el.height)),
          lineType: el.lineType ?? 1,
          rotate: el.rotate || 0,
          dashwidth: [1, 1]
        }
      });
    } else if (el.type === 'qrCode') {
      const qrSide = roundMm(Math.max(4, Math.min(el.width, el.height)));
      elements.push({
        type: 'qrCode',
        json: {
          x: drawX,
          y: drawY,
          width: qrSide,
          height: qrSide,
          value: qrPayload,
          codeType: 31, // QR_CODE
          rotate: el.rotate || 0
        }
      });
    } else if (el.type === 'text') {
      const value = resolveB32TextTemplate(el.textTemplate || '', item);
      if (!value.trim()) continue;
      const boxW = roundMm(Math.max(2, el.width));
      const boxH = roundMm(Math.max(1.5, el.height));
      const fontSizeMm = roundMm(Math.max(1.2, el.fontSize ?? 2.4));
      const resolvedFont: B32FontFamilyId = el.fontFamily || tpl.defaultFontFamily || 'default';
      const useCustomRaster = resolvedFont !== 'default' || Boolean(el.italic);

      if (useCustomRaster && typeof document !== 'undefined') {
        const base64Body = rasterizeTextBoxForB32({
          text: value,
          widthMm: boxW,
          heightMm: boxH,
          fontSizeMm,
          fontFamily: resolvedFont,
          bold: Boolean(el.bold),
          italic: Boolean(el.italic),
          alignH: el.alignH ?? 0,
          alignV: el.alignV ?? 1,
          dpiScale
        });
        if (base64Body) {
          elements.push({
            type: 'image',
            json: {
              x: drawX,
              y: drawY,
              width: boxW,
              height: boxH,
              rotate: el.rotate || 0,
              imageProcessingType: 0,
              imageProcessingValue: 185,
              imageData: base64Body
            }
          });
          continue;
        }
      }

      elements.push({
        type: 'text',
        json: {
          x: drawX,
          y: drawY,
          width: boxW,
          height: boxH,
          value,
          fontFamily: resolvedFont === 'default' ? '宋体' : resolvedFont,
          rotate: el.rotate || 0,
          fontSize: fontSizeMm,
          textAlignHorizonral: el.alignH ?? 0,
          textAlignVertical: el.alignV ?? 1,
          letterSpacing: 0.0,
          lineSpacing: 1.0,
          lineMode: 6,
          fontStyle: [Boolean(el.bold), Boolean(el.italic), false, false]
        }
      });
    }
  }

  return { board, elements };
}

/**
 * 精臣 PC Web SDK 单例连接管理器
 * 遵循 V4.0.6 规范：同一台电脑同一时间仅维持 1 个 WebSocket 连接，全应用组件共享状态
 */
function detectBrowserContext(): { isEmbeddedIframe: boolean; isHttpsPage: boolean } {
  if (typeof window === 'undefined') {
    return { isEmbeddedIframe: false, isHttpsPage: false };
  }
  let isEmbeddedIframe = false;
  try {
    isEmbeddedIframe = window.self !== window.top;
  } catch {
    isEmbeddedIframe = true;
  }
  return {
    isEmbeddedIframe,
    isHttpsPage: window.location.protocol === 'https:'
  };
}

function createInitialDiagnosticSteps(): NiimbotDiagnosticStep[] {
  return [
    { key: 'websocket', label: '连接本机精臣服务 (37989)', status: 'idle' },
    { key: 'printers', label: '检测在线精臣打印机 (getAllPrinters)', status: 'idle' },
    { key: 'select', label: '打开所选打印机 (selectPrinter)', status: 'idle' },
    { key: 'init', label: '初始化打印 SDK (initSdk)', status: 'idle' }
  ];
}

class NiimbotB32Client {
  private ws: WebSocket | null = null;
  private wsUrl = NIIMBOT_DEFAULT_WS_URL;
  private state: NiimbotSdkState = {
    wsConnected: false,
    isConnecting: false,
    activeWsUrl: NIIMBOT_DEFAULT_WS_URL,
    printers: [],
    wifiPrinters: [],
    selectedPrinter: '',
    connectionType: 'usb',
    printerConnected: false,
    sdkInitialized: false,
    coverOpen: null,
    batteryLevel: null,
    detectedHardwareMode: null,
    ribbonRfidStatus: null,
    hardwareModeByPrinter: {},
    isPrinting: false,
    printProgress: null,
    lastError: null,
    failedStep: null,
    ...detectBrowserContext(),
    diagnosticSteps: createInitialDiagnosticSteps(),
    traceLogs: []
  };

  private listeners = new Set<(state: NiimbotSdkState) => void>();
  private pendingRequests = new Map<
    string,
    Array<{
      resolve: (msg: SdkResponseMessage) => void;
      reject: (err: Error) => void;
      timer: number;
    }>
  >();
  private printMessageListeners = new Set<(msg: SdkResponseMessage) => void>();

  public getState(): NiimbotSdkState {
    return this.state;
  }

  public subscribe(listener: (state: NiimbotSdkState) => void): () => void {
    this.listeners.add(listener);
    listener(this.state);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private setState(partial: Partial<NiimbotSdkState>): void {
    this.state = { ...this.state, ...partial };
    this.listeners.forEach((fn) => fn(this.state));
  }

  private updateStep(
    key: NiimbotDiagnosticStep['key'],
    status: NiimbotDiagnosticStep['status'],
    detail?: string
  ): void {
    const nextSteps = this.state.diagnosticSteps.map((s) =>
      s.key === key ? { ...s, status, detail } : s
    );
    this.setState({ diagnosticSteps: nextSteps });
  }

  private appendTrace(dir: 'TX' | 'RX', apiName: string, payload: unknown): void {
    let summary = '';
    try {
      const str = typeof payload === 'string' ? payload : JSON.stringify(payload);
      summary = str.length > 260 ? `${str.slice(0, 260)}...` : str;
    } catch {
      summary = String(payload);
    }
    const now = new Date();
    const time = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}:${String(now.getSeconds()).padStart(2, '0')}`;
    const nextLogs = [...this.state.traceLogs.slice(-29), { time, dir, apiName, summary }];
    this.setState({ traceLogs: nextLogs });
  }

  public clearTraceLogs(): void {
    this.setState({ traceLogs: [] });
  }

  private tryOpenSingleSocket(targetUrl: string): Promise<{ ws: WebSocket; url: string }> {
    return new Promise((resolve, reject) => {
      let settled = false;
      let ws: WebSocket;

      try {
        ws = new WebSocket(targetUrl);
      } catch (syncErr: any) {
        reject(new Error(`BROWSER_BLOCKED:${syncErr?.name || 'SecurityError'}:${syncErr?.message || ''}`));
        return;
      }

      const timeoutId = window.setTimeout(() => {
        if (!settled) {
          settled = true;
          try {
            ws.close();
          } catch {
            // ignore
          }
          reject(new Error(`TIMEOUT:${targetUrl}`));
        }
      }, 2800);

      ws.onopen = () => {
        if (settled) return;
        settled = true;
        window.clearTimeout(timeoutId);
        resolve({ ws, url: targetUrl });
      };

      ws.onerror = () => {
        if (settled) return;
        settled = true;
        window.clearTimeout(timeoutId);
        try {
          ws.close();
        } catch {
          // ignore
        }
        reject(new Error(`CONNECT_REFUSED:${targetUrl}`));
      };

      ws.onclose = (ev) => {
        if (!settled) {
          settled = true;
          window.clearTimeout(timeoutId);
          reject(new Error(`CLOSED_${ev.code}:${targetUrl}`));
        }
      };
    });
  }

  public async openSocket(url?: string): Promise<void> {
    const preferred = (url || loadNiimbotB32Settings().wsUrl || NIIMBOT_DEFAULT_WS_URL).trim();
    if (this.ws && this.ws.readyState === WebSocket.OPEN && (!url || this.wsUrl === preferred)) {
      this.updateStep('websocket', 'ok', `已连接 ${this.wsUrl}`);
      return;
    }

    if (this.ws) {
      try {
        this.ws.close();
      } catch {
        // ignore
      }
      this.ws = null;
    }

    const ctx = detectBrowserContext();
    this.setState({
      isConnecting: true,
      lastError: null,
      failedStep: null,
      ...ctx
    });
    this.updateStep('websocket', 'running', `正在探测 ${preferred} ...`);

    // 自动回退候选地址：优先用户配置 -> 127.0.0.1:37989 -> localhost:37989
    const candidates = Array.from(
      new Set([
        preferred,
        'ws://127.0.0.1:37989',
        'ws://localhost:37989'
      ].filter(Boolean))
    );

    const attemptErrors: string[] = [];
    let opened: { ws: WebSocket; url: string } | null = null;

    for (const candidate of candidates) {
      try {
        opened = await this.tryOpenSingleSocket(candidate);
        break;
      } catch (err: any) {
        attemptErrors.push(err?.message || String(err));
      }
    }

    if (!opened) {
      const hasBrowserBlock = attemptErrors.some((e) => e.startsWith('BROWSER_BLOCKED'));
      let errMsg: string;
      if (hasBrowserBlock) {
        errMsg =
          '当前浏览器阻止了 HTTPS 页面连接本机 ws://127.0.0.1:37989 服务（混合内容/本地网络访问受限），请在 Chrome/Edge 地址栏允许「不安全内容 / 访问本地网络设备」，或在独立标签页打开本系统。';
      } else if (ctx.isEmbeddedIframe && ctx.isHttpsPage) {
        errMsg =
          '未连接到本机精臣服务 (37989)。检测到当前处于嵌套预览窗口，浏览器通常会拦截嵌套 HTTPS 页面访问本机 127.0.0.1，请点击「在独立标签页打开」后重试；同时确认本机 jcPrinterSdk 服务进程正在运行。';
      } else {
        errMsg =
          '无法连接到本机精臣打印服务 (ws://127.0.0.1:37989 / localhost:37989)。请检查：① 任务管理器中 jcPrinterSdk 服务已启动；② 未被浏览器拦截本地网络访问权限；③ 未同时占用精臣云打印客户端。';
      }

      this.updateStep('websocket', 'error', attemptErrors.join(' | '));
      this.setState({
        wsConnected: false,
        isConnecting: false,
        printerConnected: false,
        sdkInitialized: false,
        failedStep: 'websocket',
        lastError: errMsg
      });
      throw new Error(errMsg);
    }

    const { ws, url: connectedUrl } = opened;
    this.ws = ws;
    this.wsUrl = connectedUrl;

    ws.onclose = () => {
      if (this.ws === ws) {
        this.ws = null;
      }
      this.rejectAllPending(new Error('精臣打印服务连接已断开'));
      this.setState({
        wsConnected: false,
        isConnecting: false,
        printerConnected: false,
        sdkInitialized: false,
        coverOpen: null,
        isPrinting: false,
        printProgress: null
      });
    };

    ws.onmessage = (event) => {
      this.handleRawMessage(event.data);
    };

    this.updateStep('websocket', 'ok', `已连接 ${connectedUrl}`);
    this.setState({
      wsConnected: true,
      isConnecting: false,
      activeWsUrl: connectedUrl,
      lastError: null,
      failedStep: null
    });
  }

  private rejectAllPending(err: Error): void {
    this.pendingRequests.forEach((queue) => {
      queue.forEach((item) => {
        window.clearTimeout(item.timer);
        item.reject(err);
      });
    });
    this.pendingRequests.clear();
  }

  private handleRawMessage(rawData: any): void {
    let msg: SdkResponseMessage;
    try {
      msg = typeof rawData === 'string' ? JSON.parse(rawData) : rawData;
    } catch {
      return;
    }

    this.appendTrace('RX', msg?.apiName || msg?.resultAck?.callback?.name || 'event', msg);

    // 1. 设备主动上报的状态回调
    // 注意：B32 实机协议中 capStatus === 0 为盒盖闭合正常，1 为盒盖已打开
    const cbName = msg?.resultAck?.callback?.name;
    let parsedInfo: any = msg?.resultAck?.info;
    if (typeof parsedInfo === 'string' && parsedInfo.trim().startsWith('{')) {
      try {
        parsedInfo = JSON.parse(parsedInfo);
      } catch {
        // keep string
      }
    }

    if (cbName === 'onCoverStatusChange') {
      const capStatus = parsedInfo?.capStatus;
      if (capStatus === 1 || capStatus === '1' || capStatus === true) {
        this.setState({ coverOpen: true });
      } else if (capStatus === 0 || capStatus === '0' || capStatus === false) {
        this.setState({ coverOpen: false });
      }
    } else if (cbName === 'onElectricityChange') {
      const power = Number(parsedInfo?.power);
      if (Number.isFinite(power)) {
        this.setState({ batteryLevel: power });
      }
    } else if (cbName === 'onRibbonRfidStatusChange') {
      const ribbonStatus = Number(parsedInfo?.ribbonRfidStatus);
      // 只有热转印机型才会上报碳带 RFID 回调，据此可直接识别已连接硬件为热转印机
      const currentName = this.state.selectedPrinter;
      this.setState({
        detectedHardwareMode: 'thermal_transfer',
        ribbonRfidStatus: Number.isFinite(ribbonStatus) ? ribbonStatus : null,
        ...(currentName
          ? {
              hardwareModeByPrinter: {
                ...this.state.hardwareModeByPrinter,
                [currentName]: 'thermal_transfer'
              }
            }
          : {})
      });
    } else if (cbName === 'onDisConnect') {
      this.setState({
        printerConnected: false,
        sdkInitialized: false,
        coverOpen: null,
        detectedHardwareMode: null,
        ribbonRfidStatus: null
      });
    }

    // 2. 分发给活动打印任务的监听器
    if (this.printMessageListeners.size > 0) {
      this.printMessageListeners.forEach((fn) => {
        try {
          fn(msg);
        } catch (err) {
          console.error('Niimbot print listener error:', err);
        }
      });
    }

    // 3. 匹配挂起的 RPC 请求
    const apiName = msg?.apiName;
    if (apiName && this.pendingRequests.has(apiName)) {
      const queue = this.pendingRequests.get(apiName)!;
      const head = queue.shift();
      if (queue.length === 0) {
        this.pendingRequests.delete(apiName);
      }
      if (head) {
        window.clearTimeout(head.timer);
        head.resolve(msg);
      }
    }
  }

  private sendRawRequest(
    payload: Record<string, any> & { apiName: string },
    timeoutMs = 12000
  ): Promise<SdkResponseMessage> {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) {
      return Promise.reject(new Error('精臣打印服务未连接，请先点击连接'));
    }

    const { apiName } = payload;

    return new Promise<SdkResponseMessage>((resolve, reject) => {
      const timer = window.setTimeout(() => {
        const queue = this.pendingRequests.get(apiName);
        if (queue) {
          const idx = queue.findIndex((entry) => entry.resolve === resolve);
          if (idx >= 0) queue.splice(idx, 1);
          if (queue.length === 0) this.pendingRequests.delete(apiName);
        }
        reject(new Error(`精臣接口 ${apiName} 响应超时，请检查打印机电源与 USB/WiFi 连接`));
      }, timeoutMs);

      const queue = this.pendingRequests.get(apiName) || [];
      queue.push({ resolve, reject, timer });
      this.pendingRequests.set(apiName, queue);

      this.appendTrace('TX', apiName, payload);
      this.ws!.send(JSON.stringify(payload));
    });
  }

  private sendCommand(
    apiName: string,
    parameter?: Record<string, any>,
    timeoutMs = 12000
  ): Promise<SdkResponseMessage> {
    const payload: Record<string, any> & { apiName: string } = { apiName };
    if (parameter !== undefined) {
      payload.parameter = parameter;
    }
    return this.sendRawRequest(payload, timeoutMs);
  }

  public async refreshPrinters(): Promise<NiimbotUsbPrinter[]> {
    await this.openSocket();
    this.updateStep('printers', 'running', '正在枚举本机 USB 精臣打印机...');
    const res = await this.sendCommand('getAllPrinters');
    const code = parseErrorCode(res?.resultAck?.errorCode);
    if (code !== 0) {
      const detail = `getAllPrinters 返回错误码 ${code}${res?.resultAck?.info ? ` (${String(res.resultAck.info)})` : ''}`;
      this.updateStep('printers', 'error', detail);
      this.setState({
        printers: [],
        selectedPrinter: '',
        printerConnected: false,
        sdkInitialized: false,
        failedStep: 'printers',
        lastError:
          '精臣服务已连接，但未检测到在线 USB 打印机。请确认打印机已开机、通过 USB 线直连电脑（不支持蓝牙）、未安装冲突的普通驱动打印模式，且已关闭「精臣云打印」软件。'
      });
      return [];
    }

    let rawMap: Record<string, string | number> = {};
    try {
      const info = res?.resultAck?.info;
      rawMap = typeof info === 'string' && info.trim() ? JSON.parse(info) : info || {};
    } catch {
      rawMap = {};
    }

    const list: NiimbotUsbPrinter[] = Object.entries(rawMap).map(([name, port]) => ({
      name,
      port: Number(port) || 0
    }));

    const nextSelected =
      list.find((p) => p.name === this.state.selectedPrinter)?.name || list[0]?.name || '';

    if (list.length === 0) {
      this.updateStep('printers', 'error', '服务已连通，返回设备列表为空 ({})');
      this.setState({
        printers: [],
        selectedPrinter: '',
        printerConnected: false,
        sdkInitialized: false,
        failedStep: 'printers',
        lastError:
          '精臣服务已连接，但未扫描到 USB 打印机。请确认打印机已开机并通过 USB 直连电脑，且未同时打开精臣云打印客户端。'
      });
      return [];
    }

    this.updateStep(
      'printers',
      'ok',
      `发现 ${list.length} 台：${list.map((p) => `${p.name}(端口${p.port})`).join('、')}`
    );
    this.setState({
      printers: list,
      selectedPrinter: nextSelected,
      lastError: null,
      failedStep: null
    });

    return list;
  }

  public async selectAndInitPrinter(printerName?: string): Promise<boolean> {
    await this.openSocket();
    let printers = this.state.printers;
    if (printers.length === 0) {
      printers = await this.refreshPrinters();
    }

    const target =
      printers.find((p) => p.name === (printerName || this.state.selectedPrinter)) || printers[0];
    if (!target) {
      const msg =
        this.state.lastError ||
        '精臣服务已连通，但未检测到在线的 USB 精臣打印机，请确认打印机已开机并通过 USB 直连电脑。';
      this.setState({
        printerConnected: false,
        sdkInitialized: false,
        failedStep: 'printers',
        lastError: msg
      });
      throw new Error(msg);
    }

    if (this.state.printerConnected && this.state.selectedPrinter && this.state.selectedPrinter !== target.name) {
      try {
        await this.sendCommand('closePrinter', undefined, 2500);
      } catch {
        // ignore close errors when switching ports
      }
    }

    this.updateStep('select', 'running', `正在打开 ${target.name} (端口 ${target.port})...`);
    const selRes = await this.sendCommand('selectPrinter', {
      printerName: target.name,
      port: target.port
    });
    const selCode = parseErrorCode(selRes?.resultAck?.errorCode);
    if (selCode !== 0 || selRes?.resultAck?.result === false) {
      const msg = `连接打印机 ${target.name} 失败：${formatNiimbotError(selCode, selRes?.resultAck?.info)}`;
      this.updateStep('select', 'error', msg);
      this.setState({
        selectedPrinter: target.name,
        printerConnected: false,
        sdkInitialized: false,
        detectedHardwareMode: null,
        ribbonRfidStatus: null,
        failedStep: 'select',
        lastError: msg
      });
      throw new Error(msg);
    }

    this.updateStep('select', 'ok', `已连接 ${target.name}`);
    this.setState({
      selectedPrinter: target.name,
      connectionType: 'usb',
      printerConnected: true,
      coverOpen: null,
      detectedHardwareMode: null,
      ribbonRfidStatus: null,
      lastError: null
    });

    this.updateStep('init', 'running', '正在初始化精臣 SDK...');
    const initRes = await this.sendCommand('initSdk', { fontDir: '' });
    const initCode = parseErrorCode(initRes?.resultAck?.errorCode);
    if (initCode !== 0) {
      const msg = `初始化精臣 SDK 失败：${formatNiimbotError(initCode, initRes?.resultAck?.info)}`;
      this.updateStep('init', 'error', msg);
      this.setState({ sdkInitialized: false, failedStep: 'init', lastError: msg });
      throw new Error(msg);
    }

    this.updateStep('init', 'ok', 'SDK 就绪');
    this.setState({ sdkInitialized: true, lastError: null, failedStep: null });
    return true;
  }

  public async connectAndPrepare(preferredPrinter?: string, customWsUrl?: string): Promise<string> {
    this.setState({ diagnosticSteps: createInitialDiagnosticSteps(), failedStep: null, lastError: null });
    await this.openSocket(customWsUrl);
    await this.refreshPrinters();
    await this.selectAndInitPrinter(preferredPrinter);
    return this.state.selectedPrinter;
  }

  public async scanWifiPrinters(): Promise<{ deviceName: string; tcpPort: number; ipAddress?: string }[]> {
    await this.openSocket();
    const res = await this.sendCommand('scanWifiPrinter', undefined, 15000);
    const code = parseErrorCode(res?.resultAck?.errorCode);
    if (code !== 0) {
      this.setState({ wifiPrinters: [] });
      throw new Error('未扫描到在线的精臣 WiFi 打印机（仅 K3W 等 WiFi 机型支持）');
    }
    const rawInfo = res?.resultAck?.info;
    const arr = Array.isArray(rawInfo)
      ? rawInfo
      : typeof rawInfo === 'string' && rawInfo.trim().startsWith('[')
        ? JSON.parse(rawInfo)
        : [];
    const list = arr
      .filter((item: any) => item && typeof item.deviceName === 'string')
      .map((item: any) => ({
        deviceName: String(item.deviceName),
        tcpPort: Number(item.tcpPort) || 9100,
        ipAddress: typeof item.ipAddress === 'string' ? item.ipAddress : undefined
      }));
    this.setState({ wifiPrinters: list });
    return list;
  }

  public async connectWifiPrinter(deviceName: string, tcpPort: number): Promise<boolean> {
    await this.openSocket();
    const res = await this.sendCommand('connectWifiPrinter', {
      printerName: deviceName,
      port: tcpPort
    });
    const code = parseErrorCode(res?.resultAck?.errorCode);
    if (code !== 0 || res?.resultAck?.result === false) {
      throw new Error(`连接 WiFi 打印机 ${deviceName} 失败：${formatNiimbotError(code, res?.resultAck?.info)}`);
    }
    this.setState({
      selectedPrinter: deviceName,
      connectionType: 'wifi',
      printerConnected: true,
      coverOpen: null,
      detectedHardwareMode: null,
      ribbonRfidStatus: null,
      lastError: null
    });
    const initRes = await this.sendCommand('initSdk', { fontDir: '' });
    const initCode = parseErrorCode(initRes?.resultAck?.errorCode);
    if (initCode !== 0) {
      throw new Error(`初始化精臣 SDK 失败：${formatNiimbotError(initCode, initRes?.resultAck?.info)}`);
    }
    this.setState({ sdkInitialized: true, lastError: null, failedStep: null });
    return true;
  }

  public async disconnectPrinter(): Promise<void> {
    if (this.ws && this.ws.readyState === WebSocket.OPEN && this.state.printerConnected) {
      try {
        await this.sendCommand('closePrinter', undefined, 3000);
      } catch {
        // ignore close errors
      }
    }
    this.setState({
      printerConnected: false,
      sdkInitialized: false,
      coverOpen: null,
      detectedHardwareMode: null,
      ribbonRfidStatus: null
    });
  }

  private async drawPayloadToBoard(payload: B32DrawingBoardPayload): Promise<void> {
    const boardRes = await this.sendCommand('InitDrawingBoard', payload.board);
    const boardCode = parseErrorCode(boardRes?.resultAck?.errorCode);
    if (boardCode !== 0) {
      throw new Error(`初始化打印画板失败：${formatNiimbotError(boardCode, boardRes?.resultAck?.info)}`);
    }

    for (const el of payload.elements) {
      let apiName = '';
      switch (el.type) {
        case 'text':
          apiName = 'DrawLableText';
          break;
        case 'qrCode':
          apiName = 'DrawLableQrCode';
          break;
        case 'line':
          apiName = 'DrawLableLine';
          break;
        case 'graph':
          apiName = 'DrawLableGraph';
          break;
        case 'image':
          apiName = 'DrawLableImage';
          break;
      }
      const res = await this.sendCommand(apiName, el.json);
      const code = parseErrorCode(res?.resultAck?.errorCode);
      if (code !== 0) {
        throw new Error(`绘制标签元素失败：${formatNiimbotError(code, res?.resultAck?.info)}`);
      }
    }
  }

  /**
   * 调用精臣 SDK 实时渲染 B32 300dpi 预览图 (displayScale = 11.81)
   */
  public async generatePreview(
    item: BadgePrintItem,
    options: {
      sizePreset: BadgeSizePresetId;
      styleMode: BadgeStyleMode;
      settings?: Partial<NiimbotB32Settings>;
      template?: B32LabelTemplate;
    }
  ): Promise<string> {
    if (!this.state.wsConnected || !this.state.printerConnected || !this.state.sdkInitialized) {
      await this.connectAndPrepare();
    }

    const mergedSettings: NiimbotB32Settings = {
      ...loadNiimbotB32Settings(),
      ...(options.settings || {})
    };
    const profile = getNiimbotPrinterProfile(mergedSettings.printerModel);

    const payload = await buildB32DrawingPayload(item, {
      sizePreset: options.sizePreset,
      styleMode: options.styleMode,
      rotate: mergedSettings.rotate,
      renderMode: mergedSettings.renderMode,
      offsetXMm: mergedSettings.offsetXMm,
      offsetYMm: mergedSettings.offsetYMm,
      template: options.template,
      printerModel: profile.id
    });

    await this.drawPayloadToBoard(payload);

    // 官方 Print.ts: displayScale 位于报文顶层（而非 parameter 内）
    const previewRes = await this.sendRawRequest({
      apiName: 'generateImagePreviewImage',
      displayScale: profile.dpiScale
    });
    const code = parseErrorCode(previewRes?.resultAck?.errorCode);
    if (code !== 0 || !previewRes?.resultAck?.info) {
      throw new Error(`生成 ${profile.shortLabel} 预览图失败：${formatNiimbotError(code, previewRes?.resultAck?.info)}`);
    }

    const parsed =
      typeof previewRes.resultAck.info === 'string'
        ? JSON.parse(previewRes.resultAck.info)
        : previewRes.resultAck.info;

    if (!parsed?.ImageData) {
      throw new Error('精臣 SDK 未返回预览图像数据');
    }

    return `data:image/png;base64,${parsed.ImageData}`;
  }

  public async cancelJob(): Promise<void> {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return;
    try {
      // 官方 Print.ts: cancelJob 底层发送 apiName: "stopPrint"
      await this.sendCommand('stopPrint', undefined, 4000);
    } catch {
      // ignore
    }
    this.setState({ isPrinting: false, printProgress: null });
  }

  /**
   * 执行精臣打印机批量/单张直打任务（自动适配所选机型热敏/热转印模式、浓度区间与 DPI）
   */
  public async printBadges(
    items: BadgePrintItem[],
    options: {
      sizePreset: BadgeSizePresetId;
      styleMode: BadgeStyleMode;
      copies?: number;
      settings?: Partial<NiimbotB32Settings>;
      template?: B32LabelTemplate;
      onProgress?: (progress: NiimbotPrintProgress) => void;
    }
  ): Promise<void> {
    if (!items || items.length === 0) return;
    if (this.state.isPrinting) {
      throw new Error('当前已有精臣打印任务正在进行中，请等待完成或取消后再试');
    }

    const mergedSettings: NiimbotB32Settings = {
      ...loadNiimbotB32Settings(),
      ...(options.settings || {})
    };
    const profile = getNiimbotPrinterProfile(mergedSettings.printerModel);
    const effectivePrintMode: NiimbotPrintMode = profile.allowManualPrintMode
      ? mergedSettings.printMode
      : profile.printMode;
    const effectiveDensity = Math.max(
      profile.minDensity,
      Math.min(profile.maxDensity, Math.round(mergedSettings.density))
    );

    if (!this.state.wsConnected || !this.state.printerConnected || !this.state.sdkInitialized) {
      await this.connectAndPrepare();
    }

    const copiesPerPage = Math.max(1, Math.min(20, Math.floor(options.copies || 1)));
    const totalPages = items.length;
    const totalCount = totalPages * copiesPerPage;

    // 预先构建全部页面画板数据，避免打印中途因图像转换延迟导致走纸等待
    const payloads: B32DrawingBoardPayload[] = [];
    for (const item of items) {
      payloads.push(
        await buildB32DrawingPayload(item, {
          sizePreset: options.sizePreset,
          styleMode: options.styleMode,
          rotate: mergedSettings.rotate,
          renderMode: mergedSettings.renderMode,
          offsetXMm: mergedSettings.offsetXMm,
          offsetYMm: mergedSettings.offsetYMm,
          template: options.template,
          printerModel: profile.id
        })
      );
    }

    const initialProgress: NiimbotPrintProgress = {
      currentPage: 0,
      totalPages,
      currentCopy: 0,
      copiesPerPage,
      completedTotal: 0,
      totalCount
    };

    this.setState({ isPrinting: true, printProgress: initialProgress, lastError: null });
    options.onProgress?.(initialProgress);

    let nextIndexToSubmit = 0;
    let isSubmittingPage = false;

    const firstBoard = payloads[0]?.board;
    const headWidthMm = firstBoard
      ? firstBoard.rotate === 90 || firstBoard.rotate === 270
        ? firstBoard.height
        : firstBoard.width
      : 0;

    await new Promise<void>((resolve, reject) => {
      let finished = false;
      let idleTimer: number | null = null;
      let lastServerReply = '';

      const clearIdleTimer = () => {
        if (idleTimer !== null) {
          window.clearTimeout(idleTimer);
          idleTimer = null;
        }
      };

      const releaseStuckJob = () => {
        if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return;
        try {
          const stopPayload = { apiName: 'stopPrint' };
          this.appendTrace('TX', 'stopPrint', stopPayload);
          this.ws.send(JSON.stringify(stopPayload));
          const endPayload = { apiName: 'endJob' };
          this.appendTrace('TX', 'endJob', endPayload);
          this.ws.send(JSON.stringify(endPayload));
        } catch {
          // ignore cleanup socket errors
        }
      };

      const buildTimeoutDiagnostic = (stageLabel: string): string => {
        const modeText = effectivePrintMode === 2 ? '热转印(mode=2)' : '热敏(mode=1)';
        const sizeText = firstBoard
          ? `${firstBoard.width}×${firstBoard.height}mm / 旋转${firstBoard.rotate}°`
          : '';
        const reasons: string[] = [];
        if (effectivePrintMode === 1) {
          reasons.push('若实际机器是 B32/B50/M2 等热转印机型，请把上方「打印机型号」切换为对应热转印机型（发送热敏 mode=1 会导致热转印机不出纸）');
        } else {
          reasons.push('若实际机器是 B21/B1/B3S/K3/B11 等热敏机型，请切换为对应热敏机型；若确为热转印机请检查碳带芯片与装纸定位');
        }
        if (headWidthMm > profile.maxWidthMm) {
          reasons.push(`当前出纸宽度 ${headWidthMm}mm 超过 ${profile.shortLabel} 打印头限宽 ${profile.maxWidthMm}mm，请将「出纸方向」改为 90° 或缩小画板宽度`);
        }
        reasons.push('确认打印机走纸类型与机内纸卷一致，可按机身走纸键校准一张后重试');
        const hint = lastServerReply ? `；最后回包：${lastServerReply}` : '';
        return `${profile.shortLabel} 在「${stageLabel}」超时无出纸回包（当前发送：${modeText}、浓度${effectiveDensity}、${sizeText}${hint}）。已自动终止卡住的作业，请核对：① ${reasons.join('；② ')}。`;
      };

      const armIdleTimer = (stageLabel: string, timeoutMs = 15000) => {
        clearIdleTimer();
        idleTimer = window.setTimeout(() => {
          if (finished) return;
          releaseStuckJob();
          finish(new Error(buildTimeoutDiagnostic(stageLabel)));
        }, timeoutMs);
      };

      const finish = (err?: Error) => {
        if (finished) return;
        finished = true;
        clearIdleTimer();
        this.printMessageListeners.delete(listener);
        if (err) {
          this.setState({ isPrinting: false, printProgress: null, lastError: err.message });
          reject(err);
        } else {
          this.setState({ isPrinting: false, printProgress: null, lastError: null });
          resolve();
        }
      };

      const submitNextPage = async () => {
        if (finished || isSubmittingPage || nextIndexToSubmit >= payloads.length) return;
        const pageIdx = nextIndexToSubmit;
        nextIndexToSubmit += 1;
        isSubmittingPage = true;
        try {
          armIdleTimer(`绘制第 ${pageIdx + 1} 页`, 15000);
          await this.drawPayloadToBoard(payloads[pageIdx]);
          if (finished) return;

          if (!this.ws || this.ws.readyState !== WebSocket.OPEN) {
            throw new Error('打印过程中与精臣服务断开连接');
          }

          // 严格对齐官方 Print.ts commitJob 报文结构：
          // 不传 printData: null，且 printerImageProcessingInfo 为纯对象 { printQuantity }
          const commitPayload = {
            apiName: 'commitJob',
            parameter: {
              printerImageProcessingInfo: {
                printQuantity: copiesPerPage
              }
            }
          };
          this.appendTrace('TX', 'commitJob', commitPayload);
          this.ws.send(JSON.stringify(commitPayload));
          armIdleTimer(`等待 ${profile.shortLabel} 出纸（第 ${pageIdx + 1} 页）`, 20000);
        } catch (err: any) {
          try {
            await this.sendCommand('endJob', undefined, 3000);
          } catch {
            // ignore
          }
          finish(err instanceof Error ? err : new Error(String(err)));
        } finally {
          isSubmittingPage = false;
        }
      };

      const listener = async (msg: SdkResponseMessage) => {
        if (finished) return;
        const ack = msg?.resultAck;
        if (!ack) return;

        // 关注打印作业及状态上报通道（commitJob / startJob / stopPrint / printStatus / 匿名事件）
        if (
          msg.apiName &&
          msg.apiName !== 'commitJob' &&
          msg.apiName !== 'startJob' &&
          msg.apiName !== 'stopPrint' &&
          msg.apiName !== 'printStatus'
        ) {
          return;
        }

        try {
          lastServerReply = `${msg.apiName || 'ack'}: ${JSON.stringify(ack).slice(0, 140)}`;
        } catch {
          // ignore
        }

        if (ack.errorCode !== undefined && ack.errorCode !== null) {
          const errCode = parseErrorCode(ack.errorCode);
          if (errCode !== 0) {
            try {
              await this.sendCommand('endJob', undefined, 3000);
            } catch {
              // ignore
            }
            finish(new Error(formatNiimbotError(errCode, typeof ack.info === 'string' ? ack.info : undefined)));
            return;
          }
        }

        // 严格对齐官方 HomeLogic.ts：
        // startJob 成功后以及每页缓冲完成后，服务推送 { apiName: "commitJob", resultAck: { errorCode: 0, info: "commitJob ok!" } }
        // 收到该信号后才依次绘制并提交下一页
        if (msg.apiName === 'commitJob' && typeof ack.info === 'string' && ack.info.includes('commitJob ok')) {
          armIdleTimer(`等待 ${profile.shortLabel} 出纸完成`, 20000);
          await submitNextPage();
          return;
        }

        // 解析打印页数/份数进度（同时兼容 V4.0.6 新字段与历史字段）
        const completedPages =
          ack.printPages != null
            ? Number(ack.printPages)
            : ack.printQuantity != null
              ? Number(ack.printQuantity)
              : null;
        const completedCopies =
          ack.printCopies != null
            ? Number(ack.printCopies)
            : ack.onPrintPageCompleted != null
              ? Number(ack.onPrintPageCompleted)
              : null;

        if (completedPages !== null && completedCopies !== null) {
          armIdleTimer(`打印进度 ${completedPages}/${totalPages}`, 20000);
          const completedTotal = Math.min(
            totalCount,
            Math.max(0, (completedPages - 1) * copiesPerPage + completedCopies)
          );
          const progress: NiimbotPrintProgress = {
            currentPage: completedPages,
            totalPages,
            currentCopy: completedCopies,
            copiesPerPage,
            completedTotal,
            totalCount
          };
          this.setState({ printProgress: progress });
          options.onProgress?.(progress);

          if (completedPages >= totalPages && completedCopies >= copiesPerPage) {
            try {
              await this.sendCommand('endJob', undefined, 5000);
            } catch {
              // ignore endJob timeout after last page finished
            }
            finish();
          }
        }
      };

      this.printMessageListeners.add(listener);

      // 严格按官方 HomeLogic.ts V4.0.6 流程：先挂监听器 -> startJob -> 等待服务推送 "commitJob ok!" 触发首张绘制提交
      armIdleTimer('启动打印任务 startJob', 12000);
      this.sendCommand('startJob', {
        printDensity: effectiveDensity,
        printLabelType: mergedSettings.paperType,
        printMode: effectivePrintMode,
        count: totalCount
      })
        .then((startRes) => {
          const startCode = parseErrorCode(startRes?.resultAck?.errorCode);
          const currentName = this.state.selectedPrinter;
          if (startCode !== 0) {
            const rawInfo = typeof startRes?.resultAck?.info === 'string' ? startRes.resultAck.info : '';
            if (rawInfo.toLowerCase().includes('setprintmode')) {
              if (currentName) {
                this.setState({
                  hardwareModeByPrinter: {
                    ...this.state.hardwareModeByPrinter,
                    [currentName]: effectivePrintMode === 1 ? 'thermal_transfer' : 'thermal'
                  }
                });
              }
              const modeDesc = effectivePrintMode === 2 ? '热转印 (mode=2)' : '热敏 (mode=1)';
              const otherPrinters = this.state.printers
                .filter((p) => p.name !== this.state.selectedPrinter)
                .map((p) => `${p.name}(端口${p.port})`);
              const switchTip =
                otherPrinters.length > 0
                  ? `，或在下方「已连接的 USB 打印机」中切换至 ${otherPrinters.join(' / ')}`
                  : '';
              finish(
                new Error(
                  `设备 ${this.state.selectedPrinter || '当前打印机'} 拒绝了「${modeDesc}」模式 (${rawInfo})：当前实际连接的设备与上方所选「${profile.shortLabel}」模式不匹配，请切换为对应的${effectivePrintMode === 1 ? '热转印机型（如 B32/B50/M2）' : '热敏机型（如 B21/B3S/K3）'}${switchTip}。`
                )
              );
              return;
            }
            finish(
              new Error(
                `启动打印任务失败：${formatNiimbotError(startCode, rawInfo || undefined)}`
              )
            );
            return;
          }
          if (currentName) {
            this.setState({
              hardwareModeByPrinter: {
                ...this.state.hardwareModeByPrinter,
                [currentName]: effectivePrintMode === 2 ? 'thermal_transfer' : 'thermal'
              }
            });
          }
          // startJob 返回成功后，等待 jcPrinterSdk 推送首个 "commitJob ok!" 触发第 1 页绘制
          if (nextIndexToSubmit === 0 && !isSubmittingPage) {
            armIdleTimer('等待打印机准备就绪 (commitJob ok!)', 12000);
          }
        })
        .catch((err) => {
          finish(err instanceof Error ? err : new Error(String(err)));
        });
    });
  }
}

export const niimbotB32Client = new NiimbotB32Client();
