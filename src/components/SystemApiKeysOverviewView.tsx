import React, { useState, useEffect, useMemo, useCallback } from 'react';
import {
  KeyRound,
  RefreshCw,
  CheckCircle2,
  AlertCircle,
  ShieldCheck,
  Copy,
  Check,
  ArrowUpRight,
  Search,
  Shuffle,
  Lock
} from 'lucide-react';
import type { ActiveTab, AuthUser } from '../types';
import { resolveRoleArchetype } from '../utils/rbacPolicy';

interface SystemKeyStatusItem {
  id: string;
  envName: string;
  category: 'external_api_key' | 'system_security';
  displayName: string;
  moduleName: string;
  purpose: string;
  generationMode: 'vendor_issued' | 'self_generated' | 'platform_injected' | 'auto_fallback';
  generationModeLabel: string;
  configured: boolean;
  statusLevel: 'active' | 'pending' | 'fallback';
  statusLabel: string;
  sourceLabel: string;
  canModifyInUi: boolean;
  configGuide: string;
  endpoints: string[];
  relatedTargetTab?: string;
  relatedSubTab?: string;
  extraNote?: string;
}

interface KeysOverviewPayload {
  checkedAt: string;
  summary: {
    totalExternalApiKeys: number;
    configuredExternalApiKeys: number;
    pendingExternalApiKeys: number;
    totalSystemSecurityParams: number;
  };
  items: SystemKeyStatusItem[];
}

interface SystemApiKeysOverviewViewProps {
  currentUser?: AuthUser;
  onNavigateTab?: (tab: ActiveTab) => void;
  onSwitchOpsSubTab?: (subTab: 'ai_config' | 'caoliao_hub') => void;
}

type GeneratorPreset = 'FIXED_ASSET_ERP_API_KEY' | 'FIXED_ASSET_WEBHOOK_SECRET' | 'AUTH_SESSION_SECRET';

const GENERATOR_PRESETS: Record<
  GeneratorPreset,
  { label: string; prefix: string; byteLength: number; note: string }
> = {
  FIXED_ASSET_ERP_API_KEY: {
    label: '固定资产财务 ERP 访问令牌',
    prefix: 'fa_erp_',
    byteLength: 24,
    note: '配置到平台 Secrets 的 FIXED_ASSET_ERP_API_KEY，并同步给外部财务/国资 ERP 厂商作为 Bearer 令牌。'
  },
  FIXED_ASSET_WEBHOOK_SECRET: {
    label: '固定资产外推 Webhook 签名密钥',
    prefix: 'whsec_',
    byteLength: 24,
    note: '配置到平台 Secrets 的 FIXED_ASSET_WEBHOOK_SECRET，财务接收端使用同密钥校验 X-MedTech-Signature。'
  },
  AUTH_SESSION_SECRET: {
    label: '登录会话签名密钥（可选）',
    prefix: 'sess_',
    byteLength: 32,
    note: '多实例集群部署时配置到 AUTH_SESSION_SECRET；单机部署留空则由服务端自动生成持久化密钥。'
  }
};

function generateSecureRandomToken(prefix: string, byteLength: number): string {
  const bytes = new Uint8Array(byteLength);
  window.crypto.getRandomValues(bytes);
  const hex = Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('');
  return `${prefix}${hex}`;
}

export const SystemApiKeysOverviewView: React.FC<SystemApiKeysOverviewViewProps> = ({
  currentUser,
  onNavigateTab,
  onSwitchOpsSubTab
}) => {
  const isAdmin = useMemo(
    () => Boolean(currentUser && resolveRoleArchetype(currentUser) === 'admin'),
    [currentUser]
  );

  const [data, setData] = useState<KeysOverviewPayload | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);

  const [categoryFilter, setCategoryFilter] = useState<'all' | 'external_api_key' | 'system_security' | 'pending'>('all');
  const [searchKeyword, setSearchKeyword] = useState<string>('');

  // 本地浏览器随机密钥生成辅助工具状态（纯本地生成，绝不上传服务端）
  const [selectedPreset, setSelectedPreset] = useState<GeneratorPreset>('FIXED_ASSET_ERP_API_KEY');
  const [generatedKeys, setGeneratedKeys] = useState<Record<GeneratorPreset, string>>(() => ({
    FIXED_ASSET_ERP_API_KEY: generateSecureRandomToken('fa_erp_', 24),
    FIXED_ASSET_WEBHOOK_SECRET: generateSecureRandomToken('whsec_', 24),
    AUTH_SESSION_SECRET: generateSecureRandomToken('sess_', 32)
  }));
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const fetchOverview = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch('/api/system/integrations/keys-overview');
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json?.success) {
        throw new Error(json?.error || '读取全院接口与密钥状态失败');
      }
      setData({
        checkedAt: json.checkedAt,
        summary: json.summary,
        items: Array.isArray(json.items) ? json.items : []
      });
    } catch (err: any) {
      setError(err?.message || '网络异常，请稍后重试');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (isAdmin) {
      void fetchOverview();
    } else {
      setLoading(false);
    }
  }, [isAdmin, fetchOverview]);

  const filteredItems = useMemo(() => {
    const list = data?.items || [];
    const q = searchKeyword.trim().toLowerCase();
    return list.filter(item => {
      if (categoryFilter === 'external_api_key' && item.category !== 'external_api_key') return false;
      if (categoryFilter === 'system_security' && item.category !== 'system_security') return false;
      if (categoryFilter === 'pending' && item.configured) return false;
      if (q) {
        const hit =
          item.envName.toLowerCase().includes(q) ||
          item.displayName.toLowerCase().includes(q) ||
          item.moduleName.toLowerCase().includes(q) ||
          item.purpose.toLowerCase().includes(q);
        if (!hit) return false;
      }
      return true;
    });
  }, [data, categoryFilter, searchKeyword]);

  const handleCopyText = async (text: string, keyId: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(keyId);
      setTimeout(() => setCopiedId(prev => (prev === keyId ? null : prev)), 2000);
    } catch {
      // ignore clipboard permission errors
    }
  };

  const handleRegeneratePreset = (preset: GeneratorPreset) => {
    const meta = GENERATOR_PRESETS[preset];
    setGeneratedKeys(prev => ({
      ...prev,
      [preset]: generateSecureRandomToken(meta.prefix, meta.byteLength)
    }));
  };

  const handleRegenerateFixedAssetPair = () => {
    setGeneratedKeys(prev => ({
      ...prev,
      FIXED_ASSET_ERP_API_KEY: generateSecureRandomToken('fa_erp_', 24),
      FIXED_ASSET_WEBHOOK_SECRET: generateSecureRandomToken('whsec_', 24)
    }));
  };

  if (!isAdmin) {
    return (
      <div className="bg-white rounded-xl border border-slate-200 p-8 text-center space-y-3">
        <div className="w-10 h-10 rounded-lg bg-slate-100 text-slate-500 flex items-center justify-center mx-auto">
          <Lock className="w-5 h-5" />
        </div>
        <h2 className="text-sm font-semibold text-slate-900">仅系统管理员可查看全院 API Key 与密钥状态总览</h2>
        <p className="text-xs text-slate-500 max-w-md mx-auto">
          为防止外部对接信息泄露，当前账号不具备运维安全总览权限。请联系信息科或设备科系统管理员登录查看。
        </p>
      </div>
    );
  }

  const activePresetMeta = GENERATOR_PRESETS[selectedPreset];
  const activeGeneratedValue = generatedKeys[selectedPreset];
  const fixedAssetEnvSnippet = `FIXED_ASSET_ERP_API_KEY="${generatedKeys.FIXED_ASSET_ERP_API_KEY}"\nFIXED_ASSET_WEBHOOK_SECRET="${generatedKeys.FIXED_ASSET_WEBHOOK_SECRET}"`;

  return (
    <div className="space-y-5">
      {/* 顶部标题栏 */}
      <div className="bg-white rounded-xl border border-slate-200 p-5 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="space-y-1">
          <h2 className="text-base font-bold text-slate-900 tracking-tight">
            全院 API Key 与安全密钥状态总览
          </h2>
          <p className="text-xs text-slate-500">
            集中核查全系统外部对接 API Key 与服务端安全变量的配置状态、适用接口及轮换指引。页面严格不回传、不展示任何服务端明文密钥。
          </p>
        </div>

        <div className="flex items-center gap-3 shrink-0">
          {data?.checkedAt && (
            <span className="text-xs text-slate-500 font-mono tabular-nums whitespace-nowrap">
              核查时间 {data.checkedAt}
            </span>
          )}
          <button
            type="button"
            onClick={() => void fetchOverview()}
            disabled={loading}
            className="px-3.5 py-2 text-xs font-semibold text-slate-700 bg-white hover:bg-slate-50 border border-slate-200 rounded-lg inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            刷新状态
          </button>
        </div>
      </div>

      {/* 4 项核心汇总 KPI */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="bg-white p-4 rounded-xl border border-slate-200">
          <div className="text-xs text-slate-500">对外 API Key 总数</div>
          <div className="mt-1.5 text-2xl font-bold font-mono tabular-nums text-slate-900">
            {data ? data.summary.totalExternalApiKeys : '--'}
          </div>
          <div className="mt-1 text-[11px] text-slate-400">
            AI · 草料二维码 · 固定资产 ERP 双向通道
          </div>
        </div>
        <div className="bg-white p-4 rounded-xl border border-slate-200">
          <div className="text-xs text-slate-500">已配置生效（对外）</div>
          <div className="mt-1.5 text-2xl font-bold font-mono tabular-nums text-emerald-700">
            {data
              ? `${data.summary.configuredExternalApiKeys} / ${data.summary.totalExternalApiKeys}`
              : '--'}
          </div>
          <div className="mt-1 text-[11px] text-slate-400">
            服务端已读取有效凭证
          </div>
        </div>
        <div className="bg-white p-4 rounded-xl border border-slate-200">
          <div className="text-xs text-slate-500">待配置项（对外）</div>
          <div className="mt-1.5 text-2xl font-bold font-mono tabular-nums text-amber-700">
            {data ? data.summary.pendingExternalApiKeys : '--'}
          </div>
          <div className="mt-1 text-[11px] text-slate-400">
            接入对应外部系统前需在 Secrets 补充
          </div>
        </div>
        <div className="bg-white p-4 rounded-xl border border-slate-200">
          <div className="text-xs text-slate-500">系统内部安全参数</div>
          <div className="mt-1.5 text-2xl font-bold font-mono tabular-nums text-slate-800">
            {data ? data.summary.totalSystemSecurityParams : '--'}
          </div>
          <div className="mt-1 text-[11px] text-slate-400">
            会话签名与默认口令（可选配置）
          </div>
        </div>
      </div>

      {/* 全院密钥清单主表 */}
      <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
        <div className="p-4 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg overflow-x-auto">
            {[
              { id: 'all' as const, label: `全部项目 (${data?.items.length || 0})` },
              {
                id: 'external_api_key' as const,
                label: `对外 API Key (${data?.summary.totalExternalApiKeys || 0})`
              },
              {
                id: 'system_security' as const,
                label: `系统安全参数 (${data?.summary.totalSystemSecurityParams || 0})`
              },
              {
                id: 'pending' as const,
                label: `待配置 (${data?.summary.pendingExternalApiKeys || 0})`
              }
            ].map(tab => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setCategoryFilter(tab.id)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  categoryFilter === tab.id
                    ? 'bg-white text-slate-900 shadow-2xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <div className="relative w-full sm:w-64">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchKeyword}
              onChange={e => setSearchKeyword(e.target.value)}
              placeholder="搜索环境变量名、模块或用途..."
              className="w-full pl-8 pr-3 py-1.5 text-xs border border-slate-200 rounded-lg focus:outline-none focus:border-blue-500"
            />
          </div>
        </div>

        {error ? (
          <div className="p-6 text-xs text-rose-700 bg-rose-50/50 flex items-center justify-between">
            <span>{error}</span>
            <button
              type="button"
              onClick={() => void fetchOverview()}
              className="px-3 py-1.5 bg-white border border-rose-200 rounded-lg font-medium text-rose-700 cursor-pointer"
            >
              重新加载
            </button>
          </div>
        ) : loading && !data ? (
          <div className="p-6 space-y-3">
            {Array.from({ length: 4 }).map((_, idx) => (
              <div key={idx} className="h-14 rounded-lg bg-slate-100 animate-pulse" />
            ))}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left border-collapse">
              <thead className="bg-slate-50 text-slate-600 font-semibold border-b border-slate-200">
                <tr>
                  <th className="py-3 px-4">环境变量名与所属模块</th>
                  <th className="py-3 px-3">业务用途与关联接口</th>
                  <th className="py-3 px-3">生成与配置方式</th>
                  <th className="py-3 px-3">当前状态</th>
                  <th className="py-3 px-4 text-right">关联操作</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {filteredItems.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="py-10 text-center text-slate-400">
                      暂无符合筛选条件的密钥配置记录
                    </td>
                  </tr>
                ) : (
                  filteredItems.map(item => (
                    <tr key={item.id} className="hover:bg-slate-50/70 transition-colors align-top">
                      <td className="py-3.5 px-4 min-w-[230px]">
                        <div className="flex items-center gap-2">
                          <span className="font-mono font-semibold text-slate-900">
                            {item.envName}
                          </span>
                          <button
                            type="button"
                            onClick={() => void handleCopyText(item.envName, `env-${item.id}`)}
                            title="复制环境变量名"
                            className="text-slate-400 hover:text-slate-700 cursor-pointer"
                          >
                            {copiedId === `env-${item.id}` ? (
                              <Check className="w-3.5 h-3.5 text-emerald-600" />
                            ) : (
                              <Copy className="w-3.5 h-3.5" />
                            )}
                          </button>
                        </div>
                        <div className="text-slate-700 font-medium mt-0.5">{item.displayName}</div>
                        <div className="text-[11px] text-slate-500 mt-0.5">
                          {item.category === 'external_api_key' ? '对外 API Key' : '系统安全参数'} · {item.moduleName}
                        </div>
                      </td>

                      <td className="py-3.5 px-3 max-w-md">
                        <div className="text-slate-700 leading-relaxed">{item.purpose}</div>
                        <div className="mt-1.5 text-[11px] font-mono text-slate-500 space-y-0.5">
                          {item.endpoints.map(ep => (
                            <div key={ep}>{ep}</div>
                          ))}
                        </div>
                        {item.extraNote && (
                          <div className="mt-1.5 text-[11px] text-slate-500">{item.extraNote}</div>
                        )}
                      </td>

                      <td className="py-3.5 px-3 max-w-xs">
                        <div className="font-medium text-slate-800">{item.generationModeLabel}</div>
                        <div className="text-[11px] text-slate-500 mt-0.5">
                          当前来源：{item.sourceLabel}
                        </div>
                        <div className="text-[11px] text-slate-500 mt-1 leading-relaxed">
                          {item.configGuide}
                        </div>
                      </td>

                      <td className="py-3.5 px-3 whitespace-nowrap">
                        <div
                          className={`inline-flex items-center gap-1.5 font-semibold ${
                            item.statusLevel === 'active'
                              ? 'text-emerald-700'
                              : item.statusLevel === 'pending'
                              ? 'text-amber-700'
                              : 'text-slate-600'
                          }`}
                        >
                          {item.statusLevel === 'active' ? (
                            <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                          ) : item.statusLevel === 'pending' ? (
                            <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                          ) : (
                            <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
                          )}
                          <span>{item.statusLabel}</span>
                        </div>
                        <div className="text-[11px] text-slate-400 mt-1">
                          仅限服务端 Secrets 修改
                        </div>
                      </td>

                      <td className="py-3.5 px-4 text-right whitespace-nowrap space-x-1.5">
                        {(item.envName === 'FIXED_ASSET_ERP_API_KEY' ||
                          item.envName === 'FIXED_ASSET_WEBHOOK_SECRET' ||
                          item.envName === 'AUTH_SESSION_SECRET') && (
                          <button
                            type="button"
                            onClick={() => setSelectedPreset(item.envName as GeneratorPreset)}
                            className="px-2.5 py-1 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-md inline-flex items-center gap-1 whitespace-nowrap cursor-pointer"
                          >
                            <KeyRound className="w-3 h-3" />
                            生成随机值
                          </button>
                        )}
                        {item.relatedTargetTab && onNavigateTab && (
                          <button
                            type="button"
                            onClick={() => onNavigateTab(item.relatedTargetTab as ActiveTab)}
                            className="px-2.5 py-1 text-xs font-medium text-blue-700 bg-blue-50 hover:bg-blue-100 rounded-md inline-flex items-center gap-1 whitespace-nowrap cursor-pointer"
                          >
                            前往对接页
                            <ArrowUpRight className="w-3 h-3" />
                          </button>
                        )}
                        {item.relatedSubTab && onSwitchOpsSubTab && (
                          <button
                            type="button"
                            onClick={() =>
                              onSwitchOpsSubTab(item.relatedSubTab as 'ai_config' | 'caoliao_hub')
                            }
                            className="px-2.5 py-1 text-xs font-medium text-blue-700 bg-blue-50 hover:bg-blue-100 rounded-md inline-flex items-center gap-1 whitespace-nowrap cursor-pointer"
                          >
                            前往模块
                            <ArrowUpRight className="w-3 h-3" />
                          </button>
                        )}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* 本地高强度随机密钥生成辅助区（纯客户端 Web Crypto，不经网络、不覆盖服务端） */}
      <div className="bg-white rounded-xl border border-slate-200 p-5 space-y-4">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 border-b border-slate-200 pb-3.5">
          <div>
            <h3 className="text-sm font-bold text-slate-900">
              本地高强度随机密钥生成辅助工具
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              全部随机密钥均在您当前浏览器本地生成，不会上传或写入服务端。生成后请复制到运行平台的 Secrets / 环境变量面板生效，并同步交付外部财务厂商。
            </p>
          </div>
          <button
            type="button"
            onClick={handleRegenerateFixedAssetPair}
            className="px-3 py-1.5 text-xs font-semibold text-slate-700 bg-white hover:bg-slate-50 border border-slate-200 rounded-lg inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Shuffle className="w-3.5 h-3.5" />
            重新生成财务 ERP 双密钥
          </button>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          {/* 左侧：单密钥生成与复制 */}
          <div className="space-y-3">
            <div className="flex items-center gap-1.5 flex-wrap">
              {(Object.keys(GENERATOR_PRESETS) as GeneratorPreset[]).map(preset => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => setSelectedPreset(preset)}
                  className={`px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    selectedPreset === preset
                      ? 'bg-slate-900 text-white border-slate-900'
                      : 'bg-white text-slate-600 border-slate-200 hover:text-slate-900'
                  }`}
                >
                  {preset}
                </button>
              ))}
            </div>

            <div className="space-y-1.5">
              <div className="text-xs font-semibold text-slate-800">{activePresetMeta.label}</div>
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  readOnly
                  value={activeGeneratedValue}
                  className="flex-1 min-w-0 px-3 py-2 text-xs font-mono tabular-nums bg-slate-50 border border-slate-200 rounded-lg text-slate-900 select-all"
                />
                <button
                  type="button"
                  onClick={() => handleRegeneratePreset(selectedPreset)}
                  className="px-3 py-2 text-xs font-medium text-slate-700 bg-white hover:bg-slate-50 border border-slate-200 rounded-lg inline-flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Shuffle className="w-3.5 h-3.5" />
                  换一个
                </button>
                <button
                  type="button"
                  onClick={() => void handleCopyText(activeGeneratedValue, `gen-${selectedPreset}`)}
                  className="px-3 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg inline-flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  {copiedId === `gen-${selectedPreset}` ? (
                    <>
                      <Check className="w-3.5 h-3.5" />
                      已复制
                    </>
                  ) : (
                    <>
                      <Copy className="w-3.5 h-3.5" />
                      复制密钥
                    </>
                  )}
                </button>
              </div>
              <p className="text-[11px] text-slate-500 leading-relaxed">{activePresetMeta.note}</p>
            </div>
          </div>

          {/* 右侧：固定资产财务双密钥配置片段与三步上线说明 */}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-slate-800">
                固定资产财务 ERP 环境变量配置片段（可直接粘贴至 .env / Secrets）
              </span>
              <button
                type="button"
                onClick={() => void handleCopyText(fixedAssetEnvSnippet, 'env-snippet')}
                className="text-xs font-medium text-blue-700 hover:text-blue-900 inline-flex items-center gap-1 whitespace-nowrap cursor-pointer"
              >
                {copiedId === 'env-snippet' ? (
                  <>
                    <Check className="w-3.5 h-3.5 text-emerald-600" />
                    已复制片段
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5" />
                    复制配置片段
                  </>
                )}
              </button>
            </div>
            <pre className="p-3 rounded-lg bg-slate-900 text-slate-100 text-[11px] font-mono overflow-x-auto leading-relaxed">
              {fixedAssetEnvSnippet}
            </pre>
            <div className="text-[11px] text-slate-500 leading-relaxed space-y-0.5">
              <div>1. 将上述两个键值对添加到运行平台的 Secrets 或服务端环境变量并重启服务；</div>
              <div>2. 返回本页点击「刷新状态」，确认两项均变为“已配置生效”；</div>
              <div>3. 将两个密钥通过线下安全通道交付财务/国资 ERP 厂商完成双端配置。</div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
