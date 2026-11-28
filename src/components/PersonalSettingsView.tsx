import React, { useEffect, useState } from 'react';
import {
  Check,
  Eye,
  LayoutPanelLeft,
  Palette,
  RotateCcw,
  SlidersHorizontal,
  Sparkles,
  Type,
  Volume2,
  VolumeX
} from 'lucide-react';
import { AuthUser } from '../types';
import { FONT_SCALE_OPTIONS, FontScale } from '../utils/fontSizeScale';
import { playUiSound, UiSoundType } from '../utils/uiSoundEffects';
import {
  EyeCareMode,
  SYSTEM_THEME_OPTIONS,
  SystemThemeId,
  UiDensity,
  UserPersonalPreferences,
  applyPersonalPreferences,
  loadPersonalPreferences,
  resetPersonalPreferences
} from '../utils/userPreferences';

interface PersonalSettingsViewProps {
  currentUser?: AuthUser | null;
  onShowToast?: (message: string) => void;
}

const EYE_CARE_OPTIONS: { id: EyeCareMode; label: string; desc: string; swatchClass: string }[] = [
  { id: 'default', label: '跟随主题', desc: '沿用当前主题预设画布底色', swatchClass: 'bg-[#FBFBFD] border-black/15' },
  { id: 'warm', label: '暖纸护眼', desc: '柔和暖色调，减轻长时间看屏疲劳', swatchClass: 'bg-[#FAF6EE] border-amber-300' },
  { id: 'cool', label: '柔灰低眩光', desc: '微灰底色，适配夜间值班室', swatchClass: 'bg-[#EEF2F6] border-slate-300' }
];

const DENSITY_OPTIONS: { id: UiDensity; label: string; desc: string }[] = [
  { id: 'comfortable', label: '舒适标准', desc: '均衡留白与行高，日常浏览更轻松' },
  { id: 'compact', label: '紧凑高密', desc: '收紧表格与列表间距，单屏呈现更多数据' }
];

const SOUND_PREVIEW_ITEMS: { type: UiSoundType; label: string }[] = [
  { type: 'nav', label: '菜单切换' },
  { type: 'primary', label: '确认保存' },
  { type: 'scan_camera', label: '扫码巡检' },
  { type: 'alert_incoming', label: '紧急提醒' }
];

export const PersonalSettingsView: React.FC<PersonalSettingsViewProps> = ({
  currentUser,
  onShowToast
}) => {
  const [prefs, setPrefs] = useState<UserPersonalPreferences>(() => loadPersonalPreferences());
  const [resetFeedback, setResetFeedback] = useState(false);

  // 同步外部侧边栏收起/展开与主题变化
  useEffect(() => {
    const onSidebarSync = (ev: Event) => {
      const detail = (ev as CustomEvent<{ collapsed?: boolean }>).detail;
      if (typeof detail?.collapsed === 'boolean') {
        setPrefs(prev => ({ ...prev, sidebarCollapsed: detail.collapsed as boolean }));
      }
    };
    const onThemeSync = (ev: Event) => {
      const detail = (ev as CustomEvent<{ theme?: SystemThemeId }>).detail;
      if (detail?.theme) {
        setPrefs(prev => ({ ...prev, theme: detail.theme as SystemThemeId }));
      }
    };
    window.addEventListener('medtech:sidebar-collapse-sync', onSidebarSync);
    window.addEventListener('medtech:theme-change', onThemeSync);
    return () => {
      window.removeEventListener('medtech:sidebar-collapse-sync', onSidebarSync);
      window.removeEventListener('medtech:theme-change', onThemeSync);
    };
  }, []);

  const updatePref = (patch: Partial<UserPersonalPreferences>, feedback?: string) => {
    const next = applyPersonalPreferences(patch);
    setPrefs(next);
    if (feedback) {
      onShowToast?.(feedback);
    }
  };

  const handleThemeChange = (themeId: SystemThemeId, label: string) => {
    updatePref({ theme: themeId }, `已切换为「${label}」主题`);
  };

  const handleToggleSound = () => {
    const nextEnabled = !prefs.soundEnabled;
    updatePref(
      { soundEnabled: nextEnabled },
      nextEnabled ? '已开启界面交互音效' : '已关闭界面交互音效'
    );
    playUiSound(nextEnabled ? 'success_chime' : 'modal_close', true);
  };

  const handleFontChange = (scale: FontScale) => {
    updatePref({ fontScale: scale }, '系统字号已更新');
  };

  const handleResetAll = () => {
    const defaults = resetPersonalPreferences();
    setPrefs(defaults);
    setResetFeedback(true);
    playUiSound('modal_close', true);
    onShowToast?.('已恢复默认主题与个性化设置');
    setTimeout(() => setResetFeedback(false), 2200);
  };

  const isDarkTheme = prefs.theme === 'apple_graphite';

  return (
    <div className="w-full flex flex-col gap-5 pb-8">
      {/* 顶部精简标题条 */}
      <div className="bg-[var(--app-surface)] rounded-2xl border border-[var(--app-border)] shadow-[var(--app-shadow-card)] px-6 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-[1.125rem] font-semibold tracking-[-0.02em] text-[var(--app-text)]">个性化设置</h2>
          <p className="text-[0.8125rem] text-[var(--app-text-muted)] mt-0.5 truncate">
            {currentUser ? `${currentUser.name} · ${currentUser.role}` : '当前浏览器'} · 主题与显示偏好实时生效并自动保存在本机
          </p>
        </div>
        <button
          type="button"
          onClick={handleResetAll}
          className="h-8.5 px-3.5 rounded-[9px] border border-[var(--app-border)] bg-[var(--app-surface)] hover:bg-[var(--app-surface-hover)] hover:border-[var(--app-border-strong)] text-[0.8125rem] font-medium text-[var(--app-text-secondary)] hover:text-[var(--app-text)] transition-all duration-150 inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0 self-start sm:self-auto"
        >
          <RotateCcw className="w-3.5 h-3.5" strokeWidth={1.85} />
          <span>{resetFeedback ? '已恢复默认' : '恢复默认'}</span>
        </button>
      </div>

      {/* 0. 系统外观主题（全站核心视觉切换：4 套苹果级审美主题） */}
      <section className="bg-[var(--app-surface)] rounded-2xl border border-[var(--app-border)] shadow-[var(--app-shadow-card)] overflow-hidden">
        <div className="px-6 py-4 border-b border-[var(--app-border-subtle)] flex items-center justify-between gap-3 flex-wrap">
          <div className="flex items-center gap-2.5">
            <Palette className="w-4 h-4 text-[var(--app-accent)] shrink-0" strokeWidth={1.85} />
            <h3 className="text-[0.9375rem] font-semibold tracking-[-0.015em] text-[var(--app-text)]">外观主题</h3>
          </div>
          <span className="text-[0.75rem] text-[var(--app-text-muted)]">
            当前：{SYSTEM_THEME_OPTIONS.find(t => t.id === prefs.theme)?.label}
          </span>
        </div>

        <div className="p-6 grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
          {SYSTEM_THEME_OPTIONS.map(themeOpt => {
            const selected = prefs.theme === themeOpt.id;
            const p = themeOpt.preview;
            return (
              <button
                key={themeOpt.id}
                type="button"
                onClick={() => handleThemeChange(themeOpt.id, themeOpt.label)}
                className={`group rounded-2xl border p-3 text-left transition-all duration-150 cursor-pointer flex flex-col gap-3 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--app-accent)]/40 ${
                  selected
                    ? 'border-[var(--app-accent)] bg-[var(--app-accent-soft)] ring-1 ring-[var(--app-accent)]/30'
                    : 'border-[var(--app-border)] bg-[var(--app-surface)] hover:border-[var(--app-border-strong)] hover:bg-[var(--app-surface-hover)]'
                }`}
              >
                {/* 仿真微型应用窗口预览图 */}
                <div
                  className="w-full h-[96px] rounded-[11px] overflow-hidden border flex shadow-2xs transition-transform duration-200 group-hover:scale-[1.01]"
                  style={{
                    backgroundColor: p.canvas,
                    borderColor: themeOpt.isDark ? 'rgba(255,255,255,0.12)' : 'rgba(0,0,0,0.08)'
                  }}
                >
                  {/* 微型侧边栏 */}
                  <div
                    className="w-[30%] h-full p-2 flex flex-col gap-1.5 border-r"
                    style={{
                      backgroundColor: p.sidebar,
                      borderColor: themeOpt.isDark || themeOpt.id === 'nordic_slate' ? 'rgba(255,255,255,0.08)' : 'rgba(0,0,0,0.06)'
                    }}
                  >
                    <div
                      className="h-2 w-8 rounded-full opacity-75"
                      style={{ backgroundColor: themeOpt.isDark || themeOpt.id === 'nordic_slate' ? '#F5F5F7' : p.text }}
                    />
                    <div
                      className="h-3.5 w-full rounded-[4px] mt-1 flex items-center px-1"
                      style={{
                        backgroundColor: themeOpt.isDark ? '#2C2C2E' : themeOpt.id === 'nordic_slate' ? 'rgba(255,255,255,0.14)' : '#FFFFFF',
                        boxShadow: '0 1px 2px rgba(0,0,0,0.06)'
                      }}
                    >
                      <span className="h-1.5 w-7 rounded-full" style={{ backgroundColor: p.accent }} />
                    </div>
                    <div
                      className="h-1.5 w-9 rounded-full opacity-25 ml-1"
                      style={{ backgroundColor: themeOpt.isDark || themeOpt.id === 'nordic_slate' ? '#FFFFFF' : p.text }}
                    />
                    <div
                      className="h-1.5 w-7 rounded-full opacity-20 ml-1"
                      style={{ backgroundColor: themeOpt.isDark || themeOpt.id === 'nordic_slate' ? '#FFFFFF' : p.text }}
                    />
                  </div>

                  {/* 微型主工作区 */}
                  <div className="flex-1 h-full flex flex-col">
                    <div
                      className="h-5 px-2 flex items-center justify-between border-b"
                      style={{
                        backgroundColor: p.header,
                        borderColor: themeOpt.isDark ? 'rgba(255,255,255,0.08)' : 'rgba(0,0,0,0.06)'
                      }}
                    >
                      <span className="h-1.5 w-8 rounded-full opacity-60" style={{ backgroundColor: p.text }} />
                      <span className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: p.accent }} />
                    </div>
                    <div className="flex-1 p-2 grid grid-cols-2 gap-1.5">
                      <div
                        className="rounded-[6px] p-1.5 flex flex-col justify-between border"
                        style={{
                          backgroundColor: p.card,
                          borderColor: themeOpt.isDark ? 'rgba(255,255,255,0.08)' : 'rgba(0,0,0,0.06)'
                        }}
                      >
                        <span className="h-1 w-6 rounded-full opacity-30" style={{ backgroundColor: p.text }} />
                        <span className="h-2 w-8 rounded-full" style={{ backgroundColor: p.accent }} />
                      </div>
                      <div
                        className="rounded-[6px] p-1.5 flex flex-col justify-between border"
                        style={{
                          backgroundColor: p.card,
                          borderColor: themeOpt.isDark ? 'rgba(255,255,255,0.08)' : 'rgba(0,0,0,0.06)'
                        }}
                      >
                        <span className="h-1 w-5 rounded-full opacity-30" style={{ backgroundColor: p.text }} />
                        <span className="h-2 w-7 rounded-full opacity-70" style={{ backgroundColor: p.text }} />
                      </div>
                      <div
                        className="col-span-2 rounded-[6px] border"
                        style={{
                          backgroundColor: p.card,
                          borderColor: themeOpt.isDark ? 'rgba(255,255,255,0.08)' : 'rgba(0,0,0,0.06)'
                        }}
                      />
                    </div>
                  </div>
                </div>

                {/* 主题名称与极简描述 */}
                <div className="flex items-start justify-between gap-2 px-0.5">
                  <div className="min-w-0">
                    <div className="text-[0.875rem] font-semibold text-[var(--app-text)] tracking-[-0.01em] truncate">
                      {themeOpt.label}
                    </div>
                    <div className="text-[0.75rem] text-[var(--app-text-muted)] mt-0.5 line-clamp-1">
                      {themeOpt.subtitle}
                    </div>
                  </div>
                  {selected && (
                    <span className="w-5 h-5 rounded-full bg-[var(--app-accent)] text-white flex items-center justify-center shrink-0 mt-0.5">
                      <Check className="w-3 h-3" strokeWidth={2.5} />
                    </span>
                  )}
                </div>
              </button>
            );
          })}
        </div>
      </section>

      {/* 自适应双栏网格：宽屏左右铺开填满视口，中小屏自动单列 */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
        {/* 1. 字体与显示设置 */}
        <section className="xl:col-span-7 bg-[var(--app-surface)] rounded-2xl border border-[var(--app-border)] shadow-[var(--app-shadow-card)] overflow-hidden">
          <div className="px-6 py-4 border-b border-[var(--app-border-subtle)] flex items-center gap-2.5">
            <Type className="w-4 h-4 text-[var(--app-accent)] shrink-0" strokeWidth={1.85} />
            <h3 className="text-[0.9375rem] font-semibold tracking-[-0.015em] text-[var(--app-text)]">字体与阅读显示</h3>
          </div>

          <div className="p-6 space-y-5">
            {/* 字号选择 */}
            <div>
              <div className="flex items-center justify-between mb-3">
                <span className="text-[0.875rem] font-medium text-[var(--app-text-secondary)]">系统全局字号</span>
                <span className="text-[0.75rem] font-mono tabular-nums text-[var(--app-text-muted)]">
                  SF Pro / 苹方 · {FONT_SCALE_OPTIONS.find(o => o.id === prefs.fontScale)?.label}
                </span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                {FONT_SCALE_OPTIONS.map(opt => {
                  const selected = prefs.fontScale === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => handleFontChange(opt.id)}
                      className={`rounded-xl border px-4 py-3 text-left transition-all duration-150 cursor-pointer flex items-start justify-between gap-2 ${
                        selected
                          ? 'border-[var(--app-accent)] bg-[var(--app-accent-soft)] text-[var(--app-text)]'
                          : 'border-[var(--app-border)] bg-[var(--app-surface)] hover:border-[var(--app-border-strong)] hover:bg-[var(--app-surface-hover)] text-[var(--app-text-secondary)]'
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="text-[0.875rem] font-semibold text-[var(--app-text)]">{opt.label}</div>
                        <div className="text-[0.75rem] text-[var(--app-text-muted)] mt-1">{opt.desc}</div>
                      </div>
                      {selected && (
                        <span className="w-5 h-5 rounded-full bg-[var(--app-accent)] text-white flex items-center justify-center shrink-0 mt-0.5">
                          <Check className="w-3 h-3" strokeWidth={2.5} />
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>

              {/* 实时字体阶梯预览条 */}
              <div className="mt-3.5 rounded-xl bg-[var(--app-surface-subtle)] border border-[var(--app-border-subtle)] px-4 py-3 flex items-center justify-between gap-4 flex-wrap">
                <div className="min-w-0">
                  <div className="text-base font-semibold tracking-[-0.015em] text-[var(--app-text)]">重症医学科 · 生命支持设备运行概览</div>
                  <div className="text-xs text-[var(--app-text-muted)] mt-0.5">Apple 规范字阶：标题 17px · 正文 14px · 表格 13px · 注释 12px</div>
                </div>
                <span className="text-sm font-mono tabular-nums font-semibold text-emerald-600 dark:text-emerald-400">98.6% · 1,248 台</span>
              </div>
            </div>

            {/* 浅色主题护眼微调 */}
            <div className={`pt-5 border-t border-[var(--app-border-subtle)] ${isDarkTheme ? 'opacity-50 pointer-events-none' : ''}`}>
              <div className="flex items-center justify-between gap-2 mb-3">
                <div className="flex items-center gap-1.5">
                  <Eye className="w-3.5 h-3.5 text-[var(--app-text-muted)]" />
                  <span className="text-[0.875rem] font-medium text-[var(--app-text-secondary)]">浅色画布护眼微调</span>
                </div>
                {isDarkTheme && (
                  <span className="text-[0.75rem] text-[var(--app-text-muted)]">深空曜石黑主题下已自动低眩光</span>
                )}
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                {EYE_CARE_OPTIONS.map(opt => {
                  const selected = prefs.eyeCare === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      disabled={isDarkTheme}
                      onClick={() => updatePref({ eyeCare: opt.id }, `已切换为「${opt.label}」`)}
                      className={`rounded-xl border px-3.5 py-3 text-left transition-all duration-150 cursor-pointer flex items-center justify-between gap-3 ${
                        selected
                          ? 'border-[var(--app-accent)] bg-[var(--app-accent-soft)]'
                          : 'border-[var(--app-border)] bg-[var(--app-surface)] hover:border-[var(--app-border-strong)] hover:bg-[var(--app-surface-hover)]'
                      }`}
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <span className={`w-6 h-6 rounded-lg border shrink-0 ${opt.swatchClass}`} />
                        <div className="min-w-0">
                          <div className="text-[0.8125rem] font-semibold text-[var(--app-text)]">{opt.label}</div>
                          <div className="text-[0.75rem] text-[var(--app-text-muted)] truncate mt-0.5">{opt.desc}</div>
                        </div>
                      </div>
                      {selected && <Check className="w-4 h-4 text-[var(--app-accent)] shrink-0" />}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        </section>

        {/* 右栏容器：交互音效 + 布局与动效 */}
        <div className="xl:col-span-5 flex flex-col gap-5 min-w-0">
          {/* 2. 交互音效设置 */}
          <section className="bg-[var(--app-surface)] rounded-2xl border border-[var(--app-border)] shadow-[var(--app-shadow-card)] overflow-hidden">
            <div className="px-6 py-4 border-b border-[var(--app-border-subtle)] flex items-center gap-2.5">
              {prefs.soundEnabled ? (
                <Volume2 className="w-4 h-4 text-[var(--app-accent)] shrink-0" strokeWidth={1.85} />
              ) : (
                <VolumeX className="w-4 h-4 text-[var(--app-text-muted)] shrink-0" strokeWidth={1.85} />
              )}
              <h3 className="text-[0.9375rem] font-semibold tracking-[-0.015em] text-[var(--app-text)]">按键与提醒音效</h3>
            </div>

            <div className="p-6 space-y-4">
              <div className="flex items-center justify-between gap-4">
                <div>
                  <div className="text-[0.875rem] font-medium text-[var(--app-text)]">启用界面交互音效</div>
                  <div className="text-[0.75rem] text-[var(--app-text-muted)] mt-0.5">
                    为页面切换、保存确认、扫码打卡与新报修告警提供柔和差异化提示音
                  </div>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={prefs.soundEnabled}
                  data-sound="none"
                  onClick={handleToggleSound}
                  className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors duration-200 cursor-pointer shrink-0 ${
                    prefs.soundEnabled ? 'bg-[var(--app-accent)]' : 'bg-black/15 dark:bg-white/20'
                  }`}
                >
                  <span
                    className={`inline-block h-4.5 w-4.5 transform rounded-full bg-white shadow-xs transition-transform duration-200 ${
                      prefs.soundEnabled ? 'translate-x-[22px]' : 'translate-x-[3px]'
                    }`}
                  />
                </button>
              </div>

              <div className="pt-4 border-t border-[var(--app-border-subtle)] flex items-center justify-between gap-3 flex-wrap">
                <span className="text-[0.75rem] text-[var(--app-text-muted)]">音效试听</span>
                <div className="flex items-center gap-2 flex-wrap">
                  {SOUND_PREVIEW_ITEMS.map(item => (
                    <button
                      key={item.type}
                      type="button"
                      data-sound="none"
                      onClick={() => playUiSound(item.type, true)}
                      className="h-7.5 px-3 rounded-[8px] border border-[var(--app-border)] bg-[var(--app-surface)] hover:border-[var(--app-accent-border)] hover:text-[var(--app-accent)] hover:bg-[var(--app-accent-soft)] text-[0.75rem] font-medium text-[var(--app-text-secondary)] transition-all duration-150 cursor-pointer whitespace-nowrap"
                    >
                      {item.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </section>

          {/* 3. 布局与视觉舒适度 */}
          <section className="bg-[var(--app-surface)] rounded-2xl border border-[var(--app-border)] shadow-[var(--app-shadow-card)] overflow-hidden">
            <div className="px-6 py-4 border-b border-[var(--app-border-subtle)] flex items-center gap-2.5">
              <SlidersHorizontal className="w-4 h-4 text-[var(--app-accent)] shrink-0" strokeWidth={1.85} />
              <h3 className="text-[0.9375rem] font-semibold tracking-[-0.015em] text-[var(--app-text)]">布局与动效偏好</h3>
            </div>

            <div className="divide-y divide-[var(--app-border-subtle)]">
              {/* 界面信息密度 */}
              <div className="p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <div className="text-[0.875rem] font-medium text-[var(--app-text)]">表格与列表排版密度</div>
                  <div className="text-[0.75rem] text-[var(--app-text-muted)] mt-0.5">控制全站台账与工单列表的垂直紧凑程度</div>
                </div>
                <div className="inline-flex items-center bg-[var(--app-surface-subtle)] rounded-[9px] p-0.5 text-[0.75rem] shrink-0 self-start sm:self-auto border border-[var(--app-border-subtle)]">
                  {DENSITY_OPTIONS.map(opt => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => updatePref({ density: opt.id }, `已切换为「${opt.label}」排版`)}
                      className={`px-3 py-1.5 rounded-[7px] font-medium transition-all duration-150 cursor-pointer whitespace-nowrap ${
                        prefs.density === opt.id
                          ? 'bg-[var(--app-surface)] text-[var(--app-text)] shadow-xs'
                          : 'text-[var(--app-text-muted)] hover:text-[var(--app-text)]'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* 侧边栏折叠 */}
              <div className="p-6 flex items-center justify-between gap-4">
                <div className="flex items-start gap-2.5">
                  <LayoutPanelLeft className="w-4 h-4 text-[var(--app-text-muted)] mt-0.5 shrink-0" strokeWidth={1.85} />
                  <div>
                    <div className="text-[0.875rem] font-medium text-[var(--app-text)]">左侧导航栏保持收起（极简图标模式）</div>
                    <div className="text-[0.75rem] text-[var(--app-text-muted)] mt-0.5">为宽表台账与大屏图表腾出更多横向视野</div>
                  </div>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={prefs.sidebarCollapsed}
                  onClick={() =>
                    updatePref(
                      { sidebarCollapsed: !prefs.sidebarCollapsed },
                      !prefs.sidebarCollapsed ? '已收起左侧导航栏' : '已展开左侧导航栏'
                    )
                  }
                  className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors duration-200 cursor-pointer shrink-0 ${
                    prefs.sidebarCollapsed ? 'bg-[var(--app-accent)]' : 'bg-black/15 dark:bg-white/20'
                  }`}
                >
                  <span
                    className={`inline-block h-4.5 w-4.5 transform rounded-full bg-white shadow-xs transition-transform duration-200 ${
                      prefs.sidebarCollapsed ? 'translate-x-[22px]' : 'translate-x-[3px]'
                    }`}
                  />
                </button>
              </div>

              {/* 减弱界面动效 */}
              <div className="p-6 flex items-center justify-between gap-4">
                <div className="flex items-start gap-2.5">
                  <Sparkles className="w-4 h-4 text-[var(--app-text-muted)] mt-0.5 shrink-0" strokeWidth={1.85} />
                  <div>
                    <div className="text-[0.875rem] font-medium text-[var(--app-text)]">减弱界面过渡动效</div>
                    <div className="text-[0.75rem] text-[var(--app-text-muted)] mt-0.5">关闭呼吸闪烁与弹性过渡动画，减少视觉干扰</div>
                  </div>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={prefs.reduceMotion}
                  onClick={() =>
                    updatePref(
                      { reduceMotion: !prefs.reduceMotion },
                      !prefs.reduceMotion ? '已开启减弱动效模式' : '已恢复标准动效'
                    )
                  }
                  className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors duration-200 cursor-pointer shrink-0 ${
                    prefs.reduceMotion ? 'bg-[var(--app-accent)]' : 'bg-black/15 dark:bg-white/20'
                  }`}
                >
                  <span
                    className={`inline-block h-4.5 w-4.5 transform rounded-full bg-white shadow-xs transition-transform duration-200 ${
                      prefs.reduceMotion ? 'translate-x-[22px]' : 'translate-x-[3px]'
                    }`}
                  />
                </button>
              </div>
            </div>
          </section>
        </div>
      </div>
    </div>
  );
};
