import { ApprovalApplication } from '../types/approvalTypes';
import { HospitalProjectRecord } from '../types/hospitalProjectLedgerTypes';
import { BiddingProject, VendorCollaborationOrder } from '../types/vendorCollaborationTypes';
import {
  ContractStatus,
  ContractType,
  ContractWithStats,
  InvoiceVerificationChecks,
  ProcurementContractRecord,
  ProcurementInvoiceRecord,
  ProjectClosureSummary,
  ProjectPrerequisiteStatus
} from '../types/contractInvoiceTypes';
import { evaluateProjectAuditCompliance, getEffectiveProjectAmount } from './complianceAuditEngine';
import { resolveHospitalCodingChain } from './hospitalCodingStandard';
import {
  yuanToFen,
  fenToYuan,
  fenToYuanString,
  sumYuanToFen,
  checkTaxBalanceExact
} from './moneyPrecision';

export const HOSPITAL_BUYER_STANDARD = {
  name: '五莲县人民医院',
  taxId: '12371121494574329G',
  addressPhone: '山东省五莲县县城利民路50号 0633-2252026',
  bankAccount: '中国工商银行五莲支行 1616020409024907154'
} as const;

export const SMALL_PROJECT_DIRECT_MAX_AMOUNT = 5000;

export const CONTRACT_TYPE_LABELS: Record<ContractType, string> = {
  equipment_procurement: '设备购销合同',
  maintenance_service: '维保服务合同',
  metrology_testing: '计量与状态检测合同',
  minor_repair: '专项维修协议',
  consumable_accessory: '配套耗材与配件合同'
};

export const CONTRACT_STATUS_LABELS: Record<ContractStatus, string> = {
  active: '履约中 · 待开票',
  partially_invoiced: '分期核销中',
  fully_invoiced: '已全额开票',
  expiring_soon: '临期需续签',
  archived: '已闭环归档'
};

export function normalizeInvoiceNumber(raw?: string): string {
  return String(raw || '').replace(/\s+/g, '').trim().toUpperCase();
}

export function normalizeTaxId(raw?: string): string {
  return String(raw || '').replace(/\s+/g, '').trim().toUpperCase();
}

export function amountToChineseCurrency(amount: number): string {
  const num = Number(amount);
  if (!Number.isFinite(num) || num < 0) return '零圆整';
  const totalFen = yuanToFen(num);
  if (totalFen === 0) return '零圆整';
  const digits = ['零', '壹', '贰', '叁', '肆', '伍', '陆', '柒', '捌', '玖'];
  const radices = ['', '拾', '佰', '仟'];
  const bigRadices = ['', '万', '亿'];
  const decimals = ['角', '分'];
  const fixed = fenToYuanString(totalFen);
  const [intPart, decPart] = fixed.split('.');
  let output = '';

  if (Number(intPart) > 0) {
    let zeroCount = 0;
    const intLen = intPart.length;
    for (let i = 0; i < intLen; i++) {
      const p = intLen - i - 1;
      const d = Number(intPart[i]);
      const quotient = Math.floor(p / 4);
      const modulus = p % 4;
      if (d === 0) {
        zeroCount++;
      } else {
        if (zeroCount > 0) output += digits[0];
        zeroCount = 0;
        output += digits[d] + radices[modulus];
      }
      if (modulus === 0 && zeroCount < 4) {
        output += bigRadices[quotient];
      }
    }
    output += '圆';
  }

  if (decPart === '00') {
    output += '整';
  } else {
    const jiao = Number(decPart[0]);
    const fen = Number(decPart[1]);
    if (jiao > 0) output += digits[jiao] + decimals[0];
    else if (Number(intPart) > 0 && fen > 0) output += digits[0];
    if (fen > 0) output += digits[fen] + decimals[1];
  }
  return output;
}

/**
 * 评估单个项目台账记录是否满足录入合同与直连发票的前置合规手续要求
 */
export function evaluateProjectForContractInvoice(
  project: HospitalProjectRecord,
  ctx?: {
    approvals?: ApprovalApplication[];
    vendorOrders?: VendorCollaborationOrder[];
    biddingProjects?: BiddingProject[];
  }
): ProjectPrerequisiteStatus {
  const auditEval = evaluateProjectAuditCompliance(project, ctx);
  const effectiveAmount = getEffectiveProjectAmount(project);
  const chain = resolveHospitalCodingChain(project.id);

  const hasApproval = auditEval.pillarApproval.passed;
  const hasPricingCompliance = auditEval.pillarPricing.passed;
  const hasMinutes = auditEval.pillarMinutes.passed;
  const preStatus = String(project.preApprovalStatus || '');
  const hasPreApproval =
    preStatus.includes('并通过') ||
    preStatus.includes('已打印') ||
    Boolean(project.preApprovalPassTime) ||
    Boolean(project.complianceDossier?.auditLockedCleared);

  const blockingReasons: string[] = [];
  if (!hasApproval) {
    blockingReasons.push(`缺少立项申请审批通过手续（当前：${project.approvalStatus || '未申请'}）`);
  }
  if (!hasPricingCompliance) {
    blockingReasons.push(`缺少${auditEval.requiredModeMeta.shortLabel}定标手续（${auditEval.pillarPricing.detail}）`);
  }
  if (!hasPreApproval) {
    blockingReasons.push(`费用预批单尚未通过（当前：${project.preApprovalStatus || '未打印预批'}）`);
  }
  if (!hasMinutes && !auditEval.isLegacyHistorical) {
    blockingReasons.push('缺少对应采购/议价会议纪要留痕');
  }

  const canCreateContract = hasApproval && hasPreApproval && hasPricingCompliance && (hasMinutes || auditEval.isLegacyHistorical);
  const withinSmallDirectCap = effectiveAmount > 0 && effectiveAmount <= SMALL_PROJECT_DIRECT_MAX_AMOUNT;
  const canCreateDirectInvoice = canCreateContract && withinSmallDirectCap;

  let directInvoiceIneligibleReason: string | undefined;
  if (!canCreateContract) {
    directInvoiceIneligibleReason = '项目前置审批或预批手续尚未完备，禁止跳过手续直接登记发票';
  } else if (!withinSmallDirectCap) {
    directInvoiceIneligibleReason =
      effectiveAmount <= 0
        ? '项目核定金额为 ¥0，需先确认收费立项预算'
        : `项目核定金额 ¥${effectiveAmount.toLocaleString('zh-CN', { minimumFractionDigits: 2 })} 超过小额免签合同上限（¥${SMALL_PROJECT_DIRECT_MAX_AMOUNT.toLocaleString()}），须先登记正式合同再关联发票`;
  }

  return {
    projectId: project.id,
    projectName: project.projectName,
    department: project.department,
    category: project.category || '设备管理项目',
    vendorName: project.vendor?.companyName || '',
    approvedAmount: effectiveAmount,
    approvalDocLabel:
      project.complianceDossier?.approvalProof?.electronicApprovalId ||
      project.complianceDossier?.approvalProof?.paperDocNo ||
      (hasApproval ? `立项批件 #${project.id}` : '待补办审批'),
    preApprovalDocLabel: hasPreApproval ? `预批单 ${chain.preApproval.docNo}` : '待打印并通过预批',
    hasApproval,
    approvalDetail: auditEval.pillarApproval.detail,
    hasPricingCompliance,
    pricingDetail: auditEval.pillarPricing.detail,
    hasPreApproval,
    preApprovalDetail: hasPreApproval
      ? `${project.preApprovalStatus || '已通过'}${project.preApprovalPrintDate ? ` (${project.preApprovalPrintDate})` : ''}`
      : '尚未完成费用预批单签批通过',
    hasMinutes,
    minutesDetail: auditEval.pillarMinutes.detail,
    canCreateContract,
    canCreateDirectInvoice,
    directInvoiceIneligibleReason,
    blockingReasons
  };
}

/**
 * 计算合同核销统计与自动状态
 */
export function computeContractWithStats(
  contract: ProcurementContractRecord,
  invoices: ProcurementInvoiceRecord[]
): ContractWithStats {
  const linked = invoices.filter(inv => inv.bindingMode === 'contract' && inv.contractId === contract.id);
  const invoicedFen = sumYuanToFen(linked.map(inv => inv.totalAmount));
  const totalFen = yuanToFen(contract.totalAmount);
  const remainingFen = Math.max(0, totalFen - invoicedFen);
  const invoicedAmount = fenToYuan(invoicedFen);
  const remainingAmount = fenToYuan(remainingFen);
  const invoicingRate = totalFen > 0 ? Math.min(100, Number(((invoicedFen / totalFen) * 100).toFixed(1))) : 0;

  let derivedStatus: ContractStatus = contract.status;
  if (contract.status !== 'archived') {
    if (totalFen > 0 && invoicedFen >= totalFen - 1) {
      derivedStatus = 'fully_invoiced';
    } else if (invoicedFen > 0) {
      derivedStatus = 'partially_invoiced';
    } else {
      const endMs = Date.parse(contract.endDate || '');
      const nowMs = Date.now();
      if (Number.isFinite(endMs) && endMs > nowMs && endMs - nowMs <= 45 * 24 * 3600 * 1000) {
        derivedStatus = 'expiring_soon';
      } else {
        derivedStatus = 'active';
      }
    }
  }

  return {
    ...contract,
    status: derivedStatus,
    invoicedAmount,
    remainingAmount,
    invoiceCount: linked.length,
    invoicingRate
  };
}

/**
 * 发票入库前四重合规校验（抬头核验 / 算术核验 / 防重复报销 / 合同与预批额度校验）
 */
export function validateInvoiceIntegrity(params: {
  bindingMode: 'contract' | 'small_project_direct';
  projectPrereq?: ProjectPrerequisiteStatus | null;
  contract?: ProcurementContractRecord | null;
  noContractExemptionReason?: string;
  invoiceNumber: string;
  buyerName: string;
  buyerTaxId: string;
  amountWithoutTax: number;
  taxAmount: number;
  totalAmount: number;
  existingInvoices: ProcurementInvoiceRecord[];
  ignoreInvoiceId?: string;
}): { valid: boolean; errors: string[]; checks: InvoiceVerificationChecks } {
  const errors: string[] = [];
  const {
    bindingMode,
    projectPrereq,
    contract,
    noContractExemptionReason,
    invoiceNumber,
    buyerName,
    buyerTaxId,
    amountWithoutTax,
    taxAmount,
    totalAmount,
    existingInvoices,
    ignoreInvoiceId
  } = params;

  // 0. 前置项目与绑定模式强制校验（杜绝孤儿发票）
  if (!projectPrereq) {
    errors.push('必须先关联有效的「设备项目台账」记录，禁止录入孤儿发票');
  } else if (!projectPrereq.canCreateContract) {
    errors.push(`关联项目 #${projectPrereq.projectId} 前置手续未齐备：${projectPrereq.blockingReasons.join('；')}`);
  }

  if (bindingMode === 'contract') {
    if (!contract) {
      errors.push('当前为「关联正式合同」模式，请先选择已建档的正式合同');
    } else if (projectPrereq && !contract.linkedProjectIds.includes(projectPrereq.projectId)) {
      errors.push(`所选合同 ${contract.contractNo} 未绑定项目 #${projectPrereq.projectId}，禁止跨项目挂账`);
    }
  } else {
    if (projectPrereq && !projectPrereq.canCreateDirectInvoice) {
      errors.push(projectPrereq.directInvoiceIneligibleReason || '该项目不符合小额免签合同直连发票条件');
    }
    if (Number(totalAmount || 0) > SMALL_PROJECT_DIRECT_MAX_AMOUNT) {
      errors.push(`发票价税合计超过 ¥${SMALL_PROJECT_DIRECT_MAX_AMOUNT.toLocaleString()}，按内控规定必须先签订正式合同`);
    }
    if (!String(noContractExemptionReason || '').trim()) {
      errors.push('小额免签合同直连模式必须填写免签合同依据说明');
    }
  }

  // 1. 购买方抬头与纳税人识别号核验
  const cleanBuyerName = String(buyerName || '').trim();
  const cleanBuyerTax = normalizeTaxId(buyerTaxId);
  const buyerNameOk = cleanBuyerName.includes(HOSPITAL_BUYER_STANDARD.name);
  const buyerTaxOk = !cleanBuyerTax || cleanBuyerTax === HOSPITAL_BUYER_STANDARD.taxId;
  const buyerMatch = buyerNameOk && buyerTaxOk;
  const buyerMessage = buyerMatch
    ? `购买方抬头与税号一致（${HOSPITAL_BUYER_STANDARD.name}）`
    : `购买方抬头或税号与标准不符（应为 ${HOSPITAL_BUYER_STANDARD.name} / ${HOSPITAL_BUYER_STANDARD.taxId}）`;
  if (!buyerMatch) {
    errors.push(buyerMessage);
  }

  // 2. 价税算术平衡核验（全程整数「分」零误差校验，兼容税控开票 ≤ 5 分尾差）
  const balance = checkTaxBalanceExact(amountWithoutTax, taxAmount, totalAmount, 5);
  const mathValid = balance.valid;
  const mathMessage = mathValid
    ? `价税平衡通过（¥${fenToYuanString(balance.preTaxFen)} + ¥${fenToYuanString(balance.taxFen)} = ¥${fenToYuanString(balance.totalFen)}）`
    : `票面金额算术不平衡：不含税 ¥${fenToYuanString(balance.preTaxFen)} + 税额 ¥${fenToYuanString(balance.taxFen)} ≠ 价税合计 ¥${fenToYuanString(balance.totalFen)}`;
  if (!mathValid) {
    errors.push(mathMessage);
  }

  // 3. 全院发票号码防重复报销核验
  const normNo = normalizeInvoiceNumber(invoiceNumber);
  const dup = normNo
    ? existingInvoices.find(
        inv => inv.id !== ignoreInvoiceId && normalizeInvoiceNumber(inv.invoiceNumber) === normNo
      )
    : undefined;
  const duplicateFree = Boolean(normNo) && !dup;
  const duplicateMessage = !normNo
    ? '请输入或识别完整的发票号码'
    : dup
    ? `防重复报销拦截：发票号 ${normNo} 已于 ${dup.invoiceDate} 归档至项目 #${dup.projectId}（${dup.projectName}）`
    : `全院发票查重通过，无重复报销记录`;
  if (!duplicateFree) {
    errors.push(duplicateMessage);
  }

  // 4. 合同总额 / 预批额度余额防超开核验（整数「分」零误差比对）
  let budgetWithinLimit = true;
  let budgetMessage = '核销额度充足';
  if (bindingMode === 'contract' && contract) {
    const alreadyInvoicedFen = sumYuanToFen(
      existingInvoices
        .filter(inv => inv.id !== ignoreInvoiceId && inv.bindingMode === 'contract' && inv.contractId === contract.id)
        .map(inv => inv.totalAmount)
    );
    const nextSumFen = alreadyInvoicedFen + balance.totalFen;
    const capFen = yuanToFen(contract.totalAmount);
    if (capFen > 0 && nextSumFen > capFen + 1) {
      budgetWithinLimit = false;
      budgetMessage = `超合同总额拦截：合同总额 ¥${fenToYuanString(capFen)}，已核销 ¥${fenToYuanString(alreadyInvoicedFen)}，本次 ¥${fenToYuanString(balance.totalFen)} 将超额 ¥${fenToYuanString(nextSumFen - capFen)}`;
      errors.push(budgetMessage);
    } else {
      const remFen = Math.max(0, capFen - nextSumFen);
      budgetMessage = `合同额度校验通过：本次核销后累计 ¥${fenToYuanString(nextSumFen)} / ¥${fenToYuanString(capFen)}（剩余 ¥${fenToYuanString(remFen)}）`;
    }
  } else if (bindingMode === 'small_project_direct' && projectPrereq) {
    const alreadyInvoicedFen = sumYuanToFen(
      existingInvoices
        .filter(inv => inv.id !== ignoreInvoiceId && inv.projectId === projectPrereq.projectId)
        .map(inv => inv.totalAmount)
    );
    const nextSumFen = alreadyInvoicedFen + balance.totalFen;
    const capFen = yuanToFen(projectPrereq.approvedAmount || SMALL_PROJECT_DIRECT_MAX_AMOUNT);
    if (capFen > 0 && nextSumFen > capFen + 1) {
      budgetWithinLimit = false;
      budgetMessage = `超预批核定金额拦截：项目预批额度 ¥${fenToYuanString(capFen)}，已开票 ¥${fenToYuanString(alreadyInvoicedFen)}，本次将超额 ¥${fenToYuanString(nextSumFen - capFen)}`;
      errors.push(budgetMessage);
    } else {
      budgetMessage = `小额预批额度校验通过：累计 ¥${fenToYuanString(nextSumFen)} / ¥${fenToYuanString(capFen)}`;
    }
  }

  return {
    valid: errors.length === 0,
    errors,
    checks: {
      buyerMatch,
      buyerMessage,
      mathValid,
      mathMessage,
      duplicateFree,
      duplicateMessage,
      budgetWithinLimit,
      budgetMessage
    }
  };
}

/**
 * 构建每个项目的全链条手续闭环汇总
 */
export function buildProjectClosureSummaries(
  projects: HospitalProjectRecord[],
  contracts: ProcurementContractRecord[],
  invoices: ProcurementInvoiceRecord[],
  ctx?: {
    approvals?: ApprovalApplication[];
    vendorOrders?: VendorCollaborationOrder[];
    biddingProjects?: BiddingProject[];
  }
): ProjectClosureSummary[] {
  return projects.map(project => {
    const prerequisite = evaluateProjectForContractInvoice(project, ctx);
    const linkedContracts = contracts.filter(c => c.linkedProjectIds.includes(project.id));
    const linkedInvoices = invoices.filter(i => i.projectId === project.id);
    const contractsTotalFen = sumYuanToFen(linkedContracts.map(c => c.totalAmount));
    const invoicedTotalFen = sumYuanToFen(linkedInvoices.map(i => i.totalAmount));
    const approvedFen = yuanToFen(prerequisite.approvedAmount);
    const contractsTotalAmount = fenToYuan(contractsTotalFen);
    const invoicedTotalAmount = fenToYuan(invoicedTotalFen);

    let closureStage: ProjectClosureSummary['closureStage'] = 'blocked_prereq';
    if (!prerequisite.canCreateContract) {
      closureStage = 'blocked_prereq';
    } else if (
      linkedInvoices.length > 0 &&
      approvedFen > 0 &&
      invoicedTotalFen >= approvedFen - 1
    ) {
      closureStage = 'closed';
    } else if (linkedContracts.length > 0 || linkedInvoices.length > 0) {
      closureStage = 'in_progress';
    } else {
      closureStage = 'ready_for_contract';
    }

    return {
      projectId: project.id,
      projectName: project.projectName,
      department: project.department,
      category: project.category || '设备管理项目',
      approvedAmount: prerequisite.approvedAmount,
      prerequisite,
      contractCount: linkedContracts.length,
      contractsTotalAmount,
      invoiceCount: linkedInvoices.length,
      invoicedTotalAmount,
      closureStage
    };
  });
}

// ============================================================================
// 预置真实业务闭环示例数据（包含用户上传的两张山东华标检测全电 PDF 发票）
// ============================================================================

export const HUABIAO_PDF_STATUS_TEST_URL =
  '/assets/aistudio/dzfp_26922000001366893031_________20261124090725_d8c80a73.pdf';
export const HUABIAO_PDF_STABILITY_TEST_URL =
  '/assets/aistudio/dzfp_26922000001367745871_________20261124090756_2f45ca61.pdf';

export const SEED_CONTRACT_LINKED_PROJECTS: HospitalProjectRecord[] = [
  {
    id: '550',
    department: '医疗设备科',
    repairInfo: '2026年度全院放射诊疗与医疗设备年度状态检测及稳定性检测计划立项',
    repairDate: '2026/2/10',
    approvalStatus: '申请通过',
    approvalDate: '2026/2/12',
    approvalContent: '2026年度全院CT/DR/DSA/牙片机等设备状态检测与稳定性检测委外检测立项申请（预算 ¥42,900.00）',
    approvedDate: '2026/2/18',
    projectName: '2026年度全院放射与医疗设备状态检测及稳定性检测项目',
    preApprovalPrintDate: '2026/2/26',
    inquiryDate: '2026/2/20',
    bargainBatch: '2026年第1批多科室联合议价',
    bargainDate: '2026/2/24',
    deptConfirmStatus: '科室已验收确认',
    deptConfirmContent: '年度状态检测及稳定性检测全部合格并取得CMA检测报告',
    deptConfirmDate: '2026/11/24',
    preApprovalStatus: '已打印并通过',
    preApprovalPassTime: '2026-02-26 15:20',
    dateValidation: '验证通过',
    relatedDocsCount: 5,
    category: '放射与计量检测项目',
    remarks: '1份年度检测服务合同分2张电子发票核销（状态检测费 ¥21,900 + 稳定性检测费 ¥21,000 = ¥42,900）',
    vendor: {
      companyName: '山东华标检测评价有限公司',
      creditCode: '91370211086475559L',
      contactPerson: '林聪聪',
      contactPhone: '0532-86976788',
      address: '山东省青岛市黄岛区井冈山路750号',
      qualification: '放射卫生技术服务机构甲级资质 / CMA检验检测机构资质认定',
      bankName: '中国银行股份有限公司青岛长江中路支行',
      bankAccount: '210421405021',
      rating: 5,
      serviceScope: '医疗放射设备状态检测、稳定性检测、场所辐射防护评价及质量控制检测'
    },
    invoice: {
      invoiceType: '增值税电子普通发票',
      invoiceCode: '全电发票无代码',
      invoiceNumber: '26922000001366893031 / 26922000001367745871',
      amountWithoutTax: 40471.7,
      taxRate: 0.06,
      taxAmount: 2428.3,
      totalAmount: 42900.0,
      totalAmountChinese: '肆万贰仟玖佰圆整',
      invoiceDate: '2026-11-24',
      taxCheckStatus: 'verified',
      taxCheckTime: '2026-11-24 09:12:00',
      taxOffice: '国家税务总局青岛市税务局',
      paymentStatus: '财务核销中',
      paymentDocNo: 'PZ-550-202611'
    },
    complianceDossier: {
      hasCost: true,
      estimatedAmount: 45000,
      approvedBudgetAmount: 42900,
      requiredMode: 'negotiation',
      createdFromStage: 'manual',
      approvalProof: {
        mode: 'both',
        electronicApprovalId: 'APP-2026-JC-0550',
        electronicApprovalTitle: '2026年度全院医疗设备状态检测与稳定性检测委外立项审批',
        electronicStatus: 'approved',
        paperDocNo: '五医装批[2026]018号',
        paperApprover: '分管副院长 / 医学装备管理委员会',
        paperApprovedDate: '2026-02-18',
        verified: true
      },
      comparisonQuotes: [
        {
          id: 'Q-550-1',
          vendorName: '山东华标检测评价有限公司',
          contactPerson: '林聪聪',
          contactPhone: '0532-86976788',
          quoteAmount: 42900,
          deliveryDays: 15,
          warrantyMonths: 12,
          isSelected: true,
          quotedAt: '2026-02-20',
          remarks: '含状态检测 ¥21,900 与稳定性检测 ¥21,000，CMA资质齐全'
        },
        {
          id: 'Q-550-2',
          vendorName: '山东海岳环境与放射检测有限公司',
          quoteAmount: 46800,
          deliveryDays: 20,
          warrantyMonths: 12,
          isSelected: false,
          quotedAt: '2026-02-20'
        },
        {
          id: 'Q-550-3',
          vendorName: '青岛蓝海医学计量技术有限公司',
          quoteAmount: 48200,
          deliveryDays: 18,
          warrantyMonths: 12,
          isSelected: false,
          quotedAt: '2026-02-21'
        }
      ],
      negotiationCompleted: true,
      negotiationFinalPrice: 42900,
      negotiationDate: '2026-02-24',
      negotiationBatch: '2026年第1批多科室联合议价',
      meetingMinutes: [
        {
          id: 'MM-550-1',
          meetingType: 'joint_negotiation',
          title: '2026年度放射与医疗设备检测服务联合议价会议纪要',
          meetingDate: '2026-02-24',
          docNo: '五医议纪[2026]009号',
          hostName: '医工科科长',
          attendees: '医学工程科、放射科、财务科、审计科',
          resolutionSummary: '一致同意由山东华标检测评价有限公司承接2026年状态检测（¥21,900）与稳定性检测（¥21,000），合同总额 ¥42,900.00，按两项检测报告分别开票核销。',
          uploadedBy: '崔伟',
          uploadedAt: '2026-02-25 10:15'
        }
      ],
      auditLockedCleared: true,
      auditTrail: [
        {
          id: 'AT-550-1',
          timestamp: '2026-02-18 14:30',
          operatorName: '崔伟',
          operatorRole: '系统管理员',
          action: '立项审批通过',
          detail: '五医装批[2026]018号审批通过，核定年度检测预算 ¥42,900.00'
        },
        {
          id: 'AT-550-2',
          timestamp: '2026-02-26 15:20',
          operatorName: '崔伟',
          operatorRole: '系统管理员',
          action: '预批单签批通过',
          detail: '已完成多科室联合议价定标并打印费用预批单通过，准予签订年度检测合同'
        }
      ]
    }
  },
  {
    id: '551',
    department: '重症医学科(ICU)',
    repairInfo: 'ICU 3床多参数监护仪血氧主电缆及无创袖带配件更换',
    repairDate: '2026/10/12',
    approvalStatus: '申请通过',
    approvalDate: '2026/10/13',
    approvalContent: '监护仪原装血氧主电缆及血压延长管零星采购更换（核定金额 ¥3,200.00）',
    approvedDate: '2026/10/14',
    projectName: 'ICU监护仪血氧主电缆及附件零星更换',
    preApprovalPrintDate: '2026/10/16',
    inquiryDate: '2026/10/14',
    bargainBatch: '2026年10月零星比价',
    bargainDate: '2026/10/15',
    deptConfirmStatus: '科室已验收',
    deptConfirmContent: '配件已安装测试正常',
    deptConfirmDate: '2026/10/20',
    preApprovalStatus: '已打印并通过',
    preApprovalPassTime: '2026-10-16 11:05',
    dateValidation: '验证通过',
    relatedDocsCount: 3,
    category: '零星配件采购项目',
    remarks: '金额 ≤ ¥5,000，按院内规定凭申请单、三方比价单与费用预批单免签合同直接核销发票',
    vendor: {
      companyName: '济南迈瑞授权医用配件服务商有限公司',
      creditCode: '91370102MA3D88219K',
      contactPerson: '周经理',
      contactPhone: '13853129901',
      address: '山东省济南市历下区经十路11001号',
      qualification: '二类医疗器械经营备案凭证',
      bankName: '中国建设银行济南历下支行',
      bankAccount: '37001616208050128890',
      rating: 5,
      serviceScope: '生命信息与支持类设备原装附件供应'
    },
    invoice: {
      invoiceType: '增值税电子普通发票',
      invoiceCode: '全电发票无代码',
      invoiceNumber: '26372000009910452811',
      amountWithoutTax: 2831.86,
      taxRate: 0.13,
      taxAmount: 368.14,
      totalAmount: 3200.0,
      totalAmountChinese: '叁仟贰佰圆整',
      invoiceDate: '2026-10-21',
      taxCheckStatus: 'verified',
      taxCheckTime: '2026-10-21 16:05:10',
      taxOffice: '国家税务总局济南市税务局',
      paymentStatus: '已支付电汇',
      paymentDocNo: 'PZ-551-202610'
    },
    complianceDossier: {
      hasCost: true,
      estimatedAmount: 3500,
      approvedBudgetAmount: 3200,
      requiredMode: 'price_comparison',
      createdFromStage: 'manual',
      approvalProof: {
        mode: 'paper_scan',
        paperDocNo: '五医零批[2026]112号',
        paperApprover: '医学工程科主任',
        paperApprovedDate: '2026-10-14',
        paperAttachmentName: '五医零批2026-112号_ICU监护仪配件零星采购签批单扫描件.pdf',
        verified: true
      },
      comparisonQuotes: [
        {
          id: 'Q-551-1',
          vendorName: '济南迈瑞授权医用配件服务商有限公司',
          quoteAmount: 3200,
          isSelected: true,
          quotedAt: '2026-10-14'
        },
        {
          id: 'Q-551-2',
          vendorName: '日照安康医疗器械有限公司',
          quoteAmount: 3580,
          isSelected: false,
          quotedAt: '2026-10-14'
        },
        {
          id: 'Q-551-3',
          vendorName: '青岛博医医疗科技有限公司',
          quoteAmount: 3650,
          isSelected: false,
          quotedAt: '2026-10-14'
        }
      ],
      meetingMinutes: [
        {
          id: 'MM-551-1',
          meetingType: 'dept_meeting',
          title: '10月零星维修与配件多方比价定标记录',
          meetingDate: '2026-10-15',
          docNo: '五医比纪[2026]041号',
          hostName: '医工科科长',
          attendees: '医学工程科、ICU护士长',
          resolutionSummary: '按最低价中选济南迈瑞授权医用配件服务商，金额 ¥3,200.00，属5千元以下零星配件采购，免签正式合同直接凭预批单与发票报销。',
          uploadedBy: '崔伟',
          uploadedAt: '2026-10-15 16:40'
        }
      ],
      auditLockedCleared: true,
      auditTrail: []
    }
  }
];

export const INITIAL_PROCUREMENT_CONTRACTS: ProcurementContractRecord[] = [
  {
    id: 'CON-2026-HBJC-001',
    contractNo: 'HT-2026-HBJC-001',
    contractName: '2026年度全院放射与医疗设备状态检测及稳定性检测技术服务合同',
    contractType: 'metrology_testing',
    linkedProjectIds: ['550'],
    primaryProjectId: '550',
    primaryProjectName: '2026年度全院放射与医疗设备状态检测及稳定性检测项目',
    department: '医疗设备科',
    approvalDocNo: '五医装批[2026]018号',
    preApprovalDocNo: 'YP-550',
    vendorName: '山东华标检测评价有限公司',
    vendorCreditCode: '91370211086475559L',
    vendorContact: '林聪聪',
    vendorPhone: '0532-86976788',
    vendorBankName: '中国银行股份有限公司青岛长江中路支行',
    vendorBankAccount: '210421405021',
    totalAmount: 42900.0,
    signedDate: '2026-03-05',
    startDate: '2026-03-05',
    endDate: '2027-03-04',
    paymentTerms: '按状态检测（¥21,900.00）与稳定性检测（¥21,000.00）分别出具正式检测报告并开具 6% 增值税电子普通发票后电汇支付',
    status: 'fully_invoiced',
    remarks: '1份年度检测服务合同分2张全电发票核销，已完成 100% 票面匹配核验。',
    createdBy: '崔伟',
    createdAt: '2026-03-05 10:20',
    updatedAt: '2026-11-24 09:15'
  },
  {
    id: 'CON-2026-MZS-002',
    contractNo: 'HT-2026-MZS-002',
    contractName: '麻醉手术科可视喉镜维修技术服务协议',
    contractType: 'minor_repair',
    linkedProjectIds: ['52'],
    primaryProjectId: '52',
    primaryProjectName: '可视喉镜维修',
    department: '麻醉手术科',
    approvalDocNo: '立项批件 #52',
    preApprovalDocNo: 'YP-52',
    vendorName: '上海成运医疗器械技术服务有限公司',
    vendorCreditCode: '91310115MA1K4B889X',
    vendorContact: '陈工',
    vendorPhone: '13918274619',
    vendorBankName: '招商银行上海浦东支行',
    vendorBankAccount: '1219102837482910',
    totalAmount: 10450.0,
    signedDate: '2021-08-04',
    startDate: '2021-08-04',
    endDate: '2022-08-03',
    paymentTerms: '修复验收合格并出具 13% 增值税专用发票后一次性电汇结算',
    status: 'archived',
    remarks: '关联历史项目台账 #52，已完成发票验真与电汇支付闭环。',
    createdBy: '崔伟',
    createdAt: '2021-08-04 11:00',
    updatedAt: '2021-08-05 15:00'
  },
  {
    id: 'CON-2026-WOLF-003',
    contractNo: 'HT-2026-WOLF-003',
    contractName: '麻醉手术科输尿管镜分期维修与质保协议',
    contractType: 'maintenance_service',
    linkedProjectIds: ['53'],
    primaryProjectId: '53',
    primaryProjectName: '输尿管镜维修',
    department: '麻醉手术科',
    approvalDocNo: '立项批件 #53',
    preApprovalDocNo: 'YP-53',
    vendorName: '德国狼牌（Richard Wolf）官方指定维修中心',
    vendorCreditCode: '91110105600029381W',
    vendorContact: '陈工',
    vendorPhone: '13918274619',
    vendorBankName: '招商银行上海浦东支行',
    vendorBankAccount: '1219102837482910',
    totalAmount: 22600.0,
    signedDate: '2026-04-10',
    startDate: '2026-04-10',
    endDate: '2027-04-09',
    paymentTerms: '首期维修验收付 50%（¥11,300.00），质保期满复检合格付尾款 50%（¥11,300.00）',
    status: 'partially_invoiced',
    remarks: '当前已收到首期发票 ¥11,300.00，剩余可开票额度 ¥11,300.00（可用于测试分期补录发票或超额拦截）。',
    createdBy: '崔伟',
    createdAt: '2026-04-10 09:30',
    updatedAt: '2026-05-15 14:20'
  }
];

export const INITIAL_PROCUREMENT_INVOICES: ProcurementInvoiceRecord[] = [
  {
    id: 'INV-2026-HB-001',
    bindingMode: 'contract',
    projectId: '550',
    projectName: '2026年度全院放射与医疗设备状态检测及稳定性检测项目',
    department: '医疗设备科',
    contractId: 'CON-2026-HBJC-001',
    contractNo: 'HT-2026-HBJC-001',
    contractName: '2026年度全院放射与医疗设备状态检测及稳定性检测技术服务合同',
    invoiceType: '电子发票（普通发票）',
    invoiceCode: '',
    invoiceNumber: '26922000001366893031',
    invoiceDate: '2026-11-24',
    buyerName: '五莲县人民医院',
    buyerTaxId: '12371121494574329G',
    buyerAddressPhone: '山东省五莲县县城利民路50号 0633-2252026',
    buyerBankAccount: '中国工商银行五莲支行 1616020409024907154',
    sellerName: '山东华标检测评价有限公司',
    sellerTaxId: '91370211086475559L',
    sellerAddressPhone: '山东省青岛市黄岛区井冈山路750号 0532-86976788',
    sellerBankAccount: '中国银行股份有限公司青岛长江中路支行 210421405021',
    itemName: '*生产生活服务*检测费',
    specification: '',
    unit: '次',
    quantity: 1,
    unitPrice: 20660.38,
    amountWithoutTax: 20660.38,
    taxRate: 0.06,
    taxAmount: 1239.62,
    totalAmount: 21900.0,
    totalAmountChinese: '贰万壹仟玖佰圆整',
    issuer: '林聪聪',
    remarks: '2026年状态检测费用',
    fileName: 'dzfp_26922000001366893031_山东华标状态检测费用.pdf',
    fileUrl: HUABIAO_PDF_STATUS_TEST_URL,
    fileMimeType: 'application/pdf',
    verificationChecks: {
      buyerMatch: true,
      buyerMessage: '购买方抬头与税号一致（五莲县人民医院）',
      mathValid: true,
      mathMessage: '价税平衡通过（¥20660.38 + ¥1239.62 = ¥21900.00）',
      duplicateFree: true,
      duplicateMessage: '全院发票查重通过，无重复报销记录',
      budgetWithinLimit: true,
      budgetMessage: '合同额度校验通过：累计 ¥21900.00 / ¥42900.00'
    },
    paymentStatus: '财务核销中',
    paymentVoucherNo: 'PZ-550-202611-01',
    createdBy: '崔伟',
    createdAt: '2026-11-24 09:08',
    verifiedBy: '崔伟',
    verifiedAt: '2026-11-24 09:10'
  },
  {
    id: 'INV-2026-HB-002',
    bindingMode: 'contract',
    projectId: '550',
    projectName: '2026年度全院放射与医疗设备状态检测及稳定性检测项目',
    department: '医疗设备科',
    contractId: 'CON-2026-HBJC-001',
    contractNo: 'HT-2026-HBJC-001',
    contractName: '2026年度全院放射与医疗设备状态检测及稳定性检测技术服务合同',
    invoiceType: '电子发票（普通发票）',
    invoiceCode: '',
    invoiceNumber: '26922000001367745871',
    invoiceDate: '2026-11-24',
    buyerName: '五莲县人民医院',
    buyerTaxId: '12371121494574329G',
    buyerAddressPhone: '山东省五莲县县城利民路50号 0633-2252026',
    buyerBankAccount: '中国工商银行五莲支行 1616020409024907154',
    sellerName: '山东华标检测评价有限公司',
    sellerTaxId: '91370211086475559L',
    sellerAddressPhone: '山东省青岛市黄岛区井冈山路750号 0532-86976788',
    sellerBankAccount: '中国银行股份有限公司青岛长江中路支行 210421405021',
    itemName: '*生产生活服务*检测费',
    specification: '',
    unit: '次',
    quantity: 1,
    unitPrice: 19811.32,
    amountWithoutTax: 19811.32,
    taxRate: 0.06,
    taxAmount: 1188.68,
    totalAmount: 21000.0,
    totalAmountChinese: '贰万壹仟圆整',
    issuer: '林聪聪',
    remarks: '2026年稳定性检测费用',
    fileName: 'dzfp_26922000001367745871_山东华标稳定性检测费用.pdf',
    fileUrl: HUABIAO_PDF_STABILITY_TEST_URL,
    fileMimeType: 'application/pdf',
    verificationChecks: {
      buyerMatch: true,
      buyerMessage: '购买方抬头与税号一致（五莲县人民医院）',
      mathValid: true,
      mathMessage: '价税平衡通过（¥19811.32 + ¥1188.68 = ¥21000.00）',
      duplicateFree: true,
      duplicateMessage: '全院发票查重通过，无重复报销记录',
      budgetWithinLimit: true,
      budgetMessage: '合同额度校验通过：累计 ¥42900.00 / ¥42900.00（已全额核销）'
    },
    paymentStatus: '财务核销中',
    paymentVoucherNo: 'PZ-550-202611-02',
    createdBy: '崔伟',
    createdAt: '2026-11-24 09:09',
    verifiedBy: '崔伟',
    verifiedAt: '2026-11-24 09:12'
  },
  {
    id: 'INV-2021-CY-003',
    bindingMode: 'contract',
    projectId: '52',
    projectName: '可视喉镜维修',
    department: '麻醉手术科',
    contractId: 'CON-2026-MZS-002',
    contractNo: 'HT-2026-MZS-002',
    contractName: '麻醉手术科可视喉镜维修技术服务协议',
    invoiceType: '增值税专用发票',
    invoiceCode: '037002400662',
    invoiceNumber: '24370000005204',
    invoiceDate: '2021-08-04',
    buyerName: '五莲县人民医院',
    buyerTaxId: '12371121494574329G',
    sellerName: '上海成运医疗器械技术服务有限公司',
    sellerTaxId: '91310115MA1K4B889X',
    itemName: '*修理修配劳务*医疗设备维修费',
    unit: '次',
    quantity: 1,
    unitPrice: 9247.79,
    amountWithoutTax: 9247.79,
    taxRate: 0.13,
    taxAmount: 1202.21,
    totalAmount: 10450.0,
    totalAmountChinese: '壹万零肆佰伍拾圆整',
    remarks: '可视喉镜镜体及光源模块维修费',
    verificationChecks: {
      buyerMatch: true,
      buyerMessage: '购买方抬头与税号一致（五莲县人民医院）',
      mathValid: true,
      mathMessage: '价税平衡通过（¥9247.79 + ¥1202.21 = ¥10450.00）',
      duplicateFree: true,
      duplicateMessage: '全院发票查重通过，无重复报销记录',
      budgetWithinLimit: true,
      budgetMessage: '合同额度校验通过：累计 ¥10450.00 / ¥10450.00'
    },
    paymentStatus: '已支付归档',
    paymentVoucherNo: 'PZ-52-202108',
    createdBy: '崔伟',
    createdAt: '2021-08-04 14:30',
    verifiedBy: '崔伟',
    verifiedAt: '2021-08-04 14:35'
  },
  {
    id: 'INV-2026-WOLF-004',
    bindingMode: 'contract',
    projectId: '53',
    projectName: '输尿管镜维修',
    department: '麻醉手术科',
    contractId: 'CON-2026-WOLF-003',
    contractNo: 'HT-2026-WOLF-003',
    contractName: '麻醉手术科输尿管镜分期维修与质保协议',
    invoiceType: '增值税专用发票',
    invoiceCode: '037002400662',
    invoiceNumber: '24370000005304',
    invoiceDate: '2026-05-15',
    buyerName: '五莲县人民医院',
    buyerTaxId: '12371121494574329G',
    sellerName: '德国狼牌（Richard Wolf）官方指定维修中心',
    sellerTaxId: '91110105600029381W',
    itemName: '*修理修配劳务*输尿管硬镜首期维修费',
    unit: '次',
    quantity: 1,
    unitPrice: 10000.0,
    amountWithoutTax: 10000.0,
    taxRate: 0.13,
    taxAmount: 1300.0,
    totalAmount: 11300.0,
    totalAmountChinese: '壹万壹仟叁佰圆整',
    remarks: '首期 50% 维修结算款，尾款 ¥11,300.00 待质保复检后补开',
    verificationChecks: {
      buyerMatch: true,
      buyerMessage: '购买方抬头与税号一致（五莲县人民医院）',
      mathValid: true,
      mathMessage: '价税平衡通过（¥10000.00 + ¥1300.00 = ¥11300.00）',
      duplicateFree: true,
      duplicateMessage: '全院发票查重通过，无重复报销记录',
      budgetWithinLimit: true,
      budgetMessage: '合同额度校验通过：累计 ¥11300.00 / ¥22600.00（剩余 ¥11300.00）'
    },
    paymentStatus: '已核验待付款',
    paymentVoucherNo: '',
    createdBy: '崔伟',
    createdAt: '2026-05-15 14:20',
    verifiedBy: '崔伟',
    verifiedAt: '2026-05-15 14:25'
  },
  {
    id: 'INV-2026-SMALL-005',
    bindingMode: 'small_project_direct',
    projectId: '551',
    projectName: 'ICU监护仪血氧主电缆及附件零星更换',
    department: '重症医学科(ICU)',
    noContractExemptionReason: '单项采购金额 ¥3,200.00 ≤ ¥5,000，已履行三方比价（五医比纪[2026]041号）及预批签批通过，按院内小额零星管理办法免签合同直接凭预批与发票报销。',
    invoiceType: '电子发票（普通发票）',
    invoiceCode: '',
    invoiceNumber: '26372000009910452811',
    invoiceDate: '2026-10-21',
    buyerName: '五莲县人民医院',
    buyerTaxId: '12371121494574329G',
    sellerName: '济南迈瑞授权医用配件服务商有限公司',
    sellerTaxId: '91370102MA3D88219K',
    itemName: '*医疗仪器设备及器械*血氧主电缆及无创血压袖带',
    unit: '套',
    quantity: 1,
    unitPrice: 2831.86,
    amountWithoutTax: 2831.86,
    taxRate: 0.13,
    taxAmount: 368.14,
    totalAmount: 3200.0,
    totalAmountChinese: '叁仟贰佰圆整',
    remarks: 'ICU 3床监护仪零星附件更换，免签合同直连项目 #551',
    verificationChecks: {
      buyerMatch: true,
      buyerMessage: '购买方抬头与税号一致（五莲县人民医院）',
      mathValid: true,
      mathMessage: '价税平衡通过（¥2831.86 + ¥368.14 = ¥3200.00）',
      duplicateFree: true,
      duplicateMessage: '全院发票查重通过，无重复报销记录',
      budgetWithinLimit: true,
      budgetMessage: '小额预批额度校验通过：累计 ¥3200.00 / ¥3200.00'
    },
    paymentStatus: '已支付归档',
    paymentVoucherNo: 'PZ-551-202610',
    createdBy: '崔伟',
    createdAt: '2026-10-21 16:10',
    verifiedBy: '崔伟',
    verifiedAt: '2026-10-21 16:15'
  }
];
