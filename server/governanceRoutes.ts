import express from 'express';
import {
  HospitalNotice,
  NoticeReadReceipt,
  MedicalEquipment
} from '../src/types';
import { HospitalProjectRecord } from '../src/types/hospitalProjectLedgerTypes';
import { ApprovalApplication } from '../src/types/approvalTypes';
import { EquipmentScrapOrder } from '../src/types/scrapTypes';
import { BiddingProject } from '../src/types/vendorCollaborationTypes';
import {
  UserIdentityLike,
  resolveRoleArchetype,
  canBroadcastNoticeByPolicy,
  canViewProjectLedgerByPolicy,
  canParticipateDispatchDiscussionByPolicy,
  canOperateProjectLedgerByPolicy,
  canExecuteFieldRepairByPolicy,
  canApproveFinanceOrAuditByPolicy
} from '../src/utils/rbacPolicy';
import {
  evaluateProjectAuditCompliance,
  isWorkOrderPaid,
  resolveProcurementMode
} from '../src/utils/complianceAuditEngine';
import {
  normalizeYuanExact,
  splitTaxInclusiveExact
} from '../src/utils/moneyPrecision';
import {
  buildApprovalWritebackInput,
  buildWorkOrderWritebackInput
} from './caoliaoWritebackEngine';

export interface GovernanceRouterDeps {
  requireRbac: (
    checkFn: (user: UserIdentityLike | null) => boolean,
    actionLabel: string
  ) => express.RequestHandler;
  extractRequestUser: (req: express.Request) => UserIdentityLike | null;
  notificationSseClients: Set<express.Response>;
  broadcastSseEvent: (eventName: string, payload: unknown) => void;
  doesDispatchNoticeTargetUser: (
    notice: HospitalNotice,
    userId?: string,
    userName?: string
  ) => boolean;
  hasUserReadServerNotice: (
    notice: HospitalNotice,
    userId?: string,
    userName?: string
  ) => boolean;
  getNotices: () => HospitalNotice[];
  setNotices: (next: HospitalNotice[]) => void;
  getMergedProjectLedger: () => HospitalProjectRecord[];
  findMergedProjectById: (id: string) => HospitalProjectRecord | undefined;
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
  getDynamicProjectLedger: () => HospitalProjectRecord[];
  getWorkOrders: () => any[];
  setWorkOrders: (next: any[]) => void;
  getApprovals: () => ApprovalApplication[];
  setApprovals: (next: ApprovalApplication[]) => void;
  getBiddingProjects: () => BiddingProject[];
  setBiddingProjects: (next: BiddingProject[]) => void;
  getVendorCollabOrders: () => any[];
  setVendorCollabOrders: (next: any[]) => void;
  upsertVendorCollabFromWorkOrder: (workOrder: any, operatorName?: string) => any;
  normalizeServerVendorCollabOrder: (raw: any) => any;
  getEquipment: () => MedicalEquipment[];
  setEquipment: (next: MedicalEquipment[]) => void;
  enqueueCaoliaoDomainWriteback: (input: any) => Promise<any>;
  upsertScrapOrder?: (order: EquipmentScrapOrder) => EquipmentScrapOrder;
  onMarkReplacementDemandApplied?: (demandId: string, approvalId: string) => void;
}

export function registerGovernanceRoutes(
  app: express.Express,
  deps: GovernanceRouterDeps
): void {
  const {
    requireRbac,
    extractRequestUser,
    notificationSseClients,
    broadcastSseEvent,
    doesDispatchNoticeTargetUser,
    hasUserReadServerNotice,
    getNotices,
    setNotices,
    getMergedProjectLedger,
    findMergedProjectById,
    upsertDynamicProjectRecord,
    upsertProjectFromWorkOrderServer,
    getDynamicProjectLedger,
    getWorkOrders,
    setWorkOrders,
    getApprovals,
    setApprovals,
    getBiddingProjects,
    setBiddingProjects,
    getVendorCollabOrders,
    setVendorCollabOrders,
    upsertVendorCollabFromWorkOrder,
    normalizeServerVendorCollabOrder,
    getEquipment,
    setEquipment,
    enqueueCaoliaoDomainWriteback,
    upsertScrapOrder,
    onMarkReplacementDemandApplied
  } = deps;

  // ==================== 1. 实时消息通知推送流 (SSE) 与未读派工拉取 ====================
  app.get('/api/notifications/stream', (req, res) => {
    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    if (typeof (res as any).flushHeaders === 'function') {
      (res as any).flushHeaders();
    }

    notificationSseClients.add(res);
    const reqUser = extractRequestUser(req);
    const userId = String(req.query.userId || reqUser?.id || '').trim();
    const userName = String(req.query.userName || reqUser?.name || '').trim();

    const pendingDispatches = getNotices().filter(
      n =>
        doesDispatchNoticeTargetUser(n, userId, userName) &&
        !hasUserReadServerNotice(n, userId, userName)
    );

    res.write(
      `event: connected\ndata: ${JSON.stringify({ connectedAt: new Date().toISOString(), pendingDispatches })}\n\n`
    );

    const keepAliveTimer = setInterval(() => {
      try {
        res.write(': keepalive\n\n');
      } catch {
        clearInterval(keepAliveTimer);
        notificationSseClients.delete(res);
      }
    }, 25000);

    req.on('close', () => {
      clearInterval(keepAliveTimer);
      notificationSseClients.delete(res);
    });
  });

  app.get('/api/notifications/pending-dispatch', (req, res) => {
    try {
      const reqUser = extractRequestUser(req);
      const userId = String(req.query.userId || reqUser?.id || '').trim();
      const userName = String(req.query.userName || reqUser?.name || '').trim();
      if (!userId && !userName) {
        return res.json({ success: true, data: [] });
      }
      const pending = getNotices().filter(
        n =>
          doesDispatchNoticeTargetUser(n, userId, userName) &&
          !hasUserReadServerNotice(n, userId, userName)
      );
      res.json({ success: true, data: pending });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  // ==================== 2. 全院分级消息通知与管理统一下发专区 ====================
  app.get('/api/notices', requireRbac(u => Boolean(u), '读取院级消息通知列表'), (_req, res) => {
    try {
      const sorted = [...getNotices()].sort((a, b) =>
        (b.createdAt || '').localeCompare(a.createdAt || '')
      );
      res.json({ success: true, data: sorted });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  app.post(
    '/api/notices',
    requireRbac(canBroadcastNoticeByPolicy, '统一下发系统消息通知'),
    (req, res) => {
      try {
        const reqUser = extractRequestUser(req);
        const {
          title,
          content,
          category = '院级通告',
          priority = 'normal',
          targetScope = 'all',
          targetDepartments = [],
          targetRoles = [],
          requireAck = false,
          targetTab,
          relatedEquipmentSn
        } = req.body || {};

        if (!title || !String(title).trim() || !content || !String(content).trim()) {
          return res.status(400).json({ success: false, error: '通知标题与正文内容不能为空' });
        }

        const nowStr = new Date().toISOString().replace('T', ' ').slice(0, 16);
        const dateCompact = nowStr.slice(0, 10).replace(/-/g, '');
        const newNotice: HospitalNotice = {
          id: `NTC-${dateCompact}-${Date.now().toString().slice(-4)}`,
          title: String(title).trim(),
          content: String(content).trim(),
          category,
          priority,
          senderName: req.body.senderName || reqUser?.name || '管理中心',
          senderRole: req.body.senderRole || reqUser?.role || '管理科室',
          senderDepartment: req.body.senderDepartment || reqUser?.departmentName || '医学工程保障中心',
          senderArchetype: reqUser ? resolveRoleArchetype(reqUser) : undefined,
          targetScope,
          targetDepartments:
            targetScope === 'department' && Array.isArray(targetDepartments)
              ? targetDepartments
              : undefined,
          targetRoles:
            targetScope === 'role_archetype' && Array.isArray(targetRoles)
              ? targetRoles
              : undefined,
          requireAck: Boolean(requireAck),
          targetTab: targetTab || undefined,
          relatedEquipmentSn: relatedEquipmentSn || undefined,
          createdAt: nowStr,
          readReceipts: []
        };

        setNotices([newNotice, ...getNotices()]);
        broadcastSseEvent('notices_updated', { noticeId: newNotice.id });
        res.status(201).json({ success: true, data: newNotice });
      } catch (err: any) {
        res.status(500).json({ success: false, error: err.message });
      }
    }
  );

  app.post('/api/notices/:id/read', (req, res) => {
    try {
      const { id } = req.params;
      const reqUser = extractRequestUser(req);
      if (!reqUser) {
        return res.status(401).json({ success: false, error: '请先登录后再签收医院通知' });
      }
      const notices = [...getNotices()];
      const idx = notices.findIndex(n => n.id === id);
      if (idx === -1) {
        return res.status(404).json({ success: false, error: '未找到指定通知单据' });
      }

      const userId = String(reqUser.id || reqUser.employeeNo || req.body?.userId || 'STAFF');
      const userName = String(reqUser.name || req.body?.userName || '院内职工');
      const userRole = String(reqUser.role || req.body?.userRole || '临床医护');
      const department = String(reqUser.departmentName || req.body?.department || '临床科室');
      const acknowledged = Boolean(req.body?.acknowledged);
      const readAt = new Date().toISOString().replace('T', ' ').slice(0, 16);

      const current = notices[idx];
      const existingReceipts = Array.isArray(current.readReceipts)
        ? [...current.readReceipts]
        : [];
      const existingIdx = existingReceipts.findIndex(
        r =>
          (userId && r.userId === userId) ||
          (r.userName === userName && r.department === department)
      );

      const nextReceipt: NoticeReadReceipt = {
        userId,
        userName,
        userRole,
        department,
        readAt,
        acknowledged:
          existingIdx >= 0
            ? existingReceipts[existingIdx].acknowledged || acknowledged
            : acknowledged
      };

      if (existingIdx >= 0) {
        existingReceipts[existingIdx] = nextReceipt;
      } else {
        existingReceipts.unshift(nextReceipt);
      }

      const updated: HospitalNotice = { ...current, readReceipts: existingReceipts };
      notices[idx] = updated;
      setNotices(notices);
      broadcastSseEvent('notices_updated', { noticeId: id });
      res.json({ success: true, data: updated });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  app.delete(
    '/api/notices/:id',
    requireRbac(canBroadcastNoticeByPolicy, '撤回或删除系统消息通知'),
    (req, res) => {
      try {
        const { id } = req.params;
        const notices = getNotices();
        const exists = notices.some(n => n.id === id);
        if (!exists) {
          return res.status(404).json({ success: false, error: '通知单据不存在或已撤回' });
        }
        setNotices(notices.filter(n => n.id !== id));
        res.json({ success: true, deletedId: id });
      } catch (err: any) {
        res.status(500).json({ success: false, error: err.message });
      }
    }
  );

  // ==================== 3. 设备项目全生命周期总台账专属受控接口 ====================
  app.get(
    '/api/project-ledger',
    requireRbac(canViewProjectLedgerByPolicy, '查看全院设备项目台账'),
    (_req, res) => {
      try {
        const merged = getMergedProjectLedger();
        res.json({
          success: true,
          count: merged.length,
          data: merged
        });
      } catch (err: any) {
        res.status(500).json({ success: false, error: err.message });
      }
    }
  );

  app.post(
    '/api/project-ledger/upsert-from-work-order',
    requireRbac(canParticipateDispatchDiscussionByPolicy, '工单收费自动立项至设备项目台账'),
    (req, res) => {
      try {
        const { workOrder, stage, operatorName, estimatedAmount, hasCost } = req.body || {};
        if (!workOrder || !workOrder.id) {
          return res.status(400).json({ success: false, error: '缺少工单信息，无法立项' });
        }
        const normalizedEst =
          estimatedAmount !== undefined ? normalizeYuanExact(estimatedAmount) : undefined;
        const project = upsertProjectFromWorkOrderServer(workOrder, {
          stage: stage || 'dispatch',
          operatorName,
          estimatedAmount: normalizedEst,
          hasCost: hasCost ?? true
        });
        const nextWorkOrders = getWorkOrders().map(o =>
          o.id === workOrder.id
            ? {
                ...o,
                hasCost: true,
                estimatedCost: normalizedEst ?? o.estimatedCost,
                linkedProjectId: project.id,
                requiredComplianceMode: project.complianceDossier?.requiredMode,
                auditArchiveStatus:
                  o.auditArchiveStatus === 'archived' ? 'archived' : 'pending_audit'
              }
            : o
        );
        setWorkOrders(nextWorkOrders);
        res.json({ success: true, data: project });
      } catch (err: any) {
        res.status(500).json({ success: false, error: err.message });
      }
    }
  );

  app.put(
    '/api/project-ledger/:id/compliance',
    requireRbac(canOperateProjectLedgerByPolicy, '补办并保存项目合规审计资料'),
    (req, res) => {
      try {
        const { id } = req.params;
        const user = extractRequestUser(req);
        const existing = findMergedProjectById(id);
        if (!existing) {
          return res.status(404).json({ success: false, error: '未找到对应台账项目' });
        }
        const {
          compliancePatch,
          vendorPatch,
          invoicePatch,
          approvedBudgetAmount,
          actionLabel,
          actionDetail
        } = req.body || {};

        const nowDate = new Date().toISOString().slice(0, 10);
        const nowTimestamp = new Date().toISOString().replace('T', ' ').slice(0, 16);
        const prevDossier = existing.complianceDossier || {
          hasCost: Number(existing.invoice?.totalAmount || 0) > 0,
          estimatedAmount: normalizeYuanExact(existing.invoice?.totalAmount || 0),
          approvedBudgetAmount: normalizeYuanExact(existing.invoice?.totalAmount || 0),
          requiredMode: resolveProcurementMode(
            Number(existing.invoice?.totalAmount || 0) > 0,
            normalizeYuanExact(existing.invoice?.totalAmount || 0)
          ),
          createdFromStage: 'legacy' as const,
          approvalProof: { mode: 'none' as const },
          comparisonQuotes: [],
          meetingMinutes: [],
          auditTrail: []
        };

        const mergedDossier = {
          ...prevDossier,
          ...(compliancePatch || {}),
          approvalProof: {
            ...prevDossier.approvalProof,
            ...(compliancePatch?.approvalProof || {})
          },
          comparisonQuotes: compliancePatch?.comparisonQuotes ?? prevDossier.comparisonQuotes,
          meetingMinutes: compliancePatch?.meetingMinutes ?? prevDossier.meetingMinutes,
          biddingRecord:
            compliancePatch?.biddingRecord !== undefined
              ? compliancePatch.biddingRecord
              : prevDossier.biddingRecord,
          auditTrail: [
            {
              id: `AUD-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
              timestamp: nowTimestamp,
              operatorName: user?.name || '医工主管',
              operatorRole: user?.role || '台账管理员',
              action: actionLabel || '补办/更新审计合规材料',
              detail: actionDetail || '已保存立项审批凭证、比价/议价/招标或会议纪要资料'
            },
            ...(prevDossier.auditTrail || [])
          ]
        };

        const nextBudget = normalizeYuanExact(
          approvedBudgetAmount ??
            mergedDossier.negotiationFinalPrice ??
            mergedDossier.biddingRecord?.winningAmount ??
            mergedDossier.approvedBudgetAmount ??
            mergedDossier.estimatedAmount ??
            existing.invoice?.totalAmount ??
            0
        );
        mergedDossier.approvedBudgetAmount = nextBudget;
        mergedDossier.requiredMode = resolveProcurementMode(
          Boolean(mergedDossier.hasCost) || nextBudget > 0,
          nextBudget
        );

        const nextVendor = { ...existing.vendor, ...(vendorPatch || {}) };
        const chosenQuote = (mergedDossier.comparisonQuotes || []).find((q: any) => q.isSelected);
        if (chosenQuote && !vendorPatch?.companyName) {
          nextVendor.companyName = chosenQuote.vendorName;
          if (chosenQuote.contactPerson) nextVendor.contactPerson = chosenQuote.contactPerson;
          if (chosenQuote.contactPhone) nextVendor.contactPhone = chosenQuote.contactPhone;
        }
        if (mergedDossier.biddingRecord?.winningVendor && !vendorPatch?.companyName) {
          nextVendor.companyName = mergedDossier.biddingRecord.winningVendor;
        }

        const taxRate = invoicePatch?.taxRate ?? existing.invoice?.taxRate ?? 0.13;
        const nextTotal = normalizeYuanExact(
          invoicePatch?.totalAmount ??
            (nextBudget > 0 ? nextBudget : existing.invoice?.totalAmount || 0)
        );
        const splitTax = splitTaxInclusiveExact(nextTotal, taxRate);
        const nextInvoice = {
          ...existing.invoice,
          ...(invoicePatch || {}),
          totalAmount: splitTax.totalAmount,
          amountWithoutTax: splitTax.amountWithoutTax,
          taxAmount: splitTax.taxAmount
        };

        let nextRecord: HospitalProjectRecord = {
          ...existing,
          vendor: nextVendor,
          invoice: nextInvoice,
          complianceDossier: mergedDossier
        };

        const evalRes = evaluateProjectAuditCompliance(nextRecord, {
          approvals: getApprovals(),
          vendorOrders: getVendorCollabOrders(),
          biddingProjects: getBiddingProjects()
        });

        nextRecord = {
          ...nextRecord,
          approvalStatus: evalRes.pillarApproval.passed
            ? evalRes.pillarApproval.modeLabel || '审批通过'
            : '待补办立项审批',
          approvalDate:
            mergedDossier.approvalProof.paperApprovedDate || existing.approvalDate || nowDate,
          approvedDate: evalRes.pillarApproval.passed
            ? existing.approvedDate || mergedDossier.approvalProof.paperApprovedDate || nowDate
            : existing.approvedDate,
          inquiryDate: evalRes.pillarPricing.passed
            ? mergedDossier.negotiationDate ||
              mergedDossier.biddingRecord?.bidOpenDate ||
              existing.inquiryDate ||
              nowDate
            : `待${evalRes.requiredModeMeta.shortLabel}`,
          bargainBatch:
            mergedDossier.negotiationBatch ||
            mergedDossier.biddingRecord?.biddingNo ||
            evalRes.requiredModeMeta.shortLabel,
          bargainDate:
            mergedDossier.negotiationDate ||
            mergedDossier.biddingRecord?.bidOpenDate ||
            existing.bargainDate,
          preApprovalStatus: evalRes.isAuditReady
            ? existing.preApprovalStatus.includes('并通过')
              ? existing.preApprovalStatus
              : '审计已齐备 · 待出具预批单'
            : `审计拦截（缺 ${3 - evalRes.completedCount} 项凭证）`,
          dateValidation: evalRes.isAuditReady
            ? '三支柱审计核验通过'
            : evalRes.missingItems[0] || '缺失合规材料',
          relatedDocsCount:
            (mergedDossier.comparisonQuotes?.length || 0) +
            (mergedDossier.meetingMinutes?.length || 0) +
            (mergedDossier.approvalProof?.mode !== 'none' ? 1 : 0)
        };

        upsertDynamicProjectRecord(nextRecord);

        // 同步工单审计状态
        if (mergedDossier.sourceWorkOrderId) {
          const nextWorkOrders = getWorkOrders().map(o =>
            o.id === mergedDossier.sourceWorkOrderId
              ? {
                  ...o,
                  linkedProjectId: nextRecord.id,
                  requiredComplianceMode: mergedDossier.requiredMode,
                  totalRepairCost: nextTotal || o.totalRepairCost,
                  auditArchiveStatus:
                    o.auditArchiveStatus === 'archived'
                      ? 'archived'
                      : evalRes.isAuditReady
                        ? 'audit_ready'
                        : 'pending_audit'
                }
              : o
          );
          setWorkOrders(nextWorkOrders);
        }

        res.json({ success: true, data: nextRecord, evaluation: evalRes });
      } catch (err: any) {
        res.status(500).json({ success: false, error: err.message });
      }
    }
  );

  app.post(
    '/api/project-ledger/:id/bidding-launch',
    requireRbac(canOperateProjectLedgerByPolicy, '发起项目招标立项'),
    (req, res) => {
      try {
        const { id } = req.params;
        const user = extractRequestUser(req);
        const existing = findMergedProjectById(id);
        if (!existing) {
          return res.status(404).json({ success: false, error: '未找到对应台账项目' });
        }
        const { biddingTitle, biddingMethod, maxBudget, deadlineDate, description } =
          req.body || {};
        const nowDate = new Date().toISOString().slice(0, 10);
        const bidId = `BID-${new Date().getFullYear()}-${String(Date.now()).slice(-4)}`;
        const budget = normalizeYuanExact(
          maxBudget ||
            existing.invoice?.totalAmount ||
            existing.complianceDossier?.estimatedAmount ||
            60000
        );

        const newBid: BiddingProject = {
          id: bidId,
          title: biddingTitle || `${existing.projectName}专项公开招标采购`,
          category: 'EQUIPMENT_REPAIR',
          department: existing.department || '医学工程科',
          publishDate: nowDate,
          deadlineDate: deadlineDate || `${nowDate} 17:00`,
          maxBudget: budget,
          urgency: 'HIGH',
          status: 'OPEN',
          description:
            description ||
            existing.approvalContent ||
            existing.repairInfo ||
            '依据医院招标合规管理制度公开征集投标单位',
          technicalRequirements: [
            '须具备二/三类医疗器械经营或维修专业资质，提供原厂授权或同类三甲医院履约案例',
            '维修/供货完成须配合临床试机验收与计量检测合格',
            '须提供增值税专用发票及不少于12个月质量保修承诺'
          ],
          equipmentList: [
            {
              id: `REQ-${Date.now()}`,
              equipmentName: existing.complianceDossier?.equipmentName || existing.projectName,
              model: existing.complianceDossier?.equipmentModel || existing.category,
              department: existing.department,
              faultSymptomOrScope: existing.repairInfo || existing.projectName,
              expectedDeliveryDays: 14
            }
          ],
          allowSubcontracting: false,
          minWarrantyMonths: 12,
          bidsCount: 0
        };

        setBiddingProjects([newBid, ...getBiddingProjects()]);

        const prevDossier = existing.complianceDossier || {
          hasCost: true,
          estimatedAmount: budget,
          approvedBudgetAmount: budget,
          requiredMode: resolveProcurementMode(true, budget),
          createdFromStage: 'manual' as const,
          approvalProof: { mode: 'none' as const },
          comparisonQuotes: [],
          meetingMinutes: [],
          auditTrail: []
        };

        const updatedProj: HospitalProjectRecord = {
          ...existing,
          bargainBatch: bidId,
          inquiryDate: `招标中 (${bidId})`,
          complianceDossier: {
            ...prevDossier,
            biddingRecord: {
              linkedBiddingId: bidId,
              biddingNo: bidId,
              biddingTitle: newBid.title,
              biddingMethod: biddingMethod || 'open_tender',
              bidOpenDate: nowDate,
              bidderCount: 0,
              winningVendor: '',
              winningAmount: 0,
              status: 'bidding_open'
            },
            auditTrail: [
              {
                id: `AUD-BID-${Date.now()}`,
                timestamp: new Date().toISOString().replace('T', ' ').slice(0, 16),
                operatorName: user?.name || '医工主管',
                operatorRole: user?.role || '招标发起人',
                action: '发起招标立项并发布至供应商门户',
                detail: `已生成招标标号 ${bidId}，最高限价 ¥${budget.toLocaleString()}`
              },
              ...(prevDossier.auditTrail || [])
            ]
          }
        };
        upsertDynamicProjectRecord(updatedProj);

        res.json({ success: true, biddingProject: newBid, project: updatedProj });
      } catch (err: any) {
        res.status(500).json({ success: false, error: err.message });
      }
    }
  );

  app.post(
    '/api/project-ledger/:id/action',
    requireRbac(canOperateProjectLedgerByPolicy, '操作设备项目台账（下钻/预批单/导出）'),
    (req, res) => {
      try {
        const { id } = req.params;
        const { action } = req.body || {};
        const user = extractRequestUser(req);
        const project = findMergedProjectById(id);

        if (project && ['pre_approval', 'finalize_payment', 'archive'].includes(String(action))) {
          const evalRes = evaluateProjectAuditCompliance(project, {
            approvals: getApprovals(),
            vendorOrders: getVendorCollabOrders(),
            biddingProjects: getBiddingProjects()
          });
          if (!evalRes.isAuditReady) {
            if (project.complianceDossier) {
              const blockedProj: HospitalProjectRecord = {
                ...project,
                complianceDossier: {
                  ...project.complianceDossier,
                  auditTrail: [
                    {
                      id: `AUD-BLK-${Date.now()}`,
                      timestamp: new Date().toISOString().replace('T', ' ').slice(0, 16),
                      operatorName: user?.name || '管理员',
                      operatorRole: user?.role || '台账操作人',
                      action: `尝试执行「${action}」被审计门禁拦截`,
                      detail: '缺失审计必备三支柱材料，系统拒绝放行',
                      blockedReason: evalRes.missingItems.join('；')
                    },
                    ...(project.complianceDossier.auditTrail || [])
                  ]
                }
              };
              upsertDynamicProjectRecord(blockedProj);
            }
            return res.status(409).json({
              success: false,
              auditBlocked: true,
              missingItems: evalRes.missingItems,
              evaluation: evalRes,
              error: `审计合规强阻断：${evalRes.missingItems.join('；')}`
            });
          }

          if (action === 'pre_approval' || action === 'archive' || action === 'finalize_payment') {
            const nowDate = new Date().toISOString().slice(0, 10);
            const nowTimestamp = new Date().toISOString().replace('T', ' ').slice(0, 16);
            const updatedProj: HospitalProjectRecord = {
              ...project,
              preApprovalStatus: '已打印并通过',
              preApprovalPrintDate: project.preApprovalPrintDate || nowDate,
              preApprovalPassTime: nowTimestamp,
              dateValidation: '审计三支柱全部核验通过',
              invoice: {
                ...project.invoice,
                paymentStatus:
                  action === 'finalize_payment' ? '已支付电汇' : '预批已通过待付款'
              },
              complianceDossier: project.complianceDossier
                ? {
                    ...project.complianceDossier,
                    auditLockedCleared: true,
                    archivedAt:
                      action === 'archive' ? nowTimestamp : project.complianceDossier.archivedAt,
                    archivedBy:
                      action === 'archive'
                        ? user?.name || '医工主管'
                        : project.complianceDossier.archivedBy,
                    auditTrail: [
                      {
                        id: `AUD-PASS-${Date.now()}`,
                        timestamp: nowTimestamp,
                        operatorName: user?.name || '医工主管',
                        operatorRole: user?.role || '台账管理员',
                        action:
                          action === 'pre_approval'
                            ? '审计校验通过·出具费用预批单'
                            : action === 'finalize_payment'
                              ? '确认财务付款核销'
                              : '项目全套审计档案归档',
                        detail: `项目 #${id} 已通过三支柱审计检查（${evalRes.requiredModeMeta.label}），合规放行。`
                      },
                      ...(project.complianceDossier.auditTrail || [])
                    ]
                  }
                : undefined
            };
            upsertDynamicProjectRecord(updatedProj);
          }
        }

        res.json({
          success: true,
          projectId: id,
          action: action || 'inspect',
          timestamp: new Date().toISOString()
        });
      } catch (err: any) {
        res.status(500).json({ success: false, error: err.message });
      }
    }
  );

  // ==================== 4. 电子审批流持久化与项目台账自动回写 ====================
  const canReadInternalApprovals = (user: UserIdentityLike | null): boolean =>
    resolveRoleArchetype(user) !== 'vendor';
  const canWriteInternalApprovals = (user: UserIdentityLike | null): boolean =>
    Boolean(user) && resolveRoleArchetype(user) !== 'vendor';

  app.get(
    '/api/approvals',
    requireRbac(canReadInternalApprovals, '查看院内电子审批单'),
    (_req, res) => {
      const validApprovals = getApprovals().filter(
        a =>
          a &&
          typeof a.id === 'string' &&
          a.id.trim().length > 0 &&
          typeof a.status === 'string' &&
          a.status.trim().length > 0
      );
      res.json({ success: true, data: validApprovals });
    }
  );

  app.post(
    '/api/approvals',
    requireRbac(canWriteInternalApprovals, '提交院内电子审批申请'),
    (req, res) => {
      try {
        const rawPayload = req.body as Partial<ApprovalApplication>;
        if (!rawPayload || !rawPayload.id || !rawPayload.title) {
          return res
            .status(400)
            .json({ success: false, error: '审批单数据不完整（缺少单号或标题）' });
        }
        const payload: ApprovalApplication = {
          ...rawPayload,
          id: String(rawPayload.id).trim(),
          title: String(rawPayload.title).trim(),
          status: (typeof rawPayload.status === 'string' && rawPayload.status.trim()
            ? rawPayload.status.trim()
            : 'pending_dept') as ApprovalApplication['status']
        } as ApprovalApplication;

        const approvals = [...getApprovals()];
        const idx = approvals.findIndex(a => a.id === payload.id);
        if (idx >= 0) {
          approvals[idx] = { ...approvals[idx], ...payload };
        } else {
          approvals.unshift(payload);
        }
        setApprovals(approvals);

        const linkedProj =
          (payload.linkedProjectId ? findMergedProjectById(payload.linkedProjectId) : undefined) ||
          (payload.linkedWorkOrderId
            ? getMergedProjectLedger().find(
                p => p.complianceDossier?.sourceWorkOrderId === payload.linkedWorkOrderId
              )
            : undefined);
        if (linkedProj) {
          const prevDossier = linkedProj.complianceDossier || {
            hasCost: true,
            estimatedAmount: normalizeYuanExact(
              payload.estimatedBudget ||
                payload.partEstimatedCost ||
                payload.estimatedCost ||
                linkedProj.invoice?.totalAmount ||
                0
            ),
            requiredMode: resolveProcurementMode(
              true,
              normalizeYuanExact(linkedProj.invoice?.totalAmount || 0)
            ),
            approvalProof: { mode: 'electronic' as const },
            comparisonQuotes: [],
            meetingMinutes: [],
            auditTrail: []
          };
          const updatedProj: HospitalProjectRecord = {
            ...linkedProj,
            approvalStatus:
              payload.status === 'approved' || payload.status === 'archived'
                ? '电子审批已通过'
                : `电子审批中 (${payload.id})`,
            complianceDossier: {
              ...prevDossier,
              approvalProof: {
                ...prevDossier.approvalProof,
                mode: prevDossier.approvalProof?.paperDocNo ? 'both' : 'electronic',
                electronicApprovalId: payload.id,
                electronicApprovalTitle: payload.title,
                electronicStatus: payload.status
              },
              auditTrail: [
                {
                  id: `AUD-APP-${Date.now()}`,
                  timestamp: new Date().toISOString().replace('T', ' ').slice(0, 16),
                  operatorName: payload.applicantName || '经办人',
                  operatorRole: payload.applicantDepartment || '申请科室',
                  action: '关联电子审批单',
                  detail: `已关联电子审批单 ${payload.id}（状态：${payload.currentApprovalNode || payload.status}）`
                },
                ...(prevDossier.auditTrail || [])
              ]
            }
          };
          upsertDynamicProjectRecord(updatedProj);
        }

        if (payload.sourceReplacementDemandId && onMarkReplacementDemandApplied) {
          onMarkReplacementDemandApplied(payload.sourceReplacementDemandId, payload.id);
        }

        void enqueueCaoliaoDomainWriteback(buildApprovalWritebackInput(payload, getEquipment()));

        res.json({ success: true, data: payload });
      } catch (err: any) {
        res.status(500).json({ success: false, error: err.message });
      }
    }
  );

  function buildProcurementProjectFromApproval(appRecord: ApprovalApplication): HospitalProjectRecord {
    const today = new Date().toISOString().slice(0, 10);
    const nowTs = new Date().toISOString().replace('T', ' ').slice(0, 16);
    const estAmount = normalizeYuanExact(
      appRecord.estimatedBudget || appRecord.partEstimatedCost || appRecord.estimatedCost || 0
    );
    const requiredMode = resolveProcurementMode(true, estAmount);
    const projId = `PROC-${today.slice(0, 4)}-${appRecord.id.replace(/[^0-9A-Za-z]/g, '').slice(-6)}`;
    const targetName = appRecord.targetEquipmentName || appRecord.equipmentName || appRecord.title;
    const taxSplit = splitTaxInclusiveExact(estAmount, 0.13);

    return {
      id: projId,
      department: appRecord.applicantDepartment || '临床科室',
      repairInfo: `【采购论证立项】${targetName} × ${appRecord.targetCount || 1}台`,
      repairDate: appRecord.createdAt?.slice(0, 10) || today,
      approvalStatus: '电子审批终审通过',
      approvalDate: appRecord.createdAt?.slice(0, 10) || today,
      approvalContent: `${appRecord.title}${appRecord.budgetPoolName ? `（预算来源：${appRecord.budgetPoolName}）` : ''}`,
      approvedDate: today,
      projectName: `${appRecord.applicantDepartment || ''} ${targetName}（${appRecord.targetCount || 1}台）采购立项`.trim(),
      preApprovalPrintDate: '',
      inquiryDate: '',
      bargainBatch: '',
      bargainDate: '',
      deptConfirmStatus: '科室论证已通过',
      deptConfirmContent: appRecord.clinicalNecessityReason || '临床增配/更新论证已通过装备委员会终审',
      deptConfirmDate: today,
      preApprovalStatus: '未打印预批',
      preApprovalPassTime: '',
      dateValidation: '合规校验通过',
      relatedDocsCount: 1,
      category: '设备购置',
      remarks: `由业务审批单 ${appRecord.id} 终审通过自动下推立项${appRecord.sourceScrapOrderId ? `（替换报废单 ${appRecord.sourceScrapOrderId}）` : ''}`,
      vendor: {
        companyName: '待比价/招标确定中标供应商',
        creditCode: '',
        contactPerson: '',
        contactPhone: '',
        address: '',
        qualification: '',
        bankName: '',
        bankAccount: '',
        rating: 5,
        serviceScope: '医疗设备供货与安装培训'
      },
      invoice: {
        invoiceType: '增值税专用发票',
        invoiceCode: '',
        invoiceNumber: '',
        amountWithoutTax: taxSplit.amountWithoutTax,
        taxRate: 0.13,
        taxAmount: taxSplit.taxAmount,
        totalAmount: estAmount,
        totalAmountChinese: `人民币${estAmount.toLocaleString('zh-CN')}元`,
        invoiceDate: '',
        taxCheckStatus: 'pending_check',
        taxOffice: '待开票查验',
        paymentStatus: '待提交发票'
      },
      complianceDossier: {
        equipmentId: appRecord.equipmentId,
        equipmentName: targetName,
        equipmentModel: appRecord.targetModel || appRecord.equipmentModel || '',
        hasCost: true,
        estimatedAmount: estAmount,
        approvedBudgetAmount: estAmount,
        requiredMode,
        createdFromStage: 'manual',
        approvalProof: {
          mode: 'electronic',
          electronicApprovalId: appRecord.id,
          electronicApprovalTitle: appRecord.title,
          electronicStatus: appRecord.status,
          verified: true
        },
        comparisonQuotes: [],
        meetingMinutes: [],
        auditTrail: [
          {
            id: `AUD-PROC-${Date.now()}`,
            timestamp: nowTs,
            operatorName:
              appRecord.auditLogs?.[appRecord.auditLogs.length - 1]?.operatorName || '装备委员会',
            operatorRole: '论证终审自动立项',
            action: '采购论证通过自动下推立项',
            detail: `审批单 ${appRecord.id} 终审通过，已自动生成采购立项 #${projId}（核定预算 ¥${estAmount.toLocaleString()}，合规路径：${requiredMode}）`
          }
        ]
      }
    };
  }

  function buildScrapOrderFromApproval(appRecord: ApprovalApplication): EquipmentScrapOrder {
    const today = new Date().toISOString().slice(0, 10);
    const nowStr = new Date().toLocaleString('zh-CN', { hour12: false });
    const eq = getEquipment().find(e => e.id === (appRecord.equipmentId || appRecord.targetEquipmentId));
    const origPrice = Number(eq?.purchasePrice || appRecord.equipmentPurchasePrice || 100000);
    const repairCost = Number(
      appRecord.equipmentCumulativeMaintenanceCost ||
        (eq?.repairRecords || []).reduce((s, r) => s + (r.cost || 0), 0) ||
        0
    );
    const ratio = origPrice > 0 ? Math.round((repairCost / origPrice) * 100) : 0;
    const isRadiation = Boolean(
      eq?.regulatoryDomains?.includes('radiation_device') ||
        (eq?.name || appRecord.equipmentName || '').toLowerCase().includes('x射线') ||
        (eq?.name || appRecord.equipmentName || '').toLowerCase().includes('ct') ||
        (eq?.name || appRecord.equipmentName || '').toLowerCase().includes('dr')
    );

    const reasonMap: Record<string, EquipmentScrapOrder['scrapReasonType']> = {
      beyond_repair: 'damaged_unrepairable',
      obsolete_parts_unavailable: 'damaged_unrepairable',
      safety_hazard: 'safety_environmental_hazard',
      economically_unfeasible: 'maintenance_cost_excessive'
    };

    const scrapId = `SCRAP-APP-${appRecord.id.replace(/[^0-9A-Za-z]/g, '').slice(-6)}`;
    return {
      id: scrapId,
      applicationNo: `BF-${today.slice(0, 4)}-${Date.now().toString().slice(-4)}`,
      equipmentId: eq?.id || appRecord.equipmentId || '',
      assetNumber: eq?.assetNo || eq?.id || appRecord.equipmentId || '-',
      equipmentName: eq?.name || appRecord.equipmentName || appRecord.title,
      model: eq?.model || appRecord.equipmentModel || '标准型',
      department: eq?.department || appRecord.applicantDepartment || '临床科室',
      purchaseDate: eq?.purchaseDate || eq?.enableDate || appRecord.equipmentPurchaseDate || '2018-01-01',
      originalValue: origPrice,
      netBookValue: Math.round(origPrice * 0.05),
      accumulatedDepreciation: Math.round(origPrice * 0.95),
      accumulatedRepairCost: repairCost,
      repairToValueRatio: ratio,
      actualUsageYears: 8,
      ratedLifespanYears: 8,
      applicantName: appRecord.applicantName || '科室经办人',
      applicantPhone: appRecord.applicantPhone || '',
      scrapReasonType: reasonMap[appRecord.scrapCategory || ''] || 'exceeded_lifespan',
      scrapReasonDetail: appRecord.technicalEvaluation || appRecord.safetyHazardNotice || appRecord.title,
      applicationDate: appRecord.createdAt?.slice(0, 10) || today,
      stage: isRadiation ? 'environmental_safety_clearance' : 'fiscal_approval',
      technicalAppraisalNotes: appRecord.technicalEvaluation || '院内审批中心技术鉴定与终审已通过，转入国资处置与财政批复阶段。',
      appraiserEngineer: appRecord.auditLogs?.[1]?.operatorName || '医学装备科',
      appraisalDate: today,
      appraisalRating: 'scrap_mandatory',
      expertSignatures: [
        {
          role: 'clinical_director',
          roleTitle: '临床使用科室主任',
          userName: appRecord.auditLogs?.[0]?.operatorName || '科室主任',
          verdict: 'approved',
          comment: '科室同意报废申请。',
          signatureDate: today
        },
        {
          role: 'biomedical_engineer',
          roleTitle: '医工技术鉴定工程师',
          userName: appRecord.auditLogs?.[1]?.operatorName || '医工工程师',
          verdict: 'approved',
          comment: appRecord.technicalEvaluation || '经鉴定符合报废标准。',
          signatureDate: today
        },
        {
          role: 'equipment_director',
          roleTitle: '医学装备科科长',
          userName: '医学装备科',
          verdict: 'approved',
          comment: '审批中心联审已通过。',
          signatureDate: today
        },
        {
          role: 'finance_director',
          roleTitle: '财务资产管理科长',
          userName: '杨世杰',
          verdict: 'approved',
          comment: '转入财政批复及残值竞拍阶段。',
          signatureDate: today
        },
        {
          role: 'vp_medical_technology',
          roleTitle: '分管副院长',
          userName: appRecord.auditLogs?.[appRecord.auditLogs.length - 1]?.operatorName || '分管副院长',
          verdict: 'approved',
          comment: '终审同意报废处置。',
          signatureDate: today
        }
      ],
      hazardClearance: {
        hasRadiationSource: isRadiation,
        hasHeavyMetalsOrMercury: false,
        dataSecuritySanitized: !isRadiation
      },
      salvageAmount: Number(appRecord.salvageValueEstimate || 0),
      isLedgerDeregistered: false,
      linkedApprovalId: appRecord.id,
      createdAt: nowStr,
      updatedAt: nowStr
    };
  }

  app.put(
    '/api/approvals/:id',
    requireRbac(canWriteInternalApprovals, '更新或批复院内电子审批单'),
    (req, res) => {
      try {
        const { id } = req.params;
        const patch = req.body || {};
        const approvals = [...getApprovals()];
        const idx = approvals.findIndex(a => a.id === id);
        let saved: ApprovalApplication;
        if (idx >= 0) {
          saved = { ...approvals[idx], ...patch, id };
          approvals[idx] = saved;
        } else {
          saved = { ...patch, id };
          approvals.unshift(saved);
        }

        let createdProject: HospitalProjectRecord | null = null;
        let createdScrapOrder: EquipmentScrapOrder | null = null;
        const isPassed = saved.status === 'approved' || saved.status === 'archived';

        // 闭环打通①：采购论证终审通过 -> 自动在《设备项目台账》生成采购立项单
        if (isPassed && saved.type === 'procurement_increase' && !saved.linkedProjectId) {
          const newProj = buildProcurementProjectFromApproval(saved);
          createdProject = upsertDynamicProjectRecord(newProj);
          saved = { ...saved, linkedProjectId: createdProject.id };
          if (idx >= 0) approvals[idx] = saved;
          else approvals[0] = saved;
        }

        // 闭环打通②：报废审批终审通过 -> 自动同步进入《设备报废处置》统一主线办理财政批复与残值销账
        if (isPassed && saved.type === 'scrap_disposal' && !saved.linkedScrapOrderId && upsertScrapOrder) {
          const newScrap = buildScrapOrderFromApproval(saved);
          createdScrapOrder = upsertScrapOrder(newScrap);
          saved = { ...saved, linkedScrapOrderId: createdScrapOrder.id };
          if (idx >= 0) approvals[idx] = saved;
          else approvals[0] = saved;
        }

        setApprovals(approvals);

        const matchingProjects = getMergedProjectLedger().filter(
          p =>
            p.complianceDossier?.approvalProof?.electronicApprovalId === id ||
            (saved.linkedProjectId && p.id === saved.linkedProjectId) ||
            (saved.linkedWorkOrderId &&
              p.complianceDossier?.sourceWorkOrderId === saved.linkedWorkOrderId)
        );
        matchingProjects.forEach(proj => {
          if (!proj.complianceDossier) return;
          upsertDynamicProjectRecord({
            ...proj,
            approvalStatus: isPassed ? '电子审批终审通过' : proj.approvalStatus,
            approvedDate: isPassed ? new Date().toISOString().slice(0, 10) : proj.approvedDate,
            complianceDossier: {
              ...proj.complianceDossier,
              approvalProof: {
                ...proj.complianceDossier.approvalProof,
                mode: proj.complianceDossier.approvalProof.paperDocNo ? 'both' : 'electronic',
                electronicApprovalId: id,
                electronicApprovalTitle: saved.title,
                electronicStatus: saved.status
              },
              auditTrail: [
                {
                  id: `AUD-APPS-${Date.now()}`,
                  timestamp: new Date().toISOString().replace('T', ' ').slice(0, 16),
                  operatorName:
                    saved.auditLogs?.[saved.auditLogs.length - 1]?.operatorName || '审批节点',
                  operatorRole: saved.currentApprovalNode || '审批人',
                  action: `电子审批状态更新：${saved.status}`,
                  detail: `关联电子审批单 ${id} 已流转至：${saved.currentApprovalNode || saved.status}`
                },
                ...(proj.complianceDossier.auditTrail || [])
              ]
            }
          });
        });

        void enqueueCaoliaoDomainWriteback(buildApprovalWritebackInput(saved, getEquipment()));

        res.json({
          success: true,
          data: saved,
          createdProject,
          createdScrapOrder
        });
      } catch (err: any) {
        res.status(500).json({ success: false, error: err.message });
      }
    }
  );

  // 手动一键下推已获批的采购论证单至《设备项目台账》
  app.post(
    '/api/approvals/:id/promote-project',
    requireRbac(canWriteInternalApprovals, '将已通过论证的采购申请下推至采购项目台账'),
    (req, res) => {
      try {
        const { id } = req.params;
        const approvals = [...getApprovals()];
        const idx = approvals.findIndex(a => a.id === id);
        if (idx < 0) return res.status(404).json({ success: false, error: '未找到指定审批单' });
        const target = approvals[idx];
        if (target.linkedProjectId) {
          const existing = findMergedProjectById(target.linkedProjectId);
          return res.json({ success: true, data: target, project: existing, alreadyExists: true });
        }
        const created = upsertDynamicProjectRecord(buildProcurementProjectFromApproval(target));
        const updated: ApprovalApplication = { ...target, linkedProjectId: created.id };
        approvals[idx] = updated;
        setApprovals(approvals);
        res.json({ success: true, data: updated, project: created });
      } catch (err: any) {
        res.status(500).json({ success: false, error: err.message });
      }
    }
  );

  // ==================== 5. 招标项目持久化与中标结果联动台账 ====================
  app.get('/api/bidding-projects', requireRbac(u => Boolean(u), '读取招标采购项目台账'), (_req, res) => {
    res.json({ success: true, data: getBiddingProjects() });
  });

  app.post(
    '/api/bidding-projects',
    requireRbac(canOperateProjectLedgerByPolicy, '新增或保存招标项目'),
    (req, res) => {
      try {
        const payload = req.body as BiddingProject;
        if (!payload || !payload.id) {
          return res.status(400).json({ success: false, error: '招标项目数据不完整' });
        }
        const biddingList = [...getBiddingProjects()];
        const idx = biddingList.findIndex(b => b.id === payload.id);
        if (idx >= 0) {
          biddingList[idx] = { ...biddingList[idx], ...payload };
        } else {
          biddingList.unshift(payload);
        }
        setBiddingProjects(biddingList);
        res.json({ success: true, data: payload });
      } catch (err: any) {
        res.status(500).json({ success: false, error: err.message });
      }
    }
  );

  app.put(
    '/api/bidding-projects/:id',
    requireRbac(canOperateProjectLedgerByPolicy, '更新招标项目及定标状态'),
    (req, res) => {
      try {
        const { id } = req.params;
        const patch = req.body || {};
        const biddingList = [...getBiddingProjects()];
        const idx = biddingList.findIndex(b => b.id === id);
        let saved: BiddingProject;
        if (idx >= 0) {
          saved = { ...biddingList[idx], ...patch, id };
          biddingList[idx] = saved;
        } else {
          saved = { ...patch, id };
          biddingList.unshift(saved);
        }
        setBiddingProjects(biddingList);

        if (saved.status === 'WON' || saved.status === 'CLOSED') {
          getDynamicProjectLedger().forEach(proj => {
            if (
              proj.complianceDossier?.biddingRecord?.linkedBiddingId === id ||
              proj.complianceDossier?.biddingRecord?.biddingNo === id
            ) {
              const winAmt = normalizeYuanExact(
                saved.winningAmount || proj.complianceDossier.biddingRecord.winningAmount || 0
              );
              upsertDynamicProjectRecord({
                ...proj,
                vendor: saved.winningVendor
                  ? { ...proj.vendor, companyName: saved.winningVendor }
                  : proj.vendor,
                complianceDossier: {
                  ...proj.complianceDossier,
                  biddingRecord: {
                    ...proj.complianceDossier.biddingRecord,
                    winningVendor:
                      saved.winningVendor || proj.complianceDossier.biddingRecord.winningVendor,
                    winningAmount: winAmt,
                    status: 'awarded'
                  }
                }
              });
            }
          });
        }

        res.json({ success: true, data: saved });
      } catch (err: any) {
        res.status(500).json({ success: false, error: err.message });
      }
    }
  );

  // ==================== 6. 现场自修转外协协同派工 + 外协协同单 CRUD ====================
  app.post(
    '/api/work-orders/:id/escalate-outsource',
    requireRbac(canExecuteFieldRepairByPolicy, '现场排查转外协派工'),
    (req, res) => {
      try {
        const { id } = req.params;
        const {
          operatorName,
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
          syncToVendorPortal
        } = req.body || {};

        if (!externalPartner || !String(externalPartner).trim()) {
          return res
            .status(400)
            .json({ success: false, error: '请选择或填写外协原厂/维保服务商名称' });
        }

        const nowStr = new Date().toISOString().replace('T', ' ').slice(0, 16);
        const serviceMode = outsourceServiceMode || 'single_paid_quote';
        const shouldQuote =
          typeof requiresVendorQuote === 'boolean'
            ? requiresVendorQuote
            : serviceMode === 'single_paid_quote' || serviceMode === 'factory_return';
        const extId = `EXT-${String(id).replace(/[^A-Za-z0-9]/g, '').slice(-10)}`;
        const escCost = normalizeYuanExact(estimatedOutsourceCost || 0);

        let foundOrder: any = null;
        const escalationNote = {
          id: `DISC-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
          authorName: operatorName || '现场工程师',
          authorRole: '院内排查转外协',
          content: `现场拆机/检测判定需原厂或第三方协同处理，已转为外协派工至【${externalPartner}】${externalContractNo ? `(合同:${externalContractNo})` : ''}。原因：${outsourceReason || '核心部件故障/需原厂专有工具定标'}`,
          timestamp: nowStr,
          actionType: 'discussion'
        };

        let nextWorkOrders = getWorkOrders().map(o => {
          if (o.id === id) {
            const prevDiscussions = Array.isArray(o.internalDiscussions)
              ? o.internalDiscussions
              : [];
            foundOrder = {
              ...o,
              status: 'waiting_parts',
              dispatchChannel: 'outsourced',
              externalVendorId: externalVendorId || o.externalVendorId || 'ISO-001',
              externalPartner: String(externalPartner).trim(),
              externalVendorShortName: externalVendorShortName || String(externalPartner).trim(),
              externalVendorType: externalVendorType || 'manufacturer',
              externalVendorContact: externalVendorContact || '',
              externalVendorPhone: externalVendorPhone || '',
              externalContractNo: externalContractNo || '',
              outsourceServiceMode: serviceMode,
              outsourceReason: outsourceReason || '',
              estimatedOutsourceCost: escCost > 0 ? escCost : undefined,
              requiresVendorQuote: shouldQuote,
              vendorDispatchTime: nowStr,
              vendorStatus: shouldQuote ? 'pending_quote' : 'dispatched_to_vendor',
              linkedVendorOrderId: o.linkedVendorOrderId || extId,
              internalDiscussions: [...prevDiscussions, escalationNote]
            };
            return foundOrder;
          }
          return o;
        });

        if (!foundOrder) {
          return res.status(404).json({ success: false, error: '未找到对应派工工单' });
        }

        let createdVendorCollabOrder: any = null;
        if (syncToVendorPortal !== false) {
          createdVendorCollabOrder = upsertVendorCollabFromWorkOrder(
            foundOrder,
            operatorName || foundOrder.assignedEngineerName || '现场工程师'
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
        if (isWorkOrderPaid(foundOrder) || escCost > 0) {
          linkedProject = upsertProjectFromWorkOrderServer(foundOrder, {
            stage: 'field_operation',
            operatorName: operatorName || foundOrder.assignedEngineerName || '现场工程师',
            estimatedAmount: escCost,
            hasCost: true
          });
          foundOrder.hasCost = true;
          foundOrder.estimatedCost = escCost > 0 ? escCost : foundOrder.estimatedCost;
          foundOrder.costTriggerStage = 'field_operation';
          foundOrder.linkedProjectId = linkedProject.id;
          foundOrder.requiredComplianceMode = linkedProject.complianceDossier?.requiredMode;
          foundOrder.auditArchiveStatus = 'pending_audit';
          nextWorkOrders = nextWorkOrders.map(o => (o.id === id ? foundOrder : o));
        }

        setWorkOrders(nextWorkOrders);

        void enqueueCaoliaoDomainWriteback(
          buildWorkOrderWritebackInput(
            foundOrder,
            'wo_escalated_outsource',
            getEquipment(),
            operatorName || foundOrder.assignedEngineerName || '现场工程师'
          )
        );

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
                  return {
                    ...r,
                    technician: `外协: ${foundOrder.externalVendorShortName || foundOrder.externalPartner} (监护: ${foundOrder.assignedEngineerName || operatorName || '医工'})`,
                    status: '待配件'
                  };
                }
                return r;
              })
            };
            setEquipment(equipmentList);
          }
        }

        res.json({
          success: true,
          message: `已成功转为外协派工【${foundOrder.externalPartner}】，协同单号：${foundOrder.linkedVendorOrderId}${linkedProject ? `，已同步立项至设备项目台账(${linkedProject.id})` : ''}`,
          order: foundOrder,
          data: foundOrder,
          vendorCollabOrder: createdVendorCollabOrder,
          linkedProject
        });
      } catch (e: any) {
        res.status(500).json({ success: false, error: e.message });
      }
    }
  );

  app.get('/api/vendor-collaboration/orders', requireRbac(u => Boolean(u), '读取外协维保协同派工单'), (_req, res) => {
    res.json({
      success: true,
      data: getVendorCollabOrders()
    });
  });

  app.post(
    '/api/vendor-collaboration/orders',
    requireRbac(canParticipateDispatchDiscussionByPolicy, '创建医院外协协同派工单'),
    (req, res) => {
      try {
        const payload = req.body;
        if (!payload || !payload.id) {
          return res.status(400).json({ success: false, error: '外协协同单数据不完整' });
        }
        const orders = [...getVendorCollabOrders()];
        const idx = orders.findIndex(
          (o: any) =>
            o.id === payload.id || (payload.workOrderId && o.workOrderId === payload.workOrderId)
        );
        if (idx >= 0) {
          orders[idx] = normalizeServerVendorCollabOrder({ ...orders[idx], ...payload });
        } else {
          orders.unshift(normalizeServerVendorCollabOrder(payload));
        }
        setVendorCollabOrders(orders);
        res.json({ success: true, data: orders[idx >= 0 ? idx : 0] });
      } catch (e: any) {
        res.status(500).json({ success: false, error: e.message });
      }
    }
  );

  const canOperateVendorCollabOrder = (user: UserIdentityLike | null): boolean => {
    if (!user) return false;
    const arch = resolveRoleArchetype(user);
    return (
      arch === 'vendor' ||
      canParticipateDispatchDiscussionByPolicy(user) ||
      canOperateProjectLedgerByPolicy(user) ||
      canApproveFinanceOrAuditByPolicy(user)
    );
  };

  app.put(
    '/api/vendor-collaboration/orders/:id',
    requireRbac(canOperateVendorCollabOrder, '更新外协协同报价与维修单'),
    (req, res) => {
      try {
        const { id } = req.params;
        const patch = req.body || {};
        const reqUser = extractRequestUser(req);
        const reqArch = resolveRoleArchetype(reqUser);
        const orders = [...getVendorCollabOrders()];
        const idx = orders.findIndex((o: any) => o.id === id);
        const existingOrder = idx >= 0 ? orders[idx] : null;

        // 供应商端防越权校验：严禁供应商自行归档入库，或跳过院方议价底价擅自核准进入维修状态
        if (reqArch === 'vendor') {
          if (!existingOrder) {
            return res.status(403).json({
              success: false,
              error: '权限不足：外部服务商无权新建医院外协协同单'
            });
          }
          if (patch.status === 'ARCHIVED') {
            return res.status(403).json({
              success: false,
              error: '权限不足：外协协同单最终归档入库仅限医院医学工程主管操作'
            });
          }
          if (
            patch.status === 'APPROVED_REPAIRING' &&
            existingOrder.status !== 'APPROVED_REPAIRING'
          ) {
            const existingRounds = Array.isArray(existingOrder.negotiationRounds)
              ? existingOrder.negotiationRounds
              : [];
            const latestHospitalRound =
              existingRounds.length > 0 ? existingRounds[existingRounds.length - 1] : null;
            const hospitalDemandedPrice = normalizeYuanExact(
              latestHospitalRound?.demandedPrice || 0
            );
            const proposedFinalPrice = normalizeYuanExact(patch.finalNegotiatedPrice || 0);
            const canVendorAcceptHospitalTarget =
              existingOrder.status === 'MULTI_DEPT_NEGOTIATING' &&
              hospitalDemandedPrice > 0 &&
              proposedFinalPrice > 0 &&
              proposedFinalPrice <= hospitalDemandedPrice;

            if (!canVendorAcceptHospitalTarget) {
              return res.status(403).json({
                success: false,
                error:
                  '权限不足：未经医院多科室议价核定目标底价，外部服务商无权擅自审批进入核准维修状态'
              });
            }
          }
        }

        let savedOrder: any;
        if (idx >= 0) {
          savedOrder = normalizeServerVendorCollabOrder({ ...orders[idx], ...patch, id });
        } else {
          savedOrder = normalizeServerVendorCollabOrder({ ...patch, id });
        }

        // 审计强阻断检查：若外协协同单拟归档入库且涉及费用，必须先通过关联项目台账三支柱校验
        const linkedProj = getMergedProjectLedger().find(
          p =>
            p.complianceDossier?.linkedVendorOrderId === id ||
            p.complianceDossier?.sourceVendorOrderId === id ||
            (savedOrder.workOrderId &&
              p.complianceDossier?.sourceWorkOrderId === savedOrder.workOrderId)
        );

        if (patch.status === 'ARCHIVED' && linkedProj) {
          const tempVendorOrders =
            idx >= 0
              ? orders.map((o: any, i: number) => (i === idx ? savedOrder : o))
              : [savedOrder, ...orders];
          const evalRes = evaluateProjectAuditCompliance(linkedProj, {
            approvals: getApprovals(),
            vendorOrders: tempVendorOrders,
            biddingProjects: getBiddingProjects()
          });
          if (!evalRes.isAuditReady) {
            return res.status(409).json({
              success: false,
              auditBlocked: true,
              missingItems: evalRes.missingItems,
              error: `审计合规强阻断：关联项目 #${linkedProj.id} 尚未完成三支柱资料（${evalRes.missingItems.join('；')}），禁止归档入库！`
            });
          }
        }

        if (idx >= 0) {
          orders[idx] = savedOrder;
        } else {
          orders.unshift(savedOrder);
        }
        setVendorCollabOrders(orders);

        // 同步议价结果与发票状态回设备项目台账（采用整数分定点数价税分离）
        const agreedPrice = normalizeYuanExact(
          savedOrder.finalNegotiatedPrice || savedOrder.quoteGrandTotal || 0
        );
        if (linkedProj && linkedProj.complianceDossier) {
          const negotiationAgreed = [
            'APPROVED_REPAIRING',
            'COMPLETED_PENDING_INVOICE',
            'INVOICE_UPLOADED',
            'ARCHIVED'
          ].includes(savedOrder.status);
          const splitTax =
            agreedPrice > 0
              ? splitTaxInclusiveExact(agreedPrice, linkedProj.invoice?.taxRate ?? 0.13)
              : null;
          upsertDynamicProjectRecord({
            ...linkedProj,
            vendor: savedOrder.vendorName
              ? {
                  ...linkedProj.vendor,
                  companyName: savedOrder.vendorName,
                  contactPerson: savedOrder.vendorContact || linkedProj.vendor.contactPerson,
                  contactPhone: savedOrder.vendorPhone || linkedProj.vendor.contactPhone
                }
              : linkedProj.vendor,
            invoice:
              splitTax && agreedPrice > 0
                ? {
                    ...linkedProj.invoice,
                    totalAmount: splitTax.totalAmount,
                    amountWithoutTax: splitTax.amountWithoutTax,
                    taxAmount: splitTax.taxAmount,
                    invoiceNumber:
                      savedOrder.invoiceRecord?.invoiceNo || linkedProj.invoice.invoiceNumber,
                    invoiceCode:
                      savedOrder.invoiceRecord?.invoiceCode || linkedProj.invoice.invoiceCode,
                    invoiceDate:
                      savedOrder.invoiceRecord?.invoiceDate || linkedProj.invoice.invoiceDate
                  }
                : linkedProj.invoice,
            complianceDossier: {
              ...linkedProj.complianceDossier,
              linkedVendorOrderId: savedOrder.id,
              negotiationCompleted:
                negotiationAgreed || linkedProj.complianceDossier.negotiationCompleted,
              negotiationFinalPrice:
                agreedPrice > 0
                  ? agreedPrice
                  : linkedProj.complianceDossier.negotiationFinalPrice,
              negotiationDate: negotiationAgreed
                ? new Date().toISOString().slice(0, 10)
                : linkedProj.complianceDossier.negotiationDate,
              negotiationBatch: savedOrder.id
            }
          });
        }

        // 若关联院内派工单，同步外协进展状态与维保费用
        if (savedOrder.workOrderId) {
          const statusMap: Record<string, string> = {
            PENDING_QUOTE: 'pending_quote',
            MULTI_DEPT_NEGOTIATING: 'negotiating',
            APPROVED_REPAIRING: 'vendor_on_site',
            COMPLETED_PENDING_INVOICE: 'completed_pending_acceptance',
            INVOICE_UPLOADED: 'completed_pending_acceptance',
            ARCHIVED: 'archived'
          };
          let woChanged = false;
          const nextWorkOrders = getWorkOrders().map(wo => {
            if (wo.id === savedOrder.workOrderId) {
              woChanged = true;
              return {
                ...wo,
                linkedVendorOrderId: savedOrder.id,
                vendorStatus: statusMap[savedOrder.status] || wo.vendorStatus,
                totalRepairCost: agreedPrice > 0 ? agreedPrice : wo.totalRepairCost
              };
            }
            return wo;
          });
          if (woChanged) setWorkOrders(nextWorkOrders);
        }

        res.json({ success: true, data: savedOrder });
      } catch (e: any) {
        res.status(500).json({ success: false, error: e.message });
      }
    }
  );
}
