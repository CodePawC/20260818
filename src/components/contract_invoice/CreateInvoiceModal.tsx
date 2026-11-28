import React, { useState, useMemo, useEffect } from 'react';
import {
  X,
  Upload,
  CheckCircle2,
  ShieldAlert,
  Loader2,
  AlertTriangle,
  FileText,
  ArrowRight
} from 'lucide-react';
import {
  ContractWithStats,
  ElectronicInvoiceType,
  InvoiceBindingMode,
  ParsedInvoiceFields,
  ProcurementInvoiceRecord,
  ProjectClosureSummary
} from '../../types/contractInvoiceTypes';
import {
  HOSPITAL_BUYER_STANDARD,
  SMALL_PROJECT_DIRECT_MAX_AMOUNT,
  amountToChineseCurrency,
  validateInvoiceIntegrity
} from '../../utils/contractInvoiceEngine';

interface CreateInvoiceModalProps {
  isOpen: boolean;
  onClose: () => void;
  contracts: ContractWithStats[];
  projectClosures: ProjectClosureSummary[];
  existingInvoices: ProcurementInvoiceRecord[];
  initialContractId?: string | null;
  initialProjectId?: string | null;
  onSuccess: () => void;
  onOpenCreateContract?: (projectId?: string) => void;
  onJumpToProjectLedger: (projectId: string) => void;
  showToast?: (message: string, type?: 'success' | 'info' | 'warning') => void;
}

export const CreateInvoiceModal: React.FC<CreateInvoiceModalProps> = ({
  isOpen,
  onClose,
  contracts,
  projectClosures,
  existingInvoices,
  initialContractId,
  initialProjectId,
  onSuccess,
  onOpenCreateContract,
  onJumpToProjectLedger,
  showToast
}) => {
  const [bindingMode, setBindingMode] = useState<InvoiceBindingMode>('contract');
  const [selectedContractId, setSelectedContractId] = useState<string>('');
  const [selectedProjectId, setSelectedProjectId] = useState<string>('');
  const [noContractExemptionReason, setNoContractExemptionReason] = useState<string>('');

  const [invoiceType, setInvoiceType] = useState<ElectronicInvoiceType>('电子发票（普通发票）');
  const [invoiceCode, setInvoiceCode] = useState('');
  const [invoiceNumber, setInvoiceNumber] = useState('');
  const [invoiceDate, setInvoiceDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [buyerName, setBuyerName] = useState<string>(HOSPITAL_BUYER_STANDARD.name);
  const [buyerTaxId, setBuyerTaxId] = useState<string>(HOSPITAL_BUYER_STANDARD.taxId);
  const [sellerName, setSellerName] = useState('');
  const [sellerTaxId, setSellerTaxId] = useState('');
  const [sellerBankAccount, setSellerBankAccount] = useState('');
  const [itemName, setItemName] = useState('');
  const [amountWithoutTax, setAmountWithoutTax] = useState('');
  const [taxRate, setTaxRate] = useState('0.06');
  const [taxAmount, setTaxAmount] = useState('');
  const [totalAmount, setTotalAmount] = useState('');
  const [totalAmountChinese, setTotalAmountChinese] = useState('');
  const [issuer, setIssuer] = useState('');
  const [remarks, setRemarks] = useState('');

  const [fileName, setFileName] = useState('');
  const [fileUrl, setFileUrl] = useState('');
  const [fileMimeType, setFileMimeType] = useState('');
  const [isParsing, setIsParsing] = useState(false);
  const [parseFeedback, setParseFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    setSubmitError(null);
    setParseFeedback(null);
    setBuyerName(HOSPITAL_BUYER_STANDARD.name);
    setBuyerTaxId(HOSPITAL_BUYER_STANDARD.taxId);

    if (initialContractId) {
      const con = contracts.find(c => c.id === initialContractId);
      if (con) {
        setBindingMode('contract');
        setSelectedContractId(con.id);
        setSelectedProjectId(con.primaryProjectId);
        setSellerName(con.vendorName || '');
        setSellerTaxId(con.vendorCreditCode || '');
        return;
      }
    }
    if (initialProjectId) {
      const proj = projectClosures.find(p => p.projectId === initialProjectId);
      const matchingCon = contracts.find(c => c.linkedProjectIds.includes(initialProjectId));
      if (matchingCon) {
        setBindingMode('contract');
        setSelectedContractId(matchingCon.id);
        setSelectedProjectId(initialProjectId);
        setSellerName(matchingCon.vendorName || '');
        setSellerTaxId(matchingCon.vendorCreditCode || '');
      } else if (proj && proj.prerequisite.canCreateDirectInvoice) {
        setBindingMode('small_project_direct');
        setSelectedContractId('');
        setSelectedProjectId(initialProjectId);
        setSellerName(proj.prerequisite.vendorName || '');
      }
    }
  }, [isOpen, initialContractId, initialProjectId]);

  const selectedContract = useMemo(
    () => contracts.find(c => c.id === selectedContractId) || null,
    [contracts, selectedContractId]
  );

  const selectedProjectClosure = useMemo(
    () => projectClosures.find(p => p.projectId === selectedProjectId) || null,
    [projectClosures, selectedProjectId]
  );

  const smallEligibleProjects = useMemo(
    () => projectClosures.filter(p => p.prerequisite.canCreateDirectInvoice),
    [projectClosures]
  );

  const handleSelectContract = (contractId: string) => {
    setSelectedContractId(contractId);
    const con = contracts.find(c => c.id === contractId);
    if (con) {
      setSelectedProjectId(con.primaryProjectId);
      if (!sellerName) setSellerName(con.vendorName || '');
      if (!sellerTaxId) setSellerTaxId(con.vendorCreditCode || '');
    }
  };

  const handleSelectSmallProject = (projectId: string) => {
    setSelectedProjectId(projectId);
    const proj = projectClosures.find(p => p.projectId === projectId);
    if (proj) {
      if (!sellerName) setSellerName(proj.prerequisite.vendorName || '');
      if (!noContractExemptionReason) {
        setNoContractExemptionReason(
          `项目 #${proj.projectId} 核定金额 ¥${proj.approvedAmount.toFixed(2)} ≤ ¥${SMALL_PROJECT_DIRECT_MAX_AMOUNT}，已完成前置申请、多方比价及费用预批通过，按院内规定免签合同直接报销。`
        );
      }
    }
  };

  const handleTotalChange = (val: string) => {
    setTotalAmount(val);
    const total = Number(val);
    const rate = Number(taxRate);
    if (Number.isFinite(total) && total > 0 && Number.isFinite(rate) && rate >= 0) {
      const pre = Number((total / (1 + rate)).toFixed(2));
      const tax = Number((total - pre).toFixed(2));
      setAmountWithoutTax(pre.toFixed(2));
      setTaxAmount(tax.toFixed(2));
      setTotalAmountChinese(amountToChineseCurrency(total));
    }
  };

  const handleTaxRateChange = (val: string) => {
    setTaxRate(val);
    const total = Number(totalAmount);
    const rate = Number(val);
    if (Number.isFinite(total) && total > 0 && Number.isFinite(rate) && rate >= 0) {
      const pre = Number((total / (1 + rate)).toFixed(2));
      const tax = Number((total - pre).toFixed(2));
      setAmountWithoutTax(pre.toFixed(2));
      setTaxAmount(tax.toFixed(2));
    }
  };

  const handleUploadInvoiceFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const allowed = ['application/pdf', 'image/png', 'image/jpeg', 'image/webp'];
    if (!allowed.includes(file.type)) {
      setParseFeedback({ type: 'error', text: '仅支持上传 PDF、PNG、JPG 或 WEBP 格式电子发票' });
      return;
    }
    if (file.size > 10 * 1024 * 1024) {
      setParseFeedback({ type: 'error', text: '单份发票文件不能超过 10MB' });
      return;
    }

    setFileName(file.name);
    setFileMimeType(file.type);
    setParseFeedback(null);
    setIsParsing(true);

    try {
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ''));
        reader.onerror = () => reject(new Error('读取发票文件失败'));
        reader.readAsDataURL(file);
      });
      setFileUrl(dataUrl);

      const res = await fetch('/api/contract-invoice/parse-document', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          docType: 'invoice',
          fileName: file.name,
          mimeType: file.type,
          base64Data: dataUrl
        })
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json.success) {
        setParseFeedback({
          type: 'error',
          text: json.error || '未能自动提取票面字段，电子原件已保留，请手工核对填写。'
        });
      } else {
        const f: ParsedInvoiceFields = json.fields || {};
        if (f.invoiceType) setInvoiceType(f.invoiceType);
        if (f.invoiceCode !== undefined) setInvoiceCode(f.invoiceCode || '');
        if (f.invoiceNumber) setInvoiceNumber(f.invoiceNumber);
        if (f.invoiceDate) setInvoiceDate(f.invoiceDate);
        if (f.buyerName) setBuyerName(f.buyerName);
        if (f.buyerTaxId) setBuyerTaxId(f.buyerTaxId);
        if (f.sellerName) setSellerName(f.sellerName);
        if (f.sellerTaxId) setSellerTaxId(f.sellerTaxId);
        if (f.sellerBankAccount) setSellerBankAccount(f.sellerBankAccount);
        if (f.itemName) setItemName(f.itemName);
        if (typeof f.amountWithoutTax === 'number' && f.amountWithoutTax >= 0) {
          setAmountWithoutTax(f.amountWithoutTax.toFixed(2));
        }
        if (typeof f.taxRate === 'number' && f.taxRate >= 0) {
          setTaxRate(String(f.taxRate > 1 ? Number((f.taxRate / 100).toFixed(2)) : f.taxRate));
        }
        if (typeof f.taxAmount === 'number' && f.taxAmount >= 0) {
          setTaxAmount(f.taxAmount.toFixed(2));
        }
        if (typeof f.totalAmount === 'number' && f.totalAmount > 0) {
          setTotalAmount(f.totalAmount.toFixed(2));
          setTotalAmountChinese(f.totalAmountChinese || amountToChineseCurrency(f.totalAmount));
        }
        if (f.issuer) setIssuer(f.issuer);
        if (f.remarks) setRemarks(f.remarks);
        setParseFeedback({
          type: 'success',
          text: '已从电子发票原件自动提取全部票面信息，并已同步触发下方四重合规校验。'
        });
      }
    } catch (err: any) {
      setParseFeedback({ type: 'error', text: err?.message || '智能解析请求失败，请手工填写票面信息。' });
    } finally {
      setIsParsing(false);
    }
  };

  // Real-time 4-point compliance & anti-orphan validation
  const liveValidation = useMemo(() => {
    return validateInvoiceIntegrity({
      bindingMode,
      projectPrereq: selectedProjectClosure?.prerequisite || null,
      contract: bindingMode === 'contract' ? selectedContract : null,
      noContractExemptionReason,
      invoiceNumber,
      buyerName,
      buyerTaxId,
      amountWithoutTax: Number(amountWithoutTax || 0),
      taxAmount: Number(taxAmount || 0),
      totalAmount: Number(totalAmount || 0),
      existingInvoices
    });
  }, [
    bindingMode,
    selectedProjectClosure,
    selectedContract,
    noContractExemptionReason,
    invoiceNumber,
    buyerName,
    buyerTaxId,
    amountWithoutTax,
    taxAmount,
    totalAmount,
    existingInvoices
  ]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitError(null);
    if (!liveValidation.valid) {
      setSubmitError(liveValidation.errors[0] || '发票合规校验未通过，禁止入库');
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch('/api/invoices', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          bindingMode,
          projectId: selectedProjectId,
          contractId: bindingMode === 'contract' ? selectedContractId : undefined,
          noContractExemptionReason:
            bindingMode === 'small_project_direct' ? noContractExemptionReason.trim() : undefined,
          invoiceType,
          invoiceCode: invoiceCode.trim(),
          invoiceNumber: invoiceNumber.trim(),
          invoiceDate,
          buyerName: buyerName.trim(),
          buyerTaxId: buyerTaxId.trim(),
          sellerName: sellerName.trim(),
          sellerTaxId: sellerTaxId.trim(),
          sellerBankAccount: sellerBankAccount.trim(),
          itemName: itemName.trim() || selectedProjectClosure?.projectName || '医疗设备相关费用',
          amountWithoutTax: Number(amountWithoutTax || 0),
          taxRate: Number(taxRate || 0),
          taxAmount: Number(taxAmount || 0),
          totalAmount: Number(totalAmount || 0),
          totalAmountChinese: totalAmountChinese.trim() || amountToChineseCurrency(Number(totalAmount || 0)),
          issuer: issuer.trim(),
          remarks: remarks.trim(),
          fileName: fileName || undefined,
          fileUrl: fileUrl || undefined,
          fileMimeType: fileMimeType || undefined
        })
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json.success) {
        setSubmitError(json.error || '发票核验建档失败');
        return;
      }
      showToast?.(`电子发票 ${invoiceNumber.trim()} 已通过四重校验并完成关联入账`, 'success');
      window.dispatchEvent(new CustomEvent('medtech:project-ledger-updated'));
      onSuccess();
      onClose();
    } catch (err: any) {
      setSubmitError(err?.message || '网络请求异常，请重试');
    } finally {
      setSubmitting(false);
    }
  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
      <div
        className="bg-white rounded-xl border border-slate-200 shadow-xl w-full max-w-5xl max-h-[92vh] flex flex-col overflow-hidden"
        onClick={e => e.stopPropagation()}
      >
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between gap-4 shrink-0">
          <div>
            <h3 className="text-base font-semibold text-slate-900">上传与核验电子发票（全院查重 · 强绑定手续）</h3>
            <p className="text-xs text-slate-500 mt-0.5">
              支持拖入全电 PDF / 图片自动识别票面字段，实时校验抬头、价税平衡、全院防重复报销及合同/预批余额
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 text-slate-400 hover:text-slate-700 hover:bg-slate-100 rounded-lg transition cursor-pointer"
            aria-label="关闭弹窗"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="flex-1 min-h-0 overflow-y-auto p-6 space-y-6">
          {/* Step 1: Binding Mode & Mandatory Upstream Link */}
          <section className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="text-sm font-semibold text-slate-900">
                1. 绑定前置手续归属 <span className="text-rose-600">*</span>
              </div>
              <div className="inline-flex items-center p-0.5 bg-slate-100 rounded-lg">
                <button
                  type="button"
                  onClick={() => setBindingMode('contract')}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md transition whitespace-nowrap cursor-pointer ${
                    bindingMode === 'contract'
                      ? 'bg-white text-blue-700 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  关联正式合同（支持 1 合同多发票）
                </button>
                <button
                  type="button"
                  onClick={() => setBindingMode('small_project_direct')}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md transition whitespace-nowrap cursor-pointer ${
                    bindingMode === 'small_project_direct'
                      ? 'bg-white text-blue-700 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  小额免签合同直连项目（≤ ¥5,000）
                </button>
              </div>
            </div>

            {bindingMode === 'contract' ? (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    选择已建档正式合同 <span className="text-rose-600">*</span>
                  </label>
                  <select
                    value={selectedContractId}
                    onChange={e => handleSelectContract(e.target.value)}
                    className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
                  >
                    <option value="">-- 请选择关联合同 --</option>
                    {contracts.map(c => (
                      <option key={c.id} value={c.id}>
                        {c.contractNo} · {c.contractName}（剩余额度 ¥{c.remainingAmount.toFixed(2)}）
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    对应设备项目台账 <span className="text-rose-600">*</span>
                  </label>
                  {selectedContract ? (
                    <select
                      value={selectedProjectId}
                      onChange={e => setSelectedProjectId(e.target.value)}
                      className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
                    >
                      {selectedContract.linkedProjectIds.map(pid => {
                        const p = projectClosures.find(item => item.projectId === pid);
                        return (
                          <option key={pid} value={pid}>
                            #{pid} · {p?.projectName || selectedContract.primaryProjectName}
                          </option>
                        );
                      })}
                    </select>
                  ) : (
                    <div className="px-3 py-2 text-xs text-slate-400 bg-slate-50 border border-slate-200 rounded-lg">
                      选择合同后自动锁定关联项目；若尚无合同请先
                      {onOpenCreateContract && (
                        <button
                          type="button"
                          onClick={() => {
                            onClose();
                            onOpenCreateContract();
                          }}
                          className="text-blue-600 hover:underline font-medium ml-1 cursor-pointer"
                        >
                          登记正式合同
                        </button>
                      )}
                    </div>
                  )}
                </div>

                {selectedContract && (
                  <div className="md:col-span-2 px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-lg text-xs text-slate-600 flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-medium text-slate-800">{selectedContract.vendorName}</span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono tabular-nums">
                        合同总额 ¥{selectedContract.totalAmount.toLocaleString('zh-CN', { minimumFractionDigits: 2 })}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono tabular-nums">
                        已开票 {selectedContract.invoiceCount} 张 / ¥{selectedContract.invoicedAmount.toLocaleString('zh-CN', { minimumFractionDigits: 2 })}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono tabular-nums font-semibold text-blue-700">
                        剩余可核销 ¥{selectedContract.remainingAmount.toLocaleString('zh-CN', { minimumFractionDigits: 2 })}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        onJumpToProjectLedger(selectedContract.primaryProjectId);
                      }}
                      className="text-blue-600 hover:text-blue-800 font-medium inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
                    >
                      <span>查看项目台账 #{selectedContract.primaryProjectId}</span>
                      <ArrowRight className="w-3.5 h-3.5" />
                    </button>
                  </div>
                )}
              </div>
            ) : (
              <div className="space-y-3">
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      选择已通过预批的小额项目（≤ ¥5,000） <span className="text-rose-600">*</span>
                    </label>
                    <select
                      value={selectedProjectId}
                      onChange={e => handleSelectSmallProject(e.target.value)}
                      className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
                    >
                      <option value="">-- 请选择符合小额免签条件的项目 --</option>
                      {smallEligibleProjects.map(p => (
                        <option key={p.projectId} value={p.projectId}>
                          #{p.projectId} · {p.projectName}（核定 ¥{p.approvedAmount.toFixed(2)}）
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      免签合同合规依据说明 <span className="text-rose-600">*</span>
                    </label>
                    <input
                      type="text"
                      value={noContractExemptionReason}
                      onChange={e => setNoContractExemptionReason(e.target.value)}
                      placeholder="例如：金额 ≤ ¥5,000 零星维修，已履行比价及预批签批，免签合同直连核销"
                      className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
                    />
                  </div>
                </div>
              </div>
            )}
          </section>

          {/* Step 2: PDF / Image Invoice Smart Parse */}
          <section className="space-y-3 pt-4 border-t border-slate-200">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-sm font-semibold text-slate-900">2. 上传全电 PDF / 发票图片自动识别</div>
              <span className="text-xs text-slate-500">支持全电普通发票 PDF、增值税专用发票及清晰拍照件</span>
            </div>

            <label className="flex items-center justify-between gap-4 px-4 py-3 border border-dashed border-slate-300 rounded-lg bg-slate-50/60 hover:bg-slate-50 transition cursor-pointer">
              <div className="flex items-center gap-3 min-w-0">
                {isParsing ? (
                  <Loader2 className="w-5 h-5 text-blue-600 animate-spin shrink-0" />
                ) : (
                  <Upload className="w-5 h-5 text-slate-400 shrink-0" />
                )}
                <div className="min-w-0">
                  <div className="text-xs font-medium text-slate-800 truncate">
                    {isParsing
                      ? '正在解析全电发票票面字段（发票号、税号、金额与备注）...'
                      : fileName
                      ? `已加载票据原件：${fileName}`
                      : '点击选择电子发票 PDF 或图片文件，自动填充票面字段'}
                  </div>
                  <div className="text-xs text-slate-500 mt-0.5">
                    解析完成后自动核对五莲县人民医院抬头税号与全院防重复报销库
                  </div>
                </div>
              </div>
              <span className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg whitespace-nowrap shrink-0">
                上传并识别
              </span>
              <input
                type="file"
                accept="application/pdf,image/png,image/jpeg,image/webp"
                onChange={handleUploadInvoiceFile}
                className="hidden"
              />
            </label>

            {parseFeedback && (
              <div
                className={`px-3.5 py-2.5 rounded-lg border text-xs flex items-center gap-2 ${
                  parseFeedback.type === 'success'
                    ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                    : 'bg-amber-50 border-amber-200 text-amber-800'
                }`}
              >
                {parseFeedback.type === 'success' ? (
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                ) : (
                  <AlertTriangle className="w-4 h-4 shrink-0" />
                )}
                <span>{parseFeedback.text}</span>
              </div>
            )}
          </section>

          {/* Step 3: Live 4-Point Compliance Verification Strip */}
          <section className="space-y-2.5 pt-4 border-t border-slate-200">
            <div className="text-sm font-semibold text-slate-900">3. 实时四重合规校验结果</div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5 text-xs">
              {[
                {
                  title: '购方抬头与税号',
                  ok: liveValidation.checks.buyerMatch,
                  msg: liveValidation.checks.buyerMessage
                },
                {
                  title: '价税算术平衡',
                  ok: liveValidation.checks.mathValid,
                  msg: liveValidation.checks.mathMessage
                },
                {
                  title: '全院发票号防重',
                  ok: liveValidation.checks.duplicateFree,
                  msg: liveValidation.checks.duplicateMessage
                },
                {
                  title: '合同 / 预批额度',
                  ok: liveValidation.checks.budgetWithinLimit,
                  msg: liveValidation.checks.budgetMessage
                }
              ].map(item => (
                <div
                  key={item.title}
                  className={`px-3 py-2 rounded-lg border flex items-start gap-2 ${
                    item.ok
                      ? 'bg-emerald-50/60 border-emerald-200 text-emerald-900'
                      : 'bg-rose-50/70 border-rose-200 text-rose-800'
                  }`}
                >
                  {item.ok ? (
                    <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                  ) : (
                    <ShieldAlert className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                  )}
                  <div className="min-w-0">
                    <div className="font-semibold">{item.title}</div>
                    <div className="mt-0.5 opacity-90 break-words">{item.msg}</div>
                  </div>
                </div>
              ))}
            </div>
          </section>

          {/* Step 4: Invoice Structured Fields */}
          <section className="space-y-4 pt-4 border-t border-slate-200">
            <div className="text-sm font-semibold text-slate-900">4. 发票票面明细字段</div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">发票类型</label>
                <select
                  value={invoiceType}
                  onChange={e => setInvoiceType(e.target.value as ElectronicInvoiceType)}
                  className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
                >
                  <option value="电子发票（普通发票）">电子发票（普通发票）</option>
                  <option value="电子发票（增值税专用发票）">电子发票（增值税专用发票）</option>
                  <option value="增值税专用发票">增值税专用发票</option>
                  <option value="增值税普通发票">增值税普通发票</option>
                  <option value="山东省财政非税电子票据">山东省财政非税电子票据</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  发票号码（20位全电号或8位号） <span className="text-rose-600">*</span>
                </label>
                <input
                  type="text"
                  required
                  value={invoiceNumber}
                  onChange={e => setInvoiceNumber(e.target.value)}
                  placeholder="例如：26922000001366893031"
                  className="w-full px-3 py-2 text-xs font-mono tabular-nums border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">开票日期</label>
                <input
                  type="date"
                  required
                  value={invoiceDate}
                  onChange={e => setInvoiceDate(e.target.value)}
                  className="w-full px-3 py-2 text-xs font-mono border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  价税合计（元） <span className="text-rose-600">*</span>
                </label>
                <input
                  type="number"
                  step="0.01"
                  min="0.01"
                  required
                  value={totalAmount}
                  onChange={e => handleTotalChange(e.target.value)}
                  placeholder="0.00"
                  className="w-full px-3 py-2 text-xs font-mono tabular-nums font-semibold border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">税率</label>
                <select
                  value={taxRate}
                  onChange={e => handleTaxRateChange(e.target.value)}
                  className="w-full px-3 py-2 text-xs font-mono border border-slate-200 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
                >
                  <option value="0.06">6%</option>
                  <option value="0.13">13%</option>
                  <option value="0.03">3%</option>
                  <option value="0.01">1%</option>
                  <option value="0.09">9%</option>
                  <option value="0">0%（免税）</option>
                </select>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">不含税金额</label>
                  <input
                    type="number"
                    step="0.01"
                    value={amountWithoutTax}
                    onChange={e => setAmountWithoutTax(e.target.value)}
                    className="w-full px-2.5 py-2 text-xs font-mono tabular-nums border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">税额</label>
                  <input
                    type="number"
                    step="0.01"
                    value={taxAmount}
                    onChange={e => setTaxAmount(e.target.value)}
                    className="w-full px-2.5 py-2 text-xs font-mono tabular-nums border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">购买方名称</label>
                <input
                  type="text"
                  value={buyerName}
                  onChange={e => setBuyerName(e.target.value)}
                  className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">购买方税号</label>
                <input
                  type="text"
                  value={buyerTaxId}
                  onChange={e => setBuyerTaxId(e.target.value)}
                  className="w-full px-3 py-2 text-xs font-mono border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">发票代码（全电可留空）</label>
                <input
                  type="text"
                  value={invoiceCode}
                  onChange={e => setInvoiceCode(e.target.value)}
                  placeholder="传统税控发票代码"
                  className="w-full px-3 py-2 text-xs font-mono border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">销售方名称</label>
                <input
                  type="text"
                  required
                  value={sellerName}
                  onChange={e => setSellerName(e.target.value)}
                  placeholder="开票单位全称"
                  className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">销售方纳税人识别号</label>
                <input
                  type="text"
                  value={sellerTaxId}
                  onChange={e => setSellerTaxId(e.target.value)}
                  className="w-full px-3 py-2 text-xs font-mono border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">开票人</label>
                <input
                  type="text"
                  value={issuer}
                  onChange={e => setIssuer(e.target.value)}
                  placeholder="票面开票人姓名"
                  className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
                />
              </div>

              <div className="md:col-span-2">
                <label className="block text-xs font-medium text-slate-700 mb-1">货物或应税劳务项目名称</label>
                <input
                  type="text"
                  value={itemName}
                  onChange={e => setItemName(e.target.value)}
                  placeholder="例如：*生产生活服务*检测费"
                  className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">价税合计大写</label>
                <input
                  type="text"
                  value={totalAmountChinese}
                  onChange={e => setTotalAmountChinese(e.target.value)}
                  placeholder="自动换算"
                  className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
                />
              </div>

              <div className="md:col-span-3">
                <label className="block text-xs font-medium text-slate-700 mb-1">票面备注栏内容</label>
                <input
                  type="text"
                  value={remarks}
                  onChange={e => setRemarks(e.target.value)}
                  placeholder="例如：2026年状态检测费用"
                  className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
                />
              </div>
            </div>
          </section>

          {submitError && (
            <div className="p-3.5 rounded-lg border border-rose-200 bg-rose-50 text-xs text-rose-700 flex items-start gap-2">
              <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{submitError}</span>
            </div>
          )}
        </form>

        <div className="px-6 py-3.5 border-t border-slate-200 bg-slate-50 flex items-center justify-between gap-3 shrink-0">
          <div className="text-xs text-slate-500 flex items-center gap-1.5">
            <FileText className="w-3.5 h-3.5" />
            <span>四重校验全部通过后方可入库并回写合同与项目台账核销进度</span>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg transition cursor-pointer whitespace-nowrap"
            >
              取消
            </button>
            <button
              type="button"
              disabled={submitting || !liveValidation.valid}
              onClick={handleSubmit as any}
              className="px-4 py-2 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 disabled:bg-slate-300 disabled:cursor-not-allowed rounded-lg transition cursor-pointer whitespace-nowrap inline-flex items-center gap-1.5"
            >
              {submitting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              <span>通过核验并入账</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
