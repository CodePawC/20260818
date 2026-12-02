import React, { useState, useMemo, useEffect, useRef } from 'react';
import {
  FileText,
  Wrench,
  Activity,
  PieChart,
  ShieldCheck,
  Building2,
  Scale,
  Boxes,
  FileCheck,
  Coins,
  QrCode,
  Send,
  Package,
  ShieldAlert,
  Database,
  GitMerge,
  BookOpen,
  GraduationCap,
  Palette,
  Sliders,
  ChevronDown,
  PanelLeftClose,
  PanelLeftOpen,
  Calculator,
  Smartphone,
  Award,
  Trash2,
  Radio,
  Network,
  BookMarked,
  FileSpreadsheet,
  Receipt,
  Wind,
  Layers,
  Gauge,
  Radiation,
  Droplets,
  CalendarClock,
  CalendarRange,
  MonitorSmartphone,
  LayoutList
} from 'lucide-react';
import { ActiveTab, AuthUser } from '../types';
import { canAccessTab, isHeadNurse, isDepartmentRestricted, getUserDepartment } from '../utils/authUtils';
import { MedTechLogo } from './MedTechLogo';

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
  onGoHome?: () => void;
}

interface NavItemConfig {
  key: ActiveTab;
  label: string;
  nurseLabel?: string;
  icon: React.ComponentType<{ className?: string; strokeWidth?: number }>;
  description: string;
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

  // 规范化业务模块体系（首页已抽离为顶置固定返回按键，菜单仅保留纯业务分组）
  const navGroups: NavGroupConfig[] = useMemo(() => [
    {
      id: 'assets',
      title: '资产与库房',
      items: [
        {
          key: 'ledger',
          label: '医疗器械台账',
          nurseLabel: '科室医械台账',
          icon: FileText,
          description: '国家药监22大类医疗器械全生命周期技术档案与合规动态'
        },
        {
          key: 'project_ledger',
          label: '设备项目台账',
          nurseLabel: '设备项目台账',
          icon: FileSpreadsheet,
          description: '443项立项报批、经办公司与发票查验全生命周期台账（指定人员权限）'
        },
        {
          key: 'contract_invoice',
          label: '合同发票管理',
          nurseLabel: '合同发票管理',
          icon: Receipt,
          description: '合同履约、全电发票查重核验与项目预批强绑定闭环'
        },
        {
          key: 'mobile_inspection',
          label: '移动巡检盘点',
          nurseLabel: '移动巡检盘点',
          icon: QrCode,
          description: '扫码核验、在位纠偏与即时盘点'
        },
        {
          key: 'emergency_reserve',
          label: '应急调配中心',
          nurseLabel: '急救调配中心',
          icon: Boxes,
          description: '急救生命支持机具全院应急借调共享'
        },
        {
          key: 'digital_twin_sandbox',
          label: '数字孪生沙盘',
          nurseLabel: '设备孪生沙盘',
          icon: Radio,
          description: '全院建筑空间设备运行态势与应急调度推演'
        },
        {
          key: 'parts_inventory',
          label: '备品备件库存',
          nurseLabel: '备品备件库存',
          icon: Package,
          description: '维修配件库存管理与出入库核销'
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
      id: 'special_regulatory',
      title: '专项与非医',
      items: [
        {
          key: 'non_medical_ledger',
          label: '非医设备台账',
          nurseLabel: '科室非医台账',
          icon: Layers,
          description: '无医疗器械注册证资产隔离台账（医用气水、冷链辅助、卫消证字感控等）'
        },
        {
          key: 'terminal_management',
          label: '电脑终端管理',
          nurseLabel: '科室终端管理',
          icon: MonitorSmartphone,
          description: '全院计算机、工作站及手持终端(PDA)台账，直连草料「电脑及终端」活码目录'
        },
        {
          key: 'laminar_health',
          label: '层流净化管理',
          nurseLabel: '手术层流管理',
          icon: Wind,
          description: '洁净手术间台账、初/中/高滤网更换存证与压差洁净度年度检测'
        },
        {
          key: 'special_equipment',
          label: '特种设备监管',
          nurseLabel: '特种设备监管',
          icon: Gauge,
          description: '承压灭菌器双轨联动、液氧罐/电梯/压力管道、安全阀与作业人员持证'
        },
        {
          key: 'hyperbaric_chamber',
          label: '医用氧舱维护',
          nurseLabel: '医用氧舱维护',
          icon: Droplets,
          description: '压缩空气水分/油气拍照实测与原始单据留存、自查报告巡检与年检必备资料库'
        },
        {
          key: 'radiation_safety',
          label: '射线场所监管',
          nurseLabel: '射线场所监管',
          icon: Radiation,
          description: 'II/III类射线装置双轨联动、放射机房屏蔽防护、双许可证与个人剂量'
        }
      ]
    },
    {
      id: 'operations',
      title: '运维与质控',
      items: [
        {
          key: 'repairs',
          label: '临床报修处置',
          nurseLabel: '科室报修跟踪',
          icon: Wrench,
          description: isNurse ? '科室报修跟踪、外协零修进度与复核验收签字' : '临床报修发起与维修闭环处置'
        },
        {
          key: 'form_records_center',
          label: '全院表单记录中心',
          nurseLabel: '科室表单记录中心',
          icon: LayoutList,
          description: '按日期与表单类型跨设备垂直汇总查询维修、维保、巡检、计量、借还及草料在线表单'
        },
        {
          key: 'repair_closed_loop',
          label: '维修闭环管理',
          nurseLabel: '科室维修闭环',
          icon: GitMerge,
          description: '麻醉手术科报修·现场核验·返厂审批闭环'
        },
        {
          key: 'dispatch',
          label: '智能派工调度',
          nurseLabel: '智能派工调度',
          icon: Send,
          description: '工单调度分配与响应时效管控'
        },
        {
          key: 'duty_roster',
          label: '值班排班管理',
          nurseLabel: '医工值班排班',
          icon: CalendarClock,
          description: '医工团队与个人排班矩阵、定期维保周期班次及派工实时联动'
        },
        {
          key: 'maintenance',
          label: '维保强检计划',
          nurseLabel: '科室维保计划',
          icon: ShieldCheck,
          description: '法定强检定标与预防性维护PM排程'
        },
        {
          key: 'adverse_events',
          label: '不良事件监测',
          nurseLabel: '不良事件监测',
          icon: ShieldAlert,
          description: '医疗器械不良事件警戒监测与报告'
        }
      ]
    },
    {
      id: 'workflow',
      title: '审批与协同',
      items: [
        {
          key: 'approvals',
          label: '业务审批中心',
          nurseLabel: '科室审批中心',
          icon: FileCheck,
          description: '采购论证、借调、调拨与报废流转审批'
        },
        {
          key: 'tracking',
          label: '设备变动轨迹',
          nurseLabel: '科室变动轨迹',
          icon: Activity,
          description: '在院设备位置迁徙与变动时间轴'
        },
        {
          key: 'partners',
          label: '往来合作单位',
          nurseLabel: '往来合作单位',
          icon: Building2,
          description: '原厂供应商、第三方维保与检测机构'
        },
        {
          key: 'vendor_collaboration',
          label: '外协维修协同',
          nurseLabel: '科室外协协同',
          icon: Scale,
          description: isNurse ? '本科室外协零修工单、换件查验与电子签字' : '供应商报价、多科室联合议价、发票与一案一档归档'
        },
        {
          key: 'mobile_collaboration',
          label: '移动协同推送',
          nurseLabel: '移动协同推送',
          icon: Smartphone,
          description: '企业微信·钉钉·移动PDA即时协同与卡片推送'
        }
      ]
    },
    {
      id: 'analytics',
      title: '决策与评审',
      items: [
        {
          key: 'analytics',
          label: '效能决策分析',
          nurseLabel: '科室效能分析',
          icon: PieChart,
          description: '设备完好率、故障率与维保达标分析'
        },
        {
          key: 'roi',
          label: '单机效益核算',
          nurseLabel: '单机效益核算',
          icon: Coins,
          description: '大型高价值设备单机保本点与ROI测算'
        },
        {
          key: 'drg_cost_audit',
          label: '医保专耗核算',
          nurseLabel: '科室专耗核算',
          icon: Calculator,
          description: '医保DRG病组设备折旧与专机专耗钩稽核算'
        },
        {
          key: 'accreditation_quality',
          label: '三甲国考质控',
          nurseLabel: '三甲国考质控',
          icon: Award,
          description: '第四篇医疗装备评审标准动态自评与国考指标'
        },
        {
          key: 'smart_management',
          label: '智慧管理评级',
          nurseLabel: '智慧管理评级',
          icon: Network,
          description: '国家卫健委智慧管理1-5级自评与HIS/PACS接口钩稽'
        }
      ]
    },
    {
      id: 'standards_system',
      title: '档案与系统',
      items: [
        {
          key: 'user_manual',
          label: '系统使用手册',
          nurseLabel: '科室操作指南',
          icon: BookMarked,
          description: '全流程操作指南、各岗位角色手册、常见问题与实操SOP'
        },
        {
          key: 'regulatory_platforms',
          label: '监管平台档案',
          nurseLabel: '监管平台档案',
          icon: ShieldCheck,
          description: '生态环境部、市监总局、卫健委等国家与省市监管平台账号密码、公文与经办记录'
        },
        {
          key: 'regulations',
          label: '医工规章制度',
          nurseLabel: '科室规章制度',
          icon: BookOpen,
          description: '全院医疗设备管理制度汇编与全文检索'
        },
        {
          key: 'master_data',
          label: '系统基础档案',
          nurseLabel: '基础档案数据',
          icon: Database,
          description: '院区、科室、空间位置与基础参数配置'
        },
        {
          key: 'project_concluding',
          label: '课题结项评审',
          nurseLabel: '课题结项报告',
          icon: GraduationCap,
          description: '日照市2026年社科专项课题结项万字报告与鉴定成果'
        },
        {
          key: 'system_ops',
          label: '系统运维中心',
          nurseLabel: '系统运维中心',
          icon: Sliders,
          description: '系统健康体检、业务闭环测试、AI大模型配置、数据库灾备管理与性能优化'
        },
        {
          key: 'caoliao_integration',
          label: '草料双向中枢',
          nurseLabel: '草料活码联动',
          icon: QrCode,
          description: '草料 OpenAPI V2 审批/工单/台账/巡检/借用双向写回、队列监控与活码映射'
        },
        {
          key: 'caoliao_webhook_logs',
          label: '草料报修日志',
          nurseLabel: '草料报修日志',
          icon: QrCode,
          description: '草料二维码API接口报修回调与关联审计日志'
        }
      ]
    },
    {
      id: 'system_settings',
      title: '系统设置',
      items: [
        {
          key: 'personal_settings',
          label: '个人偏好设置',
          nurseLabel: '个人偏好设置',
          icon: Palette,
          description: '系统字号、交互音效、护眼底色、排版密度与动效偏好'
        }
      ]
    }
  ], [
    isNurse,
    userDept
  ]);

  // 根据用户权限过滤
  const filteredGroups = useMemo(() => {
    return navGroups.map(group => {
      const authorizedItems = group.items.filter(item => canAccess(item.key));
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
                  title="科室主线日程 - 按日期汇聚排班PM、派工单、计量层流、特设射线、合同质保与晨会交办"
                >
                  <CalendarRange className="w-[17px] h-[17px]" strokeWidth={activeTab === 'department_timeline' ? 2 : 1.75} />
                </button>
                <div className="fixed left-[72px] ml-1 px-3 py-2 bg-[#1D1D1F]/95 backdrop-blur-md border border-white/10 rounded-[10px] shadow-xl text-left pointer-events-none opacity-0 group-hover:opacity-100 transition-opacity duration-150 z-50 min-w-44 whitespace-nowrap">
                  <div className="text-[0.8125rem] font-semibold text-white whitespace-nowrap">科室主线日程</div>
                  <div className="text-[0.75rem] text-white/65 mt-0.5 leading-snug whitespace-normal">
                    未来14天必做主线 · 国家法定假日与休班冲突预警
                  </div>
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
                title="科室主线日程 · 按日期汇聚排班PM、派工单、计量层流、特设射线、合同质保与晨会交办"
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
            const containsActive = group.items.some(it => it.key === activeTab);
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
                      const isActive = activeTab === item.key;
                      const Icon = item.icon;
                      const displayLabel = isNurse && item.nurseLabel ? item.nurseLabel : item.label;
                      const badge = getItemBadge(item.key);

                      return (
                        <div key={item.key} className="relative group flex justify-center">
                          <button
                            type="button"
                            onClick={() => setActiveTab(item.key)}
                            className={`w-9 h-9 rounded-[9px] flex items-center justify-center transition-all duration-150 cursor-pointer relative ${
                              isActive
                                ? 'bg-[var(--sidebar-active-bg)] text-[var(--sidebar-active-text)] shadow-[var(--sidebar-active-shadow)] ring-1 ring-[var(--sidebar-active-ring)]'
                                : 'text-[var(--sidebar-icon)] hover:text-[var(--sidebar-text-strong)] hover:bg-[var(--sidebar-hover)]'
                            }`}
                            title={`${displayLabel} - ${item.description}`}
                          >
                            <Icon className="w-[17px] h-[17px]" strokeWidth={isActive ? 2 : 1.75} />
                            {badge && (
                              <span className={`absolute top-1.5 right-1.5 w-1.5 h-1.5 rounded-full ${badge.dotColor}`} />
                            )}
                          </button>

                          {/* Apple 风格深色毛玻璃悬浮提示 */}
                          <div className="fixed left-[72px] ml-1 px-3 py-2 bg-[#1D1D1F]/95 backdrop-blur-md border border-white/10 rounded-[10px] shadow-xl text-left pointer-events-none opacity-0 group-hover:opacity-100 transition-opacity duration-150 z-50 min-w-44 whitespace-nowrap">
                            <div className="flex items-center justify-between gap-3">
                              <span className="text-[0.8125rem] font-semibold text-white whitespace-nowrap">{displayLabel}</span>
                              {badge && (
                                <span className="text-[0.75rem] font-medium text-white/80 tabular-nums">
                                  {badge.count}
                                </span>
                              )}
                            </div>
                            <div className="text-[0.75rem] text-white/65 mt-0.5 leading-snug whitespace-normal">
                              {item.description}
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
                      const isActive = activeTab === item.key;
                      const Icon = item.icon;
                      const displayLabel = isNurse && item.nurseLabel ? item.nurseLabel : item.label;
                      const badge = getItemBadge(item.key);

                      return (
                        <button
                          key={item.key}
                          type="button"
                          onClick={() => setActiveTab(item.key)}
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

      {/* 3. 底部极简纯图标收起/恢复切换栏（无文字、无框、直角贴合菜单底边） */}
      <div
        className={`relative z-10 h-11 border-t border-[var(--sidebar-divider)] bg-[var(--sidebar-bg)] rounded-none shrink-0 flex items-center transition-colors duration-200 ${
          isCollapsed ? 'justify-center px-0' : 'justify-end px-3'
        }`}
      >
        <button
          type="button"
          onClick={toggleSidebarCollapse}
          title={isCollapsed ? '展开菜单栏' : '收起菜单栏'}
          aria-label={isCollapsed ? '展开菜单栏' : '收起菜单栏'}
          aria-expanded={!isCollapsed}
          className="w-8 h-8 rounded-[8px] flex items-center justify-center text-[var(--sidebar-icon)] opacity-60 hover:opacity-100 hover:bg-[var(--sidebar-hover)] hover:text-[var(--sidebar-text-strong)] transition-all duration-150 cursor-pointer focus-visible:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--app-accent)]/35"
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
