import type express from 'express';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import type { PartnerOrganization, StaffPersonMaster } from '../src/types';
import type { VendorUserAccount } from '../src/types/vendorCollaborationTypes';
import { VENDOR_ACCOUNTS } from '../src/utils/vendorCollaborationData';
import { canManageMasterDataByPolicy } from '../src/utils/rbacPolicy';
import {
  type AuthSessionEngine,
  type VerifiedSessionUser,
  getClientIp,
  summarizeUserAgent,
  setSessionCookie,
  clearSessionCookie
} from './authSessionEngine';

interface CredentialRecord {
  accountKey: string;
  passwordSalt: string;
  passwordHash: string;
  isDefaultPassword: boolean;
  passwordUpdatedAt?: string;
  lastLoginAt?: string;
  loginCount: number;
  failedAttempts: number;
  lockedUntil?: number;
}

interface AuthCredentialsFile {
  version: number;
  records: Record<string, CredentialRecord>;
}

export interface AuthRouterDeps {
  dataDir: string;
  atomicWriteJsonFile: (filePath: string, data: unknown) => void;
  getStaff: () => StaffPersonMaster[];
  getPartners: () => PartnerOrganization[];
  updatePartnerPortalAccess: (params: {
    partnerId: string;
    portalAuthorized: boolean;
    operatorName: string;
    note?: string;
  }) => PartnerOrganization | null;
  sessionEngine: AuthSessionEngine;
}

const DEFAULT_INITIAL_PASSWORDS = (() => {
  const envPwd = String(process.env.AUTH_DEFAULT_PASSWORD || '').trim();
  const list = ['Wlrmyy@2026', '123456'];
  if (envPwd && !list.includes(envPwd)) {
    list.unshift(envPwd);
  }
  return list;
})();

const MAX_FAILED_ATTEMPTS = 5;
const LOCK_DURATION_MS = 5 * 60 * 1000; // 5 minutes

const SUPER_ADMIN_SESSION_USER: VerifiedSessionUser = {
  id: 'SUPER_ADMIN',
  employeeNo: 'ADMIN-001',
  name: '系统总管',
  role: '系统管理员',
  departmentName: '医院信息中心 / 医疗设备科',
  organization: '五莲县人民医院',
  stakeholderCategory: 'hospital_administration',
  isAdmin: true
};

function hashPassword(password: string, salt: string): string {
  return crypto.scryptSync(password, salt, 64).toString('hex');
}

function verifyPasswordHash(password: string, salt: string, expectedHex: string): boolean {
  try {
    const computed = Buffer.from(hashPassword(password, salt), 'hex');
    const expected = Buffer.from(expectedHex, 'hex');
    if (computed.length !== expected.length) return false;
    return crypto.timingSafeEqual(computed, expected);
  } catch {
    return false;
  }
}

function buildStaffSessionUser(staff: StaffPersonMaster): VerifiedSessionUser {
  const isAdmin =
    staff.employeeNo === 'ADMIN-001' ||
    staff.role === '系统管理员' ||
    staff.role === '超级管理员';
  return {
    id: staff.id,
    employeeNo: staff.employeeNo,
    name: staff.name,
    role: staff.role,
    departmentName: staff.departmentName,
    organization: staff.organization,
    stakeholderCategory: staff.stakeholderCategory,
    isAdmin
  };
}

function mapPartnerTypeToCategory(partner: PartnerOrganization): string {
  if (partner.radiationServiceTags && partner.radiationServiceTags.length > 0) {
    return '放射卫生检测机构';
  }
  switch (partner.type) {
    case 'calibration_agency':
      return '计量检测机构';
    case 'manufacturer':
      return '设备生产厂家';
    case 'third_party_repair':
      return '第三方维保商';
    case 'supplier':
      return '备件与供货商';
    default:
      return '合作服务单位';
  }
}

function buildVendorAccountFromPartner(partner: PartnerOrganization): VendorUserAccount {
  const officialName = partner.name.trim();
  const enrich = VENDOR_ACCOUNTS.find(
    (v) => v.vendorId === partner.id || v.vendorName.trim() === officialName
  );
  const primaryPhone = String(partner.contactPhone || '')
    .split('/')[0]
    .trim();
  return {
    vendorId: partner.id,
    vendorName: officialName,
    accountUsername: officialName,
    contactPerson: partner.contactPerson || enrich?.contactPerson || '单位联系人',
    phone: primaryPhone || enrich?.phone || '',
    category: enrich?.category || mapPartnerTypeToCategory(partner),
    creditCode: partner.bankAccount?.taxNo || enrich?.creditCode || '',
    contractNo: partner.contractNo || enrich?.contractNo || '',
    bankName: partner.bankAccount?.bankName || enrich?.bankName || '',
    bankAccount: partner.bankAccount?.accountNo || enrich?.bankAccount || '',
    frameworkScope:
      (partner.serviceScope && partner.serviceScope.length > 0
        ? partner.serviceScope.join('；')
        : '') ||
      enrich?.frameworkScope ||
      partner.contractName ||
      '',
    radiationServiceTags:
      partner.radiationServiceTags && partner.radiationServiceTags.length > 0
        ? partner.radiationServiceTags
        : undefined
  };
}

export function registerAuthRoutes(app: express.Express, deps: AuthRouterDeps) {
  const {
    dataDir,
    atomicWriteJsonFile,
    getStaff,
    getPartners,
    updatePartnerPortalAccess,
    sessionEngine
  } = deps;
  const credentialsFile = path.join(dataDir, 'auth_credentials.json');
  const radiationStoreFile = path.join(dataDir, 'radiation_safety_store.json');

  const findRadiationWorkerAsStaff = (
    rawAccount: string,
    normalized: string
  ): StaffPersonMaster | null => {
    try {
      if (!fs.existsSync(radiationStoreFile)) return null;
      const parsed = JSON.parse(fs.readFileSync(radiationStoreFile, 'utf8'));
      const workers = Array.isArray(parsed?.workers) ? parsed.workers : [];
      const matched = workers.find(
        (w: any) =>
          String(w?.employeeNo || '').toLowerCase() === normalized ||
          String(w?.staffName || '').toLowerCase() === normalized ||
          (w?.phone && String(w.phone).trim() === rawAccount)
      );
      if (!matched) return null;
      return {
        id: `RAD-STAFF-${matched.id || matched.employeeNo}`,
        employeeNo: String(matched.employeeNo || ''),
        name: String(matched.staffName || ''),
        gender: matched.gender === '女' ? '女' : '男',
        stakeholderCategory: 'hospital_clinical',
        organization: '五莲县人民医院',
        departmentId: 'RAD',
        departmentName: String(matched.department || '医学影像科'),
        role: String(matched.roleTitle || '放射技师'),
        roles: ['放射工作人员', String(matched.roleTitle || '放射技师')],
        phone: String(matched.phone || ''),
        workplace: String(matched.primaryRoomName || ''),
        isEquipmentAdmin: false,
        isAdverseEventAdmin: false,
        isRadiationWorker: true,
        title: String(matched.roleTitle || '放射工作人员'),
        isPrimaryContact: false,
        status: matched.status === 'resigned' ? 'inactive' : 'active'
      };
    } catch {
      return null;
    }
  };

  const loadCredentials = (): AuthCredentialsFile => {
    try {
      if (fs.existsSync(credentialsFile)) {
        const parsed = JSON.parse(fs.readFileSync(credentialsFile, 'utf8'));
        if (parsed && typeof parsed === 'object' && parsed.records && typeof parsed.records === 'object') {
          return parsed as AuthCredentialsFile;
        }
      }
    } catch (err) {
      console.warn('[Auth] Failed to load auth_credentials.json, using empty state:', err);
    }
    return { version: 1, records: {} };
  };

  const saveCredentials = (store: AuthCredentialsFile) => {
    try {
      atomicWriteJsonFile(credentialsFile, store);
    } catch (err) {
      console.error('[Auth] Failed to save auth_credentials.json:', err);
    }
  };

  const ensureCredentialRecord = (store: AuthCredentialsFile, accountKey: string): CredentialRecord => {
    if (!store.records[accountKey]) {
      const salt = crypto.randomBytes(16).toString('hex');
      store.records[accountKey] = {
        accountKey,
        passwordSalt: salt,
        passwordHash: hashPassword(DEFAULT_INITIAL_PASSWORDS[0], salt),
        isDefaultPassword: true,
        loginCount: 0,
        failedAttempts: 0
      };
    }
    return store.records[accountKey];
  };

  const checkPasswordForRecord = (record: CredentialRecord, plainPassword: string): boolean => {
    if (record.isDefaultPassword) {
      if (DEFAULT_INITIAL_PASSWORDS.includes(plainPassword)) {
        return true;
      }
    }
    return verifyPasswordHash(plainPassword, record.passwordSalt, record.passwordHash);
  };

  // POST /api/auth/login — 生产级统一身份认证入口（院内职工 / 超级管理员 / 签约服务商）
  app.post('/api/auth/login', (req, res) => {
    try {
      const rawAccount = String(req.body?.account || '').trim();
      const rawPassword = String(req.body?.password || '');
      const portalType: 'staff' | 'vendor' = req.body?.portalType === 'vendor' ? 'vendor' : 'staff';
      const rememberMe = req.body?.rememberMe !== false;

      if (!rawAccount || !rawPassword) {
        return res.status(400).json({
          success: false,
          code: 'MISSING_CREDENTIALS',
          error: '请输入账号和密码'
        });
      }

      const store = loadCredentials();
      const normalized = rawAccount.toLowerCase();
      const ip = getClientIp(req);
      const deviceSummary = summarizeUserAgent(req.headers['user-agent']);

      // 通道 A：外协服务商门户登录（严格校验公司正式全称 + 院方手动授权门禁）
      if (portalType === 'vendor') {
        const partners = getPartners();
        const matchedPartner = partners.find((p) => p.name.trim() === rawAccount);

        if (!matchedPartner) {
          sessionEngine.recordAuditLog({
            action: 'login_failed',
            outcome: 'failure',
            accountKey: `vendor:${rawAccount}`,
            portalType: 'vendor',
            ip,
            deviceSummary,
            detail: '未匹配到已备案的公司正式全称'
          });
          return res.status(401).json({
            success: false,
            code: 'PARTNER_NOT_FOUND',
            error: '未匹配到已备案的公司正式名称，请核对公司全称是否与医院登记完全一致'
          });
        }

        if (!matchedPartner.portalAuthorized) {
          sessionEngine.recordAuditLog({
            action: 'login_failed',
            outcome: 'failure',
            accountKey: `vendor:${matchedPartner.id}`,
            employeeNo: matchedPartner.name.trim(),
            userName: matchedPartner.name.trim(),
            portalType: 'vendor',
            ip,
            deviceSummary,
            detail: '未获得外协服务商平台手动登录授权的往来单位尝试登录被拦截'
          });
          return res.status(403).json({
            success: false,
            code: 'PARTNER_NOT_AUTHORIZED',
            error: '该单位尚未获得外协服务商平台登录授权，请联系医院医学装备科在「往来单位」中手动开通'
          });
        }

        const matchedVendor = buildVendorAccountFromPartner(matchedPartner);
        const accountKey = `vendor:${matchedVendor.vendorId}`;
        const record = ensureCredentialRecord(store, accountKey);

        if (record.lockedUntil && record.lockedUntil > Date.now()) {
          const remainMin = Math.ceil((record.lockedUntil - Date.now()) / 60000);
          return res.status(429).json({
            success: false,
            code: 'ACCOUNT_LOCKED',
            error: `密码连续错误次数过多，该账号已临时锁定，请约 ${remainMin} 分钟后重试`
          });
        }

        if (!checkPasswordForRecord(record, rawPassword)) {
          record.failedAttempts = (record.failedAttempts || 0) + 1;
          const lockedNow = record.failedAttempts >= MAX_FAILED_ATTEMPTS;
          if (lockedNow) {
            record.lockedUntil = Date.now() + LOCK_DURATION_MS;
          }
          saveCredentials(store);
          sessionEngine.recordAuditLog({
            action: lockedNow ? 'account_locked' : 'login_failed',
            outcome: 'failure',
            accountKey,
            employeeNo: matchedVendor.accountUsername,
            userName: matchedVendor.vendorName,
            portalType: 'vendor',
            ip,
            deviceSummary,
            detail: lockedNow ? '连续 5 次密码错误触发 5 分钟临时锁定' : `密码校验失败（第 ${record.failedAttempts} 次）`
          });
          const remain = Math.max(0, MAX_FAILED_ATTEMPTS - record.failedAttempts);
          return res.status(401).json({
            success: false,
            code: 'INVALID_CREDENTIALS',
            failedAttempts: record.failedAttempts,
            error: remain > 0
              ? `账号或密码错误（还可尝试 ${remain} 次）`
              : '密码连续错误 5 次，该账号已临时锁定 5 分钟'
          });
        }

        record.failedAttempts = 0;
        record.lockedUntil = undefined;
        record.loginCount = (record.loginCount || 0) + 1;
        record.lastLoginAt = new Date().toISOString();
        saveCredentials(store);

        const vendorUser: VerifiedSessionUser = {
          id: matchedVendor.vendorId,
          employeeNo: matchedVendor.accountUsername,
          name: matchedVendor.contactPerson || matchedVendor.vendorName,
          role: '签约服务商',
          departmentName: matchedVendor.vendorName,
          organization: matchedVendor.vendorName,
          stakeholderCategory: 'oem_vendor',
          isAdmin: false
        };

        const { session, token } = sessionEngine.createSession({
          accountKey,
          portalType: 'vendor',
          user: vendorUser,
          vendorId: matchedVendor.vendorId,
          rememberMe,
          req
        });
        setSessionCookie(req, res, token, rememberMe);

        sessionEngine.recordAuditLog({
          action: 'login_success',
          outcome: 'success',
          accountKey,
          employeeNo: matchedVendor.accountUsername,
          userName: matchedVendor.vendorName,
          portalType: 'vendor',
          ip,
          deviceSummary,
          detail: '外协服务商门户认证通过'
        });

        return res.json({
          success: true,
          portalType: 'vendor',
          token,
          sessionId: session.sid,
          vendor: matchedVendor,
          security: {
            isDefaultPassword: record.isDefaultPassword,
            lastLoginAt: record.lastLoginAt,
            loginCount: record.loginCount
          }
        });
      }

      // 通道 B：院内职工与超级管理员登录
      const isSuperAdminAccount =
        normalized === 'admin' ||
        normalized === 'admin-001' ||
        rawAccount === '系统总管';

      if (isSuperAdminAccount) {
        const accountKey = 'staff:ADMIN-001';
        const record = ensureCredentialRecord(store, accountKey);

        if (record.lockedUntil && record.lockedUntil > Date.now()) {
          const remainMin = Math.ceil((record.lockedUntil - Date.now()) / 60000);
          return res.status(429).json({
            success: false,
            code: 'ACCOUNT_LOCKED',
            error: `密码连续错误次数过多，管理员账号已临时锁定，请约 ${remainMin} 分钟后重试`
          });
        }

        if (!checkPasswordForRecord(record, rawPassword)) {
          record.failedAttempts = (record.failedAttempts || 0) + 1;
          const lockedNow = record.failedAttempts >= MAX_FAILED_ATTEMPTS;
          if (lockedNow) {
            record.lockedUntil = Date.now() + LOCK_DURATION_MS;
          }
          saveCredentials(store);
          sessionEngine.recordAuditLog({
            action: lockedNow ? 'account_locked' : 'login_failed',
            outcome: 'failure',
            accountKey,
            employeeNo: 'ADMIN-001',
            userName: '系统总管',
            portalType: 'staff',
            ip,
            deviceSummary,
            detail: lockedNow ? '管理员密码连续 5 次错误触发锁定' : `管理员密码校验失败（第 ${record.failedAttempts} 次）`
          });
          const remain = Math.max(0, MAX_FAILED_ATTEMPTS - record.failedAttempts);
          return res.status(401).json({
            success: false,
            code: 'INVALID_CREDENTIALS',
            failedAttempts: record.failedAttempts,
            error: remain > 0
              ? `账号或密码错误（还可尝试 ${remain} 次）`
              : '密码连续错误 5 次，账号已临时锁定 5 分钟'
          });
        }

        record.failedAttempts = 0;
        record.lockedUntil = undefined;
        record.loginCount = (record.loginCount || 0) + 1;
        record.lastLoginAt = new Date().toISOString();
        saveCredentials(store);

        const { session, token } = sessionEngine.createSession({
          accountKey,
          portalType: 'staff',
          user: SUPER_ADMIN_SESSION_USER,
          auditFromAdmin: true,
          rememberMe,
          req
        });
        setSessionCookie(req, res, token, rememberMe);

        sessionEngine.recordAuditLog({
          action: 'login_success',
          outcome: 'success',
          accountKey,
          employeeNo: 'ADMIN-001',
          userName: '系统总管',
          portalType: 'staff',
          ip,
          deviceSummary,
          detail: rememberMe ? '系统管理员认证通过（持久登录）' : '系统管理员认证通过（单次会话）'
        });

        return res.json({
          success: true,
          portalType: 'staff',
          isAdmin: true,
          token,
          sessionId: session.sid,
          security: {
            isDefaultPassword: record.isDefaultPassword,
            lastLoginAt: record.lastLoginAt,
            loginCount: record.loginCount
          }
        });
      }

      const staffList = getStaff();
      const matchedStaff =
        staffList.find(
          (s) =>
            s.employeeNo.toLowerCase() === normalized ||
            s.name.toLowerCase() === normalized ||
            (s.phone && s.phone.trim() === rawAccount) ||
            s.id.toLowerCase() === normalized
        ) || findRadiationWorkerAsStaff(rawAccount, normalized);

      if (!matchedStaff) {
        sessionEngine.recordAuditLog({
          action: 'login_failed',
          outcome: 'failure',
          accountKey: `staff:${rawAccount}`,
          portalType: 'staff',
          ip,
          deviceSummary,
          detail: '未匹配到在册职工工号/姓名'
        });
        return res.status(401).json({
          success: false,
          code: 'INVALID_CREDENTIALS',
          error: '工号/账号或密码错误，请核对在册职工信息后重试'
        });
      }

      if (matchedStaff.status && matchedStaff.status !== 'active') {
        sessionEngine.recordAuditLog({
          action: 'login_failed',
          outcome: 'failure',
          accountKey: `staff:${matchedStaff.employeeNo}`,
          employeeNo: matchedStaff.employeeNo,
          userName: matchedStaff.name,
          portalType: 'staff',
          ip,
          deviceSummary,
          detail: '停用账号尝试登录被拦截'
        });
        return res.status(403).json({
          success: false,
          code: 'ACCOUNT_DISABLED',
          error: '该职工账号当前为停用状态，请联系医学装备科或信息科核实启用'
        });
      }

      const accountKey = `staff:${matchedStaff.employeeNo}`;
      const record = ensureCredentialRecord(store, accountKey);

      if (record.lockedUntil && record.lockedUntil > Date.now()) {
        const remainMin = Math.ceil((record.lockedUntil - Date.now()) / 60000);
        return res.status(429).json({
          success: false,
          code: 'ACCOUNT_LOCKED',
          error: `密码连续错误次数过多，该账号已临时锁定，请约 ${remainMin} 分钟后重试`
        });
      }

      if (!checkPasswordForRecord(record, rawPassword)) {
        record.failedAttempts = (record.failedAttempts || 0) + 1;
        const lockedNow = record.failedAttempts >= MAX_FAILED_ATTEMPTS;
        if (lockedNow) {
          record.lockedUntil = Date.now() + LOCK_DURATION_MS;
        }
        saveCredentials(store);
        sessionEngine.recordAuditLog({
          action: lockedNow ? 'account_locked' : 'login_failed',
          outcome: 'failure',
          accountKey,
          employeeNo: matchedStaff.employeeNo,
          userName: matchedStaff.name,
          portalType: 'staff',
          ip,
          deviceSummary,
          detail: lockedNow ? '连续 5 次密码错误触发 5 分钟临时锁定' : `密码校验失败（第 ${record.failedAttempts} 次）`
        });
        const remain = Math.max(0, MAX_FAILED_ATTEMPTS - record.failedAttempts);
        return res.status(401).json({
          success: false,
          code: 'INVALID_CREDENTIALS',
          failedAttempts: record.failedAttempts,
          error: remain > 0
            ? `工号/账号或密码错误（还可尝试 ${remain} 次）`
            : '密码连续错误 5 次，该账号已临时锁定 5 分钟'
        });
      }

      record.failedAttempts = 0;
      record.lockedUntil = undefined;
      record.loginCount = (record.loginCount || 0) + 1;
      record.lastLoginAt = new Date().toISOString();
      saveCredentials(store);

      const sessionUser = buildStaffSessionUser(matchedStaff);
      const { session, token } = sessionEngine.createSession({
        accountKey,
        portalType: 'staff',
        user: sessionUser,
        auditFromAdmin: sessionUser.isAdmin,
        rememberMe,
        req
      });
      setSessionCookie(req, res, token, rememberMe);

      sessionEngine.recordAuditLog({
        action: 'login_success',
        outcome: 'success',
        accountKey,
        employeeNo: matchedStaff.employeeNo,
        userName: matchedStaff.name,
        portalType: 'staff',
        ip,
        deviceSummary,
        detail: `${matchedStaff.departmentName} · ${matchedStaff.role} 认证通过`
      });

      return res.json({
        success: true,
        portalType: 'staff',
        isAdmin: sessionUser.isAdmin,
        token,
        sessionId: session.sid,
        staff: matchedStaff,
        security: {
          isDefaultPassword: record.isDefaultPassword,
          lastLoginAt: record.lastLoginAt,
          loginCount: record.loginCount
        }
      });
    } catch (err: any) {
      console.error('[Auth Login Error]', err);
      return res.status(500).json({ success: false, error: err?.message || '认证服务暂时不可用，请稍后重试' });
    }
  });

  // GET /api/auth/me — 校验服务端签名会话并恢复当前身份（无需在 localStorage 存储 Token）
  app.get('/api/auth/me', (req, res) => {
    const verified = sessionEngine.verifySessionFromRequest(req);
    if (!verified) {
      return res.status(401).json({
        success: false,
        authenticated: false,
        code: 'AUTH_SESSION_REQUIRED',
        error: '会话未登录或已失效'
      });
    }

    const { session, token } = verified;
    const store = loadCredentials();
    const record = store.records[session.accountKey];

    if (session.portalType === 'vendor') {
      const matchedPartner = getPartners().find((p) => p.id === session.vendorId);
      if (!matchedPartner || !matchedPartner.portalAuthorized) {
        sessionEngine.revokeSessionById(session.sid);
        clearSessionCookie(req, res);
        return res.status(401).json({
          success: false,
          authenticated: false,
          code: 'PARTNER_NOT_AUTHORIZED',
          error: '该单位的外协服务商平台登录授权已被撤销或档案已失效，请联系医院医学装备科'
        });
      }
      const matchedVendor = buildVendorAccountFromPartner(matchedPartner);
      return res.json({
        success: true,
        authenticated: true,
        portalType: 'vendor',
        token,
        sessionId: session.sid,
        vendor: matchedVendor,
        security: {
          isDefaultPassword: record ? record.isDefaultPassword : true,
          lastLoginAt: record?.lastLoginAt || session.createdAt,
          passwordUpdatedAt: record?.passwordUpdatedAt || null,
          loginCount: record?.loginCount || 1,
          activeSessionCount: sessionEngine.countActiveSessions(session.accountKey)
        }
      });
    }

    const staffList = getStaff();
    const matchedStaff = session.user.isAdmin
      ? null
      : staffList.find((s) => s.employeeNo === session.user.employeeNo) ||
        findRadiationWorkerAsStaff(
          session.user.employeeNo,
          session.user.employeeNo.toLowerCase()
        ) ||
        null;

    return res.json({
      success: true,
      authenticated: true,
      portalType: 'staff',
      isAdmin: session.user.isAdmin,
      auditFromAdmin: Boolean(session.auditFromAdmin),
      token,
      sessionId: session.sid,
      user: session.user,
      staff: matchedStaff,
      security: {
        isDefaultPassword: record ? record.isDefaultPassword : true,
        lastLoginAt: record?.lastLoginAt || session.createdAt,
        passwordUpdatedAt: record?.passwordUpdatedAt || null,
        loginCount: record?.loginCount || 1,
        activeSessionCount: sessionEngine.countActiveSessions(session.accountKey)
      }
    });
  });

  // POST /api/auth/logout — 主动吊销当前服务端会话并清除 HttpOnly Cookie
  app.post('/api/auth/logout', (req, res) => {
    const verified = sessionEngine.verifySessionFromRequest(req);
    if (verified) {
      sessionEngine.revokeSessionById(verified.session.sid);
      sessionEngine.recordAuditLog({
        action: 'logout',
        outcome: 'success',
        accountKey: verified.session.accountKey,
        employeeNo: verified.session.user.employeeNo,
        userName: verified.session.user.name,
        portalType: verified.session.portalType,
        ip: getClientIp(req),
        deviceSummary: summarizeUserAgent(req.headers['user-agent']),
        detail: '用户主动退出登录，服务端会话已吊销'
      });
    }
    clearSessionCookie(req, res);
    return res.json({ success: true, message: '已安全退出登录' });
  });

  // POST /api/auth/logout-others — 一键吊销本账号在其他终端上的活跃会话
  app.post('/api/auth/logout-others', (req, res) => {
    const verified = sessionEngine.verifySessionFromRequest(req);
    if (!verified) {
      return res.status(401).json({ success: false, error: '请先登录' });
    }
    const revoked = sessionEngine.revokeSessionsForAccount(
      verified.session.accountKey,
      verified.session.sid
    );
    sessionEngine.recordAuditLog({
      action: 'logout_others',
      outcome: 'success',
      accountKey: verified.session.accountKey,
      employeeNo: verified.session.user.employeeNo,
      userName: verified.session.user.name,
      portalType: verified.session.portalType,
      ip: getClientIp(req),
      deviceSummary: summarizeUserAgent(req.headers['user-agent']),
      detail: `已强制下线其他终端会话 ${revoked} 个`
    });
    return res.json({
      success: true,
      revokedCount: revoked,
      activeSessionCount: sessionEngine.countActiveSessions(verified.session.accountKey)
    });
  });

  // POST /api/auth/audit-switch — 管理员专属权限视角审计切换（服务端签发受控审计会话）
  app.post('/api/auth/audit-switch', (req, res) => {
    const verified = sessionEngine.verifySessionFromRequest(req);
    if (!verified || verified.session.portalType !== 'staff') {
      return res.status(401).json({ success: false, error: '请先登录系统' });
    }
    if (!verified.session.user.isAdmin && !verified.session.auditFromAdmin) {
      return res.status(403).json({
        success: false,
        error: '权限不足：仅系统管理员会话可执行权限视角审计切换'
      });
    }

    const targetEmployeeNo = String(req.body?.employeeNo || '').trim();
    const restoreAdmin = Boolean(req.body?.restoreAdmin) || targetEmployeeNo.toUpperCase() === 'ADMIN-001';

    let nextUser: VerifiedSessionUser;
    let targetStaff: StaffPersonMaster | null = null;

    if (restoreAdmin) {
      nextUser = SUPER_ADMIN_SESSION_USER;
    } else {
      const staffList = getStaff();
      const matched =
        staffList.find(
          (s) => s.employeeNo.toLowerCase() === targetEmployeeNo.toLowerCase()
        ) ||
        findRadiationWorkerAsStaff(
          targetEmployeeNo,
          targetEmployeeNo.toLowerCase()
        );
      if (matched) {
        targetStaff = matched;
        nextUser = buildStaffSessionUser(matched);
      } else if (req.body?.presetUser && typeof req.body.presetUser === 'object') {
        const p = req.body.presetUser;
        nextUser = {
          id: String(p.id || targetEmployeeNo || 'AUDIT_USER'),
          employeeNo: String(p.employeeNo || targetEmployeeNo),
          name: String(p.name || '审计视角'),
          role: String(p.role || '临床医护'),
          departmentName: String(p.departmentName || '全院'),
          organization: String(p.organization || '五莲县人民医院'),
          stakeholderCategory: String(p.stakeholderCategory || 'hospital_clinical'),
          isAdmin: false
        };
      } else {
        return res.status(404).json({ success: false, error: '未找到目标审计人员档案' });
      }
    }

    const oldSession = verified.session;
    sessionEngine.revokeSessionById(oldSession.sid);

    const { session: nextSession, token } = sessionEngine.createSession({
      accountKey: 'staff:ADMIN-001',
      portalType: 'staff',
      user: nextUser,
      auditFromAdmin: true,
      rememberMe: oldSession.rememberMe,
      req
    });
    setSessionCookie(req, res, token, oldSession.rememberMe);

    sessionEngine.recordAuditLog({
      action: 'admin_audit_switch',
      outcome: 'success',
      accountKey: 'staff:ADMIN-001',
      employeeNo: nextUser.employeeNo,
      userName: nextUser.name,
      actorEmpNo: 'ADMIN-001',
      actorName: '系统总管',
      portalType: 'staff',
      ip: getClientIp(req),
      deviceSummary: summarizeUserAgent(req.headers['user-agent']),
      detail: restoreAdmin
        ? '管理员结束视角审计，恢复系统总管视角'
        : `管理员切换至审计视角：${nextUser.name}（${nextUser.employeeNo} · ${nextUser.role}）`
    });

    return res.json({
      success: true,
      token,
      sessionId: nextSession.sid,
      isAdmin: nextUser.isAdmin,
      auditFromAdmin: true,
      user: nextUser,
      staff: targetStaff
    });
  });

  // POST /api/auth/change-password — 已登录用户自助修改登录密码（同步吊销其他终端并轮换令牌）
  app.post('/api/auth/change-password', (req, res) => {
    try {
      const verified = sessionEngine.verifySessionFromRequest(req);
      if (!verified) {
        return res.status(401).json({ success: false, error: '请先登录后再修改密码' });
      }

      const currentPassword = String(req.body?.currentPassword || '');
      const newPassword = String(req.body?.newPassword || '');

      if (!currentPassword || !newPassword) {
        return res.status(400).json({ success: false, error: '请输入当前密码和新密码' });
      }
      if (newPassword.length < 6 || newPassword.length > 64) {
        return res.status(400).json({ success: false, error: '新密码长度须为 6 至 64 位字符' });
      }
      if (currentPassword === newPassword) {
        return res.status(400).json({ success: false, error: '新密码不能与当前密码相同' });
      }

      const { session } = verified;
      const accountKey = session.accountKey;
      const store = loadCredentials();
      const record = ensureCredentialRecord(store, accountKey);

      if (!checkPasswordForRecord(record, currentPassword)) {
        return res.status(400).json({ success: false, error: '当前密码验证失败，请重新输入' });
      }

      const nextSalt = crypto.randomBytes(16).toString('hex');
      const nowIso = new Date().toISOString();
      record.passwordSalt = nextSalt;
      record.passwordHash = hashPassword(newPassword, nextSalt);
      record.isDefaultPassword = false;
      record.passwordUpdatedAt = nowIso;
      record.failedAttempts = 0;
      record.lockedUntil = undefined;
      saveCredentials(store);

      // Revoke all other sessions and rotate current session token
      const revokedOthers = sessionEngine.revokeSessionsForAccount(accountKey, session.sid);
      sessionEngine.revokeSessionById(session.sid);
      const { session: rotated, token: newToken } = sessionEngine.createSession({
        accountKey,
        portalType: session.portalType,
        user: session.user,
        vendorId: session.vendorId,
        auditFromAdmin: session.auditFromAdmin,
        rememberMe: session.rememberMe,
        req
      });
      setSessionCookie(req, res, newToken, session.rememberMe);

      sessionEngine.recordAuditLog({
        action: 'password_changed',
        outcome: 'success',
        accountKey,
        employeeNo: session.user.employeeNo,
        userName: session.user.name,
        portalType: session.portalType,
        ip: getClientIp(req),
        deviceSummary: summarizeUserAgent(req.headers['user-agent']),
        detail: `用户自助更新登录密码，并自动下线其他终端会话 ${revokedOthers} 个`
      });

      return res.json({
        success: true,
        token: newToken,
        sessionId: rotated.sid,
        passwordUpdatedAt: nowIso,
        revokedOtherSessions: revokedOthers,
        message: '登录密码已更新，下次登录请使用新密码'
      });
    } catch (err: any) {
      console.error('[Auth Change Password Error]', err);
      return res.status(500).json({ success: false, error: err?.message || '修改密码失败' });
    }
  });

  // POST /api/auth/verify-lock — 医院工作站锁屏解除（校验当前已登录会话对应的真实密码）
  app.post('/api/auth/verify-lock', (req, res) => {
    try {
      const verified = sessionEngine.verifySessionFromRequest(req);
      if (!verified) {
        return res.status(401).json({ success: false, error: '当前会话已失效，请重新登录' });
      }
      const password = String(req.body?.password || '');
      if (!password) {
        return res.status(400).json({ success: false, error: '请输入当前账号登录密码以解锁' });
      }

      const { session } = verified;
      const store = loadCredentials();
      const record = ensureCredentialRecord(store, session.accountKey);

      if (record.lockedUntil && record.lockedUntil > Date.now()) {
        const remainMin = Math.ceil((record.lockedUntil - Date.now()) / 60000);
        return res.status(429).json({
          success: false,
          code: 'ACCOUNT_LOCKED',
          error: `密码连续错误次数过多，账号已临时锁定，请约 ${remainMin} 分钟后重试`
        });
      }

      if (!checkPasswordForRecord(record, password)) {
        record.failedAttempts = (record.failedAttempts || 0) + 1;
        const lockedNow = record.failedAttempts >= MAX_FAILED_ATTEMPTS;
        if (lockedNow) {
          record.lockedUntil = Date.now() + LOCK_DURATION_MS;
          sessionEngine.revokeSessionById(session.sid);
          clearSessionCookie(req, res);
        }
        saveCredentials(store);
        sessionEngine.recordAuditLog({
          action: lockedNow ? 'account_locked' : 'login_failed',
          outcome: 'failure',
          accountKey: session.accountKey,
          employeeNo: session.user.employeeNo,
          userName: session.user.name,
          portalType: session.portalType,
          ip: getClientIp(req),
          deviceSummary: summarizeUserAgent(req.headers['user-agent']),
          detail: lockedNow
            ? '工作站锁屏连续 5 次输错密码，已锁定账号并强制退出'
            : `工作站锁屏解锁失败（第 ${record.failedAttempts} 次）`
        });
        const remain = Math.max(0, MAX_FAILED_ATTEMPTS - record.failedAttempts);
        return res.status(lockedNow ? 429 : 401).json({
          success: false,
          locked: lockedNow,
          error: lockedNow
            ? '连续 5 次密码错误，账号已锁定 5 分钟并强制退出'
            : `密码错误，无法解锁工作台（还可尝试 ${remain} 次）`
        });
      }

      record.failedAttempts = 0;
      record.lockedUntil = undefined;
      saveCredentials(store);

      sessionEngine.recordAuditLog({
        action: 'screen_unlocked',
        outcome: 'success',
        accountKey: session.accountKey,
        employeeNo: session.user.employeeNo,
        userName: session.user.name,
        portalType: session.portalType,
        ip: getClientIp(req),
        deviceSummary: summarizeUserAgent(req.headers['user-agent']),
        detail: '工作站锁屏身份核验通过，恢复操作'
      });

      return res.json({ success: true, message: '工作台已解锁' });
    } catch (err: any) {
      console.error('[Auth Verify Lock Error]', err);
      return res.status(500).json({ success: false, error: err?.message || '锁屏校验服务异常' });
    }
  });

  // GET /api/auth/session-info — 获取当前登录账号的安全审计摘要
  app.get('/api/auth/session-info', (req, res) => {
    const verified = sessionEngine.verifySessionFromRequest(req);
    if (!verified) {
      return res.status(401).json({ success: false, error: '未登录' });
    }
    const { session } = verified;
    const store = loadCredentials();
    const record = store.records[session.accountKey];
    return res.json({
      success: true,
      data: {
        employeeNo: session.user.employeeNo,
        isAdmin: session.user.isAdmin,
        auditFromAdmin: Boolean(session.auditFromAdmin),
        isDefaultPassword: record ? record.isDefaultPassword : true,
        lastLoginAt: record?.lastLoginAt || session.createdAt,
        passwordUpdatedAt: record?.passwordUpdatedAt || null,
        loginCount: record?.loginCount || 1,
        activeSessionCount: sessionEngine.countActiveSessions(session.accountKey)
      }
    });
  });

  // GET /api/auth/my-audit-logs — 当前用户本人最近 25 条登录与安全记录
  app.get('/api/auth/my-audit-logs', (req, res) => {
    const verified = sessionEngine.verifySessionFromRequest(req);
    if (!verified) {
      return res.status(401).json({ success: false, error: '未登录' });
    }
    const logs = sessionEngine.getAuditLogs({
      accountKey: verified.session.accountKey,
      limit: 25
    });
    return res.json({
      success: true,
      data: logs,
      activeSessionCount: sessionEngine.countActiveSessions(verified.session.accountKey)
    });
  });

  // ==================== 管理员专属账号安全管控接口 ====================
  const requireVerifiedAdmin = (
    req: express.Request,
    res: express.Response
  ) => {
    const verified = sessionEngine.verifySessionFromRequest(req);
    if (!verified) {
      res.status(401).json({ success: false, error: '请先登录系统' });
      return null;
    }
    if (!verified.session.user.isAdmin) {
      res.status(403).json({ success: false, error: '权限不足：仅系统管理员可访问账号安全管控' });
      return null;
    }
    return verified;
  };

  // GET /api/auth/admin/accounts-security — 全院账号锁定状态、初始密码风险与全局审计日志
  app.get('/api/auth/admin/accounts-security', (req, res) => {
    const verified = requireVerifiedAdmin(req, res);
    if (!verified) return;

    const store = loadCredentials();
    const activeByAccount = sessionEngine.getActiveSessionsByAccount();
    const staffList = getStaff();
    const now = Date.now();

    const staffByEmpNo = new Map(staffList.map((s) => [s.employeeNo, s]));
    const partnersList = getPartners();
    const partnerById = new Map(partnersList.map((p) => [p.id, p]));
    const vendorById = new Map(VENDOR_ACCOUNTS.map((v) => [v.vendorId, v]));

    // Build account security view covering all recorded credentials + key staff + authorized partners
    const accountKeys = new Set<string>(['staff:ADMIN-001', ...Object.keys(store.records)]);
    for (const s of staffList.slice(0, 40)) {
      if (s.employeeNo) accountKeys.add(`staff:${s.employeeNo}`);
    }
    for (const p of partnersList) {
      if (p.portalAuthorized) {
        accountKeys.add(`vendor:${p.id}`);
      }
    }

    const accounts = Array.from(accountKeys).map((accountKey) => {
      const rec = store.records[accountKey];
      const isVendor = accountKey.startsWith('vendor:');
      const rawKey = accountKey.replace(/^(staff|vendor):/, '');
      let name = rawKey;
      let dept = '全院';
      let role = '职工';
      let displayCode = rawKey;

      if (accountKey === 'staff:ADMIN-001') {
        name = '系统总管';
        dept = '医院信息中心 / 医疗设备科';
        role = '系统管理员';
        displayCode = 'ADMIN-001';
      } else if (isVendor) {
        const p = partnerById.get(rawKey);
        if (p) {
          name = p.name;
          dept = p.contactPerson || '单位联系人';
          role = p.portalAuthorized ? `${mapPartnerTypeToCategory(p)} · 已授权` : `${mapPartnerTypeToCategory(p)} · 未授权`;
          displayCode = p.name;
        } else {
          const v = vendorById.get(rawKey);
          if (v) {
            name = v.vendorName;
            dept = v.contactPerson;
            role = v.category;
            displayCode = v.vendorName;
          }
        }
      } else {
        const s = staffByEmpNo.get(rawKey);
        if (s) {
          name = s.name;
          dept = s.departmentName;
          role = s.role;
          displayCode = s.employeeNo;
        }
      }

      const isLocked = Boolean(rec?.lockedUntil && rec.lockedUntil > now);
      return {
        accountKey,
        portalType: isVendor ? 'vendor' : 'staff',
        displayCode,
        name,
        departmentName: dept,
        role,
        isDefaultPassword: rec ? rec.isDefaultPassword : true,
        isLocked,
        lockedUntil: isLocked ? rec?.lockedUntil : null,
        failedAttempts: rec?.failedAttempts || 0,
        loginCount: rec?.loginCount || 0,
        lastLoginAt: rec?.lastLoginAt || null,
        passwordUpdatedAt: rec?.passwordUpdatedAt || null,
        activeSessions: activeByAccount[accountKey] || 0
      };
    });

    // Sort: locked first, then active sessions, then recent logins
    accounts.sort((a, b) => {
      if (a.isLocked !== b.isLocked) return a.isLocked ? -1 : 1;
      if (a.activeSessions !== b.activeSessions) return b.activeSessions - a.activeSessions;
      return (b.lastLoginAt || '').localeCompare(a.lastLoginAt || '');
    });

    return res.json({
      success: true,
      summary: {
        lockedCount: accounts.filter((a) => a.isLocked).length,
        totalActiveSessions: sessionEngine.countActiveSessions(),
        customPasswordCount: Object.values(store.records).filter((r) => !r.isDefaultPassword).length
      },
      accounts,
      auditLogs: sessionEngine.getAuditLogs({ limit: 50 })
    });
  });

  // POST /api/auth/admin/unlock-account — 管理员手动解除账号锁定
  app.post('/api/auth/admin/unlock-account', (req, res) => {
    const verified = requireVerifiedAdmin(req, res);
    if (!verified) return;

    const accountKey = String(req.body?.accountKey || '').trim();
    if (!accountKey || (!accountKey.startsWith('staff:') && !accountKey.startsWith('vendor:'))) {
      return res.status(400).json({ success: false, error: '无效的账号标识' });
    }

    const store = loadCredentials();
    const record = ensureCredentialRecord(store, accountKey);
    record.failedAttempts = 0;
    record.lockedUntil = undefined;
    saveCredentials(store);

    sessionEngine.recordAuditLog({
      action: 'admin_unlock_account',
      outcome: 'success',
      accountKey,
      actorEmpNo: verified.session.user.employeeNo,
      actorName: verified.session.user.name,
      portalType: accountKey.startsWith('vendor:') ? 'vendor' : 'staff',
      ip: getClientIp(req),
      deviceSummary: summarizeUserAgent(req.headers['user-agent']),
      detail: `管理员手动解除账号 ${accountKey} 锁定状态`
    });

    return res.json({ success: true, message: '账号锁定已解除' });
  });

  // POST /api/auth/admin/reset-password — 管理员重置指定账号密码并强制其重新登录
  app.post('/api/auth/admin/reset-password', (req, res) => {
    const verified = requireVerifiedAdmin(req, res);
    if (!verified) return;

    const accountKey = String(req.body?.accountKey || '').trim();
    const customTemporaryPassword = String(req.body?.temporaryPassword || '').trim();

    if (!accountKey || (!accountKey.startsWith('staff:') && !accountKey.startsWith('vendor:'))) {
      return res.status(400).json({ success: false, error: '无效的账号标识' });
    }
    if (customTemporaryPassword && (customTemporaryPassword.length < 6 || customTemporaryPassword.length > 64)) {
      return res.status(400).json({ success: false, error: '临时密码长度须为 6 至 64 位' });
    }

    const store = loadCredentials();
    const record = ensureCredentialRecord(store, accountKey);
    const nextSalt = crypto.randomBytes(16).toString('hex');
    const targetPassword = customTemporaryPassword || DEFAULT_INITIAL_PASSWORDS[0];

    record.passwordSalt = nextSalt;
    record.passwordHash = hashPassword(targetPassword, nextSalt);
    record.isDefaultPassword = true;
    record.passwordUpdatedAt = new Date().toISOString();
    record.failedAttempts = 0;
    record.lockedUntil = undefined;
    saveCredentials(store);

    const revoked = sessionEngine.revokeSessionsForAccount(
      accountKey,
      accountKey === verified.session.accountKey ? verified.session.sid : undefined
    );

    sessionEngine.recordAuditLog({
      action: 'admin_reset_password',
      outcome: 'success',
      accountKey,
      actorEmpNo: verified.session.user.employeeNo,
      actorName: verified.session.user.name,
      portalType: accountKey.startsWith('vendor:') ? 'vendor' : 'staff',
      ip: getClientIp(req),
      deviceSummary: summarizeUserAgent(req.headers['user-agent']),
      detail: customTemporaryPassword
        ? `管理员为 ${accountKey} 设定了新临时密码并吊销活跃会话 ${revoked} 个`
        : `管理员将 ${accountKey} 重置为初始密码并吊销活跃会话 ${revoked} 个`
    });

    return res.json({
      success: true,
      revokedSessions: revoked,
      message: customTemporaryPassword
        ? '已设置新临时密码并强制原会话下线'
        : '已重置为默认初始密码并强制原会话下线'
    });
  });

  // PATCH /api/partners/:id/portal-access — 手动授予/撤销往来单位的外协服务商平台登录权限（强审计+即时吊销会话）
  app.patch('/api/partners/:id/portal-access', (req, res) => {
    try {
      const verified = sessionEngine.verifySessionFromRequest(req);
      if (!verified || verified.session.portalType !== 'staff') {
        return res.status(401).json({ success: false, error: '请先使用院内账号登录系统' });
      }
      if (!canManageMasterDataByPolicy(verified.session.user)) {
        return res.status(403).json({
          success: false,
          error: '权限不足：仅系统管理员或医学装备科主管可管理外协服务商登录授权'
        });
      }

      const partnerId = String(req.params.id || '').trim();
      if (!partnerId) {
        return res.status(400).json({ success: false, error: '缺少往来单位标识' });
      }
      if (typeof req.body?.portalAuthorized !== 'boolean') {
        return res.status(400).json({ success: false, error: '请明确指定授权状态（开启或撤销）' });
      }

      const portalAuthorized: boolean = req.body.portalAuthorized;
      const note = typeof req.body?.note === 'string' ? req.body.note.trim().slice(0, 240) : undefined;
      const initialPassword =
        typeof req.body?.initialPassword === 'string' ? req.body.initialPassword.trim() : '';

      if (initialPassword && (initialPassword.length < 6 || initialPassword.length > 64)) {
        return res.status(400).json({ success: false, error: '初始登录密码长度须为 6 至 64 位字符' });
      }

      const updated = updatePartnerPortalAccess({
        partnerId,
        portalAuthorized,
        operatorName: verified.session.user.name,
        note
      });

      if (!updated) {
        return res.status(404).json({ success: false, error: '未找到指定往来单位档案' });
      }

      const accountKey = `vendor:${updated.id}`;
      const ip = getClientIp(req);
      const deviceSummary = summarizeUserAgent(req.headers['user-agent']);

      if (portalAuthorized) {
        const store = loadCredentials();
        const record = ensureCredentialRecord(store, accountKey);
        if (initialPassword) {
          const nextSalt = crypto.randomBytes(16).toString('hex');
          record.passwordSalt = nextSalt;
          record.passwordHash = hashPassword(initialPassword, nextSalt);
          record.isDefaultPassword = true;
          record.passwordUpdatedAt = new Date().toISOString();
          record.failedAttempts = 0;
          record.lockedUntil = undefined;
        }
        saveCredentials(store);

        // 若同时重置了初始密码，则顺带让该服务商旧会话失效以便使用新密码重新登录
        const revokedForPwd = initialPassword
          ? sessionEngine.revokeSessionsForAccount(accountKey)
          : 0;

        sessionEngine.recordAuditLog({
          action: 'partner_portal_authorized',
          outcome: 'success',
          accountKey,
          employeeNo: updated.name,
          userName: updated.name,
          actorEmpNo: verified.session.user.employeeNo,
          actorName: verified.session.user.name,
          portalType: 'vendor',
          ip,
          deviceSummary,
          detail: initialPassword
            ? `手动授权「${updated.name}」登录外协服务商平台，并设定专用初始密码${note ? `（备注：${note}）` : ''}`
            : `手动授权「${updated.name}」登录外协服务商平台${note ? `（备注：${note}）` : ''}`
        });

        return res.json({
          success: true,
          data: updated,
          revokedSessions: revokedForPwd,
          message: initialPassword
            ? `已授权「${updated.name}」登录外协平台，并已启用新初始密码`
            : `已授权「${updated.name}」使用公司正式全称登录外协平台`
        });
      }

      const revokedSessions = sessionEngine.revokeSessionsForAccount(accountKey);
      sessionEngine.recordAuditLog({
        action: 'partner_portal_revoked',
        outcome: 'success',
        accountKey,
        employeeNo: updated.name,
        userName: updated.name,
        actorEmpNo: verified.session.user.employeeNo,
        actorName: verified.session.user.name,
        portalType: 'vendor',
        ip,
        deviceSummary,
        detail: `手动撤销「${updated.name}」外协服务商平台登录授权，并立即吊销在线会话 ${revokedSessions} 个${note ? `（原因：${note}）` : ''}`
      });

      return res.json({
        success: true,
        data: updated,
        revokedSessions,
        message:
          revokedSessions > 0
            ? `已撤销「${updated.name}」的平台登录授权，并已强制下线 ${revokedSessions} 个在线会话`
            : `已撤销「${updated.name}」的外协服务商平台登录授权`
      });
    } catch (err: any) {
      console.error('[Partner Portal Access Error]', err);
      return res.status(500).json({ success: false, error: err?.message || '更新外协平台登录授权失败' });
    }
  });
}
