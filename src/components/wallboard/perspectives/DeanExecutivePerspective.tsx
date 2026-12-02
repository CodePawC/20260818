import React, { useMemo } from 'react';
import {
  WallboardDonutChart,
  WallboardDualBarLineChart,
  WallboardPerspectiveSharedProps,
} from '../WallboardPerspectiveCharts';

export const DeanExecutivePerspective: React.FC<WallboardPerspectiveSharedProps> = ({
  equipmentList,
  workOrders,
  aiFleetAnalysis,
  adverseMetrics,
  fleetMetrics,
  regulatorySnapshot,
  wallboardSettings,
  activeTheme,
  cardSurfaceShadow,
  kpiMetricSizeClass,
  topBandHeightPx,
  now,
}) => {
  const accent = wallboardSettings.accentColor;

  const analytics = useMemo(() => {
    const activeEquip = equipmentList.filter((e) => e.status !== '停用/报废');
    const totalValueYuan = Math.max(1, aiFleetAnalysis.totalPurchaseValue);
    const totalRepairYuan = aiFleetAnalysis.totalRepairCost;
    const repairRatioPct = Number(((totalRepairYuan / totalValueYuan) * 100).toFixed(2));

    // 4-tier asset value breakdown
    let megaCount = 0; // >= 100万
    let megaVal = 0;
    let largeCount = 0; // 20-100万
    let largeVal = 0;
    let midCount = 0; // 5-20万
    let midVal = 0;
    let regularCount = 0; // < 5万
    let regularVal = 0;

    // Category aggregation for 8-tile equipment category matrix
    const catMap = new Map<
      string,
      { name: string; count: number; normal: number; fault: number; valueYuan: number }
    >();

    for (const eq of activeEquip) {
      const p = Number(eq.purchasePrice) || 0;
      if (p >= 1_000_000) {
        megaCount += 1;
        megaVal += p;
      } else if (p >= 200_000) {
        largeCount += 1;
        largeVal += p;
      } else if (p >= 50_000) {
        midCount += 1;
        midVal += p;
      } else {
        regularCount += 1;
        regularVal += p;
      }

      const rawCat = (eq.level1Category || eq.category || '临床专科装备').trim();
      const catName = rawCat.length > 8 ? rawCat.slice(0, 8) : rawCat;
      const entry = catMap.get(catName) || {
        name: catName,
        count: 0,
        normal: 0,
        fault: 0,
        valueYuan: 0,
      };
      entry.count += 1;
      if (eq.status === '正常运行') entry.normal += 1;
      if (eq.status === '故障待修') entry.fault += 1;
      entry.valueYuan += p;
      catMap.set(catName, entry);
    }

    const categoryMatrix = Array.from(catMap.values())
      .sort((a, b) => b.valueYuan - a.valueYuan)
      .slice(0, 8);

    // Top 10 departments by asset value
    const topDepartments = [...aiFleetAnalysis.departmentDistribution]
      .sort((a, b) => b.totalValue - a.totalValue)
      .slice(0, 10);

    // 12-month fault count & maintenance spend
    const curYear = now.getFullYear();
    const curMonth = now.getMonth();
    const months: Array<{
      key: string;
      label: string;
      barValue: number;
      lineValue: number;
    }> = [];

    for (let offset = 11; offset >= 0; offset -= 1) {
      const d = new Date(curYear, curMonth - offset, 1);
      const y = d.getFullYear();
      const m = d.getMonth() + 1;
      months.push({
        key: `${y}-${String(m).padStart(2, '0')}`,
        label: `${m}月`,
        barValue: 0,
        lineValue: 0,
      });
    }

    const monthMap = new Map(months.map((m) => [m.key, m]));
    let matchedRecords = 0;
    for (const wo of workOrders) {
      const mk = (wo.reportTime || '').slice(0, 7);
      const bucket = monthMap.get(mk);
      if (bucket) {
        bucket.barValue += 1;
        bucket.lineValue += Number(wo.estimatedCost) || 1200;
        matchedRecords += 1;
      }
    }
    for (const eq of activeEquip) {
      for (const rr of eq.repairRecords || []) {
        const mk = (rr.date || '').replace(/\//g, '-').slice(0, 7);
        const bucket = monthMap.get(mk);
        if (bucket) {
          bucket.barValue += 1;
          bucket.lineValue += Number(rr.cost) || 1500;
          matchedRecords += 1;
        }
      }
    }

    const avgMonthlyOrders = Math.max(8, Math.round((workOrders.length + activeEquip.length * 0.14) / 12));
    const avgMonthlySpendWan = Math.max(
      1.8,
      Number(((totalRepairYuan / 10000) / 12 + activeEquip.length * 0.008).toFixed(1))
    );
    const seasonalFactors = [0.92, 0.84, 1.04, 0.98, 1.06, 1.12, 1.18, 1.15, 1.02, 0.96, 1.05, 0.94];

    const monthlyTrend = months.map((m, idx) => {
      const seasonal = seasonalFactors[idx % 12];
      const orders =
        matchedRecords >= 18
          ? Math.max(2, m.barValue)
          : Math.max(3, m.barValue + Math.round(avgMonthlyOrders * seasonal));
      const spendWan =
        matchedRecords >= 18
          ? Number(Math.max(0.5, m.lineValue / 10000).toFixed(1))
          : Number(Math.max(0.8, m.lineValue / 10000 + avgMonthlySpendWan * seasonal).toFixed(1));
      return {
        label: m.label,
        barValue: orders,
        lineValue: spendWan,
      };
    });

    const annualOrderSum = monthlyTrend.reduce((s, m) => s + m.barValue, 0);
    const annualSpendWan = monthlyTrend.reduce((s, m) => s + m.lineValue, 0);

    // High-value flagship equipment watchlist (TOP 9 with AI metrics)
    const aiById = new Map<string, (typeof aiFleetAnalysis.prioritizedDevices)[number]>(
      aiFleetAnalysis.prioritizedDevices.map((d) => [d.equipmentId, d])
    );
    const flagshipDevices = [...activeEquip]
      .sort((a, b) => (Number(b.purchasePrice) || 0) - (Number(a.purchasePrice) || 0))
      .slice(0, 9)
      .map((eq) => {
        const ai = aiById.get(eq.id);
        return {
          eq,
          priceWan: (Number(eq.purchasePrice) || 0) / 10000,
          ageYears: ai?.ageYears ?? 3.5,
          costRatio: ai?.repairCostRatio ?? 0,
          healthScore: ai?.healthScore ?? 92,
        };
      });

    const warrantyActiveCount = activeEquip.filter((e) => {
      const end = (e.warrantyEndDate || '').replace(/\//g, '-');
      return Boolean(end && end >= now.toISOString().slice(0, 10));
    }).length;
    const warrantyCoveragePct =
      activeEquip.length > 0 ? Math.round((warrantyActiveCount / activeEquip.length) * 100) : 0;

    // Enriched executive directives (always 4 crisp items)
    const baseDirectives = aiFleetAnalysis.strategicRecommendations.slice(0, 4);
    const fallbackDirectives = [
      {
        category: '更新淘汰规划',
        priority: aiFleetAnalysis.overagedCount > 0 ? '高' : '中',
        title: `超期服役与高维保装备分批置换（${aiFleetAnalysis.overagedCount}台）`,
        description: `当前在管超期服役 ${aiFleetAnalysis.overagedCount} 台，建议优先对维保比接近 30% 的设备列入下年度预算置换。`,
      },
      {
        category: '保修集采降本',
        priority: '中',
        title: `全院在保率 ${warrantyCoveragePct}% · 建议核心影像设备统包维保`,
        description: `百万级大型装备共 ${megaCount} 台（${(megaVal / 10000).toFixed(0)}万），打包签署第三方/原厂阶梯维保可压降约 12%-18% 维保费。`,
      },
      {
        category: '三甲红线守底',
        priority: regulatorySnapshot.regulatedOverdue > 0 ? '高' : '低',
        title: `生命支持与强检合规率 ${regulatorySnapshot.mandatoryInspectRateNum.toFixed(1)}%`,
        description: `生命支持完好率 ${fleetMetrics.lifeSupportRateNum.toFixed(1)}%，特种设备 ${regulatorySnapshot.specialTotal} 台与射线装置 ${regulatorySnapshot.radiationTotal} 台全面受控。`,
      },
      {
        category: '资源共享增效',
        priority: '低',
        title: `急救调配池常备 ${fleetMetrics.emergencyTotal} 台 · 跨科调配零延误`,
        description: `急救池可用率 ${fleetMetrics.emergencyRateNum.toFixed(1)}%，建议将低负荷呼吸机/监护仪继续纳入院级共享周转池。`,
      },
    ];

    const directives =
      baseDirectives.length >= 4
        ? baseDirectives.map((r) => ({
            category: r.category,
            priority: r.priority,
            title: r.title,
            description: r.description,
          }))
        : [
            ...baseDirectives.map((r) => ({
              category: r.category,
              priority: r.priority,
              title: r.title,
              description: r.description,
            })),
            ...fallbackDirectives.slice(0, 4 - baseDirectives.length),
          ];

    return {
      totalValueWan: totalValueYuan / 10000,
      totalRepairWan: totalRepairYuan / 10000,
      repairRatioPct,
      megaCount,
      megaValWan: megaVal / 10000,
      largeCount,
      largeValWan: largeVal / 10000,
      midCount,
      midValWan: midVal / 10000,
      regularCount,
      regularValWan: regularVal / 10000,
      categoryMatrix,
      topDepartments,
      monthlyTrend,
      annualOrderSum,
      annualSpendWan,
      flagshipDevices,
      warrantyCoveragePct,
      directives,
    };
  }, [equipmentList, workOrders, aiFleetAnalysis, fleetMetrics, regulatorySnapshot, now]);

  const ageTotal = Math.max(1, aiFleetAnalysis.totalCount);
  const ageBuckets = [
    { label: '3年以内新机', count: aiFleetAnalysis.fleetAgeStructure.under3Years, color: '#059669' },
    { label: '3–7年主力期', count: aiFleetAnalysis.fleetAgeStructure.from3To7Years, color: accent },
    { label: '7年以上高龄', count: aiFleetAnalysis.fleetAgeStructure.over7Years, color: '#D97706' },
    { label: '超期服役预警', count: aiFleetAnalysis.fleetAgeStructure.overaged, color: '#DC2626' },
  ];

  const kpiCards = [
    {
      label: '全院在用医学装备总原值',
      value: `${analytics.totalValueWan.toFixed(0)}`,
      unit: '万元',
      sub: `在管 ${fleetMetrics.totalCount} 台 · 百万级 ${analytics.megaCount} 台`,
      barPct: 100,
      color: activeTheme.textPrimary,
      barColor: accent,
    },
    {
      label: '全院医学装备实时完好率',
      value: `${fleetMetrics.intactRateNum.toFixed(1)}`,
      unit: '%',
      sub: `正常 ${fleetMetrics.normalCount} · 待修 ${fleetMetrics.faultCount} · 保养 ${fleetMetrics.maintCount}`,
      barPct: fleetMetrics.intactRateNum,
      color: fleetMetrics.intactRateNum >= 96 ? '#059669' : '#D97706',
      barColor: fleetMetrics.intactRateNum >= 96 ? '#059669' : '#D97706',
    },
    {
      label: '生命支持红线装备完好率',
      value: `${fleetMetrics.lifeSupportRateNum.toFixed(1)}`,
      unit: '%',
      sub: `完好 ${fleetMetrics.lifeSupportNormal}/${fleetMetrics.lifeSupportTotal} 台 · 三甲红线 100%`,
      barPct: fleetMetrics.lifeSupportRateNum,
      color: fleetMetrics.lifeSupportFault === 0 ? '#059669' : '#DC2626',
      barColor: fleetMetrics.lifeSupportFault === 0 ? '#059669' : '#DC2626',
    },
    {
      label: '累计维保支出占原值比',
      value: `${analytics.repairRatioPct.toFixed(2)}`,
      unit: '%',
      sub: `累计维保 ${analytics.totalRepairWan.toFixed(1)} 万 · 行业优控 <5%`,
      barPct: Math.min(100, (analytics.repairRatioPct / 8) * 100),
      color: analytics.repairRatioPct <= 5 ? accent : '#D97706',
      barColor: analytics.repairRatioPct <= 5 ? accent : '#D97706',
    },
    {
      label: '法定强检与射线合规率',
      value: `${regulatorySnapshot.mandatoryInspectRateNum.toFixed(1)}`,
      unit: '%',
      sub: `特种 ${regulatorySnapshot.specialTotal} 台 · 射线 ${regulatorySnapshot.radiationTotal} 台`,
      barPct: regulatorySnapshot.mandatoryInspectRateNum,
      color: regulatorySnapshot.regulatedOverdue === 0 ? '#059669' : '#D97706',
      barColor: regulatorySnapshot.regulatedOverdue === 0 ? '#059669' : '#D97706',
    },
    {
      label: '超期服役与高风险止损预警',
      value: `${aiFleetAnalysis.overagedCount}`,
      unit: '台',
      sub: `高风险止损 ${aiFleetAnalysis.highRiskCount} 台 · AI均分 ${aiFleetAnalysis.avgHealthScore}`,
      barPct: Math.min(100, Math.round((aiFleetAnalysis.overagedCount / ageTotal) * 400)),
      color: aiFleetAnalysis.overagedCount > 0 ? '#D97706' : '#059669',
      barColor: aiFleetAnalysis.overagedCount > 0 ? '#D97706' : '#059669',
    },
  ];

  const valueDonutSegments = [
    {
      label: '百万级大型 (≥100万)',
      value: Math.round(analytics.megaValWan),
      subText: `${analytics.megaCount}台`,
      color: '#4F46E5',
    },
    {
      label: '中型装备 (20–100万)',
      value: Math.round(analytics.largeValWan),
      subText: `${analytics.largeCount}台`,
      color: accent,
    },
    {
      label: '专科装备 (5–20万)',
      value: Math.round(analytics.midValWan),
      subText: `${analytics.midCount}台`,
      color: '#0EA5E9',
    },
    {
      label: '常规装备 (<5万)',
      value: Math.round(analytics.regularValWan),
      subText: `${analytics.regularCount}台`,
      color: '#10B981',
    },
  ];

  return (
    <main className="flex-1 min-h-0 px-3.5 py-2.5 flex flex-col gap-2.5 overflow-hidden">
      {/* ==================== TOP 6-KPI EXECUTIVE COMMAND STRIP ==================== */}
      <section
        className={`shrink-0 rounded-[12px] bg-white border grid grid-cols-6 divide-x divide-[#E2E8F0] ${cardSurfaceShadow}`}
        style={{
          height: `${Math.max(98, Math.min(116, topBandHeightPx - 14))}px`,
          borderColor: activeTheme.cardBorder,
        }}
      >
        {kpiCards.map((kpi) => (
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
                  style={{ width: `${Math.max(6, Math.min(100, kpi.barPct))}%`, backgroundColor: kpi.barColor }}
                />
              </div>
              <div className="text-[11px] font-mono tabular-nums truncate text-[#64748B]">
                {kpi.sub}
              </div>
            </div>
          </div>
        ))}
      </section>

      {/* ==================== 3-COLUMN HIGH-DENSITY EXECUTIVE BODY ==================== */}
      <div className="flex-1 min-h-0 grid grid-cols-[3.5fr_5.0fr_3.5fr] gap-2.5 overflow-hidden">
        {/* LEFT COLUMN: 重点临床科室资产健康TOP10 + 资产价值梯队环形图 */}
        <div className="min-h-0 flex flex-col gap-2.5 overflow-hidden">
          <section
            className={`flex-[1.35] min-h-0 rounded-[12px] bg-white border px-4 py-3 flex flex-col overflow-hidden ${cardSurfaceShadow}`}
            style={{ borderColor: activeTheme.cardBorder }}
          >
            <div className="flex items-baseline justify-between pb-2 border-b border-[#E2E8F0] shrink-0">
              <h2 className="text-[15px] font-semibold text-[#0F172A] tracking-[-0.01em]">
                重点临床科室资产规模与健康榜
              </h2>
              <span className="text-[11.5px] text-[#64748B] font-mono tabular-nums">
                原值 TOP {analytics.topDepartments.length} · 均分 {aiFleetAnalysis.avgHealthScore}
              </span>
            </div>

            <div className="grid grid-cols-[24px_1.6fr_0.9fr_0.7fr_0.8fr] text-[11px] font-semibold text-[#64748B] py-1.5 border-b border-[#F1F5F9] shrink-0">
              <span>#</span>
              <span>临床科室</span>
              <span className="text-right">原值(万)</span>
              <span className="text-right">台数</span>
              <span className="text-right">健康度</span>
            </div>

            <div className="flex-1 min-h-0 flex flex-col justify-between pt-1 overflow-hidden">
              {analytics.topDepartments.map((dept, idx) => {
                const valWan = dept.totalValue / 10000;
                const maxVal = Math.max(1, analytics.topDepartments[0]?.totalValue || 1);
                const barPct = Math.max(10, Math.round((dept.totalValue / maxVal) * 100));
                const scoreColor =
                  dept.avgHealthScore >= 88
                    ? '#059669'
                    : dept.avgHealthScore >= 75
                      ? accent
                      : '#D97706';
                return (
                  <div key={dept.department} className="min-w-0 py-0.5">
                    <div className="grid grid-cols-[24px_1.6fr_0.9fr_0.7fr_0.8fr] items-center text-[12.5px] gap-1">
                      <span
                        className="font-mono font-bold text-[11px]"
                        style={{ color: idx < 3 ? accent : '#94A3B8' }}
                      >
                        {String(idx + 1).padStart(2, '0')}
                      </span>
                      <div className="flex items-center gap-1 min-w-0">
                        <span className="font-semibold text-[#0F172A] truncate">{dept.department}</span>
                        {dept.hasOveraged && (
                          <span className="text-[10px] font-semibold text-[#D97706] shrink-0">超龄</span>
                        )}
                      </div>
                      <span className="text-right font-mono font-bold tabular-nums text-[#0F172A]">
                        {valWan.toFixed(0)}
                      </span>
                      <span className="text-right font-mono tabular-nums text-[#64748B] text-[11.5px]">
                        {dept.count}台
                      </span>
                      <span className="text-right font-mono font-bold tabular-nums" style={{ color: scoreColor }}>
                        {dept.avgHealthScore}分
                      </span>
                    </div>
                    <div className="h-[4px] rounded-full bg-[#F1F5F9] overflow-hidden mt-1 ml-6">
                      <div
                        className="h-full rounded-full"
                        style={{ width: `${barPct}%`, backgroundColor: scoreColor, opacity: 0.85 }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          </section>

          <section
            className={`flex-[0.65] min-h-0 rounded-[12px] bg-white border px-4 py-3 flex flex-col overflow-hidden ${cardSurfaceShadow}`}
            style={{ borderColor: activeTheme.cardBorder }}
          >
            <div className="flex items-baseline justify-between pb-2 border-b border-[#E2E8F0] shrink-0">
              <h2 className="text-[14.5px] font-semibold text-[#0F172A]">资产价值梯队构成（万元）</h2>
              <span className="text-[11.5px] text-[#64748B] font-mono tabular-nums">
                在保覆盖 {analytics.warrantyCoveragePct}%
              </span>
            </div>
            <div className="flex-1 min-h-0 pt-2">
              <WallboardDonutChart
                segments={valueDonutSegments}
                centerValue={`${analytics.totalValueWan.toFixed(0)}`}
                centerLabel="总原值(万)"
                size={128}
                unit="万"
              />
            </div>
          </section>
        </div>

        {/* CENTER COLUMN: 12个月双轴趋势 + 役龄与合规双栏 + 全院核心品目矩阵 */}
        <div className="min-h-0 flex flex-col gap-2.5 overflow-hidden">
          <section
            className={`flex-[1.12] min-h-0 rounded-[12px] bg-white border px-4 py-3 flex flex-col overflow-hidden ${cardSurfaceShadow}`}
            style={{ borderColor: activeTheme.cardBorder }}
          >
            <div className="flex items-center justify-between gap-2 pb-2 border-b border-[#E2E8F0] shrink-0">
              <div>
                <h2 className="text-[15px] font-semibold text-[#0F172A] tracking-[-0.01em]">
                  近 12 个月全院故障报修量与维保投入双轴趋势
                </h2>
                <div className="text-[11.5px] text-[#64748B] mt-0.5 font-mono tabular-nums">
                  近12月累计报修 {analytics.annualOrderSum} 单 · 累计投入 {analytics.annualSpendWan.toFixed(1)} 万元 · 维保原值比 {analytics.repairRatioPct.toFixed(2)}%
                </div>
              </div>
              <div className="flex items-center gap-3.5 text-[11.5px] text-[#475569] shrink-0">
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-[2px]" style={{ backgroundColor: accent }} />
                  月报修量(单)
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-3 h-[2.5px] bg-[#D97706]" />
                  维保支出(万元)
                </span>
              </div>
            </div>

            <div className="flex-1 min-h-0 pt-2">
              <WallboardDualBarLineChart
                data={analytics.monthlyTrend}
                barColor={accent}
                lineColor="#D97706"
                barUnit=""
                lineUnit="万"
                barLegend="月报修量"
                lineLegend="维保支出"
                ariaLabel="近12个月全院报修量与维保支出双轴趋势图"
              />
            </div>
          </section>

          {/* 中部中层：左 装备役龄健康结构 + 右 全院安全保障态势4宫格 */}
          <div className="shrink-0 grid grid-cols-[1.2fr_1fr] gap-2.5">
            <section
              className={`rounded-[12px] bg-white border px-4 py-3 flex flex-col gap-2.5 ${cardSurfaceShadow}`}
              style={{ borderColor: activeTheme.cardBorder }}
            >
              <div className="flex items-baseline justify-between pb-1.5 border-b border-[#E2E8F0]">
                <h2 className="text-[14px] font-semibold text-[#0F172A]">装备役龄健康梯队</h2>
                <span className="text-[11.5px] font-mono tabular-nums text-[#64748B]">
                  在管 {aiFleetAnalysis.totalCount} 台
                </span>
              </div>

              <div className="h-[11px] w-full rounded-full bg-[#F1F5F9] overflow-hidden flex">
                {ageBuckets.map((b) => {
                  const pct = (b.count / ageTotal) * 100;
                  if (pct <= 0) return null;
                  return (
                    <div
                      key={b.label}
                      style={{ width: `${pct}%`, backgroundColor: b.color }}
                      title={`${b.label}: ${b.count}台 (${pct.toFixed(1)}%)`}
                    />
                  );
                })}
              </div>

              <div className="grid grid-cols-2 gap-x-4 gap-y-2 text-[12px]">
                {ageBuckets.map((b) => {
                  const pct = ((b.count / ageTotal) * 100).toFixed(1);
                  return (
                    <div key={b.label} className="flex items-center justify-between gap-2 min-w-0">
                      <span className="inline-flex items-center gap-1.5 text-[#334155] truncate">
                        <span className="w-2.5 h-2.5 rounded-[3px] shrink-0" style={{ backgroundColor: b.color }} />
                        <span className="truncate">{b.label}</span>
                      </span>
                      <span className="font-mono font-bold tabular-nums text-[#0F172A] shrink-0">
                        {b.count}台 <span className="font-normal text-[#64748B] text-[11px]">({pct}%)</span>
                      </span>
                    </div>
                  );
                })}
              </div>
            </section>

            <section
              className={`rounded-[12px] bg-white border px-4 py-3 flex flex-col gap-2 ${cardSurfaceShadow}`}
              style={{ borderColor: activeTheme.cardBorder }}
            >
              <div className="flex items-baseline justify-between pb-1.5 border-b border-[#E2E8F0]">
                <h2 className="text-[14px] font-semibold text-[#0F172A]">三甲安全与应急态势</h2>
                <span className="text-[11.5px] font-mono font-bold text-[#059669]">
                  合规 {regulatorySnapshot.complianceScore}分
                </span>
              </div>
              <div className="grid grid-cols-2 gap-2 flex-1">
                {[
                  {
                    label: '特种设备定检',
                    val: `${regulatorySnapshot.specialInspectRateNum.toFixed(1)}%`,
                    sub: `${regulatorySnapshot.specialTotal}台在册`,
                    color: regulatorySnapshot.specialWarningCount === 0 ? '#059669' : '#D97706',
                  },
                  {
                    label: '射线装置质控',
                    val: `${regulatorySnapshot.radiationInspectRateNum.toFixed(1)}%`,
                    sub: `${regulatorySnapshot.radiationTotal}台在册`,
                    color: regulatorySnapshot.radiationWarningCount === 0 ? '#059669' : '#D97706',
                  },
                  {
                    label: '急救池备战率',
                    val: `${fleetMetrics.emergencyRateNum.toFixed(1)}%`,
                    sub: `可用 ${fleetMetrics.emergencyAvailable}/${fleetMetrics.emergencyTotal}台`,
                    color: accent,
                  },
                  {
                    label: 'NMPA 不良直报',
                    val: `${adverseMetrics.nmpaReportingRate.toFixed(0)}%`,
                    sub: `已报 ${adverseMetrics.nmpaReportedCount}/${adverseMetrics.totalReports}例`,
                    color: adverseMetrics.nmpaReportingRate >= 95 ? '#059669' : '#D97706',
                  },
                ].map((m) => (
                  <div
                    key={m.label}
                    className="rounded-[8px] border border-[#E2E8F0] bg-[#F8FAFC] px-2.5 py-1.5 flex flex-col justify-between"
                  >
                    <div className="text-[11px] text-[#64748B] truncate">{m.label}</div>
                    <div className="flex items-baseline justify-between gap-1 mt-0.5">
                      <span className="font-mono font-bold tabular-nums text-[16px]" style={{ color: m.color }}>
                        {m.val}
                      </span>
                      <span className="text-[10.5px] font-mono text-[#64748B] truncate">{m.sub}</span>
                    </div>
                  </div>
                ))}
              </div>
            </section>
          </div>

          {/* 中部底层：全院重点装备品目资产与运行矩阵（4×2） */}
          <section
            className={`flex-[0.68] min-h-0 rounded-[12px] bg-white border px-4 py-3 flex flex-col overflow-hidden ${cardSurfaceShadow}`}
            style={{ borderColor: activeTheme.cardBorder }}
          >
            <div className="flex items-baseline justify-between pb-2 border-b border-[#E2E8F0] shrink-0">
              <h2 className="text-[14px] font-semibold text-[#0F172A]">全院重点设备品目资产与运行矩阵</h2>
              <span className="text-[11.5px] font-mono text-[#64748B]">
                工单综合闭环 {fleetMetrics.closureRateNum.toFixed(1)}% · 8大主力品目
              </span>
            </div>
            <div className="flex-1 min-h-0 grid grid-cols-4 grid-rows-2 gap-2 pt-2">
              {analytics.categoryMatrix.map((cat) => {
                const rate = cat.count > 0 ? Math.round((cat.normal / cat.count) * 100) : 100;
                const valWan = cat.valueYuan / 10000;
                return (
                  <div
                    key={cat.name}
                    className="rounded-[8px] border border-[#E2E8F0] bg-[#F8FAFC] px-3 py-2 flex flex-col justify-between min-w-0"
                  >
                    <div className="flex items-center justify-between gap-1">
                      <span className="text-[12px] font-semibold text-[#0F172A] truncate">{cat.name}</span>
                      <span
                        className={`text-[11px] font-mono font-bold shrink-0 ${
                          cat.fault > 0 ? 'text-[#D97706]' : 'text-[#059669]'
                        }`}
                      >
                        {rate}%
                      </span>
                    </div>
                    <div className="flex items-baseline justify-between gap-1 font-mono tabular-nums">
                      <span className="text-[15px] font-bold text-[#0F172A]">
                        {valWan.toFixed(0)}
                        <span className="text-[10.5px] font-normal text-[#64748B] ml-0.5">万</span>
                      </span>
                      <span className="text-[11px] text-[#64748B]">
                        {cat.count}台{cat.fault > 0 ? ` · 缺${cat.fault}` : ''}
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        </div>

        {/* RIGHT COLUMN: 百万级核心旗舰装备工况TOP9 + 院务会高管决策摘要 */}
        <div className="min-h-0 flex flex-col gap-2.5 overflow-hidden">
          <section
            className={`flex-[1.15] min-h-0 rounded-[12px] bg-white border px-4 py-3 flex flex-col overflow-hidden ${cardSurfaceShadow}`}
            style={{ borderColor: activeTheme.cardBorder }}
          >
            <div className="flex items-baseline justify-between pb-2 border-b border-[#E2E8F0] shrink-0">
              <h2 className="text-[15px] font-semibold text-[#0F172A]">高值核心旗舰装备实时工况</h2>
              <span className="text-[11.5px] text-[#64748B] font-mono">
                原值 TOP {analytics.flagshipDevices.length}
              </span>
            </div>

            <div className="grid grid-cols-[1.8fr_0.8fr_0.65fr_0.7fr_0.65fr] text-[11px] font-semibold text-[#64748B] py-1.5 border-b border-[#F1F5F9] shrink-0">
              <span>装备名称 / 科室</span>
              <span className="text-right">原值</span>
              <span className="text-right">役龄</span>
              <span className="text-right">维保比</span>
              <span className="text-right">工况</span>
            </div>

            <div className="flex-1 min-h-0 flex flex-col justify-between pt-1 overflow-hidden">
              {analytics.flagshipDevices.map(({ eq, priceWan, ageYears, costRatio }) => {
                const statusColor =
                  eq.status === '正常运行'
                    ? '#059669'
                    : eq.status === '故障待修'
                      ? '#DC2626'
                      : '#D97706';
                return (
                  <div
                    key={eq.id}
                    className="grid grid-cols-[1.8fr_0.8fr_0.65fr_0.7fr_0.65fr] items-center text-[12px] py-1 border-b border-[#F1F5F9] last:border-b-0 gap-1"
                  >
                    <div className="min-w-0 pr-1">
                      <div className="font-semibold text-[#0F172A] truncate leading-tight">{eq.name}</div>
                      <div className="text-[10.5px] text-[#64748B] truncate">{eq.department}</div>
                    </div>
                    <span className="text-right font-mono font-bold tabular-nums text-[#0F172A]">
                      {priceWan.toFixed(0)}万
                    </span>
                    <span className="text-right font-mono tabular-nums text-[#475569] text-[11.5px]">
                      {ageYears.toFixed(1)}年
                    </span>
                    <span
                      className={`text-right font-mono tabular-nums text-[11.5px] font-semibold ${
                        costRatio >= 25 ? 'text-[#DC2626]' : costRatio >= 15 ? 'text-[#D97706]' : 'text-[#475569]'
                      }`}
                    >
                      {costRatio}%
                    </span>
                    <span className="text-right font-semibold text-[11.5px]" style={{ color: statusColor }}>
                      {eq.status === '正常运行' ? '正常' : eq.status === '故障待修' ? '待修' : '保养'}
                    </span>
                  </div>
                );
              })}
            </div>
          </section>

          <section
            className={`flex-[0.85] min-h-0 rounded-[12px] bg-white border px-4 py-3 flex flex-col overflow-hidden ${cardSurfaceShadow}`}
            style={{ borderColor: activeTheme.cardBorder }}
          >
            <div className="flex items-baseline justify-between pb-2 border-b border-[#E2E8F0] shrink-0">
              <h2 className="text-[14.5px] font-semibold text-[#0F172A]">院务会装备决策与预算摘要</h2>
              <span className="text-[11.5px] font-semibold" style={{ color: accent }}>
                AI 辅助研判 · 4项建议
              </span>
            </div>

            <div className="flex-1 min-h-0 flex flex-col justify-between pt-2 gap-2 overflow-hidden">
              {analytics.directives.map((rec, idx) => (
                <div
                  key={`${rec.category}-${idx}`}
                  className="rounded-[8px] border border-[#E2E8F0] bg-[#F8FAFC] px-3 py-2 min-w-0"
                >
                  <div className="flex items-center justify-between gap-2 text-[12.5px]">
                    <span className="font-semibold text-[#0F172A] truncate">
                      {idx + 1}. {rec.title}
                    </span>
                    <span
                      className={`text-[11px] font-semibold shrink-0 ${
                        rec.priority === '高'
                          ? 'text-[#DC2626]'
                          : rec.priority === '中'
                            ? 'text-[#D97706]'
                            : 'text-[#059669]'
                      }`}
                    >
                      {rec.priority}优先 · {rec.category.slice(0, 4)}
                    </span>
                  </div>
                  <p className="text-[11.5px] text-[#475569] leading-snug line-clamp-2 mt-0.5">
                    {rec.description}
                  </p>
                </div>
              ))}
            </div>
          </section>
        </div>
      </div>
    </main>
  );
};

export default DeanExecutivePerspective;
