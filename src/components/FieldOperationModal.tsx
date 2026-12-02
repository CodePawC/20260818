import React, { useState, useMemo, useEffect } from 'react';
import {
  EngineeringWorkOrder,
  WorkOrderStatus,
  FaultCategory,
  FaultSeverityLevel,
  FaultResponsibilityType,
  WorkOrderPart,
  OutsourceServiceMode
} from '../types/dispatchTypes';
import {
  FAULT_CAUSE_CATALOG,
  FAULT_RESPONSIBILITY_OPTIONS,
  FAULT_SEVERITY_OPTIONS,
  TEST_INSTRUMENT_PRESETS,
  getFaultCauseMeta,
  inferFaultCategoryFromText
} from '../utils/faultCauseRegistry';
import {
  getAvailableOutsourcedVendors,
  recommendVendorForOrder,
  OUTSOURCE_SERVICE_MODE_LABELS,
  buildVendorOrderFromWorkOrder,
  upsertVendorCollaborationOrder
} from '../utils/dispatchData';
import {
  X,
  Wrench,
  Clock,
  MapPin,
  CheckCircle2,
  AlertTriangle,
  Plus,
  Trash2,
  ShieldCheck,
  Zap,
  Building2,
  Send,
  PauseCircle,
  PlayCircle,
  Package,
  RotateCcw,
  Sparkles,
  FolderKanban,
  Scale,
  Coins,
  ChevronRight,
  Save,
  Gauge,
  Activity
} from 'lucide-react';
import { IssueSparePartModal } from './IssueSparePartModal';
import { SparePartItem } from '../types/sparePartsTypes';
import {
  loadStoredSpareParts,
  loadStoredStockTransactions,
  issueSparePartForWorkOrder,
  returnSparePartForWorkOrder
} from '../utils/sparePartsData';
import {
  resolveProcurementMode,
  PROCUREMENT_MODE_META,
  buildDynamicProjectIdFromWorkOrder
} from '../utils/complianceAuditEngine';

interface FieldOperationModalProps {
  isOpen: boolean;
  workOrder: EngineeringWorkOrder | null;
  currentUserName?: string;
  onClose: () => void;
  onUpdateWorkOrder: (updatedOrder: EngineeringWorkOrder) => void;
  onNavigateToAcceptance?: (order: EngineeringWorkOrder) => void;
}

export const FieldOperationModal: React.FC<FieldOperationModalProps> = ({
  isOpen,
  workOrder,
  currentUserName = '工程技术员',
  onClose,
  onUpdateWorkOrder,
  onNavigateToAcceptance
}) => {
  const [faultCategory, setFaultCategory] = useState<FaultCategory>(
    inferFaultCategoryFromText(workOrder?.faultDescription, workOrder?.faultCategory)
  );
  const [faultSubCauses, setFaultSubCauses] = useState<string[]>(
    workOrder?.faultSubCauses || []
  );
  const [faultSeverity, setFaultSeverity] = useState<FaultSeverityLevel>(
    workOrder?.faultSeverity || 'full_downtime'
  );
  const [faultResponsibility, setFaultResponsibility] = useState<FaultResponsibilityType>(
    workOrder?.faultResponsibility || 'natural_wear'
  );
  const [laborHoursInput, setLaborHoursInput] = useState<string>(
    workOrder?.laborHours ? String(workOrder.laborHours) : '1.0'
  );
  const [backupUnitProvided, setBackupUnitProvided] = useState<boolean>(
    Boolean(workOrder?.backupUnitProvided)
  );
  const [backupUnitInfo, setBackupUnitInfo] = useState<string>(
    workOrder?.backupUnitInfo || ''
  );
  const [groundResistanceOhm, setGroundResistanceOhm] = useState<string>(
    workOrder?.fieldMeasurements?.groundResistanceOhm || ''
  );
  const [leakageCurrentMa, setLeakageCurrentMa] = useState<string>(
    workOrder?.fieldMeasurements?.leakageCurrentMa || ''
  );
  const [performanceDeviationPct, setPerformanceDeviationPct] = useState<string>(
    workOrder?.fieldMeasurements?.performanceDeviationPct || ''
  );
  const [testInstrument, setTestInstrument] = useState<string>(
    workOrder?.fieldMeasurements?.testInstrument || 'Fluke ESA620 电气安全分析仪'
  );
  const [faultAnalysis, setFaultAnalysis] = useState<string>(
    workOrder?.faultAnalysis || ''
  );
  const [repairAction, setRepairAction] = useState<string>(
    workOrder?.repairAction || ''
  );
  const [parts, setParts] = useState<WorkOrderPart[]>(
    workOrder?.partsReplaced || []
  );
  const [externalPartner, setExternalPartner] = useState<string>(
    workOrder?.externalPartner || ''
  );
  const [electricalSafetyPassed, setElectricalSafetyPassed] = useState<boolean>(
    workOrder?.electricalSafetyPassed ?? true
  );
  const [performancePassed, setPerformancePassed] = useState<boolean>(
    workOrder?.performanceCalibrationPassed ?? true
  );

  // Warehouse Linkage State
  const [showIssueModal, setShowIssueModal] = useState(false);
  const [availableSpareParts, setAvailableSpareParts] = useState<SparePartItem[]>(() =>
    loadStoredSpareParts()
  );

  // New Part form inside modal (for custom/external parts)
  const [newPartName, setNewPartName] = useState('');
  const [newPartSpec, setNewPartSpec] = useState('');
  const [newPartQty, setNewPartQty] = useState(1);
  const [newPartPrice, setNewPartPrice] = useState(0);
  const [newPartSource, setNewPartSource] = useState<WorkOrderPart['source']>('原厂紧急调配');
  const [showAddPart, setShowAddPart] = useState(false);

  // Outsource Escalation State
  const availableVendors = useMemo(() => getAvailableOutsourcedVendors(), [isOpen]);
  const recommendedVendor = useMemo(
    () => recommendVendorForOrder(workOrder, availableVendors),
    [workOrder?.id, availableVendors]
  );
  const [showOutsourcePanel, setShowOutsourcePanel] = useState<boolean>(false);
  const [selectedVendorId, setSelectedVendorId] = useState<string>('');
  const [vendorContact, setVendorContact] = useState<string>('');
  const [vendorPhone, setVendorPhone] = useState<string>('');
  const [vendorContractNo, setVendorContractNo] = useState<string>('');
  const [outsourceServiceMode, setOutsourceServiceMode] = useState<OutsourceServiceMode>('single_paid_quote');
  const [outsourceReason, setOutsourceReason] = useState<string>('现场拆机检测判定需原厂专有备件或认证工程师进场支持');
  const [estimatedOutsourceCost, setEstimatedOutsourceCost] = useState<string>('');
  const [hasCost, setHasCost] = useState<boolean>(Boolean(workOrder?.hasCost));
  const [estimatedCostInput, setEstimatedCostInput] = useState<string>(
    workOrder?.estimatedCost ? String(workOrder.estimatedCost) : ''
  );
  const [isEscalating, setIsEscalating] = useState<boolean>(false);
  const [inlineNotice, setInlineNotice] = useState<{ text: string; type: 'success' | 'error' } | null>(null);

  useEffect(() => {
    if (isOpen && workOrder) {
      setFaultCategory(inferFaultCategoryFromText(workOrder.faultDescription, workOrder.faultCategory));
      setFaultSubCauses(workOrder.faultSubCauses || []);
      setFaultSeverity(workOrder.faultSeverity || 'full_downtime');
      setFaultResponsibility(workOrder.faultResponsibility || 'natural_wear');
      setLaborHoursInput(workOrder.laborHours ? String(workOrder.laborHours) : '1.0');
      setBackupUnitProvided(Boolean(workOrder.backupUnitProvided));
      setBackupUnitInfo(workOrder.backupUnitInfo || '');
      setGroundResistanceOhm(workOrder.fieldMeasurements?.groundResistanceOhm || '');
      setLeakageCurrentMa(workOrder.fieldMeasurements?.leakageCurrentMa || '');
      setPerformanceDeviationPct(workOrder.fieldMeasurements?.performanceDeviationPct || '');
      setTestInstrument(workOrder.fieldMeasurements?.testInstrument || 'Fluke ESA620 电气安全分析仪');
      setFaultAnalysis(workOrder.faultAnalysis || '');
      setRepairAction(workOrder.repairAction || '');
      setParts(workOrder.partsReplaced || []);
      setExternalPartner(workOrder.externalPartner || '');
      setElectricalSafetyPassed(workOrder.electricalSafetyPassed ?? true);
      setPerformancePassed(workOrder.performanceCalibrationPassed ?? true);
      setShowOutsourcePanel(false);
      setInlineNotice(null);

      const matched =
        availableVendors.find(v => v.id === workOrder.externalVendorId || (workOrder.externalPartner && v.name.includes(workOrder.externalPartner.slice(0, 4)))) ||
        recommendVendorForOrder(workOrder, availableVendors) ||
        availableVendors[0];
      if (matched) {
        setSelectedVendorId(matched.id);
        if (!workOrder.externalPartner) setExternalPartner(matched.name);
        setVendorContact(workOrder.externalVendorContact || matched.contactPerson);
        setVendorPhone(workOrder.externalVendorPhone || matched.contactPhone || matched.hotline || '');
        setVendorContractNo(workOrder.externalContractNo || matched.contractNo || '');
      }
      setOutsourceServiceMode(workOrder.outsourceServiceMode || 'single_paid_quote');
      if (workOrder.outsourceReason) setOutsourceReason(workOrder.outsourceReason);
      setEstimatedOutsourceCost(workOrder.estimatedOutsourceCost ? String(workOrder.estimatedOutsourceCost) : '');
      const partsSum = (workOrder.partsReplaced || []).reduce((s, p) => s + Number(p.totalPrice || 0), 0);
      const initAmt = Math.max(Number(workOrder.estimatedCost || 0), Number(workOrder.totalRepairCost || 0), Number(workOrder.estimatedOutsourceCost || 0), partsSum);
      setHasCost(Boolean(workOrder.hasCost || initAmt > 0));
      setEstimatedCostInput(initAmt > 0 ? String(initAmt) : '');
    }
  }, [isOpen, workOrder?.id]);

  // 自动识别配件产生费用时联动开启有费用标记
  useEffect(() => {
    const partsSum = parts.reduce((sum, p) => sum + Number(p.totalPrice || 0), 0);
    if (partsSum > 0) {
      setHasCost(true);
      setEstimatedCostInput(prev => {
        const cur = Number(prev || 0);
        return cur >= partsSum ? prev : String(partsSum);
      });
    }
  }, [parts]);

  if (!isOpen || !workOrder) return null;

  // 1. 从医工备品备件库领料出库并实时扣减库存
  const handleConfirmIssueFromWarehouse = (part: SparePartItem, quantity: number) => {
    const currentPartsList = loadStoredSpareParts();
    const currentTxs = loadStoredStockTransactions();

    const res = issueSparePartForWorkOrder(
      currentPartsList,
      currentTxs,
      part.id,
      quantity,
      workOrder.id,
      {
        id: workOrder.equipmentId,
        name: workOrder.equipmentName,
        sn: workOrder.equipmentSn,
        department: workOrder.department
      },
      currentUserName
    );

    if (res.success) {
      setAvailableSpareParts(res.updatedParts);
      const newPart: WorkOrderPart = {
        partNo: part.partNo,
        partName: part.name,
        spec: part.spec,
        quantity: quantity,
        unitPrice: part.unitCost,
        totalPrice: quantity * part.unitCost,
        source: '院内备件库',
        partId: part.id,
        requisitionId: res.transactionRecord?.id,
        warehouseLocation: part.warehouseLocation,
        requisitionTime: new Date().toISOString().slice(0, 16).replace('T', ' '),
        status: 'issued'
      };
      setParts(prev => [...prev, newPart]);
      setShowIssueModal(false);
    } else {
      setInlineNotice({ text: res.message || '备件出库失败，请检查库存数量', type: 'error' });
    }
  };

  // 2. 领料退料还库 (原路恢复库存并从工单移除)
  const handleReturnPart = (index: number) => {
    const target = parts[index];
    if (target.source === '院内备件库' && target.partId) {
      if (
        !window.confirm(
          `确认将备件【${target.partName}】(${target.quantity}件) 退料还库吗？\n系统将自动恢复备件库实物在库结存，并从本工单扣减 ￥${target.totalPrice} 元。`
        )
      ) {
        return;
      }
      const currentPartsList = loadStoredSpareParts();
      const currentTxs = loadStoredStockTransactions();
      const res = returnSparePartForWorkOrder(
        currentPartsList,
        currentTxs,
        target.partId,
        target.quantity,
        workOrder.id,
        currentUserName,
        '现场排查后确认该配件未拆封无需更换'
      );
      if (res.success) {
        setAvailableSpareParts(res.updatedParts);
      }
    }
    setParts(prev => prev.filter((_, i) => i !== index));
  };

  const effectiveFieldCost = Math.max(
    Number(estimatedCostInput || 0),
    parts.reduce((s, p) => s + p.totalPrice, 0)
  );
  const fieldHasCost = hasCost || effectiveFieldCost > 0;
  const fieldComplianceMode = resolveProcurementMode(fieldHasCost, effectiveFieldCost);

  const buildStructuredFieldPayload = () => {
    const parsedLabor = Number(laborHoursInput);
    const measurements =
      groundResistanceOhm.trim() ||
      leakageCurrentMa.trim() ||
      performanceDeviationPct.trim() ||
      testInstrument.trim()
        ? {
            groundResistanceOhm: groundResistanceOhm.trim() || undefined,
            leakageCurrentMa: leakageCurrentMa.trim() || undefined,
            performanceDeviationPct: performanceDeviationPct.trim() || undefined,
            testInstrument: testInstrument.trim() || undefined,
          }
        : undefined;
    return {
      faultCategory,
      faultSubCauses: faultSubCauses.length > 0 ? faultSubCauses : undefined,
      faultSeverity,
      faultResponsibility,
      laborHours: Number.isFinite(parsedLabor) && parsedLabor > 0 ? parsedLabor : undefined,
      backupUnitProvided,
      backupUnitInfo: backupUnitProvided ? backupUnitInfo.trim() || '已调配院内应急备用机' : undefined,
      fieldMeasurements: measurements,
      electricalSafetyPassed,
      performanceCalibrationPassed: performancePassed,
      engineerProgressUpdatedAt: nowStr(),
    };
  };

  // 3. 缺货挂起待件
  const handleMarkWaitingPartsFromModal = (reason: string) => {
    const note = `【备件缺货调配】${reason}`;
    const newAnalysis = faultAnalysis ? `${faultAnalysis}\n${note}` : note;
    setFaultAnalysis(newAnalysis);
    const totalCost = Math.max(effectiveFieldCost, parts.reduce((s, p) => s + p.totalPrice, 0));

    const updated: EngineeringWorkOrder = {
      ...workOrder,
      ...buildStructuredFieldPayload(),
      status: 'waiting_parts',
      faultAnalysis: newAnalysis,
      repairAction,
      partsReplaced: parts,
      hasCost: fieldHasCost,
      estimatedCost: fieldHasCost ? totalCost : 0,
      costTriggerStage: fieldHasCost ? (workOrder.costTriggerStage || 'field_operation') : undefined,
      requiredComplianceMode: fieldComplianceMode,
      totalRepairCost: totalCost
    };
    onUpdateWorkOrder(updated);
    setShowIssueModal(false);
    onClose();
  };

  const handleAddPart = () => {
    if (!newPartName.trim()) return;
    const newPart: WorkOrderPart = {
      partNo: `EXT-${Date.now().toString().slice(-6)}`,
      partName: newPartName.trim(),
      spec: newPartSpec.trim() || '标准规格',
      quantity: Number(newPartQty) || 1,
      unitPrice: Number(newPartPrice) || 0,
      totalPrice: (Number(newPartQty) || 1) * (Number(newPartPrice) || 0),
      source: newPartSource
    };
    setParts(prev => [...prev, newPart]);
    setNewPartName('');
    setNewPartSpec('');
    setNewPartQty(1);
    setNewPartPrice(0);
    setShowAddPart(false);
  };

  const handleRemovePart = (index: number) => {
    handleReturnPart(index);
  };

  const totalPartsCost = parts.reduce((sum, p) => sum + p.totalPrice, 0);

  // Status Action Handlers
  const nowStr = () => {
    const d = new Date();
    const pad = (n: number) => n.toString().padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
  };

  // 1. 接单响应
  const handleAcceptOrder = () => {
    const accepted = nowStr();
    // Calculate response time
    const reportDate = new Date(workOrder.reportTime.replace(' ', 'T'));
    const acceptDate = new Date(accepted.replace(' ', 'T'));
    const responseMins = Math.max(1, Math.round((acceptDate.getTime() - reportDate.getTime()) / (60 * 1000)));
    const isResponseMet = responseMins <= workOrder.slaResponseLimitMinutes;

    const updated: EngineeringWorkOrder = {
      ...workOrder,
      status: 'accepted',
      acceptedTime: accepted,
      responseTimeMinutes: responseMins,
      isSlaResponseMet: isResponseMet
    };
    onUpdateWorkOrder(updated);
  };

  // 2. 到场打卡
  const handleArriveOnSite = () => {
    const arrived = nowStr();
    let transitMins = 8;
    if (workOrder.acceptedTime) {
      const accDate = new Date(workOrder.acceptedTime.replace(' ', 'T'));
      const arrDate = new Date(arrived.replace(' ', 'T'));
      transitMins = Math.max(1, Math.round((arrDate.getTime() - accDate.getTime()) / (60 * 1000)));
    }

    const updated: EngineeringWorkOrder = {
      ...workOrder,
      status: 'arrived_inspecting',
      arrivedTime: arrived,
      transitTimeMinutes: transitMins
    };
    onUpdateWorkOrder(updated);
  };

  // 3. 挂起等待备件
  const handleSetWaitingParts = () => {
    const computedCost = Math.max(effectiveFieldCost, totalPartsCost);
    const updated: EngineeringWorkOrder = {
      ...workOrder,
      ...buildStructuredFieldPayload(),
      status: 'waiting_parts',
      faultAnalysis: faultAnalysis || '正在申请关键备品备件或等待原厂技术专家支援。',
      repairAction,
      partsReplaced: parts,
      hasCost: fieldHasCost || computedCost > 0,
      estimatedCost: fieldHasCost ? computedCost : 0,
      costTriggerStage: fieldHasCost ? (workOrder.costTriggerStage || 'field_operation') : undefined,
      requiredComplianceMode: resolveProcurementMode(fieldHasCost || computedCost > 0, computedCost),
      totalRepairCost: computedCost
    };
    onUpdateWorkOrder(updated);
  };

  // 3.5 保存现场排查与过程数据（不改变工单闭环状态，实时同步大屏与追踪）
  const handleSaveProgressData = () => {
    const computedCost = Math.max(effectiveFieldCost, totalPartsCost);
    const selectedMeta = getFaultCauseMeta(faultCategory);
    const updated: EngineeringWorkOrder = {
      ...workOrder,
      ...buildStructuredFieldPayload(),
      faultAnalysis: faultAnalysis.trim() || undefined,
      repairAction: repairAction.trim() || undefined,
      partsReplaced: parts,
      externalPartner: externalPartner.trim() || undefined,
      hasCost: fieldHasCost || computedCost > 0,
      estimatedCost: fieldHasCost ? computedCost : 0,
      costTriggerStage: fieldHasCost ? (workOrder.costTriggerStage || 'field_operation') : undefined,
      requiredComplianceMode: resolveProcurementMode(fieldHasCost || computedCost > 0, computedCost),
      totalRepairCost: computedCost
    };
    onUpdateWorkOrder(updated);
    setInlineNotice({
      text: `已保存过程数据（故障原因：${selectedMeta.shortLabel}${
        faultSubCauses.length > 0 ? ` · ${faultSubCauses.join(' / ')}` : ''
      }），已实时同步至追踪轴与临床科室大屏`,
      type: 'success'
    });
  };

  // 4. 恢复现场检修
  const handleResumeInspecting = () => {
    const updated: EngineeringWorkOrder = {
      ...workOrder,
      status: 'arrived_inspecting'
    };
    onUpdateWorkOrder(updated);
  };

  // 5. 提报完工，进入临床验收
  const handleFinishRepair = () => {
    const finishTime = nowStr();
    // Calculate total downtime in hours
    const reportDate = new Date(workOrder.reportTime.replace(' ', 'T'));
    const finishDate = new Date(finishTime.replace(' ', 'T'));
    const downtimeHours = Number((Math.max(0.1, (finishDate.getTime() - reportDate.getTime()) / (3600 * 1000))).toFixed(2));
    const isRepairMet = downtimeHours <= workOrder.slaRepairLimitHours;
    const finalCost = Math.max(effectiveFieldCost, totalPartsCost);
    const finalHasCost = fieldHasCost || finalCost > 0;
    const structured = buildStructuredFieldPayload();
    const selectedMeta = getFaultCauseMeta(faultCategory);
    const subCausePrefix = faultSubCauses.length > 0 ? `【${selectedMeta.shortLabel}：${faultSubCauses.join('、')}】` : `【${selectedMeta.shortLabel}】`;

    const updated: EngineeringWorkOrder = {
      ...workOrder,
      ...structured,
      status: 'repaired_pending_acceptance',
      faultAnalysis: faultAnalysis.trim() || `${subCausePrefix}经现场拆机排查定位故障点，电气及物理性能已恢复正常。`,
      repairAction: repairAction.trim() || '按标准技术规范完成修复/换件并经参数定标与安全复测合格。',
      partsReplaced: parts,
      externalPartner: externalPartner.trim() || undefined,
      repairFinishedTime: finishTime,
      laborHours: structured.laborHours ?? Math.min(downtimeHours, 2.5),
      hasCost: finalHasCost,
      estimatedCost: finalHasCost ? finalCost : 0,
      costTriggerStage: finalHasCost ? (workOrder.costTriggerStage || 'field_operation') : undefined,
      requiredComplianceMode: resolveProcurementMode(finalHasCost, finalCost),
      totalRepairCost: finalCost,
      totalDowntimeHours: downtimeHours,
      isSlaRepairMet: isRepairMet,
      isFirstTimeFix: true
    };
    onUpdateWorkOrder(updated);
  };

  const isPendingAccept = workOrder.status === 'repaired_pending_acceptance';
  const isClosed = workOrder.status === 'closed';

  return (
    <div className="apple-modal-backdrop" onClick={onClose}>
      <div
        className="apple-modal-panel apple-modal-lg"
        onClick={e => e.stopPropagation()}
      >
        {/* Header */}
        <div className="apple-modal-header">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-[var(--app-accent-soft)] text-[var(--app-accent)] border border-[var(--app-accent-border)] flex items-center justify-center shrink-0">
              <Wrench className="w-4.5 h-4.5" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h3 className="text-[0.95rem] font-semibold text-[var(--app-text)] tracking-[-0.015em] truncate">
                  工程师现场作业
                </h3>
                <span className="text-xs font-mono text-[var(--app-text-muted)]">
                  {workOrder.id}
                </span>
              </div>
              <p className="text-xs text-[var(--app-text-muted)] mt-0.5 truncate">
                责任工程师：{workOrder.assignedEngineerName || '未指定'} · {workOrder.department}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="apple-close-btn"
            aria-label="关闭"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Step Flow Banner */}
        <div className="bg-slate-100/90 border-b border-slate-200 px-5 py-3 overflow-x-auto shrink-0">
          <div className="flex items-center justify-between min-w-[580px] text-xs">
            {/* Step 1: Dispatched */}
            <div className={`flex items-center gap-1.5 font-bold ${
              workOrder.status !== 'pending_dispatch' ? 'text-indigo-700' : 'text-slate-400'
            }`}>
              <span className={`w-5 h-5 rounded-full flex items-center justify-center text-2xs ${
                workOrder.status !== 'pending_dispatch' ? 'bg-indigo-600 text-white' : 'bg-slate-300 text-slate-700'
              }`}>1</span>
              <span>已派工</span>
            </div>
            <div className="w-8 h-0.5 bg-slate-300" />

            {/* Step 2: Accepted */}
            <div className={`flex items-center gap-1.5 font-bold ${
              ['accepted', 'arrived_inspecting', 'waiting_parts', 'repaired_pending_acceptance', 'closed'].includes(workOrder.status)
                ? 'text-blue-700' : 'text-slate-400'
            }`}>
              <span className={`w-5 h-5 rounded-full flex items-center justify-center text-2xs ${
                ['accepted', 'arrived_inspecting', 'waiting_parts', 'repaired_pending_acceptance', 'closed'].includes(workOrder.status)
                  ? 'bg-blue-600 text-white' : 'bg-slate-300 text-slate-700'
              }`}>2</span>
              <span>已接单响应</span>
            </div>
            <div className="w-8 h-0.5 bg-slate-300" />

            {/* Step 3: Arrived */}
            <div className={`flex items-center gap-1.5 font-bold ${
              ['arrived_inspecting', 'waiting_parts', 'repaired_pending_acceptance', 'closed'].includes(workOrder.status)
                ? 'text-amber-700' : 'text-slate-400'
            }`}>
              <span className={`w-5 h-5 rounded-full flex items-center justify-center text-2xs ${
                ['arrived_inspecting', 'waiting_parts', 'repaired_pending_acceptance', 'closed'].includes(workOrder.status)
                  ? 'bg-amber-600 text-white' : 'bg-slate-300 text-slate-700'
              }`}>3</span>
              <span>现场排查维修</span>
            </div>
            <div className="w-8 h-0.5 bg-slate-300" />

            {/* Step 4: Repaired */}
            <div className={`flex items-center gap-1.5 font-bold ${
              ['repaired_pending_acceptance', 'closed'].includes(workOrder.status)
                ? 'text-cyan-700' : 'text-slate-400'
            }`}>
              <span className={`w-5 h-5 rounded-full flex items-center justify-center text-2xs ${
                ['repaired_pending_acceptance', 'closed'].includes(workOrder.status)
                  ? 'bg-cyan-600 text-white' : 'bg-slate-300 text-slate-700'
              }`}>4</span>
              <span>完工待验收</span>
            </div>
            <div className="w-8 h-0.5 bg-slate-300" />

            {/* Step 5: Closed */}
            <div className={`flex items-center gap-1.5 font-bold ${
              workOrder.status === 'closed' ? 'text-emerald-700' : 'text-slate-400'
            }`}>
              <span className={`w-5 h-5 rounded-full flex items-center justify-center text-2xs ${
                workOrder.status === 'closed' ? 'bg-emerald-600 text-white' : 'bg-slate-300 text-slate-700'
              }`}>5</span>
              <span>临床验收闭环</span>
            </div>
          </div>
        </div>

        {/* Content Body */}
        <div className="p-5 flex-1 min-h-0 overflow-y-auto overscroll-contain space-y-4 text-xs">
          {/* Quick Action Prompt for Current Status */}
          {workOrder.status === 'dispatched' && (
            <div className="p-3.5 bg-blue-50 border border-blue-200 rounded-lg flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <Clock className="w-5 h-5 text-blue-600 shrink-0" />
                <div>
                  <span className="font-bold text-blue-900 text-sm">工单已指派，等待您接单响应</span>
                  <p className="text-blue-700 text-xs mt-0.5">
                    响应SLA时限为 <strong className="font-mono">{workOrder.slaResponseLimitMinutes}分钟</strong>。请点击右侧按钮立即响应接单。
                  </p>
                </div>
              </div>
              <button
                onClick={handleAcceptOrder}
                className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-lg font-bold shadow-xs transition flex items-center gap-1.5 cursor-pointer shrink-0"
              >
                <Send className="w-4 h-4" />
                <span>立即接单响应</span>
              </button>
            </div>
          )}

          {workOrder.status === 'accepted' && (
            <div className="p-3.5 bg-amber-50 border border-amber-200 rounded-lg flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <MapPin className="w-5 h-5 text-amber-600 shrink-0 animate-bounce" />
                <div>
                  <span className="font-bold text-amber-900 text-sm">您已接单，请尽快赶赴设备现场</span>
                  <p className="text-amber-700 text-xs mt-0.5">
                    设备所在位置：<strong className="text-slate-900">{workOrder.location}</strong> ({workOrder.department})
                  </p>
                </div>
              </div>
              <button
                onClick={handleArriveOnSite}
                className="px-4 py-2 bg-amber-600 hover:bg-amber-700 text-white rounded-lg font-bold shadow-xs transition flex items-center gap-1.5 cursor-pointer shrink-0"
              >
                <MapPin className="w-4 h-4" />
                <span>到场打卡开始检修</span>
              </button>
            </div>
          )}

          {workOrder.status === 'waiting_parts' && (
            <div className="p-3.5 bg-purple-50 border border-purple-200 rounded-lg flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <PauseCircle className="w-5 h-5 text-purple-600 shrink-0" />
                <div>
                  <span className="font-bold text-purple-900 text-sm">工单处于【等待备件/外部支援】挂起状态</span>
                  <p className="text-purple-700 text-xs mt-0.5">
                    备件到达后，请点击右侧按钮恢复现场检修安装。
                  </p>
                </div>
              </div>
              <button
                onClick={handleResumeInspecting}
                className="px-4 py-2 bg-purple-600 hover:bg-purple-700 text-white rounded-lg font-bold shadow-xs transition flex items-center gap-1.5 cursor-pointer shrink-0"
              >
                <PlayCircle className="w-4 h-4" />
                <span>备件已到 · 恢复现场检修</span>
              </button>
            </div>
          )}

          {isPendingAccept && (
            <div className="p-3.5 bg-cyan-50 border border-cyan-200 rounded-lg flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <CheckCircle2 className="w-5 h-5 text-cyan-600 shrink-0" />
                <div>
                  <span className="font-bold text-cyan-900 text-sm">维修作业已完成，等待临床科室签字验收</span>
                  <p className="text-cyan-700 text-xs mt-0.5">
                    已累计停机 <strong className="font-mono">{workOrder.totalDowntimeHours}小时</strong>。请通知报修人（{workOrder.reporterName}）进行现场试机与验收评价。
                  </p>
                </div>
              </div>
              {onNavigateToAcceptance && (
                <button
                  onClick={() => onNavigateToAcceptance(workOrder)}
                  className="px-4 py-2 bg-cyan-600 hover:bg-cyan-700 text-white rounded-lg font-bold shadow-xs transition flex items-center gap-1.5 cursor-pointer shrink-0"
                >
                  <CheckCircle2 className="w-4 h-4" />
                  <span>打开临床验收面板</span>
                </button>
              )}
            </div>
          )}

          {/* Equipment & Fault Info Cards */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <div className="bg-slate-50 border border-slate-200 rounded-lg p-3 space-y-1.5">
              <span className="text-2xs font-bold text-slate-400 uppercase tracking-wider block">设备信息</span>
              <div className="font-bold text-slate-900 text-sm">{workOrder.equipmentName}</div>
              <div className="text-slate-600">型号：<span className="font-mono text-slate-800">{workOrder.equipmentModel}</span></div>
              <div className="text-slate-600">SN码：<span className="font-mono text-slate-800">{workOrder.equipmentSn}</span></div>
              {workOrder.internalNo && (
                <div className="text-slate-600">科室自编号：<strong className="text-blue-700">{workOrder.internalNo}</strong></div>
              )}
              <div className="text-slate-600">安装位置：<span className="text-slate-800">{workOrder.location}</span></div>
            </div>

            <div className="bg-slate-50 border border-slate-200 rounded-lg p-3 space-y-1.5">
              <span className="text-2xs font-bold text-slate-400 uppercase tracking-wider block">报修诉求</span>
              <div className="flex items-center justify-between">
                <span className="text-slate-600">报修人：<strong>{workOrder.reporterName}</strong></span>
                <span className="text-slate-500 font-mono">{workOrder.reporterPhone}</span>
              </div>
              <div className="text-slate-600">报修时间：<span className="font-mono">{workOrder.reportTime}</span></div>
              <div className="p-2 bg-white rounded border border-slate-200 text-slate-700 mt-1">
                <p className="line-clamp-3 leading-relaxed">{workOrder.faultDescription}</p>
              </div>
            </div>
          </div>

          {/* Field Diagnosis & Action Inputs (Available during arrived_inspecting, waiting_parts, repaired_pending_acceptance) */}
          {['arrived_inspecting', 'waiting_parts', 'repaired_pending_acceptance', 'closed'].includes(workOrder.status) && (
            <div className="bg-white border border-slate-200 rounded-lg p-4 space-y-3.5 shadow-2xs">
              <div className="flex items-center justify-between border-b border-slate-100 pb-2">
                <div className="flex items-center gap-2">
                  <Wrench className="w-4 h-4 text-indigo-600" />
                  <span className="font-bold text-slate-900 text-sm">现场排查、故障归因与修复记录</span>
                </div>
                {workOrder.status === 'arrived_inspecting' && (
                  <button
                    type="button"
                    onClick={handleSetWaitingParts}
                    className="px-2.5 py-1 text-2xs font-bold bg-purple-50 text-purple-700 border border-purple-200 rounded-md hover:bg-purple-100 transition cursor-pointer"
                  >
                    缺少备件？转为待配件挂起
                  </button>
                )}
              </div>

              {/* Fault Category Selection (10 Iconified Categories synced with Clinical Wallboard) */}
              <div className="space-y-2">
                <div className="flex items-center justify-between flex-wrap gap-1.5">
                  <label className="text-xs font-bold text-slate-700">
                    故障原因大类（图标同步至科室大屏与三甲质控归因） <span className="text-rose-500">*</span>
                  </label>
                  {workOrder.engineerProgressUpdatedAt && (
                    <span className="text-[11px] font-mono text-emerald-700">
                      最近过程保存：{workOrder.engineerProgressUpdatedAt}
                    </span>
                  )}
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
                  {FAULT_CAUSE_CATALOG.map((cat) => {
                    const IconComp = cat.Icon;
                    const selected = faultCategory === cat.id;
                    return (
                      <button
                        key={cat.id}
                        type="button"
                        disabled={isClosed}
                        onClick={() => {
                          setFaultCategory(cat.id);
                          setFaultSubCauses((prev) =>
                            prev.filter((item) => cat.subCauses.includes(item))
                          );
                        }}
                        title={cat.description}
                        className="p-2 rounded-lg border text-left transition cursor-pointer flex items-center gap-2 disabled:opacity-70"
                        style={{
                          borderColor: selected ? cat.color : '#E2E8F0',
                          backgroundColor: selected ? cat.bg : '#FFFFFF',
                          boxShadow: selected ? `0 0 0 1px ${cat.color}` : undefined,
                        }}
                      >
                        <span
                          className="w-7 h-7 rounded-md border flex items-center justify-center shrink-0"
                          style={{
                            backgroundColor: cat.bg,
                            borderColor: cat.border,
                            color: cat.color,
                          }}
                        >
                          <IconComp className="w-4 h-4" strokeWidth={2.2} />
                        </span>
                        <div className="min-w-0">
                          <div className="text-xs font-bold text-slate-900 truncate">
                            {cat.shortLabel}
                          </div>
                          <div className="text-[10px] text-slate-500 truncate">
                            {cat.label.slice(0, 8)}
                          </div>
                        </div>
                      </button>
                    );
                  })}
                </div>

                {/* Selectable Concrete Sub-Causes for the chosen category */}
                {(() => {
                  const activeMeta = getFaultCauseMeta(faultCategory);
                  return (
                    <div className="p-2.5 rounded-lg bg-slate-50 border border-slate-200 space-y-1.5">
                      <div className="flex items-center justify-between text-[11px]">
                        <span className="font-semibold text-slate-700">
                          细化故障原因快选（{activeMeta.label} · 可多选）：
                        </span>
                        {faultSubCauses.length > 0 && !isClosed && (
                          <button
                            type="button"
                            onClick={() => setFaultSubCauses([])}
                            className="text-slate-400 hover:text-slate-700 cursor-pointer"
                          >
                            清空已选
                          </button>
                        )}
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {activeMeta.subCauses.map((sub) => {
                          const active = faultSubCauses.includes(sub);
                          return (
                            <button
                              key={sub}
                              type="button"
                              disabled={isClosed}
                              onClick={() => {
                                setFaultSubCauses((prev) =>
                                  prev.includes(sub)
                                    ? prev.filter((x) => x !== sub)
                                    : [...prev, sub]
                                );
                              }}
                              className="px-2.5 py-1 rounded-md border text-[11px] font-medium transition cursor-pointer"
                              style={
                                active
                                  ? {
                                      backgroundColor: activeMeta.color,
                                      borderColor: activeMeta.color,
                                      color: '#FFFFFF',
                                    }
                                  : {
                                      backgroundColor: '#FFFFFF',
                                      borderColor: '#CBD5E1',
                                      color: '#334155',
                                    }
                              }
                            >
                              {active ? `✓ ${sub}` : `+ ${sub}`}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  );
                })()}

                {/* Structured Engineering Process Telemetry Row */}
                <div className="grid grid-cols-1 sm:grid-cols-4 gap-2.5 pt-0.5">
                  <div>
                    <label className="block text-[11px] font-bold text-slate-700 mb-1">
                      故障停机影响等级
                    </label>
                    <select
                      value={faultSeverity}
                      disabled={isClosed}
                      onChange={(e) => setFaultSeverity(e.target.value as FaultSeverityLevel)}
                      className="w-full text-xs p-2 bg-white border border-slate-200 rounded-lg font-medium text-slate-800"
                    >
                      {FAULT_SEVERITY_OPTIONS.map((opt) => (
                        <option key={opt.value} value={opt.value}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block text-[11px] font-bold text-slate-700 mb-1">
                      故障责任归因
                    </label>
                    <select
                      value={faultResponsibility}
                      disabled={isClosed}
                      onChange={(e) =>
                        setFaultResponsibility(e.target.value as FaultResponsibilityType)
                      }
                      className="w-full text-xs p-2 bg-white border border-slate-200 rounded-lg font-medium text-slate-800"
                    >
                      {FAULT_RESPONSIBILITY_OPTIONS.map((opt) => (
                        <option key={opt.value} value={opt.value}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block text-[11px] font-bold text-slate-700 mb-1">
                      实际/累计维修工时 (小时)
                    </label>
                    <input
                      type="number"
                      step="0.5"
                      min="0.5"
                      max="120"
                      disabled={isClosed}
                      value={laborHoursInput}
                      onChange={(e) => setLaborHoursInput(e.target.value)}
                      placeholder="1.5"
                      className="w-full text-xs p-2 bg-white border border-slate-200 rounded-lg font-mono font-bold text-slate-900 tabular-nums"
                    />
                  </div>

                  <div>
                    <label className="block text-[11px] font-bold text-slate-700 mb-1">
                      临床应急备用机保障
                    </label>
                    <div className="flex items-center gap-1.5">
                      <label className="inline-flex items-center gap-1.5 px-2 py-2 rounded-lg border border-slate-200 bg-white text-[11px] font-medium text-slate-700 cursor-pointer shrink-0">
                        <input
                          type="checkbox"
                          disabled={isClosed}
                          checked={backupUnitProvided}
                          onChange={(e) => setBackupUnitProvided(e.target.checked)}
                          className="w-3.5 h-3.5 rounded text-indigo-600"
                        />
                        <span>已配替机</span>
                      </label>
                      {backupUnitProvided && (
                        <input
                          type="text"
                          disabled={isClosed}
                          value={backupUnitInfo}
                          onChange={(e) => setBackupUnitInfo(e.target.value)}
                          placeholder="如 备用机EM-03"
                          className="flex-1 min-w-0 text-xs p-2 bg-white border border-slate-200 rounded-lg"
                        />
                      )}
                    </div>
                  </div>
                </div>
              </div>

              {/* Fault Analysis Details */}
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  现场检测结论与故障点定位
                </label>
                <textarea
                  value={faultAnalysis}
                  disabled={isClosed}
                  onChange={(e) => setFaultAnalysis(e.target.value)}
                  rows={2}
                  className="w-full text-xs p-2.5 border border-slate-200 rounded-lg focus:ring-2 focus:ring-indigo-500 focus:outline-hidden disabled:bg-slate-50"
                  placeholder="详细记录现场万用表/示波器/分析仪检测参数，如电压波动、回路阻抗、磨损程度、报错代码排查结果..."
                />
              </div>

              {/* Repair Action Taken */}
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  处置措施与修复工艺
                </label>
                <textarea
                  value={repairAction}
                  disabled={isClosed}
                  onChange={(e) => setRepairAction(e.target.value)}
                  rows={2}
                  className="w-full text-xs p-2.5 border border-slate-200 rounded-lg focus:ring-2 focus:ring-indigo-500 focus:outline-hidden disabled:bg-slate-50"
                  placeholder="记录具体维修动作，如更换配件型号、焊接熔接、管路清洗脱钙、参数定标与校准通过..."
                />
              </div>

              {/* Parts Replaced Table */}
              <div className="space-y-2 pt-1">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <span className="font-bold text-slate-800">领料与更换零备件清单</span>
                    <span className="text-slate-400 font-mono">({parts.length}项)</span>
                  </div>
                  {!isClosed && (
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setShowIssueModal(true)}
                        className="px-3 py-1 bg-indigo-600 hover:bg-indigo-700 text-white rounded text-2xs font-bold transition flex items-center gap-1.5 shadow-xs cursor-pointer"
                      >
                        <Package className="w-3.5 h-3.5 text-indigo-200" />
                        <span>从医工备品备件库领料出库</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setShowAddPart(!showAddPart)}
                        className="px-2.5 py-1 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded text-2xs font-medium transition flex items-center gap-1 cursor-pointer"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        <span>手动登记特殊配件</span>
                      </button>
                    </div>
                  )}
                </div>

                {/* Add Part Form Pop-in (Manual custom part) */}
                {showAddPart && (
                  <div className="p-3 bg-slate-50 border border-slate-200 rounded-lg space-y-2">
                    <div className="text-2xs font-bold text-slate-600">登记非院内备件库物料（如原厂紧急调配、保修期免费配件）</div>
                    <div className="grid grid-cols-1 md:grid-cols-4 gap-2">
                      <input
                        type="text"
                        placeholder="配件名称 (如: 呼气阀密封圈)"
                        value={newPartName}
                        onChange={(e) => setNewPartName(e.target.value)}
                        className="text-xs p-1.5 bg-white border border-slate-200 rounded"
                      />
                      <input
                        type="text"
                        placeholder="规格型号"
                        value={newPartSpec}
                        onChange={(e) => setNewPartSpec(e.target.value)}
                        className="text-xs p-1.5 bg-white border border-slate-200 rounded"
                      />
                      <div className="flex items-center gap-1">
                        <input
                          type="number"
                          placeholder="数量"
                          min="1"
                          value={newPartQty}
                          onChange={(e) => setNewPartQty(Number(e.target.value))}
                          className="text-xs p-1.5 bg-white border border-slate-200 rounded w-16"
                        />
                        <input
                          type="number"
                          placeholder="单价 (元)"
                          min="0"
                          value={newPartPrice}
                          onChange={(e) => setNewPartPrice(Number(e.target.value))}
                          className="text-xs p-1.5 bg-white border border-slate-200 rounded flex-1"
                        />
                      </div>
                      <select
                        value={newPartSource}
                        onChange={(e) => setNewPartSource(e.target.value as any)}
                        className="text-xs p-1.5 bg-white border border-slate-200 rounded"
                      >
                        <option value="原厂紧急调配">原厂紧急调配</option>
                        <option value="保修期内免费">保修期内免费</option>
                        <option value="第三方现货采购">第三方现货采购</option>
                      </select>
                    </div>
                    <div className="flex justify-end gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => setShowAddPart(false)}
                        className="px-2.5 py-1 text-slate-500 hover:bg-slate-200 rounded text-2xs cursor-pointer"
                      >
                        取消
                      </button>
                      <button
                        type="button"
                        onClick={handleAddPart}
                        className="px-3 py-1 bg-slate-800 text-white rounded text-2xs font-bold hover:bg-slate-900 cursor-pointer"
                      >
                        登记录入
                      </button>
                    </div>
                  </div>
                )}

                {/* Parts List */}
                {parts.length === 0 ? (
                  <div className="p-3 text-center text-slate-400 bg-slate-50 rounded border border-dashed border-slate-200">
                    本次检修暂未领料更换配件。若需更换备件，请点击上方“从医工备品备件库领料出库”进行扫码/筛选出库。
                  </div>
                ) : (
                  <div className="border border-slate-200 rounded-lg overflow-hidden">
                    <table className="w-full text-left text-xs border-collapse">
                      <thead className="bg-slate-50 border-b border-slate-200 text-slate-500 font-medium">
                        <tr>
                          <th className="p-2">配件编号/名称</th>
                          <th className="p-2">规格型号</th>
                          <th className="p-2">来源属性 / 库位</th>
                          <th className="p-2 text-right">单价</th>
                          <th className="p-2 text-center">领料数量</th>
                          <th className="p-2 text-right">小计</th>
                          {!isClosed && <th className="p-2 text-center">退料 / 操作</th>}
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {parts.map((p, idx) => (
                          <tr key={idx} className="hover:bg-slate-50/80">
                            <td className="p-2">
                              <div className="font-medium text-slate-800">{p.partName}</div>
                              {p.partNo && <div className="text-3xs text-slate-400 font-mono">{p.partNo}</div>}
                            </td>
                            <td className="p-2 text-slate-500">{p.spec}</td>
                            <td className="p-2">
                              <div className="flex items-center gap-1.5 flex-wrap">
                                <span className={`px-1.5 py-0.5 rounded text-2xs font-medium ${
                                  p.source === '院内备件库'
                                    ? 'bg-teal-50 text-teal-700 border border-teal-200'
                                    : 'bg-slate-100 text-slate-700'
                                }`}>
                                  {p.source}
                                </span>
                                {p.warehouseLocation && (
                                  <span className="text-3xs text-slate-500 font-mono bg-slate-100 px-1 py-0.5 rounded">
                                    {p.warehouseLocation}
                                  </span>
                                )}
                              </div>
                            </td>
                            <td className="p-2 text-right font-mono">￥{p.unitPrice.toLocaleString()}</td>
                            <td className="p-2 text-center font-mono font-bold text-slate-700">{p.quantity}</td>
                            <td className="p-2 text-right font-mono font-bold text-rose-600">￥{p.totalPrice.toLocaleString()}</td>
                            {!isClosed && (
                              <td className="p-2 text-center">
                                {p.source === '院内备件库' ? (
                                  <button
                                    type="button"
                                    onClick={() => handleReturnPart(idx)}
                                    title="退料还库 (自动回滚库存与费用)"
                                    className="inline-flex items-center gap-1 px-2 py-0.5 text-3xs font-bold text-amber-700 bg-amber-50 hover:bg-amber-100 border border-amber-200 rounded transition cursor-pointer"
                                  >
                                    <RotateCcw className="w-3 h-3 text-amber-600" />
                                    <span>退料还库</span>
                                  </button>
                                ) : (
                                  <button
                                    type="button"
                                    onClick={() => handleRemovePart(idx)}
                                    className="text-slate-400 hover:text-rose-600 transition cursor-pointer p-1"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </button>
                                )}
                              </td>
                            )}
                          </tr>
                        ))}
                      </tbody>
                      <tfoot className="bg-slate-50 border-t border-slate-200 font-bold">
                        <tr>
                          <td colSpan={5} className="p-2 text-right text-slate-600">零配件支出费用总计：</td>
                          <td className="p-2 text-right text-rose-600 font-mono text-sm">￥{totalPartsCost.toLocaleString()}</td>
                          {!isClosed && <td />}
                        </tr>
                      </tfoot>
                    </table>
                  </div>
                )}
              </div>

              {/* Quality & Electrical Safety Checkboxes + Quantified Field Telemetry */}
              <div className="p-3 bg-emerald-50/60 border border-emerald-200 rounded-lg space-y-2.5">
                <div className="flex items-center justify-between flex-wrap gap-2">
                  <span className="font-bold text-emerald-900 text-xs flex items-center gap-1.5">
                    <ShieldCheck className="w-4 h-4 text-emerald-600" />
                    <span>三甲医疗安全、电气质控复核与现场实测数据</span>
                  </span>
                  <span className="text-[11px] font-mono text-emerald-700 flex items-center gap-1">
                    <Gauge className="w-3.5 h-3.5" />
                    GB 9706.1 标准限值：接地 ≤0.1Ω · 漏电 ≤0.5mA
                  </span>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-2 text-xs">
                  <label className="flex items-center gap-2 cursor-pointer text-slate-800">
                    <input
                      type="checkbox"
                      disabled={isClosed}
                      checked={electricalSafetyPassed}
                      onChange={(e) => setElectricalSafetyPassed(e.target.checked)}
                      className="w-4 h-4 rounded text-emerald-600 focus:ring-emerald-500"
                    />
                    <span>修复后电气安全质控检测合格 (GB 9706.1 漏电流/接地电阻达标)</span>
                  </label>
                  <label className="flex items-center gap-2 cursor-pointer text-slate-800">
                    <input
                      type="checkbox"
                      disabled={isClosed}
                      checked={performancePassed}
                      onChange={(e) => setPerformancePassed(e.target.checked)}
                      className="w-4 h-4 rounded text-emerald-600 focus:ring-emerald-500"
                    />
                    <span>计量性能校准及自检通过 (输出能量/流速/压力误差在允许范围)</span>
                  </label>
                </div>

                {/* Quantified Test Measurement Inputs */}
                <div className="grid grid-cols-2 md:grid-cols-4 gap-2 pt-1.5 border-t border-emerald-200/70">
                  <div>
                    <label className="block text-[10.5px] font-semibold text-emerald-900 mb-0.5">
                      保护接地阻抗 (Ω)
                    </label>
                    <input
                      type="text"
                      disabled={isClosed}
                      value={groundResistanceOhm}
                      onChange={(e) => setGroundResistanceOhm(e.target.value)}
                      placeholder="如 0.05"
                      className="w-full text-xs p-1.5 bg-white border border-emerald-200 rounded font-mono tabular-nums"
                    />
                  </div>
                  <div>
                    <label className="block text-[10.5px] font-semibold text-emerald-900 mb-0.5">
                      对地漏电流 (mA)
                    </label>
                    <input
                      type="text"
                      disabled={isClosed}
                      value={leakageCurrentMa}
                      onChange={(e) => setLeakageCurrentMa(e.target.value)}
                      placeholder="如 0.08"
                      className="w-full text-xs p-1.5 bg-white border border-emerald-200 rounded font-mono tabular-nums"
                    />
                  </div>
                  <div>
                    <label className="block text-[10.5px] font-semibold text-emerald-900 mb-0.5">
                      关键参数实测误差
                    </label>
                    <input
                      type="text"
                      disabled={isClosed}
                      value={performanceDeviationPct}
                      onChange={(e) => setPerformanceDeviationPct(e.target.value)}
                      placeholder="如 ±1.2%"
                      className="w-full text-xs p-1.5 bg-white border border-emerald-200 rounded font-mono tabular-nums"
                    />
                  </div>
                  <div>
                    <label className="block text-[10.5px] font-semibold text-emerald-900 mb-0.5">
                      所用检测仪器
                    </label>
                    <select
                      value={testInstrument}
                      disabled={isClosed}
                      onChange={(e) => setTestInstrument(e.target.value)}
                      className="w-full text-xs p-1.5 bg-white border border-emerald-200 rounded text-slate-800"
                    >
                      {TEST_INSTRUMENT_PRESETS.map((inst) => (
                        <option key={inst} value={inst}>
                          {inst}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              </div>

              {/* 现场收费判定与项目台账联动合规条 */}
              <div className="p-3 rounded-lg border border-slate-200 bg-slate-50/70 space-y-2.5 text-xs">
                <div className="flex items-center justify-between flex-wrap gap-2">
                  <div className="flex items-center gap-1.5 font-bold text-slate-800">
                    <Coins className="w-4 h-4 text-amber-600" />
                    <span>现场收费判定与《设备项目台账》合规立项</span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      disabled={isClosed}
                      onClick={() => setHasCost(false)}
                      className={`px-2.5 py-1 rounded-md border text-[11px] font-semibold transition cursor-pointer ${
                        !fieldHasCost
                          ? 'bg-emerald-600 text-white border-emerald-600'
                          : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                      }`}
                    >
                      无费用（保内/院内纯人工）
                    </button>
                    <button
                      type="button"
                      disabled={isClosed}
                      onClick={() => setHasCost(true)}
                      className={`px-2.5 py-1 rounded-md border text-[11px] font-semibold transition cursor-pointer ${
                        fieldHasCost
                          ? 'bg-amber-600 text-white border-amber-600'
                          : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                      }`}
                    >
                      有费用产生（现场转收费立项）
                    </button>
                  </div>
                </div>

                {fieldHasCost && (
                  <div className="bg-white border border-slate-200 rounded-md p-2.5 space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <label className="text-[11px] font-semibold text-slate-600">预估/发生总额 (元):</label>
                        <input
                          type="number"
                          min={0}
                          disabled={isClosed}
                          value={estimatedCostInput}
                          onChange={(e) => setEstimatedCostInput(e.target.value)}
                          placeholder={totalPartsCost > 0 ? String(totalPartsCost) : '如 4800'}
                          className="w-28 text-xs p-1 border border-slate-300 rounded font-mono font-bold text-slate-900 tabular-nums"
                        />
                        {totalPartsCost > 0 && (
                          <span className="text-[11px] text-slate-500 font-mono">
                            (含领料配件 ¥{totalPartsCost.toLocaleString()})
                          </span>
                        )}
                      </div>
                      <span className="text-[11px] font-semibold text-amber-800 flex items-center gap-1">
                        <Scale className="w-3.5 h-3.5 text-amber-600" />
                        <span>适用规程：{PROCUREMENT_MODE_META[fieldComplianceMode].label}</span>
                      </span>
                    </div>

                    <div className="flex items-center justify-between flex-wrap gap-2 text-[11px] text-slate-600 pt-1.5 border-t border-slate-100">
                      <span>
                        {workOrder.linkedProjectId
                          ? `已同步立项编号：#${workOrder.linkedProjectId}（缺申请单/比价议价招标/纪要禁止归档）`
                          : `保存或提报完工后将自动生成台账立项 #${buildDynamicProjectIdFromWorkOrder(workOrder.id)}`}
                      </span>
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
                          className="inline-flex items-center gap-1 text-blue-700 hover:text-blue-900 font-bold cursor-pointer"
                        >
                          <FolderKanban className="w-3.5 h-3.5" />
                          <span>前往台账补办审批与会议纪要</span>
                          <ChevronRight className="w-3 h-3" />
                        </button>
                      )}
                    </div>
                  </div>
                )}
              </div>

              {/* Outsourced Collaboration Escalation Panel */}
              <div className="bg-amber-50/70 border border-amber-200 rounded-xl p-3 space-y-2.5 text-xs">
                <div className="flex items-center justify-between flex-wrap gap-2">
                  <div className="font-bold text-amber-900 flex items-center gap-1.5">
                    <Building2 className="w-4 h-4 text-amber-700" />
                    <span>院内自修转外协协同派工</span>
                    {(workOrder.dispatchChannel === 'outsourced' || workOrder.linkedVendorOrderId) && (
                      <span className="px-2 py-0.5 rounded bg-amber-600 text-white text-[10px] font-bold">
                        已外协：{workOrder.externalVendorShortName || workOrder.externalPartner}
                        {workOrder.linkedVendorOrderId ? ` · ${workOrder.linkedVendorOrderId}` : ''}
                      </span>
                    )}
                  </div>
                  {!isClosed && (
                    <button
                      type="button"
                      onClick={() => setShowOutsourcePanel(prev => !prev)}
                      className="px-2.5 py-1 bg-white hover:bg-amber-100 text-amber-800 border border-amber-300 rounded-lg text-[11px] font-bold cursor-pointer transition"
                    >
                      {showOutsourcePanel ? '收起转外协表单' : workOrder.dispatchChannel === 'outsourced' ? '变更/重发外协服务商' : '现场排查无解 · 一键转外协派工'}
                    </button>
                  )}
                </div>

                {inlineNotice && (
                  <div className={`px-2.5 py-1.5 rounded-lg text-2xs font-semibold border ${
                    inlineNotice.type === 'error'
                      ? 'bg-rose-50 text-rose-700 border-rose-200'
                      : 'bg-emerald-50 text-emerald-800 border-emerald-200'
                  }`}>
                    {inlineNotice.text}
                  </div>
                )}

                {showOutsourcePanel && !isClosed && (
                  <div className="bg-white border border-amber-200/80 rounded-lg p-3 space-y-2.5">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      <div>
                        <label className="block text-[11px] font-bold text-slate-700 mb-0.5">
                          选择签约外协原厂 / 第三方机构
                        </label>
                        <select
                          value={selectedVendorId}
                          onChange={(e) => {
                            const found = availableVendors.find(v => v.id === e.target.value);
                            setSelectedVendorId(e.target.value);
                            if (found) {
                              setExternalPartner(found.name);
                              setVendorContact(found.contactPerson);
                              setVendorPhone(found.contactPhone || found.hotline || '');
                              setVendorContractNo(found.contractNo || '');
                            }
                          }}
                          className="w-full text-xs p-1.5 bg-slate-50 border border-slate-200 rounded-md font-semibold"
                        >
                          {availableVendors.map(v => (
                            <option key={v.id} value={v.id}>
                              [{v.typeLabel}] {v.name}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label className="block text-[11px] font-bold text-slate-700 mb-0.5">
                          外协维保模式
                        </label>
                        <select
                          value={outsourceServiceMode}
                          onChange={(e) => setOutsourceServiceMode(e.target.value as OutsourceServiceMode)}
                          className="w-full text-xs p-1.5 bg-slate-50 border border-slate-200 rounded-md font-semibold"
                        >
                          {(Object.keys(OUTSOURCE_SERVICE_MODE_LABELS) as OutsourceServiceMode[]).map(modeKey => (
                            <option key={modeKey} value={modeKey}>
                              {OUTSOURCE_SERVICE_MODE_LABELS[modeKey].label}
                            </option>
                          ))}
                        </select>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                      <div>
                        <label className="block text-[11px] text-slate-500 mb-0.5">厂商联系人</label>
                        <input
                          type="text"
                          value={vendorContact}
                          onChange={e => setVendorContact(e.target.value)}
                          className="w-full text-xs p-1.5 border border-slate-200 rounded-md"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] text-slate-500 mb-0.5">售后专线/手机</label>
                        <input
                          type="text"
                          value={vendorPhone}
                          onChange={e => setVendorPhone(e.target.value)}
                          className="w-full text-xs p-1.5 border border-slate-200 rounded-md font-mono"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] text-slate-500 mb-0.5">
                          {OUTSOURCE_SERVICE_MODE_LABELS[outsourceServiceMode].requiresQuote ? '预估报价 (元)' : '协议编号'}
                        </label>
                        {OUTSOURCE_SERVICE_MODE_LABELS[outsourceServiceMode].requiresQuote ? (
                          <input
                            type="number"
                            min={0}
                            value={estimatedOutsourceCost}
                            onChange={e => setEstimatedOutsourceCost(e.target.value)}
                            placeholder="如 12000"
                            className="w-full text-xs p-1.5 border border-slate-200 rounded-md font-mono"
                          />
                        ) : (
                          <input
                            type="text"
                            value={vendorContractNo}
                            onChange={e => setVendorContractNo(e.target.value)}
                            className="w-full text-xs p-1.5 border border-slate-200 rounded-md font-mono"
                          />
                        )}
                      </div>
                    </div>

                    <div>
                      <label className="block text-[11px] text-slate-500 mb-0.5">现场拆机研判与转外协原因说明</label>
                      <input
                        type="text"
                        value={outsourceReason}
                        onChange={e => setOutsourceReason(e.target.value)}
                        className="w-full text-xs p-1.5 border border-slate-200 rounded-md"
                      />
                    </div>

                    <div className="flex items-center justify-between pt-1">
                      <span className="text-[11px] text-slate-500">
                        提交后工单自动挂起待外协进场，并同步推送至【外协协同中心】
                      </span>
                      <button
                        type="button"
                        disabled={isEscalating || !externalPartner.trim()}
                        onClick={async () => {
                          if (!externalPartner.trim()) return;
                          setIsEscalating(true);
                          try {
                            const matched = availableVendors.find(v => v.id === selectedVendorId);
                            const outEstCost = Number(estimatedOutsourceCost || 0) || Number(estimatedCostInput || 0) || totalPartsCost;
                            const outHasCost =
                              fieldHasCost ||
                              outEstCost > 0 ||
                              OUTSOURCE_SERVICE_MODE_LABELS[outsourceServiceMode].requiresQuote;
                            const payload = {
                              operatorName: currentUserName,
                              externalVendorId: matched?.id || 'ISO-001',
                              externalPartner: externalPartner.trim(),
                              externalVendorShortName: matched?.shortName || externalPartner.trim(),
                              externalVendorType: matched?.type || 'manufacturer',
                              externalVendorContact: vendorContact.trim(),
                              externalVendorPhone: vendorPhone.trim(),
                              externalContractNo: vendorContractNo.trim(),
                              outsourceServiceMode,
                              outsourceReason: outsourceReason.trim(),
                              estimatedOutsourceCost: Number(estimatedOutsourceCost || 0) || undefined,
                              hasCost: outHasCost,
                              estimatedCost: outEstCost,
                              costTriggerStage: 'field_operation',
                              requiresVendorQuote: OUTSOURCE_SERVICE_MODE_LABELS[outsourceServiceMode].requiresQuote,
                              syncToVendorPortal: true
                            };
                            const resp = await fetch(`/api/work-orders/${encodeURIComponent(workOrder.id)}/escalate-outsource`, {
                              method: 'POST',
                              headers: { 'Content-Type': 'application/json' },
                              body: JSON.stringify(payload)
                            });
                            const json = await resp.json();
                            if (json.vendorCollabOrder) {
                              upsertVendorCollaborationOrder(json.vendorCollabOrder);
                            }
                            if (json.linkedProject || json.data?.linkedProjectId) {
                              window.dispatchEvent(
                                new CustomEvent('medtech:project-ledger-updated', {
                                  detail: { project: json.linkedProject, projectId: json.data?.linkedProjectId }
                                })
                              );
                            }
                            const updatedOrder: EngineeringWorkOrder =
                              json.success && json.data
                                ? json.data
                                : {
                                    ...workOrder,
                                    status: 'waiting_parts',
                                    dispatchChannel: 'outsourced',
                                    externalVendorId: payload.externalVendorId,
                                    externalPartner: payload.externalPartner,
                                    externalVendorShortName: payload.externalVendorShortName,
                                    externalVendorType: payload.externalVendorType,
                                    externalVendorContact: payload.externalVendorContact,
                                    externalVendorPhone: payload.externalVendorPhone,
                                    externalContractNo: payload.externalContractNo,
                                    outsourceServiceMode: payload.outsourceServiceMode,
                                    outsourceReason: payload.outsourceReason,
                                    estimatedOutsourceCost: payload.estimatedOutsourceCost,
                                    hasCost: outHasCost,
                                    estimatedCost: outEstCost,
                                    requiresVendorQuote: payload.requiresVendorQuote,
                                    linkedVendorOrderId: `EXT-${workOrder.id.replace(/[^A-Za-z0-9]/g, '').slice(-10)}`,
                                    linkedProjectId: outHasCost ? buildDynamicProjectIdFromWorkOrder(workOrder.id) : workOrder.linkedProjectId
                                  };
                            if (!json.vendorCollabOrder) {
                              upsertVendorCollaborationOrder(buildVendorOrderFromWorkOrder(updatedOrder, currentUserName));
                            }
                            onUpdateWorkOrder(updatedOrder);
                            setShowOutsourcePanel(false);
                            setInlineNotice({
                              text: `已成功转外协至【${updatedOrder.externalPartner}】，协同单号：${updatedOrder.linkedVendorOrderId || '已同步'}${
                                updatedOrder.linkedProjectId ? ` · 已联动《设备项目台账》#${updatedOrder.linkedProjectId}` : ''
                              }`,
                              type: 'success'
                            });
                          } catch (err) {
                            console.error('Escalate outsource failed:', err);
                            setInlineNotice({ text: '转外协派工请求失败，请检查网络重试', type: 'error' });
                          } finally {
                            setIsEscalating(false);
                          }
                        }}
                        className="px-3.5 py-1.5 bg-amber-600 hover:bg-amber-700 disabled:opacity-50 text-white rounded-lg text-xs font-bold flex items-center gap-1.5 cursor-pointer transition"
                      >
                        <Send className="w-3.5 h-3.5" />
                        <span>{isEscalating ? '正在转派...' : '确认转外协 · 同步协同单'}</span>
                      </button>
                    </div>
                  </div>
                )}

                {!showOutsourcePanel && (
                  <div className="flex items-center justify-between text-[11px] text-amber-800">
                    <span>
                      {workOrder.externalPartner
                        ? `当前指定服务商：${workOrder.externalPartner}${workOrder.externalVendorPhone ? ` (${workOrder.externalVendorPhone})` : ''}`
                        : recommendedVendor
                        ? `智能匹配推荐服务商：${recommendedVendor.name} (${recommendedVendor.contractNo})`
                        : '若现场拆机确认需原厂/第三方介入，点击右上角即可发起转外协并联动报价议价。'}
                    </span>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>

        {/* Footer Actions */}
        <div className="apple-modal-footer flex-wrap gap-2">
          <div className="text-2xs text-slate-500">
            {workOrder.status === 'dispatched' && '状态：已派单未响应，请接单'}
            {workOrder.status === 'accepted' && '状态：已接单在途中，请到场打卡'}
            {workOrder.status === 'arrived_inspecting' && '状态：现场检修中，完成排查后可提请临床验收'}
            {workOrder.status === 'waiting_parts' && '状态：挂起等待备件中'}
            {workOrder.status === 'repaired_pending_acceptance' && '状态：待临床科室验收试机'}
            {workOrder.status === 'closed' && '状态：工单已闭环'}
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-200 rounded-lg transition cursor-pointer"
            >
              关闭
            </button>

            {['arrived_inspecting', 'waiting_parts'].includes(workOrder.status) && (
              <>
                <button
                  type="button"
                  onClick={handleSaveProgressData}
                  className="px-4 py-2 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200 text-xs font-bold rounded-lg transition flex items-center gap-1.5 cursor-pointer"
                >
                  <Save className="w-3.5 h-3.5" />
                  <span>保存排查过程数据</span>
                </button>
                <button
                  type="button"
                  onClick={handleFinishRepair}
                  className="px-5 py-2 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold rounded-lg shadow-xs transition flex items-center gap-1.5 cursor-pointer"
                >
                  <CheckCircle2 className="w-4 h-4" />
                  <span>提报完工 · 提交临床验收</span>
                </button>
              </>
            )}
          </div>
        </div>
      </div>

      {/* Spare Parts Requisition & Warehouse Linkage Modal */}
      <IssueSparePartModal
        isOpen={showIssueModal}
        onClose={() => setShowIssueModal(false)}
        workOrder={workOrder}
        availableParts={availableSpareParts}
        currentUserName={currentUserName}
        onConfirmIssue={handleConfirmIssueFromWarehouse}
        onMarkWaitingParts={handleMarkWaitingPartsFromModal}
      />
    </div>
  );
};
