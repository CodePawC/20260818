import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowRight,
  Award,
  Boxes,
  Calculator,
  CheckCircle2,
  ClipboardCheck,
  FileCheck2,
  FileSpreadsheet,
  FileText,
  Globe,
  Handshake,
  Package,
  PieChart,
  QrCode,
  Send,
  ShieldCheck,
  Sliders,
  Smartphone,
  Trash2,
  TrendingUp,
  Wrench
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis
} from 'recharts';
import { ActiveTab } from '../types';
import { RoleArchetype } from '../utils/rbacPolicy';
import {
  canAccessTab,
  canDispatchWorkOrder
} from '../utils/authUtils';
import { matchesDepartment } from '../utils/masterData';
import { RoleHomepageCommonProps } from './homepages/RoleHomeSharedTypes';
import { EngineeringWorkOrder, WorkOrderStatus } from '../types/dispatchTypes';
import { ApprovalApplication } from '../types/approvalTypes';

export interface DashboardFocusViewProps extends RoleHomepageCommonProps {
  roleArch: RoleArchetype;
}

type FocusListTab = 'workorders' | 'alerts' | 'approvals';
type ChartTab = 'health' | 'trend';

interface KpiCardItem {
  id: string;
  label: string;
  value: string;
  subText: string;
  tone?: 'default' | 'emerald' | 'amber' | 'rose' | 'blue';
  onClick: () => void;
}

interface QuickEntryItem {
  id: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  accentClass: string;
  tab: ActiveTab;
  onClick?: () => void;
}

const WORK_ORDER_STATUS_LABEL: Record<WorkOrderStatus, string> = {
  pending_dispatch: '待派工',
  pre_dispatched: '预派工',
  dispatched: '待接单',
  accepted: '已接单',
  arrived_inspecting: '检修中',
  waiting_parts: '待配件',
  repaired_pending_acceptance: '待验收',
  closed: '已闭环',
  cancelled: '已撤单'
};

const APPROVAL_STATUS_LABEL: Record<string, string> = {
  pending_dept: '待科主任签批',
  pending_engineering: '待医工论证',
  pending_committee: '待院领导终审',
  draft: '草稿'
};

function formatShortTime(raw?: string): string {
  if (!raw) return '—';
  const trimmed = raw.trim();
  // YYYY-MM-DD HH:mm -> MM-DD HH:mm
  if (trimmed.length >= 16 && trimmed[4] === '-' && trimmed[7] === '-') {
    return trimmed.slice(5, 16);
  }
  if (trimmed.length >= 10 && trimmed[4] === '-') {
    return trimmed.slice(5, 10);
  }
  return trimmed.slice(0, 11);
}

function getToneValueClass(tone: KpiCardItem['tone']): string {
  switch (tone) {
    case 'emerald':
      return 'text-emerald-600';
    case 'amber':
      return 'text-amber-600';
    case 'rose':
      return 'text-rose-600';
    case 'blue':
      return 'text-blue-600';
    default:
      return 'text-slate-900';
  }
}

export const DashboardFocusView: React.FC<DashboardFocusViewProps> = ({
  currentUser,
  roleArch,
  userDept,
  stats,
  scopedEquipmentList,
  allEquipmentList,
  liveWorkOrders,
  approvalApplications,
  borrowedEmergencyDevices,
  upcomingPmAndCalibrations,
  lifeSupportDevices,
  frameworkBatches,
  urgentReconcileCount,
  totalDiffAmount,
  handoverCompletedToday,
  onNavigateToTab,
  onNavigateToLedger,
  onNavigateToApprovals,
  onSelectDeviceDetail,
  onReturnEquipment,
  onDirectDispatch,
  onOpenFieldOperation,
  onOpenClinicalAcceptance,
  onCompleteHandoverCheck,
  onOpenRepairDetail
}) => {
  const isClinical = roleArch === 'clinical_nurse' || roleArch === 'clinical_director';
  const isDeptScoped = Boolean(isClinical && userDept);
  const allowDispatch = canDispatchWorkOrder(currentUser);
  const canSeeApprovals = canAccessTab(currentUser, 'approvals');
  const workOrdersTargetTab: ActiveTab = canAccessTab(currentUser, 'dispatch') ? 'dispatch' : 'repairs';

  const [activeListTab, setActiveListTab] = useState<FocusListTab>(() => {
    if (roleArch === 'executive' || roleArch === 'financial') return 'approvals';
    return 'workorders';
  });
  const [activeChartTab, setActiveChartTab] = useState<ChartTab>('health');
  const [isDarkTheme, setIsDarkTheme] = useState<boolean>(() =>
    typeof document !== 'undefined' && document.documentElement.getAttribute('data-theme') === 'apple_graphite'
  );

  useEffect(() => {
    const onThemeChange = (ev: Event) => {
      const detail = (ev as CustomEvent<{ theme?: string }>).detail;
      if (detail?.theme) {
        setIsDarkTheme(detail.theme === 'apple_graphite');
      } else {
        setIsDarkTheme(document.documentElement.getAttribute('data-theme') === 'apple_graphite');
      }
    };
    window.addEventListener('medtech:theme-change', onThemeChange);
    return () => window.removeEventListener('medtech:theme-change', onThemeChange);
  }, []);

  // 切换账号/角色时，同步重置待办默认页签以匹配新岗位核心关注点
  useEffect(() => {
    if (roleArch === 'executive' || roleArch === 'financial') {
      setActiveListTab('approvals');
    } else {
      setActiveListTab('workorders');
    }
  }, [roleArch]);

  // 角色作用域工单
  const scopedWorkOrders = useMemo(() => {
    const activeOnly = liveWorkOrders.filter(o => o.status !== 'closed' && o.status !== 'cancelled');
    if (isDeptScoped) {
      return activeOnly.filter(o => matchesDepartment(o.department, userDept));
    }
    if (roleArch === 'engineer' && currentUser?.name) {
      const mine = activeOnly.filter(
        o => o.assignedEngineerName === currentUser.name || o.proposedEngineerName === currentUser.name
      );
      return mine.length > 0 ? mine : activeOnly;
    }
    if (roleArch === 'vendor') {
      const ext = activeOnly.filter(o => o.dispatchChannel === 'outsourced' || Boolean(o.externalPartner));
      return ext.length > 0 ? ext : activeOnly;
    }
    return activeOnly;
  }, [liveWorkOrders, isDeptScoped, userDept, roleArch, currentUser]);

  // 待办审批单
  const pendingApprovals = useMemo(() => {
    const open = approvalApplications.filter(
      a => a.status === 'pending_dept' || a.status === 'pending_engineering' || a.status === 'pending_committee'
    );
    if (isDeptScoped) {
      return open.filter(a => matchesDepartment(a.applicantDepartment, userDept));
    }
    if (roleArch === 'executive') {
      const execOnly = open.filter(a => a.status === 'pending_committee');
      return execOnly.length > 0 ? execOnly : open;
    }
    return open;
  }, [approvalApplications, isDeptScoped, userDept, roleArch]);

  // 作用域设备与核心统计
  const devicePool = isDeptScoped ? scopedEquipmentList : allEquipmentList;
  const totalDevices = devicePool.length;
  const normalDevices = useMemo(
    () => devicePool.filter(d => d.status === '正常运行').length,
    [devicePool]
  );
  const faultDevices = useMemo(
    () => devicePool.filter(d => d.status === '故障待修' || d.status === '维护保养中').length,
    [devicePool]
  );
  const healthRate = totalDevices > 0 ? Math.round((normalDevices / totalDevices) * 1000) / 10 : 100;

  const overdueLoans = useMemo(
    () => borrowedEmergencyDevices.filter(b => b.isOverdue),
    [borrowedEmergencyDevices]
  );

  const pendingDispatchCount = useMemo(
    () => scopedWorkOrders.filter(o => o.status === 'pending_dispatch' || o.status === 'pre_dispatched').length,
    [scopedWorkOrders]
  );

  const pendingAcceptCount = useMemo(
    () => scopedWorkOrders.filter(o => o.status === 'repaired_pending_acceptance').length,
    [scopedWorkOrders]
  );

  // 未收票外协批次（财务/厂商视角）
  const uninvoicedCount = useMemo(() => {
    return frameworkBatches.filter(batch => batch.invoiceStatus !== 'INVOICED').length;
  }, [frameworkBatches]);

  // ==================== Row 1: 4 张极简核心 KPI 卡（按岗位收敛） ====================
  const kpiCards: KpiCardItem[] = useMemo(() => {
    if (roleArch === 'clinical_nurse' || roleArch === 'clinical_director') {
      return [
        {
          id: 'dept-devices',
          label: '本科室设备',
          value: `${totalDevices}`,
          subText: `完好率 ${healthRate}%`,
          tone: healthRate >= 95 ? 'emerald' : 'amber',
          onClick: () => onNavigateToLedger('', isDeptScoped ? userDept : undefined)
        },
        {
          id: 'dept-repairs',
          label: '报修与待验收',
          value: `${scopedWorkOrders.length}`,
          subText: pendingAcceptCount > 0 ? `待验收 ${pendingAcceptCount} 单` : `故障 ${faultDevices} 台`,
          tone: scopedWorkOrders.length > 0 ? 'rose' : 'default',
          onClick: () => onNavigateToTab?.(workOrdersTargetTab)
        },
        {
          id: 'dept-loans',
          label: '应急在借设备',
          value: `${borrowedEmergencyDevices.length}`,
          subText: overdueLoans.length > 0 ? `超期 ${overdueLoans.length} 台` : '无超期借用',
          tone: overdueLoans.length > 0 ? 'rose' : 'default',
          onClick: () => onNavigateToTab?.('emergency_reserve')
        },
        {
          id: 'dept-check',
          label: roleArch === 'clinical_director' ? '待签批事项' : '今日晨间点检',
          value: roleArch === 'clinical_director' ? `${pendingApprovals.length}` : handoverCompletedToday ? '已完成' : '待打卡',
          subText: roleArch === 'clinical_director' ? '科室审批流转' : `急救类 ${lifeSupportDevices.length} 台`,
          tone:
            roleArch === 'clinical_director'
              ? pendingApprovals.length > 0
                ? 'amber'
                : 'emerald'
              : handoverCompletedToday
                ? 'emerald'
                : 'amber',
          onClick: () => {
            if (roleArch === 'clinical_director') {
              onNavigateToApprovals?.();
            } else if (!handoverCompletedToday) {
              onCompleteHandoverCheck();
            } else {
              onNavigateToLedger('', isDeptScoped ? userDept : undefined);
            }
          }
        }
      ];
    }

    if (roleArch === 'engineer') {
      const preDispatchCount = scopedWorkOrders.filter(o => o.status === 'pre_dispatched').length;
      const inRepairCount = scopedWorkOrders.filter(
        o => o.status === 'dispatched' || o.status === 'accepted' || o.status === 'arrived_inspecting' || o.status === 'waiting_parts'
      ).length;
      return [
        {
          id: 'eng-active',
          label: '当前在办工单',
          value: `${inRepairCount}`,
          subText: `总活跃 ${scopedWorkOrders.length} 单`,
          tone: inRepairCount > 0 ? 'blue' : 'default',
          onClick: () => onNavigateToTab?.(workOrdersTargetTab)
        },
        {
          id: 'eng-pre',
          label: '待确认预派单',
          value: `${preDispatchCount}`,
          subText: `待验收 ${pendingAcceptCount} 单`,
          tone: preDispatchCount > 0 ? 'amber' : 'default',
          onClick: () => onNavigateToTab?.(workOrdersTargetTab)
        },
        {
          id: 'eng-pm',
          label: '临期强检与PM',
          value: `${upcomingPmAndCalibrations.length}`,
          subText: '60天内到期',
          tone: upcomingPmAndCalibrations.length > 0 ? 'amber' : 'emerald',
          onClick: () => onNavigateToTab?.('maintenance')
        },
        {
          id: 'eng-health',
          label: '全院装备完好率',
          value: `${healthRate}%`,
          subText: `故障/维保 ${faultDevices} 台`,
          tone: healthRate >= 95 ? 'emerald' : 'amber',
          onClick: () => onNavigateToLedger('故障待修')
        }
      ];
    }

    if (roleArch === 'financial' || roleArch === 'vendor') {
      return [
        {
          id: 'fin-reconcile',
          label: '待核减对账',
          value: `${urgentReconcileCount}`,
          subText: `差额 ¥${Math.round(totalDiffAmount).toLocaleString()}`,
          tone: urgentReconcileCount > 0 ? 'amber' : 'emerald',
          onClick: () => onNavigateToTab?.('vendor_collaboration')
        },
        {
          id: 'fin-invoice',
          label: '待收票批次',
          value: `${uninvoicedCount}`,
          subText: `共 ${frameworkBatches.length} 个批次`,
          tone: uninvoicedCount > 0 ? 'blue' : 'default',
          onClick: () => onNavigateToTab?.('vendor_collaboration')
        },
        {
          id: 'fin-orders',
          label: '外协协同工单',
          value: `${scopedWorkOrders.length}`,
          subText: `待验收 ${pendingAcceptCount} 单`,
          tone: scopedWorkOrders.length > 0 ? 'rose' : 'default',
          onClick: () => onNavigateToTab?.(roleArch === 'vendor' ? 'vendor_collaboration' : 'repairs')
        },
        {
          id: 'fin-approvals',
          label: roleArch === 'vendor' ? '维保临期排期' : '待审批流转',
          value: roleArch === 'vendor' ? `${upcomingPmAndCalibrations.length}` : `${pendingApprovals.length}`,
          subText: roleArch === 'vendor' ? '60天内计划' : `全院资产 ${stats.totalCount} 台`,
          tone: (roleArch === 'vendor' ? upcomingPmAndCalibrations.length : pendingApprovals.length) > 0 ? 'amber' : 'default',
          onClick: () =>
            roleArch === 'vendor' ? onNavigateToTab?.('maintenance') : onNavigateToApprovals?.()
        }
      ];
    }

    if (roleArch === 'executive') {
      const totalAssetWan = Math.round(
        devicePool.reduce((acc, d) => acc + (d.purchasePrice || 0), 0) / 10000
      );
      return [
        {
          id: 'exec-health',
          label: '全院装备完好率',
          value: `${healthRate}%`,
          subText: `在册 ${totalDevices} 台`,
          tone: healthRate >= 95 ? 'emerald' : 'amber',
          onClick: () => onNavigateToLedger()
        },
        {
          id: 'exec-approvals',
          label: '待终审事项',
          value: `${pendingApprovals.length}`,
          subText: '院级审批流转',
          tone: pendingApprovals.length > 0 ? 'amber' : 'emerald',
          onClick: () => onNavigateToApprovals?.()
        },
        {
          id: 'exec-faults',
          label: '故障与维保中',
          value: `${faultDevices}`,
          subText: `活跃工单 ${scopedWorkOrders.length} 单`,
          tone: faultDevices > 0 ? 'rose' : 'emerald',
          onClick: () => onNavigateToTab?.(workOrdersTargetTab)
        },
        {
          id: 'exec-assets',
          label: '装备资产原值',
          value: `¥${totalAssetWan.toLocaleString()}万`,
          subText: `急救类 ${lifeSupportDevices.length} 台`,
          tone: 'blue',
          onClick: () => onNavigateToTab?.('roi')
        }
      ];
    }

    // 默认：admin / engineering_supervisor
    return [
      {
        id: 'sup-devices',
        label: '全院在册设备',
        value: `${totalDevices}`,
        subText: `完好率 ${healthRate}%`,
        tone: healthRate >= 95 ? 'emerald' : 'amber',
        onClick: () => onNavigateToLedger()
      },
      {
        id: 'sup-orders',
        label: '待派与在修工单',
        value: `${scopedWorkOrders.length}`,
        subText: pendingDispatchCount > 0 ? `待派工 ${pendingDispatchCount} 单` : `故障 ${faultDevices} 台`,
        tone: pendingDispatchCount > 0 || faultDevices > 0 ? 'rose' : 'emerald',
        onClick: () => onNavigateToTab?.(workOrdersTargetTab)
      },
      {
        id: 'sup-pm',
        label: '临期强检与保养',
        value: `${upcomingPmAndCalibrations.length}`,
        subText: '60天内需检定',
        tone: upcomingPmAndCalibrations.length > 0 ? 'amber' : 'emerald',
        onClick: () => onNavigateToTab?.('maintenance')
      },
      {
        id: 'sup-loans',
        label: '应急在借与审批',
        value: `${borrowedEmergencyDevices.length + pendingApprovals.length}`,
        subText: overdueLoans.length > 0 ? `超期在借 ${overdueLoans.length} 台` : `待审批 ${pendingApprovals.length} 单`,
        tone: overdueLoans.length > 0 ? 'rose' : pendingApprovals.length > 0 ? 'amber' : 'default',
        onClick: () =>
          overdueLoans.length > 0 ? onNavigateToTab?.('emergency_reserve') : onNavigateToApprovals?.()
      }
    ];
  }, [
    roleArch,
    totalDevices,
    healthRate,
    scopedWorkOrders.length,
    pendingAcceptCount,
    faultDevices,
    borrowedEmergencyDevices.length,
    overdueLoans.length,
    pendingApprovals.length,
    handoverCompletedToday,
    lifeSupportDevices.length,
    upcomingPmAndCalibrations.length,
    urgentReconcileCount,
    totalDiffAmount,
    uninvoicedCount,
    frameworkBatches.length,
    stats.totalCount,
    devicePool,
    pendingDispatchCount,
    isDeptScoped,
    userDept,
    workOrdersTargetTab,
    onNavigateToLedger,
    onNavigateToTab,
    onNavigateToApprovals,
    onCompleteHandoverCheck
  ]);

  // ==================== Row 2: 8 大角色专属高频快捷入口（RBAC 白名单二次过滤） ====================
  const quickEntries: QuickEntryItem[] = useMemo(() => {
    const byRole: Record<RoleArchetype, QuickEntryItem[]> = {
      clinical_nurse: [
        {
          id: 'qn-ledger',
          label: '科室台账',
          icon: FileText,
          accentClass: 'text-emerald-600',
          tab: 'ledger',
          onClick: () => onNavigateToLedger('', isDeptScoped ? userDept : undefined)
        },
        { id: 'qn-insp', label: '扫码巡检', icon: QrCode, accentClass: 'text-blue-600', tab: 'mobile_inspection' },
        { id: 'qn-emg', label: '应急借调', icon: Boxes, accentClass: 'text-rose-600', tab: 'emergency_reserve' },
        { id: 'qn-rep', label: '报修跟踪', icon: Wrench, accentClass: 'text-amber-600', tab: 'repairs' },
        { id: 'qn-pm', label: '维保强检', icon: ShieldCheck, accentClass: 'text-indigo-600', tab: 'maintenance' }
      ],
      clinical_director: [
        {
          id: 'qd-app',
          label: '业务审批',
          icon: FileCheck2,
          accentClass: 'text-indigo-600',
          tab: 'approvals',
          onClick: () => onNavigateToApprovals?.()
        },
        {
          id: 'qd-ledger',
          label: '科室台账',
          icon: FileText,
          accentClass: 'text-emerald-600',
          tab: 'ledger',
          onClick: () => onNavigateToLedger('', isDeptScoped ? userDept : undefined)
        },
        { id: 'qd-ana', label: '效能分析', icon: PieChart, accentClass: 'text-blue-600', tab: 'analytics' },
        { id: 'qd-roi', label: '单机效益', icon: TrendingUp, accentClass: 'text-cyan-600', tab: 'roi' },
        { id: 'qd-rep', label: '报修跟踪', icon: Wrench, accentClass: 'text-amber-600', tab: 'repairs' }
      ],
      engineer: [
        { id: 'qe-disp', label: '派工调度', icon: Send, accentClass: 'text-blue-600', tab: 'dispatch' },
        { id: 'qe-part', label: '备品备件', icon: Package, accentClass: 'text-amber-600', tab: 'parts_inventory' },
        { id: 'qe-pm', label: '维保强检', icon: ShieldCheck, accentClass: 'text-emerald-600', tab: 'maintenance' },
        { id: 'qe-insp', label: '移动巡检', icon: QrCode, accentClass: 'text-indigo-600', tab: 'mobile_inspection' },
        { id: 'qe-emg', label: '应急调配', icon: Boxes, accentClass: 'text-rose-600', tab: 'emergency_reserve' }
      ],
      engineering_supervisor: [
        { id: 'qs-disp', label: '派工调度', icon: Send, accentClass: 'text-blue-600', tab: 'dispatch' },
        { id: 'qs-pm', label: '维保强检', icon: ShieldCheck, accentClass: 'text-emerald-600', tab: 'maintenance' },
        { id: 'qs-proj', label: '项目台账', icon: FileSpreadsheet, accentClass: 'text-indigo-600', tab: 'project_ledger' },
        { id: 'qs-reg', label: '监管档案', icon: Globe, accentClass: 'text-cyan-600', tab: 'regulatory_platforms' },
        { id: 'qs-emg', label: '应急调配', icon: Boxes, accentClass: 'text-rose-600', tab: 'emergency_reserve' }
      ],
      financial: [
        { id: 'qf-vend', label: '外协对账', icon: Handshake, accentClass: 'text-blue-600', tab: 'vendor_collaboration' },
        { id: 'qf-roi', label: '单机 ROI', icon: TrendingUp, accentClass: 'text-emerald-600', tab: 'roi' },
        { id: 'qf-drg', label: 'DRG 成本', icon: Calculator, accentClass: 'text-indigo-600', tab: 'drg_cost_audit' },
        {
          id: 'qf-app',
          label: '业务审批',
          icon: FileCheck2,
          accentClass: 'text-amber-600',
          tab: 'approvals',
          onClick: () => onNavigateToApprovals?.()
        },
        { id: 'qf-scrap', label: '报废处置', icon: Trash2, accentClass: 'text-rose-600', tab: 'scrap_workflow' }
      ],
      executive: [
        {
          id: 'qx-app',
          label: '院级审批',
          icon: FileCheck2,
          accentClass: 'text-indigo-600',
          tab: 'approvals',
          onClick: () => onNavigateToApprovals?.()
        },
        { id: 'qx-ana', label: '效能分析', icon: PieChart, accentClass: 'text-blue-600', tab: 'analytics' },
        { id: 'qx-roi', label: '单机效益', icon: TrendingUp, accentClass: 'text-emerald-600', tab: 'roi' },
        { id: 'qx-acc', label: '三甲质控', icon: Award, accentClass: 'text-amber-600', tab: 'accreditation_quality' },
        { id: 'qx-rep', label: '维修闭环', icon: Wrench, accentClass: 'text-rose-600', tab: 'repair_closed_loop' }
      ],
      vendor: [
        { id: 'qv-col', label: '外协协同', icon: Handshake, accentClass: 'text-blue-600', tab: 'vendor_collaboration' },
        { id: 'qv-rep', label: '报修跟踪', icon: Wrench, accentClass: 'text-rose-600', tab: 'repairs' },
        { id: 'qv-pm', label: '维保计划', icon: ShieldCheck, accentClass: 'text-emerald-600', tab: 'maintenance' },
        { id: 'qv-mob', label: '移动协同', icon: Smartphone, accentClass: 'text-indigo-600', tab: 'mobile_collaboration' },
        { id: 'qv-led', label: '设备台账', icon: FileText, accentClass: 'text-slate-600', tab: 'ledger' }
      ],
      admin: [
        { id: 'qa-disp', label: '派工调度', icon: Send, accentClass: 'text-blue-600', tab: 'dispatch' },
        {
          id: 'qa-led',
          label: '设备台账',
          icon: FileText,
          accentClass: 'text-emerald-600',
          tab: 'ledger',
          onClick: () => onNavigateToLedger()
        },
        { id: 'qa-reg', label: '监管档案', icon: Globe, accentClass: 'text-cyan-600', tab: 'regulatory_platforms' },
        {
          id: 'qa-app',
          label: '业务审批',
          icon: FileCheck2,
          accentClass: 'text-indigo-600',
          tab: 'approvals',
          onClick: () => onNavigateToApprovals?.()
        },
        { id: 'qa-ops', label: '系统运维', icon: Sliders, accentClass: 'text-slate-600', tab: 'system_ops' }
      ]
    };

    const candidates = byRole[roleArch] || byRole.admin;
    return candidates.filter(item => canAccessTab(currentUser, item.tab));
  }, [roleArch, currentUser, isDeptScoped, userDept, onNavigateToLedger, onNavigateToApprovals]);

  // ==================== Row 2 Right: 视觉态势图数据 ====================
  const healthChartData = useMemo(() => {
    const keyCategories = ['呼吸机', '除颤仪', '监护仪', '麻醉机', '血透机', '输液泵', 'CT', '超声'];
    const categoryBuckets = new Map<string, { total: number; ok: number }>();

    for (const dev of devicePool) {
      const label = keyCategories.find(k => dev.name.includes(k) || (dev.category || '').includes(k));
      if (!label) continue;
      const cur = categoryBuckets.get(label) || { total: 0, ok: 0 };
      cur.total += 1;
      if (dev.status === '正常运行') cur.ok += 1;
      categoryBuckets.set(label, cur);
    }

    const fromCategories = Array.from(categoryBuckets.entries())
      .map(([name, b]) => ({
        name,
        rate: b.total > 0 ? Math.round((b.ok / b.total) * 100) : 100,
        total: b.total,
        fault: b.total - b.ok
      }))
      .sort((a, b) => b.total - a.total)
      .slice(0, 5);

    if (fromCategories.length >= 3) {
      return fromCategories;
    }

    // 若按关键品类不足3项，则按主要科室统计完好率
    const deptBuckets = new Map<string, { total: number; ok: number }>();
    for (const dev of devicePool) {
      const dept = (dev.department || '其他科室').replace(/\(.*?\)/g, '');
      const cur = deptBuckets.get(dept) || { total: 0, ok: 0 };
      cur.total += 1;
      if (dev.status === '正常运行') cur.ok += 1;
      deptBuckets.set(dept, cur);
    }
    return Array.from(deptBuckets.entries())
      .map(([name, b]) => ({
        name: name.length > 6 ? `${name.slice(0, 6)}…` : name,
        rate: b.total > 0 ? Math.round((b.ok / b.total) * 100) : 100,
        total: b.total,
        fault: b.total - b.ok
      }))
      .sort((a, b) => b.total - a.total)
      .slice(0, 5);
  }, [devicePool]);

  const trendChartData = useMemo(() => {
    // 提取工单按日期聚合最近 6 个有记录的日期，或最近 7 天窗口
    const dateBuckets = new Map<string, { reported: number; closed: number }>();
    for (const wo of liveWorkOrders) {
      const dayKey = (wo.reportTime || '').slice(5, 10);
      if (!dayKey || dayKey.length !== 5) continue;
      const cur = dateBuckets.get(dayKey) || { reported: 0, closed: 0 };
      cur.reported += 1;
      if (wo.status === 'closed' || wo.status === 'repaired_pending_acceptance') {
        cur.closed += 1;
      }
      dateBuckets.set(dayKey, cur);
    }

    const sortedDays = Array.from(dateBuckets.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .slice(-7)
      .map(([day, val]) => ({ day, ...val }));

    if (sortedDays.length >= 2) {
      return sortedDays;
    }

    // 若数据日期过少，展示按工单阶段分布
    return [
      { day: '待派工', reported: liveWorkOrders.filter(o => o.status === 'pending_dispatch' || o.status === 'pre_dispatched').length, closed: 0 },
      { day: '维修中', reported: liveWorkOrders.filter(o => o.status === 'dispatched' || o.status === 'accepted' || o.status === 'arrived_inspecting' || o.status === 'waiting_parts').length, closed: 0 },
      { day: '待验收', reported: liveWorkOrders.filter(o => o.status === 'repaired_pending_acceptance').length, closed: 0 },
      { day: '已闭环', reported: 0, closed: liveWorkOrders.filter(o => o.status === 'closed').length }
    ];
  }, [liveWorkOrders]);

  const closedOrderCount = useMemo(
    () => liveWorkOrders.filter(o => o.status === 'closed').length,
    [liveWorkOrders]
  );

  // ==================== Row 2 Left: 重点待办行操作 ====================
  const topWorkOrders = useMemo(() => {
    const priorityRank = (o: EngineeringWorkOrder) => {
      if (o.priority === 'P1_CRITICAL') return 0;
      if (o.status === 'pending_dispatch') return 1;
      if (o.status === 'repaired_pending_acceptance') return 2;
      if (o.priority === 'P2_URGENT') return 3;
      return 4;
    };
    return [...scopedWorkOrders]
      .sort((a, b) => priorityRank(a) - priorityRank(b))
      .slice(0, 5);
  }, [scopedWorkOrders]);

  const topAlerts = useMemo(() => {
    type AlertItem = {
      id: string;
      title: string;
      meta: string;
      severity: 'rose' | 'amber';
      actionLabel: string;
      onAction: () => void;
    };

    const items: AlertItem[] = [];

    for (const entry of borrowedEmergencyDevices.slice(0, 3)) {
      items.push({
        id: `loan-${entry.device.id}`,
        title: entry.device.name,
        meta: `${entry.loan.borrowingDepartment || entry.device.department} · ${
          entry.isOverdue ? `已超期 ${entry.daysOverdue} 天` : `剩余 ${entry.daysRemaining} 天`
        }`,
        severity: entry.isOverdue ? 'rose' : 'amber',
        actionLabel: onReturnEquipment ? '归还' : '查看',
        onAction: () => {
          if (onReturnEquipment) {
            onReturnEquipment(entry.device);
          } else {
            onSelectDeviceDetail(entry.device);
          }
        }
      });
    }

    for (const dev of upcomingPmAndCalibrations) {
      if (items.length >= 5) break;
      items.push({
        id: `pm-${dev.id}`,
        title: dev.name,
        meta: `${dev.department} · 到期 ${dev.nextCalibrationDate || dev.nextMaintenanceDate || '近期'}`,
        severity: 'amber',
        actionLabel: '档案',
        onAction: () => onSelectDeviceDetail(dev)
      });
    }

    return items.slice(0, 5);
  }, [borrowedEmergencyDevices, upcomingPmAndCalibrations, onReturnEquipment, onSelectDeviceDetail]);

  const topApprovals = useMemo(() => pendingApprovals.slice(0, 5), [pendingApprovals]);

  const handleWorkOrderAction = (order: EngineeringWorkOrder) => {
    if ((order.status === 'pending_dispatch' || order.status === 'pre_dispatched') && allowDispatch && onDirectDispatch) {
      onDirectDispatch(order);
      return;
    }
    if (order.status === 'repaired_pending_acceptance') {
      onOpenClinicalAcceptance(order);
      return;
    }
    if (
      (order.status === 'dispatched' ||
        order.status === 'accepted' ||
        order.status === 'arrived_inspecting' ||
        order.status === 'waiting_parts') &&
      (roleArch === 'engineer' || roleArch === 'engineering_supervisor' || roleArch === 'admin')
    ) {
      onOpenFieldOperation(order);
      return;
    }
    onOpenRepairDetail({
      id: order.id,
      workOrderId: order.id,
      equipmentId: order.equipmentId,
      equipmentName: order.equipmentName,
      equipmentSn: order.equipmentSn,
      model: order.equipmentModel,
      department: order.department,
      location: order.location,
      faultDescription: order.faultDescription,
      reporterName: order.reporterName,
      reporterPhone: order.reporterPhone,
      timestamp: order.reportTime,
      status: WORK_ORDER_STATUS_LABEL[order.status] || order.status,
      technician: order.assignedEngineerName,
      urgency: order.priority === 'P1_CRITICAL' ? 'P1' : order.priority === 'P2_URGENT' ? 'P2' : 'P3',
      source: order.source,
      photoUrl: order.photoUrl
    });
  };

  const getWorkOrderActionLabel = (order: EngineeringWorkOrder): string => {
    if ((order.status === 'pending_dispatch' || order.status === 'pre_dispatched') && allowDispatch) {
      return '派工';
    }
    if (order.status === 'repaired_pending_acceptance') {
      return '验收';
    }
    if (
      (order.status === 'dispatched' ||
        order.status === 'accepted' ||
        order.status === 'arrived_inspecting' ||
        order.status === 'waiting_parts') &&
      (roleArch === 'engineer' || roleArch === 'engineering_supervisor' || roleArch === 'admin')
    ) {
      return '处置';
    }
    return '详情';
  };

  const handleListViewAll = () => {
    if (activeListTab === 'workorders') {
      onNavigateToTab?.(workOrdersTargetTab);
    } else if (activeListTab === 'alerts') {
      const alertTarget: ActiveTab =
        borrowedEmergencyDevices.length > 0 && canAccessTab(currentUser, 'emergency_reserve')
          ? 'emergency_reserve'
          : canAccessTab(currentUser, 'maintenance')
            ? 'maintenance'
            : 'ledger';
      onNavigateToTab?.(alertTarget);
    } else {
      onNavigateToApprovals?.();
    }
  };

  const alertTotalCount = borrowedEmergencyDevices.length + upcomingPmAndCalibrations.length;

  const chartGridColor = isDarkTheme ? 'rgba(255,255,255,0.08)' : 'rgba(0,0,0,0.06)';
  const chartTickMuted = isDarkTheme ? '#8E8E93' : '#86868B';
  const chartTickLabel = isDarkTheme ? '#C7C7CC' : '#515154';
  const chartCursorFill = isDarkTheme ? 'rgba(255,255,255,0.04)' : 'rgba(0,0,0,0.025)';
  const chartTooltipStyle: React.CSSProperties = {
    borderRadius: '10px',
    border: isDarkTheme ? '1px solid rgba(255,255,255,0.12)' : '1px solid rgba(0,0,0,0.08)',
    backgroundColor: isDarkTheme ? '#2C2C2E' : '#FFFFFF',
    color: isDarkTheme ? '#F5F5F7' : '#1D1D1F',
    fontSize: '12px',
    boxShadow: isDarkTheme ? '0 8px 24px rgba(0,0,0,0.45)' : '0 8px 24px rgba(0,0,0,0.08)'
  };

  return (
    <div className="flex flex-col gap-5">
      {/* ==================== Row 1: 4 张苹果极简核心指标卡 ==================== */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        {kpiCards.map(card => (
          <button
            key={card.id}
            type="button"
            onClick={card.onClick}
            className="group bg-[var(--app-surface)] rounded-2xl border border-[var(--app-border)] hover:border-[var(--app-border-strong)] shadow-[var(--app-shadow-card)] px-5 py-4.5 text-left transition-all duration-150 cursor-pointer flex flex-col justify-between gap-2.5"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-[0.78rem] font-medium text-[var(--app-text-muted)] truncate">{card.label}</span>
              <ArrowRight className="w-3.5 h-3.5 text-[var(--app-text-muted)] opacity-50 group-hover:opacity-100 group-hover:text-[var(--app-accent)] group-hover:translate-x-0.5 transition-all duration-150 shrink-0" />
            </div>
            <div className="flex items-baseline justify-between gap-2">
              <span className={`text-[1.9rem] leading-none font-semibold font-mono tabular-nums tracking-[-0.03em] ${getToneValueClass(card.tone)}`}>
                {card.value}
              </span>
              <span className="text-[0.76rem] font-mono tabular-nums text-[var(--app-text-muted)] truncate">
                {card.subText}
              </span>
            </div>
          </button>
        ))}
      </div>

      {/* ==================== Row 2: 岗位高频快捷入口条（严格按 RBAC 权限过滤） ==================== */}
      {quickEntries.length > 0 && (
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
          {quickEntries.map(entry => {
            const Icon = entry.icon;
            return (
              <button
                key={entry.id}
                type="button"
                onClick={() => {
                  if (entry.onClick) {
                    entry.onClick();
                  } else {
                    onNavigateToTab?.(entry.tab);
                  }
                }}
                className="group bg-[var(--app-surface)] rounded-xl border border-[var(--app-border)] hover:border-[var(--app-accent-border)] hover:bg-[var(--app-accent-soft)] shadow-[var(--app-shadow-card)] px-4 py-3 transition-all duration-150 flex items-center justify-between gap-2 cursor-pointer"
              >
                <span className="flex items-center gap-2.5 min-w-0">
                  <Icon className={`w-4 h-4 shrink-0 ${entry.accentClass}`} />
                  <span className="text-[0.82rem] font-medium text-[var(--app-text)] truncate whitespace-nowrap">
                    {entry.label}
                  </span>
                </span>
                <ArrowRight className="w-3.5 h-3.5 text-[var(--app-text-muted)] opacity-50 group-hover:opacity-100 group-hover:text-[var(--app-accent)] group-hover:translate-x-0.5 transition-all duration-150 shrink-0" />
              </button>
            );
          })}
        </div>
      )}

      {/* ==================== Row 3: 焦点双栏（左 7/12 重点待办 · 右 5/12 视觉态势图） ==================== */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
        {/* 左栏：重点待办（最多 5 行，零嵌套卡片） */}
        <section className="lg:col-span-7 bg-[var(--app-surface)] rounded-2xl border border-[var(--app-border)] shadow-[var(--app-shadow-card)] flex flex-col overflow-hidden">
          <div className="px-6 py-4 border-b border-[var(--app-border-subtle)] flex items-center justify-between gap-3 flex-wrap">
            <div className="flex items-center gap-3 min-w-0">
              <h2 className="text-[0.92rem] font-semibold tracking-[-0.015em] text-[var(--app-text)] whitespace-nowrap">重点待办</h2>
              <div className="inline-flex items-center bg-[var(--app-surface-subtle)] rounded-[9px] p-0.5 text-[0.76rem] border border-[var(--app-border-subtle)]">
                <button
                  type="button"
                  onClick={() => setActiveListTab('workorders')}
                  className={`px-2.5 py-1 rounded-[7px] font-medium transition-all duration-150 cursor-pointer whitespace-nowrap ${
                    activeListTab === 'workorders'
                      ? 'bg-[var(--app-surface)] text-[var(--app-text)] shadow-xs'
                      : 'text-[var(--app-text-muted)] hover:text-[var(--app-text)]'
                  }`}
                >
                  工单 <span className="font-mono tabular-nums ml-0.5">{scopedWorkOrders.length}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setActiveListTab('alerts')}
                  className={`px-2.5 py-1 rounded-[7px] font-medium transition-all duration-150 cursor-pointer whitespace-nowrap ${
                    activeListTab === 'alerts'
                      ? 'bg-[var(--app-surface)] text-[var(--app-text)] shadow-xs'
                      : 'text-[var(--app-text-muted)] hover:text-[var(--app-text)]'
                  }`}
                >
                  预警 <span className="font-mono tabular-nums ml-0.5">{alertTotalCount}</span>
                </button>
                {canSeeApprovals && (
                  <button
                    type="button"
                    onClick={() => setActiveListTab('approvals')}
                    className={`px-2.5 py-1 rounded-[7px] font-medium transition-all duration-150 cursor-pointer whitespace-nowrap ${
                      activeListTab === 'approvals'
                        ? 'bg-[var(--app-surface)] text-[var(--app-text)] shadow-xs'
                        : 'text-[var(--app-text-muted)] hover:text-[var(--app-text)]'
                    }`}
                  >
                    审批 <span className="font-mono tabular-nums ml-0.5">{pendingApprovals.length}</span>
                  </button>
                )}
              </div>
            </div>

            <button
              type="button"
              onClick={handleListViewAll}
              className="text-[0.78rem] font-medium text-[var(--app-text-muted)] hover:text-[var(--app-accent)] transition inline-flex items-center gap-1 cursor-pointer whitespace-nowrap shrink-0"
            >
              <span>全部</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="flex-1 divide-y divide-[var(--app-border-subtle)]">
            {activeListTab === 'workorders' && (
              <>
                {topWorkOrders.length === 0 ? (
                  <div className="py-14 flex flex-col items-center justify-center text-[var(--app-text-muted)] gap-2">
                    <CheckCircle2 className="w-6 h-6 text-emerald-500" />
                    <span className="text-xs">当前无待处理维修工单</span>
                  </div>
                ) : (
                  topWorkOrders.map(order => {
                    const isCritical = order.priority === 'P1_CRITICAL' || order.status === 'pending_dispatch';
                    const statusLabel = WORK_ORDER_STATUS_LABEL[order.status] || order.status;
                    return (
                      <div
                        key={order.id}
                        className="px-6 py-3.5 hover:bg-[var(--app-surface-hover)] transition-colors duration-150 flex items-center justify-between gap-3"
                      >
                        <div className="flex items-center gap-3 min-w-0 flex-1">
                          <span
                            className={`w-2 h-2 rounded-full shrink-0 ${
                              isCritical
                                ? 'bg-[#FF3B30]'
                                : order.status === 'repaired_pending_acceptance'
                                  ? 'bg-[#34C759]'
                                  : 'bg-[#FF9500]'
                            }`}
                          />
                          <div className="min-w-0 flex-1">
                            <div className="text-[0.86rem] font-medium text-[var(--app-text)] truncate">
                              {order.equipmentName}
                            </div>
                            <div className="text-[0.75rem] text-[var(--app-text-muted)] truncate mt-0.5 font-mono tabular-nums">
                              {order.department} · {statusLabel} · {formatShortTime(order.reportTime)}
                            </div>
                          </div>
                        </div>

                        <button
                          type="button"
                          onClick={() => handleWorkOrderAction(order)}
                          className="h-7.5 px-3 rounded-[8px] border border-[var(--app-border)] bg-[var(--app-surface)] hover:border-[var(--app-accent-border)] hover:text-[var(--app-accent)] hover:bg-[var(--app-accent-soft)] text-[0.76rem] font-medium text-[var(--app-text-secondary)] transition-all duration-150 cursor-pointer whitespace-nowrap shrink-0"
                        >
                          {getWorkOrderActionLabel(order)}
                        </button>
                      </div>
                    );
                  })
                )}
              </>
            )}

            {activeListTab === 'alerts' && (
              <>
                {topAlerts.length === 0 ? (
                  <div className="py-14 flex flex-col items-center justify-center text-[var(--app-text-muted)] gap-2">
                    <CheckCircle2 className="w-6 h-6 text-emerald-500" />
                    <span className="text-xs">暂无超期借用或临期强检预警</span>
                  </div>
                ) : (
                  topAlerts.map(item => (
                    <div
                      key={item.id}
                      className="px-6 py-3.5 hover:bg-[var(--app-surface-hover)] transition-colors duration-150 flex items-center justify-between gap-3"
                    >
                      <div className="flex items-center gap-3 min-w-0 flex-1">
                        <span
                          className={`w-2 h-2 rounded-full shrink-0 ${
                            item.severity === 'rose' ? 'bg-[#FF3B30]' : 'bg-[#FF9500]'
                          }`}
                        />
                        <div className="min-w-0 flex-1">
                          <div className="text-[0.86rem] font-medium text-[var(--app-text)] truncate">{item.title}</div>
                          <div className="text-[0.75rem] text-[var(--app-text-muted)] truncate mt-0.5 font-mono tabular-nums">
                            {item.meta}
                          </div>
                        </div>
                      </div>

                      <button
                        type="button"
                        onClick={item.onAction}
                        className="h-7.5 px-3 rounded-[8px] border border-[var(--app-border)] bg-[var(--app-surface)] hover:border-[var(--app-accent-border)] hover:text-[var(--app-accent)] hover:bg-[var(--app-accent-soft)] text-[0.76rem] font-medium text-[var(--app-text-secondary)] transition-all duration-150 cursor-pointer whitespace-nowrap shrink-0"
                      >
                        {item.actionLabel}
                      </button>
                    </div>
                  ))
                )}
              </>
            )}

            {activeListTab === 'approvals' && (
              <>
                {topApprovals.length === 0 ? (
                  <div className="py-14 flex flex-col items-center justify-center text-[var(--app-text-muted)] gap-2">
                    <ClipboardCheck className="w-6 h-6 text-emerald-500" />
                    <span className="text-xs">当前无待审批单据</span>
                  </div>
                ) : (
                  topApprovals.map((app: ApprovalApplication) => (
                    <div
                      key={app.id}
                      className="px-6 py-3.5 hover:bg-[var(--app-surface-hover)] transition-colors duration-150 flex items-center justify-between gap-3"
                    >
                      <div className="flex items-center gap-3 min-w-0 flex-1">
                        <span
                          className={`w-2 h-2 rounded-full shrink-0 ${
                            app.urgency === 'critical'
                              ? 'bg-[#FF3B30]'
                              : app.urgency === 'high'
                                ? 'bg-[#FF9500]'
                                : 'bg-[#0071E3]'
                          }`}
                        />
                        <div className="min-w-0 flex-1">
                          <div className="text-[0.86rem] font-medium text-[var(--app-text)] truncate">{app.title}</div>
                          <div className="text-[0.75rem] text-[var(--app-text-muted)] truncate mt-0.5 font-mono tabular-nums">
                            {app.applicantDepartment} · {APPROVAL_STATUS_LABEL[app.status] || app.currentApprovalNode} ·{' '}
                            {formatShortTime(app.createdAt)}
                          </div>
                        </div>
                      </div>

                      <button
                        type="button"
                        onClick={() => onNavigateToApprovals?.(app)}
                        className="h-7.5 px-3 rounded-[8px] border border-[var(--app-border)] bg-[var(--app-surface)] hover:border-[var(--app-accent-border)] hover:text-[var(--app-accent)] hover:bg-[var(--app-accent-soft)] text-[0.76rem] font-medium text-[var(--app-text-secondary)] transition-all duration-150 cursor-pointer whitespace-nowrap shrink-0"
                      >
                        审批
                      </button>
                    </div>
                  ))
                )}
              </>
            )}
          </div>
        </section>

        {/* 右栏：运行态势（纯视觉图表 + 3 个数字，零说明段落） */}
        <section className="lg:col-span-5 bg-[var(--app-surface)] rounded-2xl border border-[var(--app-border)] shadow-[var(--app-shadow-card)] flex flex-col overflow-hidden">
          <div className="px-6 py-4 border-b border-[var(--app-border-subtle)] flex items-center justify-between gap-3">
            <h2 className="text-[0.92rem] font-semibold tracking-[-0.015em] text-[var(--app-text)] whitespace-nowrap">运行态势</h2>
            <div className="inline-flex items-center bg-[var(--app-surface-subtle)] rounded-[9px] p-0.5 text-[0.76rem] border border-[var(--app-border-subtle)]">
              <button
                type="button"
                onClick={() => setActiveChartTab('health')}
                className={`px-2.5 py-1 rounded-[7px] font-medium transition-all duration-150 cursor-pointer whitespace-nowrap ${
                  activeChartTab === 'health'
                    ? 'bg-[var(--app-surface)] text-[var(--app-text)] shadow-xs'
                    : 'text-[var(--app-text-muted)] hover:text-[var(--app-text)]'
                }`}
              >
                完好率
              </button>
              <button
                type="button"
                onClick={() => setActiveChartTab('trend')}
                className={`px-2.5 py-1 rounded-[7px] font-medium transition-all duration-150 cursor-pointer whitespace-nowrap ${
                  activeChartTab === 'trend'
                    ? 'bg-[var(--app-surface)] text-[var(--app-text)] shadow-xs'
                    : 'text-[var(--app-text-muted)] hover:text-[var(--app-text)]'
                }`}
              >
                工单分布
              </button>
            </div>
          </div>

          <div className="p-5 flex-1 flex flex-col justify-between gap-4">
            {activeChartTab === 'health' ? (
              <>
                <div className="h-[200px] w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart
                      data={healthChartData}
                      layout="vertical"
                      margin={{ top: 4, right: 20, left: 4, bottom: 4 }}
                      barCategoryGap={10}
                    >
                      <CartesianGrid strokeDasharray="3 3" horizontal={false} stroke={chartGridColor} />
                      <XAxis
                        type="number"
                        domain={[0, 100]}
                        tickFormatter={v => `${v}%`}
                        tick={{ fontSize: 11, fill: chartTickMuted }}
                        axisLine={false}
                        tickLine={false}
                      />
                      <YAxis
                        type="category"
                        dataKey="name"
                        width={64}
                        tick={{ fontSize: 12, fill: chartTickLabel }}
                        axisLine={false}
                        tickLine={false}
                      />
                      <Tooltip
                        cursor={{ fill: chartCursorFill }}
                        formatter={(value: number, _name: string, props: any) => [
                          `${value}% (${props?.payload?.total ?? 0}台)`,
                          '完好率'
                        ]}
                        contentStyle={chartTooltipStyle}
                      />
                      <Bar dataKey="rate" radius={[0, 6, 6, 0]} barSize={15}>
                        {healthChartData.map((entry, idx) => (
                          <Cell
                            key={`cell-${idx}`}
                            fill={entry.rate >= 95 ? '#34C759' : entry.rate >= 85 ? '#FF9500' : '#FF3B30'}
                          />
                        ))}
                      </Bar>
                    </BarChart>
                  </ResponsiveContainer>
                </div>

                <div className="grid grid-cols-3 border-t border-[var(--app-border-subtle)] pt-3.5 text-center">
                  <div>
                    <div className="text-[0.72rem] text-[var(--app-text-muted)]">综合完好</div>
                    <div className="text-base font-semibold font-mono tabular-nums text-emerald-600 dark:text-emerald-400 mt-0.5">
                      {healthRate}%
                    </div>
                  </div>
                  <div className="border-x border-[var(--app-border-subtle)]">
                    <div className="text-[0.72rem] text-[var(--app-text-muted)]">在用正常</div>
                    <div className="text-base font-semibold font-mono tabular-nums text-[var(--app-text)] mt-0.5">
                      {normalDevices}
                    </div>
                  </div>
                  <div>
                    <div className="text-[0.72rem] text-[var(--app-text-muted)]">故障维修</div>
                    <div className={`text-base font-semibold font-mono tabular-nums mt-0.5 ${faultDevices > 0 ? 'text-[#D70015] dark:text-[#FF6961]' : 'text-[var(--app-text)]'}`}>
                      {faultDevices}
                    </div>
                  </div>
                </div>
              </>
            ) : (
              <>
                <div className="h-[200px] w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={trendChartData} margin={{ top: 8, right: 8, left: -20, bottom: 0 }}>
                      <CartesianGrid strokeDasharray="3 3" vertical={false} stroke={chartGridColor} />
                      <XAxis
                        dataKey="day"
                        tick={{ fontSize: 11, fill: chartTickLabel }}
                        axisLine={false}
                        tickLine={false}
                      />
                      <YAxis
                        allowDecimals={false}
                        tick={{ fontSize: 11, fill: chartTickMuted }}
                        axisLine={false}
                        tickLine={false}
                      />
                      <Tooltip
                        cursor={{ fill: chartCursorFill }}
                        contentStyle={chartTooltipStyle}
                      />
                      <Bar dataKey="reported" name="报修/活跃" fill={isDarkTheme ? '#2997FF' : '#0066CC'} radius={[4, 4, 0, 0]} barSize={15} />
                      <Bar dataKey="closed" name="已闭环" fill="#34C759" radius={[4, 4, 0, 0]} barSize={15} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>

                <div className="grid grid-cols-3 border-t border-[var(--app-border-subtle)] pt-3.5 text-center">
                  <div>
                    <div className="text-[0.72rem] text-[var(--app-text-muted)]">待派工</div>
                    <div className={`text-base font-semibold font-mono tabular-nums mt-0.5 ${pendingDispatchCount > 0 ? 'text-[#D70015] dark:text-[#FF6961]' : 'text-[var(--app-text)]'}`}>
                      {pendingDispatchCount}
                    </div>
                  </div>
                  <div className="border-x border-[var(--app-border-subtle)]">
                    <div className="text-[0.72rem] text-[var(--app-text-muted)]">活跃工单</div>
                    <div className="text-base font-semibold font-mono tabular-nums text-[var(--app-accent)] mt-0.5">
                      {scopedWorkOrders.length}
                    </div>
                  </div>
                  <div>
                    <div className="text-[0.72rem] text-[var(--app-text-muted)]">累计闭环</div>
                    <div className="text-base font-semibold font-mono tabular-nums text-emerald-600 dark:text-emerald-400 mt-0.5">
                      {closedOrderCount}
                    </div>
                  </div>
                </div>
              </>
            )}
          </div>
        </section>
      </div>
    </div>
  );
};
