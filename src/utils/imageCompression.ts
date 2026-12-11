export interface CompressedImageResult {
  dataUrl: string;
  width: number;
  height: number;
  sizeKb: number;
}

const loadImageFromSrc = (src: string): Promise<HTMLImageElement> => {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('无法解析所选图片，请确认文件未损坏'));
    img.src = src;
  });
};

const readFileAsDataUrl = (file: File): Promise<string> => {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        resolve(reader.result);
      } else {
        reject(new Error('读取图片数据失败'));
      }
    };
    reader.onerror = () => reject(new Error('读取本地图片失败'));
    reader.readAsDataURL(file);
  });
};

export async function compressImageFileToDataUrl(
  file: File,
  options?: { maxEdge?: number; quality?: number }
): Promise<CompressedImageResult> {
  const maxEdge = options?.maxEdge ?? 1080;
  const quality = options?.quality ?? 0.80;

  if (!file.type.startsWith('image/')) {
    throw new Error('请选择 JPG、PNG 或 WEBP 格式的静态图片');
  }

  const rawDataUrl = await readFileAsDataUrl(file);
  const img = await loadImageFromSrc(rawDataUrl);

  let targetW = img.naturalWidth || img.width;
  let targetH = img.naturalHeight || img.height;
  if (targetW <= 0 || targetH <= 0) {
    throw new Error('图片尺寸无效');
  }

  if (Math.max(targetW, targetH) > maxEdge) {
    const ratio = maxEdge / Math.max(targetW, targetH);
    targetW = Math.max(1, Math.round(targetW * ratio));
    targetH = Math.max(1, Math.round(targetH * ratio));
  }

  const canvas = document.createElement('canvas');
  canvas.width = targetW;
  canvas.height = targetH;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('浏览器画布初始化失败，无法压缩图片');
  }

  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, targetW, targetH);
  ctx.drawImage(img, 0, 0, targetW, targetH);

  const dataUrl = canvas.toDataURL('image/jpeg', quality);
  const base64Part = dataUrl.split(',')[1] || '';
  const sizeKb = Math.max(1, Math.round((base64Part.length * 3) / 4 / 1024));

  return {
    dataUrl,
    width: targetW,
    height: targetH,
    sizeKb
  };
}

export function captureVideoFrameToDataUrl(
  videoEl: HTMLVideoElement,
  options?: { maxEdge?: number; quality?: number }
): CompressedImageResult {
  const maxEdge = options?.maxEdge ?? 1080;
  const quality = options?.quality ?? 0.82;

  let targetW = videoEl.videoWidth || 1280;
  let targetH = videoEl.videoHeight || 720;
  if (Math.max(targetW, targetH) > maxEdge) {
    const ratio = maxEdge / Math.max(targetW, targetH);
    targetW = Math.max(1, Math.round(targetW * ratio));
    targetH = Math.max(1, Math.round(targetH * ratio));
  }

  const canvas = document.createElement('canvas');
  canvas.width = targetW;
  canvas.height = targetH;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('无法从摄像头捕获画面');
  }
  ctx.drawImage(videoEl, 0, 0, targetW, targetH);

  const dataUrl = canvas.toDataURL('image/jpeg', quality);
  const base64Part = dataUrl.split(',')[1] || '';
  const sizeKb = Math.max(1, Math.round((base64Part.length * 3) / 4 / 1024));

  return {
    dataUrl,
    width: targetW,
    height: targetH,
    sizeKb
  };
}
