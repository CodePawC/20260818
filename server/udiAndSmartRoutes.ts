import express from 'express';
import {
  MedicalEquipment,
  SmartManagementRatingMetric,
  HisPacsLinkageRecord
} from '../src/types';
import { DedicatedConsumableMaster, HostConsumableBindingRecord } from '../src/types/udiTypes';
import { parseUdiBarcode, verifyConsumableHostCompatibility } from '../src/utils/udiParser';
import { DEFAULT_FLOOR_TOPOLOGY, PRESET_EMERGENCY_SCENARIOS } from '../src/utils/smartManagementData';
import {
  UserIdentityLike,
  canChangeEquipmentStatusByPolicy,
  canManageMasterDataByPolicy,
  canManageSystemOpsByPolicy
} from '../src/utils/rbacPolicy';

export interface UdiAndSmartRoutesDeps {
  requireRbac: (
    predicate: (u: UserIdentityLike | null | undefined) => boolean,
    actionLabel: string
  ) => express.RequestHandler;
  getEquipment: () => MedicalEquipment[];
  setEquipment: (next: MedicalEquipment[]) => void;
  getUdiConsumables: () => DedicatedConsumableMaster[];
  getUdiBindings: () => HostConsumableBindingRecord[];
  setUdiBindings: (next: HostConsumableBindingRecord[]) => void;
  getSmartMetrics: () => SmartManagementRatingMetric[];
  setSmartMetrics: (next: SmartManagementRatingMetric[]) => void;
  getHisPacsRecords: () => HisPacsLinkageRecord[];
  setHisPacsRecords: (next: HisPacsLinkageRecord[]) => void;
}

export function registerUdiAndSmartRoutes(
  app: express.Express,
  deps: UdiAndSmartRoutesDeps
): void {
  const {
    requireRbac,
    getEquipment,
    setEquipment,
    getUdiConsumables,
    getUdiBindings,
    setUdiBindings,
    getSmartMetrics,
    setSmartMetrics,
    getHisPacsRecords,
    setHisPacsRecords
  } = deps;

  // ==================== 18. UDI 国家码与专机专耗闭环 API ====================

  app.get('/api/udi/consumables', (_req, res) => {
    const store = getUdiConsumables();
    res.json({ success: true, count: store.length, data: store });
  });

  app.get('/api/udi/bindings', (req, res) => {
    const status = req.query.status as string;
    let list = getUdiBindings();
    if (status && status !== 'all') {
      list = list.filter(b => b.status === status);
    }
    res.json({ success: true, count: list.length, data: list });
  });

  app.post('/api/udi/parse', (req, res) => {
    const { barcode } = req.body;
    if (!barcode) {
      return res.status(400).json({ success: false, error: '条码字符不可为空' });
    }
    const result = parseUdiBarcode(barcode);
    res.json({ success: true, data: result });
  });

  app.post('/api/udi/bindings', (req, res) => {
    const { equipmentId, consumableId, barcode, operatorName, operatorRole } = req.body || {};

    const equip = getEquipment().find(e => e.id === equipmentId);
    if (!equip) {
      return res.status(404).json({ success: false, error: `未找到目标设备 ID: ${equipmentId}` });
    }

    const consumable = getUdiConsumables().find(c => c.id === consumableId);
    if (!consumable) {
      return res.status(404).json({ success: false, error: `未找到专用耗材 ID: ${consumableId}` });
    }

    const parsed = parseUdiBarcode(barcode);
    if (!parsed.isValid) {
      return res.status(400).json({ success: false, error: 'UDI 条码未通过国家规范校验' });
    }

    if (parsed.isExpired) {
      return res
        .status(400)
        .json({ success: false, error: `耗材已于 ${parsed.expirationDate} 过期，严禁上机` });
    }

    const compatibility = verifyConsumableHostCompatibility(equip, consumable);
    if (!compatibility.isCompatible && consumable.mandatoryMatch) {
      return res
        .status(400)
        .json({ success: false, error: `专机白名单阻断: ${compatibility.message}` });
    }

    const newRecord: HostConsumableBindingRecord = {
      id: `BIND-${new Date().toISOString().slice(0, 10).replace(/-/g, '')}-${Math.floor(100 + Math.random() * 900)}`,
      equipmentId: equip.id,
      equipmentName: equip.name,
      equipmentModel: equip.model || '标准型',
      equipmentSn: equip.sn || 'SN-UNKNOWN',
      equipmentInternalNo: equip.internalNo,
      department: equip.department,
      room: equip.location || equip.department,
      consumableId: consumable.id,
      consumableName: consumable.name,
      consumableSpec: consumable.spec,
      consumableBrand: consumable.brand,
      di: parsed.di,
      udiCode: parsed.rawCode,
      lotNumber: parsed.lotNumber || 'LOT-AUTO',
      expirationDate: parsed.expirationDate || '2028-12-31',
      serialNumber: parsed.serialNumber,
      bindingTime: new Date().toISOString().replace('T', ' ').slice(0, 19),
      operatorName: operatorName || '临床值班医护',
      operatorRole: operatorRole || '主管护师',
      compatibilityResult: compatibility.isCompatible ? 'matched_verified' : 'cross_model_allowed',
      verificationMessage: compatibility.message,
      status: 'in_use'
    };

    const nextBindings = [newRecord, ...getUdiBindings()];
    setUdiBindings(nextBindings);

    res.json({
      success: true,
      message: `专机专耗【${consumable.name}】已成功挂靠至【${equip.name}】！`,
      data: newRecord
    });
  });

  app.put('/api/udi/bindings/:id/consume', (req, res) => {
    const { id } = req.params;
    const { patientId, patientName, caseNo, operationRecordNo, doctorInCharge } = req.body || {};
    const nextBindings = [...getUdiBindings()];
    const idx = nextBindings.findIndex(b => b.id === id);
    if (idx === -1) {
      return res.status(404).json({ success: false, error: '未找到该挂靠记录' });
    }

    nextBindings[idx] = {
      ...nextBindings[idx],
      status: 'consumed',
      consumedTime: new Date().toISOString().replace('T', ' ').slice(0, 19),
      patientId: patientId || nextBindings[idx].patientId,
      patientName: patientName || nextBindings[idx].patientName,
      caseNo: caseNo || nextBindings[idx].caseNo,
      operationRecordNo: operationRecordNo || nextBindings[idx].operationRecordNo,
      doctorInCharge: doctorInCharge || nextBindings[idx].doctorInCharge
    };

    setUdiBindings(nextBindings);
    res.json({
      success: true,
      message: '专机耗材已完成病案关联与临床核销！',
      data: nextBindings[idx]
    });
  });

  app.post(
    '/api/udi/batch-quarantine',
    requireRbac(canChangeEquipmentStatusByPolicy, 'UDI批次不良召回紧急锁定'),
    (req, res) => {
      const { lotNumber, recallReason } = req.body || {};
      if (!lotNumber) {
        return res.status(400).json({ success: false, error: '请提供待召回锁定的批次号' });
      }

      let affectedCount = 0;
      const lockedEquipIds: string[] = [];

      const nextBindings = getUdiBindings().map(b => {
        if (b.lotNumber.toLowerCase().includes(String(lotNumber).toLowerCase()) && b.status === 'in_use') {
          affectedCount++;
          lockedEquipIds.push(b.equipmentId);
          return {
            ...b,
            status: 'recalled' as const,
            recallFlag: true,
            recallDate: new Date().toISOString().replace('T', ' ').slice(0, 19),
            recallActionNote: recallReason || '国家药监批次紧急召回锁定'
          };
        }
        return b;
      });

      setUdiBindings(nextBindings);

      if (lockedEquipIds.length > 0) {
        const nextEquipment = getEquipment().map(e => {
          if (lockedEquipIds.includes(e.id)) {
            return {
              ...e,
              status: '故障待修' as const,
              lastFaultReason: `【药监紧急召回】在机专耗涉嫌不良批次 ${lotNumber}，已物理锁定待排查`
            };
          }
          return e;
        });
        setEquipment(nextEquipment);
      }

      res.json({
        success: true,
        message: `成功锁定全院 ${affectedCount} 份在机专耗，已下达紧急停用指令！`,
        affectedCount,
        lockedEquipmentIds: lockedEquipIds
      });
    }
  );

  // ==================== 20. 国家卫健委医院智慧管理评级与HIS/PACS互联 API ====================

  app.get('/api/smart-management/metrics', (_req, res) => {
    try {
      const smartMetricsStore = getSmartMetrics();
      const totalScore = smartMetricsStore.reduce((acc, m) => acc + m.maxScore, 0);
      const actualScore = smartMetricsStore.reduce((acc, m) => acc + m.actualScore, 0);
      const scoreRate = totalScore > 0 ? (actualScore / totalScore) * 100 : 0;

      const levelBreakdown = [1, 2, 3, 4, 5].map(lvl => {
        const items = smartMetricsStore.filter(m => m.level === lvl);
        const max = items.reduce((a, b) => a + b.maxScore, 0);
        const act = items.reduce((a, b) => a + b.actualScore, 0);
        return {
          level: lvl,
          maxScore: max,
          actualScore: act,
          rate: max > 0 ? (act / max) * 100 : 0,
          isPassed: max > 0 && act / max >= 0.85
        };
      });

      let assessedLevel = 1;
      for (const b of levelBreakdown) {
        if (b.isPassed) assessedLevel = b.level;
        else break;
      }
      if (assessedLevel === 3 && levelBreakdown[3].rate >= 80) {
        assessedLevel = 3.8;
      }

      res.json({
        success: true,
        metrics: smartMetricsStore,
        totalScore,
        actualScore,
        scoreRate: scoreRate.toFixed(1),
        assessedLevel,
        levelBreakdown
      });
    } catch (err: any) {
      console.error('[Smart Management Metrics Error]', err);
      res.status(500).json({ success: false, error: err.message });
    }
  });

  app.post(
    '/api/smart-management/metrics',
    requireRbac(
      u => canManageMasterDataByPolicy(u) || canManageSystemOpsByPolicy(u),
      '更新智慧管理评级指标'
    ),
    (req, res) => {
      try {
        const updatedMetric: SmartManagementRatingMetric = req.body;
        if (!updatedMetric || !updatedMetric.id) {
          return res.status(400).json({ success: false, error: '缺少指标ID或指标数据' });
        }

        const nextMetrics = getSmartMetrics().map(m =>
          m.id === updatedMetric.id ? updatedMetric : m
        );
        setSmartMetrics(nextMetrics);

        res.json({
          success: true,
          message: `指标【${updatedMetric.name}】评估结果与佐证材料已更新并持久化保存`,
          metric: updatedMetric,
          metrics: nextMetrics
        });
      } catch (err: any) {
        console.error('[Update Smart Metric Error]', err);
        res.status(500).json({ success: false, error: err.message });
      }
    }
  );

  app.get('/api/smart-management/his-pacs-records', (req, res) => {
    try {
      const { status, modality, department, keyword } = req.query as Record<string, string>;
      const hisPacsRecordsStore = getHisPacsRecords();
      let list = [...hisPacsRecordsStore];

      if (status && status !== 'all') {
        list = list.filter(r => r.reconciliationStatus === status);
      }
      if (modality && modality !== 'all') {
        list = list.filter(r => r.modality === modality);
      }
      if (department && department !== 'all') {
        list = list.filter(r => r.department === department);
      }
      if (keyword) {
        const k = keyword.toLowerCase().trim();
        list = list.filter(
          r =>
            r.equipmentName.toLowerCase().includes(k) ||
            r.examItemName.toLowerCase().includes(k) ||
            r.patientStudyUid.toLowerCase().includes(k) ||
            r.hisChargeCode.toLowerCase().includes(k)
        );
      }

      const totalCount = hisPacsRecordsStore.length;
      const matchedCount = hisPacsRecordsStore.filter(
        r => r.reconciliationStatus === 'matched'
      ).length;
      const unbilledExposureCount = hisPacsRecordsStore.filter(
        r => r.reconciliationStatus === 'unbilled_exposure'
      ).length;
      const billedWithoutPacsCount = hisPacsRecordsStore.filter(
        r => r.reconciliationStatus === 'billed_without_pacs'
      ).length;
      const totalPotentialLoss = hisPacsRecordsStore
        .filter(r => r.reconciliationStatus === 'unbilled_exposure')
        .reduce((sum, r) => sum + Math.abs(r.discrepancyAmount), 0);

      res.json({
        success: true,
        data: list,
        summary: {
          totalCount,
          matchedCount,
          matchRate: totalCount > 0 ? ((matchedCount / totalCount) * 100).toFixed(1) + '%' : '100%',
          unbilledExposureCount,
          billedWithoutPacsCount,
          totalPotentialLoss
        }
      });
    } catch (err: any) {
      console.error('[HIS/PACS Records Query Error]', err);
      res.status(500).json({ success: false, error: err.message });
    }
  });

  app.post('/api/smart-management/simulate-his-pacs', (req, res) => {
    try {
      const {
        equipmentId,
        modality,
        examItemName,
        exposureCount,
        billedFee,
        hisChargeCode,
        injectAnomaly
      } = req.body || {};

      const equipmentStore = getEquipment();
      const equip = equipmentStore.find(e => e.id === equipmentId) ||
        equipmentStore[1] || {
          id: 'EQ-002',
          name: '西门子 64排螺旋CT (SOMATOM Definition AS)',
          department: '医学影像科'
        };

      const nowStr = new Date().toISOString().replace('T', ' ').slice(0, 19);
      const studyUid = `ST-${Date.now().toString().slice(-8)}`;
      const expCount = Number(exposureCount) || 3;
      let effectiveBilledFee = billedFee !== undefined ? Number(billedFee) : 380;
      let recStatus: HisPacsLinkageRecord['reconciliationStatus'] = 'matched';
      let discrepancy = 0;
      let remark = 'HIS/PACS实时同步核验无误，已自动记账入库。';

      if (injectAnomaly === 'leak') {
        effectiveBilledFee = 0;
        recStatus = 'unbilled_exposure';
        discrepancy = -380;
        remark = '【模拟漏费告警】检测到PACS已有影像序列，但HIS未检出划价结算流水，触发拦截补录通知。';
      } else if (injectAnomaly === 'ghost_bill') {
        recStatus = 'billed_without_pacs';
        discrepancy = effectiveBilledFee;
        remark =
          '【模拟异常计费告警】HIS计费成功但PACS未检出设备物理曝光，提示可能为患者中途取消或条码录错。';
      }

      const newRec: HisPacsLinkageRecord = {
        id: `LINK-${Date.now()}`,
        timestamp: nowStr,
        equipmentId: equip.id,
        equipmentName: equip.name,
        department: equip.department,
        modality: (modality as any) || 'CT',
        patientStudyUid: studyUid,
        examItemName: examItemName || '胸部多排螺旋CT平扫',
        hisChargeCode: hisChargeCode || '310201011',
        hisBilledFee: effectiveBilledFee,
        pacsExposureCount: injectAnomaly === 'ghost_bill' ? 0 : expCount,
        actualWorkMinutes: expCount * 3,
        reconciliationStatus: recStatus,
        discrepancyAmount: discrepancy,
        remark
      };

      const nextRecords = [newRec, ...getHisPacsRecords()].slice(0, 100);
      setHisPacsRecords(nextRecords);

      res.json({
        success: true,
        message: `成功模拟注入一条 ${newRec.modality} 诊疗检查业务数据！当前钩稽诊断状态: 【${recStatus}】`,
        record: newRec,
        records: nextRecords
      });
    } catch (err: any) {
      console.error('[Simulate HIS/PACS Error]', err);
      res.status(500).json({ success: false, error: err.message });
    }
  });

  app.get('/api/sandbox/topology', (_req, res) => {
    try {
      const equipmentStore = getEquipment();
      const topology = DEFAULT_FLOOR_TOPOLOGY.map(floor => {
        const deptDevices = equipmentStore.filter(e =>
          floor.departments.some(
            d => (e.department || '').includes(d) || d.includes(e.department || '')
          )
        );
        const running = deptDevices.filter(d => d.status === '正常运行').length;
        const faulty = deptDevices.filter(d => d.status === '故障待修').length;
        const maint = deptDevices.filter(d => d.status === '维护保养中').length;
        const idle = Math.max(0, deptDevices.length - running - faulty - maint);

        return {
          ...floor,
          totalEquipmentCount:
            deptDevices.length > 0 ? deptDevices.length : floor.totalEquipmentCount,
          runningCount: deptDevices.length > 0 ? running : floor.runningCount,
          faultyCount: deptDevices.length > 0 ? faulty : floor.faultyCount,
          idleCount: deptDevices.length > 0 ? idle : floor.idleCount
        };
      });

      res.json({
        success: true,
        topology,
        scenarios: PRESET_EMERGENCY_SCENARIOS,
        totalHospitalEquipment: equipmentStore.length
      });
    } catch (err: any) {
      console.error('[Sandbox Topology Error]', err);
      res.status(500).json({ success: false, error: err.message });
    }
  });
}
