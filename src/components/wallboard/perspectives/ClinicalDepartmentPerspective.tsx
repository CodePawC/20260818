import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  CheckCircle2,
  ChevronRight,
  Layers,
  LayoutGrid,
  List,
  LucideIcon,
  X,
} from 'lucide-react';
import { MedicalEquipment } from '../../../types';
import {
  EngineeringWorkOrder,
  FaultCategory,
  WorkOrderStatus,
} from '../../../types/dispatchTypes';
import {
  FAULT_CAUSE_CATALOG,
  NORMAL_STATUS_VISUAL,
  getFaultCauseMeta,
  inferFaultCategoryFromText,
} from '../../../utils/faultCauseRegistry';
import { getDepartmentMasterInfo } from '../../../utils/masterData';
import { WallboardDepartmentMode } from '../../../utils/wallboardSettingsStore';
import { WallboardPerspectiveSharedProps } from '../WallboardPerspectiveCharts';

export interface ClinicalDepartmentPerspectiveProps extends WallboardPerspectiveSharedProps {
  targetDepartment: string;
  availableDepartments: string[];
  priorityDepartments: string[];
  departmentMode: WallboardDepartmentMode;
  onSelectDepartment: (dept: string) => void;
  onToggleDepartmentMode: (mode: WallboardDepartmentMode) => void;
}

export type FaultCauseIconKey = FaultCategory | 'normal';

interface FaultCauseVisual {
  key: FaultCauseIconKey;
  label: string;
  Icon: LucideIcon;
  color: string;
  bg: string;
  border: string;
}

type WallboardViewStyle = 'category' | 'list' | 'grid';
type DeviceFilterMode = 'all' | 'fault' | 'maintenance' | 'attention' | 'normal';

interface EnrichedDeviceItem {
  eq: MedicalEquipment;
  level2Name: string;
  activeOrder?: EngineeringWorkOrder;
  cause: {
    visual: FaultCauseVisual;
    detailText: string;
    historyVisual?: FaultCauseVisual;
    historyCount: number;
  };
  calDueSoon: boolean;
  isOveraged: boolean;
  healthScore: number;
  needsAttention: boolean;
  priceWan: number;
  statusPriority: number;
}

interface Level2CategoryGroup {
  key: string;
  name: string;
  level1Name: string;
  devices: EnrichedDeviceItem[];
  totalCount: number;
  normalCount: number;
  faultCount: number;
  maintCount: number;
  attentionCount: number;
  intactRate: number;
  avgHealth: number;
  totalValueWan: number;
  primaryVisual: FaultCauseVisual;
  activeFaultVisuals: Array<{ visual: FaultCauseVisual; count: number }>;
  topHistoryVisual?: { visual: FaultCauseVisual; count: number };
  topFaultHeadline?: string;
  statusPriority: number;
}

interface CategoryGridGeometry {
  cols: number;
  rows: number;
  cellW: number;
  cellH: number;
  gap: number;
  needsScroll: boolean;
  density: 'expanded' | 'standard' | 'compact';
}

interface FlatListGeometry {
  cols: number;
  rowsPerCol: number;
  colW: number;
  rowH: number;
  gap: number;
  headerH: number;
  needsScroll: boolean;
  detailLevel: 'full' | 'standard' | 'compact' | 'dense';
}

interface FlatGridGeometry {
  cols: number;
  rows: number;
  cellW: number;
  cellH: number;
  gap: number;
  needsScroll: boolean;
  cellDensity: 'standard' | 'compact' | 'micro_two_line' | 'micro_one_line';
}

function cleanCategoryLabel(raw?: string): string {
  const text = (raw || '').trim();
  if (!text) return '未分类医疗设备';
  // 去掉类似 "99-01-01 " 的内部编号前缀，大屏更易读
  return text.replace(/^\d{2}(?:-\d{2}){1,2}\s+/, '').trim() || text;
}

/**
 * 二级分类一屏自适应网格求解器：全院所有科室二级分类数均在 1~31 类之间，
 * 自动按分类数量和实际可视宽高计算最佳列数与卡片高度，确保 100% 科室一屏舒适全览。
 */
function solveCategoryGrid(
  groupCount: number,
  width: number,
  height: number
): CategoryGridGeometry {
  const safeCount = Math.max(1, groupCount);
  const w = Math.max(360, width);
  const h = Math.max(240, height);

  if (safeCount <= 6) {
    const gap = 10;
    const cols = safeCount === 1 ? 1 : safeCount <= 4 ? 2 : w >= 1060 ? 3 : 2;
    const rows = Math.ceil(safeCount / cols);
    const rawH = Math.floor((h - gap * (rows - 1)) / rows);
    const needsScroll = rawH < 156;
    const cellH = needsScroll ? 180 : Math.min(340, rawH);
    const cellW = Math.floor((w - gap * (cols - 1)) / cols);
    return { cols, rows, cellW, cellH, gap, needsScroll, density: 'expanded' };
  }

  if (safeCount <= 15) {
    const gap = 8;
    const maxCols = Math.max(2, Math.min(4, Math.floor((w + gap) / (250 + gap))));
    let bestCols = Math.min(3, maxCols);
    let bestScore = -Infinity;
    for (let c = 2; c <= maxCols; c++) {
      const r = Math.ceil(safeCount / c);
      const cw = (w - gap * (c - 1)) / c;
      const ch = (h - gap * (r - 1)) / r;
      const fits = ch >= 96;
      const score = (fits ? 1500 : ch * 12) + Math.min(ch, 155) * 4 + Math.min(cw, 360) * 0.4 - (c * r - safeCount) * 8;
      if (score > bestScore) {
        bestScore = score;
        bestCols = c;
      }
    }
    const rows = Math.ceil(safeCount / bestCols);
    const rawH = Math.floor((h - gap * (rows - 1)) / rows);
    const needsScroll = rawH < 88;
    const cellH = needsScroll ? 104 : Math.min(180, rawH);
    const cellW = Math.floor((w - gap * (bestCols - 1)) / bestCols);
    return { cols: bestCols, rows, cellW, cellH, gap, needsScroll, density: 'standard' };
  }

  // 16~35 个二级分类（如重症医学科 22 类、急诊科 24 类、检验科 28 类、麻醉手术科 31 类）
  const gap = 7;
  const maxCols = Math.max(3, Math.min(6, Math.floor((w + gap) / (205 + gap))));
  let bestCols = Math.min(4, maxCols);
  let bestScore = -Infinity;
  for (let c = 3; c <= maxCols; c++) {
    const r = Math.ceil(safeCount / c);
    const cw = (w - gap * (c - 1)) / c;
    const ch = (h - gap * (r - 1)) / r;
    const fitsComfy = ch >= 72 && cw >= 210;
    const fitsTight = ch >= 58;
    const score =
      (fitsComfy ? 2500 : fitsTight ? 1500 : ch * 20) +
      Math.min(ch, 108) * 6 +
      Math.min(cw, 280) * 0.8 -
      (c * r - safeCount) * 5;
    if (score > bestScore) {
      bestScore = score;
      bestCols = c;
    }
  }
  const rows = Math.ceil(safeCount / bestCols);
  const rawH = Math.floor((h - gap * (rows - 1)) / rows);
  const needsScroll = rawH < 56;
  const cellH = needsScroll ? 74 : Math.min(120, rawH);
  const cellW = Math.floor((w - gap * (bestCols - 1)) / bestCols);
  const density: CategoryGridGeometry['density'] = cellH >= 88 ? 'standard' : 'compact';
  return { cols: bestCols, rows, cellW, cellH, gap, needsScroll, density };
}

function solveFlatList(count: number, width: number, height: number): FlatListGeometry {
  const safeCount = Math.max(1, count);
  const w = Math.max(320, width);
  const h = Math.max(200, height);
  const headerH = safeCount > 60 ? 24 : 28;
  const gap = safeCount > 60 ? 6 : 8;
  const bodyH = Math.max(120, h - headerH - 2);

  if (safeCount <= 16) {
    const rawRowH = Math.floor(bodyH / safeCount);
    const needsScroll = rawRowH < 32;
    return {
      cols: 1,
      rowsPerCol: safeCount,
      colW: w,
      rowH: needsScroll ? 36 : Math.min(46, rawRowH),
      gap: 0,
      headerH,
      needsScroll,
      detailLevel: 'full',
    };
  }

  const maxCols = Math.max(2, Math.min(5, Math.floor((w + gap) / (235 + gap))));
  let bestCols = maxCols;
  for (let c = 2; c <= maxCols; c++) {
    const r = Math.ceil(safeCount / c);
    if (bodyH / r >= 24) {
      bestCols = c;
      break;
    }
  }
  const rowsPerCol = Math.ceil(safeCount / bestCols);
  const rawRowH = Math.floor(bodyH / rowsPerCol);
  const needsScroll = rawRowH < 21;
  const rowH = needsScroll ? 25 : Math.min(34, rawRowH);
  const colW = Math.floor((w - gap * (bestCols - 1)) / bestCols);
  const detailLevel = colW >= 420 ? 'standard' : colW >= 310 ? 'compact' : 'dense';
  return { cols: bestCols, rowsPerCol, colW, rowH, gap, headerH, needsScroll, detailLevel };
}

function solveFlatGrid(count: number, width: number, height: number): FlatGridGeometry {
  const safeCount = Math.max(1, count);
  const w = Math.max(320, width);
  const h = Math.max(200, height);
  const gap = safeCount > 60 ? 5 : 7;
  const minColW = safeCount > 60 ? 145 : 210;
  const maxCols = Math.max(2, Math.min(10, Math.floor((w + gap) / (minColW + gap))));
  let bestCols = Math.min(4, maxCols);
  let bestScore = -Infinity;
  for (let c = 2; c <= maxCols; c++) {
    const r = Math.ceil(safeCount / c);
    const cw = (w - gap * (c - 1)) / c;
    const ch = (h - gap * (r - 1)) / r;
    const score = (ch >= 46 ? 2000 : ch >= 30 ? 1200 : ch * 25) + Math.min(ch, 84) * 5 + Math.min(cw, 260) * 0.6;
    if (score > bestScore) {
      bestScore = score;
      bestCols = c;
    }
  }
  const rows = Math.ceil(safeCount / bestCols);
  const rawH = Math.floor((h - gap * (rows - 1)) / rows);
  const needsScroll = rawH < 28;
  const cellH = needsScroll ? 38 : Math.min(92, rawH);
  const cellW = Math.floor((w - gap * (bestCols - 1)) / bestCols);
  const cellDensity =
    cellH >= 68 ? 'standard' : cellH >= 48 ? 'compact' : cellH >= 38 ? 'micro_two_line' : 'micro_one_line';
  return { cols: bestCols, rows, cellW, cellH, gap, needsScroll, cellDensity };
}

function toVisual(category: FaultCategory): FaultCauseVisual {
  const m = getFaultCauseMeta(category);
  return {
    key: m.id,
    label: m.shortLabel,
    Icon: m.Icon,
    color: m.color,
    bg: m.bg,
    border: m.border,
  };
}

const NORMAL_VISUAL: FaultCauseVisual = {
  key: 'normal',
  label: NORMAL_STATUS_VISUAL.shortLabel,
  Icon: NORMAL_STATUS_VISUAL.Icon,
  color: NORMAL_STATUS_VISUAL.color,
  bg: NORMAL_STATUS_VISUAL.bg,
  border: NORMAL_STATUS_VISUAL.border,
};

const LEGEND_VISUALS: FaultCauseVisual[] = [
  ...FAULT_CAUSE_CATALOG.map((c) => toVisual(c.id)),
  NORMAL_VISUAL,
];

function resolveEquipmentCause(
  eq: MedicalEquipment,
  activeOrder?: EngineeringWorkOrder
): {
  visual: FaultCauseVisual;
  detailText: string;
  historyVisual?: FaultCauseVisual;
  historyCount: number;
} {
  const sortedRepairs = [...(eq.repairRecords || [])].sort((a, b) =>
    (b.faultDate || '').localeCompare(a.faultDate || '')
  );
  const latestRepair = sortedRepairs[0];
  const historyCount = Math.max(eq.repairCount || 0, sortedRepairs.length);

  let historyVisual: FaultCauseVisual | undefined;
  const histText = latestRepair?.faultDescription || eq.lastFaultReason || '';
  if (latestRepair?.faultCategory || histText) {
    historyVisual = toVisual(
      inferFaultCategoryFromText(histText, latestRepair?.faultCategory)
    );
  }

  if (eq.status === '故障待修' || activeOrder) {
    const subCausesText =
      activeOrder?.faultSubCauses && activeOrder.faultSubCauses.length > 0
        ? activeOrder.faultSubCauses.join(' · ')
        : '';
    const desc =
      subCausesText ||
      activeOrder?.faultAnalysis ||
      activeOrder?.faultDescription ||
      eq.lastFaultReason ||
      latestRepair?.faultDescription ||
      '临床报修待排查';
    const cat = inferFaultCategoryFromText(desc, activeOrder?.faultCategory || latestRepair?.faultCategory);
    return {
      visual: toVisual(cat),
      detailText: desc,
      historyVisual,
      historyCount,
    };
  }

  if (eq.status === '维护保养中') {
    const desc = eq.lastFaultReason || latestRepair?.repairType || '定期预防性保养 / 计量校准中';
    return {
      visual: toVisual('pm_calibration'),
      detailText: desc,
      historyVisual,
      historyCount,
    };
  }

  return {
    visual: NORMAL_VISUAL,
    detailText: eq.model || eq.sn || '运行平稳 · 状态受控',
    historyVisual,
    historyCount,
  };
}

const PROGRESS_STEPS: Array<{ key: string; label: string; statuses: WorkOrderStatus[] }> = [
  { key: 'reported', label: '科室报修', statuses: ['pending_dispatch', 'pre_dispatched'] },
  { key: 'dispatched', label: '医工派单', statuses: ['dispatched'] },
  { key: 'enroute', label: '在途抵达', statuses: ['accepted'] },
  { key: 'fixing', label: '抢修/备件', statuses: ['arrived_inspecting', 'waiting_parts'] },
  { key: 'verify', label: '待验收', statuses: ['repaired_pending_acceptance'] },
];

function getStepIndex(status: WorkOrderStatus): number {
  const idx = PROGRESS_STEPS.findIndex((s) => s.statuses.includes(status));
  return idx >= 0 ? idx : 0;
}

function normalizeDeptMatch(deptA: string, deptB: string): boolean {
  const a = (deptA || '').trim();
  const b = (deptB || '').trim();
  if (!a || !b) return false;
  return a === b || a.includes(b) || b.includes(a);
}

export const ClinicalDepartmentPerspective: React.FC<ClinicalDepartmentPerspectiveProps> = ({
  equipmentList,
  workOrders,
  activeWorkOrders,
  engineers,
  aiFleetAnalysis,
  emergencySnapshot,
  wallboardSettings,
  activeTheme,
  cardSurfaceShadow,
  kpiMetricSizeClass,
  topBandHeightPx,
  now,
  targetDepartment,
  availableDepartments,
  priorityDepartments,
  departmentMode,
  onSelectDepartment,
  onToggleDepartmentMode,
}) => {
  const accent = wallboardSettings.accentColor;
  const [viewStyle, setViewStyle] = useState<WallboardViewStyle>('category');
  const [filterMode, setFilterMode] = useState<DeviceFilterMode>('all');
  const [causeFilter, setCauseFilter] = useState<FaultCauseIconKey | null>(null);
  const [inspectedCategoryKey, setInspectedCategoryKey] = useState<string | null>(null);
  const [inspectedDeviceId, setInspectedDeviceId] = useState<string | null>(null);

  const viewportRef = useRef<HTMLDivElement | null>(null);
  const [viewportSize, setViewportSize] = useState<{ width: number; height: number }>({
    width: 1180,
    height: 620,
  });

  useEffect(() => {
    setFilterMode('all');
    setCauseFilter(null);
    setInspectedCategoryKey(null);
    setInspectedDeviceId(null);
  }, [targetDepartment]);

  useEffect(() => {
    const el = viewportRef.current;
    if (!el) return;
    const updateSize = () => {
      const rect = el.getBoundingClientRect();
      if (rect.width > 40 && rect.height > 40) {
        setViewportSize((prev) =>
          Math.abs(prev.width - rect.width) > 2 || Math.abs(prev.height - rect.height) > 2
            ? { width: Math.floor(rect.width), height: Math.floor(rect.height) }
            : prev
        );
      }
    };
    updateSize();
    const observer = new ResizeObserver(() => updateSize());
    observer.observe(el);
    return () => observer.disconnect();
  }, [viewStyle, targetDepartment]);

  const deptInfo = useMemo(
    () => getDepartmentMasterInfo(targetDepartment),
    [targetDepartment]
  );

  // Full department list with counts & level2 category counts for selector
  const deptOptions = useMemo(() => {
    const counts = new Map<string, { total: number; l2Set: Set<string> }>();
    for (const eq of equipmentList) {
      if (eq.status === '停用/报废') continue;
      const d = (eq.department || '').trim();
      if (!d) continue;
      const entry = counts.get(d) || { total: 0, l2Set: new Set<string>() };
      entry.total += 1;
      entry.l2Set.add(cleanCategoryLabel(eq.level2Category || eq.category || eq.name));
      counts.set(d, entry);
    }
    const uniqueDepts = Array.from(new Set([...availableDepartments, ...counts.keys()])).filter(Boolean);
    return uniqueDepts
      .map((dept) => {
        const c = counts.get(dept);
        return { dept, total: c?.total || 0, l2Count: c?.l2Set.size || 0 };
      })
      .sort((a, b) => b.total - a.total || a.dept.localeCompare(b.dept, 'zh-CN'));
  }, [equipmentList, availableDepartments]);

  const deptData = useMemo(() => {
    const deptEquip = equipmentList.filter(
      (e) => e.status !== '停用/报废' && normalizeDeptMatch(e.department, targetDepartment)
    );
    const totalCount = deptEquip.length;
    const normalCount = deptEquip.filter((e) => e.status === '正常运行').length;
    const faultCount = deptEquip.filter((e) => e.status === '故障待修').length;
    const maintCount = deptEquip.filter((e) => e.status === '维护保养中').length;
    const intactRate = totalCount > 0 ? (normalCount / totalCount) * 100 : 100;
    const totalValueWan =
      deptEquip.reduce((sum, e) => sum + (Number(e.purchasePrice) || 0), 0) / 10000;

    const deptActiveOrders = activeWorkOrders.filter((w) =>
      normalizeDeptMatch(w.department, targetDepartment)
    );
    const deptAllOrders = workOrders.filter((w) =>
      normalizeDeptMatch(w.department, targetDepartment)
    );

    const activeOrderByEquipId = new Map<string, EngineeringWorkOrder>();
    for (const wo of deptActiveOrders) {
      if (wo.equipmentId && !activeOrderByEquipId.has(wo.equipmentId)) {
        activeOrderByEquipId.set(wo.equipmentId, wo);
      }
    }

    const next30Date = new Date(now.getTime() + 30 * 24 * 3600 * 1000)
      .toISOString()
      .slice(0, 10);

    const deptAiDevices = aiFleetAnalysis.prioritizedDevices.filter((d) =>
      normalizeDeptMatch(d.department, targetDepartment)
    );
    const aiById = new Map<string, (typeof deptAiDevices)[number]>(
      deptAiDevices.map((d) => [d.equipmentId, d])
    );
    const avgDeptHealth =
      deptAiDevices.length > 0
        ? Math.round(deptAiDevices.reduce((s, d) => s + d.healthScore, 0) / deptAiDevices.length)
        : 92;

    const allDevices: EnrichedDeviceItem[] = deptEquip
      .map((eq) => {
        const activeOrder = activeOrderByEquipId.get(eq.id);
        const ai = aiById.get(eq.id);
        const cause = resolveEquipmentCause(eq, activeOrder);
        const calDueSoon = Boolean(
          eq.nextCalibrationDate && eq.nextCalibrationDate.replace(/\//g, '-') <= next30Date
        );
        const isOveraged = Boolean(ai?.isOveraged);
        const healthScore = ai?.healthScore ?? 94;
        const needsAttention = calDueSoon || isOveraged || healthScore < 75;
        const statusPriority =
          eq.status === '故障待修' || activeOrder
            ? 0
            : eq.status === '维护保养中'
              ? 1
              : needsAttention
                ? 2
                : 3;

        return {
          eq,
          level2Name: cleanCategoryLabel(eq.level2Category || eq.category || eq.name),
          activeOrder,
          cause,
          calDueSoon,
          isOveraged,
          healthScore,
          needsAttention,
          priceWan: (Number(eq.purchasePrice) || 0) / 10000,
          statusPriority,
        };
      })
      .sort((a, b) => {
        if (a.statusPriority !== b.statusPriority) return a.statusPriority - b.statusPriority;
        if (a.cause.historyCount !== b.cause.historyCount) {
          return b.cause.historyCount - a.cause.historyCount;
        }
        return b.priceWan - a.priceWan;
      });

    // Aggregate by Level-2 Category (设备二级分类)
    const groupMap = new Map<string, EnrichedDeviceItem[]>();
    for (const item of allDevices) {
      const list = groupMap.get(item.level2Name) || [];
      list.push(item);
      groupMap.set(item.level2Name, list);
    }

    const level2Groups: Level2CategoryGroup[] = Array.from(groupMap.entries())
      .map(([name, devices]) => {
        const gTotal = devices.length;
        const gFaults = devices.filter((d) => d.statusPriority === 0);
        const gMaints = devices.filter((d) => d.statusPriority === 1);
        const gAttentions = devices.filter((d) => d.statusPriority === 2);
        const gNormals = devices.filter((d) => d.statusPriority === 3);
        const gIntactRate = gTotal > 0 ? ((gTotal - gFaults.length) / gTotal) * 100 : 100;
        const gAvgHealth =
          gTotal > 0
            ? Math.round(devices.reduce((s, d) => s + d.healthScore, 0) / gTotal)
            : 95;
        const gValueWan = devices.reduce((s, d) => s + d.priceWan, 0);

        // Active fault cause breakdown within this Level-2 category
        const faultVisMap = new Map<FaultCauseIconKey, { visual: FaultCauseVisual; count: number }>();
        for (const f of gFaults) {
          const k = f.cause.visual.key;
          const prev = faultVisMap.get(k);
          if (prev) prev.count += 1;
          else faultVisMap.set(k, { visual: f.cause.visual, count: 1 });
        }
        const activeFaultVisuals = Array.from(faultVisMap.values()).sort((a, b) => b.count - a.count);

        // Historical fault cause breakdown within this Level-2 category
        const histVisMap = new Map<FaultCauseIconKey, { visual: FaultCauseVisual; count: number }>();
        for (const d of devices) {
          if (d.cause.historyVisual && d.cause.historyCount > 0) {
            const k = d.cause.historyVisual.key;
            const prev = histVisMap.get(k);
            if (prev) prev.count += d.cause.historyCount;
            else histVisMap.set(k, { visual: d.cause.historyVisual, count: d.cause.historyCount });
          }
        }
        const topHistoryVisual = Array.from(histVisMap.values()).sort((a, b) => b.count - a.count)[0];

        const primaryVisual: FaultCauseVisual =
          gFaults.length > 0
            ? activeFaultVisuals[0]?.visual || gFaults[0].cause.visual
            : gMaints.length > 0
              ? toVisual('pm_calibration')
              : NORMAL_VISUAL;

        const firstFault = gFaults[0];
        const topFaultHeadline = firstFault
          ? `${firstFault.eq.internalNo ? `${firstFault.eq.internalNo} ` : ''}${firstFault.cause.detailText}`
          : gMaints[0]
            ? gMaints[0].cause.detailText
            : undefined;

        const statusPriority =
          gFaults.length > 0 ? 0 : gMaints.length > 0 ? 1 : gAttentions.length > 0 ? 2 : 3;

        const level1Name = cleanCategoryLabel(
          devices[0]?.eq.level1Category || devices[0]?.eq.category || '临床通用装备'
        );

        return {
          key: name,
          name,
          level1Name,
          devices,
          totalCount: gTotal,
          normalCount: gNormals.length + gAttentions.length,
          faultCount: gFaults.length,
          maintCount: gMaints.length,
          attentionCount: gAttentions.length,
          intactRate: gIntactRate,
          avgHealth: gAvgHealth,
          totalValueWan: gValueWan,
          primaryVisual,
          activeFaultVisuals,
          topHistoryVisual,
          topFaultHeadline,
          statusPriority,
        };
      })
      .sort((a, b) => {
        if (a.statusPriority !== b.statusPriority) return a.statusPriority - b.statusPriority;
        if (a.faultCount !== b.faultCount) return b.faultCount - a.faultCount;
        if (a.totalCount !== b.totalCount) return b.totalCount - a.totalCount;
        return b.totalValueWan - a.totalValueWan;
      });

    const attentionCount = allDevices.filter((d) => d.statusPriority === 2).length;
    const calibrationAlerts = allDevices.filter((d) => d.calDueSoon);
    const overagedDevices = allDevices.filter((d) => d.isOveraged);

    const causeCountMap = new Map<FaultCategory, number>();
    for (const wo of deptAllOrders) {
      if (wo.orderType === 'pm_maintenance') continue;
      const key = inferFaultCategoryFromText(wo.faultDescription || '', wo.faultCategory);
      causeCountMap.set(key, (causeCountMap.get(key) || 0) + 1);
    }
    for (const d of allDevices) {
      for (const rr of d.eq.repairRecords || []) {
        if (rr.repairType === '定期预防性保养' || rr.repairType === '计量校准') continue;
        const key = inferFaultCategoryFromText(rr.faultDescription || '', rr.faultCategory);
        causeCountMap.set(key, (causeCountMap.get(key) || 0) + 1);
      }
      if ((d.eq.status === '故障待修' || d.activeOrder) && !d.activeOrder) {
        const k = d.cause.visual.key;
        if (k !== 'normal' && k !== 'pm_calibration') {
          causeCountMap.set(k, (causeCountMap.get(k) || 0) + 1);
        }
      }
    }

    const causeStats = Array.from(causeCountMap.entries())
      .filter(([key]) => key !== 'pm_calibration')
      .map(([key, count]) => ({
        visual: toVisual(key),
        count,
      }))
      .sort((a, b) => b.count - a.count);

    const activeCauseCounts = new Map<FaultCauseIconKey, number>();
    for (const d of allDevices) {
      const k = d.cause.visual.key;
      activeCauseCounts.set(k, (activeCauseCounts.get(k) || 0) + 1);
    }

    const recentServiceLogs: Array<{
      id: string;
      date: string;
      equipmentName: string;
      summary: string;
      engineer: string;
      visual: FaultCauseVisual;
    }> = [];

    for (const wo of deptAllOrders.filter((w) => w.status === 'closed').slice(0, 5)) {
      const summary =
        (wo.faultSubCauses && wo.faultSubCauses.length > 0 ? wo.faultSubCauses.join(' · ') : '') ||
        wo.faultDescription ||
        '故障排查修复并完成临床验收';
      recentServiceLogs.push({
        id: `wo-${wo.id}`,
        date: (wo.reportTime || '').slice(5, 10),
        equipmentName: wo.equipmentName,
        summary,
        engineer: wo.assignedEngineerName || '医工值班组',
        visual: toVisual(inferFaultCategoryFromText(summary, wo.faultCategory)),
      });
    }
    for (const eq of deptEquip) {
      for (const rr of eq.repairRecords || []) {
        if (recentServiceLogs.length >= 6) break;
        const summary =
          (rr.faultSubCauses && rr.faultSubCauses.length > 0 ? rr.faultSubCauses.join(' · ') : '') ||
          rr.faultDescription ||
          rr.resolution ||
          '预防性保养与功能校验合格';
        recentServiceLogs.push({
          id: `rr-${eq.id}-${rr.id}`,
          date: (rr.faultDate || '').replace(/\//g, '-').slice(5, 10),
          equipmentName: eq.name,
          summary,
          engineer: rr.technician || '医工工程师',
          visual: toVisual(inferFaultCategoryFromText(summary, rr.faultCategory)),
        });
      }
    }
    recentServiceLogs.sort((a, b) => b.date.localeCompare(a.date));

    const deptLoans = emergencySnapshot.lentDevices.filter((l) =>
      normalizeDeptMatch(l.loan.borrowingDepartment, targetDepartment)
    );

    const readyIds = new Set(emergencySnapshot.readyDevices.map((d) => d.id));
    const reserveByCategory = [
      { category: '呼吸机', match: /呼吸/ },
      { category: '除颤仪', match: /除颤/ },
      { category: '监护仪', match: /监护/ },
      { category: '输注泵', match: /泵|注射|输液/ },
    ].map((g) => {
      const matched = emergencySnapshot.pool.filter((d) =>
        g.match.test(`${d.name} ${d.category || ''} ${d.level1Category || ''}`)
      );
      const avail = matched.filter((d) => readyIds.has(d.id)).length;
      return {
        category: g.category,
        available: avail,
        total: matched.length,
      };
    });

    const assignedEngineer =
      engineers.find((e) => e.name === deptInfo.manager) || engineers[0];
    const backupEngineer =
      engineers.find((e) => e.id !== assignedEngineer?.id) || engineers[1];

    const prioritySummaries = priorityDepartments.slice(0, 8).map((dept) => {
      const list = equipmentList.filter(
        (e) => e.status !== '停用/报废' && normalizeDeptMatch(e.department, dept)
      );
      const faults = list.filter((e) => e.status === '故障待修').length;
      const l2Count = new Set(
        list.map((e) => cleanCategoryLabel(e.level2Category || e.category || e.name))
      ).size;
      return { dept, count: list.length, l2Count, faults };
    });

    return {
      totalCount,
      normalCount,
      faultCount,
      maintCount,
      attentionCount,
      intactRate,
      totalValueWan,
      deptActiveOrders,
      allDevices,
      level2Groups,
      causeStats,
      activeCauseCounts,
      recentServiceLogs: recentServiceLogs.slice(0, 4),
      deptLoans,
      calibrationAlerts,
      overagedDevices,
      avgDeptHealth,
      assignedEngineer,
      backupEngineer,
      prioritySummaries,
      reserveByCategory,
    };
  }, [
    equipmentList,
    workOrders,
    activeWorkOrders,
    engineers,
    aiFleetAnalysis,
    emergencySnapshot,
    targetDepartment,
    priorityDepartments,
    deptInfo.manager,
    now,
  ]);

  // Filtered individual devices
  const filteredDevices = useMemo(() => {
    let list = deptData.allDevices;
    if (filterMode === 'fault') list = list.filter((d) => d.statusPriority === 0);
    else if (filterMode === 'maintenance') list = list.filter((d) => d.statusPriority === 1);
    else if (filterMode === 'attention') list = list.filter((d) => d.statusPriority === 2);
    else if (filterMode === 'normal') list = list.filter((d) => d.statusPriority === 3);

    if (causeFilter) {
      list = list.filter((d) => d.cause.visual.key === causeFilter);
    }
    return list;
  }, [deptData.allDevices, filterMode, causeFilter]);

  // Filtered Level-2 Category Groups
  const filteredGroups = useMemo(() => {
    let list = deptData.level2Groups;
    if (filterMode === 'fault') list = list.filter((g) => g.faultCount > 0);
    else if (filterMode === 'maintenance') list = list.filter((g) => g.maintCount > 0);
    else if (filterMode === 'attention') list = list.filter((g) => g.attentionCount > 0);
    else if (filterMode === 'normal') {
      list = list.filter((g) => g.faultCount === 0 && g.maintCount === 0 && g.attentionCount === 0);
    }

    if (causeFilter) {
      list = list.filter((g) =>
        g.devices.some((d) => d.cause.visual.key === causeFilter)
      );
    }
    return list;
  }, [deptData.level2Groups, filterMode, causeFilter]);

  const catGeom = useMemo(
    () => solveCategoryGrid(filteredGroups.length, viewportSize.width, viewportSize.height),
    [filteredGroups.length, viewportSize.width, viewportSize.height]
  );

  const flatListGeom = useMemo(
    () => solveFlatList(filteredDevices.length, viewportSize.width, viewportSize.height),
    [filteredDevices.length, viewportSize.width, viewportSize.height]
  );

  const flatGridGeom = useMemo(
    () => solveFlatGrid(filteredDevices.length, viewportSize.width, viewportSize.height),
    [filteredDevices.length, viewportSize.width, viewportSize.height]
  );

  const flatListCols = useMemo(() => {
    const cols: Array<{ startIndex: number; items: EnrichedDeviceItem[] }> = [];
    const perCol = Math.max(1, Math.ceil(filteredDevices.length / flatListGeom.cols));
    for (let c = 0; c < flatListGeom.cols; c++) {
      const start = c * perCol;
      const slice = filteredDevices.slice(start, start + perCol);
      if (slice.length > 0) cols.push({ startIndex: start, items: slice });
    }
    return cols;
  }, [filteredDevices, flatListGeom.cols]);

  const inspectedCategory = useMemo(
    () =>
      inspectedCategoryKey
        ? deptData.level2Groups.find((g) => g.key === inspectedCategoryKey) || null
        : null,
    [deptData.level2Groups, inspectedCategoryKey]
  );

  const inspectedItem = useMemo(
    () =>
      inspectedDeviceId
        ? deptData.allDevices.find((d) => d.eq.id === inspectedDeviceId) || null
        : null,
    [deptData.allDevices, inspectedDeviceId]
  );

  const activeNeedsScroll =
    viewStyle === 'category'
      ? catGeom.needsScroll
      : viewStyle === 'list'
        ? flatListGeom.needsScroll
        : flatGridGeom.needsScroll;

  const alertTotal = deptData.calibrationAlerts.length + deptData.overagedDevices.length;

  const kpis = [
    {
      label: '本科室在用装备与分类',
      value: `${deptData.totalCount}`,
      unit: `台 / ${deptData.level2Groups.length}类`,
      sub: `资产原值 ${deptData.totalValueWan.toFixed(0)} 万元 · 二级分类全量汇总`,
      color: activeTheme.textPrimary,
    },
    {
      label: '本科室实时设备完好率',
      value: `${deptData.intactRate.toFixed(1)}`,
      unit: '%',
      sub: `正常 ${deptData.normalCount} · 待修 ${deptData.faultCount} · 保养 ${deptData.maintCount}`,
      color: deptData.faultCount === 0 ? '#059669' : '#D97706',
    },
    {
      label: '本科室在修故障工单',
      value: `${deptData.deptActiveOrders.length}`,
      unit: '项',
      sub:
        deptData.deptActiveOrders.length === 0
          ? '当前零故障停机 · 运行平稳'
          : '含故障分类已自动置顶并标示原因图标',
      color: deptData.deptActiveOrders.length > 0 ? '#DC2626' : '#059669',
    },
    {
      label: '急救调配池借用在用',
      value: `${deptData.deptLoans.length}`,
      unit: '台',
      sub:
        deptData.deptLoans.filter((l) => l.isOverdue).length > 0
          ? `含超期未还 ${deptData.deptLoans.filter((l) => l.isOverdue).length} 台`
          : `院级池可用 ${emergencySnapshot.stats.available} 台 · 10分送达`,
      color: deptData.deptLoans.length > 0 ? accent : '#475569',
    },
    {
      label: '30天临检与健康关注',
      value: `${alertTotal}`,
      unit: '项',
      sub: `临检 ${deptData.calibrationAlerts.length} · 超龄 ${deptData.overagedDevices.length} · 均分 ${deptData.avgDeptHealth}`,
      color: alertTotal > 0 ? '#D97706' : '#059669',
    },
  ];

  const filterTabs: Array<{ key: DeviceFilterMode; label: string; count: number; color: string }> =
    viewStyle === 'category'
      ? [
          { key: 'all', label: '全部分类', count: deptData.level2Groups.length, color: '#0F172A' },
          {
            key: 'fault',
            label: '含待修',
            count: deptData.level2Groups.filter((g) => g.faultCount > 0).length,
            color: '#DC2626',
          },
          {
            key: 'maintenance',
            label: '含保养',
            count: deptData.level2Groups.filter((g) => g.maintCount > 0).length,
            color: '#2563EB',
          },
          {
            key: 'attention',
            label: '含关注',
            count: deptData.level2Groups.filter((g) => g.attentionCount > 0).length,
            color: '#D97706',
          },
          {
            key: 'normal',
            label: '全正常',
            count: deptData.level2Groups.filter(
              (g) => g.faultCount === 0 && g.maintCount === 0 && g.attentionCount === 0
            ).length,
            color: '#059669',
          },
        ]
      : [
          { key: 'all', label: '全部', count: deptData.allDevices.length, color: '#0F172A' },
          { key: 'fault', label: '待修', count: deptData.faultCount, color: '#DC2626' },
          { key: 'maintenance', label: '保养', count: deptData.maintCount, color: '#2563EB' },
          { key: 'attention', label: '关注', count: deptData.attentionCount, color: '#D97706' },
          { key: 'normal', label: '正常', count: deptData.normalCount, color: '#059669' },
        ];

  const renderCategoryCard = (group: Level2CategoryGroup) => {
    const PrimaryIcon = group.primaryVisual.Icon;
    const hasFault = group.faultCount > 0;
    const hasMaint = !hasFault && group.maintCount > 0;
    const hasAttention = !hasFault && !hasMaint && group.attentionCount > 0;

    const cardBorder = hasFault
      ? '#F87171'
      : hasMaint
        ? '#60A5FA'
        : hasAttention
          ? '#FBBF24'
          : '#E2E8F0';
    const cardBg = hasFault
      ? '#FEF2F2'
      : hasMaint
        ? '#F0F9FF'
        : hasAttention
          ? '#FFFBEB'
          : '#FFFFFF';

    const okPct = Math.round(((group.totalCount - group.faultCount - group.maintCount) / Math.max(1, group.totalCount)) * 100);
    const faultPct = Math.round((group.faultCount / Math.max(1, group.totalCount)) * 100);
    const maintPct = Math.max(0, 100 - okPct - faultPct);
    const HistIcon = group.topHistoryVisual?.visual.Icon;

    // 1. EXPANDED CARD (≤6 个二级分类，如超声科、母婴保健科：大卡内直接内嵌逐台设备预览，画面饱满不空旷)
    if (catGeom.density === 'expanded') {
      const previewLimit = catGeom.cellH >= 240 ? 5 : 3;
      return (
        <div
          key={group.key}
          onClick={() => setInspectedCategoryKey(group.key)}
          role="button"
          tabIndex={0}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              setInspectedCategoryKey(group.key);
            }
          }}
          className="w-full h-full rounded-[11px] border px-4 py-3 flex flex-col justify-between gap-2.5 min-w-0 text-left transition-colors hover:border-[#0071E3] cursor-pointer overflow-hidden"
          style={{ borderColor: cardBorder, backgroundColor: cardBg }}
        >
          {/* Top header */}
          <div className="flex items-start justify-between gap-3 shrink-0">
            <div className="flex items-center gap-3 min-w-0">
              <div
                className="w-11 h-11 rounded-[9px] border shrink-0 flex flex-col items-center justify-center gap-0.5"
                style={{
                  backgroundColor: group.primaryVisual.bg,
                  borderColor: group.primaryVisual.border,
                  color: group.primaryVisual.color,
                }}
              >
                <PrimaryIcon className="w-5 h-5" strokeWidth={2.3} />
                <span className="text-[8.5px] font-bold leading-none">
                  {group.primaryVisual.label.slice(0, 4)}
                </span>
              </div>
              <div className="min-w-0">
                <div className="text-[15.5px] font-bold text-[#0F172A] truncate leading-tight">
                  {group.name}
                </div>
                <div className="text-[11.5px] text-[#64748B] truncate mt-0.5">
                  {group.level1Name} · 原值 {group.totalValueWan.toFixed(0)} 万 · 均健康{' '}
                  <span className="font-mono tabular-nums font-semibold text-[#0F172A]">
                    {group.avgHealth}
                  </span>
                </div>
              </div>
            </div>
            <div className="text-right shrink-0">
              <div className="flex items-baseline justify-end gap-0.5">
                <span className="text-[24px] font-bold font-mono tabular-nums text-[#0F172A] leading-none">
                  {group.totalCount}
                </span>
                <span className="text-[11.5px] font-semibold text-[#64748B]">台</span>
              </div>
              <div
                className="text-[11px] font-semibold mt-0.5"
                style={{
                  color: hasFault ? '#DC2626' : hasMaint ? '#2563EB' : '#059669',
                }}
              >
                {hasFault
                  ? `待修 ${group.faultCount} 台`
                  : hasMaint
                    ? `保养 ${group.maintCount} 台`
                    : `完好率 ${group.intactRate.toFixed(0)}%`}
              </div>
            </div>
          </div>

          {/* Composition bar */}
          <div className="h-[5px] w-full rounded-full bg-[#E2E8F0] overflow-hidden flex shrink-0">
            {faultPct > 0 && <div className="h-full bg-[#DC2626]" style={{ width: `${faultPct}%` }} />}
            {maintPct > 0 && <div className="h-full bg-[#2563EB]" style={{ width: `${maintPct}%` }} />}
            <div className="h-full bg-[#10B981]" style={{ width: `${okPct}%` }} />
          </div>

          {/* Embedded device roster preview */}
          <div className="flex-1 min-h-0 flex flex-col divide-y divide-[#E2E8F0]/70 overflow-hidden">
            {group.devices.slice(0, previewLimit).map((dev) => {
              const DevIcon = dev.cause.visual.Icon;
              const isF = dev.statusPriority === 0;
              const isM = dev.statusPriority === 1;
              return (
                <div
                  key={dev.eq.id}
                  onClick={(e) => {
                    e.stopPropagation();
                    setInspectedDeviceId(dev.eq.id);
                  }}
                  className="py-1 flex items-center justify-between gap-2 text-[11.5px] hover:bg-black/[0.03] rounded-[4px] px-1 min-w-0"
                >
                  <div className="flex items-center gap-1.5 min-w-0">
                    <span
                      className="w-4 h-4 rounded-[4px] border flex items-center justify-center shrink-0"
                      style={{
                        backgroundColor: dev.cause.visual.bg,
                        borderColor: dev.cause.visual.border,
                        color: dev.cause.visual.color,
                      }}
                    >
                      <DevIcon className="w-2.5 h-2.5" strokeWidth={2.4} />
                    </span>
                    <span className="font-medium text-[#0F172A] truncate">{dev.eq.name}</span>
                    {dev.eq.internalNo && (
                      <span className="font-mono text-[10px] text-[#64748B] shrink-0">
                        {dev.eq.internalNo}
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <span
                      className="text-[11px] truncate max-w-[140px]"
                      style={{ color: isF ? '#B91C1C' : isM ? '#1D4ED8' : '#64748B' }}
                    >
                      {isF || isM ? dev.cause.detailText : dev.eq.model || dev.eq.sn || '-'}
                    </span>
                    <span
                      className="font-mono text-[10.5px] font-bold"
                      style={{ color: isF ? '#DC2626' : isM ? '#2563EB' : '#059669' }}
                    >
                      {isF ? '待修' : isM ? '保养' : `${dev.healthScore}分`}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>

          <div className="flex items-center justify-between text-[10.5px] text-[#64748B] pt-1 border-t border-[#E2E8F0]/70 shrink-0">
            <span>
              {group.devices.length > previewLimit
                ? `还有 ${group.devices.length - previewLimit} 台同类设备 · 点击查看全部`
                : '点击查看该分类完整设备明细'}
            </span>
            <ChevronRight className="w-3.5 h-3.5 text-[#94A3B8]" />
          </div>
        </div>
      );
    }

    // 2. COMPACT CARD (16~31 个二级分类且屏幕高度偏紧凑时：清晰双行 + 完好率进度条)
    if (catGeom.density === 'compact') {
      return (
        <button
          key={group.key}
          type="button"
          onClick={() => setInspectedCategoryKey(group.key)}
          title={`${group.name}（共 ${group.totalCount} 台 · 正常 ${group.normalCount} · 待修 ${group.faultCount} · 保养 ${group.maintCount}）\n点击查看逐台明细`}
          className="w-full h-full rounded-[9px] border px-2.5 py-2 flex flex-col justify-between gap-1 min-w-0 text-left transition-colors hover:border-[#0071E3] cursor-pointer overflow-hidden"
          style={{ borderColor: cardBorder, backgroundColor: cardBg }}
        >
          <div className="flex items-center justify-between gap-2 min-w-0">
            <div className="flex items-center gap-2 min-w-0">
              <span
                className="w-7 h-7 rounded-[6px] border shrink-0 flex items-center justify-center"
                style={{
                  backgroundColor: group.primaryVisual.bg,
                  borderColor: group.primaryVisual.border,
                  color: group.primaryVisual.color,
                }}
              >
                <PrimaryIcon className="w-4 h-4" strokeWidth={2.3} />
              </span>
              <span className="text-[12.5px] font-bold text-[#0F172A] truncate leading-tight">
                {group.name}
              </span>
            </div>
            <div className="flex items-baseline gap-0.5 shrink-0">
              <span className="text-[17px] font-bold font-mono tabular-nums text-[#0F172A] leading-none">
                {group.totalCount}
              </span>
              <span className="text-[10px] text-[#64748B]">台</span>
            </div>
          </div>

          <div className="h-[3.5px] w-full rounded-full bg-[#E2E8F0] overflow-hidden flex shrink-0">
            {faultPct > 0 && <div className="h-full bg-[#DC2626]" style={{ width: `${faultPct}%` }} />}
            {maintPct > 0 && <div className="h-full bg-[#2563EB]" style={{ width: `${maintPct}%` }} />}
            <div className="h-full bg-[#10B981]" style={{ width: `${okPct}%` }} />
          </div>

          <div className="flex items-center justify-between gap-1.5 text-[10.5px] font-mono tabular-nums min-w-0 leading-none">
            {hasFault ? (
              <span className="font-sans font-semibold text-[#DC2626] truncate">
                待修{group.faultCount} · {group.primaryVisual.label}
              </span>
            ) : hasMaint ? (
              <span className="font-sans font-semibold text-[#2563EB] truncate">
                保养{group.maintCount} · 正常{group.normalCount}
              </span>
            ) : (
              <span className="text-[#059669] font-sans font-medium truncate">
                正常 {group.normalCount}/{group.totalCount}
                {group.attentionCount > 0 ? ` · 关注${group.attentionCount}` : ''}
              </span>
            )}

            {!hasFault && group.topHistoryVisual && HistIcon ? (
              <span
                className="inline-flex items-center gap-0.5 font-sans font-medium shrink-0"
                style={{ color: group.topHistoryVisual.visual.color }}
              >
                <HistIcon className="w-3 h-3" strokeWidth={2.2} />
                <span>×{group.topHistoryVisual.count}</span>
              </span>
            ) : (
              <span className="text-[#64748B] shrink-0">均{group.avgHealth}分</span>
            )}
          </div>
        </button>
      );
    }

    // 3. STANDARD LEVEL-2 CATEGORY CARD (7~24 类主力展示卡片：最均衡大气)
    return (
      <button
        key={group.key}
        type="button"
        onClick={() => setInspectedCategoryKey(group.key)}
        title={`${group.name}（共 ${group.totalCount} 台 · 点击展开逐台设备明细）`}
        className="w-full h-full rounded-[10px] border px-3 py-2.5 flex flex-col justify-between gap-1.5 min-w-0 text-left transition-colors hover:border-[#0071E3] cursor-pointer overflow-hidden"
        style={{ borderColor: cardBorder, backgroundColor: cardBg }}
      >
        <div className="flex items-start justify-between gap-2 min-w-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div
              className="w-9 h-9 rounded-[8px] border shrink-0 flex flex-col items-center justify-center gap-0.5"
              style={{
                backgroundColor: group.primaryVisual.bg,
                borderColor: group.primaryVisual.border,
                color: group.primaryVisual.color,
              }}
            >
              <PrimaryIcon className="w-4 h-4" strokeWidth={2.3} />
              <span className="text-[8px] font-bold leading-none">
                {group.primaryVisual.label.slice(0, 4)}
              </span>
            </div>
            <div className="min-w-0">
              <div className="text-[13.5px] font-bold text-[#0F172A] truncate leading-snug">
                {group.name}
              </div>
              <div className="text-[10.5px] text-[#64748B] truncate">
                {hasFault
                  ? group.topFaultHeadline || `${group.primaryVisual.label}待修`
                  : hasMaint
                    ? group.topFaultHeadline || '定期保养/校准中'
                    : `原值 ${group.totalValueWan >= 1 ? `${group.totalValueWan.toFixed(0)}万` : `${(group.totalValueWan * 10000).toFixed(0)}元`} · 均健康 ${group.avgHealth}分`}
              </div>
            </div>
          </div>

          <div className="text-right shrink-0">
            <div className="flex items-baseline justify-end gap-0.5">
              <span className="text-[20px] font-bold font-mono tabular-nums text-[#0F172A] leading-none">
                {group.totalCount}
              </span>
              <span className="text-[10.5px] font-medium text-[#64748B]">台</span>
            </div>
          </div>
        </div>

        {/* Visual Status Ratio Bar */}
        <div className="h-[4px] w-full rounded-full bg-[#E2E8F0] overflow-hidden flex shrink-0">
          {faultPct > 0 && <div className="h-full bg-[#DC2626]" style={{ width: `${faultPct}%` }} />}
          {maintPct > 0 && <div className="h-full bg-[#2563EB]" style={{ width: `${maintPct}%` }} />}
          <div className="h-full bg-[#10B981]" style={{ width: `${okPct}%` }} />
        </div>

        {/* Footer Telemetry Line */}
        <div className="flex items-center justify-between gap-2 text-[10.5px] font-mono tabular-nums min-w-0">
          <div className="flex items-center gap-2 min-w-0 truncate">
            {hasFault && (
              <span className="font-sans font-bold text-[#DC2626]">待修 {group.faultCount}</span>
            )}
            {group.maintCount > 0 && (
              <span className="font-sans font-bold text-[#2563EB]">保养 {group.maintCount}</span>
            )}
            {group.attentionCount > 0 && (
              <span className="font-sans font-semibold text-[#D97706]">
                关注 {group.attentionCount}
              </span>
            )}
            <span className="font-sans text-[#059669] font-medium">
              正常 {group.normalCount - group.attentionCount}
            </span>
          </div>

          {/* Active fault icons OR historical fault icon */}
          {hasFault && group.activeFaultVisuals.length > 0 ? (
            <div className="flex items-center gap-1 shrink-0">
              {group.activeFaultVisuals.slice(0, 2).map(({ visual, count }) => {
                const FIcon = visual.Icon;
                return (
                  <span
                    key={visual.key}
                    className="inline-flex items-center gap-0.5 font-sans font-semibold text-[10px]"
                    style={{ color: visual.color }}
                  >
                    <FIcon className="w-3 h-3" strokeWidth={2.3} />
                    <span>
                      {visual.label}×{count}
                    </span>
                  </span>
                );
              })}
            </div>
          ) : group.topHistoryVisual && HistIcon ? (
            <span
              className="inline-flex items-center gap-0.5 font-sans font-medium text-[10px] shrink-0"
              style={{ color: group.topHistoryVisual.visual.color }}
              title={`该分类累计历史维修主因：${group.topHistoryVisual.visual.label} ${group.topHistoryVisual.count} 次`}
            >
              <HistIcon className="w-3 h-3" strokeWidth={2.2} />
              <span>
                曾:{group.topHistoryVisual.visual.label}×{group.topHistoryVisual.count}
              </span>
            </span>
          ) : (
            <span className="font-sans text-[#64748B] shrink-0">
              完好 {group.intactRate.toFixed(0)}%
            </span>
          )}
        </div>
      </button>
    );
  };

  const renderFlatList = () => {
    const { detailLevel, rowH, headerH, gap } = flatListGeom;
    const isDense = detailLevel === 'dense';
    const isCompact = detailLevel === 'compact';
    const isFull = detailLevel === 'full';
    return (
      <div
        className="grid w-full items-start"
        style={{
          gridTemplateColumns: `repeat(${flatListCols.length}, minmax(0, 1fr))`,
          gap: `${gap}px`,
        }}
      >
        {flatListCols.map((col, colIdx) => (
          <div
            key={`flat-col-${colIdx}`}
            className="rounded-[8px] border border-[#E2E8F0] overflow-hidden bg-white min-w-0 flex flex-col"
          >
            <div
              className="grid items-center bg-[#F8FAFC] border-b border-[#E2E8F0] px-2 text-[10px] font-semibold text-[#64748B] shrink-0"
              style={{
                height: `${headerH}px`,
                gridTemplateColumns: isFull
                  ? '26px 120px minmax(140px,1.4fr) minmax(140px,1.3fr) 54px 54px 64px'
                  : detailLevel === 'standard'
                    ? '22px minmax(110px,1.35fr) minmax(90px,1.1fr) 48px 52px'
                    : isCompact
                      ? '20px minmax(100px,1.4fr) minmax(70px,0.9fr) 46px'
                      : '18px minmax(85px,1.5fr) 44px 36px',
                gap: isDense ? '4px' : '6px',
              }}
            >
              <span className="text-center">#</span>
              {isFull && <span>二级分类</span>}
              <span>设备名称</span>
              {!isDense && <span>型号 / 故障说明</span>}
              <span className="text-right">状态</span>
              {!isCompact && <span className="text-right">健康</span>}
              {isFull && <span className="text-right">原值</span>}
            </div>
            <div className="divide-y divide-[#F1F5F9]">
              {col.items.map((item, idx) => {
                const CauseIcon = item.cause.visual.Icon;
                const isF = item.statusPriority === 0;
                const isM = item.statusPriority === 1;
                const rowBg = isF
                  ? 'bg-[#FEF2F2] hover:bg-[#FEE2E2]'
                  : isM
                    ? 'bg-[#F0F9FF] hover:bg-[#E0F2FE]'
                    : idx % 2 === 1
                      ? 'bg-[#FAFBFD] hover:bg-[#F1F5F9]'
                      : 'bg-white hover:bg-[#F1F5F9]';
                return (
                  <button
                    key={item.eq.id}
                    type="button"
                    onClick={() => setInspectedDeviceId(item.eq.id)}
                    className={`w-full grid items-center px-2 text-left transition-colors cursor-pointer ${rowBg}`}
                    style={{
                      height: `${rowH}px`,
                      gridTemplateColumns: isFull
                        ? '26px 120px minmax(140px,1.4fr) minmax(140px,1.3fr) 54px 54px 64px'
                        : detailLevel === 'standard'
                          ? '22px minmax(110px,1.35fr) minmax(90px,1.1fr) 48px 52px'
                          : isCompact
                            ? '20px minmax(100px,1.4fr) minmax(70px,0.9fr) 46px'
                            : '18px minmax(85px,1.5fr) 44px 36px',
                      gap: isDense ? '4px' : '6px',
                    }}
                  >
                    <span
                      className="w-[18px] h-[18px] rounded-[4px] border flex items-center justify-center justify-self-center shrink-0"
                      style={{
                        backgroundColor: item.cause.visual.bg,
                        borderColor: item.cause.visual.border,
                        color: item.cause.visual.color,
                      }}
                    >
                      <CauseIcon className="w-2.5 h-2.5" strokeWidth={2.4} />
                    </span>
                    {isFull && (
                      <span className="text-[11px] text-[#475569] truncate">{item.level2Name}</span>
                    )}
                    <span className="text-[11.5px] font-semibold text-[#0F172A] truncate leading-none">
                      {item.eq.name}
                    </span>
                    {!isDense && (
                      <span
                        className="text-[10.5px] truncate leading-none"
                        style={{ color: isF ? '#B91C1C' : isM ? '#1D4ED8' : '#64748B' }}
                      >
                        {isF || isM ? item.cause.detailText : item.eq.model || item.eq.sn || '-'}
                      </span>
                    )}
                    <span
                      className="text-[10.5px] font-bold text-right truncate leading-none"
                      style={{ color: isF ? '#DC2626' : isM ? '#2563EB' : '#059669' }}
                    >
                      {isF ? item.cause.visual.label.slice(0, 3) : isM ? '保养' : '正常'}
                    </span>
                    {!isCompact && (
                      <span className="text-[10px] font-mono tabular-nums font-semibold text-right text-[#475569]">
                        {item.healthScore}
                      </span>
                    )}
                    {isFull && (
                      <span className="text-[11px] font-mono tabular-nums text-right text-[#475569]">
                        {item.priceWan >= 1
                          ? `${item.priceWan.toFixed(1)}万`
                          : `${(item.priceWan * 10000).toFixed(0)}元`}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>
        ))}
      </div>
    );
  };

  const renderFlatGrid = () => (
    <div
      className="grid w-full"
      style={{
        gridTemplateColumns: `repeat(${flatGridGeom.cols}, minmax(0, 1fr))`,
        gridAutoRows: `${flatGridGeom.cellH}px`,
        gap: `${flatGridGeom.gap}px`,
      }}
    >
      {filteredDevices.map((item) => {
        const CauseIcon = item.cause.visual.Icon;
        const isF = item.statusPriority === 0;
        const isM = item.statusPriority === 1;
        return (
          <button
            key={item.eq.id}
            type="button"
            onClick={() => setInspectedDeviceId(item.eq.id)}
            className="w-full h-full rounded-[7px] border px-2 py-1 flex items-center gap-1.5 min-w-0 text-left transition-colors hover:border-[#0071E3] cursor-pointer overflow-hidden"
            style={{
              borderColor: isF ? '#F87171' : isM ? '#60A5FA' : '#E2E8F0',
              backgroundColor: isF ? '#FEF2F2' : isM ? '#F0F9FF' : '#FFFFFF',
            }}
          >
            <span
              className="w-6 h-6 rounded-[5px] border shrink-0 flex items-center justify-center"
              style={{
                backgroundColor: item.cause.visual.bg,
                borderColor: item.cause.visual.border,
                color: item.cause.visual.color,
              }}
            >
              <CauseIcon className="w-3.5 h-3.5" strokeWidth={2.3} />
            </span>
            <div className="flex-1 min-w-0">
              <div className="text-[11.5px] font-bold text-[#0F172A] truncate leading-tight">
                {item.eq.name}
              </div>
              {flatGridGeom.cellDensity !== 'micro_one_line' && (
                <div
                  className="text-[10px] truncate leading-tight"
                  style={{ color: isF ? '#B91C1C' : isM ? '#1D4ED8' : '#64748B' }}
                >
                  {isF || isM ? item.cause.detailText : item.level2Name}
                </div>
              )}
            </div>
          </button>
        );
      })}
    </div>
  );

  return (
    <main className="flex-1 min-h-0 px-3.5 py-2.5 flex flex-col gap-2.5 overflow-hidden relative">
      {/* ==================== TOP DEPARTMENT BANNER + 5-KPI STRIP ==================== */}
      <section
        className={`shrink-0 rounded-[12px] bg-white border flex items-stretch overflow-hidden ${cardSurfaceShadow}`}
        style={{
          height: `${Math.max(94, Math.min(110, topBandHeightPx - 14))}px`,
          borderColor: activeTheme.cardBorder,
        }}
      >
        <div
          className="w-[345px] shrink-0 px-4 py-2 border-r border-[#E2E8F0] flex flex-col justify-between"
          style={{ backgroundColor: activeTheme.accentSoftBg }}
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-semibold truncate" style={{ color: accent }}>
              {departmentMode === 'locked' ? '单科室专屏模式' : '重点科室轮播'} · 二级分类视图
            </span>
            <button
              type="button"
              onClick={() =>
                onToggleDepartmentMode(
                  departmentMode === 'locked' ? 'rotate_priority' : 'locked'
                )
              }
              className="text-[10.5px] font-medium text-[#334155] hover:text-[#0F172A] underline underline-offset-2 cursor-pointer whitespace-nowrap shrink-0"
            >
              {departmentMode === 'locked' ? '切轮播' : '锁定本科'}
            </button>
          </div>

          <div className="flex items-center justify-between gap-2 min-w-0">
            <div className="text-[19px] font-bold tracking-[-0.02em] text-[#0F172A] truncate leading-tight">
              {targetDepartment}
            </div>
            <select
              aria-label="切换临床科室"
              value={targetDepartment}
              onChange={(e) => onSelectDepartment(e.target.value)}
              className="text-[11px] font-medium text-[#334155] bg-white/90 border border-[#CBD5E1] rounded-[6px] px-1.5 py-0.5 max-w-[140px] shrink-0 cursor-pointer focus:outline-none focus:border-[#0071E3]"
            >
              {deptOptions.map((opt) => (
                <option key={opt.dept} value={opt.dept}>
                  {opt.dept} ({opt.l2Count}类·{opt.total}台)
                </option>
              ))}
            </select>
          </div>

          <div className="text-[11px] font-mono tabular-nums text-[#475569] truncate">
            {deptInfo.building} {deptInfo.floor}F · 护士站 {deptInfo.nursePhone} ·{' '}
            {deptData.level2Groups.length} 个二级分类 / {deptData.totalCount} 台
          </div>
        </div>

        <div className="flex-1 grid grid-cols-5 divide-x divide-[#E2E8F0] min-w-0">
          {kpis.map((kpi) => (
            <div key={kpi.label} className="px-3.5 py-2 flex flex-col justify-between min-w-0">
              <div
                className="text-[12px] font-medium truncate"
                style={{ color: activeTheme.textSecondary }}
              >
                {kpi.label}
              </div>
              <div className="flex items-baseline gap-1 min-w-0">
                <span
                  className={`${kpiMetricSizeClass} font-bold font-mono tabular-nums tracking-[-0.02em] leading-none`}
                  style={{ color: kpi.color }}
                >
                  {kpi.value}
                </span>
                <span
                  className="text-[11px] font-semibold truncate"
                  style={{ color: activeTheme.textSecondary }}
                >
                  {kpi.unit}
                </span>
              </div>
              <div className="text-[10.5px] font-mono tabular-nums truncate text-[#64748B]">
                {kpi.sub}
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* ==================== 2-COLUMN BALANCED LAYOUT (LEFT LEVEL-2 CATEGORY WALL + RIGHT OPS SUPPORT) ==================== */}
      <div className="flex-1 min-h-0 grid grid-cols-[8.35fr_3.65fr] gap-2.5 overflow-hidden">
        {/* LEFT HERO PANEL: 按设备二级分类一屏全景展示（点击任意分类下钻逐台明细） */}
        <section
          className={`min-h-0 rounded-[12px] bg-white border px-4 py-2.5 flex flex-col overflow-hidden ${cardSurfaceShadow}`}
          style={{ borderColor: activeTheme.cardBorder }}
        >
          {/* Header */}
          <div className="flex items-center justify-between gap-2 pb-1.5 border-b border-[#E2E8F0] shrink-0">
            <div className="flex items-baseline gap-2 min-w-0">
              <h2 className="text-[15px] font-semibold text-[#0F172A] truncate">
                {targetDepartment}{' '}
                {viewStyle === 'category'
                  ? '设备二级分类全景'
                  : viewStyle === 'list'
                    ? '逐台设备列表'
                    : '逐台设备矩阵'}
              </h2>
              <span className="text-[11px] font-mono tabular-nums text-[#64748B] shrink-0 whitespace-nowrap">
                {viewStyle === 'category'
                  ? `${filteredGroups.length} 个二级分类 · 覆盖 ${filteredGroups.reduce((s, g) => s + g.totalCount, 0)} 台 · 点击分类查明细`
                  : `${filteredDevices.length}/${deptData.allDevices.length} 台 · ${activeNeedsScroll ? '可滚动' : '一屏全显'}`}
              </span>
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              {/* View Switcher: 二级分类 (Default) / 逐台列表 / 逐台卡片 */}
              <div className="flex items-center gap-0.5 bg-[#F1F5F9] p-0.5 rounded-[7px]">
                <button
                  type="button"
                  onClick={() => setViewStyle('category')}
                  className={`px-2 py-0.5 rounded-[5px] text-[11px] font-semibold transition cursor-pointer inline-flex items-center gap-1 whitespace-nowrap shrink-0 ${
                    viewStyle === 'category'
                      ? 'bg-white text-[#0F172A] shadow-2xs'
                      : 'text-[#64748B] hover:text-[#0F172A]'
                  }`}
                >
                  <Layers className="w-3 h-3" />
                  <span>二级分类</span>
                </button>
                <button
                  type="button"
                  onClick={() => setViewStyle('list')}
                  className={`px-2 py-0.5 rounded-[5px] text-[11px] font-semibold transition cursor-pointer inline-flex items-center gap-1 whitespace-nowrap shrink-0 ${
                    viewStyle === 'list'
                      ? 'bg-white text-[#0F172A] shadow-2xs'
                      : 'text-[#64748B] hover:text-[#0F172A]'
                  }`}
                >
                  <List className="w-3 h-3" />
                  <span>逐台列表</span>
                </button>
                <button
                  type="button"
                  onClick={() => setViewStyle('grid')}
                  className={`px-2 py-0.5 rounded-[5px] text-[11px] font-semibold transition cursor-pointer inline-flex items-center gap-1 whitespace-nowrap shrink-0 ${
                    viewStyle === 'grid'
                      ? 'bg-white text-[#0F172A] shadow-2xs'
                      : 'text-[#64748B] hover:text-[#0F172A]'
                  }`}
                >
                  <LayoutGrid className="w-3 h-3" />
                  <span>逐台卡片</span>
                </button>
              </div>

              {/* Status Filter Tabs */}
              <div className="flex items-center gap-0.5 bg-[#F1F5F9] p-0.5 rounded-[7px]">
                {filterTabs.map((tab) => {
                  const active = filterMode === tab.key;
                  return (
                    <button
                      key={tab.key}
                      type="button"
                      onClick={() => setFilterMode(tab.key)}
                      className={`px-2 py-0.5 rounded-[5px] text-[11px] font-semibold transition cursor-pointer flex items-center gap-1 whitespace-nowrap shrink-0 ${
                        active
                          ? 'bg-white text-[#0F172A] shadow-2xs'
                          : 'text-[#64748B] hover:text-[#0F172A]'
                      }`}
                    >
                      <span>{tab.label}</span>
                      <span
                        className="font-mono tabular-nums text-[10.5px]"
                        style={{ color: active ? tab.color : '#64748B' }}
                      >
                        {tab.count}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Interactive Fault-Cause Icon Legend */}
          <div className="flex items-center justify-between gap-2 py-1 px-2.5 mt-1.5 rounded-[7px] bg-[#F8FAFC] border border-[#E2E8F0] shrink-0 overflow-x-auto">
            <div className="flex items-center gap-2 shrink-0">
              <span className="text-[10.5px] font-semibold text-[#475569] whitespace-nowrap">
                损坏/状态图标（点击可筛）：
              </span>
              {causeFilter && (
                <button
                  type="button"
                  onClick={() => setCauseFilter(null)}
                  className="text-[10.5px] font-semibold text-[#0071E3] hover:underline cursor-pointer whitespace-nowrap"
                >
                  重置
                </button>
              )}
            </div>
            <div className="flex items-center gap-1.5 flex-wrap">
              {LEGEND_VISUALS.map((v) => {
                const IconComp = v.Icon;
                const liveCnt = deptData.activeCauseCounts.get(v.key) || 0;
                const isSelected = causeFilter === v.key;
                return (
                  <button
                    key={v.key}
                    type="button"
                    onClick={() => setCauseFilter((prev) => (prev === v.key ? null : v.key))}
                    className={`inline-flex items-center gap-1 text-[10.5px] px-1.5 py-0.5 rounded-[5px] border transition cursor-pointer shrink-0 whitespace-nowrap ${
                      isSelected
                        ? 'bg-white border-[#0F172A] font-semibold shadow-2xs'
                        : 'border-transparent hover:bg-white/80'
                    }`}
                    style={{ opacity: liveCnt > 0 || v.key === 'normal' || isSelected ? 1 : 0.65 }}
                  >
                    <span
                      className="w-3.5 h-3.5 rounded-[3px] flex items-center justify-center border"
                      style={{
                        backgroundColor: v.bg,
                        borderColor: v.border,
                        color: v.color,
                      }}
                    >
                      <IconComp className="w-2.5 h-2.5" strokeWidth={2.4} />
                    </span>
                    <span className="text-[#334155] font-medium">{v.label}</span>
                    {liveCnt > 0 && v.key !== 'normal' && (
                      <span
                        className="font-mono font-bold text-[10px] tabular-nums"
                        style={{ color: v.color }}
                      >
                        {liveCnt}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>

          {/* MAIN DISPLAY VIEWPORT */}
          <div
            ref={viewportRef}
            className={`flex-1 min-h-0 mt-2 ${
              activeNeedsScroll ? 'overflow-y-auto pr-1' : 'overflow-hidden'
            }`}
          >
            {viewStyle === 'category' ? (
              filteredGroups.length === 0 ? (
                <div className="h-full flex flex-col items-center justify-center gap-2 text-[13px] text-[#64748B]">
                  <span>当前筛选条件下暂无匹配的二级设备分类</span>
                  {(filterMode !== 'all' || causeFilter) && (
                    <button
                      type="button"
                      onClick={() => {
                        setFilterMode('all');
                        setCauseFilter(null);
                      }}
                      className="text-[12px] font-semibold text-[#0071E3] hover:underline cursor-pointer"
                    >
                      恢复显示全部 {deptData.level2Groups.length} 个二级分类
                    </button>
                  )}
                </div>
              ) : (
                <div
                  className="grid w-full"
                  style={{
                    gridTemplateColumns: `repeat(${catGeom.cols}, minmax(0, 1fr))`,
                    gridAutoRows: `${catGeom.cellH}px`,
                    gap: `${catGeom.gap}px`,
                  }}
                >
                  {filteredGroups.map((group) => renderCategoryCard(group))}
                </div>
              )
            ) : filteredDevices.length === 0 ? (
              <div className="h-full flex items-center justify-center text-[13px] text-[#64748B]">
                当前筛选条件下暂无匹配设备
              </div>
            ) : viewStyle === 'list' ? (
              renderFlatList()
            ) : (
              renderFlatGrid()
            )}
          </div>
        </section>

        {/* RIGHT SUPPORT COLUMN */}
        <div className="min-h-0 flex flex-col gap-2.5 overflow-hidden">
          {/* Card 1: Active repair 5-stage progress + Fault-Cause Icon Breakdown */}
          <section
            className={`flex-[1.15] min-h-0 rounded-[12px] bg-white border px-4 py-3 flex flex-col overflow-hidden ${cardSurfaceShadow}`}
            style={{ borderColor: activeTheme.cardBorder }}
          >
            <div className="flex items-baseline justify-between pb-2 border-b border-[#E2E8F0] shrink-0">
              <h2 className="text-[14.5px] font-semibold text-[#0F172A]">
                报修实时追踪与损坏原因分布
              </h2>
              <span className="text-[11px] font-mono tabular-nums text-[#64748B]">
                {deptData.deptActiveOrders.length > 0
                  ? `在修 ${deptData.deptActiveOrders.length} 项`
                  : '0 故障停机'}
              </span>
            </div>

            <div className="flex-1 min-h-0 flex flex-col gap-2 pt-2 overflow-hidden">
              {deptData.deptActiveOrders.length === 0 ? (
                <div className="rounded-[8px] border border-[#BBF7D0] bg-[#F0FDF4] px-3 py-2 flex items-center justify-between gap-2 shrink-0">
                  <div className="min-w-0">
                    <div className="text-[12.5px] font-bold text-[#15803D] truncate">
                      全科 {deptData.level2Groups.length} 类 {deptData.totalCount} 台运行平稳
                    </div>
                    <div className="text-[10.5px] text-[#166534] truncate">
                      扫码报修后将在此实时同步 5 阶段维修进度
                    </div>
                  </div>
                  <CheckCircle2 className="w-5 h-5 text-[#15803D] shrink-0" />
                </div>
              ) : (
                <div className="flex flex-col gap-1.5 shrink-0">
                  {deptData.deptActiveOrders.slice(0, 2).map((wo) => {
                    const curStep = getStepIndex(wo.status);
                    const causeVis = toVisual(
                      inferFaultCategoryFromText(wo.faultDescription || '', wo.faultCategory)
                    );
                    const WoIcon = causeVis.Icon;
                    return (
                      <div
                        key={wo.id}
                        className="rounded-[8px] border border-[#E2E8F0] bg-[#F8FAFC] px-2.5 py-2 flex flex-col gap-1.5"
                      >
                        <div className="flex items-center justify-between gap-1.5 text-[12px]">
                          <div className="min-w-0 flex items-center gap-1.5">
                            <span
                              className="w-5 h-5 rounded-[5px] border flex items-center justify-center shrink-0"
                              style={{
                                backgroundColor: causeVis.bg,
                                borderColor: causeVis.border,
                                color: causeVis.color,
                              }}
                              title={causeVis.label}
                            >
                              <WoIcon className="w-3 h-3" strokeWidth={2.3} />
                            </span>
                            <span className="font-semibold text-[#0F172A] truncate">
                              {wo.equipmentName}
                            </span>
                          </div>
                          <span className="text-[10.5px] font-mono text-[#475569] shrink-0">
                            {wo.assignedEngineerName || '待派工'}
                          </span>
                        </div>
                        <div className="grid grid-cols-5 gap-1">
                          {PROGRESS_STEPS.map((st, idx) => {
                            const done = idx <= curStep;
                            const isCurrent = idx === curStep;
                            return (
                              <div key={st.key} className="flex flex-col gap-0.5">
                                <div
                                  className="h-[4px] rounded-full"
                                  style={{
                                    backgroundColor: done ? accent : '#CBD5E1',
                                    opacity: isCurrent ? 1 : done ? 0.65 : 1,
                                  }}
                                />
                                <span
                                  className={`text-[9.5px] text-center truncate ${
                                    isCurrent ? 'font-bold text-[#0F172A]' : 'text-[#64748B]'
                                  }`}
                                >
                                  {st.label}
                                </span>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}

              {/* Historical Fault-Cause Icon Distribution */}
              <div className="shrink-0 pt-1 border-t border-[#F1F5F9]">
                <div className="flex items-center justify-between text-[11px] font-semibold text-[#64748B] mb-1.5">
                  <span>本科室高频损坏原因图标统计</span>
                  <span className="font-mono tabular-nums">
                    累计 {deptData.causeStats.reduce((s, x) => s + x.count, 0)} 次
                  </span>
                </div>
                {deptData.causeStats.length === 0 ? (
                  <div className="text-[11.5px] text-[#64748B] py-1">
                    暂无历史损坏统计，设备维护状态良好
                  </div>
                ) : (
                  <div className="grid grid-cols-2 gap-1.5">
                    {deptData.causeStats.slice(0, 4).map(({ visual, count }) => {
                      const IconComp = visual.Icon;
                      const maxCnt = deptData.causeStats[0]?.count || 1;
                      return (
                        <div
                          key={visual.key}
                          className="rounded-[7px] border border-[#E2E8F0] bg-[#F8FAFC] px-2 py-1.5 flex items-center gap-2 min-w-0"
                        >
                          <span
                            className="w-6 h-6 rounded-[5px] border flex items-center justify-center shrink-0"
                            style={{
                              backgroundColor: visual.bg,
                              borderColor: visual.border,
                              color: visual.color,
                            }}
                          >
                            <IconComp className="w-3.5 h-3.5" strokeWidth={2.3} />
                          </span>
                          <div className="flex-1 min-w-0">
                            <div className="flex items-center justify-between text-[11px]">
                              <span className="font-semibold text-[#0F172A] truncate">
                                {visual.label}
                              </span>
                              <span
                                className="font-mono font-bold tabular-nums"
                                style={{ color: visual.color }}
                              >
                                {count}次
                              </span>
                            </div>
                            <div className="h-[3.5px] rounded-full bg-[#E2E8F0] overflow-hidden mt-1">
                              <div
                                className="h-full rounded-full"
                                style={{
                                  width: `${Math.max(15, (count / maxCnt) * 100)}%`,
                                  backgroundColor: visual.color,
                                }}
                              />
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Recent closed repairs */}
              <div className="flex-1 min-h-0 flex flex-col pt-1 border-t border-[#F1F5F9] overflow-hidden">
                <div className="flex items-center justify-between text-[11px] font-semibold text-[#64748B] pb-1 shrink-0">
                  <span>近期闭环维修记录</span>
                  <span className="font-mono">含原因图标</span>
                </div>
                <div className="flex-1 min-h-0 flex flex-col justify-between overflow-hidden">
                  {deptData.recentServiceLogs.length === 0 ? (
                    <div className="text-[11.5px] text-[#64748B] py-1">
                      近期以常态化预防性巡检为主
                    </div>
                  ) : (
                    deptData.recentServiceLogs.map((log) => {
                      const LogIcon = log.visual.Icon;
                      return (
                        <div
                          key={log.id}
                          className="flex items-center justify-between gap-2 text-[11.5px] py-0.5 border-b border-[#F1F5F9] last:border-b-0 min-w-0"
                        >
                          <div className="flex items-center gap-1.5 min-w-0">
                            <span
                              className="w-4 h-4 rounded-[4px] border flex items-center justify-center shrink-0"
                              style={{
                                backgroundColor: log.visual.bg,
                                borderColor: log.visual.border,
                                color: log.visual.color,
                              }}
                              title={log.visual.label}
                            >
                              <LogIcon className="w-2.5 h-2.5" strokeWidth={2.3} />
                            </span>
                            <span className="font-semibold text-[#0F172A] truncate">
                              {log.equipmentName}
                            </span>
                          </div>
                          <span className="text-[#475569] truncate text-[11px] max-w-[140px]">
                            {log.summary}
                          </span>
                          <span className="font-mono text-[10.5px] text-[#64748B] shrink-0">
                            {log.date || '近期'}
                          </span>
                        </div>
                      );
                    })
                  )}
                </div>
              </div>
            </div>
          </section>

          {/* Card 2: Emergency Reserve Readiness + Dedicated Engineers */}
          <section
            className={`shrink-0 rounded-[12px] bg-white border px-4 py-2.5 flex flex-col gap-2 ${cardSurfaceShadow}`}
            style={{ borderColor: activeTheme.cardBorder }}
          >
            <div className="flex items-baseline justify-between pb-1 border-b border-[#E2E8F0]">
              <h2 className="text-[13.5px] font-semibold text-[#0F172A]">
                院级急救备机待命 · 专属医工直联
              </h2>
              <span className="text-[11px] font-mono font-bold text-[#059669]">
                24H 内线 7991237
              </span>
            </div>

            <div className="grid grid-cols-4 gap-1.5">
              {deptData.reserveByCategory.map((cat) => (
                <div
                  key={cat.category}
                  className="rounded-[7px] border border-[#E2E8F0] bg-[#F8FAFC] px-2 py-1 text-center"
                >
                  <div className="text-[10px] text-[#64748B] truncate">{cat.category}</div>
                  <div className="text-[13.5px] font-bold font-mono tabular-nums text-[#059669] leading-tight">
                    {cat.available}
                    <span className="text-[10px] font-normal text-[#64748B]">/{cat.total}</span>
                  </div>
                </div>
              ))}
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div className="rounded-[7px] border border-[#E2E8F0] bg-[#F8FAFC] px-2.5 py-1.5">
                <div className="text-[10px] text-[#64748B]">主责医学工程师</div>
                <div className="flex items-baseline justify-between mt-0.5">
                  <span className="text-[13px] font-bold text-[#0F172A]">
                    {deptData.assignedEngineer?.name || deptInfo.manager}
                  </span>
                  <span className="text-[11px] font-mono font-bold" style={{ color: accent }}>
                    {deptData.assignedEngineer?.phone || '61237'}
                  </span>
                </div>
              </div>
              <div className="rounded-[7px] border border-[#E2E8F0] bg-[#F8FAFC] px-2.5 py-1.5">
                <div className="text-[10px] text-[#64748B]">协同备班工程师</div>
                <div className="flex items-baseline justify-between mt-0.5">
                  <span className="text-[13px] font-bold text-[#0F172A]">
                    {deptData.backupEngineer?.name || '值班听班'}
                  </span>
                  <span className="text-[11px] font-mono font-bold text-[#475569]">
                    {deptData.backupEngineer?.phone || '61238'}
                  </span>
                </div>
              </div>
            </div>
          </section>

          {/* Card 3: Priority Clinical Departments Quick Switch */}
          <section
            className={`shrink-0 rounded-[12px] bg-white border px-4 py-2.5 flex flex-col gap-1.5 ${cardSurfaceShadow}`}
            style={{ borderColor: activeTheme.cardBorder }}
          >
            <div className="flex items-baseline justify-between pb-1 border-b border-[#E2E8F0]">
              <h2 className="text-[13.5px] font-semibold text-[#0F172A]">重点临床科室速览切换</h2>
              <span className="text-[10.5px] font-mono text-[#64748B]">
                {departmentMode === 'rotate_priority' ? '20秒自动轮播' : '已锁定单科'}
              </span>
            </div>
            <div className="grid grid-cols-2 gap-1.5">
              {deptData.prioritySummaries.map((item) => {
                const isActive = item.dept === targetDepartment;
                return (
                  <button
                    key={item.dept}
                    type="button"
                    onClick={() => onSelectDepartment(item.dept)}
                    className={`px-2.5 py-1.5 rounded-[7px] text-[11.5px] font-medium flex items-center justify-between gap-1.5 border transition cursor-pointer ${
                      isActive
                        ? 'text-white border-transparent'
                        : 'bg-[#F8FAFC] text-[#1E293B] border-[#E2E8F0] hover:bg-[#F1F5F9]'
                    }`}
                    style={isActive ? { backgroundColor: accent } : undefined}
                  >
                    <span className="truncate">{item.dept}</span>
                    <span
                      className={`font-mono text-[10.5px] shrink-0 ${
                        isActive
                          ? 'text-white/90'
                          : item.faults > 0
                            ? 'text-[#DC2626] font-bold'
                            : 'text-[#059669]'
                      }`}
                    >
                      {item.l2Count}类·{item.count}台
                    </span>
                  </button>
                );
              })}
            </div>
          </section>
        </div>
      </div>

      {/* ==================== LEVEL-2 CATEGORY DRILL-DOWN MODAL (点击二级分类查看全部逐台设备) ==================== */}
      {inspectedCategory && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/40 flex items-center justify-center p-6"
          onClick={() => setInspectedCategoryKey(null)}
        >
          <div
            className="w-full max-w-[960px] max-h-[82vh] rounded-[14px] bg-white border border-[#CBD5E1] shadow-2xl flex flex-col overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Modal Header */}
            <div className="px-5 py-3.5 border-b border-[#E2E8F0] flex items-center justify-between gap-4 shrink-0 bg-[#F8FAFC]">
              <div className="flex items-center gap-3 min-w-0">
                <div
                  className="w-10 h-10 rounded-[9px] border shrink-0 flex items-center justify-center"
                  style={{
                    backgroundColor: inspectedCategory.primaryVisual.bg,
                    borderColor: inspectedCategory.primaryVisual.border,
                    color: inspectedCategory.primaryVisual.color,
                  }}
                >
                  {React.createElement(inspectedCategory.primaryVisual.Icon, {
                    className: 'w-5 h-5',
                    strokeWidth: 2.3,
                  })}
                </div>
                <div className="min-w-0">
                  <div className="text-[16px] font-bold text-[#0F172A] truncate">
                    {targetDepartment} · {inspectedCategory.name}
                  </div>
                  <div className="text-[12px] text-[#64748B] font-mono tabular-nums mt-0.5">
                    共 {inspectedCategory.totalCount} 台 · 正常{' '}
                    {inspectedCategory.normalCount - inspectedCategory.attentionCount} · 关注{' '}
                    {inspectedCategory.attentionCount} · 保养 {inspectedCategory.maintCount} · 待修{' '}
                    {inspectedCategory.faultCount} · 均健康 {inspectedCategory.avgHealth}分 · 原值{' '}
                    {inspectedCategory.totalValueWan.toFixed(1)}万
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setInspectedCategoryKey(null)}
                className="p-1.5 rounded-[8px] text-[#64748B] hover:text-[#0F172A] hover:bg-[#E2E8F0]/60 cursor-pointer"
                aria-label="关闭分类明细"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Table Header */}
            <div
              className="grid items-center px-5 py-2 bg-[#F8FAFC] border-b border-[#E2E8F0] text-[11px] font-semibold text-[#64748B] shrink-0"
              style={{
                gridTemplateColumns:
                  '34px 74px minmax(150px,1.4fr) minmax(130px,1.2fr) minmax(160px,1.5fr) 64px 58px 98px 70px',
                gap: '8px',
              }}
            >
              <span className="text-center">图标</span>
              <span>科编/编号</span>
              <span>设备名称</span>
              <span>规格型号 · 位置</span>
              <span>当前状态 / 故障说明</span>
              <span className="text-right">状态</span>
              <span className="text-right">健康度</span>
              <span className="text-right">历史主因</span>
              <span className="text-right">原值</span>
            </div>

            {/* Rows */}
            <div className="flex-1 min-h-0 overflow-y-auto divide-y divide-[#F1F5F9]">
              {inspectedCategory.devices.map((dev, idx) => {
                const DevIcon = dev.cause.visual.Icon;
                const HistIcon = dev.cause.historyVisual?.Icon;
                const isF = dev.statusPriority === 0;
                const isM = dev.statusPriority === 1;
                return (
                  <button
                    key={dev.eq.id}
                    type="button"
                    onClick={() => setInspectedDeviceId(dev.eq.id)}
                    className={`w-full grid items-center px-5 py-2 text-left text-[12px] transition-colors cursor-pointer ${
                      isF
                        ? 'bg-[#FEF2F2] hover:bg-[#FEE2E2]'
                        : isM
                          ? 'bg-[#F0F9FF] hover:bg-[#E0F2FE]'
                          : idx % 2 === 1
                            ? 'bg-[#FAFBFD] hover:bg-[#F1F5F9]'
                            : 'bg-white hover:bg-[#F1F5F9]'
                    }`}
                    style={{
                      gridTemplateColumns:
                        '34px 74px minmax(150px,1.4fr) minmax(130px,1.2fr) minmax(160px,1.5fr) 64px 58px 98px 70px',
                      gap: '8px',
                    }}
                  >
                    <span
                      className="w-6 h-6 rounded-[5px] border flex items-center justify-center justify-self-center"
                      style={{
                        backgroundColor: dev.cause.visual.bg,
                        borderColor: dev.cause.visual.border,
                        color: dev.cause.visual.color,
                      }}
                    >
                      <DevIcon className="w-3.5 h-3.5" strokeWidth={2.3} />
                    </span>
                    <span className="font-mono text-[11px] text-[#64748B] truncate">
                      {dev.eq.internalNo || `#${String(idx + 1).padStart(2, '0')}`}
                    </span>
                    <span className="font-semibold text-[#0F172A] truncate">{dev.eq.name}</span>
                    <span className="text-[11.5px] text-[#475569] truncate">
                      {[dev.eq.model, dev.eq.usageLocation || dev.eq.location]
                        .filter(Boolean)
                        .join(' · ') || '-'}
                    </span>
                    <span
                      className="text-[11.5px] truncate"
                      style={{
                        color: isF ? '#B91C1C' : isM ? '#1D4ED8' : '#64748B',
                        fontWeight: isF || isM ? 600 : 400,
                      }}
                    >
                      {isF || isM ? dev.cause.detailText : `资产号 ${dev.eq.assetNo || dev.eq.id}`}
                    </span>
                    <span
                      className="font-bold text-right text-[11.5px]"
                      style={{
                        color: isF
                          ? '#DC2626'
                          : isM
                            ? '#2563EB'
                            : dev.calDueSoon
                              ? '#D97706'
                              : '#059669',
                      }}
                    >
                      {isF ? '待修' : isM ? '保养' : dev.calDueSoon ? '临检' : '正常'}
                    </span>
                    <span
                      className="font-mono tabular-nums font-semibold text-right text-[11.5px]"
                      style={{
                        color:
                          dev.healthScore >= 85
                            ? '#059669'
                            : dev.healthScore >= 70
                              ? '#D97706'
                              : '#DC2626',
                      }}
                    >
                      {dev.healthScore}分
                    </span>
                    <div className="flex items-center justify-end min-w-0">
                      {dev.cause.historyVisual && HistIcon && dev.cause.historyCount > 0 ? (
                        <span
                          className="inline-flex items-center gap-1 text-[11px] font-medium truncate"
                          style={{ color: dev.cause.historyVisual.color }}
                        >
                          <HistIcon className="w-3 h-3 shrink-0" strokeWidth={2.2} />
                          <span className="truncate">
                            {dev.cause.historyVisual.label}×{dev.cause.historyCount}
                          </span>
                        </span>
                      ) : (
                        <span className="text-[11px] text-[#94A3B8]">—</span>
                      )}
                    </div>
                    <span className="font-mono tabular-nums text-right text-[11.5px] text-[#475569]">
                      {dev.priceWan >= 1
                        ? `${dev.priceWan.toFixed(1)}万`
                        : `${(dev.priceWan * 10000).toFixed(0)}元`}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* ==================== SINGLE EQUIPMENT QUICK INSPECTION OVERLAY ==================== */}
      {inspectedItem && (
        <div
          className="fixed inset-0 z-[60] bg-slate-950/45 flex items-center justify-center p-4"
          onClick={() => setInspectedDeviceId(null)}
        >
          <div
            className="w-full max-w-[560px] rounded-[14px] bg-white border border-[#CBD5E1] shadow-2xl p-5 flex flex-col gap-3.5"
            onClick={(e) => e.stopPropagation()}
          >
            {(() => {
              const { eq, level2Name, activeOrder, cause, calDueSoon, isOveraged, healthScore, priceWan } =
                inspectedItem;
              const CauseIcon = cause.visual.Icon;
              const HistIcon = cause.historyVisual?.Icon;
              const curStep = activeOrder ? getStepIndex(activeOrder.status) : -1;
              return (
                <>
                  <div className="flex items-start justify-between gap-3 pb-3 border-b border-[#E2E8F0]">
                    <div className="flex items-center gap-3 min-w-0">
                      <div
                        className="w-12 h-12 rounded-[10px] border shrink-0 flex flex-col items-center justify-center gap-0.5"
                        style={{
                          backgroundColor: cause.visual.bg,
                          borderColor: cause.visual.border,
                          color: cause.visual.color,
                        }}
                      >
                        <CauseIcon className="w-5 h-5" strokeWidth={2.3} />
                        <span className="text-[9px] font-bold leading-none">
                          {cause.visual.label.slice(0, 4)}
                        </span>
                      </div>
                      <div className="min-w-0">
                        <div className="text-[17px] font-bold text-[#0F172A] truncate">
                          {eq.name}
                        </div>
                        <div className="text-[12px] text-[#64748B] truncate mt-0.5">
                          {[level2Name, eq.model, eq.internalNo ? `科内 ${eq.internalNo}` : '']
                            .filter(Boolean)
                            .join(' · ')}
                        </div>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => setInspectedDeviceId(null)}
                      className="p-1.5 rounded-[8px] text-[#64748B] hover:text-[#0F172A] hover:bg-[#F1F5F9] cursor-pointer"
                      aria-label="关闭设备详情"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>

                  <div className="grid grid-cols-3 gap-2.5 text-[12px]">
                    <div className="rounded-[8px] bg-[#F8FAFC] border border-[#E2E8F0] px-3 py-2">
                      <div className="text-[10.5px] text-[#64748B]">运行状态</div>
                      <div
                        className="text-[14px] font-bold mt-0.5"
                        style={{ color: cause.visual.color }}
                      >
                        {eq.status}
                      </div>
                    </div>
                    <div className="rounded-[8px] bg-[#F8FAFC] border border-[#E2E8F0] px-3 py-2">
                      <div className="text-[10.5px] text-[#64748B]">AI 健康评估</div>
                      <div className="text-[14px] font-bold font-mono tabular-nums text-[#0F172A] mt-0.5">
                        {healthScore} 分
                        {calDueSoon ? ' · 临检' : ''}
                        {isOveraged ? ' · 超龄' : ''}
                      </div>
                    </div>
                    <div className="rounded-[8px] bg-[#F8FAFC] border border-[#E2E8F0] px-3 py-2">
                      <div className="text-[10.5px] text-[#64748B]">资产原值</div>
                      <div className="text-[14px] font-bold font-mono tabular-nums text-[#0F172A] mt-0.5">
                        {priceWan >= 1
                          ? `${priceWan.toFixed(2)} 万元`
                          : `${(priceWan * 10000).toFixed(0)} 元`}
                      </div>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-x-4 gap-y-1.5 text-[12px] text-[#334155]">
                    <div>
                      <span className="text-[#64748B]">资产编号：</span>
                      <span className="font-mono">{eq.assetNo || eq.id}</span>
                    </div>
                    <div>
                      <span className="text-[#64748B]">出厂 SN：</span>
                      <span className="font-mono">{eq.sn || '-'}</span>
                    </div>
                    <div>
                      <span className="text-[#64748B]">存放位置：</span>
                      <span>{eq.usageLocation || eq.location || eq.department}</span>
                    </div>
                    <div>
                      <span className="text-[#64748B]">下次强检：</span>
                      <span className="font-mono">{eq.nextCalibrationDate || '免检/常规'}</span>
                    </div>
                  </div>

                  <div className="rounded-[9px] border border-[#E2E8F0] bg-[#F8FAFC] px-3.5 py-2.5 flex flex-col gap-1.5">
                    <div className="flex items-center justify-between text-[11.5px]">
                      <span className="font-semibold text-[#0F172A]">
                        当前状态 / 故障原因说明（{cause.visual.label}）
                      </span>
                      {cause.historyVisual && HistIcon && cause.historyCount > 0 && (
                        <span
                          className="inline-flex items-center gap-1 font-medium"
                          style={{ color: cause.historyVisual.color }}
                        >
                          <HistIcon className="w-3.5 h-3.5" strokeWidth={2.2} />
                          <span>
                            历史主因：{cause.historyVisual.label}（累计 {cause.historyCount} 次）
                          </span>
                        </span>
                      )}
                    </div>
                    <div className="text-[12.5px] text-[#334155] leading-relaxed">
                      {cause.detailText}
                    </div>
                  </div>

                  {activeOrder && (
                    <div className="rounded-[9px] border border-[#FECACA] bg-[#FEF2F2] px-3.5 py-2.5 flex flex-col gap-2">
                      <div className="flex items-center justify-between text-[12px]">
                        <span className="font-bold text-[#991B1B]">
                          在修工单 {activeOrder.id}
                        </span>
                        <span className="font-mono text-[#7F1D1D]">
                          负责工程师：{activeOrder.assignedEngineerName || '待调度派工'}
                        </span>
                      </div>
                      <div className="grid grid-cols-5 gap-1.5">
                        {PROGRESS_STEPS.map((st, idx) => (
                          <div key={st.key} className="flex flex-col gap-1">
                            <div
                              className="h-[5px] rounded-full"
                              style={{
                                backgroundColor: idx <= curStep ? '#DC2626' : '#FCA5A5',
                                opacity: idx === curStep ? 1 : idx < curStep ? 0.7 : 0.45,
                              }}
                            />
                            <span
                              className={`text-[10px] text-center ${
                                idx === curStep ? 'font-bold text-[#991B1B]' : 'text-[#7F1D1D]/70'
                              }`}
                            >
                              {st.label}
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </>
              );
            })()}
          </div>
        </div>
      )}
    </main>
  );
};

export default ClinicalDepartmentPerspective;
