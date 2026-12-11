import type { AuthUser } from '../types';

const LEGACY_AUTH_STORAGE_KEY = 'hospital_medtech_current_user';

let activeMemoryUser: AuthUser | null = null;
let activeSessionToken: string | null = null;
let fetchPatched = false;

export function setAuthFetchUser(user: AuthUser | null): void {
  activeMemoryUser = user;
}

export function setAuthSessionToken(token: string | null): void {
  activeSessionToken = token && token.trim() ? token.trim() : null;
}

export function getAuthSessionToken(): string | null {
  return activeSessionToken;
}

export function clearAuthFetchSession(): void {
  activeMemoryUser = null;
  activeSessionToken = null;
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.removeItem(LEGACY_AUTH_STORAGE_KEY);
    }
    if (typeof sessionStorage !== 'undefined') {
      sessionStorage.removeItem(LEGACY_AUTH_STORAGE_KEY);
    }
  } catch {
    // ignore storage errors
  }
}

export function getActiveMemoryUser(): AuthUser | null {
  return activeMemoryUser;
}

/**
 * 全局增强 window.fetch：
 * 1. 为同源 /api/* 请求自动注入内存级签名会话令牌（Authorization: Bearer）与 CSRF 校验头，
 *    不将任何敏感令牌写入 localStorage/sessionStorage；
 * 2. 自动携带同源 HttpOnly 会话 Cookie（credentials: 'same-origin'）；
 * 3. 统一拦截 403 权限不足与 401 会话失效事件。
 */
export function initAuthFetchInterceptor(): void {
  if (fetchPatched || typeof window === 'undefined' || typeof window.fetch !== 'function') {
    return;
  }

  const rawFetch = window.fetch;
  const originalFetch = rawFetch.bind(window);

  const wrappedFetch = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const urlStr = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    const isApiCall =
      urlStr.startsWith('/api/') ||
      (typeof window !== 'undefined' && urlStr.startsWith(`${window.location.origin}/api/`));

    if (!isApiCall) {
      return originalFetch(input, init);
    }

    const mergedHeaders = new Headers(
      init?.headers || (typeof input !== 'string' && !(input instanceof URL) ? input.headers : undefined)
    );

    if (activeSessionToken && !mergedHeaders.has('Authorization')) {
      mergedHeaders.set('Authorization', `Bearer ${activeSessionToken}`);
    }
    if (!mergedHeaders.has('X-Requested-With')) {
      mergedHeaders.set('X-Requested-With', 'XMLHttpRequest');
    }

    const response = await originalFetch(input, {
      ...init,
      credentials: init?.credentials ?? 'same-origin',
      headers: mergedHeaders
    });

    if (response.status === 403) {
      // 仅当当前客户端确实持有已登录态时弹出岗位权限不足提示，避免未登录/会话失效期间误报
      if (activeSessionToken || activeMemoryUser) {
        try {
          const cloned = response.clone();
          const data = await cloned.json();
          const msg = data?.error || '权限不足：当前登录角色无权执行此操作';
          window.dispatchEvent(new CustomEvent('medtech:rbac-forbidden', { detail: { message: msg, url: urlStr } }));
        } catch {
          window.dispatchEvent(
            new CustomEvent('medtech:rbac-forbidden', {
              detail: { message: '权限不足：当前登录角色无权执行此操作', url: urlStr }
            })
          );
        }
      }
    } else if (
      response.status === 401 &&
      !urlStr.includes('/api/auth/login') &&
      !urlStr.includes('/api/auth/me') &&
      !urlStr.includes('/api/auth/logout') &&
      !urlStr.includes('/api/auth/verify-lock') &&
      (activeSessionToken || activeMemoryUser)
    ) {
      activeSessionToken = null;
      activeMemoryUser = null;
      window.dispatchEvent(
        new CustomEvent('medtech:auth-expired', {
          detail: { message: '登录会话已失效或服务已更新，请重新登录', url: urlStr }
        })
      );
    }

    return response;
  };

  try {
    const ownDesc = Object.getOwnPropertyDescriptor(window, 'fetch');
    if (ownDesc && !ownDesc.configurable) {
      if (ownDesc.writable) {
        (window as unknown as { fetch: typeof fetch }).fetch = wrappedFetch;
        fetchPatched = true;
      } else {
        console.warn('[authFetch] window.fetch is non-configurable and read-only; skipping global patch.');
      }
      return;
    }

    Object.defineProperty(window, 'fetch', {
      value: wrappedFetch,
      configurable: true,
      writable: true,
      enumerable: ownDesc?.enumerable ?? true
    });
    fetchPatched = true;
  } catch (err) {
    try {
      const proto = Object.getPrototypeOf(window);
      const protoDesc = proto ? Object.getOwnPropertyDescriptor(proto, 'fetch') : undefined;
      if (!protoDesc || protoDesc.writable || protoDesc.set) {
        (window as unknown as { fetch: typeof fetch }).fetch = wrappedFetch;
        fetchPatched = true;
        return;
      }
    } catch {
      // Ignore fallback error
    }
    console.warn('[authFetch] Failed to patch window.fetch cleanly:', err);
  }
}
