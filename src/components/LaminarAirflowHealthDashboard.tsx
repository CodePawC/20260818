import React, { useMemo, useState } from 'react';
import {
  Wind,
  Search,
  RotateCcw,
  Camera,
  QrCode,
  Calendar,
  Clock,
  AlertTriangle,
  AlertOctagon,
  CheckCircle2,
  Eye,
  ArrowUpRight,
  ChevronDown,
  ChevronUp,
  Gauge,
  FileText,
  GitBranch,
  Wrench,
  ClipboardCheck,
  Building2,
  Layers,
  ArrowRight,
  X
} from 'lucide-react';
import {
  MedicalEquipment,
  LaminarFilterStageKey,
  LaminarTopologyRoom
} from '../types';
import {
  deriveLaminarTopologyRooms,
  evaluateOperatingRoomsTopologyHealth,
  buildUnitCoverageMap,
  getOverallLaminarFilterSummary,
  getLaminarUnitRole,
  getLaminarUnitRoleLabel,
  OperatingRoomTopologyHealth
} from '../utils/laminarFilterUtils';
import { LaminarTopologyEditorModal } from './LaminarTopologyEditorModal';
import { LaminarUnitEventModal, UnitEventMode } from './LaminarUnitEventModal';

export type HorizonStatusLevel = 'green' | 'yellow' | 'red';
export type DashboardPerspective = 'or_view' | 'unit_view';

interface LaminarAirflowHealthDashboardProps {
  equipmentList: MedicalEquipment[];
  laminarRooms?: LaminarTopologyRoom[];
  onOpenFilterScan?: (device: MedicalEquipment, preselectedStages?: LaminarFilterStageKey[]) => void;
  onOpenExportQr?: () => void;
  onSelectDeviceDetail?: (device: MedicalEquipment, initialTab?: 'laminar_filters' | 'basic') => void;
  onNavigateToLedger?: () => void;
  onTopologySaved?: (rooms: LaminarTopologyRoom[], updatedEquipmentList: MedicalEquipment[], message: string) => void;
  onUnitCreated?: (unit: MedicalEquipment, updatedEquipmentList: MedicalEquipment[], updatedRooms: LaminarTopologyRoom[], message: string) => void;
  onUnitEquipmentUpdated?: (updatedUnit: MedicalEquipment, message: string) => void;
  compactHeader?: boolean;
}

const HEALTH_STYLE: Record<
  HorizonStatusLevel,
  {
    dotBg: string;
    barBg: string;
    text: string;
    surface: string;
    border: string;
    label: string;
  }
> = {
  red: {
    dotBg: 'bg-red-600',
    barBg: 'bg-red-600',
    text: 'text-red-700',
    surface: 'bg-red-50/80',
    border: 'border-red-200',
    label: '异常红警'
  },
  yellow: {
    dotBg: 'bg-amber-500',
    barBg: 'bg-amber-500',
    text: 'text-amber-800',
    surface: 'bg-amber-50/80',
    border: 'border-amber-200',
    label: '30天内待换'
  },
  green: {
    dotBg: 'bg-emerald-600',
    barBg: 'bg-emerald-600',
    text: 'text-emerald-700',
    surface: 'bg-emerald-50/70',
    border: 'border-emerald-200',
    label: '健康达标'
  }
};

export const LaminarAirflowHealthDashboard: React.FC<LaminarAirflowHealthDashboardProps> = ({
  equipmentList,
  laminarRooms,
  onOpenFilterScan,
  onOpenExportQr,
  onSelectDeviceDetail,
  onNavigateToLedger,
  onTopologySaved,
  onUnitCreated,
  onUnitEquipmentUpdated,
  compactHeader = false
}) => {
  const [perspective, setPerspective] = useState<DashboardPerspective>('or_view');
  const [statusFilter, setStatusFilter] = useState<'all' | HorizonStatusLevel>('all');
  const [gradeFilter, setGradeFilter] = useState<string>('all');
  const [stageFocusFilter, setStageFocusFilter] = useState<'all' | LaminarFilterStageKey>('all');
  const [unitRoleFilter, setUnitRoleFilter] = useState<'all' | 'fresh_air' | 'circulating' | 'room_terminal'>('all');
  const [keyword, setKeyword] = useState<string>('');
  const [showScheduleStrip, setShowScheduleStrip] = useState<boolean>(true);
  const [showTerminalSection, setShowTerminalSection] = useState<boolean>(false);

  const [previewPhoto, setPreviewPhoto] = useState<{ url: string; title: string } | null>(null);
  const [drilldownRoomId, setDrilldownRoomId] = useState<string | null>(null);
  const [isTopologyEditorOpen, setIsTopologyEditorOpen] = useState<boolean>(false);
  const [unitEventModal, setUnitEventModal] = useState<{
    unit: MedicalEquipment;
    mode: UnitEventMode;
  } | null>(null);

  const effectiveRooms = useMemo(
    () => deriveLaminarTopologyRooms(equipmentList, laminarRooms),
    [equipmentList, laminarRooms]
  );

  const roomHealthList = useMemo<OperatingRoomTopologyHealth[]>(
    () => evaluateOperatingRoomsTopologyHealth(effectiveRooms, equipmentList),
    [effectiveRooms, equipmentList]
  );

  const coverageMap = useMemo(
    () => buildUnitCoverageMap(equipmentList, effectiveRooms),
    [equipmentList, effectiveRooms]
  );

  const laminarUnits = useMemo(() => {
    const order = { fresh_air: 0, circulating: 1, room_terminal: 2 };
    return equipmentList
      .filter(eq => Boolean(eq.laminarFilterConfig))
      .sort((a, b) => order[getLaminarUnitRole(a)] - order[getLaminarUnitRole(b)]);
  }, [equipmentList]);

  // Evaluated unit health items for Equipment Dept View
  const unitItems = useMemo(() => {
    return laminarUnits.map(unit => {
      const role = getLaminarUnitRole(unit);
      const cov = coverageMap.get(unit.id);
      const filterSummary = getOverallLaminarFilterSummary(unit);
      const isFaulted = unit.status === '故障待修' || unit.status === '停用/报废';
      const isHold = unit.status === '维护保养中';

      let healthLevel: HorizonStatusLevel = 'green';
      if (isFaulted || filterSummary?.overallStatus === 'overdue') {
        healthLevel = 'red';
      } else if (isHold || filterSummary?.overallStatus === 'due_soon') {
        healthLevel = 'yellow';
      }

      const earliestDays = filterSummary?.earliest?.daysRemaining ?? 999;

      return {
        unit,
        role,
        roleLabel: getLaminarUnitRoleLabel(role),
        coverage: cov,
        filterSummary,
        healthLevel,
        isFaulted,
        isHold,
        earliestDays,
        latestFilterRecord: unit.laminarFilterRecords?.[0],
        latestRepairRecord: unit.repairRecords?.[0]
      };
    });
  }, [laminarUnits, coverageMap]);

  // Global KPI stats for OR perspective
  const orKpis = useMemo(() => {
    const totalRooms = roomHealthList.length;
    const redRooms = roomHealthList.filter(r => r.roomHealthLevel === 'red').length;
    const yellowRooms = roomHealthList.filter(r => r.roomHealthLevel === 'yellow').length;
    const greenRooms = roomHealthList.filter(r => r.roomHealthLevel === 'green').length;
    const faultedRoomCount = roomHealthList.filter(r => r.faultedUnits.length > 0).length;

    let upcomingPrimaryCount = 0;
    let upcomingMediumCount = 0;
    let upcomingHepaCount = 0;
    let totalDueTasks30Days = 0;

    const upcomingQueue: Array<{
      roomHealth: OperatingRoomTopologyHealth;
      stage: OperatingRoomTopologyHealth['allStages'][number];
    }> = [];

    roomHealthList.forEach(rh => {
      rh.allStages.forEach(st => {
        if (st.daysRemaining <= 30) {
          totalDueTasks30Days++;
          if (st.stage === 'coarse') upcomingPrimaryCount++;
          else if (st.stage === 'medium') upcomingMediumCount++;
          else if (st.stage === 'hepa') upcomingHepaCount++;
          upcomingQueue.push({ roomHealth: rh, stage: st });
        }
      });
    });

    upcomingQueue.sort((a, b) => a.stage.daysRemaining - b.stage.daysRemaining);
    const healthyRate = totalRooms > 0 ? Math.round((greenRooms / totalRooms) * 100) : 100;

    return {
      totalRooms,
      redRooms,
      yellowRooms,
      greenRooms,
      faultedRoomCount,
      healthyRate,
      upcomingPrimaryCount,
      upcomingMediumCount,
      upcomingHepaCount,
      totalDueTasks30Days,
      upcomingQueue
    };
  }, [roomHealthList]);

  // Global KPI stats for Unit (Equipment Dept) perspective
  const unitKpis = useMemo(() => {
    const mauCount = unitItems.filter(u => u.role === 'fresh_air').length;
    const rcuCount = unitItems.filter(u => u.role === 'circulating').length;
    const terminalCount = unitItems.filter(u => u.role === 'room_terminal').length;
    const redUnits = unitItems.filter(u => u.healthLevel === 'red').length;
    const yellowUnits = unitItems.filter(u => u.healthLevel === 'yellow').length;
    const greenUnits = unitItems.filter(u => u.healthLevel === 'green').length;
    const faultedUnits = unitItems.filter(u => u.isFaulted).length;
    return {
      totalUnits: unitItems.length,
      mauCount,
      rcuCount,
      terminalCount,
      redUnits,
      yellowUnits,
      greenUnits,
      faultedUnits
    };
  }, [unitItems]);

  const filteredRooms = useMemo(() => {
    const kw = keyword.trim().toLowerCase();
    return roomHealthList.filter(rh => {
      if (statusFilter !== 'all' && rh.roomHealthLevel !== statusFilter) return false;
      if (gradeFilter !== 'all' && rh.room.cleanlinessGrade !== gradeFilter) return false;
      if (stageFocusFilter !== 'all') {
        const hasStageDue = rh.allStages.some(s => s.stage === stageFocusFilter && s.daysRemaining <= 30);
        if (!hasStageDue) return false;
      }
      if (kw) {
        const hay = `${rh.room.roomName} ${rh.room.id} ${rh.room.cleanlinessGrade} ${rh.circulatingUnit?.id || ''} ${rh.circulatingUnit?.name || ''} ${rh.freshAirUnit?.id || ''} ${rh.freshAirUnit?.name || ''}`.toLowerCase();
        if (!hay.includes(kw)) return false;
      }
      return true;
    });
  }, [roomHealthList, statusFilter, gradeFilter, stageFocusFilter, keyword]);

  const filteredUnits = useMemo(() => {
    const kw = keyword.trim().toLowerCase();
    return unitItems.filter(item => {
      if (statusFilter !== 'all' && item.healthLevel !== statusFilter) return false;
      if (unitRoleFilter !== 'all' && item.role !== unitRoleFilter) return false;
      if (kw) {
        const roomNames = item.coverage?.servedRooms.map(r => r.roomName).join(' ') || '';
        const hay = `${item.unit.id} ${item.unit.name} ${item.unit.model} ${item.unit.codeId || ''} ${item.unit.sn} ${roomNames}`.toLowerCase();
        if (!hay.includes(kw)) return false;
      }
      return true;
    });
  }, [unitItems, statusFilter, unitRoleFilter, keyword]);

  const mauFiltered = useMemo(() => filteredUnits.filter(u => u.role === 'fresh_air'), [filteredUnits]);
  const rcuFiltered = useMemo(() => filteredUnits.filter(u => u.role === 'circulating'), [filteredUnits]);
  const terminalFiltered = useMemo(() => filteredUnits.filter(u => u.role === 'room_terminal'), [filteredUnits]);

  const drilldownRoom = useMemo(
    () => (drilldownRoomId ? roomHealthList.find(r => r.room.id === drilldownRoomId) || null : null),
    [drilldownRoomId, roomHealthList]
  );

  const hasActiveFilters =
    statusFilter !== 'all' ||
    gradeFilter !== 'all' ||
    stageFocusFilter !== 'all' ||
    unitRoleFilter !== 'all' ||
    keyword.trim() !== '';

  const resetFilters = () => {
    setStatusFilter('all');
    setGradeFilter('all');
    setStageFocusFilter('all');
    setUnitRoleFilter('all');
    setKeyword('');
  };

  return (
    <div className="flex flex-col gap-4 min-h-0">
      {/* Top Bar Contract: Title + Perspective Switcher + Actions */}
      <div className="bg-white border border-slate-200 rounded-xl px-5 py-4 flex flex-col xl:flex-row xl:items-center justify-between gap-4">
        <div className="min-w-0">
          <div className="flex items-center gap-2.5 flex-wrap">
            <Wind className="w-5 h-5 text-cyan-700 shrink-0" />
            <h1 className="text-base sm:text-lg font-bold text-slate-900 tracking-tight">
              手术室层流空气健康看板 · 新风/循环/手术间三级联动
            </h1>
          </div>
          <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-slate-500">
            <span>新风机组 (MAU) → 循环机组 (RCU) → 手术室末端三级拓扑穿透</span>
            <span aria-hidden="true">·</span>
            <span>共享机组扫码换网或故障登记将实时同步刷新关联手术室</span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          {/* Dual-Perspective Switcher */}
          <div className="inline-flex items-center p-1 bg-slate-100 rounded-lg border border-slate-200">
            <button
              type="button"
              onClick={() => setPerspective('or_view')}
              className={`px-3 py-1.5 rounded-md text-xs font-semibold transition-colors flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0 ${
                perspective === 'or_view'
                  ? 'bg-white text-slate-900 shadow-2xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Building2 className="w-3.5 h-3.5 text-cyan-700" />
              <span>手术室视角 ({orKpis.totalRooms}间)</span>
            </button>
            <button
              type="button"
              onClick={() => setPerspective('unit_view')}
              className={`px-3 py-1.5 rounded-md text-xs font-semibold transition-colors flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0 ${
                perspective === 'unit_view'
                  ? 'bg-white text-slate-900 shadow-2xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Wrench className="w-3.5 h-3.5 text-slate-700" />
              <span>设备科机组视角 ({unitKpis.mauCount}新风/{unitKpis.rcuCount}循环)</span>
            </button>
          </div>

          {!compactHeader && (
            <>
              <button
                type="button"
                onClick={() => setIsTopologyEditorOpen(true)}
                className="px-3 py-2 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold transition-colors flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
              >
                <GitBranch className="w-3.5 h-3.5 text-cyan-700" />
                <span>拓扑绑定设置</span>
              </button>
              {onNavigateToLedger && (
                <button
                  type="button"
                  onClick={onNavigateToLedger}
                  className="px-3 py-2 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold transition-colors flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
                >
                  <FileText className="w-3.5 h-3.5 text-slate-500" />
                  <span>非医特殊台账</span>
                </button>
              )}
              {onOpenExportQr && (
                <button
                  type="button"
                  onClick={onOpenExportQr}
                  className="px-3 py-2 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold transition-colors flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
                >
                  <QrCode className="w-3.5 h-3.5 text-emerald-700" />
                  <span>导出草料生码表</span>
                </button>
              )}
              {onOpenFilterScan && laminarUnits.length > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    const urgentUnit =
                      unitItems.find(u => u.role === 'circulating' && u.healthLevel !== 'green') ||
                      unitItems.find(u => u.healthLevel !== 'green') ||
                      unitItems[0];
                    const preStages = urgentUnit?.filterSummary?.stages
                      .filter(s => s.status !== 'normal')
                      .map(s => s.stage);
                    onOpenFilterScan(
                      urgentUnit.unit,
                      preStages && preStages.length > 0 ? preStages : undefined
                    );
                  }}
                  className="px-4 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold transition-colors flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
                >
                  <Camera className="w-3.5 h-3.5" />
                  <span>扫码换网 · 拍照存证</span>
                </button>
              )}
            </>
          )}
        </div>
      </div>

      {/* 4-Column Single-Elevation Summary KPI Strip */}
      {perspective === 'or_view' ? (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
          <button
            type="button"
            onClick={() => setStatusFilter('all')}
            className={`text-left bg-white rounded-xl border p-4 transition-colors cursor-pointer ${
              statusFilter === 'all'
                ? 'border-slate-900 ring-1 ring-slate-900/10'
                : 'border-slate-200 hover:border-slate-300'
            }`}
          >
            <div className="flex items-center justify-between text-xs text-slate-500 font-medium">
              <span>纳管洁净手术室 / 辅助区</span>
              <Building2 className="w-4 h-4 text-slate-400" />
            </div>
            <div className="mt-2 flex items-baseline gap-2">
              <span className="text-2xl font-bold font-mono tabular-nums text-slate-900">
                {orKpis.totalRooms}
              </span>
              <span className="text-xs text-slate-500">间临床服务单元</span>
            </div>
            <div className="mt-1.5 text-[11px] text-slate-500 font-mono tabular-nums">
              由 {unitKpis.mauCount} 台新风 + {unitKpis.rcuCount} 台循环联动保障
            </div>
          </button>

          <button
            type="button"
            onClick={() => setStatusFilter(statusFilter === 'red' ? 'all' : 'red')}
            className={`text-left bg-white rounded-xl border p-4 transition-colors cursor-pointer ${
              statusFilter === 'red'
                ? 'border-red-500 ring-1 ring-red-500/20'
                : 'border-slate-200 hover:border-red-300'
            }`}
          >
            <div className="flex items-center justify-between text-xs font-medium text-red-700">
              <span>异常红警 (超期 / 机组故障)</span>
              <AlertOctagon className="w-4 h-4 text-red-600 shrink-0" />
            </div>
            <div className="mt-2 flex items-baseline gap-2">
              <span className="text-2xl font-bold font-mono tabular-nums text-red-700">
                {orKpis.redRooms}
              </span>
              <span className="text-xs text-slate-500">间受影响</span>
            </div>
            <div className="mt-1.5 text-[11px] text-red-700/90">
              {orKpis.faultedRoomCount > 0
                ? `含 ${orKpis.faultedRoomCount} 间受上游机组故障影响`
                : orKpis.redRooms > 0
                  ? '存在超期未换滤网，点击筛选定位'
                  : '当前无红警或停机阻断手术间'}
            </div>
          </button>

          <button
            type="button"
            onClick={() => setStatusFilter(statusFilter === 'yellow' ? 'all' : 'yellow')}
            className={`text-left bg-white rounded-xl border p-4 transition-colors cursor-pointer ${
              statusFilter === 'yellow'
                ? 'border-amber-500 ring-1 ring-amber-500/20'
                : 'border-slate-200 hover:border-amber-300'
            }`}
          >
            <div className="flex items-center justify-between text-xs font-medium text-amber-800">
              <span>未来 30 天待换 (临期预警)</span>
              <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
            </div>
            <div className="mt-2 flex items-baseline gap-2">
              <span className="text-2xl font-bold font-mono tabular-nums text-amber-700">
                {orKpis.yellowRooms}
              </span>
              <span className="text-xs text-slate-500">间手术室</span>
            </div>
            <div className="mt-1.5 text-[11px] text-slate-600 font-mono tabular-nums truncate">
              初效 {orKpis.upcomingPrimaryCount} · 中效 {orKpis.upcomingMediumCount} · 高效 {orKpis.upcomingHepaCount}
            </div>
          </button>

          <button
            type="button"
            onClick={() => setStatusFilter(statusFilter === 'green' ? 'all' : 'green')}
            className={`text-left bg-white rounded-xl border p-4 transition-colors cursor-pointer ${
              statusFilter === 'green'
                ? 'border-emerald-500 ring-1 ring-emerald-500/20'
                : 'border-slate-200 hover:border-emerald-300'
            }`}
          >
            <div className="flex items-center justify-between text-xs font-medium text-emerald-700">
              <span>健康保障达标 (&gt;30 天安全)</span>
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
            </div>
            <div className="mt-2 flex items-baseline gap-2">
              <span className="text-2xl font-bold font-mono tabular-nums text-emerald-700">
                {orKpis.greenRooms}
              </span>
              <span className="text-xs text-slate-500 font-mono tabular-nums">
                / {orKpis.totalRooms} 间 ({orKpis.healthyRate}%)
              </span>
            </div>
            <div className="mt-1.5 text-[11px] text-slate-500">
              上游新风、循环及本室末端全级达标
            </div>
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
          <button
            type="button"
            onClick={() => setStatusFilter('all')}
            className={`text-left bg-white rounded-xl border p-4 transition-colors cursor-pointer ${
              statusFilter === 'all'
                ? 'border-slate-900 ring-1 ring-slate-900/10'
                : 'border-slate-200 hover:border-slate-300'
            }`}
          >
            <div className="flex items-center justify-between text-xs text-slate-500 font-medium">
              <span>物理层流净化机组在册总计</span>
              <Layers className="w-4 h-4 text-slate-400" />
            </div>
            <div className="mt-2 flex items-baseline gap-2">
              <span className="text-2xl font-bold font-mono tabular-nums text-slate-900">
                {unitKpis.totalUnits}
              </span>
              <span className="text-xs text-slate-500">台物理实体</span>
            </div>
            <div className="mt-1.5 text-[11px] text-slate-500 font-mono tabular-nums">
              新风 {unitKpis.mauCount} · 循环 {unitKpis.rcuCount} · 末端 {unitKpis.terminalCount}
            </div>
          </button>

          <button
            type="button"
            onClick={() => setStatusFilter(statusFilter === 'red' ? 'all' : 'red')}
            className={`text-left bg-white rounded-xl border p-4 transition-colors cursor-pointer ${
              statusFilter === 'red'
                ? 'border-red-500 ring-1 ring-red-500/20'
                : 'border-slate-200 hover:border-red-300'
            }`}
          >
            <div className="flex items-center justify-between text-xs font-medium text-red-700">
              <span>故障待修 / 滤网超期机组</span>
              <AlertOctagon className="w-4 h-4 text-red-600 shrink-0" />
            </div>
            <div className="mt-2 flex items-baseline gap-2">
              <span className="text-2xl font-bold font-mono tabular-nums text-red-700">
                {unitKpis.redUnits}
              </span>
              <span className="text-xs text-slate-500">台需处置</span>
            </div>
            <div className="mt-1.5 text-[11px] text-red-700/90">
              {unitKpis.faultedUnits > 0
                ? `其中 ${unitKpis.faultedUnits} 台处于故障/停用态`
                : '可直接在机组登记故障或修复恢复'}
            </div>
          </button>

          <button
            type="button"
            onClick={() => setStatusFilter(statusFilter === 'yellow' ? 'all' : 'yellow')}
            className={`text-left bg-white rounded-xl border p-4 transition-colors cursor-pointer ${
              statusFilter === 'yellow'
                ? 'border-amber-500 ring-1 ring-amber-500/20'
                : 'border-slate-200 hover:border-amber-300'
            }`}
          >
            <div className="flex items-center justify-between text-xs font-medium text-amber-800">
              <span>未来 30 天滤网待换机组</span>
              <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
            </div>
            <div className="mt-2 flex items-baseline gap-2">
              <span className="text-2xl font-bold font-mono tabular-nums text-amber-700">
                {unitKpis.yellowUnits}
              </span>
              <span className="text-xs text-slate-500">台机组临期</span>
            </div>
            <div className="mt-1.5 text-[11px] text-slate-600">
              支持机房扫草料活码一次性刷新多间
            </div>
          </button>

          <button
            type="button"
            onClick={() => setStatusFilter(statusFilter === 'green' ? 'all' : 'green')}
            className={`text-left bg-white rounded-xl border p-4 transition-colors cursor-pointer ${
              statusFilter === 'green'
                ? 'border-emerald-500 ring-1 ring-emerald-500/20'
                : 'border-slate-200 hover:border-emerald-300'
            }`}
          >
            <div className="flex items-center justify-between text-xs font-medium text-emerald-700">
              <span>运行与滤网均达标机组</span>
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
            </div>
            <div className="mt-2 flex items-baseline gap-2">
              <span className="text-2xl font-bold font-mono tabular-nums text-emerald-700">
                {unitKpis.greenUnits}
              </span>
              <span className="text-xs text-slate-500 font-mono tabular-nums">
                / {unitKpis.totalUnits} 台
              </span>
            </div>
            <div className="mt-1.5 text-[11px] text-slate-500">
              可随时在机组卡片追加保养巡检日志
            </div>
          </button>
        </div>
      )}

      {/* Upcoming 30-Day Cross-Chain Replacement Queue (shown in OR view) */}
      {perspective === 'or_view' && orKpis.upcomingQueue.length > 0 && (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <button
            type="button"
            onClick={() => setShowScheduleStrip(prev => !prev)}
            className="w-full px-5 py-3 flex items-center justify-between text-left hover:bg-slate-50/70 transition-colors cursor-pointer"
          >
            <div className="flex items-center gap-2.5 min-w-0">
              <Calendar className="w-4 h-4 text-slate-600 shrink-0" />
              <span className="text-xs sm:text-sm font-bold text-slate-900">
                未来 30 天全链路待换滤网排程（含新风/循环/末端来源定位）
              </span>
              <span className="text-xs text-slate-500 font-mono tabular-nums">
                ({orKpis.upcomingQueue.length} 项关联预警)
              </span>
            </div>
            <div className="flex items-center gap-2 text-xs text-slate-500 shrink-0">
              <span>{showScheduleStrip ? '收起排程' : '展开排程'}</span>
              {showScheduleStrip ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
            </div>
          </button>

          {showScheduleStrip && (
            <div className="border-t border-slate-100 overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-slate-50/80 border-b border-slate-200 text-slate-500 font-semibold">
                    <th className="py-2.5 px-4 whitespace-nowrap">状态指示</th>
                    <th className="py-2.5 px-4 whitespace-nowrap">受影响手术室</th>
                    <th className="py-2.5 px-4 whitespace-nowrap">滤网级别</th>
                    <th className="py-2.5 px-4 whitespace-nowrap">物理安装机组（扫码定位）</th>
                    <th className="py-2.5 px-4 whitespace-nowrap">计划到期日</th>
                    <th className="py-2.5 px-4 text-right whitespace-nowrap">剩余周期</th>
                    <th className="py-2.5 px-4 text-right whitespace-nowrap">快捷处置</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {orKpis.upcomingQueue.map(({ roomHealth, stage }) => {
                    const stStyle = HEALTH_STYLE[stage.healthLevel];
                    return (
                      <tr
                        key={`${roomHealth.room.id}-${stage.sourceUnit.id}-${stage.stage}`}
                        className="hover:bg-slate-50/70 transition-colors"
                      >
                        <td className="py-2.5 px-4 whitespace-nowrap">
                          <span className={`inline-flex items-center gap-1.5 font-semibold ${stStyle.text}`}>
                            <span className={`w-2 h-2 rounded-full ${stStyle.dotBg} shrink-0`} />
                            <span>{stage.healthLevel === 'red' ? '红警超期' : '30天待换'}</span>
                          </span>
                        </td>
                        <td className="py-2.5 px-4 font-semibold text-slate-900 whitespace-nowrap">
                          {roomHealth.room.roomName}
                        </td>
                        <td className="py-2.5 px-4 whitespace-nowrap">
                          <span className="font-semibold text-slate-800">{stage.stageLabel}</span>
                          <span className="ml-1.5 font-mono text-slate-500">({stage.gradeCode})</span>
                        </td>
                        <td className="py-2.5 px-4 text-slate-700 whitespace-nowrap">
                          <span className="font-mono text-[11px] text-cyan-800 font-semibold mr-1.5">
                            {stage.sourceUnit.id}
                          </span>
                          <span className="text-slate-600">{stage.sourceUnit.name}</span>
                        </td>
                        <td className="py-2.5 px-4 font-mono tabular-nums text-slate-700 whitespace-nowrap">
                          {stage.nextDueDate}
                        </td>
                        <td className={`py-2.5 px-4 text-right font-mono tabular-nums font-bold whitespace-nowrap ${stStyle.text}`}>
                          {stage.statusLabel}
                        </td>
                        <td className="py-2.5 px-4 text-right whitespace-nowrap">
                          {onOpenFilterScan && (
                            <button
                              type="button"
                              onClick={() => onOpenFilterScan(stage.sourceUnit, [stage.stage])}
                              className="px-2.5 py-1 rounded-md border border-slate-200 bg-white hover:bg-slate-900 hover:text-white hover:border-slate-900 text-slate-700 text-[11px] font-semibold transition-colors cursor-pointer whitespace-nowrap"
                            >
                              扫码换网
                            </button>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* Filter & Search Toolbar */}
      <div className="bg-white border border-slate-200 rounded-xl px-4 py-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex items-center p-1 bg-slate-100 rounded-lg border border-slate-200">
            {[
              {
                key: 'all' as const,
                label: `全部 (${perspective === 'or_view' ? orKpis.totalRooms : unitKpis.totalUnits})`
              },
              {
                key: 'red' as const,
                label: `红警 (${perspective === 'or_view' ? orKpis.redRooms : unitKpis.redUnits})`,
                dot: 'bg-red-600'
              },
              {
                key: 'yellow' as const,
                label: `30天内 (${perspective === 'or_view' ? orKpis.yellowRooms : unitKpis.yellowUnits})`,
                dot: 'bg-amber-500'
              },
              {
                key: 'green' as const,
                label: `健康 (${perspective === 'or_view' ? orKpis.greenRooms : unitKpis.greenUnits})`,
                dot: 'bg-emerald-600'
              }
            ].map(tab => {
              const active = statusFilter === tab.key;
              return (
                <button
                  key={tab.key}
                  type="button"
                  onClick={() => setStatusFilter(tab.key)}
                  className={`px-3 py-1.5 rounded-md text-xs font-semibold transition-colors flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0 ${
                    active ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {tab.dot && <span className={`w-2 h-2 rounded-full ${tab.dot} shrink-0`} />}
                  <span>{tab.label}</span>
                </button>
              );
            })}
          </div>

          {perspective === 'or_view' ? (
            <>
              <select
                value={stageFocusFilter}
                onChange={e => setStageFocusFilter(e.target.value as 'all' | LaminarFilterStageKey)}
                className="px-3 py-1.5 bg-slate-50 border border-slate-200 rounded-lg text-xs font-medium text-slate-700 focus:outline-none cursor-pointer"
              >
                <option value="all">全部三级滤网</option>
                <option value="coarse">30天待换：初效 (G4)</option>
                <option value="medium">30天待换：中效 (F8)</option>
                <option value="hepa">30天待换：高效 (HEPA)</option>
              </select>

              <select
                value={gradeFilter}
                onChange={e => setGradeFilter(e.target.value)}
                className="px-3 py-1.5 bg-slate-50 border border-slate-200 rounded-lg text-xs font-medium text-slate-700 focus:outline-none cursor-pointer"
              >
                <option value="all">全部洁净等级</option>
                <option value="百级(I级)">百级 (I级) 核心手术间</option>
                <option value="千级(II级)">千级 (II级) 专科手术间</option>
                <option value="万级(III级)">万级 (III级) 辅助/复苏区</option>
              </select>
            </>
          ) : (
            <select
              value={unitRoleFilter}
              onChange={e => setUnitRoleFilter(e.target.value as any)}
              className="px-3 py-1.5 bg-slate-50 border border-slate-200 rounded-lg text-xs font-medium text-slate-700 focus:outline-none cursor-pointer"
            >
              <option value="all">全部层级设备</option>
              <option value="fresh_air">新风机组 (MAU)</option>
              <option value="circulating">循环机组 (RCU/AHU)</option>
              <option value="room_terminal">手术室末端高效 (HEPA)</option>
            </select>
          )}

          {hasActiveFilters && (
            <button
              type="button"
              onClick={resetFilters}
              className="px-2.5 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-600 text-xs font-semibold flex items-center gap-1 cursor-pointer whitespace-nowrap shrink-0"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>重置</span>
            </button>
          )}
        </div>

        <div className="relative min-w-[220px] flex-1 sm:flex-none sm:w-64">
          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={keyword}
            onChange={e => setKeyword(e.target.value)}
            placeholder={
              perspective === 'or_view'
                ? '搜索手术间、关联循环/新风机组...'
                : '搜索机组名称、编号、活码或覆盖手术间...'
            }
            className="w-full pl-8 pr-3 py-1.5 bg-slate-50 border border-slate-200 rounded-lg text-xs text-slate-800 placeholder-slate-400 focus:outline-none focus:bg-white focus:border-slate-400"
          />
        </div>
      </div>

      {/* ===================== PERSPECTIVE 1: OPERATING ROOM VIEW (CLINICAL DEFAULT) ===================== */}
      {perspective === 'or_view' && (
        filteredRooms.length === 0 ? (
          <div className="bg-white border border-slate-200 rounded-xl p-10 text-center">
            <Building2 className="w-9 h-9 text-slate-300 mx-auto" />
            <h3 className="mt-3 text-sm font-bold text-slate-800">未找到符合当前条件的手术室</h3>
            <p className="mt-1 text-xs text-slate-500">请调整筛选条件或通过“拓扑绑定设置”配置手术室关联机组。</p>
            {hasActiveFilters && (
              <button
                type="button"
                onClick={resetFilters}
                className="mt-4 px-4 py-2 rounded-lg bg-slate-900 text-white text-xs font-semibold hover:bg-slate-800 cursor-pointer"
              >
                显示全部手术室
              </button>
            )}
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4 gap-4">
            {filteredRooms.map(rh => {
              const roomStyle = HEALTH_STYLE[rh.roomHealthLevel];
              const isFaultAlert = rh.faultedUnits.length > 0;
              const stageByType: Array<{ key: LaminarFilterStageKey; label: string }> = [
                { key: 'coarse', label: '初效(Primary)' },
                { key: 'medium', label: '中效(Medium)' },
                { key: 'hepa', label: '高效(HEPA)' }
              ];

              return (
                <div
                  key={rh.room.id}
                  className="bg-white border border-slate-200 rounded-xl flex flex-col justify-between overflow-hidden hover:border-slate-300 transition-colors"
                >
                  {/* 1. Room Header (Black-box friendly for clinical staff) */}
                  <div className="p-4">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <h3 className="text-sm font-bold text-slate-900 leading-snug truncate" title={rh.room.roomName}>
                          {rh.room.roomName}
                        </h3>
                        <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[11px] text-slate-500">
                          <span>{rh.room.cleanlinessGrade}</span>
                          <span aria-hidden="true">·</span>
                          <span className="font-mono tabular-nums">{rh.airVolumeM3h.toLocaleString()} m³/h</span>
                          {rh.sharedWithRooms.length > 0 && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="text-cyan-800 font-semibold">
                                与{rh.sharedWithRooms.map(s => s.shortLabel || s.roomName).join('、')}共用供风
                              </span>
                            </>
                          )}
                        </div>
                      </div>

                      <span
                        className={`inline-flex items-center gap-1.5 px-2 py-1 rounded-md border text-[11px] font-bold whitespace-nowrap shrink-0 ${roomStyle.surface} ${roomStyle.border} ${roomStyle.text}`}
                      >
                        <span className={`w-2 h-2 rounded-full ${roomStyle.dotBg} shrink-0`} />
                        <span>{isFaultAlert ? '机组故障' : roomStyle.label}</span>
                      </span>
                    </div>

                    {/* Clinical Summary Banner */}
                    <div
                      className={`mt-3 px-3 py-2 rounded-lg border text-xs flex items-center justify-between gap-2 ${
                        rh.roomHealthLevel === 'red'
                          ? 'bg-red-50/50 border-red-200/80 text-red-800'
                          : rh.roomHealthLevel === 'yellow'
                            ? 'bg-amber-50/50 border-amber-200/80 text-amber-900'
                            : 'bg-slate-50 border-slate-200/80 text-slate-600'
                      }`}
                    >
                      <div className="flex items-center gap-1.5 min-w-0 truncate">
                        {isFaultAlert ? (
                          <AlertOctagon className="w-3.5 h-3.5 shrink-0 text-red-600" />
                        ) : (
                          <Clock className="w-3.5 h-3.5 shrink-0 opacity-80" />
                        )}
                        <span className="truncate font-medium" title={rh.clinicalNoticeText}>
                          {rh.clinicalNoticeText}
                        </span>
                      </div>
                      {!isFaultAlert && rh.earliestStage && (
                        <span className="font-mono tabular-nums font-bold shrink-0 text-[11px]">
                          {rh.earliestStage.daysRemaining < 0
                            ? `超期${Math.abs(rh.earliestStage.daysRemaining)}天`
                            : `${rh.earliestStage.daysRemaining}天后`}
                        </span>
                      )}
                    </div>
                  </div>

                  {/* 2. Aggregated Primary / Medium / HEPA Health Matrix across MAU + RCU + Terminal */}
                  <div className="border-t border-slate-100 divide-y divide-slate-100 px-4">
                    {stageByType.map(({ key, label }) => {
                      const matchingStages = rh.allStages
                        .filter(s => s.stage === key)
                        .sort((a, b) => a.daysRemaining - b.daysRemaining);
                      const worst = matchingStages[0];
                      if (!worst) return null;
                      const stStyle = HEALTH_STYLE[worst.healthLevel];
                      const isFocused = stageFocusFilter !== 'all' && stageFocusFilter === key;

                      return (
                        <div
                          key={key}
                          className={`py-2.5 flex flex-col gap-1.5 ${
                            isFocused ? 'bg-slate-50/80 -mx-4 px-4' : ''
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2 text-xs">
                            <div className="flex items-center gap-2 min-w-0">
                              <span className={`w-2.5 h-2.5 rounded-full ${stStyle.dotBg} shrink-0`} />
                              <span className="font-semibold text-slate-800 whitespace-nowrap">
                                {label}
                              </span>
                              <span className="text-[11px] text-slate-400 font-mono truncate">
                                {matchingStages.length > 1
                                  ? `新风+循环(${matchingStages.length}级)`
                                  : worst.sourceRole === 'fresh_air'
                                    ? '新风机组'
                                    : worst.sourceRole === 'circulating'
                                      ? '循环机组'
                                      : '本室末端'}
                              </span>
                            </div>

                            <div className="flex items-center gap-2 shrink-0">
                              <span className={`font-mono tabular-nums font-bold text-[11px] whitespace-nowrap ${stStyle.text}`}>
                                {worst.statusLabel}
                              </span>
                              {worst.daysRemaining <= 30 && onOpenFilterScan && (
                                <button
                                  type="button"
                                  onClick={() => onOpenFilterScan(worst.sourceUnit, [worst.stage])}
                                  className="text-[11px] font-semibold text-cyan-700 hover:text-cyan-900 underline underline-offset-2 cursor-pointer whitespace-nowrap"
                                >
                                  换网
                                </button>
                              )}
                            </div>
                          </div>

                          <div className="flex items-center gap-3">
                            <div className="flex-1 h-1.5 bg-slate-100 rounded-full overflow-hidden">
                              <div
                                className={`h-full rounded-full ${stStyle.barBg}`}
                                style={{
                                  width: `${worst.healthLevel === 'red' ? 100 : Math.max(8, worst.cyclePercentRemaining)}%`
                                }}
                              />
                            </div>
                            <span className="text-[11px] font-mono tabular-nums text-slate-400 shrink-0">
                              到期 {worst.nextDueDate}
                            </span>
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  {/* 3. Evidence & Actions */}
                  <div className="border-t border-slate-100 bg-slate-50/50 px-4 py-3 flex flex-col gap-2.5">
                    <div className="flex items-center justify-between gap-2 text-[11px] text-slate-500">
                      <div className="truncate flex items-center gap-1.5 min-w-0">
                        <Gauge className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                        {rh.latestRecord ? (
                          <span className="truncate">
                            最近换网 <span className="font-mono tabular-nums text-slate-700">{rh.latestRecord.replacedDate}</span>
                            {rh.latestRecord.differentialPressurePa != null && (
                              <> · <span className="font-mono tabular-nums text-slate-700">{rh.latestRecord.differentialPressurePa}Pa</span></>
                            )}
                          </span>
                        ) : (
                          <span>暂无换网存证记录</span>
                        )}
                      </div>

                      {rh.latestRecord?.photoUrl && (
                        <button
                          type="button"
                          onClick={() =>
                            setPreviewPhoto({
                              url: rh.latestRecord!.photoUrl,
                              title: `${rh.room.roomName} · ${rh.latestRecord!.replacedDate} 换网存证`
                            })
                          }
                          className="text-[11px] font-semibold text-slate-600 hover:text-slate-900 flex items-center gap-1 cursor-pointer whitespace-nowrap shrink-0"
                        >
                          <Eye className="w-3 h-3" />
                          <span>实拍</span>
                        </button>
                      )}
                    </div>

                    <div className="flex items-center gap-2 pt-0.5">
                      <button
                        type="button"
                        onClick={() => setDrilldownRoomId(rh.room.id)}
                        className="flex-1 py-1.5 px-3 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 text-slate-700 text-xs font-semibold transition-colors flex items-center justify-center gap-1 cursor-pointer whitespace-nowrap"
                      >
                        <GitBranch className="w-3.5 h-3.5 text-slate-500" />
                        <span>追溯供风链路</span>
                      </button>
                      {onOpenFilterScan && rh.primaryTargetUnit && (
                        <button
                          type="button"
                          onClick={() => {
                            const target = rh.earliestStage?.sourceUnit || rh.primaryTargetUnit!;
                            const dueStages = rh.allStages
                              .filter(s => s.sourceUnit.id === target.id && s.daysRemaining <= 30)
                              .map(s => s.stage);
                            onOpenFilterScan(target, dueStages.length > 0 ? dueStages : undefined);
                          }}
                          className={`flex-1 py-1.5 px-3 rounded-lg text-xs font-semibold transition-colors flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap ${
                            rh.roomHealthLevel === 'red'
                              ? 'bg-red-600 hover:bg-red-700 text-white'
                              : rh.roomHealthLevel === 'yellow'
                                ? 'bg-amber-600 hover:bg-amber-700 text-white'
                                : 'bg-slate-900 hover:bg-slate-800 text-white'
                          }`}
                        >
                          <Camera className="w-3.5 h-3.5" />
                          <span>换网拍照</span>
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )
      )}

      {/* ===================== PERSPECTIVE 2: EQUIPMENT DEPT PHYSICAL UNITS VIEW ===================== */}
      {perspective === 'unit_view' && (
        <div className="space-y-5">
          {filteredUnits.length === 0 ? (
            <div className="bg-white border border-slate-200 rounded-xl p-10 text-center">
              <Wrench className="w-9 h-9 text-slate-300 mx-auto" />
              <h3 className="mt-3 text-sm font-bold text-slate-800">未找到符合条件的层流物理机组</h3>
              <button
                type="button"
                onClick={resetFilters}
                className="mt-4 px-4 py-2 rounded-lg bg-slate-900 text-white text-xs font-semibold hover:bg-slate-800 cursor-pointer"
              >
                显示全部机组
              </button>
            </div>
          ) : (
            <>
              {/* Section A: Fresh Air Units (MAU) */}
              {mauFiltered.length > 0 && (
                <section className="space-y-3">
                  <div className="flex items-center justify-between px-1">
                    <div className="flex items-center gap-2">
                      <Wind className="w-4 h-4 text-teal-700" />
                      <h2 className="text-sm font-bold text-slate-900">
                        01. 新风机组 (MAU 集中新风预处理 · 一对多带循环机组)
                      </h2>
                      <span className="text-xs font-mono tabular-nums text-slate-500">
                        ({mauFiltered.length} 台)
                      </span>
                    </div>
                    <span className="text-xs text-slate-500">
                      维护动作直接记录在机组实体，状态实时同步下游所有循环机组与手术间
                    </span>
                  </div>

                  <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                    {mauFiltered.map(item => renderPhysicalUnitCard(item))}
                  </div>
                </section>
              )}

              {/* Section B: Circulating Units (RCU/AHU) */}
              {rcuFiltered.length > 0 && (
                <section className="space-y-3">
                  <div className="flex items-center justify-between px-1">
                    <div className="flex items-center gap-2">
                      <Layers className="w-4 h-4 text-cyan-700" />
                      <h2 className="text-sm font-bold text-slate-900">
                        02. 循环净化机组 (RCU/AHU 分区循环 · 支持多间手术室共用)
                      </h2>
                      <span className="text-xs font-mono tabular-nums text-slate-500">
                        ({rcuFiltered.length} 台)
                      </span>
                    </div>
                    <span className="text-xs text-slate-500">
                      现场扫机房循环柜草料码换网或登记故障，同步触发所有覆盖手术室联动变更
                    </span>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
                    {rcuFiltered.map(item => renderPhysicalUnitCard(item))}
                  </div>
                </section>
              )}

              {/* Section C: Terminal HEPA Points (Collapsible unless explicitly filtered) */}
              {terminalFiltered.length > 0 && (
                <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
                  <button
                    type="button"
                    onClick={() => setShowTerminalSection(prev => !prev)}
                    className="w-full px-5 py-3 flex items-center justify-between text-left hover:bg-slate-50/70 transition-colors cursor-pointer"
                  >
                    <div className="flex items-center gap-2">
                      <Building2 className="w-4 h-4 text-slate-600" />
                      <span className="text-xs sm:text-sm font-bold text-slate-900">
                        03. 手术室末端高效静压箱 (OR Terminal HEPA)
                      </span>
                      <span className="text-xs font-mono tabular-nums text-slate-500">
                        ({terminalFiltered.length} 处末端点位)
                      </span>
                    </div>
                    <span className="text-xs text-slate-500 flex items-center gap-1">
                      {showTerminalSection || unitRoleFilter === 'room_terminal' ? '收起末端点位' : '展开末端高效点位'}
                      {showTerminalSection || unitRoleFilter === 'room_terminal' ? (
                        <ChevronUp className="w-4 h-4" />
                      ) : (
                        <ChevronDown className="w-4 h-4" />
                      )}
                    </span>
                  </button>

                  {(showTerminalSection || unitRoleFilter === 'room_terminal') && (
                    <div className="border-t border-slate-100 p-4 grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-3.5">
                      {terminalFiltered.map(item => renderPhysicalUnitCard(item))}
                    </div>
                  )}
                </section>
              )}
            </>
          )}
        </div>
      )}

      {/* Supply Chain Drill-Down Modal (from OR Card -> 追溯供风链路) */}
      {drilldownRoom && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-[2px] flex items-center justify-center p-3 sm:p-4"
          onClick={() => setDrilldownRoomId(null)}
        >
          <div
            className="bg-white border border-slate-200 rounded-xl shadow-2xl w-full max-w-4xl max-h-[90vh] flex flex-col overflow-hidden"
            onClick={e => e.stopPropagation()}
          >
            <div className="px-5 py-3.5 border-b border-slate-200 bg-slate-50/70 flex items-center justify-between gap-3">
              <div className="min-w-0">
                <h3 className="text-sm sm:text-base font-bold text-slate-900 truncate">
                  {drilldownRoom.room.roomName} · 供风净化三级链路追溯
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  新风机组 (MAU) → 循环机组 (RCU) → 本室末端高效 (HEPA) 全链路实时健康与维保入口
                </p>
              </div>
              <button
                type="button"
                onClick={() => setDrilldownRoomId(null)}
                className="p-1.5 text-slate-400 hover:text-slate-700 hover:bg-slate-200/70 rounded-lg cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-5 space-y-4">
              {drilldownRoom.sharedWithRooms.length > 0 && (
                <div className="px-3.5 py-2.5 rounded-lg border border-cyan-200 bg-cyan-50/50 text-xs text-cyan-900">
                  <strong>共享循环机组提示：</strong>
                  本手术室与 <strong>{drilldownRoom.sharedWithRooms.map(s => s.roomName).join('、')}</strong> 共用{' '}
                  <span className="font-mono font-semibold">{drilldownRoom.circulatingUnit?.id}</span>，对该循环机组执行扫码换网、故障登记或保养恢复时，上述手术间将同步变更状态。
                </div>
              )}

              <div className="grid grid-cols-1 md:grid-cols-3 gap-3.5 items-stretch">
                {[
                  {
                    step: '01. 上游新风机组 (MAU)',
                    unit: drilldownRoom.freshAirUnit,
                    emptyHint: '未关联集中新风机组（独立新风）'
                  },
                  {
                    step: '02. 分区循环机组 (RCU)',
                    unit: drilldownRoom.circulatingUnit,
                    emptyHint: '未绑定循环净化机组'
                  },
                  {
                    step: '03. 本室末端高效 (HEPA)',
                    unit: drilldownRoom.terminalUnit,
                    emptyHint: '未单独建档末端静压箱'
                  }
                ].map((node, idx) => {
                  const unit = node.unit;
                  const summary = unit ? getOverallLaminarFilterSummary(unit) : null;
                  const isFaulted = unit && (unit.status === '故障待修' || unit.status === '停用/报废');

                  return (
                    <div
                      key={idx}
                      className="border border-slate-200 rounded-xl p-4 bg-white flex flex-col justify-between gap-3"
                    >
                      <div>
                        <div className="flex items-center justify-between gap-2 pb-2 border-b border-slate-100">
                          <span className="text-[11px] font-bold text-slate-500">{node.step}</span>
                          {unit && (
                            <span
                              className={`text-[11px] font-bold ${
                                isFaulted
                                  ? 'text-red-700'
                                  : unit.status === '维护保养中'
                                    ? 'text-amber-700'
                                    : 'text-emerald-700'
                              }`}
                            >
                              {unit.status}
                            </span>
                          )}
                        </div>

                        {!unit ? (
                          <div className="py-6 text-center text-xs text-slate-400">{node.emptyHint}</div>
                        ) : (
                          <div className="mt-2.5 space-y-2">
                            <div>
                              <div className="text-xs font-bold text-slate-900">{unit.name}</div>
                              <div className="text-[11px] font-mono text-slate-500 mt-0.5">
                                {unit.id} · 活码 {unit.codeId || '-'}
                              </div>
                            </div>

                            {isFaulted && unit.lastFaultReason && (
                              <div className="px-2.5 py-1.5 rounded bg-red-50 border border-red-200 text-[11px] text-red-700">
                                故障原因：{unit.lastFaultReason}
                              </div>
                            )}

                            {summary && (
                              <div className="space-y-1.5 pt-1">
                                {summary.stages.map(st => (
                                  <div key={st.stage} className="flex items-center justify-between text-[11px]">
                                    <span className="text-slate-600">{st.stageLabel}({st.gradeCode})</span>
                                    <span className={`font-mono tabular-nums font-bold ${st.textClass}`}>
                                      {st.statusText}
                                    </span>
                                  </div>
                                ))}
                              </div>
                            )}
                          </div>
                        )}
                      </div>

                      {unit && (
                        <div className="pt-2.5 border-t border-slate-100 flex flex-wrap gap-1.5">
                          {onOpenFilterScan && (
                            <button
                              type="button"
                              onClick={() => {
                                setDrilldownRoomId(null);
                                onOpenFilterScan(unit);
                              }}
                              className="flex-1 py-1.5 px-2.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-[11px] font-semibold cursor-pointer whitespace-nowrap"
                            >
                              扫码换网
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => {
                              setDrilldownRoomId(null);
                              setUnitEventModal({
                                unit,
                                mode: isFaulted ? 'restore' : 'fault'
                              });
                            }}
                            className={`py-1.5 px-2.5 rounded-lg border text-[11px] font-semibold cursor-pointer whitespace-nowrap ${
                              isFaulted
                                ? 'border-emerald-300 bg-emerald-50 text-emerald-800'
                                : 'border-slate-200 bg-white hover:bg-red-50 hover:text-red-700 hover:border-red-200 text-slate-700'
                            }`}
                          >
                            {isFaulted ? '修复恢复' : '登记故障'}
                          </button>
                          {onSelectDeviceDetail && (
                            <button
                              type="button"
                              onClick={() => {
                                setDrilldownRoomId(null);
                                onSelectDeviceDetail(unit, 'laminar_filters');
                              }}
                              className="py-1.5 px-2.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-[11px] font-semibold cursor-pointer whitespace-nowrap"
                            >
                              台账
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>

            <div className="px-5 py-3 border-t border-slate-200 bg-slate-50/70 flex items-center justify-between">
              <button
                type="button"
                onClick={() => {
                  setDrilldownRoomId(null);
                  setPerspective('unit_view');
                }}
                className="text-xs font-semibold text-cyan-700 hover:text-cyan-900 flex items-center gap-1 cursor-pointer"
              >
                <span>切换至设备科机组视角管理全院机组</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => setDrilldownRoomId(null)}
                className="px-4 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold cursor-pointer"
              >
                关闭
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Photo Preview Lightbox */}
      {previewPhoto && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/75 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setPreviewPhoto(null)}
        >
          <div
            className="bg-white rounded-xl border border-slate-200 max-w-2xl w-full overflow-hidden shadow-2xl"
            onClick={e => e.stopPropagation()}
          >
            <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between gap-2">
              <span className="text-xs font-bold text-slate-800 truncate">{previewPhoto.title}</span>
              <button
                type="button"
                onClick={() => setPreviewPhoto(null)}
                className="px-2.5 py-1 rounded-md bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold cursor-pointer"
              >
                关闭
              </button>
            </div>
            <div className="p-4 bg-slate-50 flex items-center justify-center">
              <img
                src={previewPhoto.url}
                alt={previewPhoto.title}
                referrerPolicy="no-referrer"
                className="max-h-[70vh] w-auto rounded-lg border border-slate-200 object-contain"
              />
            </div>
          </div>
        </div>
      )}

      {/* Visual 3-Tier Topology Binding Editor Modal */}
      <LaminarTopologyEditorModal
        isOpen={isTopologyEditorOpen}
        onClose={() => setIsTopologyEditorOpen(false)}
        equipmentList={equipmentList}
        rooms={effectiveRooms}
        onSaved={(newRooms, updatedList, msg) => {
          onTopologySaved?.(newRooms, updatedList, msg);
        }}
        onUnitCreated={(unit, updatedList, updatedRooms, msg) => {
          onUnitCreated?.(unit, updatedList, updatedRooms, msg);
        }}
      />

      {/* Unit Fault / PM / Recovery Logging Modal */}
      <LaminarUnitEventModal
        isOpen={Boolean(unitEventModal)}
        onClose={() => setUnitEventModal(null)}
        unit={unitEventModal?.unit || null}
        mode={unitEventModal?.mode || 'pm'}
        affectedRooms={unitEventModal ? (coverageMap.get(unitEventModal.unit.id)?.servedRooms || []) : []}
        onCompleted={(updatedUnit, msg) => {
          onUnitEquipmentUpdated?.(updatedUnit, msg);
        }}
      />
    </div>
  );

  function renderPhysicalUnitCard(item: typeof unitItems[number]) {
    const { unit, role, coverage, filterSummary, healthLevel, isFaulted } = item;
    const style = HEALTH_STYLE[healthLevel];
    const servedRooms = coverage?.servedRooms || [];

    return (
      <div
        key={unit.id}
        className="bg-white border border-slate-200 rounded-xl flex flex-col justify-between overflow-hidden hover:border-slate-300 transition-colors"
      >
        <div className="p-4 space-y-3">
          {/* Header */}
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <h3 className="text-sm font-bold text-slate-900 leading-snug truncate" title={unit.name}>
                {unit.name}
              </h3>
              <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[11px] text-slate-500 font-mono tabular-nums">
                <span className="text-slate-700 font-semibold">{unit.id}</span>
                <span aria-hidden="true">·</span>
                <span>活码 {unit.codeId || '-'}</span>
                <span aria-hidden="true">·</span>
                <span>{(unit.laminarFilterConfig?.airVolumeM3h || 12000).toLocaleString()} m³/h</span>
              </div>
            </div>

            <span
              className={`inline-flex items-center gap-1.5 px-2 py-1 rounded-md border text-[11px] font-bold whitespace-nowrap shrink-0 ${style.surface} ${style.border} ${style.text}`}
            >
              <span className={`w-2 h-2 rounded-full ${style.dotBg} shrink-0`} />
              <span>{isFaulted ? unit.status : unit.status === '维护保养中' ? '维护保养中' : style.label}</span>
            </span>
          </div>

          {/* Topology Coverage Summary */}
          <div className="px-3 py-2 rounded-lg bg-slate-50 border border-slate-200/80 text-xs space-y-1">
            {role === 'circulating' && coverage?.upstreamUnit && (
              <div className="text-[11px] text-slate-500 truncate">
                上级新风：<span className="font-mono text-slate-700">{coverage.upstreamUnit.id}</span> · {coverage.upstreamUnit.name}
              </div>
            )}
            {role === 'fresh_air' && coverage && (
              <div className="text-[11px] text-slate-600 truncate">
                下挂循环机组：<span className="font-mono font-semibold text-slate-800">{coverage.downstreamUnits.length} 台</span>
                {coverage.downstreamUnits.length > 0 && ` (${coverage.downstreamUnits.map(d => d.id).join('、')})`}
              </div>
            )}
            <div className="text-[11px] text-slate-700">
              <span className="font-semibold text-slate-800">
                保障手术室 ({servedRooms.length} 间)：
              </span>
              <span className={servedRooms.length > 1 ? 'text-cyan-800 font-semibold' : 'text-slate-600'}>
                {servedRooms.length > 0
                  ? servedRooms.map(r => r.shortLabel || r.roomName).join(' · ')
                  : '暂未绑定手术间'}
              </span>
            </div>
          </div>

          {/* Fault Alert Banner if unit is faulted */}
          {isFaulted && (
            <div className="px-3 py-2 rounded-lg bg-red-50 border border-red-200 text-xs text-red-800">
              <div className="font-bold flex items-center gap-1.5">
                <AlertOctagon className="w-3.5 h-3.5 text-red-600 shrink-0" />
                <span>机组故障已向 {servedRooms.length} 间关联手术室发出红警</span>
              </div>
              {unit.lastFaultReason && (
                <div className="mt-0.5 text-[11px] text-red-700 truncate" title={unit.lastFaultReason}>
                  原因：{unit.lastFaultReason}
                </div>
              )}
            </div>
          )}

          {/* Enabled Filter Stages on this Physical Unit */}
          {filterSummary && (
            <div className="divide-y divide-slate-100 border-t border-slate-100 pt-1">
              {filterSummary.stages.map(st => {
                const stColor =
                  st.status === 'overdue'
                    ? HEALTH_STYLE.red
                    : st.status === 'due_soon'
                      ? HEALTH_STYLE.yellow
                      : HEALTH_STYLE.green;
                const totalDays = Math.max(28, (st.cycleMonths || 1) * 30);
                const pct = st.status === 'overdue' ? 100 : Math.max(8, Math.min(100, Math.round((st.daysRemaining / totalDays) * 100)));

                return (
                  <div key={st.stage} className="py-2 space-y-1">
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <span className={`w-2 h-2 rounded-full ${stColor.dotBg} shrink-0`} />
                        <span className="font-semibold text-slate-800">{st.stageLabel}</span>
                        <span className="font-mono text-[11px] text-slate-500">({st.gradeCode})</span>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <span className={`font-mono tabular-nums text-[11px] font-bold ${stColor.text}`}>
                          {st.statusText}
                        </span>
                        {onOpenFilterScan && (
                          <button
                            type="button"
                            onClick={() => onOpenFilterScan(unit, [st.stage])}
                            className="text-[11px] font-semibold text-cyan-700 hover:text-cyan-900 underline underline-offset-2 cursor-pointer"
                          >
                            换网
                          </button>
                        )}
                      </div>
                    </div>
                    <div className="flex items-center gap-2.5">
                      <div className="flex-1 h-1.5 bg-slate-100 rounded-full overflow-hidden">
                        <div className={`h-full rounded-full ${stColor.barBg}`} style={{ width: `${pct}%` }} />
                      </div>
                      <span className="text-[11px] font-mono tabular-nums text-slate-400 shrink-0">
                        {st.nextDueDate}
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Unit Operations Footer */}
        <div className="border-t border-slate-100 bg-slate-50/60 px-4 py-3 space-y-2.5">
          <div className="flex items-center justify-between gap-2 text-[11px] text-slate-500">
            <span className="truncate">
              {item.latestRepairRecord
                ? `最近记录 ${item.latestRepairRecord.faultDate} · ${item.latestRepairRecord.repairType}`
                : '暂无维保或故障记录'}
            </span>
            {item.latestFilterRecord?.photoUrl && (
              <button
                type="button"
                onClick={() =>
                  setPreviewPhoto({
                    url: item.latestFilterRecord!.photoUrl,
                    title: `${unit.name} · ${item.latestFilterRecord!.replacedDate} 换网存证`
                  })
                }
                className="font-semibold text-slate-600 hover:text-slate-900 flex items-center gap-1 cursor-pointer shrink-0"
              >
                <Eye className="w-3 h-3" />
                <span>实拍</span>
              </button>
            )}
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
            {onOpenFilterScan && (
              <button
                type="button"
                onClick={() => onOpenFilterScan(unit)}
                className="py-1.5 px-2 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-[11px] font-semibold flex items-center justify-center gap-1 cursor-pointer whitespace-nowrap"
              >
                <Camera className="w-3 h-3" />
                <span>换网</span>
              </button>
            )}
            <button
              type="button"
              onClick={() =>
                setUnitEventModal({
                  unit,
                  mode: isFaulted ? 'restore' : 'fault'
                })
              }
              className={`py-1.5 px-2 rounded-lg border text-[11px] font-semibold flex items-center justify-center gap-1 cursor-pointer whitespace-nowrap ${
                isFaulted
                  ? 'border-emerald-300 bg-emerald-50 hover:bg-emerald-100 text-emerald-800'
                  : 'border-slate-200 bg-white hover:bg-red-50 hover:border-red-200 hover:text-red-700 text-slate-700'
              }`}
            >
              {isFaulted ? <CheckCircle2 className="w-3 h-3" /> : <AlertOctagon className="w-3 h-3" />}
              <span>{isFaulted ? '恢复' : '报故障'}</span>
            </button>
            <button
              type="button"
              onClick={() => setUnitEventModal({ unit, mode: 'pm' })}
              className="py-1.5 px-2 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 text-slate-700 text-[11px] font-semibold flex items-center justify-center gap-1 cursor-pointer whitespace-nowrap"
            >
              <ClipboardCheck className="w-3 h-3" />
              <span>保养</span>
            </button>
            {onSelectDeviceDetail && (
              <button
                type="button"
                onClick={() => onSelectDeviceDetail(unit, 'laminar_filters')}
                className="py-1.5 px-2 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 text-slate-700 text-[11px] font-semibold flex items-center justify-center gap-1 cursor-pointer whitespace-nowrap"
              >
                <span>档案</span>
                <ArrowUpRight className="w-3 h-3 text-slate-400" />
              </button>
            )}
          </div>
        </div>
      </div>
    );
  }
};
