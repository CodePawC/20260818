import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { createPortal } from 'react-dom';
import {
  X,
  Shield,
  KeyRound,
  LogOut,
  RefreshCw,
  Search,
  Unlock,
  RotateCcw,
  AlertCircle,
  CheckCircle2,
  Clock,
  Users
} from 'lucide-react';
import type { AuthUser } from '../types';

interface AuditLogItem {
  id: string;
  timestamp: string;
  action: string;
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

interface AdminAccountSecurityRow {
  accountKey: string;
  portalType: 'staff' | 'vendor';
  displayCode: string;
  name: string;
  departmentName: string;
  role: string;
  isDefaultPassword: boolean;
  isLocked: boolean;
  lockedUntil: number | null;
  failedAttempts: number;
  loginCount: number;
  lastLoginAt: string | null;
  passwordUpdatedAt: string | null;
  activeSessions: number;
}

interface AccountSecurityModalProps {
  isOpen: boolean;
  onClose: () => void;
  currentUser: AuthUser;
  isDefaultPassword: boolean;
  loginCount?: number;
  onRequestChangePassword: () => void;
}

const ACTION_LABEL_MAP: Record<string, string> = {
  login_success: '登录成功',
  login_failed: '登录校验失败',
  account_locked: '密码错误触发锁定',
  logout: '主动退出登录',
  logout_others: '下线其他终端',
  password_changed: '自助修改密码',
  screen_unlocked: '工作站锁屏解锁',
  admin_reset_password: '管理员重置密码',
  admin_unlock_account: '管理员解除锁定',
  admin_audit_switch: '管理员权限审计切换'
};

function formatTime(iso?: string | null): string {
  if (!iso) return '—';
  try {
    return new Date(iso).toLocaleString('zh-CN', {
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false
    });
  } catch {
    return iso;
  }
}

export const AccountSecurityModal: React.FC<AccountSecurityModalProps> = ({
  isOpen,
  onClose,
  currentUser,
  isDefaultPassword,
  loginCount = 1,
  onRequestChangePassword
}) => {
  const [activeTab, setActiveTab] = useState<'my' | 'admin'>('my');
  const [isLoading, setIsLoading] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // Personal state
  const [myLogs, setMyLogs] = useState<AuditLogItem[]>([]);
  const [myActiveSessions, setMyActiveSessions] = useState<number>(1);
  const [isRevokingOthers, setIsRevokingOthers] = useState(false);

  // Admin state
  const [adminSummary, setAdminSummary] = useState({
    lockedCount: 0,
    totalActiveSessions: 0,
    customPasswordCount: 0
  });
  const [adminAccounts, setAdminAccounts] = useState<AdminAccountSecurityRow[]>([]);
  const [adminAuditLogs, setAdminAuditLogs] = useState<AuditLogItem[]>([]);
  const [accountQuery, setAccountQuery] = useState('');
  const [resetTarget, setResetTarget] = useState<AdminAccountSecurityRow | null>(null);
  const [tempPasswordInput, setTempPasswordInput] = useState('');
  const [busyAccountKey, setBusyAccountKey] = useState<string | null>(null);

  const loadPersonalData = useCallback(async () => {
    setIsLoading(true);
    try {
      const res = await fetch('/api/auth/my-audit-logs');
      const payload = await res.json().catch(() => null);
      if (res.ok && payload?.success) {
        setMyLogs(Array.isArray(payload.data) ? payload.data : []);
        setMyActiveSessions(Number(payload.activeSessionCount || 1));
      }
    } finally {
      setIsLoading(false);
    }
  }, []);

  const loadAdminData = useCallback(async () => {
    if (!currentUser.isAdmin) return;
    setIsLoading(true);
    try {
      const res = await fetch('/api/auth/admin/accounts-security');
      const payload = await res.json().catch(() => null);
      if (res.ok && payload?.success) {
        setAdminSummary(
          payload.summary || { lockedCount: 0, totalActiveSessions: 0, customPasswordCount: 0 }
        );
        setAdminAccounts(Array.isArray(payload.accounts) ? payload.accounts : []);
        setAdminAuditLogs(Array.isArray(payload.auditLogs) ? payload.auditLogs : []);
      } else if (payload?.error) {
        setFeedback({ type: 'error', text: payload.error });
      }
    } finally {
      setIsLoading(false);
    }
  }, [currentUser.isAdmin]);

  useEffect(() => {
    if (!isOpen) return;
    setFeedback(null);
    setResetTarget(null);
    setTempPasswordInput('');
    if (activeTab === 'admin' && currentUser.isAdmin) {
      loadAdminData();
    } else {
      loadPersonalData();
    }
  }, [isOpen, activeTab, currentUser.isAdmin, loadPersonalData, loadAdminData]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  const handleRevokeOtherSessions = async () => {
    setFeedback(null);
    setIsRevokingOthers(true);
    try {
      const res = await fetch('/api/auth/logout-others', { method: 'POST' });
      const payload = await res.json().catch(() => null);
      if (res.ok && payload?.success) {
        setMyActiveSessions(Number(payload.activeSessionCount || 1));
        setFeedback({
          type: 'success',
          text:
            payload.revokedCount > 0
              ? `已强制下线其他终端会话 ${payload.revokedCount} 个`
              : '当前仅此终端在线，无其他活跃会话'
        });
        loadPersonalData();
      } else {
        setFeedback({ type: 'error', text: payload?.error || '下线其他终端失败' });
      }
    } finally {
      setIsRevokingOthers(false);
    }
  };

  const handleUnlockAccount = async (row: AdminAccountSecurityRow) => {
    setFeedback(null);
    setBusyAccountKey(row.accountKey);
    try {
      const res = await fetch('/api/auth/admin/unlock-account', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ accountKey: row.accountKey })
      });
      const payload = await res.json().catch(() => null);
      if (res.ok && payload?.success) {
        setFeedback({ type: 'success', text: `已解除 ${row.name}（${row.displayCode}）的登录锁定` });
        await loadAdminData();
      } else {
        setFeedback({ type: 'error', text: payload?.error || '解除锁定失败' });
      }
    } finally {
      setBusyAccountKey(null);
    }
  };

  const handleConfirmResetPassword = async () => {
    if (!resetTarget) return;
    setFeedback(null);
    const trimmedPwd = tempPasswordInput.trim();
    if (trimmedPwd && (trimmedPwd.length < 6 || trimmedPwd.length > 64)) {
      setFeedback({ type: 'error', text: '自定义临时密码长度须为 6 至 64 位' });
      return;
    }

    setBusyAccountKey(resetTarget.accountKey);
    try {
      const res = await fetch('/api/auth/admin/reset-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          accountKey: resetTarget.accountKey,
          temporaryPassword: trimmedPwd || undefined
        })
      });
      const payload = await res.json().catch(() => null);
      if (res.ok && payload?.success) {
        setFeedback({
          type: 'success',
          text: `${resetTarget.name}（${resetTarget.displayCode}）：${payload.message}`
        });
        setResetTarget(null);
        setTempPasswordInput('');
        await loadAdminData();
      } else {
        setFeedback({ type: 'error', text: payload?.error || '密码重置失败' });
      }
    } finally {
      setBusyAccountKey(null);
    }
  };

  const filteredAdminAccounts = useMemo(() => {
    const q = accountQuery.trim().toLowerCase();
    if (!q) return adminAccounts;
    return adminAccounts.filter(
      (a) =>
        a.name.toLowerCase().includes(q) ||
        a.displayCode.toLowerCase().includes(q) ||
        a.departmentName.toLowerCase().includes(q) ||
        a.role.toLowerCase().includes(q)
    );
  }, [adminAccounts, accountQuery]);

  if (!isOpen || typeof document === 'undefined') return null;

  return createPortal(
    <div
      className="fixed inset-0 z-[100] bg-black/45 backdrop-blur-[2px] flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-[780px] max-h-[86vh] rounded-[14px] bg-[var(--app-surface)] border border-[var(--app-border-strong)] shadow-2xl flex flex-col overflow-hidden text-[var(--app-text)]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-6 py-4 border-b border-[var(--app-border)] flex items-center justify-between gap-4 shrink-0">
          <div className="min-w-0">
            <h3 className="text-[1rem] font-semibold text-[var(--app-text)] flex items-center gap-2">
              <Shield className="w-4 h-4 text-[var(--app-accent)] shrink-0" strokeWidth={1.9} />
              <span>账号与登录安全中心</span>
            </h3>
            <p className="text-[0.75rem] text-[var(--app-text-muted)] mt-0.5 truncate">
              {currentUser.name} · <span className="font-mono tabular-nums">{currentUser.employeeNo}</span> ·{' '}
              {currentUser.departmentName || '全院'}
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => (activeTab === 'admin' ? loadAdminData() : loadPersonalData())}
              disabled={isLoading}
              className="h-8 px-2.5 rounded-[8px] border border-[var(--app-border)] hover:bg-[var(--app-surface-hover)] text-[0.75rem] text-[var(--app-text-secondary)] inline-flex items-center gap-1.5 cursor-pointer"
              title="刷新安全数据"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? 'animate-spin' : ''}`} />
              <span>刷新</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              className="w-8 h-8 rounded-[8px] flex items-center justify-center text-[var(--app-text-muted)] hover:bg-[var(--app-surface-hover)] hover:text-[var(--app-text)] cursor-pointer"
              aria-label="关闭安全中心"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Admin / Personal Segmented Tabs */}
        {currentUser.isAdmin && (
          <div className="px-6 pt-3 pb-0 border-b border-[var(--app-border)] flex items-center gap-5 shrink-0">
            <button
              type="button"
              onClick={() => setActiveTab('my')}
              className={`pb-2.5 text-[0.8125rem] font-medium border-b-2 transition-colors cursor-pointer ${
                activeTab === 'my'
                  ? 'border-[var(--app-accent)] text-[var(--app-text)]'
                  : 'border-transparent text-[var(--app-text-muted)] hover:text-[var(--app-text)]'
              }`}
            >
              我的登录与会话安全
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('admin')}
              className={`pb-2.5 text-[0.8125rem] font-medium border-b-2 transition-colors cursor-pointer inline-flex items-center gap-1.5 ${
                activeTab === 'admin'
                  ? 'border-[var(--app-accent)] text-[var(--app-text)]'
                  : 'border-transparent text-[var(--app-text-muted)] hover:text-[var(--app-text)]'
              }`}
            >
              <Users className="w-3.5 h-3.5" />
              <span>全院账号管控</span>
            </button>
          </div>
        )}

        {/* Body */}
        <div className="flex-1 min-h-0 overflow-y-auto p-6 space-y-5">
          {feedback && (
            <div
              className={`rounded-[10px] border px-3.5 py-2.5 flex items-center gap-2 text-[0.8125rem] ${
                feedback.type === 'success'
                  ? 'border-[#10B981]/30 bg-[#10B981]/[0.08] text-[#047857] dark:text-[#34D399]'
                  : 'border-[#FF3B30]/30 bg-[#FF3B30]/[0.08] text-[#D70015] dark:text-[#FF6961]'
              }`}
            >
              {feedback.type === 'success' ? (
                <CheckCircle2 className="w-4 h-4 shrink-0" />
              ) : (
                <AlertCircle className="w-4 h-4 shrink-0" />
              )}
              <span>{feedback.text}</span>
            </div>
          )}

          {activeTab === 'my' ? (
            <>
              {/* Personal Summary Row */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="rounded-[10px] border border-[var(--app-border)] bg-[var(--app-bg)] p-3.5">
                  <div className="text-[0.75rem] text-[var(--app-text-muted)]">活跃登录终端</div>
                  <div className="mt-1.5 flex items-baseline justify-between gap-2">
                    <span className="text-[1.25rem] font-semibold font-mono tabular-nums text-[var(--app-text)]">
                      {myActiveSessions}
                    </span>
                    <button
                      type="button"
                      disabled={isRevokingOthers}
                      onClick={handleRevokeOtherSessions}
                      className="text-[0.75rem] font-medium text-[var(--app-accent)] hover:underline inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                    >
                      <LogOut className="w-3 h-3" />
                      <span>下线其他终端</span>
                    </button>
                  </div>
                </div>

                <div className="rounded-[10px] border border-[var(--app-border)] bg-[var(--app-bg)] p-3.5">
                  <div className="text-[0.75rem] text-[var(--app-text-muted)]">密码安全状态</div>
                  <div className="mt-1.5 flex items-baseline justify-between gap-2">
                    <span
                      className={`text-[0.875rem] font-semibold ${
                        isDefaultPassword
                          ? 'text-[#B45309] dark:text-[#FBBF24]'
                          : 'text-[#047857] dark:text-[#34D399]'
                      }`}
                    >
                      {isDefaultPassword ? '初始默认密码' : '已设独立密码'}
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        onRequestChangePassword();
                      }}
                      className="text-[0.75rem] font-medium text-[var(--app-accent)] hover:underline inline-flex items-center gap-1 cursor-pointer"
                    >
                      <KeyRound className="w-3 h-3" />
                      <span>修改密码</span>
                    </button>
                  </div>
                </div>

                <div className="rounded-[10px] border border-[var(--app-border)] bg-[var(--app-bg)] p-3.5">
                  <div className="text-[0.75rem] text-[var(--app-text-muted)]">累计登录次数</div>
                  <div className="mt-1.5">
                    <span className="text-[1.25rem] font-semibold font-mono tabular-nums text-[var(--app-text)]">
                      {loginCount}
                    </span>
                  </div>
                </div>
              </div>

              {/* Personal Audit Log Table */}
              <div>
                <div className="flex items-center justify-between mb-2.5">
                  <h4 className="text-[0.8125rem] font-semibold text-[var(--app-text)] flex items-center gap-1.5">
                    <Clock className="w-3.5 h-3.5 text-[var(--app-text-muted)]" />
                    <span>本人近期登录与安全操作记录</span>
                  </h4>
                  <span className="text-[0.75rem] text-[var(--app-text-muted)] font-mono tabular-nums">
                    最近 {myLogs.length} 条
                  </span>
                </div>

                <div className="border border-[var(--app-border)] rounded-[10px] overflow-hidden">
                  {myLogs.length === 0 ? (
                    <div className="py-8 text-center text-[0.8125rem] text-[var(--app-text-muted)]">
                      {isLoading ? '正在加载登录审计记录…' : '暂无历史记录'}
                    </div>
                  ) : (
                    <div className="divide-y divide-[var(--app-border)]">
                      {myLogs.map((log) => (
                        <div
                          key={log.id}
                          className="px-3.5 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-1.5 text-[0.8125rem]"
                        >
                          <div className="min-w-0">
                            <div className="flex items-center gap-2">
                              <span
                                className={`font-medium ${
                                  log.outcome === 'success'
                                    ? 'text-[var(--app-text)]'
                                    : 'text-[#D70015] dark:text-[#FF6961]'
                                }`}
                              >
                                {ACTION_LABEL_MAP[log.action] || log.action}
                              </span>
                              <span className="text-[0.75rem] text-[var(--app-text-muted)]">·</span>
                              <span className="text-[0.75rem] text-[var(--app-text-secondary)] truncate">
                                {log.detail}
                              </span>
                            </div>
                            <div className="text-[0.75rem] text-[var(--app-text-muted)] mt-0.5 font-mono tabular-nums">
                              {log.deviceSummary} · IP {log.ip}
                            </div>
                          </div>
                          <div className="text-[0.75rem] font-mono tabular-nums text-[var(--app-text-muted)] shrink-0">
                            {formatTime(log.timestamp)}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </>
          ) : (
            <>
              {/* Admin Summary Metrics */}
              <div className="grid grid-cols-3 gap-3">
                <div className="rounded-[10px] border border-[var(--app-border)] bg-[var(--app-bg)] p-3.5">
                  <div className="text-[0.75rem] text-[var(--app-text-muted)]">当前锁定账号</div>
                  <div
                    className={`mt-1 text-[1.25rem] font-semibold font-mono tabular-nums ${
                      adminSummary.lockedCount > 0
                        ? 'text-[#D70015] dark:text-[#FF6961]'
                        : 'text-[var(--app-text)]'
                    }`}
                  >
                    {adminSummary.lockedCount}
                  </div>
                </div>
                <div className="rounded-[10px] border border-[var(--app-border)] bg-[var(--app-bg)] p-3.5">
                  <div className="text-[0.75rem] text-[var(--app-text-muted)]">全院活跃会话</div>
                  <div className="mt-1 text-[1.25rem] font-semibold font-mono tabular-nums text-[var(--app-text)]">
                    {adminSummary.totalActiveSessions}
                  </div>
                </div>
                <div className="rounded-[10px] border border-[var(--app-border)] bg-[var(--app-bg)] p-3.5">
                  <div className="text-[0.75rem] text-[var(--app-text-muted)]">已改独立密码账号</div>
                  <div className="mt-1 text-[1.25rem] font-semibold font-mono tabular-nums text-[var(--app-text)]">
                    {adminSummary.customPasswordCount}
                  </div>
                </div>
              </div>

              {/* Inline Password Reset Drawer */}
              {resetTarget && (
                <div className="rounded-[10px] border border-[var(--app-accent)]/40 bg-[var(--app-bg)] p-4 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <div className="text-[0.8125rem] font-semibold text-[var(--app-text)]">
                      重置账号密码：{resetTarget.name}（
                      <span className="font-mono">{resetTarget.displayCode}</span>）
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setResetTarget(null);
                        setTempPasswordInput('');
                      }}
                      className="text-[0.75rem] text-[var(--app-text-muted)] hover:text-[var(--app-text)] cursor-pointer"
                    >
                      取消
                    </button>
                  </div>
                  <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
                    <input
                      type="text"
                      value={tempPasswordInput}
                      onChange={(e) => setTempPasswordInput(e.target.value)}
                      placeholder="留空则恢复为默认初始密码；或输入 6 位以上自定义临时密码"
                      className="flex-1 h-9 px-3 rounded-[8px] border border-[var(--app-border-strong)] bg-[var(--app-surface)] text-[0.8125rem] text-[var(--app-text)] focus:outline-none focus:border-[var(--app-accent)]"
                    />
                    <button
                      type="button"
                      disabled={busyAccountKey === resetTarget.accountKey}
                      onClick={handleConfirmResetPassword}
                      className="h-9 px-4 rounded-[8px] bg-[var(--app-accent)] hover:opacity-95 disabled:opacity-60 text-white text-[0.8125rem] font-medium shrink-0 cursor-pointer"
                    >
                      确认重置并强制下线
                    </button>
                  </div>
                </div>
              )}

              {/* Account Security Table */}
              <div>
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-2.5">
                  <h4 className="text-[0.8125rem] font-semibold text-[var(--app-text)]">
                    院内职工与服务商账号状态
                  </h4>
                  <div className="relative w-full sm:w-64">
                    <Search className="w-3.5 h-3.5 text-[var(--app-text-muted)] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="text"
                      value={accountQuery}
                      onChange={(e) => setAccountQuery(e.target.value)}
                      placeholder="检索工号、姓名、科室…"
                      className="w-full h-8 pl-8 pr-2.5 rounded-[8px] border border-[var(--app-border)] bg-[var(--app-bg)] text-[0.75rem] text-[var(--app-text)] placeholder:text-[var(--app-text-muted)] focus:outline-none focus:border-[var(--app-accent)]"
                    />
                  </div>
                </div>

                <div className="border border-[var(--app-border)] rounded-[10px] overflow-x-auto">
                  <table className="w-full text-left border-collapse text-[0.8125rem]">
                    <thead>
                      <tr className="border-b border-[var(--app-border)] bg-[var(--app-bg)] text-[0.75rem] text-[var(--app-text-muted)]">
                        <th className="py-2 px-3 font-medium">账号与姓名</th>
                        <th className="py-2 px-3 font-medium">科室 / 岗位</th>
                        <th className="py-2 px-3 font-medium">状态</th>
                        <th className="py-2 px-3 font-medium text-right">在线</th>
                        <th className="py-2 px-3 font-medium text-right">管控操作</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--app-border)]">
                      {filteredAdminAccounts.slice(0, 30).map((row) => (
                        <tr key={row.accountKey} className="hover:bg-[var(--app-surface-hover)]/60">
                          <td className="py-2 px-3">
                            <div className="font-medium text-[var(--app-text)]">{row.name}</div>
                            <div className="text-[0.75rem] font-mono tabular-nums text-[var(--app-text-muted)]">
                              {row.displayCode}
                            </div>
                          </td>
                          <td className="py-2 px-3 text-[0.75rem] text-[var(--app-text-secondary)]">
                            {row.departmentName} · {row.role}
                          </td>
                          <td className="py-2 px-3 text-[0.75rem]">
                            {row.isLocked ? (
                              <span className="font-medium text-[#D70015] dark:text-[#FF6961]">
                                已锁定（错 {row.failedAttempts} 次）
                              </span>
                            ) : row.isDefaultPassword ? (
                              <span className="text-[#B45309] dark:text-[#FBBF24]">初始密码</span>
                            ) : (
                              <span className="text-[#047857] dark:text-[#34D399]">正常</span>
                            )}
                          </td>
                          <td className="py-2 px-3 text-right font-mono tabular-nums text-[0.75rem] text-[var(--app-text-secondary)]">
                            {row.activeSessions}
                          </td>
                          <td className="py-2 px-3 text-right whitespace-nowrap space-x-2">
                            {row.isLocked && (
                              <button
                                type="button"
                                disabled={busyAccountKey === row.accountKey}
                                onClick={() => handleUnlockAccount(row)}
                                className="text-[0.75rem] font-medium text-[#047857] dark:text-[#34D399] hover:underline inline-flex items-center gap-0.5 cursor-pointer"
                              >
                                <Unlock className="w-3 h-3" />
                                <span>解锁</span>
                              </button>
                            )}
                            <button
                              type="button"
                              disabled={busyAccountKey === row.accountKey}
                              onClick={() => {
                                setResetTarget(row);
                                setTempPasswordInput('');
                              }}
                              className="text-[0.75rem] font-medium text-[var(--app-accent)] hover:underline inline-flex items-center gap-0.5 cursor-pointer"
                            >
                              <RotateCcw className="w-3 h-3" />
                              <span>重置密码</span>
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* Global Audit Stream */}
              <div>
                <h4 className="text-[0.8125rem] font-semibold text-[var(--app-text)] mb-2">
                  全院近期安全审计日志
                </h4>
                <div className="border border-[var(--app-border)] rounded-[10px] divide-y divide-[var(--app-border)] max-h-[220px] overflow-y-auto">
                  {adminAuditLogs.slice(0, 30).map((log) => (
                    <div
                      key={log.id}
                      className="px-3.5 py-2 flex items-center justify-between gap-3 text-[0.75rem]"
                    >
                      <div className="min-w-0">
                        <span
                          className={`font-medium ${
                            log.outcome === 'success'
                              ? 'text-[var(--app-text)]'
                              : 'text-[#D70015] dark:text-[#FF6961]'
                          }`}
                        >
                          {ACTION_LABEL_MAP[log.action] || log.action}
                        </span>
                        <span className="mx-1.5 text-[var(--app-text-muted)]">·</span>
                        <span className="text-[var(--app-text-secondary)]">
                          {log.userName || log.employeeNo || log.accountKey}
                        </span>
                        <span className="mx-1.5 text-[var(--app-text-muted)]">·</span>
                        <span className="text-[var(--app-text-muted)]">{log.detail}</span>
                      </div>
                      <span className="font-mono tabular-nums text-[var(--app-text-muted)] shrink-0">
                        {formatTime(log.timestamp)}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            </>
          )}
        </div>
      </div>
    </div>,
    document.body
  );
};
