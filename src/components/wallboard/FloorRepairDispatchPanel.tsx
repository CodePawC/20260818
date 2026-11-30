import React, { useEffect, useMemo, useRef, useState } from 'react';
import { MedicalEquipment } from '../../types';
import { EngineeringWorkOrder, PriorityLevel, WorkOrderStatus } from '../../types/dispatchTypes';
import { SLA_RESPONSE_LIMITS } from '../../utils/dispatchData';
import {
  DEFAULT_BUILDINGS,
  DEFAULT_DEPARTMENTS,
  getDepartmentMasterInfo,
  loadMasterData,
  resolveMasterDepartment,
} from '../../utils/masterData';

export interface FloorRepairDispatchPanelProps {
  activeWorkOrders: EngineeringWorkOrder[];
  p1ActiveOrders: EngineeringWorkOrder[];
  equipmentList: MedicalEquipment[];
  nowMs: number;
  /** When true, omits the redundant active fault list and dedicates 100% of the card to the zero-pagination Apple panoramic floor heatmap */
  heatmapOnly?: boolean;
}

const ACTIVE_PAGE_INTERVAL_MS = 10000;

const PRIORITY_META: Record<PriorityLevel, { shortLabel: string; badgeCls: string }> = {
  P1_CRITICAL: { shortLabel: 'P1急修', badgeCls: 'bg-[#FF3B30] text-white' },
  P2_URGENT: { shortLabel: 'P2紧急', badgeCls: 'bg-[#FF9500] text-white' },
  P3_STANDARD: { shortLabel: 'P3常规', badgeCls: 'bg-[#FEF3C7] text-[#92400E]' },
  P4_PLANNED: { shortLabel: 'P4计划', badgeCls: 'bg-[#E5E5EA] text-[#3A3A3C]' },
};

const STATUS_META: Record<WorkOrderStatus, { label: string }> = {
  pending_dispatch: { label: '待派工' },
  pre_dispatched: { label: '待确认' },
  dispatched: { label: '待接单' },
  accepted: { label: '在途中' },
  arrived_inspecting: { label: '抢修中' },
  waiting_parts: { label: '待备件' },
  repaired_pending_acceptance: { label: '待验收' },
  closed: { label: '已闭环' },
  cancelled: { label: '已撤单' },
};

const AppleBuildingEmblem: React.FC<{ className?: string }> = ({ className = 'w-4 h-4' }) => (
  <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
    <rect
      x="4.5"
      y="3.5"
      width="9.5"
      height="17"
      rx="2"
      stroke="currentColor"
      strokeWidth="1.65"
    />
    <path
      d="M14 9.5H18C18.83 9.5 19.5 10.17 19.5 11V20.5H14"
      stroke="currentColor"
      strokeWidth="1.65"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
    <path
      d="M7.5 7.2H11M7.5 10.5H11M7.5 13.8H11M7.5 17.1H11M16.2 13.5H17.2M16.2 16.8H17.2"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
    />
  </svg>
);

export function normalizeFloorLabel(rawFloor?: string, rawLocation?: string): {
  floorLabel: string;
  floorRank: number;
} {
  const source = (rawFloor || '').trim();
  const extractFromText = (txt: string): { floorLabel: string; floorRank: number } | null => {
    if (!txt) return null;
    const negMatch = txt.match(/(?:B|负|-)(\d+)\s*(?:F|层|楼)?/i);
    if (negMatch) {
      const n = Number(negMatch[1]);
      if (Number.isFinite(n) && n > 0) return { floorLabel: `-1F`.replace('1', String(n)), floorRank: -n };
    }
    const zeroMatch = txt.match(/^0\s*(?:F|层|楼)?$/i);
    if (zeroMatch) {
      return { floorLabel: '0F', floorRank: 0 };
    }
    const posMatch = txt.match(/(\d+)\s*(?:F|层|楼)/i) || txt.match(/^(\d+)$/);
    if (posMatch) {
      const n = Number(posMatch[1]);
      if (Number.isFinite(n) && n > 0) return { floorLabel: `${n}F`, floorRank: n };
    }
    return null;
  };

  return (
    extractFromText(source) ||
    extractFromText(rawLocation || '') || {
      floorLabel: '1F',
      floorRank: 1,
    }
  );
}

export function resolveOrderSpatialInfo(
  wo: EngineeringWorkOrder,
  equipmentMap: Map<string, MedicalEquipment>
): {
  buildingShort: string;
  floorLabel: string;
  floorRank: number;
  department: string;
  roomHint: string;
  nursePhone: string;
} {
  const matchedEq = wo.equipmentId ? equipmentMap.get(wo.equipmentId) : undefined;
  const master = getDepartmentMasterInfo(wo.department || matchedEq?.department);

  const rawBuilding = master.building || wo.building || matchedEq?.building || '1号楼 综合楼';
  const buildingShort = rawBuilding.split(/\s+/)[0] || rawBuilding;

  const { floorLabel, floorRank } = normalizeFloorLabel(
    master.floor || wo.floor || matchedEq?.floor,
    wo.location || matchedEq?.location
  );

  const department = master.department || wo.department || '临床科室';
  const rawLoc = (wo.location || matchedEq?.location || '').trim();
  const roomHint =
    rawLoc && rawLoc !== department && !rawLoc.endsWith(department) ? rawLoc : '';

  return {
    buildingShort,
    floorLabel,
    floorRank,
    department,
    roomHint,
    nursePhone: master.nursePhone || '',
  };
}

function computeElapsedLabel(
  reportTime: string,
  nowMs: number,
  priority: PriorityLevel
): { label: string; isSlaWarning: boolean } {
  const parsed = Date.parse(reportTime.replace(/-/g, '/'));
  if (!Number.isFinite(parsed)) {
    return { label: reportTime.slice(5, 16), isSlaWarning: false };
  }
  const diffMin = Math.max(1, Math.floor((nowMs - parsed) / 60000));
  const slaLimit = SLA_RESPONSE_LIMITS[priority] || 120;
  const isSlaWarning = diffMin >= slaLimit;
  if (diffMin < 60) return { label: `${diffMin}m`, isSlaWarning };
  const hours = Math.floor(diffMin / 60);
  const mins = diffMin % 60;
  if (hours < 24) return { label: `${hours}h${mins > 0 ? `${mins}m` : ''}`, isSlaWarning };
  return { label: `${Math.floor(hours / 24)}d${hours % 24}h`, isSlaWarning };
}

/**
 * Apple HIG Calibrated Semantic Heat Scale:
 * 0 faults       -> Apple clean white frosted tile on #F5F5F7 architectural bed
 * 1 fault        -> Apple System Yellow (#FFD60A / #FFF4BD) luminous warm tile
 * 2 faults       -> Apple System Orange (#FF9500 -> #FF6B00) crisp vivid tile
 * 3+ faults / P1 -> Apple System Red (#FF453A -> #D70015) high-contrast alert tile
 */
function getAppleHeatTileStyle(faultCount: number, hasP1: boolean): {
  tileStyle: React.CSSProperties;
  textColor: string;
  countBg: string;
  countText: string;
  isHot: boolean;
} {
  if (hasP1 || faultCount >= 3) {
    return {
      tileStyle: {
        background: 'linear-gradient(180deg, #FF453A 0%, #D70015 100%)',
        borderColor: 'rgba(185, 28, 28, 0.55)',
        boxShadow: '0 2px 6px rgba(255, 59, 48, 0.30), inset 0 0.5px 0 rgba(255, 255, 255, 0.35)',
      },
      textColor: '#FFFFFF',
      countBg: 'rgba(255, 255, 255, 0.24)',
      countText: '#FFFFFF',
      isHot: true,
    };
  }
  if (faultCount === 2) {
    return {
      tileStyle: {
        background: 'linear-gradient(180deg, #FF9F0A 0%, #F97316 100%)',
        borderColor: 'rgba(234, 88, 12, 0.50)',
        boxShadow: '0 1.5px 5px rgba(255, 149, 0, 0.28), inset 0 0.5px 0 rgba(255, 255, 255, 0.35)',
      },
      textColor: '#FFFFFF',
      countBg: 'rgba(255, 255, 255, 0.25)',
      countText: '#FFFFFF',
      isHot: true,
    };
  }
  if (faultCount === 1) {
    return {
      tileStyle: {
        background: 'linear-gradient(180deg, #FFF3B0 0%, #FFD60A 100%)',
        borderColor: 'rgba(217, 119, 6, 0.45)',
        boxShadow: '0 1px 3px rgba(234, 179, 8, 0.22), inset 0 0.5px 0 rgba(255, 255, 255, 0.65)',
      },
      textColor: '#5C3000',
      countBg: 'rgba(146, 64, 14, 0.16)',
      countText: '#78350F',
      isHot: true,
    };
  }
  return {
    tileStyle: {
      background: '#FFFFFF',
      borderColor: 'rgba(15, 23, 42, 0.08)',
      boxShadow: '0 0.5px 1px rgba(15, 23, 42, 0.04)',
    },
    textColor: '#3A3A3C',
    countBg: 'transparent',
    countText: '#8E8E93',
    isHot: false,
  };
}

function getActiveCardStyle(faultCount: number, hasP1: boolean): {
  cardStyle: React.CSSProperties;
  accentColor: string;
  badgeBg: string;
} {
  if (hasP1 || faultCount >= 3) {
    return {
      cardStyle: {
        background: 'linear-gradient(180deg, #FFF5F5 0%, #FFE8E6 100%)',
        borderColor: 'rgba(255, 59, 48, 0.35)',
      },
      accentColor: '#C81E1E',
      badgeBg: '#FF3B30',
    };
  }
  if (faultCount === 2) {
    return {
      cardStyle: {
        background: 'linear-gradient(180deg, #FFF9F0 0%, #FFEDD5 100%)',
        borderColor: 'rgba(255, 149, 0, 0.42)',
      },
      accentColor: '#B45309',
      badgeBg: '#FF9500',
    };
  }
  return {
    cardStyle: {
      background: 'linear-gradient(180deg, #FFFDF2 0%, #FEF6C7 100%)',
      borderColor: 'rgba(234, 179, 8, 0.45)',
    },
    accentColor: '#854D0E',
    badgeBg: '#EAB308',
  };
}

/**
 * Smart label compacting for ultra-dense floors while keeping full canonical names in tooltips.
 */
function formatPanoramicDeptLabel(
  name: string,
  siblingCount: number,
  buildingLabel: string
): string {
  let label = name.trim();
  // Remove redundant building prefix when already grouped inside that building card
  if (buildingLabel.includes('皮肤病') && label.startsWith('皮肤病医院')) {
    label = label.slice('皮肤病医院'.length);
  }
  if (siblingCount >= 4) {
    label = label
      .replace(/办公室$/, '办')
      .replace(/门诊部$/, '门诊部')
      .replace(/中医不孕不育门诊/, '不孕门诊')
      .replace(/心理咨询门诊/, '心理门诊')
      .replace(/医疗设备应急库/, '应急库')
      .replace(/医共体办/, '医共体办')
      .replace(/医疗安全科/, '医安科')
      .replace(/医疗安全办/, '医安办')
      .replace(/绩效考核科/, '绩效科')
      .replace(/预防保健科/, '防保科')
      .replace(/感染管理科/, '院感科')
      .replace(/后勤保障部/, '后勤部')
      .replace(/医疗设备科/, '设备科')
      .replace(/老干部活动办/, '老干办');
  }
  return label || name;
}

function getBuildingDisplayTitle(buildingShort: string, rawName?: string): {
  code: string;
  subtitle: string;
} {
  if (buildingShort.startsWith('1号楼')) return { code: '1号楼', subtitle: '综合医疗主楼' };
  if (buildingShort.startsWith('2号楼')) return { code: '2号楼', subtitle: '原内科楼' };
  if (buildingShort.startsWith('3号楼')) return { code: '3号楼', subtitle: '原妇幼楼' };
  if (buildingShort.startsWith('4号楼')) return { code: '4号楼', subtitle: '急救站' };
  if (buildingShort.startsWith('5号楼')) return { code: '5号楼', subtitle: '感染楼' };
  if (buildingShort.startsWith('6号楼')) return { code: '6号楼', subtitle: '行政办公楼' };
  if (buildingShort.includes('皮肤病') || rawName?.includes('皮肤病')) {
    return { code: '皮肤病医院', subtitle: '门诊/病房' };
  }
  if (buildingShort.includes('光明路')) return { code: '光明路', subtitle: '外设门诊' };
  if (buildingShort.includes('公用')) return { code: '公用设施', subtitle: '能源保障' };
  return { code: buildingShort, subtitle: '' };
}

interface DepartmentHeatEntry {
  department: string;
  buildingId: string;
  buildingShort: string;
  buildingFullName: string;
  buildingRank: number;
  floorLabel: string;
  floorRank: number;
  masterOrder: number;
  totalDevices: number;
  deviceFaultCount: number;
  activeOrders: EngineeringWorkOrder[];
  totalFaults: number;
  hasP1: boolean;
  hasP2: boolean;
}

interface FloorBandGroup {
  bandKey: string;
  buildingId: string;
  buildingShort: string;
  buildingFullName: string;
  buildingRank: number;
  floorLabel: string;
  floorRank: number;
  totalFaults: number;
  hasP1: boolean;
  faultingDeptCount: number;
  departments: DepartmentHeatEntry[];
}

interface BuildingElevationGroup {
  buildingKey: string;
  buildingShort: string;
  buildingFullName: string;
  buildingRank: number;
  code: string;
  subtitle: string;
  totalFaults: number;
  hasP1: boolean;
  deptCount: number;
  floors: FloorBandGroup[];
}

export const FloorRepairDispatchPanel: React.FC<FloorRepairDispatchPanelProps> = ({
  activeWorkOrders,
  p1ActiveOrders,
  equipmentList,
  nowMs,
  heatmapOnly = false,
}) => {
  const activeListContainerRef = useRef<HTMLDivElement>(null);
  const [activeAreaHeight, setActiveAreaHeight] = useState<number>(260);
  const [activeFaultPage, setActiveFaultPage] = useState<number>(0);

  // Measure Top Active Fault List height so only the top active repair list auto-paginates when > visible slots
  useEffect(() => {
    const activeEl = activeListContainerRef.current;
    if (!activeEl) return;

    const updateSizes = () => {
      if (activeEl.clientHeight > 60) setActiveAreaHeight(activeEl.clientHeight);
    };
    updateSizes();

    if (typeof ResizeObserver !== 'undefined') {
      const ro = new ResizeObserver(updateSizes);
      ro.observe(activeEl);
      return () => ro.disconnect();
    }
    window.addEventListener('resize', updateSizes);
    return () => window.removeEventListener('resize', updateSizes);
  }, []);

  const equipmentMap = useMemo(() => {
    const map = new Map<string, MedicalEquipment>();
    for (const eq of equipmentList) {
      map.set(eq.id, eq);
    }
    return map;
  }, [equipmentList]);

  // Load authoritative building & department archive from 系统基础档案 (masterData)
  const masterCatalog = useMemo(() => {
    const loaded = loadMasterData();
    const buildings =
      loaded.buildings && loaded.buildings.length > 0 ? loaded.buildings : DEFAULT_BUILDINGS;
    const departments =
      loaded.departments && loaded.departments.length > 0
        ? loaded.departments
        : DEFAULT_DEPARTMENTS;

    const buildingRankMap = new Map<string, number>();
    const buildingShortMap = new Map<string, string>();
    const buildingFullNameMap = new Map<string, string>();
    buildings.forEach((b, idx) => {
      const shortCode = b.code || b.name.split(/\s+/)[0] || b.name;
      buildingRankMap.set(b.id, idx);
      buildingRankMap.set(b.name, idx);
      buildingRankMap.set(shortCode, idx);
      buildingShortMap.set(b.id, shortCode);
      buildingShortMap.set(b.name, shortCode);
      buildingFullNameMap.set(b.id, b.name);
      buildingFullNameMap.set(shortCode, b.name);
    });

    const deptOrderMap = new Map<string, number>();
    departments.forEach((d, idx) => {
      deptOrderMap.set(d.name, idx);
    });

    return {
      buildings,
      departments,
      buildingRankMap,
      buildingShortMap,
      buildingFullNameMap,
      deptOrderMap,
    };
  }, []);

  // Aggregate ALL hospital departments strictly anchored to 系统基础档案
  // Organized into Architectural Building Elevations (1号楼 16F→-1F on left wing, 2–6号楼 & campus wings on right)
  const {
    mainTowerBuilding,
    auxiliaryBuildings,
    faultingDepts,
    totalDeptCount,
    faultingDeptCount,
    totalFloorCount,
  } = useMemo(() => {
    const deptMap = new Map<string, DepartmentHeatEntry>();

    const ensureDept = (
      deptNameRaw: string,
      fallbackBuilding?: string,
      fallbackFloor?: string,
      fallbackLoc?: string
    ) => {
      const trimmed = (deptNameRaw || '').trim();
      if (!trimmed || trimmed === '停用库' || trimmed === '报废库') return null;

      const matchedMaster = resolveMasterDepartment(trimmed, masterCatalog.departments);
      const canonicalName = matchedMaster?.name || trimmed;

      let existing = deptMap.get(canonicalName);
      if (!existing) {
        const masterInfo = getDepartmentMasterInfo(canonicalName, masterCatalog.departments);
        const buildingId = matchedMaster?.buildingId || 'BLD-01';
        const rawBuildingName =
          matchedMaster?.buildingName || masterInfo.building || fallbackBuilding || '1号楼 综合楼';
        const buildingShort =
          masterCatalog.buildingShortMap.get(buildingId) ||
          masterCatalog.buildingShortMap.get(rawBuildingName) ||
          rawBuildingName.split(/\s+/)[0] ||
          '1号楼';
        const buildingFullName =
          masterCatalog.buildingFullNameMap.get(buildingId) ||
          masterCatalog.buildingFullNameMap.get(buildingShort) ||
          rawBuildingName;
        const buildingRank =
          masterCatalog.buildingRankMap.get(buildingId) ??
          masterCatalog.buildingRankMap.get(rawBuildingName) ??
          masterCatalog.buildingRankMap.get(buildingShort) ??
          99;

        const { floorLabel, floorRank } = normalizeFloorLabel(
          matchedMaster?.defaultFloor || masterInfo.floor || fallbackFloor,
          fallbackLoc
        );
        const masterOrder = masterCatalog.deptOrderMap.get(canonicalName) ?? 9999;

        existing = {
          department: canonicalName,
          buildingId,
          buildingShort,
          buildingFullName,
          buildingRank,
          floorLabel,
          floorRank,
          masterOrder,
          totalDevices: 0,
          deviceFaultCount: 0,
          activeOrders: [],
          totalFaults: 0,
          hasP1: false,
          hasP2: false,
        };
        deptMap.set(canonicalName, existing);
      }
      return existing;
    };

    // 1. Register every active department present in hospital equipment assets
    for (const eq of equipmentList) {
      if (eq.status === '停用/报废') continue;
      const entry = ensureDept(eq.department, eq.building, eq.floor, eq.location);
      if (!entry) continue;
      entry.totalDevices += 1;
      if (eq.status === '故障待修') {
        entry.deviceFaultCount += 1;
      }
    }

    // 2. Attach all active work orders
    for (const wo of activeWorkOrders) {
      const sp = resolveOrderSpatialInfo(wo, equipmentMap);
      const entry = ensureDept(sp.department, sp.buildingShort, sp.floorLabel, wo.location);
      if (!entry) continue;
      entry.activeOrders.push(wo);
      if (wo.priority === 'P1_CRITICAL') entry.hasP1 = true;
      if (wo.priority === 'P2_URGENT') entry.hasP2 = true;
    }

    const allDepts: DepartmentHeatEntry[] = [];
    for (const entry of deptMap.values()) {
      entry.totalFaults = Math.max(entry.activeOrders.length, entry.deviceFaultCount);
      allDepts.push(entry);
    }

    const hotDepts = allDepts
      .filter((d) => d.totalFaults > 0)
      .sort((a, b) => {
        if (a.hasP1 !== b.hasP1) return a.hasP1 ? -1 : 1;
        if (a.totalFaults !== b.totalFaults) return b.totalFaults - a.totalFaults;
        if (a.buildingRank !== b.buildingRank) return a.buildingRank - b.buildingRank;
        return b.floorRank - a.floorRank;
      });

    // Build Building -> Floor (top-down 16F -> -1F) -> Departments (in 系统基础档案 order)
    const bandMap = new Map<string, FloorBandGroup>();
    for (const dept of allDepts) {
      const bandKey = `${dept.buildingShort}__${dept.floorLabel}`;
      let band = bandMap.get(bandKey);
      if (!band) {
        band = {
          bandKey,
          buildingId: dept.buildingId,
          buildingShort: dept.buildingShort,
          buildingFullName: dept.buildingFullName,
          buildingRank: dept.buildingRank,
          floorLabel: dept.floorLabel,
          floorRank: dept.floorRank,
          totalFaults: 0,
          hasP1: false,
          faultingDeptCount: 0,
          departments: [],
        };
        bandMap.set(bandKey, band);
      }
      band.totalFaults += dept.totalFaults;
      if (dept.hasP1) band.hasP1 = true;
      if (dept.totalFaults > 0) band.faultingDeptCount += 1;
      band.departments.push(dept);
    }

    const buildingMap = new Map<string, BuildingElevationGroup>();
    for (const band of bandMap.values()) {
      band.departments.sort((a, b) => a.masterOrder - b.masterOrder);
      const bKey = band.buildingShort;
      let bGroup = buildingMap.get(bKey);
      if (!bGroup) {
        const display = getBuildingDisplayTitle(band.buildingShort, band.buildingFullName);
        bGroup = {
          buildingKey: bKey,
          buildingShort: band.buildingShort,
          buildingFullName: band.buildingFullName,
          buildingRank: band.buildingRank,
          code: display.code,
          subtitle: display.subtitle,
          totalFaults: 0,
          hasP1: false,
          deptCount: 0,
          floors: [],
        };
        buildingMap.set(bKey, bGroup);
      }
      bGroup.totalFaults += band.totalFaults;
      if (band.hasP1) bGroup.hasP1 = true;
      bGroup.deptCount += band.departments.length;
      bGroup.floors.push(band);
    }

    const sortedBuildings = Array.from(buildingMap.values())
      .map((b) => ({
        ...b,
        // High floor at top: 16F -> 15F -> ... -> 1F -> 0F -> -1F
        floors: b.floors.sort((a, b2) => b2.floorRank - a.floorRank),
      }))
      .sort((a, b) => a.buildingRank - b.buildingRank);

    const mainTower =
      sortedBuildings.find((b) => b.buildingShort === '1号楼' || b.buildingRank === 0) ||
      sortedBuildings[0] ||
      null;
    const auxList = sortedBuildings.filter((b) => b !== mainTower);

    return {
      mainTowerBuilding: mainTower,
      auxiliaryBuildings: auxList,
      faultingDepts: hotDepts,
      totalDeptCount: allDepts.length,
      faultingDeptCount: hotDepts.length,
      totalFloorCount: bandMap.size,
    };
  }, [equipmentList, activeWorkOrders, equipmentMap, masterCatalog]);

  // Dynamic Static Pagination ONLY for Top Active Fault List (never on the bottom panoramic floor map!)
  const activePerPage = useMemo(() => {
    return Math.max(2, Math.min(5, Math.floor((activeAreaHeight - 4) / 66)));
  }, [activeAreaHeight]);

  const activeTotalPages = Math.max(1, Math.ceil(faultingDepts.length / activePerPage));

  useEffect(() => {
    setActiveFaultPage((p) => (p >= activeTotalPages ? 0 : p));
  }, [activeTotalPages]);

  useEffect(() => {
    if (activeTotalPages <= 1) return;
    const timer = window.setInterval(() => {
      setActiveFaultPage((p) => (p + 1) % activeTotalPages);
    }, ACTIVE_PAGE_INTERVAL_MS);
    return () => window.clearInterval(timer);
  }, [activeTotalPages]);

  const safeActivePage = activeFaultPage % activeTotalPages;
  const visibleHotDepts = faultingDepts.slice(
    safeActivePage * activePerPage,
    (safeActivePage + 1) * activePerPage
  );

  // Pair compact single-floor auxiliary buildings side-by-side (e.g. 4号楼 + 5号楼, or 光明路 + 公用)
  const auxRenderBlocks = useMemo(() => {
    const blocks: Array<{ kind: 'single'; building: BuildingElevationGroup } | { kind: 'pair'; items: [BuildingElevationGroup, BuildingElevationGroup] }> = [];
    let i = 0;
    while (i < auxiliaryBuildings.length) {
      const cur = auxiliaryBuildings[i];
      const next = auxiliaryBuildings[i + 1];
      const isCompactSingle = (b: BuildingElevationGroup) =>
        b.floors.length <= 2 && b.deptCount <= 2;
      if (next && isCompactSingle(cur) && isCompactSingle(next)) {
        blocks.push({ kind: 'pair', items: [cur, next] });
        i += 2;
      } else {
        blocks.push({ kind: 'single', building: cur });
        i += 1;
      }
    }
    return blocks;
  }, [auxiliaryBuildings]);

  const renderFloorRow = (
    band: FloorBandGroup,
    buildingDisplayCode: string,
    isMainTower: boolean,
    isGroundSeparator: boolean
  ) => {
    const deptCount = band.departments.length;
    const isDense = deptCount >= 5;
    const hasFloorFault = band.totalFaults > 0;

    // Subtle elevation flex weight so dense floors (e.g. 1号楼 2F / 4F, 6号楼 1F) breathe cleanly without overflow
    const flexGrowWeight = isMainTower
      ? deptCount >= 7
        ? 1.75
        : deptCount >= 5
          ? 1.4
          : deptCount >= 4
            ? 1.15
            : 1
      : deptCount >= 8
        ? 2.2
        : deptCount >= 5
          ? 1.65
          : 1;

    const floorAccentBar = band.hasP1
      ? 'bg-[#FF3B30]'
      : band.totalFaults >= 2
        ? 'bg-[#FF9500]'
        : band.totalFaults === 1
          ? 'bg-[#FFCC00]'
          : 'bg-transparent';

    const floorLabelColor = band.hasP1
      ? 'text-[#D70015] font-bold'
      : band.totalFaults >= 2
        ? 'text-[#C2410C] font-bold'
        : band.totalFaults === 1
          ? 'text-[#92400E] font-bold'
          : 'text-[#6E6E73] font-semibold';

    return (
      <div
        key={band.bandKey}
        style={{ flexGrow: flexGrowWeight, flexBasis: 0 }}
        className={`relative min-h-0 flex items-center gap-1.5 px-1.5 py-[2px] rounded-[6px] transition-colors ${
          hasFloorFault
            ? 'bg-[#FFF9F5]/95 ring-1 ring-[#FF9500]/22'
            : 'bg-white/65'
        } ${isGroundSeparator ? 'mt-[3px] border-t border-dashed border-[#C7C7CC]' : ''}`}
      >
        {/* Subtle Apple Vertical Floor Fault Indicator Hairline */}
        <span
          className={`w-[2.5px] self-stretch my-[2px] rounded-full shrink-0 ${floorAccentBar}`}
          aria-hidden="true"
        />

        {/* Tabular Architectural Floor Elevation Label */}
        <span
          className={`w-[24px] text-right font-mono tabular-nums text-[9.5px] leading-none shrink-0 select-none ${floorLabelColor}`}
          title={`${band.buildingShort} ${band.floorLabel}（共 ${deptCount} 科，故障 ${band.totalFaults} 起）`}
        >
          {band.floorLabel}
        </span>

        {/* Apple Spatial Department Heat Tiles */}
        <div
          className={`flex-1 min-w-0 flex items-center gap-[3px] ${
            isDense ? 'flex-wrap content-center' : 'flex-nowrap'
          }`}
        >
          {band.departments.map((dept) => {
            const heat = getAppleHeatTileStyle(dept.totalFaults, dept.hasP1);
            const displayLabel = formatPanoramicDeptLabel(
              dept.department,
              deptCount,
              buildingDisplayCode
            );

            return (
              <div
                key={`${band.bandKey}-${dept.department}`}
                className={`${
                  isDense ? 'flex-auto' : 'flex-1'
                } min-w-0 inline-flex items-center justify-between gap-1 px-1.5 py-[1.5px] rounded-[4.5px] border transition-all duration-150 ${
                  heat.isHot ? 'z-[1]' : ''
                }`}
                style={heat.tileStyle}
                title={`${band.buildingShort} ${band.floorLabel} · ${dept.department}｜在用设备 ${dept.totalDevices} 台｜当前故障 ${dept.totalFaults} 起`}
              >
                <span
                  className={`truncate text-[9.5px] leading-[1.2] tracking-[-0.01em] ${
                    heat.isHot ? 'font-semibold' : 'font-medium'
                  }`}
                  style={{ color: heat.textColor }}
                >
                  {displayLabel}
                </span>
                {dept.totalFaults > 0 && (
                  <span
                    className="px-1 py-[0.5px] rounded-[3px] text-[8.5px] font-mono tabular-nums font-bold leading-none shrink-0"
                    style={{
                      backgroundColor: heat.countBg,
                      color: heat.countText,
                    }}
                  >
                    {dept.hasP1 ? `P1·${dept.totalFaults}` : dept.totalFaults}
                  </span>
                )}
              </div>
            );
          })}
        </div>
      </div>
    );
  };

  const getBuildingWeight = (b: BuildingElevationGroup) =>
    Math.max(
      1.35,
      b.floors.reduce((acc, fl) => acc + (fl.departments.length >= 6 ? 1.85 : fl.departments.length >= 4 ? 1.3 : 1), 0.45)
    );

  const renderBuildingBlock = (b: BuildingElevationGroup, isInPair = false) => {
    const hasBuildingFault = b.totalFaults > 0;
    return (
      <div
        key={b.buildingKey}
        className={`flex flex-col min-h-0 rounded-[11px] border p-1.5 transition-colors ${
          isInPair ? 'h-full' : ''
        } ${
          hasBuildingFault
            ? 'bg-[#FFFDFB] border-[#FF9500]/30 shadow-[0_1px_4px_rgba(255,149,0,0.08)]'
            : 'bg-[#F5F5F7]/90 border-[#E5E5EA]'
        }`}
        style={
          isInPair
            ? undefined
            : {
                flexGrow: getBuildingWeight(b),
                flexBasis: 0,
              }
        }
      >
        {/* Building Architectural Header */}
        <div className="flex items-center justify-between gap-1.5 px-1 pb-1 mb-0.5 border-b border-black/[0.05] shrink-0">
          <div className="flex items-baseline gap-1 min-w-0">
            <span className="text-[10.5px] font-semibold text-[#1D1D1F] tracking-[-0.015em] truncate">
              {b.code}
            </span>
            {b.subtitle && (
              <span className="text-[9px] text-[#86868B] truncate">{b.subtitle}</span>
            )}
          </div>
          <span
            className={`text-[9px] font-mono tabular-nums shrink-0 ${
              b.hasP1
                ? 'text-[#D70015] font-bold'
                : hasBuildingFault
                  ? 'text-[#C2410C] font-semibold'
                  : 'text-[#86868B]'
            }`}
          >
            {hasBuildingFault ? `${b.totalFaults}起` : `${b.deptCount}科`}
          </span>
        </div>

        {/* All Floors of this Building (zero pagination) */}
        <div className="flex-1 min-h-0 flex flex-col gap-[2px] overflow-hidden">
          {b.floors.map((fl, idx) => {
            const prev = idx > 0 ? b.floors[idx - 1] : null;
            const isGroundSep = Boolean(prev && prev.floorRank >= 1 && fl.floorRank <= 0);
            return renderFloorRow(fl, b.code, false, isGroundSep);
          })}
        </div>
      </div>
    );
  };

  return (
    <div className="bg-white border border-[#E5E5EA] rounded-[18px] shadow-[0_2px_12px_rgba(15,23,42,0.04)] flex-1 min-h-0 flex flex-col overflow-hidden">
      {/* ==================== APPLE-STYLE HEADER + CALIBRATED HEAT LEGEND ==================== */}
      <div className="px-3.5 py-2 border-b border-[#E5E5EA] shrink-0 flex items-center justify-between gap-2 bg-[#FBFBFD]">
        <div className="flex items-center gap-2 min-w-0">
          <div className="w-6.5 h-6.5 rounded-[8px] bg-[#1D1D1F] text-white flex items-center justify-center shrink-0 shadow-xs">
            <AppleBuildingEmblem className="w-3.5 h-3.5" />
          </div>
          <div className="min-w-0">
            <div className="flex items-baseline gap-2 min-w-0">
              <h2 className="text-[14px] font-semibold text-[#1D1D1F] tracking-[-0.015em] truncate leading-tight">
                {heatmapOnly ? '全院楼层科室热力全景' : '全院楼层科室 · 实时故障墙'}
              </h2>
              <span className="text-[10.5px] font-mono tabular-nums text-[#6E6E73] shrink-0">
                故障{' '}
                <strong className={faultingDeptCount > 0 ? 'text-[#D70015]' : 'text-[#059669]'}>
                  {faultingDeptCount}
                </strong>
                /{totalDeptCount}科
              </span>
            </div>
          </div>
        </div>

        {/* Calibrated Apple Semantic Heat Ramp Legend */}
        <div className="flex items-center gap-1.5 text-[10px] shrink-0">
          <span className="inline-flex items-center gap-1 text-[#6E6E73]">
            <span className="w-2.5 h-2.5 rounded-[3px] bg-white border border-black/15" />
            正常
          </span>
          <span className="inline-flex items-center gap-1 text-[#854D0E] font-medium">
            <span
              className="w-2.5 h-2.5 rounded-[3px]"
              style={{ background: 'linear-gradient(180deg, #FFF3B0 0%, #FFD60A 100%)', border: '1px solid rgba(217,119,6,0.45)' }}
            />
            1起
          </span>
          <span className="inline-flex items-center gap-1 text-[#C2410C] font-semibold">
            <span
              className="w-2.5 h-2.5 rounded-[3px]"
              style={{ background: 'linear-gradient(180deg, #FF9F0A 0%, #F97316 100%)' }}
            />
            2起
          </span>
          <span className="inline-flex items-center gap-1 text-[#D70015] font-semibold">
            <span
              className="w-2.5 h-2.5 rounded-[3px]"
              style={{ background: 'linear-gradient(180deg, #FF453A 0%, #D70015 100%)' }}
            />
            3+/急修
          </span>
        </div>
      </div>

      {/* ==================== BODY: OPTIONAL ACTIVE FAULT LIST + PANORAMIC ALL-FLOORS HEATMAP ==================== */}
      <div className="flex-1 min-h-0 flex flex-col overflow-hidden">
        {/* ---------- UPPER: COMPACT STATIC ACTIVE FAULT LIST (Hidden when heatmapOnly) ---------- */}
        {!heatmapOnly && (
        <div className="flex-[3.4] min-h-0 px-3 py-2 border-b border-[#E5E5EA] bg-[#FAFBFD] flex flex-col overflow-hidden">
          <div className="flex items-center justify-between gap-2 text-[11px] mb-1.5 shrink-0">
            <div className="flex items-center gap-1.5 min-w-0">
              <span className="font-semibold text-[#1D1D1F] shrink-0">当前待修故障列表</span>
              <span className="text-[#D1D1D6]" aria-hidden="true">·</span>
              <span className="font-mono tabular-nums text-[#6E6E73] truncate">
                在办{' '}
                <strong className={activeWorkOrders.length > 0 ? 'text-[#D70015]' : 'text-[#059669]'}>
                  {activeWorkOrders.length}
                </strong>{' '}
                项
                {p1ActiveOrders.length > 0 && (
                  <span className="ml-1.5 text-[#D70015] font-semibold">
                    (P1急修 {p1ActiveOrders.length})
                  </span>
                )}
              </span>
            </div>

            {activeTotalPages > 1 ? (
              <div className="flex items-center gap-1.5 shrink-0">
                <div className="flex items-center gap-1">
                  {Array.from({ length: activeTotalPages }).map((_, idx) => (
                    <span
                      key={idx}
                      className={`h-1.5 rounded-full transition-all ${
                        idx === safeActivePage ? 'w-3.5 bg-[#FF3B30]' : 'w-1.5 bg-[#D1D1D6]'
                      }`}
                    />
                  ))}
                </div>
                <span className="font-mono tabular-nums text-[10px] font-semibold text-[#6E6E73]">
                  {safeActivePage + 1}/{activeTotalPages}页
                </span>
              </div>
            ) : (
              <span className="text-[10px] text-[#86868B] shrink-0">静态全显</span>
            )}
          </div>

          <div
            ref={activeListContainerRef}
            className="flex-1 min-h-0 flex flex-col gap-1.5 overflow-hidden"
          >
            {visibleHotDepts.length === 0 ? (
              <div className="flex-1 rounded-[11px] bg-[#F0FDF4] border border-[#BBF7D0] px-3 py-2 text-[12px] font-medium text-[#15803D] flex flex-col items-center justify-center gap-0.5 text-center">
                <span>全院各楼层科室设备均运行正常</span>
                <span className="text-[10.5px] font-mono tabular-nums text-[#16A34A]">
                  当前在修报修 0 项 · 静态值守中
                </span>
              </div>
            ) : (
              visibleHotDepts.map((dept) => {
                const cardTheme = getActiveCardStyle(dept.totalFaults, dept.hasP1);
                const primaryWo = dept.activeOrders[0];
                const pMeta = primaryWo ? PRIORITY_META[primaryWo.priority] : null;
                const sMeta = primaryWo ? STATUS_META[primaryWo.status] : null;
                const elapsed = primaryWo
                  ? computeElapsedLabel(primaryWo.reportTime, nowMs, primaryWo.priority)
                  : null;
                const extraOrdersCount = Math.max(0, dept.activeOrders.length - 1);

                return (
                  <div
                    key={`hot-${dept.department}`}
                    className="rounded-[10px] border px-2.5 py-1.5 space-y-1 shrink-0"
                    style={cardTheme.cardStyle}
                  >
                    <div className="flex items-center justify-between gap-1.5">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <span
                          className="px-1.5 py-0.5 rounded-[5px] text-[9.5px] font-mono tabular-nums font-bold text-white leading-none shrink-0"
                          style={{ backgroundColor: cardTheme.badgeBg }}
                        >
                          {dept.buildingShort} {dept.floorLabel}
                        </span>
                        <span
                          className="text-[12px] font-semibold truncate tracking-[-0.01em]"
                          style={{ color: cardTheme.accentColor }}
                        >
                          {dept.department}
                        </span>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        {pMeta && (
                          <span
                            className={`px-1.5 py-0.5 rounded-[5px] text-[9px] font-semibold leading-none ${pMeta.badgeCls}`}
                          >
                            {pMeta.shortLabel}
                          </span>
                        )}
                        <span
                          className="px-1.5 py-0.5 rounded-[5px] text-[9.5px] font-mono tabular-nums font-bold text-white leading-none"
                          style={{ backgroundColor: cardTheme.badgeBg }}
                        >
                          {dept.totalFaults}起
                        </span>
                      </div>
                    </div>

                    {primaryWo ? (
                      <div className="rounded-[6px] bg-white/92 px-2 py-0.5 text-[10.5px] flex items-center justify-between gap-2">
                        <div className="min-w-0 flex-1 truncate text-[#1D1D1F]">
                          <strong className="font-semibold">{primaryWo.equipmentName}</strong>
                          <span className="text-[#AEAEB2] mx-1">·</span>
                          <span className="text-[#48484A]">{primaryWo.faultDescription}</span>
                          {extraOrdersCount > 0 && (
                            <span className="ml-1 font-mono text-[9.5px] font-semibold text-[#D70015]">
                              (+{extraOrdersCount}单)
                            </span>
                          )}
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0 font-mono tabular-nums text-[10px]">
                          <span className="font-sans font-semibold text-[#1D1D1F]">
                            {primaryWo.assignedEngineerName || '待派'}·{sMeta?.label}
                          </span>
                          {elapsed && (
                            <span
                              className={
                                elapsed.isSlaWarning ? 'text-[#D70015] font-bold' : 'text-[#6E6E73]'
                              }
                            >
                              {elapsed.label}
                            </span>
                          )}
                        </div>
                      </div>
                    ) : (
                      <div className="rounded-[6px] bg-white/88 px-2 py-0.5 text-[10px] text-[#48484A] flex items-center justify-between">
                        <span>设备台账标记故障待修（尚未建单）</span>
                        <strong className="font-mono tabular-nums text-[#D70015]">
                          {dept.deviceFaultCount}台
                        </strong>
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </div>
        )}

        {/* ---------- LOWER: ZERO-PAGINATION APPLE PANORAMIC ARCHITECTURAL FLOOR HEATMAP ---------- */}
        <div className={`${heatmapOnly ? 'flex-1' : 'flex-[6.6]'} min-h-0 px-2.5 py-2 flex flex-col overflow-hidden bg-white`}>
          {/* Panoramic Section Header (only shown in split mode; heatmapOnly puts title in top bar) */}
          {!heatmapOnly && (
          <div className="flex items-center justify-between gap-2 text-[11px] mb-1.5 shrink-0">
            <div className="flex items-center gap-1.5 min-w-0">
              <span className="font-semibold text-[#1D1D1F] tracking-[-0.015em] shrink-0">
                全院楼层科室热力全景
              </span>
              <span className="text-[#D1D1D6]" aria-hidden="true">·</span>
              <span className="text-[10px] text-[#6E6E73] truncate">
                单屏全览 · 无翻页 · 按系统基础档案排布
              </span>
            </div>

            <span className="text-[10px] font-mono tabular-nums text-[#6E6E73] shrink-0">
              {totalFloorCount}层 / {totalDeptCount}科
            </span>
          </div>
          )}

          {/* Dual-Wing Apple Architectural Elevation Canvas:
              Left Wing = 1号楼 综合楼 (16F roof -> -1F basement, full vertical cutaway)
              Right Wing = 2–6号楼 & Campus Buildings (stacked frosted building blocks) */}
          <div className="flex-1 min-h-0 grid grid-cols-[1.18fr_0.82fr] gap-2 overflow-hidden">
            {/* LEFT WING: 1号楼 综合医疗主楼（16F顶层 → -1F地下室 完整立面剖面） */}
            {mainTowerBuilding && (
              <div
                className={`min-h-0 flex flex-col rounded-[12px] border p-1.5 overflow-hidden ${
                  mainTowerBuilding.totalFaults > 0
                    ? 'bg-[#FFFDFB] border-[#FF9500]/30 shadow-[0_1px_5px_rgba(255,149,0,0.08)]'
                    : 'bg-[#F5F5F7]/90 border-[#E5E5EA]'
                }`}
              >
                {/* Rooftop Architectural Header */}
                <div className="flex items-center justify-between gap-1.5 px-1.5 pb-1 mb-0.5 border-b border-black/[0.06] shrink-0">
                  <div className="flex items-baseline gap-1.5 min-w-0">
                    <span className="text-[11px] font-semibold text-[#1D1D1F] tracking-[-0.015em]">
                      {mainTowerBuilding.code}
                    </span>
                    <span className="text-[9.5px] text-[#86868B] truncate">
                      {mainTowerBuilding.subtitle}（16F→-1F）
                    </span>
                  </div>
                  <span
                    className={`text-[9.5px] font-mono tabular-nums shrink-0 ${
                      mainTowerBuilding.hasP1
                        ? 'text-[#D70015] font-bold'
                        : mainTowerBuilding.totalFaults > 0
                          ? 'text-[#C2410C] font-semibold'
                          : 'text-[#86868B]'
                    }`}
                  >
                    {mainTowerBuilding.totalFaults > 0
                      ? `故障 ${mainTowerBuilding.totalFaults}起`
                      : `${mainTowerBuilding.deptCount}科全正常`}
                  </span>
                </div>

                {/* Every single floor of 1号楼 from 16F at top down to -1F at bottom */}
                <div className="flex-1 min-h-0 flex flex-col gap-[2px] overflow-hidden">
                  {mainTowerBuilding.floors.map((fl, idx) => {
                    const prev = idx > 0 ? mainTowerBuilding.floors[idx - 1] : null;
                    const isGroundSep = Boolean(prev && prev.floorRank >= 1 && fl.floorRank <= 0);
                    return renderFloorRow(fl, mainTowerBuilding.code, true, isGroundSep);
                  })}
                </div>
              </div>
            )}

            {/* RIGHT WING: 2–6号楼及配套院区建筑群（全部同屏直览） */}
            {auxiliaryBuildings.length > 0 && (
              <div className="min-h-0 flex flex-col gap-1.5 overflow-hidden">
                {auxRenderBlocks.map((block) => {
                  if (block.kind === 'pair') {
                    const [leftB, rightB] = block.items;
                    const pairWeight = Math.max(getBuildingWeight(leftB), getBuildingWeight(rightB));
                    return (
                      <div
                        key={`${leftB.buildingKey}-${rightB.buildingKey}`}
                        className="grid grid-cols-2 gap-1.5 min-h-0"
                        style={{ flexGrow: pairWeight, flexBasis: 0 }}
                      >
                        {renderBuildingBlock(leftB, true)}
                        {renderBuildingBlock(rightB, true)}
                      </div>
                    );
                  }
                  return renderBuildingBlock(block.building, false);
                })}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};

export default FloorRepairDispatchPanel;
