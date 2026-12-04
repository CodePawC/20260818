import {
  DutyShiftEntry,
  DutyShiftTypeCode,
  CyclicPmRule,
  CyclicPmFrequency,
  DutyHandoverLog
} from '../types';
import {
  BiomedicalEngineerProfile,
  BiomedicalGroup,
  EngineeringWorkOrder
} from '../types/dispatchTypes';
import {
  getChinaCalendarDayInfo,
  StatutoryHolidayPeriod
} from './chinaHolidayCalendar';

const SHIFTS_STORAGE_KEY = 'medtech_duty_shifts_v1';
const PM_RULES_STORAGE_KEY = 'medtech_cyclic_pm_rules_v1';
const HANDOVERS_STORAGE_KEY = 'medtech_duty_handovers_v1';

export const DUTY_ROSTER_UPDATED_EVENT = 'medtech:duty-roster-updated';

export const BIOMEDICAL_GROUPS: BiomedicalGroup[] = [
  '急救生命支持技术组',
  '大型放射影像技术组',
  '临床检验与生化组',
  '腔镜微创手术组',
  '超声与综合诊疗组'
];

export const GROUP_DEFAULT_AREA: Record<string, string> = {
  急救生命支持技术组: '急诊科 / ICU / 应急设备库',
  大型放射影像技术组: '放射影像中心 / CT / MRI / DSA 机房',
  临床检验与生化组: '检验科 / 输血科 / 病理科',
  腔镜微创手术组: '麻醉手术科 / 洁净手术部 / 消毒供应中心',
  超声与综合诊疗组: '超声医学科 / 心电功能科 / 内镜中心'
};

export interface ShiftTypeMeta {
  code: DutyShiftTypeCode;
  label: string;
  shortLabel: string;
  timeRange: string;
  hours: number;
  isWorking: boolean;
  dispatchPriorityWeight: number; // 越大越优先推荐派工；0 表示休班不建议派工
  textColorClass: string;
  cellSurfaceClass: string;
  description: string;
}

export const SHIFT_TYPE_META: Record<DutyShiftTypeCode, ShiftTypeMeta> = {
  day_patrol: {
    code: 'day_patrol',
    label: '白班巡检',
    shortLabel: '白班',
    timeRange: '08:00-17:30',
    hours: 8,
    isWorking: true,
    dispatchPriorityWeight: 3,
    textColorClass: 'text-[#0066CC] dark:text-[#60A5FA]',
    cellSurfaceClass: 'bg-[#0066CC]/[0.07] dark:bg-[#2997FF]/[0.14]',
    description: '日常临床片区巡检与常规维修处置'
  },
  night_oncall: {
    code: 'night_oncall',
    label: '夜班主值',
    shortLabel: '夜值',
    timeRange: '17:30-次日08:00',
    hours: 12,
    isWorking: true,
    dispatchPriorityWeight: 4,
    textColorClass: 'text-[#B45309] dark:text-[#FBBF24]',
    cellSurfaceClass: 'bg-[#D97706]/[0.10] dark:bg-[#F59E0B]/[0.16]',
    description: '24H 急诊/ICU/手术室应急抢修主值班'
  },
  weekend_duty: {
    code: 'weekend_duty',
    label: '节假主值',
    shortLabel: '假值',
    timeRange: '08:00-次日08:00',
    hours: 12,
    isWorking: true,
    dispatchPriorityWeight: 4,
    textColorClass: 'text-[#C2410C] dark:text-[#FB923C]',
    cellSurfaceClass: 'bg-[#EA580C]/[0.10] dark:bg-[#F97316]/[0.16]',
    description: '周末与法定节假日全院装备主值守'
  },
  specialist_backup: {
    code: 'specialist_backup',
    label: '二线备班',
    shortLabel: '备班',
    timeRange: '全天听班支援',
    hours: 4,
    isWorking: true,
    dispatchPriorityWeight: 2,
    textColorClass: 'text-[#6D28D9] dark:text-[#A78BFA]',
    cellSurfaceClass: 'bg-[#7C3AED]/[0.08] dark:bg-[#8B5CF6]/[0.15]',
    description: '大型影像/生命支持/腔镜专科二线技术兜底'
  },
  pm_maintenance: {
    code: 'pm_maintenance',
    label: '定期维保',
    shortLabel: '维保',
    timeRange: '08:30-17:00',
    hours: 8,
    isWorking: true,
    dispatchPriorityWeight: 2,
    textColorClass: 'text-[#047857] dark:text-[#34D399]',
    cellSurfaceClass: 'bg-[#059669]/[0.09] dark:bg-[#10B981]/[0.15]',
    description: '周期性预防维护(PM)、强检送检或层流滤网专班'
  },
  rest: {
    code: 'rest',
    label: '轮休',
    shortLabel: '休',
    timeRange: '非在岗',
    hours: 0,
    isWorking: false,
    dispatchPriorityWeight: 0,
    textColorClass: 'text-[var(--app-text-muted)]',
    cellSurfaceClass: 'bg-transparent',
    description: '休班/调休，智能派工自动降权并提示风险'
  }
};

export const SHIFT_TYPE_ORDER: DutyShiftTypeCode[] = [
  'day_patrol',
  'night_oncall',
  'weekend_duty',
  'specialist_backup',
  'pm_maintenance',
  'rest'
];

export const WEEKDAY_LABELS = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];

export function formatDateISO(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function getTodayISO(): string {
  return formatDateISO(new Date());
}

export function getMonthKey(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

export function getMonthDates(year: number, monthIndex0: number): string[] {
  const dates: string[] = [];
  const totalDays = new Date(year, monthIndex0 + 1, 0).getDate();
  for (let day = 1; day <= totalDays; day++) {
    dates.push(formatDateISO(new Date(year, monthIndex0, day)));
  }
  return dates;
}

export function parseISODate(dateStr: string): Date {
  const [y, m, d] = dateStr.split('-').map(Number);
  return new Date(y, (m || 1) - 1, d || 1);
}

export function getWeekdayOfISO(dateStr: string): number {
  return parseISODate(dateStr).getDay();
}

export function getWeekDatesContaining(anchorISO: string): string[] {
  const anchor = parseISODate(anchorISO);
  const dow = anchor.getDay();
  const mondayOffset = dow === 0 ? -6 : 1 - dow;
  const monday = new Date(anchor.getFullYear(), anchor.getMonth(), anchor.getDate() + mondayOffset);
  const res: string[] = [];
  for (let i = 0; i < 7; i++) {
    res.push(formatDateISO(new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() + i)));
  }
  return res;
}

export function formatCyclicRuleCadence(rule: CyclicPmRule): string {
  if (rule.frequency === 'weekly') {
    return `每周${WEEKDAY_LABELS[rule.dayOfWeek ?? 1].replace('周', '')}`;
  }
  if (rule.frequency === 'biweekly') {
    return `每双周${WEEKDAY_LABELS[rule.dayOfWeek ?? 3].replace('周', '')}`;
  }
  return `每月 ${rule.dayOfMonth ?? 10} 日`;
}

export const FREQUENCY_LABELS: Record<CyclicPmFrequency, string> = {
  weekly: '每周循环',
  biweekly: '每双周循环',
  monthly: '每月固定日'
};

export function buildDefaultCyclicPmRules(): CyclicPmRule[] {
  return [
    {
      id: 'CPM-001',
      name: 'ICU/急诊生命支持设备周巡检与自检',
      group: '急救生命支持技术组',
      engineerId: 'ENG-02',
      engineerName: '李晓峰',
      targetDepartment: '重症医学科 (ICU) / 急诊科',
      equipmentScope: '呼吸机气密性自检、除颤仪充放电核验、监护仪导联巡检',
      frequency: 'weekly',
      dayOfWeek: 1, // 周一
      shiftType: 'pm_maintenance',
      autoCreateWorkOrder: true,
      active: true,
      notes: '每周一上午优先执行，保障危重症急救设备 100% 完好待命'
    },
    {
      id: 'CPM-002',
      name: '大型影像中心 CT/DSA 稳定性校准专班',
      group: '大型放射影像技术组',
      engineerId: 'ENG-04',
      engineerName: '张建国',
      targetDepartment: '医学影像科 / 介入导管室',
      equipmentScope: '64排CT水模校准、DR平板探测器本底校准、冷却机温湿度核查',
      frequency: 'biweekly',
      dayOfWeek: 3, // 双周三
      shiftType: 'pm_maintenance',
      autoCreateWorkOrder: true,
      active: true,
      notes: '避开门诊高峰时段，协同放射技师长开展晨间空窗质控'
    },
    {
      id: 'CPM-003',
      name: '洁净手术部层流滤网压差与吊塔专检',
      group: '腔镜微创手术组',
      engineerId: 'ENG-08',
      engineerName: '郭晓',
      targetDepartment: '麻醉手术科',
      equipmentScope: '手术间初/中/高效压差巡测、麻醉机蒸发罐与吊塔气体终端检漏',
      frequency: 'weekly',
      dayOfWeek: 5, // 周五
      shiftType: 'pm_maintenance',
      autoCreateWorkOrder: true,
      active: true,
      notes: '与层流净化管理台账联动，发现滤网临期直接触发换网存证'
    },
    {
      id: 'CPM-004',
      name: '检验科生化发光流水线月度深度 PM',
      group: '临床检验与生化组',
      engineerId: 'ENG-06',
      engineerName: '王慧',
      targetDepartment: '检验科',
      equipmentScope: '采样针液路清洗、光学比色杯透光率校准、纯水电导率核验',
      frequency: 'monthly',
      dayOfMonth: 10,
      shiftType: 'pm_maintenance',
      autoCreateWorkOrder: true,
      active: true,
      notes: '每月10日下午标本高峰后开展深度预防性维护'
    },
    {
      id: 'CPM-005',
      name: '超声探头声功率与心电导联月度巡检',
      group: '超声与综合诊疗组',
      engineerId: 'ENG-09',
      engineerName: '周宏宇',
      targetDepartment: '超声医学科 / 功能检查科',
      equipmentScope: '彩超探头阵列盲元检测、主机防尘网清洁、心电图机定标核查',
      frequency: 'monthly',
      dayOfMonth: 15,
      shiftType: 'pm_maintenance',
      autoCreateWorkOrder: false,
      active: true,
      notes: '每月15日覆盖全院彩超与常规功能检查室'
    }
  ];
}

/**
 * 判断某日期是否命中某条周期性维保班次规则
 */
export function doesDateMatchCyclicRule(dateISO: string, rule: CyclicPmRule): boolean {
  if (!rule.active) return false;
  const d = parseISODate(dateISO);
  if (rule.frequency === 'weekly') {
    return d.getDay() === (rule.dayOfWeek ?? 1);
  }
  if (rule.frequency === 'biweekly') {
    if (d.getDay() !== (rule.dayOfWeek ?? 3)) return false;
    // 以自然月第 1、3、5 周匹配双周节奏，直观稳定
    const weekOfMonth = Math.ceil(d.getDate() / 7);
    return weekOfMonth % 2 === 1;
  }
  if (rule.frequency === 'monthly') {
    return d.getDate() === (rule.dayOfMonth ?? 10);
  }
  return false;
}

/**
 * 为指定月份生成均衡、贴合三甲医工科业务逻辑的初始/一键轮班排班表
 */
export function generateBalancedMonthShifts(
  year: number,
  monthIndex0: number,
  engineers: BiomedicalEngineerProfile[],
  pmRules: CyclicPmRule[],
  existingShifts: DutyShiftEntry[] = []
): DutyShiftEntry[] {
  const dates = getMonthDates(year, monthIndex0);
  const monthPrefix = `${year}-${String(monthIndex0 + 1).padStart(2, '0')}`;
  const keptOtherMonths = existingShifts.filter(s => !s.date.startsWith(monthPrefix));
  const generated: DutyShiftEntry[] = [];

  if (engineers.length === 0) return keptOtherMonths;

  // 夜班/周末/法定节假日主值轮换队列（全科10名工程师轮转，确保每人负荷均衡）
  dates.forEach((dateISO, dayIdx) => {
    const calInfo = getChinaCalendarDayInfo(dateISO);
    const isOffDay = calInfo.isOffDay; // 法定节假日或普通双休日（调休补班日按工作日排班）
    const primaryIdx = dayIdx % engineers.length;
    const backupIdx = (dayIdx + 3) % engineers.length;
    const prevPrimaryIdx = (dayIdx - 1 + engineers.length) % engineers.length;

    engineers.forEach((eng, engIdx) => {
      // 1. 优先检查该工程师当天是否命中启用的定期维保周期规则（工作日及调休补班日优先）
      const matchedPmRule = !isOffDay
        ? pmRules.find(r => r.active && r.engineerId === eng.id && doesDateMatchCyclicRule(dateISO, r))
        : undefined;

      let shiftType: DutyShiftTypeCode = 'day_patrol';
      let dutyArea = GROUP_DEFAULT_AREA[eng.group] || eng.group;
      let pmRuleId: string | undefined;
      let pmTaskTitle: string | undefined;
      let notes: string | undefined;

      if (isOffDay) {
        if (engIdx === primaryIdx) {
          shiftType = 'weekend_duty';
          dutyArea = calInfo.isStatutoryHoliday
            ? `全院 24H 应急主值（${calInfo.holidayName}法定假日保障）`
            : '全院 24H 应急主值（急诊/ICU/手术室优先）';
          if (calInfo.isStatutoryHoliday) {
            notes = `${calInfo.holidayName}国家法定假日 24H 主值守`;
          }
        } else if (engIdx === backupIdx) {
          shiftType = 'specialist_backup';
          dutyArea = calInfo.isStatutoryHoliday
            ? `${eng.group} · ${calInfo.holidayName}二线备班`
            : `${eng.group} · 节假二线备班`;
          if (calInfo.isStatutoryHoliday) {
            notes = `${calInfo.holidayName}法定假日专科听班支援`;
          }
        } else {
          shiftType = 'rest';
          dutyArea = calInfo.isStatutoryHoliday
            ? `${calInfo.holidayName}法定休假`
            : '周末轮休';
        }
      } else {
        if (calInfo.isAdjustedWorkday) {
          notes = `${calInfo.holidayName || '法定假日'}调休补班日`;
        }
        if (engIdx === primaryIdx) {
          shiftType = 'night_oncall';
          dutyArea = '全院夜间应急主值（17:30-次日08:00）';
        } else if (engIdx === prevPrimaryIdx && dayIdx > 0) {
          // 夜班主值次日补休，符合医院医工科排班劳动规范
          shiftType = 'rest';
          dutyArea = '夜班后补休';
        } else if (matchedPmRule) {
          shiftType = matchedPmRule.shiftType || 'pm_maintenance';
          dutyArea = matchedPmRule.targetDepartment;
          pmRuleId = matchedPmRule.id;
          pmTaskTitle = matchedPmRule.name;
        } else if (engIdx === backupIdx) {
          shiftType = 'specialist_backup';
          dutyArea = `${GROUP_DEFAULT_AREA[eng.group] || eng.group} · 专科二线备班`;
        } else {
          shiftType = 'day_patrol';
        }
      }

      generated.push({
        id: `SHF-${dateISO}-${eng.id}`,
        date: dateISO,
        engineerId: eng.id,
        engineerName: eng.name,
        group: eng.group,
        shiftType,
        dutyArea,
        pmRuleId,
        pmTaskTitle,
        notes,
        linkedWorkOrderIds: [],
        updatedBy: '系统智能均衡排班',
        updatedAt: new Date().toISOString().slice(0, 16).replace('T', ' ')
      });
    });
  });

  return [...keptOtherMonths, ...generated];
}

export function buildDefaultHandoverLogs(): DutyHandoverLog[] {
  const today = getTodayISO();
  const yesterdayDate = new Date();
  yesterdayDate.setDate(yesterdayDate.getDate() - 1);
  const yesterday = formatDateISO(yesterdayDate);

  return [
    {
      id: 'HO-2026-001',
      shiftDate: today,
      shiftLabel: '早班交接（夜班主值 → 白班调度）',
      outgoingEngineerId: 'ENG-02',
      outgoingEngineerName: '李晓峰',
      incomingEngineerId: 'ENG-01',
      incomingEngineerName: '崔伟',
      pendingWorkOrderCount: 2,
      linkedOrderSummary: 'ICU 03床呼吸机呼气阀已备件闭环；影像科移动DR平板待白班继续联调',
      emergencyEquipmentNote: '应急设备库呼吸机 2 台、除颤仪 3 台均满电待命，无超期未还借调单',
      keyRisks: '麻醉手术科 3 号洁净手术间高效滤网压差偏高，建议周五维保专班重点复测',
      handoverTime: `${today} 08:05`,
      status: 'confirmed'
    },
    {
      id: 'HO-2026-002',
      shiftDate: yesterday,
      shiftLabel: '晚班交接（白班巡检 → 夜班主值）',
      outgoingEngineerId: 'ENG-03',
      outgoingEngineerName: '孙志强',
      incomingEngineerId: 'ENG-02',
      incomingEngineerName: '李晓峰',
      pendingWorkOrderCount: 1,
      linkedOrderSummary: 'CT 扫描1室水模校准完成；门诊心电图机导联线已更换并验收',
      emergencyEquipmentNote: '急诊抢救室借用便携监护仪 1 台（预计次日上午归还）',
      keyRisks: '液氧站压力表本周四到期校验，已通知特种设备专管员跟进',
      handoverTime: `${yesterday} 17:32`,
      status: 'confirmed'
    }
  ];
}

let dutyRosterSyncTimer: ReturnType<typeof setTimeout> | null = null;
let dutyRosterPendingPatch: Partial<{
  shifts: DutyShiftEntry[];
  pmRules: CyclicPmRule[];
  handovers: DutyHandoverLog[];
}> = {};

function scheduleDutyRosterServerSync(
  patch: Partial<{
    shifts: DutyShiftEntry[];
    pmRules: CyclicPmRule[];
    handovers: DutyHandoverLog[];
  }>
): void {
  if (typeof window === 'undefined' || typeof window.fetch !== 'function') return;
  dutyRosterPendingPatch = { ...dutyRosterPendingPatch, ...patch };
  if (dutyRosterSyncTimer) clearTimeout(dutyRosterSyncTimer);
  dutyRosterSyncTimer = setTimeout(() => {
    const payload = { ...dutyRosterPendingPatch };
    dutyRosterPendingPatch = {};
    dutyRosterSyncTimer = null;
    window
      .fetch('/api/duty-roster', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      })
      .catch(() => {
        // 离线或无写权限时静默保留本地缓存
      });
  }, 180);
}

/**
 * 从后端拉取全院最新排班矩阵、定期维保规则与交接班日志，并同步到本地缓存。
 * 若服务端尚未初始化且本地已有排班数据，则保留本地数据待主管首次编辑保存时落库。
 */
export async function hydrateDutyRosterFromServer(): Promise<boolean> {
  if (typeof window === 'undefined' || typeof window.fetch !== 'function') return false;
  try {
    const res = await window.fetch('/api/duty-roster');
    if (!res.ok) return false;
    const json = await res.json();
    if (!json?.success || !json?.data || !json.initialized) return false;
    const { shifts, pmRules, handovers } = json.data as {
      shifts?: DutyShiftEntry[];
      pmRules?: CyclicPmRule[];
      handovers?: DutyHandoverLog[];
    };
    let updated = false;
    try {
      if (Array.isArray(shifts) && shifts.length > 0) {
        localStorage.setItem(SHIFTS_STORAGE_KEY, JSON.stringify(shifts));
        updated = true;
      }
      if (Array.isArray(pmRules) && pmRules.length > 0) {
        localStorage.setItem(PM_RULES_STORAGE_KEY, JSON.stringify(pmRules));
        updated = true;
      }
      if (Array.isArray(handovers) && handovers.length > 0) {
        localStorage.setItem(HANDOVERS_STORAGE_KEY, JSON.stringify(handovers));
        updated = true;
      }
    } catch {
      // ignore storage quota error
    }
    if (updated) {
      notifyDutyRosterUpdated();
    }
    return updated;
  } catch {
    return false;
  }
}

export function loadCyclicPmRules(): CyclicPmRule[] {
  try {
    const raw = localStorage.getItem(PM_RULES_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed) && parsed.length > 0) return parsed;
    }
  } catch {
    // fallback
  }
  const defaults = buildDefaultCyclicPmRules();
  try {
    localStorage.setItem(PM_RULES_STORAGE_KEY, JSON.stringify(defaults));
  } catch {
    // ignore
  }
  return defaults;
}

export function saveCyclicPmRules(rules: CyclicPmRule[]): void {
  try {
    localStorage.setItem(PM_RULES_STORAGE_KEY, JSON.stringify(rules));
  } catch {
    // ignore
  }
  scheduleDutyRosterServerSync({ pmRules: rules });
  notifyDutyRosterUpdated();
}

export function loadDutyShifts(engineers: BiomedicalEngineerProfile[]): DutyShiftEntry[] {
  const now = new Date();
  const currentMonthKey = getMonthKey(now);
  const nextMonthDate = new Date(now.getFullYear(), now.getMonth() + 1, 1);
  const nextMonthKey = getMonthKey(nextMonthDate);

  let stored: DutyShiftEntry[] = [];
  try {
    const raw = localStorage.getItem(SHIFTS_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) stored = parsed;
    }
  } catch {
    stored = [];
  }

  const hasCurrentMonth = stored.some(s => s.date.startsWith(currentMonthKey));
  const hasNextMonth = stored.some(s => s.date.startsWith(nextMonthKey));

  if (!hasCurrentMonth || !hasNextMonth) {
    const rules = loadCyclicPmRules();
    let updated = [...stored];
    if (!hasCurrentMonth) {
      updated = generateBalancedMonthShifts(now.getFullYear(), now.getMonth(), engineers, rules, updated);
    }
    if (!hasNextMonth) {
      updated = generateBalancedMonthShifts(
        nextMonthDate.getFullYear(),
        nextMonthDate.getMonth(),
        engineers,
        rules,
        updated
      );
    }
    try {
      localStorage.setItem(SHIFTS_STORAGE_KEY, JSON.stringify(updated));
    } catch {
      // ignore
    }
    return updated;
  }

  return stored;
}

export function saveDutyShifts(shifts: DutyShiftEntry[]): void {
  try {
    localStorage.setItem(SHIFTS_STORAGE_KEY, JSON.stringify(shifts));
  } catch {
    // ignore
  }
  scheduleDutyRosterServerSync({ shifts });
  notifyDutyRosterUpdated();
}

export function loadDutyHandovers(): DutyHandoverLog[] {
  try {
    const raw = localStorage.getItem(HANDOVERS_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed) && parsed.length > 0) return parsed;
    }
  } catch {
    // fallback
  }
  const defaults = buildDefaultHandoverLogs();
  try {
    localStorage.setItem(HANDOVERS_STORAGE_KEY, JSON.stringify(defaults));
  } catch {
    // ignore
  }
  return defaults;
}

export function saveDutyHandovers(logs: DutyHandoverLog[]): void {
  try {
    localStorage.setItem(HANDOVERS_STORAGE_KEY, JSON.stringify(logs));
  } catch {
    // ignore
  }
  scheduleDutyRosterServerSync({ handovers: logs });
  notifyDutyRosterUpdated();
}

export function notifyDutyRosterUpdated(): void {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(DUTY_ROSTER_UPDATED_EVENT));
  }
}

/**
 * 将派工单号反向写入工程师当日班次记录中，实现排班 ↔ 派工双向追溯
 */
export function linkWorkOrderToShift(
  engineerId: string,
  workOrderId: string,
  dateISO: string = getTodayISO(),
  engineers?: BiomedicalEngineerProfile[]
): void {
  try {
    const raw = localStorage.getItem(SHIFTS_STORAGE_KEY);
    const list: DutyShiftEntry[] = raw ? JSON.parse(raw) : [];
    const idx = list.findIndex(s => s.engineerId === engineerId && s.date === dateISO);
    if (idx >= 0) {
      const existingIds = list[idx].linkedWorkOrderIds || [];
      if (!existingIds.includes(workOrderId)) {
        list[idx] = {
          ...list[idx],
          linkedWorkOrderIds: [workOrderId, ...existingIds]
        };
        saveDutyShifts(list);
      }
    } else if (engineers) {
      const eng = engineers.find(e => e.id === engineerId);
      if (eng) {
        list.push({
          id: `SHF-${dateISO}-${eng.id}`,
          date: dateISO,
          engineerId: eng.id,
          engineerName: eng.name,
          group: eng.group,
          shiftType: 'day_patrol',
          dutyArea: GROUP_DEFAULT_AREA[eng.group] || eng.group,
          linkedWorkOrderIds: [workOrderId],
          updatedBy: '派工单自动关联',
          updatedAt: new Date().toISOString().slice(0, 16).replace('T', ' ')
        });
        saveDutyShifts(list);
      }
    }
  } catch {
    // ignore storage errors
  }
}

export interface EngineerLiveDutySnapshot {
  shiftType: DutyShiftTypeCode;
  label: string;
  shortLabel: string;
  timeRange: string;
  dutyArea: string;
  isOnDuty: boolean;
  priorityWeight: number;
  pmTaskTitle?: string;
}

/**
 * 读取指定工程师在某日（默认今日）的实时在岗与值班状态（供智能派工推荐与派工弹窗实时调用）
 */
export function getEngineerDutySnapshot(
  engineerId: string,
  dateISO: string = getTodayISO(),
  shiftsOverride?: DutyShiftEntry[]
): EngineerLiveDutySnapshot | null {
  try {
    const shifts =
      shiftsOverride ||
      (() => {
        const raw = localStorage.getItem(SHIFTS_STORAGE_KEY);
        return raw ? (JSON.parse(raw) as DutyShiftEntry[]) : [];
      })();
    const found = shifts.find(s => s.engineerId === engineerId && s.date === dateISO);
    if (!found) return null;
    const meta = SHIFT_TYPE_META[found.shiftType];
    return {
      shiftType: found.shiftType,
      label: meta.label,
      shortLabel: meta.shortLabel,
      timeRange: meta.timeRange,
      dutyArea: found.dutyArea,
      isOnDuty: meta.isWorking,
      priorityWeight: meta.dispatchPriorityWeight,
      pmTaskTitle: found.pmTaskTitle
    };
  } catch {
    return null;
  }
}

/**
 * 读取今日全科值班概览（供派工大厅顶部值班联动条展示）
 */
export function getTodayDutySummary(
  engineers: BiomedicalEngineerProfile[],
  shiftsOverride?: DutyShiftEntry[]
) {
  const today = getTodayISO();
  const shifts = shiftsOverride || loadDutyShifts(engineers);
  const todayShifts = shifts.filter(s => s.date === today);

  const onDutyShifts = todayShifts.filter(s => SHIFT_TYPE_META[s.shiftType]?.isWorking);
  const primaryOncall = todayShifts.find(
    s => s.shiftType === 'night_oncall' || s.shiftType === 'weekend_duty'
  );
  const backupOncall = todayShifts.find(s => s.shiftType === 'specialist_backup');
  const pmScheduledCount = todayShifts.filter(s => s.shiftType === 'pm_maintenance').length;
  const restCount = todayShifts.filter(s => s.shiftType === 'rest').length;

  const primaryEngineer = primaryOncall
    ? engineers.find(e => e.id === primaryOncall.engineerId)
    : undefined;
  const backupEngineer = backupOncall
    ? engineers.find(e => e.id === backupOncall.engineerId)
    : undefined;

  return {
    today,
    onDutyCount: onDutyShifts.length,
    totalEngineers: engineers.length,
    restCount,
    pmScheduledCount,
    primaryOncall,
    primaryEngineer,
    backupOncall,
    backupEngineer,
    todayShifts
  };
}

/**
 * 根据定期维保周期班次一键构造标准 PM 派工单（写入 dispatch 工单池）
 */
export function buildPmWorkOrderFromShift(
  shift: DutyShiftEntry,
  rule: CyclicPmRule | undefined,
  engineer: BiomedicalEngineerProfile | undefined,
  dispatcherName: string
): EngineeringWorkOrder {
  const nowStr = new Date().toISOString().slice(0, 16).replace('T', ' ');
  const seq = String(Math.floor(100 + Math.random() * 899));
  const id = `WO-PM-${shift.date.replace(/-/g, '')}-${seq}`;
  return {
    id,
    equipmentId: `PM-SCOPE-${shift.pmRuleId || shift.id}`,
    equipmentName: shift.pmTaskTitle || rule?.name || `${shift.group} 周期预防性维护`,
    equipmentModel: rule ? formatCyclicRuleCadence(rule) : '周期性专班',
    equipmentSn: shift.pmRuleId || 'CYCLIC-PM',
    category: '预防性维护(PM)',
    department: rule?.targetDepartment || shift.dutyArea,
    location: rule?.targetDepartment || shift.dutyArea,
    reporterName: `${dispatcherName} (排班引擎自动下发)`,
    reporterPhone: engineer?.phone || '7991100',
    reportTime: nowStr,
    priority: 'P4_PLANNED',
    workOrderType: 'pm_maintenance',
    faultDescription: `【排班周期维保联动】计划日期 ${shift.date} · 作业范围：${rule?.equipmentScope || shift.dutyArea}。请按医工科预防性维护 SOP 完成巡检、安全测试与记录归档。`,
    status: 'dispatched',
    biomedicalGroup: shift.group as BiomedicalGroup,
    source: 'pm',
    dispatcherName,
    dispatchTime: nowStr,
    dispatchNotes: `由《值班排班管理》定期维保周期班次自动派发至 ${shift.engineerName}，请按排班日期（${shift.date}）落实执行。`,
    assignedEngineerId: shift.engineerId,
    assignedEngineerName: shift.engineerName,
    assignedEngineerPhone: engineer?.phone || '',
    partsReplaced: [],
    totalRepairCost: 0,
    totalDowntimeHours: 0,
    slaResponseLimitMinutes: 1440,
    slaRepairLimitHours: 48,
    isSlaResponseMet: true,
    isSlaRepairMet: true
  };
}

// ==================== 定期维保分配冲突检测与派工建议引擎 ====================

export type PmConflictSeverity = 'high' | 'medium';

export type PmConflictCategory =
  | 'shift_oncall_overlap'
  | 'shift_rest_overlap'
  | 'shift_pm_duplicate'
  | 'workload_overload';

export interface PmConflictAlertItem {
  id: string;
  date: string; // YYYY-MM-DD
  severity: PmConflictSeverity;
  category: PmConflictCategory;
  title: string;
  detail: string;
  existingShiftLabel?: string;
}

export interface PmAlternativeSuggestion {
  engineer: BiomedicalEngineerProfile;
  reason: string;
  activeWorkOrderCount: number;
  conflictCount: number;
  shiftLabel?: string;
}

export interface PmConflictCheckReport {
  hasConflict: boolean;
  highRiskCount: number;
  mediumRiskCount: number;
  engineerId: string;
  engineerName: string;
  activeWorkOrderCount: number;
  urgentWorkOrderCount: number;
  alerts: PmConflictAlertItem[];
  recommendedAlternatives: PmAlternativeSuggestion[];
}

function getEngineerWorkloadStats(engineerId: string, workOrders: EngineeringWorkOrder[]) {
  const activeOrders = workOrders.filter(
    o =>
      (o.assignedEngineerId === engineerId || o.proposedEngineerId === engineerId) &&
      !['closed', 'cancelled'].includes(o.status)
  );
  const urgentOrders = activeOrders.filter(
    o => o.priority === 'P1_CRITICAL' || o.priority === 'P2_URGENT'
  );
  return {
    activeCount: activeOrders.length,
    urgentCount: urgentOrders.length,
    activeOrderIds: activeOrders.map(o => o.id)
  };
}

function collectDateShiftConflicts(
  engineerId: string,
  targetDates: string[],
  shifts: DutyShiftEntry[],
  excludeRuleId?: string
): PmConflictAlertItem[] {
  const alerts: PmConflictAlertItem[] = [];
  const shiftByDate = new Map<string, DutyShiftEntry>();
  shifts.forEach(s => {
    if (s.engineerId === engineerId) shiftByDate.set(s.date, s);
  });

  targetDates.forEach(dateISO => {
    const existing = shiftByDate.get(dateISO);
    if (!existing) return;
    const meta = SHIFT_TYPE_META[existing.shiftType];

    if (existing.shiftType === 'night_oncall' || existing.shiftType === 'weekend_duty') {
      alerts.push({
        id: `CONF-ONCALL-${engineerId}-${dateISO}`,
        date: dateISO,
        severity: 'high',
        category: 'shift_oncall_overlap',
        title: `${dateISO.slice(5)} 既有「${meta.label}」时间冲突`,
        detail: `该日已排定 ${meta.label}（${meta.timeRange}），分配定期维保将挤占 24H 应急响应保障窗口`,
        existingShiftLabel: meta.label
      });
    } else if (existing.shiftType === 'rest') {
      alerts.push({
        id: `CONF-REST-${engineerId}-${dateISO}`,
        date: dateISO,
        severity: 'high',
        category: 'shift_rest_overlap',
        title: `${dateISO.slice(5)} 占用「${existing.dutyArea || '轮休'}」时段`,
        detail: `该日为工程师非在岗休班/夜班后补休窗口，安排定期维保易导致未到岗或违规连班`,
        existingShiftLabel: meta.label
      });
    } else if (
      existing.shiftType === 'pm_maintenance' &&
      (!excludeRuleId || existing.pmRuleId !== excludeRuleId)
    ) {
      alerts.push({
        id: `CONF-DUPPM-${engineerId}-${dateISO}`,
        date: dateISO,
        severity: 'high',
        category: 'shift_pm_duplicate',
        title: `${dateISO.slice(5)} 同日已有其他定期维保任务`,
        detail: `该日已排定「${existing.pmTaskTitle || '定期预防性维护专班'}」，单日双项维保存在工时冲突`,
        existingShiftLabel: meta.label
      });
    }
  });

  return alerts;
}

function buildWorkloadConflictAlerts(
  engineerId: string,
  anchorDateISO: string,
  workOrders: EngineeringWorkOrder[]
): {
  alerts: PmConflictAlertItem[];
  activeCount: number;
  urgentCount: number;
} {
  const { activeCount, urgentCount, activeOrderIds } = getEngineerWorkloadStats(engineerId, workOrders);
  const alerts: PmConflictAlertItem[] = [];

  if (urgentCount > 0) {
    alerts.push({
      id: `CONF-URGENT-WO-${engineerId}`,
      date: anchorDateISO,
      severity: 'high',
      category: 'workload_overload',
      title: `当前在办 ${urgentCount} 张 P1/P2 紧急工单（共 ${activeCount} 单未结）`,
      detail: `在办工单 ${activeOrderIds.slice(0, 3).join('、')} 尚未闭环，叠加定期维保极易引发抢修响应 SLA 超期`
    });
  } else if (activeCount >= 2) {
    alerts.push({
      id: `CONF-LOAD-HIGH-${engineerId}`,
      date: anchorDateISO,
      severity: 'high',
      category: 'workload_overload',
      title: `当前工单负荷偏高（在办 ${activeCount} 张未结工单）`,
      detail: `工程师当前在手工单已达饱和阈值（≥2单），建议分流定期维保任务至空闲同组人员`
    });
  } else if (activeCount === 1) {
    // 若存在 1 单未结工单且安排在近期（3天内），给出中等负荷预警
    const diffMs = parseISODate(anchorDateISO).getTime() - parseISODate(getTodayISO()).getTime();
    const diffDays = Math.round(diffMs / 86400000);
    if (diffDays <= 3 && diffDays >= -1) {
      alerts.push({
        id: `CONF-LOAD-MED-${engineerId}`,
        date: anchorDateISO,
        severity: 'medium',
        category: 'workload_overload',
        title: `近期存在在办工单叠加（当前在办 1 单：${activeOrderIds[0] || ''}）`,
        detail: `该工程师目前仍有未结维修工单，安排近期定期维保需注意现场工时衔接`
      });
    }
  }

  return { alerts, activeCount, urgentCount };
}

function findAlternativeEngineersForPm(
  excludeEngineerId: string,
  preferredGroup: string,
  targetDates: string[],
  shifts: DutyShiftEntry[],
  workOrders: EngineeringWorkOrder[],
  engineers: BiomedicalEngineerProfile[],
  excludeRuleId?: string
): PmAlternativeSuggestion[] {
  const anchorDate = targetDates[0] || getTodayISO();

  const scored = engineers
    .filter(e => e.id !== excludeEngineerId)
    .map(eng => {
      const shiftConflicts = collectDateShiftConflicts(eng.id, targetDates, shifts, excludeRuleId);
      const { activeCount, urgentCount } = getEngineerWorkloadStats(eng.id, workOrders);
      const totalConflicts = shiftConflicts.length + (urgentCount > 0 ? 2 : activeCount >= 2 ? 1 : 0);
      const sameGroup = eng.group === preferredGroup;
      const anchorSnap = getEngineerDutySnapshot(eng.id, anchorDate, shifts);
      const isWorkingAnchor = anchorSnap ? anchorSnap.isOnDuty : true;

      // 评分：冲突越少越好 > 同专业组优先 > 在岗优先 > 工单少优先
      const score =
        -totalConflicts * 500 +
        (sameGroup ? 200 : 0) +
        (isWorkingAnchor ? 80 : -60) -
        activeCount * 40 +
        eng.avgSatisfactionScore * 5;

      const reasonParts: string[] = [];
      if (sameGroup) reasonParts.push('同组对口');
      else reasonParts.push(`${eng.group.replace(/技术组|组/, '')}组支援`);
      if (shiftConflicts.length === 0) reasonParts.push('排班无冲突');
      else reasonParts.push(`仅 ${shiftConflicts.length} 处班次重叠`);
      reasonParts.push(activeCount === 0 ? '当前空闲(0单)' : `在办 ${activeCount} 单`);

      return {
        engineer: eng,
        reason: reasonParts.join(' · '),
        activeWorkOrderCount: activeCount,
        conflictCount: totalConflicts,
        shiftLabel: anchorSnap?.label,
        score
      };
    })
    .sort((a, b) => b.score - a.score);

  return scored.slice(0, 2).map(({ score: _score, ...rest }) => rest);
}

/**
 * 评估为指定工程师在“单个日期”分配定期维保任务时的既有排班与工单负荷冲突
 */
export function evaluateSingleDatePmConflict(
  engineerId: string,
  dateISO: string,
  shifts: DutyShiftEntry[],
  workOrders: EngineeringWorkOrder[],
  engineers: BiomedicalEngineerProfile[],
  excludeRuleId?: string
): PmConflictCheckReport {
  const eng = engineers.find(e => e.id === engineerId);
  const shiftAlerts = collectDateShiftConflicts(engineerId, [dateISO], shifts, excludeRuleId);
  const { alerts: workloadAlerts, activeCount, urgentCount } = buildWorkloadConflictAlerts(
    engineerId,
    dateISO,
    workOrders
  );
  const allAlerts = [...shiftAlerts, ...workloadAlerts];
  const highRiskCount = allAlerts.filter(a => a.severity === 'high').length;
  const mediumRiskCount = allAlerts.filter(a => a.severity === 'medium').length;

  const recommendedAlternatives =
    allAlerts.length > 0
      ? findAlternativeEngineersForPm(
          engineerId,
          eng?.group || '',
          [dateISO],
          shifts,
          workOrders,
          engineers,
          excludeRuleId
        )
      : [];

  return {
    hasConflict: allAlerts.length > 0,
    highRiskCount,
    mediumRiskCount,
    engineerId,
    engineerName: eng?.name || engineerId,
    activeWorkOrderCount: activeCount,
    urgentWorkOrderCount: urgentCount,
    alerts: allAlerts,
    recommendedAlternatives
  };
}

/**
 * 评估“定期维保周期班次规则”在目标月份内的全量时间冲突与当前工单工作量负荷
 */
export function evaluateCyclicRulePmConflicts(
  ruleCandidate: Pick<
    CyclicPmRule,
    'engineerId' | 'group' | 'frequency' | 'dayOfWeek' | 'dayOfMonth' | 'active'
  > & { id?: string },
  year: number,
  monthIndex0: number,
  shifts: DutyShiftEntry[],
  workOrders: EngineeringWorkOrder[],
  engineers: BiomedicalEngineerProfile[]
): PmConflictCheckReport {
  const eng = engineers.find(e => e.id === ruleCandidate.engineerId);
  const monthDates = getMonthDates(year, monthIndex0);
  const pseudoRule: CyclicPmRule = {
    id: ruleCandidate.id || '__DRAFT__',
    name: '',
    group: ruleCandidate.group,
    engineerId: ruleCandidate.engineerId,
    engineerName: eng?.name || '',
    targetDepartment: '',
    equipmentScope: '',
    frequency: ruleCandidate.frequency,
    dayOfWeek: ruleCandidate.dayOfWeek,
    dayOfMonth: ruleCandidate.dayOfMonth,
    shiftType: 'pm_maintenance',
    autoCreateWorkOrder: true,
    active: true
  };

  const matchedDates = monthDates.filter(d => doesDateMatchCyclicRule(d, pseudoRule));
  const shiftAlerts = collectDateShiftConflicts(
    ruleCandidate.engineerId,
    matchedDates,
    shifts,
    ruleCandidate.id
  );
  const nearestDate = matchedDates.find(d => d >= getTodayISO()) || matchedDates[0] || getTodayISO();
  const { alerts: workloadAlerts, activeCount, urgentCount } = buildWorkloadConflictAlerts(
    ruleCandidate.engineerId,
    nearestDate,
    workOrders
  );
  const allAlerts = [...shiftAlerts, ...workloadAlerts];
  const highRiskCount = allAlerts.filter(a => a.severity === 'high').length;
  const mediumRiskCount = allAlerts.filter(a => a.severity === 'medium').length;

  const recommendedAlternatives =
    allAlerts.length > 0
      ? findAlternativeEngineersForPm(
          ruleCandidate.engineerId,
          ruleCandidate.group || eng?.group || '',
          matchedDates,
          shifts,
          workOrders,
          engineers,
          ruleCandidate.id
        )
      : [];

  return {
    hasConflict: allAlerts.length > 0,
    highRiskCount,
    mediumRiskCount,
    engineerId: ruleCandidate.engineerId,
    engineerName: eng?.name || ruleCandidate.engineerId,
    activeWorkOrderCount: activeCount,
    urgentWorkOrderCount: urgentCount,
    alerts: allAlerts,
    recommendedAlternatives
  };
}

// ==================== 国家法定节假日排班加载与汇总导出辅助 ====================

export interface HolidayDutySummaryRow {
  dateISO: string;
  weekdayLabel: string;
  holidayName: string;
  dayTypeLabel: string; // 法定节假日 / 调休补班
  primaryName: string;
  primaryGroup: string;
  primaryPhone: string;
  primaryShiftLabel: string;
  backupName: string;
  backupGroup: string;
  backupPhone: string;
  onDutyCount: number;
  restCount: number;
  dutyAreaSummary: string;
  pmTasks: string[];
}

/**
 * 确保一个或多个法定节假日周期所跨越的所有月份均已生成排班记录（保留已有手动修改）
 */
export function ensureHolidayPeriodsShiftsLoaded(
  periods: StatutoryHolidayPeriod[],
  engineers: BiomedicalEngineerProfile[],
  pmRules: CyclicPmRule[],
  existingShifts: DutyShiftEntry[]
): { shifts: DutyShiftEntry[]; changed: boolean } {
  const monthKeys = new Set<string>();
  periods.forEach(p => {
    p.dates.forEach(d => monthKeys.add(d.slice(0, 7)));
    p.adjustedWorkdays.forEach(d => monthKeys.add(d.slice(0, 7)));
  });

  let current = existingShifts;
  let changed = false;

  monthKeys.forEach(mk => {
    if (!current.some(s => s.date.startsWith(mk))) {
      const [yStr, mStr] = mk.split('-');
      const year = Number(yStr);
      const monthIndex0 = Number(mStr) - 1;
      if (!Number.isNaN(year) && !Number.isNaN(monthIndex0)) {
        current = generateBalancedMonthShifts(year, monthIndex0, engineers, pmRules, current);
        changed = true;
      }
    }
  });

  return { shifts: current, changed };
}

/**
 * 按法定节假日日期序列构建医院上报级《法定节假日 24H 应急值班汇总明细》
 */
export function buildHolidayDutySummaryRows(
  periods: StatutoryHolidayPeriod[],
  engineers: BiomedicalEngineerProfile[],
  shifts: DutyShiftEntry[],
  includeAdjustedWorkdays = false
): HolidayDutySummaryRow[] {
  const engMap = new Map<string, BiomedicalEngineerProfile>();
  engineers.forEach(e => engMap.set(e.id, e));

  const dateEntries: Array<{ dateISO: string; holidayName: string; dayTypeLabel: string }> = [];
  const seenDates = new Set<string>();

  periods.forEach(period => {
    const items = period.dates.map(d => ({
      dateISO: d,
      holidayName: period.holidayName,
      dayTypeLabel: '国家法定假日'
    }));
    if (includeAdjustedWorkdays) {
      period.adjustedWorkdays.forEach(d => {
        items.push({
          dateISO: d,
          holidayName: `${period.holidayName}(调休)`,
          dayTypeLabel: '法定调休补班'
        });
      });
    }
    items.sort((a, b) => a.dateISO.localeCompare(b.dateISO));
    items.forEach(item => {
      if (!seenDates.has(item.dateISO)) {
        seenDates.add(item.dateISO);
        dateEntries.push(item);
      }
    });
  });

  return dateEntries.map(item => {
    const dayShifts = shifts.filter(s => s.date === item.dateISO);
    const primaryShift =
      dayShifts.find(s => s.shiftType === 'weekend_duty') ||
      dayShifts.find(s => s.shiftType === 'night_oncall') ||
      dayShifts.find(s => s.shiftType === 'day_patrol');
    const backupShift = dayShifts.find(
      s => s.shiftType === 'specialist_backup' && s.engineerId !== primaryShift?.engineerId
    );
    const primaryEng = primaryShift ? engMap.get(primaryShift.engineerId) : undefined;
    const backupEng = backupShift ? engMap.get(backupShift.engineerId) : undefined;

    const onDutyCount = dayShifts.filter(s => SHIFT_TYPE_META[s.shiftType]?.isWorking).length;
    const restCount = Math.max(0, engineers.length - onDutyCount);
    const pmTasks = dayShifts
      .filter(s => s.shiftType === 'pm_maintenance')
      .map(s => `${s.engineerName}：${s.pmTaskTitle || '定期维保'}`);

    return {
      dateISO: item.dateISO,
      weekdayLabel: WEEKDAY_LABELS[getWeekdayOfISO(item.dateISO)],
      holidayName: item.holidayName,
      dayTypeLabel: item.dayTypeLabel,
      primaryName: primaryShift?.engineerName || '待指定',
      primaryGroup: primaryShift?.group || primaryEng?.group || '—',
      primaryPhone: primaryEng?.phone || '—',
      primaryShiftLabel: primaryShift ? SHIFT_TYPE_META[primaryShift.shiftType].label : '未排班',
      backupName: backupShift?.engineerName || '待指定',
      backupGroup: backupShift?.group || backupEng?.group || '—',
      backupPhone: backupEng?.phone || '—',
      onDutyCount,
      restCount,
      dutyAreaSummary:
        primaryShift?.dutyArea || `全院急诊/ICU/手术室 24H 应急保障（${item.holidayName}）`,
      pmTasks
    };
  });
}


