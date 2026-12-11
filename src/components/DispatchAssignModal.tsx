import React, { useState, useMemo, useEffect } from 'react';
import {
  EngineeringWorkOrder,
  BiomedicalEngineerProfile,
  DispatchDiscussionNote,
  OutsourceServiceMode,
  OutsourcedDispatchMeta
} from '../types/dispatchTypes';
import {
  recommendEngineerForOrder,
  getAvailableOutsourcedVendors,
  recommendVendorForOrder,
  OUTSOURCE_SERVICE_MODE_LABELS,
  OutsourcedVendorOption,
  loadStoredWorkOrders
} from '../utils/dispatchData';
import {
  resolveProcurementMode,
  PROCUREMENT_MODE_META,
  buildDynamicProjectIdFromWorkOrder
} from '../utils/complianceAuditEngine';
import {
  getEngineerDutySnapshot,
  loadDutyShifts,
  getTodayISO,
  evaluateSingleDatePmConflict
} from '../utils/dutyRosterStore';
import { WorkOrderStepBar } from './WorkOrderStepBar';
import {
  X,
  UserCheck,
  AlertTriangle,
  Clock,
  Wrench,
  Sparkles,
  CheckCircle2,
  ShieldAlert,
  ShieldCheck,
  Building2,
  ChevronRight,
  Check,
  ExternalLink,
  MessageSquare,
  Save,
  Send,
  Users,
  Phone,
  FileText,
  Coins,
  Scale,
  FolderKanban,
  Bell,
  UploadCloud,
  RefreshCw
} from 'lucide-react';
import {
  CaoliaoDispatchNotifyConfig,
  CaoliaoDispatchNotifyRecipient,
  CaoliaoNotificationChannel
} from '../types/caoliaoMemberTypes';
import {
  NOTIFY_CHANNEL_META,
  WECHAT_BIND_STATUS_META,
  bootstrapCaoliaoDispatchForm,
  pushMembersToCaoliao,
  resolveDispatchNotifyRecipients
} from '../utils/caoliaoMemberClient';

interface DispatchAssignModalProps {
  isOpen: boolean;
  workOrder: EngineeringWorkOrder | null;
  engineers: BiomedicalEngineerProfile[];
  currentUserName?: string;
  currentUserRole?: string;
  canDispatch?: boolean;
  onClose: () => void;
  onPreDispatch?: (
    workOrderId: string,
    engineer: BiomedicalEngineerProfile,
    notes: string,
    discussionMessage?: string,
    dispatchMeta?: OutsourcedDispatchMeta
  ) => Promise<EngineeringWorkOrder | void> | void;
  onAddDiscussion?: (
    workOrderId: string,
    content: string,
    proposedEngineerName?: string
  ) => Promise<EngineeringWorkOrder | void> | void;
  onConfirmDispatch: (
    workOrderId: string,
    engineer: BiomedicalEngineerProfile,
    notes: string,
    dispatchMeta?: OutsourcedDispatchMeta
  ) => Promise<EngineeringWorkOrder | void> | void;
  onNavigateToDispatchTab?: (orderId: string) => void;
  onNavigateToVendorCollab?: (vendorOrderId?: string) => void;
  onNavigateToProjectLedger?: (projectId?: string) => void;
}

const QUICK_DISCUSSION_TEMPLATES = [
  '已核对备件库库存，常规音频线/配件充足，建议本院自修',
  '请携带专用检测仪表进场，先排查外接耳机插口接触电阻',
  '已与功能检查科孙志强沟通，安排在门诊接诊间隙上机检修',
  '人选与工具方案内部确认无误，同意正式下发派工单'
];

const OUTSOURCE_REASON_PRESETS = [
  '核心高压/射频/主板级故障，需原厂专有诊断授权工具',
  '整机仍在年度全保/质保合同期内，由签约维保商免费到场处置',
  '专用超声探头晶体或光学探测组件需原厂备机周转与更换',
  '院内备件库无库存且涉及国家强检定标资质，需合规外协'
];

export const DispatchAssignModal: React.FC<DispatchAssignModalProps> = ({
  isOpen,
  workOrder,
  engineers,
  currentUserName = '医工调度中心',
  currentUserRole = '医工调度员',
  onClose,
  onPreDispatch,
  onAddDiscussion,
  onConfirmDispatch,
  onNavigateToDispatchTab,
  onNavigateToVendorCollab,
  onNavigateToProjectLedger,
  canDispatch = true
}) => {
  const [localOrder, setLocalOrder] = useState<EngineeringWorkOrder | null>(workOrder);

  const recommendedEngineer = useMemo(() => {
    if (!localOrder) return engineers[0];
    return recommendEngineerForOrder(localOrder, engineers);
  }, [localOrder, engineers]);

  const availableVendors = useMemo<OutsourcedVendorOption[]>(() => getAvailableOutsourcedVendors(), [isOpen]);
  const recommendedVendor = useMemo(
    () => recommendVendorForOrder(localOrder, availableVendors),
    [localOrder, availableVendors]
  );

  const [selectedEngineerId, setSelectedEngineerId] = useState<string>(
    workOrder?.proposedEngineerId || workOrder?.assignedEngineerId || recommendedEngineer?.id || engineers[0]?.id || ''
  );
  const [dispatchMode, setDispatchMode] = useState<'internal' | 'vendor'>(
    workOrder?.dispatchChannel === 'outsourced' || workOrder?.externalPartner ? 'vendor' : 'internal'
  );
  const [selectedVendorId, setSelectedVendorId] = useState<string>('');
  const [useCustomVendor, setUseCustomVendor] = useState<boolean>(false);
  const [vendorName, setVendorName] = useState<string>('');
  const [vendorShortName, setVendorShortName] = useState<string>('');
  const [vendorContact, setVendorContact] = useState<string>('');
  const [vendorPhone, setVendorPhone] = useState<string>('');
  const [vendorContractNo, setVendorContractNo] = useState<string>('');
  const [outsourceServiceMode, setOutsourceServiceMode] = useState<OutsourceServiceMode>('single_paid_quote');
  const [outsourceReason, setOutsourceReason] = useState<string>('');
  const [estimatedOutsourceCost, setEstimatedOutsourceCost] = useState<string>('');
  const [syncToVendorPortal, setSyncToVendorPortal] = useState<boolean>(true);
  const [hasCost, setHasCost] = useState<boolean>(Boolean(workOrder?.hasCost));
  const [estimatedCostInput, setEstimatedCostInput] = useState<string>(
    workOrder?.estimatedCost ? String(workOrder.estimatedCost) : ''
  );
  const [showAllEngineers, setShowAllEngineers] = useState<boolean>(false);
  const [isPreSaving, setIsPreSaving] = useState<boolean>(false);
  const [isPostingComment, setIsPostingComment] = useState<boolean>(false);
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);
  const [inlineNotice, setInlineNotice] = useState<{ text: string; type: 'pre' | 'comment' | 'error' } | null>(null);
  const [discussionInput, setDiscussionInput] = useState<string>('');
  const [coverageContracts, setCoverageContracts] = useState<Array<{
    id: string;
    contractNo: string;
    vendorName: string;
    vendorContact: string;
    vendorPhone: string;
    coverageType: string;
    endDate: string;
    responseSlaHours: number;
  }>>([]);

  useEffect(() => {
    if (!isOpen || !localOrder?.equipmentId) {
      setCoverageContracts([]);
      return;
    }
    let cancelled = false;
    fetch(`/api/enterprise/maintenance-contracts/coverage/${encodeURIComponent(localOrder.equipmentId)}`)
      .then(r => (r.ok ? r.json() : null))
      .then(json => {
        if (!cancelled && json?.success && Array.isArray(json.contracts)) {
          setCoverageContracts(json.contracts);
        } else if (!cancelled) {
          setCoverageContracts([]);
        }
      })
      .catch(() => {
        if (!cancelled) setCoverageContracts([]);
      });
    return () => {
      cancelled = true;
    };
  }, [isOpen, localOrder?.equipmentId]);

  const handleApplyContractedVendor = (c: {
    contractNo: string;
    vendorName: string;
    vendorContact: string;
    vendorPhone: string;
    endDate: string;
  }) => {
    setDispatchMode('vendor');
    setUseCustomVendor(true);
    setSelectedVendorId('CUSTOM');
    setVendorName(c.vendorName);
    setVendorShortName(c.vendorName);
    setVendorContact(c.vendorContact || '');
    setVendorPhone(c.vendorPhone || '');
    setVendorContractNo(c.contractNo);
    setOutsourceServiceMode('annual_contract');
    setEstimatedOutsourceCost('0');
    setHasCost(false);
    setEstimatedCostInput('0');
    setOutsourceReason(`维保服务合同(${c.contractNo}，有效至${c.endDate})在保覆盖，按合约要求签约商免费到场处置`);
    setInlineNotice({
      text: `已按在保维保合同 ${c.contractNo} 自动切换为签约商「${c.vendorName}」年度维保免费到场模式（预估费用 ¥0）`,
      type: 'pre'
    });
  };
  const [dispatchedSuccessInfo, setDispatchedSuccessInfo] = useState<{
    engineer: BiomedicalEngineerProfile;
    notes: string;
    dispatchTime: string;
    dispatchMeta?: OutsourcedDispatchMeta;
    linkedVendorOrderId?: string;
    linkedProjectId?: string;
  } | null>(null);

  // 草料微信三方派工消息回传（承接工程师 / 科室主任 / 报修人员）
  const [caoliaoNotifyEnabled, setCaoliaoNotifyEnabled] = useState<boolean>(true);
  const [caoliaoChannels, setCaoliaoChannels] = useState<CaoliaoNotificationChannel[]>([
    'form_notify',
    'at_collab'
  ]);
  const [notifyRecipients, setNotifyRecipients] = useState<CaoliaoDispatchNotifyRecipient[]>([]);
  const [isResolvingRecipients, setIsResolvingRecipients] = useState<boolean>(false);
  const [notifyModeInfo, setNotifyModeInfo] = useState<{
    targetTplId: string;
    targetFormName: string;
    writebackMode: 'live' | 'dry_run' | 'offline_hold';
    apiKeyConfigured: boolean;
  } | null>(null);
  const [pushingRecipientIdx, setPushingRecipientIdx] = useState<number | null>(null);
  const [isBootstrappingForm, setIsBootstrappingForm] = useState<boolean>(false);

  const buildDefaultNotes = (order: EngineeringWorkOrder | null) => {
    if (!order) return '';
    if (order.preDispatchNotes) return order.preDispatchNotes;
    if (order.dispatchNotes) return order.dispatchNotes;
    const text = `${order.equipmentName} ${order.faultDescription}`.toLowerCase();
    if (text.includes('耳机') || text.includes('肌电图') || order.id.includes('102642') || order.faultDescription?.includes('L12238')) {
      return '【急修抢修指令】功能检查科肌电图诱发电位仪耳机右声道故障，请工程师携带备用音频排线与检测仪表，15分钟内到场响应排查，优先保障临床检查正常开展。';
    }
    if (order.priority === 'P1_CRITICAL') {
      return '【特级生命支持抢修指令】请携带急修专用检测箱与原厂核心配件，务必在15分钟内到场响应排查！';
    }
    if (order.priority === 'P2_URGENT') {
      return '【临床紧迫诊断设备】请在30分钟内到场，尽快排除故障恢复检查。';
    }
    return '请工程师现场排查设备故障，按规范执行电气安全与性能测试后交由科室核实验收。';
  };

  const [dispatchNotes, setDispatchNotes] = useState<string>(() => buildDefaultNotes(workOrder));

  const applyVendorSelection = (vendor: OutsourcedVendorOption | undefined) => {
    if (!vendor) return;
    setSelectedVendorId(vendor.id);
    setUseCustomVendor(false);
    setVendorName(vendor.name);
    setVendorShortName(vendor.shortName || vendor.name);
    setVendorContact(vendor.contactPerson);
    setVendorPhone(vendor.contactPhone || vendor.hotline || '');
    setVendorContractNo(vendor.contractNo || '');
  };

  useEffect(() => {
    if (isOpen && workOrder) {
      setLocalOrder(workOrder);
      const rec = recommendEngineerForOrder(workOrder, engineers);
      setSelectedEngineerId(
        workOrder.proposedEngineerId || workOrder.assignedEngineerId || rec?.id || engineers[0]?.id || ''
      );
      const isOutsourced = workOrder.dispatchChannel === 'outsourced' || Boolean(workOrder.externalPartner);
      setDispatchMode(isOutsourced ? 'vendor' : 'internal');

      const vendors = getAvailableOutsourcedVendors();
      const matchedVendor =
        vendors.find(v => v.id === workOrder.externalVendorId || (workOrder.externalPartner && v.name.includes(workOrder.externalPartner.slice(0, 4)))) ||
        recommendVendorForOrder(workOrder, vendors) ||
        vendors[0];

      if (workOrder.externalPartner && !vendors.some(v => v.name === workOrder.externalPartner || v.id === workOrder.externalVendorId)) {
        setUseCustomVendor(true);
        setSelectedVendorId('CUSTOM');
        setVendorName(workOrder.externalPartner);
        setVendorShortName(workOrder.externalVendorShortName || workOrder.externalPartner);
        setVendorContact(workOrder.externalVendorContact || '');
        setVendorPhone(workOrder.externalVendorPhone || '');
        setVendorContractNo(workOrder.externalContractNo || '');
      } else {
        applyVendorSelection(matchedVendor);
        if (workOrder.externalVendorContact) setVendorContact(workOrder.externalVendorContact);
        if (workOrder.externalVendorPhone) setVendorPhone(workOrder.externalVendorPhone);
        if (workOrder.externalContractNo) setVendorContractNo(workOrder.externalContractNo);
      }

      const initServiceMode = workOrder.outsourceServiceMode || 'single_paid_quote';
      setOutsourceServiceMode(initServiceMode);
      setOutsourceReason(workOrder.outsourceReason || OUTSOURCE_REASON_PRESETS[0]);
      const initEst = workOrder.estimatedCost || workOrder.estimatedOutsourceCost || 0;
      setEstimatedOutsourceCost(workOrder.estimatedOutsourceCost ? String(workOrder.estimatedOutsourceCost) : '');
      setEstimatedCostInput(initEst > 0 ? String(initEst) : '');
      const initHasCost = Boolean(
        workOrder.hasCost ||
          initEst > 0 ||
          (isOutsourced && (initServiceMode === 'single_paid_quote' || initServiceMode === 'factory_return'))
      );
      setHasCost(initHasCost);
      setSyncToVendorPortal(true);
      setDispatchNotes(buildDefaultNotes(workOrder));
      setDispatchedSuccessInfo(null);
      setInlineNotice(null);
      setDiscussionInput('');
    }
  }, [isOpen, workOrder?.id]);

  // 实时读取最新排班与在办工单，用于派工建议中的冲突自动比对与红色预警
  const liveDutyShifts = useMemo(
    () => (isOpen ? loadDutyShifts(engineers) : []),
    [isOpen, engineers]
  );

  const otherActiveWorkOrders = useMemo(
    () => (isOpen ? loadStoredWorkOrders().filter(o => o.id !== localOrder?.id) : []),
    [isOpen, localOrder?.id]
  );

  const selectedEngineerConflict = useMemo(() => {
    if (!isOpen || !selectedEngineerId || dispatchMode !== 'internal') return null;
    return evaluateSingleDatePmConflict(
      selectedEngineerId,
      getTodayISO(),
      liveDutyShifts,
      otherActiveWorkOrders,
      engineers
    );
  }, [isOpen, selectedEngineerId, dispatchMode, liveDutyShifts, otherActiveWorkOrders, engineers]);

  // 自动解析本次派工涉及的三方草料成员（承接工程师 + 报修科室主任 + 临床报修人）
  useEffect(() => {
    if (!isOpen || !localOrder) return;
    let cancelled = false;
    const currentEng = engineers.find(e => e.id === selectedEngineerId) || engineers[0];
    setIsResolvingRecipients(true);
    resolveDispatchNotifyRecipients({
      workOrderId: localOrder.id,
      department: localOrder.department,
      engineerName: currentEng?.name || '',
      engineerPhone: currentEng?.phone || '',
      reporterName: localOrder.reporterName || '',
      reporterPhone: localOrder.reporterPhone || ''
    })
      .then(result => {
        if (cancelled) return;
        setNotifyRecipients(result.recipients || []);
        setNotifyModeInfo({
          targetTplId: result.targetTplId,
          targetFormName: result.targetFormName,
          writebackMode: result.writebackMode,
          apiKeyConfigured: result.apiKeyConfigured
        });
        if (Array.isArray(result.defaultChannels) && result.defaultChannels.length > 0) {
          setCaoliaoChannels(prev => (prev.length > 0 ? prev : result.defaultChannels));
        }
      })
      .catch(() => {
        if (cancelled) return;
        setNotifyRecipients([
          {
            role: 'engineer',
            roleLabel: '承接工程师',
            name: currentEng?.name || '',
            phone: currentEng?.phone || '',
            department: '医学工程科',
            isCaoliaoMember: false,
            wechatBindStatus: 'pending_push',
            selected: Boolean(currentEng?.name)
          },
          {
            role: 'dept_director',
            roleLabel: '报修科室主任',
            name: '',
            phone: '',
            department: localOrder.department,
            isCaoliaoMember: false,
            wechatBindStatus: 'pending_push',
            selected: false
          },
          {
            role: 'reporter',
            roleLabel: '临床报修人',
            name: localOrder.reporterName || '',
            phone: localOrder.reporterPhone || '',
            department: localOrder.department,
            isCaoliaoMember: false,
            wechatBindStatus: 'pending_push',
            selected: Boolean(localOrder.reporterName)
          }
        ]);
      })
      .finally(() => {
        if (!cancelled) setIsResolvingRecipients(false);
      });
    return () => {
      cancelled = true;
    };
  }, [isOpen, localOrder?.id, selectedEngineerId, engineers]);

  if (!isOpen || !localOrder) return null;

  const selectedEngineer = engineers.find(e => e.id === selectedEngineerId) || engineers[0];
  const matchedGroupEngineers = engineers.filter(e => e.group === localOrder.biomedicalGroup);
  const displayEngineers = showAllEngineers
    ? engineers
    : (matchedGroupEngineers.length > 0 ? matchedGroupEngineers : engineers);

  const discussions: DispatchDiscussionNote[] = Array.isArray(localOrder.internalDiscussions)
    ? localOrder.internalDiscussions
    : [];

  const showTempNotice = (text: string, type: 'pre' | 'comment' | 'error') => {
    setInlineNotice({ text, type });
    setTimeout(() => {
      setInlineNotice(prev => (prev?.text === text ? null : prev));
    }, 4500);
  };

  const nowFormatted = () => {
    const d = new Date();
    const pad = (n: number) => n.toString().padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
  };

  const resolvedCostAmount = Number(
    (dispatchMode === 'vendor' ? (estimatedOutsourceCost || estimatedCostInput) : estimatedCostInput) || 0
  );
  const effectiveComplianceMode = resolveProcurementMode(hasCost, resolvedCostAmount);

  const toggleCaoliaoChannel = (ch: CaoliaoNotificationChannel) => {
    setCaoliaoChannels(prev => {
      if (prev.includes(ch)) {
        return prev.length > 1 ? prev.filter(item => item !== ch) : prev;
      }
      return [...prev, ch];
    });
  };

  const updateRecipientField = (
    idx: number,
    patch: Partial<CaoliaoDispatchNotifyRecipient>
  ) => {
    setNotifyRecipients(prev =>
      prev.map((item, i) => (i === idx ? { ...item, ...patch } : item))
    );
  };

  const handleQuickPushRecipientToCaoliao = async (idx: number) => {
    const target = notifyRecipients[idx];
    if (!target) return;
    const cleanName = target.name.trim();
    const cleanPhone = (target.phone || '').replace(/\D/g, '');
    if (!cleanName || !/^1[3-9]\d{9}$/.test(cleanPhone)) {
      showTempNotice('请先填写该人员的真实姓名与11位手机号，再推送加入草料成员', 'error');
      return;
    }
    setPushingRecipientIdx(idx);
    try {
      const result = await pushMembersToCaoliao({
        memberIds: target.memberRecordId ? [target.memberRecordId] : undefined,
        members: target.memberRecordId ? undefined : [{ name: cleanName, phone: cleanPhone }]
      });
      setNotifyRecipients(prev =>
        prev.map((item, i) =>
          i === idx
            ? {
                ...item,
                name: cleanName,
                phone: cleanPhone,
                isCaoliaoMember: true,
                wechatBindStatus: 'pushed_to_caoliao',
                selected: true
              }
            : item
        )
      );
      showTempNotice(result.message || `已将 ${cleanName} 推送至草料组织成员库`, 'pre');
    } catch (err: any) {
      showTempNotice(err?.message || '推送加入草料成员失败', 'error');
    } finally {
      setPushingRecipientIdx(null);
    }
  };

  const buildCaoliaoNotifyConfig = (): CaoliaoDispatchNotifyConfig => ({
    enabled: caoliaoNotifyEnabled,
    channels: caoliaoChannels,
    recipients: notifyRecipients.map(r => ({
      ...r,
      name: r.name.trim(),
      phone: (r.phone || '').trim()
    })),
    targetTplId: notifyModeInfo?.targetTplId
  });

  const buildOutsourcedMeta = (): OutsourcedDispatchMeta => {
    const safeCost = Number.isFinite(resolvedCostAmount) && resolvedCostAmount > 0 ? resolvedCostAmount : undefined;
    const costFields = {
      hasCost,
      estimatedCost: hasCost ? safeCost : undefined,
      costTriggerStage: hasCost ? ('dispatch' as const) : undefined,
      autoCreateProjectLedger: hasCost,
      caoliaoNotifyConfig: buildCaoliaoNotifyConfig()
    };
    if (dispatchMode !== 'vendor') {
      return {
        dispatchChannel: 'internal',
        ...costFields
      };
    }
    const matchedVendor = availableVendors.find(v => v.id === selectedVendorId);
    const requiresQuote = OUTSOURCE_SERVICE_MODE_LABELS[outsourceServiceMode].requiresQuote;
    return {
      dispatchChannel: 'outsourced',
      externalVendorId: useCustomVendor ? `CUSTOM-${Date.now().toString().slice(-6)}` : (matchedVendor?.id || selectedVendorId || 'ISO-001'),
      externalPartner: vendorName.trim(),
      externalVendorShortName: vendorShortName.trim() || vendorName.trim(),
      externalVendorType: useCustomVendor ? 'custom' : (matchedVendor?.type || 'manufacturer'),
      externalVendorContact: vendorContact.trim(),
      externalVendorPhone: vendorPhone.trim(),
      externalContractNo: vendorContractNo.trim(),
      outsourceServiceMode,
      outsourceReason: outsourceReason.trim(),
      estimatedOutsourceCost: safeCost,
      requiresVendorQuote: requiresQuote,
      syncToVendorPortal,
      ...costFields
    };
  };

  // 1. 暂存为“预派工/拟定工程师”状态，留在当前弹窗内讨论确认
  const handlePreDispatchStage = async () => {
    if (!canDispatch || !selectedEngineer || isPreSaving) return;
    if (dispatchMode === 'vendor' && !vendorName.trim()) {
      showTempNotice('请先选择或填写外协原厂/维保服务商名称', 'error');
      return;
    }
    setIsPreSaving(true);
    const nowStr = nowFormatted();
    const meta = buildOutsourcedMeta();
    const commentText =
      discussionInput.trim() ||
      (meta.dispatchChannel === 'outsourced'
        ? `拟定转【外协协同：${meta.externalPartner}】（方式：${OUTSOURCE_SERVICE_MODE_LABELS[outsourceServiceMode].shortLabel}），院内监护工程师：【${selectedEngineer.name}】，已暂存预派工，请确认方案后正式外协派发。`
        : `拟定由【${selectedEngineer.name}】(${selectedEngineer.group}) 负责此单，已暂存预派工，请相关人员在下方开展内部讨论确认。`);

    try {
      let updatedOrder: EngineeringWorkOrder | null = null;
      if (onPreDispatch) {
        const res = await onPreDispatch(localOrder.id, selectedEngineer, dispatchNotes, commentText, meta);
        if (res && typeof res === 'object' && 'id' in res) {
          updatedOrder = res as EngineeringWorkOrder;
        }
      } else {
        const resp = await fetch(`/api/work-orders/${encodeURIComponent(localOrder.id)}/pre-dispatch`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            engineerId: selectedEngineer.id,
            engineerName: selectedEngineer.name,
            engineerPhone: selectedEngineer.phone,
            preDispatcherName: currentUserName,
            authorRole: currentUserRole,
            notes: dispatchNotes,
            discussionMessage: commentText,
            ...meta,
            equipmentId: localOrder.equipmentId,
            equipmentName: localOrder.equipmentName,
            equipmentModel: localOrder.equipmentModel,
            equipmentSn: localOrder.equipmentSn,
            internalNo: localOrder.internalNo,
            category: localOrder.category,
            department: localOrder.department,
            location: localOrder.location,
            reporterName: localOrder.reporterName,
            reporterPhone: localOrder.reporterPhone,
            reportTime: localOrder.reportTime,
            priority: localOrder.priority,
            faultDescription: localOrder.faultDescription,
            biomedicalGroup: localOrder.biomedicalGroup,
            caoliaoRecordNo: localOrder.caoliaoRecordNo,
            photoUrl: localOrder.photoUrl
          })
        });
        const json = await resp.json();
        if (json.success && json.order) {
          updatedOrder = json.order;
        }
        window.dispatchEvent(new CustomEvent('work_orders_updated'));
      }

      const fallbackEntry: DispatchDiscussionNote = {
        id: `DISC-${Date.now()}`,
        authorName: currentUserName,
        authorRole: currentUserRole,
        content: commentText,
        timestamp: nowStr,
        proposedEngineerName: selectedEngineer.name,
        actionType: 'pre_dispatch'
      };

      setLocalOrder(prev =>
        updatedOrder ||
        (prev
          ? {
              ...prev,
              status: 'pre_dispatched',
              proposedEngineerId: selectedEngineer.id,
              proposedEngineerName: selectedEngineer.name,
              proposedEngineerPhone: selectedEngineer.phone,
              preDispatcherName: currentUserName,
              preDispatchTime: nowStr,
              preDispatchNotes: dispatchNotes,
              ...meta,
              internalDiscussions: [...(prev.internalDiscussions || []), fallbackEntry]
            }
          : null)
      );
      setDiscussionInput('');
      showTempNotice(
        meta.dispatchChannel === 'outsourced'
          ? `已暂存【外协预派工：${meta.externalPartner}】（院内监护：${selectedEngineer.name}），待核准后正式下发。`
          : `已暂存为【预派工/拟定工程师：${selectedEngineer.name}】，尚未正式下发，可继续内部讨论确认。`,
        'pre'
      );
    } catch (err) {
      console.error('Pre-dispatch failed:', err);
      showTempNotice('暂存预派工失败，请重试', 'error');
    } finally {
      setIsPreSaving(false);
    }
  };

  // 2. 提交内部讨论/核实确认意见
  const handlePostDiscussion = async () => {
    const content = discussionInput.trim();
    if (!content || isPostingComment) return;
    setIsPostingComment(true);
    const nowStr = nowFormatted();

    try {
      let updatedOrder: EngineeringWorkOrder | null = null;
      if (onAddDiscussion) {
        const res = await onAddDiscussion(localOrder.id, content, selectedEngineer?.name);
        if (res && typeof res === 'object' && 'id' in res) {
          updatedOrder = res as EngineeringWorkOrder;
        }
      } else {
        // 如果尚未在服务端生成工单，先自动暂存预派工再追加讨论，确保不丢记录
        if (localOrder.status === 'pending_dispatch' && selectedEngineer) {
          const preResp = await fetch(`/api/work-orders/${encodeURIComponent(localOrder.id)}/pre-dispatch`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              engineerId: selectedEngineer.id,
              engineerName: selectedEngineer.name,
              engineerPhone: selectedEngineer.phone,
              preDispatcherName: currentUserName,
              authorRole: currentUserRole,
              notes: dispatchNotes,
              discussionMessage: content,
              equipmentId: localOrder.equipmentId,
              equipmentName: localOrder.equipmentName,
              equipmentModel: localOrder.equipmentModel,
              equipmentSn: localOrder.equipmentSn,
              internalNo: localOrder.internalNo,
              category: localOrder.category,
              department: localOrder.department,
              location: localOrder.location,
              reporterName: localOrder.reporterName,
              reporterPhone: localOrder.reporterPhone,
              reportTime: localOrder.reportTime,
              priority: localOrder.priority,
              faultDescription: localOrder.faultDescription,
              biomedicalGroup: localOrder.biomedicalGroup,
              caoliaoRecordNo: localOrder.caoliaoRecordNo,
              photoUrl: localOrder.photoUrl
            })
          });
          const preJson = await preResp.json();
          if (preJson.success && preJson.order) {
            updatedOrder = preJson.order;
          }
        } else {
          const resp = await fetch(`/api/work-orders/${encodeURIComponent(localOrder.id)}/discussion`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              authorName: currentUserName,
              authorRole: currentUserRole,
              content,
              proposedEngineerName: selectedEngineer?.name
            })
          });
          const json = await resp.json();
          if (json.success && json.order) {
            updatedOrder = json.order;
          }
        }
        window.dispatchEvent(new CustomEvent('work_orders_updated'));
      }

      const fallbackEntry: DispatchDiscussionNote = {
        id: `DISC-${Date.now()}`,
        authorName: currentUserName,
        authorRole: currentUserRole,
        content,
        timestamp: nowStr,
        proposedEngineerName: selectedEngineer?.name,
        actionType: localOrder.status === 'pending_dispatch' ? 'pre_dispatch' : 'discussion'
      };

      setLocalOrder(prev =>
        updatedOrder ||
        (prev
          ? {
              ...prev,
              status: prev.status === 'pending_dispatch' ? 'pre_dispatched' : prev.status,
              proposedEngineerId: prev.proposedEngineerId || selectedEngineer?.id,
              proposedEngineerName: prev.proposedEngineerName || selectedEngineer?.name,
              proposedEngineerPhone: prev.proposedEngineerPhone || selectedEngineer?.phone,
              internalDiscussions: [...(prev.internalDiscussions || []), fallbackEntry]
            }
          : null)
      );
      setDiscussionInput('');
      showTempNotice('已记录内部讨论意见，工单保持【预派工】协同确认状态', 'comment');
    } catch (err) {
      console.error('Post discussion failed:', err);
      showTempNotice('讨论意见提交失败，请重试', 'error');
    } finally {
      setIsPostingComment(false);
    }
  };

  // 3. 内部讨论确认完成后，正式下发派工单（支持本院自修与外协原厂双通道）
  const handleFormalDispatch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedEngineer || isSubmitting) return;
    if (dispatchMode === 'vendor') {
      if (!vendorName.trim()) {
        showTempNotice('请填写或选择外协原厂/维保服务商名称', 'error');
        return;
      }
      if (!vendorPhone.trim()) {
        showTempNotice('请填写外协服务商联系电话或400售后专线，确保临床应急可触达', 'error');
        return;
      }
    }
    if (hasCost && (!Number.isFinite(resolvedCostAmount) || resolvedCostAmount <= 0)) {
      showTempNotice('已勾选「有费用产生」，请填写大于 0 的预估费用金额以便自动匹配比价/议价/招标合规流程', 'error');
      return;
    }

    setIsSubmitting(true);
    try {
      const timeStr = nowFormatted();
      const meta = buildOutsourcedMeta();
      const expectedExtId =
        meta.dispatchChannel === 'outsourced'
          ? localOrder.linkedVendorOrderId || `EXT-${localOrder.id.replace(/[^A-Za-z0-9]/g, '').slice(-10)}`
          : undefined;
      const expectedProjectId = hasCost
        ? localOrder.linkedProjectId || buildDynamicProjectIdFromWorkOrder(localOrder.id)
        : undefined;

      const res = await onConfirmDispatch(localOrder.id, selectedEngineer, dispatchNotes, meta);
      const returnedOrder = res && typeof res === 'object' && 'id' in res ? (res as EngineeringWorkOrder) : null;
      const finalExtId = returnedOrder?.linkedVendorOrderId || expectedExtId;
      const finalProjId = returnedOrder?.linkedProjectId || expectedProjectId;

      setLocalOrder(prev =>
        returnedOrder ||
        (prev
          ? {
              ...prev,
              status: 'dispatched',
              assignedEngineerId: selectedEngineer.id,
              assignedEngineerName: selectedEngineer.name,
              assignedEngineerPhone: selectedEngineer.phone,
              dispatchTime: timeStr,
              dispatchNotes,
              ...meta,
              vendorDispatchTime: meta.dispatchChannel === 'outsourced' ? timeStr : undefined,
              linkedVendorOrderId: finalExtId,
              linkedProjectId: finalProjId
            }
          : null)
      );
      setDispatchedSuccessInfo({
        engineer: selectedEngineer,
        notes: dispatchNotes,
        dispatchTime: timeStr,
        dispatchMeta: meta,
        linkedVendorOrderId: finalExtId,
        linkedProjectId: finalProjId
      });
    } catch (err) {
      console.error('Dispatch assignment error:', err);
      showTempNotice('正式派工下发失败，请检查网络后重试', 'error');
    } finally {
      setIsSubmitting(false);
    }
  };

  const isP1 = localOrder.priority === 'P1_CRITICAL';
  const isP2 = localOrder.priority === 'P2_URGENT';
  const isPreDispatched = localOrder.status === 'pre_dispatched';

  return (
    <div className="apple-modal-backdrop" onClick={onClose}>
      <div
        className="apple-modal-panel apple-modal-xl"
        onClick={e => e.stopPropagation()}
      >
        {/* Header */}
        <div className="apple-modal-header">
          <div className="flex items-center gap-3 min-w-0">
            <div
              className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 border ${
                isPreDispatched
                  ? 'bg-indigo-500/12 text-indigo-600 dark:text-indigo-400 border-indigo-500/25'
                  : isP1
                  ? 'bg-rose-500/12 text-rose-600 dark:text-rose-400 border-rose-500/25'
                  : isP2
                  ? 'bg-amber-500/12 text-amber-600 dark:text-amber-400 border-amber-500/25'
                  : 'bg-[var(--app-accent-soft)] text-[var(--app-accent)] border-[var(--app-accent-border)]'
              }`}
            >
              {isPreDispatched ? (
                <Users className="w-4.5 h-4.5" />
              ) : isP1 ? (
                <ShieldAlert className="w-4.5 h-4.5" />
              ) : (
                <UserCheck className="w-4.5 h-4.5" />
              )}
            </div>
            <div className="min-w-0 flex items-center gap-2 flex-wrap">
              <h3 className="text-[0.95rem] font-semibold text-[var(--app-text)] tracking-[-0.015em] truncate">
                {isPreDispatched ? '预派工确认' : '医工调度与派工'}
              </h3>
              <span className="text-xs font-mono text-[var(--app-text-muted)]">
                {localOrder.id}
              </span>
              {localOrder.caoliaoRecordNo && (
                <span className="text-xs font-mono text-emerald-600 dark:text-emerald-400">
                  · 草料单 {localOrder.caoliaoRecordNo}
                </span>
              )}
              <span className="text-xs text-[var(--app-text-muted)]">
                · 响应 SLA {localOrder.slaResponseLimitMinutes || 15}分钟 / 修复 {localOrder.slaRepairLimitHours || 2}h
              </span>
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

        {/* 顶部内置：5阶段工单状态流转进度条 (待分配 -> 预派工 -> 维修中 -> 待验收 -> 已完成) */}
        <div className="px-4 pt-3 pb-2 bg-white border-b border-slate-100 shrink-0">
          <WorkOrderStepBar
            status={localOrder.status}
            size="md"
            proposedEngineerName={localOrder.proposedEngineerName}
            assignedEngineerName={localOrder.assignedEngineerName}
            discussionCount={discussions.length}
          />
        </div>

        {/* 正式派工下发成功提示卡片 */}
        {dispatchedSuccessInfo ? (
          <div className="p-6 flex-1 min-h-0 flex flex-col items-center justify-start sm:justify-center text-center space-y-4 overflow-y-auto overscroll-contain animate-in fade-in zoom-in-95">
            <div className={`w-16 h-16 rounded-full flex items-center justify-center shadow-inner ${
              dispatchedSuccessInfo.dispatchMeta?.dispatchChannel === 'outsourced'
                ? 'bg-amber-100 text-amber-700'
                : 'bg-emerald-100 text-emerald-600'
            }`}>
              {dispatchedSuccessInfo.dispatchMeta?.dispatchChannel === 'outsourced' ? (
                <Building2 className="w-9 h-9" />
              ) : (
                <CheckCircle2 className="w-9 h-9" />
              )}
            </div>

            <div className="space-y-1">
              <h3 className="text-lg font-bold text-slate-900">
                {dispatchedSuccessInfo.dispatchMeta?.dispatchChannel === 'outsourced'
                  ? '外协原厂协同派工单已正式签发！'
                  : '内部确认完成，派工单已正式下发！'}
              </h3>
              <p className="text-xs text-slate-500">
                {dispatchedSuccessInfo.dispatchMeta?.dispatchChannel === 'outsourced'
                  ? `已同步生成外协协同单 ${dispatchedSuccessInfo.linkedVendorOrderId || ''}，院内监护医工将协同对接服务商进场处置与质量验收`
                  : `状态已由【预派工】正式流转至【维修中 · 已正式派工】，系统已启动现场 ${localOrder.slaResponseLimitMinutes || 15} 分钟 SLA 响应倒计时`}
              </p>
            </div>

            <div className="w-full max-w-xl bg-slate-50 border border-slate-200 rounded-lg p-4 text-left text-xs space-y-2.5">
              <div className="grid grid-cols-2 gap-2 text-slate-700">
                <div>
                  <span className="text-slate-400">工单全码：</span>
                  <strong className="font-mono text-slate-900">{localOrder.id}</strong>
                </div>
                <div>
                  <span className="text-slate-400">报修设备：</span>
                  <strong className="text-slate-900">{localOrder.equipmentName}</strong>
                </div>

                {dispatchedSuccessInfo.dispatchMeta?.dispatchChannel === 'outsourced' && (
                  <>
                    <div>
                      <span className="text-slate-400">承接外协服务商：</span>
                      <strong className="text-amber-800">{dispatchedSuccessInfo.dispatchMeta.externalPartner}</strong>
                    </div>
                    <div>
                      <span className="text-slate-400">外协协同单号：</span>
                      <strong className="font-mono text-indigo-700">
                        {dispatchedSuccessInfo.linkedVendorOrderId || '已同步台账'}
                      </strong>
                    </div>
                    <div>
                      <span className="text-slate-400">外协方式：</span>
                      <span className="font-semibold text-slate-800">
                        {OUTSOURCE_SERVICE_MODE_LABELS[dispatchedSuccessInfo.dispatchMeta.outsourceServiceMode || 'single_paid_quote'].label}
                      </span>
                    </div>
                    <div>
                      <span className="text-slate-400">服务商专线：</span>
                      <span className="font-mono">{dispatchedSuccessInfo.dispatchMeta.externalVendorPhone || '—'}</span>
                    </div>
                  </>
                )}

                <div>
                  <span className="text-slate-400">
                    {dispatchedSuccessInfo.dispatchMeta?.dispatchChannel === 'outsourced' ? '院内监护工程师：' : '正式责任工程师：'}
                  </span>
                  <strong className="text-indigo-700">{dispatchedSuccessInfo.engineer.name}</strong> ({dispatchedSuccessInfo.engineer.phone})
                </div>
                <div>
                  <span className="text-slate-400">正式下发时间：</span>
                  <span className="font-mono">{dispatchedSuccessInfo.dispatchTime}</span>
                </div>
              </div>

              {dispatchedSuccessInfo.linkedProjectId && (
                <div className="p-2.5 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-900 flex items-center justify-between gap-2 flex-wrap">
                  <div>
                    <div className="font-bold flex items-center gap-1.5">
                      <FolderKanban className="w-4 h-4 text-emerald-700" />
                      <span>已自动在《设备项目台账》生成合规立项：#{dispatchedSuccessInfo.linkedProjectId}</span>
                    </div>
                    <div className="text-[11px] text-emerald-700 mt-0.5 tabular-nums">
                      预估 ¥{(dispatchedSuccessInfo.dispatchMeta?.estimatedCost || 0).toLocaleString()} · {PROCUREMENT_MODE_META[resolveProcurementMode(true, Number(dispatchedSuccessInfo.dispatchMeta?.estimatedCost || 0))].label} · 需补办电子/纸质申请与会议纪要
                    </div>
                  </div>
                </div>
              )}

              {dispatchedSuccessInfo.dispatchMeta?.caoliaoNotifyConfig?.enabled && (() => {
                const isLiveReady =
                  notifyModeInfo?.writebackMode === 'live' &&
                  /^\d{3,20}$/.test(String(notifyModeInfo?.targetTplId || ''));
                return (
                  <div
                    className={`p-2.5 rounded-lg border space-y-1 ${
                      isLiveReady
                        ? 'bg-blue-50/90 border-blue-200 text-blue-950'
                        : 'bg-amber-50/90 border-amber-200 text-amber-950'
                    }`}
                  >
                    <div className={`font-bold flex items-center gap-1.5 text-xs ${isLiveReady ? 'text-blue-900' : 'text-amber-900'}`}>
                      <Bell className={`w-3.5 h-3.5 shrink-0 ${isLiveReady ? 'text-blue-600' : 'text-amber-600'}`} />
                      <span>
                        {isLiveReady
                          ? '已实网写回草料派工表单并发送院内提醒（微信端需已在草料表单开启消息提醒）'
                          : '已推送院内实时提醒（草料侧当前为干跑演练/未绑定派工表单，未发送到手机微信）'}
                      </span>
                    </div>
                    <div className={`text-[11px] flex flex-wrap items-center gap-x-3 gap-y-1 ${isLiveReady ? 'text-blue-800' : 'text-amber-800'}`}>
                      <span>
                        协作人员：
                        {dispatchedSuccessInfo.dispatchMeta.caoliaoNotifyConfig.recipients
                          .filter(r => r.selected && r.name)
                          .map(r => `@${r.name}(${r.roleLabel})`)
                          .join('、') || '默认承接工程师'}
                      </span>
                      <span>
                        通道：
                        {dispatchedSuccessInfo.dispatchMeta.caoliaoNotifyConfig.channels
                          .map(ch => NOTIFY_CHANNEL_META[ch]?.shortLabel || ch)
                          .join(' + ')}
                      </span>
                    </div>
                  </div>
                );
              })()}

              <div className="pt-2 border-t border-slate-200/70 text-2xs text-slate-600">
                <span className="text-slate-400 font-semibold">正式调度派工指令：</span>
                <p className="mt-0.5 text-slate-800 bg-white p-2 rounded border border-slate-200">
                  {dispatchedSuccessInfo.notes}
                </p>
              </div>
            </div>

            <div className="flex items-center flex-wrap justify-center gap-3 pt-2">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-lg text-xs font-semibold transition cursor-pointer"
              >
                留在当前界面继续监控
              </button>
              {dispatchedSuccessInfo.linkedProjectId && (
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    if (onNavigateToProjectLedger) {
                      onNavigateToProjectLedger(dispatchedSuccessInfo.linkedProjectId);
                    } else {
                      window.dispatchEvent(
                        new CustomEvent('medtech:focus-project-ledger', {
                          detail: { projectId: dispatchedSuccessInfo.linkedProjectId }
                        })
                      );
                    }
                  }}
                  className="px-5 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-xs font-bold transition flex items-center gap-1.5 cursor-pointer shadow-md active:scale-95"
                >
                  <FolderKanban className="w-3.5 h-3.5" />
                  <span>前往项目台账补办申请与会议纪要</span>
                  <ChevronRight className="w-3.5 h-3.5" />
                </button>
              )}
              {dispatchedSuccessInfo.dispatchMeta?.dispatchChannel === 'outsourced' && onNavigateToVendorCollab && (
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onNavigateToVendorCollab(dispatchedSuccessInfo.linkedVendorOrderId);
                  }}
                  className="px-5 py-2 bg-amber-600 hover:bg-amber-700 text-white rounded-lg text-xs font-bold transition flex items-center gap-1.5 cursor-pointer shadow-md active:scale-95"
                >
                  <Building2 className="w-3.5 h-3.5" />
                  <span>前往外协协同中心跟踪报价/议价</span>
                  <ChevronRight className="w-3.5 h-3.5" />
                </button>
              )}
              {onNavigateToDispatchTab && (
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onNavigateToDispatchTab(localOrder.id);
                  }}
                  className="px-5 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg text-xs font-bold transition flex items-center gap-1.5 cursor-pointer shadow-md active:scale-95"
                >
                  <Wrench className="w-3.5 h-3.5" />
                  <span>前往调度看板跟踪后续验收</span>
                  <ChevronRight className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          </div>
        ) : (
          /* 主交互区：左侧工单详情 + 内部讨论记录；右侧拟定/指派工程师 + 指令；底部操作栏固定置底 */
          <form onSubmit={handleFormalDispatch} className="flex-1 min-h-0 flex flex-col overflow-hidden">
            <div className="p-4 flex-1 min-h-0 overflow-y-auto overscroll-contain flex flex-col space-y-3">
            {/* Inline feedback banner */}
            {inlineNotice && (
              <div
                className={`px-3 py-2 rounded-lg text-xs font-semibold flex items-center justify-between border ${
                  inlineNotice.type === 'error'
                    ? 'bg-rose-50 text-rose-800 border-rose-200'
                    : 'bg-violet-50 text-violet-900 border-violet-200'
                }`}
              >
                <div className="flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 text-violet-600 shrink-0" />
                  <span>{inlineNotice.text}</span>
                </div>
                <button
                  type="button"
                  onClick={() => setInlineNotice(null)}
                  className="text-slate-400 hover:text-slate-600 cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            )}

            {/* 在保维保合同自动判保提示条（支持一键切换签约商免费到场） */}
            {coverageContracts.length > 0 && (
              <div className="px-3.5 py-2.5 rounded-lg bg-emerald-50 border border-emerald-200 text-xs text-emerald-950 flex flex-wrap items-center justify-between gap-2">
                <div className="space-y-0.5 min-w-0">
                  <div className="font-bold text-emerald-800 flex items-center gap-1.5">
                    <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                    <span>自动判保命中：该设备在有效维保合同覆盖期内，严禁重复单次付费维修</span>
                  </div>
                  <div className="text-[11px] text-emerald-800 font-mono tabular-nums">
                    合同 {coverageContracts[0].contractNo} · 签约商：{coverageContracts[0].vendorName}（{coverageContracts[0].vendorContact || '服务专线'} {coverageContracts[0].vendorPhone || ''}）· 有效至 {coverageContracts[0].endDate}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => handleApplyContractedVendor(coverageContracts[0])}
                  className="px-3 py-1.5 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg whitespace-nowrap shrink-0 cursor-pointer"
                >
                  一键切换为签约维保商免费到场
                </button>
              </div>
            )}

            {/* 顶部派工策略分流模式 */}
            <div className="flex items-center justify-between pb-2 border-b border-slate-100 flex-wrap gap-2">
              <div className="flex items-center gap-2">
                <span className="text-xs font-bold text-slate-700">派工处置策略：</span>
                <div className="flex items-center bg-slate-100 p-0.5 rounded-lg border border-slate-200 text-xs">
                  <button
                    type="button"
                    onClick={() => setDispatchMode('internal')}
                    className={`px-3 py-1 rounded-md font-bold transition flex items-center gap-1 cursor-pointer ${
                      dispatchMode === 'internal'
                        ? 'bg-indigo-600 text-white shadow-2xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    <UserCheck className="w-3.5 h-3.5" />
                    <span>本院医工自修派工</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setDispatchMode('vendor')}
                    className={`px-3 py-1 rounded-md font-bold transition flex items-center gap-1 cursor-pointer ${
                      dispatchMode === 'vendor'
                        ? 'bg-indigo-600 text-white shadow-2xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    <Building2 className="w-3.5 h-3.5" />
                    <span>外协原厂专家协同</span>
                  </button>
                </div>
              </div>

              <div className="flex items-center gap-2 text-2xs">
                {isPreDispatched ? (
                  <span className="inline-flex items-center gap-1 text-violet-800 font-bold bg-violet-50 px-2.5 py-0.5 rounded border border-violet-200">
                    <MessageSquare className="w-3 h-3 text-violet-600" />
                    预派工暂存中 · 已拟定【{localOrder.proposedEngineerName || selectedEngineer?.name}】· 待确认正式下发
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1 text-slate-600 font-medium bg-slate-50 px-2.5 py-0.5 rounded border border-slate-200">
                    <Clock className="w-3 h-3 text-indigo-600" />
                    支持先「暂存预派工」内部讨论确认后再正式下发
                  </span>
                )}
              </div>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-3.5 flex-1 min-h-0">
              {/* Left 6 cols: 工单摘要 + 内部讨论确认区 */}
              <div className="lg:col-span-6 space-y-2.5 flex flex-col min-h-0">
                <div className="bg-slate-50 border border-slate-200 rounded-lg p-3 space-y-2 text-xs">
                  <div className="flex items-center justify-between flex-wrap gap-1.5 pb-2 border-b border-slate-200/70">
                    <div className="flex items-center gap-2">
                      <span className="font-bold text-sm text-slate-800">{localOrder.equipmentName}</span>
                      {localOrder.internalNo && (
                        <span className="px-1.5 py-0.2 rounded bg-blue-100 text-blue-800 font-mono font-bold text-2xs">
                          {localOrder.internalNo}
                        </span>
                      )}
                    </div>
                    <span
                      className={`px-2 py-0.5 rounded text-2xs font-bold ${
                        isP1
                          ? 'bg-rose-100 text-rose-700 border border-rose-200'
                          : isP2
                          ? 'bg-amber-100 text-amber-700 border border-amber-200'
                          : 'bg-blue-100 text-blue-700 border border-blue-200'
                      }`}
                    >
                      {localOrder.priority === 'P1_CRITICAL'
                        ? 'P1 特急 / 15分钟响应'
                        : localOrder.priority === 'P2_URGENT'
                        ? 'P2 紧急 / 30分钟响应'
                        : localOrder.priority === 'P3_STANDARD'
                        ? 'P3 常规 / 2小时响应'
                        : 'P4 计划维保'}
                    </span>
                  </div>

                  <div className="grid grid-cols-2 gap-1.5 text-2xs text-slate-600">
                    <div>
                      <span className="text-slate-400">报修科室：</span>
                      <strong className="text-slate-800">{localOrder.department}</strong>
                    </div>
                    <div>
                      <span className="text-slate-400">设备位置：</span>
                      <span className="text-slate-700">{localOrder.location}</span>
                    </div>
                    <div>
                      <span className="text-slate-400">设备SN：</span>
                      <span className="font-mono text-slate-700">{localOrder.equipmentSn || '--'}</span>
                    </div>
                    <div>
                      <span className="text-slate-400">报修人：</span>
                      <span className="text-slate-800 font-medium">
                        {localOrder.reporterName} ({localOrder.reporterPhone})
                      </span>
                    </div>
                  </div>

                  <div className="bg-white p-2 rounded border border-slate-200 text-slate-700 text-2xs">
                    <div className="font-semibold text-slate-900 mb-0.5 flex items-center justify-between">
                      <div className="flex items-center gap-1">
                        <AlertTriangle className="w-3 h-3 text-amber-500" />
                        <span>临床报修故障现象：</span>
                      </div>
                      {localOrder.photoUrl && (
                        <a
                          href={localOrder.photoUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="text-teal-700 hover:underline flex items-center gap-0.5"
                        >
                          <span>查看现场照片</span>
                          <ExternalLink className="w-2.5 h-2.5" />
                        </a>
                      )}
                    </div>
                    <p className="text-slate-600 leading-relaxed font-medium">{localOrder.faultDescription}</p>
                  </div>
                </div>

                {/* 内部讨论与确认协作区 */}
                <div className="bg-violet-50/50 border border-violet-200 rounded-lg p-3 flex flex-col flex-1 min-h-[210px] space-y-2">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-1.5">
                      <MessageSquare className="w-4 h-4 text-violet-700" />
                      <span className="text-xs font-bold text-violet-950">内部讨论与派前确认记录</span>
                      <span className="px-1.5 py-0.2 rounded bg-violet-100 text-violet-800 font-mono font-bold text-[10px]">
                        {discussions.length} 条
                      </span>
                    </div>
                    {localOrder.proposedEngineerName && (
                      <span className="text-[11px] font-semibold text-violet-800">
                        当前拟定：{localOrder.proposedEngineerName}
                      </span>
                    )}
                  </div>

                  {/* 讨论消息列表 */}
                  <div className="flex-1 max-h-36 overflow-y-auto space-y-1.5 pr-1">
                    {discussions.length === 0 ? (
                      <div className="p-3 bg-white/80 rounded border border-dashed border-violet-200 text-2xs text-slate-500 text-center">
                        暂无内部讨论记录。可先在右侧选择拟定工程师并点击【暂存预派工】，或直接录入内部协调意见后再正式下发。
                      </div>
                    ) : (
                      discussions.map(item => (
                        <div
                          key={item.id}
                          className={`p-2 rounded border text-2xs space-y-0.5 ${
                            item.actionType === 'pre_dispatch'
                              ? 'bg-violet-100/60 border-violet-200'
                              : item.actionType === 'confirm_dispatch'
                              ? 'bg-emerald-50 border-emerald-200'
                              : 'bg-white border-slate-200'
                          }`}
                        >
                          <div className="flex items-center justify-between text-[10.5px]">
                            <div className="flex items-center gap-1.5">
                              <strong className="text-slate-900">{item.authorName}</strong>
                              {item.authorRole && (
                                <span className="text-slate-500">({item.authorRole})</span>
                              )}
                              {item.proposedEngineerName && (
                                <span className="px-1 py-0.2 rounded bg-white text-violet-700 border border-violet-200 font-semibold text-[10px]">
                                  拟定: {item.proposedEngineerName}
                                </span>
                              )}
                            </div>
                            <span className="font-mono text-slate-400">{item.timestamp}</span>
                          </div>
                          <p className="text-slate-700 leading-relaxed">{item.content}</p>
                        </div>
                      ))
                    )}
                  </div>

                  {/* 快捷讨论确认话术 */}
                  <div className="flex items-center gap-1 flex-wrap">
                    {QUICK_DISCUSSION_TEMPLATES.map((tpl, idx) => (
                      <button
                        key={idx}
                        type="button"
                        onClick={() => setDiscussionInput(tpl)}
                        className="px-1.5 py-0.5 bg-white hover:bg-violet-100 text-violet-800 border border-violet-200 rounded text-[10.5px] transition cursor-pointer"
                        title="点击填入此确认意见"
                      >
                        + {tpl.slice(0, 14)}...
                      </button>
                    ))}
                  </div>

                  {/* 输入框 + 提交讨论按钮 */}
                  <div className="flex items-center gap-1.5">
                    <input
                      type="text"
                      value={discussionInput}
                      onChange={e => setDiscussionInput(e.target.value)}
                      onKeyDown={e => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          handlePostDiscussion();
                        }
                      }}
                      placeholder="录入内部讨论意见（如备件核实、人员调配、科室时间确认）..."
                      className="flex-1 text-xs px-2.5 py-1.5 bg-white border border-violet-200 rounded-lg focus:ring-2 focus:ring-violet-500 focus:outline-hidden"
                    />
                    <button
                      type="button"
                      disabled={!discussionInput.trim() || isPostingComment}
                      onClick={handlePostDiscussion}
                      className="px-3 py-1.5 bg-violet-600 hover:bg-violet-700 disabled:opacity-50 text-white rounded-lg text-xs font-bold flex items-center gap-1 transition cursor-pointer shrink-0"
                    >
                      <Send className="w-3 h-3" />
                      <span>{isPostingComment ? '提交中' : '提交讨论'}</span>
                    </button>
                  </div>
                </div>
              </div>

              {/* Right 6 cols: 拟定/选择负责工程师 + 智能推荐 + 指令 */}
              <div className="lg:col-span-6 space-y-2.5 flex flex-col">
                {!canDispatch ? (
                  <div className="space-y-3 flex-1">
                    <div className="p-3 rounded-lg bg-slate-50 border border-slate-200 space-y-2 text-xs">
                      <div className="flex items-center justify-between">
                        <span className="font-bold text-slate-900">当前派工拟定与调度指令（只读）</span>
                        <span className="px-2 py-0.5 rounded bg-indigo-50 text-indigo-700 border border-indigo-200 font-semibold text-[11px]">
                          工程师协同讨论视角
                        </span>
                      </div>
                      <div className="grid grid-cols-2 gap-2 text-2xs bg-white p-2.5 rounded border border-slate-200">
                        <div>
                          <span className="text-slate-400">所属技术组：</span>
                          <span className="font-semibold text-slate-800">{localOrder.biomedicalGroup}</span>
                        </div>
                        <div>
                          <span className="text-slate-400">拟定/指派工程师：</span>
                          <span className="font-bold text-violet-800">
                            {localOrder.assignedEngineerName || localOrder.proposedEngineerName || '待调度员拟定'}
                          </span>
                        </div>
                      </div>
                      <div className="bg-white p-2.5 rounded border border-slate-200 text-2xs">
                        <div className="text-slate-400 mb-1 font-semibold">调度指令 / 排查备忘录：</div>
                        <p className="text-slate-700 leading-relaxed whitespace-pre-wrap">
                          {localOrder.preDispatchNotes || localOrder.dispatchNotes || dispatchNotes || '暂无调度指令'}
                        </p>
                      </div>
                    </div>
                    <div className="p-3 rounded-lg bg-amber-50 border border-amber-200 text-2xs text-amber-900 leading-relaxed">
                      <strong>权限说明：</strong>仅系统管理员或医工主管/调度员可执行【暂存预派工】与【正式派工签发】。您可在左侧【内部讨论与派前确认记录】提交技术研判意见、备件领用建议或响应时间确认。
                    </div>
                  </div>
                ) : (
                  <>
                {/* Smart Recommendation & Automatic Conflict Warning */}
                <div className="space-y-2">
                  <div className="p-2.5 rounded-lg bg-indigo-50 border border-indigo-200 text-xs flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <Sparkles className="w-4 h-4 text-indigo-600 shrink-0" />
                      <div className="min-w-0">
                        <div className="font-bold text-indigo-900 text-2xs">所属技术组：{localOrder.biomedicalGroup}</div>
                        {recommendedEngineer && (
                          <p className="text-indigo-700 text-2xs mt-0.5 truncate">
                            智能派工建议：<strong>{recommendedEngineer.name}</strong> ({recommendedEngineer.title} · 当前在办 {recommendedEngineer.currentWOCount}单)
                          </p>
                        )}
                      </div>
                    </div>
                    {recommendedEngineer && (
                      <button
                        type="button"
                        onClick={() => setSelectedEngineerId(recommendedEngineer.id)}
                        className="px-2 py-1 bg-indigo-600 hover:bg-indigo-700 text-white rounded text-2xs font-bold transition shrink-0 cursor-pointer shadow-2xs"
                      >
                        选用推荐人
                      </button>
                    )}
                  </div>

                  {dispatchMode === 'internal' && selectedEngineerConflict?.hasConflict && (
                    <div className="p-2.5 rounded-lg bg-rose-50 border border-rose-300 text-xs text-rose-700 space-y-1.5">
                      <div className="flex items-center justify-between gap-2">
                        <div className="font-bold flex items-center gap-1.5 text-rose-700">
                          <AlertTriangle className="w-3.5 h-3.5 text-rose-600 shrink-0" />
                          <span>
                            排班与工单负荷冲突预警：{selectedEngineerConflict.engineerName}（{selectedEngineerConflict.alerts.length} 项）
                          </span>
                        </div>
                        <span className="text-[10.5px] font-mono tabular-nums text-rose-600 shrink-0">
                          在办 {selectedEngineerConflict.activeWorkOrderCount} 单
                        </span>
                      </div>
                      <div className="space-y-0.5 text-[11px] leading-snug text-rose-700">
                        {selectedEngineerConflict.alerts.slice(0, 2).map(alert => (
                          <div key={alert.id}>
                            · <strong>{alert.title}</strong>：{alert.detail}
                          </div>
                        ))}
                      </div>
                      {selectedEngineerConflict.recommendedAlternatives[0] && (
                        <div className="pt-1.5 border-t border-rose-200 flex items-center justify-between gap-2 text-[11px]">
                          <span className="text-rose-800 truncate">
                            派工建议：优先改派{' '}
                            <strong>{selectedEngineerConflict.recommendedAlternatives[0].engineer.name}</strong>（
                            {selectedEngineerConflict.recommendedAlternatives[0].reason}）
                          </span>
                          <button
                            type="button"
                            onClick={() =>
                              setSelectedEngineerId(selectedEngineerConflict.recommendedAlternatives[0].engineer.id)
                            }
                            className="px-2 py-0.5 rounded bg-rose-600 hover:bg-rose-700 text-white font-bold shrink-0 cursor-pointer transition"
                          >
                            改派建议人选
                          </button>
                        </div>
                      )}
                    </div>
                  )}
                </div>

                {dispatchMode === 'internal' ? (
                  <div className="flex-1 flex flex-col min-h-0">
                    <div className="flex items-center justify-between mb-1">
                      <label className="block text-xs font-bold text-slate-700">
                        {isPreDispatched ? '核对 / 调整拟定负责工程师' : '拟定 / 选择负责工程师'}{' '}
                        <span className="text-rose-500">*</span>
                      </label>
                      <button
                        type="button"
                        onClick={() => setShowAllEngineers(!showAllEngineers)}
                        className="text-2xs text-indigo-600 hover:text-indigo-800 font-semibold cursor-pointer"
                      >
                        {showAllEngineers
                          ? `仅显示本组工程师 (${matchedGroupEngineers.length}人)`
                          : `查看全科工程师 (${engineers.length}人)`}
                      </button>
                    </div>

                    <div className="max-h-56 overflow-y-auto space-y-1.5 pr-1 scrollbar-thin scrollbar-thumb-slate-200">
                      {displayEngineers.map(eng => {
                        const isSelected = selectedEngineerId === eng.id;
                        const isProposed = localOrder.proposedEngineerId === eng.id;
                        const isRecommended = recommendedEngineer?.id === eng.id;
                        const liveDuty = getEngineerDutySnapshot(eng.id, getTodayISO(), liveDutyShifts);
                        const engConflict = evaluateSingleDatePmConflict(
                          eng.id,
                          getTodayISO(),
                          liveDutyShifts,
                          otherActiveWorkOrders,
                          engineers
                        );
                        const isResting = liveDuty ? !liveDuty.isOnDuty : eng.status === 'off_duty';
                        return (
                          <div
                            key={eng.id}
                            onClick={() => setSelectedEngineerId(eng.id)}
                            className={`p-2 rounded-lg border text-xs flex items-center justify-between transition cursor-pointer ${
                              isSelected
                                ? engConflict.hasConflict
                                  ? 'border-rose-500 bg-rose-50/70 shadow-xs ring-1 ring-rose-400'
                                  : isPreDispatched
                                  ? 'border-violet-600 bg-violet-50/70 shadow-xs ring-1 ring-violet-500'
                                  : 'border-indigo-600 bg-indigo-50/60 shadow-xs ring-1 ring-indigo-500'
                                : isResting
                                ? 'border-slate-200/80 opacity-75 hover:opacity-100 hover:bg-slate-50'
                                : 'border-slate-200 hover:border-slate-300 hover:bg-slate-50'
                            }`}
                          >
                            <div className="flex items-center gap-2 min-w-0">
                              <div
                                className={`w-7 h-7 rounded-full text-white font-bold text-xs flex items-center justify-center shrink-0 ${
                                  eng.avatarColor || 'bg-indigo-600'
                                }`}
                              >
                                {eng.name[0]}
                              </div>
                              <div className="min-w-0">
                                <div className="flex items-center gap-1.5 flex-wrap">
                                  <span className="font-bold text-slate-900 text-xs">{eng.name}</span>
                                  <span className="text-2xs text-slate-500 font-mono">({eng.employeeNo})</span>
                                  {isProposed && (
                                    <span className="text-[10px] px-1 py-0.2 rounded bg-violet-100 text-violet-800 font-bold border border-violet-200">
                                      当前拟定
                                    </span>
                                  )}
                                  {isRecommended && (
                                    <span className="text-[10px] px-1 py-0.2 rounded bg-amber-100 text-amber-800 font-bold">
                                      排班推荐
                                    </span>
                                  )}
                                  {engConflict.hasConflict && (
                                    <span className="text-[10px] text-rose-600 font-bold inline-flex items-center gap-0.5">
                                      <AlertTriangle className="w-2.5 h-2.5" />
                                      冲突预警
                                    </span>
                                  )}
                                  <span className="text-[10px] text-slate-400">· {eng.group.replace(/技术组|组/, '')}</span>
                                </div>
                                <div className="flex items-center gap-2 text-2xs text-slate-500 mt-0.5 flex-wrap">
                                  {liveDuty && (
                                    <span
                                      className={`font-semibold ${
                                        liveDuty.isOnDuty ? 'text-emerald-700' : 'text-rose-600'
                                      }`}
                                    >
                                      今日排班：{liveDuty.label}
                                      {!liveDuty.isOnDuty ? '（休班慎派）' : ''}
                                    </span>
                                  )}
                                  <span>
                                    平均到场: <strong className="font-mono">{eng.avgMttrHours}h</strong>
                                  </span>
                                  <span>
                                    满意度: <strong className="font-mono text-amber-600">{eng.avgSatisfactionScore}</strong>
                                  </span>
                                </div>
                              </div>
                            </div>

                            <div className="flex items-center gap-2 shrink-0">
                              <span
                                className={`px-1.5 py-0.2 rounded text-[10px] font-bold ${
                                  isResting
                                    ? 'bg-slate-100 text-slate-500'
                                    : eng.status === 'idle'
                                    ? 'bg-emerald-100 text-emerald-800'
                                    : 'bg-amber-100 text-amber-800'
                                }`}
                              >
                                {isResting ? '今日轮休' : eng.status === 'idle' ? '在岗空闲' : `${eng.currentWOCount}单在办`}
                              </span>
                              <input
                                type="radio"
                                name="assignedEngineer"
                                checked={isSelected}
                                onChange={() => setSelectedEngineerId(eng.id)}
                                className="w-3.5 h-3.5 text-indigo-600 focus:ring-indigo-500 cursor-pointer"
                              />
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                ) : (
                  <div className="bg-amber-50/70 border border-amber-200 rounded-lg p-3 space-y-2.5 text-xs">
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <div className="font-bold text-amber-900 flex items-center gap-1.5">
                        <Building2 className="w-4 h-4 text-amber-700" />
                        <span>外协原厂 / 第三方维保协同派工配置</span>
                      </div>
                      {recommendedVendor && (
                        <button
                          type="button"
                          onClick={() => applyVendorSelection(recommendedVendor)}
                          className="px-2 py-0.5 bg-amber-600 hover:bg-amber-700 text-white rounded text-[11px] font-bold flex items-center gap-1 cursor-pointer transition"
                        >
                          <Sparkles className="w-3 h-3" />
                          <span>智能匹配：{recommendedVendor.shortName}</span>
                        </button>
                      )}
                    </div>

                    {/* 1. 选择签约外协服务商或临时自定义 */}
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between">
                        <label className="block text-2xs font-bold text-slate-700">
                          指定外协维保机构 <span className="text-rose-500">*</span>
                        </label>
                        <button
                          type="button"
                          onClick={() => {
                            if (!useCustomVendor) {
                              setUseCustomVendor(true);
                              setSelectedVendorId('CUSTOM');
                            } else {
                              applyVendorSelection(recommendedVendor || availableVendors[0]);
                            }
                          }}
                          className="text-[11px] font-semibold text-amber-800 hover:underline cursor-pointer"
                        >
                          {useCustomVendor ? '返回签约服务商名录选择' : '+ 临时录入非名录厂商'}
                        </button>
                      </div>

                      {!useCustomVendor ? (
                        <select
                          value={selectedVendorId}
                          onChange={(e) => {
                            const found = availableVendors.find(v => v.id === e.target.value);
                            applyVendorSelection(found);
                          }}
                          className="w-full text-xs p-2 bg-white border border-amber-300 rounded-lg font-semibold text-slate-800 focus:ring-2 focus:ring-amber-500 focus:outline-hidden"
                        >
                          {availableVendors.map(v => (
                            <option key={v.id} value={v.id}>
                              [{v.typeLabel}] {v.name} ({v.contractNo})
                            </option>
                          ))}
                        </select>
                      ) : (
                        <input
                          type="text"
                          value={vendorName}
                          onChange={e => {
                            setVendorName(e.target.value);
                            setVendorShortName(e.target.value);
                          }}
                          placeholder="请输入原厂或第三方维修机构完整名称"
                          className="w-full text-xs p-2 bg-white border border-amber-300 rounded-lg focus:ring-2 focus:ring-amber-500 focus:outline-hidden"
                        />
                      )}

                      {/* 联系人 / 电话 / 合同号 */}
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                        <div>
                          <label className="block text-[11px] text-slate-500 mb-0.5">外协技术联系人</label>
                          <input
                            type="text"
                            value={vendorContact}
                            onChange={e => setVendorContact(e.target.value)}
                            placeholder="如：张伟/区域主管"
                            className="w-full text-xs p-1.5 bg-white border border-slate-200 rounded-md"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] text-slate-500 mb-0.5">
                            售后专线/手机 <span className="text-rose-500">*</span>
                          </label>
                          <input
                            type="text"
                            value={vendorPhone}
                            onChange={e => setVendorPhone(e.target.value)}
                            placeholder="400热线或工程师手机"
                            className="w-full text-xs p-1.5 bg-white border border-slate-200 rounded-md font-mono"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] text-slate-500 mb-0.5">框架合同/维保单号</label>
                          <input
                            type="text"
                            value={vendorContractNo}
                            onChange={e => setVendorContractNo(e.target.value)}
                            placeholder="如：MR-HOSP-2026"
                            className="w-full text-xs p-1.5 bg-white border border-slate-200 rounded-md font-mono"
                          />
                        </div>
                      </div>
                    </div>

                    {/* 2. 外协结算/服务方式（决定是否走报价与多科室议价流转） */}
                    <div className="space-y-1">
                      <label className="block text-2xs font-bold text-slate-700">外协维保模式与结算路径</label>
                      <div className="grid grid-cols-2 gap-1.5">
                        {(Object.keys(OUTSOURCE_SERVICE_MODE_LABELS) as OutsourceServiceMode[]).map(modeKey => {
                          const info = OUTSOURCE_SERVICE_MODE_LABELS[modeKey];
                          const active = outsourceServiceMode === modeKey;
                          return (
                        <button
                          key={modeKey}
                          type="button"
                          onClick={() => {
                            setOutsourceServiceMode(modeKey);
                            setHasCost(OUTSOURCE_SERVICE_MODE_LABELS[modeKey].requiresQuote);
                          }}
                          className={`p-2 rounded-lg border text-left transition cursor-pointer ${
                            active
                              ? 'bg-amber-600 text-white border-amber-700 shadow-xs'
                              : 'bg-white text-slate-700 border-slate-200 hover:border-amber-300'
                          }`}
                        >
                          <div className="text-[11px] font-bold flex items-center justify-between gap-1">
                            <span className="truncate">{info.shortLabel}</span>
                            <span className={`text-[10px] px-1 rounded ${active ? 'bg-white/20 text-white' : 'bg-slate-100 text-slate-500'}`}>
                              {info.requiresQuote ? '需报价议价' : '直接进场'}
                            </span>
                          </div>
                          <div className={`text-[10px] mt-0.5 line-clamp-1 ${active ? 'text-amber-100' : 'text-slate-500'}`}>
                            {info.label}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* 3. 转外协原因 & 预估预算 & 院内监护医工 */}
                <div className="grid grid-cols-1 sm:grid-cols-12 gap-2">
                  <div className="sm:col-span-8">
                    <div className="flex items-center justify-between mb-0.5">
                      <label className="text-[11px] font-semibold text-slate-700">转外协原因说明</label>
                      <select
                        value=""
                        onChange={e => {
                          if (e.target.value) setOutsourceReason(e.target.value);
                        }}
                        className="text-[10px] bg-white border border-slate-200 rounded px-1 py-0.5 text-slate-600"
                      >
                        <option value="">常用原因快选...</option>
                        {OUTSOURCE_REASON_PRESETS.map((r, i) => (
                          <option key={i} value={r}>{r.slice(0, 18)}...</option>
                        ))}
                      </select>
                    </div>
                    <input
                      type="text"
                      value={outsourceReason}
                      onChange={e => setOutsourceReason(e.target.value)}
                      placeholder="说明为何转外协（如原厂授权软件锁/全保协议涵盖等）"
                      className="w-full text-xs p-1.5 bg-white border border-slate-200 rounded-md"
                    />
                  </div>
                  <div className="sm:col-span-4">
                    <label className="block text-[11px] font-semibold text-slate-700 mb-0.5">
                      {OUTSOURCE_SERVICE_MODE_LABELS[outsourceServiceMode].requiresQuote ? '预估预算 (元)' : '合同覆盖 (¥0)'}
                    </label>
                    <input
                      type="number"
                      min={0}
                      disabled={!OUTSOURCE_SERVICE_MODE_LABELS[outsourceServiceMode].requiresQuote}
                      value={OUTSOURCE_SERVICE_MODE_LABELS[outsourceServiceMode].requiresQuote ? estimatedOutsourceCost : '0'}
                      onChange={e => {
                        setEstimatedOutsourceCost(e.target.value);
                        setEstimatedCostInput(e.target.value);
                        if (Number(e.target.value || 0) > 0) setHasCost(true);
                      }}
                      placeholder="如 15000"
                      className="w-full text-xs p-1.5 bg-white border border-slate-200 rounded-md font-mono tabular-nums disabled:bg-slate-100"
                    />
                  </div>
                </div>

                {/* 4. 院内监护/陪同对接工程师 + 同步外协门户开关 */}
                <div className="pt-1.5 border-t border-amber-200/80 grid grid-cols-1 sm:grid-cols-12 gap-2 items-center">
                  <div className="sm:col-span-7">
                    <label className="block text-[11px] font-bold text-slate-700 mb-0.5">
                      院内监护对接工程师（负责机房准入与质控复核）
                    </label>
                    <select
                      value={selectedEngineerId}
                      onChange={e => setSelectedEngineerId(e.target.value)}
                      className="w-full text-xs p-1.5 bg-white border border-slate-200 rounded-md font-semibold text-slate-800"
                    >
                      {engineers.map(eng => (
                        <option key={eng.id} value={eng.id}>
                          {eng.name} ({eng.group.replace(/技术组|组/, '')} · {eng.phone})
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="sm:col-span-5 pt-3 sm:pt-4">
                    <label className="flex items-center gap-1.5 cursor-pointer text-[11px] font-semibold text-amber-900 bg-white px-2 py-1.5 rounded-md border border-amber-200">
                      <input
                        type="checkbox"
                        checked={syncToVendorPortal}
                        onChange={e => setSyncToVendorPortal(e.target.checked)}
                        className="w-3.5 h-3.5 rounded text-amber-600 focus:ring-amber-500"
                      />
                      <span>自动推送至【外协协同中心】</span>
                    </label>
                  </div>
                </div>
              </div>
            )}

            {/* 费用产生判定与设备项目台账合规联动 */}
            <div className="border border-slate-200 rounded-lg p-3 bg-slate-50/70 space-y-2.5 text-xs">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <div className="font-bold text-slate-800 flex items-center gap-1.5">
                  <Scale className="w-4 h-4 text-slate-700" />
                  <span>是否有费用产生 · 审计合规与自动立项判定</span>
                </div>
                <div className="flex items-center p-0.5 bg-slate-200/70 rounded-lg">
                  <button
                    type="button"
                    onClick={() => setHasCost(false)}
                    className={`px-2.5 py-1 rounded-md text-[11px] font-semibold transition cursor-pointer whitespace-nowrap shrink-0 ${
                      !hasCost ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    无费用产生（纯人工/保内）
                  </button>
                  <button
                    type="button"
                    onClick={() => setHasCost(true)}
                    className={`px-2.5 py-1 rounded-md text-[11px] font-semibold transition cursor-pointer whitespace-nowrap shrink-0 ${
                      hasCost ? 'bg-blue-600 text-white shadow-2xs' : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    有费用产生（自动立项台账）
                  </button>
                </div>
              </div>

              {hasCost ? (
                <div className="space-y-2 pt-1 border-t border-slate-200">
                  <div className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-end">
                    <div className="sm:col-span-5">
                      <label className="block text-[11px] font-semibold text-slate-700 mb-0.5">
                        预估支出金额（元） <span className="text-rose-600">*</span>
                      </label>
                      <input
                        type="number"
                        min={1}
                        value={dispatchMode === 'vendor' ? (estimatedOutsourceCost || estimatedCostInput) : estimatedCostInput}
                        onChange={e => {
                          setEstimatedCostInput(e.target.value);
                          if (dispatchMode === 'vendor') setEstimatedOutsourceCost(e.target.value);
                        }}
                        placeholder="输入预估总额，自动匹配比价/议价/招标"
                        className="w-full text-xs p-1.5 bg-white border border-slate-300 rounded-md font-mono tabular-nums font-semibold text-slate-900"
                      />
                    </div>
                    <div className="sm:col-span-7 flex flex-wrap gap-1.5">
                      {[
                        { label: '¥2,500 (5千内比价)', val: '2500' },
                        { label: '¥15,000 (5千-5万议价)', val: '15000' },
                        { label: '¥68,000 (5万以上招标)', val: '68000' }
                      ].map(p => (
                        <button
                          key={p.val}
                          type="button"
                          onClick={() => {
                            setEstimatedCostInput(p.val);
                            if (dispatchMode === 'vendor') setEstimatedOutsourceCost(p.val);
                          }}
                          className="px-2 py-1 text-[11px] bg-white border border-slate-200 hover:border-blue-400 text-slate-700 rounded-md font-mono tabular-nums cursor-pointer whitespace-nowrap"
                        >
                          {p.label}
                        </button>
                      ))}
                    </div>
                  </div>
                  <div className="p-2 rounded-md bg-white border border-slate-200 flex items-start gap-2 text-[11px] text-slate-700">
                    <ShieldCheck className="w-4 h-4 text-blue-600 shrink-0 mt-0.5" />
                    <div className="space-y-0.5">
                      <div className="font-bold text-slate-900">
                        合规阶梯判定：{PROCUREMENT_MODE_META[effectiveComplianceMode].label}
                      </div>
                      <div className="text-slate-600">
                        派工后将在《设备项目台账》自动生成关联项目，必须完成「电子审批或纸质申请扫描件 + {PROCUREMENT_MODE_META[effectiveComplianceMode].shortLabel} + 会议纪要」三项审计校验，否则禁止预批与归档。
                      </div>
                    </div>
                  </div>
                </div>
              ) : (
                <div className="text-[11px] text-slate-500">
                  当前标记为「无费用产生」（若现场排查后领用有价备件或转付费外协，系统仍将自动建项至设备项目台账并触发补办流程）。
                </div>
              )}
            </div>

            {/* Caoliao WeChat 3-Party Notification Callback Panel */}
            <div className="rounded-lg border border-blue-200/90 bg-blue-50/40 p-2.5 space-y-2">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <label className="flex items-center gap-2 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={caoliaoNotifyEnabled}
                    onChange={e => setCaoliaoNotifyEnabled(e.target.checked)}
                    className="w-3.5 h-3.5 accent-blue-600 rounded cursor-pointer"
                  />
                  <span className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
                    <Bell className="w-3.5 h-3.5 text-blue-600" />
                    派工同步回传草料微信消息（工程师 / 科室主任 / 报修人）
                  </span>
                </label>
                <div className="flex items-center gap-1.5">
                  {isResolvingRecipients && (
                    <span className="inline-flex items-center gap-1 text-[11px] text-slate-500">
                      <RefreshCw className="w-3 h-3 animate-spin" />
                      匹配成员中
                    </span>
                  )}
                  {notifyModeInfo && (
                    <span
                      className={`text-[11px] font-medium px-1.5 py-0.5 rounded border ${
                        notifyModeInfo.writebackMode === 'live'
                          ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                          : 'bg-amber-50 text-amber-700 border-amber-200'
                      }`}
                    >
                      {notifyModeInfo.writebackMode === 'live'
                        ? `实网写回 · ${notifyModeInfo.targetFormName}`
                        : `干跑演练 · ${notifyModeInfo.targetFormName}`}
                    </span>
                  )}
                </div>
              </div>

              {caoliaoNotifyEnabled && (
                <>
                  {notifyModeInfo &&
                    (notifyModeInfo.writebackMode !== 'live' ||
                      !/^\d{3,20}$/.test(String(notifyModeInfo.targetTplId || ''))) && (
                      <div className="p-2 rounded-md bg-amber-50 border border-amber-200 text-[11px] text-amber-900 flex items-center justify-between gap-2 flex-wrap">
                        <div className="flex items-start gap-1.5 min-w-0 flex-1">
                          <AlertTriangle className="w-3.5 h-3.5 text-amber-600 shrink-0 mt-0.5" />
                          <span>
                            当前处于<strong>{notifyModeInfo.writebackMode === 'live' ? '未绑定派工表单' : '干跑演练模式'}</strong>，仅推送院内消息，不会真正发往草料手机微信。
                          </span>
                        </div>
                        <button
                          type="button"
                          disabled={isBootstrappingForm}
                          onClick={async () => {
                            setIsBootstrappingForm(true);
                            try {
                              const res = await bootstrapCaoliaoDispatchForm();
                              setNotifyModeInfo({
                                targetTplId: res.data.formId,
                                targetFormName: res.data.formName,
                                writebackMode: 'live',
                                apiKeyConfigured: true
                              });
                              showTempNotice(res.message, 'pre');
                            } catch (err: any) {
                              showTempNotice(err?.message || '初始化草料派工表单失败', 'error');
                            } finally {
                              setIsBootstrappingForm(false);
                            }
                          }}
                          className="px-2 py-1 bg-amber-600 hover:bg-amber-700 disabled:opacity-50 text-white rounded font-semibold cursor-pointer whitespace-nowrap shrink-0"
                        >
                          {isBootstrappingForm ? '正在草料建表...' : '一键创建派工表单并开启实网写回'}
                        </button>
                      </div>
                    )}

                  {/* 3 Caoliao Message Channels */}
                  <div className="flex items-center flex-wrap gap-1.5 pt-0.5">
                    <span className="text-[11px] text-slate-500 font-medium mr-0.5">触发草料消息机制：</span>
                    {(['form_notify', 'approval_request', 'at_collab'] as CaoliaoNotificationChannel[]).map(ch => {
                      const active = caoliaoChannels.includes(ch);
                      const meta = NOTIFY_CHANNEL_META[ch];
                      return (
                        <button
                          key={ch}
                          type="button"
                          onClick={() => toggleCaoliaoChannel(ch)}
                          title={meta.description}
                          className={`px-2 py-0.5 text-[11px] font-semibold rounded border transition cursor-pointer flex items-center gap-1 ${
                            active
                              ? 'bg-blue-600 text-white border-blue-600'
                              : 'bg-white text-slate-600 border-slate-200 hover:border-blue-300'
                          }`}
                        >
                          {active && <Check className="w-3 h-3" />}
                          <span>{meta.label}</span>
                        </button>
                      );
                    })}
                  </div>

                  {/* 3-Party Recipient Matrix */}
                  <div className="space-y-1.5">
                    {notifyRecipients.map((r, idx) => {
                      const bindMeta =
                        WECHAT_BIND_STATUS_META[r.wechatBindStatus || 'pending_push'] ||
                        WECHAT_BIND_STATUS_META.pending_push;
                      const canQuickPush =
                        !r.isCaoliaoMember &&
                        r.name.trim().length > 0 &&
                        /^1[3-9]\d{9}$/.test((r.phone || '').replace(/\D/g, ''));
                      return (
                        <div
                          key={`${r.role}-${idx}`}
                          className="grid grid-cols-12 items-center gap-1.5 bg-white px-2 py-1.5 rounded-md border border-slate-200/90 text-[11px]"
                        >
                          <label className="col-span-3 flex items-center gap-1.5 font-semibold text-slate-700 cursor-pointer truncate">
                            <input
                              type="checkbox"
                              checked={r.selected}
                              onChange={e => updateRecipientField(idx, { selected: e.target.checked })}
                              className="w-3.5 h-3.5 accent-blue-600 rounded cursor-pointer shrink-0"
                            />
                            <span className="truncate">{r.roleLabel}</span>
                          </label>
                          <input
                            type="text"
                            value={r.name}
                            onChange={e =>
                              updateRecipientField(idx, {
                                name: e.target.value,
                                selected: e.target.value.trim().length > 0 ? true : r.selected
                              })
                            }
                            placeholder={r.role === 'dept_director' ? '填科室主任姓名' : '人员姓名'}
                            className="col-span-2 px-1.5 py-0.5 bg-slate-50 border border-slate-200 rounded text-[11px] text-slate-800 focus:outline-hidden focus:border-blue-400"
                          />
                          <input
                            type="text"
                            value={r.phone || ''}
                            onChange={e => updateRecipientField(idx, { phone: e.target.value })}
                            placeholder="11位手机号"
                            className="col-span-3 px-1.5 py-0.5 bg-slate-50 border border-slate-200 rounded font-mono text-[11px] text-slate-700 focus:outline-hidden focus:border-blue-400"
                          />
                          <div className="col-span-4 flex items-center justify-end gap-1.5 min-w-0">
                            <span
                              className={`inline-flex items-center gap-1 truncate ${bindMeta.textClass}`}
                              title={bindMeta.hint}
                            >
                              <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${bindMeta.dotClass}`} />
                              <span className="truncate">{bindMeta.label}</span>
                            </span>
                            {canQuickPush && (
                              <button
                                type="button"
                                disabled={pushingRecipientIdx === idx}
                                onClick={() => handleQuickPushRecipientToCaoliao(idx)}
                                className="px-1.5 py-0.5 bg-blue-50 hover:bg-blue-100 text-blue-700 border border-blue-200 rounded font-semibold inline-flex items-center gap-0.5 shrink-0 cursor-pointer disabled:opacity-50"
                                title="一键调用草料开放接口将该人员加入组织成员库，使其可接收微信公众号推送"
                              >
                                <UploadCloud className="w-3 h-3" />
                                <span>{pushingRecipientIdx === idx ? '推送中' : '推入草料'}</span>
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  <p className="text-[11px] text-slate-500 leading-relaxed">
                    派工提交后将写入草料表单记录并自动附带
                    <span className="font-mono text-blue-700 mx-1">
                      {notifyRecipients
                        .filter(r => r.selected && r.name.trim())
                        .map(r => `@${r.name.trim()}`)
                        .join(' ') || '@承接工程师'}
                    </span>
                    协作标记，同步触发草料微信公众号通知及院内实时提醒；可在「草料深度集成 → 成员管理与微信互动」维护成员分组与补发回执。
                  </p>
                </>
              )}
            </div>

            {/* Dispatch Notes */}
                <div>
                  <label className="block text-2xs font-bold text-slate-700 mb-0.5">
                    {dispatchMode === 'vendor' ? '外协协同指令 / 院内陪同与安全交底要求' : '调度派工指令 / 现场排查备忘录'}
                  </label>
                  <textarea
                    value={dispatchNotes}
                    onChange={e => setDispatchNotes(e.target.value)}
                    rows={3}
                    className="w-full text-xs p-2 bg-slate-50/60 border border-slate-200 rounded-lg focus:ring-2 focus:ring-indigo-500 focus:outline-hidden"
                    placeholder={
                      dispatchMode === 'vendor'
                        ? '输入给外协服务商及院内监护工程师的协同指令，如：需先于医工科备案进场证、更换旧件须交回、完工需测漏电流...'
                        : '输入给工程师的调度指令，如携带备用音频线、万用表、优先保障门诊...'
                    }
                  />
                </div>
                  </>
                )}
              </div>
            </div>
            </div>

            {/* Footer Actions: 固定底栏，明确区分【暂存预派工】与【确认正式下发派工】 */}
            <div className="apple-modal-footer flex-wrap gap-2">
              <div className="text-2xs text-slate-500 flex items-center gap-1.5 min-w-0">
                <Clock className="w-3.5 h-3.5 text-indigo-600 shrink-0" />
                <span>
                  {!canDispatch
                    ? '当前处于技术讨论只读视角，正式派工需由医工主管/调度员确认签发'
                    : dispatchMode === 'vendor'
                    ? '外协派工将联动【外协协同中心】与供应商门户，并由院内监护医工负责质控闭环'
                    : isPreDispatched
                    ? '当前处于预派工暂存态，尚未启动SLA计时；内部确认无误后可点击右侧正式下发'
                    : '建议先「暂存预派工」并在左侧完成内部讨论核实，再正式下发启动SLA计时'}
                </span>
              </div>
              <div className="flex items-center flex-wrap gap-2">
                <button
                  type="button"
                  onClick={onClose}
                  className="px-3 py-1.5 text-xs font-semibold text-slate-600 hover:bg-slate-100 rounded-lg transition cursor-pointer"
                >
                  关闭
                </button>

                {canDispatch && (
                  <>
                    <button
                      type="button"
                      disabled={!selectedEngineer || isPreSaving}
                      onClick={handlePreDispatchStage}
                      className="px-3.5 py-1.5 bg-violet-50 hover:bg-violet-100 text-violet-800 border border-violet-300 text-xs font-bold rounded-lg transition flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                      title="将拟定方案暂存为预派工状态，留在系统内供团队讨论确认，暂不触发正式派工"
                    >
                      <Save className="w-3.5 h-3.5 text-violet-700" />
                      <span>
                        {isPreSaving
                          ? '正在暂存...'
                          : dispatchMode === 'vendor'
                          ? '暂存外协预审方案'
                          : isPreDispatched
                          ? '更新拟定工程师 / 暂存'
                          : '暂存预派工 (拟定工程师)'}
                      </span>
                    </button>

                    <button
                      type="submit"
                      disabled={!selectedEngineer || isSubmitting || (dispatchMode === 'vendor' && (!vendorName.trim() || !vendorPhone.trim()))}
                      className={`px-4 py-1.5 text-white text-xs font-bold rounded-lg shadow-xs transition flex items-center gap-1.5 cursor-pointer disabled:opacity-50 active:scale-95 ${
                        dispatchMode === 'vendor'
                          ? 'bg-amber-600 hover:bg-amber-700'
                          : 'bg-indigo-600 hover:bg-indigo-700'
                      }`}
                    >
                      <Check className="w-3.5 h-3.5" />
                      <span>
                        {isSubmitting
                          ? '正在正式下发...'
                          : dispatchMode === 'vendor'
                          ? '确认外协派工 · 同步协同单'
                          : isPreDispatched
                          ? '确认无误 · 正式下发派工'
                          : '直接正式派工并启动SLA'}
                      </span>
                    </button>
                  </>
                )}
              </div>
            </div>
          </form>
        )}
      </div>
    </div>
  );
};
