import React, { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { Flame, Power, Snowflake, Thermometer, X } from 'lucide-react';
import { MedicalEquipment } from '../../types';
import {
  getOverallLaminarFilterSummary,
  isLaminarPurificationEquipment,
} from '../../utils/laminarFilterUtils';

export interface LaminarRoomMonitorPanelProps {
  equipmentList: MedicalEquipment[];
  refreshTick: number;
  /** When true, renders seamlessly inside the unified Left-Bottom 实时运行监测区 card */
  embedded?: boolean;
}

export type HvacSeasonMode = 'heating' | 'cooling';

interface HeatPumpUnitConfig {
  unitId: string;
  label: string;
  powerOn: boolean;
}

interface HeatPumpPersistedState {
  mode: HvacSeasonMode;
  units: HeatPumpUnitConfig[];
}

interface HeatPumpWaterSample {
  timeLabel: string;
  supply: number;
  ret: number;
}

interface HeatPumpUnitTelemetry {
  unitId: string;
  label: string;
  powerOn: boolean;
  status: 'running' | 'off' | 'fault';
  outletTempC: number;
  loadPct: number;
}

interface HeatPumpClusterTelemetry {
  mode: HvacSeasonMode;
  modeLabel: string;
  outdoorTempC: number;
  supplyWaterTempC: number;
  returnWaterTempC: number;
  setWaterTempC: number;
  deltaTempC: number;
  loopPressureMPa: number;
  runningCount: number;
  offCount: number;
  faultCount: number;
  totalCount: number;
  clusterStatus: 'normal' | 'warning' | 'fault';
  clusterStatusText: string;
  units: HeatPumpUnitTelemetry[];
  series2h: HeatPumpWaterSample[];
}

const HEAT_PUMP_STORAGE_KEY = 'medtech_5f_heat_pump_state_v1';

function getDefaultSeasonMode(): HvacSeasonMode {
  const month = new Date().getMonth() + 1;
  // 11月-次年3月默认制热，4月-10月默认制冷
  return month >= 11 || month <= 3 ? 'heating' : 'cooling';
}

function getDefaultHeatPumpState(): HeatPumpPersistedState {
  return {
    mode: getDefaultSeasonMode(),
    units: [
      { unitId: 'HP-5F-1', label: '1#热泵', powerOn: true },
      { unitId: 'HP-5F-2', label: '2#热泵', powerOn: true },
      { unitId: 'HP-5F-3', label: '3#热泵', powerOn: false },
    ],
  };
}

function loadHeatPumpState(): HeatPumpPersistedState {
  const fallback = getDefaultHeatPumpState();
  if (typeof window === 'undefined') return fallback;
  try {
    const raw = window.localStorage.getItem(HEAT_PUMP_STORAGE_KEY);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as Partial<HeatPumpPersistedState>;
    const mode: HvacSeasonMode =
      parsed.mode === 'cooling' || parsed.mode === 'heating' ? parsed.mode : fallback.mode;
    const units: HeatPumpUnitConfig[] =
      Array.isArray(parsed.units) && parsed.units.length === 3
        ? parsed.units.map((u, idx) => ({
            unitId: fallback.units[idx].unitId,
            label: fallback.units[idx].label,
            powerOn: typeof u?.powerOn === 'boolean' ? u.powerOn : fallback.units[idx].powerOn,
          }))
        : fallback.units;
    return { mode, units };
  } catch {
    return fallback;
  }
}

function saveHeatPumpState(state: HeatPumpPersistedState): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(HEAT_PUMP_STORAGE_KEY, JSON.stringify(state));
  } catch {
    // ignore storage quota errors
  }
}

interface LaminarUnitSlotSpec {
  slotId: string;
  label: string;
  role: 'fresh_air' | 'circulating';
  subLabel: string;
  cleanClass: string;
  matchIds: string[];
  matchKeywords: string[];
  /** GB 50333 洁净手术部设定温度 (°C) */
  setTemp: number;
  /** GB 50333 洁净手术部设定相对湿度 (%RH) */
  setHumidity: number;
  baseTemp: number;
  baseHumidity: number;
  defaultRunning: boolean;
  defaultFilterDays: number;
  defaultFilterStage: string;
}

interface TelemetrySample {
  timeLabel: string;
  temp: number;
  humidity: number;
}

interface EnrichedLaminarUnit extends LaminarUnitSlotSpec {
  runState: 'running' | 'standby' | 'fault';
  hvacMode: HvacSeasonMode;
  temp: number;
  humidity: number;
  tempDelta: number;
  humDelta: number;
  tempWarn: boolean;
  humWarn: boolean;
  filterStatus: 'overdue' | 'due_soon' | 'normal';
  filterText: string;
  filterDays: number;
  series2h: TelemetrySample[];
  series24h: TelemetrySample[];
  tempMin2h: number;
  tempMax2h: number;
  humMin2h: number;
  humMax2h: number;
  inSpecPct: number;
}

const LAMINAR_9_SLOTS: LaminarUnitSlotSpec[] = [
  {
    slotId: 'MAU-1',
    label: '新风1',
    role: 'fresh_air',
    subLabel: '东区新风处理机组',
    cleanClass: '新风预处理',
    matchIds: ['NMS-MAU-01', 'MAU-01'],
    matchKeywords: ['新风1', '1号新风', '新风机组1', 'MAU-01'],
    setTemp: 22.0,
    setHumidity: 45,
    baseTemp: 21.9,
    baseHumidity: 46,
    defaultRunning: true,
    defaultFilterDays: 14,
    defaultFilterStage: '初效',
  },
  {
    slotId: 'MAU-2',
    label: '新风2',
    role: 'fresh_air',
    subLabel: '西区新风处理机组',
    cleanClass: '新风预处理',
    matchIds: ['NMS-MAU-02', 'MAU-02'],
    matchKeywords: ['新风2', '2号新风', '新风机组2', 'MAU-02'],
    setTemp: 22.0,
    setHumidity: 48,
    baseTemp: 22.1,
    baseHumidity: 48,
    defaultRunning: true,
    defaultFilterDays: 26,
    defaultFilterStage: '中效',
  },
  {
    slotId: 'MAU-3',
    label: '新风3',
    role: 'fresh_air',
    subLabel: '备用/辅区新风机组',
    cleanClass: '新风预处理',
    matchIds: ['NMS-MAU-03', 'MAU-03'],
    matchKeywords: ['新风3', '3号新风', '新风机组3', 'MAU-03'],
    setTemp: 22.5,
    setHumidity: 48,
    baseTemp: 22.5,
    baseHumidity: 49,
    defaultRunning: true,
    defaultFilterDays: 38,
    defaultFilterStage: '初效',
  },
  {
    slotId: 'RCU-1',
    label: '1# 机组',
    role: 'circulating',
    subLabel: '百级1号手术间',
    cleanClass: 'I级 · 百级',
    matchIds: ['NMS-RCU-01', 'RCU-01'],
    matchKeywords: ['RCU-01', '1#循环', '1号循环', '手术1间'],
    setTemp: 22.0,
    setHumidity: 45,
    baseTemp: 22.1,
    baseHumidity: 45,
    defaultRunning: true,
    defaultFilterDays: 19,
    defaultFilterStage: '初效',
  },
  {
    slotId: 'RCU-2',
    label: '2# 机组',
    role: 'circulating',
    subLabel: '百级2号手术间',
    cleanClass: 'I级 · 百级',
    matchIds: ['NMS-RCU-02', 'RCU-02'],
    matchKeywords: ['RCU-02', '2#循环', '2号循环', '手术2间'],
    setTemp: 22.0,
    setHumidity: 46,
    baseTemp: 22.3,
    baseHumidity: 47,
    defaultRunning: true,
    defaultFilterDays: 8,
    defaultFilterStage: '中效',
  },
  {
    slotId: 'RCU-3',
    label: '3# 机组',
    role: 'circulating',
    subLabel: '千级3号手术间',
    cleanClass: 'II级 · 千级',
    matchIds: ['NMS-RCU-03', 'RCU-03'],
    matchKeywords: ['RCU-03', '3#循环', '3号循环', '手术3间'],
    setTemp: 22.5,
    setHumidity: 48,
    baseTemp: 22.7,
    baseHumidity: 48,
    defaultRunning: true,
    defaultFilterDays: 31,
    defaultFilterStage: '初效',
  },
  {
    slotId: 'RCU-4',
    label: '4# 机组',
    role: 'circulating',
    subLabel: '千级4号手术间',
    cleanClass: 'II级 · 千级',
    matchIds: ['NMS-RCU-04', 'RCU-04'],
    matchKeywords: ['RCU-04', '4#循环', '4号循环', '手术4间'],
    setTemp: 23.0,
    setHumidity: 50,
    baseTemp: 23.0,
    baseHumidity: 50,
    defaultRunning: true,
    defaultFilterDays: 42,
    defaultFilterStage: '中效',
  },
  {
    slotId: 'RCU-5',
    label: '5# 机组',
    role: 'circulating',
    subLabel: '急诊5号手术间',
    cleanClass: 'II级 · 急诊',
    matchIds: ['NMS-RCU-05', 'RCU-05'],
    matchKeywords: ['RCU-05', '5#循环', '5号循环', '手术5间'],
    setTemp: 22.5,
    setHumidity: 45,
    baseTemp: 22.6,
    baseHumidity: 46,
    defaultRunning: true,
    defaultFilterDays: 5,
    defaultFilterStage: '初效',
  },
  {
    slotId: 'RCU-6',
    label: '6# 机组',
    role: 'circulating',
    subLabel: '万级6号手术间',
    cleanClass: 'III级 · 万级',
    matchIds: ['NMS-RCU-06', 'RCU-06'],
    matchKeywords: ['RCU-06', '6#循环', '6号循环', '手术6间'],
    setTemp: 23.0,
    setHumidity: 50,
    baseTemp: 23.2,
    baseHumidity: 51,
    defaultRunning: false,
    defaultFilterDays: 34,
    defaultFilterStage: '初效',
  },
];

const LaminarAirflowIcon: React.FC<{ className?: string }> = ({ className = 'w-4 h-4' }) => (
  <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
    <path
      d="M3.5 8.5H15.5C17.2 8.5 18.5 7.2 18.5 5.6C18.5 4.2 17.4 3.2 16 3.2C14.8 3.2 13.8 4 13.6 5"
      stroke="currentColor"
      strokeWidth="1.65"
      strokeLinecap="round"
    />
    <path
      d="M3.5 12.5H18.5C20 12.5 21 13.6 21 15C21 16.4 19.9 17.5 18.5 17.5C17.3 17.5 16.4 16.7 16.1 15.7"
      stroke="#0EA5E9"
      strokeWidth="1.65"
      strokeLinecap="round"
    />
    <path
      d="M3.5 16.5H11.5C12.9 16.5 14 17.6 14 18.9C14 20.1 13 21 11.8 21C10.8 21 10 20.4 9.7 19.5"
      stroke="currentColor"
      strokeWidth="1.65"
      strokeLinecap="round"
      strokeOpacity="0.65"
    />
  </svg>
);

function formatTempDelta(delta: number): string {
  const rounded = Number(delta.toFixed(1));
  if (rounded === 0) return '±0.0';
  return `${rounded > 0 ? '+' : ''}${rounded.toFixed(1)}`;
}

function formatHumDelta(delta: number): string {
  if (delta === 0) return '±0';
  return `${delta > 0 ? '+' : ''}${delta}`;
}

function formatClockHHMM(ms: number): string {
  const d = new Date(ms);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

/**
 * 模拟洁净手术部真实 PID 闭环控制曲线：
 * - 稳态微幅伺服调节 + 偶发开门/手术灯热负荷扰动 + PID 阻尼收敛回设定值
 * - 避免生硬对称正弦波，更符合真实楼宇自控 (BMS) 趋势曲线特征
 */
function generatePidControlSeries(
  slot: LaminarUnitSlotSpec,
  slotIdx: number,
  runState: 'running' | 'standby' | 'fault',
  sensorTick: number,
  sampleCount: number,
  stepMinutes: number,
  nowMs: number
): TelemetrySample[] {
  const samples: TelemetrySample[] = [];
  const standbyT = runState === 'standby' ? 0.75 : runState === 'fault' ? 1.45 : 0;
  const standbyH = runState === 'standby' ? 2.5 : runState === 'fault' ? 6.5 : 0;

  // Per-unit deterministic perturbation center (e.g. door open or surgical lamp load)
  const pulsePos = (slotIdx * 5 + 7) % Math.max(8, sampleCount - 4);

  for (let i = 0; i < sampleCount; i++) {
    const stepsAgo = sampleCount - 1 - i;
    const sampleMs = nowMs - stepsAgo * stepMinutes * 60 * 1000;
    const phase = i + sensorTick * 0.25 + slotIdx * 2.3;

    // Damped thermal load pulse with exponential PID recovery
    const distFromPulse = i - pulsePos;
    const loadPulseT =
      distFromPulse >= 0 && distFromPulse <= 6
        ? Math.exp(-distFromPulse * 0.48) * Math.sin((distFromPulse / 6) * Math.PI) * (0.42 + (slotIdx % 3) * 0.14)
        : 0;
    const loadPulseH =
      distFromPulse >= 0 && distFromPulse <= 7
        ? Math.exp(-distFromPulse * 0.42) * Math.sin((distFromPulse / 7) * Math.PI) * (2.4 + (slotIdx % 2) * 1.1)
        : 0;

    // Fine sensor noise + slow outdoor air enthalpy drift
    const microT =
      Math.sin(phase * 0.41) * 0.14 +
      Math.cos(phase * 0.93 + slotIdx) * 0.08 +
      Math.sin(phase * 0.17 - slotIdx * 0.6) * 0.11;
    const microH =
      Math.cos(phase * 0.37 + slotIdx * 0.8) * 1.05 +
      Math.sin(phase * 0.81 - slotIdx) * 0.55 +
      Math.cos(phase * 0.15 + slotIdx) * 0.65;

    const temp = Number((slot.baseTemp + standbyT + loadPulseT + microT).toFixed(1));
    const humidity = Math.round(slot.baseHumidity + standbyH + loadPulseH + microH);

    samples.push({
      timeLabel: formatClockHHMM(sampleMs),
      temp,
      humidity,
    });
  }

  return samples;
}

function buildMonotonePath(pts: Array<{ x: number; y: number }>): string {
  if (pts.length === 0) return '';
  if (pts.length === 1) return `M ${pts[0].x.toFixed(1)} ${pts[0].y.toFixed(1)}`;
  let d = `M ${pts[0].x.toFixed(1)} ${pts[0].y.toFixed(1)}`;
  for (let i = 1; i < pts.length; i++) {
    const p0 = pts[i - 1];
    const p1 = pts[i];
    const cx = (p0.x + p1.x) / 2;
    d += ` C ${cx.toFixed(1)} ${p0.y.toFixed(1)}, ${cx.toFixed(1)} ${p1.y.toFixed(1)}, ${p1.x.toFixed(1)} ${p1.y.toFixed(1)}`;
  }
  return d;
}

// ==================== PRO INLINE BMS CONTROL-BAND MICRO CHART ====================

const InlineBmsTrendChart: React.FC<{
  unit: EnrichedLaminarUnit;
}> = ({ unit }) => {
  // Proper non-distorted engineering canvas ratio
  const width = 152;
  const height = 40;
  const padL = 4;
  const padR = 5;
  const padT = 4;
  const padB = 4;
  const plotW = width - padL - padR;
  const plotH = height - padT - padB;
  const midY = padT + plotH / 2;

  // ±1.5℃ full span for Temp; ±9%RH full span for Humidity
  // Green PID control deadband corridor: ±0.8℃ / ±5%RH (~53% of half-height around SP)
  const tempHalfSpan = 1.5;
  const humHalfSpan = 9;
  const bandHalfH = (0.8 / tempHalfSpan) * (plotH / 2);

  const mapY = (delta: number, halfSpan: number) => {
    const ratio = Math.max(-1, Math.min(1, delta / halfSpan));
    return midY - ratio * (plotH / 2);
  };

  const ptsCount = unit.series2h.length;
  const stepX = ptsCount > 1 ? plotW / (ptsCount - 1) : plotW;

  const tempPts = unit.series2h.map((s, idx) => ({
    x: padL + idx * stepX,
    y: mapY(s.temp - unit.setTemp, tempHalfSpan),
  }));

  const humPts = unit.series2h.map((s, idx) => ({
    x: padL + idx * stepX,
    y: mapY(s.humidity - unit.setHumidity, humHalfSpan),
  }));

  const tempPath = buildMonotonePath(tempPts);
  const humPath = buildMonotonePath(humPts);
  const lastT = tempPts[tempPts.length - 1];
  const lastH = humPts[humPts.length - 1];

  const tempColor = unit.tempWarn ? '#DC2626' : '#EA580C';
  const humColor = unit.humWarn ? '#D97706' : '#0284C7';

  return (
    <div className="w-full rounded-[7px] bg-white border border-black/[0.07] px-1 pt-0.5 pb-0.5 flex flex-col">
      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="w-full h-[26px] xl:h-[30px] block"
        role="img"
        aria-label={`${unit.label} 近2小时温湿度PID控制带趋势`}
      >
        {/* Vertical time divisions (-2h, -1h, now) */}
        {[0, 0.5, 1].map((r, idx) => {
          const x = padL + plotW * r;
          return (
            <line
              key={idx}
              x1={x}
              y1={padT}
              x2={x}
              y2={height - padB}
              stroke="#E5E5EA"
              strokeWidth="0.7"
            />
          );
        })}

        {/* Upper & lower GB 50333 boundary hairlines */}
        <line
          x1={padL}
          y1={padT}
          x2={width - padR}
          y2={padT}
          stroke="#CBD5E1"
          strokeWidth="0.65"
          strokeDasharray="2 2"
        />
        <line
          x1={padL}
          y1={height - padB}
          x2={width - padR}
          y2={height - padB}
          stroke="#CBD5E1"
          strokeWidth="0.65"
          strokeDasharray="2 2"
        />

        {/* Green PID Safe Tolerance Corridor (±0.8℃ / ±5%RH) */}
        <rect
          x={padL}
          y={midY - bandHalfH}
          width={plotW}
          height={bandHalfH * 2}
          fill="#10B981"
          fillOpacity="0.11"
          rx="1.5"
        />

        {/* Crisp Setpoint Baseline (SP) */}
        <line
          x1={padL}
          y1={midY}
          x2={width - padR}
          y2={midY}
          stroke="#059669"
          strokeOpacity="0.55"
          strokeWidth="0.85"
          strokeDasharray="3 2"
        />

        {/* Humidity Curve (Blue) */}
        <path
          d={humPath}
          fill="none"
          stroke={humColor}
          strokeWidth="1.35"
          strokeLinecap="round"
          strokeLinejoin="round"
          strokeOpacity="0.88"
        />

        {/* Temperature Curve (Orange/Red) */}
        <path
          d={tempPath}
          fill="none"
          stroke={tempColor}
          strokeWidth="1.6"
          strokeLinecap="round"
          strokeLinejoin="round"
        />

        {/* Live Endpoint Dots (True Circles, Zero Distortion) */}
        {lastH && (
          <circle
            cx={lastH.x}
            cy={lastH.y}
            r="2.1"
            fill={humColor}
            stroke="#FFFFFF"
            strokeWidth="1"
          />
        )}
        {lastT && (
          <circle
            cx={lastT.x}
            cy={lastT.y}
            r="2.3"
            fill={tempColor}
            stroke="#FFFFFF"
            strokeWidth="1"
          />
        )}
      </svg>

      {/* Crisp Micro Scale Footer: 2H Min-Max Oscillation Range */}
      <div className="flex items-center justify-between text-[8.5px] font-mono tabular-nums text-[#6E6E73] px-0.5 leading-none pt-0.5 border-t border-[#F2F2F7]">
        <span>
          {unit.tempMin2h.toFixed(1)}–{unit.tempMax2h.toFixed(1)}℃
        </span>
        <span>
          {unit.humMin2h}–{unit.humMax2h}%
        </span>
      </div>
    </div>
  );
};

// ==================== FULL PRO BMS DUAL-AXIS TREND MODAL (ON CLICK) ====================

const LaminarUnitTrendModal: React.FC<{
  units: EnrichedLaminarUnit[];
  selectedSlotId: string;
  heatPump: HeatPumpClusterTelemetry;
  onSelectSlot: (slotId: string) => void;
  onClose: () => void;
}> = ({ units, selectedSlotId, heatPump, onSelectSlot, onClose }) => {
  const [range, setRange] = useState<'2h' | '24h'>('2h');
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  const unit = units.find((u) => u.slotId === selectedSlotId) || units[0];
  const series = range === '2h' ? unit.series2h : unit.series24h;
  const isHeating = unit.hvacMode === 'heating';

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const width = 680;
  const height = 248;
  const padL = 46;
  const padR = 46;
  const padT = 18;
  const padB = 30;
  const plotW = width - padL - padR;
  const plotH = height - padT - padB;

  // Real physical engineering axes (GB 50333 Cleanroom Range)
  const tempMinAxis = 19.0;
  const tempMaxAxis = 26.0;
  const humMinAxis = 30;
  const humMaxAxis = 65;

  const mapTempY = (val: number) => {
    const ratio = (val - tempMinAxis) / (tempMaxAxis - tempMinAxis);
    return padT + plotH - Math.max(0, Math.min(1, ratio)) * plotH;
  };
  const mapHumY = (val: number) => {
    const ratio = (val - humMinAxis) / (humMaxAxis - humMinAxis);
    return padT + plotH - Math.max(0, Math.min(1, ratio)) * plotH;
  };

  const stepX = series.length > 1 ? plotW / (series.length - 1) : plotW;
  const tempPts = series.map((s, idx) => ({
    x: padL + idx * stepX,
    y: mapTempY(s.temp),
  }));
  const humPts = series.map((s, idx) => ({
    x: padL + idx * stepX,
    y: mapHumY(s.humidity),
  }));

  const tempPath = buildMonotonePath(tempPts);
  const humPath = buildMonotonePath(humPts);

  const spTempY = mapTempY(unit.setTemp);
  const spHumY = mapHumY(unit.setHumidity);
  const gbTempTopY = mapTempY(25.0);
  const gbTempBotY = mapTempY(21.0);

  const activeIdx = hoverIdx !== null ? Math.max(0, Math.min(series.length - 1, hoverIdx)) : series.length - 1;
  const activeSample = series[activeIdx];
  const activeTempPt = tempPts[activeIdx];
  const activeHumPt = humPts[activeIdx];

  const temps = series.map((s) => s.temp);
  const hums = series.map((s) => s.humidity);
  const rangeTempMin = Math.min(...temps);
  const rangeTempMax = Math.max(...temps);
  const rangeHumMin = Math.min(...hums);
  const rangeHumMax = Math.max(...hums);

  const modalContent = (
    <div
      className="fixed inset-0 z-[220] bg-black/35 backdrop-blur-[4px] flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-[780px] rounded-[20px] bg-white border border-[#E5E5EA] shadow-[0_24px_60px_rgba(15,23,42,0.22)] overflow-hidden select-text"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-5 py-3.5 border-b border-[#E5E5EA] bg-[#FBFBFD] flex items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-[16px] font-semibold text-[#1D1D1F] tracking-[-0.02em]">
                {unit.label} · {unit.subLabel}
              </span>
              <span className="text-[11px] font-semibold text-[#0071E3]">
                {unit.cleanClass}
              </span>
              <span className="text-[#D1D1D6]">·</span>
              <span
                className={`inline-flex items-center gap-1 text-[11.5px] font-semibold ${
                  isHeating ? 'text-[#C2410C]' : 'text-[#0369A1]'
                }`}
              >
                {isHeating ? <Flame className="w-3.5 h-3.5" /> : <Snowflake className="w-3.5 h-3.5" />}
                {isHeating ? '制热模式' : '制冷模式'}
              </span>
              <span className="text-[#D1D1D6]">·</span>
              <span
                className={`text-[11.5px] font-semibold ${
                  unit.runState === 'fault'
                    ? 'text-[#D70015]'
                    : unit.runState === 'standby'
                      ? 'text-[#6E6E73]'
                      : 'text-[#15803D]'
                }`}
              >
                {unit.runState === 'fault' ? '●故障告警' : unit.runState === 'standby' ? '●节能待机' : '●PID 正常运行'}
              </span>
            </div>
            <div className="text-[11.5px] text-[#6E6E73] mt-0.5 font-mono tabular-nums">
              上游5F热泵供水 {heatPump.supplyWaterTempC.toFixed(1)}℃ / 回水 {heatPump.returnWaterTempC.toFixed(1)}℃（室外 {heatPump.outdoorTempC.toFixed(1)}℃）· 滤网：{unit.filterText}
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="w-8 h-8 rounded-full bg-[#F5F5F7] hover:bg-[#E5E5EA] text-[#1D1D1F] flex items-center justify-center cursor-pointer transition-colors shrink-0"
            aria-label="关闭趋势分析"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Unit Switcher + Time Range Toggle */}
        <div className="px-5 py-2.5 border-b border-[#F2F2F7] flex items-center justify-between gap-3 flex-wrap bg-white">
          <div className="flex items-center gap-1 flex-wrap">
            {units.map((u) => {
              const active = u.slotId === unit.slotId;
              return (
                <button
                  key={u.slotId}
                  type="button"
                  onClick={() => {
                    onSelectSlot(u.slotId);
                    setHoverIdx(null);
                  }}
                  className={`px-2 py-1 rounded-[7px] text-[11px] font-medium transition-colors cursor-pointer ${
                    active
                      ? 'bg-[#1D1D1F] text-white'
                      : 'bg-[#F5F5F7] text-[#48484A] hover:bg-[#E5E5EA]'
                  }`}
                >
                  {u.label}
                </button>
              );
            })}
          </div>

          <div className="inline-flex rounded-[8px] bg-[#F5F5F7] p-0.5 border border-[#E5E5EA]">
            <button
              type="button"
              onClick={() => {
                setRange('2h');
                setHoverIdx(null);
              }}
              className={`px-2.5 py-1 rounded-[6px] text-[11px] font-semibold cursor-pointer transition-colors ${
                range === '2h' ? 'bg-white text-[#1D1D1F] shadow-xs' : 'text-[#6E6E73]'
              }`}
            >
              近2小时 (5m)
            </button>
            <button
              type="button"
              onClick={() => {
                setRange('24h');
                setHoverIdx(null);
              }}
              className={`px-2.5 py-1 rounded-[6px] text-[11px] font-semibold cursor-pointer transition-colors ${
                range === '24h' ? 'bg-white text-[#1D1D1F] shadow-xs' : 'text-[#6E6E73]'
              }`}
            >
              近24小时 (逐时)
            </button>
          </div>
        </div>

        {/* 4 Engineering KPI Readouts */}
        <div className="px-5 pt-3 grid grid-cols-4 gap-2.5">
          <div className="rounded-[11px] bg-[#FFF7ED]/70 border border-[#FED7AA] px-3 py-2">
            <div className="text-[10.5px] text-[#9A3412] font-medium">温度实测 / 设定</div>
            <div className="mt-0.5 flex items-baseline gap-1 font-mono tabular-nums">
              <span className="text-[19px] font-bold text-[#EA580C]">{activeSample.temp.toFixed(1)}℃</span>
              <span className="text-[11px] text-[#6E6E73]">/ {unit.setTemp.toFixed(1)}℃</span>
            </div>
            <div className="text-[10px] font-mono text-[#9A3412] mt-0.5">
              偏差 {formatTempDelta(activeSample.temp - unit.setTemp)}℃ · 采样 {activeSample.timeLabel}
            </div>
          </div>

          <div className="rounded-[11px] bg-[#F0F9FF]/80 border border-[#BAE6FD] px-3 py-2">
            <div className="text-[10.5px] text-[#075985] font-medium">湿度实测 / 设定</div>
            <div className="mt-0.5 flex items-baseline gap-1 font-mono tabular-nums">
              <span className="text-[19px] font-bold text-[#0284C7]">{activeSample.humidity}%</span>
              <span className="text-[11px] text-[#6E6E73]">/ {unit.setHumidity}%</span>
            </div>
            <div className="text-[10px] font-mono text-[#075985] mt-0.5">
              偏差 {formatHumDelta(activeSample.humidity - unit.setHumidity)}%RH · 采样 {activeSample.timeLabel}
            </div>
          </div>

          <div className="rounded-[11px] bg-[#F5F5F7] border border-[#E5E5EA] px-3 py-2">
            <div className="text-[10.5px] text-[#6E6E73] font-medium">区间波动极差 (Min–Max)</div>
            <div className="mt-0.5 font-mono tabular-nums text-[13.5px] font-semibold text-[#1D1D1F]">
              {rangeTempMin.toFixed(1)}–{rangeTempMax.toFixed(1)}℃
            </div>
            <div className="text-[11px] font-mono tabular-nums text-[#0284C7] mt-0.5">
              {rangeHumMin}–{rangeHumMax}%RH（Δ{(rangeTempMax - rangeTempMin).toFixed(1)}℃）
            </div>
          </div>

          <div className="rounded-[11px] bg-[#F0FDF4]/85 border border-[#BBF7D0] px-3 py-2">
            <div className="text-[10.5px] text-[#166534] font-medium">PID 稳态达标率</div>
            <div className="mt-0.5 flex items-baseline gap-1 font-mono tabular-nums">
              <span className="text-[19px] font-bold text-[#15803D]">{unit.inSpecPct}%</span>
              <span className="text-[10.5px] text-[#15803D]">±1℃ / ±5%</span>
            </div>
            <div className="text-[10px] text-[#166534] mt-0.5 truncate">{unit.filterText}</div>
          </div>
        </div>

        {/* Full Dual-Axis Engineering Trend SVG */}
        <div className="px-5 py-3">
          <div className="rounded-[13px] bg-[#FAFBFD] border border-[#E5E5EA] p-3">
            <div className="flex items-center justify-between text-[11px] mb-1.5">
              <div className="flex items-center gap-3">
                <span className="inline-flex items-center gap-1.5 font-medium text-[#1D1D1F]">
                  <span className="w-3 h-[2.5px] rounded-full bg-[#EA580C]" />
                  温度曲线 (左轴 ℃)
                </span>
                <span className="inline-flex items-center gap-1.5 font-medium text-[#1D1D1F]">
                  <span className="w-3 h-[2.5px] rounded-full bg-[#0284C7]" />
                  湿度曲线 (右轴 %RH)
                </span>
                <span className="inline-flex items-center gap-1.5 text-[#6E6E73]">
                  <span className="w-3 h-2.5 rounded-[2px] bg-[#10B981]/15 border border-[#10B981]/40" />
                  GB 50333 合规温区 (21–25℃)
                </span>
              </div>
              <span className="text-[10.5px] text-[#86868B]">鼠标悬停曲线可逐点查验偏差</span>
            </div>

            <svg
              viewBox={`0 0 ${width} ${height}`}
              className="w-full h-[230px] block select-none"
              onMouseLeave={() => setHoverIdx(null)}
              onMouseMove={(e) => {
                const rect = e.currentTarget.getBoundingClientRect();
                const relX = ((e.clientX - rect.left) / rect.width) * width;
                const idx = Math.round((relX - padL) / stepX);
                if (idx >= 0 && idx < series.length) setHoverIdx(idx);
              }}
            >
              {/* GB 50333 Safe Temperature Corridor (21–25℃) */}
              <rect
                x={padL}
                y={gbTempTopY}
                width={plotW}
                height={Math.max(4, gbTempBotY - gbTempTopY)}
                fill="#10B981"
                fillOpacity="0.07"
              />

              {/* Horizontal Gridlines & Left/Right Dual Axis Ticks */}
              {[0, 0.25, 0.5, 0.75, 1].map((r, idx) => {
                const y = padT + plotH * r;
                const tTick = (tempMaxAxis - (tempMaxAxis - tempMinAxis) * r).toFixed(1);
                const hTick = Math.round(humMaxAxis - (humMaxAxis - humMinAxis) * r);
                return (
                  <g key={idx}>
                    <line
                      x1={padL}
                      y1={y}
                      x2={width - padR}
                      y2={y}
                      stroke="#E5E5EA"
                      strokeWidth="0.9"
                      strokeDasharray={r === 1 ? undefined : '3 3'}
                    />
                    <text
                      x={padL - 7}
                      y={y + 3.5}
                      textAnchor="end"
                      fill="#EA580C"
                      fontSize="10"
                      fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
                    >
                      {tTick}°
                    </text>
                    <text
                      x={width - padR + 7}
                      y={y + 3.5}
                      textAnchor="start"
                      fill="#0284C7"
                      fontSize="10"
                      fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
                    >
                      {hTick}%
                    </text>
                  </g>
                );
              })}

              {/* Temperature Setpoint Line */}
              <line
                x1={padL}
                y1={spTempY}
                x2={width - padR}
                y2={spTempY}
                stroke="#EA580C"
                strokeOpacity="0.55"
                strokeWidth="1.1"
                strokeDasharray="5 3"
              />
              <text
                x={padL + 4}
                y={spTempY - 4}
                fill="#C2410C"
                fontSize="9.5"
                fontWeight="600"
                fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
              >
                温度设定 {unit.setTemp.toFixed(1)}℃
              </text>

              {/* Humidity Setpoint Line */}
              <line
                x1={padL}
                y1={spHumY}
                x2={width - padR}
                y2={spHumY}
                stroke="#0284C7"
                strokeOpacity="0.45"
                strokeWidth="1.1"
                strokeDasharray="4 4"
              />
              <text
                x={width - padR - 4}
                y={spHumY - 4}
                textAnchor="end"
                fill="#0369A1"
                fontSize="9.5"
                fontWeight="600"
                fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
              >
                湿度设定 {unit.setHumidity}%
              </text>

              {/* Humidity Curve */}
              <path
                d={humPath}
                fill="none"
                stroke="#0284C7"
                strokeWidth="2.1"
                strokeLinecap="round"
                strokeLinejoin="round"
              />

              {/* Temperature Curve */}
              <path
                d={tempPath}
                fill="none"
                stroke="#EA580C"
                strokeWidth="2.3"
                strokeLinecap="round"
                strokeLinejoin="round"
              />

              {/* Active Crosshair */}
              {activeTempPt && activeHumPt && (
                <g>
                  <line
                    x1={activeTempPt.x}
                    y1={padT}
                    x2={activeTempPt.x}
                    y2={height - padB}
                    stroke="#1D1D1F"
                    strokeOpacity="0.3"
                    strokeWidth="1"
                    strokeDasharray="2 2"
                  />
                  <circle
                    cx={activeHumPt.x}
                    cy={activeHumPt.y}
                    r="4.2"
                    fill="#0284C7"
                    stroke="#FFFFFF"
                    strokeWidth="2"
                  />
                  <circle
                    cx={activeTempPt.x}
                    cy={activeTempPt.y}
                    r="4.5"
                    fill="#EA580C"
                    stroke="#FFFFFF"
                    strokeWidth="2"
                  />
                </g>
              )}

              {/* X-Axis Timestamps */}
              {series.map((s, idx) => {
                const show = idx === 0 || idx === series.length - 1 || idx % 4 === 0;
                if (!show) return null;
                return (
                  <text
                    key={`${s.timeLabel}-${idx}`}
                    x={padL + idx * stepX}
                    y={height - 8}
                    textAnchor={idx === 0 ? 'start' : idx === series.length - 1 ? 'end' : 'middle'}
                    fill="#6E6E73"
                    fontSize="10"
                    fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
                  >
                    {s.timeLabel}
                  </text>
                );
              })}
            </svg>
          </div>
        </div>
      </div>
    </div>
  );

  if (typeof document !== 'undefined') {
    return createPortal(modalContent, document.body);
  }
  return modalContent;
};

// ==================== 5F ROOFTOP HEAT PUMP DETAIL & CONTROL MODAL ====================

const HeatPumpDetailModal: React.FC<{
  telemetry: HeatPumpClusterTelemetry;
  onChangeMode: (mode: HvacSeasonMode) => void;
  onToggleUnitPower: (unitId: string) => void;
  onClose: () => void;
}> = ({ telemetry, onChangeMode, onToggleUnitPower, onClose }) => {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const isHeating = telemetry.mode === 'heating';

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const width = 660;
  const height = 196;
  const padL = 44;
  const padR = 16;
  const padT = 16;
  const padB = 26;
  const plotW = width - padL - padR;
  const plotH = height - padT - padB;

  const series = telemetry.series2h;
  const allVals = [...series.map((s) => s.supply), ...series.map((s) => s.ret), telemetry.setWaterTempC];
  const minAxis = Math.floor(Math.min(...allVals) - 2.5);
  const maxAxis = Math.ceil(Math.max(...allVals) + 2.5);

  const mapY = (val: number) => {
    const ratio = (val - minAxis) / Math.max(1, maxAxis - minAxis);
    return padT + plotH - Math.max(0, Math.min(1, ratio)) * plotH;
  };

  const stepX = series.length > 1 ? plotW / (series.length - 1) : plotW;
  const supplyPts = series.map((s, idx) => ({ x: padL + idx * stepX, y: mapY(s.supply) }));
  const retPts = series.map((s, idx) => ({ x: padL + idx * stepX, y: mapY(s.ret) }));
  const supplyPath = buildMonotonePath(supplyPts);
  const retPath = buildMonotonePath(retPts);
  const spY = mapY(telemetry.setWaterTempC);

  const activeIdx =
    hoverIdx !== null ? Math.max(0, Math.min(series.length - 1, hoverIdx)) : series.length - 1;
  const activeSample = series[activeIdx];
  const activeSupplyPt = supplyPts[activeIdx];
  const activeRetPt = retPts[activeIdx];

  const supplyColor = isHeating ? '#C2410C' : '#0369A1';
  const returnColor = isHeating ? '#F59E0B' : '#38BDF8';

  const modalContent = (
    <div
      className="fixed inset-0 z-[220] bg-black/35 backdrop-blur-[4px] flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-[760px] rounded-[20px] bg-white border border-[#E5E5EA] shadow-[0_24px_60px_rgba(15,23,42,0.22)] overflow-hidden select-text"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-5 py-3.5 border-b border-[#E5E5EA] bg-[#FBFBFD] flex items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-[16px] font-semibold text-[#1D1D1F] tracking-[-0.02em]">
                5楼平台风冷热泵机组 · 层流净化冷热水源
              </span>
              <span
                className={`inline-flex items-center gap-1 text-[11.5px] font-semibold ${
                  isHeating ? 'text-[#C2410C]' : 'text-[#0369A1]'
                }`}
              >
                {isHeating ? <Flame className="w-3.5 h-3.5" /> : <Snowflake className="w-3.5 h-3.5" />}
                {telemetry.modeLabel}模式
              </span>
              <span className="text-[#D1D1D6]">·</span>
              <span
                className={`text-[11.5px] font-semibold ${
                  telemetry.clusterStatus === 'fault'
                    ? 'text-[#DC2626]'
                    : telemetry.clusterStatus === 'warning'
                      ? 'text-[#B45309]'
                      : 'text-[#15803D]'
                }`}
              >
                ●{telemetry.clusterStatusText}
              </span>
            </div>
            <div className="text-[11.5px] text-[#6E6E73] mt-0.5">
              向手术部层流净化机组（新风1–3、循环1–6#）提供闭式冷热水循环 · 切换模式自动同步层流机组制冷/制热状态
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="w-8 h-8 rounded-full bg-[#F5F5F7] hover:bg-[#E5E5EA] text-[#1D1D1F] flex items-center justify-center cursor-pointer transition-colors shrink-0"
            aria-label="关闭热泵监控"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Mode Switch & Live Summary Bar */}
        <div className="px-5 py-2.5 border-b border-[#F2F2F7] bg-white flex items-center justify-between gap-3 flex-wrap">
          <div className="flex items-center gap-2 text-[12px] text-[#48484A]">
            <span className="font-medium text-[#1D1D1F]">冷热源季节工况切换：</span>
            <div className="inline-flex rounded-[8px] bg-[#F5F5F7] p-0.5 border border-[#E5E5EA]">
              <button
                type="button"
                onClick={() => onChangeMode('heating')}
                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-[6px] text-[11.5px] font-semibold cursor-pointer transition-colors ${
                  isHeating
                    ? 'bg-[#FFF7ED] text-[#C2410C] shadow-xs border border-[#FDBA74]'
                    : 'text-[#6E6E73] hover:text-[#1D1D1F]'
                }`}
              >
                <Flame className="w-3.5 h-3.5" />
                制热（设45℃）
              </button>
              <button
                type="button"
                onClick={() => onChangeMode('cooling')}
                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-[6px] text-[11.5px] font-semibold cursor-pointer transition-colors ${
                  !isHeating
                    ? 'bg-[#F0F9FF] text-[#0369A1] shadow-xs border border-[#7DD3FC]'
                    : 'text-[#6E6E73] hover:text-[#1D1D1F]'
                }`}
              >
                <Snowflake className="w-3.5 h-3.5" />
                制冷（设7℃）
              </button>
            </div>
          </div>

          <div className="text-[11.5px] font-mono tabular-nums text-[#6E6E73]">
            管网静压 <strong className="text-[#1D1D1F]">{telemetry.loopPressureMPa.toFixed(2)} MPa</strong> · 当前开机{' '}
            <strong className="text-[#15803D]">{telemetry.runningCount}</strong>/{telemetry.totalCount} 台
          </div>
        </div>

        {/* 4 Engineering KPI Readouts */}
        <div className="px-5 pt-3 grid grid-cols-4 gap-2.5">
          <div
            className={`rounded-[11px] border px-3 py-2 ${
              isHeating ? 'bg-[#FFF7ED]/70 border-[#FED7AA]' : 'bg-[#F0F9FF]/80 border-[#BAE6FD]'
            }`}
          >
            <div className={`text-[10.5px] font-medium ${isHeating ? 'text-[#9A3412]' : 'text-[#075985]'}`}>
              总管供水温度 / 设定
            </div>
            <div className="mt-0.5 flex items-baseline gap-1 font-mono tabular-nums">
              <span className={`text-[19px] font-bold ${isHeating ? 'text-[#C2410C]' : 'text-[#0369A1]'}`}>
                {activeSample.supply.toFixed(1)}℃
              </span>
              <span className="text-[11px] text-[#6E6E73]">/ {telemetry.setWaterTempC.toFixed(1)}℃</span>
            </div>
            <div className="text-[10px] font-mono text-[#6E6E73] mt-0.5">
              采样 {activeSample.timeLabel}
            </div>
          </div>

          <div className="rounded-[11px] bg-[#F8FAFC] border border-[#E2E8F0] px-3 py-2">
            <div className="text-[10.5px] text-[#475569] font-medium">总管回水温度 / 温差ΔT</div>
            <div className="mt-0.5 flex items-baseline gap-1.5 font-mono tabular-nums">
              <span className="text-[19px] font-bold text-[#1D1D1F]">{activeSample.ret.toFixed(1)}℃</span>
              <span className="text-[11px] text-[#6E6E73]">
                Δ{Math.abs(activeSample.supply - activeSample.ret).toFixed(1)}℃
              </span>
            </div>
            <div className="text-[10px] text-[#6E6E73] mt-0.5">设计供回水温差 4.0–5.5℃</div>
          </div>

          <div className="rounded-[11px] bg-[#F8FAFC] border border-[#E2E8F0] px-3 py-2">
            <div className="text-[10.5px] text-[#475569] font-medium">5楼平台室外环境温度</div>
            <div className="mt-0.5 flex items-baseline gap-1 font-mono tabular-nums">
              <span className="text-[19px] font-bold text-[#1D1D1F]">{telemetry.outdoorTempC.toFixed(1)}℃</span>
              <span className="text-[10.5px] text-[#6E6E73]">露台探头</span>
            </div>
            <div className="text-[10px] text-[#6E6E73] mt-0.5">
              {isHeating ? '冬季防冻联锁已投入' : '夏季散热风机满频'}
            </div>
          </div>

          <div
            className={`rounded-[11px] border px-3 py-2 ${
              telemetry.clusterStatus === 'fault'
                ? 'bg-[#FEF2F2] border-[#FECACA]'
                : 'bg-[#F0FDF4]/85 border-[#BBF7D0]'
            }`}
          >
            <div
              className={`text-[10.5px] font-medium ${
                telemetry.clusterStatus === 'fault' ? 'text-[#991B1B]' : 'text-[#166534]'
              }`}
            >
              热泵群控开关机状态
            </div>
            <div className="mt-0.5 flex items-baseline gap-1.5 font-mono tabular-nums">
              <span
                className={`text-[19px] font-bold ${
                  telemetry.clusterStatus === 'fault' ? 'text-[#DC2626]' : 'text-[#15803D]'
                }`}
              >
                {telemetry.runningCount}开{telemetry.offCount}关
              </span>
              {telemetry.faultCount > 0 && (
                <span className="text-[11px] font-semibold text-[#DC2626]">{telemetry.faultCount}故障</span>
              )}
            </div>
            <div className="text-[10px] text-[#475569] mt-0.5">下游联锁：层流净化9机组</div>
          </div>
        </div>

        {/* 3 Modular Units Control Cards */}
        <div className="px-5 pt-3 grid grid-cols-3 gap-2.5">
          {telemetry.units.map((u) => {
            const isFault = u.status === 'fault';
            const isRun = u.status === 'running';
            return (
              <div
                key={u.unitId}
                className={`rounded-[11px] border px-3 py-2.5 flex flex-col gap-1.5 ${
                  isFault
                    ? 'bg-[#FEF2F2]/80 border-[#FECACA]'
                    : isRun
                      ? 'bg-white border-[#CBD5E1]'
                      : 'bg-[#F8FAFC] border-[#E5E5EA]'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5">
                    <span className="text-[13px] font-semibold text-[#1D1D1F]">{u.label}</span>
                    <span
                      className={`text-[11px] font-semibold ${
                        isFault ? 'text-[#DC2626]' : isRun ? 'text-[#15803D]' : 'text-[#86868B]'
                      }`}
                    >
                      {isFault ? '●故障' : isRun ? '●开机运行' : '○关机备用'}
                    </span>
                  </div>

                  <button
                    type="button"
                    disabled={isFault}
                    onClick={() => onToggleUnitPower(u.unitId)}
                    className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-[6px] text-[11px] font-semibold border transition-colors ${
                      isFault
                        ? 'bg-[#F5F5F7] text-[#AEAEB2] border-[#E5E5EA] cursor-not-allowed'
                        : u.powerOn
                          ? 'bg-[#FEF2F2] text-[#DC2626] border-[#FECACA] hover:bg-[#FEE2E2] cursor-pointer'
                          : 'bg-[#F0FDF4] text-[#15803D] border-[#BBF7D0] hover:bg-[#DCFCE7] cursor-pointer'
                    }`}
                  >
                    <Power className="w-3 h-3" />
                    {u.powerOn ? '关机' : '开机'}
                  </button>
                </div>

                <div className="flex items-center justify-between text-[11.5px] font-mono tabular-nums text-[#48484A] pt-1 border-t border-[#F2F2F7]">
                  <span>
                    出水 <strong className="text-[#1D1D1F]">{u.outletTempC.toFixed(1)}℃</strong>
                  </span>
                  <span>
                    负荷 <strong className="text-[#1D1D1F]">{u.loadPct}%</strong>
                  </span>
                </div>
              </div>
            );
          })}
        </div>

        {/* 2H Supply / Return Water Temp Trend */}
        <div className="px-5 py-3">
          <div className="rounded-[13px] bg-[#FAFBFD] border border-[#E5E5EA] p-3">
            <div className="flex items-center justify-between text-[11px] mb-1.5">
              <div className="flex items-center gap-3">
                <span className="inline-flex items-center gap-1.5 font-medium text-[#1D1D1F]">
                  <span className="w-3 h-[2.5px] rounded-full" style={{ backgroundColor: supplyColor }} />
                  供水温度 (℃)
                </span>
                <span className="inline-flex items-center gap-1.5 font-medium text-[#1D1D1F]">
                  <span className="w-3 h-[2.5px] rounded-full" style={{ backgroundColor: returnColor }} />
                  回水温度 (℃)
                </span>
                <span className="text-[#6E6E73]">虚线为设定水温 {telemetry.setWaterTempC.toFixed(1)}℃</span>
              </div>
              <span className="text-[10.5px] text-[#86868B]">近2小时水系统运行趋势</span>
            </div>

            <svg
              viewBox={`0 0 ${width} ${height}`}
              className="w-full h-[180px] block select-none"
              onMouseLeave={() => setHoverIdx(null)}
              onMouseMove={(e) => {
                const rect = e.currentTarget.getBoundingClientRect();
                const relX = ((e.clientX - rect.left) / rect.width) * width;
                const idx = Math.round((relX - padL) / stepX);
                if (idx >= 0 && idx < series.length) setHoverIdx(idx);
              }}
            >
              {[0, 0.25, 0.5, 0.75, 1].map((r, idx) => {
                const y = padT + plotH * r;
                const tick = (maxAxis - (maxAxis - minAxis) * r).toFixed(1);
                return (
                  <g key={idx}>
                    <line
                      x1={padL}
                      y1={y}
                      x2={width - padR}
                      y2={y}
                      stroke="#E5E5EA"
                      strokeWidth="0.9"
                      strokeDasharray={r === 1 ? undefined : '3 3'}
                    />
                    <text
                      x={padL - 7}
                      y={y + 3.5}
                      textAnchor="end"
                      fill="#6E6E73"
                      fontSize="10"
                      fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
                    >
                      {tick}°
                    </text>
                  </g>
                );
              })}

              <line
                x1={padL}
                y1={spY}
                x2={width - padR}
                y2={spY}
                stroke={supplyColor}
                strokeOpacity="0.55"
                strokeWidth="1.1"
                strokeDasharray="5 3"
              />

              <path
                d={retPath}
                fill="none"
                stroke={returnColor}
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
              <path
                d={supplyPath}
                fill="none"
                stroke={supplyColor}
                strokeWidth="2.3"
                strokeLinecap="round"
                strokeLinejoin="round"
              />

              {activeSupplyPt && activeRetPt && (
                <g>
                  <line
                    x1={activeSupplyPt.x}
                    y1={padT}
                    x2={activeSupplyPt.x}
                    y2={height - padB}
                    stroke="#1D1D1F"
                    strokeOpacity="0.28"
                    strokeWidth="1"
                    strokeDasharray="2 2"
                  />
                  <circle cx={activeRetPt.x} cy={activeRetPt.y} r="4" fill={returnColor} stroke="#FFFFFF" strokeWidth="2" />
                  <circle cx={activeSupplyPt.x} cy={activeSupplyPt.y} r="4.3" fill={supplyColor} stroke="#FFFFFF" strokeWidth="2" />
                </g>
              )}

              {series.map((s, idx) => {
                const show = idx === 0 || idx === series.length - 1 || idx % 4 === 0;
                if (!show) return null;
                return (
                  <text
                    key={`${s.timeLabel}-${idx}`}
                    x={padL + idx * stepX}
                    y={height - 7}
                    textAnchor={idx === 0 ? 'start' : idx === series.length - 1 ? 'end' : 'middle'}
                    fill="#6E6E73"
                    fontSize="10"
                    fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
                  >
                    {s.timeLabel}
                  </text>
                );
              })}
            </svg>
          </div>
        </div>
      </div>
    </div>
  );

  if (typeof document !== 'undefined') {
    return createPortal(modalContent, document.body);
  }
  return modalContent;
};

// ==================== MAIN LAMINAR ROOM MONITOR PANEL ====================

export const LaminarRoomMonitorPanel: React.FC<LaminarRoomMonitorPanelProps> = ({
  equipmentList,
  refreshTick,
  embedded = false,
}) => {
  const [sensorTick, setSensorTick] = useState(0);
  const [inspectSlotId, setInspectSlotId] = useState<string | null>(null);
  const [inspectHeatPump, setInspectHeatPump] = useState(false);
  const [heatPumpState, setHeatPumpState] = useState<HeatPumpPersistedState>(() => loadHeatPumpState());

  useEffect(() => {
    const timer = window.setInterval(() => {
      setSensorTick((t) => (t + 1) % 720);
    }, 5000);
    return () => window.clearInterval(timer);
  }, []);

  const handleChangeMode = (mode: HvacSeasonMode) => {
    setHeatPumpState((prev) => {
      const next: HeatPumpPersistedState = { ...prev, mode };
      saveHeatPumpState(next);
      return next;
    });
  };

  const handleToggleUnitPower = (unitId: string) => {
    setHeatPumpState((prev) => {
      const next: HeatPumpPersistedState = {
        ...prev,
        units: prev.units.map((u) => (u.unitId === unitId ? { ...u, powerOn: !u.powerOn } : u)),
      };
      saveHeatPumpState(next);
      return next;
    });
  };

  const heatPumpTelemetry = useMemo<HeatPumpClusterTelemetry>(() => {
    const nowMs = Date.now();
    const isHeating = heatPumpState.mode === 'heating';
    const setWaterTempC = isHeating ? 45.0 : 7.0;

    // 检测设备台账中是否存在 5楼平台/热泵 故障记录
    const hasRosterFault = equipmentList.some(
      (e) =>
        e.status === '故障待修' &&
        /热泵|5楼平台|五楼平台|冷热水机组/.test(`${e.name} ${e.location || ''} ${e.department || ''}`)
    );

    const outdoorBase = isHeating ? 6.4 : 29.6;
    const outdoorTempC = Number(
      (outdoorBase + Math.sin(sensorTick * 0.19) * 0.3 + Math.cos(sensorTick * 0.08) * 0.2).toFixed(1)
    );

    const unitTelemetries: HeatPumpUnitTelemetry[] = heatPumpState.units.map((cfg, idx) => {
      const unitFault = hasRosterFault && idx === 0;
      const status: 'running' | 'off' | 'fault' = unitFault ? 'fault' : cfg.powerOn ? 'running' : 'off';
      const drift = Math.sin(sensorTick * 0.27 + idx * 1.4) * 0.25;
      const outletTempC =
        status === 'running'
          ? Number((setWaterTempC + (isHeating ? 0.25 - idx * 0.15 : 0.3 + idx * 0.1) + drift).toFixed(1))
          : Number((isHeating ? 38.5 : 13.8 + drift).toFixed(1));
      const loadPct =
        status === 'running'
          ? Math.round((isHeating ? 74 : 78) - idx * 4 + Math.sin(sensorTick * 0.22 + idx) * 3)
          : 0;

      return {
        unitId: cfg.unitId,
        label: cfg.label,
        powerOn: cfg.powerOn,
        status,
        outletTempC,
        loadPct,
      };
    });

    const runningUnits = unitTelemetries.filter((u) => u.status === 'running');
    const runningCount = runningUnits.length;
    const faultCount = unitTelemetries.filter((u) => u.status === 'fault').length;
    const offCount = unitTelemetries.filter((u) => u.status === 'off').length;

    const supplyWaterTempC =
      runningCount > 0
        ? Number((runningUnits.reduce((acc, u) => acc + u.outletTempC, 0) / runningCount).toFixed(1))
        : Number((isHeating ? 26.8 : 18.4).toFixed(1));

    const deltaBase = runningCount > 0 ? 4.6 + Math.cos(sensorTick * 0.17) * 0.25 : 0.6;
    const returnWaterTempC = Number(
      (isHeating ? supplyWaterTempC - deltaBase : supplyWaterTempC + deltaBase).toFixed(1)
    );
    const deltaTempC = Number(Math.abs(supplyWaterTempC - returnWaterTempC).toFixed(1));
    const loopPressureMPa = Number((0.34 + Math.sin(sensorTick * 0.13) * 0.01).toFixed(2));

    const tempDeviation = Math.abs(supplyWaterTempC - setWaterTempC);
    const clusterStatus: 'normal' | 'warning' | 'fault' =
      faultCount > 0 || runningCount === 0 || tempDeviation > 3.0
        ? 'fault'
        : tempDeviation > 1.8
          ? 'warning'
          : 'normal';

    const clusterStatusText =
      runningCount === 0
        ? '全停·供水中断'
        : faultCount > 0
          ? '主机故障告警'
          : tempDeviation > 3.0
            ? '供水温异常'
            : clusterStatus === 'warning'
              ? '水温偏离'
              : '运行正常';

    // 生成近2小时供/回水温曲线 (24点 × 5min)
    const series2h: HeatPumpWaterSample[] = [];
    for (let i = 0; i < 24; i++) {
      const stepsAgo = 23 - i;
      const sampleMs = nowMs - stepsAgo * 5 * 60 * 1000;
      const phase = i + sensorTick * 0.2;
      const sVal =
        i === 23
          ? supplyWaterTempC
          : Number(
              (
                (runningCount > 0 ? setWaterTempC : supplyWaterTempC) +
                Math.sin(phase * 0.35) * 0.35 +
                Math.cos(phase * 0.72) * 0.18
              ).toFixed(1)
            );
      const dVal = runningCount > 0 ? 4.6 + Math.sin(phase * 0.28) * 0.35 : 0.6;
      const rVal = i === 23 ? returnWaterTempC : Number((isHeating ? sVal - dVal : sVal + dVal).toFixed(1));
      series2h.push({
        timeLabel: formatClockHHMM(sampleMs),
        supply: sVal,
        ret: rVal,
      });
    }

    return {
      mode: heatPumpState.mode,
      modeLabel: isHeating ? '制热' : '制冷',
      outdoorTempC,
      supplyWaterTempC,
      returnWaterTempC,
      setWaterTempC,
      deltaTempC,
      loopPressureMPa,
      runningCount,
      offCount,
      faultCount,
      totalCount: unitTelemetries.length,
      clusterStatus,
      clusterStatusText,
      units: unitTelemetries,
      series2h,
    };
  }, [equipmentList, heatPumpState, sensorTick, refreshTick]);

  const units = useMemo<EnrichedLaminarUnit[]>(() => {
    const laminarPool = equipmentList.filter((e) => isLaminarPurificationEquipment(e));
    const nowMs = Date.now();
    const hour = new Date(nowMs).getHours();
    const isOffPeakNight = hour >= 22 || hour < 7;

    return LAMINAR_9_SLOTS.map((slot, idx) => {
      const matchedEq =
        laminarPool.find((e) => slot.matchIds.some((id) => e.id === id)) ||
        laminarPool.find((e) =>
          slot.matchKeywords.some((kw) =>
            `${e.id} ${e.name} ${e.laminarFilterConfig?.roomName || ''}`.includes(kw)
          )
        ) ||
        null;

      const filterSummary = matchedEq ? getOverallLaminarFilterSummary(matchedEq) : null;

      let runState: 'running' | 'standby' | 'fault' = 'running';
      if (matchedEq?.status === '故障待修') {
        runState = 'fault';
      } else if (matchedEq?.status === '维护保养中' || matchedEq?.status === '停用/报废') {
        runState = 'standby';
      } else if (!slot.defaultRunning && isOffPeakNight) {
        runState = 'standby';
      } else if (slot.slotId === 'RCU-6' && isOffPeakNight) {
        runState = 'standby';
      } else if (!slot.defaultRunning && !matchedEq) {
        runState = 'standby';
      }

      const series2h = generatePidControlSeries(slot, idx, runState, sensorTick, 24, 5, nowMs);
      const series24h = generatePidControlSeries(slot, idx + 3, runState, sensorTick, 24, 60, nowMs);
      // Align latest point of 24h with current 2h reading
      series24h[series24h.length - 1] = series2h[series2h.length - 1];

      const latest = series2h[series2h.length - 1];
      const temp = latest.temp;
      const humidity = latest.humidity;

      const tempDelta = Number((temp - slot.setTemp).toFixed(1));
      const humDelta = humidity - slot.setHumidity;
      const tempWarn = temp < 21 || temp > 25.5 || Math.abs(tempDelta) > 1.2;
      const humWarn = humidity < 35 || humidity > 60 || Math.abs(humDelta) > 6;

      const tempVals = series2h.map((s) => s.temp);
      const humVals = series2h.map((s) => s.humidity);
      const tempMin2h = Math.min(...tempVals);
      const tempMax2h = Math.max(...tempVals);
      const humMin2h = Math.min(...humVals);
      const humMax2h = Math.max(...humVals);

      const inSpecCount = series2h.filter(
        (s) => Math.abs(s.temp - slot.setTemp) <= 1.0 && Math.abs(s.humidity - slot.setHumidity) <= 5
      ).length;
      const inSpecPct = Math.round((inSpecCount / series2h.length) * 100);

      const earliest = filterSummary?.earliest;
      const filterDays = earliest ? earliest.daysRemaining : slot.defaultFilterDays;
      const stageShort = earliest
        ? earliest.stageLabel.replace('过滤器', '')
        : slot.defaultFilterStage;
      const filterStatus: 'overdue' | 'due_soon' | 'normal' = earliest
        ? filterSummary!.overallStatus
        : filterDays < 0
          ? 'overdue'
          : filterDays <= 15
            ? 'due_soon'
            : 'normal';

      const filterText =
        filterStatus === 'overdue'
          ? `${stageShort}超期${Math.abs(filterDays)}天·清洁`
          : filterStatus === 'due_soon'
            ? filterDays === 0
              ? `${stageShort}今日到期清洁`
              : `${stageShort}${filterDays}天到期清洁`
            : `${stageShort}正常 · 剩${filterDays}天`;

      return {
        ...slot,
        runState,
        hvacMode: heatPumpState.mode,
        temp,
        humidity,
        tempDelta,
        humDelta,
        tempWarn,
        humWarn,
        filterStatus,
        filterText,
        filterDays,
        series2h,
        series24h,
        tempMin2h,
        tempMax2h,
        humMin2h,
        humMax2h,
        inSpecPct,
      };
    });
  }, [equipmentList, heatPumpState.mode, sensorTick, refreshTick]);

  const stats = useMemo(() => {
    const runningCount = units.filter((u) => u.runState === 'running').length;
    const faultCount = units.filter((u) => u.runState === 'fault').length;
    const filterAlertCount = units.filter(
      (u) => u.filterStatus === 'overdue' || u.filterStatus === 'due_soon'
    ).length;
    const overdueCount = units.filter((u) => u.filterStatus === 'overdue').length;
    return { runningCount, faultCount, filterAlertCount, overdueCount };
  }, [units]);

  const isHeatingMode = heatPumpTelemetry.mode === 'heating';

  const content = (
    <>
      {/* ==================== 5楼平台热泵机组（层流净化冷热水源） ==================== */}
      <button
        type="button"
        onClick={() => setInspectHeatPump(true)}
        className={`w-full text-left rounded-[10px] border px-2.5 py-1.5 mb-2 shrink-0 transition-colors cursor-pointer ${
          heatPumpTelemetry.clusterStatus === 'fault'
            ? 'bg-[#FEF2F2]/90 border-[#FCA5A5] hover:border-[#F87171]'
            : heatPumpTelemetry.clusterStatus === 'warning'
              ? 'bg-[#FFFBEB]/90 border-[#FDE68A] hover:border-[#FBBF24]'
              : isHeatingMode
                ? 'bg-[#FFF7ED]/55 border-[#FED7AA] hover:border-[#FDBA74]'
                : 'bg-[#F0F9FF]/65 border-[#BAE6FD] hover:border-[#7DD3FC]'
        }`}
        title="点击查看5楼平台热泵机组2小时水温趋势，并可切换制热/制冷模式及各主机开关机"
      >
        {/* Row 1: 设备名称 · 供水关系 · 模式状态 · 室外温度 · 总状态 */}
        <div className="flex items-center justify-between gap-2 leading-tight">
          <div className="flex items-center gap-1.5 min-w-0">
            <span className="text-[11.5px] font-semibold text-[#1D1D1F] truncate">
              5楼平台热泵机组
            </span>
            <span className="text-[10px] text-[#6E6E73] shrink-0">层流供水</span>
            <span className="text-[#D1D1D6] shrink-0">·</span>
            <span
              className={`inline-flex items-center gap-0.5 text-[10.5px] font-semibold shrink-0 ${
                isHeatingMode ? 'text-[#C2410C]' : 'text-[#0369A1]'
              }`}
            >
              {isHeatingMode ? <Flame className="w-3 h-3" /> : <Snowflake className="w-3 h-3" />}
              {heatPumpTelemetry.modeLabel}
            </span>
          </div>

          <div className="flex items-center gap-2 text-[10.5px] font-mono tabular-nums shrink-0">
            <span className="inline-flex items-center gap-0.5 text-[#48484A]">
              <Thermometer className="w-3 h-3 text-[#86868B]" />
              室外<strong className="text-[#1D1D1F] ml-0.5">{heatPumpTelemetry.outdoorTempC.toFixed(1)}℃</strong>
            </span>
            <span className="text-[#D1D1D6]">·</span>
            <span
              className={`font-sans font-semibold ${
                heatPumpTelemetry.clusterStatus === 'fault'
                  ? 'text-[#DC2626]'
                  : heatPumpTelemetry.clusterStatus === 'warning'
                    ? 'text-[#B45309]'
                    : 'text-[#15803D]'
              }`}
            >
              ●{heatPumpTelemetry.clusterStatusText}
            </span>
          </div>
        </div>

        {/* Row 2: 供水/回水温度与设定值 · 各主机开关机状态 */}
        <div className="mt-1 pt-1 border-t border-black/[0.06] flex items-center justify-between gap-2 text-[10.5px] font-mono tabular-nums leading-tight">
          <div className="flex items-center gap-2 min-w-0">
            <span className="text-[#48484A] shrink-0">
              供水
              <strong
                className={`ml-0.5 ${
                  heatPumpTelemetry.clusterStatus === 'fault'
                    ? 'text-[#DC2626]'
                    : isHeatingMode
                      ? 'text-[#C2410C]'
                      : 'text-[#0369A1]'
                }`}
              >
                {heatPumpTelemetry.supplyWaterTempC.toFixed(1)}℃
              </strong>
              <span className="text-[9.5px] text-[#86868B] ml-0.5">
                (设{heatPumpTelemetry.setWaterTempC.toFixed(0)}°)
              </span>
            </span>
            <span className="text-[#D1D1D6] shrink-0">/</span>
            <span className="text-[#48484A] shrink-0">
              回水<strong className="text-[#1D1D1F] ml-0.5">{heatPumpTelemetry.returnWaterTempC.toFixed(1)}℃</strong>
            </span>
            <span className="hidden xl:inline text-[9.5px] text-[#86868B] shrink-0">
              Δ{heatPumpTelemetry.deltaTempC.toFixed(1)}°
            </span>
          </div>

          <div className="flex items-center gap-1.5 text-[10px] shrink-0">
            {heatPumpTelemetry.units.map((hp) => {
              const labelShort = hp.label.replace('热泵', '');
              return (
                <span
                  key={hp.unitId}
                  className={`font-semibold ${
                    hp.status === 'fault'
                      ? 'text-[#DC2626]'
                      : hp.status === 'running'
                        ? 'text-[#15803D]'
                        : 'text-[#86868B]'
                  }`}
                >
                  {labelShort}
                  {hp.status === 'fault' ? '故障' : hp.status === 'running' ? '开' : '关'}
                </span>
              );
            })}
          </div>
        </div>
      </button>

      {/* ==================== 层流净化机组（新风1–3 · 1–6#） ==================== */}
      {/* Sub-header with mode + BMS control-band legend */}
      <div className="flex items-center justify-between gap-2 mb-1 shrink-0">
        <div className="flex items-center gap-1.5 min-w-0">
          {!embedded && (
            <div className="w-6 h-6 rounded-[7px] bg-[#EFF6FF] text-[#0071E3] flex items-center justify-center shrink-0">
              <LaminarAirflowIcon className="w-3.5 h-3.5" />
            </div>
          )}
          <span
            className={`${
              embedded ? 'text-[12px]' : 'text-[14px]'
            } font-semibold text-[#1D1D1F] truncate`}
          >
            层流净化机组（新风1–3 · 1–6#）
          </span>
          <span
            className={`inline-flex items-center gap-0.5 text-[10.5px] font-semibold shrink-0 ${
              isHeatingMode ? 'text-[#C2410C]' : 'text-[#0369A1]'
            }`}
          >
            {isHeatingMode ? <Flame className="w-3 h-3" /> : <Snowflake className="w-3 h-3" />}
            {heatPumpTelemetry.modeLabel}
          </span>
        </div>

        <div className="flex items-center gap-2 text-[10px] shrink-0">
          {/* Pro BMS Control-Band Legend */}
          <div className="hidden xl:flex items-center gap-1.5 text-[#6E6E73]">
            <span className="inline-flex items-center gap-0.5">
              <span className="w-2 h-[2px] rounded-full bg-[#EA580C]" />温
            </span>
            <span className="inline-flex items-center gap-0.5">
              <span className="w-2 h-[2px] rounded-full bg-[#0284C7]" />湿
            </span>
            <span
              className="inline-flex items-center gap-0.5"
              title="绿色带为 ±0.8℃/±5% PID 稳态控制区，虚线为设定目标值；点击任意机组可查看24H双轴趋势"
            >
              <span className="w-2.5 h-2 rounded-[2px] bg-[#10B981]/20 border border-[#059669]/50" />
              控制带
            </span>
          </div>

          <div className="flex items-center gap-1.5 text-[10.5px] font-mono tabular-nums">
            <span className="text-[#48484A]">
              运行<strong className="text-[#15803D] ml-0.5">{stats.runningCount}</strong>/9
            </span>
            <span className="text-[#D1D1D6]">·</span>
            <span
              className={
                stats.overdueCount > 0
                  ? 'text-[#D70015] font-semibold'
                  : stats.filterAlertCount > 0
                    ? 'text-[#B45309] font-semibold'
                    : 'text-[#15803D] font-semibold'
              }
            >
              {stats.overdueCount > 0
                ? `超期${stats.overdueCount}`
                : stats.filterAlertCount > 0
                  ? `临期${stats.filterAlertCount}`
                  : '滤网正常'}
            </span>
          </div>
        </div>
      </div>

      {/* Responsive 3x3 BMS Matrix — click any unit for full dual-axis 2H/24H trend modal */}
      <div className="grid grid-cols-3 grid-rows-3 gap-1.5 flex-1 min-h-0">
        {units.map((u) => {
          const isFault = u.runState === 'fault';
          const isStandby = u.runState === 'standby';
          const isOverdue = u.filterStatus === 'overdue';
          const isDueSoon = u.filterStatus === 'due_soon';
          const unitHeating = u.hvacMode === 'heating';

          const cardTone =
            isFault || isOverdue
              ? 'bg-[#FEF2F2]/90 border-[#FECACA] hover:border-[#F87171]'
              : isDueSoon || u.tempWarn || u.humWarn
                ? 'bg-[#FFFBEB]/90 border-[#FDE68A] hover:border-[#FBBF24]'
                : u.role === 'fresh_air'
                  ? 'bg-[#F0F7FF]/85 border-[#CFE3FF] hover:border-[#93C5FD]'
                  : 'bg-[#F5F5F7]/80 border-[#E5E5EA] hover:border-[#CBD5E1]';

          const runLabel = isFault ? '故障' : isStandby ? '待机' : '运行';
          const runTextClass = isFault
            ? 'text-[#D70015]'
            : isStandby
              ? 'text-[#86868B]'
              : 'text-[#15803D]';
          const modeLabel = unitHeating ? '制热' : '制冷';
          const modeTextClass = unitHeating ? 'text-[#C2410C]' : 'text-[#0369A1]';

          return (
            <button
              key={u.slotId}
              type="button"
              onClick={() => setInspectSlotId(u.slotId)}
              className={`text-left rounded-[10px] border px-2 py-1 flex flex-col justify-between gap-0.5 min-w-0 min-h-0 transition-colors cursor-pointer ${cardTone}`}
              title={`点击查看「${u.label}」2H/24H 双轴温湿度趋势分析 · 模式：${modeLabel} · 当前 ${u.temp.toFixed(1)}℃/${u.humidity}%`}
            >
              {/* Line 1: Unit Label + Heating/Cooling Mode + Run/Stop State */}
              <div className="flex items-center justify-between gap-1 shrink-0 w-full">
                <span className="text-[11px] font-semibold text-[#1D1D1F] truncate">
                  {u.label}
                </span>
                <div className="flex items-center gap-1 shrink-0 text-[9.5px] font-semibold">
                  {!isStandby && !isFault && (
                    <span className={modeTextClass}>{modeLabel}</span>
                  )}
                  <span className={runTextClass}>●{runLabel}</span>
                </div>
              </div>

              {/* Line 2: Live Temp & Humidity Readouts vs Setpoints */}
              <div className="space-y-0.5 shrink-0 w-full">
                <div className="flex items-center justify-between gap-0.5 font-mono tabular-nums leading-tight">
                  <div className="flex items-center gap-1 min-w-0">
                    <span
                      className="w-1.5 h-1.5 rounded-full shrink-0"
                      style={{ backgroundColor: u.tempWarn ? '#DC2626' : '#EA580C' }}
                    />
                    <span
                      className={`text-[11px] font-semibold ${
                        u.tempWarn ? 'text-[#D70015]' : 'text-[#1D1D1F]'
                      }`}
                    >
                      {u.temp.toFixed(1)}℃
                    </span>
                    <span className="text-[9px] text-[#86868B]">/{u.setTemp.toFixed(1)}</span>
                  </div>
                  <span
                    className={`text-[8.5px] font-semibold px-1 rounded-[3px] leading-tight shrink-0 ${
                      u.tempWarn
                        ? 'bg-[#FEE2E2] text-[#D70015]'
                        : 'bg-[#DCFCE7] text-[#15803D]'
                    }`}
                  >
                    {formatTempDelta(u.tempDelta)}
                  </span>
                </div>

                <div className="flex items-center justify-between gap-0.5 font-mono tabular-nums leading-tight">
                  <div className="flex items-center gap-1 min-w-0">
                    <span
                      className="w-1.5 h-1.5 rounded-full shrink-0"
                      style={{ backgroundColor: u.humWarn ? '#D97706' : '#0284C7' }}
                    />
                    <span
                      className={`text-[11px] font-semibold ${
                        u.humWarn ? 'text-[#B45309]' : 'text-[#3A3A3C]'
                      }`}
                    >
                      {u.humidity}%
                    </span>
                    <span className="text-[9px] text-[#86868B]">/{u.setHumidity}%</span>
                  </div>
                  <span
                    className={`text-[8.5px] font-semibold px-1 rounded-[3px] leading-tight shrink-0 ${
                      u.humWarn
                        ? 'bg-[#FEF3C7] text-[#B45309]'
                        : 'bg-[#DCFCE7] text-[#15803D]'
                    }`}
                  >
                    {formatHumDelta(u.humDelta)}
                  </span>
                </div>
              </div>

              {/* Line 3: Pro BMS Control-Band Trend Chart + 2H Min-Max Range */}
              <InlineBmsTrendChart unit={u} />

              {/* Line 4: Filter Expiry & Cleaning Status */}
              <div
                className={`text-[9px] font-medium truncate pt-0.5 border-t border-black/[0.06] shrink-0 w-full ${
                  isOverdue
                    ? 'text-[#D70015] font-semibold'
                    : isDueSoon
                      ? 'text-[#B45309] font-semibold'
                      : 'text-[#6E6E73]'
                }`}
              >
                {u.filterText}
              </div>
            </button>
          );
        })}
      </div>

      {/* Interactive Dual-Axis Pro BMS Trend Modal */}
      {inspectSlotId && (
        <LaminarUnitTrendModal
          units={units}
          selectedSlotId={inspectSlotId}
          heatPump={heatPumpTelemetry}
          onSelectSlot={setInspectSlotId}
          onClose={() => setInspectSlotId(null)}
        />
      )}

      {/* Interactive 5F Rooftop Heat Pump Detail & Control Modal */}
      {inspectHeatPump && (
        <HeatPumpDetailModal
          telemetry={heatPumpTelemetry}
          onChangeMode={handleChangeMode}
          onToggleUnitPower={handleToggleUnitPower}
          onClose={() => setInspectHeatPump(false)}
        />
      )}
    </>
  );

  if (embedded) {
    return <div className="flex-1 min-h-0 flex flex-col">{content}</div>;
  }

  return (
    <div className="bg-white border border-[#E2E8F0] rounded-[16px] px-3.5 py-2.5 shrink-0 flex flex-col overflow-hidden">
      {content}
    </div>
  );
};

export default LaminarRoomMonitorPanel;
