import express from 'express';
import { MedicalEquipment, RepairRecord } from '../src/types';
import { HospitalProjectRecord } from '../src/types/hospitalProjectLedgerTypes';
import { ApprovalApplication } from '../src/types/approvalTypes';
import { BiddingProject } from '../src/types/vendorCollaborationTypes';
import type { CaoliaoDispatchNotifyLog } from '../src/types/caoliaoMemberTypes';
import {
  UserIdentityLike,
  canParticipateDispatchDiscussionByPolicy,
  canDispatchWorkOrderByPolicy,
  canPreDispatchWorkOrderByPolicy,
  canExecuteFieldRepairByPolicy,
  canClinicalAcceptWorkOrderByPolicy,
  canOperateProjectLedgerByPolicy
} from '../src/utils/rbacPolicy';
import {
  evaluateWorkOrderAuditGate,
  isWorkOrderPaid,
  resolveProcurementMode,
  PROCUREMENT_MODE_META
} from '../src/utils/complianceAuditEngine';
import {
  yuanToFen,
  fenToYuan,
  fenToYuanString,
  multiplyYuanByQtyExact,
  normalizeYuanExact
} from '../src/utils/moneyPrecision';
import { buildWorkOrderWritebackInput } from './caoliaoWritebackEngine';
import type { BusinessAuditEngine } from './businessAuditEngine';

export interface WorkOrderRouterDeps {
  isDemoMode: boolean;
  hasCaoliaoDbHost: () => boolean;
  getLastCaoliaoRdsSyncMs: () => number;
  syncCaoliaoRdsTables: (options?: {
    limitPerTable?: number;
    suppressAlert?: boolean;
  }) => Promise<any>;
  reconcileLogsAndWorkOrders: () => { mergedPairs: Array<{ primaryRecordNo: string; followupRecordNo: string }> };
  parseComparableTime: (val?: any) => number;
  determineBiomedicalGroup: (dName: string, eName: string) => string;
  normalizeCaoliaoRecNo: (val: any) => string;
  isCaoliaoPairExcluded: (primaryKey: string, followupKey: string) => boolean;
  isCaoliaoMaintenanceResolved: (logOrMeta: any) => boolean;
  collectSafeMediaUrls: (...sources: any[]) => string[];
  computeRealDowntimeHours: (reportTime?: string, endTime?: string, fallback?: number) => number;
  findMatchedEquipmentForRecord: (
    equipmentId?: string | null,
    codeId?: string | null,
    sn?: string | null
  ) => MedicalEquipment | undefined;
  syncEquipmentRepairState: (
    matchedEq: any,
    primaryOrder: any,
    absorbedFollowupRecNos?: string[]
  ) => boolean;
  applyCaoliaoFollowupMerge: (
    primaryOrder: any,
    followupMeta: any,
    options?: { mode?: 'auto' | 'manual'; operator?: string }
  ) => { equipDirty: boolean; logsDirty: boolean };
  createAndBroadcastEngineerDispatchNotice: (
    workOrder: any,
    options: {
      isPreDispatch?: boolean;
      engineerId?: string;
      engineerName?: string;
      dispatcherName?: string;
      notes?: string;
      isOutsourced?: boolean;
      externalPartner?: string;
    }
  ) => any;
  acknowledgeDispatchNoticesForWorkOrder: (
    workOrderId: string,
    userName?: string,
    userId?: string
  ) => void;
  executeCaoliaoDispatchNotifyCallback: (params: any) => Promise<{ log: CaoliaoDispatchNotifyLog | null }>;
  requireRbac: (
    checkFn: (user: UserIdentityLike | null) => boolean,
    actionLabel: string
  ) => express.RequestHandler;
  extractRequestUser: (req: express.Request) => UserIdentityLike | null;
  getWorkOrders: () => any[];
  setWorkOrders: (next: any[]) => void;
  getEquipment: () => MedicalEquipment[];
  setEquipment: (next: MedicalEquipment[]) => void;
  getCaoliaoWebhookLogs: () => any[];
  setCaoliaoWebhookLogs: (next: any[]) => void;
  getCaoliaoMergeExclusions: () => any[];
  setCaoliaoMergeExclusions: (next: any[]) => void;
  getMergedProjectLedger: () => HospitalProjectRecord[];
  upsertDynamicProjectRecord: (record: HospitalProjectRecord) => HospitalProjectRecord;
  upsertProjectFromWorkOrderServer: (
    workOrder: any,
    opts: {
      stage: 'dispatch' | 'field_operation' | 'manual';
      operatorName?: string;
      estimatedAmount?: number;
      hasCost?: boolean;
    }
  ) => HospitalProjectRecord;
  upsertVendorCollabFromWorkOrder: (workOrder: any, operatorName?: string) => any;
  getApprovals: () => ApprovalApplication[];
  getVendorCollabOrders: () => any[];
  getBiddingProjects: () => BiddingProject[];
  enqueueCaoliaoDomainWriteback: (input: any) => Promise<any>;
  issueSparePartForWorkOrder?: (params: {
    partId: string;
    quantity: number;
    workOrderId: string;
    equipmentId?: string;
    equipmentName?: string;
    equipmentSn?: string;
    department?: string;
    operatorId: string;
    operatorName: string;
    remarks?: string;
  }) =>
    | { ok: true; part: any; transaction: any; lowStockAlert: boolean }
    | { ok: false; error: string; statusCode?: number };
  audit?: BusinessAuditEngine;
}

export function registerWorkOrderRoutes(
  app: express.Express,
  deps: WorkOrderRouterDeps
): void {
  const {
    isDemoMode,
    hasCaoliaoDbHost,
    getLastCaoliaoRdsSyncMs,
    syncCaoliaoRdsTables,
    reconcileLogsAndWorkOrders,
    parseComparableTime,
    determineBiomedicalGroup,
    normalizeCaoliaoRecNo,
    isCaoliaoPairExcluded,
    isCaoliaoMaintenanceResolved,
    collectSafeMediaUrls,
    computeRealDowntimeHours,
    findMatchedEquipmentForRecord,
    syncEquipmentRepairState,
    applyCaoliaoFollowupMerge,
    createAndBroadcastEngineerDispatchNotice,
    acknowledgeDispatchNoticesForWorkOrder,
    executeCaoliaoDispatchNotifyCallback,
    requireRbac,
    extractRequestUser,
    getWorkOrders,
    setWorkOrders,
    getEquipment,
    setEquipment,
    getCaoliaoWebhookLogs,
    setCaoliaoWebhookLogs,
    getCaoliaoMergeExclusions,
    setCaoliaoMergeExclusions,
    getMergedProjectLedger,
    upsertDynamicProjectRecord,
    upsertProjectFromWorkOrderServer,
    upsertVendorCollabFromWorkOrder,
    getApprovals,
    getVendorCollabOrders,
    getBiddingProjects,
    enqueueCaoliaoDomainWriteback,
    issueSparePartForWorkOrder,
    audit
  } = deps;

  // 跨模块闭环辅助：将工单领用的备品备件明细与维修费用自动归集至单机台账维修履历
  const syncWorkOrderCostToEquipment = (
    order: any,
    options: { isCompleted?: boolean; operatorName?: string; completionDate?: string } = {}
  ): MedicalEquipment | null => {
    if (!order?.equipmentId) return null;
    const equipmentList = [...getEquipment()];
    const eqIdx = equipmentList.findIndex(e => e.id === order.equipmentId);
    if (eqIdx === -1) return null;

    const targetEq = equipmentList[eqIdx];
    const rawParts = Array.isArray(order.partsReplaced)
      ? order.partsReplaced
      : Array.isArray(order.partsUsed)
        ? order.partsUsed
        : [];
    const partsUsed = rawParts.filter((p: any) => p?.status !== 'returned');
    const partsCostFen = partsUsed.reduce((sumFen: number, p: any) => {
      const lineTotalFen = yuanToFen(p?.totalPrice);
      if (lineTotalFen > 0) return sumFen + lineTotalFen;
      return (
        sumFen + yuanToFen(multiplyYuanByQtyExact(p?.unitPrice || 0, Number(p?.quantity || 0)))
      );
    }, 0);
    const effectiveCostFen = Math.max(
      yuanToFen(order.totalRepairCost || 0),
      yuanToFen(order.estimatedCost || 0),
      partsCostFen
    );
    const effectiveCost = fenToYuan(effectiveCostFen);
    const partsSummary =
      partsUsed.length > 0
        ? partsUsed
            .map((p: any) => {
              const qty = Number(p?.quantity || 1);
              const subFen =
                yuanToFen(p?.totalPrice) > 0
                  ? yuanToFen(p?.totalPrice)
                  : yuanToFen(multiplyYuanByQtyExact(p?.unitPrice || 0, qty));
              return `${p?.partName || '维修配件'}×${qty}${subFen > 0 ? `(¥${fenToYuanString(subFen)})` : ''}`;
            })
            .join('；')
        : '';

    const records: RepairRecord[] = Array.isArray(targetEq.repairRecords)
      ? [...targetEq.repairRecords]
      : [];
    const matchIdx = records.findIndex(
      r =>
        r.id === `REP-${order.id}` ||
        r.id.includes(order.id) ||
        (order.caoliaoRecordNo && (r as any).recordNo === order.caoliaoRecordNo)
    );
    const nowStr =
      options.completionDate || new Date().toISOString().replace('T', ' ').slice(0, 16);
    const nextStatus: '已完成' | '处理中' = options.isCompleted ? '已完成' : '处理中';

    if (matchIdx >= 0) {
      const existing = records[matchIdx];
      records[matchIdx] = {
        ...existing,
        cost: effectiveCost > 0 ? effectiveCost : existing.cost,
        partsReplaced: partsSummary || existing.partsReplaced || '无更换配件',
        technician: order.assignedEngineerName || existing.technician,
        resolution: order.solutionDescription || existing.resolution,
        status: nextStatus,
        completionDate: options.isCompleted ? nowStr.slice(0, 10) : existing.completionDate
      };
    } else if (
      partsUsed.length > 0 ||
      effectiveCost > 0 ||
      options.isCompleted ||
      order.status === 'repaired_pending_acceptance'
    ) {
      const newRec: RepairRecord = {
        id: `REP-${order.id}`,
        equipmentId: targetEq.id,
        equipmentName: targetEq.name,
        equipmentSn: targetEq.sn,
        faultDate: String(order.reportTime || nowStr).slice(0, 10),
        repairType: order.repairMode === 'outsourced' ? '外协维修' : '院内工单维修',
        faultDescription: order.faultDescription || '工单现场维修处置',
        technician: order.assignedEngineerName || options.operatorName || '医工工程师',
        cost: effectiveCost,
        partsReplaced: partsSummary || '无更换配件',
        resolution:
          order.solutionDescription ||
          (options.isCompleted ? '修复并通过临床验收' : '现场维修处理中'),
        status: nextStatus,
        completionDate: options.isCompleted ? nowStr.slice(0, 10) : undefined,
        department: targetEq.department,
        reporterName: order.reporterName
      };
      records.unshift(newRec);
    }

    const updatedEq: MedicalEquipment = {
      ...targetEq,
      repairRecords: records,
      repairCount: records.length
    };
    equipmentList[eqIdx] = updatedEq;
    setEquipment(equipmentList);
    return updatedEq;
  };

  // 1. 医工派工闭环核心 API (统一工单主数据源 + RDS 5秒节流保鲜 + 自愈对账 + 按最新报修时间倒序)
  app.get('/api/work-orders', requireRbac(u => Boolean(u), '读取医工维修派工单池'), async (_req, res) => {
    if (!isDemoMode && hasCaoliaoDbHost() && Date.now() - getLastCaoliaoRdsSyncMs() > 5000) {
      await Promise.race([
        syncCaoliaoRdsTables({ limitPerTable: 30, suppressAlert: false }),
        new Promise(resolve => setTimeout(resolve, 2500))
      ]);
    }
    reconcileLogsAndWorkOrders();

    const sortedOrders = [...getWorkOrders()].sort((a, b) => {
      const timeA = parseComparableTime(a.reportTime);
      const timeB = parseComparableTime(b.reportTime);
      if (timeA !== timeB) return timeB - timeA;
      const numA = parseInt(String(a.caoliaoRecordNo || '').replace(/\D/g, ''), 10) || 0;
      const numB = parseInt(String(b.caoliaoRecordNo || '').replace(/\D/g, ''), 10) || 0;
      if (numA !== numB) return numB - numA;
      return String(b.id || '').localeCompare(String(a.id || ''));
    });

    res.json({ success: true, count: sortedOrders.length, data: sortedOrders });
  });

  // 2. 保存/批量更新工单池数据
  app.post(
    '/api/work-orders/batch-save',
    requireRbac(canParticipateDispatchDiscussionByPolicy, '同步工单池数据'),
    (req, res) => {
      try {
        const { workOrders } = req.body;
        if (Array.isArray(workOrders)) {
          setWorkOrders(workOrders);
          return res.json({
            success: true,
            count: workOrders.length,
            message: '工单池已持久化同步保存'
          });
        }
        res.status(400).json({ success: false, error: 'workOrders 必须为数组' });
      } catch (e: any) {
        res.status(500).json({ success: false, error: e.message });
      }
    }
  );

  // 3. 一键拆分已合并的草料后续维保记录（写持久化豁免表 + 无损还原两张独立工单及设备履历）
  app.post(
    '/api/work-orders/:id/split-caoliao-followup',
    requireRbac(canDispatchWorkOrderByPolicy, '拆分已合并的草料维保工单'),
    (req, res) => {
      try {
        const orderId = String(req.params.id || '').trim();
        const requestedFollowupNo = normalizeCaoliaoRecNo(req.body?.followupRecordNo);
        const reason = String(req.body?.reason || '人工核验后拆分为独立工单').trim().slice(0, 200);
        const operator = String(
          extractRequestUser(req)?.name ||
            (req as any).authUser?.name ||
            req.body?.operatorName ||
            '医工调度主管'
        ).trim();

        const workOrders = [...getWorkOrders()];
        const orderIdx = workOrders.findIndex(o => o.id === orderId);
        if (orderIdx < 0) {
          return res.status(404).json({ success: false, error: `未找到工单 ${orderId}` });
        }
        const primaryOrder = { ...workOrders[orderIdx] };
        const mergedList: any[] = Array.isArray(primaryOrder.mergedFollowupRecords)
          ? primaryOrder.mergedFollowupRecords
          : [];
        if (mergedList.length === 0) {
          return res
            .status(400)
            .json({ success: false, error: '该工单未包含已合并的草料维保记录' });
        }

        const targetMerged = requestedFollowupNo
          ? mergedList.find(m => normalizeCaoliaoRecNo(m.recordNo) === requestedFollowupNo)
          : mergedList[mergedList.length - 1];
        if (!targetMerged) {
          return res
            .status(404)
            .json({ success: false, error: `未在工单 ${orderId} 中找到后续单号 ${requestedFollowupNo}` });
        }

        const fRecNo = normalizeCaoliaoRecNo(targetMerged.recordNo);
        const pRecNo = normalizeCaoliaoRecNo(primaryOrder.caoliaoRecordNo || primaryOrder.id);
        const nowStr = new Date().toISOString().replace('T', ' ').slice(0, 19);

        let exclusions = [...getCaoliaoMergeExclusions()];
        if (!isCaoliaoPairExcluded(pRecNo, fRecNo)) {
          exclusions.push({
            primaryRecordNo: pRecNo,
            followupRecordNo: fRecNo,
            primaryWorkOrderId: primaryOrder.id,
            splitAt: nowStr,
            splitBy: operator,
            reason
          });
          setCaoliaoMergeExclusions(exclusions);
        }

        const snapshot = targetMerged.originalWorkOrderSnapshot;
        const restoredWorkOrderId =
          snapshot?.id || targetMerged.originalWorkOrderId || `WO-CL-${fRecNo}`;
        const restoredFollowupOrder = snapshot
          ? { ...snapshot }
          : {
              id: restoredWorkOrderId,
              equipmentId: primaryOrder.equipmentId,
              equipmentName: primaryOrder.equipmentName,
              equipmentModel: primaryOrder.equipmentModel,
              equipmentSn: primaryOrder.equipmentSn,
              internalNo: primaryOrder.internalNo,
              category: primaryOrder.category,
              department: primaryOrder.department,
              location: primaryOrder.location,
              reporterName: targetMerged.engineerName || '医工工程师',
              reporterPhone: targetMerged.engineerPhone || '',
              reportTime: String(targetMerged.maintenanceTime || nowStr).slice(0, 16),
              priority: 'P3_STANDARD',
              workOrderType: 'emergency_breakdown',
              faultDescription: `【草料扫码单号 ${fRecNo}】${targetMerged.faultDescription || '故障维修记录'}`,
              status: isCaoliaoMaintenanceResolved(targetMerged) ? 'closed' : 'pending_dispatch',
              assignedEngineerName: targetMerged.engineerName || '医工工程师',
              solutionDescription:
                targetMerged.solutionDescription || targetMerged.faultDescription || '',
              acceptanceTime: isCaoliaoMaintenanceResolved(targetMerged)
                ? String(targetMerged.maintenanceTime || nowStr).slice(0, 16)
                : undefined,
              acceptanceStaffName: targetMerged.acceptanceSignature
                ? '科室现场电子签字确认'
                : undefined,
              acceptanceSignature: targetMerged.acceptanceSignature || undefined,
              clinicalFeedback: targetMerged.maintenanceResult
                ? `维保结果：${targetMerged.maintenanceResult}`
                : undefined,
              biomedicalGroup: primaryOrder.biomedicalGroup,
              source: 'caoliao',
              caoliaoRecordId: parseInt(fRecNo.replace(/\D/g, ''), 10) || 0,
              caoliaoRecordNo: fRecNo,
              caoliaoCodeId: targetMerged.codeId || primaryOrder.caoliaoCodeId || '',
              photoUrl: targetMerged.photoUrl || '',
              photoUrls: collectSafeMediaUrls(targetMerged.photoUrl, targetMerged.photoUrls),
              partsReplaced: [],
              totalRepairCost: 0,
              totalDowntimeHours: 0.1,
              slaResponseLimitMinutes: 120,
              slaRepairLimitHours: 24,
              isSlaResponseMet: isCaoliaoMaintenanceResolved(targetMerged),
              isSlaRepairMet: isCaoliaoMaintenanceResolved(targetMerged)
            };

        const remainingMerged = mergedList.filter(
          m => normalizeCaoliaoRecNo(m.recordNo) !== fRecNo
        );
        const remainingFollowupNos = remainingMerged.map(m => normalizeCaoliaoRecNo(m.recordNo));
        const snap = primaryOrder.preMergeStateSnapshot;
        const primaryPhotos = collectSafeMediaUrls(
          primaryOrder.photoUrl,
          ...remainingMerged.map(m => m.photoUrls || m.photoUrl)
        );

        if (remainingMerged.length === 0) {
          primaryOrder.followupCaoliaoRecordNos = [];
          primaryOrder.mergedFollowupRecords = [];
          primaryOrder.status = snap?.status || 'pending_dispatch';
          primaryOrder.totalDowntimeHours = snap?.totalDowntimeHours ?? 0.1;
          primaryOrder.isSlaResponseMet = snap?.isSlaResponseMet ?? false;
          primaryOrder.isSlaRepairMet = snap?.isSlaRepairMet ?? false;
          primaryOrder.assignedEngineerName = snap?.assignedEngineerName;
          primaryOrder.repairAction = snap?.repairAction;
          primaryOrder.solutionDescription = snap?.solutionDescription;
          primaryOrder.repairFinishedTime = snap?.repairFinishedTime;
          primaryOrder.acceptanceTime = snap?.acceptanceTime;
          primaryOrder.acceptanceStaffName = snap?.acceptanceStaffName;
          primaryOrder.acceptanceSignature = snap?.acceptanceSignature;
          primaryOrder.clinicalFeedback = snap?.clinicalFeedback;
          primaryOrder.photoUrls = collectSafeMediaUrls(primaryOrder.photoUrl);
          delete primaryOrder.preMergeStateSnapshot;
        } else {
          const lastRemaining = remainingMerged[remainingMerged.length - 1];
          primaryOrder.followupCaoliaoRecordNos = remainingFollowupNos;
          primaryOrder.mergedFollowupRecords = remainingMerged;
          primaryOrder.photoUrls = primaryPhotos;
          primaryOrder.assignedEngineerName =
            lastRemaining.engineerName || snap?.assignedEngineerName;
          primaryOrder.solutionDescription =
            lastRemaining.solutionDescription || snap?.solutionDescription;
          primaryOrder.repairAction = lastRemaining.solutionDescription || snap?.repairAction;
          primaryOrder.acceptanceSignature =
            lastRemaining.acceptanceSignature || snap?.acceptanceSignature;
          primaryOrder.totalDowntimeHours = computeRealDowntimeHours(
            primaryOrder.reportTime,
            lastRemaining.maintenanceTime,
            0.1
          );
        }

        workOrders[orderIdx] = primaryOrder;
        if (!workOrders.some(o => o.id === restoredFollowupOrder.id)) {
          workOrders.unshift(restoredFollowupOrder);
        }

        const webhookLogs = [...getCaoliaoWebhookLogs()];
        const logIdx = webhookLogs.findIndex(l => normalizeCaoliaoRecNo(l.recordNo) === fRecNo);
        if (logIdx >= 0) {
          const {
            mergedIntoWorkOrderId: _a,
            mergedIntoRecordNo: _b,
            mergeMode: _c,
            mergedAt: _d,
            ...cleanLog
          } = webhookLogs[logIdx];
          webhookLogs[logIdx] = cleanLog;
          setCaoliaoWebhookLogs(webhookLogs);
        }

        const matchedEq = findMatchedEquipmentForRecord(
          primaryOrder.equipmentId,
          primaryOrder.caoliaoCodeId,
          primaryOrder.equipmentSn
        );
        if (matchedEq) {
          const repList: any[] = Array.isArray(matchedEq.repairRecords)
            ? matchedEq.repairRecords
            : [];
          const hasFollowupRec = repList.some(r => normalizeCaoliaoRecNo(r.recordNo) === fRecNo);
          if (!hasFollowupRec) {
            repList.unshift({
              id: targetMerged.recordId
                ? `REP-CL-${targetMerged.recordId}`
                : `REP-${restoredFollowupOrder.id}`,
              equipmentId: matchedEq.id,
              equipmentName: matchedEq.name,
              equipmentSn: matchedEq.sn || '',
              faultDate: targetMerged.maintenanceTime || nowStr,
              repairType: '草料二维码维保记录',
              faultDescription: `【草料单号 ${fRecNo}】${targetMerged.faultDescription || '现场维保'} (填报人: ${targetMerged.engineerName || '医工'})`,
              technician: targetMerged.engineerName || '医工工程师',
              cost: 0,
              partsReplaced: '现场维保',
              resolution:
                targetMerged.solutionDescription || targetMerged.faultDescription || '现场维保完成',
              status: restoredFollowupOrder.status === 'closed' ? '已完成' : '处理中',
              completionDate:
                restoredFollowupOrder.status === 'closed'
                  ? String(targetMerged.maintenanceTime || nowStr).slice(0, 10)
                  : undefined,
              department: matchedEq.department,
              reporterName: targetMerged.engineerName,
              reporterPhone: targetMerged.engineerPhone,
              codeId: targetMerged.codeId || matchedEq.codeId,
              recordNo: fRecNo,
              photoUrl: targetMerged.photoUrl || '',
              photoUrls: collectSafeMediaUrls(targetMerged.photoUrl, targetMerged.photoUrls),
              acceptanceSignature: targetMerged.acceptanceSignature || undefined,
              source: 'caoliao',
              workOrderId: restoredFollowupOrder.id
            });
            matchedEq.repairRecords = repList;
          }
          syncEquipmentRepairState(matchedEq, primaryOrder, remainingFollowupNos);
          setEquipment(getEquipment());
        }

        setWorkOrders(workOrders);

        return res.json({
          success: true,
          message: `已成功拆分草料单号 ${fRecNo} 为独立工单 ${restoredFollowupOrder.id}，主报修单 ${primaryOrder.id} 已恢复，并已登记自动合并豁免。`,
          primaryOrder,
          restoredFollowupOrder,
          exclusionsCount: getCaoliaoMergeExclusions().length
        });
      } catch (e: any) {
        res.status(500).json({ success: false, error: e.message || '拆分工单失败' });
      }
    }
  );

  // 4. 手动关联并合并另一张草料维保工单至目标报修主单
  app.post(
    '/api/work-orders/:id/merge-caoliao-followup',
    requireRbac(canDispatchWorkOrderByPolicy, '手动合并草料维保记录至报修工单'),
    (req, res) => {
      try {
        const primaryId = String(req.params.id || '').trim();
        const followupWorkOrderId = String(req.body?.followupWorkOrderId || '').trim();
        const followupRecordNoInput = normalizeCaoliaoRecNo(req.body?.followupRecordNo);
        const operator = String(
          extractRequestUser(req)?.name ||
            (req as any).authUser?.name ||
            req.body?.operatorName ||
            '医工调度主管'
        ).trim();

        if (!followupWorkOrderId && !followupRecordNoInput) {
          return res
            .status(400)
            .json({ success: false, error: '请指定需要合并的维保工单编号或草料单号' });
        }

        const workOrders = getWorkOrders();
        const primaryOrder = workOrders.find(o => o.id === primaryId);
        if (!primaryOrder) {
          return res.status(404).json({ success: false, error: `未找到主报修工单 ${primaryId}` });
        }

        const followupOrder = workOrders.find(
          o =>
            o.id !== primaryOrder.id &&
            ((followupWorkOrderId && o.id === followupWorkOrderId) ||
              (followupRecordNoInput &&
                normalizeCaoliaoRecNo(o.caoliaoRecordNo) === followupRecordNoInput))
        );
        if (!followupOrder) {
          return res.status(404).json({ success: false, error: '未找到待合并的独立维保工单' });
        }

        const fRecNo = normalizeCaoliaoRecNo(followupOrder.caoliaoRecordNo || followupOrder.id);
        const pRecNo = normalizeCaoliaoRecNo(primaryOrder.caoliaoRecordNo || primaryOrder.id);

        const prevExclusions = getCaoliaoMergeExclusions();
        const nextExclusions = prevExclusions.filter(
          ex =>
            !(
              (normalizeCaoliaoRecNo(ex.primaryRecordNo) === pRecNo ||
                normalizeCaoliaoRecNo(ex.primaryWorkOrderId) ===
                  normalizeCaoliaoRecNo(primaryOrder.id)) &&
              normalizeCaoliaoRecNo(ex.followupRecordNo) === fRecNo
            )
        );
        if (nextExclusions.length !== prevExclusions.length) {
          setCaoliaoMergeExclusions(nextExclusions);
        }

        const webhookLogs = getCaoliaoWebhookLogs();
        const relatedLog = webhookLogs.find(l => normalizeCaoliaoRecNo(l.recordNo) === fRecNo);
        const isResolved =
          followupOrder.status === 'closed' ||
          (relatedLog ? isCaoliaoMaintenanceResolved(relatedLog) : true);

        const mergeRes = applyCaoliaoFollowupMerge(
          primaryOrder,
          {
            recordNo: fRecNo,
            originalWorkOrderId: followupOrder.id,
            recordId: relatedLog?.rawPayload?.record_id
              ? String(relatedLog.rawPayload.record_id)
              : undefined,
            codeId: followupOrder.caoliaoCodeId || relatedLog?.codeId || primaryOrder.caoliaoCodeId,
            maintenanceTime: relatedLog?.rawPayload?.create_time
              ? String(relatedLog.rawPayload.create_time).replace('T', ' ').slice(0, 19)
              : followupOrder.acceptanceTime ||
                followupOrder.reportTime ||
                new Date().toISOString().replace('T', ' ').slice(0, 19),
            engineerName:
              followupOrder.assignedEngineerName || followupOrder.reporterName || '医工工程师',
            engineerPhone:
              followupOrder.assignedEngineerPhone || followupOrder.reporterPhone || '',
            maintenanceProject: relatedLog?.rawPayload?.maintenanceProject || '故障维修',
            faultDescription: String(followupOrder.faultDescription || '').replace(
              /^【草料扫码单号\s+[^】]+】\s*/,
              ''
            ),
            solutionDescription:
              followupOrder.solutionDescription ||
              followupOrder.repairAction ||
              relatedLog?.rawPayload?.solutionDescription ||
              followupOrder.faultDescription ||
              '',
            maintenanceResult:
              relatedLog?.rawPayload?.maintenanceResult ||
              String(followupOrder.clinicalFeedback || '').replace(/^维保结果：/, '') ||
              (isResolved ? '完好待用' : '处理中'),
            photoUrl: followupOrder.photoUrl || relatedLog?.photoUrl || '',
            photoUrls: collectSafeMediaUrls(
              followupOrder.photoUrl,
              followupOrder.photoUrls,
              relatedLog?.photoUrl,
              relatedLog?.rawPayload?.photoUrls
            ),
            acceptanceSignature:
              followupOrder.acceptanceSignature ||
              relatedLog?.rawPayload?.acceptanceSignature ||
              '',
            isResolved,
            originalWorkOrderSnapshot: JSON.parse(JSON.stringify(followupOrder))
          },
          { mode: 'manual', operator }
        );

        setWorkOrders(getWorkOrders());
        if (mergeRes.equipDirty) setEquipment(getEquipment());
        if (mergeRes.logsDirty) setCaoliaoWebhookLogs(getCaoliaoWebhookLogs());

        return res.json({
          success: true,
          message: `已将维保单 ${fRecNo}（原 ${followupOrder.id}）手动合并闭环至主报修单 ${primaryOrder.id}（真实停机 ${primaryOrder.totalDowntimeHours}h）。`,
          data: primaryOrder,
          removedWorkOrderId: followupOrder.id
        });
      } catch (e: any) {
        res.status(500).json({ success: false, error: e.message || '手动合并工单失败' });
      }
    }
  );

  // 5. 手动触发全量存量草料「报修 → 故障维修维保」智能对账合并
  app.post(
    '/api/caoliao/reconcile-followups',
    requireRbac(canDispatchWorkOrderByPolicy, '执行草料报修与维保记录全量智能对账'),
    (_req, res) => {
      try {
        const result = reconcileLogsAndWorkOrders();
        const totalMergedOrders = getWorkOrders().filter(
          o => Array.isArray(o.followupCaoliaoRecordNos) && o.followupCaoliaoRecordNos.length > 0
        ).length;
        const exclusionsCount = getCaoliaoMergeExclusions().length;
        return res.json({
          success: true,
          newlyMergedCount: result.mergedPairs.length,
          mergedPairs: result.mergedPairs,
          totalMergedOrders,
          exclusionsCount,
          message:
            result.mergedPairs.length > 0
              ? `智能对账完成：本次自动合并闭环 ${result.mergedPairs.length} 对割裂记录（${result.mergedPairs.map(p => `${p.primaryRecordNo}←${p.followupRecordNo}`).join('、')}），全院累计已合并 ${totalMergedOrders} 笔闭环工单。`
              : `智能对账完成：当前无新增割裂记录，全院已闭环合并 ${totalMergedOrders} 笔双单号工单，人工拆分豁免 ${exclusionsCount} 对。`
        });
      } catch (e: any) {
        res.status(500).json({ success: false, error: e.message || '智能对账执行失败' });
      }
    }
  );

  // 6. 预派工/拟定工程师暂存接口 (Pre-Dispatch Staging for Internal Discussion)
  app.post(
    '/api/work-orders/:id/pre-dispatch',
    requireRbac(canPreDispatchWorkOrderByPolicy, '预派工拟定工程师'),
    async (req, res) => {
      try {
        const { id } = req.params;
        const {
          engineerId,
          engineerName,
          engineerPhone,
          preDispatcherName,
          authorRole,
          notes,
          discussionMessage
        } = req.body;

        const nowStr = new Date().toISOString().replace('T', ' ').slice(0, 16);
        let foundOrder: any = null;
        const estOutsourceCost =
          req.body.estimatedOutsourceCost !== undefined
            ? normalizeYuanExact(req.body.estimatedOutsourceCost)
            : undefined;

        const newDiscussionEntry = {
          id: `DISC-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
          authorName: preDispatcherName || '医工调度中心',
          authorRole: authorRole || '调度员',
          content:
            discussionMessage ||
            `拟定由【${engineerName}】负责本次抢修任务，进入内部讨论确认阶段。${notes ? `拟定说明：${notes}` : ''}`,
          timestamp: nowStr,
          proposedEngineerName: engineerName,
          actionType: 'pre_dispatch'
        };

        let nextWorkOrders = getWorkOrders().map(o => {
          if (o.id === id) {
            const prevDiscussions = Array.isArray(o.internalDiscussions)
              ? o.internalDiscussions
              : [];
            const isOutsourced = req.body.dispatchChannel === 'outsourced';
            foundOrder = {
              ...o,
              status: 'pre_dispatched',
              proposedEngineerId: engineerId,
              proposedEngineerName: engineerName,
              proposedEngineerPhone: engineerPhone,
              preDispatcherName: preDispatcherName || '医工调度中心',
              preDispatchTime: nowStr,
              preDispatchNotes: notes || o.preDispatchNotes || '',
              dispatchChannel: req.body.dispatchChannel || o.dispatchChannel || 'internal',
              externalVendorId: isOutsourced
                ? req.body.externalVendorId ?? o.externalVendorId
                : undefined,
              externalPartner: isOutsourced
                ? req.body.externalPartner ?? o.externalPartner
                : undefined,
              externalVendorShortName: isOutsourced
                ? req.body.externalVendorShortName ?? o.externalVendorShortName
                : undefined,
              externalVendorType: isOutsourced
                ? req.body.externalVendorType ?? o.externalVendorType
                : undefined,
              externalVendorContact: isOutsourced
                ? req.body.externalVendorContact ?? o.externalVendorContact
                : undefined,
              externalVendorPhone: isOutsourced
                ? req.body.externalVendorPhone ?? o.externalVendorPhone
                : undefined,
              externalContractNo: isOutsourced
                ? req.body.externalContractNo ?? o.externalContractNo
                : undefined,
              outsourceServiceMode: isOutsourced
                ? req.body.outsourceServiceMode ?? o.outsourceServiceMode
                : undefined,
              outsourceReason: isOutsourced
                ? req.body.outsourceReason ?? o.outsourceReason
                : undefined,
              estimatedOutsourceCost: isOutsourced
                ? estOutsourceCost ?? o.estimatedOutsourceCost
                : undefined,
              requiresVendorQuote: isOutsourced
                ? req.body.requiresVendorQuote ?? o.requiresVendorQuote
                : undefined,
              internalDiscussions: [...prevDiscussions, newDiscussionEntry]
            };
            return foundOrder;
          }
          return o;
        });

        if (!foundOrder) {
          const isOutsourced = req.body.dispatchChannel === 'outsourced';
          foundOrder = {
            id,
            equipmentId: req.body.equipmentId || '10079',
            equipmentName: req.body.equipmentName || '医疗设备',
            equipmentModel: req.body.equipmentModel || '标准型号',
            equipmentSn: req.body.equipmentSn || 'SN-CAOLIAO',
            internalNo: req.body.internalNo || '',
            category: req.body.category || '通用诊疗类',
            department: req.body.department || '功能检查科',
            location: req.body.location || '诊疗室',
            reporterName: req.body.reporterName || '医护人员',
            reporterPhone: req.body.reporterPhone || '',
            reportTime: req.body.reportTime || nowStr,
            priority: req.body.priority || 'P2_URGENT',
            workOrderType: 'emergency_breakdown',
            faultDescription: req.body.faultDescription || '临床设备故障报修',
            status: 'pre_dispatched',
            biomedicalGroup: req.body.biomedicalGroup || '超声与综合诊疗组',
            source: req.body.source || 'caoliao',
            caoliaoRecordNo: req.body.caoliaoRecordNo || '',
            photoUrl: req.body.photoUrl || '',
            proposedEngineerId: engineerId,
            proposedEngineerName: engineerName,
            proposedEngineerPhone: engineerPhone,
            preDispatcherName: preDispatcherName || '医工调度中心',
            preDispatchTime: nowStr,
            preDispatchNotes: notes || '',
            dispatchChannel: req.body.dispatchChannel || 'internal',
            externalVendorId: isOutsourced ? req.body.externalVendorId : undefined,
            externalPartner: isOutsourced ? req.body.externalPartner : undefined,
            externalVendorShortName: isOutsourced ? req.body.externalVendorShortName : undefined,
            externalVendorType: isOutsourced ? req.body.externalVendorType : undefined,
            externalVendorContact: isOutsourced ? req.body.externalVendorContact : undefined,
            externalVendorPhone: isOutsourced ? req.body.externalVendorPhone : undefined,
            externalContractNo: isOutsourced ? req.body.externalContractNo : undefined,
            outsourceServiceMode: isOutsourced ? req.body.outsourceServiceMode : undefined,
            outsourceReason: isOutsourced ? req.body.outsourceReason : undefined,
            estimatedOutsourceCost: isOutsourced ? estOutsourceCost : undefined,
            requiresVendorQuote: isOutsourced ? req.body.requiresVendorQuote : undefined,
            internalDiscussions: [newDiscussionEntry],
            partsReplaced: [],
            totalRepairCost: 0,
            totalDowntimeHours: 0.1,
            slaResponseLimitMinutes: 30,
            slaRepairLimitHours: 4,
            isSlaResponseMet: false,
            isSlaRepairMet: false
          };
          nextWorkOrders = [foundOrder, ...nextWorkOrders];
        }

        setWorkOrders(nextWorkOrders);

        if (foundOrder.equipmentId) {
          const equipmentList = [...getEquipment()];
          const targetIdx = equipmentList.findIndex(e => e.id === foundOrder.equipmentId);
          if (targetIdx >= 0 && Array.isArray(equipmentList[targetIdx].repairRecords)) {
            const targetEq = equipmentList[targetIdx];
            equipmentList[targetIdx] = {
              ...targetEq,
              repairRecords: targetEq.repairRecords.map(r => {
                if (
                  r.id === `REP-${id}` ||
                  r.id.includes(id) ||
                  (foundOrder.caoliaoRecordNo &&
                    (r as any).recordNo === foundOrder.caoliaoRecordNo)
                ) {
                  const techText =
                    foundOrder.dispatchChannel === 'outsourced' && foundOrder.externalPartner
                      ? `拟定外协: ${foundOrder.externalVendorShortName || foundOrder.externalPartner} / 监护:${engineerName}`
                      : `拟定: ${engineerName} (内部确认中)`;
                  return { ...r, technician: techText, status: '处理中' };
                }
                return r;
              })
            };
            setEquipment(equipmentList);
          }
        }

        const preDispatchNotice = createAndBroadcastEngineerDispatchNotice(foundOrder, {
          isPreDispatch: true,
          engineerId,
          engineerName,
          dispatcherName: preDispatcherName || extractRequestUser(req)?.name || '医工调度中心',
          notes,
          isOutsourced: foundOrder.dispatchChannel === 'outsourced',
          externalPartner: foundOrder.externalPartner
        });

        let caoliaoNotifyLog: CaoliaoDispatchNotifyLog | null = null;
        if (req.body?.caoliaoNotifyConfig?.enabled) {
          try {
            const cbRes = await executeCaoliaoDispatchNotifyCallback({
              workOrder: foundOrder,
              triggerStage: 'pre_dispatch',
              operatorName: preDispatcherName || extractRequestUser(req)?.name || '医工调度中心',
              isOutsourced: foundOrder.dispatchChannel === 'outsourced',
              externalPartner: foundOrder.externalPartner,
              notes,
              notifyConfig: req.body.caoliaoNotifyConfig
            });
            caoliaoNotifyLog = cbRes.log;
          } catch (cbErr) {
            console.warn('[CaoliaoDispatchNotify] pre-dispatch callback warning:', cbErr);
          }
        }

        res.json({
          success: true,
          message: `已暂存预派工并拟定工程师【${engineerName}】，已同步推送协同提醒。`,
          order: foundOrder,
          data: foundOrder,
          dispatchNotice: preDispatchNotice,
          caoliaoNotifyLog
        });
      } catch (e: any) {
        res.status(500).json({ success: false, error: e.message });
      }
    }
  );

  // 7. 派工内部讨论记录添加接口
  app.post(
    '/api/work-orders/:id/discussion',
    requireRbac(canParticipateDispatchDiscussionByPolicy, '提交派工内部技术讨论'),
    (req, res) => {
      try {
        const { id } = req.params;
        const { authorName, authorRole, content, proposedEngineerName } = req.body;
        if (!content || !String(content).trim()) {
          return res.status(400).json({ success: false, error: '讨论内容不能为空' });
        }

        const nowStr = new Date().toISOString().replace('T', ' ').slice(0, 16);
        const entry = {
          id: `DISC-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
          authorName: authorName || '医工调度员',
          authorRole: authorRole || '调度确认人员',
          content: String(content).trim(),
          timestamp: nowStr,
          proposedEngineerName,
          actionType: 'discussion'
        };

        let foundOrder: any = null;
        const nextWorkOrders = getWorkOrders().map(o => {
          if (o.id === id) {
            const prevDiscussions = Array.isArray(o.internalDiscussions)
              ? o.internalDiscussions
              : [];
            foundOrder = {
              ...o,
              internalDiscussions: [...prevDiscussions, entry]
            };
            return foundOrder;
          }
          return o;
        });

        if (!foundOrder) {
          return res.status(404).json({ success: false, error: '未找到对应派工单据' });
        }

        setWorkOrders(nextWorkOrders);
        res.json({ success: true, entry, order: foundOrder, data: foundOrder });
      } catch (e: any) {
        res.status(500).json({ success: false, error: e.message });
      }
    }
  );

  // 8. 正式派工调度执行接口 (Dispatch Assign)
  app.post(
    '/api/work-orders/:id/dispatch',
    requireRbac(canDispatchWorkOrderByPolicy, '确认正式下发派工工单'),
    async (req, res) => {
      try {
        const { id } = req.params;
        const {
          engineerId,
          engineerName,
          engineerPhone,
          dispatcherName,
          notes,
          dispatchChannel,
          externalVendorId,
          externalPartner,
          externalVendorShortName,
          externalVendorType,
          externalVendorContact,
          externalVendorPhone,
          externalContractNo,
          outsourceServiceMode,
          outsourceReason,
          estimatedOutsourceCost,
          requiresVendorQuote,
          syncToVendorPortal,
          hasCost,
          estimatedCost,
          costTriggerStage,
          autoCreateProjectLedger
        } = req.body;

        const isOutsourced =
          dispatchChannel === 'outsourced' ||
          Boolean(externalPartner && String(externalPartner).trim());
        const effectiveChannel = isOutsourced ? 'outsourced' : 'internal';
        const numericEstimatedCost = normalizeYuanExact(
          estimatedCost ?? estimatedOutsourceCost ?? 0
        );
        const normalizedOutsourceCost =
          estimatedOutsourceCost !== undefined
            ? normalizeYuanExact(estimatedOutsourceCost)
            : undefined;
        const effectiveHasCost = Boolean(
          hasCost === true ||
            numericEstimatedCost > 0 ||
            (isOutsourced &&
              (outsourceServiceMode === 'single_paid_quote' ||
                outsourceServiceMode === 'factory_return'))
        );
        const computedRequiredMode = resolveProcurementMode(
          effectiveHasCost,
          numericEstimatedCost
        );
        const nowStr = new Date().toISOString().replace('T', ' ').slice(0, 16);
        let foundOrder: any = null;

        const confirmDiscussionEntry = {
          id: `DISC-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
          authorName: dispatcherName || '医工调度中心',
          authorRole: '调度签发人',
          content: isOutsourced
            ? `已完成内部核准，正式下发【外协协同派工单】至【${externalPartner}】（监护医工：${engineerName}）${effectiveHasCost ? `，判定产生费用（预估 ¥${numericEstimatedCost.toLocaleString()} · ${PROCUREMENT_MODE_META[computedRequiredMode].shortLabel}）并自动立项` : '（零费用合同覆盖）'}。${notes ? `指令：${notes}` : ''}`
            : `已完成内部讨论与方案确认，正式下发派工工单给责任工程师【${engineerName}】${effectiveHasCost ? `，判定产生费用（预估 ¥${numericEstimatedCost.toLocaleString()} · ${PROCUREMENT_MODE_META[computedRequiredMode].shortLabel}）并自动立项` : ''}。${notes ? `指令：${notes}` : ''}`,
          timestamp: nowStr,
          proposedEngineerName: engineerName,
          actionType: 'confirm_dispatch'
        };

        const resolvedVendorOrderId = isOutsourced
          ? `EXT-${String(id).replace(/[^A-Za-z0-9]/g, '').slice(-10)}`
          : undefined;
        const shouldRequireQuote =
          typeof requiresVendorQuote === 'boolean'
            ? requiresVendorQuote
            : outsourceServiceMode === 'single_paid_quote' ||
              outsourceServiceMode === 'factory_return';

        let nextWorkOrders = getWorkOrders().map(o => {
          if (o.id === id) {
            const prevDiscussions = Array.isArray(o.internalDiscussions)
              ? o.internalDiscussions
              : [];
            foundOrder = {
              ...o,
              status: 'dispatched',
              dispatcherName: dispatcherName || '医工调度中心',
              dispatchTime: nowStr,
              dispatchNotes: notes || o.preDispatchNotes || '现场核查并执行安全质控测试',
              assignedEngineerId: engineerId,
              assignedEngineerName: engineerName,
              assignedEngineerPhone: engineerPhone,
              dispatchChannel: effectiveChannel,
              externalVendorId: isOutsourced ? externalVendorId || o.externalVendorId : undefined,
              externalPartner: isOutsourced ? externalPartner || o.externalPartner : undefined,
              externalVendorShortName: isOutsourced
                ? externalVendorShortName || o.externalVendorShortName
                : undefined,
              externalVendorType: isOutsourced
                ? externalVendorType || o.externalVendorType
                : undefined,
              externalVendorContact: isOutsourced
                ? externalVendorContact || o.externalVendorContact
                : undefined,
              externalVendorPhone: isOutsourced
                ? externalVendorPhone || o.externalVendorPhone
                : undefined,
              externalContractNo: isOutsourced
                ? externalContractNo || o.externalContractNo
                : undefined,
              outsourceServiceMode: isOutsourced
                ? outsourceServiceMode || o.outsourceServiceMode || 'single_paid_quote'
                : undefined,
              outsourceReason: isOutsourced ? outsourceReason || o.outsourceReason : undefined,
              estimatedOutsourceCost: isOutsourced
                ? normalizedOutsourceCost ?? o.estimatedOutsourceCost
                : undefined,
              requiresVendorQuote: isOutsourced ? shouldRequireQuote : undefined,
              vendorDispatchTime: isOutsourced ? nowStr : undefined,
              vendorStatus: isOutsourced
                ? shouldRequireQuote
                  ? 'pending_quote'
                  : 'dispatched_to_vendor'
                : undefined,
              linkedVendorOrderId: isOutsourced
                ? o.linkedVendorOrderId || resolvedVendorOrderId
                : undefined,
              hasCost: effectiveHasCost || o.hasCost,
              estimatedCost: numericEstimatedCost > 0 ? numericEstimatedCost : o.estimatedCost,
              costTriggerStage: effectiveHasCost
                ? costTriggerStage || o.costTriggerStage || 'dispatch'
                : o.costTriggerStage,
              requiredComplianceMode: effectiveHasCost
                ? computedRequiredMode
                : o.requiredComplianceMode || 'exempt',
              auditArchiveStatus: effectiveHasCost
                ? o.auditArchiveStatus || 'pending_audit'
                : 'exempt',
              internalDiscussions: [...prevDiscussions, confirmDiscussionEntry]
            };
            return foundOrder;
          }
          return o;
        });

        if (!foundOrder) {
          foundOrder = {
            id,
            equipmentId: req.body.equipmentId || '10079',
            equipmentName: req.body.equipmentName || '医疗设备',
            equipmentModel: req.body.equipmentModel || '标准型号',
            equipmentSn: req.body.equipmentSn || 'SN-CAOLIAO',
            internalNo: req.body.internalNo || '',
            category: req.body.category || '通用诊疗类',
            department: req.body.department || '功能检查科',
            location: req.body.location || '诊疗室',
            reporterName: req.body.reporterName || '医护人员',
            reporterPhone: req.body.reporterPhone || '',
            reportTime: nowStr,
            priority: req.body.priority || 'P2_URGENT',
            workOrderType: 'emergency_breakdown',
            faultDescription: req.body.faultDescription || '临床设备故障报修',
            status: 'dispatched',
            biomedicalGroup: req.body.biomedicalGroup || '急救生命支持技术组',
            source: req.body.source || 'caoliao',
            caoliaoRecordNo: req.body.caoliaoRecordNo || '',
            photoUrl: req.body.photoUrl || '',
            dispatcherName: dispatcherName || '医工调度中心',
            dispatchTime: nowStr,
            dispatchNotes: notes || '',
            assignedEngineerId: engineerId,
            assignedEngineerName: engineerName,
            assignedEngineerPhone: engineerPhone,
            dispatchChannel: effectiveChannel,
            externalVendorId: isOutsourced ? externalVendorId : undefined,
            externalPartner: isOutsourced ? externalPartner : undefined,
            externalVendorShortName: isOutsourced ? externalVendorShortName : undefined,
            externalVendorType: isOutsourced ? externalVendorType : undefined,
            externalVendorContact: isOutsourced ? externalVendorContact : undefined,
            externalVendorPhone: isOutsourced ? externalVendorPhone : undefined,
            externalContractNo: isOutsourced ? externalContractNo : undefined,
            outsourceServiceMode: isOutsourced
              ? outsourceServiceMode || 'single_paid_quote'
              : undefined,
            outsourceReason: isOutsourced ? outsourceReason : undefined,
            estimatedOutsourceCost: isOutsourced ? normalizedOutsourceCost : undefined,
            requiresVendorQuote: isOutsourced ? shouldRequireQuote : undefined,
            vendorDispatchTime: isOutsourced ? nowStr : undefined,
            vendorStatus: isOutsourced
              ? shouldRequireQuote
                ? 'pending_quote'
                : 'dispatched_to_vendor'
              : undefined,
            linkedVendorOrderId: isOutsourced ? resolvedVendorOrderId : undefined,
            hasCost: effectiveHasCost,
            estimatedCost: numericEstimatedCost > 0 ? numericEstimatedCost : undefined,
            costTriggerStage: effectiveHasCost ? costTriggerStage || 'dispatch' : undefined,
            requiredComplianceMode: effectiveHasCost ? computedRequiredMode : 'exempt',
            auditArchiveStatus: effectiveHasCost ? 'pending_audit' : 'exempt',
            internalDiscussions: [confirmDiscussionEntry],
            partsReplaced: [],
            totalRepairCost: 0,
            totalDowntimeHours: 0.1,
            slaResponseLimitMinutes: 30,
            slaRepairLimitHours: 4,
            isSlaResponseMet: true,
            isSlaRepairMet: true
          };
          nextWorkOrders = [foundOrder, ...nextWorkOrders];
        }

        let createdVendorCollabOrder: any = null;
        if (isOutsourced && syncToVendorPortal !== false) {
          createdVendorCollabOrder = upsertVendorCollabFromWorkOrder(
            foundOrder,
            dispatcherName || '医工调度中心'
          );
          if (
            createdVendorCollabOrder &&
            foundOrder.linkedVendorOrderId !== createdVendorCollabOrder.id
          ) {
            foundOrder.linkedVendorOrderId = createdVendorCollabOrder.id;
            nextWorkOrders = nextWorkOrders.map(o => (o.id === id ? foundOrder : o));
          }
        }

        let linkedProject: HospitalProjectRecord | null = null;
        if ((effectiveHasCost || isWorkOrderPaid(foundOrder)) && autoCreateProjectLedger !== false) {
          linkedProject = upsertProjectFromWorkOrderServer(foundOrder, {
            stage: 'dispatch',
            operatorName: dispatcherName || '医工调度中心',
            estimatedAmount: numericEstimatedCost,
            hasCost: true
          });
          foundOrder.linkedProjectId = linkedProject.id;
          foundOrder.hasCost = true;
          foundOrder.requiredComplianceMode =
            linkedProject.complianceDossier?.requiredMode || computedRequiredMode;
          foundOrder.auditArchiveStatus = 'pending_audit';
          nextWorkOrders = nextWorkOrders.map(o => (o.id === id ? foundOrder : o));
        }

        setWorkOrders(nextWorkOrders);

        if (foundOrder.equipmentId) {
          const equipmentList = [...getEquipment()];
          const targetIdx = equipmentList.findIndex(e => e.id === foundOrder.equipmentId);
          if (targetIdx >= 0 && Array.isArray(equipmentList[targetIdx].repairRecords)) {
            const targetEq = equipmentList[targetIdx];
            equipmentList[targetIdx] = {
              ...targetEq,
              repairRecords: targetEq.repairRecords.map(r => {
                if (
                  r.id === `REP-${id}` ||
                  r.id.includes(id) ||
                  (foundOrder.caoliaoRecordNo &&
                    (r as any).recordNo === foundOrder.caoliaoRecordNo)
                ) {
                  const techDisplay = isOutsourced
                    ? `外协: ${externalVendorShortName || externalPartner} (监护: ${engineerName})`
                    : `${engineerName} (已正式派工)`;
                  return { ...r, technician: techDisplay, status: '处理中' };
                }
                return r;
              })
            };
            setEquipment(equipmentList);
          }
        }

        const dispatchNotice = createAndBroadcastEngineerDispatchNotice(foundOrder, {
          isPreDispatch: false,
          engineerId,
          engineerName,
          dispatcherName: dispatcherName || extractRequestUser(req)?.name || '医工调度中心',
          notes: notes || foundOrder.dispatchNotes,
          isOutsourced,
          externalPartner
        });

        let caoliaoNotifyLog: CaoliaoDispatchNotifyLog | null = null;
        try {
          const cbRes = await executeCaoliaoDispatchNotifyCallback({
            workOrder: foundOrder,
            triggerStage: 'dispatch',
            operatorName: dispatcherName || extractRequestUser(req)?.name || '医工调度中心',
            isOutsourced,
            externalPartner,
            notes: notes || foundOrder.dispatchNotes,
            notifyConfig: req.body?.caoliaoNotifyConfig
          });
          caoliaoNotifyLog = cbRes.log;
        } catch (cbErr) {
          console.warn('[CaoliaoDispatchNotify] dispatch callback warning:', cbErr);
        }

        const notifiedNames =
          caoliaoNotifyLog?.recipients?.map(r => r.name).filter(Boolean).join('、') ||
          engineerName;

        res.json({
          success: true,
          message: isOutsourced
            ? `外协协同派工成功！已转派【${externalPartner}】${linkedProject ? `并自动在设备项目台账立项(${linkedProject.id})` : ''}，已向【${notifiedNames}】推送派工通知与草料回执。`
            : `正式派工成功！已指派工程师【${engineerName}】，并向【${notifiedNames}】推送院内及草料微信派工消息${linkedProject ? `（已同步立项 ${linkedProject.id}）` : ''}。`,
          order: foundOrder,
          data: foundOrder,
          vendorCollabOrder: createdVendorCollabOrder,
          linkedProject,
          dispatchNotice,
          caoliaoNotifyLog
        });
      } catch (e: any) {
        res.status(500).json({ success: false, error: e.message });
      }
    }
  );

  // 9. 维修工程师现场作业进度与完工提交接口
  app.post(
    '/api/work-orders/:id/field-update',
    requireRbac(canExecuteFieldRepairByPolicy, '更新现场维修工单进度'),
    (req, res) => {
      try {
        const { id } = req.params;
        const patch = req.body || {};
        let foundOrder: any = null;

        let nextWorkOrders = getWorkOrders().map(o => {
          if (o.id === id) {
            foundOrder = { ...o, ...patch, id: o.id };
            return foundOrder;
          }
          return o;
        });

        if (!foundOrder) {
          foundOrder = { ...patch, id };
          nextWorkOrders = [foundOrder, ...nextWorkOrders];
        }

        let linkedProject: HospitalProjectRecord | null = null;
        if (isWorkOrderPaid(foundOrder)) {
          const amtFen = Math.max(
            yuanToFen(foundOrder.totalRepairCost || 0),
            yuanToFen(foundOrder.estimatedCost || 0),
            yuanToFen(foundOrder.estimatedOutsourceCost || 0)
          );
          const amt = fenToYuan(amtFen);
          linkedProject = upsertProjectFromWorkOrderServer(foundOrder, {
            stage: foundOrder.costTriggerStage || 'field_operation',
            operatorName: foundOrder.assignedEngineerName || '现场工程师',
            estimatedAmount: amt,
            hasCost: true
          });
          foundOrder.hasCost = true;
          foundOrder.linkedProjectId = linkedProject.id;
          foundOrder.requiredComplianceMode =
            linkedProject.complianceDossier?.requiredMode || resolveProcurementMode(true, amt);
          if (!foundOrder.auditArchiveStatus || foundOrder.auditArchiveStatus === 'exempt') {
            foundOrder.auditArchiveStatus = 'pending_audit';
          }
          nextWorkOrders = nextWorkOrders.map(o => (o.id === id ? foundOrder : o));
        }

        setWorkOrders(nextWorkOrders);

        let updatedEquipment: MedicalEquipment | null = null;
        if (
          foundOrder.equipmentId &&
          (foundOrder.status === 'repaired_pending_acceptance' ||
            (Array.isArray(foundOrder.partsUsed) && foundOrder.partsUsed.length > 0) ||
            Number(foundOrder.totalRepairCost || 0) > 0)
        ) {
          updatedEquipment = syncWorkOrderCostToEquipment(foundOrder, {
            isCompleted: false,
            operatorName: foundOrder.assignedEngineerName || '现场工程师'
          });
        }

        const woActionMap: Record<string, string> = {
          accepted: 'wo_accepted',
          arrived_inspecting: 'wo_arrived',
          waiting_parts: 'wo_waiting_parts',
          repaired_pending_acceptance: 'wo_repaired'
        };
        void enqueueCaoliaoDomainWriteback(
          buildWorkOrderWritebackInput(
            foundOrder,
            woActionMap[foundOrder.status] || 'wo_field_updated',
            getEquipment(),
            foundOrder.assignedEngineerName || extractRequestUser(req)?.name || '现场工程师'
          )
        );

        if (
          ['accepted', 'arrived_inspecting', 'repaired_pending_acceptance', 'closed'].includes(
            foundOrder.status
          )
        ) {
          const reqUser = extractRequestUser(req);
          acknowledgeDispatchNoticesForWorkOrder(
            foundOrder.id,
            foundOrder.assignedEngineerName || reqUser?.name,
            foundOrder.assignedEngineerId || reqUser?.id
          );
        }

        res.json({
          success: true,
          data: foundOrder,
          order: foundOrder,
          linkedProject,
          updatedEquipment
        });
      } catch (e: any) {
        res.status(500).json({ success: false, error: e.message });
      }
    }
  );

  // 10. 临床科室维修完工验收评价与闭环归档接口
  app.post(
    '/api/work-orders/:id/clinical-accept',
    requireRbac(canClinicalAcceptWorkOrderByPolicy, '临床完工验收签字'),
    (req, res) => {
      try {
        const { id } = req.params;
        const ratingData = req.body || {};
        const nowStr = new Date().toISOString().replace('T', ' ').slice(0, 16);
        let foundOrder: any = null;

        let nextWorkOrders = getWorkOrders().map(o => {
          if (o.id === id) {
            foundOrder = {
              ...o,
              status: 'closed',
              acceptanceTime: nowStr,
              ratingScore: ratingData.ratingScore || 5,
              ratingTimeliness: ratingData.ratingTimeliness || 5,
              ratingQuality: ratingData.ratingQuality || 5,
              ratingAttitude: ratingData.ratingAttitude || 5,
              clinicalFeedback: ratingData.clinicalFeedback || '验收通过，设备恢复临床使用',
              acceptanceStaffName: ratingData.acceptanceStaffName || '临床验收人',
              acceptanceStaffRole: ratingData.acceptanceStaffRole || '护士长',
              acceptanceSignature:
                ratingData.acceptanceSignature || ratingData.acceptanceStaffName
            };
            return foundOrder;
          }
          return o;
        });

        if (!foundOrder) {
          return res.status(404).json({ success: false, error: '未找到对应待验收工单' });
        }

        const auditGate = evaluateWorkOrderAuditGate(foundOrder, {
          projects: getMergedProjectLedger(),
          approvals: getApprovals(),
          vendorOrders: getVendorCollabOrders(),
          biddingProjects: getBiddingProjects()
        });
        if (auditGate.linkedProject) {
          const updatedProj: HospitalProjectRecord = {
            ...auditGate.linkedProject,
            deptConfirmStatus: '临床已验收确认',
            deptConfirmContent:
              foundOrder.clinicalFeedback || auditGate.linkedProject.deptConfirmContent,
            deptConfirmDate: nowStr.slice(0, 10)
          };
          upsertDynamicProjectRecord(updatedProj);
        }
        foundOrder.auditArchiveStatus = auditGate.requiresAudit
          ? auditGate.isAuditReady
            ? 'audit_ready'
            : 'pending_audit'
          : 'exempt';
        nextWorkOrders = nextWorkOrders.map(o => (o.id === id ? foundOrder : o));
        setWorkOrders(nextWorkOrders);

        let updatedEquipment: MedicalEquipment | undefined;
        if (foundOrder.equipmentId || foundOrder.equipmentSn) {
          const syncedEq = syncWorkOrderCostToEquipment(foundOrder, {
            isCompleted: true,
            operatorName: foundOrder.assignedEngineerName || '院内工程师',
            completionDate: nowStr
          });
          const equipmentList = [...getEquipment()];
          const idx = syncedEq
            ? equipmentList.findIndex(e => e.id === syncedEq.id)
            : equipmentList.findIndex(
                e =>
                  (foundOrder.equipmentId && e.id === foundOrder.equipmentId) ||
                  (foundOrder.equipmentSn && e.sn === foundOrder.equipmentSn)
              );
          if (idx >= 0) {
            const prevStatus = equipmentList[idx].status;
            equipmentList[idx] = {
              ...equipmentList[idx],
              status: '正常运行',
              lastFaultReason: undefined,
              statusLogs: [
                {
                  id: `LOG-ACC-${Date.now()}`,
                  equipmentId: equipmentList[idx].id,
                  oldStatus: prevStatus,
                  newStatus: '正常运行',
                  reason: `临床验收签字通过 (工单 ${id}${foundOrder.totalRepairCost > 0 ? `，累计费用 ¥${foundOrder.totalRepairCost.toLocaleString()}` : ''})`,
                  operator: foundOrder.acceptanceStaffName || '临床护士长',
                  timestamp: nowStr
                },
                ...(equipmentList[idx].statusLogs || [])
              ]
            };
            updatedEquipment = equipmentList[idx];
            setEquipment(equipmentList);
          }
        }

        void enqueueCaoliaoDomainWriteback(
          buildWorkOrderWritebackInput(
            foundOrder,
            'wo_clinical_accepted',
            getEquipment(),
            foundOrder.acceptanceStaffName || extractRequestUser(req)?.name || '临床验收人'
          )
        );

        res.json({
          success: true,
          data: foundOrder,
          order: foundOrder,
          auditGate,
          updatedEquipment
        });
      } catch (e: any) {
        res.status(500).json({ success: false, error: e.message });
      }
    }
  );

  // 11. 收费维修工单审计合规终审归档接口
  app.post(
    '/api/work-orders/:id/audit-archive',
    requireRbac(canOperateProjectLedgerByPolicy, '收费工单审计合规归档'),
    (req, res) => {
      try {
        const { id } = req.params;
        const user = extractRequestUser(req);
        const workOrders = getWorkOrders();
        const order = workOrders.find(o => o.id === id);
        if (!order) {
          return res.status(404).json({ success: false, error: '未找到对应工单' });
        }
        const gate = evaluateWorkOrderAuditGate(order, {
          projects: getMergedProjectLedger(),
          approvals: getApprovals(),
          vendorOrders: getVendorCollabOrders(),
          biddingProjects: getBiddingProjects()
        });
        if (gate.requiresAudit && !gate.isAuditReady) {
          if (gate.linkedProject?.complianceDossier) {
            const blockedProj: HospitalProjectRecord = {
              ...gate.linkedProject,
              complianceDossier: {
                ...gate.linkedProject.complianceDossier,
                auditTrail: [
                  {
                    id: `AUD-BLK-${Date.now()}`,
                    timestamp: new Date().toISOString().replace('T', ' ').slice(0, 16),
                    operatorName: user?.name || '管理员',
                    operatorRole: user?.role || '审计校验',
                    action: '工单归档审计拦截',
                    detail: '尝试执行收费工单最终归档时被系统合规门禁阻断',
                    blockedReason: gate.missingItems.join('；')
                  },
                  ...gate.linkedProject.complianceDossier.auditTrail
                ]
              }
            };
            upsertDynamicProjectRecord(blockedProj);
          }
          return res.status(409).json({
            success: false,
            auditBlocked: true,
            missingItems: gate.missingItems,
            error: `审计合规强阻断：${gate.missingItems.join('；')}`
          });
        }

        const nowStr = new Date().toISOString().replace('T', ' ').slice(0, 16);
        const updatedOrder = {
          ...order,
          auditArchiveStatus: 'archived',
          auditArchivedAt: nowStr,
          auditArchivedBy: user?.name || '医工主管'
        };
        setWorkOrders(workOrders.map(o => (o.id === id ? updatedOrder : o)));

        if (gate.linkedProject?.complianceDossier) {
          const archivedProj: HospitalProjectRecord = {
            ...gate.linkedProject,
            preApprovalStatus: '已打印并通过',
            preApprovalPassTime: nowStr,
            dateValidation: '审计三支柱全部核验通过',
            complianceDossier: {
              ...gate.linkedProject.complianceDossier,
              auditLockedCleared: true,
              archivedAt: nowStr,
              archivedBy: user?.name || '医工主管',
              auditTrail: [
                {
                  id: `AUD-ARC-${Date.now()}`,
                  timestamp: nowStr,
                  operatorName: user?.name || '医工主管',
                  operatorRole: user?.role || '合规归档',
                  action: '审计合规终审归档',
                  detail: `工单 ${id} 及关联台账项目 ${gate.linkedProject.id} 已通过三支柱审计核验并正式归档`
                },
                ...gate.linkedProject.complianceDossier.auditTrail
              ]
            }
          };
          upsertDynamicProjectRecord(archivedProj);
        }

        res.json({ success: true, order: updatedOrder, data: updatedOrder, gate });
      } catch (e: any) {
        res.status(500).json({ success: false, error: e.message });
      }
    }
  );

  // 12. 从草料只读 RDS / Webhook 日志抽取并同步派工单池
  app.post(
    '/api/caoliao/pull-and-sync-dispatch',
    requireRbac(canParticipateDispatchDiscussionByPolicy, '同步草料现场报修至派工单池'),
    async (_req, res) => {
      try {
        await syncCaoliaoRdsTables({ limitPerTable: 50, suppressAlert: true });

        const candidateWorkOrders: any[] = [];
        const equipmentList = getEquipment();
        const workOrders = [...getWorkOrders()];

        for (const log of getCaoliaoWebhookLogs()) {
          if (!log.createdWorkOrderId) continue;
          const dept = log.matchedDepartment || log.department || '功能检查科';
          const eqName = log.matchedEquipmentName || log.codeName || '医疗设备';
          const group = determineBiomedicalGroup(dept, eqName);

          const matchedEq =
            (log.matchedEquipmentId
              ? equipmentList.find(e => e.id === log.matchedEquipmentId)
              : undefined) ||
            (log.codeId ? equipmentList.find(e => e.codeId === String(log.codeId)) : undefined);

          const order = {
            id: log.createdWorkOrderId,
            equipmentId:
              log.matchedEquipmentId || matchedEq?.id || (log.codeId ? `EQ-CL-${log.codeId}` : '10079'),
            equipmentName: eqName,
            equipmentModel: matchedEq?.model || '在用标准型号',
            equipmentSn:
              matchedEq?.sn || log.sn || (log.recordNo ? `SN-${log.recordNo}` : '0941701004'),
            internalNo: `CL-QR-${log.codeId || 'AUTO'}`,
            category: '医用诊察和监护器械',
            department: dept,
            location: `${dept} 诊疗室`,
            reporterName: log.reporterName || '医护人员',
            reporterPhone: log.reporterPhone || '',
            reportTime: log.timestamp
              ? log.timestamp.slice(0, 16)
              : new Date().toISOString().replace('T', ' ').slice(0, 16),
            priority:
              log.urgency === 'P1'
                ? 'P1_CRITICAL'
                : log.urgency === 'P2'
                  ? 'P2_URGENT'
                  : 'P3_STANDARD',
            workOrderType: 'emergency_breakdown',
            faultDescription: `【草料扫码单号 ${log.recordNo || ''}】${log.faultDescription || '运行异常'}`,
            status: 'pending_dispatch',
            biomedicalGroup: group,
            source: 'caoliao',
            caoliaoRecordId: log.recordNo
              ? parseInt(String(log.recordNo).replace(/\D/g, ''), 10) || 0
              : 0,
            caoliaoRecordNo: log.recordNo,
            caoliaoCodeId: log.codeId,
            photoUrl: log.photoUrl || '',
            partsReplaced: [],
            totalRepairCost: 0,
            totalDowntimeHours: 0.2,
            slaResponseLimitMinutes: log.urgency === 'P1' ? 15 : log.urgency === 'P2' ? 30 : 120,
            slaRepairLimitHours: log.urgency === 'P1' ? 2 : log.urgency === 'P2' ? 4 : 24,
            isSlaResponseMet: false,
            isSlaRepairMet: false
          };

          candidateWorkOrders.push(order);
          const existIdx = workOrders.findIndex(
            o =>
              o.id === order.id || (o.caoliaoRecordNo && o.caoliaoRecordNo === order.caoliaoRecordNo)
          );
          if (existIdx < 0) {
            workOrders.unshift(order);
          }
        }

        setWorkOrders(workOrders);

        res.json({
          success: true,
          message: `成功同步草料现场报修！已生成并梳理 ${candidateWorkOrders.length} 条待派工工单。`,
          candidateWorkOrders,
          totalInStore: workOrders.length
        });
      } catch (e: any) {
        res.status(500).json({ success: false, error: e.message });
      }
    }
  );

  // 维修工单领用院内备品备件：原子扣减库存 + 记录出库流水 + 自动计入工单与设备维修成本
  app.post(
    '/api/work-orders/:id/issue-parts',
    requireRbac(canExecuteFieldRepairByPolicy, '维修工单领用备品备件出库'),
    (req, res) => {
      try {
        if (!issueSparePartForWorkOrder) {
          return res.status(500).json({ success: false, error: '备件库存联动服务未初始化' });
        }
        const reqUser = extractRequestUser(req);
        const workOrderId = String(req.params.id || '').trim();
        const { partId, quantity, remarks } = req.body || {};

        const workOrders = [...getWorkOrders()];
        const idx = workOrders.findIndex(o => o.id === workOrderId);
        if (idx < 0) {
          return res.status(404).json({ success: false, error: '未找到指定维修工单' });
        }
        const order = workOrders[idx];
        if (order.status === 'closed') {
          return res.status(400).json({ success: false, error: '该工单已归档闭环，不可继续领料出库' });
        }

        const operatorName = String(reqUser?.name || order.assignedEngineerName || '现场工程师');
        const operatorId = String((reqUser as any)?.id || 'ENG-OP');

        const issueRes = issueSparePartForWorkOrder({
          partId: String(partId || '').trim(),
          quantity: Number(quantity) || 0,
          workOrderId: order.id,
          equipmentId: order.equipmentId,
          equipmentName: order.equipmentName,
          equipmentSn: order.equipmentSn,
          department: order.department,
          operatorId,
          operatorName,
          remarks: remarks ? String(remarks).trim() : undefined
        });

        if (issueRes.ok === false) {
          return res.status(issueRes.statusCode || 400).json({
            success: false,
            error: issueRes.error
          });
        }

        const { part, transaction, lowStockAlert } = issueRes;
        const issuedPartEntry = {
          partNo: part.partNo,
          partName: part.name,
          spec: part.spec,
          quantity: transaction.quantity,
          unitPrice: transaction.unitCost,
          totalPrice: transaction.totalAmount,
          source: '院内备件库' as const,
          partId: part.id,
          requisitionId: transaction.id,
          warehouseLocation: part.warehouseLocation,
          requisitionTime: transaction.timestamp,
          status: 'issued' as const
        };

        const prevParts = Array.isArray(order.partsReplaced) ? order.partsReplaced : [];
        const nextParts = [...prevParts, issuedPartEntry];
        const nextTotalCost = fenToYuan(
          yuanToFen(order.totalRepairCost || 0) + yuanToFen(transaction.totalAmount)
        );
        const prevDiscussions = Array.isArray(order.internalDiscussions)
          ? order.internalDiscussions
          : [];
        const nextDiscussions = [
          ...prevDiscussions,
          {
            id: `PART-ISS-${Date.now()}`,
            authorName: operatorName,
            authorRole: '备件库领料联动',
            content: `领用院内备件【${part.name} (${part.spec})】×${transaction.quantity}${part.unit}，出库单号 ${transaction.id}，计入维修成本 ¥${transaction.totalAmount.toFixed(2)}${lowStockAlert ? `（⚠ 该备件剩余库存 ${part.currentStock}${part.unit}，已触发低库存预警）` : ''}`,
            timestamp: transaction.timestamp,
            actionType: 'discussion'
          }
        ];

        const updatedOrder = {
          ...order,
          partsReplaced: nextParts,
          totalRepairCost: nextTotalCost,
          hasCost: true,
          internalDiscussions: nextDiscussions
        };
        workOrders[idx] = updatedOrder;
        setWorkOrders(workOrders);

        // 同步刷新设备主台账维保记录与累计维修成本 (TCO)
        const updatedEquipment = syncWorkOrderCostToEquipment(updatedOrder, {
          isCompleted: updatedOrder.status === 'closed',
          operatorName
        });

        audit?.record({
          module: 'work_order_parts',
          action: 'ISSUE_SPARE_PART',
          entityType: 'EngineeringWorkOrder',
          entityId: updatedOrder.id,
          entityName: `${updatedOrder.equipmentName || '设备维修'} · ${part.name}`,
          operatorId,
          operatorName,
          operatorRole: '备件领料联动',
          summary: `工单 ${updatedOrder.id} 领用备件【${part.name} (${part.partNo})】×${transaction.quantity}${part.unit}，金额 ¥${Number(transaction.totalAmount || 0).toFixed(2)}，累计维修成本 ¥${nextTotalCost.toFixed(2)}`,
          beforeSnapshot: { totalRepairCost: order.totalRepairCost || 0 },
          afterSnapshot: {
            partNo: part.partNo,
            quantity: transaction.quantity,
            amount: transaction.totalAmount,
            totalRepairCost: nextTotalCost,
            lowStockAlert
          }
        });

        res.json({
          success: true,
          workOrder: updatedOrder,
          part,
          transaction,
          lowStockAlert,
          updatedEquipment
        });
      } catch (err: any) {
        res.status(500).json({ success: false, error: err?.message || '工单备件领料出库失败' });
      }
    }
  );
}
