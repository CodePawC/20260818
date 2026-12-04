import express from 'express';
import fs from 'fs';
import path from 'path';
import type {
  PartnerOrganization,
  CampusMaster,
  BuildingMaster,
  LocationRoomMaster,
  DepartmentMaster,
  DutyShiftEntry,
  CyclicPmRule,
  DutyHandoverLog,
  MobileInspectionAuditRecord
} from '../src/types';
import type { SparePartItem, StockTransactionRecord } from '../src/types/sparePartsTypes';
import type { EquipmentScrapOrder } from '../src/types/scrapTypes';
import type { MonthlyFrameworkBatch } from '../src/types/vendorCollaborationTypes';
import { DEFAULT_PARTNERS } from '../src/utils/partnerData';
import {
  DEFAULT_CAMPUSES,
  DEFAULT_BUILDINGS,
  DEFAULT_ROOMS,
  DEFAULT_DEPARTMENTS
} from '../src/utils/masterData';
import {
  INITIAL_SPARE_PARTS,
  INITIAL_STOCK_TRANSACTIONS
} from '../src/utils/sparePartsData';
import { INITIAL_SCRAP_ORDERS } from '../src/utils/scrapEquipmentData';
import {
  INITIAL_FRAMEWORK_BATCHES,
  enrichBatchFinancials,
  recalculateBatchTotals
} from '../src/utils/monthlyFrameworkData';
import {
  canManageMasterDataByPolicy,
  canManageSparePartsByPolicy,
  canParticipateDispatchDiscussionByPolicy,
  canDeleteOrScrapEquipmentByPolicy,
  canApproveFinanceOrAuditByPolicy,
  canAccessTabByPolicy,
  resolveRoleArchetype,
  type UserIdentityLike
} from '../src/utils/rbacPolicy';

export interface CorePersistenceRouterDeps {
  dataDir: string;
  requireRbac: (
    checkFn: (user: UserIdentityLike | null) => boolean,
    actionLabel: string
  ) => express.RequestHandler;
}

interface DutyRosterPayload {
  shifts: DutyShiftEntry[];
  pmRules: CyclicPmRule[];
  handovers: DutyHandoverLog[];
  updatedAt?: string;
}

interface SparePartsPayload {
  parts: SparePartItem[];
  transactions: StockTransactionRecord[];
  updatedAt?: string;
}

interface MasterDataPayload {
  campuses: CampusMaster[];
  buildings: BuildingMaster[];
  rooms: LocationRoomMaster[];
  departments: DepartmentMaster[];
  updatedAt?: string;
}

const MAX_ARRAY_ITEMS = 10000;

function atomicWriteJson(filePath: string, data: unknown): void {
  const dir = path.dirname(filePath);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  const tmpPath = `${filePath}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(data, null, 2), 'utf8');
  fs.renameSync(tmpPath, filePath);
}

function readJsonSafe<T>(filePath: string, fallback: T): T {
  try {
    if (fs.existsSync(filePath)) {
      const raw = fs.readFileSync(filePath, 'utf8');
      const parsed = JSON.parse(raw);
      if (parsed !== null && parsed !== undefined) {
        return parsed as T;
      }
    }
  } catch (err) {
    console.error(`[CorePersistence] Failed reading ${path.basename(filePath)}:`, err);
  }
  return fallback;
}

function isPlainRecord(val: unknown): val is Record<string, unknown> {
  return Boolean(val && typeof val === 'object' && !Array.isArray(val));
}

function sanitizeArrayOfRecords<T>(input: unknown, maxLen = MAX_ARRAY_ITEMS): T[] | null {
  if (!Array.isArray(input) || input.length > maxLen) return null;
  const cleaned: T[] = [];
  for (const item of input) {
    if (!isPlainRecord(item)) return null;
    cleaned.push(item as unknown as T);
  }
  return cleaned;
}

export function registerCorePersistenceRoutes(
  app: express.Express,
  deps: CorePersistenceRouterDeps
) {
  const { dataDir, requireRbac } = deps;

  const PARTNERS_FILE = path.join(dataDir, 'partners_store.json');
  const DUTY_ROSTER_FILE = path.join(dataDir, 'duty_roster_store.json');
  const SPARE_PARTS_FILE = path.join(dataDir, 'spare_parts_store.json');
  const MASTER_DATA_FILE = path.join(dataDir, 'master_data_store.json');
  const SCRAP_ORDERS_FILE = path.join(dataDir, 'scrap_orders_store.json');
  const MOBILE_INSPECTIONS_FILE = path.join(dataDir, 'mobile_inspections_store.json');
  const MONTHLY_FRAMEWORK_FILE = path.join(dataDir, 'monthly_framework_batches_store.json');
  const BADGE_PRINT_CONFIG_FILE = path.join(dataDir, 'badge_print_config_store.json');

  // 1. 往来合作单位/供应商档案 (Partners)
  let partnersStore: PartnerOrganization[] = (() => {
    const loaded = readJsonSafe<PartnerOrganization[] | null>(PARTNERS_FILE, null);
    if (Array.isArray(loaded) && loaded.length > 0) return loaded;
    atomicWriteJson(PARTNERS_FILE, DEFAULT_PARTNERS);
    return DEFAULT_PARTNERS;
  })();

  // 2. 值班排班、定期维保规则与交接班日志 (Duty Roster)
  let dutyRosterStore: DutyRosterPayload = (() => {
    const loaded = readJsonSafe<DutyRosterPayload | null>(DUTY_ROSTER_FILE, null);
    if (
      loaded &&
      Array.isArray(loaded.shifts) &&
      Array.isArray(loaded.pmRules) &&
      Array.isArray(loaded.handovers)
    ) {
      return loaded;
    }
    return {
      shifts: [],
      pmRules: [],
      handovers: [],
      updatedAt: new Date().toISOString()
    };
  })();

  // 3. 备品备件库存与出入库流水 (Spare Parts)
  let sparePartsStore: SparePartsPayload = (() => {
    const loaded = readJsonSafe<SparePartsPayload | null>(SPARE_PARTS_FILE, null);
    if (loaded && Array.isArray(loaded.parts) && Array.isArray(loaded.transactions)) {
      return loaded;
    }
    const seed: SparePartsPayload = {
      parts: INITIAL_SPARE_PARTS,
      transactions: INITIAL_STOCK_TRANSACTIONS,
      updatedAt: new Date().toISOString()
    };
    atomicWriteJson(SPARE_PARTS_FILE, seed);
    return seed;
  })();

  // 4. 组织与空间主数据：院区/楼宇/房间/科室 (Master Data)
  let masterDataStore: MasterDataPayload = (() => {
    const loaded = readJsonSafe<MasterDataPayload | null>(MASTER_DATA_FILE, null);
    if (
      loaded &&
      Array.isArray(loaded.campuses) &&
      loaded.campuses.length > 0 &&
      Array.isArray(loaded.departments) &&
      loaded.departments.length > 0
    ) {
      return {
        campuses: loaded.campuses,
        buildings: Array.isArray(loaded.buildings) ? loaded.buildings : DEFAULT_BUILDINGS,
        rooms: Array.isArray(loaded.rooms) ? loaded.rooms : DEFAULT_ROOMS,
        departments: loaded.departments,
        updatedAt: loaded.updatedAt
      };
    }
    const seed: MasterDataPayload = {
      campuses: DEFAULT_CAMPUSES,
      buildings: DEFAULT_BUILDINGS,
      rooms: DEFAULT_ROOMS,
      departments: DEFAULT_DEPARTMENTS,
      updatedAt: new Date().toISOString()
    };
    atomicWriteJson(MASTER_DATA_FILE, seed);
    return seed;
  })();

  // 5. 设备报废鉴定与处置工单 (Scrap Orders)
  let scrapOrdersStore: EquipmentScrapOrder[] = (() => {
    const loaded = readJsonSafe<EquipmentScrapOrder[] | null>(SCRAP_ORDERS_FILE, null);
    if (Array.isArray(loaded) && loaded.length > 0) return loaded;
    atomicWriteJson(SCRAP_ORDERS_FILE, INITIAL_SCRAP_ORDERS);
    return INITIAL_SCRAP_ORDERS;
  })();

  // 6. 临床移动扫码巡检与在位盘点流水 (Mobile Inspections)
  let mobileInspectionsStore: MobileInspectionAuditRecord[] = (() => {
    const loaded = readJsonSafe<MobileInspectionAuditRecord[] | null>(MOBILE_INSPECTIONS_FILE, null);
    if (Array.isArray(loaded)) return loaded;
    return [];
  })();

  // 7. 月度框架零星维保结算批次 (Monthly Framework Batches)
  let monthlyFrameworkBatchesStore: MonthlyFrameworkBatch[] = (() => {
    const loaded = readJsonSafe<MonthlyFrameworkBatch[] | null>(MONTHLY_FRAMEWORK_FILE, null);
    if (Array.isArray(loaded) && loaded.length > 0) {
      return loaded.map(b => enrichBatchFinancials(recalculateBatchTotals(b)));
    }
    const seed = INITIAL_FRAMEWORK_BATCHES.map(b => enrichBatchFinancials(recalculateBatchTotals(b)));
    atomicWriteJson(MONTHLY_FRAMEWORK_FILE, seed);
    return seed;
  })();

  // 8. 标识牌永久打印模板与自定义纸张规格 (Badge Print Templates & Custom Paper Specs)
  interface BadgePrintConfigPayload {
    savedTemplates: Record<string, unknown>[];
    customPaperPresets: Record<string, unknown>[];
    activeTemplateBySize: Record<string, string>;
    updatedAt?: string;
  }

  let badgePrintConfigStore: BadgePrintConfigPayload = (() => {
    const loaded = readJsonSafe<BadgePrintConfigPayload | null>(BADGE_PRINT_CONFIG_FILE, null);
    if (
      loaded &&
      Array.isArray(loaded.savedTemplates) &&
      Array.isArray(loaded.customPaperPresets)
    ) {
      return {
        savedTemplates: loaded.savedTemplates,
        customPaperPresets: loaded.customPaperPresets,
        activeTemplateBySize: isPlainRecord(loaded.activeTemplateBySize)
          ? (loaded.activeTemplateBySize as Record<string, string>)
          : {},
        updatedAt: loaded.updatedAt
      };
    }
    return {
      savedTemplates: [],
      customPaperPresets: [],
      activeTemplateBySize: {},
      updatedAt: new Date().toISOString()
    };
  })();

  // ==================== /api/partners ====================
  app.get('/api/partners', (_req, res) => {
    res.json({ success: true, data: partnersStore });
  });

  app.put(
    '/api/partners',
    requireRbac(canManageMasterDataByPolicy, '更新往来合作单位档案'),
    (req, res) => {
      const cleaned = sanitizeArrayOfRecords<PartnerOrganization>(req.body, 5000);
      if (!cleaned) {
        return res.status(400).json({ success: false, error: '合作单位数据格式无效' });
      }
      partnersStore = cleaned;
      atomicWriteJson(PARTNERS_FILE, partnersStore);
      res.json({ success: true, count: partnersStore.length, data: partnersStore });
    }
  );

  app.post(
    '/api/partners',
    requireRbac(canManageMasterDataByPolicy, '新增或保存合作单位档案'),
    (req, res) => {
      if (!isPlainRecord(req.body) || typeof req.body.name !== 'string' || !req.body.name.trim()) {
        return res.status(400).json({ success: false, error: '单位名称不能为空' });
      }
      const partner = req.body as unknown as PartnerOrganization;
      const partnerId = partner.id && String(partner.id).trim() ? String(partner.id).trim() : `PARTNER-${Date.now()}`;
      const normalized: PartnerOrganization = { ...partner, id: partnerId };
      const idx = partnersStore.findIndex(p => p.id === partnerId);
      if (idx >= 0) {
        partnersStore[idx] = normalized;
      } else {
        partnersStore.unshift(normalized);
      }
      atomicWriteJson(PARTNERS_FILE, partnersStore);
      res.json({ success: true, data: normalized });
    }
  );

  app.delete(
    '/api/partners/:id',
    requireRbac(canManageMasterDataByPolicy, '删除往来合作单位档案'),
    (req, res) => {
      const targetId = String(req.params.id || '').trim();
      const before = partnersStore.length;
      partnersStore = partnersStore.filter(p => p.id !== targetId);
      if (partnersStore.length === before) {
        return res.status(404).json({ success: false, error: '未找到指定合作单位' });
      }
      atomicWriteJson(PARTNERS_FILE, partnersStore);
      res.json({ success: true, deletedId: targetId });
    }
  );

  // ==================== /api/duty-roster ====================
  app.get('/api/duty-roster', (_req, res) => {
    res.json({
      success: true,
      data: dutyRosterStore,
      initialized:
        dutyRosterStore.shifts.length > 0 ||
        dutyRosterStore.pmRules.length > 0 ||
        dutyRosterStore.handovers.length > 0
    });
  });

  app.put(
    '/api/duty-roster',
    requireRbac(canParticipateDispatchDiscussionByPolicy, '保存医工值班排班与交接记录'),
    (req, res) => {
      if (!isPlainRecord(req.body)) {
        return res.status(400).json({ success: false, error: '排班数据格式无效' });
      }
      const next: DutyRosterPayload = {
        shifts: dutyRosterStore.shifts,
        pmRules: dutyRosterStore.pmRules,
        handovers: dutyRosterStore.handovers,
        updatedAt: new Date().toISOString()
      };
      if (req.body.shifts !== undefined) {
        const shifts = sanitizeArrayOfRecords<DutyShiftEntry>(req.body.shifts, MAX_ARRAY_ITEMS);
        if (!shifts) return res.status(400).json({ success: false, error: '排班班次列表格式无效' });
        next.shifts = shifts;
      }
      if (req.body.pmRules !== undefined) {
        const pmRules = sanitizeArrayOfRecords<CyclicPmRule>(req.body.pmRules, 2000);
        if (!pmRules) return res.status(400).json({ success: false, error: '定期维保规则格式无效' });
        next.pmRules = pmRules;
      }
      if (req.body.handovers !== undefined) {
        const handovers = sanitizeArrayOfRecords<DutyHandoverLog>(req.body.handovers, 5000);
        if (!handovers) return res.status(400).json({ success: false, error: '交接班日志格式无效' });
        next.handovers = handovers;
      }
      dutyRosterStore = next;
      atomicWriteJson(DUTY_ROSTER_FILE, dutyRosterStore);
      res.json({ success: true, data: dutyRosterStore });
    }
  );

  // ==================== /api/spare-parts ====================
  app.get('/api/spare-parts', (_req, res) => {
    res.json({ success: true, data: sparePartsStore });
  });

  app.put(
    '/api/spare-parts',
    requireRbac(canManageSparePartsByPolicy, '更新备品备件库存与出入库记录'),
    (req, res) => {
      if (!isPlainRecord(req.body)) {
        return res.status(400).json({ success: false, error: '备件库存数据格式无效' });
      }
      const next: SparePartsPayload = {
        parts: sparePartsStore.parts,
        transactions: sparePartsStore.transactions,
        updatedAt: new Date().toISOString()
      };
      if (req.body.parts !== undefined) {
        const parts = sanitizeArrayOfRecords<SparePartItem>(req.body.parts, 5000);
        if (!parts) return res.status(400).json({ success: false, error: '备件目录格式无效' });
        next.parts = parts;
      }
      if (req.body.transactions !== undefined) {
        const txs = sanitizeArrayOfRecords<StockTransactionRecord>(req.body.transactions, MAX_ARRAY_ITEMS);
        if (!txs) return res.status(400).json({ success: false, error: '出入库流水格式无效' });
        next.transactions = txs;
      }
      sparePartsStore = next;
      atomicWriteJson(SPARE_PARTS_FILE, sparePartsStore);
      res.json({ success: true, data: sparePartsStore });
    }
  );

  // ==================== /api/master-data ====================
  app.get('/api/master-data', (_req, res) => {
    res.json({ success: true, data: masterDataStore });
  });

  app.put(
    '/api/master-data',
    requireRbac(canManageMasterDataByPolicy, '维护组织与空间主数据'),
    (req, res) => {
      if (!isPlainRecord(req.body)) {
        return res.status(400).json({ success: false, error: '主数据格式无效' });
      }
      const next: MasterDataPayload = {
        campuses: masterDataStore.campuses,
        buildings: masterDataStore.buildings,
        rooms: masterDataStore.rooms,
        departments: masterDataStore.departments,
        updatedAt: new Date().toISOString()
      };
      if (req.body.campuses !== undefined) {
        const campuses = sanitizeArrayOfRecords<CampusMaster>(req.body.campuses, 500);
        if (!campuses) return res.status(400).json({ success: false, error: '院区数据格式无效' });
        next.campuses = campuses;
      }
      if (req.body.buildings !== undefined) {
        const buildings = sanitizeArrayOfRecords<BuildingMaster>(req.body.buildings, 1000);
        if (!buildings) return res.status(400).json({ success: false, error: '楼宇数据格式无效' });
        next.buildings = buildings;
      }
      if (req.body.rooms !== undefined) {
        const rooms = sanitizeArrayOfRecords<LocationRoomMaster>(req.body.rooms, 5000);
        if (!rooms) return res.status(400).json({ success: false, error: '空间房间数据格式无效' });
        next.rooms = rooms;
      }
      if (req.body.departments !== undefined) {
        const departments = sanitizeArrayOfRecords<DepartmentMaster>(req.body.departments, 2000);
        if (!departments) return res.status(400).json({ success: false, error: '科室数据格式无效' });
        next.departments = departments;
      }
      masterDataStore = next;
      atomicWriteJson(MASTER_DATA_FILE, masterDataStore);
      res.json({ success: true, data: masterDataStore });
    }
  );

  // ==================== /api/scrap-orders ====================
  const canOperateScrapOrder = (user: UserIdentityLike | null): boolean =>
    canDeleteOrScrapEquipmentByPolicy(user) || canApproveFinanceOrAuditByPolicy(user);

  app.get('/api/scrap-orders', (_req, res) => {
    res.json({ success: true, data: scrapOrdersStore });
  });

  app.put(
    '/api/scrap-orders',
    requireRbac(canOperateScrapOrder, '更新设备报废鉴定与处置工单'),
    (req, res) => {
      const cleaned = sanitizeArrayOfRecords<EquipmentScrapOrder>(req.body, 5000);
      if (!cleaned) {
        return res.status(400).json({ success: false, error: '报废工单数据格式无效' });
      }
      scrapOrdersStore = cleaned;
      atomicWriteJson(SCRAP_ORDERS_FILE, scrapOrdersStore);
      res.json({ success: true, count: scrapOrdersStore.length, data: scrapOrdersStore });
    }
  );

  // ==================== /api/inspections ====================
  const canOperateMobileInspection = (user: UserIdentityLike | null): boolean =>
    canAccessTabByPolicy(user, 'mobile_inspection');

  app.get('/api/inspections', (_req, res) => {
    res.json({ success: true, count: mobileInspectionsStore.length, data: mobileInspectionsStore });
  });

  app.put(
    '/api/inspections',
    requireRbac(canOperateMobileInspection, '同步临床移动扫码巡检盘点记录'),
    (req, res) => {
      const cleaned = sanitizeArrayOfRecords<MobileInspectionAuditRecord>(req.body, 5000);
      if (!cleaned) {
        return res.status(400).json({ success: false, error: '巡检盘点记录数据格式无效' });
      }
      mobileInspectionsStore = cleaned;
      atomicWriteJson(MOBILE_INSPECTIONS_FILE, mobileInspectionsStore);
      res.json({ success: true, count: mobileInspectionsStore.length, data: mobileInspectionsStore });
    }
  );

  // ==================== /api/monthly-framework-batches ====================
  const canOperateMonthlyFramework = (user: UserIdentityLike | null): boolean =>
    Boolean(user) &&
    (resolveRoleArchetype(user) === 'vendor' ||
      canAccessTabByPolicy(user, 'vendor_collaboration') ||
      canAccessTabByPolicy(user, 'repairs') ||
      canApproveFinanceOrAuditByPolicy(user));

  app.get('/api/monthly-framework-batches', (_req, res) => {
    res.json({
      success: true,
      count: monthlyFrameworkBatchesStore.length,
      data: monthlyFrameworkBatchesStore
    });
  });

  app.put(
    '/api/monthly-framework-batches',
    requireRbac(canOperateMonthlyFramework, '同步月度框架零星维保结算批次'),
    (req, res) => {
      const cleaned = sanitizeArrayOfRecords<MonthlyFrameworkBatch>(req.body, 2000);
      if (!cleaned) {
        return res.status(400).json({ success: false, error: '月度框架批次数据格式无效' });
      }
      monthlyFrameworkBatchesStore = cleaned.map(batch =>
        enrichBatchFinancials(recalculateBatchTotals(batch))
      );
      atomicWriteJson(MONTHLY_FRAMEWORK_FILE, monthlyFrameworkBatchesStore);
      res.json({
        success: true,
        count: monthlyFrameworkBatchesStore.length,
        data: monthlyFrameworkBatchesStore
      });
    }
  );

  // ==================== /api/badge-print-config ====================
  app.get('/api/badge-print-config', (_req, res) => {
    res.json({
      success: true,
      data: badgePrintConfigStore
    });
  });

  app.put(
    '/api/badge-print-config',
    requireRbac((user) => Boolean(user), '保存标识牌永久打印模板与自定义纸张规格'),
    (req, res) => {
      if (!isPlainRecord(req.body)) {
        return res.status(400).json({ success: false, error: '标识牌打印配置格式无效' });
      }
      const rawTemplates = req.body.savedTemplates;
      const rawCustomPapers = req.body.customPaperPresets;
      const rawActiveMap = req.body.activeTemplateBySize;

      const cleanedTemplates =
        rawTemplates === undefined
          ? badgePrintConfigStore.savedTemplates
          : sanitizeArrayOfRecords<Record<string, unknown>>(rawTemplates, 120);
      const cleanedCustomPapers =
        rawCustomPapers === undefined
          ? badgePrintConfigStore.customPaperPresets
          : sanitizeArrayOfRecords<Record<string, unknown>>(rawCustomPapers, 60);

      if (!cleanedTemplates || !cleanedCustomPapers) {
        return res.status(400).json({ success: false, error: '模板或纸张规格数组格式无效或超出数量上限' });
      }

      // 基础字段与尺寸边界校验，防止异常畸形数据写入
      for (const p of cleanedCustomPapers) {
        const w = Number(p.widthMm);
        const h = Number(p.heightMm);
        const code = typeof p.code === 'string' ? p.code.trim() : '';
        if (!code || code.length > 60 || !Number.isFinite(w) || !Number.isFinite(h) || w < 15 || w > 200 || h < 10 || h > 200) {
          return res.status(400).json({ success: false, error: '自定义纸张规格名称或尺寸(15~200mm)无效' });
        }
      }

      for (const t of cleanedTemplates) {
        const name = typeof t.name === 'string' ? t.name.trim() : '';
        const tplObj = isPlainRecord(t.template) ? t.template : null;
        const elements = tplObj && Array.isArray(tplObj.elements) ? tplObj.elements : null;
        if (!name || name.length > 80 || !elements || elements.length > 80) {
          return res.status(400).json({ success: false, error: '永久模板名称或排版元素列表无效' });
        }
      }

      const cleanedActiveMap: Record<string, string> = {};
      if (isPlainRecord(rawActiveMap)) {
        for (const [k, v] of Object.entries(rawActiveMap)) {
          if (
            typeof k === 'string' &&
            k.length <= 64 &&
            k !== '__proto__' &&
            k !== 'constructor' &&
            k !== 'prototype' &&
            typeof v === 'string' &&
            v.length <= 128
          ) {
            cleanedActiveMap[k] = v;
          }
        }
      } else {
        Object.assign(cleanedActiveMap, badgePrintConfigStore.activeTemplateBySize);
      }

      badgePrintConfigStore = {
        savedTemplates: cleanedTemplates,
        customPaperPresets: cleanedCustomPapers,
        activeTemplateBySize: cleanedActiveMap,
        updatedAt: new Date().toISOString()
      };
      atomicWriteJson(BADGE_PRINT_CONFIG_FILE, badgePrintConfigStore);
      res.json({
        success: true,
        data: badgePrintConfigStore
      });
    }
  );

  return {
    getScrapOrders: () => scrapOrdersStore,
    upsertScrapOrder: (order: EquipmentScrapOrder) => {
      const idx = scrapOrdersStore.findIndex(o => o.id === order.id || (order.linkedApprovalId && o.linkedApprovalId === order.linkedApprovalId));
      if (idx >= 0) {
        scrapOrdersStore[idx] = { ...scrapOrdersStore[idx], ...order };
      } else {
        scrapOrdersStore = [order, ...scrapOrdersStore];
      }
      atomicWriteJson(SCRAP_ORDERS_FILE, scrapOrdersStore);
      return idx >= 0 ? scrapOrdersStore[idx] : order;
    }
  };
}
