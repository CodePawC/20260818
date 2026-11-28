/**
 * 中国国家法定节假日与调休补班日历识别引擎（2025 - 2027 完整法定排期 + 跨年兜底）
 * 用于医学工程科排班管理：自动区分法定节假日（休）、调休补班日（班）、普通双休日与工作日，
 * 并支持按单个法定假期或全年法定假期汇总生成/导出医院应急值班排班表。
 */

export type ChinaCalendarDayKind =
  | 'statutory_holiday'
  | 'adjusted_workday'
  | 'weekend'
  | 'workday';

export interface ChinaCalendarDayInfo {
  dateISO: string;
  dayKind: ChinaCalendarDayKind;
  /** 是否为非工作日（国家法定节假日或普通双休日；调休补班日为 false） */
  isOffDay: boolean;
  isStatutoryHoliday: boolean;
  isAdjustedWorkday: boolean;
  holidayId?: string;
  holidayName?: string;
  /** 表头/日历格精简标签，如 "春节·休"、"国庆·休"、"补班" */
  shortTag?: string;
}

export interface StatutoryHolidayPeriod {
  id: string;
  year: number;
  /** 完整名称，如 "2026年国庆节" */
  title: string;
  /** 节日简称，如 "国庆节" */
  holidayName: string;
  startDate: string; // YYYY-MM-DD
  endDate: string; // YYYY-MM-DD
  dates: string[];
  adjustedWorkdays: string[];
  dayCount: number;
  statutoryNote: string;
}

interface RawHolidaySpec {
  id: string;
  year: number;
  holidayName: string;
  startDate: string;
  endDate: string;
  adjustedWorkdays: string[];
  statutoryNote: string;
}

function expandDateRange(startISO: string, endISO: string): string[] {
  const [sy, sm, sd] = startISO.split('-').map(Number);
  const [ey, em, ed] = endISO.split('-').map(Number);
  const cur = new Date(sy, (sm || 1) - 1, sd || 1);
  const end = new Date(ey, (em || 1) - 1, ed || 1);
  const res: string[] = [];
  let guard = 0;
  while (cur <= end && guard < 31) {
    const y = cur.getFullYear();
    const m = String(cur.getMonth() + 1).padStart(2, '0');
    const d = String(cur.getDate()).padStart(2, '0');
    res.push(`${y}-${m}-${d}`);
    cur.setDate(cur.getDate() + 1);
    guard++;
  }
  return res;
}

const RAW_HOLIDAY_SPECS: RawHolidaySpec[] = [
  // ==================== 2025 年国家法定节假日 ====================
  {
    id: '2025-new-year',
    year: 2025,
    holidayName: '元旦',
    startDate: '2025-01-01',
    endDate: '2025-01-01',
    adjustedWorkdays: [],
    statutoryNote: '1月1日放假1天，不调休'
  },
  {
    id: '2025-spring-festival',
    year: 2025,
    holidayName: '春节',
    startDate: '2025-01-28',
    endDate: '2025-02-04',
    adjustedWorkdays: ['2025-01-26', '2025-02-08'],
    statutoryNote: '除夕至初七放假调休共8天，1月26日、2月8日补班'
  },
  {
    id: '2025-qingming',
    year: 2025,
    holidayName: '清明节',
    startDate: '2025-04-04',
    endDate: '2025-04-06',
    adjustedWorkdays: [],
    statutoryNote: '4月4日至6日放假共3天，不调休'
  },
  {
    id: '2025-labor-day',
    year: 2025,
    holidayName: '劳动节',
    startDate: '2025-05-01',
    endDate: '2025-05-05',
    adjustedWorkdays: ['2025-04-27'],
    statutoryNote: '5月1日至5日放假调休共5天，4月27日补班'
  },
  {
    id: '2025-dragon-boat',
    year: 2025,
    holidayName: '端午节',
    startDate: '2025-05-31',
    endDate: '2025-06-02',
    adjustedWorkdays: [],
    statutoryNote: '5月31日至6月2日放假共3天'
  },
  {
    id: '2025-national-midautumn',
    year: 2025,
    holidayName: '国庆中秋',
    startDate: '2025-10-01',
    endDate: '2025-10-08',
    adjustedWorkdays: ['2025-09-28', '2025-10-11'],
    statutoryNote: '国庆节与中秋节连休共8天，9月28日、10月11日补班'
  },

  // ==================== 2026 年国家法定节假日 ====================
  {
    id: '2026-new-year',
    year: 2026,
    holidayName: '元旦',
    startDate: '2026-01-01',
    endDate: '2026-01-03',
    adjustedWorkdays: ['2026-01-04'],
    statutoryNote: '1月1日至3日放假调休共3天，1月4日(周日)补班'
  },
  {
    id: '2026-spring-festival',
    year: 2026,
    holidayName: '春节',
    startDate: '2026-02-15',
    endDate: '2026-02-23',
    adjustedWorkdays: ['2026-02-14', '2026-02-28'],
    statutoryNote: '腊月廿八至正月初七放假调休共9天，2月14日、2月28日补班'
  },
  {
    id: '2026-qingming',
    year: 2026,
    holidayName: '清明节',
    startDate: '2026-04-04',
    endDate: '2026-04-06',
    adjustedWorkdays: [],
    statutoryNote: '4月4日至6日放假共3天，不调休'
  },
  {
    id: '2026-labor-day',
    year: 2026,
    holidayName: '劳动节',
    startDate: '2026-05-01',
    endDate: '2026-05-05',
    adjustedWorkdays: ['2026-05-09'],
    statutoryNote: '5月1日至5日放假调休共5天，5月9日(周六)补班'
  },
  {
    id: '2026-dragon-boat',
    year: 2026,
    holidayName: '端午节',
    startDate: '2026-06-19',
    endDate: '2026-06-21',
    adjustedWorkdays: [],
    statutoryNote: '6月19日至21日放假共3天，不调休'
  },
  {
    id: '2026-mid-autumn',
    year: 2026,
    holidayName: '中秋节',
    startDate: '2026-09-25',
    endDate: '2026-09-27',
    adjustedWorkdays: [],
    statutoryNote: '9月25日至27日放假共3天，不调休'
  },
  {
    id: '2026-national-day',
    year: 2026,
    holidayName: '国庆节',
    startDate: '2026-10-01',
    endDate: '2026-10-07',
    adjustedWorkdays: ['2026-09-20', '2026-10-10'],
    statutoryNote: '10月1日至7日放假调休共7天，9月20日、10月10日补班'
  },

  // ==================== 2027 年国家法定节假日 ====================
  {
    id: '2027-new-year',
    year: 2027,
    holidayName: '元旦',
    startDate: '2027-01-01',
    endDate: '2027-01-03',
    adjustedWorkdays: [],
    statutoryNote: '1月1日至3日放假共3天，不调休'
  },
  {
    id: '2027-spring-festival',
    year: 2027,
    holidayName: '春节',
    startDate: '2027-02-05',
    endDate: '2027-02-11',
    adjustedWorkdays: ['2027-02-04', '2027-02-14'],
    statutoryNote: '除夕至初六放假调休共7天，2月4日、2月14日补班'
  },
  {
    id: '2027-qingming',
    year: 2027,
    holidayName: '清明节',
    startDate: '2027-04-03',
    endDate: '2027-04-05',
    adjustedWorkdays: [],
    statutoryNote: '4月3日至5日放假共3天，不调休'
  },
  {
    id: '2027-labor-day',
    year: 2027,
    holidayName: '劳动节',
    startDate: '2027-05-01',
    endDate: '2027-05-05',
    adjustedWorkdays: ['2027-04-25', '2027-05-08'],
    statutoryNote: '5月1日至5日放假调休共5天，4月25日、5月8日补班'
  },
  {
    id: '2027-dragon-boat',
    year: 2027,
    holidayName: '端午节',
    startDate: '2027-06-09',
    endDate: '2027-06-11',
    adjustedWorkdays: ['2027-06-12'],
    statutoryNote: '6月9日至11日放假调休共3天，6月12日补班'
  },
  {
    id: '2027-mid-autumn',
    year: 2027,
    holidayName: '中秋节',
    startDate: '2027-09-15',
    endDate: '2027-09-17',
    adjustedWorkdays: ['2027-09-18'],
    statutoryNote: '9月15日至17日放假调休共3天，9月18日补班'
  },
  {
    id: '2027-national-day',
    year: 2027,
    holidayName: '国庆节',
    startDate: '2027-10-01',
    endDate: '2027-10-07',
    adjustedWorkdays: ['2027-09-26', '2027-10-09'],
    statutoryNote: '10月1日至7日放假调休共7天，9月26日、10月9日补班'
  }
];

export const STATUTORY_HOLIDAY_PERIODS: StatutoryHolidayPeriod[] = RAW_HOLIDAY_SPECS.map(spec => {
  const dates = expandDateRange(spec.startDate, spec.endDate);
  return {
    id: spec.id,
    year: spec.year,
    title: `${spec.year}年${spec.holidayName}`,
    holidayName: spec.holidayName,
    startDate: spec.startDate,
    endDate: spec.endDate,
    dates,
    adjustedWorkdays: spec.adjustedWorkdays,
    dayCount: dates.length,
    statutoryNote: spec.statutoryNote
  };
});

export const SUPPORTED_HOLIDAY_YEARS: number[] = Array.from(
  new Set(STATUTORY_HOLIDAY_PERIODS.map(p => p.year))
).sort((a, b) => a - b);

// 预构建快速查询索引
const HOLIDAY_DATE_MAP = new Map<string, StatutoryHolidayPeriod>();
const ADJUSTED_WORKDAY_MAP = new Map<string, StatutoryHolidayPeriod>();

STATUTORY_HOLIDAY_PERIODS.forEach(period => {
  period.dates.forEach(d => HOLIDAY_DATE_MAP.set(d, period));
  period.adjustedWorkdays.forEach(d => ADJUSTED_WORKDAY_MAP.set(d, period));
});

const HOLIDAY_SHORT_NAME: Record<string, string> = {
  元旦: '元旦',
  春节: '春节',
  清明节: '清明',
  劳动节: '五一',
  端午节: '端午',
  中秋节: '中秋',
  国庆节: '国庆',
  国庆中秋: '国庆'
};

/**
 * 识别任意日期（YYYY-MM-DD）在中国国家法定节假日历中的属性
 */
export function getChinaCalendarDayInfo(dateISO: string): ChinaCalendarDayInfo {
  const matchedHoliday = HOLIDAY_DATE_MAP.get(dateISO);
  if (matchedHoliday) {
    const shortName = HOLIDAY_SHORT_NAME[matchedHoliday.holidayName] || matchedHoliday.holidayName;
    return {
      dateISO,
      dayKind: 'statutory_holiday',
      isOffDay: true,
      isStatutoryHoliday: true,
      isAdjustedWorkday: false,
      holidayId: matchedHoliday.id,
      holidayName: matchedHoliday.holidayName,
      shortTag: `${shortName}·休`
    };
  }

  const matchedAdjusted = ADJUSTED_WORKDAY_MAP.get(dateISO);
  if (matchedAdjusted) {
    return {
      dateISO,
      dayKind: 'adjusted_workday',
      isOffDay: false,
      isStatutoryHoliday: false,
      isAdjustedWorkday: true,
      holidayId: matchedAdjusted.id,
      holidayName: matchedAdjusted.holidayName,
      shortTag: '补班·班'
    };
  }

  // 非预设年份的公历固定法定假日兜底（元旦/五一/国庆）
  const [y, m, d] = dateISO.split('-').map(Number);
  if (!SUPPORTED_HOLIDAY_YEARS.includes(y)) {
    const mmdd = dateISO.slice(5);
    if (mmdd === '01-01') {
      return {
        dateISO,
        dayKind: 'statutory_holiday',
        isOffDay: true,
        isStatutoryHoliday: true,
        isAdjustedWorkday: false,
        holidayName: '元旦',
        shortTag: '元旦·休'
      };
    }
    if (mmdd === '05-01') {
      return {
        dateISO,
        dayKind: 'statutory_holiday',
        isOffDay: true,
        isStatutoryHoliday: true,
        isAdjustedWorkday: false,
        holidayName: '劳动节',
        shortTag: '五一·休'
      };
    }
    if (mmdd === '10-01' || mmdd === '10-02' || mmdd === '10-03') {
      return {
        dateISO,
        dayKind: 'statutory_holiday',
        isOffDay: true,
        isStatutoryHoliday: true,
        isAdjustedWorkday: false,
        holidayName: '国庆节',
        shortTag: '国庆·休'
      };
    }
  }

  const dow = new Date(y, (m || 1) - 1, d || 1).getDay();
  const isWeekend = dow === 0 || dow === 6;

  return {
    dateISO,
    dayKind: isWeekend ? 'weekend' : 'workday',
    isOffDay: isWeekend,
    isStatutoryHoliday: false,
    isAdjustedWorkday: false
  };
}

export function getStatutoryHolidayPeriodsByYear(year: number): StatutoryHolidayPeriod[] {
  return STATUTORY_HOLIDAY_PERIODS.filter(p => p.year === year);
}

/**
 * 获取当前正在进行或距离今天最近的下一个法定节假日周期
 */
export function getUpcomingOrCurrentHolidayPeriod(todayISO: string): StatutoryHolidayPeriod {
  const upcoming = STATUTORY_HOLIDAY_PERIODS.find(p => p.endDate >= todayISO);
  if (upcoming) return upcoming;
  return STATUTORY_HOLIDAY_PERIODS[STATUTORY_HOLIDAY_PERIODS.length - 1];
}
