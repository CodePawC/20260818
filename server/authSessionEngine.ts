import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import type express from 'express';
import type { UserIdentityLike } from '../src/utils/rbacPolicy';

export interface VerifiedSessionUser extends UserIdentityLike {
  id: string;
  employeeNo: string;
  name: string;
  role: string;
  departmentName: string;
  organization?: string;
  stakeholderCategory?: string;
  isAdmin: boolean;
}

export interface StoredAuthSession {
  sid: string;
  accountKey: string;
  portalType: 'staff' | 'vendor';
  user: VerifiedSessionUser;
  vendorId?: string;
  auditFromAdmin?: boolean;
  rememberMe: boolean;
  createdAt: string;
  lastSeenAt: string;
  expiresAt: number;
  ip: string;
  userAgent: string;
}

export type AuthAuditAction =
  | 'login_success'
  | 'login_failed'
  | 'account_locked'
  | 'logout'
  | 'logout_others'
  | 'password_changed'
  | 'screen_unlocked'
  | 'admin_reset_password'
  | 'admin_unlock_account'
  | 'admin_audit_switch'
  | 'partner_portal_authorized'
  | 'partner_portal_revoked';

export interface AuthAuditLogEntry {
  id: string;
  timestamp: string;
  action: AuthAuditAction;
  outcome: 'success' | 'failure';
  accountKey: string;
  employeeNo?: string;
  userName?: string;
  actorEmpNo?: string;
  actorName?: string;
  portalType: 'staff' | 'vendor';
  ip: string;
  deviceSummary: string;
  detail: string;
}

interface SessionsFile {
  version: number;
  sessions: Record<string, StoredAuthSession>;
}

interface AuditLogsFile {
  version: number;
  logs: AuthAuditLogEntry[];
}

export interface SignedTokenPayload {
  sid: string;
  ak: string;
  pt: 'staff' | 'vendor';
  exp: number;
}

export const SESSION_COOKIE_NAME = 'medtech_sid';
const REMEMBER_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 days
const EPHEMERAL_TTL_MS = 12 * 60 * 60 * 1000; // 12 hours
const MAX_AUDIT_LOGS = 500;

export function getClientIp(req: express.Request): string {
  const forwarded = req.headers['x-forwarded-for'];
  if (typeof forwarded === 'string' && forwarded.trim()) {
    return forwarded.split(',')[0].trim();
  }
  return req.socket?.remoteAddress || req.ip || '127.0.0.1';
}

export function summarizeUserAgent(uaHeader: unknown): string {
  const ua = typeof uaHeader === 'string' ? uaHeader : '';
  if (!ua) return '未知终端';
  let browser = '浏览器';
  if (/Edg\//i.test(ua)) browser = 'Edge';
  else if (/Chrome\//i.test(ua) && !/Edg\//i.test(ua)) browser = 'Chrome';
  else if (/Safari\//i.test(ua) && !/Chrome\//i.test(ua)) browser = 'Safari';
  else if (/Firefox\//i.test(ua)) browser = 'Firefox';
  else if (/curl|node|undici/i.test(ua)) browser = 'API 客户端';

  let os = '';
  if (/Windows/i.test(ua)) os = 'Windows';
  else if (/Mac OS X|Macintosh/i.test(ua)) os = 'macOS';
  else if (/iPhone|iPad/i.test(ua)) os = 'iOS';
  else if (/Android/i.test(ua)) os = 'Android';
  else if (/Linux/i.test(ua)) os = 'Linux';

  return os ? `${browser} / ${os}` : browser;
}

export function parseCookies(cookieHeader: unknown): Record<string, string> {
  const out: Record<string, string> = {};
  if (typeof cookieHeader !== 'string' || !cookieHeader.trim()) return out;
  const pairs = cookieHeader.split(';');
  for (const pair of pairs) {
    const idx = pair.indexOf('=');
    if (idx <= 0) continue;
    const key = pair.slice(0, idx).trim();
    const val = pair.slice(idx + 1).trim();
    if (key) {
      try {
        out[key] = decodeURIComponent(val);
      } catch {
        out[key] = val;
      }
    }
  }
  return out;
}

function isSecureRequest(req: express.Request): boolean {
  const proto = String(req.headers['x-forwarded-proto'] || '').toLowerCase();
  if (proto.includes('https')) return true;
  if (req.secure) return true;
  const host = String(req.headers['x-forwarded-host'] || req.headers.host || '').toLowerCase();
  return Boolean(host) && !host.startsWith('localhost') && !host.startsWith('127.0.0.1');
}

export function setSessionCookie(
  req: express.Request,
  res: express.Response,
  token: string,
  rememberMe: boolean
): void {
  const secure = isSecureRequest(req);
  const parts = [
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}`,
    'Path=/',
    'HttpOnly'
  ];
  if (secure) {
    parts.push('Secure', 'SameSite=None', 'Partitioned');
  } else {
    parts.push('SameSite=Lax');
  }
  if (rememberMe) {
    parts.push(`Max-Age=${Math.floor(REMEMBER_TTL_MS / 1000)}`);
  }
  res.append('Set-Cookie', parts.join('; '));
}

export function clearSessionCookie(req: express.Request, res: express.Response): void {
  const secure = isSecureRequest(req);
  const parts = [
    `${SESSION_COOKIE_NAME}=`,
    'Path=/',
    'HttpOnly',
    'Max-Age=0',
    'Expires=Thu, 01 Jan 1970 00:00:00 GMT'
  ];
  if (secure) {
    parts.push('Secure', 'SameSite=None', 'Partitioned');
  } else {
    parts.push('SameSite=Lax');
  }
  res.append('Set-Cookie', parts.join('; '));
}

function isSafeCookieMutationOrigin(req: express.Request): boolean {
  const method = req.method.toUpperCase();
  if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS') {
    return true;
  }
  if (req.headers['x-requested-with']) {
    return true;
  }
  const origin = typeof req.headers.origin === 'string' ? req.headers.origin : '';
  const host = String(req.headers['x-forwarded-host'] || req.headers.host || '').toLowerCase();
  if (origin && host) {
    try {
      const originHost = new URL(origin).host.toLowerCase();
      return originHost === host;
    } catch {
      return false;
    }
  }
  return false;
}

export function createAuthSessionEngine(deps: {
  dataDir: string;
  atomicWriteJsonFile: (filePath: string, data: unknown) => void;
}) {
  const { dataDir, atomicWriteJsonFile } = deps;
  const sessionsFile = path.join(dataDir, 'auth_sessions.json');
  const auditLogsFile = path.join(dataDir, 'auth_audit_logs.json');

  // Signing key: read from process.env with cryptographic random fallback
  const signingSecret =
    String(process.env.AUTH_SESSION_SECRET || '').trim() ||
    crypto.randomBytes(32).toString('hex');

  const signToken = (payload: SignedTokenPayload): string => {
    const encodedPayload = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
    const sig = crypto
      .createHmac('sha256', signingSecret)
      .update(encodedPayload)
      .digest('base64url');
    return `${encodedPayload}.${sig}`;
  };

  const verifySignedToken = (token: string): SignedTokenPayload | null => {
    if (!token || typeof token !== 'string') return null;
    const dotIdx = token.indexOf('.');
    if (dotIdx <= 0) return null;
    const encodedPayload = token.slice(0, dotIdx);
    const providedSig = token.slice(dotIdx + 1);
    if (!encodedPayload || !providedSig) return null;

    try {
      const expectedSig = crypto
        .createHmac('sha256', signingSecret)
        .update(encodedPayload)
        .digest('base64url');
      const a = Buffer.from(providedSig, 'utf8');
      const b = Buffer.from(expectedSig, 'utf8');
      if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
        return null;
      }
      const parsed = JSON.parse(
        Buffer.from(encodedPayload, 'base64url').toString('utf8')
      ) as SignedTokenPayload;
      if (!parsed?.sid || !parsed?.ak || typeof parsed.exp !== 'number') {
        return null;
      }
      if (parsed.exp <= Date.now()) {
        return null;
      }
      return parsed;
    } catch {
      return null;
    }
  };

  const loadSessions = (): SessionsFile => {
    try {
      if (fs.existsSync(sessionsFile)) {
        const parsed = JSON.parse(fs.readFileSync(sessionsFile, 'utf8'));
        if (parsed && typeof parsed === 'object' && parsed.sessions && typeof parsed.sessions === 'object') {
          return parsed as SessionsFile;
        }
      }
    } catch (err) {
      console.warn('[AuthSession] Failed to load auth_sessions.json:', err);
    }
    return { version: 1, sessions: {} };
  };

  let sessionsCache: SessionsFile = loadSessions();

  const pruneAndSaveSessions = () => {
    const now = Date.now();
    for (const [sid, session] of Object.entries(sessionsCache.sessions)) {
      if (!session || session.expiresAt <= now) {
        delete sessionsCache.sessions[sid];
      }
    }
    try {
      atomicWriteJsonFile(sessionsFile, sessionsCache);
    } catch (err) {
      console.error('[AuthSession] Failed to save auth_sessions.json:', err);
    }
  };

  const loadAuditLogs = (): AuditLogsFile => {
    try {
      if (fs.existsSync(auditLogsFile)) {
        const parsed = JSON.parse(fs.readFileSync(auditLogsFile, 'utf8'));
        if (parsed && Array.isArray(parsed.logs)) {
          return parsed as AuditLogsFile;
        }
      }
    } catch (err) {
      console.warn('[AuthAudit] Failed to load auth_audit_logs.json:', err);
    }
    return { version: 1, logs: [] };
  };

  let auditLogsCache: AuditLogsFile = loadAuditLogs();

  const recordAuditLog = (
    entry: Omit<AuthAuditLogEntry, 'id' | 'timestamp'>
  ): AuthAuditLogEntry => {
    const fullEntry: AuthAuditLogEntry = {
      id: `AUD-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`,
      timestamp: new Date().toISOString(),
      ...entry
    };
    auditLogsCache.logs.unshift(fullEntry);
    if (auditLogsCache.logs.length > MAX_AUDIT_LOGS) {
      auditLogsCache.logs = auditLogsCache.logs.slice(0, MAX_AUDIT_LOGS);
    }
    try {
      atomicWriteJsonFile(auditLogsFile, auditLogsCache);
    } catch (err) {
      console.error('[AuthAudit] Failed to save auth_audit_logs.json:', err);
    }
    return fullEntry;
  };

  const createSession = (params: {
    accountKey: string;
    portalType: 'staff' | 'vendor';
    user: VerifiedSessionUser;
    vendorId?: string;
    auditFromAdmin?: boolean;
    rememberMe: boolean;
    req: express.Request;
  }): { session: StoredAuthSession; token: string } => {
    const sid = crypto.randomBytes(24).toString('hex');
    const now = Date.now();
    const ttl = params.rememberMe ? REMEMBER_TTL_MS : EPHEMERAL_TTL_MS;
    const expiresAt = now + ttl;
    const isoNow = new Date(now).toISOString();

    const session: StoredAuthSession = {
      sid,
      accountKey: params.accountKey,
      portalType: params.portalType,
      user: params.user,
      vendorId: params.vendorId,
      auditFromAdmin: Boolean(params.auditFromAdmin),
      rememberMe: params.rememberMe,
      createdAt: isoNow,
      lastSeenAt: isoNow,
      expiresAt,
      ip: getClientIp(params.req),
      userAgent: summarizeUserAgent(params.req.headers['user-agent'])
    };

    sessionsCache.sessions[sid] = session;
    pruneAndSaveSessions();

    const token = signToken({
      sid,
      ak: params.accountKey,
      pt: params.portalType,
      exp: expiresAt
    });

    return { session, token };
  };

  const verifySessionFromRequest = (
    req: express.Request
  ): { session: StoredAuthSession; token: string; source: 'bearer' | 'cookie' } | null => {
    const authHeader = String(req.headers.authorization || '').trim();
    let token = '';
    let source: 'bearer' | 'cookie' = 'bearer';

    if (authHeader.toLowerCase().startsWith('bearer ')) {
      token = authHeader.slice(7).trim();
      source = 'bearer';
    } else {
      const cookies = parseCookies(req.headers.cookie);
      if (cookies[SESSION_COOKIE_NAME]) {
        // Enforce Origin/X-Requested-With check on cookie-authenticated mutations
        if (!isSafeCookieMutationOrigin(req)) {
          return null;
        }
        token = cookies[SESSION_COOKIE_NAME];
        source = 'cookie';
      }
    }

    if (!token) return null;

    const payload = verifySignedToken(token);
    if (!payload) return null;

    const session = sessionsCache.sessions[payload.sid];
    if (!session) return null;
    if (session.expiresAt <= Date.now()) {
      delete sessionsCache.sessions[payload.sid];
      pruneAndSaveSessions();
      return null;
    }

    // Update lastSeenAt periodically (every 60s max to avoid excessive disk I/O)
    const nowMs = Date.now();
    const lastSeenMs = Date.parse(session.lastSeenAt || '') || 0;
    if (nowMs - lastSeenMs > 60_000) {
      session.lastSeenAt = new Date(nowMs).toISOString();
      pruneAndSaveSessions();
    }

    return { session, token, source };
  };

  const revokeSessionById = (sid: string): boolean => {
    if (!sid || !sessionsCache.sessions[sid]) return false;
    delete sessionsCache.sessions[sid];
    pruneAndSaveSessions();
    return true;
  };

  const revokeSessionsForAccount = (accountKey: string, exceptSid?: string): number => {
    let revoked = 0;
    for (const [sid, session] of Object.entries(sessionsCache.sessions)) {
      if (session.accountKey === accountKey && sid !== exceptSid) {
        delete sessionsCache.sessions[sid];
        revoked++;
      }
    }
    if (revoked > 0) {
      pruneAndSaveSessions();
    }
    return revoked;
  };

  const countActiveSessions = (accountKey?: string): number => {
    const now = Date.now();
    let count = 0;
    for (const session of Object.values(sessionsCache.sessions)) {
      if (session.expiresAt > now) {
        if (!accountKey || session.accountKey === accountKey) {
          count++;
        }
      }
    }
    return count;
  };

  const getActiveSessionsByAccount = (): Record<string, number> => {
    const now = Date.now();
    const map: Record<string, number> = {};
    for (const session of Object.values(sessionsCache.sessions)) {
      if (session.expiresAt > now) {
        map[session.accountKey] = (map[session.accountKey] || 0) + 1;
      }
    }
    return map;
  };

  const getAuditLogs = (opts?: { accountKey?: string; limit?: number }): AuthAuditLogEntry[] => {
    const limit = Math.min(Math.max(opts?.limit || 50, 1), 200);
    const list = opts?.accountKey
      ? auditLogsCache.logs.filter((l) => l.accountKey === opts.accountKey)
      : auditLogsCache.logs;
    return list.slice(0, limit);
  };

  return {
    createSession,
    verifySessionFromRequest,
    revokeSessionById,
    revokeSessionsForAccount,
    countActiveSessions,
    getActiveSessionsByAccount,
    recordAuditLog,
    getAuditLogs
  };
}

export type AuthSessionEngine = ReturnType<typeof createAuthSessionEngine>;
