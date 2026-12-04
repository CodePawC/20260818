import React, { useState, useEffect, useRef, useCallback } from 'react';
import { createPortal } from 'react-dom';
import {
  Lock,
  Eye,
  EyeOff,
  LogOut,
  AlertCircle,
  RefreshCw,
  Clock
} from 'lucide-react';
import type { AuthUser } from '../types';
import { MedTechLogo } from './MedTechLogo';

interface SessionIdleGuardProps {
  currentUser: AuthUser;
  onLogout: () => void;
  /** 无操作触发预警的分钟数（默认 28 分钟） */
  warnAfterMinutes?: number;
  /** 无操作自动锁屏的分钟数（默认 30 分钟） */
  lockAfterMinutes?: number;
}

export const SessionIdleGuard: React.FC<SessionIdleGuardProps> = ({
  currentUser,
  onLogout,
  warnAfterMinutes = 28,
  lockAfterMinutes = 30
}) => {
  const [phase, setPhase] = useState<'active' | 'warning' | 'locked'>('active');
  const [countdownSec, setCountdownSec] = useState<number>(120);
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [unlockError, setUnlockError] = useState('');
  const [isVerifying, setIsVerifying] = useState(false);

  const lastActivityRef = useRef<number>(Date.now());
  const phaseRef = useRef(phase);
  phaseRef.current = phase;

  const warnMs = warnAfterMinutes * 60 * 1000;
  const lockMs = lockAfterMinutes * 60 * 1000;

  const lockNow = useCallback(() => {
    setPassword('');
    setUnlockError('');
    setShowPassword(false);
    setPhase('locked');
  }, []);

  const resetActivity = useCallback(() => {
    lastActivityRef.current = Date.now();
    if (phaseRef.current === 'warning') {
      setPhase('active');
    }
  }, []);

  // Listen for manual lock request from UserNavMenu ("锁定工作台屏幕")
  useEffect(() => {
    const handleManualLock = () => {
      lockNow();
    };
    window.addEventListener('medtech:lock-screen', handleManualLock);
    return () => {
      window.removeEventListener('medtech:lock-screen', handleManualLock);
    };
  }, [lockNow]);

  // Reset state if user changes
  useEffect(() => {
    lastActivityRef.current = Date.now();
    setPhase('active');
    setPassword('');
    setUnlockError('');
  }, [currentUser.employeeNo]);

  // Throttled user interaction tracker
  useEffect(() => {
    let lastTouch = 0;
    const onInteraction = () => {
      if (phaseRef.current === 'locked') return;
      const now = Date.now();
      if (now - lastTouch < 2500) return;
      lastTouch = now;
      lastActivityRef.current = now;
      if (phaseRef.current === 'warning') {
        setPhase('active');
      }
    };

    const events: Array<keyof WindowEventMap> = [
      'mousemove',
      'mousedown',
      'keydown',
      'touchstart',
      'scroll'
    ];
    events.forEach((ev) => window.addEventListener(ev, onInteraction, { passive: true }));

    const timer = window.setInterval(() => {
      if (phaseRef.current === 'locked') return;
      const elapsed = Date.now() - lastActivityRef.current;
      if (elapsed >= lockMs) {
        lockNow();
      } else if (elapsed >= warnMs) {
        const remainSec = Math.max(1, Math.ceil((lockMs - elapsed) / 1000));
        setCountdownSec(remainSec);
        if (phaseRef.current !== 'warning') {
          setPhase('warning');
        }
      }
    }, 1000);

    return () => {
      events.forEach((ev) => window.removeEventListener(ev, onInteraction));
      window.clearInterval(timer);
    };
  }, [warnMs, lockMs, lockNow]);

  const handleUnlockSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setUnlockError('');
    if (!password) {
      setUnlockError('请输入登录密码以恢复工作台');
      return;
    }

    setIsVerifying(true);
    try {
      const res = await fetch('/api/auth/verify-lock', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password })
      });
      const payload = await res.json().catch(() => null);
      if (!res.ok || !payload?.success) {
        if (payload?.locked) {
          onLogout();
          return;
        }
        setUnlockError(payload?.error || '密码校验未通过，请重试');
        return;
      }
      setPassword('');
      setUnlockError('');
      lastActivityRef.current = Date.now();
      setPhase('active');
    } catch {
      setUnlockError('无法连接院内认证服务，请检查网络');
    } finally {
      setIsVerifying(false);
    }
  };

  if (phase === 'active' || typeof document === 'undefined') return null;

  if (phase === 'warning') {
    const mins = Math.floor(countdownSec / 60);
    const secs = countdownSec % 60;
    const formattedCountdown = `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;

    return createPortal(
      <div className="fixed inset-0 z-[120] bg-black/45 backdrop-blur-[2px] flex items-center justify-center p-4">
        <div className="w-full max-w-[400px] rounded-[14px] bg-[var(--app-surface)] border border-[var(--app-border-strong)] shadow-2xl p-6 text-[var(--app-text)]">
          <div className="flex items-start gap-3">
            <div className="w-9 h-9 rounded-[9px] bg-[#FFFBEB] dark:bg-[#F59E0B]/12 text-[#B45309] dark:text-[#FBBF24] flex items-center justify-center shrink-0">
              <Clock className="w-4 h-4" strokeWidth={1.9} />
            </div>
            <div>
              <h3 className="text-[0.9375rem] font-semibold text-[var(--app-text)]">
                工作台即将安全锁屏
              </h3>
              <p className="mt-1 text-[0.8125rem] leading-[1.55] text-[var(--app-text-secondary)]">
                检测到长时间无操作。为保护医院医疗设备与财务数据安全，系统将在{' '}
                <span className="font-mono tabular-nums font-semibold text-[var(--app-text)]">
                  {formattedCountdown}
                </span>{' '}
                后自动锁定当前屏幕。
              </p>
            </div>
          </div>

          <div className="mt-5 flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={lockNow}
              className="h-9 px-3.5 rounded-[8px] border border-[var(--app-border-strong)] bg-[var(--app-surface)] hover:bg-[var(--app-surface-hover)] text-[0.8125rem] text-[var(--app-text-secondary)] cursor-pointer"
            >
              立即锁定
            </button>
            <button
              type="button"
              onClick={resetActivity}
              className="h-9 px-4 rounded-[8px] bg-[var(--app-accent)] hover:opacity-95 text-white text-[0.8125rem] font-medium cursor-pointer"
            >
              继续使用
            </button>
          </div>
        </div>
      </div>,
      document.body
    );
  }

  // Full Workstation Lock Screen
  const avatarInitial = (currentUser.name || '用').trim().slice(0, 1);

  return createPortal(
    <div className="fixed inset-0 z-[130] bg-[#0F172A]/92 backdrop-blur-md flex items-center justify-center p-4">
      <div className="w-full max-w-[400px] rounded-[16px] bg-white border border-[#D2D2D7] shadow-2xl p-7 text-[#1D1D1F]">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <MedTechLogo size="sm" variant="icon" />
            <span className="text-[0.8125rem] font-semibold tracking-[-0.02em] text-[#1D1D1F]">
              MEDTECH <span className="font-light text-[#0071E3]">OS</span>
            </span>
          </div>
          <span className="text-[0.75rem] text-[#6E6E73] inline-flex items-center gap-1">
            <Lock className="w-3.5 h-3.5 text-[#0071E3]" />
            <span>工作站已锁定</span>
          </span>
        </div>

        <div className="mt-6 flex items-center gap-3 pb-5 border-b border-[#E8E8ED]">
          <div className="w-11 h-11 rounded-[10px] bg-[#0F172A] text-white flex items-center justify-center text-[1rem] font-semibold shrink-0">
            {avatarInitial}
          </div>
          <div className="min-w-0">
            <div className="flex items-baseline gap-2">
              <span className="text-[1rem] font-semibold text-[#1D1D1F] truncate">
                {currentUser.name}
              </span>
              <span className="text-[0.75rem] font-mono tabular-nums text-[#6E6E73]">
                {currentUser.employeeNo}
              </span>
            </div>
            <div className="text-[0.75rem] text-[#6E6E73] truncate mt-0.5">
              {currentUser.departmentName || '全院'} · {currentUser.role}
            </div>
          </div>
        </div>

        <form onSubmit={handleUnlockSubmit} className="mt-5 space-y-3.5">
          <div>
            <label
              htmlFor="lock-screen-password"
              className="block text-[0.8125rem] font-medium text-[#1D1D1F] mb-1.5"
            >
              请输入当前账号密码以解锁
            </label>
            <div className="relative">
              <input
                id="lock-screen-password"
                type={showPassword ? 'text' : 'password'}
                autoFocus
                autoComplete="current-password"
                value={password}
                onChange={(e) => {
                  setPassword(e.target.value);
                  if (unlockError) setUnlockError('');
                }}
                placeholder="输入登录密码"
                className="w-full h-11 px-3.5 pr-10 rounded-[10px] border border-[#D2D2D7] bg-white text-[0.875rem] text-[#1D1D1F] focus:outline-none focus:border-[#0071E3] focus:ring-3 focus:ring-[#0071E3]/15"
              />
              <button
                type="button"
                onClick={() => setShowPassword((prev) => !prev)}
                aria-label={showPassword ? '隐藏密码' : '显示密码'}
                className="absolute inset-y-0 right-0 pr-3 flex items-center text-[#86868B] hover:text-[#1D1D1F] cursor-pointer"
              >
                {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
          </div>

          {unlockError && (
            <div className="rounded-[9px] border border-[#FF3B30]/25 bg-[#FFF2F1] px-3 py-2 flex items-start gap-2 text-[0.8125rem] text-[#C91D15]">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{unlockError}</span>
            </div>
          )}

          <button
            type="submit"
            disabled={isVerifying}
            className="w-full h-10 rounded-[10px] bg-[#0071E3] hover:bg-[#0066CC] disabled:opacity-60 text-white text-[0.875rem] font-medium flex items-center justify-center gap-2 cursor-pointer"
          >
            {isVerifying ? (
              <>
                <RefreshCw className="w-4 h-4 animate-spin" />
                <span>正在核验密码…</span>
              </>
            ) : (
              <span>解锁并恢复工作台</span>
            )}
          </button>
        </form>

        <div className="mt-5 pt-4 border-t border-[#E8E8ED] flex items-center justify-end text-[0.75rem]">
          <button
            type="button"
            onClick={onLogout}
            className="inline-flex items-center gap-1 font-medium text-[#D70015] hover:underline cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>退出切换账号</span>
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
};
