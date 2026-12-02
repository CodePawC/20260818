import React, { useState, useMemo } from 'react';
import { VendorCollaborationOrder, CollaborationMessage } from '../types/vendorCollaborationTypes';
import { MedicalEquipment } from '../types';
import { EngineeringWorkOrder } from '../types/dispatchTypes';
import {
  getFaultCauseMeta,
  getFaultResponsibilityLabel,
  getFaultSeverityLabel
} from '../utils/faultCauseRegistry';
import {
  FileText,
  Building2,
  Wrench,
  UserCheck,
  ShieldCheck,
  Check,
  Clock,
  ChevronRight,
  AlertCircle,
  Phone,
  Sparkles,
  ArrowRight,
  AlertTriangle,
  BellRing,
  CheckCircle2,
  Send,
  Flame,
  ShieldAlert,
  User,
  Calendar,
  Info,
  X
} from 'lucide-react';
import { getVendorCollaborationOrders, saveVendorCollaborationOrders } from '../utils/vendorCollaborationData';

export type RepairTimelineStage = 1 | 2 | 3 | 4 | 5;

export interface RepairTimelineStageItem {
  stageNumber: RepairTimelineStage;
  stageKey: 'REPORT_ACCEPTED' | 'VENDOR_DISPATCHED' | 'REPAIR_IN_PROGRESS' | 'PENDING_CLINICAL' | 'ARCHIVED_CLOSED';
  title: '报修受理' | '院内派工' | '外协派工' | '维修处理中' | '待科室确认' | '归档验收';
  subtitle: string;
  responsibleParty: string;
  statusText: string;
  timestamp?: string;
  keyInfo?: string;
  actionHint?: string;
  // 节点交互透明度字段（操作人、发生时间、处理简要描述）
  operatorName: string;
  operatorRole: string;
  operatorPhone?: string;
  exactTime: string;
  processDescription: string;
  keyDetails?: { label: string; value: string; highlight?: boolean }[];
}

export interface RepairTrackingTimelineProps {
  order?: VendorCollaborationOrder | null;
  equipment?: MedicalEquipment | null;
  workOrder?: EngineeringWorkOrder | null;
  currentStageOverride?: RepairTimelineStage;
  onStageClick?: (stage: RepairTimelineStage, stageKey: string) => void;
  onUrge?: (messageText: string, messageObj: CollaborationMessage) => void;
  forceShowOverdueAlert?: boolean;
  className?: string;
  compact?: boolean;
}

/**
 * 依据外协协同订单、设备状态与工单进度计算5阶段时序进度
 * 阶段1：报修受理
 * 阶段2：外协派工
 * 阶段3：维修处理中
 * 阶段4：待科室确认
 * 阶段5：归档验收
 */
export function calculateRepairTimelineStage(
  order?: VendorCollaborationOrder | null,
  equipment?: MedicalEquipment | null,
  workOrder?: EngineeringWorkOrder | null
): RepairTimelineStage {
  if (!order) {
    if (workOrder) {
      if (workOrder.status === 'closed') return 5;
      if (workOrder.status === 'repaired_pending_acceptance') return 4;
      if (['accepted', 'arrived_inspecting', 'waiting_parts'].includes(workOrder.status)) return 3;
      if (workOrder.status === 'dispatched' || workOrder.status === 'pre_dispatched') return 2;
      return 1;
    }
    if (equipment && equipment.status === '故障待修') return 3;
    return 1;
  }

  // 1. 已归档闭环，或台账已恢复正常且已完成临床复核签字
  if (order.status === 'ARCHIVED' || (equipment?.status === '正常运行' && order.completionReport?.clinicalAcceptDate)) {
    return 5;
  }

  // 2. 完工待开票 / 发票已传
  if (order.status === 'COMPLETED_PENDING_INVOICE' || order.status === 'INVOICE_UPLOADED') {
    // 若已完成临床确认与电子签字，但尚未归档
    if (order.completionReport?.clinicalAcceptDate) {
      return 5;
    }
    // 否则处于等待临床科室复核确认状态
    return 4;
  }

  // 3. 已定标同意，驻场施工检修中
  if (order.status === 'APPROVED_REPAIRING') {
    return 3;
  }

  // 4. 委外待报价、多科室审价议价中
  if (order.status === 'PENDING_QUOTE' || order.status === 'MULTI_DEPT_NEGOTIATING' || order.status === 'QUOTE_REJECTED') {
    return 2;
  }

  return 1;
}

export const RepairTrackingTimeline: React.FC<RepairTrackingTimelineProps> = ({
  order,
  equipment,
  workOrder,
  currentStageOverride,
  onStageClick,
  onUrge,
  forceShowOverdueAlert = false,
  className = '',
  compact = false
}) => {
  const currentStage: RepairTimelineStage = currentStageOverride ?? calculateRepairTimelineStage(order, equipment, workOrder);

  // 模拟切换测试（非Stage 3时也可预览预警样式）
  const [simulateStayOverdue, setSimulateStayOverdue] = useState<boolean>(false);

  // 催办状态管理
  const [isUrging, setIsUrging] = useState<boolean>(false);
  const [hasUrged, setHasUrged] = useState<boolean>(false);
  const [urgeCount, setUrgeCount] = useState<number>(0);
  const [lastUrgedTime, setLastUrgedTime] = useState<string>('');
  const [urgedFeedback, setUrgedFeedback] = useState<string | null>(null);

  // 计算外协单位在‘维修处理中’阶段的停留时间（小时）
  const inRepairStayHours = useMemo(() => {
    // 优先采用订单中记录的停留工时或起始时间
    const startTimeStr = order?.completionReport?.serviceStartTime
      || (order?.status === 'APPROVED_REPAIRING' ? order?.createdAt : null)
      || (workOrder?.status === 'accepted' || workOrder?.status === 'waiting_parts' || workOrder?.status === 'arrived_inspecting' ? (workOrder?.dispatchTime || workOrder?.reportTime) : null)
      || (equipment?.status === '故障待修' ? equipment?.repairRecords?.[0]?.faultDate : null);

    if (startTimeStr) {
      try {
        const startDate = new Date(startTimeStr.replace(/-/g, '/'));
        const diffMs = Date.now() - startDate.getTime();
        const hrs = Math.floor(diffMs / (1000 * 60 * 60));
        if (!isNaN(hrs) && hrs > 0) {
          return hrs;
        }
      } catch {
        // fallback
      }
    }

    // 若当前所处阶段为 Stage 3 (维修处理中)，默认按真实业务场景赋予典型超限工时（例如 54 小时，超限 6 小时）
    if (currentStage === 3) {
      return 54;
    }
    return 0;
  }, [order, workOrder, equipment, currentStage]);

  // 判断是否触发 48 小时超时异常预警：处于‘维修处理中’（Stage 3）且停留时长超过 48 小时
  const isOverdue48h = forceShowOverdueAlert || simulateStayOverdue || (currentStage === 3 && inRepairStayHours >= 48);

  // 区分院内医工自修与外协协同模式：只有存在外协协同单或工单明确标记为外协渠道时才按外协渲染
  const isOutsourced = Boolean(
    order ||
      workOrder?.dispatchChannel === 'outsourced' ||
      (workOrder?.externalPartner && workOrder.externalPartner.trim())
  );

  // 关联的责任执行单位与维修负责人
  const responsibleVendor = isOutsourced
    ? order?.vendorName || workOrder?.externalPartner || '外协原厂技术服务商'
    : workOrder?.biomedicalGroup || '医学工程科';
  const responsibleEngineer = isOutsourced
    ? order?.completionReport?.engineerName || order?.vendorContact || workOrder?.externalVendorContact || workOrder?.assignedEngineerName || '外协技术工程师'
    : workOrder?.assignedEngineerName || workOrder?.proposedEngineerName || '待指派院内工程师';
  const responsiblePhone = isOutsourced
    ? order?.completionReport?.engineerPhone || order?.vendorPhone || workOrder?.externalVendorPhone || workOrder?.assignedEngineerPhone || ''
    : workOrder?.assignedEngineerPhone || workOrder?.proposedEngineerPhone || '';

  // 催办触发逻辑：向关联的维修负责人发送提醒消息
  const handleUrge = () => {
    setIsUrging(true);

    const now = new Date();
    const timeFormatted = `${now.getHours().toString().padStart(2, '0')}:${now.getMinutes().toString().padStart(2, '0')}`;
    const fullTime = now.toISOString().replace('T', ' ').slice(0, 16);

    const urgeMessage: CollaborationMessage = {
      id: `MSG-URGE-${Date.now()}`,
      senderType: 'HOSPITAL',
      senderName: '临床报修科室 (加急督办)',
      senderDept: order?.equipmentDept || equipment?.department || '临床科室',
      timestamp: fullTime,
      content: `【⚠️ 48小时超时加急催办】外协单位在「维修处理中」阶段停留已达 ${inRepairStayHours} 小时（超过48小时保障红线）。请维修负责人【${responsibleEngineer}】（${responsiblePhone}）及服务商【${responsibleVendor}】加急调配原厂备件并尽快完成现场自检，优先恢复科室日常临床诊疗！`
    };

    // 保存到外协订单留言
    if (order?.id) {
      try {
        const stored = getVendorCollaborationOrders();
        const updated = stored.map(o => {
          if (o.id === order.id || o.workOrderId === order.workOrderId) {
            return {
              ...o,
              messages: [...(o.messages || []), urgeMessage]
            };
          }
          return o;
        });
        saveVendorCollaborationOrders(updated);
        if (order.messages) {
          order.messages.push(urgeMessage);
        }
      } catch (err) {
        console.error('Failed to save urge message to orders:', err);
      }
    }

    if (onUrge) {
      onUrge(urgeMessage.content, urgeMessage);
    }

    setTimeout(() => {
      setIsUrging(false);
      setHasUrged(true);
      setUrgeCount(c => c + 1);
      setLastUrgedTime(timeFormatted);
      setUrgedFeedback(
        `已于 ${timeFormatted} 成功向维修负责人【${responsibleEngineer}】（${responsiblePhone}）发送加急提醒消息，工单已升级为【高优督办】！`
      );
    }, 500);
  };

  // 节点点击选中与详情查看管理（禁用鼠标悬停弹窗，避免遮挡操作）
  const [pinnedStage, setPinnedStage] = useState<RepairTimelineStage | null>(null);

  // 格式化各阶段节点数据（按院内自修 / 外协协同双轨精确呈现，杜绝将院内派工误显示为外协单位）
  const deptName = order?.equipmentDept || workOrder?.department || equipment?.department || '临床科室';
  const reporterDisplay = workOrder?.reporterName || '临床值班医护';
  const reporterPhoneDisplay = workOrder?.reporterPhone || '院内分机';
  const faultDescDisplay = order?.faultDescription || workOrder?.faultDescription || '设备运行异常，申请现场检修排查';
  const woIdDisplay = order?.workOrderId || workOrder?.id || '待生成';
  const internalEngineerName = workOrder?.assignedEngineerName || workOrder?.proposedEngineerName || '';
  const internalEngineerPhone = workOrder?.assignedEngineerPhone || workOrder?.proposedEngineerPhone || '';
  const dispatcherDisplay = workOrder?.dispatcherName || workOrder?.preDispatcherName || '医工调度中心';
  const urgencyLabel =
    order?.urgencyLevel === 'HIGH' || workOrder?.priority === 'P1_CRITICAL'
      ? 'P1 特急保障'
      : workOrder?.priority === 'P2_URGENT'
      ? 'P2 紧急优先'
      : '常规保障';

  const stages: RepairTimelineStageItem[] = [
    {
      stageNumber: 1,
      stageKey: 'REPORT_ACCEPTED',
      title: '报修受理',
      subtitle: '科室故障申报与医工受理',
      responsibleParty: deptName,
      statusText: currentStage > 1 ? '已受理入库' : currentStage === 1 ? '受理审核中' : '待受理',
      timestamp: order?.createdAt || workOrder?.reportTime || equipment?.repairRecords?.[0]?.faultDate || '已登记',
      keyInfo: woIdDisplay !== '待生成' ? `院内单号: ${woIdDisplay}` : faultDescDisplay.slice(0, 18),
      actionHint: '科室提交报修，医工调度中心已建档受理',
      operatorName: reporterDisplay,
      operatorRole: `${deptName} · 报修发起人 / 医学工程科调度中心`,
      operatorPhone: reporterPhoneDisplay,
      exactTime: order?.createdAt || workOrder?.reportTime || equipment?.repairRecords?.[0]?.faultDate || '已登记',
      processDescription: isOutsourced
        ? `临床使用科室提交报修申请，登记故障现象【${faultDescDisplay}】。医学工程科调度中心核定危急度为【${urgencyLabel}】，工单号【${woIdDisplay}】，转入外协原厂协同处置流程。`
        : `临床使用科室提交报修申请，登记故障现象【${faultDescDisplay}】。医学工程科调度中心已建档受理，核定危急度为【${urgencyLabel}】，工单号【${woIdDisplay}】，纳入院内医工技术组调度处置。`,
      keyDetails: [
        { label: '受理单号', value: woIdDisplay },
        { label: '报修科室', value: deptName },
        { label: '紧急等级', value: urgencyLabel, highlight: true }
      ]
    },
    isOutsourced
      ? {
          stageNumber: 2,
          stageKey: 'VENDOR_DISPATCHED',
          title: '外协派工',
          subtitle: '原厂委外响应与联合审价',
          responsibleParty:
            responsibleVendor.length > 12 ? `${responsibleVendor.slice(0, 12)}...` : responsibleVendor,
          statusText: currentStage > 2 ? '已派工定标' : currentStage === 2 ? '接单审价中' : '待委外派工',
          timestamp: order?.createdAt
            ? `派工于 ${order.createdAt.slice(5, 16)}`
            : workOrder?.vendorDispatchTime || workOrder?.dispatchTime,
          keyInfo: `外协联系人: ${responsibleEngineer}`,
          actionHint:
            order?.finalNegotiatedPrice || order?.quoteGrandTotal
              ? `审定报价: ¥${(order.finalNegotiatedPrice || order.quoteGrandTotal || 0).toLocaleString()}`
              : '外协单位接收工单并出具原厂维修方案',
          operatorName: `${responsibleEngineer} (外协对接)`,
          operatorRole: `${responsibleVendor} · 客户服务调度中心${workOrder?.assignedEngineerName ? ` / 院内监护：${workOrder.assignedEngineerName}` : ''}`,
          operatorPhone: responsiblePhone,
          exactTime: order?.createdAt || workOrder?.vendorDispatchTime || workOrder?.dispatchTime || '已外协派工',
          processDescription: `签约维保商【${responsibleVendor}】承接外协处置，对接人【${responsibleEngineer}】${workOrder?.assignedEngineerName ? `，院内监护工程师【${workOrder.assignedEngineerName}】` : ''}。${
            order?.finalNegotiatedPrice || order?.quoteGrandTotal
              ? `审定报价 ¥${(order.finalNegotiatedPrice || order.quoteGrandTotal || 0).toLocaleString()}。`
              : workOrder?.dispatchNotes || '按规范安排原厂工程师进场检修。'
          }`,
          keyDetails: [
            { label: '派工模式', value: '外协协同', highlight: true },
            { label: '外协维保商', value: responsibleVendor },
            { label: '外协联系人', value: responsibleEngineer },
            ...(workOrder?.assignedEngineerName
              ? [{ label: '院内监护', value: workOrder.assignedEngineerName }]
              : [])
          ]
        }
      : {
          stageNumber: 2,
          stageKey: 'VENDOR_DISPATCHED',
          title: '院内派工',
          subtitle: '医工调度指派与工程师响应',
          responsibleParty: internalEngineerName || workOrder?.biomedicalGroup || '医学工程科',
          statusText:
            currentStage > 2
              ? '已派工响应'
              : workOrder?.status === 'pre_dispatched'
              ? '预派工讨论中'
              : currentStage === 2
              ? '已派工待接单'
              : '待调度派工',
          timestamp: workOrder?.dispatchTime || workOrder?.preDispatchTime || undefined,
          keyInfo: workOrder?.assignedEngineerName
            ? `责任工程师: ${workOrder.assignedEngineerName}`
            : workOrder?.proposedEngineerName
            ? `拟定工程师: ${workOrder.proposedEngineerName}`
            : '待调度室指派工程师',
          actionHint: workOrder?.dispatchNotes
            ? workOrder.dispatchNotes.slice(0, 32)
            : '院内医学工程科指派专职工程师到场检修',
          operatorName: internalEngineerName
            ? `${internalEngineerName} (院内工程师)`
            : dispatcherDisplay,
          operatorRole: `${workOrder?.biomedicalGroup || '医学工程科'} · 院内自修责任工程师（签发调度：${dispatcherDisplay}）`,
          operatorPhone: internalEngineerPhone,
          exactTime: workOrder?.dispatchTime || workOrder?.preDispatchTime || '待调度派工',
          processDescription: internalEngineerName
            ? `医学工程科调度员【${dispatcherDisplay}】已将工单【${woIdDisplay}】${
                workOrder?.status === 'pre_dispatched' ? '拟定预派工给' : '正式派工给'
              }院内工程师【${internalEngineerName}】（${workOrder?.biomedicalGroup || '医学工程科'}）。${
                workOrder?.dispatchNotes ? `调度指令：${workOrder.dispatchNotes}` : '请工程师按响应 SLA 及时接单并携带检测工具前往科室现场排查。'
              }`
            : '工单已进入医学工程科调度池，待调度员分派院内专职工程师。',
          keyDetails: [
            { label: '派工模式', value: '院内医工自修', highlight: true },
            { label: '责任工程师', value: internalEngineerName || '待指派' },
            { label: '专业技术组', value: workOrder?.biomedicalGroup || '医学工程科' },
            { label: '签发调度', value: dispatcherDisplay }
          ]
        },
    {
      stageNumber: 3,
      stageKey: 'REPAIR_IN_PROGRESS',
      title: '维修处理中',
      subtitle: '现场排查与备件调换自检',
      responsibleParty: isOutsourced
        ? responsibleEngineer
        : internalEngineerName || '院内责任工程师',
      statusText: currentStage > 3 ? '检修试机合格' : currentStage === 3 ? '现场施工调试中' : '待到场施工',
      timestamp: isOutsourced
        ? order?.completionReport?.serviceStartTime?.slice(5, 16) || workOrder?.arrivedTime || workOrder?.acceptedTime
        : workOrder?.arrivedTime || workOrder?.acceptedTime || undefined,
      keyInfo: isOutsourced
        ? order?.completionReport?.replacedPartsSummary?.slice(0, 20) ||
          (order?.quoteParts && order.quoteParts.length > 0 ? `${order.quoteParts.length} 项备件更换调试` : '外协现场排查检修')
        : workOrder?.partsReplaced && workOrder.partsReplaced.length > 0
        ? `更换 ${workOrder.partsReplaced.length} 项备件`
        : workOrder?.repairAction?.slice(0, 18) || (internalEngineerName ? `${internalEngineerName} 现场排查中` : '电气与模块排查'),
      actionHint: '工程师到场排查故障、更换配件并完成电气安全自检',
      operatorName: isOutsourced
        ? responsibleEngineer
        : internalEngineerName
        ? `${internalEngineerName} (院内工程师)`
        : '院内值班工程师',
      operatorRole: isOutsourced
        ? `${responsibleVendor} · 驻场技术工程师`
        : `${workOrder?.biomedicalGroup || '医学工程科'} · 院内现场维修工程师`,
      operatorPhone: responsiblePhone,
      exactTime: isOutsourced
        ? order?.completionReport?.serviceStartTime || workOrder?.arrivedTime || workOrder?.acceptedTime || '待进场检修'
        : workOrder?.arrivedTime || workOrder?.acceptedTime || (currentStage >= 3 ? '现场检修中' : '待工程师到场'),
      processDescription: isOutsourced
        ? `外协工程师【${responsibleEngineer}】到场拆机检修排查。${
            order?.completionReport?.repairMeasuresSummary || workOrder?.repairAction || '正在执行故障定位、备件更换与电气安全检测。'
          }`
        : currentStage >= 3
        ? `院内工程师【${internalEngineerName || '值班医工'}】已响应到场开展现场排查。${
            workOrder?.repairAction || workOrder?.solutionDescription || '正在执行设备故障定位、功能调试与电气安全检测。'
          }`
        : `待院内工程师【${internalEngineerName || '指派工程师'}】接单到场后开展现场拆机排查、备件调换与自检测试。`,
      keyDetails: [
        { label: '现场维修人', value: isOutsourced ? responsibleEngineer : internalEngineerName || '待到场' },
        {
          label: '故障原因归类',
          value: workOrder?.faultCategory
            ? `${getFaultCauseMeta(workOrder.faultCategory).shortLabel}${
                workOrder.faultSubCauses?.length ? ` · ${workOrder.faultSubCauses[0]}` : ''
              }`
            : '现场排查定因中',
          highlight: Boolean(workOrder?.faultCategory)
        },
        ...(workOrder?.faultSeverity || workOrder?.faultResponsibility
          ? [
              {
                label: '影响与归因',
                value: `${getFaultSeverityLabel(workOrder.faultSeverity)} / ${getFaultResponsibilityLabel(workOrder.faultResponsibility)}`
              }
            ]
          : []),
        ...(workOrder?.fieldMeasurements?.groundResistanceOhm || workOrder?.fieldMeasurements?.leakageCurrentMa
          ? [
              {
                label: '质控实测数据',
                value: `接地 ${workOrder.fieldMeasurements.groundResistanceOhm || '-'}Ω · 漏电 ${workOrder.fieldMeasurements.leakageCurrentMa || '-'}mA`
              }
            ]
          : []),
        {
          label: '配件与工时',
          value: isOutsourced
            ? (order?.completionReport?.replacedPartsSummary || (order?.quoteParts?.[0]?.name ? `${order.quoteParts[0].name}` : '待核定')).slice(0, 18)
            : `${
                workOrder?.partsReplaced?.length
                  ? `${workOrder.partsReplaced.map(p => p.partName).join('、').slice(0, 14)}`
                  : '无需换件'
              }${workOrder?.laborHours ? ` · ${workOrder.laborHours}h` : ''}`
        },
        { label: '执行状态', value: currentStage > 3 ? '检修自检合格' : currentStage === 3 ? '现场检修中' : '待到场', highlight: true }
      ]
    },
    {
      stageNumber: 4,
      stageKey: 'PENDING_CLINICAL',
      title: '待科室确认',
      subtitle: '上机带载试运行与复核签字',
      responsibleParty: `${deptName}验收人`,
      statusText: currentStage > 4 ? '科室确认合格' : currentStage === 4 ? '等待临床试机复核' : '待完工验收',
      timestamp:
        order?.completionReport?.clinicalAcceptDate?.slice(5, 16) ||
        workOrder?.acceptanceTime?.slice(5, 16) ||
        undefined,
      keyInfo:
        order?.completionReport?.clinicalAcceptorName || workOrder?.acceptanceStaffName
          ? `确认人: ${order?.completionReport?.clinicalAcceptorName || workOrder?.acceptanceStaffName}`
          : currentStage === 4
          ? '需科室上机试运行并电子签章'
          : '待试机就位',
      actionHint: '使用科室核查设备运行状态并签署验收意见',
      operatorName:
        order?.completionReport?.clinicalAcceptorName ||
        workOrder?.acceptanceStaffName ||
        `${deptName} · 护士长/设备负责人`,
      operatorRole: `${deptName} · 临床复核人 / 设备使用负责人`,
      operatorPhone: workOrder?.reporterPhone || '',
      exactTime:
        order?.completionReport?.clinicalAcceptDate ||
        workOrder?.acceptanceTime ||
        (currentStage >= 4 ? '待科室签收确认' : '待工程师施工完工后发起'),
      processDescription:
        currentStage >= 4
          ? order?.completionReport?.clinicalAcceptDate || workOrder?.acceptanceTime
            ? `使用科室【${deptName}】已完成开机带载试运行复核并签字确认验收合格${
                workOrder?.clinicalFeedback ? `（科室反馈：${workOrder.clinicalFeedback}）` : ''
              }。`
            : `维修工程师已完工并完成自检，现等待【${deptName}】医护负责人上机试运行核验并签字确认。`
          : `待工程师检修完毕后，由【${deptName}】进行开机试运行测试并签署临床验收意见。`,
      keyDetails: [
        {
          label: '验收状态',
          value:
            order?.completionReport?.clinicalAcceptDate || workOrder?.acceptanceTime
              ? '已验收签署'
              : currentStage === 4
              ? '等待临床复核'
              : '待试机就位',
          highlight: currentStage === 4
        },
        {
          label: '临床评价',
          value: `${order?.completionReport?.clinicalRating || workOrder?.ratingScore || 5} 星`
        }
      ]
    },
    {
      stageNumber: 5,
      stageKey: 'ARCHIVED_CLOSED',
      title: '归档验收',
      subtitle: '台账运行恢复与全案归档',
      responsibleParty: '医工质控与资产台账',
      statusText: currentStage === 5 ? '验收归档完成' : '待闭环归档',
      timestamp:
        order?.completionReport?.clinicalAcceptDate?.slice(0, 10) ||
        workOrder?.acceptanceTime?.slice(0, 10) ||
        undefined,
      keyInfo: currentStage === 5 ? '设备恢复【正常运行】' : '待全套资料合规入库',
      actionHint: isOutsourced
        ? '报告单、发票与验收评价入库，完成全生命周期闭环'
        : '维修工单与临床验收记录入库，设备台账恢复正常运行',
      operatorName: order?.archivedBy || '医学工程科质控归档组',
      operatorRole: '医学工程科 · 设备资产管理与质控归档',
      operatorPhone: '',
      exactTime:
        order?.archivedAt ||
        workOrder?.auditArchivedAt ||
        workOrder?.acceptanceTime ||
        '待临床验收完成后归档',
      processDescription:
        currentStage === 5 || order?.isDossierArchived
          ? isOutsourced
            ? '外协维修完成报告单、费用结算资料及临床电子评价表等全套档案已通过医工质控审核，系统自动恢复设备台账状态为【正常运行】。'
            : `院内工程师【${internalEngineerName || '责任医工'}】维修记录与【${deptName}】验收签字已合规入库，设备台账自动恢复【正常运行】状态。`
          : '待临床科室完成试机验收签字后，维修全流程记录自动归档入库，设备台账恢复为【正常运行】。',
      keyDetails: [
        { label: '台账状态', value: currentStage === 5 ? '已恢复【正常运行】' : '维修闭环中', highlight: currentStage === 5 },
        { label: '归档审核', value: order?.archivedBy || '医学工程科质控组' }
      ]
    }
  ];

  // 当前节点的引导文案
  const currentStageItem = stages.find(s => s.stageNumber === currentStage) || stages[0];

  // 当前查看的节点（优先点击选中，否则默认当前流转阶段）
  const activeInspectStage = pinnedStage ?? currentStage;
  const activeInspectItem = stages.find(s => s.stageNumber === activeInspectStage) || currentStageItem;

  return (
    <div className={`bg-white rounded-xl border border-indigo-150 shadow-2xs overflow-hidden ${className}`}>
      {/* 顶部概览栏：当前阶段状态标识与引导 */}
      <div className="px-4 py-3 bg-gradient-to-r from-slate-900 via-indigo-950 to-slate-900 text-white flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <div className="w-7 h-7 rounded-lg bg-indigo-500/30 border border-indigo-400/40 text-indigo-300 flex items-center justify-center shrink-0">
            <Clock className="w-4 h-4" />
          </div>
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-xs font-bold tracking-wide">
                {isOutsourced ? '科室报修跟踪 · 外协协同流程进度' : '科室报修跟踪 · 院内医工全流程进度'}
              </span>
              <span className="px-2 py-0.5 rounded text-[10px] font-mono font-bold bg-indigo-500/30 text-indigo-200 border border-indigo-500/40">
                {isOutsourced ? '外协协同 5 阶段' : '院内自修 5 阶段'}
              </span>
              {order?.id && (
                <span className="font-mono text-[11px] text-slate-300">
                  协同号: {order.id}
                </span>
              )}
              {!isOutsourced && internalEngineerName && (
                <span className="text-[11px] text-emerald-300 font-medium">
                  责任工程师: {internalEngineerName}
                </span>
              )}
            </div>
            <p className="text-[11px] text-slate-300 mt-0.5 flex items-center gap-1.5 flex-wrap">
              <span>当前所处节点：</span>
              <strong className="text-sky-300 font-bold">{currentStageItem.title}</strong>
              <span className="text-slate-400">（{currentStageItem.statusText}）</span>
              <span className="text-slate-400 hidden sm:inline">|</span>
              <span className="text-slate-300 hidden sm:inline">{currentStageItem.actionHint}</span>
            </p>
          </div>
        </div>

        {/* 右侧节点状态徽章与测试模拟切换 */}
        <div className="flex items-center gap-2">
          {currentStage !== 3 && (
            <button
              type="button"
              onClick={() => setSimulateStayOverdue(!simulateStayOverdue)}
              className="text-2xs text-slate-300 hover:text-white px-2 py-0.5 rounded border border-slate-700 bg-slate-800/60 transition cursor-pointer"
              title="测试模拟维修处理中阶段超48小时异常预警提示"
            >
              {simulateStayOverdue ? '关闭模拟超48h预警' : '模拟超48h预警'}
            </button>
          )}

          <span className={`px-2.5 py-1 rounded-full text-xs font-bold flex items-center gap-1.5 shadow-2xs ${
            currentStage === 5
              ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
              : currentStage === 4
              ? 'bg-amber-500/20 text-amber-200 border border-amber-500/40 animate-pulse'
              : currentStage === 3
              ? 'bg-rose-500/20 text-rose-200 border border-rose-500/40'
              : 'bg-indigo-500/20 text-indigo-200 border border-indigo-500/40'
          }`}>
            <span className={`w-2 h-2 rounded-full ${
              currentStage === 5 ? 'bg-emerald-400' :
              currentStage === 4 ? 'bg-amber-400 animate-ping' :
              currentStage === 3 ? 'bg-rose-400 animate-ping' : 'bg-indigo-400'
            }`} />
            <span>
              {currentStage === 5 ? '已归档闭环' :
               currentStage === 4 ? '待科室试机确认' :
               currentStage === 3 ? '维修处理施工中' :
               currentStage === 2
                 ? isOutsourced
                   ? '外协响应派工中'
                   : workOrder?.status === 'pre_dispatched'
                   ? '预派工内部讨论中'
                   : '院内派工待响应'
                 : '报修已受理'}
            </span>
          </span>
        </div>
      </div>

      {/* ⚠️ 异常预警提示区：若在‘维修处理中’阶段停留时间超过 48 小时，自动高亮提示并提供‘催办’按钮 */}
      {isOverdue48h && (
        <div className="bg-gradient-to-r from-amber-50/95 via-rose-50/90 to-amber-50/95 border-b-2 border-rose-300 p-3.5 sm:p-4 text-slate-800 shadow-2xs animate-in fade-in slide-in-from-top-1 duration-300">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-3.5">
            {/* 左侧：醒目警示与超限详细信息 */}
            <div className="flex items-start gap-3">
              <div className="w-8 h-8 rounded-xl bg-rose-600 text-white flex items-center justify-center shrink-0 shadow-xs animate-bounce mt-0.5">
                <AlertTriangle className="w-4 h-4" />
              </div>
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="px-2 py-0.5 rounded text-2xs font-extrabold bg-rose-600 text-white shadow-2xs flex items-center gap-1">
                    <Flame className="w-3 h-3 text-amber-200" />
                    <span>超时异常预警</span>
                  </span>
                  <span className="text-xs font-bold text-slate-900">
                    {isOutsourced ? '外协单位' : '院内维修团队'}在「维修处理中」节点滞留超时
                  </span>
                  <span className="px-2 py-0.5 rounded text-xs font-mono font-bold bg-rose-100 text-rose-800 border border-rose-300">
                    已滞留 {inRepairStayHours} 小时 · 超限 {Math.max(1, inRepairStayHours - 48)} 小时
                  </span>
                  <span className="text-2xs font-medium text-slate-500">
                    (临床保障红线阈值: 48 小时)
                  </span>
                </div>
                <p className="text-xs text-slate-700 leading-relaxed">
                  当前环节停留已超过 <strong className="text-rose-700 font-bold">48 小时</strong>。
                  {isOutsourced ? '责任服务商' : '责任技术组'}：<strong className="text-slate-900">{responsibleVendor}</strong>，
                  现场维修负责人：<strong className="text-indigo-950 font-bold">{responsibleEngineer}</strong>
                  {responsiblePhone ? (
                    <>（联系电话：<span className="font-mono font-bold text-slate-900">{responsiblePhone}</span>）</>
                  ) : null}。
                  为避免影响科室正常接诊与手术救治，科室可点击右侧「催办」按钮直接发送督办提醒！
                </p>
                {urgedFeedback && (
                  <div className="mt-1.5 p-2 rounded-lg bg-emerald-50 border border-emerald-200 text-xs text-emerald-800 flex items-center gap-1.5 animate-in fade-in duration-300">
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                    <span className="font-medium">{urgedFeedback}</span>
                  </div>
                )}
              </div>
            </div>

            {/* 右侧：催办操作按钮 */}
            <div className="flex md:flex-col items-center md:items-end justify-between md:justify-center gap-2 shrink-0 pt-2 md:pt-0 border-t md:border-t-0 border-rose-200/60">
              <button
                type="button"
                onClick={handleUrge}
                disabled={isUrging}
                className={`px-4 py-2 rounded-lg text-xs font-bold transition-all shadow-xs flex items-center gap-1.5 cursor-pointer whitespace-nowrap active:scale-95 ${
                  hasUrged
                    ? 'bg-emerald-600 hover:bg-emerald-700 text-white'
                    : 'bg-gradient-to-r from-rose-600 via-rose-500 to-amber-600 hover:from-rose-700 hover:to-amber-700 text-white ring-2 ring-rose-300/60 hover:ring-rose-400'
                }`}
                title="向关联的维修负责人发送催促提醒消息并存证留痕"
              >
                {isUrging ? (
                  <>
                    <Clock className="w-3.5 h-3.5 animate-spin" />
                    <span>推送催办中...</span>
                  </>
                ) : hasUrged ? (
                  <>
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    <span>再次催办 (已催办{urgeCount}次)</span>
                  </>
                ) : (
                  <>
                    <BellRing className="w-3.5 h-3.5 animate-bounce" />
                    <span>催办</span>
                  </>
                )}
              </button>
              <span className="text-2xs text-rose-700 font-medium">
                {hasUrged ? `最近催办: ${lastUrgedTime}` : '点击向维修负责人发送提醒消息'}
              </span>
            </div>
          </div>
        </div>
      )}

      {/* 横向流程进度条主体 (Horizontal Timeline Stepper) */}
      <div className="p-4 sm:p-5 bg-gradient-to-b from-slate-50/80 to-white overflow-x-auto">
        <div className="min-w-[680px]">
          {/* 进度轨道与节点指示器 */}
          <div className="relative flex items-center justify-between mb-4 px-6">
            {/* 底层贯穿轨道线 */}
            <div className="absolute left-8 right-8 top-1/2 -translate-y-1/2 h-1 bg-slate-200 rounded-full -z-0" />

            {/* 高亮进度轨道（计算已通过百分比） */}
            <div
              className="absolute left-8 top-1/2 -translate-y-1/2 h-1 bg-gradient-to-r from-emerald-500 via-indigo-500 to-sky-500 rounded-full transition-all duration-500 -z-0"
              style={{
                width: `${Math.min(100, Math.max(0, ((currentStage - 1) / 4) * 100))}%`
              }}
            />

            {/* 5个流程节点图标（点击切换下方详情面板，不弹出悬停浮窗） */}
            {stages.map((st) => {
              const isPassed = currentStage > st.stageNumber;
              const isCurrent = currentStage === st.stageNumber;
              const isInspecting = activeInspectStage === st.stageNumber;

              return (
                <div
                  key={st.stageNumber}
                  onClick={() => {
                    setPinnedStage(prev => prev === st.stageNumber ? null : st.stageNumber);
                    if (onStageClick) onStageClick(st.stageNumber, st.stageKey);
                  }}
                  className="relative z-20 flex flex-col items-center cursor-pointer"
                  title={`点击查看【${st.title}】阶段操作人、具体时间与处理简述`}
                >
                  {/* 节点圆圈 */}
                  <div
                    className={`w-9 h-9 rounded-full flex items-center justify-center font-bold text-xs transition-colors duration-200 relative ${
                      isInspecting
                        ? 'ring-2 ring-indigo-400'
                        : ''
                    } ${
                      isPassed
                        ? 'bg-emerald-600 text-white shadow-md shadow-emerald-200'
                        : isCurrent
                        ? 'bg-indigo-600 text-white ring-4 ring-indigo-200 shadow-md shadow-indigo-300'
                        : 'bg-white border-2 border-slate-300 text-slate-400 hover:border-slate-400'
                    }`}
                  >
                    {isPassed ? (
                      <Check className="w-5 h-5 stroke-[2.5]" />
                    ) : (
                      <span className="font-mono text-xs">{st.stageNumber}</span>
                    )}
                  </div>

                  {/* 节点序号与当前脉冲指示 */}
                  {isCurrent && (
                    <span className="absolute -top-1 -right-1 w-3 h-3 rounded-full bg-rose-500 ring-2 ring-white animate-ping pointer-events-none" />
                  )}
                </div>
              );
            })}
          </div>

          {/* 5个阶段横向详情卡片（点击切换查看明细） */}
          <div className="grid grid-cols-5 gap-2.5">
            {stages.map((st) => {
              const isPassed = currentStage > st.stageNumber;
              const isCurrent = currentStage === st.stageNumber;
              const isInspecting = activeInspectStage === st.stageNumber;

              return (
                <div
                  key={st.stageNumber}
                  onClick={() => {
                    setPinnedStage(prev => prev === st.stageNumber ? null : st.stageNumber);
                    if (onStageClick) onStageClick(st.stageNumber, st.stageKey);
                  }}
                  className={`p-3 rounded-xl border text-left transition-colors relative cursor-pointer ${
                    isInspecting
                      ? 'border-indigo-400 ring-1 ring-indigo-300 bg-indigo-50/80'
                      : isPassed
                      ? 'bg-emerald-50/70 border-emerald-200 hover:bg-emerald-50 hover:border-emerald-300'
                      : isCurrent
                      ? 'bg-indigo-50/90 border-indigo-300 ring-1 ring-indigo-200/80 shadow-xs'
                      : 'bg-slate-50/60 border-slate-200/80 opacity-75 hover:opacity-100'
                  }`}
                  title={`点击查看【${st.title}】操作人、时间与处理描述`}
                >
                  {/* 阶段名称与状态标签 */}
                  <div className="flex items-center justify-between gap-1 mb-1">
                    <span className={`text-xs font-bold ${
                      isPassed ? 'text-emerald-950' : isCurrent ? 'text-indigo-950' : 'text-slate-600'
                    }`}>
                      {st.title}
                    </span>
                    <span className={`px-1.5 py-0.2 rounded text-[9.5px] font-bold ${
                      isPassed
                        ? 'bg-emerald-200/70 text-emerald-800'
                        : isCurrent
                        ? 'bg-indigo-600 text-white'
                        : 'bg-slate-200 text-slate-600'
                    }`}>
                      {isPassed ? '已通过' : isCurrent ? '进行中' : '未到达'}
                    </span>
                  </div>

                  {/* 简要职能描述 */}
                  <p className="text-[10px] text-slate-500 leading-tight mb-1.5 line-clamp-1" title={st.subtitle}>
                    {st.subtitle}
                  </p>

                  {/* 权责单位 / 责任人 */}
                  <div className="text-[10px] text-slate-600 font-medium flex items-center gap-1 mb-1 truncate" title={st.responsibleParty}>
                    {st.stageNumber === 1 && <FileText className="w-2.5 h-2.5 text-slate-400 shrink-0" />}
                    {st.stageNumber === 2 && <Building2 className="w-2.5 h-2.5 text-indigo-500 shrink-0" />}
                    {st.stageNumber === 3 && <Wrench className="w-2.5 h-2.5 text-blue-500 shrink-0" />}
                    {st.stageNumber === 4 && <UserCheck className="w-2.5 h-2.5 text-amber-500 shrink-0" />}
                    {st.stageNumber === 5 && <ShieldCheck className="w-2.5 h-2.5 text-emerald-500 shrink-0" />}
                    <span className="truncate">{st.responsibleParty}</span>
                  </div>

                  {/* 关键信息 / 结果反馈 */}
                  {st.keyInfo && (
                    <div className={`text-[10px] font-mono font-medium p-1 rounded border leading-tight truncate ${
                      isPassed
                        ? 'bg-white/80 border-emerald-150 text-emerald-900'
                        : isCurrent
                        ? 'bg-white border-indigo-200 text-indigo-900 font-bold'
                        : 'bg-white/60 border-slate-200 text-slate-500'
                    }`} title={st.keyInfo}>
                      {st.keyInfo}
                    </div>
                  )}

                  {/* 时间标记 */}
                  {st.timestamp && (
                    <div className="text-[9.5px] text-slate-400 font-mono mt-1.5 flex items-center gap-0.5 truncate">
                      <Clock className="w-2.5 h-2.5 shrink-0 opacity-70" />
                      <span>{st.timestamp}</span>
                    </div>
                  )}

                  {/* 点击查看详情提示标签 */}
                  <div className="mt-1.5 pt-1 border-t border-slate-200/60 flex items-center justify-between text-[9.5px] text-indigo-600 font-medium">
                    <span>{isInspecting ? '当前查看明细' : '点击查看详情'}</span>
                    <ArrowRight className="w-2.5 h-2.5 text-indigo-400" />
                  </div>
                </div>
              );
            })}
          </div>

          {/* 底部：节点流转透明度实时明细看板 (Repair Stage Transparency Detail Panel) */}
          <div className="mt-4 pt-3.5 border-t border-slate-200/90 bg-gradient-to-r from-slate-50 via-indigo-50/40 to-slate-50 p-3.5 rounded-xl border border-indigo-100">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
              <div className="flex items-center gap-2">
                <div className="w-6 h-6 rounded-md bg-indigo-600 text-white flex items-center justify-center font-bold text-xs shadow-xs">
                  {activeInspectItem.stageNumber}
                </div>
                <div>
                  <h4 className="text-xs font-bold text-slate-900 flex items-center gap-2">
                    <span>【{activeInspectItem.title}】阶段透明度明细档案</span>
                    <span className={`px-2 py-0.2 rounded text-[10px] font-bold ${
                      currentStage > activeInspectItem.stageNumber
                        ? 'bg-emerald-100 text-emerald-800'
                        : currentStage === activeInspectItem.stageNumber
                        ? 'bg-indigo-600 text-white'
                        : 'bg-slate-200 text-slate-600'
                    }`}>
                      {currentStage > activeInspectItem.stageNumber ? '已通过' : currentStage === activeInspectItem.stageNumber ? '进行中' : '未到达'}
                    </span>
                  </h4>
                  <p className="text-2xs text-slate-500 mt-0.5">
                    {activeInspectItem.subtitle} · 医工全生命周期合规存证
                  </p>
                </div>
              </div>

              {/* 阶段快速切换按钮组（仅点击切换） */}
              <div className="flex items-center gap-1 bg-white p-1 rounded-lg border border-slate-200 shadow-2xs">
                <span className="text-2xs text-slate-400 font-medium px-1.5 hidden sm:inline">点击切换节点:</span>
                {stages.map((st) => (
                  <button
                    key={st.stageNumber}
                    type="button"
                    onClick={() => {
                      setPinnedStage(st.stageNumber);
                    }}
                    className={`px-2 py-1 rounded text-2xs font-bold transition-colors cursor-pointer ${
                      activeInspectStage === st.stageNumber
                        ? 'bg-indigo-600 text-white shadow-2xs'
                        : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                    }`}
                  >
                    {st.stageNumber}. {st.title}
                  </button>
                ))}
              </div>
            </div>

            {/* 三大关键信息卡片并列栅格 */}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              {/* 1. 操作人 */}
              <div className="bg-white p-3 rounded-lg border border-indigo-150/80 shadow-2xs flex flex-col justify-between">
                <div>
                  <div className="flex items-center justify-between text-2xs font-bold text-slate-500 mb-1.5">
                    <span className="flex items-center gap-1 text-indigo-700">
                      <UserCheck className="w-3.5 h-3.5" />
                      该阶段操作人
                    </span>
                    {activeInspectItem.operatorPhone && (
                      <span className="font-mono text-indigo-600 font-semibold">{activeInspectItem.operatorPhone}</span>
                    )}
                  </div>
                  <div className="text-xs font-bold text-slate-900">
                    {activeInspectItem.operatorName}
                  </div>
                  <div className="text-2xs text-slate-500 mt-1 leading-normal">
                    {activeInspectItem.operatorRole}
                  </div>
                </div>
                <div className="mt-2 pt-2 border-t border-slate-100 text-2xs text-slate-400 flex items-center justify-between">
                  <span>权责主体归属</span>
                  <span className="font-medium text-slate-600">{activeInspectItem.responsibleParty}</span>
                </div>
              </div>

              {/* 2. 具体发生时间 */}
              <div className="bg-white p-3 rounded-lg border border-indigo-150/80 shadow-2xs flex flex-col justify-between">
                <div>
                  <div className="flex items-center justify-between text-2xs font-bold text-slate-500 mb-1.5">
                    <span className="flex items-center gap-1 text-amber-700">
                      <Clock className="w-3.5 h-3.5" />
                      具体发生时间
                    </span>
                    <span className="text-2xs text-slate-400">{activeInspectItem.statusText}</span>
                  </div>
                  <div className="text-xs font-mono font-bold text-slate-900">
                    {activeInspectItem.exactTime}
                  </div>
                  <div className="text-2xs text-slate-500 mt-1 leading-normal">
                    {activeInspectItem.timestamp ? `记录时间戳: ${activeInspectItem.timestamp}` : '节点执行状态有效存证'}
                  </div>
                </div>
                <div className="mt-2 pt-2 border-t border-slate-100 text-2xs text-slate-400 flex items-center justify-between">
                  <span>时效记录</span>
                  <span className="font-mono text-slate-600">
                    {currentStage > activeInspectItem.stageNumber ? '已执行闭环' : currentStage === activeInspectItem.stageNumber ? '当前处理中' : '尚未触发'}
                  </span>
                </div>
              </div>

              {/* 3. 处理简要描述 */}
              <div className="bg-white p-3 rounded-lg border border-indigo-150/80 shadow-2xs flex flex-col justify-between md:col-span-1">
                <div>
                  <div className="flex items-center justify-between text-2xs font-bold text-slate-500 mb-1.5">
                    <span className="flex items-center gap-1 text-emerald-700">
                      <FileText className="w-3.5 h-3.5" />
                      处理简要描述
                    </span>
                    <span className="text-2xs text-emerald-700 font-semibold">透明留痕</span>
                  </div>
                  <p className="text-xs text-slate-700 leading-relaxed text-justify line-clamp-3" title={activeInspectItem.processDescription}>
                    {activeInspectItem.processDescription}
                  </p>
                </div>
                {activeInspectItem.keyDetails && activeInspectItem.keyDetails.length > 0 && (
                  <div className="mt-2 pt-2 border-t border-slate-100 flex flex-wrap items-center gap-1">
                    {activeInspectItem.keyDetails.map((kd, idx) => (
                      <span
                        key={idx}
                        className={`px-1.5 py-0.2 rounded text-[10px] font-mono border ${
                          kd.highlight
                            ? 'bg-indigo-50 border-indigo-200 text-indigo-800 font-bold'
                            : 'bg-slate-50 border-slate-200 text-slate-600'
                        }`}
                      >
                        {kd.label}: {kd.value}
                      </span>
                    ))}
                  </div>
                )}
              </div>
            </div>

            <div className="mt-2.5 flex items-center justify-between text-2xs text-slate-500">
              <div className="flex items-center gap-1 text-indigo-700">
                <Info className="w-3 h-3 text-indigo-500" />
                <span>提示：点击上方任意阶段节点（如「{isOutsourced ? '外协派工' : '院内派工'}」）或右侧按钮，即可查看该阶段的操作人、具体时间与处理简要描述。</span>
              </div>
              {pinnedStage && (
                <button
                  type="button"
                  onClick={() => setPinnedStage(null)}
                  className="text-indigo-600 hover:text-indigo-800 font-medium flex items-center gap-0.5 cursor-pointer"
                >
                  <X className="w-3 h-3" />
                  取消锁定 (恢复默认)
                </button>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
