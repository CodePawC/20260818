import React, { useState, useMemo, useEffect } from 'react';
import {
  X,
  Search,
  CheckCircle2,
  ShieldAlert,
  Upload,
  FileText,
  ArrowRight,
  Loader2,
  AlertTriangle
} from 'lucide-react';
import {
  ContractType,
  ParsedContractFields,
  ProjectClosureSummary
} from '../../types/contractInvoiceTypes';
import { CONTRACT_TYPE_LABELS } from '../../utils/contractInvoiceEngine';

interface CreateContractModalProps {
  isOpen: boolean;
  onClose: () => void;
  projectClosures: ProjectClosureSummary[];
  initialProjectId?: string | null;
  onSuccess: () => void;
  onJumpToProjectLedger: (projectId: string) => void;
  showToast?: (message: string, type?: 'success' | 'info' | 'warning') => void;
}

export const CreateContractModal: React.FC<CreateContractModalProps> = ({
  isOpen,
  onClose,
  projectClosures,
  initialProjectId,
  onSuccess,
  onJumpToProjectLedger,
  showToast
}) => {
  const [projectSearch, setProjectSearch] = useState('');
  const [showIneligible, setShowIneligible] = useState(true);
  const [selectedProjectIds, setSelectedProjectIds] = useState<string[]>([]);

  const [contractNo, setContractNo] = useState('');
  const [contractName, setContractName] = useState('');
  const [contractType, setContractType] = useState<ContractType>('maintenance_service');
  const [vendorName, setVendorName] = useState('');
  const [vendorCreditCode, setVendorCreditCode] = useState('');
  const [vendorContact, setVendorContact] = useState('');
  const [vendorPhone, setVendorPhone] = useState('');
  const [vendorBankName, setVendorBankName] = useState('');
  const [vendorBankAccount, setVendorBankAccount] = useState('');
  const [totalAmount, setTotalAmount] = useState('');
  const [signedDate, setSignedDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [startDate, setStartDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [endDate, setEndDate] = useState(() => {
    const d = new Date();
    d.setFullYear(d.getFullYear() + 1);
    return d.toISOString().slice(0, 10);
  });
  const [paymentTerms, setPaymentTerms] = useState('验收合格并开具正规增值税发票后电汇支付');
  const [remarks, setRemarks] = useState('');

  const [attachmentName, setAttachmentName] = useState('');
  const [attachmentUrl, setAttachmentUrl] = useState('');
  const [attachmentMimeType, setAttachmentMimeType] = useState('');
  const [isParsing, setIsParsing] = useState(false);
  const [parseMessage, setParseMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    setSubmitError(null);
    setParseMessage(null);
    if (initialProjectId) {
      const target = projectClosures.find(p => p.projectId === initialProjectId);
      if (target && target.prerequisite.canCreateContract) {
        setSelectedProjectIds([target.projectId]);
        applyProjectDefaults(target);
      } else {
        setSelectedProjectIds([]);
      }
    } else {
      setSelectedProjectIds([]);
    }
  }, [isOpen, initialProjectId]);

  const applyProjectDefaults = (proj: ProjectClosureSummary) => {
    const year = new Date().getFullYear();
    setContractNo(prev => prev || `HT-${year}-MED-${proj.projectId}`);
    setContractName(prev => prev || `${proj.projectName}服务合同`);
    setVendorName(prev => prev || proj.prerequisite.vendorName || '');
    setTotalAmount(prev => prev || (proj.approvedAmount > 0 ? String(proj.approvedAmount) : ''));
    if (proj.category.includes('检测')) {
      setContractType('metrology_testing');
    } else if (proj.category.includes('维修')) {
      setContractType('minor_repair');
    }
  };

  const filteredProjects = useMemo(() => {
    const kw = projectSearch.trim().toLowerCase();
    return projectClosures
      .filter(p => {
        if (!showIneligible && !p.prerequisite.canCreateContract) return false;
        if (!kw) return true;
        return (
          p.projectId.toLowerCase().includes(kw) ||
          p.projectName.toLowerCase().includes(kw) ||
          p.department.toLowerCase().includes(kw) ||
          p.prerequisite.vendorName.toLowerCase().includes(kw)
        );
      })
      .slice(0, 60);
  }, [projectClosures, projectSearch, showIneligible]);

  const selectedProjects = useMemo(
    () => projectClosures.filter(p => selectedProjectIds.includes(p.projectId)),
    [projectClosures, selectedProjectIds]
  );

  const selectedBudgetTotal = useMemo(
    () => Number(selectedProjects.reduce((sum, p) => sum + Number(p.approvedAmount || 0), 0).toFixed(2)),
    [selectedProjects]
  );

  const toggleProject = (proj: ProjectClosureSummary) => {
    if (!proj.prerequisite.canCreateContract) return;
    setSelectedProjectIds(prev => {
      const exists = prev.includes(proj.projectId);
      const next = exists ? prev.filter(id => id !== proj.projectId) : [...prev, proj.projectId];
      if (!exists && next.length === 1) {
        applyProjectDefaults(proj);
      }
      return next;
    });
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const allowed = ['application/pdf', 'image/png', 'image/jpeg', 'image/webp'];
    if (!allowed.includes(file.type)) {
      setParseMessage({ type: 'error', text: '仅支持上传 PDF、PNG、JPG 或 WEBP 格式合同扫描件' });
      return;
    }
    if (file.size > 10 * 1024 * 1024) {
      setParseMessage({ type: 'error', text: '文件大小不能超过 10MB' });
      return;
    }

    setAttachmentName(file.name);
    setAttachmentMimeType(file.type);
    setParseMessage(null);
    setIsParsing(true);

    try {
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ''));
        reader.onerror = () => reject(new Error('读取文件失败'));
        reader.readAsDataURL(file);
      });
      setAttachmentUrl(dataUrl);

      const res = await fetch('/api/contract-invoice/parse-document', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          docType: 'contract',
          fileName: file.name,
          mimeType: file.type,
          base64Data: dataUrl
        })
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json.success) {
        setParseMessage({
          type: 'error',
          text: json.error || '未能自动提取合同条款，附件已保留，请手工核对填写下方字段。'
        });
      } else {
        const fields: ParsedContractFields = json.fields || {};
        if (fields.contractNo) setContractNo(fields.contractNo);
        if (fields.contractName) setContractName(fields.contractName);
        if (fields.vendorName) setVendorName(fields.vendorName);
        if (fields.vendorCreditCode) setVendorCreditCode(fields.vendorCreditCode);
        if (fields.vendorContact) setVendorContact(fields.vendorContact);
        if (fields.vendorPhone) setVendorPhone(fields.vendorPhone);
        if (fields.vendorBankName) setVendorBankName(fields.vendorBankName);
        if (fields.vendorBankAccount) setVendorBankAccount(fields.vendorBankAccount);
        if (fields.totalAmount && Number(fields.totalAmount) > 0) setTotalAmount(String(fields.totalAmount));
        if (fields.signedDate) setSignedDate(fields.signedDate);
        if (fields.startDate) setStartDate(fields.startDate);
        if (fields.endDate) setEndDate(fields.endDate);
        if (fields.paymentTerms) setPaymentTerms(fields.paymentTerms);
        if (fields.remarks) setRemarks(fields.remarks);
        setParseMessage({ type: 'success', text: '已自动提取合同关键字段，请核对后提交建档。' });
      }
    } catch (err: any) {
      setParseMessage({ type: 'error', text: err?.message || '合同解析请求失败，请手工填写。' });
    } finally {
      setIsParsing(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitError(null);

    if (selectedProjectIds.length === 0) {
      setSubmitError('合规强阻断：必须至少勾选 1 个前置审批与预批均已通过的设备项目台账记录，禁止录入孤儿合同。');
      return;
    }
    const amt = Number(totalAmount);
    if (!Number.isFinite(amt) || amt <= 0) {
      setSubmitError('请填写大于 0 的合同总金额。');
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch('/api/contracts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contractNo: contractNo.trim(),
          contractName: contractName.trim(),
          contractType,
          linkedProjectIds: selectedProjectIds,
          vendorName: vendorName.trim(),
          vendorCreditCode: vendorCreditCode.trim(),
          vendorContact: vendorContact.trim(),
          vendorPhone: vendorPhone.trim(),
          vendorBankName: vendorBankName.trim(),
          vendorBankAccount: vendorBankAccount.trim(),
          totalAmount: amt,
          signedDate,
          startDate,
          endDate,
          paymentTerms: paymentTerms.trim(),
          attachmentName: attachmentName || undefined,
          attachmentUrl: attachmentUrl || undefined,
          attachmentMimeType: attachmentMimeType || undefined,
          remarks: remarks.trim()
        })
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json.success) {
        const extra = Array.isArray(json.blockingReasons) ? `（${json.blockingReasons.join('；')}）` : '';
        setSubmitError(`${json.error || '合同建档失败'}${extra}`);
        return;
      }
      showToast?.(`正式合同 ${contractNo.trim()} 已完成前置手续绑定并建档`, 'success');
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
            <h3 className="text-base font-semibold text-slate-900">登记关联合同（强绑定前置手续）</h3>
            <p className="text-xs text-slate-500 mt-0.5">
              原则上禁止单独建档孤儿合同，须先勾选已完成立项申请、定标及费用预批通过的设备项目台账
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
          {/* Step 1: Mandatory Prerequisite Project Picker */}
          <section className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-sm font-semibold text-slate-900">
                1. 绑定前置达标项目台账 <span className="text-rose-600">*</span>
              </div>
              <div className="flex items-center gap-3 text-xs text-slate-500">
                <span>已选 {selectedProjectIds.length} 项</span>
                <span aria-hidden="true">·</span>
                <span className="font-mono tabular-nums">
                  核定预算合计 ¥{selectedBudgetTotal.toLocaleString('zh-CN', { minimumFractionDigits: 2 })}
                </span>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <div className="relative flex-1 min-w-[220px]">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
                <input
                  type="text"
                  value={projectSearch}
                  onChange={e => setProjectSearch(e.target.value)}
                  placeholder="按项目号、项目名称、科室或经办公司搜索..."
                  className="w-full pl-9 pr-3 py-2 text-xs bg-white border border-slate-200 rounded-lg text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
                />
              </div>
              <label className="inline-flex items-center gap-2 text-xs text-slate-600 cursor-pointer select-none whitespace-nowrap">
                <input
                  type="checkbox"
                  checked={showIneligible}
                  onChange={e => setShowIneligible(e.target.checked)}
                  className="rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                />
                <span>同时显示手续未齐项目（置灰拦截并可跳转补办）</span>
              </label>
            </div>

            <div className="border border-slate-200 rounded-lg divide-y divide-slate-100 max-h-56 overflow-y-auto">
              {filteredProjects.length === 0 ? (
                <div className="p-6 text-center text-xs text-slate-400">未找到匹配的项目台账记录</div>
              ) : (
                filteredProjects.map(proj => {
                  const eligible = proj.prerequisite.canCreateContract;
                  const checked = selectedProjectIds.includes(proj.projectId);
                  return (
                    <div
                      key={proj.projectId}
                      onClick={() => toggleProject(proj)}
                      className={`px-4 py-2.5 flex flex-wrap items-center justify-between gap-3 transition ${
                        eligible
                          ? checked
                            ? 'bg-blue-50/70 cursor-pointer'
                            : 'hover:bg-slate-50 cursor-pointer'
                          : 'bg-slate-50/70 text-slate-400'
                      }`}
                    >
                      <div className="flex items-start gap-3 min-w-0 flex-1">
                        <input
                          type="checkbox"
                          checked={checked}
                          disabled={!eligible}
                          onChange={() => {}}
                          className="mt-1 rounded border-slate-300 text-blue-600 disabled:opacity-40"
                        />
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-2 text-xs">
                            <span className="font-mono tabular-nums font-semibold text-slate-700">#{proj.projectId}</span>
                            <span className={`font-medium truncate ${eligible ? 'text-slate-900' : 'text-slate-500'}`}>
                              {proj.projectName}
                            </span>
                          </div>
                          <div className="text-xs text-slate-500 mt-0.5 flex flex-wrap items-center gap-1.5">
                            <span>{proj.department}</span>
                            <span aria-hidden="true">·</span>
                            <span>{proj.prerequisite.approvalDocLabel}</span>
                            <span aria-hidden="true">·</span>
                            <span>{proj.prerequisite.preApprovalDocLabel}</span>
                          </div>
                          {!eligible && (
                            <div className="text-xs text-rose-600 mt-1 flex items-center gap-1.5">
                              <ShieldAlert className="w-3.5 h-3.5 shrink-0" />
                              <span>拦截原因：{proj.prerequisite.blockingReasons.join('；')}</span>
                            </div>
                          )}
                        </div>
                      </div>

                      <div className="flex items-center gap-3 shrink-0">
                        <span className="text-xs font-mono tabular-nums font-semibold text-slate-700">
                          ¥{proj.approvedAmount.toLocaleString('zh-CN', { minimumFractionDigits: 2 })}
                        </span>
                        {eligible ? (
                          <span className="text-xs text-emerald-700 font-medium inline-flex items-center gap-1 whitespace-nowrap">
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            准予签建
                          </span>
                        ) : (
                          <button
                            type="button"
                            onClick={ev => {
                              ev.stopPropagation();
                              onClose();
                              onJumpToProjectLedger(proj.projectId);
                            }}
                            className="text-xs font-medium text-blue-600 hover:text-blue-800 inline-flex items-center gap-1 whitespace-nowrap cursor-pointer"
                          >
                            <span>去补办手续</span>
                            <ArrowRight className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </section>

          {/* Step 2: Optional Contract PDF/Image Upload & AI Extraction */}
          <section className="space-y-3 pt-4 border-t border-slate-200">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-sm font-semibold text-slate-900">2. 合同电子文本上传与条款提取（可选）</div>
              <span className="text-xs text-slate-500">支持 PDF / PNG / JPG，上传后自动提取合同号、金额与乙方账户</span>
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
                      ? '正在智能识别合同条款...'
                      : attachmentName
                      ? `已上传附件：${attachmentName}`
                      : '点击选择或拖入合同 PDF / 扫描图片'}
                  </div>
                  <div className="text-xs text-slate-500 mt-0.5">
                    文件上限 10MB，上传后自动留存用于后续审计查验预览
                  </div>
                </div>
              </div>
              <span className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg whitespace-nowrap shrink-0">
                选择文件
              </span>
              <input
                type="file"
                accept="application/pdf,image/png,image/jpeg,image/webp"
                onChange={handleFileUpload}
                className="hidden"
              />
            </label>

            {parseMessage && (
              <div
                className={`px-3.5 py-2.5 rounded-lg border text-xs flex items-center gap-2 ${
                  parseMessage.type === 'success'
                    ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                    : 'bg-amber-50 border-amber-200 text-amber-800'
                }`}
              >
                {parseMessage.type === 'success' ? (
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                ) : (
                  <AlertTriangle className="w-4 h-4 shrink-0" />
                )}
                <span>{parseMessage.text}</span>
              </div>
            )}
          </section>

          {/* Step 3: Structured Contract Fields */}
          <section className="space-y-4 pt-4 border-t border-slate-200">
            <div className="text-sm font-semibold text-slate-900">3. 合同主档信息与履约条款</div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  合同编号 <span className="text-rose-600">*</span>
                </label>
                <input
                  type="text"
                  required
                  value={contractNo}
                  onChange={e => setContractNo(e.target.value)}
                  placeholder="例如：HT-2026-HBJC-002"
                  className="w-full px-3 py-2 text-xs font-mono border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
                />
              </div>

              <div className="md:col-span-2">
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  合同名称 <span className="text-rose-600">*</span>
                </label>
                <input
                  type="text"
                  required
                  value={contractName}
                  onChange={e => setContractName(e.target.value)}
                  placeholder="请输入合同全称"
                  className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">合同类别</label>
                <select
                  value={contractType}
                  onChange={e => setContractType(e.target.value as ContractType)}
                  className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
                >
                  {Object.entries(CONTRACT_TYPE_LABELS).map(([k, label]) => (
                    <option key={k} value={k}>
                      {label}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  合同总金额（元） <span className="text-rose-600">*</span>
                </label>
                <input
                  type="number"
                  step="0.01"
                  min="0.01"
                  required
                  value={totalAmount}
                  onChange={e => setTotalAmount(e.target.value)}
                  placeholder="0.00"
                  className="w-full px-3 py-2 text-xs font-mono tabular-nums border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">签订日期</label>
                <input
                  type="date"
                  value={signedDate}
                  onChange={e => setSignedDate(e.target.value)}
                  className="w-full px-3 py-2 text-xs font-mono border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
                />
              </div>

              <div className="md:col-span-2">
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  乙方（供应商/服务商）全称 <span className="text-rose-600">*</span>
                </label>
                <input
                  type="text"
                  required
                  value={vendorName}
                  onChange={e => setVendorName(e.target.value)}
                  placeholder="例如：山东华标检测评价有限公司"
                  className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">统一社会信用代码</label>
                <input
                  type="text"
                  value={vendorCreditCode}
                  onChange={e => setVendorCreditCode(e.target.value)}
                  placeholder="18位纳税人识别号"
                  className="w-full px-3 py-2 text-xs font-mono border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">履约开始日期</label>
                <input
                  type="date"
                  value={startDate}
                  onChange={e => setStartDate(e.target.value)}
                  className="w-full px-3 py-2 text-xs font-mono border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">履约截止日期</label>
                <input
                  type="date"
                  value={endDate}
                  onChange={e => setEndDate(e.target.value)}
                  className="w-full px-3 py-2 text-xs font-mono border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">联系人及电话</label>
                <div className="grid grid-cols-2 gap-2">
                  <input
                    type="text"
                    value={vendorContact}
                    onChange={e => setVendorContact(e.target.value)}
                    placeholder="联系人"
                    className="w-full px-2.5 py-2 text-xs border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
                  />
                  <input
                    type="text"
                    value={vendorPhone}
                    onChange={e => setVendorPhone(e.target.value)}
                    placeholder="联系电话"
                    className="w-full px-2.5 py-2 text-xs font-mono border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">开户银行</label>
                <input
                  type="text"
                  value={vendorBankName}
                  onChange={e => setVendorBankName(e.target.value)}
                  placeholder="收款开户银行"
                  className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
                />
              </div>

              <div className="md:col-span-2">
                <label className="block text-xs font-medium text-slate-700 mb-1">银行账号</label>
                <input
                  type="text"
                  value={vendorBankAccount}
                  onChange={e => setVendorBankAccount(e.target.value)}
                  placeholder="对公结算账号"
                  className="w-full px-3 py-2 text-xs font-mono border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
                />
              </div>

              <div className="md:col-span-3">
                <label className="block text-xs font-medium text-slate-700 mb-1">付款及分期开票条款</label>
                <input
                  type="text"
                  value={paymentTerms}
                  onChange={e => setPaymentTerms(e.target.value)}
                  className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
                />
              </div>

              <div className="md:col-span-3">
                <label className="block text-xs font-medium text-slate-700 mb-1">备注说明</label>
                <textarea
                  rows={2}
                  value={remarks}
                  onChange={e => setRemarks(e.target.value)}
                  placeholder="可补充验收标准、质保年限或分项发票拆分说明"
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
            <span>提交后服务端将二次复核前置审批与预批单状态</span>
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
              disabled={submitting || selectedProjectIds.length === 0}
              onClick={handleSubmit as any}
              className="px-4 py-2 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 disabled:bg-slate-300 disabled:cursor-not-allowed rounded-lg transition cursor-pointer whitespace-nowrap inline-flex items-center gap-1.5"
            >
              {submitting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              <span>确认登记正式合同</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
