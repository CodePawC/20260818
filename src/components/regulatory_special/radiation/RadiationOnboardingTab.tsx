import React, { useMemo, useState } from 'react';
import {
  CheckCircle2,
  ClipboardCheck,
  Clock,
  Plus,
  Search,
  UserPlus,
  X,
  XCircle
} from 'lucide-react';
import type { AuthUser } from '../../../types';
import type {
  OnboardingAppStatus,
  OnboardingGateChecklist,
  RadiationOnboardingApplication,
  RadiationSiteRoom
} from '../../../types/radiationSafetyTypes';

interface RadiationOnboardingTabProps {
  applications: RadiationOnboardingApplication[];
  rooms: RadiationSiteRoom[];
  activeQuarter: string;
  currentUser?: AuthUser;
  canManage: boolean;
  onRefresh: () => Promise<void>;
  showToast?: (message: string, type?: 'success' | 'warning' | 'error' | 'info') => void;
}

const STATUS_META: Record<OnboardingAppStatus, { label: string; textClass: string }> = {
  pending_review: { label: '待防护办审核与四项核验', textClass: 'text-amber-700' },
  approved: { label: '已批准并自动建档', textClass: 'text-emerald-700' },
  rejected: { label: '已驳回待补正', textClass: 'text-rose-600' }
};

export const RadiationOnboardingTab: React.FC<RadiationOnboardingTabProps> = ({
  applications,
  rooms,
  activeQuarter,
  currentUser,
  canManage,
  onRefresh,
  showToast
}) => {
  const [keyword, setKeyword] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | OnboardingAppStatus>('all');
  const [isSubmitting, setIsSubmitting] = useState(false);

  // 发起新进放射工作人员入职申请弹窗
  const [isApplyOpen, setIsApplyOpen] = useState(false);
  const [applicantName, setApplicantName] = useState('');
  const [employeeNo, setEmployeeNo] = useState('');
  const [gender, setGender] = useState<'男' | '女'>('男');
  const [phone, setPhone] = useState('');
  const [department, setDepartment] = useState(currentUser?.departmentName || '医学影像科');
  const [roleTitle, setRoleTitle] = useState('新进放射技师');
  const [radiationCategory, setRadiationCategory] = useState('X射线影像诊断');
  const [targetRoomName, setTargetRoomName] = useState(rooms[0]?.roomName || '');
  const [plannedStartDate, setPlannedStartDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [previousHistory, setPreviousHistory] = useState('无既往职业性电离辐射接触史。');
  const [applyExamPassed, setApplyExamPassed] = useState(true);
  const [applyExamDate, setApplyExamDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [applyExamAgency, setApplyExamAgency] = useState('日照市职业病防治院');
  const [applyExamReportNo, setApplyExamReportNo] = useState('');

  // 防护办审核与四项准入核验抽屉
  const [reviewApp, setReviewApp] = useState<RadiationOnboardingApplication | null>(null);
  const [gateDraft, setGateDraft] = useState<OnboardingGateChecklist>({
    preJobExamPassed: false,
    radiationTrainingPassed: false,
    initialDosimeterIssued: false,
    radiologyCertVerified: false
  });
  const [reviewComment, setReviewComment] = useState('');

  const filteredApps = useMemo(() => {
    const q = keyword.trim().toLowerCase();
    return applications.filter(a => {
      if (statusFilter !== 'all' && a.status !== statusFilter) return false;
      if (q) {
        const hay = `${a.id} ${a.applicantName} ${a.employeeNo} ${a.department} ${a.roleTitle} ${a.targetRoomName}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [applications, keyword, statusFilter]);

  const openReviewDrawer = (app: RadiationOnboardingApplication) => {
    setReviewApp(app);
    setGateDraft({
      ...app.gateChecklist,
      preJobExamAgency: app.gateChecklist.preJobExamAgency || '日照市职业病防治院',
      initialQuarter: app.gateChecklist.initialQuarter || activeQuarter,
      initialBadgeNo:
        app.gateChecklist.initialBadgeNo ||
        `TLD-${activeQuarter.replace('-', '')}-${app.employeeNo.slice(-3)}`,
      radiologyCertNo:
        app.gateChecklist.radiologyCertNo ||
        `鲁卫放证字〔${new Date().getFullYear()}〕第371121${app.employeeNo.slice(-3)}号`
    });
    setReviewComment(app.reviewComment || '');
  };

  const handleCreateApplication = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!applicantName.trim() || !department.trim()) {
      showToast?.('请填写拟入职人员姓名和所属科室', 'warning');
      return;
    }
    setIsSubmitting(true);
    try {
      const res = await fetch('/api/radiation-safety/onboarding', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          applicantName: applicantName.trim(),
          employeeNo: employeeNo.trim() || undefined,
          gender,
          phone: phone.trim() || undefined,
          department: department.trim(),
          roleTitle: roleTitle.trim(),
          radiationCategory,
          targetRoomName: targetRoomName.trim() || `${department.trim()}机房`,
          plannedStartDate,
          previousRadiationHistory: previousHistory.trim(),
          preJobExamPassed: applyExamPassed,
          preJobExamDate: applyExamPassed ? applyExamDate : undefined,
          preJobExamAgency: applyExamPassed ? applyExamAgency.trim() : undefined,
          preJobExamReportNo: applyExamPassed ? applyExamReportNo.trim() : undefined
        })
      });
      const json = await res.json();
      if (!res.ok || !json?.success) throw new Error(json?.error || '提交入职申请失败');
      setIsApplyOpen(false);
      setApplicantName('');
      setEmployeeNo('');
      setPhone('');
      setApplyExamReportNo('');
      showToast?.(`已提交新进放射人员「${json.data.applicantName}」入职申请（单号 ${json.data.id}）`, 'success');
      await onRefresh();
    } catch (err: any) {
      showToast?.(err?.message || '提交失败', 'error');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleReviewDecision = async (decision: 'save_checklist' | 'approve' | 'reject') => {
    if (!reviewApp) return;
    if (decision === 'reject' && !reviewComment.trim()) {
      showToast?.('驳回申请时请填写审核意见或整改要求', 'warning');
      return;
    }
    setIsSubmitting(true);
    try {
      const res = await fetch(`/api/radiation-safety/onboarding/${encodeURIComponent(reviewApp.id)}/review`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          decision,
          gateChecklist: gateDraft,
          reviewComment: reviewComment.trim()
        })
      });
      const json = await res.json();
      if (!res.ok || !json?.success) throw new Error(json?.error || '审核操作失败');
      if (decision === 'approve') {
        showToast?.(
          `已批准「${reviewApp.applicantName}」上岗，并自动生成职业健康档案与首期个人剂量计记录`,
          'success'
        );
        setReviewApp(null);
      } else if (decision === 'reject') {
        showToast?.(`已驳回「${reviewApp.applicantName}」的入职申请`, 'info');
        setReviewApp(null);
      } else {
        showToast?.('已暂存四项准入核验进度', 'success');
      }
      await onRefresh();
    } catch (err: any) {
      showToast?.(err?.message || '操作失败', 'error');
    } finally {
      setIsSubmitting(false);
    }
  };

  const allFourPassed =
    gateDraft.preJobExamPassed &&
    gateDraft.radiationTrainingPassed &&
    gateDraft.initialDosimeterIssued &&
    gateDraft.radiologyCertVerified;

  return (
    <div className="space-y-3.5">
      {/* 流程说明与操作条 */}
      <div className="px-4 pt-3 flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative min-w-[210px]">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={keyword}
              onChange={e => setKeyword(e.target.value)}
              placeholder="搜索申请人、工号、科室或机房..."
              className="w-full pl-8 pr-3 py-1.5 text-xs bg-white border border-slate-200 rounded-lg text-slate-800 focus:outline-none focus:border-blue-500"
            />
          </div>
          <select
            value={statusFilter}
            onChange={e => setStatusFilter(e.target.value as 'all' | OnboardingAppStatus)}
            className="px-2.5 py-1.5 text-xs bg-white border border-slate-200 rounded-lg text-slate-700 cursor-pointer"
          >
            <option value="all">全部审批状态</option>
            <option value="pending_review">待审核核验</option>
            <option value="approved">已批准建档</option>
            <option value="rejected">已驳回</option>
          </select>
          <span className="text-[11px] text-slate-500">
            法定准入四关：岗前体检 · 辐射培训 · 首枚剂量计 · 放射工作人员证
          </span>
        </div>

        <button
          type="button"
          onClick={() => setIsApplyOpen(true)}
          className="px-3.5 py-1.5 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
        >
          <UserPlus className="w-3.5 h-3.5" />
          发起新进人员入职申请
        </button>
      </div>

      {/* 入职申请台账 */}
      <div className="overflow-x-auto border-t border-slate-200">
        <table className="w-full text-xs text-left border-collapse min-w-[1060px]">
          <thead className="bg-slate-50 text-slate-600 font-semibold border-b border-slate-200">
            <tr>
              <th className="py-2.5 px-4 whitespace-nowrap">申请单号 / 拟入职人员</th>
              <th className="py-2.5 px-3 whitespace-nowrap">申请科室 · 拟任岗位与机房</th>
              <th className="py-2.5 px-3 whitespace-nowrap">计划上岗日期 / 发起人</th>
              <th className="py-2.5 px-3 whitespace-nowrap">四项法定准入核验进度</th>
              <th className="py-2.5 px-3 whitespace-nowrap">当前审批结论</th>
              <th className="py-2.5 px-4 text-right whitespace-nowrap">操作</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-200">
            {filteredApps.length === 0 ? (
              <tr>
                <td colSpan={6} className="py-12 text-center text-slate-400">
                  暂无新进放射工作人员入职申请记录
                </td>
              </tr>
            ) : (
              filteredApps.map(app => {
                const gc = app.gateChecklist;
                const passedCount = [
                  gc.preJobExamPassed,
                  gc.radiationTrainingPassed,
                  gc.initialDosimeterIssued,
                  gc.radiologyCertVerified
                ].filter(Boolean).length;
                const st = STATUS_META[app.status];

                return (
                  <tr key={app.id} className="hover:bg-slate-50/70 transition-colors">
                    <td className="py-3 px-4 whitespace-nowrap">
                      <div className="font-semibold text-slate-900">
                        {app.applicantName}
                        <span className="ml-1.5 text-[11px] font-normal text-slate-400">{app.gender}</span>
                      </div>
                      <div className="text-[11px] text-slate-500 font-mono tabular-nums mt-0.5">
                        {app.id} · 工号 {app.employeeNo}
                      </div>
                    </td>
                    <td className="py-3 px-3">
                      <div className="font-medium text-slate-900">
                        {app.department} · {app.roleTitle}
                      </div>
                      <div className="text-[11px] text-slate-500 mt-0.5">
                        {app.radiationCategory} · {app.targetRoomName}
                      </div>
                    </td>
                    <td className="py-3 px-3 whitespace-nowrap">
                      <div className="font-mono tabular-nums text-slate-900">{app.plannedStartDate}</div>
                      <div className="text-[11px] text-slate-500 mt-0.5">
                        {app.submittedBy} · {app.submittedAt}
                      </div>
                    </td>
                    <td className="py-3 px-3">
                      <div className="flex items-center gap-3 text-[11px] whitespace-nowrap">
                        <span className={gc.preJobExamPassed ? 'text-emerald-700 font-semibold' : 'text-slate-400'}>
                          {gc.preJobExamPassed ? '✓' : '○'} 岗前体检
                        </span>
                        <span className={gc.radiationTrainingPassed ? 'text-emerald-700 font-semibold' : 'text-slate-400'}>
                          {gc.radiationTrainingPassed ? '✓' : '○'} 辐射培训
                        </span>
                        <span className={gc.initialDosimeterIssued ? 'text-emerald-700 font-semibold' : 'text-slate-400'}>
                          {gc.initialDosimeterIssued ? '✓' : '○'} 首枚剂量计
                        </span>
                        <span className={gc.radiologyCertVerified ? 'text-emerald-700 font-semibold' : 'text-slate-400'}>
                          {gc.radiologyCertVerified ? '✓' : '○'} 放射证
                        </span>
                      </div>
                      <div className="text-[11px] text-slate-500 font-mono tabular-nums mt-0.5">
                        已完成 {passedCount}/4 项准入核验
                      </div>
                    </td>
                    <td className="py-3 px-3 whitespace-nowrap">
                      <div className={`font-semibold inline-flex items-center gap-1 ${st.textClass}`}>
                        {app.status === 'approved' ? (
                          <CheckCircle2 className="w-3.5 h-3.5" />
                        ) : app.status === 'rejected' ? (
                          <XCircle className="w-3.5 h-3.5" />
                        ) : (
                          <Clock className="w-3.5 h-3.5" />
                        )}
                        <span>{st.label}</span>
                      </div>
                      {app.createdWorkerId && (
                        <div className="text-[11px] text-slate-500 font-mono mt-0.5">
                          已生成档案 {app.createdWorkerId}
                        </div>
                      )}
                      {app.status === 'rejected' && app.reviewComment && (
                        <div className="text-[11px] text-rose-600 mt-0.5 max-w-[220px] truncate" title={app.reviewComment}>
                          原因：{app.reviewComment}
                        </div>
                      )}
                    </td>
                    <td className="py-3 px-4 text-right whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => openReviewDrawer(app)}
                        className={`px-2.5 py-1.5 text-xs font-semibold rounded-lg inline-flex items-center gap-1 whitespace-nowrap cursor-pointer ${
                          app.status === 'pending_review' && canManage
                            ? 'bg-blue-600 hover:bg-blue-700 text-white'
                            : 'bg-white hover:bg-slate-50 text-slate-700 border border-slate-200'
                        }`}
                      >
                        <ClipboardCheck className="w-3.5 h-3.5" />
                        {app.status === 'pending_review' && canManage ? '核验并审批建档' : '查看核验详情'}
                      </button>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      {/* 弹窗：发起新进放射工作人员入职申请 */}
      {isApplyOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/45 backdrop-blur-[1px] flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white rounded-xl border border-slate-200 max-w-xl w-full p-5 space-y-4 my-6">
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <div>
                <h3 className="text-sm font-bold text-slate-900">新进放射工作人员入职准入申请</h3>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  提交后流转至放射防护办完成四项法定核验，批准后自动建立职业健康档案并配发首期剂量计
                </p>
              </div>
              <button type="button" onClick={() => setIsApplyOpen(false)} className="text-slate-400 hover:text-slate-700 cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleCreateApplication} className="space-y-3 text-xs">
              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block font-medium text-slate-700 mb-1">拟入职人员姓名 *</label>
                  <input required value={applicantName} onChange={e => setApplicantName(e.target.value)} className="w-full p-2 border border-slate-300 rounded-lg" />
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">工号</label>
                  <input value={employeeNo} onChange={e => setEmployeeNo(e.target.value)} placeholder="如 WL-FS-215" className="w-full p-2 border border-slate-300 rounded-lg font-mono" />
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">性别</label>
                  <select value={gender} onChange={e => setGender(e.target.value as '男' | '女')} className="w-full p-2 border border-slate-300 rounded-lg bg-white">
                    <option value="男">男</option>
                    <option value="女">女</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-medium text-slate-700 mb-1">申请科室 *</label>
                  <input required value={department} onChange={e => setDepartment(e.target.value)} className="w-full p-2 border border-slate-300 rounded-lg" />
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">拟任放射岗位</label>
                  <input value={roleTitle} onChange={e => setRoleTitle(e.target.value)} className="w-full p-2 border border-slate-300 rounded-lg" />
                </div>
              </div>

              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block font-medium text-slate-700 mb-1">拟接触射线种类</label>
                  <select value={radiationCategory} onChange={e => setRadiationCategory(e.target.value)} className="w-full p-2 border border-slate-300 rounded-lg bg-white">
                    <option value="X射线影像诊断">X射线影像诊断</option>
                    <option value="介入放射学">介入放射学</option>
                    <option value="术中C臂透视">术中C臂透视</option>
                    <option value="牙科放射">牙科放射</option>
                    <option value="核医学">核医学</option>
                    <option value="放射治疗">放射治疗</option>
                  </select>
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">计划上岗日期</label>
                  <input type="date" required value={plannedStartDate} onChange={e => setPlannedStartDate(e.target.value)} className="w-full p-2 border border-slate-300 rounded-lg font-mono" />
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">联系电话</label>
                  <input value={phone} onChange={e => setPhone(e.target.value)} className="w-full p-2 border border-slate-300 rounded-lg font-mono" />
                </div>
              </div>

              <div>
                <label className="block font-medium text-slate-700 mb-1">拟工作辐射机房/场所</label>
                <input
                  list="radiation-room-datalist"
                  value={targetRoomName}
                  onChange={e => setTargetRoomName(e.target.value)}
                  placeholder="选择或输入辐射机房名称"
                  className="w-full p-2 border border-slate-300 rounded-lg"
                />
                <datalist id="radiation-room-datalist">
                  {rooms.map(r => (
                    <option key={r.id} value={r.roomName} />
                  ))}
                </datalist>
              </div>

              <div>
                <label className="block font-medium text-slate-700 mb-1">既往放射职业接触史说明</label>
                <textarea rows={2} value={previousHistory} onChange={e => setPreviousHistory(e.target.value)} className="w-full p-2 border border-slate-300 rounded-lg" />
              </div>

              <div className="p-3 bg-slate-50 border border-slate-200 rounded-lg space-y-2.5">
                <label className="inline-flex items-center gap-2 font-semibold text-slate-800 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={applyExamPassed}
                    onChange={e => setApplyExamPassed(e.target.checked)}
                    className="rounded border-slate-300 text-emerald-600"
                  />
                  <span>已完成岗前职业健康体检并取得合格报告（可先行登记）</span>
                </label>
                {applyExamPassed && (
                  <div className="grid grid-cols-3 gap-2">
                    <input type="date" value={applyExamDate} onChange={e => setApplyExamDate(e.target.value)} className="p-1.5 bg-white border border-slate-200 rounded font-mono" />
                    <input value={applyExamAgency} onChange={e => setApplyExamAgency(e.target.value)} placeholder="承检机构" className="p-1.5 bg-white border border-slate-200 rounded" />
                    <input value={applyExamReportNo} onChange={e => setApplyExamReportNo(e.target.value)} placeholder="体检报告号" className="p-1.5 bg-white border border-slate-200 rounded font-mono" />
                  </div>
                )}
              </div>

              <div className="flex justify-end gap-2 pt-3 border-t border-slate-200">
                <button type="button" onClick={() => setIsApplyOpen(false)} className="px-3.5 py-1.5 border border-slate-200 rounded-lg text-slate-600 cursor-pointer">取消</button>
                <button type="submit" disabled={isSubmitting} className="px-4 py-1.5 bg-slate-900 hover:bg-slate-800 text-white rounded-lg font-semibold inline-flex items-center gap-1 cursor-pointer disabled:opacity-50">
                  <Plus className="w-3.5 h-3.5" />
                  {isSubmitting ? '提交中...' : '提交入职申请'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* 抽屉：防护办四项法定准入核验与审批 */}
      {reviewApp && (
        <div className="fixed inset-0 z-50 bg-slate-900/45 backdrop-blur-[1px] flex justify-end">
          <div className="bg-white w-full max-w-xl h-full border-l border-slate-200 flex flex-col overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between shrink-0">
              <div>
                <h3 className="text-sm font-bold text-slate-900">
                  新进放射人员四项法定准入核验 · {reviewApp.applicantName}
                </h3>
                <div className="text-[11px] text-slate-500 mt-0.5 font-mono tabular-nums">
                  {reviewApp.id} · {reviewApp.department} · {reviewApp.roleTitle} · 拟上岗 {reviewApp.plannedStartDate}
                </div>
              </div>
              <button type="button" onClick={() => setReviewApp(null)} className="p-1 text-slate-400 hover:text-slate-700 cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-5 space-y-4 text-xs">
              <div className="p-3 bg-slate-50 border border-slate-200 rounded-lg space-y-1">
                <div><span className="text-slate-500">拟操作射线与机房：</span><span className="font-medium text-slate-900">{reviewApp.radiationCategory} · {reviewApp.targetRoomName}</span></div>
                <div><span className="text-slate-500">既往放射职业史：</span><span className="text-slate-800">{reviewApp.previousRadiationHistory || '无'}</span></div>
                <div><span className="text-slate-500">科室发起人：</span><span className="text-slate-800">{reviewApp.submittedBy}（{reviewApp.submittedAt}）</span></div>
              </div>

              {/* 四项准入门禁核验清单 */}
              <div className="space-y-3">
                <div className="font-bold text-slate-900">四项法定准入核验清单（须全部核验通过方可自动建档）</div>

                {/* 1. 岗前体检 */}
                <div className="p-3 border border-slate-200 rounded-lg space-y-2">
                  <label className="inline-flex items-center gap-2 font-semibold text-slate-900 cursor-pointer">
                    <input
                      type="checkbox"
                      disabled={!canManage || reviewApp.status !== 'pending_review'}
                      checked={gateDraft.preJobExamPassed}
                      onChange={e => setGateDraft(prev => ({ ...prev, preJobExamPassed: e.target.checked }))}
                      className="rounded border-slate-300 text-emerald-600"
                    />
                    <span>1. 岗前职业健康检查合格（无放射职业禁忌症）</span>
                  </label>
                  <div className="grid grid-cols-3 gap-2">
                    <input
                      type="date"
                      disabled={!canManage || reviewApp.status !== 'pending_review'}
                      value={gateDraft.preJobExamDate || ''}
                      onChange={e => setGateDraft(prev => ({ ...prev, preJobExamDate: e.target.value }))}
                      className="p-1.5 border border-slate-200 rounded font-mono"
                    />
                    <input
                      disabled={!canManage || reviewApp.status !== 'pending_review'}
                      value={gateDraft.preJobExamAgency || ''}
                      onChange={e => setGateDraft(prev => ({ ...prev, preJobExamAgency: e.target.value }))}
                      placeholder="检查机构"
                      className="p-1.5 border border-slate-200 rounded"
                    />
                    <input
                      disabled={!canManage || reviewApp.status !== 'pending_review'}
                      value={gateDraft.preJobExamReportNo || ''}
                      onChange={e => setGateDraft(prev => ({ ...prev, preJobExamReportNo: e.target.value }))}
                      placeholder="体检报告编号"
                      className="p-1.5 border border-slate-200 rounded font-mono"
                    />
                  </div>
                </div>

                {/* 2. 辐射培训 */}
                <div className="p-3 border border-slate-200 rounded-lg space-y-2">
                  <label className="inline-flex items-center gap-2 font-semibold text-slate-900 cursor-pointer">
                    <input
                      type="checkbox"
                      disabled={!canManage || reviewApp.status !== 'pending_review'}
                      checked={gateDraft.radiationTrainingPassed}
                      onChange={e => setGateDraft(prev => ({ ...prev, radiationTrainingPassed: e.target.checked }))}
                      className="rounded border-slate-300 text-emerald-600"
                    />
                    <span>2. 辐射安全与防护岗前培训考核合格</span>
                  </label>
                  <div className="grid grid-cols-2 gap-2">
                    <input
                      type="date"
                      disabled={!canManage || reviewApp.status !== 'pending_review'}
                      value={gateDraft.radiationTrainingDate || ''}
                      onChange={e => setGateDraft(prev => ({ ...prev, radiationTrainingDate: e.target.value }))}
                      className="p-1.5 border border-slate-200 rounded font-mono"
                    />
                    <input
                      disabled={!canManage || reviewApp.status !== 'pending_review'}
                      value={gateDraft.radiationTrainingCertNo || ''}
                      onChange={e => setGateDraft(prev => ({ ...prev, radiationTrainingCertNo: e.target.value }))}
                      placeholder="考核合格证编号"
                      className="p-1.5 border border-slate-200 rounded font-mono"
                    />
                  </div>
                </div>

                {/* 3. 首枚个人剂量计 */}
                <div className="p-3 border border-slate-200 rounded-lg space-y-2">
                  <label className="inline-flex items-center gap-2 font-semibold text-slate-900 cursor-pointer">
                    <input
                      type="checkbox"
                      disabled={!canManage || reviewApp.status !== 'pending_review'}
                      checked={gateDraft.initialDosimeterIssued}
                      onChange={e => setGateDraft(prev => ({ ...prev, initialDosimeterIssued: e.target.checked }))}
                      className="rounded border-slate-300 text-emerald-600"
                    />
                    <span>3. 首次个人剂量计已配发并交待佩戴规范</span>
                  </label>
                  <div className="grid grid-cols-2 gap-2">
                    <input
                      disabled={!canManage || reviewApp.status !== 'pending_review'}
                      value={gateDraft.initialBadgeNo || ''}
                      onChange={e => setGateDraft(prev => ({ ...prev, initialBadgeNo: e.target.value }))}
                      placeholder="首枚剂量计编号"
                      className="p-1.5 border border-slate-200 rounded font-mono"
                    />
                    <input
                      disabled={!canManage || reviewApp.status !== 'pending_review'}
                      value={gateDraft.initialQuarter || activeQuarter}
                      onChange={e => setGateDraft(prev => ({ ...prev, initialQuarter: e.target.value }))}
                      placeholder="所属监测季度如 2026-Q4"
                      className="p-1.5 border border-slate-200 rounded font-mono"
                    />
                  </div>
                </div>

                {/* 4. 放射工作人员证 */}
                <div className="p-3 border border-slate-200 rounded-lg space-y-2">
                  <label className="inline-flex items-center gap-2 font-semibold text-slate-900 cursor-pointer">
                    <input
                      type="checkbox"
                      disabled={!canManage || reviewApp.status !== 'pending_review'}
                      checked={gateDraft.radiologyCertVerified}
                      onChange={e => setGateDraft(prev => ({ ...prev, radiologyCertVerified: e.target.checked }))}
                      className="rounded border-slate-300 text-emerald-600"
                    />
                    <span>4. 《放射工作人员证》已申领核验无误</span>
                  </label>
                  <input
                    disabled={!canManage || reviewApp.status !== 'pending_review'}
                    value={gateDraft.radiologyCertNo || ''}
                    onChange={e => setGateDraft(prev => ({ ...prev, radiologyCertNo: e.target.value }))}
                    placeholder="填写《放射工作人员证》编号"
                    className="w-full p-1.5 border border-slate-200 rounded font-mono"
                  />
                </div>
              </div>

              <div>
                <label className="block font-medium text-slate-700 mb-1">防护办审核意见</label>
                <textarea
                  rows={2}
                  disabled={!canManage || reviewApp.status !== 'pending_review'}
                  value={reviewComment}
                  onChange={e => setReviewComment(e.target.value)}
                  placeholder="批准说明或驳回补正要求..."
                  className="w-full p-2 border border-slate-300 rounded-lg"
                />
              </div>
            </div>

            {canManage && reviewApp.status === 'pending_review' && (
              <div className="px-5 py-3.5 border-t border-slate-200 bg-slate-50 flex items-center justify-between gap-2 shrink-0">
                <button
                  type="button"
                  disabled={isSubmitting}
                  onClick={() => void handleReviewDecision('reject')}
                  className="px-3 py-1.5 text-xs font-medium text-rose-700 bg-white hover:bg-rose-50 border border-rose-200 rounded-lg whitespace-nowrap cursor-pointer disabled:opacity-50"
                >
                  驳回退回
                </button>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={isSubmitting}
                    onClick={() => void handleReviewDecision('save_checklist')}
                    className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-white hover:bg-slate-100 border border-slate-200 rounded-lg whitespace-nowrap cursor-pointer disabled:opacity-50"
                  >
                    暂存核验进度
                  </button>
                  <button
                    type="button"
                    disabled={isSubmitting || !allFourPassed}
                    title={!allFourPassed ? '需先勾齐全部四项法定准入核验条件' : '批准入职并自动生成健康档案与首期剂量计'}
                    onClick={() => void handleReviewDecision('approve')}
                    className="px-4 py-1.5 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-lg whitespace-nowrap cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
                  >
                    {isSubmitting ? '建档处理中...' : '批准上岗并自动建档'}
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
