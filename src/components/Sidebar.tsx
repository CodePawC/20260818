import React, { useState, useMemo, useEffect, useRef, useCallback } from 'react';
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
  Activity,
  GraduationCap,
  Radiation,
  LayoutDashboard,
  Search,
  Star,
  X,
  Landmark,
  ScanLine,
  PackagePlus,
  Printer
} from 'lucide-react';
import { ActiveTab, AuthUser, StaffPersonMaster } from '../types';
import { canAccessTab, isHeadNurse, isDepartmentRestricted, getUserDepartment } from '../utils/authUtils';
import { resolveRoleArchetype } from '../utils/rbacPolicy';
import { MedTechLogo } from './MedTechLogo';
import { UserNavMenu } from './UserNavMenu';
import { SidebarCommandPalette, CommandPaletteNavEntry } from './SidebarCommandPalette';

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
  mobileOpen?: boolean;
  onCloseMobile?: () => void;
}

interface NavItemConfig {
  key: ActiveTab;
  label: string;
  nurseLabel?: string;
  icon: React.ComponentType<{ className?: string; strokeWidth?: number }>;
  description: string;
  keywords?: string[];
  /** 合并枢纽包含的子路由，命中时自动高亮该一级导航 */
  matchTabs?: ActiveTab[];
}

interface NavGroupConfig {
  id: string;
  title: string;
  defaultCollapsed?: boolean;
  items: NavItemConfig[];
}

const DEFAULT_COLLAPSED_GROUPS: Record<string, boolean> = {
  standards_system: true
};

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
  onGoHome,
  mobileOpen = false,
  onCloseMobile
}) => {
  const isNurse = isHeadNurse(currentUser) || isDepartmentRestricted(currentUser);
  const userDept = getUserDepartment(currentUser);
  const roleArchetype = resolveRoleArchetype(currentUser);
  const userPrefKey = currentUser?.employeeNo || currentUser?.id || 'default';

  const navScrollRef = useRef<HTMLElement>(null);

  const [isCommandOpen, setIsCommandOpen] = useState(false);
  const [inlineQuery, setInlineQuery] = useState('');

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
      if (currentWidth >= 768 && mobileOpen) {
        onCloseMobile?.();
      }
      prevWidthRef.current = currentWidth;
    };
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, [mobileOpen, onCloseMobile]);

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

  // 全局 Cmd/Ctrl + K 呼出菜单快捷搜索
  useEffect(() => {
    const onGlobalKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setIsCommandOpen(prev => !prev);
      } else if (e.key === 'Escape' && mobileOpen) {
        onCloseMobile?.();
      }
    };
    window.addEventListener('keydown', onGlobalKey);
    return () => window.removeEventListener('keydown', onGlobalKey);
  }, [mobileOpen, onCloseMobile]);

  // 折叠分组状态管理（默认折叠低频“系统与集成”组，减少主菜单视觉噪音）
  const [collapsedGroupIds, setCollapsedGroupIds] = useState<Record<string, boolean>>(() => {
    try {
      const stored = localStorage.getItem('med_sidebar_collapsed_groups_v2');
      if (stored) return JSON.parse(stored);
      return { ...DEFAULT_COLLAPSED_GROUPS };
    } catch {
      return { ...DEFAULT_COLLAPSED_GROUPS };
    }
  });

  const toggleGroupCollapse = (groupId: string) => {
    setCollapsedGroupIds(prev => {
      const updated = { ...prev, [groupId]: !prev[groupId] };
      try {
        localStorage.setItem('med_sidebar_collapsed_groups_v2', JSON.stringify(updated));
      } catch {}
      return updated;
    });
  };

  // 按账号持久化常用收藏菜单项
  const [pinnedTabs, setPinnedTabs] = useState<ActiveTab[]>(() => {
    try {
      const raw = localStorage.getItem(`med_sidebar_pinned_${userPrefKey}`);
      return raw ? JSON.parse(raw) : [];
    } catch {
      return [];
    }
  });

  // 按账号记录最近访问菜单（最多保留 5 项，供快捷搜索置顶）
  const [recentTabs, setRecentTabs] = useState<ActiveTab[]>(() => {
    try {
      const raw = localStorage.getItem(`med_sidebar_recent_${userPrefKey}`);
      return raw ? JSON.parse(raw) : [];
    } catch {
      return [];
    }
  });

  // 切换登录账号时同步读取该用户的收藏与最近访问
  useEffect(() => {
    try {
      const rawPin = localStorage.getItem(`med_sidebar_pinned_${userPrefKey}`);
      setPinnedTabs(rawPin ? JSON.parse(rawPin) : []);
      const rawRecent = localStorage.getItem(`med_sidebar_recent_${userPrefKey}`);
      setRecentTabs(rawRecent ? JSON.parse(rawRecent) : []);
    } catch {
      setPinnedTabs([]);
      setRecentTabs([]);
    }
  }, [userPrefKey]);

  const togglePinTab = useCallback(
    (tab: ActiveTab) => {
      setPinnedTabs(prev => {
        const next = prev.includes(tab)
          ? prev.filter(t => t !== tab)
          : [tab, ...prev].slice(0, 6);
        try {
          localStorage.setItem(`med_sidebar_pinned_${userPrefKey}`, JSON.stringify(next));
        } catch {}
        return next;
      });
    },
    [userPrefKey]
  );

  // 记录最近访问路径
  useEffect(() => {
    if (!activeTab || activeTab === 'personal_settings') return;
    setRecentTabs(prev => {
      const normalized = activeTab === 'welcome' ? 'dashboard' : activeTab;
      const next = [normalized, ...prev.filter(t => t !== normalized)].slice(0, 5);
      try {
        localStorage.setItem(`med_sidebar_recent_${userPrefKey}`, JSON.stringify(next));
      } catch {}
      return next;
    });
  }, [activeTab, userPrefKey]);

  const handleNavigate = useCallback(
    (tab: ActiveTab) => {
      if (tab === 'dashboard' && onGoHome) {
        onGoHome();
      } else {
        setActiveTab(tab);
      }
      onCloseMobile?.();
    },
    [onGoHome, setActiveTab, onCloseMobile]
  );

  const handleGoHome = () => {
    handleNavigate('dashboard');
  };

  // 待办/预警数字提示（无胶囊纯等宽数字排版）
  const getItemBadge = useCallback(
    (key: ActiveTab) => {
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
    },
    [faultyCount, maintenanceCount, pendingApprovalCount]
  );

  const canAccess = useCallback(
    (tab: ActiveTab) => {
      if (!currentUser) return true;
      return canAccessTab(currentUser, tab);
    },
    [currentUser]
  );

  const dashboardLabel = useMemo(() => {
    if (isNurse && userDept) return '科室总览';
    const byRole: Record<string, string> = {
      engineering_supervisor: '运维总览',
      engineer: '维保总览',
      financial: '资产总览',
      executive: '院级总览',
      vendor: '服务总览',
      admin: '装备总览'
    };
    return byRole[roleArchetype] || '装备总览';
  }, [isNurse, userDept, roleArchetype]);

  // 精炼重构后的 6 大职责清晰主线分组（分组名与全部菜单项统一 4 字对齐）
  const navGroups: NavGroupConfig[] = useMemo(
    () => [
      {
        id: 'assets',
        title: '资产采购',
        items: [
          {
            key: 'ledger',
            label: '医械台账',
            nurseLabel: '科室台账',
            icon: FileText,
            description: '医疗器械全生命周期技术档案、生命周期轨迹与合规状态',
            keywords: ['医疗器械', '设备', '台账', '资产', '档案', '注册证', '轨迹'],
            matchTabs: ['ledger', 'tracking']
          },
          {
            key: 'equipment_intake',
            label: '设备入库',
            nurseLabel: '设备入库',
            icon: PackagePlus,
            description: '统一资产入库引擎：支持医疗器械、非医设备与电脑/PDA终端的单台建档、同型号批量连扫及生码',
            keywords: ['新增设备', '设备入库', '批量入库', '建档', '入库登记', '扫码枪', '同型号批量', '非医入库', '终端入库']
          },
          {
            key: 'print_center',
            label: '自定打印',
            nurseLabel: '自定打印',
            icon: Printer,
            description: '自由自定义标牌与贴纸打印中心：不依赖台账自由制签、批量连号、Excel 粘贴、故障/货位/线缆预设及永久模板维护',
            keywords: ['自定义打印', '自定打印', '标牌打印', '打印中心', '贴纸', '批量连号', '货位标签', '线缆标签', '二维码', '精臣', '模板管理']
          },
          {
            key: 'fixed_asset_ledger',
            label: '固定资产',
            nurseLabel: '固定资产',
            icon: Landmark,
            description: '财务固定资产卡片导入、1:1/1:N成套拆分/N:1追加智能匹配、原值分摊与联合对账平账',
            keywords: ['固定资产', '财务账', '对账', '平账', '卡片', '有账无物', '有物无账', '成套拆分', '光学视管']
          },
          {
            key: 'non_medical_ledger',
            label: '非医终端',
            nurseLabel: '非医终端',
            icon: Layers,
            description: '无注册证非医资产隔离台账与电脑工作站、手持PDA活码管理',
            keywords: ['电脑', 'PDA', '终端', '工作站', '冷链', '非医', '台账'],
            matchTabs: ['non_medical_ledger', 'terminal_management']
          },
          {
            key: 'budget_management',
            label: '预算更新',
            nurseLabel: '科室预算',
            icon: Wallet,
            description: '年度设备购置/维保/计量预算池、十环闭环态势与报废高耗更新需求回流',
            keywords: ['年度预算', '预算', '采买', '更新', '立项', '资金']
          },
          {
            key: 'project_ledger',
            label: '项目台账',
            nurseLabel: '项目台账',
            icon: FileSpreadsheet,
            description: '立项报批、经办公司与发票查验全生命周期台账',
            keywords: ['设备项目', '项目', '采购', '招标', '经办', '预批单']
          },
          {
            key: 'contract_invoice',
            label: '合同发票',
            nurseLabel: '合同发票',
            icon: Receipt,
            description: '合同履约、全电发票查重核验与项目预批强绑定闭环',
            keywords: ['合同', '发票', '结算', '核销', 'PDF']
          },
          {
            key: 'scrap_workflow',
            label: '报废处置',
            nurseLabel: '报废申请',
            icon: Trash2,
            description: '国有资产报废技术鉴定、多方联签与环保处置',
            keywords: ['设备报废', '报废', '鉴定', '处置', '核销']
          }
        ]
      },
      {
        id: 'maintenance_ops',
        title: '运维保障',
        items: [
          {
            key: 'repairs',
            label: '报修工单',
            nurseLabel: '科室报修',
            icon: Wrench,
            description: isNurse
              ? '临床报修发起、维修进度追踪、现场核验与完工签字验收'
              : '统一报修接单、智能派工调度、现场核验与返厂维修唯一主线',
            keywords: ['报修', '维修', '工单', '派工', '返厂', '故障', '抢修'],
            matchTabs: ['repairs', 'dispatch', 'repair_closed_loop', 'factory_repair_workflow']
          },
          {
            key: 'vendor_collaboration',
            label: '外协维修',
            nurseLabel: '外协验收',
            icon: Scale,
            description: isNurse
              ? '本科室外协零修工单、换件查验与电子签字'
              : '供应商报价、多科室联合议价、发票与一案一档归档',
            keywords: ['外协', '协同', '第三方', '报价', '议价', '配件', '换件']
          },
          {
            key: 'maintenance',
            label: '维保强检',
            nurseLabel: '科室维保',
            icon: ShieldCheck,
            description: '法定计量强检定标与预防性维护 (PM) 排程',
            keywords: ['PM', '保养', '维保', '计量', '强检', '检定', '校准']
          },
          {
            key: 'emergency_reserve',
            label: '应急调配',
            nurseLabel: '急救调配',
            icon: Boxes,
            description: '急救生命支持机具全院应急借调与归还共享',
            keywords: ['急救', '应急', '借调', '呼吸机', '监护仪', '应急库']
          },
          {
            key: 'parts_inventory',
            label: '备件库存',
            nurseLabel: '备件库存',
            icon: Package,
            description: '维修配件库存台账、工单领料扣减与出入库核销',
            keywords: ['备品备件', '配件', '备件', '仓库', '领料', '耗材', '库存']
          },
          {
            key: 'duty_roster',
            label: '值班排班',
            nurseLabel: '值班排班',
            icon: CalendarClock,
            description: '医工团队排班矩阵、定期维保周期班次及派工实时联动',
            keywords: ['值班', '排班', '班次', '通讯录']
          }
        ]
      },
      {
        id: 'clinical_safety',
        title: '使用安全',
        items: [
          {
            key: 'usage_training',
            label: '设备利用',
            nurseLabel: '科室利用',
            icon: Activity,
            description: '每科一页展示设备利用率、完好率与开机实绩，含使用流水登记与新机转固门禁',
            keywords: ['使用情况', '使用', '利用率', '完好率', '开机', '负荷']
          },
          {
            key: 'training_center',
            label: '培训持证',
            nurseLabel: '科室培训',
            icon: GraduationCap,
            description: '独立管理年度培训、使用前培训、新入职准入、高风险持证考核与复训台账',
            keywords: ['培训', '考核', '持证', '上岗', '复训', '年度培训', '使用前培训']
          },
          {
            key: 'radiation_safety',
            label: '辐射安全',
            nurseLabel:
              isHeadNurse(currentUser) || (currentUser?.role || '').includes('主任')
                ? '科室辐射'
                : '辐射档案',
            icon: Radiation,
            description: '放射工作人员职业健康档案、新进人员入职审批、90天个人剂量计换发、场所与检测机构资料',
            keywords: ['辐射', '放射', '剂量计', '职业健康', '体检', '机房', '铅衣', '防护', '检测报告']
          },
          {
            key: 'special_equipment',
            label: '特种监管',
            nurseLabel: '特种监管',
            icon: Gauge,
            description: '特种设备定检、手术室层流净化与医用氧舱维护统一监管',
            keywords: ['特种设备', '专项监管', '灭菌器', '压力容器', '电梯', '层流', '氧舱', '高压氧'],
            matchTabs: ['special_equipment', 'laminar_health', 'hyperbaric_chamber']
          },
          {
            key: 'adverse_events',
            label: '不良事件',
            nurseLabel: '不良事件',
            icon: ShieldAlert,
            description: '医疗器械不良事件警戒监测与直报',
            keywords: ['不良事件', '监测', 'MDR', '上报', '警戒', '召回']
          }
        ]
      },
      {
        id: 'workflow',
        title: '协同档案',
        items: [
          {
            key: 'approvals',
            label: '业务审批',
            nurseLabel: '科室审批',
            icon: FileCheck,
            description: '采购论证、借调、调拨与报废流转审批',
            keywords: ['审批', '审批中心', '待办', '签字', '论证', '调拨']
          },
          {
            key: 'mobile_inspection',
            label: '移动巡检',
            nurseLabel: '移动巡检',
            icon: QrCode,
            description: '扫码核验、在位纠偏与即时盘点',
            keywords: ['巡检', '盘点', '扫码', '在位', '核验']
          },
          {
            key: 'form_records_center',
            label: '表单中心',
            nurseLabel: '科室表单',
            icon: LayoutList,
            description: '按日期与表单类型跨设备汇总查询维修、维保、巡检、计量与草料记录',
            keywords: ['全院表单', '表单', '记录', '汇总', '日志', '单据']
          },
          {
            key: 'visual_recognition',
            label: '视觉识物',
            nurseLabel: '视觉识物',
            icon: ScanLine,
            description: '光学视管与小器械以图识物、房间全景视觉盘点、新设备铭牌与外观快速绑定建档',
            keywords: ['视觉识物', '以图识物', '图片识别', '光学视管', '全景盘点', '铭牌建档', '拍照识别', '参考图库']
          },
          {
            key: 'partners',
            label: '往来单位',
            nurseLabel: '往来单位',
            icon: Building2,
            description: '原厂供应商、第三方维保与法定计量/辐射检测机构档案',
            keywords: ['往来合作单位', '往来单位', '供应商', '厂商', '服务商', '检测机构', '计量院']
          }
        ]
      },
      {
        id: 'analytics',
        title: '决策制度',
        items: [
          {
            key: 'analytics',
            label: '决策评审',
            nurseLabel: '科室效益',
            icon: PieChart,
            description: '设备效能分析、单机ROI、DRG专耗核算、三甲质控与智慧管理评级汇总',
            keywords: ['分析', 'ROI', '效益', 'DRG', '三甲', '质控', '评级', '课题'],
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
            label: '规章制度',
            nurseLabel: '科室制度',
            icon: BookOpen,
            description: '全院医疗设备管理制度汇编、操作SOP与应急预案',
            keywords: ['医工规章制度', '制度', '规章', 'SOP', '预案', '规范']
          },
          {
            key: 'regulatory_platforms',
            label: '监管档案',
            nurseLabel: '监管档案',
            icon: ShieldCheck,
            description: '国家与省市监管平台经办记录与合规公文档案',
            keywords: ['监管平台', '生态环境', '卫健委', '药监局', '公文']
          }
        ]
      },
      {
        id: 'standards_system',
        title: '系统集成',
        defaultCollapsed: true,
        items: [
          {
            key: 'master_data',
            label: '基础档案',
            nurseLabel: '基础档案',
            icon: Database,
            description: '院区、楼宇、科室、空间位置与人员工程师主数据',
            keywords: ['系统基础档案', '主数据', '院区', '科室', '人员', '工程师']
          },
          {
            key: 'caoliao_integration',
            label: '草料中枢',
            nurseLabel: '草料联动',
            icon: QrCode,
            description: '草料 OpenAPI V2 双向写回、报修回调日志、队列监控与活码映射',
            keywords: ['草料', '二维码', '活码', '同步', '回调'],
            matchTabs: ['caoliao_integration', 'caoliao_sync_settings', 'caoliao_webhook_logs']
          },
          {
            key: 'system_ops',
            label: '系统运维',
            nurseLabel: '系统运维',
            icon: Sliders,
            description: '系统健康体检、AI配置、数据库灾备与版本更新管理',
            keywords: ['运维', '备份', 'AI', '体检', '配置', '数据库'],
            matchTabs: ['system_ops', 'ai_config', 'database_backup', 'system_update']
          },
          {
            key: 'user_manual',
            label: '使用手册',
            nurseLabel: '操作指南',
            icon: BookMarked,
            description: '各岗位角色操作指南、常见问题与实操SOP',
            keywords: ['手册', '帮助', '指南', '说明', 'FAQ']
          }
        ]
      }
    ],
    [isNurse, currentUser]
  );

  const isNavItemActive = useCallback(
    (item: NavItemConfig) => {
      if (item.matchTabs && item.matchTabs.length > 0) {
        return item.matchTabs.includes(activeTab);
      }
      return activeTab === item.key;
    },
    [activeTab]
  );

  // 根据用户权限过滤
  const filteredGroups = useMemo(() => {
    return navGroups
      .map(group => {
        const authorizedItems = group.items.filter(item => {
          if (canAccess(item.key)) return true;
          if (item.matchTabs && item.matchTabs.some(sub => canAccess(sub))) return true;
          return false;
        });
        return { ...group, items: authorizedItems };
      })
      .filter(group => group.items.length > 0);
  }, [navGroups, canAccess]);

  // 当 activeTab 命中某个被折叠的分组时，自动展开该分组并滚动当前激活项到可视区
  useEffect(() => {
    const matchedGroup = filteredGroups.find(g => g.items.some(it => isNavItemActive(it)));
    if (matchedGroup && collapsedGroupIds[matchedGroup.id]) {
      setCollapsedGroupIds(prev => {
        const updated = { ...prev, [matchedGroup.id]: false };
        try {
          localStorage.setItem('med_sidebar_collapsed_groups_v2', JSON.stringify(updated));
        } catch {}
        return updated;
      });
    }
    const timer = window.setTimeout(() => {
      const activeEl = navScrollRef.current?.querySelector<HTMLElement>('[aria-current="page"]');
      activeEl?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    }, 60);
    return () => window.clearTimeout(timer);
  }, [activeTab, filteredGroups, isNavItemActive]);

  // 汇总全部可访问扁平条目（供侧栏过滤、收藏映射、⌘K 快捷跳转共用）
  const flatAccessibleEntries = useMemo<CommandPaletteNavEntry[]>(() => {
    const list: CommandPaletteNavEntry[] = [];
    if (canAccess('dashboard')) {
      list.push({
        key: 'dashboard',
        targetTab: 'dashboard',
        label: dashboardLabel,
        groupTitle: '常用入口',
        description: '返回主工作台总览、实时待办与核心运行指标',
        keywords: ['首页', '主页', '工作台', '总览', '概览'],
        icon: LayoutDashboard
      });
    }
    if (canAccess('department_timeline')) {
      list.push({
        key: 'department_timeline',
        targetTab: 'department_timeline',
        label: '主线日程',
        groupTitle: '常用入口',
        description: '全业务日期主线、未来14天必做红线与节假休班冲突前置预警',
        keywords: ['科室主线日程', '日程', '日历', '主线', '计划', '提醒'],
        icon: CalendarRange
      });
    }
    for (const group of filteredGroups) {
      for (const item of group.items) {
        const displayLabel = isNurse && item.nurseLabel ? item.nurseLabel : item.label;
        const targetTab = canAccess(item.key)
          ? item.key
          : item.matchTabs?.find(sub => canAccess(sub)) || item.key;
        const badge = getItemBadge(item.key);
        list.push({
          key: item.key,
          targetTab,
          label: displayLabel,
          groupTitle: group.title,
          description: item.description,
          keywords: item.keywords,
          icon: item.icon,
          badgeCount: badge?.count,
          badgeTextColor: badge?.textColor
        });
      }
    }
    return list;
  }, [canAccess, dashboardLabel, filteredGroups, isNurse, getItemBadge]);

  // 常用收藏解析（仅保留当前角色有权限访问的项）
  const pinnedEntries = useMemo(() => {
    const entryMap = new Map(flatAccessibleEntries.map(e => [e.key, e]));
    return pinnedTabs
      .map(tab => entryMap.get(tab))
      .filter((e): e is CommandPaletteNavEntry => Boolean(e));
  }, [pinnedTabs, flatAccessibleEntries]);

  // 侧栏内联搜索过滤结果
  const inlineFilteredEntries = useMemo(() => {
    const q = inlineQuery.trim().toLowerCase();
    if (!q) return null;
    return flatAccessibleEntries.filter(entry => {
      const haystack = [
        entry.label,
        entry.groupTitle,
        entry.description,
        ...(entry.keywords || [])
      ]
        .join(' ')
        .toLowerCase();
      return q.split(/\s+/).every(token => haystack.includes(token));
    });
  }, [inlineQuery, flatAccessibleEntries]);

  const isDashboardActive = activeTab === 'dashboard' || activeTab === 'welcome';
  const effectiveCollapsed = isCollapsed && !mobileOpen;

  const sidebarContent = (
    <aside
      className={`group/sidebar flex-none bg-[var(--sidebar-bg)] text-[var(--sidebar-text)] border-r border-[var(--sidebar-border)] rounded-none flex flex-col h-full shrink-0 select-none z-20 transition-[width,background-color,border-color] duration-200 ease-out relative print:hidden ${
        effectiveCollapsed ? 'w-[64px]' : 'w-[244px] xl:w-[256px]'
      }`}
      aria-label="系统主导航菜单"
    >
      {/* 1. 56px 品牌栏 */}
      <div className="h-14 flex items-center justify-between px-3.5 border-b border-[var(--sidebar-divider)] bg-[var(--sidebar-bg)] shrink-0 select-none rounded-none transition-colors duration-200">
        <button
          type="button"
          onClick={handleGoHome}
          className="flex items-center min-w-0 cursor-pointer group/brand text-left flex-1 focus:outline-none"
          title="MEDTECH OS · 返回总览"
          aria-label="MEDTECH OS 返回总览"
        >
          {effectiveCollapsed ? (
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

        {mobileOpen && onCloseMobile && (
          <button
            type="button"
            onClick={onCloseMobile}
            className="md:hidden w-8 h-8 rounded-[8px] flex items-center justify-center text-[var(--sidebar-icon)] hover:text-[var(--sidebar-text-strong)] hover:bg-[var(--sidebar-hover)] cursor-pointer shrink-0"
            aria-label="关闭主菜单"
          >
            <X className="w-4 h-4" />
          </button>
        )}
      </div>

      {/* 2. 快速过滤 / ⌘K 菜单检索栏 */}
      {effectiveCollapsed ? (
        <div className="px-2 pt-2.5 pb-1.5 flex justify-center border-b border-[var(--sidebar-divider)]">
          <button
            type="button"
            onClick={() => setIsCommandOpen(true)}
            className="w-9 h-9 rounded-[9px] flex items-center justify-center text-[var(--sidebar-icon)] hover:text-[var(--sidebar-text-strong)] hover:bg-[var(--sidebar-hover)] transition-colors duration-150 cursor-pointer"
            title="快速搜索菜单 (Ctrl+K)"
            aria-label="快速搜索菜单"
          >
            <Search className="w-[16px] h-[16px]" strokeWidth={1.8} />
          </button>
        </div>
      ) : (
        <div className="px-3 pt-2.5 pb-2 border-b border-[var(--sidebar-divider)] shrink-0">
          <div className="flex items-center gap-2 h-8.5 px-2.5 rounded-[8px] bg-[var(--sidebar-hover)] border border-transparent focus-within:border-[var(--app-accent)]/40 focus-within:bg-[var(--sidebar-active-bg)] transition-colors duration-150">
            <Search
              className="w-3.5 h-3.5 text-[var(--sidebar-text-muted)] shrink-0"
              strokeWidth={1.85}
            />
            <input
              type="text"
              value={inlineQuery}
              onChange={e => setInlineQuery(e.target.value)}
              onKeyDown={e => {
                if (e.key === 'Escape') {
                  setInlineQuery('');
                } else if (e.key === 'Enter' && inlineFilteredEntries && inlineFilteredEntries.length > 0) {
                  handleNavigate(inlineFilteredEntries[0].targetTab);
                  setInlineQuery('');
                }
              }}
              placeholder="筛选菜单..."
              aria-label="筛选主菜单"
              className="flex-1 min-w-0 bg-transparent text-[0.8125rem] text-[var(--sidebar-text-strong)] placeholder:text-[var(--sidebar-text-muted)] focus:outline-none"
            />
            {inlineQuery ? (
              <button
                type="button"
                onClick={() => setInlineQuery('')}
                className="text-[var(--sidebar-text-muted)] hover:text-[var(--sidebar-text-strong)] cursor-pointer shrink-0"
                aria-label="清空筛选"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setIsCommandOpen(true)}
                className="text-[0.6875rem] font-mono text-[var(--sidebar-text-muted)] hover:text-[var(--sidebar-text-strong)] cursor-pointer whitespace-nowrap shrink-0"
                title="打开全局快捷跳转 (Ctrl+K / ⌘K)"
              >
                ⌘K
              </button>
            )}
          </div>
        </div>
      )}

      {/* 3. 主导航滚动列表 */}
      <nav
        ref={navScrollRef}
        className="flex-1 min-h-0 overflow-y-auto px-3 pt-2.5 pb-5 sidebar-subtle-scrollbar select-none rounded-none"
      >
        {/* 3A. 内联筛选结果视图 */}
        {!effectiveCollapsed && inlineFilteredEntries !== null ? (
          <div className="space-y-1">
            <div className="px-2 pb-1 text-[0.75rem] font-medium text-[var(--sidebar-text-muted)] flex items-center justify-between">
              <span>匹配结果</span>
              <span className="font-mono tabular-nums">{inlineFilteredEntries.length}</span>
            </div>
            {inlineFilteredEntries.length === 0 ? (
              <div className="py-8 text-center text-[0.8125rem] text-[var(--sidebar-text-muted)] px-2">
                无匹配菜单，试试“台账”“剂量”“报修”
              </div>
            ) : (
              inlineFilteredEntries.map(entry => {
                const Icon = entry.icon;
                const isActive = entry.targetTab === activeTab || entry.key === activeTab;
                return (
                  <button
                    key={`search-${entry.key}`}
                    type="button"
                    onClick={() => {
                      handleNavigate(entry.targetTab);
                      setInlineQuery('');
                    }}
                    aria-current={isActive ? 'page' : undefined}
                    className={`group w-full py-2 flex items-center gap-2.5 px-2.5 rounded-[8px] text-left transition-colors duration-150 cursor-pointer ${
                      isActive
                        ? 'bg-[var(--sidebar-active-bg)] text-[var(--sidebar-active-text)] font-semibold shadow-[var(--sidebar-active-shadow)] ring-1 ring-[var(--sidebar-active-ring)]'
                        : 'text-[var(--sidebar-text)] hover:bg-[var(--sidebar-hover)] hover:text-[var(--sidebar-text-strong)]'
                    }`}
                  >
                    <Icon
                      className={`w-[15px] h-[15px] shrink-0 ${
                        isActive ? 'text-[var(--sidebar-active-icon)]' : 'text-[var(--sidebar-icon)]'
                      }`}
                      strokeWidth={isActive ? 2 : 1.75}
                    />
                    <div className="min-w-0 flex-1">
                      <div className="text-[0.875rem] leading-[1.35] truncate">{entry.label}</div>
                      <div className="text-[0.75rem] text-[var(--sidebar-text-muted)] truncate">
                        {entry.groupTitle}
                      </div>
                    </div>
                  </button>
                );
              })
            )}
          </div>
        ) : (
          <>
            {/* 3B. 核心置顶入口：工作台总览 + 科室主线日程 */}
            {effectiveCollapsed ? (
              <div className="pb-2.5 mb-1 border-b border-[var(--sidebar-divider)] flex flex-col items-center gap-1">
                {canAccess('dashboard') && (
                  <div className="relative group flex justify-center">
                    <button
                      type="button"
                      onClick={() => handleNavigate('dashboard')}
                      aria-current={isDashboardActive ? 'page' : undefined}
                      className={`w-9 h-9 rounded-[9px] flex items-center justify-center transition-colors duration-150 cursor-pointer relative ${
                        isDashboardActive
                          ? 'bg-[var(--sidebar-active-bg)] text-[var(--sidebar-active-text)] shadow-[var(--sidebar-active-shadow)] ring-1 ring-[var(--sidebar-active-ring)]'
                          : 'text-[var(--sidebar-icon)] hover:text-[var(--sidebar-text-strong)] hover:bg-[var(--sidebar-hover)]'
                      }`}
                      title={dashboardLabel}
                    >
                      <LayoutDashboard className="w-[17px] h-[17px]" strokeWidth={isDashboardActive ? 2 : 1.75} />
                    </button>
                    <div className="fixed left-[72px] ml-1 px-2.5 py-1.5 bg-[#1D1D1F]/95 backdrop-blur-md border border-white/10 rounded-[8px] shadow-xl text-left pointer-events-none opacity-0 group-hover:opacity-100 transition-opacity duration-150 z-50 whitespace-nowrap">
                      <div className="text-[0.8125rem] font-medium text-white whitespace-nowrap">{dashboardLabel}</div>
                    </div>
                  </div>
                )}

                {canAccess('department_timeline') && (
                  <div className="relative group flex justify-center">
                    <button
                      type="button"
                      onClick={() => handleNavigate('department_timeline')}
                      aria-current={activeTab === 'department_timeline' ? 'page' : undefined}
                      className={`w-9 h-9 rounded-[9px] flex items-center justify-center transition-colors duration-150 cursor-pointer relative ${
                        activeTab === 'department_timeline'
                          ? 'bg-[var(--sidebar-active-bg)] text-[var(--sidebar-active-text)] shadow-[var(--sidebar-active-shadow)] ring-1 ring-[var(--sidebar-active-ring)]'
                          : 'text-[var(--sidebar-icon)] hover:text-[var(--sidebar-text-strong)] hover:bg-[var(--sidebar-hover)]'
                      }`}
                      title="主线日程"
                    >
                      <CalendarRange
                        className="w-[17px] h-[17px]"
                        strokeWidth={activeTab === 'department_timeline' ? 2 : 1.75}
                      />
                    </button>
                    <div className="fixed left-[72px] ml-1 px-2.5 py-1.5 bg-[#1D1D1F]/95 backdrop-blur-md border border-white/10 rounded-[8px] shadow-xl text-left pointer-events-none opacity-0 group-hover:opacity-100 transition-opacity duration-150 z-50 whitespace-nowrap">
                      <div className="text-[0.8125rem] font-medium text-white whitespace-nowrap">主线日程</div>
                    </div>
                  </div>
                )}
              </div>
            ) : (
              <div className="pb-2.5 mb-2.5 border-b border-[var(--sidebar-divider)] space-y-[2px]">
                {canAccess('dashboard') && (
                  <button
                    type="button"
                    onClick={() => handleNavigate('dashboard')}
                    aria-current={isDashboardActive ? 'page' : undefined}
                    className={`group w-full min-h-[36px] py-[7px] flex items-center px-2.5 rounded-[8px] text-left text-[0.875rem] tracking-[-0.008em] transition-colors duration-150 cursor-pointer relative focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--app-accent)]/40 ${
                      isDashboardActive
                        ? 'bg-[var(--sidebar-active-bg)] text-[var(--sidebar-active-text)] font-semibold shadow-[var(--sidebar-active-shadow)] ring-1 ring-[var(--sidebar-active-ring)]'
                        : 'text-[var(--sidebar-text-strong)] font-medium hover:bg-[var(--sidebar-hover)]'
                    }`}
                    title={`${dashboardLabel} · 返回主工作台概览`}
                  >
                    <div className="flex items-center gap-2.5 min-w-0 flex-1">
                      <div className="w-4 h-4 flex items-center justify-center shrink-0">
                        <LayoutDashboard
                          className={`w-[15px] h-[15px] transition-colors duration-150 ${
                            isDashboardActive
                              ? 'text-[var(--sidebar-active-icon)]'
                              : 'text-[var(--app-accent)]'
                          }`}
                          strokeWidth={isDashboardActive ? 2.1 : 1.85}
                        />
                      </div>
                      <span className="min-w-0 flex-1 overflow-hidden text-ellipsis whitespace-nowrap select-none leading-[1.45]">
                        {dashboardLabel}
                      </span>
                    </div>
                  </button>
                )}

                {canAccess('department_timeline') && (
                  <button
                    type="button"
                    onClick={() => handleNavigate('department_timeline')}
                    aria-current={activeTab === 'department_timeline' ? 'page' : undefined}
                    className={`group w-full min-h-[36px] py-[7px] flex items-center px-2.5 rounded-[8px] text-left text-[0.875rem] tracking-[-0.008em] transition-colors duration-150 cursor-pointer relative focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--app-accent)]/40 ${
                      activeTab === 'department_timeline'
                        ? 'bg-[var(--sidebar-active-bg)] text-[var(--sidebar-active-text)] font-semibold shadow-[var(--sidebar-active-shadow)] ring-1 ring-[var(--sidebar-active-ring)]'
                        : 'text-[var(--sidebar-text)] font-medium hover:bg-[var(--sidebar-hover)] hover:text-[var(--sidebar-text-strong)]'
                    }`}
                    title="主线日程 · 全业务日期主线与未来14天红线预警"
                  >
                    <div className="flex items-center gap-2.5 min-w-0 flex-1">
                      <div className="w-4 h-4 flex items-center justify-center shrink-0">
                        <CalendarRange
                          className={`w-[15px] h-[15px] transition-colors duration-150 ${
                            activeTab === 'department_timeline'
                              ? 'text-[var(--sidebar-active-icon)]'
                              : 'text-[var(--sidebar-icon)] group-hover:text-[var(--sidebar-text-strong)]'
                          }`}
                          strokeWidth={activeTab === 'department_timeline' ? 2.1 : 1.8}
                        />
                      </div>
                      <span className="min-w-0 flex-1 overflow-hidden text-ellipsis whitespace-nowrap select-none leading-[1.45]">
                        主线日程
                      </span>
                    </div>
                  </button>
                )}
              </div>
            )}

            {/* 3C. 常用收藏快捷区（仅用户收藏了至少 1 项且展开时渲染） */}
            {!effectiveCollapsed && pinnedEntries.length > 0 && (
              <div className="pb-2.5 mb-2.5 border-b border-[var(--sidebar-divider)]">
                <div className="px-2.5 pb-1.5 flex items-center justify-between">
                  <span className="text-[0.75rem] font-semibold tracking-[0.02em] text-[var(--sidebar-text-muted)]">
                    常用收藏
                  </span>
                  <span className="text-[0.6875rem] font-mono tabular-nums text-[var(--sidebar-text-muted)]">
                    {pinnedEntries.length}
                  </span>
                </div>
                <div className="space-y-[2px]">
                  {pinnedEntries.map(entry => {
                    const Icon = entry.icon;
                    const isActive = entry.targetTab === activeTab || entry.key === activeTab;
                    return (
                      <div
                        key={`pin-${entry.key}`}
                        className={`group flex items-center rounded-[8px] transition-colors duration-150 ${
                          isActive
                            ? 'bg-[var(--sidebar-active-bg)] text-[var(--sidebar-active-text)] shadow-[var(--sidebar-active-shadow)] ring-1 ring-[var(--sidebar-active-ring)]'
                            : 'text-[var(--sidebar-text)] hover:bg-[var(--sidebar-hover)] hover:text-[var(--sidebar-text-strong)]'
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => handleNavigate(entry.targetTab)}
                          className={`flex-1 min-w-0 min-h-[34px] py-[6px] pl-2.5 pr-1 flex items-center gap-2.5 text-left text-[0.875rem] tracking-[-0.008em] cursor-pointer focus-visible:outline-none ${
                            isActive ? 'font-semibold' : 'font-medium'
                          }`}
                          title={`${entry.label} · ${entry.description}`}
                        >
                          <div className="w-4 h-4 flex items-center justify-center shrink-0">
                            <Icon
                              className={`w-[15px] h-[15px] ${
                                isActive
                                  ? 'text-[var(--sidebar-active-icon)]'
                                  : 'text-[var(--sidebar-icon)] group-hover:text-[var(--sidebar-text-strong)]'
                              }`}
                              strokeWidth={isActive ? 2 : 1.75}
                            />
                          </div>
                          <span className="min-w-0 flex-1 overflow-hidden text-ellipsis whitespace-nowrap leading-[1.4]">
                            {entry.label}
                          </span>
                          {entry.badgeCount && entry.badgeCount > 0 ? (
                            <span
                              className={`shrink-0 text-[0.75rem] font-mono tabular-nums font-semibold ${
                                isActive ? 'text-[var(--sidebar-active-text)]' : entry.badgeTextColor
                              }`}
                            >
                              {entry.badgeCount}
                            </span>
                          ) : null}
                        </button>
                        <button
                          type="button"
                          onClick={() => togglePinTab(entry.key)}
                          title="移出常用收藏"
                          aria-label={`将${entry.label}移出常用收藏`}
                          className="w-6 h-6 mr-1 rounded flex items-center justify-center text-amber-500 opacity-0 group-hover:opacity-100 focus-visible:opacity-100 transition-opacity cursor-pointer shrink-0"
                        >
                          <Star className="w-3 h-3" fill="currentColor" strokeWidth={1.8} />
                        </button>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {/* 3D. 6 大职责清晰主线分组 */}
            {filteredGroups.length === 0 ? (
              <div className="py-8 text-center text-[0.8125rem] text-[var(--sidebar-text-muted)] px-3">
                暂无可访问的功能模块
              </div>
            ) : (
              filteredGroups.map((group, groupIndex) => {
                const containsActive = group.items.some(it => isNavItemActive(it));
                const isGroupCollapsed = Boolean(collapsedGroupIds[group.id]);
                const groupAlertSum = group.items.reduce(
                  (sum, it) => sum + (getItemBadge(it.key)?.count || 0),
                  0
                );

                // 紧凑图标模式 (Rail mode)
                if (effectiveCollapsed) {
                  return (
                    <div
                      key={group.id}
                      className={`py-2 flex flex-col items-center ${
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
                                onClick={() => handleNavigate(targetTab)}
                                aria-current={isActive ? 'page' : undefined}
                                className={`w-9 h-9 rounded-[9px] flex items-center justify-center transition-colors duration-150 cursor-pointer relative ${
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
                                  <span className="text-[0.8125rem] font-medium text-white whitespace-nowrap">
                                    {displayLabel}
                                  </span>
                                  {badge && (
                                    <span className="text-[0.75rem] font-mono font-medium text-white/85 tabular-nums">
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

                // 完整展开导航模式
                return (
                  <div
                    key={group.id}
                    className={groupIndex > 0 ? 'mt-3 pt-3 border-t border-[var(--sidebar-divider)]' : ''}
                  >
                    {/* 静谧分类标题行（折叠时汇总未读待办数字） */}
                    <button
                      type="button"
                      onClick={() => toggleGroupCollapse(group.id)}
                      aria-expanded={!isGroupCollapsed}
                      className="w-full px-2.5 pb-1.5 flex items-center justify-between text-left cursor-pointer select-none group/hdr focus:outline-none"
                    >
                      <span
                        className={`text-[0.75rem] font-semibold tracking-[0.02em] leading-[1.4] transition-colors duration-150 ${
                          containsActive && isGroupCollapsed
                            ? 'text-[var(--sidebar-active-text)]'
                            : 'text-[var(--sidebar-text-muted)] group-hover/hdr:text-[var(--sidebar-text-strong)]'
                        }`}
                      >
                        {group.title}
                      </span>
                      <div className="flex items-center gap-1.5">
                        {isGroupCollapsed && groupAlertSum > 0 && (
                          <span className="text-[0.6875rem] font-mono tabular-nums font-semibold text-[#D70015]">
                            {groupAlertSum}
                          </span>
                        )}
                        <ChevronDown
                          className={`w-3.5 h-3.5 text-[var(--sidebar-text-muted)] opacity-75 group-hover/hdr:text-[var(--sidebar-text-strong)] group-hover/hdr:opacity-100 transition-transform duration-150 ${
                            isGroupCollapsed ? '-rotate-90' : 'rotate-0'
                          }`}
                          strokeWidth={1.75}
                        />
                      </div>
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
                          const isPinned = pinnedTabs.includes(item.key);

                          return (
                            <div
                              key={item.key}
                              className={`group flex items-center rounded-[8px] transition-colors duration-150 relative ${
                                isActive
                                  ? 'bg-[var(--sidebar-active-bg)] text-[var(--sidebar-active-text)] shadow-[var(--sidebar-active-shadow)] ring-1 ring-[var(--sidebar-active-ring)]'
                                  : 'text-[var(--sidebar-text)] hover:bg-[var(--sidebar-hover)] hover:text-[var(--sidebar-text-strong)]'
                              }`}
                            >
                              <button
                                type="button"
                                onClick={() => handleNavigate(targetTab)}
                                aria-current={isActive ? 'page' : undefined}
                                className={`flex-1 min-w-0 min-h-[35px] py-[6.5px] pl-2.5 pr-1 flex items-center text-left text-[0.875rem] tracking-[-0.008em] cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--app-accent)]/40 rounded-[8px] ${
                                  isActive ? 'font-semibold' : 'font-medium'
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
                                  <span className="min-w-0 flex-1 overflow-hidden text-ellipsis whitespace-nowrap select-none leading-[1.4]">
                                    {displayLabel}
                                  </span>
                                  {badge && (
                                    <span
                                      className={`ml-1.5 shrink-0 text-[0.75rem] font-mono font-semibold tabular-nums leading-[1.35] ${
                                        isActive ? 'text-[var(--sidebar-active-text)]' : badge.textColor
                                      }`}
                                    >
                                      {badge.count}
                                    </span>
                                  )}
                                </div>
                              </button>

                              {/* 悬浮收藏按钮（非侵入式，不占位换行） */}
                              <button
                                type="button"
                                onClick={() => togglePinTab(item.key)}
                                title={isPinned ? '取消常用收藏' : '收藏到常用菜单'}
                                aria-label={isPinned ? `取消收藏${displayLabel}` : `收藏${displayLabel}到常用菜单`}
                                className={`w-6 h-6 mr-1 rounded flex items-center justify-center transition-opacity duration-150 cursor-pointer shrink-0 ${
                                  isPinned
                                    ? 'text-amber-500 opacity-90 hover:opacity-100'
                                    : 'text-[var(--sidebar-text-muted)] opacity-0 group-hover:opacity-75 hover:!opacity-100 hover:text-[var(--sidebar-text-strong)] focus-visible:opacity-100'
                                }`}
                              >
                                <Star
                                  className="w-3 h-3"
                                  fill={isPinned ? 'currentColor' : 'none'}
                                  strokeWidth={1.8}
                                />
                              </button>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </>
        )}
      </nav>

      {/* 4. 底部用户信息与菜单收起控制区 */}
      <div
        className={`relative z-20 border-t border-[var(--sidebar-divider)] bg-[var(--sidebar-bg)] rounded-none shrink-0 transition-colors duration-200 ${
          effectiveCollapsed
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
            collapsed={effectiveCollapsed}
            onOpenPersonalSettings={
              onOpenPersonalSettings && canAccess('personal_settings')
                ? () => {
                    onOpenPersonalSettings();
                    onCloseMobile?.();
                  }
                : undefined
            }
          />
        )}

        {!mobileOpen && (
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
        )}
      </div>
    </aside>
  );

  return (
    <>
      {/* 桌面端常驻侧栏（md 及以上） */}
      <div className="hidden md:flex h-full shrink-0">{sidebarContent}</div>

      {/* 移动端抽屉遮罩层（< md 且展开时） */}
      {mobileOpen && (
        <div
          className="fixed inset-0 z-50 md:hidden flex bg-black/45 backdrop-blur-[1px]"
          onMouseDown={e => {
            if (e.target === e.currentTarget) onCloseMobile?.();
          }}
        >
          <div className="h-full shadow-2xl">{sidebarContent}</div>
        </div>
      )}

      {/* 全局快捷跳转面板 (⌘K / Ctrl+K) */}
      <SidebarCommandPalette
        isOpen={isCommandOpen}
        onClose={() => setIsCommandOpen(false)}
        entries={flatAccessibleEntries}
        activeTab={activeTab}
        pinnedTabs={pinnedTabs}
        recentTabs={recentTabs}
        onSelectTab={handleNavigate}
        onTogglePin={togglePinTab}
      />
    </>
  );
};
