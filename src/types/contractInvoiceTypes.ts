export type ContractType =
  | 'equipment_procurement'
  | 'maintenance_service'
  | 'metrology_testing'
  | 'minor_repair'
  | 'consumable_accessory';

export type ContractStatus =
  | 'active'
  | 'partially_invoiced'
  | 'fully_invoiced'
  | 'expiring_soon'
  | 'archived';

export type InvoiceBindingMode = 'contract' | 'small_project_direct';

export type InvoicePaymentStatus =
  | '待核验'
  | '已核验待付款'
  | '财务核销中'
  | '已支付归档';

export type ElectronicInvoiceType =
  | '电子发票（普通发票）'
  | '电子发票（增值税专用发票）'
  | '增值税专用发票'
  | '增值税普通发票'
  | '山东省财政非税电子票据';

export interface ProjectPrerequisiteStatus {
  projectId: string;
  projectName: string;
  department: string;
  category: string;
  vendorName: string;
  approvedAmount: number;
  approvalDocLabel: string;
  preApprovalDocLabel: string;
  hasApproval: boolean;
  approvalDetail: string;
  hasPricingCompliance: boolean;
  pricingDetail: string;
  hasPreApproval: boolean;
  preApprovalDetail: string;
  hasMinutes: boolean;
  minutesDetail: string;
  canCreateContract: boolean;
  canCreateDirectInvoice: boolean;
  directInvoiceIneligibleReason?: string;
  blockingReasons: string[];
}

export interface ProcurementContractRecord {
  id: string;
  contractNo: string;
  contractName: string;
  contractType: ContractType;
  linkedProjectIds: string[];
  primaryProjectId: string;
  primaryProjectName: string;
  department: string;
  approvalDocNo: string;
  preApprovalDocNo: string;
  vendorName: string;
  vendorCreditCode: string;
  vendorContact?: string;
  vendorPhone?: string;
  vendorBankName?: string;
  vendorBankAccount?: string;
  totalAmount: number;
  signedDate: string;
  startDate: string;
  endDate: string;
  paymentTerms: string;
  status: ContractStatus;
  attachmentName?: string;
  attachmentUrl?: string;
  attachmentMimeType?: string;
  remarks?: string;
  intakedEquipmentIds?: string[];
  intakedCount?: number;
  intakedAt?: string;
  intakedBy?: string;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

export interface InvoiceVerificationChecks {
  buyerMatch: boolean;
  buyerMessage: string;
  mathValid: boolean;
  mathMessage: string;
  duplicateFree: boolean;
  duplicateMessage: string;
  budgetWithinLimit: boolean;
  budgetMessage: string;
}

export interface ProcurementInvoiceRecord {
  id: string;
  bindingMode: InvoiceBindingMode;
  projectId: string;
  projectName: string;
  department: string;
  contractId?: string;
  contractNo?: string;
  contractName?: string;
  noContractExemptionReason?: string;
  invoiceType: ElectronicInvoiceType;
  invoiceCode: string;
  invoiceNumber: string;
  invoiceDate: string;
  buyerName: string;
  buyerTaxId: string;
  buyerAddressPhone?: string;
  buyerBankAccount?: string;
  sellerName: string;
  sellerTaxId: string;
  sellerAddressPhone?: string;
  sellerBankAccount?: string;
  itemName: string;
  specification?: string;
  unit?: string;
  quantity?: number;
  unitPrice?: number;
  amountWithoutTax: number;
  taxRate: number;
  taxAmount: number;
  totalAmount: number;
  totalAmountChinese: string;
  issuer?: string;
  remarks?: string;
  fileName?: string;
  fileUrl?: string;
  fileMimeType?: string;
  verificationChecks: InvoiceVerificationChecks;
  paymentStatus: InvoicePaymentStatus;
  paymentVoucherNo?: string;
  createdBy: string;
  createdAt: string;
  verifiedBy?: string;
  verifiedAt?: string;
}

export interface ContractWithStats extends ProcurementContractRecord {
  invoicedAmount: number;
  remainingAmount: number;
  invoiceCount: number;
  invoicingRate: number;
}

export interface ProjectClosureSummary {
  projectId: string;
  projectName: string;
  department: string;
  category: string;
  approvedAmount: number;
  prerequisite: ProjectPrerequisiteStatus;
  contractCount: number;
  contractsTotalAmount: number;
  invoiceCount: number;
  invoicedTotalAmount: number;
  closureStage: 'closed' | 'in_progress' | 'ready_for_contract' | 'blocked_prereq';
}

export interface ParsedInvoiceFields {
  invoiceType?: ElectronicInvoiceType;
  invoiceCode?: string;
  invoiceNumber?: string;
  invoiceDate?: string;
  buyerName?: string;
  buyerTaxId?: string;
  buyerAddressPhone?: string;
  buyerBankAccount?: string;
  sellerName?: string;
  sellerTaxId?: string;
  sellerAddressPhone?: string;
  sellerBankAccount?: string;
  itemName?: string;
  specification?: string;
  unit?: string;
  quantity?: number;
  unitPrice?: number;
  amountWithoutTax?: number;
  taxRate?: number;
  taxAmount?: number;
  totalAmount?: number;
  totalAmountChinese?: string;
  issuer?: string;
  remarks?: string;
}

export interface ParsedContractFields {
  contractNo?: string;
  contractName?: string;
  contractType?: ContractType;
  vendorName?: string;
  vendorCreditCode?: string;
  vendorContact?: string;
  vendorPhone?: string;
  vendorBankName?: string;
  vendorBankAccount?: string;
  totalAmount?: number;
  signedDate?: string;
  startDate?: string;
  endDate?: string;
  paymentTerms?: string;
  remarks?: string;
}
