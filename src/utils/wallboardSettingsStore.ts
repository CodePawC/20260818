export type WallboardThemePresetId =
  | 'apple_light'
  | 'clinical_sky'
  | 'eyecare_warm'
  | 'titanium_mist';

export type WallboardFontPresetId =
  | 'system_sf'
  | 'yahei_sharp'
  | 'formal_serif'
  | 'mono_precision';

export type WallboardLogoSize = 'sm' | 'md' | 'lg';
export type WallboardLogoBgStyle = 'transparent' | 'white' | 'accent';
export type WallboardLogoFit = 'contain' | 'cover';
export type WallboardCardSurfaceStyle = 'standard' | 'crisp' | 'elevated';
export type WallboardMetricFontScale = 'compact' | 'standard' | 'large';
export type WallboardColumnLayoutId = 'balanced' | 'ai_focus' | 'wide_wings';

export type WallboardPerspectiveId =
  | 'engineer'
  | 'dean'
  | 'supervisor'
  | 'department'
  | 'annual'
  | 'accreditation'
  | 'roi';

export type WallboardDepartmentMode = 'rotate_priority' | 'locked';

export interface WallboardPerspectiveMeta {
  id: WallboardPerspectiveId;
  shortName: string;
  label: string;
  headerTitle: string;
  headerSubtitle: string;
  audience: string;
  desc: string;
}

export const WALLBOARD_PERSPECTIVES: WallboardPerspectiveMeta[] = [
  {
    id: 'engineer',
    shortName: '工程师运维',
    label: '工程师实时运维视角',
    headerTitle: 'AI 医学装备态势感知指挥大屏',
    headerSubtitle: '全院装备态势感知 · 供气与维修双轨值守 · AI 主动风险研判',
    audience: '医工处值班室 / 维修调度中心',
    desc: '双轨值班、气体站与层流 9 机组遥测、AI 态势中枢、急救调配池与楼层热力全景',
  },
  {
    id: 'dean',
    shortName: '院长决策',
    label: '院长决策视角',
    headerTitle: '医院医学装备宏观决策指挥大屏',
    headerSubtitle: '全院资产规模 · 生命支持完好红线 · 维保投入产出与院务决策摘要',
    audience: '院长办公会 / 行政大厅主屏',
    desc: '资产总值结构、核心完好率、维保占原值比、重点临床片区健康榜与高管决策要点',
  },
  {
    id: 'supervisor',
    shortName: '主管调度',
    label: '科主任 / 主管视角',
    headerTitle: '医工运维效能与班组 SLA 调度大屏',
    headerSubtitle: 'P1-P4 响应履约 · 班组工单负荷 · 积压督办与平均修复时长监测',
    audience: '医工科长办公室 / 晨会调度屏',
    desc: '工单闭环率、MTTR 修复时长、SLA 四级达成率、工程师绩效负荷与超时督办清单',
  },
  {
    id: 'department',
    shortName: '临床科室',
    label: '临床科室保障视角',
    headerTitle: '临床科室医学装备专属保障大屏',
    headerSubtitle: '本科室在用装备健康 · 报修实时进度 · 急救借调倒计时与责任医工直联',
    audience: 'ICU / 手术室 / 急诊 / 重点临床护士站',
    desc: '支持锁定单科室专屏投屏或重点临床科室自动轮播，透明呈现本科室设备与维修状态',
  },
  {
    id: 'annual',
    shortName: '年度总结',
    label: '年度总结汇报视角',
    headerTitle: '年度医学装备运维保障战报大屏',
    headerSubtitle: '全年运保里程碑 · 月度故障与 AI 压降复盘 · 降本增效与优秀保障榜',
    audience: '年终总结大会 / 职代会 / 领导视察汇报',
    desc: '全年修复闭环总览、12 个月故障与预维压降复盘、服务科室贡献榜与工程师荣誉榜',
  },
  {
    id: 'accreditation',
    shortName: '三甲迎检',
    label: '三甲评审迎检视角',
    headerTitle: '三级甲等医院装备评审合规全景大屏',
    headerSubtitle: '国家三甲评审红线 100% 达标墙 · 特种与射线装置定检 · 计量强检零盲区',
    audience: '三甲等级评审现场 / 质控迎检汇报屏',
    desc: '生命支持/特种/射线/层流/气站/不良事件全条款合规率与评审风险零盲区核查',
  },
  {
    id: 'roi',
    shortName: '大型效益',
    label: '大型设备效益与成本视角',
    headerTitle: '大型医学装备效益与止损决策大屏',
    headerSubtitle: '单机维保原值比 30% 止损红线 · 役龄衰减梯队 · 更新换代与跨科共享测算',
    audience: '装备管理委员会 / 财务绩效分析会',
    desc: '高值资产原值结构、役龄与维保比散点红线预警、淘汰更新预算建议与共享效益',
  },
];

export const WALLBOARD_PERSPECTIVE_MAP: Record<WallboardPerspectiveId, WallboardPerspectiveMeta> =
  WALLBOARD_PERSPECTIVES.reduce(
    (acc, item) => {
      acc[item.id] = item;
      return acc;
    },
    {} as Record<WallboardPerspectiveId, WallboardPerspectiveMeta>
  );

export interface WallboardSettings {
  // 1. 品牌与主标题
  hospitalName: string;
  mainTitle: string;
  subtitle: string;
  showSubtitle: boolean;
  logoDataUrl: string; // base64 Data URL; empty string uses built-in radar emblem
  logoSize: WallboardLogoSize;
  logoBgStyle: WallboardLogoBgStyle;
  logoFit: WallboardLogoFit;

  // 2. 配色与卡片质感
  themePreset: WallboardThemePresetId;
  accentColor: string;
  cardSurfaceStyle: WallboardCardSurfaceStyle;

  // 3. 字体与字号
  fontFamily: WallboardFontPresetId;
  titleFontSizePx: number; // 16 - 26
  clockFontSizePx: number; // 22 - 36
  metricFontScale: WallboardMetricFontScale;
  autoFitResolution: boolean; // 按 1920x1080 逻辑基准自动等比适配 1366P/1080P/2K/4K
  displayScale: number; // 0.9 | 0.95 | 1 | 1.05 | 1.1（在自适应基础上进行远距微调）

  // 4. 布局与 7x24 运控策略（医院大屏成功实践）
  columnLayout: WallboardColumnLayoutId;
  refreshIntervalSec: number; // 15 | 30 | 60 | 120
  defaultMuted: boolean;
  showHeaderAlerts: boolean;
  showClockSeconds: boolean;
  keepScreenAwake: boolean;
  screenBurnInProtection: boolean;
  announcementEnabled: boolean;
  announcementText: string;

  // 5. 多视角分屏投屏与自动轮播策略
  defaultPerspective: WallboardPerspectiveId;
  carouselEnabled: boolean;
  carouselPerspectives: WallboardPerspectiveId[];
  carouselIntervalSec: number; // 30 | 60 | 120 | 300
  departmentMode: WallboardDepartmentMode;
  lockedDepartment: string;

  updatedAt?: string;
}

export interface WallboardThemeTokens {
  id: WallboardThemePresetId;
  name: string;
  desc: string;
  canvasBg: string;
  headerBg: string;
  headerBorder: string;
  cardBorder: string;
  defaultAccent: string;
  accentSoftBg: string;
  textPrimary: string;
  textSecondary: string;
}

export const WALLBOARD_THEME_PRESETS: Record<WallboardThemePresetId, WallboardThemeTokens> = {
  apple_light: {
    id: 'apple_light',
    name: '苹果纯白经典',
    desc: '明亮清晰 · 门诊/医工中心标准推荐',
    canvasBg: '#F4F6F9',
    headerBg: '#FFFFFF',
    headerBorder: '#E2E8F0',
    cardBorder: '#E5E5EA',
    defaultAccent: '#0071E3',
    accentSoftBg: '#EFF6FF',
    textPrimary: '#0F172A',
    textSecondary: '#64748B',
  },
  clinical_sky: {
    id: 'clinical_sky',
    name: '医工清透冰蓝',
    desc: '冷调清透 · 强化三甲医疗科技氛围',
    canvasBg: '#EDF4FB',
    headerBg: '#FAFDFE',
    headerBorder: '#D4E4F4',
    cardBorder: '#D8E6F3',
    defaultAccent: '#0284C7',
    accentSoftBg: '#E0F2FE',
    textPrimary: '#0C1E33',
    textSecondary: '#54708C',
  },
  eyecare_warm: {
    id: 'eyecare_warm',
    name: '低蓝光护眼暖白',
    desc: '柔光降眩 · 适合 24H 值班室长时间盯屏',
    canvasBg: '#F5F3EE',
    headerBg: '#FCFBF8',
    headerBorder: '#E6E1D6',
    cardBorder: '#E5E0D5',
    defaultAccent: '#0F766E',
    accentSoftBg: '#CCFBF1',
    textPrimary: '#1C1917',
    textSecondary: '#6B655D',
  },
  titanium_mist: {
    id: 'titanium_mist',
    name: '钛金星灰高对比',
    desc: '高对比边界 · 适合大间距 LED 拼接屏',
    canvasBg: '#E9EDF2',
    headerBg: '#F8FAFC',
    headerBorder: '#CBD5E1',
    cardBorder: '#D1D9E4',
    defaultAccent: '#1D4ED8',
    accentSoftBg: '#DBEAFE',
    textPrimary: '#0B1120',
    textSecondary: '#475569',
  },
};

export const WALLBOARD_ACCENT_SWATCHES: Array<{ name: string; color: string }> = [
  { name: '苹果蓝', color: '#0071E3' },
  { name: '临床青', color: '#0284C7' },
  { name: '医工绿', color: '#0F766E' },
  { name: '指挥蓝', color: '#1D4ED8' },
  { name: '智算靛', color: '#4F46E5' },
  { name: '院徽红', color: '#C81E1E' },
];

export const WALLBOARD_FONT_PRESETS: Record<
  WallboardFontPresetId,
  { id: WallboardFontPresetId; name: string; desc: string; cssFamily: string }
> = {
  system_sf: {
    id: 'system_sf',
    name: '苹方 / SF Pro 现代无衬线',
    desc: '默认推荐 · 苹果高精排印质感',
    cssFamily:
      '-apple-system, BlinkMacSystemFont, "SF Pro Display", "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", sans-serif',
  },
  yahei_sharp: {
    id: 'yahei_sharp',
    name: '微软雅黑 / 思源高锐屏显',
    desc: 'Windows 电视/大屏远距锐利易读',
    cssFamily:
      '"Microsoft YaHei", "Noto Sans SC", "Source Han Sans SC", "PingFang SC", sans-serif',
  },
  formal_serif: {
    id: 'formal_serif',
    name: '典雅政务衬线（评审汇报）',
    desc: '三甲评审迎检 · 庄重权威标题风格',
    cssFamily:
      '"Songti SC", "STSong", "Noto Serif SC", "SimSun", Georgia, serif',
  },
  mono_precision: {
    id: 'mono_precision',
    name: '精密数字监控风',
    desc: '强化数据列对齐 · 指挥台仪表风',
    cssFamily:
      '"SF Mono", ui-monospace, "JetBrains Mono", "PingFang SC", "Microsoft YaHei", monospace',
  },
};

export const WALLBOARD_LAYOUT_PRESETS: Record<
  WallboardColumnLayoutId,
  { id: WallboardColumnLayoutId; name: string; ratioLabel: string; desc: string; gridClass: string }
> = {
  balanced: {
    id: 'balanced',
    name: '左右等宽均衡（推荐）',
    ratioLabel: '3.4 : 5.2 : 3.4',
    desc: '左右两侧严格等宽，居中 AI 态势与 5 列三甲指标视野开阔',
    gridClass: 'grid-cols-[3.4fr_5.2fr_3.4fr]',
  },
  ai_focus: {
    id: 'ai_focus',
    name: 'AI 中枢宽幅强化',
    ratioLabel: '3.1 : 5.8 : 3.1',
    desc: '左右对称收窄，进一步放大中间 AI 雷达、时序与不良事件图表',
    gridClass: 'grid-cols-[3.1fr_5.8fr_3.1fr]',
  },
  wide_wings: {
    id: 'wide_wings',
    name: '双翼监测加宽',
    ratioLabel: '3.7 : 4.6 : 3.7',
    desc: '左右对称加宽，突出气体站/层流机组与全院楼层热力全景',
    gridClass: 'grid-cols-[3.7fr_4.6fr_3.7fr]',
  },
};

export const WALLBOARD_ANNOUNCEMENT_TEMPLATES: Array<{ label: string; text: string }> = [
  {
    label: '三甲评审迎检',
    text: '欢迎三级甲等医院评审专家组莅临医学工程处指导工作 · 全院生命支持与特种射线装备 100% 实时在线受控',
  },
  {
    label: '节假日应急值守',
    text: '节假日期间医学工程处实行 24 小时双轨在岗值守 · 急救设备应急调配池随时响应全院临床需求',
  },
  {
    label: '专项巡检提示',
    text: '医用气体站、洁净手术部层流机房及高压氧舱压缩空气质量已纳入自动巡检监测 · 异常秒级声光预警',
  },
];

export const DEFAULT_WALLBOARD_SETTINGS: WallboardSettings = {
  hospitalName: '五莲县人民医院',
  mainTitle: 'AI 医学装备态势感知指挥大屏',
  subtitle: '全院装备态势感知 · 供气与维修双轨值守 · AI 主动风险研判',
  showSubtitle: true,
  logoDataUrl: '',
  logoSize: 'md',
  logoBgStyle: 'transparent',
  logoFit: 'contain',

  themePreset: 'apple_light',
  accentColor: '#0071E3',
  cardSurfaceStyle: 'standard',

  fontFamily: 'system_sf',
  titleFontSizePx: 19,
  clockFontSizePx: 28,
  metricFontScale: 'standard',
  autoFitResolution: true,
  displayScale: 1,

  columnLayout: 'balanced',
  refreshIntervalSec: 30,
  defaultMuted: false,
  showHeaderAlerts: true,
  showClockSeconds: true,
  keepScreenAwake: true,
  screenBurnInProtection: true,
  announcementEnabled: false,
  announcementText: WALLBOARD_ANNOUNCEMENT_TEMPLATES[0].text,

  defaultPerspective: 'engineer',
  carouselEnabled: false,
  carouselPerspectives: ['engineer', 'dean', 'supervisor', 'accreditation'],
  carouselIntervalSec: 60,
  departmentMode: 'rotate_priority',
  lockedDepartment: '',
};

export const WALLBOARD_SETTINGS_STORAGE_KEY = 'medtech_wallboard_settings_v1';
export const WALLBOARD_SETTINGS_UPDATED_EVENT = 'medtech_wallboard_settings_updated_v1';

const HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/;

export function normalizeWallboardSettings(
  raw?: Partial<WallboardSettings> | null
): WallboardSettings {
  const input = raw && typeof raw === 'object' ? raw : {};

  const themePreset: WallboardThemePresetId =
    input.themePreset && input.themePreset in WALLBOARD_THEME_PRESETS
      ? input.themePreset
      : DEFAULT_WALLBOARD_SETTINGS.themePreset;

  const fontFamily: WallboardFontPresetId =
    input.fontFamily && input.fontFamily in WALLBOARD_FONT_PRESETS
      ? input.fontFamily
      : DEFAULT_WALLBOARD_SETTINGS.fontFamily;

  const columnLayout: WallboardColumnLayoutId =
    input.columnLayout && input.columnLayout in WALLBOARD_LAYOUT_PRESETS
      ? input.columnLayout
      : DEFAULT_WALLBOARD_SETTINGS.columnLayout;

  const logoSize: WallboardLogoSize =
    input.logoSize === 'sm' || input.logoSize === 'md' || input.logoSize === 'lg'
      ? input.logoSize
      : DEFAULT_WALLBOARD_SETTINGS.logoSize;

  const logoBgStyle: WallboardLogoBgStyle =
    input.logoBgStyle === 'transparent' ||
    input.logoBgStyle === 'white' ||
    input.logoBgStyle === 'accent'
      ? input.logoBgStyle
      : DEFAULT_WALLBOARD_SETTINGS.logoBgStyle;

  const logoFit: WallboardLogoFit =
    input.logoFit === 'contain' || input.logoFit === 'cover'
      ? input.logoFit
      : DEFAULT_WALLBOARD_SETTINGS.logoFit;

  const cardSurfaceStyle: WallboardCardSurfaceStyle =
    input.cardSurfaceStyle === 'standard' ||
    input.cardSurfaceStyle === 'crisp' ||
    input.cardSurfaceStyle === 'elevated'
      ? input.cardSurfaceStyle
      : DEFAULT_WALLBOARD_SETTINGS.cardSurfaceStyle;

  const metricFontScale: WallboardMetricFontScale =
    input.metricFontScale === 'compact' ||
    input.metricFontScale === 'standard' ||
    input.metricFontScale === 'large'
      ? input.metricFontScale
      : DEFAULT_WALLBOARD_SETTINGS.metricFontScale;

  const titleFontSizePx = Math.max(
    15,
    Math.min(26, Math.round(Number(input.titleFontSizePx) || DEFAULT_WALLBOARD_SETTINGS.titleFontSizePx))
  );
  const clockFontSizePx = Math.max(
    20,
    Math.min(36, Math.round(Number(input.clockFontSizePx) || DEFAULT_WALLBOARD_SETTINGS.clockFontSizePx))
  );

  const allowedScales = [0.85, 0.9, 0.95, 1, 1.05, 1.1];
  const rawScale = Number(input.displayScale);
  const displayScale = allowedScales.includes(rawScale) ? rawScale : 1;

  const allowedRefresh = [15, 30, 60, 120];
  const rawRefresh = Number(input.refreshIntervalSec);
  const refreshIntervalSec = allowedRefresh.includes(rawRefresh) ? rawRefresh : 30;

  const accentColor =
    typeof input.accentColor === 'string' && HEX_COLOR_RE.test(input.accentColor)
      ? input.accentColor
      : WALLBOARD_THEME_PRESETS[themePreset].defaultAccent;

  const logoDataUrl =
    typeof input.logoDataUrl === 'string' &&
    (input.logoDataUrl === '' || /^data:image\/(png|jpeg|jpg|webp|gif|svg\+xml);base64,/i.test(input.logoDataUrl))
      ? input.logoDataUrl
      : '';

  return {
    hospitalName:
      typeof input.hospitalName === 'string' && input.hospitalName.trim()
        ? input.hospitalName.trim().slice(0, 40)
        : DEFAULT_WALLBOARD_SETTINGS.hospitalName,
    mainTitle:
      typeof input.mainTitle === 'string' && input.mainTitle.trim()
        ? input.mainTitle.trim().slice(0, 50)
        : DEFAULT_WALLBOARD_SETTINGS.mainTitle,
    subtitle:
      typeof input.subtitle === 'string'
        ? input.subtitle.trim().slice(0, 90)
        : DEFAULT_WALLBOARD_SETTINGS.subtitle,
    showSubtitle:
      typeof input.showSubtitle === 'boolean'
        ? input.showSubtitle
        : DEFAULT_WALLBOARD_SETTINGS.showSubtitle,
    logoDataUrl,
    logoSize,
    logoBgStyle,
    logoFit,

    themePreset,
    accentColor,
    cardSurfaceStyle,

    fontFamily,
    titleFontSizePx,
    clockFontSizePx,
    metricFontScale,
    autoFitResolution:
      typeof input.autoFitResolution === 'boolean'
        ? input.autoFitResolution
        : DEFAULT_WALLBOARD_SETTINGS.autoFitResolution,
    displayScale,

    columnLayout,
    refreshIntervalSec,
    defaultMuted:
      typeof input.defaultMuted === 'boolean'
        ? input.defaultMuted
        : DEFAULT_WALLBOARD_SETTINGS.defaultMuted,
    showHeaderAlerts:
      typeof input.showHeaderAlerts === 'boolean'
        ? input.showHeaderAlerts
        : DEFAULT_WALLBOARD_SETTINGS.showHeaderAlerts,
    showClockSeconds:
      typeof input.showClockSeconds === 'boolean'
        ? input.showClockSeconds
        : DEFAULT_WALLBOARD_SETTINGS.showClockSeconds,
    keepScreenAwake:
      typeof input.keepScreenAwake === 'boolean'
        ? input.keepScreenAwake
        : DEFAULT_WALLBOARD_SETTINGS.keepScreenAwake,
    screenBurnInProtection:
      typeof input.screenBurnInProtection === 'boolean'
        ? input.screenBurnInProtection
        : DEFAULT_WALLBOARD_SETTINGS.screenBurnInProtection,
    announcementEnabled:
      typeof input.announcementEnabled === 'boolean'
        ? input.announcementEnabled
        : DEFAULT_WALLBOARD_SETTINGS.announcementEnabled,
    announcementText:
      typeof input.announcementText === 'string'
        ? input.announcementText.trim().slice(0, 140)
        : DEFAULT_WALLBOARD_SETTINGS.announcementText,

    defaultPerspective:
      input.defaultPerspective && input.defaultPerspective in WALLBOARD_PERSPECTIVE_MAP
        ? input.defaultPerspective
        : DEFAULT_WALLBOARD_SETTINGS.defaultPerspective,
    carouselEnabled:
      typeof input.carouselEnabled === 'boolean'
        ? input.carouselEnabled
        : DEFAULT_WALLBOARD_SETTINGS.carouselEnabled,
    carouselPerspectives:
      Array.isArray(input.carouselPerspectives) && input.carouselPerspectives.length > 0
        ? Array.from(
            new Set(
              input.carouselPerspectives.filter(
                (p): p is WallboardPerspectiveId =>
                  typeof p === 'string' && p in WALLBOARD_PERSPECTIVE_MAP
              )
            )
          )
        : [...DEFAULT_WALLBOARD_SETTINGS.carouselPerspectives],
    carouselIntervalSec: [30, 60, 120, 300].includes(Number(input.carouselIntervalSec))
      ? Number(input.carouselIntervalSec)
      : DEFAULT_WALLBOARD_SETTINGS.carouselIntervalSec,
    departmentMode:
      input.departmentMode === 'locked' || input.departmentMode === 'rotate_priority'
        ? input.departmentMode
        : DEFAULT_WALLBOARD_SETTINGS.departmentMode,
    lockedDepartment:
      typeof input.lockedDepartment === 'string' ? input.lockedDepartment.trim().slice(0, 48) : '',

    updatedAt: typeof input.updatedAt === 'string' ? input.updatedAt : undefined,
  };
}

export function buildWallboardPerspectiveUrl(
  perspective: WallboardPerspectiveId,
  options?: { dept?: string; rotate?: boolean }
): string {
  if (typeof window === 'undefined') {
    const params = new URLSearchParams({ mode: 'wallboard', view: perspective });
    if (perspective === 'department' && options?.dept) params.set('dept', options.dept);
    if (options?.rotate) params.set('rotate', '1');
    return `?${params.toString()}`;
  }
  const u = new URL(window.location.href);
  u.search = '';
  u.hash = '';
  u.searchParams.set('mode', 'wallboard');
  u.searchParams.set('view', perspective);
  if (perspective === 'department' && options?.dept) {
    u.searchParams.set('dept', options.dept);
  }
  if (options?.rotate) {
    u.searchParams.set('rotate', '1');
  }
  return u.toString();
}

export function loadWallboardSettings(): WallboardSettings {
  if (typeof window === 'undefined') return DEFAULT_WALLBOARD_SETTINGS;
  try {
    const raw = localStorage.getItem(WALLBOARD_SETTINGS_STORAGE_KEY);
    if (!raw) return DEFAULT_WALLBOARD_SETTINGS;
    return normalizeWallboardSettings(JSON.parse(raw));
  } catch {
    return DEFAULT_WALLBOARD_SETTINGS;
  }
}

export function saveWallboardSettingsLocal(
  settings: Partial<WallboardSettings>
): WallboardSettings {
  const normalized = normalizeWallboardSettings({
    ...settings,
    updatedAt: new Date().toISOString(),
  });
  if (typeof window !== 'undefined') {
    try {
      localStorage.setItem(WALLBOARD_SETTINGS_STORAGE_KEY, JSON.stringify(normalized));
      window.dispatchEvent(
        new CustomEvent(WALLBOARD_SETTINGS_UPDATED_EVENT, { detail: normalized })
      );
    } catch {
      // Ignore quota errors gracefully
    }
  }
  return normalized;
}

export async function fetchWallboardSettingsFromServer(): Promise<WallboardSettings | null> {
  try {
    const res = await fetch('/api/wallboard-settings');
    if (!res.ok) return null;
    const json = await res.json();
    if (json?.success && json?.data) {
      const normalized = normalizeWallboardSettings(json.data);
      saveWallboardSettingsLocal(normalized);
      return normalized;
    }
    return null;
  } catch {
    return null;
  }
}

export async function saveWallboardSettingsToServer(
  settings: WallboardSettings
): Promise<{ savedRemote: boolean; data: WallboardSettings }> {
  const localSaved = saveWallboardSettingsLocal(settings);
  try {
    const res = await fetch('/api/wallboard-settings', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(localSaved),
    });
    if (res.ok) {
      const json = await res.json();
      if (json?.success && json?.data) {
        const synced = normalizeWallboardSettings(json.data);
        saveWallboardSettingsLocal(synced);
        return { savedRemote: true, data: synced };
      }
    }
    return { savedRemote: false, data: localSaved };
  } catch {
    return { savedRemote: false, data: localSaved };
  }
}
