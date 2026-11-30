/**
 * Zero-dependency Chinese Pinyin Initial Indexing Utility
 * Tailored for hospital departments, wards, clinical centers, and medical acronyms.
 * Uses curated medical/hospital polyphone overrides + native ICU zh-Hans-CN pinyin collation.
 */

export const ALPHABET_LETTERS = [
  'A', 'B', 'C', 'D', 'E', 'F', 'G',
  'H', 'I', 'J', 'K', 'L', 'M', 'N',
  'O', 'P', 'Q', 'R', 'S', 'T', 'U',
  'V', 'W', 'X', 'Y', 'Z',
] as const;

// Common hospital/clinical characters with polyphones or rare Unicode positions
// ensuring exact Mandarin clinical pronunciation initials.
const MEDICAL_CHAR_INITIAL_OVERRIDES: Record<string, string> = {
  // 重症医学科 (zhòng, not chóng -> Z)
  重: 'Z',
  // 长/肠/产/超/层
  长: 'C',
  肠: 'C',
  产: 'C',
  超: 'C',
  层: 'C',
  // 泌尿外科 (mì, often misread or rare)
  泌: 'M',
  // 麻醉/门/慢
  麻: 'M',
  门: 'M',
  // 肛肠 (gāng)
  肛: 'G',
  // 血/心/胸/消/小/行/新
  血: 'X',
  行: 'X',
  // 调/特/体/头/痛
  调: 'T',
  // 核/呼/护/化/换/康
  核: 'H',
  // 儿/耳
  儿: 'E',
  耳: 'E',
  // 妇/放/风/发/腹
  妇: 'F',
  放: 'F',
  // 骨/干/感/肝/供/高/规/广
  骨: 'G',
  干: 'G',
  // 急/检/精/脊/计/健/救/介入/康复
  急: 'J',
  介: 'J',
  // 康/口/科
  康: 'K',
  口: 'K',
  // 理/临/老/淋/颅/连
  理: 'L',
  临: 'L',
  颅: 'L',
  // 内/脑/男/宁/女
  内: 'N',
  脑: 'N',
  // 普/皮/配/脾/评
  普: 'P',
  皮: 'P',
  // 全/器/器/腔/青/前
  全: 'Q',
  腔: 'Q',
  // 乳/仁/日/热
  乳: 'R',
  日: 'R',
  // 手/神/肾/烧/生/生殖/社/视/输/水/睡/食/试/设/综
  手: 'S',
  神: 'S',
  肾: 'S',
  烧: 'S',
  输: 'S',
  // 痛/特/体/透/推/头/痰/糖
  透: 'T',
  推: 'T',
  // 外/五/危/微/胃/卫/无/物/味
  外: 'W',
  五: 'W',
  危: 'W',
  微: 'W',
  胃: 'W',
  // 眼/医/影/药/营/预/院/移/应/育/阴/咽/胰/遗
  眼: 'Y',
  医: 'Y',
  影: 'Y',
  药: 'Y',
  胰: 'Y',
  咽: 'Y',
  // 肿/中/综/整/针/治/助/质/资/总/足/卒/阻
  肿: 'Z',
  中: 'Z',
  综: 'Z',
  整: 'Z',
  针: 'Z',
  卒: 'Z',
  // 产前/查/传/创/尘/成/出/处/床/储
  查: 'C',
  传: 'C',
  创: 'C',
  // 病/保/变/标/拨/便/鼻/办
  病: 'B',
  鼻: 'B',
  // 导/导诊/动/毒/党/档/电/东/督/多/大/第/地/代/单
  电: 'D',
  第: 'D',
  // 藏/脏/早/造/责/增/诊/支/职/值/指/制/智/装/专/转/紫/自/钻
  脏: 'Z',
  藏: 'Z',
  // 厦/单/解/乐/区/查/仇/种/盛/折/泊/校/率/角/觉/参/差/称/乘/冲/处/担/当/倒/的/得/都/度/发/分/缝/服/干/更/供/观/广/龟/好/号/喝/和/横/划/还/会/混/几/济/系/假/间/将/降/教/结/禁/尽/劲/卷/看/空/量/了/露/落/埋/没/蒙/磨/难/宁/排/胖/炮/喷/片/漂/撇/铺/奇/切/亲/曲/圈/任/散/丧/扫/塞/少/舍/省/识/似/数/说/宿/弹/提/挑/贴/吐/为/系/相/兴/省/宿/削/压/咽/要/应/与/晕/载/扎/占/粘/涨/着/正/只/中/种/重/转/钻
  区: 'Q',
  参: 'C',
  单: 'D',
  解: 'J',
  乐: 'L',
  盛: 'S',
  校: 'X',
  角: 'J',
  觉: 'J',
  藏医: 'Z',
  // 常用数字开头中文
  一: 'Y',
  二: 'E',
  三: 'S',
  四: 'S',
  六: 'L',
  七: 'Q',
  八: 'B',
  九: 'J',
  十: 'S',
};

// Standard Mandarin pinyin initial boundary characters ordered by ICU zh-Hans-CN pinyin collation.
// Note: Mandarin pinyin has no syllables starting with I, U, or V.
const PINYIN_BOUNDARIES: ReadonlyArray<{ letter: string; char: string }> = [
  { letter: 'A', char: '阿' },
  { letter: 'B', char: '八' },
  { letter: 'C', char: '擦' },
  { letter: 'D', char: '搭' },
  { letter: 'E', char: '妸' },
  { letter: 'F', char: '发' },
  { letter: 'G', char: '旮' },
  { letter: 'H', char: '哈' },
  { letter: 'J', char: '讥' },
  { letter: 'K', char: '咔' },
  { letter: 'L', char: '垃' },
  { letter: 'M', char: '妈' },
  { letter: 'N', char: '拿' },
  { letter: 'O', char: '噢' },
  { letter: 'P', char: '趴' },
  { letter: 'Q', char: '期' },
  { letter: 'R', char: '然' },
  { letter: 'S', char: '撒' },
  { letter: 'T', char: '塌' },
  { letter: 'W', char: '挖' },
  { letter: 'X', char: '昔' },
  { letter: 'Y', char: '压' },
  { letter: 'Z', char: '匝' },
];

const pinyinCollator = new Intl.Collator('zh-Hans-CN', {
  sensitivity: 'base',
  numeric: true,
});

const charInitialCache = new Map<string, string>();

/**
 * Returns the uppercase A-Z initial letter for a single character, or '' if non-alphanumeric/non-CJK.
 */
export function getCharPinyinInitial(ch: string): string {
  if (!ch) return '';
  const cached = charInitialCache.get(ch);
  if (cached !== undefined) return cached;

  // ASCII letters (e.g., ICU, CT, MRI, DSA, B超, EICU, NICU)
  if (/^[A-Za-z]$/.test(ch)) {
    const upper = ch.toUpperCase();
    charInitialCache.set(ch, upper);
    return upper;
  }

  // Digits stay as digits for acronym search (e.g., 120 -> 120), handled as '#' in top-level grouping
  if (/^[0-9]$/.test(ch)) {
    charInitialCache.set(ch, ch);
    return ch;
  }

  // Curated hospital/medical override table
  const override = MEDICAL_CHAR_INITIAL_OVERRIDES[ch];
  if (override) {
    charInitialCache.set(ch, override);
    return override;
  }

  // CJK Unified Ideographs range check
  if (/[\u4e00-\u9fff]/.test(ch)) {
    let matched = '#';
    for (let i = PINYIN_BOUNDARIES.length - 1; i >= 0; i--) {
      if (pinyinCollator.compare(ch, PINYIN_BOUNDARIES[i].char) >= 0) {
        matched = PINYIN_BOUNDARIES[i].letter;
        break;
      }
    }
    charInitialCache.set(ch, matched);
    return matched;
  }

  charInitialCache.set(ch, '');
  return '';
}

/**
 * Returns the A-Z index bucket for a department name (or '#' if it begins with digits/symbols).
 * Ignores leading whitespace, punctuation, and decorative brackets like "(一)".
 */
export function getFirstLetter(text: string): string {
  if (!text) return '#';
  const trimmed = text.trim();
  for (const ch of trimmed) {
    // Skip punctuation/brackets/spaces
    if (/[\s\-_—·•()（）[\]【】<>《》/\\.,，、:：]/.test(ch)) continue;
    const initial = getCharPinyinInitial(ch);
    if (/^[A-Z]$/.test(initial)) return initial;
    if (/^[0-9]$/.test(initial)) return '#';
  }
  return '#';
}

/**
 * Returns concatenated lowercase pinyin initials for all characters in text.
 * Example: "急诊科" -> "jzk", "重症医学科(ICU)" -> "zzyxkicu", "手术室" -> "sss"
 */
export function getPinyinInitials(text: string): string {
  if (!text) return '';
  let result = '';
  for (const ch of text) {
    const initial = getCharPinyinInitial(ch);
    if (initial && initial !== '#') {
      result += initial.toLowerCase();
    }
  }
  return result;
}

/**
 * Matches a department label against a search query using:
 * 1) Case-insensitive Chinese / English substring match
 * 2) Pinyin initial substring match (e.g. "jzk", "ss", "icu", "nk")
 * 3) Space-separated multi-token AND match
 */
export function matchesPinyinSearch(label: string, query: string): boolean {
  const q = query.trim().toLowerCase();
  if (!q) return true;

  const lowerLabel = label.toLowerCase();
  if (lowerLabel.includes(q)) return true;

  const initials = getPinyinInitials(label);
  if (initials.includes(q)) return true;

  // Support multi-word queries like "心 内" or "icu 二"
  const tokens = q.split(/\s+/).filter(Boolean);
  if (tokens.length > 1) {
    return tokens.every((token) => lowerLabel.includes(token) || initials.includes(token));
  }

  return false;
}

export interface PinyinGroup<T> {
  letter: string;
  items: T[];
}

/**
 * Groups items by their A-Z pinyin initial (with '#' placed at the end)
 * and sorts items within each group naturally by Chinese pinyin collation.
 */
export function groupByPinyinInitial<T>(
  items: readonly T[],
  getLabel: (item: T) => string
): PinyinGroup<T>[] {
  const map = new Map<string, T[]>();

  for (const item of items) {
    const letter = getFirstLetter(getLabel(item));
    const list = map.get(letter);
    if (list) {
      list.push(item);
    } else {
      map.set(letter, [item]);
    }
  }

  const groups: PinyinGroup<T>[] = [];
  for (const letter of ALPHABET_LETTERS) {
    const bucket = map.get(letter);
    if (bucket && bucket.length > 0) {
      bucket.sort((a, b) => pinyinCollator.compare(getLabel(a), getLabel(b)));
      groups.push({ letter, items: bucket });
    }
  }

  const otherBucket = map.get('#');
  if (otherBucket && otherBucket.length > 0) {
    otherBucket.sort((a, b) => pinyinCollator.compare(getLabel(a), getLabel(b)));
    groups.push({ letter: '#', items: otherBucket });
  }

  return groups;
}
