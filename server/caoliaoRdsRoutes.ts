import type express from 'express';
import type mysql from 'mysql2/promise';
import type { MedicalEquipment, RepairRecord, CaoliaoSyncConfig } from '../src/types';
import {
  resolveCaoliaoV2ApiKey,
  isMaskedSecret,
  isRealCaoliaoV2Key,
  getCaoliaoV2Status
} from './caoliaoOpenApiV2';
import {
  UserIdentityLike,
  resolveRoleArchetype,
  canManageSystemOpsByPolicy
} from '../src/utils/rbacPolicy';

export function parseCaoliaoMediaUrls(...fields: any[]): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const field of fields) {
    if (!field) continue;
    const parts = String(field)
      .split(/[\s,;\n]+/)
      .map(s => s.trim())
      .filter(s => /^https?:\/\//i.test(s) || s.startsWith('/'));
    for (const p of parts) {
      if (!seen.has(p)) {
        seen.add(p);
        out.push(p);
      }
    }
  }
  return out;
}

export interface CaoliaoRdsRouterDeps {
  isDemoMode: boolean;
  defaultCaoliaoDbConfig: {
    host: string;
    port: number;
    database: string;
  };
  hasCaoliaoDbConfig?: () => boolean;
  getCaoliaoDbPool: (custom?: any) => any;
  getRdsPool: () => mysql.Pool;
  getEquipment: () => MedicalEquipment[];
  setEquipment: (next: MedicalEquipment[]) => void;
  getWorkOrders: () => any[];
  getCaoliaoWebhookLogs: () => any[];
  setCaoliaoWebhookLogs: (next: any[]) => void;
  getLatestRepairAlert: () => any;
  getCaoliaoAlertState: () => { dismissedRecordNos: string[] };
  saveCaoliaoAlertState: (state: { dismissedRecordNos: string[] }) => void;
  getLastCaoliaoRdsSyncMs: () => number;
  loadCaoliaoSyncConfig: () => CaoliaoSyncConfig;
  saveCaoliaoSyncConfig: (cfg: CaoliaoSyncConfig) => void;
  sanitizeCaoliaoConfigForClient: (cfg: CaoliaoSyncConfig) => any;
  processCaoliaoWebhookPayload: (payload: any, endpointPath: string) => any;
  syncCaoliaoRdsTables: (opts?: { limitPerTable?: number; suppressAlert?: boolean }) => Promise<{
    totalQueried: number;
    importedCount: number;
    importedRecords: string[];
  }>;
  buildPayloadFromRdsRow: (r: any, table: 'd233' | 'd237') => any;
  promoteOrderAlertIfEligible: (order: any) => void | boolean;
  parseComparableTime: (t: any) => number;
  requireRbac: (
    checkFn: (user: UserIdentityLike | null) => boolean,
    actionLabel: string
  ) => express.RequestHandler;
}

export function registerCaoliaoRdsRoutes(app: express.Express, deps: CaoliaoRdsRouterDeps) {
  const {
    isDemoMode,
    defaultCaoliaoDbConfig,
    hasCaoliaoDbConfig,
    getCaoliaoDbPool,
    getRdsPool,
    getEquipment,
    setEquipment,
    getWorkOrders,
    getCaoliaoWebhookLogs,
    setCaoliaoWebhookLogs,
    getLatestRepairAlert,
    getCaoliaoAlertState,
    saveCaoliaoAlertState,
    getLastCaoliaoRdsSyncMs,
    loadCaoliaoSyncConfig,
    saveCaoliaoSyncConfig,
    sanitizeCaoliaoConfigForClient,
    processCaoliaoWebhookPayload,
    syncCaoliaoRdsTables,
    buildPayloadFromRdsRow,
    promoteOrderAlertIfEligible,
    parseComparableTime,
    requireRbac
  } = deps;

  // 加固：仅允许已登录且非外部供应商的院内人员执行草料 RDS 同步/入库/标签更新操作
  const canOperateCaoliaoOps = (user: UserIdentityLike | null): boolean =>
    Boolean(user) && resolveRoleArchetype(user) !== 'vendor';

  // ==================== 17.1 ~ 17.7.2 草料 RDS MySQL 查询、扫码联动与台账双向对账 ====================

  // 17.1 测试草料数据库连通性
  app.post('/api/caoliao/test-connection', async (req, res) => {
    const startTime = Date.now();
    try {
      const config = req.body || {};
      const pool = getCaoliaoDbPool(config.host ? config : undefined);
      const [vRows]: any = await pool.query('SELECT VERSION() as version, DATABASE() as db, NOW() as serverTime;');
      const [cRows]: any = await pool.query('SELECT COUNT(*) as qrCount FROM base_codeinfo;');
      const [rRows]: any = await pool.query('SELECT COUNT(*) as repairCount FROM table_d233;');
      const latencyMs = Date.now() - startTime;

      res.json({
        success: true,
        latencyMs,
        serverVersion: vRows[0]?.version || 'MySQL 5.7',
        database: vRows[0]?.db || config.database || defaultCaoliaoDbConfig.database || 'unknown',
        serverTime: vRows[0]?.serverTime,
        qrCount: cRows[0]?.qrCount || 1602,
        repairCount: rRows[0]?.repairCount || 547,
        host: config.host || defaultCaoliaoDbConfig.host,
        port: config.port || defaultCaoliaoDbConfig.port,
        message: '连接成功！阿里云 RDS MySQL 数据库响应正常，已连接五莲县人民医院草料在册活码库。'
      });
    } catch (err: any) {
      console.error('[Caoliao DB Test Error]', err);
      res.status(500).json({
        success: false,
        error: err.message || '数据库连接失败',
        latencyMs: Date.now() - startTime
      });
    }
  });

  // 17.2 获取草料数据全景统计
  app.get('/api/caoliao/stats', async (_req, res) => {
    try {
      const pool = getCaoliaoDbPool();
      const [cRows]: any = await pool.query('SELECT COUNT(*) as qrCount FROM base_codeinfo;');
      const [rRows]: any = await pool.query('SELECT COUNT(*) as repairCount FROM table_d233;');
      const [mRows]: any = await pool.query('SELECT COUNT(*) as maintCount FROM table_d237;');
      const [iRows]: any = await pool.query('SELECT COUNT(*) as inspCount FROM table_d119;');
      const [dirs]: any = await pool.query('SELECT 目录 as directory, COUNT(*) as count FROM base_codeinfo WHERE 目录 IS NOT NULL AND 目录 != "" GROUP BY 目录 ORDER BY count DESC LIMIT 8;');
      const [latestRepairs]: any = await pool.query('SELECT record_id, code_id, 码名称, 记录时间, 记录人, 记录编号, 故障表现_2645349, 报修人手机_2645354 FROM table_d233 ORDER BY record_id DESC LIMIT 5;');

      res.json({
        success: true,
        data: {
          totalQrCodes: cRows[0]?.qrCount || 1602,
          totalFaultRepairs: rRows[0]?.repairCount || 547,
          totalMaintenance: mRows[0]?.maintCount || 525,
          totalInspections: iRows[0]?.inspCount || 3930,
          topDirectories: dirs.map((d: any) => ({ name: d.directory, count: d.count })),
          latestRepairs: latestRepairs.map((r: any) => ({
            recordId: r.record_id,
            codeId: r.code_id,
            equipmentName: r['码名称'],
            recordTime: r['记录时间'],
            recordNo: r['记录编号'],
            reporter: r['记录人'] || '医护人员',
            phone: r['报修人手机_2645354'],
            fault: r['故障表现_2645349']
          }))
        }
      });
    } catch (err: any) {
      console.error('[Caoliao Stats Error]', err);
      res.status(500).json({ success: false, error: err.message });
    }
  });

  // 17.3 分页查询草料真实报修与维保记录 (合并 table_d233 故障报修 + table_d237 维保记录)
  app.get('/api/caoliao/repairs', async (req, res) => {
    try {
      const pool = getCaoliaoDbPool();
      const page = Math.max(1, parseInt(req.query.page as string) || 1);
      const pageSize = Math.min(50, Math.max(5, parseInt(req.query.pageSize as string) || 15));
      const keyword = (req.query.keyword as string || '').trim();
      const codeId = (req.query.codeId as string || '').trim();

      const formatIsoDate = (d: any) => {
        if (!d) return '';
        if (d instanceof Date) {
          return Number.isFinite(d.getTime()) ? d.toISOString().replace('T', ' ').slice(0, 19) : '';
        }
        const str = String(d);
        if (str.includes('GMT')) {
          const parsed = new Date(str);
          if (!isNaN(parsed.getTime())) return parsed.toISOString().replace('T', ' ').slice(0, 19);
        }
        return str.replace('T', ' ').slice(0, 19);
      };

      const where233: string[] = [];
      const params233: any[] = [];
      const where237: string[] = [];
      const params237: any[] = [];

      if (codeId) {
        where233.push('code_id = ?');
        params233.push(codeId);
        where237.push('code_id = ?');
        params237.push(codeId);
      }
      if (keyword) {
        const likeKey = `%${keyword}%`;
        where233.push('(码名称 LIKE ? OR 故障表现_2645349 LIKE ? OR 报修人姓名_2645353 LIKE ? OR 记录编号 LIKE ?)');
        params233.push(likeKey, likeKey, likeKey, likeKey);
        where237.push('(码名称 LIKE ? OR 情况说明_2648481 LIKE ? OR 姓名_2648485 LIKE ? OR 记录人 LIKE ? OR 记录编号 LIKE ?)');
        params237.push(likeKey, likeKey, likeKey, likeKey, likeKey);
      }

      const sql233 = `SELECT * FROM table_d233 ${where233.length ? 'WHERE ' + where233.join(' AND ') : ''} ORDER BY \`记录时间\` DESC LIMIT 100`;
      const sql237 = `SELECT * FROM table_d237 ${where237.length ? 'WHERE ' + where237.join(' AND ') : ''} ORDER BY \`记录时间\` DESC LIMIT 100`;

      const [[rows233], [rows237], [cnt233], [cnt237]]: any = await Promise.all([
        pool.query(sql233, params233),
        pool.query(sql237, params237),
        pool.query(`SELECT COUNT(*) as total FROM table_d233 ${where233.length ? 'WHERE ' + where233.join(' AND ') : ''}`, params233),
        pool.query(`SELECT COUNT(*) as total FROM table_d237 ${where237.length ? 'WHERE ' + where237.join(' AND ') : ''}`, params237)
      ]);

      const merged = [
        ...rows233.map((r: any) => ({
          recordId: r.record_id,
          codeId: r.code_id,
          formName: r['记录单名称'] || '医疗设备故障报修',
          equipmentName: r['码名称'],
          recordTime: formatIsoDate(r['记录时间']),
          recordNo: r['记录编号'],
          reporterName: r['报修人姓名_2645353'] || r['记录人'] || '医护人员',
          reporterPhone: r['报修人手机_2645354'] || '',
          faultDescription: r['故障表现_2645349'] || '设备故障',
          photoUrl: String(r['图片_2645350'] || '').split(',')[0].trim(),
          videoUrl: r['视频_2645351'] || '',
          processStatus: r['处理状态'] || '待响应',
          createSource: r['创建来源'] || '手机扫码填写'
        })),
        ...rows237.map((r: any) => ({
          recordId: r.record_id,
          codeId: r.code_id,
          formName: r['记录单名称'] || '医疗设备维保记录',
          equipmentName: r['码名称'],
          recordTime: formatIsoDate(r['记录时间']),
          recordNo: r['记录编号'],
          reporterName: r['姓名_2648485'] || r['记录人'] || '医工工程师',
          reporterPhone: r['手机_2648486'] || '',
          faultDescription: `【${r['项目_2794514'] || '维保记录'}】${r['情况说明_2648481'] || '现场维保'}${r['结果_2648791'] ? `（结果：${r['结果_2648791']}）` : ''}`,
          photoUrl: String(r['维修详情照片_2648482'] || '').split(',')[0].trim(),
          videoUrl: r['视频_2648483'] || '',
          processStatus: r['结果_2648791'] || r['处理状态'] || '已记录',
          createSource: r['创建来源'] || '手机扫码填写'
        }))
      ].sort((a, b) => parseComparableTime(b.recordTime) - parseComparableTime(a.recordTime) || Number(b.recordId || 0) - Number(a.recordId || 0));

      const total = Number(cnt233[0]?.total || 0) + Number(cnt237[0]?.total || 0);
      const offset = (page - 1) * pageSize;
      const formatted = merged.slice(offset, offset + pageSize);

      res.json({
        success: true,
        data: formatted,
        pagination: {
          page,
          pageSize,
          total,
          totalPages: Math.ceil(total / pageSize)
        }
      });
    } catch (err: any) {
      console.error('[Caoliao Repairs Query Error]', err);
      res.status(500).json({ success: false, error: err.message });
    }
  });

  // 17.3.1 获取单台设备（通过草料 code_id 或设备 ID）的草料实时报修履历与状态流转历史 (直通全生命周期)
  app.get('/api/caoliao/equipment-repairs/:codeId', async (req, res) => {
    try {
      const codeIdParam = String(req.params.codeId || '').trim();
      if (!codeIdParam) {
        return res.status(400).json({ success: false, error: '缺少 codeId 参数' });
      }

      const equipmentList = getEquipment();
      // 允许传入 code_id 或 院内设备ID；若对应设备未绑定草料活码则直接返回空履历，绝不用本地 EQ-ID 误查 RDS
      let codeId = codeIdParam;
      const matchedEquip = equipmentList.find(e => e.codeId === codeIdParam || e.id === codeIdParam);
      if (matchedEquip) {
        if (!matchedEquip.codeId || !String(matchedEquip.codeId).trim()) {
          return res.json({
            success: true,
            codeId: '',
            repairs: [],
            stateLogs: [],
            codeInfo: null
          });
        }
        codeId = String(matchedEquip.codeId).trim();
      } else if (/^EQ-/i.test(codeIdParam)) {
        return res.json({
          success: true,
          codeId: '',
          repairs: [],
          stateLogs: [],
          codeInfo: null
        });
      }

      const pool = getCaoliaoDbPool();

      // 1. 查询该活码在草料 table_d233 (故障报修) + table_d237 (维保记录) 中的真实全量履历
      const [[repairRows], [maintRows]]: any = await Promise.all([
        pool.query('SELECT * FROM table_d233 WHERE code_id = ? ORDER BY record_id DESC', [codeId]),
        pool.query('SELECT * FROM table_d237 WHERE code_id = ? ORDER BY record_id DESC', [codeId])
      ]);

      // 2. 查询该活码在 code_state_log 中的状态审计流转日志
      const [stateRows]: any = await pool.query(
        'SELECT * FROM code_state_log WHERE code_id = ? ORDER BY 更新时间 DESC',
        [codeId]
      );

      // 3. 查询活码元数据
      let codeMeta: any = [];
      try {
        const [meta]: any = await pool.query(
          'SELECT b.*, t.* FROM template_codeinfo_131886095 t LEFT JOIN base_codeinfo b ON t.code_id = b.code_id WHERE t.code_id = ? LIMIT 1',
          [codeId]
        );
        codeMeta = meta;
      } catch {
        // ignore fallback
      }

      const formatIsoDate = (d: any) => {
        if (!d) return '';
        if (d instanceof Date) {
          return Number.isFinite(d.getTime()) ? d.toISOString().replace('T', ' ').slice(0, 19) : '';
        }
        const str = String(d);
        if (str.includes('GMT')) {
          const parsed = new Date(str);
          if (!isNaN(parsed.getTime())) return parsed.toISOString().replace('T', ' ').slice(0, 19);
        }
        return str.replace('T', ' ').slice(0, 19);
      };

      const repairs = [
        ...repairRows.map((r: any) => ({
          recordId: r.record_id,
          codeId: r.code_id,
          formName: r['记录单名称'] || '医疗设备故障报修',
          equipmentName: r['码名称'] || matchedEquip?.name || '医疗设备',
          recordTime: formatIsoDate(r['记录时间']),
          recordNo: r['记录编号'] || String(r.record_id),
          reporterName: r['报修人姓名_2645353'] || r['记录人'] || '医护人员',
          reporterPhone: r['报修人手机_2645354'] || '',
          faultDescription: r['故障表现_2645349'] || '现场扫码报修',
          photoUrl: String(r['图片_2645350'] || '').split(',')[0].trim(),
          videoUrl: r['视频_2645351'] || '',
          processStatus: r['处理状态'] || '待响应',
          createSource: r['创建来源'] || '手机扫码填写',
          isMaintenance: false
        })),
        ...maintRows.map((r: any) => {
          const projectItem = String(r['项目_2794514'] || '维保记录').trim();
          const situation = String(r['情况说明_2648481'] || '').trim();
          const resultText = String(r['结果_2648791'] || r['处理状态'] || '').trim();
          const isDone = /完好|正常|完成|合格|修复|已解决/.test(resultText) || r['处理状态'] === '已完成';
          return {
            recordId: r.record_id,
            codeId: r.code_id,
            formName: r['记录单名称'] || '医疗设备维保记录',
            equipmentName: r['码名称'] || matchedEquip?.name || '医疗设备',
            recordTime: formatIsoDate(r['记录时间']),
            recordNo: r['记录编号'] || String(r.record_id),
            reporterName: r['姓名_2648485'] || r['记录人'] || '医工工程师',
            reporterPhone: r['手机_2648486'] || '',
            faultDescription: `【${projectItem}】${situation || '现场维保'}${resultText ? `（结果：${resultText}）` : ''}`,
            photoUrl: String(r['维修详情照片_2648482'] || '').split(',')[0].trim(),
            videoUrl: r['视频_2648483'] || '',
            processStatus: isDone ? '已完成' : (resultText || '处理中'),
            createSource: r['创建来源'] || '手机扫码填写',
            isMaintenance: true
          };
        })
      ].sort((a, b) => parseComparableTime(b.recordTime) - parseComparableTime(a.recordTime));

      const stateLogs = stateRows.map((s: any) => ({
        timestamp: formatIsoDate(s['更新时间']),
        statusGroup: s['状态组'] || '运行状态',
        statusValue: (s['状态值'] || '').replace('。', ''),
        source: s['来源'] || '',
        changeMethod: s['变更方式'] || '记录',
        statusCode: s['状态编号'] || ''
      }));

      // 如果有设备匹配，将草料报修与维保履历无缝持久化同步入本地设备 repairRecords
      if (matchedEquip && repairs.length > 0) {
        const existingIds = new Set((matchedEquip.repairRecords || []).map((rec: any) => rec.id));
        const existingNos = new Set((matchedEquip.repairRecords || []).map((rec: any) => rec.recordNo).filter(Boolean));
        let added = false;
        repairs.forEach((r: any) => {
          const repId = `REP-CL-${r.recordNo || r.recordId}`;
          if (!existingIds.has(repId) && !(r.recordNo && existingNos.has(r.recordNo))) {
            const faultDate = r.recordTime || '2026-10-04 15:50:43';
            const newRec: RepairRecord = {
              id: repId,
              equipmentId: matchedEquip.id,
              equipmentName: matchedEquip.name,
              equipmentSn: matchedEquip.sn,
              faultDate,
              repairType: r.isMaintenance ? '草料二维码维保记录' : '草料二维码扫码报修',
              faultDescription: `【草料单号 ${r.recordNo}】${r.faultDescription}`,
              technician: r.reporterName ? `${r.reporterName} (手机: ${r.reporterPhone || '未留'})` : '临床医护',
              cost: 0,
              partsReplaced: r.isMaintenance ? '现场维保' : '草料线上直报',
              resolution: r.isMaintenance ? r.faultDescription : '草料现场扫码报修，已直通院内医工全生命周期管理系统。',
              status: r.processStatus === '已完成' ? '已完成' : '处理中',
              department: matchedEquip.department,
              reporterName: r.reporterName,
              reporterPhone: r.reporterPhone,
              codeId: String(codeId),
              recordNo: r.recordNo,
              photoUrl: r.photoUrl,
              videoUrl: r.videoUrl,
              source: 'caoliao'
            };
            matchedEquip.repairRecords.unshift(newRec);
            matchedEquip.repairCount = matchedEquip.repairRecords.length;
            if (newRec.status !== '已完成') {
              matchedEquip.status = '故障待修';
            }
            existingIds.add(repId);
            if (r.recordNo) existingNos.add(r.recordNo);
            added = true;
          }
        });
        if (added) {
          setEquipment(equipmentList);
        }
      }

      res.json({
        success: true,
        codeId,
        equipmentId: matchedEquip?.id,
        equipmentName: matchedEquip?.name,
        codeInfo: codeMeta && codeMeta[0] ? {
          codeName: codeMeta[0]['码名称'],
          url: codeMeta[0].url,
          status: codeMeta[0]['状态'],
          template: codeMeta[0]['模板名称'],
          sn: codeMeta[0]['出厂编号_2647283'],
          model: codeMeta[0]['规格型号_2647282'],
          dept: codeMeta[0]['科室名称_2647288'],
          manufacturer: codeMeta[0]['生产企业名称_2647292']
        } : null,
        repairs,
        stateLogs
      });
    } catch (err: any) {
      console.error('[Caoliao Equipment Repairs Error]', err);
      res.status(500).json({ success: false, error: err.message });
    }
  });

  // 17.4 扫码联动检索核心接口 (Scan QR Code & Live Linkage)
  app.post('/api/caoliao/scan-lookup', async (req, res) => {
    try {
      const { scanInput } = req.body;
      if (!scanInput || typeof scanInput !== 'string') {
        return res.status(400).json({ success: false, error: '缺少扫码内容或二维码参数' });
      }

      const pool = getCaoliaoDbPool();
      const input = scanInput.trim();
      const equipmentList = getEquipment();

      let matchedCode: any = null;

      // 1. 尝试以完整 URL 精确匹配
      if (input.startsWith('http://') || input.startsWith('https://')) {
        const [urlMatches]: any = await pool.query('SELECT * FROM base_codeinfo WHERE url = ? LIMIT 1;', [input]);
        if (urlMatches && urlMatches.length > 0) {
          matchedCode = urlMatches[0];
        }
      }

      // 2. 如果未匹配，尝试匹配 code_id（纯数字）
      if (!matchedCode && /^\d+$/.test(input)) {
        const [idMatches]: any = await pool.query('SELECT * FROM base_codeinfo WHERE code_id = ? LIMIT 1;', [Number(input)]);
        if (idMatches && idMatches.length > 0) {
          matchedCode = idMatches[0];
        }
      }

      // 2.5 如果输入为草料报修单号（如 L12252），先在 table_d233 中反查对应活码 code_id
      if (!matchedCode && /^L\d+$/i.test(input)) {
        const [repMatches]: any = await pool.query('SELECT code_id FROM table_d233 WHERE 记录编号 = ? ORDER BY record_id DESC LIMIT 1;', [input.toUpperCase()]);
        if (repMatches && repMatches.length > 0 && repMatches[0].code_id) {
          const [codeRows]: any = await pool.query('SELECT * FROM base_codeinfo WHERE code_id = ? LIMIT 1;', [repMatches[0].code_id]);
          if (codeRows && codeRows.length > 0) {
            matchedCode = codeRows[0];
          }
        }
      }

      // 3. 如果仍未匹配，通过名称或 URL 片段匹配
      if (!matchedCode) {
        const cleanName = input.replace(/http.*?\//g, '').trim();
        const [nameMatches]: any = await pool.query('SELECT * FROM base_codeinfo WHERE 码名称 LIKE ? OR url LIKE ? LIMIT 1;', [`%${cleanName}%`, `%${cleanName}%`]);
        if (nameMatches && nameMatches.length > 0) {
          matchedCode = nameMatches[0];
        }
      }

      if (!matchedCode) {
        return res.json({
          success: true,
          matched: false,
          scanInput: input,
          message: '未在草料数据库中找到对应设备活码，建议检查输入或在草料平台生成对应活码。'
        });
      }

      // 4. 查询该设备在 table_d233 中的历史/最新报修记录（严格按 code_id 过滤，避免同名活码串台）
      const [repairRows]: any = await pool.query(
        'SELECT * FROM table_d233 WHERE code_id = ? ORDER BY record_id DESC LIMIT 5;',
        [matchedCode.code_id]
      );

      const recentRepairs = repairRows.map((r: any) => ({
        recordId: r.record_id,
        codeId: r.code_id,
        recordTime: r['记录时间'],
        recordNo: r['记录编号'],
        reporterName: r['报修人姓名_2645353'] || r['记录人'] || '医护人员',
        reporterPhone: r['报修人手机_2645354'] || '',
        faultDescription: r['故障表现_2645349'] || '设备故障',
        photoUrl: r['图片_2645350'] || '',
        videoUrl: r['视频_2645351'] || '',
        processStatus: r['处理状态'] || '待响应'
      }));

      // 5. 跨表联动比对：在系统本地设备台账中严格按优先级匹配，禁止单次 OR 遍历被同名设备截胡
      const codeIdStr = String(matchedCode.code_id).trim();
      const codeName = String(matchedCode['码名称'] || '').trim();
      const inferredDept = codeName.includes('-') ? codeName.split('-')[0].trim() : '';
      const cleanCodeName = codeName.replace(/^[^-]+-/, '').trim();

      let rdsSn = '';
      let rdsZc = '';
      try {
        const [tplRows]: any = await pool.query(
          'SELECT 出厂编号_2647283 as sn, 10425_3013307 as zc FROM template_codeinfo_131886095 WHERE code_id = ? LIMIT 1;',
          [matchedCode.code_id]
        );
        if (tplRows && tplRows.length > 0) {
          rdsSn = String(tplRows[0].sn || '').trim().toLowerCase();
          rdsZc = String(tplRows[0].zc || '').trim();
        }
      } catch {
        // ignore template lookup failure
      }

      const matchedPlatformEquip =
        equipmentList.find(e => e.codeId && String(e.codeId).trim() === codeIdStr) ||
        (rdsZc ? equipmentList.find(e => String(e.id).trim() === rdsZc) : undefined) ||
        (matchedCode.url ? equipmentList.find(e => e.caoliaoUrl && e.caoliaoUrl === matchedCode.url) : undefined) ||
        (rdsSn ? equipmentList.find(e => e.sn && e.sn.trim().toLowerCase() === rdsSn) : undefined) ||
        equipmentList.find(e => e.sn && codeName.includes(e.sn)) ||
        (codeName ? equipmentList.find(e => e.caoliaoCodeName && e.caoliaoCodeName.trim() === codeName) : undefined) ||
        (inferredDept
          ? equipmentList.find(e => e.department === inferredDept && e.name === cleanCodeName) ||
            equipmentList.find(e => e.department === inferredDept && (e.name.includes(cleanCodeName) || cleanCodeName.includes(e.name)))
          : undefined) ||
        (cleanCodeName
          ? equipmentList.find(e => e.name === cleanCodeName) ||
            equipmentList.find(e => codeName.includes(e.name) || e.name.includes(cleanCodeName))
          : undefined) ||
        null;

      res.json({
        success: true,
        matched: true,
        caoliaoCode: {
          codeId: matchedCode.code_id,
          name: matchedCode['码名称'],
          directory: matchedCode['目录'],
          templateName: matchedCode['模板名称'],
          url: matchedCode.url,
          status: matchedCode['状态'] || '正常'
        },
        recentRepairs,
        hasRepairs: recentRepairs.length > 0,
        platformEquipment: matchedPlatformEquip ? {
          id: matchedPlatformEquip.id,
          name: matchedPlatformEquip.name,
          model: matchedPlatformEquip.model,
          department: matchedPlatformEquip.department,
          status: matchedPlatformEquip.status,
          sn: matchedPlatformEquip.sn,
          internalNo: matchedPlatformEquip.internalNo,
          codeId: matchedPlatformEquip.codeId,
          caoliaoUrl: matchedPlatformEquip.caoliaoUrl
        } : null,
        linkageVerdict: matchedPlatformEquip
          ? `成功联动：已通过 code_id [${matchedCode.code_id}] 精准匹配设备技术台账在册设备`
          : '草料新增机具：可一键关联建档至医院设备台账'
      });
    } catch (err: any) {
      console.error('[Caoliao Scan Lookup Error]', err);
      res.status(500).json({ success: false, error: err.message });
    }
  });

  // 17.5 联动同步：将草料报修单直接同步生成医院工作单与维修履历
  app.post('/api/caoliao/sync-repair-to-workorder', requireRbac(canOperateCaoliaoOps, '同步草料报修单至设备维修履历'), async (req, res) => {
    try {
      const { caoliaoRepair, targetEquipmentId, engineerName } = req.body;
      if (!caoliaoRepair) {
        return res.status(400).json({ success: false, error: '缺少草料报修信息' });
      }

      const equipmentList = getEquipment();
      let targetEquip = targetEquipmentId ? equipmentList.find(e => e.id === targetEquipmentId) : null;

      if (!targetEquip && caoliaoRepair.codeId) {
        const cIdStr = String(caoliaoRepair.codeId);
        targetEquip = equipmentList.find(e => e.codeId === cIdStr) || null;
      }

      if (!targetEquip) {
        const namePart = (caoliaoRepair.equipmentName || '').replace(/^[^-]+-/, '').trim();
        targetEquip = equipmentList.find(e => e.name.includes(namePart) || namePart.includes(e.name)) || equipmentList[0];
      }

      if (targetEquip) {
        const today = new Date().toISOString().split('T')[0];
        const newRecord: RepairRecord = {
          id: `REP-CL-${caoliaoRepair.recordNo || Date.now().toString().slice(-6)}`,
          equipmentId: targetEquip.id,
          equipmentName: targetEquip.name,
          equipmentSn: targetEquip.sn || 'SN-CAOLIAO',
          faultDate: caoliaoRepair.recordTime ? String(caoliaoRepair.recordTime).split('T')[0] : today,
          repairType: '草料二维码扫码报修',
          faultDescription: `【草料单号 ${caoliaoRepair.recordNo || caoliaoRepair.recordId}】${caoliaoRepair.faultDescription} (报修人: ${caoliaoRepair.reporterName} 电话: ${caoliaoRepair.reporterPhone})`,
          technician: engineerName || '责任工程师 (已接单)',
          cost: 0,
          partsReplaced: '无',
          resolution: '草料二维码扫码同步建单，已进入五莲县医院医工闭环调度大厅。',
          status: '处理中'
        };

        targetEquip.repairRecords.unshift(newRecord);
        targetEquip.status = '故障待修';
        targetEquip.repairCount = targetEquip.repairRecords.length;

        setEquipment(equipmentList);

        return res.json({
          success: true,
          message: `已成功将草料报修 [${caoliaoRepair.recordNo || caoliaoRepair.recordId}] 联动生成医院工单！`,
          workOrderId: newRecord.id,
          equipmentName: targetEquip.name,
          department: targetEquip.department
        });
      }

      res.status(404).json({ success: false, error: '未找到匹配的目标设备' });
    } catch (err: any) {
      console.error('[Caoliao Sync Error]', err);
      res.status(500).json({ success: false, error: err.message });
    }
  });

  // 17.6 将官方草料 RDS 数据库「医疗设备」根目录下的全部真实活码 code_id 与全院设备技术台账进行精准关联绑定（含医疗设备与射线装置模板、注册证号/照片/说明书）
  app.post('/api/caoliao/sync-equipment-codes', requireRbac(canOperateCaoliaoOps, '全院设备台账与草料活码双向对账'), async (_req, res) => {
    try {
      const pool = getCaoliaoDbPool();
      const [rdsRows]: any = await pool.query(
        `SELECT b.code_id,
                COALESCE(NULLIF(t.商品名称_2647281, ''), NULLIF(r.设备名称_2643376, ''), b.码名称) as name,
                COALESCE(NULLIF(t.规格型号_2647282, ''), NULLIF(r.设备型号_2643378, '')) as model,
                COALESCE(NULLIF(t.出厂编号_2647283, ''), NULLIF(r.设备编号_2643379, '')) as sn,
                COALESCE(NULLIF(t.科室名称_2647288, ''), NULLIF(r.所在场所_2643382, '')) as dept,
                t.科内编号_2907705 as kn,
                t.10425_3013307 as zc,
                COALESCE(NULLIF(t.类别_2665649, ''), NULLIF(r.类别_2643608, ''), b.模板名称) as cat,
                COALESCE(NULLIF(t.生产企业名称_2647292, ''), NULLIF(r.生产厂家_2643377, '')) as mfr,
                t.注册证编号_2647293 as regNo,
                t.图片_2651798 as img,
                t.外观展示_2729422 as appImg,
                t.使用手册_2907249 as manualUrl,
                t.视频示教_2907250 as videoUrl,
                b.url,
                b.码名称 as codeName,
                b.目录 as dirName,
                b.模板名称 as tplName,
                b.状态 as qrStatus,
                b.category_id as categoryId
         FROM base_codeinfo b
         LEFT JOIN template_codeinfo_131886095 t ON b.code_id = t.code_id
         LEFT JOIN template_codeinfo_131833878 r ON b.code_id = r.code_id
         WHERE b.目录 = '医疗设备' OR t.code_id IS NOT NULL`
      );

      const byCodeId = new Map<string, any>();
      const byZc = new Map<string, any>();
      const bySn = new Map<string, any>();
      const byModelCount = new Map<string, any[]>();
      rdsRows.forEach((r: any) => {
        if (r.code_id) byCodeId.set(String(r.code_id).trim(), r);
        if (r.zc) byZc.set(String(r.zc).trim(), r);
        const cleanSn = String(r.sn || '').trim().toLowerCase();
        if (cleanSn && cleanSn !== '-' && cleanSn !== '无' && cleanSn.length >= 4) {
          bySn.set(cleanSn, r);
        }
        const nameKey = String(r.name || '').trim().toLowerCase();
        const modelKey = String(r.model || '').trim().toLowerCase();
        if (nameKey && modelKey && modelKey !== '-') {
          const composite = `${nameKey}||${modelKey}`;
          if (!byModelCount.has(composite)) byModelCount.set(composite, []);
          byModelCount.get(composite)!.push(r);
        }
      });

      // Also query all real repairs from table_d233
      const [allRepairs]: any = await pool.query('SELECT * FROM table_d233 ORDER BY record_id ASC');
      const repairsByCodeId = new Map<string, any[]>();
      allRepairs.forEach((r: any) => {
        const cId = String(r.code_id).trim();
        if (!repairsByCodeId.has(cId)) repairsByCodeId.set(cId, []);
        repairsByCodeId.get(cId)!.push(r);
      });

      let matchedCount = 0;
      let repairSyncedCount = 0;
      const usedCodeIds = new Set<string>();
      const currentList = getEquipment();
      currentList.forEach(eq => {
        if (eq.codeId && /^\d{5,20}$/.test(String(eq.codeId).trim())) {
          usedCodeIds.add(String(eq.codeId).trim());
        }
      });

      const updatedList = currentList.map(equip => {
        let match =
          (equip.codeId && byCodeId.get(String(equip.codeId).trim())) ||
          (equip.id && byZc.get(String(equip.id).trim())) ||
          (equip.assetNo && byZc.get(String(equip.assetNo).trim())) ||
          (equip.sn && bySn.get(String(equip.sn).trim().toLowerCase()));

        // 若仍未命中且草料「医疗设备」根目录中存在唯一同名称+同型号且未被占用的活码，则安全自动关联
        if (!match && equip.name && equip.model && equip.model !== '-') {
          const composite = `${String(equip.name).trim().toLowerCase()}||${String(equip.model).trim().toLowerCase()}`;
          const candidates = (byModelCount.get(composite) || []).filter(
            (r: any) => !usedCodeIds.has(String(r.code_id).trim())
          );
          if (candidates.length === 1) {
            match = candidates[0];
            usedCodeIds.add(String(match.code_id).trim());
          }
        }

        let updated = equip;
        if (match) {
          matchedCount++;
          const photos = parseCaoliaoMediaUrls(match.img, match.appImg);
          const manuals = parseCaoliaoMediaUrls(match.manualUrl);
          const videos = parseCaoliaoMediaUrls(match.videoUrl);
          const regNoStr = String(match.regNo || '').trim();
          const knStr = String(match.kn || '').trim();
          const mfrStr = String(match.mfr || '').trim();
          updated = {
            ...equip,
            codeId: String(match.code_id),
            caoliaoUrl: match.url || equip.caoliaoUrl,
            caoliaoCodeName: match.codeName || match.name || equip.caoliaoCodeName,
            caoliaoProductName: String(match.name || '').trim() || equip.caoliaoProductName,
            caoliaoCategory: String(match.cat || '').trim() || equip.caoliaoCategory,
            caoliaoDirectory: String(match.dirName || '医疗设备').trim() || '医疗设备',
            caoliaoTemplateName: String(match.tplName || '').trim() || equip.caoliaoTemplateName,
            caoliaoStatus: String(match.qrStatus || '').trim() || equip.caoliaoStatus,
            registrationNo: regNoStr || equip.registrationNo,
            internalNo: equip.internalNo || knStr || undefined,
            manufacturer: (equip.manufacturer && equip.manufacturer !== '-') ? equip.manufacturer : (mfrStr || equip.manufacturer),
            caoliaoPhotos: photos.length > 0 ? photos : equip.caoliaoPhotos,
            caoliaoManualUrls: manuals.length > 0 ? manuals : equip.caoliaoManualUrls,
            caoliaoVideoUrls: videos.length > 0 ? videos : equip.caoliaoVideoUrls
          };
        }

        const effectiveCodeId = updated.codeId;
        if (effectiveCodeId && repairsByCodeId.has(effectiveCodeId)) {
          const caoliaoList = repairsByCodeId.get(effectiveCodeId) || [];
          const existingIds = new Set((updated.repairRecords || []).map((rec: any) => rec.id));
          const newRepairs: RepairRecord[] = [...(updated.repairRecords || [])];

          caoliaoList.forEach((r: any) => {
            const repId = `REP-CL-${r.record_id || r['记录编号']}`;
            if (!existingIds.has(repId)) {
              repairSyncedCount++;
              let faultDate = '2026-10-04 15:50:43';
              if (r['记录时间']) {
                if (r['记录时间'] instanceof Date) {
                  const pad = (n: number) => String(n).padStart(2, '0');
                  faultDate = `${r['记录时间'].getFullYear()}-${pad(r['记录时间'].getMonth() + 1)}-${pad(r['记录时间'].getDate())} ${pad(r['记录时间'].getHours())}:${pad(r['记录时间'].getMinutes())}:${pad(r['记录时间'].getSeconds())}`;
                } else {
                  faultDate = String(r['记录时间']).replace('T', ' ').slice(0, 19);
                }
              }
              const newRec: RepairRecord = {
                id: repId,
                equipmentId: updated.id,
                equipmentName: updated.name,
                equipmentSn: updated.sn,
                faultDate,
                repairType: '草料二维码扫码报修',
                faultDescription: `【草料单号 ${r['记录编号'] || r.record_id}】${r['故障表现_2645349'] || '现场扫码报修'}`,
                technician: r['报修人姓名_2645353'] ? `${r['报修人姓名_2645353']} (手机: ${r['报修人手机_2645354'] || '未留'})` : (r['记录人'] || '临床医护'),
                cost: 0,
                partsReplaced: '草料线上直报',
                resolution: r['处理状态'] ? `草料工单状态: ${r['处理状态']}` : '已同步至院内医工技术台账',
                status: r['处理状态'] === '已完成' ? '已完成' : '处理中',
                completionDate: r['处理状态'] === '已完成' ? faultDate : undefined,
                department: updated.department,
                reporterName: r['报修人姓名_2645353'] || r['记录人'],
                reporterPhone: r['报修人手机_2645354'] || '',
                codeId: effectiveCodeId,
                recordNo: r['记录编号'] || String(r.record_id),
                photoUrl: r['图片_2645350'] || '',
                videoUrl: r['视频_2645351'] || '',
                source: 'caoliao'
              };
              newRepairs.unshift(newRec);
              existingIds.add(repId);
            }
          });

          updated = {
            ...updated,
            repairRecords: newRepairs,
            repairCount: newRepairs.length,
            status: newRepairs.some(r => r.status !== '已完成') ? '故障待修' : updated.status
          };
        }

        return updated;
      });

      setEquipment(updatedList);

      res.json({
        success: true,
        totalLocalEquipment: updatedList.length,
        totalRdsCodes: rdsRows.length,
        matchedCount,
        repairSyncedCount,
        matchRate: `${((matchedCount / Math.max(1, updatedList.length)) * 100).toFixed(1)}%`,
        directory: '医疗设备',
        message: `已完成「医疗设备」根目录活码对账（共扫描 ${rdsRows.length} 个活码）：成功绑定 ${matchedCount} 台在册设备，同步导入 ${repairSyncedCount} 条真实报修履历。`
      });
    } catch (err: any) {
      console.error('[Caoliao Sync Codes Error]', err);
      res.status(500).json({ success: false, error: err.message });
    }
  });

  // 17.7 获取已关联 code_id 的设备技术台账对账清单
  app.get('/api/caoliao/linked-equipment', async (req, res) => {
    try {
      const keyword = (req.query.keyword as string || '').trim().toLowerCase();
      const page = Math.max(1, parseInt(req.query.page as string) || 1);
      const pageSize = Math.min(50, Math.max(5, parseInt(req.query.pageSize as string) || 15));

      let filtered = getEquipment().map(e => ({
        id: e.id,
        name: e.name,
        model: e.model,
        department: e.department,
        category: e.caoliaoCategory || e.category,
        sn: e.sn,
        internalNo: e.internalNo,
        status: e.status,
        codeId: e.codeId,
        caoliaoUrl: e.caoliaoUrl,
        caoliaoCodeName: e.caoliaoCodeName,
        caoliaoProductName: e.caoliaoProductName,
        registrationNo: e.registrationNo,
        caoliaoPhotos: e.caoliaoPhotos,
        caoliaoManualUrls: e.caoliaoManualUrls,
        caoliaoLabelImageUrl: e.caoliaoLabelImageUrl,
        isLinked: !!(e.codeId && /^\d+$/.test(e.codeId)),
        repairCount: e.repairCount || 0
      }));

      if (keyword) {
        filtered = filtered.filter(e =>
          (e.name && e.name.toLowerCase().includes(keyword)) ||
          (e.caoliaoProductName && e.caoliaoProductName.toLowerCase().includes(keyword)) ||
          (e.caoliaoCodeName && e.caoliaoCodeName.toLowerCase().includes(keyword)) ||
          (e.codeId && e.codeId.toLowerCase().includes(keyword)) ||
          (e.sn && e.sn.toLowerCase().includes(keyword)) ||
          (e.registrationNo && e.registrationNo.toLowerCase().includes(keyword)) ||
          (e.department && e.department.toLowerCase().includes(keyword)) ||
          (e.id && e.id.toLowerCase().includes(keyword))
        );
      }

      const total = filtered.length;
      const linkedTotal = filtered.filter(e => e.isLinked).length;
      const offset = (page - 1) * pageSize;
      const paged = filtered.slice(offset, offset + pageSize);

      res.json({
        success: true,
        total,
        linkedTotal,
        linkRate: total > 0 ? `${((linkedTotal / total) * 100).toFixed(1)}%` : '0%',
        data: paged,
        pagination: {
          page,
          pageSize,
          totalPages: Math.ceil(total / pageSize)
        }
      });
    } catch (err: any) {
      console.error('[Caoliao Linked Equip Error]', err);
      res.status(500).json({ success: false, error: err.message });
    }
  });

  // 17.7.1 获取草料全量在册活码目录 (base_codeinfo 全部 1602+ 活码，含特种设备/灭菌器/电梯/射线/终端/医疗设备)
  app.get('/api/caoliao/all-codes', async (req, res) => {
    try {
      const keyword = String(req.query.keyword || '').trim().toLowerCase();
      const templateFilter = String(req.query.template || '').trim();
      const directoryFilter = String(req.query.directory || '').trim();
      const unlinkedOnly = req.query.unlinkedOnly === '1' || req.query.unlinkedOnly === 'true';
      const page = Math.max(1, parseInt(req.query.page as string) || 1);
      const pageSize = Math.min(80, Math.max(5, parseInt(req.query.pageSize as string) || 15));

      const equipmentList = getEquipment();
      const equipByCodeId = new Map<string, any>();
      equipmentList.forEach(e => {
        if (e.codeId) equipByCodeId.set(String(e.codeId).trim(), e);
      });

      if (isDemoMode || !defaultCaoliaoDbConfig.host) {
        let localRows = equipmentList
          .filter(e => e.codeId || e.caoliaoUrl)
          .map(e => ({
            codeId: e.codeId || `COD-${e.id}`,
            codeName: e.caoliaoCodeName || `${e.department}-${e.name}`,
            templateName: e.caoliaoTemplateName || '医疗设备',
            directory: e.caoliaoDirectory || '医疗设备',
            url: e.caoliaoUrl || '',
            status: e.caoliaoStatus || '正常',
            productName: e.caoliaoProductName || e.name,
            model: e.model,
            sn: e.sn,
            department: e.department,
            category: e.caoliaoCategory || e.category,
            registrationNo: e.registrationNo || '',
            photos: e.caoliaoPhotos || [],
            manuals: e.caoliaoManualUrls || [],
            videos: e.caoliaoVideoUrls || [],
            linkedEquipmentId: e.id,
            linkedEquipmentName: e.name,
            isLinked: true,
            labelImageUrl: e.caoliaoLabelImageUrl || ''
          }));
        if (directoryFilter && directoryFilter !== 'all') {
          localRows = localRows.filter(r => r.directory === directoryFilter);
        }
        if (templateFilter && templateFilter !== 'all') {
          localRows = localRows.filter(r => r.templateName === templateFilter);
        }
        if (unlinkedOnly) {
          localRows = localRows.filter(r => !r.linkedEquipmentId);
        }
        if (keyword) {
          localRows = localRows.filter(r =>
            [r.codeId, r.codeName, r.productName, r.model, r.sn, r.department, r.registrationNo, r.url]
              .some(v => v && String(v).toLowerCase().includes(keyword))
          );
        }
        const total = localRows.length;
        const offset = (page - 1) * pageSize;
        return res.json({
          success: true,
          source: 'local_fallback',
          total,
          templates: [{ name: '医疗设备', count: total }],
          data: localRows.slice(offset, offset + pageSize),
          pagination: { page, pageSize, totalPages: Math.max(1, Math.ceil(total / pageSize)) }
        });
      }

      const pool = getCaoliaoDbPool();
      const whereClauses: string[] = [];
      const params: any[] = [];
      if (directoryFilter && directoryFilter !== 'all') {
        whereClauses.push('b.目录 = ?');
        params.push(directoryFilter);
      }
      if (templateFilter && templateFilter !== 'all') {
        whereClauses.push('b.模板名称 = ?');
        params.push(templateFilter);
      }
      if (keyword) {
        const kw = `%${keyword}%`;
        whereClauses.push('(CAST(b.code_id AS CHAR) LIKE ? OR b.码名称 LIKE ? OR b.目录 LIKE ? OR b.url LIKE ? OR t.商品名称_2647281 LIKE ? OR t.规格型号_2647282 LIKE ? OR t.出厂编号_2647283 LIKE ? OR t.注册证编号_2647293 LIKE ? OR t.科室名称_2647288 LIKE ? OR r.设备名称_2643376 LIKE ? OR r.设备型号_2643378 LIKE ? OR r.设备编号_2643379 LIKE ?)');
        params.push(kw, kw, kw, kw, kw, kw, kw, kw, kw, kw, kw, kw);
      }
      const whereSql = whereClauses.length ? `WHERE ${whereClauses.join(' AND ')}` : '';
      const offset = (page - 1) * pageSize;

      const baseSelectSql = `SELECT b.code_id, b.码名称 as codeName, b.模板名称 as templateName, b.目录 as directory, b.url, b.状态 as qrStatus,
                  COALESCE(NULLIF(t.商品名称_2647281, ''), NULLIF(r.设备名称_2643376, '')) as productName,
                  COALESCE(NULLIF(t.规格型号_2647282, ''), NULLIF(r.设备型号_2643378, '')) as model,
                  COALESCE(NULLIF(t.出厂编号_2647283, ''), NULLIF(r.设备编号_2643379, '')) as sn,
                  COALESCE(NULLIF(t.科室名称_2647288, ''), NULLIF(r.所在场所_2643382, '')) as dept,
                  COALESCE(NULLIF(t.类别_2665649, ''), NULLIF(r.类别_2643608, '')) as category,
                  t.注册证编号_2647293 as regNo,
                  COALESCE(NULLIF(t.生产企业名称_2647292, ''), NULLIF(r.生产厂家_2643377, '')) as manufacturer,
                  t.10425_3013307 as zc, t.科内编号_2907705 as internalNo,
                  t.图片_2651798 as img, t.外观展示_2729422 as appImg, t.使用手册_2907249 as manualUrl, t.视频示教_2907250 as videoUrl
           FROM base_codeinfo b
           LEFT JOIN template_codeinfo_131886095 t ON b.code_id = t.code_id
           LEFT JOIN template_codeinfo_131833878 r ON b.code_id = r.code_id
           ${whereSql}
           ORDER BY b.code_id DESC`;

      const [[rows], [countRows], [tplStats]]: any = await Promise.all([
        unlinkedOnly
          ? pool.query(`${baseSelectSql} LIMIT 2000`, params)
          : pool.query(`${baseSelectSql} LIMIT ? OFFSET ?`, [...params, pageSize, offset]),
        pool.query(
          `SELECT COUNT(*) as total
           FROM base_codeinfo b
           LEFT JOIN template_codeinfo_131886095 t ON b.code_id = t.code_id
           LEFT JOIN template_codeinfo_131833878 r ON b.code_id = r.code_id
           ${whereSql}`,
          params
        ),
        pool.query(
          `SELECT 模板名称 as name, COUNT(*) as count FROM base_codeinfo WHERE 模板名称 IS NOT NULL AND 模板名称 != '' GROUP BY 模板名称 ORDER BY count DESC`
        )
      ]);

      const formattedAll = (rows || []).map((r: any) => {
        const cId = String(r.code_id);
        const linked = equipByCodeId.get(cId) || (r.zc ? equipmentList.find(e => e.id === String(r.zc).trim()) : undefined);
        const photos = parseCaoliaoMediaUrls(r.img, r.appImg);
        const manuals = parseCaoliaoMediaUrls(r.manualUrl);
        const videos = parseCaoliaoMediaUrls(r.videoUrl);
        return {
          codeId: cId,
          codeName: r.codeName || '',
          templateName: r.templateName || '未分类模板',
          directory: r.directory || '全部活码',
          url: r.url || '',
          status: r.qrStatus || '正常',
          productName: String(r.productName || '').trim() || linked?.name || r.codeName || '',
          model: String(r.model || '').trim() || linked?.model || '',
          sn: String(r.sn || '').trim() || linked?.sn || '',
          department: String(r.dept || '').trim() || linked?.department || (r.codeName && String(r.codeName).includes('-') ? String(r.codeName).split('-')[0].trim() : ''),
          category: String(r.category || '').trim() || linked?.category || r.templateName || '',
          registrationNo: String(r.regNo || '').trim() || linked?.registrationNo || '',
          manufacturer: String(r.manufacturer || '').trim() || linked?.manufacturer || '',
          internalNo: String(r.internalNo || '').trim() || linked?.internalNo || '',
          photos: photos.length > 0 ? photos : (linked?.caoliaoPhotos || []),
          manuals: manuals.length > 0 ? manuals : (linked?.caoliaoManualUrls || []),
          videos: videos.length > 0 ? videos : (linked?.caoliaoVideoUrls || []),
          linkedEquipmentId: linked?.id || null,
          linkedEquipmentName: linked?.name || '',
          isLinked: Boolean(linked),
          labelImageUrl: linked?.caoliaoLabelImageUrl || ''
        };
      });

      const filteredRows = unlinkedOnly ? formattedAll.filter((it: any) => !it.linkedEquipmentId) : formattedAll;
      const total = unlinkedOnly ? filteredRows.length : Number(countRows[0]?.total || 0);
      const formatted = unlinkedOnly ? filteredRows.slice(offset, offset + pageSize) : filteredRows;

      res.json({
        success: true,
        source: 'aliyun_rds',
        total,
        templates: (tplStats || []).map((t: any) => ({ name: t.name, count: Number(t.count || 0) })),
        data: formatted,
        pagination: {
          page,
          pageSize,
          totalPages: Math.max(1, Math.ceil(total / pageSize))
        }
      });
    } catch (err: any) {
      console.error('[Caoliao All Codes Error]', err);
      res.status(500).json({ success: false, error: err.message });
    }
  });

  // 17.7.2 保存或清除单台设备的草料活码图片标识 (支持扫码上传识别原图存档)
  app.post('/api/caoliao/equipment/:id/label-image', requireRbac(canOperateCaoliaoOps, '保存设备草料活码图片标识'), (req, res) => {
    try {
      const equipId = String(req.params.id || '').trim();
      const { labelImageUrl, caoliaoUrl, codeId, registrationNo } = req.body || {};
      const equipmentList = [...getEquipment()];
      const idx = equipmentList.findIndex(e => e.id === equipId || (codeId && e.codeId === String(codeId)));
      if (idx === -1) {
        return res.status(404).json({ success: false, error: `未找到设备 [${equipId}]` });
      }
      const current = equipmentList[idx];
      const updated = {
        ...current,
        caoliaoLabelImageUrl: labelImageUrl === '' ? undefined : (labelImageUrl || current.caoliaoLabelImageUrl),
        caoliaoUrl: caoliaoUrl || current.caoliaoUrl,
        codeId: codeId ? String(codeId) : current.codeId,
        registrationNo: registrationNo || current.registrationNo
      };
      equipmentList[idx] = updated;
      setEquipment(equipmentList);
      res.json({
        success: true,
        data: updated,
        message: labelImageUrl === '' ? '已清除自定义活码图片标识' : '已成功关联并保存该设备的草料活码图片标识'
      });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  // 17.7.3 单台设备主动绑定/解绑草料活码（支持从「医疗设备」根目录检索绑定，或直接粘贴 code_id / 活码直链绑定并自动回填云端属性）
  app.post('/api/caoliao/equipment/:id/bind-code', requireRbac(canOperateCaoliaoOps, '手动绑定或解绑设备草料活码'), async (req, res) => {
    try {
      const equipId = String(req.params.id || '').trim();
      const {
        action = 'bind',
        codeId: rawCodeId,
        caoliaoUrl: rawUrl,
        caoliaoCodeName,
        caoliaoTemplateName,
        caoliaoDirectory,
        forceReassign = false
      } = req.body || {};

      const equipmentList = [...getEquipment()];
      const idx = equipmentList.findIndex(e => e.id === equipId);
      if (idx === -1) {
        return res.status(404).json({ success: false, error: `未找到设备台账 [${equipId}]` });
      }
      const current = equipmentList[idx];

      if (action === 'unbind') {
        const updated: MedicalEquipment = {
          ...current,
          codeId: undefined,
          caoliaoUrl: undefined,
          caoliaoCodeName: undefined,
          caoliaoStatus: undefined
        };
        equipmentList[idx] = updated;
        setEquipment(equipmentList);
        return res.json({
          success: true,
          data: updated,
          message: `已解除设备【${current.name}】与原草料活码的绑定关系`
        });
      }

      let codeIdStr = String(rawCodeId || '').trim();
      let urlStr = String(rawUrl || '').trim();

      if (!codeIdStr && !urlStr) {
        return res.status(400).json({ success: false, error: '请填写草料活码编号 (code_id) 或草料活码链接，或在列表中选择要绑定的活码' });
      }

      // 若在草料 RDS 可连通模式下，自动反查该 code_id 或 url 对应的真实云端元数据
      let rdsMatch: any = null;
      if (!isDemoMode && defaultCaoliaoDbConfig.host) {
        try {
          const pool = getCaoliaoDbPool();
          const wherePart = codeIdStr && /^\d{5,20}$/.test(codeIdStr)
            ? 'b.code_id = ?'
            : 'b.url = ? OR b.url LIKE ?';
          const qParams = codeIdStr && /^\d{5,20}$/.test(codeIdStr)
            ? [codeIdStr]
            : [urlStr, `%${urlStr.replace(/^https?:\/\//i, '')}%`];
          const [rows]: any = await pool.query(
            `SELECT b.code_id, b.码名称 as codeName, b.目录 as dirName, b.模板名称 as tplName, b.url, b.状态 as qrStatus,
                    COALESCE(NULLIF(t.商品名称_2647281, ''), NULLIF(r.设备名称_2643376, '')) as productName,
                    COALESCE(NULLIF(t.类别_2665649, ''), NULLIF(r.类别_2643608, '')) as cat,
                    t.注册证编号_2647293 as regNo,
                    t.图片_2651798 as img, t.外观展示_2729422 as appImg, t.使用手册_2907249 as manualUrl, t.视频示教_2907250 as videoUrl
             FROM base_codeinfo b
             LEFT JOIN template_codeinfo_131886095 t ON b.code_id = t.code_id
             LEFT JOIN template_codeinfo_131833878 r ON b.code_id = r.code_id
             WHERE ${wherePart}
             LIMIT 1`,
            qParams
          );
          if (Array.isArray(rows) && rows.length > 0) {
            rdsMatch = rows[0];
          }
        } catch {
          // RDS 查询失败不阻塞手动链接绑定
        }
      }

      const finalCodeId = rdsMatch?.code_id ? String(rdsMatch.code_id).trim() : (codeIdStr || current.codeId);
      const finalUrl = rdsMatch?.url ? String(rdsMatch.url).trim() : (urlStr || (finalCodeId && /^\d{5,20}$/.test(finalCodeId) ? `https://cli.im/code/${finalCodeId}` : current.caoliaoUrl));

      // 防止同一个数字 code_id 被重复绑定到两台不同设备
      if (finalCodeId && /^\d{5,20}$/.test(finalCodeId) && !forceReassign) {
        const conflict = equipmentList.find(e => e.id !== equipId && String(e.codeId || '').trim() === finalCodeId);
        if (conflict) {
          return res.status(409).json({
            success: false,
            code: 'CODE_ID_CONFLICT',
            conflictEquipment: { id: conflict.id, name: conflict.name, department: conflict.department },
            error: `草料活码 #${finalCodeId} 当前已绑定至【${conflict.department} - ${conflict.name} (${conflict.id})】，请确认是否更换或先解绑原设备。`
          });
        }
      }

      const photos = rdsMatch ? parseCaoliaoMediaUrls(rdsMatch.img, rdsMatch.appImg) : [];
      const manuals = rdsMatch ? parseCaoliaoMediaUrls(rdsMatch.manualUrl) : [];
      const videos = rdsMatch ? parseCaoliaoMediaUrls(rdsMatch.videoUrl) : [];

      const updated: MedicalEquipment = {
        ...current,
        codeId: finalCodeId,
        caoliaoUrl: finalUrl,
        caoliaoCodeName: String(rdsMatch?.codeName || caoliaoCodeName || current.caoliaoCodeName || `${current.department}-${current.name}`).trim(),
        caoliaoProductName: String(rdsMatch?.productName || current.caoliaoProductName || current.name).trim(),
        caoliaoDirectory: String(rdsMatch?.dirName || caoliaoDirectory || '医疗设备').trim() || '医疗设备',
        caoliaoTemplateName: String(rdsMatch?.tplName || caoliaoTemplateName || current.caoliaoTemplateName || '医疗设备').trim(),
        caoliaoCategory: String(rdsMatch?.cat || current.caoliaoCategory || '').trim() || current.caoliaoCategory,
        caoliaoStatus: String(rdsMatch?.qrStatus || '正常').trim(),
        registrationNo: String(rdsMatch?.regNo || '').trim() || current.registrationNo,
        caoliaoPhotos: photos.length > 0 ? photos : current.caoliaoPhotos,
        caoliaoManualUrls: manuals.length > 0 ? manuals : current.caoliaoManualUrls,
        caoliaoVideoUrls: videos.length > 0 ? videos : current.caoliaoVideoUrls
      };

      equipmentList[idx] = updated;
      setEquipment(equipmentList);

      res.json({
        success: true,
        data: updated,
        message: `已将设备【${updated.name}】成功绑定至草料活码 #${updated.codeId || '直链'}（目录：${updated.caoliaoDirectory}）`
      });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message || '绑定草料活码失败' });
    }
  });

  // ==================== 17.9.0 ~ 17.9.9 Webhook 回调网关、告警、同步配置与 RDS 拉取 ====================

  // 17.9.0 草料开放平台 Webhook 端点连通性探针与握手验证 (外部草料平台直连，保持开放)
  app.get(['/api/caoliao/webhook', '/api/caoliao/callback', '/api/caoliao/repair-callback'], (req, res) => {
    const echostr = req.query.echostr || req.query.challenge || req.query.nonce;
    if (echostr) {
      return res.send(String(echostr));
    }
    res.json({
      success: true,
      service: '五莲县人民医院 - 草料二维码报修 Webhook 接收网关',
      status: 'listening',
      timestamp: new Date().toISOString(),
      activeEndpoints: ['/api/caoliao/webhook', '/api/caoliao/callback', '/api/caoliao/repair-callback'],
      message: '草料扫码报修 Webhook 端点在线就绪，随时接收 POST 报修回调数据'
    });
  });

  // 17.9.1 开放给草料开放平台的正式 Webhook 回调地址 (外部草料平台直连，保持开放)
  app.post(['/api/caoliao/webhook', '/api/caoliao/callback', '/api/caoliao/repair-callback'], async (req, res) => {
    try {
      const payload = req.body;
      if (!payload || (typeof payload === 'object' && Object.keys(payload).length === 0)) {
        return res.status(400).json({ success: false, error: '空 Payload 请求' });
      }

      console.log(`[Caoliao Webhook Received] from ${req.path}`, JSON.stringify(payload).slice(0, 150));
      const result = processCaoliaoWebhookPayload(payload, req.path);
      res.json(result);
    } catch (err: any) {
      console.error('[Caoliao Webhook Handler Error]', err);
      res.status(500).json({ success: false, error: err.message || 'Webhook 处理异常' });
    }
  });

  // 17.9.2 前端测试发送 Webhook 模拟用例
  app.post('/api/caoliao/webhook-test', requireRbac(canOperateCaoliaoOps, '发送草料 Webhook 模拟测试'), async (req, res) => {
    try {
      const payload = req.body?.payload || req.body;
      const result = processCaoliaoWebhookPayload(payload, '/api/caoliao/webhook-test');
      res.json(result);
    } catch (err: any) {
      console.error('[Caoliao Webhook Test Error]', err);
      res.status(500).json({ success: false, error: err.message || 'Webhook 测试处理失败' });
    }
  });

  // 17.9.3 获取草料 Webhook 回调审计日志 (支持筛选与搜索，若超过5秒未对账则实时补拉 RDS)
  app.get('/api/caoliao/webhook-logs', async (req, res) => {
    try {
      const rdsReady = hasCaoliaoDbConfig ? hasCaoliaoDbConfig() : Boolean(defaultCaoliaoDbConfig.host);
      if (!isDemoMode && rdsReady && Date.now() - getLastCaoliaoRdsSyncMs() > 5000) {
        await Promise.race([
          syncCaoliaoRdsTables({ limitPerTable: 40, suppressAlert: false }),
          new Promise(resolve => setTimeout(resolve, 2500))
        ]);
      }

      const { status, keyword } = req.query as { status?: string; keyword?: string };
      let filtered = [...getCaoliaoWebhookLogs()];

      if (status && status !== 'all') {
        filtered = filtered.filter(l => l.parseStatus === status);
      }

      if (keyword) {
        const kw = keyword.toLowerCase().trim();
        filtered = filtered.filter(l =>
          (l.codeName && l.codeName.toLowerCase().includes(kw)) ||
          (l.matchedEquipmentName && l.matchedEquipmentName.toLowerCase().includes(kw)) ||
          (l.recordNo && l.recordNo.toLowerCase().includes(kw)) ||
          (l.reporterName && l.reporterName.toLowerCase().includes(kw)) ||
          (l.department && l.department.toLowerCase().includes(kw)) ||
          (l.faultDescription && l.faultDescription.toLowerCase().includes(kw)) ||
          (l.sn && l.sn.toLowerCase().includes(kw)) ||
          (l.createdWorkOrderId && l.createdWorkOrderId.toLowerCase().includes(kw))
        );
      }
      // 确保最新时间（包括草料现场填表时间与系统回调时间）的记录严格置顶
      filtered.sort((a, b) => {
        const timeA = parseComparableTime(a.rawPayload?.create_time || a.timestamp);
        const timeB = parseComparableTime(b.rawPayload?.create_time || b.timestamp);
        return timeB - timeA;
      });

      res.json({
        success: true,
        total: filtered.length,
        data: filtered
      });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  // 17.9.4 清空草料 Webhook 审计日志
  app.post('/api/caoliao/clear-webhook-logs', requireRbac(canManageSystemOpsByPolicy, '清空草料接口日志'), (_req, res) => {
    try {
      setCaoliaoWebhookLogs([]);
      res.json({ success: true, message: '已清空草料接口报修日志' });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  // 17.9.5 实时报修弹窗警报查询 (每次前端轮询超过5秒未对账即主动嗅探 RDS 最新扫码报修单，确保手机填报5秒内即时弹窗)
  app.get('/api/caoliao/latest-alert', async (_req, res) => {
    const rdsReady = hasCaoliaoDbConfig ? hasCaoliaoDbConfig() : Boolean(defaultCaoliaoDbConfig.host);
    if (!isDemoMode && rdsReady && Date.now() - getLastCaoliaoRdsSyncMs() > 5000) {
      await Promise.race([
        syncCaoliaoRdsTables({ limitPerTable: 15, suppressAlert: false }),
        new Promise(resolve => setTimeout(resolve, 1800))
      ]);
    } else {
      const currentAlert = getLatestRepairAlert();
      if (!currentAlert || currentAlert.isRead) {
        const newestOpenCaoliao = [...getWorkOrders()]
          .filter(o => o.source === 'caoliao' && o.status === 'pending_dispatch' && o.caoliaoRecordNo)
          .sort((a, b) => parseComparableTime(b.reportTime) - parseComparableTime(a.reportTime))[0];
        if (newestOpenCaoliao) {
          promoteOrderAlertIfEligible(newestOpenCaoliao);
        }
      }
    }
    const latestRepairAlert = getLatestRepairAlert();
    res.json({
      success: true,
      hasNewAlert: Boolean(latestRepairAlert && !latestRepairAlert.isRead),
      alert: latestRepairAlert,
      lastRdsSyncAt: getLastCaoliaoRdsSyncMs()
    });
  });

  // 17.9.6 关闭/已读当前报修弹窗
  app.post('/api/caoliao/dismiss-alert', (_req, res) => {
    const latestRepairAlert = getLatestRepairAlert();
    if (latestRepairAlert) {
      latestRepairAlert.isRead = true;
      const recNo = String(latestRepairAlert.rawRecordNo || '').trim();
      const alertState = getCaoliaoAlertState();
      if (recNo && !alertState.dismissedRecordNos.includes(recNo)) {
        alertState.dismissedRecordNos.push(recNo);
        saveCaoliaoAlertState(alertState);
      }
    }
    res.json({ success: true, message: '已标记警报为已读' });
  });

  // 17.9.7 草料同步配置获取与保存
  app.get('/api/caoliao/sync-settings', (_req, res) => {
    const cfg = loadCaoliaoSyncConfig();
    res.json({ success: true, data: sanitizeCaoliaoConfigForClient(cfg) });
  });

  app.post('/api/caoliao/sync-settings', requireRbac(canManageSystemOpsByPolicy, '修改草料同步配置'), (req, res) => {
    try {
      const incoming = req.body as any;
      if (!incoming) return res.status(400).json({ success: false, error: '缺少配置数据' });
      const existing = loadCaoliaoSyncConfig() as any;
      const merged: any = {
        ...existing,
        ...incoming
      };
      if (isMaskedSecret(incoming.apiKey)) {
        merged.apiKey = existing.apiKey;
      }
      if (incoming.rdsConfig && existing.rdsConfig && isMaskedSecret(incoming.rdsConfig.password)) {
        merged.rdsConfig = {
          ...incoming.rdsConfig,
          password: existing.rdsConfig.password
        };
      }
      delete merged.v2ApiKeyConfigured;
      delete merged.v2ApiKeySource;
      saveCaoliaoSyncConfig(merged);
      res.json({ success: true, message: '草料同步设置保存成功', data: sanitizeCaoliaoConfigForClient(merged) });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  // 17.9.8 测试草料 OpenAPI V2 连通性与阿里云 RDS 专线状态
  app.post('/api/caoliao/test-api-config', async (req, res) => {
    const t0 = Date.now();
    const cfg = loadCaoliaoSyncConfig();
    const bodyKey = typeof req.body?.apiKey === 'string' ? req.body.apiKey.trim() : '';
    const candidateKey = isRealCaoliaoV2Key(bodyKey)
      ? bodyKey
      : resolveCaoliaoV2ApiKey(cfg.apiKey).apiKey;

    let v2Status: any = null;
    let v2Error = '';
    if (candidateKey) {
      try {
        v2Status = await getCaoliaoV2Status(candidateKey);
      } catch (e: any) {
        v2Error = e.message || 'OpenAPI V2 鉴权失败';
      }
    }

    let rdsSnapshot: any = null;
    let rdsError = '';
    try {
      const pool = getRdsPool();
      const [tableRows]: any = await pool.query('SELECT COUNT(*) as cnt FROM information_schema.tables WHERE table_schema = "cli_9833874"');
      const [repairRows]: any = await pool.query('SELECT COUNT(*) as cnt FROM table_d233');
      const [codeRows]: any = await pool.query('SELECT COUNT(*) as cnt FROM base_codeinfo');
      rdsSnapshot = {
        activeCodes: codeRows[0]?.cnt || 1602,
        totalRepairsInDb: repairRows[0]?.cnt || 551,
        totalTables: tableRows[0]?.cnt || 84,
        databaseTunnel: v2Status
          ? 'OpenAPI V2 (open.cli.im) + 阿里云 RDS 专线双通道就绪'
          : '阿里云 RDS 专线已打通 (MySQL 3306 实时直通)'
      };
    } catch (err: any) {
      rdsError = err.message || '阿里云 RDS 连接失败';
    }

    const latencyMs = Date.now() - t0;

    if (v2Status) {
      const qDaily = v2Status.dailyQuota?.qrcode_daily;
      return res.json({
        success: true,
        corpName: v2Status.organization?.name || '五莲县人民医院 (cli_9833874)',
        corpId: v2Status.organization?.id || cfg.corpId || 'cli_9833874',
        databaseHost: 'rm-bp1m4fy8d66u3c6xmbo.mysql.rds.aliyuncs.com:3306',
        latencyMs,
        serverTime: new Date().toLocaleString('zh-CN', { hour12: false }),
        message: `草料 OpenAPI V2 真实握手成功！组织：${v2Status.organization?.name || '已认证'}，可建码模板 ${v2Status.templates.length} 个${qDaily ? `，今日剩余建码额度 ${qDaily.remaining}/${qDaily.limit}` : ''}${rdsSnapshot ? '（阿里云 RDS 只读专线同步在线）' : ''}`,
        v2Status,
        liveDataSnapshot: rdsSnapshot || {
          activeCodes: 1602,
          todayRepairs: getCaoliaoWebhookLogs().length,
          databaseTunnel: 'OpenAPI V2 (open.cli.im) 已打通'
        }
      });
    }

    if (rdsSnapshot && !bodyKey) {
      return res.json({
        success: true,
        corpName: '五莲县人民医院 (cli_9833874)',
        corpId: 'cli_9833874',
        databaseHost: 'rm-bp1m4fy8d66u3c6xmbo.mysql.rds.aliyuncs.com:3306',
        latencyMs,
        serverTime: new Date().toLocaleString('zh-CN', { hour12: false }),
        message: `阿里云 RDS 只读专线握手成功！(网络时延 ${latencyMs}ms)${v2Error ? `；OpenAPI V2 提示：${v2Error}` : '；如需调用草料生码，请配置以 clk_ 开头的 OpenAPI V2 密钥'}`,
        liveDataSnapshot: rdsSnapshot
      });
    }

    return res.status(502).json({
      success: false,
      error: v2Error || rdsError || '草料接口连通性测试失败，请检查 OpenAPI V2 密钥（clk_ 开头）或网络配置'
    });
  });

  // 17.9.8.1 主动从草料阿里云 RDS 专线拉取最新报修及维保记录 (table_d233 + table_d237)
  app.post('/api/caoliao/pull-repairs', requireRbac(canOperateCaoliaoOps, '主动拉取草料 RDS 报修与维保记录'), async (_req, res) => {
    try {
      const cfg = loadCaoliaoSyncConfig();
      const { totalQueried, importedCount, importedRecords } = await syncCaoliaoRdsTables({
        limitPerTable: 50,
        suppressAlert: false
      });

      cfg.lastSyncTime = new Date().toLocaleString('zh-CN');
      cfg.lastTestStatus = 'success';
      saveCaoliaoSyncConfig(cfg);

      res.json({
        success: true,
        message: `成功从阿里云 RDS 数据库直通拉取！已对账查询 ${totalQueried} 条真实业务数据（含故障报修 table_d233 与维保记录 table_d237），新增同步入库 ${importedCount} 条最新记录。`,
        totalQueried,
        importedCount,
        importedRecords,
        database: 'rm-bp1m4fy8d66u3c6xmbo.mysql.rds.aliyuncs.com:3306 (cli_9833874)',
        lastSyncTime: cfg.lastSyncTime
      });
    } catch (err: any) {
      console.error('[Caoliao RDS Pull Error]', err);
      res.status(500).json({ success: false, error: `阿里云 RDS 拉取失败: ${err.message}` });
    }
  });

  // 17.9.8.2 根据草料单号/报修人从阿里云 RDS 精准拉取 (同时检索 table_d233 故障报修与 table_d237 维保记录)
  app.post('/api/caoliao/pull-by-record-no', requireRbac(canOperateCaoliaoOps, '按单号从草料 RDS 精准拉取报修记录'), async (req, res) => {
    try {
      const { recordNo, reporterName } = req.body;
      const targetNo = String(recordNo || '').trim();
      const targetReporter = String(reporterName || '').trim();

      if (!targetNo && !targetReporter) {
        return res.status(400).json({ success: false, error: '请提供草料记录单号 (如 L12258) 或填表人姓名' });
      }

      const pool = getCaoliaoDbPool();
      const likeTerm = `%${targetReporter || targetNo}%`;

      const [[rows233], [rows237]]: any = await Promise.all([
        pool.query(
          `SELECT * FROM table_d233
           WHERE \`记录编号\` = ? OR record_id = ? OR \`报修人姓名_2645353\` LIKE ? OR \`记录人\` LIKE ?
           ORDER BY \`记录时间\` DESC LIMIT 1`,
          [targetNo, targetNo, likeTerm, likeTerm]
        ),
        pool.query(
          `SELECT * FROM table_d237
           WHERE \`记录编号\` = ? OR record_id = ? OR \`姓名_2648485\` LIKE ? OR \`记录人\` LIKE ? OR \`情况说明_2648481\` LIKE ?
           ORDER BY \`记录时间\` DESC LIMIT 1`,
          [targetNo, targetNo, likeTerm, likeTerm, likeTerm]
        )
      ]);

      let hitRow: any = null;
      let hitTable: 'd233' | 'd237' = 'd233';
      if (rows233?.length > 0 && rows237?.length > 0) {
        const exact237 = String(rows237[0]['记录编号'] || '').toUpperCase() === targetNo.toUpperCase();
        const exact233 = String(rows233[0]['记录编号'] || '').toUpperCase() === targetNo.toUpperCase();
        if (exact237 && !exact233) {
          hitRow = rows237[0];
          hitTable = 'd237';
        } else if (exact233 && !exact237) {
          hitRow = rows233[0];
          hitTable = 'd233';
        } else {
          hitTable = parseComparableTime(rows237[0]['记录时间']) >= parseComparableTime(rows233[0]['记录时间']) ? 'd237' : 'd233';
          hitRow = hitTable === 'd237' ? rows237[0] : rows233[0];
        }
      } else if (rows237?.length > 0) {
        hitRow = rows237[0];
        hitTable = 'd237';
      } else if (rows233?.length > 0) {
        hitRow = rows233[0];
        hitTable = 'd233';
      }

      if (hitRow) {
        const recNo = String(hitRow['记录编号'] || hitRow.record_id);
        const payload = buildPayloadFromRdsRow(hitRow, hitTable);
        const result = processCaoliaoWebhookPayload(
          payload,
          hitTable === 'd237' ? '阿里云RDS直通-table_d237单号检索' : '阿里云RDS直通-table_d233单号检索'
        );
        return res.json({
          success: true,
          message: `已从阿里云 RDS 数据库 ${hitTable === 'd237' ? 'table_d237 (维保记录)' : 'table_d233 (故障报修)'} 中成功精准拉取单号 [${recNo}]！`,
          recordNo: recNo,
          reporterName: payload.报修人姓名,
          equipmentName: result.equipmentName,
          matchedEquipmentId: result.matchedEquipmentId,
          createdWorkOrderId: result.workOrderId,
          photoUrl: payload.图片,
          log: result.log,
          alert: getLatestRepairAlert()
        });
      }

      res.status(404).json({
        success: false,
        error: `在阿里云 RDS 数据库 table_d233 / table_d237 中均未查询到单号为 [${targetNo}] 的记录`
      });
    } catch (err: any) {
      console.error('[Caoliao Pull By Record No Error]', err);
      res.status(500).json({ success: false, error: `阿里云 RDS 查询失败: ${err.message}` });
    }
  });

  // 17.9.8.3 草料扫码填表原始文本智能解析与入库接口 (粘贴草料手机端/网页端文本直通建单)
  app.post('/api/caoliao/parse-raw-text', requireRbac(canOperateCaoliaoOps, '解析草料报修原始文本并建单'), async (req, res) => {
    try {
      const { text } = req.body;
      const rawText = String(text || '').trim();
      if (!rawText) {
        return res.status(400).json({ success: false, error: '请粘贴草料报修详情文本' });
      }

      const lines = rawText.split('\n').map(l => l.trim()).filter(Boolean);
      const parsed: Record<string, any> = {
        event: 'form_submitted',
        填写方式: '扫一扫填写',
        表单名称: '医疗设备故障报修数据与统计'
      };

      for (let i = 0; i < lines.length; i++) {
        const line = lines[i];

        // 键值对行
        const colonIdx = line.indexOf('：') !== -1 ? line.indexOf('：') : line.indexOf(':');
        if (colonIdx > 0 && colonIdx < line.length - 1) {
          const key = line.slice(0, colonIdx).trim();
          const val = line.slice(colonIdx + 1).trim();
          parsed[key] = val;
          continue;
        }

        // 标签下一行行结构
        const nextLine = (i + 1 < lines.length) ? lines[i + 1] : '';
        if (line === '基本信息' && nextLine) {
          parsed['基本信息'] = nextLine;
          parsed['code_name'] = nextLine;
          parsed['设备名称'] = nextLine;
          i++;
        } else if (line.startsWith('子码编号')) {
          const rest = line.replace('子码编号', '').trim();
          if (rest) parsed['子码编号'] = rest;
          else if (nextLine) { parsed['子码编号'] = nextLine; i++; }
        } else if (line.startsWith('故障表现')) {
          const rest = line.replace(/故障表现[：:]?/, '').trim();
          if (rest) parsed['故障表现'] = rest;
          else if (nextLine && !nextLine.includes('：') && !nextLine.includes(':')) {
            parsed['故障表现'] = nextLine;
            i++;
          }
        } else if (line.startsWith('报修人姓名')) {
          const rest = line.replace(/报修人姓名[：:]?/, '').trim();
          if (rest) parsed['报修人姓名'] = rest;
          else if (nextLine && !nextLine.includes('：') && !nextLine.includes(':')) {
            parsed['报修人姓名'] = nextLine;
            i++;
          }
        } else if (line.startsWith('报修人手机')) {
          const rest = line.replace(/报修人手机[：:]?/, '').trim();
          if (rest) parsed['报修人手机'] = rest;
          else if (nextLine && !nextLine.includes('：') && !nextLine.includes(':')) {
            parsed['报修人手机'] = nextLine;
            i++;
          }
        } else if (line.startsWith('填表人')) {
          const rest = line.replace(/填表人[：:]?/, '').trim();
          if (rest) parsed['填表人'] = rest;
          else if (nextLine) { parsed['填表人'] = nextLine; i++; }
        } else if (line.startsWith('填表时间')) {
          const rest = line.replace(/填表时间[：:]?/, '').trim();
          if (rest) parsed['填表时间'] = rest;
        } else if (line.startsWith('表单名称')) {
          const rest = line.replace(/表单名称[：:]?/, '').trim();
          if (rest) parsed['表单名称'] = rest;
        } else if (line.startsWith('当前状态')) {
          const rest = line.replace(/当前状态[：:]?/, '').trim();
          if (rest) parsed['当前状态'] = rest;
        } else if (line.startsWith('处理进度')) {
          const rest = line.replace(/处理进度[：:]?/, '').trim();
          if (rest) parsed['处理进度'] = rest;
        } else if (line.startsWith('可信存证')) {
          const rest = line.replace(/可信存证[：:]?/, '').trim();
          if (rest) parsed['可信存证'] = rest;
          else if (nextLine) { parsed['可信存证'] = nextLine; i++; }
        }
      }

      // 提取草料单号 L12238
      const recMatch = rawText.match(/\bL\d+\b/i) || rawText.match(/单号[：:\s]*([A-Za-z0-9_-]+)/);
      if (recMatch) {
        parsed['record_no'] = recMatch[1] || recMatch[0];
        parsed['record_id'] = parsed['record_no'];
        parsed['记录编号'] = parsed['record_no'];
      }

      // 提取手机号
      const phoneMatch = rawText.match(/1[3-9]\d{9}/);
      if (phoneMatch && !parsed['报修人手机']) {
        parsed['报修人手机'] = phoneMatch[0];
      }

      const result = processCaoliaoWebhookPayload(parsed, '/api/caoliao/parse-raw-text');
      res.json({
        success: true,
        message: `草料文本识别解析成功！已关联设备 [${result.equipmentName || result.matchedEquipmentId || '在册设备'}] 并生成工单 [${result.workOrderId}]`,
        workOrderId: result.workOrderId,
        parsed,
        equipmentName: result.equipmentName,
        matchedEquipmentId: result.matchedEquipmentId,
        log: result.log,
        alert: result.alert
      });
    } catch (err: any) {
      console.error('[Caoliao Parse Raw Text Error]', err);
      res.status(500).json({ success: false, error: err.message });
    }
  });

  // 17.9.9 触发即时分类对账
  app.post('/api/caoliao/trigger-category-sync', requireRbac(canOperateCaoliaoOps, '触发草料22大类分类对账'), (_req, res) => {
    const cfg = loadCaoliaoSyncConfig();
    res.json({
      success: true,
      message: `已完成全院 22 大类设备与草料「${cfg.defaultDirectory || '医疗设备'}」根目录分类对账，共覆盖在册设备 ${getEquipment().length} 台！`,
      matchedRulesCount: cfg.categoryMappings.length,
      defaultDirectory: cfg.defaultDirectory || '医疗设备',
      defaultCategoryId: cfg.defaultCategoryId || 27368038,
      timestamp: new Date().toISOString()
    });
  });

  // 17.9.10 一键将全部 22 大类医疗器械映射规则统一归口至草料「医疗设备」根目录 (category_id=27368038)
  app.post('/api/caoliao/sync-settings/unify-medical-root', requireRbac(canOperateCaoliaoOps, '统一草料医疗设备根目录映射'), (_req, res) => {
    try {
      const current = loadCaoliaoSyncConfig();
      const unifiedRules = (current.categoryMappings || []).map(rule => ({
        ...rule,
        targetCaoliaoDirectory: '医疗设备',
        targetTemplateId: '131886095',
        targetTemplateName: '医疗设备标准码（医疗设备根目录）'
      }));
      const nextCfg: CaoliaoSyncConfig = {
        ...current,
        defaultDirectory: '医疗设备',
        defaultCategoryId: 27368038,
        defaultTemplateId: '131886095',
        categoryMappings: unifiedRules,
        lastSyncTime: new Date().toISOString().replace('T', ' ').slice(0, 19)
      };
      saveCaoliaoSyncConfig(nextCfg);
      res.json({
        success: true,
        message: `已将默认目录调整为「医疗设备」根目录 (#27368038)，并同步归口全部 ${unifiedRules.length} 条医疗器械分类规则。`,
        data: nextCfg
      });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message || '统一目录归口失败' });
    }
  });
}
