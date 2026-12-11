import React, { useState, useEffect, useRef, useCallback } from 'react';
import {
  User,
  Lock,
  Eye,
  EyeOff,
  AlertCircle,
  ShieldCheck,
  Wrench,
  Scale,
  Building2,
  RefreshCw,
  HelpCircle,
  X,
  Check,
  ArrowRight,
  KeyRound,
  Phone
} from 'lucide-react';
import { AuthUser, StaffPersonMaster } from '../types';
import { VendorUserAccount } from '../types/vendorCollaborationTypes';
import { SUPER_ADMIN_USER, createAuthUserFromStaff } from '../utils/authUtils';
import { setAuthSessionToken } from '../utils/authFetch';
import { DEFAULT_PARTNERS } from '../utils/partnerData';
import { MedTechLogo } from './MedTechLogo';

interface LoginPageProps {
  onLogin: (user: AuthUser, rememberMe?: boolean) => void;
  onLoginAsVendor?: (vendor: VendorUserAccount) => void;
  masterStaff: StaffPersonMaster[];
  sessionNotice?: string;
}

type PortalType = 'staff' | 'vendor';

const LAST_ACCOUNT_STORAGE_KEY = 'medtech_last_login_account';
const ADMIN_AUDIT_SESSION_KEY = 'medtech_admin_audit_origin';

const CAPTCHA_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

function generateCaptchaCode(length = 4): string {
  let code = '';
  for (let i = 0; i < length; i++) {
    code += CAPTCHA_CHARS[Math.floor(Math.random() * CAPTCHA_CHARS.length)];
  }
  return code;
}

const FALLBACK_ADMIN_ACCOUNT = {
  account: 'ADMIN-001',
  name: '系统总管',
  role: '超级管理员',
  dept: '医院信息中心 / 医疗设备科'
};

export const LoginPage: React.FC<LoginPageProps> = ({
  onLogin,
  onLoginAsVendor,
  masterStaff,
  sessionNotice
}) => {
  const [portalType, setPortalType] = useState<PortalType>('staff');
  const [account, setAccount] = useState<string>(() => {
    try {
      return localStorage.getItem(LAST_ACCOUNT_STORAGE_KEY) || '';
    } catch {
      return '';
    }
  });
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [rememberMe, setRememberMe] = useState(true);
  const [capsLockOn, setCapsLockOn] = useState(false);

  const [failedAttempts, setFailedAttempts] = useState(0);
  const [captchaCode, setCaptchaCode] = useState(() => generateCaptchaCode());
  const [captchaInput, setCaptchaInput] = useState('');
  const captchaCanvasRef = useRef<HTMLCanvasElement | null>(null);

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [showForgotModal, setShowForgotModal] = useState(false);
  const [showGuideModal, setShowGuideModal] = useState(false);

  const referenceStaffAccounts = React.useMemo(() => {
    const activeStaff = (masterStaff || []).filter((s) => s.status !== 'inactive' && s.employeeNo);
    const picked: Array<{ account: string; name: string; role: string; dept: string }> = [
      FALLBACK_ADMIN_ACCOUNT
    ];
    const used = new Set<string>(['ADMIN-001']);

    const matchers: Array<(s: StaffPersonMaster) => boolean> = [
      (s) => s.role.includes('科长') || s.role.includes('设备科主任') || s.role.includes('装备科'),
      (s) => s.role.includes('工程师') && s.departmentName.includes('设备'),
      (s) => s.role.includes('护士长'),
      (s) => s.role.includes('科室主任'),
      (s) => s.role.includes('财务') || s.departmentName.includes('财务'),
      (s) => s.role.includes('院长')
    ];

    for (const matcher of matchers) {
      const found = activeStaff.find((s) => !used.has(s.employeeNo) && matcher(s));
      if (found) {
        used.add(found.employeeNo);
        picked.push({
          account: found.employeeNo,
          name: found.name,
          role: found.role,
          dept: found.departmentName
        });
      }
    }

    if (picked.length < 6) {
      for (const s of activeStaff) {
        if (picked.length >= 6) break;
        if (!used.has(s.employeeNo)) {
          used.add(s.employeeNo);
          picked.push({
            account: s.employeeNo,
            name: s.name,
            role: s.role,
            dept: s.departmentName
          });
        }
      }
    }
    return picked;
  }, [masterStaff]);

  const requireCaptcha = failedAttempts >= 3;

  const drawCaptcha = useCallback((code: string) => {
    const canvas = captchaCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const w = canvas.width;
    const h = canvas.height;
    ctx.clearRect(0, 0, w, h);

    // Subtle clinical slate tint background
    ctx.fillStyle = '#F1F5F9';
    ctx.fillRect(0, 0, w, h);

    // Light interference hairlines
    for (let i = 0; i < 4; i++) {
      ctx.strokeStyle = `rgba(100, 116, 139, ${0.18 + Math.random() * 0.16})`;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(Math.random() * w, Math.random() * h);
      ctx.lineTo(Math.random() * w, Math.random() * h);
      ctx.stroke();
    }

    // Characters
    const charColors = ['#0F172A', '#1E3A8A', '#0369A1', '#334155'];
    for (let i = 0; i < code.length; i++) {
      const char = code[i];
      ctx.save();
      const x = 16 + i * 24 + (Math.random() * 4 - 2);
      const y = h / 2 + 7 + (Math.random() * 4 - 2);
      const angle = (Math.random() - 0.5) * 0.34;
      ctx.translate(x, y);
      ctx.rotate(angle);
      ctx.font = '600 20px ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace';
      ctx.fillStyle = charColors[i % charColors.length];
      ctx.fillText(char, -6, 0);
      ctx.restore();
    }
  }, []);

  useEffect(() => {
    if (requireCaptcha) {
      drawCaptcha(captchaCode);
    }
  }, [requireCaptcha, captchaCode, drawCaptcha]);

  const refreshCaptcha = () => {
    const next = generateCaptchaCode();
    setCaptchaCode(next);
    setCaptchaInput('');
  };

  const handlePortalSwitch = (nextPortal: PortalType) => {
    if (nextPortal === portalType) return;
    setPortalType(nextPortal);
    setErrorMsg('');
    setPassword('');
    setCaptchaInput('');
    if (nextPortal === 'vendor') {
      setAccount('');
    } else {
      try {
        setAccount(localStorage.getItem(LAST_ACCOUNT_STORAGE_KEY) || '');
      } catch {
        setAccount('');
      }
    }
  };

  const handlePasswordKeyEvent = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (typeof e.getModifierState === 'function') {
      setCapsLockOn(e.getModifierState('CapsLock'));
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');

    const trimmedAccount = account.trim();
    if (!trimmedAccount) {
      setErrorMsg(
        portalType === 'vendor'
          ? '请输入与医院备案完全一致的公司正式名称'
          : '请输入职工工号、姓名或手机号'
      );
      return;
    }
    if (!password) {
      setErrorMsg('请输入登录密码');
      return;
    }

    if (requireCaptcha) {
      if (!captchaInput.trim()) {
        setErrorMsg('请输入右侧图形验证码');
        return;
      }
      if (captchaInput.trim().toUpperCase() !== captchaCode.toUpperCase()) {
        setErrorMsg('图形验证码不正确，请重新输入');
        refreshCaptcha();
        return;
      }
    }

    setIsSubmitting(true);
    try {
      const response = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          account: trimmedAccount,
          password,
          portalType,
          rememberMe
        })
      });

      const payload = await response.json().catch(() => null);

      if (!response.ok || !payload?.success) {
        const nextFailed = failedAttempts + 1;
        setFailedAttempts(nextFailed);
        if (nextFailed >= 3) {
          refreshCaptcha();
        }
        setErrorMsg(payload?.error || '身份验证失败，请核对账号与密码');
        return;
      }

      if (payload.token) {
        setAuthSessionToken(payload.token);
      }

      // Persist last non-sensitive account identifier if requested
      try {
        if (portalType === 'staff') {
          if (rememberMe) {
            localStorage.setItem(LAST_ACCOUNT_STORAGE_KEY, trimmedAccount);
          } else {
            localStorage.removeItem(LAST_ACCOUNT_STORAGE_KEY);
          }
        }
      } catch {
        // ignore storage errors
      }

      if (payload.portalType === 'vendor' && payload.vendor) {
        try {
          sessionStorage.removeItem(ADMIN_AUDIT_SESSION_KEY);
        } catch {}
        if (onLoginAsVendor) {
          onLoginAsVendor(payload.vendor as VendorUserAccount);
        } else {
          setErrorMsg('当前入口未启用外协服务商门户');
        }
        return;
      }

      const authUser: AuthUser = payload.isAdmin
        ? {
            ...SUPER_ADMIN_USER,
            loginAt: new Date().toLocaleString('zh-CN', { hour12: false })
          }
        : createAuthUserFromStaff(payload.staff as StaffPersonMaster);

      try {
        if (authUser.isAdmin) {
          sessionStorage.setItem(ADMIN_AUDIT_SESSION_KEY, '1');
        } else {
          sessionStorage.removeItem(ADMIN_AUDIT_SESSION_KEY);
        }
      } catch {}

      onLogin(authUser, rememberMe);
    } catch {
      setErrorMsg('无法连接院内认证服务，请确认网络连接或联系信息科');
    } finally {
      setIsSubmitting(false);
    }
  };

  const fillAccountFromGuide = (targetAccount: string, targetPortal: PortalType) => {
    setPortalType(targetPortal);
    setAccount(targetAccount);
    setPassword('');
    setErrorMsg('');
    setShowGuideModal(false);
  };

  return (
    <div className="min-h-screen w-full grid lg:grid-cols-12 bg-[#F5F5F7] text-[#1D1D1F] antialiased selection:bg-[#0071E3]/15 selection:text-[#0071E3]">
      {/* Left Column: Hospital Institutional Identity Panel */}
      <section className="hidden lg:flex lg:col-span-5 xl:col-span-5 bg-[#0F172A] text-white flex-col justify-between p-10 xl:p-14 relative overflow-hidden">
        {/* Subtle Precision Architectural Hairline Grid */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 opacity-[0.045]"
          style={{
            backgroundImage:
              'linear-gradient(to right, rgba(255,255,255,0.6) 1px, transparent 1px), linear-gradient(to bottom, rgba(255,255,255,0.6) 1px, transparent 1px)',
            backgroundSize: '48px 48px'
          }}
        />

        {/* Top Brand Wordmark */}
        <div className="relative z-10 flex items-center gap-3">
          <MedTechLogo size="lg" variant="icon" />
          <div className="flex items-baseline gap-1.5">
            <span className="text-[1.375rem] font-semibold tracking-[-0.03em] text-white">
              MEDTECH
            </span>
            <span className="text-[1.375rem] font-light tracking-[0.04em] text-[#38BDF8]">
              OS
            </span>
          </div>
        </div>

        {/* Center Institutional Heading & 3 Hairline Capability Blocks */}
        <div className="relative z-10 my-auto py-10 max-w-[440px]">
          <p className="text-[0.8125rem] font-medium tracking-[0.12em] text-slate-400">
            五莲县人民医院 · 医学装备科
          </p>
          <h1 className="mt-3 text-[1.875rem] xl:text-[2.125rem] font-semibold tracking-[-0.028em] leading-[1.24] text-white">
            医疗设备全生命周期管理平台
          </h1>
          <p className="mt-4 text-[0.9375rem] leading-[1.65] text-slate-300/90">
            面向三级综合医院装备治理的统一院内协同系统，贯通采购论证、固定资产建账、强检计量、医工维修调度与财务合规审计。
          </p>

          <div className="mt-10 space-y-5">
            <div className="border-t border-white/10 pt-4 flex items-start gap-3.5">
              <ShieldCheck className="w-[18px] h-[18px] text-[#38BDF8] shrink-0 mt-0.5" strokeWidth={1.75} />
              <div>
                <h2 className="text-[0.875rem] font-semibold text-white">一机一码全账追溯</h2>
                <p className="mt-1 text-[0.8125rem] leading-[1.55] text-slate-400">
                  固定资产卡片、NMPA 注册证、UDI 专机专耗与财务折旧台账实时同步。
                </p>
              </div>
            </div>

            <div className="border-t border-white/10 pt-4 flex items-start gap-3.5">
              <Wrench className="w-[18px] h-[18px] text-[#38BDF8] shrink-0 mt-0.5" strokeWidth={1.75} />
              <div>
                <h2 className="text-[0.875rem] font-semibold text-white">医工闭环调度运维</h2>
                <p className="mt-1 text-[0.8125rem] leading-[1.55] text-slate-400">
                  临床一键报修、派工讨论、PM 预防性维护与原厂外协履约全程留痕。
                </p>
              </div>
            </div>

            <div className="border-t border-white/10 pt-4 flex items-start gap-3.5">
              <Scale className="w-[18px] h-[18px] text-[#38BDF8] shrink-0 mt-0.5" strokeWidth={1.75} />
              <div>
                <h2 className="text-[0.875rem] font-semibold text-white">三甲合规红线护航</h2>
                <p className="mt-1 text-[0.8125rem] leading-[1.55] text-slate-400">
                  计量强检、特设射线、手术室层流滤网及不良事件监测自动到期预警。
                </p>
              </div>
            </div>
          </div>
        </div>

        {/* Bottom Institutional Footer */}
        <div className="relative z-10 border-t border-white/10 pt-5 text-[0.75rem] text-slate-400">
          <span>五莲县人民医院</span>
        </div>
      </section>

      {/* Right Column: Focused Production Login Workspace */}
      <main className="lg:col-span-7 xl:col-span-7 flex flex-col justify-between min-h-screen px-5 py-8 sm:px-10 sm:py-12">
        {/* Compact Brand Header for Mobile/Tablet */}
        <div className="flex lg:hidden items-center justify-between pb-6">
          <div className="flex items-center gap-2.5">
            <MedTechLogo size="md" variant="icon" />
            <div className="flex items-baseline gap-1">
              <span className="text-[1.125rem] font-semibold tracking-[-0.03em] text-[#1D1D1F]">MEDTECH</span>
              <span className="text-[1.125rem] font-light text-[#0071E3]">OS</span>
            </div>
          </div>
          <span className="text-[0.75rem] text-[#6E6E73]">五莲县人民医院</span>
        </div>

        {/* Centered Login Card */}
        <div className="my-auto w-full max-w-[432px] mx-auto">
          <div className="bg-white border border-[#D2D2D7]/80 rounded-[16px] shadow-[0_14px_40px_-18px_rgba(15,23,42,0.12)] p-7 sm:p-9">
            {/* Heading */}
            <div>
              <h2 className="text-[1.375rem] font-semibold tracking-[-0.022em] text-[#1D1D1F]">
                账号登录
              </h2>
              {sessionNotice && !errorMsg && (
                <div className="mt-3.5 rounded-[10px] border border-[#F59E0B]/30 bg-[#FFFBEB] px-3.5 py-2.5 flex items-start gap-2 text-[0.8125rem] text-[#B45309]">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" strokeWidth={1.85} />
                  <span className="leading-[1.45]">{sessionNotice}</span>
                </div>
              )}
            </div>

            {/* Segmented Portal Switch */}
            <div
              role="tablist"
              aria-label="登录入口切换"
              className="mt-6 grid grid-cols-2 p-1 rounded-[10px] bg-[#ECECF0]"
            >
              <button
                type="button"
                role="tab"
                aria-selected={portalType === 'staff'}
                onClick={() => handlePortalSwitch('staff')}
                className={`h-9 rounded-[8px] text-[0.8125rem] font-medium flex items-center justify-center gap-1.5 transition-all duration-150 cursor-pointer ${
                  portalType === 'staff'
                    ? 'bg-white text-[#1D1D1F] shadow-[0_1px_3px_rgba(15,23,42,0.08)]'
                    : 'text-[#6E6E73] hover:text-[#1D1D1F]'
                }`}
              >
                <User className="w-3.5 h-3.5 shrink-0" strokeWidth={1.85} />
                <span>院内职工登录</span>
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={portalType === 'vendor'}
                onClick={() => handlePortalSwitch('vendor')}
                className={`h-9 rounded-[8px] text-[0.8125rem] font-medium flex items-center justify-center gap-1.5 transition-all duration-150 cursor-pointer ${
                  portalType === 'vendor'
                    ? 'bg-white text-[#1D1D1F] shadow-[0_1px_3px_rgba(15,23,42,0.08)]'
                    : 'text-[#6E6E73] hover:text-[#1D1D1F]'
                }`}
              >
                <Building2 className="w-3.5 h-3.5 shrink-0" strokeWidth={1.85} />
                <span>外协服务商登录</span>
              </button>
            </div>

            {/* Login Form */}
            <form onSubmit={handleSubmit} className="mt-6 space-y-4" noValidate>
              {/* Account Input */}
              <div>
                <label
                  htmlFor="login-account"
                  className="block text-[0.8125rem] font-medium text-[#1D1D1F] mb-1.5"
                >
                  {portalType === 'staff' ? '职工工号 / 姓名 / 手机号' : '公司正式名称（全称）'}
                </label>
                <div className="relative">
                  <div className="pointer-events-none absolute inset-y-0 left-0 pl-3.5 flex items-center text-[#86868B]">
                    {portalType === 'staff' ? (
                      <User className="w-4 h-4" strokeWidth={1.75} />
                    ) : (
                      <Building2 className="w-4 h-4" strokeWidth={1.75} />
                    )}
                  </div>
                  <input
                    id="login-account"
                    name="account"
                    type="text"
                    autoComplete={portalType === 'staff' ? 'username' : 'organization'}
                    autoFocus
                    value={account}
                    onChange={(e) => {
                      setAccount(e.target.value);
                      if (errorMsg) setErrorMsg('');
                    }}
                    placeholder={
                      portalType === 'staff'
                        ? '例如 ADMIN-001、EMP-8001 或职工姓名'
                        : '请输入与医院备案完全一致的公司正式名称'
                    }
                    className="w-full h-11 pl-10 pr-3.5 rounded-[10px] border border-[#D2D2D7] bg-white text-[0.875rem] text-[#1D1D1F] placeholder:text-[#A1A1A6] transition-colors focus:outline-none focus:border-[#0071E3] focus:ring-3 focus:ring-[#0071E3]/15"
                  />
                </div>
                {portalType === 'vendor' && (
                  <p className="mt-1.5 text-[0.75rem] leading-[1.45] text-[#6E6E73]">
                    请准确输入公司在医院「往来单位」登记的正式全称；仅院方手动授权开通的单位可登录。
                  </p>
                )}
              </div>

              {/* Password Input */}
              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label
                    htmlFor="login-password"
                    className="block text-[0.8125rem] font-medium text-[#1D1D1F]"
                  >
                    登录密码
                  </label>
                  <button
                    type="button"
                    onClick={() => setShowForgotModal(true)}
                    className="text-[0.75rem] font-medium text-[#0071E3] hover:text-[#005BB5] hover:underline cursor-pointer"
                  >
                    忘记密码？
                  </button>
                </div>
                <div className="relative">
                  <div className="pointer-events-none absolute inset-y-0 left-0 pl-3.5 flex items-center text-[#86868B]">
                    <Lock className="w-4 h-4" strokeWidth={1.75} />
                  </div>
                  <input
                    id="login-password"
                    name="password"
                    type={showPassword ? 'text' : 'password'}
                    autoComplete="current-password"
                    value={password}
                    onKeyUp={handlePasswordKeyEvent}
                    onKeyDown={handlePasswordKeyEvent}
                    onChange={(e) => {
                      setPassword(e.target.value);
                      if (errorMsg) setErrorMsg('');
                    }}
                    placeholder="请输入登录密码"
                    className="w-full h-11 pl-10 pr-10 rounded-[10px] border border-[#D2D2D7] bg-white text-[0.875rem] text-[#1D1D1F] placeholder:text-[#A1A1A6] transition-colors focus:outline-none focus:border-[#0071E3] focus:ring-3 focus:ring-[#0071E3]/15"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword(prev => !prev)}
                    aria-label={showPassword ? '隐藏密码' : '显示密码'}
                    className="absolute inset-y-0 right-0 pr-3 flex items-center text-[#86868B] hover:text-[#1D1D1F] cursor-pointer"
                  >
                    {showPassword ? (
                      <EyeOff className="w-4 h-4" strokeWidth={1.75} />
                    ) : (
                      <Eye className="w-4 h-4" strokeWidth={1.75} />
                    )}
                  </button>
                </div>
                {capsLockOn && (
                  <p className="mt-1.5 text-[0.75rem] text-[#B45309] flex items-center gap-1">
                    <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                    <span>当前已开启大写锁定（Caps Lock）</span>
                  </p>
                )}
              </div>

              {/* Adaptive Captcha (shown automatically after 3 consecutive failed attempts) */}
              {requireCaptcha && (
                <div>
                  <label
                    htmlFor="login-captcha"
                    className="block text-[0.8125rem] font-medium text-[#1D1D1F] mb-1.5"
                  >
                    安全验证码
                  </label>
                  <div className="flex items-center gap-2.5">
                    <input
                      id="login-captcha"
                      type="text"
                      maxLength={4}
                      value={captchaInput}
                      onChange={(e) => {
                        setCaptchaInput(e.target.value.toUpperCase());
                        if (errorMsg) setErrorMsg('');
                      }}
                      placeholder="输入4位字符"
                      className="flex-1 h-11 px-3.5 rounded-[10px] border border-[#D2D2D7] bg-white text-[0.875rem] font-mono tracking-[0.2em] uppercase text-[#1D1D1F] placeholder:tracking-normal placeholder:font-sans placeholder:text-[#A1A1A6] focus:outline-none focus:border-[#0071E3] focus:ring-3 focus:ring-[#0071E3]/15"
                    />
                    <button
                      type="button"
                      onClick={refreshCaptcha}
                      title="点击刷新验证码"
                      className="h-11 rounded-[10px] border border-[#D2D2D7] overflow-hidden flex items-center bg-[#F1F5F9] hover:border-[#94A3B8] transition-colors cursor-pointer shrink-0"
                    >
                      <canvas
                        ref={captchaCanvasRef}
                        width={112}
                        height={42}
                        className="block"
                      />
                      <span className="px-2 text-[#64748B] hover:text-[#0F172A]">
                        <RefreshCw className="w-3.5 h-3.5" />
                      </span>
                    </button>
                  </div>
                </div>
              )}

              {/* Remember Me Checkbox */}
              <div className="flex items-center pt-0.5">
                <label className="inline-flex items-center gap-2 cursor-pointer select-none">
                  <button
                    type="button"
                    role="checkbox"
                    aria-checked={rememberMe}
                    onClick={() => setRememberMe(prev => !prev)}
                    className={`w-4 h-4 rounded-[4px] border flex items-center justify-center transition-colors cursor-pointer ${
                      rememberMe
                        ? 'bg-[#0071E3] border-[#0071E3] text-white'
                        : 'bg-white border-[#C7C7CC] text-transparent hover:border-[#8E8E93]'
                    }`}
                  >
                    <Check className="w-3 h-3" strokeWidth={2.5} />
                  </button>
                  <span className="text-[0.8125rem] text-[#3A3A3C]">保持登录状态</span>
                </label>
              </div>

              {/* Error Alert */}
              {errorMsg && (
                <div
                  role="alert"
                  className="rounded-[10px] border border-[#FF3B30]/25 bg-[#FFF2F1] px-3.5 py-2.5 flex items-start gap-2.5 text-[0.8125rem] text-[#C91D15]"
                >
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" strokeWidth={1.9} />
                  <span className="leading-[1.45]">{errorMsg}</span>
                </div>
              )}

              {/* Primary Submit Button */}
              <button
                type="submit"
                disabled={isSubmitting}
                className="w-full h-11 mt-1 rounded-[10px] bg-[#0071E3] hover:bg-[#0066CC] active:scale-[0.995] disabled:opacity-60 disabled:cursor-not-allowed text-white font-medium text-[0.9375rem] flex items-center justify-center gap-2 transition-all duration-150 cursor-pointer shadow-[0_2px_8px_rgba(0,113,227,0.22)]"
              >
                {isSubmitting ? (
                  <>
                    <RefreshCw className="w-4 h-4 animate-spin" />
                    <span>正在验证身份…</span>
                  </>
                ) : (
                  <>
                    <span>{portalType === 'staff' ? '登录院内系统' : '登录服务商门户'}</span>
                    <ArrowRight className="w-4 h-4" strokeWidth={1.9} />
                  </>
                )}
              </button>
            </form>

            {/* Discreet Utility Footer */}
            <div className="mt-7 pt-5 border-t border-[#E8E8ED] flex items-center justify-between gap-3 text-[0.75rem]">
              <button
                type="button"
                onClick={() => setShowGuideModal(true)}
                className="inline-flex items-center gap-1.5 text-[#6E6E73] hover:text-[#0071E3] transition-colors cursor-pointer"
              >
                <HelpCircle className="w-3.5 h-3.5 shrink-0" />
                <span>首次登录与账号说明</span>
              </button>
              <span className="text-[#86868B] font-mono tabular-nums">
                信息科内线 7991000
              </span>
            </div>
          </div>
        </div>

        {/* Bottom Copyright Bar */}
        <footer className="pt-6 text-center text-[0.75rem] text-[#86868B]">
          五莲县人民医院医学装备科
        </footer>
      </main>

      {/* Forgot Password Modal */}
      {showForgotModal && (
        <div
          className="fixed inset-0 z-50 bg-black/40 backdrop-blur-[2px] flex items-center justify-center p-4"
          onClick={() => setShowForgotModal(false)}
        >
          <div
            className="w-full max-w-[400px] bg-white rounded-[14px] border border-[#D2D2D7] shadow-2xl p-6"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-[9px] bg-[#F1F5F9] text-[#0F172A] flex items-center justify-center shrink-0">
                  <KeyRound className="w-4 h-4" strokeWidth={1.85} />
                </div>
                <h3 className="text-[0.9375rem] font-semibold text-[#1D1D1F]">找回或重置登录密码</h3>
              </div>
              <button
                type="button"
                onClick={() => setShowForgotModal(false)}
                className="w-7 h-7 rounded-[7px] flex items-center justify-center text-[#86868B] hover:bg-[#F5F5F7] hover:text-[#1D1D1F] cursor-pointer"
                aria-label="关闭弹窗"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="mt-4 space-y-3 text-[0.8125rem] leading-[1.6] text-[#3A3A3C]">
              <p>
                为保障医院医疗设备资产及财务审计数据安全，系统不开放外部自助重置密码通道。请按以下方式处理：
              </p>
              <div className="rounded-[10px] bg-[#F5F5F7] p-3.5 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-[#6E6E73]">院内职工重置</span>
                  <span className="font-medium text-[#1D1D1F]">医学装备科 / 信息中心</span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-[#6E6E73]">内线联系电话</span>
                  <span className="font-mono tabular-nums font-medium text-[#1D1D1F] inline-flex items-center gap-1">
                    <Phone className="w-3 h-3 text-[#0071E3]" />
                    7991000 / 7991008
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-[#6E6E73]">账号锁定解除</span>
                  <span className="text-[#1D1D1F]">连续输错 5 次后 5 分钟自动解锁</span>
                </div>
              </div>
            </div>

            <div className="mt-5 flex justify-end">
              <button
                type="button"
                onClick={() => setShowForgotModal(false)}
                className="h-9 px-4 rounded-[8px] bg-[#1D1D1F] hover:bg-[#3A3A3C] text-white text-[0.8125rem] font-medium cursor-pointer"
              >
                我知道了
              </button>
            </div>
          </div>
        </div>
      )}

      {/* First-Time Login & Reference Account Guide Modal */}
      {showGuideModal && (
        <div
          className="fixed inset-0 z-50 bg-black/40 backdrop-blur-[2px] flex items-center justify-center p-4"
          onClick={() => setShowGuideModal(false)}
        >
          <div
            className="w-full max-w-[540px] max-h-[85vh] bg-white rounded-[14px] border border-[#D2D2D7] shadow-2xl flex flex-col overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-6 py-4 border-b border-[#E8E8ED] flex items-center justify-between">
              <h3 className="text-[0.9375rem] font-semibold text-[#1D1D1F]">首次登录与账号说明</h3>
              <button
                type="button"
                onClick={() => setShowGuideModal(false)}
                className="w-7 h-7 rounded-[7px] flex items-center justify-center text-[#86868B] hover:bg-[#F5F5F7] hover:text-[#1D1D1F] cursor-pointer"
                aria-label="关闭说明"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-6 overflow-y-auto space-y-5 text-[0.8125rem]">
              <div className="rounded-[10px] border border-[#E2E8F0] bg-[#F8FAFC] p-3.5 flex flex-wrap items-center justify-between gap-2">
                <span className="text-[#475569]">新启用账号默认初始密码</span>
                <span className="font-mono font-semibold text-[#0F172A] tracking-wide">
                  Wlrmyy@2026 <span className="font-sans font-normal text-[#64748B]">（兼容旧版 123456）</span>
                </span>
              </div>

              {/* Staff Accounts Reference */}
              <div>
                <div className="text-[0.75rem] font-semibold text-[#6E6E73] mb-2">
                  常用院内岗位账号
                </div>
                <div className="border border-[#E8E8ED] rounded-[10px] divide-y divide-[#E8E8ED] overflow-hidden">
                  {referenceStaffAccounts.map((item) => (
                    <button
                      key={item.account}
                      type="button"
                      onClick={() => fillAccountFromGuide(item.account, 'staff')}
                      className="w-full px-3.5 py-2.5 flex items-center justify-between gap-3 text-left hover:bg-[#F5F5F7] transition-colors cursor-pointer"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="font-mono tabular-nums font-semibold text-[#0071E3] text-[0.8125rem]">
                            {item.account}
                          </span>
                          <span className="font-medium text-[#1D1D1F]">{item.name}</span>
                        </div>
                        <div className="text-[0.75rem] text-[#6E6E73] truncate mt-0.5">
                          {item.dept} · {item.role}
                        </div>
                      </div>
                      <span className="text-[0.75rem] text-[#0071E3] shrink-0">填入账号</span>
                    </button>
                  ))}
                </div>
              </div>

              {/* Authorized Vendor Official Names Reference */}
              {DEFAULT_PARTNERS.some((p) => p.portalAuthorized) && (
                <div>
                  <div className="flex items-center justify-between gap-2 mb-2">
                    <span className="text-[0.75rem] font-semibold text-[#6E6E73]">
                      已预置授权的外协服务商（使用公司正式全称登录）
                    </span>
                  </div>
                  <div className="border border-[#E8E8ED] rounded-[10px] divide-y divide-[#E8E8ED] overflow-hidden">
                    {DEFAULT_PARTNERS.filter((p) => p.portalAuthorized).map((partner) => (
                      <button
                        key={partner.id}
                        type="button"
                        onClick={() => fillAccountFromGuide(partner.name, 'vendor')}
                        className="w-full px-3.5 py-2.5 flex items-center justify-between gap-3 text-left hover:bg-[#F5F5F7] transition-colors cursor-pointer"
                      >
                        <div className="min-w-0">
                          <div className="font-medium text-[#1D1D1F] text-[0.8125rem] truncate">
                            {partner.name}
                          </div>
                          <div className="text-[0.75rem] text-[#6E6E73] truncate mt-0.5">
                            联系人：{partner.contactPerson} · {partner.level || '签约合作单位'}
                          </div>
                        </div>
                        <span className="text-[0.75rem] text-[#0071E3] whitespace-nowrap shrink-0">
                          填入全称
                        </span>
                      </button>
                    ))}
                  </div>
                  <p className="mt-2 text-[0.75rem] text-[#6E6E73] leading-[1.45]">
                    其余往来单位默认未开通外协平台权限，需医院医学装备科在「往来单位」中手动授权后方可使用公司正式名称登录。
                  </p>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
