import express from 'express';
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import dns from 'dns';
import net from 'net';
import type { MedicalEquipment } from '../src/types';
import type {
  ProcurementContractRecord,
  ProcurementInvoiceRecord
} from '../src/types/contractInvoiceTypes';
import type {
  AssetAccountingDecision,
  AssetFundingSource,
  AssetValuationBasis,
  FixedAssetErpIntegrationConfig,
  FixedAssetInboundStatus,
  FixedAssetInboundVoucher,
  FixedAssetPushLog
} from '../src/types/fixedAssetInboundTypes';
import {
  ASSET_DECISION_LABELS,
  evaluateFixedAssetCapitalization
} from '../src/utils/fixedAssetCapitalizationEngine';
import {
  canApproveFinanceOrAuditByPolicy,
  canManageMasterDataByPolicy,
  resolveRoleArchetype,
  type UserIdentityLike
} from '../src/utils/rbacPolicy';

import type { BusinessAuditEngine } from './businessAuditEngine';

export interface FixedAssetInboundRoutesDeps {
  dataDir: string;
  requireRbac: (
    checkFn: (user: UserIdentityLike | null) => boolean,
    actionLabel: string
  ) => express.RequestHandler;
  extractRequestUser: (req: express.Request) => UserIdentityLike | null;
  getEquipment: () => MedicalEquipment[];
  setEquipment: (next: MedicalEquipment[]) => void;
  audit?: BusinessAuditEngine;
}

interface FixedAssetInboundStorePayload {
  vouchers: FixedAssetInboundVoucher[];
  config: FixedAssetErpIntegrationConfig;
  pushLogs: FixedAssetPushLog[];
  updatedAt: string;
}

const VALID_DECISIONS: AssetAccountingDecision[] = [
  'fixed_asset',
  'low_value_durable',
  'consumable_expense',
  'external_memo_asset',
  'original_value_upgrade'
];

const VALID_VALUATION_BASIS: AssetValuationBasis[] = [
  'medical_specialized',
  'general_equipment',
  'bulk_durable',
  'upgrade_module'
];

const VALID_FUNDING_SOURCES: AssetFundingSource[] = [
  '财政拨款',
  '医院自筹',
  '科教专项',
  '接受捐赠',
  '调拨划转'
];

const VALID_INBOUND_STATUSES: FixedAssetInboundStatus[] = [
  'pending_commissioning',
  'ready_for_erp',
  'pushed',
  'accounted',
  'rejected',
  'not_applicable'
];

function atomicWriteJson(filePath: string, data: unknown): void {
  const dir = path.dirname(filePath);
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  const tmpPath = `${filePath}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(data, null, 2), 'utf8');
  fs.renameSync(tmpPath, filePath);
}

function readJsonSafe<T>(filePath: string, fallback: T): T {
  try {
    if (fs.existsSync(filePath)) {
      const raw = fs.readFileSync(filePath, 'utf8');
      const parsed = JSON.parse(raw);
      if (parsed !== null && parsed !== undefined) return parsed as T;
    }
  } catch (err) {
    console.error(`[FixedAssetInbound] Failed reading ${path.basename(filePath)}:`, err);
  }
  return fallback;
}

function isPrivateOrReservedIp(ip: string): boolean {
  const clean = ip.replace(/^::ffff:/i, '');
  if (net.isIPv4(clean)) {
    const parts = clean.split('.').map(Number);
    if (parts.length !== 4 || parts.some(n => Number.isNaN(n))) return true;
    const [a, b] = parts;
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
    if (a >= 224) return true;
    return false;
  }
  if (net.isIPv6(clean)) {
    const lower = clean.toLowerCase();
    if (lower === '::1' || lower === '::') return true;
    if (lower.startsWith('fc') || lower.startsWith('fd') || lower.startsWith('fe80')) return true;
    return false;
  }
  return true;
}

async function validateSafeExternalWebhookUrl(rawUrl: string): Promise<{ ok: boolean; url?: URL; error?: string }> {
  const trimmed = String(rawUrl || '').trim();
  if (!trimmed) {
    return { ok: false, error: '尚未配置外部财务/国资接收 Webhook 地址' };
  }
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { ok: false, error: 'Webhook URL 格式非法' };
  }
  if (parsed.protocol !== 'https:') {
    return { ok: false, error: '安全策略要求外部财务对接地址必须使用 HTTPS 协议' };
  }
  if (parsed.username || parsed.password) {
    return { ok: false, error: 'Webhook URL 不允许内嵌账号密码' };
  }
  const host = parsed.hostname.toLowerCase();
  if (
    !host ||
    host === 'localhost' ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    host.endsWith('.localhost')
  ) {
    return { ok: false, error: '安全策略禁止向本机或内网域名推送外部 Webhook' };
  }
  if (net.isIP(host)) {
    if (isPrivateOrReservedIp(host)) {
      return { ok: false, error: '安全策略禁止向私网、回环或保留 IP 地址推送' };
    }
    return { ok: true, url: parsed };
  }
  try {
    const records = await dns.promises.lookup(host, { all: true });
    if (!records || records.length === 0) {
      return { ok: false, error: '目标域名 DNS 解析失败' };
    }
    for (const rec of records) {
      if (isPrivateOrReservedIp(rec.address)) {
        return { ok: false, error: '目标域名解析到内网或保留地址，已拒绝出站推送' };
      }
    }
  } catch {
    return { ok: false, error: '目标域名 DNS 校验失败，请检查网络与域名拼写' };
  }
  return { ok: true, url: parsed };
}

function timingSafeTokenMatch(provided: string, expected: string): boolean {
  const h1 = crypto.createHash('sha256').update(provided).digest();
  const h2 = crypto.createHash('sha256').update(expected).digest();
  return crypto.timingSafeEqual(h1, h2);
}

function canReadFixedAssetInbound(user: UserIdentityLike | null): boolean {
  if (!user) return false;
  const arch = resolveRoleArchetype(user);
  return (
    arch === 'admin' ||
    arch === 'financial' ||
    arch === 'executive' ||
    arch === 'engineering_supervisor'
  );
}

function canManageFixedAssetInbound(user: UserIdentityLike | null): boolean {
  return canApproveFinanceOrAuditByPolicy(user) || canManageMasterDataByPolicy(user);
}

function canConfigureErpIntegration(user: UserIdentityLike | null): boolean {
  if (!user) return false;
  const arch = resolveRoleArchetype(user);
  return arch === 'admin' || arch === 'financial';
}

function buildSeedStore(equipment: MedicalEquipment[]): FixedAssetInboundStorePayload {
  const now = new Date().toISOString().slice(0, 16).replace('T', ' ');
  const eq1 = equipment.find(e => (e.purchasePrice || 0) >= 100000) || equipment[0];
  const eq2 = equipment.find(e => e.id !== eq1?.id && (e.purchasePrice || 0) >= 5000) || equipment[1] || eq1;

  const vouchers: FixedAssetInboundVoucher[] = [];
  if (eq1) {
    const eval1 = evaluateFixedAssetCapitalization({
      equipmentName: eq1.name,
      category: eq1.category,
      unitPrice: eq1.purchasePrice || 280000,
      quantity: 1,
      expectedLifespanYears: Number(eq1.productValidity) || 8,
      assetOwnership: eq1.assetOwnership || '医院自有'
    });
    vouchers.push({
      id: 'FA-IN-2026-0001',
      voucherNo: 'GZRKD-2026-0001',
      equipmentId: eq1.id,
      equipmentName: eq1.name,
      model: eq1.model || '-',
      sn: eq1.sn || '-',
      assetNo: eq1.assetNo || eq1.id,
      registrationNo: eq1.registrationNo || '',
      manufacturer: eq1.manufacturer || '-',
      supplier: eq1.supplier || eq1.manufacturer || '-',
      department: eq1.department || '医学影像科',
      usageLocation: eq1.usageLocation || eq1.department || '-',
      assetOwnership: eq1.assetOwnership || '医院自有',
      valuationBasis: 'medical_specialized',
      decision: eval1.decision,
      decisionLabel: eval1.decisionLabel,
      shouldCreateFixedAssetCard: eval1.shouldCreateFixedAssetCard,
      matchedRules: eval1.matchedRules,
      gbCategoryCode: eval1.gbCategoryCode,
      gbCategoryName: eval1.gbCategoryName,
      fundingSource: '医院自筹',
      quantity: 1,
      unitPrice: eq1.purchasePrice || 280000,
      totalAmount: eq1.purchasePrice || 280000,
      depreciationMethod: eval1.depreciationMethod,
      depreciationYears: eval1.defaultDepreciationYears,
      residualRate: 0,
      purchaseDate: eq1.purchaseDate || '2026-09-01',
      enableDate: eq1.enableDate || '2026-09-15',
      warrantyUntil: eq1.warrantyUntil || '2028-09-15',
      acceptanceNo: `YS-2026-${eq1.id.slice(-4)}`,
      acceptanceDate: eq1.enableDate || '2026-09-15',
      commissioningStatus: 'commissioned',
      contractNo: eq1.contractNo || 'HT-2026-001',
      invoices: [
        {
          invoiceNumber: '26370000001029384712',
          invoiceDate: '2026-09-12',
          totalAmount: eq1.purchasePrice || 280000
        }
      ],
      invoiceTotalAmount: eq1.purchasePrice || 280000,
      inboundStatus: 'accounted',
      erpSystemName: '医院财务与国有资产管理系统',
      financeAssetCardNo: `GZKP-2026-${eq1.id.slice(-5)}`,
      accountingVoucherNo: '记-202609-0148',
      accountedAt: '2026-09-20',
      pushAttempts: 1,
      lastPushAt: '2026-09-18 14:22',
      lastPushStatus: 'success',
      lastPushMessage: '财务系统已接收并完成正式资产建卡',
      createdBy: '杨世杰',
      createdAt: '2026-09-15 16:00',
      updatedAt: now
    });
  }

  if (eq2 && eq2.id !== eq1?.id) {
    const eval2 = evaluateFixedAssetCapitalization({
      equipmentName: eq2.name,
      category: eq2.category,
      unitPrice: eq2.purchasePrice || 48000,
      quantity: 1,
      expectedLifespanYears: Number(eq2.productValidity) || 6,
      assetOwnership: eq2.assetOwnership || '医院自有'
    });
    vouchers.push({
      id: 'FA-IN-2026-0002',
      voucherNo: 'GZRKD-2026-0002',
      equipmentId: eq2.id,
      equipmentName: eq2.name,
      model: eq2.model || '-',
      sn: eq2.sn || '-',
      assetNo: eq2.assetNo || eq2.id,
      registrationNo: eq2.registrationNo || '',
      manufacturer: eq2.manufacturer || '-',
      supplier: eq2.supplier || eq2.manufacturer || '-',
      department: eq2.department || '重症医学科',
      usageLocation: eq2.usageLocation || eq2.department || '-',
      assetOwnership: eq2.assetOwnership || '医院自有',
      valuationBasis: 'medical_specialized',
      decision: eval2.decision,
      decisionLabel: eval2.decisionLabel,
      shouldCreateFixedAssetCard: eval2.shouldCreateFixedAssetCard,
      matchedRules: eval2.matchedRules,
      gbCategoryCode: eval2.gbCategoryCode,
      gbCategoryName: eval2.gbCategoryName,
      fundingSource: '财政拨款',
      quantity: 1,
      unitPrice: eq2.purchasePrice || 48000,
      totalAmount: eq2.purchasePrice || 48000,
      depreciationMethod: eval2.depreciationMethod,
      depreciationYears: eval2.defaultDepreciationYears,
      residualRate: 0,
      purchaseDate: eq2.purchaseDate || '2026-11-10',
      enableDate: eq2.enableDate || '2026-11-28',
      warrantyUntil: eq2.warrantyUntil || '2028-11-28',
      acceptanceNo: `YS-2026-${eq2.id.slice(-4)}`,
      acceptanceDate: '2026-11-28',
      commissioningStatus: 'commissioned',
      contractNo: eq2.contractNo || 'HT-2026-019',
      invoices: [
        {
          invoiceNumber: '26370000008819203411',
          invoiceDate: '2026-11-25',
          totalAmount: eq2.purchasePrice || 48000
        }
      ],
      invoiceTotalAmount: eq2.purchasePrice || 48000,
      inboundStatus: 'ready_for_erp',
      pushAttempts: 0,
      createdBy: '崔伟',
      createdAt: '2026-11-28 11:20',
      updatedAt: now
    });
  }

  return {
    vouchers,
    config: {
      enabled: true,
      erpSystemName: '医院财务ERP与国有资产管理系统',
      webhookUrl: '',
      autoPushOnCommissioned: false,
      hospitalOrgCode: '12371121494695031X',
      hospitalOrgName: '五莲县人民医院',
      updatedAt: now,
      updatedBy: '系统初始化'
    },
    pushLogs: [],
    updatedAt: now
  };
}

export function registerFixedAssetInboundRoutes(
  app: express.Express,
  deps: FixedAssetInboundRoutesDeps
) {
  const { dataDir, requireRbac, extractRequestUser, getEquipment, setEquipment, audit } = deps;
  const STORE_FILE = path.join(dataDir, 'fixed_asset_inbound_store.json');
  const CONTRACTS_FILE = path.join(dataDir, 'procurement_contracts_store.json');
  const INVOICES_FILE = path.join(dataDir, 'procurement_invoices_store.json');

  let store: FixedAssetInboundStorePayload = (() => {
    const loaded = readJsonSafe<FixedAssetInboundStorePayload | null>(STORE_FILE, null);
    if (loaded && Array.isArray(loaded.vouchers) && loaded.config) {
      return loaded;
    }
    const seed = buildSeedStore(getEquipment());
    atomicWriteJson(STORE_FILE, seed);
    return seed;
  })();

  function saveStore() {
    store.updatedAt = new Date().toISOString().slice(0, 16).replace('T', ' ');
    atomicWriteJson(STORE_FILE, store);
  }

  function readContractsLive(): ProcurementContractRecord[] {
    return readJsonSafe<ProcurementContractRecord[]>(CONTRACTS_FILE, []);
  }

  function readInvoicesLive(): ProcurementInvoiceRecord[] {
    return readJsonSafe<ProcurementInvoiceRecord[]>(INVOICES_FILE, []);
  }

  function buildStandardErpPayload(voucher: FixedAssetInboundVoucher) {
    return {
      schemaVersion: '1.0',
      hospitalOrgCode: store.config.hospitalOrgCode,
      hospitalOrgName: store.config.hospitalOrgName,
      voucherId: voucher.id,
      voucherNo: voucher.voucherNo,
      accountingDecision: voucher.decision,
      shouldCreateFixedAssetCard: voucher.shouldCreateFixedAssetCard,
      assetInfo: {
        equipmentId: voucher.equipmentId,
        tempAssetNo: voucher.assetNo,
        name: voucher.equipmentName,
        model: voucher.model,
        serialNumber: voucher.sn,
        registrationNo: voucher.registrationNo || '',
        gbCategoryCode: voucher.gbCategoryCode,
        gbCategoryName: voucher.gbCategoryName,
        manufacturer: voucher.manufacturer,
        supplier: voucher.supplier,
        department: voucher.department,
        usageLocation: voucher.usageLocation,
        assetOwnership: voucher.assetOwnership
      },
      financialInfo: {
        fundingSource: voucher.fundingSource,
        quantity: voucher.quantity,
        unitPrice: voucher.unitPrice,
        totalAmount: voucher.totalAmount,
        depreciationMethod: voucher.depreciationMethod,
        depreciationYears: voucher.depreciationYears,
        residualRate: voucher.residualRate,
        purchaseDate: voucher.purchaseDate,
        enableDate: voucher.enableDate || voucher.acceptanceDate || '',
        warrantyUntil: voucher.warrantyUntil || ''
      },
      sourceDocuments: {
        contractId: voucher.contractId || '',
        contractNo: voucher.contractNo || '',
        acceptanceNo: voucher.acceptanceNo || '',
        acceptanceDate: voucher.acceptanceDate || '',
        commissioningStatus: voucher.commissioningStatus || '',
        invoices: voucher.invoices,
        invoiceTotalAmount: voucher.invoiceTotalAmount
      },
      inboundStatus: voucher.inboundStatus,
      callbackEndpoint: '/api/external/fixed-assets/inbound-callback',
      generatedAt: new Date().toISOString()
    };
  }

  function upsertVoucherForEquipment(
    eq: MedicalEquipment,
    options?: {
      contract?: ProcurementContractRecord;
      operatorName?: string;
      valuationBasis?: AssetValuationBasis;
      fundingSource?: AssetFundingSource;
      isBulkPurchase?: boolean;
      isUpgradeToExisting?: boolean;
      quantity?: number;
      acceptanceNo?: string;
      acceptanceDate?: string;
      commissioned?: boolean;
    }
  ): FixedAssetInboundVoucher {
    const now = new Date().toISOString().slice(0, 16).replace('T', ' ');
    const today = new Date().toISOString().slice(0, 10);
    const contracts = readContractsLive();
    const invoices = readInvoicesLive();

    const matchedContract =
      options?.contract ||
      (eq.contractNo ? contracts.find(c => c.contractNo === eq.contractNo) : undefined);
    const linkedInvoices = matchedContract
      ? invoices
          .filter(inv => inv.contractId === matchedContract.id)
          .map(inv => ({
            invoiceId: inv.id,
            invoiceNumber: inv.invoiceNumber,
            invoiceDate: inv.invoiceDate,
            totalAmount: Number(inv.totalAmount || 0),
            taxAmount: inv.taxAmount
          }))
      : [];
    const invoiceTotalAmount = linkedInvoices.reduce((s, inv) => s + inv.totalAmount, 0);

    const evalRes = evaluateFixedAssetCapitalization({
      equipmentName: eq.name,
      category: eq.category,
      unitPrice: Number(eq.purchasePrice) || 0,
      quantity: options?.quantity || 1,
      expectedLifespanYears: Number(eq.productValidity) || 6,
      assetOwnership: eq.assetOwnership || '医院自有',
      valuationBasis: options?.valuationBasis,
      isBulkPurchase: options?.isBulkPurchase,
      isUpgradeToExisting: options?.isUpgradeToExisting
    });

    const isCommissioned =
      Boolean(options?.commissioned) ||
      eq.commissioningStatus === 'commissioned' ||
      (!eq.commissioningStatus && eq.status === '正常运行');

    const computedStatus: FixedAssetInboundStatus = !evalRes.shouldCreateFixedAssetCard
      ? 'not_applicable'
      : isCommissioned
      ? 'ready_for_erp'
      : 'pending_commissioning';

    const existingIdx = store.vouchers.findIndex(v => v.equipmentId === eq.id);
    if (existingIdx >= 0) {
      const prev = store.vouchers[existingIdx];
      const nextStatus: FixedAssetInboundStatus =
        prev.inboundStatus === 'accounted'
          ? 'accounted'
          : !prev.shouldCreateFixedAssetCard
          ? 'not_applicable'
          : isCommissioned && prev.inboundStatus === 'pending_commissioning'
          ? 'ready_for_erp'
          : prev.inboundStatus;

      const updated: FixedAssetInboundVoucher = {
        ...prev,
        assetNo: eq.assetNo || prev.assetNo,
        enableDate: eq.enableDate || prev.enableDate,
        acceptanceNo: options?.acceptanceNo || eq.acceptanceDossier?.acceptanceNo || prev.acceptanceNo,
        acceptanceDate: options?.acceptanceDate || eq.acceptanceDossier?.acceptanceDate || prev.acceptanceDate,
        commissioningStatus: eq.commissioningStatus || prev.commissioningStatus,
        invoices: linkedInvoices.length > 0 ? linkedInvoices : prev.invoices,
        invoiceTotalAmount: linkedInvoices.length > 0 ? invoiceTotalAmount : prev.invoiceTotalAmount,
        inboundStatus: nextStatus,
        updatedAt: now
      };
      store.vouchers[existingIdx] = updated;
      saveStore();
      return updated;
    }

    const seq = String(store.vouchers.length + 1).padStart(4, '0');
    const year = new Date().getFullYear();
    const voucherNo = `GZRKD-${year}-${seq}`;
    const voucher: FixedAssetInboundVoucher = {
      id: `FA-IN-${year}-${seq}-${Date.now().toString().slice(-3)}`,
      voucherNo,
      equipmentId: eq.id,
      equipmentName: eq.name,
      model: eq.model || '-',
      sn: eq.sn || '-',
      assetNo: eq.assetNo || eq.id,
      registrationNo: eq.registrationNo || '',
      manufacturer: eq.manufacturer || '-',
      supplier: eq.supplier || matchedContract?.vendorName || eq.manufacturer || '-',
      department: eq.department || '医疗设备科',
      usageLocation: eq.usageLocation || eq.location || eq.department || '-',
      assetOwnership: eq.assetOwnership || '医院自有',
      valuationBasis: options?.valuationBasis || 'medical_specialized',
      decision: evalRes.decision,
      decisionLabel: evalRes.decisionLabel,
      shouldCreateFixedAssetCard: evalRes.shouldCreateFixedAssetCard,
      matchedRules: evalRes.matchedRules,
      gbCategoryCode: evalRes.gbCategoryCode,
      gbCategoryName: evalRes.gbCategoryName,
      fundingSource: options?.fundingSource || '医院自筹',
      quantity: 1,
      unitPrice: Number(eq.purchasePrice) || 0,
      totalAmount: Number(eq.purchasePrice) || 0,
      depreciationMethod: evalRes.depreciationMethod,
      depreciationYears: evalRes.defaultDepreciationYears,
      residualRate: evalRes.residualRate,
      purchaseDate: eq.purchaseDate || today,
      enableDate: isCommissioned ? eq.enableDate || today : undefined,
      warrantyUntil: eq.warrantyUntil,
      acceptanceNo: options?.acceptanceNo || eq.acceptanceDossier?.acceptanceNo,
      acceptanceDate: options?.acceptanceDate || eq.acceptanceDossier?.acceptanceDate,
      commissioningStatus: eq.commissioningStatus || (isCommissioned ? 'commissioned' : 'pending_commissioning'),
      contractId: matchedContract?.id,
      contractNo: matchedContract?.contractNo || eq.contractNo,
      invoices: linkedInvoices,
      invoiceTotalAmount,
      inboundStatus: computedStatus,
      pushAttempts: 0,
      createdBy: options?.operatorName || '医工资产管理',
      createdAt: now,
      updatedAt: now
    };

    store.vouchers = [voucher, ...store.vouchers];
    saveStore();
    return voucher;
  }

  async function executeWebhookPush(
    voucher: FixedAssetInboundVoucher,
    triggerType: 'manual' | 'auto_commissioned',
    operatorName: string
  ): Promise<{ ok: boolean; status?: number; message: string; voucher: FixedAssetInboundVoucher }> {
    const now = new Date().toISOString().slice(0, 16).replace('T', ' ');
    const targetUrl = store.config.webhookUrl;

    const urlCheck = await validateSafeExternalWebhookUrl(targetUrl);
    if (!urlCheck.ok || !urlCheck.url) {
      const errMsg = urlCheck.error || 'Webhook 地址校验失败';
      const log: FixedAssetPushLog = {
        id: `PUSH-${Date.now()}`,
        voucherId: voucher.id,
        voucherNo: voucher.voucherNo,
        equipmentName: voucher.equipmentName,
        targetUrl: targetUrl || '(未配置)',
        triggerType,
        status: 'failed',
        message: errMsg,
        operatorName,
        createdAt: now
      };
      store.pushLogs = [log, ...store.pushLogs].slice(0, 200);
      saveStore();
      return { ok: false, message: errMsg, voucher };
    }

    const payload = buildStandardErpPayload(voucher);
    const bodyString = JSON.stringify(payload);
    const timestamp = String(Math.floor(Date.now() / 1000));
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      'X-MedTech-Timestamp': timestamp,
      'X-MedTech-Voucher-No': voucher.voucherNo
    };
    const secret = process.env.FIXED_ASSET_WEBHOOK_SECRET || '';
    if (secret) {
      const sig = crypto
        .createHmac('sha256', secret)
        .update(`${timestamp}.${bodyString}`)
        .digest('hex');
      headers['X-MedTech-Signature'] = `sha256=${sig}`;
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);
    let httpStatus: number | undefined;
    let ok = false;
    let message = '';

    try {
      const resp = await fetch(urlCheck.url.toString(), {
        method: 'POST',
        headers,
        body: bodyString,
        redirect: 'error',
        signal: controller.signal
      });
      httpStatus = resp.status;
      ok = resp.ok;
      const respText = (await resp.text()).slice(0, 240);
      message = ok
        ? `外部财务系统已接收（HTTP ${resp.status}）`
        : `外部财务系统返回 HTTP ${resp.status}${respText ? `: ${respText}` : ''}`;
    } catch (err: any) {
      message = `推送异常：${err?.name === 'AbortError' ? '连接超时 (8s)' : err?.message || '网络不可达'}`;
    } finally {
      clearTimeout(timer);
    }

    const idx = store.vouchers.findIndex(v => v.id === voucher.id);
    let updatedVoucher = voucher;
    if (idx >= 0) {
      updatedVoucher = {
        ...store.vouchers[idx],
        inboundStatus: ok && store.vouchers[idx].inboundStatus !== 'accounted' ? 'pushed' : store.vouchers[idx].inboundStatus,
        erpSystemName: store.config.erpSystemName,
        pushAttempts: (store.vouchers[idx].pushAttempts || 0) + 1,
        lastPushAt: now,
        lastPushStatus: ok ? 'success' : 'failed',
        lastPushMessage: message,
        updatedAt: now
      };
      store.vouchers[idx] = updatedVoucher;
    }

    const log: FixedAssetPushLog = {
      id: `PUSH-${Date.now()}`,
      voucherId: voucher.id,
      voucherNo: voucher.voucherNo,
      equipmentName: voucher.equipmentName,
      targetUrl: urlCheck.url.origin + urlCheck.url.pathname,
      triggerType,
      status: ok ? 'success' : 'failed',
      httpStatus,
      message,
      operatorName,
      createdAt: now
    };
    store.pushLogs = [log, ...store.pushLogs].slice(0, 200);
    saveStore();

    return { ok, status: httpStatus, message, voucher: updatedVoucher };
  }

  // 外部 ERP / 财务系统鉴权中间件：支持服务端 Bearer API Key 或已登录的院内财务/管理员会话
  const requireExternalErpOrFinanceAuth: express.RequestHandler = (req, res, next) => {
    const authHeader = String(req.headers.authorization || '').trim();
    const configuredKey = String(process.env.FIXED_ASSET_ERP_API_KEY || '').trim();

    if (authHeader.startsWith('Bearer ') && configuredKey) {
      const token = authHeader.slice(7).trim();
      if (token && timingSafeTokenMatch(token, configuredKey)) {
        return next();
      }
      return res.status(401).json({ success: false, error: '外部接口令牌无效' });
    }

    const user = extractRequestUser(req);
    if (user && canManageFixedAssetInbound(user)) {
      return next();
    }

    if (!configuredKey) {
      return res.status(401).json({
        success: false,
        error: '请使用财务/管理员账号登录，或在服务端环境变量配置 FIXED_ASSET_ERP_API_KEY 后凭 Bearer Token 调用'
      });
    }
    return res.status(401).json({ success: false, error: '未提供有效的 Bearer Token 或院内财务授权' });
  };

  // ==================== 1. 实时固定资产入账口径判定 ====================
  app.post(
    '/api/fixed-asset-inbound/evaluate',
    requireRbac(canReadFixedAssetInbound, '测算设备是否纳入固定资产核算'),
    (req, res) => {
      const body = req.body || {};
      const result = evaluateFixedAssetCapitalization({
        equipmentName: String(body.equipmentName || '医疗设备').trim(),
        category: body.category ? String(body.category).trim() : undefined,
        unitPrice: Number(body.unitPrice || 0),
        quantity: Number(body.quantity || 1),
        expectedLifespanYears: Number(body.expectedLifespanYears ?? 6),
        assetOwnership: String(body.assetOwnership || '医院自有').trim(),
        valuationBasis: VALID_VALUATION_BASIS.includes(body.valuationBasis)
          ? body.valuationBasis
          : undefined,
        isBulkPurchase: Boolean(body.isBulkPurchase),
        isUpgradeToExisting: Boolean(body.isUpgradeToExisting)
      });
      res.json({ success: true, data: result });
    }
  );

  // ==================== 2. 固定资产入库单台账 CRUD ====================
  app.get(
    '/api/fixed-asset-inbound/vouchers',
    requireRbac(canReadFixedAssetInbound, '查看固定资产入库单与转固对接队列'),
    (req, res) => {
      const statusFilter = typeof req.query.status === 'string' ? req.query.status.trim() : '';
      const decisionFilter = typeof req.query.decision === 'string' ? req.query.decision.trim() : '';
      const keyword = typeof req.query.keyword === 'string' ? req.query.keyword.trim().toLowerCase() : '';

      const filtered = store.vouchers.filter(v => {
        if (statusFilter && statusFilter !== 'all' && v.inboundStatus !== statusFilter) return false;
        if (decisionFilter && decisionFilter !== 'all' && v.decision !== decisionFilter) return false;
        if (keyword) {
          const hit =
            v.voucherNo.toLowerCase().includes(keyword) ||
            v.equipmentName.toLowerCase().includes(keyword) ||
            v.assetNo.toLowerCase().includes(keyword) ||
            v.department.toLowerCase().includes(keyword) ||
            (v.contractNo || '').toLowerCase().includes(keyword) ||
            (v.financeAssetCardNo || '').toLowerCase().includes(keyword) ||
            (v.accountingVoucherNo || '').toLowerCase().includes(keyword);
          if (!hit) return false;
        }
        return true;
      });

      res.json({ success: true, data: filtered, total: filtered.length });
    }
  );

  app.post(
    '/api/fixed-asset-inbound/vouchers',
    requireRbac(canManageFixedAssetInbound, '生成或刷新设备固定资产入库单'),
    (req, res) => {
      try {
        const user = extractRequestUser(req);
        const body = req.body || {};
        const equipmentId = String(body.equipmentId || '').trim();
        if (!equipmentId) {
          return res.status(400).json({ success: false, error: '请选择需要生成入库单的设备' });
        }
        const eqList = [...getEquipment()];
        const eqIdx = eqList.findIndex(e => e.id === equipmentId);
        if (eqIdx < 0) {
          return res.status(404).json({ success: false, error: '未找到指定设备台账' });
        }
        const eq = eqList[eqIdx];
        const voucher = upsertVoucherForEquipment(eq, {
          operatorName: user?.name || '财务资产管理',
          valuationBasis: VALID_VALUATION_BASIS.includes(body.valuationBasis)
            ? body.valuationBasis
            : undefined,
          fundingSource: VALID_FUNDING_SOURCES.includes(body.fundingSource)
            ? body.fundingSource
            : '医院自筹',
          isBulkPurchase: Boolean(body.isBulkPurchase),
          isUpgradeToExisting: Boolean(body.isUpgradeToExisting)
        });

        eqList[eqIdx] = {
          ...eq,
          fixedAssetInboundVoucherNo: voucher.voucherNo,
          fixedAssetDecision: voucher.decision
        };
        setEquipment(eqList);

        res.json({ success: true, data: voucher, standardPayload: buildStandardErpPayload(voucher) });
      } catch (err: any) {
        res.status(500).json({ success: false, error: err?.message || '生成固定资产入库单失败' });
      }
    }
  );

  app.put(
    '/api/fixed-asset-inbound/vouchers/:id',
    requireRbac(canManageFixedAssetInbound, '财务复核固定资产入库口径与分类编码'),
    (req, res) => {
      try {
        const { id } = req.params;
        const idx = store.vouchers.findIndex(v => v.id === id);
        if (idx < 0) {
          return res.status(404).json({ success: false, error: '未找到指定固定资产入库单' });
        }
        const prev = store.vouchers[idx];
        const body = req.body || {};
        const now = new Date().toISOString().slice(0, 16).replace('T', ' ');

        const nextDecision: AssetAccountingDecision = VALID_DECISIONS.includes(body.decision)
          ? body.decision
          : prev.decision;
        const shouldCreateCard =
          nextDecision === 'fixed_asset' || nextDecision === 'original_value_upgrade';
        const isManualOverride = nextDecision !== prev.decision || Boolean(prev.isManualOverride);

        let nextStatus: FixedAssetInboundStatus = prev.inboundStatus;
        if (!shouldCreateCard) {
          nextStatus = 'not_applicable';
        } else if (prev.inboundStatus === 'not_applicable') {
          nextStatus =
            prev.commissioningStatus === 'commissioned' ? 'ready_for_erp' : 'pending_commissioning';
        } else if (VALID_INBOUND_STATUSES.includes(body.inboundStatus)) {
          nextStatus = body.inboundStatus;
        }

        const updated: FixedAssetInboundVoucher = {
          ...prev,
          decision: nextDecision,
          decisionLabel: ASSET_DECISION_LABELS[nextDecision],
          shouldCreateFixedAssetCard: shouldCreateCard,
          isManualOverride,
          overrideReason:
            body.overrideReason !== undefined ? String(body.overrideReason).trim() : prev.overrideReason,
          gbCategoryCode:
            body.gbCategoryCode !== undefined
              ? String(body.gbCategoryCode).trim() || prev.gbCategoryCode
              : prev.gbCategoryCode,
          gbCategoryName:
            body.gbCategoryName !== undefined
              ? String(body.gbCategoryName).trim() || prev.gbCategoryName
              : prev.gbCategoryName,
          fundingSource: VALID_FUNDING_SOURCES.includes(body.fundingSource)
            ? body.fundingSource
            : prev.fundingSource,
          depreciationYears:
            body.depreciationYears !== undefined && Number(body.depreciationYears) >= 0
              ? Math.min(50, Math.round(Number(body.depreciationYears)))
              : prev.depreciationYears,
          residualRate:
            body.residualRate !== undefined && Number(body.residualRate) >= 0
              ? Math.min(30, Number(body.residualRate))
              : prev.residualRate,
          inboundStatus: nextStatus,
          updatedAt: now
        };

        store.vouchers[idx] = updated;
        saveStore();

        const eqList = [...getEquipment()];
        const eqIdx = eqList.findIndex(e => e.id === updated.equipmentId);
        if (eqIdx >= 0) {
          eqList[eqIdx] = {
            ...eqList[eqIdx],
            fixedAssetDecision: updated.decision,
            fixedAssetInboundVoucherNo: updated.voucherNo
          };
          setEquipment(eqList);
        }

        res.json({ success: true, data: updated, standardPayload: buildStandardErpPayload(updated) });
      } catch (err: any) {
        res.status(500).json({ success: false, error: err?.message || '更新固定资产入库单失败' });
      }
    }
  );

  // ==================== 3. 推送入库单至外部财务/国资 ERP ====================
  app.post(
    '/api/fixed-asset-inbound/vouchers/:id/push',
    requireRbac(canManageFixedAssetInbound, '推送固定资产入库单至外部财务/国资系统'),
    async (req, res) => {
      try {
        const user = extractRequestUser(req);
        const { id } = req.params;
        const voucher = store.vouchers.find(v => v.id === id);
        if (!voucher) {
          return res.status(404).json({ success: false, error: '未找到指定固定资产入库单' });
        }
        if (!voucher.shouldCreateFixedAssetCard) {
          return res.status(400).json({
            success: false,
            error: `当前入库单判定为「${voucher.decisionLabel}」，无需推送至固定资产总账`
          });
        }
        if (voucher.inboundStatus === 'pending_commissioning') {
          return res.status(400).json({
            success: false,
            error: '该设备尚未完成五方验收转固门禁，禁止提前推送固定资产财务入账'
          });
        }

        const result = await executeWebhookPush(voucher, 'manual', user?.name || '财务资产管理');
        res.status(result.ok ? 200 : 400).json({
          success: result.ok,
          httpStatus: result.status,
          message: result.message,
          data: result.voucher
        });
      } catch (err: any) {
        res.status(500).json({ success: false, error: err?.message || '推送失败' });
      }
    }
  );

  // ==================== 4. 对接配置与推送日志 ====================
  app.get(
    '/api/fixed-asset-inbound/integration-config',
    requireRbac(canReadFixedAssetInbound, '查看固定资产财务对接配置'),
    (_req, res) => {
      res.json({
        success: true,
        data: store.config,
        envStatus: {
          erpApiKeyConfigured: Boolean(process.env.FIXED_ASSET_ERP_API_KEY?.trim()),
          webhookSecretConfigured: Boolean(process.env.FIXED_ASSET_WEBHOOK_SECRET?.trim())
        },
        endpoints: {
          pullQueue: '/api/external/fixed-assets/inbound-queue',
          writebackCallback: '/api/external/fixed-assets/inbound-callback'
        }
      });
    }
  );

  app.put(
    '/api/fixed-asset-inbound/integration-config',
    requireRbac(canConfigureErpIntegration, '修改固定资产外部财务/国资对接配置'),
    async (req, res) => {
      try {
        const user = extractRequestUser(req);
        const body = req.body || {};
        const rawWebhookUrl = String(body.webhookUrl ?? store.config.webhookUrl).trim();

        if (rawWebhookUrl) {
          const check = await validateSafeExternalWebhookUrl(rawWebhookUrl);
          if (!check.ok) {
            return res.status(400).json({ success: false, error: check.error || 'Webhook 地址校验失败' });
          }
        }

        const now = new Date().toISOString().slice(0, 16).replace('T', ' ');
        store.config = {
          enabled: body.enabled !== undefined ? Boolean(body.enabled) : store.config.enabled,
          erpSystemName: String(body.erpSystemName || store.config.erpSystemName).trim().slice(0, 80),
          webhookUrl: rawWebhookUrl,
          autoPushOnCommissioned:
            body.autoPushOnCommissioned !== undefined
              ? Boolean(body.autoPushOnCommissioned)
              : store.config.autoPushOnCommissioned,
          hospitalOrgCode: String(body.hospitalOrgCode || store.config.hospitalOrgCode).trim().slice(0, 40),
          hospitalOrgName: String(body.hospitalOrgName || store.config.hospitalOrgName).trim().slice(0, 80),
          updatedAt: now,
          updatedBy: user?.name || '管理员'
        };
        saveStore();
        res.json({ success: true, data: store.config });
      } catch (err: any) {
        res.status(500).json({ success: false, error: err?.message || '保存财务对接配置失败' });
      }
    }
  );

  app.get(
    '/api/fixed-asset-inbound/push-logs',
    requireRbac(canReadFixedAssetInbound, '查看固定资产外部接口推送日志'),
    (_req, res) => {
      res.json({ success: true, data: store.pushLogs });
    }
  );

  // ==================== 5. 外部财务/国资系统标准开放接口（拉取队列 + 回写卡片号与凭证号） ====================
  app.get(
    '/api/external/fixed-assets/inbound-queue',
    requireExternalErpOrFinanceAuth,
    (req, res) => {
      const statusParam = typeof req.query.status === 'string' ? req.query.status.trim() : 'ready_for_erp';
      const limit = Math.max(1, Math.min(200, Number(req.query.limit || 50)));
      const list = store.vouchers
        .filter(v => {
          if (!v.shouldCreateFixedAssetCard) return false;
          if (statusParam === 'all') return true;
          return v.inboundStatus === statusParam;
        })
        .slice(0, limit)
        .map(v => buildStandardErpPayload(v));

      res.json({
        success: true,
        schemaVersion: '1.0',
        hospitalOrgCode: store.config.hospitalOrgCode,
        hospitalOrgName: store.config.hospitalOrgName,
        count: list.length,
        items: list
      });
    }
  );

  app.post(
    '/api/external/fixed-assets/inbound-callback',
    requireExternalErpOrFinanceAuth,
    (req, res) => {
      try {
        const user = extractRequestUser(req);
        const body = req.body || {};
        const voucherNo = String(body.voucherNo || '').trim();
        const voucherId = String(body.voucherId || '').trim();
        const equipmentId = String(body.equipmentId || '').trim();

        const idx = store.vouchers.findIndex(
          v =>
            (voucherId && v.id === voucherId) ||
            (voucherNo && v.voucherNo === voucherNo) ||
            (equipmentId && v.equipmentId === equipmentId)
        );
        if (idx < 0) {
          return res.status(404).json({ success: false, error: '未匹配到对应的固定资产入库单' });
        }

        const prev = store.vouchers[idx];
        const statusRaw = String(body.status || 'accounted').trim();
        if (statusRaw !== 'accounted' && statusRaw !== 'rejected') {
          return res.status(400).json({ success: false, error: '回写状态仅支持 accounted 或 rejected' });
        }

        const financeAssetCardNo = String(body.financeAssetCardNo || '').trim().slice(0, 64);
        const accountingVoucherNo = String(body.accountingVoucherNo || '').trim().slice(0, 64);
        const accountedAt = String(body.accountedAt || new Date().toISOString().slice(0, 10)).trim().slice(0, 20);
        const rejectionReason = String(body.rejectionReason || '').trim().slice(0, 300);

        if (statusRaw === 'accounted' && (!financeAssetCardNo || !accountingVoucherNo)) {
          return res.status(400).json({
            success: false,
            error: '财务正式入账回写必须提供国资卡片号 (financeAssetCardNo) 与会计凭证号 (accountingVoucherNo)'
          });
        }

        const now = new Date().toISOString().slice(0, 16).replace('T', ' ');
        const updated: FixedAssetInboundVoucher = {
          ...prev,
          inboundStatus: statusRaw,
          erpSystemName: String(body.erpSystemName || store.config.erpSystemName).trim().slice(0, 80),
          financeAssetCardNo: statusRaw === 'accounted' ? financeAssetCardNo : prev.financeAssetCardNo,
          accountingVoucherNo: statusRaw === 'accounted' ? accountingVoucherNo : prev.accountingVoucherNo,
          accountedAt: statusRaw === 'accounted' ? accountedAt : prev.accountedAt,
          erpRejectionReason: statusRaw === 'rejected' ? rejectionReason || '财务审核退回补正' : undefined,
          updatedAt: now
        };
        store.vouchers[idx] = updated;

        const operatorName = String(body.operatorName || user?.name || '外部财务ERP回调').trim();
        const log: FixedAssetPushLog = {
          id: `CB-${Date.now()}`,
          voucherId: updated.id,
          voucherNo: updated.voucherNo,
          equipmentName: updated.equipmentName,
          targetUrl: '/api/external/fixed-assets/inbound-callback',
          triggerType: 'erp_callback',
          status: statusRaw === 'accounted' ? 'success' : 'failed',
          httpStatus: 200,
          message:
            statusRaw === 'accounted'
              ? `财务回写成功：国资卡片号 ${financeAssetCardNo} · 会计凭证 ${accountingVoucherNo}`
              : `财务退回补正：${updated.erpRejectionReason}`,
          operatorName,
          createdAt: now
        };
        store.pushLogs = [log, ...store.pushLogs].slice(0, 200);
        saveStore();

        // 同步反向写回设备主台账：更新正式资产卡片号、财务凭证号与生命周期审计日志
        const eqList = [...getEquipment()];
        const eqIdx = eqList.findIndex(e => e.id === updated.equipmentId);
        let updatedEq: MedicalEquipment | null = null;
        if (eqIdx >= 0) {
          const eq = eqList[eqIdx];
          const nextLogs = [...(eq.statusLogs || [])];
          nextLogs.unshift({
            id: `LOG-FA-CB-${Date.now()}`,
            equipmentId: eq.id,
            oldStatus: eq.status,
            newStatus: eq.status,
            reason:
              statusRaw === 'accounted'
                ? `财务固定资产正式入账回写：入库单 ${updated.voucherNo}，国资卡片号 ${financeAssetCardNo}，会计凭证号 ${accountingVoucherNo}`
                : `财务固定资产入库退回补正（入库单 ${updated.voucherNo}）：${updated.erpRejectionReason}`,
            operator: operatorName,
            timestamp: now
          });
          updatedEq = {
            ...eq,
            assetNo: statusRaw === 'accounted' ? financeAssetCardNo : eq.assetNo,
            financeAssetCardNo: statusRaw === 'accounted' ? financeAssetCardNo : eq.financeAssetCardNo,
            financeVoucherNo: statusRaw === 'accounted' ? accountingVoucherNo : eq.financeVoucherNo,
            fixedAssetInboundVoucherNo: updated.voucherNo,
            fixedAssetDecision: updated.decision,
            statusLogs: nextLogs
          };
          eqList[eqIdx] = updatedEq;
          setEquipment(eqList);
        }

        audit?.record({
          module: 'fixed_asset_inbound',
          action: statusRaw === 'accounted' ? 'ERP_ACCOUNTED_CALLBACK' : 'ERP_REJECTED_CALLBACK',
          entityType: 'FixedAssetInboundVoucher',
          entityId: updated.voucherNo,
          entityName: `${updated.equipmentName} (${updated.department})`,
          operatorName,
          operatorRole: '财务ERP回写',
          summary:
            statusRaw === 'accounted'
              ? `财务固定资产正式入账：国资卡片号 ${financeAssetCardNo}，会计凭证号 ${accountingVoucherNo}`
              : `财务ERP退回入库单：${updated.erpRejectionReason || '需补正单据'}`,
          beforeSnapshot: {
            inboundStatus: prev.inboundStatus,
            financeAssetCardNo: prev.financeAssetCardNo || ''
          },
          afterSnapshot: {
            inboundStatus: updated.inboundStatus,
            financeAssetCardNo: updated.financeAssetCardNo || '',
            accountingVoucherNo: updated.accountingVoucherNo || ''
          }
        });

        res.json({ success: true, data: updated, updatedEquipment: updatedEq });
      } catch (err: any) {
        res.status(500).json({ success: false, error: err?.message || '处理财务回写失败' });
      }
    }
  );

  // 8. 固定资产月度折旧计提台账与财务卡片号对账（政府会计制度年限平均法）
  app.get(
    '/api/fixed-asset-inbound/depreciation-ledger',
    requireRbac(canReadFixedAssetInbound, '查询固定资产月度折旧计提与财务对账台账'),
    (req, res) => {
      try {
        const rawMonth = String(req.query.month || '').trim();
        const targetMonth = /^\d{4}-\d{2}$/.test(rawMonth)
          ? rawMonth
          : new Date().toISOString().slice(0, 7);
        const [targetYear, targetMon] = targetMonth.split('-').map(Number);

        const voucherByEq = new Map<string, FixedAssetInboundVoucher>();
        for (const v of store.vouchers) {
          if (v.equipmentId) voucherByEq.set(v.equipmentId, v);
        }

        const round2 = (n: number) => Math.round((Number(n) || 0) * 100) / 100;

        const items: any[] = [];
        const deptMap = new Map<
          string,
          {
            department: string;
            assetCount: number;
            reconciledCount: number;
            originalValue: number;
            monthlyDepreciation: number;
            accumulatedDepreciation: number;
            netBookValue: number;
          }
        >();
        const fundingMap = new Map<
          string,
          {
            fundingSource: string;
            assetCount: number;
            originalValue: number;
            monthlyDepreciation: number;
            netBookValue: number;
          }
        >();

        let totalOriginal = 0;
        let totalMonthly = 0;
        let totalAccumulated = 0;
        let totalNetBook = 0;
        let reconciledCount = 0;
        let fullyDepreciatedCount = 0;

        for (const eq of getEquipment()) {
          if (eq.status === '停用/报废') continue;
          const voucher = voucherByEq.get(eq.id);

          // 判断是否属于固定资产核算范围
          let isFixedAsset = false;
          let gbCategoryCode = 'A023200';
          let gbCategoryName = '医疗设备';
          let depreciationYears = 6;
          let fundingSource = '医院自筹';

          if (voucher) {
            isFixedAsset = Boolean(voucher.shouldCreateFixedAssetCard);
            gbCategoryCode = voucher.gbCategoryCode || gbCategoryCode;
            gbCategoryName = voucher.gbCategoryName || gbCategoryName;
            depreciationYears = Math.max(1, Number(voucher.depreciationYears) || 6);
            fundingSource = voucher.fundingSource || fundingSource;
          } else {
            const evalRes = evaluateFixedAssetCapitalization({
              equipmentName: eq.name,
              category: eq.category,
              unitPrice: Number(eq.purchasePrice) || 0,
              quantity: 1,
              expectedLifespanYears: Number(eq.productValidity) || 6,
              assetOwnership: eq.assetOwnership || '医院自有'
            });
            isFixedAsset = evalRes.shouldCreateFixedAssetCard;
            gbCategoryCode = evalRes.gbCategoryCode;
            gbCategoryName = evalRes.gbCategoryName;
            depreciationYears = Math.max(1, Number(evalRes.defaultDepreciationYears) || 6);
          }

          if (!isFixedAsset) continue;

          const originalValue = round2(Number(voucher?.totalAmount ?? eq.purchasePrice) || 0);
          if (originalValue <= 0) continue;

          const enableDate = String(voucher?.enableDate || eq.enableDate || eq.purchaseDate || `${targetMonth}-01`).slice(0, 10);
          const enableMatch = /^(\d{4})-(\d{2})/.exec(enableDate);
          const startYear = enableMatch ? Number(enableMatch[1]) : targetYear;
          const startMon = enableMatch ? Number(enableMatch[2]) : targetMon;

          const totalMonths = depreciationYears * 12;
          // 政府会计制度：当月增加的固定资产当月开始计提折旧
          const rawMonthsDiff = (targetYear - startYear) * 12 + (targetMon - startMon) + 1;
          const elapsedMonths = Math.max(0, Math.min(totalMonths, rawMonthsDiff));

          const rawMonthly = round2(originalValue / totalMonths);
          const isActiveMonth = rawMonthsDiff >= 1 && rawMonthsDiff <= totalMonths;
          let monthlyDepreciation = 0;
          let accumulatedDepreciation = 0;

          const isSealed = Boolean((eq as any).sealedForDepreciation);
          if (elapsedMonths <= 0) {
            monthlyDepreciation = 0;
            accumulatedDepreciation = 0;
          } else if (elapsedMonths >= totalMonths) {
            // 最后一个折旧月调平尾差，保证累计折旧恰好等于原值
            accumulatedDepreciation = originalValue;
            monthlyDepreciation =
              rawMonthsDiff === totalMonths
                ? round2(Math.max(0, originalValue - rawMonthly * (totalMonths - 1)))
                : 0;
          } else {
            monthlyDepreciation = isActiveMonth ? rawMonthly : 0;
            accumulatedDepreciation = round2(Math.min(originalValue, rawMonthly * elapsedMonths));
          }
          if (isSealed) {
            monthlyDepreciation = 0;
          }

          const netBookValue = round2(Math.max(0, originalValue - accumulatedDepreciation));
          const isFullyDepreciated = elapsedMonths >= totalMonths;
          if (isFullyDepreciated) fullyDepreciatedCount++;

          const financeAssetCardNo = String(voucher?.financeAssetCardNo || eq.financeAssetCardNo || '').trim();
          const financeVoucherNo = String(voucher?.accountingVoucherNo || eq.financeVoucherNo || '').trim();
          const financeCardReconciled = Boolean(financeAssetCardNo) || voucher?.inboundStatus === 'accounted';
          if (financeCardReconciled) reconciledCount++;

          const dept = eq.department || voucher?.department || '未分配科室';

          totalOriginal = round2(totalOriginal + originalValue);
          totalMonthly = round2(totalMonthly + monthlyDepreciation);
          totalAccumulated = round2(totalAccumulated + accumulatedDepreciation);
          totalNetBook = round2(totalNetBook + netBookValue);

          const deptAgg = deptMap.get(dept) || {
            department: dept,
            assetCount: 0,
            reconciledCount: 0,
            originalValue: 0,
            monthlyDepreciation: 0,
            accumulatedDepreciation: 0,
            netBookValue: 0
          };
          deptAgg.assetCount++;
          if (financeCardReconciled) deptAgg.reconciledCount++;
          deptAgg.originalValue = round2(deptAgg.originalValue + originalValue);
          deptAgg.monthlyDepreciation = round2(deptAgg.monthlyDepreciation + monthlyDepreciation);
          deptAgg.accumulatedDepreciation = round2(deptAgg.accumulatedDepreciation + accumulatedDepreciation);
          deptAgg.netBookValue = round2(deptAgg.netBookValue + netBookValue);
          deptMap.set(dept, deptAgg);

          const fundAgg = fundingMap.get(fundingSource) || {
            fundingSource,
            assetCount: 0,
            originalValue: 0,
            monthlyDepreciation: 0,
            netBookValue: 0
          };
          fundAgg.assetCount++;
          fundAgg.originalValue = round2(fundAgg.originalValue + originalValue);
          fundAgg.monthlyDepreciation = round2(fundAgg.monthlyDepreciation + monthlyDepreciation);
          fundAgg.netBookValue = round2(fundAgg.netBookValue + netBookValue);
          fundingMap.set(fundingSource, fundAgg);

          items.push({
            equipmentId: eq.id,
            assetNo: eq.assetNo || eq.id,
            equipmentName: eq.name,
            model: eq.model || '-',
            department: dept,
            gbCategoryCode,
            gbCategoryName,
            fundingSource,
            enableDate,
            originalValue,
            depreciationYears,
            totalMonths,
            elapsedMonths,
            monthlyDepreciation,
            accumulatedDepreciation,
            netBookValue,
            isFullyDepreciated,
            isSealed,
            voucherNo: voucher?.voucherNo || '',
            inboundStatus: voucher?.inboundStatus || 'pending_commissioning',
            financeAssetCardNo,
            financeVoucherNo,
            financeCardReconciled
          });
        }

        const assetCount = items.length;
        const reconciledRatePct =
          assetCount > 0 ? Math.round((reconciledCount / assetCount) * 1000) / 10 : 100;

        res.json({
          success: true,
          data: {
            month: targetMonth,
            totals: {
              assetCount,
              reconciledCount,
              unreconciledCount: assetCount - reconciledCount,
              reconciledRatePct,
              fullyDepreciatedCount,
              originalValue: totalOriginal,
              monthlyDepreciation: totalMonthly,
              accumulatedDepreciation: totalAccumulated,
              netBookValue: totalNetBook
            },
            byDepartment: Array.from(deptMap.values()).sort((a, b) => b.originalValue - a.originalValue),
            byFundingSource: Array.from(fundingMap.values()).sort((a, b) => b.originalValue - a.originalValue),
            items: items.sort((a, b) => b.originalValue - a.originalValue)
          }
        });
      } catch (err: any) {
        res.status(500).json({ success: false, error: err?.message || '计算固定资产月度折旧台账失败' });
      }
    }
  );

  // 返回内部联动钩子给合同入库 & 四步验收转固门禁自动调用
  return {
    upsertVoucherFromIntake: (
      eq: MedicalEquipment,
      contract: ProcurementContractRecord,
      operatorName: string,
      opts?: {
        valuationBasis?: AssetValuationBasis;
        fundingSource?: AssetFundingSource;
        isBulkPurchase?: boolean;
        isUpgradeToExisting?: boolean;
        quantity?: number;
      }
    ) => {
      return upsertVoucherForEquipment(eq, {
        contract,
        operatorName,
        valuationBasis: opts?.valuationBasis,
        fundingSource: opts?.fundingSource,
        isBulkPurchase: opts?.isBulkPurchase,
        isUpgradeToExisting: opts?.isUpgradeToExisting,
        quantity: opts?.quantity,
        commissioned: false
      });
    },
    syncVoucherOnCommissioned: (eq: MedicalEquipment, operatorName: string) => {
      const voucher = upsertVoucherForEquipment(eq, {
        operatorName,
        acceptanceNo: eq.acceptanceDossier?.acceptanceNo,
        acceptanceDate: eq.acceptanceDossier?.acceptanceDate,
        commissioned: true
      });
      if (
        store.config.enabled &&
        store.config.autoPushOnCommissioned &&
        store.config.webhookUrl &&
        voucher.shouldCreateFixedAssetCard &&
        voucher.inboundStatus === 'ready_for_erp'
      ) {
        void executeWebhookPush(voucher, 'auto_commissioned', operatorName);
      }
      return voucher;
    }
  };
}
