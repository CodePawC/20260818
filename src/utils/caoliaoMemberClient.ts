import type {
  CaoliaoDispatchNotifyConfig,
  CaoliaoDispatchNotifyLog,
  CaoliaoDispatchNotifyRecipient,
  CaoliaoMemberRecord,
  CaoliaoMemberRole,
  CaoliaoMemberStats,
  CaoliaoNotificationChannel,
  CaoliaoRemoteFormSummary,
  CaoliaoWechatBindStatus
} from '../types/caoliaoMemberTypes';

export const CAOLIAO_MEMBER_ROLE_META: Record<
  CaoliaoMemberRole,
  { label: string; shortLabel: string; badgeClass: string; defaultGroup: string }
> = {
  engineer: {
    label: '维修工程师',
    shortLabel: '工程师',
    badgeClass: 'text-blue-700 bg-blue-50 border-blue-200 dark:text-blue-300 dark:bg-blue-950/40 dark:border-blue-800',
    defaultGroup: '维修工程师组'
  },
  dept_director: {
    label: '临床科室主任',
    shortLabel: '科室主任',
    badgeClass: 'text-violet-700 bg-violet-50 border-violet-200 dark:text-violet-300 dark:bg-violet-950/40 dark:border-violet-800',
    defaultGroup: '临床科室主任组'
  },
  reporter: {
    label: '临床报修人员',
    shortLabel: '报修人',
    badgeClass: 'text-emerald-700 bg-emerald-50 border-emerald-200 dark:text-emerald-300 dark:bg-emerald-950/40 dark:border-emerald-800',
    defaultGroup: '临床报修人员组'
  },
  dispatcher: {
    label: '医工调度 / 装备科管理',
    shortLabel: '医工调度',
    badgeClass: 'text-amber-700 bg-amber-50 border-amber-200 dark:text-amber-300 dark:bg-amber-950/40 dark:border-amber-800',
    defaultGroup: '医工调度管理组'
  },
  admin: {
    label: '院领导 / 管理员',
    shortLabel: '管理员',
    badgeClass: 'text-slate-700 bg-slate-100 border-slate-300 dark:text-slate-200 dark:bg-slate-800 dark:border-slate-700',
    defaultGroup: '院级审批管理组'
  },
  other: {
    label: '其他协作人员',
    shortLabel: '其他',
    badgeClass: 'text-slate-600 bg-slate-50 border-slate-200 dark:text-slate-300 dark:bg-slate-800/60 dark:border-slate-700',
    defaultGroup: '院内协作人员'
  }
};

export const WECHAT_BIND_STATUS_META: Record<
  CaoliaoWechatBindStatus,
  { label: string; hint: string; textClass: string; dotClass: string }
> = {
  official_member: {
    label: '草料正式成员',
    hint: '已同步自草料企业成员表 (base_members)，绑定微信公众号即可实时接收表单通知、审批与@协作',
    textClass: 'text-emerald-700 dark:text-emerald-400',
    dotClass: 'bg-emerald-500'
  },
  pushed_to_caoliao: {
    label: '已推送草料成员',
    hint: '已通过草料开放 API 写入组织成员库，提醒对方关注「草料二维码」公众号即可接收微信推送',
    textClass: 'text-blue-700 dark:text-blue-400',
    dotClass: 'bg-blue-500'
  },
  auth_participant: {
    label: '扫码实名人员',
    hint: '已在草料微信扫码实名登记 (base_auth_msg)，建议一键推送加入草料正式成员以支持派工/审批主动提醒',
    textClass: 'text-amber-700 dark:text-amber-400',
    dotClass: 'bg-amber-500'
  },
  pending_push: {
    label: '待同步至草料',
    hint: '目前仅在院内系统档案中，可一键推送至草料成员库',
    textClass: 'text-slate-500 dark:text-slate-400',
    dotClass: 'bg-slate-400'
  }
};

export const NOTIFY_CHANNEL_META: Record<
  CaoliaoNotificationChannel,
  { label: string; shortLabel: string; description: string }
> = {
  form_notify: {
    label: '表单填写通知',
    shortLabel: '表单通知',
    description: '写入派工表单记录时，草料自动通过微信公众号向配置接收人发送新数据提醒'
  },
  approval_request: {
    label: '审批申请提醒',
    shortLabel: '审批申请',
    description: '触发草料审批节点待办通知，推送给科室主任或医工科领导进行微信确认'
  },
  at_collab: {
    label: '@协作消息',
    shortLabel: '@协作',
    description: '自动在派工记录中写入 @工程师 @科室主任 @报修人 协作标记，便于微信端互动回复'
  }
};

async function parseJsonSafe(res: Response) {
  const json = await res.json().catch(() => ({}));
  if (!res.ok || json.success === false) {
    throw new Error(json.error || json.message || `请求失败 (HTTP ${res.status})`);
  }
  return json;
}

export async function fetchCaoliaoMembers(filters?: {
  keyword?: string;
  role?: string;
  bindStatus?: string;
  department?: string;
}): Promise<{ data: CaoliaoMemberRecord[]; stats: CaoliaoMemberStats }> {
  const qs = new URLSearchParams();
  if (filters?.keyword) qs.set('keyword', filters.keyword);
  if (filters?.role && filters.role !== 'all') qs.set('role', filters.role);
  if (filters?.bindStatus && filters.bindStatus !== 'all') qs.set('bindStatus', filters.bindStatus);
  if (filters?.department && filters.department !== 'all') qs.set('department', filters.department);
  const res = await fetch(`/api/caoliao/members${qs.toString() ? `?${qs.toString()}` : ''}`);
  const json = await parseJsonSafe(res);
  return { data: json.data || [], stats: json.stats };
}

export async function pullCaoliaoMembersFromRemote(includeMaskedAuthNames = false): Promise<{
  message: string;
  stats: CaoliaoMemberStats;
  members: CaoliaoMemberRecord[];
}> {
  const res = await fetch('/api/caoliao/members/pull-caoliao', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ includeMaskedAuthNames })
  });
  const json = await parseJsonSafe(res);
  return { message: json.message, stats: json.stats, members: json.members || [] };
}

export async function importHospitalStaffToCaoliaoMembers(
  mode: 'key_roles' | 'engineers' | 'dept_directors' | 'all' = 'key_roles'
): Promise<{ message: string; stats: CaoliaoMemberStats; members: CaoliaoMemberRecord[] }> {
  const res = await fetch('/api/caoliao/members/import-staff', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ mode })
  });
  const json = await parseJsonSafe(res);
  return { message: json.message, stats: json.stats, members: json.members || [] };
}

export async function createCaoliaoMember(payload: {
  name: string;
  phone: string;
  department: string;
  role: CaoliaoMemberRole;
  jobTitle?: string;
  identityGroup?: string;
  notifyPreferences?: { formNotify: boolean; approvalRequest: boolean; atCollab: boolean };
  notes?: string;
}): Promise<{ data: CaoliaoMemberRecord; stats: CaoliaoMemberStats; message: string }> {
  const res = await fetch('/api/caoliao/members', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload)
  });
  const json = await parseJsonSafe(res);
  return { data: json.data, stats: json.stats, message: json.message };
}

export async function updateCaoliaoMember(
  id: string,
  patch: Partial<CaoliaoMemberRecord>
): Promise<{ data: CaoliaoMemberRecord; stats: CaoliaoMemberStats; message: string }> {
  const res = await fetch(`/api/caoliao/members/${encodeURIComponent(id)}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(patch)
  });
  const json = await parseJsonSafe(res);
  return { data: json.data, stats: json.stats, message: json.message };
}

export async function deleteCaoliaoMember(id: string): Promise<{ stats: CaoliaoMemberStats; message: string }> {
  const res = await fetch(`/api/caoliao/members/${encodeURIComponent(id)}`, {
    method: 'DELETE'
  });
  const json = await parseJsonSafe(res);
  return { stats: json.stats, message: json.message };
}

export async function pushMembersToCaoliao(params: {
  memberIds?: string[];
  members?: Array<{ name: string; phone: string }>;
}): Promise<{ message: string; stats: CaoliaoMemberStats; members: CaoliaoMemberRecord[] }> {
  const res = await fetch('/api/caoliao/members/push-caoliao', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params)
  });
  const json = await parseJsonSafe(res);
  return { message: json.message, stats: json.stats, members: json.members || [] };
}

export async function fetchCaoliaoRemoteForms(searchKey?: string): Promise<CaoliaoRemoteFormSummary[]> {
  const qs = searchKey ? `?searchKey=${encodeURIComponent(searchKey)}` : '';
  const res = await fetch(`/api/caoliao/v2/forms${qs}`);
  const json = await parseJsonSafe(res);
  return Array.isArray(json.data) ? json.data : [];
}

export async function fetchCaoliaoFormFields(tplId: string): Promise<{
  tplId: string;
  name: string;
  fields: Array<{ fieldId: string; name: string; fieldType: string; required?: boolean }>;
}> {
  const res = await fetch(`/api/caoliao/v2/forms/${encodeURIComponent(tplId)}`);
  const json = await parseJsonSafe(res);
  return json.data;
}

export interface CaoliaoOnlineFormRecord {
  recordId: string;
  recordNo?: string;
  tplId: string;
  formName: string;
  codeId?: string;
  codeName?: string;
  submitTime: string;
  submitDate: string;
  submitterName?: string;
  processStatus?: string;
  auditStatus?: string;
  fields: Array<{ fieldId?: string; label: string; value: string; fieldType?: string }>;
  summary: string;
  source: 'openapi_v2' | 'rds_fallback';
}

export async function fetchCaoliaoFormRecords(
  tplId: string,
  params?: {
    startDate?: string;
    endDate?: string;
    searchKey?: string;
    pageSize?: number;
    pageToken?: string;
  }
): Promise<{
  tplId: string;
  formName: string;
  total: number;
  hasMore: boolean;
  nextPageToken?: string;
  data: CaoliaoOnlineFormRecord[];
}> {
  const qs = new URLSearchParams();
  if (params?.startDate) qs.set('startDate', params.startDate);
  if (params?.endDate) qs.set('endDate', params.endDate);
  if (params?.searchKey) qs.set('searchKey', params.searchKey);
  if (params?.pageSize) qs.set('pageSize', String(params.pageSize));
  if (params?.pageToken) qs.set('pageToken', params.pageToken);
  const res = await fetch(`/api/caoliao/v2/forms/${encodeURIComponent(tplId)}/records${qs.toString() ? `?${qs.toString()}` : ''}`);
  const json = await parseJsonSafe(res);
  return {
    tplId: String(json.tplId || tplId),
    formName: String(json.formName || `表单 ${tplId}`),
    total: Number(json.total ?? (Array.isArray(json.data) ? json.data.length : 0)),
    hasMore: Boolean(json.hasMore),
    nextPageToken: json.nextPageToken ? String(json.nextPageToken) : undefined,
    data: Array.isArray(json.data) ? json.data : []
  };
}

export async function bootstrapCaoliaoDispatchForm(): Promise<{
  message: string;
  data: {
    formId: string;
    formName: string;
    fieldMapping: Record<string, string>;
    policy: any;
    scenarioRoutes: any[];
  };
}> {
  const res = await fetch('/api/caoliao/v2/forms/bootstrap-dispatch', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' }
  });
  const json = await parseJsonSafe(res);
  return { message: json.message, data: json.data };
}

export async function resolveDispatchNotifyRecipients(params: {
  workOrderId?: string;
  department?: string;
  engineerName?: string;
  engineerPhone?: string;
  reporterName?: string;
  reporterPhone?: string;
}): Promise<{
  recipients: CaoliaoDispatchNotifyRecipient[];
  defaultChannels: CaoliaoNotificationChannel[];
  targetTplId: string;
  targetFormName: string;
  writebackMode: 'live' | 'dry_run' | 'offline_hold';
  apiKeyConfigured: boolean;
}> {
  const res = await fetch('/api/caoliao/dispatch-notify/resolve', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params)
  });
  const json = await parseJsonSafe(res);
  return json.data;
}

export async function sendCaoliaoDispatchNotify(params: {
  workOrderId?: string;
  workOrder?: any;
  notifyConfig?: CaoliaoDispatchNotifyConfig;
  customMessage?: string;
}): Promise<{ message: string; log: CaoliaoDispatchNotifyLog }> {
  const res = await fetch('/api/caoliao/dispatch-notify/send', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params)
  });
  const json = await parseJsonSafe(res);
  return { message: json.message, log: json.data?.log };
}

export async function fetchCaoliaoDispatchNotifyLogs(workOrderId?: string, limit = 80): Promise<CaoliaoDispatchNotifyLog[]> {
  const qs = new URLSearchParams();
  if (workOrderId) qs.set('workOrderId', workOrderId);
  qs.set('limit', String(limit));
  const res = await fetch(`/api/caoliao/dispatch-notify/logs?${qs.toString()}`);
  const json = await parseJsonSafe(res);
  return Array.isArray(json.data) ? json.data : [];
}
