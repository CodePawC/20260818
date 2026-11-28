// 系统字号调节工具：遵循 Apple HIG 阶梯规范（紧凑标准 / 苹果标准 / 大号护眼）
export type FontScale = 'standard' | 'large' | 'extra_large';

const STORAGE_KEY = 'medtech_font_scale';

export const FONT_SCALE_OPTIONS: { id: FontScale; label: string; desc: string; basePx: number }[] = [
  { id: 'standard', label: '紧凑标准 (15px)', desc: '更高信息密度，适配多列宽表台账', basePx: 15 },
  { id: 'large', label: '苹果标准 (16px)', desc: 'Apple 排版比例，层级清晰均衡（推荐）', basePx: 16 },
  { id: 'extra_large', label: '大号护眼 (17.5px)', desc: '放大字阶与行距，大屏与远视更省力', basePx: 17.5 },
];

export function getStoredFontScale(): FontScale {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (saved === 'standard' || saved === 'large' || saved === 'extra_large') {
      return saved;
    }
  } catch {
    // ignore
  }
  // 默认采用苹果标准 16px 基准（兼容既有 'large' 存储键）
  return 'large';
}

export function applyFontScale(scale: FontScale) {
  try {
    document.documentElement.setAttribute('data-font-scale', scale);
    localStorage.setItem(STORAGE_KEY, scale);
  } catch {
    // ignore
  }
}

// 页面初始化自执行
if (typeof window !== 'undefined') {
  applyFontScale(getStoredFontScale());
}
