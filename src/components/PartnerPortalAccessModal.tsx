import React, { useState, useEffect } from 'react';
import {
  X,
  KeyRound,
  ShieldCheck,
  ShieldOff,
  Copy,
  Check,
  AlertCircle,
  Eye,
  EyeOff
} from 'lucide-react';
import { PartnerOrganization } from '../types';

interface PartnerPortalAccessModalProps {
  isOpen: boolean;
  partner: PartnerOrganization | null;
  initialMode?: 'authorize' | 'revoke';
  onClose: () => void;
  onSuccess: (updatedPartner: PartnerOrganization, message: string) => void;
}

export const PartnerPortalAccessModal: React.FC<PartnerPortalAccessModalProps> = ({
  isOpen,
  partner,
  initialMode,
  onClose,
  onSuccess
}) => {
  const [mode, setMode] = useState<'authorize' | 'revoke'>('authorize');
  const [initialPassword, setInitialPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [note, setNote] = useState('');
  const [copiedName, setCopiedName] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  useEffect(() => {
    if (!isOpen || !partner) return;
    setMode(initialMode || (partner.portalAuthorized ? 'revoke' : 'authorize'));
    setInitialPassword('');
    setShowPassword(false);
    setNote(partner.portalAuthNote || '');
    setCopiedName(false);
    setErrorMsg('');
    setIsSubmitting(false);
  }, [isOpen, partner, initialMode]);

  if (!isOpen || !partner) return null;

  const isCurrentlyAuthorized = Boolean(partner.portalAuthorized);

  const handleCopyOfficialName = () => {
    navigator.clipboard?.writeText(partner.name.trim());
    setCopiedName(true);
    setTimeout(() => setCopiedName(false), 1800);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');

    const targetAuthorized = mode === 'authorize';
    const trimmedPwd = initialPassword.trim();
    if (targetAuthorized && trimmedPwd && (trimmedPwd.length < 6 || trimmedPwd.length > 64)) {
      setErrorMsg('专用初始密码长度须为 6 至 64 位字符');
      return;
    }

    setIsSubmitting(true);
    try {
      const resp = await fetch(`/api/partners/${encodeURIComponent(partner.id)}/portal-access`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          portalAuthorized: targetAuthorized,
          note: note.trim(),
          ...(targetAuthorized && trimmedPwd ? { initialPassword: trimmedPwd } : {})
        })
      });
      const payload = await resp.json().catch(() => null);
      if (!resp.ok || !payload?.success || !payload?.data) {
        setErrorMsg(payload?.error || '操作失败，请确认当前账号拥有授权管理权限');
        return;
      }
      onSuccess(payload.data as PartnerOrganization, payload.message || '外协平台登录授权状态已更新');
      onClose();
    } catch (err: any) {
      setErrorMsg(err?.message || '网络连接异常，请稍后重试');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[70] bg-slate-900/45 backdrop-blur-[2px] flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-[500px] bg-white border border-slate-200 rounded-xl shadow-[0_20px_50px_rgba(15,23,42,0.18)] overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-lg border border-slate-200 bg-slate-50 flex items-center justify-center text-slate-700 shrink-0">
              {mode === 'authorize' ? (
                <ShieldCheck className="w-4 h-4 text-emerald-600" />
              ) : (
                <ShieldOff className="w-4 h-4 text-rose-600" />
              )}
            </div>
            <div className="min-w-0">
              <h3 className="text-sm font-semibold text-slate-900 truncate">
                外协服务商平台登录授权
              </h3>
              <p className="text-xs text-slate-500 mt-0.5 truncate">
                当前状态：
                <span
                  className={
                    isCurrentlyAuthorized
                      ? 'font-medium text-emerald-700'
                      : 'font-medium text-slate-600'
                  }
                >
                  {isCurrentlyAuthorized ? '已授权登录' : '未授权登录'}
                </span>
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-7 h-7 rounded-md flex items-center justify-center text-slate-400 hover:bg-slate-100 hover:text-slate-700 cursor-pointer shrink-0"
            aria-label="关闭弹窗"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Mode Switcher when already authorized so manager can either update password/note or revoke */}
        {isCurrentlyAuthorized && (
          <div className="px-5 pt-4">
            <div className="grid grid-cols-2 p-1 rounded-lg bg-slate-100 border border-slate-200/80">
              <button
                type="button"
                onClick={() => {
                  setMode('authorize');
                  setErrorMsg('');
                }}
                className={`py-1.5 px-3 rounded-md text-xs font-medium transition cursor-pointer whitespace-nowrap ${
                  mode === 'authorize'
                    ? 'bg-white text-slate-900 shadow-2xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                维持授权 / 重置密码
              </button>
              <button
                type="button"
                onClick={() => {
                  setMode('revoke');
                  setErrorMsg('');
                }}
                className={`py-1.5 px-3 rounded-md text-xs font-medium transition cursor-pointer whitespace-nowrap ${
                  mode === 'revoke'
                    ? 'bg-white text-rose-700 shadow-2xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                撤销登录授权
              </button>
            </div>
          </div>
        )}

        <form onSubmit={handleSubmit} className="p-5 space-y-4">
          {/* Official Company Name Verification Box */}
          <div className="rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-3">
            <div className="flex items-center justify-between gap-2 mb-1">
              <span className="text-[11px] font-medium text-slate-500">
                外协登录账号（公司正式全称，须完全一致）
              </span>
              <button
                type="button"
                onClick={handleCopyOfficialName}
                className="text-[11px] font-medium text-blue-600 hover:text-blue-700 flex items-center gap-1 cursor-pointer whitespace-nowrap shrink-0"
              >
                {copiedName ? (
                  <>
                    <Check className="w-3 h-3" />
                    <span>已复制</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-3 h-3" />
                    <span>复制全称</span>
                  </>
                )}
              </button>
            </div>
            <div className="text-[13px] font-semibold text-slate-900 break-all">
              {partner.name}
            </div>
            {partner.portalAuthorizedAt && isCurrentlyAuthorized && (
              <div className="mt-1.5 text-[11px] text-slate-500 font-mono tabular-nums">
                最近授权：{partner.portalAuthorizedBy || '管理员'} · {partner.portalAuthorizedAt}
              </div>
            )}
          </div>

          {mode === 'authorize' ? (
            <>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1.5">
                  <span className="inline-flex items-center gap-1">
                    <KeyRound className="w-3.5 h-3.5 text-slate-400" />
                    {isCurrentlyAuthorized ? '重置初始密码（可选）' : '设置专用初始密码（可选）'}
                  </span>
                </label>
                <div className="relative">
                  <input
                    type={showPassword ? 'text' : 'password'}
                    value={initialPassword}
                    onChange={(e) => {
                      setInitialPassword(e.target.value);
                      if (errorMsg) setErrorMsg('');
                    }}
                    placeholder={
                      isCurrentlyAuthorized
                        ? '留空则保持原密码不变；填写 6-64 位则重置并要求重新登录'
                        : '留空使用系统默认初始密码；或指定 6-64 位专用密码'
                    }
                    className="w-full h-9 pl-3 pr-9 rounded-lg border border-slate-300 bg-white text-xs text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-blue-600 focus:ring-2 focus:ring-blue-600/15"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((v) => !v)}
                    className="absolute inset-y-0 right-0 px-2.5 text-slate-400 hover:text-slate-700 cursor-pointer"
                    aria-label={showPassword ? '隐藏密码' : '显示密码'}
                  >
                    {showPassword ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                  </button>
                </div>
                <p className="mt-1 text-[11px] text-slate-500 leading-relaxed">
                  服务商登录时须输入上方完全一致的公司正式名称，密码经服务端单向加盐加密保存。
                </p>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1.5">
                  授权备注（选填）
                </label>
                <input
                  type="text"
                  maxLength={240}
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  placeholder="例如：2026年度放射检测服务签约单位，开通资料上传权限"
                  className="w-full h-9 px-3 rounded-lg border border-slate-300 bg-white text-xs text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-blue-600 focus:ring-2 focus:ring-blue-600/15"
                />
              </div>
            </>
          ) : (
            <>
              <div className="rounded-lg border border-rose-200 bg-rose-50/70 px-3.5 py-3 text-xs text-rose-800 leading-relaxed">
                撤销授权后，该单位将立即无法登录外协服务商平台，且当前所有在线会话会被服务端强制下线，但已归档的历史工单、发票与检测资料将完整保留。
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1.5">
                  撤销原因 / 备注（选填）
                </label>
                <input
                  type="text"
                  maxLength={240}
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  placeholder="例如：年度合同到期、暂停外协协同或单位名称变更待复核"
                  className="w-full h-9 px-3 rounded-lg border border-slate-300 bg-white text-xs text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-rose-600 focus:ring-2 focus:ring-rose-600/15"
                />
              </div>
            </>
          )}

          {errorMsg && (
            <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700 flex items-start gap-2">
              <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
              <span>{errorMsg}</span>
            </div>
          )}

          {/* Footer Actions */}
          <div className="pt-2 border-t border-slate-200 flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={onClose}
              disabled={isSubmitting}
              className="px-3.5 py-2 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-medium text-slate-700 transition cursor-pointer whitespace-nowrap shrink-0"
            >
              取消
            </button>
            <button
              type="submit"
              disabled={isSubmitting}
              className={`px-4 py-2 rounded-lg text-xs font-semibold text-white transition cursor-pointer whitespace-nowrap shrink-0 disabled:opacity-60 ${
                mode === 'authorize'
                  ? 'bg-slate-900 hover:bg-slate-800'
                  : 'bg-rose-600 hover:bg-rose-700'
              }`}
            >
              {isSubmitting
                ? '提交中...'
                : mode === 'authorize'
                ? isCurrentlyAuthorized
                  ? '保存授权设置'
                  : '确认开通登录授权'
                : '确认撤销登录授权'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
