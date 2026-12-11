import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Download,
  FileCheck2,
  Printer,
  Radiation,
  RefreshCw,
  ShieldCheck,
  X
} from 'lucide-react';
import type { ActiveTab, AuthUser, MedicalEquipment } from '../../types';
import type {
  RadiationSafetyLicenseItem,
  RadiationSafetyOverviewPayload
} from '../../types/radiationSafetyTypes';
import { resolveRoleArchetype } from '../../utils/rbacPolicy';
import { getDueStatus } from '../../utils/specialRegulatoryStore';
import { RadiationHealthDossierTab } from './radiation/RadiationHealthDossierTab';
import { RadiationOnboardingTab } from './radiation/RadiationOnboardingTab';
import { RadiationDosimeterTab } from './radiation/RadiationDosimeterTab';
import { RadiationSitesTab } from './radiation/RadiationSitesTab';
import { RadiationTrainingTab } from './radiation/RadiationTrainingTab';
import { RadiationSelfProfileView } from './radiation/RadiationSelfProfileView';
import { RadiationDepartmentOverviewTab } from './radiation/RadiationDepartmentOverviewTab';
import { RadiationPartnerDocsPanel } from './radiation/RadiationPartnerDocsPanel';

interface RadiationSafetyViewProps {
  equipmentList: MedicalEquipment[];
  currentUser?: AuthUser;
  onSelectDeviceDetail: (device: MedicalEquipment) => void;
  onNavigateTab?: (tab: ActiveTab) => void;
  onShowToast?: (message: string, type?: 'success' | 'warning' | 'error' | 'info') => void;
}

type RadiationWorkspaceTab =
  | 'dept_overview'
  | 'health_dossier'
  | 'onboarding'
  | 'dosimeter'
  | 'sites'
  | 'training'
  | 'partner_docs'
  | 'licenses'
  | 'my_profile';

export const RadiationSafetyView: React.FC<RadiationSafetyViewProps> = ({
  equipmentList,
  currentUser,
  onSelectDeviceDetail,
  onNavigateTab,
  onShowToast
}) => {
  const [activeTab, setActiveTab] = useState<RadiationWorkspaceTab>('health_dossier');
  const [overview, setOverview] = useState<RadiationSafetyOverviewPayload | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  // 核心双证照编辑弹窗
  const [editLicense, setEditLicense] = useState<RadiationSafetyLicenseItem | null>(null);
  const [licNo, setLicNo] = useState('');
  const [licExpiry, setLicExpiry] = useState('');
  const [licAnnualCheck, setLicAnnualCheck] = useState('');
  const [licScope, setLicScope] = useState('');
  const [licSaving, setLicSaving] = useState(false);

  // 年度合规自查迎检报告弹窗
  const [isComplianceReportOpen, setIsComplianceReportOpen] = useState(false);

  const roleArchetype = resolveRoleArchetype(currentUser);
  const canManage =
    roleArchetype === 'admin' ||
    roleArchetype === 'engineering_supervisor' ||
    roleArchetype === 'engineer';
  const isFinancial = roleArchetype === 'financial';
  const userIdentityKey = `${currentUser?.id || ''}:${currentUser?.employeeNo || ''}:${currentUser?.role || ''}:${currentUser?.departmentName || ''}`;

  const fetchOverview = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const res = await fetch('/api/radiation-safety/overview');
      const json = await res.json();
      if (!res.ok || !json?.success) {
        throw new Error(json?.error || '读取辐射安全管理数据失败');
      }
      setOverview(json.data);
    } catch (err: any) {
      setLoadError(err?.message || '数据加载异常');
    } finally {
      setLoading(false);
    }
  }, []);

  // 当前登录账号或切换身份变更时重新拉取服务端隔离后的视角数据
  useEffect(() => {
    void fetchOverview();
  }, [fetchOverview, userIdentityKey]);

  const accessScope = overview?.accessScope ?? 'hospital';

  // 根据服务端返回的作用域自动对齐默认落脚页签
  useEffect(() => {
    if (!overview) return;
    if (overview.accessScope === 'department') {
      setActiveTab(prev =>
        prev === 'partner_docs' || prev === 'licenses' || prev === 'health_dossier'
          ? 'dept_overview'
          : prev
      );
    } else if (overview.accessScope === 'hospital') {
      setActiveTab(prev => {
        if (prev === 'dept_overview') return 'health_dossier';
        if (prev === 'my_profile' && !overview.myWorkerProfile) return 'health_dossier';
        return prev;
      });
    }
  }, [overview?.accessScope, overview?.myWorkerProfile]);

  const handleSaveLicense = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editLicense) return;
    setLicSaving(true);
    try {
      const res = await fetch(`/api/radiation-safety/licenses/${encodeURIComponent(editLicense.id)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          licenseNo: licNo.trim(),
          expiryDate: licExpiry,
          nextAnnualCheckDate: licAnnualCheck,
          scopeSummary: licScope.trim()
        })
      });
      const json = await res.json();
      if (!res.ok || !json?.success) throw new Error(json?.error || '更新证照失败');
      setEditLicense(null);
      onShowToast?.(`已更新「${editLicense.licenseName}」效期与许可范围`, 'success');
      await fetchOverview();
    } catch (err: any) {
      onShowToast?.(err?.message || '更新失败', 'error');
    } finally {
      setLicSaving(false);
    }
  };

  const summary = overview?.summary;

  // 聚合全模块合规预警待办项，支持一键直达对应页签整改
  const complianceAlerts = useMemo(() => {
    if (!overview || overview.accessScope === 'self') return [];
    const items: Array<{ id: string; level: 'critical' | 'warning'; text: string; targetTab: RadiationWorkspaceTab; actionLabel: string }> = [];
    const s = overview.summary;
    const isDept = overview.accessScope === 'department';
    if (s.overdueDosimeterCount > 0) {
      items.push({
        id: 'overdue-dosimeter',
        level: 'critical',
        text: `${s.overdueDosimeterCount} 枚个人剂量计已超 90 天周期未换发/未回填`,
        targetTab: 'dosimeter',
        actionLabel: '处理超期剂量计'
      });
    }
    if (s.doseInvestigationAlertCount > 0) {
      items.push({
        id: 'dose-investigate',
        level: 'warning',
        text: `${s.doseInvestigationAlertCount} 名在岗放射工作人员年累计剂量达 ≥ 5 mSv 院内调查水平`,
        targetTab: isDept ? 'dept_overview' : 'health_dossier',
        actionLabel: '核查高剂量人员'
      });
    }
    if (s.pendingOnboardingCount > 0) {
      items.push({
        id: 'pending-onboarding',
        level: 'warning',
        text: `${s.pendingOnboardingCount} 份新进放射人员入职四项准入申请待核验审批`,
        targetTab: 'onboarding',
        actionLabel: '前往审核准入'
      });
    }
    if (s.healthExamAlertCount > 0) {
      items.push({
        id: 'health-exam-due',
        level: 'warning',
        text: `${s.healthExamAlertCount} 名在岗人员职业健康体检 60 天内临期或已超期`,
        targetTab: isDept ? 'dept_overview' : 'health_dossier',
        actionLabel: '安排职业体检'
      });
    }
    if (s.roomAlertCount + s.protectiveGearAlertCount > 0) {
      items.push({
        id: 'room-gear-alert',
        level: 'warning',
        text: `${s.roomAlertCount} 间机房屏蔽/联锁异常或临期 · ${s.protectiveGearAlertCount} 项铅防护用品需年检/整改`,
        targetTab: 'sites',
        actionLabel: '查看场所与防护'
      });
    }
    if (s.trainingCertExpiringCount > 0) {
      items.push({
        id: 'training-cert-due',
        level: 'warning',
        text: `${s.trainingCertExpiringCount} 名在岗人员辐射安全培训合格证 90 天内到期`,
        targetTab: 'training',
        actionLabel: '安排复训考核'
      });
    }
    if (!isDept && s.licenseAlertCount > 0) {
      items.push({
        id: 'license-due',
        level: 'critical',
        text: `${s.licenseAlertCount} 项核心双证照（辐射安全/放射诊疗许可证）临期或需延续`,
        targetTab: 'licenses',
        actionLabel: '维护双证照'
      });
    }
    return items;
  }, [overview]);

  const handleExportComplianceCsv = () => {
    if (!overview) return;
    const neutralize = (v: unknown) => {
      const s = String(v ?? '');
      const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
      return `"${safe.replace(/"/g, '""')}"`;
    };
    const s = overview.summary;
    const rows = [
      ['自查维度', '统计指标', '当前数值', '合规状态与说明'],
      ['核心双证照', '有效证照数 / 预警数', `${overview.licenses.length - s.licenseAlertCount} / ${s.licenseAlertCount}`, overview.licenses.map(l => `${l.licenseName}(${l.licenseNo} 至 ${l.expiryDate})`).join('；')],
      ['职业健康档案', '在岗放射工作人员数', `${s.activeWorkerCount} / ${s.totalWorkerCount} 人`, `体检60天内临期/超期 ${s.healthExamAlertCount} 人`],
      ['入职准入审核', '待审入职四项准入申请', `${s.pendingOnboardingCount} 件`, '严格执行岗前体检+培训+首枚剂量计+放射工作人员证四项核验'],
      ['个人剂量监测', `${s.activeQuarter} 待办 / 超期`, `待办 ${s.pendingDosimeterCount} 枚 / 超期 ${s.overdueDosimeterCount} 枚`, `年累计 ≥5 mSv 调查水平预警 ${s.doseInvestigationAlertCount} 人`],
      ['场所与防护设施', '在管放射机房 / 预警数', `${s.roomCount} 间 / 机房预警 ${s.roomAlertCount} · 防护用品预警 ${s.protectiveGearAlertCount}`, '涵盖墙门窗铅当量、年度屏蔽检测、门机联锁、警示灯及铅衣年检'],
      ['培训考核与持证', '已归档辐射培训场次', `${s.trainingSessionCount} 场`, `90天内培训证临期 ${s.trainingCertExpiringCount} 人，已同步全院设备培训总账`]
    ];
    const csv = '\uFEFF' + rows.map(r => r.map(neutralize).join(',')).join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `医院辐射安全与放射防护合规自查汇总_${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    onShowToast?.('已导出辐射安全年度合规自查汇总 CSV', 'success');
  };

  // 普通放射工作人员（accessScope === 'self'）：直达专属个人放射职业健康与剂量自查门户
  if (overview && accessScope === 'self') {
    return (
      <div className="space-y-4 pb-12">
        {loadError && (
          <div className="p-4 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-700 flex items-center justify-between">
            <span className="inline-flex items-center gap-1.5">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              {loadError}
            </span>
            <button
              type="button"
              onClick={() => void fetchOverview()}
              className="px-3 py-1 bg-white border border-rose-200 rounded-lg font-medium text-rose-700 cursor-pointer"
            >
              重试加载
            </button>
          </div>
        )}
        <RadiationSelfProfileView
          worker={overview.myWorkerProfile ?? null}
          dosimeters={overview.myDosimeters ?? []}
          trainingSessions={overview.myTrainingSessions ?? []}
          rooms={overview.myRooms ?? []}
          protectiveGear={overview.protectiveGear ?? []}
          onboardingApplications={overview.myOnboardingApplications ?? []}
          currentUserName={currentUser?.name}
          currentEmployeeNo={currentUser?.employeeNo}
          currentDepartment={currentUser?.departmentName}
          onRefresh={() => void fetchOverview()}
          refreshing={loading}
        />
      </div>
    );
  }

  const isDepartmentScope = accessScope === 'department';
  const scopeDeptLabel = overview?.scopeDepartment || currentUser?.departmentName || '本科室';

  const workspaceTabs: Array<{ key: RadiationWorkspaceTab; label: string }> = isDepartmentScope
    ? [
        { key: 'dept_overview', label: `本科室放射人员概况 (${overview?.workers.length ?? 0})` },
        { key: 'health_dossier', label: `职业健康档案 (${overview?.workers.length ?? 0})` },
        {
          key: 'onboarding',
          label: `新进人员入职申请 (${summary?.pendingOnboardingCount ?? 0}待审)`
        },
        {
          key: 'dosimeter',
          label: `本科室剂量计 (${summary?.activeQuarter || '季度'})`
        },
        { key: 'sites', label: `本科室机房与防护 (${overview?.rooms.length ?? 0})` },
        { key: 'training', label: `辐射培训记录 (${overview?.trainingSessions.length ?? 0})` },
        ...(overview?.myWorkerProfile
          ? [{ key: 'my_profile' as RadiationWorkspaceTab, label: '我的个人资料' }]
          : [])
      ]
    : [
        { key: 'health_dossier', label: `职业健康档案 (${overview?.workers.length ?? 0})` },
        {
          key: 'onboarding',
          label: `新进人员入职申请 (${summary?.pendingOnboardingCount ?? 0}待审)`
        },
        {
          key: 'dosimeter',
          label: `个人剂量计更换 (${summary?.activeQuarter || '季度'})`
        },
        { key: 'sites', label: `场所与装置管理 (${overview?.rooms.length ?? 0})` },
        { key: 'training', label: `培训考核与持证 (${overview?.trainingSessions.length ?? 0})` },
        {
          key: 'partner_docs',
          label: `检测机构合同/发票/报告 (${overview?.partnerDocuments?.length ?? 0})`
        },
        { key: 'licenses', label: `核心双证照 (${overview?.licenses.length ?? 0})` },
        ...(overview?.myWorkerProfile
          ? [{ key: 'my_profile' as RadiationWorkspaceTab, label: '我的个人资料' }]
          : [])
      ];

  return (
    <div className="space-y-4 pb-12">
      {/* 顶部合规总览与 6-KPI 细线概览条 */}
      <div className="bg-white rounded-xl border border-slate-200 p-5 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="flex items-start gap-3 min-w-0">
            <div className="w-9 h-9 rounded-lg bg-slate-900 text-white flex items-center justify-center shrink-0 mt-0.5">
              <Radiation className="w-4.5 h-4.5" />
            </div>
            <div className="min-w-0">
              <h1 className="text-lg font-bold text-slate-900 tracking-tight">
                {isDepartmentScope ? `${scopeDeptLabel} · 辐射安全管理` : '辐射安全管理中心'}
              </h1>
              <p className="text-xs text-slate-500 mt-0.5">
                {isDepartmentScope
                  ? `实时掌握 ${scopeDeptLabel} 在岗放射工作人员职业健康档案、个人剂量计佩戴与年累计剂量、机房屏蔽安全，支持在线发起新进人员入职申请`
                  : '统一管控放射工作人员职业健康档案、新进人员四项准入入职审批、90 天按季个人剂量计批量换发、放射诊疗场所与防护用品、检测机构合同发票报告及辐射安全培训考核'}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0 flex-wrap">
            {overview && !isDepartmentScope && (
              <button
                type="button"
                onClick={() => setIsComplianceReportOpen(true)}
                className="px-3 py-1.5 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <FileCheck2 className="w-3.5 h-3.5" />
                合规迎检自查报告
              </button>
            )}
            {onNavigateTab && !isDepartmentScope && (
              <button
                type="button"
                onClick={() => onNavigateTab('special_equipment')}
                className="px-3 py-1.5 text-xs font-medium text-slate-600 bg-white hover:bg-slate-50 border border-slate-200 rounded-lg whitespace-nowrap shrink-0 cursor-pointer"
              >
                返回特种与专项监管
              </button>
            )}
            <button
              type="button"
              onClick={() => void fetchOverview()}
              disabled={loading}
              className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-white hover:bg-slate-50 border border-slate-200 rounded-lg inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              刷新实时数据
            </button>
          </div>
        </div>

        {/* 6 格单层细线 KPI 带（点击可直达对应管理页签，零胶囊，严格 font-mono tabular-nums） */}
        <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-2 pt-3 border-t border-slate-200">
          <button
            type="button"
            onClick={() => setActiveTab(isDepartmentScope ? 'dept_overview' : 'health_dossier')}
            className="text-left p-2 rounded-lg hover:bg-slate-50 transition-colors cursor-pointer"
          >
            <div className="text-[11px] text-slate-500">
              {isDepartmentScope ? '本科室在岗放射人员' : '在岗放射工作人员'}
            </div>
            <div className="text-xl font-bold font-mono tabular-nums text-slate-900 mt-0.5">
              {summary ? summary.activeWorkerCount : '—'}
              <span className="text-xs font-normal text-slate-400 ml-1">
                / {summary ? summary.totalWorkerCount : 0} 人
              </span>
            </div>
            <div className="text-[11px] text-slate-400 mt-0.5">一人一档职业健康监护</div>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('onboarding')}
            className="text-left p-2 rounded-lg hover:bg-slate-50 transition-colors cursor-pointer"
          >
            <div className="text-[11px] text-slate-500">待审入职准入申请</div>
            <div
              className={`text-xl font-bold font-mono tabular-nums mt-0.5 ${
                (summary?.pendingOnboardingCount || 0) > 0 ? 'text-amber-700' : 'text-emerald-700'
              }`}
            >
              {summary ? summary.pendingOnboardingCount : '—'}
              <span className="text-xs font-normal text-slate-400 ml-1">件</span>
            </div>
            <div className="text-[11px] text-slate-400 mt-0.5">四项法定准入后自动建档</div>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('dosimeter')}
            className="text-left p-2 rounded-lg hover:bg-slate-50 transition-colors cursor-pointer"
          >
            <div className="text-[11px] text-slate-500">
              本季剂量计待办 ({summary?.activeQuarter || '季度'})
            </div>
            <div
              className={`text-xl font-bold font-mono tabular-nums mt-0.5 ${
                (summary?.overdueDosimeterCount || 0) > 0
                  ? 'text-rose-600'
                  : (summary?.pendingDosimeterCount || 0) > 0
                  ? 'text-blue-700'
                  : 'text-emerald-700'
              }`}
            >
              {summary ? summary.pendingDosimeterCount : '—'}
              <span className="text-xs font-normal text-slate-400 ml-1">
                枚 · 超期 {summary?.overdueDosimeterCount || 0}
              </span>
            </div>
            <div className="text-[11px] text-slate-400 mt-0.5">90天按季批量更换周期</div>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab(isDepartmentScope ? 'dept_overview' : 'health_dossier')}
            className="text-left p-2 rounded-lg hover:bg-slate-50 transition-colors cursor-pointer"
          >
            <div className="text-[11px] text-slate-500">超调查水平 / 体检预警</div>
            <div
              className={`text-xl font-bold font-mono tabular-nums mt-0.5 ${
                (summary?.doseInvestigationAlertCount || 0) + (summary?.healthExamAlertCount || 0) > 0
                  ? 'text-amber-700'
                  : 'text-emerald-700'
              }`}
            >
              {summary ? summary.doseInvestigationAlertCount + summary.healthExamAlertCount : '—'}
              <span className="text-xs font-normal text-slate-400 ml-1">
                人 (超5mSv {summary?.doseInvestigationAlertCount || 0})
              </span>
            </div>
            <div className="text-[11px] text-slate-400 mt-0.5">调查水平 5 mSv · 2年体检</div>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('sites')}
            className="text-left p-2 rounded-lg hover:bg-slate-50 transition-colors cursor-pointer"
          >
            <div className="text-[11px] text-slate-500">
              {isDepartmentScope ? '本科室放射机房与防护' : '在管辐射场所与防护'}
            </div>
            <div
              className={`text-xl font-bold font-mono tabular-nums mt-0.5 ${
                (summary?.roomAlertCount || 0) + (summary?.protectiveGearAlertCount || 0) > 0
                  ? 'text-amber-700'
                  : 'text-slate-900'
              }`}
            >
              {summary ? summary.roomCount : '—'}
              <span className="text-xs font-normal text-slate-400 ml-1">
                间 · 预警 {(summary?.roomAlertCount || 0) + (summary?.protectiveGearAlertCount || 0)}
              </span>
            </div>
            <div className="text-[11px] text-slate-400 mt-0.5">屏蔽防护 · 联锁 · 铅衣年检</div>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('training')}
            className="text-left p-2 rounded-lg hover:bg-slate-50 transition-colors cursor-pointer"
          >
            <div className="text-[11px] text-slate-500">辐射培训与证书预警</div>
            <div
              className={`text-xl font-bold font-mono tabular-nums mt-0.5 ${
                (summary?.trainingCertExpiringCount || 0) > 0 ? 'text-amber-700' : 'text-emerald-700'
              }`}
            >
              {summary ? summary.trainingSessionCount : '—'}
              <span className="text-xs font-normal text-slate-400 ml-1">
                场 · 临期 {summary?.trainingCertExpiringCount || 0} 人
              </span>
            </div>
            <div className="text-[11px] text-slate-400 mt-0.5">同步全院设备培训总账</div>
          </button>
        </div>

        {/* 合规风险与到期预警直达条（仅存在待办时渲染，单层细线） */}
        {complianceAlerts.length > 0 && (
          <div className="pt-3 border-t border-slate-200 flex flex-wrap items-center gap-x-5 gap-y-2 text-xs">
            <span className="font-semibold text-amber-800 inline-flex items-center gap-1 shrink-0">
              <AlertTriangle className="w-3.5 h-3.5 text-amber-600" />
              当前合规待办 ({complianceAlerts.length})：
            </span>
            {complianceAlerts.map(item => (
              <div key={item.id} className="inline-flex items-center gap-2 text-slate-700">
                <span className={item.level === 'critical' ? 'text-rose-700 font-medium' : 'text-slate-700'}>
                  {item.text}
                </span>
                <button
                  type="button"
                  onClick={() => setActiveTab(item.targetTab)}
                  className="text-blue-700 hover:underline font-semibold whitespace-nowrap cursor-pointer"
                >
                  {item.actionLabel} →
                </button>
              </div>
            ))}
          </div>
        )}
      </div>

      {loadError && (
        <div className="p-4 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-700 flex items-center justify-between">
          <span className="inline-flex items-center gap-1.5">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            {loadError}
          </span>
          <button
            type="button"
            onClick={() => void fetchOverview()}
            className="px-3 py-1 bg-white border border-rose-200 rounded-lg font-medium text-rose-700 cursor-pointer"
          >
            重试加载
          </button>
        </div>
      )}

      {/* 主工作区容器（单层细线边框） */}
      <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
        {/* 功能分段导航栏 */}
        <div className="px-4 py-2.5 border-b border-slate-200 bg-slate-50/70 flex items-center gap-1.5 overflow-x-auto">
          {workspaceTabs.map(tab => (
            <button
              key={tab.key}
              type="button"
              onClick={() => setActiveTab(tab.key)}
              className={`px-3.5 py-2 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                activeTab === tab.key
                  ? 'bg-slate-900 text-white'
                  : 'bg-white text-slate-600 border border-slate-200 hover:text-slate-900'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        {/* 加载骨架 */}
        {loading && !overview ? (
          <div className="p-6 space-y-3">
            {[1, 2, 3, 4].map(i => (
              <div key={i} className="h-10 bg-slate-100 rounded-lg animate-pulse" />
            ))}
          </div>
        ) : overview ? (
          <div className="pb-4">
            {activeTab === 'dept_overview' && isDepartmentScope && (
              <RadiationDepartmentOverviewTab
                departmentName={scopeDeptLabel}
                workers={overview.workers}
                dosimeters={overview.dosimeters}
                activeQuarter={overview.summary.activeQuarter}
                rooms={overview.rooms}
                onboardingApplications={overview.onboardingApplications}
                trainingSessions={overview.trainingSessions}
                onJumpToOnboarding={() => setActiveTab('onboarding')}
                onJumpToDosimeter={() => setActiveTab('dosimeter')}
              />
            )}

            {activeTab === 'health_dossier' && (
              <RadiationHealthDossierTab
                workers={overview.workers}
                rooms={overview.rooms}
                canManage={canManage}
                onRefresh={fetchOverview}
                showToast={onShowToast}
              />
            )}

            {activeTab === 'onboarding' && (
              <RadiationOnboardingTab
                applications={overview.onboardingApplications}
                rooms={overview.rooms}
                activeQuarter={overview.summary.activeQuarter}
                currentUser={currentUser}
                canManage={canManage}
                onRefresh={fetchOverview}
                showToast={onShowToast}
              />
            )}

            {activeTab === 'dosimeter' && (
              <RadiationDosimeterTab
                dosimeters={overview.dosimeters}
                workers={overview.workers}
                quarters={overview.quarters}
                activeQuarter={overview.summary.activeQuarter}
                canManage={canManage}
                onRefresh={fetchOverview}
                showToast={onShowToast}
              />
            )}

            {activeTab === 'sites' && (
              <RadiationSitesTab
                rooms={overview.rooms}
                protectiveGear={overview.protectiveGear}
                deviceProfiles={overview.deviceProfiles}
                equipmentList={equipmentList}
                canManage={canManage}
                onSelectDeviceDetail={onSelectDeviceDetail}
                onRefresh={fetchOverview}
                showToast={onShowToast}
              />
            )}

            {activeTab === 'training' && (
              <RadiationTrainingTab
                sessions={overview.trainingSessions}
                workers={overview.workers}
                currentUser={currentUser}
                canManage={canManage}
                onNavigateToHospitalTraining={
                  onNavigateTab ? () => onNavigateTab('training_center') : undefined
                }
                onRefresh={fetchOverview}
                showToast={onShowToast}
              />
            )}

            {activeTab === 'partner_docs' && !isDepartmentScope && (
              <div className="p-5">
                <RadiationPartnerDocsPanel
                  mode="radiation_hub"
                  canManage={canManage || isFinancial}
                  canUpload={canManage || isFinancial}
                  initialDocs={overview.partnerDocuments}
                  onDocsChanged={() => void fetchOverview()}
                  onToast={(text, type) => onShowToast?.(text, type)}
                />
              </div>
            )}

            {activeTab === 'my_profile' && overview.myWorkerProfile && (
              <div className="p-5">
                <RadiationSelfProfileView
                  worker={overview.myWorkerProfile}
                  dosimeters={overview.myDosimeters ?? []}
                  trainingSessions={overview.myTrainingSessions ?? []}
                  rooms={overview.myRooms ?? []}
                  protectiveGear={overview.protectiveGear ?? []}
                  onboardingApplications={overview.myOnboardingApplications ?? []}
                  currentUserName={currentUser?.name}
                  currentEmployeeNo={currentUser?.employeeNo}
                  currentDepartment={currentUser?.departmentName}
                  onRefresh={() => void fetchOverview()}
                  refreshing={loading}
                />
              </div>
            )}

            {activeTab === 'licenses' && (
              <div className="p-5 grid grid-cols-1 lg:grid-cols-2 gap-4">
                {overview.licenses.map(lic => {
                  const expDue = getDueStatus(lic.expiryDate, 60);
                  return (
                    <div
                      key={lic.id}
                      className="rounded-xl border border-slate-200 p-5 flex flex-col justify-between gap-4 bg-white"
                    >
                      <div className="space-y-2.5">
                        <div className="flex items-start justify-between gap-3">
                          <div className="flex items-center gap-2.5">
                            <ShieldCheck className="w-5 h-5 text-blue-700 shrink-0" />
                            <div>
                              <h3 className="text-sm font-bold text-slate-900">{lic.licenseName}</h3>
                              <div className="text-xs text-slate-500 font-mono tabular-nums mt-0.5">
                                {lic.licenseNo}
                              </div>
                            </div>
                          </div>
                          <span
                            className={`text-xs font-semibold whitespace-nowrap ${
                              expDue.level === 'overdue'
                                ? 'text-rose-600'
                                : expDue.level === 'due_soon'
                                ? 'text-amber-700'
                                : 'text-emerald-700'
                            }`}
                          >
                            {expDue.label}
                          </span>
                        </div>

                        <div className="text-xs text-slate-600 leading-relaxed pt-2 border-t border-slate-100 space-y-1.5">
                          <div>
                            <span className="text-slate-400">发证机关：</span>
                            {lic.issuingAuthority}
                          </div>
                          <div>
                            <span className="text-slate-400">许可范围：</span>
                            {lic.scopeSummary}
                          </div>
                          {lic.notes && <div className="text-slate-500">年报提示：{lic.notes}</div>}
                        </div>

                        <div className="grid grid-cols-3 gap-2 pt-2 text-xs font-mono tabular-nums">
                          <div>
                            <div className="text-[11px] text-slate-400">发证日期</div>
                            <div className="text-slate-900 font-medium mt-0.5">{lic.issueDate}</div>
                          </div>
                          <div>
                            <div className="text-[11px] text-slate-400">有效期至</div>
                            <div className="text-slate-900 font-semibold mt-0.5">{lic.expiryDate}</div>
                          </div>
                          <div>
                            <div className="text-[11px] text-slate-400">下次年度评估</div>
                            <div className="text-slate-900 font-medium mt-0.5">{lic.nextAnnualCheckDate}</div>
                          </div>
                        </div>
                      </div>

                      {canManage && (
                        <div className="flex justify-end pt-3 border-t border-slate-100">
                          <button
                            type="button"
                            onClick={() => {
                              setEditLicense(lic);
                              setLicNo(lic.licenseNo);
                              setLicExpiry(lic.expiryDate);
                              setLicAnnualCheck(lic.nextAnnualCheckDate);
                              setLicScope(lic.scopeSummary);
                            }}
                            className="px-3.5 py-1.5 text-xs font-semibold text-blue-700 border border-slate-200 hover:bg-slate-50 rounded-lg cursor-pointer"
                          >
                            更新证照 / 延续效期
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        ) : null}
      </div>

      {/* 弹窗：核心双证照更新 */}
      {editLicense && (
        <div className="fixed inset-0 z-50 bg-slate-900/45 backdrop-blur-[1px] flex items-center justify-center p-4">
          <div className="bg-white rounded-xl border border-slate-200 max-w-md w-full p-5 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <h3 className="text-sm font-bold text-slate-900">更新{editLicense.licenseName}档案</h3>
              <button type="button" onClick={() => setEditLicense(null)} className="text-slate-400 hover:text-slate-700 cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleSaveLicense} className="space-y-3 text-xs">
              <div>
                <label className="block font-medium text-slate-700 mb-1">许可证编号</label>
                <input required value={licNo} onChange={e => setLicNo(e.target.value)} className="w-full p-2 border border-slate-300 rounded-lg font-mono" />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-medium text-slate-700 mb-1">有效期至</label>
                  <input type="date" required value={licExpiry} onChange={e => setLicExpiry(e.target.value)} className="w-full p-2 border border-slate-300 rounded-lg font-mono" />
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">下次年度评估</label>
                  <input type="date" required value={licAnnualCheck} onChange={e => setLicAnnualCheck(e.target.value)} className="w-full p-2 border border-slate-300 rounded-lg font-mono" />
                </div>
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">许可诊疗/装置范围</label>
                <textarea rows={3} value={licScope} onChange={e => setLicScope(e.target.value)} className="w-full p-2 border border-slate-300 rounded-lg" />
              </div>
              <div className="flex justify-end gap-2 pt-3 border-t border-slate-200">
                <button type="button" onClick={() => setEditLicense(null)} className="px-3.5 py-1.5 border border-slate-200 rounded-lg text-slate-600 cursor-pointer">取消</button>
                <button type="submit" disabled={licSaving} className="px-4 py-1.5 bg-slate-900 hover:bg-slate-800 text-white rounded-lg font-semibold cursor-pointer disabled:opacity-50">
                  {licSaving ? '保存中...' : '保存证照变更'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
      {/* 弹窗：医院辐射安全与放射防护年度合规迎检自查报告（支持打印/导出） */}
      {isComplianceReportOpen && overview && (
        <div className="fixed inset-0 z-50 bg-slate-900/45 backdrop-blur-[1px] flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white rounded-xl border border-slate-200 max-w-3xl w-full p-6 space-y-5 my-6">
            <div className="flex items-start justify-between border-b border-slate-200 pb-3.5 gap-3">
              <div>
                <h3 className="text-base font-bold text-slate-900">
                  医院辐射安全与放射防护年度合规自查报告
                </h3>
                <div className="text-xs text-slate-500 font-mono tabular-nums mt-0.5">
                  生成日期 {new Date().toISOString().slice(0, 10)} · 当前剂量监测批次 {overview.summary.activeQuarter} · 迎检适用：卫生健康委 / 生态环境局
                </div>
              </div>
              <div className="flex items-center gap-2 print:hidden shrink-0">
                <button
                  type="button"
                  onClick={handleExportComplianceCsv}
                  className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-white hover:bg-slate-50 border border-slate-200 rounded-lg inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  导出汇总 CSV
                </button>
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="px-3 py-1.5 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Printer className="w-3.5 h-3.5" />
                  打印迎检报告
                </button>
                <button
                  type="button"
                  onClick={() => setIsComplianceReportOpen(false)}
                  className="p-1.5 text-slate-400 hover:text-slate-700 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            <div className="space-y-4 text-xs">
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pb-3 border-b border-slate-100 font-mono tabular-nums">
                <div>
                  <div className="text-[11px] text-slate-400">在岗持证放射人员</div>
                  <div className="text-lg font-bold text-slate-900 mt-0.5">{overview.summary.activeWorkerCount} 人</div>
                </div>
                <div>
                  <div className="text-[11px] text-slate-400">在管屏蔽机房</div>
                  <div className="text-lg font-bold text-slate-900 mt-0.5">{overview.summary.roomCount} 间</div>
                </div>
                <div>
                  <div className="text-[11px] text-slate-400">辐射培训归档场次</div>
                  <div className="text-lg font-bold text-slate-900 mt-0.5">{overview.summary.trainingSessionCount} 场</div>
                </div>
                <div>
                  <div className="text-[11px] text-slate-400">当前待整改预警项</div>
                  <div className={`text-lg font-bold mt-0.5 ${complianceAlerts.length > 0 ? 'text-amber-700' : 'text-emerald-700'}`}>
                    {complianceAlerts.length} 项
                  </div>
                </div>
              </div>

              <div className="space-y-2">
                <h4 className="font-bold text-slate-900">一、医院双证照与年度评估情况</h4>
                <table className="w-full text-xs text-left border-collapse border border-slate-200">
                  <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                    <tr>
                      <th className="py-2 px-3">证照名称</th>
                      <th className="py-2 px-3">许可证编号</th>
                      <th className="py-2 px-3">有效期至</th>
                      <th className="py-2 px-3">下次年度评估</th>
                      <th className="py-2 px-3 text-right">状态</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 font-mono tabular-nums">
                    {overview.licenses.map(l => (
                      <tr key={l.id}>
                        <td className="py-2 px-3 font-sans font-semibold text-slate-900">{l.licenseName}</td>
                        <td className="py-2 px-3 text-slate-700">{l.licenseNo}</td>
                        <td className="py-2 px-3 text-slate-700">{l.expiryDate}</td>
                        <td className="py-2 px-3 text-slate-700">{l.nextAnnualCheckDate}</td>
                        <td className="py-2 px-3 text-right font-sans font-semibold text-emerald-700">{l.status}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="space-y-2">
                <h4 className="font-bold text-slate-900">二、六大合规监管维度核查结论</h4>
                <div className="divide-y divide-slate-200 border border-slate-200 rounded-lg">
                  <div className="px-3.5 py-2.5 flex items-center justify-between gap-3">
                    <span className="text-slate-700">1. 职业健康监护（一人一档与每 2 年定期体检）</span>
                    <span className="font-mono tabular-nums font-semibold text-slate-900">
                      在岗 {overview.summary.activeWorkerCount} 人 · 临期/超期 {overview.summary.healthExamAlertCount} 人
                    </span>
                  </div>
                  <div className="px-3.5 py-2.5 flex items-center justify-between gap-3">
                    <span className="text-slate-700">2. 新进放射工作人员四项准入闭环（体检/培训/剂量计/证号）</span>
                    <span className="font-mono tabular-nums font-semibold text-slate-900">
                      待审核 {overview.summary.pendingOnboardingCount} 件 · 已归档 {overview.onboardingApplications.filter(a => a.status === 'approved').length} 件
                    </span>
                  </div>
                  <div className="px-3.5 py-2.5 flex items-center justify-between gap-3">
                    <span className="text-slate-700">3. 个人剂量计 90 天按季监测与调查水平（5 mSv/年）管控</span>
                    <span className="font-mono tabular-nums font-semibold text-slate-900">
                      超期未换 {overview.summary.overdueDosimeterCount} 枚 · 超 5 mSv 预警 {overview.summary.doseInvestigationAlertCount} 人
                    </span>
                  </div>
                  <div className="px-3.5 py-2.5 flex items-center justify-between gap-3">
                    <span className="text-slate-700">4. 放射诊疗场所屏蔽检测、门机联锁、警示灯及防护用品年检</span>
                    <span className="font-mono tabular-nums font-semibold text-slate-900">
                      机房异常/临期 {overview.summary.roomAlertCount} 间 · 铅防护用品预警 {overview.summary.protectiveGearAlertCount} 项
                    </span>
                  </div>
                  <div className="px-3.5 py-2.5 flex items-center justify-between gap-3">
                    <span className="text-slate-700">5. 辐射安全与防护培训考核（已同步全院设备培训中心总账）</span>
                    <span className="font-mono tabular-nums font-semibold text-slate-900">
                      已建档 {overview.summary.trainingSessionCount} 场 · 证书 90 天内临期 {overview.summary.trainingCertExpiringCount} 人
                    </span>
                  </div>
                </div>
              </div>

              {complianceAlerts.length > 0 && (
                <div className="space-y-2">
                  <h4 className="font-bold text-slate-900">三、重点待整改清单</h4>
                  <ul className="space-y-1.5 text-slate-700 list-disc pl-5">
                    {complianceAlerts.map(a => (
                      <li key={a.id} className={a.level === 'critical' ? 'text-rose-700 font-medium' : ''}>
                        {a.text}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
