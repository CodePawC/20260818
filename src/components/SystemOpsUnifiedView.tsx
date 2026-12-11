import React, { useState, useEffect } from 'react';
import { 
  Bot, 
  Database, 
  Palette, 
  Sliders, 
  Cpu, 
  HardDrive, 
  RefreshCw, 
  ShieldCheck, 
  Sparkles, 
  Layers,
  Settings,
  Server,
  ArrowRight,
  QrCode,
  KeyRound,
  Link2,
  Monitor,
  Table2
} from 'lucide-react';
import { AiConfigView } from './AiConfigView';
import { DatabaseBackupView } from './DatabaseBackupView';
import { DatabaseArchitectureView } from './DatabaseArchitectureView';
import { SystemUpdateConfigView } from './SystemUpdateConfigView';
import { CaoliaoIntegrationView } from './CaoliaoIntegrationView';
import { CaoliaoSyncSettingsView } from './CaoliaoSyncSettingsView';
import { CaoliaoWebhookLogsView } from './CaoliaoWebhookLogsView';
import { SystemDiagnosticsView } from './SystemDiagnosticsView';
import { SystemApiKeysOverviewView } from './SystemApiKeysOverviewView';
import { SystemBusinessAuditPanel } from './SystemBusinessAuditPanel';
import { WallboardConfigView } from './wallboard/WallboardConfigView';
import { ActiveTab, AuthUser } from '../types';

interface SystemOpsUnifiedViewProps {
  currentUser?: AuthUser;
  initialSubTab?: 'ai_config' | 'api_keys_overview' | 'business_audit' | 'database_backup' | 'database_architecture' | 'system_update' | 'wallboard_config' | 'caoliao_hub' | 'caoliao_integration' | 'caoliao_sync_settings' | 'caoliao_webhook_logs' | 'diagnostics';
  onNavigateTab?: (tab: ActiveTab) => void;
  onOpenWallboard?: () => void;
  onViewEquipmentDetails?: (item: any, initialTab?: string) => void;
  onUpdateEquipment?: (updatedList: any[]) => void;
  onOpenQrPrint?: (items: any[]) => void;
  onOpenAddEquipment?: () => void;
  equipmentList?: any[];
}

export const SystemOpsUnifiedView: React.FC<SystemOpsUnifiedViewProps> = ({
  currentUser,
  initialSubTab = 'diagnostics',
  onNavigateTab,
  onOpenWallboard,
  onViewEquipmentDetails,
  onUpdateEquipment,
  onOpenQrPrint,
  onOpenAddEquipment,
  equipmentList = []
}) => {
  // 顶层运维支柱 Tab
  const [activeSubTab, setActiveSubTab] = useState<'diagnostics' | 'api_keys_overview' | 'business_audit' | 'ai_config' | 'database_backup' | 'database_architecture' | 'system_update' | 'wallboard_config' | 'caoliao_hub'>(() => {
    if (initialSubTab === 'caoliao_integration' || initialSubTab === 'caoliao_sync_settings' || initialSubTab === 'caoliao_hub' || initialSubTab === 'caoliao_webhook_logs') {
      return 'caoliao_hub';
    }
    return (initialSubTab as any) || 'diagnostics';
  });

  // 草料二维码一体化专区内的子切换：'rds_linkage' (草料双向交互中枢 OpenAPI V2 + 阿里云RDS) vs 'sync_settings' (OpenAPI凭据与22大类映射规则) vs 'webhook_logs' (草料接口报修日志)
  const [caoliaoViewMode, setCaoliaoViewMode] = useState<'sync_settings' | 'rds_linkage' | 'webhook_logs'>(() => {
    if (initialSubTab === 'caoliao_webhook_logs') return 'webhook_logs';
    if (initialSubTab === 'caoliao_sync_settings') return 'sync_settings';
    return 'rds_linkage';
  });

  useEffect(() => {
    if (initialSubTab) {
      if (initialSubTab === 'caoliao_sync_settings') {
        setActiveSubTab('caoliao_hub');
        setCaoliaoViewMode('sync_settings');
      } else if (initialSubTab === 'caoliao_integration' || initialSubTab === 'caoliao_hub') {
        setActiveSubTab('caoliao_hub');
        setCaoliaoViewMode('rds_linkage');
      } else if (initialSubTab === 'caoliao_webhook_logs') {
        setActiveSubTab('caoliao_hub');
        setCaoliaoViewMode('webhook_logs');
      } else {
        setActiveSubTab(initialSubTab as any);
      }
    }
  }, [initialSubTab]);

  const tabsConfig = [
    {
      id: 'diagnostics' as const,
      name: '系统体检与自动化自检',
      badge: '业务闭环 · 一致性审计 · 性能压测',
      icon: ShieldCheck,
      desc: '全流程业务闭环测试、跨表数据一致性审计、长列表检索压力测速与一键自愈修复',
      activeColor: 'border-emerald-600 text-emerald-700 bg-emerald-50/50'
    },
    {
      id: 'api_keys_overview' as const,
      name: '接口与密钥状态总览',
      badge: '4 项 API Key · 状态核查 · 随机密钥',
      icon: KeyRound,
      desc: '集中查看全院对外 API Key 与服务端安全变量的配置状态、适用接口与本地随机密钥生成辅助',
      activeColor: 'border-amber-600 text-amber-800 bg-amber-50/50'
    },
    {
      id: 'business_audit' as const,
      name: '业务变更审计追踪',
      badge: '不可篡改流水 · 前后快照 · 飞检溯源',
      icon: ShieldCheck,
      desc: '持久记录预算批复、维保合同、固定资产变动单、PM完工与效益录入的全量变更前后快照',
      activeColor: 'border-slate-800 text-slate-900 bg-slate-100/70'
    },
    {
      id: 'ai_config' as const,
      name: 'AI 智能模型配置',
      badge: '大模型 / 提示词 / RAG',
      icon: Bot,
      desc: 'Gemini / 本地大模型接入、专科 Prompt 人设与医学知识库检索',
      activeColor: 'border-indigo-600 text-indigo-700 bg-indigo-50/50'
    },
    {
      id: 'database_backup' as const,
      name: '数据备份与灾备',
      badge: '连接池 / 定时备份 / 灾备快照',
      icon: Database,
      desc: 'PostgreSQL / MySQL 集群连接、每日定时全量快照与一键灾难恢复',
      activeColor: 'border-blue-600 text-blue-700 bg-blue-50/50'
    },
    {
      id: 'database_architecture' as const,
      name: '数据库架构与接口字典',
      badge: 'PG16 蓝图 · 定点金额 · SQL 实战',
      icon: Table2,
      desc: '全库 16 张核心关系表 ER 设计、定点金额规范、建库 DDL 拆解、构建后业务 SQL 与 HIS/财务接口字典导出',
      activeColor: 'border-cyan-700 text-cyan-800 bg-cyan-50/50'
    },
    {
      id: 'system_update' as const,
      name: '前端 UI 与系统更新',
      badge: '主题定制 / 特性开关 / 热更新',
      icon: Palette,
      desc: 'UI 主题色板、医院品牌机构定制、功能特性热插拔与版本在线热更新',
      activeColor: 'border-purple-600 text-purple-700 bg-purple-50/50'
    },
    {
      id: 'wallboard_config' as const,
      name: '实时大屏显示配置',
      badge: '名称 / Logo / 配色 / 字体字号',
      icon: Monitor,
      desc: '大屏主副标题、院徽 Logo 图片上传、医工配色方案、远距字体字号与 7×24 投屏运控',
      activeColor: 'border-sky-600 text-sky-700 bg-sky-50/50'
    },
    {
      id: 'caoliao_hub' as const,
      name: '草料双向交互中枢',
      badge: 'OpenAPI V2 写回 · 审批工单联动 · RDS',
      icon: QrCode,
      desc: '以本系统为主库、草料为扫码前端：审批全节点/维修派工/台账/巡检/借用报废受控写回与上行报修闭环',
      activeColor: 'border-teal-600 text-teal-700 bg-teal-50/50'
    }
  ];

  return (
    <div className="w-full min-h-full bg-slate-50/50 pb-12 flex flex-col flex-1">
      {/* 顶部统一控制台导航条 */}
      <div className="w-full bg-white border-b border-slate-200/90 shadow-2xs sticky top-0 z-30">
        <div className="w-full px-4 sm:px-6 lg:px-8 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="p-2 rounded-xl bg-gradient-to-br from-indigo-600 via-blue-600 to-purple-600 text-white shadow-md shadow-indigo-100 flex items-center justify-center">
              <Sliders className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-base sm:text-lg font-bold text-slate-900 tracking-tight">
                  系统与运维管理中心
                </h1>
                <span className="px-2 py-0.5 rounded-full text-[11px] font-bold bg-slate-100 text-slate-700 border border-slate-200">
                  统一运维控制台
                </span>
              </div>
              <p className="text-xs text-slate-500 mt-0.5">
                五莲县人民医院医学装备 AI 智能引擎、多源数据库灾难备份、前端 UI 更新与草料二维码一体化对接
              </p>
            </div>
          </div>

          {/* 状态指示 */}
          <div className="hidden lg:flex items-center gap-3 text-xs text-slate-500">
            <div className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-emerald-50 text-emerald-800 border border-emerald-200 font-medium">
              <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse"></span>
              <span>系统运行正常 · 生产稳定版</span>
            </div>
          </div>
        </div>

        {/* 顶部四大支柱模块切换标签栏（已消除重复） */}
        <div className="w-full px-4 sm:px-6 lg:px-8">
          <div className="flex gap-2 overflow-x-auto pb-0">
            {tabsConfig.map(tab => {
              const isActive = activeSubTab === tab.id;
              const Icon = tab.icon;
              return (
                <button
                  key={tab.id}
                  onClick={() => setActiveSubTab(tab.id)}
                  className={`py-3 px-4 sm:px-5 border-b-2 font-medium text-xs sm:text-sm flex items-center gap-2 transition cursor-pointer whitespace-nowrap ${
                    isActive
                      ? `${tab.activeColor} border-b-2 font-bold shadow-2xs rounded-t-lg`
                      : 'border-transparent text-slate-600 hover:text-slate-900 hover:bg-slate-50/80'
                  }`}
                >
                  <Icon className={`w-4 h-4 ${isActive ? 'text-current' : 'text-slate-400'}`} />
                  <span>{tab.name}</span>
                  <span className={`text-[10px] px-1.5 py-0.5 rounded-md hidden md:inline-block ${
                    isActive ? 'bg-white/90 font-bold shadow-2xs' : 'bg-slate-100 text-slate-500'
                  }`}>
                    {tab.badge}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* 核心内容渲染区 - 采用充满屏幕的视觉效果 */}
      <div className="w-full px-4 sm:px-6 lg:px-8 py-5 sm:py-6 flex-1">
        {activeSubTab === 'diagnostics' && (
          <div className="animate-in fade-in duration-150 w-full">
            <SystemDiagnosticsView 
              equipmentList={equipmentList}
              onUpdateEquipment={onUpdateEquipment}
              onNavigateTab={onNavigateTab}
            />
          </div>
        )}

        {activeSubTab === 'api_keys_overview' && (
          <div className="animate-in fade-in duration-150 w-full">
            <SystemApiKeysOverviewView
              currentUser={currentUser}
              onNavigateTab={onNavigateTab}
              onSwitchOpsSubTab={(sub) => setActiveSubTab(sub)}
            />
          </div>
        )}

        {activeSubTab === 'business_audit' && (
          <div className="animate-in fade-in duration-150 w-full">
            <SystemBusinessAuditPanel />
          </div>
        )}

        {activeSubTab === 'ai_config' && (
          <div className="animate-in fade-in duration-150 w-full">
            <AiConfigView />
          </div>
        )}

        {activeSubTab === 'database_backup' && (
          <div className="animate-in fade-in duration-150 w-full">
            <DatabaseBackupView />
          </div>
        )}

        {activeSubTab === 'database_architecture' && (
          <div className="animate-in fade-in duration-150 w-full">
            <DatabaseArchitectureView />
          </div>
        )}

        {activeSubTab === 'system_update' && (
          <div className="animate-in fade-in duration-150 w-full">
            <SystemUpdateConfigView />
          </div>
        )}

        {activeSubTab === 'wallboard_config' && (
          <div className="animate-in fade-in duration-150 w-full">
            <WallboardConfigView onOpenWallboard={onOpenWallboard} />
          </div>
        )}

        {activeSubTab === 'caoliao_hub' && (
          <div className="animate-in fade-in duration-150 w-full space-y-4">
            {/* 草料二维码一体化子分栏切换 Bar */}
            <div className="bg-white p-2 sm:p-2.5 rounded-xl border border-slate-200 shadow-2xs flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
              <div className="flex items-center gap-1.5 p-1 bg-slate-100 rounded-lg overflow-x-auto">
                <button
                  type="button"
                  onClick={() => setCaoliaoViewMode('rds_linkage')}
                  className={`px-3.5 py-1.5 rounded-md text-xs font-semibold flex items-center gap-2 transition cursor-pointer whitespace-nowrap ${
                    caoliaoViewMode === 'rds_linkage'
                      ? 'bg-white text-slate-900 shadow-xs border border-slate-200'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <Link2 className="w-3.5 h-3.5 text-emerald-600" />
                  <span>草料双向交互中枢 (OpenAPI V2)</span>
                </button>
                <button
                  type="button"
                  onClick={() => setCaoliaoViewMode('sync_settings')}
                  className={`px-3.5 py-1.5 rounded-md text-xs font-semibold flex items-center gap-2 transition cursor-pointer whitespace-nowrap ${
                    caoliaoViewMode === 'sync_settings'
                      ? 'bg-white text-slate-900 shadow-xs border border-slate-200'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <KeyRound className="w-3.5 h-3.5 text-teal-600" />
                  <span>API Key 与 22 大类目录映射</span>
                </button>
                <button
                  type="button"
                  onClick={() => setCaoliaoViewMode('webhook_logs')}
                  className={`px-3.5 py-1.5 rounded-md text-xs font-semibold flex items-center gap-2 transition cursor-pointer whitespace-nowrap ${
                    caoliaoViewMode === 'webhook_logs'
                      ? 'bg-white text-slate-900 shadow-xs border border-slate-200'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <QrCode className="w-3.5 h-3.5 text-rose-600" />
                  <span>接口报修日志与 Webhook 审计</span>
                </button>
              </div>

              <div className="text-xs text-slate-500 hidden md:flex items-center gap-2 px-2 font-medium whitespace-nowrap">
                <span>OpenAPI V2 双向写回 · 阿里云 RDS 专线双通道</span>
              </div>
            </div>

            {/* 子视图呈现 */}
            {caoliaoViewMode === 'sync_settings' ? (
              <CaoliaoSyncSettingsView 
                onNavigateTab={onNavigateTab} 
                onOpenLedgerWithCategory={(categoryNo) => {
                  if (onNavigateTab) {
                    onNavigateTab('ledger');
                  }
                }}
              />
            ) : caoliaoViewMode === 'rds_linkage' ? (
              <CaoliaoIntegrationView 
                equipmentList={equipmentList}
                onViewEquipmentDetails={onViewEquipmentDetails}
                onOpenQrPrint={onOpenQrPrint}
                onOpenAddEquipment={onOpenAddEquipment}
                onEquipmentUpdated={(updatedItems) => {
                  if (onUpdateEquipment && Array.isArray(updatedItems) && updatedItems.length > 0) {
                    const map = new Map(updatedItems.map((e: any) => [e.id, e]));
                    onUpdateEquipment(equipmentList.map((e: any) => map.get(e.id) || e));
                  }
                }}
                onNavigateTab={(tab) => {
                  if (tab === 'caoliao_sync_settings') {
                    setCaoliaoViewMode('sync_settings');
                  } else if (tab === 'caoliao_webhook_logs') {
                    setCaoliaoViewMode('webhook_logs');
                  } else if (onNavigateTab) {
                    onNavigateTab(tab);
                  }
                }}
              />
            ) : (
              <CaoliaoWebhookLogsView
                onNavigateTab={onNavigateTab}
                equipmentList={equipmentList}
              />
            )}
          </div>
        )}
      </div>
    </div>
  );
};
