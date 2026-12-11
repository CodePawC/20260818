import express from 'express';
import fs from 'fs';
import path from 'path';
import type {
  CaoliaoSyncConfig,
  TerminalAssetRecord,
  TerminalDeviceType,
  TerminalStatus,
  TerminalActiveLoan,
  TerminalCirculationLog
} from '../src/types';
import {
  resolveCaoliaoV2ApiKey,
  isNumericCaoliaoId,
  previewCaoliaoLabels,
  TERMINAL_CAOLIAO_TEMPLATE_ID,
  TERMINAL_CAOLIAO_TEMPLATE_NAME,
  inferTerminalDeviceType,
  inferTerminalManufacturer,
  prevalidateTerminalCodes,
  createTerminalCodesBatch,
  fetchAllCaoliaoTerminals,
  updateCaoliaoTerminalSubcode
} from './caoliaoOpenApiV2';
import {
  canAddEquipmentByPolicy,
  canEditEquipmentByPolicy,
  canDeleteOrScrapEquipmentByPolicy,
  type UserIdentityLike
} from '../src/utils/rbacPolicy';

export interface TerminalRouterDeps {
  dataDir: string;
  requireRbac: (
    checkFn: (user: UserIdentityLike | null) => boolean,
    actionLabel: string
  ) => express.RequestHandler;
  loadCaoliaoSyncConfig: () => CaoliaoSyncConfig;
}

function safeDecodeHeader(val: unknown): string {
  if (typeof val !== 'string') return '';
  try {
    return decodeURIComponent(val);
  } catch {
    return val;
  }
}

function atomicWriteJson(filePath: string, data: unknown): void {
  const dir = path.dirname(filePath);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  const tmpPath = `${filePath}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(data, null, 2), 'utf8');
  fs.renameSync(tmpPath, filePath);
}

export function registerTerminalRoutes(
  app: express.Express,
  deps: TerminalRouterDeps
): void {
  const { dataDir, requireRbac, loadCaoliaoSyncConfig } = deps;

  // ==================== 17.11 全院计算机与手持终端管理 API（直连草料「电脑及终端」362574628） ====================
  const TERMINALS_STORE_FILE = path.join(dataDir, 'terminals_store.json');

  function loadPersistentTerminals(): TerminalAssetRecord[] {
    try {
      if (fs.existsSync(TERMINALS_STORE_FILE)) {
        const raw = fs.readFileSync(TERMINALS_STORE_FILE, 'utf8');
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          return parsed;
        }
      }
    } catch (e) {
      console.warn('[Terminals Store] Load error:', e);
    }
    return [];
  }

  function savePersistentTerminals(list: TerminalAssetRecord[]) {
    try {
      atomicWriteJson(TERMINALS_STORE_FILE, list);
    } catch (e) {
      console.error('[Terminals Store] Save error:', e);
    }
  }

  let terminalsStore: TerminalAssetRecord[] = loadPersistentTerminals();
  let hasAutoSyncedTerminalsOnce = terminalsStore.length > 0;

  function mergeSyncedCaoliaoTerminals(incomingList: TerminalAssetRecord[]): {
    addedCount: number;
    updatedCount: number;
    totalCount: number;
  } {
    let addedCount = 0;
    let updatedCount = 0;
    const byCodeId = new Map<string, number>();
    const byCoding = new Map<string, number>();
    terminalsStore.forEach((t, idx) => {
      if (t.codeId) byCodeId.set(String(t.codeId), idx);
      if (t.caoliaoCoding) byCoding.set(String(t.caoliaoCoding), idx);
    });

    for (const remote of incomingList) {
      const existingIdx =
        (remote.codeId && byCodeId.has(remote.codeId) ? byCodeId.get(remote.codeId) : undefined) ??
        (remote.caoliaoCoding && byCoding.has(remote.caoliaoCoding) ? byCoding.get(remote.caoliaoCoding) : undefined);

      if (existingIdx !== undefined) {
        const cur = terminalsStore[existingIdx];
        terminalsStore[existingIdx] = {
          ...cur,
          name: remote.name || cur.name,
          model: remote.model && remote.model !== '-' ? remote.model : cur.model,
          sn: remote.sn && remote.sn !== '-' ? remote.sn : cur.sn,
          department: remote.department && remote.department !== '未分配科室' ? remote.department : cur.department,
          serialFlowNo: remote.serialFlowNo || cur.serialFlowNo,
          enableDate: remote.enableDate || cur.enableDate,
          ipAddress: remote.ipAddress || cur.ipAddress,
          hostLevel: remote.hostLevel || cur.hostLevel,
          displayInterface: remote.displayInterface || cur.displayInterface,
          cpuSpec: remote.cpuSpec || cur.cpuSpec,
          hostname: remote.hostname || cur.hostname,
          location: remote.location || cur.location,
          photoUrl: remote.photoUrl || cur.photoUrl,
          manufacturer: cur.manufacturer || remote.manufacturer,
          codeId: remote.codeId || cur.codeId,
          caoliaoCoding: remote.caoliaoCoding || cur.caoliaoCoding,
          caoliaoUrl: remote.caoliaoUrl || cur.caoliaoUrl,
          caoliaoCodeName: remote.caoliaoCodeName || cur.caoliaoCodeName,
          caoliaoTemplateId: TERMINAL_CAOLIAO_TEMPLATE_ID,
          caoliaoTemplateName: TERMINAL_CAOLIAO_TEMPLATE_NAME,
          caoliaoDirectory: TERMINAL_CAOLIAO_TEMPLATE_NAME,
          caoliaoStatus: '正常',
          lastCaoliaoSyncAt: remote.lastCaoliaoSyncAt
        };
        updatedCount += 1;
      } else {
        terminalsStore.unshift(remote);
        addedCount += 1;
      }
    }

    savePersistentTerminals(terminalsStore);
    return { addedCount, updatedCount, totalCount: terminalsStore.length };
  }

  function buildTerminalStats(list: TerminalAssetRecord[]) {
    const codedCount = list.filter((t) => /^\d{5,20}$/.test(String(t.codeId || '')) || Boolean(t.caoliaoUrl)).length;
    const todayStr = new Date().toISOString().slice(0, 10);
    const loanedCount = list.filter((t) => t.status === '借用中').length;
    const overdueLoanCount = list.filter(
      (t) =>
        t.status === '借用中' &&
        Boolean(t.activeLoan?.expectedReturnDate) &&
        String(t.activeLoan?.expectedReturnDate) < todayStr
    ).length;
    const standbyCount = list.filter((t) => t.status === '备用库房').length;
    return {
      total: list.length,
      codedCount,
      uncodedCount: list.length - codedCount,
      desktopCount: list.filter((t) => t.terminalType === 'desktop_pc').length,
      handheldCount: list.filter((t) => t.terminalType === 'handheld_pda').length,
      workstationServerCount: list.filter((t) => t.terminalType === 'workstation' || t.terminalType === 'server').length,
      faultCount: list.filter((t) => t.status === '故障待修').length,
      loanedCount,
      overdueLoanCount,
      standbyCount
    };
  }

  function generateTerminalVoucherNo(prefix: 'DBD' | 'JYD' | 'GHD' | 'JDJ'): string {
    const d = new Date();
    const ymd = `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`;
    const rand = String(Math.floor(1000 + Math.random() * 9000));
    return `${prefix}-${ymd}-${rand}`;
  }

  // 17.11.2 获取全院终端台账（首次空库且密钥就绪时自动从草料「电脑及终端」拉取）
  app.get('/api/terminals', async (_req, res) => {
    try {
      if (!hasAutoSyncedTerminalsOnce && terminalsStore.length === 0) {
        hasAutoSyncedTerminalsOnce = true;
        const cfg = loadCaoliaoSyncConfig();
        const { apiKey } = resolveCaoliaoV2ApiKey(cfg.apiKey);
        if (apiKey) {
          try {
            const remote = await fetchAllCaoliaoTerminals(apiKey, 200);
            if (remote.length > 0) {
              mergeSyncedCaoliaoTerminals(remote);
            }
          } catch (e: any) {
            console.warn('[Terminals Auto-Sync] Non-fatal:', e.message);
          }
        }
      }
      res.json({
        success: true,
        data: terminalsStore,
        stats: buildTerminalStats(terminalsStore),
        caoliaoTemplate: {
          templateId: TERMINAL_CAOLIAO_TEMPLATE_ID,
          name: TERMINAL_CAOLIAO_TEMPLATE_NAME,
          coding: 'q1v6JAx'
        }
      });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message || '加载终端台账失败' });
    }
  });

  // 17.11.3 新增终端建档（计算机 / 手持终端PDA / 工作站 / 服务器）
  app.post('/api/terminals', requireRbac(canAddEquipmentByPolicy, '新增终端建档'), (req, res) => {
    try {
      const b = req.body || {};
      const name = String(b.name || '').trim();
      if (!name) {
        return res.status(400).json({ success: false, error: '请填写终端名称（如：联想台式计算机 / 优博讯移动护理PDA）' });
      }
      const nowStr = new Date().toLocaleString('zh-CN', { hour12: false });
      const allowedTypes: TerminalDeviceType[] = ['desktop_pc', 'handheld_pda', 'workstation', 'server', 'mobile_cart', 'kiosk_other'];
      const terminalType: TerminalDeviceType = allowedTypes.includes(b.terminalType)
        ? b.terminalType
        : inferTerminalDeviceType(name, b.model);
      const allowedStatuses: TerminalStatus[] = ['在用正常', '借用中', '备用库房', '故障待修', '停用/待报废'];
      const status: TerminalStatus = allowedStatuses.includes(b.status) ? b.status : '在用正常';
      const operatorName = safeDecodeHeader(req.headers['x-user-name']) || '医工科';
      const deptVal = String(b.department || '').trim() || '信息科';
      const locVal = String(b.location || '').trim() || undefined;

      const createLog: TerminalCirculationLog = {
        id: `TCL-${Date.now()}-${Math.floor(100 + Math.random() * 900)}`,
        voucherNo: generateTerminalVoucherNo('JDJ'),
        action: 'create',
        timestamp: nowStr,
        operatorName,
        toDepartment: deptVal,
        toLocation: locVal,
        toCustodian: String(b.custodian || '').trim() || undefined,
        toIp: String(b.ipAddress || '').trim() || undefined,
        reason: '新建终端入账建档'
      };

      const newRec: TerminalAssetRecord = {
        id: `TERM-${Date.now().toString().slice(-6)}-${Math.floor(100 + Math.random() * 900)}`,
        name,
        terminalType,
        model: String(b.model || '').trim() || '-',
        sn: String(b.sn || '').trim() || '-',
        department: deptVal,
        serialFlowNo: String(b.serialFlowNo || '').trim(),
        enableDate: String(b.enableDate || new Date().toISOString().slice(0, 10)).trim(),
        ipAddress: String(b.ipAddress || '').trim() || undefined,
        hostLevel: String(b.hostLevel || '').trim() || undefined,
        displayInterface: String(b.displayInterface || '').trim() || undefined,
        cpuSpec: String(b.cpuSpec || '').trim() || undefined,
        hostname: String(b.hostname || '').trim() || undefined,
        location: locVal,
        manufacturer: String(b.manufacturer || '').trim() || inferTerminalManufacturer(name, b.model) || undefined,
        custodian: String(b.custodian || '').trim() || undefined,
        networkZone: String(b.networkZone || '').trim() || undefined,
        osVersion: String(b.osVersion || '').trim() || undefined,
        status,
        notes: String(b.notes || '').trim() || undefined,
        activeLoan: null,
        circulationLogs: [createLog],
        caoliaoTemplateId: TERMINAL_CAOLIAO_TEMPLATE_ID,
        caoliaoTemplateName: TERMINAL_CAOLIAO_TEMPLATE_NAME,
        caoliaoDirectory: TERMINAL_CAOLIAO_TEMPLATE_NAME,
        source: 'local_created',
        createdAt: nowStr,
        updatedAt: nowStr
      };

      terminalsStore.unshift(newRec);
      savePersistentTerminals(terminalsStore);
      res.json({ success: true, data: newRec, stats: buildTerminalStats(terminalsStore) });
    } catch (err: any) {
      res.status(400).json({ success: false, error: err.message || '新增终端失败' });
    }
  });

  // 17.11.35 同型号批量/单台终端入库建档（计算机 / 手持终端PDA / 工作站 / 服务器）
  app.post(
    '/api/terminals/batch-intake',
    requireRbac(canAddEquipmentByPolicy, '批量新增终端建档'),
    (req, res) => {
      try {
        const rawItems = req.body?.items;
        const todayCompact = new Date().toISOString().slice(0, 10).replace(/-/g, '');
        const batchNo =
          String(req.body?.intakeBatchNo || '').trim() ||
          `ZD-${todayCompact}-${Date.now().toString().slice(-3)}`;

        if (!Array.isArray(rawItems) || rawItems.length === 0) {
          return res.status(400).json({ success: false, error: '请至少提交 1 台待入库终端明细' });
        }
        if (rawItems.length > 200) {
          return res.status(400).json({ success: false, error: '单次批量入库最多支持 200 台终端' });
        }

        const nowStamp = Date.now();
        const nowStr = new Date().toLocaleString('zh-CN', { hour12: false });
        const todayIso = new Date().toISOString().slice(0, 10);
        const allowedTypes: TerminalDeviceType[] = [
          'desktop_pc',
          'handheld_pda',
          'workstation',
          'server',
          'mobile_cart',
          'kiosk_other'
        ];
        const allowedStatuses: TerminalStatus[] = [
          '在用正常',
          '借用中',
          '备用库房',
          '故障待修',
          '停用/待报废'
        ];
        const operatorName = safeDecodeHeader(req.headers['x-user-name']) || '医工科';
        const existingIds = new Set(terminalsStore.map((t) => String(t.id)));

        const createdItems: TerminalAssetRecord[] = rawItems.map((b: any, idx: number) => {
          const name = String(b?.name || '').trim() || '院内信息终端';
          const terminalType: TerminalDeviceType = allowedTypes.includes(b?.terminalType)
            ? b.terminalType
            : inferTerminalDeviceType(name, b?.model);
          const status: TerminalStatus = allowedStatuses.includes(b?.status)
            ? b.status
            : '在用正常';
          const deptVal = String(b?.department || '').trim() || '信息科';
          const locVal = String(b?.location || '').trim() || undefined;
          const seqPad = String(idx + 1).padStart(2, '0');
          let candidateId = `TERM-${String(nowStamp).slice(-5)}${seqPad}-${Math.floor(100 + Math.random() * 900)}`;
          while (existingIds.has(candidateId)) {
            candidateId = `TERM-${String(nowStamp).slice(-4)}${seqPad}-${Math.floor(1000 + Math.random() * 9000)}`;
          }
          existingIds.add(candidateId);

          const createLog: TerminalCirculationLog = {
            id: `TCL-${nowStamp}-${idx + 1}-${Math.floor(100 + Math.random() * 900)}`,
            voucherNo: generateTerminalVoucherNo('JDJ'),
            action: 'create',
            timestamp: nowStr,
            operatorName,
            toDepartment: deptVal,
            toLocation: locVal,
            toCustodian: String(b?.custodian || '').trim() || undefined,
            toIp: String(b?.ipAddress || '').trim() || undefined,
            reason:
              rawItems.length > 1
                ? `同型号批量终端入库建档（批次 ${batchNo}，第 ${idx + 1}/${rawItems.length} 台）`
                : `终端入库工作台建档（批次 ${batchNo}）`
          };

          const rawSn = String(b?.sn || '').trim();
          return {
            id: candidateId,
            name,
            terminalType,
            model: String(b?.model || '').trim() || '-',
            sn: rawSn || `TMP-ZD-${todayCompact}-${String(idx + 1).padStart(3, '0')}`,
            department: deptVal,
            serialFlowNo: String(b?.serialFlowNo || '').trim(),
            enableDate: String(b?.enableDate || todayIso).trim(),
            ipAddress: String(b?.ipAddress || '').trim() || undefined,
            hostLevel: String(b?.hostLevel || '').trim() || undefined,
            displayInterface: String(b?.displayInterface || '').trim() || undefined,
            cpuSpec: String(b?.cpuSpec || '').trim() || undefined,
            hostname: String(b?.hostname || '').trim() || undefined,
            location: locVal,
            manufacturer:
              String(b?.manufacturer || '').trim() ||
              inferTerminalManufacturer(name, b?.model) ||
              undefined,
            custodian: String(b?.custodian || '').trim() || undefined,
            networkZone: String(b?.networkZone || '').trim() || undefined,
            osVersion: String(b?.osVersion || '').trim() || undefined,
            status,
            notes:
              String(b?.notes || '').trim() ||
              (rawItems.length > 1 ? `入库批次：${batchNo}` : undefined),
            activeLoan: null,
            circulationLogs: [createLog],
            caoliaoTemplateId: TERMINAL_CAOLIAO_TEMPLATE_ID,
            caoliaoTemplateName: TERMINAL_CAOLIAO_TEMPLATE_NAME,
            caoliaoDirectory: TERMINAL_CAOLIAO_TEMPLATE_NAME,
            source: 'local_created',
            createdAt: nowStr,
            updatedAt: nowStr
          };
        });

        terminalsStore = [...createdItems, ...terminalsStore];
        savePersistentTerminals(terminalsStore);

        res.json({
          success: true,
          count: createdItems.length,
          intakeBatchNo: batchNo,
          createdItems,
          stats: buildTerminalStats(terminalsStore)
        });
      } catch (err: any) {
        res.status(400).json({ success: false, error: err?.message || '批量终端入库建档失败' });
      }
    }
  );

  // 17.11.4 编辑更新终端台账
  app.put('/api/terminals/:id', requireRbac(canEditEquipmentByPolicy, '编辑终端台账'), (req, res) => {
    try {
      const id = String(req.params.id || '');
      const idx = terminalsStore.findIndex((t) => t.id === id);
      if (idx === -1) {
        return res.status(404).json({ success: false, error: '未找到指定终端记录' });
      }
      const b = req.body || {};
      const existing = terminalsStore[idx];
      const updated: TerminalAssetRecord = {
        ...existing,
        ...b,
        id: existing.id,
        updatedAt: new Date().toLocaleString('zh-CN', { hour12: false })
      };
      terminalsStore[idx] = updated;
      savePersistentTerminals(terminalsStore);
      res.json({ success: true, data: updated, stats: buildTerminalStats(terminalsStore) });
    } catch (err: any) {
      res.status(400).json({ success: false, error: err.message || '更新终端台账失败' });
    }
  });

  // 17.11.5 删除终端记录
  app.delete('/api/terminals/:id', requireRbac(canDeleteOrScrapEquipmentByPolicy, '删除终端台账'), (req, res) => {
    const id = String(req.params.id || '');
    const before = terminalsStore.length;
    terminalsStore = terminalsStore.filter((t) => t.id !== id);
    if (terminalsStore.length === before) {
      return res.status(404).json({ success: false, error: '未找到指定终端记录' });
    }
    savePersistentTerminals(terminalsStore);
    res.json({ success: true, stats: buildTerminalStats(terminalsStore) });
  });

  // 17.11.6 手动触发从草料「电脑及终端」活码目录同步最新台账
  app.post('/api/terminals/sync-caoliao', requireRbac(canAddEquipmentByPolicy, '同步草料电脑及终端目录'), async (_req, res) => {
    try {
      const cfg = loadCaoliaoSyncConfig();
      const { apiKey } = resolveCaoliaoV2ApiKey(cfg.apiKey);
      if (!apiKey) {
        return res.status(400).json({
          success: false,
          error: '尚未配置草料 OpenAPI V2 密钥，请先配置 CAOLIAO_API_KEY 或在「草料同步设置」中保存密钥'
        });
      }
      const remoteList = await fetchAllCaoliaoTerminals(apiKey, 200);
      const summary = mergeSyncedCaoliaoTerminals(remoteList);
      res.json({
        success: true,
        message: `已从草料「电脑及终端」目录同步完成：拉取 ${remoteList.length} 条子码，新增 ${summary.addedCount} 条，更新 ${summary.updatedCount} 条。`,
        summary,
        data: terminalsStore,
        stats: buildTerminalStats(terminalsStore)
      });
    } catch (err: any) {
      res.status(502).json({ success: false, error: err.message || '同步草料「电脑及终端」目录失败' });
    }
  });

  // 17.11.7 终端批量建码预校验（零写入，对齐草料 362574628 电脑及终端模板）
  app.post('/api/terminals/prevalidate-caoliao', requireRbac(canAddEquipmentByPolicy, '预校验终端草料建码'), async (req, res) => {
    try {
      const cfg = loadCaoliaoSyncConfig();
      const { apiKey } = resolveCaoliaoV2ApiKey(cfg.apiKey);
      if (!apiKey) {
        return res.status(400).json({ success: false, error: '尚未配置草料 OpenAPI V2 密钥' });
      }
      const ids: string[] = Array.isArray(req.body?.terminalIds) ? req.body.terminalIds.map(String) : [];
      const idSet = new Set(ids);
      const targets = terminalsStore.filter((t) => idSet.has(t.id));
      if (targets.length === 0) {
        return res.status(400).json({ success: false, error: '请先勾选待生码的终端设备' });
      }
      const result = await prevalidateTerminalCodes({
        terminals: targets,
        templateId: String(req.body?.templateId || TERMINAL_CAOLIAO_TEMPLATE_ID),
        savePlan: true,
        apiKey
      });
      res.json({ success: true, data: result });
    } catch (err: any) {
      res.status(400).json({ success: false, error: err.message || '终端草料建码预校验失败' });
    }
  });

  // 17.11.8 一键调用草料「电脑及终端」(362574628) 正式生码并自动回绑台账
  app.post('/api/terminals/mint-caoliao', requireRbac(canAddEquipmentByPolicy, '调用草料生成终端活码'), async (req, res) => {
    try {
      const cfg = loadCaoliaoSyncConfig();
      const { apiKey } = resolveCaoliaoV2ApiKey(cfg.apiKey);
      if (!apiKey) {
        return res.status(400).json({
          success: false,
          code: 'API_KEY_MISSING',
          error: '尚未配置草料 OpenAPI V2 密钥，无法调用草料正式生码'
        });
      }
      const rawIds = Array.isArray(req.body?.terminalIds)
        ? req.body.terminalIds
        : Array.isArray(req.body?.equipmentIds)
          ? req.body.equipmentIds
          : [];
      const idSet = new Set(rawIds.map(String));
      const targets = terminalsStore.filter((t) => idSet.has(t.id));
      if (targets.length === 0) {
        return res.status(400).json({ success: false, error: '请选择至少 1 台终端执行生码' });
      }
      if (targets.length > 100) {
        return res.status(400).json({ success: false, error: '单次最多为 100 台终端生码' });
      }

      const batchOut = await createTerminalCodesBatch({
        terminals: targets,
        templateId: String(req.body?.templateId || TERMINAL_CAOLIAO_TEMPLATE_ID),
        planId: typeof req.body?.planId === 'string' ? req.body.planId : undefined,
        idempotencyKey: typeof req.body?.idempotencyKey === 'string' ? req.body.idempotencyKey : undefined,
        apiKey
      });

      const updatedTerminals: TerminalAssetRecord[] = [];
      let boundCount = 0;
      const nowStr = new Date().toLocaleString('zh-CN', { hour12: false });

      for (const item of batchOut.results) {
        if (item.status === 'succeeded' && item.qrcodeId) {
          const idx = terminalsStore.findIndex((t) => t.id === item.equipmentId);
          if (idx !== -1) {
            const cur = terminalsStore[idx];
            const updated: TerminalAssetRecord = {
              ...cur,
              codeId: item.qrcodeId,
              caoliaoCoding: item.coding || cur.caoliaoCoding,
              caoliaoUrl: item.webUrl || cur.caoliaoUrl,
              caoliaoCodeName: item.codeName || cur.caoliaoCodeName || cur.name,
              caoliaoTemplateId: batchOut.templateId,
              caoliaoTemplateName: batchOut.templateName,
              caoliaoDirectory: TERMINAL_CAOLIAO_TEMPLATE_NAME,
              caoliaoStatus: '正常',
              lastCaoliaoSyncAt: nowStr,
              updatedAt: nowStr
            };
            terminalsStore[idx] = updated;
            updatedTerminals.push(updated);
            boundCount += 1;
          }
        }
      }

      if (boundCount > 0) {
        savePersistentTerminals(terminalsStore);
      }

      const mintedIds = batchOut.results
        .filter((r) => r.status === 'succeeded' && isNumericCaoliaoId(r.qrcodeId))
        .map((r) => r.qrcodeId as string);

      let labelPreviews: { qrcodeId: string; previewUrl: string }[] = [];
      if (mintedIds.length > 0) {
        try {
          const prevRes = await previewCaoliaoLabels(mintedIds.slice(0, 3), apiKey);
          labelPreviews = prevRes.items;
        } catch {
          // non-fatal
        }
      }

      const succeededCount = batchOut.results.filter((r) => r.status === 'succeeded').length;
      const failedCount = batchOut.results.filter((r) => r.status === 'failed').length;

      // 同时提供兼容 QrLabelModal 的对象映射，便于直接在打印弹窗内一键生码并更新二维码
      const updatedEquipments = updatedTerminals.map((t) => ({
        id: t.id,
        name: t.name,
        model: t.model,
        sn: t.sn,
        assetNo: t.serialFlowNo || t.id,
        department: t.department,
        location: t.location || t.department,
        manufacturer: t.manufacturer || '信息终端',
        enableDate: t.enableDate,
        codeId: t.codeId,
        caoliaoUrl: t.caoliaoUrl,
        caoliaoCodeName: t.caoliaoCodeName,
        caoliaoTemplateName: t.caoliaoTemplateName,
        caoliaoStatus: t.caoliaoStatus
      }));

      res.json({
        success: true,
        message: `草料「电脑及终端」正式生码完成：成功 ${succeededCount} 台${failedCount > 0 ? `，失败 ${failedCount} 台` : ''}，已自动回绑终端台账，可立即打印贴码！`,
        data: {
          taskId: batchOut.taskId,
          taskStatus: batchOut.taskStatus,
          templateId: batchOut.templateId,
          templateName: batchOut.templateName,
          succeededCount,
          failedCount,
          boundCount,
          results: batchOut.results,
          updatedTerminals,
          updatedEquipments,
          labelPreviews
        },
        stats: buildTerminalStats(terminalsStore)
      });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message || '草料终端建码失败' });
    }
  });

  // 17.11.9 终端永久调拨流转（支持单台或批量调拨 + 自动回写草料活码科室/位置/IP/主机名）
  app.post('/api/terminals/transfer', requireRbac(canEditEquipmentByPolicy, '终端调拨流转'), async (req, res) => {
    try {
      const b = req.body || {};
      const ids: string[] = Array.isArray(b.terminalIds) ? b.terminalIds.map(String).filter(Boolean) : [];
      const toDepartment = String(b.toDepartment || '').trim();
      const toLocation = String(b.toLocation || '').trim();
      const toCustodian = String(b.toCustodian || '').trim();
      const toIpAddress = String(b.toIpAddress || '').trim();
      const toHostname = String(b.toHostname || '').trim();
      const reason = String(b.reason || '科室调拨流转').trim();
      const notes = String(b.notes || '').trim();
      const syncToCaoliao = b.syncToCaoliao !== false;

      if (ids.length === 0) {
        return res.status(400).json({ success: false, error: '请先选择至少 1 台需要调拨流转的终端' });
      }
      if (!toDepartment) {
        return res.status(400).json({ success: false, error: '请选择调入目标科室' });
      }

      const targetIndices: number[] = [];
      for (const id of ids) {
        const idx = terminalsStore.findIndex((t) => t.id === id);
        if (idx !== -1) targetIndices.push(idx);
      }
      if (targetIndices.length === 0) {
        return res.status(404).json({ success: false, error: '未找到选中的终端记录' });
      }

      const loanedTargets = targetIndices
        .map((i) => terminalsStore[i])
        .filter((t) => t.status === '借用中');
      if (loanedTargets.length > 0) {
        return res.status(400).json({
          success: false,
          error: `终端「${loanedTargets[0].name}」当前处于「借用中」状态，请先办理归还后再执行永久调拨`
        });
      }

      const operatorName = safeDecodeHeader(req.headers['x-user-name']) || '医工科';
      const nowStr = new Date().toLocaleString('zh-CN', { hour12: false });
      const voucherNo = generateTerminalVoucherNo('DBD');
      const cfg = loadCaoliaoSyncConfig();
      const { apiKey } = resolveCaoliaoV2ApiKey(cfg.apiKey);

      const updatedTerminals: TerminalAssetRecord[] = [];
      let caoliaoSyncedCount = 0;
      let firstLog: TerminalCirculationLog | null = null;

      for (let k = 0; k < targetIndices.length; k++) {
        const idx = targetIndices[k];
        const cur = terminalsStore[idx];
        const isSingle = targetIndices.length === 1;
        const nextLocation = toLocation || cur.location || toDepartment;
        const nextCustodian = toCustodian || cur.custodian;
        const nextIp = isSingle && toIpAddress ? toIpAddress : cur.ipAddress;
        const nextHostname = isSingle && toHostname ? toHostname : cur.hostname;

        let caoliaoSynced = false;
        let caoliaoSyncNote = '未启用草料云端同步';

        if (syncToCaoliao) {
          if (!isNumericCaoliaoId(cur.codeId)) {
            caoliaoSyncNote = '该终端尚未绑定草料数字活码，仅更新本地台账';
          } else if (!apiKey) {
            caoliaoSyncNote = '未配置草料 V2 密钥，仅更新本地台账';
          } else {
            try {
              if (k > 0) await new Promise((r) => setTimeout(r, 150));
              const syncRes = await updateCaoliaoTerminalSubcode({
                qrcodeId: String(cur.codeId),
                department: toDepartment,
                location: nextLocation,
                ipAddress: isSingle && toIpAddress ? toIpAddress : undefined,
                hostname: isSingle && toHostname ? toHostname : undefined,
                apiKey
              });
              caoliaoSynced = syncRes.synced;
              caoliaoSyncNote = syncRes.note;
              if (syncRes.synced) caoliaoSyncedCount += 1;
            } catch (syncErr: any) {
              caoliaoSynced = false;
              caoliaoSyncNote = `草料云端同步失败（本地调拨已生效）：${syncErr.message || '网络异常'}`;
            }
          }
        }

        const logEntry: TerminalCirculationLog = {
          id: `TCL-${Date.now()}-${k}-${Math.floor(100 + Math.random() * 900)}`,
          voucherNo,
          action: 'transfer',
          timestamp: nowStr,
          operatorName,
          fromDepartment: cur.department,
          toDepartment,
          fromLocation: cur.location,
          toLocation: nextLocation,
          fromCustodian: cur.custodian,
          toCustodian: nextCustodian,
          fromIp: cur.ipAddress,
          toIp: nextIp,
          reason,
          notes: notes || undefined,
          caoliaoSynced,
          caoliaoSyncNote
        };
        if (!firstLog) firstLog = logEntry;

        const nextStatus: TerminalStatus =
          reason.includes('备用库') || toDepartment.includes('库房') || toDepartment.includes('备机')
            ? '备用库房'
            : cur.status === '备用库房'
              ? '在用正常'
              : cur.status;

        const updated: TerminalAssetRecord = {
          ...cur,
          department: toDepartment,
          location: nextLocation,
          custodian: nextCustodian,
          ipAddress: nextIp,
          hostname: nextHostname,
          status: nextStatus,
          circulationLogs: [logEntry, ...(Array.isArray(cur.circulationLogs) ? cur.circulationLogs : [])].slice(0, 100),
          lastCaoliaoSyncAt: caoliaoSynced ? nowStr : cur.lastCaoliaoSyncAt,
          updatedAt: nowStr
        };
        terminalsStore[idx] = updated;
        updatedTerminals.push(updated);
      }

      savePersistentTerminals(terminalsStore);

      const syncSummary = syncToCaoliao
        ? caoliaoSyncedCount > 0
          ? `，并已同步刷新 ${caoliaoSyncedCount} 台草料活码云端科室与位置`
          : '（草料活码未同步或尚未生码，本地台账已更新）'
        : '';

      res.json({
        success: true,
        message: `调拨流转完成（单号 ${voucherNo}）：${updatedTerminals.length} 台终端已调入「${toDepartment}」${syncSummary}`,
        voucherNo,
        data: updatedTerminals,
        log: firstLog,
        stats: buildTerminalStats(terminalsStore)
      });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message || '终端调拨流转失败' });
    }
  });

  // 17.11.10 终端临时借用登记（保留原归属科室不变 + 锁定借用状态 + 关联故障顶替 + 可选同步草料当前位置）
  app.post('/api/terminals/:id/borrow', requireRbac(canEditEquipmentByPolicy, '终端临时借用'), async (req, res) => {
    try {
      const id = String(req.params.id || '');
      const idx = terminalsStore.findIndex((t) => t.id === id);
      if (idx === -1) {
        return res.status(404).json({ success: false, error: '未找到指定终端记录' });
      }
      const cur = terminalsStore[idx];
      if (cur.status === '借用中') {
        return res.status(400).json({ success: false, error: '该终端当前已在借用中，请先办理归还' });
      }
      if (cur.status === '停用/待报废') {
        return res.status(400).json({ success: false, error: '停用/待报废终端不可办理对外借用' });
      }

      const b = req.body || {};
      const borrowDepartment = String(b.borrowDepartment || '').trim();
      const borrowerName = String(b.borrowerName || '').trim();
      const borrowerPhone = String(b.borrowerPhone || '').trim();
      const borrowLocation = String(b.borrowLocation || '').trim();
      const loanReason = String(b.loanReason || '临床临时借用').trim();
      const expectedReturnDate = String(b.expectedReturnDate || '').trim();
      const accessories: string[] = Array.isArray(b.accessories)
        ? b.accessories.map((x: any) => String(x).trim()).filter(Boolean)
        : [];
      const replacedFaultTerminalId = String(b.replacedFaultTerminalId || '').trim();
      const notes = String(b.notes || '').trim();
      const syncToCaoliao = b.syncToCaoliao !== false;

      if (!borrowDepartment) {
        return res.status(400).json({ success: false, error: '请选择借用科室' });
      }
      if (!borrowerName) {
        return res.status(400).json({ success: false, error: '请填写借用人姓名' });
      }
      if (!expectedReturnDate) {
        return res.status(400).json({ success: false, error: '请设置预计归还日期' });
      }

      const operatorName = safeDecodeHeader(req.headers['x-user-name']) || '医工科';
      const nowStr = new Date().toLocaleString('zh-CN', { hour12: false });
      const loanDate = new Date().toISOString().slice(0, 10);
      const loanNo = generateTerminalVoucherNo('JYD');
      const tempLocation = `[借用·${borrowDepartment}] ${borrowLocation || borrowDepartment}`;

      let replacedTerminal: TerminalAssetRecord | undefined;
      let replacedTerminalName: string | undefined;
      if (replacedFaultTerminalId && replacedFaultTerminalId !== cur.id) {
        const repIdx = terminalsStore.findIndex((t) => t.id === replacedFaultTerminalId);
        if (repIdx !== -1) {
          const faultCur = terminalsStore[repIdx];
          replacedTerminalName = faultCur.name;
          const faultLog: TerminalCirculationLog = {
            id: `TCL-${Date.now()}-REP-${Math.floor(100 + Math.random() * 900)}`,
            voucherNo: loanNo,
            action: 'fault_replace',
            timestamp: nowStr,
            operatorName,
            fromDepartment: faultCur.department,
            toDepartment: faultCur.department,
            fromLocation: faultCur.location,
            toLocation: faultCur.location,
            relatedTerminalId: cur.id,
            relatedTerminalName: cur.name,
            reason: `故障报修由备机「${cur.name}」临时顶替`,
            notes: notes || undefined
          };
          replacedTerminal = {
            ...faultCur,
            status: '故障待修',
            circulationLogs: [faultLog, ...(Array.isArray(faultCur.circulationLogs) ? faultCur.circulationLogs : [])].slice(0, 100),
            updatedAt: nowStr
          };
          terminalsStore[repIdx] = replacedTerminal;
        }
      }

      let caoliaoSynced = false;
      let caoliaoSyncNote = '未启用草料云端同步';
      if (syncToCaoliao) {
        const cfg = loadCaoliaoSyncConfig();
        const { apiKey } = resolveCaoliaoV2ApiKey(cfg.apiKey);
        if (!isNumericCaoliaoId(cur.codeId)) {
          caoliaoSyncNote = '该终端尚未绑定草料数字活码，仅更新本地台账';
        } else if (!apiKey) {
          caoliaoSyncNote = '未配置草料 V2 密钥，仅更新本地台账';
        } else {
          try {
            // 临时借用仅更新草料「当前所在位置」，保持原「归属科室」不变
            const syncRes = await updateCaoliaoTerminalSubcode({
              qrcodeId: String(cur.codeId),
              location: tempLocation,
              apiKey
            });
            caoliaoSynced = syncRes.synced;
            caoliaoSyncNote = syncRes.note;
          } catch (syncErr: any) {
            caoliaoSynced = false;
            caoliaoSyncNote = `草料位置同步失败（借用登记已生效）：${syncErr.message || '网络异常'}`;
          }
        }
      }

      const activeLoan: TerminalActiveLoan = {
        loanNo,
        borrowDepartment,
        borrowerName,
        borrowerPhone: borrowerPhone || undefined,
        borrowLocation: borrowLocation || undefined,
        loanReason,
        accessories,
        loanDate,
        expectedReturnDate,
        operatorName,
        previousStatus: cur.status,
        previousLocation: cur.location,
        replacedFaultTerminalId: replacedTerminal?.id,
        replacedFaultTerminalName: replacedTerminalName,
        notes: notes || undefined
      };

      const borrowLog: TerminalCirculationLog = {
        id: `TCL-${Date.now()}-${Math.floor(100 + Math.random() * 900)}`,
        voucherNo: loanNo,
        action: 'borrow',
        timestamp: nowStr,
        operatorName,
        fromDepartment: cur.department,
        toDepartment: borrowDepartment,
        fromLocation: cur.location,
        toLocation: tempLocation,
        borrowerName,
        borrowerPhone: borrowerPhone || undefined,
        expectedReturnDate,
        accessories,
        relatedTerminalId: replacedTerminal?.id,
        relatedTerminalName: replacedTerminalName,
        reason: loanReason,
        notes: notes || undefined,
        caoliaoSynced,
        caoliaoSyncNote
      };

      const updated: TerminalAssetRecord = {
        ...cur,
        status: '借用中',
        location: tempLocation,
        activeLoan,
        circulationLogs: [borrowLog, ...(Array.isArray(cur.circulationLogs) ? cur.circulationLogs : [])].slice(0, 100),
        lastCaoliaoSyncAt: caoliaoSynced ? nowStr : cur.lastCaoliaoSyncAt,
        updatedAt: nowStr
      };
      terminalsStore[idx] = updated;
      savePersistentTerminals(terminalsStore);

      res.json({
        success: true,
        message: `借用登记完成（单号 ${loanNo}）：已借出至「${borrowDepartment} · ${borrowerName}」，预计 ${expectedReturnDate} 归还${caoliaoSynced ? '，草料当前位置已同步' : ''}`,
        data: updated,
        replacedTerminal,
        log: borrowLog,
        stats: buildTerminalStats(terminalsStore)
      });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message || '终端借用登记失败' });
    }
  });

  // 17.11.11 终端借用归还核验（核验配件完好度 + 恢复状态与原位置 + 同步还原草料活码位置）
  app.post('/api/terminals/:id/return', requireRbac(canEditEquipmentByPolicy, '终端借用归还'), async (req, res) => {
    try {
      const id = String(req.params.id || '');
      const idx = terminalsStore.findIndex((t) => t.id === id);
      if (idx === -1) {
        return res.status(404).json({ success: false, error: '未找到指定终端记录' });
      }
      const cur = terminalsStore[idx];
      if (cur.status !== '借用中' || !cur.activeLoan) {
        return res.status(400).json({ success: false, error: '该终端当前不处于借用状态，无需归还' });
      }

      const b = req.body || {};
      const allowedConditions: Array<'完好齐全' | '配件缺失' | '存在故障'> = ['完好齐全', '配件缺失', '存在故障'];
      const returnCondition: '完好齐全' | '配件缺失' | '存在故障' = allowedConditions.includes(b.returnCondition)
        ? b.returnCondition
        : '完好齐全';
      const allowedReturnStatuses: TerminalStatus[] = ['在用正常', '备用库房', '故障待修', '停用/待报废'];
      const fallbackStatus: TerminalStatus =
        returnCondition === '存在故障'
          ? '故障待修'
          : cur.activeLoan.previousStatus && cur.activeLoan.previousStatus !== '借用中'
            ? cur.activeLoan.previousStatus
            : '备用库房';
      const nextStatus: TerminalStatus = allowedReturnStatuses.includes(b.returnStatus)
        ? b.returnStatus
        : fallbackStatus;
      const nextLocation =
        String(b.returnLocation || '').trim() || cur.activeLoan.previousLocation || cur.department;
      const checkedAccessories: string[] = Array.isArray(b.checkedAccessories)
        ? b.checkedAccessories.map((x: any) => String(x).trim()).filter(Boolean)
        : cur.activeLoan.accessories || [];
      const notes = String(b.notes || '').trim();
      const syncToCaoliao = b.syncToCaoliao !== false;

      const operatorName = safeDecodeHeader(req.headers['x-user-name']) || '医工科';
      const nowStr = new Date().toLocaleString('zh-CN', { hour12: false });
      const actualReturnDate = new Date().toISOString().slice(0, 10);
      const voucherNo = generateTerminalVoucherNo('GHD');

      let caoliaoSynced = false;
      let caoliaoSyncNote = '未启用草料云端同步';
      if (syncToCaoliao) {
        const cfg = loadCaoliaoSyncConfig();
        const { apiKey } = resolveCaoliaoV2ApiKey(cfg.apiKey);
        if (!isNumericCaoliaoId(cur.codeId)) {
          caoliaoSyncNote = '该终端尚未绑定草料数字活码，仅更新本地台账';
        } else if (!apiKey) {
          caoliaoSyncNote = '未配置草料 V2 密钥，仅更新本地台账';
        } else {
          try {
            const syncRes = await updateCaoliaoTerminalSubcode({
              qrcodeId: String(cur.codeId),
              location: nextLocation,
              apiKey
            });
            caoliaoSynced = syncRes.synced;
            caoliaoSyncNote = syncRes.note;
          } catch (syncErr: any) {
            caoliaoSynced = false;
            caoliaoSyncNote = `草料位置还原失败（归还入账已生效）：${syncErr.message || '网络异常'}`;
          }
        }
      }

      const prevLoan = cur.activeLoan;
      const returnLog: TerminalCirculationLog = {
        id: `TCL-${Date.now()}-${Math.floor(100 + Math.random() * 900)}`,
        voucherNo,
        action: 'return',
        timestamp: nowStr,
        operatorName,
        fromDepartment: prevLoan.borrowDepartment,
        toDepartment: cur.department,
        fromLocation: cur.location,
        toLocation: nextLocation,
        borrowerName: prevLoan.borrowerName,
        borrowerPhone: prevLoan.borrowerPhone,
        expectedReturnDate: prevLoan.expectedReturnDate,
        actualReturnDate,
        accessories: checkedAccessories,
        returnCondition,
        relatedTerminalId: prevLoan.replacedFaultTerminalId,
        relatedTerminalName: prevLoan.replacedFaultTerminalName,
        reason: `归还原借用单 ${prevLoan.loanNo}（验收：${returnCondition}）`,
        notes: notes || undefined,
        caoliaoSynced,
        caoliaoSyncNote
      };

      const updated: TerminalAssetRecord = {
        ...cur,
        status: nextStatus,
        location: nextLocation,
        activeLoan: null,
        circulationLogs: [returnLog, ...(Array.isArray(cur.circulationLogs) ? cur.circulationLogs : [])].slice(0, 100),
        lastCaoliaoSyncAt: caoliaoSynced ? nowStr : cur.lastCaoliaoSyncAt,
        updatedAt: nowStr
      };
      terminalsStore[idx] = updated;
      savePersistentTerminals(terminalsStore);

      res.json({
        success: true,
        message: `归还验收完成（单号 ${voucherNo}）：已核验「${returnCondition}」并恢复为「${nextStatus}」${caoliaoSynced ? '，草料当前位置已还原' : ''}`,
        data: updated,
        log: returnLog,
        stats: buildTerminalStats(terminalsStore)
      });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message || '终端归还办理失败' });
    }
  });

  // 17.11.12 手动推送单台终端最新科室/位置/IP/主机名至草料活码云端（码面不变、内容即时刷新）
  app.post('/api/terminals/:id/sync-caoliao-fields', requireRbac(canEditEquipmentByPolicy, '同步终端字段至草料活码'), async (req, res) => {
    try {
      const id = String(req.params.id || '');
      const idx = terminalsStore.findIndex((t) => t.id === id);
      if (idx === -1) {
        return res.status(404).json({ success: false, error: '未找到指定终端记录' });
      }
      const cur = terminalsStore[idx];
      if (!isNumericCaoliaoId(cur.codeId)) {
        return res.status(400).json({ success: false, error: '该终端尚未绑定草料数字活码，请先执行一键生码' });
      }
      const cfg = loadCaoliaoSyncConfig();
      const { apiKey } = resolveCaoliaoV2ApiKey(cfg.apiKey);
      if (!apiKey) {
        return res.status(400).json({ success: false, error: '尚未配置草料 OpenAPI V2 密钥' });
      }

      const syncResult = await updateCaoliaoTerminalSubcode({
        qrcodeId: String(cur.codeId),
        department: cur.department,
        location: cur.location || cur.department,
        ipAddress: cur.ipAddress,
        hostname: cur.hostname,
        name: cur.name,
        apiKey
      });

      const nowStr = new Date().toLocaleString('zh-CN', { hour12: false });
      const updated: TerminalAssetRecord = {
        ...cur,
        lastCaoliaoSyncAt: syncResult.synced ? nowStr : cur.lastCaoliaoSyncAt,
        updatedAt: nowStr
      };
      terminalsStore[idx] = updated;
      savePersistentTerminals(terminalsStore);

      res.json({
        success: syncResult.synced,
        message: syncResult.note,
        data: updated,
        syncResult
      });
    } catch (err: any) {
      res.status(502).json({ success: false, error: err.message || '同步草料活码字段失败' });
    }
  });
}
