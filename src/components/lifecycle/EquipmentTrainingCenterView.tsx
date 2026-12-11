import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Award,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Download,
  GraduationCap,
  Plus,
  RefreshCw,
  Search,
  Trash2,
  Users,
  X
} from 'lucide-react';
import type { AuthUser, MedicalEquipment } from '../../types';
import type {
  HospitalTrainingSession,
  TrainingAttendeeRecord,
  TrainingSessionType
} from '../../types/lifecycleLoopTypes';

interface EquipmentTrainingCenterViewProps {
  equipmentList: MedicalEquipment[];
  currentUser?: AuthUser;
  showToast?: (message: string, type?: 'success' | 'info' | 'warning') => void;
}

const SESSION_TYPE_META: Record<
  TrainingSessionType,
  { label: string; shortLabel: string; desc: string; textClass: string }
> = {
  annual_training: {
    label: '年度培训',
    shortLabel: '年度培训',
    desc: '全院或科室按年度计划开展的常规安全与规范操作复训',
    textClass: 'text-blue-700'
  },
  new_equipment_onboarding: {
    label: '使用前培训',
    shortLabel: '使用前培训',
    desc: '新采购设备装机及临床正式投入使用前的强制岗前操作考核',
    textClass: 'text-emerald-700'
  },
  new_staff_onboarding: {
    label: '新入职准入培训',
    shortLabel: '新入职准入',
    desc: '新入职、轮转或进修医护人员的设备准入操作考核',
    textClass: 'text-indigo-700'
  },
  special_cert_assessment: {
    label: '大型/高风险持证考核',
    shortLabel: '持证专项考核',
    desc: '甲乙类大型医用设备、放射及生命支持类设备的特种持证考核',
    textClass: 'text-amber-700'
  },
  refresher_training: {
    label: '周期复训与规范巩固',
    shortLabel: '周期复训',
    desc: '授权到期前复训及临床操作规范巩固考核',
    textClass: 'text-slate-700'
  },
  emergency_drill: {
    label: '故障复盘与应急演练',
    shortLabel: '应急演练',
    desc: '断电、气源中断、设备报警及不良事件应急预案实操演练',
    textClass: 'text-rose-700'
  }
};

type CategoryTabKey =
  | 'all'
  | 'annual_training'
  | 'new_equipment_onboarding'
  | 'new_staff_onboarding'
  | 'special_cert_assessment'
  | 'refresher_and_drill';

const csvCell = (val: unknown): string => {
  const raw = String(val ?? '').replace(/\r?\n/g, ' ');
  const safe = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  return `"${safe.replace(/"/g, '""')}"`;
};

export const EquipmentTrainingCenterView: React.FC<EquipmentTrainingCenterViewProps> = ({
  equipmentList,
  currentUser,
  showToast
}) => {
  const [sessions, setSessions] = useState<HospitalTrainingSession[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [categoryTab, setCategoryTab] = useState<CategoryTabKey>('all');
  const [viewMode, setViewMode] = useState<'sessions' | 'certificates'>('sessions');
  const [yearFilter, setYearFilter] = useState<string>('all');
  const [deptFilter, setDeptFilter] = useState<string>('all');
  const [keyword, setKeyword] = useState<string>('');
  const [expandedSessionId, setExpandedSessionId] = useState<string | null>(null);

  // 新建培训场次弹窗状态
  const [isModalOpen, setIsModalOpen] = useState<boolean>(false);
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);
  const [trnType, setTrnType] = useState<TrainingSessionType>('annual_training');
  const [trnDepartment, setTrnDepartment] = useState<string>(currentUser?.departmentName || '重症医学科(ICU)');
  const [trnEqSearch, setTrnEqSearch] = useState<string>('');
  const [trnEquipmentId, setTrnEquipmentId] = useState<string>('DEPT-ANNUAL');
  const [trnTitle, setTrnTitle] = useState<string>('');
  const [trnDate, setTrnDate] = useState<string>(() => new Date().toISOString().slice(0, 10));
  const [trnDuration, setTrnDuration] = useState<string>('2');
  const [trnLocation, setTrnLocation] = useState<string>('');
  const [trnTrainer, setTrnTrainer] = useState<string>(currentUser?.name || '医学装备科培训工程师');
  const [trnOrg, setTrnOrg] = useState<string>('五莲县人民医院医学装备科');
  const [trnSummary, setTrnSummary] = useState<string>(
    '涵盖开机前安全检查、临床标准操作流程、报警应急处置及日常清洁消毒实操考核。'
  );
  const [trnAttendees, setTrnAttendees] = useState<TrainingAttendeeRecord[]>([
    {
      id: 'att-init-1',
      name: '',
      employeeNo: '',
      department: currentUser?.departmentName || '',
      role: '护师/医师',
      theoryScore: 92,
      practicalScore: 95,
      passed: true,
      certNo: '',
      certValidUntil: `${new Date().getFullYear() + 1}-${new Date().toISOString().slice(5, 10)}`
    }
  ]);

  const fetchSessions = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const res = await fetch('/api/lifecycle/training-sessions');
      const json = await res.json();
      if (!res.ok || !json?.success) {
        throw new Error(json?.error || '读取培训与考核记录失败');
      }
      setSessions(Array.isArray(json.data) ? json.data : []);
    } catch (err: any) {
      setLoadError(err?.message || '无法加载培训记录');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void fetchSessions();
  }, [fetchSessions]);

  // 分类计数
  const categoryCounts = useMemo(() => {
    const counts: Record<CategoryTabKey, number> = {
      all: sessions.length,
      annual_training: 0,
      new_equipment_onboarding: 0,
      new_staff_onboarding: 0,
      special_cert_assessment: 0,
      refresher_and_drill: 0
    };
    sessions.forEach(s => {
      if (s.sessionType === 'annual_training') counts.annual_training += 1;
      else if (s.sessionType === 'new_equipment_onboarding') counts.new_equipment_onboarding += 1;
      else if (s.sessionType === 'new_staff_onboarding') counts.new_staff_onboarding += 1;
      else if (s.sessionType === 'special_cert_assessment') counts.special_cert_assessment += 1;
      else counts.refresher_and_drill += 1;
    });
    return counts;
  }, [sessions]);

  const availableYears = useMemo(() => {
    const set = new Set<string>([String(new Date().getFullYear())]);
    sessions.forEach(s => {
      const y = String(s.trainingDate || '').slice(0, 4);
      if (/^\d{4}$/.test(y)) set.add(y);
    });
    return Array.from(set).sort((a, b) => b.localeCompare(a));
  }, [sessions]);

  const availableDepts = useMemo(() => {
    const set = new Set<string>();
    equipmentList.forEach(e => {
      if (e.department) set.add(e.department);
    });
    sessions.forEach(s => {
      if (s.department) set.add(s.department);
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'zh-CN'));
  }, [equipmentList, sessions]);

  const filteredSessions = useMemo(() => {
    const q = keyword.trim().toLowerCase();
    return sessions.filter(s => {
      if (categoryTab === 'annual_training' && s.sessionType !== 'annual_training') return false;
      if (categoryTab === 'new_equipment_onboarding' && s.sessionType !== 'new_equipment_onboarding') return false;
      if (categoryTab === 'new_staff_onboarding' && s.sessionType !== 'new_staff_onboarding') return false;
      if (categoryTab === 'special_cert_assessment' && s.sessionType !== 'special_cert_assessment') return false;
      if (
        categoryTab === 'refresher_and_drill' &&
        s.sessionType !== 'refresher_training' &&
        s.sessionType !== 'emergency_drill'
      ) {
        return false;
      }
      if (yearFilter !== 'all' && !String(s.trainingDate || '').startsWith(yearFilter)) return false;
      if (deptFilter !== 'all' && s.department !== deptFilter) return false;
      if (q) {
        const hay = [
          s.id,
          s.title,
          s.department,
          s.equipmentName,
          s.trainerName,
          ...(s.attendees || []).map(a => `${a.name} ${a.certNo || ''} ${a.employeeNo || ''}`)
        ]
          .join(' ')
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [sessions, categoryTab, yearFilter, deptFilter, keyword]);

  // 人员持证扁平清册
  const certificateRows = useMemo(() => {
    const deadlineMs = Date.now() + 90 * 86400 * 1000;
    const nowMs = Date.now();
    const list: Array<{
      sessionId: string;
      sessionType: TrainingSessionType;
      sessionTitle: string;
      trainingDate: string;
      equipmentName: string;
      attendee: TrainingAttendeeRecord;
      certState: 'expired' | 'expiring' | 'valid' | 'failed';
    }> = [];

    filteredSessions.forEach(s => {
      (s.attendees || []).forEach(att => {
        let certState: 'expired' | 'expiring' | 'valid' | 'failed' = 'valid';
        if (!att.passed) {
          certState = 'failed';
        } else if (att.certValidUntil) {
          const ts = new Date(att.certValidUntil).getTime();
          if (!Number.isNaN(ts)) {
            if (ts < nowMs) certState = 'expired';
            else if (ts <= deadlineMs) certState = 'expiring';
          }
        }
        list.push({
          sessionId: s.id,
          sessionType: s.sessionType,
          sessionTitle: s.title,
          trainingDate: s.trainingDate,
          equipmentName: s.equipmentName,
          attendee: att,
          certState
        });
      });
    });

    return list;
  }, [filteredSessions]);

  // 统计 KPI
  const stats = useMemo(() => {
    const totalSessions = filteredSessions.length;
    const totalPersons = filteredSessions.reduce((s, item) => s + (item.totalCount || 0), 0);
    const totalPassed = filteredSessions.reduce((s, item) => s + (item.passCount || 0), 0);
    const passRate = totalPersons > 0 ? Math.round((totalPassed / totalPersons) * 1000) / 10 : 100;
    const expiringCount = certificateRows.filter(
      r => r.certState === 'expiring' || r.certState === 'expired'
    ).length;
    return { totalSessions, totalPersons, passRate, expiringCount };
  }, [filteredSessions, certificateRows]);

  const filteredModalEquipments = useMemo(() => {
    const q = trnEqSearch.trim().toLowerCase();
    return equipmentList
      .filter(eq => {
        if (eq.status === '停用/报废') return false;
        if (!q) return true;
        return `${eq.name} ${eq.model} ${eq.department} ${eq.assetNo || ''}`.toLowerCase().includes(q);
      })
      .slice(0, 60);
  }, [equipmentList, trnEqSearch]);

  const openCreateModal = (presetType?: TrainingSessionType) => {
    const nextType = presetType || (categoryTab !== 'all' && categoryTab !== 'refresher_and_drill' ? categoryTab : 'annual_training');
    setTrnType(nextType);
    if (nextType === 'annual_training' || nextType === 'emergency_drill') {
      setTrnEquipmentId('DEPT-ANNUAL');
    } else if (trnEquipmentId === 'DEPT-ANNUAL') {
      setTrnEquipmentId(equipmentList[0]?.id || '');
    }
    setIsModalOpen(true);
  };

  const addAttendeeRow = () => {
    const eq = trnEquipmentId !== 'DEPT-ANNUAL' ? equipmentList.find(e => e.id === trnEquipmentId) : null;
    setTrnAttendees(prev => [
      ...prev,
      {
        id: `att-${Date.now()}-${prev.length}`,
        name: '',
        employeeNo: '',
        department: eq?.department || trnDepartment || currentUser?.departmentName || '',
        role: '护师/医师',
        theoryScore: 90,
        practicalScore: 92,
        passed: true,
        certNo: '',
        certValidUntil: `${new Date().getFullYear() + (trnType === 'annual_training' ? 1 : 2)}-${new Date().toISOString().slice(5, 10)}`
      }
    ]);
  };

  const updateAttendeeRow = (idx: number, patch: Partial<TrainingAttendeeRecord>) => {
    setTrnAttendees(prev =>
      prev.map((row, i) => {
        if (i !== idx) return row;
        const next = { ...row, ...patch };
        next.passed = Number(next.theoryScore) >= 80 && Number(next.practicalScore) >= 80;
        return next;
      })
    );
  };

  const removeAttendeeRow = (idx: number) => {
    setTrnAttendees(prev => (prev.length > 1 ? prev.filter((_, i) => i !== idx) : prev));
  };

  const handleSubmitSession = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!trnTitle.trim()) {
      showToast?.('请填写培训主题名称', 'warning');
      return;
    }
    const isDeptWide = trnEquipmentId === 'DEPT-ANNUAL';
    const eq = !isDeptWide ? equipmentList.find(item => item.id === trnEquipmentId) : undefined;
    if (!isDeptWide && !eq) {
      showToast?.('请选择关联设备或切换为科室全系列年度培训', 'warning');
      return;
    }

    const validAttendees = trnAttendees
      .filter(a => a.name.trim())
      .map((a, idx) => {
        const passed = Number(a.theoryScore) >= 80 && Number(a.practicalScore) >= 80;
        return {
          ...a,
          id: a.id || `ATT-${Date.now()}-${idx}`,
          name: a.name.trim(),
          department: a.department.trim() || eq?.department || trnDepartment || '临床科室',
          passed,
          certNo:
            passed && !a.certNo
              ? `CERT-${trnType === 'annual_training' ? 'ANN' : 'PRE'}-${trnDate.slice(0, 4)}-${Date.now().toString().slice(-4)}-${idx + 1}`
              : a.certNo
        };
      });

    if (validAttendees.length === 0) {
      showToast?.('请至少录入一名参训考核人员姓名', 'warning');
      return;
    }

    setIsSubmitting(true);
    try {
      const res = await fetch('/api/lifecycle/training-sessions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          sessionType: trnType,
          title: trnTitle.trim(),
          equipmentId: isDeptWide ? 'DEPT-ANNUAL' : eq!.id,
          equipmentName: isDeptWide ? `${trnDepartment}在用设备年度系列` : eq!.name,
          equipmentModel: isDeptWide ? '全科年度计划' : eq!.model,
          department: eq?.department || trnDepartment || '临床科室',
          trainingDate: trnDate,
          durationHours: Number(trnDuration) || 2,
          location: trnLocation.trim() || `${eq?.department || trnDepartment || '临床科室'}示教室`,
          trainerName: trnTrainer.trim() || currentUser?.name || '医工培训师',
          trainerOrganization: trnOrg.trim() || '五莲县人民医院医学装备科',
          courseSummary: trnSummary.trim(),
          attendees: validAttendees
        })
      });
      const json = await res.json();
      if (!res.ok || !json?.success) {
        throw new Error(json?.error || '保存培训考核记录失败');
      }
      setIsModalOpen(false);
      setTrnTitle('');
      showToast?.(
        `已归档【${SESSION_TYPE_META[trnType].label}】场次 ${json.data.id}（参训 ${validAttendees.length} 人）`,
        'success'
      );
      await fetchSessions();
    } catch (err: any) {
      showToast?.(err?.message || '保存培训场次失败', 'warning');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleExportCsv = () => {
    const headers = [
      '培训编号',
      '培训类别',
      '培训主题',
      '培训日期',
      '科室',
      '关联设备',
      '学时',
      '主讲人',
      '参训人',
      '工号',
      '岗位',
      '理论成绩',
      '实操成绩',
      '考核结论',
      '授权证号',
      '有效期至'
    ];
    const rows = certificateRows.map(r => [
      r.sessionId,
      SESSION_TYPE_META[r.sessionType]?.label || r.sessionType,
      r.sessionTitle,
      r.trainingDate,
      r.attendee.department,
      r.equipmentName,
      filteredSessions.find(s => s.id === r.sessionId)?.durationHours ?? '',
      filteredSessions.find(s => s.id === r.sessionId)?.trainerName ?? '',
      r.attendee.name,
      r.attendee.employeeNo || '',
      r.attendee.role,
      r.attendee.theoryScore,
      r.attendee.practicalScore,
      r.attendee.passed ? '考核通过' : '需补考',
      r.attendee.certNo || '',
      r.attendee.certValidUntil || ''
    ]);
    const csv = '\uFEFF' + [headers, ...rows].map(r => r.map(csvCell).join(',')).join('\r\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `全院医疗设备培训与持证考核台账_${yearFilter === 'all' ? '全部年度' : yearFilter}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-4 pb-12">
      {/* 顶部标题与核心动作 */}
      <div className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="w-9 h-9 rounded-lg bg-slate-900 text-white flex items-center justify-center shrink-0">
            <GraduationCap className="w-5 h-5" />
          </div>
          <div>
            <h1 className="text-lg font-bold text-slate-900 tracking-tight">
              全院设备培训与操作持证中心
            </h1>
            <p className="text-xs text-slate-500 mt-0.5">
              独立分级管理年度计划培训、新机使用前强制培训、新入职准入、高风险持证考核与故障应急演练
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0 flex-wrap">
          <button
            type="button"
            onClick={() => void fetchSessions()}
            disabled={loading}
            className="px-3 py-2 text-xs font-medium text-slate-700 bg-white hover:bg-slate-50 border border-slate-300 rounded-lg inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            刷新
          </button>
          <button
            type="button"
            onClick={handleExportCsv}
            className="px-3 py-2 text-xs font-medium text-slate-700 bg-white hover:bg-slate-50 border border-slate-300 rounded-lg inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            导出培训与持证 CSV
          </button>
          <button
            type="button"
            onClick={() => openCreateModal('new_equipment_onboarding')}
            className="px-3 py-2 text-xs font-medium text-emerald-800 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 rounded-lg inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            登记使用前培训
          </button>
          <button
            type="button"
            onClick={() => openCreateModal('annual_training')}
            className="px-3.5 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            新建年度/专项培训
          </button>
        </div>
      </div>

      {/* 培训类别分类导航条（年度培训 / 使用前培训 / 新入职准入 / 持证专项 / 复训演练） */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-2.5">
        <div className="flex items-center gap-1.5 flex-wrap">
          {(
            [
              { key: 'all', label: '全部培训' },
              { key: 'annual_training', label: '年度培训' },
              { key: 'new_equipment_onboarding', label: '使用前培训' },
              { key: 'new_staff_onboarding', label: '新入职准入' },
              { key: 'special_cert_assessment', label: '大型/高风险持证' },
              { key: 'refresher_and_drill', label: '周期复训与应急演练' }
            ] as Array<{ key: CategoryTabKey; label: string }>
          ).map(tab => (
            <button
              key={tab.key}
              type="button"
              onClick={() => setCategoryTab(tab.key)}
              className={`px-3 py-1.5 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                categoryTab === tab.key
                  ? 'bg-slate-900 text-white'
                  : 'bg-white text-slate-600 border border-slate-200 hover:text-slate-900'
              }`}
            >
              {tab.label} ({categoryCounts[tab.key]})
            </button>
          ))}
        </div>

        <div className="inline-flex border border-slate-300 rounded-lg overflow-hidden text-xs shrink-0">
          <button
            type="button"
            onClick={() => setViewMode('sessions')}
            className={`px-3 py-1.5 font-medium inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer ${
              viewMode === 'sessions' ? 'bg-slate-900 text-white' : 'bg-white text-slate-600 hover:bg-slate-50'
            }`}
          >
            <Users className="w-3.5 h-3.5" />
            培训场次台账
          </button>
          <button
            type="button"
            onClick={() => setViewMode('certificates')}
            className={`px-3 py-1.5 font-medium inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer ${
              viewMode === 'certificates' ? 'bg-slate-900 text-white' : 'bg-white text-slate-600 hover:bg-slate-50'
            }`}
          >
            <Award className="w-3.5 h-3.5" />
            持证人员复训清册 ({certificateRows.length})
          </button>
        </div>
      </div>

      {/* 4 项核心 KPI */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="bg-white p-4 rounded-xl border border-slate-200">
          <div className="text-xs text-slate-500">当前分类培训场次</div>
          <div className="mt-1.5 text-2xl font-bold font-mono tabular-nums text-slate-900">
            {stats.totalSessions} <span className="text-xs font-normal text-slate-500">场</span>
          </div>
          <div className="mt-1 text-[11px] text-slate-500 font-mono tabular-nums">
            年度 {categoryCounts.annual_training} · 使用前 {categoryCounts.new_equipment_onboarding} · 持证{' '}
            {categoryCounts.special_cert_assessment}
          </div>
        </div>
        <div className="bg-white p-4 rounded-xl border border-slate-200">
          <div className="text-xs text-slate-500">累计参训建档人次</div>
          <div className="mt-1.5 text-2xl font-bold font-mono tabular-nums text-blue-700">
            {stats.totalPersons} <span className="text-xs font-normal text-slate-500">人次</span>
          </div>
          <div className="mt-1 text-[11px] text-slate-500">理论与实操双维成绩归档可追溯</div>
        </div>
        <div className="bg-white p-4 rounded-xl border border-slate-200">
          <div className="text-xs text-slate-500">考核平均达标率</div>
          <div className="mt-1.5 text-2xl font-bold font-mono tabular-nums text-emerald-700">
            {stats.passRate}%
          </div>
          <div className="mt-1 text-[11px] text-slate-500">理论≥80分且实操≥80分方可发证授权</div>
        </div>
        <div className="bg-white p-4 rounded-xl border border-slate-200">
          <div className="text-xs text-slate-500">90天内临期 / 过期授权证</div>
          <div
            className={`mt-1.5 text-2xl font-bold font-mono tabular-nums ${
              stats.expiringCount > 0 ? 'text-amber-700' : 'text-slate-900'
            }`}
          >
            {stats.expiringCount} <span className="text-xs font-normal text-slate-500">份</span>
          </div>
          <div className="mt-1 text-[11px] text-slate-500">自动提醒安排年度复训与换证</div>
        </div>
      </div>

      {/* 筛选条 */}
      <div className="bg-white border border-slate-200 rounded-xl p-3 flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex flex-wrap items-center gap-2">
          <select
            value={yearFilter}
            onChange={e => setYearFilter(e.target.value)}
            className="h-8 px-2.5 text-xs border border-slate-300 rounded-lg bg-white text-slate-700"
          >
            <option value="all">全部培训年度</option>
            {availableYears.map(y => (
              <option key={y} value={y}>
                {y} 年度
              </option>
            ))}
          </select>

          <select
            value={deptFilter}
            onChange={e => setDeptFilter(e.target.value)}
            className="h-8 px-2.5 text-xs border border-slate-300 rounded-lg bg-white text-slate-700"
          >
            <option value="all">全部科室 ({availableDepts.length})</option>
            {availableDepts.map(d => (
              <option key={d} value={d}>
                {d}
              </option>
            ))}
          </select>

          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={keyword}
              onChange={e => setKeyword(e.target.value)}
              placeholder="搜索培训主题、设备、参训人或证号..."
              className="h-8 pl-8 pr-3 text-xs border border-slate-300 rounded-lg w-64 focus:outline-none focus:border-blue-500"
            />
          </div>
        </div>

        <div className="text-xs text-slate-500 font-mono tabular-nums">
          共 {filteredSessions.length} 场培训 · {certificateRows.length} 条人员考核记录
        </div>
      </div>

      {loadError && (
        <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-700 flex items-center justify-between">
          <span>{loadError}</span>
          <button
            type="button"
            onClick={() => void fetchSessions()}
            className="px-2.5 py-1 bg-white border border-rose-200 rounded font-medium cursor-pointer"
          >
            重试
          </button>
        </div>
      )}

      {/* 视图 1：培训场次列表 */}
      {viewMode === 'sessions' ? (
        <div className="bg-white border border-slate-200 rounded-xl divide-y divide-slate-200 overflow-hidden">
          {loading && sessions.length === 0 ? (
            <div className="py-10 text-center text-xs text-slate-400">正在加载培训与持证考核台账...</div>
          ) : filteredSessions.length === 0 ? (
            <div className="py-12 text-center space-y-2">
              <div className="text-xs text-slate-500">当前分类与筛选条件下暂无培训记录</div>
              <button
                type="button"
                onClick={() => openCreateModal()}
                className="px-3.5 py-1.5 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg cursor-pointer"
              >
                立即新建本类培训场次
              </button>
            </div>
          ) : (
            filteredSessions.map(session => {
              const isExpanded = expandedSessionId === session.id;
              const typeMeta = SESSION_TYPE_META[session.sessionType] || SESSION_TYPE_META.refresher_training;
              const deadlineMs = Date.now() + 90 * 86400 * 1000;

              return (
                <div key={session.id} className="p-4 hover:bg-slate-50/40 transition-colors">
                  <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
                    <div className="space-y-1 min-w-0">
                      <div className="flex items-center gap-2.5 flex-wrap">
                        <span className={`text-xs font-bold ${typeMeta.textClass}`}>{typeMeta.label}</span>
                        <span className="text-slate-300">·</span>
                        <span className="text-sm font-bold text-slate-900">{session.title}</span>
                      </div>
                      <div className="text-[11px] text-slate-500 font-mono tabular-nums">
                        {session.id} · {session.trainingDate} ({session.durationHours}学时) · {session.department} ·{' '}
                        {session.equipmentName}
                        {session.equipmentModel ? ` (${session.equipmentModel})` : ''} · 主讲 {session.trainerName}
                      </div>
                      <div className="text-xs text-slate-600">{session.courseSummary}</div>
                    </div>

                    <div className="flex items-center gap-4 shrink-0">
                      <div className="text-right font-mono tabular-nums">
                        <div className="text-xs font-bold text-slate-900">
                          达标 {session.passCount}/{session.totalCount} ({session.passRate}%)
                        </div>
                        <div className="text-[11px] text-slate-400">{session.location}</div>
                      </div>
                      <button
                        type="button"
                        onClick={() => setExpandedSessionId(isExpanded ? null : session.id)}
                        className="px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg inline-flex items-center gap-1 whitespace-nowrap cursor-pointer"
                      >
                        <span>参训与证书明细</span>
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
                            <th className="py-2 px-3">上岗授权证号</th>
                            <th className="py-2 px-3 text-right">证书有效期至</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {(session.attendees || []).map(att => {
                            const expiryTs = att.certValidUntil ? new Date(att.certValidUntil).getTime() : NaN;
                            const isExpiringSoon = !Number.isNaN(expiryTs) && expiryTs <= deadlineMs;
                            return (
                              <tr key={att.id}>
                                <td className="py-2 px-3 font-semibold text-slate-900">
                                  {att.name}
                                  {att.employeeNo ? (
                                    <span className="ml-1.5 text-[11px] font-mono text-slate-400">
                                      {att.employeeNo}
                                    </span>
                                  ) : null}
                                </td>
                                <td className="py-2 px-3 text-slate-600">
                                  {att.department} · {att.role}
                                </td>
                                <td className="py-2 px-3 text-right font-mono tabular-nums">{att.theoryScore}</td>
                                <td className="py-2 px-3 text-right font-mono tabular-nums">{att.practicalScore}</td>
                                <td className="py-2 px-3">
                                  {att.passed ? (
                                    <span className="text-emerald-700 font-semibold inline-flex items-center gap-1">
                                      <CheckCircle2 className="w-3.5 h-3.5" />
                                      考核通过
                                    </span>
                                  ) : (
                                    <span className="text-rose-600 font-semibold inline-flex items-center gap-1">
                                      <AlertTriangle className="w-3.5 h-3.5" />
                                      未通过需补考
                                    </span>
                                  )}
                                </td>
                                <td className="py-2 px-3 font-mono text-slate-700">{att.certNo || '—'}</td>
                                <td className="py-2 px-3 text-right font-mono tabular-nums">
                                  {att.certValidUntil ? (
                                    <span
                                      className={
                                        isExpiringSoon
                                          ? 'text-amber-700 font-semibold inline-flex items-center gap-1'
                                          : 'text-slate-600'
                                      }
                                    >
                                      {isExpiringSoon && <Clock className="w-3 h-3" />}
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
      ) : (
        /* 视图 2：持证人员复训清册 */
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left border-collapse">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-slate-600">
                  <th className="py-2.5 px-3 font-semibold">持证人员 / 工号</th>
                  <th className="py-2.5 px-3 font-semibold">所属科室 / 岗位</th>
                  <th className="py-2.5 px-3 font-semibold">培训类型</th>
                  <th className="py-2.5 px-3 font-semibold">关联设备 / 培训主题</th>
                  <th className="py-2.5 px-3 font-semibold text-right">理论 / 实操</th>
                  <th className="py-2.5 px-3 font-semibold">授权证号</th>
                  <th className="py-2.5 px-3 font-semibold text-right">有效期与状态</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {certificateRows.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="py-10 text-center text-slate-400">
                      暂无符合条件的操作员考核与持证记录。
                    </td>
                  </tr>
                ) : (
                  certificateRows.map((row, idx) => {
                    const typeMeta = SESSION_TYPE_META[row.sessionType] || SESSION_TYPE_META.refresher_training;
                    return (
                      <tr key={`${row.sessionId}-${row.attendee.id}-${idx}`} className="hover:bg-slate-50/70">
                        <td className="py-2.5 px-3 font-semibold text-slate-900 whitespace-nowrap">
                          {row.attendee.name}
                          {row.attendee.employeeNo && (
                            <span className="ml-1.5 text-[11px] font-mono text-slate-400">
                              {row.attendee.employeeNo}
                            </span>
                          )}
                        </td>
                        <td className="py-2.5 px-3 text-slate-700 whitespace-nowrap">
                          {row.attendee.department} · {row.attendee.role}
                        </td>
                        <td className={`py-2.5 px-3 font-medium whitespace-nowrap ${typeMeta.textClass}`}>
                          {typeMeta.shortLabel}
                        </td>
                        <td className="py-2.5 px-3 max-w-xs">
                          <div className="font-medium text-slate-900 truncate">{row.equipmentName}</div>
                          <div className="text-[11px] text-slate-400 truncate">{row.sessionTitle}</div>
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums whitespace-nowrap">
                          {row.attendee.theoryScore} / {row.attendee.practicalScore}
                        </td>
                        <td className="py-2.5 px-3 font-mono text-slate-700 whitespace-nowrap">
                          {row.attendee.certNo || '—'}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums whitespace-nowrap">
                          {row.certState === 'failed' ? (
                            <span className="text-rose-600 font-semibold">考核未通过</span>
                          ) : row.certState === 'expired' ? (
                            <span className="text-rose-600 font-semibold">
                              已过期 ({row.attendee.certValidUntil})
                            </span>
                          ) : row.certState === 'expiring' ? (
                            <span className="text-amber-700 font-semibold">
                              临期复训 ({row.attendee.certValidUntil})
                            </span>
                          ) : (
                            <span className="text-emerald-700">有效至 {row.attendee.certValidUntil || '长期'}</span>
                          )}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* 新建培训与考核场次弹窗 */}
      {isModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-xl border border-slate-200 max-w-3xl w-full max-h-[90vh] flex flex-col overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
              <div>
                <h3 className="text-base font-bold text-slate-900">新建设备培训与操作考核场次</h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  支持登记年度计划培训、新机使用前强制培训、新入职准入、高风险持证考核及故障应急演练
                </p>
              </div>
              <button
                type="button"
                onClick={() => setIsModalOpen(false)}
                className="text-slate-400 hover:text-slate-600 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSubmitSession} className="p-6 space-y-4 overflow-y-auto text-xs">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <div>
                  <label className="block font-medium text-slate-700 mb-1">培训分类 *</label>
                  <select
                    value={trnType}
                    onChange={e => {
                      const next = e.target.value as TrainingSessionType;
                      setTrnType(next);
                      if (next === 'annual_training' || next === 'emergency_drill') {
                        setTrnEquipmentId('DEPT-ANNUAL');
                      } else if (trnEquipmentId === 'DEPT-ANNUAL') {
                        setTrnEquipmentId(equipmentList[0]?.id || '');
                      }
                    }}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg bg-white"
                  >
                    {(Object.keys(SESSION_TYPE_META) as TrainingSessionType[]).map(k => (
                      <option key={k} value={k}>
                        {SESSION_TYPE_META[k].label} — {SESSION_TYPE_META[k].desc}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">参训主责科室 *</label>
                  <select
                    value={trnDepartment}
                    onChange={e => setTrnDepartment(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg bg-white"
                  >
                    {availableDepts.map(d => (
                      <option key={d} value={d}>
                        {d}
                      </option>
                    ))}
                    <option value="全院通用">全院通用</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block font-medium text-slate-700 mb-1">培训主题 *</label>
                <input
                  type="text"
                  required
                  value={trnTitle}
                  onChange={e => setTrnTitle(e.target.value)}
                  placeholder={
                    trnType === 'annual_training'
                      ? '例如：2026年度重症医学科生命支持类设备安全操作与质控复训'
                      : trnType === 'new_equipment_onboarding'
                        ? '例如：新购置迈瑞 SV800 呼吸机临床使用前强制操作培训考核'
                        : '请输入培训主题名称'
                  }
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg"
                />
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <div>
                  <label className="block font-medium text-slate-700 mb-1">关联设备 / 培训覆盖范围 *</label>
                  <input
                    type="text"
                    value={trnEqSearch}
                    onChange={e => setTrnEqSearch(e.target.value)}
                    placeholder="快速筛选设备名称或资产号..."
                    className="w-full px-3 py-1.5 mb-1.5 border border-slate-200 rounded-lg text-xs"
                  />
                  <select
                    value={trnEquipmentId}
                    onChange={e => {
                      const val = e.target.value;
                      setTrnEquipmentId(val);
                      const matched = equipmentList.find(eq => eq.id === val);
                      if (matched?.department) setTrnDepartment(matched.department);
                    }}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg bg-white"
                  >
                    <option value="DEPT-ANNUAL">全科/多台通用系列设备（年度计划/综合演练）</option>
                    {filteredModalEquipments.map(eq => (
                      <option key={eq.id} value={eq.id}>
                        {eq.name} ({eq.model || '-'}) · {eq.department}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="grid grid-cols-2 gap-2.5">
                  <div>
                    <label className="block font-medium text-slate-700 mb-1">培训日期</label>
                    <input
                      type="date"
                      value={trnDate}
                      onChange={e => setTrnDate(e.target.value)}
                      required
                      className="w-full px-2.5 py-2 border border-slate-300 rounded-lg font-mono"
                    />
                  </div>
                  <div>
                    <label className="block font-medium text-slate-700 mb-1">学时 (小时)</label>
                    <input
                      type="number"
                      min="0.5"
                      step="0.5"
                      value={trnDuration}
                      onChange={e => setTrnDuration(e.target.value)}
                      className="w-full px-2.5 py-2 border border-slate-300 rounded-lg font-mono"
                    />
                  </div>
                  <div className="col-span-2">
                    <label className="block font-medium text-slate-700 mb-1">培训地点</label>
                    <input
                      type="text"
                      value={trnLocation}
                      onChange={e => setTrnLocation(e.target.value)}
                      placeholder="例如：影像中心会议室 / 学术报告厅"
                      className="w-full px-2.5 py-2 border border-slate-300 rounded-lg"
                    />
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <div>
                  <label className="block font-medium text-slate-700 mb-1">主讲工程师 / 厂家应用专家</label>
                  <input
                    type="text"
                    value={trnTrainer}
                    onChange={e => setTrnTrainer(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">主办/授课机构</label>
                  <input
                    type="text"
                    value={trnOrg}
                    onChange={e => setTrnOrg(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg"
                  />
                </div>
              </div>

              <div>
                <label className="block font-medium text-slate-700 mb-1">课程大纲与考核要点</label>
                <textarea
                  rows={2}
                  value={trnSummary}
                  onChange={e => setTrnSummary(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg"
                />
              </div>

              {/* 参训考核明细 */}
              <div className="border-t border-slate-200 pt-3 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="font-bold text-slate-900">参训考核与发证名单（理论与实操均 ≥80 分通过）</span>
                  <button
                    type="button"
                    onClick={addAttendeeRow}
                    className="px-2.5 py-1 text-xs font-medium text-blue-700 bg-blue-50 hover:bg-blue-100 rounded inline-flex items-center gap-1 cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    添加参训人
                  </button>
                </div>

                <div className="space-y-2">
                  {trnAttendees.map((att, idx) => (
                    <div
                      key={att.id}
                      className="grid grid-cols-12 gap-2 items-center bg-slate-50 p-2 rounded-lg border border-slate-200"
                    >
                      <input
                        type="text"
                        placeholder="姓名 *"
                        value={att.name}
                        onChange={e => updateAttendeeRow(idx, { name: e.target.value })}
                        className="col-span-2 px-2 py-1.5 border border-slate-300 rounded bg-white"
                      />
                      <input
                        type="text"
                        placeholder="工号"
                        value={att.employeeNo || ''}
                        onChange={e => updateAttendeeRow(idx, { employeeNo: e.target.value })}
                        className="col-span-2 px-2 py-1.5 border border-slate-300 rounded bg-white font-mono"
                      />
                      <input
                        type="text"
                        placeholder="科室"
                        value={att.department}
                        onChange={e => updateAttendeeRow(idx, { department: e.target.value })}
                        className="col-span-2 px-2 py-1.5 border border-slate-300 rounded bg-white"
                      />
                      <input
                        type="number"
                        min="0"
                        max="100"
                        title="理论成绩"
                        value={att.theoryScore}
                        onChange={e => updateAttendeeRow(idx, { theoryScore: Number(e.target.value) })}
                        className="col-span-2 px-2 py-1.5 border border-slate-300 rounded bg-white font-mono text-right"
                      />
                      <input
                        type="number"
                        min="0"
                        max="100"
                        title="实操成绩"
                        value={att.practicalScore}
                        onChange={e => updateAttendeeRow(idx, { practicalScore: Number(e.target.value) })}
                        className="col-span-2 px-2 py-1.5 border border-slate-300 rounded bg-white font-mono text-right"
                      />
                      <div className="col-span-1 text-center font-semibold">
                        <span className={att.passed ? 'text-emerald-700' : 'text-rose-600'}>
                          {att.passed ? '通过' : '补考'}
                        </span>
                      </div>
                      <div className="col-span-1 text-right">
                        <button
                          type="button"
                          onClick={() => removeAttendeeRow(idx)}
                          className="p-1 text-slate-400 hover:text-rose-600 cursor-pointer"
                          title="移除"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-3 border-t border-slate-200">
                <button
                  type="button"
                  onClick={() => setIsModalOpen(false)}
                  className="px-4 py-2 border border-slate-200 rounded-lg text-slate-600 font-medium cursor-pointer"
                >
                  取消
                </button>
                <button
                  type="submit"
                  disabled={isSubmitting}
                  className="px-4 py-2 bg-slate-900 hover:bg-slate-800 text-white rounded-lg font-semibold cursor-pointer disabled:opacity-50"
                >
                  {isSubmitting ? '归档保存中...' : '保存并归档培训考核'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
