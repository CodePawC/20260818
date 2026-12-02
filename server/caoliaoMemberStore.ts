import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import type {
  CaoliaoDispatchNotifyLog,
  CaoliaoDispatchNotifyRecipient,
  CaoliaoMemberRecord,
  CaoliaoMemberRole,
  CaoliaoMemberStats,
  CaoliaoNotificationChannel,
  CaoliaoWechatBindStatus
} from '../src/types/caoliaoMemberTypes';
import type { StaffPersonMaster } from '../src/types';

const MAX_NOTIFY_LOGS = 300;

export const ROLE_TO_IDENTITY_GROUP: Record<CaoliaoMemberRole, string> = {
  engineer: '维修工程师组',
  dept_director: '临床科室主任组',
  reporter: '临床报修人员组',
  dispatcher: '医工调度管理组',
  admin: '院级审批管理组',
  other: '院内协作人员'
};

export function normalizeMobilePhone(raw?: string | null): string {
  const digits = String(raw || '').replace(/\D/g, '');
  if (digits.length === 11 && digits.startsWith('1')) return digits;
  if (digits.length === 13 && digits.startsWith('861')) return digits.slice(2);
  return digits.slice(0, 20);
}

export function isValidMainlandMobile(phone?: string | null): boolean {
  return /^1[3-9]\d{9}$/.test(normalizeMobilePhone(phone));
}

export function inferMemberRoleFromStaff(staff?: Partial<StaffPersonMaster> | null): CaoliaoMemberRole {
  if (!staff) return 'reporter';
  const roleText = `${staff.role || ''} ${(staff.roles || []).join(' ')} ${staff.title || ''}`.toLowerCase();
  const deptText = String(staff.departmentName || '').toLowerCase();

  if (roleText.includes('院长') || roleText.includes('系统管理员') || roleText.includes('超级管理员')) {
    return 'admin';
  }
  if (roleText.includes('调度') || (deptText.includes('医学工程') && roleText.includes('主任')) || (deptText.includes('设备') && roleText.includes('主任'))) {
    return 'dispatcher';
  }
  if (
    roleText.includes('医学工程') ||
    roleText.includes('维修工程') ||
    roleText.includes('医工') ||
    roleText.includes('工程师') ||
    deptText.includes('医学工程') ||
    deptText.includes('设备科')
  ) {
    return 'engineer';
  }
  if (roleText.includes('科室主任') || roleText.includes('科主任') || roleText.includes('主任') || roleText.includes('护士长')) {
    return 'dept_director';
  }
  return 'reporter';
}

function defaultNotifyPrefsForRole(role: CaoliaoMemberRole) {
  if (role === 'engineer') {
    return { formNotify: true, approvalRequest: false, atCollab: true };
  }
  if (role === 'dept_director' || role === 'admin' || role === 'dispatcher') {
    return { formNotify: true, approvalRequest: true, atCollab: true };
  }
  return { formNotify: true, approvalRequest: false, atCollab: true };
}

function normalizeDeptKey(dept?: string | null): string {
  return String(dept || '')
    .trim()
    .replace(/\s+/g, '')
    .replace(/[（(].*?[）)]/g, '')
    .toLowerCase();
}

export class CaoliaoMemberStore {
  private membersFile: string;
  private logsFile: string;
  private members: CaoliaoMemberRecord[] = [];
  private logs: CaoliaoDispatchNotifyLog[] = [];

  constructor(dataDir: string) {
    this.membersFile = path.join(dataDir, 'caoliao_members_store.json');
    this.logsFile = path.join(dataDir, 'caoliao_dispatch_notify_logs.json');
    this.members = this.loadJson<CaoliaoMemberRecord[]>(this.membersFile, []);
    this.logs = this.loadJson<CaoliaoDispatchNotifyLog[]>(this.logsFile, []);
  }

  private loadJson<T>(filePath: string, fallback: T): T {
    try {
      const dir = path.dirname(filePath);
      if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
      if (fs.existsSync(filePath)) {
        const raw = fs.readFileSync(filePath, 'utf8');
        const parsed = JSON.parse(raw);
        if (parsed !== null && parsed !== undefined) return parsed as T;
      }
    } catch (err) {
      console.error(`[CaoliaoMemberStore] Failed to load ${filePath}:`, err);
    }
    return fallback;
  }

  private saveMembers() {
    try {
      const dir = path.dirname(this.membersFile);
      if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(this.membersFile, JSON.stringify(this.members, null, 2), 'utf8');
    } catch (err) {
      console.error('[CaoliaoMemberStore] Failed to save members:', err);
    }
  }

  private saveLogs() {
    try {
      const dir = path.dirname(this.logsFile);
      if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(this.logsFile, JSON.stringify(this.logs.slice(0, MAX_NOTIFY_LOGS), null, 2), 'utf8');
    } catch (err) {
      console.error('[CaoliaoMemberStore] Failed to save notify logs:', err);
    }
  }

  public getAllMembers(): CaoliaoMemberRecord[] {
    return this.members;
  }

  public getMemberById(id: string): CaoliaoMemberRecord | undefined {
    return this.members.find((m) => m.id === id);
  }

  public getStats(): CaoliaoMemberStats {
    const active = this.members.filter((m) => m.status !== 'disabled');
    return {
      total: this.members.length,
      officialMembers: active.filter((m) => m.wechatBindStatus === 'official_member').length,
      pushedToCaoliao: active.filter((m) => m.wechatBindStatus === 'pushed_to_caoliao').length,
      authParticipants: active.filter((m) => m.wechatBindStatus === 'auth_participant').length,
      pendingPush: active.filter((m) => m.wechatBindStatus === 'pending_push').length,
      engineers: active.filter((m) => m.role === 'engineer').length,
      deptDirectors: active.filter((m) => m.role === 'dept_director').length,
      reporters: active.filter((m) => m.role === 'reporter').length,
      dispatchers: active.filter((m) => m.role === 'dispatcher' || m.role === 'admin').length
    };
  }

  public queryMembers(filters: {
    keyword?: string;
    role?: string;
    bindStatus?: string;
    department?: string;
  }): CaoliaoMemberRecord[] {
    let list = [...this.members];
    if (filters.role && filters.role !== 'all') {
      list = list.filter((m) => m.role === filters.role);
    }
    if (filters.bindStatus && filters.bindStatus !== 'all') {
      list = list.filter((m) => m.wechatBindStatus === filters.bindStatus);
    }
    if (filters.department && filters.department !== 'all') {
      const deptKey = normalizeDeptKey(filters.department);
      list = list.filter((m) => normalizeDeptKey(m.department).includes(deptKey));
    }
    if (filters.keyword && filters.keyword.trim()) {
      const kw = filters.keyword.trim().toLowerCase();
      list = list.filter((m) =>
        `${m.name} ${m.phone} ${m.department} ${m.identityGroup} ${m.jobTitle || ''} ${m.caoliaoMemberId || ''}`
          .toLowerCase()
          .includes(kw)
      );
    }
    // 优先排列正式成员与核心岗位
    const statusWeight: Record<CaoliaoWechatBindStatus, number> = {
      official_member: 0,
      pushed_to_caoliao: 1,
      auth_participant: 2,
      pending_push: 3
    };
    list.sort((a, b) => {
      const sw = (statusWeight[a.wechatBindStatus] ?? 9) - (statusWeight[b.wechatBindStatus] ?? 9);
      if (sw !== 0) return sw;
      return a.name.localeCompare(b.name, 'zh-CN');
    });
    return list;
  }

  public upsertMember(input: {
    id?: string;
    name: string;
    phone: string;
    department?: string;
    role?: CaoliaoMemberRole;
    jobTitle?: string;
    identityGroup?: string;
    wechatBindStatus?: CaoliaoWechatBindStatus;
    source?: CaoliaoMemberRecord['source'];
    caoliaoMemberId?: string;
    caoliaoAuthId?: string;
    staffId?: string;
    notifyPreferences?: Partial<CaoliaoMemberRecord['notifyPreferences']>;
    status?: 'active' | 'disabled';
    notes?: string;
  }): CaoliaoMemberRecord {
    const cleanName = String(input.name || '').trim().slice(0, 40);
    const cleanPhone = normalizeMobilePhone(input.phone);
    if (!cleanName) throw new Error('成员姓名不能为空');
    if (!cleanPhone || cleanPhone.length < 7) throw new Error('请填写有效的手机号或联系电话');

    const nowStr = new Date().toLocaleString('zh-CN', { hour12: false });
    const existingIdx = this.members.findIndex(
      (m) =>
        (input.id && m.id === input.id) ||
        (cleanPhone && m.phone === cleanPhone) ||
        (input.caoliaoMemberId && m.caoliaoMemberId === input.caoliaoMemberId)
    );

    const role: CaoliaoMemberRole = input.role || (existingIdx >= 0 ? this.members[existingIdx].role : 'reporter');
    const defaultPrefs = defaultNotifyPrefsForRole(role);

    if (existingIdx >= 0) {
      const cur = this.members[existingIdx];
      const updated: CaoliaoMemberRecord = {
        ...cur,
        name: cleanName,
        phone: cleanPhone,
        department: input.department !== undefined ? String(input.department).trim() || cur.department : cur.department,
        role,
        jobTitle: input.jobTitle !== undefined ? String(input.jobTitle).trim() : cur.jobTitle,
        identityGroup:
          input.identityGroup !== undefined
            ? String(input.identityGroup).trim() || ROLE_TO_IDENTITY_GROUP[role]
            : cur.identityGroup || ROLE_TO_IDENTITY_GROUP[role],
        wechatBindStatus: input.wechatBindStatus || cur.wechatBindStatus,
        caoliaoMemberId: input.caoliaoMemberId || cur.caoliaoMemberId,
        caoliaoAuthId: input.caoliaoAuthId || cur.caoliaoAuthId,
        staffId: input.staffId || cur.staffId,
        notifyPreferences: {
          ...cur.notifyPreferences,
          ...(input.notifyPreferences || {})
        },
        status: input.status || cur.status,
        notes: input.notes !== undefined ? String(input.notes).trim() : cur.notes,
        updatedAt: nowStr
      };
      this.members[existingIdx] = updated;
      this.saveMembers();
      return updated;
    }

    const created: CaoliaoMemberRecord = {
      id: `CLM-${Date.now().toString().slice(-6)}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`,
      caoliaoMemberId: input.caoliaoMemberId,
      caoliaoAuthId: input.caoliaoAuthId,
      staffId: input.staffId,
      name: cleanName,
      phone: cleanPhone,
      department: String(input.department || '临床科室').trim(),
      role,
      jobTitle: input.jobTitle ? String(input.jobTitle).trim() : undefined,
      identityGroup: String(input.identityGroup || ROLE_TO_IDENTITY_GROUP[role]).trim(),
      wechatBindStatus: input.wechatBindStatus || 'pending_push',
      source: input.source || 'manual',
      notifyPreferences: {
        ...defaultPrefs,
        ...(input.notifyPreferences || {})
      },
      status: input.status || 'active',
      notes: input.notes ? String(input.notes).trim() : undefined,
      createdAt: nowStr,
      updatedAt: nowStr
    };
    this.members.unshift(created);
    this.saveMembers();
    return created;
  }

  public updateMember(id: string, patch: Partial<CaoliaoMemberRecord>): CaoliaoMemberRecord | null {
    const idx = this.members.findIndex((m) => m.id === id);
    if (idx === -1) return null;
    const cur = this.members[idx];
    const nextRole = (patch.role || cur.role) as CaoliaoMemberRole;
    const nextPhone = patch.phone !== undefined ? normalizeMobilePhone(patch.phone) : cur.phone;
    const updated: CaoliaoMemberRecord = {
      ...cur,
      ...(patch.name !== undefined ? { name: String(patch.name).trim().slice(0, 40) || cur.name } : {}),
      phone: nextPhone || cur.phone,
      ...(patch.department !== undefined ? { department: String(patch.department).trim() || cur.department } : {}),
      role: nextRole,
      ...(patch.jobTitle !== undefined ? { jobTitle: String(patch.jobTitle).trim() } : {}),
      ...(patch.identityGroup !== undefined
        ? { identityGroup: String(patch.identityGroup).trim() || ROLE_TO_IDENTITY_GROUP[nextRole] }
        : patch.role && patch.role !== cur.role
          ? { identityGroup: ROLE_TO_IDENTITY_GROUP[nextRole] }
          : {}),
      ...(patch.wechatBindStatus ? { wechatBindStatus: patch.wechatBindStatus } : {}),
      ...(patch.notifyPreferences
        ? {
            notifyPreferences: {
              ...cur.notifyPreferences,
              ...patch.notifyPreferences
            }
          }
        : {}),
      ...(patch.status ? { status: patch.status } : {}),
      ...(patch.notes !== undefined ? { notes: String(patch.notes).trim() } : {}),
      updatedAt: new Date().toLocaleString('zh-CN', { hour12: false })
    };
    this.members[idx] = updated;
    this.saveMembers();
    return updated;
  }

  public deleteMember(id: string): boolean {
    const before = this.members.length;
    this.members = this.members.filter((m) => m.id !== id);
    if (this.members.length !== before) {
      this.saveMembers();
      return true;
    }
    return false;
  }

  /**
   * 合并从草料 RDS (base_members + base_auth_msg) 拉取的真实成员，并与院内人员台账 staffStore 自动对齐部门与角色
   */
  public mergePulledCaoliaoMembers(params: {
    officialRows: Array<{ member_id: string | number; name: string; phone: string }>;
    authRows: Array<{ auth_id: string | number; name: string; phone: string }>;
    staffList: StaffPersonMaster[];
    includeMaskedAuthNames?: boolean;
  }): {
    addedCount: number;
    updatedCount: number;
    officialCount: number;
    authCount: number;
    total: number;
  } {
    const nowStr = new Date().toLocaleString('zh-CN', { hour12: false });
    const staffByPhone = new Map<string, StaffPersonMaster>();
    const staffByName = new Map<string, StaffPersonMaster>();
    for (const s of params.staffList) {
      const p = normalizeMobilePhone(s.phone);
      if (p) staffByPhone.set(p, s);
      if (s.name) staffByName.set(String(s.name).trim(), s);
    }

    let addedCount = 0;
    let updatedCount = 0;

    const upsertOne = (
      rawName: string,
      rawPhone: string,
      kind: 'official' | 'auth',
      remoteId: string
    ) => {
      const phone = normalizeMobilePhone(rawPhone);
      if (!phone) return;
      const trimmedName = String(rawName || '').trim();
      const isMaskedPhoneName = /^1[3-9]\d\*+\d{4}$/.test(trimmedName);
      const matchedStaff = staffByPhone.get(phone) || (!isMaskedPhoneName ? staffByName.get(trimmedName) : undefined);

      // 对于未填写实名（仅手机号掩码）的普通扫码人员，除非匹配到院内花名册或显式勾选，否则跳过避免污染成员列表
      if (kind === 'auth' && isMaskedPhoneName && !matchedStaff && !params.includeMaskedAuthNames) {
        return;
      }

      const resolvedName = matchedStaff?.name || (isMaskedPhoneName ? `微信扫码成员(${phone.slice(-4)})` : trimmedName);
      if (!resolvedName) return;

      const idx = this.members.findIndex(
        (m) =>
          m.phone === phone ||
          (kind === 'official' && m.caoliaoMemberId === remoteId) ||
          (kind === 'auth' && m.caoliaoAuthId === remoteId)
      );

      if (idx >= 0) {
        const cur = this.members[idx];
        const nextStatus: CaoliaoWechatBindStatus =
          kind === 'official'
            ? 'official_member'
            : cur.wechatBindStatus === 'official_member' || cur.wechatBindStatus === 'pushed_to_caoliao'
              ? cur.wechatBindStatus
              : 'auth_participant';
        const inferredRole = matchedStaff ? inferMemberRoleFromStaff(matchedStaff) : cur.role;
        this.members[idx] = {
          ...cur,
          name: matchedStaff?.name || (!isMaskedPhoneName ? resolvedName : cur.name),
          caoliaoMemberId: kind === 'official' ? remoteId : cur.caoliaoMemberId,
          caoliaoAuthId: kind === 'auth' ? remoteId : cur.caoliaoAuthId,
          staffId: matchedStaff?.id || cur.staffId,
          department: cur.department && cur.department !== '临床科室' ? cur.department : matchedStaff?.departmentName || cur.department || '临床科室',
          role: cur.role === 'reporter' && matchedStaff ? inferredRole : cur.role,
          jobTitle: cur.jobTitle || matchedStaff?.title,
          identityGroup: cur.identityGroup || ROLE_TO_IDENTITY_GROUP[inferredRole],
          wechatBindStatus: nextStatus,
          lastSyncedAt: nowStr,
          updatedAt: nowStr
        };
        updatedCount += 1;
      } else {
        const role: CaoliaoMemberRole = matchedStaff
          ? inferMemberRoleFromStaff(matchedStaff)
          : kind === 'official'
            ? 'dispatcher'
            : 'reporter';
        const record: CaoliaoMemberRecord = {
          id: `CLM-${kind === 'official' ? 'MEM' : 'AUTH'}-${remoteId}`,
          caoliaoMemberId: kind === 'official' ? remoteId : undefined,
          caoliaoAuthId: kind === 'auth' ? remoteId : undefined,
          staffId: matchedStaff?.id,
          name: resolvedName,
          phone,
          department: matchedStaff?.departmentName || (kind === 'official' ? '医学工程科 / 管理组' : '临床使用科室'),
          role,
          jobTitle: matchedStaff?.title,
          identityGroup: ROLE_TO_IDENTITY_GROUP[role],
          wechatBindStatus: kind === 'official' ? 'official_member' : 'auth_participant',
          source: kind === 'official' ? 'caoliao_rds_member' : 'caoliao_rds_auth',
          notifyPreferences: defaultNotifyPrefsForRole(role),
          status: 'active',
          lastSyncedAt: nowStr,
          createdAt: nowStr,
          updatedAt: nowStr
        };
        this.members.push(record);
        addedCount += 1;
      }
    };

    for (const row of params.officialRows) {
      upsertOne(row.name, row.phone, 'official', String(row.member_id));
    }
    for (const row of params.authRows) {
      upsertOne(row.name, row.phone, 'auth', String(row.auth_id));
    }

    this.saveMembers();
    return {
      addedCount,
      updatedCount,
      officialCount: params.officialRows.length,
      authCount: params.authRows.length,
      total: this.members.length
    };
  }

  /**
   * 从院内人员花名册批量导入成员（支持按角色一键导入：维修工程师 / 科室主任 / 全部关键岗位）
   */
  public importFromHospitalStaff(
    staffList: StaffPersonMaster[],
    filterMode: 'key_roles' | 'engineers' | 'dept_directors' | 'all' = 'key_roles'
  ): { addedCount: number; updatedCount: number; skippedInvalidPhone: number } {
    const nowStr = new Date().toLocaleString('zh-CN', { hour12: false });
    let addedCount = 0;
    let updatedCount = 0;
    let skippedInvalidPhone = 0;

    for (const s of staffList) {
      if (s.status === 'inactive') continue;
      const role = inferMemberRoleFromStaff(s);
      if (filterMode === 'engineers' && role !== 'engineer' && role !== 'dispatcher') continue;
      if (filterMode === 'dept_directors' && role !== 'dept_director') continue;
      if (filterMode === 'key_roles' && !['engineer', 'dept_director', 'dispatcher', 'admin'].includes(role)) continue;

      const phone = normalizeMobilePhone(s.phone);
      if (!isValidMainlandMobile(phone)) {
        skippedInvalidPhone += 1;
        continue;
      }

      const idx = this.members.findIndex((m) => m.phone === phone || (m.staffId && m.staffId === s.id));
      if (idx >= 0) {
        const cur = this.members[idx];
        this.members[idx] = {
          ...cur,
          name: s.name || cur.name,
          staffId: s.id,
          department: s.departmentName || cur.department,
          role,
          jobTitle: s.title || cur.jobTitle,
          identityGroup: cur.identityGroup || ROLE_TO_IDENTITY_GROUP[role],
          updatedAt: nowStr
        };
        updatedCount += 1;
      } else {
        this.members.push({
          id: `CLM-STF-${String(s.id).replace(/[^a-zA-Z0-9_-]/g, '')}`,
          staffId: s.id,
          name: s.name,
          phone,
          department: s.departmentName || '临床科室',
          role,
          jobTitle: s.title,
          identityGroup: ROLE_TO_IDENTITY_GROUP[role],
          wechatBindStatus: 'pending_push',
          source: 'hospital_staff',
          notifyPreferences: defaultNotifyPrefsForRole(role),
          status: 'active',
          createdAt: nowStr,
          updatedAt: nowStr
        });
        addedCount += 1;
      }
    }

    this.saveMembers();
    return { addedCount, updatedCount, skippedInvalidPhone };
  }

  public markMembersPushedToCaoliao(phones: string[]) {
    const phoneSet = new Set(phones.map((p) => normalizeMobilePhone(p)));
    const nowStr = new Date().toLocaleString('zh-CN', { hour12: false });
    let changed = 0;
    this.members = this.members.map((m) => {
      if (phoneSet.has(normalizeMobilePhone(m.phone))) {
        changed += 1;
        return {
          ...m,
          wechatBindStatus: m.wechatBindStatus === 'official_member' ? 'official_member' : 'pushed_to_caoliao',
          lastSyncedAt: nowStr,
          updatedAt: nowStr
        };
      }
      return m;
    });
    if (changed > 0) this.saveMembers();
    return changed;
  }

  /**
   * 为指定工单自动解析三方派工回传对象：承接工程师 + 报修科室主任 + 临床报修人
   */
  public resolveDispatchRecipients(params: {
    department?: string;
    engineerName?: string;
    engineerPhone?: string;
    reporterName?: string;
    reporterPhone?: string;
    staffList: StaffPersonMaster[];
  }): CaoliaoDispatchNotifyRecipient[] {
    const recipients: CaoliaoDispatchNotifyRecipient[] = [];
    const activeMembers = this.members.filter((m) => m.status !== 'disabled');

    const findMember = (name?: string, phone?: string): CaoliaoMemberRecord | undefined => {
      const normPhone = normalizeMobilePhone(phone);
      const normName = String(name || '').trim();
      if (normPhone) {
        const byPhone = activeMembers.find((m) => normalizeMobilePhone(m.phone) === normPhone);
        if (byPhone) return byPhone;
      }
      if (normName) {
        const byName = activeMembers.find((m) => m.name === normName);
        if (byName) return byName;
      }
      return undefined;
    };

    const isCaoliaoReady = (m?: CaoliaoMemberRecord) =>
      Boolean(m && (m.wechatBindStatus === 'official_member' || m.wechatBindStatus === 'pushed_to_caoliao'));

    // 1. 承接维修工程师
    if (params.engineerName && params.engineerName.trim()) {
      const engMember = findMember(params.engineerName, params.engineerPhone);
      const staffMatch = params.staffList.find(
        (s) => s.name === params.engineerName?.trim() || (params.engineerPhone && normalizeMobilePhone(s.phone) === normalizeMobilePhone(params.engineerPhone))
      );
      recipients.push({
        role: 'engineer',
        roleLabel: '承接维修工程师',
        name: params.engineerName.trim(),
        phone: engMember?.phone || normalizeMobilePhone(params.engineerPhone) || normalizeMobilePhone(staffMatch?.phone) || undefined,
        department: engMember?.department || staffMatch?.departmentName || '医学工程科',
        caoliaoMemberId: engMember?.caoliaoMemberId,
        memberRecordId: engMember?.id,
        isCaoliaoMember: isCaoliaoReady(engMember),
        wechatBindStatus: engMember?.wechatBindStatus || 'pending_push',
        selected: true
      });
    }

    // 2. 报修科室主任
    const targetDeptKey = normalizeDeptKey(params.department);
    let directorMember: CaoliaoMemberRecord | undefined;
    if (targetDeptKey) {
      directorMember = activeMembers.find(
        (m) =>
          m.role === 'dept_director' &&
          (normalizeDeptKey(m.department) === targetDeptKey ||
            normalizeDeptKey(m.department).includes(targetDeptKey) ||
            targetDeptKey.includes(normalizeDeptKey(m.department)))
      );
    }

    let directorStaff: StaffPersonMaster | undefined;
    if (!directorMember && targetDeptKey) {
      directorStaff = params.staffList.find((s) => {
        if (s.status === 'inactive') return false;
        const dk = normalizeDeptKey(s.departmentName);
        const deptMatch = dk === targetDeptKey || dk.includes(targetDeptKey) || targetDeptKey.includes(dk);
        if (!deptMatch) return false;
        const roleStr = `${s.role || ''} ${(s.roles || []).join(' ')} ${s.title || ''}`;
        return roleStr.includes('科室主任') || roleStr.includes('科主任') || roleStr.includes('主任') || roleStr.includes('护士长');
      });
      if (directorStaff) {
        directorMember = findMember(directorStaff.name, directorStaff.phone);
      }
    }

    if (directorMember || directorStaff) {
      const name = directorMember?.name || directorStaff?.name || '';
      const phone = directorMember?.phone || normalizeMobilePhone(directorStaff?.phone) || undefined;
      recipients.push({
        role: 'dept_director',
        roleLabel: `${params.department || '临床科室'}主任`,
        name,
        phone,
        department: directorMember?.department || directorStaff?.departmentName || params.department,
        caoliaoMemberId: directorMember?.caoliaoMemberId,
        memberRecordId: directorMember?.id,
        isCaoliaoMember: isCaoliaoReady(directorMember),
        wechatBindStatus: directorMember?.wechatBindStatus || 'pending_push',
        selected: true
      });
    } else {
      // 提供占位项，方便调度员在派工弹窗内直接填写/关联本科室主任
      recipients.push({
        role: 'dept_director',
        roleLabel: `${params.department || '临床科室'}主任`,
        name: '',
        phone: '',
        department: params.department || '临床科室',
        isCaoliaoMember: false,
        wechatBindStatus: 'pending_push',
        selected: false
      });
    }

    // 3. 临床报修人
    const repName = String(params.reporterName || '').trim();
    const repPhone = normalizeMobilePhone(params.reporterPhone);
    if (repName || repPhone) {
      const repMember = findMember(repName, repPhone);
      const repStaff = params.staffList.find(
        (s) => (repName && s.name === repName) || (repPhone && normalizeMobilePhone(s.phone) === repPhone)
      );
      recipients.push({
        role: 'reporter',
        roleLabel: '临床报修人员',
        name: repName || repMember?.name || repStaff?.name || '临床报修人',
        phone: repPhone || repMember?.phone || normalizeMobilePhone(repStaff?.phone) || undefined,
        department: params.department || repMember?.department || repStaff?.departmentName,
        caoliaoMemberId: repMember?.caoliaoMemberId,
        memberRecordId: repMember?.id,
        isCaoliaoMember: isCaoliaoReady(repMember),
        wechatBindStatus: repMember?.wechatBindStatus || 'pending_push',
        selected: true
      });
    }

    return recipients;
  }

  public addNotifyLog(log: Omit<CaoliaoDispatchNotifyLog, 'id' | 'sentAt'>): CaoliaoDispatchNotifyLog {
    const entry: CaoliaoDispatchNotifyLog = {
      ...log,
      id: `CLN-${Date.now().toString().slice(-6)}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`,
      sentAt: new Date().toLocaleString('zh-CN', { hour12: false })
    };
    this.logs.unshift(entry);
    if (this.logs.length > MAX_NOTIFY_LOGS) {
      this.logs = this.logs.slice(0, MAX_NOTIFY_LOGS);
    }
    this.saveLogs();
    return entry;
  }

  public queryNotifyLogs(filters?: { workOrderId?: string; limit?: number }): CaoliaoDispatchNotifyLog[] {
    let list = this.logs;
    if (filters?.workOrderId) {
      list = list.filter((l) => l.workOrderId === filters.workOrderId);
    }
    const lim = Math.min(Math.max(Number(filters?.limit || 80), 1), 200);
    return list.slice(0, lim);
  }
}

export const CHANNEL_LABEL_MAP: Record<CaoliaoNotificationChannel, string> = {
  form_notify: '表单填写通知',
  approval_request: '审批申请提醒',
  at_collab: '@协作消息'
};

export function formatAtMentionLine(recipients: Array<{ name: string; roleLabel?: string }>): string {
  const names = Array.from(
    new Set(
      recipients
        .map((r) => String(r.name || '').trim())
        .filter((n) => n.length > 0 && n !== '未配置')
    )
  );
  if (names.length === 0) return '';
  return names.map((n) => `@${n}`).join(' ');
}
