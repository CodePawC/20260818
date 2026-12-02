import React, { useEffect, useMemo, useRef, useState } from 'react';
import QRCode from 'qrcode';
import {
  X,
  Printer,
  QrCode,
  Building,
  ShieldCheck,
  CheckCircle2,
  AlertTriangle,
  Sparkles,
  Download,
  RefreshCw,
  FileDown,
  ExternalLink,
  Image as ImageIcon
} from 'lucide-react';
import { MedicalEquipment } from '../types';
import { getEquipmentValidityInfo } from '../utils/validityUtils';

interface QrLabelModalProps {
  isOpen: boolean;
  onClose: () => void;
  equipmentList: MedicalEquipment[];
  onEquipmentUpdated?: (updatedItems: MedicalEquipment[]) => void;
  caoliaoTemplateId?: string;
  mintEndpoint?: string;
  mintPayloadKey?: 'equipmentIds' | 'terminalIds';
}

type LabelStyleMode = 'caoliao_mint' | 'caoliao_official' | 'asset_thermal';

function isRealCaoliaoCode(eq: MedicalEquipment): boolean {
  const numericId = /^\d{5,20}$/.test(String(eq.codeId || '').trim());
  const hasUrl = Boolean(eq.caoliaoUrl && /^https?:\/\//i.test(eq.caoliaoUrl));
  return numericId || hasUrl;
}

function getRealNumericCodeId(eq: MedicalEquipment): string | null {
  const c = String(eq.codeId || '').trim();
  return /^\d{5,20}$/.test(c) ? c : null;
}

function escapeHtml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export const QrLabelModal: React.FC<QrLabelModalProps> = ({
  isOpen,
  onClose,
  equipmentList,
  onEquipmentUpdated,
  caoliaoTemplateId = '131886095',
  mintEndpoint = '/api/caoliao/v2/create-codes',
  mintPayloadKey = 'equipmentIds'
}) => {
  const [localList, setLocalList] = useState<MedicalEquipment[]>(equipmentList);
  const [styleMode, setStyleMode] = useState<LabelStyleMode>('caoliao_mint');
  const [qrDataMap, setQrDataMap] = useState<Record<string, string>>({});
  const [officialPreviewMap, setOfficialPreviewMap] = useState<Record<string, string>>({});
  const [isLoadingOfficial, setIsLoadingOfficial] = useState(false);
  const [isMinting, setIsMinting] = useState(false);
  const [exportingFormat, setExportingFormat] = useState<'a4_pdf' | 'png_zip' | null>(null);
  const [statusBanner, setStatusBanner] = useState<{ type: 'success' | 'error' | 'info'; text: string } | null>(null);
  const [exportFiles, setExportFiles] = useState<{ url: string; filename?: string }[]>([]);
  const iframeRef = useRef<HTMLIFrameElement | null>(null);

  useEffect(() => {
    setLocalList(equipmentList);
    setStatusBanner(null);
    setExportFiles([]);
  }, [equipmentList, isOpen]);

  const uncodedDevices = useMemo(
    () => localList.filter((eq) => !isRealCaoliaoCode(eq)),
    [localList]
  );

  const numericCodeIds = useMemo(
    () => localList.map(getRealNumericCodeId).filter((x): x is string => Boolean(x)),
    [localList]
  );

  // 本地生成高清晰度二维码 DataURL（优先真实草料活码链接）
  useEffect(() => {
    if (!isOpen || localList.length === 0) return;
    let cancelled = false;

    const generateAll = async () => {
      const nextMap: Record<string, string> = {};
      for (const eq of localList) {
        const numericId = getRealNumericCodeId(eq);
        const qrPayload =
          eq.caoliaoUrl ||
          (numericId ? `https://cli.im/code/${numericId}` : `ID:${eq.id}|SN:${eq.sn || ''}|DEPT:${eq.department || ''}`);
        try {
          nextMap[eq.id] = await QRCode.toDataURL(qrPayload, {
            width: 300,
            margin: 1,
            errorCorrectionLevel: 'M',
            color: { dark: '#000000', light: '#FFFFFF' }
          });
        } catch {
          nextMap[eq.id] = '';
        }
      }
      if (!cancelled) setQrDataMap(nextMap);
    };

    generateAll();
    return () => {
      cancelled = true;
    };
  }, [isOpen, localList]);

  const safeParseJsonResponse = async (res: Response) => {
    const rawText = await res.text();
    try {
      return JSON.parse(rawText);
    } catch {
      throw new Error(`服务端返回了非 JSON 响应 (HTTP ${res.status})，请刷新页面或联系管理员重启服务`);
    }
  };

  // 当切换到“草料官方渲染原图”时，自动拉取 labels/preview
  const handleLoadOfficialPreviews = async (targetIds?: string[]) => {
    const ids = targetIds || numericCodeIds;
    if (ids.length === 0) {
      setStatusBanner({ type: 'info', text: '当前设备尚未绑定草料数字 code_id，请先点击「一键调用草料正式生码」。' });
      return;
    }
    setIsLoadingOfficial(true);
    try {
      const res = await fetch('/api/caoliao/v2/labels/preview', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ qrcodeIds: ids })
      });
      const json = await safeParseJsonResponse(res);
      if (json.success && Array.isArray(json.data?.items)) {
        const next: Record<string, string> = { ...officialPreviewMap };
        for (const item of json.data.items) {
          if (item.qrcodeId && item.previewUrl) {
            next[item.qrcodeId] = `/api/caoliao/v2/label-image-proxy?url=${encodeURIComponent(item.previewUrl)}`;
          }
        }
        setOfficialPreviewMap(next);
        if (json.data.items.length === 0) {
          setStatusBanner({ type: 'info', text: '草料云端暂未返回官方标牌预览图，可使用「五莲医院草料标准标识」直接打印。' });
        }
      } else {
        setStatusBanner({ type: 'error', text: json.error || '加载草料官方标牌预览失败' });
      }
    } catch (err: any) {
      setStatusBanner({ type: 'error', text: err.message || '网络异常，无法加载草料官方标牌预览' });
    } finally {
      setIsLoadingOfficial(false);
    }
  };

  useEffect(() => {
    if (isOpen && styleMode === 'caoliao_official' && numericCodeIds.length > 0) {
      const missing = numericCodeIds.filter((id) => !officialPreviewMap[id]);
      if (missing.length > 0) {
        handleLoadOfficialPreviews(missing);
      }
    }
  }, [isOpen, styleMode, numericCodeIds.join(',')]);

  if (!isOpen || localList.length === 0) return null;

  // 一键为当前列表中尚未生码的设备调用草料 OpenAPI V2 正式生码
  const handleMintUncodedNow = async () => {
    if (uncodedDevices.length === 0) return;
    setIsMinting(true);
    setStatusBanner(null);
    try {
      const res = await fetch(mintEndpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          [mintPayloadKey]: uncodedDevices.map((e) => e.id),
          templateId: caoliaoTemplateId
        })
      });
      const json = await safeParseJsonResponse(res);
      if (!res.ok || !json.success) {
        setStatusBanner({ type: 'error', text: json.error || '草料正式生码失败，请检查 OpenAPI V2 密钥配置' });
        return;
      }

      const updatedArr: MedicalEquipment[] = Array.isArray(json.data?.updatedEquipments)
        ? json.data.updatedEquipments
        : [];
      const updatedMap = new Map(updatedArr.map((e) => [e.id, e]));

      const nextList = localList.map((eq) => updatedMap.get(eq.id) || eq);
      setLocalList(nextList);

      // 写入随生码返回的官方标牌预览图
      if (Array.isArray(json.data?.labelPreviews) && json.data.labelPreviews.length > 0) {
        const nextPreview: Record<string, string> = { ...officialPreviewMap };
        for (const p of json.data.labelPreviews) {
          if (p.qrcodeId && p.previewUrl) {
            nextPreview[p.qrcodeId] = `/api/caoliao/v2/label-image-proxy?url=${encodeURIComponent(p.previewUrl)}`;
          }
        }
        setOfficialPreviewMap(nextPreview);
      }

      if (onEquipmentUpdated && updatedArr.length > 0) {
        onEquipmentUpdated(updatedArr);
      }
      window.dispatchEvent(new CustomEvent('medical_equipment_updated'));

      setStatusBanner({
        type: 'success',
        text: json.message || `已为 ${updatedArr.length} 台设备正式生成草料活码并回绑台账，现在可直接打印贴码！`
      });
    } catch (err: any) {
      setStatusBanner({ type: 'error', text: err.message || '网络异常，生码请求失败' });
    } finally {
      setIsMinting(false);
    }
  };

  // 导出草料官方 A4 PDF 排版 / PNG 高清包
  const handleExportOfficialLabels = async (format: 'a4_pdf' | 'png_zip') => {
    if (numericCodeIds.length === 0) {
      setStatusBanner({ type: 'error', text: '当前选中设备均无草料数字 code_id，请先点击「一键调用草料正式生码」。' });
      return;
    }
    setExportingFormat(format);
    setStatusBanner(null);
    setExportFiles([]);
    try {
      const res = await fetch('/api/caoliao/v2/labels/export', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          qrcodeIds: numericCodeIds,
          format
        })
      });
      const json = await safeParseJsonResponse(res);
      if (!res.ok || !json.success) {
        setStatusBanner({ type: 'error', text: json.error || '导出草料官方标牌失败' });
        return;
      }
      const files = Array.isArray(json.data?.files) ? json.data.files : [];
      setExportFiles(files);
      setStatusBanner({
        type: 'success',
        text: json.message || `已生成草料官方${format === 'a4_pdf' ? 'A4 排版 PDF' : '高清 PNG 图片包'}，请点击下方链接下载打印。`
      });
      // 自动触发第一个文件下载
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
      setStatusBanner({ type: 'error', text: err.message || '导出官方标牌请求失败' });
    } finally {
      setExportingFormat(null);
    }
  };

  // 使用隐藏同源 iframe 安全直接打印（无 window.open 弹窗拦截，适合热敏标签机与 A4 打印）
  const handlePrintViaIframe = () => {
    const cardsHtml = localList
      .map((eq) => {
        const qrSrc = qrDataMap[eq.id] || '';
        const numericId = getRealNumericCodeId(eq);
        const officialSrc = numericId ? officialPreviewMap[numericId] : '';

        if (styleMode === 'caoliao_official' && officialSrc) {
          return `
            <div class="official-card">
              <img src="${escapeHtml(officialSrc)}" alt="${escapeHtml(eq.name)}" />
            </div>
          `;
        }

        if (styleMode === 'caoliao_mint') {
          return `
            <div class="mint-card">
              <div class="mint-head">
                <div class="emblem">+</div>
                <div class="head-text">
                  <div class="head-title">五莲县人民医院设备管理标识</div>
                  <div class="head-sub">类别：${escapeHtml(eq.category || '医疗器械')}</div>
                </div>
              </div>
              <div class="mint-body">
                <div class="mint-info">
                  <div><span>设备名称：</span><strong>${escapeHtml(eq.name || '-')}</strong></div>
                  <div><span>设备型号：</span><strong>${escapeHtml(eq.model || '-')}</strong></div>
                  <div><span>出厂编号：</span><strong>${escapeHtml(eq.sn || '-')}</strong></div>
                  <div><span>注册证编号：</span><strong>${escapeHtml(eq.registrationNo || '未登记')}</strong></div>
                  <div><span>使用科室：</span><strong>${escapeHtml(eq.department || '-')}</strong></div>
                </div>
                <div class="mint-qr">
                  ${qrSrc ? `<img src="${qrSrc}" alt="QR" />` : ''}
                </div>
              </div>
            </div>
          `;
        }

        // asset_thermal (80x50mm)
        const vInfo = getEquipmentValidityInfo(eq);
        const isCertifiedOverdue = Boolean(vInfo.dualBadge && vInfo.isFilingActive && eq.overdueFiling);
        return `
          <div class="thermal-card ${isCertifiedOverdue ? 'certified' : ''}">
            <div class="thermal-head">
              <span class="hosp">五莲县人民医院 • 医学装备科</span>
              <span class="badge">${isCertifiedOverdue ? '超期准用合格' : '医疗设备标识卡'}</span>
            </div>
            ${
              isCertifiedOverdue && eq.overdueFiling
                ? `<div class="overdue-bar">72h稳定性合格·备案:${escapeHtml(eq.overdueFiling.filingNo)} 至 ${escapeHtml(eq.overdueFiling.validUntil)}</div>`
                : ''
            }
            <div class="thermal-body">
              <div class="thermal-qr">
                ${qrSrc ? `<img src="${qrSrc}" alt="QR" />` : ''}
                <div class="qr-cap">${isRealCaoliaoCode(eq) ? '微信扫码报修' : '院内溯源码'}</div>
              </div>
              <div class="thermal-info">
                <div><b>设备名称:</b> ${escapeHtml(eq.name || '-')}</div>
                <div><b>资产编号:</b> ${escapeHtml(eq.assetNo || eq.id)}</div>
                ${eq.internalNo ? `<div><b>科内编号:</b> ${escapeHtml(eq.internalNo)}</div>` : ''}
                <div><b>规格型号:</b> ${escapeHtml(eq.model || '-')}</div>
                <div><b>使用科室:</b> ${escapeHtml(eq.department || '-')}</div>
                <div><b>出厂编号:</b> ${escapeHtml(eq.sn || '-')}</div>
              </div>
            </div>
            <div class="thermal-foot">
              <span>启用: ${escapeHtml(eq.enableDate || '-')}</span>
              <span>${numericId ? `code_id: ${escapeHtml(numericId)}` : '待绑草料码'}</span>
            </div>
          </div>
        `;
      })
      .join('');

    const htmlDoc = `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8" />
  <title>五莲县人民医院医疗设备标识贴打印</title>
  <style>
    * { box-sizing: border-box; -webkit-print-color-adjust: exact !important; print-color-adjust: exact !important; }
    body { margin: 0; padding: 8mm; font-family: "PingFang SC", "Microsoft YaHei", system-ui, sans-serif; background: #fff; color: #0f172a; }
    .sheet { display: flex; flex-wrap: wrap; gap: 6mm; align-items: flex-start; }
    .official-card { width: 60mm; height: 40mm; border: 0.3mm solid #cbd5e1; break-inside: avoid; page-break-inside: avoid; overflow: hidden; }
    .official-card img { width: 100%; height: 100%; object-fit: contain; display: block; }
    .mint-card { width: 60mm; height: 40mm; border: 0.35mm solid #64748b; border-radius: 2mm; overflow: hidden; display: flex; flex-direction: column; break-inside: avoid; page-break-inside: avoid; }
    .mint-head { height: 12.5mm; background: #fff; padding: 1.5mm 2.5mm; display: flex; align-items: center; gap: 2mm; border-bottom: 0.25mm solid #e2e8f0; }
    .emblem { width: 7.5mm; height: 7.5mm; border-radius: 50%; background: #047857; color: #fff; font-weight: 900; font-size: 14px; display: flex; align-items: center; justify-content: center; flex-shrink: 0; }
    .head-title { font-size: 9.5pt; font-weight: 800; line-height: 1.15; color: #0f172a; }
    .head-sub { font-size: 6.5pt; color: #334155; margin-top: 0.5mm; }
    .mint-body { flex: 1; background: #8BC7B8; padding: 2mm 2.5mm; display: flex; align-items: center; justify-content: space-between; gap: 2mm; }
    .mint-info { flex: 1; min-width: 0; font-size: 6.4pt; line-height: 1.48; color: #0f172a; }
    .mint-info div { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .mint-qr { width: 19.5mm; height: 19.5mm; background: #fff; border-radius: 1.5mm; padding: 1mm; flex-shrink: 0; display: flex; align-items: center; justify-content: center; }
    .mint-qr img { width: 100%; height: 100%; display: block; }
    .thermal-card { width: 80mm; min-height: 50mm; border: 0.6mm solid #0f172a; border-radius: 2mm; padding: 2.5mm; display: flex; flex-direction: column; justify-content: space-between; break-inside: avoid; page-break-inside: avoid; }
    .thermal-card.certified { border-color: #065f46; }
    .thermal-head { display: flex; justify-content: space-between; align-items: center; border-bottom: 0.45mm solid #0f172a; padding-bottom: 1.2mm; margin-bottom: 1.8mm; }
    .thermal-head .hosp { font-size: 8.5pt; font-weight: 800; }
    .thermal-head .badge { font-size: 6.5pt; font-weight: 700; background: #0f172a; color: #fff; padding: 0.5mm 1.5mm; border-radius: 1mm; }
    .thermal-card.certified .badge { background: #065f46; }
    .overdue-bar { background: #ecfdf5; border: 0.25mm solid #10b981; color: #064e3b; font-size: 6pt; font-weight: 700; padding: 0.8mm 1.5mm; border-radius: 1mm; margin-bottom: 1.5mm; }
    .thermal-body { display: flex; gap: 2.5mm; align-items: center; }
    .thermal-qr { width: 21mm; text-align: center; flex-shrink: 0; border: 0.25mm solid #cbd5e1; border-radius: 1mm; padding: 1mm; }
    .thermal-qr img { width: 18mm; height: 18mm; display: block; margin: 0 auto; }
    .qr-cap { font-size: 5.8pt; font-weight: 700; margin-top: 0.5mm; }
    .thermal-info { flex: 1; min-width: 0; font-size: 6.8pt; line-height: 1.42; }
    .thermal-info div { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .thermal-foot { margin-top: 1.5mm; padding-top: 1mm; border-top: 0.25mm dashed #94a3b8; font-size: 6pt; color: #475569; display: flex; justify-content: space-between; }
    @media print {
      body { padding: 4mm; }
    }
  </style>
</head>
<body>
  <div class="sheet">${cardsHtml}</div>
</body>
</html>`;

    let iframe = iframeRef.current;
    if (!iframe) {
      iframe = document.createElement('iframe');
      iframe.style.position = 'fixed';
      iframe.style.right = '0';
      iframe.style.bottom = '0';
      iframe.style.width = '0';
      iframe.style.height = '0';
      iframe.style.border = '0';
      document.body.appendChild(iframe);
      iframeRef.current = iframe;
    }

    const doc = iframe.contentWindow?.document;
    if (!doc || !iframe.contentWindow) return;
    doc.open();
    doc.write(htmlDoc);
    doc.close();

    const win = iframe.contentWindow;
    setTimeout(() => {
      win.focus();
      win.print();
    }, 350);
  };

  useEffect(() => {
    return () => {
      if (iframeRef.current && iframeRef.current.parentNode) {
        iframeRef.current.parentNode.removeChild(iframeRef.current);
        iframeRef.current = null;
      }
    };
  }, []);

  return (
    <div className="apple-modal-backdrop" onClick={onClose}>
      <div
        className="apple-modal-panel apple-modal-lg"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="apple-modal-header">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-xl bg-emerald-50 text-emerald-700 border border-emerald-200 flex items-center justify-center shrink-0">
              <QrCode className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h3 className="font-semibold text-[var(--app-text)] text-[0.95rem] tracking-[-0.015em] truncate">
                设备生码与贴码标牌打印 ({localList.length} 台)
              </h3>
              <p className="text-[11px] text-slate-500 truncate">
                已绑定真实草料活码 {localList.length - uncodedDevices.length} 台 · 待生码 {uncodedDevices.length} 台
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="apple-close-btn"
            aria-label="关闭"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* 未生码提醒与一键生码条 */}
        {uncodedDevices.length > 0 && (
          <div className="px-6 py-3 bg-amber-50 border-b border-amber-200 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2 text-xs text-amber-950">
              <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
              <span>
                检测到 <strong>{uncodedDevices.length} 台</strong>设备尚未生成草料云端活码（当前仅显示院内编号码，微信扫码无法进入草料报修页）。
              </span>
            </div>
            <button
              type="button"
              onClick={handleMintUncodedNow}
              disabled={isMinting}
              className="px-3.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold flex items-center gap-1.5 shadow-xs transition cursor-pointer disabled:opacity-50 shrink-0"
            >
              {isMinting ? (
                <RefreshCw className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Sparkles className="w-3.5 h-3.5" />
              )}
              <span>{isMinting ? '正在调用草料生码...' : `一键调用草料正式生码 (${uncodedDevices.length}台)`}</span>
            </button>
          </div>
        )}

        {/* 状态通知与导出文件下载链接 */}
        {statusBanner && (
          <div
            className={`px-6 py-2.5 border-b text-xs flex flex-wrap items-center justify-between gap-2 ${
              statusBanner.type === 'success'
                ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                : statusBanner.type === 'error'
                  ? 'bg-rose-50 border-rose-200 text-rose-900'
                  : 'bg-sky-50 border-sky-200 text-sky-900'
            }`}
          >
            <div className="flex items-center gap-2 font-medium">
              {statusBanner.type === 'success' ? (
                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
              ) : (
                <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
              )}
              <span>{statusBanner.text}</span>
            </div>
            {exportFiles.length > 0 && (
              <div className="flex items-center gap-2 flex-wrap">
                {exportFiles.map((f, idx) => (
                  <a
                    key={idx}
                    href={f.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    download={f.filename}
                    className="px-2.5 py-1 rounded bg-emerald-700 hover:bg-emerald-800 text-white font-bold inline-flex items-center gap-1"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>下载 {f.filename || `标牌文件 ${idx + 1}`}</span>
                  </a>
                ))}
              </div>
            )}
          </div>
        )}

        {/* 工具栏：标牌版式切换 + 官方导出 + 直接打印 */}
        <div className="px-6 py-2.5 bg-slate-100/80 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2.5 text-xs">
          <div className="inline-flex bg-white p-0.5 rounded-lg border border-slate-200 shadow-2xs">
            <button
              type="button"
              onClick={() => setStyleMode('caoliao_mint')}
              className={`px-2.5 py-1 rounded-md font-semibold transition cursor-pointer ${
                styleMode === 'caoliao_mint'
                  ? 'bg-emerald-700 text-white'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              五莲医院草料绿标 (60×40mm)
            </button>
            <button
              type="button"
              onClick={() => setStyleMode('caoliao_official')}
              className={`px-2.5 py-1 rounded-md font-semibold transition cursor-pointer inline-flex items-center gap-1 ${
                styleMode === 'caoliao_official'
                  ? 'bg-emerald-700 text-white'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <ImageIcon className="w-3 h-3" />
              <span>草料云端原图</span>
            </button>
            <button
              type="button"
              onClick={() => setStyleMode('asset_thermal')}
              className={`px-2.5 py-1 rounded-md font-semibold transition cursor-pointer ${
                styleMode === 'asset_thermal'
                  ? 'bg-slate-900 text-white'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              热敏黑白标贴 (80×50mm)
            </button>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            {numericCodeIds.length > 0 && (
              <>
                <button
                  type="button"
                  onClick={() => handleExportOfficialLabels('a4_pdf')}
                  disabled={exportingFormat !== null}
                  className="px-3 py-1.5 bg-white hover:bg-emerald-50 text-emerald-800 border border-emerald-300 rounded-lg text-xs font-semibold transition inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                  title="调用草料 OpenAPI V2 导出 A4 多标签排版 PDF，打印裁剪后人工贴码"
                >
                  {exportingFormat === 'a4_pdf' ? (
                    <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <FileDown className="w-3.5 h-3.5" />
                  )}
                  <span>导出草料 A4 PDF</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleExportOfficialLabels('png_zip')}
                  disabled={exportingFormat !== null}
                  className="px-3 py-1.5 bg-white hover:bg-slate-50 text-slate-700 border border-slate-300 rounded-lg text-xs font-semibold transition inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                  title="导出每台设备独立高清 PNG 标签图片包，适合标签打印机"
                >
                  {exportingFormat === 'png_zip' ? (
                    <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Download className="w-3.5 h-3.5" />
                  )}
                  <span>导出 PNG 包</span>
                </button>
              </>
            )}

            <button
              type="button"
              onClick={handlePrintViaIframe}
              className="px-4 py-1.5 bg-blue-600 hover:bg-blue-700 text-white rounded-lg text-xs font-bold transition inline-flex items-center gap-1.5 shadow-xs cursor-pointer"
            >
              <Printer className="w-4 h-4" />
              <span>直接打印贴码</span>
            </button>
          </div>
        </div>

        {/* Labels Preview Grid */}
        <div className="p-6 overflow-y-auto flex-1 bg-slate-50/60">
          {styleMode === 'caoliao_official' && isLoadingOfficial && (
            <div className="mb-4 px-4 py-3 bg-white rounded-xl border border-slate-200 text-xs text-slate-600 flex items-center gap-2">
              <RefreshCw className="w-4 h-4 animate-spin text-emerald-600" />
              <span>正在从草料开放平台实时拉取五莲县人民医院官方标牌原图...</span>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 justify-items-center">
            {localList.map((eq) => {
              const qrSrc = qrDataMap[eq.id] || '';
              const numericId = getRealNumericCodeId(eq);
              const hasRealCode = isRealCaoliaoCode(eq);
              const officialSrc = numericId ? officialPreviewMap[numericId] : '';
              const vInfo = getEquipmentValidityInfo(eq);
              const isCertifiedOverdue = Boolean(vInfo.dualBadge && vInfo.isFilingActive && eq.overdueFiling);

              if (styleMode === 'caoliao_official') {
                return (
                  <div
                    key={eq.id}
                    className="bg-white border border-slate-200 rounded-xl p-3 w-full max-w-[360px] shadow-xs space-y-2"
                  >
                    {officialSrc ? (
                      <img
                        src={officialSrc}
                        alt={`${eq.name} 草料官方标牌`}
                        className="w-full h-auto rounded-lg border border-slate-200 bg-white"
                      />
                    ) : (
                      <div className="h-44 rounded-lg border border-dashed border-slate-300 bg-slate-50 flex flex-col items-center justify-center text-xs text-slate-500 p-4 text-center gap-1.5">
                        <QrCode className="w-7 h-7 text-slate-400" />
                        <span className="font-semibold text-slate-700">{eq.name}</span>
                        <span>
                          {numericId
                            ? '暂未获取到云端预览图，可切换「五莲医院草料绿标」或点击导出 A4 PDF'
                            : '尚未生成草料活码，请点击顶部「一键调用草料正式生码」'}
                        </span>
                      </div>
                    )}
                    <div className="flex items-center justify-between text-[11px] text-slate-600 font-mono">
                      <span>{numericId ? `code_id: ${numericId}` : '未生码'}</span>
                      {eq.caoliaoUrl && (
                        <a
                          href={eq.caoliaoUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-emerald-700 hover:underline inline-flex items-center gap-1"
                        >
                          <span>打开活码页</span>
                          <ExternalLink className="w-3 h-3" />
                        </a>
                      )}
                    </div>
                  </div>
                );
              }

              if (styleMode === 'caoliao_mint') {
                return (
                  <div
                    key={eq.id}
                    className="w-full max-w-[360px] rounded-xl border border-slate-300 overflow-hidden shadow-sm bg-white flex flex-col"
                  >
                    <div className="px-3.5 py-2.5 bg-white flex items-center gap-2.5 border-b border-slate-100">
                      <div className="w-8 h-8 rounded-full bg-emerald-700 text-white flex items-center justify-center shrink-0">
                        <svg viewBox="0 0 40 40" className="w-5 h-5" aria-hidden="true">
                          <rect x="17" y="9" width="6" height="22" rx="1" fill="#ffffff" />
                          <rect x="9" y="17" width="22" height="6" rx="1" fill="#ffffff" />
                        </svg>
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="text-sm font-extrabold text-slate-900 tracking-tight truncate">
                          五莲县人民医院设备管理标识
                        </div>
                        <div className="text-[11px] text-slate-600 truncate">
                          类别：{eq.category || '医疗器械'}
                        </div>
                      </div>
                      <span
                        className={`px-1.5 py-0.5 rounded text-[10px] font-bold shrink-0 ${
                          hasRealCode
                            ? 'bg-emerald-100 text-emerald-800'
                            : 'bg-amber-100 text-amber-800'
                        }`}
                      >
                        {hasRealCode ? '草料真码' : '待生码'}
                      </span>
                    </div>

                    <div
                      className="p-3.5 flex items-center justify-between gap-3 flex-1"
                      style={{ backgroundColor: '#8BC7B8' }}
                    >
                      <div className="space-y-1 text-[11px] text-slate-950 font-semibold min-w-0 flex-1">
                        <div className="truncate" title={eq.name}>
                          <span className="font-normal text-slate-800">设备名称：</span>
                          <strong>{eq.name || '-'}</strong>
                        </div>
                        <div className="truncate" title={eq.model}>
                          <span className="font-normal text-slate-800">设备型号：</span>
                          <span className="font-mono">{eq.model || '-'}</span>
                        </div>
                        <div className="truncate" title={eq.sn}>
                          <span className="font-normal text-slate-800">出厂编号：</span>
                          <span className="font-mono">{eq.sn || '-'}</span>
                        </div>
                        <div className="truncate" title={eq.registrationNo}>
                          <span className="font-normal text-slate-800">注册证编号：</span>
                          <span className="font-mono">{eq.registrationNo || '未登记'}</span>
                        </div>
                        <div className="truncate" title={eq.department}>
                          <span className="font-normal text-slate-800">使用科室：</span>
                          <strong>{eq.department || '-'}</strong>
                        </div>
                      </div>

                      <div className="bg-white p-1.5 rounded-lg shadow-xs shrink-0">
                        {qrSrc ? (
                          <img
                            src={qrSrc}
                            alt={`${eq.name} 二维码`}
                            className="w-24 h-24 object-contain block"
                          />
                        ) : (
                          <div className="w-24 h-24 flex items-center justify-center bg-slate-100 rounded text-slate-400">
                            <QrCode className="w-8 h-8" />
                          </div>
                        )}
                      </div>
                    </div>

                    <div className="px-3.5 py-1.5 bg-slate-50 border-t border-slate-200 flex items-center justify-between text-[10px] font-mono text-slate-600">
                      <span className="truncate">
                        {numericId ? `code_id: ${numericId}` : `院内ID: ${eq.id}`}
                      </span>
                      {eq.caoliaoUrl ? (
                        <a
                          href={eq.caoliaoUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-emerald-700 hover:underline inline-flex items-center gap-0.5 shrink-0 ml-2"
                        >
                          <span>核验扫码页</span>
                          <ExternalLink className="w-3 h-3" />
                        </a>
                      ) : (
                        <span className="text-amber-700 shrink-0">未绑草料云端码</span>
                      )}
                    </div>
                  </div>
                );
              }

              // asset_thermal
              return (
                <div
                  key={eq.id}
                  className={`bg-white border-2 ${
                    isCertifiedOverdue ? 'border-emerald-800 ring-1 ring-emerald-600/30' : 'border-slate-900'
                  } rounded-lg p-3.5 w-full max-w-[350px] shadow-sm flex flex-col justify-between`}
                >
                  <div
                    className={`border-b-2 ${
                      isCertifiedOverdue ? 'border-emerald-800' : 'border-slate-900'
                    } pb-2 mb-2 flex items-center justify-between`}
                  >
                    <div className="flex items-center gap-1.5">
                      <Building className="w-4 h-4 text-slate-800 shrink-0" />
                      <span className="font-extrabold text-xs tracking-tight text-slate-900">
                        五莲县人民医院 • 医学装备科
                      </span>
                    </div>
                    {isCertifiedOverdue ? (
                      <span className="text-[10px] font-bold bg-emerald-800 text-white px-1.5 py-0.5 rounded flex items-center gap-1">
                        <ShieldCheck className="w-3 h-3 text-emerald-200" />
                        超期准用合格
                      </span>
                    ) : (
                      <span className="text-[10px] font-bold bg-slate-900 text-white px-1.5 py-0.5 rounded">
                        医疗设备标识卡
                      </span>
                    )}
                  </div>

                  {isCertifiedOverdue && eq.overdueFiling && (
                    <div className="mb-2 px-2 py-1 bg-emerald-50 border border-emerald-300 rounded text-[9.5px] text-emerald-950 font-semibold flex items-center justify-between">
                      <span className="flex items-center gap-1 truncate">
                        <CheckCircle2 className="w-3 h-3 text-emerald-700 shrink-0" />
                        <span>72h稳定性合格·备案:{eq.overdueFiling.filingNo}</span>
                      </span>
                      <span className="font-mono font-bold text-emerald-800 shrink-0 ml-1">
                        至 {eq.overdueFiling.validUntil}
                      </span>
                    </div>
                  )}

                  <div className="flex gap-3 items-center">
                    <div className="shrink-0 flex flex-col items-center justify-center p-1 bg-slate-50 border border-slate-300 rounded text-center">
                      {qrSrc ? (
                        <img src={qrSrc} alt="QR Code" className="w-16 h-16 object-contain" />
                      ) : (
                        <div className="w-16 h-16 flex items-center justify-center text-slate-400">
                          <QrCode className="w-8 h-8" />
                        </div>
                      )}
                      <span className="text-[9px] font-mono font-bold text-slate-700 mt-1">
                        {hasRealCode ? '微信扫码报修' : '院内溯源码'}
                      </span>
                    </div>

                    <div className="flex-1 min-w-0 text-[11px] leading-tight space-y-1">
                      <div className="flex items-baseline gap-1">
                        <span className="font-bold text-slate-500 shrink-0">设备名称:</span>
                        <span className="font-bold text-slate-900 truncate" title={eq.name}>{eq.name}</span>
                      </div>
                      <div className="flex items-baseline gap-1">
                        <span className="font-bold text-slate-500 shrink-0">资产编号:</span>
                        <span className="font-mono font-extrabold text-blue-700">{eq.assetNo || eq.id}</span>
                      </div>
                      {eq.internalNo && (
                        <div className="flex items-baseline gap-1">
                          <span className="font-bold text-amber-800 shrink-0">科室内部号:</span>
                          <span className="font-mono font-bold text-amber-900 bg-amber-50 px-1 rounded border border-amber-200 text-[10.5px]">
                            {eq.internalNo}
                          </span>
                        </div>
                      )}
                      <div className="flex items-baseline gap-1">
                        <span className="font-bold text-slate-500 shrink-0">规格型号:</span>
                        <span className="font-mono text-slate-800 truncate">{eq.model || '-'}</span>
                      </div>
                      <div className="flex items-baseline gap-1">
                        <span className="font-bold text-slate-500 shrink-0">使用科室:</span>
                        <span className="font-bold text-slate-800 truncate">{eq.department}</span>
                      </div>
                      <div className="flex items-baseline gap-1">
                        <span className="font-bold text-slate-500 shrink-0">出厂编号:</span>
                        <span className="font-mono text-slate-700 truncate">{eq.sn || '-'}</span>
                      </div>
                    </div>
                  </div>

                  <div className="mt-2.5 pt-1.5 border-t border-dashed border-slate-300 text-[9px] text-slate-500 flex items-center justify-between">
                    <span>启用日期: {eq.enableDate || '-'}</span>
                    <span className="font-mono font-semibold text-slate-700">
                      {numericId ? `code_id: ${numericId}` : '未绑草料码'}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Footer */}
        <div className="px-6 py-3 bg-slate-50 border-t border-slate-200 flex flex-wrap items-center justify-between gap-2">
          <div className="text-xs text-slate-500 flex items-center gap-1.5">
            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
            <span>
              支持斑马热敏标签机（60×40mm / 80×50mm）直接打印，或导出草料官方 A4 排版 PDF 裁剪贴码
            </span>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-200 bg-slate-100 rounded-lg transition cursor-pointer"
          >
            关闭
          </button>
        </div>
      </div>
    </div>
  );
};
