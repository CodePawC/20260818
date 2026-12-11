import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowUpRight,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Download,
  Plus,
  Search,
  Trash2,
  X
} from 'lucide-react';
import type { AuthUser } from '../../../types';
import type {
  RadiationTrainingAttendee,
  RadiationTrainingCategory,
  RadiationTrainingSession,
  RadiationWorkerDossier
} from '../../../types/radiationSafetyTypes';
import { getDueStatus } from '../../../utils/specialRegulatoryStore';

interface RadiationTrainingTabProps {
  sessions: RadiationTrainingSession[];
  workers: RadiationWorkerDossier[];
  currentUser?: AuthUser;
  canManage: boolean;
  onNavigateToHospitalTraining?: () => void;
  onRefresh: () => Promise<void>;
  showToast?: (message: string, type?: 'success' | 'warning' | 'error' | 'info') => void;
}

const CATEGORY_META: Record<RadiationTrainingCategory, { label: string; desc: string; textClass: string }> = {
  external_cert: {
    label: '生态部/卫健委放射防护证',
    desc: '国家或省级统一机考，证书通常 5 年复审',
    textClass: 'text-amber-700'
  },
  new_worker_prejob: {
    label: '新进人员岗前辐射培训',
    desc: '新进/轮转放射人员上岗前强制法规与操作考核',
    textClass: 'text-emerald-700'
  },
  annual_refresher: {
    label: '年度辐射防护复训考核',
    desc: '全院涉放射科室年度例行安全与降剂量复训',
    textClass: 'text-blue-700'
  },
  emergency_drill: {
    label: '辐射事故应急演练',
    desc: '联锁故障、误照射处置及 2 小时应急直报演练',
    textClass: 'text-rose-700'
  }
};

const neutralizeCsvCell = (value: unknown): string => {
  const s = String(value ?? '');
  const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
  return `"${safe.replace(/"/g, '""')}"`;
};

export const RadiationTrainingTab: React.FC<RadiationTrainingTabProps> = ({
  sessions,
  workers,
  currentUser,
  canManage,
  onNavigateToHospitalTraining,
  onRefresh,
  showToast
}) => {
  const [viewMode, setViewMode] = useState<'sessions' | 'certificates'>('sessions');
  const [catFilter, setCatFilter] = useState<'all' | RadiationTrainingCategory>('all');
  const [keyword, setKeyword] = useState('');
  const [expandedId, setExpandedId] = useState<string | null>(sessions[0]?.id || null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  // 新建辐射培训考核场次弹窗
  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [category, setCategory] = useState<RadiationTrainingCategory>('annual_refresher');
  const [title, setTitle] = useState('');
  const [trainingDate, setTrainingDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [durationHours, setDurationHours] = useState('4');
  const [department, setDepartment] = useState('全院涉放射科室');
  const [location, setLocation] = useState('行政楼 3F 学术报告厅');
  const [trainerName, setTrainerName] = useState(currentUser?.name || '孙建国');
  const [organizer, setOrganizer] = useState('院放射防护管理办公室 / 医学装备科');
  const [summary, setSummary] = useState('覆盖电离辐射防护三原则、个人剂量计规范佩戴、介入降剂量与应急处置考核。');
  const [attendees, setAttendees] = useState<RadiationTrainingAttendee[]>([
    {
      id: 'ratt-init-1',
      name: '',
      employeeNo: '',
      department: '医学影像科',
      role: '放射技师',
      theoryScore: 92,
      practicalScore: 94,
      passed: true,
      certNo: '',
      certValidUntil: `${new Date().getFullYear() + 2}-${new Date().toISOString().slice(5, 10)}`
    }
  ]);

  // 补考登记弹窗
  const [retakeTarget, setRetakeTarget] = useState<{ session: RadiationTrainingSession; attendee: RadiationTrainingAttendee } | null>(null);
  const [retakeTheory, setRetakeTheory] = useState('90');
  const [retakePractical, setRetakePractical] = useState('92');
  const [retakeCertNo, setRetakeCertNo] = useState('');
  const [retakeValidUntil, setRetakeValidUntil] = useState(() => `${new Date().getFullYear() + 2}-${new Date().toISOString().slice(5, 10)}`);

  const filteredSessions = useMemo(() => {
    const q = keyword.trim().toLowerCase();
    return sessions.filter(s => {
      if (catFilter !== 'all' && s.category !== catFilter) return false;
      if (q) {
        const hitAtt = (s.attendees || []).some(
          a => a.name.toLowerCase().includes(q) || (a.certNo || '').toLowerCase().includes(q)
        );
        const hay = `${s.id} ${s.title} ${s.department} ${s.organizer} ${s.trainerName}`.toLowerCase();
        if (!hay.includes(q) && !hitAtt) return false;
      }
      return true;
    });
  }, [sessions, catFilter, keyword]);

  const activeWorkerCerts = useMemo(() => {
    const q = keyword.trim().toLowerCase();
    return workers
      .filter(w => w.status !== 'resigned')
      .filter(w => {
        if (!q) return true;
        return `${w.staffName} ${w.employeeNo} ${w.department} ${w.trainingCertNo || ''} ${w.radiologyCertNo}`.toLowerCase().includes(q);
      });
  }, [workers, keyword]);

  const fillActiveWorkersToAttendees = () => {
    const active = workers.filter(w => w.status === 'active').slice(0, 12);
    if (active.length === 0) return;
    const validYears = category === 'external_cert' ? 5 : 2;
    const validUntil = `${new Date().getFullYear() + validYears}-${trainingDate.slice(5, 10)}`;
    setAttendees(
      active.map((w, idx) => ({
        id: `ratt-w-${w.id}-${idx}`,
        workerId: w.id,
        name: w.staffName,
        employeeNo: w.employeeNo,
        department: w.department,
        role: w.roleTitle,
        theoryScore: 92,
        practicalScore: 94,
        passed: true,
        certNo: '',
        certValidUntil: validUntil
      }))
    );
    showToast?.(`已一键导入 ${active.length} 名在岗放射工作人员`, 'info');
  };

  const handleSubmitSession = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) {
      showToast?.('请填写辐射培训与考核主题', 'warning');
      return;
    }
    const validAttendees = attendees.filter(a => a.name.trim());
    if (validAttendees.length === 0) {
      showToast?.('请至少录入一名参训人员', 'warning');
      return;
    }
    setIsSubmitting(true);
    try {
      const res = await fetch('/api/radiation-safety/training-sessions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          category,
          title: title.trim(),
          trainingDate,
          durationHours: Number(durationHours) || 2,
          department: department.trim(),
          location: location.trim(),
          trainerName: trainerName.trim(),
          organizer: organizer.trim(),
          summary: summary.trim(),
          attendees: validAttendees
        })
      });
      const json = await res.json();
      if (!res.ok || !json?.success) throw new Error(json?.error || '归档培训考核失败');
      setIsCreateOpen(false);
      setTitle('');
      showToast?.(
        `已归档辐射安全培训考核「${json.data.id}」，并自动同步至全院设备培训总账`,
        'success'
      );
      await onRefresh();
    } catch (err: any) {
      showToast?.(err?.message || '保存失败', 'error');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleSubmitRetake = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!retakeTarget) return;
    setIsSubmitting(true);
    try {
      const res = await fetch(
        `/api/radiation-safety/training-sessions/${encodeURIComponent(retakeTarget.session.id)}/attendees/${encodeURIComponent(retakeTarget.attendee.id)}`,
        {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            theoryScore: Number(retakeTheory) || 0,
            practicalScore: Number(retakePractical) || 0,
            certNo: retakeCertNo.trim() || undefined,
            certValidUntil: retakeValidUntil || undefined
          })
        }
      );
      const json = await res.json();
      if (!res.ok || !json?.success) throw new Error(json?.error || '登记补考失败');
      setRetakeTarget(null);
      showToast?.(
        `已登记「${retakeTarget.attendee.name}」补考成绩并同步全院培训总账与人员证书效期`,
        'success'
      );
      await onRefresh();
    } catch (err: any) {
      showToast?.(err?.message || '补考登记失败', 'error');
    } finally {
      setIsSubmitting(false);
    }
  };

  const scheduleWorkerRefresher = (worker: RadiationWorkerDossier) => {
    const today = new Date().toISOString().slice(0, 10);
    setCategory('annual_refresher');
    setTitle(`${new Date().getFullYear()}年辐射防护证书复训考核（${worker.staffName}）`);
    setTrainingDate(today);
    setDepartment(worker.department);
    setAttendees([
      {
        id: `ratt-ref-${worker.id}`,
        workerId: worker.id,
        name: worker.staffName,
        employeeNo: worker.employeeNo,
        department: worker.department,
        role: worker.roleTitle,
        theoryScore: 92,
        practicalScore: 94,
        passed: true,
        certNo: worker.trainingCertNo || '',
        certValidUntil: `${new Date().getFullYear() + 2}-${today.slice(5, 10)}`
      }
    ]);
    setIsCreateOpen(true);
  };

  const handleExportCsv = () => {
    const headers = [
      '场次编号', '培训分类', '培训主题', '日期', '学时', '参训科室', '主讲/考核机构',
      '参训人', '工号', '科室', '理论分', '实操分', '考核结论', '培训证号', '证书有效期至', '全院总账同步ID'
    ];
    const rows: (string | number)[][] = [];
    for (const s of filteredSessions) {
      for (const a of s.attendees || []) {
        rows.push([
          s.id,
          CATEGORY_META[s.category].label,
          s.title,
          s.trainingDate,
          s.durationHours,
          s.department,
          s.organizer,
          a.name,
          a.employeeNo || '',
          a.department,
          a.theoryScore,
          a.practicalScore,
          a.passed ? '考核合格' : '未通过需补考',
          a.certNo || '',
          a.certValidUntil || '',
          s.syncedToHospitalTrainingId || ''
        ]);
      }
    }
    const csv = '\uFEFF' + [headers, ...rows].map(r => r.map(neutralizeCsvCell).join(',')).join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `辐射安全与防护培训考核台账_${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    showToast?.('已导出辐射安全培训考核台账 CSV', 'success');
  };

  return (
    <div className="space-y-3.5">
      {/* 工具条与分类切换 */}
      <div className="px-4 pt-3 flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
            <button
              type="button"
              onClick={() => setViewMode('sessions')}
              className={`px-3 py-1 text-xs font-semibold rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                viewMode === 'sessions' ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              培训与考核场次 ({sessions.length})
            </button>
            <button
              type="button"
              onClick={() => setViewMode('certificates')}
              className={`px-3 py-1 text-xs font-semibold rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                viewMode === 'certificates' ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              人员辐射证到期台账 ({activeWorkerCerts.length})
            </button>
          </div>

          {viewMode === 'sessions' && (
            <select
              value={catFilter}
              onChange={e => setCatFilter(e.target.value as 'all' | RadiationTrainingCategory)}
              className="px-2.5 py-1.5 text-xs bg-white border border-slate-200 rounded-lg text-slate-700 cursor-pointer"
            >
              <option value="all">全部辐射培训类型</option>
              <option value="external_cert">生态部/卫健委放射防护证</option>
              <option value="new_worker_prejob">新进人员岗前辐射培训</option>
              <option value="annual_refresher">年度辐射防护复训考核</option>
              <option value="emergency_drill">辐射事故应急演练</option>
            </select>
          )}

          <div className="relative min-w-[200px]">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={keyword}
              onChange={e => setKeyword(e.target.value)}
              placeholder="搜索主题、人员姓名或证书号..."
              className="w-full pl-8 pr-3 py-1.5 text-xs bg-white border border-slate-200 rounded-lg text-slate-800 focus:outline-none focus:border-blue-500"
            />
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0 flex-wrap">
          {onNavigateToHospitalTraining && (
            <button
              type="button"
              onClick={onNavigateToHospitalTraining}
              className="px-3 py-1.5 text-xs font-medium text-blue-700 bg-blue-50 hover:bg-blue-100 border border-blue-200 rounded-lg inline-flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <span>查看全院培训总账</span>
              <ArrowUpRight className="w-3.5 h-3.5" />
            </button>
          )}
          <button
            type="button"
            onClick={handleExportCsv}
            className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-white hover:bg-slate-50 border border-slate-200 rounded-lg inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            导出培训台账
          </button>
          {canManage && (
            <button
              type="button"
              onClick={() => setIsCreateOpen(true)}
              className="px-3.5 py-1.5 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              新建辐射培训考核
            </button>
          )}
        </div>
      </div>

      {/* 视图 A：培训考核场次列表 */}
      {viewMode === 'sessions' && (
        <div className="divide-y divide-slate-200 border-t border-slate-200">
          {filteredSessions.length === 0 ? (
            <div className="py-12 text-center text-xs text-slate-400">
              暂无符合条件的辐射安全培训考核场次
            </div>
          ) : (
            filteredSessions.map(s => {
              const isExpanded = expandedId === s.id;
              const meta = CATEGORY_META[s.category];
              return (
                <div key={s.id} className="p-4 hover:bg-slate-50/40 transition-colors">
                  <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
                    <div className="space-y-1 min-w-0">
                      <div className="flex items-center gap-2.5 flex-wrap">
                        <span className="text-sm font-bold text-slate-900">{s.title}</span>
                        <span className={`text-xs font-semibold ${meta.textClass}`}>{meta.label}</span>
                      </div>
                      <div className="text-[11px] text-slate-500">
                        <span className="font-mono tabular-nums">{s.id}</span> ·{' '}
                        <span className="font-mono tabular-nums">{s.trainingDate}</span> ({s.durationHours}学时) ·{' '}
                        {s.department} · 主办/发证：{s.organizer} · 主讲：{s.trainerName}
                        {s.syncedToHospitalTrainingId ? (
                          <span className="text-emerald-700 font-medium">
                            {' '}· 已同步全院培训总账 ({s.syncedToHospitalTrainingId})
                          </span>
                        ) : null}
                      </div>
                      <div className="text-xs text-slate-600">{s.summary}</div>
                    </div>

                    <div className="flex items-center gap-4 shrink-0">
                      <div className="text-right font-mono tabular-nums">
                        <div className="text-xs font-bold text-slate-900">
                          达标 {s.passCount}/{s.totalCount} ({s.passRate}%)
                        </div>
                        <div className="text-[11px] text-slate-400">{s.location}</div>
                      </div>
                      <button
                        type="button"
                        onClick={() => setExpandedId(isExpanded ? null : s.id)}
                        className="px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg inline-flex items-center gap-1 whitespace-nowrap cursor-pointer"
                      >
                        <span>考核成绩与证书</span>
                        {isExpanded ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                      </button>
                    </div>
                  </div>

                  {isExpanded && (
                    <div className="mt-3 pt-3 border-t border-slate-100 overflow-x-auto">
                      <table className="w-full text-xs text-left border-collapse">
                        <thead className="bg-slate-50 text-slate-500 font-medium">
                          <tr>
                            <th className="py-2 px-3">参训人员</th>
                            <th className="py-2 px-3">科室 / 岗位</th>
                            <th className="py-2 px-3 text-right">理论成绩</th>
                            <th className="py-2 px-3 text-right">实操成绩</th>
                            <th className="py-2 px-3">考核结论</th>
                            <th className="py-2 px-3">放射防护培训证号</th>
                            <th className="py-2 px-3 text-right">证书有效期至</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {(s.attendees || []).map(att => {
                            const certDue = att.certValidUntil ? getDueStatus(att.certValidUntil, 90) : null;
                            return (
                              <tr key={att.id}>
                                <td className="py-2 px-3 font-semibold text-slate-900">
                                  {att.name}
                                  {att.employeeNo ? (
                                    <span className="ml-1.5 text-[11px] font-mono text-slate-400">{att.employeeNo}</span>
                                  ) : null}
                                </td>
                                <td className="py-2 px-3 text-slate-600">{att.department} · {att.role}</td>
                                <td className="py-2 px-3 text-right font-mono tabular-nums">{att.theoryScore}</td>
                                <td className="py-2 px-3 text-right font-mono tabular-nums">{att.practicalScore}</td>
                                <td className="py-2 px-3">
                                  {att.passed ? (
                                    <span className="text-emerald-700 font-semibold inline-flex items-center gap-1">
                                      <CheckCircle2 className="w-3.5 h-3.5" />
                                      考核合格
                                    </span>
                                  ) : (
                                    <div className="inline-flex items-center gap-2">
                                      <span className="text-rose-600 font-semibold inline-flex items-center gap-1">
                                        <AlertTriangle className="w-3.5 h-3.5" />
                                        未通过需补考
                                      </span>
                                      {canManage && (
                                        <button
                                          type="button"
                                          onClick={() => {
                                            setRetakeTarget({ session: s, attendee: att });
                                            setRetakeTheory(String(Math.max(85, att.theoryScore)));
                                            setRetakePractical(String(Math.max(85, att.practicalScore)));
                                            setRetakeCertNo(att.certNo || '');
                                            const validYears = s.category === 'external_cert' ? 5 : 2;
                                            setRetakeValidUntil(
                                              att.certValidUntil ||
                                                `${new Date().getFullYear() + validYears}-${new Date().toISOString().slice(5, 10)}`
                                            );
                                          }}
                                          className="text-xs font-semibold text-blue-700 hover:underline cursor-pointer"
                                        >
                                          登记补考
                                        </button>
                                      )}
                                    </div>
                                  )}
                                </td>
                                <td className="py-2 px-3 font-mono tabular-nums text-slate-700">{att.certNo || '—'}</td>
                                <td className="py-2 px-3 text-right font-mono tabular-nums">
                                  {att.certValidUntil ? (
                                    <span
                                      className={
                                        certDue?.level === 'overdue'
                                          ? 'text-rose-600 font-semibold'
                                          : certDue?.level === 'due_soon'
                                          ? 'text-amber-700 font-semibold inline-flex items-center gap-1'
                                          : 'text-slate-700'
                                      }
                                    >
                                      {certDue?.level === 'due_soon' && <Clock className="w-3 h-3" />}
                                      {att.certValidUntil}
                                    </span>
                                  ) : (
                                    '—'
                                  )}
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>
      )}

      {/* 视图 B：在岗人员辐射安全培训证到期监控台账 */}
      {viewMode === 'certificates' && (
        <div className="overflow-x-auto border-t border-slate-200">
          <table className="w-full text-xs text-left border-collapse min-w-[920px]">
            <thead className="bg-slate-50 text-slate-600 font-semibold border-b border-slate-200">
              <tr>
                <th className="py-2.5 px-4">放射工作人员 / 工号</th>
                <th className="py-2.5 px-3">科室与岗位</th>
                <th className="py-2.5 px-3">放射工作人员证号</th>
                <th className="py-2.5 px-3">辐射安全与防护培训证号</th>
                <th className="py-2.5 px-3">证书有效期至</th>
                <th className="py-2.5 px-4 text-right">复训预警与操作</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {activeWorkerCerts.map(w => {
                const due = w.trainingCertValidUntil ? getDueStatus(w.trainingCertValidUntil, 90) : null;
                return (
                  <tr key={w.id} className="hover:bg-slate-50/70">
                    <td className="py-3 px-4">
                      <div className="font-semibold text-slate-900">{w.staffName}</div>
                      <div className="text-[11px] font-mono text-slate-500">{w.employeeNo}</div>
                    </td>
                    <td className="py-3 px-3 text-slate-800">{w.department} · {w.roleTitle}</td>
                    <td className="py-3 px-3 font-mono tabular-nums text-slate-700">{w.radiologyCertNo}</td>
                    <td className="py-3 px-3 font-mono tabular-nums text-slate-900 font-medium">{w.trainingCertNo || '待补录'}</td>
                    <td className="py-3 px-3 font-mono tabular-nums text-slate-800">{w.trainingCertValidUntil || '—'}</td>
                    <td className="py-3 px-4 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-3">
                        {!due ? (
                          <span className="text-amber-700 font-semibold">未登记效期</span>
                        ) : (
                          <span
                            className={`font-semibold ${
                              due.level === 'overdue'
                                ? 'text-rose-600'
                                : due.level === 'due_soon'
                                ? 'text-amber-700'
                                : 'text-emerald-700'
                            }`}
                          >
                            {due.label}
                          </span>
                        )}
                        {canManage && (
                          <button
                            type="button"
                            onClick={() => scheduleWorkerRefresher(w)}
                            className="text-xs font-semibold text-blue-700 hover:underline cursor-pointer"
                          >
                            安排复训
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {/* 弹窗：新建辐射安全培训考核（自动同步至全院设备培训总账） */}
      {isCreateOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/45 backdrop-blur-[1px] flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white rounded-xl border border-slate-200 max-w-2xl w-full p-5 space-y-4 my-6">
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <div>
                <h3 className="text-sm font-bold text-slate-900">新建辐射安全与防护培训考核场次</h3>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  保存后将自动同步至「设备培训与持证」全院总账，并自动更新匹配放射人员的培训证书有效期
                </p>
              </div>
              <button type="button" onClick={() => setIsCreateOpen(false)} className="text-slate-400 hover:text-slate-700 cursor-pointer"><X className="w-4 h-4" /></button>
            </div>

            <form onSubmit={handleSubmitSession} className="space-y-3 text-xs">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <div>
                  <label className="block font-medium text-slate-700 mb-1">辐射培训分类</label>
                  <select
                    value={category}
                    onChange={e => setCategory(e.target.value as RadiationTrainingCategory)}
                    className="w-full p-2 border border-slate-300 rounded-lg bg-white"
                  >
                    <option value="external_cert">生态部/卫健委放射防护证培训</option>
                    <option value="new_worker_prejob">新进放射人员岗前培训考核</option>
                    <option value="annual_refresher">年度辐射防护复训考核</option>
                    <option value="emergency_drill">辐射事故应急演练考核</option>
                  </select>
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">培训日期与学时</label>
                  <div className="flex gap-2">
                    <input type="date" required value={trainingDate} onChange={e => setTrainingDate(e.target.value)} className="flex-1 p-2 border border-slate-300 rounded-lg font-mono" />
                    <input type="number" step="0.5" min={0.5} value={durationHours} onChange={e => setDurationHours(e.target.value)} className="w-20 p-2 border border-slate-300 rounded-lg font-mono" title="学时" />
                  </div>
                </div>
              </div>

              <div>
                <label className="block font-medium text-slate-700 mb-1">培训与考核主题 *</label>
                <input required value={title} onChange={e => setTitle(e.target.value)} placeholder="如：2026年度全院放射工作人员防护规范与剂量管理复训" className="w-full p-2 border border-slate-300 rounded-lg" />
              </div>

              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block font-medium text-slate-700 mb-1">参训科室范围</label>
                  <input value={department} onChange={e => setDepartment(e.target.value)} className="w-full p-2 border border-slate-300 rounded-lg" />
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">主办/发证机构</label>
                  <input value={organizer} onChange={e => setOrganizer(e.target.value)} className="w-full p-2 border border-slate-300 rounded-lg" />
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">主讲/考核人</label>
                  <input value={trainerName} onChange={e => setTrainerName(e.target.value)} className="w-full p-2 border border-slate-300 rounded-lg" />
                </div>
              </div>

              <div>
                <label className="block font-medium text-slate-700 mb-1">考核内容与法规要点</label>
                <textarea rows={2} value={summary} onChange={e => setSummary(e.target.value)} className="w-full p-2 border border-slate-300 rounded-lg" />
              </div>

              {/* 参训人员与成绩 */}
              <div className="space-y-2">
                <div className="flex items-center justify-between flex-wrap gap-2">
                  <label className="font-semibold text-slate-800">参训考核人员与证书效期（理论≥80且实操≥80合格）</label>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={fillActiveWorkersToAttendees}
                      className="px-2.5 py-1 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded cursor-pointer"
                    >
                      导入在岗放射人员
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setAttendees(prev => [
                          ...prev,
                          {
                            id: `ratt-${Date.now()}-${prev.length}`,
                            name: '',
                            employeeNo: '',
                            department: '医学影像科',
                            role: '放射技师',
                            theoryScore: 90,
                            practicalScore: 92,
                            passed: true,
                            certNo: '',
                            certValidUntil: `${new Date().getFullYear() + 2}-${trainingDate.slice(5, 10)}`
                          }
                        ])
                      }
                      className="px-2.5 py-1 text-xs font-medium text-blue-700 bg-blue-50 hover:bg-blue-100 rounded inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Plus className="w-3 h-3" />
                      添加人员
                    </button>
                  </div>
                </div>
                <div className="space-y-1.5 max-h-48 overflow-y-auto pr-1">
                  {attendees.map((att, idx) => (
                    <div key={att.id} className="grid grid-cols-12 gap-1.5 items-center bg-slate-50 p-2 rounded-lg border border-slate-200">
                      <input
                        placeholder="姓名"
                        value={att.name}
                        onChange={e =>
                          setAttendees(prev => prev.map((r, i) => (i === idx ? { ...r, name: e.target.value } : r)))
                        }
                        className="col-span-2 p-1.5 bg-white border border-slate-200 rounded text-xs"
                      />
                      <input
                        placeholder="科室"
                        value={att.department}
                        onChange={e =>
                          setAttendees(prev => prev.map((r, i) => (i === idx ? { ...r, department: e.target.value } : r)))
                        }
                        className="col-span-2 p-1.5 bg-white border border-slate-200 rounded text-xs"
                      />
                      <input
                        type="number"
                        min={0}
                        max={100}
                        title="理论分"
                        value={att.theoryScore}
                        onChange={e => {
                          const v = Number(e.target.value);
                          setAttendees(prev =>
                            prev.map((r, i) => (i === idx ? { ...r, theoryScore: v, passed: v >= 80 && r.practicalScore >= 80 } : r))
                          );
                        }}
                        className="col-span-2 p-1.5 bg-white border border-slate-200 rounded text-xs font-mono"
                      />
                      <input
                        type="number"
                        min={0}
                        max={100}
                        title="实操分"
                        value={att.practicalScore}
                        onChange={e => {
                          const v = Number(e.target.value);
                          setAttendees(prev =>
                            prev.map((r, i) => (i === idx ? { ...r, practicalScore: v, passed: r.theoryScore >= 80 && v >= 80 } : r))
                          );
                        }}
                        className="col-span-2 p-1.5 bg-white border border-slate-200 rounded text-xs font-mono"
                      />
                      <input
                        type="date"
                        title="证书有效期至"
                        value={att.certValidUntil || ''}
                        onChange={e =>
                          setAttendees(prev => prev.map((r, i) => (i === idx ? { ...r, certValidUntil: e.target.value } : r)))
                        }
                        className="col-span-3 p-1.5 bg-white border border-slate-200 rounded text-xs font-mono"
                      />
                      <button
                        type="button"
                        onClick={() => setAttendees(prev => (prev.length > 1 ? prev.filter((_, i) => i !== idx) : prev))}
                        className="col-span-1 flex justify-center text-slate-400 hover:text-rose-600 cursor-pointer"
                        title="移除"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-3 border-t border-slate-200">
                <button type="button" onClick={() => setIsCreateOpen(false)} className="px-3.5 py-1.5 border border-slate-200 rounded-lg text-slate-600 cursor-pointer">取消</button>
                <button type="submit" disabled={isSubmitting} className="px-4 py-1.5 bg-slate-900 hover:bg-slate-800 text-white rounded-lg font-semibold cursor-pointer disabled:opacity-50">
                  {isSubmitting ? '归档并同步中...' : '保存并同步全院总账'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
      {/* 弹窗：登记补考/复核成绩 */}
      {retakeTarget && (
        <div className="fixed inset-0 z-50 bg-slate-900/45 backdrop-blur-[1px] flex items-center justify-center p-4">
          <div className="bg-white rounded-xl border border-slate-200 max-w-md w-full p-5 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <h3 className="text-sm font-bold text-slate-900">
                登记补考成绩 · {retakeTarget.attendee.name}
              </h3>
              <button type="button" onClick={() => setRetakeTarget(null)} className="text-slate-400 hover:text-slate-700 cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleSubmitRetake} className="space-y-3 text-xs">
              <div className="text-slate-500">
                所属场次：<span className="text-slate-800 font-medium">{retakeTarget.session.title}</span>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-medium text-slate-700 mb-1">补考理论成绩 (≥80合格)</label>
                  <input type="number" min={0} max={100} required value={retakeTheory} onChange={e => setRetakeTheory(e.target.value)} className="w-full p-2 border border-slate-300 rounded-lg font-mono" />
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">补考实操成绩 (≥80合格)</label>
                  <input type="number" min={0} max={100} required value={retakePractical} onChange={e => setRetakePractical(e.target.value)} className="w-full p-2 border border-slate-300 rounded-lg font-mono" />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-medium text-slate-700 mb-1">放射防护培训证号</label>
                  <input value={retakeCertNo} onChange={e => setRetakeCertNo(e.target.value)} placeholder="留空自动生成" className="w-full p-2 border border-slate-300 rounded-lg font-mono" />
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">证书有效期至</label>
                  <input type="date" value={retakeValidUntil} onChange={e => setRetakeValidUntil(e.target.value)} className="w-full p-2 border border-slate-300 rounded-lg font-mono" />
                </div>
              </div>
              <div className="flex justify-end gap-2 pt-3 border-t border-slate-200">
                <button type="button" onClick={() => setRetakeTarget(null)} className="px-3.5 py-1.5 border border-slate-200 rounded-lg text-slate-600 cursor-pointer">取消</button>
                <button type="submit" disabled={isSubmitting} className="px-4 py-1.5 bg-slate-900 hover:bg-slate-800 text-white rounded-lg font-semibold cursor-pointer disabled:opacity-50">
                  {isSubmitting ? '保存中...' : '确认补考合格并同步总账'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
