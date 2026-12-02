import React, { useEffect, useMemo, useState } from 'react';
import {
  QrCode,
  Sparkles,
  Printer,
  CheckCircle2,
  AlertTriangle,
  RefreshCw,
  Search,
  FileDown,
  Download,
  ExternalLink,
  Plus,
  CheckSquare,
  Square,
  ShieldCheck,
  Settings,
  Layers
} from 'lucide-react';
import { MedicalEquipment } from '../types';

interface CaoliaoV2Template {
  templateId: string;
  name: string;
  coding: string;
  webUrl: string;
}

interface CaoliaoV2Status {
  configured: boolean;
  connected?: boolean;
  source?: string;
  latencyMs?: number;
  organization?: { id: string; name: string } | null;
  dailyQuota?: {
    qrcode_daily?: { limit: number; used: number; remaining: number };
  } | null;
  batchMax?: number;
  templates: CaoliaoV2Template[];
  error?: string;
}

interface CaoliaoBatchMintPanelProps {
  equipmentList: MedicalEquipment[];
  onOpenQrPrint?: (items: MedicalEquipment[]) => void;
  onOpenAddEquipment?: () => void;
  onOpenSyncSettings?: () => void;
  onEquipmentUpdated?: (updatedItems: MedicalEquipment[]) => void;
}

function hasRealCaoliaoCode(eq: MedicalEquipment): boolean {
  const numericId = /^\d{5,20}$/.test(String(eq.codeId || '').trim());
  const hasUrl = Boolean(eq.caoliaoUrl && /^https?:\/\//i.test(eq.caoliaoUrl));
  return numericId || hasUrl;
}

export const CaoliaoBatchMintPanel: React.FC<CaoliaoBatchMintPanelProps> = ({
  equipmentList,
  onOpenQrPrint,
  onOpenAddEquipment,
  onOpenSyncSettings,
  onEquipmentUpdated
}) => {
  const [v2Status, setV2Status] = useState<CaoliaoV2Status | null>(null);
  const [isLoadingStatus, setIsLoadingStatus] = useState(false);
  const [selectedTemplateId, setSelectedTemplateId] = useState('131886095');

  const [filterMode, setFilterMode] = useState<'uncoded' | 'coded' | 'all'>('uncoded');
  const [keyword, setKeyword] = useState('');
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());

  const [isPrevalidating, setIsPrevalidating] = useState(false);
  const [prevalidateResult, setPrevalidateResult] = useState<any | null>(null);

  const [isMinting, setIsMinting] = useState(false);
  const [mintResult, setMintResult] = useState<any | null>(null);

  const [exportingFormat, setExportingFormat] = useState<'a4_pdf' | 'png_zip' | null>(null);
  const [exportFiles, setExportFiles] = useState<{ url: string; filename?: string }[]>([]);
  const [notice, setNotice] = useState<{ type: 'success' | 'error' | 'info'; text: string } | null>(null);

  const safeParseJsonResponse = async (res: Response) => {
    const rawText = await res.text();
    try {
      return JSON.parse(rawText);
    } catch {
      throw new Error(`服务端返回了非 JSON 响应 (HTTP ${res.status})，请刷新页面或确认后端服务已更新`);
    }
  };

  const fetchV2Status = async () => {
    setIsLoadingStatus(true);
    try {
      const res = await fetch('/api/caoliao/v2/status');
      const json = await safeParseJsonResponse(res);
      if (json.success) {
        setV2Status({
          configured: Boolean(json.configured),
          connected: Boolean(json.connected),
          source: json.source,
          latencyMs: json.latencyMs,
          organization: json.organization || null,
          dailyQuota: json.dailyQuota || null,
          batchMax: json.batchMax || 100,
          templates: Array.isArray(json.templates) ? json.templates : []
        });
      } else {
        setV2Status({
          configured: Boolean(json.configured),
          connected: false,
          templates: [{ templateId: '131886095', name: '医疗设备（默认）', coding: 'qSwF80M', webUrl: '' }],
          error: json.error || '无法连接草料 OpenAPI V2'
        });
      }
    } catch (err: any) {
      setV2Status({
        configured: false,
        connected: false,
        templates: [{ templateId: '131886095', name: '医疗设备（默认）', coding: 'qSwF80M', webUrl: '' }],
        error: err.message || '网络异常'
      });
    } finally {
      setIsLoadingStatus(false);
    }
  };

  useEffect(() => {
    fetchV2Status();
  }, []);

  const uncodedCount = useMemo(
    () => equipmentList.filter((e) => !hasRealCaoliaoCode(e)).length,
    [equipmentList]
  );
  const codedCount = equipmentList.length - uncodedCount;

  const filteredList = useMemo(() => {
    const q = keyword.trim().toLowerCase();
    return equipmentList.filter((eq) => {
      const coded = hasRealCaoliaoCode(eq);
      if (filterMode === 'uncoded' && coded) return false;
      if (filterMode === 'coded' && !coded) return false;
      if (!q) return true;
      return (
        (eq.name || '').toLowerCase().includes(q) ||
        (eq.department || '').toLowerCase().includes(q) ||
        (eq.sn || '').toLowerCase().includes(q) ||
        (eq.assetNo || '').toLowerCase().includes(q) ||
        (eq.model || '').toLowerCase().includes(q) ||
        (eq.codeId || '').toLowerCase().includes(q)
      );
    });
  }, [equipmentList, filterMode, keyword]);

  const visiblePage = useMemo(() => filteredList.slice(0, 60), [filteredList]);

  const selectedEquipments = useMemo(
    () => equipmentList.filter((e) => selectedIds.has(e.id)),
    [equipmentList, selectedIds]
  );

  const selectedUncoded = useMemo(
    () => selectedEquipments.filter((e) => !hasRealCaoliaoCode(e)),
    [selectedEquipments]
  );

  const selectedNumericCodeIds = useMemo(
    () =>
      selectedEquipments
        .map((e) => String(e.codeId || '').trim())
        .filter((id) => /^\d{5,20}$/.test(id)),
    [selectedEquipments]
  );

  const toggleRow = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else {
        if (next.size >= 100) {
          setNotice({ type: 'info', text: '草料单次批量操作上限为 100 台设备。' });
          return prev;
        }
        next.add(id);
      }
      return next;
    });
    setPrevalidateResult(null);
  };

  const handleToggleSelectAllVisible = () => {
    const visibleIds = visiblePage.slice(0, 100).map((e) => e.id);
    const allSelected = visibleIds.length > 0 && visibleIds.every((id) => selectedIds.has(id));
    if (allSelected) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(visibleIds));
    }
    setPrevalidateResult(null);
  };

  const handlePrevalidate = async () => {
    if (selectedEquipments.length === 0) {
      setNotice({ type: 'error', text: '请先在下方勾选需要生码的设备' });
      return;
    }
    setIsPrevalidating(true);
    setNotice(null);
    setPrevalidateResult(null);
    try {
      const res = await fetch('/api/caoliao/v2/prevalidate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          equipmentIds: selectedEquipments.map((e) => e.id),
          templateId: selectedTemplateId
        })
      });
      const json = await safeParseJsonResponse(res);
      if (!res.ok || !json.success) {
        setNotice({ type: 'error', text: json.error || '预校验未通过' });
        return;
      }
      setPrevalidateResult(json.data);
      setNotice({
        type: 'success',
        text: `预校验通过（未产生任何写入）：共 ${selectedEquipments.length} 台设备已对齐「${json.data.templateName}」模板字段，可直接点击「正式生码并回绑」。`
      });
    } catch (err: any) {
      setNotice({ type: 'error', text: err.message || '预校验请求异常' });
    } finally {
      setIsPrevalidating(false);
    }
  };

  const handleCreateCodes = async (targetItems?: MedicalEquipment[]) => {
    const targets = targetItems || selectedEquipments;
    if (targets.length === 0) {
      setNotice({ type: 'error', text: '请先选择至少 1 台设备执行生码' });
      return;
    }
    setIsMinting(true);
    setNotice(null);
    setMintResult(null);
    setExportFiles([]);
    try {
      const res = await fetch('/api/caoliao/v2/create-codes', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          equipmentIds: targets.map((e) => e.id),
          templateId: selectedTemplateId,
          planId: !targetItems && prevalidateResult?.planId ? prevalidateResult.planId : undefined
        })
      });
      const json = await safeParseJsonResponse(res);
      if (!res.ok || !json.success) {
        setNotice({ type: 'error', text: json.error || '正式生码失败' });
        return;
      }
      setMintResult(json.data);
      setPrevalidateResult(null);
      setNotice({
        type: 'success',
        text: json.message || `已成功生成 ${json.data?.succeededCount || 0} 个草料活码并自动回绑台账！`
      });
      if (onEquipmentUpdated && Array.isArray(json.data?.updatedEquipments)) {
        onEquipmentUpdated(json.data.updatedEquipments);
      }
      window.dispatchEvent(new CustomEvent('medical_equipment_updated'));
      fetchV2Status();
    } catch (err: any) {
      setNotice({ type: 'error', text: err.message || '网络异常，生码失败' });
    } finally {
      setIsMinting(false);
    }
  };

  const handleExportLabels = async (qrcodeIds: string[], format: 'a4_pdf' | 'png_zip') => {
    if (qrcodeIds.length === 0) {
      setNotice({ type: 'error', text: '所选设备暂无有效的草料数字 code_id，请先执行正式生码。' });
      return;
    }
    setExportingFormat(format);
    setNotice(null);
    setExportFiles([]);
    try {
      const res = await fetch('/api/caoliao/v2/labels/export', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ qrcodeIds, format })
      });
      const json = await safeParseJsonResponse(res);
      if (!res.ok || !json.success) {
        setNotice({ type: 'error', text: json.error || '草料官方标牌导出失败' });
        return;
      }
      const files = Array.isArray(json.data?.files) ? json.data.files : [];
      setExportFiles(files);
      setNotice({
        type: 'success',
        text: json.message || `已生成 ${qrcodeIds.length} 张草料官方标牌，可直接下载打印贴码。`
      });
      if (files[0]?.url) {
        const a = document.createElement('a');
        a.href = files[0].url;
        a.target = '_blank';
        a.rel = 'noopener noreferrer';
        if (files[0].filename) a.download = files[0].filename;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
      }
    } catch (err: any) {
      setNotice({ type: 'error', text: err.message || '导出官方标牌请求异常' });
    } finally {
      setExportingFormat(null);
    }
  };

  const qDaily = v2Status?.dailyQuota?.qrcode_daily;

  return (
    <div className="space-y-5">
      {/* 顶部 OpenAPI V2 状态与生码模板控制条 */}
      <div className="bg-white rounded-xl border border-slate-200 p-4 sm:p-5 shadow-2xs space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 border-b border-slate-100 pb-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="p-1.5 rounded-lg bg-emerald-50 text-emerald-700 border border-emerald-200">
                <Sparkles className="w-4 h-4" />
              </span>
              <h2 className="text-base font-bold text-slate-900">
                新建生码与打印贴码工作台（草料 OpenAPI V2）
              </h2>
              {v2Status?.connected ? (
                <span className="px-2 py-0.5 rounded-full text-[11px] font-bold bg-emerald-100 text-emerald-800 border border-emerald-200">
                  已直连 · {v2Status.organization?.name || '五莲县人民医院'} ({v2Status.latencyMs}ms)
                </span>
              ) : (
                <span className="px-2 py-0.5 rounded-full text-[11px] font-bold bg-amber-100 text-amber-800 border border-amber-200">
                  {v2Status?.configured ? '连接异常' : '待配置 V2 密钥'}
                </span>
              )}
            </div>
            <p className="text-xs text-slate-500">
              在本系统直接完成「新设备建档 → 草料云端正式生码 → 自动回绑 code_id → 打印标牌 → 人工贴码」，无需再切到草料后台导入 Excel。
            </p>
          </div>

          <div className="flex items-center gap-2 flex-wrap shrink-0">
            {onOpenAddEquipment && (
              <button
                type="button"
                onClick={onOpenAddEquipment}
                className="px-3.5 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold inline-flex items-center gap-1.5 shadow-xs cursor-pointer transition"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>新建单台设备并生码</span>
              </button>
            )}
            <button
              type="button"
              onClick={fetchV2Status}
              disabled={isLoadingStatus}
              className="px-3 py-2 rounded-lg bg-white hover:bg-slate-50 text-slate-700 border border-slate-300 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isLoadingStatus ? 'animate-spin text-emerald-600' : ''}`} />
              <span>刷新额度</span>
            </button>
            {onOpenSyncSettings && (
              <button
                type="button"
                onClick={onOpenSyncSettings}
                className="px-3 py-2 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Settings className="w-3.5 h-3.5" />
                <span>配置 API Key</span>
              </button>
            )}
          </div>
        </div>

        {/* 未配置密钥时的清晰引导 */}
        {v2Status && !v2Status.configured && (
          <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-950 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
              <div>
                <strong className="block">尚未检测到草料 OpenAPI V2 密钥</strong>
                <span className="text-amber-800">
                  请在环境变量 <code className="px-1 py-0.5 rounded bg-amber-100 font-mono">CAOLIAO_API_KEY</code> 或「草料同步与分类映射设置」中录入以 <code className="font-mono">clk_</code> 开头的开放平台密钥，即可开启一键建码与官方标牌导出。
                </span>
              </div>
            </div>
            {onOpenSyncSettings && (
              <button
                type="button"
                onClick={onOpenSyncSettings}
                className="px-3 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-700 text-white font-bold shrink-0 cursor-pointer"
              >
                前往录入密钥
              </button>
            )}
          </div>
        )}

        {/* 目标生码模板 + 今日剩余额度 + 台账状态概览 */}
        <div className="grid grid-cols-1 md:grid-cols-4 gap-3 text-xs">
          <div className="md:col-span-2 bg-slate-50 p-3 rounded-xl border border-slate-200 space-y-1">
            <label className="font-bold text-slate-700 flex items-center gap-1.5">
              <Layers className="w-3.5 h-3.5 text-emerald-600" />
              <span>草料目标建码母模板</span>
            </label>
            <select
              value={selectedTemplateId}
              onChange={(e) => {
                setSelectedTemplateId(e.target.value);
                setPrevalidateResult(null);
              }}
              className="w-full px-3 py-1.5 bg-white border border-slate-300 rounded-lg text-xs font-semibold text-slate-900 focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500"
            >
              {(v2Status?.templates?.length
                ? v2Status.templates
                : [{ templateId: '131886095', name: '医疗设备（标准模板）', coding: 'qSwF80M', webUrl: '' }]
              ).map((tpl) => (
                <option key={tpl.templateId} value={tpl.templateId}>
                  {tpl.name}（模板ID: {tpl.templateId}）
                </option>
              ))}
            </select>
          </div>

          <div className="bg-emerald-50/70 p-3 rounded-xl border border-emerald-200 flex flex-col justify-center">
            <span className="text-[11px] text-emerald-800 font-medium">今日草料建码剩余额度</span>
            <div className="text-lg font-mono font-extrabold text-emerald-900 mt-0.5">
              {qDaily ? `${qDaily.remaining.toLocaleString()} / ${qDaily.limit.toLocaleString()}` : '-- / 2,000'}
            </div>
            <span className="text-[10px] text-emerald-700">单批最多 {v2Status?.batchMax || 100} 台</span>
          </div>

          <div className="bg-slate-50 p-3 rounded-xl border border-slate-200 flex flex-col justify-center">
            <span className="text-[11px] text-slate-500 font-medium">全院待生码 / 已生码统计</span>
            <div className="text-lg font-mono font-extrabold text-slate-900 mt-0.5">
              <span className="text-amber-600">{uncodedCount}</span>
              <span className="text-xs font-normal text-slate-400 mx-1">待生码 /</span>
              <span className="text-emerald-700">{codedCount}</span>
              <span className="text-xs font-normal text-slate-400 ml-1">已绑码</span>
            </div>
            <span className="text-[10px] text-slate-500">生码后自动写入台账 code_id</span>
          </div>
        </div>
      </div>

      {/* 提示消息与官方导出下载条 */}
      {notice && (
        <div
          className={`p-3.5 rounded-xl border text-xs flex flex-wrap items-center justify-between gap-3 ${
            notice.type === 'success'
              ? 'bg-emerald-50 border-emerald-300 text-emerald-950'
              : notice.type === 'error'
                ? 'bg-rose-50 border-rose-300 text-rose-950'
                : 'bg-sky-50 border-sky-300 text-sky-950'
          }`}
        >
          <div className="flex items-center gap-2 font-medium">
            {notice.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
            ) : (
              <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
            )}
            <span>{notice.text}</span>
          </div>
          {exportFiles.length > 0 && (
            <div className="flex items-center gap-2 flex-wrap">
              {exportFiles.map((f, i) => (
                <a
                  key={i}
                  href={f.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  download={f.filename}
                  className="px-3 py-1.5 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white font-bold inline-flex items-center gap-1"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>下载 {f.filename || `官方标牌文件 ${i + 1}`}</span>
                </a>
              ))}
            </div>
          )}
        </div>
      )}

      {/* 预校验字段映射预览卡片 */}
      {prevalidateResult && (
        <div className="bg-sky-50/70 border border-sky-200 rounded-xl p-4 space-y-3 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 font-bold text-sky-950">
              <ShieldCheck className="w-4 h-4 text-sky-600" />
              <span>
                云端预校验通过（模板：{prevalidateResult.templateName}，待创建 {prevalidateResult.mappedPreview?.length || 0} 台）
              </span>
              {prevalidateResult.planId && (
                <span className="px-2 py-0.5 rounded bg-white border border-sky-200 font-mono text-[10px] text-sky-800">
                  plan_id 已锁定 30 分钟
                </span>
              )}
            </div>
            <button
              type="button"
              onClick={() => handleCreateCodes()}
              disabled={isMinting}
              className="px-4 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-bold inline-flex items-center gap-1.5 shadow-xs cursor-pointer disabled:opacity-50"
            >
              {isMinting ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5" />}
              <span>确认无误 · 正式生成草料活码</span>
            </button>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-2 max-h-48 overflow-y-auto">
            {(prevalidateResult.mappedPreview || []).slice(0, 6).map((item: any) => (
              <div key={item.itemKey} className="bg-white rounded-lg p-2.5 border border-sky-200/80 space-y-1">
                <div className="font-bold text-slate-900 truncate">{item.codeName}</div>
                <div className="flex flex-wrap gap-1">
                  {(item.fields || []).slice(0, 8).map((f: any) => (
                    <span key={f.fieldId} className="px-1.5 py-0.5 rounded bg-slate-100 text-[10px] text-slate-700">
                      {f.fieldName}: <strong>{f.value}</strong>
                    </span>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* 本次生码成功回执 & 立即打印贴码卡片 */}
      {mintResult && (
        <div className="bg-emerald-50/70 border border-emerald-300 rounded-xl p-4 space-y-3 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0" />
              <div>
                <h3 className="font-bold text-emerald-950 text-sm">
                  草料云端生码完成：成功 {mintResult.succeededCount} 台，已回绑院内台账
                </h3>
                <p className="text-[11px] text-emerald-800">
                  现在可直接打印标牌或导出草料官方 A4 排版 PDF，打印后人工张贴至对应设备机身即可扫码使用。
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2 flex-wrap">
              {onOpenQrPrint && Array.isArray(mintResult.updatedEquipments) && mintResult.updatedEquipments.length > 0 && (
                <button
                  type="button"
                  onClick={() => onOpenQrPrint(mintResult.updatedEquipments)}
                  className="px-3.5 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white font-bold inline-flex items-center gap-1.5 shadow-xs cursor-pointer"
                >
                  <Printer className="w-3.5 h-3.5" />
                  <span>立即打印新生成标牌 ({mintResult.updatedEquipments.length}张)</span>
                </button>
              )}
              <button
                type="button"
                onClick={() =>
                  handleExportLabels(
                    (mintResult.results || []).map((r: any) => r.qrcodeId).filter(Boolean),
                    'a4_pdf'
                  )
                }
                disabled={exportingFormat !== null}
                className="px-3.5 py-1.5 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                {exportingFormat === 'a4_pdf' ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <FileDown className="w-3.5 h-3.5" />}
                <span>导出草料官方 A4 PDF</span>
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2.5">
            {(mintResult.results || []).map((r: any) => (
              <div key={r.itemKey} className="bg-white rounded-lg p-2.5 border border-emerald-200 flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="font-bold text-slate-900 truncate">{r.codeName || r.equipmentId}</div>
                  <div className="text-[11px] font-mono text-emerald-700">
                    {r.status === 'succeeded' ? `code_id: ${r.qrcodeId}` : `失败: ${r.error || '未知错误'}`}
                  </div>
                </div>
                {r.webUrl && (
                  <a
                    href={r.webUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="px-2 py-1 rounded bg-emerald-50 hover:bg-emerald-100 text-emerald-800 font-semibold inline-flex items-center gap-1 shrink-0"
                  >
                    <span>核验</span>
                    <ExternalLink className="w-3 h-3" />
                  </a>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* 设备勾选与批量生码/打印操作列表 */}
      <div className="bg-white rounded-xl border border-slate-200 shadow-2xs overflow-hidden">
        {/* 筛选与批量操作栏 */}
        <div className="p-4 border-b border-slate-200 flex flex-col xl:flex-row xl:items-center justify-between gap-3 bg-slate-50/70">
          <div className="flex items-center gap-2 flex-wrap">
            {[
              { id: 'uncoded' as const, label: `待生码设备 (${uncodedCount})` },
              { id: 'coded' as const, label: `已生码可打印 (${codedCount})` },
              { id: 'all' as const, label: `全部设备 (${equipmentList.length})` }
            ].map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => {
                  setFilterMode(tab.id);
                  setSelectedIds(new Set());
                  setPrevalidateResult(null);
                }}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer ${
                  filterMode === tab.id
                    ? 'bg-emerald-600 text-white shadow-2xs'
                    : 'bg-white text-slate-600 border border-slate-200 hover:bg-slate-100'
                }`}
              >
                {tab.label}
              </button>
            ))}

            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-2.5" />
              <input
                type="text"
                value={keyword}
                onChange={(e) => setKeyword(e.target.value)}
                placeholder="搜设备名、科室、SN、资产号..."
                className="pl-8 pr-3 py-1.5 bg-white border border-slate-300 rounded-lg text-xs w-56 focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500"
              />
            </div>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            <span className="text-xs text-slate-600 font-semibold mr-1">
              已勾选 <strong className="text-emerald-700 font-mono">{selectedIds.size}</strong> 台
            </span>

            <button
              type="button"
              onClick={handlePrevalidate}
              disabled={selectedEquipments.length === 0 || isPrevalidating}
              className="px-3 py-1.5 rounded-lg bg-white hover:bg-sky-50 text-sky-800 border border-sky-300 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-40"
            >
              {isPrevalidating ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <ShieldCheck className="w-3.5 h-3.5" />}
              <span>① 预校验字段</span>
            </button>

            <button
              type="button"
              onClick={() => handleCreateCodes()}
              disabled={selectedEquipments.length === 0 || isMinting}
              className="px-3.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold inline-flex items-center gap-1.5 shadow-xs cursor-pointer disabled:opacity-40"
            >
              {isMinting ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5" />}
              <span>② 正式生码 ({selectedUncoded.length > 0 ? selectedUncoded.length : selectedEquipments.length})</span>
            </button>

            {onOpenQrPrint && (
              <button
                type="button"
                onClick={() => onOpenQrPrint(selectedEquipments)}
                disabled={selectedEquipments.length === 0}
                className="px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-40"
              >
                <Printer className="w-3.5 h-3.5" />
                <span>③ 打印贴码</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => handleExportLabels(selectedNumericCodeIds, 'a4_pdf')}
              disabled={selectedNumericCodeIds.length === 0 || exportingFormat !== null}
              className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-900 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-40"
              title="对已勾选且有草料数字 code_id 的设备导出官方 A4 多标签 PDF"
            >
              {exportingFormat === 'a4_pdf' ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <FileDown className="w-3.5 h-3.5" />}
              <span>导出 A4 PDF ({selectedNumericCodeIds.length})</span>
            </button>
          </div>
        </div>

        {/* 表格内容 */}
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-slate-50 text-slate-600 border-b border-slate-200">
                <th className="py-2.5 px-3 w-10">
                  <button
                    type="button"
                    onClick={handleToggleSelectAllVisible}
                    className="text-slate-500 hover:text-emerald-700 cursor-pointer"
                    title="全选/取消当前页"
                  >
                    {visiblePage.length > 0 && visiblePage.every((e) => selectedIds.has(e.id)) ? (
                      <CheckSquare className="w-4 h-4 text-emerald-600" />
                    ) : (
                      <Square className="w-4 h-4" />
                    )}
                  </button>
                </th>
                <th className="py-2.5 px-3 font-bold">设备名称 / 规格型号</th>
                <th className="py-2.5 px-3 font-bold">使用科室</th>
                <th className="py-2.5 px-3 font-bold">出厂编号 (SN) / 注册证</th>
                <th className="py-2.5 px-3 font-bold">草料活码状态</th>
                <th className="py-2.5 px-3 font-bold text-right">单台快捷操作</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {visiblePage.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-10 text-center text-slate-500">
                    {filterMode === 'uncoded'
                      ? '当前没有待生码设备，所有在册设备均已绑定草料活码！点击右上角「新建单台设备并生码」可登记新设备。'
                      : '未检索到匹配设备，请调整关键词或筛选条件。'}
                  </td>
                </tr>
              ) : (
                visiblePage.map((eq) => {
                  const checked = selectedIds.has(eq.id);
                  const coded = hasRealCaoliaoCode(eq);
                  return (
                    <tr
                      key={eq.id}
                      className={`hover:bg-emerald-50/40 transition ${checked ? 'bg-emerald-50/60' : ''}`}
                    >
                      <td className="py-2.5 px-3">
                        <button
                          type="button"
                          onClick={() => toggleRow(eq.id)}
                          className="text-slate-500 hover:text-emerald-700 cursor-pointer"
                        >
                          {checked ? (
                            <CheckSquare className="w-4 h-4 text-emerald-600" />
                          ) : (
                            <Square className="w-4 h-4" />
                          )}
                        </button>
                      </td>
                      <td className="py-2.5 px-3">
                        <div className="font-bold text-slate-900">{eq.name}</div>
                        <div className="text-[11px] text-slate-500 font-mono">
                          {eq.model || '-'} · {eq.assetNo || eq.id}
                        </div>
                      </td>
                      <td className="py-2.5 px-3 font-medium text-slate-700">
                        {eq.department}
                        {eq.internalNo && (
                          <span className="ml-1.5 px-1.5 py-0.5 rounded bg-amber-50 text-amber-800 border border-amber-200 font-mono text-[10px]">
                            {eq.internalNo}号
                          </span>
                        )}
                      </td>
                      <td className="py-2.5 px-3 font-mono text-[11px] text-slate-600">
                        <div>SN: {eq.sn || '-'}</div>
                        {eq.registrationNo && <div className="text-slate-400">证: {eq.registrationNo}</div>}
                      </td>
                      <td className="py-2.5 px-3">
                        {coded ? (
                          <div className="space-y-0.5">
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 text-[10px] font-bold">
                              <CheckCircle2 className="w-3 h-3" />
                              <span>已生码 · {eq.codeId}</span>
                            </span>
                            {eq.caoliaoUrl && (
                              <a
                                href={eq.caoliaoUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="block text-[10px] text-emerald-700 hover:underline font-mono truncate max-w-[180px]"
                              >
                                {eq.caoliaoUrl}
                              </a>
                            )}
                          </div>
                        ) : (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 text-[10px] font-bold">
                            <QrCode className="w-3 h-3" />
                            <span>待生码</span>
                          </span>
                        )}
                      </td>
                      <td className="py-2.5 px-3 text-right">
                        <div className="inline-flex items-center gap-1.5">
                          {!coded && (
                            <button
                              type="button"
                              onClick={() => handleCreateCodes([eq])}
                              disabled={isMinting}
                              className="px-2.5 py-1 rounded-md bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer disabled:opacity-40"
                            >
                              <Sparkles className="w-3 h-3" />
                              <span>生码</span>
                            </button>
                          )}
                          {onOpenQrPrint && (
                            <button
                              type="button"
                              onClick={() => onOpenQrPrint([eq])}
                              className="px-2.5 py-1 rounded-md bg-white hover:bg-blue-50 text-blue-700 border border-blue-200 text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
                            >
                              <Printer className="w-3 h-3" />
                              <span>打印贴码</span>
                            </button>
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

        {filteredList.length > 60 && (
          <div className="px-4 py-2.5 bg-slate-50 border-t border-slate-200 text-[11px] text-slate-500">
            当前筛选共 {filteredList.length} 台设备，已展示前 60 台；可通过上方搜索框精准定位科室或设备名称后勾选批量生码。
          </div>
        )}
      </div>
    </div>
  );
};
