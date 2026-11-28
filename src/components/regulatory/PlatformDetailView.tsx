import React, { useState, useEffect, useCallback } from 'react';
import {
  ArrowLeft,
  ExternalLink,
  Copy,
  Check,
  Eye,
  EyeOff,
  Edit2,
  Clock,
  FileText,
  Globe,
  Package,
  MapPin,
  Phone,
  Upload,
  Download,
  RefreshCw,
  Search,
  Calendar,
  User,
  Paperclip,
  AlertCircle,
  X,
  Trash2,
  CheckCircle2,
  Building2,
  BookOpen,
  Radar
} from 'lucide-react';
import {
  RegulatoryPlatform,
  RegulatoryDocument,
  PlatformAccessLog,
  RegulatoryAttachment,
  MailingTrackingInfo,
  RegulatoryWebNewsResult
} from '../../types/regulatoryPlatformTypes';
import {
  extractMailingDefaultsFromRemarks,
  isSafeHttpUrl
} from '../../utils/regulatoryPlatformHelpers';

type DetailTab = 'events' | 'documents' | 'live_news';

interface PlatformDetailViewProps {
  platform: RegulatoryPlatform;
  documents: RegulatoryDocument[];
  logs: PlatformAccessLog[];
  cachedNews?: RegulatoryWebNewsResult | null;
  onCacheNews: (platformId: number, result: RegulatoryWebNewsResult) => void;
  onBack: () => void;
  onEditPlatform: (plat: RegulatoryPlatform) => void;
  onOpenNewLog: (platformId: number, defaultMailingMode?: boolean) => void;
  onOpenNewDoc: (platformId: number, defaultCategory?: RegulatoryDocument['docCategory']) => void;
  onUpdateLogMailingStatus: (
    logId: string,
    nextMailingStatus: MailingTrackingInfo['mailingStatus']
  ) => void;
  onDeleteDoc: (docId: string) => void;
  onToast: (msg: string) => void;
}

const MAILING_STEPS: MailingTrackingInfo['mailingStatus'][] = [
  '待邮寄',
  '已寄出',
  '窗口已签收',
  '审批通过'
];

export const PlatformDetailView: React.FC<PlatformDetailViewProps> = ({
  platform,
  documents,
  logs,
  cachedNews,
  onCacheNews,
  onBack,
  onEditPlatform,
  onOpenNewLog,
  onOpenNewDoc,
  onUpdateLogMailingStatus,
  onDeleteDoc,
  onToast
}) => {
  const [activeTab, setActiveTab] = useState<DetailTab>('events');
  const [showPassword, setShowPassword] = useState<boolean>(false);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [docCategoryFilter, setDocCategoryFilter] = useState<string>('all');
  const [confirmDeleteDocId, setConfirmDeleteDocId] = useState<string | null>(null);

  // Attachment inline preview modal
  const [previewAttachment, setPreviewAttachment] = useState<RegulatoryAttachment | null>(null);

  // Live web regulatory updates state
  const [newsResult, setNewsResult] = useState<RegulatoryWebNewsResult | null>(cachedNews || null);
  const [isLoadingNews, setIsLoadingNews] = useState<boolean>(false);
  const [newsError, setNewsError] = useState<string | null>(null);
  const [customNewsQuery, setCustomNewsQuery] = useState<string>('');
  const [hasAutoFetchedForId, setHasAutoFetchedForId] = useState<number | null>(
    cachedNews ? platform.id : null
  );

  useEffect(() => {
    setNewsResult(cachedNews || null);
    setHasAutoFetchedForId(cachedNews ? platform.id : null);
    setNewsError(null);
    setCustomNewsQuery('');
    setConfirmDeleteDocId(null);
  }, [platform.id, cachedNews]);

  const copyText = (text: string, label: string, keyId: string) => {
    if (!text) return;
    navigator.clipboard?.writeText(text);
    setCopiedKey(keyId);
    onToast(`已复制${label}`);
    setTimeout(() => setCopiedKey(null), 1800);
  };

  const fetchLiveUpdates = useCallback(
    async (keyword?: string) => {
      setIsLoadingNews(true);
      setNewsError(null);
      try {
        const resp = await fetch('/api/regulatory/live-updates', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            platformId: platform.id,
            platformName: platform.platformName,
            managingAuthority: platform.managingAuthority,
            superiorMinistry: platform.superiorMinistry,
            category: platform.category,
            customQuery: (keyword ?? customNewsQuery).trim()
          })
        });
        const payload = await resp.json().catch(() => null);
        if (!resp.ok || !payload?.success || !payload?.data) {
          throw new Error(payload?.error || `检索失败 (HTTP ${resp.status})`);
        }
        const data = payload.data as RegulatoryWebNewsResult;
        setNewsResult(data);
        onCacheNews(platform.id, data);
      } catch (err: any) {
        setNewsError(err?.message || '全网政策动态检索暂时失败，请稍后重试。');
      } finally {
        setIsLoadingNews(false);
      }
    },
    [platform, customNewsQuery, onCacheNews]
  );

  // Auto-fetch live updates when user enters the "全网监管动态" tab for the first time
  useEffect(() => {
    if (activeTab === 'live_news' && hasAutoFetchedForId !== platform.id && !isLoadingNews) {
      setHasAutoFetchedForId(platform.id);
      fetchLiveUpdates('');
    }
  }, [activeTab, hasAutoFetchedForId, platform.id, isLoadingNews, fetchLiveUpdates]);

  const mailingDefaults = extractMailingDefaultsFromRemarks(platform.remarks);
  const retainedPaperCount = documents.filter(
    d => d.mailingCopyFlag || d.docCategory === '纸质申报留存件' || Boolean(d.attachment)
  ).length;
  const mailingEventsCount = logs.filter(l => l.mailingInfo?.requiresMailing).length;

  const filteredDocs = documents.filter(d => {
    if (docCategoryFilter === 'all') return true;
    return d.docCategory === docCategoryFilter;
  });

  const handleDownloadAttachment = (att: RegulatoryAttachment) => {
    const downloadUrl = `${att.url}${att.url.includes('?') ? '&' : '?'}download=1`;
    const link = document.createElement('a');
    link.href = downloadUrl;
    link.setAttribute('download', att.fileName);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    onToast(`正在下载留存件：${att.fileName}`);
  };

  return (
    <div className="space-y-5">
      {/* Top Breadcrumb & Primary Action Header */}
      <div className="bg-white rounded-xl border border-slate-200 px-5 py-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="min-w-0">
          <div className="flex items-center space-x-2 text-xs text-slate-500 mb-1.5">
            <button
              type="button"
              onClick={onBack}
              className="inline-flex items-center space-x-1 text-blue-600 hover:text-blue-800 font-semibold transition-colors whitespace-nowrap shrink-0"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>返回监管平台总台账</span>
            </button>
            <span className="text-slate-300">/</span>
            <span className="truncate">{platform.superiorMinistry || '主管部门'}</span>
            <span className="text-slate-300">/</span>
            <span className="text-slate-700 font-medium truncate">档案 #{platform.id}</span>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <h2 className="text-xl font-bold text-slate-900 tracking-tight">
              {platform.platformName}
            </h2>
            <span
              className={`text-xs px-2 py-0.5 rounded font-semibold border ${
                platform.systemLevel === '国家级'
                  ? 'bg-rose-50 text-rose-700 border-rose-200'
                  : platform.systemLevel === '省级'
                  ? 'bg-blue-50 text-blue-700 border-blue-200'
                  : 'bg-emerald-50 text-emerald-700 border-emerald-200'
              }`}
            >
              {platform.systemLevel}
            </span>
          </div>

          <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-500">
            <span className="inline-flex items-center space-x-1">
              <Building2 className="w-3.5 h-3.5 text-slate-400" />
              <span>管理机关：{platform.managingAuthority || platform.superiorMinistry}</span>
            </span>
            {platform.affiliationRelation && (
              <>
                <span className="text-slate-300">·</span>
                <span>隶属关系：{platform.affiliationRelation}</span>
              </>
            )}
            <span className="text-slate-300">·</span>
            <span className="font-mono tabular-nums">
              最近登录：{platform.lastLoginDate || '暂无记录'}
            </span>
          </div>
        </div>

        {/* Action Buttons */}
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {isSafeHttpUrl(platform.url) && (
            <a
              href={platform.url}
              target="_blank"
              rel="noopener noreferrer"
              className="px-3.5 py-2 bg-slate-900 hover:bg-slate-800 text-white rounded-lg text-xs font-semibold inline-flex items-center space-x-1.5 transition-colors whitespace-nowrap shrink-0"
            >
              <ExternalLink className="w-3.5 h-3.5" />
              <span>直达官网登录</span>
            </a>
          )}
          <button
            type="button"
            onClick={() => onOpenNewLog(platform.id, true)}
            className="px-3.5 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-lg text-xs font-semibold inline-flex items-center space-x-1.5 transition-colors whitespace-nowrap shrink-0"
          >
            <Package className="w-3.5 h-3.5" />
            <span>登记申报与纸质邮寄</span>
          </button>
          <button
            type="button"
            onClick={() => onOpenNewDoc(platform.id, '纸质申报留存件')}
            className="px-3.5 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-xs font-semibold inline-flex items-center space-x-1.5 transition-colors whitespace-nowrap shrink-0"
          >
            <Upload className="w-3.5 h-3.5" />
            <span>上传留存材料</span>
          </button>
          <button
            type="button"
            onClick={() => onEditPlatform(platform)}
            className="px-3 py-2 bg-white hover:bg-slate-50 text-slate-700 border border-slate-300 rounded-lg text-xs font-medium inline-flex items-center space-x-1.5 transition-colors whitespace-nowrap shrink-0"
          >
            <Edit2 className="w-3.5 h-3.5" />
            <span>编辑档案</span>
          </button>
        </div>
      </div>

      {/* Unified Profile, Mailing Window & Credential Strip */}
      <div className="bg-white rounded-xl border border-slate-200 p-5 grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Left: Remarks, Mailing Window & Stats */}
        <div className="lg:col-span-7 flex flex-col justify-between space-y-4">
          <div className="space-y-3">
            <div className="text-xs font-semibold text-slate-500 uppercase tracking-wider">
              办事指南与线下窗口联络信息
            </div>
            <p className="text-sm text-slate-700 leading-relaxed">
              {platform.remarks || '暂无特别备注说明，可点击右上角「编辑档案」补充窗口地址与办事流程。'}
            </p>

            {mailingDefaults.hasMailingCue && (
              <div className="rounded-lg bg-amber-50/70 border border-amber-200 p-3 space-y-2 text-xs">
                <div className="font-semibold text-amber-900 flex items-center space-x-1.5">
                  <Package className="w-3.5 h-3.5 text-amber-700" />
                  <span>纸质审批材料邮寄收件信息（登记事件时自动带入）</span>
                </div>
                <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-amber-950">
                  {mailingDefaults.recipientAddress && (
                    <div className="inline-flex items-center space-x-1.5">
                      <MapPin className="w-3.5 h-3.5 text-amber-700 shrink-0" />
                      <span>{mailingDefaults.recipientAddress}</span>
                      <button
                        type="button"
                        onClick={() =>
                          copyText(mailingDefaults.recipientAddress, '邮寄地址', 'mail-addr')
                        }
                        className="text-amber-700 hover:text-amber-900 p-0.5"
                        title="复制邮寄地址"
                      >
                        {copiedKey === 'mail-addr' ? (
                          <Check className="w-3.5 h-3.5 text-emerald-600" />
                        ) : (
                          <Copy className="w-3.5 h-3.5" />
                        )}
                      </button>
                    </div>
                  )}
                  {mailingDefaults.recipientWindow && (
                    <span className="font-medium">收件人：{mailingDefaults.recipientWindow}</span>
                  )}
                  {mailingDefaults.recipientPhone && (
                    <div className="inline-flex items-center space-x-1.5 font-mono">
                      <Phone className="w-3.5 h-3.5 text-amber-700 shrink-0" />
                      <span>{mailingDefaults.recipientPhone}</span>
                      <button
                        type="button"
                        onClick={() =>
                          copyText(mailingDefaults.recipientPhone, '窗口电话', 'mail-phone')
                        }
                        className="text-amber-700 hover:text-amber-900 p-0.5"
                        title="复制联系电话"
                      >
                        {copiedKey === 'mail-phone' ? (
                          <Check className="w-3.5 h-3.5 text-emerald-600" />
                        ) : (
                          <Copy className="w-3.5 h-3.5" />
                        )}
                      </button>
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>

          {/* Flat Key Metrics Strip */}
          <div className="grid grid-cols-3 gap-3 pt-3 border-t border-slate-100">
            <div>
              <div className="text-[11px] text-slate-500">申报与经办记录</div>
              <div className="text-lg font-bold font-mono tabular-nums text-slate-900 mt-0.5">
                {logs.length}
                <span className="text-xs font-normal text-slate-400 ml-1">
                  条{mailingEventsCount > 0 ? `（含邮寄 ${mailingEventsCount}）` : ''}
                </span>
              </div>
            </div>
            <div>
              <div className="text-[11px] text-slate-500">部门文件与证照</div>
              <div className="text-lg font-bold font-mono tabular-nums text-slate-900 mt-0.5">
                {documents.length}
                <span className="text-xs font-normal text-slate-400 ml-1">份</span>
              </div>
            </div>
            <div>
              <div className="text-[11px] text-slate-500">电子留存扫描件</div>
              <div className="text-lg font-bold font-mono tabular-nums text-emerald-700 mt-0.5">
                {retainedPaperCount}
                <span className="text-xs font-normal text-slate-400 ml-1">份</span>
              </div>
            </div>
          </div>
        </div>

        {/* Right: Credentials Vault */}
        <div className="lg:col-span-5 rounded-xl bg-slate-50 border border-slate-200 p-4 space-y-2.5 text-xs">
          <div className="font-semibold text-slate-700 pb-2 border-b border-slate-200/80 flex items-center justify-between">
            <span>平台登录凭证快捷区</span>
            <span className="text-[11px] font-normal text-slate-400">仅供院内经办使用</span>
          </div>

          <div className="flex items-center justify-between gap-2">
            <span className="text-slate-500 shrink-0">登录账号</span>
            <div className="flex items-center space-x-1.5 font-mono min-w-0">
              <span className="font-semibold text-slate-800 truncate select-all">
                {platform.username || '（自主登录）'}
              </span>
              {platform.username && (
                <button
                  type="button"
                  onClick={() => copyText(platform.username, '登录账号', 'vault-user')}
                  className="p-1 rounded hover:bg-slate-200 text-slate-500"
                  title="复制账号"
                >
                  {copiedKey === 'vault-user' ? (
                    <Check className="w-3.5 h-3.5 text-emerald-600" />
                  ) : (
                    <Copy className="w-3.5 h-3.5" />
                  )}
                </button>
              )}
            </div>
          </div>

          <div className="flex items-center justify-between gap-2">
            <span className="text-slate-500 shrink-0">登录密码</span>
            <div className="flex items-center space-x-1 font-mono min-w-0">
              {platform.password ? (
                <>
                  <span className="font-semibold text-slate-800 select-all">
                    {showPassword ? platform.password : '••••••••'}
                  </span>
                  <button
                    type="button"
                    onClick={() => setShowPassword(v => !v)}
                    className="p-1 rounded hover:bg-slate-200 text-slate-500"
                    title={showPassword ? '隐藏密码' : '显示密码'}
                  >
                    {showPassword ? (
                      <EyeOff className="w-3.5 h-3.5 text-blue-600" />
                    ) : (
                      <Eye className="w-3.5 h-3.5" />
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() => copyText(platform.password, '登录密码', 'vault-pwd')}
                    className="p-1 rounded hover:bg-slate-200 text-slate-500"
                    title="复制密码"
                  >
                    {copiedKey === 'vault-pwd' ? (
                      <Check className="w-3.5 h-3.5 text-emerald-600" />
                    ) : (
                      <Copy className="w-3.5 h-3.5" />
                    )}
                  </button>
                </>
              ) : (
                <span className="text-slate-400 italic">（无需固定密码）</span>
              )}
            </div>
          </div>

          <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-200/80">
            <span className="text-slate-500 shrink-0">官方入口</span>
            <div className="flex items-center space-x-1.5 font-mono min-w-0">
              {isSafeHttpUrl(platform.url) ? (
                <>
                  <a
                    href={platform.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-blue-600 hover:underline truncate max-w-[200px]"
                    title={platform.url}
                  >
                    {platform.url.replace(/^https?:\/\//, '')}
                  </a>
                  <button
                    type="button"
                    onClick={() => copyText(platform.url, '官网链接', 'vault-url')}
                    className="p-1 rounded hover:bg-slate-200 text-slate-500 shrink-0"
                    title="复制链接"
                  >
                    {copiedKey === 'vault-url' ? (
                      <Check className="w-3.5 h-3.5 text-emerald-600" />
                    ) : (
                      <Copy className="w-3.5 h-3.5" />
                    )}
                  </button>
                </>
              ) : (
                <span className="text-slate-400">内部政务网 / 未配置链接</span>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Second-Level Sub-Navigation Tabs */}
      <div className="border-b border-slate-200 flex items-center space-x-1 overflow-x-auto">
        <button
          type="button"
          onClick={() => setActiveTab('events')}
          className={`px-4 py-2.5 text-xs font-semibold border-b-2 transition-colors inline-flex items-center space-x-2 whitespace-nowrap shrink-0 ${
            activeTab === 'events'
              ? 'border-blue-600 text-blue-700'
              : 'border-transparent text-slate-500 hover:text-slate-800'
          }`}
        >
          <Clock className="w-4 h-4" />
          <span>申报事件与纸质邮寄追踪 ({logs.length})</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('documents')}
          className={`px-4 py-2.5 text-xs font-semibold border-b-2 transition-colors inline-flex items-center space-x-2 whitespace-nowrap shrink-0 ${
            activeTab === 'documents'
              ? 'border-emerald-600 text-emerald-700'
              : 'border-transparent text-slate-500 hover:text-slate-800'
          }`}
        >
          <BookOpen className="w-4 h-4" />
          <span>主管部门文件与留存材料库 ({documents.length})</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('live_news')}
          className={`px-4 py-2.5 text-xs font-semibold border-b-2 transition-colors inline-flex items-center space-x-2 whitespace-nowrap shrink-0 ${
            activeTab === 'live_news'
              ? 'border-indigo-600 text-indigo-700'
              : 'border-transparent text-slate-500 hover:text-slate-800'
          }`}
        >
          <Radar className="w-4 h-4" />
          <span>全网监管动态与政策雷达</span>
        </button>
      </div>

      {/* ===================================================================== */}
      {/* TAB 1: FILING EVENTS & PAPER MAILING TRACKER                          */}
      {/* ===================================================================== */}
      {activeTab === 'events' && (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3 bg-white px-4 py-3 rounded-xl border border-slate-200">
            <div className="text-xs text-slate-600">
              共记录 <strong className="font-mono text-slate-900">{logs.length}</strong> 次网报/经办事件，其中{' '}
              <strong className="font-mono text-amber-700">{mailingEventsCount}</strong> 次涉及纸质材料邮寄与电子留存
            </div>
            <button
              type="button"
              onClick={() => onOpenNewLog(platform.id, true)}
              className="px-3.5 py-1.5 bg-blue-600 hover:bg-blue-700 text-white rounded-lg text-xs font-semibold inline-flex items-center space-x-1.5 transition-colors whitespace-nowrap shrink-0"
            >
              <Package className="w-3.5 h-3.5" />
              <span>登记本次申报与纸质留存</span>
            </button>
          </div>

          {logs.length === 0 ? (
            <div className="bg-white rounded-xl border border-slate-200 p-10 text-center space-y-2">
              <Clock className="w-8 h-8 text-slate-300 mx-auto" />
              <div className="text-sm font-semibold text-slate-700">该平台尚无申报或邮寄经办记录</div>
              <p className="text-xs text-slate-500">
                点击「登记申报与纸质邮寄」可记录本次网上填报受理号、快递单号并上传纸质材料电子扫描件留底
              </p>
            </div>
          ) : (
            <div className="space-y-3">
              {logs.map(log => {
                const currentMailIdx = log.mailingInfo
                  ? MAILING_STEPS.indexOf(log.mailingInfo.mailingStatus)
                  : -1;

                return (
                  <div
                    key={log.id}
                    className="bg-white rounded-xl border border-slate-200 p-4 space-y-3"
                  >
                    {/* Top Row */}
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="space-y-1 min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2 text-xs">
                          <span className="font-mono font-semibold text-slate-800 tabular-nums">
                            {log.accessTime}
                          </span>
                          <span className="text-slate-300">·</span>
                          <span className="inline-flex items-center space-x-1 text-slate-600">
                            <User className="w-3 h-3 text-slate-400" />
                            <span>
                              {log.operator}（{log.department}）
                            </span>
                          </span>
                          <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-700 font-medium text-[11px]">
                            {log.actionType}
                          </span>
                          {log.resultReceiptNo && (
                            <span className="px-2 py-0.5 rounded bg-blue-50 text-blue-700 border border-blue-200 font-mono text-[11px]">
                              回执号：{log.resultReceiptNo}
                            </span>
                          )}
                        </div>
                        <p className="text-sm font-semibold text-slate-900 leading-snug">
                          {log.businessSummary}
                        </p>
                      </div>

                      <div className="flex items-center space-x-2 shrink-0">
                        {log.nextFollowUpDate && (
                          <span className="inline-flex items-center space-x-1 text-[11px] text-slate-500 font-mono">
                            <Calendar className="w-3.5 h-3.5 text-slate-400" />
                            <span>跟进 {log.nextFollowUpDate}</span>
                          </span>
                        )}
                        <span
                          className={`px-2.5 py-0.5 rounded text-xs font-semibold ${
                            log.status === '办理完成'
                              ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                              : log.status === '审核中'
                              ? 'bg-blue-50 text-blue-700 border border-blue-200'
                              : log.status === '需补充纸质材料'
                              ? 'bg-amber-50 text-amber-800 border border-amber-200'
                              : 'bg-rose-50 text-rose-700 border border-rose-200'
                          }`}
                        >
                          {log.status}
                        </span>
                      </div>
                    </div>

                    {/* Mailing Tracker Sub-panel */}
                    {log.mailingInfo?.requiresMailing && (
                      <div className="rounded-lg bg-slate-50 border border-slate-200 p-3.5 space-y-3 text-xs">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-slate-700">
                            <span className="font-semibold text-slate-900 inline-flex items-center space-x-1.5">
                              <Package className="w-3.5 h-3.5 text-amber-600" />
                              <span>纸质材料邮寄追踪</span>
                            </span>
                            <span>{log.mailingInfo.courierCompany}</span>
                            {log.mailingInfo.trackingNumber && (
                              <span className="inline-flex items-center space-x-1 font-mono bg-white px-2 py-0.5 rounded border border-slate-200">
                                <span>单号：{log.mailingInfo.trackingNumber}</span>
                                <button
                                  type="button"
                                  onClick={() =>
                                    copyText(
                                      log.mailingInfo!.trackingNumber,
                                      '快递单号',
                                      `track-${log.id}`
                                    )
                                  }
                                  className="text-slate-400 hover:text-slate-700"
                                  title="复制快递单号"
                                >
                                  {copiedKey === `track-${log.id}` ? (
                                    <Check className="w-3 h-3 text-emerald-600" />
                                  ) : (
                                    <Copy className="w-3 h-3" />
                                  )}
                                </button>
                              </span>
                            )}
                            {log.mailingInfo.mailDate && (
                              <span className="text-slate-500 font-mono">
                                寄出日期：{log.mailingInfo.mailDate}
                              </span>
                            )}
                          </div>

                          {/* Interactive 4-Step Mailing Progress */}
                          <div className="flex items-center space-x-1">
                            {MAILING_STEPS.map((step, idx) => {
                              const isCompleted = idx <= currentMailIdx;
                              const isCurrent = idx === currentMailIdx;
                              return (
                                <button
                                  key={step}
                                  type="button"
                                  onClick={() => onUpdateLogMailingStatus(log.id, step)}
                                  className={`px-2 py-0.5 rounded text-[11px] font-medium transition-colors whitespace-nowrap ${
                                    isCurrent
                                      ? 'bg-blue-600 text-white'
                                      : isCompleted
                                      ? 'bg-emerald-50 text-emerald-700 border border-emerald-200 hover:bg-emerald-100'
                                      : 'bg-white text-slate-500 border border-slate-200 hover:bg-slate-100'
                                  }`}
                                  title={`点击更新邮寄状态为「${step}」`}
                                >
                                  {step}
                                </button>
                              );
                            })}
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-slate-600">
                          {log.mailingInfo.recipientWindow && (
                            <span>收件窗口：{log.mailingInfo.recipientWindow}</span>
                          )}
                          {log.mailingInfo.recipientPhone && (
                            <span className="font-mono">电话：{log.mailingInfo.recipientPhone}</span>
                          )}
                          {log.mailingInfo.recipientAddress && (
                            <span>地址：{log.mailingInfo.recipientAddress}</span>
                          )}
                        </div>

                        {log.mailingInfo.paperChecklistNote && (
                          <div className="text-[11px] text-slate-600 pt-1.5 border-t border-slate-200/80">
                            <span className="font-semibold text-slate-700">随寄纸质材料清单：</span>
                            {log.mailingInfo.paperChecklistNote}
                          </div>
                        )}
                      </div>
                    )}

                    {/* Retained Electronic Copies */}
                    {log.attachments && log.attachments.length > 0 && (
                      <div className="space-y-1.5">
                        <div className="text-[11px] font-semibold text-slate-500 flex items-center space-x-1">
                          <Paperclip className="w-3.5 h-3.5 text-blue-600" />
                          <span>随本次事件留存的纸质材料电子副本 ({log.attachments.length})</span>
                        </div>
                        <div className="flex flex-wrap gap-2">
                          {log.attachments.map(att => {
                            const canPreview =
                              att.mimeType === 'application/pdf' ||
                              att.mimeType.startsWith('image/');
                            return (
                              <div
                                key={att.id}
                                className="inline-flex items-center space-x-2 px-2.5 py-1.5 rounded-lg bg-blue-50/60 border border-blue-200 text-xs"
                              >
                                <FileText className="w-3.5 h-3.5 text-blue-600 shrink-0" />
                                <span className="font-medium text-slate-800 max-w-[220px] truncate">
                                  {att.fileName}
                                </span>
                                <span className="text-[11px] text-slate-400 font-mono">
                                  {att.fileSize}
                                </span>
                                {canPreview && (
                                  <button
                                    type="button"
                                    onClick={() => setPreviewAttachment(att)}
                                    className="text-blue-700 hover:text-blue-900 font-semibold underline underline-offset-2 whitespace-nowrap"
                                  >
                                    预览
                                  </button>
                                )}
                                <button
                                  type="button"
                                  onClick={() => handleDownloadAttachment(att)}
                                  className="text-slate-600 hover:text-slate-900 inline-flex items-center"
                                  title="下载电子留存件"
                                >
                                  <Download className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    )}

                    {log.remarks && (
                      <div className="text-xs text-slate-500 pt-1">
                        备忘：{log.remarks}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* ===================================================================== */}
      {/* TAB 2: DEPARTMENT DOCUMENTS & RETAINED PAPER FILING ARCHIVE           */}
      {/* ===================================================================== */}
      {activeTab === 'documents' && (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3 bg-white px-4 py-3 rounded-xl border border-slate-200">
            <div className="flex flex-wrap items-center gap-1.5">
              {[
                { id: 'all', label: '全部文件' },
                { id: '纸质申报留存件', label: '纸质申报留存件' },
                { id: '许可证照', label: '许可证照' },
                { id: '批复批文', label: '批复批文' },
                { id: '备案凭证', label: '备案凭证' },
                { id: '检验报告', label: '检验报告' },
                { id: '政策法规', label: '政策法规' }
              ].map(cat => (
                <button
                  key={cat.id}
                  type="button"
                  onClick={() => setDocCategoryFilter(cat.id)}
                  className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
                    docCategoryFilter === cat.id
                      ? 'bg-slate-900 text-white'
                      : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                  }`}
                >
                  {cat.label}
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={() => onOpenNewDoc(platform.id, '纸质申报留存件')}
              className="px-3.5 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-xs font-semibold inline-flex items-center space-x-1.5 transition-colors whitespace-nowrap shrink-0"
            >
              <Upload className="w-3.5 h-3.5" />
              <span>上传文件 / 纸质留存件</span>
            </button>
          </div>

          {filteredDocs.length === 0 ? (
            <div className="bg-white rounded-xl border border-slate-200 p-10 text-center space-y-2">
              <FileText className="w-8 h-8 text-slate-300 mx-auto" />
              <div className="text-sm font-semibold text-slate-700">当前分类下暂无归档文件</div>
              <p className="text-xs text-slate-500">
                可上传该主管部门颁发的证照、批文，或邮寄纸质申报材料时的盖章扫描件副本
              </p>
            </div>
          ) : (
            <div className="space-y-2.5">
              {filteredDocs.map(doc => {
                const hasRealFile = Boolean(doc.attachment?.url);
                const isPreviewable =
                  doc.attachment &&
                  (doc.attachment.mimeType === 'application/pdf' ||
                    doc.attachment.mimeType.startsWith('image/'));

                return (
                  <div
                    key={doc.id}
                    className="bg-white rounded-xl border border-slate-200 p-4 flex flex-col md:flex-row md:items-center justify-between gap-4"
                  >
                    <div className="flex items-start space-x-3 min-w-0 flex-1">
                      <div
                        className={`p-2.5 rounded-lg shrink-0 border ${
                          doc.mailingCopyFlag || doc.docCategory === '纸质申报留存件'
                            ? 'bg-amber-50 text-amber-700 border-amber-200'
                            : doc.fileType === 'pdf'
                            ? 'bg-rose-50 text-rose-600 border-rose-200'
                            : 'bg-blue-50 text-blue-600 border-blue-200'
                        }`}
                      >
                        <FileText className="w-5 h-5" />
                      </div>

                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex flex-wrap items-center gap-2 text-xs">
                          <span
                            className={`px-2 py-0.5 rounded font-semibold text-[11px] ${
                              doc.docCategory === '纸质申报留存件'
                                ? 'bg-amber-100 text-amber-900'
                                : doc.docCategory === '许可证照'
                                ? 'bg-emerald-100 text-emerald-800'
                                : 'bg-slate-100 text-slate-700'
                            }`}
                          >
                            {doc.docCategory}
                          </span>
                          <span className="font-mono text-slate-500 font-medium">
                            {doc.docNumber}
                          </span>
                          {hasRealFile && (
                            <span className="inline-flex items-center space-x-1 text-[11px] text-emerald-700 font-medium">
                              <CheckCircle2 className="w-3 h-3" />
                              <span>已上传电子原件</span>
                            </span>
                          )}
                        </div>

                        <h4 className="text-sm font-bold text-slate-900 leading-snug">
                          {doc.docTitle}
                        </h4>

                        <p className="text-xs text-slate-600 leading-relaxed">{doc.summary}</p>

                        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-500 font-mono">
                          <span>日期：{doc.issueDate}</span>
                          {doc.expiryDate && (
                            <span className="text-emerald-700 font-semibold">
                              有效期至：{doc.expiryDate}
                            </span>
                          )}
                          <span>
                            归档人：{doc.uploader}（{doc.uploadDate}）
                          </span>
                          <span>大小：{doc.fileSize}</span>
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center space-x-2 shrink-0 self-end md:self-center">
                      {hasRealFile && doc.attachment ? (
                        <>
                          {isPreviewable && (
                            <button
                              type="button"
                              onClick={() => setPreviewAttachment(doc.attachment!)}
                              className="px-3 py-1.5 bg-blue-50 hover:bg-blue-100 text-blue-700 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap shrink-0"
                            >
                              在线预览
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => handleDownloadAttachment(doc.attachment!)}
                            className="px-3 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-lg text-xs font-medium inline-flex items-center space-x-1 transition-colors whitespace-nowrap shrink-0"
                          >
                            <Download className="w-3.5 h-3.5" />
                            <span>下载原件</span>
                          </button>
                        </>
                      ) : (
                        <span className="text-[11px] text-slate-400 px-2 py-1 rounded bg-slate-50 border border-slate-200 whitespace-nowrap">
                          台账索引记录（无电子原件）
                        </span>
                      )}

                      {confirmDeleteDocId === doc.id ? (
                        <div className="inline-flex items-center space-x-1">
                          <button
                            type="button"
                            onClick={() => {
                              onDeleteDoc(doc.id);
                              setConfirmDeleteDocId(null);
                            }}
                            className="px-2 py-1 bg-rose-600 text-white rounded text-[11px] font-semibold whitespace-nowrap"
                          >
                            确认删除
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteDocId(null)}
                            className="px-2 py-1 bg-slate-100 text-slate-600 rounded text-[11px] whitespace-nowrap"
                          >
                            取消
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteDocId(doc.id)}
                          className="p-1.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition-colors"
                          title="删除该归档记录"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* ===================================================================== */}
      {/* TAB 3: LIVE WEB REGULATORY NEWS & POLICY RADAR                        */}
      {/* ===================================================================== */}
      {activeTab === 'live_news' && (
        <div className="space-y-4">
          {/* Search & Refresh Control Bar */}
          <div className="bg-white rounded-xl border border-slate-200 p-4 flex flex-col md:flex-row md:items-center justify-between gap-3">
            <div className="flex-1 flex items-center space-x-2">
              <div className="relative flex-1 max-w-lg">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={customNewsQuery}
                  onChange={(e) => setCustomNewsQuery(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !isLoadingNews) {
                      fetchLiveUpdates(customNewsQuery);
                    }
                  }}
                  placeholder={`定向追加关键词检索（如：转让审批、纸质材料邮寄、2026年新规、系统公告）...`}
                  className="w-full pl-9 pr-3 py-2 border border-slate-300 rounded-lg text-xs focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>
              <button
                type="button"
                onClick={() => fetchLiveUpdates(customNewsQuery)}
                disabled={isLoadingNews}
                className="px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg text-xs font-semibold inline-flex items-center space-x-1.5 transition-colors whitespace-nowrap shrink-0 disabled:opacity-60"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${isLoadingNews ? 'animate-spin' : ''}`} />
                <span>{isLoadingNews ? '全网检索中...' : '全网检索最新动态'}</span>
              </button>
            </div>

            {newsResult?.fetchedAt && (
              <div className="text-[11px] text-slate-500 font-mono shrink-0">
                最近检索：{newsResult.fetchedAt}
              </div>
            )}
          </div>

          {/* Error Banner */}
          {newsError && (
            <div className="bg-rose-50 border border-rose-200 rounded-xl p-4 flex items-start justify-between gap-3">
              <div className="flex items-start space-x-2.5 text-xs text-rose-800">
                <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                <div>
                  <div className="font-semibold">未能获取全网实时监管动态</div>
                  <p className="mt-0.5 text-rose-700">{newsError}</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => fetchLiveUpdates(customNewsQuery)}
                className="px-3 py-1.5 bg-white border border-rose-300 text-rose-700 hover:bg-rose-100 rounded-lg text-xs font-semibold whitespace-nowrap shrink-0"
              >
                重新检索
              </button>
            </div>
          )}

          {/* Loading Skeleton */}
          {isLoadingNews && (
            <div className="bg-white rounded-xl border border-slate-200 p-6 space-y-4">
              <div className="flex items-center space-x-2.5 text-xs font-semibold text-indigo-700">
                <RefreshCw className="w-4 h-4 animate-spin" />
                <span>
                  正在全网检索「{platform.managingAuthority || platform.superiorMinistry} ·{' '}
                  {platform.platformName}」近期公开政策、办事指南与系统通知...
                </span>
              </div>
              <div className="space-y-2.5 animate-pulse">
                <div className="h-4 bg-slate-100 rounded w-3/4" />
                <div className="h-4 bg-slate-100 rounded w-5/6" />
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-2">
                  <div className="h-24 bg-slate-100 rounded-lg" />
                  <div className="h-24 bg-slate-100 rounded-lg" />
                </div>
              </div>
            </div>
          )}

          {/* Live Results */}
          {!isLoadingNews && newsResult && (
            <div className="space-y-4">
              {newsResult.notice && (
                <div className="bg-amber-50 border border-amber-200 rounded-xl px-4 py-3 text-xs text-amber-900 flex items-start space-x-2">
                  <AlertCircle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                  <span>{newsResult.notice}</span>
                </div>
              )}

              {/* Overview Card */}
              {newsResult.overview && (
                <div className="bg-white rounded-xl border border-slate-200 p-5 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <div className="text-xs font-semibold text-indigo-700">
                      监管部门近期动态综述
                    </div>
                    <span className="text-[11px] px-2 py-0.5 rounded bg-slate-100 text-slate-600 font-medium">
                      {newsResult.retrievalMode === 'public_rss'
                        ? '全网公开新闻源直连'
                        : 'AI 联网搜索归纳'}
                    </span>
                  </div>
                  <p className="text-sm text-slate-800 leading-relaxed whitespace-pre-line">
                    {newsResult.overview}
                  </p>
                </div>
              )}

              {/* Structured Update Cards */}
              {newsResult.items.length > 0 && (
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
                  {newsResult.items.map((item, idx) => (
                    <div
                      key={`${item.title}-${idx}`}
                      className="bg-white rounded-xl border border-slate-200 p-4 flex flex-col justify-between space-y-2.5"
                    >
                      <div className="space-y-1.5">
                        <div className="flex items-center justify-between gap-2 text-[11px]">
                          <span className="px-2 py-0.5 rounded bg-indigo-50 text-indigo-700 font-semibold border border-indigo-100">
                            {item.category || '监管动态'}
                          </span>
                          <span className="font-mono text-slate-400">
                            {item.dateHint || '近期公开信息'}
                          </span>
                        </div>
                        {item.sourceUrl && isSafeHttpUrl(item.sourceUrl) ? (
                          <a
                            href={item.sourceUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="text-sm font-bold text-slate-900 hover:text-blue-700 leading-snug inline-flex items-start gap-1.5 group transition-colors"
                          >
                            <span>{item.title}</span>
                            <ExternalLink className="w-3.5 h-3.5 text-slate-400 group-hover:text-blue-600 shrink-0 mt-0.5" />
                          </a>
                        ) : (
                          <h4 className="text-sm font-bold text-slate-900 leading-snug">
                            {item.title}
                          </h4>
                        )}
                        <p className="text-xs text-slate-600 leading-relaxed">{item.summary}</p>
                      </div>

                      {item.impactOnHospital && (
                        <div className="pt-2 border-t border-slate-100 text-[11px] text-slate-700">
                          <span className="font-semibold text-slate-900">院内经办参考：</span>
                          {item.impactOnHospital}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}

              {/* Verified Grounded Source Links */}
              <div className="bg-white rounded-xl border border-slate-200 p-4 space-y-2.5">
                <div className="flex items-center justify-between">
                  <div className="text-xs font-semibold text-slate-700 flex items-center space-x-1.5">
                    <Globe className="w-3.5 h-3.5 text-blue-600" />
                    <span>全网公开信息检索来源 ({newsResult.sources.length})</span>
                  </div>
                  <span className="text-[11px] text-slate-400">点击可直达原公开网页核验</span>
                </div>

                {newsResult.sources.length > 0 ? (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                    {newsResult.sources
                      .filter(src => isSafeHttpUrl(src.uri))
                      .map((src, idx) => (
                        <a
                          key={`${src.uri}-${idx}`}
                          href={src.uri}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg bg-slate-50 hover:bg-blue-50/70 border border-slate-200 hover:border-blue-200 transition-colors text-xs group"
                        >
                          <div className="min-w-0">
                            <div className="font-medium text-slate-800 group-hover:text-blue-700 truncate">
                              {src.title}
                            </div>
                            <div className="text-[11px] text-slate-400 font-mono truncate">
                              {src.domain}
                            </div>
                          </div>
                          <ExternalLink className="w-3.5 h-3.5 text-slate-400 group-hover:text-blue-600 shrink-0" />
                        </a>
                      ))}
                  </div>
                ) : (
                  <p className="text-xs text-slate-500">
                    本次检索未返回独立网页来源条目，可尝试补充更具体的部委或文件关键词重新检索。
                  </p>
                )}
              </div>
            </div>
          )}
        </div>
      )}

      {/* ===================================================================== */}
      {/* INLINE ATTACHMENT PREVIEW MODAL (PDF / IMAGE)                         */}
      {/* ===================================================================== */}
      {previewAttachment && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/70 backdrop-blur-xs p-4">
          <div className="bg-white rounded-xl shadow-2xl border border-slate-200 w-full max-w-4xl h-[85vh] flex flex-col overflow-hidden">
            <div className="px-5 py-3.5 bg-slate-900 text-white flex items-center justify-between gap-3 shrink-0">
              <div className="min-w-0">
                <div className="text-sm font-bold truncate">{previewAttachment.fileName}</div>
                <div className="text-[11px] text-slate-300 font-mono">
                  {previewAttachment.fileSize} · 上传时间 {previewAttachment.uploadedAt}
                </div>
              </div>
              <div className="flex items-center space-x-2 shrink-0">
                <button
                  type="button"
                  onClick={() => handleDownloadAttachment(previewAttachment)}
                  className="px-3 py-1.5 bg-white/10 hover:bg-white/20 text-white rounded-lg text-xs font-semibold inline-flex items-center space-x-1.5 whitespace-nowrap"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>下载原件</span>
                </button>
                <button
                  type="button"
                  onClick={() => setPreviewAttachment(null)}
                  className="p-1.5 rounded-lg text-slate-300 hover:text-white hover:bg-white/10"
                  aria-label="关闭预览"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            <div className="flex-1 bg-slate-100 overflow-auto flex items-center justify-center p-4">
              {previewAttachment.mimeType === 'application/pdf' ? (
                <iframe
                  src={previewAttachment.url}
                  title={previewAttachment.fileName}
                  className="w-full h-full rounded-lg border border-slate-200 bg-white"
                />
              ) : previewAttachment.mimeType.startsWith('image/') ? (
                <img
                  src={previewAttachment.url}
                  alt={previewAttachment.fileName}
                  className="max-w-full max-h-full object-contain rounded-lg shadow-sm bg-white"
                />
              ) : (
                <div className="text-center space-y-3">
                  <FileText className="w-10 h-10 text-slate-400 mx-auto" />
                  <p className="text-sm text-slate-700">该格式暂不支持浏览器内嵌预览，请下载查看。</p>
                  <button
                    type="button"
                    onClick={() => handleDownloadAttachment(previewAttachment)}
                    className="px-4 py-2 bg-blue-600 text-white rounded-lg text-xs font-semibold"
                  >
                    下载文件
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
