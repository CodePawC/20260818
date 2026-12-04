import express from 'express';
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import {
  MedicalEquipment,
  MetrologyCatalogueItem,
  NmpaCategoryMasterItem,
  StaffPersonMaster
} from '../src/types';
import { AdverseEventRecord } from '../src/types/adverseEventTypes';
import { DedicatedConsumableMaster, HostConsumableBindingRecord } from '../src/types/udiTypes';
import { UserIdentityLike, canManageSystemOpsByPolicy } from '../src/utils/rbacPolicy';

export interface BackupRoutesDeps {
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
}

export function registerBackupRoutes(app: express.Express, deps: BackupRoutesDeps): void {
  const {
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
    setUdiBindings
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

        list.push({
          id: filename.replace('.json', ''),
          name: parsed.snapshotName || `全院医工数据灾备快照_${filename.slice(0, 15)}`,
          createdAt: parsed.createdAt
            ? parsed.createdAt.replace('T', ' ').slice(0, 19)
            : stat.birthtime.toISOString().replace('T', ' ').slice(0, 19),
          sizeBytes: stat.size,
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
            udiConsumables: Array.isArray(parsed.udiConsumables) ? parsed.udiConsumables.length : 0
          },
          type: filename.includes('scheduled')
            ? 'scheduled'
            : filename.includes('pre_restore')
            ? 'pre_restore'
            : 'manual',
          operator: parsed.operator || '崔伟 (医工技术主管)',
          checksum: `SHA256:${checksum.substring(0, 16)}...`,
          notes: parsed.notes || '生产运行环境安全备份镜像',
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
      `五莲县人民医院全院医工生产灾备镜像_${new Date().toLocaleDateString('zh-CN').replace(/\//g, '-')}`;

    const payload = {
      snapshotVersion: '2.0-PROD',
      snapshotName: snapName,
      createdAt: new Date().toISOString(),
      operator: operator || (type === 'scheduled' ? '自动化安全灾备守护进程' : '崔伟 (设备科负责人)'),
      notes: notes || (type === 'scheduled' ? '每日自动化定时安全灾备快照' : '生产环境手动即时快照'),
      equipment: getEquipment(),
      staff: getStaff(),
      catalogue: getCatalogue(),
      nmpaCategories: getNmpaCategories(),
      adverseEvents: getAdverseEvents(),
      udiConsumables: getUdiConsumables(),
      udiBindings: getUdiBindings(),
      systemMeta: {
        hospital: '五莲县人民医院',
        title: '医学装备全生命周期闭环管理系统',
        nodeEnv: process.env.NODE_ENV || 'production',
        snapshotEngine: 'Secure JSON Disaster Recovery Engine v2.0'
      }
    };

    const jsonStr = JSON.stringify(payload, null, 2);
    const filename = `${snapId}_${type}.json`;
    const fullPath = path.join(backupsDir, filename);

    fs.writeFileSync(fullPath, jsonStr, 'utf8');

    const rawSize = Buffer.byteLength(jsonStr, 'utf8');
    const checksum = crypto.createHash('sha256').update(jsonStr).digest('hex');

    console.log(
      `[Backup Engine] Created ${type} snapshot: ${filename} (${(rawSize / 1024).toFixed(1)} KB)`
    );

    return {
      id: snapId,
      name: snapName,
      filename,
      sizeBytes: rawSize,
      checksum: `SHA256:${checksum.substring(0, 16)}...`,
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
        storageEngine: 'Server JSON File-Backed Persistence with Daily Disaster Snapshot',
        data: list
      });
    }
  );

  // 19.2 即时创建安全快照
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
          message: '安全灾备快照创建成功！已完成全库 JSON 序列化并计算 SHA-256 完整性哈希。',
          data: snap
        });
      } catch (err: any) {
        console.error('[Backup Error]', err);
        res.status(500).json({ success: false, error: err.message });
      }
    }
  );

  // 19.3 快照回滚恢复 (含路径防穿越校验 + 自动保留恢复前兜底镜像)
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
          '执行灾难恢复前自动生成的安全底镜像'
        );

        // 2. 读取并解析快照
        const raw = fs.readFileSync(resolved.fullPath, 'utf8');
        const parsed = JSON.parse(raw);

        if (Array.isArray(parsed.equipment)) {
          setEquipment(parsed.equipment);
        }
        if (Array.isArray(parsed.staff)) {
          setStaff(parsed.staff);
        }
        if (Array.isArray(parsed.adverseEvents)) {
          setAdverseEvents(parsed.adverseEvents);
        }
        if (Array.isArray(parsed.udiBindings)) {
          setUdiBindings(parsed.udiBindings);
        }
        if (Array.isArray(parsed.udiConsumables)) {
          setUdiConsumables(parsed.udiConsumables);
        }

        res.json({
          success: true,
          message: `系统已成功从快照【${resolved.safeName}】全量恢复！共还原 ${getEquipment().length} 台设备、${getUdiBindings().length} 条专耗记录。`,
          restoredRecords: {
            equipment: getEquipment().length,
            staff: getStaff().length,
            udiBindings: getUdiBindings().length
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
