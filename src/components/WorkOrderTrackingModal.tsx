import React from 'react';
import { createPortal } from 'react-dom';
import {
  EngineeringWorkOrder,
  BiomedicalEngineerProfile
} from '../types/dispatchTypes';
import {
  X,
  Clock,
  Wrench,
  CheckCircle2,
  AlertTriangle,
  MapPin,
  UserCheck,
  User,
  Phone,
  ShieldCheck,
  Calendar,
  Sparkles,
  Printer,
  ChevronRight,
  Layers,
  Building,
  Building2,
  Package,
  FileText,
  Star,
  ArrowRight,
  MessageSquare,
  Scale,
  FolderKanban,
  Lock,
  GitMerge,
  Scissors,
  ExternalLink,
  Image as ImageIcon,
  FileSignature,
  QrCode,
  Smartphone,
  Send
} from 'lucide-react';
import { WorkOrderStepBar, getWorkOrderFlowStage } from './WorkOrderStepBar';
import { RepairTrackingTimeline } from './RepairTrackingTimeline';
import { getVendorCollaborationOrders } from '../utils/vendorCollaborationData';
import { OUTSOURCE_SERVICE_MODE_LABELS } from '../utils/dispatchData';
import {
  isWorkOrderPaid,
  getWorkOrderEstimatedOrActualAmount,
  resolveProcurementMode,
  PROCUREMENT_MODE_META
} from '../utils/complianceAuditEngine';
import { CaoliaoMobileScanPreviewModal } from './CaoliaoMobileScanPreviewModal';
import { CaoliaoSyncReceiptSummary } from '../types/caoliaoBidirectionalTypes';
import {
  CAOLIAO_WRITEBACK_UPDATED_EVENT,
  WRITEBACK_STATUS_META,
  enqueueBidirectionalWriteback,
  fetchEntitySyncReceipt
} from '../utils/caoliaoWritebackClient';

function isSafeMediaUrl(url?: string): boolean {
  if (!url) return false;
  const trimmed = url.trim();
  return /^https?:\/\//i.test(trimmed) || trimmed.startsWith('/');
}

interface WorkOrderTrackingModalProps {
  isOpen: boolean;
  workOrder: EngineeringWorkOrder | null;
  allWorkOrders?: EngineeringWorkOrder[];
  onClose: () => void;
  onAssignEngineer?: (order: EngineeringWorkOrder) => void;
  onFieldOperation?: (order: EngineeringWorkOrder) => void;
  onClinicalAcceptance?: (order: EngineeringWorkOrder) => void;
  onPrint?: (order: EngineeringWorkOrder) => void;
  onCaoliaoMergedOrSplit?: (updatedOrder: EngineeringWorkOrder | null, message: string) => void;
  canDispatch?: boolean;
  canDiscuss?: boolean;
  canFieldOp?: boolean;
  canAccept?: boolean;
}

export const WorkOrderTrackingModal: React.FC<WorkOrderTrackingModalProps> = ({
  isOpen,
  workOrder,
  allWorkOrders = [],
  onClose,
  onAssignEngineer,
  onFieldOperation,
  onClinicalAcceptance,
  onPrint,
  onCaoliaoMergedOrSplit,
  canDispatch = true,
  canDiscuss = true,
  canFieldOp = true,
  canAccept = true
}) => {
  // 仅当工单明确为外协派工时，才按协同单号或精确工单号匹配关联的外协维保协同单（避免院内自修误挂载同设备历史外协记录）
  const isOutsourcedWorkOrder = Boolean(
    workOrder &&
      (workOrder.dispatchChannel === 'outsourced' ||
        Boolean(workOrder.externalPartner && workOrder.externalPartner.trim()) ||
        Boolean(workOrder.linkedVendorOrderId && workOrder.linkedVendorOrderId.trim()))
  );

  const matchedVendorOrder = React.useMemo(() => {
    if (!workOrder || !isOutsourcedWorkOrder) return null;
    try {
      const orders = getVendorCollaborationOrders();
      return (
        orders.find(
          o =>
            (workOrder.linkedVendorOrderId && o.id === workOrder.linkedVendorOrderId) ||
            o.workOrderId === workOrder.id
        ) || null
      );
    } catch {
      return null;
    }
  }, [workOrder, isOutsourcedWorkOrder]);

  const [auditArchiving, setAuditArchiving] = React.useState(false);
  const [auditBlockError, setAuditBlockError] = React.useState<{
    message: string;
    missingItems: string[];
    linkedProjectId?: string;
  } | null>(null);
  const [auditClearedInfo, setAuditClearedInfo] = React.useState<string | null>(null);
  const [confirmSplitRecordNo, setConfirmSplitRecordNo] = React.useState<string | null>(null);
  const [isSplitting, setIsSplitting] = React.useState(false);
  const [showManualMergePicker, setShowManualMergePicker] = React.useState(false);
  const [selectedMergeTargetId, setSelectedMergeTargetId] = React.useState('');
  const [isMerging, setIsMerging] = React.useState(false);
  const [mergeFeedback, setMergeFeedback] = React.useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [woSyncReceipt, setWoSyncReceipt] = React.useState<CaoliaoSyncReceiptSummary | null>(null);
  const [isSyncingWoToCaoliao, setIsSyncingWoToCaoliao] = React.useState(false);
  const [isScanPreviewOpen, setIsScanPreviewOpen] = React.useState(false);

  // 备件库联动领料出库状态
  const [showPartPicker, setShowPartPicker] = React.useState(false);
  const [availableParts, setAvailableParts] = React.useState<any[]>([]);
  const [loadingParts, setLoadingParts] = React.useState(false);
  const [selectedPartId, setSelectedPartId] = React.useState('');
  const [issueQty, setIssueQty] = React.useState('1');
  const [issueRemark, setIssueRemark] = React.useState('');
  const [issuingPart, setIssuingPart] = React.useState(false);
  const [partFeedback, setPartFeedback] = React.useState<{ type: 'success' | 'warning' | 'error'; text: string } | null>(null);
  const [localPartsOverride, setLocalPartsOverride] = React.useState<any[] | null>(null);
  const [localTotalCostOverride, setLocalTotalCostOverride] = React.useState<number | null>(null);

  // 维保服务合同自动判保状态
  const [activeMaintContracts, setActiveMaintContracts] = React.useState<
    Array<{
      id: string;
      contractNo: string;
      title: string;
      vendorName: string;
      coverageType: string;
      endDate: string;
      responseSlaHours: number;
    }>
  >([]);

  React.useEffect(() => {
    setLocalPartsOverride(null);
    setLocalTotalCostOverride(null);
    setPartFeedback(null);
    setShowPartPicker(false);
    setActiveMaintContracts([]);

    if (!isOpen || !workOrder?.equipmentId) return;
    let cancelled = false;
    fetch(`/api/enterprise/maintenance-contracts/coverage/${encodeURIComponent(workOrder.equipmentId)}`)
      .then(r => (r.ok ? r.json() : null))
      .then(json => {
        if (!cancelled && json?.success && json.covered && Array.isArray(json.contracts)) {
          setActiveMaintContracts(json.contracts);
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [isOpen, workOrder?.id, workOrder?.equipmentId]);

  const loadAvailableSpareParts = React.useCallback(async () => {
    setLoadingParts(true);
    try {
      const res = await fetch('/api/spare-parts');
      const json = await res.json();
      if (res.ok && json?.success && Array.isArray(json.data?.parts)) {
        setAvailableParts(json.data.parts);
      }
    } catch {
      // ignore
    } finally {
      setLoadingParts(false);
    }
  }, []);

  const handleIssueSparePart = async () => {
    if (!workOrder || !selectedPartId) return;
    setIssuingPart(true);
    setPartFeedback(null);
    try {
      const res = await fetch(`/api/work-orders/${encodeURIComponent(workOrder.id)}/issue-parts`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          partId: selectedPartId,
          quantity: Number(issueQty) || 1,
          remarks: issueRemark.trim() || undefined
        })
      });
      const json = await res.json();
      if (!res.ok || !json?.success) {
        throw new Error(json?.error || '领料出库失败');
      }
      if (json.workOrder?.partsReplaced) {
        setLocalPartsOverride(json.workOrder.partsReplaced);
      }
      if (typeof json.workOrder?.totalRepairCost === 'number') {
        setLocalTotalCostOverride(json.workOrder.totalRepairCost);
      }
      setIssueQty('1');
      setIssueRemark('');
      await loadAvailableSpareParts();
      window.dispatchEvent(new CustomEvent('work_orders_updated'));
      window.dispatchEvent(new CustomEvent('medical_equipment_updated'));
      window.dispatchEvent(new CustomEvent('medtech:spare-parts-updated'));
      setPartFeedback({
        type: json.lowStockAlert ? 'warning' : 'success',
        text: json.lowStockAlert
          ? `已出库【${json.part?.name}】×${json.transaction?.quantity}（单号 ${json.transaction?.id}，计入成本 ¥${Number(json.transaction?.totalAmount || 0).toFixed(2)}）。注意：当前剩余库存 ${json.part?.currentStock}${json.part?.unit}，已低于安全库存水位！`
          : `已出库【${json.part?.name}】×${json.transaction?.quantity}（单号 ${json.transaction?.id}），已自动扣减库存并计入维修成本 ¥${Number(json.transaction?.totalAmount || 0).toFixed(2)}`
      });
    } catch (err: any) {
      setPartFeedback({ type: 'error', text: err?.message || '备件领料出库失败' });
    } finally {
      setIssuingPart(false);
    }
  };

  const manualMergeCandidates = React.useMemo(() => {
    if (!workOrder || !allWorkOrders.length) return [];
    return allWorkOrders
      .filter(o => o.id !== workOrder.id && o.source === 'caoliao' && !(o.mergedFollowupRecords && o.mergedFollowupRecords.length > 0))
      .sort((a, b) => {
        const aSameEq = (a.equipmentId && a.equipmentId === workOrder.equipmentId) || (a.caoliaoCodeId && a.caoliaoCodeId === workOrder.caoliaoCodeId) ? 1 : 0;
        const bSameEq = (b.equipmentId && b.equipmentId === workOrder.equipmentId) || (b.caoliaoCodeId && b.caoliaoCodeId === workOrder.caoliaoCodeId) ? 1 : 0;
        if (aSameEq !== bSameEq) return bSameEq - aSameEq;
        return String(b.reportTime || '').localeCompare(String(a.reportTime || ''));
      })
      .slice(0, 40);
  }, [workOrder, allWorkOrders]);

  React.useEffect(() => {
    setAuditBlockError(null);
    setAuditClearedInfo(null);
    setConfirmSplitRecordNo(null);
    setShowManualMergePicker(false);
    setSelectedMergeTargetId('');
    setMergeFeedback(null);
    setIsScanPreviewOpen(false);
  }, [isOpen, workOrder?.id]);

  React.useEffect(() => {
    if (!isOpen || !workOrder?.id) {
      setWoSyncReceipt(null);
      return;
    }
    let cancelled = false;
    const loadReceipt = async () => {
      try {
        const receipt = await fetchEntitySyncReceipt({
          businessEntityId: workOrder.id,
          codeId: workOrder.caoliaoCodeId
        });
        if (!cancelled) setWoSyncReceipt(receipt);
      } catch {
        if (!cancelled) setWoSyncReceipt(null);
      }
    };
    loadReceipt();
    const handleUpdated = () => loadReceipt();
    window.addEventListener(CAOLIAO_WRITEBACK_UPDATED_EVENT, handleUpdated);
    return () => {
      cancelled = true;
      window.removeEventListener(CAOLIAO_WRITEBACK_UPDATED_EVENT, handleUpdated);
    };
  }, [isOpen, workOrder?.id, workOrder?.status, workOrder?.caoliaoCodeId]);

  if (!isOpen || !workOrder) return null;

  const mergedFollowups = Array.isArray(workOrder.mergedFollowupRecords) ? workOrder.mergedFollowupRecords : [];
  const followupNos = Array.isArray(workOrder.followupCaoliaoRecordNos) ? workOrder.followupCaoliaoRecordNos : [];

  const handleConfirmSplit = async (followupRecordNo: string) => {
    if (isSplitting) return;
    setIsSplitting(true);
    setMergeFeedback(null);
    try {
      const resp = await fetch(`/api/work-orders/${encodeURIComponent(workOrder.id)}/split-caoliao-followup`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ followupRecordNo })
      });
      const json = await resp.json().catch(() => ({}));
      if (!resp.ok || !json.success) {
        setMergeFeedback({ type: 'error', text: json.error || '拆分操作失败，请核对当前账户权限' });
        return;
      }
      setConfirmSplitRecordNo(null);
      setMergeFeedback({ type: 'success', text: json.message || '已拆分为两张独立工单并登记豁免' });
      window.dispatchEvent(new CustomEvent('work_orders_updated'));
      window.dispatchEvent(new CustomEvent('medical_equipment_updated'));
      if (onCaoliaoMergedOrSplit) {
        onCaoliaoMergedOrSplit(json.primaryOrder || null, json.message || '已拆分为独立工单');
      }
    } catch {
      setMergeFeedback({ type: 'error', text: '网络请求失败，无法完成拆分' });
    } finally {
      setIsSplitting(false);
    }
  };

  const handleConfirmManualMerge = async () => {
    if (!selectedMergeTargetId || isMerging) return;
    setIsMerging(true);
    setMergeFeedback(null);
    try {
      const resp = await fetch(`/api/work-orders/${encodeURIComponent(workOrder.id)}/merge-caoliao-followup`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ followupWorkOrderId: selectedMergeTargetId })
      });
      const json = await resp.json().catch(() => ({}));
      if (!resp.ok || !json.success) {
        setMergeFeedback({ type: 'error', text: json.error || '手动合并失败，请核对当前账户权限' });
        return;
      }
      setShowManualMergePicker(false);
      setSelectedMergeTargetId('');
      setMergeFeedback({ type: 'success', text: json.message || '已成功合并为同一闭环工单' });
      window.dispatchEvent(new CustomEvent('work_orders_updated'));
      window.dispatchEvent(new CustomEvent('medical_equipment_updated'));
      if (onCaoliaoMergedOrSplit) {
        onCaoliaoMergedOrSplit(json.data || null, json.message || '已手动合并为同一闭环工单');
      }
    } catch {
      setMergeFeedback({ type: 'error', text: '网络请求失败，无法完成合并' });
    } finally {
      setIsMerging(false);
    }
  };

  const isPaidOrder = isWorkOrderPaid(workOrder);
  const effectiveOrderAmount = getWorkOrderEstimatedOrActualAmount(workOrder);
  const complianceMode = resolveProcurementMode(isPaidOrder, effectiveOrderAmount);

  const handleTriggerAuditArchive = async () => {
    if (auditArchiving) return;
    setAuditArchiving(true);
    setAuditBlockError(null);
    try {
      const resp = await fetch(`/api/work-orders/${encodeURIComponent(workOrder.id)}/audit-archive`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({})
      });
      const json = await resp.json().catch(() => ({}));
      if (resp.status === 409 || json.auditBlocked) {
        setAuditBlockError({
          message: json.error || '审计合规校验未通过，禁止归档',
          missingItems: Array.isArray(json.missingItems) ? json.missingItems : [],
          linkedProjectId: json.linkedProject?.id || workOrder.linkedProjectId
        });
        return;
      }
      if (!resp.ok || !json.success) {
        setAuditBlockError({
          message: json.error || '归档操作受限，请核对权限或合规凭证',
          missingItems: Array.isArray(json.missingItems) ? json.missingItems : []
        });
        return;
      }
      setAuditClearedInfo(`已通过三项审计核验，工单正式归档（${json.data?.auditArchivedAt || '刚刚'}）`);
      window.dispatchEvent(new CustomEvent('work_orders_updated'));
      window.dispatchEvent(new CustomEvent('medtech:project-ledger-updated'));
    } catch {
      setAuditBlockError({
        message: '请求归档校验失败，请检查网络连接后重试',
        missingItems: []
      });
    } finally {
      setAuditArchiving(false);
    }
  };

  const handleManualSyncWorkOrderToCaoliao = async () => {
    if (!workOrder || isSyncingWoToCaoliao) return;
    setIsSyncingWoToCaoliao(true);
    try {
      const statusTextMap: Record<string, string> = {
        pending_dispatch: '待分派调度',
        pre_dispatched: '预派工待会商',
        dispatched: '已正式派工',
        accepted: '工程师已接单',
        arrived_inspecting: '工程师现场排查中',
        waiting_parts: '待原厂配件/外协支援',
        repaired_pending_acceptance: '已修复 · 待临床科室验收',
        closed: '临床验收已结单'
      };
      const stageLabel = statusTextMap[workOrder.status] || workOrder.status;
      const partsList = Array.isArray(workOrder.partsReplaced) && workOrder.partsReplaced.length > 0
        ? workOrder.partsReplaced.map((p: any) => `${p.name || p.partName}×${p.quantity || 1}`).join('、')
        : '无换件';
      const task = await enqueueBidirectionalWriteback({
        scenario: 'work_order',
        eventAction: `wo_manual_sync_${workOrder.status}`,
        eventLabel: `维修工单进展同步：${stageLabel}`,
        businessEntityId: workOrder.id,
        businessTitle: `${workOrder.equipmentName} 故障维修 (${workOrder.department})`,
        equipmentId: workOrder.equipmentId || '',
        equipmentName: workOrder.equipmentName,
        equipmentModel: workOrder.equipmentModel,
        department: workOrder.department,
        codeId: workOrder.caoliaoCodeId,
        rawFields: {
          businessEntityId: workOrder.id,
          stageLabel,
          priorityLabel: workOrder.priority,
          engineerSummary: workOrder.assignedEngineerName || workOrder.proposedEngineerName || '医学工程科调度组',
          actionSummary: workOrder.repairActionSummary || workOrder.diagnosisResult || workOrder.faultDescription || '正在按医工流程处理',
          partsSummary: partsList,
          acceptanceSummary: workOrder.status === 'closed'
            ? `临床已验收（${workOrder.clinicalAcceptance?.acceptorName || '临床科室'}）`
            : '待临床科室验收确认',
          operatedAt: new Date().toLocaleString('zh-CN', { hour12: false })
        },
        mobilePreviewLines: [
          { label: '当前进度', value: stageLabel, emphasis: workOrder.status === 'closed' || workOrder.status === 'repaired_pending_acceptance' ? 'positive' : 'accent' },
          { label: '负责工程师', value: workOrder.assignedEngineerName || workOrder.proposedEngineerName || '待指派' },
          { label: '处置进展', value: workOrder.repairActionSummary || workOrder.diagnosisResult || workOrder.faultDescription || '工单跟进中' },
          { label: '换件明细', value: partsList }
        ],
        operatorName: workOrder.assignedEngineerName || '医工调度台',
        operatorRole: '医学工程科'
      });
      if (task) {
        const receipt = await fetchEntitySyncReceipt({
          businessEntityId: workOrder.id,
          codeId: workOrder.caoliaoCodeId
        });
        setWoSyncReceipt(receipt);
        setMergeFeedback({
          type: 'success',
          text: `维修进度已写回草料活码（${WRITEBACK_STATUS_META[task.status]?.label || task.status}）`
        });
      }
    } catch (err: any) {
      setMergeFeedback({ type: 'error', text: err?.message || '同步草料维修进度失败' });
    } finally {
      setIsSyncingWoToCaoliao(false);
    }
  };

  const flowStage = getWorkOrderFlowStage(workOrder.status);
  const isPendingDispatch = workOrder.status === 'pending_dispatch';
  const isPreDispatched = workOrder.status === 'pre_dispatched';
  const isInRepair = ['dispatched', 'accepted', 'arrived_inspecting', 'waiting_parts'].includes(workOrder.status);
  const isPendingAccept = workOrder.status === 'repaired_pending_acceptance';
  const isClosed = workOrder.status === 'closed';

  const isP1 = workOrder.priority === 'P1_CRITICAL';
  const isP2 = workOrder.priority === 'P2_URGENT';

  const modalContent = (
    <div className="apple-modal-backdrop !z-[120] !p-2 sm:!p-4" onClick={onClose}>
      <div
        className="apple-modal-panel !max-w-[min(1400px,calc(100vw-1.5rem))] !h-[calc(100dvh-1.5rem)] sm:!h-[calc(100dvh-2rem)] !max-h-[calc(100dvh-1.5rem)] sm:!max-h-[calc(100dvh-2rem)]"
        onClick={e => e.stopPropagation()}
      >
        {/* Modal Top Header */}
        <div className="apple-modal-header">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-[var(--app-accent-soft)] text-[var(--app-accent)] border border-[var(--app-accent-border)] flex items-center justify-center shrink-0">
              <Layers className="w-4.5 h-4.5" />
            </div>
            <div className="min-w-0 flex items-center gap-2 flex-wrap">
              <h3 className="text-[0.95rem] font-semibold text-[var(--app-text)] tracking-[-0.015em] truncate">
                工单状态追踪
              </h3>
              <span className="text-xs font-mono text-[var(--app-text-muted)]">
                {workOrder.id}
              </span>
              <span className={`px-2 py-0.5 rounded-md text-[11px] font-semibold ${
                isP1 ? 'bg-rose-500/12 text-rose-600 dark:text-rose-400 border border-rose-500/25' :
                isP2 ? 'bg-amber-500/12 text-amber-700 dark:text-amber-400 border border-amber-500/25' :
                'bg-[var(--app-accent-soft)] text-[var(--app-accent)] border border-[var(--app-accent-border)]'
              }`}>
                {workOrder.priority === 'P1_CRITICAL' ? 'P1 特急生命支持' :
                 workOrder.priority === 'P2_URGENT' ? 'P2 紧急' :
                 workOrder.priority === 'P3_STANDARD' ? 'P3 常规' : 'P4 计划'}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {onPrint && (
              <button
                type="button"
                onClick={() => onPrint(workOrder)}
                className="px-2.5 py-1.5 text-xs font-medium text-[var(--app-text)] bg-[var(--app-surface)] hover:bg-[var(--app-surface-subtle)] rounded-lg transition flex items-center gap-1 cursor-pointer border border-[var(--app-border)]"
                title="打印纸质工单"
              >
                <Printer className="w-3.5 h-3.5 text-[var(--app-text-muted)]" />
                <span className="hidden sm:inline">打印存根</span>
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="apple-close-btn"
              aria-label="关闭"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* 统一可滚动主体区域（包含进度条、全流程时间轴、草料同步条及全部工单详情，杜绝顶部定高挤压导致下方内容截断） */}
        <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain">
          {/* 5阶段工单内部流转进度条：待分配 -> 预派工 -> 维修中 -> 待验收 -> 已完成 */}
          <div className="bg-white border-b border-slate-200 px-5 pt-3.5 pb-2.5">
            <WorkOrderStepBar
              status={workOrder.status}
              size="md"
              proposedEngineerName={workOrder.proposedEngineerName}
              assignedEngineerName={workOrder.assignedEngineerName}
              discussionCount={workOrder.internalDiscussions?.length || 0}
            />
          </div>

          {/* 5阶段横向流程进度条 (Timeline): 报修受理 -> 派工 -> 维修处理中 -> 待科室确认 -> 归档验收 */}
          <div className="bg-slate-50/70 border-b border-slate-200 p-4 sm:p-5">
            <RepairTrackingTimeline
              order={matchedVendorOrder}
              workOrder={workOrder}
            />
          </div>

          {/* 草料活码双向回写状态与微信扫码预览条 */}
          <div className="px-5 py-2.5 bg-white border-b border-slate-200 flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-slate-600">
              <span className="inline-flex items-center gap-1.5 font-semibold text-slate-800">
                <QrCode className="w-3.5 h-3.5 text-emerald-600" />
                草料活码双向同步
              </span>
              <span className="text-slate-300">·</span>
              <span className="font-mono tabular-nums text-[11px]">
                活码：{woSyncReceipt?.codeId || workOrder.caoliaoCodeId || '按设备台账自动匹配'}
              </span>
              <span className="text-slate-300">·</span>
              {woSyncReceipt?.latestStatus ? (
                <span className={`font-medium ${WRITEBACK_STATUS_META[woSyncReceipt.latestStatus]?.toneClass || 'text-slate-600'}`}>
                  {WRITEBACK_STATUS_META[woSyncReceipt.latestStatus]?.label}（已回写 {woSyncReceipt.totalSyncedNodes} 次）
                </span>
              ) : (
                <span className="text-slate-500">派工、现场进度与验收自动写回草料</span>
              )}
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={() => setIsScanPreviewOpen(true)}
                className="px-2.5 py-1 rounded border border-slate-200 hover:bg-slate-50 text-slate-700 font-medium inline-flex items-center gap-1 cursor-pointer transition"
              >
                <Smartphone className="w-3.5 h-3.5 text-slate-500" />
                <span>预览扫码端进度</span>
              </button>
              <button
                type="button"
                disabled={isSyncingWoToCaoliao}
                onClick={handleManualSyncWorkOrderToCaoliao}
                className="px-2.5 py-1 rounded bg-slate-900 hover:bg-slate-800 disabled:opacity-50 text-white font-medium inline-flex items-center gap-1 cursor-pointer transition"
              >
                <Send className="w-3 h-3" />
                <span>{isSyncingWoToCaoliao ? '同步中...' : '同步最新进度至草料'}</span>
              </button>
            </div>
          </div>

          {/* 工单与设备处置明细内容区 */}
          <div className="p-5 space-y-4">
            {/* 维保服务合同自动判保横幅（防在保设备重复单次付费） */}
            {activeMaintContracts.length > 0 && (
              <div className="rounded-xl border border-emerald-300 bg-emerald-50/70 px-4 py-3 text-xs space-y-1.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 font-semibold text-emerald-900">
                    <ShieldCheck className="w-4 h-4 text-emerald-700 shrink-0" />
                    <span>自动判保命中：该设备处于有效维保合同保障期内（请勿重复发起单次付费外修）</span>
                  </div>
                  <span className="font-mono text-[11px] text-emerald-800">
                    共命中 {activeMaintContracts.length} 份在保协议
                  </span>
                </div>
                {activeMaintContracts.map(mc => {
                  const covLabel =
                    mc.coverageType === 'tube_included'
                      ? '顶级全保(含球管/探测器)'
                      : mc.coverageType === 'full_warranty'
                      ? '全保(含人工+常规备件)'
                      : mc.coverageType === 'tech_support'
                      ? '技术保(人工+PM)'
                      : '人工保';
                  return (
                    <div
                      key={mc.id}
                      className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-emerald-200/70 text-emerald-900"
                    >
                      <span>
                        <strong className="font-mono">{mc.contractNo}</strong> · {mc.title}（{mc.vendorName}）
                      </span>
                      <span className="font-mono tabular-nums text-[11px] text-emerald-800">
                        {covLabel} · 响应 ≤ {mc.responseSlaHours}h · 有效期至 {mc.endDate}
                      </span>
                    </div>
                  );
                })}
              </div>
            )}

            {/* Equipment & Fault Summary Card */}
            <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-2xs">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-slate-100 pb-3">
              <div>
                <h4 className="text-sm font-bold text-slate-900">{workOrder.equipmentName}</h4>
                <div className="flex items-center gap-2 text-2xs text-slate-500 font-mono mt-0.5">
                  <span>型号: {workOrder.equipmentModel}</span>
                  <span>|</span>
                  <span>SN: {workOrder.equipmentSn}</span>
                  {workOrder.internalNo && (
                    <>
                      <span>|</span>
                      <span className="text-blue-700 font-bold">院内编号: {workOrder.internalNo}</span>
                    </>
                  )}
                </div>
              </div>

              <div className="text-2xs text-slate-600 flex items-center gap-1.5 bg-slate-50 px-2.5 py-1 rounded-lg border border-slate-200 shrink-0">
                <MapPin className="w-3.5 h-3.5 text-indigo-500" />
                <span>{workOrder.department}</span>
                <span className="text-slate-300">/</span>
                <span>{workOrder.location}</span>
              </div>
            </div>

            <div className="mt-3 text-xs text-slate-700 bg-slate-50/80 rounded-lg p-2.5 border border-slate-200/80">
              <span className="font-semibold text-slate-800">报修故障描述：</span>
              <span>{workOrder.faultDescription}</span>
            </div>
          </div>

          {/* 草料双单号闭环合并溯源 & 人工一键拆分/合并控制区 */}
          {(mergedFollowups.length > 0 || (canDispatch && workOrder.source === 'caoliao' && workOrder.status !== 'closed')) && (
            <div className="bg-slate-50 rounded-xl border border-slate-200 p-4 space-y-3 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-slate-200">
                <div className="flex items-center gap-2 min-w-0">
                  <GitMerge className="w-4 h-4 text-emerald-700 shrink-0" />
                  <span className="font-semibold text-slate-900">草料双单号闭环溯源</span>
                  {followupNos.length > 0 ? (
                    <span className="font-mono tabular-nums text-emerald-700 font-semibold">
                      草料 {workOrder.caoliaoRecordNo || workOrder.id} → 维保 {followupNos.join(' / ')} · 历时 {workOrder.totalDowntimeHours}h
                    </span>
                  ) : (
                    <span className="text-slate-500">
                      未关联后续维保单 · 可手动并入同设备草料维保记录
                    </span>
                  )}
                </div>

                {canDispatch && followupNos.length === 0 && workOrder.status !== 'closed' && (
                  <button
                    type="button"
                    onClick={() => setShowManualMergePicker(v => !v)}
                    className="px-2.5 py-1 bg-white hover:bg-slate-100 text-slate-700 border border-slate-200 rounded-md font-medium flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0 transition"
                  >
                    <GitMerge className="w-3.5 h-3.5 text-slate-600" />
                    <span>关联已有维保并合并</span>
                  </button>
                )}
              </div>

              {mergeFeedback && (
                <div className={`px-3 py-2 rounded-lg border text-xs flex items-center justify-between gap-2 ${
                  mergeFeedback.type === 'success'
                    ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                    : 'bg-rose-50 border-rose-200 text-rose-800'
                }`}>
                  <span>{mergeFeedback.text}</span>
                  <button
                    type="button"
                    onClick={() => setMergeFeedback(null)}
                    className="text-slate-400 hover:text-slate-700 cursor-pointer shrink-0"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}

              {/* 手动合并选择器 */}
              {showManualMergePicker && canDispatch && (
                <div className="bg-white rounded-lg border border-slate-200 p-3 space-y-2.5">
                  <div className="text-slate-700 font-medium">
                    选择要并入当前报修单（<span className="font-mono">{workOrder.caoliaoRecordNo || workOrder.id}</span>）的草料维保工单（同设备记录已优先置顶）：
                  </div>
                  <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
                    <select
                      value={selectedMergeTargetId}
                      onChange={(e) => setSelectedMergeTargetId(e.target.value)}
                      className="flex-1 px-2.5 py-1.5 bg-slate-50 border border-slate-200 rounded-md text-xs text-slate-800 font-mono focus:outline-hidden focus:ring-1 focus:ring-indigo-500"
                    >
                      <option value="">请选择待合并的草料维保单...</option>
                      {manualMergeCandidates.map(cand => {
                        const isSameEq =
                          (cand.equipmentId && cand.equipmentId === workOrder.equipmentId) ||
                          (cand.caoliaoCodeId && cand.caoliaoCodeId === workOrder.caoliaoCodeId);
                        return (
                          <option key={cand.id} value={cand.id}>
                            {isSameEq ? '[同设备] ' : ''}
                            {cand.caoliaoRecordNo || cand.id} · {cand.reportTime} · {cand.assignedEngineerName || cand.reporterName} · {String(cand.faultDescription || '').slice(0, 32)}
                          </option>
                        );
                      })}
                    </select>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        disabled={!selectedMergeTargetId || isMerging}
                        onClick={handleConfirmManualMerge}
                        className="px-3 py-1.5 bg-slate-900 hover:bg-slate-800 disabled:opacity-50 text-white rounded-md font-semibold cursor-pointer whitespace-nowrap shrink-0 transition"
                      >
                        {isMerging ? '合并中...' : '确认合并闭环'}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setShowManualMergePicker(false);
                          setSelectedMergeTargetId('');
                        }}
                        className="px-2.5 py-1.5 bg-white hover:bg-slate-50 text-slate-600 border border-slate-200 rounded-md cursor-pointer whitespace-nowrap shrink-0"
                      >
                        取消
                      </button>
                    </div>
                  </div>
                </div>
              )}

              {/* 已合并记录双阶段对照详情 + 一键拆分撤销 */}
              {mergedFollowups.map((mf) => (
                <div key={mf.recordNo} className="space-y-2.5">
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    {/* 阶段 1：临床原始报修凭证 */}
                    <div className="bg-white rounded-lg border border-slate-200 p-3 space-y-2">
                      <div className="flex items-center justify-between gap-2 pb-1.5 border-b border-slate-100">
                        <span className="font-semibold text-slate-900">
                          报修凭证 · <span className="font-mono tabular-nums">{workOrder.caoliaoRecordNo || workOrder.id}</span>
                        </span>
                        <span className="font-mono tabular-nums text-[11px] text-slate-500">{workOrder.reportTime}</span>
                      </div>
                      <div className="text-[11px] text-slate-600 space-y-1">
                        <div>
                          <span className="text-slate-400">报修人：</span>
                          <span className="font-medium text-slate-800">{workOrder.reporterName}</span>
                          {workOrder.reporterPhone && (
                            <span className="font-mono tabular-nums text-slate-500 ml-1">({workOrder.reporterPhone})</span>
                          )}
                        </div>
                        <div className="text-slate-700 leading-relaxed">{workOrder.faultDescription}</div>
                      </div>
                      {isSafeMediaUrl(workOrder.photoUrl) && (
                        <div className="pt-1.5 border-t border-slate-100 flex items-center gap-2.5">
                          <a
                            href={workOrder.photoUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="block w-14 h-14 rounded-md overflow-hidden border border-slate-200 shrink-0 bg-slate-50"
                            title="查看报修原始现场照"
                          >
                            <img src={workOrder.photoUrl} alt="报修现场照" className="w-full h-full object-cover" />
                          </a>
                          <a
                            href={workOrder.photoUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="text-[11px] text-slate-700 hover:text-indigo-700 font-medium inline-flex items-center gap-1 hover:underline"
                          >
                            <ImageIcon className="w-3.5 h-3.5 text-slate-500" />
                            <span>报修现场原始照片</span>
                            <ExternalLink className="w-3 h-3" />
                          </a>
                        </div>
                      )}
                    </div>

                    {/* 阶段 2：医工后续维保结案凭证 */}
                    <div className="bg-white rounded-lg border border-slate-200 p-3 space-y-2">
                      <div className="flex items-center justify-between gap-2 pb-1.5 border-b border-slate-100">
                        <span className="font-semibold text-emerald-800">
                          维保结案 · <span className="font-mono tabular-nums">{mf.recordNo}</span>
                        </span>
                        <span className="font-mono tabular-nums text-[11px] text-slate-500">{mf.maintenanceTime}</span>
                      </div>
                      <div className="text-[11px] text-slate-600 space-y-1">
                        <div className="flex items-center justify-between gap-2 flex-wrap">
                          <span>
                            <span className="text-slate-400">处置工程师：</span>
                            <span className="font-medium text-slate-900">{mf.engineerName}</span>
                            {mf.engineerPhone && (
                              <span className="font-mono tabular-nums text-slate-500 ml-1">({mf.engineerPhone})</span>
                            )}
                          </span>
                          <span className="text-emerald-700 font-semibold">
                            {mf.maintenanceProject || '故障维修'} · {mf.maintenanceResult || '完好待用'}
                          </span>
                        </div>
                        <div className="text-slate-800 leading-relaxed">
                          <span className="text-slate-400">处置说明：</span>
                          {mf.solutionDescription || mf.faultDescription}
                        </div>
                      </div>
                      <div className="pt-1.5 border-t border-slate-100 flex items-center gap-3 flex-wrap">
                        {isSafeMediaUrl(mf.photoUrl) && (
                          <a
                            href={mf.photoUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1.5 text-[11px] text-slate-700 hover:text-indigo-700 font-medium hover:underline"
                          >
                            <img src={mf.photoUrl} alt="维修完工照" className="w-10 h-10 rounded object-cover border border-slate-200" />
                            <span>维修完工照</span>
                            <ExternalLink className="w-3 h-3" />
                          </a>
                        )}
                        {isSafeMediaUrl(mf.acceptanceSignature) && (
                          <a
                            href={mf.acceptanceSignature}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1.5 text-[11px] text-slate-700 hover:text-indigo-700 font-medium hover:underline"
                          >
                            <img src={mf.acceptanceSignature} alt="科室电子签字" className="w-14 h-10 rounded object-contain border border-slate-200 bg-white p-0.5" />
                            <FileSignature className="w-3.5 h-3.5 text-emerald-700" />
                            <span>科室电子签字</span>
                            <ExternalLink className="w-3 h-3" />
                          </a>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* 底部操作与一键拆分撤销 */}
                  <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500 pt-1">
                    <span className="font-mono tabular-nums">
                      合并方式：{mf.mergeMode === 'manual' ? '人工手动关联' : '草料同步自动归并'} · 原维保工单 {mf.originalWorkOrderId} · 合并于 {mf.mergedAt}
                    </span>

                    {canDispatch && (
                      confirmSplitRecordNo === mf.recordNo ? (
                        <div className="flex items-center gap-2 bg-white border border-amber-300 rounded-md px-2.5 py-1">
                          <span className="text-amber-800 font-medium">
                            确认拆分为独立工单并加入免自动合并白名单？
                          </span>
                          <button
                            type="button"
                            disabled={isSplitting}
                            onClick={() => handleConfirmSplit(mf.recordNo)}
                            className="px-2.5 py-0.5 bg-slate-900 hover:bg-slate-800 disabled:opacity-50 text-white rounded font-semibold cursor-pointer whitespace-nowrap shrink-0"
                          >
                            {isSplitting ? '拆分中...' : '确认拆分'}
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmSplitRecordNo(null)}
                            className="px-2 py-0.5 bg-white hover:bg-slate-50 text-slate-600 border border-slate-200 rounded cursor-pointer whitespace-nowrap shrink-0"
                          >
                            取消
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmSplitRecordNo(mf.recordNo)}
                          className="px-2.5 py-1 bg-white hover:bg-slate-100 text-slate-700 border border-slate-200 rounded-md font-medium inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0 transition"
                        >
                          <Scissors className="w-3.5 h-3.5 text-slate-500" />
                          <span>拆分为独立工单</span>
                        </button>
                      )
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}

          {/* Next Action Guide Card (减少交互不确定性核心亮点) */}
          <div className={`rounded-xl p-4 border flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
            isPendingDispatch
              ? 'bg-rose-50/80 border-rose-200 text-rose-950'
              : isPreDispatched
              ? 'bg-violet-50/80 border-violet-200 text-violet-950'
              : isInRepair
              ? 'bg-blue-50/80 border-blue-200 text-blue-950'
              : isPendingAccept
              ? 'bg-cyan-50/80 border-cyan-200 text-cyan-950'
              : 'bg-emerald-50/80 border-emerald-200 text-emerald-950'
          }`}>
            <div className="space-y-1">
              <div className="flex items-center gap-1.5">
                <span className={`w-2 h-2 rounded-full animate-ping ${
                  isPendingDispatch ? 'bg-rose-500' :
                  isPreDispatched ? 'bg-violet-500' :
                  isInRepair ? 'bg-blue-500' :
                  isPendingAccept ? 'bg-cyan-500' : 'bg-emerald-500'
                }`} />
                <span className="font-bold text-xs uppercase tracking-wide">
                  当前节点：{flowStage.stageLabel}（{flowStage.subStatusLabel}）
                </span>
              </div>
              <p className="text-xs leading-relaxed">
                {isPendingDispatch && '【待办指引】报修已登记入库。请医工调度室先拟定工程师暂存预派工或开展内部讨论，确认无误后再正式下发派工。'}
                {isPreDispatched && `【预派工协同中】已暂定拟派工程师【${workOrder.proposedEngineerName || '待定'}】（${workOrder.internalDiscussions?.length || 0} 条内部讨论）。尚未正式下发，可继续讨论或一键确认正式派工。`}
                {workOrder.status === 'dispatched' && '【待办指引】已正式派发给责任工程师。请工程师在移动端点击【接单响应】并携带急修工具前往临床科室。'}
                {workOrder.status === 'accepted' && '【待办指引】工程师正在赶往现场。到达病房或手术室后请点击【到场打卡】开始排查定位故障。'}
                {workOrder.status === 'arrived_inspecting' && '【待办指引】工程师现场排查中。请排除电气/机械故障或申领备件，测试定标合格后提交临床验收。'}
                {workOrder.status === 'waiting_parts' && '【待办指引】工单挂起等待配件。已关联医工备件库出库调拨或厂商加急配送中。'}
                {isPendingAccept && '【待办指引】设备已完成维修与电气安全自检。请临床科室（护士长/技师长）上机试运行核验，并在移动端电子签名验收。'}
                {isClosed && '【流转闭环】临床科室已试机验收合格并完成五星评价，设备已恢复【正常运行】状态，维修档案已入库。'}
              </p>
            </div>

            {/* Quick action button based on current step */}
            <div className="shrink-0 flex items-center gap-2">
              {isPendingDispatch && onAssignEngineer && (canDispatch || canDiscuss) && (
                <button
                  onClick={() => {
                    onClose();
                    onAssignEngineer(workOrder);
                  }}
                  className="px-4 py-2 bg-rose-600 hover:bg-rose-700 text-white font-bold text-xs rounded-lg shadow-xs transition flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                >
                  {canDispatch ? <UserCheck className="w-4 h-4" /> : <MessageSquare className="w-4 h-4" />}
                  <span>{canDispatch ? '预派工 / 指派工程师' : '参与派前讨论'}</span>
                </button>
              )}

              {isPreDispatched && onAssignEngineer && (canDispatch || canDiscuss) && (
                <button
                  onClick={() => {
                    onClose();
                    onAssignEngineer(workOrder);
                  }}
                  className="px-4 py-2 bg-violet-600 hover:bg-violet-700 text-white font-bold text-xs rounded-lg shadow-xs transition flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                >
                  <MessageSquare className="w-4 h-4" />
                  <span>{canDispatch ? '继续内部讨论 / 正式派工' : '参与内部技术讨论'}</span>
                </button>
              )}

              {isInRepair && onFieldOperation && canFieldOp && (
                <button
                  onClick={() => {
                    onClose();
                    onFieldOperation(workOrder);
                  }}
                  className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white font-bold text-xs rounded-lg shadow-xs transition flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                >
                  <Wrench className="w-4 h-4" />
                  <span>现场作业打卡</span>
                </button>
              )}

              {isPendingAccept && onClinicalAcceptance && canAccept && (
                <button
                  onClick={() => {
                    onClose();
                    onClinicalAcceptance(workOrder);
                  }}
                  className="px-4 py-2 bg-cyan-600 hover:bg-cyan-700 text-white font-bold text-xs rounded-lg shadow-xs transition flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                >
                  <CheckCircle2 className="w-4 h-4" />
                  <span>临床试机验收</span>
                </button>
              )}

              {isClosed && (
                <div className="flex items-center gap-1 text-xs font-bold text-emerald-700 bg-emerald-100/80 px-3 py-1.5 rounded-lg">
                  <CheckCircle2 className="w-4 h-4" />
                  <span>全流程已闭环</span>
                </div>
              )}
            </div>
          </div>

          {/* 收费项目台账联动与审计强阻断栏 */}
          {(isPaidOrder || workOrder.linkedProjectId) && (
            <div className="bg-slate-50 border border-slate-200 rounded-xl p-3.5 space-y-2.5 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 font-bold text-slate-900">
                  <Scale className="w-4 h-4 text-amber-600" />
                  <span>收费维修与审计合规联锁</span>
                  {workOrder.linkedProjectId && (
                    <span className="font-mono text-[11px] text-blue-700 bg-white border border-slate-200 px-1.5 py-0.5 rounded">
                      台账 #{workOrder.linkedProjectId}
                    </span>
                  )}
                </div>
                <div className="flex items-center gap-2 tabular-nums">
                  <span className="font-mono font-bold text-amber-700">
                    ¥{effectiveOrderAmount.toLocaleString()}
                  </span>
                  <span className="text-slate-400">·</span>
                  <span className="font-semibold text-slate-700">
                    {PROCUREMENT_MODE_META[complianceMode].label}
                  </span>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-600">
                <span>
                  {workOrder.auditArchiveStatus === 'archived' || auditClearedInfo
                    ? auditClearedInfo || `审计核验已通过并归档（${workOrder.auditArchivedAt || '已存证'}）`
                    : '必须完成：1) 电子审批或盖章纸质申请单；2) 5千内比价/5千-5万议价/5万以上招标；3) 会议纪要。缺一不可归档。'}
                </span>
                <div className="flex items-center gap-2 shrink-0">
                  {workOrder.linkedProjectId && (
                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        window.dispatchEvent(
                          new CustomEvent('medtech:focus-project-ledger', {
                            detail: { projectId: workOrder.linkedProjectId }
                          })
                        );
                      }}
                      className="px-2.5 py-1 bg-white hover:bg-slate-100 text-blue-700 border border-slate-200 rounded-md font-semibold flex items-center gap-1 cursor-pointer"
                    >
                      <FolderKanban className="w-3.5 h-3.5" />
                      <span>前往项目台账补办</span>
                    </button>
                  )}
                  {(isPendingAccept || isClosed) && workOrder.auditArchiveStatus !== 'archived' && !auditClearedInfo && (
                    <button
                      type="button"
                      disabled={auditArchiving}
                      onClick={handleTriggerAuditArchive}
                      className="px-3 py-1 bg-slate-900 hover:bg-slate-800 disabled:opacity-50 text-white rounded-md font-bold flex items-center gap-1 cursor-pointer"
                    >
                      <Lock className="w-3 h-3 text-amber-400" />
                      <span>{auditArchiving ? '校验中...' : '审计合规归档'}</span>
                    </button>
                  )}
                </div>
              </div>

              {auditBlockError && (
                <div className="p-2.5 bg-rose-50 border border-rose-200 rounded-lg text-rose-900 space-y-1">
                  <div className="font-bold flex items-center gap-1.5 text-rose-700">
                    <AlertTriangle className="w-4 h-4 shrink-0" />
                    <span>{auditBlockError.message}</span>
                  </div>
                  {auditBlockError.missingItems.length > 0 && (
                    <ul className="list-disc pl-5 space-y-0.5 text-[11px] text-rose-800">
                      {auditBlockError.missingItems.map((item, idx) => (
                        <li key={idx}>{item}</li>
                      ))}
                    </ul>
                  )}
                </div>
              )}
            </div>
          )}

          {/* 5-Step Detailed Timeline Cards */}
          <div className="space-y-3">
            <h5 className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
              <Clock className="w-3.5 h-3.5 text-slate-500" />
              <span>工单流转节点明细全景（5 步溯源）</span>
            </h5>

            {/* Step 1: 待分配 (Report & Dispatch) */}
            <div className={`p-3.5 rounded-xl border transition ${
              workOrder.status !== 'pending_dispatch'
                ? 'bg-slate-50/70 border-slate-200'
                : 'bg-rose-50/40 border-rose-200 ring-1 ring-rose-200'
            }`}>
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <span className="w-5 h-5 rounded-full bg-slate-900 text-white text-2xs font-mono font-bold flex items-center justify-center">
                    1
                  </span>
                  <span className="font-bold text-xs text-slate-900">第 1 步：待分配阶段（报修录入与调度指派）</span>
                </div>
                <span className="text-2xs font-mono text-slate-500">{workOrder.reportTime}</span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 mt-2.5 text-xs text-slate-600 bg-white p-2.5 rounded-lg border border-slate-100">
                <div>
                  <span className="text-slate-400">报修发起人：</span>
                  <span className="font-medium text-slate-800">{workOrder.reporterName}</span>
                  <span className="text-slate-400 ml-1">({workOrder.reporterPhone})</span>
                </div>
                <div>
                  <span className="text-slate-400">报修类型：</span>
                  <span className="font-medium text-slate-800">
                    {workOrder.workOrderType === 'emergency_breakdown' ? '紧急故障抢修' : '预防性维护'}
                  </span>
                </div>
                <div>
                  <span className="text-slate-400">调度指派时间：</span>
                  <span className="font-mono text-slate-800">
                    {workOrder.dispatchTime || <span className="text-rose-600 font-semibold">等待调度室分配...</span>}
                  </span>
                </div>
                <div>
                  <span className="text-slate-400">调度责任人：</span>
                  <span className="text-slate-800">{workOrder.dispatcherName || '—'}</span>
                </div>
              </div>
            </div>

            {/* Step 2: 预派工/拟定工程师 (Internal Discussion & Confirmation) */}
            <div className={`p-3.5 rounded-xl border transition ${
              isPreDispatched
                ? 'bg-violet-50/60 border-violet-200 ring-1 ring-violet-200'
                : workOrder.proposedEngineerName || (workOrder.internalDiscussions && workOrder.internalDiscussions.length > 0) || !isPendingDispatch
                ? 'bg-slate-50/70 border-slate-200'
                : 'bg-slate-50/30 border-dashed border-slate-200 opacity-70'
            }`}>
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <span className="w-5 h-5 rounded-full bg-violet-600 text-white text-2xs font-mono font-bold flex items-center justify-center">
                    2
                  </span>
                  <span className="font-bold text-xs text-slate-900">第 2 步：预派工阶段（拟定工程师与内部讨论确认）</span>
                </div>
                <span className="text-2xs font-mono text-slate-500">
                  {workOrder.preDispatchTime || (isPreDispatched ? '内部确认中' : '—')}
                </span>
              </div>

              <div className="mt-2.5 space-y-2 text-xs bg-white p-2.5 rounded-lg border border-slate-100">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-slate-600">
                  <div>
                    <span className="text-slate-400">拟定工程师：</span>
                    <span className="font-bold text-violet-900">
                      {workOrder.proposedEngineerName || workOrder.assignedEngineerName || <span className="text-slate-400">待拟定</span>}
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-400">预派暂存人：</span>
                    <span className="text-slate-800">{workOrder.preDispatcherName || '—'}</span>
                  </div>
                </div>

                {workOrder.internalDiscussions && workOrder.internalDiscussions.length > 0 && (
                  <div className="pt-2 border-t border-slate-100 space-y-1.5">
                    <div className="text-2xs font-semibold text-violet-800 flex items-center gap-1">
                      <MessageSquare className="w-3 h-3" />
                      <span>内部讨论与确认记录 ({workOrder.internalDiscussions.length}条)</span>
                    </div>
                    <div className="space-y-1 max-h-32 overflow-y-auto">
                      {workOrder.internalDiscussions.map((note) => (
                        <div key={note.id} className="p-1.5 bg-violet-50/50 rounded border border-violet-100 text-2xs">
                          <div className="flex items-center justify-between text-slate-500">
                            <span className="font-bold text-slate-800">{note.authorName}{note.authorRole ? ` (${note.authorRole})` : ''}</span>
                            <span className="font-mono text-[10px]">{note.timestamp}</span>
                          </div>
                          <p className="text-slate-700 mt-0.5">{note.content}</p>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            </div>

            {/* Step 3: 维修中 (Engineer Response & Field Operation) */}
            <div className={`p-3.5 rounded-xl border transition ${
              isInRepair
                ? 'bg-blue-50/40 border-blue-200 ring-1 ring-blue-200'
                : ['repaired_pending_acceptance', 'closed'].includes(workOrder.status)
                ? 'bg-slate-50/70 border-slate-200'
                : 'bg-slate-50/30 border-dashed border-slate-200 opacity-70'
            }`}>
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <span className="w-5 h-5 rounded-full bg-blue-600 text-white text-2xs font-mono font-bold flex items-center justify-center">
                    3
                  </span>
                  <span className="font-bold text-xs text-slate-900">第 3 步：维修中阶段（正式派工、现场排查与配件领用）</span>
                </div>
                <span className="text-2xs font-mono text-slate-500">
                  {workOrder.arrivedTime || workOrder.acceptedTime || '进行中'}
                </span>
              </div>

              <div className="mt-2.5 space-y-2 text-xs bg-white p-2.5 rounded-lg border border-slate-100">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-slate-600">
                  <div>
                    <span className="text-slate-400">责任工程师：</span>
                    <span className="font-bold text-indigo-900">
                      {workOrder.assignedEngineerName || <span className="text-slate-400">待指派</span>}
                    </span>
                    {workOrder.assignedEngineerPhone && (
                      <span className="text-slate-400 ml-1">({workOrder.assignedEngineerPhone})</span>
                    )}
                  </div>
                  <div>
                    <span className="text-slate-400">专业技术组：</span>
                    <span className="text-slate-800">{workOrder.biomedicalGroup}</span>
                  </div>
                  <div>
                    <span className="text-slate-400">接单响应耗时：</span>
                    <span className="font-mono font-bold text-slate-800">
                      {workOrder.responseTimeMinutes ? `${workOrder.responseTimeMinutes} 分钟` : '—'}
                    </span>
                    <span className="text-2xs text-slate-400 ml-1">(SLA限时 ≤{workOrder.slaResponseLimitMinutes}分)</span>
                  </div>
                  <div>
                    <span className="text-slate-400">到场打卡时间：</span>
                    <span className="font-mono text-slate-800">{workOrder.arrivedTime || '尚未到达现场'}</span>
                  </div>
                </div>

                {(workOrder.dispatchChannel === 'outsourced' || workOrder.externalPartner) && (
                  <div className="pt-2 border-t border-amber-100 bg-amber-50/70 rounded-lg p-2.5 space-y-1 text-2xs text-amber-950">
                    <div className="font-bold flex items-center justify-between gap-2">
                      <span className="flex items-center gap-1 text-amber-900">
                        <Building2 className="w-3.5 h-3.5 text-amber-700" />
                        外协原厂 / 第三方维保协同：{workOrder.externalPartner}
                      </span>
                      {workOrder.linkedVendorOrderId && (
                        <span className="font-mono px-1.5 py-0.5 rounded bg-white border border-amber-200 text-indigo-700">
                          协同单: {workOrder.linkedVendorOrderId}
                        </span>
                      )}
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-1 text-slate-700">
                      <div>
                        <span className="text-slate-400">维保结算方式：</span>
                        <span className="font-semibold">
                          {workOrder.outsourceServiceMode ? OUTSOURCE_SERVICE_MODE_LABELS[workOrder.outsourceServiceMode]?.label : '外协专项维保'}
                        </span>
                      </div>
                      <div>
                        <span className="text-slate-400">外协联系人：</span>
                        <span>
                          {workOrder.externalVendorContact || '待定'}
                          {workOrder.externalVendorPhone ? ` (${workOrder.externalVendorPhone})` : ''}
                        </span>
                      </div>
                      {workOrder.externalContractNo && (
                        <div>
                          <span className="text-slate-400">框架合同编号：</span>
                          <span className="font-mono">{workOrder.externalContractNo}</span>
                        </div>
                      )}
                      {workOrder.outsourceReason && (
                        <div className="sm:col-span-2">
                          <span className="text-slate-400">转外协原因：</span>
                          <span>{workOrder.outsourceReason}</span>
                        </div>
                      )}
                    </div>
                  </div>
                )}

                {workOrder.repairAction && (
                  <div className="pt-2 border-t border-slate-100 text-slate-700">
                    <span className="text-slate-400">现场排除措施：</span>
                    <span className="font-medium">{workOrder.repairAction}</span>
                  </div>
                )}

                {(() => {
                  const displayedParts = localPartsOverride ?? workOrder.partsReplaced ?? [];
                  const displayedCost = localTotalCostOverride ?? workOrder.totalRepairCost ?? 0;
                  return (
                    <div className="pt-2 border-t border-slate-100 space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-slate-500 text-xs font-medium">
                          消耗备品备件清单（累计维修成本：
                          <span className="font-mono font-semibold text-slate-900">
                            ¥{Number(displayedCost).toFixed(2)}
                          </span>
                          ）
                        </span>
                        {canFieldOp && !isClosed && (
                          <button
                            type="button"
                            onClick={() => {
                              const next = !showPartPicker;
                              setShowPartPicker(next);
                              if (next && availableParts.length === 0) {
                                void loadAvailableSpareParts();
                              }
                            }}
                            className="px-2.5 py-1 text-[11px] font-medium bg-blue-50 text-blue-700 border border-blue-200 rounded hover:bg-blue-100 whitespace-nowrap shrink-0 cursor-pointer"
                          >
                            {showPartPicker ? '收起领料面板' : '+ 院内备件库领料出库'}
                          </button>
                        )}
                      </div>

                      {displayedParts.length > 0 ? (
                        <div className="flex flex-wrap gap-1.5">
                          {displayedParts.map((part: any, pIdx: number) => (
                            <span key={pIdx} className="px-2 py-0.5 bg-slate-100 text-slate-700 rounded text-2xs font-mono">
                              {part.partName} × {part.quantity} (¥{Number(part.totalPrice || 0).toFixed(2)}
                              {part.requisitionId ? ` · ${part.requisitionId}` : ''})
                            </span>
                          ))}
                        </div>
                      ) : (
                        <div className="text-[11px] text-slate-400">暂无领用备品备件记录</div>
                      )}

                      {partFeedback && (
                        <div
                          className={`px-2.5 py-1.5 rounded text-[11px] border ${
                            partFeedback.type === 'error'
                              ? 'bg-rose-50 border-rose-200 text-rose-700'
                              : partFeedback.type === 'warning'
                                ? 'bg-amber-50 border-amber-200 text-amber-800'
                                : 'bg-emerald-50 border-emerald-200 text-emerald-700'
                          }`}
                        >
                          {partFeedback.text}
                        </div>
                      )}

                      {showPartPicker && canFieldOp && !isClosed && (
                        <div className="p-2.5 bg-slate-50 border border-slate-200 rounded-lg space-y-2">
                          <div className="text-[11px] font-semibold text-slate-700">
                            从院内备品备件库实时领料（提交后自动扣减库存、写入出库流水并计入设备维修成本）
                          </div>
                          {loadingParts ? (
                            <div className="text-[11px] text-slate-500">正在加载实时备件库存…</div>
                          ) : (
                            <div className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-center">
                              <select
                                value={selectedPartId}
                                onChange={e => setSelectedPartId(e.target.value)}
                                className="sm:col-span-6 h-8 px-2 text-xs border border-slate-300 rounded bg-white text-slate-800"
                              >
                                <option value="">请选择在库备件…</option>
                                {availableParts.map((sp: any) => (
                                  <option key={sp.id} value={sp.id} disabled={Number(sp.currentStock) <= 0}>
                                    [{sp.partNo}] {sp.name} ({sp.spec}) — 余{sp.currentStock}{sp.unit} · ¥{sp.unitCost}
                                  </option>
                                ))}
                              </select>
                              <input
                                type="number"
                                min={1}
                                value={issueQty}
                                onChange={e => setIssueQty(e.target.value)}
                                placeholder="数量"
                                className="sm:col-span-2 h-8 px-2 text-xs border border-slate-300 rounded bg-white tabular-nums"
                              />
                              <input
                                type="text"
                                value={issueRemark}
                                onChange={e => setIssueRemark(e.target.value)}
                                placeholder="领料备注(选填)"
                                className="sm:col-span-4 h-8 px-2 text-xs border border-slate-300 rounded bg-white"
                              />
                              <div className="sm:col-span-12 flex justify-end">
                                <button
                                  type="button"
                                  disabled={!selectedPartId || issuingPart}
                                  onClick={() => void handleIssueSparePart()}
                                  className="h-7 px-3 text-xs font-medium bg-blue-600 text-white rounded hover:bg-blue-700 disabled:opacity-50 cursor-pointer"
                                >
                                  {issuingPart ? '正在扣库出库…' : '确认领料出库并计入成本'}
                                </button>
                              </div>
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })()}
              </div>
            </div>

            {/* Step 4: 待验收 (Repair Completed, Awaiting Acceptance) */}
            <div className={`p-3.5 rounded-xl border transition ${
              isPendingAccept
                ? 'bg-cyan-50/40 border-cyan-200 ring-1 ring-cyan-200'
                : isClosed
                ? 'bg-slate-50/70 border-slate-200'
                : 'bg-slate-50/30 border-dashed border-slate-200 opacity-70'
            }`}>
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <span className="w-5 h-5 rounded-full bg-cyan-600 text-white text-2xs font-mono font-bold flex items-center justify-center">
                    4
                  </span>
                  <span className="font-bold text-xs text-slate-900">第 4 步：待验收阶段（完工申报与质控自检）</span>
                </div>
                <span className="text-2xs font-mono text-slate-500">
                  {workOrder.repairFinishedTime || (isPendingAccept ? '已完工待核' : '未到达')}
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 mt-2.5 text-xs text-slate-600 bg-white p-2.5 rounded-lg border border-slate-100">
                <div>
                  <span className="text-slate-400">停机修复耗时：</span>
                  <span className="font-mono font-bold text-slate-800">{workOrder.totalDowntimeHours} 小时</span>
                  <span className="text-2xs text-slate-400 ml-1">(SLA限额 ≤{workOrder.slaRepairLimitHours}h)</span>
                </div>
                <div>
                  <span className="text-slate-400">电气安全检测：</span>
                  <span className="font-bold text-emerald-600">
                    {workOrder.electricalSafetyPassed ?? true ? '✓ 自检合格' : '待复测'}
                  </span>
                </div>
                <div>
                  <span className="text-slate-400">性能定标校验：</span>
                  <span className="font-bold text-emerald-600">
                    {workOrder.performanceCalibrationPassed ?? true ? '✓ 定标合格' : '待复测'}
                  </span>
                </div>
                <div>
                  <span className="text-slate-400">临床试机状态：</span>
                  <span className="font-semibold text-cyan-700">
                    {isPendingAccept ? '等待科室负责人试机签字...' : isClosed ? '✓ 临床已核实验收' : '待完工'}
                  </span>
                </div>
              </div>
            </div>

            {/* Step 5: 已完成 (Clinical Acceptance & Closed) */}
            <div className={`p-3.5 rounded-xl border transition ${
              isClosed
                ? 'bg-emerald-50/40 border-emerald-200 ring-1 ring-emerald-200'
                : 'bg-slate-50/30 border-dashed border-slate-200 opacity-70'
            }`}>
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <span className="w-5 h-5 rounded-full bg-emerald-600 text-white text-2xs font-mono font-bold flex items-center justify-center">
                    5
                  </span>
                  <span className="font-bold text-xs text-slate-900">第 5 步：已完成阶段（临床试机合格、五星评价与闭环归档）</span>
                </div>
                <span className="text-2xs font-mono text-slate-500">{workOrder.acceptanceTime || '待闭环'}</span>
              </div>

              {isClosed ? (
                <div className="mt-2.5 space-y-2 text-xs bg-white p-2.5 rounded-lg border border-slate-100">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-slate-600">
                    <div>
                      <span className="text-slate-400">验收科室人员：</span>
                      <span className="font-bold text-slate-800">{workOrder.acceptanceStaffName || '临床负责人'}</span>
                      <span className="text-slate-400 ml-1">({workOrder.acceptanceStaffRole || '护士长'})</span>
                    </div>
                    <div>
                      <span className="text-slate-400">满意度评分：</span>
                      <span className="font-bold text-amber-500 font-mono">
                        ★ {workOrder.ratingScore || 5.0} 分
                      </span>
                    </div>
                  </div>

                  {workOrder.clinicalFeedback && (
                    <div className="pt-2 border-t border-slate-100 text-slate-700 text-2xs">
                      <span className="text-slate-400">科室反馈：</span>
                      <span className="italic">“{workOrder.clinicalFeedback}”</span>
                    </div>
                  )}

                  <div className="flex items-center justify-between pt-2 border-t border-slate-100 text-2xs text-emerald-700">
                    <span className="flex items-center gap-1 font-semibold">
                      <ShieldCheck className="w-3.5 h-3.5" />
                      <span>设备状态已自动更新为【正常运行】，维修记录与全流程时序已存证入库</span>
                    </span>
                  </div>
                </div>
              ) : (
                <div className="mt-2 text-2xs text-slate-400 italic">
                  尚未完成验收。完工后由临床科室人员在此确认设备试机运行正常，即可完成归档。
                </div>
              )}
            </div>
          </div>
          </div>
        </div>

        {/* Modal Footer */}
        <div className="apple-modal-footer flex-wrap gap-2">
          <div className="text-2xs text-slate-500 flex items-center gap-1">
            <ShieldCheck className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
            <span>三甲标准医工抢修全生命周期流转规范</span>
          </div>
          <button
            onClick={onClose}
            className="px-4 py-2 bg-slate-900 hover:bg-slate-800 text-white rounded-lg text-xs font-semibold transition cursor-pointer whitespace-nowrap"
          >
            关闭追踪面板
          </button>
        </div>
      </div>

      {/* 草料微信扫码端维修进度预览弹窗 */}
      {isScanPreviewOpen && (
        <CaoliaoMobileScanPreviewModal
          isOpen={isScanPreviewOpen}
          onClose={() => setIsScanPreviewOpen(false)}
          equipmentName={workOrder.equipmentName}
          equipmentModel={workOrder.equipmentModel}
          department={workOrder.department}
          equipmentId={workOrder.equipmentId}
          codeId={woSyncReceipt?.codeId || workOrder.caoliaoCodeId}
          businessEntityId={workOrder.id}
          initialTasks={woSyncReceipt?.tasks}
          onTriggerSyncNow={handleManualSyncWorkOrderToCaoliao}
          syncButtonLabel="同步当前维修进度至草料"
        />
      )}
    </div>
  );

  if (typeof document !== 'undefined' && document.body) {
    return createPortal(modalContent, document.body);
  }
  return modalContent;
};
