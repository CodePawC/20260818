import React, { useMemo } from 'react';
import {
  UserCheck,
  Printer,
  ShieldCheck,
  Activity,
  HeartPulse,
  GraduationCap,
  Building2,
  AlertTriangle,
  CheckCircle2,
  Clock,
  RefreshCw,
  FileCheck2
} from 'lucide-react';
import type {
  DosimeterCycleStatus,
  DosimeterExchangeRecord,
  RadiationExamConclusion,
  RadiationExamType,
  RadiationOnboardingApplication,
  RadiationProtectiveGearItem,
  RadiationSiteRoom,
  RadiationTrainingSession,
  RadiationWorkerDossier,
  RadiationWorkerStatus
} from '../../../types/radiationSafetyTypes';

interface RadiationSelfProfileViewProps {
  worker: RadiationWorkerDossier | null;
  dosimeters: DosimeterExchangeRecord[];
  trainingSessions: RadiationTrainingSession[];
  rooms: RadiationSiteRoom[];
  protectiveGear: RadiationProtectiveGearItem[];
  onboardingApplications?: RadiationOnboardingApplication[];
  currentUserName?: string;
  currentEmployeeNo?: string;
  currentDepartment?: string;
  onRefresh?: () => void;
  refreshing?: boolean;
}

const WORKER_STATUS_LABEL: Record<RadiationWorkerStatus, { text: string; cls: string }> = {
  active: { text: '在岗放射工作', cls: 'text-emerald-700' },
  probation: { text: '待岗/准入办理中', cls: 'text-amber-700' },
  pregnancy_leave: { text: '孕期/哺乳期依法调离', cls: 'text-sky-700' },
  resigned: { text: '已离岗/调出', cls: 'text-slate-500' }
};

const EXAM_TYPE_LABEL: Record<RadiationExamType, string> = {
  pre_job: '岗前体检',
  on_job: '在岗定期体检',
  off_job: '离岗体检',
  emergency: '应急/复查体检'
};

const EXAM_CONCLUSION_LABEL: Record<RadiationExamConclusion, { text: string; cls: string }> = {
  qualified: { text: '合格 · 可从事放射工作', cls: 'text-emerald-700' },
  conditional: { text: '限制条件从事', cls: 'text-amber-700' },
  temporarily_unfit: { text: '暂时不宜从事放射工作', cls: 'text-sky-700' },
  unfit_transfer: { text: '不宜从事 · 建议调离', cls: 'text-rose-700' }
};

const DOSIMETER_STATUS_LABEL: Record<DosimeterCycleStatus, { text: string; cls: string }> = {
  pending_issue: { text: '待领取新剂量计', cls: 'text-amber-700' },
  wearing: { text: '佩戴监测中', cls: 'text-emerald-700' },
  pending_collect: { text: '周期已满 · 请交回防护办', cls: 'text-rose-700' },
  sent_to_lab: { text: '已送检第三方机构', cls: 'text-sky-700' },
  reported: { text: '已出具剂量读数报告', cls: 'text-slate-700' },
  lost_reissued: { text: '遗失/损坏已补发', cls: 'text-slate-500' }
};

function calcDaysUntil(dateStr?: string): number | null {
  if (!dateStr) return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(dateStr.trim());
  if (!m) return null;
  const target = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  if (Number.isNaN(target.getTime())) return null;
  return Math.ceil((target.getTime() - Date.now()) / (24 * 60 * 60 * 1000));
}

export const RadiationSelfProfileView: React.FC<RadiationSelfProfileViewProps> = ({
  worker,
  dosimeters,
  trainingSessions,
  rooms,
  protectiveGear,
  onboardingApplications = [],
  currentUserName,
  currentEmployeeNo,
  currentDepartment,
  onRefresh,
  refreshing = false
}) => {
  const sortedDosimeters = useMemo(
    () => [...dosimeters].sort((a, b) => (b.quarter > a.quarter ? 1 : -1)),
    [dosimeters]
  );

  const currentDosimeter = sortedDosimeters[0] || null;

  const dosePercent = useMemo(() => {
    if (!worker) return 0;
    const limit = worker.annualLimitMsV || 20;
    return Math.min(100, Math.round((worker.annualCumulativeDoseMsV / limit) * 1000) / 10);
  }, [worker]);

  const examDaysLeft = calcDaysUntil(worker?.nextHealthExamDate);
  const certDaysLeft = calcDaysUntil(worker?.trainingCertValidUntil);
  const dosimeterDaysLeft = calcDaysUntil(currentDosimeter?.cycleEndDate);

  if (!worker) {
    return (
      <div className="space-y-4">
        <div className="bg-white border border-slate-200 rounded-xl p-8 text-center space-y-3">
          <div className="w-12 h-12 rounded-xl bg-slate-100 border border-slate-200 text-slate-500 mx-auto flex items-center justify-center">
            <UserCheck className="w-6 h-6" />
          </div>
          <h3 className="text-base font-semibold text-slate-900">
            暂未查询到您的放射工作人员职业健康档案
          </h3>
          <p className="text-xs text-slate-500 max-w-lg mx-auto leading-relaxed">
            当前登录账号：{currentUserName || '职工'}
            {currentEmployeeNo ? `（工号 ${currentEmployeeNo}）` : ''}
            {currentDepartment ? ` · ${currentDepartment}` : ''}。
            本页面仅供已建档的放射工作人员查阅本人个人剂量监测记录、职业健康体检档案、培训合格证书及工作机房防护信息。
            如您拟进入放射诊疗岗位，请联系所在科室主任发起「新进放射工作人员入职准入申请」，经防护办四项核验通过后系统将自动为您建立个人档案。
          </p>
        </div>

        {onboardingApplications.length > 0 && (
          <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
            <h4 className="text-sm font-semibold text-slate-900 flex items-center gap-2">
              <FileCheck2 className="w-4 h-4 text-sky-600" />
              <span>我的入职准入申请进度</span>
            </h4>
            <div className="space-y-3">
              {onboardingApplications.map(app => (
                <div key={app.id} className="p-3.5 border border-slate-200 rounded-lg bg-slate-50/60 text-xs space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="font-semibold text-slate-900">
                      {app.applicantName} · {app.department} · {app.roleTitle}
                    </div>
                    <span
                      className={`font-semibold ${
                        app.status === 'approved'
                          ? 'text-emerald-700'
                          : app.status === 'rejected'
                          ? 'text-rose-700'
                          : 'text-amber-700'
                      }`}
                    >
                      {app.status === 'approved'
                        ? '已核验通过建档'
                        : app.status === 'rejected'
                        ? '已退回补正'
                        : '防护办核验审批中'}
                    </span>
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[11px]">
                    <div className={app.gateChecklist.preJobExamPassed ? 'text-emerald-700' : 'text-slate-500'}>
                      {app.gateChecklist.preJobExamPassed ? '✓' : '○'} 岗前职业健康体检
                    </div>
                    <div className={app.gateChecklist.radiationTrainingPassed ? 'text-emerald-700' : 'text-slate-500'}>
                      {app.gateChecklist.radiationTrainingPassed ? '✓' : '○'} 辐射防护培训考核
                    </div>
                    <div className={app.gateChecklist.initialDosimeterIssued ? 'text-emerald-700' : 'text-slate-500'}>
                      {app.gateChecklist.initialDosimeterIssued ? '✓' : '○'} 首期个人剂量计配发
                    </div>
                    <div className={app.gateChecklist.radiologyCertVerified ? 'text-emerald-700' : 'text-slate-500'}>
                      {app.gateChecklist.radiologyCertVerified ? '✓' : '○'} 放射工作人员证核验
                    </div>
                  </div>
                  {app.reviewComment && (
                    <div className="text-slate-600">审核意见：{app.reviewComment}</div>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    );
  }

  const statusMeta = WORKER_STATUS_LABEL[worker.status] || WORKER_STATUS_LABEL.active;
  const overInvestigation = worker.annualCumulativeDoseMsV >= 5;

  return (
    <div className="space-y-4">
      {/* 1. 个人身份与法定证照抬头 */}
      <div className="bg-white border border-slate-200 rounded-xl p-5">
        <div className="flex flex-col md:flex-row md:items-start justify-between gap-4 pb-4 border-b border-slate-100">
          <div className="space-y-1.5 min-w-0">
            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
              <h2 className="text-lg font-semibold text-slate-900">{worker.staffName}</h2>
              <span className="text-xs font-mono text-slate-500">{worker.employeeNo}</span>
              <span className="text-xs text-slate-400">·</span>
              <span className="text-xs font-medium text-slate-700">{worker.department}</span>
              <span className="text-xs text-slate-400">·</span>
              <span className="text-xs text-slate-700">{worker.roleTitle}</span>
              <span className="text-xs text-slate-400">·</span>
              <span className={`text-xs font-semibold ${statusMeta.cls}`}>{statusMeta.text}</span>
            </div>
            <div className="text-xs text-slate-500 flex flex-wrap items-center gap-x-4 gap-y-1">
              <span>放射类别：{worker.radiationCategory}</span>
              <span>主工作机房：{worker.primaryRoomName}</span>
              <span className="font-mono tabular-nums">入放射岗日期：{worker.hireDate}</span>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0 print:hidden">
            {onRefresh && (
              <button
                type="button"
                onClick={onRefresh}
                className="px-3 py-1.5 border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 rounded-lg text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
                <span>刷新档案</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => window.print()}
              className="px-3.5 py-1.5 bg-slate-900 hover:bg-slate-800 text-white rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
            >
              <Printer className="w-3.5 h-3.5" />
              <span>打印本人职业档案</span>
            </button>
          </div>
        </div>

        {/* 证照与关键到期提醒行 */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 pt-4 text-xs">
          <div className="border border-slate-200 rounded-lg p-3 bg-slate-50/60">
            <div className="text-[11px] text-slate-500">《放射工作人员证》编号</div>
            <div className="font-mono font-semibold text-slate-900 mt-1 break-all">
              {worker.radiologyCertNo}
            </div>
            {worker.radiologyCertIssueDate && (
              <div className="text-[11px] text-slate-400 font-mono mt-0.5">
                发证：{worker.radiologyCertIssueDate}
              </div>
            )}
          </div>

          <div className="border border-slate-200 rounded-lg p-3 bg-slate-50/60">
            <div className="text-[11px] text-slate-500">当前佩戴个人剂量计</div>
            <div className="font-mono font-semibold text-slate-900 mt-1">
              {worker.currentBadgeNo || '暂未配发'}
            </div>
            <div className="text-[11px] text-slate-500 mt-0.5">
              {currentDosimeter ? (
                <span className={DOSIMETER_STATUS_LABEL[currentDosimeter.status]?.cls}>
                  {DOSIMETER_STATUS_LABEL[currentDosimeter.status]?.text}
                </span>
              ) : (
                '按 90 天周期换发'
              )}
            </div>
          </div>

          <div className="border border-slate-200 rounded-lg p-3 bg-slate-50/60">
            <div className="text-[11px] text-slate-500">下次职业健康体检到期</div>
            <div className="font-mono tabular-nums font-semibold text-slate-900 mt-1">
              {worker.nextHealthExamDate}
            </div>
            <div
              className={`text-[11px] mt-0.5 font-medium ${
                examDaysLeft !== null && examDaysLeft <= 60 ? 'text-amber-700' : 'text-emerald-700'
              }`}
            >
              {examDaysLeft === null
                ? '正常受控'
                : examDaysLeft < 0
                ? `已超期 ${Math.abs(examDaysLeft)} 天，请尽快预约体检`
                : examDaysLeft <= 60
                ? `剩余 ${examDaysLeft} 天，请准备复查`
                : `距复查 ${examDaysLeft} 天`}
            </div>
          </div>

          <div className="border border-slate-200 rounded-lg p-3 bg-slate-50/60">
            <div className="text-[11px] text-slate-500">辐射安全培训合格证效期</div>
            <div className="font-mono tabular-nums font-semibold text-slate-900 mt-1">
              {worker.trainingCertValidUntil || '待录入'}
            </div>
            <div
              className={`text-[11px] mt-0.5 ${
                certDaysLeft !== null && certDaysLeft <= 90 ? 'text-amber-700 font-medium' : 'text-slate-500'
              }`}
            >
              {worker.trainingCertNo ? `证号 ${worker.trainingCertNo}` : '暂无培训证号'}
            </div>
          </div>
        </div>
      </div>

      {/* 2. 个人剂量监测总览与历史读数 */}
      <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Activity className="w-4 h-4 text-slate-700" />
            <h3 className="text-sm font-semibold text-slate-900">本人个人剂量监测档案（90天周期）</h3>
          </div>
          {overInvestigation && (
            <span className="text-xs font-semibold text-rose-700 inline-flex items-center gap-1">
              <AlertTriangle className="w-3.5 h-3.5" />
              年累计剂量已达院内 5 mSv 调查水平，请严格规范佩戴铅衣与剂量计
            </span>
          )}
        </div>

        {/* 剂量指标与限值进度 */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
          <div className="border border-slate-200 rounded-lg p-3.5">
            <div className="text-[11px] text-slate-500">本年度累计个人剂量 Hp(10)</div>
            <div className="flex items-baseline justify-between mt-1">
              <span
                className={`text-xl font-semibold font-mono tabular-nums ${
                  overInvestigation ? 'text-rose-700' : 'text-slate-900'
                }`}
              >
                {worker.annualCumulativeDoseMsV.toFixed(2)}{' '}
                <span className="text-xs font-normal text-slate-500">mSv</span>
              </span>
              <span className="text-[11px] text-slate-400 font-mono tabular-nums">
                年限值 {worker.annualLimitMsV} mSv
              </span>
            </div>
            <div className="mt-2.5 h-2 bg-slate-100 rounded-full overflow-hidden relative">
              <div
                className={`h-full rounded-full ${overInvestigation ? 'bg-rose-600' : 'bg-sky-600'}`}
                style={{ width: `${Math.max(2, dosePercent)}%` }}
              />
              {/* 5 mSv 调查水平刻度线 (25%) */}
              <div
                className="absolute top-0 bottom-0 w-0.5 bg-amber-500"
                style={{ left: '25%' }}
                title="院内调查水平 5 mSv"
              />
            </div>
            <div className="flex items-center justify-between text-[10px] text-slate-400 font-mono mt-1">
              <span>0 mSv</span>
              <span className="text-amber-600">5 mSv 调查线</span>
              <span>{worker.annualLimitMsV} mSv</span>
            </div>
          </div>

          <div className="border border-slate-200 rounded-lg p-3.5">
            <div className="text-[11px] text-slate-500">最近季度读数 / 生涯累计剂量</div>
            <div className="mt-1 flex items-baseline gap-3">
              <span className="text-xl font-semibold font-mono tabular-nums text-slate-900">
                {worker.quarterDoseMsV.toFixed(2)} <span className="text-xs font-normal text-slate-500">mSv</span>
              </span>
              <span className="text-xs text-slate-500 font-mono">({worker.latestQuarter})</span>
            </div>
            <div className="text-[11px] text-slate-500 mt-2 font-mono tabular-nums">
              职业生涯总累计：{worker.lifetimeCumulativeDoseMsV.toFixed(2)} mSv
            </div>
          </div>

          <div className="border border-slate-200 rounded-lg p-3.5">
            <div className="text-[11px] text-slate-500">当前周期剂量计换发倒计时</div>
            {currentDosimeter ? (
              <>
                <div className="mt-1 font-semibold text-slate-900 font-mono">
                  {currentDosimeter.quarter} · {currentDosimeter.badgeNo}
                </div>
                <div className="text-[11px] text-slate-500 mt-1 font-mono tabular-nums">
                  佩戴周期：{currentDosimeter.cycleStartDate} 至 {currentDosimeter.cycleEndDate}
                </div>
                <div className="text-[11px] mt-1 inline-flex items-center gap-1 text-slate-600">
                  <Clock className="w-3 h-3 text-slate-400" />
                  {dosimeterDaysLeft !== null && currentDosimeter.status !== 'reported'
                    ? dosimeterDaysLeft < 0
                      ? `已超 90 天周期 ${Math.abs(dosimeterDaysLeft)} 天，请立即交回换发`
                      : `距离本季到期回收还有 ${dosimeterDaysLeft} 天`
                    : DOSIMETER_STATUS_LABEL[currentDosimeter.status]?.text}
                </div>
              </>
            ) : (
              <div className="text-slate-400 mt-2">暂无当前季度配发记录</div>
            )}
          </div>
        </div>

        {/* 历史剂量读数表 */}
        <div className="border border-slate-200 rounded-lg overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs border-collapse">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 font-semibold">
                  <th className="py-2 px-3.5 whitespace-nowrap">监测季度</th>
                  <th className="py-2 px-3.5 whitespace-nowrap">剂量计编号</th>
                  <th className="py-2 px-3.5 text-right whitespace-nowrap">深部个人剂量 Hp(10)</th>
                  <th className="py-2 px-3.5 whitespace-nowrap">检测机构</th>
                  <th className="py-2 px-3.5 whitespace-nowrap">报告出具日期</th>
                  <th className="py-2 px-3.5">复核/调查说明</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {(worker.doseHistory || []).length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-8 text-center text-slate-400">
                      暂无已出报告的历史个人剂量读数
                    </td>
                  </tr>
                ) : (
                  worker.doseHistory.map((item, idx) => (
                    <tr key={`${item.quarter}-${idx}`} className="hover:bg-slate-50/70">
                      <td className="py-2.5 px-3.5 font-mono font-medium text-slate-900">
                        {item.quarter}
                      </td>
                      <td className="py-2.5 px-3.5 font-mono text-slate-700">{item.badgeNo}</td>
                      <td
                        className={`py-2.5 px-3.5 text-right font-mono tabular-nums font-semibold ${
                          item.overInvestigation || item.doseMsV >= 1.25
                            ? 'text-rose-700'
                            : 'text-slate-900'
                        }`}
                      >
                        {item.doseMsV.toFixed(2)} mSv
                      </td>
                      <td className="py-2.5 px-3.5 text-slate-600">
                        {item.agencyName || '山东省职业卫生与放射防护检测中心'}
                      </td>
                      <td className="py-2.5 px-3.5 font-mono tabular-nums text-slate-500">
                        {item.measuredAt}
                      </td>
                      <td className="py-2.5 px-3.5 text-slate-600">
                        {item.investigationNote || (item.overInvestigation ? '达到调查水平已复核' : '正常受控')}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {/* 3. 本人职业健康体检档案 + 培训考核记录 */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* 职业健康体检 */}
        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold text-slate-900 flex items-center gap-2">
              <HeartPulse className="w-4 h-4 text-rose-600" />
              <span>本人职业健康体检记录</span>
            </h3>
            <span className="text-xs text-slate-500 font-mono tabular-nums">
              共 {worker.healthExams.length} 次
            </span>
          </div>

          {worker.healthExams.length === 0 ? (
            <div className="py-8 text-center text-xs text-slate-400">暂无体检档案记录</div>
          ) : (
            <div className="space-y-2.5">
              {worker.healthExams.map(exam => {
                const cMeta = EXAM_CONCLUSION_LABEL[exam.conclusion] || EXAM_CONCLUSION_LABEL.qualified;
                return (
                  <div
                    key={exam.id}
                    className="border border-slate-200 rounded-lg p-3.5 text-xs space-y-1.5"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-semibold text-slate-900">
                        {EXAM_TYPE_LABEL[exam.examType] || '职业健康体检'}
                        <span className="font-mono text-slate-500 font-normal ml-2">
                          {exam.examDate}
                        </span>
                      </span>
                      <span className={`font-semibold ${cMeta.cls}`}>{cMeta.text}</span>
                    </div>
                    <div className="text-[11px] text-slate-500 flex flex-wrap gap-x-3 gap-y-0.5">
                      <span>检查机构：{exam.hospitalName}</span>
                      <span className="font-mono">报告号：{exam.reportNo}</span>
                      {exam.nextExamDate && (
                        <span className="font-mono">下次复查：{exam.nextExamDate}</span>
                      )}
                    </div>
                    {exam.abnormalFindings && (
                      <div className="text-[11px] text-slate-600 bg-slate-50 rounded px-2.5 py-1.5 border border-slate-100">
                        检查摘要：{exam.abnormalFindings}
                      </div>
                    )}
                    {exam.doctorOpinion && (
                      <div className="text-[11px] text-slate-600">主检建议：{exam.doctorOpinion}</div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* 培训与考核记录 */}
        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold text-slate-900 flex items-center gap-2">
              <GraduationCap className="w-4 h-4 text-sky-600" />
              <span>本人辐射安全培训与考核记录</span>
            </h3>
            <span className="text-xs text-slate-500 font-mono tabular-nums">
              共 {trainingSessions.length} 场
            </span>
          </div>

          {trainingSessions.length === 0 ? (
            <div className="py-8 text-center text-xs text-slate-400">
              暂无本人辐射防护培训考核记录
            </div>
          ) : (
            <div className="space-y-2.5">
              {trainingSessions.map(session => {
                const me = session.attendees[0];
                return (
                  <div
                    key={session.id}
                    className="border border-slate-200 rounded-lg p-3.5 text-xs space-y-1.5"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="font-semibold text-slate-900 leading-snug">{session.title}</div>
                      {me && (
                        <span
                          className={`font-semibold whitespace-nowrap shrink-0 ${
                            me.passed ? 'text-emerald-700' : 'text-rose-700'
                          }`}
                        >
                          {me.passed ? '考核合格' : '待补考'}
                        </span>
                      )}
                    </div>
                    <div className="text-[11px] text-slate-500 flex flex-wrap gap-x-3 gap-y-0.5">
                      <span className="font-mono">{session.trainingDate}</span>
                      <span>主办：{session.organizer}</span>
                      <span className="font-mono">{session.durationHours} 学时</span>
                    </div>
                    {me && (
                      <div className="pt-1 flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] font-mono tabular-nums text-slate-700">
                        <span>理论：{me.theoryScore} 分</span>
                        <span>实操：{me.practicalScore} 分</span>
                        {me.certNo && <span>合格证：{me.certNo}</span>}
                        {me.certValidUntil && <span>有效期至：{me.certValidUntil}</span>}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* 4. 工作机房防护与铅衣设施概况 */}
      {rooms.length > 0 && (
        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
          <div className="flex items-center gap-2">
            <Building2 className="w-4 h-4 text-slate-700" />
            <h3 className="text-sm font-semibold text-slate-900">所在机房放射防护设施与铅衣状态</h3>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
            {rooms.map(room => {
              const roomGear = protectiveGear.filter(g => g.roomId === room.id);
              return (
                <div key={room.id} className="border border-slate-200 rounded-lg p-3.5 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <div className="font-semibold text-slate-900">
                      {room.roomName}
                      <span className="text-slate-400 font-mono font-normal ml-1.5">
                        ({room.roomCode})
                      </span>
                    </div>
                    <span
                      className={`font-semibold ${
                        room.shieldingConclusion === '合格' && room.interlockStatus === '正常'
                          ? 'text-emerald-700'
                          : 'text-amber-700'
                      }`}
                    >
                      {room.shieldingConclusion === '合格' && room.interlockStatus === '正常'
                        ? '防护安全正常'
                        : '存在待关注项'}
                    </span>
                  </div>
                  <div className="text-[11px] text-slate-600 grid grid-cols-2 gap-1.5">
                    <span>墙/门铅当量：{room.leadEquivalentWall} / {room.leadEquivalentDoor}</span>
                    <span className="font-mono">屏蔽检测至：{room.nextShieldingTestDate}</span>
                    <span>
                      门机联锁：{room.interlockStatus} · 警示灯：{room.warningLightStatus}
                    </span>
                    <span>通风排风：{room.ventilationStatus}</span>
                  </div>
                  {roomGear.length > 0 && (
                    <div className="pt-2 border-t border-slate-100 space-y-1 text-[11px] text-slate-600">
                      {roomGear.map(g => (
                        <div key={g.id} className="flex items-center justify-between">
                          <span>
                            {g.gearName}（{g.leadEquivalent} × {g.quantity}）
                          </span>
                          <span
                            className={
                              g.condition === '完好' ? 'text-emerald-700 font-medium' : 'text-amber-700 font-medium'
                            }
                          >
                            {g.condition}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {worker.notes && (
        <div className="bg-slate-50 border border-slate-200 rounded-xl px-4 py-3 text-xs text-slate-600 flex items-center gap-2">
          <ShieldCheck className="w-4 h-4 text-slate-500 shrink-0" />
          <span>放射防护办备注：{worker.notes}</span>
        </div>
      )}
    </div>
  );
};
