import React, { useState, useEffect } from 'react';
import {
  X,
  FileText,
  Upload,
  Calendar,
  Building2,
  CheckCircle2,
  Hash,
  Tag,
  AlertCircle,
  Loader2,
  Trash2
} from 'lucide-react';
import {
  RegulatoryPlatform,
  RegulatoryDocument,
  RegulatoryDocCategory,
  RegulatoryAttachment
} from '../../types/regulatoryPlatformTypes';
import {
  inferDocFileType,
  uploadRegulatoryAttachmentFile
} from '../../utils/regulatoryPlatformHelpers';

interface NewPlatformDocModalProps {
  isOpen: boolean;
  onClose: () => void;
  platforms: RegulatoryPlatform[];
  defaultPlatformId?: number;
  defaultCategory?: RegulatoryDocCategory;
  onSaveDoc: (newDoc: RegulatoryDocument) => void;
}

export const NewPlatformDocModal: React.FC<NewPlatformDocModalProps> = ({
  isOpen,
  onClose,
  platforms,
  defaultPlatformId,
  defaultCategory = '许可证照',
  onSaveDoc
}) => {
  const [platformId, setPlatformId] = useState<number>(defaultPlatformId || (platforms[0]?.id ?? 1));
  const [docTitle, setDocTitle] = useState<string>('');
  const [docNumber, setDocNumber] = useState<string>('');
  const [docCategory, setDocCategory] = useState<RegulatoryDocCategory>(defaultCategory);
  const [issueDate, setIssueDate] = useState<string>(new Date().toISOString().slice(0, 10));
  const [expiryDate, setExpiryDate] = useState<string>('');
  const [uploader, setUploader] = useState<string>('崔伟');
  const [summary, setSummary] = useState<string>('');
  const [tagsText, setTagsText] = useState<string>('');

  const [uploadedAttachment, setUploadedAttachment] = useState<RegulatoryAttachment | null>(null);
  const [isUploading, setIsUploading] = useState<boolean>(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    setPlatformId(defaultPlatformId || (platforms[0]?.id ?? 1));
    setDocCategory(defaultCategory);
    setDocTitle('');
    setDocNumber('');
    setIssueDate(new Date().toISOString().slice(0, 10));
    setExpiryDate('');
    setSummary('');
    setTagsText('');
    setUploadedAttachment(null);
    setErrorMessage(null);
  }, [isOpen, defaultPlatformId, defaultCategory, platforms]);

  if (!isOpen) return null;

  const selectedPlatform = platforms.find(p => p.id === platformId);

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setErrorMessage(null);
    setIsUploading(true);
    try {
      const att = await uploadRegulatoryAttachmentFile(file);
      setUploadedAttachment(att);
      if (!docTitle.trim()) {
        setDocTitle(file.name.replace(/\.[^.]+$/, ''));
      }
    } catch (err: any) {
      setErrorMessage(err?.message || '上传失败，仅支持 PDF/JPG/PNG/DOCX 且不超过 10MB');
    } finally {
      setIsUploading(false);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);

    if (!docTitle.trim()) {
      setErrorMessage('请填写公文/证照或纸质留存材料的名称。');
      return;
    }

    if (isUploading) {
      setErrorMessage('附件正在上传，请稍候...');
      return;
    }

    const today = new Date().toISOString().slice(0, 10);
    const parsedTags = tagsText
      .split(/[,，\s]+/)
      .map(t => t.trim())
      .filter(Boolean);

    const fileType = uploadedAttachment
      ? inferDocFileType(uploadedAttachment.mimeType, uploadedAttachment.fileName)
      : 'pdf';

    const newDoc: RegulatoryDocument = {
      id: `DOC-${Date.now()}`,
      platformId,
      platformName: selectedPlatform?.platformName || '监管机构',
      managingAuthority: selectedPlatform?.managingAuthority || selectedPlatform?.superiorMinistry || '主管部门',
      docTitle: docTitle.trim(),
      docNumber: docNumber.trim() || `留存编号-${today}`,
      docCategory,
      issueDate: issueDate || today,
      expiryDate: expiryDate || undefined,
      fileType,
      fileSize: uploadedAttachment?.fileSize || '待补电子扫描件',
      uploader: uploader.trim() || '医学工程科',
      uploadDate: today,
      summary: summary.trim() || '由经办人手动归档入库的主管部门文件或纸质申报留存件。',
      tags: parsedTags.length > 0 ? parsedTags : [docCategory],
      attachment: uploadedAttachment || undefined,
      mailingCopyFlag: docCategory === '纸质申报留存件'
    };

    onSaveDoc(newDoc);
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-xs p-4 overflow-y-auto">
      <div className="bg-white rounded-xl shadow-xl border border-slate-200 w-full max-w-2xl overflow-hidden my-6">
        {/* Header */}
        <div className="bg-slate-900 text-white px-6 py-4 flex items-center justify-between">
          <div className="flex items-center space-x-3">
            <div className="p-2 bg-white/10 rounded-lg">
              <FileText className="w-5 h-5 text-emerald-300" />
            </div>
            <div>
              <h3 className="text-base font-bold">归档监管部门文件 / 纸质申报电子留存件</h3>
              <p className="text-xs text-slate-300 mt-0.5">
                上传行政批文、许可证照或邮寄纸质申报材料扫描件至平台专属电子档案库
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

          {/* Platform & Category */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block font-semibold text-slate-800 mb-1 flex items-center space-x-1.5">
                <Building2 className="w-4 h-4 text-emerald-600" />
                <span>所属监管平台 / 部门 <span className="text-rose-500">*</span></span>
              </label>
              <select
                value={platformId}
                onChange={(e) => setPlatformId(Number(e.target.value))}
                className="w-full px-3 py-2 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-500 bg-white font-medium text-slate-900"
              >
                {platforms.map(p => (
                  <option key={p.id} value={p.id}>
                    [{p.id}] {p.platformName}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block font-medium text-slate-700 mb-1">文件归档分类</label>
              <select
                value={docCategory}
                onChange={(e) => setDocCategory(e.target.value as RegulatoryDocCategory)}
                className="w-full px-3 py-2 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-500 bg-white"
              >
                <option value="纸质申报留存件">纸质申报留存件（邮寄副本）</option>
                <option value="许可证照">许可证照（正副本扫描件）</option>
                <option value="批复批文">批复批文（行政审批件）</option>
                <option value="备案凭证">备案凭证 / 回执</option>
                <option value="检验报告">法定检验/检定报告</option>
                <option value="政策法规">部门政策法规文件</option>
                <option value="整改通报">检查整改与通报文件</option>
                <option value="其他文件">其他相关文件</option>
              </select>
            </div>
          </div>

          {/* Real File Upload Dropzone */}
          <div>
            <label className="block font-medium text-slate-700 mb-1 flex items-center space-x-1.5">
              <Upload className="w-4 h-4 text-emerald-600" />
              <span>上传电子留存文件（PDF / 扫描件图片 / Word 文档）</span>
            </label>
            {uploadedAttachment ? (
              <div className="flex items-center justify-between gap-2 p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-xs">
                <div className="flex items-center space-x-2 min-w-0">
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                  <span className="font-semibold text-emerald-900 truncate">{uploadedAttachment.fileName}</span>
                  <span className="text-emerald-700 font-mono shrink-0">({uploadedAttachment.fileSize})</span>
                </div>
                <button
                  type="button"
                  onClick={() => setUploadedAttachment(null)}
                  className="p-1 text-emerald-700 hover:text-rose-600 rounded transition-colors shrink-0"
                  title="重新选择文件"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            ) : (
              <div className="border-2 border-dashed border-slate-300 rounded-xl p-4 text-center hover:border-emerald-400 hover:bg-emerald-50/30 transition-colors relative">
                <input
                  type="file"
                  accept=".pdf,.doc,.docx,.jpg,.jpeg,.png,.webp"
                  onChange={handleFileChange}
                  disabled={isUploading}
                  className="absolute inset-0 w-full h-full opacity-0 cursor-pointer disabled:cursor-wait"
                />
                {isUploading ? (
                  <div className="flex flex-col items-center py-1">
                    <Loader2 className="w-6 h-6 text-emerald-600 animate-spin mb-1" />
                    <span className="text-xs font-medium text-emerald-700">正在安全上传至服务器电子档案库...</span>
                  </div>
                ) : (
                  <div className="flex flex-col items-center">
                    <Upload className="w-6 h-6 text-slate-400 mb-1" />
                    <span className="text-xs font-medium text-slate-700">点击或拖拽上传盖章扫描件、审批表 PDF 或官方文件</span>
                    <span className="text-[11px] text-slate-400 mt-0.5">支持 PDF / JPG / PNG / WEBP / DOC / DOCX（最大 10MB）</span>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Document Title */}
          <div>
            <label className="block font-medium text-slate-700 mb-1">
              文件 / 证照 / 留存材料全称 <span className="text-rose-500">*</span>
            </label>
            <input
              type="text"
              value={docTitle}
              onChange={(e) => setDocTitle(e.target.value)}
              placeholder="例如：2026年11月核技术利用物资转让审批纸质申请表（盖章留存扫描件）"
              className="w-full px-3 py-2 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-500"
              required
            />
          </div>

          {/* Document Number & Uploader */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block font-medium text-slate-700 mb-1 flex items-center space-x-1.5">
                <Hash className="w-4 h-4 text-slate-400" />
                <span>官方文号 / 受理号 / 邮寄单号</span>
              </label>
              <input
                type="text"
                value={docNumber}
                onChange={(e) => setDocNumber(e.target.value)}
                placeholder="例如：鲁环审[2026]xx号 或 申报回执号"
                className="w-full px-3 py-2 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-500 font-mono text-xs"
              />
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">经办归档人</label>
              <input
                type="text"
                value={uploader}
                onChange={(e) => setUploader(e.target.value)}
                placeholder="例如：崔伟"
                className="w-full px-3 py-2 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-500"
              />
            </div>
          </div>

          {/* Issue Date & Expiry Date */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block font-medium text-slate-700 mb-1 flex items-center space-x-1.5">
                <Calendar className="w-4 h-4 text-slate-400" />
                <span>成文 / 寄出 / 核发日期</span>
              </label>
              <input
                type="date"
                value={issueDate}
                onChange={(e) => setIssueDate(e.target.value)}
                className="w-full px-3 py-2 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-500"
              />
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">有效截止日期（如有）</label>
              <input
                type="date"
                value={expiryDate}
                onChange={(e) => setExpiryDate(e.target.value)}
                className="w-full px-3 py-2 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-500"
              />
            </div>
          </div>

          {/* Summary & Tags */}
          <div>
            <label className="block font-medium text-slate-700 mb-1">核心内容与留存备注</label>
            <textarea
              rows={2}
              value={summary}
              onChange={(e) => setSummary(e.target.value)}
              placeholder="简述文件核心内容、审批要点或邮寄纸质材料的份数及去向..."
              className="w-full px-3 py-2 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-500 resize-none text-xs"
            />
          </div>

          <div>
            <label className="block font-medium text-slate-700 mb-1 flex items-center space-x-1.5">
              <Tag className="w-4 h-4 text-slate-400" />
              <span>检索标签（以空格或逗号分隔）</span>
            </label>
            <input
              type="text"
              value={tagsText}
              onChange={(e) => setTagsText(e.target.value)}
              placeholder="例如：纸质留存 转让审批 C10窗口"
              className="w-full px-3 py-2 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-500 text-xs"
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
              className="px-5 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg font-medium flex items-center space-x-2 transition-colors whitespace-nowrap shrink-0 disabled:opacity-60"
            >
              <CheckCircle2 className="w-4 h-4" />
              <span>确认归档入库</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
