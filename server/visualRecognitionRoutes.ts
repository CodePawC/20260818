import type { Express, RequestHandler } from 'express';
import fs from 'fs';
import path from 'path';
import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
import type { MedicalEquipment } from '../src/types';
import type {
  EquipmentVisualProfile,
  EquipmentVisualRecord,
  EquipmentVisualReference,
  NameplateExtractedFields,
  NameplateFieldConfidence,
  RoomDetectedDevice,
  VisualActivityLogEntry,
  VisualLibraryOverviewItem,
  VisualPhotoAngle,
  VisualQueryFingerprint,
  VisualSearchCandidate
} from '../src/types/visualRecognitionTypes';
import {
  canEditEquipmentByPolicy,
  resolveRoleArchetype,
  type UserIdentityLike
} from '../src/utils/rbacPolicy';
import type { BusinessAuditEngine } from './businessAuditEngine';

export interface VisualRecognitionRouteDeps {
  dataDir: string;
  requireRbac: (
    predicate: (user: UserIdentityLike | null) => boolean,
    actionLabel: string
  ) => RequestHandler;
  extractRequestUser: (req: any) => UserIdentityLike | null;
  getEquipment: () => MedicalEquipment[];
  setEquipment: (next: MedicalEquipment[]) => void;
  audit?: BusinessAuditEngine;
}

interface VisualLibraryPersistedStore {
  version: number;
  records: Record<string, EquipmentVisualRecord>;
  recentLogs?: VisualActivityLogEntry[];
}

const VALID_ANGLES: VisualPhotoAngle[] = [
  'exterior',
  'color_ring',
  'tip_interface',
  'nameplate',
  'kit_case',
  'other'
];

const ALLOWED_IMAGE_MIME_TYPES = new Set([
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp'
]);

const MAX_SINGLE_IMAGE_BYTES = 5 * 1024 * 1024; // 5MB decoded limit
const GEMINI_VISION_MODEL = 'gemini-4-hydrogen';
const GEMINI_VISION_FALLBACK_MODEL = 'gemini-3.5-flash-lite';

const isTransientGeminiError = (err: any): boolean => {
  const status = Number(err?.statusCode || err?.status || 0);
  const msg = String(err?.message || '').toLowerCase();
  return (
    status === 503 ||
    status === 429 ||
    status === 500 ||
    status === 502 ||
    status === 504 ||
    msg.includes('503') ||
    msg.includes('unavailable') ||
    msg.includes('high demand') ||
    msg.includes('overloaded') ||
    msg.includes('timeout') ||
    msg.includes('temporarily')
  );
};

const sleepMs = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

const generateVisionContentWithRetry = async (
  ai: GoogleGenAI,
  params: {
    contents: any;
    config: Record<string, any>;
    onStage?: (stage: string, label: string, detail?: string) => void;
  }
) => {
  const attempts: Array<{ model: string; useThinking: boolean; label: string }> = [
    { model: GEMINI_VISION_MODEL, useThinking: true, label: '主视觉引擎 (Gemini 4)' },
    { model: GEMINI_VISION_MODEL, useThinking: true, label: '主视觉引擎重试' },
    { model: GEMINI_VISION_FALLBACK_MODEL, useThinking: false, label: '高速轻量视觉引擎 (Flash Lite)' }
  ];

  let lastError: any = null;
  for (let i = 0; i < attempts.length; i++) {
    const attempt = attempts[i];
    const nextConfig = { ...params.config };
    if (!attempt.useThinking) {
      delete nextConfig.thinkingConfig;
    }

    if (i === 0) {
      params.onStage?.('vision_call', '调用多模态视觉引擎识读铭牌与外观', '正在提取品名、型号、SN、厂家与出厂日期...');
    } else if (i === 1) {
      params.onStage?.('vision_retry', '主引擎请求高峰，自动快速重试', '第 2 次尝试连接视觉引擎...');
      await sleepMs(700);
    } else {
      params.onStage?.('vision_fallback', '切换高速轻量视觉通道继续识读', '保障铭牌与外观快速解析...');
    }

    try {
      const response = await ai.models.generateContent({
        model: attempt.model,
        contents: params.contents,
        config: nextConfig
      });
      return { response, modelUsed: attempt.model };
    } catch (err: any) {
      lastError = err;
      if (!isTransientGeminiError(err) || i === attempts.length - 1) {
        throw err;
      }
    }
  }
  throw lastError;
};

const atomicWriteJson = (filePath: string, data: unknown) => {
  const dir = path.dirname(filePath);
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  const tmp = `${filePath}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2), 'utf-8');
  fs.renameSync(tmp, filePath);
};

interface ParsedInlineImage {
  mimeType: string;
  data: string;
  dataUrl: string;
  approxBytes: number;
}

const parseImageDataUrl = (input: unknown): ParsedInlineImage | null => {
  if (typeof input !== 'string') return null;
  const trimmed = input.trim();
  if (!trimmed) return null;
  const match = trimmed.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,([A-Za-z0-9+/=\s]+)$/);
  if (!match) return null;
  const rawMime = match[1].toLowerCase();
  const normalizedMime = rawMime === 'image/jpg' ? 'image/jpeg' : rawMime;
  if (!ALLOWED_IMAGE_MIME_TYPES.has(normalizedMime)) return null;
  const cleanBase64 = match[2].replace(/\s+/g, '');
  const approxBytes = Math.floor((cleanBase64.length * 3) / 4);
  if (approxBytes <= 0 || approxBytes > MAX_SINGLE_IMAGE_BYTES) return null;
  return {
    mimeType: normalizedMime,
    data: cleanBase64,
    dataUrl: `data:${normalizedMime};base64,${cleanBase64}`,
    approxBytes
  };
};

const createGeminiClient = (): GoogleGenAI => {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    const err = new Error('服务端尚未配置 GEMINI_API_KEY，无法调用多模态视觉识别引擎，请联系系统管理员配置后重试。') as Error & { statusCode?: number };
    err.statusCode = 503;
    throw err;
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build'
      }
    }
  });
};

const normalizeGeminiError = (err: any): { status: number; message: string } => {
  const statusCode = Number(err?.statusCode || err?.status || 0);
  const rawMsg = String(err?.message || '视觉识别服务调用失败');
  if (statusCode === 503 && rawMsg.includes('GEMINI_API_KEY')) {
    return { status: 503, message: rawMsg };
  }
  if (statusCode === 503 || rawMsg.toLowerCase().includes('high demand') || rawMsg.includes('UNAVAILABLE')) {
    return { status: 503, message: '多模态视觉模型当前处于访问高峰，请稍候 2~3 秒后重试。' };
  }
  if (statusCode === 429 || rawMsg.includes('429') || rawMsg.toLowerCase().includes('quota') || rawMsg.toLowerCase().includes('rate')) {
    return { status: 429, message: '多模态视觉识别请求频率受限或配额已达上限，请稍后重试。' };
  }
  if (statusCode === 403 || rawMsg.includes('403')) {
    return { status: 403, message: 'AI 视觉服务鉴权受限，请检查服务端模型权限配置。' };
  }
  return {
    status: statusCode >= 400 && statusCode < 600 ? statusCode : 502,
    message: `多模态视觉识别失败：${rawMsg}`
  };
};

const safeJsonParse = <T>(raw: string | undefined, fallbackError: string): T => {
  if (!raw || !raw.trim()) {
    throw new Error(fallbackError);
  }
  const cleaned = raw
    .trim()
    .replace(/^```json\s*/i, '')
    .replace(/^```\s*/i, '')
    .replace(/\s*```$/, '');
  return JSON.parse(cleaned) as T;
};

const tokenize = (text: string): string[] => {
  return String(text || '')
    .toLowerCase()
    .replace(/[^a-z0-9\u4e00-\u9fa5°]+/g, ' ')
    .split(/\s+/)
    .filter(tok => tok.length >= 1);
};

const computeLexicalAndProfileScore = (
  eq: MedicalEquipment,
  record: EquipmentVisualRecord | undefined,
  fp: VisualQueryFingerprint
): number => {
  let score = 0;
  const eqText = [
    eq.name,
    eq.model,
    eq.manufacturer,
    eq.sn,
    eq.assetNo,
    eq.category,
    eq.level1Category,
    eq.level2Category,
    eq.department,
    eq.usageLocation,
    record?.profile?.instrumentType,
    record?.profile?.scopeAngle,
    record?.profile?.colorRing,
    record?.profile?.shaftSpecs,
    record?.profile?.nameplateSummary,
    ...(record?.profile?.bodyColors || []),
    ...(record?.profile?.distinctiveFeatures || [])
  ]
    .filter(Boolean)
    .join(' ')
    .toLowerCase();

  // Direct readable SN or model substring match is huge
  const readable = (fp.readableText || '').toLowerCase().trim();
  if (readable && eq.sn && eq.sn.length >= 4 && readable.includes(eq.sn.toLowerCase())) {
    score += 75;
  }
  if (readable && eq.model && eq.model.length >= 3 && readable.includes(eq.model.toLowerCase())) {
    score += 45;
  }
  if (fp.suspectedModel && eq.model && eq.model.toLowerCase().includes(fp.suspectedModel.toLowerCase())) {
    score += 40;
  }
  if (fp.suspectedBrand && eq.manufacturer && eq.manufacturer.toLowerCase().includes(fp.suspectedBrand.toLowerCase())) {
    score += 24;
  }

  // Optical scope angle & color ring exact boost
  if (fp.scopeAngle && fp.scopeAngle !== '无' && eqText.includes(fp.scopeAngle.toLowerCase())) {
    score += 32;
  }
  if (fp.colorRing && fp.colorRing !== '无' && eqText.includes(fp.colorRing.toLowerCase())) {
    score += 28;
  }

  // Token overlap across suspectedName, category, distinctive cues
  const queryTokens = new Set<string>([
    ...tokenize(fp.suspectedName),
    ...tokenize(fp.instrumentCategory),
    ...tokenize(fp.suspectedBrand),
    ...tokenize(fp.suspectedModel),
    ...fp.distinctiveCues.flatMap(tokenize)
  ]);

  let hitTokens = 0;
  queryTokens.forEach(tok => {
    if (tok.length >= 2 && eqText.includes(tok)) {
      hitTokens++;
    }
  });
  score += Math.min(36, hitTokens * 6);

  // Boost items that already have multi-angle visual references stored
  const refCount = record?.references?.length || 0;
  if (refCount > 0) {
    score += Math.min(18, 8 + refCount * 3);
  } else if (eq.imageUrl && eq.imageUrl.startsWith('data:image/')) {
    score += 6;
  }

  return score;
};

export function registerVisualRecognitionRoutes(
  app: Express,
  deps: VisualRecognitionRouteDeps
) {
  const { dataDir, requireRbac, extractRequestUser, getEquipment, setEquipment, audit } = deps;
  const STORE_FILE = path.join(dataDir, 'equipment_visual_library.json');

  const canUseVisualRecognition = (user: UserIdentityLike | null): boolean =>
    Boolean(user) && resolveRoleArchetype(user) !== 'vendor';

  const canManageVisualLibrary = (user: UserIdentityLike | null): boolean => {
    if (!user) return false;
    const role = resolveRoleArchetype(user);
    if (role === 'vendor') return false;
    return (
      canEditEquipmentByPolicy(user) ||
      role === 'engineer' ||
      role === 'clinical_nurse' ||
      role === 'clinical_director'
    );
  };

  const loadStore = (): VisualLibraryPersistedStore => {
    try {
      if (fs.existsSync(STORE_FILE)) {
        const parsed = JSON.parse(fs.readFileSync(STORE_FILE, 'utf-8'));
        if (parsed && typeof parsed === 'object' && parsed.records && typeof parsed.records === 'object') {
          return {
            version: Number(parsed.version) || 1,
            records: parsed.records,
            recentLogs: Array.isArray(parsed.recentLogs) ? parsed.recentLogs : []
          };
        }
      }
    } catch (err) {
      console.error('[VisualRecognition] Failed reading visual library store:', err);
    }
    return { version: 1, records: {}, recentLogs: [] };
  };

  let store: VisualLibraryPersistedStore = loadStore();

  const persist = () => {
    atomicWriteJson(STORE_FILE, store);
  };

  const appendRecentLog = (entry: Omit<VisualActivityLogEntry, 'id' | 'createdAt'>) => {
    const next: VisualActivityLogEntry = {
      ...entry,
      id: `VLOG-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`,
      createdAt: new Date().toISOString().replace('T', ' ').slice(0, 16)
    };
    store.recentLogs = [next, ...(store.recentLogs || [])].slice(0, 40);
    persist();
  };

  const ensureRecord = (equipmentId: string): EquipmentVisualRecord => {
    if (!store.records[equipmentId]) {
      store.records[equipmentId] = {
        equipmentId,
        profile: null,
        references: []
      };
    }
    return store.records[equipmentId];
  };

  const analyzeEquipmentProfileWithGemini = async (
    eq: MedicalEquipment,
    references: EquipmentVisualReference[],
    operatorName: string
  ): Promise<EquipmentVisualProfile> => {
    const ai = createGeminiClient();
    const parts: any[] = [];
    const selectedRefs = references.slice(0, 4);
    for (const ref of selectedRefs) {
      const parsed = parseImageDataUrl(ref.imageDataUrl);
      if (parsed) {
        parts.push({
          text: `【参考角度：${ref.angle}${ref.caption ? `，备注：${ref.caption}` : ''}】`
        });
        parts.push({
          inlineData: {
            mimeType: parsed.mimeType,
            data: parsed.data
          }
        });
      }
    }
    if (parts.length === 0) {
      throw new Error('该设备暂无可用于提炼视觉指纹的有效参考图');
    }

    parts.push({
      text: `请作为三甲医院医学装备工程师，分析以上医疗设备的多角度参考照片，提炼用于后续「以图识物」（尤其是无序列号光学视管及小器械）的结构化视觉指纹。
已知设备台账信息：名称=${eq.name}，型号=${eq.model || '未知'}，厂家=${eq.manufacturer || '未知'}，分类=${eq.category || '未知'}。
请重点观察：
1. 器械类型（例如：硬质光学视管、软镜、监护仪、高频电刀、超声探头等）；
2. 若为光学视管/内窥镜，重点识别色环颜色（如绿色/蓝色/黄色/红色/黑色）与视向角（如 0°/30°/70°）及管体粗细长度特征；若非视管可留空字符串；
3. 机身主色调与显著视觉特征词（外观轮廓、接口形状、按键布局、丝印标志等）；
4. 照片中可见的铭牌或本体文字摘要。`
    });

    const response = await ai.models.generateContent({
      model: GEMINI_VISION_MODEL,
      contents: { parts },
      config: {
        systemInstruction: '你是严谨的医院医学装备多模态视觉特征专家，必须仅根据照片实际可见信息输出严格 JSON，不得臆造不可见参数。',
        thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            instrumentType: { type: Type.STRING },
            scopeAngle: { type: Type.STRING },
            colorRing: { type: Type.STRING },
            shaftSpecs: { type: Type.STRING },
            bodyColors: { type: Type.ARRAY, items: { type: Type.STRING } },
            distinctiveFeatures: { type: Type.ARRAY, items: { type: Type.STRING } },
            nameplateSummary: { type: Type.STRING }
          },
          required: ['instrumentType', 'bodyColors', 'distinctiveFeatures']
        }
      }
    });

    const parsed = safeJsonParse<{
      instrumentType: string;
      scopeAngle?: string;
      colorRing?: string;
      shaftSpecs?: string;
      bodyColors?: string[];
      distinctiveFeatures?: string[];
      nameplateSummary?: string;
    }>(response.text, '视觉模型未返回有效的设备视觉指纹');

    const nowStr = new Date().toISOString().replace('T', ' ').slice(0, 16);
    return {
      equipmentId: eq.id,
      instrumentType: String(parsed.instrumentType || eq.name).trim(),
      scopeAngle: parsed.scopeAngle ? String(parsed.scopeAngle).trim() : '',
      colorRing: parsed.colorRing ? String(parsed.colorRing).trim() : '',
      shaftSpecs: parsed.shaftSpecs ? String(parsed.shaftSpecs).trim() : '',
      bodyColors: Array.isArray(parsed.bodyColors) ? parsed.bodyColors.map(String).filter(Boolean).slice(0, 6) : [],
      distinctiveFeatures: Array.isArray(parsed.distinctiveFeatures)
        ? parsed.distinctiveFeatures.map(String).filter(Boolean).slice(0, 10)
        : [],
      nameplateSummary: parsed.nameplateSummary ? String(parsed.nameplateSummary).trim() : '',
      updatedAt: nowStr,
      updatedBy: operatorName
    };
  };

  // 1. 获取视觉参考图库总览列表（支持按科室/关键词/仅看已建库筛选）
  app.get(
    '/api/visual-recognition/library/overview',
    requireRbac(canUseVisualRecognition, '查询设备多角度视觉参考图库总览'),
    (req, res) => {
      try {
        const department = String(req.query.department || '').trim();
        const keyword = String(req.query.keyword || '').trim().toLowerCase();
        const onlyWithRefs = String(req.query.onlyWithRefs || '') === 'true';

        const equipmentList = getEquipment();
        let totalWithRefs = 0;
        let totalReferences = 0;
        let totalWithProfile = 0;

        const items: VisualLibraryOverviewItem[] = [];

        for (const eq of equipmentList) {
          const rec = store.records[eq.id];
          const refCount = rec?.references?.length || 0;
          if (refCount > 0) totalWithRefs++;
          totalReferences += refCount;
          if (rec?.profile) totalWithProfile++;

          if (department && eq.department !== department) continue;
          if (onlyWithRefs && refCount === 0) continue;
          if (keyword) {
            const hay = `${eq.name} ${eq.model || ''} ${eq.sn || ''} ${eq.assetNo || ''} ${eq.department || ''} ${rec?.profile?.colorRing || ''} ${rec?.profile?.scopeAngle || ''} ${(rec?.profile?.distinctiveFeatures || []).join(' ')}`.toLowerCase();
            if (!hay.includes(keyword)) continue;
          }

          const primaryRef =
            rec?.references?.find(r => r.isPrimary) ||
            rec?.references?.find(r => r.angle === 'exterior') ||
            rec?.references?.[0];

          items.push({
            equipmentId: eq.id,
            name: eq.name,
            model: eq.model || '',
            sn: eq.sn || '',
            department: eq.department || '',
            category: eq.category || '',
            assetNo: eq.assetNo || eq.id,
            referenceCount: refCount,
            angles: Array.from(new Set((rec?.references || []).map(r => r.angle))),
            primaryImageUrl: primaryRef?.imageDataUrl || (eq.imageUrl && eq.imageUrl.startsWith('data:image/') ? eq.imageUrl : undefined),
            profile: rec?.profile || null,
            updatedAt: rec?.profile?.updatedAt || primaryRef?.uploadedAt
          });
        }

        // Put equipment with reference photos first, then optical scopes/small instruments
        items.sort((a, b) => {
          if (b.referenceCount !== a.referenceCount) return b.referenceCount - a.referenceCount;
          const aScope = /视管|内镜|内窥镜|镜头|探头|器械/.test(a.name) ? 1 : 0;
          const bScope = /视管|内镜|内窥镜|镜头|探头|器械/.test(b.name) ? 1 : 0;
          if (bScope !== aScope) return bScope - aScope;
          return a.name.localeCompare(b.name, 'zh-CN');
        });

        res.json({
          success: true,
          stats: {
            totalEquipment: equipmentList.length,
            totalWithRefs,
            totalReferences,
            totalWithProfile
          },
          data: items
        });
      } catch (err: any) {
        res.status(500).json({ success: false, error: err?.message || '获取视觉参考图库失败' });
      }
    }
  );

  // 2. 获取单台设备的多角度视觉参考图与视觉指纹
  app.get(
    '/api/visual-recognition/equipment/:equipmentId',
    requireRbac(canUseVisualRecognition, '查看单台设备多角度视觉图库'),
    (req, res) => {
      try {
        const equipmentId = String(req.params.equipmentId || '').trim();
        const rec = store.records[equipmentId] || {
          equipmentId,
          profile: null,
          references: []
        };
        res.json({ success: true, data: rec });
      } catch (err: any) {
        res.status(500).json({ success: false, error: err?.message || '读取设备视觉图库失败' });
      }
    }
  );

  // 3. 为指定设备添加 1~6 张多角度参考图（可选同步设备主图并自动提炼视觉指纹）
  app.post(
    '/api/visual-recognition/equipment/:equipmentId/references',
    requireRbac(canManageVisualLibrary, '上传设备多角度视觉参考图'),
    async (req, res) => {
      try {
        const reqUser = extractRequestUser(req);
        const operatorName = String(reqUser?.name || '设备管理员');
        const equipmentId = String(req.params.equipmentId || '').trim();
        const eqList = getEquipment();
        const eqIdx = eqList.findIndex(e => e.id === equipmentId);
        if (eqIdx < 0) {
          return res.status(404).json({ success: false, error: '未找到对应的设备台账记录' });
        }
        const eq = eqList[eqIdx];

        const body = req.body || {};
        const incomingList: Array<{
          angle?: string;
          imageDataUrl?: string;
          caption?: string;
          isPrimary?: boolean;
        }> = Array.isArray(body.photos)
          ? body.photos
          : body.imageDataUrl
            ? [{ angle: body.angle, imageDataUrl: body.imageDataUrl, caption: body.caption, isPrimary: body.isPrimary }]
            : [];

        if (incomingList.length === 0 || incomingList.length > 6) {
          return res.status(400).json({ success: false, error: '每次请上传 1 至 6 张有效参考照片' });
        }

        const rec = ensureRecord(equipmentId);
        const nowStr = new Date().toISOString().replace('T', ' ').slice(0, 16);
        const added: EquipmentVisualReference[] = [];
        let primaryDataUrlToSync: string | null = null;

        for (let i = 0; i < incomingList.length; i++) {
          const item = incomingList[i];
          const parsed = parseImageDataUrl(item.imageDataUrl);
          if (!parsed) {
            return res.status(400).json({
              success: false,
              error: `第 ${i + 1} 张图片格式无效或体积超过 5MB（仅支持 JPG/PNG/WEBP）`
            });
          }
          const angle: VisualPhotoAngle = VALID_ANGLES.includes(item.angle as VisualPhotoAngle)
            ? (item.angle as VisualPhotoAngle)
            : 'exterior';
          const isPrimary = Boolean(item.isPrimary) || (rec.references.length === 0 && added.length === 0 && angle === 'exterior');
          if (isPrimary) {
            rec.references.forEach(r => { r.isPrimary = false; });
            added.forEach(r => { r.isPrimary = false; });
            primaryDataUrlToSync = parsed.dataUrl;
          }
          const ref: EquipmentVisualReference = {
            id: `VREF-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
            equipmentId,
            angle,
            imageDataUrl: parsed.dataUrl,
            caption: item.caption ? String(item.caption).trim().slice(0, 120) : undefined,
            uploadedBy: operatorName,
            uploadedAt: nowStr,
            isPrimary
          };
          added.push(ref);
        }

        // Keep max 12 reference images per device to control store size cleanly
        rec.references = [...added, ...rec.references].slice(0, 12);

        // Optionally merge manual profile hints if supplied (e.g. from nameplate intake)
        if (body.profilePatch && typeof body.profilePatch === 'object') {
          const p = body.profilePatch;
          rec.profile = {
            equipmentId,
            instrumentType: String(p.instrumentType || rec.profile?.instrumentType || eq.name).trim(),
            scopeAngle: p.scopeAngle !== undefined ? String(p.scopeAngle).trim() : rec.profile?.scopeAngle,
            colorRing: p.colorRing !== undefined ? String(p.colorRing).trim() : rec.profile?.colorRing,
            shaftSpecs: p.shaftSpecs !== undefined ? String(p.shaftSpecs).trim() : rec.profile?.shaftSpecs,
            bodyColors: Array.isArray(p.bodyColors) ? p.bodyColors.map(String).filter(Boolean) : rec.profile?.bodyColors || [],
            distinctiveFeatures: Array.isArray(p.distinctiveFeatures)
              ? p.distinctiveFeatures.map(String).filter(Boolean)
              : rec.profile?.distinctiveFeatures || [],
            nameplateSummary: p.nameplateSummary !== undefined ? String(p.nameplateSummary).trim() : rec.profile?.nameplateSummary,
            updatedAt: nowStr,
            updatedBy: operatorName
          };
        }

        // Sync equipment primary imageUrl if requested or equipment had no real photo yet
        const shouldSyncMain =
          Boolean(body.syncToMainPhoto) ||
          Boolean(primaryDataUrlToSync) ||
          (!eq.imageUrl && added.some(r => r.angle === 'exterior'));
        if (shouldSyncMain) {
          const chosenMain =
            primaryDataUrlToSync ||
            added.find(r => r.angle === 'exterior')?.imageDataUrl ||
            added[0]?.imageDataUrl;
          if (chosenMain) {
            const nextList = [...eqList];
            nextList[eqIdx] = {
              ...eq,
              imageUrl: chosenMain
            };
            setEquipment(nextList);
          }
        }

        let aiWarning: string | undefined;
        if (body.autoAnalyze === true) {
          try {
            rec.profile = await analyzeEquipmentProfileWithGemini(eq, rec.references, operatorName);
          } catch (aiErr: any) {
            aiWarning = normalizeGeminiError(aiErr).message;
          }
        }

        persist();

        audit?.record({
          module: 'equipment_ledger',
          action: 'visual_reference_added',
          entityType: 'equipment_visual_reference',
          entityId: equipmentId,
          entityName: eq.name,
          operatorName,
          operatorRole: String(reqUser?.role || ''),
          summary: `为设备【${eq.name}】新增 ${added.length} 张多角度视觉参考图（角度：${added.map(a => a.angle).join(', ')}）`
        });

        res.json({
          success: true,
          addedCount: added.length,
          aiWarning,
          data: rec
        });
      } catch (err: any) {
        res.status(500).json({ success: false, error: err?.message || '保存视觉参考图失败' });
      }
    }
  );

  // 4. 触发单台设备视觉指纹 AI 提炼
  app.post(
    '/api/visual-recognition/equipment/:equipmentId/analyze-profile',
    requireRbac(canManageVisualLibrary, 'AI提炼设备多角度视觉指纹'),
    async (req, res) => {
      try {
        const reqUser = extractRequestUser(req);
        const operatorName = String(reqUser?.name || '设备管理员');
        const equipmentId = String(req.params.equipmentId || '').trim();
        const eq = getEquipment().find(e => e.id === equipmentId);
        if (!eq) {
          return res.status(404).json({ success: false, error: '未找到对应设备台账' });
        }
        const rec = ensureRecord(equipmentId);
        if (rec.references.length === 0) {
          return res.status(400).json({ success: false, error: '请先至少上传 1 张该设备的参考照片后再提炼视觉指纹' });
        }

        rec.profile = await analyzeEquipmentProfileWithGemini(eq, rec.references, operatorName);
        persist();

        res.json({ success: true, data: rec, modelUsed: GEMINI_VISION_MODEL });
      } catch (err: any) {
        const norm = normalizeGeminiError(err);
        res.status(norm.status).json({ success: false, error: norm.message });
      }
    }
  );

  // 4B. 手工微调单台设备视觉指纹（适用于光学视管色环/视向角/管径等精准标注）
  app.patch(
    '/api/visual-recognition/equipment/:equipmentId/profile',
    requireRbac(canManageVisualLibrary, '编辑设备视觉指纹特征'),
    (req, res) => {
      try {
        const reqUser = extractRequestUser(req);
        const operatorName = String(reqUser?.name || '设备管理员');
        const equipmentId = String(req.params.equipmentId || '').trim();
        const eq = getEquipment().find(e => e.id === equipmentId);
        if (!eq) {
          return res.status(404).json({ success: false, error: '未找到对应设备台账' });
        }
        const rec = ensureRecord(equipmentId);
        const body = req.body || {};
        const nowStr = new Date().toISOString().replace('T', ' ').slice(0, 16);

        rec.profile = {
          equipmentId,
          instrumentType: String(body.instrumentType || rec.profile?.instrumentType || eq.name).trim(),
          scopeAngle: body.scopeAngle !== undefined ? String(body.scopeAngle).trim() : (rec.profile?.scopeAngle || ''),
          colorRing: body.colorRing !== undefined ? String(body.colorRing).trim() : (rec.profile?.colorRing || ''),
          shaftSpecs: body.shaftSpecs !== undefined ? String(body.shaftSpecs).trim() : (rec.profile?.shaftSpecs || ''),
          bodyColors: Array.isArray(body.bodyColors)
            ? body.bodyColors.map(String).map((s: string) => s.trim()).filter(Boolean).slice(0, 6)
            : (rec.profile?.bodyColors || []),
          distinctiveFeatures: Array.isArray(body.distinctiveFeatures)
            ? body.distinctiveFeatures.map(String).map((s: string) => s.trim()).filter(Boolean).slice(0, 12)
            : (rec.profile?.distinctiveFeatures || []),
          nameplateSummary: body.nameplateSummary !== undefined ? String(body.nameplateSummary).trim() : (rec.profile?.nameplateSummary || ''),
          updatedAt: nowStr,
          updatedBy: operatorName
        };

        persist();
        audit?.record({
          module: 'equipment_ledger',
          action: 'visual_profile_updated',
          entityType: 'equipment_visual_profile',
          entityId: equipmentId,
          entityName: eq.name,
          operatorName,
          operatorRole: String(reqUser?.role || ''),
          summary: `手工更新设备【${eq.name}】视觉指纹（色环:${rec.profile.colorRing || '-'} / 角度:${rec.profile.scopeAngle || '-'}）`
        });

        res.json({ success: true, data: rec });
      } catch (err: any) {
        res.status(500).json({ success: false, error: err?.message || '更新视觉指纹失败' });
      }
    }
  );

  // 4C. 获取近期视觉识物/盘点/建档活动履历
  app.get(
    '/api/visual-recognition/recent-logs',
    requireRbac(canUseVisualRecognition, '查询近期视觉识物活动记录'),
    (_req, res) => {
      try {
        res.json({ success: true, data: (store.recentLogs || []).slice(0, 25) });
      } catch (err: any) {
        res.status(500).json({ success: false, error: err?.message || '获取视觉活动履历失败' });
      }
    }
  );

  // 5. 删除单张设备视觉参考图
  app.delete(
    '/api/visual-recognition/equipment/:equipmentId/references/:refId',
    requireRbac(canManageVisualLibrary, '删除设备视觉参考图'),
    (req, res) => {
      try {
        const reqUser = extractRequestUser(req);
        const equipmentId = String(req.params.equipmentId || '').trim();
        const refId = String(req.params.refId || '').trim();
        const rec = store.records[equipmentId];
        if (!rec) {
          return res.status(404).json({ success: false, error: '未找到该设备的视觉图库记录' });
        }
        const prevLen = rec.references.length;
        rec.references = rec.references.filter(r => r.id !== refId);
        if (rec.references.length === prevLen) {
          return res.status(404).json({ success: false, error: '未找到指定的参考照片' });
        }
        persist();

        audit?.record({
          module: 'equipment_ledger',
          action: 'visual_reference_deleted',
          entityType: 'equipment_visual_reference',
          entityId: equipmentId,
          entityName: `设备 #${equipmentId}`,
          operatorName: String(reqUser?.name || '设备管理员'),
          operatorRole: String(reqUser?.role || ''),
          summary: `删除设备 #${equipmentId} 的视觉参考图 ${refId}`
        });

        res.json({ success: true, data: rec });
      } catch (err: any) {
        res.status(500).json({ success: false, error: err?.message || '删除参考图失败' });
      }
    }
  );

  // 6. 核心场景一：以图识物检索（光学视管与无序列号小器械两阶段视觉比对排序）
  app.post(
    '/api/visual-recognition/search',
    requireRbac(canUseVisualRecognition, '执行医疗器械以图识物检索'),
    async (req, res) => {
      try {
        const { imageDataUrl, department, category, extraHint } = req.body || {};
        const parsedQuery = parseImageDataUrl(imageDataUrl);
        if (!parsedQuery) {
          return res.status(400).json({
            success: false,
            error: '请上传或拍摄有效的静态图片（JPG/PNG/WEBP，压缩后不超过 5MB）'
          });
        }

        const ai = createGeminiClient();
        const allEquipment = getEquipment().filter(eq => eq.status !== '停用/报废');
        const scopedPool = allEquipment.filter(eq => {
          if (department && eq.department !== department) return false;
          if (category && !(eq.category || '').includes(category)) return false;
          return true;
        });

        // Stage 1: Extract structured visual fingerprint from the query photo
        const stage1Resp = await ai.models.generateContent({
          model: GEMINI_VISION_MODEL,
          contents: {
            parts: [
              {
                inlineData: {
                  mimeType: parsedQuery.mimeType,
                  data: parsedQuery.data
                }
              },
              {
                text: `请作为医院医学装备视觉专家，仔细分析这张医疗设备/器械现场照片，提取结构化视觉特征指纹。${extraHint ? `\n现场人员补充说明：${String(extraHint).slice(0, 200)}` : ''}
重点关注：
1. 如果是硬质光学视管（腹腔镜/关节镜/宫腔镜/膀胱镜/鼻窦镜等）或小器械，重点识别：色环颜色（绿色/蓝色/黄色/红色/黑色等）、视向角刻字（0°/30°/70°等）、管体粗细长度、目镜座与冷光源接口形态；
2. 识别可见的任何品牌 Logo、型号丝印、数字编号或序列号片段（放入 readableText）；
3. 提炼 3~6 条最具有区分度的视觉线索（distinctiveCues）和一句简明总结（summary）。`
              }
            ]
          },
          config: {
            systemInstruction: '你是严谨的医疗器械视觉识别引擎，必须严格依据图片实际内容返回 JSON，不编造不可见信息。',
            thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                instrumentCategory: { type: Type.STRING },
                suspectedName: { type: Type.STRING },
                suspectedBrand: { type: Type.STRING },
                suspectedModel: { type: Type.STRING },
                scopeAngle: { type: Type.STRING },
                colorRing: { type: Type.STRING },
                distinctiveCues: { type: Type.ARRAY, items: { type: Type.STRING } },
                readableText: { type: Type.STRING },
                summary: { type: Type.STRING }
              },
              required: ['instrumentCategory', 'suspectedName', 'distinctiveCues', 'summary']
            }
          }
        });

        const queryFingerprint = safeJsonParse<VisualQueryFingerprint>(
          stage1Resp.text,
          '视觉模型未能提取有效特征指纹，请拍摄更清晰的图片重试'
        );

        if (scopedPool.length === 0) {
          return res.json({
            success: true,
            data: {
              queryFingerprint,
              candidates: [],
              modelUsed: GEMINI_VISION_MODEL,
              comparedReferenceCount: 0,
              scannedPoolCount: 0
            }
          });
        }

        // Stage 2: Recall top shortlist from ledger + visual reference library
        const scoredPool = scopedPool
          .map(eq => {
            const rec = store.records[eq.id];
            return {
              eq,
              rec,
              preScore: computeLexicalAndProfileScore(eq, rec, queryFingerprint)
            };
          })
          .sort((a, b) => b.preScore - a.preScore);

        const shortlist = scoredPool.slice(0, 14);
        const visualParts: any[] = [
          { text: '【待检索现场照片（Query Image）】' },
          {
            inlineData: {
              mimeType: parsedQuery.mimeType,
              data: parsedQuery.data
            }
          }
        ];

        let comparedReferenceCount = 0;
        const candidateDescriptions: string[] = [];

        for (let i = 0; i < shortlist.length; i++) {
          const { eq, rec } = shortlist[i];
          const primaryRef =
            rec?.references?.find(r => r.isPrimary) ||
            rec?.references?.find(r => r.angle === 'color_ring') ||
            rec?.references?.find(r => r.angle === 'exterior') ||
            rec?.references?.[0];

          const fallbackMainParsed = !primaryRef && eq.imageUrl ? parseImageDataUrl(eq.imageUrl) : null;
          const refParsed = primaryRef ? parseImageDataUrl(primaryRef.imageDataUrl) : fallbackMainParsed;

          let hasAttachedRef = false;
          if (refParsed && comparedReferenceCount < 4) {
            comparedReferenceCount++;
            hasAttachedRef = true;
            visualParts.push({
              text: `【候选设备 #${i + 1} 参考图（equipmentId=${eq.id}，名称=${eq.name}，角度=${primaryRef?.angle || '主外观图'}）】`
            });
            visualParts.push({
              inlineData: {
                mimeType: refParsed.mimeType,
                data: refParsed.data
              }
            });
          }

          const profileHint = rec?.profile
            ? `视觉档案[类型=${rec.profile.instrumentType}, 色环=${rec.profile.colorRing || '无'}, 视向角=${rec.profile.scopeAngle || '无'}, 特征=${rec.profile.distinctiveFeatures.join('/')}]`
            : '暂无视觉指纹';

          candidateDescriptions.push(
            `#${i + 1} equipmentId="${eq.id}" | 名称="${eq.name}" | 型号="${eq.model || '-'}" | 厂家="${eq.manufacturer || '-'}" | SN="${eq.sn || '-'}" | 科室="${eq.department || '-'}" | 分类="${eq.category || '-'}" | 附带参考图=${hasAttachedRef ? '是' : '否'} | ${profileHint}`
          );
        }

        visualParts.push({
          text: `请将【待检索现场照片】与以下医院医械台账候选清单（及上面附带的候选参考图）进行多模态视觉与业务属性综合比对，挑出最可能匹配的 Top-5 设备（如果没有合理匹配可返回空数组或低分疑似项）。
已提取的现场照片视觉指纹摘要：${JSON.stringify(queryFingerprint)}

候选台账清单：
${candidateDescriptions.join('\n')}

评分准则：
- 85~100 (high)：视觉参考图外观/色环/角度/铭牌高度吻合，或明确识别出相同型号/序列号；
- 60~84 (medium)：品类、外观形态、品牌或光学特征吻合度较高，需要现场人员并排核对确认；
- 30~59 (possible)：大类相近或缺少参考图，仅作疑似候选参考。
请严格仅从上述清单中的 equipmentId 返回结果，不得编造不存在的 equipmentId。`
        });

        const stage2Resp = await ai.models.generateContent({
          model: GEMINI_VISION_MODEL,
          contents: { parts: visualParts },
          config: {
            systemInstruction: '你是医院医疗设备视觉检索精排引擎，必须仅返回候选清单中存在的 equipmentId，并给出诚实、客观的匹配度评分与视觉比对理由。',
            thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                matches: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      equipmentId: { type: Type.STRING },
                      score: { type: Type.NUMBER },
                      confidenceLevel: { type: Type.STRING },
                      matchReasons: { type: Type.ARRAY, items: { type: Type.STRING } },
                      visualCuesMatched: { type: Type.ARRAY, items: { type: Type.STRING } }
                    },
                    required: ['equipmentId', 'score', 'confidenceLevel', 'matchReasons']
                  }
                }
              },
              required: ['matches']
            }
          }
        });

        const ranked = safeJsonParse<{
          matches: Array<{
            equipmentId: string;
            score: number;
            confidenceLevel: string;
            matchReasons: string[];
            visualCuesMatched?: string[];
          }>;
        }>(stage2Resp.text, '视觉比对排序解析失败');

        const eqMap = new Map(shortlist.map(s => [s.eq.id, s]));
        const seenIds = new Set<string>();
        const candidates: VisualSearchCandidate[] = [];

        for (const m of ranked.matches || []) {
          const found = eqMap.get(String(m.equipmentId || '').trim());
          if (!found || seenIds.has(found.eq.id)) continue;
          seenIds.add(found.eq.id);
          const { eq, rec } = found;
          const clampedScore = Math.max(0, Math.min(100, Math.round(Number(m.score) || 0)));
          const conf: 'high' | 'medium' | 'possible' =
            clampedScore >= 82
              ? 'high'
              : clampedScore >= 58
                ? 'medium'
                : 'possible';

          const bestRef =
            rec?.references?.find(r => r.isPrimary) ||
            rec?.references?.find(r => r.angle === 'exterior') ||
            rec?.references?.[0];

          candidates.push({
            equipmentId: eq.id,
            name: eq.name,
            model: eq.model || '',
            sn: eq.sn || '',
            department: eq.department || '',
            category: eq.category || '',
            assetNo: eq.assetNo || eq.id,
            internalNo: eq.internalNo || '',
            manufacturer: eq.manufacturer || '',
            status: eq.status || '正常运行',
            score: clampedScore,
            confidenceLevel: conf,
            matchReasons: Array.isArray(m.matchReasons) ? m.matchReasons.map(String).filter(Boolean).slice(0, 4) : [],
            visualCuesMatched: Array.isArray(m.visualCuesMatched)
              ? m.visualCuesMatched.map(String).filter(Boolean).slice(0, 6)
              : [],
            referenceImageUrl: bestRef?.imageDataUrl || (eq.imageUrl && eq.imageUrl.startsWith('data:image/') ? eq.imageUrl : undefined),
            referenceAngle: bestRef?.angle,
            referenceCount: rec?.references?.length || 0
          });
        }

        candidates.sort((a, b) => b.score - a.score);

        const reqUser = extractRequestUser(req);
        const topMatch = candidates[0];
        appendRecentLog({
          type: 'search',
          summary: topMatch
            ? `以图识物命中【${topMatch.name}】（相似度 ${topMatch.score}%）`
            : `以图识物提取特征：${queryFingerprint.suspectedName || queryFingerprint.instrumentCategory}`,
          department: department || topMatch?.department,
          matchedEquipmentId: topMatch?.equipmentId,
          matchedEquipmentName: topMatch?.name,
          score: topMatch?.score,
          count: candidates.length,
          operatorName: String(reqUser?.name || '现场人员')
        });

        res.json({
          success: true,
          data: {
            queryFingerprint,
            candidates: candidates.slice(0, 6),
            modelUsed: GEMINI_VISION_MODEL,
            comparedReferenceCount,
            scannedPoolCount: scopedPool.length
          }
        });
      } catch (err: any) {
        const norm = normalizeGeminiError(err);
        res.status(norm.status).json({ success: false, error: norm.message });
      }
    }
  );

  // 7. 核心场景二：房间全景视觉盘点（多图清点 + 科室账面交叉核对）
  app.post(
    '/api/visual-recognition/room-stocktake',
    requireRbac(canUseVisualRecognition, '执行房间全景视觉盘点识别'),
    async (req, res) => {
      try {
        const { images, department, roomLocation, campaignId } = req.body || {};
        if (!Array.isArray(images) || images.length === 0 || images.length > 4) {
          return res.status(400).json({
            success: false,
            error: '请拍摄或上传 1 至 4 张房间全景照片进行视觉清点'
          });
        }
        const targetDept = String(department || '').trim();
        if (!targetDept) {
          return res.status(400).json({ success: false, error: '请选择本次房间视觉盘点对应的使用科室' });
        }

        const parsedImages: ParsedInlineImage[] = [];
        for (let i = 0; i < images.length; i++) {
          const parsed = parseImageDataUrl(images[i]);
          if (!parsed) {
            return res.status(400).json({
              success: false,
              error: `第 ${i + 1} 张全景照片格式无效或体积超过 5MB`
            });
          }
          parsedImages.push(parsed);
        }

        const ai = createGeminiClient();
        const deptBookItems = getEquipment().filter(
          eq => eq.status !== '停用/报废' && eq.department === targetDept
        );

        const bookManifest = deptBookItems.slice(0, 80).map(eq => {
          const rec = store.records[eq.id];
          const cue = rec?.profile
            ? `[特征:${rec.profile.instrumentType}/${rec.profile.colorRing || ''}/${rec.profile.scopeAngle || ''}]`
            : '';
          return `id="${eq.id}" | 名称="${eq.name}" | 型号="${eq.model || '-'}" | 厂家="${eq.manufacturer || '-'}" | 位置="${eq.location || eq.usageLocation || '-'}" ${cue}`;
        });

        const parts: any[] = [];
        parsedImages.forEach((img, idx) => {
          parts.push({ text: `【房间全景视角照片 #${idx + 1}】` });
          parts.push({
            inlineData: {
              mimeType: img.mimeType,
              data: img.data
            }
          });
        });

        parts.push({
          text: `请作为医院固定资产与医学装备盘点专家，仔细清点以上房间照片中所有清晰可见的医疗设备与仪器（若有多张不同角度照片，请尽量对同一台设备去重，不要重复计数）。
盘点科室：${targetDept}${roomLocation ? `，具体房间/区域：${String(roomLocation).trim()}` : ''}

该科室当前账面在用设备清单（共 ${deptBookItems.length} 台，以下展示前 ${bookManifest.length} 台）：
${bookManifest.length > 0 ? bookManifest.join('\n') : '（该科室当前账面暂无在用设备）'}

输出要求：
1. 对照片中每一类可见医疗设备输出一条记录：detectedName（设备名称）、category（大致设备分类）、estimatedCount（估算可见台数）、locationInFrame（照片中相对位置，如“左侧推车上层”“病床右侧吊塔”“墙角”）、brandOrModelCue（可见品牌/型号外观线索）、visualFeatures（外观颜色/形态依据）、confidence（high/medium/low）；
2. 将可见设备与上方科室账面清单交叉核对：若与账面某台或多台设备高度对应，将对应的 id 放入 matchedEquipmentIds，并将 suggestedStatus 设为 "matched"，写出 matchReason；若账面中没有该设备，则 matchedEquipmentIds 置空，suggestedStatus 设为 "surplus"（疑似盘盈/跨科移入设备）；
3. 绝对不要编造清单里不存在的 equipmentId，不要把明显普通的办公家具（如普通椅子、垃圾桶）当成医疗设备。`
        });

        const resp = await ai.models.generateContent({
          model: GEMINI_VISION_MODEL,
          contents: { parts },
          config: {
            systemInstruction: '你是严谨的医院资产盘点视觉分析引擎，输出严格 JSON。所有识别项都将交由医院盘点员人工复核后落库，请如实评估置信度，宁缺毋滥。',
            thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                roomSummary: { type: Type.STRING },
                detectedDevices: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      detectedName: { type: Type.STRING },
                      category: { type: Type.STRING },
                      estimatedCount: { type: Type.NUMBER },
                      locationInFrame: { type: Type.STRING },
                      brandOrModelCue: { type: Type.STRING },
                      visualFeatures: { type: Type.STRING },
                      confidence: { type: Type.STRING },
                      matchedEquipmentIds: { type: Type.ARRAY, items: { type: Type.STRING } },
                      suggestedStatus: { type: Type.STRING },
                      matchReason: { type: Type.STRING }
                    },
                    required: ['detectedName', 'category', 'estimatedCount', 'locationInFrame', 'confidence', 'suggestedStatus']
                  }
                }
              },
              required: ['roomSummary', 'detectedDevices']
            }
          }
        });

        const parsed = safeJsonParse<{
          roomSummary: string;
          detectedDevices: Array<{
            detectedName: string;
            category: string;
            estimatedCount: number;
            locationInFrame: string;
            brandOrModelCue?: string;
            visualFeatures?: string;
            confidence: string;
            matchedEquipmentIds?: string[];
            suggestedStatus: string;
            matchReason?: string;
          }>;
        }>(resp.text, '全景盘点视觉解析结果为空');

        const validBookIdSet = new Set(deptBookItems.map(e => e.id));
        const matchedBookIdSet = new Set<string>();

        const detectedDevices: RoomDetectedDevice[] = (parsed.detectedDevices || []).map((d, i) => {
          const validIds = Array.from(
            new Set(
              (Array.isArray(d.matchedEquipmentIds) ? d.matchedEquipmentIds : [])
                .map(id => String(id || '').trim())
                .filter(id => validBookIdSet.has(id))
            )
          );
          validIds.forEach(id => matchedBookIdSet.add(id));
          const conf: 'high' | 'medium' | 'low' =
            d.confidence === 'high' || d.confidence === 'medium' || d.confidence === 'low'
              ? d.confidence
              : 'medium';
          const suggestedStatus: 'matched' | 'surplus' = validIds.length > 0 ? 'matched' : 'surplus';
          return {
            tempId: `ROOM-DET-${i + 1}-${Date.now().toString(36).slice(-3)}`,
            detectedName: String(d.detectedName || '未命名可见设备').trim(),
            category: String(d.category || '医疗设备').trim(),
            estimatedCount: Math.max(1, Math.round(Number(d.estimatedCount) || 1)),
            locationInFrame: String(d.locationInFrame || '画面中央区域').trim(),
            brandOrModelCue: String(d.brandOrModelCue || '待核实').trim(),
            visualFeatures: String(d.visualFeatures || '').trim(),
            confidence: conf,
            matchedEquipmentIds: validIds,
            suggestedStatus,
            matchReason: d.matchReason ? String(d.matchReason).trim() : undefined
          };
        });

        const totalDetectedUnits = detectedDevices.reduce((sum, d) => sum + d.estimatedCount, 0);
        const missingBookItems = deptBookItems
          .filter(eq => !matchedBookIdSet.has(eq.id))
          .map(eq => ({
            equipmentId: eq.id,
            name: eq.name,
            model: eq.model || '',
            assetNo: eq.assetNo || eq.id,
            sn: eq.sn || '',
            bookDepartment: eq.department || targetDept,
            bookLocation: eq.location || eq.usageLocation || '科室库房',
            status: eq.status || '正常运行'
          }));

        const reqUser = extractRequestUser(req);
        appendRecentLog({
          type: 'room_stocktake',
          summary: `全景清点【${targetDept}${roomLocation ? ` · ${roomLocation}` : ''}】：识别 ${totalDetectedUnits} 台，匹配账面 ${matchedBookIdSet.size} 台`,
          department: targetDept,
          count: totalDetectedUnits,
          operatorName: String(reqUser?.name || '盘点员')
        });

        res.json({
          success: true,
          data: {
            roomSummary: String(parsed.roomSummary || `在${targetDept}全景画面中共识别出 ${totalDetectedUnits} 台可见医疗设备`),
            totalDetectedUnits,
            detectedDevices,
            missingBookItems,
            department: targetDept,
            campaignId: campaignId ? String(campaignId).trim() : undefined,
            modelUsed: GEMINI_VISION_MODEL,
            bookPoolCount: deptBookItems.length
          }
        });
      } catch (err: any) {
        const norm = normalizeGeminiError(err);
        res.status(norm.status).json({ success: false, error: norm.message });
      }
    }
  );

  // 8. 核心场景三：新设备铭牌 + 外观视觉建档 OCR 解析与视觉特征提炼（支持实时 NDJSON 过程流式推送 + 高峰自动重试降级）
  app.post(
    '/api/visual-recognition/parse-nameplate',
    requireRbac(canUseVisualRecognition, '新设备铭牌与外观视觉解析建档'),
    async (req, res) => {
      const wantStream = Boolean(req.body?.stream);
      let streamStarted = false;

      const emitStreamLine = (payload: Record<string, unknown>) => {
        if (!wantStream) return;
        if (!streamStarted) {
          streamStarted = true;
          res.status(200);
          res.setHeader('Content-Type', 'application/x-ndjson; charset=utf-8');
          res.setHeader('Cache-Control', 'no-cache, no-transform');
          res.setHeader('X-Accel-Buffering', 'no');
          res.flushHeaders?.();
        }
        res.write(`${JSON.stringify(payload)}\n`);
      };

      const sendError = (status: number, message: string) => {
        if (streamStarted) {
          emitStreamLine({ type: 'error', status, error: message });
          res.end();
          return;
        }
        res.status(status).json({ success: false, error: message });
      };

      try {
        const { nameplateImages, exteriorImages } = req.body || {};
        const rawNameplates: unknown[] = Array.isArray(nameplateImages) ? nameplateImages : [];
        const rawExteriors: unknown[] = Array.isArray(exteriorImages) ? exteriorImages : [];

        if (rawNameplates.length === 0 && rawExteriors.length === 0) {
          return sendError(400, '请至少拍摄或上传 1 张设备铭牌照或整机外观照');
        }
        if (rawNameplates.length + rawExteriors.length > 5) {
          return sendError(400, '单次视觉建档最多上传 5 张照片（建议 1~2 张铭牌照 + 1~3 张外观照）');
        }

        emitStreamLine({
          type: 'progress',
          stage: 'validate',
          label: '校验照片清晰度与编码格式',
          detail: `铭牌 ${rawNameplates.length} 张 · 外观 ${rawExteriors.length} 张`
        });

        const parts: any[] = [];
        let totalBytes = 0;
        for (let i = 0; i < rawNameplates.length; i++) {
          const parsed = parseImageDataUrl(rawNameplates[i]);
          if (!parsed) {
            return sendError(400, `第 ${i + 1} 张铭牌照片格式无效或超过 5MB`);
          }
          totalBytes += parsed.approxBytes;
          parts.push({ text: `【设备铭牌特写照 #${i + 1}】` });
          parts.push({ inlineData: { mimeType: parsed.mimeType, data: parsed.data } });
        }
        for (let i = 0; i < rawExteriors.length; i++) {
          const parsed = parseImageDataUrl(rawExteriors[i]);
          if (!parsed) {
            return sendError(400, `第 ${i + 1} 张设备外观照格式无效或超过 5MB`);
          }
          totalBytes += parsed.approxBytes;
          parts.push({ text: `【设备外观与细节照 #${i + 1}】` });
          parts.push({ inlineData: { mimeType: parsed.mimeType, data: parsed.data } });
        }

        emitStreamLine({
          type: 'progress',
          stage: 'validated',
          label: '图像校验完成，准备识读',
          detail: `共 ${rawNameplates.length + rawExteriors.length} 张（约 ${Math.max(1, Math.round(totalBytes / 1024))} KB）`
        });

        parts.push({
          text: `请作为医院医学装备建档专员，仔细识读以上设备铭牌与外观照片，提取用于新设备建档的结构化字段和视觉指纹。
提取规则：
1. name：中文标准设备名称（若铭牌仅英文，请规范翻译并在括号附英文核心词，若无法确认返回空字符串）；
2. model：规格型号（REF / Model / 型号）；
3. sn：出厂序列号（SN / S/N / 序列号 / 出厂编号，逐字精确识读，切勿猜测补全模糊字符）；
4. manufacturer：生产企业/品牌全称；
5. registrationNo：医疗器械注册证编号（如 国械注准20203060xxx / 国械注进... / 鲁械注准...）；
6. productionDate：生产日期或出厂日期，统一规范为 YYYY/MM/DD 或 YYYY/MM（无则返回空字符串）；
7. categorySuggestion：建议归属的 NMPA 医疗器械大类名称（如 医用成像器械 / 医用诊察和监护器械 / 医用内窥镜 / 手术器械 等）；
8. voltageOrPower：铭牌标注的供电电压/功率参数（无则返回空字符串）；
9. visualSummary / scopeAngle / colorRing / distinctiveFeatures：结合外观照片提炼设备外观特征描述（若是光学视管重点提炼色环颜色与角度）；
10. fieldConfidence：对 name/model/sn/manufacturer/registrationNo/productionDate 六个字段分别如实评估识别清晰度（high / medium / low），反光模糊或未在铭牌中找到的字段标 low；
11. rawReadableText：铭牌上可读到的关键原始文字摘要。`
        });

        const ai = createGeminiClient();
        const { response: resp, modelUsed } = await generateVisionContentWithRetry(ai, {
          contents: { parts },
          config: {
            systemInstruction: '你是高精度医疗器械铭牌 OCR 与外观视觉建档专家，严格按 JSON Schema 输出。无法看清的字段宁可留空并标 low，绝不编造虚假序列号或注册证号。',
            thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                name: { type: Type.STRING },
                model: { type: Type.STRING },
                sn: { type: Type.STRING },
                manufacturer: { type: Type.STRING },
                registrationNo: { type: Type.STRING },
                productionDate: { type: Type.STRING },
                categorySuggestion: { type: Type.STRING },
                voltageOrPower: { type: Type.STRING },
                visualSummary: { type: Type.STRING },
                scopeAngle: { type: Type.STRING },
                colorRing: { type: Type.STRING },
                distinctiveFeatures: { type: Type.ARRAY, items: { type: Type.STRING } },
                fieldConfidence: {
                  type: Type.OBJECT,
                  properties: {
                    name: { type: Type.STRING },
                    model: { type: Type.STRING },
                    sn: { type: Type.STRING },
                    manufacturer: { type: Type.STRING },
                    registrationNo: { type: Type.STRING },
                    productionDate: { type: Type.STRING }
                  },
                  required: ['name', 'model', 'sn', 'manufacturer', 'registrationNo', 'productionDate']
                },
                rawReadableText: { type: Type.STRING }
              },
              required: ['name', 'model', 'sn', 'manufacturer', 'registrationNo', 'productionDate', 'visualSummary', 'fieldConfidence']
            }
          },
          onStage: (stage, label, detail) => {
            emitStreamLine({ type: 'progress', stage, label, detail });
          }
        });

        emitStreamLine({
          type: 'progress',
          stage: 'dedup',
          label: '结构化解析字段并核验台账 SN 查重',
          detail: '正在比对全院在册序列号与标准字段...'
        });

        const raw = safeJsonParse<NameplateExtractedFields>(
          resp.text,
          '铭牌视觉解析未返回有效字段，请重新对焦拍摄铭牌清晰区域'
        );

        const normConf = (val: unknown): NameplateFieldConfidence =>
          val === 'high' || val === 'medium' || val === 'low' ? val : 'low';

        const fields: NameplateExtractedFields = {
          name: String(raw.name || '').trim(),
          model: String(raw.model || '').trim(),
          sn: String(raw.sn || '').trim(),
          manufacturer: String(raw.manufacturer || '').trim(),
          registrationNo: String(raw.registrationNo || '').trim(),
          productionDate: String(raw.productionDate || '').trim(),
          categorySuggestion: String(raw.categorySuggestion || '').trim(),
          voltageOrPower: String(raw.voltageOrPower || '').trim(),
          visualSummary: String(raw.visualSummary || '').trim(),
          scopeAngle: raw.scopeAngle ? String(raw.scopeAngle).trim() : '',
          colorRing: raw.colorRing ? String(raw.colorRing).trim() : '',
          distinctiveFeatures: Array.isArray(raw.distinctiveFeatures)
            ? raw.distinctiveFeatures.map(String).filter(Boolean).slice(0, 8)
            : [],
          fieldConfidence: {
            name: normConf(raw.fieldConfidence?.name),
            model: normConf(raw.fieldConfidence?.model),
            sn: normConf(raw.fieldConfidence?.sn),
            manufacturer: normConf(raw.fieldConfidence?.manufacturer),
            registrationNo: normConf(raw.fieldConfidence?.registrationNo),
            productionDate: normConf(raw.fieldConfidence?.productionDate)
          },
          rawReadableText: String(raw.rawReadableText || '').trim()
        };

        // Check existing ledger for duplicate SN to protect asset integrity
        const duplicateSnMatches = fields.sn && fields.sn.length >= 4
          ? getEquipment()
              .filter(eq => (eq.sn || '').trim().toLowerCase() === fields.sn.toLowerCase())
              .map(eq => ({
                equipmentId: eq.id,
                name: eq.name,
                model: eq.model || '',
                sn: eq.sn || '',
                department: eq.department || '',
                assetNo: eq.assetNo || eq.id
              }))
          : [];

        const reqUser = extractRequestUser(req);
        appendRecentLog({
          type: 'nameplate_parse',
          summary: `铭牌解析【${fields.name || fields.model || '新设备'}】${fields.sn ? `（SN: ${fields.sn}）` : ''}`,
          operatorName: String(reqUser?.name || '建档员')
        });

        const responsePayload = {
          success: true,
          data: {
            fields,
            duplicateSnMatches,
            modelUsed
          }
        };

        if (streamStarted) {
          emitStreamLine({ type: 'result', ...responsePayload });
          res.end();
        } else {
          res.json(responsePayload);
        }
      } catch (err: any) {
        const norm = normalizeGeminiError(err);
        sendError(norm.status, norm.message);
      }
    }
  );
}
