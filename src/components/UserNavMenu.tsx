import React, { useState, useRef, useEffect, useMemo } from 'react';
import { createPortal } from 'react-dom';
import {
  LogOut,
  ChevronsUpDown,
  ChevronDown,
  ChevronRight,
  KeyRound,
  Sliders,
  ShieldCheck,
  Shield,
  Search,
  Check,
  X,
  Eye,
  EyeOff,
  AlertCircle,
  CheckCircle2,
  RefreshCw,
  RotateCcw,
  Lock
} from 'lucide-react';
import { AuthUser, StaffPersonMaster } from '../types';
import {
  SUPER_ADMIN_USER,
  createAuthUserFromStaff,
  PRESET_ROLE_PERSONAS,
  QuickRolePreset
} from '../utils/authUtils';
import { setAuthSessionToken } from '../utils/authFetch';
import { AccountSecurityModal } from './AccountSecurityModal';

const ADMIN_AUDIT_SESSION_KEY = 'medtech_admin_audit_origin';

interface SessionInfoSnapshot {
  isDefaultPassword: boolean;
  lastLoginAt?: string;
  passwordUpdatedAt?: string;
  loginCount?: number;
  activeSessionCount?: number;
  auditFromAdmin?: boolean;
}

interface UserNavMenuProps {
  currentUser: AuthUser;
  onLogout: () => void;
  onSwitchUser: (newUser: AuthUser) => void;
  masterStaff: StaffPersonMaster[];
  placement?: 'header' | 'sidebar-bottom';
  collapsed?: boolean;
  onOpenPersonalSettings?: () => void;
}

export const UserNavMenu: React.FC<UserNavMenuProps> = ({
  currentUser,
  onLogout,
  onSwitchUser,
  masterStaff,
  placement = 'sidebar-bottom',
  collapsed = false,
  onOpenPersonalSettings
}) => {
  const [isOpen, setIsOpen] = useState(false);
  const [showAuditSwitcher, setShowAuditSwitcher] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [sessionInfo, setSessionInfo] = useState<SessionInfoSnapshot | null>(null);
  const [isSwitchingAudit, setIsSwitchingAudit] = useState(false);

  // Security & Audit Center modal state
  const [isSecurityModalOpen, setIsSecurityModalOpen] = useState(false);

  // Change password modal state
  const [isPasswordModalOpen, setIsPasswordModalOpen] = useState(false);
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPwdFields, setShowPwdFields] = useState(false);
  const [pwdError, setPwdError] = useState('');
  const [pwdSuccess, setPwdSuccess] = useState('');
  const [isSavingPwd, setIsSavingPwd] = useState(false);

  const menuRef = useRef<HTMLDivElement>(null);

  // Only allow role audit switching for server-verified Admin sessions
  const isAdminAuditAuthorized = useMemo(() => {
    if (currentUser.isAdmin) return true;
    if (sessionInfo?.auditFromAdmin) return true;
    try {
      return sessionStorage.getItem(ADMIN_AUDIT_SESSION_KEY) === '1';
    } catch {
      return false;
    }
  }, [currentUser.isAdmin, sessionInfo?.auditFromAdmin]);

  // Close popover on click outside or Escape
  useEffect(() => {
    if (!isOpen) return;
    const handleClickOutside = (event: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(event.target as Node)) {
        setIsOpen(false);
        setShowAuditSwitcher(false);
        setSearchQuery('');
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setIsOpen(false);
        setShowAuditSwitcher(false);
        setSearchQuery('');
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [isOpen]);

  // Fetch session info lazily when opening popover
  useEffect(() => {
    if (!isOpen) return;
    let active = true;
    fetch('/api/auth/session-info')
      .then((res) => (res.ok ? res.json() : null))
      .then((payload) => {
        const info = payload?.data || payload?.session;
        if (active && payload?.success && info) {
          setSessionInfo({
            isDefaultPassword: Boolean(info.isDefaultPassword),
            lastLoginAt: info.lastLoginAt,
            passwordUpdatedAt: info.passwordUpdatedAt,
            loginCount: info.loginCount,
            activeSessionCount: info.activeSessionCount,
            auditFromAdmin: Boolean(info.auditFromAdmin)
          });
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [isOpen, currentUser.employeeNo]);

  // Support external shortcut (e.g. default-password top reminder banner) to open Change Password modal
  useEffect(() => {
    const handleOpenPwd = () => {
      setIsOpen(false);
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      setShowPwdFields(false);
      setPwdError('');
      setPwdSuccess('');
      setIsPasswordModalOpen(true);
    };
    window.addEventListener('medtech:open-change-password', handleOpenPwd);
    return () => window.removeEventListener('medtech:open-change-password', handleOpenPwd);
  }, []);

  const passwordStrength = useMemo(() => {
    if (!newPassword) return { score: 0, label: '', colorClass: '' };
    let score = 0;
    if (newPassword.length >= 6) score += 1;
    if (newPassword.length >= 10) score += 1;
    if (/[a-z]/.test(newPassword) && /[A-Z]/.test(newPassword)) score += 1;
    else if (/[a-zA-Z]/.test(newPassword) && /\d/.test(newPassword)) score += 1;
    if (/[^a-zA-Z0-9]/.test(newPassword) && newPassword.length >= 8) score += 1;
    const clamped = Math.min(4, Math.max(1, score));
    const map: Record<number, { label: string; colorClass: string }> = {
      1: { label: '弱', colorClass: 'bg-[#FF3B30] text-[#D70015] dark:text-[#FF6961]' },
      2: { label: '一般', colorClass: 'bg-[#F59E0B] text-[#B45309] dark:text-[#FBBF24]' },
      3: { label: '较强', colorClass: 'bg-[#0071E3] text-[#0071E3]' },
      4: { label: '强', colorClass: 'bg-[#10B981] text-[#047857] dark:text-[#34D399]' }
    };
    return { score: clamped, ...map[clamped] };
  }, [newPassword]);

  const avatarInitial = (currentUser.name || '用').trim().slice(0, 1);

  const filteredStaff = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return [];
    return masterStaff
      .filter((s) => s.status !== 'inactive')
      .filter(
        (s) =>
          s.name.toLowerCase().includes(q) ||
          s.employeeNo.toLowerCase().includes(q) ||
          s.departmentName.toLowerCase().includes(q) ||
          s.role.toLowerCase().includes(q)
      )
      .slice(0, 8);
  }, [masterStaff, searchQuery]);

  const executeServerAuditSwitch = async (params: {
    restoreAdmin?: boolean;
    employeeNo?: string;
    presetUser?: QuickRolePreset;
    fallbackUser: AuthUser;
  }) => {
    setIsSwitchingAudit(true);
    try {
      const res = await fetch('/api/auth/audit-switch', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          restoreAdmin: params.restoreAdmin,
          employeeNo: params.employeeNo,
          presetUser: params.presetUser
        })
      });
      const data = await res.json().catch(() => null);
      if (res.ok && data?.success && data.token) {
        setAuthSessionToken(data.token);
        if (data.isAdmin) {
          onSwitchUser({
            ...SUPER_ADMIN_USER,
            loginAt: new Date().toLocaleString('zh-CN', { hour12: false })
          });
        } else if (data.staff) {
          onSwitchUser(createAuthUserFromStaff(data.staff as StaffPersonMaster));
        } else {
          onSwitchUser(params.fallbackUser);
        }
      }
    } finally {
      setIsSwitchingAudit(false);
      setIsOpen(false);
      setShowAuditSwitcher(false);
      setSearchQuery('');
    }
  };

  const handleSelectPreset = (preset: QuickRolePreset) => {
    if (preset.archetype === 'admin') {
      executeServerAuditSwitch({ restoreAdmin: true, fallbackUser: SUPER_ADMIN_USER });
      return;
    }
    const matched = masterStaff.find(
      (s) => s.employeeNo === preset.employeeNo || s.name === preset.name
    );
    const fallbackUser = matched
      ? createAuthUserFromStaff(matched)
      : createAuthUserFromStaff({
          id: preset.id,
          employeeNo: preset.employeeNo,
          name: preset.name,
          role: preset.role as StaffPersonMaster['role'],
          departmentId:
            preset.archetype === 'engineering_supervisor' || preset.archetype === 'engineer'
              ? '303'
              : '101',
          departmentName: preset.departmentName,
          organization: preset.organization,
          stakeholderCategory: preset.stakeholderCategory,
          phone: '7991000',
          isPrimaryContact: false,
          status: 'active'
        });

    executeServerAuditSwitch({
      employeeNo: matched?.employeeNo || preset.employeeNo,
      presetUser: preset,
      fallbackUser
    });
  };

  const handleSelectStaff = (staff: StaffPersonMaster) => {
    executeServerAuditSwitch({
      employeeNo: staff.employeeNo,
      fallbackUser: createAuthUserFromStaff(staff)
    });
  };

  const handleLogoutClick = () => {
    setIsOpen(false);
    try {
      sessionStorage.removeItem(ADMIN_AUDIT_SESSION_KEY);
    } catch {}
    onLogout();
  };

  const openPasswordModal = () => {
    setIsOpen(false);
    setCurrentPassword('');
    setNewPassword('');
    setConfirmPassword('');
    setShowPwdFields(false);
    setPwdError('');
    setPwdSuccess('');
    setIsPasswordModalOpen(true);
  };

  const handleChangePasswordSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setPwdError('');
    setPwdSuccess('');

    if (!currentPassword) {
      setPwdError('请输入当前登录密码');
      return;
    }
    if (newPassword.length < 6) {
      setPwdError('新密码长度至少需要 6 位');
      return;
    }
    if (newPassword !== confirmPassword) {
      setPwdError('两次输入的新密码不一致');
      return;
    }
    if (newPassword === currentPassword) {
      setPwdError('新密码不能与当前密码相同');
      return;
    }

    setIsSavingPwd(true);
    try {
      const response = await fetch('/api/auth/change-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          currentPassword,
          newPassword
        })
      });
      const data = await response.json().catch(() => null);
      if (!response.ok || !data?.success) {
        setPwdError(data?.error || '密码修改失败，请重试');
        return;
      }

      if (data.token) {
        setAuthSessionToken(data.token);
      }
      window.dispatchEvent(new CustomEvent('medtech:password-updated'));

      setPwdSuccess('登录密码已更新，其他终端会话已自动下线。');
      setSessionInfo((prev) =>
        prev
          ? {
              ...prev,
              isDefaultPassword: false,
              passwordUpdatedAt: data.passwordUpdatedAt,
              activeSessionCount: 1
            }
          : { isDefaultPassword: false, passwordUpdatedAt: data.passwordUpdatedAt, activeSessionCount: 1 }
      );
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      window.setTimeout(() => {
        setIsPasswordModalOpen(false);
        setPwdSuccess('');
      }, 1300);
    } catch {
      setPwdError('无法连接认证服务，请稍后重试');
    } finally {
      setIsSavingPwd(false);
    }
  };

  const popoverPositionClass =
    placement === 'header'
      ? 'right-0 top-full mt-2'
      : collapsed
        ? 'left-full bottom-0 ml-2.5'
        : 'left-0 bottom-full mb-2';

  const secondaryLine = currentUser.departmentName
    ? `${currentUser.departmentName} · ${currentUser.role}`
    : currentUser.role;

  return (
    <>
      <div className={`relative ${placement === 'sidebar-bottom' && !collapsed ? 'flex-1 min-w-0' : ''}`} ref={menuRef}>
        {/* Trigger Button */}
        {placement === 'sidebar-bottom' && collapsed ? (
          <div className="relative group flex justify-center">
            <button
              type="button"
              id="user-account-menu-btn"
              onClick={() => setIsOpen((prev) => !prev)}
              aria-expanded={isOpen}
              aria-haspopup="menu"
              aria-label={`当前登录用户：${currentUser.name}`}
              title={`${currentUser.name} · ${secondaryLine}`}
              className={`w-9 h-9 rounded-[9px] flex items-center justify-center text-[0.8125rem] font-semibold transition-all duration-150 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--app-accent)]/40 ${
                isOpen
                  ? 'bg-[var(--app-accent)] text-white shadow-sm'
                  : 'bg-[var(--sidebar-hover)] text-[var(--sidebar-text-strong)] hover:bg-[var(--app-accent)]/15 hover:text-[var(--app-accent)]'
              }`}
            >
              {avatarInitial}
            </button>
            {!isOpen && (
              <div className="fixed left-[72px] ml-1 px-3 py-2 bg-[#1D1D1F]/95 backdrop-blur-md border border-white/10 rounded-[10px] shadow-xl text-left pointer-events-none opacity-0 group-hover:opacity-100 transition-opacity duration-150 z-50 whitespace-nowrap">
                <div className="text-[0.8125rem] font-semibold text-white">{currentUser.name}</div>
                <div className="text-[0.75rem] text-white/65 mt-0.5">{secondaryLine}</div>
              </div>
            )}
          </div>
        ) : (
          <button
            type="button"
            id="user-account-menu-btn"
            onClick={() => setIsOpen((prev) => !prev)}
            aria-expanded={isOpen}
            aria-haspopup="menu"
            title={`${currentUser.name}（${currentUser.employeeNo}）· ${secondaryLine}`}
            className={`w-full flex items-center gap-2.5 px-2 py-1.5 rounded-[9px] text-left transition-colors duration-150 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--app-accent)]/40 ${
              isOpen
                ? 'bg-[var(--sidebar-hover)]'
                : 'hover:bg-[var(--sidebar-hover)]'
            }`}
          >
            <div
              className={`w-8 h-8 rounded-[8px] flex items-center justify-center text-[0.8125rem] font-semibold shrink-0 transition-colors ${
                currentUser.isAdmin
                  ? 'bg-[var(--app-accent)] text-white'
                  : 'bg-[var(--app-accent)]/14 text-[var(--app-accent)]'
              }`}
            >
              {avatarInitial}
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1.5 min-w-0">
                <span className="text-[0.8125rem] font-semibold text-[var(--sidebar-text-strong)] truncate leading-[1.3]">
                  {currentUser.name}
                </span>
                {!currentUser.isAdmin && isAdminAuditAuthorized && (
                  <span className="text-[0.6875rem] font-medium text-[var(--app-accent)] shrink-0">
                    审计视角
                  </span>
                )}
              </div>
              <div className="text-[0.6875rem] text-[var(--sidebar-text-muted)] truncate leading-[1.3] mt-0.5">
                {secondaryLine}
              </div>
            </div>
            <ChevronsUpDown
              className="w-3.5 h-3.5 text-[var(--sidebar-icon)] opacity-70 shrink-0"
              strokeWidth={1.8}
            />
          </button>
        )}

        {/* Popover Account Panel */}
        {isOpen && (
          <div
            role="menu"
            className={`absolute ${popoverPositionClass} w-[296px] rounded-[12px] bg-[var(--app-surface)] border border-[var(--app-border-strong)] shadow-[0_18px_48px_-14px_rgba(15,23,42,0.28)] z-50 overflow-hidden text-[var(--app-text)]`}
          >
            {/* 1. Identity Summary */}
            <div className="p-3.5 border-b border-[var(--app-border)]">
              <div className="flex items-center gap-2.5">
                <div
                  className={`w-9 h-9 rounded-[9px] flex items-center justify-center text-[0.875rem] font-semibold shrink-0 ${
                    currentUser.isAdmin
                      ? 'bg-[var(--app-accent)] text-white'
                      : 'bg-[var(--app-accent)]/14 text-[var(--app-accent)]'
                  }`}
                >
                  {avatarInitial}
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex items-baseline justify-between gap-2">
                    <span className="text-[0.875rem] font-semibold text-[var(--app-text)] truncate">
                      {currentUser.name}
                    </span>
                    <span className="text-[0.75rem] font-mono tabular-nums text-[var(--app-text-muted)] shrink-0">
                      {currentUser.employeeNo}
                    </span>
                  </div>
                  <div className="text-[0.75rem] text-[var(--app-text-secondary)] truncate mt-0.5">
                    {currentUser.departmentName || '全院'} · {currentUser.role}
                  </div>
                </div>
              </div>

              {sessionInfo?.isDefaultPassword && (
                <button
                  type="button"
                  onClick={openPasswordModal}
                  className="mt-2.5 w-full text-left px-2.5 py-1.5 rounded-[7px] bg-[#FFFBEB] dark:bg-[#F59E0B]/10 border border-[#F59E0B]/30 text-[0.75rem] text-[#B45309] dark:text-[#FBBF24] hover:opacity-90 transition-opacity cursor-pointer"
                >
                  当前仍为初始密码，点击尽快修改 →
                </button>
              )}
            </div>

            {/* 2. Primary Account Actions */}
            <div className="p-1.5 space-y-0.5">
              {onOpenPersonalSettings && (
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setIsOpen(false);
                    onOpenPersonalSettings();
                  }}
                  className="w-full px-2.5 py-2 rounded-[8px] flex items-center gap-2.5 text-[0.8125rem] text-[var(--app-text)] hover:bg-[var(--app-surface-hover)] transition-colors cursor-pointer text-left"
                >
                  <Sliders className="w-4 h-4 text-[var(--app-text-muted)] shrink-0" strokeWidth={1.75} />
                  <span>个人偏好设置</span>
                </button>
              )}

              <button
                type="button"
                role="menuitem"
                onClick={openPasswordModal}
                className="w-full px-2.5 py-2 rounded-[8px] flex items-center gap-2.5 text-[0.8125rem] text-[var(--app-text)] hover:bg-[var(--app-surface-hover)] transition-colors cursor-pointer text-left"
              >
                <KeyRound className="w-4 h-4 text-[var(--app-text-muted)] shrink-0" strokeWidth={1.75} />
                <span>修改登录密码</span>
              </button>

              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setIsOpen(false);
                  setIsSecurityModalOpen(true);
                }}
                className="w-full px-2.5 py-2 rounded-[8px] flex items-center justify-between gap-2 text-[0.8125rem] text-[var(--app-text)] hover:bg-[var(--app-surface-hover)] transition-colors cursor-pointer text-left"
              >
                <span className="flex items-center gap-2.5 min-w-0">
                  <Shield className="w-4 h-4 text-[var(--app-text-muted)] shrink-0" strokeWidth={1.75} />
                  <span className="truncate">
                    {currentUser.isAdmin ? '安全中心与账号管控' : '登录记录与会话安全'}
                  </span>
                </span>
                {sessionInfo?.activeSessionCount && sessionInfo.activeSessionCount > 1 && (
                  <span className="text-[0.6875rem] font-mono tabular-nums text-[var(--app-text-muted)] shrink-0">
                    {sessionInfo.activeSessionCount} 终端
                  </span>
                )}
              </button>

              {/* Return to Admin Shortcut if currently auditing another role */}
              {!currentUser.isAdmin && isAdminAuditAuthorized && (
                <button
                  type="button"
                  role="menuitem"
                  disabled={isSwitchingAudit}
                  onClick={() =>
                    executeServerAuditSwitch({ restoreAdmin: true, fallbackUser: SUPER_ADMIN_USER })
                  }
                  className="w-full px-2.5 py-2 rounded-[8px] flex items-center gap-2.5 text-[0.8125rem] font-medium text-[var(--app-accent)] hover:bg-[var(--app-surface-hover)] transition-colors cursor-pointer text-left"
                >
                  <RotateCcw className="w-4 h-4 shrink-0" strokeWidth={1.85} />
                  <span>返回系统管理员视角</span>
                </button>
              )}

              {/* Admin-Only Collapsible RBAC Audit Perspective Switcher */}
              {isAdminAuditAuthorized && (
                <div className="pt-0.5">
                  <button
                    type="button"
                    onClick={() => setShowAuditSwitcher((prev) => !prev)}
                    className="w-full px-2.5 py-2 rounded-[8px] flex items-center justify-between gap-2 text-[0.8125rem] text-[var(--app-text-secondary)] hover:bg-[var(--app-surface-hover)] hover:text-[var(--app-text)] transition-colors cursor-pointer text-left"
                  >
                    <span className="flex items-center gap-2.5 min-w-0">
                      <ShieldCheck className="w-4 h-4 text-[var(--app-text-muted)] shrink-0" strokeWidth={1.75} />
                      <span className="truncate">权限视角审计</span>
                    </span>
                    {showAuditSwitcher ? (
                      <ChevronDown className="w-3.5 h-3.5 text-[var(--app-text-muted)] shrink-0" />
                    ) : (
                      <ChevronRight className="w-3.5 h-3.5 text-[var(--app-text-muted)] shrink-0" />
                    )}
                  </button>

                  {showAuditSwitcher && (
                    <div className="mt-1 px-1.5 pb-1.5 space-y-1.5">
                      <div className="relative">
                        <Search className="w-3.5 h-3.5 text-[var(--app-text-muted)] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                        <input
                          type="text"
                          value={searchQuery}
                          onChange={(e) => setSearchQuery(e.target.value)}
                          placeholder="按姓名 / 工号 / 科室检索…"
                          className="w-full h-8 pl-8 pr-2.5 rounded-[7px] border border-[var(--app-border)] bg-[var(--app-bg)] text-[0.75rem] text-[var(--app-text)] placeholder:text-[var(--app-text-muted)] focus:outline-none focus:border-[var(--app-accent)]"
                        />
                      </div>

                      <div className="max-h-[210px] overflow-y-auto space-y-0.5 pr-0.5">
                        {searchQuery.trim() ? (
                          filteredStaff.length > 0 ? (
                            filteredStaff.map((staff) => {
                              const isCurrent = currentUser.employeeNo === staff.employeeNo;
                              return (
                                <button
                                  key={staff.id}
                                  type="button"
                                  disabled={isSwitchingAudit}
                                  onClick={() => handleSelectStaff(staff)}
                                  className={`w-full px-2 py-1.5 rounded-[7px] flex items-center justify-between gap-2 text-left text-[0.75rem] transition-colors cursor-pointer ${
                                    isCurrent
                                      ? 'bg-[var(--app-accent)]/12 text-[var(--app-accent)] font-medium'
                                      : 'hover:bg-[var(--app-surface-hover)] text-[var(--app-text)]'
                                  }`}
                                >
                                  <div className="min-w-0">
                                    <div className="truncate font-medium">
                                      {staff.name}{' '}
                                      <span className="font-mono text-[var(--app-text-muted)] font-normal">
                                        {staff.employeeNo}
                                      </span>
                                    </div>
                                    <div className="text-[0.6875rem] text-[var(--app-text-muted)] truncate">
                                      {staff.departmentName} · {staff.role}
                                    </div>
                                  </div>
                                  {isCurrent && <Check className="w-3.5 h-3.5 shrink-0" />}
                                </button>
                              );
                            })
                          ) : (
                            <div className="py-3 text-center text-[0.75rem] text-[var(--app-text-muted)]">
                              未找到匹配人员
                            </div>
                          )
                        ) : (
                          PRESET_ROLE_PERSONAS.map((preset) => {
                            const isCurrent =
                              (preset.archetype === 'admin' && currentUser.isAdmin) ||
                              currentUser.employeeNo === preset.employeeNo;
                            return (
                              <button
                                key={preset.id}
                                type="button"
                                disabled={isSwitchingAudit}
                                onClick={() => handleSelectPreset(preset)}
                                className={`w-full px-2 py-1.5 rounded-[7px] flex items-center justify-between gap-2 text-left text-[0.75rem] transition-colors cursor-pointer ${
                                  isCurrent
                                    ? 'bg-[var(--app-accent)]/12 text-[var(--app-accent)] font-medium'
                                    : 'hover:bg-[var(--app-surface-hover)] text-[var(--app-text)]'
                                }`}
                              >
                                <div className="min-w-0">
                                  <div className="truncate font-medium">
                                    {preset.name} · {preset.badge}
                                  </div>
                                  <div className="text-[0.6875rem] text-[var(--app-text-muted)] truncate">
                                    {preset.departmentName}
                                  </div>
                                </div>
                                {isCurrent && <Check className="w-3.5 h-3.5 shrink-0" />}
                              </button>
                            );
                          })
                        )}
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* 3. Lock Screen & Logout Footer */}
            <div className="p-1.5 border-t border-[var(--app-border)] space-y-0.5">
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setIsOpen(false);
                  window.dispatchEvent(new CustomEvent('medtech:lock-screen'));
                }}
                className="w-full px-2.5 py-2 rounded-[8px] flex items-center gap-2.5 text-[0.8125rem] text-[var(--app-text-secondary)] hover:bg-[var(--app-surface-hover)] hover:text-[var(--app-text)] transition-colors cursor-pointer text-left"
              >
                <Lock className="w-4 h-4 text-[var(--app-text-muted)] shrink-0" strokeWidth={1.75} />
                <span>锁定工作台屏幕</span>
              </button>

              <button
                type="button"
                id="logout-btn"
                role="menuitem"
                onClick={handleLogoutClick}
                className="w-full px-2.5 py-2 rounded-[8px] flex items-center gap-2.5 text-[0.8125rem] font-medium text-[#D70015] dark:text-[#FF6961] hover:bg-[#FF3B30]/[0.08] transition-colors cursor-pointer text-left"
              >
                <LogOut className="w-4 h-4 shrink-0" strokeWidth={1.85} />
                <span>退出登录</span>
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Security & Audit Center Modal */}
      <AccountSecurityModal
        isOpen={isSecurityModalOpen}
        onClose={() => setIsSecurityModalOpen(false)}
        currentUser={currentUser}
        isDefaultPassword={Boolean(sessionInfo?.isDefaultPassword)}
        loginCount={sessionInfo?.loginCount}
        onRequestChangePassword={openPasswordModal}
      />

      {/* Change Password Modal (Portal to body to avoid sidebar stacking constraints) */}
      {isPasswordModalOpen &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            className="fixed inset-0 z-[100] bg-black/45 backdrop-blur-[2px] flex items-center justify-center p-4"
            onClick={() => !isSavingPwd && setIsPasswordModalOpen(false)}
          >
            <div
              className="w-full max-w-[408px] rounded-[14px] bg-[var(--app-surface)] border border-[var(--app-border-strong)] shadow-2xl p-6 text-[var(--app-text)]"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h3 className="text-[1rem] font-semibold text-[var(--app-text)]">修改登录密码</h3>
                  <p className="text-[0.75rem] text-[var(--app-text-muted)] mt-0.5">
                    账号：{currentUser.name}（<span className="font-mono">{currentUser.employeeNo}</span>）
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => !isSavingPwd && setIsPasswordModalOpen(false)}
                  className="w-7 h-7 rounded-[7px] flex items-center justify-center text-[var(--app-text-muted)] hover:bg-[var(--app-surface-hover)] hover:text-[var(--app-text)] cursor-pointer"
                  aria-label="关闭修改密码弹窗"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <form onSubmit={handleChangePasswordSubmit} className="mt-5 space-y-3.5">
                <div>
                  <label className="block text-[0.8125rem] font-medium text-[var(--app-text-secondary)] mb-1">
                    当前密码
                  </label>
                  <div className="relative">
                    <input
                      type={showPwdFields ? 'text' : 'password'}
                      autoComplete="current-password"
                      value={currentPassword}
                      onChange={(e) => setCurrentPassword(e.target.value)}
                      placeholder="请输入当前密码"
                      className="w-full h-10 px-3 pr-9 rounded-[9px] border border-[var(--app-border-strong)] bg-[var(--app-bg)] text-[0.875rem] text-[var(--app-text)] focus:outline-none focus:border-[var(--app-accent)]"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPwdFields((prev) => !prev)}
                      aria-label={showPwdFields ? '隐藏密码' : '显示密码'}
                      className="absolute inset-y-0 right-0 px-2.5 text-[var(--app-text-muted)] hover:text-[var(--app-text)] cursor-pointer"
                    >
                      {showPwdFields ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>

                <div>
                  <label className="block text-[0.8125rem] font-medium text-[var(--app-text-secondary)] mb-1">
                    新密码
                  </label>
                  <input
                    type={showPwdFields ? 'text' : 'password'}
                    autoComplete="new-password"
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    placeholder="至少 6 位新密码"
                    className="w-full h-10 px-3 rounded-[9px] border border-[var(--app-border-strong)] bg-[var(--app-bg)] text-[0.875rem] text-[var(--app-text)] focus:outline-none focus:border-[var(--app-accent)]"
                  />
                  {newPassword && (
                    <div className="mt-2 space-y-1">
                      <div className="grid grid-cols-4 gap-1">
                        {[1, 2, 3, 4].map((level) => (
                          <div
                            key={level}
                            className={`h-1 rounded-full transition-colors ${
                              level <= passwordStrength.score
                                ? passwordStrength.colorClass.split(' ')[0]
                                : 'bg-[var(--app-border)]'
                            }`}
                          />
                        ))}
                      </div>
                      <div className="flex items-center justify-end text-[0.6875rem]">
                        <span className={`font-medium ${passwordStrength.colorClass.split(' ').slice(1).join(' ')}`}>
                          强度：{passwordStrength.label}
                        </span>
                      </div>
                    </div>
                  )}
                </div>

                <div>
                  <label className="block text-[0.8125rem] font-medium text-[var(--app-text-secondary)] mb-1">
                    确认新密码
                  </label>
                  <input
                    type={showPwdFields ? 'text' : 'password'}
                    autoComplete="new-password"
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    placeholder="请再次输入新密码"
                    className="w-full h-10 px-3 rounded-[9px] border border-[var(--app-border-strong)] bg-[var(--app-bg)] text-[0.875rem] text-[var(--app-text)] focus:outline-none focus:border-[var(--app-accent)]"
                  />
                </div>

                {pwdError && (
                  <div className="rounded-[9px] border border-[#FF3B30]/25 bg-[#FF3B30]/[0.07] px-3 py-2 flex items-start gap-2 text-[0.8125rem] text-[#D70015] dark:text-[#FF6961]">
                    <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                    <span>{pwdError}</span>
                  </div>
                )}

                {pwdSuccess && (
                  <div className="rounded-[9px] border border-[#10B981]/30 bg-[#10B981]/[0.1] px-3 py-2 flex items-start gap-2 text-[0.8125rem] text-[#047857] dark:text-[#34D399]">
                    <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                    <span>{pwdSuccess}</span>
                  </div>
                )}

                <div className="pt-2 flex items-center justify-end gap-2">
                  <button
                    type="button"
                    disabled={isSavingPwd}
                    onClick={() => setIsPasswordModalOpen(false)}
                    className="h-9 px-3.5 rounded-[8px] border border-[var(--app-border-strong)] bg-[var(--app-surface)] hover:bg-[var(--app-surface-hover)] text-[0.8125rem] text-[var(--app-text-secondary)] cursor-pointer"
                  >
                    取消
                  </button>
                  <button
                    type="submit"
                    disabled={isSavingPwd}
                    className="h-9 px-4 rounded-[8px] bg-[var(--app-accent)] hover:opacity-95 disabled:opacity-60 text-white text-[0.8125rem] font-medium inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    {isSavingPwd && <RefreshCw className="w-3.5 h-3.5 animate-spin" />}
                    <span>确认修改</span>
                  </button>
                </div>
              </form>
            </div>
          </div>,
          document.body
        )}
    </>
  );
};
