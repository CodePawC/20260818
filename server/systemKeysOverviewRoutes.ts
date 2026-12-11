import express from 'express';
import fs from 'fs';
import path from 'path';
import { resolveCaoliaoV2ApiKey } from './caoliaoOpenApiV2';
import { resolveRoleArchetype, type UserIdentityLike } from '../src/utils/rbacPolicy';

export interface SystemKeysOverviewRoutesDeps {
  dataDir: string;
  requireRbac: (
    checkFn: (user: UserIdentityLike | null) => boolean,
    actionLabel: string
  ) => express.RequestHandler;
  loadCaoliaoSyncConfig: () => { apiKey?: string; enabled?: boolean };
}

export interface SystemKeyStatusItem {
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

function isAdminOnly(user: UserIdentityLike | null): boolean {
  if (!user) return false;
  return resolveRoleArchetype(user) === 'admin';
}

function readFixedAssetConfigSummary(dataDir: string): {
  enabled: boolean;
  erpSystemName: string;
  webhookHost: string;
  autoPushOnCommissioned: boolean;
} {
  try {
    const filePath = path.join(dataDir, 'fixed_asset_inbound_store.json');
    if (fs.existsSync(filePath)) {
      const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8'));
      const cfg = parsed?.config || {};
      let webhookHost = '';
      if (typeof cfg.webhookUrl === 'string' && cfg.webhookUrl.trim()) {
        try {
          webhookHost = new URL(cfg.webhookUrl.trim()).host;
        } catch {
          webhookHost = '';
        }
      }
      return {
        enabled: Boolean(cfg.enabled),
        erpSystemName: String(cfg.erpSystemName || '医院财务 ERP / 国有资产管理系统'),
        webhookHost,
        autoPushOnCommissioned: Boolean(cfg.autoPushOnCommissioned)
      };
    }
  } catch {
    // ignore read failure and return defaults
  }
  return {
    enabled: false,
    erpSystemName: '医院财务 ERP / 国有资产管理系统',
    webhookHost: '',
    autoPushOnCommissioned: false
  };
}

export function registerSystemKeysOverviewRoutes(
  app: express.Express,
  deps: SystemKeysOverviewRoutesDeps
): void {
  const { dataDir, requireRbac, loadCaoliaoSyncConfig } = deps;

  // 仅返回各接口密钥与安全变量的“配置状态与元数据”，严格禁止返回任何明文或前缀片段
  app.get(
    '/api/system/integrations/keys-overview',
    requireRbac(isAdminOnly, '查看全院 API Key 与安全密钥状态总览'),
    (_req, res) => {
      try {
        const geminiRaw = String(process.env.GEMINI_API_KEY || '').trim();
        const geminiConfigured = Boolean(geminiRaw) && geminiRaw !== 'MY_GEMINI_API_KEY';

        const caoliaoCfg = loadCaoliaoSyncConfig();
        const caoliaoResolved = resolveCaoliaoV2ApiKey(caoliaoCfg?.apiKey);
        const caoliaoConfigured = Boolean(caoliaoResolved.apiKey);

        const erpKeyConfigured = Boolean(String(process.env.FIXED_ASSET_ERP_API_KEY || '').trim());
        const webhookSecretConfigured = Boolean(String(process.env.FIXED_ASSET_WEBHOOK_SECRET || '').trim());

        const authSessionEnvConfigured = Boolean(String(process.env.AUTH_SESSION_SECRET || '').trim());
        const authDefaultPwdConfigured = Boolean(String(process.env.AUTH_DEFAULT_PASSWORD || '').trim());

        const faSummary = readFixedAssetConfigSummary(dataDir);

        const items: SystemKeyStatusItem[] = [
          {
            id: 'gemini_api_key',
            envName: 'GEMINI_API_KEY',
            category: 'external_api_key',
            displayName: 'AI 智能识别与推理服务密钥',
            moduleName: 'AI 诊断 · 发票/合同 OCR · 法规检索',
            purpose: '驱动服务端电子发票解析、设备故障排查建议、合同与合规文档智能分析。',
            generationMode: 'platform_injected',
            generationModeLabel: '平台密钥面板注入',
            configured: geminiConfigured,
            statusLevel: geminiConfigured ? 'active' : 'pending',
            statusLabel: geminiConfigured ? '已配置生效' : '未配置',
            sourceLabel: geminiConfigured ? '运行平台 Secrets / 环境变量' : '尚未注入环境变量',
            canModifyInUi: false,
            configGuide: '在运行平台的 Secrets / 环境变量管理面板配置 GEMINI_API_KEY，禁止写入前端代码。',
            endpoints: [
              'POST /api/ai/analyze',
              'POST /api/invoices/parse-pdf',
              'POST /api/regulatory/search'
            ],
            relatedSubTab: 'ai_config'
          },
          {
            id: 'caoliao_api_key',
            envName: 'CAOLIAO_API_KEY',
            category: 'external_api_key',
            displayName: '草料二维码开放平台 V2 密钥',
            moduleName: '草料双向交互中枢 · 标签批量建码',
            purpose: '用于调用草料 OpenAPI V2 批量生成设备二维码、同步 22 大类模板与导出印刷标签。',
            generationMode: 'vendor_issued',
            generationModeLabel: '草料开放平台签发 (clk_ 开头)',
            configured: caoliaoConfigured,
            statusLevel: caoliaoConfigured ? 'active' : 'pending',
            statusLabel: caoliaoConfigured ? '已配置生效' : '未配置',
            sourceLabel:
              caoliaoResolved.source === 'env'
                ? '服务端环境变量 CAOLIAO_API_KEY'
                : caoliaoResolved.source === 'config'
                ? '草料同步持久化配置'
                : '尚未配置',
            canModifyInUi: false,
            configGuide: '登录草料二维码开放平台获取 clk_ 开头的 API Key，推荐配置到环境变量 CAOLIAO_API_KEY。',
            endpoints: [
              'GET /api/caoliao/openapi/status',
              'POST /api/caoliao/openapi/mint-batch',
              'POST /api/caoliao/openapi/preview-labels'
            ],
            relatedSubTab: 'caoliao_hub'
          },
          {
            id: 'fixed_asset_erp_api_key',
            envName: 'FIXED_ASSET_ERP_API_KEY',
            category: 'external_api_key',
            displayName: '固定资产财务/国资 ERP 访问令牌',
            moduleName: '固定资产入库与财务接口',
            purpose: '供外部财务/国资系统（用友、望海、久其等）拉取待入账队列及回写正式国资卡片号、会计凭证号。',
            generationMode: 'self_generated',
            generationModeLabel: '医院自生成并与财务厂商共享',
            configured: erpKeyConfigured,
            statusLevel: erpKeyConfigured ? 'active' : 'pending',
            statusLabel: erpKeyConfigured ? '已配置生效' : '未配置（仅限院内会话手工回写）',
            sourceLabel: erpKeyConfigured ? '服务端环境变量 FIXED_ASSET_ERP_API_KEY' : '未配置环境变量',
            canModifyInUi: false,
            configGuide:
              '使用下方“本地随机密钥生成工具”生成 32 位以上随机令牌，填入平台 Secrets 的 FIXED_ASSET_ERP_API_KEY，并将同值交付财务 ERP 厂商作为 Bearer 令牌。',
            endpoints: [
              'GET /api/external/fixed-assets/inbound-queue',
              'POST /api/external/fixed-assets/inbound-callback'
            ],
            relatedTargetTab: 'budget_management',
            extraNote: `当前目标财务系统：${faSummary.erpSystemName}`
          },
          {
            id: 'fixed_asset_webhook_secret',
            envName: 'FIXED_ASSET_WEBHOOK_SECRET',
            category: 'external_api_key',
            displayName: '固定资产入库单外推 Webhook 签名密钥',
            moduleName: '固定资产入库与财务接口',
            purpose: '本系统向外部财务 ERP 主动推送固定资产入库单时，用于生成防篡改 HMAC-SHA256 请求头签名。',
            generationMode: 'self_generated',
            generationModeLabel: '医院自生成并与财务厂商共享',
            configured: webhookSecretConfigured,
            statusLevel: webhookSecretConfigured ? 'active' : 'pending',
            statusLabel: webhookSecretConfigured ? '已配置生效' : '未配置（推送将不附带签名头）',
            sourceLabel: webhookSecretConfigured ? '服务端环境变量 FIXED_ASSET_WEBHOOK_SECRET' : '未配置环境变量',
            canModifyInUi: false,
            configGuide:
              '使用下方生成工具创建随机签名密钥，填入平台 Secrets 的 FIXED_ASSET_WEBHOOK_SECRET，财务接收端使用同密钥校验 X-MedTech-Signature。',
            endpoints: ['POST /api/fixed-asset-inbound/vouchers/:id/push'],
            relatedTargetTab: 'budget_management',
            extraNote: faSummary.webhookHost
              ? `外推通道${faSummary.enabled ? '已启用' : '未启用'} · 目标主机 ${faSummary.webhookHost}${
                  faSummary.autoPushOnCommissioned ? ' · 验收放行后自动推送' : ''
                }`
              : '尚未配置外部财务 HTTPS Webhook 接收地址'
          },
          {
            id: 'auth_session_secret',
            envName: 'AUTH_SESSION_SECRET',
            category: 'system_security',
            displayName: '登录会话签名密钥',
            moduleName: '身份认证与权限中心',
            purpose: '对院内用户登录态 Cookie 进行完整性签名，防止会话伪造。',
            generationMode: 'auto_fallback',
            generationModeLabel: '可选配置（未配自动持久化生成）',
            configured: authSessionEnvConfigured,
            statusLevel: authSessionEnvConfigured ? 'active' : 'fallback',
            statusLabel: authSessionEnvConfigured ? '环境变量已配置' : '系统已自动生成本地持久化密钥',
            sourceLabel: authSessionEnvConfigured ? '服务端环境变量 AUTH_SESSION_SECRET' : '服务端自动持久化密钥文件',
            canModifyInUi: false,
            configGuide: '多实例集群部署时建议在环境变量中显式配置统一密钥；单机部署会自动安全生成。',
            endpoints: ['POST /api/auth/login', 'GET /api/auth/me']
          },
          {
            id: 'auth_default_password',
            envName: 'AUTH_DEFAULT_PASSWORD',
            category: 'system_security',
            displayName: '新账号服务端默认初始口令',
            moduleName: '身份认证与权限中心',
            purpose: '新创建医院工号账号时的初始登录口令来源（可选）。',
            generationMode: 'self_generated',
            generationModeLabel: '可选服务端环境变量',
            configured: authDefaultPwdConfigured,
            statusLevel: authDefaultPwdConfigured ? 'active' : 'fallback',
            statusLabel: authDefaultPwdConfigured ? '环境变量已配置' : '使用内置合规默认策略',
            sourceLabel: authDefaultPwdConfigured ? '服务端环境变量 AUTH_DEFAULT_PASSWORD' : '未显式覆盖',
            canModifyInUi: false,
            configGuide: '如需统一指定新账号初始密码，可在部署环境变量中配置，首次登录后强制引导用户修改。',
            endpoints: ['POST /api/auth/users', 'POST /api/auth/change-password']
          }
        ];

        const externalKeys = items.filter(i => i.category === 'external_api_key');
        const securityParams = items.filter(i => i.category === 'system_security');

        res.json({
          success: true,
          checkedAt: new Date().toISOString().slice(0, 19).replace('T', ' '),
          summary: {
            totalExternalApiKeys: externalKeys.length,
            configuredExternalApiKeys: externalKeys.filter(i => i.configured).length,
            pendingExternalApiKeys: externalKeys.filter(i => !i.configured).length,
            totalSystemSecurityParams: securityParams.length
          },
          items
        });
      } catch (err: any) {
        res.status(500).json({ success: false, error: err?.message || '获取密钥状态总览失败' });
      }
    }
  );
}
