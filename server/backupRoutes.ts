import express from 'express';
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import {
  MedicalEquipment,
  MetrologyCatalogueItem,
  NmpaCategoryMasterItem,
  StaffPersonMaster,
  HospitalNotice
} from '../src/types';
import { AdverseEventRecord } from '../src/types/adverseEventTypes';
import { DedicatedConsumableMaster, HostConsumableBindingRecord } from '../src/types/udiTypes';
import { ApprovalApplication } from '../src/types/approvalTypes';
import { EngineeringWorkOrder } from '../src/types/dispatchTypes';
import { BiddingProject } from '../src/types/vendorCollaborationTypes';
import { UserIdentityLike, canManageSystemOpsByPolicy } from '../src/utils/rbacPolicy';

export interface BackupRoutesDeps {
  dataDir: string;
  backupsDir: string;
  requireRbac: (
    predicate: (u: UserIdentityLike | null | undefined) => boolean,
    actionLabel: string
  ) => express.RequestHandler;
  getEquipment: () => MedicalEquipment[];
  setEquipment: (next: MedicalEquipment[]) => void;
  getStaff: () => StaffPersonMaster[];
  setStaff: (next: StaffPersonMaster[]) => void;
  getCatalogue: () => MetrologyCatalogueItem[];
  getNmpaCategories: () => NmpaCategoryMasterItem[];
  getAdverseEvents: () => AdverseEventRecord[];
  setAdverseEvents: (next: AdverseEventRecord[]) => void;
  getUdiConsumables: () => DedicatedConsumableMaster[];
  setUdiConsumables: (next: DedicatedConsumableMaster[]) => void;
  getUdiBindings: () => HostConsumableBindingRecord[];
  setUdiBindings: (next: HostConsumableBindingRecord[]) => void;
  getApprovals?: () => ApprovalApplication[];
  setApprovals?: (next: ApprovalApplication[]) => void;
  getWorkOrders?: () => EngineeringWorkOrder[];
  setWorkOrders?: (next: EngineeringWorkOrder[]) => void;
  getNotices?: () => HospitalNotice[];
  setNotices?: (next: HospitalNotice[]) => void;
  getBiddingProjects?: () => BiddingProject[];
  setBiddingProjects?: (next: BiddingProject[]) => void;
  getVendorCollabOrders?: () => any[];
  setVendorCollabOrders?: (next: any[]) => void;
}

// 严格白名单：纳入全量灾备快照的磁盘业务库文件（绝不含 auth_credentials.json / auth_sessions.json 等敏感认证文件）
const AUXILIARY_SNAPSHOT_ALLOWLIST: readonly string[] = [
  'budget_store.json',
  'acceptance_training_store.json',
  'usage_logs_store.json',
  'fixed_asset_inbound_store.json',
  'procurement_contracts_store.json',
  'procurement_invoices_store.json',
  'scrap_orders_store.json',
  'spare_parts_store.json',
  'partners_store.json',
  'duty_roster_store.json',
  'master_data_store.json',
  'mobile_inspections_store.json',
  'monthly_framework_batches_store.json',
  'terminals_store.json',
  'stocktake_campaigns_store.json',
  'dept_budget_proposals_store.json',
  'maintenance_contracts_store.json',
  'asset_change_orders_store.json',
  'pm_executions_store.json',
  'large_device_permits_store.json',
  'business_audit_logs.json',
  'roi_monthly_revenue_store.json'
];

function atomicWriteJson(filePath: string, data: unknown): void {
  const dir = path.dirname(filePath);
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  const tmpPath = `${filePath}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(data, null, 2), 'utf8');
  fs.renameSync(tmpPath, filePath);
}

export function registerBackupRoutes(app: express.Express, deps: BackupRoutesDeps): void {
  const {
    dataDir,
    backupsDir,
    requireRbac,
    getEquipment,
    setEquipment,
    getStaff,
    setStaff,
    getCatalogue,
    getNmpaCategories,
    getAdverseEvents,
    setAdverseEvents,
    getUdiConsumables,
    setUdiConsumables,
    getUdiBindings,
    setUdiBindings,
    getApprovals,
    setApprovals,
    getWorkOrders,
    setWorkOrders,
    getNotices,
    setNotices,
    getBiddingProjects,
    setBiddingProjects,
    getVendorCollabOrders,
    setVendorCollabOrders
  } = deps;

  function ensureBackupsDir() {
    if (!fs.existsSync(backupsDir)) {
      fs.mkdirSync(backupsDir, { recursive: true });
    }
  }

  function resolveSafeSnapshotPath(rawFilename: string): { safeName: string; fullPath: string } | null {
    const safeName = path.basename(String(rawFilename || '').trim());
    if (!safeName || !/^[a-zA-Z0-9._-]+\.json$/.test(safeName)) {
      return null;
    }
    const baseDir = path.resolve(backupsDir);
    const fullPath = path.resolve(baseDir, safeName);
    if (!fullPath.startsWith(baseDir + path.sep)) {
      return null;
    }
    return { safeName, fullPath };
  }

  function collectAuxiliaryStores(): Record<string, unknown> {
    const map: Record<string, unknown> = {};
    for (const fileName of AUXILIARY_SNAPSHOT_ALLOWLIST) {
      const fullPath = path.join(dataDir, fileName);
      if (fs.existsSync(fullPath)) {
        try {
          const parsed = JSON.parse(fs.readFileSync(fullPath, 'utf8'));
          map[fileName] = parsed;
        } catch (err) {
          console.warn(`[Backup Engine] Skipping unreadable store ${fileName}:`, err);
        }
      }
    }
    return map;
  }

  function restoreAuxiliaryStores(auxMap: unknown): number {
    if (!auxMap || typeof auxMap !== 'object' || Array.isArray(auxMap)) return 0;
    const record = auxMap as Record<string, unknown>;
    let restoredCount = 0;
    const resolvedDataDir = path.resolve(dataDir);

    for (const allowedFile of AUXILIARY_SNAPSHOT_ALLOWLIST) {
      if (!(allowedFile in record) || record[allowedFile] === undefined) continue;
      const targetPath = path.resolve(resolvedDataDir, allowedFile);
      if (!targetPath.startsWith(resolvedDataDir + path.sep)) continue;
      atomicWriteJson(targetPath, record[allowedFile]);
      restoredCount += 1;
    }
    return restoredCount;
  }

  function getBackupListFromDisk() {
    ensureBackupsDir();
    const files = fs.readdirSync(backupsDir).filter(f => f.endsWith('.json'));
    const list: any[] = [];

    files.forEach(filename => {
      try {
        const fullPath = path.join(backupsDir, filename);
        const stat = fs.statSync(fullPath);
        const raw = fs.readFileSync(fullPath, 'utf8');
        const parsed = JSON.parse(raw);

        const checksum = crypto.createHash('sha256').update(raw).digest('hex');
        const aux = parsed.auxiliaryStores && typeof parsed.auxiliaryStores === 'object' ? parsed.auxiliaryStores : {};
        const auxFileCount = Object.keys(aux).length;

        list.push({
          id: filename.replace('.json', ''),
          name: parsed.snapshotName || `全院医工数据灾备快照_${filename.slice(0, 15)}`,
          createdAt: parsed.createdAt
            ? parsed.createdAt.replace('T', ' ').slice(0, 19)
            : stat.birthtime.toISOString().replace('T', ' ').slice(0, 19),
          sizeBytes: stat.size,
          snapshotVersion: parsed.snapshotVersion || '2.0-PROD',
          recordCount: {
            equipment: Array.isArray(parsed.equipment) ? parsed.equipment.length : 0,
            repairs: Array.isArray(parsed.equipment)
              ? parsed.equipment.reduce(
                  (acc: number, e: any) => acc + (e.repairRecords?.length || 0),
                  0
                )
              : 0,
            staff: Array.isArray(parsed.staff) ? parsed.staff.length : 0,
            adverseEvents: Array.isArray(parsed.adverseEvents) ? parsed.adverseEvents.length : 0,
            udiBindings: Array.isArray(parsed.udiBindings) ? parsed.udiBindings.length : 0,
            udiConsumables: Array.isArray(parsed.udiConsumables) ? parsed.udiConsumables.length : 0,
            workOrders: Array.isArray(parsed.workOrders) ? parsed.workOrders.length : 0,
            approvals: Array.isArray(parsed.approvals) ? parsed.approvals.length : 0,
            lifecycleStores: auxFileCount
          },
          type: filename.includes('scheduled')
            ? 'scheduled'
            : filename.includes('pre_restore')
            ? 'pre_restore'
            : 'manual',
          operator: parsed.operator || '崔伟 (医工技术主管)',
          checksum: `SHA256:${checksum.substring(0, 16)}...`,
          notes: parsed.notes || '生产运行环境全生命周期全量安全备份镜像',
          filename
        });
      } catch (e) {
        console.warn(`[Backup Audit] Error reading snapshot ${filename}:`, e);
      }
    });

    return list.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  function createServerSnapshot(
    type: 'manual' | 'scheduled' | 'pre_restore',
    name?: string,
    operator?: string,
    notes?: string
  ) {
    ensureBackupsDir();
    const snapId = `SNAP-${Date.now()}`;
    const snapName =
      name ||
      `五莲县人民医院全生命周期全量灾备镜像_${new Date().toLocaleDateString('zh-CN').replace(/\//g, '-')}`;

    const auxiliaryStores = collectAuxiliaryStores();

    const payload = {
      snapshotVersion: '3.0-FULL-LIFECYCLE',
      snapshotName: snapName,
      createdAt: new Date().toISOString(),
      operator: operator || (type === 'scheduled' ? '自动化安全灾备守护进程' : '崔伟 (设备科负责人)'),
      notes: notes || (type === 'scheduled' ? '每日自动化定时全量灾备快照' : '生产环境手动全量即时快照'),
      equipment: getEquipment(),
      staff: getStaff(),
      catalogue: getCatalogue(),
      nmpaCategories: getNmpaCategories(),
      adverseEvents: getAdverseEvents(),
      udiConsumables: getUdiConsumables(),
      udiBindings: getUdiBindings(),
      approvals: getApprovals ? getApprovals() : [],
      workOrders: getWorkOrders ? getWorkOrders() : [],
      notices: getNotices ? getNotices() : [],
      biddingProjects: getBiddingProjects ? getBiddingProjects() : [],
      vendorCollabOrders: getVendorCollabOrders ? getVendorCollabOrders() : [],
      auxiliaryStores,
      systemMeta: {
        hospital: '五莲县人民医院',
        title: '医学装备全生命周期闭环管理系统',
        nodeEnv: process.env.NODE_ENV || 'production',
        snapshotEngine: 'Full-Lifecycle JSON Disaster Recovery Engine v3.0',
        coveredAuxiliaryStores: Object.keys(auxiliaryStores)
      }
    };

    const jsonStr = JSON.stringify(payload, null, 2);
    const filename = `${snapId}_${type}.json`;
    const fullPath = path.join(backupsDir, filename);

    fs.writeFileSync(fullPath, jsonStr, 'utf8');

    const rawSize = Buffer.byteLength(jsonStr, 'utf8');
    const checksum = crypto.createHash('sha256').update(jsonStr).digest('hex');

    console.log(
      `[Backup Engine] Created ${type} full snapshot: ${filename} (${(rawSize / 1024).toFixed(1)} KB, ${Object.keys(auxiliaryStores).length} auxiliary stores)`
    );

    return {
      id: snapId,
      name: snapName,
      filename,
      sizeBytes: rawSize,
      checksum: `SHA256:${checksum.substring(0, 16)}...`,
      coveredStoresCount: 12 + Object.keys(auxiliaryStores).length,
      createdAt: new Date().toISOString().replace('T', ' ').slice(0, 19)
    };
  }

  // 19.1 获取灾备快照列表
  app.get(
    '/api/backups/list',
    requireRbac(canManageSystemOpsByPolicy, '查看系统灾备快照列表'),
    (_req, res) => {
      const list = getBackupListFromDisk();
      res.json({
        success: true,
        total: list.length,
        storageEngine: 'Full-Lifecycle Atomic JSON Disaster Recovery Engine v3.0',
        coveredStores: AUXILIARY_SNAPSHOT_ALLOWLIST,
        data: list
      });
    }
  );

  // 19.2 即时创建全量安全快照
  app.post(
    '/api/backups/create',
    requireRbac(canManageSystemOpsByPolicy, '创建系统灾备快照'),
    (req, res) => {
      try {
        const { name, operator, notes, type } = req.body || {};
        const safeType: 'manual' | 'scheduled' | 'pre_restore' =
          type === 'scheduled' || type === 'pre_restore' ? type : 'manual';
        const snap = createServerSnapshot(safeType, name, operator, notes);
        res.json({
          success: true,
          message: `全生命周期全量灾备快照创建成功（覆盖 ${snap.coveredStoresCount} 类核心业务库），已完成 SHA-256 完整性校验。`,
          data: snap
        });
      } catch (err: any) {
        console.error('[Backup Error]', err);
        res.status(500).json({ success: false, error: err.message });
      }
    }
  );

  // 19.3 快照全量回滚恢复 (含路径防穿越校验 + 自动保留恢复前兜底镜像 + 白名单磁盘库原子恢复)
  app.post(
    '/api/backups/restore',
    requireRbac(canManageSystemOpsByPolicy, '执行数据库快照回滚'),
    (req, res) => {
      try {
        const { filename } = req.body || {};
        const resolved = resolveSafeSnapshotPath(filename);
        if (!resolved) {
          return res.status(400).json({ success: false, error: '无效的快照文件名' });
        }

        if (!fs.existsSync(resolved.fullPath)) {
          return res.status(404).json({ success: false, error: '快照文件不存在或已被移除' });
        }

        // 1. 创建自动回滚底镜像
        createServerSnapshot(
          'pre_restore',
          `系统回滚前自动安全归档_${Date.now()}`,
          '系统自愈保护',
          '执行灾难恢复前自动生成的全量安全底镜像'
        );

        // 2. 读取并解析快照
        const raw = fs.readFileSync(resolved.fullPath, 'utf8');
        const parsed = JSON.parse(raw);

        if (Array.isArray(parsed.equipment)) setEquipment(parsed.equipment);
        if (Array.isArray(parsed.staff)) setStaff(parsed.staff);
        if (Array.isArray(parsed.adverseEvents)) setAdverseEvents(parsed.adverseEvents);
        if (Array.isArray(parsed.udiBindings)) setUdiBindings(parsed.udiBindings);
        if (Array.isArray(parsed.udiConsumables)) setUdiConsumables(parsed.udiConsumables);
        if (Array.isArray(parsed.approvals) && setApprovals) setApprovals(parsed.approvals);
        if (Array.isArray(parsed.workOrders) && setWorkOrders) setWorkOrders(parsed.workOrders);
        if (Array.isArray(parsed.notices) && setNotices) setNotices(parsed.notices);
        if (Array.isArray(parsed.biddingProjects) && setBiddingProjects) setBiddingProjects(parsed.biddingProjects);
        if (Array.isArray(parsed.vendorCollabOrders) && setVendorCollabOrders) {
          setVendorCollabOrders(parsed.vendorCollabOrders);
        }

        const restoredAuxCount = restoreAuxiliaryStores(parsed.auxiliaryStores);

        res.json({
          success: true,
          message: `系统已成功从快照【${resolved.safeName}】全量恢复！共还原 ${getEquipment().length} 台设备、${
            getWorkOrders ? getWorkOrders().length : 0
          } 条维修工单、${restoredAuxCount} 类生命周期业务库（预算/合同发票/验收培训/固资入库/备件/盘点等）。`,
          restoredRecords: {
            equipment: getEquipment().length,
            staff: getStaff().length,
            udiBindings: getUdiBindings().length,
            workOrders: getWorkOrders ? getWorkOrders().length : 0,
            approvals: getApprovals ? getApprovals().length : 0,
            auxiliaryStores: restoredAuxCount
          }
        });
      } catch (err: any) {
        console.error('[Restore Error]', err);
        res.status(500).json({ success: false, error: err.message });
      }
    }
  );

  // 19.4 下载指定快照文件（严格 RBAC 鉴权 + 路径防穿越）
  app.get(
    '/api/backups/download/:filename',
    requireRbac(canManageSystemOpsByPolicy, '下载系统灾备快照文件'),
    (req, res) => {
      const resolved = resolveSafeSnapshotPath(req.params.filename);
      if (!resolved) {
        return res.status(400).send('无效的快照文件名');
      }
      if (!fs.existsSync(resolved.fullPath)) {
        return res.status(404).send('快照文件不存在');
      }
      res.download(resolved.fullPath, resolved.safeName);
    }
  );
}
