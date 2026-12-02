import { VendorUserAccount } from "../types/vendorCollaborationTypes";
import { VENDOR_ACCOUNTS } from "../utils/vendorCollaborationData";
import React from 'react';
import { ActiveTab } from './Sidebar';
import { AuthUser, StaffPersonMaster } from '../types';
import { UserNavMenu } from './UserNavMenu';
import { isHeadNurse, isDepartmentRestricted, getUserDepartment } from '../utils/authUtils';
import { resolveRoleArchetype } from '../utils/rbacPolicy';
import { 
  Bell, 
  Home,
  Zap,
  Barcode,
  AlertTriangle,
  Layers,
  Monitor
} from 'lucide-react';

interface HeaderProps {
  activeTab: ActiveTab;
  onGoHome?: () => void;
  onOpenAiModal?: () => void;
  currentUser: AuthUser;
  onLogout: () => void;
  onSwitchUser: (newUser: AuthUser) => void;
  masterStaff: StaffPersonMaster[];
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
}

export const Header: React.FC<HeaderProps> = ({
  activeTab,
  onGoHome,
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
  onOpenWallboard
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
        case 'radiation_safety':
          return { title: `【${userDept}】射线场所监管`, badge: '射线装置稳定性检测 · 机房防护 · 个人剂量监测', category: '专项与非医' };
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
        return { title: '医疗器械技术台账', badge: '国家药监22大类 · 全生命周期技术主数据', category: '资产与库房' };
      case 'project_ledger':
        return { title: '全院设备项目全生命周期总台账', badge: '443项立项报批 · 询价议价 · 经办服务商资质 · 增值税发票查验 · 费用预批单', category: '资产与库房' };
      case 'contract_invoice':
        return { title: '合同与发票全链条闭环管理中心', badge: '前置申请与预批强绑定 · 1合同多发票核销 · 全电PDF智能识别防重', category: '资产与库房' };
      case 'mobile_inspection':
        return { title: '移动巡检与PDA实物盘点', badge: '现场扫码打卡 / 在位核实纠偏 / 现场即时报修', category: '资产与库房' };
      case 'emergency_reserve':
        return { title: '急救生命支持应急调配中心', badge: '全院重症急救设备24H应急借调与跨科周转', category: '资产与库房' };
      case 'parts_inventory':
        return { title: '医学工程备品配件仓库', badge: '核心配件出入库核销 / 安全库存动态警戒', category: '资产与库房' };
      case 'repairs':
        return { title: '全院临床报修与处置记录', badge: '全流程维修工单跟踪与故障处置复盘', category: '运维与质控' };
      case 'form_records_center':
        return { title: '全院表单记录中心', badge: '跨设备按日期垂直查询维修 / 维保PM / 巡检 / 计量强检 / 借还及草料在线表单', category: '运维与质控' };
      case 'dispatch':
        return { title: '医工智能派工与SLA履约调度', badge: '工单调度大厅 / 响应时效SLA / 维修工单全闭环', category: '运维与质控' };
      case 'duty_roster':
        return { title: '值班排班管理', badge: '团队与工程师个人排班视角 · 定期维保周期班次 · 派工单智能联动', category: '运维与质控' };
      case 'maintenance':
        return { title: '预防性维护(PM)与法定计量强检', badge: '计量强检检定排程 / PM计划与超期防范', category: '运维与质控' };
      case 'non_medical_ledger':
        return { title: '非医设备台账', badge: '无医疗器械注册证资产隔离管理 · 医用气水 / 冷链辅助 / 卫消证字感控', category: '专项与非医' };
      case 'terminal_management':
        return { title: '电脑终端管理', badge: '全院台式计算机 / 手持终端(PDA) / 工作站 / 服务器 · 直连草料「电脑及终端」目录', category: '专项与非医' };
      case 'laminar_health':
        return { title: '层流净化管理', badge: '洁净手术间台账 · 初/中/高效滤网更换存证 · 压差与沉降菌年度检测', category: '专项与非医' };
      case 'special_equipment':
        return { title: '特种设备监管', badge: '灭菌器双轨联动 · 液氧储罐/电梯/压力管道 · 安全阀与作业人员持证', category: '专项与非医' };
      case 'hyperbaric_chamber':
        return { title: '医用氧舱维护', badge: '压缩空气水分/油气拍照实测与原始单据留存 · 自查报告巡检 · 特检院年检必备资料库', category: '专项与非医' };
      case 'radiation_safety':
        return { title: '射线装置与辐射场所监管', badge: 'II/III类射线装置双轨联动 · 机房屏蔽防护 · 辐射与放射双证 · 个人剂量', category: '专项与非医' };
      case 'adverse_events':
        return { title: '医疗器械不良事件警戒直报 (MDR)', badge: '不良事件(MDR)初报直报 / 国家直报协同', category: '运维调度与质控' };
      case 'approvals':
        return { title: '医学装备业务审批与技术论证', badge: '采购立项论证 / 跨科调拨 / 超期准用 / 报废技术鉴定', category: '业务流转与协同' };
      case 'tracking':
        return { title: '设备全生命周期变动履历', badge: '状态全流程审计 / 动态轨迹溯源', category: '业务流转与协同' };
      case 'partners':
        return { title: '往来协同服务单位档案', badge: '生产原厂 / 第三方维保供应商 / 法定计量机构', category: '业务流转与协同' };
      case 'master_data':
        return { title: '医学工程系统基础主数据', badge: '院区楼宇 / 科室组织架构 / 强检目录 / 医工人才矩阵', category: '系统主数据管理' };
      case 'drg_cost_audit':
        return { title: '医保DRG病组专耗钩稽核算', badge: '病组设备折旧摊销 · 耗材与检查收费联动核查', category: '决策与评审' };
      case 'accreditation_quality':
        return { title: '三甲复审与公立医院国考质控', badge: '第四篇医疗装备指标动态自评 · 国考质控达标看板', category: '决策与评审' };
      case 'analytics':
        return { title: '设备运转效能与质控决策分析', badge: '运转负荷 / MTBF故障率 / 质控达标率大盘', category: '决策与评审' };
      case 'roi':
        return { title: '大型医用设备单机效益核算 (ROI)', badge: '单机收支模型 / 成本折旧摊销 / 投资回报分析', category: '决策与评审' };
      case 'smart_management':
        return { title: '国家卫健委医院智慧管理分级评估与HIS/PACS互联专区', badge: '1-5级指标自评体系 · HIS计费与PACS影像实时对齐 · 漏费拦截', category: '决策与评审' };
      case 'digital_twin_sandbox':
        return { title: '全院设备空间数字孪生模拟沙盘与应急调度中心', badge: '多建筑楼层空间热力 · 实时负荷感知 · 突发抢救应急动员演练', category: '资产与库房' };
      case 'user_manual':
        return { title: '五莲县人民医院医学装备管理系统 · 官方使用手册', badge: '全流程业务SOP · 岗位角色指南 · 快捷键与实操问答', category: '档案与系统' };
      case 'regulatory_platforms':
        return { title: '国家与省市监管平台档案库', badge: '生态环境部 · 市场监管总局 · 卫健委等官方系统账号密码 · 官方公文 · 登录经办流水', category: '档案与系统' };
      case 'regulations':
        return { title: '医学工程管理规章制度中心', badge: '国家药监法规 · 院级制度 · PM强检规程 · 临床SOP与应急预案', category: '档案与系统' };
      case 'diagnostics':
        return { title: '系统体检与自动化自检工作台', badge: '全流程业务闭环测试 · 跨表数据一致性审计 · 渲染压测基准', category: '档案与系统' };
      case 'project_concluding':
        return { title: '日照市社会科学专项课题结项专区', badge: '万字实证研究报告 · 仿真结项鉴定书 · 核心论文知网核验', category: '档案与系统' };
      case 'system_ops':
        return { title: '系统与运维综合管理中心', badge: 'AI 大模型配置 · 数据库安全备份 · 前端 UI 更新 · 草料二维码直通', category: '档案与系统' };
      case 'ai_config':
        return { title: 'AI 智能模型与算法引擎配置', badge: 'Google Gemini / 本地私有化模型 / 专科 Prompt / RAG 知识库', category: '档案与系统' };
      case 'database_backup':
        return { title: '数据安全备份与数据库管理配置', badge: '多源数据库连接池 / 定时冷备份 / 全量快照一键灾难恢复', category: '档案与系统' };
      case 'system_update':
        return { title: '系统更新与前端 UI 视觉设计配置', badge: '主题色板定制 / 院区品牌标识 / 热插拔特性开关 / 在线热更新', category: '档案与系统' };
      case 'caoliao_integration':
        return { title: '草料二维码官方数据库联动接口', badge: '阿里云 RDS · 1602个活码 · 现场扫码与医院工单实时联动', category: '档案与系统' };
      case 'caoliao_sync_settings':
        return { title: '草料二维码同步设置', badge: 'OpenAPI 凭据 · API Key · 分类目录映射规则 · 双向闭环', category: '档案与系统' };
      case 'personal_settings':
        return { title: '个人偏好设置', badge: '字体大小 · 交互音效 · 护眼底色与排版偏好', category: '系统设置' };
      default:
        return { title: '设备资产台账', badge: '全院设备资产全息管理', category: '技术资产与库房' };
    }
  };

  const { title } = getTitleInfo();

  return (
    <header className="h-14 flex-none bg-[var(--app-header-bg)] backdrop-blur-md border-b border-[var(--app-border)] px-4 sm:px-6 flex items-center justify-between z-30 shrink-0 gap-3 min-w-0 relative transition-colors duration-200">
      {/* 1. 左侧：返回主页纯图标 + 当前页面主标题 */}
      <div className="flex items-center gap-2 min-w-0 flex-1 overflow-hidden">
        {onGoHome && (
          <button
            type="button"
            onClick={onGoHome}
            title="返回主页"
            aria-label="返回主页"
            className={`w-7 h-7 -ml-1 flex items-center justify-center shrink-0 bg-transparent transition-colors duration-150 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--app-accent)]/35 rounded-[6px] ${
              isHomeActive
                ? 'text-[var(--app-accent)]'
                : 'text-[var(--app-text-muted)] hover:text-[var(--app-text)]'
            }`}
          >
            <Home className="w-[16px] h-[16px]" strokeWidth={1.8} />
          </button>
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

        {/* 移动协同待办与系统预警通知铃铛 */}
        {(onOpenMobileNotifications || onQuickApprovals) && (
          <button
            type="button"
            onClick={onOpenMobileNotifications || onQuickApprovals}
            className="w-8.5 h-8.5 relative rounded-[8px] flex items-center justify-center text-[var(--app-text-secondary)] hover:text-[var(--app-text)] hover:bg-[var(--app-surface-hover)] active:scale-95 transition-all duration-150 cursor-pointer border border-[var(--app-border)] bg-[var(--app-surface)]"
            title={pendingAlertsCount > 0 ? `企业微信/钉钉/PDA即时协同通知 (${pendingAlertsCount}项)` : '全院移动协同通知中心'}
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

        <div className="h-5 w-px bg-[var(--app-border)] hidden sm:block mx-0.5" />

        {/* 4. 用户登录身份与多角色切换 */}
        <UserNavMenu
          currentUser={currentUser}
          onLogout={onLogout}
          onSwitchUser={onSwitchUser}
          masterStaff={masterStaff}
        />
      </div>
    </header>
  );
};
