import { RegulatoryAttachment } from '../types/regulatoryPlatformTypes';

export interface ExtractedMailingDefaults {
  recipientWindow: string;
  recipientAddress: string;
  recipientPhone: string;
  hasMailingCue: boolean;
}

export function extractMailingDefaultsFromRemarks(remarks?: string): ExtractedMailingDefaults {
  const text = (remarks || '').trim();
  if (!text) {
    return { recipientWindow: '', recipientAddress: '', recipientPhone: '', hasMailingCue: false };
  }

  const hasMailingCue = /邮寄|窗口|收件|纸质|政务服务|地址/.test(text);

  // Extract phone numbers (landline like 0531 82083225 / 0531-82083225 or 11-digit mobile)
  const phoneMatches = text.match(/(?:0\d{2,3}[-\s]?\d{7,8}|1[3-9]\d{9})/g) || [];
  const recipientPhone = Array.from(new Set(phoneMatches.map(p => p.replace(/\s+/g, '-')))).join(' / ');

  // Extract recipient window / receiver
  let recipientWindow = '';
  const windowMatch = text.match(/收件人[：:\s]*([^\s，。,；;]+)/);
  if (windowMatch?.[1]) {
    recipientWindow = windowMatch[1].trim();
  } else {
    const winFallback = text.match(/([A-Za-z0-9]+窗口|政务服务中心[^\s，。]*窗口)/);
    if (winFallback?.[1]) {
      recipientWindow = winFallback[1].trim();
    }
  }

  // Extract address portion after 邮寄： if present
  let recipientAddress = '';
  const addrAfterMail = text.match(/邮寄[：:\s]*([^收\n]+)/);
  if (addrAfterMail?.[1]) {
    recipientAddress = addrAfterMail[1]
      .replace(/(?:0\d{2,3}[-\s]?\d{7,8}|1[3-9]\d{9})/g, '')
      .trim();
  } else if (hasMailingCue) {
    recipientAddress = text
      .replace(/收件人[：:\s]*[^\s，。,；;]+/g, '')
      .replace(/(?:0\d{2,3}[-\s]?\d{7,8}|1[3-9]\d{9})/g, '')
      .trim();
  }

  return {
    recipientWindow,
    recipientAddress,
    recipientPhone,
    hasMailingCue
  };
}

export function isSafeHttpUrl(url?: string): boolean {
  if (!url || url === '#') return false;
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

export function formatBytesToLabel(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 KB';
  if (bytes < 1024 * 1024) {
    return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  }
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function inferDocFileType(mimeType: string, fileName: string): 'pdf' | 'doc' | 'image' | 'zip' {
  const lower = fileName.toLowerCase();
  if (mimeType === 'application/pdf' || lower.endsWith('.pdf')) return 'pdf';
  if (mimeType.startsWith('image/') || /\.(png|jpe?g|webp)$/.test(lower)) return 'image';
  if (lower.endsWith('.zip') || lower.endsWith('.rar')) return 'zip';
  return 'doc';
}

export async function uploadRegulatoryAttachmentFile(file: File): Promise<RegulatoryAttachment> {
  const MAX_BYTES = 10 * 1024 * 1024;
  if (file.size > MAX_BYTES) {
    throw new Error(`文件「${file.name}」超过 10MB 限制，请压缩扫描件后重新上传。`);
  }

  const dataBase64 = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      const commaIdx = result.indexOf(',');
      resolve(commaIdx >= 0 ? result.slice(commaIdx + 1) : result);
    };
    reader.onerror = () => reject(new Error(`无法读取文件「${file.name}」`));
    reader.readAsDataURL(file);
  });

  const resp = await fetch('/api/regulatory/upload', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      fileName: file.name,
      mimeType: file.type || 'application/octet-stream',
      dataBase64
    })
  });

  const payload = await resp.json().catch(() => null);
  if (!resp.ok || !payload?.success || !payload?.data) {
    throw new Error(payload?.error || `文件「${file.name}」上传失败 (HTTP ${resp.status})`);
  }

  return payload.data as RegulatoryAttachment;
}
