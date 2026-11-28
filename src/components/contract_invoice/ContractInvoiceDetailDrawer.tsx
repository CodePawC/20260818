import React, { useState, useEffect } from 'react';
import {
  X,
  CheckCircle2,
  ShieldAlert,
  ExternalLink,
  Download,
  FileText,
  ArrowRight,
  Plus,
  Loader2
} from 'lucide-react';
import {
  ContractWithStats,
  InvoicePaymentStatus,
  ProcurementInvoiceRecord,
  ProjectClosureSummary
} from '../../types/contractInvoiceTypes';
import { CONTRACT_STATUS_LABELS, CONTRACT_TYPE_LABELS } from '../../utils/contractInvoiceEngine';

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
  showToast
}) => {
  const [paymentStatus, setPaymentStatus] = useState<InvoicePaymentStatus>('已核验待付款');
  const [paymentVoucherNo, setPaymentVoucherNo] = useState('');
  const [savingStatus, setSavingStatus] = useState(false);

  useEffect(() => {
    if (invoice) {
      setPaymentStatus(invoice.paymentStatus);
      setPaymentVoucherNo(invoice.paymentVoucherNo || '');
    }
  }, [invoice?.id, invoice?.paymentStatus, invoice?.paymentVoucherNo]);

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
    <div className="fixed inset-0 z-50 flex justify-end bg-slate-900/50" onClick={onClose}>
      <div
        className="bg-white w-full max-w-4xl h-full border-l border-slate-200 shadow-2xl flex flex-col overflow-hidden"
        onClick={e => e.stopPropagation()}
      >
        {/* Top Bar */}
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between gap-4 shrink-0">
          <div className="min-w-0">
            <div className="text-xs text-slate-500 flex items-center gap-2">
              <span>{mode === 'contract' ? '正式合同档案穿透' : '电子发票合规穿透'}</span>
              <span aria-hidden="true">·</span>
              <span className="font-mono tabular-nums">
                {mode === 'contract' ? contract!.contractNo : invoice!.invoiceNumber}
              </span>
            </div>
            <h3 className="text-base font-semibold text-slate-900 truncate mt-0.5">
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
              className="px-3 py-1.5 text-xs font-medium text-blue-700 bg-blue-50 hover:bg-blue-100 rounded-lg transition inline-flex items-center gap-1 whitespace-nowrap cursor-pointer"
            >
              <span>穿透项目台账 #{activeProjectId}</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={onClose}
              className="p-2 text-slate-400 hover:text-slate-700 hover:bg-slate-100 rounded-lg transition cursor-pointer"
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
