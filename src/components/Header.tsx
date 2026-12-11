import { VendorUserAccount } from "../types/vendorCollaborationTypes";
import { VENDOR_ACCOUNTS } from "../utils/vendorCollaborationData";
import React from 'react';
import { ActiveTab } from './Sidebar';
import { AuthUser, StaffPersonMaster } from '../types';
import { isHeadNurse, isDepartmentRestricted, getUserDepartment } from '../utils/authUtils';
import { resolveRoleArchetype } from '../utils/rbacPolicy';
import { 
  Bell, 
  Home,
  Zap,
  Barcode,
  AlertTriangle,
  Monitor,
  Wrench,
  Menu
} from 'lucide-react';

interface HeaderProps {
  activeTab: ActiveTab;
  onGoHome?: () => void;
  onOpenMobileMenu?: () => void;
  onOpenAiModal?: () => void;
  currentUser: AuthUser;
  onLogout?: () => void;
  onSwitchUser?: (newUser: AuthUser) => void;
  masterStaff?: StaffPersonMaster[];
  onQuickRepair?: () => void;
  onQuickEmergency?: () => void;
  onQuickApprovals?: () => void;
  onOpenMobileNotifications?: () => void;
  onSwitchToVendorPortal?: (vendor: VendorUserAccount) => void;
  pendingAlertsCount?: number;
  faultCount?: number;
  isClinicalQuickMode?: boolean;
  onToggleDualTrackMode?: () => void;
  onOpenUdiModal?: () => void;
  onOpenBatchRecallRadar?: () => void;
  onOpenWallboard?: () => void;
  hasActiveRepairAlert?: boolean;
  isRepairAlertOpen?: boolean;
  hasUnreadRepairAlert?: boolean;
  repairAlertUrgency?: 'P1' | 'P2' | 'P3';
  highlightRepairAlertAnchor?: boolean;
  onToggleRepairAlert?: () => void;
}

export const Header: React.FC<HeaderProps> = ({
  activeTab,
  onGoHome,
  onOpenMobileMenu,
  onOpenAiModal,
  currentUser,
  onLogout,
  onSwitchUser,
  masterStaff,
  onQuickRepair,
  onQuickEmergency,
  onQuickApprovals,
  onOpenMobileNotifications,
  onSwitchToVendorPortal,
  pendingAlertsCount = 0,
  faultCount = 0,
  isClinicalQuickMode = false,
  onToggleDualTrackMode,
  onOpenUdiModal,
  onOpenBatchRecallRadar,
  onOpenWallboard,
  hasActiveRepairAlert = false,
  isRepairAlertOpen = false,
  hasUnreadRepairAlert = false,
  repairAlertUrgency = 'P2',
  highlightRepairAlertAnchor = false,
  onToggleRepairAlert
}) => {
  const userDept = getUserDepartment(currentUser);
  const isDeptScoped = (isHeadNurse(currentUser) || isDepartmentRestricted(currentUser)) && Boolean(userDept);
  const roleArchetype = resolveRoleArchetype(currentUser);
  const isHomeActive = (activeTab === 'dashboard' || activeTab === 'welcome') && !isClinicalQuickMode;

  const getTitleInfo = () => {
    if (isDeptScoped && userDept) {
      switch (activeTab) {
        case 'dashboard':
        case 'welcome':
          return {
            title: `${userDept} · 装备概览`,
            badge: '',
            category: '概览'
          };
        case 'department_timeline':
          return {
            title: '科室主线日程',
            badge: '全业务日期主线 · 未来14天必做红线 · 节假休班冲突前置预警',
            category: '主线日程'
          };
        case 'ledger':
          return { title: `【${userDept}】科室医疗器械台账`, badge: `${userDept} 医疗器械在册技术档案与生命周期动态`, category: '资产与库房' };
        case 'print_center':
          return { title: `【${userDept}】自定义标牌打印中心`, badge: '自由自定义贴纸 · 批量连号 · Excel粘贴 · 永久模板管理', category: '资产与库房' };
        case 'mobile_inspection':
          return { title: `【${userDept}】移动巡检盘点`, badge: 'PDA现场扫码在位核实与点检', category: '资产与库房' };
        case 'emergency_reserve':
          return { title: '应急调配中心', badge: '全院急救与生命支持机具借调共享', category: '资产与库房' };
        case 'repairs':
          return { title: `【${userDept}】科室报修跟踪`, badge: '报修发起与技术维修进度追踪', category: '运维与质控' };
        case 'form_records_center':
          return { title: `【${userDept}】科室表单记录中心`, badge: '按日期与表单类别垂直汇总查询维修/维保/巡检/计量/借还与草料在线表单', category: '运维与质控' };
        case 'maintenance':
          return { title: `【${userDept}】维保强检计划`, badge: `${userDept} 预防性维护与计量强检计划`, category: '运维与质控' };
        case 'duty_roster':
          return { title: '医工值班排班管理', badge: '24H 应急值班通讯录 · 各技术组当班工程师 · 定期维保排班', category: '运维与质控' };
        case 'non_medical_ledger':
          return { title: `【${userDept}】科室非医台账`, badge: '无医疗器械注册证资产隔离台账（气水/冷链/卫消证字）', category: '专项与非医' };
        case 'terminal_management':
          return { title: `【${userDept}】科室终端管理`, badge: '全院计算机与手持终端(PDA)台账 · 直连草料「电脑及终端」活码目录', category: '专项与非医' };
        case 'laminar_health':
          return { title: '层流净化管理', badge: '洁净手术间台账 · 滤网更换存证 · 压差与洁净度检测', category: '专项与非医' };
        case 'special_equipment':
          return { title: `【${userDept}】特种设备监管`, badge: '承压灭菌器/电梯/压力容器定检与安全附件校验', category: '专项与非医' };
        case 'hyperbaric_chamber':
          return { title: '医用氧舱维护', badge: '压缩空气水分/油气手动拍照检测 · 原始单据留存 · 自查报告巡检 · 年检必备资料', category: '专项与非医' };
        case 'radiation_safety': {
          const isDeptLeader =
            isHeadNurse(currentUser) || roleArchetype === 'clinical_director';
          return isDeptLeader
            ? {
                title: `【${userDept}】科室辐射安全管理`,
                badge: '本科室放射工作人员概况 · 职业健康与剂量状态 · 新进人员入职申请',
                category: '维修与质控'
              }
            : {
                title: '我的放射职业健康与剂量档案',
                badge: '个人职业健康体检 · 90天个人剂量计与年累计剂量 · 辐射培训持证自查',
                category: '维修与质控'
              };
        }
        case 'adverse_events':
          return { title: '不良事件监测', badge: '医疗器械警戒直报与临床初报', category: '运维调度与质控' };
        case 'approvals':
          return { title: `【${userDept}】业务审批中心`, badge: '科室设备立项申请与报废呈报', category: '业务流转与协同' };
        case 'tracking':
          return { title: '设备运行轨迹', badge: '科室设备动态调拨与变动日志', category: '业务流转与协同' };
        case 'ai':
          return { title: 'AI 智维助手', badge: 'Gemini 智能故障诊断与排查', category: '统计决策与效益' };
        case 'vendor_collaboration':
          return { 
            title: `【${userDept}】外协维修协同`, 
            badge: `${userDept} 外协零星工单查验 · 配件更换核签 · 四流合规凭证`, 
            category: '业务流转与协同' 
          };
        case 'regulations':
          return { 
            title: `【${userDept}】管理规章制度汇编`, 
            badge: `${userDept} 临床医疗设备管理制度 · 操作SOP · 应急预案`, 
            category: '决策与档案' 
          };
        case 'regulatory_platforms':
          return { 
            title: `【${userDept}】监管平台档案`, 
            badge: `${userDept} 涉及的辐射安全、特种设备、计量强检等国家系统账号与公文`, 
            category: '决策与档案' 
          };
        case 'personal_settings':
          return {
            title: '个人偏好设置',
            badge: '字体大小 · 交互音效 · 护眼底色与排版偏好',
            category: '系统设置'
          };
        default:
          return { title: `【${userDept}】资产管理`, badge: '科室专属运维协同', category: '工作台概览' };
      }
    }

    switch (activeTab) {
      case 'dashboard':
      case 'welcome': {
        const homeByRole: Record<string, { title: string; badge: string }> = {
          engineering_supervisor: { title: '运维调度', badge: '' },
          engineer: { title: '维保作业', badge: '' },
          financial: { title: '资产结算', badge: '' },
          executive: { title: '院级概览', badge: '' },
          vendor: { title: '服务协同', badge: '' },
          admin: { title: '装备总览', badge: '' }
        };
        const matched = homeByRole[roleArchetype] || { title: '装备总览', badge: '' };
        return { ...matched, category: '概览' };
      }
      case 'department_timeline':
        return {
          title: '科室主线日程',
          badge: '全业务日期主线 · 未来14天必做红线 · 节假休班冲突前置预警',
          category: '主线日程'
        };
      case 'ledger':
        return { title: '医疗器械技术台账', badge: '国家药监22大类 · 全生命周期技术主数据', category: '资产采购' };
      case 'equipment_intake':
        return { title: '统一资产入库登记工作台', badge: '医疗器械 · 非医设备 · 电脑/PDA终端统一单台与批量连扫入库引擎', category: '资产采购' };
      case 'print_center':
        return { title: '自定义标牌打印与模板中心', badge: '脱离台账自由制签 · 批量连号与Excel批打 · 医院高频贴纸预设 · 永久模板管理', category: '资产采购' };
      case 'budget_management':
        return { title: '年度预算管控与全生命周期更新闭环', badge: '十环实时态势 · 预算池动态核销 · 报废/超期/高耗回流再申请', category: '资产采购' };
      case 'usage_training':
        return { title: '各科室设备使用情况与利用率中心', badge: '每科一页独立呈现 · 利用率/完好率/开机实绩 · 新机四步转固门禁', category: '使用安全' };
      case 'training_center':
        return { title: '全院设备培训与持证授权中心', badge: '年度培训 / 使用前培训 / 新入职准入 / 高风险持证与复训台账', category: '使用安全' };
      case 'project_ledger':
        return { title: '全院设备项目全生命周期总台账', badge: '443项立项报批 · 询价议价 · 经办服务商资质 · 增值税发票查验 · 费用预批单', category: '资产采购' };
      case 'contract_invoice':
        return { title: '合同与发票全链条闭环管理中心', badge: '前置申请与预批强绑定 · 1合同多发票核销 · 全电PDF智能识别防重', category: '资产采购' };
      case 'mobile_inspection':
        return { title: '移动巡检与PDA实物盘点', badge: '现场扫码打卡 / 在位核实纠偏 / 现场即时报修', category: '协同档案' };
      case 'emergency_reserve':
        return { title: '急救生命支持应急调配中心', badge: '全院重症急救设备24H应急借调与跨科周转', category: '运维保障' };
      case 'parts_inventory':
        return { title: '医学工程备品配件仓库', badge: '核心配件出入库核销 / 安全库存动态警戒', category: '运维保障' };
      case 'repairs':
        return { title: '报修与工单中心 · 报修总览与验收', badge: '全流程维修工单跟踪与故障处置复盘', category: '运维保障' };
      case 'form_records_center':
        return { title: '全院表单记录中心', badge: '跨设备按日期垂直查询维修 / 维保PM / 巡检 / 计量强检 / 借还及草料在线表单', category: '协同档案' };
      case 'dispatch':
        return { title: '报修与工单中心 · 智能派工调度', badge: '工单调度大厅 / 响应时效SLA / 维修工单全闭环', category: '运维保障' };
      case 'repair_closed_loop':
        return { title: '报修与工单中心 · 现场核验与返厂闭环', badge: '临床报修 · 现场核验 · 返厂维修闭环追踪', category: '运维保障' };
      case 'factory_repair_workflow':
        return { title: '报修与工单中心 · 返厂维修审批流', badge: '返厂维修申请 · 审批签字 · 议价与验收归档', category: '运维保障' };
      case 'duty_roster':
        return { title: '值班排班管理', badge: '团队与工程师个人排班视角 · 定期维保周期班次 · 派工单智能联动', category: '运维保障' };
      case 'maintenance':
        return { title: '预防性维护(PM)与法定计量强检', badge: '计量强检检定排程 / PM计划与超期防范', category: '运维保障' };
      case 'non_medical_ledger':
        return { title: '非医与终端台账 · 非医设备', badge: '无医疗器械注册证资产隔离管理 · 医用气水 / 冷链辅助 / 卫消证字感控', category: '资产采购' };
      case 'terminal_management':
        return { title: '非医与终端台账 · 电脑与PDA终端', badge: '全院台式计算机 / 手持终端(PDA) / 工作站 / 服务器 · 直连草料「电脑及终端」目录', category: '资产采购' };
      case 'laminar_health':
        return { title: '特种与专项监管 · 手术室层流净化', badge: '洁净手术间台账 · 初/中/高效滤网更换存证 · 压差与沉降菌年度检测', category: '使用安全' };
      case 'special_equipment':
        return { title: '特种与专项监管 · 特种设备定检', badge: '灭菌器双轨联动 · 液氧储罐/电梯/压力管道 · 安全阀与作业人员持证', category: '使用安全' };
      case 'hyperbaric_chamber':
        return { title: '特种与专项监管 · 医用氧舱维护', badge: '压缩空气水分/油气拍照实测与原始单据留存 · 自查报告巡检 · 特检院年检必备资料库', category: '使用安全' };
      case 'radiation_safety':
        return { title: '辐射安全管理中心', badge: '职业健康档案 · 新进人员入职审批 · 90天个人剂量计换发 · 场所与培训考核', category: '使用安全' };
      case 'adverse_events':
        return { title: '医疗器械不良事件警戒直报 (MDR)', badge: '不良事件(MDR)初报直报 / 国家直报协同', category: '使用安全' };
      case 'approvals':
        return { title: '医学装备业务审批与技术论证', badge: '采购立项论证 / 跨科调拨 / 超期准用 / 报废技术鉴定', category: '协同档案' };
      case 'tracking':
        return { title: '设备全生命周期变动履历', badge: '状态全流程审计 / 动态轨迹溯源', category: '资产采购' };
      case 'partners':
        return { title: '往来合作单位档案', badge: '生产原厂 / 第三方维保供应商 / 法定计量机构', category: '协同档案' };
      case 'scrap_workflow':
        return { title: '设备报废处置中心', badge: '国有资产报废技术鉴定、多方联签与环保处置', category: '资产采购' };
      case 'master_data':
        return { title: '系统基础主数据', badge: '院区楼宇 / 科室组织架构 / 强检目录 / 医工人才矩阵', category: '系统集成' };
      case 'drg_cost_audit':
        return { title: '决策与评审中心 · 医保专耗 (DRG)', badge: '病组设备折旧摊销 · 耗材与检查收费联动核查', category: '决策制度' };
      case 'accreditation_quality':
        return { title: '决策与评审中心 · 三甲国考质控', badge: '第四篇医疗装备指标动态自评 · 国考质控达标看板', category: '决策制度' };
      case 'analytics':
        return { title: '决策与评审中心 · 运维效能分析', badge: '运转负荷 / MTBF故障率 / 质控达标率大盘', category: '决策制度' };
      case 'roi':
        return { title: '决策与评审中心 · 单机效益 (ROI)', badge: '单机收支模型 / 成本折旧摊销 / 投资回报分析', category: '决策制度' };
      case 'smart_management':
        return { title: '决策与评审中心 · 智慧管理评级', badge: '1-5级指标自评体系 · HIS计费与PACS影像实时对齐 · 漏费拦截', category: '决策制度' };
      case 'digital_twin_sandbox':
        return { title: '全院设备空间数字孪生沙盘', badge: '多建筑楼层空间热力 · 实时负荷感知 · 突发抢救应急动员演练', category: '决策制度' };
      case 'user_manual':
        return { title: '医学装备管理系统 · 使用手册', badge: '全流程业务SOP · 岗位角色指南 · 快捷键与实操问答', category: '系统集成' };
      case 'regulatory_platforms':
        return { title: '国家与省市监管平台档案库', badge: '生态环境部 · 市场监管总局 · 卫健委等官方系统档案 · 官方公文 · 经办流水', category: '决策制度' };
      case 'regulations':
        return { title: '医工规章制度中心', badge: '国家药监法规 · 院级制度 · PM强检规程 · 临床SOP与应急预案', category: '决策制度' };
      case 'diagnostics':
        return { title: '系统体检与自动化自检工作台', badge: '全流程业务闭环测试 · 跨表数据一致性审计 · 渲染压测基准', category: '系统集成' };
      case 'project_concluding':
        return { title: '决策与评审中心 · 课题结项成果', badge: '万字实证研究报告 · 仿真结项鉴定书 · 核心论文核验', category: '决策制度' };
      case 'system_ops':
        return { title: '系统运维中心', badge: 'AI 大模型配置 · 数据库安全备份 · 前端 UI 更新 · 系统体检', category: '系统集成' };
      case 'ai_config':
        return { title: 'AI 智能模型与算法引擎配置', badge: 'Google Gemini / 本地私有化模型 / 专科 Prompt / RAG 知识库', category: '系统集成' };
      case 'database_backup':
        return { title: '数据安全备份与数据库管理配置', badge: '多源数据库连接池 / 定时冷备份 / 全量快照一键灾难恢复', category: '系统集成' };
      case 'system_update':
        return { title: '系统更新与前端 UI 视觉设计配置', badge: '主题色板定制 / 院区品牌标识 / 热插拔特性开关 / 在线热更新', category: '系统集成' };
      case 'caoliao_integration':
        return { title: '草料双向中枢', badge: 'OpenAPI V2 双向写回 · 活码映射 · 报修回调与队列监控', category: '系统集成' };
      case 'caoliao_sync_settings':
        return { title: '草料双向中枢 · 同步配置', badge: 'OpenAPI 凭据 · 分类目录映射规则 · 双向闭环', category: '系统集成' };
      case 'caoliao_webhook_logs':
        return { title: '草料双向中枢 · 报修回调日志', badge: '草料二维码API接口报修回调与关联审计日志', category: '系统集成' };
      case 'personal_settings':
        return { title: '个人偏好设置', badge: '字体大小 · 交互音效 · 护眼底色与排版偏好', category: '系统设置' };
      default:
        return { title: '设备资产台账', badge: '全院设备资产全息管理', category: '技术资产与库房' };
    }
  };

  const { title, category } = getTitleInfo();

  return (
    <header className="h-14 flex-none bg-[var(--app-header-bg)] backdrop-blur-md border-b border-[var(--app-border)] px-4 sm:px-6 flex items-center justify-between z-30 shrink-0 gap-3 min-w-0 relative transition-colors duration-200">
      {/* 1. 左侧：移动端菜单触发 + 返回主页 + 语境面包屑与页面主标题 */}
      <div className="flex items-center gap-2 min-w-0 flex-1 overflow-hidden">
        {onOpenMobileMenu && (
          <button
            type="button"
            onClick={onOpenMobileMenu}
            title="打开主导航菜单"
            aria-label="打开主导航菜单"
            className="md:hidden w-8 h-8 -ml-1 flex items-center justify-center shrink-0 rounded-[8px] text-[var(--app-text-secondary)] hover:text-[var(--app-text)] hover:bg-[var(--app-surface-hover)] transition-colors duration-150 cursor-pointer"
          >
            <Menu className="w-[18px] h-[18px]" strokeWidth={1.85} />
          </button>
        )}
        {onGoHome && (
          <button
            type="button"
            onClick={onGoHome}
            title="返回主页"
            aria-label="返回主页"
            className={`w-7 h-7 -ml-1 hidden md:flex items-center justify-center shrink-0 bg-transparent transition-colors duration-150 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--app-accent)]/35 rounded-[6px] ${
              isHomeActive
                ? 'text-[var(--app-accent)]'
                : 'text-[var(--app-text-muted)] hover:text-[var(--app-text)]'
            }`}
          >
            <Home className="w-[16px] h-[16px]" strokeWidth={1.8} />
          </button>
        )}
        {category && category !== '概览' && (
          <div className="hidden lg:flex items-center gap-2 text-[0.8125rem] text-[var(--app-text-muted)] shrink-0 whitespace-nowrap">
            <span>{category}</span>
            <span aria-hidden="true" className="opacity-50">/</span>
          </div>
        )}
        <h1 className="text-[1.0625rem] sm:text-[1.125rem] font-semibold text-[var(--app-text)] tracking-[-0.022em] truncate">
          {title}
        </h1>
      </div>

      {/* 2. 右侧：克制工具栏 + 用户身份 */}
      <div className="flex items-center gap-2 shrink-0">

        {/* 电视/大屏实时监控调度快捷入口 */}
        {onOpenWallboard && (
          <button
            type="button"
            onClick={onOpenWallboard}
            className="h-8.5 px-2.5 rounded-[8px] flex items-center gap-1.5 text-[0.8125rem] font-medium text-[var(--app-text-secondary)] bg-[var(--app-surface)] hover:bg-[var(--app-surface-hover)] hover:text-[var(--app-text)] hover:border-[var(--app-border-strong)] border border-[var(--app-border)] transition-all duration-150 cursor-pointer whitespace-nowrap"
            title="一键进入全屏实时监控与工程师抢修大屏（支持复制免登录投屏链接）"
          >
            <Monitor className="w-3.5 h-3.5 text-[var(--app-accent)] shrink-0" strokeWidth={1.85} />
            <span className="hidden lg:inline">实时大屏</span>
          </button>
        )}

        {/* 临床极速流悬浮工作台快捷入口 */}
        {onToggleDualTrackMode && (
          <button
            type="button"
            onClick={onToggleDualTrackMode}
            className={`h-8.5 px-3 rounded-[8px] flex items-center gap-1.5 text-[0.8125rem] font-medium transition-all duration-150 cursor-pointer border whitespace-nowrap ${
              isClinicalQuickMode
                ? 'bg-[var(--app-accent-soft)] border-[var(--app-accent-border)] text-[var(--app-accent)] font-semibold'
                : 'bg-[var(--app-surface)] border-[var(--app-border)] text-[var(--app-text-secondary)] hover:bg-[var(--app-surface-hover)] hover:text-[var(--app-text)] hover:border-[var(--app-border-strong)]'
            }`}
            title="打开【临床极速流】10秒报修 / UDI 专耗 / 借调 / 打卡悬浮窗"
          >
            <Zap className="w-3.5 h-3.5 text-[var(--app-accent)] shrink-0" strokeWidth={1.85} />
            <span className="hidden sm:inline">临床极速流</span>
          </button>
        )}

        {/* UDI 专机专耗闭环工作台 */}
        {onOpenUdiModal && (
          <button
            type="button"
            onClick={onOpenUdiModal}
            className="h-8.5 px-2.5 rounded-[8px] flex items-center gap-1.5 text-[0.8125rem] font-medium text-[var(--app-text-secondary)] bg-[var(--app-surface)] hover:bg-[var(--app-surface-hover)] hover:text-[var(--app-text)] hover:border-[var(--app-border-strong)] border border-[var(--app-border)] transition-all duration-150 cursor-pointer whitespace-nowrap"
            title="打开国家 UDI 编码解析与专机专耗挂靠工作台"
          >
            <Barcode className="w-3.5 h-3.5 text-[var(--app-accent)] shrink-0" strokeWidth={1.85} />
            <span className="hidden xl:inline">UDI 专耗</span>
          </button>
        )}

        {/* 国家药监不良召回排查雷达 */}
        {onOpenBatchRecallRadar && (
          <button
            type="button"
            onClick={onOpenBatchRecallRadar}
            className="h-8.5 px-2.5 rounded-[8px] flex items-center gap-1.5 text-[0.8125rem] font-medium text-[#D70015] dark:text-[#FF6961] bg-[#FF3B30]/[0.07] hover:bg-[#FF3B30]/[0.13] border border-[#FF3B30]/20 transition-all duration-150 cursor-pointer whitespace-nowrap"
            title="国家药监局医疗器械 UDI 批次不良召回排查雷达"
          >
            <AlertTriangle className="w-3.5 h-3.5 shrink-0" strokeWidth={1.85} />
            <span className="hidden xl:inline">召回雷达</span>
          </button>
        )}

        {/* 实时报修提醒悬浮窗锚点（收起后始终常驻，点击可随时重新展开） */}
        {hasActiveRepairAlert && onToggleRepairAlert && (
          <button
            type="button"
            data-repair-alert-anchor="true"
            onClick={onToggleRepairAlert}
            aria-expanded={isRepairAlertOpen}
            aria-label={isRepairAlertOpen ? '收起报修提醒' : '查看报修提醒'}
            title={isRepairAlertOpen ? '点击收起报修提醒' : '点击重新展开报修提醒悬浮窗'}
            className={`h-8.5 px-2.5 relative rounded-[8px] flex items-center gap-1.5 text-[0.8125rem] font-medium transition-all duration-200 cursor-pointer border whitespace-nowrap ${
              isRepairAlertOpen
                ? 'bg-[var(--app-accent-soft)] border-[var(--app-accent-border)] text-[var(--app-accent)] font-semibold'
                : highlightRepairAlertAnchor
                  ? 'bg-[var(--app-accent-soft)] border-[var(--app-accent)] text-[var(--app-accent)] ring-2 ring-[var(--app-accent)]/30'
                  : repairAlertUrgency === 'P1'
                    ? 'bg-[var(--app-surface)] border-[#FF3B30]/35 text-[#D70015] dark:text-[#FF6961] hover:bg-[#FF3B30]/[0.07]'
                    : 'bg-[var(--app-surface)] border-[var(--app-border)] text-[var(--app-text-secondary)] hover:bg-[var(--app-surface-hover)] hover:text-[var(--app-text)] hover:border-[var(--app-border-strong)]'
            }`}
          >
            <Wrench className="w-3.5 h-3.5 shrink-0" strokeWidth={1.85} />
            <span className="hidden sm:inline">报修提醒</span>
            {hasUnreadRepairAlert && !isRepairAlertOpen && (
              <span
                className={`w-2 h-2 rounded-full shrink-0 ${
                  repairAlertUrgency === 'P1' ? 'bg-[#FF3B30]' : 'bg-amber-500'
                }`}
              />
            )}
          </button>
        )}

        {/* 移动协同待办与系统预警通知铃铛 */}
        {(onOpenMobileNotifications || onQuickApprovals) && (
          <button
            type="button"
            onClick={onOpenMobileNotifications || onQuickApprovals}
            className="w-8.5 h-8.5 relative rounded-[8px] flex items-center justify-center text-[var(--app-text-secondary)] hover:text-[var(--app-text)] hover:bg-[var(--app-surface-hover)] active:scale-95 transition-all duration-150 cursor-pointer border border-[var(--app-border)] bg-[var(--app-surface)]"
            title={pendingAlertsCount > 0 ? `移动协同通知 (${pendingAlertsCount})` : '移动协同通知'}
            aria-label="待办与移动协同通知"
          >
            <Bell className="w-3.5 h-3.5" strokeWidth={1.85} />
            {pendingAlertsCount > 0 && (
              <span className="absolute -top-1 -right-1 min-w-[16px] h-[16px] px-1 rounded-full bg-[#FF3B30] text-white text-[0.6875rem] font-mono tabular-nums font-semibold flex items-center justify-center leading-none">
                {pendingAlertsCount > 99 ? '99+' : pendingAlertsCount}
              </span>
            )}
          </button>
        )}
      </div>
    </header>
  );
};
