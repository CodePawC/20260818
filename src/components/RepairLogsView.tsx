import React, { useState, useMemo, useEffect } from 'react';
import { MedicalEquipment, RepairRecord, AuthUser, DepartmentMaster } from '../types';
import { DepartmentIndexedSelect } from './common/DepartmentIndexedSelect';
import { 
  History, 
  Search, 
  Wrench, 
  CheckCircle2, 
  Stethoscope, 
  FileCheck, 
  Sparkles, 
  Plus, 
  Filter, 
  AlertCircle,
  Clock,
  RotateCcw,
  Building2,
  DollarSign,
  Landmark,
  ArrowUpRight,
  Zap,
  Check,
  Award,
  Layers,
  FileSignature,
  PackageCheck,
  X,
  ExternalLink,
  ShieldCheck,
  ChevronRight,
  UserCheck,
  Phone,
  FileText,
  QrCode,
  Eye,
  BookOpen,
  MessageSquare,
  ChevronDown,
  ChevronUp,
  Calendar,
  LayoutList
} from 'lucide-react';
import { CaoliaoRepairIntegrationOverview } from './CaoliaoRepairIntegrationOverview';
import { ActiveTab } from '../types';
import {
  isHeadNurse,
  isClinicalStaff,
  isDepartmentRestricted,
  getUserDepartment,
  canAccessTab,
  canDispatchWorkOrder,
  canParticipateDispatchDiscussion
} from '../utils/authUtils';
import { ApprovalApplication } from '../types/approvalTypes';
import { Pagination } from './Pagination';
import { MonthlyFinanceReportModal } from './MonthlyFinanceReportModal';
import { getMonthlyFrameworkBatches, saveMonthlyFrameworkBatches } from '../utils/monthlyFrameworkData';
import { MonthlyFrameworkBatch, MonthlyFrameworkItem, VendorCollaborationOrder } from '../types/vendorCollaborationTypes';
import { ClinicalItemSignModal, FlattenedFrameworkItem } from './monthly/ClinicalItemSignModal';
import { DEFAULT_DEPARTMENTS, resolveMasterDepartment, matchesDepartment } from '../utils/masterData';
import { RepairTrackingTimeline } from './RepairTrackingTimeline';
import { getVendorCollaborationOrders, saveVendorCollaborationOrders } from '../utils/vendorCollaborationData';
import { VendorCollaborationRepairTracker } from './VendorCollaborationRepairTracker';
import { RepairReportDetailModal, RepairReportDetailData } from './RepairReportDetailModal';
import { standardizeRepairRecordCode, StandardWorkOrderInfo } from '../utils/workOrderCodeGenerator';
import { EngineeringWorkOrder, BiomedicalEngineerProfile, OutsourcedDispatchMeta } from '../types/dispatchTypes';
import { DispatchAssignModal } from './DispatchAssignModal';
import { getWorkOrderFlowStage } from './WorkOrderStepBar';
import { DEFAULT_BIOMEDICAL_ENGINEERS, parseWorkOrderComparableTime, sortWorkOrdersNewestFirst, buildVendorOrderFromWorkOrder, upsertVendorCollaborationOrder } from '../utils/dispatchData';

export interface UnifiedRepairLog {
  id: string; // 规范全码工单号，例如 WO-REP-2026-0546
  originalRawId?: string; // 原始系统流水号或旧版编号（便于历史审计追溯）
  standardWorkOrderCode: string; // 标准规范全码
  recordNo?: string; // 草料单号 (如 L12252)
  caoliaoRecordNo?: string;
  followupRecordNos?: string[];
  downtimeHours?: number;
  workOrderId?: string;
  faultTimestamp?: string; // 精确报修时间戳用于毫秒级倒序排序
  reporterName?: string;
  reporterPhone?: string;
  photoUrl?: string;
  source?: string;
  category: 'standard' | 'framework_sporadic'; // standard = 设备台账故障报修, framework_sporadic = 零修工单 (月度框架零星维保)
  equipmentId?: string;
  codeId?: string;
  equipmentName: string;
  equipmentSn: string;
  equipmentModel?: string;
  department: string;
  repairType: string;
  faultDate: string;
  faultDescription: string;
  technician: string;
  cost: number;
  partsReplaced?: string;
  resolution?: string;
  status: '处理中' | '已完成' | '待配件';
  completionDate?: string;
  equipmentOriginal?: MedicalEquipment;
  // 零修工单专属字段
  frameworkItem?: MonthlyFrameworkItem;
  frameworkBatch?: MonthlyFrameworkBatch;
  clinicalSignee?: string;
  clinicalReceiveStatus?: 'SIGNED' | 'RECEIVED' | 'PENDING';
  clinicalSignatureCertId?: string;
  clinicalSignatureTime?: string;
  oldPartsReturned?: boolean;
  auditTag?: string;
}

interface RepairLogsViewProps {
  equipmentList: MedicalEquipment[];
  currentUser?: AuthUser;
  onOpenRepairModal: () => void;
  onOpenAiDiagnose?: (device: MedicalEquipment) => void;
  onViewPartner?: (partnerName: string) => void;
  onNavigateToApprovals?: (data: Partial<ApprovalApplication>) => void;
  onOpenStatusChange?: (device: MedicalEquipment) => void;
  onViewEquipmentDetails?: (item: any, initialTab?: string) => void;
  onNavigateToTab?: (tab: ActiveTab) => void;
  onOpenRegulation?: (regulationId: string) => void;
  onDirectDispatch?: (order: EngineeringWorkOrder | any) => void;
}

export const RepairLogsView: React.FC<RepairLogsViewProps> = ({
  equipmentList,
  currentUser,
  onOpenRepairModal,
  onOpenAiDiagnose,
  onViewPartner,
  onNavigateToApprovals,
  onOpenStatusChange,
  onViewEquipmentDetails,
  onNavigateToTab,
  onOpenRegulation,
  onDirectDispatch
}) => {
  const [showCaoliaoOverview, setShowCaoliaoOverview] = useState<boolean>(false);
  const [directAssignOrder, setDirectAssignOrder] = useState<EngineeringWorkOrder | null>(null);
  const allowDispatch = canDispatchWorkOrder(currentUser);
  const allowDiscuss = canParticipateDispatchDiscussion(currentUser);
  const canViewDispatchTab = canAccessTab(currentUser, 'dispatch');
  const [searchKey, setSearchKey] = useState('');
  const [selectedStatus, setSelectedStatus] = useState<'ALL' | '处理中' | '待配件' | '已完成' | 'PENDING_SIGN'>('ALL');
  const [selectedCategory, setSelectedCategory] = useState<'ALL' | 'framework_sporadic' | 'standard'>('ALL');
  const [selectedType, setSelectedType] = useState<string>('ALL');
  const [selectedDept, setSelectedDept] = useState<string>('ALL');
  const [overThresholdOnly, setOverThresholdOnly] = useState<boolean>(false);
  const [datePreset, setDatePreset] = useState<'ALL' | 'TODAY' | '7D' | 'MONTH' | 'QUARTER' | 'YEAR' | 'CUSTOM'>('ALL');
  const [dateFrom, setDateFrom] = useState<string>('');
  const [dateTo, setDateTo] = useState<string>('');
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [isFinanceModalOpen, setIsFinanceModalOpen] = useState(false);

  const normalizeYmdDate = (raw?: string): string => {
    if (!raw) return '';
    const m = String(raw).trim().match(/(\d{4})[-/.年](\d{1,2})[-/.月](\d{1,2})/);
    if (!m) return '';
    return `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`;
  };

  const applyDatePreset = (preset: 'ALL' | 'TODAY' | '7D' | 'MONTH' | 'QUARTER' | 'YEAR') => {
    setDatePreset(preset);
    if (preset === 'ALL') {
      setDateFrom('');
      setDateTo('');
      return;
    }
    const now = new Date();
    const fmt = (d: Date) =>
      `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    const todayStr = fmt(now);
    if (preset === 'TODAY') {
      setDateFrom(todayStr);
      setDateTo(todayStr);
    } else if (preset === '7D') {
      const start = new Date(now);
      start.setDate(now.getDate() - 6);
      setDateFrom(fmt(start));
      setDateTo(todayStr);
    } else if (preset === 'MONTH') {
      setDateFrom(`${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-01`);
      setDateTo(todayStr);
    } else if (preset === 'QUARTER') {
      const qStartMonth = Math.floor(now.getMonth() / 3) * 3 + 1;
      setDateFrom(`${now.getFullYear()}-${String(qStartMonth).padStart(2, '0')}-01`);
      setDateTo(todayStr);
    } else if (preset === 'YEAR') {
      setDateFrom(`${now.getFullYear()}-01-01`);
      setDateTo(todayStr);
    }
  };

  // 零修验签凭单模态框
  const [selectedSignItem, setSelectedSignItem] = useState<FlattenedFrameworkItem | null>(null);

  // 科室报修跟踪详情模态框
  const [selectedTrackingRecord, setSelectedTrackingRecord] = useState<UnifiedRepairLog | null>(null);
  const [showFullVendorCollabModal, setShowFullVendorCollabModal] = useState<boolean>(false);

  // 现场报修单据完整详情模态框
  const [selectedRepairDetail, setSelectedRepairDetail] = useState<RepairReportDetailData | null>(null);
  const [isDispatchBannerCollapsed, setIsDispatchBannerCollapsed] = useState<boolean>(false);
  const [selectedBannerRecordId, setSelectedBannerRecordId] = useState<string | null>(null);

  // 加载月度零修框架结算批次数据
  const [frameworkBatches, setFrameworkBatches] = useState<MonthlyFrameworkBatch[]>(() => {
    try {
      return getMonthlyFrameworkBatches();
    } catch (e) {
      console.warn('Failed to load monthly framework batches:', e);
      return [];
    }
  });

  // 现场派工实时单据池（统一由后端 /api/work-orders 主数据源供给，按最新时间倒序）
  const [liveWorkOrders, setLiveWorkOrders] = useState<EngineeringWorkOrder[]>([]);

  useEffect(() => {
    let isMounted = true;
    const fetchLiveOrders = async () => {
      try {
        const res = await fetch('/api/work-orders');
        const json = await res.json();
        if (json.success && Array.isArray(json.data) && isMounted) {
          setLiveWorkOrders(sortWorkOrdersNewestFirst(json.data));
        }
      } catch (err) {
        console.warn('Failed to fetch live work orders in RepairLogsView:', err);
      }
    };
    fetchLiveOrders();
    const timer = setInterval(fetchLiveOrders, 8000);
    const handleOrdersUpdated = () => {
      fetchLiveOrders();
    };
    window.addEventListener('work_orders_updated', handleOrdersUpdated);
    window.addEventListener('caoliao_repair_received', handleOrdersUpdated);
    window.addEventListener('medical_equipment_updated', handleOrdersUpdated);
    return () => {
      isMounted = false;
      clearInterval(timer);
      window.removeEventListener('work_orders_updated', handleOrdersUpdated);
      window.removeEventListener('caoliao_repair_received', handleOrdersUpdated);
      window.removeEventListener('medical_equipment_updated', handleOrdersUpdated);
    };
  }, []);

  const handleLocalPreDispatch = async (
    orderId: string,
    engineer: BiomedicalEngineerProfile,
    notes: string,
    discussionContent?: string,
    dispatchMeta?: OutsourcedDispatchMeta
  ) => {
    try {
      const res = await fetch(`/api/work-orders/${encodeURIComponent(orderId)}/pre-dispatch`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          engineerId: engineer.id,
          engineerName: engineer.name,
          engineerPhone: engineer.phone,
          preDispatcherName: currentUser?.name || '医工调度中心',
          authorRole: currentUser?.role || '设备科调度员',
          notes,
          discussionMessage: discussionContent,
          ...(dispatchMeta || {})
        })
      });
      const json = await res.json();
      if (json.success && json.data) {
        setLiveWorkOrders(prev => prev.map(o => o.id === orderId ? json.data : o));
        setDirectAssignOrder(prev => prev && prev.id === orderId ? json.data : prev);
        window.dispatchEvent(new CustomEvent('work_orders_updated'));
        return json.data;
      }
    } catch (e) {
      console.error('Failed to pre-dispatch in RepairLogsView:', e);
    }
  };

  const handleLocalAddDiscussion = async (
    orderId: string,
    content: string,
    proposedEngineer?: string | BiomedicalEngineerProfile | null
  ) => {
    try {
      const engName = typeof proposedEngineer === 'string' ? proposedEngineer : proposedEngineer?.name;
      const res = await fetch(`/api/work-orders/${encodeURIComponent(orderId)}/discussion`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          authorName: currentUser?.name || '医工调度中心',
          authorRole: currentUser?.role || '设备科调度员',
          content,
          proposedEngineerName: engName
        })
      });
      const json = await res.json();
      if (json.success && json.data) {
        setLiveWorkOrders(prev => prev.map(o => o.id === orderId ? json.data : o));
        setDirectAssignOrder(prev => prev && prev.id === orderId ? json.data : prev);
        window.dispatchEvent(new CustomEvent('work_orders_updated'));
        return json.data;
      }
    } catch (e) {
      console.error('Failed to add discussion in RepairLogsView:', e);
    }
  };

  // 严格依据当前登录用户角色及科室确定视角：护士长、一线临床医护及受限于科室人员
  const isNurse = isHeadNurse(currentUser) || isClinicalStaff(currentUser) || isDepartmentRestricted(currentUser);
  const userDept = getUserDepartment(currentUser);
  const canViewPartners = canAccessTab(currentUser, 'partners');

  // 综合提取所有涉及科室（包含设备台账科室和零修工单科室）
  const departments = useMemo(() => {
    const set = new Set<string>();
    equipmentList.forEach(e => {
      if (e.department) {
        const norm = (e.department === '手术室' || e.department === '手术科') ? '麻醉手术科' : e.department;
        set.add(norm);
      }
    });
    frameworkBatches.forEach(b => {
      (b.items || []).forEach(item => {
        if (item.department) {
          const norm = (item.department === '手术室' || item.department === '手术科') ? '麻醉手术科' : item.department;
          set.add(norm);
        }
      });
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'zh-CN'));
  }, [equipmentList, frameworkBatches]);

  // 将【设备报修记录】、【月度框架零修工单】与【现场派工中心实时工单】深度融合为统一维保跟踪台账
  const allRepairs: UnifiedRepairLog[] = useMemo(() => {
    const list: UnifiedRepairLog[] = [];

    const woStatusMap: Record<string, '处理中' | '已完成' | '待配件'> = {
      pending_dispatch: '处理中',
      pre_dispatched: '处理中',
      dispatched: '处理中',
      accepted: '处理中',
      arrived_inspecting: '处理中',
      waiting_parts: '待配件',
      repaired_pending_acceptance: '处理中',
      closed: '已完成',
      dispatched_assigned: '处理中',
      arrived_repairing: '处理中',
      pending_acceptance: '处理中',
      completed_closed: '已完成',
      suspended_parts: '待配件'
    };

    // 1. 提取院内设备故障报修与常规维保台账 (standard)
    equipmentList.forEach((e, eqIdx) => {
      (e.repairRecords || []).forEach((r, rIdx) => {
        const isSporadic = r.repairType?.includes('零修') || r.repairType?.includes('零星');
        const standardInfo = standardizeRepairRecordCode(r.id, r.repairType, r.equipmentName || e.name, (eqIdx * 10) + rIdx + 1);
        const standardCode = standardInfo.fullCode;
        const recNo = (r as any).recordNo || (r as any).caoliaoRecordNo;
        const woId = (r as any).workOrderId;
        const matchedWo = liveWorkOrders.find(
          wo =>
            (woId && wo.id === woId) ||
            (recNo && wo.caoliaoRecordNo === recNo) ||
            (r.id && (wo.id === r.id || `REP-${wo.id}` === r.id))
        );
        const repName = (r as any).reporterName || (r as any).reporter || matchedWo?.reporterName;
        const repPhone = (r as any).reporterPhone || (r as any).phone || matchedWo?.reporterPhone;
        const pUrl = (r as any).photoUrl || (r as any).imageUrl || matchedWo?.photoUrl;
        const src = (r as any).source || matchedWo?.source || (recNo ? 'caoliao' : 'hospital');
        const rawTs = matchedWo?.reportTime || (r as any).reportTime || (r as any).timestamp || r.faultDate || '';

        list.push({
          id: standardCode,
          originalRawId: r.id,
          standardWorkOrderCode: standardCode,
          recordNo: recNo || matchedWo?.caoliaoRecordNo,
          caoliaoRecordNo: recNo || matchedWo?.caoliaoRecordNo,
          followupRecordNos: (r as any).followupRecordNos || matchedWo?.followupCaoliaoRecordNos,
          downtimeHours: (r as any).downtimeHours ?? matchedWo?.totalDowntimeHours,
          workOrderId: woId || matchedWo?.id,
          faultTimestamp: rawTs,
          reporterName: repName,
          reporterPhone: repPhone,
          photoUrl: pUrl,
          source: src,
          category: isSporadic ? 'framework_sporadic' : 'standard',
          equipmentId: e.id,
          codeId: (r as any).codeId || e.codeId || matchedWo?.caoliaoCodeId,
          equipmentName: r.equipmentName || e.name,
          equipmentSn: r.equipmentSn || e.sn,
          equipmentModel: e.model,
          department: r.department || e.department || '临床科室',
          repairType: r.repairType || (recNo ? '草料扫码急修' : '紧急故障维修'),
          faultDate: (r.faultDate || (rawTs ? String(rawTs).slice(0, 10) : '')),
          faultDescription: r.faultDescription || '',
          technician: matchedWo?.assignedEngineerName
            ? `${matchedWo.assignedEngineerName} (${matchedWo.biomedicalGroup || '生物医学工程科'})`
            : r.technician || '临床工程师',
          cost: matchedWo?.totalRepairCost ?? r.cost ?? 0,
          partsReplaced: r.partsReplaced,
          resolution: matchedWo?.repairAction || r.resolution || '',
          status: matchedWo ? (woStatusMap[matchedWo.status] || (r.status as any) || '处理中') : ((r.status as any) || '已完成'),
          completionDate: r.completionDate || (matchedWo?.status === 'closed' ? (matchedWo.acceptanceTime || matchedWo.repairFinishedTime || '').slice(0, 10) : undefined),
          equipmentOriginal: e,
        });
      });
    });

    // 2. 提取全院月度框架零星维保明细 (framework_sporadic - 零修单)
    frameworkBatches.forEach((batch, bIdx) => {
      (batch.items || []).forEach((item, itemIdx) => {
        // 尝试匹配科室同类在册设备以支持一键联动 AI 诊断与设备档案
        const matchedEquip = equipmentList.find(e => 
          matchesDepartment(e.department, item.department) &&
          (item.itemName.includes(e.name) || e.name.includes(item.itemName.slice(0, 4)))
        );

        // 统一日期格式化为 YYYY-MM-DD
        let formattedDate = item.serviceDate || '';
        if (formattedDate.includes('/')) {
          const parts = formattedDate.split('/');
          if (parts.length === 3) {
            formattedDate = `${parts[0]}-${parts[1].padStart(2, '0')}-${parts[2].padStart(2, '0')}`;
          }
        }

        const isSigned = item.clinicalReceiveStatus === 'SIGNED';
        const isCompleted = item.status === 'COMPLETED' || isSigned;
        const standardInfo = standardizeRepairRecordCode(item.workOrderNo || item.id, '零修', item.itemName, (bIdx * 100) + itemIdx + 1);
        const standardCode = standardInfo.fullCode;

        list.push({
          id: standardCode,
          originalRawId: item.workOrderNo || item.id,
          standardWorkOrderCode: standardCode,
          category: 'framework_sporadic',
          equipmentId: matchedEquip?.id,
          equipmentName: item.itemName,
          equipmentSn: item.workOrderNo || item.id,
          equipmentModel: item.unit ? `${item.quantity || 1} ${item.unit}` : '零修工料',
          department: item.department || '临床科室',
          repairType: item.auditTag ? `零修·${item.auditTag}` : '月度框架零星维保',
          faultDate: formattedDate,
          faultDescription: `${item.itemName}${item.notes ? `（${item.notes}）` : ''}`,
          technician: item.engineerName ? `${item.engineerName} (${batch.vendorName ? '国药器械' : '框架维保'})` : (batch.vendorName || '框架维保工程师'),
          cost: Number(item.totalPrice) || 0,
          partsReplaced: item.notes || (item.oldPartsReturned ? '原装旧件已退库核销' : '常规零修配件与工料'),
          resolution: item.clinicalFeedback || '经现场检修更换配件与调校，空载试运行正常，电气安全自检合格，准予恢复临床使用。',
          status: isCompleted ? '已完成' : '处理中',
          completionDate: formattedDate,
          equipmentOriginal: matchedEquip || ({
            id: item.id,
            name: item.itemName,
            sn: item.workOrderNo || item.id,
            model: item.unit ? `${item.quantity}${item.unit}` : '零修设备',
            department: item.department,
            status: isCompleted ? '正常在用' : '故障待修',
            category: '通用临床设备',
            riskLevel: '中风险',
            criticalLevel: '中',
            purchasePrice: Number(item.totalPrice) || 1000,
            location: `${item.department} 现场`,
            repairRecords: []
          } as unknown as MedicalEquipment),
          frameworkItem: item,
          frameworkBatch: batch,
          clinicalSignee: item.clinicalSignee || item.clinicalSigner,
          clinicalReceiveStatus: item.clinicalReceiveStatus,
          clinicalSignatureCertId: item.clinicalSignatureCertId,
          clinicalSignatureTime: item.clinicalSignatureTime,
          oldPartsReturned: item.oldPartsReturned,
          auditTag: item.auditTag
        });
      });
    });

    // 3. 提取现场派工中心与草料接入的实时工单 (统一主数据源直通展示，如 L12252 / 临床手动报修)
    liveWorkOrders.forEach((wo) => {
      const isAlreadyIncluded = list.some(item =>
        (wo.caoliaoRecordNo && (item.recordNo === wo.caoliaoRecordNo || item.caoliaoRecordNo === wo.caoliaoRecordNo)) ||
        (wo.caoliaoRecordNo && Array.isArray(item.followupRecordNos) && item.followupRecordNos.includes(wo.caoliaoRecordNo)) ||
        item.id === wo.id ||
        (wo.id && (item.workOrderId === wo.id || item.originalRawId === wo.id || item.originalRawId === `REP-${wo.id}`))
      );

      if (!isAlreadyIncluded) {
        const matchedEquip = equipmentList.find(e => e.id === wo.equipmentId) ||
          equipmentList.find(e => e.sn && wo.equipmentSn && e.sn === wo.equipmentSn);

        const techLabel = wo.assignedEngineerName
          ? `${wo.assignedEngineerName} (${wo.biomedicalGroup || '生物医学工程科'})`
          : wo.status === 'pre_dispatched' && wo.proposedEngineerName
          ? `拟定: ${wo.proposedEngineerName} (预派工·内部确认中)`
          : '待调度指派工程师';

        list.push({
          id: wo.id,
          originalRawId: wo.caoliaoRecordNo || wo.id,
          standardWorkOrderCode: wo.id,
          recordNo: wo.caoliaoRecordNo,
          caoliaoRecordNo: wo.caoliaoRecordNo,
          followupRecordNos: wo.followupCaoliaoRecordNos,
          downtimeHours: wo.totalDowntimeHours,
          workOrderId: wo.id,
          faultTimestamp: wo.reportTime || '',
          reporterName: wo.reporterName,
          reporterPhone: wo.reporterPhone,
          photoUrl: wo.photoUrl,
          source: wo.source || 'caoliao',
          category: 'standard',
          equipmentId: wo.equipmentId || matchedEquip?.id,
          codeId: wo.caoliaoCodeId || matchedEquip?.codeId,
          equipmentName: wo.equipmentName || matchedEquip?.name || '报修设备',
          equipmentSn: wo.equipmentSn || matchedEquip?.sn || '',
          equipmentModel: wo.equipmentModel || matchedEquip?.model,
          department: wo.department || matchedEquip?.department || '临床科室',
          repairType: wo.source === 'caoliao' ? '草料扫码急修' : '临床报修',
          faultDate: wo.reportTime ? String(wo.reportTime).slice(0, 10) : '',
          faultDescription: wo.faultDescription || '临床设备故障',
          technician: techLabel,
          cost: wo.totalRepairCost || 0,
          partsReplaced: Array.isArray(wo.partsReplaced) ? wo.partsReplaced.map(p => p.partName).join('、') : '',
          resolution: wo.repairAction || wo.preDispatchNotes || '已受理报修，工单已流转至现场调度指挥中心。',
          status: woStatusMap[wo.status] || '处理中',
          completionDate: wo.status === 'closed' ? (wo.acceptanceTime || wo.repairFinishedTime || '').slice(0, 10) : undefined,
          equipmentOriginal: matchedEquip
        });
      }
    });

    // 4. 临床科室/护士长视角严格隔离：仅限于查看本科室名下的全部单据（含零修单与设备报修单）
    const scopedList = list.filter(r => {
      if (isNurse && userDept) {
        return matchesDepartment(r.department, userDept);
      }
      return true;
    });

    // 取消固定置顶任何旧单号，严格按最新报修发生时间倒序排列
    return scopedList.sort((a, b) => {
      const timeA = parseWorkOrderComparableTime(a.faultTimestamp || a.faultDate);
      const timeB = parseWorkOrderComparableTime(b.faultTimestamp || b.faultDate);
      if (timeA !== timeB) return timeB - timeA;
      const numA = parseInt(String(a.recordNo || '').replace(/\D/g, ''), 10) || 0;
      const numB = parseInt(String(b.recordNo || '').replace(/\D/g, ''), 10) || 0;
      if (numA !== numB) return numB - numA;
      return String(b.id || '').localeCompare(String(a.id || ''));
    });
  }, [equipmentList, frameworkBatches, liveWorkOrders, isNurse, userDept]);

  // 优先匹配选定记录对应的院内调度工单（准确区分院内自修与外协协同）
  const trackingMatchedWorkOrder = useMemo(() => {
    if (!selectedTrackingRecord) return null;
    const recId = selectedTrackingRecord.id;
    const recNo = selectedTrackingRecord.recordNo;
    const found = liveWorkOrders.find(
      wo =>
        wo.id === recId ||
        (recNo && wo.caoliaoRecordNo && wo.caoliaoRecordNo === recNo)
    );
    if (found) return found;
    return {
      id: recId,
      equipmentId: selectedTrackingRecord.equipmentId || '',
      equipmentName: selectedTrackingRecord.equipmentName,
      equipmentModel: selectedTrackingRecord.equipmentModel || '',
      equipmentSn: selectedTrackingRecord.equipmentSn || '',
      department: selectedTrackingRecord.department || '临床科室',
      location: selectedTrackingRecord.equipmentOriginal?.location || '',
      reporterName: selectedTrackingRecord.reporterName || '临床医护',
      reporterPhone: selectedTrackingRecord.reporterPhone || '',
      reportTime: selectedTrackingRecord.faultTimestamp || selectedTrackingRecord.faultDate || '',
      priority: selectedTrackingRecord.repairType?.includes('急') ? 'P2_URGENT' : 'P3_STANDARD',
      workOrderType: 'emergency_breakdown',
      faultDescription: selectedTrackingRecord.faultDescription || '',
      status:
        selectedTrackingRecord.status === '已完成'
          ? 'closed'
          : selectedTrackingRecord.status === '待配件'
          ? 'waiting_parts'
          : selectedTrackingRecord.technician && !selectedTrackingRecord.technician.includes('待')
          ? 'dispatched'
          : 'pending_dispatch',
      assignedEngineerName:
        selectedTrackingRecord.technician && !selectedTrackingRecord.technician.startsWith('外协:')
          ? selectedTrackingRecord.technician
          : undefined,
      biomedicalGroup: '医学工程科',
      dispatchChannel: selectedTrackingRecord.technician?.startsWith('外协:') ? 'outsourced' : 'internal',
      repairAction: selectedTrackingRecord.resolution,
      acceptanceStaffName: selectedTrackingRecord.clinicalSignee,
      acceptanceTime: selectedTrackingRecord.clinicalSignatureTime || selectedTrackingRecord.completionDate,
      partsReplaced: [],
      totalRepairCost: selectedTrackingRecord.cost || 0,
      totalDowntimeHours: 0,
      slaResponseLimitMinutes: 30,
      slaRepairLimitHours: 4,
      isSlaResponseMet: true,
      isSlaRepairMet: true
    } as any;
  }, [selectedTrackingRecord, liveWorkOrders]);

  // 仅当该记录明确为外协派工时才匹配对应的外协协同订单（避免院内自修误挂载同设备历史外协记录或虚构外协单）
  const trackingMatchedOrder = useMemo((): VendorCollaborationOrder | null => {
    if (!selectedTrackingRecord) return null;
    const isExplicitlyOutsourced = Boolean(
      trackingMatchedWorkOrder?.dispatchChannel === 'outsourced' ||
        trackingMatchedWorkOrder?.externalPartner ||
        trackingMatchedWorkOrder?.linkedVendorOrderId ||
        selectedTrackingRecord.technician?.startsWith('外协:')
    );
    if (!isExplicitlyOutsourced) return null;
    try {
      const all = getVendorCollaborationOrders();
      return (
        all.find(
          o =>
            (trackingMatchedWorkOrder?.linkedVendorOrderId && o.id === trackingMatchedWorkOrder.linkedVendorOrderId) ||
            o.workOrderId === selectedTrackingRecord.id ||
            (trackingMatchedWorkOrder?.id && o.workOrderId === trackingMatchedWorkOrder.id)
        ) || null
      );
    } catch {
      return null;
    }
  }, [selectedTrackingRecord, trackingMatchedWorkOrder]);

  // 统计指标与卡片徽标计数
  const statusCounts = useMemo(() => {
    const counts = {
      ALL: allRepairs.length,
      '处理中': 0,
      '待配件': 0,
      '已完成': 0,
      overThreshold: 0,
      sporadicCount: 0,
      standardCount: 0,
      signedCount: 0,
      pendingSignCount: 0
    };
    allRepairs.forEach(r => {
      if (r.status === '处理中') counts['处理中']++;
      else if (r.status === '待配件') counts['待配件']++;
      else if (r.status === '已完成') counts['已完成']++;

      if ((r.cost || 0) >= 5000) counts.overThreshold++;
      if (r.category === 'framework_sporadic') {
        counts.sporadicCount++;
        if (r.clinicalReceiveStatus === 'SIGNED') {
          counts.signedCount++;
        } else {
          counts.pendingSignCount++;
        }
      } else {
        counts.standardCount++;
      }
    });
    return counts;
  }, [allRepairs]);

  // 维保类型候选字典
  const repairTypes = useMemo(() => {
    const set = new Set<string>();
    allRepairs.forEach(r => {
      if (r.repairType) set.add(r.repairType);
    });
    return Array.from(set);
  }, [allRepairs]);

  // 多维筛选计算
  const filteredRepairs = useMemo(() => {
    return allRepairs.filter(r => {
      // 1. 类别筛选：全部 / ⚡ 零修工单 / 🏥 院内设备报修
      if (selectedCategory === 'framework_sporadic' && r.category !== 'framework_sporadic') {
        return false;
      }
      if (selectedCategory === 'standard' && r.category !== 'standard') {
        return false;
      }

      // 2. 状态筛选
      if (selectedStatus !== 'ALL') {
        if (selectedStatus === 'PENDING_SIGN') {
          if (r.category !== 'framework_sporadic' || r.clinicalReceiveStatus === 'SIGNED') {
            return false;
          }
        } else if (r.status !== selectedStatus) {
          return false;
        }
      }

      // 3. 维保类型筛选
      if (selectedType !== 'ALL') {
        if (selectedType === 'SPORADIC_ALL') {
          if (r.category !== 'framework_sporadic') return false;
        } else if (r.repairType !== selectedType && !(r.auditTag && selectedType.includes(r.auditTag))) {
          return false;
        }
      }

      // 4. 科室筛选（仅管理科室/非临床人员生效，临床科室严格锁定为本科室）
      if (!isNurse && selectedDept !== 'ALL') {
        if (!matchesDepartment(r.department, selectedDept)) {
          return false;
        }
      }

      // 5. 超5000元大额审批项
      if (overThresholdOnly && (r.cost || 0) < 5000) {
        return false;
      }

      // 5.5 报修日期范围筛选
      if (dateFrom || dateTo) {
        const recordDay = normalizeYmdDate(r.faultDate || r.faultTimestamp);
        if (!recordDay) return false;
        if (dateFrom && recordDay < dateFrom) return false;
        if (dateTo && recordDay > dateTo) return false;
      }

      // 6. 关键词检索（支持规范工单全码、草料单号、派工单号、报修人、联系电话、原系统流水号、设备名、零修项目、SN、工程师、处理方案、科室、签名人）
      const query = searchKey.trim().toLowerCase();
      if (query) {
        const matchesQuery = 
          (r.id || '').toLowerCase().includes(query) ||
          (r.standardWorkOrderCode || '').toLowerCase().includes(query) ||
          (r.originalRawId || '').toLowerCase().includes(query) ||
          (r.recordNo || '').toLowerCase().includes(query) ||
          (r.caoliaoRecordNo || '').toLowerCase().includes(query) ||
          (Array.isArray(r.followupRecordNos) && r.followupRecordNos.some(no => String(no || '').toLowerCase().includes(query))) ||
          (r.workOrderId || '').toLowerCase().includes(query) ||
          (r.reporterName || '').toLowerCase().includes(query) ||
          (r.reporterPhone || '').toLowerCase().includes(query) ||
          (r.equipmentName || '').toLowerCase().includes(query) ||
          (r.equipmentSn || '').toLowerCase().includes(query) ||
          (r.faultDescription || '').toLowerCase().includes(query) ||
          (r.technician || '').toLowerCase().includes(query) ||
          (r.repairType || '').toLowerCase().includes(query) ||
          (r.partsReplaced || '').toLowerCase().includes(query) ||
          (r.department || '').toLowerCase().includes(query) ||
          (r.clinicalSignee || '').toLowerCase().includes(query) ||
          (r.frameworkBatch?.batchTitle || '').toLowerCase().includes(query);
        if (!matchesQuery) return false;
      }

      return true;
    });
  }, [allRepairs, selectedCategory, selectedStatus, selectedType, selectedDept, overThresholdOnly, dateFrom, dateTo, searchKey, isNurse]);

  // 筛选条件变化时自动回退到第 1 页
  useEffect(() => {
    setCurrentPage(1);
  }, [searchKey, selectedCategory, selectedStatus, selectedType, selectedDept, overThresholdOnly, dateFrom, dateTo]);

  const paginatedRepairs = useMemo(() => {
    const start = (currentPage - 1) * pageSize;
    return filteredRepairs.slice(start, start + pageSize);
  }, [filteredRepairs, currentPage, pageSize]);

  const totalFilteredCost = useMemo(() => {
    return filteredRepairs.reduce((sum, r) => sum + (r.cost || 0), 0);
  }, [filteredRepairs]);

  const hasActiveFilters = 
    searchKey !== '' || 
    selectedCategory !== 'ALL' ||
    selectedStatus !== 'ALL' || 
    selectedType !== 'ALL' || 
    (!isNurse && selectedDept !== 'ALL') || 
    overThresholdOnly ||
    dateFrom !== '' ||
    dateTo !== '';

  const handleResetFilters = () => {
    setSearchKey('');
    setSelectedCategory('ALL');
    setSelectedStatus('ALL');
    setSelectedType('ALL');
    setSelectedDept('ALL');
    setOverThresholdOnly(false);
    setDatePreset('ALL');
    setDateFrom('');
    setDateTo('');
  };

  // 处理零修单科室签名保存回调并持久化
  const handleSaveSignature = (
    itemId: string,
    signaturePayload: any
  ) => {
    const updatedBatches = frameworkBatches.map(b => {
      let changed = false;
      const nextItems = b.items.map(item => {
        if (item.id === itemId) {
          changed = true;
          return {
            ...item,
            ...signaturePayload
          };
        }
        return item;
      });
      if (changed) {
        return {
          ...b,
          items: nextItems
        };
      }
      return b;
    });

    setFrameworkBatches(updatedBatches);
    saveMonthlyFrameworkBatches(updatedBatches);
    setSelectedSignItem(null);
  };

  return (
    <div className="bg-white rounded-md border border-slate-200 flex-1 min-h-0 flex flex-col overflow-hidden shadow-xs">
      {/* Header Bar */}
      <div className="px-3.5 py-2.5 border-b border-slate-200 bg-white flex flex-col lg:flex-row lg:items-center justify-between flex-none gap-2">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-8 h-8 rounded-lg bg-amber-50 text-amber-600 border border-amber-200/70 flex items-center justify-center font-bold shrink-0">
            {isNurse ? <Stethoscope className="w-4 h-4 text-rose-600" /> : <History className="w-4 h-4" />}
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <h2 className="text-sm font-bold text-slate-900 tracking-tight whitespace-nowrap">
                {isNurse ? `【${userDept || '本病区'}】临床设备报修与维保处置` : '全院设备维修与保养工单总台账'}
              </h2>
              <span className="text-xs text-slate-500 font-mono tabular-nums whitespace-nowrap">
                共 <strong className="text-slate-800">{filteredRepairs.length}</strong> 条
                <span className="mx-1.5 text-slate-300">·</span>
                零修 <strong className="text-amber-700">{filteredRepairs.filter(r => r.category === 'framework_sporadic').length}</strong> 条
                <span className="mx-1.5 text-slate-300">·</span>
                合计 <strong className="text-slate-800">¥{totalFilteredCost.toLocaleString()}</strong>
              </span>
            </div>
            <div className="text-[11px] text-slate-500 mt-0.5 flex items-center gap-2 flex-wrap">
              <span className="truncate">
                {isNurse
                  ? `仅限查看【${userDept || '本科室'}】设备报修与维保记录，支持进度跟踪与复核签单`
                  : '汇聚院内报修、草料扫码报修与月度框架零修，支持一码贯通调度与闭环审计'}
              </span>
              {(onOpenRegulation || onNavigateToTab) && (
                <button
                  type="button"
                  onClick={() => {
                    if (onOpenRegulation) {
                      onOpenRegulation('REG-019');
                    } else if (onNavigateToTab) {
                      onNavigateToTab('regulations');
                    }
                  }}
                  className="text-blue-700 hover:text-blue-800 hover:underline font-medium inline-flex items-center gap-0.5 cursor-pointer whitespace-nowrap shrink-0"
                  title="依据院医工发〔2026〕19号《医疗设备维保工单唯一标识编码规范与公文追溯管理制度》"
                >
                  <BookOpen className="w-3 h-3" />
                  <span>编码规范：院医工发〔2026〕19号</span>
                  <ArrowUpRight className="w-2.5 h-2.5" />
                </button>
              )}
            </div>
          </div>
        </div>

        {/* Action Buttons */}
        <div className="flex items-center gap-1.5 shrink-0 flex-wrap">
          {!isNurse && (
            <button
              type="button"
              onClick={() => setIsFinanceModalOpen(true)}
              className="px-2.5 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-md text-xs font-semibold flex items-center gap-1 shadow-2xs transition active:scale-95 cursor-pointer whitespace-nowrap shrink-0"
              title="按月统计维修费用报表与财务科付款资金筹备请款单"
            >
              <Landmark className="w-3.5 h-3.5" />
              <span>财务请款月报</span>
            </button>
          )}

          {onNavigateToApprovals && !isNurse && (
            <button
              type="button"
              onClick={() => onNavigateToApprovals({ type: 'part_replacement', title: '新建大额维修/配件更换审批申请' })}
              className="px-2.5 py-1.5 bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 rounded-md text-xs font-semibold flex items-center gap-1 transition cursor-pointer whitespace-nowrap shrink-0"
              title="发起重大维修/大额配件更换审批"
            >
              <FileCheck className="w-3.5 h-3.5 text-rose-600" />
              <span>大额维修审批</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => setShowCaoliaoOverview(!showCaoliaoOverview)}
            className={`px-2.5 py-1.5 rounded-md text-xs font-semibold flex items-center gap-1 transition cursor-pointer shadow-2xs whitespace-nowrap shrink-0 ${
              showCaoliaoOverview
                ? 'bg-teal-700 text-white hover:bg-teal-800'
                : 'bg-teal-50 text-teal-800 border border-teal-300 hover:bg-teal-100'
            }`}
            title="查看草料二维码扫码报修实时接入状态与智能预处理建议"
          >
            <QrCode className={`w-3.5 h-3.5 ${showCaoliaoOverview ? 'text-teal-200' : 'text-teal-700'}`} />
            <span>草料维保集成概览</span>
          </button>

          <button
            type="button"
            onClick={onOpenRepairModal}
            className="px-2.5 py-1.5 bg-amber-600 hover:bg-amber-700 text-white rounded-md text-xs font-semibold flex items-center gap-1 shadow-2xs transition active:scale-95 cursor-pointer whitespace-nowrap shrink-0"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>登记新报修工单</span>
          </button>
        </div>
      </div>

      {/* 草料二维码维保集成概览组件 (按需展开) */}
      {showCaoliaoOverview && (
        <div className="mx-3 mt-2 mb-1">
          <CaoliaoRepairIntegrationOverview
            currentUser={currentUser}
            equipmentList={equipmentList}
            onViewEquipmentDetails={onViewEquipmentDetails}
            onOpenAiDiagnose={onOpenAiDiagnose}
            onNavigateToTab={onNavigateToTab}
            onRepairSynced={() => {
              // 重新同步或静默更新
            }}
          />
        </div>
      )}

      {/* 报修与现场派工一体化全宽详细 5 阶段进度面板 (支持点击下方列表任意记录实时切换) */}
      {(() => {
        const scopedOrders = isNurse && userDept
          ? liveWorkOrders.filter(o => matchesDepartment(o.department, userDept))
          : liveWorkOrders;
        const selectedRecord = selectedBannerRecordId
          ? allRepairs.find(r => r.id === selectedBannerRecordId) || null
          : null;

        const defaultBannerOrder =
          scopedOrders.find(o => o.status !== 'closed' && (o.source === 'caoliao' || Boolean(o.caoliaoRecordNo))) ||
          scopedOrders.find(o => o.status !== 'closed') ||
          scopedOrders[0];

        const matchedOrderForSelected = selectedRecord
          ? scopedOrders.find(o =>
              (selectedRecord.workOrderId && o.id === selectedRecord.workOrderId) ||
              o.id === selectedRecord.id ||
              (selectedRecord.originalRawId && o.id === selectedRecord.originalRawId) ||
              (selectedRecord.recordNo && o.caoliaoRecordNo === selectedRecord.recordNo) ||
              (Array.isArray(selectedRecord.followupRecordNos) &&
                selectedRecord.followupRecordNos.some(
                  fn => o.caoliaoRecordNo === fn || (Array.isArray(o.followupCaoliaoRecordNos) && o.followupCaoliaoRecordNos.includes(fn))
                ))
            )
          : undefined;

        const inferSelectedStatus = (rec: UnifiedRepairLog): EngineeringWorkOrder['status'] => {
          if (rec.category === 'framework_sporadic') {
            if (rec.clinicalReceiveStatus === 'SIGNED') return 'closed';
            if (rec.clinicalReceiveStatus === 'RECEIVED' || rec.status === '已完成') return 'repaired_pending_acceptance';
            return 'arrived_inspecting';
          }
          if (rec.status === '已完成') return 'closed';
          if (rec.status === '待配件') return 'waiting_parts';
          const tech = (rec.technician || '').trim();
          const hasAssignedTech =
            Boolean(tech) &&
            !tech.includes('待调度') &&
            !tech.includes('待指派') &&
            !tech.includes('待医工') &&
            !tech.includes('待定');
          return hasAssignedTech ? 'arrived_inspecting' : 'pending_dispatch';
        };

        const bannerOrder: EngineeringWorkOrder | undefined = selectedRecord
          ? matchedOrderForSelected || {
              id: selectedRecord.workOrderId || selectedRecord.standardWorkOrderCode || selectedRecord.id,
              equipmentId: selectedRecord.equipmentId || '',
              equipmentName: selectedRecord.equipmentName,
              equipmentModel: selectedRecord.equipmentModel || selectedRecord.equipmentOriginal?.model || '',
              equipmentSn: selectedRecord.equipmentSn,
              category: selectedRecord.equipmentOriginal?.category || '医疗设备',
              department: selectedRecord.department,
              location: selectedRecord.equipmentOriginal?.location || `${selectedRecord.department} 诊疗区`,
              reporterName: selectedRecord.reporterName || (selectedRecord.category === 'framework_sporadic' ? selectedRecord.frameworkItem?.clinicalSignee || '临床科室' : '临床医护'),
              reporterPhone: selectedRecord.reporterPhone || '',
              reportTime: selectedRecord.faultTimestamp || selectedRecord.faultDate || '',
              priority: (selectedRecord.repairType?.includes('急') ? 'P1_CRITICAL' : 'P2_URGENT') as EngineeringWorkOrder['priority'],
              workOrderType: selectedRecord.category === 'framework_sporadic' ? 'pm_maintenance' : 'emergency_breakdown',
              faultDescription: selectedRecord.faultDescription,
              status: inferSelectedStatus(selectedRecord),
              biomedicalGroup: '超声与综合诊疗组',
              assignedEngineerName:
                selectedRecord.technician && !selectedRecord.technician.includes('待调度') && !selectedRecord.technician.includes('待指派')
                  ? selectedRecord.technician
                  : undefined,
              source: selectedRecord.source === 'caoliao' ? 'caoliao' : 'manual',
              caoliaoRecordNo: selectedRecord.recordNo,
              caoliaoCodeId: selectedRecord.codeId || selectedRecord.equipmentOriginal?.codeId,
              followupCaoliaoRecordNos: selectedRecord.followupRecordNos,
              photoUrl: selectedRecord.photoUrl,
              repairAction: selectedRecord.resolution,
              partsReplaced: [],
              totalRepairCost: selectedRecord.cost || 0,
              totalDowntimeHours: selectedRecord.downtimeHours || 0,
              acceptanceTime: selectedRecord.clinicalSignatureTime || selectedRecord.completionDate,
              acceptanceStaffName: selectedRecord.clinicalSignee,
              slaResponseLimitMinutes: 30,
              slaRepairLimitHours: 4,
              isSlaResponseMet: true,
              isSlaRepairMet: true
            }
          : defaultBannerOrder;

        if (!bannerOrder) return null;

        const isManualSelection = Boolean(selectedRecord);
        const isSelectedSporadic = selectedRecord?.category === 'framework_sporadic';
        const bStatus = bannerOrder.status || 'pending_dispatch';
        const stageInfo = getWorkOrderFlowStage(bStatus);
        const currentStep = stageInfo.stepIndex; // 0..4
        const progressPercent = Math.round((currentStep / 4) * 100);
        const isBannerPre = bStatus === 'pre_dispatched';
        const isBannerPending = bStatus === 'pending_dispatch';
        const bDiscCount = bannerOrder.internalDiscussions?.length || 0;
        const latestDiscussion = bDiscCount > 0 ? bannerOrder.internalDiscussions![bDiscCount - 1] : null;
        const isCaoliao = bannerOrder.source === 'caoliao' || Boolean(bannerOrder.caoliaoRecordNo);
        const bannerCode = bannerOrder.caoliaoRecordNo || bannerOrder.id;
        const followups = Array.isArray(bannerOrder.followupCaoliaoRecordNos)
          ? bannerOrder.followupCaoliaoRecordNos
          : [];
        const latestFollowupMeta =
          Array.isArray(bannerOrder.mergedFollowupRecords) && bannerOrder.mergedFollowupRecords.length > 0
            ? bannerOrder.mergedFollowupRecords[bannerOrder.mergedFollowupRecords.length - 1]
            : null;
        const statusSummaryText = isBannerPre
          ? `预派工 · ${bannerOrder.proposedEngineerName || '待定'}`
          : isBannerPending
          ? '待分配调度'
          : bStatus === 'closed'
          ? (isSelectedSporadic ? '已完成验签闭环' : '已完成闭环')
          : bStatus === 'repaired_pending_acceptance'
          ? (isSelectedSporadic ? '待科室验签' : '完工待科室验收')
          : bStatus === 'waiting_parts'
          ? '待配件挂起'
          : `处理中 · ${bannerOrder.assignedEngineerName || '工程师'}`;

        const openBannerDetail = () => {
          setSelectedRepairDetail({
            id: bannerOrder.id,
            workOrderId: bannerOrder.id,
            recordNo: bannerCode,
            recordId: String(bannerOrder.caoliaoRecordId || bannerOrder.id),
            timestamp: bannerOrder.reportTime,
            faultDate: String(bannerOrder.reportTime || '').slice(0, 10),
            equipmentId: bannerOrder.equipmentId,
            codeId: bannerOrder.caoliaoCodeId,
            equipmentName: bannerOrder.equipmentName,
            equipmentSn: bannerOrder.equipmentSn,
            model: bannerOrder.equipmentModel,
            category: bannerOrder.category,
            department: bannerOrder.department,
            location: bannerOrder.location,
            reporterName: bannerOrder.reporterName,
            reporterPhone: bannerOrder.reporterPhone,
            faultDescription: bannerOrder.faultDescription,
            photoUrl: bannerOrder.photoUrl,
            videoUrl: bannerOrder.videoUrl,
            urgency: bannerOrder.priority === 'P1_CRITICAL' ? 'P1' : 'P2',
            source: bannerOrder.source || 'caoliao',
            status: bStatus === 'closed' ? '已完成' : bStatus === 'waiting_parts' ? '待配件' : '处理中',
            technician: bannerOrder.assignedEngineerName || (bannerOrder.proposedEngineerName ? `拟定: ${bannerOrder.proposedEngineerName}` : '待调度指派工程师'),
            cost: bannerOrder.totalRepairCost || 0,
            partsReplaced: selectedRecord?.partsReplaced || (bannerOrder.partsReplaced?.length ? bannerOrder.partsReplaced.map(p => `${p.partName}×${p.quantity}`).join('、') : undefined),
            resolution: bannerOrder.repairAction || bannerOrder.solutionDescription || '已接入全院现场派工指挥中心，待工程师进场核查处置'
          });
        };

        const openBannerTracking = () => {
          const target = selectedRecord || allRepairs.find(r => r.workOrderId === bannerOrder.id || (bannerOrder.caoliaoRecordNo && r.recordNo === bannerOrder.caoliaoRecordNo) || r.id === bannerOrder.id);
          if (target) {
            setSelectedTrackingRecord(target);
          } else {
            setSelectedTrackingRecord({
              id: bannerOrder.id,
              standardWorkOrderCode: bannerOrder.id,
              recordNo: bannerOrder.caoliaoRecordNo,
              followupRecordNos: followups.length > 0 ? followups : undefined,
              downtimeHours: bannerOrder.totalDowntimeHours,
              workOrderId: bannerOrder.id,
              category: 'standard',
              equipmentId: bannerOrder.equipmentId,
              equipmentName: bannerOrder.equipmentName,
              equipmentSn: bannerOrder.equipmentSn,
              department: bannerOrder.department,
              repairType: isCaoliao ? '草料扫码急修' : '临床报修',
              faultDate: String(bannerOrder.reportTime || '').slice(0, 10),
              faultTimestamp: bannerOrder.reportTime,
              faultDescription: bannerOrder.faultDescription,
              technician: bannerOrder.assignedEngineerName || (bannerOrder.proposedEngineerName ? `拟定: ${bannerOrder.proposedEngineerName}` : '调度指派中'),
              cost: bannerOrder.totalRepairCost || 0,
              status: bStatus === 'closed' ? '已完成' : bStatus === 'waiting_parts' ? '待配件' : '处理中'
            });
          }
        };

        const openBannerDispatch = () => {
          if (isSelectedSporadic && selectedRecord?.frameworkItem) {
            setSelectedSignItem({
              ...selectedRecord.frameworkItem,
              batchId: selectedRecord.frameworkBatch?.id || '',
              batchYearMonth: selectedRecord.frameworkBatch?.yearMonth || '',
              batchTitle: selectedRecord.frameworkBatch?.batchTitle || '',
              vendorName: selectedRecord.frameworkBatch?.vendorName || '国药器械医工技术服务 (中国) 有限公司'
            });
            return;
          }
          if (allowDispatch || allowDiscuss) {
            if (onDirectDispatch) {
              onDirectDispatch(bannerOrder);
            } else {
              setDirectAssignOrder(bannerOrder);
            }
          } else {
            openBannerTracking();
          }
        };

        const partsSummary =
          bannerOrder.partsReplaced && bannerOrder.partsReplaced.length > 0
            ? `配件: ${bannerOrder.partsReplaced.map(p => `${p.partName}×${p.quantity}`).join('、')}`
            : selectedRecord?.partsReplaced && selectedRecord.partsReplaced !== '无' && selectedRecord.partsReplaced !== '待检' && selectedRecord.partsReplaced !== '-'
            ? `配件: ${selectedRecord.partsReplaced}`
            : '';

        const detailedSteps = [
          {
            index: 0,
            code: '01',
            title: '报修登记受理',
            time: bannerOrder.reportTime || '—',
            actor: `${bannerOrder.reporterName || '临床医护'}${bannerOrder.reporterPhone ? ` · ${bannerOrder.reporterPhone}` : ''}`,
            meta: isSelectedSporadic
              ? `月度零修 · ${selectedRecord?.frameworkBatch?.yearMonth || '框架结算'}`
              : isCaoliao
              ? `草料扫码 ${bannerOrder.caoliaoRecordNo || ''} · ${bannerOrder.department}`
              : `院内建单 · ${bannerOrder.department}`,
            detail: bannerOrder.faultDescription || '已登记临床设备故障报修，等待调度受理。',
            actionHint: '查看报修详情',
            onClick: openBannerDetail
          },
          {
            index: 1,
            code: '02',
            title: '预派工与研判',
            time:
              bannerOrder.preDispatchTime ||
              bannerOrder.dispatchTime ||
              (currentStep > 1 ? '已直接进入维修处置' : '待调度拟定'),
            actor: bannerOrder.proposedEngineerName
              ? `拟定工程师: ${bannerOrder.proposedEngineerName}`
              : bannerOrder.assignedEngineerName && currentStep > 1
              ? `执行工程师: ${bannerOrder.assignedEngineerName}`
              : bannerOrder.externalPartner
              ? `协同单位: ${bannerOrder.externalVendorShortName || bannerOrder.externalPartner}`
              : '调度台待拟定人选',
            meta:
              bannerOrder.dispatchChannel === 'outsourced'
                ? `外协协同${bannerOrder.externalVendorShortName ? ` · ${bannerOrder.externalVendorShortName}` : ''}`
                : bDiscCount > 0
                ? `${bDiscCount} 条内部研判讨论`
                : `归口组别: ${bannerOrder.biomedicalGroup || '医学工程科'}`,
            detail: latestDiscussion
              ? `${latestDiscussion.authorName}: ${latestDiscussion.content}`
              : bannerOrder.preDispatchNotes ||
                bannerOrder.dispatchNotes ||
                (currentStep > 1
                  ? (latestFollowupMeta ? '草料现场维保已自动关联闭环，免重复派工。' : '已完成派工评估并正式下发执行。')
                  : '待医工调度确认自修或外协方案并开展派前讨论。'),
            actionHint: allowDispatch ? '进入派工调度' : '查看研判进度',
            onClick: openBannerDispatch
          },
          {
            index: 2,
            code: '03',
            title: '现场排查与维修',
            time:
              bannerOrder.arrivedTime ||
              latestFollowupMeta?.maintenanceTime ||
              bannerOrder.acceptedTime ||
              bannerOrder.dispatchTime ||
              (currentStep > 2 ? (bannerOrder.repairFinishedTime || '已完成现场处置') : '待工程师进场'),
            actor: bannerOrder.assignedEngineerName
              ? `主修: ${bannerOrder.assignedEngineerName}${bannerOrder.assignedEngineerPhone ? ` · ${bannerOrder.assignedEngineerPhone}` : ''}`
              : bannerOrder.externalPartner
              ? `外协: ${bannerOrder.externalVendorShortName || bannerOrder.externalPartner}`
              : '待分配主修工程师',
            meta: followups.length > 0
              ? `关联维保单 ${followups.join(' / ')}${latestFollowupMeta?.maintenanceProject ? ` · ${latestFollowupMeta.maintenanceProject}` : ''}`
              : partsSummary || (bannerOrder.totalRepairCost > 0 ? `维修费用 ¥${bannerOrder.totalRepairCost.toLocaleString()}` : currentStep === 2 ? stageInfo.subStatusLabel : '现场检测 / 备件更换'),
            detail:
              bannerOrder.repairAction ||
              bannerOrder.solutionDescription ||
              latestFollowupMeta?.solutionDescription ||
              bannerOrder.faultAnalysis ||
              (bStatus === 'waiting_parts'
                ? '已定位故障件，当前挂起等待备件调拨或原厂供货。'
                : currentStep >= 2
                ? '工程师正在现场排查故障点并开展修复与功能验证。'
                : '派工确认后由工程师到场打卡、定位故障并登记换件。'),
            actionHint: '查看处置过程',
            onClick: openBannerDispatch
          },
          {
            index: 3,
            code: '04',
            title: '完工试机与验收',
            time:
              bannerOrder.acceptanceTime ||
              bannerOrder.repairFinishedTime ||
              selectedRecord?.clinicalSignatureTime ||
              (currentStep >= 4 ? '已验收签字' : '待完工试机'),
            actor: bannerOrder.acceptanceStaffName
              ? `验收人: ${bannerOrder.acceptanceStaffName}${bannerOrder.acceptanceStaffRole ? ` (${bannerOrder.acceptanceStaffRole})` : ''}`
              : selectedRecord?.clinicalSignee
              ? `签收人: ${selectedRecord.clinicalSignee}`
              : bannerOrder.acceptanceSignature
              ? '已采集科室电子签字存证'
              : '待使用科室试机签字',
            meta: isSelectedSporadic
              ? selectedRecord?.clinicalReceiveStatus === 'SIGNED'
                ? `电子签章已生效${selectedRecord.oldPartsReturned ? ' · 旧件已退库' : ''}`
                : '待临床护士长验签确认'
              : bannerOrder.ratingScore
              ? `临床评分 ${bannerOrder.ratingScore}.0★ · 试机合格`
              : bannerOrder.electricalSafetyPassed || bannerOrder.performanceCalibrationPassed
              ? '安规与性能自检通过'
              : currentStep >= 4
              ? '试机合格 · 恢复临床启用'
              : '需临床科室确认设备恢复正常',
            detail:
              bannerOrder.clinicalFeedback ||
              (latestFollowupMeta?.maintenanceResult ? `维保结果：${latestFollowupMeta.maintenanceResult}` : '') ||
              (currentStep >= 4
                ? '设备试机运行正常，临床验收确认通过。'
                : currentStep === 3
                ? '现场维修已完成，请临床科室核验试机效果并签署验收意见。'
                : '维修完工后推送至临床使用科室进行试机验收。'),
            actionHint: isSelectedSporadic ? '查看验签单' : '查看验收流转',
            onClick: isSelectedSporadic ? openBannerDispatch : openBannerTracking
          },
          {
            index: 4,
            code: '05',
            title: '闭环归档与考核',
            time:
              bStatus === 'closed'
                ? (bannerOrder.acceptanceTime || bannerOrder.repairFinishedTime || selectedRecord?.completionDate || '已闭环归档')
                : `SLA限 ${bannerOrder.slaResponseLimitMinutes || 30}分 / ${bannerOrder.slaRepairLimitHours || 4}h`,
            actor: bStatus === 'closed'
              ? `停机 ${bannerOrder.totalDowntimeHours > 0 ? `${bannerOrder.totalDowntimeHours}h` : '<0.5h'} · 费用 ¥${(bannerOrder.totalRepairCost || 0).toLocaleString()}`
              : `费用预估 ¥${(bannerOrder.totalRepairCost || bannerOrder.estimatedCost || 0).toLocaleString()}`,
            meta: bStatus === 'closed'
              ? (followups.length > 0
                  ? `草料双单闭环 (${bannerOrder.caoliaoRecordNo} → ${followups.join('/')})`
                  : bannerOrder.linkedProjectId
                  ? `关联项目 ${bannerOrder.linkedProjectId}`
                  : '台账与设备状态已同步')
              : bannerOrder.linkedProjectId
              ? `已关联项目 ${bannerOrder.linkedProjectId}`
              : '结案后自动计入 MTTR 与履历',
            detail: bStatus === 'closed'
              ? '工单已闭环归档，设备维修次数已去重校准并恢复「正常运行」状态。'
              : '待临床验收通过后自动回写设备台账、统计真实停机时长并生成审计档案。',
            actionHint: '查看完整追踪',
            onClick: openBannerTracking
          }
        ];

        return (
          <div className={`w-full px-4 sm:px-5 py-3.5 border-b border-slate-200 flex flex-col gap-3 flex-none transition-colors ${
            isManualSelection
              ? 'bg-indigo-50/45'
              : 'bg-slate-50/75'
          }`}>
            {/* Top Header Row: Selected/Latest Order Identity + Actions */}
            <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-2.5">
              <div className="min-w-0 flex-1 space-y-1">
                <div className="flex items-center gap-2 flex-wrap text-xs">
                  <span className={`font-bold tracking-tight whitespace-nowrap ${
                    isManualSelection ? 'text-indigo-700' : 'text-emerald-700'
                  }`}>
                    {isManualSelection
                      ? (isSelectedSporadic ? '当前选中零修进度' : '当前选中工单进度')
                      : (isCaoliao ? '最新草料报修进度' : '最新临床报修进度')}
                  </span>
                  <span className="text-slate-300">/</span>
                  <span className="font-mono font-bold text-slate-900 text-[13px] tabular-nums whitespace-nowrap">
                    {bannerOrder.id}
                  </span>
                  {bannerOrder.caoliaoRecordNo && (
                    <>
                      <span className="text-slate-300">·</span>
                      <span className="font-mono font-semibold text-emerald-800 tabular-nums whitespace-nowrap">
                        草料 {bannerOrder.caoliaoRecordNo}
                        {followups.length > 0 ? ` → 维保 ${followups.join('/')}` : ''}
                      </span>
                    </>
                  )}
                  <span className="text-slate-300">·</span>
                  <span className={`font-semibold whitespace-nowrap ${
                    isBannerPre
                      ? 'text-violet-700'
                      : isBannerPending
                      ? 'text-amber-700'
                      : bStatus === 'closed'
                      ? 'text-emerald-700'
                      : bStatus === 'waiting_parts'
                      ? 'text-rose-700'
                      : 'text-indigo-700'
                  }`}>
                    {statusSummaryText}
                  </span>
                  <span className="text-slate-300">·</span>
                  <span className="font-mono text-slate-500 tabular-nums whitespace-nowrap">
                    阶段 {currentStep + 1}/5 ({progressPercent}%)
                  </span>
                  {bannerOrder.totalDowntimeHours > 0 && bStatus === 'closed' && (
                    <>
                      <span className="text-slate-300">·</span>
                      <span className="font-mono font-semibold text-slate-700 tabular-nums whitespace-nowrap">
                        真实历时 {bannerOrder.totalDowntimeHours}h
                      </span>
                    </>
                  )}
                  {!isManualSelection && (
                    <span className="text-[11px] text-slate-500 hidden 2xl:inline whitespace-nowrap">
                      · 点击下方任意工单行可切换查看详细 5 阶段进度
                    </span>
                  )}
                </div>

                <div className="flex items-center gap-2 flex-wrap text-xs text-slate-600">
                  <strong className="text-slate-900 font-semibold whitespace-nowrap">
                    {bannerOrder.equipmentName}
                    {bannerOrder.equipmentModel ? ` (${bannerOrder.equipmentModel})` : ''}
                  </strong>
                  <span className="text-slate-300">·</span>
                  <span className="whitespace-nowrap">{bannerOrder.department}</span>
                  {bannerOrder.equipmentSn && (
                    <>
                      <span className="text-slate-300">·</span>
                      <span className="font-mono text-[11px] text-slate-500 tabular-nums whitespace-nowrap">
                        SN {bannerOrder.equipmentSn}
                      </span>
                    </>
                  )}
                  <span className="text-slate-300">·</span>
                  <span className="text-rose-700 font-medium truncate max-w-2xl" title={bannerOrder.faultDescription}>
                    {bannerOrder.faultDescription}
                  </span>
                </div>
              </div>

              <div className="flex items-center gap-2 shrink-0 flex-wrap">
                {isManualSelection && (
                  <button
                    type="button"
                    onClick={() => setSelectedBannerRecordId(null)}
                    className="px-2.5 py-1.5 bg-white hover:bg-indigo-50 text-indigo-700 border border-indigo-200 rounded-md text-xs font-semibold flex items-center gap-1 transition cursor-pointer whitespace-nowrap shrink-0"
                    title="取消当前行锁定，恢复显示最新待办报修进度"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span>返回最新</span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={openBannerDetail}
                  className="px-2.5 py-1.5 bg-white hover:bg-slate-50 text-slate-700 border border-slate-300 rounded-md text-xs font-semibold flex items-center gap-1 transition cursor-pointer whitespace-nowrap shrink-0"
                >
                  <Eye className="w-3.5 h-3.5 text-slate-600" />
                  <span>报修详情</span>
                </button>

                <button
                  type="button"
                  onClick={openBannerTracking}
                  className="px-2.5 py-1.5 bg-white hover:bg-indigo-50 text-indigo-700 border border-indigo-200 rounded-md text-xs font-semibold flex items-center gap-1 transition cursor-pointer whitespace-nowrap shrink-0"
                >
                  <Clock className="w-3.5 h-3.5 text-indigo-600" />
                  <span>流转跟踪</span>
                </button>

                {(allowDispatch || allowDiscuss) && !isSelectedSporadic && (
                  <button
                    type="button"
                    onClick={openBannerDispatch}
                    className={`px-3 py-1.5 text-white rounded-md text-xs font-semibold flex items-center gap-1.5 transition cursor-pointer active:scale-95 whitespace-nowrap shrink-0 ${
                      isBannerPre
                        ? 'bg-violet-600 hover:bg-violet-700'
                        : 'bg-emerald-600 hover:bg-emerald-700'
                    }`}
                    title={allowDispatch ? (isBannerPre ? '打开预派工讨论与正式确认派工弹窗' : '打开预派工拟定与正式派工确认弹窗') : '参与派前内部技术讨论与协同'}
                  >
                    <Wrench className="w-3.5 h-3.5 text-white" />
                    <span>
                      {allowDispatch
                        ? (isBannerPre ? '确认派工' : isBannerPending ? '立即派工' : '派工详情')
                        : (isBannerPre || isBannerPending ? '技术讨论' : '工单详情')}
                    </span>
                  </button>
                )}

                {isSelectedSporadic && selectedRecord?.frameworkItem && (
                  <button
                    type="button"
                    onClick={openBannerDispatch}
                    className="px-3 py-1.5 bg-amber-600 hover:bg-amber-700 text-white rounded-md text-xs font-semibold flex items-center gap-1.5 transition cursor-pointer whitespace-nowrap shrink-0"
                  >
                    <FileSignature className="w-3.5 h-3.5" />
                    <span>{selectedRecord.clinicalReceiveStatus === 'SIGNED' ? '查看签单' : '立即验签'}</span>
                  </button>
                )}

                {onNavigateToTab && canViewDispatchTab && (
                  <button
                    type="button"
                    onClick={() => onNavigateToTab('dispatch')}
                    className="px-2.5 py-1.5 bg-white hover:bg-slate-50 text-slate-700 border border-slate-300 rounded-md text-xs font-semibold flex items-center gap-0.5 transition cursor-pointer whitespace-nowrap shrink-0"
                  >
                    <span>调度台</span>
                    <ChevronRight className="w-3.5 h-3.5" />
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => setIsDispatchBannerCollapsed(v => !v)}
                  className="px-2 py-1.5 bg-white hover:bg-slate-100 text-slate-600 border border-slate-200 rounded-md text-xs font-medium flex items-center gap-1 transition cursor-pointer whitespace-nowrap shrink-0"
                  title={isDispatchBannerCollapsed ? '展开 5 阶段详细进度面板' : '收起进度详情，腾出更多列表空间'}
                >
                  {isDispatchBannerCollapsed ? (
                    <>
                      <ChevronDown className="w-3.5 h-3.5" />
                      <span>展开进度</span>
                    </>
                  ) : (
                    <>
                      <ChevronUp className="w-3.5 h-3.5" />
                      <span>收起</span>
                    </>
                  )}
                </button>
              </div>
            </div>

            {/* Expanded Full-Width 5-Column Detailed Progress Track */}
            {!isDispatchBannerCollapsed && (
              <div className="w-full bg-white rounded-lg border border-slate-200 overflow-hidden">
                {/* Continuous Top Progress Rail */}
                <div className="w-full h-1 bg-slate-100">
                  <div
                    className={`h-full transition-all duration-300 ${
                      bStatus === 'closed'
                        ? 'bg-emerald-600'
                        : isBannerPre
                        ? 'bg-violet-600'
                        : 'bg-indigo-600'
                    }`}
                    style={{ width: `${Math.max(progressPercent, 10)}%` }}
                  />
                </div>

                {/* 5 Spacious Equal-Width Stage Columns */}
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 divide-y sm:divide-y-0 lg:divide-x divide-slate-200/80">
                  {detailedSteps.map((step) => {
                    const isCompleted = currentStep > step.index || (bStatus === 'closed' && step.index === 4);
                    const isCurrent = currentStep === step.index && bStatus !== 'closed';

                    return (
                      <button
                        key={step.code}
                        type="button"
                        onClick={step.onClick}
                        className={`text-left p-3.5 transition-colors flex flex-col justify-between gap-2 min-h-[126px] cursor-pointer focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-indigo-500 ${
                          isCurrent
                            ? isBannerPre
                              ? 'bg-violet-50/55 hover:bg-violet-50/85'
                              : 'bg-indigo-50/55 hover:bg-indigo-50/85'
                            : isCompleted
                            ? 'bg-white hover:bg-emerald-50/35'
                            : 'bg-slate-50/45 hover:bg-slate-50/90'
                        }`}
                        title={`${step.title} — 点击${step.actionHint}`}
                      >
                        {/* Step Header: Index + Title + Explicit State Text */}
                        <div className="space-y-1.5 w-full">
                          <div className="flex items-center justify-between gap-2">
                            <div className="flex items-center gap-2 min-w-0">
                              <span
                                className={`w-6 h-6 rounded-full flex items-center justify-center text-[11px] font-mono font-bold tabular-nums shrink-0 ${
                                  isCompleted
                                    ? 'bg-emerald-600 text-white'
                                    : isCurrent
                                    ? isBannerPre
                                      ? 'bg-violet-600 text-white'
                                      : 'bg-indigo-600 text-white'
                                    : 'bg-slate-200/90 text-slate-500'
                                }`}
                              >
                                {isCompleted ? <Check className="w-3.5 h-3.5 stroke-[2.75]" /> : step.code}
                              </span>
                              <span
                                className={`text-[13px] font-bold truncate ${
                                  isCurrent
                                    ? isBannerPre
                                      ? 'text-violet-950'
                                      : 'text-indigo-950'
                                    : isCompleted
                                    ? 'text-slate-900'
                                    : 'text-slate-500'
                                }`}
                              >
                                {step.title}
                              </span>
                            </div>

                            <span
                              className={`text-[11px] font-semibold whitespace-nowrap shrink-0 ${
                                isCompleted
                                  ? 'text-emerald-700'
                                  : isCurrent
                                  ? isBannerPre
                                    ? 'text-violet-700'
                                    : 'text-indigo-700'
                                  : 'text-slate-400'
                              }`}
                            >
                              {isCompleted ? '已完成' : isCurrent ? '进行中' : '待进入'}
                            </span>
                          </div>

                          {/* Timestamp */}
                          <div
                            className={`text-[11px] font-mono tabular-nums truncate ${
                              isCompleted || isCurrent ? 'text-slate-500' : 'text-slate-400'
                            }`}
                          >
                            {step.time}
                          </div>

                          {/* Primary Owner / Channel */}
                          <div
                            className={`text-xs font-semibold truncate ${
                              isCompleted || isCurrent ? 'text-slate-800' : 'text-slate-500'
                            }`}
                            title={step.actor}
                          >
                            {step.actor}
                          </div>

                          {/* Secondary Metadata */}
                          <div
                            className={`text-[11px] truncate ${
                              isCurrent
                                ? isBannerPre
                                  ? 'text-violet-700 font-medium'
                                  : 'text-indigo-700 font-medium'
                                : isCompleted
                                ? 'text-emerald-700 font-medium'
                                : 'text-slate-400'
                            }`}
                            title={step.meta}
                          >
                            {step.meta}
                          </div>
                        </div>

                        {/* Detailed Narrative / Result Summary */}
                        <p
                          className={`text-[11.5px] leading-relaxed line-clamp-2 pt-1.5 border-t border-slate-100 w-full ${
                            isCompleted || isCurrent ? 'text-slate-600' : 'text-slate-400'
                          }`}
                          title={step.detail}
                        >
                          {step.detail}
                        </p>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        );
      })()}

      {/* Filter Ribbon */}
      <div className="px-3 py-2 bg-slate-50/80 border-y border-slate-200 flex flex-wrap items-center justify-between gap-2 text-xs flex-none">
        {/* Left: 工单大类切换卡与状态切换 */}
        <div className="flex items-center gap-1.5 flex-wrap">
          <div className="flex items-center gap-0.5 bg-white p-0.5 rounded-md border border-slate-200">
            <button
              type="button"
              onClick={() => setSelectedCategory('ALL')}
              className={`px-2 py-1 rounded text-xs font-medium transition cursor-pointer whitespace-nowrap ${
                selectedCategory === 'ALL'
                  ? 'bg-slate-800 text-white font-semibold'
                  : 'text-slate-600 hover:bg-slate-100'
              }`}
            >
              全部 ({allRepairs.length})
            </button>
            <button
              type="button"
              onClick={() => setSelectedCategory('framework_sporadic')}
              className={`px-2 py-1 rounded text-xs font-medium transition cursor-pointer flex items-center gap-1 whitespace-nowrap ${
                selectedCategory === 'framework_sporadic'
                  ? 'bg-amber-600 text-white font-semibold'
                  : 'text-amber-800 hover:bg-amber-50'
              }`}
              title="仅筛选零星维保单（含月度框架常规小修、外协配件换新、小额直报、抢修与验收签字）"
            >
              <Zap className={`w-3 h-3 ${selectedCategory === 'framework_sporadic' ? 'text-white' : 'text-amber-600'}`} />
              <span>外协零修 ({statusCounts.sporadicCount})</span>
            </button>
            <button
              type="button"
              onClick={() => setSelectedCategory('standard')}
              className={`px-2 py-1 rounded text-xs font-medium transition cursor-pointer flex items-center gap-1 whitespace-nowrap ${
                selectedCategory === 'standard'
                  ? 'bg-indigo-600 text-white font-semibold'
                  : 'text-slate-600 hover:bg-slate-100'
              }`}
            >
              <Wrench className="w-3 h-3" />
              <span>院内报修 ({statusCounts.standardCount})</span>
            </button>
          </div>

          {/* 状态过滤 Tab */}
          <div className="flex items-center gap-0.5 bg-white p-0.5 rounded-md border border-slate-200">
            <button
              type="button"
              onClick={() => setSelectedStatus('ALL')}
              className={`px-2 py-1 rounded text-xs font-medium transition cursor-pointer whitespace-nowrap ${
                selectedStatus === 'ALL'
                  ? 'bg-slate-700 text-white font-semibold'
                  : 'text-slate-600 hover:bg-slate-100'
              }`}
            >
              全部状态
            </button>
            <button
              type="button"
              onClick={() => setSelectedStatus('处理中')}
              className={`px-2 py-1 rounded text-xs font-medium transition cursor-pointer flex items-center gap-1 whitespace-nowrap ${
                selectedStatus === '处理中'
                  ? 'bg-amber-500 text-white font-semibold'
                  : 'text-slate-600 hover:bg-slate-100'
              }`}
            >
              <span className="w-1.5 h-1.5 rounded-full bg-amber-400"></span>
              <span>处理中 ({statusCounts['处理中']})</span>
            </button>
            <button
              type="button"
              onClick={() => setSelectedStatus('待配件')}
              className={`px-2 py-1 rounded text-xs font-medium transition cursor-pointer flex items-center gap-1 whitespace-nowrap ${
                selectedStatus === '待配件'
                  ? 'bg-rose-600 text-white font-semibold'
                  : 'text-slate-600 hover:bg-slate-100'
              }`}
            >
              <span className="w-1.5 h-1.5 rounded-full bg-rose-500"></span>
              <span>待配件 ({statusCounts['待配件']})</span>
            </button>
            <button
              type="button"
              onClick={() => setSelectedStatus('已完成')}
              className={`px-2 py-1 rounded text-xs font-medium transition cursor-pointer flex items-center gap-1 whitespace-nowrap ${
                selectedStatus === '已完成'
                  ? 'bg-emerald-600 text-white font-semibold'
                  : 'text-slate-600 hover:bg-slate-100'
              }`}
            >
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-500"></span>
              <span>已完成 ({statusCounts['已完成']})</span>
            </button>
            {statusCounts.pendingSignCount > 0 && (
              <button
                type="button"
                onClick={() => setSelectedStatus('PENDING_SIGN')}
                className={`px-2 py-1 rounded text-xs font-semibold transition cursor-pointer flex items-center gap-1 whitespace-nowrap ${
                  selectedStatus === 'PENDING_SIGN'
                    ? 'bg-rose-700 text-white'
                    : 'text-rose-700 bg-rose-50 hover:bg-rose-100'
                }`}
                title="外协零修完工但临床科室尚未复核验签的单据"
              >
                <FileSignature className="w-3 h-3" />
                <span>待验签 ({statusCounts.pendingSignCount})</span>
              </button>
            )}
          </div>
        </div>

        {/* Center / Right: 下拉分类筛选与关键词速搜 */}
        <div className="flex items-center gap-1.5 flex-wrap">
          <select
            value={selectedType}
            onChange={(e) => setSelectedType(e.target.value)}
            className="px-2 py-1 bg-white border border-slate-200 rounded-md text-xs text-slate-700 focus:outline-hidden focus:border-amber-500 max-w-[130px] truncate"
          >
            <option value="ALL">全部维保类型</option>
            <option value="SPORADIC_ALL">全部零修工单</option>
            <option value="零修·常规零星维修">零修·常规零星维修</option>
            <option value="零修·小额直接报销">零修·小额直接报销 (&lt;1000元)</option>
            <option value="零修·多台合并维保">零修·多台合并维保</option>
            <option value="零修·大额审签特批">零修·大额审签特批 (≥5000元)</option>
            <option value="紧急故障维修">紧急故障维修</option>
            <option value="定期预防性保养">定期预防性保养 (PM)</option>
            <option value="计量校准">计量校准 / 强检</option>
            <option value="巡检维护">临床巡检维护</option>
            {repairTypes
              .filter(t => !['紧急故障维修', '定期预防性保养', '计量校准', '巡检维护'].includes(t) && !t.includes('零修'))
              .map(t => (
                <option key={t} value={t}>{t}</option>
              ))}
          </select>

          {!isNurse && (
            <DepartmentIndexedSelect
              value={selectedDept}
              onChange={setSelectedDept}
              options={departments}
              allValue="ALL"
              allLabel="全院科室"
              size="xs"
              ariaLabel="按科室筛选维修日志"
              className="max-w-[140px]"
            />
          )}

          <button
            type="button"
            onClick={() => setOverThresholdOnly(!overThresholdOnly)}
            className={`px-2 py-1 rounded-md border text-xs font-medium transition cursor-pointer flex items-center gap-0.5 whitespace-nowrap ${
              overThresholdOnly
                ? 'bg-rose-50 border-rose-300 text-rose-700 font-bold'
                : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'
            }`}
            title="筛选预估/实际维修金额超过5,000元的重大维修记录"
          >
            <DollarSign className="w-3 h-3 text-rose-500" />
            <span>&gt;¥5,000</span>
          </button>

          <div className="relative w-44 sm:w-52">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              placeholder="搜单号/设备/SN/工程师..."
              value={searchKey}
              onChange={(e) => setSearchKey(e.target.value)}
              className="w-full pl-7 pr-2.5 py-1 bg-white border border-slate-200 rounded-md text-xs text-slate-700 focus:outline-hidden focus:border-amber-500"
            />
          </div>

          {hasActiveFilters && (
            <button
              type="button"
              onClick={handleResetFilters}
              className="p-1 text-slate-400 hover:text-slate-600 hover:bg-slate-200 rounded transition cursor-pointer"
              title="重置全部筛选条件"
            >
              <RotateCcw className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* Date Range Filter Ribbon */}
      <div className="px-3 py-1.5 bg-white border-b border-slate-200 flex flex-wrap items-center justify-between gap-2 text-xs flex-none">
        <div className="flex items-center gap-2 flex-wrap">
          <span className="inline-flex items-center gap-1 text-slate-500 font-medium whitespace-nowrap shrink-0">
            <Calendar className="w-3.5 h-3.5 text-slate-400" />
            <span>报修日期</span>
          </span>
          <div className="flex items-center gap-0.5 bg-slate-50 p-0.5 rounded-md border border-slate-200">
            {(
              [
                { key: 'ALL', label: '全部日期' },
                { key: 'TODAY', label: '今天' },
                { key: '7D', label: '近7天' },
                { key: 'MONTH', label: '本月' },
                { key: 'QUARTER', label: '本季度' },
                { key: 'YEAR', label: '今年' }
              ] as const
            ).map((opt) => (
              <button
                key={opt.key}
                type="button"
                onClick={() => applyDatePreset(opt.key)}
                className={`px-2 py-0.5 rounded text-xs font-medium transition cursor-pointer whitespace-nowrap shrink-0 ${
                  datePreset === opt.key
                    ? 'bg-slate-800 text-white'
                    : 'text-slate-600 hover:bg-white hover:text-slate-900'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
          <div className="flex items-center gap-1.5">
            <input
              type="date"
              value={dateFrom}
              aria-label="报修开始日期"
              onChange={(e) => {
                setDateFrom(e.target.value);
                setDatePreset(e.target.value || dateTo ? 'CUSTOM' : 'ALL');
              }}
              className="px-2 py-0.5 bg-white border border-slate-200 rounded text-xs font-mono tabular-nums text-slate-700 focus:outline-hidden focus:border-slate-500"
            />
            <span className="text-slate-400">至</span>
            <input
              type="date"
              value={dateTo}
              aria-label="报修结束日期"
              onChange={(e) => {
                setDateTo(e.target.value);
                setDatePreset(dateFrom || e.target.value ? 'CUSTOM' : 'ALL');
              }}
              className="px-2 py-0.5 bg-white border border-slate-200 rounded text-xs font-mono tabular-nums text-slate-700 focus:outline-hidden focus:border-slate-500"
            />
            {(dateFrom || dateTo) && (
              <button
                type="button"
                onClick={() => applyDatePreset('ALL')}
                className="text-slate-400 hover:text-slate-700 px-1 py-0.5 transition cursor-pointer whitespace-nowrap"
                title="清除日期范围"
              >
                清除
              </button>
            )}
          </div>
          <span className="text-slate-500 font-mono tabular-nums whitespace-nowrap">
            共 {filteredRepairs.length} 条 · ¥{totalFilteredCost.toLocaleString('zh-CN')}
          </span>
        </div>

        {onNavigateToTab && canAccessTab(currentUser, 'form_records_center') && (
          <button
            type="button"
            onClick={() => onNavigateToTab('form_records_center')}
            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-700 font-medium transition cursor-pointer whitespace-nowrap shrink-0"
          >
            <LayoutList className="w-3.5 h-3.5 text-slate-500" />
            <span>全院表单记录中心（维修/维保/巡检/计量/草料）</span>
            <ArrowUpRight className="w-3 h-3 text-slate-400" />
          </button>
        )}
      </div>

      {/* Main Table Area (Scrollable within container) */}
      <div className="flex-1 min-h-0 overflow-auto">
        {filteredRepairs.length === 0 ? (
          <div className="h-full flex flex-col items-center justify-center text-slate-400 py-16 px-4 text-center">
            <div className="w-14 h-14 rounded-2xl bg-slate-100 flex items-center justify-center mb-3">
              {isNurse ? (
                <Stethoscope className="w-7 h-7 text-rose-500 stroke-[1.75]" />
              ) : (
                <Wrench className="w-7 h-7 text-slate-400 stroke-[1.75]" />
              )}
            </div>
            <p className="text-sm font-bold text-slate-700">
              {isNurse 
                ? `【${userDept || '本科室'}】暂无进行中或历史维保工单` 
                : '未找到符合条件的维保或零修工单记录'}
            </p>
            <p className="text-xs text-slate-400 mt-1 max-w-md leading-relaxed">
              {isNurse 
                ? '本科室当前在管设备运转良好。若发现设备故障、部件老化或有零星维修需求，请随时发起在线报修。'
                : '请尝试调整搜索关键词、清空状态筛选或重置维保分类。'}
            </p>
            <div className="flex items-center gap-2 mt-4">
              {isNurse && (
                <button
                  type="button"
                  onClick={onOpenRepairModal}
                  className="px-3.5 py-1.5 bg-amber-600 hover:bg-amber-700 text-white rounded-md text-xs font-semibold flex items-center gap-1.5 shadow-2xs transition cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>登记本科室设备报修</span>
                </button>
              )}
              {hasActiveFilters && (
                <button
                  type="button"
                  onClick={handleResetFilters}
                  className="px-3 py-1.5 text-xs font-semibold text-amber-600 hover:text-amber-700 hover:bg-amber-50 rounded-md border border-amber-200 transition cursor-pointer"
                >
                  清空筛选条件
                </button>
              )}
            </div>
          </div>
        ) : (
          <table className="w-full min-w-[920px] table-fixed text-left border-collapse text-xs">
            <thead className="sticky top-0 bg-slate-50 z-10 border-b border-slate-200 text-slate-600 font-semibold">
              <tr>
                <th className="w-[16%] px-3 py-2 whitespace-nowrap">工单 / 报修日期</th>
                <th className="w-[20%] px-3 py-2 whitespace-nowrap">设备名称 / 科室</th>
                <th className="w-[24%] px-3 py-2 whitespace-nowrap">故障现象与处置摘要</th>
                <th className="w-[10%] px-2.5 py-2 whitespace-nowrap">工程师 / 单位</th>
                <th className="w-[8%] px-2.5 py-2 text-right whitespace-nowrap">金额 (元)</th>
                <th className="w-[8%] px-2.5 py-2 whitespace-nowrap">状态</th>
                <th className="w-[14%] px-3 py-2 text-right whitespace-nowrap">快捷处置</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {paginatedRepairs.map((record) => {
                const isOverThreshold = (record.cost || 0) >= 5000;
                const isSporadic = record.category === 'framework_sporadic';
                const canDispatchRow = !isSporadic && (record.workOrderId || record.source === 'caoliao' || record.repairType?.includes('草料') || record.status !== '已完成') && (allowDispatch || allowDiscuss);
                const canRepairRow = !isSporadic && Boolean(onOpenStatusChange && record.equipmentOriginal && (record.status !== '已完成' || record.equipmentOriginal.status === '故障待修'));
                const canAiRow = Boolean(onOpenAiDiagnose && record.equipmentOriginal);
                const canApprovalRow = Boolean(onNavigateToApprovals && (isOverThreshold || !isSporadic));

                const deviceMetaParts = isSporadic
                  ? [
                      record.department || '临床科室',
                      `批次 ${record.frameworkBatch?.yearMonth || '月度零修'}`,
                      record.frameworkItem?.clinicalSignee ? `签收: ${record.frameworkItem.clinicalSignee}` : ''
                    ].filter(Boolean)
                  : [
                      record.department || '临床科室',
                      record.equipmentOriginal?.model || record.equipmentModel || '',
                      record.equipmentSn ? `SN:${record.equipmentSn}` : '',
                      record.reporterName ? `报修:${record.reporterName}` : ''
                    ].filter(Boolean);

                const faultSubParts = [
                  record.repairType || (isSporadic ? '零星维保' : '应急维修'),
                  record.resolution ? `结论: ${record.resolution}` : '',
                  record.partsReplaced ? `配件: ${record.partsReplaced}` : '',
                  record.oldPartsReturned ? '旧件已退库' : ''
                ].filter(Boolean);

                const isBannerSelected = selectedBannerRecordId === record.id;

                return (
                  <tr
                    key={record.id}
                    onClick={(e) => {
                      if ((e.target as HTMLElement).closest('button, a, input, select')) return;
                      setSelectedBannerRecordId(record.id);
                      setIsDispatchBannerCollapsed(false);
                    }}
                    className={`transition group align-top cursor-pointer ${
                      isBannerSelected
                        ? 'bg-indigo-50/75 hover:bg-indigo-50 ring-1 ring-inset ring-indigo-200'
                        : 'hover:bg-slate-50/80'
                    }`}
                    title="点击该行可在顶部实时查看此工单的 5 阶段流转进度"
                  >
                    {/* 1. 工单编号 + 草料单号 + 日期 */}
                    <td className="px-3 py-2">
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedRepairDetail({
                            id: record.standardWorkOrderCode || record.id,
                            workOrderId: record.standardWorkOrderCode || record.id,
                            recordNo: record.originalRawId || record.id,
                            recordId: record.originalRawId || record.id,
                            timestamp: record.faultDate,
                            faultDate: record.faultDate,
                            equipmentId: record.equipmentId,
                            codeId: record.codeId || record.equipmentOriginal?.codeId,
                            equipmentName: record.equipmentName,
                            equipmentSn: record.equipmentSn,
                            model: record.equipmentModel || record.equipmentOriginal?.model,
                            category: record.equipmentOriginal?.category,
                            department: record.department,
                            location: record.equipmentOriginal?.location,
                            reporterName: (record as any).reporterName || (isSporadic ? record.frameworkItem?.clinicalSignee : '临床医护'),
                            reporterPhone: (record as any).reporterPhone,
                            faultDescription: record.faultDescription,
                            photoUrl: (record as any).photoUrl,
                            videoUrl: (record as any).videoUrl,
                            urgency: (record.repairType?.includes('急') || record.faultDescription?.includes('紧急') || record.faultDescription?.includes('报警')) ? 'P1' : 'P2',
                            source: (record as any).source || 'caoliao',
                            status: record.status,
                            technician: record.technician,
                            cost: record.cost,
                            partsReplaced: record.partsReplaced,
                            resolution: record.resolution
                          });
                        }}
                        className={`font-mono text-[11.5px] font-bold cursor-pointer hover:underline inline-flex items-center gap-1 max-w-full ${
                          isSporadic ? 'text-amber-800' : 'text-blue-800 hover:text-blue-600'
                        }`}
                        title={`查看单据详情：${record.standardWorkOrderCode || record.id}${record.originalRawId && record.originalRawId !== record.standardWorkOrderCode ? ` (原码: ${record.originalRawId})` : ''}`}
                      >
                        <span className="truncate">{record.standardWorkOrderCode || record.id}</span>
                        <Eye className="w-3 h-3 opacity-60 shrink-0" />
                      </button>
                      <div className="text-[11px] text-slate-500 font-mono tabular-nums mt-0.5 truncate" title={`${record.recordNo ? `草料 ${record.recordNo}${record.followupRecordNos?.length ? ` → 维保 ${record.followupRecordNos.join('/')}` : ''} · ` : ''}${record.faultDate || '--'}${record.originalRawId && record.originalRawId !== record.standardWorkOrderCode ? ` · 原码 ${record.originalRawId}` : ''}`}>
                        {record.recordNo && (
                          <span className="text-emerald-700 font-semibold mr-1">
                            {record.recordNo}
                            {Array.isArray(record.followupRecordNos) && record.followupRecordNos.length > 0 && (
                              <> → {record.followupRecordNos.join('/')}</>
                            )}
                          </span>
                        )}
                        {isSporadic && (
                          <span className="text-amber-700 font-sans font-semibold mr-1">
                            ⚡零修
                          </span>
                        )}
                        {(record.recordNo || isSporadic) && <span className="text-slate-300 mr-1">·</span>}
                        <span>{record.faultDate || '--'}</span>
                      </div>
                    </td>

                    {/* 2. 设备名称 + 科室/型号/SN/报修人 */}
                    <td className="px-3 py-2">
                      <div className="font-semibold text-slate-900 truncate" title={record.equipmentName}>
                        {record.equipmentName}
                      </div>
                      <div className="text-[11px] text-slate-500 mt-0.5 truncate" title={deviceMetaParts.join(' · ')}>
                        <span className={`font-medium ${record.department === '麻醉手术科' ? 'text-indigo-700' : 'text-blue-700'}`}>
                          {record.department || '临床科室'}
                        </span>
                        {deviceMetaParts.slice(1).map((part, idx) => (
                          <React.Fragment key={idx}>
                            <span className="mx-1 text-slate-300">·</span>
                            <span className={part.startsWith('报修:') || part.startsWith('签收:') ? 'text-emerald-700 font-medium' : 'font-mono'}>
                              {part}
                            </span>
                          </React.Fragment>
                        ))}
                      </div>
                    </td>

                    {/* 3. 故障现象 + 报修类型/处理结论/更换配件 */}
                    <td className="px-3 py-2">
                      <div className="text-slate-800 font-medium truncate" title={record.faultDescription}>
                        {record.faultDescription}
                      </div>
                      <div className="text-[11px] text-slate-500 mt-0.5 truncate" title={faultSubParts.join(' · ')}>
                        <span className={`font-medium ${
                          isSporadic
                            ? 'text-amber-700'
                            : record.repairType?.includes('急') || record.repairType?.includes('故障')
                            ? 'text-rose-700'
                            : 'text-teal-700'
                        }`}>
                          {faultSubParts[0]}
                        </span>
                        {faultSubParts.slice(1).map((part, idx) => (
                          <React.Fragment key={idx}>
                            <span className="mx-1 text-slate-300">·</span>
                            <span className={part.startsWith('配件:') ? 'text-amber-800 font-mono' : part === '旧件已退库' ? 'text-emerald-700 font-medium' : ''}>
                              {part}
                            </span>
                          </React.Fragment>
                        ))}
                      </div>
                    </td>

                    {/* 4. 维修工程师 / 单位 */}
                    <td className="px-2.5 py-2 text-slate-700">
                      {onViewPartner && canViewPartners && record.technician ? (
                        <button
                          type="button"
                          onClick={() => onViewPartner(record.technician)}
                          className="text-blue-700 hover:text-blue-900 hover:underline font-medium cursor-pointer text-left truncate block w-full"
                          title={`查看服务商/维保单位【${record.technician}】档案`}
                        >
                          {record.technician}
                        </button>
                      ) : (
                        <span className="truncate block text-slate-700 font-medium" title={record.technician || '待调度指派'}>
                          {record.technician || '待调度指派'}
                        </span>
                      )}
                    </td>

                    {/* 5. 金额 */}
                    <td className="px-2.5 py-2 text-right font-mono tabular-nums notranslate" translate="no">
                      <div className="font-bold text-slate-800 whitespace-nowrap">
                        ¥{(record.cost || 0).toLocaleString()}
                      </div>
                      {isOverThreshold && (
                        <div className="text-[10px] font-semibold text-rose-600 whitespace-nowrap" title="预估费用超5,000元，符合重大维修审批标准">
                          &gt;5000需批
                        </div>
                      )}
                    </td>

                    {/* 6. 工单状态 */}
                    <td className="px-2.5 py-2 whitespace-nowrap">
                      {isSporadic ? (
                        record.clinicalReceiveStatus === 'SIGNED' ? (
                          <span className="text-[11px] font-semibold inline-flex items-center gap-1 text-emerald-700">
                            <CheckCircle2 className="w-3 h-3 text-emerald-600 shrink-0" />
                            <span>已验签</span>
                          </span>
                        ) : (
                          <span className="text-[11px] font-semibold inline-flex items-center gap-1 text-amber-700">
                            <Clock className="w-3 h-3 text-amber-600 shrink-0" />
                            <span>待验签</span>
                          </span>
                        )
                      ) : (
                        <span className={`text-[11px] font-semibold inline-flex items-center gap-1.5 ${
                          record.status === '已完成'
                            ? 'text-emerald-700'
                            : record.status === '故障待修' || record.status === '待配件'
                            ? 'text-rose-700'
                            : 'text-amber-700'
                        }`}>
                          <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                            record.status === '已完成'
                              ? 'bg-emerald-500'
                              : record.status === '故障待修' || record.status === '待配件'
                              ? 'bg-rose-500'
                              : 'bg-amber-500'
                          }`} />
                          <span>{record.status}</span>
                        </span>
                      )}
                    </td>

                    {/* 7. 快捷处置操作（双行紧凑排版，全部1键直达且不撑宽表格） */}
                    <td className="px-3 py-2 text-right">
                      <div className="flex flex-col items-end gap-1">
                        {/* 第一行：核心高频处置 */}
                        <div className="inline-flex items-center gap-1 justify-end">
                          <button
                            type="button"
                            onClick={() => {
                              setSelectedRepairDetail({
                                id: record.id,
                                workOrderId: record.id,
                                recordNo: (record as any).recordNo || `REC-${record.id}`,
                                recordId: (record as any).recordNo || record.id,
                                timestamp: record.faultDate,
                                faultDate: record.faultDate,
                                equipmentId: record.equipmentId,
                                codeId: record.codeId || record.equipmentOriginal?.codeId,
                                equipmentName: record.equipmentName,
                                equipmentSn: record.equipmentSn,
                                model: record.equipmentModel || record.equipmentOriginal?.model,
                                category: record.equipmentOriginal?.category,
                                department: record.department,
                                location: record.equipmentOriginal?.location,
                                reporterName: (record as any).reporterName || (isSporadic ? record.frameworkItem?.clinicalSignee : '临床医护'),
                                reporterPhone: (record as any).reporterPhone,
                                faultDescription: record.faultDescription,
                                photoUrl: (record as any).photoUrl,
                                videoUrl: (record as any).videoUrl,
                                urgency: (record.repairType?.includes('急') || record.faultDescription?.includes('紧急') || record.faultDescription?.includes('报警')) ? 'P1' : 'P2',
                                source: (record as any).source || 'caoliao',
                                status: record.status,
                                technician: record.technician,
                                cost: record.cost,
                                partsReplaced: record.partsReplaced,
                                resolution: record.resolution
                              });
                            }}
                            className="px-1.5 py-0.5 bg-blue-50 hover:bg-blue-100 text-blue-700 border border-blue-200 rounded text-[11px] font-semibold transition cursor-pointer inline-flex items-center gap-0.5 whitespace-nowrap"
                            title="查看完整报修详情、临床诉求、现场图片与排查建议"
                          >
                            <FileText className="w-2.5 h-2.5 text-blue-600" />
                            <span>详情</span>
                          </button>

                          <button
                            type="button"
                            onClick={() => setSelectedTrackingRecord(record)}
                            className="px-1.5 py-0.5 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200 rounded text-[11px] font-semibold transition cursor-pointer inline-flex items-center gap-0.5 whitespace-nowrap"
                            title="查看报修受理、外协派工、维修处理中、待科室确认、归档验收五个阶段流程与外协协同详情"
                          >
                            <Clock className="w-2.5 h-2.5 text-indigo-600" />
                            <span>跟踪</span>
                          </button>

                          {canDispatchRow && (
                            <button
                              type="button"
                              onClick={() => {
                                const found = liveWorkOrders.find(o => o.id === record.workOrderId || (record.recordNo && o.caoliaoRecordNo === record.recordNo) || o.id === record.id) || {
                                  id: record.workOrderId || record.standardWorkOrderCode,
                                  equipmentId: record.equipmentId || '',
                                  equipmentName: record.equipmentName,
                                  equipmentModel: record.equipmentModel || record.equipmentOriginal?.model || '',
                                  equipmentSn: record.equipmentSn,
                                  department: record.department,
                                  location: record.equipmentOriginal?.location || `${record.department} 诊疗区`,
                                  reporterName: record.reporterName || '临床医护',
                                  reporterPhone: record.reporterPhone || '',
                                  reportTime: record.faultTimestamp || record.faultDate || '',
                                  priority: (record.repairType?.includes('急') ? 'P1_CRITICAL' : 'P2_URGENT') as any,
                                  workOrderType: 'emergency_breakdown' as const,
                                  faultDescription: record.faultDescription,
                                  status: (record.status === '已完成' ? 'closed' : 'pending_dispatch') as any,
                                  biomedicalGroup: '超声与综合诊疗组' as const,
                                  source: (record.source === 'caoliao' ? 'caoliao' : 'hospital') as any,
                                  caoliaoRecordNo: record.recordNo,
                                  photoUrl: record.photoUrl,
                                  partsReplaced: [],
                                  totalRepairCost: record.cost || 0,
                                  totalDowntimeHours: 0.2,
                                  slaResponseLimitMinutes: 30,
                                  slaRepairLimitHours: 4,
                                  isSlaResponseMet: false,
                                  isSlaRepairMet: false
                                };
                                if (onDirectDispatch) {
                                  onDirectDispatch(found);
                                } else {
                                  setDirectAssignOrder(found as any);
                                }
                              }}
                              className="px-1.5 py-0.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded text-[11px] font-bold transition cursor-pointer inline-flex items-center gap-0.5 whitespace-nowrap"
                              title={allowDispatch ? '立即弹出指派单指派负责工程师并启动SLA计时' : '参与派前内部技术讨论与协同'}
                            >
                              <Wrench className="w-2.5 h-2.5" />
                              <span>{allowDispatch ? '派工' : '讨论'}</span>
                            </button>
                          )}

                          {isSporadic && record.frameworkItem && (
                            <button
                              type="button"
                              onClick={() => {
                                setSelectedSignItem({
                                  ...record.frameworkItem!,
                                  batchId: record.frameworkBatch?.id || '',
                                  batchYearMonth: record.frameworkBatch?.yearMonth || '',
                                  batchTitle: record.frameworkBatch?.batchTitle || '',
                                  vendorName: record.frameworkBatch?.vendorName || '国药器械医工技术服务 (中国) 有限公司'
                                });
                              }}
                              className="px-1.5 py-0.5 bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-300 rounded text-[11px] font-bold transition cursor-pointer inline-flex items-center gap-0.5 whitespace-nowrap"
                              title="查阅零修服务单、旧件退库凭证与临床护士长电子签章"
                            >
                              <FileSignature className="w-2.5 h-2.5 text-amber-600" />
                              <span>{record.clinicalReceiveStatus === 'SIGNED' ? '签单' : '验签'}</span>
                            </button>
                          )}
                        </div>

                        {/* 第二行：修复、AI诊断与审批转办 */}
                        {(canRepairRow || canAiRow || canApprovalRow) && (
                          <div className="inline-flex items-center gap-1 justify-end">
                            {canRepairRow && (
                              <button
                                type="button"
                                onClick={() => onOpenStatusChange!(record.equipmentOriginal!)}
                                className="px-1.5 py-0.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded text-[11px] font-semibold transition cursor-pointer inline-flex items-center gap-0.5 whitespace-nowrap"
                                title="工单排查检修合格，点击修复故障并恢复设备正常运行"
                              >
                                <CheckCircle2 className="w-2.5 h-2.5" />
                                <span>修复</span>
                              </button>
                            )}

                            {canAiRow && (
                              <button
                                type="button"
                                onClick={() => onOpenAiDiagnose!(record.equipmentOriginal!)}
                                className="px-1.5 py-0.5 bg-cyan-50 hover:bg-cyan-100 text-cyan-800 border border-cyan-200 rounded text-[11px] font-semibold transition cursor-pointer inline-flex items-center gap-0.5 whitespace-nowrap"
                                title="针对此故障记录调用 AI 进行深度失效树复盘"
                              >
                                <Sparkles className="w-2.5 h-2.5 text-cyan-600" />
                                <span>AI</span>
                              </button>
                            )}

                            {onNavigateToApprovals && isOverThreshold && (
                              <button
                                type="button"
                                onClick={() => {
                                  onNavigateToApprovals({
                                    type: 'part_replacement',
                                    equipmentId: record.equipmentOriginal?.id,
                                    equipmentName: record.equipmentName,
                                    equipmentModel: record.equipmentOriginal?.model,
                                    equipmentLocation: record.equipmentOriginal?.location,
                                    equipmentPurchasePrice: record.equipmentOriginal?.purchasePrice,
                                    applicantDepartment: record.department || record.equipmentOriginal?.department || '临床科室',
                                    applicantName: currentUser?.name || record.technician || '临床工程师',
                                    applicantPhone: currentUser?.phone || '13800000000',
                                    partEstimatedCost: record.cost || 5000,
                                    partName: record.partsReplaced || '关键零配件更换',
                                    faultSymptoms: record.faultDescription,
                                    technicalAssessment: `基于工单 ${record.id} 故障检测，预估费用达 ¥${(record.cost || 0).toLocaleString()}（超5,000元），依规转入重大维修审批流程。`,
                                    urgency: (record.cost || 0) >= 30000 ? 'critical' : 'high',
                                    title: `【${record.department || '临床科室'}】${record.equipmentName} 大额配件更换/重大维修审批 (¥${(record.cost || 0).toLocaleString()})`
                                  });
                                }}
                                className="px-1.5 py-0.5 bg-rose-50 hover:bg-rose-100 text-rose-800 border border-rose-300 rounded text-[11px] font-bold transition cursor-pointer inline-flex items-center gap-0.5 whitespace-nowrap"
                                title="费用超5000元，立即转入大额维修审批流"
                              >
                                <FileCheck className="w-2.5 h-2.5 text-rose-600" />
                                <span>转审批</span>
                              </button>
                            )}

                            {onNavigateToApprovals && !isOverThreshold && !isSporadic && (
                              <button
                                type="button"
                                onClick={() => {
                                  onNavigateToApprovals({
                                    type: 'scrap_disposal',
                                    equipmentId: record.equipmentOriginal?.id,
                                    equipmentName: record.equipmentName,
                                    equipmentModel: record.equipmentOriginal?.model,
                                    equipmentLocation: record.equipmentOriginal?.location,
                                    equipmentPurchasePrice: record.equipmentOriginal?.purchasePrice,
                                    equipmentPurchaseDate: record.equipmentOriginal?.purchaseDate,
                                    equipmentCumulativeMaintenanceCost: (record.equipmentOriginal?.repairRecords || []).reduce((s, r) => s + (r.cost || 0), 0),
                                    applicantDepartment: record.department || record.equipmentOriginal?.department || '临床科室',
                                    applicantName: currentUser?.name || '临床工程师',
                                    applicantPhone: currentUser?.phone || '13800000000',
                                    technicalEvaluation: `维修过程中发现该设备严重损毁/配件停产，无继续维修价值，建议报废。工单号: ${record.id}`,
                                    title: `【${record.department || '临床科室'}】${record.equipmentName} 报废技术鉴定申请`
                                  });
                                }}
                                className="px-1.5 py-0.5 bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 rounded text-[11px] font-medium transition cursor-pointer whitespace-nowrap"
                                title="经维修判断无价值，转入报废鉴定审批流"
                              >
                                报废
                              </button>
                            )}
                          </div>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>

      {/* Fixed Footer Pagination */}
      <Pagination
        currentPage={currentPage}
        pageSize={pageSize}
        totalCount={filteredRepairs.length}
        onPageChange={setCurrentPage}
        onPageSizeChange={(sz) => {
          setPageSize(sz);
          setCurrentPage(1);
        }}
      />

      {/* 财务科按月请款与资金筹备模态框 */}
      <MonthlyFinanceReportModal
        isOpen={isFinanceModalOpen}
        onClose={() => setIsFinanceModalOpen(false)}
        equipmentList={equipmentList}
        currentUser={currentUser}
        initialYear="2026"
        initialMonth="08"
        initialScopeMode="cumulative_month_end"
      />

      {/* 临床零修服务单验签与电子凭证模态框 */}
      {selectedSignItem && (
        <ClinicalItemSignModal
          isOpen={Boolean(selectedSignItem)}
          item={selectedSignItem}
          departments={DEFAULT_DEPARTMENTS}
          onClose={() => setSelectedSignItem(null)}
          onSaveSignature={handleSaveSignature}
        />
      )}

      {/* 科室报修跟踪与外协协同流程看板 (5阶段横向时序进度条) */}
      {selectedTrackingRecord && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-xs p-3 sm:p-4 overflow-y-auto">
          <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-4xl overflow-hidden my-auto max-h-[92vh] flex flex-col animate-in fade-in zoom-in-95 duration-200">
            {/* 模态框顶部 Header */}
            <div className="p-4 bg-slate-900 text-white flex items-center justify-between shrink-0">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-indigo-600/30 border border-indigo-500/40 text-indigo-400 flex items-center justify-center font-bold shrink-0">
                  <Clock className="w-5 h-5" />
                </div>
                <div>
                  <div className="flex items-center gap-2 flex-wrap">
                    <h3 className="text-base font-bold text-white">科室报修跟踪与外协协同详情</h3>
                    <span className="px-2 py-0.5 rounded-full text-2xs font-mono bg-indigo-500/20 text-indigo-300 border border-indigo-500/40 font-semibold">
                      {selectedTrackingRecord.id}
                    </span>
                    <span className="px-2 py-0.5 rounded-full text-2xs bg-slate-800 text-slate-300 border border-slate-700">
                      {selectedTrackingRecord.category === 'framework_sporadic' ? '月度框架零修' : '设备常规报修'}
                    </span>
                  </div>
                  <div className="text-xs text-slate-400 mt-0.5 flex items-center gap-2">
                    <span>报修科室: <strong className="text-white font-medium">{selectedTrackingRecord.department}</strong></span>
                    <span>|</span>
                    <span>设备名称: <strong className="text-white font-medium">{selectedTrackingRecord.equipmentName}</strong></span>
                    {selectedTrackingRecord.equipmentSn && (
                      <>
                        <span>|</span>
                        <span>SN: <span className="font-mono text-slate-300">{selectedTrackingRecord.equipmentSn}</span></span>
                      </>
                    )}
                  </div>
                </div>
              </div>

              <button
                type="button"
                onClick={() => setSelectedTrackingRecord(null)}
                className="w-8 h-8 rounded-lg hover:bg-slate-800 text-slate-400 hover:text-white flex items-center justify-center transition cursor-pointer"
                title="关闭"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* 横向流程进度条 (按院内自修 / 外协协同双轨精确展示) */}
            <div className="bg-slate-50/90 border-b border-slate-200 p-4 shrink-0">
              <RepairTrackingTimeline
                order={trackingMatchedOrder}
                equipment={selectedTrackingRecord.equipmentOriginal}
                workOrder={trackingMatchedWorkOrder}
              />
            </div>

            {/* 模态框滚动主体 */}
            <div className="p-4 sm:p-5 overflow-y-auto space-y-4">
              {/* 设备及故障报修简况 */}
              <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-2xs">
                <div className="flex items-center justify-between border-b border-slate-100 pb-2.5 mb-3">
                  <div className="flex items-center gap-2">
                    <Wrench className="w-4 h-4 text-indigo-600" />
                    <h4 className="text-sm font-bold text-slate-900">报修事项与科室诉求</h4>
                  </div>
                  <span className={`px-2 py-0.5 rounded text-xs font-semibold ${
                    selectedTrackingRecord.status === '已完成'
                      ? 'bg-emerald-100 text-emerald-800'
                      : selectedTrackingRecord.status === '处理中'
                      ? 'bg-amber-100 text-amber-800'
                      : 'bg-blue-100 text-blue-800'
                  }`}>
                    {selectedTrackingRecord.status}
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                  <div>
                    <span className="text-slate-400 block text-2xs">报修/服务日期:</span>
                    <span className="font-medium text-slate-800 font-mono">{selectedTrackingRecord.faultDate || '近期'}</span>
                  </div>
                  <div>
                    <span className="text-slate-400 block text-2xs">维保类型:</span>
                    <span className="font-medium text-slate-800">{selectedTrackingRecord.repairType}</span>
                  </div>
                  <div>
                    <span className="text-slate-400 block text-2xs">发生费用:</span>
                    <span className="font-bold text-slate-900 font-mono">￥{(selectedTrackingRecord.cost || 0).toLocaleString()}</span>
                  </div>
                </div>

                <div className="mt-3 p-2.5 bg-slate-50 rounded-lg border border-slate-200/70 text-xs">
                  <span className="font-bold text-slate-700 block mb-1">报修故障描述:</span>
                  <p className="text-slate-600 leading-relaxed">
                    {selectedTrackingRecord.faultDescription || '临床使用中设备报警或异常中断，申请外协工程师驻场检修。'}
                  </p>
                </div>
              </div>

              {/* 外协单位处理进度与阶段性反馈 */}
              <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-2xs">
                <div className="flex items-center justify-between border-b border-slate-100 pb-2.5 mb-3">
                  <div className="flex items-center gap-2">
                    <Building2 className="w-4 h-4 text-indigo-600" />
                    <h4 className="text-sm font-bold text-slate-900">
                      {trackingMatchedOrder ? '外协单位处理进度与技术反馈' : '院内医工处理进度与技术反馈'}
                    </h4>
                  </div>
                  <span className="text-2xs text-slate-400">
                    {trackingMatchedOrder ? '实时外协数据穿透' : '院内调度实时联动'}
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mb-3 text-xs">
                  <div className="p-3 rounded-lg bg-indigo-50/50 border border-indigo-100">
                    <span className="text-2xs text-indigo-700 font-bold block mb-1">
                      {trackingMatchedOrder ? '委外服务商及驻场团队' : '院内责任技术组与工程师'}
                    </span>
                    <p className="text-xs font-bold text-slate-900">
                      {trackingMatchedOrder
                        ? trackingMatchedOrder.vendorName
                        : trackingMatchedWorkOrder?.biomedicalGroup || '医学工程科（院内自修）'}
                    </p>
                    <div className="flex items-center gap-3 mt-1.5 text-2xs text-slate-600">
                      <span className="flex items-center gap-1 font-medium">
                        <UserCheck className="w-3 h-3 text-indigo-600" />
                        {trackingMatchedOrder
                          ? trackingMatchedOrder.vendorContact
                          : trackingMatchedWorkOrder?.assignedEngineerName || selectedTrackingRecord.technician || '待指派工程师'}
                      </span>
                      {(trackingMatchedOrder?.vendorPhone || trackingMatchedWorkOrder?.assignedEngineerPhone) && (
                        <span className="flex items-center gap-1 font-mono">
                          <Phone className="w-3 h-3 text-slate-400" />
                          {trackingMatchedOrder?.vendorPhone || trackingMatchedWorkOrder?.assignedEngineerPhone}
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="p-3 rounded-lg bg-emerald-50/50 border border-emerald-100">
                    <span className="text-2xs text-emerald-800 font-bold block mb-1">
                      {trackingMatchedOrder ? '审定价格与节资' : '维修费用核算'}
                    </span>
                    <div className="flex items-baseline gap-2">
                      <span className="text-base font-bold font-mono text-emerald-950">
                        ￥{(trackingMatchedOrder?.finalNegotiatedPrice || selectedTrackingRecord.cost || 0).toLocaleString()}
                      </span>
                      {trackingMatchedOrder?.savingsAmount ? (
                        <span className="text-2xs font-semibold text-emerald-700">
                          (联合审价节资 ￥{trackingMatchedOrder.savingsAmount.toLocaleString()})
                        </span>
                      ) : null}
                    </div>
                    <p className="text-2xs text-slate-500 mt-1">
                      {trackingMatchedOrder ? '配件保真承诺 · 质保期 180 天' : '院内自修工单 · 零外协服务费'}
                    </p>
                  </div>
                </div>

                {/* 阶段性技术处置结果 */}
                <div className="p-3 rounded-lg bg-slate-50 border border-slate-200/70 text-xs">
                  <div className="flex items-center gap-1.5 font-bold text-slate-800 mb-1">
                    <ShieldCheck className="w-4 h-4 text-emerald-600" />
                    <span>阶段性处理与排查反馈结论:</span>
                  </div>
                  <p className="text-slate-600 leading-relaxed">
                    {selectedTrackingRecord.resolution || trackingMatchedOrder?.completionReport?.repairMeasuresSummary || '现场拆检诊断，定位故障源并完成关键部件更换，仪器自检参数恢复出厂标准，电气安全和性能质控测试合格。'}
                  </p>
                  {selectedTrackingRecord.partsReplaced && (
                    <div className="mt-2 pt-2 border-t border-slate-200 flex items-center gap-2 text-2xs">
                      <span className="font-semibold text-slate-700">更换配件:</span>
                      <span className="font-mono text-indigo-700 bg-white px-1.5 py-0.5 rounded border border-indigo-200 font-bold">
                        {selectedTrackingRecord.partsReplaced}
                      </span>
                      {selectedTrackingRecord.oldPartsReturned && (
                        <span className="text-emerald-700 font-semibold bg-emerald-50 px-1 py-0.5 rounded border border-emerald-200">
                          旧件已双人清点退库
                        </span>
                      )}
                    </div>
                  )}
                </div>
              </div>

              {/* 科室验收复核选项与闭环 */}
              <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-2xs">
                <div className="flex items-center justify-between border-b border-slate-100 pb-2.5 mb-3">
                  <div className="flex items-center gap-2">
                    <FileSignature className="w-4 h-4 text-emerald-600" />
                    <h4 className="text-sm font-bold text-slate-900">科室验收复核与签字确认选项</h4>
                  </div>
                  <span className="text-2xs text-slate-500">临床使用科室权责确认</span>
                </div>

                <div className="p-3 rounded-xl border bg-slate-50/60 border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className={`w-2.5 h-2.5 rounded-full ${
                        selectedTrackingRecord.clinicalReceiveStatus === 'SIGNED' || selectedTrackingRecord.status === '已完成'
                          ? 'bg-emerald-500'
                          : 'bg-amber-500 animate-pulse'
                      }`} />
                      <span className="text-xs font-bold text-slate-800">
                        {selectedTrackingRecord.clinicalReceiveStatus === 'SIGNED' || selectedTrackingRecord.status === '已完成'
                          ? '科室复核确认完毕 · 电子验签通过'
                          : '试机已完成 · 待科室护士长复核签字'}
                      </span>
                    </div>
                    <p className="text-2xs text-slate-500 mt-1">
                      {selectedTrackingRecord.clinicalSignee 
                        ? `签署人: ${selectedTrackingRecord.clinicalSignee} · 时间: ${selectedTrackingRecord.clinicalSignatureTime || selectedTrackingRecord.faultDate || '近期'}`
                        : '经临床科室确认试机运行正常，即可完成全流程归档验收'}
                    </p>
                  </div>

                  <div className="flex items-center gap-2">
                    {/* 若为零修单且未签字，提供一键打开验签凭证弹窗 */}
                    {selectedTrackingRecord.category === 'framework_sporadic' && selectedTrackingRecord.frameworkItem && (
                      <button
                        type="button"
                        onClick={() => {
                          const item = selectedTrackingRecord.frameworkItem!;
                          setSelectedSignItem({
                            ...item,
                            batchId: selectedTrackingRecord.frameworkBatch?.id || '',
                            batchYearMonth: selectedTrackingRecord.frameworkBatch?.yearMonth || '',
                            batchTitle: selectedTrackingRecord.frameworkBatch?.batchTitle || '',
                            vendorName: selectedTrackingRecord.frameworkBatch?.vendorName || '国药器械医工技术服务 (中国) 有限公司'
                          });
                        }}
                        className="px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-xs font-bold transition cursor-pointer flex items-center gap-1.5 shadow-2xs"
                      >
                        <FileSignature className="w-3.5 h-3.5" />
                        <span>{selectedTrackingRecord.clinicalReceiveStatus === 'SIGNED' ? '查阅验签凭单' : '立即复核签字'}</span>
                      </button>
                    )}

                    {/* 查看完整外协协同阳光档案 */}
                    {selectedTrackingRecord.equipmentOriginal && (
                      <button
                        type="button"
                        onClick={() => setShowFullVendorCollabModal(true)}
                        className="px-3 py-1.5 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200 rounded-lg text-xs font-bold transition cursor-pointer flex items-center gap-1.5 shadow-2xs"
                      >
                        <ExternalLink className="w-3.5 h-3.5 text-indigo-600" />
                        <span>外协协同全套档案</span>
                      </button>
                    )}
                  </div>
                </div>
              </div>
            </div>

            {/* 模态框底部操作栏 */}
            <div className="p-3.5 bg-slate-50 border-t border-slate-200 flex items-center justify-between shrink-0">
              <span className="text-2xs text-slate-500">
                各流转节点经由数字指纹与医工内控审计系统加密上链存证
              </span>
              <button
                type="button"
                onClick={() => setSelectedTrackingRecord(null)}
                className="px-4 py-1.5 bg-white border border-slate-200 hover:bg-slate-100 text-slate-700 rounded-lg text-xs font-semibold transition cursor-pointer"
              >
                关闭
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 完整外协协同阳光流转档案抽屉/模态框 */}
      {showFullVendorCollabModal && selectedTrackingRecord?.equipmentOriginal && (
        <div className="fixed inset-0 z-60 flex items-center justify-center bg-slate-900/70 backdrop-blur-xs p-2 sm:p-4 overflow-y-auto">
          <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-5xl overflow-hidden my-auto max-h-[94vh] flex flex-col animate-in fade-in duration-200">
            <div className="p-3.5 bg-slate-900 text-white flex items-center justify-between shrink-0">
              <div className="flex items-center gap-2">
                <Building2 className="w-4.5 h-4.5 text-indigo-400" />
                <h3 className="text-sm font-bold">外协维保阳光协同穿透追溯看板</h3>
              </div>
              <button
                type="button"
                onClick={() => setShowFullVendorCollabModal(false)}
                className="w-7 h-7 rounded-lg hover:bg-slate-800 text-slate-400 hover:text-white flex items-center justify-center transition cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-4 overflow-y-auto flex-1">
              <VendorCollaborationRepairTracker
                equipment={selectedTrackingRecord.equipmentOriginal}
                currentUser={currentUser}
              />
            </div>
          </div>
        </div>
      )}

      {/* 现场报修单据完整详情模态框 */}
      <RepairReportDetailModal
        isOpen={!!selectedRepairDetail}
        onClose={() => setSelectedRepairDetail(null)}
        data={selectedRepairDetail}
        equipmentList={equipmentList}
        currentUser={currentUser}
        onFastDispatch={(device, detailData) => {
          setSelectedRepairDetail(null);
          const targetOrder = liveWorkOrders.find(o => o.id === detailData?.workOrderId || (detailData?.recordNo && o.caoliaoRecordNo === detailData?.recordNo)) || {
            id: detailData?.workOrderId || detailData?.id || `WO-${Date.now().toString().slice(-6)}`,
            equipmentId: device?.id || detailData?.equipmentId || '',
            equipmentName: device?.name || detailData?.equipmentName || '报修设备',
            equipmentModel: device?.model || detailData?.model || '',
            equipmentSn: device?.sn || detailData?.equipmentSn || '',
            department: device?.department || detailData?.department || '临床科室',
            location: device?.location || detailData?.location || '诊疗室现场',
            reporterName: detailData?.reporterName || '临床医护',
            reporterPhone: detailData?.reporterPhone || '',
            reportTime: detailData?.timestamp || detailData?.faultDate || '',
            priority: (detailData?.urgency === 'P1' ? 'P1_CRITICAL' : 'P2_URGENT') as any,
            workOrderType: 'emergency_breakdown' as const,
            faultDescription: detailData?.faultDescription || '临床设备故障现场报修',
            status: 'pending_dispatch' as const,
            biomedicalGroup: '超声与综合诊疗组' as const,
            source: (detailData?.source === 'caoliao' ? 'caoliao' : 'hospital') as any,
            caoliaoRecordNo: detailData?.recordNo,
            photoUrl: detailData?.photoUrl,
            partsReplaced: [],
            totalRepairCost: 0,
            totalDowntimeHours: 0.2,
            slaResponseLimitMinutes: 30,
            slaRepairLimitHours: 4,
            isSlaResponseMet: false,
            isSlaRepairMet: false
          };
          if (onDirectDispatch) {
            onDirectDispatch(targetOrder);
          } else {
            setDirectAssignOrder(targetOrder as any);
          }
        }}
        onViewEquipmentDetail={(device) => {
          setSelectedRepairDetail(null);
          onViewEquipmentDetails?.(device);
        }}
      />

      {/* 现场即时智能派工指派弹窗 (在当前报修处置页面支持预派工、内部讨论与正式派工) */}
      <DispatchAssignModal
        isOpen={Boolean(directAssignOrder)}
        workOrder={directAssignOrder}
        engineers={DEFAULT_BIOMEDICAL_ENGINEERS}
        currentUserName={currentUser?.name || '医工调度中心'}
        currentUserRole={currentUser?.role || '设备科调度员'}
        canDispatch={allowDispatch}
        onClose={() => setDirectAssignOrder(null)}
        onPreDispatch={handleLocalPreDispatch}
        onAddDiscussion={handleLocalAddDiscussion}
        onConfirmDispatch={async (orderId, engineer, notes, dispatchMeta) => {
          try {
            const res = await fetch(`/api/work-orders/${encodeURIComponent(orderId)}/dispatch`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                engineerId: engineer.id,
                engineerName: engineer.name,
                engineerPhone: engineer.phone,
                dispatcherName: currentUser?.name || '医工调度中心',
                authorRole: currentUser?.role || '设备科调度员',
                notes,
                ...(dispatchMeta || {})
              })
            });
            const json = await res.json();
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
            const updatedOrder = (json.success && json.data)
              ? json.data
              : directAssignOrder
                ? {
                    ...directAssignOrder,
                    status: 'dispatched' as const,
                    assignedEngineerId: engineer.id,
                    assignedEngineerName: engineer.name,
                    assignedEngineerPhone: engineer.phone,
                    dispatchNotes: notes,
                    dispatchTime: new Date().toISOString().replace('T', ' ').slice(0, 16),
                    ...(dispatchMeta || {})
                  }
                : null;
            if (updatedOrder) {
              if (!json.vendorCollabOrder && dispatchMeta?.dispatchChannel === 'outsourced' && dispatchMeta.syncToVendorPortal !== false) {
                upsertVendorCollaborationOrder(buildVendorOrderFromWorkOrder(updatedOrder, currentUser?.name || '医工调度中心'));
              }
              setLiveWorkOrders(prev => prev.map(o => o.id === orderId ? updatedOrder : o));
              setDirectAssignOrder(prev => prev && prev.id === orderId ? updatedOrder : prev);
              window.dispatchEvent(new CustomEvent('work_orders_updated'));
              return updatedOrder;
            }
          } catch (e) {
            console.error('Failed to dispatch in RepairLogsView:', e);
          }
        }}
        onNavigateToDispatchTab={(orderId) => {
          setDirectAssignOrder(null);
          if (onNavigateToTab) onNavigateToTab('dispatch');
        }}
        onNavigateToVendorCollab={(vendorOrderId) => {
          setDirectAssignOrder(null);
          window.dispatchEvent(new CustomEvent('medtech:focus-vendor-order', { detail: { vendorOrderId } }));
        }}
        onNavigateToProjectLedger={(projectId) => {
          setDirectAssignOrder(null);
          window.dispatchEvent(new CustomEvent('medtech:focus-project-ledger', { detail: { projectId } }));
        }}
      />
    </div>
  );
};
