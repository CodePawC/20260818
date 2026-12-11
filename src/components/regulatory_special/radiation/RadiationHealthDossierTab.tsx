import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  Edit3,
  FileText,
  Plus,
  Printer,
  Search,
  Stethoscope,
  X
} from 'lucide-react';
import type {
  RadiationExamConclusion,
  RadiationExamType,
  RadiationSiteRoom,
  RadiationWorkerDossier,
  RadiationWorkerStatus
} from '../../../types/radiationSafetyTypes';
import { getDueStatus } from '../../../utils/specialRegulatoryStore';

interface RadiationHealthDossierTabProps {
  workers: RadiationWorkerDossier[];
  rooms: RadiationSiteRoom[];
  canManage: boolean;
  onRefresh: () => Promise<void>;
  showToast?: (message: string, type?: 'success' | 'warning' | 'error' | 'info') => void;
}

const WORKER_STATUS_LABEL: Record<RadiationWorkerStatus, { label: string; textClass: string }> = {
  active: { label: '在岗监测', textClass: 'text-emerald-700' },
  probation: { label: '待岗准入', textClass: 'text-blue-700' },
  pregnancy_leave: { label: '孕期/哺乳期调离', textClass: 'text-amber-700' },
  resigned: { label: '已离岗归档', textClass: 'text-slate-500' }
};

const EXAM_TYPE_LABEL: Record<RadiationExamType, string> = {
  pre_job: '岗前职业健康体检',
  on_job: '在岗定期体检（每2年）',
  off_job: '离岗职业健康体检',
  emergency: '应急/超剂量复查体检'
};

const EXAM_CONCLUSION_LABEL: Record<RadiationExamConclusion, { label: string; textClass: string }> = {
  qualified: { label: '可从事放射工作', textClass: 'text-emerald-700' },
  conditional: { label: '限制条件从事', textClass: 'text-amber-700' },
  temporarily_unfit: { label: '暂时不宜从事', textClass: 'text-amber-700' },
  unfit_transfer: { label: '不宜从事建议调离', textClass: 'text-rose-600' }
};

const neutralizeCsvCell = (value: unknown): string => {
  const s = String(value ?? '');
  const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
  return `"${safe.replace(/"/g, '""')}"`;
};

export const RadiationHealthDossierTab: React.FC<RadiationHealthDossierTabProps> = ({
  workers,
  rooms,
  canManage,
  onRefresh,
  showToast
}) => {
  const [keyword, setKeyword] = useState('');
  const [deptFilter, setDeptFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState<'all' | RadiationWorkerStatus>('all');
  const [onlyAlerts, setOnlyAlerts] = useState(false);

  // 一人一档抽屉
  const [selectedWorkerId, setSelectedWorkerId] = useState<string | null>(null);
  const selectedWorker = useMemo(
    () => workers.find(w => w.id === selectedWorkerId) || null,
    [workers, selectedWorkerId]
  );

  // 新建放射人员健康档案弹窗
  const [isAddWorkerOpen, setIsAddWorkerOpen] = useState(false);
  const [newName, setNewName] = useState('');
  const [newEmpNo, setNewEmpNo] = useState('');
  const [newGender, setNewGender] = useState<'男' | '女'>('男');
  const [newDept, setNewDept] = useState('医学影像科');
  const [newRole, setNewRole] = useState('放射技师');
  const [newCategory, setNewCategory] = useState('X射线影像诊断');
  const [newRoom, setNewRoom] = useState(rooms[0]?.roomName || '');
  const [newCertNo, setNewCertNo] = useState('');
  const [newExamDate, setNewExamDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [newBadgeNo, setNewBadgeNo] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  // 追加体检记录弹窗
  const [examWorker, setExamWorker] = useState<RadiationWorkerDossier | null>(null);
  const [examType, setExamType] = useState<RadiationExamType>('on_job');
  const [examDate, setExamDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [examHospital, setExamHospital] = useState('日照市职业病防治院');
  const [examReportNo, setExamReportNo] = useState('');
  const [examConclusion, setExamConclusion] = useState<RadiationExamConclusion>('qualified');
  const [examFindings, setExamFindings] = useState('血常规、晶状体、外周血淋巴细胞染色体及微核检查均未见明显异常。');
  const [examOpinion, setExamOpinion] = useState('可继续从事放射工作，2年后按期复查。');

  // 抽屉内编辑基础档案资料
  const [isEditingProfile, setIsEditingProfile] = useState(false);
  const [editRoleTitle, setEditRoleTitle] = useState('');
  const [editCategory, setEditCategory] = useState('');
  const [editRoomName, setEditRoomName] = useState('');
  const [editCertNo, setEditCertNo] = useState('');
  const [editTrainingCertNo, setEditTrainingCertNo] = useState('');
  const [editTrainingValidUntil, setEditTrainingValidUntil] = useState('');
  const [editPhone, setEditPhone] = useState('');
  const [editNotes, setEditNotes] = useState('');

  const departments = useMemo(
    () => Array.from(new Set(workers.map(w => w.department).filter(Boolean))).sort(),
    [workers]
  );

  const filteredWorkers = useMemo(() => {
    const q = keyword.trim().toLowerCase();
    return workers.filter(w => {
      if (deptFilter !== 'all' && w.department !== deptFilter) return false;
      if (statusFilter !== 'all' && w.status !== statusFilter) return false;
      if (onlyAlerts) {
        const examDue = getDueStatus(w.nextHealthExamDate, 60);
        const isAlert = w.annualCumulativeDoseMsV >= 5 || examDue.level !== 'normal' || w.latestExamConclusion !== 'qualified';
        if (!isAlert) return false;
      }
      if (q) {
        const hay = `${w.staffName} ${w.employeeNo} ${w.department} ${w.roleTitle} ${w.radiologyCertNo} ${w.currentBadgeNo} ${w.primaryRoomName}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [workers, keyword, deptFilter, statusFilter, onlyAlerts]);

  const handleCreateWorker = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newName.trim() || !newDept.trim()) {
      showToast?.('请填写人员姓名与所属科室', 'warning');
      return;
    }
    setIsSubmitting(true);
    try {
      const res = await fetch('/api/radiation-safety/workers', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          staffName: newName.trim(),
          employeeNo: newEmpNo.trim() || undefined,
          gender: newGender,
          department: newDept.trim(),
          roleTitle: newRole.trim(),
          radiationCategory: newCategory.trim(),
          primaryRoomName: newRoom.trim() || `${newDept.trim()}机房`,
          radiologyCertNo: newCertNo.trim() || undefined,
          lastHealthExamDate: newExamDate,
          currentBadgeNo: newBadgeNo.trim() || undefined
        })
      });
      const json = await res.json();
      if (!res.ok || !json?.success) throw new Error(json?.error || '新建职业健康档案失败');
      setIsAddWorkerOpen(false);
      setNewName('');
      setNewEmpNo('');
      setNewCertNo('');
      setNewBadgeNo('');
      showToast?.(`已建立放射工作人员「${json.data.staffName}」职业健康档案`, 'success');
      await onRefresh();
    } catch (err: any) {
      showToast?.(err?.message || '保存失败', 'error');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleAppendExam = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!examWorker) return;
    setIsSubmitting(true);
    try {
      const res = await fetch(`/api/radiation-safety/workers/${encodeURIComponent(examWorker.id)}/health-exams`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          examType,
          examDate,
          hospitalName: examHospital.trim(),
          reportNo: examReportNo.trim() || undefined,
          conclusion: examConclusion,
          abnormalFindings: examFindings.trim(),
          doctorOpinion: examOpinion.trim()
        })
      });
      const json = await res.json();
      if (!res.ok || !json?.success) throw new Error(json?.error || '登记体检失败');
      setExamWorker(null);
      setExamReportNo('');
      showToast?.(`已为「${examWorker.staffName}」登记职业健康检查记录`, 'success');
      await onRefresh();
    } catch (err: any) {
      showToast?.(err?.message || '登记体检失败', 'error');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleChangeWorkerStatus = async (worker: RadiationWorkerDossier, status: RadiationWorkerStatus) => {
    try {
      const res = await fetch(`/api/radiation-safety/workers/${encodeURIComponent(worker.id)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status })
      });
      const json = await res.json();
      if (!res.ok || !json?.success) throw new Error(json?.error || '状态更新失败');
      const autoCollect = Number(json.autoCollectCount || 0);
      showToast?.(
        `已更新「${worker.staffName}」在岗状态为 ${WORKER_STATUS_LABEL[status].label}${
          autoCollect > 0 ? `，已自动将 ${autoCollect} 枚在用剂量计转为待回收送检` : ''
        }`,
        status === 'resigned' || status === 'pregnancy_leave' ? 'warning' : 'success'
      );
      await onRefresh();
    } catch (err: any) {
      showToast?.(err?.message || '更新失败', 'error');
    }
  };

  const startEditProfile = (worker: RadiationWorkerDossier) => {
    setEditRoleTitle(worker.roleTitle);
    setEditCategory(worker.radiationCategory);
    setEditRoomName(worker.primaryRoomName);
    setEditCertNo(worker.radiologyCertNo);
    setEditTrainingCertNo(worker.trainingCertNo || '');
    setEditTrainingValidUntil(worker.trainingCertValidUntil || '');
    setEditPhone(worker.phone || '');
    setEditNotes(worker.notes || '');
    setIsEditingProfile(true);
  };

  const handleSaveWorkerProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedWorker) return;
    setIsSubmitting(true);
    try {
      const res = await fetch(`/api/radiation-safety/workers/${encodeURIComponent(selectedWorker.id)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          roleTitle: editRoleTitle.trim(),
          radiationCategory: editCategory.trim(),
          primaryRoomName: editRoomName.trim(),
          radiologyCertNo: editCertNo.trim(),
          trainingCertNo: editTrainingCertNo.trim(),
          trainingCertValidUntil: editTrainingValidUntil,
          phone: editPhone.trim(),
          notes: editNotes.trim()
        })
      });
      const json = await res.json();
      if (!res.ok || !json?.success) throw new Error(json?.error || '保存档案修改失败');
      setIsEditingProfile(false);
      showToast?.(`已更新「${selectedWorker.staffName}」放射工作人员档案资料`, 'success');
      await onRefresh();
    } catch (err: any) {
      showToast?.(err?.message || '保存失败', 'error');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleExportCsv = () => {
    const headers = [
      '工号', '姓名', '性别', '科室', '放射岗位', '射线类别', '在岗状态',
      '放射工作人员证号', '当前剂量计编号', '最近季度剂量(mSv)', '年累计剂量(mSv)',
      '生涯累计剂量(mSv)', '上次体检日期', '下次体检到期', '体检结论', '辐射培训证有效期'
    ];
    const rows = filteredWorkers.map(w => [
      w.employeeNo,
      w.staffName,
      w.gender,
      w.department,
      w.roleTitle,
      w.radiationCategory,
      WORKER_STATUS_LABEL[w.status].label,
      w.radiologyCertNo,
      w.currentBadgeNo,
      w.quarterDoseMsV.toFixed(2),
      w.annualCumulativeDoseMsV.toFixed(2),
      w.lifetimeCumulativeDoseMsV.toFixed(2),
      w.lastHealthExamDate,
      w.nextHealthExamDate,
      EXAM_CONCLUSION_LABEL[w.latestExamConclusion].label,
      w.trainingCertValidUntil || '待录入'
    ]);
    const csv = '\uFEFF' + [headers, ...rows].map(r => r.map(neutralizeCsvCell).join(',')).join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `放射工作人员职业健康档案台账_${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    showToast?.('已导出放射工作人员职业健康档案 CSV', 'success');
  };

  return (
    <div className="space-y-3.5">
      {/* 筛选与操作栏 */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 px-4 pt-3">
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative min-w-[210px]">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={keyword}
              onChange={e => setKeyword(e.target.value)}
              placeholder="搜索姓名、工号、证号、剂量计号..."
              className="w-full pl-8 pr-3 py-1.5 text-xs bg-white border border-slate-200 rounded-lg text-slate-800 focus:outline-none focus:border-blue-500"
            />
          </div>
          <select
            value={deptFilter}
            onChange={e => setDeptFilter(e.target.value)}
            className="px-2.5 py-1.5 text-xs bg-white border border-slate-200 rounded-lg text-slate-700 cursor-pointer"
          >
            <option value="all">全部涉放射科室</option>
            {departments.map(d => (
              <option key={d} value={d}>{d}</option>
            ))}
          </select>
          <select
            value={statusFilter}
            onChange={e => setStatusFilter(e.target.value as 'all' | RadiationWorkerStatus)}
            className="px-2.5 py-1.5 text-xs bg-white border border-slate-200 rounded-lg text-slate-700 cursor-pointer"
          >
            <option value="all">全部在岗状态</option>
            <option value="active">在岗监测</option>
            <option value="pregnancy_leave">孕期/哺乳期调离</option>
            <option value="resigned">已离岗归档</option>
          </select>
          <label className="inline-flex items-center gap-1.5 text-xs text-slate-600 cursor-pointer select-none ml-1">
            <input
              type="checkbox"
              checked={onlyAlerts}
              onChange={e => setOnlyAlerts(e.target.checked)}
              className="rounded border-slate-300 text-amber-600"
            />
            <span>仅看剂量/体检预警</span>
          </label>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={handleExportCsv}
            className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-white hover:bg-slate-50 border border-slate-200 rounded-lg inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            导出职业健康台账
          </button>
          {canManage && (
            <button
              type="button"
              onClick={() => setIsAddWorkerOpen(true)}
              className="px-3 py-1.5 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              新建职业健康档案
            </button>
          )}
        </div>
      </div>

      {/* 职业健康档案主表 */}
      <div className="overflow-x-auto border-t border-slate-200">
        <table className="w-full text-xs text-left border-collapse min-w-[1120px]">
          <thead className="bg-slate-50 text-slate-600 font-semibold border-b border-slate-200">
            <tr>
              <th className="py-2.5 px-4 whitespace-nowrap">姓名 / 工号 / 性别</th>
              <th className="py-2.5 px-3 whitespace-nowrap">科室 · 岗位 · 接触类别</th>
              <th className="py-2.5 px-3 whitespace-nowrap">放射工作人员证 / 当前剂量计</th>
              <th className="py-2.5 px-3 text-right whitespace-nowrap">年累计 / 生涯累计 (mSv)</th>
              <th className="py-2.5 px-3 whitespace-nowrap">职业健康体检与到期</th>
              <th className="py-2.5 px-3 whitespace-nowrap">在岗与适任状态</th>
              <th className="py-2.5 px-4 text-right whitespace-nowrap">档案操作</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-200">
            {filteredWorkers.length === 0 ? (
              <tr>
                <td colSpan={7} className="py-12 text-center text-slate-400">
                  暂无符合条件的放射工作人员职业健康档案
                </td>
              </tr>
            ) : (
              filteredWorkers.map(w => {
                const examDue = getDueStatus(w.nextHealthExamDate, 60);
                const overInvestigate = w.annualCumulativeDoseMsV >= 5;
                const overLimit = w.annualCumulativeDoseMsV >= w.annualLimitMsV;
                const stMeta = WORKER_STATUS_LABEL[w.status];
                const concMeta = EXAM_CONCLUSION_LABEL[w.latestExamConclusion];

                return (
                  <tr key={w.id} className="hover:bg-slate-50/70 transition-colors">
                    <td className="py-3 px-4 whitespace-nowrap">
                      <div className="font-semibold text-slate-900">
                        {w.staffName}
                        <span className="ml-1.5 text-[11px] font-normal text-slate-400">{w.gender}</span>
                      </div>
                      <div className="text-[11px] text-slate-500 font-mono tabular-nums mt-0.5">
                        {w.employeeNo}
                      </div>
                    </td>
                    <td className="py-3 px-3">
                      <div className="text-slate-900 font-medium">
                        {w.department} · {w.roleTitle}
                      </div>
                      <div className="text-[11px] text-slate-500 mt-0.5 truncate max-w-[230px]" title={w.primaryRoomName}>
                        {w.radiationCategory} · {w.primaryRoomName}
                      </div>
                    </td>
                    <td className="py-3 px-3 whitespace-nowrap">
                      <div className="font-mono tabular-nums text-slate-800">{w.radiologyCertNo}</div>
                      <div className="text-[11px] text-slate-500 font-mono tabular-nums mt-0.5">
                        剂量计 {w.currentBadgeNo}
                      </div>
                    </td>
                    <td className="py-3 px-3 text-right font-mono tabular-nums whitespace-nowrap">
                      <div
                        className={`font-semibold ${
                          overLimit
                            ? 'text-rose-600'
                            : overInvestigate
                            ? 'text-amber-700'
                            : 'text-slate-900'
                        }`}
                      >
                        {w.annualCumulativeDoseMsV.toFixed(2)} / {w.annualLimitMsV} mSv
                      </div>
                      <div className="text-[11px] text-slate-500 mt-0.5">
                        生涯 {w.lifetimeCumulativeDoseMsV.toFixed(2)} mSv
                        {overInvestigate ? ' · 超调查水平' : ''}
                      </div>
                    </td>
                    <td className="py-3 px-3 whitespace-nowrap">
                      <div className="font-mono tabular-nums text-slate-800">
                        下次 {w.nextHealthExamDate || '离岗免检'}
                      </div>
                      <div
                        className={`text-[11px] font-medium mt-0.5 inline-flex items-center gap-1 ${
                          examDue.level === 'overdue'
                            ? 'text-rose-600'
                            : examDue.level === 'due_soon'
                            ? 'text-amber-700'
                            : 'text-emerald-700'
                        }`}
                      >
                        {examDue.level === 'normal' ? (
                          <CheckCircle2 className="w-3 h-3" />
                        ) : (
                          <AlertTriangle className="w-3 h-3" />
                        )}
                        <span>{examDue.label} · 共 {w.healthExams?.length || 0} 次体检</span>
                      </div>
                    </td>
                    <td className="py-3 px-3 whitespace-nowrap">
                      <div className={`font-semibold ${stMeta.textClass}`}>{stMeta.label}</div>
                      <div className={`text-[11px] mt-0.5 ${concMeta.textClass}`}>{concMeta.label}</div>
                    </td>
                    <td className="py-3 px-4 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-3">
                        <button
                          type="button"
                          onClick={() => setSelectedWorkerId(w.id)}
                          className="text-xs font-semibold text-blue-700 hover:underline inline-flex items-center gap-1 cursor-pointer"
                        >
                          <FileText className="w-3.5 h-3.5" />
                          一人一档
                        </button>
                        {canManage && (
                          <button
                            type="button"
                            onClick={() => {
                              setExamWorker(w);
                              setExamType('on_job');
                              setExamDate(new Date().toISOString().slice(0, 10));
                              setExamConclusion('qualified');
                            }}
                            className="text-xs font-medium text-slate-600 hover:text-slate-900 inline-flex items-center gap-1 cursor-pointer"
                          >
                            <Stethoscope className="w-3.5 h-3.5" />
                            登记体检
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      {/* 一人一档职业健康档案抽屉（支持打印） */}
      {selectedWorker && (
        <div className="fixed inset-0 z-50 bg-slate-900/45 backdrop-blur-[1px] flex justify-end">
          <div className="bg-white w-full max-w-2xl h-full border-l border-slate-200 flex flex-col overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between gap-3 shrink-0 print:border-b-2 print:border-slate-900">
              <div>
                <h3 className="text-base font-bold text-slate-900">
                  放射工作人员职业健康监护档案 · {selectedWorker.staffName}
                </h3>
                <div className="text-xs text-slate-500 font-mono tabular-nums mt-0.5">
                  工号 {selectedWorker.employeeNo} · {selectedWorker.department} · {selectedWorker.roleTitle} · 证号 {selectedWorker.radiologyCertNo}
                </div>
              </div>
              <div className="flex items-center gap-2 print:hidden">
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-white hover:bg-slate-50 border border-slate-200 rounded-lg inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                >
                  <Printer className="w-3.5 h-3.5" />
                  打印档案
                </button>
                <button
                  type="button"
                  onClick={() => setSelectedWorkerId(null)}
                  className="p-1.5 text-slate-400 hover:text-slate-700 cursor-pointer"
                  aria-label="关闭档案抽屉"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            <div className="flex-1 overflow-y-auto p-6 space-y-6 text-xs">
              {/* 1. 基本与持证信息 */}
              <section className="space-y-3">
                <div className="flex items-center justify-between border-b border-slate-200 pb-2 gap-2">
                  <h4 className="font-bold text-slate-900">一、职业史与法定持证信息</h4>
                  {canManage && (
                    <div className="flex items-center gap-2 print:hidden">
                      {!isEditingProfile && (
                        <button
                          type="button"
                          onClick={() => startEditProfile(selectedWorker)}
                          className="px-2.5 py-1 text-xs font-medium text-blue-700 hover:bg-blue-50 border border-slate-200 rounded inline-flex items-center gap-1 cursor-pointer"
                        >
                          <Edit3 className="w-3 h-3" />
                          编辑资料
                        </button>
                      )}
                      <select
                        value={selectedWorker.status}
                        onChange={e =>
                          void handleChangeWorkerStatus(
                            selectedWorker,
                            e.target.value as RadiationWorkerStatus
                          )
                        }
                        className="px-2 py-1 text-xs border border-slate-200 rounded bg-white text-slate-700 cursor-pointer"
                      >
                        <option value="active">在岗监测</option>
                        <option value="pregnancy_leave">孕期/哺乳期调离</option>
                        <option value="resigned">已离岗归档</option>
                      </select>
                    </div>
                  )}
                </div>

                {(selectedWorker.status === 'resigned' || selectedWorker.status === 'pregnancy_leave') &&
                  !(selectedWorker.healthExams || []).some(e => e.examType === 'off_job') && (
                    <div className="p-2.5 bg-amber-50 border border-amber-200 rounded-lg text-amber-800 flex items-center justify-between gap-2 print:hidden">
                      <span>
                        该人员已转为「{WORKER_STATUS_LABEL[selectedWorker.status].label}」，请按法规安排离岗/调离职业健康体检并收回在用个人剂量计。
                      </span>
                      {canManage && (
                        <button
                          type="button"
                          onClick={() => {
                            setExamWorker(selectedWorker);
                            setExamType('off_job');
                            setExamDate(new Date().toISOString().slice(0, 10));
                            setExamConclusion('qualified');
                          }}
                          className="px-2.5 py-1 bg-white border border-amber-300 rounded font-semibold text-amber-800 whitespace-nowrap shrink-0 cursor-pointer"
                        >
                          登记离岗体检
                        </button>
                      )}
                    </div>
                  )}

                {isEditingProfile ? (
                  <form onSubmit={handleSaveWorkerProfile} className="space-y-3 bg-slate-50 border border-slate-200 rounded-lg p-3.5 print:hidden">
                    <div className="grid grid-cols-2 gap-3">
                      <div>
                        <label className="block text-[11px] text-slate-600 mb-1">放射岗位职称</label>
                        <input value={editRoleTitle} onChange={e => setEditRoleTitle(e.target.value)} className="w-full p-1.5 bg-white border border-slate-300 rounded" />
                      </div>
                      <div>
                        <label className="block text-[11px] text-slate-600 mb-1">接触射线种类</label>
                        <input value={editCategory} onChange={e => setEditCategory(e.target.value)} className="w-full p-1.5 bg-white border border-slate-300 rounded" />
                      </div>
                      <div>
                        <label className="block text-[11px] text-slate-600 mb-1">主要工作场所/机房</label>
                        <select value={editRoomName} onChange={e => setEditRoomName(e.target.value)} className="w-full p-1.5 bg-white border border-slate-300 rounded">
                          <option value={editRoomName}>{editRoomName}</option>
                          {rooms.filter(r => r.roomName !== editRoomName).map(r => (
                            <option key={r.id} value={r.roomName}>{r.roomName}</option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label className="block text-[11px] text-slate-600 mb-1">放射工作人员证号</label>
                        <input value={editCertNo} onChange={e => setEditCertNo(e.target.value)} className="w-full p-1.5 bg-white border border-slate-300 rounded font-mono" />
                      </div>
                      <div>
                        <label className="block text-[11px] text-slate-600 mb-1">辐射防护培训证号</label>
                        <input value={editTrainingCertNo} onChange={e => setEditTrainingCertNo(e.target.value)} className="w-full p-1.5 bg-white border border-slate-300 rounded font-mono" />
                      </div>
                      <div>
                        <label className="block text-[11px] text-slate-600 mb-1">培训证有效期至</label>
                        <input type="date" value={editTrainingValidUntil} onChange={e => setEditTrainingValidUntil(e.target.value)} className="w-full p-1.5 bg-white border border-slate-300 rounded font-mono" />
                      </div>
                      <div>
                        <label className="block text-[11px] text-slate-600 mb-1">联系电话</label>
                        <input value={editPhone} onChange={e => setEditPhone(e.target.value)} className="w-full p-1.5 bg-white border border-slate-300 rounded font-mono" />
                      </div>
                      <div>
                        <label className="block text-[11px] text-slate-600 mb-1">管理备注</label>
                        <input value={editNotes} onChange={e => setEditNotes(e.target.value)} className="w-full p-1.5 bg-white border border-slate-300 rounded" />
                      </div>
                    </div>
                    <div className="flex justify-end gap-2 pt-2 border-t border-slate-200">
                      <button type="button" onClick={() => setIsEditingProfile(false)} className="px-3 py-1 border border-slate-200 bg-white rounded text-slate-600 cursor-pointer">取消</button>
                      <button type="submit" disabled={isSubmitting} className="px-3.5 py-1 bg-slate-900 hover:bg-slate-800 text-white rounded font-semibold cursor-pointer disabled:opacity-50">
                        {isSubmitting ? '保存中...' : '保存档案变更'}
                      </button>
                    </div>
                  </form>
                ) : (
                  <>
                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-x-4 gap-y-2.5">
                      <div>
                        <div className="text-[11px] text-slate-400">进入放射岗位日期</div>
                        <div className="font-mono tabular-nums text-slate-900 font-medium mt-0.5">{selectedWorker.hireDate}</div>
                      </div>
                      <div>
                        <div className="text-[11px] text-slate-400">接触射线种类</div>
                        <div className="text-slate-900 font-medium mt-0.5">{selectedWorker.radiationCategory}</div>
                      </div>
                      <div>
                        <div className="text-[11px] text-slate-400">主要工作场所</div>
                        <div className="text-slate-900 font-medium mt-0.5">{selectedWorker.primaryRoomName}</div>
                      </div>
                      <div>
                        <div className="text-[11px] text-slate-400">当前在佩剂量计编号</div>
                        <div className="font-mono tabular-nums text-slate-900 font-medium mt-0.5">{selectedWorker.currentBadgeNo}</div>
                      </div>
                      <div>
                        <div className="text-[11px] text-slate-400">辐射防护培训证号</div>
                        <div className="font-mono tabular-nums text-slate-900 font-medium mt-0.5">{selectedWorker.trainingCertNo || '待录入'}</div>
                      </div>
                      <div>
                        <div className="text-[11px] text-slate-400">培训证书有效期至</div>
                        <div className="font-mono tabular-nums text-slate-900 font-medium mt-0.5">{selectedWorker.trainingCertValidUntil || '—'}</div>
                      </div>
                    </div>
                    {selectedWorker.notes && (
                      <div className="text-slate-600 bg-slate-50 border border-slate-200 rounded-lg px-3 py-2">
                        管理备注：{selectedWorker.notes}
                      </div>
                    )}
                  </>
                )}
              </section>

              {/* 2. 个人剂量累计与监测曲线表 */}
              <section className="space-y-3">
                <div className="flex items-center justify-between border-b border-slate-200 pb-2">
                  <h4 className="font-bold text-slate-900">二、个人外照射剂量监测履历（Hp(10)）</h4>
                  <span className="font-mono tabular-nums text-slate-600">
                    年累计 <strong className={selectedWorker.annualCumulativeDoseMsV >= 5 ? 'text-amber-700' : 'text-slate-900'}>{selectedWorker.annualCumulativeDoseMsV.toFixed(2)}</strong> / {selectedWorker.annualLimitMsV} mSv · 生涯 {selectedWorker.lifetimeCumulativeDoseMsV.toFixed(2)} mSv
                  </span>
                </div>
                {/* 年限值对比刻度条 */}
                <div>
                  <div className="flex items-center justify-between text-[11px] text-slate-500 mb-1">
                    <span>年度剂量占国家限值（20 mSv）比例 · 5 mSv 为院内调查警戒线</span>
                    <span className="font-mono tabular-nums font-semibold text-slate-800">
                      {Math.min(100, (selectedWorker.annualCumulativeDoseMsV / selectedWorker.annualLimitMsV) * 100).toFixed(1)}%
                    </span>
                  </div>
                  <div className="relative h-2 bg-slate-100 rounded-full overflow-hidden border border-slate-200">
                    <div
                      className={`h-full ${
                        selectedWorker.annualCumulativeDoseMsV >= 20
                          ? 'bg-rose-600'
                          : selectedWorker.annualCumulativeDoseMsV >= 5
                          ? 'bg-amber-500'
                          : 'bg-blue-600'
                      }`}
                      style={{
                        width: `${Math.min(100, (selectedWorker.annualCumulativeDoseMsV / selectedWorker.annualLimitMsV) * 100)}%`
                      }}
                    />
                    <div
                      className="absolute top-0 bottom-0 w-0.5 bg-amber-700/70"
                      style={{ left: '25%' }}
                      title="院内调查水平 5 mSv (25%)"
                    />
                  </div>
                </div>
                <table className="w-full text-xs text-left border-collapse border border-slate-200">
                  <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                    <tr>
                      <th className="py-2 px-3">监测季度</th>
                      <th className="py-2 px-3">剂量计编号</th>
                      <th className="py-2 px-3 text-right">读数 (mSv)</th>
                      <th className="py-2 px-3">出具日期</th>
                      <th className="py-2 px-3">调查与备注</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    {(selectedWorker.doseHistory || []).length === 0 ? (
                      <tr>
                        <td colSpan={5} className="py-5 text-center text-slate-400">暂无已出报告的历史剂量读数</td>
                      </tr>
                    ) : (
                      selectedWorker.doseHistory.map(h => (
                        <tr key={`${h.quarter}-${h.badgeNo}`}>
                          <td className="py-2 px-3 font-mono tabular-nums font-semibold text-slate-800">{h.quarter}</td>
                          <td className="py-2 px-3 font-mono tabular-nums text-slate-600">{h.badgeNo}</td>
                          <td className={`py-2 px-3 text-right font-mono tabular-nums font-semibold ${h.overInvestigation ? 'text-amber-700' : 'text-slate-900'}`}>
                            {h.doseMsV.toFixed(2)}
                          </td>
                          <td className="py-2 px-3 font-mono tabular-nums text-slate-500">{h.measuredAt}</td>
                          <td className="py-2 px-3 text-slate-600">{h.investigationNote || '正常'}</td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </section>

              {/* 3. 历次职业健康体检记录 */}
              <section className="space-y-3">
                <div className="flex items-center justify-between border-b border-slate-200 pb-2">
                  <h4 className="font-bold text-slate-900">三、历次职业健康检查记录（岗前 / 在岗 / 离岗 / 应急）</h4>
                  {canManage && (
                    <button
                      type="button"
                      onClick={() => {
                        setExamWorker(selectedWorker);
                        setExamType('on_job');
                        setExamDate(new Date().toISOString().slice(0, 10));
                        setExamConclusion('qualified');
                      }}
                      className="text-xs font-semibold text-blue-700 hover:underline inline-flex items-center gap-1 print:hidden cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      追加体检记录
                    </button>
                  )}
                </div>
                <div className="divide-y divide-slate-200 border border-slate-200 rounded-lg">
                  {(selectedWorker.healthExams || []).length === 0 ? (
                    <div className="py-6 text-center text-slate-400">暂无体检记录</div>
                  ) : (
                    selectedWorker.healthExams.map(ex => (
                      <div key={ex.id} className="p-3.5 space-y-1">
                        <div className="flex items-center justify-between gap-2 flex-wrap">
                          <div className="font-semibold text-slate-900">
                            {EXAM_TYPE_LABEL[ex.examType]} · <span className="font-mono tabular-nums">{ex.examDate}</span>
                          </div>
                          <span className={`font-semibold ${EXAM_CONCLUSION_LABEL[ex.conclusion].textClass}`}>
                            {EXAM_CONCLUSION_LABEL[ex.conclusion].label}
                          </span>
                        </div>
                        <div className="text-[11px] text-slate-500">
                          检查机构：{ex.hospitalName} · 报告号 <span className="font-mono">{ex.reportNo}</span>
                          {ex.nextExamDate ? ` · 下次复查 ${ex.nextExamDate}` : ''}
                        </div>
                        {ex.abnormalFindings && (
                          <div className="text-slate-700">关键检查所见：{ex.abnormalFindings}</div>
                        )}
                        {ex.doctorOpinion && (
                          <div className="text-slate-600">主检医师意见：{ex.doctorOpinion}</div>
                        )}
                      </div>
                    ))
                  )}
                </div>
              </section>
            </div>
          </div>
        </div>
      )}

      {/* 弹窗：新建放射工作人员职业健康档案 */}
      {isAddWorkerOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/45 backdrop-blur-[1px] flex items-center justify-center p-4">
          <div className="bg-white rounded-xl border border-slate-200 max-w-lg w-full p-5 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <h3 className="text-sm font-bold text-slate-900">直接新建放射工作人员职业健康档案</h3>
              <button type="button" onClick={() => setIsAddWorkerOpen(false)} className="text-slate-400 hover:text-slate-700 cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleCreateWorker} className="space-y-3 text-xs">
              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block font-medium text-slate-700 mb-1">姓名 *</label>
                  <input required value={newName} onChange={e => setNewName(e.target.value)} className="w-full p-2 border border-slate-300 rounded-lg" />
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">工号</label>
                  <input value={newEmpNo} onChange={e => setNewEmpNo(e.target.value)} placeholder="如 WL-FS-210" className="w-full p-2 border border-slate-300 rounded-lg font-mono" />
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">性别</label>
                  <select value={newGender} onChange={e => setNewGender(e.target.value as '男' | '女')} className="w-full p-2 border border-slate-300 rounded-lg bg-white">
                    <option value="男">男</option>
                    <option value="女">女</option>
                  </select>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-medium text-slate-700 mb-1">所属科室 *</label>
                  <input required value={newDept} onChange={e => setNewDept(e.target.value)} className="w-full p-2 border border-slate-300 rounded-lg" />
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">放射岗位</label>
                  <input value={newRole} onChange={e => setNewRole(e.target.value)} className="w-full p-2 border border-slate-300 rounded-lg" />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-medium text-slate-700 mb-1">接触射线种类</label>
                  <select value={newCategory} onChange={e => setNewCategory(e.target.value)} className="w-full p-2 border border-slate-300 rounded-lg bg-white">
                    <option value="X射线影像诊断">X射线影像诊断</option>
                    <option value="介入放射学">介入放射学</option>
                    <option value="术中C臂透视">术中C臂透视</option>
                    <option value="牙科放射">牙科放射</option>
                    <option value="核医学">核医学</option>
                    <option value="放射治疗">放射治疗</option>
                  </select>
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">主要机房/场所</label>
                  <input value={newRoom} onChange={e => setNewRoom(e.target.value)} className="w-full p-2 border border-slate-300 rounded-lg" />
                </div>
              </div>
              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block font-medium text-slate-700 mb-1">放射工作人员证号</label>
                  <input value={newCertNo} onChange={e => setNewCertNo(e.target.value)} className="w-full p-2 border border-slate-300 rounded-lg font-mono" />
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">剂量计编号</label>
                  <input value={newBadgeNo} onChange={e => setNewBadgeNo(e.target.value)} placeholder="自动生成" className="w-full p-2 border border-slate-300 rounded-lg font-mono" />
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">最近体检日期</label>
                  <input type="date" value={newExamDate} onChange={e => setNewExamDate(e.target.value)} className="w-full p-2 border border-slate-300 rounded-lg font-mono" />
                </div>
              </div>
              <div className="flex justify-end gap-2 pt-3 border-t border-slate-200">
                <button type="button" onClick={() => setIsAddWorkerOpen(false)} className="px-3.5 py-1.5 border border-slate-200 rounded-lg text-slate-600 cursor-pointer">取消</button>
                <button type="submit" disabled={isSubmitting} className="px-4 py-1.5 bg-slate-900 hover:bg-slate-800 text-white rounded-lg font-semibold cursor-pointer disabled:opacity-50">
                  {isSubmitting ? '建档中...' : '确认建档'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* 弹窗：追加职业健康体检记录 */}
      {examWorker && (
        <div className="fixed inset-0 z-50 bg-slate-900/45 backdrop-blur-[1px] flex items-center justify-center p-4">
          <div className="bg-white rounded-xl border border-slate-200 max-w-lg w-full p-5 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <h3 className="text-sm font-bold text-slate-900">
                登记职业健康检查 · {examWorker.staffName} ({examWorker.department})
              </h3>
              <button type="button" onClick={() => setExamWorker(null)} className="text-slate-400 hover:text-slate-700 cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleAppendExam} className="space-y-3 text-xs">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-medium text-slate-700 mb-1">检查类型</label>
                  <select value={examType} onChange={e => setExamType(e.target.value as RadiationExamType)} className="w-full p-2 border border-slate-300 rounded-lg bg-white">
                    <option value="on_job">在岗定期体检（每2年）</option>
                    <option value="pre_job">岗前职业健康体检</option>
                    <option value="off_job">离岗职业健康体检</option>
                    <option value="emergency">应急/超剂量复查体检</option>
                  </select>
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">体检日期</label>
                  <input type="date" required value={examDate} onChange={e => setExamDate(e.target.value)} className="w-full p-2 border border-slate-300 rounded-lg font-mono" />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-medium text-slate-700 mb-1">职业健康检查机构</label>
                  <input required value={examHospital} onChange={e => setExamHospital(e.target.value)} className="w-full p-2 border border-slate-300 rounded-lg" />
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">体检报告单号</label>
                  <input value={examReportNo} onChange={e => setExamReportNo(e.target.value)} placeholder="自动生成或填入报告号" className="w-full p-2 border border-slate-300 rounded-lg font-mono" />
                </div>
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">职业适任性结论</label>
                <select value={examConclusion} onChange={e => setExamConclusion(e.target.value as RadiationExamConclusion)} className="w-full p-2 border border-slate-300 rounded-lg bg-white">
                  <option value="qualified">可从事放射工作</option>
                  <option value="conditional">限制条件从事放射工作</option>
                  <option value="temporarily_unfit">暂时不宜从事放射工作</option>
                  <option value="unfit_transfer">不宜从事，建议调离放射岗位</option>
                </select>
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">关键检验所见（血象/晶状体/微核/染色体等）</label>
                <textarea rows={2} value={examFindings} onChange={e => setExamFindings(e.target.value)} className="w-full p-2 border border-slate-300 rounded-lg" />
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">主检医师意见</label>
                <input value={examOpinion} onChange={e => setExamOpinion(e.target.value)} className="w-full p-2 border border-slate-300 rounded-lg" />
              </div>
              <div className="flex justify-end gap-2 pt-3 border-t border-slate-200">
                <button type="button" onClick={() => setExamWorker(null)} className="px-3.5 py-1.5 border border-slate-200 rounded-lg text-slate-600 cursor-pointer">取消</button>
                <button type="submit" disabled={isSubmitting} className="px-4 py-1.5 bg-slate-900 hover:bg-slate-800 text-white rounded-lg font-semibold cursor-pointer disabled:opacity-50">
                  {isSubmitting ? '保存中...' : '保存体检记录'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
