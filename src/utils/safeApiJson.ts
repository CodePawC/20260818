export interface ApiJsonEnvelope<T = any> {
  success?: boolean;
  error?: string;
  data?: T;
  [key: string]: any;
}

/**
 * 安全解析后端 /api/* 响应，防止在反向代理超时(502/504)、请求体过大(413)或服务重启瞬间
 * 返回 HTML 页面时抛出原始的 "Unexpected token '<', <!doctype ... is not valid JSON" 错误。
 */
export async function parseApiJsonResponse<T = ApiJsonEnvelope>(
  res: Response,
  fallbackError = '接口响应异常，请稍后重试'
): Promise<T> {
  const rawText = await res.text();
  const trimmed = rawText.trim();

  if (!trimmed) {
    if (!res.ok) {
      throw new Error(`${fallbackError}（HTTP ${res.status}）`);
    }
    return {} as T;
  }

  const looksLikeHtml =
    trimmed.startsWith('<!doctype') ||
    trimmed.startsWith('<!DOCTYPE') ||
    trimmed.startsWith('<html') ||
    trimmed.startsWith('<HTML') ||
    trimmed.startsWith('<');

  if (looksLikeHtml) {
    if (res.status === 413) {
      throw new Error('上传的图片体积过大，超出网关传输上限，请减少图片数量后重试。');
    }
    if (res.status === 504 || res.status === 502 || res.status === 503) {
      throw new Error('视觉识别服务响应超时或正在热身，请稍候几秒后重试（如上传了多张大图建议减少张数）。');
    }
    if (res.status === 404) {
      throw new Error('视觉识别接口暂不可用（HTTP 404），请刷新页面重新加载最新版本。');
    }
    throw new Error(`${fallbackError}（服务端返回了非 JSON 响应，HTTP ${res.status}，请刷新页面或稍后重试）`);
  }

  try {
    return JSON.parse(trimmed) as T;
  } catch {
    throw new Error(`${fallbackError}（数据解析失败，HTTP ${res.status}）`);
  }
}
