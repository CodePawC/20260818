import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Calendar,
  CalendarClock,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Download,
  FileText,
  Filter,
  Loader2,
  Phone,
  Plus,
  Printer,
  RotateCcw,
  Search,
  Sparkles,
  Trash2,
  UserCheck,
  X
} from 'lucide-react';
import { ActiveTab, AuthUser, MedicalEquipment } from '../types';
import { DEFAULT_BIOMEDICAL_ENGINEERS, loadStoredWorkOrders } from '../utils/dispatchData';
import {
  BIOMEDICAL_GROUPS,
  DUTY_ROSTER_UPDATED_EVENT,
  WEEKDAY_LABELS,
  getTodayDutySummary,
  getTodayISO,
  getWeekdayOfISO,
  loadDutyShifts
} from '../utils/dutyRosterStore';
import { getChinaCalendarDayInfo } from '../utils/chinaHolidayCalendar';
import { exportRowsToCsv } from '../utils/specialRegulatoryStore';
import {
  DEPARTMENT_TIMELINE_UPDATED_EVENT,
  DepartmentTimelineTask,
  ManualTimelineTask,
  SOURCE_GROUP_META,
  TimelineRangePreset,
  TimelineSourceGroup,
  TimelineTaskOverride,
  TimelineTaskPriority,
  buildDepartmentTimelineTasks,
  buildTimelineDayBuckets,
  evaluateTimelineTaskConflict,
  loadManualTimelineTasks,
  loadTimelineOverrides,
  saveManualTimelineTasks,
  saveTimelineOverrides
} from '../utils/departmentTimelineEngine';

interface DepartmentTimelineViewProps {
  equipmentList: MedicalEquipment[];
  currentUser?: AuthUser;
  onNavigateTab: (tab: ActiveTab, orderId?: string) => void;
  onShowToast?: (msg: string, type?: 'success' | 'warning' | 'info' | 'error') => void;
}

const RANGE_OPTIONS: Array<{ key: TimelineRangePreset; label: string }> = [
  { key: 'today', label: '今日晨会' },
  { key: '7d', label: '未来 7 天' },
  { key: '14d', label: '未来 14 天' },
  { key: '30d', label: '未来 30 天' }
];

const MANUAL_CATEGORIES: ManualTimelineTask['category'][] = [
  '晨会交办',
  '迎检专项',
  '新机装机验收',
  '临床沟通协调',
  '其他主线'
];

export const DepartmentTimelineView: React.FC<DepartmentTimelineViewProps> = ({
  equipmentList,
  currentUser,
  onNavigateTab,
  onShowToast
}) => {
  const engineers = DEFAULT_BIOMEDICAL_ENGINEERS;
  const todayISO = useMemo(() => getTodayISO(), []);
  const todayCal = useMemo(() => getChinaCalendarDayInfo(todayISO), [todayISO]);

  // 动态状态刷新版本（监听排班与主线更新事件）
  const [refreshTick, setRefreshTick] = useState(0);
  const [manualTasks, setManualTasks] = useState<ManualTimelineTask[]>(() =>
    loadManualTimelineTasks(engineers)
  );
  const [overrides, setOverrides] = useState<Record<string, TimelineTaskOverride>>(() =>
    loadTimelineOverrides()
  );

  // 筛选条件（默认未来14天日期轴）
  const [rangePreset, setRangePreset] = useState<TimelineRangePreset>('14d');
  const [sourceFilter, setSourceFilter] = useState<TimelineSourceGroup>('all');
  const [groupFilter, setGroupFilter] = useState<string>('ALL');
  const [onlyMine, setOnlyMine] = useState<boolean>(false);
  const [onlyConflicts, setOnlyConflicts] = useState<boolean>(false);
  const [hideCompleted, setHideCompleted] = useState<boolean>(false);
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [overdueExpanded, setOverdueExpanded] = useState<boolean>(true);

  // 弹窗状态
  const [showCreateModal, setShowCreateModal] = useState<boolean>(false);
  const [showPrintModal, setShowPrintModal] = useState<boolean>(false);
  const [isExportingPdf, setIsExportingPdf] = useState<boolean>(false);
  const printSheetRef = useRef<HTMLDivElement | null>(null);

  // 新增手工任务表单
  const [draftTitle, setDraftTitle] = useState('');
  const [draftCategory, setDraftCategory] = useState<ManualTimelineTask['category']>('晨会交办');
  const [draftDate, setDraftDate] = useState(todayISO);
  const [draftDepartment, setDraftDepartment] = useState('急诊医学科');
  const [draftGroup, setDraftGroup] = useState<string>(BIOMEDICAL_GROUPS[0]);
  const [draftAssigneeId, setDraftAssigneeId] = useState<string>(engineers[0]?.id || '');
  const [draftPriority, setDraftPriority] = useState<TimelineTaskPriority>('high');
  const [draftNotes, setDraftNotes] = useState('');

  useEffect(() => {
    const onExternalUpdate = () => {
      setManualTasks(loadManualTimelineTasks(engineers));
      setOverrides(loadTimelineOverrides());
      setRefreshTick(t => t + 1);
    };
    window.addEventListener(DUTY_ROSTER_UPDATED_EVENT, onExternalUpdate);
    window.addEventListener(DEPARTMENT_TIMELINE_UPDATED_EVENT, onExternalUpdate);
    return () => {
      window.removeEventListener(DUTY_ROSTER_UPDATED_EVENT, onExternalUpdate);
      window.removeEventListener(DEPARTMENT_TIMELINE_UPDATED_EVENT, onExternalUpdate);
    };
  }, [engineers]);

  // 实时拉取排班和在办工单
  const shifts = useMemo(() => {
    void refreshTick;
    return loadDutyShifts(engineers);
  }, [engineers, refreshTick]);

  const workOrders = useMemo(() => {
    void refreshTick;
    return loadStoredWorkOrders();
  }, [refreshTick]);

  const todayDutySummary = useMemo(
    () => getTodayDutySummary(engineers, shifts),
    [engineers, shifts]
  );

  // 全量 30 天主线汇聚（含法定假日 & 排班冲突分析）
  const { tasks: allTasks, windowShifts } = useMemo(
    () =>
      buildDepartmentTimelineTasks({
        equipmentList,
        engineers,
        shifts,
        workOrders,
        manualTasks,
        overrides,
        todayISO,
        maxForwardDays: 30
      }),
    [equipmentList, engineers, shifts, workOrders, manualTasks, overrides, todayISO]
  );

  // 顶部 4 项核心 KPI（基于全量主线计算）
  const kpiStats = useMemo(() => {
    const overdueCount = allTasks.filter(t => t.isOverdue && !t.isCompleted).length;
    const todayCount = allTasks.filter(t => t.daysFromToday === 0 && !t.isCompleted).length;
    const next7dCount = allTasks.filter(
      t => t.daysFromToday >= 0 && t.daysFromToday <= 6 && !t.isCompleted
    ).length;
    const conflictCount = allTasks.filter(t => !t.isCompleted && t.conflict.hasConflict).length;
    const holidayConflictCount = allTasks.filter(
      t => !t.isCompleted && t.conflict.isStatutoryHolidayConflict
    ).length;
    return { overdueCount, todayCount, next7dCount, conflictCount, holidayConflictCount };
  }, [allTasks]);

  // 应用多维筛选
  const filteredTasks = useMemo(() => {
    const kw = searchQuery.trim().toLowerCase();
    const currentUserName = (currentUser?.name || '').trim();
    const matchedMyEngineer = currentUserName
      ? engineers.find(e => e.name === currentUserName)
      : undefined;

    return allTasks.filter(task => {
      if (sourceFilter !== 'all' && task.sourceGroup !== sourceFilter) return false;
      if (groupFilter !== 'ALL' && task.biomedicalGroup !== groupFilter) return false;
      if (hideCompleted && task.isCompleted) return false;
      if (onlyConflicts && !task.conflict.hasConflict) return false;
      if (onlyMine && currentUserName) {
        const hitName = task.assigneeName.includes(currentUserName);
        const hitId = matchedMyEngineer && task.assigneeId === matchedMyEngineer.id;
        if (!hitName && !hitId) return false;
      }
      if (kw) {
        const haystack =
          `${task.title} ${task.subtitle} ${task.department} ${task.assigneeName} ${task.biomedicalGroup} ${task.sourceLabel}`.toLowerCase();
        if (!haystack.includes(kw)) return false;
      }
      return true;
    });
  }, [
    allTasks,
    sourceFilter,
    groupFilter,
    hideCompleted,
    onlyConflicts,
    onlyMine,
    searchQuery,
    currentUser?.name,
    engineers
  ]);

  // 按当前所选时间范围生成逾期红线区 + 逐日主线桶
  const { overdueTasks, dayBuckets } = useMemo(
    () => buildTimelineDayBuckets(filteredTasks, windowShifts, engineers, todayISO, rangePreset),
    [filteredTasks, windowShifts, engineers, todayISO, rangePreset]
  );

  // 新增手工任务弹窗的实时冲突预览
  const draftConflict = useMemo(() => {
    if (!showCreateModal || !draftDate) return null;
    return evaluateTimelineTaskConflict(
      draftDate,
      todayISO,
      draftAssigneeId || undefined,
      windowShifts,
      workOrders,
      engineers,
      { source: 'manual', isCompleted: false }
    );
  }, [showCreateModal, draftDate, draftAssigneeId, todayISO, windowShifts, workOrders, engineers]);

  // ==================== 交互处置操作 ====================

  const updateOverride = (
    taskId: string,
    patch: Partial<TimelineTaskOverride>,
    toastMsg?: string
  ) => {
    const nowStr = new Date().toISOString().slice(0, 16).replace('T', ' ');
    const next: Record<string, TimelineTaskOverride> = {
      ...overrides,
      [taskId]: {
        ...(overrides[taskId] || {}),
        ...patch,
        updatedAt: nowStr
      }
    };
    setOverrides(next);
    saveTimelineOverrides(next);
    if (toastMsg) onShowToast?.(toastMsg, 'success');
  };

  const handleToggleComplete = (task: DepartmentTimelineTask) => {
    const nextDone = !task.isCompleted;
    const nowStr = new Date().toISOString().slice(0, 16).replace('T', ' ');
    updateOverride(
      task.id,
      {
        completed: nextDone,
        completedAt: nextDone ? nowStr : undefined
      },
      nextDone ? `已完成「${task.title.slice(0, 22)}」` : `已恢复待办状态`
    );
  };

  const handlePreShiftTask = (task: DepartmentTimelineTask, targetDate: string, label?: string) => {
    updateOverride(
      task.id,
      { rescheduledDate: targetDate },
      `已将任务前置至 ${label || targetDate} 执行，冲突预警已解除`
    );
  };

  const handleResetReschedule = (task: DepartmentTimelineTask) => {
    updateOverride(
      task.id,
      { rescheduledDate: undefined },
      `已还原至原始到期日 ${task.originalDate}`
    );
  };

  const handleReassignEngineer = (
    task: DepartmentTimelineTask,
    engineerId: string,
    engineerName: string
  ) => {
    updateOverride(
      task.id,
      { reassignedEngineerId: engineerId, reassignedEngineerName: engineerName },
      `已将该任务责任人改派为「${engineerName}」`
    );
  };

  const handleBatchMoveOverdueToToday = () => {
    if (overdueTasks.length === 0) return;
    const nowStr = new Date().toISOString().slice(0, 16).replace('T', ' ');
    const next = { ...overrides };
    overdueTasks.forEach(t => {
      next[t.id] = {
        ...(next[t.id] || {}),
        rescheduledDate: todayISO,
        updatedAt: nowStr
      };
    });
    setOverrides(next);
    saveTimelineOverrides(next);
    onShowToast?.(`已将 ${overdueTasks.length} 项逾期红线任务统一排入今日必清清单`, 'success');
  };

  const handleDeleteManualTask = (taskId: string) => {
    const updated = manualTasks.filter(t => t.id !== taskId);
    setManualTasks(updated);
    saveManualTimelineTasks(updated);
    onShowToast?.('已删除手工主线任务', 'info');
  };

  const handleOpenCreateModal = () => {
    setDraftTitle('');
    setDraftCategory('晨会交办');
    setDraftDate(todayISO);
    setDraftDepartment('急诊医学科');
    setDraftGroup(BIOMEDICAL_GROUPS[0]);
    setDraftAssigneeId(engineers[0]?.id || '');
    setDraftPriority('high');
    setDraftNotes('');
    setShowCreateModal(true);
  };

  const handleSubmitManualTask = (e: React.FormEvent) => {
    e.preventDefault();
    const title = draftTitle.trim();
    if (!title) {
      onShowToast?.('请填写任务标题', 'warning');
      return;
    }
    const assigned = engineers.find(eng => eng.id === draftAssigneeId);
    const nowStr = new Date().toISOString().slice(0, 16).replace('T', ' ');
    const created: ManualTimelineTask = {
      id: `MAN-TL-${Date.now().toString(36).toUpperCase()}`,
      title,
      date: draftDate || todayISO,
      category: draftCategory,
      department: draftDepartment.trim() || '医学工程科',
      biomedicalGroup: assigned?.group || draftGroup,
      assigneeId: assigned?.id,
      assigneeName: assigned?.name || '待指派',
      priority: draftPriority,
      notes: draftNotes.trim() || undefined,
      createdBy: currentUser?.name || '医工主管',
      createdAt: nowStr
    };
    const next = [created, ...manualTasks];
    setManualTasks(next);
    saveManualTimelineTasks(next);
    setShowCreateModal(false);
    onShowToast?.(`已添加主线任务「${title}」至 ${created.date}`, 'success');
  };

  // ==================== CSV 导出 ====================
  const handleExportCsv = () => {
    const visibleList = [
      ...overdueTasks,
      ...dayBuckets.flatMap(b => b.tasks)
    ];
    if (visibleList.length === 0) {
      onShowToast?.('当前筛选范围内无可导出的主线任务', 'warning');
      return;
    }
    const headers = [
      '排期日期',
      '原到期日',
      '星期',
      '节假日/补班标注',
      '状态',
      '任务来源',
      '优先级',
      '任务内容',
      '涉及科室',
      '归口技术组',
      '责任人',
      '冲突预警说明',
      '建议前置工作日'
    ];
    const rows = visibleList.map(t => {
      const cal = getChinaCalendarDayInfo(t.scheduledDate);
      const dayTag = cal.isStatutoryHoliday
        ? `法定假日(${cal.holidayName})`
        : cal.isAdjustedWorkday
        ? '法定补班'
        : cal.dayKind === 'weekend'
        ? '周末'
        : '工作日';
      return [
        t.scheduledDate,
        t.originalDate,
        WEEKDAY_LABELS[getWeekdayOfISO(t.scheduledDate)],
        dayTag,
        t.isCompleted ? '已完成' : t.isOverdue ? '已逾期' : '待执行',
        t.sourceLabel,
        t.priority === 'critical' ? '极高' : t.priority === 'high' ? '重要' : '常规',
        t.title,
        t.department,
        t.biomedicalGroup,
        t.assigneeName,
        t.conflict.hasConflict ? t.conflict.reasons.join('；') : '无冲突',
        t.conflict.suggestedPreDate || ''
      ];
    });
    const rangeLabel = RANGE_OPTIONS.find(r => r.key === rangePreset)?.label || rangePreset;
    exportRowsToCsv(`医学工程科主线日程_${rangeLabel}_${todayISO}.csv`, headers, rows);
    onShowToast?.(`已导出 ${visibleList.length} 条科室主线日程 CSV`, 'success');
  };

  // ==================== 晨会直接打印（隐藏同源 iframe，禁用 window.open） ====================
  const handleDirectPrint = () => {
    const sheetEl = printSheetRef.current;
    if (!sheetEl) return;

    const iframe = document.createElement('iframe');
    iframe.style.position = 'fixed';
    iframe.style.right = '0';
    iframe.style.bottom = '0';
    iframe.style.width = '0';
    iframe.style.height = '0';
    iframe.style.border = '0';
    iframe.style.visibility = 'hidden';
    document.body.appendChild(iframe);

    const doc = iframe.contentWindow?.document;
    if (!doc) {
      document.body.removeChild(iframe);
      return;
    }

    const htmlContent = `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8" />
<title>医学工程科主线日程早交班执行单 - ${todayISO}</title>
<style>
  @page { size: A4 portrait; margin: 12mm; }
  * { box-sizing: border-box; -webkit-print-color-adjust: exact !important; print-color-adjust: exact !important; }
  body { margin: 0; padding: 0; font-family: -apple-system, BlinkMacSystemFont, "PingFang SC", "Microsoft YaHei", sans-serif; color: #1d1d1f; background: #ffffff; font-size: 11px; line-height: 1.45; }
  table { width: 100%; border-collapse: collapse; margin-top: 6px; }
  th, td { border: 1px solid #d1d5db; padding: 5px 6px; text-align: left; vertical-align: top; }
  th { background: #f3f4f6; font-weight: 600; font-size: 10.5px; color: #111827; }
  tr { page-break-inside: avoid; }
  .sheet-title { text-align: center; font-size: 17px; font-weight: 700; margin: 0; letter-spacing: 0.5px; }
  .sheet-sub { text-align: center; font-size: 11px; color: #4b5563; margin-top: 3px; }
  .meta-bar { display: flex; justify-content: space-between; margin-top: 10px; padding: 6px 8px; background: #f8fafc; border: 1px solid #e2e8f0; font-size: 10.5px; }
  .section-hdr { margin-top: 12px; font-size: 12px; font-weight: 700; padding-bottom: 3px; border-bottom: 1.5px solid #1d1d1f; display: flex; justify-content: space-between; }
  .section-hdr.danger { color: #b91c1c; border-bottom-color: #dc2626; }
  .conflict-text { color: #b91c1c; font-weight: 600; font-size: 10px; margin-top: 2px; }
  .muted { color: #6b7280; font-size: 10px; }
  .sign-row { display: flex; justify-content: space-between; margin-top: 22px; padding-top: 10px; border-top: 1px solid #d1d5db; font-size: 11px; }
</style>
</head>
<body>${sheetEl.innerHTML}</body>
</html>`;

    doc.open();
    doc.write(htmlContent);
    doc.close();

    setTimeout(() => {
      try {
        iframe.contentWindow?.focus();
        iframe.contentWindow?.print();
      } finally {
        setTimeout(() => {
          if (iframe.parentNode) iframe.parentNode.removeChild(iframe);
        }, 1200);
      }
    }, 250);
  };

  // ==================== 晨会 PDF 导出（html-to-image + html2canvas 兜底 + jsPDF 多页切分） ====================
  const handleExportPdf = async () => {
    const sheetEl = printSheetRef.current;
    if (!sheetEl || isExportingPdf) return;
    setIsExportingPdf(true);
    try {
      const [{ jsPDF }, htmlToImage] = await Promise.all([
        import('jspdf'),
        import('html-to-image')
      ]);

      let dataUrl = '';
      try {
        dataUrl = await htmlToImage.toPng(sheetEl, {
          pixelRatio: 2,
          backgroundColor: '#ffffff',
          cacheBust: true
        });
      } catch {
        const html2canvasMod = await import('html2canvas');
        const canvas = await html2canvasMod.default(sheetEl, {
          scale: 2,
          backgroundColor: '#ffffff',
          useCORS: true
        });
        dataUrl = canvas.toDataURL('image/png');
      }

      const img = new Image();
      await new Promise<void>((resolve, reject) => {
        img.onload = () => resolve();
        img.onerror = () => reject(new Error('Image render failed'));
        img.src = dataUrl;
      });

      const pdf = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
      const pageW = pdf.internal.pageSize.getWidth();
      const pageH = pdf.internal.pageSize.getHeight();
      const margin = 10;
      const contentW = pageW - margin * 2;
      const contentH = pageH - margin * 2;
      const imgHeightMm = (img.height * contentW) / img.width;

      let heightLeft = imgHeightMm;
      let positionY = margin;
      pdf.addImage(dataUrl, 'PNG', margin, positionY, contentW, imgHeightMm, undefined, 'FAST');
      heightLeft -= contentH;

      while (heightLeft > 1) {
        positionY = margin - (imgHeightMm - heightLeft);
        pdf.addPage();
        pdf.addImage(dataUrl, 'PNG', margin, positionY, contentW, imgHeightMm, undefined, 'FAST');
        heightLeft -= contentH;
      }

      const rangeLabel = RANGE_OPTIONS.find(r => r.key === rangePreset)?.label || rangePreset;
      pdf.save(`医学工程科主线日程_${rangeLabel}_${todayISO}.pdf`);
      onShowToast?.('早交班主线任务单 PDF 导出成功', 'success');
    } catch (err) {
      console.error('Export timeline PDF failed:', err);
      onShowToast?.('PDF 导出遇到异常，您可直接点击“直接打印”另存为 PDF', 'warning');
    } finally {
      setIsExportingPdf(false);
    }
  };

  // ==================== 任务行渲染辅助 ====================
  const renderTaskRow = (task: DepartmentTimelineTask, showDueDateTag = false) => {
    const priorityDot =
      task.priority === 'critical'
        ? 'bg-[#FF3B30]'
        : task.priority === 'high'
        ? 'bg-[#FF9500]'
        : 'bg-[#0071E3]';
    const priorityText =
      task.priority === 'critical' ? '红线必做' : task.priority === 'high' ? '重点事项' : '常规计划';
    const priorityTextClass =
      task.priority === 'critical'
        ? 'text-[#D70015] dark:text-[#FF6961]'
        : task.priority === 'high'
        ? 'text-[#B25000] dark:text-[#FFB340]'
        : 'text-[var(--app-text-muted)]';

    return (
      <div
        key={task.id}
        className={`px-4 py-3 transition-colors duration-150 ${
          task.isCompleted
            ? 'opacity-60 bg-[var(--app-surface-subtle)]/40'
            : 'hover:bg-[var(--app-surface-subtle)]/60'
        }`}
      >
        <div className="flex items-start gap-3">
          {/* 完成勾选框 */}
          <button
            type="button"
            onClick={() => handleToggleComplete(task)}
            title={task.isCompleted ? '取消完成标记' : '标记该任务已完成'}
            className={`mt-0.5 w-4.5 h-4.5 rounded-[5px] border flex items-center justify-center shrink-0 cursor-pointer transition-colors ${
              task.isCompleted
                ? 'bg-[#059669] border-[#059669] text-white'
                : 'border-[var(--app-border)] hover:border-[var(--app-accent)] bg-transparent'
            }`}
          >
            {task.isCompleted && <Check className="w-3 h-3" strokeWidth={2.5} />}
          </button>

          {/* 主内容列 */}
          <div className="min-w-0 flex-1">
            {/* 元数据行（零胶囊纯排版） */}
            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[0.75rem] leading-tight">
              <span className={`inline-flex items-center gap-1.5 font-semibold ${priorityTextClass}`}>
                <span className={`w-1.5 h-1.5 rounded-full ${priorityDot}`} />
                {priorityText}
              </span>
              <span className="text-[var(--app-border)]">·</span>
              <span className="font-medium text-[var(--app-text-secondary)]">{task.sourceLabel}</span>
              <span className="text-[var(--app-border)]">·</span>
              <span className="text-[var(--app-text-muted)]">{task.department}</span>
              {showDueDateTag && (
                <>
                  <span className="text-[var(--app-border)]">·</span>
                  <span className="font-semibold text-[#D70015] dark:text-[#FF6961] tabular-nums">
                    原到期 {task.originalDate}（已超期 {Math.abs(task.daysFromToday)} 天）
                  </span>
                </>
              )}
              {task.isRescheduled && !showDueDateTag && (
                <>
                  <span className="text-[var(--app-border)]">·</span>
                  <span className="text-[#0066CC] dark:text-[#60A5FA] font-medium tabular-nums">
                    已前置排期（原到期 {task.originalDate}）
                  </span>
                  <button
                    type="button"
                    onClick={() => handleResetReschedule(task)}
                    className="inline-flex items-center gap-0.5 text-[var(--app-text-muted)] hover:text-[var(--app-text)] underline cursor-pointer"
                  >
                    <RotateCcw className="w-3 h-3" />
                    还原
                  </button>
                </>
              )}
            </div>

            {/* 任务标题与副标题 */}
            <div
              className={`mt-1 text-[0.875rem] font-semibold tracking-[-0.01em] text-[var(--app-text)] ${
                task.isCompleted ? 'line-through text-[var(--app-text-muted)]' : ''
              }`}
            >
              {task.title}
            </div>
            <div className="mt-0.5 text-[0.75rem] text-[var(--app-text-muted)] leading-relaxed">
              {task.subtitle}
            </div>

            {/* 红色法定节假日 / 休班 / 工单负荷冲突预警条 */}
            {task.conflict.hasConflict && !task.isCompleted && (
              <div className="mt-2 rounded-[8px] border border-[#FF3B30]/35 bg-[#FF3B30]/[0.06] dark:bg-[#FF453A]/[0.12] px-3 py-2">
                <div className="flex items-start gap-2">
                  <AlertTriangle
                    className="w-4 h-4 text-[#D70015] dark:text-[#FF6961] shrink-0 mt-0.5"
                    strokeWidth={2}
                  />
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="text-[0.75rem] font-semibold text-[#B91C1C] dark:text-[#FCA5A5]">
                      {task.conflict.isStatutoryHolidayConflict
                        ? `国家法定节假日冲突预警（${task.conflict.holidayName}）`
                        : task.conflict.isEngineerShiftConflict
                        ? '责任人排班冲突预警'
                        : task.conflict.isWorkloadConflict
                        ? '工程师在办工单负荷预警'
                        : '非工作日排期提醒'}
                    </div>
                    <div className="text-[0.75rem] text-[#991B1B] dark:text-[#FECACA] leading-snug space-y-0.5">
                      {task.conflict.reasons.map((r, i) => (
                        <div key={i}>• {r}</div>
                      ))}
                    </div>

                    {/* 一键处置建议按钮 */}
                    <div className="pt-1 flex flex-wrap items-center gap-2">
                      {task.conflict.suggestedPreDate && (
                        <button
                          type="button"
                          onClick={() =>
                            handlePreShiftTask(
                              task,
                              task.conflict.suggestedPreDate!,
                              task.conflict.suggestedPreDateLabel
                            )
                          }
                          className="h-7 px-2.5 rounded-[6px] bg-[#D70015] hover:bg-[#B91C1C] text-white text-[0.75rem] font-medium inline-flex items-center gap-1 cursor-pointer transition-colors tabular-nums"
                        >
                          <CalendarClock className="w-3.5 h-3.5" />
                          一键前置至 {task.conflict.suggestedPreDateLabel}
                        </button>
                      )}
                      {task.conflict.suggestedAlternativeEngineer && (
                        <button
                          type="button"
                          onClick={() =>
                            handleReassignEngineer(
                              task,
                              task.conflict.suggestedAlternativeEngineer!.engineerId,
                              task.conflict.suggestedAlternativeEngineer!.engineerName
                            )
                          }
                          className="h-7 px-2.5 rounded-[6px] border border-[#FF3B30]/40 bg-[var(--app-surface)] hover:bg-[#FF3B30]/[0.08] text-[#B91C1C] dark:text-[#FCA5A5] text-[0.75rem] font-medium inline-flex items-center gap-1 cursor-pointer transition-colors"
                        >
                          <UserCheck className="w-3.5 h-3.5" />
                          改派给 {task.conflict.suggestedAlternativeEngineer.engineerName}（
                          {task.conflict.suggestedAlternativeEngineer.reason}）
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* 右侧责任人与操作列 */}
          <div className="shrink-0 flex flex-col items-end gap-1.5 min-w-[126px]">
            <div className="text-right">
              <div className="text-[0.8125rem] font-medium text-[var(--app-text)]">
                {task.assigneeName}
              </div>
              <div className="text-[0.75rem] text-[var(--app-text-muted)]">
                {task.biomedicalGroup.replace(/技术组|组$/, '')}组
              </div>
            </div>

            <div className="flex items-center gap-1.5">
              {showDueDateTag && !task.isCompleted && (
                <button
                  type="button"
                  onClick={() => handlePreShiftTask(task, todayISO, '今日必清')}
                  className="h-7 px-2 rounded-[6px] border border-[#FF3B30]/35 text-[#D70015] dark:text-[#FF6961] hover:bg-[#FF3B30]/[0.08] text-[0.75rem] font-medium cursor-pointer transition-colors"
                >
                  排入今日
                </button>
              )}

              {task.targetTab !== 'department_timeline' && (
                <button
                  type="button"
                  onClick={() => onNavigateTab(task.targetTab, task.targetOrderId)}
                  className="h-7 px-2.5 rounded-[6px] border border-[var(--app-border)] bg-[var(--app-surface)] hover:border-[var(--app-accent)] hover:text-[var(--app-accent)] text-[var(--app-text-secondary)] text-[0.75rem] font-medium inline-flex items-center gap-1 cursor-pointer transition-colors"
                >
                  前往处置
                  <ArrowRight className="w-3 h-3" />
                </button>
              )}

              {task.isManual && (
                <button
                  type="button"
                  onClick={() => handleDeleteManualTask(task.id)}
                  title="删除该手工任务"
                  className="h-7 w-7 rounded-[6px] border border-transparent hover:border-[#FF3B30]/30 hover:bg-[#FF3B30]/[0.06] text-[var(--app-text-muted)] hover:text-[#D70015] flex items-center justify-center cursor-pointer transition-colors"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          </div>
        </div>
      </div>
    );
  };

  const rangeLabel = RANGE_OPTIONS.find(r => r.key === rangePreset)?.label || '未来 14 天';
  const totalScheduledInView = dayBuckets.reduce((acc, b) => acc + b.tasks.length, 0);

  return (
    <div className="flex-1 min-h-0 h-full w-full flex flex-col gap-3 overflow-hidden">
      {/* 1. 顶部固定摘要与四项 KPI 指挥条 */}
      <div className="flex-none rounded-[14px] bg-[var(--app-surface)] border border-[var(--app-border)] overflow-hidden">
        <div className="px-4 py-3 flex flex-wrap items-center justify-between gap-3 border-b border-[var(--app-border-subtle)]">
          {/* 今日日期 + 24H 值班联动 */}
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 min-w-0">
            <div className="flex items-center gap-2">
              <Calendar className="w-4 h-4 text-[var(--app-accent)] shrink-0" />
              <span className="text-[0.9375rem] font-semibold text-[var(--app-text)] tabular-nums">
                {todayISO} · {WEEKDAY_LABELS[getWeekdayOfISO(todayISO)]}
              </span>
              {todayCal.isStatutoryHoliday && (
                <span className="text-[0.75rem] font-semibold text-[#D70015] dark:text-[#FF6961]">
                  国家法定假日 · {todayCal.holidayName}
                </span>
              )}
              {todayCal.isAdjustedWorkday && (
                <span className="text-[0.75rem] font-semibold text-[#0066CC] dark:text-[#60A5FA]">
                  法定调休补班日
                </span>
              )}
            </div>

            <div className="hidden sm:block h-3.5 w-px bg-[var(--app-border)]" />

            <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[0.75rem] text-[var(--app-text-secondary)]">
              <span>
                今日 24H 主值：
                <strong className="text-[var(--app-text)] font-semibold">
                  {todayDutySummary.primaryOncall?.engineerName || '待排'}
                </strong>
                {todayDutySummary.primaryEngineer?.phone && (
                  <span className="ml-1 text-[var(--app-text-muted)] tabular-nums inline-flex items-center gap-0.5">
                    <Phone className="w-3 h-3" />
                    {todayDutySummary.primaryEngineer.phone}
                  </span>
                )}
              </span>
              <span className="text-[var(--app-border)]">·</span>
              <span>
                二线备班：
                <strong className="text-[var(--app-text)] font-semibold">
                  {todayDutySummary.backupOncall?.engineerName || '待排'}
                </strong>
              </span>
              <span className="text-[var(--app-border)]">·</span>
              <span className="tabular-nums">
                在岗 {todayDutySummary.onDutyCount}/{todayDutySummary.totalEngineers} 人
              </span>
            </div>
          </div>

          {/* 主操作按钮组 */}
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleExportCsv}
              className="h-8 px-3 rounded-[8px] border border-[var(--app-border)] bg-[var(--app-surface)] hover:bg-[var(--app-surface-subtle)] text-[var(--app-text-secondary)] text-[0.8125rem] font-medium inline-flex items-center gap-1.5 cursor-pointer transition-colors"
            >
              <Download className="w-3.5 h-3.5" />
              导出 CSV
            </button>
            <button
              type="button"
              onClick={() => setShowPrintModal(true)}
              className="h-8 px-3 rounded-[8px] border border-[var(--app-border)] bg-[var(--app-surface)] hover:bg-[var(--app-surface-subtle)] text-[var(--app-text)] text-[0.8125rem] font-medium inline-flex items-center gap-1.5 cursor-pointer transition-colors"
            >
              <Printer className="w-3.5 h-3.5" />
              晨会打印 / PDF
            </button>
            <button
              type="button"
              onClick={handleOpenCreateModal}
              className="h-8 px-3.5 rounded-[8px] bg-[var(--app-accent)] hover:opacity-95 text-white text-[0.8125rem] font-medium inline-flex items-center gap-1.5 cursor-pointer transition-opacity"
            >
              <Plus className="w-3.5 h-3.5" strokeWidth={2.25} />
              新增主线任务
            </button>
          </div>
        </div>

        {/* 四格轻盈 KPI 指标行（点击快速过滤） */}
        <div className="grid grid-cols-2 lg:grid-cols-4 divide-y lg:divide-y-0 lg:divide-x divide-[var(--app-border-subtle)]">
          <button
            type="button"
            onClick={() => {
              setOnlyConflicts(false);
              setOverdueExpanded(true);
            }}
            className="px-4 py-2.5 text-left hover:bg-[var(--app-surface-subtle)]/60 transition-colors cursor-pointer"
          >
            <div className="text-[0.75rem] text-[var(--app-text-muted)]">已逾期必清红线</div>
            <div className="mt-0.5 flex items-baseline gap-2">
              <span
                className={`text-[1.375rem] font-semibold tracking-[-0.02em] tabular-nums ${
                  kpiStats.overdueCount > 0
                    ? 'text-[#D70015] dark:text-[#FF6961]'
                    : 'text-[var(--app-text)]'
                }`}
              >
                {kpiStats.overdueCount}
              </span>
              <span className="text-[0.75rem] text-[var(--app-text-muted)]">项未闭环</span>
            </div>
          </button>

          <button
            type="button"
            onClick={() => {
              setRangePreset('today');
              setOnlyConflicts(false);
            }}
            className="px-4 py-2.5 text-left hover:bg-[var(--app-surface-subtle)]/60 transition-colors cursor-pointer"
          >
            <div className="text-[0.75rem] text-[var(--app-text-muted)]">今日晨会必做</div>
            <div className="mt-0.5 flex items-baseline gap-2">
              <span className="text-[1.375rem] font-semibold tracking-[-0.02em] text-[var(--app-accent)] tabular-nums">
                {kpiStats.todayCount}
              </span>
              <span className="text-[0.75rem] text-[var(--app-text-muted)]">项当日待办</span>
            </div>
          </button>

          <button
            type="button"
            onClick={() => {
              setRangePreset('7d');
              setOnlyConflicts(false);
            }}
            className="px-4 py-2.5 text-left hover:bg-[var(--app-surface-subtle)]/60 transition-colors cursor-pointer"
          >
            <div className="text-[0.75rem] text-[var(--app-text-muted)]">未来 7 天临期</div>
            <div className="mt-0.5 flex items-baseline gap-2">
              <span className="text-[1.375rem] font-semibold tracking-[-0.02em] text-[#B25000] dark:text-[#FFB340] tabular-nums">
                {kpiStats.next7dCount}
              </span>
              <span className="text-[0.75rem] text-[var(--app-text-muted)]">项需统筹推进</span>
            </div>
          </button>

          <button
            type="button"
            onClick={() => setOnlyConflicts(prev => !prev)}
            className={`px-4 py-2.5 text-left transition-colors cursor-pointer ${
              onlyConflicts
                ? 'bg-[#FF3B30]/[0.08] dark:bg-[#FF453A]/[0.14]'
                : 'hover:bg-[var(--app-surface-subtle)]/60'
            }`}
          >
            <div className="flex items-center justify-between text-[0.75rem] text-[var(--app-text-muted)]">
              <span>节假 / 休班冲突预警</span>
              {onlyConflicts && (
                <span className="text-[#D70015] dark:text-[#FF6961] font-medium">已筛选</span>
              )}
            </div>
            <div className="mt-0.5 flex items-baseline gap-2">
              <span
                className={`text-[1.375rem] font-semibold tracking-[-0.02em] tabular-nums ${
                  kpiStats.conflictCount > 0
                    ? 'text-[#D70015] dark:text-[#FF6961]'
                    : 'text-[#059669] dark:text-[#34D399]'
                }`}
              >
                {kpiStats.conflictCount}
              </span>
              <span className="text-[0.75rem] text-[var(--app-text-muted)]">
                {kpiStats.holidayConflictCount > 0
                  ? `含 ${kpiStats.holidayConflictCount} 项法定假日`
                  : '建议前置工作日'}
              </span>
            </div>
          </button>
        </div>
      </div>

      {/* 2. 固定筛选控制条 */}
      <div className="flex-none flex flex-wrap items-center justify-between gap-2.5 px-1">
        {/* 时间范围分段控制器 */}
        <div className="inline-flex items-center p-0.5 rounded-[9px] bg-[var(--app-surface-subtle)] border border-[var(--app-border)]">
          {RANGE_OPTIONS.map(opt => {
            const active = rangePreset === opt.key;
            return (
              <button
                key={opt.key}
                type="button"
                onClick={() => setRangePreset(opt.key)}
                className={`h-7 px-3 rounded-[7px] text-[0.8125rem] font-medium transition-all cursor-pointer whitespace-nowrap ${
                  active
                    ? 'bg-[var(--app-surface)] text-[var(--app-text)] shadow-xs font-semibold'
                    : 'text-[var(--app-text-muted)] hover:text-[var(--app-text)]'
                }`}
              >
                {opt.label}
              </button>
            );
          })}
        </div>

        {/* 来源、专业组、个人视角与关键词筛选 */}
        <div className="flex flex-wrap items-center gap-2 flex-1 justify-end min-w-[260px]">
          <div className="inline-flex items-center gap-1.5 text-[0.8125rem]">
            <Filter className="w-3.5 h-3.5 text-[var(--app-text-muted)] shrink-0" />
            <select
              value={sourceFilter}
              onChange={e => setSourceFilter(e.target.value as TimelineSourceGroup)}
              className="h-8 px-2.5 rounded-[8px] border border-[var(--app-border)] bg-[var(--app-surface)] text-[var(--app-text)] text-[0.8125rem] focus:outline-none focus:border-[var(--app-accent)]"
            >
              {(Object.keys(SOURCE_GROUP_META) as TimelineSourceGroup[]).map(key => (
                <option key={key} value={key}>
                  {SOURCE_GROUP_META[key].label}
                </option>
              ))}
            </select>
          </div>

          <select
            value={groupFilter}
            onChange={e => setGroupFilter(e.target.value)}
            className="h-8 px-2.5 rounded-[8px] border border-[var(--app-border)] bg-[var(--app-surface)] text-[var(--app-text)] text-[0.8125rem] focus:outline-none focus:border-[var(--app-accent)]"
          >
            <option value="ALL">全部专业组</option>
            {BIOMEDICAL_GROUPS.map(g => (
              <option key={g} value={g}>
                {g}
              </option>
            ))}
          </select>

          <button
            type="button"
            onClick={() => setOnlyMine(prev => !prev)}
            className={`h-8 px-2.5 rounded-[8px] border text-[0.8125rem] font-medium cursor-pointer transition-colors whitespace-nowrap ${
              onlyMine
                ? 'bg-[var(--app-accent-soft)] border-[var(--app-accent-border)] text-[var(--app-accent)] font-semibold'
                : 'border-[var(--app-border)] bg-[var(--app-surface)] text-[var(--app-text-secondary)] hover:text-[var(--app-text)]'
            }`}
          >
            只看我的
          </button>

          <button
            type="button"
            onClick={() => setHideCompleted(prev => !prev)}
            className={`h-8 px-2.5 rounded-[8px] border text-[0.8125rem] font-medium cursor-pointer transition-colors whitespace-nowrap ${
              hideCompleted
                ? 'bg-[var(--app-accent-soft)] border-[var(--app-accent-border)] text-[var(--app-accent)] font-semibold'
                : 'border-[var(--app-border)] bg-[var(--app-surface)] text-[var(--app-text-secondary)] hover:text-[var(--app-text)]'
            }`}
          >
            隐藏已完成
          </button>

          <div className="relative w-44 sm:w-52">
            <Search className="w-3.5 h-3.5 text-[var(--app-text-muted)] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={e => setSearchQuery(e.target.value)}
              placeholder="搜索任务、科室或责任人…"
              className="w-full h-8 pl-8 pr-2.5 rounded-[8px] border border-[var(--app-border)] bg-[var(--app-surface)] text-[0.8125rem] text-[var(--app-text)] placeholder:text-[var(--app-text-muted)] focus:outline-none focus:border-[var(--app-accent)]"
            />
          </div>
        </div>
      </div>

      {/* 3. 单一独立滚动的日期主线视图区 */}
      <div className="flex-1 min-h-0 overflow-y-auto pr-1 space-y-3 pb-4">
        {/* 3.1 置顶「已逾期必清」红线折叠区块 */}
        {overdueTasks.length > 0 && (
          <section className="rounded-[12px] border border-[#FF3B30]/35 bg-[var(--app-surface)] overflow-hidden">
            <div className="px-4 py-2.5 bg-[#FF3B30]/[0.07] dark:bg-[#FF453A]/[0.14] border-b border-[#FF3B30]/20 flex flex-wrap items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => setOverdueExpanded(prev => !prev)}
                className="flex items-center gap-2 text-left cursor-pointer"
              >
                <AlertTriangle className="w-4 h-4 text-[#D70015] dark:text-[#FF6961]" strokeWidth={2.2} />
                <span className="text-[0.875rem] font-semibold text-[#B91C1C] dark:text-[#FCA5A5]">
                  已逾期必清红线
                </span>
                <span className="text-[0.8125rem] font-semibold text-[#D70015] dark:text-[#FF6961] tabular-nums">
                  ({overdueTasks.length} 项)
                </span>
                {overdueExpanded ? (
                  <ChevronUp className="w-4 h-4 text-[#B91C1C] dark:text-[#FCA5A5]" />
                ) : (
                  <ChevronDown className="w-4 h-4 text-[#B91C1C] dark:text-[#FCA5A5]" />
                )}
              </button>

              <button
                type="button"
                onClick={handleBatchMoveOverdueToToday}
                className="h-7 px-2.5 rounded-[6px] bg-[#D70015] hover:bg-[#B91C1C] text-white text-[0.75rem] font-medium cursor-pointer transition-colors"
              >
                一键全部排入今日处置
              </button>
            </div>

            {overdueExpanded && (
              <div className="divide-y divide-[var(--app-border-subtle)]">
                {overdueTasks.map(task => renderTaskRow(task, true))}
              </div>
            )}
          </section>
        )}

        {/* 3.2 按日期严格升序排列的每日主线桶 */}
        {dayBuckets.length === 0 ? (
          <div className="rounded-[12px] border border-[var(--app-border)] bg-[var(--app-surface)] py-16 px-6 text-center">
            <CheckCircle2 className="w-9 h-9 text-[#059669] mx-auto mb-2.5" strokeWidth={1.6} />
            <div className="text-[0.9375rem] font-semibold text-[var(--app-text)]">
              当前筛选范围内暂无待执行主线任务
            </div>
            <p className="text-[0.8125rem] text-[var(--app-text-muted)] mt-1">
              您可以切换更长的时间跨度，或点击右上角“新增主线任务”录入晨会与迎检交办事项。
            </p>
          </div>
        ) : (
          dayBuckets.map(bucket => {
            const relLabel =
              bucket.daysFromToday === 0
                ? '今天'
                : bucket.daysFromToday === 1
                ? '明天'
                : bucket.daysFromToday === 2
                ? '后天'
                : `${bucket.daysFromToday} 天后`;
            const isHoliday = bucket.calendarInfo.isStatutoryHoliday;
            const isAdjusted = bucket.calendarInfo.isAdjustedWorkday;
            const isWeekend = bucket.calendarInfo.dayKind === 'weekend';
            const dayConflictCount = bucket.tasks.filter(
              t => !t.isCompleted && t.conflict.hasConflict
            ).length;

            return (
              <section
                key={bucket.dateISO}
                className={`rounded-[12px] border bg-[var(--app-surface)] overflow-hidden ${
                  isHoliday
                    ? 'border-[#FF3B30]/35'
                    : bucket.daysFromToday === 0
                    ? 'border-[var(--app-accent-border)]'
                    : 'border-[var(--app-border)]'
                }`}
              >
                {/* 吸顶日期头 */}
                <div
                  className={`sticky top-0 z-10 px-4 py-2.5 backdrop-blur-md border-b flex flex-wrap items-center justify-between gap-2 ${
                    isHoliday
                      ? 'bg-[#FF3B30]/[0.06] dark:bg-[#FF453A]/[0.14] border-[#FF3B30]/20'
                      : bucket.daysFromToday === 0
                      ? 'bg-[var(--app-accent-soft)]/80 border-[var(--app-accent-border)]/50'
                      : 'bg-[var(--app-surface)]/95 border-[var(--app-border-subtle)]'
                  }`}
                >
                  <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5">
                    <span className="text-[0.875rem] font-semibold text-[var(--app-text)] tabular-nums">
                      {bucket.dateISO}
                    </span>
                    <span className="text-[0.8125rem] font-medium text-[var(--app-text-secondary)]">
                      {bucket.weekdayLabel}
                    </span>
                    <span
                      className={`text-[0.75rem] font-semibold ${
                        bucket.daysFromToday === 0
                          ? 'text-[var(--app-accent)]'
                          : 'text-[var(--app-text-muted)]'
                      }`}
                    >
                      {relLabel}
                    </span>

                    {isHoliday && (
                      <span className="text-[0.75rem] font-semibold text-[#D70015] dark:text-[#FF6961]">
                        · 国家法定假日「{bucket.calendarInfo.holidayName}」
                      </span>
                    )}
                    {isAdjusted && (
                      <span className="text-[0.75rem] font-semibold text-[#0066CC] dark:text-[#60A5FA]">
                        · 法定调休补班日（正常办公）
                      </span>
                    )}
                    {isWeekend && !isHoliday && !isAdjusted && (
                      <span className="text-[0.75rem] text-[var(--app-text-muted)]">· 公休双休日</span>
                    )}
                  </div>

                  {/* 当日 24H 值班与任务数 */}
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[0.75rem] text-[var(--app-text-muted)] tabular-nums">
                    <span>
                      主值：<strong className="text-[var(--app-text-secondary)] font-medium">{bucket.primaryOncallName}</strong>
                    </span>
                    <span>备班：{bucket.backupOncallName}</span>
                    <span>在岗 {bucket.onDutyCount} 人</span>
                    <span className="text-[var(--app-border)]">|</span>
                    <span className="font-semibold text-[var(--app-text)]">
                      {bucket.tasks.length} 项任务
                    </span>
                    {dayConflictCount > 0 && (
                      <span className="font-semibold text-[#D70015] dark:text-[#FF6961]">
                        · {dayConflictCount} 处冲突预警
                      </span>
                    )}
                  </div>
                </div>

                {/* 当日任务列表 */}
                {bucket.tasks.length === 0 ? (
                  <div className="px-4 py-3 text-[0.8125rem] text-[var(--app-text-muted)]">
                    {isHoliday
                      ? `当日为国家法定假日「${bucket.calendarInfo.holidayName}」，无计划外检与维保冲突，仅执行 24H 应急值守。`
                      : '当日暂无待执行主线任务，可按常规片区巡检或提前消化未来临期任务。'}
                  </div>
                ) : (
                  <div className="divide-y divide-[var(--app-border-subtle)]">
                    {bucket.tasks.map(task => renderTaskRow(task, false))}
                  </div>
                )}
              </section>
            );
          })
        )}

        {/* 底部简要汇总脚注 */}
        <div className="px-2 pt-1 text-[0.75rem] text-[var(--app-text-muted)] flex flex-wrap items-center justify-between gap-2 tabular-nums">
          <span>
            当前视角：{rangeLabel} · 共呈现 {overdueTasks.length} 项逾期红线 + {totalScheduledInView}{' '}
            项排期主线任务
          </span>
          <span>
            已自动关联排班引擎、在办派工单、法定计量/层流、特种设备/射线场所、维保合同与科室晨会交办
          </span>
        </div>
      </div>

      {/* ==================== 弹窗 1：新增科室主线任务（带实时假日/排班冲突诊断） ==================== */}
      {showCreateModal && (
        <div className="fixed inset-0 z-50 bg-black/45 backdrop-blur-[2px] flex items-center justify-center p-4">
          <div className="w-full max-w-lg rounded-[16px] bg-[var(--app-surface)] border border-[var(--app-border)] shadow-2xl overflow-hidden flex flex-col max-h-[90vh]">
            <div className="px-5 py-3.5 border-b border-[var(--app-border-subtle)] flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Sparkles className="w-4 h-4 text-[var(--app-accent)]" />
                <h3 className="text-[0.9375rem] font-semibold text-[var(--app-text)]">
                  新增科室主线任务
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setShowCreateModal(false)}
                className="w-7 h-7 rounded-[7px] hover:bg-[var(--app-surface-subtle)] flex items-center justify-center text-[var(--app-text-muted)] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSubmitManualTask} className="p-5 space-y-3.5 overflow-y-auto">
              <div>
                <label className="block text-[0.75rem] font-medium text-[var(--app-text-secondary)] mb-1">
                  任务标题 <span className="text-[#D70015]">*</span>
                </label>
                <input
                  type="text"
                  required
                  value={draftTitle}
                  onChange={e => setDraftTitle(e.target.value)}
                  placeholder="例如：手术室新购麻醉机到货装机验收 / 卫健委飞行迎检复核"
                  className="w-full h-9 px-3 rounded-[8px] border border-[var(--app-border)] bg-[var(--app-bg)] text-[0.875rem] text-[var(--app-text)] focus:outline-none focus:border-[var(--app-accent)]"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[0.75rem] font-medium text-[var(--app-text-secondary)] mb-1">
                    计划执行日期 <span className="text-[#D70015]">*</span>
                  </label>
                  <input
                    type="date"
                    required
                    value={draftDate}
                    onChange={e => setDraftDate(e.target.value)}
                    className="w-full h-9 px-3 rounded-[8px] border border-[var(--app-border)] bg-[var(--app-bg)] text-[0.875rem] text-[var(--app-text)] tabular-nums focus:outline-none focus:border-[var(--app-accent)]"
                  />
                </div>
                <div>
                  <label className="block text-[0.75rem] font-medium text-[var(--app-text-secondary)] mb-1">
                    事项类型
                  </label>
                  <select
                    value={draftCategory}
                    onChange={e => setDraftCategory(e.target.value as ManualTimelineTask['category'])}
                    className="w-full h-9 px-2.5 rounded-[8px] border border-[var(--app-border)] bg-[var(--app-bg)] text-[0.875rem] text-[var(--app-text)] focus:outline-none focus:border-[var(--app-accent)]"
                  >
                    {MANUAL_CATEGORIES.map(c => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[0.75rem] font-medium text-[var(--app-text-secondary)] mb-1">
                    责任工程师
                  </label>
                  <select
                    value={draftAssigneeId}
                    onChange={e => {
                      const nextId = e.target.value;
                      setDraftAssigneeId(nextId);
                      const found = engineers.find(eng => eng.id === nextId);
                      if (found) setDraftGroup(found.group);
                    }}
                    className="w-full h-9 px-2.5 rounded-[8px] border border-[var(--app-border)] bg-[var(--app-bg)] text-[0.875rem] text-[var(--app-text)] focus:outline-none focus:border-[var(--app-accent)]"
                  >
                    {engineers.map(eng => (
                      <option key={eng.id} value={eng.id}>
                        {eng.name}（{eng.group.replace(/技术组|组$/, '')}组）
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-[0.75rem] font-medium text-[var(--app-text-secondary)] mb-1">
                    紧急优先级
                  </label>
                  <select
                    value={draftPriority}
                    onChange={e => setDraftPriority(e.target.value as TimelineTaskPriority)}
                    className="w-full h-9 px-2.5 rounded-[8px] border border-[var(--app-border)] bg-[var(--app-bg)] text-[0.875rem] text-[var(--app-text)] focus:outline-none focus:border-[var(--app-accent)]"
                  >
                    <option value="critical">红线必做（极高）</option>
                    <option value="high">重点事项（高）</option>
                    <option value="normal">常规计划（中）</option>
                  </select>
                </div>
              </div>

              {/* 实时法定节假日 & 工程师排班/工单冲突诊断提示 */}
              {draftConflict?.hasConflict && (
                <div className="rounded-[9px] border border-[#FF3B30]/40 bg-[#FF3B30]/[0.07] dark:bg-[#FF453A]/[0.14] p-3 space-y-1.5">
                  <div className="flex items-center gap-1.5 text-[0.8125rem] font-semibold text-[#B91C1C] dark:text-[#FCA5A5]">
                    <AlertTriangle className="w-4 h-4 shrink-0" />
                    检测到排期冲突预警
                  </div>
                  <div className="text-[0.75rem] text-[#991B1B] dark:text-[#FECACA] space-y-0.5 leading-snug">
                    {draftConflict.reasons.map((r, idx) => (
                      <div key={idx}>• {r}</div>
                    ))}
                  </div>
                  <div className="pt-1 flex flex-wrap gap-2">
                    {draftConflict.suggestedPreDate && (
                      <button
                        type="button"
                        onClick={() => setDraftDate(draftConflict.suggestedPreDate!)}
                        className="h-7 px-2.5 rounded-[6px] bg-[#D70015] hover:bg-[#B91C1C] text-white text-[0.75rem] font-medium cursor-pointer"
                      >
                        改为节前工作日 {draftConflict.suggestedPreDateLabel}
                      </button>
                    )}
                    {draftConflict.suggestedAlternativeEngineer && (
                      <button
                        type="button"
                        onClick={() => {
                          setDraftAssigneeId(draftConflict.suggestedAlternativeEngineer!.engineerId);
                          setDraftGroup(draftConflict.suggestedAlternativeEngineer!.group);
                        }}
                        className="h-7 px-2.5 rounded-[6px] border border-[#FF3B30]/40 bg-[var(--app-surface)] text-[#B91C1C] dark:text-[#FCA5A5] text-[0.75rem] font-medium cursor-pointer"
                      >
                        改选 {draftConflict.suggestedAlternativeEngineer.engineerName}
                      </button>
                    )}
                  </div>
                </div>
              )}

              <div>
                <label className="block text-[0.75rem] font-medium text-[var(--app-text-secondary)] mb-1">
                  涉及临床科室 / 场所
                </label>
                <input
                  type="text"
                  value={draftDepartment}
                  onChange={e => setDraftDepartment(e.target.value)}
                  placeholder="例如：麻醉手术科 / ICU / 全院临床科室"
                  className="w-full h-9 px-3 rounded-[8px] border border-[var(--app-border)] bg-[var(--app-bg)] text-[0.875rem] text-[var(--app-text)] focus:outline-none focus:border-[var(--app-accent)]"
                />
              </div>

              <div>
                <label className="block text-[0.75rem] font-medium text-[var(--app-text-secondary)] mb-1">
                  交办要求与备注
                </label>
                <textarea
                  rows={2}
                  value={draftNotes}
                  onChange={e => setDraftNotes(e.target.value)}
                  placeholder="填写验收标准、联络人、迎检材料清单等关键要求…"
                  className="w-full p-2.5 rounded-[8px] border border-[var(--app-border)] bg-[var(--app-bg)] text-[0.8125rem] text-[var(--app-text)] focus:outline-none focus:border-[var(--app-accent)] resize-none"
                />
              </div>

              <div className="pt-2 flex items-center justify-end gap-2 border-t border-[var(--app-border-subtle)]">
                <button
                  type="button"
                  onClick={() => setShowCreateModal(false)}
                  className="h-8.5 px-3.5 rounded-[8px] border border-[var(--app-border)] text-[0.8125rem] font-medium text-[var(--app-text-secondary)] hover:text-[var(--app-text)] cursor-pointer"
                >
                  取消
                </button>
                <button
                  type="submit"
                  className="h-8.5 px-4 rounded-[8px] bg-[var(--app-accent)] text-white text-[0.8125rem] font-medium cursor-pointer hover:opacity-95"
                >
                  加入主线日程
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ==================== 弹窗 2：早交班主线任务单打印 / PDF 导出 ==================== */}
      {showPrintModal && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-[2px] flex items-center justify-center p-4">
          <div className="w-full max-w-4xl max-h-[92vh] rounded-[16px] bg-[var(--app-surface)] border border-[var(--app-border)] shadow-2xl flex flex-col overflow-hidden">
            <div className="px-5 py-3.5 border-b border-[var(--app-border-subtle)] flex flex-wrap items-center justify-between gap-2 shrink-0">
              <div className="flex items-center gap-2">
                <FileText className="w-4 h-4 text-[var(--app-accent)]" />
                <h3 className="text-[0.9375rem] font-semibold text-[var(--app-text)]">
                  科室早交班主线任务执行单（A4 竖版预览）
                </h3>
                <span className="text-[0.75rem] text-[var(--app-text-muted)]">
                  · {rangeLabel}
                </span>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleExportPdf}
                  disabled={isExportingPdf}
                  className="h-8 px-3 rounded-[8px] border border-[var(--app-border)] bg-[var(--app-surface)] hover:bg-[var(--app-surface-subtle)] text-[var(--app-text)] text-[0.8125rem] font-medium inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                >
                  {isExportingPdf ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Download className="w-3.5 h-3.5" />
                  )}
                  {isExportingPdf ? '正在生成 PDF…' : '导出 PDF'}
                </button>
                <button
                  type="button"
                  onClick={handleDirectPrint}
                  className="h-8 px-3.5 rounded-[8px] bg-[var(--app-accent)] text-white text-[0.8125rem] font-medium inline-flex items-center gap-1.5 cursor-pointer hover:opacity-95"
                >
                  <Printer className="w-3.5 h-3.5" />
                  直接打印
                </button>
                <button
                  type="button"
                  onClick={() => setShowPrintModal(false)}
                  className="w-8 h-8 rounded-[8px] hover:bg-[var(--app-surface-subtle)] flex items-center justify-center text-[var(--app-text-muted)] cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* A4 纸张白底预览区 */}
            <div className="flex-1 min-h-0 overflow-y-auto bg-slate-100 dark:bg-slate-900/70 p-5 flex justify-center">
              <div
                ref={printSheetRef}
                className="w-full max-w-[760px] bg-white text-[#1d1d1f] p-7 shadow-sm border border-slate-200 rounded-[4px] h-fit"
              >
                <h2 className="sheet-title text-center text-[18px] font-bold tracking-wide text-[#111827]">
                  五莲县人民医院 · 医学工程科主线任务早交班执行单
                </h2>
                <div className="sheet-sub text-center text-[11px] text-[#4b5563] mt-1">
                  排期范围：{rangeLabel}（基准日 {todayISO} {WEEKDAY_LABELS[getWeekdayOfISO(todayISO)]}） ·
                  打印人：{currentUser?.name || '医工科调度'}
                </div>

                <div className="meta-bar mt-3 p-2.5 bg-[#f8fafc] border border-[#e2e8f0] text-[11px] flex flex-wrap justify-between gap-2">
                  <span>
                    <strong>今日 24H 主值：</strong>
                    {todayDutySummary.primaryOncall?.engineerName || '待排'}
                    {todayDutySummary.primaryEngineer?.phone
                      ? ` (${todayDutySummary.primaryEngineer.phone})`
                      : ''}
                  </span>
                  <span>
                    <strong>二线备班：</strong>
                    {todayDutySummary.backupOncall?.engineerName || '待排'}
                  </span>
                  <span>
                    <strong>逾期必清：</strong>
                    {overdueTasks.length} 项 · <strong>周期主线：</strong>
                    {totalScheduledInView} 项 · <strong>冲突预警：</strong>
                    {kpiStats.conflictCount} 处
                  </span>
                </div>

                {/* 逾期红线打印表 */}
                {overdueTasks.length > 0 && (
                  <div className="mt-4">
                    <div className="section-hdr danger text-[12px] font-bold text-[#b91c1c] pb-1 border-b-2 border-[#dc2626] flex justify-between">
                      <span>一、已逾期必清红线事项（须优先督办清零）</span>
                      <span>共 {overdueTasks.length} 项</span>
                    </div>
                    <table className="w-full border-collapse mt-1.5 text-[11px]">
                      <thead>
                        <tr className="bg-[#fef2f2]">
                          <th className="border border-[#d1d5db] px-2 py-1 text-left w-[86px]">原到期日</th>
                          <th className="border border-[#d1d5db] px-2 py-1 text-left w-[92px]">任务来源</th>
                          <th className="border border-[#d1d5db] px-2 py-1 text-left">任务内容与科室</th>
                          <th className="border border-[#d1d5db] px-2 py-1 text-left w-[72px]">责任人</th>
                          <th className="border border-[#d1d5db] px-2 py-1 text-center w-[48px]">闭环</th>
                        </tr>
                      </thead>
                      <tbody>
                        {overdueTasks.map(t => (
                          <tr key={t.id}>
                            <td className="border border-[#d1d5db] px-2 py-1 tabular-nums text-[#b91c1c] font-semibold">
                              {t.originalDate}
                              <div className="text-[10px] font-normal">超期 {Math.abs(t.daysFromToday)} 天</div>
                            </td>
                            <td className="border border-[#d1d5db] px-2 py-1">{t.sourceLabel}</td>
                            <td className="border border-[#d1d5db] px-2 py-1">
                              <div className="font-semibold">{t.title}</div>
                              <div className="muted text-[10px] text-[#6b7280]">{t.subtitle}</div>
                            </td>
                            <td className="border border-[#d1d5db] px-2 py-1">{t.assigneeName}</td>
                            <td className="border border-[#d1d5db] px-2 py-1 text-center">□</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}

                {/* 逐日主线任务打印表 */}
                <div className="mt-4">
                  <div className="section-hdr text-[12px] font-bold text-[#111827] pb-1 border-b-2 border-[#111827] flex justify-between">
                    <span>{overdueTasks.length > 0 ? '二' : '一'}、按日期排列主线任务清单（{rangeLabel}）</span>
                    <span>共 {totalScheduledInView} 项</span>
                  </div>
                  <table className="w-full border-collapse mt-1.5 text-[11px]">
                    <thead>
                      <tr className="bg-[#f3f4f6]">
                        <th className="border border-[#d1d5db] px-2 py-1 text-left w-[96px]">排期日期</th>
                        <th className="border border-[#d1d5db] px-2 py-1 text-left w-[88px]">来源</th>
                        <th className="border border-[#d1d5db] px-2 py-1 text-left">任务内容与冲突预警</th>
                        <th className="border border-[#d1d5db] px-2 py-1 text-left w-[72px]">责任人</th>
                        <th className="border border-[#d1d5db] px-2 py-1 text-center w-[48px]">落实</th>
                      </tr>
                    </thead>
                    <tbody>
                      {dayBuckets.flatMap(bucket =>
                        bucket.tasks.map(t => (
                          <tr key={t.id}>
                            <td className="border border-[#d1d5db] px-2 py-1 tabular-nums">
                              <div className="font-semibold">{bucket.dateISO}</div>
                              <div className="muted text-[10px] text-[#6b7280]">
                                {bucket.weekdayLabel}
                                {bucket.calendarInfo.isStatutoryHoliday
                                  ? ` · ${bucket.calendarInfo.holidayName}(休)`
                                  : bucket.calendarInfo.isAdjustedWorkday
                                  ? ' · 补班'
                                  : ''}
                              </div>
                            </td>
                            <td className="border border-[#d1d5db] px-2 py-1">{t.sourceLabel}</td>
                            <td className="border border-[#d1d5db] px-2 py-1">
                              <div className="font-semibold">
                                {t.isCompleted ? '【已完成】' : ''}
                                {t.title}
                              </div>
                              <div className="muted text-[10px] text-[#6b7280]">{t.subtitle}</div>
                              {t.conflict.hasConflict && !t.isCompleted && (
                                <div className="conflict-text text-[10px] text-[#b91c1c] font-semibold mt-0.5">
                                  ⚠ 冲突预警：{t.conflict.reasons[0]}
                                  {t.conflict.suggestedPreDate
                                    ? `（建议前置至 ${t.conflict.suggestedPreDate}）`
                                    : ''}
                                </div>
                              )}
                            </td>
                            <td className="border border-[#d1d5db] px-2 py-1">{t.assigneeName}</td>
                            <td className="border border-[#d1d5db] px-2 py-1 text-center">
                              {t.isCompleted ? '☑' : '□'}
                            </td>
                          </tr>
                        ))
                      )}
                      {totalScheduledInView === 0 && (
                        <tr>
                          <td colSpan={5} className="border border-[#d1d5db] px-3 py-4 text-center text-[#6b7280]">
                            当前周期内暂无排期主线任务
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>

                <div className="sign-row mt-6 pt-3 border-t border-[#d1d5db] flex justify-between text-[11px] text-[#374151]">
                  <span>早交班主持：________________</span>
                  <span>值班总调度：________________</span>
                  <span>科主任审核：________________</span>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
