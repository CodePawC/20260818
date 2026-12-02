export type CaoliaoMemberRole =
  | 'engineer'      // 医学工程科维修工程师
  | 'dept_director' // 临床/医技科室主任
  | 'reporter'      // 临床报修人员 / 科室设备管理员
  | 'dispatcher'    // 医工调度 / 装备科管理
  | 'admin'         // 院级领导 / 系统管理员
  | 'other';        // 其他协作人员

export type CaoliaoMemberSource =
  | 'caoliao_rds_member' // 草料企业正式成员表 (base_members)
  | 'caoliao_rds_auth'   // 草料微信扫码实名认证库 (base_auth_msg)
  | 'hospital_staff'     // 院内人员花名册导入 (staff_store)
  | 'manual';            // 人工录入

export type CaoliaoWechatBindStatus =
  | 'official_member'    // 已在草料正式成员列表中（可绑定草料/企业微信公众号接收通知）
  | 'pushed_to_caoliao'  // 已通过 OpenAPI 推送加入草料成员（待成员微信关注公众号确认）
  | 'auth_participant'   // 已在草料微信扫码实名登记（建议一键提升为草料正式成员以接收派工/审批通知）
  | 'pending_push';      // 仅在院内系统，尚未推送至草料成员库

export type CaoliaoNotificationChannel =
  | 'form_notify'      // 表单填写通知（写入草料表单自动触发微信消息提醒）
  | 'approval_request' // 审批申请消息（触发草料审批节点待办推送）
  | 'at_collab';       // @协作消息（通过 @姓名 协作标记与后续动态提醒）

export interface CaoliaoMemberNotifyPreferences {
  formNotify: boolean;
  approvalRequest: boolean;
  atCollab: boolean;
}

export interface CaoliaoMemberRecord {
  id: string;
  caoliaoMemberId?: string;
  caoliaoAuthId?: string;
  staffId?: string;
  name: string;
  phone: string;
  department: string;
  role: CaoliaoMemberRole;
  jobTitle?: string;
  identityGroup: string; // 对应草料身份组名称，如 维修工程师组 / 临床科室主任组 / 临床报修员组
  wechatBindStatus: CaoliaoWechatBindStatus;
  source: CaoliaoMemberSource;
  notifyPreferences: CaoliaoMemberNotifyPreferences;
  status: 'active' | 'disabled';
  notes?: string;
  lastSyncedAt?: string;
  createdAt: string;
  updatedAt: string;
}

export interface CaoliaoMemberStats {
  total: number;
  officialMembers: number;
  pushedToCaoliao: number;
  authParticipants: number;
  pendingPush: number;
  engineers: number;
  deptDirectors: number;
  reporters: number;
  dispatchers: number;
}

export interface CaoliaoDispatchNotifyRecipient {
  role: 'engineer' | 'dept_director' | 'reporter';
  roleLabel: string;
  name: string;
  phone?: string;
  department?: string;
  caoliaoMemberId?: string;
  memberRecordId?: string;
  isCaoliaoMember: boolean;
  wechatBindStatus?: CaoliaoWechatBindStatus;
  selected: boolean;
}

export interface CaoliaoDispatchNotifyConfig {
  enabled: boolean;
  channels: CaoliaoNotificationChannel[];
  recipients: CaoliaoDispatchNotifyRecipient[];
  customMessage?: string;
  targetTplId?: string;
}

export interface CaoliaoDispatchNotifyLog {
  id: string;
  workOrderId: string;
  equipmentId?: string;
  equipmentName: string;
  department: string;
  codeId?: string;
  triggerStage: 'pre_dispatch' | 'dispatch' | 'manual_resend';
  channels: CaoliaoNotificationChannel[];
  recipients: Array<{
    role: 'engineer' | 'dept_director' | 'reporter';
    roleLabel: string;
    name: string;
    phone?: string;
    isCaoliaoMember: boolean;
    wechatBindStatus?: CaoliaoWechatBindStatus;
    inAppDelivered: boolean;
    caoliaoTriggered: boolean;
  }>;
  atMentionText: string;
  messageBody: string;
  writebackTaskId?: string;
  caoliaoRecordId?: string;
  executionMode: 'live' | 'dry_run' | 'offline_hold';
  status: 'sent' | 'dry_run' | 'partial' | 'failed';
  errorMessage?: string;
  operatorName: string;
  sentAt: string;
}

export interface CaoliaoRemoteFormSummary {
  tplId: string;
  name: string;
  number?: string;
  typeText?: string;
  note?: string;
  source: 'openapi_v2' | 'rds_base_tables';
}
