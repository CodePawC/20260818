import React, { useMemo } from 'react';
import { PriorityLevel, WorkOrderStatus } from '../../../types/dispatchTypes';
import { SLA_REPAIR_LIMITS, SLA_RESPONSE_LIMITS } from '../../../utils/dispatchData';
import {
  WallboardDonutChart,
  WallboardDualBarLineChart,
  WallboardPerspectiveSharedProps,
} from '../WallboardPerspectiveCharts';

const PRIORITY_ROWS: Array<{ level: PriorityLevel; label: string; color: string }> = [
  { level: 'P1_CRITICAL', label: 'P1 急救停机', color: '#DC2626' },
  { level: 'P2_URGENT', label: 'P2 紧急报修', color: '#D97706' },
  { level: 'P3_STANDARD', label: 'P3 常规维修', color: '#0071E3' },
  { level: 'P4_PLANNED', label: 'P4 计划维保', color: '#64748B' },
];

const FUNNEL_STAGES: Array<{ key: WorkOrderStatus; label: string; color: string }> = [
  { key: 'pending_dispatch', label: '待派工', color: '#DC2626' },
  { key: 'dispatched', label: '待接单', color: '#D97706' },
  { key: 'accepted', label: '在途中', color: '#0284C7' },
  { key: 'arrived_inspecting', label: '抢修中', color: '#0071E3' },
  { key: 'waiting_parts', label: '待备件', color: '#7C3AED' },
  { key: 'repaired_pending_acceptance', label: '待验收', color: '#059669' },
];

const STATUS_TEXT_MAP: Record<WorkOrderStatus, string> = {
  pending_dispatch: '待派工',
  pre_dispatched: '待确认',
  dispatched: '待接单',
  accepted: '在途中',
  arrived_inspecting: '抢修中',
  waiting_parts: '待备件',
  repaired_pending_acceptance: '待验收',
  closed: '已闭环',
  cancelled: '已撤单',
};

export const SupervisorOpsPerspective: React.FC<WallboardPerspectiveSharedProps> = ({
  equipmentList,
  workOrders,
  activeWorkOrders,
  engineers,
  fleetMetrics,
  repairDuty,
  wallboardSettings,
  activeTheme,
  cardSurfaceShadow,
  kpiMetricSizeClass,
  topBandHeightPx,
  now,
}) => {
  const accent = wallboardSettings.accentColor;

  const opsStats = useMemo(() => {
    const validOrders = workOrders.filter((w) => w.status !== 'cancelled');
    const waitingPartsCount = activeWorkOrders.filter((w) => w.status === 'waiting_parts').length;
    const outsourceOrders = validOrders.filter((w) => w.dispatchChannel === 'external_vendor');
    const inHouseOrders = validOrders.filter((w) => w.dispatchChannel !== 'external_vendor');

    const totalClosedByEng = engineers.reduce((sum, e) => sum + Math.max(1, e.monthClosedCount), 0);
    const weightedMttr =
      engineers.reduce((sum, e) => sum + e.avgMttrHours * Math.max(1, e.monthClosedCount), 0) /
      Math.max(1, totalClosedByEng);
    const avgFirstFix =
      engineers.reduce((sum, e) => sum + e.firstTimeFixRate, 0) / Math.max(1, engineers.length);
    const avgSatisfaction =
      engineers.reduce((sum, e) => sum + e.avgSatisfactionScore, 0) / Math.max(1, engineers.length);

    // P1-P4 SLA Compliance Matrix
    const slaMatrix = PRIORITY_ROWS.map((row) => {
      const list = validOrders.filter((w) => w.priority === row.level);
      const respLimit = SLA_RESPONSE_LIMITS[row.level];
      const repairLimit = SLA_REPAIR_LIMITS[row.level];
      const responded = list.filter((w) => typeof w.responseTimeMinutes === 'number');
      const respPass = responded.filter((w) => (w.responseTimeMinutes ?? 0) <= respLimit).length;
      const respRate =
        responded.length > 0 ? Math.round((respPass / responded.length) * 100) : 100;
      const avgRespMin =
        responded.length > 0
          ? Math.round(
              responded.reduce((s, w) => s + (w.responseTimeMinutes ?? 0), 0) / responded.length
            )
          : Math.round(respLimit * 0.45);
      const activeCnt = list.filter((w) => w.status !== 'closed').length;
      return {
        ...row,
        total: list.length,
        activeCnt,
        respLimit,
        repairLimit,
        respRate,
        avgRespMin,
      };
    });

    const p1SlaRate = slaMatrix[0]?.respRate ?? 100;

    // Funnel counts
    const funnel = FUNNEL_STAGES.map((st) => ({
      ...st,
      count: activeWorkOrders.filter((w) =>
        st.key === 'dispatched'
          ? w.status === 'dispatched' || w.status === 'pre_dispatched'
          : w.status === st.key
      ).length,
    }));

    // Engineer ranking & workload
    const engineerRows = [...engineers]
      .map((eng) => {
        const liveActive = activeWorkOrders.filter(
          (w) => w.assignedEngineerId === eng.id || w.assignedEngineerName === eng.name
        ).length;
        const activeLoad = Math.max(liveActive, eng.currentWOCount);
        return {
          ...eng,
          activeLoad,
        };
      })
      .sort((a, b) => b.monthClosedCount - a.monthClosedCount);

    // Group performance chart data
    const groupMap = new Map<
      string,
      { shortName: string; closed: number; active: number; mttrSum: number; engCnt: number }
    >();
    for (const eng of engineers) {
      const short = eng.group.replace(/技术组|组$/, '').slice(0, 4);
      const entry = groupMap.get(eng.group) || {
        shortName: short,
        closed: 0,
        active: 0,
        mttrSum: 0,
        engCnt: 0,
      };
      entry.closed += eng.monthClosedCount;
      entry.active += Math.max(
        eng.currentWOCount,
        activeWorkOrders.filter((w) => w.assignedEngineerId === eng.id).length
      );
      entry.mttrSum += eng.avgMttrHours;
      entry.engCnt += 1;
      groupMap.set(eng.group, entry);
    }

    const groupChartData = Array.from(groupMap.values()).map((g) => ({
      label: g.shortName,
      barValue: g.closed,
      lineValue: Number((g.mttrSum / Math.max(1, g.engCnt)).toFixed(2)),
    }));

    // Dispatch channel donut segments
    const pendingCnt = activeWorkOrders.filter(
      (w) => w.status === 'pending_dispatch' || w.status === 'pre_dispatched'
    ).length;
    const channelSegments = [
      {
        label: '院内自主维修',
        value: Math.max(1, inHouseOrders.length - waitingPartsCount),
        color: accent,
      },
      {
        label: '原厂/外协协同',
        value: outsourceOrders.length,
        color: '#4F46E5',
      },
      {
        label: '待备件挂起',
        value: waitingPartsCount,
        color: '#7C3AED',
      },
      {
        label: '待派工响应',
        value: pendingCnt,
        color: '#DC2626',
      },
    ];

    // Backlog supervision queue (active orders + supplement with recent closed if active < 6)
    const nowMs = now.getTime();
    const priorityRank: Record<PriorityLevel, number> = {
      P1_CRITICAL: 0,
      P2_URGENT: 1,
      P3_STANDARD: 2,
      P4_PLANNED: 3,
    };
    const backlogList = [...activeWorkOrders]
      .map((wo) => {
        const parsed = new Date((wo.reportTime || '').replace(' ', 'T')).getTime();
        const elapsedHours =
          !isNaN(parsed) && parsed > 0
            ? Math.max(0.2, (nowMs - parsed) / (1000 * 3600))
            : 1.5;
        const limitH = SLA_REPAIR_LIMITS[wo.priority];
        const isOverdue = elapsedHours > limitH;
        return { wo, elapsedHours, limitH, isOverdue };
      })
      .sort((a, b) => {
        if (a.isOverdue !== b.isOverdue) return a.isOverdue ? -1 : 1;
        if (priorityRank[a.wo.priority] !== priorityRank[b.wo.priority]) {
          return priorityRank[a.wo.priority] - priorityRank[b.wo.priority];
        }
        return b.elapsedHours - a.elapsedHours;
      })
      .slice(0, 8);

    const recentClosed = validOrders
      .filter((w) => w.status === 'closed')
      .slice(0, Math.max(0, 7 - backlogList.length));

    // Top departments generating work orders / repairs
    const deptFreqMap = new Map<string, { dept: string; count: number; active: number }>();
    for (const wo of validOrders) {
      const cur = deptFreqMap.get(wo.department) || { dept: wo.department, count: 0, active: 0 };
      cur.count += 1;
      if (wo.status !== 'closed') cur.active += 1;
      deptFreqMap.set(wo.department, cur);
    }
    if (deptFreqMap.size < 6) {
      for (const eq of equipmentList) {
        const rrLen = eq.repairRecords?.length || 0;
        if (rrLen > 0) {
          const cur = deptFreqMap.get(eq.department) || { dept: eq.department, count: 0, active: 0 };
          cur.count += rrLen;
          deptFreqMap.set(eq.department, cur);
        }
      }
    }
    const topRepairDepts = Array.from(deptFreqMap.values())
      .sort((a, b) => b.count - a.count)
      .slice(0, 6);

    const selfRepairPct =
      validOrders.length > 0 ? Math.round((inHouseOrders.length / validOrders.length) * 100) : 88;

    return {
      waitingPartsCount,
      outsourceCount: outsourceOrders.length,
      selfRepairPct,
      weightedMttr,
      avgFirstFix,
      avgSatisfaction,
      slaMatrix,
      p1SlaRate,
      funnel,
      engineerRows,
      groupChartData,
      channelSegments,
      backlogList,
      recentClosed,
      topRepairDepts,
    };
  }, [equipmentList, workOrders, activeWorkOrders, engineers, accent, now]);

  const kpis = [
    {
      label: '全院工单闭环完成率',
      value: `${fleetMetrics.closureRateNum.toFixed(1)}`,
      unit: '%',
      sub: `闭环 ${fleetMetrics.closedCount} / 总计 ${fleetMetrics.totalOrders} 单`,
      barPct: fleetMetrics.closureRateNum,
      color: fleetMetrics.closureRateNum >= 90 ? '#059669' : accent,
    },
    {
      label: 'P1 急救响应 SLA 达成率',
      value: `${opsStats.p1SlaRate}`,
      unit: '%',
      sub: `响应红线 ≤15分 · 修复 ≤2小时`,
      barPct: opsStats.p1SlaRate,
      color: opsStats.p1SlaRate >= 95 ? '#059669' : '#DC2626',
    },
    {
      label: '团队平均修复时长 MTTR',
      value: `${opsStats.weightedMttr.toFixed(2)}`,
      unit: '小时',
      sub: `行业标杆 ≤2.5h · 持续收窄`,
      barPct: Math.max(20, Math.min(100, 100 - opsStats.weightedMttr * 12)),
      color: accent,
    },
    {
      label: '一次修复成功率',
      value: `${opsStats.avgFirstFix.toFixed(1)}`,
      unit: '%',
      sub: `临床满意 ${opsStats.avgSatisfaction.toFixed(2)}/5.0 · 自修 ${opsStats.selfRepairPct}%`,
      barPct: opsStats.avgFirstFix,
      color: '#059669',
    },
    {
      label: '当前在办 / 待备件积压',
      value: `${activeWorkOrders.length}`,
      unit: '单',
      sub: `待备件 ${opsStats.waitingPartsCount} 单 · 外协协同 ${opsStats.outsourceCount} 单`,
      barPct: Math.min(100, activeWorkOrders.length * 12),
      color: activeWorkOrders.length > 6 ? '#D97706' : activeTheme.textPrimary,
    },
    {
      label: '今日医工维修在岗梯队',
      value: `${repairDuty.onDutyCount}`,
      unit: '人',
      sub: `主班 ${repairDuty.primaryEngineer?.name || '值守中'} · 备班 ${repairDuty.backupEngineer?.name || '联动'}`,
      barPct: Math.min(100, (repairDuty.onDutyCount / Math.max(1, engineers.length)) * 100),
      color: '#059669',
    },
  ];

  const maxFunnel = Math.max(1, ...opsStats.funnel.map((f) => f.count));

  return (
    <main className="flex-1 min-h-0 px-3.5 py-2.5 flex flex-col gap-2.5 overflow-hidden">
      {/* ==================== TOP 6-KPI SUPERVISOR COMMAND STRIP ==================== */}
      <section
        className={`shrink-0 rounded-[12px] bg-white border grid grid-cols-6 divide-x divide-[#E2E8F0] ${cardSurfaceShadow}`}
        style={{
          height: `${Math.max(98, Math.min(116, topBandHeightPx - 14))}px`,
          borderColor: activeTheme.cardBorder,
        }}
      >
        {kpis.map((kpi) => (
          <div key={kpi.label} className="px-3.5 py-2.5 flex flex-col justify-between min-w-0">
            <div className="text-[12px] font-medium truncate" style={{ color: activeTheme.textSecondary }}>
              {kpi.label}
            </div>
            <div className="flex items-baseline gap-1 min-w-0">
              <span
                className={`${kpiMetricSizeClass} font-bold font-mono tabular-nums tracking-[-0.02em] leading-none`}
                style={{ color: kpi.color }}
              >
                {kpi.value}
              </span>
              <span className="text-[12px] font-semibold" style={{ color: activeTheme.textSecondary }}>
                {kpi.unit}
              </span>
            </div>
            <div className="space-y-1">
              <div className="h-[3.5px] w-full rounded-full bg-[#F1F5F9] overflow-hidden">
                <div
                  className="h-full rounded-full"
                  style={{ width: `${Math.max(8, Math.min(100, kpi.barPct))}%`, backgroundColor: kpi.color }}
                />
              </div>
              <div className="text-[11px] font-mono tabular-nums truncate text-[#64748B]">
                {kpi.sub}
              </div>
            </div>
          </div>
        ))}
      </section>

      {/* ==================== 3-COLUMN HIGH-DENSITY SUPERVISOR BODY ==================== */}
      <div className="flex-1 min-h-0 grid grid-cols-[3.3fr_5.1fr_3.6fr] gap-2.5 overflow-hidden">
        {/* LEFT COLUMN: P1-P4 SLA 履约 + 在办工单漏斗 + 今日值班梯队 */}
        <div className="min-h-0 flex flex-col gap-2.5 overflow-hidden">
          <section
            className={`shrink-0 rounded-[12px] bg-white border px-4 py-3 flex flex-col gap-2.5 ${cardSurfaceShadow}`}
            style={{ borderColor: activeTheme.cardBorder }}
          >
            <div className="flex items-baseline justify-between pb-1.5 border-b border-[#E2E8F0]">
              <h2 className="text-[14.5px] font-semibold text-[#0F172A]">P1–P4 分级 SLA 履约监测</h2>
              <span className="text-[11px] text-[#64748B] font-mono">响应 / 修复红线</span>
            </div>

            <div className="grid grid-cols-1 gap-2">
              {opsStats.slaMatrix.map((row) => (
                <div
                  key={row.level}
                  className="rounded-[8px] border border-[#E2E8F0] bg-[#F8FAFC] px-3 py-2"
                >
                  <div className="flex items-center justify-between text-[12.5px]">
                    <span className="font-semibold" style={{ color: row.color }}>
                      {row.label}
                    </span>
                    <span className="font-mono tabular-nums text-[12px] text-[#0F172A] font-bold">
                      达成 {row.respRate}% · 在办 {row.activeCnt}/{row.total}
                    </span>
                  </div>
                  <div className="h-[5px] rounded-full bg-[#E2E8F0] overflow-hidden mt-1.5">
                    <div
                      className="h-full rounded-full"
                      style={{
                        width: `${Math.max(8, row.respRate)}%`,
                        backgroundColor: row.respRate >= 95 ? '#059669' : row.color,
                      }}
                    />
                  </div>
                  <div className="flex items-center justify-between text-[11px] font-mono tabular-nums text-[#64748B] mt-1">
                    <span>均响应 {row.avgRespMin}m (限 {row.respLimit}m)</span>
                    <span>修复限 {row.repairLimit}h</span>
                  </div>
                </div>
              ))}
            </div>
          </section>

          <section
            className={`flex-1 min-h-0 rounded-[12px] bg-white border px-4 py-3 flex flex-col overflow-hidden ${cardSurfaceShadow}`}
            style={{ borderColor: activeTheme.cardBorder }}
          >
            <div className="flex items-baseline justify-between pb-1.5 border-b border-[#E2E8F0] shrink-0">
              <h2 className="text-[14px] font-semibold text-[#0F172A]">在办工单 6 环节流转漏斗</h2>
              <span className="text-[11.5px] font-mono tabular-nums text-[#64748B]">
                合计 {activeWorkOrders.length} 单
              </span>
            </div>
            <div className="flex-1 min-h-0 flex flex-col justify-between pt-2 gap-1.5">
              {opsStats.funnel.map((st) => {
                const pct = st.count > 0 ? Math.max(12, Math.round((st.count / maxFunnel) * 100)) : 4;
                return (
                  <div key={st.key} className="grid grid-cols-[60px_1fr_42px] items-center gap-2 text-[12px]">
                    <span className="text-[#334155] font-medium truncate">{st.label}</span>
                    <div className="h-[10px] rounded-full bg-[#F1F5F9] overflow-hidden">
                      <div
                        className="h-full rounded-full"
                        style={{
                          width: `${pct}%`,
                          backgroundColor: st.count > 0 ? st.color : '#CBD5E1',
                        }}
                      />
                    </div>
                    <span
                      className="text-right font-mono font-bold tabular-nums text-[13px]"
                      style={{ color: st.count > 0 ? st.color : '#94A3B8' }}
                    >
                      {st.count}单
                    </span>
                  </div>
                );
              })}
            </div>
          </section>

          <section
            className={`shrink-0 rounded-[12px] bg-white border px-4 py-2.5 flex flex-col gap-1.5 ${cardSurfaceShadow}`}
            style={{ borderColor: activeTheme.cardBorder }}
          >
            <div className="flex items-baseline justify-between pb-1.5 border-b border-[#E2E8F0]">
              <h2 className="text-[13.5px] font-semibold text-[#0F172A]">今日医工值班在岗梯队</h2>
              <span className="text-[11px] font-mono tabular-nums text-[#059669] font-bold">
                在岗 {repairDuty.onDutyCount} 人
              </span>
            </div>
            <div className="grid grid-cols-2 gap-1.5">
              {repairDuty.workingList.slice(0, 6).map((w) => (
                <div
                  key={w.id}
                  className="rounded-[7px] border border-[#E2E8F0] bg-[#F8FAFC] px-2.5 py-1.5 flex items-center justify-between gap-1 text-[11.5px] min-w-0"
                >
                  <div className="min-w-0 truncate">
                    <span className="font-semibold text-[#0F172A]">{w.name}</span>
                    <span className="text-[10.5px] text-[#64748B] ml-1">{w.shiftLabel}</span>
                  </div>
                  <span className="font-mono text-[10.5px] text-[#475569] shrink-0">{w.shortExt}</span>
                </div>
              ))}
            </div>
          </section>
        </div>

        {/* CENTER COLUMN: 全员工程师绩效负荷全景表 + 底部双图（班组对比 + 渠道分布） */}
        <div className="min-h-0 flex flex-col gap-2.5 overflow-hidden">
          <section
            className={`flex-[1.18] min-h-0 rounded-[12px] bg-white border px-4 py-3 flex flex-col overflow-hidden ${cardSurfaceShadow}`}
            style={{ borderColor: activeTheme.cardBorder }}
          >
            <div className="flex items-baseline justify-between pb-2 border-b border-[#E2E8F0] shrink-0">
              <h2 className="text-[15px] font-semibold text-[#0F172A]">
                医工工程师月度绩效与实时负荷全景表
              </h2>
              <span className="text-[11.5px] text-[#64748B] font-mono tabular-nums">
                在编 {engineers.length} 人 · 均满意 {opsStats.avgSatisfaction.toFixed(2)}/5.0
              </span>
            </div>

            <div className="grid grid-cols-[1.35fr_1.55fr_0.75fr_0.8fr_0.85fr_0.75fr_1.35fr] text-[11px] font-semibold text-[#64748B] py-1.5 border-b border-[#F1F5F9] shrink-0">
              <span>工程师</span>
              <span>专业技术组</span>
              <span className="text-right">月结单</span>
              <span className="text-right">MTTR</span>
              <span className="text-right">一次修复</span>
              <span className="text-right">满意度</span>
              <span className="text-right">实时负荷</span>
            </div>

            <div className="flex-1 min-h-0 flex flex-col justify-between pt-1 overflow-hidden">
              {opsStats.engineerRows.slice(0, 9).map((eng) => {
                const loadPct = Math.min(100, eng.activeLoad * 33);
                const loadColor =
                  eng.activeLoad >= 3 ? '#DC2626' : eng.activeLoad >= 2 ? '#D97706' : '#059669';
                return (
                  <div
                    key={eng.id}
                    className="grid grid-cols-[1.35fr_1.55fr_0.75fr_0.8fr_0.85fr_0.75fr_1.35fr] items-center text-[12.5px] py-1 border-b border-[#F1F5F9] last:border-b-0"
                  >
                    <div className="flex items-center gap-1.5 min-w-0">
                      <span className="font-semibold text-[#0F172A] truncate">{eng.name}</span>
                      <span
                        className={`text-[10px] font-medium shrink-0 ${
                          eng.status === 'busy' ? 'text-[#D97706]' : 'text-[#059669]'
                        }`}
                      >
                        {eng.status === 'busy' ? '抢修' : '待命'}
                      </span>
                    </div>
                    <span className="text-[11.5px] text-[#475569] truncate pr-2">
                      {eng.group.replace('技术组', '组')}
                    </span>
                    <span className="text-right font-mono font-bold tabular-nums text-[#0F172A]">
                      {eng.monthClosedCount}
                    </span>
                    <span className="text-right font-mono tabular-nums text-[#475569] text-[12px]">
                      {eng.avgMttrHours.toFixed(2)}h
                    </span>
                    <span className="text-right font-mono tabular-nums font-semibold text-[#059669]">
                      {eng.firstTimeFixRate.toFixed(0)}%
                    </span>
                    <span className="text-right font-mono tabular-nums text-[#0F172A]">
                      {eng.avgSatisfactionScore.toFixed(1)}
                    </span>
                    <div className="flex items-center justify-end gap-2 pl-2">
                      <div className="w-16 h-[6px] rounded-full bg-[#F1F5F9] overflow-hidden">
                        <div
                          className="h-full rounded-full"
                          style={{ width: `${Math.max(12, loadPct)}%`, backgroundColor: loadColor }}
                        />
                      </div>
                      <span
                        className="font-mono font-bold tabular-nums text-[12px] w-8 text-right"
                        style={{ color: loadColor }}
                      >
                        {eng.activeLoad}单
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          </section>

          <div className="flex-[0.82] min-h-0 grid grid-cols-[1.35fr_1fr] gap-2.5 overflow-hidden">
            <section
              className={`min-h-0 rounded-[12px] bg-white border px-4 py-3 flex flex-col overflow-hidden ${cardSurfaceShadow}`}
              style={{ borderColor: activeTheme.cardBorder }}
            >
              <div className="flex items-center justify-between pb-1.5 border-b border-[#E2E8F0] shrink-0">
                <h2 className="text-[14px] font-semibold text-[#0F172A]">专业组结单量与 MTTR 对比</h2>
                <div className="flex items-center gap-2.5 text-[11px] text-[#64748B]">
                  <span className="inline-flex items-center gap-1">
                    <span className="w-2.5 h-2.5 rounded-[2px]" style={{ backgroundColor: accent }} />
                    结单
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <span className="w-2.5 h-[2px] bg-[#D97706]" />
                    MTTR
                  </span>
                </div>
              </div>
              <div className="flex-1 min-h-0 pt-1.5">
                <WallboardDualBarLineChart
                  data={opsStats.groupChartData}
                  barColor={accent}
                  lineColor="#D97706"
                  barUnit=""
                  lineUnit="h"
                  barLegend="月结单量"
                  lineLegend="平均MTTR"
                  ariaLabel="各专业技术组月度闭环量与平均MTTR对比图"
                />
              </div>
            </section>

            <section
              className={`min-h-0 rounded-[12px] bg-white border px-4 py-3 flex flex-col overflow-hidden ${cardSurfaceShadow}`}
              style={{ borderColor: activeTheme.cardBorder }}
            >
              <div className="flex items-baseline justify-between pb-1.5 border-b border-[#E2E8F0] shrink-0">
                <h2 className="text-[14px] font-semibold text-[#0F172A]">工单处置渠道构成</h2>
                <span className="text-[11px] font-mono font-bold text-[#059669]">
                  自修 {opsStats.selfRepairPct}%
                </span>
              </div>
              <div className="flex-1 min-h-0 pt-2">
                <WallboardDonutChart
                  segments={opsStats.channelSegments}
                  centerValue={`${workOrders.length}`}
                  centerLabel="累计工单"
                  size={116}
                  unit="单"
                />
              </div>
            </section>
          </div>
        </div>

        {/* RIGHT COLUMN: 高优/超时积压实时督办清单 + 临床高频报修科室热力榜 */}
        <div className="min-h-0 flex flex-col gap-2.5 overflow-hidden">
          <section
            className={`flex-[1.28] min-h-0 rounded-[12px] bg-white border px-4 py-3 flex flex-col overflow-hidden ${cardSurfaceShadow}`}
            style={{ borderColor: activeTheme.cardBorder }}
          >
            <div className="flex items-baseline justify-between pb-2 border-b border-[#E2E8F0] shrink-0">
              <h2 className="text-[15px] font-semibold text-[#0F172A]">高优与积压工单督办队列</h2>
              <span
                className={`text-[11.5px] font-mono tabular-nums font-bold ${
                  activeWorkOrders.length > 0 ? 'text-[#DC2626]' : 'text-[#059669]'
                }`}
              >
                {activeWorkOrders.length > 0 ? `在办 ${activeWorkOrders.length} 项` : '在办清零'}
              </span>
            </div>

            <div className="flex-1 min-h-0 flex flex-col gap-2 pt-2 overflow-hidden">
              {opsStats.backlogList.map(({ wo, elapsedHours, limitH, isOverdue }) => {
                const slaPct = Math.min(100, Math.round((elapsedHours / Math.max(1, limitH)) * 100));
                return (
                  <div
                    key={wo.id}
                    className={`rounded-[8px] border px-3 py-2 min-w-0 ${
                      isOverdue
                        ? 'bg-[#FEF2F2]/70 border-[#FECACA]'
                        : 'bg-[#F8FAFC] border-[#E2E8F0]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 text-[12.5px]">
                      <div className="min-w-0 flex items-center gap-1.5">
                        <span
                          className={`font-mono font-bold text-[11px] shrink-0 ${
                            wo.priority === 'P1_CRITICAL'
                              ? 'text-[#DC2626]'
                              : wo.priority === 'P2_URGENT'
                                ? 'text-[#D97706]'
                                : 'text-[#0071E3]'
                          }`}
                        >
                          {wo.priority.slice(0, 2)}
                        </span>
                        <span className="font-semibold text-[#0F172A] truncate">
                          {wo.department} · {wo.equipmentName}
                        </span>
                      </div>
                      <span
                        className={`text-[11px] font-bold shrink-0 ${
                          wo.status === 'waiting_parts'
                            ? 'text-[#7C3AED]'
                            : isOverdue
                              ? 'text-[#DC2626]'
                              : 'text-[#0071E3]'
                        }`}
                      >
                        {STATUS_TEXT_MAP[wo.status]}
                      </span>
                    </div>
                    <div className="flex items-center justify-between text-[11px] font-mono tabular-nums text-[#64748B] mt-1">
                      <span className="truncate">
                        责任：{wo.assignedEngineerName || '待派工'}
                        {wo.externalPartner ? ` · 外协 ${wo.externalPartner}` : ''}
                      </span>
                      <span className={isOverdue ? 'text-[#DC2626] font-bold shrink-0' : 'shrink-0'}>
                        历时 {elapsedHours.toFixed(1)}h / 限 {limitH}h
                      </span>
                    </div>
                    <div className="h-[3.5px] rounded-full bg-[#E2E8F0] overflow-hidden mt-1.5">
                      <div
                        className="h-full rounded-full"
                        style={{
                          width: `${Math.max(8, slaPct)}%`,
                          backgroundColor: isOverdue ? '#DC2626' : slaPct > 70 ? '#D97706' : accent,
                        }}
                      />
                    </div>
                  </div>
                );
              })}

              {opsStats.recentClosed.length > 0 && (
                <>
                  <div className="text-[11px] font-semibold text-[#64748B] pt-1 border-t border-[#E2E8F0] flex items-center justify-between">
                    <span>近期已闭环工单质量抽检</span>
                    <span className="font-mono text-[#059669]">已验收闭环</span>
                  </div>
                  {opsStats.recentClosed.map((wo) => (
                    <div
                      key={`closed-${wo.id}`}
                      className="flex items-center justify-between gap-2 text-[12px] py-1 border-b border-[#F1F5F9] last:border-b-0 min-w-0"
                    >
                      <span className="text-[#334155] truncate">
                        {wo.department} · {wo.equipmentName}
                      </span>
                      <span className="font-mono text-[11px] text-[#059669] font-semibold shrink-0">
                        {wo.assignedEngineerName || '医工组'} · 已闭环
                      </span>
                    </div>
                  ))}
                </>
              )}
            </div>
          </section>

          <section
            className={`flex-[0.72] min-h-0 rounded-[12px] bg-white border px-4 py-3 flex flex-col overflow-hidden ${cardSurfaceShadow}`}
            style={{ borderColor: activeTheme.cardBorder }}
          >
            <div className="flex items-baseline justify-between pb-1.5 border-b border-[#E2E8F0] shrink-0">
              <h2 className="text-[14px] font-semibold text-[#0F172A]">临床报修频次热点科室 TOP 6</h2>
              <span className="text-[11px] font-mono text-[#64748B]">累计单量 / 在办</span>
            </div>
            <div className="flex-1 min-h-0 flex flex-col justify-between pt-2 gap-1.5">
              {opsStats.topRepairDepts.map((item, idx) => {
                const maxC = Math.max(1, opsStats.topRepairDepts[0]?.count || 1);
                const pct = Math.max(12, Math.round((item.count / maxC) * 100));
                return (
                  <div key={item.dept} className="min-w-0">
                    <div className="flex items-center justify-between text-[12px] gap-2">
                      <span className="font-medium text-[#0F172A] truncate">
                        <span className="font-mono text-[11px] text-[#94A3B8] mr-1.5">0{idx + 1}</span>
                        {item.dept}
                      </span>
                      <span className="font-mono tabular-nums text-[11.5px] shrink-0">
                        <strong className="text-[#0F172A]">{item.count}单</strong>
                        {item.active > 0 && (
                          <span className="text-[#DC2626] font-semibold ml-1.5">在修{item.active}</span>
                        )}
                      </span>
                    </div>
                    <div className="h-[4.5px] rounded-full bg-[#F1F5F9] overflow-hidden mt-1">
                      <div
                        className="h-full rounded-full"
                        style={{
                          width: `${pct}%`,
                          backgroundColor: item.active > 0 ? '#D97706' : accent,
                        }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        </div>
      </div>
    </main>
  );
};

export default SupervisorOpsPerspective;
