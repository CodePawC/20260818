import express from 'express';
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { GoogleGenAI } from '@google/genai';
import {
  RegulatoryPlatform,
  RegulatoryDocument,
  PlatformAccessLog
} from '../src/types/regulatoryPlatformTypes';
import {
  INITIAL_REGULATORY_PLATFORMS,
  INITIAL_REGULATORY_DOCS,
  INITIAL_ACCESS_LOGS
} from '../src/utils/regulatoryPlatformData';
import {
  UserIdentityLike,
  canManageMasterDataByPolicy,
  canOperateProjectLedgerByPolicy
} from '../src/utils/rbacPolicy';

export interface PersistentRegulatoryState {
  platforms: RegulatoryPlatform[];
  documents: RegulatoryDocument[];
  logs: PlatformAccessLog[];
  updatedAt: string;
}

export interface RegulatoryRoutesDeps {
  dataDir: string;
  requireRbac: (
    predicate: (u: UserIdentityLike | null | undefined) => boolean,
    actionLabel: string
  ) => express.RequestHandler;
}

const ALLOWED_REGULATORY_MIME_TO_EXT: Record<string, { ext: string; safeMime: string }> = {
  'application/pdf': { ext: '.pdf', safeMime: 'application/pdf' },
  'image/png': { ext: '.png', safeMime: 'image/png' },
  'image/jpeg': { ext: '.jpg', safeMime: 'image/jpeg' },
  'image/jpg': { ext: '.jpg', safeMime: 'image/jpeg' },
  'image/webp': { ext: '.webp', safeMime: 'image/webp' },
  'application/msword': { ext: '.doc', safeMime: 'application/msword' },
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': {
    ext: '.docx',
    safeMime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
  }
};

const EXT_TO_SAFE_MIME: Record<string, string> = {
  '.pdf': 'application/pdf',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.doc': 'application/msword',
  '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
};

const CATEGORY_KEYWORDS_ZH: Record<string, string> = {
  radiation: '核技术利用 辐射安全',
  special_equipment: '特种设备 检验 安全监管',
  medical_device: '医疗器械 不良事件 监管',
  metrology: '计量 强制检定',
  occupational_health: '放射卫生 职业健康',
  environmental: '环境影响评价 环保验收',
  other: '医疗机构 行政审批 通知公告'
};

const decodeBasicXmlEntities = (str: string): string =>
  str
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

async function fetchLivePublicRegulatoryRss(params: {
  platformName: string;
  managingAuthority: string;
  superiorMinistry: string;
  category: string;
  customQuery: string;
}): Promise<{
  items: Array<{
    title: string;
    dateHint?: string;
    category: string;
    summary: string;
    impactOnHospital?: string;
    sourceUrl?: string;
  }>;
  sources: Array<{ title: string; uri: string; domain: string }>;
  usedQueries: string[];
}> {
  const authBase = (params.managingAuthority || params.superiorMinistry || '')
    .replace(/^中华人民共和国/, '')
    .trim();
  const catHint = CATEGORY_KEYWORDS_ZH[params.category] || '政策 通知公告';
  const cleanPlatform = params.platformName.replace(/（[^）]*）|\([^)]*\)/g, '').trim();

  const candidateQueries: string[] = [];
  if (params.customQuery) {
    candidateQueries.push(`${authBase} ${params.customQuery}`.trim());
    candidateQueries.push(`${cleanPlatform} ${params.customQuery}`.trim());
  } else {
    candidateQueries.push(`${authBase} ${cleanPlatform}`.trim());
    candidateQueries.push(`${authBase} ${catHint}`.trim());
    if (params.superiorMinistry && params.superiorMinistry !== params.managingAuthority) {
      const supBase = params.superiorMinistry.replace(/^中华人民共和国/, '').trim();
      candidateQueries.push(`${supBase} ${catHint}`.trim());
    }
  }

  const dedupQueries = Array.from(new Set(candidateQueries.filter(Boolean))).slice(0, 3);
  const items: Array<{
    title: string;
    dateHint?: string;
    category: string;
    summary: string;
    impactOnHospital?: string;
    sourceUrl?: string;
  }> = [];
  const sources: Array<{ title: string; uri: string; domain: string }> = [];
  const seenLinks = new Set<string>();
  const seenTitles = new Set<string>();
  const usedQueries: string[] = [];

  for (const qText of dedupQueries) {
    if (items.length >= 6) break;
    usedQueries.push(qText);
    const rssUrl = `https://news.google.com/rss/search?q=${encodeURIComponent(qText)}&hl=zh-CN&gl=CN&ceid=CN:zh-Hans`;
    try {
      const resp = await fetch(rssUrl, {
        headers: { 'User-Agent': 'Mozilla/5.0 (compatible; HospitalComplianceBot/1.0)' },
        signal: AbortSignal.timeout(7000)
      });
      if (!resp.ok) continue;
      const xml = await resp.text();
      const matches = [...xml.matchAll(/<item>([\s\S]*?)<\/item>/g)];

      for (const m of matches) {
        if (items.length >= 8) break;
        const block = m[1];
        const rawTitle = decodeBasicXmlEntities(block.match(/<title>([\s\S]*?)<\/title>/)?.[1] || '');
        const rawLink = decodeBasicXmlEntities(block.match(/<link>([\s\S]*?)<\/link>/)?.[1] || '');
        const rawPubDate = decodeBasicXmlEntities(
          block.match(/<pubDate>([\s\S]*?)<\/pubDate>/)?.[1] || ''
        );
        const rawSource = decodeBasicXmlEntities(
          block.match(/<source[^>]*>([\s\S]*?)<\/source>/)?.[1] || ''
        );
        const rawSourceUrl = (block.match(/<source[^>]*url="([^"]+)"/)?.[1] || '').trim();

        if (!rawTitle || !rawLink) continue;

        let parsedLink: URL;
        try {
          parsedLink = new URL(rawLink);
          if (parsedLink.protocol !== 'http:' && parsedLink.protocol !== 'https:') continue;
        } catch {
          continue;
        }

        const cleanTitle =
          rawSource && rawTitle.endsWith(` - ${rawSource}`)
            ? rawTitle.slice(0, -` - ${rawSource}`.length).trim()
            : rawTitle;
        const normKey = cleanTitle.slice(0, 28);
        if (seenLinks.has(rawLink) || seenTitles.has(normKey)) continue;
        seenLinks.add(rawLink);
        seenTitles.add(normKey);

        let dateHint = '近期公开资讯';
        if (rawPubDate) {
          const dt = new Date(rawPubDate);
          if (!Number.isNaN(dt.getTime())) {
            dateHint = dt.toISOString().slice(0, 10);
          }
        }

        let domain = parsedLink.hostname.replace(/^www\./, '');
        if (rawSourceUrl) {
          try {
            const sp = new URL(rawSourceUrl);
            if (sp.protocol === 'http:' || sp.protocol === 'https:') {
              domain = sp.hostname.replace(/^www\./, '');
            }
          } catch {}
        }

        items.push({
          title: cleanTitle,
          dateHint,
          category: rawSource || '公开资讯',
          summary: `来源媒体/机构：${rawSource || domain}（发布日期 ${dateHint}）。点击标题或下方来源链接可直接跳转原文查阅政策及通知详情。`,
          sourceUrl: rawLink
        });

        sources.push({
          title: rawSource ? `${cleanTitle}（${rawSource}）` : cleanTitle,
          uri: rawLink,
          domain
        });
      }
    } catch (rssErr: any) {
      console.warn('[Regulatory Live Updates] RSS query skipped:', rssErr?.message || rssErr);
    }
  }

  return { items, sources, usedQueries };
}

export function registerRegulatoryRoutes(
  app: express.Express,
  deps: RegulatoryRoutesDeps
): void {
  const { dataDir, requireRbac } = deps;
  const regulatoryPlatformsFile = path.join(dataDir, 'regulatory_platforms_store.json');
  const regulatoryUploadsDir = path.join(dataDir, 'regulatory_uploads');

  function loadPersistentRegulatoryState(): PersistentRegulatoryState {
    try {
      if (!fs.existsSync(dataDir)) fs.mkdirSync(dataDir, { recursive: true });
      if (fs.existsSync(regulatoryPlatformsFile)) {
        const raw = fs.readFileSync(regulatoryPlatformsFile, 'utf8');
        const parsed = JSON.parse(raw);
        if (
          parsed &&
          Array.isArray(parsed.platforms) &&
          Array.isArray(parsed.documents) &&
          Array.isArray(parsed.logs)
        ) {
          return {
            platforms: parsed.platforms.length > 0 ? parsed.platforms : INITIAL_REGULATORY_PLATFORMS,
            documents: parsed.documents,
            logs: parsed.logs,
            updatedAt: typeof parsed.updatedAt === 'string' ? parsed.updatedAt : new Date().toISOString()
          };
        }
      }
    } catch (err) {
      console.error('[Storage] Error loading persistent regulatory state:', err);
    }
    return {
      platforms: INITIAL_REGULATORY_PLATFORMS,
      documents: INITIAL_REGULATORY_DOCS,
      logs: INITIAL_ACCESS_LOGS,
      updatedAt: new Date().toISOString()
    };
  }

  function savePersistentRegulatoryState(state: PersistentRegulatoryState) {
    try {
      if (!fs.existsSync(dataDir)) fs.mkdirSync(dataDir, { recursive: true });
      const tmp = `${regulatoryPlatformsFile}.${process.pid}.${Date.now()}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify(state, null, 2), 'utf8');
      fs.renameSync(tmp, regulatoryPlatformsFile);
    } catch (err) {
      console.error('[Storage] Error saving persistent regulatory state:', err);
    }
  }

  let regulatoryStateStore: PersistentRegulatoryState = loadPersistentRegulatoryState();
  const regulatoryLiveCache = new Map<string, { expiresAt: number; data: any }>();

  app.get('/api/regulatory/state', (_req, res) => {
    res.json({
      success: true,
      data: regulatoryStateStore
    });
  });

  app.post(
    '/api/regulatory/state',
    requireRbac(
      u => canManageMasterDataByPolicy(u) || canOperateProjectLedgerByPolicy(u),
      '保存监管平台档案台账'
    ),
    (req, res) => {
      try {
        const { platforms, documents, logs } = req.body || {};
        if (!Array.isArray(platforms) || !Array.isArray(documents) || !Array.isArray(logs)) {
          return res.status(400).json({
            success: false,
            error: '请求参数格式无效：platforms、documents、logs 必须为数组'
          });
        }
        regulatoryStateStore = {
          platforms,
          documents,
          logs,
          updatedAt: new Date().toISOString()
        };
        savePersistentRegulatoryState(regulatoryStateStore);
        return res.json({ success: true, updatedAt: regulatoryStateStore.updatedAt });
      } catch (e: any) {
        return res.status(500).json({ success: false, error: e?.message || '保存监管平台档案失败' });
      }
    }
  );

  app.post(
    '/api/regulatory/upload',
    requireRbac(
      u => canManageMasterDataByPolicy(u) || canOperateProjectLedgerByPolicy(u),
      '上传监管平台留存材料'
    ),
    (req, res) => {
      try {
        const { fileName, mimeType, dataBase64 } = req.body || {};
        if (
          typeof fileName !== 'string' ||
          !fileName.trim() ||
          typeof dataBase64 !== 'string' ||
          !dataBase64.trim()
        ) {
          return res.status(400).json({ success: false, error: '缺少有效的文件名称或文件内容' });
        }

        const cleanOriginalName = path.basename(fileName.trim()).slice(0, 180);
        const rawExt = path.extname(cleanOriginalName).toLowerCase();
        const mimeEntry =
          typeof mimeType === 'string'
            ? ALLOWED_REGULATORY_MIME_TO_EXT[mimeType.toLowerCase()]
            : undefined;

        let resolvedExt = mimeEntry?.ext || '';
        let resolvedMime = mimeEntry?.safeMime || '';
        if (!resolvedExt && rawExt && EXT_TO_SAFE_MIME[rawExt]) {
          resolvedExt = rawExt;
          resolvedMime = EXT_TO_SAFE_MIME[rawExt];
        }

        if (!resolvedExt || !resolvedMime) {
          return res.status(400).json({
            success: false,
            error: '仅支持上传 PDF、JPG/PNG/WEBP 扫描件或 DOC/DOCX 文档'
          });
        }

        const buffer = Buffer.from(dataBase64, 'base64');
        const MAX_UPLOAD_BYTES = 10 * 1024 * 1024;
        if (buffer.length === 0 || buffer.length > MAX_UPLOAD_BYTES) {
          return res.status(400).json({
            success: false,
            error: '上传文件为空或超过 10MB 大小限制'
          });
        }

        if (!fs.existsSync(regulatoryUploadsDir)) {
          fs.mkdirSync(regulatoryUploadsDir, { recursive: true });
        }

        const safeFileId = `reg_${Date.now()}_${crypto.randomBytes(6).toString('hex')}${resolvedExt}`;
        const baseDir = path.resolve(regulatoryUploadsDir);
        const targetPath = path.resolve(baseDir, safeFileId);
        if (!targetPath.startsWith(baseDir + path.sep)) {
          return res.status(400).json({ success: false, error: '非法文件路径' });
        }

        fs.writeFileSync(targetPath, buffer);

        const fileSizeLabel =
          buffer.length < 1024 * 1024
            ? `${Math.max(1, Math.round(buffer.length / 1024))} KB`
            : `${(buffer.length / (1024 * 1024)).toFixed(2)} MB`;

        return res.json({
          success: true,
          data: {
            id: safeFileId,
            fileName: cleanOriginalName,
            mimeType: resolvedMime,
            fileSize: fileSizeLabel,
            sizeBytes: buffer.length,
            uploadedAt: new Date().toISOString().replace('T', ' ').slice(0, 16),
            url: `/api/regulatory/files/${encodeURIComponent(safeFileId)}`
          }
        });
      } catch (e: any) {
        return res.status(500).json({ success: false, error: e?.message || '上传留存材料失败' });
      }
    }
  );

  app.get('/api/regulatory/files/:fileId', (req, res) => {
    try {
      const fileId = String(req.params.fileId || '');
      if (!/^reg_[a-zA-Z0-9_-]+\.(pdf|png|jpg|jpeg|webp|doc|docx)$/.test(fileId)) {
        return res.status(400).json({ success: false, error: '无效的附件标识符' });
      }

      const baseDir = path.resolve(regulatoryUploadsDir);
      const resolvedPath = path.resolve(baseDir, fileId);
      if (!resolvedPath.startsWith(baseDir + path.sep)) {
        return res.status(403).json({ success: false, error: '禁止访问该路径' });
      }

      if (!fs.existsSync(resolvedPath)) {
        return res.status(404).json({ success: false, error: '留存附件不存在或已被清理' });
      }

      const ext = path.extname(fileId).toLowerCase();
      const safeMime = EXT_TO_SAFE_MIME[ext] || 'application/octet-stream';
      const forceDownload = req.query.download === '1';
      const isInlinePreviewable = safeMime === 'application/pdf' || safeMime.startsWith('image/');
      const dispositionType = forceDownload || !isInlinePreviewable ? 'attachment' : 'inline';

      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Content-Type', safeMime);
      res.setHeader('Content-Disposition', `${dispositionType}; filename="${fileId}"`);
      return res.sendFile(resolvedPath);
    } catch (e: any) {
      return res.status(500).json({ success: false, error: e?.message || '读取留存附件失败' });
    }
  });

  app.post('/api/regulatory/live-updates', async (req, res) => {
    try {
      const platformId = Number(req.body?.platformId || 0);
      const platformName = String(req.body?.platformName || '').trim().slice(0, 120);
      const managingAuthority = String(req.body?.managingAuthority || '').trim().slice(0, 120);
      const superiorMinistry = String(req.body?.superiorMinistry || '').trim().slice(0, 120);
      const category = String(req.body?.category || 'other').trim().slice(0, 40);
      const customQuery = String(req.body?.customQuery || '').trim().slice(0, 120);
      const forceRefresh = Boolean(req.body?.forceRefresh);

      if (!platformName && !managingAuthority) {
        return res.status(400).json({ success: false, error: '请提供监管平台名称或管理机关名称' });
      }

      const cacheKey = `${platformId}::${platformName}::${customQuery}`;
      const cached = regulatoryLiveCache.get(cacheKey);
      if (!forceRefresh && cached && cached.expiresAt > Date.now()) {
        return res.json({ success: true, data: cached.data });
      }

      const queryFocus = customQuery
        ? `${managingAuthority || superiorMinistry} ${platformName} ${customQuery}`
        : `${managingAuthority || superiorMinistry} ${platformName} 医疗机构 最新政策 通知公告 办事指南 申报流程`;

      const apiKey = process.env.GEMINI_API_KEY;
      let geminiQuotaLimited = false;
      let lastGeminiError = '';

      if (apiKey) {
        const ai = new GoogleGenAI({
          apiKey,
          httpOptions: { headers: { 'User-Agent': 'aistudio-build' } }
        });

        const prompt = [
          `你是一名中国公立医院行政合规与医学装备监管档案研究员。`,
          `请使用网络搜索工具检索以下监管部门与政务申报平台的近期官方公开动态、政策法规修订、审批办理流程变更、政务窗口公告或系统升级维护通知：`,
          `- 监管平台名称：${platformName || '未指定'}`,
          `- 主管/管理机关：${managingAuthority || superiorMinistry || '未指定'}`,
          `- 上级部委：${superiorMinistry || '未指定'}`,
          customQuery
            ? `- 重点检索关键词：${customQuery}`
            : `- 重点关注方向：面向山东省及全国医疗机构的行政许可、年度申报、材料邮寄/网办要求及最新通知公告`,
          ``,
          `请严格基于搜索到的真实公开信息，输出一个标准 JSON 代码块（\`\`\`json ... \`\`\`），结构如下：`,
          `{`,
          `  "overview": "用2-3句客观凝练的话概括近期该监管部门及平台的总体政策与办事动向",`,
          `  "items": [`,
          `    {`,
          `      "title": "具体公告/政策/动态标题",`,
          `      "dateHint": "发布时间或年份（如 2025-11 或 近期）",`,
          `      "category": "政策法规 | 办事指南 | 系统公告 | 监管通报",`,
          `      "summary": "简明扼要的核心要点摘要（50-100字）",`,
          `      "impactOnHospital": "对公立医院医学工程科/申报经办工作的具体参考建议"`,
          `    }`,
          `  ]`,
          `}`,
          `请尽量整理 3-6 条与该部门高度相关且有据可查的条目；若某些时间信息未在公开网页中明确标注，请如实写"近期公开信息"，切勿编造文号或虚假日期。`
        ].join('\n');

        const candidateModels = ['gemini-4-hydrogen', 'gemini-3.1-flash-lite'];
        for (const modelName of candidateModels) {
          try {
            const response = await ai.models.generateContent({
              model: modelName,
              contents: prompt,
              config: {
                tools: [{ googleSearch: {} }]
              }
            });

            const rawText = (response?.text || '').trim();
            const groundingChunks =
              (response as any)?.candidates?.[0]?.groundingMetadata?.groundingChunks || [];
            const seenUris = new Set<string>();
            const sources: Array<{ title: string; uri: string; domain: string }> = [];

            for (const chunk of groundingChunks) {
              const uri = chunk?.web?.uri;
              const title = chunk?.web?.title;
              if (typeof uri === 'string') {
                try {
                  const parsedUrl = new URL(uri);
                  if (
                    (parsedUrl.protocol === 'http:' || parsedUrl.protocol === 'https:') &&
                    !seenUris.has(uri)
                  ) {
                    seenUris.add(uri);
                    sources.push({
                      title:
                        typeof title === 'string' && title.trim()
                          ? title.trim()
                          : parsedUrl.hostname,
                      uri,
                      domain: parsedUrl.hostname.replace(/^www\./, '')
                    });
                  }
                } catch {}
              }
            }

            let overview = '';
            let items: Array<{
              title: string;
              dateHint?: string;
              category: string;
              summary: string;
              impactOnHospital?: string;
            }> = [];

            const jsonMatch = rawText.match(/```(?:json)?\s*([\s\S]*?)```/i);
            const candidateJson = jsonMatch ? jsonMatch[1].trim() : rawText;
            try {
              const parsed = JSON.parse(candidateJson);
              if (parsed && typeof parsed === 'object') {
                overview = typeof parsed.overview === 'string' ? parsed.overview.trim() : '';
                if (Array.isArray(parsed.items)) {
                  items = parsed.items
                    .filter((it: any) => it && typeof it.title === 'string' && it.title.trim())
                    .slice(0, 8)
                    .map((it: any) => ({
                      title: String(it.title).trim(),
                      dateHint: typeof it.dateHint === 'string' ? it.dateHint.trim() : '近期',
                      category: typeof it.category === 'string' ? it.category.trim() : '监管动态',
                      summary: typeof it.summary === 'string' ? it.summary.trim() : '',
                      impactOnHospital:
                        typeof it.impactOnHospital === 'string' ? it.impactOnHospital.trim() : ''
                    }));
                }
              }
            } catch {
              overview = rawText.replace(/```[\s\S]*?```/g, '').trim();
            }

            if (!overview && items.length === 0 && rawText) {
              overview = rawText;
            }

            const resultPayload = {
              platformId,
              platformName,
              managingAuthority: managingAuthority || superiorMinistry,
              query: queryFocus,
              fetchedAt: new Date().toISOString().replace('T', ' ').slice(0, 16),
              overview,
              items,
              sources,
              modelUsed: modelName,
              retrievalMode: 'gemini_search' as const
            };

            regulatoryLiveCache.set(cacheKey, {
              expiresAt: Date.now() + 15 * 60 * 1000,
              data: resultPayload
            });

            return res.json({ success: true, data: resultPayload });
          } catch (modelErr: any) {
            const msg = String(modelErr?.message || '');
            lastGeminiError = msg;
            if (msg.includes('429') || msg.includes('RESOURCE_EXHAUSTED') || msg.includes('quota')) {
              geminiQuotaLimited = true;
            }
            console.warn(
              `[Regulatory Live Updates] Model ${modelName} unavailable, trying next channel...`
            );
          }
        }
      }

      const rssResult = await fetchLivePublicRegulatoryRss({
        platformName,
        managingAuthority,
        superiorMinistry,
        category,
        customQuery
      });

      if (rssResult.items.length > 0) {
        const noticeText = geminiQuotaLimited
          ? '当前 Gemini 免费配额已达上限，已自动切换为全网公开新闻源实时直连检索（所有动态条目与链接均来自实时公开网络）。'
          : !apiKey
          ? '当前采用全网公开新闻源实时直连检索模式展示最新公开资讯。'
          : 'AI 智能摘要服务暂时繁忙，已自动切换为全网公开新闻源实时直连检索。';

        const resultPayload = {
          platformId,
          platformName,
          managingAuthority: managingAuthority || superiorMinistry,
          query: rssResult.usedQueries.join(' / ') || queryFocus,
          fetchedAt: new Date().toISOString().replace('T', ' ').slice(0, 16),
          overview: `已通过公开网络资讯通道实时检索到 ${rssResult.items.length} 条与「${managingAuthority || superiorMinistry} · ${platformName}」相关的公开动态与通知报道，点击条目标题或下方来源链接即可直达原网页查阅。`,
          items: rssResult.items,
          sources: rssResult.sources,
          modelUsed: 'live-public-rss',
          retrievalMode: 'public_rss' as const,
          notice: noticeText
        };

        regulatoryLiveCache.set(cacheKey, {
          expiresAt: Date.now() + 10 * 60 * 1000,
          data: resultPayload
        });

        return res.json({ success: true, data: resultPayload });
      }

      const friendlyMsg = geminiQuotaLimited
        ? '当前 AI 检索接口触发调用配额限制，且公开资讯通道暂未匹配到相关条目；请尝试简化关键词后重新检索。'
        : lastGeminiError
        ? '全网动态检索服务暂时繁忙，且公开资讯通道暂未返回新条目，请稍后重试。'
        : '暂未检索到匹配的公开动态，请尝试调整关键词重新检索。';

      return res.status(502).json({
        success: false,
        error: friendlyMsg
      });
    } catch (err: any) {
      console.warn('[Regulatory Live Updates] Unexpected error:', err?.message || err);
      return res.status(502).json({
        success: false,
        error: '全网动态检索服务暂时不可用，请稍后重试。'
      });
    }
  });
}
