import React, { useMemo } from 'react';
import {
  CostScatterPoint,
  WallboardCostScatterChart,
  WallboardDonutChart,
  WallboardPerspectiveSharedProps,
} from '../WallboardPerspectiveCharts';

export const LargeEquipmentRoiPerspective: React.FC<WallboardPerspectiveSharedProps> = ({
  aiFleetAnalysis,
  wallboardSettings,
  activeTheme,
  cardSurfaceShadow,
  kpiMetricSizeClass,
  topBandHeightPx,
}) => {
  const accent = wallboardSettings.accentColor;

  const roiData = useMemo(() => {
    const allDevs = aiFleetAnalysis.prioritizedDevices;
    const largeDevs = allDevs.filter((d) => d.purchasePrice >= 500_000);
    const megaDevs = allDevs.filter((d) => d.purchasePrice >= 1_000_000);
    const largeTotalWan = largeDevs.reduce((s, d) => s + d.purchasePrice, 0) / 10000;
    const allTotalWan = Math.max(1, aiFleetAnalysis.totalPurchaseValue) / 10000;
    const totalRepairWan = aiFleetAnalysis.totalRepairCost / 10000;
    const avgCostRatio = Number(
      ((aiFleetAnalysis.totalRepairCost / Math.max(1, aiFleetAnalysis.totalPurchaseValue)) * 100).toFixed(2)
    );

    const stopLossDevices = allDevs.filter((d) => d.repairCostRatio >= 30);
    const watchDevices = allDevs.filter((d) => d.repairCostRatio >= 20 && d.repairCostRatio < 30);
    const normalDevices = allDevs.filter((d) => d.repairCostRatio >= 10 && d.repairCostRatio < 20);
    const optimalDevices = allDevs.filter((d) => d.repairCostRatio < 10);

    // Age tier values in 万元
    const ageValUnder3 =
      allDevs.filter((d) => d.ageYears < 3).reduce((s, d) => s + d.purchasePrice, 0) / 10000;
    const ageVal3To7 =
      allDevs
        .filter((d) => d.ageYears >= 3 && d.ageYears < 7)
        .reduce((s, d) => s + d.purchasePrice, 0) / 10000;
    const ageValOver7 =
      allDevs
        .filter((d) => d.ageYears >= 7 && !d.isOveraged)
        .reduce((s, d) => s + d.purchasePrice, 0) / 10000;
    const ageValOveraged =
      allDevs.filter((d) => d.isOveraged).reduce((s, d) => s + d.purchasePrice, 0) / 10000;

    // Scatter plot points (up to 56 most informative devices)
    const highRiskPool = allDevs.filter(
      (d) => d.riskLevel !== 'safe' || d.repairCostRatio >= 15 || d.ageYears >= 6
    );
    const highValuePool = [...allDevs].sort((a, b) => b.purchasePrice - a.purchasePrice).slice(0, 28);
    const mergedMap = new Map<string, typeof allDevs[number]>();
    for (const d of [...highRiskPool, ...highValuePool, ...allDevs.slice(0, 24)]) {
      if (mergedMap.size >= 56) break;
      mergedMap.set(d.equipmentId, d);
    }

    const scatterPoints: CostScatterPoint[] = Array.from(mergedMap.values()).map((d) => ({
      id: d.equipmentId,
      name: d.equipmentName,
      department: d.department,
      ageYears: d.ageYears,
      costRatio: d.repairCostRatio,
      purchasePriceWan: d.purchasePrice / 10000,
      riskLevel: d.riskLevel,
    }));

    // Top 5 flagship devices by purchase price for bottom-center ROI inspection table
    const topFlagshipRoi = [...allDevs]
      .sort((a, b) => b.purchasePrice - a.purchasePrice)
      .slice(0, 5);

    // Replacement / Stop-Loss priority queue (TOP 8)
    const replacementQueue = [...allDevs]
      .sort((a, b) => {
        const scoreA = (a.isOveraged ? 40 : 0) + a.repairCostRatio * 1.6 + (100 - a.healthScore);
        const scoreB = (b.isOveraged ? 40 : 0) + b.repairCostRatio * 1.6 + (100 - b.healthScore);
        return scoreB - scoreA;
      })
      .slice(0, 8);

    const replacementBudgetWan =
      replacementQueue
        .filter((d) => d.isOveraged || d.repairCostRatio >= 25)
        .reduce((s, d) => s + d.purchasePrice, 0) / 10000;

    // Cross-department sharing pool estimate
    const shareableDevs = allDevs.filter(
      (d) => !d.isOveraged && d.healthScore >= 88 && d.purchasePrice >= 50_000 && d.purchasePrice < 500_000
    );
    const shareSavingsWan = Number((shareableDevs.length * 0.85).toFixed(1));

    // Top 3 shareable equipment types
    const shareTypeMap = new Map<string, number>();
    for (const d of shareableDevs) {
      const key = d.equipmentName.slice(0, 8);
      shareTypeMap.set(key, (shareTypeMap.get(key) || 0) + 1);
    }
    const topShareableTypes = Array.from(shareTypeMap.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 3);

    // Top 9 departments by total asset value
    const topAssetDepts = [...aiFleetAnalysis.departmentDistribution]
      .sort((a, b) => b.totalValue - a.totalValue)
      .slice(0, 9);

    const costTierSegments = [
      { label: '<10% 优良区', value: optimalDevices.length, color: '#059669' },
      { label: '10–20% 正常区', value: normalDevices.length, color: accent },
      { label: '20–30% 警戒区', value: watchDevices.length, color: '#D97706' },
      { label: '≥30% 止损红线', value: stopLossDevices.length, color: '#DC2626' },
    ];

    return {
      largeCount: largeDevs.length,
      megaCount: megaDevs.length,
      largeTotalWan,
      largeSharePct: Math.round((largeTotalWan / allTotalWan) * 100),
      totalRepairWan,
      avgCostRatio,
      stopLossCount: stopLossDevices.length,
      ageValUnder3,
      ageVal3To7,
      ageValOver7,
      ageValOveraged,
      costTierSegments,
      scatterPoints,
      topFlagshipRoi,
      replacementQueue,
      replacementBudgetWan,
      shareableCount: shareableDevs.length,
      shareSavingsWan,
      topShareableTypes,
      topAssetDepts,
    };
  }, [aiFleetAnalysis, accent]);

  const totalFleet = Math.max(1, aiFleetAnalysis.totalCount);
  const ageCards = [
    {
      label: '0–3 年黄金新机',
      count: aiFleetAnalysis.fleetAgeStructure.under3Years,
      wan: roiData.ageValUnder3,
      color: '#059669',
    },
    {
      label: '3–7 年主力服役',
      count: aiFleetAnalysis.fleetAgeStructure.from3To7Years,
      wan: roiData.ageVal3To7,
      color: accent,
    },
    {
      label: '7 年以上高龄期',
      count: aiFleetAnalysis.fleetAgeStructure.over7Years,
      wan: roiData.ageValOver7,
      color: '#D97706',
    },
    {
      label: '超期服役待更新',
      count: aiFleetAnalysis.fleetAgeStructure.overaged,
      wan: roiData.ageValOveraged,
      color: '#DC2626',
    },
  ];

  const kpis = [
    {
      label: '50万以上大型装备总原值',
      value: `${roiData.largeTotalWan.toFixed(0)}`,
      unit: '万元',
      sub: `共 ${roiData.largeCount} 台 · 占全院原值 ${roiData.largeSharePct}%`,
      barPct: roiData.largeSharePct,
      color: activeTheme.textPrimary,
      barColor: accent,
    },
    {
      label: '百万级旗舰大型设备',
      value: `${roiData.megaCount}`,
      unit: '台',
      sub: `核心影像/检验/手术高值主力资产`,
      barPct: Math.min(100, roiData.megaCount * 6),
      color: '#4F46E5',
      barColor: '#4F46E5',
    },
    {
      label: '全院累计维保总投入',
      value: `${roiData.totalRepairWan.toFixed(1)}`,
      unit: '万元',
      sub: `在管总原值 ${(aiFleetAnalysis.totalPurchaseValue / 10000).toFixed(0)} 万元`,
      barPct: Math.min(100, roiData.avgCostRatio * 14),
      color: accent,
      barColor: accent,
    },
    {
      label: '全院平均维保占原值比',
      value: `${roiData.avgCostRatio.toFixed(2)}`,
      unit: '%',
      sub: `优控目标 < 5.0% · 止损红线 30%`,
      barPct: Math.min(100, (roiData.avgCostRatio / 8) * 100),
      color: roiData.avgCostRatio <= 5 ? '#059669' : '#D97706',
      barColor: roiData.avgCostRatio <= 5 ? '#059669' : '#D97706',
    },
    {
      label: '触及 30% 大修止损线',
      value: `${roiData.stopLossCount}`,
      unit: '台',
      sub: `建议停止高额大修 · 直接申报更新`,
      barPct: Math.min(100, roiData.stopLossCount * 15),
      color: roiData.stopLossCount > 0 ? '#DC2626' : '#059669',
      barColor: roiData.stopLossCount > 0 ? '#DC2626' : '#059669',
    },
    {
      label: '优先更新置换预算测算',
      value: `${roiData.replacementBudgetWan.toFixed(0)}`,
      unit: '万元',
      sub: `超期服役 ${aiFleetAnalysis.overagedCount} 台 · 可共享盘活 ${roiData.shareSavingsWan} 万`,
      barPct: 72,
      color: '#D97706',
      barColor: '#D97706',
    },
  ];

  return (
    <main className="flex-1 min-h-0 px-3.5 py-2.5 flex flex-col gap-2.5 overflow-hidden">
      {/* ==================== TOP 6-KPI ROI & STOP-LOSS STRIP ==================== */}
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
                  style={{ width: `${Math.max(8, Math.min(100, kpi.barPct))}%`, backgroundColor: kpi.barColor }}
                />
              </div>
              <div className="text-[11px] font-mono tabular-nums truncate text-[#64748B]">
                {kpi.sub}
              </div>
            </div>
          </div>
        ))}
      </section>

      {/* ==================== 3-COLUMN HIGH-DENSITY LARGE EQUIPMENT ROI BODY ==================== */}
      <div className="flex-1 min-h-0 grid grid-cols-[3.4fr_5.0fr_3.6fr] gap-2.5 overflow-hidden">
        {/* LEFT COLUMN: 役龄衰减梯队 + 科室高值资产原值集中度 TOP 9 */}
        <div className="min-h-0 flex flex-col gap-2.5 overflow-hidden">
          <section
            className={`shrink-0 rounded-[12px] bg-white border px-4 py-3 flex flex-col gap-2.5 ${cardSurfaceShadow}`}
            style={{ borderColor: activeTheme.cardBorder }}
          >
            <div className="flex items-baseline justify-between pb-1.5 border-b border-[#E2E8F0]">
              <h2 className="text-[14.5px] font-semibold text-[#0F172A]">全院装备役龄衰减结构</h2>
              <span className="text-[11.5px] font-mono text-[#64748B]">共 {aiFleetAnalysis.totalCount} 台</span>
            </div>

            <div className="h-[9px] w-full rounded-full bg-[#F1F5F9] overflow-hidden flex">
              {ageCards.map((c) => {
                const pct = (c.count / totalFleet) * 100;
                if (pct <= 0) return null;
                return (
                  <div
                    key={c.label}
                    style={{ width: `${pct}%`, backgroundColor: c.color }}
                    title={`${c.label}: ${c.count}台`}
                  />
                );
              })}
            </div>

            <div className="grid grid-cols-2 gap-2">
              {ageCards.map((c) => {
                const pct = ((c.count / totalFleet) * 100).toFixed(1);
                return (
                  <div
                    key={c.label}
                    className="rounded-[8px] border border-[#E2E8F0] bg-[#F8FAFC] px-3 py-2"
                  >
                    <div className="text-[11px] text-[#64748B] truncate">{c.label}</div>
                    <div className="flex items-baseline justify-between mt-0.5 font-mono tabular-nums">
                      <span className="text-[17px] font-bold" style={{ color: c.color }}>
                        {c.count}
                        <span className="text-[10.5px] font-normal text-[#64748B] ml-0.5">台</span>
                      </span>
                      <span className="text-[11.5px] font-semibold text-[#334155]">{pct}%</span>
                    </div>
                    <div className="text-[10.5px] font-mono text-[#64748B] mt-0.5">
                      原值 {c.wan.toFixed(0)} 万元
                    </div>
                  </div>
                );
              })}
            </div>
          </section>

          <section
            className={`flex-1 min-h-0 rounded-[12px] bg-white border px-4 py-3 flex flex-col overflow-hidden ${cardSurfaceShadow}`}
            style={{ borderColor: activeTheme.cardBorder }}
          >
            <div className="flex items-baseline justify-between pb-2 border-b border-[#E2E8F0] shrink-0">
              <h2 className="text-[14.5px] font-semibold text-[#0F172A]">科室资产原值集中度 TOP 9</h2>
              <span className="text-[11px] font-mono text-[#64748B]">原值(万) · 健康分</span>
            </div>
            <div className="flex-1 min-h-0 flex flex-col justify-between pt-2 gap-1.5 overflow-hidden">
              {roiData.topAssetDepts.map((dept, idx) => {
                const maxV = Math.max(1, roiData.topAssetDepts[0]?.totalValue || 1);
                const pct = Math.max(12, Math.round((dept.totalValue / maxV) * 100));
                return (
                  <div key={dept.department} className="min-w-0">
                    <div className="flex items-center justify-between text-[12px] gap-2">
                      <span className="font-semibold text-[#0F172A] truncate">
                        <span
                          className="font-mono text-[11px] font-bold mr-1.5"
                          style={{ color: idx < 3 ? accent : '#94A3B8' }}
                        >
                          0{idx + 1}
                        </span>
                        {dept.department}
                      </span>
                      <span className="font-mono tabular-nums text-[11.5px] shrink-0">
                        <strong className="text-[#0F172A]">
                          {(dept.totalValue / 10000).toFixed(0)}万
                        </strong>
                        <span className="text-[#64748B] ml-2">{dept.count}台</span>
                        <span
                          className="ml-2 font-bold"
                          style={{
                            color: dept.avgHealthScore >= 85 ? '#059669' : '#D97706',
                          }}
                        >
                          {dept.avgHealthScore}分
                        </span>
                      </span>
                    </div>
                    <div className="h-[4.5px] rounded-full bg-[#F1F5F9] overflow-hidden mt-1 ml-5">
                      <div
                        className="h-full rounded-full"
                        style={{ width: `${pct}%`, backgroundColor: accent, opacity: 0.85 }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        </div>

        {/* CENTER COLUMN: 30%止损红线散点矩阵 + 底部双栏（维保原值比环形图 + 百万旗舰LCC表） */}
        <div className="min-h-0 flex flex-col gap-2.5 overflow-hidden">
          <section
            className={`flex-[1.18] min-h-0 rounded-[12px] bg-white border px-4 py-3 flex flex-col overflow-hidden ${cardSurfaceShadow}`}
            style={{ borderColor: activeTheme.cardBorder }}
          >
            <div className="flex items-center justify-between gap-2 pb-2 border-b border-[#E2E8F0] shrink-0">
              <div>
                <h2 className="text-[15px] font-semibold text-[#0F172A]">
                  单机役龄 vs 累计维保占原值比 · 30% 止损红线矩阵
                </h2>
                <div className="text-[11.5px] text-[#64748B] mt-0.5">
                  气泡面积代表单机采购原值 · 右上象限（役龄≥8年且维保比≥30%）建议立即止损更新
                </div>
              </div>
              <div className="flex items-center gap-3 text-[11px] text-[#475569] shrink-0">
                <span className="inline-flex items-center gap-1">
                  <span className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: accent }} />
                  正常
                </span>
                <span className="inline-flex items-center gap-1">
                  <span className="w-2.5 h-2.5 rounded-full bg-[#D97706]" />
                  警戒
                </span>
                <span className="inline-flex items-center gap-1">
                  <span className="w-2.5 h-2.5 rounded-full bg-[#DC2626]" />
                  止损淘汰
                </span>
              </div>
            </div>

            <div className="flex-1 min-h-0 pt-2">
              <WallboardCostScatterChart points={roiData.scatterPoints} accentColor={accent} />
            </div>
          </section>

          <div className="flex-[0.82] min-h-0 grid grid-cols-[1fr_1.22fr] gap-2.5 overflow-hidden">
            <section
              className={`min-h-0 rounded-[12px] bg-white border px-4 py-3 flex flex-col overflow-hidden ${cardSurfaceShadow}`}
              style={{ borderColor: activeTheme.cardBorder }}
            >
              <div className="flex items-baseline justify-between pb-1.5 border-b border-[#E2E8F0] shrink-0">
                <h2 className="text-[14px] font-semibold text-[#0F172A]">维保原值比经济分层</h2>
                <span className="text-[11px] font-mono text-[#64748B]">LCC 口径</span>
              </div>
              <div className="flex-1 min-h-0 pt-2">
                <WallboardDonutChart
                  segments={roiData.costTierSegments}
                  centerValue={`${roiData.avgCostRatio.toFixed(1)}%`}
                  centerLabel="全院均值"
                  size={116}
                  unit="台"
                />
              </div>
            </section>

            <section
              className={`min-h-0 rounded-[12px] bg-white border px-4 py-3 flex flex-col overflow-hidden ${cardSurfaceShadow}`}
              style={{ borderColor: activeTheme.cardBorder }}
            >
              <div className="flex items-baseline justify-between pb-1.5 border-b border-[#E2E8F0] shrink-0">
                <h2 className="text-[14px] font-semibold text-[#0F172A]">旗舰高值设备 LCC 成本核算 TOP 5</h2>
                <span className="text-[11px] font-mono text-[#64748B]">原值 / 役龄 / 维保比</span>
              </div>
              <div className="flex-1 min-h-0 flex flex-col justify-between pt-1.5 overflow-hidden">
                {roiData.topFlagshipRoi.map((dev) => (
                  <div
                    key={dev.equipmentId}
                    className="grid grid-cols-[1.8fr_0.8fr_0.65fr_0.7fr] items-center text-[12px] py-1 border-b border-[#F1F5F9] last:border-b-0 gap-1"
                  >
                    <div className="min-w-0 pr-1">
                      <div className="font-semibold text-[#0F172A] truncate leading-tight">
                        {dev.equipmentName}
                      </div>
                      <div className="text-[10.5px] text-[#64748B] truncate">{dev.department}</div>
                    </div>
                    <span className="text-right font-mono font-bold tabular-nums text-[#0F172A]">
                      {(dev.purchasePrice / 10000).toFixed(0)}万
                    </span>
                    <span className="text-right font-mono tabular-nums text-[11.5px] text-[#475569]">
                      {dev.ageYears.toFixed(1)}年
                    </span>
                    <span
                      className={`text-right font-mono font-bold tabular-nums ${
                        dev.repairCostRatio >= 25
                          ? 'text-[#DC2626]'
                          : dev.repairCostRatio >= 15
                            ? 'text-[#D97706]'
                            : 'text-[#059669]'
                      }`}
                    >
                      {dev.repairCostRatio}%
                    </span>
                  </div>
                ))}
              </div>
            </section>
          </div>
        </div>

        {/* RIGHT COLUMN: 止损报废与更新预算优先清单TOP8 + 跨科共享与资金盘活测算 */}
        <div className="min-h-0 flex flex-col gap-2.5 overflow-hidden">
          <section
            className={`flex-[1.3] min-h-0 rounded-[12px] bg-white border px-4 py-3 flex flex-col overflow-hidden ${cardSurfaceShadow}`}
            style={{ borderColor: activeTheme.cardBorder }}
          >
            <div className="flex items-baseline justify-between pb-2 border-b border-[#E2E8F0] shrink-0">
              <h2 className="text-[15px] font-semibold text-[#0F172A]">止损报废与更新预算优先清单</h2>
              <span className="text-[11px] font-mono text-[#DC2626] font-bold">
                AI 风险排序 TOP {roiData.replacementQueue.length}
              </span>
            </div>

            <div className="flex-1 min-h-0 flex flex-col justify-between pt-2 gap-1.5 overflow-hidden">
              {roiData.replacementQueue.map((dev, idx) => {
                const riskColor =
                  dev.riskLevel === 'danger'
                    ? '#DC2626'
                    : dev.riskLevel === 'warning'
                      ? '#D97706'
                      : '#059669';
                const ratioBarPct = Math.min(100, Math.round((dev.repairCostRatio / 40) * 100));
                return (
                  <div
                    key={dev.equipmentId}
                    className="rounded-[8px] border border-[#E2E8F0] bg-[#F8FAFC] px-3 py-1.5 text-[12px]"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-[#0F172A] truncate">
                        <span className="font-mono text-[10.5px] text-[#94A3B8] mr-1">0{idx + 1}</span>
                        {dev.department} · {dev.equipmentName}
                      </span>
                      <span
                        className="font-mono font-bold text-[11px] shrink-0"
                        style={{ color: riskColor }}
                      >
                        {dev.actionTag}
                      </span>
                    </div>
                    <div className="flex items-center justify-between text-[11px] font-mono tabular-nums text-[#64748B] mt-0.5">
                      <span>
                        原值 {(dev.purchasePrice / 10000).toFixed(1)}万 · 役龄 {dev.ageYears.toFixed(1)}年 · 健康 {dev.healthScore}分
                      </span>
                      <span
                        className={
                          dev.repairCostRatio >= 25
                            ? 'text-[#DC2626] font-bold'
                            : 'text-[#334155] font-semibold'
                        }
                      >
                        维保比 {dev.repairCostRatio}%
                      </span>
                    </div>
                    <div className="h-[3.5px] rounded-full bg-[#E2E8F0] overflow-hidden mt-1">
                      <div
                        className="h-full rounded-full"
                        style={{ width: `${Math.max(8, ratioBarPct)}%`, backgroundColor: riskColor }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          </section>

          <section
            className={`flex-[0.7] min-h-0 rounded-[12px] bg-white border px-4 py-3 flex flex-col justify-between gap-2 overflow-hidden ${cardSurfaceShadow}`}
            style={{ borderColor: activeTheme.cardBorder }}
          >
            <div className="flex items-baseline justify-between pb-1.5 border-b border-[#E2E8F0]">
              <h2 className="text-[14px] font-semibold text-[#0F172A]">跨科共享调配与资金盘活测算</h2>
              <span className="text-[11px] font-semibold text-[#059669]">装备委员会决策</span>
            </div>

            <div className="grid grid-cols-3 gap-2 text-[11.5px]">
              <div className="rounded-[8px] bg-[#F8FAFC] border border-[#E2E8F0] px-2.5 py-2">
                <div className="text-[10.5px] text-[#64748B] truncate">可共享周转设备</div>
                <div className="text-[18px] font-bold font-mono tabular-nums mt-0.5" style={{ color: accent }}>
                  {roiData.shareableCount}
                  <span className="text-[10.5px] font-normal text-[#64748B] ml-0.5">台</span>
                </div>
              </div>
              <div className="rounded-[8px] bg-[#F8FAFC] border border-[#E2E8F0] px-2.5 py-2">
                <div className="text-[10.5px] text-[#64748B] truncate">年避重复购置</div>
                <div className="text-[18px] font-bold font-mono tabular-nums text-[#059669] mt-0.5">
                  {roiData.shareSavingsWan}
                  <span className="text-[10.5px] font-normal text-[#64748B] ml-0.5">万</span>
                </div>
              </div>
              <div className="rounded-[8px] bg-[#F8FAFC] border border-[#E2E8F0] px-2.5 py-2">
                <div className="text-[10.5px] text-[#64748B] truncate">重点置换预算</div>
                <div className="text-[18px] font-bold font-mono tabular-nums text-[#D97706] mt-0.5">
                  {roiData.replacementBudgetWan.toFixed(0)}
                  <span className="text-[10.5px] font-normal text-[#64748B] ml-0.5">万</span>
                </div>
              </div>
            </div>

            <div className="pt-1.5 border-t border-[#F1F5F9] flex items-center justify-between gap-2 text-[11.5px]">
              <span className="text-[#64748B] shrink-0">优先推荐纳入院级共享品目：</span>
              <span className="font-mono text-[#0F172A] font-semibold truncate">
                {roiData.topShareableTypes.length > 0
                  ? roiData.topShareableTypes.map(([n, c]) => `${n}(${c}台)`).join(' · ')
                  : '监护仪 · 呼吸机 · 输注泵'}
              </span>
            </div>
          </section>
        </div>
      </div>
    </main>
  );
};

export default LargeEquipmentRoiPerspective;
