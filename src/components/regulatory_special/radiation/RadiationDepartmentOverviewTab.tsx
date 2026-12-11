import React, { useMemo, useState } from 'react';
import {
  Users,
  UserPlus,
  Search,
  Eye,
  AlertTriangle,
  ShieldCheck,
  Building2,
  X,
  HeartPulse,
  Activity,
  GraduationCap
} from 'lucide-react';
import type {
  DosimeterCycleStatus,
  DosimeterExchangeRecord,
  RadiationOnboardingApplication,
  RadiationSiteRoom,
  RadiationTrainingSession,
  RadiationWorkerDossier,
  RadiationWorkerStatus
} from '../../../types/radiationSafetyTypes';

interface RadiationDepartmentOverviewTabProps {
  departmentName: string;
  workers: RadiationWorkerDossier[];
  dosimeters: DosimeterExchangeRecord[];
  activeQuarter: string;
  rooms: RadiationSiteRoom[];
  onboardingApplications: RadiationOnboardingApplication[];
  trainingSessions: RadiationTrainingSession[];
  onJumpToOnboarding: () => void;
  onJumpToDosimeter?: () => void;
}

const WORKER_STATUS_META: Record<RadiationWorkerStatus, { label: string; cls: string }> = {
  active: { label: '在岗', cls: 'text-emerald-700' },
  probation: { label: '待岗核验', cls: 'text-amber-700' },
  pregnancy_leave: { label: '孕期调离', cls: 'text-sky-700' },
  resigned: { label: '离岗', cls: 'text-slate-400' }
};

const DOSIMETER_STATUS_SHORT: Record<DosimeterCycleStatus, { label: string; cls: string }> = {
  pending_issue: { label: '待领取', cls: 'text-amber-700' },
  wearing: { label: '佩戴中', cls: 'text-emerald-700' },
  pending_collect: { label: '待回收', cls: 'text-rose-700' },
  sent_to_lab: { label: '已送检', cls: 'text-sky-700' },
  reported: { label: '已出报告', cls: 'text-slate-700' },
  lost_reissued: { label: '已补发', cls: 'text-slate-500' }
};

function daysLeft(dateStr?: string): number | null {
  if (!dateStr) return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(dateStr.trim());
  if (!m) return null;
  const dt = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  if (Number.isNaN(dt.getTime())) return null;
  return Math.ceil((dt.getTime() - Date.now()) / (24 * 60 * 60 * 1000));
}

export const RadiationDepartmentOverviewTab: React.FC<RadiationDepartmentOverviewTabProps> = ({
  departmentName,
  workers,
  dosimeters,
  activeQuarter,
  rooms,
  onboardingApplications,
  trainingSessions,
  onJumpToOnboarding,
  onJumpToDosimeter
}) => {
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [inspectWorker, setInspectWorker] = useState<RadiationWorkerDossier | null>(null);

  const activeDosimeterByWorker = useMemo(() => {
    const map = new Map<string, DosimeterExchangeRecord>();
    for (const d of dosimeters) {
      if (d.quarter === activeQuarter) {
        map.set(d.workerId, d);
      }
    }
    return map;
  }, [dosimeters, activeQuarter]);

  const filteredWorkers = useMemo(() => {
    const q = search.trim().toLowerCase();
    return workers.filter(w => {
      if (statusFilter !== 'all' && w.status !== statusFilter) return false;
      if (q) {
        const hay = `${w.staffName} ${w.employeeNo} ${w.roleTitle} ${w.primaryRoomName} ${w.radiologyCertNo}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [workers, statusFilter, search]);

  const metrics = useMemo(() => {
    const activeCount = workers.filter(w => w.status === 'active').length;
    const doseAlert = workers.filter(w => w.status === 'active' && w.annualCumulativeDoseMsV >= 5).length;
    const examAlert = workers.filter(w => {
      if (w.status !== 'active') return false;
      const d = daysLeft(w.nextHealthExamDate);
      return d !== null && d <= 60;
    }).length;
    const pendingOnboarding = onboardingApplications.filter(a => a.status === 'pending_review').length;
    const activeQuarterDosimeters = dosimeters.filter(d => d.quarter === activeQuarter);
    const pendingDosimeters = activeQuarterDosimeters.filter(
      d => d.status === 'pending_issue' || d.status === 'pending_collect'
    ).length;

    return {
      total: workers.length,
      activeCount,
      doseAlert,
      examAlert,
      pendingOnboarding,
      pendingDosimeters
    };
  }, [workers, dosimeters, activeQuarter, onboardingApplications]);

  const inspectWorkerTrainings = useMemo(() => {
    if (!inspectWorker) return [];
    return trainingSessions
      .map(s => {
        const row = s.attendees.find(
          a =>
            a.workerId === inspectWorker.id ||
            (a.employeeNo && a.employeeNo === inspectWorker.employeeNo) ||
            a.name === inspectWorker.staffName
        );
        return row ? { session: s, attendee: row } : null;
      })
      .filter((x): x is { session: RadiationTrainingSession; attendee: RadiationTrainingSession['attendees'][number] } => Boolean(x));
  }, [inspectWorker, trainingSessions]);

  if (workers.length === 0) {
    return (
      <div className="bg-white border border-slate-200 rounded-xl p-8 text-center space-y-3">
        <div className="w-12 h-12 rounded-xl bg-slate-100 border border-slate-200 text-slate-500 mx-auto flex items-center justify-center">
          <Users className="w-6 h-6" />
        </div>
        <h3 className="text-base font-semibold text-slate-900">
          {departmentName} 当前暂无在册放射工作人员
        </h3>
        <p className="text-xs text-slate-500 max-w-md mx-auto leading-relaxed">
          本科室目前未登记涉电离辐射工作人员。如本科室计划新开展放射诊疗项目或新进放射工作人员，可直接在此发起入职准入申请。
        </p>
        <div className="pt-1">
          <button
            type="button"
            onClick={onJumpToOnboarding}
            className="px-4 py-2 bg-slate-900 hover:bg-slate-800 text-white rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
          >
            <UserPlus className="w-3.5 h-3.5" />
            <span>发起本科室新进放射人员入职申请</span>
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* 科室汇总头部 */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-sm font-semibold text-slate-900">
              {departmentName} · 放射工作人员在岗与合规概况
            </h3>
            <span className="text-xs text-slate-500">
              · 在册 {metrics.total} 人（在岗 {metrics.activeCount} 人）
            </span>
          </div>
          <p className="text-xs text-slate-500 mt-1">
            实时掌握本科室放射工作人员持证、本季（{activeQuarter}）个人剂量计佩戴回收、年累计剂量及职业健康体检到期情况。
          </p>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          {onJumpToDosimeter && metrics.pendingDosimeters > 0 && (
            <button
              type="button"
              onClick={onJumpToDosimeter}
              className="px-3 py-1.5 border border-amber-200 bg-amber-50 hover:bg-amber-100 text-amber-800 rounded-lg text-xs font-medium cursor-pointer whitespace-nowrap shrink-0"
            >
              处理本季待领/待收剂量计 ({metrics.pendingDosimeters})
            </button>
          )}
          <button
            type="button"
            onClick={onJumpToOnboarding}
            className="px-3.5 py-1.5 bg-slate-900 hover:bg-slate-800 text-white rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
          >
            <UserPlus className="w-3.5 h-3.5" />
            <span>发起新进人员入职申请</span>
          </button>
        </div>
      </div>

      {/* 科室 5 项核心指标 */}
      <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
        <div className="bg-white border border-slate-200 rounded-xl px-4 py-3">
          <div className="text-[11px] text-slate-500">本科室在岗放射人员</div>
          <div className="text-xl font-semibold text-slate-900 font-mono tabular-nums mt-1">
            {metrics.activeCount}
            <span className="text-xs font-normal text-slate-400 ml-1">/ {metrics.total}人</span>
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl px-4 py-3">
          <div className="text-[11px] text-slate-500">{activeQuarter} 待领/待收剂量计</div>
          <div className={`text-xl font-semibold font-mono tabular-nums mt-1 ${metrics.pendingDosimeters > 0 ? 'text-amber-700' : 'text-emerald-700'}`}>
            {metrics.pendingDosimeters} <span className="text-xs font-normal text-slate-400">枚</span>
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl px-4 py-3">
          <div className="text-[11px] text-slate-500">年剂量 ≥ 5mSv 关注</div>
          <div className={`text-xl font-semibold font-mono tabular-nums mt-1 ${metrics.doseAlert > 0 ? 'text-rose-700' : 'text-emerald-700'}`}>
            {metrics.doseAlert} <span className="text-xs font-normal text-slate-400">人</span>
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl px-4 py-3">
          <div className="text-[11px] text-slate-500">体检60天内临期/超期</div>
          <div className={`text-xl font-semibold font-mono tabular-nums mt-1 ${metrics.examAlert > 0 ? 'text-amber-700' : 'text-emerald-700'}`}>
            {metrics.examAlert} <span className="text-xs font-normal text-slate-400">人</span>
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl px-4 py-3">
          <div className="text-[11px] text-slate-500">本科室放射机房 / 待审入职</div>
          <div className="text-xl font-semibold text-slate-900 font-mono tabular-nums mt-1">
            {rooms.length}
            <span className="text-xs font-normal text-slate-400 mx-1">间</span>
            {metrics.pendingOnboarding > 0 && (
              <span className="text-xs font-medium text-sky-700">· {metrics.pendingOnboarding}人待审</span>
            )}
          </div>
        </div>
      </div>

      {/* 搜索筛选栏 */}
      <div className="bg-white border border-slate-200 rounded-xl p-3 flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex flex-wrap items-center gap-1.5">
          {[
            { key: 'all', label: `全部人员 (${workers.length})` },
            { key: 'active', label: `在岗 (${workers.filter(w => w.status === 'active').length})` },
            { key: 'pregnancy_leave', label: `孕期调离 (${workers.filter(w => w.status === 'pregnancy_leave').length})` },
            { key: 'resigned', label: `离岗 (${workers.filter(w => w.status === 'resigned').length})` }
          ].map(tab => (
            <button
              key={tab.key}
              type="button"
              onClick={() => setStatusFilter(tab.key)}
              className={`px-2.5 py-1.5 rounded-lg text-xs font-medium transition cursor-pointer whitespace-nowrap shrink-0 ${
                statusFilter === tab.key
                  ? 'bg-slate-900 text-white'
                  : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="relative">
          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-2" />
          <input
            type="text"
            value={search}
            onChange={e => setSearch(e.target.value)}
            placeholder="搜索姓名、工号、机房、证号..."
            className="pl-8 pr-3 py-1.5 bg-slate-50 border border-slate-200 rounded-lg text-xs w-56 text-slate-800 outline-none focus:border-slate-400"
          />
        </div>
      </div>

      {/* 本科室放射工作人员总览表 */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs border-collapse">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 font-semibold">
                <th className="py-2.5 px-4 whitespace-nowrap">姓名 / 工号</th>
                <th className="py-2.5 px-4 whitespace-nowrap">岗位与主工作机房</th>
                <th className="py-2.5 px-4 whitespace-nowrap">法定证照</th>
                <th className="py-2.5 px-4 whitespace-nowrap">{activeQuarter} 剂量计状态</th>
                <th className="py-2.5 px-4 whitespace-nowrap">本年累计剂量</th>
                <th className="py-2.5 px-4 whitespace-nowrap">体检下次复查</th>
                <th className="py-2.5 px-4 text-right whitespace-nowrap">操作</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredWorkers.map(w => {
                const statusMeta = WORKER_STATUS_META[w.status] || WORKER_STATUS_META.active;
                const dos = activeDosimeterByWorker.get(w.id);
                const dosMeta = dos ? DOSIMETER_STATUS_SHORT[dos.status] : null;
                const examRemain = daysLeft(w.nextHealthExamDate);
                const pct = Math.min(100, Math.round((w.annualCumulativeDoseMsV / (w.annualLimitMsV || 20)) * 100));
                const isOver5 = w.annualCumulativeDoseMsV >= 5;

                return (
                  <tr key={w.id} className="hover:bg-slate-50/70 transition-colors">
                    <td className="py-3 px-4 whitespace-nowrap">
                      <div className="font-semibold text-slate-900 flex items-center gap-1.5">
                        <span>{w.staffName}</span>
                        <span className={`text-[11px] font-medium ${statusMeta.cls}`}>
                          · {statusMeta.label}
                        </span>
                      </div>
                      <div className="text-[11px] font-mono text-slate-400 mt-0.5">
                        {w.employeeNo} · {w.gender}
                      </div>
                    </td>

                    <td className="py-3 px-4">
                      <div className="font-medium text-slate-800">{w.roleTitle}</div>
                      <div className="text-[11px] text-slate-500 mt-0.5">{w.primaryRoomName}</div>
                    </td>

                    <td className="py-3 px-4">
                      <div className="font-mono text-[11px] text-slate-800">{w.radiologyCertNo}</div>
                      <div className="text-[11px] text-slate-500 mt-0.5 font-mono">
                        培训证至：{w.trainingCertValidUntil || '未登记'}
                      </div>
                    </td>

                    <td className="py-3 px-4 whitespace-nowrap">
                      {dos && dosMeta ? (
                        <>
                          <div className="font-mono text-[11px] text-slate-800">{dos.badgeNo}</div>
                          <div className={`text-[11px] font-semibold mt-0.5 ${dosMeta.cls}`}>
                            {dosMeta.label}
                            <span className="text-slate-400 font-normal ml-1">
                              ({dos.badgeType})
                            </span>
                          </div>
                        </>
                      ) : (
                        <span className="text-slate-400">{w.currentBadgeNo || '未配发'}</span>
                      )}
                    </td>

                    <td className="py-3 px-4 whitespace-nowrap min-w-[140px]">
                      <div className="flex items-center justify-between font-mono tabular-nums">
                        <span className={`font-semibold ${isOver5 ? 'text-rose-700' : 'text-slate-900'}`}>
                          {w.annualCumulativeDoseMsV.toFixed(2)} mSv
                        </span>
                        {isOver5 && (
                          <span className="text-[10px] font-semibold text-rose-700 inline-flex items-center gap-0.5">
                            <AlertTriangle className="w-3 h-3" />
                            超5mSv
                          </span>
                        )}
                      </div>
                      <div className="mt-1 h-1.5 bg-slate-100 rounded-full overflow-hidden">
                        <div
                          className={`h-full rounded-full ${isOver5 ? 'bg-rose-600' : 'bg-sky-600'}`}
                          style={{ width: `${Math.max(4, pct)}%` }}
                        />
                      </div>
                    </td>

                    <td className="py-3 px-4 whitespace-nowrap">
                      <div className="font-mono tabular-nums text-slate-800">{w.nextHealthExamDate}</div>
                      <div
                        className={`text-[11px] mt-0.5 ${
                          examRemain !== null && examRemain <= 60
                            ? 'text-amber-700 font-medium'
                            : 'text-emerald-700'
                        }`}
                      >
                        {examRemain === null
                          ? '正常'
                          : examRemain < 0
                          ? `超期 ${Math.abs(examRemain)} 天`
                          : examRemain <= 60
                          ? `剩 ${examRemain} 天临期`
                          : '受控有效'}
                      </div>
                    </td>

                    <td className="py-3 px-4 text-right whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => setInspectWorker(w)}
                        className="px-2.5 py-1 border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 rounded-md text-xs font-medium inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Eye className="w-3.5 h-3.5" />
                        <span>查看档案</span>
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* 本科室机房安全摘要 */}
      {rooms.length > 0 && (
        <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-3">
          <div className="flex items-center gap-2 text-xs font-semibold text-slate-800">
            <Building2 className="w-4 h-4 text-slate-600" />
            <span>本科室涉放射机房防护状态（{rooms.length} 间）</span>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2.5 text-xs">
            {rooms.map(rm => (
              <div
                key={rm.id}
                className="border border-slate-200 rounded-lg p-3 flex flex-col justify-between gap-1.5"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-slate-900 truncate">{rm.roomName}</span>
                  <span
                    className={`font-semibold whitespace-nowrap shrink-0 ${
                      rm.shieldingConclusion === '合格' && rm.interlockStatus === '正常'
                        ? 'text-emerald-700'
                        : 'text-amber-700'
                    }`}
                  >
                    {rm.shieldingConclusion} · 联锁{rm.interlockStatus}
                  </span>
                </div>
                <div className="text-[11px] text-slate-500 flex items-center justify-between font-mono">
                  <span>{rm.roomCode}</span>
                  <span>屏蔽检测至 {rm.nextShieldingTestDate}</span>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* 个人详细档案只读抽屉 */}
      {inspectWorker && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/45 flex justify-end"
          onClick={() => setInspectWorker(null)}
        >
          <div
            className="bg-white w-full max-w-2xl h-full overflow-y-auto border-l border-slate-200 shadow-2xl flex flex-col"
            onClick={e => e.stopPropagation()}
          >
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between sticky top-0 bg-white z-10">
              <div>
                <h4 className="text-sm font-semibold text-slate-900">
                  {inspectWorker.staffName} · 放射工作人员职业健康档案
                </h4>
                <div className="text-[11px] text-slate-500 font-mono mt-0.5">
                  {inspectWorker.employeeNo} · {inspectWorker.department} · {inspectWorker.roleTitle}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setInspectWorker(null)}
                className="p-1.5 text-slate-400 hover:text-slate-700 rounded cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-5 text-xs">
              {/* 基础信息 */}
              <div className="grid grid-cols-2 gap-3 p-3.5 bg-slate-50 rounded-lg border border-slate-200">
                <div>
                  <span className="text-slate-500">主工作机房：</span>
                  <span className="font-medium text-slate-900">{inspectWorker.primaryRoomName}</span>
                </div>
                <div>
                  <span className="text-slate-500">放射类别：</span>
                  <span className="font-medium text-slate-900">{inspectWorker.radiationCategory}</span>
                </div>
                <div>
                  <span className="text-slate-500">放射工作人员证：</span>
                  <span className="font-mono text-slate-900">{inspectWorker.radiologyCertNo}</span>
                </div>
                <div>
                  <span className="text-slate-500">培训合格证效期：</span>
                  <span className="font-mono text-slate-900">
                    {inspectWorker.trainingCertValidUntil || '待更新'}
                  </span>
                </div>
                <div>
                  <span className="text-slate-500">年累计 / 生涯剂量：</span>
                  <span className="font-mono font-semibold text-slate-900">
                    {inspectWorker.annualCumulativeDoseMsV.toFixed(2)} /{' '}
                    {inspectWorker.lifetimeCumulativeDoseMsV.toFixed(2)} mSv
                  </span>
                </div>
                <div>
                  <span className="text-slate-500">当前剂量计：</span>
                  <span className="font-mono text-slate-900">{inspectWorker.currentBadgeNo}</span>
                </div>
              </div>

              {/* 历次剂量读数 */}
              <div className="space-y-2">
                <div className="font-semibold text-slate-800 flex items-center gap-1.5">
                  <Activity className="w-3.5 h-3.5 text-sky-600" />
                  <span>历史个人剂量监测记录</span>
                </div>
                <div className="border border-slate-200 rounded-lg overflow-hidden">
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="bg-slate-50 border-b border-slate-200 text-slate-600">
                        <th className="py-2 px-3">季度</th>
                        <th className="py-2 px-3">剂量计号</th>
                        <th className="py-2 px-3 text-right">Hp(10) mSv</th>
                        <th className="py-2 px-3">日期</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {(inspectWorker.doseHistory || []).map((d, i) => (
                        <tr key={i}>
                          <td className="py-2 px-3 font-mono">{d.quarter}</td>
                          <td className="py-2 px-3 font-mono">{d.badgeNo}</td>
                          <td className="py-2 px-3 text-right font-mono font-semibold">
                            {d.doseMsV.toFixed(2)}
                          </td>
                          <td className="py-2 px-3 font-mono text-slate-500">{d.measuredAt}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* 体检历史 */}
              <div className="space-y-2">
                <div className="font-semibold text-slate-800 flex items-center gap-1.5">
                  <HeartPulse className="w-3.5 h-3.5 text-rose-600" />
                  <span>职业健康体检历史</span>
                </div>
                <div className="space-y-2">
                  {inspectWorker.healthExams.map(ex => (
                    <div key={ex.id} className="p-3 border border-slate-200 rounded-lg space-y-1">
                      <div className="flex items-center justify-between font-medium">
                        <span className="font-mono text-slate-900">{ex.examDate} · {ex.hospitalName}</span>
                        <span className="text-emerald-700">{ex.conclusion === 'qualified' ? '合格' : ex.conclusion}</span>
                      </div>
                      <div className="text-[11px] text-slate-500 font-mono">报告号：{ex.reportNo}</div>
                      {ex.doctorOpinion && <div className="text-[11px] text-slate-600">{ex.doctorOpinion}</div>}
                    </div>
                  ))}
                </div>
              </div>

              {/* 培训考核 */}
              <div className="space-y-2">
                <div className="font-semibold text-slate-800 flex items-center gap-1.5">
                  <GraduationCap className="w-3.5 h-3.5 text-sky-600" />
                  <span>辐射防护培训考核记录</span>
                </div>
                {inspectWorkerTrainings.length === 0 ? (
                  <div className="text-slate-400">暂无培训考核记录</div>
                ) : (
                  <div className="space-y-2">
                    {inspectWorkerTrainings.map(({ session, attendee }) => (
                      <div key={session.id} className="p-3 border border-slate-200 rounded-lg space-y-1">
                        <div className="flex items-center justify-between">
                          <span className="font-medium text-slate-900">{session.title}</span>
                          <span className={attendee.passed ? 'text-emerald-700 font-semibold' : 'text-rose-700 font-semibold'}>
                            {attendee.passed ? '合格' : '未通过'}
                          </span>
                        </div>
                        <div className="text-[11px] text-slate-500 font-mono">
                          {session.trainingDate} · 理论 {attendee.theoryScore} / 实操 {attendee.practicalScore}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {inspectWorker.notes && (
                <div className="p-3 bg-slate-50 border border-slate-200 rounded-lg text-slate-600 flex items-start gap-2">
                  <ShieldCheck className="w-4 h-4 text-slate-500 shrink-0 mt-0.5" />
                  <span>{inspectWorker.notes}</span>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
