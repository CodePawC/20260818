import {
  ActiveTab,
  DutyShiftEntry,
  MedicalEquipment
} from '../types';
import {
  BiomedicalEngineerProfile,
  BiomedicalGroup,
  EngineeringWorkOrder
} from '../types/dispatchTypes';
import { ProcurementContractRecord } from '../types/contractInvoiceTypes';
import {
  getChinaCalendarDayInfo,
  ChinaCalendarDayInfo,
  getStatutoryHolidayPeriodsByYear
} from './chinaHolidayCalendar';
import {
  BIOMEDICAL_GROUPS,
  SHIFT_TYPE_META,
  WEEKDAY_LABELS,
  evaluateSingleDatePmConflict,
  formatDateISO,
  generateBalancedMonthShifts,
  getEngineerDutySnapshot,
  getTodayISO,
  getWeekdayOfISO,
  loadCyclicPmRules,
  parseISODate
} from './dutyRosterStore';
import { getEquipmentCalibrationInfo } from './calibrationUtils';
import {
  getOverallLaminarFilterSummary,
  isLaminarPurificationEquipment
} from './laminarFilterUtils';
import {
  loadLaminarAnnualInspections,
  loadRadiationDevices,
  loadRadiationLicenses,
  loadRadiationRooms,
  loadRadiationStaffDoses,
  loadSafetyAccessories,
  loadSpecialProfiles,
  mergeLinkedRadiationDevices,
  mergeLinkedSpecialEquipment
} from './specialRegulatoryStore';
import { INITIAL_PROCUREMENT_CONTRACTS } from './contractInvoiceEngine';

export const MANUAL_TIMELINE_TASKS_KEY = 'medtech_dept_timeline_manual_tasks_v1';
export const TIMELINE_TASK_OVERRIDES_KEY = 'medtech_dept_timeline_overrides_v1';
export const DEPARTMENT_TIMELINE_UPDATED_EVENT = 'medtech:department-timeline-updated';

export type TimelineRangePreset = 'today' | '7d' | '14d' | '30d';

export type TimelineSourceGroup =
  | 'all'
  | 'roster_dispatch'
  | 'metrology_laminar'
  | 'special_radiation'
  | 'contract_warranty'
  | 'manual';

export type TimelineTaskSource =
  | 'roster_pm'
  | 'dispatch_wo'
  | 'metrology'
  | 'laminar_filter'
  | 'laminar_annual'
  | 'special_equip'
  | 'safety_accessory'
  | 'radiation'
  | 'contract_warranty'
  | 'manual';

export type TimelineTaskPriority = 'critical' | 'high' | 'normal';

export interface ManualTimelineTask {
  id: string;
  title: string;
  date: string; // YYYY-MM-DD
  category: '晨会交办' | '迎检专项' | '新机装机验收' | '临床沟通协调' | '其他主线';
  department: string;
  biomedicalGroup: string;
  assigneeId?: string;
  assigneeName: string;
  priority: TimelineTaskPriority;
  notes?: string;
  createdBy: string;
  createdAt: string;
}

export interface TimelineTaskOverride {
  rescheduledDate?: string;
  completed?: boolean;
  completedAt?: string;
  reassignedEngineerId?: string;
  reassignedEngineerName?: string;
  updatedAt?: string;
}

export interface TimelineConflictAlert {
  hasConflict: boolean;
  isStatutoryHolidayConflict: boolean;
  isWeekendConflict: boolean;
  isEngineerShiftConflict: boolean;
  isWorkloadConflict: boolean;
  holidayName?: string;
  severity: 'high' | 'medium' | 'none';
  reasons: string[];
  suggestedPreDate?: string;
  suggestedPreDateLabel?: string;
  suggestedAlternativeEngineer?: {
    engineerId: string;
    engineerName: string;
    group: string;
    reason: string;
  };
}

export interface DepartmentTimelineTask {
  id: string;
  source: TimelineTaskSource;
  sourceGroup: Exclude<TimelineSourceGroup, 'all'>;
  sourceLabel: string;
  title: string;
  subtitle: string;
  department: string;
  biomedicalGroup: string;
  originalDate: string; // YYYY-MM-DD
  scheduledDate: string; // YYYY-MM-DD
  isRescheduled: boolean;
  daysFromToday: number;
  isOverdue: boolean;
  priority: TimelineTaskPriority;
  assigneeId?: string;
  assigneeName: string;
  isCompleted: boolean;
  completedAt?: string;
  targetTab: ActiveTab;
  targetOrderId?: string;
  conflict: TimelineConflictAlert;
  isManual: boolean;
  notes?: string;
}

export interface TimelineDayBucket {
  dateISO: string;
  weekdayLabel: string;
  daysFromToday: number;
  calendarInfo: ChinaCalendarDayInfo;
  primaryOncallName: string;
  primaryOncallShiftLabel: string;
  backupOncallName: string;
  onDutyCount: number;
  restCount: number;
  tasks: DepartmentTimelineTask[];
}

export const SOURCE_GROUP_META: Record<
  TimelineSourceGroup,
  { label: string; shortLabel: string }
> = {
  all: { label: '全部来源', shortLabel: '全部' },
  roster_dispatch: { label: '排班 PM 与在办派工', shortLabel: '排班与派工' },
  metrology_laminar: { label: '计量强检与层流换网', shortLabel: '计量与层流' },
  special_radiation: { label: '特种设备与射线监管', shortLabel: '特种与射线' },
  contract_warranty: { label: '维保合同与质保到期', shortLabel: '合同与质保' },
  manual: { label: '科室晨会与迎检交办', shortLabel: '临时交办' }
};

export const TASK_SOURCE_LABEL: Record<TimelineTaskSource, string> = {
  roster_pm: '排班 PM 专班',
  dispatch_wo: '在办派工单',
  metrology: '计量强检/校准',
  laminar_filter: '层流滤网更换',
  laminar_annual: '洁净室年检',
  special_equip: '特种设备定检',
  safety_accessory: '安全阀/压力表校验',
  radiation: '射线与放射监管',
  contract_warranty: '合同/质保到期',
  manual: '科室交办'
};

export function addDaysISO(baseISO: string, offsetDays: number): string {
  const d = parseISODate(baseISO);
  d.setDate(d.getDate() + offsetDays);
  return formatDateISO(d);
}

export function diffDaysISO(targetISO: string, baseISO: string): number {
  const t = parseISODate(targetISO).getTime();
  const b = parseISODate(baseISO).getTime();
  return Math.round((t - b) / 86400000);
}

export function normalizeDateISO(raw?: string): string | null {
  if (!raw) return null;
  const cleaned = String(raw).trim().replace(/\//g, '-').slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(cleaned)) return null;
  const [y, m, d] = cleaned.split('-').map(Number);
  if (y < 2000 || y > 2099 || m < 1 || m > 12 || d < 1 || d > 31) return null;
  return cleaned;
}

export function formatShortDateWithWeekday(dateISO: string): string {
  const wd = WEEKDAY_LABELS[getWeekdayOfISO(dateISO)];
  return `${dateISO.slice(5)} (${wd})`;
}

/**
 * 依据科室/设备关键词推导默认归口医工技术组与责任工程师
 */
export function inferGroupAndEngineer(
  department: string,
  text: string,
  engineers: BiomedicalEngineerProfile[],
  explicitName?: string
): { group: string; engineerId?: string; engineerName: string } {
  if (explicitName) {
    const matched = engineers.find(e => e.name === explicitName || e.id === explicitName);
    if (matched) {
      return { group: matched.group, engineerId: matched.id, engineerName: matched.name };
    }
  }

  const combined = `${department} ${text}`;
  let targetGroup: BiomedicalGroup = '急救生命支持技术组';
  if (/影像|放射|CT|MR|MRI|DR|DSA|射线|CBCT|牙片|介入|导管|核医学/.test(combined)) {
    targetGroup = '大型放射影像技术组';
  } else if (/检验|生化|血库|输血|病理|免疫|离心|冰箱|冷链/.test(combined)) {
    targetGroup = '临床检验与生化组';
  } else if (/手术|麻醉|层流|洁净|供应室|灭菌|腔镜|压力容器|安全阀|电梯|液氧/.test(combined)) {
    targetGroup = '腔镜微创手术组';
  } else if (/超声|B超|心电|内镜|胃镜|肠镜|口腔|眼科|功能/.test(combined)) {
    targetGroup = '超声与综合诊疗组';
  }

  const candidate = engineers.find(e => e.group === targetGroup) || engineers[0];
  return {
    group: targetGroup,
    engineerId: candidate?.id,
    engineerName: explicitName || candidate?.name || '待指派'
  };
}

/**
 * 寻找距离目标日期最近的“节前/冲突前工作日”：
 * - 严格跳过国家法定节假日与普通双休日
 * - 尊重国家法定调休补班日（isAdjustedWorkday = true 视为合法工作日）
 * - 若指定了工程师，优先挑选该工程师当日非轮休且非 24H 夜/假主值的工作日
 */
export function findNearestPreWorkingDate(
  targetDateISO: string,
  todayISO: string,
  assigneeId?: string,
  shifts?: DutyShiftEntry[]
): { dateISO: string; label: string } {
  const isEngineerFreeOnDate = (dateISO: string): boolean => {
    if (!assigneeId || !shifts || shifts.length === 0) return true;
    const snap = getEngineerDutySnapshot(assigneeId, dateISO, shifts);
    if (!snap) return true;
    return snap.shiftType !== 'rest' && snap.shiftType !== 'night_oncall' && snap.shiftType !== 'weekend_duty';
  };

  // 第一轮：寻找 targetDateISO 之前、且 >= todayISO、非休息日、且工程师无班次冲突的最近工作日
  for (let offset = 1; offset <= 21; offset++) {
    const candidate = addDaysISO(targetDateISO, -offset);
    if (candidate < todayISO) break;
    const cal = getChinaCalendarDayInfo(candidate);
    if (!cal.isOffDay && isEngineerFreeOnDate(candidate)) {
      const wd = WEEKDAY_LABELS[getWeekdayOfISO(candidate)];
      const tag = cal.isAdjustedWorkday ? '法定补班工作日' : '节前工作日';
      return { dateISO: candidate, label: `${candidate.slice(5)} (${wd} · ${tag})` };
    }
  }

  // 第二轮：放宽工程师班次，仅找 targetDateISO 之前 >= todayISO 的最近非休息日工作日
  for (let offset = 1; offset <= 21; offset++) {
    const candidate = addDaysISO(targetDateISO, -offset);
    if (candidate < todayISO) break;
    const cal = getChinaCalendarDayInfo(candidate);
    if (!cal.isOffDay) {
      const wd = WEEKDAY_LABELS[getWeekdayOfISO(candidate)];
      const tag = cal.isAdjustedWorkday ? '法定补班工作日' : '节前工作日';
      return { dateISO: candidate, label: `${candidate.slice(5)} (${wd} · ${tag})` };
    }
  }

  // 第三轮：若任务就在今天或已临近无可前置工作日，向后找最近的非休息日工作日
  for (let offset = 1; offset <= 14; offset++) {
    const candidate = addDaysISO(todayISO, offset);
    const cal = getChinaCalendarDayInfo(candidate);
    if (!cal.isOffDay && isEngineerFreeOnDate(candidate)) {
      const wd = WEEKDAY_LABELS[getWeekdayOfISO(candidate)];
      const tag = cal.isAdjustedWorkday ? '法定补班工作日' : '最近可用工作日';
      return { dateISO: candidate, label: `${candidate.slice(5)} (${wd} · ${tag})` };
    }
  }

  const fallback = addDaysISO(targetDateISO, -1);
  return {
    dateISO: fallback,
    label: `${fallback.slice(5)} (${WEEKDAY_LABELS[getWeekdayOfISO(fallback)]} · 建议前置日)`
  };
}

/**
 * 综合评估单条主线任务在 scheduledDate 上的：
 * 1) 国家法定节假日冲突（高危红警 + 建议前置至节前工作日）
 * 2) 普通双休日到期/排程提醒
 * 3) 责任工程师排班冲突（当日轮休/24H夜班主值/节假主值）
 * 4) 工程师近期高负荷在办工单冲突 + 同组无冲突替补工程师推荐
 */
export function evaluateTimelineTaskConflict(
  scheduledDate: string,
  todayISO: string,
  assigneeId: string | undefined,
  shifts: DutyShiftEntry[],
  workOrders: EngineeringWorkOrder[],
  engineers: BiomedicalEngineerProfile[],
  options?: { source?: TimelineTaskSource; isCompleted?: boolean }
): TimelineConflictAlert {
  if (options?.isCompleted) {
    return {
      hasConflict: false,
      isStatutoryHolidayConflict: false,
      isWeekendConflict: false,
      isEngineerShiftConflict: false,
      isWorkloadConflict: false,
      severity: 'none',
      reasons: []
    };
  }

  const cal = getChinaCalendarDayInfo(scheduledDate);
  const reasons: string[] = [];
  let isStatutoryHolidayConflict = false;
  let isWeekendConflict = false;
  let isEngineerShiftConflict = false;
  let isWorkloadConflict = false;
  let severity: 'high' | 'medium' | 'none' = 'none';

  // 1. 国家法定节假日识别
  if (cal.isStatutoryHoliday) {
    isStatutoryHolidayConflict = true;
    severity = 'high';
    reasons.push(
      `计划/到期日恰逢国家法定节假日「${cal.holidayName || '法定假日'}」，外检机构与原厂休假且科室仅留守24H应急值班，建议前置至节前工作日完成`
    );
  } else if (
    cal.dayKind === 'weekend' &&
    options?.source !== 'dispatch_wo' &&
    options?.source !== 'roster_pm'
  ) {
    isWeekendConflict = true;
    severity = 'medium';
    reasons.push('计划/到期日为周末非工作日，建议提前至节前工作日统筹处理');
  }

  // 2. 工程师排班与在办工单负荷冲突
  let suggestedAlternativeEngineer: TimelineConflictAlert['suggestedAlternativeEngineer'];
  if (assigneeId) {
    const eng = engineers.find(e => e.id === assigneeId);
    const engName = eng?.name || assigneeId;
    const snap = getEngineerDutySnapshot(assigneeId, scheduledDate, shifts);

    if (snap) {
      if (snap.shiftType === 'rest') {
        isEngineerShiftConflict = true;
        severity = 'high';
        reasons.push(`责任人「${engName}」当日排班为「轮休/补休」(非在岗)，存在无人执行风险`);
      } else if (
        (snap.shiftType === 'night_oncall' || snap.shiftType === 'weekend_duty') &&
        options?.source !== 'dispatch_wo'
      ) {
        isEngineerShiftConflict = true;
        severity = 'high';
        reasons.push(
          `责任人「${engName}」当日承担「${snap.label}」24H 应急值守，叠加计划任务易挤占抢修窗口`
        );
      }
    }

    const daysDiff = diffDaysISO(scheduledDate, todayISO);
    const pmReport = evaluateSingleDatePmConflict(
      assigneeId,
      scheduledDate,
      shifts,
      workOrders,
      engineers
    );

    if (
      options?.source !== 'dispatch_wo' &&
      daysDiff >= -2 &&
      daysDiff <= 3 &&
      (pmReport.urgentWorkOrderCount > 0 || pmReport.activeWorkOrderCount >= 2)
    ) {
      isWorkloadConflict = true;
      severity = 'high';
      if (pmReport.urgentWorkOrderCount > 0) {
        reasons.push(
          `责任人「${engName}」当前在办 ${pmReport.urgentWorkOrderCount} 张 P1/P2 紧急工单（共 ${pmReport.activeWorkOrderCount} 单未结），工作负荷过载`
        );
      } else {
        reasons.push(
          `责任人「${engName}」当前在办 ${pmReport.activeWorkOrderCount} 张未结工单，近期工作负荷偏高`
        );
      }
    }

    if (
      (isEngineerShiftConflict || isWorkloadConflict) &&
      pmReport.recommendedAlternatives.length > 0
    ) {
      const best = pmReport.recommendedAlternatives[0];
      suggestedAlternativeEngineer = {
        engineerId: best.engineer.id,
        engineerName: best.engineer.name,
        group: best.engineer.group,
        reason: best.reason
      };
    }
  }

  const hasConflict = reasons.length > 0;
  let suggestedPreDate: string | undefined;
  let suggestedPreDateLabel: string | undefined;

  if (hasConflict) {
    const pre = findNearestPreWorkingDate(scheduledDate, todayISO, assigneeId, shifts);
    if (pre.dateISO !== scheduledDate) {
      suggestedPreDate = pre.dateISO;
      suggestedPreDateLabel = pre.label;
    }
  }

  return {
    hasConflict,
    isStatutoryHolidayConflict,
    isWeekendConflict,
    isEngineerShiftConflict,
    isWorkloadConflict,
    holidayName: cal.holidayName,
    severity,
    reasons,
    suggestedPreDate,
    suggestedPreDateLabel,
    suggestedAlternativeEngineer
  };
}

/**
 * 确保给定窗口内跨越的所有月份都已生成排班记录（不污染 localStorage，纯计算兜底）
 */
export function ensureTimelineWindowShifts(
  baseShifts: DutyShiftEntry[],
  engineers: BiomedicalEngineerProfile[],
  todayISO: string,
  maxForwardDays: number,
  windowStartISO?: string,
  windowEndISO?: string
): DutyShiftEntry[] {
  const pmRules = loadCyclicPmRules();
  const neededMonths = new Set<string>();
  const defaultStart = addDaysISO(todayISO, -7);
  const defaultEnd = addDaysISO(todayISO, maxForwardDays + 7);
  const effStart = windowStartISO && windowStartISO < defaultStart ? windowStartISO : defaultStart;
  const effEnd = windowEndISO && windowEndISO > defaultEnd ? windowEndISO : defaultEnd;

  let cursor = parseISODate(effStart);
  const endDate = parseISODate(effEnd);
  let guard = 0;
  while (cursor <= endDate && guard < 400) {
    neededMonths.add(formatDateISO(cursor).slice(0, 7));
    cursor.setDate(cursor.getDate() + 10);
    guard++;
  }
  neededMonths.add(effStart.slice(0, 7));
  neededMonths.add(effEnd.slice(0, 7));

  let result = baseShifts;
  neededMonths.forEach(mk => {
    if (!result.some(s => s.date.startsWith(mk))) {
      const [yStr, mStr] = mk.split('-');
      const y = Number(yStr);
      const m0 = Number(mStr) - 1;
      if (!Number.isNaN(y) && !Number.isNaN(m0)) {
        result = generateBalancedMonthShifts(y, m0, engineers, pmRules, result);
      }
    }
  });
  return result;
}

/**
 * 构造贴合三甲/县级医院医工科日常业务的首屏手工主线任务种子数据
 */
function buildSeedManualTimelineTasks(
  todayISO: string,
  engineers: BiomedicalEngineerProfile[]
): ManualTimelineTask[] {
  const engLife = engineers.find(e => e.group === '急救生命支持技术组') || engineers[0];
  const engImaging = engineers.find(e => e.group === '大型放射影像技术组') || engineers[1] || engineers[0];
  const engSurg = engineers.find(e => e.group === '腔镜微创手术组') || engineers[2] || engineers[0];

  // 寻找未来 30 天内最近的国家法定节假日（若30天内无，则取未来12天内最近的周六，确保演示节假/周末前置预警能力）
  const year = Number(todayISO.slice(0, 4));
  const upcomingHolidays = [
    ...getStatutoryHolidayPeriodsByYear(year),
    ...getStatutoryHolidayPeriodsByYear(year + 1)
  ];
  let holidayDemoDate: string | null = null;
  for (const period of upcomingHolidays) {
    for (const d of period.dates) {
      const diff = diffDaysISO(d, todayISO);
      if (diff >= 1 && diff <= 28) {
        holidayDemoDate = d;
        break;
      }
    }
    if (holidayDemoDate) break;
  }

  if (!holidayDemoDate) {
    // 找未来 2~9 天内的周六
    for (let i = 2; i <= 9; i++) {
      const cand = addDaysISO(todayISO, i);
      if (getWeekdayOfISO(cand) === 6) {
        holidayDemoDate = cand;
        break;
      }
    }
  }

  const nowStr = new Date().toISOString().slice(0, 16).replace('T', ' ');
  return [
    {
      id: 'MAN-TL-SEED-01',
      title: '急诊科新购 2 台转运呼吸机到货开箱验收与操作培训',
      date: todayISO,
      category: '新机装机验收',
      department: '急诊医学科',
      biomedicalGroup: engLife?.group || '急救生命支持技术组',
      assigneeId: engLife?.id,
      assigneeName: engLife?.name || '张建军',
      priority: 'high',
      notes: '需核验注册证、出厂检验报告、开机自检及配件清单，同步通知厂家应用工程师到场培训',
      createdBy: '医工科晨会',
      createdAt: nowStr
    },
    {
      id: 'MAN-TL-SEED-02',
      title: '迎接卫健局医疗质量安全专项督查（急救类设备完好率与强检台账核查）',
      date: addDaysISO(todayISO, 2),
      category: '迎检专项',
      department: 'ICU / 麻醉手术科 / 急诊科',
      biomedicalGroup: engSurg?.group || '腔镜微创手术组',
      assigneeId: engSurg?.id,
      assigneeName: engSurg?.name || '赵敏',
      priority: 'critical',
      notes: '提前复核除颤仪、呼吸机、监护仪检定合格绿标及近三个月 PM 巡检签字闭环记录',
      createdBy: '科主任交办',
      createdAt: nowStr
    },
    {
      id: 'MAN-TL-SEED-03',
      title: '影像中心 64 排 CT 球管散热与液冷回路预防性联合点检',
      date: holidayDemoDate || addDaysISO(todayISO, 5),
      category: '晨会交办',
      department: '医学影像科',
      biomedicalGroup: engImaging?.group || '大型放射影像技术组',
      assigneeId: engImaging?.id,
      assigneeName: engImaging?.name || '李明华',
      priority: 'high',
      notes: '需联合原厂维保工程师停机 1 小时校准，注意避开法定节假日与排班休班冲突',
      createdBy: '医工科晨会',
      createdAt: nowStr
    }
  ];
}

export function loadManualTimelineTasks(
  engineers: BiomedicalEngineerProfile[]
): ManualTimelineTask[] {
  try {
    const raw = localStorage.getItem(MANUAL_TIMELINE_TASKS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) return parsed;
    }
  } catch {
    // ignore storage read error
  }
  const seeded = buildSeedManualTimelineTasks(getTodayISO(), engineers);
  saveManualTimelineTasks(seeded);
  return seeded;
}

export function saveManualTimelineTasks(tasks: ManualTimelineTask[]): void {
  try {
    localStorage.setItem(MANUAL_TIMELINE_TASKS_KEY, JSON.stringify(tasks));
    window.dispatchEvent(new CustomEvent(DEPARTMENT_TIMELINE_UPDATED_EVENT));
  } catch {
    // ignore storage write error
  }
}

export function loadTimelineOverrides(): Record<string, TimelineTaskOverride> {
  try {
    const raw = localStorage.getItem(TIMELINE_TASK_OVERRIDES_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object') return parsed;
    }
  } catch {
    // ignore
  }
  return {};
}

export function saveTimelineOverrides(
  overrides: Record<string, TimelineTaskOverride>
): void {
  try {
    localStorage.setItem(TIMELINE_TASK_OVERRIDES_KEY, JSON.stringify(overrides));
    window.dispatchEvent(new CustomEvent(DEPARTMENT_TIMELINE_UPDATED_EVENT));
  } catch {
    // ignore
  }
}

function loadAllContracts(): ProcurementContractRecord[] {
  const candidates = [
    'medtech_procurement_contracts_v1',
    'medtech_contract_invoice_contracts_v1',
    'med_procurement_contracts_v1'
  ];
  for (const key of candidates) {
    try {
      const raw = localStorage.getItem(key);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed) && parsed.length > 0) return parsed;
      }
    } catch {
      // continue
    }
  }
  return INITIAL_PROCUREMENT_CONTRACTS;
}

export interface BuildTimelineParams {
  equipmentList: MedicalEquipment[];
  engineers: BiomedicalEngineerProfile[];
  shifts: DutyShiftEntry[];
  workOrders: EngineeringWorkOrder[];
  manualTasks: ManualTimelineTask[];
  overrides: Record<string, TimelineTaskOverride>;
  todayISO?: string;
  maxForwardDays?: number;
  windowStartISO?: string;
  windowEndISO?: string;
}

/**
 * 汇聚医学工程科 5 大核心业务来源至统一日期主线，并自动执行法定节假日与排班冲突诊断
 */
export function buildDepartmentTimelineTasks(
  params: BuildTimelineParams
): { tasks: DepartmentTimelineTask[]; windowShifts: DutyShiftEntry[] } {
  const {
    equipmentList,
    engineers,
    shifts,
    workOrders,
    manualTasks,
    overrides,
    todayISO = getTodayISO(),
    maxForwardDays = 30,
    windowStartISO,
    windowEndISO
  } = params;

  const effectiveForwardDays = windowEndISO
    ? Math.max(maxForwardDays, diffDaysISO(windowEndISO, todayISO))
    : maxForwardDays;

  const windowShifts = ensureTimelineWindowShifts(
    shifts,
    engineers,
    todayISO,
    effectiveForwardDays,
    windowStartISO,
    windowEndISO
  );
  const rawTasks: DepartmentTimelineTask[] = [];
  const seenIds = new Set<string>();

  const pushTask = (input: {
    id: string;
    source: TimelineTaskSource;
    sourceGroup: Exclude<TimelineSourceGroup, 'all'>;
    title: string;
    subtitle: string;
    department: string;
    biomedicalGroup: string;
    originalDate: string;
    priority: TimelineTaskPriority;
    assigneeId?: string;
    assigneeName: string;
    targetTab: ActiveTab;
    targetOrderId?: string;
    isManual?: boolean;
    notes?: string;
  }) => {
    if (seenIds.has(input.id)) return;
    seenIds.add(input.id);

    const ov = overrides[input.id];
    const scheduledDate = ov?.rescheduledDate || input.originalDate;
    const daysFromToday = diffDaysISO(scheduledDate, todayISO);
    const isCompleted = Boolean(ov?.completed);
    const effectiveAssigneeId = ov?.reassignedEngineerId ?? input.assigneeId;
    const effectiveAssigneeName = ov?.reassignedEngineerName ?? input.assigneeName;
    const reassignedEng = effectiveAssigneeId
      ? engineers.find(e => e.id === effectiveAssigneeId)
      : undefined;

    const conflict = evaluateTimelineTaskConflict(
      scheduledDate,
      todayISO,
      effectiveAssigneeId,
      windowShifts,
      workOrders,
      engineers,
      { source: input.source, isCompleted }
    );

    rawTasks.push({
      id: input.id,
      source: input.source,
      sourceGroup: input.sourceGroup,
      sourceLabel: TASK_SOURCE_LABEL[input.source],
      title: input.title,
      subtitle: input.subtitle,
      department: input.department || '全院医学工程科',
      biomedicalGroup: reassignedEng?.group || input.biomedicalGroup || BIOMEDICAL_GROUPS[0],
      originalDate: input.originalDate,
      scheduledDate,
      isRescheduled: Boolean(ov?.rescheduledDate && ov.rescheduledDate !== input.originalDate),
      daysFromToday,
      isOverdue: daysFromToday < 0 && !isCompleted,
      priority: input.priority,
      assigneeId: effectiveAssigneeId,
      assigneeName: effectiveAssigneeName,
      isCompleted,
      completedAt: ov?.completedAt,
      targetTab: input.targetTab,
      targetOrderId: input.targetOrderId,
      conflict,
      isManual: Boolean(input.isManual),
      notes: input.notes
    });
  };

  // ==================== 1. 排班 PM 专班 + 在办派工单 ====================
  const defaultPmStart = addDaysISO(todayISO, -7);
  const pmStartISO = windowStartISO && windowStartISO < defaultPmStart ? windowStartISO : defaultPmStart;
  const pmEndISO = addDaysISO(todayISO, effectiveForwardDays);
  windowShifts.forEach(sh => {
    if (sh.shiftType !== 'pm_maintenance') return;
    if (sh.date < pmStartISO || sh.date > pmEndISO) return;
    pushTask({
      id: `TL-PM-${sh.id}`,
      source: 'roster_pm',
      sourceGroup: 'roster_dispatch',
      title: sh.pmTaskTitle || `${sh.group} 定期预防性维护专班`,
      subtitle: `保障片区：${sh.dutyArea}${sh.linkedWorkOrderIds?.length ? ` · 已联动工单 ${sh.linkedWorkOrderIds[0]}` : ''}`,
      department: sh.dutyArea,
      biomedicalGroup: sh.group,
      originalDate: sh.date,
      priority: sh.date <= todayISO ? 'high' : 'normal',
      assigneeId: sh.engineerId,
      assigneeName: sh.engineerName,
      targetTab: 'duty_roster',
      notes: sh.notes
    });
  });

  workOrders.forEach(wo => {
    if (wo.status === 'closed' || wo.status === 'cancelled') return;
    const rawDate = normalizeDateISO(wo.reportTime) || todayISO;
    const diff = diffDaysISO(rawDate, todayISO);
    if (diff > effectiveForwardDays) return;
    const prio: TimelineTaskPriority =
      wo.priority === 'P1_CRITICAL' || wo.priority === 'P2_URGENT'
        ? 'critical'
        : wo.priority === 'P3_STANDARD'
        ? 'high'
        : 'normal';
    const assigned = wo.assignedEngineerId
      ? engineers.find(e => e.id === wo.assignedEngineerId)
      : undefined;
    const inferred = !assigned
      ? inferGroupAndEngineer(wo.department, wo.equipmentName, engineers, wo.assignedEngineerName)
      : { group: assigned.group, engineerId: assigned.id, engineerName: assigned.name };

    pushTask({
      id: `TL-WO-${wo.id}`,
      source: 'dispatch_wo',
      sourceGroup: 'roster_dispatch',
      title: `[${wo.id}] ${wo.equipmentName} 维修处置`,
      subtitle: `${wo.department} · ${wo.faultDescription.slice(0, 42)}${wo.faultDescription.length > 42 ? '…' : ''}`,
      department: wo.department,
      biomedicalGroup: wo.biomedicalGroup || inferred.group,
      originalDate: rawDate,
      priority: prio,
      assigneeId: assigned?.id || inferred.engineerId,
      assigneeName: wo.assignedEngineerName || inferred.engineerName || '待派工',
      targetTab: 'dispatch',
      targetOrderId: wo.id
    });
  });

  // ==================== 2. 计量强检/定期校准 + 层流滤网更换/洁净室年检 ====================
  const metrologyCandidates: Array<{
    eq: MedicalEquipment;
    nextDate: string;
    days: number;
    isMandatory: boolean;
    agency: string;
    calType: string;
  }> = [];

  equipmentList.forEach(eq => {
    if (eq.status === '停用/报废') return;
    const cal = getEquipmentCalibrationInfo(eq);
    if (!cal.isExempt) {
      const nextISO = normalizeDateISO(cal.nextDate);
      if (nextISO) {
        const diff = diffDaysISO(nextISO, todayISO);
        if (diff >= -120 && diff <= effectiveForwardDays) {
          metrologyCandidates.push({
            eq,
            nextDate: nextISO,
            days: diff,
            isMandatory: cal.isMandatory,
            agency: cal.agency,
            calType: cal.calibrationType
          });
        }
      }
    }

    // 层流三级滤网更换到期
    if (isLaminarPurificationEquipment(eq)) {
      const summary = getOverallLaminarFilterSummary(eq);
      if (summary) {
        summary.stages.forEach(st => {
          const dueISO = normalizeDateISO(st.nextDueDate);
          if (!dueISO) return;
          const diff = diffDaysISO(dueISO, todayISO);
          if (diff >= -90 && diff <= effectiveForwardDays) {
            const owner = inferGroupAndEngineer(
              eq.department || '麻醉手术科',
              `${eq.name} 层流净化`,
              engineers,
              eq.manager
            );
            pushTask({
              id: `TL-LAM-FLT-${eq.id}-${st.stage}`,
              source: 'laminar_filter',
              sourceGroup: 'metrology_laminar',
              title: `${summary.roomName || eq.name} · ${st.stageLabel} (${st.gradeCode}) 滤网更换到期`,
              subtitle: `${eq.department} · ${summary.cleanlinessGrade} · 周期 ${st.cycleMonths} 个月`,
              department: eq.department || '麻醉手术科',
              biomedicalGroup: owner.group,
              originalDate: dueISO,
              priority: diff < 0 || st.stage === 'hepa' ? 'critical' : 'high',
              assigneeId: owner.engineerId,
              assigneeName: owner.engineerName,
              targetTab: 'laminar_health'
            });
          }
        });
      }
    }
  });

  // 计量设备按最紧迫优先，避免超大台账刷屏（最多保留最紧急的 36 条）
  metrologyCandidates
    .sort((a, b) => a.days - b.days)
    .slice(0, 36)
    .forEach(item => {
      const owner = inferGroupAndEngineer(
        item.eq.department,
        `${item.eq.name} ${item.eq.category || ''}`,
        engineers,
        item.eq.manager
      );
      pushTask({
        id: `TL-MET-${item.eq.id}`,
        source: 'metrology',
        sourceGroup: 'metrology_laminar',
        title: `${item.eq.name}（${item.calType}到期）`,
        subtitle: `${item.eq.department} · 编号 ${item.eq.id} · 机构：${item.agency}`,
        department: item.eq.department,
        biomedicalGroup: owner.group,
        originalDate: item.nextDate,
        priority: item.days < 0 || item.isMandatory ? 'critical' : 'high',
        assigneeId: owner.engineerId,
        assigneeName: owner.engineerName,
        targetTab: 'maintenance'
      });
    });

  // 层流年度第三方洁净度检测
  loadLaminarAnnualInspections().forEach(rec => {
    const dueISO = normalizeDateISO(rec.nextDueDate);
    if (!dueISO) return;
    const diff = diffDaysISO(dueISO, todayISO);
    if (diff < -180 || diff > effectiveForwardDays) return;
    const owner = inferGroupAndEngineer(rec.department, `${rec.roomName} 层流`, engineers);
    pushTask({
      id: `TL-LAM-ANN-${rec.id}`,
      source: 'laminar_annual',
      sourceGroup: 'metrology_laminar',
      title: `${rec.roomName} 第三方年度洁净度与压差检测到期`,
      subtitle: `${rec.department} · ${rec.cleanlinessGrade} · 上次结论：${rec.conclusion}`,
      department: rec.department,
      biomedicalGroup: owner.group,
      originalDate: dueISO,
      priority: diff <= 7 ? 'critical' : 'high',
      assigneeId: owner.engineerId,
      assigneeName: owner.engineerName,
      targetTab: 'laminar_health'
    });
  });

  // ==================== 3. 特种设备与射线场所年检/安全附件/双证 ====================
  const specialProfiles = mergeLinkedSpecialEquipment(equipmentList, loadSpecialProfiles());
  specialProfiles.forEach(sp => {
    const dueISO = normalizeDateISO(sp.nextInspectDate);
    if (!dueISO) return;
    const diff = diffDaysISO(dueISO, todayISO);
    if (diff < -180 || diff > effectiveForwardDays) return;
    const owner = inferGroupAndEngineer(sp.department, `${sp.assetName} ${sp.category}`, engineers, sp.safetyManager);
    pushTask({
      id: `TL-SP-${sp.id}`,
      source: 'special_equip',
      sourceGroup: 'special_radiation',
      title: `${sp.assetName}（特种设备法定定检到期）`,
      subtitle: `${sp.department} · ${sp.category} · 登记码 ${sp.registrationCode.slice(-8)} · ${sp.inspectionAgency}`,
      department: sp.department,
      biomedicalGroup: owner.group,
      originalDate: dueISO,
      priority: 'critical',
      assigneeId: owner.engineerId,
      assigneeName: owner.engineerName,
      targetTab: 'special_equipment'
    });
  });

  loadSafetyAccessories().forEach(acc => {
    const dueISO = normalizeDateISO(acc.nextCalDate);
    if (!dueISO) return;
    const diff = diffDaysISO(dueISO, todayISO);
    if (diff < -180 || diff > effectiveForwardDays) return;
    const typeLabel = acc.accessoryType === 'safety_valve' ? '安全阀校验' : '压力表强检';
    const owner = inferGroupAndEngineer(acc.department, `${acc.parentDeviceName} 安全阀`, engineers);
    pushTask({
      id: `TL-ACC-${acc.id}`,
      source: 'safety_accessory',
      sourceGroup: 'special_radiation',
      title: `${acc.parentDeviceName} · ${typeLabel}（${acc.codeNo}）`,
      subtitle: `${acc.department} · ${acc.specModel} (${acc.setPressureOrRange}) · ${acc.calibrationAgency}`,
      department: acc.department,
      biomedicalGroup: owner.group,
      originalDate: dueISO,
      priority: diff <= 7 ? 'critical' : 'high',
      assigneeId: owner.engineerId,
      assigneeName: owner.engineerName,
      targetTab: 'special_equipment'
    });
  });

  const radRooms = loadRadiationRooms();
  const radDevices = mergeLinkedRadiationDevices(equipmentList, loadRadiationDevices(), radRooms);
  radDevices.forEach(dev => {
    const dueISO = normalizeDateISO(dev.nextStabilityTestDate);
    if (!dueISO) return;
    const diff = diffDaysISO(dueISO, todayISO);
    if (diff < -180 || diff > effectiveForwardDays) return;
    const owner = inferGroupAndEngineer(dev.department, `${dev.deviceName} 射线`, engineers);
    pushTask({
      id: `TL-RDEV-${dev.id}`,
      source: 'radiation',
      sourceGroup: 'special_radiation',
      title: `${dev.deviceName}（${dev.deviceClass}年度稳定性检测）`,
      subtitle: `${dev.department} · ${dev.roomName} · 标准 ${dev.stabilityTestStandard}`,
      department: dev.department,
      biomedicalGroup: owner.group,
      originalDate: dueISO,
      priority: 'critical',
      assigneeId: owner.engineerId,
      assigneeName: owner.engineerName,
      targetTab: 'radiation_safety'
    });
  });

  radRooms.forEach(rm => {
    const dueISO = normalizeDateISO(rm.nextShieldingTestDate);
    if (!dueISO) return;
    const diff = diffDaysISO(dueISO, todayISO);
    if (diff < -180 || diff > effectiveForwardDays) return;
    const owner = inferGroupAndEngineer(rm.department, `${rm.roomName} 射线机房`, engineers);
    pushTask({
      id: `TL-RRM-${rm.id}`,
      source: 'radiation',
      sourceGroup: 'special_radiation',
      title: `${rm.roomName} 机房屏蔽防护年度监测到期`,
      subtitle: `${rm.department} · ${rm.roomType} · 门机联锁：${rm.interlockStatus}`,
      department: rm.department,
      biomedicalGroup: owner.group,
      originalDate: dueISO,
      priority: diff <= 7 ? 'critical' : 'high',
      assigneeId: owner.engineerId,
      assigneeName: owner.engineerName,
      targetTab: 'radiation_safety'
    });
  });

  loadRadiationLicenses().forEach(lic => {
    const checkISO = normalizeDateISO(lic.nextAnnualCheckDate) || normalizeDateISO(lic.expiryDate);
    if (!checkISO) return;
    const diff = diffDaysISO(checkISO, todayISO);
    if (diff < -180 || diff > effectiveForwardDays) return;
    const owner = inferGroupAndEngineer('医学影像科', `${lic.licenseName} 放射`, engineers);
    pushTask({
      id: `TL-RLIC-${lic.id}`,
      source: 'radiation',
      sourceGroup: 'special_radiation',
      title: `${lic.licenseName} 年度校验 / 延续办理`,
      subtitle: `证号 ${lic.licenseNo} · 发证机关：${lic.issuingAuthority}`,
      department: '医学影像科 / 辐射防护办',
      biomedicalGroup: owner.group,
      originalDate: checkISO,
      priority: 'critical',
      assigneeId: owner.engineerId,
      assigneeName: owner.engineerName,
      targetTab: 'radiation_safety'
    });
  });

  loadRadiationStaffDoses().forEach(dose => {
    const examISO = normalizeDateISO(dose.nextHealthExamDate);
    if (!examISO) return;
    const diff = diffDaysISO(examISO, todayISO);
    if (diff < -180 || diff > effectiveForwardDays) return;
    const owner = inferGroupAndEngineer(dose.department, '放射工作人员体检', engineers);
    pushTask({
      id: `TL-RDOSE-${dose.id}`,
      source: 'radiation',
      sourceGroup: 'special_radiation',
      title: `放射工作人员「${dose.staffName}」职业健康体检到期`,
      subtitle: `${dose.department} · ${dose.roleTitle} · 年度累计剂量 ${dose.annualCumulativeDoseMsV} mSv`,
      department: dose.department,
      biomedicalGroup: owner.group,
      originalDate: examISO,
      priority: diff <= 7 ? 'high' : 'normal',
      assigneeId: owner.engineerId,
      assigneeName: owner.engineerName,
      targetTab: 'radiation_safety'
    });
  });

  // ==================== 4. 维保合同与设备质保到期提醒 ====================
  loadAllContracts().forEach(ct => {
    if (ct.status === 'archived') return;
    const endISO = normalizeDateISO(ct.endDate);
    if (!endISO) return;
    const diff = diffDaysISO(endISO, todayISO);
    if (diff < -90 || diff > effectiveForwardDays) return;
    const owner = inferGroupAndEngineer(ct.department, ct.contractName, engineers);
    pushTask({
      id: `TL-CT-${ct.id}`,
      source: 'contract_warranty',
      sourceGroup: 'contract_warranty',
      title: `合同到期提醒：${ct.contractName}`,
      subtitle: `合同号 ${ct.contractNo} · 供应商：${ct.vendorName} · 金额 ¥${(ct.totalAmount || 0).toLocaleString()}`,
      department: ct.department || '医学工程科',
      biomedicalGroup: owner.group,
      originalDate: endISO,
      priority: diff <= 7 ? 'high' : 'normal',
      assigneeId: owner.engineerId,
      assigneeName: owner.engineerName,
      targetTab: 'contract_invoice'
    });
  });

  const warrantyCandidates: Array<{ eq: MedicalEquipment; dueISO: string; days: number }> = [];
  equipmentList.forEach(eq => {
    if (eq.status === '停用/报废') return;
    const wISO = normalizeDateISO(eq.warrantyUntil);
    if (!wISO) return;
    const diff = diffDaysISO(wISO, todayISO);
    if (diff >= -30 && diff <= effectiveForwardDays) {
      warrantyCandidates.push({ eq, dueISO: wISO, days: diff });
    }
  });

  warrantyCandidates
    .sort((a, b) => a.days - b.days)
    .slice(0, 15)
    .forEach(({ eq, dueISO, days }) => {
      const owner = inferGroupAndEngineer(eq.department, eq.name, engineers, eq.manager);
      pushTask({
        id: `TL-WAR-${eq.id}`,
        source: 'contract_warranty',
        sourceGroup: 'contract_warranty',
        title: `${eq.name} 原厂质保期届满（出保前全检评估）`,
        subtitle: `${eq.department} · ${eq.manufacturer} ${eq.model} · 建议出保前发起全面检测或续保论证`,
        department: eq.department,
        biomedicalGroup: owner.group,
        originalDate: dueISO,
        priority: days <= 7 ? 'high' : 'normal',
        assigneeId: owner.engineerId,
        assigneeName: owner.engineerName,
        targetTab: 'ledger'
      });
    });

  // ==================== 5. 科室晨会/迎检/装机手工主线任务 ====================
  manualTasks.forEach(mt => {
    const dateISO = normalizeDateISO(mt.date) || todayISO;
    const diff = diffDaysISO(dateISO, todayISO);
    if (diff > effectiveForwardDays) return;
    pushTask({
      id: mt.id,
      source: 'manual',
      sourceGroup: 'manual',
      title: mt.title,
      subtitle: `${mt.category} · ${mt.department}${mt.notes ? ` · ${mt.notes}` : ''}`,
      department: mt.department,
      biomedicalGroup: mt.biomedicalGroup,
      originalDate: dateISO,
      priority: mt.priority,
      assigneeId: mt.assigneeId,
      assigneeName: mt.assigneeName,
      targetTab: 'department_timeline',
      isManual: true,
      notes: mt.notes
    });
  });

  const priorityWeight: Record<TimelineTaskPriority, number> = {
    critical: 0,
    high: 1,
    normal: 2
  };

  rawTasks.sort((a, b) => {
    if (a.scheduledDate !== b.scheduledDate) {
      return a.scheduledDate.localeCompare(b.scheduledDate);
    }
    if (a.isCompleted !== b.isCompleted) {
      return a.isCompleted ? 1 : -1;
    }
    if (a.conflict.hasConflict !== b.conflict.hasConflict) {
      return a.conflict.hasConflict ? -1 : 1;
    }
    if (priorityWeight[a.priority] !== priorityWeight[b.priority]) {
      return priorityWeight[a.priority] - priorityWeight[b.priority];
    }
    return a.title.localeCompare(b.title);
  });

  return { tasks: rawTasks, windowShifts };
}

/**
 * 将时间范围预设转换为天数上限（0=今日，6=未来7天含今日，13=未来14天含今日，29=未来30天含今日）
 */
export function getRangeEndOffset(preset: TimelineRangePreset): number {
  switch (preset) {
    case 'today':
      return 0;
    case '7d':
      return 6;
    case '14d':
      return 13;
    case '30d':
      return 29;
  }
}

/**
 * 构建按日期分组的日程时间轴桶（携带每日法定节假日属性与 24H 值班主/备班摘要）
 */
export function buildTimelineDayBuckets(
  tasks: DepartmentTimelineTask[],
  windowShifts: DutyShiftEntry[],
  engineers: BiomedicalEngineerProfile[],
  todayISO: string,
  preset: TimelineRangePreset
): { overdueTasks: DepartmentTimelineTask[]; dayBuckets: TimelineDayBucket[] } {
  const endOffset = getRangeEndOffset(preset);
  const overdueTasks: DepartmentTimelineTask[] = [];
  const tasksByDate = new Map<string, DepartmentTimelineTask[]>();

  tasks.forEach(t => {
    if (t.daysFromToday < 0) {
      if (!t.isCompleted) {
        overdueTasks.push(t);
      }
      return;
    }
    if (t.daysFromToday <= endOffset) {
      const list = tasksByDate.get(t.scheduledDate) || [];
      list.push(t);
      tasksByDate.set(t.scheduledDate, list);
    }
  });

  const dayBuckets: TimelineDayBucket[] = [];
  for (let offset = 0; offset <= endOffset; offset++) {
    const dateISO = addDaysISO(todayISO, offset);
    const dayTasks = tasksByDate.get(dateISO) || [];
    const cal = getChinaCalendarDayInfo(dateISO);

    // 默认展示：今日必显、所有有任务的日期必显、法定节假日/调休补班日必显（便于早交班提前排布）
    const shouldIncludeDay =
      offset === 0 ||
      dayTasks.length > 0 ||
      cal.isStatutoryHoliday ||
      cal.isAdjustedWorkday ||
      preset === 'today';

    if (!shouldIncludeDay) continue;

    const dayShifts = windowShifts.filter(s => s.date === dateISO);
    const primaryShift =
      dayShifts.find(s => s.shiftType === 'weekend_duty') ||
      dayShifts.find(s => s.shiftType === 'night_oncall') ||
      dayShifts.find(s => s.shiftType === 'day_patrol');
    const backupShift = dayShifts.find(
      s => s.shiftType === 'specialist_backup' && s.engineerId !== primaryShift?.engineerId
    );
    const onDutyCount = dayShifts.filter(s => SHIFT_TYPE_META[s.shiftType]?.isWorking).length;
    const restCount = Math.max(0, engineers.length - onDutyCount);

    dayBuckets.push({
      dateISO,
      weekdayLabel: WEEKDAY_LABELS[getWeekdayOfISO(dateISO)],
      daysFromToday: offset,
      calendarInfo: cal,
      primaryOncallName: primaryShift?.engineerName || '待指定',
      primaryOncallShiftLabel: primaryShift ? SHIFT_TYPE_META[primaryShift.shiftType].shortLabel : '值班',
      backupOncallName: backupShift?.engineerName || '待指定',
      onDutyCount,
      restCount,
      tasks: dayTasks
    });
  }

  return { overdueTasks, dayBuckets };
}

// ==================== 日历月视图 / 周视图网格与每日值班摘要辅助 ====================

export interface CalendarCellMeta {
  dateISO: string;
  dayNumber: number;
  isCurrentMonth: boolean;
  isToday: boolean;
  weekdayLabel: string;
  calendarInfo: ChinaCalendarDayInfo;
}

/**
 * 构建中国标准周一至周日的月历网格（35 格或 42 格）
 */
export function buildCalendarMonthGrid(
  year: number,
  monthIndex0: number,
  todayISO: string
): CalendarCellMeta[] {
  const firstOfMonth = new Date(year, monthIndex0, 1);
  const lastOfMonth = new Date(year, monthIndex0 + 1, 0);
  const firstDow = firstOfMonth.getDay(); // 0=周日, 1=周一...
  const leadingDays = firstDow === 0 ? 6 : firstDow - 1;
  const totalDaysInMonth = lastOfMonth.getDate();
  const totalCells = leadingDays + totalDaysInMonth > 35 ? 42 : 35;

  const startDate = new Date(year, monthIndex0, 1 - leadingDays);
  const cells: CalendarCellMeta[] = [];

  for (let i = 0; i < totalCells; i++) {
    const d = new Date(startDate.getFullYear(), startDate.getMonth(), startDate.getDate() + i);
    const dateISO = formatDateISO(d);
    cells.push({
      dateISO,
      dayNumber: d.getDate(),
      isCurrentMonth: d.getMonth() === monthIndex0 && d.getFullYear() === year,
      isToday: dateISO === todayISO,
      weekdayLabel: WEEKDAY_LABELS[d.getDay()],
      calendarInfo: getChinaCalendarDayInfo(dateISO)
    });
  }

  return cells;
}

/**
 * 构建包含锚点日期的周一至周日 7 天周历网格
 */
export function buildCalendarWeekGrid(anchorISO: string, todayISO: string): CalendarCellMeta[] {
  const anchor = parseISODate(anchorISO);
  const dow = anchor.getDay();
  const mondayOffset = dow === 0 ? -6 : 1 - dow;
  const monday = new Date(anchor.getFullYear(), anchor.getMonth(), anchor.getDate() + mondayOffset);
  const anchorMonth = anchor.getMonth();

  const cells: CalendarCellMeta[] = [];
  for (let i = 0; i < 7; i++) {
    const d = new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() + i);
    const dateISO = formatDateISO(d);
    cells.push({
      dateISO,
      dayNumber: d.getDate(),
      isCurrentMonth: d.getMonth() === anchorMonth,
      isToday: dateISO === todayISO,
      weekdayLabel: WEEKDAY_LABELS[d.getDay()],
      calendarInfo: getChinaCalendarDayInfo(dateISO)
    });
  }
  return cells;
}

export interface DayRosterBrief {
  primaryOncallName: string;
  primaryOncallPhone?: string;
  primaryOncallShiftLabel: string;
  backupOncallName: string;
  onDutyCount: number;
  restCount: number;
}

/**
 * 获取任意日期的 24H 主值、备班及在岗人数简报（供日历格子与右侧详情抽屉展示）
 */
export function getDayRosterBrief(
  dateISO: string,
  windowShifts: DutyShiftEntry[],
  engineers: BiomedicalEngineerProfile[]
): DayRosterBrief {
  const dayShifts = windowShifts.filter(s => s.date === dateISO);
  const primaryShift =
    dayShifts.find(s => s.shiftType === 'weekend_duty') ||
    dayShifts.find(s => s.shiftType === 'night_oncall') ||
    dayShifts.find(s => s.shiftType === 'day_patrol');
  const backupShift = dayShifts.find(
    s => s.shiftType === 'specialist_backup' && s.engineerId !== primaryShift?.engineerId
  );
  const primaryEng = primaryShift
    ? engineers.find(e => e.id === primaryShift.engineerId)
    : undefined;
  const onDutyCount = dayShifts.filter(s => SHIFT_TYPE_META[s.shiftType]?.isWorking).length;
  const restCount = Math.max(0, engineers.length - onDutyCount);

  return {
    primaryOncallName: primaryShift?.engineerName || '待排',
    primaryOncallPhone: primaryEng?.phone,
    primaryOncallShiftLabel: primaryShift ? SHIFT_TYPE_META[primaryShift.shiftType].shortLabel : '值班',
    backupOncallName: backupShift?.engineerName || '待排',
    onDutyCount,
    restCount
  };
}

