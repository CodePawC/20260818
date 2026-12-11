import type express from 'express';
import type mysql from 'mysql2/promise';
import type { MedicalEquipment, StaffPersonMaster, CaoliaoSyncConfig } from '../src/types';
import type {
  CaoliaoDispatchNotifyConfig,
  CaoliaoDispatchNotifyLog,
  CaoliaoDispatchNotifyRecipient,
  CaoliaoNotificationChannel
} from '../src/types/caoliaoMemberTypes';
import type {
  CaoliaoWritebackScenario,
  CaoliaoWritebackMode,
  CaoliaoWritebackStatus
} from '../src/types/caoliaoBidirectionalTypes';
import {
  DEFAULT_MEDICAL_CAOLIAO_CATEGORY_ID,
  DEFAULT_MEDICAL_CAOLIAO_DIRECTORY,
  DEFAULT_MEDICAL_TEMPLATE_ID,
  resolveCaoliaoV2ApiKey,
  isNumericCaoliaoId,
  getCaoliaoV2Status,
  getTemplateSchemaCached,
  prevalidateEquipmentCodes,
  createEquipmentCodesBatch,
  previewCaoliaoLabels,
  exportCaoliaoLabels,
  listCaoliaoCreateTargets,
  listCaoliaoTemplateSubcodes,
  getCaoliaoSubcodeDetail,
  pushMembersToCaoliaoV1,
  listCaoliaoFormsV2,
  getCaoliaoFormTemplateV2,
  createCaoliaoDispatchFormV2,
  fetchCaoliaoFormRecordsV2,
  DISPATCH_NOTIFY_FORM_FIELDS
} from './caoliaoOpenApiV2';
import {
  CaoliaoWritebackStore,
  mergeWritebackPolicy,
  mergeScenarioRoutes,
  buildOpenApiCapabilitySnapshot,
  buildWorkOrderWritebackInput
} from './caoliaoWritebackEngine';
import {
  CaoliaoMemberStore,
  CHANNEL_LABEL_MAP,
  formatAtMentionLine,
  isValidMainlandMobile,
  normalizeMobilePhone
} from './caoliaoMemberStore';
import {
  UserIdentityLike,
  resolveRoleArchetype,
  canAddEquipmentByPolicy
} from '../src/utils/rbacPolicy';

export interface CaoliaoOpenApiRouterDeps {
  getEquipment: () => MedicalEquipment[];
  setEquipment: (next: MedicalEquipment[]) => void;
  getStaff: () => StaffPersonMaster[];
  getWorkOrders: () => any[];
  getRdsPool: () => mysql.Pool;
  loadCaoliaoSyncConfig: () => CaoliaoSyncConfig;
  saveCaoliaoSyncConfig: (cfg: CaoliaoSyncConfig) => void;
  caoliaoWritebackStore: CaoliaoWritebackStore;
  caoliaoMemberStore: CaoliaoMemberStore;
  enqueueCaoliaoDomainWriteback: (
    input: Omit<Parameters<CaoliaoWritebackStore['enqueueAndExecute']>[0], 'policy' | 'scenarioRoutes' | 'configApiKey'>
  ) => Promise<any>;
  createAndBroadcastStakeholderDispatchNotice: (
    workOrder: any,
    recipient: { role: 'dept_director' | 'reporter'; roleLabel: string; name: string; phone?: string },
    options: {
      engineerName?: string;
      dispatcherName?: string;
      notes?: string;
      isPreDispatch?: boolean;
      isOutsourced?: boolean;
      externalPartner?: string;
      channelsLabel?: string;
    }
  ) => any;
  requireRbac: (
    checkFn: (user: UserIdentityLike | null) => boolean,
    actionLabel: string
  ) => express.RequestHandler;
  extractRequestUser: (req: express.Request) => UserIdentityLike | null;
  safeDecodeHeader: (val: unknown) => string;
}

export interface CaoliaoDispatchNotifyCallbackParams {
  workOrder: any;
  triggerStage: 'pre_dispatch' | 'dispatch' | 'manual_resend';
  operatorName: string;
  isOutsourced?: boolean;
  externalPartner?: string;
  notes?: string;
  notifyConfig?: CaoliaoDispatchNotifyConfig;
}

export function registerCaoliaoOpenApiRoutes(
  app: express.Express,
  deps: CaoliaoOpenApiRouterDeps
): {
  executeCaoliaoDispatchNotifyCallback: (
    params: CaoliaoDispatchNotifyCallbackParams
  ) => Promise<{ log: CaoliaoDispatchNotifyLog; writebackTask: any }>;
} {
  const {
    getEquipment,
    setEquipment,
    getStaff,
    getWorkOrders,
    getRdsPool,
    loadCaoliaoSyncConfig,
    saveCaoliaoSyncConfig,
    caoliaoWritebackStore,
    caoliaoMemberStore,
    enqueueCaoliaoDomainWriteback,
    createAndBroadcastStakeholderDispatchNotice,
    requireRbac,
    extractRequestUser,
    safeDecodeHeader
  } = deps;

  // 加固：仅允许已登录且非外部供应商角色的院内人员执行草料双向写回、生码打印与成员同步操作
  const canOperateBidirectionalSync = (user: UserIdentityLike | null): boolean =>
    Boolean(user) && resolveRoleArchetype(user) !== 'vendor';

  // ==================== 17.10 草料 OpenAPI V2 建码与官方标牌打印闭环 API ====================

  // 17.10.1 获取 OpenAPI V2 连接状态、今日建码额度与可建码模板清单
  app.get('/api/caoliao/v2/status', async (_req, res) => {
    try {
      const cfg = loadCaoliaoSyncConfig();
      const { apiKey, source } = resolveCaoliaoV2ApiKey(cfg.apiKey);
      if (!apiKey) {
        return res.json({
          success: true,
          configured: false,
          source: 'none',
          message: '尚未配置草料 OpenAPI V2 密钥（CAOLIAO_API_KEY）',
          templates: [
            { templateId: '131886095', name: '医疗设备（默认模板）', coding: 'qSwF80M', webUrl: '' }
          ]
        });
      }

      const status = await getCaoliaoV2Status(apiKey);
      res.json({
        success: true,
        configured: true,
        source,
        ...status
      });
    } catch (err: any) {
      res.status(502).json({
        success: false,
        configured: true,
        error: err.message || '无法连接草料开放平台 OpenAPI V2'
      });
    }
  });

  // 17.10.2 批量建码预校验（零写入，检查字段映射并生成 30 分钟有效的 plan_id）
  app.post('/api/caoliao/v2/prevalidate', requireRbac(canAddEquipmentByPolicy, '草料建码字段预校验'), async (req, res) => {
    try {
      const cfg = loadCaoliaoSyncConfig();
      const { apiKey } = resolveCaoliaoV2ApiKey(cfg.apiKey);
      if (!apiKey) {
        return res.status(400).json({
          success: false,
          code: 'API_KEY_MISSING',
          error: '尚未配置草料 OpenAPI V2 密钥，请在「草料集成 -> 接口密钥配置」中填入以 clk_ 开头的密钥，或配置环境变量 CAOLIAO_API_KEY'
        });
      }

      const { equipmentIds, equipmentItems, templateId, categoryId } = req.body || {};
      let targets: Partial<MedicalEquipment>[] = [];

      if (Array.isArray(equipmentIds) && equipmentIds.length > 0) {
        const idSet = new Set(equipmentIds.map((x: any) => String(x)));
        targets = getEquipment().filter((e) => idSet.has(e.id));
      } else if (Array.isArray(equipmentItems) && equipmentItems.length > 0) {
        targets = equipmentItems;
      }

      if (targets.length === 0) {
        return res.status(400).json({ success: false, error: '未找到待预校验的设备台账记录' });
      }
      if (targets.length > 100) {
        return res.status(400).json({ success: false, error: '单次最多预校验 100 台设备' });
      }

      const resolvedCategoryId =
        typeof categoryId === 'number' && categoryId > 0
          ? categoryId
          : Number((cfg as any).defaultCategoryId) || DEFAULT_MEDICAL_CAOLIAO_CATEGORY_ID;

      const result = await prevalidateEquipmentCodes({
        equipments: targets,
        templateId: String(templateId || (cfg as any).defaultTemplateId || DEFAULT_MEDICAL_TEMPLATE_ID),
        categoryId: resolvedCategoryId,
        savePlan: true,
        apiKey
      });

      res.json({ success: true, data: result });
    } catch (err: any) {
      res.status(400).json({ success: false, error: err.message || '预校验失败' });
    }
  });

  // 17.10.3 一键正式生码并自动回绑院内台账（单台/批量最多100台）
  app.post('/api/caoliao/v2/create-codes', requireRbac(canAddEquipmentByPolicy, '调用草料正式生码'), async (req, res) => {
    try {
      const cfg = loadCaoliaoSyncConfig();
      const { apiKey } = resolveCaoliaoV2ApiKey(cfg.apiKey);
      if (!apiKey) {
        return res.status(400).json({
          success: false,
          code: 'API_KEY_MISSING',
          error: '尚未配置草料 OpenAPI V2 密钥（请在「草料二维码 -> 同步与接口配置」中填写并保存以 clk_ 开头的草料 API Key，或配置环境变量 CAOLIAO_API_KEY）'
        });
      }

      const { equipmentIds, equipmentItems, templateId, categoryId, planId, idempotencyKey } = req.body || {};
      const equipmentList = [...getEquipment()];
      let targets: Partial<MedicalEquipment>[] = [];

      if (Array.isArray(equipmentIds) && equipmentIds.length > 0) {
        const idSet = new Set(equipmentIds.map((x: any) => String(x)));
        targets = equipmentList.filter((e) => idSet.has(e.id));
      } else if (Array.isArray(equipmentItems) && equipmentItems.length > 0) {
        targets = equipmentItems;
      }

      if (targets.length === 0) {
        return res.status(400).json({ success: false, error: '请选择至少 1 台设备执行生码' });
      }
      if (targets.length > 100) {
        return res.status(400).json({ success: false, error: '草料单次批量生码上限为 100 台设备，请分批提交' });
      }

      const resolvedCategoryId =
        typeof categoryId === 'number' && categoryId > 0
          ? categoryId
          : Number((cfg as any).defaultCategoryId) || DEFAULT_MEDICAL_CAOLIAO_CATEGORY_ID;
      const resolvedDirectory = String(cfg.defaultDirectory || DEFAULT_MEDICAL_CAOLIAO_DIRECTORY).trim() || DEFAULT_MEDICAL_CAOLIAO_DIRECTORY;

      const batchOut = await createEquipmentCodesBatch({
        equipments: targets,
        templateId: String(templateId || (cfg as any).defaultTemplateId || DEFAULT_MEDICAL_TEMPLATE_ID),
        categoryId: resolvedCategoryId,
        planId: typeof planId === 'string' ? planId : undefined,
        idempotencyKey: typeof idempotencyKey === 'string' ? idempotencyKey : undefined,
        apiKey
      });

      // 自动回写绑定到院内设备台账 equipmentStore
      const updatedEquipments: MedicalEquipment[] = [];
      let boundCount = 0;
      const nowStr = new Date().toLocaleString('zh-CN', { hour12: false });
      const operatorName = safeDecodeHeader(req.headers['x-user-name']) || '医工科';

      for (const item of batchOut.results) {
        if (item.status === 'succeeded' && item.qrcodeId) {
          const idx = equipmentList.findIndex((e) => e.id === item.equipmentId);
          if (idx !== -1) {
            const existing = equipmentList[idx];
            const updated: MedicalEquipment = {
              ...existing,
              codeId: item.qrcodeId,
              caoliaoUrl: item.webUrl || existing.caoliaoUrl,
              caoliaoCodeName: item.codeName || existing.caoliaoCodeName || `${existing.department}-${existing.name}`,
              caoliaoProductName: existing.caoliaoProductName || existing.name,
              caoliaoDirectory: resolvedDirectory,
              caoliaoTemplateName: item.templateName || batchOut.templateName || DEFAULT_MEDICAL_CAOLIAO_DIRECTORY,
              caoliaoStatus: '正常',
              statusLogs: [
                {
                  id: `LOG-MINT-${Date.now()}-${boundCount}`,
                  equipmentId: existing.id,
                  oldStatus: existing.status,
                  newStatus: existing.status,
                  reason: `通过草料 OpenAPI V2 在「${resolvedDirectory}」根目录生成设备活码 (code_id: ${item.qrcodeId})，待打印贴码`,
                  operator: operatorName || existing.manager || '医工科',
                  timestamp: nowStr
                },
                ...(existing.statusLogs || [])
              ]
            };
            equipmentList[idx] = updated;
            updatedEquipments.push(updated);
            boundCount += 1;
          }
        }
      }

      if (boundCount > 0) {
        setEquipment(equipmentList);
      }

      // 为前 3 个新生成的码拉取官方标牌预览图（非阻塞失败）
      const mintedIds = batchOut.results
        .filter((r) => r.status === 'succeeded' && isNumericCaoliaoId(r.qrcodeId))
        .map((r) => r.qrcodeId as string);

      let labelPreviews: { qrcodeId: string; previewUrl: string }[] = [];
      if (mintedIds.length > 0) {
        try {
          const prevRes = await previewCaoliaoLabels(mintedIds.slice(0, 3), apiKey);
          labelPreviews = prevRes.items;
        } catch {
          // 标牌预览失败不影响生码成功结果
        }
      }

      const succeededCount = batchOut.results.filter((r) => r.status === 'succeeded').length;
      const failedCount = batchOut.results.filter((r) => r.status === 'failed').length;

      res.json({
        success: true,
        message: `草料正式生码完成：成功 ${succeededCount} 台${failedCount > 0 ? `，失败 ${failedCount} 台` : ''}，已自动回绑院内台账，可立即打印贴码！`,
        data: {
          taskId: batchOut.taskId,
          taskStatus: batchOut.taskStatus,
          templateId: batchOut.templateId,
          templateName: batchOut.templateName,
          succeededCount,
          failedCount,
          boundCount,
          results: batchOut.results,
          updatedEquipments,
          labelPreviews
        }
      });
    } catch (err: any) {
      res.status(500).json({
        success: false,
        error: err.message || '草料建码调用失败'
      });
    }
  });

  // 17.10.4 获取草料官方标牌预览图（五莲县人民医院官方样式）
  app.post('/api/caoliao/v2/labels/preview', requireRbac(canOperateBidirectionalSync, '预览草料官方标牌'), async (req, res) => {
    try {
      const cfg = loadCaoliaoSyncConfig();
      const { apiKey } = resolveCaoliaoV2ApiKey(cfg.apiKey);
      if (!apiKey) {
        return res.status(400).json({ success: false, error: '尚未配置草料 OpenAPI V2 密钥' });
      }
      const qrcodeIds = Array.isArray(req.body?.qrcodeIds) ? req.body.qrcodeIds.map(String) : [];
      if (qrcodeIds.length === 0) {
        return res.status(400).json({ success: false, error: '请提供草料数字 code_id 列表' });
      }
      const preview = await previewCaoliaoLabels(qrcodeIds, apiKey);
      res.json({ success: true, data: preview });
    } catch (err: any) {
      res.status(502).json({ success: false, error: err.message || '获取草料官方标牌预览失败' });
    }
  });

  // 17.10.5 导出草料官方排版标牌（A4 PDF 多标签排版 / PNG 图片包 ZIP）
  app.post('/api/caoliao/v2/labels/export', requireRbac(canOperateBidirectionalSync, '导出草料官方排版标牌'), async (req, res) => {
    try {
      const cfg = loadCaoliaoSyncConfig();
      const { apiKey } = resolveCaoliaoV2ApiKey(cfg.apiKey);
      if (!apiKey) {
        return res.status(400).json({ success: false, error: '尚未配置草料 OpenAPI V2 密钥，无法导出草料官方标牌' });
      }
      const qrcodeIds = Array.isArray(req.body?.qrcodeIds) ? req.body.qrcodeIds.map(String) : [];
      const format = req.body?.format === 'png_zip' ? 'png_zip' : 'a4_pdf';
      const exportResult = await exportCaoliaoLabels({
        qrcodeIds,
        format,
        idempotencyKey: typeof req.body?.idempotencyKey === 'string' ? req.body.idempotencyKey : undefined,
        apiKey
      });
      res.json({
        success: true,
        message: `草料官方标牌导出就绪（共 ${exportResult.count} 张，${format === 'a4_pdf' ? 'A4 排版 PDF' : '高清 PNG 图片包'}）`,
        data: exportResult
      });
    } catch (err: any) {
      res.status(502).json({ success: false, error: err.message || '草料官方标牌导出失败' });
    }
  });

  // 17.10.6 草料官方标牌预览图安全代理（严格白名单 qrstyle-api.cli.im，保障内嵌打印无跨域）
  app.get('/api/caoliao/v2/label-image-proxy', async (req, res) => {
    try {
      const rawUrl = String(req.query.url || '').trim();
      let parsed: URL;
      try {
        parsed = new URL(rawUrl);
      } catch {
        return res.status(400).json({ success: false, error: '无效的图片地址' });
      }
      if (parsed.protocol !== 'https:' || parsed.hostname.toLowerCase() !== 'qrstyle-api.cli.im') {
        return res.status(403).json({ success: false, error: '仅允许代理草料官方标牌域名' });
      }
      const upstream = await fetch(parsed.toString(), { redirect: 'error' });
      if (!upstream.ok) {
        return res.status(502).json({ success: false, error: `上游标牌图片获取失败 (${upstream.status})` });
      }
      const ct = upstream.headers.get('content-type') || 'image/png';
      if (!ct.startsWith('image/')) {
        return res.status(400).json({ success: false, error: '上游响应非图片格式' });
      }
      const buf = Buffer.from(await upstream.arrayBuffer());
      res.setHeader('Content-Type', ct);
      res.setHeader('Cache-Control', 'private, max-age=300');
      res.send(buf);
    } catch (err: any) {
      res.status(502).json({ success: false, error: err.message || '标牌图片代理失败' });
    }
  });

  // 17.10.7 读取草料模板字段结构（只读）
  app.get('/api/caoliao/v2/template-schema/:templateId', async (req, res) => {
    try {
      const cfg = loadCaoliaoSyncConfig();
      const { apiKey } = resolveCaoliaoV2ApiKey(cfg.apiKey);
      if (!apiKey) {
        return res.status(400).json({ success: false, error: '尚未配置草料 OpenAPI V2 密钥' });
      }
      const templateId = String(req.params.templateId || '').trim();
      const force = req.query.force === '1';
      const schema = await getTemplateSchemaCached(templateId, apiKey, force);
      res.json({ success: true, data: schema });
    } catch (err: any) {
      res.status(502).json({ success: false, error: err.message || '获取草料模板字段失败' });
    }
  });

  // 17.10.8 查询草料可用分区与活码目录列表（如“电脑及终端”目录）
  app.get('/api/caoliao/v2/create-targets', async (req, res) => {
    try {
      const cfg = loadCaoliaoSyncConfig();
      const { apiKey } = resolveCaoliaoV2ApiKey(cfg.apiKey);
      if (!apiKey) {
        return res.status(400).json({ success: false, error: '尚未配置草料 OpenAPI V2 密钥' });
      }
      const kind = req.query.kind === 'projects' ? 'projects' : 'categories';
      const projectId = Number(req.query.projectId || 0) || 0;
      const data = await listCaoliaoCreateTargets(apiKey, kind, projectId);
      res.json({ success: true, data });
    } catch (err: any) {
      res.status(502).json({ success: false, error: err.message || '获取草料目录失败' });
    }
  });

  // 17.10.9 读取指定模板下的子码清单（只读，如电脑及终端模板 q1v6JAx）
  app.get('/api/caoliao/v2/template-subcodes/:coding', async (req, res) => {
    try {
      const cfg = loadCaoliaoSyncConfig();
      const { apiKey } = resolveCaoliaoV2ApiKey(cfg.apiKey);
      if (!apiKey) {
        return res.status(400).json({ success: false, error: '尚未配置草料 OpenAPI V2 密钥' });
      }
      const coding = String(req.params.coding || '').trim();
      if (!coding) {
        return res.status(400).json({ success: false, error: '缺少模板 coding' });
      }
      const limit = Math.min(Math.max(Number(req.query.limit || 100), 1), 300);
      const items = await listCaoliaoTemplateSubcodes(coding, apiKey, limit);
      res.json({ success: true, count: items.length, data: items });
    } catch (err: any) {
      res.status(502).json({ success: false, error: err.message || '读取草料子码列表失败' });
    }
  });

  // 17.11.1 读取单个子码原始内容（只读诊断/同步辅助）
  app.get('/api/caoliao/v2/subcode-detail', async (req, res) => {
    try {
      const cfg = loadCaoliaoSyncConfig();
      const { apiKey } = resolveCaoliaoV2ApiKey(cfg.apiKey);
      if (!apiKey) {
        return res.status(400).json({ success: false, error: '尚未配置草料 OpenAPI V2 密钥' });
      }
      const template = String(req.query.template || 'q1v6JAx').trim();
      const subcode = String(req.query.subcode || '').trim();
      if (!subcode) return res.status(400).json({ success: false, error: '缺少 subcode 参数' });
      const data = await getCaoliaoSubcodeDetail(template, subcode, apiKey);
      res.json({ success: true, data });
    } catch (err: any) {
      res.status(502).json({ success: false, error: err.message || '读取子码详情失败' });
    }
  });

  // ==================== 17.10B 草料 OpenAPI V2 双向写回中枢与队列监控 API ====================

  // 1. 获取双向中枢全局概览、策略、五大场景路由与统计指标
  app.get('/api/caoliao/v2/bidirectional/overview', (_req, res) => {
    try {
      const cfg = loadCaoliaoSyncConfig() as any;
      const policy = mergeWritebackPolicy(cfg.writebackPolicy);
      const scenarioRoutes = mergeScenarioRoutes(cfg.scenarioRoutes);
      const overview = caoliaoWritebackStore.buildOverview({
        policy,
        scenarioRoutes,
        configApiKey: cfg.apiKey,
        equipmentList: getEquipment()
      });
      res.json({ success: true, data: overview });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message || '获取双向同步概览失败' });
    }
  });

  // 2. 实时探测草料 OpenAPI V2 在线能力清单 (/openapi.json + 组织配额 + 模板列表)
  app.get('/api/caoliao/v2/bidirectional/capabilities', async (req, res) => {
    try {
      const cfg = loadCaoliaoSyncConfig();
      const force = req.query.force === '1' || req.query.force === 'true';
      const snapshot = await buildOpenApiCapabilitySnapshot(cfg.apiKey, force);
      res.json({ success: true, data: snapshot });
    } catch (err: any) {
      res.status(502).json({ success: false, error: err.message || '探测 OpenAPI V2 能力失败' });
    }
  });

  // 3. 保存双向写回策略与五大场景路由/字段映射
  app.put('/api/caoliao/v2/bidirectional/config', requireRbac(canOperateBidirectionalSync, '修改草料双向写回路由与策略'), (req, res) => {
    try {
      const incoming = req.body || {};
      const existing = loadCaoliaoSyncConfig() as any;
      const nextPolicy = incoming.writebackPolicy
        ? mergeWritebackPolicy({ ...mergeWritebackPolicy(existing.writebackPolicy), ...incoming.writebackPolicy })
        : mergeWritebackPolicy(existing.writebackPolicy);
      const nextRoutes = Array.isArray(incoming.scenarioRoutes)
        ? mergeScenarioRoutes(incoming.scenarioRoutes)
        : mergeScenarioRoutes(existing.scenarioRoutes);

      const merged = {
        ...existing,
        writebackPolicy: nextPolicy,
        scenarioRoutes: nextRoutes,
        enableAutoPushStatus: nextPolicy.globalEnabled
      };
      saveCaoliaoSyncConfig(merged);
      res.json({
        success: true,
        message: '草料双向写回策略与场景映射已持久化保存',
        data: {
          policy: nextPolicy,
          scenarioRoutes: nextRoutes
        }
      });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message || '保存双向同步配置失败' });
    }
  });

  // 4. 查询持久化 Outbox 写回任务队列（支持按场景、状态、业务单号、设备 ID、codeId 与关键字过滤）
  app.get('/api/caoliao/v2/bidirectional/queue', (req, res) => {
    try {
      const items = caoliaoWritebackStore.queryTasks({
        scenario: typeof req.query.scenario === 'string' ? req.query.scenario : undefined,
        status: typeof req.query.status === 'string' ? req.query.status : undefined,
        keyword: typeof req.query.keyword === 'string' ? req.query.keyword : undefined,
        businessEntityId: typeof req.query.businessEntityId === 'string' ? req.query.businessEntityId : undefined,
        equipmentId: typeof req.query.equipmentId === 'string' ? req.query.equipmentId : undefined,
        codeId: typeof req.query.codeId === 'string' ? req.query.codeId : undefined,
        limit: req.query.limit ? Number(req.query.limit) : 120
      });
      res.json({ success: true, total: items.length, data: items });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message || '读取写回队列失败' });
    }
  });

  // 5. 统一业务写回入队接口（供审批补推、巡检/保养、借用归还、报废、台账变更等调用）
  app.post('/api/caoliao/v2/bidirectional/enqueue', requireRbac(canOperateBidirectionalSync, '触发草料双向写回任务'), async (req, res) => {
    try {
      const body = req.body || {};
      const validScenarios: CaoliaoWritebackScenario[] = ['approval', 'work_order', 'equipment_ledger', 'inspection_pm', 'loan_scrap'];
      if (!validScenarios.includes(body.scenario)) {
        return res.status(400).json({ success: false, error: '无效的写回业务场景标识' });
      }
      const equipmentList = getEquipment();
      const matchedEq = body.equipmentId
        ? equipmentList.find((e) => e.id === String(body.equipmentId))
        : body.codeId
          ? equipmentList.find((e) => String(e.codeId) === String(body.codeId))
          : undefined;
      const reqUser = extractRequestUser(req);
      const task = await enqueueCaoliaoDomainWriteback({
        scenario: body.scenario,
        eventAction: String(body.eventAction || 'manual_sync'),
        eventLabel: String(body.eventLabel || '手动触发草料同步写回'),
        businessEntityId: String(body.businessEntityId || matchedEq?.id || `MAN-${Date.now()}`),
        businessTitle: String(body.businessTitle || matchedEq?.name || '设备业务同步'),
        equipmentId: matchedEq?.id || String(body.equipmentId || ''),
        equipmentName: String(body.equipmentName || matchedEq?.name || '医疗设备'),
        equipmentModel: String(body.equipmentModel || matchedEq?.model || ''),
        department: String(body.department || matchedEq?.department || '临床科室'),
        codeId: String(body.codeId || matchedEq?.codeId || '').trim() || undefined,
        rawFields: body.rawFields && typeof body.rawFields === 'object' ? body.rawFields : {},
        subcodeUpdates: body.subcodeUpdates && typeof body.subcodeUpdates === 'object' ? body.subcodeUpdates : undefined,
        mobilePreviewLines: Array.isArray(body.mobilePreviewLines) ? body.mobilePreviewLines : [],
        operatorName: String(body.operatorName || reqUser?.name || '系统经办人'),
        operatorRole: String(body.operatorRole || reqUser?.role || '医学工程科'),
        idempotencyKey: typeof body.idempotencyKey === 'string' ? body.idempotencyKey : undefined,
        forceMode: body.forceMode === 'live' || body.forceMode === 'dry_run' || body.forceMode === 'offline_hold' ? body.forceMode : undefined
      });
      if (!task) {
        return res.status(500).json({ success: false, error: '写回任务入队失败' });
      }
      res.json({ success: true, data: task });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message || '写回入队异常' });
    }
  });

  // 6. 单条写回任务重放/补推（自动尝试用最新设备台账 code_id 补齐未关联任务）
  app.post('/api/caoliao/v2/bidirectional/replay/:taskId', requireRbac(canOperateBidirectionalSync, '重放草料写回任务'), async (req, res) => {
    try {
      const { taskId } = req.params;
      const existingTask = caoliaoWritebackStore.getTaskById(taskId);
      if (!existingTask) {
        return res.status(404).json({ success: false, error: '未找到指定写回任务' });
      }
      const cfg = loadCaoliaoSyncConfig() as any;
      const policy = mergeWritebackPolicy(cfg.writebackPolicy);
      const scenarioRoutes = mergeScenarioRoutes(cfg.scenarioRoutes);
      const eq = existingTask.equipmentId ? getEquipment().find((e) => e.id === existingTask.equipmentId) : undefined;
      const forceMode: CaoliaoWritebackMode | undefined =
        req.body?.forceMode === 'live' || req.body?.forceMode === 'dry_run' || req.body?.forceMode === 'offline_hold'
          ? req.body.forceMode
          : undefined;
      const updated = await caoliaoWritebackStore.replayTask({
        taskId,
        forceMode,
        overrideCodeId: eq?.codeId || (typeof req.body?.codeId === 'string' ? req.body.codeId : undefined),
        policy,
        scenarioRoutes,
        configApiKey: cfg.apiKey
      });
      res.json({ success: true, message: `任务 ${taskId} 已重新执行（结果：${updated.status}）`, data: updated });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message || '重放任务失败' });
    }
  });

  // 7. 批量重试所有失败/脱机暂存任务
  app.post('/api/caoliao/v2/bidirectional/retry-failed', requireRbac(canOperateBidirectionalSync, '批量重试草料写回队列'), async (req, res) => {
    try {
      const cfg = loadCaoliaoSyncConfig() as any;
      const policy = mergeWritebackPolicy(cfg.writebackPolicy);
      const scenarioRoutes = mergeScenarioRoutes(cfg.scenarioRoutes);
      const includeOffline = req.body?.includeOffline !== false;
      const statuses: CaoliaoWritebackStatus[] = includeOffline ? ['failed', 'held_offline', 'queued'] : ['failed', 'queued'];
      const summary = await caoliaoWritebackStore.retryPendingOrFailed({
        statuses,
        forceMode: req.body?.forceMode,
        policy,
        scenarioRoutes,
        configApiKey: cfg.apiKey
      });
      res.json({
        success: true,
        message: `批量重放完成：处理 ${summary.totalAttempted} 条（成功 ${summary.succeeded}，演练通过 ${summary.dryRun}，失败 ${summary.failed}）`,
        data: summary
      });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message || '批量重试失败' });
    }
  });

  // 8. 五大场景单键验证演练（使用真实在册已绑码设备执行端到端脱敏+映射+写回检验）
  app.post('/api/caoliao/v2/bidirectional/test-scenario', requireRbac(canOperateBidirectionalSync, '测试草料场景写回'), async (req, res) => {
    try {
      const scenario = req.body?.scenario as CaoliaoWritebackScenario;
      const forceMode: CaoliaoWritebackMode = req.body?.forceMode === 'live' ? 'live' : 'dry_run';
      const equipmentList = getEquipment();
      const linkedEq =
        (req.body?.equipmentId ? equipmentList.find((e) => e.id === String(req.body.equipmentId)) : undefined) ||
        equipmentList.find((e) => isNumericCaoliaoId(e.codeId)) ||
        equipmentList[0];

      if (!linkedEq) {
        return res.status(400).json({ success: false, error: '当前台账暂无可用于测试的设备' });
      }
      const reqUser = extractRequestUser(req);
      const opName = reqUser?.name || '医工管理员';
      const nowStr = new Date().toLocaleString('zh-CN', { hour12: false });

      const presets: Record<CaoliaoWritebackScenario, any> = {
        approval: {
          eventAction: 'approval_node_agreed',
          eventLabel: '审批节点联调测试（医工论证通过 → 分管院长终审）',
          businessEntityId: `APP-TEST-${Date.now().toString().slice(-4)}`,
          businessTitle: `${linkedEq.name} 高额核心部件更换审批联调`,
          rawFields: {
            businessEntityId: `APP-TEST-${Date.now().toString().slice(-4)}`,
            approvalTypeLabel: '高额配件更换与重大维修',
            currentNode: '待医学装备委员会/分管院长终审',
            decisionSummary: '医工处技术论证通过',
            operatorSummary: `${opName} · 医学装备科`,
            commentSummary: '测试脱敏：患者张三 住院号ZY20268899 现场检查期间发现模块异常，联系电话13863379988，需更换原厂件。',
            nextApproverRole: '分管副院长',
            operatedAt: nowStr
          },
          mobilePreviewLines: [
            { label: '审批类型', value: '高额配件更换与重大维修', emphasis: 'accent' },
            { label: '当前节点', value: '待分管院长终审', emphasis: 'warning' },
            { label: '签批结论', value: `医工处技术论证通过 · ${opName}`, emphasis: 'positive' },
            { label: '批注意见', value: '测试脱敏：患者张三 住院号ZY20268899 现场检查期间发现模块异常，联系电话13863379988，需更换原厂件。' }
          ]
        },
        work_order: {
          eventAction: 'wo_repaired',
          eventLabel: '维修进度联调测试（已修复待临床验收）',
          businessEntityId: `WO-TEST-${Date.now().toString().slice(-4)}`,
          businessTitle: `${linkedEq.name} 故障抢修完工待验收`,
          rawFields: {
            businessEntityId: `WO-TEST-${Date.now().toString().slice(-4)}`,
            stageLabel: '已修复 · 待临床科室验收',
            priorityLabel: 'P2 紧急优先 (30分钟SLA)',
            engineerSummary: `${opName}（医学工程科）`,
            actionSummary: '已更换稳压电源板并完成 GB 9706.1 漏电流电气安全自检，各项指标合格。',
            partsSummary: '稳压电源模块×1',
            acceptanceSummary: '待使用科室护士长扫码核实验收',
            operatedAt: nowStr
          },
          mobilePreviewLines: [
            { label: '当前进度', value: '已修复 · 待临床验收', emphasis: 'positive' },
            { label: '负责工程师', value: `${opName}（医学工程科）` },
            { label: '修复措施', value: '已更换稳压电源板并完成电气安全自检，各项指标合格。' },
            { label: '换件明细', value: '稳压电源模块×1' }
          ]
        },
        equipment_ledger: {
          eventAction: 'eq_calibration_updated',
          eventLabel: '台账变更联调测试（科室与计量有效期回写活码）',
          businessEntityId: linkedEq.id,
          businessTitle: `${linkedEq.name} 计量检定有效期与归属同步`,
          rawFields: {
            changeType: '计量强检有效期更新',
            department: linkedEq.department,
            equipmentStatus: linkedEq.status,
            changeDiff: `检定合格证已录入，下次强检有效期顺延至 2027-11-30`,
            calibrationDue: '2027-11-30',
            operatorName: opName
          },
          subcodeUpdates: {
            department: linkedEq.department,
            name: linkedEq.name,
            internalNo: linkedEq.internalNo
          },
          mobilePreviewLines: [
            { label: '变更事项', value: '计量强检有效期更新', emphasis: 'accent' },
            { label: '归属科室', value: linkedEq.department, emphasis: 'positive' },
            { label: '下次检定日', value: '2027-11-30' }
          ]
        },
        inspection_pm: {
          eventAction: 'pm_completed',
          eventLabel: '巡检保养联调测试（季度 PM 预防性保养合格）',
          businessEntityId: `PM-TEST-${Date.now().toString().slice(-4)}`,
          businessTitle: `${linkedEq.name} 季度预防性维护保养(PM)`,
          rawFields: {
            jobTypeLabel: '季度预防性维护保养 (PM) 与电气安全质控',
            resultLabel: '全部检测项目合格',
            detailSummary: '除尘散热风道清理、电池容量充放测试 96%、接地阻抗 0.08Ω 达标。',
            nextDueDate: '2027-02-28',
            operatorName: opName
          },
          mobilePreviewLines: [
            { label: '作业类别', value: '季度 PM 保养与质控', emphasis: 'accent' },
            { label: '检测结论', value: '全部检测项目合格', emphasis: 'positive' },
            { label: '关键参数', value: '电池容量 96% · 接地阻抗 0.08Ω' },
            { label: '下次保养日', value: '2027-02-28' }
          ]
        },
        loan_scrap: {
          eventAction: 'loan_borrowed',
          eventLabel: '借用调配联调测试（全院应急池借出同步）',
          businessEntityId: `LOAN-TEST-${Date.now().toString().slice(-4)}`,
          businessTitle: `${linkedEq.name} 应急储备池借出同步`,
          rawFields: {
            lifecycleAction: '应急储备池借出使用',
            targetDepartment: linkedEq.department,
            dueOrDisposeDate: '2026-12-07',
            reasonSummary: '临床急诊高峰增补调配，附件导联齐全，预计 7 日内归还。',
            operatorName: opName
          },
          subcodeUpdates: {
            department: linkedEq.department
          },
          mobilePreviewLines: [
            { label: '流转状态', value: '应急储备池借出使用', emphasis: 'warning' },
            { label: '借入科室', value: linkedEq.department },
            { label: '预计归还', value: '2026-12-07' }
          ]
        }
      };

      const picked = presets[scenario];
      if (!picked) {
        return res.status(400).json({ success: false, error: '不支持的场景类型' });
      }

      const task = await enqueueCaoliaoDomainWriteback({
        scenario,
        ...picked,
        equipmentId: linkedEq.id,
        equipmentName: linkedEq.name,
        equipmentModel: linkedEq.model,
        department: linkedEq.department,
        codeId: linkedEq.codeId,
        operatorName: opName,
        operatorRole: reqUser?.role || '医学工程科',
        idempotencyKey: `test_${scenario}_${Date.now()}`,
        forceMode
      });

      res.json({
        success: true,
        message: `场景联调已执行（状态：${task?.status || 'unknown'}）`,
        data: task
      });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message || '场景联调失败' });
    }
  });

  // ==================== 17.10C 草料成员管理与派工消息三方微信回传（表单通知/审批/@协作）API ====================

  let hasAutoPulledCaoliaoMembers = false;

  async function pullCaoliaoMembersFromRds(includeMaskedAuthNames = false) {
    const pool = getRdsPool();
    const [officialRowsRaw]: any = await pool.query(
      'SELECT member_id, 姓名 AS name, 手机号 AS phone FROM base_members'
    );
    const [authRowsRaw]: any = await pool.query(
      'SELECT auth_id, 姓名 AS name, 手机号 AS phone FROM base_auth_msg'
    );
    const officialRows = Array.isArray(officialRowsRaw) ? officialRowsRaw : [];
    const authRows = Array.isArray(authRowsRaw) ? authRowsRaw : [];
    return caoliaoMemberStore.mergePulledCaoliaoMembers({
      officialRows,
      authRows,
      staffList: getStaff(),
      includeMaskedAuthNames
    });
  }

  async function executeCaoliaoDispatchNotifyCallback(
    params: CaoliaoDispatchNotifyCallbackParams
  ): Promise<{ log: CaoliaoDispatchNotifyLog; writebackTask: any }> {
    const { workOrder, triggerStage, operatorName, isOutsourced, externalPartner, notes, notifyConfig } = params;

    // 首次如成员库为空，先静默尝试与草料 RDS 成员对齐一次（不阻塞，失败降级用 staffStore）
    if (caoliaoMemberStore.getAllMembers().length === 0 && !hasAutoPulledCaoliaoMembers) {
      hasAutoPulledCaoliaoMembers = true;
      try {
        await pullCaoliaoMembersFromRds(false);
      } catch {
        // non-fatal
      }
    }

    const defaultChannels: CaoliaoNotificationChannel[] = ['form_notify', 'at_collab'];
    const validChannels: CaoliaoNotificationChannel[] = Array.isArray(notifyConfig?.channels) && notifyConfig.channels.length > 0
      ? notifyConfig.channels.filter((c): c is CaoliaoNotificationChannel =>
          c === 'form_notify' || c === 'approval_request' || c === 'at_collab'
        )
      : defaultChannels;

    const recipients: CaoliaoDispatchNotifyRecipient[] =
      Array.isArray(notifyConfig?.recipients) && notifyConfig.recipients.length > 0
        ? notifyConfig.recipients
        : caoliaoMemberStore.resolveDispatchRecipients({
            department: workOrder.department,
            engineerName: workOrder.assignedEngineerName || workOrder.proposedEngineerName,
            engineerPhone: workOrder.assignedEngineerPhone || workOrder.proposedEngineerPhone,
            reporterName: workOrder.reporterName,
            reporterPhone: workOrder.reporterPhone,
            staffList: getStaff()
          });

    const selectedRecipients = recipients.filter((r) => r.selected !== false && String(r.name || '').trim().length > 0);
    const channelsLabel = validChannels.map((c) => CHANNEL_LABEL_MAP[c] || c).join(' + ');
    const atMentionText = validChannels.includes('at_collab') ? formatAtMentionLine(selectedRecipients) : '';
    const recipientSummary = selectedRecipients
      .map((r) => `${r.roleLabel}：${r.name}${r.phone ? `(${r.phone})` : ''}`)
      .join('；');

    const engText = isOutsourced && externalPartner
      ? `外协【${externalPartner}】（院内监护：${workOrder.assignedEngineerName || workOrder.proposedEngineerName || '医工科'}）`
      : `院内工程师【${workOrder.assignedEngineerName || workOrder.proposedEngineerName || '待指派'}】`;

    const messageBody =
      (notifyConfig?.customMessage && notifyConfig.customMessage.trim()) ||
      `${atMentionText ? `${atMentionText} ` : ''}【派工通知】${workOrder.department || '临床科室'}「${workOrder.equipmentName || '医疗设备'}」(单号 ${workOrder.id}) 已派发给${engText}。${notes ? `指令：${notes}` : '请及时跟进处置并在草料扫码互动回复进度。'}`;

    const eventAction =
      triggerStage === 'pre_dispatch'
        ? 'wo_pre_dispatched'
        : isOutsourced
          ? 'wo_outsourced'
          : 'wo_dispatched';

    const wbInput = buildWorkOrderWritebackInput(
      workOrder,
      eventAction,
      getEquipment(),
      operatorName,
      {
        atMentionText,
        recipientSummary,
        channelSummary: channelsLabel,
        customMessage: notifyConfig?.customMessage?.trim() || notes || undefined
      }
    );

    const writebackTask =
      notifyConfig?.enabled === false
        ? null
        : await enqueueCaoliaoDomainWriteback({
            ...wbInput,
            idempotencyKey:
              triggerStage === 'manual_resend'
                ? `wo_notify_resend_${workOrder.id}_${Date.now()}`
                : wbInput.idempotencyKey
          });

    // 同步向科室主任与临床报修人推送院内实时消息（工程师已由 createAndBroadcastEngineerDispatchNotice 推送）
    const deliveredResults = selectedRecipients.map((r) => {
      let inAppDelivered = r.role === 'engineer';
      if (r.role === 'dept_director' || r.role === 'reporter') {
        const notice = createAndBroadcastStakeholderDispatchNotice(
          workOrder,
          { role: r.role, roleLabel: r.roleLabel, name: r.name, phone: r.phone },
          {
            engineerName: workOrder.assignedEngineerName || workOrder.proposedEngineerName,
            dispatcherName: operatorName,
            notes: notifyConfig?.customMessage?.trim() || notes,
            isPreDispatch: triggerStage === 'pre_dispatch',
            isOutsourced,
            externalPartner,
            channelsLabel
          }
        );
        inAppDelivered = Boolean(notice);
      }
      const caoliaoTriggered = Boolean(
        writebackTask && (writebackTask.status === 'succeeded' || writebackTask.status === 'dry_run')
      );
      return {
        role: r.role,
        roleLabel: r.roleLabel,
        name: r.name,
        phone: r.phone,
        isCaoliaoMember: Boolean(r.isCaoliaoMember),
        wechatBindStatus: r.wechatBindStatus,
        inAppDelivered,
        caoliaoTriggered
      };
    });

    const logStatus: CaoliaoDispatchNotifyLog['status'] = !writebackTask
      ? 'partial'
      : writebackTask.status === 'succeeded'
        ? 'sent'
        : writebackTask.status === 'dry_run'
          ? 'dry_run'
          : writebackTask.status === 'failed'
            ? 'failed'
            : 'partial';

    const log = caoliaoMemberStore.addNotifyLog({
      workOrderId: String(workOrder.id),
      equipmentId: workOrder.equipmentId,
      equipmentName: workOrder.equipmentName || '医疗设备',
      department: workOrder.department || '临床科室',
      codeId: wbInput.codeId,
      triggerStage,
      channels: validChannels,
      recipients: deliveredResults,
      atMentionText,
      messageBody,
      writebackTaskId: writebackTask?.taskId,
      caoliaoRecordId: writebackTask?.caoliaoRecordId,
      executionMode: writebackTask?.executionMode || 'dry_run',
      status: logStatus,
      errorMessage: writebackTask?.errorMessage,
      operatorName
    });

    return { log, writebackTask };
  }

  // C1. 获取草料成员列表与统计（首次空库自动从草料 RDS base_members + base_auth_msg 拉取一次）
  app.get('/api/caoliao/members', async (req, res) => {
    try {
      if (caoliaoMemberStore.getAllMembers().length === 0 && !hasAutoPulledCaoliaoMembers) {
        hasAutoPulledCaoliaoMembers = true;
        try {
          await pullCaoliaoMembersFromRds(false);
        } catch (pullErr) {
          console.warn('[CaoliaoMembers] Initial RDS auto-pull skipped:', (pullErr as any)?.message);
        }
      }

      const items = caoliaoMemberStore.queryMembers({
        keyword: typeof req.query.keyword === 'string' ? req.query.keyword : undefined,
        role: typeof req.query.role === 'string' ? req.query.role : undefined,
        bindStatus: typeof req.query.bindStatus === 'string' ? req.query.bindStatus : undefined,
        department: typeof req.query.department === 'string' ? req.query.department : undefined
      });
      res.json({
        success: true,
        stats: caoliaoMemberStore.getStats(),
        data: items
      });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message || '获取草料成员列表失败' });
    }
  });

  // C2. 从草料 RDS 实时拉取成员列表（base_members 正式成员 + base_auth_msg 微信扫码实名成员）并自动匹配院内花名册
  app.post('/api/caoliao/members/pull-caoliao', requireRbac(canOperateBidirectionalSync, '拉取草料成员列表'), async (req, res) => {
    try {
      const includeMaskedAuthNames = Boolean(req.body?.includeMaskedAuthNames);
      const result = await pullCaoliaoMembersFromRds(includeMaskedAuthNames);
      res.json({
        success: true,
        message: `已从草料数据库拉取成员：正式成员 ${result.officialCount} 人、实名认证人员 ${result.authCount} 人（新增 ${result.addedCount}，更新对齐 ${result.updatedCount}）`,
        data: result,
        stats: caoliaoMemberStore.getStats(),
        members: caoliaoMemberStore.queryMembers({})
      });
    } catch (err: any) {
      res.status(502).json({ success: false, error: err.message || '从草料拉取成员列表失败，请检查阿里云 RDS 专线连通性' });
    }
  });

  // C3. 从院内人员主数据花名册一键导入关键岗位（维修工程师、科室主任、调度员等）
  app.post('/api/caoliao/members/import-staff', requireRbac(canOperateBidirectionalSync, '导入院内人员至草料成员库'), (req, res) => {
    try {
      const modeRaw = String(req.body?.mode || 'key_roles');
      const mode: 'key_roles' | 'engineers' | 'dept_directors' | 'all' =
        modeRaw === 'engineers' || modeRaw === 'dept_directors' || modeRaw === 'all'
          ? modeRaw
          : 'key_roles';
      const result = caoliaoMemberStore.importFromHospitalStaff(getStaff(), mode);
      res.json({
        success: true,
        message: `已从院内花名册同步：新增 ${result.addedCount} 人，更新 ${result.updatedCount} 人${result.skippedInvalidPhone > 0 ? `（跳过 ${result.skippedInvalidPhone} 条无有效11位手机号记录）` : ''}`,
        data: result,
        stats: caoliaoMemberStore.getStats(),
        members: caoliaoMemberStore.queryMembers({})
      });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message || '导入院内人员失败' });
    }
  });

  // C4. 手动新增/更新草料成员
  app.post('/api/caoliao/members', requireRbac(canOperateBidirectionalSync, '新增草料协作成员'), (req, res) => {
    try {
      const body = req.body || {};
      const record = caoliaoMemberStore.upsertMember({
        name: body.name,
        phone: body.phone,
        department: body.department,
        role: body.role,
        jobTitle: body.jobTitle,
        identityGroup: body.identityGroup,
        notifyPreferences: body.notifyPreferences,
        notes: body.notes,
        source: 'manual'
      });
      res.json({
        success: true,
        message: `成员【${record.name}】已保存至草料成员管理列表`,
        data: record,
        stats: caoliaoMemberStore.getStats()
      });
    } catch (err: any) {
      res.status(400).json({ success: false, error: err.message || '保存成员失败' });
    }
  });

  // C5. 编辑草料成员属性（角色、科室、身份组、消息接收偏好、状态）
  app.put('/api/caoliao/members/:id', requireRbac(canOperateBidirectionalSync, '编辑草料协作成员'), (req, res) => {
    try {
      const updated = caoliaoMemberStore.updateMember(req.params.id, req.body || {});
      if (!updated) {
        return res.status(404).json({ success: false, error: '未找到对应成员记录' });
      }
      res.json({
        success: true,
        message: `已更新成员【${updated.name}】的协作与消息配置`,
        data: updated,
        stats: caoliaoMemberStore.getStats()
      });
    } catch (err: any) {
      res.status(400).json({ success: false, error: err.message || '更新成员失败' });
    }
  });

  // C6. 删除草料成员（仅从本系统成员映射表中移除，不删除草料云端历史记录）
  app.delete('/api/caoliao/members/:id', requireRbac(canOperateBidirectionalSync, '移除草料协作成员'), (req, res) => {
    const ok = caoliaoMemberStore.deleteMember(req.params.id);
    if (!ok) return res.status(404).json({ success: false, error: '未找到指定成员' });
    res.json({ success: true, message: '已从本系统草料成员管理列表中移除', stats: caoliaoMemberStore.getStats() });
  });

  // C7. 一键推送选中/待同步成员至草料开放平台官方成员库 (POST https://open.cli.im/api/member/addMember)
  app.post('/api/caoliao/members/push-caoliao', requireRbac(canOperateBidirectionalSync, '推送成员至草料企业成员库'), async (req, res) => {
    try {
      const cfg = loadCaoliaoSyncConfig();
      const { apiKey } = resolveCaoliaoV2ApiKey(cfg.apiKey);
      const memberIds: string[] = Array.isArray(req.body?.memberIds) ? req.body.memberIds.map(String) : [];
      const inlineMembers: Array<{ name: string; phone: string }> = Array.isArray(req.body?.members) ? req.body.members : [];

      let targets: Array<{ name: string; phone: string }> = [];
      if (inlineMembers.length > 0) {
        targets = inlineMembers.map((m) => ({ name: String(m.name || '').trim(), phone: normalizeMobilePhone(m.phone) }));
      } else if (memberIds.length > 0) {
        const idSet = new Set(memberIds);
        targets = caoliaoMemberStore
          .getAllMembers()
          .filter((m) => idSet.has(m.id))
          .map((m) => ({ name: m.name, phone: m.phone }));
      } else {
        targets = caoliaoMemberStore
          .getAllMembers()
          .filter((m) => m.status !== 'disabled' && (m.wechatBindStatus === 'pending_push' || m.wechatBindStatus === 'auth_participant'))
          .slice(0, 50)
          .map((m) => ({ name: m.name, phone: m.phone }));
      }

      const validTargets = targets.filter((t) => t.name && isValidMainlandMobile(t.phone)).slice(0, 100);
      if (validTargets.length === 0) {
        return res.status(400).json({ success: false, error: '没有具备有效 11 位中国大陆手机号的待推送成员' });
      }

      if (!apiKey) {
        return res.status(400).json({
          success: false,
          code: 'API_KEY_MISSING',
          error: '尚未配置草料 API Key，请先在「草料同步与分类映射」配置以 clk_ 开头的密钥后再推送成员'
        });
      }

      const pushRes = await pushMembersToCaoliaoV1(validTargets, apiKey);
      const pushedPhones = validTargets.map((t) => t.phone);
      caoliaoMemberStore.markMembersPushedToCaoliao(pushedPhones);

      // 若是派工弹窗临时录入的新人，也自动落入本地成员库
      for (const t of validTargets) {
        const exists = caoliaoMemberStore.getAllMembers().some((m) => normalizeMobilePhone(m.phone) === normalizeMobilePhone(t.phone));
        if (!exists) {
          caoliaoMemberStore.upsertMember({
            name: t.name,
            phone: t.phone,
            wechatBindStatus: 'pushed_to_caoliao',
            source: 'manual'
          });
        }
      }

      res.json({
        success: true,
        message: `草料成员同步完成：成功推送 ${pushRes.successCount} 人${pushRes.failedCount > 0 ? `，失败 ${pushRes.failedCount} 人` : ''}。请提醒成员关注「草料二维码」公众号（或医院自有服务号）完成微信绑定即可接收派工提醒！`,
        data: pushRes,
        stats: caoliaoMemberStore.getStats(),
        members: caoliaoMemberStore.queryMembers({})
      });
    } catch (err: any) {
      res.status(502).json({ success: false, error: err.message || '推送成员至草料开放平台失败' });
    }
  });

  // C8. 获取草料账号下真实表单清单（优先 OpenAPI V2 record/getFormList，降级 RDS base_tables + 常用核心表单）
  app.get('/api/caoliao/v2/forms', async (req, res) => {
    try {
      const cfg = loadCaoliaoSyncConfig();
      const { apiKey } = resolveCaoliaoV2ApiKey(cfg.apiKey);
      const searchKey = typeof req.query.searchKey === 'string' ? req.query.searchKey.trim() : undefined;
      const byId = new Map<string, any>();

      if (apiKey) {
        try {
          const remoteForms = await listCaoliaoFormsV2(apiKey, searchKey);
          for (const f of remoteForms) {
            byId.set(f.tplId, { ...f, source: 'openapi_v2' });
          }
        } catch (err: any) {
          console.warn('[CaoliaoForms] OpenAPI V2 list forms fallback:', err?.message);
        }
      }

      try {
        const pool = getRdsPool();
        const [rows]: any = await pool.query('SELECT tpl_id, name, tpl_number FROM base_tables ORDER BY tpl_id DESC LIMIT 60');
        for (const r of rows || []) {
          const id = String(r.tpl_id || '').trim();
          if (id && !byId.has(id)) {
            byId.set(id, {
              tplId: id,
              name: String(r.name || `表单 ${id}`),
              number: r.tpl_number ? String(r.tpl_number) : undefined,
              source: 'rds_base_tables'
            });
          }
        }
      } catch {
        // ignore RDS error
      }

      // 确保院内已验证的两张核心医疗设备表单始终可选
      if (!byId.has('429792')) {
        byId.set('429792', { tplId: '429792', name: '医疗设备维保记录', number: 'D237', source: 'rds_base_tables' });
      }
      if (!byId.has('429307')) {
        byId.set('429307', { tplId: '429307', name: '医疗设备故障报修', number: 'D233', source: 'rds_base_tables' });
      }

      const list = Array.from(byId.values()).filter((f) =>
        !searchKey || `${f.tplId} ${f.name} ${f.number || ''}`.toLowerCase().includes(searchKey.toLowerCase())
      );
      res.json({ success: true, total: list.length, data: list });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message || '获取草料表单列表失败' });
    }
  });

  // C9. 拉取指定表单模板字段列表 (OpenAPI V2 forms/getTemplate)
  app.get('/api/caoliao/v2/forms/:tplId', async (req, res) => {
    try {
      const cfg = loadCaoliaoSyncConfig();
      const { apiKey } = resolveCaoliaoV2ApiKey(cfg.apiKey);
      const tplId = String(req.params.tplId || '').trim();
      if (!/^[a-zA-Z0-9_-]{1,32}$/.test(tplId)) {
        return res.status(400).json({ success: false, error: '表单模板 ID 格式不正确' });
      }
      if (!apiKey) {
        return res.status(400).json({ success: false, error: '尚未配置草料 OpenAPI V2 密钥，无法拉取在线表单字段结构' });
      }
      const data = await getCaoliaoFormTemplateV2(tplId, apiKey);
      res.json({ success: true, data });
    } catch (err: any) {
      res.status(502).json({ success: false, error: err.message || '拉取表单字段结构失败' });
    }
  });

  // C9.2 按表单模板 ID、起止日期与关键字实时查询草料在线表单记录 (OpenAPI V2 record/getRecords)
  app.get('/api/caoliao/v2/forms/:tplId/records', async (req, res) => {
    try {
      const cfg = loadCaoliaoSyncConfig();
      const { apiKey } = resolveCaoliaoV2ApiKey(cfg.apiKey);
      const tplId = String(req.params.tplId || '').trim();
      if (!/^\d{2,20}$/.test(tplId)) {
        return res.status(400).json({ success: false, error: '草料表单模板 ID 须为纯数字' });
      }
      const startDate = typeof req.query.startDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(req.query.startDate.trim())
        ? req.query.startDate.trim()
        : undefined;
      const endDate = typeof req.query.endDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(req.query.endDate.trim())
        ? req.query.endDate.trim()
        : undefined;
      const searchKey = typeof req.query.searchKey === 'string' ? req.query.searchKey.trim().slice(0, 100) : undefined;
      const pageSizeRaw = Number(req.query.pageSize);
      const pageSize = Number.isFinite(pageSizeRaw) ? Math.min(Math.max(Math.floor(pageSizeRaw), 1), 50) : 50;
      const pageToken = typeof req.query.pageToken === 'string' ? req.query.pageToken.trim().slice(0, 512) : undefined;

      if (!apiKey) {
        return res.status(400).json({ success: false, error: '尚未配置有效的草料 OpenAPI V2 密钥，无法实时查询草料表单记录' });
      }

      const result = await fetchCaoliaoFormRecordsV2({
        tplId,
        startDate,
        endDate,
        searchKey,
        pageSize,
        pageToken,
        apiKey
      });

      res.json({
        success: true,
        tplId: result.tplId,
        formName: result.formName,
        total: result.total,
        hasMore: result.hasMore,
        nextPageToken: result.nextPageToken,
        data: result.items
      });
    } catch (err: any) {
      res.status(502).json({ success: false, error: err.message || '查询草料在线表单记录失败' });
    }
  });

  // C9.5 一键在草料创建专用「医疗设备派工与进度通知单」表单、自动绑定真实数字 field_id 并切入实网写回 (live)
  app.post('/api/caoliao/v2/forms/bootstrap-dispatch', requireRbac(canOperateBidirectionalSync, '一键初始化草料派工通知表单'), async (_req, res) => {
    try {
      const cfg = loadCaoliaoSyncConfig() as any;
      const { apiKey } = resolveCaoliaoV2ApiKey(cfg.apiKey);
      if (!apiKey) {
        return res.status(400).json({ success: false, error: '尚未配置有效的草料 OpenAPI V2 密钥（clk_ 开头）' });
      }
      const created = await createCaoliaoDispatchFormV2(apiKey);
      const currentRoutes = mergeScenarioRoutes(cfg.scenarioRoutes);
      const nextRoutes = currentRoutes.map((route) => {
        if (route.scenarioKey !== 'work_order') return route;
        return {
          ...route,
          enabled: true,
          writeChannel: 'record_add' as const,
          targetTplId: created.formId,
          targetFormName: created.formName,
          fieldMappings: DISPATCH_NOTIFY_FORM_FIELDS.map((spec) => ({
            sourceField: spec.sourceField,
            sourceLabel: spec.name,
            targetFieldId: created.fieldMapping[spec.field_id] || spec.field_id,
            targetFieldName: spec.name,
            fieldType: spec.type,
            required: spec.required,
            enabled: true
          }))
        };
      });
      const nextPolicy = mergeWritebackPolicy({
        ...(cfg.writebackPolicy || {}),
        globalEnabled: true,
        mode: 'live'
      });
      cfg.scenarioRoutes = nextRoutes;
      cfg.writebackPolicy = nextPolicy;
      saveCaoliaoSyncConfig(cfg);

      res.json({
        success: true,
        message: `已在草料账号创建并绑定「${created.formName}」(tpl_id: ${created.formId})，自动映射 ${Object.keys(created.fieldMapping).length} 个数字字段并切换为【实网写回】模式！请前往草料后台打开该表单的「消息提醒」，开启微信公众号通知并勾选维修工程师组即可在手机微信收到派工消息。`,
        data: {
          formId: created.formId,
          formName: created.formName,
          fieldMapping: created.fieldMapping,
          policy: nextPolicy,
          scenarioRoutes: nextRoutes
        }
      });
    } catch (err: any) {
      res.status(502).json({ success: false, error: err.message || '一键创建草料派工通知表单失败' });
    }
  });

  // C10. 自动解析指定工单的三方回传接收人（承接工程师 + 报修科室主任 + 临床报修人）及其草料成员绑定态
  app.post('/api/caoliao/dispatch-notify/resolve', async (req, res) => {
    try {
      if (caoliaoMemberStore.getAllMembers().length === 0 && !hasAutoPulledCaoliaoMembers) {
        hasAutoPulledCaoliaoMembers = true;
        try {
          await pullCaoliaoMembersFromRds(false);
        } catch {
          // non-fatal
        }
      }
      const body = req.body || {};
      const wo = body.workOrderId ? getWorkOrders().find((o) => o.id === String(body.workOrderId)) : null;
      const recipients = caoliaoMemberStore.resolveDispatchRecipients({
        department: body.department || wo?.department,
        engineerName: body.engineerName || wo?.assignedEngineerName || wo?.proposedEngineerName,
        engineerPhone: body.engineerPhone || wo?.assignedEngineerPhone || wo?.proposedEngineerPhone,
        reporterName: body.reporterName || wo?.reporterName,
        reporterPhone: body.reporterPhone || wo?.reporterPhone,
        staffList: getStaff()
      });
      const cfg = loadCaoliaoSyncConfig() as any;
      const routes = mergeScenarioRoutes(cfg.scenarioRoutes);
      const woRoute = routes.find((r) => r.scenarioKey === 'work_order');
      const policy = mergeWritebackPolicy(cfg.writebackPolicy);

      res.json({
        success: true,
        data: {
          recipients,
          defaultChannels: ['form_notify', 'at_collab'] as CaoliaoNotificationChannel[],
          targetTplId: woRoute?.targetTplId || '',
          targetFormName: woRoute?.targetFormName || '医疗设备维保进度回执表',
          writebackMode: policy.mode,
          apiKeyConfigured: Boolean(resolveCaoliaoV2ApiKey(cfg.apiKey).apiKey)
        }
      });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message || '解析派工三方通知对象失败' });
    }
  });

  // C11. 手动触发/补发派工三方草料微信消息回传
  app.post('/api/caoliao/dispatch-notify/send', requireRbac(canOperateBidirectionalSync, '触发草料派工消息回传'), async (req, res) => {
    try {
      const body = req.body || {};
      const workOrder =
        (body.workOrderId ? getWorkOrders().find((o) => o.id === String(body.workOrderId)) : null) ||
        body.workOrder;
      if (!workOrder) {
        return res.status(404).json({ success: false, error: '未找到指定维修工单' });
      }
      const reqUser = extractRequestUser(req);
      const { log, writebackTask } = await executeCaoliaoDispatchNotifyCallback({
        workOrder,
        triggerStage: 'manual_resend',
        operatorName: body.operatorName || reqUser?.name || '医工调度中心',
        isOutsourced: workOrder.dispatchChannel === 'outsourced',
        externalPartner: workOrder.externalPartner,
        notes: body.customMessage || workOrder.dispatchNotes,
        notifyConfig: body.notifyConfig
      });
      res.json({
        success: true,
        message:
          log.status === 'sent'
            ? `已通过草料 OpenAPI 实网写回并向 ${log.recipients.length} 位成员发送派工通知`
            : `已完成派工消息回传（当前模式：${log.executionMode === 'dry_run' ? '干跑演练' : log.executionMode}，院内通知已即时送达 ${log.recipients.length} 人）`,
        data: { log, writebackTask }
      });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message || '补发草料派工通知失败' });
    }
  });

  // C12. 查询派工消息回传与成员互动回执日志
  app.get('/api/caoliao/dispatch-notify/logs', (req, res) => {
    try {
      const logs = caoliaoMemberStore.queryNotifyLogs({
        workOrderId: typeof req.query.workOrderId === 'string' ? req.query.workOrderId : undefined,
        limit: req.query.limit ? Number(req.query.limit) : 80
      });
      res.json({ success: true, total: logs.length, data: logs });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message || '查询派工消息回传记录失败' });
    }
  });

  return { executeCaoliaoDispatchNotifyCallback };
}
