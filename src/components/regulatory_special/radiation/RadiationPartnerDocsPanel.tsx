import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
  FileText,
  Upload,
  Download,
  CheckCircle2,
  XCircle,
  Trash2,
  Search,
  RefreshCw,
  Receipt,
  FileCheck2,
  ShieldCheck,
  AlertCircle,
  X,
  Building2,
  Plus
} from 'lucide-react';
import type { PartnerOrganization, RadiationPartnerServiceTag } from '../../../types';
import type {
  RadiationPartnerDocType,
  RadiationPartnerDocument
} from '../../../types/radiationSafetyTypes';

export interface RadiationPartnerDocsPanelProps {
  mode: 'partner_modal' | 'vendor_portal' | 'radiation_hub';
  partnerId?: string;
  partnerName?: string;
  serviceTags?: RadiationPartnerServiceTag[];
  canManage?: boolean;
  canUpload?: boolean;
  initialDocs?: RadiationPartnerDocument[];
  onDocsChanged?: () => void;
  onToast?: (text: string, type?: 'success' | 'warning' | 'info') => void;
}

const DOC_TYPE_META: Record<
  RadiationPartnerDocType,
  { label: string; shortLabel: string }
> = {
  contract: { label: '检测服务合同/协议', shortLabel: '服务合同' },
  invoice: { label: '增值税发票/结算票据', shortLabel: '发票票据' },
  dosimetry_report: { label: '个人剂量监测报告', shortLabel: '个人剂量报告' },
  site_test_report: { label: '辐射场所防护检测报告', shortLabel: '场所检测报告' },
  qualification: { label: '机构资质证书 (CMA/甲级)', shortLabel: '资质证书' },
  other: { label: '其他佐证资料', shortLabel: '其他资料' }
};

const SERVICE_SCOPE_LABELS: Record<'personal_dosimetry' | 'site_radiation_testing' | 'both', string> = {
  personal_dosimetry: '个人剂量检测',
  site_radiation_testing: '辐射场所检测',
  both: '个人剂量 · 辐射场所'
};

const REVIEW_STATUS_META: Record<
  RadiationPartnerDocument['reviewStatus'],
  { label: string; textClass: string }
> = {
  verified: { label: '已核验归档', textClass: 'text-emerald-700' },
  pending: { label: '待院方核验', textClass: 'text-amber-700' },
  rejected: { label: '已退回补正', textClass: 'text-rose-700' }
};

const ALLOWED_ACCEPT =
  '.pdf,.png,.jpg,.jpeg,.webp,.xls,.xlsx,.doc,.docx,application/pdf,image/png,image/jpeg,image/webp';

function formatFileSize(bytes?: number): string {
  if (!bytes || bytes <= 0) return '—';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export const RadiationPartnerDocsPanel: React.FC<RadiationPartnerDocsPanelProps> = ({
  mode,
  partnerId,
  partnerName,
  serviceTags,
  canManage = false,
  canUpload = true,
  initialDocs,
  onDocsChanged,
  onToast
}) => {
  const [docs, setDocs] = useState<RadiationPartnerDocument[]>(initialDocs || []);
  const [taggedPartners, setTaggedPartners] = useState<PartnerOrganization[]>([]);
  const [loading, setLoading] = useState<boolean>(!initialDocs);
  const [errorMsg, setErrorMsg] = useState<string>('');
  const [feedbackMsg, setFeedbackMsg] = useState<{ text: string; tone: 'success' | 'error' } | null>(null);

  const [docTypeFilter, setDocTypeFilter] = useState<string>('all');
  const [partnerFilter, setPartnerFilter] = useState<string>('all');
  const [searchText, setSearchText] = useState<string>('');

  // Upload modal state
  const [isUploadOpen, setIsUploadOpen] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [uploadPartnerId, setUploadPartnerId] = useState<string>(partnerId || '');
  const [uploadDocType, setUploadDocType] = useState<RadiationPartnerDocType>('dosimetry_report');
  const [uploadServiceScope, setUploadServiceScope] = useState<
    'personal_dosimetry' | 'site_radiation_testing' | 'both'
  >('both');
  const [uploadTitle, setUploadTitle] = useState('');
  const [uploadDocNo, setUploadDocNo] = useState('');
  const [uploadPeriodLabel, setUploadPeriodLabel] = useState(`${new Date().getFullYear()}-Q4`);
  const [uploadAmount, setUploadAmount] = useState('');
  const [uploadIssueDate, setUploadIssueDate] = useState(new Date().toISOString().slice(0, 10));
  const [uploadNotes, setUploadNotes] = useState('');
  const [selectedFile, setSelectedFile] = useState<{
    name: string;
    mimeType: string;
    size: number;
    base64: string;
  } | null>(null);
  const [uploadError, setUploadError] = useState('');
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Reject review modal state
  const [rejectingDoc, setRejectingDoc] = useState<RadiationPartnerDocument | null>(null);
  const [rejectNote, setRejectNote] = useState('');
  const [submittingReviewId, setSubmittingReviewId] = useState<string | null>(null);
  const [downloadingId, setDownloadingId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const notify = (text: string, tone: 'success' | 'error' = 'success') => {
    setFeedbackMsg({ text, tone });
    if (onToast) onToast(text, tone === 'success' ? 'success' : 'warning');
    setTimeout(() => {
      setFeedbackMsg(prev => (prev?.text === text ? null : prev));
    }, 4500);
  };

  const fetchDocs = async () => {
    setLoading(true);
    setErrorMsg('');
    try {
      const qs = new URLSearchParams();
      if (mode === 'partner_modal' && partnerId) {
        qs.set('partnerId', partnerId);
      }
      const res = await fetch(
        `/api/radiation-safety/partner-docs${qs.toString() ? `?${qs.toString()}` : ''}`
      );
      const json = await res.json();
      if (!res.ok || !json?.success) {
        throw new Error(json?.error || '加载辐射检测资料失败');
      }
      setDocs(Array.isArray(json.data) ? json.data : []);
    } catch (err: any) {
      setErrorMsg(err?.message || '无法加载辐射检测机构资料');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchDocs();
  }, [partnerId, mode]);

  useEffect(() => {
    if (mode !== 'radiation_hub') return;
    let active = true;
    const loadTaggedPartners = async () => {
      try {
        const res = await fetch('/api/partners');
        const json = await res.json();
        const rawList: PartnerOrganization[] = Array.isArray(json?.data)
          ? json.data
          : Array.isArray(json)
          ? json
          : [];
        if (!active) return;
        const tagged = rawList.filter(
          p => Array.isArray(p.radiationServiceTags) && p.radiationServiceTags.length > 0
        );
        setTaggedPartners(tagged);
        if (tagged.length > 0 && !uploadPartnerId) {
          setUploadPartnerId(tagged[0].id);
        }
      } catch {
        // ignore
      }
    };
    loadTaggedPartners();
    return () => {
      active = false;
    };
  }, [mode]);

  useEffect(() => {
    if (partnerId) setUploadPartnerId(partnerId);
  }, [partnerId]);

  useEffect(() => {
    if (serviceTags && serviceTags.length === 1) {
      setUploadServiceScope(serviceTags[0]);
      setUploadDocType(
        serviceTags[0] === 'site_radiation_testing' ? 'site_test_report' : 'dosimetry_report'
      );
    } else if (serviceTags && serviceTags.length >= 2) {
      setUploadServiceScope('both');
    }
  }, [serviceTags]);

  const filteredDocs = useMemo(() => {
    const q = searchText.trim().toLowerCase();
    return docs.filter(d => {
      if (docTypeFilter !== 'all' && d.docType !== docTypeFilter) return false;
      if (mode === 'radiation_hub' && partnerFilter !== 'all' && d.partnerId !== partnerFilter) {
        return false;
      }
      if (q) {
        const hay = `${d.title} ${d.docNo} ${d.partnerName} ${d.periodLabel} ${d.fileName} ${d.notes || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [docs, docTypeFilter, partnerFilter, searchText, mode]);

  const summary = useMemo(() => {
    let contractCount = 0;
    let invoiceCount = 0;
    let invoiceTotal = 0;
    let reportCount = 0;
    let pendingCount = 0;
    docs.forEach(d => {
      if (d.docType === 'contract') contractCount++;
      if (d.docType === 'invoice') {
        invoiceCount++;
        invoiceTotal += Number(d.amount || 0);
      }
      if (d.docType === 'dosimetry_report' || d.docType === 'site_test_report') reportCount++;
      if (d.reviewStatus === 'pending') pendingCount++;
    });
    return { contractCount, invoiceCount, invoiceTotal, reportCount, pendingCount };
  }, [docs]);

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    setUploadError('');
    const file = e.target.files?.[0];
    if (!file) {
      setSelectedFile(null);
      return;
    }
    if (file.size > 10 * 1024 * 1024) {
      setUploadError('单个文件不能超过 10 MB，请压缩后重新选择');
      setSelectedFile(null);
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      if (!result) {
        setUploadError('读取文件失败，请重试');
        return;
      }
      setSelectedFile({
        name: file.name,
        mimeType: file.type || 'application/pdf',
        size: file.size,
        base64: result
      });
      if (!uploadTitle.trim()) {
        setUploadTitle(file.name.replace(/\.[^.]+$/, ''));
      }
    };
    reader.onerror = () => {
      setUploadError('文件读取异常，请重新选择');
    };
    reader.readAsDataURL(file);
  };

  const resetUploadForm = () => {
    setUploadTitle('');
    setUploadDocNo('');
    setUploadAmount('');
    setUploadNotes('');
    setSelectedFile(null);
    setUploadError('');
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const handleUploadSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setUploadError('');
    const targetPid = mode === 'radiation_hub' ? uploadPartnerId : partnerId || uploadPartnerId;
    if (mode !== 'vendor_portal' && !targetPid) {
      setUploadError('请选择已标定为个人剂量或辐射场所检测的往来单位');
      return;
    }
    if (!uploadTitle.trim()) {
      setUploadError('请填写资料名称/标题');
      return;
    }
    if (!selectedFile) {
      setUploadError('请选择需要上传的电子附件（PDF、图片、Word 或 Excel）');
      return;
    }

    setUploading(true);
    try {
      const res = await fetch('/api/radiation-safety/partner-docs', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          partnerId: targetPid,
          partnerName:
            partnerName ||
            taggedPartners.find(p => p.id === targetPid)?.name ||
            undefined,
          serviceScope: uploadServiceScope,
          docType: uploadDocType,
          title: uploadTitle.trim(),
          docNo: uploadDocNo.trim(),
          periodLabel: uploadPeriodLabel.trim(),
          amount: uploadAmount.trim() ? Number(uploadAmount) : undefined,
          issueDate: uploadIssueDate,
          notes: uploadNotes.trim() || undefined,
          fileName: selectedFile.name,
          mimeType: selectedFile.mimeType,
          fileBase64: selectedFile.base64
        })
      });
      const json = await res.json();
      if (!res.ok || !json?.success) {
        throw new Error(json?.error || '资料上传失败');
      }
      setIsUploadOpen(false);
      resetUploadForm();
      await fetchDocs();
      onDocsChanged?.();
      notify(
        mode === 'vendor_portal'
          ? '资料已安全上传并提交至医院放射防护办核验'
          : '检测机构资料已上传并归档'
      );
    } catch (err: any) {
      setUploadError(err?.message || '上传失败，请稍后重试');
    } finally {
      setUploading(false);
    }
  };

  const handleDownload = async (doc: RadiationPartnerDocument) => {
    setDownloadingId(doc.id);
    try {
      const res = await fetch(`/api/radiation-safety/partner-docs/${doc.id}/download`);
      if (!res.ok) {
        let msg = '附件下载失败';
        try {
          const j = await res.json();
          if (j?.error) msg = j.error;
        } catch {
          // ignore
        }
        notify(msg, 'error');
        return;
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = doc.fileName || `${doc.docNo}.pdf`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch {
      notify('下载附件时发生网络异常', 'error');
    } finally {
      setDownloadingId(null);
    }
  };

  const handleReview = async (
    doc: RadiationPartnerDocument,
    reviewStatus: 'verified' | 'rejected',
    note?: string
  ) => {
    setSubmittingReviewId(doc.id);
    try {
      const res = await fetch(`/api/radiation-safety/partner-docs/${doc.id}/review`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ reviewStatus, reviewNote: note || '' })
      });
      const json = await res.json();
      if (!res.ok || !json?.success) {
        throw new Error(json?.error || '核验操作失败');
      }
      setRejectingDoc(null);
      setRejectNote('');
      await fetchDocs();
      onDocsChanged?.();
      notify(reviewStatus === 'verified' ? '已核验通过并归档' : '已退回检测机构补正');
    } catch (err: any) {
      notify(err?.message || '核验操作失败', 'error');
    } finally {
      setSubmittingReviewId(null);
    }
  };

  const handleDelete = async (docId: string) => {
    try {
      const res = await fetch(`/api/radiation-safety/partner-docs/${docId}`, {
        method: 'DELETE'
      });
      const json = await res.json();
      if (!res.ok || !json?.success) {
        throw new Error(json?.error || '删除失败');
      }
      setConfirmDeleteId(null);
      await fetchDocs();
      onDocsChanged?.();
      notify('已删除该资料记录');
    } catch (err: any) {
      notify(err?.message || '删除失败', 'error');
    }
  };

  const tagSummaryText = useMemo(() => {
    if (!serviceTags || serviceTags.length === 0) return '个人剂量检测 · 辐射场所检测';
    const labels: string[] = [];
    if (serviceTags.includes('personal_dosimetry')) labels.push('个人剂量检测单位');
    if (serviceTags.includes('site_radiation_testing')) labels.push('辐射场所检测单位');
    return labels.join(' · ');
  }, [serviceTags]);

  return (
    <div className={mode === 'vendor_portal' ? 'h-full overflow-y-auto p-6 space-y-4' : 'space-y-4'}>
      {/* 顶部说明与操作条 */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-sm font-semibold text-slate-900">
              {mode === 'vendor_portal'
                ? '辐射检测合同、发票与监测报告上传中心'
                : mode === 'partner_modal'
                ? '辐射检测专项资料归档（合同 / 发票 / 检测报告）'
                : '签约辐射检测机构资料归档（合同 / 发票 / 剂量与场所报告）'}
            </h3>
            <span className="text-xs font-medium text-sky-700">· {tagSummaryText}</span>
          </div>
          <p className="text-xs text-slate-500 mt-1">
            {mode === 'vendor_portal'
              ? '贵单位已获医院标定为辐射检测合作机构，可在线提交年度服务合同、增值税发票、季度个人剂量监测报告及机房防护屏蔽检测报告。'
              : '支持往来单位标定为「个人剂量检测单位」或「辐射场所检测单位」后直接上传电子合同、增值税发票与正式检测报告，由放射防护办统一核验归档。'}
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={fetchDocs}
            className="px-3 py-1.5 border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 rounded-lg text-xs font-medium flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>刷新</span>
          </button>
          {canUpload && (
            <button
              type="button"
              onClick={() => {
                setUploadError('');
                setIsUploadOpen(true);
              }}
              className="px-3.5 py-1.5 bg-slate-900 hover:bg-slate-800 text-white rounded-lg text-xs font-semibold flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
            >
              <Upload className="w-3.5 h-3.5" />
              <span>上传合同 / 发票 / 报告</span>
            </button>
          )}
        </div>
      </div>

      {/* 反馈消息 */}
      {feedbackMsg && (
        <div
          className={`px-4 py-2.5 rounded-lg border text-xs flex items-center justify-between gap-2 ${
            feedbackMsg.tone === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
              : 'bg-rose-50 border-rose-200 text-rose-800'
          }`}
        >
          <span className="flex items-center gap-2">
            {feedbackMsg.tone === 'success' ? (
              <CheckCircle2 className="w-4 h-4 shrink-0" />
            ) : (
              <AlertCircle className="w-4 h-4 shrink-0" />
            )}
            {feedbackMsg.text}
          </span>
          <button
            type="button"
            onClick={() => setFeedbackMsg(null)}
            className="text-current opacity-70 hover:opacity-100 cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {errorMsg && (
        <div className="px-4 py-2.5 rounded-lg border border-rose-200 bg-rose-50 text-rose-700 text-xs flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{errorMsg}</span>
        </div>
      )}

      {/* 精简指标条 */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="bg-white border border-slate-200 rounded-xl px-4 py-3">
          <div className="text-[11px] text-slate-500">已归档检测报告</div>
          <div className="text-xl font-semibold text-slate-900 font-mono tabular-nums mt-1">
            {summary.reportCount} <span className="text-xs font-normal text-slate-400">份</span>
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl px-4 py-3">
          <div className="text-[11px] text-slate-500">检测服务合同</div>
          <div className="text-xl font-semibold text-slate-900 font-mono tabular-nums mt-1">
            {summary.contractCount} <span className="text-xs font-normal text-slate-400">份</span>
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl px-4 py-3">
          <div className="text-[11px] text-slate-500">发票票据 / 累计金额</div>
          <div className="text-xl font-semibold text-slate-900 font-mono tabular-nums mt-1 notranslate" translate="no">
            ¥{summary.invoiceTotal.toLocaleString()}
            <span className="text-xs font-normal text-slate-400 ml-1.5">({summary.invoiceCount}张)</span>
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl px-4 py-3">
          <div className="text-[11px] text-slate-500">待院方核验</div>
          <div className={`text-xl font-semibold font-mono tabular-nums mt-1 ${summary.pendingCount > 0 ? 'text-amber-700' : 'text-emerald-700'}`}>
            {summary.pendingCount} <span className="text-xs font-normal text-slate-400">份</span>
          </div>
        </div>
      </div>

      {/* 筛选栏 */}
      <div className="bg-white border border-slate-200 rounded-xl p-3 flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex flex-wrap items-center gap-1.5">
          {[
            { key: 'all', label: '全部资料' },
            { key: 'contract', label: '合同协议' },
            { key: 'invoice', label: '发票票据' },
            { key: 'dosimetry_report', label: '个人剂量报告' },
            { key: 'site_test_report', label: '辐射场所报告' },
            { key: 'qualification', label: '机构资质' }
          ].map(item => (
            <button
              key={item.key}
              type="button"
              onClick={() => setDocTypeFilter(item.key)}
              className={`px-2.5 py-1.5 rounded-lg text-xs font-medium transition cursor-pointer whitespace-nowrap shrink-0 ${
                docTypeFilter === item.key
                  ? 'bg-slate-900 text-white'
                  : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {mode === 'radiation_hub' && taggedPartners.length > 0 && (
            <select
              value={partnerFilter}
              onChange={e => setPartnerFilter(e.target.value)}
              className="px-2.5 py-1.5 bg-slate-50 border border-slate-200 rounded-lg text-xs text-slate-700 outline-none"
            >
              <option value="all">全部辐射检测单位 ({taggedPartners.length}家)</option>
              {taggedPartners.map(p => (
                <option key={p.id} value={p.id}>
                  {p.shortName || p.name}
                </option>
              ))}
            </select>
          )}
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-2" />
            <input
              type="text"
              value={searchText}
              onChange={e => setSearchText(e.target.value)}
              placeholder="搜索标题、单号、周期、文件名..."
              className="pl-8 pr-3 py-1.5 bg-slate-50 border border-slate-200 rounded-lg text-xs w-56 text-slate-800 outline-none focus:border-slate-400"
            />
          </div>
        </div>
      </div>

      {/* 数据表 */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs border-collapse">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 font-semibold">
                <th className="py-2.5 px-4 whitespace-nowrap">资料类型 / 监测范畴</th>
                <th className="py-2.5 px-4">资料名称与文件</th>
                {mode === 'radiation_hub' && <th className="py-2.5 px-4 whitespace-nowrap">检测机构</th>}
                <th className="py-2.5 px-4 whitespace-nowrap">单号 / 周期</th>
                <th className="py-2.5 px-4 text-right whitespace-nowrap">金额 / 日期</th>
                <th className="py-2.5 px-4 whitespace-nowrap">核验状态</th>
                <th className="py-2.5 px-4 text-right whitespace-nowrap">操作</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading ? (
                <tr>
                  <td colSpan={mode === 'radiation_hub' ? 7 : 6} className="py-12 text-center text-slate-400">
                    正在加载辐射检测资料...
                  </td>
                </tr>
              ) : filteredDocs.length === 0 ? (
                <tr>
                  <td colSpan={mode === 'radiation_hub' ? 7 : 6} className="py-12 text-center text-slate-400">
                    <div className="flex flex-col items-center gap-2">
                      <FileText className="w-8 h-8 text-slate-300" />
                      <div className="text-slate-600 font-medium">暂无符合条件的检测资料记录</div>
                      {canUpload && (
                        <button
                          type="button"
                          onClick={() => setIsUploadOpen(true)}
                          className="mt-1 px-3 py-1.5 bg-slate-900 text-white rounded-lg text-xs font-medium flex items-center gap-1 cursor-pointer"
                        >
                          <Plus className="w-3.5 h-3.5" />
                          <span>立即上传合同 / 发票 / 报告</span>
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ) : (
                filteredDocs.map(doc => {
                  const typeMeta = DOC_TYPE_META[doc.docType] || DOC_TYPE_META.other;
                  const statusMeta = REVIEW_STATUS_META[doc.reviewStatus] || REVIEW_STATUS_META.pending;
                  const canDeleteThis =
                    canManage || (mode === 'vendor_portal' && doc.reviewStatus !== 'verified');

                  return (
                    <tr key={doc.id} className="hover:bg-slate-50/70 transition-colors">
                      <td className="py-3 px-4 align-top whitespace-nowrap">
                        <div className="font-semibold text-slate-900 flex items-center gap-1.5">
                          {doc.docType === 'invoice' ? (
                            <Receipt className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                          ) : doc.docType === 'contract' ? (
                            <FileCheck2 className="w-3.5 h-3.5 text-blue-600 shrink-0" />
                          ) : (
                            <ShieldCheck className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                          )}
                          <span>{typeMeta.shortLabel}</span>
                        </div>
                        <div className="text-[11px] text-slate-500 mt-0.5">
                          {SERVICE_SCOPE_LABELS[doc.serviceScope] || '辐射检测'}
                        </div>
                      </td>

                      <td className="py-3 px-4 align-top max-w-md">
                        <div className="font-semibold text-slate-900 leading-snug">{doc.title}</div>
                        <div className="text-[11px] text-slate-500 mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5">
                          <span className="truncate max-w-[260px]" title={doc.fileName}>
                            {doc.fileName}
                          </span>
                          {doc.fileSize > 0 && (
                            <span className="font-mono tabular-nums text-slate-400">
                              · {formatFileSize(doc.fileSize)}
                            </span>
                          )}
                          {!doc.hasAttachment && (
                            <span className="text-slate-400">· 历史台账登记</span>
                          )}
                        </div>
                        {doc.notes && (
                          <div className="text-[11px] text-slate-500 mt-1 line-clamp-2">{doc.notes}</div>
                        )}
                      </td>

                      {mode === 'radiation_hub' && (
                        <td className="py-3 px-4 align-top">
                          <div className="font-medium text-slate-800 flex items-center gap-1">
                            <Building2 className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                            <span>{doc.partnerName}</span>
                          </div>
                          <div className="text-[11px] text-slate-400 mt-0.5">
                            上传人：{doc.uploadedBy}
                          </div>
                        </td>
                      )}

                      <td className="py-3 px-4 align-top whitespace-nowrap">
                        <div className="font-mono tabular-nums text-slate-800 font-medium">
                          {doc.docNo}
                        </div>
                        <div className="text-[11px] text-slate-500 mt-0.5">
                          周期：{doc.periodLabel}
                        </div>
                      </td>

                      <td className="py-3 px-4 align-top text-right whitespace-nowrap">
                        {typeof doc.amount === 'number' ? (
                          <div className="font-mono tabular-nums font-semibold text-slate-900 notranslate" translate="no">
                            ¥{doc.amount.toLocaleString()}
                          </div>
                        ) : (
                          <div className="text-slate-400">—</div>
                        )}
                        <div className="text-[11px] font-mono tabular-nums text-slate-500 mt-0.5">
                          {doc.issueDate}
                        </div>
                      </td>

                      <td className="py-3 px-4 align-top">
                        <div className={`font-semibold ${statusMeta.textClass}`}>
                          {statusMeta.label}
                        </div>
                        {doc.reviewedBy && (
                          <div className="text-[11px] text-slate-400 mt-0.5">
                            {doc.reviewedBy} · {doc.reviewedAt?.slice(0, 10)}
                          </div>
                        )}
                        {doc.reviewNote && (
                          <div className="text-[11px] text-slate-500 mt-0.5 max-w-[180px] line-clamp-2">
                            {doc.reviewNote}
                          </div>
                        )}
                      </td>

                      <td className="py-3 px-4 align-top text-right whitespace-nowrap">
                        <div className="flex items-center justify-end gap-1.5">
                          {doc.hasAttachment && (
                            <button
                              type="button"
                              disabled={downloadingId === doc.id}
                              onClick={() => handleDownload(doc)}
                              className="px-2.5 py-1 border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 rounded-md text-xs font-medium inline-flex items-center gap-1 cursor-pointer"
                            >
                              <Download className="w-3 h-3" />
                              <span>{downloadingId === doc.id ? '下载中' : '下载'}</span>
                            </button>
                          )}

                          {canManage && doc.reviewStatus !== 'verified' && (
                            <button
                              type="button"
                              disabled={submittingReviewId === doc.id}
                              onClick={() => handleReview(doc, 'verified')}
                              className="px-2.5 py-1 bg-emerald-600 hover:bg-emerald-700 text-white rounded-md text-xs font-medium inline-flex items-center gap-1 cursor-pointer"
                            >
                              <CheckCircle2 className="w-3 h-3" />
                              <span>通过</span>
                            </button>
                          )}

                          {canManage && doc.reviewStatus === 'pending' && (
                            <button
                              type="button"
                              onClick={() => {
                                setRejectingDoc(doc);
                                setRejectNote('');
                              }}
                              className="px-2 py-1 border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-700 rounded-md text-xs font-medium inline-flex items-center gap-1 cursor-pointer"
                            >
                              <XCircle className="w-3 h-3" />
                              <span>退回</span>
                            </button>
                          )}

                          {canDeleteThis && (
                            confirmDeleteId === doc.id ? (
                              <div className="inline-flex items-center gap-1">
                                <button
                                  type="button"
                                  onClick={() => handleDelete(doc.id)}
                                  className="px-2 py-1 bg-rose-600 text-white rounded text-[11px] font-medium cursor-pointer"
                                >
                                  确认删
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteId(null)}
                                  className="px-2 py-1 bg-slate-100 text-slate-600 rounded text-[11px] cursor-pointer"
                                >
                                  取消
                                </button>
                              </div>
                            ) : (
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteId(doc.id)}
                                className="p-1.5 text-slate-400 hover:text-rose-600 rounded cursor-pointer"
                                title={mode === 'vendor_portal' ? '撤回该待审资料' : '删除记录'}
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* 上传资料弹窗 */}
      {isUploadOpen && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/45 flex items-center justify-center p-4"
          onClick={() => !uploading && setIsUploadOpen(false)}
        >
          <div
            className="bg-white border border-slate-200 rounded-xl w-full max-w-xl max-h-[90vh] flex flex-col overflow-hidden shadow-xl"
            onClick={e => e.stopPropagation()}
          >
            <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Upload className="w-4 h-4 text-slate-700" />
                <h4 className="text-sm font-semibold text-slate-900">
                  上传检测服务合同 / 发票 / 监测报告
                </h4>
              </div>
              <button
                type="button"
                disabled={uploading}
                onClick={() => setIsUploadOpen(false)}
                className="p-1 text-slate-400 hover:text-slate-700 rounded cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleUploadSubmit} className="p-5 overflow-y-auto space-y-4 text-xs">
              {uploadError && (
                <div className="px-3 py-2 rounded-lg border border-rose-200 bg-rose-50 text-rose-700 flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span>{uploadError}</span>
                </div>
              )}

              {mode === 'radiation_hub' ? (
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    归属辐射检测往来单位 <span className="text-rose-500">*</span>
                  </label>
                  {taggedPartners.length === 0 ? (
                    <div className="px-3 py-2 rounded-lg border border-amber-200 bg-amber-50 text-amber-800">
                      当前暂无已标定为「个人剂量检测」或「辐射场所检测」的往来单位，请先在往来单位管理中勾选标定。
                    </div>
                  ) : (
                    <select
                      value={uploadPartnerId}
                      onChange={e => setUploadPartnerId(e.target.value)}
                      required
                      className="w-full px-3 py-2 border border-slate-300 rounded-lg bg-white text-slate-800 outline-none focus:border-slate-600"
                    >
                      {taggedPartners.map(p => (
                        <option key={p.id} value={p.id}>
                          {p.name}
                        </option>
                      ))}
                    </select>
                  )}
                </div>
              ) : (
                <div className="px-3 py-2 rounded-lg bg-slate-50 border border-slate-200 flex items-center justify-between">
                  <span className="text-slate-500">提交单位</span>
                  <span className="font-semibold text-slate-900">{partnerName || partnerId}</span>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    资料类型 <span className="text-rose-500">*</span>
                  </label>
                  <select
                    value={uploadDocType}
                    onChange={e => setUploadDocType(e.target.value as RadiationPartnerDocType)}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg bg-white text-slate-800 outline-none focus:border-slate-600"
                  >
                    <option value="contract">检测服务合同 / 协议</option>
                    <option value="invoice">增值税发票 / 结算票据</option>
                    <option value="dosimetry_report">个人剂量监测正式报告</option>
                    <option value="site_test_report">辐射场所 / 防护屏蔽检测报告</option>
                    <option value="qualification">检测机构资质证书 (CMA/甲级)</option>
                    <option value="other">其他佐证资料</option>
                  </select>
                </div>

                <div>
                  <label className="block font-semibold text-slate-700 mb-1">业务覆盖范畴</label>
                  <select
                    value={uploadServiceScope}
                    onChange={e =>
                      setUploadServiceScope(
                        e.target.value as 'personal_dosimetry' | 'site_radiation_testing' | 'both'
                      )
                    }
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg bg-white text-slate-800 outline-none focus:border-slate-600"
                  >
                    <option value="personal_dosimetry">个人剂量检测</option>
                    <option value="site_radiation_testing">辐射场所检测</option>
                    <option value="both">个人剂量 + 辐射场所综合</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  资料标题 <span className="text-rose-500">*</span>
                </label>
                <input
                  type="text"
                  required
                  value={uploadTitle}
                  onChange={e => setUploadTitle(e.target.value)}
                  placeholder="例如：2026年第四季度放射工作人员个人剂量监测报告"
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-slate-800 outline-none focus:border-slate-600"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">合同号/发票号/报告编号</label>
                  <input
                    type="text"
                    value={uploadDocNo}
                    onChange={e => setUploadDocNo(e.target.value)}
                    placeholder="如 SD-DOS-2026Q4-01"
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg font-mono text-slate-800 outline-none focus:border-slate-600"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">所属年度/监测周期</label>
                  <input
                    type="text"
                    value={uploadPeriodLabel}
                    onChange={e => setUploadPeriodLabel(e.target.value)}
                    placeholder="如 2026-Q4 / 2026年度"
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg text-slate-800 outline-none focus:border-slate-600"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">出具/开票/签署日期</label>
                  <input
                    type="date"
                    value={uploadIssueDate}
                    onChange={e => setUploadIssueDate(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg font-mono text-slate-800 outline-none focus:border-slate-600"
                  />
                </div>
              </div>

              {(uploadDocType === 'contract' || uploadDocType === 'invoice') && (
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    {uploadDocType === 'invoice' ? '发票价税合计金额（元）' : '合同总金额（元）'}
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    value={uploadAmount}
                    onChange={e => setUploadAmount(e.target.value)}
                    placeholder="例如 17125.00"
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg font-mono tabular-nums text-slate-800 outline-none focus:border-slate-600"
                  />
                </div>
              )}

              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  电子附件原件（PDF / 图片 / Word / Excel，≤ 10 MB） <span className="text-rose-500">*</span>
                </label>
                <div className="border border-dashed border-slate-300 rounded-lg p-3.5 bg-slate-50 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div className="min-w-0">
                    {selectedFile ? (
                      <div className="text-slate-800 font-medium truncate">
                        已选择：{selectedFile.name}
                        <span className="text-slate-500 font-mono ml-2">
                          ({formatFileSize(selectedFile.size)})
                        </span>
                      </div>
                    ) : (
                      <div className="text-slate-500">支持盖章 PDF 扫描件、全电发票 PDF、检测报告图片或表格</div>
                    )}
                  </div>
                  <label className="px-3 py-1.5 bg-white border border-slate-300 hover:bg-slate-100 text-slate-700 rounded-md font-medium cursor-pointer whitespace-nowrap shrink-0 text-center">
                    选择文件
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept={ALLOWED_ACCEPT}
                      onChange={handleFileChange}
                      className="hidden"
                    />
                  </label>
                </div>
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">备注说明</label>
                <textarea
                  rows={2}
                  value={uploadNotes}
                  onChange={e => setUploadNotes(e.target.value)}
                  placeholder="补充检测覆盖机房范围、人员批次数量或开票结算说明..."
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-slate-800 outline-none focus:border-slate-600"
                />
              </div>

              <div className="pt-3 border-t border-slate-200 flex items-center justify-end gap-2">
                <button
                  type="button"
                  disabled={uploading}
                  onClick={() => setIsUploadOpen(false)}
                  className="px-4 py-2 border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 rounded-lg font-medium cursor-pointer"
                >
                  取消
                </button>
                <button
                  type="submit"
                  disabled={uploading || (mode === 'radiation_hub' && taggedPartners.length === 0)}
                  className="px-4 py-2 bg-slate-900 hover:bg-slate-800 disabled:opacity-50 text-white rounded-lg font-semibold cursor-pointer"
                >
                  {uploading ? '正在安全上传...' : '确认上传归档'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* 退回补正说明弹窗 */}
      {rejectingDoc && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/45 flex items-center justify-center p-4"
          onClick={() => setRejectingDoc(null)}
        >
          <div
            className="bg-white border border-slate-200 rounded-xl w-full max-w-md p-5 space-y-4 shadow-xl"
            onClick={e => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h4 className="text-sm font-semibold text-slate-900">退回资料补正说明</h4>
              <button
                type="button"
                onClick={() => setRejectingDoc(null)}
                className="text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="text-xs text-slate-600">
              资料：<strong className="text-slate-900">{rejectingDoc.title}</strong>
            </div>
            <textarea
              rows={3}
              value={rejectNote}
              onChange={e => setRejectNote(e.target.value)}
              placeholder="请填写明确退回原因（如发票抬头/税号不符、报告缺少CMA公章等）..."
              className="w-full px-3 py-2 border border-slate-300 rounded-lg text-xs text-slate-800 outline-none focus:border-slate-600"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setRejectingDoc(null)}
                className="px-3.5 py-1.5 border border-slate-200 rounded-lg text-xs text-slate-700 cursor-pointer"
              >
                取消
              </button>
              <button
                type="button"
                disabled={!rejectNote.trim() || submittingReviewId === rejectingDoc.id}
                onClick={() => handleReview(rejectingDoc, 'rejected', rejectNote.trim())}
                className="px-3.5 py-1.5 bg-rose-600 hover:bg-rose-700 disabled:opacity-50 text-white rounded-lg text-xs font-semibold cursor-pointer"
              >
                确认退回
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
