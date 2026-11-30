import React, { useEffect, useMemo, useState } from 'react';
import { MedicalEquipment } from '../../types';
import {
  EMERGENCY_LOAN_STORAGE_KEY,
  EMERGENCY_LOANS_UPDATED_EVENT,
  EmergencyLoanRecord,
  computeEmergencyReserveSnapshot,
  loadEmergencyLoans,
} from '../../utils/emergencyReserveData';

export interface EmergencyLifeSupportPanelProps {
  equipmentList: MedicalEquipment[];
  refreshTick: number;
  /** Compact mode when paired above the full-hospital panoramic floor heatmap */
  compact?: boolean;
}

const LifeSupportEmblem: React.FC<{ className?: string }> = ({ className = 'w-4 h-4' }) => (
  <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
    <path
      d="M12 20.2C12 20.2 4.5 15.6 4.5 9.6C4.5 6.8 6.65 4.8 9.2 4.8C10.65 4.8 11.55 5.45 12 6.2C12.45 5.45 13.35 4.8 14.8 4.8C17.35 4.8 19.5 6.8 19.5 9.6C19.5 15.6 12 20.2 12 20.2Z"
      stroke="currentColor"
      strokeWidth="1.65"
      strokeLinejoin="round"
    />
    <path
      d="M7.5 11.2H9.6L10.9 8.6L12.7 13.6L14 11.2H16.5"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </svg>
);

interface FleetCategorySpec {
  key: string;
  label: string;
  shortDesc: string;
  matcher: RegExp;
}

const CORE_LIFE_SUPPORT_FLEETS: FleetCategorySpec[] = [
  {
    key: 'ventilator',
    label: '呼吸机',
    shortDesc: '有创/无创/转运',
    matcher: /呼吸机|无创通气|有创通气|高流量湿化/i,
  },
  {
    key: 'defibrillator',
    label: '除颤仪/AED',
    shortDesc: '双相波除颤起搏',
    matcher: /除颤|AED|心肺复苏/i,
  },
  {
    key: 'monitor',
    label: '监护仪',
    shortDesc: '床旁/遥测/转运',
    matcher: /监护仪|心电监护|生命体征监护/i,
  },
  {
    key: 'infusion_pump',
    label: '输液/注射泵',
    shortDesc: '微量精准输注',
    matcher: /输液泵|注射泵|微量泵|肠内营养泵/i,
  },
  {
    key: 'anesthesia',
    label: '麻醉机',
    shortDesc: '手术室生命维持',
    matcher: /麻醉机|麻醉工作站/i,
  },
  {
    key: 'critical_support',
    label: '血透/急救辅助',
    shortDesc: '血透/吸引/控温/便携超声',
    matcher:
      /血透|血液透析|血液净化|CRRT|电动吸引|控温毯|亚低温|床旁.*超声|掌上.*超声|便携.*超声|ECMO|洗胃机/i,
  },
];

function compactDeviceLabel(name: string): string {
  return name
    .replace(/\(.*?\)|（.*?）/g, '')
    .replace(/危重症无创\/有创一体化/g, '')
    .replace(/便携式急救/g, '')
    .replace(/双相波/g, '')
    .replace(/多参数生命体征/g, '多参数')
    .replace(/掌上\/便携式床旁彩色超声诊断仪/g, '床旁超声')
    .replace(/便携式彩色多普勒超声诊断系统/g, '便携超声')
    .replace(/移动式应急/g, '')
    .replace(/全自动医用升降温/g, '')
    .replace(/智能容积式/g, '')
    .replace(/双通道智能微量/g, '微量')
    .replace(/起搏监护仪/g, '监护仪')
    .trim();
}

function compactDepartmentName(dept: string): string {
  return dept
    .replace('呼吸与危重症医学科', '呼吸危重症科')
    .replace('内分泌风湿肾病科', '内分泌肾病科')
    .replace(/医学科$/, '科');
}

export const EmergencyLifeSupportPanel: React.FC<EmergencyLifeSupportPanelProps> = ({
  equipmentList,
  refreshTick,
  compact = false,
}) => {
  const [loanRecords, setLoanRecords] = useState<EmergencyLoanRecord[]>(() => loadEmergencyLoans());

  useEffect(() => {
    setLoanRecords(loadEmergencyLoans());
  }, [refreshTick]);

  useEffect(() => {
    const syncLoans = () => setLoanRecords(loadEmergencyLoans());
    const onStorage = (e: StorageEvent) => {
      if (!e.key || e.key === EMERGENCY_LOAN_STORAGE_KEY) {
        syncLoans();
      }
    };
    window.addEventListener('storage', onStorage);
    window.addEventListener(EMERGENCY_LOANS_UPDATED_EVENT, syncLoans);
    return () => {
      window.removeEventListener('storage', onStorage);
      window.removeEventListener(EMERGENCY_LOANS_UPDATED_EVENT, syncLoans);
    };
  }, []);

  const analytics = useMemo(() => {
    const activeAssets = equipmentList.filter((e) => e.status !== '停用/报废');
    // 与「应急调配中心」100% 共用同一份实时快照与口径
    const snapshot = computeEmergencyReserveSnapshot(equipmentList, loanRecords);

    const fleets = CORE_LIFE_SUPPORT_FLEETS.map((spec) => {
      const matchedAll = activeAssets.filter((eq) =>
        spec.matcher.test(`${eq.name} ${eq.level1Category || ''} ${eq.level2Category || ''}`)
      );
      const faultCount = matchedAll.filter((eq) => eq.status === '故障待修').length;
      const maintCount = matchedAll.filter((eq) => eq.status === '维护保养中').length;
      const total = matchedAll.length;
      const normal = Math.max(0, total - faultCount - maintCount);
      const intactPct = total > 0 ? ((total - faultCount) / total) * 100 : 100;

      const reserveInCat = snapshot.pool.filter((eq) =>
        spec.matcher.test(`${eq.name} ${eq.level1Category || ''} ${eq.level2Category || ''}`)
      );
      const reserveReady = reserveInCat.filter(
        (eq) => eq.status === '正常运行' && !snapshot.activeLoanByEqId.has(eq.id)
      ).length;
      const reserveLentCount = reserveInCat.filter((eq) =>
        snapshot.activeLoanByEqId.has(eq.id)
      ).length;

      return {
        ...spec,
        total,
        normal,
        faultCount,
        maintCount,
        intactPct,
        reserveTotal: reserveInCat.length,
        reserveReady,
        reserveLentCount,
      };
    });

    const totalLifeSupport = fleets.reduce((sum, f) => sum + f.total, 0);
    const totalLifeSupportFault = fleets.reduce((sum, f) => sum + f.faultCount, 0);
    const lifeSupportIntactPct =
      totalLifeSupport > 0
        ? ((totalLifeSupport - totalLifeSupportFault) / totalLifeSupport) * 100
        : 100;

    const reserveTotal = snapshot.stats.total;
    const readyPct = reserveTotal > 0 ? (snapshot.stats.available / reserveTotal) * 100 : 0;
    const lentPct = reserveTotal > 0 ? (snapshot.stats.borrowed / reserveTotal) * 100 : 0;
    const maintPct = reserveTotal > 0 ? (snapshot.stats.maintenance / reserveTotal) * 100 : 0;

    return {
      snapshot,
      reserveTotal,
      fleets,
      totalLifeSupport,
      totalLifeSupportFault,
      lifeSupportIntactPct,
      readyPct,
      lentPct,
      maintPct,
    };
  }, [equipmentList, loanRecords, refreshTick]);

  const { stats, departmentGroups } = analytics.snapshot;

  const poolReadinessLevel: 'high' | 'medium' | 'low' =
    analytics.readyPct >= 45 ? 'high' : analytics.readyPct >= 25 ? 'medium' : 'low';

  if (compact) {
    return (
      <div className="bg-white border border-[#E5E5EA] rounded-[16px] shadow-[0_2px_10px_rgba(15,23,42,0.035)] shrink-0 flex flex-col overflow-hidden">
        {/* Compact Apple Header — synced 1:1 with EmergencyReserveView KPIs */}
        <div className="px-3 py-2 border-b border-[#E5E5EA] bg-[#FBFBFD] flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <div className="w-6 h-6 rounded-[7px] bg-[#0071E3] text-white flex items-center justify-center shrink-0">
              <LifeSupportEmblem className="w-3.5 h-3.5" />
            </div>
            <div className="flex items-baseline gap-1.5 min-w-0">
              <h2 className="text-[14px] font-semibold text-[#1D1D1F] tracking-[-0.015em] truncate">
                急救生命支持 · 应急调配池
              </h2>
              <span className="text-[10px] text-[#86868B] truncate">
                同步调配中心
              </span>
            </div>
          </div>

          <div className="flex items-center gap-1.5 text-[10.5px] font-mono tabular-nums shrink-0">
            <span
              className={`font-semibold ${
                poolReadinessLevel === 'high'
                  ? 'text-[#15803D]'
                  : poolReadinessLevel === 'medium'
                    ? 'text-[#B45309]'
                    : 'text-[#D70015]'
              }`}
              title={`应急库现货可借 ${stats.available} 台 / 在册总数 ${stats.total} 台`}
            >
              现货 {stats.available}/{stats.total}
            </span>
            <span className="text-[#D1D1D6]">·</span>
            <span className="text-[#0071E3] font-semibold">在借 {stats.borrowed}台</span>
            {stats.overdueCount > 0 && (
              <>
                <span className="text-[#D1D1D6]">·</span>
                <span className="text-[#D70015] font-semibold">超期 {stats.overdueCount}台</span>
              </>
            )}
            {stats.maintenance > 0 && (
              <>
                <span className="text-[#D1D1D6]">·</span>
                <span className="text-[#7C3AED] font-semibold">维保 {stats.maintenance}台</span>
              </>
            )}
          </div>
        </div>

        {/* Body: Segmented Bar + 3x2 Core Fleets + Full-Sync Clinical Loan Distribution */}
        <div className="px-3 py-2 space-y-2">
          {/* Thin Apple Segmented Capacity Bar */}
          <div className="h-[4px] w-full rounded-full bg-[#E5E5EA] overflow-hidden flex gap-[1.5px]">
            {analytics.readyPct > 0 && (
              <div
                className="h-full rounded-l-full"
                style={{
                  width: `${analytics.readyPct}%`,
                  background: 'linear-gradient(90deg, #34C759 0%, #16A34A 100%)',
                }}
              />
            )}
            {analytics.lentPct > 0 && (
              <div
                className="h-full"
                style={{
                  width: `${analytics.lentPct}%`,
                  background: 'linear-gradient(90deg, #0071E3 0%, #38BDF8 100%)',
                }}
              />
            )}
            {analytics.maintPct > 0 && (
              <div
                className="h-full rounded-r-full bg-[#AF52DE]"
                style={{ width: `${analytics.maintPct}%` }}
              />
            )}
          </div>

          {/* 3x2 Six Core Life-Support Fleets Matrix */}
          <div className="grid grid-cols-3 gap-1.5">
            {analytics.fleets.map((fleet) => {
              const hasFault = fleet.faultCount > 0;
              return (
                <div
                  key={fleet.key}
                  className={`rounded-[9px] border px-2 py-1.5 flex flex-col justify-between gap-1 ${
                    hasFault
                      ? 'bg-[#FFF7F7] border-[#FECACA]'
                      : 'bg-[#F5F5F7]/75 border-[#E5E5EA]'
                  }`}
                  title={`${fleet.label}：全院在用 ${fleet.normal}/${fleet.total} 台，故障 ${fleet.faultCount} 台；应急库现货 ${fleet.reserveReady}/${fleet.reserveTotal} 台（外借 ${fleet.reserveLentCount} 台）`}
                >
                  <div className="flex items-center justify-between gap-1">
                    <span className="text-[10.5px] font-semibold text-[#1D1D1F] truncate">
                      {fleet.label}
                    </span>
                    <span
                      className={`text-[9px] font-mono tabular-nums font-semibold shrink-0 ${
                        hasFault ? 'text-[#D70015]' : 'text-[#15803D]'
                      }`}
                    >
                      {hasFault ? `修${fleet.faultCount}` : `${fleet.intactPct.toFixed(0)}%`}
                    </span>
                  </div>

                  <div className="flex items-baseline justify-between gap-1 font-mono tabular-nums">
                    <div className="flex items-baseline gap-0.5">
                      <span className="text-[14px] font-semibold tracking-[-0.02em] text-[#1D1D1F] leading-none">
                        {fleet.normal}
                      </span>
                      <span className="text-[9px] text-[#86868B]">/{fleet.total}</span>
                    </div>
                    <span
                      className={`text-[9px] font-semibold shrink-0 ${
                        fleet.reserveReady > 0
                          ? 'text-[#15803D]'
                          : fleet.reserveTotal > 0
                            ? 'text-[#B45309]'
                            : 'text-[#86868B] font-sans'
                      }`}
                    >
                      {fleet.reserveTotal > 0
                        ? fleet.reserveReady > 0
                          ? `现货${fleet.reserveReady}/${fleet.reserveTotal}`
                          : `全借0/${fleet.reserveTotal}`
                        : '科室专配'}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Clinical Emergency Loan Tracking — 100% synced by department from EmergencyReserveView */}
          <div className="pt-1.5 border-t border-[#F2F2F7]">
            <div className="flex items-center justify-between text-[10px] mb-1">
              <span className="font-semibold text-[#0071E3]">临床应急借调去向</span>
              <span className="font-mono tabular-nums text-[#6E6E73]">
                {stats.borrowed}台在借 · {stats.lentDeptsCount}科
                {stats.overdueCount > 0 ? ` · ${stats.overdueCount}台超期` : ''}
              </span>
            </div>

            {departmentGroups.length > 0 ? (
              <div className="grid grid-cols-2 gap-1.5">
                {departmentGroups.slice(0, 6).map((grp) => {
                  const hasOverdue = grp.overdueCount > 0;
                  const deviceSummary = grp.items
                    .map((item) => compactDeviceLabel(item.loan.equipmentName || item.device.name))
                    .join(' · ');
                  const tooltipDetail = grp.items
                    .map(
                      (item) =>
                        `${item.loan.equipmentName} (${item.loan.equipmentModel}) | 借出 ${item.loan.borrowTime} | 已用 ${item.daysElapsed}天${item.isOverdue ? ` [超期${item.daysOverdue}天]` : ''}`
                    )
                    .join('\n');

                  return (
                    <div
                      key={grp.department}
                      className={`rounded-[8px] border px-2 py-1 min-w-0 flex flex-col gap-0.5 ${
                        hasOverdue
                          ? 'bg-[#FFF5F5] border-[#FECACA]'
                          : 'bg-[#F5F5F7]/85 border-[#E5E5EA]'
                      }`}
                      title={`${grp.department}（共借用 ${grp.count} 台）\n${tooltipDetail}`}
                    >
                      <div className="flex items-center justify-between gap-1">
                        <div className="flex items-center gap-1 min-w-0">
                          <span className="text-[10px] font-semibold text-[#1D1D1F] truncate">
                            {compactDepartmentName(grp.department)}
                          </span>
                          <span className="text-[9px] font-mono tabular-nums text-[#6E6E73] shrink-0">
                            {grp.count}台
                          </span>
                        </div>
                        <span
                          className={`text-[8.5px] font-mono tabular-nums font-semibold shrink-0 ${
                            hasOverdue ? 'text-[#D70015]' : 'text-[#0071E3]'
                          }`}
                        >
                          {hasOverdue ? `超期${grp.overdueCount}台` : '在用'}
                        </span>
                      </div>
                      <div className="text-[9px] text-[#6E6E73] truncate leading-tight">
                        {deviceSummary}
                      </div>
                    </div>
                  );
                })}
              </div>
            ) : (
              <div className="rounded-[7px] bg-[#F5F5F7] px-2.5 py-1.5 text-[10px] text-[#86868B] text-center">
                暂无临床借调，应急调配中心 {stats.total} 台备机全部在库
              </div>
            )}
          </div>
        </div>
      </div>
    );
  }

  // Full-height standalone layout
  return (
    <div className="bg-white border border-[#E5E5EA] rounded-[18px] shadow-[0_2px_12px_rgba(15,23,42,0.04)] flex-1 min-h-0 flex flex-col overflow-hidden">
      <div className="px-3.5 py-2.5 border-b border-[#E5E5EA] bg-[#FBFBFD] shrink-0 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <div className="w-7 h-7 rounded-[9px] bg-[#0071E3] text-white flex items-center justify-center shrink-0">
            <LifeSupportEmblem className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <h2 className="text-[14.5px] font-semibold text-[#1D1D1F] tracking-[-0.02em] truncate leading-tight">
              急救生命支持 · 应急调配池
            </h2>
            <div className="text-[10px] text-[#6E6E73] truncate mt-0.5">
              实时同步应急调配中心 · 三甲 100% 完好红线
            </div>
          </div>
        </div>
        <div className="text-right shrink-0 font-mono tabular-nums">
          <div className="text-[12px] font-semibold text-[#15803D]">
            现货 {stats.available}/{stats.total}台
          </div>
        </div>
      </div>

      <div className="p-3.5 flex-1 min-h-0 overflow-hidden flex flex-col gap-3">
        <div className="grid grid-cols-2 gap-2">
          {analytics.fleets.map((fleet) => (
            <div
              key={fleet.key}
              className="rounded-[11px] border border-[#E5E5EA] bg-[#FAFBFD] px-2.5 py-2 flex flex-col justify-between gap-1"
            >
              <div className="flex items-center justify-between text-[12px]">
                <span className="font-semibold text-[#1D1D1F]">{fleet.label}</span>
                <span className="font-mono text-[10px] font-semibold text-[#15803D]">
                  {fleet.intactPct.toFixed(0)}%
                </span>
              </div>
              <div className="flex items-baseline justify-between font-mono tabular-nums">
                <span className="text-[18px] font-semibold text-[#1D1D1F]">
                  {fleet.normal}/{fleet.total}
                </span>
                <span className="text-[10px] text-[#15803D] font-semibold">
                  库备 {fleet.reserveReady}/{fleet.reserveTotal}台
                </span>
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};

export default EmergencyLifeSupportPanel;
