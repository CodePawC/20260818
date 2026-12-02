import React, { useEffect, useMemo, useState } from 'react';
import {
  Users,
  RefreshCw,
  UploadCloud,
  UserPlus,
  Search,
  CheckCircle2,
  ExternalLink,
  Bell,
  MessageSquare,
  ShieldCheck,
  Trash2,
  Edit3,
  Send,
  X,
  Download,
  CheckSquare,
  Square,
  Info,
  Building2,
  Phone
} from 'lucide-react';
import type {
  CaoliaoDispatchNotifyLog,
  CaoliaoMemberRecord,
  CaoliaoMemberRole,
  CaoliaoMemberStats
} from '../types/caoliaoMemberTypes';
import {
  CAOLIAO_MEMBER_ROLE_META,
  NOTIFY_CHANNEL_META,
  WECHAT_BIND_STATUS_META,
  createCaoliaoMember,
  deleteCaoliaoMember,
  fetchCaoliaoDispatchNotifyLogs,
  fetchCaoliaoMembers,
  importHospitalStaffToCaoliaoMembers,
  pullCaoliaoMembersFromRemote,
  pushMembersToCaoliao,
  sendCaoliaoDispatchNotify,
  updateCaoliaoMember
} from '../utils/caoliaoMemberClient';

interface CaoliaoMemberManagementPanelProps {
  onShowToast?: (type: 'success' | 'error', text: string) => void;
  onNavigateToRoutes?: () => void;
}

const ROLE_OPTIONS: CaoliaoMemberRole[] = [
  'engineer',
  'dept_director',
  'reporter',
  'dispatcher',
  'admin',
  'other'
];

export const CaoliaoMemberManagementPanel: React.FC<CaoliaoMemberManagementPanelProps> = ({
  onShowToast,
  onNavigateToRoutes
}) => {
  const [innerTab, setInnerTab] = useState<'members' | 'notify_logs'>('members');
  const [members, setMembers] = useState<CaoliaoMemberRecord[]>([]);
  const [stats, setStats] = useState<CaoliaoMemberStats | null>(null);
  const [logs, setLogs] = useState<CaoliaoDispatchNotifyLog[]>([]);

  const [keyword, setKeyword] = useState('');
  const [roleFilter, setRoleFilter] = useState<string>('all');
  const [bindFilter, setBindFilter] = useState<string>('all');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);

  const [isLoading, setIsLoading] = useState(false);
  const [isPulling, setIsPulling] = useState(false);
  const [isImporting, setIsImporting] = useState(false);
  const [isPushing, setIsPushing] = useState(false);
  const [pushingSingleId, setPushingSingleId] = useState<string | null>(null);
  const [resendingLogId, setResendingLogId] = useState<string | null>(null);
  const [showGuide, setShowGuide] = useState(true);

  // 新增/编辑成员弹窗状态
  const [editorOpen, setEditorOpen] = useState(false);
  const [editingMember, setEditingMember] = useState<CaoliaoMemberRecord | null>(null);
  const [formName, setFormName] = useState('');
  const [formPhone, setFormPhone] = useState('');
  const [formDept, setFormDept] = useState('');
  const [formRole, setFormRole] = useState<CaoliaoMemberRole>('engineer');
  const [formJobTitle, setFormJobTitle] = useState('');
  const [formGroup, setFormGroup] = useState('');
  const [formNotes, setFormNotes] = useState('');
  const [formFormNotify, setFormFormNotify] = useState(true);
  const [formApprovalNotify, setFormApprovalNotify] = useState(false);
  const [formAtCollab, setFormAtCollab] = useState(true);
  const [isSavingForm, setIsSavingForm] = useState(false);

  const loadMembers = async () => {
    setIsLoading(true);
    try {
      const res = await fetchCaoliaoMembers({
        keyword: keyword.trim() || undefined,
        role: roleFilter,
        bindStatus: bindFilter
      });
      setMembers(res.data);
      setStats(res.stats);
    } catch (err: any) {
      onShowToast?.('error', err?.message || '加载草料成员列表失败');
    } finally {
      setIsLoading(false);
    }
  };

  const loadLogs = async () => {
    try {
      const list = await fetchCaoliaoDispatchNotifyLogs(undefined, 80);
      setLogs(list);
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    loadMembers();
    loadLogs();
  }, []);

  useEffect(() => {
    const timer = setTimeout(() => {
      loadMembers();
    }, 180);
    return () => clearTimeout(timer);
  }, [keyword, roleFilter, bindFilter]);

  const handlePullFromCaoliao = async () => {
    setIsPulling(true);
    try {
      const res = await pullCaoliaoMembersFromRemote(false);
      setMembers(res.members);
      setStats(res.stats);
      onShowToast?.('success', res.message);
    } catch (err: any) {
      onShowToast?.('error', err?.message || '拉取草料成员列表失败');
    } finally {
      setIsPulling(false);
    }
  };

  const handleImportHospitalStaff = async (mode: 'key_roles' | 'engineers' | 'dept_directors') => {
    setIsImporting(true);
    try {
      const res = await importHospitalStaffToCaoliaoMembers(mode);
      setMembers(res.members);
      setStats(res.stats);
      onShowToast?.('success', res.message);
    } catch (err: any) {
      onShowToast?.('error', err?.message || '从院内人员花名册导入失败');
    } finally {
      setIsImporting(false);
    }
  };

  const handlePushToCaoliao = async (ids?: string[]) => {
    const targetIds = ids && ids.length > 0 ? ids : selectedIds;
    if (ids && ids.length === 1) {
      setPushingSingleId(ids[0]);
    } else {
      setIsPushing(true);
    }
    try {
      const res = await pushMembersToCaoliao(targetIds.length > 0 ? { memberIds: targetIds } : {});
      setMembers(res.members);
      setStats(res.stats);
      setSelectedIds([]);
      onShowToast?.('success', res.message);
    } catch (err: any) {
      onShowToast?.('error', err?.message || '推送成员至草料失败');
    } finally {
      setIsPushing(false);
      setPushingSingleId(null);
    }
  };

  const handleQuickRoleChange = async (member: CaoliaoMemberRecord, nextRole: CaoliaoMemberRole) => {
    try {
      const res = await updateCaoliaoMember(member.id, {
        role: nextRole,
        identityGroup: CAOLIAO_MEMBER_ROLE_META[nextRole].defaultGroup
      });
      setMembers((prev) => prev.map((m) => (m.id === member.id ? res.data : m)));
      setStats(res.stats);
      onShowToast?.('success', `已将【${member.name}】调整为「${CAOLIAO_MEMBER_ROLE_META[nextRole].label}」`);
    } catch (err: any) {
      onShowToast?.('error', err?.message || '更新角色失败');
    }
  };

  const handleToggleNotifyPref = async (
    member: CaoliaoMemberRecord,
    key: 'formNotify' | 'approvalRequest' | 'atCollab'
  ) => {
    const nextPrefs = {
      ...member.notifyPreferences,
      [key]: !member.notifyPreferences[key]
    };
    try {
      const res = await updateCaoliaoMember(member.id, { notifyPreferences: nextPrefs });
      setMembers((prev) => prev.map((m) => (m.id === member.id ? res.data : m)));
    } catch (err: any) {
      onShowToast?.('error', err?.message || '更新通知偏好失败');
    }
  };

  const handleDelete = async (member: CaoliaoMemberRecord) => {
    try {
      const res = await deleteCaoliaoMember(member.id);
      setMembers((prev) => prev.filter((m) => m.id !== member.id));
      setSelectedIds((prev) => prev.filter((id) => id !== member.id));
      setStats(res.stats);
      onShowToast?.('success', `已移除成员【${member.name}】`);
    } catch (err: any) {
      onShowToast?.('error', err?.message || '移除成员失败');
    }
  };

  const openAddModal = () => {
    setEditingMember(null);
    setFormName('');
    setFormPhone('');
    setFormDept('');
    setFormRole('engineer');
    setFormJobTitle('');
    setFormGroup(CAOLIAO_MEMBER_ROLE_META.engineer.defaultGroup);
    setFormNotes('');
    setFormFormNotify(true);
    setFormApprovalNotify(false);
    setFormAtCollab(true);
    setEditorOpen(true);
  };

  const openEditModal = (m: CaoliaoMemberRecord) => {
    setEditingMember(m);
    setFormName(m.name);
    setFormPhone(m.phone);
    setFormDept(m.department);
    setFormRole(m.role);
    setFormJobTitle(m.jobTitle || '');
    setFormGroup(m.identityGroup || CAOLIAO_MEMBER_ROLE_META[m.role].defaultGroup);
    setFormNotes(m.notes || '');
    setFormFormNotify(m.notifyPreferences.formNotify);
    setFormApprovalNotify(m.notifyPreferences.approvalRequest);
    setFormAtCollab(m.notifyPreferences.atCollab);
    setEditorOpen(true);
  };

  const handleSaveEditor = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!formName.trim() || !formPhone.trim()) {
      onShowToast?.('error', '请填写成员姓名和 11 位手机号');
      return;
    }
    setIsSavingForm(true);
    try {
      if (editingMember) {
        const res = await updateCaoliaoMember(editingMember.id, {
          name: formName.trim(),
          phone: formPhone.trim(),
          department: formDept.trim() || '临床科室',
          role: formRole,
          jobTitle: formJobTitle.trim() || undefined,
          identityGroup: formGroup.trim() || CAOLIAO_MEMBER_ROLE_META[formRole].defaultGroup,
          notifyPreferences: {
            formNotify: formFormNotify,
            approvalRequest: formApprovalNotify,
            atCollab: formAtCollab
          },
          notes: formNotes.trim() || undefined
        });
        setMembers((prev) => prev.map((m) => (m.id === editingMember.id ? res.data : m)));
        setStats(res.stats);
        onShowToast?.('success', res.message);
      } else {
        const res = await createCaoliaoMember({
          name: formName.trim(),
          phone: formPhone.trim(),
          department: formDept.trim() || '临床科室',
          role: formRole,
          jobTitle: formJobTitle.trim() || undefined,
          identityGroup: formGroup.trim() || CAOLIAO_MEMBER_ROLE_META[formRole].defaultGroup,
          notifyPreferences: {
            formNotify: formFormNotify,
            approvalRequest: formApprovalNotify,
            atCollab: formAtCollab
          },
          notes: formNotes.trim() || undefined
        });
        setStats(res.stats);
        await loadMembers();
        onShowToast?.('success', res.message);
      }
      setEditorOpen(false);
    } catch (err: any) {
      onShowToast?.('error', err?.message || '保存成员信息失败');
    } finally {
      setIsSavingForm(false);
    }
  };

  const handleResendLog = async (log: CaoliaoDispatchNotifyLog) => {
    setResendingLogId(log.id);
    try {
      const res = await sendCaoliaoDispatchNotify({
        workOrderId: log.workOrderId,
        notifyConfig: {
          enabled: true,
          channels: log.channels,
          recipients: log.recipients.map((r) => ({
            role: r.role,
            roleLabel: r.roleLabel,
            name: r.name,
            phone: r.phone,
            isCaoliaoMember: r.isCaoliaoMember,
            wechatBindStatus: r.wechatBindStatus,
            selected: true
          }))
        }
      });
      await loadLogs();
      onShowToast?.('success', res.message);
    } catch (err: any) {
      onShowToast?.('error', err?.message || '补发派工消息失败');
    } finally {
      setResendingLogId(null);
    }
  };

  const allVisibleSelected = useMemo(
    () => members.length > 0 && members.every((m) => selectedIds.includes(m.id)),
    [members, selectedIds]
  );

  const toggleSelectAll = () => {
    if (allVisibleSelected) {
      setSelectedIds([]);
    } else {
      setSelectedIds(members.map((m) => m.id));
    }
  };

  const toggleSelectOne = (id: string) => {
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const pendingPushCount = (stats?.pendingPush || 0) + (stats?.authParticipants || 0);

  return (
    <div className="space-y-4">
      {/* 1. 微信公众号消息提醒与三方协作闭环指引 */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="p-2 rounded-lg bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-400 shrink-0">
              <Bell className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                草料成员管理 & 派工消息三方回传（工程师 / 科室主任 / 报修人员）
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                同步草料组织成员并与院内花名册对齐，派工时自动通过表单填写通知、审批申请与 @协作 触发微信公众号实时推送与互动。
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <a
              href="https://cli.im/help/feature-intros/hire-notification-wechat-official-account"
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-emerald-200 dark:border-emerald-800 bg-emerald-50/70 dark:bg-emerald-950/30 text-emerald-800 dark:text-emerald-300 hover:bg-emerald-100/80 text-xs font-semibold transition"
            >
              <span>草料公众号消息配置文档</span>
              <ExternalLink className="w-3.5 h-3.5" />
            </a>
            <button
              type="button"
              onClick={() => setShowGuide((v) => !v)}
              className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-medium cursor-pointer"
            >
              {showGuide ? '收起指引' : '展开配置指引'}
            </button>
          </div>
        </div>

        {showGuide && (
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3 pt-2 border-t border-slate-100 dark:border-slate-800 text-xs">
            <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-800/60 border border-slate-200/80 dark:border-slate-700/70 space-y-1">
              <div className="font-bold text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
                <span className="w-5 h-5 rounded-full bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 text-[11px] font-mono inline-flex items-center justify-center shrink-0">1</span>
                <span>拉取/推送草料成员并绑定微信</span>
              </div>
              <p className="text-slate-600 dark:text-slate-300 leading-relaxed">
                先从草料拉取现有成员（<code className="font-mono text-[11px]">base_members</code> 与 <code className="font-mono text-[11px]">base_auth_msg</code>），再将院内工程师、各科室主任一键推送至草料成员库；成员关注「草料二维码」公众号（或医院自有服务号）即可接收推送。
              </p>
            </div>
            <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-800/60 border border-slate-200/80 dark:border-slate-700/70 space-y-1">
              <div className="font-bold text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
                <span className="w-5 h-5 rounded-full bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 text-[11px] font-mono inline-flex items-center justify-center shrink-0">2</span>
                <span>绑定草料表单与消息提醒规则</span>
              </div>
              <p className="text-slate-600 dark:text-slate-300 leading-relaxed">
                在草料后台目标表单（如 <code className="font-mono text-[11px]">429792 医疗设备维保记录</code>）中开启「表单填写通知 / 审批流 / @协作」，并在本系统
                {onNavigateToRoutes ? (
                  <button
                    type="button"
                    onClick={onNavigateToRoutes}
                    className="mx-1 text-blue-600 hover:underline font-semibold cursor-pointer"
                  >
                    五大场景路由与映射
                  </button>
                ) : (
                  '「五大场景路由与映射」'
                )}
                绑定该表单 <code className="font-mono text-[11px]">tpl_id</code>。
              </p>
            </div>
            <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-800/60 border border-slate-200/80 dark:border-slate-700/70 space-y-1">
              <div className="font-bold text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
                <span className="w-5 h-5 rounded-full bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 text-[11px] font-mono inline-flex items-center justify-center shrink-0">3</span>
                <span>派工自动触发三方微信回传</span>
              </div>
              <p className="text-slate-600 dark:text-slate-300 leading-relaxed">
                调度员派工时系统自动匹配【承接工程师 + 报修科室主任 + 报修人】，写回含 <code className="font-mono text-[11px]">@姓名</code> 协作标记的派工记录，草料即刻推送微信消息并支持扫码回复互动。
              </p>
            </div>
          </div>
        )}
      </div>

      {/* 2. 核心成员统计 KPI 条 */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-3.5">
          <div className="text-xs text-slate-500 dark:text-slate-400">在管成员总数</div>
          <div className="mt-1 flex items-baseline gap-2">
            <span className="text-2xl font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100">
              {stats?.total ?? members.length}
            </span>
            <span className="text-[11px] text-slate-500">
              工程师 {stats?.engineers ?? 0} · 科主任 {stats?.deptDirectors ?? 0}
            </span>
          </div>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-3.5">
          <div className="text-xs text-slate-500 dark:text-slate-400">草料已入库成员（可微信推送）</div>
          <div className="mt-1 flex items-baseline gap-2">
            <span className="text-2xl font-bold font-mono tabular-nums text-emerald-700 dark:text-emerald-400">
              {(stats?.officialMembers ?? 0) + (stats?.pushedToCaoliao ?? 0)}
            </span>
            <span className="text-[11px] text-emerald-700 dark:text-emerald-400">
              正式 {stats?.officialMembers ?? 0} · API已推 {stats?.pushedToCaoliao ?? 0}
            </span>
          </div>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-3.5">
          <div className="text-xs text-slate-500 dark:text-slate-400">待推送加入草料成员库</div>
          <div className="mt-1 flex items-baseline gap-2">
            <span className="text-2xl font-bold font-mono tabular-nums text-amber-700 dark:text-amber-400">
              {pendingPushCount}
            </span>
            <span className="text-[11px] text-slate-500">
              扫码实名 {stats?.authParticipants ?? 0} · 院内待推 {stats?.pendingPush ?? 0}
            </span>
          </div>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-3.5">
          <div className="text-xs text-slate-500 dark:text-slate-400">累计派工消息回传</div>
          <div className="mt-1 flex items-baseline gap-2">
            <span className="text-2xl font-bold font-mono tabular-nums text-blue-700 dark:text-blue-400">
              {logs.length}
            </span>
            <span className="text-[11px] text-slate-500">
              覆盖工程师 / 科室主任 / 报修人
            </span>
          </div>
        </div>
      </div>

      {/* 3. 子视图切换与主操作按钮 */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setInnerTab('members')}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 cursor-pointer transition ${
                innerTab === 'members'
                  ? 'bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900'
                  : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
            >
              <Users className="w-3.5 h-3.5" />
              <span>草料成员花名册 ({members.length})</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setInnerTab('notify_logs');
                loadLogs();
              }}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 cursor-pointer transition ${
                innerTab === 'notify_logs'
                  ? 'bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900'
                  : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
            >
              <MessageSquare className="w-3.5 h-3.5" />
              <span>派工消息回传记录 ({logs.length})</span>
            </button>
          </div>

          {innerTab === 'members' ? (
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handlePullFromCaoliao}
                disabled={isPulling}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-xs font-semibold cursor-pointer transition"
              >
                <Download className={`w-3.5 h-3.5 ${isPulling ? 'animate-bounce' : ''}`} />
                <span>{isPulling ? '拉取中...' : '拉取草料成员列表'}</span>
              </button>

              <button
                type="button"
                onClick={() => handleImportHospitalStaff('key_roles')}
                disabled={isImporting}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 border border-slate-300 dark:border-slate-700 text-xs font-semibold cursor-pointer transition disabled:opacity-50"
                title="一键从院内人员花名册同步维修工程师、临床科室主任与医工调度员"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${isImporting ? 'animate-spin' : ''}`} />
                <span>{isImporting ? '导入中...' : '同步院内工程师/科主任'}</span>
              </button>

              <button
                type="button"
                onClick={() => handlePushToCaoliao()}
                disabled={isPushing}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white text-xs font-semibold cursor-pointer transition"
                title="调用草料官方 open.cli.im/api/member/addMember 接口批量注册为草料正式成员"
              >
                <UploadCloud className="w-3.5 h-3.5" />
                <span>
                  {isPushing
                    ? '推送中...'
                    : selectedIds.length > 0
                      ? `推送选中 (${selectedIds.length}) 至草料`
                      : '批量推送待同步成员至草料'}
                </span>
              </button>

              <button
                type="button"
                onClick={openAddModal}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-900 dark:bg-slate-100 hover:bg-slate-800 dark:hover:bg-slate-200 text-white dark:text-slate-900 text-xs font-semibold cursor-pointer transition"
              >
                <UserPlus className="w-3.5 h-3.5" />
                <span>新增成员</span>
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={loadLogs}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>刷新回执记录</span>
            </button>
          )}
        </div>

        {innerTab === 'members' ? (
          <>
            {/* 筛选条 */}
            <div className="px-4 py-2.5 bg-slate-50/70 dark:bg-slate-800/40 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center gap-2.5">
              <div className="relative flex-1 min-w-[200px] max-w-sm">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={keyword}
                  onChange={(e) => setKeyword(e.target.value)}
                  placeholder="搜索姓名、手机号、科室、草料身份组或 member_id..."
                  className="w-full pl-8 pr-3 py-1.5 text-xs bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500/30"
                />
              </div>

              <select
                value={roleFilter}
                onChange={(e) => setRoleFilter(e.target.value)}
                className="px-2.5 py-1.5 text-xs bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg text-slate-700 dark:text-slate-200"
              >
                <option value="all">全部协作角色</option>
                {ROLE_OPTIONS.map((r) => (
                  <option key={r} value={r}>
                    {CAOLIAO_MEMBER_ROLE_META[r].label}
                  </option>
                ))}
              </select>

              <select
                value={bindFilter}
                onChange={(e) => setBindFilter(e.target.value)}
                className="px-2.5 py-1.5 text-xs bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg text-slate-700 dark:text-slate-200"
              >
                <option value="all">全部草料绑定状态</option>
                <option value="official_member">草料正式成员</option>
                <option value="pushed_to_caoliao">已推送草料成员</option>
                <option value="auth_participant">扫码实名人员</option>
                <option value="pending_push">待同步至草料</option>
              </select>

              {selectedIds.length > 0 && (
                <span className="text-xs text-blue-700 dark:text-blue-400 font-semibold">
                  已勾选 {selectedIds.length} 人
                </span>
              )}
            </div>

            {/* 成员表格 */}
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400 font-semibold">
                    <th className="py-2.5 px-3 w-9">
                      <button type="button" onClick={toggleSelectAll} className="text-slate-500 hover:text-slate-900 cursor-pointer">
                        {allVisibleSelected ? <CheckSquare className="w-4 h-4 text-blue-600" /> : <Square className="w-4 h-4" />}
                      </button>
                    </th>
                    <th className="py-2.5 px-3">成员姓名与手机</th>
                    <th className="py-2.5 px-3">归属科室与职务</th>
                    <th className="py-2.5 px-3">协作角色 / 草料身份组</th>
                    <th className="py-2.5 px-3">草料微信成员状态</th>
                    <th className="py-2.5 px-3">微信消息触发订阅</th>
                    <th className="py-2.5 px-3 text-right">操作</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {isLoading && members.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="py-10 text-center text-slate-400">
                        正在加载草料成员列表...
                      </td>
                    </tr>
                  ) : members.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="py-10 text-center text-slate-400 space-y-2">
                        <div>当前筛选条件下暂无成员数据</div>
                        <div className="text-[11px]">可点击上方「拉取草料成员列表」或「同步院内工程师/科主任」快速初始化</div>
                      </td>
                    </tr>
                  ) : (
                    members.map((m) => {
                      const bindMeta = WECHAT_BIND_STATUS_META[m.wechatBindStatus];
                      const isChecked = selectedIds.includes(m.id);
                      const needsPush = m.wechatBindStatus === 'pending_push' || m.wechatBindStatus === 'auth_participant';
                      return (
                        <tr
                          key={m.id}
                          className={`hover:bg-slate-50/80 dark:hover:bg-slate-800/40 transition-colors ${
                            isChecked ? 'bg-blue-50/40 dark:bg-blue-950/20' : ''
                          }`}
                        >
                          <td className="py-2.5 px-3">
                            <button type="button" onClick={() => toggleSelectOne(m.id)} className="cursor-pointer text-slate-500">
                              {isChecked ? <CheckSquare className="w-4 h-4 text-blue-600" /> : <Square className="w-4 h-4" />}
                            </button>
                          </td>

                          <td className="py-2.5 px-3">
                            <div className="font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
                              <span>{m.name}</span>
                              {m.caoliaoMemberId && (
                                <span className="text-[10px] font-mono text-emerald-700 dark:text-emerald-400">
                                  #{m.caoliaoMemberId}
                                </span>
                              )}
                            </div>
                            <div className="text-[11px] text-slate-500 font-mono tabular-nums flex items-center gap-1 mt-0.5">
                              <Phone className="w-3 h-3 text-slate-400" />
                              <span>{m.phone}</span>
                            </div>
                          </td>

                          <td className="py-2.5 px-3">
                            <div className="text-slate-800 dark:text-slate-200 font-medium flex items-center gap-1">
                              <Building2 className="w-3 h-3 text-slate-400 shrink-0" />
                              <span>{m.department}</span>
                            </div>
                            {m.jobTitle && (
                              <div className="text-[11px] text-slate-500 mt-0.5">{m.jobTitle}</div>
                            )}
                          </td>

                          <td className="py-2.5 px-3">
                            <div className="flex flex-col gap-1">
                              <select
                                value={m.role}
                                onChange={(e) => handleQuickRoleChange(m, e.target.value as CaoliaoMemberRole)}
                                className="w-fit px-2 py-0.5 text-[11px] font-semibold rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-200 cursor-pointer"
                              >
                                {ROLE_OPTIONS.map((r) => (
                                  <option key={r} value={r}>
                                    {CAOLIAO_MEMBER_ROLE_META[r].label}
                                  </option>
                                ))}
                              </select>
                              <span className="text-[11px] text-slate-500">身份组：{m.identityGroup}</span>
                            </div>
                          </td>

                          <td className="py-2.5 px-3">
                            <div className="flex items-center gap-1.5" title={bindMeta.hint}>
                              <span className={`w-2 h-2 rounded-full shrink-0 ${bindMeta.dotClass}`} />
                              <span className={`font-semibold ${bindMeta.textClass}`}>{bindMeta.label}</span>
                            </div>
                            <div className="text-[10px] text-slate-400 mt-0.5">
                              {m.source === 'caoliao_rds_member'
                                ? '来源：草料正式成员表'
                                : m.source === 'caoliao_rds_auth'
                                  ? '来源：草料扫码实名库'
                                  : m.source === 'hospital_staff'
                                    ? '来源：院内花名册'
                                    : '来源：手动新增'}
                            </div>
                          </td>

                          <td className="py-2.5 px-3">
                            <div className="flex flex-wrap items-center gap-1.5">
                              {(
                                [
                                  { key: 'formNotify', label: '表单通知' },
                                  { key: 'approvalRequest', label: '审批申请' },
                                  { key: 'atCollab', label: '@协作' }
                                ] as const
                              ).map((item) => {
                                const on = Boolean(m.notifyPreferences[item.key]);
                                return (
                                  <button
                                    key={item.key}
                                    type="button"
                                    onClick={() => handleToggleNotifyPref(m, item.key)}
                                    className={`px-2 py-0.5 rounded text-[11px] font-medium border transition cursor-pointer ${
                                      on
                                        ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800'
                                        : 'bg-slate-50 dark:bg-slate-800 text-slate-400 border-slate-200 dark:border-slate-700'
                                    }`}
                                  >
                                    {on ? '✓ ' : ''}
                                    {item.label}
                                  </button>
                                );
                              })}
                            </div>
                          </td>

                          <td className="py-2.5 px-3 text-right whitespace-nowrap">
                            <div className="inline-flex items-center gap-1">
                              {needsPush && (
                                <button
                                  type="button"
                                  disabled={pushingSingleId === m.id}
                                  onClick={() => handlePushToCaoliao([m.id])}
                                  className="px-2 py-1 rounded bg-blue-50 hover:bg-blue-100 text-blue-700 border border-blue-200 text-[11px] font-semibold cursor-pointer disabled:opacity-50"
                                  title="推送为草料企业正式成员，支持公众号接收通知"
                                >
                                  {pushingSingleId === m.id ? '推送中...' : '推入草料'}
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => openEditModal(m)}
                                className="p-1.5 rounded text-slate-500 hover:text-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                                title="编辑成员"
                              >
                                <Edit3 className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => handleDelete(m)}
                                className="p-1.5 rounded text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/30 cursor-pointer"
                                title="从列表移除"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </>
        ) : (
          /* 派工消息回传与三方互动回执日志 */
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {logs.length === 0 ? (
              <div className="py-12 text-center text-xs text-slate-400 space-y-1.5">
                <MessageSquare className="w-8 h-8 mx-auto text-slate-300" />
                <div>暂无派工消息回传记录</div>
                <div>在「派工调度大厅」完成派工后，系统会自动向承接工程师、科室主任和报修人回传消息并在此留痕</div>
              </div>
            ) : (
              logs.map((log) => (
                <div key={log.id} className="p-4 hover:bg-slate-50/70 dark:hover:bg-slate-800/30 transition space-y-2.5 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono font-bold text-slate-900 dark:text-slate-100">{log.workOrderId}</span>
                      <span className="font-semibold text-slate-800 dark:text-slate-200">
                        {log.department} · {log.equipmentName}
                      </span>
                      <span
                        className={`px-2 py-0.5 rounded text-[11px] font-semibold ${
                          log.status === 'sent'
                            ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                            : log.status === 'dry_run'
                              ? 'bg-blue-50 text-blue-700 border border-blue-200'
                              : log.status === 'failed'
                                ? 'bg-rose-50 text-rose-700 border border-rose-200'
                                : 'bg-amber-50 text-amber-700 border border-amber-200'
                        }`}
                      >
                        {log.status === 'sent'
                          ? '草料实网已写回'
                          : log.status === 'dry_run'
                            ? '演练通过 · 院内已达'
                            : log.status === 'failed'
                              ? '草料写回失败'
                              : '院内已送达'}
                      </span>
                      {log.channels.map((ch) => (
                        <span key={ch} className="text-[11px] text-slate-600 dark:text-slate-300 bg-slate-100 dark:bg-slate-800 px-2 py-0.5 rounded">
                          {NOTIFY_CHANNEL_META[ch]?.shortLabel || ch}
                        </span>
                      ))}
                    </div>

                    <div className="flex items-center gap-2">
                      <span className="text-[11px] text-slate-400 font-mono">{log.sentAt}</span>
                      <button
                        type="button"
                        disabled={resendingLogId === log.id}
                        onClick={() => handleResendLog(log)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 text-[11px] font-semibold cursor-pointer disabled:opacity-50"
                      >
                        <Send className="w-3 h-3" />
                        <span>{resendingLogId === log.id ? '补发中...' : '一键补发'}</span>
                      </button>
                    </div>
                  </div>

                  {/* 三方接收人送达详情 */}
                  <div className="flex flex-wrap items-center gap-2">
                    {log.recipients.map((r, idx) => (
                      <div
                        key={`${log.id}-${r.role}-${idx}`}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700"
                      >
                        <span className="text-[11px] text-slate-500">{r.roleLabel}：</span>
                        <span className="font-semibold text-slate-900 dark:text-slate-100">{r.name}</span>
                        {r.phone && <span className="text-[11px] font-mono text-slate-500">{r.phone}</span>}
                        {r.inAppDelivered && (
                          <span className="text-[10px] text-emerald-700 dark:text-emerald-400 font-semibold">· 院内已达</span>
                        )}
                        {r.caoliaoTriggered && (
                          <span className="text-[10px] text-blue-700 dark:text-blue-400 font-semibold">
                            · {r.isCaoliaoMember ? '草料微信已触达' : '已写入草料表单'}
                          </span>
                        )}
                      </div>
                    ))}
                  </div>

                  {/* @协作消息体预览 */}
                  <div className="p-2.5 rounded-lg bg-slate-50 dark:bg-slate-800/50 border border-slate-200/70 dark:border-slate-700/60 text-slate-700 dark:text-slate-300 leading-relaxed">
                    {log.atMentionText && (
                      <span className="font-semibold text-blue-700 dark:text-blue-400 mr-1.5">{log.atMentionText}</span>
                    )}
                    <span>{log.messageBody.replace(log.atMentionText, '').trim()}</span>
                  </div>

                  {(log.writebackTaskId || log.errorMessage) && (
                    <div className="flex flex-wrap items-center gap-3 text-[11px] text-slate-400 font-mono">
                      {log.writebackTaskId && <span>写回任务: {log.writebackTaskId}</span>}
                      {log.caoliaoRecordId && <span>草料记录号: {log.caoliaoRecordId}</span>}
                      {log.codeId && <span>活码 code_id: {log.codeId}</span>}
                      {log.errorMessage && <span className="text-rose-600 font-sans">提示: {log.errorMessage}</span>}
                    </div>
                  )}
                </div>
              ))
            )}
          </div>
        )}
      </div>

      {/* 新增/编辑成员弹窗 */}
      {editorOpen && (
        <div className="apple-modal-backdrop" onClick={() => setEditorOpen(false)}>
          <div
            className="apple-modal-shell max-w-lg w-full"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="apple-modal-header">
              <div className="flex items-center gap-2">
                <UserPlus className="w-4 h-4 text-blue-600" />
                <h4 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                  {editingMember ? `编辑草料成员：${editingMember.name}` : '新增草料协作成员'}
                </h4>
              </div>
              <button
                type="button"
                onClick={() => setEditorOpen(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveEditor} className="flex flex-col min-h-0 flex-1 overflow-hidden">
              <div className="apple-modal-body space-y-3 text-xs">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                      成员姓名 <span className="text-rose-600">*</span>
                    </label>
                    <input
                      type="text"
                      required
                      value={formName}
                      onChange={(e) => setFormName(e.target.value)}
                      placeholder="如：崔伟 / 孙志强"
                      className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-900"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                      手机号（草料微信绑定凭证） <span className="text-rose-600">*</span>
                    </label>
                    <input
                      type="tel"
                      required
                      value={formPhone}
                      onChange={(e) => setFormPhone(e.target.value)}
                      placeholder="11位中国大陆手机号"
                      className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-900 font-mono"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                      归属科室
                    </label>
                    <input
                      type="text"
                      value={formDept}
                      onChange={(e) => setFormDept(e.target.value)}
                      placeholder="如：医学工程科 / 功能检查科 / 重症医学科"
                      className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-900"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                      职务/职称
                    </label>
                    <input
                      type="text"
                      value={formJobTitle}
                      onChange={(e) => setFormJobTitle(e.target.value)}
                      placeholder="如：主任医师 / 临床医学工程师"
                      className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-900"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                      派工协作角色
                    </label>
                    <select
                      value={formRole}
                      onChange={(e) => {
                        const next = e.target.value as CaoliaoMemberRole;
                        setFormRole(next);
                        setFormGroup(CAOLIAO_MEMBER_ROLE_META[next].defaultGroup);
                      }}
                      className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-900"
                    >
                      {ROLE_OPTIONS.map((r) => (
                        <option key={r} value={r}>
                          {CAOLIAO_MEMBER_ROLE_META[r].label}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                      对应草料身份组名称
                    </label>
                    <input
                      type="text"
                      value={formGroup}
                      onChange={(e) => setFormGroup(e.target.value)}
                      placeholder="如：维修工程师组 / 临床科室主任组"
                      className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-900"
                    />
                  </div>
                </div>

                <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 space-y-2">
                  <div className="font-semibold text-slate-800 dark:text-slate-200">
                    草料微信公众号消息接收订阅
                  </div>
                  <div className="flex flex-wrap gap-3">
                    <label className="inline-flex items-center gap-1.5 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={formFormNotify}
                        onChange={(e) => setFormFormNotify(e.target.checked)}
                        className="rounded text-emerald-600"
                      />
                      <span>表单填写通知</span>
                    </label>
                    <label className="inline-flex items-center gap-1.5 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={formApprovalNotify}
                        onChange={(e) => setFormApprovalNotify(e.target.checked)}
                        className="rounded text-emerald-600"
                      />
                      <span>审批申请提醒</span>
                    </label>
                    <label className="inline-flex items-center gap-1.5 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={formAtCollab}
                        onChange={(e) => setFormAtCollab(e.target.checked)}
                        className="rounded text-emerald-600"
                      />
                      <span>@协作消息提醒</span>
                    </label>
                  </div>
                </div>

                <div>
                  <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">备注说明</label>
                  <input
                    type="text"
                    value={formNotes}
                    onChange={(e) => setFormNotes(e.target.value)}
                    placeholder="选填，如负责楼栋、值班组别或特殊通知规则"
                    className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-900"
                  />
                </div>
              </div>

              <div className="apple-modal-footer justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setEditorOpen(false)}
                  className="px-3.5 py-1.5 rounded-lg border border-slate-300 text-xs font-semibold text-slate-600 hover:bg-slate-50 cursor-pointer"
                >
                  取消
                </button>
                <button
                  type="submit"
                  disabled={isSavingForm}
                  className="px-4 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
                >
                  {isSavingForm ? '保存中...' : '保存成员配置'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
