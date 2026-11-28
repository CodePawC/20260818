import { FontScale, applyFontScale, getStoredFontScale } from './fontSizeScale';
import { isUiSoundEnabled, setUiSoundEnabled } from './uiSoundEffects';

export type UiDensity = 'comfortable' | 'compact';
export type EyeCareMode = 'default' | 'warm' | 'cool';
export type SystemThemeId = 'apple_light' | 'apple_graphite' | 'nordic_slate' | 'warm_titanium';

export interface SystemThemeOption {
  id: SystemThemeId;
  label: string;
  subtitle: string;
  isDark: boolean;
  preview: {
    sidebar: string;
    header: string;
    canvas: string;
    card: string;
    accent: string;
    text: string;
  };
}

export const SYSTEM_THEME_OPTIONS: SystemThemeOption[] = [
  {
    id: 'apple_light',
    label: '苹果极简白',
    subtitle: '冷雾银灰侧栏 · 净白陶瓷画布 · 苹果蓝点亮',
    isDark: false,
    preview: {
      sidebar: '#F5F5F7',
      header: '#FFFFFF',
      canvas: '#FBFBFD',
      card: '#FFFFFF',
      accent: '#0066CC',
      text: '#1D1D1F'
    }
  },
  {
    id: 'apple_graphite',
    label: '深空曜石黑',
    subtitle: '曜石深灰质感 · 夜间值班低眩光 · 通透蓝光',
    isDark: true,
    preview: {
      sidebar: '#1D1D1F',
      header: '#1D1D1F',
      canvas: '#161617',
      card: '#242426',
      accent: '#2997FF',
      text: '#F5F5F7'
    }
  },
  {
    id: 'nordic_slate',
    label: '经典深蓝政企',
    subtitle: '沉稳午夜深栏 · 纯净高亮工作区 · 专业稳重',
    isDark: false,
    preview: {
      sidebar: '#141923',
      header: '#FFFFFF',
      canvas: '#F8FAFC',
      card: '#FFFFFF',
      accent: '#1D4ED8',
      text: '#0F172A'
    }
  },
  {
    id: 'warm_titanium',
    label: '钛金暖砂白',
    subtitle: '原色钛金暖灰 · 纸感温润底色 · 医工翡翠绿',
    isDark: false,
    preview: {
      sidebar: '#EFECE6',
      header: '#FAF8F5',
      canvas: '#F7F5F0',
      card: '#FFFFFF',
      accent: '#0F766E',
      text: '#1C1917'
    }
  }
];

export interface UserPersonalPreferences {
  theme: SystemThemeId;
  fontScale: FontScale;
  soundEnabled: boolean;
  density: UiDensity;
  eyeCare: EyeCareMode;
  reduceMotion: boolean;
  sidebarCollapsed: boolean;
}

const PREF_THEME_KEY = 'medtech_ui_theme';
const PREF_DENSITY_KEY = 'medtech_ui_density';
const PREF_EYECARE_KEY = 'medtech_eye_care_mode';
const PREF_REDUCE_MOTION_KEY = 'medtech_reduce_motion';
const SIDEBAR_COLLAPSED_KEY = 'med_sidebar_collapsed';

function isValidTheme(value: string | null): value is SystemThemeId {
  return (
    value === 'apple_light' ||
    value === 'apple_graphite' ||
    value === 'nordic_slate' ||
    value === 'warm_titanium'
  );
}

export function loadPersonalPreferences(): UserPersonalPreferences {
  let theme: SystemThemeId = 'apple_light';
  let density: UiDensity = 'comfortable';
  let eyeCare: EyeCareMode = 'default';
  let reduceMotion = false;
  let sidebarCollapsed = false;

  try {
    const t = localStorage.getItem(PREF_THEME_KEY);
    if (isValidTheme(t)) theme = t;

    const d = localStorage.getItem(PREF_DENSITY_KEY);
    if (d === 'comfortable' || d === 'compact') density = d;

    const e = localStorage.getItem(PREF_EYECARE_KEY);
    if (e === 'default' || e === 'warm' || e === 'cool') eyeCare = e;

    reduceMotion = localStorage.getItem(PREF_REDUCE_MOTION_KEY) === 'true';
    sidebarCollapsed = localStorage.getItem(SIDEBAR_COLLAPSED_KEY) === 'true';
  } catch {
    // ignore storage access errors
  }

  return {
    theme,
    fontScale: getStoredFontScale(),
    soundEnabled: isUiSoundEnabled(),
    density,
    eyeCare,
    reduceMotion,
    sidebarCollapsed
  };
}

function applyThemeAttributes(prefs: UserPersonalPreferences): void {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  root.setAttribute('data-theme', prefs.theme);
  root.setAttribute('data-ui-density', prefs.density);
  root.setAttribute('data-eye-care', prefs.eyeCare);
  root.setAttribute('data-reduce-motion', prefs.reduceMotion ? 'true' : 'false');
  root.classList.toggle('dark', prefs.theme === 'apple_graphite');
}

export function applyPersonalPreferences(prefs: Partial<UserPersonalPreferences>): UserPersonalPreferences {
  const current = loadPersonalPreferences();
  const next: UserPersonalPreferences = { ...current, ...prefs };

  // 切换深色或暖砂主题时自动归位护眼覆盖，避免底色叠加冲突
  if (prefs.theme && prefs.eyeCare === undefined && (prefs.theme === 'apple_graphite' || prefs.theme === 'warm_titanium')) {
    next.eyeCare = 'default';
  }

  if (typeof document !== 'undefined') {
    applyFontScale(next.fontScale);
    applyThemeAttributes(next);
  }

  try {
    localStorage.setItem(PREF_THEME_KEY, next.theme);
    localStorage.setItem(PREF_DENSITY_KEY, next.density);
    localStorage.setItem(PREF_EYECARE_KEY, next.eyeCare);
    localStorage.setItem(PREF_REDUCE_MOTION_KEY, String(next.reduceMotion));
    localStorage.setItem(SIDEBAR_COLLAPSED_KEY, String(next.sidebarCollapsed));
  } catch {
    // ignore storage errors
  }

  if (prefs.soundEnabled !== undefined) {
    setUiSoundEnabled(next.soundEnabled);
  }

  if (prefs.sidebarCollapsed !== undefined && typeof window !== 'undefined') {
    window.dispatchEvent(
      new CustomEvent('medtech:sidebar-collapse-sync', { detail: { collapsed: next.sidebarCollapsed } })
    );
  }

  if (prefs.theme !== undefined && typeof window !== 'undefined') {
    window.dispatchEvent(
      new CustomEvent('medtech:theme-change', { detail: { theme: next.theme } })
    );
  }

  return next;
}

export function resetPersonalPreferences(): UserPersonalPreferences {
  return applyPersonalPreferences({
    theme: 'apple_light',
    fontScale: 'large',
    soundEnabled: true,
    density: 'comfortable',
    eyeCare: 'default',
    reduceMotion: false,
    sidebarCollapsed: false
  });
}

// 初始化时自动应用已保存的个性化偏好与主题
if (typeof window !== 'undefined') {
  const initial = loadPersonalPreferences();
  applyThemeAttributes(initial);
}
