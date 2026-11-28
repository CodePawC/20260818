export type UiSoundType =
  | 'nav'
  | 'primary'
  | 'scan_camera'
  | 'export_download'
  | 'danger_delete'
  | 'ai_sparkle'
  | 'modal_close'
  | 'filter_toggle'
  | 'success_chime'
  | 'alert_incoming';

const SOUND_ENABLED_KEY = 'medtech_ui_sound_enabled';

let audioCtx: AudioContext | null = null;
let lastPlayedAt = 0;

export function isUiSoundEnabled(): boolean {
  try {
    const raw = localStorage.getItem(SOUND_ENABLED_KEY);
    if (raw === null) return true; // 默认开启按键音效
    return raw !== 'false';
  } catch {
    return true;
  }
}

export function setUiSoundEnabled(enabled: boolean): void {
  try {
    localStorage.setItem(SOUND_ENABLED_KEY, String(enabled));
  } catch {
    // ignore storage errors
  }
  window.dispatchEvent(new CustomEvent('medtech:sound-setting-changed', { detail: { enabled } }));
}

function getOrCreateAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctx) return null;
  if (!audioCtx) {
    try {
      audioCtx = new Ctx();
    } catch {
      return null;
    }
  }
  if (audioCtx.state === 'suspended') {
    audioCtx.resume().catch(() => {});
  }
  return audioCtx;
}

function scheduleTone(
  ctx: AudioContext,
  opts: {
    freq: number;
    endFreq?: number;
    type?: OscillatorType;
    startOffset: number;
    duration: number;
    gain: number;
  }
) {
  const now = ctx.currentTime + opts.startOffset;
  const osc = ctx.createOscillator();
  const gainNode = ctx.createGain();

  osc.type = opts.type || 'sine';
  osc.frequency.setValueAtTime(opts.freq, now);
  if (opts.endFreq && opts.endFreq !== opts.freq) {
    osc.frequency.exponentialRampToValueAtTime(Math.max(40, opts.endFreq), now + opts.duration);
  }

  gainNode.gain.setValueAtTime(0.0001, now);
  gainNode.gain.linearRampToValueAtTime(opts.gain, now + Math.min(0.008, opts.duration * 0.25));
  gainNode.gain.exponentialRampToValueAtTime(0.0001, now + opts.duration);

  osc.connect(gainNode);
  gainNode.connect(ctx.destination);

  osc.start(now);
  osc.stop(now + opts.duration + 0.015);
}

/**
 * 播放不同交互语义的细腻医工界面音效（纯 Web Audio API 合成，零外部资源延迟）
 */
export function playUiSound(type: UiSoundType, forcePlay = false): void {
  if (!forcePlay && !isUiSoundEnabled()) return;

  const nowMs = Date.now();
  if (!forcePlay && type !== 'success_chime' && type !== 'alert_incoming' && nowMs - lastPlayedAt < 28) {
    return;
  }
  lastPlayedAt = nowMs;

  const ctx = getOrCreateAudioContext();
  if (!ctx) return;

  try {
    switch (type) {
      case 'nav':
        // 侧边栏/页面切换：清脆轻盈玻璃双音
        scheduleTone(ctx, { freq: 540, endFreq: 680, type: 'sine', startOffset: 0, duration: 0.045, gain: 0.07 });
        scheduleTone(ctx, { freq: 810, type: 'triangle', startOffset: 0.02, duration: 0.04, gain: 0.035 });
        break;

      case 'primary':
        // 主操作/保存/确认/派工：笃定明亮上扬双音 (C5 -> G5)
        scheduleTone(ctx, { freq: 523.25, type: 'sine', startOffset: 0, duration: 0.06, gain: 0.09 });
        scheduleTone(ctx, { freq: 783.99, type: 'sine', startOffset: 0.045, duration: 0.085, gain: 0.085 });
        break;

      case 'scan_camera':
        // 扫码/拍照/层流换网/巡检：医工扫码器高频短促光学双嘀声
        scheduleTone(ctx, { freq: 1174.66, type: 'sine', startOffset: 0, duration: 0.04, gain: 0.08 });
        scheduleTone(ctx, { freq: 1567.98, type: 'sine', startOffset: 0.045, duration: 0.065, gain: 0.085 });
        break;

      case 'export_download':
        // 导出/下载/打印：明快数据归档铃音
        scheduleTone(ctx, { freq: 659.25, type: 'triangle', startOffset: 0, duration: 0.05, gain: 0.075 });
        scheduleTone(ctx, { freq: 987.77, type: 'sine', startOffset: 0.04, duration: 0.08, gain: 0.08 });
        break;

      case 'ai_sparkle':
        // AI 智能诊断/多维研判：柔和三音谐振和弦
        scheduleTone(ctx, { freq: 587.33, type: 'sine', startOffset: 0, duration: 0.08, gain: 0.06 });
        scheduleTone(ctx, { freq: 880, type: 'sine', startOffset: 0.035, duration: 0.09, gain: 0.06 });
        scheduleTone(ctx, { freq: 1174.66, type: 'triangle', startOffset: 0.07, duration: 0.11, gain: 0.045 });
        break;

      case 'danger_delete':
        // 删除/报废/停用/红警操作：克制低沉双脉冲警示音
        scheduleTone(ctx, { freq: 290, endFreq: 230, type: 'triangle', startOffset: 0, duration: 0.07, gain: 0.11 });
        scheduleTone(ctx, { freq: 220, endFreq: 175, type: 'triangle', startOffset: 0.065, duration: 0.09, gain: 0.09 });
        break;

      case 'modal_close':
        // 取消/关闭/重置/返回：柔和回落收尾音
        scheduleTone(ctx, { freq: 440, endFreq: 320, type: 'sine', startOffset: 0, duration: 0.055, gain: 0.065 });
        break;

      case 'success_chime':
        // 业务闭环成功提示音 (E5 -> G#5 -> B5)
        scheduleTone(ctx, { freq: 659.25, type: 'sine', startOffset: 0, duration: 0.07, gain: 0.08 });
        scheduleTone(ctx, { freq: 830.61, type: 'sine', startOffset: 0.055, duration: 0.08, gain: 0.08 });
        scheduleTone(ctx, { freq: 987.77, type: 'sine', startOffset: 0.11, duration: 0.13, gain: 0.085 });
        break;

      case 'alert_incoming':
        // 新报修/紧急告警提醒音 (护士站柔和三音铃)
        scheduleTone(ctx, { freq: 783.99, type: 'sine', startOffset: 0, duration: 0.09, gain: 0.09 });
        scheduleTone(ctx, { freq: 659.25, type: 'sine', startOffset: 0.085, duration: 0.09, gain: 0.085 });
        scheduleTone(ctx, { freq: 1046.5, type: 'sine', startOffset: 0.17, duration: 0.16, gain: 0.09 });
        break;

      case 'filter_toggle':
      default:
        // 筛选、排序、复选、卡片展开等轻量微触感咔哒音
        scheduleTone(ctx, { freq: 860, endFreq: 620, type: 'sine', startOffset: 0, duration: 0.026, gain: 0.055 });
        break;
    }
  } catch {
    // 忽略部分受限嵌入式浏览器的音频异常
  }
}

/**
 * 智能识别页面中被点击控件的业务语义并映射对应音效
 */
export function classifyButtonSound(el: Element): UiSoundType {
  const explicit = el.getAttribute('data-sound') as UiSoundType | null;
  if (explicit) return explicit;

  const text = `${el.textContent || ''} ${el.getAttribute('title') || ''} ${el.getAttribute('aria-label') || ''}`
    .trim()
    .toLowerCase();
  const className = typeof (el as HTMLElement).className === 'string' ? (el as HTMLElement).className : '';

  // 1. 危险/删除/报废/故障红警类按键
  if (
    className.includes('bg-rose-') ||
    className.includes('bg-red-') ||
    /删除|移除|报废|停用|锁定|红警|驳回|拒绝|撤销|销毁/.test(text)
  ) {
    return 'danger_delete';
  }

  // 2. 扫码/拍照/换网/巡检类按键
  if (/扫码|拍照|换网|生码|相机|巡检|二维码|qr|laminar/.test(text)) {
    return 'scan_camera';
  }

  // 3. 导出/下载/打印类按键
  if (/导出|下载|打印|csv|excel|报表|凭单|证书/.test(text)) {
    return 'export_download';
  }

  // 4. AI 智能研判/诊断类按键
  if (/ai|研判|诊断|大模型|排查|智能分析/.test(text)) {
    return 'ai_sparkle';
  }

  // 5. 关闭/取消/清空/退出类按键
  if (/取消|关闭|返回|重置|清空|退出|收起/.test(text)) {
    return 'modal_close';
  }

  // 6. 导航栏/侧边栏/大模块切换按键
  if (
    el.closest('aside') ||
    el.closest('nav') ||
    el.getAttribute('role') === 'tab' ||
    /看板|台账|中心|计划|记录|仓库|协同|档案|制度|手册|沙盘/.test(text)
  ) {
    return 'nav';
  }

  // 7. 主操作/保存/提交/派工/审批/确认/新增/登录
  if (
    /保存|确认|提交|派工|审批|同意|新增|登记|登录|立即|发起|建卡|归档|签收|验收|送检/.test(text) ||
    className.includes('bg-slate-900') ||
    className.includes('bg-blue-600') ||
    className.includes('bg-indigo-600') ||
    className.includes('bg-emerald-600')
  ) {
    return 'primary';
  }

  // 8. 其余轻量筛选、排序、复选、列表行按钮
  return 'filter_toggle';
}

/**
 * 安装全站事件委托监听器：自动为所有按钮/页签/开关分配差异化按键音效
 */
export function installGlobalButtonSoundListener(): () => void {
  const handleClick = (event: MouseEvent) => {
    const rawTarget = event.target;
    if (!(rawTarget instanceof Element)) return;

    // 跳过文件输入框隐藏触发及不可用元素
    if (rawTarget instanceof HTMLInputElement && rawTarget.type === 'file') return;

    const target = rawTarget.closest(
      'button, [role="button"], select, input[type="checkbox"], input[type="radio"]'
    );
    if (!target) return;

    if (
      (target as HTMLButtonElement).disabled ||
      target.getAttribute('aria-disabled') === 'true' ||
      target.getAttribute('data-sound') === 'none'
    ) {
      return;
    }

    const soundType = classifyButtonSound(target);
    playUiSound(soundType);
  };

  document.addEventListener('click', handleClick, { capture: true });
  return () => {
    document.removeEventListener('click', handleClick, { capture: true });
  };
}
