import React, { useEffect, useState, useRef } from 'react';
import QRCode from 'qrcode';
import jsQR from 'jsqr';
import {
  QrCode,
  Download,
  Upload,
  ExternalLink,
  CheckCircle2,
  Image as ImageIcon,
  RefreshCw,
  Trash2,
  Printer,
  SlidersHorizontal,
  Usb,
  AlertTriangle,
  Sparkles,
  Link2,
  Search,
  FolderTree,
  Unlink,
  X
} from 'lucide-react';
import type { MedicalEquipment } from '../types';
import { parseApiJsonResponse } from '../utils/safeApiJson';
import {
  BADGE_SIZE_PRESETS,
  BadgePaperMode,
  BadgeSizePresetId,
  loadBadgePrintPrefs,
  printEquipmentBadges,
  saveBadgePrintPrefs
} from '../utils/badgePrintEngine';
import {
  NIIMBOT_CONSUMABLE_PRESETS,
  NIIMBOT_PAPER_TYPE_OPTIONS,
  NIIMBOT_ROTATE_OPTIONS,
  NiimbotB32Settings,
  NiimbotPaperType,
  NiimbotRotate,
  NiimbotSdkState,
  loadNiimbotB32Settings,
  niimbotB32Client,
  saveNiimbotB32Settings
} from '../utils/niimbotB32Sdk';

const MEDICAL_ROOT_DIRECTORY = '医疗设备';
const MEDICAL_ROOT_CATEGORY_ID = 27368038;
const MEDICAL_DEFAULT_TEMPLATE_ID = '131886095';

interface CaoliaoCandidateCode {
  codeId: string;
  codeName: string;
  productName?: string;
  model?: string;
  sn?: string;
  department?: string;
  directory?: string;
  templateName?: string;
  url?: string;
  isLinked?: boolean;
  linkedEquipmentId?: string;
  linkedEquipmentName?: string;
}

export interface CaoliaoLabelCardProps {
  equipmentId?: string;
  codeId?: string;
  caoliaoUrl?: string;
  caoliaoCodeName?: string;
  caoliaoDirectory?: string;
  productName: string;
  model?: string;
  sn?: string;
  registrationNo?: string;
  department?: string;
  category?: string;
  labelImageUrl?: string;
  onSaveLabelImage?: (dataUrl: string, decodedQrText?: string | null) => Promise<void> | void;
  onEquipmentBound?: (updated: MedicalEquipment) => void;
  onSyncCaoliao?: () => Promise<void> | void;
  compact?: boolean;
}

export function decodeQrFromImageFile(file: File): Promise<{ dataUrl: string; qrText: string | null }> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('读取图片文件失败'));
    reader.onload = () => {
      const dataUrl = String(reader.result || '');
      const img = new Image();
      img.onerror = () => resolve({ dataUrl, qrText: null });
      img.onload = () => {
        try {
          const canvas = document.createElement('canvas');
          const maxDim = 1600;
          const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
          canvas.width = Math.max(1, Math.round(img.width * scale));
          canvas.height = Math.max(1, Math.round(img.height * scale));
          const ctx = canvas.getContext('2d');
          if (!ctx) {
            resolve({ dataUrl, qrText: null });
            return;
          }
          ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
          const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
          const decoded = jsQR(imageData.data, imageData.width, imageData.height, {
            inversionAttempts: 'attemptBoth'
          });
          resolve({ dataUrl, qrText: decoded?.data || null });
        } catch {
          resolve({ dataUrl, qrText: null });
        }
      };
      img.src = dataUrl;
    };
    reader.readAsDataURL(file);
  });
}

export const CaoliaoLabelCard: React.FC<CaoliaoLabelCardProps> = ({
  equipmentId,
  codeId,
  caoliaoUrl,
  caoliaoCodeName,
  caoliaoDirectory,
  productName,
  model,
  sn,
  registrationNo,
  department,
  category,
  labelImageUrl,
  onSaveLabelImage,
  onEquipmentBound,
  onSyncCaoliao,
  compact = false
}) => {
  const [boundOverride, setBoundOverride] = useState<{
    codeId?: string;
    caoliaoUrl?: string;
    caoliaoCodeName?: string;
    caoliaoDirectory?: string;
  } | null>(null);

  useEffect(() => {
    setBoundOverride(null);
  }, [equipmentId, codeId, caoliaoUrl]);

  const effectiveCodeId = boundOverride !== null ? boundOverride.codeId : codeId;
  const effectiveUrl = boundOverride !== null ? boundOverride.caoliaoUrl : caoliaoUrl;
  const effectiveCodeName = boundOverride !== null ? boundOverride.caoliaoCodeName : caoliaoCodeName;
  const effectiveDirectory = boundOverride !== null ? boundOverride.caoliaoDirectory : caoliaoDirectory;

  const hasRealCodeId = Boolean(effectiveCodeId && /^\d{5,20}$/.test(String(effectiveCodeId).trim()));
  const isBoundCaoliao = Boolean((effectiveUrl && /^https?:\/\//i.test(effectiveUrl.trim())) || hasRealCodeId);
  const qrValue =
    (effectiveUrl && /^https?:\/\//i.test(effectiveUrl.trim()) ? effectiveUrl.trim() : '') ||
    (hasRealCodeId ? `https://cli.im/code/${effectiveCodeId}` : `MEDTECH:${equipmentId || sn || productName}`);

  const [qrDataUrl, setQrDataUrl] = useState<string>('');
  const [viewMode, setViewMode] = useState<'generated' | 'uploaded'>(labelImageUrl ? 'uploaded' : 'generated');
  const [isUploading, setIsUploading] = useState(false);
  const [isPrinting, setIsPrinting] = useState(false);
  const [showPrintConfig, setShowPrintConfig] = useState(false);
  const initialPrintPrefs = loadBadgePrintPrefs();
  const [printSize, setPrintSize] = useState<BadgeSizePresetId>(initialPrintPrefs.sizePreset);
  const [paperMode, setPaperMode] = useState<BadgePaperMode>(initialPrintPrefs.paperMode);
  const [showCutLines, setShowCutLines] = useState<boolean>(initialPrintPrefs.showCutLines);
  const [printCopies, setPrintCopies] = useState<number>(1);
  const [uploadNotice, setUploadNotice] = useState<string | null>(null);
  const [printFeedback, setPrintFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [b32Settings, setB32Settings] = useState<NiimbotB32Settings>(() => loadNiimbotB32Settings());
  const [b32State, setB32State] = useState<NiimbotSdkState>(() => niimbotB32Client.getState());
  const fileInputRef = useRef<HTMLInputElement>(null);

  // 草料活码直连操作状态（一键生码 / 关联已有活码 / 目录同步 / 解绑）
  const [isMintingCode, setIsMintingCode] = useState(false);
  const [isSyncingDir, setIsSyncingDir] = useState(false);
  const [isBindingCode, setIsBindingCode] = useState(false);
  const [showBindPicker, setShowBindPicker] = useState(false);
  const [bindKeyword, setBindKeyword] = useState('');
  const [onlyUnlinkedCodes, setOnlyUnlinkedCodes] = useState(true);
  const [candidateCodes, setCandidateCodes] = useState<CaoliaoCandidateCode[]>([]);
  const [candidateTotal, setCandidateTotal] = useState(0);
  const [isLoadingCandidates, setIsLoadingCandidates] = useState(false);
  const [manualCodeInput, setManualCodeInput] = useState('');
  const [bindFeedback, setBindFeedback] = useState<{ type: 'success' | 'error' | 'info'; text: string } | null>(null);
  const [conflictPending, setConflictPending] = useState<{
    codeId: string;
    caoliaoUrl?: string;
    conflictName: string;
    conflictId: string;
  } | null>(null);
  const [confirmUnbind, setConfirmUnbind] = useState(false);

  const loadCandidateCodes = async (kw = bindKeyword, unlinkedOnly = onlyUnlinkedCodes) => {
    setIsLoadingCandidates(true);
    try {
      const qs = new URLSearchParams({
        directory: MEDICAL_ROOT_DIRECTORY,
        page: '1',
        pageSize: '12',
        unlinkedOnly: unlinkedOnly ? '1' : '0'
      });
      if (kw.trim()) qs.set('keyword', kw.trim());
      const res = await fetch(`/api/caoliao/all-codes?${qs.toString()}`);
      const json = await parseApiJsonResponse<any>(res);
      if (json.success) {
        setCandidateCodes(Array.isArray(json.data) ? json.data : []);
        setCandidateTotal(Number(json.total || 0));
      } else {
        setBindFeedback({ type: 'error', text: json.error || '查询草料「医疗设备」目录活码失败' });
      }
    } catch (err: any) {
      setBindFeedback({ type: 'error', text: err?.message || '无法连接草料云库，请检查网络或服务状态' });
    } finally {
      setIsLoadingCandidates(false);
    }
  };

  useEffect(() => {
    if (showBindPicker) {
      loadCandidateCodes(bindKeyword, onlyUnlinkedCodes);
    }
  }, [showBindPicker, onlyUnlinkedCodes]);

  const applyBoundEquipment = (updated?: MedicalEquipment | null, fallbackMessage?: string) => {
    if (updated) {
      setBoundOverride({
        codeId: updated.codeId || '',
        caoliaoUrl: updated.caoliaoUrl || '',
        caoliaoCodeName: updated.caoliaoCodeName || '',
        caoliaoDirectory: updated.caoliaoDirectory || MEDICAL_ROOT_DIRECTORY
      });
      onEquipmentBound?.(updated);
    }
    window.dispatchEvent(new CustomEvent('medical_equipment_updated'));
    if (fallbackMessage) {
      setBindFeedback({ type: 'success', text: fallbackMessage });
    }
  };

  const handleMintCaoliaoCode = async () => {
    if (!equipmentId) return;
    setIsMintingCode(true);
    setBindFeedback(null);
    setConflictPending(null);
    try {
      const res = await fetch('/api/caoliao/v2/create-codes', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          equipmentIds: [equipmentId],
          templateId: MEDICAL_DEFAULT_TEMPLATE_ID,
          categoryId: MEDICAL_ROOT_CATEGORY_ID
        })
      });
      const json = await parseApiJsonResponse<any>(res);
      if (!res.ok || !json.success) {
        setBindFeedback({
          type: 'error',
          text: `${json.error || '草料 OpenAPI 生码失败'}（若草料端已存在该设备活码，可点右侧「关联已有活码」直接绑定）`
        });
        return;
      }
      const updated: MedicalEquipment | undefined = json.data?.updatedEquipments?.[0];
      applyBoundEquipment(
        updated,
        json.message || `已在草料「${MEDICAL_ROOT_DIRECTORY}」根目录生成活码 #${updated?.codeId || ''} 并完成绑定`
      );
      setShowBindPicker(false);
    } catch (err: any) {
      setBindFeedback({ type: 'error', text: err?.message || '生成草料活码请求失败' });
    } finally {
      setIsMintingCode(false);
    }
  };

  const handleBindExistingCode = async (
    payload: { codeId?: string; caoliaoUrl?: string; forceReassign?: boolean }
  ) => {
    if (!equipmentId) return;
    setIsBindingCode(true);
    setBindFeedback(null);
    try {
      const res = await fetch(`/api/caoliao/equipment/${encodeURIComponent(equipmentId)}/bind-code`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
      const json = await parseApiJsonResponse<any>(res);
      if (res.status === 409 && json.conflictEquipment) {
        setConflictPending({
          codeId: payload.codeId || '',
          caoliaoUrl: payload.caoliaoUrl,
          conflictName: json.conflictEquipment.name || json.conflictEquipment.id,
          conflictId: json.conflictEquipment.id
        });
        setBindFeedback({
          type: 'info',
          text: json.error || '该活码已关联其他设备，请确认是否改绑'
        });
        return;
      }
      if (!res.ok || !json.success) {
        setBindFeedback({ type: 'error', text: json.error || '关联草料活码失败' });
        return;
      }
      setConflictPending(null);
      setManualCodeInput('');
      setShowBindPicker(false);
      applyBoundEquipment(
        json.data,
        json.message || `已关联草料活码 #${json.data?.codeId || payload.codeId || ''}`
      );
    } catch (err: any) {
      setBindFeedback({ type: 'error', text: err?.message || '绑定请求失败' });
    } finally {
      setIsBindingCode(false);
    }
  };

  const handleManualBindSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const raw = manualCodeInput.trim();
    if (!raw) return;
    if (/^https?:\/\//i.test(raw)) {
      await handleBindExistingCode({ caoliaoUrl: raw });
    } else {
      await handleBindExistingCode({ codeId: raw });
    }
  };

  const handleUnbindCode = async () => {
    if (!equipmentId) return;
    setIsBindingCode(true);
    setBindFeedback(null);
    try {
      const res = await fetch(`/api/caoliao/equipment/${encodeURIComponent(equipmentId)}/bind-code`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'unbind' })
      });
      const json = await parseApiJsonResponse<any>(res);
      if (!res.ok || !json.success) {
        setBindFeedback({ type: 'error', text: json.error || '解绑失败' });
        return;
      }
      setConfirmUnbind(false);
      setBoundOverride({
        codeId: '',
        caoliaoUrl: '',
        caoliaoCodeName: '',
        caoliaoDirectory: ''
      });
      if (json.data) onEquipmentBound?.(json.data);
      window.dispatchEvent(new CustomEvent('medical_equipment_updated'));
      setBindFeedback({ type: 'info', text: '已解除草料活码关联，可重新生码或绑定其他活码。' });
    } catch (err: any) {
      setBindFeedback({ type: 'error', text: err?.message || '解绑请求失败' });
    } finally {
      setIsBindingCode(false);
    }
  };

  const handleSyncDirectoryMatch = async () => {
    setIsSyncingDir(true);
    setBindFeedback(null);
    try {
      if (onSyncCaoliao) {
        await onSyncCaoliao();
        setBindFeedback({ type: 'success', text: `已完成草料「${MEDICAL_ROOT_DIRECTORY}」根目录活码对账同步` });
      } else {
        const res = await fetch('/api/caoliao/sync-equipment-codes', { method: 'POST' });
        const json = await parseApiJsonResponse<any>(res);
        if (!res.ok || !json.success) {
          setBindFeedback({ type: 'error', text: json.error || '同步草料根目录失败' });
          return;
        }
        window.dispatchEvent(new CustomEvent('medical_equipment_updated'));
        setBindFeedback({
          type: 'success',
          text: json.message || `已从草料「${MEDICAL_ROOT_DIRECTORY}」根目录同步完成`
        });
      }
      if (showBindPicker) {
        await loadCandidateCodes(bindKeyword, onlyUnlinkedCodes);
      }
    } catch (err: any) {
      setBindFeedback({ type: 'error', text: err?.message || '同步草料根目录失败' });
    } finally {
      setIsSyncingDir(false);
    }
  };

  useEffect(() => {
    return niimbotB32Client.subscribe(setB32State);
  }, []);

  const updateB32Settings = (patch: Partial<NiimbotB32Settings>) => {
    setB32Settings((prev) => {
      const next = { ...prev, ...patch };
      saveNiimbotB32Settings(next);
      return next;
    });
  };

  const updatePrintPrefs = (next: Partial<{ sizePreset: BadgeSizePresetId; paperMode: BadgePaperMode; showCutLines: boolean }>) => {
    const merged = {
      sizePreset: next.sizePreset ?? printSize,
      paperMode: next.paperMode ?? paperMode,
      showCutLines: next.showCutLines ?? showCutLines
    };
    setPrintSize(merged.sizePreset);
    setPaperMode(merged.paperMode);
    setShowCutLines(merged.showCutLines);
    saveBadgePrintPrefs(merged);
  };

  const handleConnectB32 = async () => {
    setPrintFeedback(null);
    try {
      const name = await niimbotB32Client.connectAndPrepare();
      setPrintFeedback({ type: 'success', text: `已连接精臣打印机 ${name}` });
    } catch (err: any) {
      setPrintFeedback({ type: 'error', text: err?.message || '连接精臣 B32 失败' });
    }
  };

  const handlePrintBadge = async () => {
    setIsPrinting(true);
    setPrintFeedback(null);
    try {
      const item = {
        id: equipmentId || effectiveCodeId || productName,
        name: productName || effectiveCodeName || '-',
        model,
        sn,
        registrationNo,
        department,
        category: category || '医疗器械',
        codeId: effectiveCodeId,
        caoliaoUrl: effectiveUrl,
        qrDataUrl,
        uploadedImageUrl: viewMode === 'uploaded' ? labelImageUrl : undefined
      };
      const styleMode = viewMode === 'uploaded' && labelImageUrl ? 'caoliao_official' : 'caoliao_mint';

      if (paperMode === 'niimbot_b32') {
        await niimbotB32Client.printBadges([item], {
          sizePreset: printSize,
          styleMode,
          copies: printCopies,
          settings: b32Settings
        });
        setPrintFeedback({ type: 'success', text: `精臣 B32 已输出 ${printCopies} 张标识牌` });
        return;
      }

      await printEquipmentBadges([item], {
        styleMode,
        paperMode,
        sizePreset: printSize,
        copies: printCopies,
        showCutLines,
        documentTitle: `${department || '设备'}-${productName || effectiveCodeId || '标识牌'}`
      });
    } catch (err: any) {
      setPrintFeedback({ type: 'error', text: err?.message || '标识牌打印失败' });
    } finally {
      setIsPrinting(false);
    }
  };

  useEffect(() => {
    setViewMode(labelImageUrl ? 'uploaded' : 'generated');
  }, [labelImageUrl]);

  useEffect(() => {
    let cancelled = false;
    QRCode.toDataURL(qrValue, {
      width: 360,
      margin: 1,
      errorCorrectionLevel: 'M',
      color: {
        dark: '#000000',
        light: '#FFFFFF'
      }
    })
      .then((url) => {
        if (!cancelled) setQrDataUrl(url);
      })
      .catch(() => {
        if (!cancelled) setQrDataUrl('');
      });
    return () => {
      cancelled = true;
    };
  }, [qrValue]);

  const handleDownloadBadgePng = async () => {
    if (viewMode === 'uploaded' && labelImageUrl) {
      const link = document.createElement('a');
      link.href = labelImageUrl;
      link.download = `${department || '科室'}-${productName}-草料标识原图.png`;
      link.click();
      return;
    }

    const canvas = document.createElement('canvas');
    const W = 1200;
    const H = 800;
    canvas.width = W;
    canvas.height = H;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    // 顶部白色抬头部
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, W, 256);

    // 底部薄荷绿标识卡片主体（与医院实贴草料标识同款视觉）
    ctx.fillStyle = '#8BC7B8';
    ctx.fillRect(0, 256, W, H - 256);

    // 左侧院徽简化矢量圆章
    ctx.save();
    ctx.beginPath();
    ctx.arc(122, 108, 52, 0, Math.PI * 2);
    ctx.fillStyle = '#047857';
    ctx.fill();
    ctx.lineWidth = 4;
    ctx.strokeStyle = '#FFFFFF';
    ctx.stroke();
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(114, 80, 16, 56);
    ctx.fillRect(94, 100, 56, 16);
    ctx.restore();

    // 顶部主标题与类别
    ctx.fillStyle = '#0F172A';
    ctx.font = 'bold 54px "PingFang SC", "Microsoft YaHei", sans-serif';
    ctx.fillText('五莲县人民医院设备管理标识', 208, 126);

    ctx.fillStyle = '#1E293B';
    ctx.font = '600 34px "PingFang SC", "Microsoft YaHei", sans-serif';
    ctx.fillText(`类别：${category || '医疗器械'}`, 208, 202);

    // 底部左侧元数据行
    const rows = [
      `设备名称：${productName || caoliaoCodeName || '-'}`,
      `设备型号：${model || '-'}`,
      `出厂编号：${sn || '-'}`,
      `注册证编号：${registrationNo || '未登记'}`,
      `使用科室：${department || '-'}`
    ];

    ctx.fillStyle = '#0F172A';
    ctx.font = '600 34px "PingFang SC", "Microsoft YaHei", sans-serif';
    let y = 362;
    const maxTextWidth = 715;
    for (const line of rows) {
      let text = line;
      while (ctx.measureText(text).width > maxTextWidth && text.length > 6) {
        text = text.slice(0, -2) + '…';
      }
      ctx.fillText(text, 64, y);
      y += 84;
    }

    // 右侧白色圆角二维码底座
    const boxX = 804;
    const boxY = 342;
    const boxSize = 336;
    const r = 20;
    ctx.fillStyle = '#FFFFFF';
    ctx.beginPath();
    ctx.moveTo(boxX + r, boxY);
    ctx.lineTo(boxX + boxSize - r, boxY);
    ctx.quadraticCurveTo(boxX + boxSize, boxY, boxX + boxSize, boxY + r);
    ctx.lineTo(boxX + boxSize, boxY + boxSize - r);
    ctx.quadraticCurveTo(boxX + boxSize, boxY + boxSize, boxX + boxSize - r, boxY + boxSize);
    ctx.lineTo(boxX + r, boxY + boxSize);
    ctx.quadraticCurveTo(boxX, boxY + boxSize, boxX, boxY + boxSize - r);
    ctx.lineTo(boxX, boxY + r);
    ctx.quadraticCurveTo(boxX, boxY, boxX + r, boxY);
    ctx.closePath();
    ctx.fill();

    if (qrDataUrl) {
      await new Promise<void>((resolve) => {
        const qrImg = new Image();
        qrImg.onload = () => {
          ctx.drawImage(qrImg, boxX + 20, boxY + 20, boxSize - 40, boxSize - 40);
          resolve();
        };
        qrImg.onerror = () => resolve();
        qrImg.src = qrDataUrl;
      });
    }

    const pngUrl = canvas.toDataURL('image/png');
    const link = document.createElement('a');
    link.href = pngUrl;
    link.download = `${department || '设备'}-${productName || codeId || 'QR'}-设备管理标识.png`;
    link.click();
  };

  const handleFileSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setIsUploading(true);
    setUploadNotice(null);
    try {
      const { dataUrl, qrText } = await decodeQrFromImageFile(file);
      if (onSaveLabelImage) {
        await onSaveLabelImage(dataUrl, qrText);
      }
      setViewMode('uploaded');
      setUploadNotice(
        qrText
          ? `已从标识图片中解析出活码链接：${qrText}`
          : '已上传并存档原图标识（未检测到内置二维码或图像过小）'
      );
    } catch {
      setUploadNotice('图片解析失败，请检查文件格式');
    } finally {
      setIsUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  return (
    <div className="space-y-3">
      {/* 切换查看合成标准标识 / 已上传原图标识 */}
      {labelImageUrl && (
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <div className="inline-flex items-center p-0.5 rounded-lg bg-slate-100 border border-slate-200 text-xs">
            <button
              type="button"
              onClick={() => setViewMode('generated')}
              className={`px-2.5 py-1 rounded-md font-semibold transition cursor-pointer whitespace-nowrap ${
                viewMode === 'generated' ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              系统实时生成标识
            </button>
            <button
              type="button"
              onClick={() => setViewMode('uploaded')}
              className={`px-2.5 py-1 rounded-md font-semibold transition cursor-pointer whitespace-nowrap ${
                viewMode === 'uploaded' ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              草料原图标识存档
            </button>
          </div>
          {onSaveLabelImage && (
            <button
              type="button"
              onClick={() => onSaveLabelImage('', null)}
              className="text-xs text-slate-500 hover:text-rose-600 inline-flex items-center gap-1 cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>清除原图</span>
            </button>
          )}
        </div>
      )}

      {/* 标识主体卡片 */}
      {viewMode === 'uploaded' && labelImageUrl ? (
        <div className="rounded-xl border border-slate-200 bg-white overflow-hidden shadow-xs">
          <img
            src={labelImageUrl}
            alt={`${productName} 草料活码标识`}
            className="w-full h-auto max-h-[340px] object-contain bg-slate-50"
            referrerPolicy="no-referrer"
          />
        </div>
      ) : (
        <div className="rounded-xl border border-slate-300 overflow-hidden shadow-xs bg-white select-none">
          {/* 顶部白色医院抬头区 */}
          <div className={`${compact ? 'px-4 py-3' : 'px-5 py-4'} bg-white flex items-center gap-3.5 border-b border-slate-100`}>
            <div className={`${compact ? 'w-10 h-10' : 'w-12 h-12'} rounded-full bg-emerald-700 text-white flex items-center justify-center shrink-0 ring-2 ring-emerald-100`}>
              <svg viewBox="0 0 40 40" className="w-7 h-7" aria-hidden="true">
                <circle cx="20" cy="20" r="18" fill="none" stroke="currentColor" strokeWidth="1.5" opacity="0.85" />
                <rect x="17" y="10" width="6" height="20" rx="1" fill="#ffffff" />
                <rect x="10" y="17" width="20" height="6" rx="1" fill="#ffffff" />
              </svg>
            </div>
            <div className="min-w-0">
              <h4 className={`${compact ? 'text-base sm:text-lg' : 'text-lg sm:text-xl'} font-extrabold text-slate-900 tracking-tight truncate`}>
                五莲县人民医院设备管理标识
              </h4>
              <p className="text-xs sm:text-sm font-medium text-slate-700 mt-0.5">
                类别：{category || '医疗器械'}
              </p>
            </div>
          </div>

          {/* 底部薄荷绿信息 + 右侧可扫二维码区 */}
          <div
            className={`${compact ? 'p-4' : 'p-5'} flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4`}
            style={{ backgroundColor: '#8BC7B8' }}
          >
            <div className="space-y-1.5 text-slate-950 text-xs sm:text-sm font-semibold min-w-0 flex-1">
              <div className="truncate" title={productName || caoliaoCodeName}>
                <span className="font-medium text-slate-800">设备名称：</span>
                <span className="font-bold">{productName || caoliaoCodeName || '-'}</span>
              </div>
              <div className="truncate" title={model}>
                <span className="font-medium text-slate-800">设备型号：</span>
                <span className="font-bold font-mono">{model || '-'}</span>
              </div>
              <div className="truncate" title={sn}>
                <span className="font-medium text-slate-800">出厂编号：</span>
                <span className="font-bold font-mono">{sn || '-'}</span>
              </div>
              <div className="truncate" title={registrationNo}>
                <span className="font-medium text-slate-800">注册证编号：</span>
                <span className="font-bold font-mono">{registrationNo || '未登记'}</span>
              </div>
              <div className="truncate" title={department}>
                <span className="font-medium text-slate-800">使用科室：</span>
                <span className="font-bold">{department || '-'}</span>
              </div>
            </div>

            <div className="bg-white p-2 rounded-xl shadow-xs shrink-0 self-center sm:self-auto">
              {qrDataUrl ? (
                <img
                  src={qrDataUrl}
                  alt={`${productName} 活码二维码`}
                  className={compact ? 'w-28 h-28' : 'w-32 h-32 sm:w-36 sm:h-36'}
                  referrerPolicy="no-referrer"
                />
              ) : (
                <div className="w-32 h-32 flex items-center justify-center bg-slate-100 rounded-lg text-slate-400">
                  <QrCode className="w-10 h-10" />
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* 解码结果通知 */}
      {uploadNotice && (
        <div className="px-3 py-2 rounded-lg bg-emerald-50 border border-emerald-200 text-xs text-emerald-800 flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
          <span className="break-all">{uploadNotice}</span>
        </div>
      )}

      {/* 底部操作条 */}
      <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
        <div className="flex items-center gap-2 text-xs text-slate-600 font-mono min-w-0">
          {hasRealCodeId && effectiveCodeId && (
            <span>
              code_id: <strong className="text-slate-900">{effectiveCodeId}</strong>
            </span>
          )}
          {effectiveUrl && /^https?:\/\//i.test(effectiveUrl) && (
            <>
              {hasRealCodeId && <span aria-hidden="true">·</span>}
              <a
                href={effectiveUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="text-emerald-700 hover:text-emerald-900 underline inline-flex items-center gap-1 truncate"
              >
                <span className="truncate">{effectiveUrl}</span>
                <ExternalLink className="w-3 h-3 shrink-0" />
              </a>
            </>
          )}
        </div>

        <div className="flex items-center gap-2 flex-wrap shrink-0">
          {onSaveLabelImage && (
            <>
              <input
                ref={fileInputRef}
                type="file"
                accept="image/*"
                onChange={handleFileSelected}
                className="hidden"
              />
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                disabled={isUploading}
                data-sound="scan_camera"
                className="h-8 px-3 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0 transition"
              >
                {isUploading ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <Upload className="w-3.5 h-3.5 text-emerald-600" />}
                <span>上传标识图</span>
              </button>
            </>
          )}
          <button
            type="button"
            onClick={handleDownloadBadgePng}
            data-sound="export_download"
            className="h-8 px-3 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0 transition"
          >
            <Download className="w-3.5 h-3.5 text-slate-500" />
            <span>下载 PNG</span>
          </button>

          <div className="inline-flex items-center rounded-lg overflow-hidden shadow-2xs">
            <button
              type="button"
              onClick={handlePrintBadge}
              disabled={isPrinting}
              className="h-8 px-3.5 bg-emerald-700 hover:bg-emerald-800 disabled:opacity-60 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap transition"
            >
              {isPrinting ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <Printer className="w-3.5 h-3.5" />}
              <span>打印标识牌</span>
            </button>
            <button
              type="button"
              onClick={() => setShowPrintConfig(prev => !prev)}
              aria-expanded={showPrintConfig}
              title="设置打印尺寸、纸张与份数"
              className={`h-8 px-2 border-l border-emerald-600 text-white transition cursor-pointer flex items-center justify-center ${
                showPrintConfig ? 'bg-emerald-900' : 'bg-emerald-700 hover:bg-emerald-800'
              }`}
            >
              <SlidersHorizontal className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </div>

      {/* 打印结果反馈 */}
      {printFeedback && (
        <div
          className={`px-3 py-2 rounded-lg border text-xs flex flex-wrap items-center justify-between gap-2 ${
            printFeedback.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
              : 'bg-rose-50 border-rose-200 text-rose-800'
          }`}
        >
          <div className="flex items-center gap-2 min-w-0 flex-1">
            {printFeedback.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
            ) : (
              <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
            )}
            <span>{printFeedback.text}</span>
          </div>
          {printFeedback.type === 'error' &&
            paperMode === 'niimbot_b32' &&
            b32State.failedStep === 'websocket' &&
            b32State.isEmbeddedIframe &&
            b32State.isHttpsPage && (
              <a
                href={typeof window !== 'undefined' ? window.location.href : '#'}
                target="_blank"
                rel="noopener noreferrer"
                className="px-2.5 py-1 rounded-md bg-rose-700 hover:bg-rose-800 text-white text-[11px] font-semibold inline-flex items-center gap-1 shrink-0"
              >
                <ExternalLink className="w-3 h-3" />
                <span>独立标签页打开</span>
              </a>
            )}
        </div>
      )}

      {/* 可折叠打印参数配置栏 */}
      {showPrintConfig && (
        <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 space-y-2.5 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-3">
              <div className="flex items-center gap-1.5">
                <span className="text-slate-500">尺寸</span>
                <div className="inline-flex flex-wrap rounded-lg border border-slate-200 bg-white p-0.5">
                  {BADGE_SIZE_PRESETS.map((preset) => (
                    <button
                      key={preset.id}
                      type="button"
                      onClick={() => updatePrintPrefs({ sizePreset: preset.id })}
                      className={`px-2 py-0.5 rounded-md font-mono text-[11px] transition cursor-pointer ${
                        printSize === preset.id
                          ? 'bg-emerald-700 text-white font-semibold'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      {preset.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex items-center gap-1.5">
                <span className="text-slate-500">出纸</span>
                <div className="inline-flex rounded-lg border border-slate-200 bg-white p-0.5">
                  <button
                    type="button"
                    onClick={() => updatePrintPrefs({ paperMode: 'a4_sheet' })}
                    className={`px-2 py-0.5 rounded-md text-[11px] transition cursor-pointer ${
                      paperMode === 'a4_sheet'
                        ? 'bg-slate-900 text-white font-semibold'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    A4 拼版
                  </button>
                  <button
                    type="button"
                    onClick={() => updatePrintPrefs({ paperMode: 'thermal_roll' })}
                    className={`px-2 py-0.5 rounded-md text-[11px] transition cursor-pointer ${
                      paperMode === 'thermal_roll'
                        ? 'bg-slate-900 text-white font-semibold'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    驱动标签机
                  </button>
                  <button
                    type="button"
                    onClick={() => updatePrintPrefs({ paperMode: 'niimbot_b32' })}
                    className={`px-2 py-0.5 rounded-md text-[11px] transition cursor-pointer ${
                      paperMode === 'niimbot_b32'
                        ? 'bg-emerald-700 text-white font-semibold'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    精臣 B32
                  </button>
                </div>
              </div>

              <div className="flex items-center gap-1.5">
                <span className="text-slate-500">份数</span>
                <input
                  type="number"
                  min={1}
                  max={20}
                  value={printCopies}
                  onChange={(e) => setPrintCopies(Math.max(1, Math.min(20, Number(e.target.value) || 1)))}
                  className="w-14 h-6.5 px-2 rounded-md border border-slate-200 bg-white text-center font-mono text-slate-900 focus:outline-none focus:border-emerald-600"
                />
              </div>

              {paperMode === 'a4_sheet' && (
                <label className="inline-flex items-center gap-1.5 text-slate-600 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={showCutLines}
                    onChange={(e) => updatePrintPrefs({ showCutLines: e.target.checked })}
                    className="rounded border-slate-300 accent-emerald-700 cursor-pointer"
                  />
                  <span>裁切线</span>
                </label>
              )}
            </div>

            <button
              type="button"
              onClick={handlePrintBadge}
              disabled={isPrinting || b32State.isPrinting}
              className="h-7 px-3 rounded-lg bg-emerald-700 hover:bg-emerald-800 disabled:opacity-60 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer shrink-0"
            >
              <Printer className="w-3.5 h-3.5" />
              <span>{paperMode === 'niimbot_b32' ? 'B32 立即打印' : '立即打印'}</span>
            </button>
          </div>

          {paperMode === 'niimbot_b32' && (
            <div className="pt-2 border-t border-slate-200 flex flex-wrap items-center gap-2.5 text-[11px]">
              <button
                type="button"
                onClick={handleConnectB32}
                disabled={b32State.isConnecting || b32State.isPrinting}
                className={`h-6.5 px-2.5 rounded-md border font-semibold inline-flex items-center gap-1 cursor-pointer ${
                  b32State.printerConnected && b32State.sdkInitialized
                    ? 'bg-emerald-50 border-emerald-300 text-emerald-800'
                    : 'bg-white border-slate-300 text-slate-700 hover:bg-slate-100'
                }`}
              >
                <Usb className="w-3 h-3" />
                <span>
                  {b32State.printerConnected && b32State.sdkInitialized
                    ? `已连 ${b32State.selectedPrinter}`
                    : '连接 B32'}
                </span>
              </button>

              <label className="inline-flex items-center gap-1 text-slate-600">
                <span>纸张</span>
                <select
                  value={b32Settings.paperType}
                  onChange={(e) =>
                    updateB32Settings({ paperType: Number(e.target.value) as NiimbotPaperType })
                  }
                  className="h-6.5 px-1.5 rounded-md border border-slate-200 bg-white text-slate-900"
                >
                  {NIIMBOT_PAPER_TYPE_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </label>

              <label className="inline-flex items-center gap-1 text-slate-600">
                <span>浓度</span>
                <input
                  type="number"
                  min={1}
                  max={15}
                  value={b32Settings.density}
                  onChange={(e) =>
                    updateB32Settings({
                      density: Math.max(1, Math.min(15, Number(e.target.value) || 8))
                    })
                  }
                  className="w-11 h-6.5 px-1 rounded-md border border-slate-200 bg-white text-center font-mono text-slate-900"
                />
              </label>

              <label className="inline-flex items-center gap-1 text-slate-600">
                <span>水平偏移</span>
                <input
                  type="number"
                  step={0.5}
                  min={-10}
                  max={10}
                  value={b32Settings.offsetXMm ?? 0}
                  onChange={(e) =>
                    updateB32Settings({
                      offsetXMm: Math.max(-10, Math.min(10, Number(e.target.value) || 0))
                    })
                  }
                  className="w-13 h-6.5 px-1 rounded-md border border-slate-200 bg-white text-center font-mono text-slate-900"
                />
              </label>

              <label className="inline-flex items-center gap-1 text-slate-600">
                <span>垂直偏移</span>
                <input
                  type="number"
                  step={0.5}
                  min={-10}
                  max={10}
                  value={b32Settings.offsetYMm ?? 0}
                  onChange={(e) =>
                    updateB32Settings({
                      offsetYMm: Math.max(-10, Math.min(10, Number(e.target.value) || 0))
                    })
                  }
                  className="w-13 h-6.5 px-1 rounded-md border border-slate-200 bg-white text-center font-mono text-slate-900"
                />
              </label>

              <div className="inline-flex items-center gap-1">
                {NIIMBOT_CONSUMABLE_PRESETS.map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => {
                      updatePrintPrefs({ sizePreset: c.sizePreset, paperMode: 'niimbot_b32' });
                      updateB32Settings({
                        consumableId: c.id,
                        paperType: c.paperType,
                        density: c.defaultDensity
                      });
                    }}
                    className={`h-6.5 px-2 rounded-md border font-mono text-[10px] cursor-pointer ${
                      printSize === c.sizePreset
                        ? 'border-slate-900 bg-slate-900 text-white'
                        : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-100'
                    }`}
                  >
                    {c.code}
                  </button>
                ))}
              </div>

              <label className="inline-flex items-center gap-1 text-slate-600">
                <span>方向</span>
                <select
                  value={b32Settings.rotate}
                  onChange={(e) =>
                    updateB32Settings({ rotate: Number(e.target.value) as NiimbotRotate })
                  }
                  className="h-6.5 px-1.5 rounded-md border border-slate-200 bg-white text-slate-900"
                >
                  {NIIMBOT_ROTATE_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </label>
            </div>
          )}
        </div>
      )}

      {/* 草料活码状态与直连生码/关联操作区 */}
      {equipmentId ? (
        <div
          className={`rounded-xl border p-3 space-y-2.5 text-xs ${
            isBoundCaoliao
              ? 'border-emerald-200 bg-emerald-50/50'
              : 'border-amber-200 bg-amber-50/70'
          }`}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 min-w-0">
              {isBoundCaoliao ? (
                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
              ) : (
                <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
              )}
              <span className={`font-semibold ${isBoundCaoliao ? 'text-emerald-900' : 'text-amber-900'}`}>
                {isBoundCaoliao
                  ? `已绑定草料活码 · 归口目录：${effectiveDirectory || MEDICAL_ROOT_DIRECTORY}`
                  : '未绑定草料活码（当前展示院内资产溯源码）'}
              </span>
              {!isBoundCaoliao && (
                <span className="hidden sm:inline-flex items-center gap-1 text-[11px] text-amber-800/80 font-mono">
                  · 统一归口「{MEDICAL_ROOT_DIRECTORY}」根目录 (#{MEDICAL_ROOT_CATEGORY_ID})
                </span>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-1.5 shrink-0">
              {!isBoundCaoliao && (
                <button
                  type="button"
                  onClick={handleMintCaoliaoCode}
                  disabled={isMintingCode || isBindingCode}
                  className="h-7 px-2.5 rounded-lg bg-emerald-700 hover:bg-emerald-800 disabled:opacity-60 text-white text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer transition"
                >
                  {isMintingCode ? (
                    <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Sparkles className="w-3.5 h-3.5" />
                  )}
                  <span>{isMintingCode ? '生成中...' : '一键生成草料活码'}</span>
                </button>
              )}

              <button
                type="button"
                onClick={() => {
                  setShowBindPicker((prev) => !prev);
                  setConfirmUnbind(false);
                }}
                disabled={isBindingCode}
                className={`h-7 px-2.5 rounded-lg border text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer transition ${
                  showBindPicker
                    ? 'border-slate-900 bg-slate-900 text-white'
                    : 'border-slate-300 bg-white hover:bg-slate-50 text-slate-800'
                }`}
              >
                <Link2 className="w-3.5 h-3.5" />
                <span>{isBoundCaoliao ? '更换活码' : '关联已有活码'}</span>
              </button>

              {!isBoundCaoliao && (
                <button
                  type="button"
                  onClick={handleSyncDirectoryMatch}
                  disabled={isSyncingDir}
                  className="h-7 px-2.5 rounded-lg border border-amber-300 bg-white hover:bg-amber-50 disabled:opacity-60 text-amber-900 text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer transition"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${isSyncingDir ? 'animate-spin' : ''}`} />
                  <span>{isSyncingDir ? '匹配中...' : '同步目录匹配'}</span>
                </button>
              )}

              {isBoundCaoliao && !confirmUnbind && (
                <button
                  type="button"
                  onClick={() => setConfirmUnbind(true)}
                  disabled={isBindingCode}
                  className="h-7 px-2 rounded-lg text-slate-500 hover:text-rose-700 hover:bg-rose-50 text-[11px] font-medium inline-flex items-center gap-1 cursor-pointer transition"
                >
                  <Unlink className="w-3 h-3" />
                  <span>解绑</span>
                </button>
              )}
            </div>
          </div>

          {/* 确认解绑内联条 */}
          {confirmUnbind && (
            <div className="flex flex-wrap items-center justify-between gap-2 px-2.5 py-2 rounded-lg bg-rose-50 border border-rose-200 text-[11px] text-rose-900">
              <span>确认解除本设备与草料活码 #{effectiveCodeId || '-'} 的绑定关系吗？（不会删除草料云端活码）</span>
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={handleUnbindCode}
                  disabled={isBindingCode}
                  className="px-2.5 py-1 rounded-md bg-rose-600 hover:bg-rose-700 text-white font-semibold cursor-pointer"
                >
                  确认解绑
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmUnbind(false)}
                  className="px-2.5 py-1 rounded-md bg-white border border-rose-200 text-rose-800 hover:bg-rose-100 cursor-pointer"
                >
                  取消
                </button>
              </div>
            </div>
          )}

          {/* 操作反馈条 */}
          {bindFeedback && (
            <div
              className={`px-2.5 py-2 rounded-lg border text-[11px] flex items-start justify-between gap-2 ${
                bindFeedback.type === 'success'
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                  : bindFeedback.type === 'error'
                  ? 'bg-rose-50 border-rose-200 text-rose-900'
                  : 'bg-blue-50 border-blue-200 text-blue-900'
              }`}
            >
              <span className="leading-relaxed break-all">{bindFeedback.text}</span>
              <button
                type="button"
                onClick={() => setBindFeedback(null)}
                className="text-slate-400 hover:text-slate-600 shrink-0 cursor-pointer"
                aria-label="关闭提示"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {/* 409 活码占用冲突二次确认条 */}
          {conflictPending && (
            <div className="px-2.5 py-2 rounded-lg bg-amber-100/80 border border-amber-300 text-[11px] text-amber-950 flex flex-wrap items-center justify-between gap-2">
              <span>
                活码 <strong className="font-mono">#{conflictPending.codeId}</strong> 当前已关联「{conflictPending.conflictName} ({conflictPending.conflictId})」，是否改绑至本设备？
              </span>
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() =>
                    handleBindExistingCode({
                      codeId: conflictPending.codeId || undefined,
                      caoliaoUrl: conflictPending.caoliaoUrl,
                      forceReassign: true
                    })
                  }
                  disabled={isBindingCode}
                  className="px-2.5 py-1 rounded-md bg-amber-700 hover:bg-amber-800 text-white font-semibold cursor-pointer"
                >
                  确认改绑
                </button>
                <button
                  type="button"
                  onClick={() => setConflictPending(null)}
                  className="px-2.5 py-1 rounded-md bg-white border border-amber-300 text-amber-900 hover:bg-amber-50 cursor-pointer"
                >
                  取消
                </button>
              </div>
            </div>
          )}

          {/* 展开的「医疗设备」根目录活码选择器 + 手工绑定 */}
          {showBindPicker && (
            <div className="rounded-lg border border-slate-200 bg-white p-3 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 text-slate-800 font-semibold">
                  <FolderTree className="w-3.5 h-3.5 text-emerald-700" />
                  <span>草料「{MEDICAL_ROOT_DIRECTORY}」根目录活码库</span>
                  <span className="text-[11px] font-mono font-normal text-slate-500">
                    (共 {candidateTotal} 个)
                  </span>
                </div>
                <label className="inline-flex items-center gap-1.5 text-[11px] text-slate-600 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={onlyUnlinkedCodes}
                    onChange={(e) => setOnlyUnlinkedCodes(e.target.checked)}
                    className="rounded border-slate-300 accent-emerald-700 cursor-pointer"
                  />
                  <span>仅看未绑定活码</span>
                </label>
              </div>

              {/* 搜索栏 */}
              <div className="flex items-center gap-2">
                <div className="relative flex-1">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-2" />
                  <input
                    type="text"
                    value={bindKeyword}
                    onChange={(e) => setBindKeyword(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        loadCandidateCodes(bindKeyword, onlyUnlinkedCodes);
                      }
                    }}
                    placeholder="按活码名称、code_id、出厂编号或科室检索..."
                    className="w-full h-7.5 pl-8 pr-2.5 rounded-lg border border-slate-200 bg-slate-50 focus:bg-white text-xs focus:outline-none focus:border-emerald-600"
                  />
                </div>
                <button
                  type="button"
                  onClick={() => loadCandidateCodes(bindKeyword, onlyUnlinkedCodes)}
                  disabled={isLoadingCandidates}
                  className="h-7.5 px-3 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer shrink-0"
                >
                  <RefreshCw className={`w-3 h-3 ${isLoadingCandidates ? 'animate-spin' : ''}`} />
                  <span>检索</span>
                </button>
              </div>

              {/* 候选活码列表 */}
              <div className="max-h-52 overflow-y-auto divide-y divide-slate-100 rounded-lg border border-slate-100">
                {isLoadingCandidates ? (
                  <div className="py-6 text-center text-slate-400 text-[11px]">
                    正在查询草料「{MEDICAL_ROOT_DIRECTORY}」目录活码...
                  </div>
                ) : candidateCodes.length === 0 ? (
                  <div className="py-5 px-3 text-center text-slate-500 text-[11px] space-y-1">
                    <div>
                      {onlyUnlinkedCodes
                        ? '当前条件下「医疗设备」根目录没有未绑定的草料活码。'
                        : '未找到匹配的草料活码。'}
                    </div>
                    {onlyUnlinkedCodes && (
                      <button
                        type="button"
                        onClick={() => setOnlyUnlinkedCodes(false)}
                        className="text-emerald-700 hover:underline font-semibold cursor-pointer"
                      >
                        显示目录内全部活码
                      </button>
                    )}
                  </div>
                ) : (
                  candidateCodes.map((item) => (
                    <div
                      key={item.codeId}
                      className="px-2.5 py-2 flex items-center justify-between gap-2 hover:bg-slate-50 transition"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="font-semibold text-slate-900 truncate max-w-[210px]" title={item.codeName}>
                            {item.codeName || item.productName || `活码 #${item.codeId}`}
                          </span>
                          <span className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-700 font-mono text-[10px]">
                            #{item.codeId}
                          </span>
                          {item.templateName && (
                            <span className="px-1.5 py-0.5 rounded bg-emerald-50 text-emerald-700 text-[10px] font-medium">
                              {item.templateName}
                            </span>
                          )}
                          {item.isLinked && (
                            <span className="text-[10px] text-amber-700 font-medium">
                              已绑: {item.linkedEquipmentName || item.linkedEquipmentId}
                            </span>
                          )}
                        </div>
                        <div className="text-[10px] text-slate-500 mt-0.5 flex flex-wrap items-center gap-2 font-mono">
                          {item.department && <span className="font-sans">{item.department}</span>}
                          {item.model && <span>型号:{item.model}</span>}
                          {item.sn && <span>SN:{item.sn}</span>}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          handleBindExistingCode({
                            codeId: item.codeId,
                            caoliaoUrl: item.url
                          })
                        }
                        disabled={isBindingCode}
                        className="h-7 px-2.5 rounded-md bg-emerald-700 hover:bg-emerald-800 disabled:opacity-60 text-white text-[11px] font-semibold cursor-pointer shrink-0"
                      >
                        绑定
                      </button>
                    </div>
                  ))
                )}
              </div>

              {/* 手工输入 code_id 或活码 URL 绑定 */}
              <form onSubmit={handleManualBindSubmit} className="flex items-center gap-2 pt-1 border-t border-slate-100">
                <input
                  type="text"
                  value={manualCodeInput}
                  onChange={(e) => setManualCodeInput(e.target.value)}
                  placeholder="也可直接粘贴草料 code_id（如 133382448）或活码链接"
                  className="flex-1 h-7.5 px-2.5 rounded-lg border border-slate-200 text-xs font-mono focus:outline-none focus:border-emerald-600"
                />
                <button
                  type="submit"
                  disabled={isBindingCode || !manualCodeInput.trim()}
                  className="h-7.5 px-3 rounded-lg border border-emerald-700 text-emerald-800 hover:bg-emerald-50 disabled:opacity-40 text-[11px] font-semibold cursor-pointer shrink-0"
                >
                  手动绑定
                </button>
              </form>
            </div>
          )}
        </div>
      ) : !isBoundCaoliao ? (
        <p className="text-[11px] text-amber-700 flex items-center gap-1">
          <ImageIcon className="w-3.5 h-3.5 shrink-0" />
          <span>未绑定草料活码，当前展示院内资产溯源码。</span>
        </p>
      ) : null}
    </div>
  );
};
