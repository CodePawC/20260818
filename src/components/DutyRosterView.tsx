import React, { useState, useMemo, useEffect } from 'react';
import {
  AuthUser,
  DutyShiftEntry,
  DutyShiftTypeCode,
  CyclicPmRule,
  CyclicPmFrequency,
  DutyHandoverLog
} from '../types';
import {
  BiomedicalEngineerProfile,
  EngineeringWorkOrder
} from '../types/dispatchTypes';
import {
  DEFAULT_BIOMEDICAL_ENGINEERS,
  loadStoredWorkOrders,
  saveStoredWorkOrders,
  sortWorkOrdersNewestFirst
} from '../utils/dispatchData';
import {
  BIOMEDICAL_GROUPS,
  GROUP_DEFAULT_AREA,
  SHIFT_TYPE_META,
  SHIFT_TYPE_ORDER,
  WEEKDAY_LABELS,
  FREQUENCY_LABELS,
  loadDutyShifts,
  saveDutyShifts,
  loadCyclicPmRules,
  saveCyclicPmRules,
  loadDutyHandovers,
  saveDutyHandovers,
  generateBalancedMonthShifts,
  doesDateMatchCyclicRule,
  formatCyclicRuleCadence,
  getTodayISO,
  getMonthDates,
  getWeekDatesContaining,
  parseISODate,
  getWeekdayOfISO,
  formatDateISO,
  getEngineerDutySnapshot,
  getTodayDutySummary,
  linkWorkOrderToShift,
  buildPmWorkOrderFromShift,
  DUTY_ROSTER_UPDATED_EVENT,
  hydrateDutyRosterFromServer,
  evaluateSingleDatePmConflict,
  evaluateCyclicRulePmConflicts,
  type PmConflictCheckReport
} from '../utils/dutyRosterStore';
import { getChinaCalendarDayInfo } from '../utils/chinaHolidayCalendar';
import { exportRowsToCsv } from '../utils/specialRegulatoryStore';
import { canDispatchWorkOrder } from '../utils/authUtils';
import { Pagination } from './Pagination';
import { DutyRosterPrintExportModal, type RosterExportMode } from './DutyRosterPrintExportModal';
import {
  Calendar,
  CalendarClock,
  Users,
  User,
  Repeat,
  Send,
  ChevronLeft,
  ChevronRight,
  Download,
  Plus,
  RefreshCw,
  CheckCircle2,
  ArrowUpRight,
  Clock,
  Phone,
  Search,
  Wrench,
  X,
  Trash2,
  ClipboardCheck,
  AlertTriangle,
  Printer,
  Flag
} from 'lucide-react';

interface DutyRosterViewProps {
  currentUser?: AuthUser;
  onNavigateToDispatchOrder?: (orderId?: string) => void;
  onShowToast?: (message: string, type?: 'success' | 'info' | 'warning' | 'error') => void;
}

type RosterSubTab = 'team_matrix' | 'personal_view' | 'cyclic_pm' | 'dispatch_sync';
type MatrixRangeMode = 'week' | 'fortnight' | 'month';

const PAGE_SIZE = 10;

const PRIORITY_TEXT: Record<string, { label: string; color: string }> = {
  P1_CRITICAL: { label: 'P1 急救抢修', color: 'text-[#D70015] dark:text-[#FF6961]' },
  P2_URGENT: { label: 'P2 紧迫诊断', color: 'text-[#B45309] dark:text-[#FBBF24]' },
  P3_STANDARD: { label: 'P3 常规维修', color: 'text-[#0066CC] dark:text-[#60A5FA]' },
  P4_PLANNED: { label: 'P4 计划维保', color: 'text-[#047857] dark:text-[#34D399]' }
};

export const DutyRosterView: React.FC<DutyRosterViewProps> = ({
  currentUser,
  onNavigateToDispatchOrder,
  onShowToast
}) => {
  const engineers = DEFAULT_BIOMEDICAL_ENGINEERS;
  const allowManageRoster = canDispatchWorkOrder(currentUser);
  const todayISO = getTodayISO();

  const [subTab, setSubTab] = useState<RosterSubTab>('team_matrix');
  const [shifts, setShifts] = useState<DutyShiftEntry[]>(() => loadDutyShifts(engineers));
  const [pmRules, setPmRules] = useState<CyclicPmRule[]>(() => loadCyclicPmRules());
  const [handovers, setHandovers] = useState<DutyHandoverLog[]>(() => loadDutyHandovers());
  const [workOrders, setWorkOrders] = useState<EngineeringWorkOrder[]>(() => loadStoredWorkOrders());

  // 团队视角状态
  const [rangeMode, setRangeMode] = useState<MatrixRangeMode>('fortnight');
  const [anchorDateISO, setAnchorDateISO] = useState<string>(todayISO);
  const [groupFilter, setGroupFilter] = useState<string>('all');
  const [searchKeyword, setSearchKeyword] = useState<string>('');

  // 个人视角状态（默认尝试匹配当前登录人员，否则默认首位工程师）
  const [selectedEngineerId, setSelectedEngineerId] = useState<string>(() => {
    const matched = engineers.find(
      e =>
        (currentUser?.employeeNo && e.employeeNo === currentUser.employeeNo) ||
        (currentUser?.name && e.name === currentUser.name)
    );
    return matched?.id || engineers[0]?.id || 'ENG-01';
  });
  const [personalMonthDate, setPersonalMonthDate] = useState<Date>(() => {
    const now = new Date();
    return new Date(now.getFullYear(), now.getMonth(), 1);
  });

  // 周期维保分页
  const [pmPage, setPmPage] = useState<number>(1);

  // 编辑单个班次弹窗
  const [editingCell, setEditingCell] = useState<{
    engineer: BiomedicalEngineerProfile;
    dateISO: string;
    existing?: DutyShiftEntry;
  } | null>(null);
  const [editShiftType, setEditShiftType] = useState<DutyShiftTypeCode>('day_patrol');
  const [editDutyArea, setEditDutyArea] = useState<string>('');
  const [editPmTaskTitle, setEditPmTaskTitle] = useState<string>('');
  const [editNotes, setEditNotes] = useState<string>('');

  // 新建周期维保规则弹窗
  const [isAddRuleOpen, setIsAddRuleOpen] = useState<boolean>(false);
  const [newRuleName, setNewRuleName] = useState<string>('');
  const [newRuleGroup, setNewRuleGroup] = useState<string>(BIOMEDICAL_GROUPS[0]);
  const [newRuleEngineerId, setNewRuleEngineerId] = useState<string>(engineers[0]?.id || 'ENG-01');
  const [newRuleDept, setNewRuleDept] = useState<string>('重症医学科 (ICU)');
  const [newRuleScope, setNewRuleScope] = useState<string>('');
  const [newRuleFreq, setNewRuleFreq] = useState<CyclicPmFrequency>('weekly');
  const [newRuleDow, setNewRuleDow] = useState<number>(2);
  const [newRuleDom, setNewRuleDom] = useState<number>(12);
  const [newRuleAutoWo, setNewRuleAutoWo] = useState<boolean>(true);
  const [newRuleNotes, setNewRuleNotes] = useState<string>('');

  // 派工联动手动改派选择器（orderId -> engineerId）
  const [overrideAssigneeByOrder, setOverrideAssigneeByOrder] = useState<Record<string, string>>({});

  // 新建交接班弹窗
  const [isAddHandoverOpen, setIsAddHandoverOpen] = useState<boolean>(false);
  const [hoShiftLabel, setHoShiftLabel] = useState<string>('晚班交接（白班巡检 → 夜班主值）');
  const [hoOutgoingId, setHoOutgoingId] = useState<string>('ENG-01');
  const [hoIncomingId, setHoIncomingId] = useState<string>('ENG-02');
  const [hoOrderSummary, setHoOrderSummary] = useState<string>('');
  const [hoEmergencyNote, setHoEmergencyNote] = useState<string>('应急设备库呼吸机、除颤仪、监护仪均在位满电待命');
  const [hoKeyRisks, setHoKeyRisks] = useState<string>('');

  // 打印 / PDF / 法定假期排班导出弹窗
  const [exportModalState, setExportModalState] = useState<{
    open: boolean;
    mode: RosterExportMode;
  }>({ open: false, mode: 'team_matrix' });

  const openPrintExportModal = (mode: RosterExportMode) => {
    setExportModalState({ open: true, mode });
  };

  // 监听工单与排班变更事件，并在挂载时从服务端同步最新排班数据
  useEffect(() => {
    void hydrateDutyRosterFromServer();
  }, []);

  useEffect(() => {
    const syncWorkOrders = () => setWorkOrders(loadStoredWorkOrders());
    const syncRoster = () => {
      setShifts(loadDutyShifts(engineers));
      setPmRules(loadCyclicPmRules());
      setHandovers(loadDutyHandovers());
    };
    window.addEventListener('work_orders_updated', syncWorkOrders);
    window.addEventListener('caoliao_repair_received', syncWorkOrders);
    window.addEventListener(DUTY_ROSTER_UPDATED_EVENT, syncRoster);
    return () => {
      window.removeEventListener('work_orders_updated', syncWorkOrders);
      window.removeEventListener('caoliao_repair_received', syncWorkOrders);
      window.removeEventListener(DUTY_ROSTER_UPDATED_EVENT, syncRoster);
    };
  }, [engineers]);

  // 辅助：确保目标月份已有排班数据（切换到未来/过去月份时按需补齐）
  const ensureMonthLoaded = (year: number, monthIndex0: number) => {
    const key = `${year}-${String(monthIndex0 + 1).padStart(2, '0')}`;
    if (!shifts.some(s => s.date.startsWith(key))) {
      const next = generateBalancedMonthShifts(year, monthIndex0, engineers, pmRules, shifts);
      setShifts(next);
      saveDutyShifts(next);
    }
  };

  // 建立 (engineerId + date) -> DutyShiftEntry 快速索引
  const shiftLookup = useMemo(() => {
    const map = new Map<string, DutyShiftEntry>();
    shifts.forEach(s => {
      map.set(`${s.engineerId}__${s.date}`, s);
    });
    return map;
  }, [shifts]);

  // 统计每位工程师当前在手工单数
  const activeWoCountByEngineer = useMemo(() => {
    const map: Record<string, number> = {};
    workOrders.forEach(o => {
      if (o.assignedEngineerId && !['closed', 'cancelled'].includes(o.status)) {
        map[o.assignedEngineerId] = (map[o.assignedEngineerId] || 0) + 1;
      }
    });
    return map;
  }, [workOrders]);

  // 今日值班总览
  const todaySummary = useMemo(() => getTodayDutySummary(engineers, shifts), [engineers, shifts]);

  // 待派工单（待调度 / 预派工）
  const pendingDispatchOrders = useMemo(() => {
    return sortWorkOrdersNewestFirst(
      workOrders.filter(o => o.status === 'pending_dispatch' || o.status === 'pre_dispatched')
    );
  }, [workOrders]);

  // 当前月 PM 班次总数
  const currentMonthKey = todayISO.slice(0, 7);
  const currentMonthPmShiftCount = useMemo(() => {
    return shifts.filter(s => s.date.startsWith(currentMonthKey) && s.shiftType === 'pm_maintenance').length;
  }, [shifts, currentMonthKey]);

  const unconfirmedHandoverCount = useMemo(
    () => handovers.filter(h => h.status === 'pending_confirm').length,
    [handovers]
  );

  // 当前锚点月份（用于评估定期维保周期班次规则冲突）
  const anchorMonthInfo = useMemo(() => {
    const d = parseISODate(anchorDateISO);
    const year = d.getFullYear();
    const monthIndex0 = d.getMonth();
    return {
      year,
      monthIndex0,
      monthKey: `${year}-${String(monthIndex0 + 1).padStart(2, '0')}`
    };
  }, [anchorDateISO]);

  // 自动比对每条定期维保规则在当前月份的既有排班与工单工作量冲突
  const pmRuleConflictMap = useMemo(() => {
    const map: Record<string, PmConflictCheckReport> = {};
    pmRules.forEach(rule => {
      map[rule.id] = evaluateCyclicRulePmConflicts(
        rule,
        anchorMonthInfo.year,
        anchorMonthInfo.monthIndex0,
        shifts,
        workOrders,
        engineers
      );
    });
    return map;
  }, [pmRules, anchorMonthInfo, shifts, workOrders, engineers]);

  const activeConflictingRuleCount = useMemo(
    () => pmRules.filter(r => r.active && pmRuleConflictMap[r.id]?.hasConflict).length,
    [pmRules, pmRuleConflictMap]
  );

  // 新建定期维保周期规则时的实时冲突检测与派工建议
  const draftRuleConflictReport = useMemo<PmConflictCheckReport | null>(() => {
    if (!isAddRuleOpen) return null;
    return evaluateCyclicRulePmConflicts(
      {
        engineerId: newRuleEngineerId,
        group: newRuleGroup,
        frequency: newRuleFreq,
        dayOfWeek: newRuleFreq === 'monthly' ? undefined : newRuleDow,
        dayOfMonth: newRuleFreq === 'monthly' ? newRuleDom : undefined,
        active: true
      },
      anchorMonthInfo.year,
      anchorMonthInfo.monthIndex0,
      shifts,
      workOrders,
      engineers
    );
  }, [
    isAddRuleOpen,
    newRuleEngineerId,
    newRuleGroup,
    newRuleFreq,
    newRuleDow,
    newRuleDom,
    anchorMonthInfo,
    shifts,
    workOrders,
    engineers
  ]);

  // 单个班次快编切换为「定期维保」时的实时冲突检测与派工建议
  const editingCellPmConflict = useMemo<PmConflictCheckReport | null>(() => {
    if (!editingCell || editShiftType !== 'pm_maintenance') return null;
    const shiftsForCheck =
      editingCell.existing?.shiftType === 'pm_maintenance'
        ? shifts.filter(s => s.id !== editingCell.existing!.id)
        : shifts;
    return evaluateSingleDatePmConflict(
      editingCell.engineer.id,
      editingCell.dateISO,
      shiftsForCheck,
      workOrders,
      engineers,
      editingCell.existing?.pmRuleId
    );
  }, [editingCell, editShiftType, shifts, workOrders, engineers]);

  // 计算团队矩阵展示的日期列
  const matrixDates = useMemo(() => {
    if (rangeMode === 'week') {
      return getWeekDatesContaining(anchorDateISO);
    }
    if (rangeMode === 'fortnight') {
      const firstWeek = getWeekDatesContaining(anchorDateISO);
      const startDate = parseISODate(firstWeek[0]);
      const days: string[] = [];
      for (let i = 0; i < 14; i++) {
        days.push(formatDateISO(new Date(startDate.getFullYear(), startDate.getMonth(), startDate.getDate() + i)));
      }
      return days;
    }
    const anchor = parseISODate(anchorDateISO);
    return getMonthDates(anchor.getFullYear(), anchor.getMonth());
  }, [rangeMode, anchorDateISO]);

  // 团队矩阵筛选后的工程师列表
  const filteredEngineers = useMemo(() => {
    const kw = searchKeyword.trim().toLowerCase();
    return engineers.filter(e => {
      if (groupFilter !== 'all' && e.group !== groupFilter) return false;
      if (kw) {
        const hay = `${e.name} ${e.employeeNo} ${e.group} ${e.title} ${e.specialties.join(' ')}`.toLowerCase();
        return hay.includes(kw);
      }
      return true;
    });
  }, [engineers, groupFilter, searchKeyword]);

  // 切换矩阵时间窗口
  const stepMatrixRange = (direction: -1 | 1) => {
    const anchor = parseISODate(anchorDateISO);
    let nextDate: Date;
    if (rangeMode === 'week') {
      nextDate = new Date(anchor.getFullYear(), anchor.getMonth(), anchor.getDate() + direction * 7);
    } else if (rangeMode === 'fortnight') {
      nextDate = new Date(anchor.getFullYear(), anchor.getMonth(), anchor.getDate() + direction * 14);
    } else {
      nextDate = new Date(anchor.getFullYear(), anchor.getMonth() + direction, 1);
    }
    ensureMonthLoaded(nextDate.getFullYear(), nextDate.getMonth());
    setAnchorDateISO(formatDateISO(nextDate));
  };

  // 打开单个班次编辑弹窗
  const openEditCellModal = (engineer: BiomedicalEngineerProfile, dateISO: string) => {
    const existing = shiftLookup.get(`${engineer.id}__${dateISO}`);
    setEditingCell({ engineer, dateISO, existing });
    setEditShiftType(existing?.shiftType || 'day_patrol');
    setEditDutyArea(existing?.dutyArea || GROUP_DEFAULT_AREA[engineer.group] || engineer.group);
    setEditPmTaskTitle(existing?.pmTaskTitle || '');
    setEditNotes(existing?.notes || '');
  };

  // 保存单个班次修改
  const handleSaveShiftCell = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingCell) return;
    const { engineer, dateISO, existing } = editingCell;
    const updatedEntry: DutyShiftEntry = {
      id: existing?.id || `SHF-${dateISO}-${engineer.id}`,
      date: dateISO,
      engineerId: engineer.id,
      engineerName: engineer.name,
      group: engineer.group,
      shiftType: editShiftType,
      dutyArea: editDutyArea.trim() || GROUP_DEFAULT_AREA[engineer.group] || engineer.group,
      pmRuleId: existing?.pmRuleId,
      pmTaskTitle: editShiftType === 'pm_maintenance' ? editPmTaskTitle.trim() || '定期预防性维护专班' : undefined,
      linkedWorkOrderIds: existing?.linkedWorkOrderIds || [],
      notes: editNotes.trim() || undefined,
      updatedBy: currentUser?.name || '医工调度中心',
      updatedAt: new Date().toISOString().slice(0, 16).replace('T', ' ')
    };

    const nextShifts = shifts.filter(s => !(s.engineerId === engineer.id && s.date === dateISO));
    nextShifts.push(updatedEntry);
    setShifts(nextShifts);
    saveDutyShifts(nextShifts);
    setEditingCell(null);
    onShowToast?.(
      `已更新 ${engineer.name}（${dateISO}）班次为「${SHIFT_TYPE_META[editShiftType].label}」`,
      'success'
    );
  };

  // 按派工建议将单日定期维保任务改派至无冲突/低负荷工程师（保留原工程师既有班次）
  const handleReassignSinglePmShift = (altEngineer: BiomedicalEngineerProfile) => {
    if (!editingCell) return;
    const { dateISO } = editingCell;
    const altExisting = shiftLookup.get(`${altEngineer.id}__${dateISO}`);
    const newEntry: DutyShiftEntry = {
      id: altExisting?.id || `SHF-${dateISO}-${altEngineer.id}`,
      date: dateISO,
      engineerId: altEngineer.id,
      engineerName: altEngineer.name,
      group: altEngineer.group,
      shiftType: 'pm_maintenance',
      dutyArea: editDutyArea.trim() || GROUP_DEFAULT_AREA[altEngineer.group] || altEngineer.group,
      pmTaskTitle: editPmTaskTitle.trim() || '定期预防性维护专班',
      linkedWorkOrderIds: altExisting?.linkedWorkOrderIds || [],
      notes: editNotes.trim() || `因原计划工程师存在时间/负荷冲突，按系统建议改派执行`,
      updatedBy: currentUser?.name || '医工调度中心',
      updatedAt: new Date().toISOString().slice(0, 16).replace('T', ' ')
    };

    const nextShifts = shifts.filter(s => !(s.engineerId === altEngineer.id && s.date === dateISO));
    nextShifts.push(newEntry);
    setShifts(nextShifts);
    saveDutyShifts(nextShifts);
    setEditingCell(null);
    onShowToast?.(
      `已按派工建议将 ${dateISO} 定期维保改派给 ${altEngineer.name}，并保留原工程师既有班次`,
      'success'
    );
  };

  // 按派工建议一键改派某条周期维保规则的主责工程师
  const handleReassignRuleEngineer = (ruleId: string, altEngineer: BiomedicalEngineerProfile) => {
    const next = pmRules.map(r =>
      r.id === ruleId
        ? {
            ...r,
            engineerId: altEngineer.id,
            engineerName: altEngineer.name
          }
        : r
    );
    setPmRules(next);
    saveCyclicPmRules(next);
    onShowToast?.(`已将该定期维保规则改派至 ${altEngineer.name}（${altEngineer.group}）`, 'success');
  };

  // 一键均衡轮班（当前矩阵所在月份）
  const handleAutoGenerateBalancedMonth = () => {
    const anchor = parseISODate(anchorDateISO);
    const next = generateBalancedMonthShifts(anchor.getFullYear(), anchor.getMonth(), engineers, pmRules, shifts);
    setShifts(next);
    saveDutyShifts(next);
    onShowToast?.(
      `已按 5 个医工技术组均衡生成 ${anchor.getFullYear()}年${anchor.getMonth() + 1}月 值班表（含夜班后补休与已启用周期维保班次）`,
      'success'
    );
  };

  // 导出当前视图排班表 CSV（含国家法定节假日与调休补班标记）
  const handleExportRosterCsv = () => {
    const headers = [
      '工程师',
      '工号',
      '所属技术组',
      '联系电话',
      ...matrixDates.map(d => {
        const cal = getChinaCalendarDayInfo(d);
        const tag = cal.shortTag ? `[${cal.shortTag}]` : `(${WEEKDAY_LABELS[getWeekdayOfISO(d)]})`;
        return `${d.slice(5)}${tag}`;
      })
    ];
    const rows = filteredEngineers.map(eng => [
      eng.name,
      eng.employeeNo,
      eng.group,
      eng.phone,
      ...matrixDates.map(d => {
        const entry = shiftLookup.get(`${eng.id}__${d}`);
        if (!entry) return '未排';
        const label = SHIFT_TYPE_META[entry.shiftType].label;
        return entry.pmTaskTitle ? `${label}(${entry.pmTaskTitle})` : label;
      })
    ]);
    exportRowsToCsv(`医工科排班表_${matrixDates[0]}_${matrixDates[matrixDates.length - 1]}.csv`, headers, rows);
    onShowToast?.('已导出当前周期医工科排班表 CSV（含法定节假日标注）', 'success');
  };

  // 从法定假期导出中心定位至排班矩阵微调某假期班次
  const handleJumpToHolidayInMatrix = (startDateISO: string) => {
    const dt = parseISODate(startDateISO);
    ensureMonthLoaded(dt.getFullYear(), dt.getMonth());
    const nextMonthDate = new Date(dt.getFullYear(), dt.getMonth(), dt.getDate() + 10);
    ensureMonthLoaded(nextMonthDate.getFullYear(), nextMonthDate.getMonth());
    setSubTab('team_matrix');
    setRangeMode('fortnight');
    setAnchorDateISO(startDateISO);
  };

  // 生成单个定期维保班次对应的真实 PM 派工单
  const handleCreatePmOrderFromShift = (shift: DutyShiftEntry) => {
    const rule = pmRules.find(r => r.id === shift.pmRuleId);
    const engineer = engineers.find(e => e.id === shift.engineerId);
    const newWo = buildPmWorkOrderFromShift(shift, rule, engineer, currentUser?.name || '医工调度中心');

    const latestOrders = loadStoredWorkOrders();
    const updatedOrders = sortWorkOrdersNewestFirst([newWo, ...latestOrders]);
    saveStoredWorkOrders(updatedOrders);
    setWorkOrders(updatedOrders);
    linkWorkOrderToShift(shift.engineerId, newWo.id, shift.date, engineers);
    setShifts(loadDutyShifts(engineers));
    window.dispatchEvent(new CustomEvent('work_orders_updated'));
    onShowToast?.(`已生成定期维保派工单 ${newWo.id} 并下发至 ${shift.engineerName}`, 'success');
  };

  // 将所有启用中（或单条）周期维保规则批量落盘到指定月份排班 + 可选同步生成 PM 派工单
  const handleMaterializePmRulesForMonth = (targetRule?: CyclicPmRule) => {
    const anchor = parseISODate(anchorDateISO);
    const year = anchor.getFullYear();
    const monthIndex0 = anchor.getMonth();
    const monthKey = `${year}-${String(monthIndex0 + 1).padStart(2, '0')}`;
    const dates = getMonthDates(year, monthIndex0);
    const activeRules = targetRule ? [targetRule] : pmRules.filter(r => r.active);

    if (activeRules.length === 0) {
      onShowToast?.('当前没有处于启用状态的周期维保规则', 'warning');
      return;
    }

    const updatedShiftMap = new Map<string, DutyShiftEntry>();
    shifts.forEach(s => updatedShiftMap.set(`${s.engineerId}__${s.date}`, s));

    const latestOrders = loadStoredWorkOrders();
    const newlyCreatedOrders: EngineeringWorkOrder[] = [];
    let appliedShiftCount = 0;

    activeRules.forEach(rule => {
      const eng = engineers.find(e => e.id === rule.engineerId);
      if (!eng) return;

      dates.forEach(dateISO => {
        if (!doesDateMatchCyclicRule(dateISO, rule)) return;
        const key = `${eng.id}__${dateISO}`;
        const existing = updatedShiftMap.get(key);
        const linkedIds = [...(existing?.linkedWorkOrderIds || [])];

        // 如开启自动生成 PM 派工单，且本月该日该规则尚未生成过，则同步写入派工单池（仅生成今天及未来日期，避免重复灌入过去日期）
        if (rule.autoCreateWorkOrder && dateISO >= todayISO) {
          const alreadyHasOrder =
            latestOrders.some(
              o => o.equipmentSn === rule.id && o.faultDescription.includes(dateISO)
            ) ||
            newlyCreatedOrders.some(
              o => o.equipmentSn === rule.id && o.faultDescription.includes(dateISO)
            );
          if (!alreadyHasOrder) {
            const tempShift: DutyShiftEntry = {
              id: existing?.id || `SHF-${dateISO}-${eng.id}`,
              date: dateISO,
              engineerId: eng.id,
              engineerName: eng.name,
              group: eng.group,
              shiftType: rule.shiftType || 'pm_maintenance',
              dutyArea: rule.targetDepartment,
              pmRuleId: rule.id,
              pmTaskTitle: rule.name
            };
            const pmWo = buildPmWorkOrderFromShift(tempShift, rule, eng, currentUser?.name || '医工调度中心');
            newlyCreatedOrders.push(pmWo);
            linkedIds.unshift(pmWo.id);
          }
        }

        updatedShiftMap.set(key, {
          id: existing?.id || `SHF-${dateISO}-${eng.id}`,
          date: dateISO,
          engineerId: eng.id,
          engineerName: eng.name,
          group: eng.group,
          shiftType: rule.shiftType || 'pm_maintenance',
          dutyArea: rule.targetDepartment,
          pmRuleId: rule.id,
          pmTaskTitle: rule.name,
          linkedWorkOrderIds: linkedIds,
          notes: rule.notes,
          updatedBy: currentUser?.name || '周期维保引擎',
          updatedAt: new Date().toISOString().slice(0, 16).replace('T', ' ')
        });
        appliedShiftCount++;
      });
    });

    const nextShifts = Array.from(updatedShiftMap.values());
    setShifts(nextShifts);
    saveDutyShifts(nextShifts);

    const nextRules = pmRules.map(r =>
      activeRules.some(a => a.id === r.id) ? { ...r, lastGeneratedMonth: monthKey } : r
    );
    setPmRules(nextRules);
    saveCyclicPmRules(nextRules);

    if (newlyCreatedOrders.length > 0) {
      const mergedOrders = sortWorkOrdersNewestFirst([...newlyCreatedOrders, ...latestOrders]);
      saveStoredWorkOrders(mergedOrders);
      setWorkOrders(mergedOrders);
      window.dispatchEvent(new CustomEvent('work_orders_updated'));
    }

    const conflictingCount = activeRules.filter(r => pmRuleConflictMap[r.id]?.hasConflict).length;

    onShowToast?.(
      `已写入 ${monthKey} 周期维保班次 ${appliedShiftCount} 项${
        newlyCreatedOrders.length > 0 ? `，并同步下发 ${newlyCreatedOrders.length} 张 PM 派工单` : ''
      }${
        conflictingCount > 0 ? `（注意：其中 ${conflictingCount} 条规则存在排班或工单负荷冲突预警，建议核对改派）` : ''
      }`,
      conflictingCount > 0 ? 'warning' : 'success'
    );
  };

  // 新建周期维保规则
  const handleCreateCyclicRule = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newRuleName.trim()) {
      onShowToast?.('请填写定期维保班次任务名称', 'warning');
      return;
    }
    const eng = engineers.find(en => en.id === newRuleEngineerId) || engineers[0];
    const created: CyclicPmRule = {
      id: `CPM-${String(Date.now()).slice(-4)}`,
      name: newRuleName.trim(),
      group: newRuleGroup,
      engineerId: eng.id,
      engineerName: eng.name,
      targetDepartment: newRuleDept.trim() || GROUP_DEFAULT_AREA[newRuleGroup] || '全院相关科室',
      equipmentScope: newRuleScope.trim() || '按医学工程科预防性维护 SOP 执行巡检与安全质控',
      frequency: newRuleFreq,
      dayOfWeek: newRuleFreq === 'monthly' ? undefined : newRuleDow,
      dayOfMonth: newRuleFreq === 'monthly' ? newRuleDom : undefined,
      shiftType: 'pm_maintenance',
      autoCreateWorkOrder: newRuleAutoWo,
      active: true,
      notes: newRuleNotes.trim() || undefined
    };
    const next = [created, ...pmRules];
    setPmRules(next);
    saveCyclicPmRules(next);
    setIsAddRuleOpen(false);
    setNewRuleName('');
    setNewRuleScope('');
    setNewRuleNotes('');
    onShowToast?.(`已新增周期维保规则「${created.name}」，可点击「落盘本月」立即排入日历`, 'success');
  };

  const handleToggleRuleActive = (ruleId: string) => {
    const next = pmRules.map(r => (r.id === ruleId ? { ...r, active: !r.active } : r));
    setPmRules(next);
    saveCyclicPmRules(next);
  };

  const handleDeleteRule = (ruleId: string) => {
    const next = pmRules.filter(r => r.id !== ruleId);
    setPmRules(next);
    saveCyclicPmRules(next);
    onShowToast?.('已移除该周期维保班次模板', 'info');
  };

  // 按实时排班为某张待派工单推荐最优在岗工程师
  const getBestOnDutyEngineerForOrder = (order: EngineeringWorkOrder): {
    engineer: BiomedicalEngineerProfile;
    snapshot: ReturnType<typeof getEngineerDutySnapshot>;
    reason: string;
  } => {
    const scored = engineers.map(eng => {
      const snap = getEngineerDutySnapshot(eng.id, todayISO, shifts);
      const isOnDuty = snap ? snap.isOnDuty : true;
      const priorityWeight = snap ? snap.priorityWeight : 2;
      const sameGroup = eng.group === order.biomedicalGroup;
      const activeCount = activeWoCountByEngineer[eng.id] || 0;
      // 综合分：在岗优先 > 同专业组优先 > 班次权重（夜/假主值与白班优先于维保/备班）> 当前负荷低
      const score =
        (isOnDuty ? 1000 : -500) +
        (sameGroup ? 300 : 0) +
        priorityWeight * 40 -
        activeCount * 35 +
        eng.avgSatisfactionScore * 5;
      return { eng, snap, score, isOnDuty, sameGroup, activeCount };
    });
    scored.sort((a, b) => b.score - a.score);
    const best = scored[0];
    const reason = best.isOnDuty
      ? `${best.sameGroup ? '对口本组' : '跨组支援'} · 今日${best.snap?.label || '在岗'} · 在办 ${best.activeCount} 单`
      : '本组均休班，建议改派其他在岗工程师';
    return { engineer: best.eng, snapshot: best.snap, reason };
  };

  // 一键按排班直接派单（真实更新 dispatch 工单池 + 写入今日班次关联）
  const handleQuickDispatchByRoster = (order: EngineeringWorkOrder) => {
    const rec = getBestOnDutyEngineerForOrder(order);
    const targetEngId = overrideAssigneeByOrder[order.id] || rec.engineer.id;
    const targetEng = engineers.find(e => e.id === targetEngId) || rec.engineer;
    const snap = getEngineerDutySnapshot(targetEng.id, todayISO, shifts);
    const nowStr = new Date().toISOString().slice(0, 16).replace('T', ' ');

    const latestOrders = loadStoredWorkOrders();
    const updatedOrders = latestOrders.map(o => {
      if (o.id !== order.id) return o;
      return {
        ...o,
        status: 'dispatched' as const,
        dispatcherName: `${currentUser?.name || '医工调度中心'} (排班联动派单)`,
        dispatchTime: nowStr,
        dispatchNotes: `【排班联动直派】依据今日排班（${targetEng.name} · ${snap?.label || '白班巡检'}）优先指派，请及时接单响应。`,
        assignedEngineerId: targetEng.id,
        assignedEngineerName: targetEng.name,
        assignedEngineerPhone: targetEng.phone
      };
    });

    saveStoredWorkOrders(updatedOrders);
    setWorkOrders(updatedOrders);
    linkWorkOrderToShift(targetEng.id, order.id, todayISO, engineers);
    setShifts(loadDutyShifts(engineers));
    window.dispatchEvent(new CustomEvent('work_orders_updated'));
    onShowToast?.(
      `已按今日排班将工单 ${order.id} 直接派发给 ${targetEng.name}（${snap?.label || '在岗'}）`,
      'success'
    );
  };

  // 创建交接班记录
  const handleCreateHandover = (e: React.FormEvent) => {
    e.preventDefault();
    const outgoing = engineers.find(en => en.id === hoOutgoingId) || engineers[0];
    const incoming = engineers.find(en => en.id === hoIncomingId) || engineers[1] || engineers[0];
    const created: DutyHandoverLog = {
      id: `HO-${Date.now().toString().slice(-6)}`,
      shiftDate: todayISO,
      shiftLabel: hoShiftLabel.trim() || '值班交接',
      outgoingEngineerId: outgoing.id,
      outgoingEngineerName: outgoing.name,
      incomingEngineerId: incoming.id,
      incomingEngineerName: incoming.name,
      pendingWorkOrderCount: pendingDispatchOrders.length,
      linkedOrderSummary:
        hoOrderSummary.trim() ||
        (pendingDispatchOrders.length > 0
          ? `当前遗留待派/在办工单 ${pendingDispatchOrders.length} 笔，请接班工程师跟进处置`
          : '当班工单已全部闭环，无遗留紧急故障'),
      emergencyEquipmentNote: hoEmergencyNote.trim() || '应急设备库运行正常，无异常借调',
      keyRisks: hoKeyRisks.trim() || '无特殊风险事项',
      handoverTime: new Date().toISOString().slice(0, 16).replace('T', ' '),
      status: 'pending_confirm'
    };
    const next = [created, ...handovers];
    setHandovers(next);
    saveDutyHandovers(next);
    setIsAddHandoverOpen(false);
    setHoOrderSummary('');
    setHoKeyRisks('');
    onShowToast?.(`已登记交接班记录（${outgoing.name} → ${incoming.name}），等待接班确认`, 'success');
  };

  const handleConfirmHandover = (logId: string) => {
    const next = handovers.map(h => (h.id === logId ? { ...h, status: 'confirmed' as const } : h));
    setHandovers(next);
    saveDutyHandovers(next);
    onShowToast?.('已完成值班交接确认归档', 'success');
  };

  // ==================== 个人视角衍生数据 ====================
  const selectedEngineer = useMemo(
    () => engineers.find(e => e.id === selectedEngineerId) || engineers[0],
    [engineers, selectedEngineerId]
  );

  const personalMonthKey = `${personalMonthDate.getFullYear()}-${String(personalMonthDate.getMonth() + 1).padStart(2, '0')}`;

  // 确保个人视角所在月份已生成班次
  useEffect(() => {
    ensureMonthLoaded(personalMonthDate.getFullYear(), personalMonthDate.getMonth());
  }, [personalMonthKey]);

  const personalCalendarCells = useMemo(() => {
    const year = personalMonthDate.getFullYear();
    const month = personalMonthDate.getMonth();
    const firstDayDow = new Date(year, month, 1).getDay(); // 0=Sun..6=Sat
    const leadingBlanks = firstDayDow === 0 ? 6 : firstDayDow - 1; // Mon-first grid
    const monthDates = getMonthDates(year, month);
    const cells: Array<{ dateISO: string | null }> = [];
    for (let i = 0; i < leadingBlanks; i++) cells.push({ dateISO: null });
    monthDates.forEach(d => cells.push({ dateISO: d }));
    while (cells.length % 7 !== 0) cells.push({ dateISO: null });
    return cells;
  }, [personalMonthDate]);

  const personalMonthStats = useMemo(() => {
    const monthShifts = shifts.filter(
      s => s.engineerId === selectedEngineer.id && s.date.startsWith(personalMonthKey)
    );
    let totalHours = 0;
    let dayCount = 0;
    let oncallCount = 0;
    let pmCount = 0;
    let backupCount = 0;
    let restCount = 0;

    monthShifts.forEach(s => {
      totalHours += SHIFT_TYPE_META[s.shiftType]?.hours || 0;
      if (s.shiftType === 'day_patrol') dayCount++;
      else if (s.shiftType === 'night_oncall' || s.shiftType === 'weekend_duty') oncallCount++;
      else if (s.shiftType === 'pm_maintenance') pmCount++;
      else if (s.shiftType === 'specialist_backup') backupCount++;
      else if (s.shiftType === 'rest') restCount++;
    });

    return { totalHours, dayCount, oncallCount, pmCount, backupCount, restCount };
  }, [shifts, selectedEngineer.id, personalMonthKey]);

  const personalActiveWorkOrders = useMemo(() => {
    return sortWorkOrdersNewestFirst(
      workOrders.filter(
        o =>
          (o.assignedEngineerId === selectedEngineer.id || o.proposedEngineerId === selectedEngineer.id) &&
          !['closed', 'cancelled'].includes(o.status)
      )
    );
  }, [workOrders, selectedEngineer.id]);

  const personalUpcomingPmShifts = useMemo(() => {
    return shifts
      .filter(
        s =>
          s.engineerId === selectedEngineer.id &&
          s.shiftType === 'pm_maintenance' &&
          s.date >= todayISO
      )
      .sort((a, b) => a.date.localeCompare(b.date))
      .slice(0, 6);
  }, [shifts, selectedEngineer.id, todayISO]);

  // 周期维保规则分页切片
  const pmTotalPages = Math.max(1, Math.ceil(pmRules.length / PAGE_SIZE));
  const pagedPmRules = pmRules.slice((pmPage - 1) * PAGE_SIZE, pmPage * PAGE_SIZE);

  // 团队视角各小组统计（今日在岗人数）
  const groupTodayCounts = useMemo(() => {
    const res: Record<string, { onDuty: number; total: number }> = {};
    BIOMEDICAL_GROUPS.forEach(g => {
      const members = engineers.filter(e => e.group === g);
      const onDuty = members.filter(m => {
        const snap = getEngineerDutySnapshot(m.id, todayISO, shifts);
        return snap ? snap.isOnDuty : true;
      }).length;
      res[g] = { onDuty, total: members.length };
    });
    return res;
  }, [engineers, todayISO, shifts]);

  const selectedEngineerTodaySnap = getEngineerDutySnapshot(selectedEngineer.id, todayISO, shifts);

  return (
    <div className="flex-1 min-h-0 h-full w-full flex flex-col gap-3 overflow-hidden">
      {/* 1. 顶部业务概览与多维视角切换条（固定不滚动） */}
      <div className="bg-[var(--app-surface)] rounded-2xl border border-[var(--app-border)] px-4 py-3.5 shrink-0 flex flex-col gap-3">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-[var(--app-surface-subtle)] border border-[var(--app-border-subtle)] flex items-center justify-center text-[var(--app-accent)] shrink-0">
              <CalendarClock className="w-[18px] h-[18px]" strokeWidth={1.85} />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h2 className="text-base font-semibold text-[var(--app-text)] tracking-tight">
                  医学工程科值班排班与派工联动
                </h2>
                <span className="text-xs text-[var(--app-text-muted)]">
                  5 大专业技术组 · 24H 应急值守 · 周期 PM 自动排班
                </span>
              </div>
            </div>
          </div>

          {/* 4 维视角分段控制器 */}
          <div className="flex items-center gap-1 p-1 bg-[var(--app-surface-subtle)] rounded-xl shrink-0 overflow-x-auto">
            {(
              [
                { id: 'team_matrix', label: '团队排班矩阵', icon: Users },
                { id: 'personal_view', label: '工程师个人视角', icon: User },
                { id: 'cyclic_pm', label: `定期维保周期 (${pmRules.filter(r => r.active).length})`, icon: Repeat },
                {
                  id: 'dispatch_sync',
                  label: `派工联动与交接${pendingDispatchOrders.length > 0 ? ` (${pendingDispatchOrders.length})` : ''}`,
                  icon: Send
                }
              ] as const
            ).map(tab => {
              const Icon = tab.icon;
              const active = subTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setSubTab(tab.id)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-medium transition flex items-center gap-1.5 whitespace-nowrap cursor-pointer ${
                    active
                      ? 'bg-[var(--app-surface)] text-[var(--app-accent)] font-semibold shadow-2xs'
                      : 'text-[var(--app-text-secondary)] hover:text-[var(--app-text)]'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5 shrink-0" />
                  <span>{tab.label}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* 5 列简洁实操 KPI 带（无嵌套卡片、纯等宽数字与细线分隔） */}
        <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 pt-2.5 border-t border-[var(--app-border-subtle)]">
          <div>
            <div className="text-xs text-[var(--app-text-muted)]">今日在岗工程师</div>
            <div className="text-lg font-semibold text-[var(--app-text)] font-mono tabular-nums mt-0.5">
              {todaySummary.onDutyCount}
              <span className="text-xs font-normal text-[var(--app-text-muted)] ml-1">
                / {todaySummary.totalEngineers} 人 · 休 {todaySummary.restCount}
              </span>
            </div>
          </div>
          <div>
            <div className="text-xs text-[var(--app-text-muted)]">今日 24H 应急主值</div>
            <div className="text-sm font-semibold text-[#B45309] dark:text-[#FBBF24] mt-1 truncate">
              {todaySummary.primaryOncall?.engineerName || '待指定'}
              {todaySummary.primaryEngineer?.phone && (
                <span className="text-xs font-mono font-normal text-[var(--app-text-muted)] ml-1.5 tabular-nums">
                  {todaySummary.primaryEngineer.phone}
                </span>
              )}
            </div>
          </div>
          <div>
            <div className="text-xs text-[var(--app-text-muted)]">今日专科二线备班</div>
            <div className="text-sm font-semibold text-[#6D28D9] dark:text-[#A78BFA] mt-1 truncate">
              {todaySummary.backupOncall?.engineerName || '待指定'}
              {todaySummary.backupOncall?.group && (
                <span className="text-xs font-normal text-[var(--app-text-muted)] ml-1.5">
                  {todaySummary.backupOncall.group.replace('技术组', '组')}
                </span>
              )}
            </div>
          </div>
          <div>
            <div className="text-xs text-[var(--app-text-muted)]">本月定期维保专班</div>
            <div className="text-lg font-semibold text-[#047857] dark:text-[#34D399] font-mono tabular-nums mt-0.5">
              {currentMonthPmShiftCount}
              <span className="text-xs font-normal text-[var(--app-text-muted)] ml-1">
                班次 · {pmRules.filter(r => r.active).length} 规则启用
              </span>
            </div>
          </div>
          <div>
            <div className="text-xs text-[var(--app-text-muted)]">待派工单 / 交接状态</div>
            <div className="text-lg font-semibold text-[var(--app-text)] font-mono tabular-nums mt-0.5 flex items-baseline gap-2">
              <span className={pendingDispatchOrders.length > 0 ? 'text-[#D70015] dark:text-[#FF6961]' : 'text-[#047857] dark:text-[#34D399]'}>
                {pendingDispatchOrders.length} 单
              </span>
              <span className="text-xs font-normal text-[var(--app-text-muted)]">
                · {unconfirmedHandoverCount > 0 ? `${unconfirmedHandoverCount} 待接班` : '交接已闭环'}
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* ==================== 视角 1: 科室各小组团队排班矩阵 ==================== */}
      {subTab === 'team_matrix' && (
        <div className="flex-1 min-h-0 bg-[var(--app-surface)] rounded-2xl border border-[var(--app-border)] flex flex-col overflow-hidden">
          {/* 固定工具栏 */}
          <div className="px-4 py-2.5 border-b border-[var(--app-border)] shrink-0 flex flex-wrap items-center justify-between gap-2.5">
            <div className="flex items-center gap-2 flex-wrap">
              {/* 时间窗口切换 */}
              <div className="flex items-center gap-0.5 p-0.5 bg-[var(--app-surface-subtle)] rounded-lg border border-[var(--app-border-subtle)]">
                {(
                  [
                    { id: 'week', label: '本周 7天' },
                    { id: 'fortnight', label: '双周 14天' },
                    { id: 'month', label: '整月' }
                  ] as const
                ).map(m => (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => setRangeMode(m.id)}
                    className={`px-2.5 py-1 rounded-md text-xs font-medium transition cursor-pointer whitespace-nowrap ${
                      rangeMode === m.id
                        ? 'bg-[var(--app-surface)] text-[var(--app-text)] font-semibold shadow-2xs'
                        : 'text-[var(--app-text-secondary)] hover:text-[var(--app-text)]'
                    }`}
                  >
                    {m.label}
                  </button>
                ))}
              </div>

              {/* 前后翻页与今日锚点 */}
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => stepMatrixRange(-1)}
                  className="p-1.5 rounded-lg border border-[var(--app-border)] text-[var(--app-text-secondary)] hover:text-[var(--app-text)] hover:bg-[var(--app-surface-subtle)] transition cursor-pointer"
                  title="上一周期"
                >
                  <ChevronLeft className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => setAnchorDateISO(todayISO)}
                  className="px-2.5 py-1 rounded-lg border border-[var(--app-border)] text-xs font-medium text-[var(--app-text)] hover:bg-[var(--app-surface-subtle)] transition cursor-pointer whitespace-nowrap font-mono tabular-nums"
                >
                  {matrixDates[0]} ~ {matrixDates[matrixDates.length - 1].slice(5)}
                </button>
                <button
                  type="button"
                  onClick={() => stepMatrixRange(1)}
                  className="p-1.5 rounded-lg border border-[var(--app-border)] text-[var(--app-text-secondary)] hover:text-[var(--app-text)] hover:bg-[var(--app-surface-subtle)] transition cursor-pointer"
                  title="下一周期"
                >
                  <ChevronRight className="w-3.5 h-3.5" />
                </button>
              </div>

              {/* 专业小组筛选 */}
              <select
                value={groupFilter}
                onChange={e => setGroupFilter(e.target.value)}
                className="text-xs px-2.5 py-1.5 rounded-lg border border-[var(--app-border)] bg-[var(--app-surface)] text-[var(--app-text)] cursor-pointer"
              >
                <option value="all">全部 5 个技术组 ({engineers.length}人)</option>
                {BIOMEDICAL_GROUPS.map(g => (
                  <option key={g} value={g}>
                    {g} (今日在岗 {groupTodayCounts[g]?.onDuty}/{groupTodayCounts[g]?.total})
                  </option>
                ))}
              </select>

              <div className="relative">
                <Search className="w-3.5 h-3.5 text-[var(--app-text-muted)] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={searchKeyword}
                  onChange={e => setSearchKeyword(e.target.value)}
                  placeholder="搜索工程师/专长..."
                  className="pl-8 pr-3 py-1.5 text-xs rounded-lg border border-[var(--app-border)] bg-[var(--app-surface)] text-[var(--app-text)] w-40"
                />
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0 flex-wrap">
              {allowManageRoster && (
                <button
                  type="button"
                  onClick={handleAutoGenerateBalancedMonth}
                  className="px-3 py-1.5 text-xs font-medium text-[var(--app-accent)] bg-[var(--app-accent-soft)] border border-[var(--app-accent-border)] hover:opacity-90 rounded-lg transition flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                  title="自动识别国家法定节假日与调休补班日，按 5 个医工技术组均衡生成排班表"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  <span>智能均衡轮班</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => openPrintExportModal('statutory_holiday')}
                className="px-3 py-1.5 text-xs font-medium text-[#D70015] dark:text-[#FF6961] bg-[#FF3B30]/[0.07] border border-[#FF3B30]/30 hover:opacity-90 rounded-lg transition flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                title="查看并导出 2025–2027 中国国家法定节假日医学工程科应急值班排班表（支持 PDF / 打印 / CSV）"
              >
                <Flag className="w-3.5 h-3.5" />
                <span>法定假期排班</span>
              </button>
              <button
                type="button"
                onClick={() => openPrintExportModal('team_matrix')}
                className="px-3 py-1.5 text-xs font-medium text-[var(--app-text)] bg-[var(--app-surface)] hover:bg-[var(--app-surface-subtle)] border border-[var(--app-border)] rounded-lg transition flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                title="A4 横版直接打印或导出高清晰度 PDF 排班表"
              >
                <Printer className="w-3.5 h-3.5" />
                <span>打印 / 导出PDF</span>
              </button>
              <button
                type="button"
                onClick={handleExportRosterCsv}
                className="px-2.5 py-1.5 text-xs font-medium text-[var(--app-text-secondary)] hover:text-[var(--app-text)] bg-[var(--app-surface)] hover:bg-[var(--app-surface-subtle)] border border-[var(--app-border)] rounded-lg transition flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
              >
                <Download className="w-3.5 h-3.5" />
                <span>CSV</span>
              </button>
            </div>
          </div>

          {/* 班次色标图例行（含国家法定节假日与调休补班标识） */}
          <div className="px-4 py-1.5 border-b border-[var(--app-border-subtle)] bg-[var(--app-surface-subtle)]/50 shrink-0 flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex items-center gap-4 flex-wrap">
              {SHIFT_TYPE_ORDER.map(code => {
                const m = SHIFT_TYPE_META[code];
                return (
                  <span key={code} className="inline-flex items-center gap-1.5 whitespace-nowrap">
                    <span className={`font-semibold ${m.textColorClass}`}>{m.shortLabel}</span>
                    <span className="text-[var(--app-text-muted)]">{m.label}</span>
                  </span>
                );
              })}
              <span className="inline-flex items-center gap-1 whitespace-nowrap text-[#D70015] dark:text-[#FF6961] font-medium">
                <span>节日·休</span>
                <span className="text-[var(--app-text-muted)] font-normal">国家法定假</span>
              </span>
              <span className="inline-flex items-center gap-1 whitespace-nowrap text-[#4F46E5] dark:text-[#818CF8] font-medium">
                <span>补班·班</span>
                <span className="text-[var(--app-text-muted)] font-normal">法定调休</span>
              </span>
            </div>
            <span className="text-[var(--app-text-muted)]">
              {allowManageRoster ? '点击任意排班格可快速调班或关联 PM 派工单' : '点击工程师姓名可切换至个人排班日历'}
            </span>
          </div>

          {/* 唯一滚动区：团队排班二维矩阵（固定表头 + 固定左侧工程师列） */}
          <div className="flex-1 min-h-0 overflow-auto">
            <table className="w-full border-collapse text-left">
              <thead className="sticky top-0 z-20">
                <tr>
                  <th className="sticky left-0 z-30 bg-[var(--app-surface-subtle)] py-2.5 px-3.5 border-b border-r border-[var(--app-border)] min-w-[200px] whitespace-nowrap">
                    技术组 / 医工工程师
                  </th>
                  {matrixDates.map(dateISO => {
                    const dow = getWeekdayOfISO(dateISO);
                    const cal = getChinaCalendarDayInfo(dateISO);
                    const isWeekend = cal.dayKind === 'weekend';
                    const isToday = dateISO === todayISO;
                    return (
                      <th
                        key={dateISO}
                        className={`py-2 px-2 text-center border-b border-r border-[var(--app-border-subtle)] min-w-[82px] whitespace-nowrap ${
                          isToday
                            ? 'bg-[var(--app-accent-soft)] text-[var(--app-accent)]'
                            : cal.isStatutoryHoliday
                            ? 'bg-[#FF3B30]/[0.09] text-[#D70015] dark:text-[#FF6961]'
                            : cal.isAdjustedWorkday
                            ? 'bg-[#4F46E5]/[0.08] text-[#4338CA] dark:text-[#818CF8]'
                            : isWeekend
                            ? 'bg-[var(--app-surface-subtle)] text-[#B45309] dark:text-[#FBBF24]'
                            : 'bg-[var(--app-surface-subtle)] text-[var(--app-text-secondary)]'
                        }`}
                        title={
                          cal.isStatutoryHoliday
                            ? `${dateISO} 国家法定节假日：${cal.holidayName}`
                            : cal.isAdjustedWorkday
                            ? `${dateISO} 法定调休补班日（${cal.holidayName}调休，按工作日排班）`
                            : `${dateISO} ${WEEKDAY_LABELS[dow]}`
                        }
                      >
                        <div className="font-mono tabular-nums text-xs font-semibold">
                          {dateISO.slice(5)}
                        </div>
                        <div className="text-[0.6875rem] font-normal opacity-90">
                          {cal.shortTag
                            ? cal.shortTag
                            : isToday
                            ? '今日'
                            : WEEKDAY_LABELS[dow]}
                        </div>
                      </th>
                    );
                  })}
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--app-border-subtle)]">
                {filteredEngineers.map((eng, idx) => {
                  const prevGroup = idx > 0 ? filteredEngineers[idx - 1].group : null;
                  const showGroupHeader = prevGroup !== eng.group;
                  const activeCount = activeWoCountByEngineer[eng.id] || 0;

                  return (
                    <React.Fragment key={eng.id}>
                      {showGroupHeader && (
                        <tr className="bg-[var(--app-surface-subtle)]/70">
                          <td
                            colSpan={matrixDates.length + 1}
                            className="sticky left-0 py-1.5 px-3.5 text-xs font-semibold text-[var(--app-text-secondary)] border-y border-[var(--app-border-subtle)]"
                          >
                            <span>{eng.group}</span>
                            <span className="text-[var(--app-text-muted)] font-normal ml-2">
                              · {GROUP_DEFAULT_AREA[eng.group]} · 今日在岗 {groupTodayCounts[eng.group]?.onDuty}/
                              {groupTodayCounts[eng.group]?.total} 人
                            </span>
                          </td>
                        </tr>
                      )}
                      <tr className="hover:bg-[var(--app-surface-hover)] transition-colors">
                        <td className="sticky left-0 z-10 bg-[var(--app-surface)] py-2.5 px-3.5 border-r border-[var(--app-border)]">
                          <div className="flex items-center justify-between gap-2">
                            <button
                              type="button"
                              onClick={() => {
                                setSelectedEngineerId(eng.id);
                                setSubTab('personal_view');
                              }}
                              className="text-left group cursor-pointer min-w-0"
                              title="切换至该工程师个人排班视角"
                            >
                              <div className="font-semibold text-[var(--app-text)] group-hover:text-[var(--app-accent)] transition-colors flex items-center gap-1.5">
                                <span>{eng.name}</span>
                                <span className="text-[0.6875rem] font-mono text-[var(--app-text-muted)] font-normal">
                                  {eng.employeeNo}
                                </span>
                              </div>
                              <div className="text-[0.6875rem] text-[var(--app-text-muted)] truncate mt-0.5">
                                {eng.title} · 在办{' '}
                                <span className={activeCount > 0 ? 'text-[var(--app-accent)] font-semibold font-mono' : 'font-mono'}>
                                  {activeCount}
                                </span>{' '}
                                单
                              </div>
                            </button>
                          </div>
                        </td>
                        {matrixDates.map(dateISO => {
                          const entry = shiftLookup.get(`${eng.id}__${dateISO}`);
                          const shiftCode: DutyShiftTypeCode = entry?.shiftType || 'rest';
                          const meta = SHIFT_TYPE_META[shiftCode];
                          const isToday = dateISO === todayISO;
                          const woCount = entry?.linkedWorkOrderIds?.length || 0;

                          return (
                            <td
                              key={dateISO}
                              onClick={() => openEditCellModal(eng, dateISO)}
                              className={`p-1.5 text-center border-r border-[var(--app-border-subtle)] cursor-pointer transition-colors hover:ring-1 hover:ring-inset hover:ring-[var(--app-accent)]/50 ${
                                meta.cellSurfaceClass
                              } ${isToday ? 'ring-1 ring-inset ring-[var(--app-accent)]/35' : ''}`}
                              title={`${eng.name} · ${dateISO} · ${meta.label}${entry?.pmTaskTitle ? ` (${entry.pmTaskTitle})` : ''} · ${entry?.dutyArea || ''}`}
                            >
                              <div className={`text-xs font-semibold leading-tight ${meta.textColorClass}`}>
                                {meta.shortLabel}
                              </div>
                              {entry?.pmTaskTitle ? (
                                <div className="text-[0.6875rem] text-[var(--app-text-secondary)] truncate max-w-[74px] mx-auto mt-0.5">
                                  {entry.pmTaskTitle}
                                </div>
                              ) : (
                                <div className="text-[0.6875rem] text-[var(--app-text-muted)] truncate max-w-[74px] mx-auto mt-0.5">
                                  {shiftCode === 'rest' ? '—' : meta.timeRange.split('-')[0]}
                                </div>
                              )}
                              {woCount > 0 && (
                                <div className="text-[0.6875rem] font-mono tabular-nums text-[var(--app-accent)] font-semibold mt-0.5">
                                  {woCount}派单
                                </div>
                              )}
                            </td>
                          );
                        })}
                      </tr>
                    </React.Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* ==================== 视角 2: 医工工程师个人视角 ==================== */}
      {subTab === 'personal_view' && (
        <div className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-12 gap-3 overflow-hidden">
          {/* 左侧 8 列：工程师切换 + 个人月度排班日历 */}
          <div className="lg:col-span-8 bg-[var(--app-surface)] rounded-2xl border border-[var(--app-border)] flex flex-col overflow-hidden min-h-0">
            <div className="px-4 py-3 border-b border-[var(--app-border)] shrink-0 flex flex-wrap items-center justify-between gap-2.5">
              <div className="flex items-center gap-2.5 flex-wrap">
                <select
                  value={selectedEngineer.id}
                  onChange={e => setSelectedEngineerId(e.target.value)}
                  className="text-sm font-semibold px-3 py-1.5 rounded-lg border border-[var(--app-border)] bg-[var(--app-surface)] text-[var(--app-text)] cursor-pointer"
                >
                  {engineers.map(eng => (
                    <option key={eng.id} value={eng.id}>
                      {eng.name} ({eng.group})
                    </option>
                  ))}
                </select>
                <div className="text-xs text-[var(--app-text-secondary)] flex items-center gap-1.5">
                  <span>{selectedEngineer.title}</span>
                  <span>·</span>
                  <span className="font-mono tabular-nums">{selectedEngineer.phone}</span>
                  <span>·</span>
                  <span className={selectedEngineerTodaySnap?.isOnDuty ? 'text-[#047857] dark:text-[#34D399] font-semibold' : 'text-[var(--app-text-muted)]'}>
                    今日：{selectedEngineerTodaySnap?.label || '未排班'}
                  </span>
                </div>
              </div>

              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => openPrintExportModal('personal_monthly')}
                  className="px-2.5 py-1 text-xs font-medium text-[var(--app-text)] bg-[var(--app-surface)] hover:bg-[var(--app-surface-subtle)] border border-[var(--app-border)] rounded-lg transition inline-flex items-center gap-1 cursor-pointer whitespace-nowrap mr-1"
                  title="打印或导出当前工程师个人月度排班表 PDF"
                >
                  <Printer className="w-3.5 h-3.5" />
                  <span>打印 / PDF</span>
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setPersonalMonthDate(
                      new Date(personalMonthDate.getFullYear(), personalMonthDate.getMonth() - 1, 1)
                    )
                  }
                  className="p-1.5 rounded-lg border border-[var(--app-border)] text-[var(--app-text-secondary)] hover:text-[var(--app-text)] cursor-pointer"
                >
                  <ChevronLeft className="w-3.5 h-3.5" />
                </button>
                <span className="px-2.5 py-1 text-xs font-semibold font-mono tabular-nums text-[var(--app-text)]">
                  {personalMonthDate.getFullYear()}年{String(personalMonthDate.getMonth() + 1).padStart(2, '0')}月
                </span>
                <button
                  type="button"
                  onClick={() =>
                    setPersonalMonthDate(
                      new Date(personalMonthDate.getFullYear(), personalMonthDate.getMonth() + 1, 1)
                    )
                  }
                  className="p-1.5 rounded-lg border border-[var(--app-border)] text-[var(--app-text-secondary)] hover:text-[var(--app-text)] cursor-pointer"
                >
                  <ChevronRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>

            {/* 个人当月工时与班次统计条 */}
            <div className="px-4 py-2 border-b border-[var(--app-border-subtle)] bg-[var(--app-surface-subtle)]/50 shrink-0 flex flex-wrap items-center gap-x-5 gap-y-1 text-xs font-mono tabular-nums">
              <span className="text-[var(--app-text)] font-semibold">本月排班工时 {personalMonthStats.totalHours}h</span>
              <span className="text-[#0066CC] dark:text-[#60A5FA]">白班 {personalMonthStats.dayCount} 天</span>
              <span className="text-[#B45309] dark:text-[#FBBF24]">夜/假主值 {personalMonthStats.oncallCount} 班</span>
              <span className="text-[#047857] dark:text-[#34D399]">定期维保 {personalMonthStats.pmCount} 班</span>
              <span className="text-[#6D28D9] dark:text-[#A78BFA]">二线备班 {personalMonthStats.backupCount} 班</span>
              <span className="text-[var(--app-text-muted)]">轮休 {personalMonthStats.restCount} 天</span>
            </div>

            {/* 周一至周日表头（固定） */}
            <div className="grid grid-cols-7 border-b border-[var(--app-border)] bg-[var(--app-surface-subtle)] shrink-0">
              {['周一', '周二', '周三', '周四', '周五', '周六', '周日'].map((wd, i) => (
                <div
                  key={wd}
                  className={`py-2 text-center text-xs font-semibold ${
                    i >= 5 ? 'text-[#B45309] dark:text-[#FBBF24]' : 'text-[var(--app-text-secondary)]'
                  }`}
                >
                  {wd}
                </div>
              ))}
            </div>

            {/* 个人月历主体（内部滚动） */}
            <div className="flex-1 min-h-0 overflow-y-auto grid grid-cols-7 auto-rows-fr">
              {personalCalendarCells.map((cell, idx) => {
                if (!cell.dateISO) {
                  return (
                    <div
                      key={`blank-${idx}`}
                      className="min-h-[82px] border-r border-b border-[var(--app-border-subtle)] bg-[var(--app-surface-subtle)]/25"
                    />
                  );
                }
                const entry = shiftLookup.get(`${selectedEngineer.id}__${cell.dateISO}`);
                const shiftCode: DutyShiftTypeCode = entry?.shiftType || 'rest';
                const meta = SHIFT_TYPE_META[shiftCode];
                const isToday = cell.dateISO === todayISO;
                const linkedCount = entry?.linkedWorkOrderIds?.length || 0;
                const cal = getChinaCalendarDayInfo(cell.dateISO);

                return (
                  <button
                    key={cell.dateISO}
                    type="button"
                    onClick={() => openEditCellModal(selectedEngineer, cell.dateISO!)}
                    className={`min-h-[82px] p-2 text-left border-r border-b border-[var(--app-border-subtle)] flex flex-col justify-between transition cursor-pointer hover:bg-[var(--app-surface-hover)] ${
                      meta.cellSurfaceClass
                    } ${isToday ? 'ring-1.5 ring-inset ring-[var(--app-accent)]' : ''}`}
                  >
                    <div className="flex items-center justify-between w-full gap-1">
                      <span
                        className={`text-xs font-mono tabular-nums font-semibold flex items-center gap-1 ${
                          isToday
                            ? 'text-[var(--app-accent)]'
                            : cal.isStatutoryHoliday
                            ? 'text-[#D70015] dark:text-[#FF6961]'
                            : 'text-[var(--app-text)]'
                        }`}
                      >
                        <span>{Number(cell.dateISO.slice(8))}</span>
                        {cal.shortTag ? (
                          <span
                            className={`font-sans text-[0.625rem] font-semibold ${
                              cal.isStatutoryHoliday
                                ? 'text-[#D70015] dark:text-[#FF6961]'
                                : 'text-[#4338CA] dark:text-[#818CF8]'
                            }`}
                          >
                            {cal.shortTag}
                          </span>
                        ) : (
                          isToday && <span className="font-sans text-[0.6875rem]">今</span>
                        )}
                      </span>
                      <span className={`text-[0.6875rem] font-semibold shrink-0 ${meta.textColorClass}`}>
                        {meta.label}
                      </span>
                    </div>

                    <div className="mt-1 space-y-0.5 min-w-0">
                      <div className="text-[0.6875rem] text-[var(--app-text-secondary)] truncate">
                        {entry?.pmTaskTitle || entry?.dutyArea || meta.timeRange}
                      </div>
                      {linkedCount > 0 && (
                        <div className="text-[0.6875rem] font-mono tabular-nums font-semibold text-[var(--app-accent)]">
                          关联 {linkedCount} 张派工单
                        </div>
                      )}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* 右侧 4 列：个人在办派工单 & 即将到来的定期维保班次 */}
          <div className="lg:col-span-4 flex flex-col gap-3 min-h-0 overflow-hidden">
            {/* 在办派工单联动 */}
            <div className="flex-1 min-h-0 bg-[var(--app-surface)] rounded-2xl border border-[var(--app-border)] flex flex-col overflow-hidden">
              <div className="px-4 py-3 border-b border-[var(--app-border)] shrink-0 flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Wrench className="w-4 h-4 text-[var(--app-accent)]" />
                  <h3 className="text-sm font-semibold text-[var(--app-text)]">
                    当前在办派工单 ({personalActiveWorkOrders.length})
                  </h3>
                </div>
                {onNavigateToDispatchOrder && (
                  <button
                    type="button"
                    onClick={() => onNavigateToDispatchOrder()}
                    className="text-xs text-[var(--app-accent)] hover:underline flex items-center gap-0.5 cursor-pointer"
                  >
                    <span>派工大厅</span>
                    <ArrowUpRight className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
              <div className="flex-1 min-h-0 overflow-y-auto divide-y divide-[var(--app-border-subtle)]">
                {personalActiveWorkOrders.length === 0 ? (
                  <div className="py-10 text-center text-xs text-[var(--app-text-muted)]">
                    {selectedEngineer.name} 当前暂无在办派工单，处于空闲待命状态
                  </div>
                ) : (
                  personalActiveWorkOrders.map(wo => {
                    const pInfo = PRIORITY_TEXT[wo.priority] || PRIORITY_TEXT.P3_STANDARD;
                    return (
                      <div key={wo.id} className="px-4 py-3 hover:bg-[var(--app-surface-hover)] transition-colors">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-mono text-xs font-semibold text-[var(--app-text)]">{wo.id}</span>
                          <span className={`text-xs font-semibold ${pInfo.color}`}>{pInfo.label}</span>
                        </div>
                        <div className="text-xs font-medium text-[var(--app-text)] mt-1 truncate">
                          {wo.equipmentName}
                        </div>
                        <div className="text-xs text-[var(--app-text-muted)] mt-0.5 flex items-center justify-between gap-2">
                          <span className="truncate">{wo.department} · {wo.reportTime}</span>
                          {onNavigateToDispatchOrder && (
                            <button
                              type="button"
                              onClick={() => onNavigateToDispatchOrder(wo.id)}
                              className="text-[var(--app-accent)] font-medium hover:underline shrink-0 cursor-pointer"
                            >
                              处理工单
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            </div>

            {/* 近期定期维保班次 */}
            <div className="flex-1 min-h-0 bg-[var(--app-surface)] rounded-2xl border border-[var(--app-border)] flex flex-col overflow-hidden">
              <div className="px-4 py-3 border-b border-[var(--app-border)] shrink-0 flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Calendar className="w-4 h-4 text-[#047857] dark:text-[#34D399]" />
                  <h3 className="text-sm font-semibold text-[var(--app-text)]">
                    近期定期维保专班 ({personalUpcomingPmShifts.length})
                  </h3>
                </div>
                <button
                  type="button"
                  onClick={() => setSubTab('cyclic_pm')}
                  className="text-xs text-[var(--app-accent)] hover:underline cursor-pointer"
                >
                  管理周期规则
                </button>
              </div>
              <div className="flex-1 min-h-0 overflow-y-auto divide-y divide-[var(--app-border-subtle)]">
                {personalUpcomingPmShifts.length === 0 ? (
                  <div className="py-10 text-center text-xs text-[var(--app-text-muted)]">
                    近期暂未排定定期维保专班，可在「定期维保周期」中配置
                  </div>
                ) : (
                  personalUpcomingPmShifts.map(sh => {
                    const hasWo = (sh.linkedWorkOrderIds?.length || 0) > 0;
                    const pmConflict = evaluateSingleDatePmConflict(
                      sh.engineerId,
                      sh.date,
                      shifts.filter(s => s.id !== sh.id),
                      workOrders,
                      engineers,
                      sh.pmRuleId
                    );
                    return (
                      <div key={sh.id} className="px-4 py-3 hover:bg-[var(--app-surface-hover)] space-y-1.5">
                        <div className="flex items-center justify-between gap-2">
                          <div className="min-w-0">
                            <div className="text-xs font-semibold text-[var(--app-text)] truncate">
                              {sh.pmTaskTitle || '定期预防性维护专班'}
                            </div>
                            <div className="text-xs text-[var(--app-text-muted)] font-mono tabular-nums mt-0.5">
                              {sh.date} ({WEEKDAY_LABELS[getWeekdayOfISO(sh.date)]}) · {sh.dutyArea}
                            </div>
                          </div>
                          {hasWo ? (
                            <button
                              type="button"
                              onClick={() => onNavigateToDispatchOrder?.(sh.linkedWorkOrderIds?.[0])}
                              className="text-xs text-[#047857] dark:text-[#34D399] font-medium hover:underline shrink-0 cursor-pointer"
                            >
                              已派单
                            </button>
                          ) : (
                            <button
                              type="button"
                              onClick={() => handleCreatePmOrderFromShift(sh)}
                              className="px-2.5 py-1 text-xs font-medium text-[var(--app-accent)] bg-[var(--app-accent-soft)] hover:opacity-90 rounded-lg transition shrink-0 cursor-pointer whitespace-nowrap"
                            >
                              生成派工单
                            </button>
                          )}
                        </div>
                        {pmConflict.hasConflict && (
                          <div className="rounded-lg border border-[#FF3B30]/35 bg-[#FF3B30]/[0.07] px-2.5 py-1.5 text-[0.6875rem] text-[#D70015] dark:text-[#FF6961] leading-snug">
                            <div className="font-semibold inline-flex items-center gap-1">
                              <AlertTriangle className="w-3 h-3 shrink-0" />
                              <span>冲突预警：{pmConflict.alerts[0].title}</span>
                            </div>
                            {pmConflict.recommendedAlternatives[0] && (
                              <div className="mt-0.5 opacity-90">
                                派工建议：可协调 {pmConflict.recommendedAlternatives[0].engineer.name}（
                                {pmConflict.recommendedAlternatives[0].reason}）协助分担
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ==================== 视角 3: 定期维保周期班次管理 ==================== */}
      {subTab === 'cyclic_pm' && (
        <div className="flex-1 min-h-0 bg-[var(--app-surface)] rounded-2xl border border-[var(--app-border)] flex flex-col overflow-hidden">
          <div className="px-4 py-3 border-b border-[var(--app-border)] shrink-0 flex flex-wrap items-center justify-between gap-2.5">
            <div className="min-w-0">
              <div className="text-sm font-semibold text-[var(--app-text)]">
                定期维保周期班次规则库
              </div>
              <div className="text-xs text-[var(--app-text-muted)] mt-0.5">
                按周/双周/月快速定义预防性维护(PM)、层流压差巡测与大型设备校准专班，一键落盘至排班日历并自动下发 PM 派工单
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0 flex-wrap">
              <button
                type="button"
                onClick={() => handleMaterializePmRulesForMonth()}
                className="px-3 py-1.5 text-xs font-medium text-[#047857] dark:text-[#34D399] bg-[#059669]/[0.10] border border-[#059669]/25 hover:opacity-90 rounded-lg transition flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>一键落盘本月维保班次</span>
              </button>
              {allowManageRoster && (
                <button
                  type="button"
                  onClick={() => setIsAddRuleOpen(true)}
                  className="px-3.5 py-1.5 text-xs font-semibold text-white bg-[var(--app-accent-solid)] hover:opacity-92 rounded-lg transition flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>新建周期维保班次</span>
                </button>
              )}
            </div>
          </div>

          {activeConflictingRuleCount > 0 && (
            <div className="px-4 py-2 border-b border-[#FF3B30]/25 bg-[#FF3B30]/[0.07] shrink-0 flex flex-wrap items-center justify-between gap-2 text-xs text-[#D70015] dark:text-[#FF6961]">
              <div className="flex items-center gap-2 font-medium">
                <AlertTriangle className="w-4 h-4 shrink-0" />
                <span>
                  冲突预警：当前有 <strong className="font-mono tabular-nums">{activeConflictingRuleCount}</strong> 条启用中的定期维保规则在{' '}
                  <span className="font-mono tabular-nums">{anchorMonthInfo.monthKey}</span> 存在既有排班时间重叠或工单工作量超负荷风险，请依据下方派工建议一键调整责任工程师。
                </span>
              </div>
            </div>
          )}

          <div className="flex-1 min-h-0 overflow-auto">
            <table className="w-full text-left border-collapse">
              <thead className="sticky top-0 z-10 bg-[var(--app-surface-subtle)]">
                <tr>
                  <th className="py-2.5 px-4 whitespace-nowrap">周期维保任务 / 作业范围</th>
                  <th className="py-2.5 px-4 whitespace-nowrap">责任技术组与工程师</th>
                  <th className="py-2.5 px-4 whitespace-nowrap">目标科室</th>
                  <th className="py-2.5 px-4 whitespace-nowrap">循环周期</th>
                  <th className="py-2.5 px-4 whitespace-nowrap">派工联动策略</th>
                  <th className="py-2.5 px-4 whitespace-nowrap">冲突检测与派工建议</th>
                  <th className="py-2.5 px-4 whitespace-nowrap">状态</th>
                  <th className="py-2.5 px-4 text-right whitespace-nowrap">操作</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--app-border-subtle)]">
                {pagedPmRules.map(rule => {
                  const report = pmRuleConflictMap[rule.id];
                  const topAlt = report?.recommendedAlternatives[0];
                  return (
                    <tr key={rule.id} className="hover:bg-[var(--app-surface-hover)] transition-colors">
                      <td className="py-3 px-4 max-w-[260px]">
                        <div className="font-semibold text-[var(--app-text)]">{rule.name}</div>
                        <div className="text-xs text-[var(--app-text-muted)] mt-0.5 line-clamp-1" title={rule.equipmentScope}>
                          {rule.equipmentScope}
                        </div>
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap">
                        <div className="font-medium text-[var(--app-text)]">{rule.engineerName}</div>
                        <div className="text-xs text-[var(--app-text-muted)]">{rule.group}</div>
                      </td>
                      <td className="py-3 px-4 text-[var(--app-text-secondary)]">
                        {rule.targetDepartment}
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap">
                        <div className="font-semibold text-[var(--app-accent)]">
                          {formatCyclicRuleCadence(rule)}
                        </div>
                        <div className="text-xs text-[var(--app-text-muted)]">
                          {FREQUENCY_LABELS[rule.frequency]}
                        </div>
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap">
                        <span className={rule.autoCreateWorkOrder ? 'text-[#047857] dark:text-[#34D399] font-medium' : 'text-[var(--app-text-muted)]'}>
                          {rule.autoCreateWorkOrder ? '排班同步生成 PM 派工单' : '仅排入维保班次日历'}
                        </span>
                        {rule.lastGeneratedMonth && (
                          <div className="text-[0.6875rem] font-mono text-[var(--app-text-muted)]">
                            最近落盘：{rule.lastGeneratedMonth}
                          </div>
                        )}
                      </td>
                      <td className="py-3 px-4 min-w-[250px] max-w-[310px]">
                        {report?.hasConflict ? (
                          <div className="rounded-lg border border-[#FF3B30]/35 bg-[#FF3B30]/[0.07] px-2.5 py-2 text-xs text-[#D70015] dark:text-[#FF6961] space-y-1">
                            <div className="font-semibold flex items-center gap-1">
                              <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                              <span>
                                时间/负荷冲突预警 ({report.alerts.length}项)
                              </span>
                            </div>
                            <div className="text-[0.6875rem] leading-snug space-y-0.5">
                              {report.alerts.slice(0, 2).map(a => (
                                <div key={a.id} className="truncate" title={`${a.title}：${a.detail}`}>
                                  · {a.title}
                                </div>
                              ))}
                              {report.alerts.length > 2 && (
                                <div className="opacity-80">
                                  · 另有 {report.alerts.length - 2} 项冲突，建议调整执行人
                                </div>
                              )}
                            </div>
                            {topAlt && (
                              <div className="pt-1 border-t border-[#FF3B30]/20 flex items-center justify-between gap-2 text-[0.6875rem]">
                                <span className="truncate" title={`派工建议：改派 ${topAlt.engineer.name}（${topAlt.reason}）`}>
                                  建议改派 <strong>{topAlt.engineer.name}</strong> ({topAlt.reason})
                                </span>
                                {allowManageRoster && (
                                  <button
                                    type="button"
                                    onClick={() => handleReassignRuleEngineer(rule.id, topAlt.engineer)}
                                    className="px-2 py-0.5 rounded bg-[#D70015] hover:bg-[#B80012] text-white font-semibold shrink-0 cursor-pointer transition"
                                  >
                                    一键改派
                                  </button>
                                )}
                              </div>
                            )}
                          </div>
                        ) : (
                          <div className="text-xs">
                            <div className="text-[#047857] dark:text-[#34D399] font-medium">
                              无排班与负荷冲突
                            </div>
                            <div className="text-[0.6875rem] text-[var(--app-text-muted)] font-mono tabular-nums mt-0.5">
                              {anchorMonthInfo.monthKey} 可正常落盘 · 在办 {report?.activeWorkOrderCount || 0} 单
                            </div>
                          </div>
                        )}
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap">
                        <span className={rule.active ? 'text-[#047857] dark:text-[#34D399] font-semibold' : 'text-[var(--app-text-muted)]'}>
                          {rule.active ? '启用中' : '已暂停'}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-2.5">
                          <button
                            type="button"
                            onClick={() => handleMaterializePmRulesForMonth(rule)}
                            className="text-xs font-medium text-[var(--app-accent)] hover:underline cursor-pointer"
                          >
                            落盘本月
                          </button>
                          {allowManageRoster && (
                            <>
                              <button
                                type="button"
                                onClick={() => handleToggleRuleActive(rule.id)}
                                className="text-xs text-[var(--app-text-secondary)] hover:text-[var(--app-text)] cursor-pointer"
                              >
                                {rule.active ? '暂停' : '启用'}
                              </button>
                              <button
                                type="button"
                                onClick={() => handleDeleteRule(rule.id)}
                                className="text-[var(--app-text-muted)] hover:text-[#D70015] transition cursor-pointer"
                                title="删除规则"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          <div className="shrink-0 border-t border-[var(--app-border)] px-4 py-2 bg-[var(--app-surface)]">
            <Pagination
              currentPage={pmPage}
              totalPages={pmTotalPages}
              totalItems={pmRules.length}
              pageSize={PAGE_SIZE}
              onPageChange={setPmPage}
            />
          </div>
        </div>
      )}

      {/* ==================== 视角 4: 派工单智能联动与 24H 交接班 ==================== */}
      {subTab === 'dispatch_sync' && (
        <div className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-12 gap-3 overflow-hidden">
          {/* 左 7 列：待派工单 × 今日当班工程师实时联动 */}
          <div className="lg:col-span-7 bg-[var(--app-surface)] rounded-2xl border border-[var(--app-border)] flex flex-col overflow-hidden min-h-0">
            <div className="px-4 py-3 border-b border-[var(--app-border)] shrink-0 flex items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-semibold text-[var(--app-text)]">
                  待派工单 × 今日排班智能匹配 ({pendingDispatchOrders.length})
                </h3>
                <p className="text-xs text-[var(--app-text-muted)] mt-0.5">
                  自动匹配对口专业组且今日在岗工程师，过滤休班人员，一键直派并反向写入今日排班履历
                </p>
              </div>
              {onNavigateToDispatchOrder && (
                <button
                  type="button"
                  onClick={() => onNavigateToDispatchOrder()}
                  className="px-3 py-1.5 text-xs font-medium text-[var(--app-text)] bg-[var(--app-surface-subtle)] hover:bg-[var(--app-surface-hover)] border border-[var(--app-border)] rounded-lg transition flex items-center gap-1 cursor-pointer whitespace-nowrap"
                >
                  <span>打开智能派工调度</span>
                  <ArrowUpRight className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            <div className="flex-1 min-h-0 overflow-auto">
              {pendingDispatchOrders.length === 0 ? (
                <div className="py-16 text-center px-6">
                  <CheckCircle2 className="w-8 h-8 text-[#047857] dark:text-[#34D399] mx-auto opacity-80" />
                  <div className="text-sm font-semibold text-[var(--app-text)] mt-2">
                    当前无积压待派工单
                  </div>
                  <div className="text-xs text-[var(--app-text-muted)] mt-1">
                    所有报修与定期维保工单均已按排班分派落实，您可在「定期维保周期」批量下发本月 PM 派工单
                  </div>
                </div>
              ) : (
                <table className="w-full text-left border-collapse">
                  <thead className="sticky top-0 z-10 bg-[var(--app-surface-subtle)]">
                    <tr>
                      <th className="py-2.5 px-3.5 whitespace-nowrap">工单 / 报修设备</th>
                      <th className="py-2.5 px-3.5 whitespace-nowrap">对口组与优先级</th>
                      <th className="py-2.5 px-3.5 whitespace-nowrap">排班推荐与派工建议</th>
                      <th className="py-2.5 px-3.5 text-right whitespace-nowrap">操作</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--app-border-subtle)]">
                    {pendingDispatchOrders.map(order => {
                      const rec = getBestOnDutyEngineerForOrder(order);
                      const chosenId = overrideAssigneeByOrder[order.id] || rec.engineer.id;
                      const chosenEng = engineers.find(e => e.id === chosenId) || rec.engineer;
                      const pInfo = PRIORITY_TEXT[order.priority] || PRIORITY_TEXT.P3_STANDARD;
                      const dispatchConflict = evaluateSingleDatePmConflict(
                        chosenId,
                        todayISO,
                        shifts,
                        workOrders.filter(w => w.id !== order.id),
                        engineers
                      );
                      const altEng = dispatchConflict.recommendedAlternatives[0];

                      return (
                        <tr key={order.id} className="hover:bg-[var(--app-surface-hover)] transition-colors">
                          <td className="py-3 px-3.5 max-w-[240px]">
                            <div className="font-mono text-xs font-semibold text-[var(--app-text)]">
                              {order.id}
                            </div>
                            <div className="text-xs font-medium text-[var(--app-text)] truncate mt-0.5">
                              {order.equipmentName}
                            </div>
                            <div className="text-[0.6875rem] text-[var(--app-text-muted)] truncate">
                              {order.department} · {order.reportTime}
                            </div>
                          </td>
                          <td className="py-3 px-3.5 whitespace-nowrap">
                            <div className={`text-xs font-semibold ${pInfo.color}`}>{pInfo.label}</div>
                            <div className="text-[0.6875rem] text-[var(--app-text-muted)] mt-0.5">
                              {order.biomedicalGroup}
                            </div>
                          </td>
                          <td className="py-3 px-3.5 min-w-[230px]">
                            <select
                              value={chosenId}
                              onChange={e =>
                                setOverrideAssigneeByOrder(prev => ({ ...prev, [order.id]: e.target.value }))
                              }
                              className="text-xs px-2 py-1 rounded-lg border border-[var(--app-border)] bg-[var(--app-surface)] text-[var(--app-text)] w-full max-w-[210px]"
                            >
                              {engineers.map(eng => {
                                const s = getEngineerDutySnapshot(eng.id, todayISO, shifts);
                                const shiftTag = s ? s.shortLabel : '白班';
                                return (
                                  <option key={eng.id} value={eng.id}>
                                    {eng.name} · [{shiftTag}] · 在办{activeWoCountByEngineer[eng.id] || 0}单
                                  </option>
                                );
                              })}
                            </select>
                            <div className="text-[0.6875rem] mt-1.5">
                              {dispatchConflict.hasConflict ? (
                                <div className="rounded-lg border border-[#FF3B30]/35 bg-[#FF3B30]/[0.07] px-2.5 py-1.5 text-[#D70015] dark:text-[#FF6961] space-y-1">
                                  <div className="font-semibold flex items-start gap-1 leading-snug">
                                    <AlertTriangle className="w-3 h-3 shrink-0 mt-0.5" />
                                    <span>
                                      冲突预警：{dispatchConflict.alerts[0].title}
                                      {dispatchConflict.alerts.length > 1
                                        ? `（共 ${dispatchConflict.alerts.length} 项）`
                                        : ''}
                                    </span>
                                  </div>
                                  {altEng && (
                                    <div className="flex items-center justify-between gap-2 pt-0.5 border-t border-[#FF3B30]/20">
                                      <span className="truncate">
                                        建议改派 <strong>{altEng.engineer.name}</strong>（{altEng.reason}）
                                      </span>
                                      <button
                                        type="button"
                                        onClick={() =>
                                          setOverrideAssigneeByOrder(prev => ({
                                            ...prev,
                                            [order.id]: altEng.engineer.id
                                          }))
                                        }
                                        className="font-semibold underline shrink-0 cursor-pointer hover:opacity-80"
                                      >
                                        采用建议
                                      </button>
                                    </div>
                                  )}
                                </div>
                              ) : (
                                <span className="text-[var(--app-text-muted)]">
                                  {chosenId === rec.engineer.id
                                    ? rec.reason
                                    : `${chosenEng.name} · 今日排班与工单负荷无冲突`}
                                </span>
                              )}
                            </div>
                          </td>
                          <td className="py-3 px-3.5 text-right whitespace-nowrap">
                            <div className="inline-flex items-center gap-2">
                              {allowManageRoster && (
                                <button
                                  type="button"
                                  onClick={() => handleQuickDispatchByRoster(order)}
                                  className="px-2.5 py-1.5 text-xs font-semibold text-white bg-[var(--app-accent-solid)] hover:opacity-92 rounded-lg transition cursor-pointer"
                                >
                                  按排班派单
                                </button>
                              )}
                              {onNavigateToDispatchOrder && (
                                <button
                                  type="button"
                                  onClick={() => onNavigateToDispatchOrder(order.id)}
                                  className="text-xs text-[var(--app-text-secondary)] hover:text-[var(--app-accent)] cursor-pointer"
                                >
                                  详情
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              )}
            </div>
          </div>

          {/* 右 5 列：24H 值班交接班记录（三甲应急留痕） */}
          <div className="lg:col-span-5 bg-[var(--app-surface)] rounded-2xl border border-[var(--app-border)] flex flex-col overflow-hidden min-h-0">
            <div className="px-4 py-3 border-b border-[var(--app-border)] shrink-0 flex items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-semibold text-[var(--app-text)]">
                  24H 值班交接班台账 ({handovers.length})
                </h3>
                <p className="text-xs text-[var(--app-text-muted)] mt-0.5">
                  未结工单、应急设备库备机状态与高风险隐患交接存证
                </p>
              </div>
              <button
                type="button"
                onClick={() => setIsAddHandoverOpen(true)}
                className="px-3 py-1.5 text-xs font-semibold text-white bg-[var(--app-accent-solid)] hover:opacity-92 rounded-lg transition flex items-center gap-1 cursor-pointer whitespace-nowrap"
              >
                <ClipboardCheck className="w-3.5 h-3.5" />
                <span>发起交接班</span>
              </button>
            </div>

            <div className="flex-1 min-h-0 overflow-y-auto divide-y divide-[var(--app-border-subtle)]">
              {handovers.map(ho => (
                <div key={ho.id} className="p-4 space-y-1.5 hover:bg-[var(--app-surface-hover)] transition-colors">
                  <div className="flex items-center justify-between gap-2">
                    <div className="text-xs font-semibold text-[var(--app-text)]">{ho.shiftLabel}</div>
                    <span
                      className={`text-xs font-semibold ${
                        ho.status === 'confirmed'
                          ? 'text-[#047857] dark:text-[#34D399]'
                          : 'text-[#B45309] dark:text-[#FBBF24]'
                      }`}
                    >
                      {ho.status === 'confirmed' ? '已确认接班' : '待接班确认'}
                    </span>
                  </div>
                  <div className="text-xs text-[var(--app-text-secondary)] flex items-center gap-2 flex-wrap">
                    <span>
                      交班：<strong>{ho.outgoingEngineerName}</strong> → 接班：<strong>{ho.incomingEngineerName}</strong>
                    </span>
                    <span className="text-[var(--app-text-muted)] font-mono tabular-nums">
                      · {ho.handoverTime}
                    </span>
                  </div>
                  <div className="text-xs text-[var(--app-text-secondary)] leading-relaxed">
                    <span className="text-[var(--app-text-muted)]">工单交接：</span>
                    {ho.linkedOrderSummary}
                  </div>
                  <div className="text-xs text-[var(--app-text-secondary)] leading-relaxed">
                    <span className="text-[var(--app-text-muted)]">应急备机：</span>
                    {ho.emergencyEquipmentNote}
                  </div>
                  <div className="text-xs text-[var(--app-text-secondary)] leading-relaxed">
                    <span className="text-[var(--app-text-muted)]">风险提示：</span>
                    {ho.keyRisks}
                  </div>
                  {ho.status === 'pending_confirm' && (
                    <div className="pt-1.5 flex justify-end">
                      <button
                        type="button"
                        onClick={() => handleConfirmHandover(ho.id)}
                        className="px-3 py-1 text-xs font-semibold text-[#047857] dark:text-[#34D399] bg-[#059669]/[0.10] border border-[#059669]/25 hover:opacity-90 rounded-lg transition cursor-pointer"
                      >
                        确认接班签收
                      </button>
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* ==================== 弹窗 1: 单个班次快编与 PM 派单联动 ==================== */}
      {editingCell && (
        <div className="fixed inset-0 z-50 bg-black/40 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-[var(--app-surface)] border border-[var(--app-border)] rounded-2xl w-full max-w-md shadow-2xl overflow-hidden">
            <div className="px-5 py-3.5 border-b border-[var(--app-border)] flex items-center justify-between">
              <div>
                <h3 className="text-sm font-semibold text-[var(--app-text)]">
                  班次调整 · {editingCell.engineer.name}
                </h3>
                <div className="text-xs text-[var(--app-text-muted)] font-mono tabular-nums mt-0.5">
                  {editingCell.dateISO} ({WEEKDAY_LABELS[getWeekdayOfISO(editingCell.dateISO)]}) · {editingCell.engineer.group}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setEditingCell(null)}
                className="p-1.5 rounded-lg text-[var(--app-text-muted)] hover:text-[var(--app-text)] hover:bg-[var(--app-surface-subtle)] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveShiftCell} className="p-5 space-y-3.5 text-xs">
              <div>
                <label className="block text-[var(--app-text-secondary)] font-medium mb-1.5">选择班次类型</label>
                <div className="grid grid-cols-2 gap-2">
                  {SHIFT_TYPE_ORDER.map(code => {
                    const m = SHIFT_TYPE_META[code];
                    const selected = editShiftType === code;
                    return (
                      <button
                        key={code}
                        type="button"
                        disabled={!allowManageRoster}
                        onClick={() => setEditShiftType(code)}
                        className={`p-2 rounded-xl border text-left transition cursor-pointer ${
                          selected
                            ? 'border-[var(--app-accent)] bg-[var(--app-accent-soft)]'
                            : 'border-[var(--app-border)] hover:bg-[var(--app-surface-subtle)]'
                        }`}
                      >
                        <div className={`font-semibold ${m.textColorClass}`}>{m.label}</div>
                        <div className="text-[0.6875rem] text-[var(--app-text-muted)] mt-0.5">{m.timeRange}</div>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div>
                <label className="block text-[var(--app-text-secondary)] font-medium mb-1">责任片区 / 保障单元</label>
                <input
                  type="text"
                  value={editDutyArea}
                  disabled={!allowManageRoster}
                  onChange={e => setEditDutyArea(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-[var(--app-border)] bg-[var(--app-surface)] text-[var(--app-text)]"
                />
              </div>

              {editShiftType === 'pm_maintenance' && (
                <div className="space-y-2.5">
                  <div>
                    <label className="block text-[var(--app-text-secondary)] font-medium mb-1">定期维保任务名称</label>
                    <input
                      type="text"
                      value={editPmTaskTitle}
                      disabled={!allowManageRoster}
                      onChange={e => setEditPmTaskTitle(e.target.value)}
                      placeholder="如：手术室层流滤网压差与吊塔专检"
                      className="w-full px-3 py-2 rounded-lg border border-[var(--app-border)] bg-[var(--app-surface)] text-[var(--app-text)]"
                    />
                  </div>

                  {/* 定期维保冲突自动比对与派工建议 */}
                  {editingCellPmConflict?.hasConflict ? (
                    <div className="rounded-xl border border-[#FF3B30]/35 bg-[#FF3B30]/[0.07] p-3 space-y-2 text-[#D70015] dark:text-[#FF6961]">
                      <div className="font-semibold flex items-center justify-between gap-2">
                        <span className="inline-flex items-center gap-1.5">
                          <AlertTriangle className="w-4 h-4 shrink-0" />
                          <span>派工建议 · 红色冲突预警 ({editingCellPmConflict.alerts.length}项)</span>
                        </span>
                        <span className="text-[0.6875rem] font-mono tabular-nums opacity-85">
                          在办 {editingCellPmConflict.activeWorkOrderCount} 单
                        </span>
                      </div>
                      <div className="space-y-1 text-[0.6875rem] leading-relaxed">
                        {editingCellPmConflict.alerts.map(a => (
                          <div key={a.id}>
                            <div className="font-semibold">· {a.title}</div>
                            <div className="opacity-85 pl-2">{a.detail}</div>
                          </div>
                        ))}
                      </div>
                      {editingCellPmConflict.recommendedAlternatives.length > 0 && allowManageRoster && (
                        <div className="pt-2 border-t border-[#FF3B30]/20 space-y-1.5">
                          <div className="text-[0.6875rem] font-semibold">
                            无冲突/低负荷改派建议（保留原工程师既有班次）：
                          </div>
                          <div className="flex flex-wrap gap-1.5">
                            {editingCellPmConflict.recommendedAlternatives.map(alt => (
                              <button
                                key={alt.engineer.id}
                                type="button"
                                onClick={() => handleReassignSinglePmShift(alt.engineer)}
                                className="px-2.5 py-1 rounded-lg bg-[#D70015] hover:bg-[#B80012] text-white text-[0.6875rem] font-semibold cursor-pointer transition"
                              >
                                改派给 {alt.engineer.name}（{alt.reason}）
                              </button>
                            ))}
                          </div>
                        </div>
                      )}
                    </div>
                  ) : (
                    <div className="rounded-xl border border-[#059669]/25 bg-[#059669]/[0.06] px-3 py-2 text-[0.6875rem] text-[#047857] dark:text-[#34D399] flex items-center justify-between gap-2">
                      <span className="font-medium inline-flex items-center gap-1.5">
                        <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                        <span>派工建议：{editingCell.engineer.name} 该日排班与工单负荷无冲突</span>
                      </span>
                      <span className="font-mono tabular-nums">
                        在办 {editingCellPmConflict?.activeWorkOrderCount || 0} 单
                      </span>
                    </div>
                  )}
                </div>
              )}

              <div>
                <label className="block text-[var(--app-text-secondary)] font-medium mb-1">排班备注 / 调换班说明</label>
                <input
                  type="text"
                  value={editNotes}
                  disabled={!allowManageRoster}
                  onChange={e => setEditNotes(e.target.value)}
                  placeholder="可选：如与张建国临时调换夜班"
                  className="w-full px-3 py-2 rounded-lg border border-[var(--app-border)] bg-[var(--app-surface)] text-[var(--app-text)]"
                />
              </div>

              {editingCell.existing?.linkedWorkOrderIds && editingCell.existing.linkedWorkOrderIds.length > 0 && (
                <div className="pt-2 border-t border-[var(--app-border-subtle)]">
                  <div className="text-[var(--app-text-muted)] mb-1">本班次已关联派工单：</div>
                  <div className="flex flex-wrap gap-2">
                    {editingCell.existing.linkedWorkOrderIds.map(woId => (
                      <button
                        key={woId}
                        type="button"
                        onClick={() => {
                          setEditingCell(null);
                          onNavigateToDispatchOrder?.(woId);
                        }}
                        className="font-mono text-[var(--app-accent)] hover:underline cursor-pointer"
                      >
                        {woId}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              <div className="pt-2 flex items-center justify-between gap-2 border-t border-[var(--app-border-subtle)]">
                {editingCell.existing && editShiftType === 'pm_maintenance' ? (
                  <button
                    type="button"
                    onClick={() => {
                      handleCreatePmOrderFromShift(editingCell.existing!);
                      setEditingCell(null);
                    }}
                    className="px-3 py-1.5 text-xs font-medium text-[#047857] dark:text-[#34D399] bg-[#059669]/[0.10] rounded-lg hover:opacity-90 cursor-pointer"
                  >
                    同步生成 PM 派工单
                  </button>
                ) : (
                  <span className="text-[0.6875rem] text-[var(--app-text-muted)] flex items-center gap-1">
                    <Phone className="w-3 h-3" />
                    <span className="font-mono tabular-nums">{editingCell.engineer.phone}</span>
                  </span>
                )}
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setEditingCell(null)}
                    className="px-3 py-1.5 rounded-lg border border-[var(--app-border)] text-[var(--app-text-secondary)] hover:bg-[var(--app-surface-subtle)] cursor-pointer"
                  >
                    取消
                  </button>
                  {allowManageRoster && (
                    <button
                      type="submit"
                      className="px-4 py-1.5 rounded-lg bg-[var(--app-accent-solid)] text-white font-semibold hover:opacity-92 cursor-pointer"
                    >
                      保存班次
                    </button>
                  )}
                </div>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ==================== 弹窗 2: 新建定期维保周期班次规则 ==================== */}
      {isAddRuleOpen && (
        <div className="fixed inset-0 z-50 bg-black/40 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-[var(--app-surface)] border border-[var(--app-border)] rounded-2xl w-full max-w-lg shadow-2xl overflow-hidden">
            <div className="px-5 py-3.5 border-b border-[var(--app-border)] flex items-center justify-between">
              <h3 className="text-sm font-semibold text-[var(--app-text)]">新建定期维保周期班次规则</h3>
              <button
                type="button"
                onClick={() => setIsAddRuleOpen(false)}
                className="p-1.5 rounded-lg text-[var(--app-text-muted)] hover:text-[var(--app-text)] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleCreateCyclicRule} className="p-5 space-y-3 text-xs max-h-[82vh] overflow-y-auto">
              <div>
                <label className="block text-[var(--app-text-secondary)] font-medium mb-1">任务名称 *</label>
                <input
                  type="text"
                  required
                  value={newRuleName}
                  onChange={e => setNewRuleName(e.target.value)}
                  placeholder="如：血透室透析机水处理周度巡检维保"
                  className="w-full px-3 py-2 rounded-lg border border-[var(--app-border)] bg-[var(--app-surface)] text-[var(--app-text)]"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[var(--app-text-secondary)] font-medium mb-1">责任技术组</label>
                  <select
                    value={newRuleGroup}
                    onChange={e => {
                      const g = e.target.value;
                      setNewRuleGroup(g);
                      const firstInGroup = engineers.find(en => en.group === g);
                      if (firstInGroup) setNewRuleEngineerId(firstInGroup.id);
                    }}
                    className="w-full px-3 py-2 rounded-lg border border-[var(--app-border)] bg-[var(--app-surface)] text-[var(--app-text)]"
                  >
                    {BIOMEDICAL_GROUPS.map(g => (
                      <option key={g} value={g}>{g}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-[var(--app-text-secondary)] font-medium mb-1">主责工程师</label>
                  <select
                    value={newRuleEngineerId}
                    onChange={e => setNewRuleEngineerId(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-[var(--app-border)] bg-[var(--app-surface)] text-[var(--app-text)]"
                  >
                    {engineers.map(en => (
                      <option key={en.id} value={en.id}>
                        {en.name} ({en.group} · 在办{activeWoCountByEngineer[en.id] || 0}单)
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[var(--app-text-secondary)] font-medium mb-1">循环周期</label>
                  <select
                    value={newRuleFreq}
                    onChange={e => setNewRuleFreq(e.target.value as CyclicPmFrequency)}
                    className="w-full px-3 py-2 rounded-lg border border-[var(--app-border)] bg-[var(--app-surface)] text-[var(--app-text)]"
                  >
                    <option value="weekly">每周循环</option>
                    <option value="biweekly">每双周循环</option>
                    <option value="monthly">每月固定日期</option>
                  </select>
                </div>
                <div>
                  <label className="block text-[var(--app-text-secondary)] font-medium mb-1">
                    {newRuleFreq === 'monthly' ? '每月执行日 (1-28)' : '每周执行星期'}
                  </label>
                  {newRuleFreq === 'monthly' ? (
                    <input
                      type="number"
                      min={1}
                      max={28}
                      value={newRuleDom}
                      onChange={e => setNewRuleDom(Number(e.target.value) || 10)}
                      className="w-full px-3 py-2 rounded-lg border border-[var(--app-border)] bg-[var(--app-surface)] text-[var(--app-text)] font-mono"
                    />
                  ) : (
                    <select
                      value={newRuleDow}
                      onChange={e => setNewRuleDow(Number(e.target.value))}
                      className="w-full px-3 py-2 rounded-lg border border-[var(--app-border)] bg-[var(--app-surface)] text-[var(--app-text)]"
                    >
                      {[1, 2, 3, 4, 5, 6].map(d => (
                        <option key={d} value={d}>{WEEKDAY_LABELS[d]}</option>
                      ))}
                    </select>
                  )}
                </div>
              </div>

              {/* 实时排班与工单工作量冲突检测 · 派工建议 */}
              {draftRuleConflictReport && (
                draftRuleConflictReport.hasConflict ? (
                  <div className="rounded-xl border border-[#FF3B30]/35 bg-[#FF3B30]/[0.07] p-3 space-y-2 text-[#D70015] dark:text-[#FF6961]">
                    <div className="font-semibold flex items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-1.5">
                        <AlertTriangle className="w-4 h-4 shrink-0" />
                        <span>
                          派工建议 · 红色冲突预警：{draftRuleConflictReport.engineerName} 存在{' '}
                          {draftRuleConflictReport.alerts.length} 项时间/负荷冲突
                        </span>
                      </span>
                      <span className="text-[0.6875rem] font-mono tabular-nums opacity-85">
                        {anchorMonthInfo.monthKey}
                      </span>
                    </div>
                    <div className="space-y-1 text-[0.6875rem] leading-relaxed">
                      {draftRuleConflictReport.alerts.slice(0, 3).map(a => (
                        <div key={a.id}>
                          <div className="font-semibold">· {a.title}</div>
                          <div className="opacity-85 pl-2">{a.detail}</div>
                        </div>
                      ))}
                      {draftRuleConflictReport.alerts.length > 3 && (
                        <div className="opacity-80 pl-2">
                          另有 {draftRuleConflictReport.alerts.length - 3} 处日期重叠，建议更换执行日或改派人选
                        </div>
                      )}
                    </div>
                    {draftRuleConflictReport.recommendedAlternatives.length > 0 && (
                      <div className="pt-2 border-t border-[#FF3B30]/20 space-y-1.5">
                        <div className="text-[0.6875rem] font-semibold">
                          建议一键改派无冲突/低负荷工程师：
                        </div>
                        <div className="flex flex-wrap gap-1.5">
                          {draftRuleConflictReport.recommendedAlternatives.map(alt => (
                            <button
                              key={alt.engineer.id}
                              type="button"
                              onClick={() => {
                                setNewRuleEngineerId(alt.engineer.id);
                                setNewRuleGroup(alt.engineer.group);
                              }}
                              className="px-2.5 py-1 rounded-lg bg-[#D70015] hover:bg-[#B80012] text-white text-[0.6875rem] font-semibold cursor-pointer transition"
                            >
                              按建议改派 {alt.engineer.name}（{alt.reason}）
                            </button>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="rounded-xl border border-[#059669]/25 bg-[#059669]/[0.06] px-3 py-2 text-[0.6875rem] text-[#047857] dark:text-[#34D399] flex items-center justify-between gap-2">
                    <span className="font-medium inline-flex items-center gap-1.5">
                      <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                      <span>
                        派工建议：{draftRuleConflictReport.engineerName} 在 {anchorMonthInfo.monthKey} 既有排班与工单负荷无冲突，可安心排班
                      </span>
                    </span>
                    <span className="font-mono tabular-nums shrink-0">
                      在办 {draftRuleConflictReport.activeWorkOrderCount} 单
                    </span>
                  </div>
                )
              )}

              <div>
                <label className="block text-[var(--app-text-secondary)] font-medium mb-1">目标服务科室</label>
                <input
                  type="text"
                  value={newRuleDept}
                  onChange={e => setNewRuleDept(e.target.value)}
                  placeholder="如：血液净化中心 / 麻醉手术科"
                  className="w-full px-3 py-2 rounded-lg border border-[var(--app-border)] bg-[var(--app-surface)] text-[var(--app-text)]"
                />
              </div>

              <div>
                <label className="block text-[var(--app-text-secondary)] font-medium mb-1">设备与维保作业范围</label>
                <textarea
                  rows={2}
                  value={newRuleScope}
                  onChange={e => setNewRuleScope(e.target.value)}
                  placeholder="如：电气安全漏电流测试、过滤网压差核验、传感器校准与定标"
                  className="w-full px-3 py-2 rounded-lg border border-[var(--app-border)] bg-[var(--app-surface)] text-[var(--app-text)]"
                />
              </div>

              <label className="flex items-center gap-2 cursor-pointer select-none pt-1">
                <input
                  type="checkbox"
                  checked={newRuleAutoWo}
                  onChange={e => setNewRuleAutoWo(e.target.checked)}
                  className="rounded border-[var(--app-border)]"
                />
                <span className="text-[var(--app-text)] font-medium">
                  落盘本月排班时自动同步生成 PM 派工单至《智能派工调度》
                </span>
              </label>

              <div className="pt-3 border-t border-[var(--app-border-subtle)] flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setIsAddRuleOpen(false)}
                  className="px-3.5 py-1.5 rounded-lg border border-[var(--app-border)] text-[var(--app-text-secondary)] cursor-pointer"
                >
                  取消
                </button>
                <button
                  type="submit"
                  className="px-4 py-1.5 rounded-lg bg-[var(--app-accent-solid)] text-white font-semibold hover:opacity-92 cursor-pointer"
                >
                  保存周期规则
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ==================== 弹窗 3: 发起 24H 值班交接班 ==================== */}
      {isAddHandoverOpen && (
        <div className="fixed inset-0 z-50 bg-black/40 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-[var(--app-surface)] border border-[var(--app-border)] rounded-2xl w-full max-w-lg shadow-2xl overflow-hidden">
            <div className="px-5 py-3.5 border-b border-[var(--app-border)] flex items-center justify-between">
              <h3 className="text-sm font-semibold text-[var(--app-text)]">发起 24H 值班交接班记录</h3>
              <button
                type="button"
                onClick={() => setIsAddHandoverOpen(false)}
                className="p-1.5 rounded-lg text-[var(--app-text-muted)] hover:text-[var(--app-text)] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleCreateHandover} className="p-5 space-y-3 text-xs">
              <div>
                <label className="block text-[var(--app-text-secondary)] font-medium mb-1">交接班次名称</label>
                <input
                  type="text"
                  value={hoShiftLabel}
                  onChange={e => setHoShiftLabel(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-[var(--app-border)] bg-[var(--app-surface)] text-[var(--app-text)]"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[var(--app-text-secondary)] font-medium mb-1">交班工程师</label>
                  <select
                    value={hoOutgoingId}
                    onChange={e => setHoOutgoingId(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-[var(--app-border)] bg-[var(--app-surface)] text-[var(--app-text)]"
                  >
                    {engineers.map(en => (
                      <option key={en.id} value={en.id}>{en.name} ({en.group})</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-[var(--app-text-secondary)] font-medium mb-1">接班工程师</label>
                  <select
                    value={hoIncomingId}
                    onChange={e => setHoIncomingId(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-[var(--app-border)] bg-[var(--app-surface)] text-[var(--app-text)]"
                  >
                    {engineers.map(en => (
                      <option key={en.id} value={en.id}>{en.name} ({en.group})</option>
                    ))}
                  </select>
                </div>
              </div>
              <div>
                <label className="block text-[var(--app-text-secondary)] font-medium mb-1">
                  遗留工单交接说明（当前系统待派 {pendingDispatchOrders.length} 单）
                </label>
                <textarea
                  rows={2}
                  value={hoOrderSummary}
                  onChange={e => setHoOrderSummary(e.target.value)}
                  placeholder="说明当班已闭环与未结急修工单、待配件状态..."
                  className="w-full px-3 py-2 rounded-lg border border-[var(--app-border)] bg-[var(--app-surface)] text-[var(--app-text)]"
                />
              </div>
              <div>
                <label className="block text-[var(--app-text-secondary)] font-medium mb-1">应急设备库备机与在借状态</label>
                <input
                  type="text"
                  value={hoEmergencyNote}
                  onChange={e => setHoEmergencyNote(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-[var(--app-border)] bg-[var(--app-surface)] text-[var(--app-text)]"
                />
              </div>
              <div>
                <label className="block text-[var(--app-text-secondary)] font-medium mb-1">重点风险提示（层流/气水/大型设备）</label>
                <input
                  type="text"
                  value={hoKeyRisks}
                  onChange={e => setHoKeyRisks(e.target.value)}
                  placeholder="如：手术室3间压差偏高、液氧储罐定检临期等"
                  className="w-full px-3 py-2 rounded-lg border border-[var(--app-border)] bg-[var(--app-surface)] text-[var(--app-text)]"
                />
              </div>
              <div className="pt-3 border-t border-[var(--app-border-subtle)] flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setIsAddHandoverOpen(false)}
                  className="px-3.5 py-1.5 rounded-lg border border-[var(--app-border)] text-[var(--app-text-secondary)] cursor-pointer"
                >
                  取消
                </button>
                <button
                  type="submit"
                  className="px-4 py-1.5 rounded-lg bg-[var(--app-accent-solid)] text-white font-semibold hover:opacity-92 cursor-pointer"
                >
                  提交交接记录
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ==================== 弹窗 4: 排班表打印 / PDF / 国家法定假期排班导出中心 ==================== */}
      <DutyRosterPrintExportModal
        isOpen={exportModalState.open}
        initialMode={exportModalState.mode}
        onClose={() => setExportModalState(prev => ({ ...prev, open: false }))}
        engineers={engineers}
        filteredEngineers={filteredEngineers}
        shifts={shifts}
        pmRules={pmRules}
        matrixDates={matrixDates}
        groupFilterLabel={groupFilter === 'all' ? '全部 5 个技术组' : groupFilter}
        selectedEngineer={selectedEngineer}
        personalMonthDate={personalMonthDate}
        operatorName={currentUser?.name || '医学工程科调度中心'}
        onSyncShifts={nextShifts => {
          setShifts(nextShifts);
          saveDutyShifts(nextShifts);
        }}
        onJumpToHolidayInMatrix={handleJumpToHolidayInMatrix}
        onShowToast={onShowToast}
      />
    </div>
  );
};
