import React, { useEffect, useRef, useState } from 'react';
import { MedicalEquipment } from '../../types';
import { BiomedicalEngineerProfile, EngineeringWorkOrder } from '../../types/dispatchTypes';
import { BatchFleetAnalysisResult } from '../../utils/aiDimensionEngine';
import {
  WallboardSettings,
  WallboardThemeTokens,
} from '../../utils/wallboardSettingsStore';
import { EmergencyReserveSnapshot } from '../../utils/emergencyReserveData';
import { AdverseEventMetrics, AdverseEventRecord } from '../../types/adverseEventTypes';
import { SuspectedAdverseEventSignal } from '../../utils/aiAdverseEventSensor';

// ==================== SHARED 1:1 RESOLUTION-INVARIANT SVG BOX OBSERVER ====================

export function useMeasuredSvgBox(defaultW: number, defaultH: number) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [box, setBox] = useState<{ width: number; height: number }>({
    width: defaultW,
    height: defaultH,
  });

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const update = (w: number, h: number) => {
      if (w > 20 && h > 20) {
        setBox((prev) =>
          Math.abs(prev.width - w) > 1.5 || Math.abs(prev.height - h) > 1.5
            ? { width: w, height: h }
            : prev
        );
      }
    };

    update(el.clientWidth, el.clientHeight);

    if (typeof ResizeObserver !== 'undefined') {
      const ro = new ResizeObserver((entries) => {
        const rect = entries[0]?.contentRect;
        if (rect) update(rect.width, rect.height);
      });
      ro.observe(el);
      return () => ro.disconnect();
    }
    return undefined;
  }, []);

  return { containerRef, box };
}

// ==================== SHARED PERSPECTIVE DATA CONTRACT ====================

export interface WallboardPerspectiveSharedProps {
  equipmentList: MedicalEquipment[];
  workOrders: EngineeringWorkOrder[];
  activeWorkOrders: EngineeringWorkOrder[];
  p1ActiveOrders: EngineeringWorkOrder[];
  engineers: BiomedicalEngineerProfile[];
  aiFleetAnalysis: BatchFleetAnalysisResult;
  emergencySnapshot: EmergencyReserveSnapshot;
  adverseEvents: AdverseEventRecord[];
  adverseMetrics: AdverseEventMetrics;
  suspectedMdrSignals: SuspectedAdverseEventSignal[];
  fleetMetrics: {
    totalCount: number;
    normalCount: number;
    faultCount: number;
    maintCount: number;
    intactRateNum: number;
    totalValueWan: number;
    lifeSupportTotal: number;
    lifeSupportNormal: number;
    lifeSupportFault: number;
    lifeSupportRateNum: number;
    emergencyAvailable: number;
    emergencyTotal: number;
    emergencyRateNum: number;
    closedCount: number;
    totalOrders: number;
    closureRateNum: number;
  };
  regulatorySnapshot: {
    laminarTotal: number;
    laminarAlertCount: number;
    specialTotal: number;
    specialWarningCount: number;
    specialInspectRateNum: number;
    radiationTotal: number;
    radiationWarningCount: number;
    radiationInspectRateNum: number;
    regulatedTotal: number;
    regulatedOverdue: number;
    mandatoryInspectRateNum: number;
    complianceScore: number;
  };
  gasStationInfo: {
    isNightShift: boolean;
    primaryDutyName: string;
    primaryCert: string;
    primaryExt: string;
    backupDutyName: string;
    assetCount: number;
    accessoryTotal: number;
    overdueAccessories: number;
    hasFault: boolean;
    gasSafetyScore: number;
  };
  hyperbaricAirAlarmLevel: 'normal' | 'warning' | 'alarm';
  repairDuty: {
    onDutyCount: number;
    primaryEngineer?: BiomedicalEngineerProfile;
    backupEngineer?: BiomedicalEngineerProfile;
    workingList: Array<{
      id: string;
      name: string;
      group: string;
      shiftLabel: string;
      shortExt: string;
    }>;
  };
  wallboardSettings: WallboardSettings;
  activeTheme: WallboardThemeTokens;
  cardSurfaceShadow: string;
  kpiMetricSizeClass: string;
  topBandHeightPx: number;
  now: Date;
}

// ==================== SHARED PRECISION 1:1 SVG CHART PRIMITIVES ====================

export interface TrendBarLineDatum {
  label: string;
  barValue: number;
  lineValue: number;
  secondaryBarValue?: number;
}

export const WallboardDualBarLineChart: React.FC<{
  data: TrendBarLineDatum[];
  barColor?: string;
  secondaryBarColor?: string;
  lineColor?: string;
  barUnit?: string;
  lineUnit?: string;
  barLegend: string;
  secondaryBarLegend?: string;
  lineLegend: string;
  ariaLabel: string;
}> = ({
  data,
  barColor = '#0071E3',
  secondaryBarColor = '#16A34A',
  lineColor = '#D97706',
  barUnit = '',
  lineUnit = '',
  ariaLabel,
}) => {
  const { containerRef, box } = useMeasuredSvgBox(640, 210);
  const width = Math.max(360, Math.round(box.width));
  const height = Math.max(150, Math.round(box.height));
  const padL = 36;
  const padR = 40;
  const padT = 22;
  const padB = 26;
  const plotW = width - padL - padR;
  const plotH = height - padT - padB;

  const hasSecondBar = data.some((d) => typeof d.secondaryBarValue === 'number');
  const maxBar = Math.max(
    4,
    ...data.flatMap((d) => [d.barValue, d.secondaryBarValue ?? 0])
  );
  const yBarMax = Math.ceil(maxBar * 1.18);

  const maxLine = Math.max(1, ...data.map((d) => d.lineValue));
  const yLineMax = Math.ceil(maxLine * 1.2 * 10) / 10;

  const slotW = plotW / Math.max(1, data.length);
  const barW = hasSecondBar
    ? Math.max(8, Math.min(18, slotW * 0.3))
    : Math.max(12, Math.min(26, slotW * 0.44));

  const yBar = (v: number) => padT + plotH - (Math.max(0, v) / yBarMax) * plotH;
  const yLine = (v: number) => padT + plotH - (Math.max(0, v) / yLineMax) * plotH;

  const linePts = data.map((d, i) => ({
    x: padL + slotW * (i + 0.5),
    y: yLine(d.lineValue),
    val: d.lineValue,
  }));

  const linePath = linePts
    .map((p, i) => {
      if (i === 0) return `M ${p.x.toFixed(1)} ${p.y.toFixed(1)}`;
      const prev = linePts[i - 1];
      const dx = (p.x - prev.x) * 0.36;
      return `C ${(prev.x + dx).toFixed(1)} ${prev.y.toFixed(1)}, ${(p.x - dx).toFixed(1)} ${p.y.toFixed(1)}, ${p.x.toFixed(1)} ${p.y.toFixed(1)}`;
    })
    .join(' ');

  const areaPath =
    linePts.length > 1
      ? `${linePath} L ${linePts[linePts.length - 1].x.toFixed(1)} ${(padT + plotH).toFixed(1)} L ${linePts[0].x.toFixed(1)} ${(padT + plotH).toFixed(1)} Z`
      : '';

  return (
    <div ref={containerRef} className="w-full h-full min-h-0">
      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="w-full h-full block"
        preserveAspectRatio="xMidYMid meet"
        role="img"
        aria-label={ariaLabel}
      >
        {[0, 0.33, 0.67, 1].map((r, idx) => {
          const y = padT + plotH * r;
          const leftVal = Math.round(yBarMax * (1 - r));
          const rightValRaw = yLineMax * (1 - r);
          const rightVal = rightValRaw >= 10 ? Math.round(rightValRaw) : Number(rightValRaw.toFixed(1));
          return (
            <g key={idx}>
              <line
                x1={padL}
                y1={y}
                x2={width - padR}
                y2={y}
                stroke="#E2E8F0"
                strokeWidth={r === 1 ? '1.1' : '0.85'}
                strokeDasharray={r === 1 ? undefined : '3 3'}
              />
              <text
                x={padL - 7}
                y={y + 4}
                textAnchor="end"
                fill="#64748B"
                fontSize="11"
                fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
              >
                {leftVal}
                {barUnit}
              </text>
              <text
                x={width - padR + 7}
                y={y + 4}
                textAnchor="start"
                fill="#B45309"
                fontSize="11"
                fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
              >
                {rightVal}
                {lineUnit}
              </text>
            </g>
          );
        })}

        {areaPath && (
          <path d={areaPath} fill={lineColor} fillOpacity="0.06" />
        )}

        {data.map((d, i) => {
          const cx = padL + slotW * (i + 0.5);
          const h1 = d.barValue > 0 ? Math.max(4, padT + plotH - yBar(d.barValue)) : 0;
          const y1 = padT + plotH - h1;
          const h2 =
            hasSecondBar && (d.secondaryBarValue ?? 0) > 0
              ? Math.max(4, padT + plotH - yBar(d.secondaryBarValue ?? 0))
              : 0;
          const y2 = padT + plotH - h2;

          return (
            <g key={`${d.label}-${i}`}>
              <title>{`${d.label}：${d.barValue}${barUnit}${hasSecondBar ? ` / ${d.secondaryBarValue ?? 0}${barUnit}` : ''} · ${d.lineValue}${lineUnit}`}</title>
              {hasSecondBar ? (
                <>
                  <rect
                    x={cx - barW - 1.5}
                    y={y1}
                    width={barW}
                    height={h1}
                    rx="3"
                    fill={barColor}
                    fillOpacity="0.82"
                  />
                  <rect
                    x={cx + 1.5}
                    y={y2}
                    width={barW}
                    height={h2}
                    rx="3"
                    fill={secondaryBarColor}
                    fillOpacity="0.9"
                  />
                </>
              ) : (
                <rect
                  x={cx - barW / 2}
                  y={y1}
                  width={barW}
                  height={h1}
                  rx="3.5"
                  fill={barColor}
                  fillOpacity="0.82"
                />
              )}
              <text
                x={cx}
                y={height - 6}
                textAnchor="middle"
                fill="#475569"
                fontSize="11"
                fontWeight="500"
                fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
              >
                {d.label}
              </text>
            </g>
          );
        })}

        {linePath && (
          <path
            d={linePath}
            fill="none"
            stroke={lineColor}
            strokeWidth="2.2"
            strokeLinecap="round"
          />
        )}
        {linePts.map((pt, i) => (
          <g key={`pt-${i}`}>
            <circle cx={pt.x} cy={pt.y} r="3.4" fill="#FFFFFF" stroke={lineColor} strokeWidth="2" />
            {(data.length <= 7 || i % 2 === 0 || i === linePts.length - 1) && (
              <text
                x={pt.x}
                y={Math.max(13, pt.y - 7)}
                textAnchor="middle"
                fill="#92400E"
                fontSize="10.5"
                fontWeight="700"
                fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
                style={{
                  paintOrder: 'stroke',
                  stroke: '#FFFFFF',
                  strokeWidth: 3.5,
                  strokeLinejoin: 'round',
                }}
              >
                {pt.val}
              </text>
            )}
          </g>
        ))}
      </svg>
    </div>
  );
};

export interface CostScatterPoint {
  id: string;
  name: string;
  department: string;
  ageYears: number;
  costRatio: number; // % of purchase price
  purchasePriceWan: number;
  riskLevel: 'safe' | 'warning' | 'danger';
}

export const WallboardCostScatterChart: React.FC<{
  points: CostScatterPoint[];
  accentColor: string;
}> = ({ points, accentColor }) => {
  const { containerRef, box } = useMeasuredSvgBox(640, 230);
  const width = Math.max(360, Math.round(box.width));
  const height = Math.max(165, Math.round(box.height));
  const padL = 42;
  const padR = 18;
  const padT = 22;
  const padB = 28;
  const plotW = width - padL - padR;
  const plotH = height - padT - padB;

  const maxAge = Math.max(12, Math.ceil(Math.max(...points.map((p) => p.ageYears), 10) + 1));
  const maxRatio = Math.max(45, Math.ceil(Math.max(...points.map((p) => p.costRatio), 35) / 10) * 10);

  const xAt = (age: number) => padL + (Math.min(maxAge, Math.max(0, age)) / maxAge) * plotW;
  const yAt = (ratio: number) =>
    padT + plotH - (Math.min(maxRatio, Math.max(0, ratio)) / maxRatio) * plotH;

  const stopLossY = yAt(30);
  const ageWarningX = xAt(8);

  return (
    <div ref={containerRef} className="w-full h-full min-h-0">
      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="w-full h-full block"
        preserveAspectRatio="xMidYMid meet"
        role="img"
        aria-label="单机役龄与维保原值比30%止损红线散点图"
      >
        {/* High-risk quadrant highlight (Age >= 8y & Cost >= 30%) */}
        <rect
          x={ageWarningX}
          y={padT}
          width={Math.max(0, width - padR - ageWarningX)}
          height={Math.max(0, stopLossY - padT)}
          fill="#FEF2F2"
          fillOpacity="0.82"
        />
        {/* Safe zone subtle tint */}
        <rect
          x={padL}
          y={stopLossY}
          width={Math.max(0, ageWarningX - padL)}
          height={Math.max(0, padT + plotH - stopLossY)}
          fill="#F8FAFC"
          fillOpacity="0.6"
        />

        {/* Horizontal gridlines */}
        {[0, 10, 20, 30, maxRatio].map((val) => {
          const y = yAt(val);
          const isStopLoss = val === 30;
          return (
            <g key={`y-${val}`}>
              <line
                x1={padL}
                y1={y}
                x2={width - padR}
                y2={y}
                stroke={isStopLoss ? '#DC2626' : '#E2E8F0'}
                strokeWidth={isStopLoss ? '1.5' : '0.85'}
                strokeDasharray={isStopLoss ? '5 3' : val === 0 ? undefined : '2.5 3'}
              />
              <text
                x={padL - 7}
                y={y + 4}
                textAnchor="end"
                fill={isStopLoss ? '#DC2626' : '#64748B'}
                fontSize="11"
                fontWeight={isStopLoss ? '700' : '500'}
                fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
              >
                {val}%
              </text>
            </g>
          );
        })}

        {/* Vertical 8-year lifecycle line */}
        <line
          x1={ageWarningX}
          y1={padT}
          x2={ageWarningX}
          y2={padT + plotH}
          stroke="#D97706"
          strokeOpacity="0.7"
          strokeWidth="1.2"
          strokeDasharray="4 3"
        />
        <text
          x={ageWarningX + 6}
          y={padT + 13}
          textAnchor="start"
          fill="#B45309"
          fontSize="11"
          fontWeight="600"
        >
          8年役龄线 · 右上象限建议止损更新
        </text>
        <text
          x={padL + 6}
          y={Math.max(padT + 13, stopLossY - 6)}
          textAnchor="start"
          fill="#DC2626"
          fontSize="11"
          fontWeight="700"
        >
          30% 单机累计维保止损红线
        </text>

        {/* X axis ticks */}
        {[0, 2, 4, 6, 8, 10, maxAge]
          .filter((v, idx, arr) => v <= maxAge && arr.indexOf(v) === idx)
          .map((age) => (
            <text
              key={`x-${age}`}
              x={xAt(age)}
              y={height - 7}
              textAnchor="middle"
              fill="#475569"
              fontSize="11"
              fontWeight="500"
              fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
            >
              {age}年
            </text>
          ))}

        {/* Equipment bubbles */}
        {points.map((pt) => {
          const cx = xAt(pt.ageYears);
          const cy = yAt(pt.costRatio);
          const r = Math.max(4.5, Math.min(11.5, 4.5 + Math.sqrt(Math.max(1, pt.purchasePriceWan)) * 0.5));
          const fill =
            pt.riskLevel === 'danger'
              ? '#DC2626'
              : pt.riskLevel === 'warning'
                ? '#D97706'
                : accentColor;
          return (
            <g key={pt.id}>
              <title>{`${pt.department} · ${pt.name}｜原值 ${pt.purchasePriceWan.toFixed(1)}万｜役龄 ${pt.ageYears.toFixed(1)}年｜维保比 ${pt.costRatio}%`}</title>
              <circle
                cx={cx}
                cy={cy}
                r={r}
                fill={fill}
                fillOpacity={pt.riskLevel === 'danger' ? '0.82' : '0.58'}
                stroke="#FFFFFF"
                strokeWidth="1.4"
              />
            </g>
          );
        })}
      </svg>
    </div>
  );
};

export interface DonutSegment {
  label: string;
  value: number;
  subText?: string;
  color: string;
}

export const WallboardDonutChart: React.FC<{
  segments: DonutSegment[];
  centerValue: string;
  centerLabel: string;
  size?: number;
  unit?: string;
}> = ({ segments, centerValue, centerLabel, size = 122, unit = '' }) => {
  const total = Math.max(
    1,
    segments.reduce((s, seg) => s + Math.max(0, seg.value), 0)
  );
  const r = 42;
  const strokeW = 13;
  const c = 2 * Math.PI * r;
  let offsetAcc = 0;

  return (
    <div className="flex items-center gap-4 min-w-0 w-full h-full">
      <div
        className="relative shrink-0 flex items-center justify-center"
        style={{ width: `${size}px`, height: `${size}px` }}
      >
        <svg viewBox="0 0 110 110" className="w-full h-full -rotate-90" aria-hidden="true">
          <circle cx="55" cy="55" r={r} fill="none" stroke="#F1F5F9" strokeWidth={strokeW} />
          {segments.map((seg) => {
            const pct = Math.max(0, seg.value) / total;
            const segLen = pct * c;
            const dashOffset = -offsetAcc;
            offsetAcc += segLen;
            if (segLen <= 0.5) return null;
            return (
              <circle
                key={seg.label}
                cx="55"
                cy="55"
                r={r}
                fill="none"
                stroke={seg.color}
                strokeWidth={strokeW}
                strokeDasharray={`${Math.max(1.5, segLen - 1.5).toFixed(1)} ${c.toFixed(1)}`}
                strokeDashoffset={dashOffset.toFixed(1)}
              />
            );
          })}
        </svg>
        <div className="absolute inset-0 flex flex-col items-center justify-center text-center px-2">
          <span className="text-[18px] font-bold font-mono tabular-nums text-[#0F172A] leading-none">
            {centerValue}
          </span>
          <span className="text-[10.5px] text-[#64748B] mt-1 leading-none truncate max-w-[74px]">
            {centerLabel}
          </span>
        </div>
      </div>

      <div className="flex-1 min-w-0 flex flex-col justify-center gap-2">
        {segments.map((seg) => {
          const pct = Math.round((Math.max(0, seg.value) / total) * 100);
          return (
            <div key={seg.label} className="flex items-center justify-between gap-2 text-[12px] min-w-0">
              <div className="flex items-center gap-2 min-w-0">
                <span
                  className="w-2.5 h-2.5 rounded-[3px] shrink-0"
                  style={{ backgroundColor: seg.color }}
                />
                <span className="text-[#334155] font-medium truncate">{seg.label}</span>
              </div>
              <div className="flex items-baseline gap-2 shrink-0 font-mono tabular-nums">
                <span className="font-bold text-[#0F172A]">
                  {seg.value}
                  {unit}
                </span>
                <span className="text-[11px] text-[#64748B] w-[36px] text-right">
                  {seg.subText || `${pct}%`}
                </span>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};

export const WallboardMiniRing: React.FC<{
  percent: number;
  label: string;
  subLabel: string;
  color: string;
  size?: number;
  targetText?: string;
}> = ({ percent, label, subLabel, color, size = 76, targetText }) => {
  const clamped = Math.max(0, Math.min(100, percent));
  const r = 27;
  const c = 2 * Math.PI * r;
  const dash = (clamped / 100) * c;

  return (
    <div className="flex flex-col items-center justify-center text-center min-w-0 py-1 px-1.5 rounded-[10px] bg-[#F8FAFC] border border-[#E2E8F0]/80">
      <div
        className="relative flex items-center justify-center shrink-0"
        style={{ width: `${size}px`, height: `${size}px` }}
      >
        <svg viewBox="0 0 68 68" className="w-full h-full -rotate-90" aria-hidden="true">
          <circle cx="34" cy="34" r={r} fill="none" stroke="#E2E8F0" strokeWidth="5.5" />
          <circle
            cx="34"
            cy="34"
            r={r}
            fill="none"
            stroke={color}
            strokeWidth="5.5"
            strokeLinecap="round"
            strokeDasharray={`${dash.toFixed(1)} ${c.toFixed(1)}`}
          />
        </svg>
        <span
          className="absolute text-[14.5px] font-bold font-mono tabular-nums leading-none"
          style={{ color }}
        >
          {clamped.toFixed(0)}%
        </span>
      </div>
      <div className="text-[12px] font-semibold text-[#0F172A] truncate mt-1.5 w-full">{label}</div>
      <div className="text-[11px] text-[#64748B] font-mono tabular-nums truncate w-full mt-0.5">
        {subLabel}
      </div>
      {targetText && (
        <div className="text-[10px] font-mono text-[#475569] mt-0.5 truncate w-full">
          {targetText}
        </div>
      )}
    </div>
  );
};
