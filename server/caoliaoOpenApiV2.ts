import crypto from 'crypto';
import type { MedicalEquipment, TerminalAssetRecord, TerminalDeviceType } from '../src/types';

const CAOLIAO_V2_BASE_URL = 'https://open.cli.im/api/v2/rpc';
export const DEFAULT_MEDICAL_TEMPLATE_ID = '131886095';
export const DEFAULT_MEDICAL_CAOLIAO_DIRECTORY = '医疗设备';
export const DEFAULT_MEDICAL_CAOLIAO_CATEGORY_ID = 27368038;
export const RADIATION_CAOLIAO_TEMPLATE_ID = '131833878';
export const TERMINAL_CAOLIAO_TEMPLATE_ID = '362574628';
export const TERMINAL_CAOLIAO_TEMPLATE_CODING = 'q1v6JAx';
export const TERMINAL_CAOLIAO_TEMPLATE_NAME = '电脑及终端';

const TRUSTED_CAOLIAO_HOSTS = [
  'cli.im',
  'clewm.net',
  'qr71.cn',
  'qr61.cn',
  'aliyuncs.com'
];

export interface CaoliaoV2Response<T = any> {
  code: number;
  message: string;
  data: T;
}

export interface CaoliaoTemplateField {
  field_id: string;
  name: string;
  type: string;
  variable?: boolean;
  required?: boolean;
  max_length?: number;
}

export interface CaoliaoTemplateSchema {
  template_id: string;
  name: string;
  coding?: string;
  web_url?: string;
  template_version: string;
  fields: CaoliaoTemplateField[];
  fetchedAt: number;
}

export interface CaoliaoMintResultItem {
  itemKey: string;
  equipmentId: string;
  status: 'succeeded' | 'failed' | 'pending';
  qrcodeId?: string;
  coding?: string;
  webUrl?: string;
  codeName?: string;
  templateName?: string;
  error?: string;
}

const schemaCache = new Map<string, CaoliaoTemplateSchema>();
const SCHEMA_CACHE_TTL_MS = 10 * 60 * 1000;

export function maskSecretValue(val?: string | null): string {
  const s = String(val || '').trim();
  if (!s) return '';
  if (s.length <= 8) return '••••••••';
  return `${s.slice(0, 6)}••••••••${s.slice(-4)}`;
}

export function isMaskedSecret(val?: string | null): boolean {
  const s = String(val || '').trim();
  return s.includes('••••');
}

export function isRealCaoliaoV2Key(val?: string | null): boolean {
  const s = String(val || '').trim();
  if (!s || isMaskedSecret(s)) return false;
  // Ignore legacy placeholder mock key
  if (s.startsWith('cl_live_ak_9833874_')) return false;
  return s.length >= 16;
}

export function resolveCaoliaoV2ApiKey(
  configApiKey?: string | null
): { apiKey: string; source: 'env' | 'config' | 'none' } {
  const envKey = String(process.env.CAOLIAO_API_KEY || '').trim();
  if (isRealCaoliaoV2Key(envKey)) {
    return { apiKey: envKey, source: 'env' };
  }
  const cfgKey = String(configApiKey || '').trim();
  if (isRealCaoliaoV2Key(cfgKey)) {
    return { apiKey: cfgKey, source: 'config' };
  }
  return { apiKey: '', source: 'none' };
}

export function isTrustedCaoliaoUrl(rawUrl?: string | null): boolean {
  if (!rawUrl || typeof rawUrl !== 'string') return false;
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return false;
    const host = parsed.hostname.toLowerCase();
    return TRUSTED_CAOLIAO_HOSTS.some((suffix) => host === suffix || host.endsWith(`.${suffix}`));
  } catch {
    return false;
  }
}

export function isNumericCaoliaoId(val?: string | null): boolean {
  return /^\d{5,20}$/.test(String(val || '').trim());
}

export async function callCaoliaoV2<T = any>(
  endpoint: string,
  body: Record<string, any> = {},
  apiKey: string,
  timeoutMs: number = 15000
): Promise<CaoliaoV2Response<T>> {
  if (!apiKey) {
    throw new Error('尚未配置草料 OpenAPI V2 密钥，请在环境变量 CAOLIAO_API_KEY 或「草料同步设置」中配置有效的 API Key');
  }
  if (!/^[a-zA-Z0-9_-]+\/[a-zA-Z0-9_-]+$/.test(endpoint)) {
    throw new Error('非法的草料接口路径');
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const res = await fetch(`${CAOLIAO_V2_BASE_URL}/${endpoint}`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify(body),
      signal: controller.signal
    });

    const text = await res.text();
    let parsed: any;
    try {
      parsed = JSON.parse(text);
    } catch {
      throw new Error(`草料网关返回非 JSON 响应 (HTTP ${res.status})`);
    }

    if (!res.ok || (typeof parsed.code === 'number' && parsed.code !== 0)) {
      const msg = parsed?.message || parsed?.error || `HTTP ${res.status}`;
      const err: any = new Error(`草料接口 ${endpoint} 调用失败: ${msg}`);
      err.caoliaoCode = parsed?.code ?? res.status;
      err.caoliaoData = parsed?.data;
      throw err;
    }

    return parsed as CaoliaoV2Response<T>;
  } finally {
    clearTimeout(timer);
  }
}

export async function getCaoliaoV2Status(apiKey: string) {
  const started = Date.now();
  const [ctxRes, usageRes, templatesRes] = await Promise.all([
    callCaoliaoV2('auth/getContext', {}, apiKey),
    callCaoliaoV2('usage/get', {}, apiKey),
    callCaoliaoV2('templates/listEditable', {}, apiKey)
  ]);
  const latencyMs = Date.now() - started;

  const ctx = ctxRes.data || {};
  const usage = usageRes.data || {};
  const templateItems = Array.isArray(templatesRes.data?.items)
    ? templatesRes.data.items
    : Array.isArray(templatesRes.data?.list)
      ? templatesRes.data.list
      : [];

  return {
    connected: true,
    latencyMs,
    organization: ctx.organization || null,
    userId: ctx.user_id || null,
    effectiveScopes: Array.isArray(ctx.effective_scopes) ? ctx.effective_scopes : [],
    dailyQuota: usage.daily || null,
    batchMax: usage.batch_max || 100,
    ratesPerSecond: usage.rates_per_second || null,
    templates: templateItems.map((t: any) => ({
      templateId: String(t.template_id || ''),
      name: String(t.name || ''),
      coding: String(t.coding || ''),
      webUrl: isTrustedCaoliaoUrl(t.web_url) ? String(t.web_url) : '',
      categoryId: typeof t.category_id === 'number' ? t.category_id : 0
    }))
  };
}

export async function getTemplateSchemaCached(
  templateId: string = DEFAULT_MEDICAL_TEMPLATE_ID,
  apiKey: string,
  forceRefresh: boolean = false
): Promise<CaoliaoTemplateSchema> {
  const cleanId = String(templateId || DEFAULT_MEDICAL_TEMPLATE_ID).trim();
  if (!/^\d{1,20}$/.test(cleanId)) {
    throw new Error('无效的草料模板 ID');
  }

  const cached = schemaCache.get(cleanId);
  if (!forceRefresh && cached && Date.now() - cached.fetchedAt < SCHEMA_CACHE_TTL_MS) {
    return cached;
  }

  const res = await callCaoliaoV2('templates/getSchema', { template_id: cleanId }, apiKey);
  const data = res.data || {};
  const fields: CaoliaoTemplateField[] = (data.groups || []).flatMap((g: any) =>
    (g.fields || []).map((f: any) => ({
      field_id: String(f.field_id),
      name: String(f.name || ''),
      type: String(f.type || 'text'),
      variable: Boolean(f.variable),
      required: Boolean(f.required),
      max_length: typeof f.max_length === 'number' ? f.max_length : 2000
    }))
  );

  const schema: CaoliaoTemplateSchema = {
    template_id: String(data.template_id || cleanId),
    name: String(data.name || '医疗设备'),
    coding: data.coding ? String(data.coding) : undefined,
    web_url: isTrustedCaoliaoUrl(data.web_url) ? String(data.web_url) : undefined,
    template_version: String(data.template_version || ''),
    fields,
    fetchedAt: Date.now()
  };

  schemaCache.set(cleanId, schema);
  return schema;
}

function cleanTextField(val: unknown, maxLen: number = 200): string {
  if (val === null || val === undefined) return '';
  const s = String(val).trim();
  if (!s || s === '-' || s === '无') return '';
  return s.length > maxLen ? s.slice(0, maxLen) : s;
}

export function buildCaoliaoSubcodeName(eq: Partial<MedicalEquipment>): string {
  const dept = cleanTextField(eq.department, 30);
  const name = cleanTextField(eq.name, 50) || '医疗设备';
  const internalNo = cleanTextField(eq.internalNo, 12);
  const base = dept ? `${dept}-${name}` : name;
  const full = internalNo ? `${base}(${internalNo}号)` : base;
  return full.slice(0, 100);
}

/**
 * 将院内 MedicalEquipment 映射为草料模板可变字段 values (key = field_id)
 * 优先按五莲县人民医院 131886095 模板字段 ID 精确匹配，并兼容按中文列名自动匹配其他模板
 */
export function buildEquipmentFieldValues(
  eq: Partial<MedicalEquipment>,
  schemaFields: CaoliaoTemplateField[]
): { values: Record<string, string>; previewPairs: { fieldId: string; fieldName: string; value: string }[] } {
  const textFields = schemaFields.filter(
    (f) => f.variable !== false && (f.type === 'text' || f.type === 'textarea')
  );

  // 131886095 (五莲县人民医院 医疗设备模板) 精确字段 ID 映射
  const byKnownFieldId: Record<string, string> = {
    '2725267': cleanTextField(eq.categoryNo, 20),
    '2665649': cleanTextField(eq.category, 80),
    '2725268': cleanTextField(eq.level1No, 20),
    '2647280': cleanTextField(eq.level1Category, 80),
    '2725269': cleanTextField(eq.level2No, 20),
    '2665650': cleanTextField(eq.level2Category, 80),
    '2647281': cleanTextField(eq.name, 100),
    '2647282': cleanTextField(eq.model, 100),
    '2647283': cleanTextField(eq.sn, 100),
    '2647284': cleanTextField(eq.manufactureDate, 40),
    '2647285': cleanTextField(eq.enableDate, 40),
    '2647288': cleanTextField(eq.department, 80),
    '2907705': cleanTextField(eq.internalNo, 40),
    '2647292': cleanTextField(eq.manufacturer, 100),
    '2647293': cleanTextField(eq.registrationNo, 100),
    '2647294': cleanTextField(eq.productValidity, 20),
    '3005123': cleanTextField(eq.assetOwnership, 40),
    '3013308': cleanTextField(eq.assetNo, 60)
  };

  // 按中文名称通用匹配（适配射线装置、医用氧舱、压力表等其它院内模板）
  const resolveByFieldName = (fieldName: string): string => {
    const n = fieldName.trim();
    if (!n) return '';
    if (n === '类别代码') return cleanTextField(eq.categoryNo, 20);
    if (n === '类别' || n === '设备类别') return cleanTextField(eq.category, 80);
    if (n === '一级类别代码') return cleanTextField(eq.level1No, 20);
    if (n === '一级类别') return cleanTextField(eq.level1Category, 80);
    if (n === '二级类别代码') return cleanTextField(eq.level2No, 20);
    if (n === '二级类别') return cleanTextField(eq.level2Category, 80);
    if (n.includes('商品名称') || n.includes('设备名称') || n === '名称') return cleanTextField(eq.name, 100);
    if (n.includes('规格型号') || n.includes('设备型号') || n === '型号') return cleanTextField(eq.model, 100);
    if (n.includes('出厂编号') || n.includes('序列号')) return cleanTextField(eq.sn, 100);
    if (n.includes('出厂时间') || n.includes('出厂日期')) return cleanTextField(eq.manufactureDate, 40);
    if (n.includes('投用时间') || n.includes('启用日期') || n.includes('使用日期')) return cleanTextField(eq.enableDate, 40);
    if (n.includes('科室名称') || n.includes('使用科室') || n === '科室') return cleanTextField(eq.department, 80);
    if (n.includes('科内编号') || n.includes('内部编号')) return cleanTextField(eq.internalNo, 40);
    if (n.includes('生产企业') || n.includes('厂商') || n.includes('厂家')) return cleanTextField(eq.manufacturer, 100);
    if (n.includes('注册证')) return cleanTextField(eq.registrationNo, 100);
    if (n === '年限' || n.includes('使用年限') || n.includes('有效期')) return cleanTextField(eq.productValidity, 20);
    if (n.includes('资产归属')) return cleanTextField(eq.assetOwnership, 40);
    if (n.includes('资产码') || n.includes('资产编号')) return cleanTextField(eq.assetNo, 60);
    if (n.includes('安装地点') || n.includes('使用场所') || n.includes('位置')) {
      return cleanTextField(eq.usageLocation || eq.location, 100);
    }
    if (n.includes('责任人') || n.includes('管理人')) return cleanTextField(eq.manager, 40);
    return '';
  };

  const values: Record<string, string> = {};
  const previewPairs: { fieldId: string; fieldName: string; value: string }[] = [];

  for (const field of textFields) {
    const val = byKnownFieldId[field.field_id] || resolveByFieldName(field.name);
    if (val) {
      const capped = val.slice(0, field.max_length || 2000);
      values[field.field_id] = capped;
      previewPairs.push({
        fieldId: field.field_id,
        fieldName: field.name,
        value: capped
      });
    }
  }

  return { values, previewPairs };
}

function makeItemKey(eq: Partial<MedicalEquipment>, idx: number): string {
  const rawId = String(eq.id || `item_${idx + 1}`).replace(/[^a-zA-Z0-9_.:-]/g, '_');
  return `${rawId}_${idx + 1}`.slice(0, 64);
}

export async function prevalidateEquipmentCodes(params: {
  equipments: Partial<MedicalEquipment>[];
  templateId?: string;
  categoryId?: number;
  savePlan?: boolean;
  apiKey: string;
}) {
  const { equipments, templateId = DEFAULT_MEDICAL_TEMPLATE_ID, categoryId, savePlan = true, apiKey } = params;
  if (!Array.isArray(equipments) || equipments.length === 0) {
    throw new Error('请至少选择 1 台设备进行预校验');
  }
  if (equipments.length > 100) {
    throw new Error('草料批量建码单次最多支持 100 台设备，请分批处理');
  }

  const schema = await getTemplateSchemaCached(templateId, apiKey, true);
  const mappedPreview: {
    itemKey: string;
    equipmentId: string;
    codeName: string;
    fields: { fieldId: string; fieldName: string; value: string }[];
  }[] = [];

  const items = equipments.map((eq, idx) => {
    const itemKey = makeItemKey(eq, idx);
    const codeName = buildCaoliaoSubcodeName(eq);
    const { values, previewPairs } = buildEquipmentFieldValues(eq, schema.fields);
    mappedPreview.push({
      itemKey,
      equipmentId: String(eq.id || ''),
      codeName,
      fields: previewPairs
    });
    return {
      item_key: itemKey,
      name: codeName,
      values
    };
  });

  const effectiveCategoryId =
    typeof categoryId === 'number' && categoryId > 0
      ? categoryId
      : DEFAULT_MEDICAL_CAOLIAO_CATEGORY_ID;

  const payload: Record<string, any> = {
    template_id: schema.template_id,
    template_version: schema.template_version,
    save_plan: savePlan,
    items,
    category_id: effectiveCategoryId
  };

  const res = await callCaoliaoV2('qrcodes/prevalidate', payload, apiKey, 20000);
  const data = res.data || {};

  return {
    templateId: schema.template_id,
    templateName: schema.name,
    templateVersion: schema.template_version,
    planId: data.plan_id ? String(data.plan_id) : undefined,
    valid: data.valid !== false && (!Array.isArray(data.errors) || data.errors.length === 0),
    errors: data.errors || [],
    warnings: data.warnings || [],
    raw: data,
    mappedPreview
  };
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function extractResultItem(
  raw: any,
  keyToMeta: Map<string, { equipmentId: string; codeName: string }>,
  templateName: string
): CaoliaoMintResultItem {
  const itemKey = String(raw.item_key || raw.itemKey || '');
  const meta = keyToMeta.get(itemKey) || { equipmentId: '', codeName: '' };
  const qrcodeId = String(
    raw.qrcode_id || raw.code_id || raw.qrcode?.qrcode_id || raw.qrcode?.id || raw.id || ''
  ).trim();
  const webUrlRaw = String(
    raw.web_url || raw.url || raw.qrcode_url || raw.qrcode?.web_url || ''
  ).trim();
  const coding = String(raw.coding || raw.qrcode?.coding || '').trim();
  const statusRaw = String(raw.status || '').toLowerCase();

  const isFailed = statusRaw === 'failed' || statusRaw === 'error' || Boolean(raw.error || raw.error_message);
  const isPending = statusRaw === 'pending' || statusRaw === 'content_pending' || statusRaw === 'running';

  return {
    itemKey,
    equipmentId: meta.equipmentId,
    status: isFailed ? 'failed' : isPending && !qrcodeId ? 'pending' : qrcodeId ? 'succeeded' : 'failed',
    qrcodeId: qrcodeId || undefined,
    coding: coding || undefined,
    webUrl: isTrustedCaoliaoUrl(webUrlRaw) ? webUrlRaw : undefined,
    codeName: String(raw.name || meta.codeName || ''),
    templateName,
    error: raw.error_message || (typeof raw.error === 'string' ? raw.error : raw.error?.message)
  };
}

export async function createEquipmentCodesBatch(params: {
  equipments: Partial<MedicalEquipment>[];
  templateId?: string;
  categoryId?: number;
  planId?: string;
  idempotencyKey?: string;
  apiKey: string;
}): Promise<{
  taskId: string;
  taskStatus: string;
  templateId: string;
  templateName: string;
  results: CaoliaoMintResultItem[];
}> {
  const { equipments, templateId = DEFAULT_MEDICAL_TEMPLATE_ID, categoryId, planId, apiKey } = params;
  if (!Array.isArray(equipments) || equipments.length === 0) {
    throw new Error('请至少提供 1 台设备进行生码');
  }
  if (equipments.length > 100) {
    throw new Error('单次批量生码最多 100 台设备');
  }

  const schema = await getTemplateSchemaCached(templateId, apiKey, false);
  const keyToMeta = new Map<string, { equipmentId: string; codeName: string }>();

  const items = equipments.map((eq, idx) => {
    const itemKey = makeItemKey(eq, idx);
    const codeName = buildCaoliaoSubcodeName(eq);
    keyToMeta.set(itemKey, { equipmentId: String(eq.id || ''), codeName });
    const { values } = buildEquipmentFieldValues(eq, schema.fields);
    return {
      item_key: itemKey,
      name: codeName,
      values
    };
  });

  const safeIdempotencyKey =
    params.idempotencyKey && /^[a-zA-Z0-9_.:-]{1,128}$/.test(params.idempotencyKey)
      ? params.idempotencyKey
      : `medtech_mint_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;

  const createPayload: Record<string, any> = {
    idempotency_key: safeIdempotencyKey
  };

  if (planId && typeof planId === 'string' && planId.trim()) {
    createPayload.plan_id = planId.trim();
  } else {
    const effectiveCategoryId =
      typeof categoryId === 'number' && categoryId > 0
        ? categoryId
        : DEFAULT_MEDICAL_CAOLIAO_CATEGORY_ID;
    createPayload.template_id = schema.template_id;
    createPayload.template_version = schema.template_version;
    createPayload.items = items;
    createPayload.category_id = effectiveCategoryId;
  }

  const submitRes = await callCaoliaoV2('qrcodes/createBatch', createPayload, apiKey, 20000);
  const submitData = submitRes.data || {};
  const taskId = String(submitData.task_id || '');
  if (!taskId) {
    throw new Error('草料未返回批量建码任务 ID');
  }

  // 轮询任务状态（上限约 25 秒）
  let taskStatus = String(submitData.status || 'pending');
  const maxAttempts = 16;
  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    const waitSec = Math.min(Math.max(Number(submitData.poll_after_seconds) || 1.5, 1), 3);
    if (attempt > 0 || (taskStatus !== 'succeeded' && taskStatus !== 'failed')) {
      await sleep(attempt === 0 ? 1200 : waitSec * 1000);
    }
    const pollRes = await callCaoliaoV2('qrcodeTasks/get', { task_id: taskId }, apiKey);
    taskStatus = String(pollRes.data?.status || 'running').toLowerCase();
    if (taskStatus === 'succeeded' || taskStatus === 'failed' || taskStatus === 'partial_succeeded') {
      break;
    }
  }

  // 分页读取逐项结果
  const allResults: CaoliaoMintResultItem[] = [];
  let page = 1;
  while (page <= 10) {
    const resPage = await callCaoliaoV2(
      'qrcodeTasks/getResults',
      { task_id: taskId, page, page_size: 50 },
      apiKey
    );
    const list = Array.isArray(resPage.data?.items)
      ? resPage.data.items
      : Array.isArray(resPage.data?.list)
        ? resPage.data.list
        : [];
    for (const row of list) {
      allResults.push(extractResultItem(row, keyToMeta, schema.name));
    }
    if (!resPage.data?.has_more || list.length < 50) break;
    page += 1;
  }

  return {
    taskId,
    taskStatus,
    templateId: schema.template_id,
    templateName: schema.name,
    results: allResults
  };
}

export async function previewCaoliaoLabels(qrcodeIds: string[], apiKey: string) {
  const validIds = qrcodeIds.map((id) => String(id).trim()).filter((id) => /^\d{5,20}$/.test(id));
  if (validIds.length === 0) {
    return { items: [] as { qrcodeId: string; previewUrl: string }[], style: null };
  }

  // Fetch style config using first qrcodeId
  let style: any = null;
  let supportedFormats: string[] = ['a4_pdf', 'png_zip'];
  try {
    const cfgRes = await callCaoliaoV2('labels/getConfig', { qrcode_id: validIds[0] }, apiKey);
    style = cfgRes.data?.style || null;
    if (Array.isArray(cfgRes.data?.supported_formats)) {
      supportedFormats = cfgRes.data.supported_formats;
    }
  } catch {
    // non-fatal
  }

  // Caoliao preview_max_targets = 3
  const items: { qrcodeId: string; previewUrl: string }[] = [];
  const capped = validIds.slice(0, 12); // up to 4 chunks of 3
  for (let i = 0; i < capped.length; i += 3) {
    const chunk = capped.slice(i, i + 3);
    const res = await callCaoliaoV2('labels/preview', { qrcode_ids: chunk }, apiKey);
    const rawItems = Array.isArray(res.data?.items) ? res.data.items : [];
    for (const it of rawItems) {
      const url = String(it.preview_url || '').trim();
      if (isTrustedCaoliaoUrl(url)) {
        items.push({
          qrcodeId: String(it.qrcode_id || ''),
          previewUrl: url
        });
      }
    }
  }

  return { items, style, supportedFormats };
}

export async function exportCaoliaoLabels(params: {
  qrcodeIds: string[];
  format: 'a4_pdf' | 'png_zip';
  idempotencyKey?: string;
  apiKey: string;
}) {
  const { format, apiKey } = params;
  if (format !== 'a4_pdf' && format !== 'png_zip') {
    throw new Error('仅支持 a4_pdf 或 png_zip 标牌导出格式');
  }

  const validIds = Array.from(
    new Set(params.qrcodeIds.map((id) => String(id).trim()).filter((id) => /^\d{5,20}$/.test(id)))
  );
  if (validIds.length === 0) {
    throw new Error('没有可用于导出的有效草料数字 code_id');
  }
  if (validIds.length > 100) {
    throw new Error('草料官方标牌单次最多导出 100 个，请分批导出');
  }

  const safeIdempotencyKey =
    params.idempotencyKey && /^[a-zA-Z0-9_.:-]{1,128}$/.test(params.idempotencyKey)
      ? params.idempotencyKey
      : `medtech_lbl_${format}_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;

  const createRes = await callCaoliaoV2(
    'labelExports/create',
    {
      qrcode_ids: validIds,
      format,
      idempotency_key: safeIdempotencyKey
    },
    apiKey,
    20000
  );

  const taskId = String(createRes.data?.task_id || '');
  if (!taskId) {
    throw new Error('草料未返回标牌导出任务 ID');
  }

  let status = String(createRes.data?.status || 'pending').toLowerCase();
  let files: { url: string; filename?: string; size?: number; contentType?: string }[] = [];

  for (let attempt = 0; attempt < 18; attempt++) {
    await sleep(attempt === 0 ? 1500 : 2000);
    const pollRes = await callCaoliaoV2('labelExports/get', { task_id: taskId }, apiKey);
    const data = pollRes.data || {};
    status = String(data.status || 'running').toLowerCase();
    if (status === 'succeeded') {
      const rawFiles = Array.isArray(data.files) ? data.files : [];
      files = rawFiles
        .map((f: any) => ({
          url: String(f.download_url || f.url || '').trim(),
          filename: f.filename || f.name || `草料设备标牌_${format === 'a4_pdf' ? 'A4排版.pdf' : '高清图片包.zip'}`,
          size: typeof f.size === 'number' ? f.size : undefined,
          contentType: f.content_type || undefined
        }))
        .filter((f: any) => isTrustedCaoliaoUrl(f.url));
      break;
    }
    if (status === 'failed' || status === 'expired') {
      throw new Error(data.error_message || `标牌导出任务状态异常: ${status}`);
    }
  }

  return {
    taskId,
    status,
    format,
    count: validIds.length,
    files
  };
}

export async function listCaoliaoCreateTargets(
  apiKey: string,
  kind: 'projects' | 'categories' = 'categories',
  projectId: number = 0
) {
  const payload: Record<string, any> = {
    kind,
    page: 1,
    page_size: 100
  };
  if (kind === 'categories') {
    payload.project_id = projectId;
  }
  const res = await callCaoliaoV2('qrcodes/listCreateTargets', payload, apiKey);
  return res.data || {};
}

export async function listCaoliaoTemplateSubcodes(
  templateCodingOrUrl: string,
  apiKey: string,
  maxItems: number = 200
) {
  const items: any[] = [];
  let pageToken: string | undefined = undefined;
  let guard = 0;
  while (items.length < maxItems && guard < 10) {
    guard += 1;
    const payload: Record<string, any> = {
      template: templateCodingOrUrl,
      page_size: Math.min(50, maxItems - items.length)
    };
    if (pageToken) {
      payload.page_token = pageToken;
    }
    const res = await callCaoliaoV2('templates/listQrcodes', payload, apiKey);
    const data = res.data || {};
    const list = Array.isArray(data.items)
      ? data.items
      : Array.isArray(data.list)
        ? data.list
        : Array.isArray(data.qrcodes)
          ? data.qrcodes
          : [];
    items.push(...list);
    const nextToken = data.next_page_token || data.page_token;
    if (!nextToken || list.length === 0) break;
    pageToken = String(nextToken);
  }
  return items;
}

export async function getCaoliaoSubcodeDetail(
  templateCodingOrUrl: string,
  subcodeCodingOrUrl: string,
  apiKey: string
) {
  const res = await callCaoliaoV2(
    'templates/getSubcode',
    {
      template: templateCodingOrUrl,
      subcode: subcodeCodingOrUrl
    },
    apiKey
  );
  return res.data || {};
}

// ==================== 电脑及终端模板 (362574628 / q1v6JAx) 专用字段映射与同步 ====================

export function inferTerminalDeviceType(name?: string, model?: string): TerminalDeviceType {
  const text = `${name || ''} ${model || ''}`.toLowerCase();
  if (/pda|手持|移动护理|扫码枪|扫描枪|条码枪|平板|pad|handheld|urovo|zebra|优博讯|斑马|新大陆|东大集成/.test(text)) {
    return 'handheld_pda';
  }
  if (/服务器|server|机架|存储节点|刀片/.test(text)) {
    return 'server';
  }
  if (/工作站|workstation|阅片|precision|thinkstation|p360|p520/.test(text)) {
    return 'workstation';
  }
  if (/查房车|护理车|推车|笔记本|laptop|thinkpad|一体机|all-in-one/.test(text)) {
    return 'mobile_cart';
  }
  if (/自助|打印机|发卡机|叫号|屏|kiosk|printer/.test(text)) {
    return 'kiosk_other';
  }
  return 'desktop_pc';
}

export function inferTerminalManufacturer(name?: string, model?: string): string {
  const text = `${name || ''} ${model || ''}`;
  if (/lenovo|联想|启天|扬天|think/i.test(text)) return '联想 (Lenovo)';
  if (/dell|戴尔|optiplex|precision|poweredge/i.test(text)) return '戴尔 (DELL)';
  if (/hp|惠普|prodesk|elitedesk/i.test(text)) return '惠普 (HP)';
  if (/huawei|华为|擎云/i.test(text)) return '华为';
  if (/浪潮|inspur/i.test(text)) return '浪潮';
  if (/曙光|sugon/i.test(text)) return '中科曙光';
  if (/优博讯|urovo/i.test(text)) return '优博讯 (UROVO)';
  if (/斑马|zebra/i.test(text)) return '斑马 (Zebra)';
  if (/东大集成|seuic/i.test(text)) return '东大集成 (SEUIC)';
  if (/新大陆|newland/i.test(text)) return '新大陆';
  if (/同方|清华同方/i.test(text)) return '清华同方';
  if (/紫光|unis/i.test(text)) return '紫光';
  return '';
}

function normalizeDateForCaoliao(raw?: string | null): string {
  const s = String(raw || '').trim();
  if (!s) return '';
  const m = s.match(/(\d{4})[-/.年](\d{1,2})[-/.月](\d{1,2})/);
  if (m) {
    return `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`;
  }
  return '';
}

export function buildTerminalSubcodeName(t: Partial<TerminalAssetRecord>): string {
  const dept = cleanTextField(t.department, 24);
  const name = cleanTextField(t.name, 50) || '电脑终端';
  const flow = cleanTextField(t.serialFlowNo, 18);
  const base = dept && !name.includes(dept) ? `${dept}-${name}` : name;
  const full = flow ? `${base}(${flow})` : base;
  return full.slice(0, 100);
}

/**
 * 精准映射「电脑及终端」模板 (362574628) 的 12 个可变文本/日期字段
 */
export function buildTerminalFieldValues(
  t: Partial<TerminalAssetRecord>,
  schemaFields: CaoliaoTemplateField[]
): { values: Record<string, string>; previewPairs: { fieldId: string; fieldName: string; value: string }[] } {
  const writableFields = schemaFields.filter(
    (f) => f.variable !== false && (f.type === 'text' || f.type === 'textarea' || f.type === 'date')
  );

  // 362574628 (五莲县人民医院 电脑及终端) 精确字段 ID 映射
  const byKnownFieldId: Record<string, string> = {
    '64002422997020': cleanTextField(t.name, 100),
    '64002422997021': cleanTextField(t.model, 100),
    '64002422997024': cleanTextField(t.sn, 100),
    '64002422997025': cleanTextField(t.department, 80),
    '64002422997026': cleanTextField(t.serialFlowNo, 60),
    '64006652952577': normalizeDateForCaoliao(t.enableDate),
    '64009786097665': cleanTextField(t.ipAddress, 60),
    '64009786097666': cleanTextField(t.hostLevel, 40),
    '64009786097667': cleanTextField(t.displayInterface, 60),
    '64009786097668': cleanTextField(t.cpuSpec, 80),
    '64009786097669': cleanTextField(t.hostname, 80),
    '64018134859777': cleanTextField(t.location, 100)
  };

  const resolveByFieldName = (fieldName: string): string => {
    const n = fieldName.trim();
    if (n === '名称' || n.includes('设备名称')) return cleanTextField(t.name, 100);
    if (n.includes('产品型号') || n.includes('规格型号') || n === '型号') return cleanTextField(t.model, 100);
    if (n.toUpperCase() === 'SN' || n.includes('序列号') || n.includes('出厂编号')) return cleanTextField(t.sn, 100);
    if (n.includes('归属科室') || n.includes('科室')) return cleanTextField(t.department, 80);
    if (n.includes('流水号') || n.includes('资产码') || n.includes('编号')) return cleanTextField(t.serialFlowNo, 60);
    if (n.includes('投用日期') || n.includes('启用日期')) return normalizeDateForCaoliao(t.enableDate);
    if (n.toUpperCase().includes('IP')) return cleanTextField(t.ipAddress, 60);
    if (n.includes('主机等级') || n.includes('等级')) return cleanTextField(t.hostLevel, 40);
    if (n.includes('显示接口') || n.includes('接口')) return cleanTextField(t.displayInterface, 60);
    if (n.toUpperCase().includes('CPU') || n.includes('处理器')) return cleanTextField(t.cpuSpec, 80);
    if (n.includes('主机名')) return cleanTextField(t.hostname, 80);
    if (n.includes('当前所在位置') || n.includes('位置')) return cleanTextField(t.location, 100);
    return '';
  };

  const values: Record<string, string> = {};
  const previewPairs: { fieldId: string; fieldName: string; value: string }[] = [];

  for (const field of writableFields) {
    let val = byKnownFieldId[field.field_id] || resolveByFieldName(field.name);
    if (field.type === 'date') {
      val = normalizeDateForCaoliao(val);
    }
    if (val) {
      const capped = val.slice(0, field.max_length || 2000);
      values[field.field_id] = capped;
      previewPairs.push({
        fieldId: field.field_id,
        fieldName: field.name,
        value: capped
      });
    }
  }

  return { values, previewPairs };
}

export async function prevalidateTerminalCodes(params: {
  terminals: Partial<TerminalAssetRecord>[];
  templateId?: string;
  categoryId?: number;
  savePlan?: boolean;
  apiKey: string;
}) {
  const {
    terminals,
    templateId = TERMINAL_CAOLIAO_TEMPLATE_ID,
    categoryId,
    savePlan = true,
    apiKey
  } = params;

  if (!Array.isArray(terminals) || terminals.length === 0) {
    throw new Error('请至少选择 1 台终端设备进行预校验');
  }
  if (terminals.length > 100) {
    throw new Error('单次批量建码最多支持 100 台终端');
  }

  const schema = await getTemplateSchemaCached(templateId, apiKey, true);
  const mappedPreview: {
    itemKey: string;
    terminalId: string;
    codeName: string;
    fields: { fieldId: string; fieldName: string; value: string }[];
  }[] = [];

  const items = terminals.map((t, idx) => {
    const rawId = String(t.id || `term_${idx + 1}`).replace(/[^a-zA-Z0-9_.:-]/g, '_');
    const itemKey = `${rawId}_${idx + 1}`.slice(0, 64);
    const codeName = buildTerminalSubcodeName(t);
    const { values, previewPairs } = buildTerminalFieldValues(t, schema.fields);
    mappedPreview.push({
      itemKey,
      terminalId: String(t.id || ''),
      codeName,
      fields: previewPairs
    });
    return {
      item_key: itemKey,
      name: codeName,
      values
    };
  });

  const payload: Record<string, any> = {
    template_id: schema.template_id,
    template_version: schema.template_version,
    save_plan: savePlan,
    items
  };
  if (typeof categoryId === 'number' && categoryId > 0) {
    payload.category_id = categoryId;
  }

  const res = await callCaoliaoV2('qrcodes/prevalidate', payload, apiKey, 20000);
  const data = res.data || {};

  return {
    templateId: schema.template_id,
    templateName: schema.name,
    templateVersion: schema.template_version,
    planId: data.plan_id ? String(data.plan_id) : undefined,
    valid: data.valid !== false && (!Array.isArray(data.errors) || data.errors.length === 0),
    errors: data.errors || [],
    warnings: data.warnings || [],
    mappedPreview
  };
}

export async function createTerminalCodesBatch(params: {
  terminals: Partial<TerminalAssetRecord>[];
  templateId?: string;
  categoryId?: number;
  planId?: string;
  idempotencyKey?: string;
  apiKey: string;
}) {
  const {
    terminals,
    templateId = TERMINAL_CAOLIAO_TEMPLATE_ID,
    categoryId,
    planId,
    apiKey
  } = params;

  if (!Array.isArray(terminals) || terminals.length === 0) {
    throw new Error('请至少提供 1 台终端执行生码');
  }
  if (terminals.length > 100) {
    throw new Error('单次批量生码最多 100 台终端');
  }

  const schema = await getTemplateSchemaCached(templateId, apiKey, false);
  const keyToMeta = new Map<string, { equipmentId: string; codeName: string }>();

  const items = terminals.map((t, idx) => {
    const rawId = String(t.id || `term_${idx + 1}`).replace(/[^a-zA-Z0-9_.:-]/g, '_');
    const itemKey = `${rawId}_${idx + 1}`.slice(0, 64);
    const codeName = buildTerminalSubcodeName(t);
    keyToMeta.set(itemKey, { equipmentId: String(t.id || ''), codeName });
    const { values } = buildTerminalFieldValues(t, schema.fields);
    return {
      item_key: itemKey,
      name: codeName,
      values
    };
  });

  const safeIdempotencyKey =
    params.idempotencyKey && /^[a-zA-Z0-9_.:-]{1,128}$/.test(params.idempotencyKey)
      ? params.idempotencyKey
      : `medtech_term_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;

  const createPayload: Record<string, any> = {
    idempotency_key: safeIdempotencyKey
  };

  if (planId && typeof planId === 'string' && planId.trim()) {
    createPayload.plan_id = planId.trim();
  } else {
    createPayload.template_id = schema.template_id;
    createPayload.template_version = schema.template_version;
    createPayload.items = items;
    if (typeof categoryId === 'number' && categoryId > 0) {
      createPayload.category_id = categoryId;
    }
  }

  const submitRes = await callCaoliaoV2('qrcodes/createBatch', createPayload, apiKey, 20000);
  const submitData = submitRes.data || {};
  const taskId = String(submitData.task_id || '');
  if (!taskId) {
    throw new Error('草料未返回批量建码任务 ID');
  }

  let taskStatus = String(submitData.status || 'pending');
  for (let attempt = 0; attempt < 16; attempt++) {
    const waitSec = Math.min(Math.max(Number(submitData.poll_after_seconds) || 1.5, 1), 3);
    if (attempt > 0 || (taskStatus !== 'succeeded' && taskStatus !== 'failed')) {
      await sleep(attempt === 0 ? 1200 : waitSec * 1000);
    }
    const pollRes = await callCaoliaoV2('qrcodeTasks/get', { task_id: taskId }, apiKey);
    taskStatus = String(pollRes.data?.status || 'running').toLowerCase();
    if (taskStatus === 'succeeded' || taskStatus === 'failed' || taskStatus === 'partial_succeeded') {
      break;
    }
  }

  const allResults: CaoliaoMintResultItem[] = [];
  let page = 1;
  while (page <= 10) {
    const resPage = await callCaoliaoV2(
      'qrcodeTasks/getResults',
      { task_id: taskId, page, page_size: 50 },
      apiKey
    );
    const list = Array.isArray(resPage.data?.items)
      ? resPage.data.items
      : Array.isArray(resPage.data?.list)
        ? resPage.data.list
        : [];
    for (const row of list) {
      allResults.push(extractResultItem(row, keyToMeta, schema.name));
    }
    if (!resPage.data?.has_more || list.length < 50) break;
    page += 1;
  }

  return {
    taskId,
    taskStatus,
    templateId: schema.template_id,
    templateName: schema.name,
    results: allResults
  };
}

function extractFieldMapFromSubcodeDetail(detail: any): Record<string, string> {
  const map: Record<string, string> = {};
  const pushPair = (key: unknown, val: unknown) => {
    const k = String(key || '').trim();
    if (!k) return;
    let v = '';
    if (typeof val === 'string' || typeof val === 'number') {
      v = String(val).trim();
    } else if (Array.isArray(val)) {
      const first = val[0];
      if (typeof first === 'string') v = first.trim();
      else if (first && typeof first === 'object') {
        v = String(first.url || first.value || first.text || first.name || '').trim();
      }
    } else if (val && typeof val === 'object') {
      const obj = val as any;
      if (Array.isArray(obj.images) && obj.images.length > 0) {
        const img0 = obj.images[0];
        v = typeof img0 === 'string' ? img0.trim() : String(img0?.url || img0?.src || '').trim();
      } else {
        v = String(obj.url || obj.value || obj.text || obj.content || '').trim();
      }
    }
    if (v && v !== '-' && !map[k]) {
      map[k] = v;
    }
  };

  // Recursively scan groups / fields / components / variable_values / values
  const visit = (node: any) => {
    if (!node || typeof node !== 'object') return;
    if (Array.isArray(node)) {
      for (const item of node) visit(item);
      return;
    }
    // Direct field object patterns
    if (node.field_id !== undefined && (node.value !== undefined || node.content !== undefined || node.text !== undefined)) {
      const val = node.value ?? node.content ?? node.text;
      pushPair(String(node.field_id), val);
      if (node.name || node.title || node.label) {
        pushPair(String(node.name || node.title || node.label), val);
      }
    } else if ((node.name || node.title || node.label) && (node.value !== undefined || node.text !== undefined || node.url !== undefined)) {
      const val = node.value ?? node.text ?? node.url;
      pushPair(String(node.name || node.title || node.label), val);
    }
    // Key-value map under values / variable_values / fields_map
    for (const mapKey of ['values', 'variable_values', 'field_values']) {
      const obj = node[mapKey];
      if (obj && typeof obj === 'object' && !Array.isArray(obj)) {
        for (const [k, v] of Object.entries(obj)) {
          pushPair(k, v);
        }
      }
    }
    // Traverse known nested containers
    for (const childKey of ['groups', 'fields', 'components', 'blocks', 'items', 'content', 'subcode', 'data']) {
      if (node[childKey] && typeof node[childKey] === 'object') {
        visit(node[childKey]);
      }
    }
  };

  visit(detail);
  return map;
}

export async function fetchAllCaoliaoTerminals(apiKey: string, maxItems: number = 200): Promise<TerminalAssetRecord[]> {
  const subcodes = await listCaoliaoTemplateSubcodes(TERMINAL_CAOLIAO_TEMPLATE_CODING, apiKey, maxItems);
  const nowStr = new Date().toLocaleString('zh-CN', { hour12: false });
  const results: TerminalAssetRecord[] = [];

  // Fetch details in rate-limit-safe batches (4 concurrent requests with 420ms interval <= 10/s)
  const batchSize = 4;
  for (let i = 0; i < subcodes.length; i += batchSize) {
    const chunk = subcodes.slice(i, i + batchSize);
    const details = await Promise.all(
      chunk.map(async (item: any) => {
        const coding = String(item.coding || '').trim();
        let detail: any = null;
        if (coding) {
          try {
            detail = await getCaoliaoSubcodeDetail(TERMINAL_CAOLIAO_TEMPLATE_CODING, coding, apiKey);
          } catch {
            detail = null;
          }
        }
        return { item, detail };
      })
    );

    for (const { item, detail } of details) {
      const codeId = String(item.id || item.qrcode_id || '').trim();
      const coding = String(item.coding || '').trim();
      const rawUrl = String(detail?.web_url || detail?.url || (coding ? `https://qr61.cn/oTiEcM/${coding}` : '')).trim();
      const fieldMap = detail ? extractFieldMapFromSubcodeDetail(detail) : {};

      const name = fieldMap['64002422997020'] || fieldMap['名称'] || String(item.name || '').trim() || '计算机终端';
      const model = fieldMap['64002422997021'] || fieldMap['产品型号'] || '';
      const sn = fieldMap['64002422997024'] || fieldMap['SN'] || '';
      const department = fieldMap['64002422997025'] || fieldMap['归属科室'] || '未分配科室';
      const serialFlowNo = fieldMap['64002422997026'] || fieldMap['流水号'] || '';
      const enableDate = normalizeDateForCaoliao(fieldMap['64006652952577'] || fieldMap['投用日期'] || '');
      const ipAddress = fieldMap['64009786097665'] || fieldMap['IP地址'] || '';
      const hostLevel = fieldMap['64009786097666'] || fieldMap['当前主机等级'] || '';
      const displayInterface = fieldMap['64009786097667'] || fieldMap['显示接口'] || '';
      const cpuSpec = fieldMap['64009786097668'] || fieldMap['CPU'] || '';
      const hostname = fieldMap['64009786097669'] || fieldMap['主机名'] || '';
      const location = fieldMap['64018134859777'] || fieldMap['当前所在位置'] || '';
      const rawPhoto = fieldMap['64002422997040'] || fieldMap['外观展示'] || '';

      results.push({
        id: codeId ? `TERM-CL-${codeId}` : `TERM-CL-${coding || Date.now()}`,
        name,
        terminalType: inferTerminalDeviceType(name, model),
        model: model || '-',
        sn: sn || '-',
        department,
        serialFlowNo,
        enableDate,
        ipAddress,
        hostLevel,
        displayInterface,
        cpuSpec,
        hostname,
        location,
        photoUrl: isTrustedCaoliaoUrl(rawPhoto) ? rawPhoto : undefined,
        manufacturer: inferTerminalManufacturer(name, model) || undefined,
        status: '在用正常',
        codeId: codeId || undefined,
        caoliaoCoding: coding || undefined,
        caoliaoUrl: isTrustedCaoliaoUrl(rawUrl) ? rawUrl : undefined,
        caoliaoCodeName: String(item.name || name),
        caoliaoTemplateId: TERMINAL_CAOLIAO_TEMPLATE_ID,
        caoliaoTemplateName: TERMINAL_CAOLIAO_TEMPLATE_NAME,
        caoliaoDirectory: TERMINAL_CAOLIAO_TEMPLATE_NAME,
        caoliaoStatus: '正常',
        source: 'caoliao_sync',
        lastCaoliaoSyncAt: nowStr,
        updatedAt: nowStr
      });
    }

    if (i + batchSize < subcodes.length) {
      await sleep(420);
    }
  }

  return results;
}

/**
 * 调拨 / 借用 / 归还后，将最新归属科室、当前所在位置、IP地址、主机名回写至草料活码子码
 * 机身二维码标签无需重新打印粘贴，扫码即可展示最新在位信息
 */
export async function updateCaoliaoTerminalSubcode(params: {
  qrcodeId: string;
  department?: string;
  location?: string;
  ipAddress?: string;
  hostname?: string;
  name?: string;
  apiKey: string;
}): Promise<{ synced: boolean; updatedFields: string[]; note: string }> {
  const { qrcodeId, department, location, ipAddress, hostname, name, apiKey } = params;
  const cleanId = String(qrcodeId || '').trim();
  if (!isNumericCaoliaoId(cleanId)) {
    return { synced: false, updatedFields: [], note: '未绑定草料数字 code_id，跳过云端回写' };
  }
  if (!apiKey) {
    return { synced: false, updatedFields: [], note: '未配置草料 OpenAPI V2 密钥' };
  }

  const editStateRes = await callCaoliaoV2('qrcodes/getEditState', { qrcode_id: cleanId }, apiKey, 12000);
  const state = editStateRes.data || {};
  const version = String(state.version || '').trim();
  if (!version) {
    return { synced: false, updatedFields: [], note: '草料未返回子码编辑版本号' };
  }

  // 根据子码现有字段或已知 362574628 字段 ID 组装增量更新 values
  const fieldsArr: any[] = Array.isArray(state.fields)
    ? state.fields
    : Array.isArray(state.groups)
      ? state.groups.flatMap((g: any) => (Array.isArray(g.fields) ? g.fields : []))
      : [];
  const validFieldIds = new Set(fieldsArr.map((f: any) => String(f.field_id || '')));

  const values: Record<string, string> = {};
  const updatedFields: string[] = [];

  const setIfValid = (fieldId: string, label: string, rawVal?: string) => {
    if (rawVal === undefined) return;
    const cleaned = cleanTextField(rawVal, 120);
    if (!cleaned) return;
    if (validFieldIds.size === 0 || validFieldIds.has(fieldId)) {
      values[fieldId] = cleaned;
      updatedFields.push(label);
    }
  };

  setIfValid('64002422997025', '归属科室', department);
  setIfValid('64018134859777', '当前所在位置', location);
  setIfValid('64009786097665', 'IP地址', ipAddress);
  setIfValid('64009786097669', '主机名', hostname);
  setIfValid('64002422997020', '名称', name);

  if (Object.keys(values).length === 0) {
    return { synced: false, updatedFields: [], note: '无需要回写草料的变动字段' };
  }

  const idempotencyKey = `medtech_edit_${cleanId}_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;
  await callCaoliaoV2(
    'qrcodeChildren/edit',
    {
      qrcode_id: cleanId,
      version,
      idempotency_key: idempotencyKey,
      values
    },
    apiKey,
    15000
  );

  return {
    synced: true,
    updatedFields,
    note: `已自动回写草料活码 (${updatedFields.join('、')})`
  };
}

// ==================== 医疗设备标准模板 (131886095) 子码回写、表单记录写入与能力探测 ====================

export interface OpenApiV2ProbeResult {
  reachable: boolean;
  specVersion?: string;
  totalRpcEndpoints: number;
  endpointGroups: { group: string; label: string; methods: string[] }[];
  supportsRecordWrite: boolean;
  supportsSubcodeEdit: boolean;
  supportsBatchMint: boolean;
  supportsLabelExport: boolean;
  supportsCertificateVerify: boolean;
  note?: string;
}

let cachedOpenApiProbe: { data: OpenApiV2ProbeResult; fetchedAt: number } | null = null;
const OPENAPI_PROBE_TTL_MS = 15 * 60 * 1000;

const RPC_GROUP_LABELS: Record<string, string> = {
  qrcodes: '活码创建与状态查询',
  qrcodeChildren: '子码字段增量更新',
  qrcodeTasks: '批量异步建码任务',
  templates: '模板结构与子码读取',
  record: '动态表单记录读写',
  records: '动态表单记录读写',
  labels: '官方标牌样式与预览',
  labelExports: '官方标牌 PDF/PNG 导出',
  certificates: '核销凭证与状态推进',
  auth: '组织上下文与权限',
  usage: '接口额度与速率监控',
  metrics: '运营统计指标查询'
};

/**
 * 探测草料官方 https://open.cli.im/openapi.json 获取当前在线 V2 RPC 能力清单
 */
export async function probeOpenApiV2Schema(forceRefresh: boolean = false): Promise<OpenApiV2ProbeResult> {
  if (!forceRefresh && cachedOpenApiProbe && Date.now() - cachedOpenApiProbe.fetchedAt < OPENAPI_PROBE_TTL_MS) {
    return cachedOpenApiProbe.data;
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);
  try {
    const res = await fetch('https://open.cli.im/openapi.json', {
      method: 'GET',
      headers: { Accept: 'application/json' },
      signal: controller.signal
    });
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }
    const spec: any = await res.json();
    const pathsObj = spec?.paths && typeof spec.paths === 'object' ? spec.paths : {};
    const groupMap = new Map<string, string[]>();
    const allMethods: string[] = [];

    for (const rawPath of Object.keys(pathsObj)) {
      const m = rawPath.match(/^\/api\/v2\/rpc\/([a-zA-Z0-9_-]+)\/([a-zA-Z0-9_-]+)$/);
      if (m) {
        const group = m[1];
        const method = `${group}/${m[2]}`;
        allMethods.push(method);
        const list = groupMap.get(group) || [];
        list.push(method);
        groupMap.set(group, list);
      }
    }

    const endpointGroups = Array.from(groupMap.entries())
      .map(([group, methods]) => ({
        group,
        label: RPC_GROUP_LABELS[group] || group,
        methods: methods.sort()
      }))
      .sort((a, b) => b.methods.length - a.methods.length);

    const hasMethod = (pattern: RegExp) => allMethods.some((m) => pattern.test(m));

    const result: OpenApiV2ProbeResult = {
      reachable: true,
      specVersion: String(spec?.info?.version || spec?.openapi || 'v2'),
      totalRpcEndpoints: allMethods.length,
      endpointGroups,
      supportsRecordWrite: hasMethod(/^(record|records)\/(addRecord|create|submit)/i),
      supportsSubcodeEdit: hasMethod(/^qrcodeChildren\/edit$/i) || hasMethod(/^qrcodes\/edit$/i),
      supportsBatchMint: hasMethod(/^qrcodes\/createBatch$/i),
      supportsLabelExport: hasMethod(/^labelExports\/create$/i),
      supportsCertificateVerify: hasMethod(/^certificates\/verify$/i),
      note: `已实时解析 open.cli.im/openapi.json，发现 ${allMethods.length} 个 OpenAPI V2 RPC 接口`
    };

    cachedOpenApiProbe = { data: result, fetchedAt: Date.now() };
    return result;
  } catch (err: any) {
    // Fallback baseline reflects documented & already verified OpenAPI V2 capabilities
    const fallback: OpenApiV2ProbeResult = {
      reachable: false,
      specVersion: 'v2 (本地基线)',
      totalRpcEndpoints: 14,
      endpointGroups: [
        { group: 'qrcodes', label: RPC_GROUP_LABELS.qrcodes, methods: ['qrcodes/prevalidate', 'qrcodes/createBatch', 'qrcodes/getEditState', 'qrcodes/listCreateTargets'] },
        { group: 'qrcodeChildren', label: RPC_GROUP_LABELS.qrcodeChildren, methods: ['qrcodeChildren/edit'] },
        { group: 'record', label: RPC_GROUP_LABELS.record, methods: ['record/addRecord', 'record/getRecords'] },
        { group: 'templates', label: RPC_GROUP_LABELS.templates, methods: ['templates/listEditable', 'templates/getSchema', 'templates/listQrcodes', 'templates/getSubcode'] },
        { group: 'labelExports', label: RPC_GROUP_LABELS.labelExports, methods: ['labelExports/create', 'labelExports/get'] },
        { group: 'certificates', label: RPC_GROUP_LABELS.certificates, methods: ['certificates/verify'] }
      ],
      supportsRecordWrite: true,
      supportsSubcodeEdit: true,
      supportsBatchMint: true,
      supportsLabelExport: true,
      supportsCertificateVerify: true,
      note: `实时拉取 openapi.json 超时或受限 (${err?.message || 'network'})，已自动启用本地已验证 V2 能力基线`
    };
    return fallback;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * 医疗设备台账变更（调科、科内编号、状态备注、资产码、年限/检定等）直接回写草料子码字段 (模板 131886095)
 */
export async function updateCaoliaoMedicalEquipmentSubcode(params: {
  qrcodeId: string;
  updates: Partial<{
    name: string;
    model: string;
    sn: string;
    department: string;
    internalNo: string;
    manufacturer: string;
    registrationNo: string;
    productValidity: string;
    assetOwnership: string;
    assetNo: string;
  }>;
  idempotencyKey?: string;
  apiKey: string;
}): Promise<{ synced: boolean; updatedFields: string[]; note: string; rawResponse?: any }> {
  const { qrcodeId, updates, apiKey } = params;
  const cleanId = String(qrcodeId || '').trim();
  if (!isNumericCaoliaoId(cleanId)) {
    return { synced: false, updatedFields: [], note: '未绑定草料数字 code_id，跳过子码字段回写' };
  }
  if (!apiKey) {
    return { synced: false, updatedFields: [], note: '未配置草料 OpenAPI V2 密钥' };
  }

  const editStateRes = await callCaoliaoV2('qrcodes/getEditState', { qrcode_id: cleanId }, apiKey, 12000);
  const state = editStateRes.data || {};
  const version = String(state.version || '').trim();
  if (!version) {
    return { synced: false, updatedFields: [], note: '草料未返回子码编辑版本号' };
  }

  const fieldsArr: any[] = Array.isArray(state.fields)
    ? state.fields
    : Array.isArray(state.groups)
      ? state.groups.flatMap((g: any) => (Array.isArray(g.fields) ? g.fields : []))
      : [];
  const validFieldIds = new Set(fieldsArr.map((f: any) => String(f.field_id || '')));

  const values: Record<string, string> = {};
  const updatedFields: string[] = [];

  const fieldDefs: Array<{ id: string; label: string; val?: string; maxLen?: number }> = [
    { id: '2647281', label: '商品名称', val: updates.name, maxLen: 100 },
    { id: '2647282', label: '规格型号', val: updates.model, maxLen: 100 },
    { id: '2647283', label: '出厂编号', val: updates.sn, maxLen: 100 },
    { id: '2647288', label: '科室名称', val: updates.department, maxLen: 80 },
    { id: '2907705', label: '科内编号', val: updates.internalNo, maxLen: 40 },
    { id: '2647292', label: '生产企业', val: updates.manufacturer, maxLen: 100 },
    { id: '2647293', label: '注册证号', val: updates.registrationNo, maxLen: 100 },
    { id: '2647294', label: '年限/效期', val: updates.productValidity, maxLen: 30 },
    { id: '3005123', label: '资产归属', val: updates.assetOwnership, maxLen: 40 },
    { id: '3013308', label: '资产码', val: updates.assetNo, maxLen: 60 }
  ];

  for (const def of fieldDefs) {
    if (def.val === undefined) continue;
    const cleaned = cleanTextField(def.val, def.maxLen || 100);
    if (!cleaned) continue;
    if (validFieldIds.size === 0 || validFieldIds.has(def.id)) {
      values[def.id] = cleaned;
      updatedFields.push(def.label);
    }
  }

  if (Object.keys(values).length === 0) {
    return { synced: false, updatedFields: [], note: '无匹配到草料子码可变字段的变动项' };
  }

  const safeKey =
    params.idempotencyKey && /^[a-zA-Z0-9_.:-]{1,128}$/.test(params.idempotencyKey)
      ? params.idempotencyKey
      : `medtech_eq_edit_${cleanId}_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;

  const editRes = await callCaoliaoV2(
    'qrcodeChildren/edit',
    {
      qrcode_id: cleanId,
      version,
      idempotency_key: safeKey,
      values
    },
    apiKey,
    15000
  );

  return {
    synced: true,
    updatedFields,
    note: `已自动回写医疗设备草料子码 (${updatedFields.join('、')})`,
    rawResponse: editRes.data || editRes
  };
}

/**
 * 向指定活码关联表单写入一条动态业务记录（审批节点、维修进度、台账变更、巡检保养、借还报废等）
 * 调用草料 OpenAPI V2: record/addRecord
 */
export async function addCaoliaoFormRecord(params: {
  codeId: string;
  tplId: string;
  fields: Array<{
    field_id: number | string;
    field_type: string;
    field_value: string;
  }>;
  apiKey: string;
}): Promise<{ recordId?: string; rawResponse: any }> {
  const cleanCodeId = String(params.codeId || '').trim();
  const cleanTplId = String(params.tplId || '').trim();
  if (!isNumericCaoliaoId(cleanCodeId)) {
    throw new Error('缺少有效的草料数字 code_id，无法写入表单记录');
  }
  if (!/^\d{3,20}$/.test(cleanTplId)) {
    throw new Error('缺少有效的草料目标表单模板 ID (tpl_id)');
  }

  const normalizedFields = params.fields
    .filter((f) => f && f.field_id !== undefined && String(f.field_value ?? '').trim() !== '')
    .filter((f) => /^\d+$/.test(String(f.field_id).trim()))
    .map((f) => ({
      field_id: Number(String(f.field_id).trim()),
      field_type: f.field_type === 'date' ? 'text' : (f.field_type || 'text'),
      field_value: String(f.field_value).slice(0, 1500)
    }));

  if (normalizedFields.length === 0) {
    throw new Error('写回表单字段缺少草料真实数字 field_id，请在「草料深度集成 → 五大场景路由」点击「一键创建派工通知表单」或「读取表单字段」完成字段映射');
  }

  const res = await callCaoliaoV2(
    'record/addRecord',
    {
      code_id: Number(cleanCodeId),
      tpl_id: Number(cleanTplId),
      fields: normalizedFields
    },
    params.apiKey,
    15000
  );

  const data = res.data || {};
  const recordId = String(data.record_id || data.id || data.data_id || '').trim() || undefined;
  return {
    recordId,
    rawResponse: data
  };
}

// ==================== 草料成员同步 (OpenAPI V1 member/addMember) 与表单拉取 (OpenAPI V2) ====================

export interface CaoliaoMemberPushResult {
  total: number;
  successCount: number;
  failedCount: number;
  failedMessages: string[];
  rawResponse?: any;
}

/**
 * 调用草料官方接口批量新增/编辑组织成员（入库后成员关注草料/企业微信公众号即可接收表单通知、审批与@协作消息）
 * POST https://open.cli.im/api/member/addMember
 */
export async function pushMembersToCaoliaoV1(
  members: Array<{ name: string; phone: string }>,
  apiKey: string,
  timeoutMs: number = 15000
): Promise<CaoliaoMemberPushResult> {
  if (!apiKey) {
    throw new Error('尚未配置草料 API Key，无法推送成员至草料企业成员库');
  }
  const cleanList = members
    .map((m) => ({
      name: String(m.name || '').trim().slice(0, 40),
      phone: String(m.phone || '').replace(/\D/g, '').trim()
    }))
    .filter((m) => m.name.length > 0 && /^1[3-9]\d{9}$/.test(m.phone));

  if (cleanList.length === 0) {
    throw new Error('没有符合 11 位中国大陆手机号规范的有效成员可推送');
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch('https://open.cli.im/api/member/addMember', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({ list: cleanList }),
      signal: controller.signal
    });
    const text = await res.text();
    let parsed: any = null;
    try {
      parsed = JSON.parse(text);
    } catch {
      throw new Error(`草料成员接口返回非 JSON 响应 (HTTP ${res.status})`);
    }
    if (!res.ok || (typeof parsed?.code === 'number' && parsed.code !== 0 && parsed.code !== 200)) {
      const errMsg = parsed?.message || parsed?.msg || parsed?.error || `HTTP ${res.status}`;
      throw new Error(`草料成员同步接口返回失败：${errMsg}`);
    }
    const payload = parsed?.data || parsed || {};
    const successCount =
      typeof payload.successCount === 'number'
        ? payload.successCount
        : typeof payload.success_count === 'number'
          ? payload.success_count
          : cleanList.length;
    const failedCount =
      typeof payload.failedCount === 'number'
        ? payload.failedCount
        : typeof payload.failed_count === 'number'
          ? payload.failed_count
          : 0;
    const rawFailed = Array.isArray(payload.failedMessages)
      ? payload.failedMessages
      : Array.isArray(payload.failed_messages)
        ? payload.failed_messages
        : [];
    return {
      total: cleanList.length,
      successCount,
      failedCount,
      failedMessages: rawFailed.map((x: any) => (typeof x === 'string' ? x : JSON.stringify(x))),
      rawResponse: parsed
    };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * 拉取草料账号下的真实表单列表 (OpenAPI V2: record/getFormList)
 */
export async function listCaoliaoFormsV2(
  apiKey: string,
  searchKey?: string
): Promise<Array<{ tplId: string; name: string; number?: string; typeText?: string; note?: string }>> {
  const results: Array<{ tplId: string; name: string; number?: string; typeText?: string; note?: string }> = [];
  for (let page = 1; page <= 5; page++) {
    const payload: Record<string, any> = { page, page_size: 20 };
    if (searchKey && searchKey.trim()) {
      payload.search_key = searchKey.trim();
    }
    const res = await callCaoliaoV2('record/getFormList', payload, apiKey, 12000);
    const data = res.data || {};
    const list = Array.isArray(data.list) ? data.list : Array.isArray(data.items) ? data.items : [];
    for (const item of list) {
      const id = String(item.id || item.tpl_id || '').trim();
      if (!id) continue;
      results.push({
        tplId: id,
        name: String(item.name || item.title || `表单 ${id}`).trim(),
        number: item.number ? String(item.number) : undefined,
        typeText: item.type_text ? String(item.type_text) : undefined,
        note: item.note ? String(item.note) : undefined
      });
    }
    const lastPage = Number(data.page?.last_page || 1);
    if (page >= lastPage || list.length < 20) break;
  }
  return results;
}

/**
 * 拉取指定表单的完整字段结构 (OpenAPI V2: forms/getTemplate)
 */
export async function getCaoliaoFormTemplateV2(
  tplId: string | number,
  apiKey: string
): Promise<{
  tplId: string;
  name: string;
  fields: Array<{ fieldId: string; name: string; fieldType: string; required?: boolean }>;
  raw: any;
}> {
  const cleanId = String(tplId || '').trim();
  if (!/^\d{2,20}$/.test(cleanId)) {
    throw new Error('无效的草料表单模板 ID (tpl_id)');
  }
  const res = await callCaoliaoV2('forms/getTemplate', { tpl_id: Number(cleanId) }, apiKey, 12000);
  const outer = res.data || {};
  const inner = outer.data && typeof outer.data === 'object' ? outer.data : outer;
  const rawFields: any[] = [];
  if (Array.isArray(outer.fields)) rawFields.push(...outer.fields);
  if (Array.isArray(inner.fields)) rawFields.push(...inner.fields);
  if (Array.isArray(outer.groups)) {
    for (const g of outer.groups) {
      if (Array.isArray(g?.fields)) rawFields.push(...g.fields);
    }
  }
  if (Array.isArray(inner.groups)) {
    for (const g of inner.groups) {
      if (Array.isArray(g?.fields)) rawFields.push(...g.fields);
    }
  }
  if (Array.isArray(inner.components)) rawFields.push(...inner.components);

  const seen = new Set<string>();
  const fields: Array<{ fieldId: string; name: string; fieldType: string; required?: boolean }> = [];
  for (const f of rawFields) {
    const fid = String(f.field_id ?? f.id ?? '').trim();
    if (!fid || seen.has(fid)) continue;
    seen.add(fid);
    fields.push({
      fieldId: fid,
      name: String(f.field_title || f.name || f.title || f.label || `字段_${fid}`).trim(),
      fieldType: String(f.field_type || f.type || 'text').trim(),
      required: Boolean(f.required ?? f.settings?.is_required)
    });
  }

  const formName = String(
    inner?.form?.name || outer?.form?.name || inner.name || outer.name || outer.title || `表单 ${cleanId}`
  ).trim();

  return {
    tplId: cleanId,
    name: formName,
    fields,
    raw: outer
  };
}

export const DISPATCH_NOTIFY_FORM_FIELDS: Array<{
  field_id: string;
  sourceField: string;
  name: string;
  type: 'text' | 'textarea';
  required: boolean;
}> = [
  { field_id: 'wo_no', sourceField: 'businessEntityId', name: '工单编号', type: 'text', required: true },
  { field_id: 'wo_stage', sourceField: 'stageLabel', name: '当前维修阶段', type: 'text', required: true },
  { field_id: 'wo_priority', sourceField: 'priorityLabel', name: '紧急级别', type: 'text', required: false },
  { field_id: 'wo_engineer', sourceField: 'engineerSummary', name: '维保执行人', type: 'text', required: true },
  { field_id: 'wo_at_mentions', sourceField: 'atMentionLine', name: '@协作人员', type: 'text', required: false },
  { field_id: 'wo_notify_recipients', sourceField: 'notifyRecipients', name: '消息通知对象', type: 'text', required: false },
  { field_id: 'wo_notify_channels', sourceField: 'notifyChannels', name: '微信通知频道', type: 'text', required: false },
  { field_id: 'wo_action', sourceField: 'actionSummary', name: '派工指令与维修说明', type: 'textarea', required: false },
  { field_id: 'wo_parts', sourceField: 'partsSummary', name: '换件记录', type: 'text', required: false },
  { field_id: 'wo_acceptance', sourceField: 'acceptanceSummary', name: '验收结论', type: 'text', required: false },
  { field_id: 'wo_time', sourceField: 'operatedAt', name: '更新时间', type: 'text', required: false }
];

/**
 * 通过 OpenAPI V2 forms/create 幂等创建「医疗设备派工与进度通知单」表单并返回真实 form_id 与数字 field_id 映射
 */
export async function createCaoliaoDispatchFormV2(apiKey: string): Promise<{
  formId: string;
  formName: string;
  fieldMapping: Record<string, string>;
  fields: Array<{ fieldId: string; name: string; fieldType: string; required?: boolean }>;
  raw: any;
}> {
  const formName = '医疗设备派工与进度通知单';
  const res = await callCaoliaoV2(
    'forms/create',
    {
      idempotency_key: 'medtech-dispatch-notify-form-v1',
      project_id: 0,
      name: formName,
      fields: DISPATCH_NOTIFY_FORM_FIELDS.map((f) => ({
        field_id: f.field_id,
        name: f.name,
        type: f.type,
        required: f.required
      }))
    },
    apiKey,
    18000
  );

  const data = res.data || {};
  const formId = String(data.form_id || data.tpl_id || data.id || '').trim();
  if (!formId) {
    throw new Error(`草料表单创建未返回有效 form_id：${JSON.stringify(data).slice(0, 200)}`);
  }

  const fieldMapping: Record<string, string> = {};
  const rawMapping = data.field_mapping;
  if (rawMapping && typeof rawMapping === 'object' && !Array.isArray(rawMapping)) {
    for (const [k, v] of Object.entries(rawMapping)) {
      if (v !== undefined && v !== null) {
        fieldMapping[k] = String(v);
      }
    }
  } else if (Array.isArray(rawMapping)) {
    for (const item of rawMapping) {
      const key = String(item?.input_field_id || item?.key || item?.field_id || '');
      const val = String(item?.created_field_id || item?.actual_field_id || item?.id || '');
      if (key && val) fieldMapping[key] = val;
    }
  }

  // 始终再读一次真实模板字段以补齐所有数字 field_id
  let tplFields: Array<{ fieldId: string; name: string; fieldType: string; required?: boolean }> = [];
  try {
    const tpl = await getCaoliaoFormTemplateV2(formId, apiKey);
    tplFields = tpl.fields;
    for (const spec of DISPATCH_NOTIFY_FORM_FIELDS) {
      if (!fieldMapping[spec.field_id] || !/^\d+$/.test(fieldMapping[spec.field_id])) {
        const matched = tplFields.find((tf) => tf.name === spec.name);
        if (matched && /^\d+$/.test(matched.fieldId)) {
          fieldMapping[spec.field_id] = matched.fieldId;
        }
      }
    }
  } catch {
    // non-fatal
  }

  return {
    formId,
    formName,
    fieldMapping,
    fields: tplFields,
    raw: data
  };
}

export interface CaoliaoFormRecordItem {
  recordId: string;
  recordNo?: string;
  tplId: string;
  formName: string;
  codeId?: string;
  codeName?: string;
  submitTime: string;
  submitDate: string;
  submitterName?: string;
  processStatus?: string;
  auditStatus?: string;
  fields: Array<{ fieldId?: string; label: string; value: string; fieldType?: string }>;
  summary: string;
  source: 'openapi_v2' | 'rds_fallback';
}

function formatCaoliaoTimestamp(raw: any): { full: string; date: string } {
  if (raw === null || raw === undefined || raw === '') {
    return { full: '', date: '' };
  }
  let d: Date | null = null;
  if (typeof raw === 'number' || /^\d{10,13}$/.test(String(raw).trim())) {
    const num = Number(raw);
    const ms = num < 1e12 ? num * 1000 : num;
    const candidate = new Date(ms);
    if (!Number.isNaN(candidate.getTime())) d = candidate;
  } else {
    const str = String(raw).trim();
    const matchYmd = str.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})(?:[T\s](\d{1,2}:\d{2}(?::\d{2})?))?/);
    if (matchYmd) {
      const yyyy = matchYmd[1];
      const mm = matchYmd[2].padStart(2, '0');
      const dd = matchYmd[3].padStart(2, '0');
      const time = matchYmd[4] || '';
      return {
        full: time ? `${yyyy}-${mm}-${dd} ${time}` : `${yyyy}-${mm}-${dd}`,
        date: `${yyyy}-${mm}-${dd}`
      };
    }
    const candidate = new Date(str);
    if (!Number.isNaN(candidate.getTime())) d = candidate;
  }
  if (!d) {
    const fallback = String(raw).trim();
    return { full: fallback, date: fallback.slice(0, 10) };
  }
  // Convert to Asia/Shanghai (+08:00) display string
  const cn = new Date(d.getTime() + 8 * 3600 * 1000);
  const yyyy = cn.getUTCFullYear();
  const mm = String(cn.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(cn.getUTCDate()).padStart(2, '0');
  const hh = String(cn.getUTCHours()).padStart(2, '0');
  const mi = String(cn.getUTCMinutes()).padStart(2, '0');
  const ss = String(cn.getUTCSeconds()).padStart(2, '0');
  return {
    full: `${yyyy}-${mm}-${dd} ${hh}:${mi}:${ss}`,
    date: `${yyyy}-${mm}-${dd}`
  };
}

function stringifyFieldValue(val: any): string {
  if (val === null || val === undefined) return '';
  if (typeof val === 'string') return val.trim();
  if (typeof val === 'number' || typeof val === 'boolean') return String(val);
  if (Array.isArray(val)) {
    return val
      .map((item) => {
        if (item === null || item === undefined) return '';
        if (typeof item === 'string' || typeof item === 'number') return String(item).trim();
        if (typeof item === 'object') {
          return String(item.label || item.name || item.text || item.title || item.value || item.url || '').trim();
        }
        return '';
      })
      .filter(Boolean)
      .join('、');
  }
  if (typeof val === 'object') {
    const direct = val.text ?? val.label ?? val.name ?? val.title ?? val.value ?? val.address ?? val.url;
    if (direct !== undefined && direct !== null && typeof direct !== 'object') {
      return String(direct).trim();
    }
    try {
      const compact = Object.entries(val)
        .filter(([, v]) => v !== null && v !== undefined && v !== '' && typeof v !== 'object')
        .map(([k, v]) => `${k}:${v}`)
        .join(' ');
      return compact.slice(0, 300);
    } catch {
      return '';
    }
  }
  return '';
}

function extractRecordFields(raw: any): Array<{ fieldId?: string; label: string; value: string; fieldType?: string }> {
  const result: Array<{ fieldId?: string; label: string; value: string; fieldType?: string }> = [];

  // 1) Caoliao OpenAPI V2 standard structure: tpl_groups: [{ fields: [{ field_id, field_title, field_type, field_value }] }]
  if (Array.isArray(raw?.tpl_groups) && raw.tpl_groups.length > 0) {
    for (const grp of raw.tpl_groups) {
      const grpFields = Array.isArray(grp?.fields) ? grp.fields : [];
      for (const f of grpFields) {
        if (!f || typeof f !== 'object') continue;
        const label = String(f.field_title || f.name || f.title || f.label || f.field_name || '').trim();
        const rawVal = f.field_value ?? f.value ?? f.text ?? f.display_value ?? f.content;
        const value = stringifyFieldValue(rawVal);
        if (!label && !value) continue;
        result.push({
          fieldId: f.field_id !== undefined ? String(f.field_id) : f.id !== undefined ? String(f.id) : undefined,
          label: label || `字段${result.length + 1}`,
          value,
          fieldType: f.field_type || f.type ? String(f.field_type || f.type) : undefined
        });
      }
    }
    if (result.length > 0) return result;
  }

  const candidateArrays = [
    raw?.fields,
    raw?.data?.fields,
    raw?.components,
    raw?.record_data,
    raw?.items,
    raw?.form_data
  ];

  for (const arr of candidateArrays) {
    if (Array.isArray(arr) && arr.length > 0) {
      for (const f of arr) {
        if (!f || typeof f !== 'object') continue;
        const label = String(f.name || f.title || f.field_title || f.label || f.field_name || f.key || '').trim();
        const rawVal = f.value ?? f.field_value ?? f.text ?? f.display_value ?? f.content;
        const value = stringifyFieldValue(rawVal);
        if (!label && !value) continue;
        result.push({
          fieldId: f.field_id !== undefined ? String(f.field_id) : f.id !== undefined ? String(f.id) : undefined,
          label: label || `字段${result.length + 1}`,
          value,
          fieldType: f.type || f.field_type ? String(f.type || f.field_type) : undefined
        });
      }
      if (result.length > 0) return result;
    }
  }

  // Fallback: object map under record_data / values / data
  const mapCandidates = [raw?.values, raw?.record_data, raw?.form_values];
  for (const obj of mapCandidates) {
    if (obj && typeof obj === 'object' && !Array.isArray(obj)) {
      for (const [k, v] of Object.entries(obj)) {
        const value = stringifyFieldValue(v);
        if (!value) continue;
        result.push({ label: k, value });
      }
      if (result.length > 0) return result;
    }
  }

  return result;
}

/**
 * 按表单模板 ID、起止日期、关键字实时拉取草料在线表单记录 (OpenAPI V2: record/getRecords)
 */
export async function fetchCaoliaoFormRecordsV2(params: {
  tplId: string;
  startDate?: string;
  endDate?: string;
  searchKey?: string;
  pageSize?: number;
  pageToken?: string;
  apiKey: string;
}): Promise<{
  tplId: string;
  formName: string;
  total: number;
  hasMore: boolean;
  nextPageToken?: string;
  items: CaoliaoFormRecordItem[];
}> {
  const cleanTplId = String(params.tplId || '').trim();
  if (!/^\d{2,20}$/.test(cleanTplId)) {
    throw new Error('无效的草料表单模板 ID');
  }
  if (!params.apiKey) {
    throw new Error('尚未配置草料 OpenAPI V2 密钥，无法拉取草料在线表单记录');
  }

  const pageSize = Math.min(Math.max(Number(params.pageSize) || 50, 1), 50);
  const body: Record<string, any> = {
    format: 'json',
    filters: {
      record_template: {
        id: Number(cleanTplId)
      }
    },
    page_size: pageSize,
    get_total_count: 1
  };

  if (params.startDate && /^\d{4}-\d{2}-\d{2}$/.test(params.startDate)) {
    body.start_time = `${params.startDate}T00:00:00+08:00`;
  }
  if (params.endDate && /^\d{4}-\d{2}-\d{2}$/.test(params.endDate)) {
    body.end_time = `${params.endDate}T23:59:59+08:00`;
  }
  if (params.searchKey && params.searchKey.trim()) {
    body.search_key = params.searchKey.trim().slice(0, 100);
  }
  if (params.pageToken && params.pageToken.trim()) {
    body.page_token = params.pageToken.trim().slice(0, 512);
  }

  const res = await callCaoliaoV2('record/getRecords', body, params.apiKey, 18000);
  const data = res.data || {};
  const rawList: any[] = Array.isArray(data.records)
    ? data.records
    : Array.isArray(data.items)
      ? data.items
      : Array.isArray(data.list)
        ? data.list
        : [];

  let detectedFormName = String(
    data.record_template?.name || data.form?.name || data.tpl_name || ''
  ).trim();

  const items: CaoliaoFormRecordItem[] = rawList.map((raw, idx) => {
    const recId = String(raw.record_id ?? raw.id ?? raw.data_id ?? `rec_${idx + 1}`);
    const recordNo = String(raw.record_number || raw.record_no || raw.number || raw.serial_no || raw.no || '').trim() || undefined;
    const codeId = String(raw.qrcode?.id ?? raw.qrcode_id ?? raw.code_id ?? '').trim() || undefined;
    const codeName = String(
      raw.qrcode?.name || raw.qrcode_name || raw.code_name || raw.target_name || ''
    ).trim() || undefined;
    const itemFormName = String(
      raw.record_template?.name || raw.tpl_name || raw.form_name || detectedFormName || `表单 ${cleanTplId}`
    ).trim();
    if (!detectedFormName && itemFormName) {
      detectedFormName = itemFormName;
    }

    const ts = formatCaoliaoTimestamp(
      raw.submit_at_iso ?? raw.submit_at ?? raw.create_time ?? raw.created_at ?? raw.add_time ?? raw.submit_time ?? raw.update_time
    );
    const submitterName = String(
      raw.recorder?.name ||
      raw.recorder?.nickname ||
      raw.submitter?.name ||
      raw.add_user_name ||
      raw.operator_name ||
      raw.creator_name ||
      ''
    ).trim() || undefined;
    const processStatus = String(
      raw.process_status?.text ||
      (typeof raw.process_status === 'string' ? raw.process_status : '') ||
      raw.status_text ||
      ''
    ).trim() || undefined;
    const auditStatus = String(
      raw.audit?.status_text ||
      raw.audit_status_text ||
      (raw.audit?.status === 1 ? '审核通过' : raw.audit?.status === 2 ? '审核不通过' : raw.audit?.status === 0 ? '待审核' : '')
    ).trim() || undefined;

    const fields = extractRecordFields(raw);
    const summaryParts = fields
      .filter((f) => f.value && !/^https?:\/\//i.test(f.value))
      .slice(0, 4)
      .map((f) => `${f.label}: ${f.value}`);
    const summary = summaryParts.join(' · ') || String(raw.summary || raw.content || '').trim() || '点击查看表单明细';

    return {
      recordId: recId,
      recordNo,
      tplId: cleanTplId,
      formName: itemFormName,
      codeId,
      codeName,
      submitTime: ts.full,
      submitDate: ts.date,
      submitterName,
      processStatus,
      auditStatus,
      fields,
      summary,
      source: 'openapi_v2'
    };
  });

  const nextPageToken = String(data.next_page_token || data.page_token || '').trim() || undefined;
  const hasMore = Boolean(data.has_more ?? (nextPageToken && items.length >= pageSize));
  const total = typeof data.total_count === 'number'
    ? data.total_count
    : typeof data.total === 'number'
      ? data.total
      : items.length;

  return {
    tplId: cleanTplId,
    formName: detectedFormName || `表单 ${cleanTplId}`,
    total,
    hasMore,
    nextPageToken,
    items
  };
}

