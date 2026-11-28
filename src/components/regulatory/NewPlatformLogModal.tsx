import React, { useState, useEffect, useRef } from 'react';
import {
  X,
  Clock,
  FileCheck2,
  User,
  Calendar,
  Building2,
  CheckCircle2,
  FileText,
  Package,
  Upload,
  Trash2,
  MapPin,
  Phone,
  AlertCircle,
  Loader2,
  Paperclip
} from 'lucide-react';
import {
  RegulatoryPlatform,
  PlatformAccessLog,
  PlatformActionType,
  RegulatoryAttachment,
  RegulatoryDocument,
  MailingTrackingInfo
} from '../../types/regulatoryPlatformTypes';
import {
  extractMailingDefaultsFromRemarks,
  inferDocFileType,
  uploadRegulatoryAttachmentFile
} from '../../utils/regulatoryPlatformHelpers';

interface NewPlatformLogModalProps {
  isOpen: boolean;
  onClose: () => void;
  platforms: RegulatoryPlatform[];
  defaultPlatformId?: number;
  defaultMailingMode?: boolean;
  onSaveLog: (newLog: PlatformAccessLog, syncedDocs?: RegulatoryDocument[]) => void;
}

export const NewPlatformLogModal: React.FC<NewPlatformLogModalProps> = ({
  isOpen,
  onClose,
  platforms,
  defaultPlatformId,
  defaultMailingMode = false,
  onSaveLog
}) => {
  const [platformId, setPlatformId] = useState<number>(defaultPlatformId || (platforms[0]?.id ?? 1));
  const [operator, setOperator] = useState<string>('崔伟');
  const [department, setDepartment] = useState<string>('医学工程科');
  const [actionType, setActionType] = useState<PlatformActionType>('例行申报');
  const [businessSummary, setBusinessSummary] = useState<string>('');
  const [resultReceiptNo, setResultReceiptNo] = useState<string>('');
  const [status, setStatus] = useState<PlatformAccessLog['status']>('办理完成');
  const [nextFollowUpDate, setNextFollowUpDate] = useState<string>('');
  const [remarks, setRemarks] = useState<string>('');

  // Paper mailing & archival state
  const [requiresMailing, setRequiresMailing] = useState<boolean>(false);
  const [courierCompany, setCourierCompany] = useState<string>('顺丰速运');
  const [trackingNumber, setTrackingNumber] = useState<string>('');
  const [mailDate, setMailDate] = useState<string>(new Date().toISOString().slice(0, 10));
  const [recipientWindow, setRecipientWindow] = useState<string>('');
  const [recipientAddress, setRecipientAddress] = useState<string>('');
  const [recipientPhone, setRecipientPhone] = useState<string>('');
  const [mailingStatus, setMailingStatus] = useState<MailingTrackingInfo['mailingStatus']>('待邮寄');
  const [paperChecklistNote, setPaperChecklistNote] = useState<string>('');

  // Attachments & document sync
  const [attachments, setAttachments] = useState<RegulatoryAttachment[]>([]);
  const [syncToDocArchive, setSyncToDocArchive] = useState<boolean>(true);
  const [isUploading, setIsUploading] = useState<boolean>(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const selectedPlatform = platforms.find(p => p.id === platformId);

  useEffect(() => {
    if (!isOpen) return;
    const targetId = defaultPlatformId || platforms[0]?.id || 1;
    setPlatformId(targetId);
    setErrorMessage(null);
    setBusinessSummary('');
    setResultReceiptNo('');
    setNextFollowUpDate('');
    setRemarks('');
    setAttachments([]);
    setTrackingNumber('');
    setMailDate(new Date().toISOString().slice(0, 10));
    setPaperChecklistNote('');
    setSyncToDocArchive(true);

    const plat = platforms.find(p => p.id === targetId);
    const defaults = extractMailingDefaultsFromRemarks(plat?.remarks);
    const shouldEnableMailing = defaultMailingMode || defaults.hasMailingCue;
    setRequiresMailing(shouldEnableMailing);
    setActionType(defaultMailingMode ? '转让/变更审批' : '例行申报');
    setStatus(shouldEnableMailing ? '审核中' : '办理完成');
    setMailingStatus('待邮寄');
    setRecipientWindow(defaults.recipientWindow);
    setRecipientAddress(defaults.recipientAddress);
    setRecipientPhone(defaults.recipientPhone);
  }, [isOpen, defaultPlatformId, defaultMailingMode, platforms]);

  const handlePlatformChange = (nextId: number) => {
    setPlatformId(nextId);
    const plat = platforms.find(p => p.id === nextId);
    const defaults = extractMailingDefaultsFromRemarks(plat?.remarks);
    if (defaults.hasMailingCue) {
      setRecipientWindow(defaults.recipientWindow);
      setRecipientAddress(defaults.recipientAddress);
      setRecipientPhone(defaults.recipientPhone);
    }
  };

  if (!isOpen) return null;

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const fileList = e.target.files;
    if (!fileList || fileList.length === 0) return;

    setErrorMessage(null);
    setIsUploading(true);
    try {
      const uploaded: RegulatoryAttachment[] = [];
      for (let i = 0; i < fileList.length; i += 1) {
        const file = fileList.item(i);
        if (!file) continue;
        const result = await uploadRegulatoryAttachmentFile(file);
        uploaded.push(result);
      }
      setAttachments(prev => [...prev, ...uploaded]);
    } catch (err: any) {
      setErrorMessage(err?.message || '上传留存材料失败，请检查文件格式（支持 PDF/JPG/PNG/DOCX，单个不超过 10MB）');
    } finally {
      setIsUploading(false);
      if (fileInputRef.current) {
        fileInputRef.current.value = '';
      }
    }
  };

  const handleRemoveAttachment = (attId: string) => {
    setAttachments(prev => prev.filter(a => a.id !== attId));
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);

    if (!businessSummary.trim()) {
      setErrorMessage('请填写本次申报或经办的具体事项摘要。');
      return;
    }

    if (isUploading) {
      setErrorMessage('留存文件正在上传中，请稍候片刻再提交。');
      return;
    }

    const now = new Date();
    const formattedTime = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(
      now.getDate()
    ).padStart(2, '0')} ${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
    const todayStr = formattedTime.split(' ')[0];
    const logId = `LOG-${Date.now()}`;

    const mailingInfo: MailingTrackingInfo | undefined = requiresMailing
      ? {
          requiresMailing: true,
          courierCompany: courierCompany.trim() || '顺丰速运',
          trackingNumber: trackingNumber.trim(),
          mailDate: mailDate || todayStr,
          recipientWindow: recipientWindow.trim(),
          recipientAddress: recipientAddress.trim(),
          recipientPhone: recipientPhone.trim(),
          mailingStatus,
          paperChecklistNote: paperChecklistNote.trim() || undefined
        }
      : undefined;

    const newLog: PlatformAccessLog = {
      id: logId,
      platformId,
      platformName: selectedPlatform?.platformName || '未知监管平台',
      accessTime: formattedTime,
      operator: operator.trim() || '系统操作员',
      department: department.trim() || '医学工程科',
      actionType,
      businessSummary: businessSummary.trim(),
      resultReceiptNo: resultReceiptNo.trim() || undefined,
      status,
      nextFollowUpDate: nextFollowUpDate || undefined,
      remarks: remarks.trim() || undefined,
      mailingInfo,
      attachments: attachments.length > 0 ? attachments : undefined
    };

    let syncedDocs: RegulatoryDocument[] | undefined;
    if (syncToDocArchive && attachments.length > 0 && selectedPlatform) {
      syncedDocs = attachments.map((att, idx) => ({
        id: `DOC-${Date.now()}-${idx}`,
        platformId: selectedPlatform.id,
        platformName: selectedPlatform.platformName,
        managingAuthority: selectedPlatform.managingAuthority || selectedPlatform.superiorMinistry,
        docTitle: `${businessSummary.trim().slice(0, 36)} — ${att.fileName}`,
        docNumber: resultReceiptNo.trim() || (trackingNumber.trim() ? `邮寄单号:${trackingNumber.trim()}` : `留存归档-${todayStr}`),
        docCategory: requiresMailing ? '纸质申报留存件' : '备案凭证',
        issueDate: todayStr,
        fileType: inferDocFileType(att.mimeType, att.fileName),
        fileSize: att.fileSize,
        uploader: operator.trim() || '系统操作员',
        uploadDate: todayStr,
        summary: requiresMailing
          ? `纸质材料邮寄留存电子副本（${courierCompany}${trackingNumber ? ` · 单号 ${trackingNumber}` : ''}${recipientWindow ? ` · 收件 ${recipientWindow}` : ''}）。${paperChecklistNote ? `材料清单：${paperChecklistNote}` : ''}`
          : `随平台经办事件留存归档的电子凭证与申报附件。`,
        tags: [actionType, ...(requiresMailing ? ['纸质邮寄留存', mailingStatus] : ['经办附件'])],
        attachment: att,
        relatedLogId: logId,
        mailingCopyFlag: requiresMailing
      }));
    }

    onSaveLog(newLog, syncedDocs);
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-xs p-4 overflow-y-auto">
      <div className="bg-white rounded-xl shadow-xl border border-slate-200 w-full max-w-2xl overflow-hidden my-6">
        {/* Header */}
        <div className="bg-slate-900 text-white px-6 py-4 flex items-center justify-between">
          <div className="flex items-center space-x-3">
            <div className="p-2 bg-white/10 rounded-lg">
              <Clock className="w-5 h-5 text-blue-300" />
            </div>
            <div>
              <h3 className="text-base font-bold">登记监管平台申报事件与纸质材料留存</h3>
              <p className="text-xs text-slate-300 mt-0.5">
                记录网上申报受理信息、线下纸质材料邮寄追踪，并上传留存电子扫描件长期备查
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-300 hover:text-white hover:bg-white/10 transition-colors"
            aria-label="关闭窗口"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Form Body */}
        <form onSubmit={handleSubmit} className="p-6 space-y-4 text-sm text-slate-700 max-h-[82vh] overflow-y-auto">
          {errorMessage && (
            <div className="flex items-start space-x-2 p-3 rounded-lg bg-rose-50 border border-rose-200 text-rose-700 text-xs">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{errorMessage}</span>
            </div>
          )}

          {/* Platform Selection */}
          <div>
            <label className="block font-semibold text-slate-800 mb-1 flex items-center space-x-1.5">
              <Building2 className="w-4 h-4 text-blue-600" />
              <span>监管平台名称 <span className="text-rose-500">*</span></span>
            </label>
            <select
              value={platformId}
              onChange={(e) => handlePlatformChange(Number(e.target.value))}
              className="w-full px-3 py-2 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500 bg-white font-medium text-slate-900"
            >
              {platforms.map(p => (
                <option key={p.id} value={p.id}>
                  [{p.id}] {p.platformName} ({p.managingAuthority || p.superiorMinistry})
                </option>
              ))}
            </select>
          </div>

          {/* Operator & Department */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block font-medium text-slate-700 mb-1 flex items-center space-x-1.5">
                <User className="w-4 h-4 text-slate-400" />
                <span>经办人 <span className="text-rose-500">*</span></span>
              </label>
              <input
                type="text"
                value={operator}
                onChange={(e) => setOperator(e.target.value)}
                placeholder="例如：崔伟"
                className="w-full px-3 py-2 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
                required
              />
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">经办科室</label>
              <input
                type="text"
                value={department}
                onChange={(e) => setDepartment(e.target.value)}
                placeholder="例如：医学工程科"
                className="w-full px-3 py-2 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
            </div>
          </div>

          {/* Action Type & Status */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block font-medium text-slate-700 mb-1">申报/经办类型</label>
              <select
                value={actionType}
                onChange={(e) => {
                  const val = e.target.value as PlatformActionType;
                  setActionType(val);
                  if (val === '转让/变更审批' || val === '纸质材料邮寄') {
                    setRequiresMailing(true);
                  }
                }}
                className="w-full px-3 py-2 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500 bg-white"
              >
                <option value="转让/变更审批">转让/变更审批</option>
                <option value="纸质材料邮寄">纸质材料邮寄</option>
                <option value="例行申报">例行申报</option>
                <option value="定期自查">定期自查</option>
                <option value="年度校验">年度校验</option>
                <option value="许可延续">许可延续</option>
                <option value="不良事件上报">不良事件上报</option>
                <option value="报检预约">报检预约</option>
                <option value="账号密码更新">账号密码更新</option>
                <option value="其他经办">其他经办</option>
              </select>
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">当前办理状态</label>
              <select
                value={status}
                onChange={(e) => setStatus(e.target.value as PlatformAccessLog['status'])}
                className="w-full px-3 py-2 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500 bg-white"
              >
                <option value="审核中">审核中（已提交待批复）</option>
                <option value="需补充纸质材料">需补充/邮寄纸质材料</option>
                <option value="办理完成">办理完成（闭环）</option>
                <option value="待进一步处理">待进一步处理/跟进</option>
              </select>
            </div>
          </div>

          {/* Business Summary */}
          <div>
            <label className="block font-medium text-slate-700 mb-1 flex items-center space-x-1.5">
              <FileText className="w-4 h-4 text-slate-400" />
              <span>本次申报/经办具体内容 <span className="text-rose-500">*</span></span>
            </label>
            <textarea
              rows={2}
              value={businessSummary}
              onChange={(e) => setBusinessSummary(e.target.value)}
              placeholder="例如：在申报系统在线填报核技术利用相关物资转让审批申请表，并整理盖章纸质材料寄送政务大厅窗口审核..."
              className="w-full px-3 py-2 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500 resize-none"
              required
            />
          </div>

          {/* Receipt Number & Next Follow-up Date */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block font-medium text-slate-700 mb-1 flex items-center space-x-1.5">
                <FileCheck2 className="w-4 h-4 text-emerald-600" />
                <span>受理号 / 网上申报回执单号</span>
              </label>
              <input
                type="text"
                value={resultReceiptNo}
                onChange={(e) => setResultReceiptNo(e.target.value)}
                placeholder="例如：RSMS-2026-SD-08812"
                className="w-full px-3 py-2 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500 font-mono text-xs"
              />
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1 flex items-center space-x-1.5">
                <Calendar className="w-4 h-4 text-blue-500" />
                <span>预计办结 / 下次跟进日期</span>
              </label>
              <input
                type="date"
                value={nextFollowUpDate}
                onChange={(e) => setNextFollowUpDate(e.target.value)}
                className="w-full px-3 py-2 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
            </div>
          </div>

          {/* Paper Mailing & Window Tracking Section */}
          <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center space-x-2">
                <Package className="w-4 h-4 text-amber-600 shrink-0" />
                <div>
                  <span className="font-semibold text-slate-900 text-xs">线下纸质材料邮寄与窗口追踪</span>
                  <p className="text-[11px] text-slate-500">网报完成后需向政务窗口寄送盖章纸质材料时开启</p>
                </div>
              </div>
              <label className="inline-flex items-center space-x-2 cursor-pointer select-none shrink-0">
                <input
                  type="checkbox"
                  checked={requiresMailing}
                  onChange={(e) => setRequiresMailing(e.target.checked)}
                  className="w-4 h-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                />
                <span className="text-xs font-medium text-slate-700">涉及纸质邮寄</span>
              </label>
            </div>

            {requiresMailing && (
              <div className="pt-3 border-t border-slate-200 space-y-3">
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-slate-600 mb-1">邮寄/递交方式</label>
                    <select
                      value={courierCompany}
                      onChange={(e) => setCourierCompany(e.target.value)}
                      className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg bg-white text-xs focus:outline-none focus:ring-2 focus:ring-blue-500"
                    >
                      <option value="顺丰速运">顺丰速运</option>
                      <option value="EMS中国邮政">EMS中国邮政</option>
                      <option value="京东物流">京东物流</option>
                      <option value="现场窗口递交">现场窗口递交</option>
                      <option value="其他快递">其他快递</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-600 mb-1">快递单号</label>
                    <input
                      type="text"
                      value={trackingNumber}
                      onChange={(e) => setTrackingNumber(e.target.value)}
                      placeholder="例如：SF142988310299"
                      className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg bg-white font-mono text-xs focus:outline-none focus:ring-2 focus:ring-blue-500"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-600 mb-1">当前邮寄进度</label>
                    <select
                      value={mailingStatus}
                      onChange={(e) => setMailingStatus(e.target.value as MailingTrackingInfo['mailingStatus'])}
                      className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg bg-white text-xs focus:outline-none focus:ring-2 focus:ring-blue-500"
                    >
                      <option value="待邮寄">待邮寄（整理盖章中）</option>
                      <option value="已寄出">已寄出（在途）</option>
                      <option value="窗口已签收">窗口已签收</option>
                      <option value="审批通过">审批通过</option>
                    </select>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-slate-600 mb-1">寄出/递交日期</label>
                    <input
                      type="date"
                      value={mailDate}
                      onChange={(e) => setMailDate(e.target.value)}
                      className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg bg-white text-xs focus:outline-none focus:ring-2 focus:ring-blue-500"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-600 mb-1">收件人 / 政务窗口</label>
                    <input
                      type="text"
                      value={recipientWindow}
                      onChange={(e) => setRecipientWindow(e.target.value)}
                      placeholder="如：C10窗口"
                      className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg bg-white text-xs focus:outline-none focus:ring-2 focus:ring-blue-500"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-600 mb-1 flex items-center space-x-1">
                      <Phone className="w-3 h-3 text-slate-400" />
                      <span>窗口联系电话</span>
                    </label>
                    <input
                      type="text"
                      value={recipientPhone}
                      onChange={(e) => setRecipientPhone(e.target.value)}
                      placeholder="如：0531-82083225"
                      className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg bg-white font-mono text-xs focus:outline-none focus:ring-2 focus:ring-blue-500"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1 flex items-center space-x-1">
                    <MapPin className="w-3 h-3 text-slate-400" />
                    <span>收件窗口邮寄地址</span>
                  </label>
                  <input
                    type="text"
                    value={recipientAddress}
                    onChange={(e) => setRecipientAddress(e.target.value)}
                    placeholder="例如：济南市市中区站前路9号山东省政务服务中心三楼C10窗口"
                    className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg bg-white text-xs focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">随寄纸质材料清单备注</label>
                  <input
                    type="text"
                    value={paperChecklistNote}
                    onChange={(e) => setPaperChecklistNote(e.target.value)}
                    placeholder="例如：盖章审批申请表原件2份、转让双方协议复印件、许可证副本复印件、经办人身份证复印件"
                    className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg bg-white text-xs focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                </div>
              </div>
            )}
          </div>

          {/* Electronic Retention Upload Box */}
          <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center space-x-2">
                <Paperclip className="w-4 h-4 text-blue-600 shrink-0" />
                <div>
                  <span className="font-semibold text-slate-900 text-xs">
                    纸质材料电子留存件上传（PDF / 盖章扫描件 / 快递面单照片）
                  </span>
                  <p className="text-[11px] text-slate-500">
                    文件将持久化保存至服务器档案目录，后续可随时在平台详情页在线预览与下载
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                disabled={isUploading}
                className="px-3 py-1.5 bg-blue-50 hover:bg-blue-100 text-blue-700 border border-blue-200 rounded-lg text-xs font-semibold flex items-center space-x-1.5 transition-colors whitespace-nowrap shrink-0 disabled:opacity-60"
              >
                {isUploading ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    <span>上传中...</span>
                  </>
                ) : (
                  <>
                    <Upload className="w-3.5 h-3.5" />
                    <span>选择文件上传</span>
                  </>
                )}
              </button>
              <input
                ref={fileInputRef}
                type="file"
                multiple
                accept=".pdf,.png,.jpg,.jpeg,.webp,.doc,.docx"
                onChange={handleFileChange}
                className="hidden"
              />
            </div>

            {attachments.length > 0 ? (
              <div className="space-y-1.5">
                {attachments.map(att => (
                  <div
                    key={att.id}
                    className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg bg-slate-50 border border-slate-200 text-xs"
                  >
                    <div className="flex items-center space-x-2 min-w-0">
                      <FileText className="w-4 h-4 text-blue-600 shrink-0" />
                      <span className="font-medium text-slate-800 truncate">{att.fileName}</span>
                      <span className="text-slate-400 font-mono text-[11px] shrink-0">({att.fileSize})</span>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleRemoveAttachment(att.id)}
                      className="p-1 text-slate-400 hover:text-rose-600 rounded transition-colors shrink-0"
                      title="移除该附件"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}

                <label className="flex items-center space-x-2 pt-1 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={syncToDocArchive}
                    onChange={(e) => setSyncToDocArchive(e.target.checked)}
                    className="w-3.5 h-3.5 rounded border-slate-300 text-emerald-600 focus:ring-emerald-500"
                  />
                  <span className="text-xs text-slate-600">
                    同时归档一份至该平台《主管部门文件与留存材料库》（自动标记为「{requiresMailing ? '纸质申报留存件' : '备案凭证'}」）
                  </span>
                </label>
              </div>
            ) : (
              <div className="text-center py-4 rounded-lg border border-dashed border-slate-300 bg-slate-50/50 text-xs text-slate-500">
                支持同时上传多个文件（如：盖章申请表 PDF、审批附件扫描件、快递底单照片），单个文件不超过 10MB
              </div>
            )}
          </div>

          {/* Remarks */}
          <div>
            <label className="block font-medium text-slate-700 mb-1">其他备忘与说明</label>
            <input
              type="text"
              value={remarks}
              onChange={(e) => setRemarks(e.target.value)}
              placeholder="例如：已与政务大厅窗口电话确认签收预计耗时约 3 个工作日..."
              className="w-full px-3 py-2 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500 text-xs"
            />
          </div>

          {/* Footer Action buttons */}
          <div className="flex items-center justify-end space-x-3 pt-3 border-t border-slate-200">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 border border-slate-300 rounded-lg text-slate-700 hover:bg-slate-50 font-medium transition-colors whitespace-nowrap shrink-0"
            >
              取消
            </button>
            <button
              type="submit"
              disabled={isUploading}
              className="px-5 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-lg font-medium flex items-center space-x-2 transition-colors whitespace-nowrap shrink-0 disabled:opacity-60"
            >
              <CheckCircle2 className="w-4 h-4" />
              <span>保存事件并留存归档</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
