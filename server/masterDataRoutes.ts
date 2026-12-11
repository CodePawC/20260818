import express from 'express';
import fs from 'fs';
import {
  MedicalEquipment,
  MetrologyCatalogueItem,
  NmpaCategoryMasterItem,
  StaffPersonMaster
} from '../src/types';
import { AdverseEventRecord } from '../src/types/adverseEventTypes';
import { reclassifyEquipmentListByPolicy } from '../src/utils/metrologyCatalogueData';
import {
  UserIdentityLike,
  canManageMasterDataByPolicy,
  canManageSystemOpsByPolicy
} from '../src/utils/rbacPolicy';

export interface MasterDataRoutesDeps {
  dataDir: string;
  wallboardSettingsFile: string;
  requireRbac: (
    predicate: (u: UserIdentityLike | null | undefined) => boolean,
    actionLabel: string
  ) => express.RequestHandler;
  getEquipment: () => MedicalEquipment[];
  setEquipment: (next: MedicalEquipment[]) => void;
  getCatalogue: () => MetrologyCatalogueItem[];
  setCatalogue: (next: MetrologyCatalogueItem[]) => void;
  getNmpaCategories: () => NmpaCategoryMasterItem[];
  setNmpaCategories: (next: NmpaCategoryMasterItem[]) => void;
  getStaff: () => StaffPersonMaster[];
  setStaff: (next: StaffPersonMaster[]) => void;
  getAdverseEvents: () => AdverseEventRecord[];
  setAdverseEvents: (next: AdverseEventRecord[]) => void;
}

export function registerMasterDataRoutes(
  app: express.Express,
  deps: MasterDataRoutesDeps
): void {
  const {
    dataDir,
    wallboardSettingsFile,
    requireRbac,
    getEquipment,
    setEquipment,
    getCatalogue,
    setCatalogue,
    getNmpaCategories,
    setNmpaCategories,
    getStaff,
    setStaff,
    getAdverseEvents,
    setAdverseEvents
  } = deps;

  // ==================== 7. 计量强检目录主数据 API ====================
  app.get('/api/metrology-catalogue', (_req, res) => {
    try {
      const catalogueStore = getCatalogue();
      res.json({
        success: true,
        data: catalogueStore,
        count: catalogueStore.length
      });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  app.put(
    '/api/metrology-catalogue',
    requireRbac(canManageMasterDataByPolicy, '更新强检目录主数据'),
    (req, res) => {
      try {
        const items = req.body;
        if (!Array.isArray(items)) {
          return res.status(400).json({ success: false, error: '目录数据必须为数组' });
        }
        setCatalogue(items);
        res.json({ success: true, data: items, count: items.length });
      } catch (err: any) {
        res.status(500).json({ success: false, error: err.message });
      }
    }
  );

  app.post(
    '/api/metrology-catalogue/import',
    requireRbac(canManageMasterDataByPolicy, '导入强检目录主数据'),
    (req, res) => {
      try {
        const { items, mode = 'merge', autoReclassify = true } = req.body;
        if (!Array.isArray(items) || items.length === 0) {
          return res.status(400).json({ success: false, error: '导入数据不能为空' });
        }

        let nextCatalogue: MetrologyCatalogueItem[];
        if (mode === 'overwrite') {
          nextCatalogue = items;
        } else {
          nextCatalogue = [...getCatalogue()];
          const existingMap = new Map<string, MetrologyCatalogueItem>();
          nextCatalogue.forEach(c => {
            existingMap.set(c.catalogueCode.toUpperCase(), c);
            existingMap.set(c.name.trim(), c);
          });

          items.forEach((newItem: MetrologyCatalogueItem) => {
            const key1 = newItem.catalogueCode.toUpperCase();
            const key2 = newItem.name.trim();
            const existing = existingMap.get(key1) || existingMap.get(key2);

            if (existing) {
              Object.assign(existing, newItem);
            } else {
              nextCatalogue.push(newItem);
              existingMap.set(key1, newItem);
              existingMap.set(key2, newItem);
            }
          });
        }

        setCatalogue(nextCatalogue);

        let reclassifyResult = null;
        if (autoReclassify) {
          const result = reclassifyEquipmentListByPolicy(getEquipment(), nextCatalogue);
          setEquipment(result.updatedList);
          reclassifyResult = {
            mandatoryCount: result.mandatoryCount,
            periodicCalibrationCount: result.periodicCalibrationCount,
            exemptCount: result.exemptCount,
            changesCount: result.changesCount,
            estimatedAnnualSavings: result.estimatedAnnualSavings,
            estimatedCalibrationBudget: result.estimatedCalibrationBudget
          };
        }

        res.json({
          success: true,
          data: nextCatalogue,
          count: nextCatalogue.length,
          reclassifyResult
        });
      } catch (err: any) {
        res.status(500).json({ success: false, error: err.message });
      }
    }
  );

  app.post(
    '/api/metrology-catalogue/reclassify',
    requireRbac(canManageMasterDataByPolicy, '重算全院设备强检分类'),
    (_req, res) => {
      try {
        const result = reclassifyEquipmentListByPolicy(getEquipment(), getCatalogue());
        setEquipment(result.updatedList);

        res.json({
          success: true,
          stats: {
            totalEquipment: result.updatedList.length,
            mandatoryCount: result.mandatoryCount,
            periodicCalibrationCount: result.periodicCalibrationCount,
            exemptCount: result.exemptCount,
            changesCount: result.changesCount,
            estimatedAnnualSavings: result.estimatedAnnualSavings,
            estimatedCalibrationBudget: result.estimatedCalibrationBudget
          },
          data: result.updatedList
        });
      } catch (err: any) {
        res.status(500).json({ success: false, error: err.message });
      }
    }
  );

  // ==================== 8. NMPA 22 大类分类目录主数据 API ====================
  app.get('/api/nmpa-categories', (_req, res) => {
    try {
      const store = getNmpaCategories();
      res.json({
        success: true,
        data: store,
        count: store.length
      });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  app.put(
    '/api/nmpa-categories',
    requireRbac(canManageMasterDataByPolicy, '更新NMPA分类目录主数据'),
    (req, res) => {
      try {
        const items = req.body;
        if (!Array.isArray(items)) {
          return res.status(400).json({ success: false, error: '分类数据必须为数组' });
        }
        setNmpaCategories(items);
        res.json({ success: true, data: items, count: items.length });
      } catch (err: any) {
        res.status(500).json({ success: false, error: err.message });
      }
    }
  );

  app.post(
    '/api/nmpa-categories/import',
    requireRbac(canManageMasterDataByPolicy, '导入NMPA分类目录主数据'),
    (req, res) => {
      try {
        const { items, mode = 'merge' } = req.body;
        if (!Array.isArray(items) || items.length === 0) {
          return res.status(400).json({ success: false, error: '导入数据不能为空' });
        }
        let nextStore: NmpaCategoryMasterItem[];
        if (mode === 'overwrite') {
          nextStore = items;
        } else {
          nextStore = [...getNmpaCategories()];
          const existingMap = new Map<string, NmpaCategoryMasterItem>();
          nextStore.forEach(c =>
            existingMap.set(c.id || `${c.categoryCode}-${c.level1Code}-${c.level2Code}`, c)
          );
          items.forEach((newItem: NmpaCategoryMasterItem) => {
            const key =
              newItem.id || `${newItem.categoryCode}-${newItem.level1Code}-${newItem.level2Code}`;
            const existing = existingMap.get(key);
            if (existing) {
              Object.assign(existing, newItem);
            } else {
              nextStore.push(newItem);
              existingMap.set(key, newItem);
            }
          });
        }
        setNmpaCategories(nextStore);
        res.json({ success: true, data: nextStore, count: nextStore.length });
      } catch (err: any) {
        res.status(500).json({ success: false, error: err.message });
      }
    }
  );

  // ==================== 9. 人员与责任工程师主数据 API ====================
  app.get('/api/staff', requireRbac(u => Boolean(u), '读取全院人员与工程师主数据'), (_req, res) => {
    try {
      const store = getStaff();
      res.json({
        success: true,
        data: store,
        count: store.length
      });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  app.put(
    '/api/staff',
    requireRbac(canManageMasterDataByPolicy, '更新人员与角色主数据'),
    (req, res) => {
      try {
        const items = req.body;
        if (!Array.isArray(items)) {
          return res.status(400).json({ success: false, error: '人员数据必须为数组' });
        }
        setStaff(items);
        res.json({ success: true, data: items, count: items.length });
      } catch (err: any) {
        res.status(500).json({ success: false, error: err.message });
      }
    }
  );

  app.post(
    '/api/staff/import',
    requireRbac(canManageMasterDataByPolicy, '导入人员主数据'),
    (req, res) => {
      try {
        const { items, mode = 'merge' } = req.body;
        if (!Array.isArray(items) || items.length === 0) {
          return res.status(400).json({ success: false, error: '导入人员数据不能为空' });
        }
        let nextStaff: StaffPersonMaster[];
        if (mode === 'overwrite') {
          nextStaff = items;
        } else {
          nextStaff = [...getStaff()];
          const empMap = new Map<string, StaffPersonMaster>();
          const nameMap = new Map<string, StaffPersonMaster>();
          nextStaff.forEach(s => {
            if (s.employeeNo) empMap.set(s.employeeNo.toUpperCase(), s);
            if (s.name) nameMap.set(s.name.toLowerCase(), s);
          });

          items.forEach((newItem: StaffPersonMaster) => {
            const empKey = newItem.employeeNo ? newItem.employeeNo.toUpperCase() : '';
            const nameKey = newItem.name ? newItem.name.toLowerCase() : '';
            const existing = (empKey && empMap.get(empKey)) || (nameKey && nameMap.get(nameKey));

            if (existing) {
              Object.assign(existing, newItem);
            } else {
              nextStaff.push(newItem);
              if (empKey) empMap.set(empKey, newItem);
              if (nameKey) nameMap.set(nameKey, newItem);
            }
          });
        }
        setStaff(nextStaff);
        res.json({ success: true, data: nextStaff, count: nextStaff.length });
      } catch (err: any) {
        res.status(500).json({ success: false, error: err.message });
      }
    }
  );

  app.post(
    '/api/staff/batch-update',
    requireRbac(canManageMasterDataByPolicy, '批量修改人员主数据'),
    (req, res) => {
      try {
        const { ids, updates } = req.body;
        if (!Array.isArray(ids) || ids.length === 0 || !updates) {
          return res.status(400).json({ success: false, error: '缺少更新参数' });
        }
        const targetIds = new Set(ids);
        const nextStaff = getStaff().map(s => (targetIds.has(s.id) ? { ...s, ...updates } : s));
        setStaff(nextStaff);
        res.json({ success: true, data: nextStaff, count: nextStaff.length });
      } catch (err: any) {
        res.status(500).json({ success: false, error: err.message });
      }
    }
  );

  // ==================== 医疗器械不良事件 (MDR) 监测与直报 API ====================
  app.get('/api/adverse-events', requireRbac(u => Boolean(u), '读取医疗器械不良事件监测台账'), (_req, res) => {
    try {
      const store = getAdverseEvents();
      res.json({ success: true, data: store, count: store.length });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  app.post(
    '/api/adverse-events',
    requireRbac(u => Boolean(u), '提交医疗器械不良事件直报'),
    (req, res) => {
      try {
        const record: AdverseEventRecord = req.body;
        if (!record || typeof record !== 'object' || !record.id) {
          return res.status(400).json({ success: false, error: '缺少不良事件记录对象或编号' });
        }
        const next = [...getAdverseEvents()];
        const existingIdx = next.findIndex(e => e.id === record.id);
        if (existingIdx >= 0) {
          next[existingIdx] = record;
        } else {
          next.unshift(record);
        }
        setAdverseEvents(next);
        res.json({ success: true, data: record });
      } catch (err: any) {
        res.status(500).json({ success: false, error: err.message });
      }
    }
  );

  app.put(
    '/api/adverse-events/:id',
    requireRbac(u => Boolean(u), '更新医疗器械不良事件直报记录'),
    (req, res) => {
      try {
        const { id } = req.params;
        const updates = req.body;
        if (!updates || typeof updates !== 'object' || Array.isArray(updates)) {
          return res.status(400).json({ success: false, error: '更新参数格式无效' });
        }
        const next = [...getAdverseEvents()];
        const idx = next.findIndex(e => e.id === id);
        if (idx === -1) {
          return res.status(404).json({ success: false, error: '未找到指定的不良事件直报记录' });
        }
        next[idx] = { ...next[idx], ...updates, id };
        setAdverseEvents(next);
        res.json({ success: true, data: next[idx] });
      } catch (err: any) {
        res.status(500).json({ success: false, error: err.message });
      }
    }
  );

  // ==================== 实时指挥大屏显示配置持久化 API ====================
  app.get('/api/wallboard-settings', (_req, res) => {
    try {
      if (!fs.existsSync(wallboardSettingsFile)) {
        return res.json({ success: true, data: null });
      }
      const raw = fs.readFileSync(wallboardSettingsFile, 'utf-8');
      const parsed = JSON.parse(raw);
      return res.json({ success: true, data: parsed });
    } catch (err: any) {
      return res.status(500).json({ success: false, error: err.message });
    }
  });

  app.post(
    '/api/wallboard-settings',
    requireRbac(
      u => canManageSystemOpsByPolicy(u) || canManageMasterDataByPolicy(u),
      '保存指挥大屏显示配置'
    ),
    (req, res) => {
      try {
        const payload = req.body;
        if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
          return res.status(400).json({ success: false, error: '无效的大屏配置数据格式' });
        }
        if (typeof payload.logoDataUrl === 'string' && payload.logoDataUrl.length > 0) {
          const validImagePrefix = /^data:image\/(png|jpeg|jpg|webp|gif|svg\+xml);base64,/i.test(
            payload.logoDataUrl
          );
          if (!validImagePrefix || payload.logoDataUrl.length > 3_500_000) {
            return res.status(400).json({
              success: false,
              error: 'Logo 图片格式不受支持或体积超限（仅支持 PNG/JPG/WebP/GIF/SVG 且不超过 2MB）'
            });
          }
        }
        const toSave = {
          ...payload,
          updatedAt: new Date().toISOString()
        };
        fs.mkdirSync(dataDir, { recursive: true });
        fs.writeFileSync(wallboardSettingsFile, JSON.stringify(toSave, null, 2), 'utf-8');
        return res.json({ success: true, data: toSave });
      } catch (err: any) {
        return res.status(500).json({ success: false, error: err.message });
      }
    }
  );
}
