import express from 'express';
import {
  MedicalEquipment,
  RepairRecord,
  EquipmentStatus,
  LaminarFilterStageKey,
  LaminarTopologyRoom,
  LaminarUnitRole
} from '../src/types';
import { enrichEquipmentWithMasterData } from '../src/utils/masterData';
import { batchAssignPureNumericInternalNos } from '../src/utils/internalNoGenerator';
import {
  buildPresetOperatingRoomLaminarUnits,
  buildPresetLaminarTopologyRooms,
  buildUnitCoverageMap,
  createDefaultLaminarConfig,
  getLaminarUnitRole,
  applyLaminarFilterReplacement
} from '../src/utils/laminarFilterUtils';
import {
  UserIdentityLike,
  canAddEquipmentByPolicy,
  canEditEquipmentByPolicy,
  canDeleteOrScrapEquipmentByPolicy,
  canChangeEquipmentStatusByPolicy,
  canExecuteFieldRepairByPolicy,
  canParticipateDispatchDiscussionByPolicy,
  canAccessTabByPolicy
} from '../src/utils/rbacPolicy';
import {
  fenToYuan,
  normalizeYuanExact,
  sumYuanToFen
} from '../src/utils/moneyPrecision';

export interface EquipmentRouterDeps {
  requireRbac: (
    checkFn: (user: UserIdentityLike | null) => boolean,
    actionLabel: string
  ) => express.RequestHandler;
  extractRequestUser: (req: express.Request) => UserIdentityLike | null;
  sanitizeEquipmentItem: (item: any) => MedicalEquipment;
  determineBiomedicalGroup: (dName: string, eName: string) => string;
  getEquipment: () => MedicalEquipment[];
  setEquipment: (next: MedicalEquipment[]) => void;
  getLaminarRooms: () => LaminarTopologyRoom[];
  setLaminarRooms: (next: LaminarTopologyRoom[]) => void;
  getWorkOrders: () => any[];
  setWorkOrders: (next: any[]) => void;
  setLatestRepairAlert: (alert: any) => void;
  enqueueCaoliaoDomainWriteback: (input: any) => Promise<any>;
}

export function registerEquipmentRoutes(
  app: express.Express,
  deps: EquipmentRouterDeps
): void {
  const {
    requireRbac,
    extractRequestUser,
    sanitizeEquipmentItem,
    determineBiomedicalGroup,
    getEquipment,
    setEquipment,
    getLaminarRooms,
    setLaminarRooms,
    getWorkOrders,
    setWorkOrders,
    setLatestRepairAlert,
    enqueueCaoliaoDomainWriteback
  } = deps;

  const canOperateEquipmentMaintenance = (user: UserIdentityLike | null): boolean =>
    Boolean(user) &&
    (canExecuteFieldRepairByPolicy(user) ||
      canEditEquipmentByPolicy(user) ||
      canChangeEquipmentStatusByPolicy(user) ||
      canParticipateDispatchDiscussionByPolicy(user));

  const canCreateEquipmentRepair = (user: UserIdentityLike | null): boolean =>
    Boolean(user) &&
    (canOperateEquipmentMaintenance(user) || canAccessTabByPolicy(user, 'repairs'));

  // 1. Get all equipment with stats (exact integer-fen summation for financial metrics)
  app.get('/api/equipment', requireRbac(u => Boolean(u), '读取全院医疗设备台账'), (_req, res) => {
    try {
      const equipmentList = getEquipment();
      const totalCount = equipmentList.length;
      const normalCount = equipmentList.filter(e => e.status === '正常运行').length;
      const maintenanceCount = equipmentList.filter(e => e.status === '维护保养中').length;
      const faultCount = equipmentList.filter(e => e.status === '故障待修').length;
      const decommissionedCount = equipmentList.filter(e => e.status === '停用/报废').length;
      const totalValue = fenToYuan(
        sumYuanToFen(equipmentList.map(e => Number(e.purchasePrice) || 0))
      );

      const allRepairCosts: number[] = [];
      equipmentList.forEach(e => {
        if (Array.isArray(e.repairRecords)) {
          e.repairRecords.forEach(r => {
            allRepairCosts.push(Number(r.cost) || 0);
          });
        }
      });
      const monthlyRepairCost = fenToYuan(sumYuanToFen(allRepairCosts));

      res.json({
        success: true,
        data: equipmentList,
        stats: {
          totalCount,
          normalCount,
          maintenanceCount,
          faultCount,
          decommissionedCount,
          totalValue,
          monthlyRepairCost
        }
      });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  // 2. Add new equipment
  app.post(
    '/api/equipment',
    requireRbac(canAddEquipmentByPolicy, '新增设备建档'),
    (req, res) => {
      try {
        const isNonMedical =
          req.body.assetCategoryType === 'non_medical_special' || req.body.categoryNo === '99';
        const generatedId =
          req.body.id ||
          (isNonMedical
            ? `NMS-LAM-${Date.now().toString().slice(-4)}`
            : `EQ-${Date.now().toString().slice(-4)}`);
        const newEquip: MedicalEquipment = sanitizeEquipmentItem({
          ...req.body,
          id: generatedId,
          assetCategoryType: isNonMedical
            ? 'non_medical_special'
            : req.body.assetCategoryType || 'medical',
          specialTag: isNonMedical
            ? req.body.specialTag || '非医特殊设备 · 手术室层流净化'
            : req.body.specialTag,
          sn: req.body.sn || `${isNonMedical ? 'LAM' : 'EQ'}-${Date.now()}`,
          name: req.body.name,
          model: req.body.model || '通用规格',
          categoryNo: isNonMedical ? '99' : req.body.categoryNo,
          category: isNonMedical ? '99 非医特殊设备' : req.body.category || '急救监护类',
          department: req.body.department || (isNonMedical ? '麻醉手术科' : '急诊科'),
          manager: req.body.manager || '医工科',
          status: req.body.status || '正常运行',
          purchaseDate: req.body.purchaseDate || new Date().toISOString().split('T')[0],
          enableDate: req.body.enableDate || new Date().toISOString().split('T')[0],
          purchasePrice: normalizeYuanExact(req.body.purchasePrice || 0),
          manufacturer: req.body.manufacturer || '国产设备',
          supplier: req.body.supplier || '未录入',
          warrantyUntil: req.body.warrantyUntil || '2027-12-31',
          lastMaintenanceDate:
            req.body.lastMaintenanceDate || new Date().toISOString().split('T')[0],
          nextMaintenanceDate: req.body.nextMaintenanceDate || '2026-12-31',
          location: req.body.location || '科室库房',
          calibration: isNonMedical ? 'No' : req.body.calibration,
          calibrationType: isNonMedical ? '免计量' : req.body.calibrationType,
          feePolicy: isNonMedical ? 'none' : req.body.feePolicy,
          repairCount: 0,
          repairRecords: [],
          laminarFilterRecords: Array.isArray(req.body.laminarFilterRecords)
            ? req.body.laminarFilterRecords
            : [],
          statusLogs: [
            {
              id: `LOG-${Date.now()}`,
              equipmentId: generatedId,
              oldStatus: '正常运行',
              newStatus: req.body.status || '正常运行',
              reason: isNonMedical
                ? '非医特殊设备台账建档（含初/中/高滤网周期）'
                : '设备初始台账建档',
              operator: req.body.manager || '系统管理员',
              timestamp: new Date().toLocaleString('zh-CN', { hour12: false })
            }
          ]
        });

        const nextList = [newEquip, ...getEquipment()];
        setEquipment(nextList);
        res.json({ success: true, data: newEquip });
      } catch (err: any) {
        res.status(400).json({ success: false, error: err.message });
      }
    }
  );

  // 2.05 Atomic batch intake for same-model or multi-unit registration
  app.post(
    '/api/equipment/batch-intake',
    requireRbac(canAddEquipmentByPolicy, '批量新增设备入库建档'),
    (req, res) => {
      try {
        const rawItems = req.body?.items;
        const batchNo = String(req.body?.intakeBatchNo || '').trim() || `RK-${new Date().toISOString().slice(0, 10).replace(/-/g, '')}-${Date.now().toString().slice(-3)}`;
        if (!Array.isArray(rawItems) || rawItems.length === 0) {
          return res.status(400).json({ success: false, error: '请至少提交 1 台待入库设备明细' });
        }
        if (rawItems.length > 200) {
          return res.status(400).json({ success: false, error: '单次批量入库最多支持 200 台，请分批提交' });
        }

        const currentList = getEquipment();
        const existingIds = new Set(currentList.map(e => String(e.id)));
        const nowStamp = Date.now();
        const nowText = new Date().toLocaleString('zh-CN', { hour12: false });
        const todayIso = new Date().toISOString().split('T')[0];

        const createdItems: MedicalEquipment[] = rawItems.map((raw: any, idx: number) => {
          const isNonMedical =
            raw?.assetCategoryType === 'non_medical_special' || raw?.categoryNo === '99';
          let candidateId = String(raw?.id || '').trim();
          if (!candidateId || existingIds.has(candidateId)) {
            const seq = String(idx + 1).padStart(2, '0');
            candidateId = isNonMedical
              ? raw?.nonMedicalSubCategory === 'laminar_cleanroom'
                ? `NMS-LAM-${String(nowStamp).slice(-4)}${seq}`
                : `NM-${String(nowStamp).slice(-4)}${seq}`
              : `EQ-${String(nowStamp).slice(-5)}${seq}`;
            while (existingIds.has(candidateId)) {
              candidateId = `${candidateId}-${Math.floor(Math.random() * 90 + 10)}`;
            }
          }
          existingIds.add(candidateId);

          const equip = sanitizeEquipmentItem({
            ...raw,
            id: candidateId,
            intakeBatchNo: batchNo,
            fixedAssetInboundVoucherNo: raw?.fixedAssetInboundVoucherNo || batchNo,
            assetCategoryType: isNonMedical
              ? 'non_medical_special'
              : raw?.assetCategoryType || 'medical',
            sn:
              String(raw?.sn || '').trim() ||
              `TMP-${todayIso.replace(/-/g, '')}-${String(idx + 1).padStart(3, '0')}`,
            name: String(raw?.name || '').trim() || (isNonMedical ? '未命名非医设备' : '未命名医疗设备'),
            model: String(raw?.model || '').trim() || '通用规格',
            categoryNo: isNonMedical ? '99' : raw?.categoryNo,
            category: isNonMedical ? '99 非医特殊设备' : raw?.category || '07 医用诊察和监护器械',
            department: raw?.department || (isNonMedical ? '设备科' : '急诊科'),
            manager: raw?.manager || '医工科',
            status: raw?.status || '正常运行',
            purchaseDate: raw?.purchaseDate || todayIso,
            enableDate: raw?.enableDate || todayIso,
            purchasePrice: normalizeYuanExact(raw?.purchasePrice || 0),
            manufacturer: raw?.manufacturer || '国产设备',
            supplier: raw?.supplier || '未录入',
            warrantyUntil: raw?.warrantyUntil || '2027-12-31',
            lastMaintenanceDate: raw?.lastMaintenanceDate || todayIso,
            nextMaintenanceDate: raw?.nextMaintenanceDate || '2026-12-31',
            location: raw?.location || raw?.usageLocation || '科室库房',
            usageLocation: raw?.usageLocation || raw?.location || '科室库房',
            calibration: isNonMedical ? 'No' : raw?.calibration,
            calibrationType: isNonMedical ? '免计量' : raw?.calibrationType,
            feePolicy: isNonMedical ? 'none' : raw?.feePolicy,
            repairCount: 0,
            repairRecords: [],
            laminarFilterRecords: Array.isArray(raw?.laminarFilterRecords)
              ? raw.laminarFilterRecords
              : [],
            statusLogs: [
              {
                id: `LOG-${nowStamp}-${idx + 1}`,
                equipmentId: candidateId,
                oldStatus: '正常运行',
                newStatus: raw?.status || '正常运行',
                reason:
                  rawItems.length > 1
                    ? `同型号批量入库建档（批次 ${batchNo}，第 ${idx + 1}/${rawItems.length} 台）`
                    : `设备入库工作台建档（批次 ${batchNo}）`,
                operator: raw?.manager || '系统管理员',
                timestamp: nowText
              }
            ]
          });
          return equip;
        });

        const nextList = [...createdItems, ...currentList];
        setEquipment(nextList);
        res.json({
          success: true,
          count: createdItems.length,
          intakeBatchNo: batchNo,
          createdItems
        });
      } catch (err: any) {
        res.status(400).json({ success: false, error: err?.message || '批量入库保存失败' });
      }
    }
  );

  // 2.1 Seed or replenish preset OR laminar purification units
  app.post(
    '/api/equipment/seed-laminar-units',
    requireRbac(canAddEquipmentByPolicy, '初始化手术室层流净化机组台账'),
    (_req, res) => {
      try {
        const presets = buildPresetOperatingRoomLaminarUnits();
        let currentEquipment = getEquipment();
        const existingIds = new Set(currentEquipment.map(e => e.id));
        const toAdd = presets.filter(p => !existingIds.has(p.id));
        if (toAdd.length > 0) {
          currentEquipment = [...toAdd, ...currentEquipment];
          setEquipment(currentEquipment);
        }
        let currentRooms = getLaminarRooms();
        if (currentRooms.length === 0) {
          currentRooms = buildPresetLaminarTopologyRooms();
          setLaminarRooms(currentRooms);
        }
        res.json({
          success: true,
          addedCount: toAdd.length,
          data: currentEquipment,
          rooms: currentRooms
        });
      } catch (err: any) {
        res.status(500).json({ success: false, error: err.message });
      }
    }
  );

  // 2.1b Get 3-tier laminar topology rooms & bindings
  app.get('/api/laminar/topology', requireRbac(u => Boolean(u), '读取层流净化拓扑数据'), (_req, res) => {
    res.json({ success: true, rooms: getLaminarRooms() });
  });

  // 2.1c Save 3-tier laminar topology rooms & unit upstream/stage bindings
  app.put(
    '/api/laminar/topology',
    requireRbac(canEditEquipmentByPolicy, '维护三级层流净化拓扑关系'),
    (req, res) => {
      try {
        const { rooms, unitUpdates } = req.body || {};
        let nextRooms = Array.isArray(rooms) ? rooms : getLaminarRooms();

        const unitUpdateMap = new Map<string, any>();
        if (Array.isArray(unitUpdates)) {
          unitUpdates.forEach((u: any) => {
            if (u && u.id) unitUpdateMap.set(u.id, u);
          });
        }

        // 同步更新每台新风机组 / 循环机组 / 末端点位的覆盖手术室名单与上级关联
        let nextEquipment = getEquipment().map(eq => {
          if (!eq.laminarFilterConfig) return eq;
          const patch = unitUpdateMap.get(eq.id);
          const nextCfg = { ...eq.laminarFilterConfig };

          if (patch) {
            if (patch.upstreamUnitId !== undefined) {
              nextCfg.upstreamUnitId = patch.upstreamUnitId || undefined;
            }
            if (patch.unitRole) {
              nextCfg.unitRole = patch.unitRole;
            }
            if (patch.enabledStages) {
              (['coarse', 'medium', 'hepa'] as LaminarFilterStageKey[]).forEach(st => {
                if (patch.enabledStages[st] !== undefined) {
                  nextCfg[st] = { ...nextCfg[st], enabled: Boolean(patch.enabledStages[st]) };
                }
              });
            }
            if (patch.cycleMonths) {
              (['coarse', 'medium', 'hepa'] as LaminarFilterStageKey[]).forEach(st => {
                if (patch.cycleMonths[st] != null) {
                  nextCfg[st] = {
                    ...nextCfg[st],
                    cycleMonths: Math.max(1, Number(patch.cycleMonths[st]))
                  };
                }
              });
            }
          }

          const role = nextCfg.unitRole || getLaminarUnitRole(eq);
          if (role === 'circulating') {
            const boundRooms = nextRooms.filter(r => r.circulatingUnitId === eq.id);
            nextCfg.servedRoomIds = boundRooms.map(r => r.id);
            nextCfg.servedRoomNames = boundRooms.map(r => r.roomName);
            if (boundRooms.length > 0) {
              nextCfg.roomName =
                boundRooms.length > 1
                  ? `${boundRooms.map(r => r.shortLabel || r.roomName).join(' & ')} (${boundRooms.length}间共用)`
                  : boundRooms[0].roomName;
            }
          } else if (role === 'room_terminal') {
            const boundRoom = nextRooms.find(r => r.terminalEquipmentId === eq.id);
            if (boundRoom) {
              nextCfg.upstreamUnitId = boundRoom.circulatingUnitId;
              nextCfg.servedRoomIds = [boundRoom.id];
              nextCfg.servedRoomNames = [boundRoom.roomName];
              nextCfg.roomName = boundRoom.roomName;
              nextCfg.cleanlinessGrade = boundRoom.cleanlinessGrade;
            }
          }

          return { ...eq, laminarFilterConfig: nextCfg };
        });

        // 第二遍同步新风机组(MAU)覆盖的下游手术间范围
        const rcuById = new Map(
          nextEquipment.filter(e => e.laminarFilterConfig).map(e => [e.id, e])
        );
        nextEquipment = nextEquipment.map(eq => {
          if (!eq.laminarFilterConfig || getLaminarUnitRole(eq) !== 'fresh_air') return eq;
          const downRcus = Array.from(rcuById.values()).filter(
            other =>
              getLaminarUnitRole(other) === 'circulating' &&
              other.laminarFilterConfig?.upstreamUnitId === eq.id
          );
          const downIds = new Set(downRcus.map(d => d.id));
          const coveredRooms = nextRooms.filter(
            r => r.circulatingUnitId && downIds.has(r.circulatingUnitId)
          );
          return {
            ...eq,
            laminarFilterConfig: {
              ...eq.laminarFilterConfig,
              servedRoomIds: coveredRooms.map(r => r.id),
              servedRoomNames: coveredRooms.map(r => r.roomName)
            }
          };
        });

        setLaminarRooms(nextRooms);
        setEquipment(nextEquipment);
        res.json({ success: true, rooms: nextRooms, equipment: nextEquipment });
      } catch (err: any) {
        res.status(500).json({ success: false, error: err.message });
      }
    }
  );

  // 2.1d Create a new Fresh Air (MAU) / Circulating (RCU) / Terminal laminar unit
  app.post(
    '/api/laminar/units',
    requireRbac(canAddEquipmentByPolicy, '新增层流净化机组台账'),
    (req, res) => {
      try {
        const {
          name,
          role = 'circulating',
          model,
          manufacturer,
          sn,
          codeId,
          cleanlinessGrade = '千级(II级)',
          airVolumeM3h = 12000,
          upstreamUnitId,
          enabledStages,
          location,
          bindRoomIds
        } = req.body || {};

        if (!name || typeof name !== 'string' || !name.trim()) {
          return res.status(400).json({ success: false, error: '请填写层流净化机组名称' });
        }

        const unitRole: LaminarUnitRole =
          role === 'fresh_air' || role === 'circulating' || role === 'room_terminal'
            ? role
            : 'circulating';

        const prefix =
          unitRole === 'fresh_air' ? 'MAU' : unitRole === 'circulating' ? 'RCU' : 'LAM';
        const newId = `NMS-${prefix}-${Date.now().toString().slice(-4)}`;
        const todayIso = new Date().toISOString().split('T')[0];

        const currentRooms = getLaminarRooms();
        const currentEquipment = getEquipment();
        const boundRooms = Array.isArray(bindRoomIds)
          ? currentRooms.filter(r => bindRoomIds.includes(r.id))
          : [];

        const cfg = createDefaultLaminarConfig(cleanlinessGrade, name.trim(), todayIso, {
          unitRole,
          upstreamUnitId: upstreamUnitId || undefined,
          servedRoomIds: boundRooms.map(r => r.id),
          servedRoomNames: boundRooms.map(r => r.roomName),
          enabledStages:
            enabledStages ||
            (unitRole === 'room_terminal'
              ? { coarse: false, medium: false, hepa: true }
              : { coarse: true, medium: true, hepa: false })
        });
        cfg.unitModel = model || cfg.unitModel;
        cfg.airVolumeM3h = Number(airVolumeM3h) || cfg.airVolumeM3h;

        const roleTag =
          unitRole === 'fresh_air'
            ? '非医特殊设备 · 层流新风机组(MAU)'
            : unitRole === 'circulating'
              ? '非医特殊设备 · 层流循环机组(RCU)'
              : '非医特殊设备 · 手术室末端高效(HEPA)';

        const newEquip: MedicalEquipment = sanitizeEquipmentItem({
          id: newId,
          assetCategoryType: 'non_medical_special',
          specialTag: roleTag,
          assetNo: `FM-LAM-${Date.now().toString().slice(-5)}`,
          assetOwnership: '医院自有',
          codeId: codeId || `CL-${prefix}-${Date.now().toString().slice(-4)}`,
          caoliaoCodeName: `麻醉手术科-${name.trim()}`,
          internalNo: String(820 + currentEquipment.filter(e => e.laminarFilterConfig).length),
          usageLocation: location || `1号楼 4F 洁净手术部机房 (${name.trim()})`,
          categoryNo: '99',
          category: '99 非医特殊设备',
          level1No: '99-01',
          level1Category: '99-01 洁净与净化保障设备',
          level2No:
            unitRole === 'fresh_air'
              ? '99-01-01'
              : unitRole === 'circulating'
                ? '99-01-02'
                : '99-01-03',
          level2Category:
            unitRole === 'fresh_air'
              ? '99-01-01 洁净新风机组 (MAU)'
              : unitRole === 'circulating'
                ? '99-01-02 洁净循环机组 (RCU)'
                : '99-01-03 手术室末端高效静压箱',
          name: name.trim(),
          model: cfg.unitModel || '标准洁净空调机组',
          enableDate: todayIso.replace(/-/g, '/'),
          sn: sn || `${prefix}-${Date.now().toString().slice(-6)}`,
          manufacturer: manufacturer || '医用洁净空调制造厂',
          calibration: 'No',
          calibrationType: '免计量',
          feePolicy: 'none',
          calibrationUnit: '免检',
          department: '麻醉手术科',
          ownerDepartment: '麻醉手术科',
          building: '1号楼 综合楼',
          floor: '4F',
          manager: '张工 (后勤基建与净化专管)',
          status: '正常运行',
          purchaseDate: todayIso,
          purchasePrice:
            unitRole === 'fresh_air' ? 195000 : unitRole === 'circulating' ? 128000 : 28000,
          lastMaintenanceDate: todayIso,
          nextMaintenanceDate:
            cfg.coarse.enabled !== false ? cfg.coarse.nextDueDate : cfg.hepa.nextDueDate,
          location: location || '1号楼 4F 洁净空调机房',
          laminarFilterConfig: cfg,
          laminarFilterRecords: [],
          repairCount: 0,
          repairRecords: [],
          statusLogs: [
            {
              id: `LOG-NEW-LAM-${Date.now()}`,
              equipmentId: newId,
              oldStatus: '正常运行',
              newStatus: '正常运行',
              reason: `新增${roleTag}并纳入三级层流拓扑台账`,
              operator: '设备科专管员',
              timestamp: new Date().toLocaleString('zh-CN', { hour12: false })
            }
          ]
        });

        const nextEquipment = [newEquip, ...currentEquipment];
        let nextRooms = currentRooms;

        if (unitRole === 'circulating' && boundRooms.length > 0) {
          const bindSet = new Set(boundRooms.map(r => r.id));
          nextRooms = currentRooms.map(r =>
            bindSet.has(r.id) ? { ...r, circulatingUnitId: newId } : r
          );
          setLaminarRooms(nextRooms);
        }

        setEquipment(nextEquipment);
        res.json({ success: true, unit: newEquip, equipment: nextEquipment, rooms: nextRooms });
      } catch (err: any) {
        res.status(500).json({ success: false, error: err.message });
      }
    }
  );

  // 2.2 Record laminar filter replacement via mobile QR scan or in-app photo upload
  app.post(
    '/api/equipment/:id/laminar-filter-replace',
    requireRbac(canOperateEquipmentMaintenance, '提交层流过滤器更换存证'),
    (req, res) => {
      try {
        const { id } = req.params;
        const equipmentList = [...getEquipment()];
        const idx = equipmentList.findIndex(e => e.id === id || e.codeId === id || e.sn === id);
        if (idx === -1) {
          return res
            .status(404)
            .json({ success: false, error: '未找到对应的层流净化机组台账记录' });
        }
        const targetEquip = equipmentList[idx];
        const stages: LaminarFilterStageKey[] =
          Array.isArray(req.body.stages) && req.body.stages.length > 0
            ? req.body.stages
            : ['coarse'];
        const replacedDate: string =
          req.body.replacedDate || new Date().toISOString().split('T')[0];
        const operatorName: string = req.body.operatorName || '手术室净化运维员';
        const photoUrl: string = req.body.photoUrl || '';
        if (!photoUrl) {
          return res
            .status(400)
            .json({ success: false, error: '请先拍摄或上传过滤器更换现场照片后再提交存证' });
        }

        const { updatedEquipment, newRecord } = applyLaminarFilterReplacement(targetEquip, {
          stages,
          replacedDate,
          operatorName,
          operatorPhone: req.body.operatorPhone || '',
          filterBatchModel: req.body.filterBatchModel || '',
          differentialPressurePa:
            req.body.differentialPressurePa !== undefined && req.body.differentialPressurePa !== ''
              ? Number(req.body.differentialPressurePa)
              : undefined,
          photoUrl,
          beforePhotoUrl: req.body.beforePhotoUrl || undefined,
          source: req.body.source || 'direct_scan',
          caoliaoRecordNo: req.body.caoliaoRecordNo,
          notes: req.body.notes || ''
        });

        const coverageMap = buildUnitCoverageMap(equipmentList, getLaminarRooms());
        const coverage = coverageMap.get(updatedEquipment.id);
        const affectedRooms = coverage?.servedRooms || [];
        const affectedRoomNames = affectedRooms.map(r => r.roomName);

        const stageNamesText = stages
          .map(s => (s === 'coarse' ? '初效(G4)' : s === 'medium' ? '中效(F8)' : '高效(HEPA)'))
          .join('、');

        const affectedHint =
          affectedRoomNames.length > 0
            ? `；已同步刷新关联手术室：${affectedRoomNames.join('、')}`
            : '';

        updatedEquipment.statusLogs = [
          {
            id: `LOG-LF-${Date.now()}`,
            equipmentId: updatedEquipment.id,
            oldStatus: targetEquip.status,
            newStatus: updatedEquipment.status,
            reason: `扫码更换${stageNamesText}并上传现场照片存证（${newRecord.nextDueSummary}${affectedHint}）`,
            operator: operatorName,
            timestamp: new Date().toLocaleString('zh-CN', { hour12: false })
          },
          ...(updatedEquipment.statusLogs || [])
        ];

        equipmentList[idx] = updatedEquipment;
        setEquipment(equipmentList);

        const alertObj = {
          id: `ALERT-LF-${Date.now()}`,
          timestamp: '刚刚',
          workOrderId: newRecord.id,
          equipmentId: updatedEquipment.id,
          equipmentName: updatedEquipment.name,
          department: updatedEquipment.department,
          sn: updatedEquipment.sn,
          reporterName: operatorName,
          reporterPhone: req.body.operatorPhone || '',
          faultDescription: `【层流滤网更换存证】已完成 ${stageNamesText} 更换（${newRecord.nextDueSummary}）${affectedHint}`,
          urgency: 'P3',
          source:
            req.body.source === 'caoliao_qr'
              ? '草料扫码 · 层流滤网更换'
              : '扫码换网 · 拍照存证已归档',
          isRead: false,
          rawRecordNo: newRecord.caoliaoRecordNo || newRecord.id,
          photoUrl
        };
        setLatestRepairAlert(alertObj);

        void enqueueCaoliaoDomainWriteback({
          scenario: 'inspection_pm',
          eventAction: 'laminar_filter_replaced',
          eventLabel: `层流滤网更换完成 (${stageNamesText})`,
          businessEntityId: newRecord.id,
          businessTitle: `${updatedEquipment.name} · ${stageNamesText}更换存证`,
          equipmentId: updatedEquipment.id,
          equipmentName: updatedEquipment.name,
          equipmentModel: updatedEquipment.model,
          department: updatedEquipment.department,
          codeId: updatedEquipment.codeId,
          rawFields: {
            jobTypeLabel: '手术室层流过滤器更换与质控存证',
            resultLabel: '更换合格 · 已重置过滤周期',
            detailSummary: `已完成 ${stageNamesText} 更换（${newRecord.nextDueSummary}）${affectedHint}`,
            nextDueDate: newRecord.nextDueSummary || '',
            operatorName
          },
          mobilePreviewLines: [
            { label: '作业类别', value: '手术室层流滤网更换', emphasis: 'accent' },
            { label: '更换级次', value: stageNamesText, emphasis: 'positive' },
            { label: '周期更新', value: newRecord.nextDueSummary || '已重置周期' },
            { label: '执行人员', value: operatorName }
          ],
          operatorName,
          operatorRole: '医学工程科',
          idempotencyKey: `laminar_${updatedEquipment.id}_${newRecord.id}`
        });

        res.json({
          success: true,
          data: updatedEquipment,
          record: newRecord,
          affectedRooms,
          alert: alertObj
        });
      } catch (err: any) {
        res.status(500).json({ success: false, error: err.message });
      }
    }
  );

  // Batch import equipment
  app.post(
    '/api/equipment/batch',
    requireRbac(canAddEquipmentByPolicy, '批量导入设备台账'),
    (req, res) => {
      try {
        const { items, overwrite } = req.body;
        if (!Array.isArray(items)) {
          return res.status(400).json({ success: false, error: '请求数据格式不正确' });
        }
        const currentEquipment = getEquipment();
        const existingBase = overwrite ? [] : currentEquipment;
        const parsedItems = items.map(item =>
          enrichEquipmentWithMasterData(sanitizeEquipmentItem(item), undefined, true)
        );
        const enrichedItems = batchAssignPureNumericInternalNos(parsedItems, existingBase);

        const nextEquipment = overwrite
          ? [...enrichedItems]
          : [...enrichedItems, ...currentEquipment];
        setEquipment(nextEquipment);
        res.json({ success: true, count: enrichedItems.length, data: nextEquipment });
      } catch (err: any) {
        res.status(500).json({ success: false, error: err.message });
      }
    }
  );

  // 3. Update existing equipment
  app.put(
    '/api/equipment/:id',
    requireRbac(canEditEquipmentByPolicy, '编辑设备台账'),
    (req, res) => {
      try {
        const { id } = req.params;
        const equipmentList = [...getEquipment()];
        const index = equipmentList.findIndex(e => e.id === id);
        if (index === -1) {
          return res.status(404).json({ success: false, error: '设备未找到' });
        }

        const prevEquip = equipmentList[index];
        const nextEquip: MedicalEquipment = {
          ...prevEquip,
          ...req.body,
          ...(req.body?.purchasePrice !== undefined
            ? { purchasePrice: normalizeYuanExact(req.body.purchasePrice) }
            : {})
        };
        equipmentList[index] = nextEquip;
        setEquipment(equipmentList);

        const deptChanged = prevEquip.department !== nextEquip.department;
        const statusChanged = prevEquip.status !== nextEquip.status;
        const calChanged =
          prevEquip.nextCalibrationDate !== nextEquip.nextCalibrationDate ||
          prevEquip.lastCalibrationDate !== nextEquip.lastCalibrationDate;
        const locChanged =
          (prevEquip.usageLocation || prevEquip.location) !==
          (nextEquip.usageLocation || nextEquip.location);
        if (deptChanged || statusChanged || calChanged || locChanged) {
          const diffParts: string[] = [];
          if (deptChanged) diffParts.push(`使用科室：${prevEquip.department} → ${nextEquip.department}`);
          if (locChanged)
            diffParts.push(
              `位置：${prevEquip.usageLocation || prevEquip.location || '-'} → ${nextEquip.usageLocation || nextEquip.location || '-'}`
            );
          if (statusChanged) diffParts.push(`运行状态：${prevEquip.status} → ${nextEquip.status}`);
          if (calChanged)
            diffParts.push(
              `检定有效期：${prevEquip.nextCalibrationDate || '-'} → ${nextEquip.nextCalibrationDate || '-'}`
            );
          const reqUser = extractRequestUser(req);
          const opName = reqUser?.name || nextEquip.manager || '设备管理员';
          const changeType = deptChanged
            ? '跨科调拨变更'
            : calChanged
              ? '计量检定有效期更新'
              : statusChanged
                ? '运行状态更新'
                : '基础档案修订';
          const eventAction = deptChanged
            ? 'eq_transferred'
            : calChanged
              ? 'eq_calibration_updated'
              : statusChanged
                ? 'eq_status_changed'
                : 'eq_profile_updated';

          void enqueueCaoliaoDomainWriteback({
            scenario: 'equipment_ledger',
            eventAction,
            eventLabel: `${changeType} → 同步草料活码`,
            businessEntityId: nextEquip.id,
            businessTitle: `${nextEquip.name} (${changeType})`,
            equipmentId: nextEquip.id,
            equipmentName: nextEquip.name,
            equipmentModel: nextEquip.model,
            department: nextEquip.department,
            codeId: nextEquip.codeId,
            rawFields: {
              changeType,
              department: nextEquip.department,
              equipmentStatus: nextEquip.status,
              changeDiff: diffParts.join('；'),
              calibrationDue: nextEquip.nextCalibrationDate || '',
              operatorName: opName
            },
            subcodeUpdates: {
              department: nextEquip.department,
              internalNo: nextEquip.internalNo,
              name: nextEquip.name,
              model: nextEquip.model,
              sn: nextEquip.sn,
              assetNo: nextEquip.assetNo
            },
            mobilePreviewLines: [
              { label: '变更类型', value: changeType, emphasis: 'accent' },
              { label: '当前科室', value: nextEquip.department, emphasis: 'positive' },
              { label: '运行状态', value: nextEquip.status },
              { label: '变更对照', value: diffParts.join('；') },
              ...(nextEquip.nextCalibrationDate
                ? [{ label: '下次检定日', value: nextEquip.nextCalibrationDate }]
                : [])
            ],
            operatorName: opName,
            operatorRole: reqUser?.role || '医学工程科'
          });
        }

        res.json({ success: true, data: nextEquip });
      } catch (err: any) {
        res.status(500).json({ success: false, error: err.message });
      }
    }
  );

  // 4. Delete equipment
  app.delete(
    '/api/equipment/:id',
    requireRbac(canDeleteOrScrapEquipmentByPolicy, '删除/移除设备台账'),
    (req, res) => {
      try {
        const { id } = req.params;
        setEquipment(getEquipment().filter(e => e.id !== id));
        res.json({ success: true, message: '设备已安全移除台账' });
      } catch (err: any) {
        res.status(500).json({ success: false, error: err.message });
      }
    }
  );

  // 5. Add repair & maintenance record to an equipment
  app.post(
    '/api/equipment/:id/repair',
    requireRbac(canCreateEquipmentRepair, '登记设备故障报修或维保记录'),
    (req, res) => {
      try {
        const { id } = req.params;
        const equipmentList = [...getEquipment()];
        const eqIdx = equipmentList.findIndex(e => e.id === id);
        if (eqIdx === -1) {
          return res.status(404).json({ success: false, error: '设备未找到' });
        }
        const equip = {
          ...equipmentList[eqIdx],
          repairRecords: [...(equipmentList[eqIdx].repairRecords || [])],
          statusLogs: [...(equipmentList[eqIdx].statusLogs || [])]
        };

        const repairTypeStr = req.body.repairType || '紧急故障维修';
        const isSporadic = repairTypeStr.includes('零修') || repairTypeStr.includes('零星');
        const isPm = repairTypeStr.includes('保养') || repairTypeStr.includes('巡检');
        const prefix = isSporadic ? 'SPO' : isPm ? 'PM' : 'REP';
        const totalRepairsCount = equipmentList.reduce(
          (acc, eq) => acc + (eq.repairRecords?.length || 0),
          0
        );
        const generatedCode = `WO-${prefix}-2026-${String(546 + totalRepairsCount).padStart(4, '0')}`;
        const workOrderId = req.body.workOrderId || generatedCode;

        const nowStr = new Date().toISOString().replace('T', ' ').slice(0, 16);
        const reportTimeStr = req.body.faultDate
          ? String(req.body.faultDate).length <= 10
            ? `${String(req.body.faultDate).trim()} ${new Date().toTimeString().slice(0, 5)}`
            : String(req.body.faultDate).replace('T', ' ').slice(0, 16)
          : nowStr;
        const isCompleted = req.body.status === '已完成';
        const normalizedCost = normalizeYuanExact(req.body.cost || 0);

        const repairRecord: RepairRecord = {
          id: workOrderId,
          equipmentId: equip.id,
          equipmentName: equip.name,
          equipmentSn: equip.sn,
          faultDate: req.body.faultDate || new Date().toISOString().split('T')[0],
          repairType: repairTypeStr,
          faultDescription: req.body.faultDescription || '设备报修问题描述',
          technician: req.body.technician || '待调度指派工程师',
          cost: normalizedCost,
          partsReplaced: req.body.partsReplaced || '无',
          resolution: req.body.resolution || '已提交临床报修，进入全院调度闭环池等待派工处理。',
          status: req.body.status || '处理中',
          completionDate: isCompleted ? new Date().toISOString().split('T')[0] : undefined,
          department: equip.department,
          reporterName: req.body.reporterName || req.body.technician || '临床医护',
          reporterPhone: req.body.reporterPhone || '',
          source: 'manual_repair',
          workOrderId
        } as any;

        equip.repairRecords.unshift(repairRecord);
        equip.repairCount = equip.repairRecords.length;

        if (req.body.updateEquipmentStatus && req.body.newEquipmentStatus) {
          const oldStatus = equip.status;
          const newStatus: EquipmentStatus = req.body.newEquipmentStatus;
          equip.status = newStatus;
          if (newStatus === '故障待修') {
            equip.lastFaultReason = repairRecord.faultDescription;
          } else if (newStatus === '正常运行') {
            equip.lastFaultReason = undefined;
            equip.lastMaintenanceDate =
              req.body.faultDate || new Date().toISOString().split('T')[0];
          }

          equip.statusLogs.unshift({
            id: `LOG-${Date.now()}`,
            equipmentId: equip.id,
            oldStatus,
            newStatus,
            reason: `登记${repairRecord.repairType}: ${repairRecord.faultDescription}`,
            operator: repairRecord.technician,
            timestamp: new Date().toLocaleString('zh-CN', { hour12: false })
          });
        } else if (isPm) {
          equip.lastMaintenanceDate =
            req.body.faultDate || new Date().toISOString().split('T')[0];
        }

        equipmentList[eqIdx] = equip;

        const newWorkOrder = {
          id: workOrderId,
          equipmentId: equip.id,
          equipmentName: equip.name,
          equipmentModel: equip.model || '标准型号',
          equipmentSn: equip.sn || '',
          internalNo: equip.internalNo || '',
          category: equip.category || '通用医疗器械',
          department: equip.department,
          location: equip.location || `${equip.department} 诊疗室`,
          reporterName: req.body.reporterName || req.body.technician || '临床医护',
          reporterPhone: req.body.reporterPhone || '',
          reportTime: reportTimeStr,
          priority: req.body.priority || (repairTypeStr.includes('急') ? 'P1_CRITICAL' : 'P2_URGENT'),
          workOrderType: isPm ? 'preventive_pm' : 'emergency_breakdown',
          faultDescription: repairRecord.faultDescription,
          status: isCompleted ? 'closed' : 'pending_dispatch',
          biomedicalGroup: determineBiomedicalGroup(equip.department, equip.name),
          source: 'manual_repair',
          partsReplaced: [],
          totalRepairCost: normalizedCost,
          totalDowntimeHours: 0.2,
          slaResponseLimitMinutes: repairTypeStr.includes('急') ? 15 : 30,
          slaRepairLimitHours: repairTypeStr.includes('急') ? 2 : 4,
          isSlaResponseMet: false,
          isSlaRepairMet: false
        };

        const workOrders = [...getWorkOrders()];
        const existingWoIdx = workOrders.findIndex(o => o.id === workOrderId);
        if (existingWoIdx >= 0) {
          workOrders[existingWoIdx] = { ...workOrders[existingWoIdx], ...newWorkOrder };
        } else {
          workOrders.unshift(newWorkOrder);
        }

        setEquipment(equipmentList);
        setWorkOrders(workOrders);
        res.json({ success: true, data: equip, repairRecord, workOrder: newWorkOrder });
      } catch (err: any) {
        res.status(500).json({ success: false, error: err.message });
      }
    }
  );

  // 6. Quick status change (with automatic fault clearance & repair completion)
  app.put(
    '/api/equipment/:id/status',
    requireRbac(canChangeEquipmentStatusByPolicy, '变更设备运行状态'),
    (req, res) => {
      try {
        const { id } = req.params;
        const { newStatus, reason, operator } = req.body;
        const equipmentList = [...getEquipment()];
        const eqIdx = equipmentList.findIndex(e => e.id === id);
        if (eqIdx === -1) {
          return res.status(404).json({ success: false, error: '设备未找到' });
        }

        const equip = {
          ...equipmentList[eqIdx],
          repairRecords: [...(equipmentList[eqIdx].repairRecords || [])],
          statusLogs: [...(equipmentList[eqIdx].statusLogs || [])]
        };
        const oldStatus = equip.status;
        equip.status = newStatus;

        if (oldStatus === '故障待修' && newStatus === '正常运行') {
          equip.lastFaultReason = undefined;
          const today = new Date().toISOString().split('T')[0];
          if (equip.repairRecords.length > 0) {
            equip.repairRecords = equip.repairRecords.map(r => {
              if (r.status !== '已完成') {
                return {
                  ...r,
                  status: '已完成',
                  completionDate: r.completionDate || today,
                  resolution:
                    r.resolution &&
                    !r.resolution.includes('处理中') &&
                    !r.resolution.includes('等待配件')
                      ? r.resolution
                      : reason || '已完成现场维修排查，通电自检通过，故障排除恢复临床正常运行。'
                };
              }
              return r;
            });
          }
        }

        equip.statusLogs.unshift({
          id: `LOG-${Date.now()}`,
          equipmentId: equip.id,
          oldStatus,
          newStatus,
          reason:
            reason ||
            (oldStatus === '故障待修' && newStatus === '正常运行'
              ? '故障排除恢复正常运行'
              : '状态手工更新'),
          operator: operator || '医工工程师',
          timestamp: new Date().toLocaleString('zh-CN', { hour12: false })
        });

        equipmentList[eqIdx] = equip;
        setEquipment(equipmentList);

        if (oldStatus === '故障待修' && newStatus === '正常运行') {
          let woUpdated = false;
          const nowClose = new Date().toISOString().replace('T', ' ').slice(0, 16);
          const nextWorkOrders = getWorkOrders().map(o => {
            if (o.equipmentId === equip.id && o.status !== 'closed') {
              woUpdated = true;
              return {
                ...o,
                status: 'closed',
                acceptanceTime: o.acceptanceTime || nowClose,
                solutionDescription:
                  reason || o.solutionDescription || '设备故障已修复，恢复正常运行'
              };
            }
            return o;
          });
          if (woUpdated) setWorkOrders(nextWorkOrders);
        }

        const isScrap = String(newStatus).includes('报废');
        const statusOperator = operator || extractRequestUser(req)?.name || '医工工程师';
        void enqueueCaoliaoDomainWriteback({
          scenario: isScrap ? 'loan_scrap' : 'equipment_ledger',
          eventAction: isScrap ? 'equipment_scrapped' : 'eq_status_changed',
          eventLabel: isScrap
            ? '设备报废停用 → 同步草料活码'
            : `状态变更 (${oldStatus} → ${newStatus})`,
          businessEntityId: equip.id,
          businessTitle: `${equip.name} · ${oldStatus} → ${newStatus}`,
          equipmentId: equip.id,
          equipmentName: equip.name,
          equipmentModel: equip.model,
          department: equip.department,
          codeId: equip.codeId,
          rawFields: isScrap
            ? {
                lifecycleAction: `报废停用 (${newStatus})`,
                targetDepartment: equip.department,
                dueOrDisposeDate: new Date().toISOString().slice(0, 10),
                reasonSummary: reason || '经技术鉴定批准报废停用，严禁临床继续使用',
                operatorName: statusOperator
              }
            : {
                changeType: '设备运行状态变更',
                department: equip.department,
                equipmentStatus: String(newStatus),
                changeDiff: `运行状态：${oldStatus} → ${newStatus}${reason ? `（原因：${reason}）` : ''}`,
                calibrationDue: equip.nextCalibrationDate || '',
                operatorName: statusOperator
              },
          subcodeUpdates: {
            department: equip.department,
            name: equip.name
          },
          mobilePreviewLines: [
            {
              label: '状态变更',
              value: `${oldStatus} → ${newStatus}`,
              emphasis: isScrap ? 'danger' : newStatus === '正常运行' ? 'positive' : 'warning'
            },
            { label: '归属科室', value: equip.department },
            { label: '变更原因', value: reason || '院内台账状态同步更新' },
            { label: '操作人员', value: statusOperator }
          ],
          operatorName: statusOperator,
          operatorRole: extractRequestUser(req)?.role || '医学工程科'
        });

        res.json({ success: true, data: equip });
      } catch (err: any) {
        res.status(500).json({ success: false, error: err.message });
      }
    }
  );

  // Dedicated endpoint to resolve equipment fault and restore to 正常运行
  app.post(
    '/api/equipment/:id/resolve-fault',
    requireRbac(canChangeEquipmentStatusByPolicy, '故障修复确认'),
    (req, res) => {
      try {
        const { id } = req.params;
        const { reason, operator, partsReplaced, cost, technician } = req.body;
        const equipmentList = [...getEquipment()];
        const eqIdx = equipmentList.findIndex(e => e.id === id);
        if (eqIdx === -1) {
          return res.status(404).json({ success: false, error: '设备未找到' });
        }

        const equip = {
          ...equipmentList[eqIdx],
          repairRecords: [...(equipmentList[eqIdx].repairRecords || [])],
          statusLogs: [...(equipmentList[eqIdx].statusLogs || [])]
        };
        const oldStatus = equip.status;
        equip.status = '正常运行';
        equip.lastFaultReason = undefined;
        const today = new Date().toISOString().split('T')[0];
        const normalizedCost = cost !== undefined ? normalizeYuanExact(cost) : undefined;

        let closedRecord = false;
        if (equip.repairRecords.length > 0) {
          equip.repairRecords = equip.repairRecords.map(r => {
            if (r.status !== '已完成') {
              closedRecord = true;
              return {
                ...r,
                status: '已完成',
                completionDate: today,
                partsReplaced: partsReplaced || r.partsReplaced || '无',
                cost: normalizedCost !== undefined ? normalizedCost : r.cost,
                technician: technician || operator || r.technician,
                resolution: reason || '故障排除定标自检合格，恢复正常运行。'
              };
            }
            return r;
          });
        }

        if (!closedRecord) {
          const totalRepairsCount = equipmentList.reduce(
            (acc, eq) => acc + (eq.repairRecords?.length || 0),
            0
          );
          const standardCode = `WO-REP-2026-${String(546 + totalRepairsCount).padStart(4, '0')}`;
          equip.repairRecords.unshift({
            id: standardCode,
            equipmentId: equip.id,
            equipmentName: equip.name,
            equipmentSn: equip.sn,
            faultDate: today,
            repairType: '紧急故障维修',
            faultDescription: reason || '现场故障排除',
            technician: technician || operator || '医工工程师',
            cost: normalizedCost ?? 0,
            partsReplaced: partsReplaced || '无',
            resolution: reason || '现场检修定标自检通过，故障消除恢复临床使用。',
            status: '已完成',
            completionDate: today
          });
          equip.repairCount = equip.repairRecords.length;
        }

        equip.statusLogs.unshift({
          id: `LOG-${Date.now()}`,
          equipmentId: equip.id,
          oldStatus,
          newStatus: '正常运行',
          reason: reason || '现场检修定标自检通过，故障排除恢复正常运行',
          operator: operator || technician || '医工工程师',
          timestamp: new Date().toLocaleString('zh-CN', { hour12: false })
        });

        equipmentList[eqIdx] = equip;
        setEquipment(equipmentList);

        let woClosed = false;
        const nowCloseStr = new Date().toISOString().replace('T', ' ').slice(0, 16);
        const nextWorkOrders = getWorkOrders().map(o => {
          if (o.equipmentId === equip.id && o.status !== 'closed') {
            woClosed = true;
            return {
              ...o,
              status: 'closed',
              acceptanceTime: o.acceptanceTime || nowCloseStr,
              solutionDescription:
                reason || o.solutionDescription || '故障排除定标自检合格，恢复正常运行',
              totalRepairCost:
                normalizedCost !== undefined ? normalizedCost : o.totalRepairCost || 0
            };
          }
          return o;
        });
        if (woClosed) setWorkOrders(nextWorkOrders);

        res.json({ success: true, data: equip });
      } catch (err: any) {
        res.status(500).json({ success: false, error: err.message });
      }
    }
  );

  // Complete / update a specific repair ticket
  app.put(
    '/api/equipment/:id/repair/:repairId',
    requireRbac(canOperateEquipmentMaintenance, '更新设备单次维修记录'),
    (req, res) => {
      try {
        const { id, repairId } = req.params;
        const { status, resolution, partsReplaced, cost, technician, restoreEquipmentStatus } =
          req.body;
        const equipmentList = [...getEquipment()];
        const eqIdx = equipmentList.findIndex(e => e.id === id);
        if (eqIdx === -1) {
          return res.status(404).json({ success: false, error: '设备未找到' });
        }

        const equip = {
          ...equipmentList[eqIdx],
          repairRecords: [...(equipmentList[eqIdx].repairRecords || [])],
          statusLogs: [...(equipmentList[eqIdx].statusLogs || [])]
        };
        const recIdx = equip.repairRecords.findIndex(r => r.id === repairId);
        if (recIdx === -1) {
          return res.status(404).json({ success: false, error: '维修记录未找到' });
        }

        const normalizedCost = cost !== undefined ? normalizeYuanExact(cost) : undefined;
        const record: RepairRecord = { ...equip.repairRecords[recIdx] };
        if (status) record.status = status;
        if (resolution) record.resolution = resolution;
        if (partsReplaced !== undefined) record.partsReplaced = partsReplaced;
        if (normalizedCost !== undefined) record.cost = normalizedCost;
        if (technician) record.technician = technician;
        if (record.status === '已完成' && !record.completionDate) {
          record.completionDate = new Date().toISOString().split('T')[0];
        }
        equip.repairRecords[recIdx] = record;

        if (
          restoreEquipmentStatus !== false &&
          record.status === '已完成' &&
          equip.status === '故障待修'
        ) {
          const oldStatus = equip.status;
          equip.status = '正常运行';
          equip.lastFaultReason = undefined;
          equip.statusLogs.unshift({
            id: `LOG-${Date.now()}`,
            equipmentId: equip.id,
            oldStatus,
            newStatus: '正常运行',
            reason: `完成维修工单 [${record.id}]：${record.resolution || '故障排除并恢复正常运行'}`,
            operator: record.technician || '医工工程师',
            timestamp: new Date().toLocaleString('zh-CN', { hour12: false })
          });
        }

        equipmentList[eqIdx] = equip;
        setEquipment(equipmentList);

        if (record.status === '已完成') {
          let woMatched = false;
          const nowCloseStr = new Date().toISOString().replace('T', ' ').slice(0, 16);
          const nextWorkOrders = getWorkOrders().map(o => {
            const isMatch =
              o.id === repairId ||
              o.id === (record as any).workOrderId ||
              ((record as any).recordNo && o.caoliaoRecordNo === (record as any).recordNo) ||
              repairId === `REP-${o.id}`;
            if (isMatch && o.status !== 'closed') {
              woMatched = true;
              return {
                ...o,
                status: 'closed',
                acceptanceTime: o.acceptanceTime || nowCloseStr,
                solutionDescription:
                  resolution || o.solutionDescription || '维修记录已完成闭环',
                totalRepairCost:
                  normalizedCost !== undefined ? normalizedCost : o.totalRepairCost || 0
              };
            }
            return o;
          });
          if (woMatched) setWorkOrders(nextWorkOrders);
        }

        res.json({ success: true, data: equip, repairRecord: record });
      } catch (err: any) {
        res.status(500).json({ success: false, error: err.message });
      }
    }
  );
}
