import fs from 'fs';
import path from 'path';
import type { BusinessAuditLogEntry, BusinessAuditModule } from '../src/types/enterpriseExtensionTypes';

const MAX_AUDIT_ENTRIES = 5000;

export const AUDIT_MODULE_LABELS: Record<BusinessAuditModule, string> = {
  budget_collection: '科室年度预算收集',
  maintenance_contract: '维保服务合同',
  asset_change: '固定资产变动单',
  pm_execution: 'PM预防性维护',
  large_device_permit: '大型设备配置证',
  fixed_asset_inbound: '固定资产入库对账',
  stocktake: '年度资产盘点',
  work_order_parts: '工单备件领料',
  roi_revenue: '单机效益实绩',
  equipment_ledger: '设备资产台账',
  radiation_safety: '辐射安全管理'
};

export interface BusinessAuditEngine {
  record: (params: {
    module: BusinessAuditModule;
    action: string;
    entityType: string;
    entityId: string;
    entityName: string;
    operatorId?: string;
    operatorName?: string;
    operatorRole?: string;
    summary: string;
    beforeSnapshot?: Record<string, unknown>;
    afterSnapshot?: Record<string, unknown>;
  }) => BusinessAuditLogEntry;
  query: (opts?: {
    module?: string;
    keyword?: string;
    limit?: number;
  }) => { total: number; items: BusinessAuditLogEntry[] };
}

function atomicWriteJson(filePath: string, data: unknown) {
  const dir = path.dirname(filePath);
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  const tmp = `${filePath}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2), 'utf-8');
  fs.renameSync(tmp, filePath);
}

export function createBusinessAuditEngine(dataDir: string): BusinessAuditEngine {
  const LOG_FILE = path.join(dataDir, 'business_audit_logs.json');

  let logs: BusinessAuditLogEntry[] = (() => {
    try {
      if (fs.existsSync(LOG_FILE)) {
        const parsed = JSON.parse(fs.readFileSync(LOG_FILE, 'utf-8'));
        if (Array.isArray(parsed)) return parsed;
      }
    } catch (err) {
      console.error('[BusinessAudit] Failed to load audit log store:', err);
    }
    const now = new Date().toISOString().replace('T', ' ').slice(0, 19);
    const seed: BusinessAuditLogEntry[] = [
      {
        id: `AUD-${Date.now()}-INIT`,
        timestamp: now,
        module: 'equipment_ledger',
        moduleLabel: AUDIT_MODULE_LABELS.equipment_ledger,
        action: 'AUDIT_ENGINE_INITIALIZED',
        entityType: 'System',
        entityId: 'SYS-AUDIT-01',
        entityName: '全院业务操作审计追踪引擎',
        operatorId: 'SYSTEM',
        operatorName: '系统初始化',
        operatorRole: '系统审计',
        summary: '已开启业务级不可篡改变更审计追踪，覆盖预算、合同、资产变动、PM维护、配置证与单机效益核算'
      }
    ];
    try {
      atomicWriteJson(LOG_FILE, seed);
    } catch {}
    return seed;
  })();

  return {
    record: (params) => {
      const entry: BusinessAuditLogEntry = {
        id: `AUD-${Date.now().toString(36).toUpperCase()}-${Math.floor(Math.random() * 900 + 100)}`,
        timestamp: new Date().toISOString().replace('T', ' ').slice(0, 19),
        module: params.module,
        moduleLabel: AUDIT_MODULE_LABELS[params.module] || params.module,
        action: params.action,
        entityType: params.entityType,
        entityId: String(params.entityId || '-'),
        entityName: String(params.entityName || '-'),
        operatorId: String(params.operatorId || 'UNKNOWN'),
        operatorName: String(params.operatorName || '系统用户'),
        operatorRole: String(params.operatorRole || '业务经办'),
        summary: String(params.summary || '').slice(0, 600),
        beforeSnapshot: params.beforeSnapshot,
        afterSnapshot: params.afterSnapshot
      };
      logs = [entry, ...logs].slice(0, MAX_AUDIT_ENTRIES);
      try {
        atomicWriteJson(LOG_FILE, logs);
      } catch (err) {
        console.error('[BusinessAudit] Failed to persist log entry:', err);
      }
      return entry;
    },
    query: (opts = {}) => {
      const mod = String(opts.module || '').trim();
      const kw = String(opts.keyword || '').trim().toLowerCase();
      const limit = Math.max(1, Math.min(500, Number(opts.limit) || 150));

      const filtered = logs.filter(entry => {
        if (mod && mod !== 'all' && entry.module !== mod) return false;
        if (!kw) return true;
        return (
          entry.entityName.toLowerCase().includes(kw) ||
          entry.entityId.toLowerCase().includes(kw) ||
          entry.operatorName.toLowerCase().includes(kw) ||
          entry.summary.toLowerCase().includes(kw) ||
          entry.action.toLowerCase().includes(kw)
        );
      });

      return {
        total: filtered.length,
        items: filtered.slice(0, limit)
      };
    }
  };
}
