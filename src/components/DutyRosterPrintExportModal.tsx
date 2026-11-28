import React, { useState, useMemo, useRef, useEffect } from 'react';
import { jsPDF } from 'jspdf';
import { toJpeg } from 'html-to-image';
import html2canvas from 'html2canvas';
import { DutyShiftEntry, DutyShiftTypeCode, CyclicPmRule } from '../types';
import { BiomedicalEngineerProfile } from '../types/dispatchTypes';
import {
  SHIFT_TYPE_META,
  SHIFT_TYPE_ORDER,
  WEEKDAY_LABELS,
  getTodayISO,
  getWeekdayOfISO,
  buildHolidayDutySummaryRows,
  ensureHolidayPeriodsShiftsLoaded
} from '../utils/dutyRosterStore';
import {
  SUPPORTED_HOLIDAY_YEARS,
  STATUTORY_HOLIDAY_PERIODS,
  StatutoryHolidayPeriod,
  getChinaCalendarDayInfo,
  getStatutoryHolidayPeriodsByYear,
  getUpcomingOrCurrentHolidayPeriod
} from '../utils/chinaHolidayCalendar';
import { exportRowsToCsv } from '../utils/specialRegulatoryStore';
import {
  X,
  Printer,
  FileDown,
  Download,
  Calendar,
  Flag,
  Users,
  User,
  Loader2,
  MapPin
} from 'lucide-react';

export type RosterExportMode = 'statutory_holiday' | 'team_matrix' | 'personal_monthly';

interface DutyRosterPrintExportModalProps {
  isOpen: boolean;
  initialMode: RosterExportMode;
  onClose: () => void;
  engineers: BiomedicalEngineerProfile[];
  filteredEngineers: BiomedicalEngineerProfile[];
  shifts: DutyShiftEntry[];
  pmRules: CyclicPmRule[];
  matrixDates: string[];
  groupFilterLabel: string;
  selectedEngineer: BiomedicalEngineerProfile;
  personalMonthDate: Date;
  operatorName: string;
  onSyncShifts: (nextShifts: DutyShiftEntry[]) => void;
  onJumpToHolidayInMatrix?: (startDateISO: string) => void;
  onShowToast?: (message: string, type?: 'success' | 'info' | 'warning' | 'error') => void;
}

const PRINT_SHIFT_STYLE: Record<
  DutyShiftTypeCode,
  { bg: string; color: string; short: string; label: string }
> = {
  day_patrol: { bg: '#EFF6FF', color: '#0055AA', short: '白班', label: '白班巡检' },
  night_oncall: { bg: '#FFFBEB', color: '#B45309', short: '夜值', label: '夜班主值' },
  weekend_duty: { bg: '#FFF7ED', color: '#C2410C', short: '假值', label: '节假主值' },
  specialist_backup: { bg: '#F5F3FF', color: '#6D28D9', short: '备班', label: '二线备班' },
  pm_maintenance: { bg: '#ECFDF5', color: '#047857', short: '维保', label: '定期维保' },
  rest: { bg: '#FFFFFF', color: '#86868B', short: '休', label: '轮休' }
};

export const DutyRosterPrintExportModal: React.FC<DutyRosterPrintExportModalProps> = ({
  isOpen,
  initialMode,
  onClose,
  engineers,
  filteredEngineers,
  shifts,
  pmRules,
  matrixDates,
  groupFilterLabel,
  selectedEngineer,
  personalMonthDate,
  operatorName,
  onSyncShifts,
  onJumpToHolidayInMatrix,
  onShowToast
}) => {
  const todayISO = getTodayISO();
  const defaultHoliday = useMemo(() => getUpcomingOrCurrentHolidayPeriod(todayISO), [todayISO]);

  const [mode, setMode] = useState<RosterExportMode>(initialMode);
  const [selectedYear, setSelectedYear] = useState<number>(defaultHoliday.year);
  const [selectedHolidayId, setSelectedHolidayId] = useState<string>(defaultHoliday.id);
  const [includeAdjustedWorkdays, setIncludeAdjustedWorkdays] = useState<boolean>(false);
  const [isExportingPdf, setIsExportingPdf] = useState<boolean>(false);
  const [isPrinting, setIsPrinting] = useState<boolean>(false);

  const printSheetRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (isOpen) {
      setMode(initialMode);
    }
  }, [isOpen, initialMode]);

  const yearPeriods = useMemo(
    () => getStatutoryHolidayPeriodsByYear(selectedYear),
    [selectedYear]
  );

  // 切换年份时若当前假期不在该年内，自动选中该年首个法定假期（或保持 ALL_YEAR）
  useEffect(() => {
    if (selectedHolidayId === 'ALL_YEAR') return;
    if (!yearPeriods.some(p => p.id === selectedHolidayId) && yearPeriods[0]) {
      setSelectedHolidayId(yearPeriods[0].id);
    }
  }, [selectedYear, yearPeriods, selectedHolidayId]);

  const activeHolidayPeriods = useMemo<StatutoryHolidayPeriod[]>(() => {
    if (selectedHolidayId === 'ALL_YEAR') {
      return yearPeriods;
    }
    const found = STATUTORY_HOLIDAY_PERIODS.find(p => p.id === selectedHolidayId);
    return found ? [found] : yearPeriods.slice(0, 1);
  }, [selectedHolidayId, yearPeriods]);

  // 自动确保所选法定节假日覆盖的所有月份均有排班数据
  useEffect(() => {
    if (!isOpen || mode !== 'statutory_holiday' || activeHolidayPeriods.length === 0) return;
    const { shifts: ensured, changed } = ensureHolidayPeriodsShiftsLoaded(
      activeHolidayPeriods,
      engineers,
      pmRules,
      shifts
    );
    if (changed) {
      onSyncShifts(ensured);
    }
  }, [isOpen, mode, activeHolidayPeriods, engineers, pmRules, shifts, onSyncShifts]);

  const shiftLookup = useMemo(() => {
    const map = new Map<string, DutyShiftEntry>();
    shifts.forEach(s => map.set(`${s.engineerId}__${s.date}`, s));
    return map;
  }, [shifts]);

  const holidaySummaryRows = useMemo(() => {
    if (activeHolidayPeriods.length === 0) return [];
    return buildHolidayDutySummaryRows(
      activeHolidayPeriods,
      engineers,
      shifts,
      includeAdjustedWorkdays
    );
  }, [activeHolidayPeriods, engineers, shifts, includeAdjustedWorkdays]);

  // 单假期全员矩阵日期列
  const singleHolidayMatrixDates = useMemo(() => {
    if (selectedHolidayId === 'ALL_YEAR' || activeHolidayPeriods.length !== 1) return [];
    const p = activeHolidayPeriods[0];
    const list = includeAdjustedWorkdays
      ? Array.from(new Set([...p.dates, ...p.adjustedWorkdays])).sort()
      : [...p.dates];
    return list;
  }, [selectedHolidayId, activeHolidayPeriods, includeAdjustedWorkdays]);

  // 个人月度表日期序列
  const personalMonthDates = useMemo(() => {
    const y = personalMonthDate.getFullYear();
    const m = personalMonthDate.getMonth();
    const totalDays = new Date(y, m + 1, 0).getDate();
    const list: string[] = [];
    for (let d = 1; d <= totalDays; d++) {
      list.push(`${y}-${String(m + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`);
    }
    return list;
  }, [personalMonthDate]);

  const personalMonthStats = useMemo(() => {
    let totalHours = 0;
    let workingDays = 0;
    let oncallCount = 0;
    let pmCount = 0;
    let holidayDutyCount = 0;
    personalMonthDates.forEach(d => {
      const sh = shiftLookup.get(`${selectedEngineer.id}__${d}`);
      const code = sh?.shiftType || 'rest';
      const meta = SHIFT_TYPE_META[code];
      totalHours += meta.hours;
      if (meta.isWorking) workingDays++;
      if (code === 'night_oncall' || code === 'weekend_duty') oncallCount++;
      if (code === 'pm_maintenance') pmCount++;
      const cal = getChinaCalendarDayInfo(d);
      if (cal.isStatutoryHoliday && meta.isWorking) holidayDutyCount++;
    });
    return { totalHours, workingDays, oncallCount, pmCount, holidayDutyCount };
  }, [personalMonthDates, selectedEngineer.id, shiftLookup]);

  const documentMeta = useMemo(() => {
    if (mode === 'statutory_holiday') {
      if (selectedHolidayId === 'ALL_YEAR') {
        return {
          title: `${selectedYear}年国家法定节假日医学工程科值班排班总表`,
          subtitle: `涵盖 ${yearPeriods.map(p => p.holidayName).join('、')} · 共 ${holidaySummaryRows.length} 个保障日`,
          fileBase: `医工科_${selectedYear}年全年国家法定节假日排班表`,
          orientation: 'landscape' as const
        };
      }
      const p = activeHolidayPeriods[0];
      return {
        title: `${p?.title || `${selectedYear}年法定节假日`}医学工程科应急值班排班表`,
        subtitle: p
          ? `法定假期：${p.startDate} 至 ${p.endDate}（共 ${p.dayCount} 天）· ${p.statutoryNote}`
          : '',
        fileBase: `医工科_${p?.title || '法定假期'}排班表_${p?.startDate || ''}`,
        orientation: 'landscape' as const
      };
    }

    if (mode === 'personal_monthly') {
      const ym = `${personalMonthDate.getFullYear()}年${String(personalMonthDate.getMonth() + 1).padStart(2, '0')}月`;
      return {
        title: `医学工程科个人月度排班表（${selectedEngineer.name} · ${ym}）`,
        subtitle: `所属小组：${selectedEngineer.group} · 职称：${selectedEngineer.title} · 工号：${selectedEngineer.employeeNo} · 联系电话：${selectedEngineer.phone}`,
        fileBase: `医工科个人排班表_${selectedEngineer.name}_${ym}`,
        orientation: 'portrait' as const
      };
    }

    const start = matrixDates[0] || todayISO;
    const end = matrixDates[matrixDates.length - 1] || todayISO;
    return {
      title: `医学工程科团队值班排班表`,
      subtitle: `排班周期：${start} 至 ${end}（共 ${matrixDates.length} 天） · 筛选范围：${groupFilterLabel}（${filteredEngineers.length} 人）`,
      fileBase: `医工科团队排班表_${start}_至_${end}`,
      orientation: 'landscape' as const
    };
  }, [
    mode,
    selectedHolidayId,
    selectedYear,
    yearPeriods,
    holidaySummaryRows.length,
    activeHolidayPeriods,
    personalMonthDate,
    selectedEngineer,
    matrixDates,
    todayISO,
    groupFilterLabel,
    filteredEngineers.length
  ]);

  if (!isOpen) return null;

  // ==================== 1. 直接打印（隐藏同源 iframe，避免弹窗拦截且完美 A4 排版） ====================
  const handleDirectPrint = () => {
    const sheetEl = printSheetRef.current;
    if (!sheetEl || isPrinting) return;
    setIsPrinting(true);

    try {
      const iframe = document.createElement('iframe');
      iframe.style.position = 'fixed';
      iframe.style.right = '0';
      iframe.style.bottom = '0';
      iframe.style.width = '0';
      iframe.style.height = '0';
      iframe.style.border = '0';
      iframe.setAttribute('aria-hidden', 'true');
      document.body.appendChild(iframe);

      const pageOrientation = documentMeta.orientation === 'portrait' ? 'portrait' : 'landscape';
      const printHtml = `<!DOCTYPE html>
<html lang="zh-CN">
<head>
  <meta charset="UTF-8" />
  <title>${documentMeta.title}</title>
  <style>
    @page { size: A4 ${pageOrientation}; margin: 9mm; }
    * { box-sizing: border-box; -webkit-print-color-adjust: exact !important; print-color-adjust: exact !important; }
    body {
      margin: 0;
      padding: 0;
      background: #ffffff;
      color: #1D1D1F;
      font-family: -apple-system, BlinkMacSystemFont, "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", "Noto Sans SC", sans-serif;
      font-size: 11px;
      line-height: 1.45;
    }
    table { width: 100%; border-collapse: collapse; table-layout: auto; }
    th, td { border: 1px solid #D2D2D7; padding: 4px 5px; vertical-align: middle; }
    th { background: #F5F5F7; font-weight: 600; color: #1D1D1F; }
    .print-title { font-size: 17px; font-weight: 700; text-align: center; letter-spacing: 0.02em; color: #1D1D1F; margin: 0; }
    .print-hospital { font-size: 11px; text-align: center; color: #6E6E73; margin-bottom: 3px; letter-spacing: 0.08em; }
    .print-subtitle { font-size: 11px; text-align: center; color: #515154; margin-top: 4px; }
    .print-section-title { font-size: 12px; font-weight: 700; color: #1D1D1F; margin: 12px 0 6px; display: flex; align-items: center; justify-content: space-between; }
    .print-legend { display: flex; flex-wrap: wrap; gap: 12px; font-size: 10px; color: #515154; margin: 8px 0; padding: 6px 10px; background: #FBFBFD; border: 1px solid #E5E5EA; border-radius: 6px; }
    .print-footer { margin-top: 14px; padding-top: 8px; border-top: 1px solid #D2D2D7; display: flex; justify-content: space-between; font-size: 10.5px; color: #515154; }
    .mono { font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-variant-numeric: tabular-nums; }
    .nowrap { white-space: nowrap; }
    .text-center { text-align: center; }
    .text-left { text-align: left; }
    .holiday-hdr { background: #FFF1F2 !important; color: #BE123C !important; }
    .adjusted-hdr { background: #EEF2FF !important; color: #3730A3 !important; }
    .weekend-hdr { background: #FFFBEB !important; color: #B45309 !important; }
    .group-row td { background: #F5F5F7 !important; font-weight: 600; color: #1D1D1F; text-align: left; }
    tr { page-break-inside: avoid; }
  </style>
</head>
<body>
  ${sheetEl.innerHTML}
</body>
</html>`;

      const doc = iframe.contentWindow?.document;
      if (!doc) {
        document.body.removeChild(iframe);
        setIsPrinting(false);
        return;
      }
      doc.open();
      doc.write(printHtml);
      doc.close();

      setTimeout(() => {
        try {
          iframe.contentWindow?.focus();
          iframe.contentWindow?.print();
        } finally {
          setTimeout(() => {
            if (iframe.parentNode) iframe.parentNode.removeChild(iframe);
            setIsPrinting(false);
          }, 800);
        }
      }, 260);
    } catch (err) {
      console.error('排班打印失败:', err);
      setIsPrinting(false);
      onShowToast?.('触发浏览器打印失败，请尝试先导出 PDF 文件再打印', 'warning');
    }
  };

  // ==================== 2. 导出高清晰度多页自适应 PDF ====================
  const handleExportPdf = async () => {
    const sheetEl = printSheetRef.current;
    if (!sheetEl || isExportingPdf) return;
    setIsExportingPdf(true);

    try {
      let imgData: string;
      try {
        imgData = await toJpeg(sheetEl, {
          quality: 0.96,
          pixelRatio: 2,
          backgroundColor: '#ffffff',
          cacheBust: true,
          skipFonts: true,
          fontEmbedCSS: ''
        });
      } catch {
        // 兜底使用 html2canvas 截图，确保任意浏览器下都能稳定导出中文 PDF
        const canvas = await html2canvas(sheetEl, {
          scale: 2,
          backgroundColor: '#ffffff',
          useCORS: true,
          logging: false
        });
        imgData = canvas.toDataURL('image/jpeg', 0.95);
      }

      const img = new Image();
      img.src = imgData;
      await new Promise<void>((resolve, reject) => {
        img.onload = () => resolve();
        img.onerror = () => reject(new Error('排班表图像渲染失败'));
      });

      const pdf = new jsPDF({
        orientation: documentMeta.orientation,
        unit: 'mm',
        format: 'a4',
        compress: true
      });

      const pageW = pdf.internal.pageSize.getWidth();
      const pageH = pdf.internal.pageSize.getHeight();
      const margin = 8;
      const printableW = pageW - margin * 2;
      const printableH = pageH - margin * 2;

      const scaledH = (img.naturalHeight * printableW) / img.naturalWidth;

      if (scaledH <= printableH) {
        pdf.addImage(imgData, 'JPEG', margin, margin, printableW, scaledH);
      } else {
        // 超出单页高度时，按 A4 可打印高度精准切片分页，防止内容被压缩模糊或截断
        const pxPerMm = img.naturalWidth / printableW;
        const pageSlicePxH = Math.floor(printableH * pxPerMm);
        let offsetY = 0;
        let pageIndex = 0;

        while (offsetY < img.naturalHeight) {
          const sliceH = Math.min(pageSlicePxH, img.naturalHeight - offsetY);
          const sliceCanvas = document.createElement('canvas');
          sliceCanvas.width = img.naturalWidth;
          sliceCanvas.height = sliceH;
          const ctx = sliceCanvas.getContext('2d');
          if (ctx) {
            ctx.fillStyle = '#ffffff';
            ctx.fillRect(0, 0, sliceCanvas.width, sliceCanvas.height);
            ctx.drawImage(
              img,
              0,
              offsetY,
              img.naturalWidth,
              sliceH,
              0,
              0,
              img.naturalWidth,
              sliceH
            );
            const sliceData = sliceCanvas.toDataURL('image/jpeg', 0.95);
            if (pageIndex > 0) pdf.addPage();
            const sliceMmH = sliceH / pxPerMm;
            pdf.addImage(sliceData, 'JPEG', margin, margin, printableW, sliceMmH);
          }
          offsetY += sliceH;
          pageIndex++;
        }
      }

      const safeFileName = `${documentMeta.fileBase.replace(/[\\/:*?"<>|]/g, '_')}.pdf`;
      pdf.save(safeFileName);
      onShowToast?.(`已成功导出 PDF：${safeFileName}`, 'success');
    } catch (err) {
      console.error('导出排班 PDF 失败:', err);
      onShowToast?.('导出 PDF 遇到异常，请使用「直接打印」选择“另存为 PDF”', 'warning');
    } finally {
      setIsExportingPdf(false);
    }
  };

  // ==================== 3. 导出法定节假日 / 常规排班 CSV ====================
  const handleExportCsv = () => {
    if (mode === 'statutory_holiday') {
      const headers = [
        '日期',
        '星期',
        '法定节假日',
        '日期属性',
        '24H应急主值',
        '主值技术组',
        '主值联系电话',
        '专科二线备班',
        '备班技术组',
        '备班联系电话',
        '当日在岗人数',
        '休假人数',
        '重点保障片区与备注'
      ];
      const rows = holidaySummaryRows.map(r => [
        r.dateISO,
        r.weekdayLabel,
        r.holidayName,
        r.dayTypeLabel,
        r.primaryName,
        r.primaryGroup,
        r.primaryPhone,
        r.backupName,
        r.backupGroup,
        r.backupPhone,
        `${r.onDutyCount}人`,
        `${r.restCount}人`,
        r.pmTasks.length > 0 ? `${r.dutyAreaSummary}；维保：${r.pmTasks.join(' / ')}` : r.dutyAreaSummary
      ]);
      exportRowsToCsv(`${documentMeta.fileBase}.csv`, headers, rows);
      onShowToast?.('已导出国家法定节假日排班表 CSV', 'success');
      return;
    }

    if (mode === 'personal_monthly') {
      const headers = ['日期', '星期', '法定节假识别', '班次类型', '时段', '工时(h)', '责任片区/维保任务', '备注'];
      const rows = personalMonthDates.map(d => {
        const sh = shiftLookup.get(`${selectedEngineer.id}__${d}`);
        const code = sh?.shiftType || 'rest';
        const meta = SHIFT_TYPE_META[code];
        const cal = getChinaCalendarDayInfo(d);
        return [
          d,
          WEEKDAY_LABELS[getWeekdayOfISO(d)],
          cal.shortTag || (cal.dayKind === 'weekend' ? '周末' : '工作日'),
          meta.label,
          meta.timeRange,
          String(meta.hours),
          sh?.pmTaskTitle || sh?.dutyArea || '—',
          sh?.notes || ''
        ];
      });
      exportRowsToCsv(`${documentMeta.fileBase}.csv`, headers, rows);
      onShowToast?.('已导出工程师个人月度排班表 CSV', 'success');
      return;
    }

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
    exportRowsToCsv(`${documentMeta.fileBase}.csv`, headers, rows);
    onShowToast?.('已导出团队排班表 CSV', 'success');
  };

  const printedAtStr = new Date().toISOString().slice(0, 16).replace('T', ' ');

  return (
    <div className="fixed inset-0 z-50 bg-black/45 backdrop-blur-xs flex items-center justify-center p-3 sm:p-5">
      <div className="bg-[var(--app-surface)] border border-[var(--app-border)] rounded-2xl w-full max-w-6xl h-[90vh] shadow-2xl flex flex-col overflow-hidden">
        {/* 顶部固定操作条 */}
        <div className="px-5 py-3.5 border-b border-[var(--app-border)] shrink-0 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-8 h-8 rounded-xl bg-[var(--app-surface-subtle)] border border-[var(--app-border-subtle)] flex items-center justify-center text-[var(--app-accent)] shrink-0">
              <Printer className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h3 className="text-sm font-semibold text-[var(--app-text)]">
                排班表打印与 PDF / 法定假期导出中心
              </h3>
              <p className="text-xs text-[var(--app-text-muted)]">
                支持 A4 横版/竖版直接打印、高清晰度 PDF 下载，内置 2025–2027 中国国家法定节假日与调休补班日历
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0 flex-wrap">
            <button
              type="button"
              onClick={handleExportCsv}
              className="px-3 py-1.5 rounded-lg border border-[var(--app-border)] bg-[var(--app-surface)] hover:bg-[var(--app-surface-subtle)] text-xs font-medium text-[var(--app-text)] flex items-center gap-1.5 cursor-pointer transition"
            >
              <Download className="w-3.5 h-3.5" />
              <span>导出 CSV</span>
            </button>
            <button
              type="button"
              disabled={isExportingPdf}
              onClick={handleExportPdf}
              className="px-3.5 py-1.5 rounded-lg border border-[#059669]/30 bg-[#059669]/[0.10] hover:opacity-90 text-xs font-semibold text-[#047857] dark:text-[#34D399] flex items-center gap-1.5 cursor-pointer transition disabled:opacity-50"
            >
              {isExportingPdf ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <FileDown className="w-3.5 h-3.5" />
              )}
              <span>{isExportingPdf ? '正在生成 PDF...' : '导出 PDF'}</span>
            </button>
            <button
              type="button"
              disabled={isPrinting}
              onClick={handleDirectPrint}
              className="px-3.5 py-1.5 rounded-lg bg-[var(--app-accent-solid)] hover:opacity-92 text-xs font-semibold text-white flex items-center gap-1.5 cursor-pointer transition disabled:opacity-50"
            >
              <Printer className="w-3.5 h-3.5" />
              <span>{isPrinting ? '准备打印...' : '直接打印'}</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-lg text-[var(--app-text-muted)] hover:text-[var(--app-text)] hover:bg-[var(--app-surface-subtle)] cursor-pointer"
              title="关闭"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* 模式切换与法定假期筛选条（固定不滚动） */}
        <div className="px-5 py-2.5 border-b border-[var(--app-border-subtle)] bg-[var(--app-surface-subtle)]/60 shrink-0 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-1 p-0.5 bg-[var(--app-surface)] border border-[var(--app-border)] rounded-xl">
            {(
              [
                { id: 'statutory_holiday', label: '国家法定假期排班专表', icon: Flag },
                { id: 'team_matrix', label: '当前团队排班表', icon: Users },
                { id: 'personal_monthly', label: `个人月度排班 (${selectedEngineer.name})`, icon: User }
              ] as const
            ).map(item => {
              const Icon = item.icon;
              const active = mode === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setMode(item.id)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-medium flex items-center gap-1.5 transition cursor-pointer whitespace-nowrap ${
                    active
                      ? 'bg-[var(--app-accent-soft)] text-[var(--app-accent)] font-semibold'
                      : 'text-[var(--app-text-secondary)] hover:text-[var(--app-text)]'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  <span>{item.label}</span>
                </button>
              );
            })}
          </div>

          {mode === 'statutory_holiday' && (
            <div className="flex items-center gap-2 flex-wrap text-xs">
              <select
                value={selectedYear}
                onChange={e => setSelectedYear(Number(e.target.value))}
                className="px-2.5 py-1.5 rounded-lg border border-[var(--app-border)] bg-[var(--app-surface)] text-[var(--app-text)] font-mono cursor-pointer"
              >
                {SUPPORTED_HOLIDAY_YEARS.map(y => (
                  <option key={y} value={y}>
                    {y}年法定假日
                  </option>
                ))}
              </select>

              <select
                value={selectedHolidayId}
                onChange={e => setSelectedHolidayId(e.target.value)}
                className="px-2.5 py-1.5 rounded-lg border border-[var(--app-border)] bg-[var(--app-surface)] text-[var(--app-text)] cursor-pointer"
              >
                {yearPeriods.map(p => (
                  <option key={p.id} value={p.id}>
                    {p.holidayName}（{p.startDate.slice(5)} ~ {p.endDate.slice(5)} · {p.dayCount}天）
                  </option>
                ))}
                <option value="ALL_YEAR">
                  {selectedYear}年全年国家法定节假日汇总 ({yearPeriods.reduce((s, p) => s + p.dayCount, 0)}天)
                </option>
              </select>

              <label className="inline-flex items-center gap-1.5 text-[var(--app-text-secondary)] cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={includeAdjustedWorkdays}
                  onChange={e => setIncludeAdjustedWorkdays(e.target.checked)}
                  className="rounded border-[var(--app-border)]"
                />
                <span>含调休补班日</span>
              </label>

              {selectedHolidayId !== 'ALL_YEAR' && activeHolidayPeriods[0] && onJumpToHolidayInMatrix && (
                <button
                  type="button"
                  onClick={() => {
                    onJumpToHolidayInMatrix(activeHolidayPeriods[0].startDate);
                    onClose();
                  }}
                  className="px-2.5 py-1.5 rounded-lg border border-[var(--app-accent-border)] bg-[var(--app-accent-soft)] text-[var(--app-accent)] font-medium inline-flex items-center gap-1 cursor-pointer hover:opacity-90"
                >
                  <MapPin className="w-3.5 h-3.5" />
                  <span>在矩阵中微调此假期排班</span>
                </button>
              )}
            </div>
          )}

          {mode !== 'statutory_holiday' && (
            <div className="text-xs text-[var(--app-text-muted)] flex items-center gap-1.5">
              <Calendar className="w-3.5 h-3.5" />
              <span>已自动标注周期内的中国国家法定节假日（休）与调休补班日（班）</span>
            </div>
          )}
        </div>

        {/* 中央可滚动 A4 纸张实时预览区 */}
        <div className="flex-1 min-h-0 overflow-auto bg-[#E5E7EB]/60 dark:bg-black/35 p-4 sm:p-6">
          <div
            ref={printSheetRef}
            className="mx-auto bg-white text-[#1D1D1F] rounded-xl shadow-lg border border-[#D2D2D7] p-6 sm:p-7"
            style={{
              width: documentMeta.orientation === 'portrait' ? '794px' : '1080px',
              maxWidth: '100%'
            }}
          >
            {/* 公文表头 */}
            <div className="print-hospital text-center text-[11px] text-[#6E6E73] tracking-widest">
              五莲县人民医院 · 医学工程科（医疗装备应急保障中心）
            </div>
            <h2 className="print-title text-center text-[18px] font-bold text-[#1D1D1F] mt-0.5 tracking-tight">
              {documentMeta.title}
            </h2>
            <div className="print-subtitle text-center text-[11px] text-[#515154] mt-1">
              {documentMeta.subtitle}
            </div>

            {/* 班次图例条 */}
            <div className="print-legend mt-3 mb-3 px-3 py-1.5 bg-[#FBFBFD] border border-[#E5E5EA] rounded-md flex flex-wrap items-center justify-between gap-2 text-[10px] text-[#515154]">
              <div className="flex flex-wrap items-center gap-3">
                {SHIFT_TYPE_ORDER.map(code => {
                  const st = PRINT_SHIFT_STYLE[code];
                  return (
                    <span key={code} className="inline-flex items-center gap-1">
                      <span
                        className="inline-block px-1.5 py-0.5 rounded font-semibold"
                        style={{ backgroundColor: st.bg, color: st.color, border: '1px solid #E5E5EA' }}
                      >
                        {st.short}
                      </span>
                      <span>{st.label}</span>
                    </span>
                  );
                })}
              </div>
              <div className="flex items-center gap-3">
                <span className="font-semibold text-[#BE123C]">[节日·休] 国家法定假日</span>
                <span className="font-semibold text-[#3730A3]">[补班·班] 法定调休补班</span>
              </div>
            </div>

            {/* ==================== 预览体 1: 国家法定节假日排班专表 ==================== */}
            {mode === 'statutory_holiday' && (
              <div className="space-y-4">
                <div>
                  <div className="print-section-title text-xs font-bold text-[#1D1D1F] mb-1.5 flex items-center justify-between">
                    <span>一、国家法定节假日 24H 应急值守及联络表</span>
                    <span className="text-[10.5px] font-normal text-[#6E6E73]">
                      应急响应要求：P1 急救生命支持设备 15 分钟到场，值班手机 24 小时保持畅通
                    </span>
                  </div>
                  <table className="w-full border-collapse text-[11px]">
                    <thead>
                      <tr className="bg-[#F5F5F7]">
                        <th className="border border-[#D2D2D7] px-2 py-1.5 text-center whitespace-nowrap">日期</th>
                        <th className="border border-[#D2D2D7] px-2 py-1.5 text-center whitespace-nowrap">星期</th>
                        <th className="border border-[#D2D2D7] px-2 py-1.5 text-center whitespace-nowrap">法定节日</th>
                        <th className="border border-[#D2D2D7] px-2 py-1.5 text-center whitespace-nowrap">属性</th>
                        <th className="border border-[#D2D2D7] px-2 py-1.5 text-left whitespace-nowrap">24H 应急主值（技术组 / 电话）</th>
                        <th className="border border-[#D2D2D7] px-2 py-1.5 text-left whitespace-nowrap">专科二线备班（技术组 / 电话）</th>
                        <th className="border border-[#D2D2D7] px-2 py-1.5 text-center whitespace-nowrap">在岗/休假</th>
                        <th className="border border-[#D2D2D7] px-2 py-1.5 text-left">重点保障片区与交接要求</th>
                      </tr>
                    </thead>
                    <tbody>
                      {holidaySummaryRows.map(row => {
                        const isAdjusted = row.dayTypeLabel.includes('补班');
                        return (
                          <tr key={row.dateISO}>
                            <td className="border border-[#D2D2D7] px-2 py-1.5 text-center font-mono mono whitespace-nowrap font-semibold">
                              {row.dateISO}
                            </td>
                            <td className="border border-[#D2D2D7] px-2 py-1.5 text-center whitespace-nowrap">
                              {row.weekdayLabel}
                            </td>
                            <td
                              className={`border border-[#D2D2D7] px-2 py-1.5 text-center whitespace-nowrap font-semibold ${
                                isAdjusted
                                  ? 'adjusted-hdr bg-[#EEF2FF] text-[#3730A3]'
                                  : 'holiday-hdr bg-[#FFF1F2] text-[#BE123C]'
                              }`}
                            >
                              {row.holidayName}
                            </td>
                            <td className="border border-[#D2D2D7] px-2 py-1.5 text-center whitespace-nowrap text-[10.5px] text-[#515154]">
                              {isAdjusted ? '调休补班' : '法定假日'}
                            </td>
                            <td className="border border-[#D2D2D7] px-2 py-1.5 text-left whitespace-nowrap">
                              <span className="font-bold text-[#C2410C]">{row.primaryName}</span>
                              <span className="text-[10px] text-[#6E6E73] ml-1">
                                ({row.primaryGroup.replace(/技术组|组/, '')}组)
                              </span>
                              <div className="font-mono mono text-[10px] text-[#1D1D1F]">{row.primaryPhone}</div>
                            </td>
                            <td className="border border-[#D2D2D7] px-2 py-1.5 text-left whitespace-nowrap">
                              <span className="font-bold text-[#6D28D9]">{row.backupName}</span>
                              <span className="text-[10px] text-[#6E6E73] ml-1">
                                ({row.backupGroup.replace(/技术组|组/, '')}组)
                              </span>
                              <div className="font-mono mono text-[10px] text-[#1D1D1F]">{row.backupPhone}</div>
                            </td>
                            <td className="border border-[#D2D2D7] px-2 py-1.5 text-center font-mono mono whitespace-nowrap">
                              <span className="font-semibold text-[#047857]">{row.onDutyCount}</span> / {row.restCount}
                            </td>
                            <td className="border border-[#D2D2D7] px-2 py-1.5 text-left text-[10.5px] text-[#3A3A3C]">
                              <div>{row.dutyAreaSummary}</div>
                              {row.pmTasks.length > 0 && (
                                <div className="text-[#047857] mt-0.5">维保：{row.pmTasks.join('；')}</div>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>

                {/* 单一法定假期模式下，附带科室全员排班矩阵，便于直接张贴与院办备案 */}
                {singleHolidayMatrixDates.length > 0 && (
                  <div>
                    <div className="print-section-title text-xs font-bold text-[#1D1D1F] mb-1.5 flex items-center justify-between">
                      <span>二、医学工程科全员假期排班矩阵明细</span>
                      <span className="text-[10.5px] font-normal text-[#6E6E73]">
                        全科共 {engineers.length} 名医工工程师 · 交接班时间 08:00
                      </span>
                    </div>
                    <table className="w-full border-collapse text-[10.5px]">
                      <thead>
                        <tr className="bg-[#F5F5F7]">
                          <th className="border border-[#D2D2D7] px-2 py-1.5 text-left whitespace-nowrap">技术组 / 工程师</th>
                          <th className="border border-[#D2D2D7] px-2 py-1.5 text-center whitespace-nowrap">联系电话</th>
                          {singleHolidayMatrixDates.map(d => {
                            const cal = getChinaCalendarDayInfo(d);
                            return (
                              <th
                                key={d}
                                className={`border border-[#D2D2D7] px-1.5 py-1 text-center whitespace-nowrap ${
                                  cal.isStatutoryHoliday
                                    ? 'holiday-hdr bg-[#FFF1F2] text-[#BE123C]'
                                    : cal.isAdjustedWorkday
                                    ? 'adjusted-hdr bg-[#EEF2FF] text-[#3730A3]'
                                    : ''
                                }`}
                              >
                                <div className="font-mono mono font-bold">{d.slice(5)}</div>
                                <div className="text-[9.5px] font-normal">
                                  {WEEKDAY_LABELS[getWeekdayOfISO(d)]}
                                  {cal.shortTag ? ` · ${cal.shortTag}` : ''}
                                </div>
                              </th>
                            );
                          })}
                        </tr>
                      </thead>
                      <tbody>
                        {engineers.map(eng => (
                          <tr key={eng.id}>
                            <td className="border border-[#D2D2D7] px-2 py-1 whitespace-nowrap">
                              <span className="font-semibold text-[#1D1D1F]">{eng.name}</span>
                              <span className="text-[9.5px] text-[#6E6E73] ml-1">
                                ({eng.group.replace(/技术组|组/, '')}组)
                              </span>
                            </td>
                            <td className="border border-[#D2D2D7] px-2 py-1 text-center font-mono mono text-[10px] whitespace-nowrap">
                              {eng.phone}
                            </td>
                            {singleHolidayMatrixDates.map(d => {
                              const entry = shiftLookup.get(`${eng.id}__${d}`);
                              const code: DutyShiftTypeCode = entry?.shiftType || 'rest';
                              const st = PRINT_SHIFT_STYLE[code];
                              return (
                                <td
                                  key={d}
                                  className="border border-[#D2D2D7] px-1 py-1 text-center whitespace-nowrap"
                                  style={{ backgroundColor: st.bg, color: st.color }}
                                >
                                  <div className="font-semibold">{st.short}</div>
                                </td>
                              );
                            })}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            )}

            {/* ==================== 预览体 2: 常规周期团队排班矩阵 ==================== */}
            {mode === 'team_matrix' && (
              <div>
                <table className="w-full border-collapse text-[10px]">
                  <thead>
                    <tr className="bg-[#F5F5F7]">
                      <th className="border border-[#D2D2D7] px-2 py-1.5 text-left whitespace-nowrap">
                        工程师 / 技术组
                      </th>
                      <th className="border border-[#D2D2D7] px-1.5 py-1.5 text-center whitespace-nowrap">
                        电话
                      </th>
                      {matrixDates.map(dateISO => {
                        const cal = getChinaCalendarDayInfo(dateISO);
                        const dow = getWeekdayOfISO(dateISO);
                        const hdrClass = cal.isStatutoryHoliday
                          ? 'holiday-hdr bg-[#FFF1F2] text-[#BE123C]'
                          : cal.isAdjustedWorkday
                          ? 'adjusted-hdr bg-[#EEF2FF] text-[#3730A3]'
                          : cal.dayKind === 'weekend'
                          ? 'weekend-hdr bg-[#FFFBEB] text-[#B45309]'
                          : 'bg-[#F5F5F7] text-[#1D1D1F]';
                        return (
                          <th
                            key={dateISO}
                            className={`border border-[#D2D2D7] px-1 py-1 text-center whitespace-nowrap ${hdrClass}`}
                          >
                            <div className="font-mono mono font-bold">
                              {matrixDates.length > 16 ? dateISO.slice(8) : dateISO.slice(5)}
                            </div>
                            <div className="text-[9px] font-normal leading-tight">
                              {cal.shortTag || WEEKDAY_LABELS[dow].replace('周', '')}
                            </div>
                          </th>
                        );
                      })}
                    </tr>
                  </thead>
                  <tbody>
                    {filteredEngineers.map((eng, idx) => {
                      const prevGroup = idx > 0 ? filteredEngineers[idx - 1].group : null;
                      const showGroupRow = prevGroup !== eng.group;
                      return (
                        <React.Fragment key={eng.id}>
                          {showGroupRow && (
                            <tr className="group-row bg-[#F5F5F7]">
                              <td
                                colSpan={matrixDates.length + 2}
                                className="border border-[#D2D2D7] px-2 py-1 font-semibold text-[#1D1D1F] text-left"
                              >
                                {eng.group}
                              </td>
                            </tr>
                          )}
                          <tr>
                            <td className="border border-[#D2D2D7] px-2 py-1 whitespace-nowrap font-semibold text-[#1D1D1F]">
                              {eng.name}
                              <span className="font-mono text-[9px] font-normal text-[#6E6E73] ml-1">
                                {eng.employeeNo}
                              </span>
                            </td>
                            <td className="border border-[#D2D2D7] px-1.5 py-1 text-center font-mono mono text-[9.5px] whitespace-nowrap text-[#515154]">
                              {eng.phone}
                            </td>
                            {matrixDates.map(dateISO => {
                              const entry = shiftLookup.get(`${eng.id}__${dateISO}`);
                              const code: DutyShiftTypeCode = entry?.shiftType || 'rest';
                              const st = PRINT_SHIFT_STYLE[code];
                              return (
                                <td
                                  key={dateISO}
                                  className="border border-[#D2D2D7] px-0.5 py-1 text-center whitespace-nowrap"
                                  style={{ backgroundColor: st.bg, color: st.color }}
                                >
                                  <div className="font-semibold">{st.short}</div>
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
            )}

            {/* ==================== 预览体 3: 工程师个人月度排班表 ==================== */}
            {mode === 'personal_monthly' && (
              <div className="space-y-3">
                <div className="grid grid-cols-5 gap-2 text-center border border-[#D2D2D7] rounded-md p-2 bg-[#FBFBFD] text-[11px]">
                  <div>
                    <div className="text-[10px] text-[#6E6E73]">当月总工时</div>
                    <div className="font-mono mono font-bold text-[#1D1D1F]">{personalMonthStats.totalHours}h</div>
                  </div>
                  <div>
                    <div className="text-[10px] text-[#6E6E73]">在岗天数</div>
                    <div className="font-mono mono font-bold text-[#0055AA]">{personalMonthStats.workingDays}天</div>
                  </div>
                  <div>
                    <div className="text-[10px] text-[#6E6E73]">夜/假 24H 主值</div>
                    <div className="font-mono mono font-bold text-[#B45309]">{personalMonthStats.oncallCount}班</div>
                  </div>
                  <div>
                    <div className="text-[10px] text-[#6E6E73]">定期维保专班</div>
                    <div className="font-mono mono font-bold text-[#047857]">{personalMonthStats.pmCount}班</div>
                  </div>
                  <div>
                    <div className="text-[10px] text-[#6E6E73]">法定假日值守</div>
                    <div className="font-mono mono font-bold text-[#BE123C]">{personalMonthStats.holidayDutyCount}天</div>
                  </div>
                </div>

                <table className="w-full border-collapse text-[10.5px]">
                  <thead>
                    <tr className="bg-[#F5F5F7]">
                      <th className="border border-[#D2D2D7] px-2 py-1 text-center whitespace-nowrap">日期</th>
                      <th className="border border-[#D2D2D7] px-2 py-1 text-center whitespace-nowrap">星期 / 法定假日</th>
                      <th className="border border-[#D2D2D7] px-2 py-1 text-center whitespace-nowrap">班次</th>
                      <th className="border border-[#D2D2D7] px-2 py-1 text-center whitespace-nowrap">值班时段</th>
                      <th className="border border-[#D2D2D7] px-2 py-1 text-left">责任片区 / 定期维保任务</th>
                    </tr>
                  </thead>
                  <tbody>
                    {personalMonthDates.map(d => {
                      const entry = shiftLookup.get(`${selectedEngineer.id}__${d}`);
                      const code: DutyShiftTypeCode = entry?.shiftType || 'rest';
                      const st = PRINT_SHIFT_STYLE[code];
                      const meta = SHIFT_TYPE_META[code];
                      const cal = getChinaCalendarDayInfo(d);
                      return (
                        <tr key={d}>
                          <td className="border border-[#D2D2D7] px-2 py-1 text-center font-mono mono whitespace-nowrap">
                            {d}
                          </td>
                          <td
                            className={`border border-[#D2D2D7] px-2 py-1 text-center whitespace-nowrap ${
                              cal.isStatutoryHoliday
                                ? 'holiday-hdr bg-[#FFF1F2] text-[#BE123C] font-semibold'
                                : cal.isAdjustedWorkday
                                ? 'adjusted-hdr bg-[#EEF2FF] text-[#3730A3] font-semibold'
                                : ''
                            }`}
                          >
                            {WEEKDAY_LABELS[getWeekdayOfISO(d)]}
                            {cal.shortTag ? ` · ${cal.shortTag}` : ''}
                          </td>
                          <td
                            className="border border-[#D2D2D7] px-2 py-1 text-center whitespace-nowrap font-semibold"
                            style={{ backgroundColor: st.bg, color: st.color }}
                          >
                            {st.label}
                          </td>
                          <td className="border border-[#D2D2D7] px-2 py-1 text-center font-mono mono whitespace-nowrap text-[#515154]">
                            {meta.timeRange}
                          </td>
                          <td className="border border-[#D2D2D7] px-2 py-1 text-left text-[#3A3A3C]">
                            {entry?.pmTaskTitle || entry?.dutyArea || '—'}
                            {entry?.notes ? `（${entry.notes}）` : ''}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}

            {/* 医院制式底部签字备案栏 */}
            <div className="print-footer mt-4 pt-2.5 border-t border-[#D2D2D7] flex flex-wrap items-center justify-between gap-4 text-[10.5px] text-[#515154]">
              <div>制表人：{operatorName}</div>
              <div>科室负责人审核签字：________________</div>
              <div>院办 / 医务科备案签收：________________</div>
              <div className="font-mono mono">打印/导出时间：{printedAtStr}</div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
