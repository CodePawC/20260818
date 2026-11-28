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
  Trash2
} from 'lucide-react';

export interface CaoliaoLabelCardProps {
  equipmentId?: string;
  codeId?: string;
  caoliaoUrl?: string;
  caoliaoCodeName?: string;
  productName: string;
  model?: string;
  sn?: string;
  registrationNo?: string;
  department?: string;
  category?: string;
  labelImageUrl?: string;
  onSaveLabelImage?: (dataUrl: string, decodedQrText?: string | null) => Promise<void> | void;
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
  productName,
  model,
  sn,
  registrationNo,
  department,
  category,
  labelImageUrl,
  onSaveLabelImage,
  compact = false
}) => {
  const qrValue = caoliaoUrl || (codeId ? `https://cli.im/code/${codeId}` : `MEDTECH:${equipmentId || sn || productName}`);
  const [qrDataUrl, setQrDataUrl] = useState<string>('');
  const [viewMode, setViewMode] = useState<'generated' | 'uploaded'>(labelImageUrl ? 'uploaded' : 'generated');
  const [isUploading, setIsUploading] = useState(false);
  const [uploadNotice, setUploadNotice] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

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
          {codeId && (
            <span>
              code_id: <strong className="text-slate-900">{codeId}</strong>
            </span>
          )}
          {caoliaoUrl && (
            <>
              <span aria-hidden="true">·</span>
              <a
                href={caoliaoUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="text-emerald-700 hover:text-emerald-900 underline inline-flex items-center gap-1 truncate"
              >
                <span className="truncate">{caoliaoUrl}</span>
                <ExternalLink className="w-3 h-3 shrink-0" />
              </a>
            </>
          )}
        </div>

        <div className="flex items-center gap-2 shrink-0">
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
                className="px-3 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0 transition"
              >
                {isUploading ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <Upload className="w-3.5 h-3.5 text-emerald-600" />}
                <span>上传/识别草料标识图</span>
              </button>
            </>
          )}
          <button
            type="button"
            onClick={handleDownloadBadgePng}
            data-sound="export_download"
            className="px-3 py-1.5 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0 transition"
          >
            <Download className="w-3.5 h-3.5" />
            <span>下载标识牌 PNG</span>
          </button>
        </div>
      </div>

      {!caoliaoUrl && (
        <p className="text-[11px] text-amber-700 flex items-center gap-1">
          <ImageIcon className="w-3.5 h-3.5 shrink-0" />
          <span>当前设备暂未绑定草料在线活码 URL，二维码为院内资产编号溯源码。请点击“关联台账 code_id”同步。</span>
        </p>
      )}
    </div>
  );
};
