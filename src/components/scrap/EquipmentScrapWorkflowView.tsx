import React, { useState, useMemo, useEffect } from 'react';
import { 
  Trash2, 
  FileText, 
  CheckCircle2, 
  Clock, 
  AlertTriangle, 
  Printer, 
  Search, 
  Plus, 
  ShieldAlert, 
  Coins, 
  UserCheck, 
  ArrowRight, 
  Filter,
  Check,
  Building2,
  DollarSign,
  ClipboardCheck,
  RefreshCw,
  Wallet
} from 'lucide-react';
import { 
  EquipmentScrapOrder, 
  ScrapWorkflowStage, 
  ScrapReasonType 
} from '../../types/scrapTypes';
import { ApprovalApplication } from '../../types/approvalTypes';
import { 
  getScrapOrders, 
  saveScrapOrders, 
  createScrapOrderFromEquipment,
  hydrateScrapOrdersFromServer,
  SCRAP_ORDERS_UPDATED_EVENT
} from '../../utils/scrapEquipmentData';
import { EquipmentStatus, MedicalEquipment } from '../../types';
import { enqueueBidirectionalWritebackSafe } from '../../utils/caoliaoWritebackClient';
import { ScrapApprovalPrintModal } from './ScrapApprovalPrintModal';

interface EquipmentScrapWorkflowViewProps {
  equipmentList: MedicalEquipment[];
  onEquipmentStatusChange?: (
    equipmentId: string,
    newStatus: EquipmentStatus,
    reason: string,
    operator: string
  ) => void | Promise<void>;
  onCreateReplacementApproval?: (prefill: Partial<ApprovalApplication>) => void;
  onNavigateToBudget?: () => void;
  currentUser?: any;
  showToast?: (message: string, type?: 'success' | 'info' | 'warning') => void;
}

export const EquipmentScrapWorkflowView: React.FC<EquipmentScrapWorkflowViewProps> = ({
  equipmentList,
  onEquipmentStatusChange,
  onCreateReplacementApproval,
  onNavigateToBudget,
  currentUser,
  showToast
}) => {
  const [orders, setOrders] = useState<EquipmentScrapOrder[]>(() => getScrapOrders());
  const [selectedOrderForPrint, setSelectedOrderForPrint] = useState<EquipmentScrapOrder | null>(null);
  const [isPrintModalOpen, setIsPrintModalOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [stageFilter, setStageFilter] = useState<string>('all');

  useEffect(() => {
    void hydrateScrapOrdersFromServer();
    const syncLocal = () => setOrders(getScrapOrders());
    window.addEventListener(SCRAP_ORDERS_UPDATED_EVENT, syncLocal);
    return () => window.removeEventListener(SCRAP_ORDERS_UPDATED_EVENT, syncLocal);
  }, []);

  // 新建报废申请模态框状态
  const [isNewApplyModalOpen, setIsNewApplyModalOpen] = useState(false);
  const [selectedEquipmentId, setSelectedEquipmentId] = useState('');
  const [applicantName, setApplicantName] = useState('张建军');
  const [applicantPhone, setApplicantPhone] = useState('13863398822');
  const [reasonType, setReasonType] = useState<ScrapReasonType>('exceeded_lifespan');
  const [reasonDetail, setReasonDetail] = useState('');

  // 医工技术鉴定模态框
  const [activeAppraisalOrder, setActiveAppraisalOrder] = useState<EquipmentScrapOrder | null>(null);
  const [appraisalRating, setAppraisalRating] = useState<'repairable' | 'high_cost_unworthy' | 'beyond_repair'>('beyond_repair');
  const [appraisalNotes, setAppraisalNotes] = useState('经医工科拆机检测，核心组件老化严重且原厂配件已停产，维修费用明显高于残余使用价值，建议按国有资产报废流程处置。');

  // 快捷技术鉴定 / 专家签字模态框
  const [activeSignOrder, setActiveSignOrder] = useState<EquipmentScrapOrder | null>(null);
  const [expertRole, setExpertRole] = useState<'biomedical_engineer' | 'equipment_director' | 'finance_director' | 'vp_medical_technology'>('equipment_director');
  const [signComment, setSignComment] = useState('经审核，符合国有资产处置规定，同意报废。');

  // 环保与患者数据安全核准模态框
  const [activeEnvOrder, setActiveEnvOrder] = useState<EquipmentScrapOrder | null>(null);
  const [envPatientDataCleared, setEnvPatientDataCleared] = useState(true);
  const [envHazardChecked, setEnvHazardChecked] = useState(true);
  const [envPermitNo, setEnvPermitNo] = useState('');
  const [envRecycleAgency, setEnvRecycleAgency] = useState('五莲县公共资源交易中心再生医疗物资回收专包');

  // 财政批复与残值录入模态框
  const [activeFiscalOrder, setActiveFiscalOrder] = useState<EquipmentScrapOrder | null>(null);
  const [fiscalBatchNo, setFiscalBatchNo] = useState('五财资批[2026]88号');
  const [salvageAmount, setSalvageAmount] = useState('35000');
  const [disposalAgency, setDisposalAgency] = useState('五莲县公共资源交易中心再生医疗物资回收专包');

  // 终审销账确认弹窗（替代浏览器原生 window.confirm）
  const [pendingDeregisterOrder, setPendingDeregisterOrder] = useState<EquipmentScrapOrder | null>(null);
  const [enqueuingBudgetId, setEnqueuingBudgetId] = useState<string | null>(null);

  // 计算统计汇总
  const stats = useMemo(() => {
    const totalCount = orders.length;
    const totalOriginalValue = orders.reduce((sum, o) => sum + o.originalValue, 0);
    const totalSalvage = orders.reduce((sum, o) => sum + (o.salvageAmount || 0), 0);
    const inProgressCount = orders.filter(o => !o.isLedgerDeregistered).length;
    const deregisteredCount = orders.filter(o => o.isLedgerDeregistered).length;
    return {
      totalCount,
      totalOriginalValue,
      totalSalvage,
      inProgressCount,
      deregisteredCount
    };
  }, [orders]);

  // 过滤工单
  const filteredOrders = useMemo(() => {
    return orders.filter(order => {
      const matchSearch = order.equipmentName.toLowerCase().includes(searchQuery.toLowerCase()) ||
        order.assetNumber.toLowerCase().includes(searchQuery.toLowerCase()) ||
        order.department.toLowerCase().includes(searchQuery.toLowerCase()) ||
        order.applicationNo.toLowerCase().includes(searchQuery.toLowerCase());
      const matchStage = stageFilter === 'all' || order.stage === stageFilter;
      return matchSearch && matchStage;
    });
  }, [orders, searchQuery, stageFilter]);

  // 处理新建申请
  const handleCreateApply = (e: React.FormEvent) => {
    e.preventDefault();
    const targetEq = equipmentList.find(e => e.id === selectedEquipmentId);
    if (!targetEq) return;

    const newOrder = createScrapOrderFromEquipment(
      targetEq,
      applicantName,
      applicantPhone,
      reasonType,
      reasonDetail || '设备年限已到，故障频发且配件停产，申请报废。'
    );

    setOrders([newOrder, ...orders.filter(o => o.id !== newOrder.id)]);
    setIsNewApplyModalOpen(false);
    setSelectedEquipmentId('');
    setReasonDetail('');
    showToast?.(`已提交报废技术鉴定申请【${newOrder.applicationNo}】并同步云端台账`, 'success');
  };

  // 推进医工技术鉴定 -> 专家委员会联审
  const handleConfirmAppraisal = () => {
    if (!activeAppraisalOrder) return;
    const nowStr = `${new Date().toLocaleDateString('zh-CN')} ${new Date().toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' })}`;
    const appraiserName = currentUser?.name || '李思齐 (临床医学工程师)';

    const nextOrders = orders.map(order => {
      if (order.id !== activeAppraisalOrder.id) return order;
      const nextSigs = order.expertSignatures.map(sig =>
        sig.role === 'biomedical_engineer'
          ? {
              ...sig,
              verdict: 'approved' as const,
              comment: appraisalNotes,
              signatureDate: nowStr,
              signatureImageBase64: appraiserName
            }
          : sig
      );
      return {
        ...order,
        stage: 'expert_committee_review' as ScrapWorkflowStage,
        technicalAppraiser: appraiserName,
        technicalAppraisalDate: new Date().toISOString().split('T')[0],
        technicalAppraisalNotes: appraisalNotes,
        appraisalRating,
        expertSignatures: nextSigs,
        updatedAt: nowStr
      };
    });

    setOrders(nextOrders);
    saveScrapOrders(nextOrders);
    setActiveAppraisalOrder(null);
    showToast?.(`已完成医工技术鉴定，工单【${activeAppraisalOrder.applicationNo}】进入专家委员会联审`, 'success');
  };

  // 推进专家签名
  const handleConfirmSignature = () => {
    if (!activeSignOrder) return;
    const nowStr = `${new Date().toLocaleDateString('zh-CN')} ${new Date().toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' })}`;
    
    const nextOrders = orders.map(order => {
      if (order.id !== activeSignOrder.id) return order;
      const nextSigs = order.expertSignatures.map(sig => {
        if (sig.role === expertRole) {
          return {
            ...sig,
            verdict: 'approved' as const,
            comment: signComment,
            signatureDate: nowStr,
            signatureImageBase64: currentUser?.name || sig.userName
          };
        }
        return sig;
      });

      // 检查是否所有专家已联签
      const allSigned = nextSigs.every(s => s.verdict === 'approved');
      let nextStage: ScrapWorkflowStage = order.stage;
      if (allSigned && order.stage === 'expert_committee_review') {
        const needsEnvClearance =
          order.hasRadiationSource ||
          order.hasHeavyMetalOrBioHazard ||
          !order.isPatientDataSanitized;
        nextStage = needsEnvClearance ? 'environmental_safety_clearance' : 'fiscal_approval';
      }

      return {
        ...order,
        expertSignatures: nextSigs,
        stage: nextStage,
        updatedAt: nowStr
      };
    });

    setOrders(nextOrders);
    saveScrapOrders(nextOrders);
    setActiveSignOrder(null);
    showToast?.(`专家评审联签已保存（单号 ${activeSignOrder.applicationNo}）`, 'success');
  };

  // 推进环保/放射源与患者数据脱敏核准 -> 待财政卫健批复
  const handleConfirmEnvClearance = () => {
    if (!activeEnvOrder) return;
    const nowStr = `${new Date().toLocaleDateString('zh-CN')} ${new Date().toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' })}`;

    const nextOrders = orders.map(order => {
      if (order.id !== activeEnvOrder.id) return order;
      return {
        ...order,
        stage: 'fiscal_approval' as ScrapWorkflowStage,
        isPatientDataSanitized: envPatientDataCleared,
        radiationTransferPermitNo: envPermitNo.trim() || order.radiationTransferPermitNo,
        heavyMetalRecycleAgency: envRecycleAgency.trim() || order.heavyMetalRecycleAgency,
        updatedAt: nowStr
      };
    });

    setOrders(nextOrders);
    saveScrapOrders(nextOrders);
    setActiveEnvOrder(null);
    showToast?.(`已完成环保与数据安全核准，工单【${activeEnvOrder.applicationNo}】进入财政批复阶段`, 'success');
  };

  // 报废后闭环动作1：纳入下年更新预算池
  const handleEnqueueReplacementDemand = async (order: EquipmentScrapOrder) => {
    if (enqueuingBudgetId) return;
    setEnqueuingBudgetId(order.id);
    try {
      const res = await fetch('/api/lifecycle/replacement-demands', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          source: 'scrap_deregistered',
          sourceEquipmentId: order.equipmentId,
          sourceEquipmentName: order.equipmentName,
          sourceAssetNo: order.assetNumber,
          sourceScrapOrderId: order.id,
          targetEquipmentName: `${order.equipmentName}（报废更新）`,
          targetCount: 1,
          department: order.department,
          estimatedBudget: Math.max(10000, Number(order.originalValue) || 50000),
          salvageOffsetAmount: Number(order.salvageAmount) || 0,
          priority: order.repairToValueRatio >= 50 ? 'critical' : 'high',
          reason: `源于报废单 ${order.applicationNo}（已用 ${order.actualUsageYears} 年，维修占比 ${order.repairToValueRatio}%），需安排年度更新预算替代`
        })
      });
      const json = await res.json();
      if (!res.ok || !json?.success) {
        throw new Error(json?.error || '写入更新预算需求池失败');
      }
      const demandId: string | undefined = json.data?.id;
      if (demandId) {
        const nextOrders = orders.map(o =>
          o.id === order.id ? { ...o, linkedReplacementDemandId: demandId } : o
        );
        setOrders(nextOrders);
        saveScrapOrders(nextOrders);
      }
      showToast?.(`已将【${order.equipmentName}】纳入年度更新预算需求池`, 'success');
    } catch (err: any) {
      showToast?.(err?.message || '纳入更新预算池失败', 'warning');
    } finally {
      setEnqueuingBudgetId(null);
    }
  };

  // 报废后闭环动作2：直接带报废依据发起替换采购申请
  const handleLaunchReplacementApproval = (order: EquipmentScrapOrder) => {
    if (!onCreateReplacementApproval) return;
    onCreateReplacementApproval({
      type: 'procurement_increase',
      applicantDepartment: order.department,
      applicantName: currentUser?.name || order.applicantName,
      targetEquipmentName: `${order.equipmentName}（报废替换更新）`,
      targetModel: order.model,
      estimatedBudget: Math.max(10000, Number(order.originalValue) || 50000),
      sourceScrapOrderId: order.id,
      sourceReplacementDemandId: order.linkedReplacementDemandId,
      clinicalNecessityReason: `原设备 ${order.equipmentName}（资产号 ${order.assetNumber}，报废单 ${order.applicationNo}）已进入报废销账程序，累计使用 ${order.actualUsageYears} 年，累计维修费占原值 ${order.repairToValueRatio}%，临床业务需及时补充替代机型以保障诊疗连续性。`
    });
  };

  // 推进财政批复与残值结算
  const handleConfirmFiscalAndDisposal = () => {
    if (!activeFiscalOrder) return;
    const nowStr = `${new Date().toLocaleDateString('zh-CN')} ${new Date().toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' })}`;

    const nextOrders = orders.map(order => {
      if (order.id !== activeFiscalOrder.id) return order;
      return {
        ...order,
        stage: 'disposal_auction_destruction' as ScrapWorkflowStage,
        fiscalApprovalBatchNo: fiscalBatchNo,
        approvalDate: new Date().toISOString().split('T')[0],
        salvageAmount: Number(salvageAmount) || 0,
        disposalAgencyName: disposalAgency,
        disposalMethod: 'auction_transfer' as const,
        updatedAt: nowStr
      };
    });

    setOrders(nextOrders);
    saveScrapOrders(nextOrders);
    setActiveFiscalOrder(null);
    showToast?.(`财政批文【${fiscalBatchNo}】与残值结算信息已保存`, 'success');
  };

  // 最终资产台账销账（联动设备台账状态置为“停用/报废” + 自动触发草料活码报废停用回写）
  const executeFinalDeregister = (order: EquipmentScrapOrder) => {
    const nowStr = `${new Date().toLocaleDateString('zh-CN')} ${new Date().toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' })}`;
    const operatorName = currentUser?.name || '周立新 (固定资产管理员)';
    const nextOrders = orders.map(o => {
      if (o.id !== order.id) return o;
      return {
        ...o,
        stage: 'ledger_deregistered' as ScrapWorkflowStage,
        isLedgerDeregistered: true,
        deregisteredAt: nowStr,
        deregisteredBy: operatorName,
        updatedAt: nowStr
      };
    });

    setOrders(nextOrders);
    saveScrapOrders(nextOrders);
    setPendingDeregisterOrder(null);

    const reasonStr = `报废终审销账归档（单号 ${order.applicationNo}${order.fiscalApprovalBatchNo ? `，财政批文 ${order.fiscalApprovalBatchNo}` : ''}）`;

    // 同步修改设备主台账状态为标准枚举“停用/报废”
    if (onEquipmentStatusChange) {
      void onEquipmentStatusChange(order.equipmentId, '停用/报废', reasonStr, operatorName);
    }

    // 异步回写草料活码：资产已报废销账，移动端扫码即见报废锁定提示
    const matchedEq = equipmentList.find(
      e => e.id === order.equipmentId || (order.assetNumber && e.assetNo === order.assetNumber)
    );
    void enqueueBidirectionalWritebackSafe({
      scenario: 'loan_scrap',
      eventAction: 'asset_scrapped_deregistered',
      eventLabel: `资产报废销账停用：${order.equipmentName}`,
      businessEntityId: order.id,
      businessTitle: `${order.equipmentName} (${order.assetNumber}) 国资报废终审销账`,
      equipmentId: matchedEq?.id || order.equipmentId,
      equipmentName: order.equipmentName,
      equipmentModel: order.model,
      department: order.department,
      codeId: matchedEq?.codeId,
      rawFields: {
        status: '停用/报废',
        scrapApplicationNo: order.applicationNo,
        fiscalApprovalBatchNo: order.fiscalApprovalBatchNo || '',
        salvageAmount: String(order.salvageAmount || 0),
        deregisteredBy: operatorName,
        deregisteredAt: nowStr
      },
      subcodeUpdates: {
        status: '停用/报废',
        department: order.department
      },
      mobilePreviewLines: [
        { label: '资产状态', value: '停用/报废（已国资销账）', emphasis: 'danger' },
        { label: '报废单号', value: order.applicationNo },
        { label: '财政批文', value: order.fiscalApprovalBatchNo || '院内国资批复归档' },
        { label: '销账经办', value: operatorName }
      ],
      operatorName,
      operatorRole: currentUser?.role || '固定资产管理'
    });

    showToast?.(
      `设备【${order.equipmentName}】已完成台账销账，资产状态已锁定为「停用/报废」并触发草料活码同步`,
      'success'
    );
  };

  const getStageBadge = (stage: ScrapWorkflowStage) => {
    switch (stage) {
      case 'draft_application':
        return <span className="px-2 py-0.5 rounded text-[11px] font-medium bg-slate-100 text-slate-700">科室申请</span>;
      case 'technical_appraisal':
        return <span className="px-2 py-0.5 rounded text-[11px] font-medium bg-amber-50 text-amber-800 border border-amber-200">医工技术鉴定</span>;
      case 'expert_committee_review':
        return <span className="px-2 py-0.5 rounded text-[11px] font-medium bg-blue-50 text-blue-800 border border-blue-200">专家委员会联审</span>;
      case 'environmental_safety_clearance':
        return <span className="px-2 py-0.5 rounded text-[11px] font-medium bg-purple-50 text-purple-800 border border-purple-200">环保与数据核准</span>;
      case 'fiscal_approval':
        return <span className="px-2 py-0.5 rounded text-[11px] font-medium bg-indigo-50 text-indigo-800 border border-indigo-200">待财政卫健批复</span>;
      case 'disposal_auction_destruction':
        return <span className="px-2 py-0.5 rounded text-[11px] font-medium bg-orange-50 text-orange-800 border border-orange-200">残值竞拍与移交</span>;
      case 'ledger_deregistered':
        return <span className="px-2 py-0.5 rounded text-[11px] font-medium bg-emerald-50 text-emerald-800 border border-emerald-200">已销账归档</span>;
    }
  };

  return (
    <div className="space-y-6 pb-12">
      {/* 顶部标题栏 */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 bg-white p-5 rounded-xl border border-slate-200 shadow-sm">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <div className="p-2 bg-rose-600 text-white rounded-lg shadow-sm">
              <Trash2 className="w-5 h-5" />
            </div>
            <h1 className="text-xl font-bold text-slate-900 tracking-tight">医疗设备报废技术鉴定与资产处置全流程</h1>
            <span className="text-xs bg-rose-50 text-rose-700 font-semibold px-2 py-0.5 rounded border border-rose-200">
              国有资产闭环合规
            </span>
          </div>
          <p className="text-xs text-slate-500">
            涵盖科室申请、医工技术鉴定评分、院内多方专家联审联签、环保/放射源特殊审批、财政批复与残值竞拍处置，保障账实相符。
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            onClick={() => setIsNewApplyModalOpen(true)}
            className="px-4 py-2 bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold rounded-lg flex items-center gap-1.5 transition-colors shadow-sm"
          >
            <Plus className="w-3.5 h-3.5" />
            发起报废技术鉴定申请
          </button>
        </div>
      </div>

      {/* KPI 统计条 */}
      <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
        <div className="bg-white p-3.5 rounded-xl border border-slate-200 shadow-sm space-y-1">
          <span className="text-[11px] font-medium text-slate-500">报废设备累计总台数</span>
          <div className="text-xl font-bold font-mono text-slate-900">{stats.totalCount} 台</div>
          <span className="text-[10px] text-slate-400">含正在审批中工单</span>
        </div>

        <div className="bg-white p-3.5 rounded-xl border border-slate-200 shadow-sm space-y-1">
          <span className="text-[11px] font-medium text-slate-500">报废资产总原值</span>
          <div className="text-xl font-bold font-mono text-slate-900">
            ¥{(stats.totalOriginalValue / 10000).toFixed(1)} 万元
          </div>
          <span className="text-[10px] text-slate-400">固定资产账面原值核算</span>
        </div>

        <div className="bg-white p-3.5 rounded-xl border border-slate-200 shadow-sm space-y-1">
          <span className="text-[11px] font-medium text-slate-500">已变现回收残值</span>
          <div className="text-xl font-bold font-mono text-emerald-600">
            ¥{stats.totalSalvage.toLocaleString()} 元
          </div>
          <span className="text-[10px] text-emerald-700 font-medium">竞拍回收上缴财政</span>
        </div>

        <div className="bg-white p-3.5 rounded-xl border border-slate-200 shadow-sm space-y-1">
          <span className="text-[11px] font-medium text-slate-500">审批推进中工单</span>
          <div className="text-xl font-bold font-mono text-amber-600">{stats.inProgressCount} 项</div>
          <span className="text-[10px] text-amber-700 font-medium">正在联审与批复</span>
        </div>

        <div className="bg-white p-3.5 rounded-xl border border-slate-200 shadow-sm space-y-1">
          <span className="text-[11px] font-medium text-slate-500">已完成销账归档</span>
          <div className="text-xl font-bold font-mono text-blue-600">{stats.deregisteredCount} 台</div>
          <span className="text-[10px] text-blue-700 font-medium">台账已彻底销号</span>
        </div>
      </div>

      {/* 工单搜索与表格 */}
      <div className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden">
        <div className="p-4 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <h2 className="text-sm font-bold text-slate-900">报废技术鉴定与处置工单台账</h2>
            <span className="bg-slate-100 text-slate-600 px-2 py-0.5 rounded text-xs font-mono">
              {filteredOrders.length}
            </span>
          </div>

          <div className="flex items-center gap-2">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                placeholder="搜索设备名称、资产编号或单号..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="pl-8 pr-3 py-1.5 text-xs border border-slate-200 rounded-lg focus:outline-none focus:ring-1 focus:ring-rose-500 w-48 sm:w-60"
              />
            </div>

            <select
              value={stageFilter}
              onChange={(e) => setStageFilter(e.target.value)}
              className="py-1.5 px-2.5 text-xs border border-slate-200 rounded-lg focus:outline-none focus:ring-1 focus:ring-rose-500 bg-white text-slate-700"
            >
              <option value="all">全部流程节点</option>
              <option value="draft_application">科室申请</option>
              <option value="technical_appraisal">医工技术鉴定</option>
              <option value="expert_committee_review">专家联审</option>
              <option value="environmental_safety_clearance">环保与数据核准</option>
              <option value="fiscal_approval">待财政批复</option>
              <option value="disposal_auction_destruction">残值竞拍处置</option>
              <option value="ledger_deregistered">已销账归档</option>
            </select>
          </div>
        </div>

        {/* 报废工单列表 */}
        <div className="max-h-[calc(100vh-300px)] min-h-[280px] overflow-auto relative panoramic-scrollbar">
          <table className="w-full text-xs text-left border-collapse">
            <thead className="sticky top-0 z-10 bg-slate-50 text-slate-600 uppercase font-semibold shadow-2xs">
              <tr>
                <th className="py-3 px-3.5 border-b border-slate-200">申请单号</th>
                <th className="py-3 px-3.5 border-b border-slate-200">设备名称与资产编号</th>
                <th className="py-3 px-3.5 border-b border-slate-200">科室 / 购置原值</th>
                <th className="py-3 px-3.5 border-b border-slate-200">使用年限 / 维修占比</th>
                <th className="py-3 px-3.5 border-b border-slate-200">报废主因</th>
                <th className="py-3 px-3.5 border-b border-slate-200">流程进度</th>
                <th className="py-3 px-3.5 border-b border-slate-200 text-right">业务操作</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 font-mono">
              {filteredOrders.map((order) => (
                <tr key={order.id} className="hover:bg-slate-50/60 transition-colors">
                  <td className="py-3 px-3.5 font-bold text-slate-900">
                    <div>{order.applicationNo}</div>
                    <span className="text-[10px] text-slate-400 font-sans block">{order.applicationDate}</span>
                    {order.linkedApprovalId && (
                      <span className="text-[10px] text-blue-600 font-sans block mt-0.5">
                        同步审批 {order.linkedApprovalId}
                      </span>
                    )}
                  </td>
                  <td className="py-3 px-3.5 font-sans">
                    <div className="font-bold text-slate-900">{order.equipmentName}</div>
                    <div className="text-[11px] font-mono text-slate-500">
                      {order.assetNumber} · {order.model}
                    </div>
                  </td>
                  <td className="py-3 px-3.5 font-sans">
                    <div className="font-medium text-slate-800">{order.department}</div>
                    <div className="font-mono text-slate-500 text-[11px]">
                      原值: ¥{order.originalValue.toLocaleString()}
                    </div>
                  </td>
                  <td className="py-3 px-3.5">
                    <div className="text-slate-800 font-medium font-sans">
                      已用 <strong className="font-mono">{order.actualUsageYears}</strong> 年
                    </div>
                    <div className={`text-[11px] font-bold ${
                      order.repairToValueRatio >= 50 ? 'text-rose-600' : 'text-slate-500'
                    }`}>
                      维修比: {order.repairToValueRatio}%
                    </div>
                  </td>
                  <td className="py-3 px-3.5 font-sans text-slate-600 text-[11px] max-w-xs">
                    {order.scrapReasonType === 'exceeded_lifespan' && '超使用年限性能老化'}
                    {order.scrapReasonType === 'maintenance_cost_excessive' && '维修费超原值50%'}
                    {order.scrapReasonType === 'damaged_unrepairable' && '损坏关键件停产'}
                    {order.scrapReasonType === 'safety_environmental_hazard' && '安全隐患检验不合格'}
                    {order.scrapReasonType === 'technology_obsolete' && '技术淘汰'}
                  </td>
                  <td className="py-3 px-3.5 font-sans">
                    {getStageBadge(order.stage)}
                    {order.stage === 'expert_committee_review' && (
                      <div className="text-[10px] text-slate-500 font-mono mt-0.5">
                        已签 {order.expertSignatures.filter(s => s.verdict === 'approved').length}/{order.expertSignatures.length}
                      </div>
                    )}
                  </td>
                  <td className="py-3 px-3.5 text-right font-sans space-x-1.5 whitespace-nowrap">
                    {/* 查看打印审批表 */}
                    <button
                      onClick={() => {
                        setSelectedOrderForPrint(order);
                        setIsPrintModalOpen(true);
                      }}
                      className="px-2.5 py-1 text-slate-700 bg-slate-100 hover:bg-slate-200 rounded text-xs font-medium transition-colors inline-flex items-center gap-1 whitespace-nowrap"
                    >
                      <Printer className="w-3 h-3 text-slate-500" />
                      审批表
                    </button>

                    {/* 医工技术鉴定 */}
                    {(order.stage === 'draft_application' || order.stage === 'technical_appraisal') && (
                      <button
                        onClick={() => {
                          setActiveAppraisalOrder(order);
                          setAppraisalRating(order.appraisalRating || 'beyond_repair');
                          setAppraisalNotes(
                            order.technicalAppraisalNotes ||
                              '经医工科拆机检测，核心组件老化严重且原厂配件已停产，维修费用明显高于残余使用价值，建议按国有资产报废流程处置。'
                          );
                        }}
                        className="px-2.5 py-1 text-white bg-amber-600 hover:bg-amber-700 rounded text-xs font-medium transition-colors inline-flex items-center gap-1 whitespace-nowrap"
                      >
                        <ClipboardCheck className="w-3 h-3" />
                        医工技术鉴定
                      </button>
                    )}

                    {/* 专家联审签字 */}
                    {order.stage === 'expert_committee_review' && (
                      <button
                        onClick={() => {
                          setActiveSignOrder(order);
                          const nextPending = order.expertSignatures.find(s => s.verdict !== 'approved');
                          if (nextPending) {
                            setExpertRole(nextPending.role);
                          }
                          setSignComment('经审核，符合国有资产处置规定，同意报废。');
                        }}
                        className="px-2.5 py-1 text-white bg-blue-600 hover:bg-blue-700 rounded text-xs font-medium transition-colors inline-flex items-center gap-1 whitespace-nowrap"
                      >
                        <UserCheck className="w-3 h-3" />
                        专家联签
                      </button>
                    )}

                    {/* 环保与数据安全核准 */}
                    {order.stage === 'environmental_safety_clearance' && (
                      <button
                        onClick={() => {
                          setActiveEnvOrder(order);
                          setEnvPatientDataCleared(true);
                          setEnvHazardChecked(true);
                          setEnvPermitNo(order.radiationTransferPermitNo || '');
                          setEnvRecycleAgency(order.heavyMetalRecycleAgency || '五莲县公共资源交易中心再生医疗物资回收专包');
                        }}
                        className="px-2.5 py-1 text-white bg-purple-600 hover:bg-purple-700 rounded text-xs font-medium transition-colors inline-flex items-center gap-1 whitespace-nowrap"
                      >
                        <ShieldAlert className="w-3 h-3" />
                        环保与数据核准
                      </button>
                    )}

                    {/* 财政批复与残值录入 */}
                    {order.stage === 'fiscal_approval' && (
                      <button
                        onClick={() => setActiveFiscalOrder(order)}
                        className="px-2.5 py-1 text-white bg-indigo-600 hover:bg-indigo-700 rounded text-xs font-medium transition-colors inline-flex items-center gap-1 whitespace-nowrap"
                      >
                        <Coins className="w-3 h-3" />
                        录入批文与残值
                      </button>
                    )}

                    {/* 最终台账销账 */}
                    {order.stage === 'disposal_auction_destruction' && !order.isLedgerDeregistered && (
                      <button
                        onClick={() => setPendingDeregisterOrder(order)}
                        className="px-2.5 py-1 text-white bg-rose-600 hover:bg-rose-700 rounded text-xs font-medium transition-colors inline-flex items-center gap-1 whitespace-nowrap"
                      >
                        <Trash2 className="w-3 h-3" />
                        确认台账销账
                      </button>
                    )}

                    {/* 报废→预算/替换更新闭环入口 */}
                    {(order.isLedgerDeregistered || order.stage === 'disposal_auction_destruction') && (
                      <>
                        {order.linkedReplacementDemandId ? (
                          <button
                            type="button"
                            onClick={() => onNavigateToBudget?.()}
                            className="px-2.5 py-1 text-emerald-700 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 rounded text-xs font-medium transition-colors inline-flex items-center gap-1 whitespace-nowrap"
                            title="查看已纳入年度更新预算池的需求记录"
                          >
                            <Wallet className="w-3 h-3" />
                            已入更新池
                          </button>
                        ) : (
                          <button
                            type="button"
                            disabled={enqueuingBudgetId === order.id}
                            onClick={() => void handleEnqueueReplacementDemand(order)}
                            className="px-2.5 py-1 text-amber-800 bg-amber-50 hover:bg-amber-100 border border-amber-200 rounded text-xs font-medium transition-colors inline-flex items-center gap-1 whitespace-nowrap disabled:opacity-50"
                          >
                            <Wallet className="w-3 h-3" />
                            {enqueuingBudgetId === order.id ? '入池中...' : '纳入更新预算池'}
                          </button>
                        )}
                        {onCreateReplacementApproval && (
                          <button
                            type="button"
                            onClick={() => handleLaunchReplacementApproval(order)}
                            className="px-2.5 py-1 text-blue-700 bg-blue-50 hover:bg-blue-100 border border-blue-200 rounded text-xs font-medium transition-colors inline-flex items-center gap-1 whitespace-nowrap"
                          >
                            <RefreshCw className="w-3 h-3" />
                            发起替换申请
                          </button>
                        )}
                      </>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* 新建报废申请模态框 */}
      {isNewApplyModalOpen && (
        <div className="fixed inset-0 z-50 overflow-y-auto bg-slate-900/50 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white rounded-xl shadow-2xl max-w-lg w-full p-6 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="text-base font-bold text-slate-900">发起医疗设备报废技术鉴定申请</h3>
              <button
                onClick={() => setIsNewApplyModalOpen(false)}
                className="text-slate-400 hover:text-slate-600 text-lg font-bold"
              >
                ×
              </button>
            </div>

            <form onSubmit={handleCreateApply} className="space-y-3.5 text-xs">
              <div>
                <label className="block text-slate-700 font-medium mb-1">选择报废目标设备</label>
                <select
                  required
                  value={selectedEquipmentId}
                  onChange={(e) => setSelectedEquipmentId(e.target.value)}
                  className="w-full p-2 border border-slate-300 rounded-lg text-slate-800 focus:outline-none focus:ring-1 focus:ring-rose-500"
                >
                  <option value="">-- 请选择全院在用或待修设备 --</option>
                  {equipmentList.map(eq => (
                    <option key={eq.id} value={eq.id}>
                      [{eq.department}] {eq.name} ({eq.assetNo || eq.id}) - 原值: ¥{(eq.purchasePrice || 0).toLocaleString()}
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-slate-700 font-medium mb-1">申请责任人</label>
                  <input
                    type="text"
                    required
                    value={applicantName}
                    onChange={(e) => setApplicantName(e.target.value)}
                    className="w-full p-2 border border-slate-300 rounded-lg text-slate-800 focus:outline-none focus:ring-1 focus:ring-rose-500"
                  />
                </div>
                <div>
                  <label className="block text-slate-700 font-medium mb-1">联系电话</label>
                  <input
                    type="text"
                    required
                    value={applicantPhone}
                    onChange={(e) => setApplicantPhone(e.target.value)}
                    className="w-full p-2 border border-slate-300 rounded-lg text-slate-800 focus:outline-none focus:ring-1 focus:ring-rose-500 font-mono"
                  />
                </div>
              </div>

              <div>
                <label className="block text-slate-700 font-medium mb-1">报废主要原因类型</label>
                <select
                  value={reasonType}
                  onChange={(e) => setReasonType(e.target.value as ScrapReasonType)}
                  className="w-full p-2 border border-slate-300 rounded-lg text-slate-800 focus:outline-none focus:ring-1 focus:ring-rose-500"
                >
                  <option value="exceeded_lifespan">达到或超过国家规定使用年限且性能指标严重老化</option>
                  <option value="maintenance_cost_excessive">累计维修维护费用超过设备原值50%，丧失修复价值</option>
                  <option value="damaged_unrepairable">严重损坏、关键零配件已停产无法修复</option>
                  <option value="safety_environmental_hazard">存在严重电气安全、辐射超标或生物安全隐患</option>
                  <option value="technology_obsolete">国家明令淘汰或落后无法满足基本临床要求</option>
                </select>
              </div>

              <div>
                <label className="block text-slate-700 font-medium mb-1">详细故障现状阐述与报废事实说明</label>
                <textarea
                  required
                  rows={3}
                  placeholder="说明设备实际运转故障状况、停用原因及零配件短缺事实..."
                  value={reasonDetail}
                  onChange={(e) => setReasonDetail(e.target.value)}
                  className="w-full p-2 border border-slate-300 rounded-lg text-slate-800 focus:outline-none focus:ring-1 focus:ring-rose-500"
                />
              </div>

              <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setIsNewApplyModalOpen(false)}
                  className="px-4 py-2 border border-slate-300 text-slate-600 rounded-lg hover:bg-slate-50 transition-colors"
                >
                  取消
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 bg-rose-600 text-white rounded-lg hover:bg-rose-700 transition-colors font-medium shadow-sm"
                >
                  提交医工技术鉴定
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* 医工技术鉴定模态框 */}
      {activeAppraisalOrder && (
        <div className="fixed inset-0 z-50 overflow-y-auto bg-slate-900/50 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white rounded-xl border border-slate-200 max-w-md w-full p-6 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="text-base font-bold text-slate-900">医工技术鉴定与价值评定</h3>
              <button
                onClick={() => setActiveAppraisalOrder(null)}
                className="text-slate-400 hover:text-slate-600 text-lg font-bold"
              >
                ×
              </button>
            </div>

            <div className="p-3 bg-slate-50 rounded-lg text-xs space-y-1">
              <div><strong>目标设备：</strong>{activeAppraisalOrder.equipmentName}</div>
              <div><strong>资产编号 / 科室：</strong>{activeAppraisalOrder.assetNumber} · {activeAppraisalOrder.department}</div>
              <div className="font-mono tabular-nums">
                <strong>原值 / 维修占比：</strong>¥{activeAppraisalOrder.originalValue.toLocaleString()} · {activeAppraisalOrder.repairToValueRatio}%
              </div>
            </div>

            <div className="space-y-3 text-xs">
              <div>
                <label className="block text-slate-700 font-medium mb-1">技术鉴定结论分级</label>
                <select
                  value={appraisalRating}
                  onChange={(e) => setAppraisalRating(e.target.value as 'repairable' | 'high_cost_unworthy' | 'beyond_repair')}
                  className="w-full p-2 border border-slate-300 rounded-lg text-slate-800 focus:outline-none focus:ring-1 focus:ring-amber-500"
                >
                  <option value="beyond_repair">核心件停产/损坏，彻底无法修复</option>
                  <option value="high_cost_unworthy">修复费用过高（&gt;原值50%），无修复价值</option>
                  <option value="repairable">可修复但性能落后于现行临床规范</option>
                </select>
              </div>
              <div>
                <label className="block text-slate-700 font-medium mb-1">医工拆机检测与技术鉴定意见</label>
                <textarea
                  rows={3}
                  value={appraisalNotes}
                  onChange={(e) => setAppraisalNotes(e.target.value)}
                  className="w-full p-2 border border-slate-300 rounded-lg text-slate-800 focus:outline-none focus:ring-1 focus:ring-amber-500"
                />
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
              <button
                onClick={() => setActiveAppraisalOrder(null)}
                className="px-4 py-2 border border-slate-300 text-slate-600 rounded-lg hover:bg-slate-50 text-xs transition-colors"
              >
                取消
              </button>
              <button
                onClick={handleConfirmAppraisal}
                className="px-4 py-2 bg-amber-600 text-white rounded-lg hover:bg-amber-700 text-xs font-medium transition-colors"
              >
                提交鉴定并转专家联审
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 环保与患者数据安全核准模态框 */}
      {activeEnvOrder && (
        <div className="fixed inset-0 z-50 overflow-y-auto bg-slate-900/50 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white rounded-xl border border-slate-200 max-w-md w-full p-6 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="text-base font-bold text-slate-900">环保合规与患者隐私数据清除核准</h3>
              <button
                onClick={() => setActiveEnvOrder(null)}
                className="text-slate-400 hover:text-slate-600 text-lg font-bold"
              >
                ×
              </button>
            </div>

            <div className="space-y-3 text-xs">
              <label className="flex items-start gap-2 p-2.5 bg-slate-50 rounded-lg border border-slate-200 cursor-pointer">
                <input
                  type="checkbox"
                  checked={envPatientDataCleared}
                  onChange={(e) => setEnvPatientDataCleared(e.target.checked)}
                  className="mt-0.5 rounded border-slate-300 text-purple-600"
                />
                <span>已确认彻底清除设备硬盘/存储卡中的患者 DICOM 影像与个人健康信息（PHI 脱敏核销）</span>
              </label>
              <label className="flex items-start gap-2 p-2.5 bg-slate-50 rounded-lg border border-slate-200 cursor-pointer">
                <input
                  type="checkbox"
                  checked={envHazardChecked}
                  onChange={(e) => setEnvHazardChecked(e.target.checked)}
                  className="mt-0.5 rounded border-slate-300 text-purple-600"
                />
                <span>已核验放射源/含汞含铅蓄电池及危废部件安全隔离与无害化交接条件</span>
              </label>
              <div>
                <label className="block text-slate-700 font-medium mb-1">环保/放射源转移备案号（选填）</label>
                <input
                  type="text"
                  value={envPermitNo}
                  onChange={(e) => setEnvPermitNo(e.target.value)}
                  placeholder="如：鲁环辐转[2026]018号"
                  className="w-full p-2 border border-slate-300 rounded-lg text-slate-800 font-mono"
                />
              </div>
              <div>
                <label className="block text-slate-700 font-medium mb-1">危废/电子资产回收资质单位</label>
                <input
                  type="text"
                  value={envRecycleAgency}
                  onChange={(e) => setEnvRecycleAgency(e.target.value)}
                  className="w-full p-2 border border-slate-300 rounded-lg text-slate-800"
                />
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
              <button
                onClick={() => setActiveEnvOrder(null)}
                className="px-4 py-2 border border-slate-300 text-slate-600 rounded-lg hover:bg-slate-50 text-xs transition-colors"
              >
                取消
              </button>
              <button
                disabled={!envPatientDataCleared || !envHazardChecked}
                onClick={handleConfirmEnvClearance}
                className="px-4 py-2 bg-purple-600 text-white rounded-lg hover:bg-purple-700 text-xs font-medium transition-colors disabled:opacity-50"
              >
                确认核准并转财政批复
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 专家联审签字模态框 */}
      {activeSignOrder && (
        <div className="fixed inset-0 z-50 overflow-y-auto bg-slate-900/50 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white rounded-xl shadow-2xl max-w-md w-full p-6 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="text-base font-bold text-slate-900">固定资产处置专家评审委员会联审联签</h3>
              <button
                onClick={() => setActiveSignOrder(null)}
                className="text-slate-400 hover:text-slate-600 text-lg font-bold"
              >
                ×
              </button>
            </div>

            <div className="p-3 bg-slate-50 rounded-lg text-xs space-y-1">
              <div><strong>报废设备：</strong> {activeSignOrder.equipmentName}</div>
              <div><strong>资产编号：</strong> {activeSignOrder.assetNumber}</div>
              <div><strong>原值：</strong> ¥{activeSignOrder.originalValue.toLocaleString()}</div>
            </div>

            <div className="space-y-3 text-xs">
              <div>
                <label className="block text-slate-700 font-medium mb-1">选择签署身份角色</label>
                <select
                  value={expertRole}
                  onChange={(e: any) => setExpertRole(e.target.value)}
                  className="w-full p-2 border border-slate-300 rounded-lg text-slate-800 focus:outline-none focus:ring-1 focus:ring-blue-500"
                >
                  <option value="equipment_director">医学装备科科长 (孙建国)</option>
                  <option value="finance_director">财务资产管理科长 (周立新)</option>
                  <option value="vp_medical_technology">分管业务副院长 (崔维)</option>
                  <option value="biomedical_engineer">医工技术鉴定人 (李思齐)</option>
                </select>
              </div>

              <div>
                <label className="block text-slate-700 font-medium mb-1">评审联签意见</label>
                <textarea
                  rows={2}
                  value={signComment}
                  onChange={(e) => setSignComment(e.target.value)}
                  className="w-full p-2 border border-slate-300 rounded-lg text-slate-800 focus:outline-none focus:ring-1 focus:ring-blue-500"
                />
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
              <button
                onClick={() => setActiveSignOrder(null)}
                className="px-4 py-2 border border-slate-300 text-slate-600 rounded-lg hover:bg-slate-50 text-xs transition-colors"
              >
                取消
              </button>
              <button
                onClick={handleConfirmSignature}
                className="px-4 py-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700 text-xs font-medium shadow-sm transition-colors"
              >
                签署同意并加盖电子签章
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 财政批复与处置变现模态框 */}
      {activeFiscalOrder && (
        <div className="fixed inset-0 z-50 overflow-y-auto bg-slate-900/50 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white rounded-xl shadow-2xl max-w-md w-full p-6 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="text-base font-bold text-slate-900">录入财政国资批文与残值变现</h3>
              <button
                onClick={() => setActiveFiscalOrder(null)}
                className="text-slate-400 hover:text-slate-600 text-lg font-bold"
              >
                ×
              </button>
            </div>

            <div className="space-y-3 text-xs">
              <div>
                <label className="block text-slate-700 font-medium mb-1">财政/卫健国资处置批复文号</label>
                <input
                  type="text"
                  required
                  value={fiscalBatchNo}
                  onChange={(e) => setFiscalBatchNo(e.target.value)}
                  className="w-full p-2 border border-slate-300 rounded-lg text-slate-800 focus:outline-none focus:ring-1 focus:ring-indigo-500 font-mono"
                />
              </div>

              <div>
                <label className="block text-slate-700 font-medium mb-1">公开竞拍处置成交残值金额 (元)</label>
                <input
                  type="number"
                  required
                  value={salvageAmount}
                  onChange={(e) => setSalvageAmount(e.target.value)}
                  className="w-full p-2 border border-slate-300 rounded-lg text-slate-800 focus:outline-none focus:ring-1 focus:ring-indigo-500 font-mono"
                />
              </div>

              <div>
                <label className="block text-slate-700 font-medium mb-1">具备资质的回收承接单位</label>
                <input
                  type="text"
                  required
                  value={disposalAgency}
                  onChange={(e) => setDisposalAgency(e.target.value)}
                  className="w-full p-2 border border-slate-300 rounded-lg text-slate-800 focus:outline-none focus:ring-1 focus:ring-indigo-500"
                />
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
              <button
                onClick={() => setActiveFiscalOrder(null)}
                className="px-4 py-2 border border-slate-300 text-slate-600 rounded-lg hover:bg-slate-50 text-xs transition-colors"
              >
                取消
              </button>
              <button
                onClick={handleConfirmFiscalAndDisposal}
                className="px-4 py-2 bg-indigo-600 text-white rounded-lg hover:bg-indigo-700 text-xs font-medium shadow-sm transition-colors"
              >
                保存批文并转入移交处置
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 终审销账二次确认弹窗 */}
      {pendingDeregisterOrder && (
        <div
          className="fixed inset-0 z-50 overflow-y-auto bg-slate-900/50 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setPendingDeregisterOrder(null)}
        >
          <div
            className="bg-white rounded-xl border border-slate-200 max-w-md w-full p-6 space-y-4"
            onClick={e => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3 border-b border-slate-100 pb-3">
              <div>
                <h3 className="text-base font-bold text-slate-900">确认执行固定资产台账终审销账</h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  核销后将自动同步三处：报废归档、主台账锁定「停用/报废」、草料活码标红停用
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPendingDeregisterOrder(null)}
                className="text-slate-400 hover:text-slate-600 text-lg font-bold leading-none"
                aria-label="关闭弹窗"
              >
                ×
              </button>
            </div>

            <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-lg text-xs space-y-1.5">
              <div className="flex justify-between gap-2">
                <span className="text-slate-500">报废设备</span>
                <span className="font-semibold text-slate-900 text-right">{pendingDeregisterOrder.equipmentName}</span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-slate-500">资产编号 / 单号</span>
                <span className="font-mono tabular-nums text-slate-800">
                  {pendingDeregisterOrder.assetNumber} · {pendingDeregisterOrder.applicationNo}
                </span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-slate-500">归属科室 / 原值</span>
                <span className="font-mono tabular-nums text-slate-800">
                  {pendingDeregisterOrder.department} · ¥{pendingDeregisterOrder.originalValue.toLocaleString()}
                </span>
              </div>
              {pendingDeregisterOrder.fiscalApprovalBatchNo && (
                <div className="flex justify-between gap-2">
                  <span className="text-slate-500">财政处置批文</span>
                  <span className="font-mono text-slate-800">{pendingDeregisterOrder.fiscalApprovalBatchNo}</span>
                </div>
              )}
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setPendingDeregisterOrder(null)}
                className="px-4 py-2 border border-slate-200 text-slate-600 rounded-lg hover:bg-slate-50 text-xs font-medium transition-colors whitespace-nowrap"
              >
                取消
              </button>
              <button
                type="button"
                onClick={() => executeFinalDeregister(pendingDeregisterOrder)}
                className="px-4 py-2 bg-rose-600 text-white rounded-lg hover:bg-rose-700 text-xs font-semibold transition-colors whitespace-nowrap"
              >
                确认销账并同步活码
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 报废审批表打印模态框 */}
      <ScrapApprovalPrintModal
        isOpen={isPrintModalOpen}
        onClose={() => setIsPrintModalOpen(false)}
        order={selectedOrderForPrint}
      />
    </div>
  );
};
