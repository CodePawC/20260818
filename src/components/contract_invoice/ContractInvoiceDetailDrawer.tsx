import React, { useState, useEffect, useMemo } from 'react';
import {
  X,
  CheckCircle2,
  ShieldAlert,
  ExternalLink,
  Download,
  FileText,
  ArrowRight,
  Plus,
  Loader2,
  PackagePlus
} from 'lucide-react';
import { MedicalEquipment } from '../../types';
import {
  ContractWithStats,
  InvoicePaymentStatus,
  ProcurementInvoiceRecord,
  ProjectClosureSummary
} from '../../types/contractInvoiceTypes';
import type { AssetFundingSource, AssetValuationBasis } from '../../types/fixedAssetInboundTypes';
import { CONTRACT_STATUS_LABELS, CONTRACT_TYPE_LABELS } from '../../utils/contractInvoiceEngine';
import { evaluateFixedAssetCapitalization } from '../../utils/fixedAssetCapitalizationEngine';

interface ContractInvoiceDetailDrawerProps {
  mode: 'contract' | 'invoice' | null;
  contract: ContractWithStats | null;
  invoice: ProcurementInvoiceRecord | null;
  projectClosure: ProjectClosureSummary | null;
  peerInvoices: ProcurementInvoiceRecord[];
  onClose: () => void;
  onSelectInvoice: (inv: ProcurementInvoiceRecord) => void;
  onSelectContract: (con: ContractWithStats) => void;
  allContracts: ContractWithStats[];
  onOpenAddInvoiceForContract: (contractId: string) => void;
  onJumpToProjectLedger: (projectId: string) => void;
  onRefresh: () => void;
  showToast?: (message: string, type?: 'success' | 'info' | 'warning') => void;
  canIntakeEquipment?: boolean;
  onEquipmentIntaked?: (items: MedicalEquipment[]) => void;
  onJumpToEquipmentLedger?: (keyword: string) => void;
}

export const ContractInvoiceDetailDrawer: React.FC<ContractInvoiceDetailDrawerProps> = ({
  mode,
  contract,
  invoice,
  projectClosure,
  peerInvoices,
  onClose,
  onSelectInvoice,
  onSelectContract,
  allContracts,
  onOpenAddInvoiceForContract,
  onJumpToProjectLedger,
  onRefresh,
  showToast,
  canIntakeEquipment = true,
  onEquipmentIntaked,
  onJumpToEquipmentLedger
}) => {
  const [paymentStatus, setPaymentStatus] = useState<InvoicePaymentStatus>('已核验待付款');
  const [paymentVoucherNo, setPaymentVoucherNo] = useState('');
  const [savingStatus, setSavingStatus] = useState(false);

  // 采购验收一键建账入库表单状态
  const [intakeOpen, setIntakeOpen] = useState(false);
  const [intakeSubmitting, setIntakeSubmitting] = useState(false);
  const [intakeName, setIntakeName] = useState('');
  const [intakeModel, setIntakeModel] = useState('');
  const [intakeManufacturer, setIntakeManufacturer] = useState('');
  const [intakeDepartment, setIntakeDepartment] = useState('');
  const [intakeQuantity, setIntakeQuantity] = useState('1');
  const [intakeUnitPrice, setIntakeUnitPrice] = useState('');
  const [intakeSnPrefix, setIntakeSnPrefix] = useState('');
  const [intakeRegistrationNo, setIntakeRegistrationNo] = useState('');
  const [intakeLocation, setIntakeLocation] = useState('');
  const [intakeWarrantyUntil, setIntakeWarrantyUntil] = useState('');
  const [intakeOwnership, setIntakeOwnership] = useState<string>('医院自有');
  const [intakeValuationBasis, setIntakeValuationBasis] = useState<AssetValuationBasis>('medical_specialized');
  const [intakeFundingSource, setIntakeFundingSource] = useState<AssetFundingSource>('医院自筹');

  const intakeCapEval = useMemo(
    () =>
      evaluateFixedAssetCapitalization({
        equipmentName: intakeName,
        unitPrice: Number(intakeUnitPrice) || 0,
        quantity: Math.max(1, Math.floor(Number(intakeQuantity) || 1)),
        expectedLifespanYears: 6,
        assetOwnership: intakeOwnership,
        valuationBasis: intakeValuationBasis,
        isBulkPurchase: intakeValuationBasis === 'bulk_durable',
        isUpgradeToExisting: intakeValuationBasis === 'upgrade_module'
      }),
    [intakeName, intakeUnitPrice, intakeQuantity, intakeOwnership, intakeValuationBasis]
  );

  useEffect(() => {
    if (invoice) {
      setPaymentStatus(invoice.paymentStatus);
      setPaymentVoucherNo(invoice.paymentVoucherNo || '');
    }
  }, [invoice?.id, invoice?.paymentStatus, invoice?.paymentVoucherNo]);

  useEffect(() => {
    if (contract) {
      setIntakeOpen(false);
      setIntakeName(contract.contractName || contract.primaryProjectName || '');
      setIntakeModel('标准配置');
      setIntakeManufacturer(contract.vendorName || '');
      setIntakeDepartment(contract.department || '');
      setIntakeQuantity('1');
      setIntakeUnitPrice(String(contract.totalAmount || 0));
      setIntakeSnPrefix('');
      setIntakeRegistrationNo('');
      setIntakeLocation(contract.department ? `${contract.department}使用区` : '');
      setIntakeWarrantyUntil(contract.endDate || '2029-12-31');
      setIntakeOwnership('医院自有');
      setIntakeValuationBasis('medical_specialized');
      setIntakeFundingSource('医院自筹');
    }
  }, [contract?.id]);

  if (!mode) return null;
  if (mode === 'contract' && !contract) return null;
  if (mode === 'invoice' && !invoice) return null;

  const activeProjectId = mode === 'contract' ? contract!.primaryProjectId : invoice!.projectId;
  const activeProjectName = mode === 'contract' ? contract!.primaryProjectName : invoice!.projectName;
  const prereq = projectClosure?.prerequisite;

  const steps = [
    { label: '立项申请', ok: prereq ? prereq.hasApproval : true, sub: prereq?.approvalDocLabel || '审批通过' },
    { label: '项目台账', ok: true, sub: `项目 #${activeProjectId}` },
    { label: '采购定标', ok: prereq ? prereq.hasPricingCompliance : true, sub: prereq?.hasPricingCompliance ? '比价/议价/招标达标' : '待补录' },
    { label: '费用预批', ok: prereq ? prereq.hasPreApproval : true, sub: prereq?.preApprovalDocLabel || '预批已通过' },
    {
      label: '合同签订',
      ok: mode === 'contract' ? true : invoice!.bindingMode === 'contract' ? Boolean(invoice!.contractId) : true,
      sub:
        mode === 'contract'
          ? contract!.contractNo
          : invoice!.bindingMode === 'small_project_direct'
          ? '小额免签合同'
          : invoice!.contractNo || '关联合同'
    },
    {
      label: '发票核销',
      ok: mode === 'invoice' ? true : contract!.invoiceCount > 0,
      sub:
        mode === 'invoice'
          ? invoice!.paymentStatus
          : `${contract!.invoiceCount} 张 · ${contract!.invoicingRate}%`
    }
  ];

  const handleSavePaymentStatus = async () => {
    if (!invoice) return;
    setSavingStatus(true);
    try {
      const res = await fetch(`/api/invoices/${encodeURIComponent(invoice.id)}/payment-status`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          paymentStatus,
          paymentVoucherNo: paymentVoucherNo.trim()
        })
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json.success) {
        showToast?.(json.error || '更新核销状态失败', 'warning');
        return;
      }
      showToast?.(`发票 ${invoice.invoiceNumber} 状态已更新为「${paymentStatus}」`, 'success');
      window.dispatchEvent(new CustomEvent('medtech:project-ledger-updated'));
      onRefresh();
    } finally {
      setSavingStatus(false);
    }
  };

  const handleContractIntakeSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!contract) return;
    const qty = Math.min(50, Math.max(1, Math.floor(Number(intakeQuantity) || 1)));
    const price = Number(intakeUnitPrice);
    if (!intakeName.trim()) {
      showToast?.('请填写设备名称', 'warning');
      return;
    }
    setIntakeSubmitting(true);
    try {
      const res = await fetch(`/api/contracts/${encodeURIComponent(contract.id)}/intake-equipment`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: intakeName.trim(),
          model: intakeModel.trim() || '标准配置',
          manufacturer: intakeManufacturer.trim() || contract.vendorName,
          department: intakeDepartment.trim() || contract.department,
          quantity: qty,
          unitPrice: Number.isFinite(price) && price >= 0 ? price : contract.totalAmount,
          snPrefix: intakeSnPrefix.trim(),
          registrationNo: intakeRegistrationNo.trim(),
          location: intakeLocation.trim(),
          warrantyUntil: intakeWarrantyUntil.trim(),
          assetOwnership: intakeOwnership,
          valuationBasis: intakeValuationBasis,
          fundingSource: intakeFundingSource,
          isBulkPurchase: intakeValuationBasis === 'bulk_durable',
          isUpgradeToExisting: intakeValuationBasis === 'upgrade_module'
        })
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json.success) {
        showToast?.(json.error || '采购验收建账入库失败', 'warning');
        return;
      }
      const createdItems = Array.isArray(json.data) ? (json.data as MedicalEquipment[]) : [];
      const createdVouchers = Array.isArray(json.vouchers) ? json.vouchers : [];
      if (createdItems.length > 0) {
        onEquipmentIntaked?.(createdItems);
      }
      window.dispatchEvent(new CustomEvent('medical_equipment_updated'));
      setIntakeOpen(false);
      onRefresh();
      showToast?.(
        `已完成采购验收自动建账入库（共 ${createdItems.length} 台），已同步生成 ${createdVouchers.length || createdItems.length} 份固定资产入库判定单（${intakeCapEval.decisionLabel}）`,
        'success'
      );
    } catch {
      showToast?.('网络异常，采购验收入库失败', 'warning');
    } finally {
      setIntakeSubmitting(false);
    }
  };

  const rawPreviewUrl = mode === 'invoice' ? invoice?.fileUrl : contract?.attachmentUrl;
  const previewUrl =
    typeof rawPreviewUrl === 'string' &&
    (rawPreviewUrl.startsWith('/assets/') ||
      rawPreviewUrl.startsWith('data:application/pdf;base64,') ||
      /^data:image\/(png|jpeg|jpg|webp);base64,/i.test(rawPreviewUrl))
      ? rawPreviewUrl
      : undefined;
  const previewMime = mode === 'invoice' ? invoice?.fileMimeType : contract?.attachmentMimeType;
  const previewName = mode === 'invoice' ? invoice?.fileName : contract?.attachmentName;
  const isPdfPreview =
    Boolean(previewUrl) &&
    (previewMime === 'application/pdf' ||
      previewUrl!.toLowerCase().endsWith('.pdf') ||
      previewUrl!.startsWith('data:application/pdf'));

  return (
    <div className="apple-drawer-backdrop" onClick={onClose}>
      <div
        className="apple-drawer-sheet apple-drawer-lg"
        onClick={e => e.stopPropagation()}
      >
        {/* Top Bar */}
        <div className="apple-modal-header">
          <div className="min-w-0">
            <div className="text-xs text-[var(--app-text-muted)] flex items-center gap-2">
              <span>{mode === 'contract' ? '正式合同档案穿透' : '电子发票合规穿透'}</span>
              <span aria-hidden="true">·</span>
              <span className="font-mono tabular-nums">
                {mode === 'contract' ? contract!.contractNo : invoice!.invoiceNumber}
              </span>
            </div>
            <h3 className="text-[0.95rem] font-semibold text-[var(--app-text)] truncate mt-0.5">
              {mode === 'contract' ? contract!.contractName : `${invoice!.sellerName} · ${invoice!.remarks || invoice!.itemName}`}
            </h3>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => {
                onClose();
                onJumpToProjectLedger(activeProjectId);
              }}
              className="h-8 px-3 text-xs font-medium text-[var(--app-accent)] bg-[var(--app-accent-soft)] hover:bg-[var(--app-accent-border)] rounded-[10px] transition inline-flex items-center gap-1 whitespace-nowrap cursor-pointer"
            >
              <span>穿透项目台账 #{activeProjectId}</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={onClose}
              className="apple-close-btn"
              aria-label="关闭抽屉"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Scrollable Content */}
        <div className="flex-1 min-h-0 overflow-y-auto p-6 space-y-6">
          {/* 6-Step Compliance Chain */}
          <section className="space-y-2.5">
            <div className="flex items-center justify-between">
              <h4 className="text-xs font-semibold text-slate-700">六段式全链条合规手续追溯</h4>
              <span className="text-xs text-slate-500 truncate max-w-md">{activeProjectName}</span>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2">
              {steps.map((step, idx) => (
                <div
                  key={step.label}
                  className={`p-2.5 rounded-lg border text-xs ${
                    step.ok
                      ? 'bg-emerald-50/50 border-emerald-200 text-slate-800'
                      : 'bg-rose-50/60 border-rose-200 text-rose-800'
                  }`}
                >
                  <div className="flex items-center justify-between gap-1">
                    <span className="font-mono text-[11px] text-slate-400">0{idx + 1}</span>
                    {step.ok ? (
                      <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                    ) : (
                      <ShieldAlert className="w-3.5 h-3.5 text-rose-600 shrink-0" />
                    )}
                  </div>
                  <div className="font-semibold mt-1">{step.label}</div>
                  <div className="text-[11px] text-slate-500 truncate mt-0.5" title={step.sub}>
                    {step.sub}
                  </div>
                </div>
              ))}
            </div>
          </section>

          {/* Contract Detail Body */}
          {mode === 'contract' && contract && (
            <>
              <section className="grid grid-cols-2 md:grid-cols-4 gap-4 py-4 border-y border-slate-200">
                <div>
                  <div className="text-xs text-slate-500">合同总金额</div>
                  <div className="text-base font-semibold font-mono tabular-nums text-slate-900 mt-1">
                    ¥{contract.totalAmount.toLocaleString('zh-CN', { minimumFractionDigits: 2 })}
                  </div>
                </div>
                <div>
                  <div className="text-xs text-slate-500">累计已核销发票</div>
                  <div className="text-base font-semibold font-mono tabular-nums text-emerald-700 mt-1">
                    ¥{contract.invoicedAmount.toLocaleString('zh-CN', { minimumFractionDigits: 2 })}
                  </div>
                </div>
                <div>
                  <div className="text-xs text-slate-500">剩余未开票额度</div>
                  <div className="text-base font-semibold font-mono tabular-nums text-amber-700 mt-1">
                    ¥{contract.remainingAmount.toLocaleString('zh-CN', { minimumFractionDigits: 2 })}
                  </div>
                </div>
                <div>
                  <div className="text-xs text-slate-500">履约与核销进度</div>
                  <div className="text-base font-semibold font-mono tabular-nums text-blue-700 mt-1">
                    {contract.invoicingRate}% · {CONTRACT_STATUS_LABELS[contract.status]}
                  </div>
                </div>
              </section>

              <section className="grid grid-cols-1 md:grid-cols-2 gap-x-8 gap-y-3 text-xs">
                <div className="flex justify-between py-1.5 border-b border-slate-100">
                  <span className="text-slate-500">合同类别</span>
                  <span className="font-medium text-slate-900">{CONTRACT_TYPE_LABELS[contract.contractType]}</span>
                </div>
                <div className="flex justify-between py-1.5 border-b border-slate-100">
                  <span className="text-slate-500">归属科室</span>
                  <span className="font-medium text-slate-900">{contract.department}</span>
                </div>
                <div className="flex justify-between py-1.5 border-b border-slate-100">
                  <span className="text-slate-500">前置批件 / 预批号</span>
                  <span className="font-mono text-slate-900">{contract.approvalDocNo} / {contract.preApprovalDocNo}</span>
                </div>
                <div className="flex justify-between py-1.5 border-b border-slate-100">
                  <span className="text-slate-500">履约周期</span>
                  <span className="font-mono tabular-nums text-slate-900">{contract.startDate} ~ {contract.endDate}</span>
                </div>
                <div className="flex justify-between py-1.5 border-b border-slate-100">
                  <span className="text-slate-500">乙方单位</span>
                  <span className="font-medium text-slate-900 text-right">{contract.vendorName}</span>
                </div>
                <div className="flex justify-between py-1.5 border-b border-slate-100">
                  <span className="text-slate-500">统一社会信用代码</span>
                  <span className="font-mono text-slate-900">{contract.vendorCreditCode || '-'}</span>
                </div>
                <div className="md:col-span-2 flex justify-between gap-4 py-1.5 border-b border-slate-100">
                  <span className="text-slate-500 shrink-0">收款账户</span>
                  <span className="font-mono text-slate-900 text-right">
                    {contract.vendorBankName || '-'} {contract.vendorBankAccount || ''}
                  </span>
                </div>
                <div className="md:col-span-2 py-1.5 border-b border-slate-100">
                  <div className="text-slate-500 mb-1">付款及开票约定</div>
                  <div className="text-slate-800 leading-relaxed">{contract.paymentTerms}</div>
                </div>
              </section>

              {/* 采购验收一键自动建账入库闭环 */}
              <section className="p-4 rounded-xl border border-slate-200 bg-slate-50/70 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-slate-900 flex items-center gap-1.5">
                      <PackagePlus className="w-3.5 h-3.5 text-blue-600 shrink-0" />
                      <span>采购验收自动建账入库</span>
                    </div>
                    <div className="text-[11px] text-slate-500 mt-0.5 tabular-nums">
                      {contract.intakedEquipmentIds && contract.intakedEquipmentIds.length > 0
                        ? `已转固入账 ${contract.intakedEquipmentIds.length} 台 · 最近操作 ${contract.intakedAt || '-'} · 经办 ${contract.intakedBy || '-'}`
                        : '验收到货后一键生成正式设备台账并分配内部编号，自动绑定本合同与立项溯源'}
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    {contract.intakedEquipmentIds && contract.intakedEquipmentIds.length > 0 && onJumpToEquipmentLedger && (
                      <button
                        type="button"
                        onClick={() => {
                          onClose();
                          onJumpToEquipmentLedger(contract.contractNo);
                        }}
                        className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg transition inline-flex items-center gap-1 whitespace-nowrap cursor-pointer"
                      >
                        <span>前往台账查看</span>
                        <ArrowRight className="w-3 h-3" />
                      </button>
                    )}
                    {canIntakeEquipment && (
                      <button
                        type="button"
                        onClick={() => setIntakeOpen(v => !v)}
                        className="px-3 py-1.5 text-xs font-medium text-white bg-blue-600 hover:bg-blue-700 rounded-lg transition inline-flex items-center gap-1 whitespace-nowrap cursor-pointer"
                      >
                        <PackagePlus className="w-3.5 h-3.5" />
                        <span>
                          {intakeOpen
                            ? '收起入库表单'
                            : contract.intakedEquipmentIds && contract.intakedEquipmentIds.length > 0
                            ? '追加验收入库'
                            : '验收建账入库'}
                        </span>
                      </button>
                    )}
                  </div>
                </div>

                {intakeOpen && (
                  <form
                    onSubmit={handleContractIntakeSubmit}
                    className="pt-3 border-t border-slate-200 grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs"
                  >
                    <div className="sm:col-span-2">
                      <label className="block text-[11px] text-slate-600 mb-1">设备正式名称 *</label>
                      <input
                        type="text"
                        required
                        value={intakeName}
                        onChange={e => setIntakeName(e.target.value)}
                        className="w-full px-3 py-1.5 bg-white border border-slate-200 rounded-lg text-slate-900 focus:outline-none focus:border-blue-500"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] text-slate-600 mb-1">规格型号</label>
                      <input
                        type="text"
                        value={intakeModel}
                        onChange={e => setIntakeModel(e.target.value)}
                        className="w-full px-3 py-1.5 bg-white border border-slate-200 rounded-lg text-slate-900 focus:outline-none focus:border-blue-500"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] text-slate-600 mb-1">生产厂家</label>
                      <input
                        type="text"
                        value={intakeManufacturer}
                        onChange={e => setIntakeManufacturer(e.target.value)}
                        className="w-full px-3 py-1.5 bg-white border border-slate-200 rounded-lg text-slate-900 focus:outline-none focus:border-blue-500"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] text-slate-600 mb-1">使用科室</label>
                      <input
                        type="text"
                        value={intakeDepartment}
                        onChange={e => setIntakeDepartment(e.target.value)}
                        className="w-full px-3 py-1.5 bg-white border border-slate-200 rounded-lg text-slate-900 focus:outline-none focus:border-blue-500"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] text-slate-600 mb-1">放置地点</label>
                      <input
                        type="text"
                        value={intakeLocation}
                        onChange={e => setIntakeLocation(e.target.value)}
                        className="w-full px-3 py-1.5 bg-white border border-slate-200 rounded-lg text-slate-900 focus:outline-none focus:border-blue-500"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] text-slate-600 mb-1">验收数量（1-50 台）</label>
                      <input
                        type="number"
                        min={1}
                        max={50}
                        value={intakeQuantity}
                        onChange={e => {
                          const nextQty = e.target.value;
                          setIntakeQuantity(nextQty);
                          const n = Number(nextQty);
                          if (Number.isInteger(n) && n >= 1 && n <= 50 && contract.totalAmount > 0) {
                            setIntakeUnitPrice(String(Math.round((contract.totalAmount / n) * 100) / 100));
                          }
                        }}
                        className="w-full px-3 py-1.5 bg-white border border-slate-200 rounded-lg font-mono tabular-nums text-slate-900 focus:outline-none focus:border-blue-500"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] text-slate-600 mb-1">单台原值（元）</label>
                      <input
                        type="number"
                        min={0}
                        step="0.01"
                        value={intakeUnitPrice}
                        onChange={e => setIntakeUnitPrice(e.target.value)}
                        className="w-full px-3 py-1.5 bg-white border border-slate-200 rounded-lg font-mono tabular-nums text-slate-900 focus:outline-none focus:border-blue-500"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] text-slate-600 mb-1">机身序列号 / 前缀（选填）</label>
                      <input
                        type="text"
                        placeholder="留空则按合同号自动编号"
                        value={intakeSnPrefix}
                        onChange={e => setIntakeSnPrefix(e.target.value)}
                        className="w-full px-3 py-1.5 bg-white border border-slate-200 rounded-lg font-mono text-slate-900 focus:outline-none focus:border-blue-500"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] text-slate-600 mb-1">注册证号 / 质保截止</label>
                      <div className="grid grid-cols-2 gap-1.5">
                        <input
                          type="text"
                          placeholder="注册证号"
                          value={intakeRegistrationNo}
                          onChange={e => setIntakeRegistrationNo(e.target.value)}
                          className="w-full px-2.5 py-1.5 bg-white border border-slate-200 rounded-lg font-mono text-slate-900 focus:outline-none focus:border-blue-500"
                        />
                        <input
                          type="date"
                          value={intakeWarrantyUntil}
                          onChange={e => setIntakeWarrantyUntil(e.target.value)}
                          className="w-full px-2 py-1.5 bg-white border border-slate-200 rounded-lg font-mono text-slate-900 focus:outline-none focus:border-blue-500"
                        />
                      </div>
                    </div>
                    <div>
                      <label className="block text-[11px] text-slate-600 mb-1">产权归属</label>
                      <select
                        value={intakeOwnership}
                        onChange={e => setIntakeOwnership(e.target.value)}
                        className="w-full px-2.5 py-1.5 bg-white border border-slate-200 rounded-lg text-slate-900 focus:outline-none focus:border-blue-500"
                      >
                        <option value="医院自有">医院自有（医院购置/受赠）</option>
                        <option value="厂商投放">厂商投放（非医院产权·备查）</option>
                        <option value="租赁/试用">租赁/试用（非医院产权·备查）</option>
                        <option value="科研协作">科研协作（代管备查）</option>
                      </select>
                    </div>
                    <div>
                      <label className="block text-[11px] text-slate-600 mb-1">固资核算口径 / 资金来源</label>
                      <div className="grid grid-cols-2 gap-1.5">
                        <select
                          value={intakeValuationBasis}
                          onChange={e => setIntakeValuationBasis(e.target.value as AssetValuationBasis)}
                          className="w-full px-2 py-1.5 bg-white border border-slate-200 rounded-lg text-slate-900 focus:outline-none focus:border-blue-500"
                        >
                          <option value="medical_specialized">医疗专用(≥1500)</option>
                          <option value="general_equipment">通用设备(≥1000)</option>
                          <option value="bulk_durable">大批量同类耐用</option>
                          <option value="upgrade_module">主机升级改造</option>
                        </select>
                        <select
                          value={intakeFundingSource}
                          onChange={e => setIntakeFundingSource(e.target.value as AssetFundingSource)}
                          className="w-full px-2 py-1.5 bg-white border border-slate-200 rounded-lg text-slate-900 focus:outline-none focus:border-blue-500"
                        >
                          <option value="医院自筹">医院自筹</option>
                          <option value="财政拨款">财政拨款</option>
                          <option value="科教专项">科教专项</option>
                          <option value="接受捐赠">接受捐赠</option>
                          <option value="调拨划转">调拨划转</option>
                        </select>
                      </div>
                    </div>

                    {/* 实时固定资产入库判定预览 */}
                    <div
                      className={`sm:col-span-2 p-2.5 rounded-lg border text-[11px] space-y-1 ${
                        intakeCapEval.shouldCreateFixedAssetCard
                          ? 'bg-emerald-50/70 border-emerald-200 text-slate-800'
                          : intakeCapEval.decision === 'external_memo_asset'
                          ? 'bg-amber-50/70 border-amber-200 text-slate-800'
                          : 'bg-white border-slate-200 text-slate-700'
                      }`}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-semibold text-slate-900">
                          固资自动判定：{intakeCapEval.decisionLabel}
                        </span>
                        <span className="font-mono tabular-nums text-slate-600">
                          国标分类 {intakeCapEval.gbCategoryCode}（{intakeCapEval.gbCategoryName}）· 折旧 {intakeCapEval.defaultDepreciationYears} 年
                        </span>
                      </div>
                      <div className="text-slate-600 leading-relaxed">
                        {intakeCapEval.accountingHint}
                        {intakeCapEval.shouldCreateFixedAssetCard
                          ? ' · 建账后自动生成固定资产入库待转固单，完成五方验收放行后即可推送财务 ERP 建卡。'
                          : ' · 建账后同步归档分流单，不推送财务固资卡片。'}
                      </div>
                    </div>

                    <div className="sm:col-span-2 flex items-center justify-end gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => setIntakeOpen(false)}
                        className="px-3 py-1.5 text-xs font-medium text-slate-600 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg transition whitespace-nowrap cursor-pointer"
                      >
                        取消
                      </button>
                      <button
                        type="submit"
                        disabled={intakeSubmitting}
                        className="px-4 py-1.5 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 disabled:bg-slate-300 rounded-lg transition inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                      >
                        {intakeSubmitting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                        <span>确认生成正式设备台账与入库判定单</span>
                      </button>
                    </div>
                  </form>
                )}
              </section>

              {/* Linked Invoices Under This Contract */}
              <section className="space-y-3">
                <div className="flex items-center justify-between gap-3">
                  <h4 className="text-sm font-semibold text-slate-900">
                    名下已关联核销发票（{peerInvoices.length} 张）
                  </h4>
                  {contract.remainingAmount > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        onOpenAddInvoiceForContract(contract.id);
                      }}
                      className="px-3 py-1.5 text-xs font-medium text-white bg-blue-600 hover:bg-blue-700 rounded-lg transition inline-flex items-center gap-1 whitespace-nowrap cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>补录分期发票</span>
                    </button>
                  )}
                </div>

                {peerInvoices.length === 0 ? (
                  <div className="p-6 text-center text-xs text-slate-400 border border-dashed border-slate-200 rounded-lg">
                    该合同尚未登记发票，点击右上角「补录分期发票」上传全电 PDF
                  </div>
                ) : (
                  <div className="border border-slate-200 rounded-lg overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead className="bg-slate-50 border-b border-slate-200 text-slate-500">
                        <tr>
                          <th className="py-2.5 px-3 font-medium">发票号码</th>
                          <th className="py-2.5 px-3 font-medium">开票日期</th>
                          <th className="py-2.5 px-3 font-medium">项目明细 / 备注</th>
                          <th className="py-2.5 px-3 font-medium text-right">价税合计</th>
                          <th className="py-2.5 px-3 font-medium">核销状态</th>
                          <th className="py-2.5 px-3 font-medium text-right">操作</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {peerInvoices.map(inv => (
                          <tr key={inv.id} className="hover:bg-slate-50">
                            <td className="py-2.5 px-3 font-mono tabular-nums text-slate-900">{inv.invoiceNumber}</td>
                            <td className="py-2.5 px-3 font-mono tabular-nums text-slate-600">{inv.invoiceDate}</td>
                            <td className="py-2.5 px-3 text-slate-700">
                              <div className="font-medium">{inv.remarks || inv.itemName}</div>
                              <div className="text-[11px] text-slate-400">{inv.itemName}</div>
                            </td>
                            <td className="py-2.5 px-3 font-mono tabular-nums font-semibold text-slate-900 text-right">
                              ¥{inv.totalAmount.toLocaleString('zh-CN', { minimumFractionDigits: 2 })}
                            </td>
                            <td className="py-2.5 px-3 text-slate-700">{inv.paymentStatus}</td>
                            <td className="py-2.5 px-3 text-right">
                              <button
                                type="button"
                                onClick={() => onSelectInvoice(inv)}
                                className="text-blue-600 hover:text-blue-800 font-medium cursor-pointer whitespace-nowrap"
                              >
                                查看原件
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </section>
            </>
          )}

          {/* Invoice Detail Body */}
          {mode === 'invoice' && invoice && (
            <>
              <section className="grid grid-cols-2 md:grid-cols-4 gap-4 py-4 border-y border-slate-200">
                <div>
                  <div className="text-xs text-slate-500">价税合计（小写）</div>
                  <div className="text-base font-semibold font-mono tabular-nums text-slate-900 mt-1">
                    ¥{invoice.totalAmount.toLocaleString('zh-CN', { minimumFractionDigits: 2 })}
                  </div>
                </div>
                <div>
                  <div className="text-xs text-slate-500">不含税金额</div>
                  <div className="text-base font-semibold font-mono tabular-nums text-slate-800 mt-1">
                    ¥{invoice.amountWithoutTax.toLocaleString('zh-CN', { minimumFractionDigits: 2 })}
                  </div>
                </div>
                <div>
                  <div className="text-xs text-slate-500">税额（{(invoice.taxRate * 100).toFixed(0)}%）</div>
                  <div className="text-base font-semibold font-mono tabular-nums text-slate-800 mt-1">
                    ¥{invoice.taxAmount.toLocaleString('zh-CN', { minimumFractionDigits: 2 })}
                  </div>
                </div>
                <div>
                  <div className="text-xs text-slate-500">当前核销状态</div>
                  <div className="text-base font-semibold text-blue-700 mt-1">{invoice.paymentStatus}</div>
                </div>
              </section>

              <section className="grid grid-cols-1 md:grid-cols-2 gap-x-8 gap-y-2.5 text-xs">
                <div className="flex justify-between py-1.5 border-b border-slate-100">
                  <span className="text-slate-500">发票类型</span>
                  <span className="font-medium text-slate-900">{invoice.invoiceType}</span>
                </div>
                <div className="flex justify-between py-1.5 border-b border-slate-100">
                  <span className="text-slate-500">开票日期</span>
                  <span className="font-mono tabular-nums text-slate-900">{invoice.invoiceDate}</span>
                </div>
                <div className="flex justify-between py-1.5 border-b border-slate-100">
                  <span className="text-slate-500">发票号码</span>
                  <span className="font-mono tabular-nums font-semibold text-slate-900">{invoice.invoiceNumber}</span>
                </div>
                <div className="flex justify-between py-1.5 border-b border-slate-100">
                  <span className="text-slate-500">价税合计大写</span>
                  <span className="font-medium text-slate-900">{invoice.totalAmountChinese}</span>
                </div>
                <div className="flex justify-between py-1.5 border-b border-slate-100">
                  <span className="text-slate-500">购买方</span>
                  <span className="text-slate-900 text-right">{invoice.buyerName}（{invoice.buyerTaxId}）</span>
                </div>
                <div className="flex justify-between py-1.5 border-b border-slate-100">
                  <span className="text-slate-500">销售方</span>
                  <span className="text-slate-900 text-right">{invoice.sellerName}（{invoice.sellerTaxId}）</span>
                </div>
                <div className="flex justify-between py-1.5 border-b border-slate-100">
                  <span className="text-slate-500">应税项目名称</span>
                  <span className="font-medium text-slate-900">{invoice.itemName}</span>
                </div>
                <div className="flex justify-between py-1.5 border-b border-slate-100">
                  <span className="text-slate-500">开票人 / 归属科室</span>
                  <span className="text-slate-900">{invoice.issuer || '-'} · {invoice.department}</span>
                </div>
                <div className="md:col-span-2 flex justify-between gap-4 py-1.5 border-b border-slate-100">
                  <span className="text-slate-500 shrink-0">票面备注栏</span>
                  <span className="font-medium text-slate-900 text-right">{invoice.remarks || '无'}</span>
                </div>
                <div className="md:col-span-2 flex justify-between gap-4 py-1.5 border-b border-slate-100">
                  <span className="text-slate-500 shrink-0">关联合同 / 免签依据</span>
                  <span className="text-slate-900 text-right">
                    {invoice.bindingMode === 'contract' && invoice.contractId ? (
                      <button
                        type="button"
                        onClick={() => {
                          const parent = allContracts.find(c => c.id === invoice.contractId);
                          if (parent) onSelectContract(parent);
                        }}
                        className="text-blue-600 hover:underline font-medium cursor-pointer"
                      >
                        {invoice.contractNo} · {invoice.contractName}
                      </button>
                    ) : (
                      <span>{invoice.noContractExemptionReason || '小额免签合同直连项目'}</span>
                    )}
                  </span>
                </div>
              </section>

              {/* Payment Status Reconciliation Control */}
              <section className="p-4 bg-slate-50 border border-slate-200 rounded-lg space-y-3">
                <div className="text-xs font-semibold text-slate-900">财务付款核销流转</div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <select
                    value={paymentStatus}
                    onChange={e => setPaymentStatus(e.target.value as InvoicePaymentStatus)}
                    className="px-3 py-2 text-xs bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
                  >
                    <option value="待核验">待核验</option>
                    <option value="已核验待付款">已核验待付款</option>
                    <option value="财务核销中">财务核销中</option>
                    <option value="已支付归档">已支付归档</option>
                  </select>
                  <input
                    type="text"
                    value={paymentVoucherNo}
                    onChange={e => setPaymentVoucherNo(e.target.value)}
                    placeholder="财务记账凭证号（如 PZ-550-202611）"
                    className="px-3 py-2 text-xs font-mono bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
                  />
                  <button
                    type="button"
                    disabled={savingStatus}
                    onClick={handleSavePaymentStatus}
                    className="px-4 py-2 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 disabled:bg-slate-300 rounded-lg transition inline-flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap"
                  >
                    {savingStatus && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                    <span>保存核销状态</span>
                  </button>
                </div>
              </section>
            </>
          )}

          {/* Embedded Original PDF / Image Viewer */}
          <section className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-sm font-semibold text-slate-900 flex items-center gap-2">
                <FileText className="w-4 h-4 text-slate-500" />
                <span>原始电子票据 / 合同附件查验</span>
              </div>
              {previewUrl && (
                <div className="flex items-center gap-2">
                  <a
                    href={previewUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg inline-flex items-center gap-1 whitespace-nowrap"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                    <span>新标签打开原件</span>
                  </a>
                  <a
                    href={previewUrl}
                    download={previewName || 'electronic-document.pdf'}
                    className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg inline-flex items-center gap-1 whitespace-nowrap"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>下载存档</span>
                  </a>
                </div>
              )}
            </div>

            {previewUrl ? (
              <div className="border border-slate-200 rounded-lg overflow-hidden bg-slate-50">
                {isPdfPreview ? (
                  <iframe
                    src={previewUrl}
                    title={previewName || '电子发票 PDF 预览'}
                    className="w-full h-[460px] bg-white"
                  />
                ) : (
                  <img
                    src={previewUrl}
                    alt={previewName || '扫描件预览'}
                    referrerPolicy="no-referrer"
                    className="w-full max-h-[460px] object-contain bg-white"
                  />
                )}
              </div>
            ) : (
              <div className="p-8 text-center text-xs text-slate-400 border border-dashed border-slate-200 rounded-lg">
                当前记录尚未上传原始 PDF 或扫描附件
              </div>
            )}
          </section>
        </div>
      </div>
    </div>
  );
};
