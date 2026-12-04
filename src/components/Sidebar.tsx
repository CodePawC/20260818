import React, { useState, useMemo, useEffect, useRef } from 'react';
import {
  FileText,
  Wrench,
  PieChart,
  ShieldCheck,
  Building2,
  Scale,
  Boxes,
  FileCheck,
  QrCode,
  Package,
  ShieldAlert,
  Database,
  BookOpen,
  Sliders,
  ChevronDown,
  PanelLeftClose,
  PanelLeftOpen,
  Trash2,
  BookMarked,
  FileSpreadsheet,
  Receipt,
  Layers,
  Gauge,
  CalendarClock,
  CalendarRange,
  LayoutList,
  Wallet,
  Activity
} from 'lucide-react';
import { ActiveTab, AuthUser, StaffPersonMaster } from '../types';
import { canAccessTab, isHeadNurse, isDepartmentRestricted, getUserDepartment } from '../utils/authUtils';
import { MedTechLogo } from './MedTechLogo';
import { UserNavMenu } from './UserNavMenu';

export type { ActiveTab };

interface SidebarProps {
  activeTab: ActiveTab;
  setActiveTab: (tab: ActiveTab) => void;
  faultyCount: number;
  maintenanceCount: number;
  emergencyReserveCount?: number;
  pendingApprovalCount?: number;
  partnerCount?: number;
  departmentCount?: number;
  currentUser?: AuthUser;
  onLogout?: () => void;
  onSwitchUser?: (newUser: AuthUser) => void;
  masterStaff?: StaffPersonMaster[];
  onOpenPersonalSettings?: () => void;
  onGoHome?: () => void;
}

interface NavItemConfig {
  key: ActiveTab;
  label: string;
  nurseLabel?: string;
  icon: React.ComponentType<{ className?: string; strokeWidth?: number }>;
  description: string;
  /** 合并枢纽包含的子路由，命中时自动高亮该一级导航 */
  matchTabs?: ActiveTab[];
}

interface NavGroupConfig {
  id: string;
  title: string;
  items: NavItemConfig[];
}

export const Sidebar: React.FC<SidebarProps> = ({
  activeTab,
  setActiveTab,
  faultyCount,
  maintenanceCount,
  pendingApprovalCount = 0,
  currentUser,
  onLogout,
  onSwitchUser,
  masterStaff = [],
  onOpenPersonalSettings,
  onGoHome
}) => {
  const isNurse = isHeadNurse(currentUser) || isDepartmentRestricted(currentUser);
  const userDept = getUserDepartment(currentUser);
  const handleGoHome = () => {
    if (onGoHome) {
      onGoHome();
    } else {
      setActiveTab('dashboard');
    }
  };

  // 侧边栏收起/展开状态 (持久化存储；窄屏默认收起以腾出主内容宽度)
  const [isCollapsed, setIsCollapsed] = useState<boolean>(() => {
    try {
      const saved = localStorage.getItem('med_sidebar_collapsed');
      if (saved === 'true') return true;
      if (saved === 'false') return false;
      return typeof window !== 'undefined' && window.innerWidth < 1024;
    } catch {
      return false;
    }
  });

  // 监听窗口宽度变化：仅当从宽屏跨越到窄屏时自动收起，不覆盖用户手动展开
  const prevWidthRef = useRef<number>(typeof window !== 'undefined' ? window.innerWidth : 1280);
  useEffect(() => {
    const handleResize = () => {
      const currentWidth = window.innerWidth;
      if (prevWidthRef.current >= 1024 && currentWidth < 1024) {
        setIsCollapsed(true);
      }
      prevWidthRef.current = currentWidth;
    };
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  const toggleSidebarCollapse = () => {
    const next = !isCollapsed;
    setIsCollapsed(next);
    try {
      localStorage.setItem('med_sidebar_collapsed', String(next));
    } catch {}
    window.dispatchEvent(
      new CustomEvent('medtech:sidebar-collapse-sync', {
        detail: { collapsed: next, source: 'sidebar' }
      })
    );
  };

  // 监听个性化设置页面的侧边栏收起/展开同步事件
  useEffect(() => {
    const onCollapseSync = (ev: Event) => {
      const detail = (ev as CustomEvent<{ collapsed?: boolean; source?: string }>).detail;
      if (detail?.source === 'sidebar') return;
      if (typeof detail?.collapsed === 'boolean') {
        setIsCollapsed(detail.collapsed);
      }
    };
    window.addEventListener('medtech:sidebar-collapse-sync', onCollapseSync);
    return () => window.removeEventListener('medtech:sidebar-collapse-sync', onCollapseSync);
  }, []);

  // 折叠分组状态管理 (支持各业务模块独立折叠，持久化存储)
  const [collapsedGroupIds, setCollapsedGroupIds] = useState<Record<string, boolean>>(() => {
    try {
      const stored = localStorage.getItem('med_sidebar_collapsed_groups');
      return stored ? JSON.parse(stored) : {};
    } catch {
      return {};
    }
  });

  const toggleGroupCollapse = (groupId: string) => {
    setCollapsedGroupIds(prev => {
      const updated = { ...prev, [groupId]: !prev[groupId] };
      try {
        localStorage.setItem('med_sidebar_collapsed_groups', JSON.stringify(updated));
      } catch {}
      return updated;
    });
  };

  // 待办/预警数字提示（Apple 风格无胶囊纯数字排版）
  const getItemBadge = (key: ActiveTab) => {
    if (key === 'repairs' && faultyCount > 0) {
      return { count: faultyCount, textColor: 'text-[#D70015]', dotColor: 'bg-[#FF3B30]' };
    }
    if (key === 'maintenance' && maintenanceCount > 0) {
      return { count: maintenanceCount, textColor: 'text-[#B25000]', dotColor: 'bg-[#FF9500]' };
    }
    if (key === 'approvals' && pendingApprovalCount > 0) {
      return { count: pendingApprovalCount, textColor: 'text-[#0066CC]', dotColor: 'bg-[#0071E3]' };
    }
    return null;
  };

  const canAccess = (tab: ActiveTab) => {
    if (!currentUser) return true;
    return canAccessTab(currentUser, tab);
  };

  // 精简收敛后的 5 大业务主线导航（合并重复入口：维修4合1、专项安全4合1、非医终端2合1、决策评审6合1、草料2合1）
  const navGroups: NavGroupConfig[] = useMemo(() => [
    {
      id: 'assets',
      title: '资产与采购',
      items: [
        {
          key: 'ledger',
          label: '医疗器械台账',
          nurseLabel: '科室医械台账',
          icon: FileText,
          description: '医疗器械全生命周期技术档案、生命周期轨迹与合规状态',
          matchTabs: ['ledger', 'tracking']
        },
        {
          key: 'non_medical_ledger',
          label: '非医与终端台账',
          nurseLabel: '科室非医与终端',
          icon: Layers,
          description: '无注册证非医资产隔离台账 + 电脑工作站与手持PDA活码管理',
          matchTabs: ['non_medical_ledger', 'terminal_management']
        },
        {
          key: 'budget_management',
          label: '年度预算与更新闭环',
          nurseLabel: '年度预算与更新',
          icon: Wallet,
          description: '年度设备购置/维保/计量预算池、十环闭环态势与报废高耗更新需求回流'
        },
        {
          key: 'project_ledger',
          label: '设备项目台账',
          nurseLabel: '设备项目台账',
          icon: FileSpreadsheet,
          description: '立项报批、经办公司与发票查验全生命周期台账'
        },
        {
          key: 'contract_invoice',
          label: '合同发票管理',
          nurseLabel: '合同发票管理',
          icon: Receipt,
          description: '合同履约、全电发票查重核验与项目预批强绑定闭环'
        },
        {
          key: 'emergency_reserve',
          label: '应急调配中心',
          nurseLabel: '急救调配中心',
          icon: Boxes,
          description: '急救生命支持机具全院应急借调与归还共享'
        },
        {
          key: 'parts_inventory',
          label: '备品备件库存',
          nurseLabel: '备品备件库存',
          icon: Package,
          description: '维修配件库存台账、工单领料扣减与出入库核销'
        },
        {
          key: 'scrap_workflow',
          label: '设备报废处置',
          nurseLabel: '设备报废申请',
          icon: Trash2,
          description: '国有资产报废技术鉴定、多方联签与环保处置'
        }
      ]
    },
    {
      id: 'operations',
      title: '维修与质控',
      items: [
        {
          key: 'usage_training',
          label: '使用运行与培训授权',
          nurseLabel: '使用登记与培训',
          icon: Activity,
          description: '临床开机自检与运行实绩登记、新机四步转固门禁及操作员持证台账'
        },
        {
          key: 'repairs',
          label: '报修与工单中心',
          nurseLabel: '科室报修与验收',
          icon: Wrench,
          description: isNurse
            ? '临床报修发起、维修进度追踪、现场核验与完工签字验收'
            : '统一报修接单、智能派工调度、现场核验与返厂维修唯一主线',
          matchTabs: ['repairs', 'dispatch', 'repair_closed_loop', 'factory_repair_workflow']
        },
        {
          key: 'vendor_collaboration',
          label: '外协维修协同',
          nurseLabel: '科室外协验收',
          icon: Scale,
          description: isNurse
            ? '本科室外协零修工单、换件查验与电子签字'
            : '供应商报价、多科室联合议价、发票与一案一档归档'
        },
        {
          key: 'maintenance',
          label: '维保强检计划',
          nurseLabel: '科室维保计划',
          icon: ShieldCheck,
          description: '法定计量强检定标与预防性维护 (PM) 排程'
        },
        {
          key: 'duty_roster',
          label: '值班排班管理',
          nurseLabel: '医工值班排班',
          icon: CalendarClock,
          description: '医工团队排班矩阵、定期维保周期班次及派工实时联动'
        },
        {
          key: 'special_equipment',
          label: '特种与专项监管',
          nurseLabel: '特种与专项监管',
          icon: Gauge,
          description: '特种设备定检、手术室层流净化、射线场所防护与医用氧舱维护统一监管',
          matchTabs: ['special_equipment', 'laminar_health', 'radiation_safety', 'hyperbaric_chamber']
        },
        {
          key: 'adverse_events',
          label: '不良事件监测',
          nurseLabel: '不良事件监测',
          icon: ShieldAlert,
          description: '医疗器械不良事件警戒监测与直报'
        }
      ]
    },
    {
      id: 'workflow',
      title: '巡检与协同',
      items: [
        {
          key: 'mobile_inspection',
          label: '移动巡检盘点',
          nurseLabel: '移动巡检盘点',
          icon: QrCode,
          description: '扫码核验、在位纠偏与即时盘点'
        },
        {
          key: 'approvals',
          label: '业务审批中心',
          nurseLabel: '科室审批中心',
          icon: FileCheck,
          description: '采购论证、借调、调拨与报废流转审批'
        },
        {
          key: 'form_records_center',
          label: '全院表单记录中心',
          nurseLabel: '科室表单记录',
          icon: LayoutList,
          description: '按日期与表单类型跨设备汇总查询维修、维保、巡检、计量与草料记录'
        },
        {
          key: 'partners',
          label: '往来合作单位',
          nurseLabel: '往来合作单位',
          icon: Building2,
          description: '原厂供应商、第三方维保与法定计量检测机构档案'
        }
      ]
    },
    {
      id: 'analytics',
      title: '决策与制度',
      items: [
        {
          key: 'analytics',
          label: '决策与评审中心',
          nurseLabel: '科室效能与效益',
          icon: PieChart,
          description: '设备效能分析、单机ROI、DRG专耗核算、三甲质控与智慧管理评级汇总',
          matchTabs: [
            'analytics',
            'roi',
            'drg_cost_audit',
            'accreditation_quality',
            'smart_management',
            'project_concluding'
          ]
        },
        {
          key: 'regulations',
          label: '医工规章制度',
          nurseLabel: '科室规章制度',
          icon: BookOpen,
          description: '全院医疗设备管理制度汇编、操作SOP与应急预案'
        },
        {
          key: 'regulatory_platforms',
          label: '监管平台档案',
          nurseLabel: '监管平台档案',
          icon: ShieldCheck,
          description: '国家与省市监管平台经办记录与合规公文档案'
        }
      ]
    },
    {
      id: 'standards_system',
      title: '系统与集成',
      items: [
        {
          key: 'master_data',
          label: '系统基础档案',
          nurseLabel: '基础档案数据',
          icon: Database,
          description: '院区、楼宇、科室、空间位置与人员工程师主数据'
        },
        {
          key: 'caoliao_integration',
          label: '草料双向中枢',
          nurseLabel: '草料活码联动',
          icon: QrCode,
          description: '草料 OpenAPI V2 双向写回、报修回调日志、队列监控与活码映射',
          matchTabs: ['caoliao_integration', 'caoliao_sync_settings', 'caoliao_webhook_logs']
        },
        {
          key: 'system_ops',
          label: '系统运维中心',
          nurseLabel: '系统运维中心',
          icon: Sliders,
          description: '系统健康体检、AI配置、数据库灾备与版本更新管理',
          matchTabs: ['system_ops', 'ai_config', 'database_backup', 'system_update']
        },
        {
          key: 'user_manual',
          label: '系统使用手册',
          nurseLabel: '科室操作指南',
          icon: BookMarked,
          description: '各岗位角色操作指南、常见问题与实操SOP'
        }
      ]
    }
  ], [
    isNurse,
    userDept
  ]);

  const isNavItemActive = (item: NavItemConfig) => {
    if (item.matchTabs && item.matchTabs.length > 0) {
      return item.matchTabs.includes(activeTab);
    }
    return activeTab === item.key;
  };

  // 根据用户权限过滤（若命中合并枢纽内任一子权限即开放该入口）
  const filteredGroups = useMemo(() => {
    return navGroups.map(group => {
      const authorizedItems = group.items.filter(item => {
        if (canAccess(item.key)) return true;
        if (item.matchTabs && item.matchTabs.some(sub => canAccess(sub))) return true;
        return false;
      });
      return { ...group, items: authorizedItems };
    }).filter(group => group.items.length > 0);
  }, [navGroups, currentUser]);

  return (
    <aside
      className={`group/sidebar flex-none bg-[var(--sidebar-bg)] text-[var(--sidebar-text)] border-r border-[var(--sidebar-border)] rounded-none flex flex-col h-full shrink-0 select-none z-20 transition-[width,background-color,border-color] duration-200 ease-out relative print:hidden ${
        isCollapsed ? 'w-[64px]' : 'w-[232px] xl:w-[252px]'
      }`}
      aria-label="系统主导航菜单"
    >
      {/* 1. 56px 国际化极简英文品牌栏（与顶栏精确对齐） */}
      <div className="h-14 flex items-center px-3.5 border-b border-[var(--sidebar-divider)] bg-[var(--sidebar-bg)] shrink-0 select-none rounded-none transition-colors duration-200">
        <button
          type="button"
          onClick={handleGoHome}
          className="flex items-center min-w-0 cursor-pointer group/brand text-left w-full focus:outline-none"
          title="MEDTECH OS"
          aria-label="MEDTECH OS"
        >
          {isCollapsed ? (
            <div className="mx-auto flex items-center justify-center transition-transform duration-200 group-hover/brand:scale-[1.04]">
              <MedTechLogo size="md" variant="icon" />
            </div>
          ) : (
            <div className="flex items-center gap-2.5 min-w-0 w-full">
              <div className="shrink-0 transition-transform duration-200 group-hover/brand:scale-[1.04]">
                <MedTechLogo size="md" variant="icon" />
              </div>
              <div className="min-w-0 flex-1 flex items-baseline gap-1 whitespace-nowrap">
                <span className="font-semibold tracking-[-0.035em] text-[var(--sidebar-brand-text)] text-[1.1875rem] leading-[1.2]">
                  MEDTECH
                </span>
                <span className="font-light tracking-[0.03em] text-[var(--app-accent)] text-[1.1875rem] leading-[1.2]">
                  OS
                </span>
              </div>
            </div>
          )}
        </button>
      </div>

      {/* 2. 分组导航列表（Apple 极简留白层次：无彩框、无胶囊、细线分隔、精准字重与对比度） */}
      <nav className="flex-1 min-h-0 overflow-y-auto px-3 pt-3 pb-5 sidebar-subtle-scrollbar select-none rounded-none">
        {/* 置顶独立一级菜单：科室主线日程 */}
        {canAccess('department_timeline') && (
          isCollapsed ? (
            <div className="pb-2.5 mb-1 border-b border-[var(--sidebar-divider)] flex flex-col items-center">
              <div className="relative group flex justify-center">
                <button
                  type="button"
                  onClick={() => setActiveTab('department_timeline')}
                  className={`w-9 h-9 rounded-[9px] flex items-center justify-center transition-all duration-150 cursor-pointer relative ${
                    activeTab === 'department_timeline'
                      ? 'bg-[var(--sidebar-active-bg)] text-[var(--sidebar-active-text)] shadow-[var(--sidebar-active-shadow)] ring-1 ring-[var(--sidebar-active-ring)]'
                      : 'text-[var(--sidebar-icon)] hover:text-[var(--sidebar-text-strong)] hover:bg-[var(--sidebar-hover)]'
                  }`}
                  title="科室主线日程"
                >
                  <CalendarRange className="w-[17px] h-[17px]" strokeWidth={activeTab === 'department_timeline' ? 2 : 1.75} />
                </button>
                <div className="fixed left-[72px] ml-1 px-2.5 py-1.5 bg-[#1D1D1F]/95 backdrop-blur-md border border-white/10 rounded-[8px] shadow-xl text-left pointer-events-none opacity-0 group-hover:opacity-100 transition-opacity duration-150 z-50 whitespace-nowrap">
                  <div className="text-[0.8125rem] font-medium text-white whitespace-nowrap">科室主线日程</div>
                </div>
              </div>
            </div>
          ) : (
            <div className="pb-3 mb-3 border-b border-[var(--sidebar-divider)]">
              <button
                type="button"
                onClick={() => setActiveTab('department_timeline')}
                className={`group w-full min-h-[38px] py-[7px] flex items-center px-2.5 rounded-[8px] text-left text-[0.875rem] tracking-[-0.008em] transition-all duration-150 cursor-pointer relative focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--app-accent)]/40 ${
                  activeTab === 'department_timeline'
                    ? 'bg-[var(--sidebar-active-bg)] text-[var(--sidebar-active-text)] font-semibold shadow-[var(--sidebar-active-shadow)] ring-1 ring-[var(--sidebar-active-ring)]'
                    : 'text-[var(--sidebar-text-strong)] font-semibold hover:bg-[var(--sidebar-hover)]'
                }`}
                title="科室主线日程"
              >
                <div className="flex items-center gap-2.5 min-w-0 flex-1">
                  <div className="w-4 h-4 flex items-center justify-center shrink-0">
                    <CalendarRange
                      className={`w-[15px] h-[15px] transition-colors duration-150 ${
                        activeTab === 'department_timeline'
                          ? 'text-[var(--sidebar-active-icon)]'
                          : 'text-[var(--app-accent)]'
                      }`}
                      strokeWidth={activeTab === 'department_timeline' ? 2.1 : 1.85}
                    />
                  </div>
                  <span className="min-w-0 flex-1 overflow-hidden text-ellipsis whitespace-nowrap select-none leading-[1.45]">
                    科室主线日程
                  </span>
                </div>
              </button>
            </div>
          )
        )}

        {filteredGroups.length === 0 ? (
          <div className="py-8 text-center text-[0.8125rem] text-[var(--sidebar-text-muted)] px-3">
            暂无可访问的功能模块
          </div>
        ) : (
          filteredGroups.map((group, groupIndex) => {
            const containsActive = group.items.some(it => isNavItemActive(it));
            const isGroupCollapsed = Boolean(collapsedGroupIds[group.id]);

            // 紧凑图标模式 (Rail mode)
            if (isCollapsed) {
              return (
                <div
                  key={group.id}
                  className={`py-2.5 flex flex-col items-center ${
                    groupIndex > 0 ? 'border-t border-[var(--sidebar-divider)]' : ''
                  }`}
                >
                  <div className="space-y-1 w-full flex flex-col items-center">
                    {group.items.map(item => {
                      const isActive = isNavItemActive(item);
                      const Icon = item.icon;
                      const displayLabel = isNurse && item.nurseLabel ? item.nurseLabel : item.label;
                      const badge = getItemBadge(item.key);
                      const targetTab = canAccess(item.key)
                        ? item.key
                        : item.matchTabs?.find(sub => canAccess(sub)) || item.key;

                      return (
                        <div key={item.key} className="relative group flex justify-center">
                          <button
                            type="button"
                            onClick={() => setActiveTab(targetTab)}
                            className={`w-9 h-9 rounded-[9px] flex items-center justify-center transition-all duration-150 cursor-pointer relative ${
                              isActive
                                ? 'bg-[var(--sidebar-active-bg)] text-[var(--sidebar-active-text)] shadow-[var(--sidebar-active-shadow)] ring-1 ring-[var(--sidebar-active-ring)]'
                                : 'text-[var(--sidebar-icon)] hover:text-[var(--sidebar-text-strong)] hover:bg-[var(--sidebar-hover)]'
                            }`}
                            title={displayLabel}
                          >
                            <Icon className="w-[17px] h-[17px]" strokeWidth={isActive ? 2 : 1.75} />
                            {badge && (
                              <span className={`absolute top-1.5 right-1.5 w-1.5 h-1.5 rounded-full ${badge.dotColor}`} />
                            )}
                          </button>

                          {/* 悬浮提示 */}
                          <div className="fixed left-[72px] ml-1 px-2.5 py-1.5 bg-[#1D1D1F]/95 backdrop-blur-md border border-white/10 rounded-[8px] shadow-xl text-left pointer-events-none opacity-0 group-hover:opacity-100 transition-opacity duration-150 z-50 whitespace-nowrap">
                            <div className="flex items-center justify-between gap-2.5">
                              <span className="text-[0.8125rem] font-medium text-white whitespace-nowrap">{displayLabel}</span>
                              {badge && (
                                <span className="text-[0.75rem] font-medium text-white/80 tabular-nums">
                                  {badge.count}
                                </span>
                              )}
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              );
            }

            // 完整 Apple 极简导航模式
            return (
              <div
                key={group.id}
                className={groupIndex > 0 ? 'mt-3.5 pt-3.5 border-t border-[var(--sidebar-divider)]' : ''}
              >
                {/* 静谧分类标题行（无色块、无数字胶囊、纯排版层次） */}
                <button
                  type="button"
                  onClick={() => toggleGroupCollapse(group.id)}
                  className="w-full px-2.5 pb-1.5 flex items-center justify-between text-left cursor-pointer select-none group/hdr focus:outline-none"
                >
                  <span className={`text-[0.75rem] font-semibold tracking-[0.02em] leading-[1.4] transition-colors duration-150 ${
                    containsActive && isGroupCollapsed
                      ? 'text-[var(--sidebar-active-text)]'
                      : 'text-[var(--sidebar-text-muted)] group-hover/hdr:text-[var(--sidebar-text-strong)]'
                  }`}>
                    {group.title}
                  </span>
                  <ChevronDown
                    className={`w-3.5 h-3.5 text-[var(--sidebar-text-muted)] opacity-75 group-hover/hdr:text-[var(--sidebar-text-strong)] group-hover/hdr:opacity-100 transition-transform duration-200 ${
                      isGroupCollapsed ? '-rotate-90' : 'rotate-0'
                    }`}
                    strokeWidth={1.75}
                  />
                </button>

                {/* 分组内菜单项列表 */}
                {!isGroupCollapsed && (
                  <div className="space-y-[2px]">
                    {group.items.map(item => {
                      const isActive = isNavItemActive(item);
                      const Icon = item.icon;
                      const displayLabel = isNurse && item.nurseLabel ? item.nurseLabel : item.label;
                      const badge = getItemBadge(item.key);
                      const targetTab = canAccess(item.key)
                        ? item.key
                        : item.matchTabs?.find(sub => canAccess(sub)) || item.key;

                      return (
                        <button
                          key={item.key}
                          type="button"
                          onClick={() => setActiveTab(targetTab)}
                          className={`group w-full min-h-[36px] py-[7px] flex items-center px-2.5 rounded-[8px] text-left text-[0.875rem] tracking-[-0.008em] transition-all duration-150 cursor-pointer relative focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--app-accent)]/40 ${
                            isActive
                              ? 'bg-[var(--sidebar-active-bg)] text-[var(--sidebar-active-text)] font-semibold shadow-[var(--sidebar-active-shadow)] ring-1 ring-[var(--sidebar-active-ring)]'
                              : 'text-[var(--sidebar-text)] font-medium hover:bg-[var(--sidebar-hover)] hover:text-[var(--sidebar-text-strong)]'
                          }`}
                          title={`${displayLabel} · ${item.description}`}
                        >
                          <div className="flex items-center gap-2.5 min-w-0 flex-1">
                            <div className="w-4 h-4 flex items-center justify-center shrink-0">
                              <Icon
                                className={`w-[15px] h-[15px] transition-colors duration-150 ${
                                  isActive
                                    ? 'text-[var(--sidebar-active-icon)]'
                                    : 'text-[var(--sidebar-icon)] group-hover:text-[var(--sidebar-text-strong)]'
                                }`}
                                strokeWidth={isActive ? 2 : 1.75}
                              />
                            </div>
                            <span className="min-w-0 flex-1 overflow-hidden text-ellipsis whitespace-nowrap select-none leading-[1.45]">
                              {displayLabel}
                            </span>
                            {badge && (
                              <span
                                className={`ml-2 shrink-0 text-[0.75rem] font-semibold tabular-nums leading-[1.35] ${
                                  isActive ? 'text-[var(--sidebar-active-text)]' : badge.textColor
                                }`}
                              >
                                {badge.count}
                              </span>
                            )}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })
        )}
      </nav>

      {/* 3. 底部用户信息与菜单收起控制区（生产环境标准侧栏底部账号位） */}
      <div
        className={`relative z-20 border-t border-[var(--sidebar-divider)] bg-[var(--sidebar-bg)] rounded-none shrink-0 transition-colors duration-200 ${
          isCollapsed
            ? 'py-2.5 px-0 flex flex-col items-center gap-2'
            : 'px-2.5 py-2 flex items-center gap-1.5'
        }`}
      >
        {currentUser && onLogout && onSwitchUser && (
          <UserNavMenu
            currentUser={currentUser}
            onLogout={onLogout}
            onSwitchUser={onSwitchUser}
            masterStaff={masterStaff}
            placement="sidebar-bottom"
            collapsed={isCollapsed}
            onOpenPersonalSettings={
              onOpenPersonalSettings && canAccess('personal_settings')
                ? onOpenPersonalSettings
                : undefined
            }
          />
        )}

        <button
          type="button"
          onClick={toggleSidebarCollapse}
          title={isCollapsed ? '展开菜单栏' : '收起菜单栏'}
          aria-label={isCollapsed ? '展开菜单栏' : '收起菜单栏'}
          aria-expanded={!isCollapsed}
          className="w-8 h-8 rounded-[8px] shrink-0 flex items-center justify-center text-[var(--sidebar-icon)] opacity-65 hover:opacity-100 hover:bg-[var(--sidebar-hover)] hover:text-[var(--sidebar-text-strong)] transition-all duration-150 cursor-pointer focus-visible:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--app-accent)]/35"
        >
          {isCollapsed ? (
            <PanelLeftOpen className="w-[16px] h-[16px]" strokeWidth={1.75} />
          ) : (
            <PanelLeftClose className="w-[16px] h-[16px]" strokeWidth={1.75} />
          )}
        </button>
      </div>
    </aside>
  );
};
