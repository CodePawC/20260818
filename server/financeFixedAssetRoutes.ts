import express from 'express';
import fs from 'fs';
import path from 'path';
import type { MedicalEquipment } from '../src/types';
import type { EngineeringWorkOrder } from '../src/types/dispatchTypes';
import type {
  AssetComponentRole,
  AssetEquipmentMappingLink,
  AssetMappingRelationType,
  ComponentRepairRollupItem,
  EnrichedFinanceCard,
  EquipmentFinanceIndexEntry,
  FinanceAssetBookStatus,
  FinanceCardAuditResolution,
  FinanceFixedAssetCard,
  FinanceFixedAssetOverviewPayload,
  FinanceImportBatch,
  FinanceMatchSuggestion,
  FinanceReconciliationKpi,
  NonFixedAssetClassification,
  NonFixedAssetReason,
  UnmatchedEquipmentRow
} from '../src/types/financeFixedAssetTypes';
import type { FixedAssetInboundVoucher } from '../src/types/fixedAssetInboundTypes';
import {
  canApproveFinanceOrAuditByPolicy,
  canManageMasterDataByPolicy,
  resolveRoleArchetype,
  type UserIdentityLike
} from '../src/utils/rbacPolicy';
import type { BusinessAuditEngine } from './businessAuditEngine';

export interface FinanceFixedAssetRoutesDeps {
  dataDir: string;
  requireRbac: (
    checkFn: (user: UserIdentityLike | null) => boolean,
    actionLabel: string
  ) => express.RequestHandler;
  extractRequestUser: (req: express.Request) => UserIdentityLike | null;
  getEquipment: () => MedicalEquipment[];
  setEquipment: (next: MedicalEquipment[]) => void;
  getWorkOrders: () => EngineeringWorkOrder[];
  audit?: BusinessAuditEngine;
}

interface FinanceFixedAssetStorePayload {
  cards: FinanceFixedAssetCard[];
  links: AssetEquipmentMappingLink[];
  classifications: Record<string, NonFixedAssetClassification>;
  importBatches: FinanceImportBatch[];
  ignoredSuggestionIds: string[];
  updatedAt: string;
}

const VALID_BOOK_STATUS: FinanceAssetBookStatus[] = ['in_use', 'pending_scrap', 'disposed', 'idle'];
const VALID_AUDIT_RES: FinanceCardAuditResolution[] = [
  'unreviewed',
  'pending_writeoff',
  'transferred_pending',
  'resolved_manual'
];
const VALID_RELATION_TYPES: AssetMappingRelationType[] = [
  'one_to_one',
  'one_to_many_bundle',
  'many_to_one_upgrade'
];
const VALID_COMPONENT_ROLES: AssetComponentRole[] = [
  'primary_host',
  'independent_component',
  'accessory',
  'upgrade_module'
];
const VALID_NON_FIXED_REASONS: NonFixedAssetReason[] = [
  'low_value_non_fixed',
  'vendor_placed_loan',
  'donated_research',
  'under_construction',
  'suspected_missing_card',
  'other_exempt'
];

const MAX_IMPORT_ROWS = 5000;

function round2(n: number): number {
  const num = Number(n);
  if (!Number.isFinite(num)) return 0;
  return Math.round(num * 100) / 100;
}

function nowStamp(): string {
  return new Date().toISOString().slice(0, 16).replace('T', ' ');
}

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
    console.error(`[FinanceFixedAsset] Failed reading ${path.basename(filePath)}:`, err);
  }
  return fallback;
}

function normalizeToken(val?: string | null): string {
  return String(val || '')
    .trim()
    .toLowerCase()
    .replace(/[\s\-_/（）()【】\[\]、,，.。·:：]/g, '');
}

function bigrams(str: string): Set<string> {
  const s = normalizeToken(str);
  const out = new Set<string>();
  if (s.length <= 1) {
    if (s) out.add(s);
    return out;
  }
  for (let i = 0; i < s.length - 1; i++) {
    out.add(s.slice(i, i + 2));
  }
  return out;
}

function diceSimilarity(a?: string | null, b?: string | null): number {
  const sa = normalizeToken(a);
  const sb = normalizeToken(b);
  if (!sa || !sb) return 0;
  if (sa === sb) return 1;
  if (sa.includes(sb) || sb.includes(sa)) {
    return Math.min(0.92, Math.min(sa.length, sb.length) / Math.max(sa.length, sb.length) + 0.35);
  }
  const ba = bigrams(sa);
  const bb = bigrams(sb);
  if (ba.size === 0 || bb.size === 0) return 0;
  let intersect = 0;
  for (const t of ba) {
    if (bb.has(t)) intersect++;
  }
  return (2 * intersect) / (ba.size + bb.size);
}

function daysBetween(d1?: string, d2?: string): number | null {
  if (!d1 || !d2) return null;
  const t1 = Date.parse(d1.slice(0, 10));
  const t2 = Date.parse(d2.slice(0, 10));
  if (Number.isNaN(t1) || Number.isNaN(t2)) return null;
  return Math.abs(Math.round((t1 - t2) / (1000 * 60 * 60 * 24)));
}

function departmentMatches(a?: string, b?: string): boolean {
  const na = normalizeToken(a);
  const nb = normalizeToken(b);
  if (!na || !nb) return false;
  return na === nb || na.includes(nb) || nb.includes(na);
}

function isLikelyBundleAssetName(name: string): boolean {
  return /系统|成套|套装|内窥镜|腹腔镜|宫腔镜|胃肠镜|关节镜|手术室|工作站|一体机|影像系统|超声系统|监控系统|全自动/.test(
    name
  );
}

function isLikelyIndependentComponent(name: string): boolean {
  return /视管|镜管|镜头|镜体|内镜|探头|冷光源|气腹机|摄像主机|监视器|高频电刀|手柄|主机|模块|电池|传感器/.test(
    name
  );
}

function isLikelyUpgradeCard(name: string): boolean {
  return /升级|增购|探头|模块|软件|附件|扩容|加装|选配|更换/.test(name);
}

function canReadFinanceLedger(user: UserIdentityLike | null): boolean {
  if (!user) return false;
  const arch = resolveRoleArchetype(user);
  return (
    arch === 'admin' ||
    arch === 'financial' ||
    arch === 'executive' ||
    arch === 'engineering_supervisor' ||
    arch === 'engineer'
  );
}

function canReadEquipmentFinanceIndex(user: UserIdentityLike | null): boolean {
  // 临床护士长/科主任在设备详情与年度盘点中也需要只读查看财务卡片号与对账状态
  return Boolean(user);
}

function canManageFinanceLedger(user: UserIdentityLike | null): boolean {
  return canApproveFinanceOrAuditByPolicy(user) || canManageMasterDataByPolicy(user);
}

function computeDynamicAllocation(
  totalAmount: number,
  items: Array<{ id: string; price: number }>
): Map<string, { amount: number; ratio: number }> {
  const result = new Map<string, { amount: number; ratio: number }>();
  if (items.length === 0) return result;
  const totalWeight = items.reduce((s, it) => s + (it.price > 0 ? it.price : 0), 0);
  let remaining = round2(totalAmount);
  let remainingRatio = 100;

  items.forEach((it, idx) => {
    const isLast = idx === items.length - 1;
    if (isLast) {
      result.set(it.id, {
        amount: Math.max(0, round2(remaining)),
        ratio: Math.max(0, round2(remainingRatio))
      });
    } else {
      const share = totalWeight > 0 ? (it.price > 0 ? it.price / totalWeight : 0) : 1 / items.length;
      const amt = round2(totalAmount * share);
      const ratio = round2(share * 100);
      remaining = round2(remaining - amt);
      remainingRatio = round2(remainingRatio - ratio);
      result.set(it.id, { amount: amt, ratio });
    }
  });
  return result;
}

/**
 * 构建贴近真实三甲医院的初始演示数据（自动挂接系统现有设备台账，涵盖 1:1、1:N 成套内窥镜/光学视管拆分、N:1 原值追加、自动推荐队列及有账无物差异）
 */
function buildInitialSeedStore(equipment: MedicalEquipment[]): FinanceFixedAssetStorePayload {
  const now = nowStamp();
  const cards: FinanceFixedAssetCard[] = [];
  const links: AssetEquipmentMappingLink[] = [];
  const classifications: Record<string, NonFixedAssetClassification> = {};

  const sortedByPrice = [...equipment].sort(
    (a, b) => (Number(b.purchasePrice) || 0) - (Number(a.purchasePrice) || 0)
  );

  // 1) 寻找内窥镜/腹腔镜/手术室相关设备，构造典型的 1:N 成套拆分（若不足则挑选同科室一组设备演示）
  const endoCandidates = equipment.filter(e =>
    /镜|视管|摄像|冷光源|气腹|手术|电刀/.test(`${e.name} ${e.model || ''} ${e.department || ''}`)
  );
  let bundleGroup: MedicalEquipment[] = endoCandidates.slice(0, 3);
  if (bundleGroup.length < 2) {
    // 找设备数 >= 2 的任意科室
    const byDept = new Map<string, MedicalEquipment[]>();
    for (const eq of equipment) {
      const dept = eq.department || '手术室';
      const arr = byDept.get(dept) || [];
      arr.push(eq);
      byDept.set(dept, arr);
    }
    const multiDept = Array.from(byDept.values()).find(arr => arr.length >= 2);
    if (multiDept) {
      bundleGroup = multiDept.slice(0, 3);
    } else {
      bundleGroup = sortedByPrice.slice(0, Math.min(2, sortedByPrice.length));
    }
  }

  const usedEqIds = new Set<string>();

  if (bundleGroup.length >= 2) {
    const bundleDept = bundleGroup[0].department || '手术室';
    const rawSum = bundleGroup.reduce((s, e) => s + (Number(e.purchasePrice) || 80000), 0);
    const bundleVal = rawSum > 0 ? round2(rawSum) : 850000;
    const bundleDep = round2(bundleVal * 0.28);
    const bundleCardId = 'FC-SEED-BUNDLE-001';
    cards.push({
      id: bundleCardId,
      cardNo: 'GZ-2023-0186',
      assetName: /镜|视管/.test(bundleGroup.map(e => e.name).join(''))
        ? '高清腹腔镜内窥镜系统（成套含主机及光学视管）'
        : `${bundleDept}成套诊疗设备系统（组合固定资产）`,
      model: bundleGroup[0].model || 'HD-ENDOSCOPE-SET',
      brand: bundleGroup[0].manufacturer || '奥林巴斯/史托斯',
      manufacturer: bundleGroup[0].manufacturer || '史托斯医疗',
      sn: bundleGroup[0].sn || 'SET-2023-0186',
      gbCategoryCode: '023201',
      gbCategoryName: '医用内窥镜及成套微创设备',
      originalValue: bundleVal,
      accumulatedDepreciation: bundleDep,
      netBookValue: round2(bundleVal - bundleDep),
      depreciationYears: 8,
      depreciationStatus: '正常计提',
      accountingDate: bundleGroup[0].purchaseDate || '2023-06-18',
      department: bundleDept,
      location: bundleGroup[0].location || `${bundleDept} 1号间`,
      voucherNo: '记-202306-0312',
      fundingSource: '医院自筹',
      bookStatus: 'in_use',
      auditResolution: 'resolved_manual',
      auditNote: '成套采购入账卡片，已按独立注册证单元拆分至主机与光学视管等独立台账',
      sourceType: 'seed_demo',
      createdBy: '财务资产科',
      createdAt: now,
      updatedAt: now
    });

    const alloc = computeDynamicAllocation(
      bundleVal,
      bundleGroup.map(e => ({ id: e.id, price: Number(e.purchasePrice) || 80000 }))
    );

    bundleGroup.forEach((eq, idx) => {
      usedEqIds.add(eq.id);
      const a = alloc.get(eq.id) || { amount: 0, ratio: 0 };
      const role: AssetComponentRole =
        idx === 0
          ? 'primary_host'
          : /视管|镜|探头/.test(eq.name)
          ? 'independent_component'
          : 'accessory';
      links.push({
        id: `LINK-SEED-B-${idx + 1}`,
        cardId: bundleCardId,
        equipmentId: eq.id,
        relationType: 'one_to_many_bundle',
        componentRole: role,
        allocatedAmount: a.amount,
        allocationRatio: a.ratio,
        matchSource: 'manual',
        confidenceScore: 96,
        matchReasons: ['成套采购拆分建档', '同科室同期成组原值守恒'],
        remark: idx === 0 ? '成套系统主设备' : '独立注册证组件，维修费用自动归集至主卡片',
        confirmedBy: '财务资产科',
        confirmedAt: now
      });
    });
  }

  // 2) 构造 1 对 1 已平账标准卡片
  const singleCandidates = sortedByPrice.filter(e => !usedEqIds.has(e.id));
  const single1 = singleCandidates[0];
  if (single1) {
    usedEqIds.add(single1.id);
    const val = Number(single1.purchasePrice) || 260000;
    const dep = round2(val * 0.22);
    const cardId = 'FC-SEED-1TO1-001';
    cards.push({
      id: cardId,
      cardNo: single1.financeAssetCardNo || 'GZ-2024-0042',
      assetName: single1.name,
      model: single1.model || '-',
      manufacturer: single1.manufacturer || '-',
      sn: single1.sn || '',
      gbCategoryCode: '023101',
      gbCategoryName: '医用诊断及监护专用设备',
      originalValue: val,
      accumulatedDepreciation: dep,
      netBookValue: round2(val - dep),
      depreciationYears: 8,
      depreciationStatus: '正常计提',
      accountingDate: single1.purchaseDate || '2024-03-15',
      department: single1.department || '医学影像科',
      location: single1.location || single1.department,
      voucherNo: single1.financeVoucherNo || '记-202403-0088',
      fundingSource: '财政拨款',
      bookStatus: 'in_use',
      auditResolution: 'resolved_manual',
      sourceType: 'seed_demo',
      createdBy: '财务资产科',
      createdAt: now,
      updatedAt: now
    });
    links.push({
      id: 'LINK-SEED-1TO1-1',
      cardId,
      equipmentId: single1.id,
      relationType: 'one_to_one',
      componentRole: 'primary_host',
      allocatedAmount: val,
      allocationRatio: 100,
      matchSource: 'auto_confirmed',
      confidenceScore: 99,
      matchReasons: ['资产编号与序列号精准一致', '原值与采购价完全吻合'],
      confirmedBy: '系统对账初始化',
      confirmedAt: now
    });
  }

  // 3) 构造 N 对 1（多张卡片 -> 1 台主机：主设备卡片 + 后期增购探头/升级模块卡片）
  const upgradeTarget = singleCandidates[1];
  if (upgradeTarget) {
    usedEqIds.add(upgradeTarget.id);
    const mainVal = Number(upgradeTarget.purchasePrice) || 420000;
    const probeVal = 68000;
    const mainCardId = 'FC-SEED-NTO1-MAIN';
    const upgCardId = 'FC-SEED-NTO1-UPG';
    cards.push(
      {
        id: mainCardId,
        cardNo: 'GZ-2022-0309',
        assetName: upgradeTarget.name,
        model: upgradeTarget.model || '-',
        manufacturer: upgradeTarget.manufacturer || '-',
        sn: upgradeTarget.sn || '',
        gbCategoryCode: '023105',
        gbCategoryName: '医用超声及大型诊疗设备',
        originalValue: mainVal,
        accumulatedDepreciation: round2(mainVal * 0.38),
        netBookValue: round2(mainVal * 0.62),
        depreciationYears: 8,
        depreciationStatus: '正常计提',
        accountingDate: upgradeTarget.purchaseDate || '2022-08-20',
        department: upgradeTarget.department || '超声医学科',
        location: upgradeTarget.location || upgradeTarget.department,
        voucherNo: '记-202208-0195',
        fundingSource: '医院自筹',
        bookStatus: 'in_use',
        sourceType: 'seed_demo',
        createdBy: '财务资产科',
        createdAt: now,
        updatedAt: now
      },
      {
        id: upgCardId,
        cardNo: 'GZ-2025-0114',
        assetName: `${upgradeTarget.name}·增购相控阵探头及软件模块`,
        model: `${upgradeTarget.model || 'STD'}-UPG`,
        manufacturer: upgradeTarget.manufacturer || '-',
        gbCategoryCode: '023105',
        gbCategoryName: '固定资产后续原值追加',
        originalValue: probeVal,
        accumulatedDepreciation: round2(probeVal * 0.12),
        netBookValue: round2(probeVal * 0.88),
        depreciationYears: 5,
        depreciationStatus: '正常计提',
        accountingDate: '2025-04-10',
        department: upgradeTarget.department || '超声医学科',
        location: upgradeTarget.location || upgradeTarget.department,
        voucherNo: '记-202504-0062',
        fundingSource: '医院自筹',
        bookStatus: 'in_use',
        auditNote: '主机后期增购探头单独建卡，N对1合并挂接至同一台医械主机',
        sourceType: 'seed_demo',
        createdBy: '财务资产科',
        createdAt: now,
        updatedAt: now
      }
    );
    links.push(
      {
        id: 'LINK-SEED-NTO1-1',
        cardId: mainCardId,
        equipmentId: upgradeTarget.id,
        relationType: 'many_to_one_upgrade',
        componentRole: 'primary_host',
        allocatedAmount: mainVal,
        allocationRatio: 100,
        matchSource: 'manual',
        confidenceScore: 95,
        matchReasons: ['主机原始建卡'],
        confirmedBy: '财务资产科',
        confirmedAt: now
      },
      {
        id: 'LINK-SEED-NTO1-2',
        cardId: upgCardId,
        equipmentId: upgradeTarget.id,
        relationType: 'many_to_one_upgrade',
        componentRole: 'upgrade_module',
        allocatedAmount: probeVal,
        allocationRatio: 100,
        matchSource: 'manual',
        confidenceScore: 90,
        matchReasons: ['后续升级配件/探头原值追加'],
        remark: '归属同一主机全生命周期原值核算',
        confirmedBy: '财务资产科',
        confirmedAt: now
      }
    );
  }

  // 4) 预置 2 张待匹配的真实财务卡片（故意不建 link，让用户在「智能匹配工作台」立即可一键确认高置信度推荐）
  const suggestCandidates = singleCandidates.slice(2, 4);
  suggestCandidates.forEach((eq, idx) => {
    const val = Number(eq.purchasePrice) || 95000;
    const dep = round2(val * 0.18);
    cards.push({
      id: `FC-SEED-SUGGEST-${idx + 1}`,
      cardNo: `GZ-2025-0${210 + idx}`,
      assetName: eq.name,
      model: eq.model || '',
      manufacturer: eq.manufacturer || '',
      sn: idx === 0 ? eq.sn || '' : '', // 第一张带精确 SN，第二张靠名称+型号+金额+科室智能命中
      gbCategoryCode: '023199',
      gbCategoryName: '专业医疗仪器设备',
      originalValue: val,
      accumulatedDepreciation: dep,
      netBookValue: round2(val - dep),
      depreciationYears: 6,
      depreciationStatus: '正常计提',
      accountingDate: eq.purchaseDate || '2025-05-12',
      department: eq.department || '重症医学科',
      location: eq.location || eq.department,
      voucherNo: `记-202505-010${idx + 3}`,
      fundingSource: idx === 0 ? '医院自筹' : '财政拨款',
      bookStatus: 'in_use',
      sourceType: 'seed_demo',
      createdBy: '财务导入样例',
      createdAt: now,
      updatedAt: now
    });
  });

  // 5) 预置 2 张典型「有账无物」历史卡片（便于演示有账无物差异池的核查、建档与销账标记）
  cards.push(
    {
      id: 'FC-SEED-GHOST-001',
      cardNo: 'GZ-2016-0097',
      assetName: '老旧台式双道微量注射泵（历史挂账）',
      model: 'WZ-50F6',
      manufacturer: '浙江史密斯',
      sn: 'OLD-2016-88412',
      gbCategoryCode: '023208',
      gbCategoryName: '病房护理及输注设备',
      originalValue: 12800,
      accumulatedDepreciation: 12800,
      netBookValue: 0,
      depreciationYears: 5,
      depreciationStatus: '已提足折旧',
      accountingDate: '2016-11-08',
      department: '急诊医学科',
      location: '原急诊抢救室',
      voucherNo: '记-201611-0412',
      fundingSource: '医院自筹',
      bookStatus: 'pending_scrap',
      auditResolution: 'unreviewed',
      auditNote: '折旧已提足，现场未见实物，待核实是否已报废未销账',
      sourceType: 'seed_demo',
      createdBy: '财务导入样例',
      createdAt: now,
      updatedAt: now
    },
    {
      id: 'FC-SEED-GHOST-002',
      cardNo: 'GZ-2024-0519',
      assetName: '便携式指脉氧监测仪（财务已入账待补医械档）',
      model: 'PM-60A',
      manufacturer: '深圳迈瑞',
      sn: 'MR-2024-90519',
      gbCategoryCode: '023102',
      gbCategoryName: '生命体征监测设备',
      originalValue: 6800,
      accumulatedDepreciation: 1133.33,
      netBookValue: 5666.67,
      depreciationYears: 5,
      depreciationStatus: '正常计提',
      accountingDate: '2024-09-22',
      department: '呼吸与危重症医学科',
      location: '住院部 8 楼护士站',
      voucherNo: '记-202409-0278',
      fundingSource: '医院自筹',
      bookStatus: 'in_use',
      auditResolution: 'unreviewed',
      sourceType: 'seed_demo',
      createdBy: '财务导入样例',
      createdAt: now,
      updatedAt: now
    }
  );

  // 6) 若存在低价（< 1500 元）或投放设备，自动给 1 条标定示例，展示非固资分类效果
  const lowValueSample = equipment.find(
    e => !usedEqIds.has(e.id) && ((Number(e.purchasePrice) || 0) > 0 && (Number(e.purchasePrice) || 0) < 1500)
  );
  if (lowValueSample) {
    classifications[lowValueSample.id] = {
      equipmentId: lowValueSample.id,
      reason: 'low_value_non_fixed',
      note: '单价未达医院 1500 元专用设备固定资产入账门槛，按低值耐用品管理',
      updatedBy: '系统规则初始化',
      updatedAt: now
    };
  }

  return {
    cards,
    links,
    classifications,
    importBatches: [
      {
        id: 'BATCH-SEED-INIT',
        fileName: '医院财务固定资产期初样例账目.xlsx',
        importMode: 'merge_by_card_no',
        totalRows: cards.length,
        insertedCount: cards.length,
        updatedCount: 0,
        skippedCount: 0,
        operatorName: '系统初始化',
        importedAt: now
      }
    ],
    ignoredSuggestionIds: [],
    updatedAt: now
  };
}

/**
 * 多维智能匹配打分引擎：同时挖掘 1:1 精确/高置信度、1:N 成套拆分聚类、N:1 原值追加建议
 */
function computeSmartSuggestions(
  cards: FinanceFixedAssetCard[],
  links: AssetEquipmentMappingLink[],
  equipment: MedicalEquipment[],
  classifications: Record<string, NonFixedAssetClassification>,
  ignoredIds: Set<string>
): FinanceMatchSuggestion[] {
  const linkedCardIds = new Set(links.map(l => l.cardId));
  const linkedEqIds = new Set(links.map(l => l.equipmentId));
  const eqById = new Map(equipment.map(e => [e.id, e]));

  const unlinkedCards = cards.filter(c => !linkedCardIds.has(c.id) && c.bookStatus !== 'disposed');
  const unlinkedEqs = equipment.filter(e => !linkedEqIds.has(e.id) && !classifications[e.id]);

  const suggestions: FinanceMatchSuggestion[] = [];
  const usedCardInSuggestion = new Set<string>();

  // ---------- Phase A: 1:1 精确与多维综合打分 ----------
  for (const card of unlinkedCards) {
    let bestScore = 0;
    let bestEq: MedicalEquipment | null = null;
    let bestReasons: string[] = [];

    for (const eq of unlinkedEqs) {
      let score = 0;
      const reasons: string[] = [];

      // 1. 财务卡片号 / 院内资产号直接命中 (+60)
      const cNo = normalizeToken(card.cardNo);
      if (
        cNo &&
        (cNo === normalizeToken(eq.financeAssetCardNo) || cNo === normalizeToken(eq.assetNo))
      ) {
        score += 60;
        reasons.push('资产卡片号精确一致');
      }

      // 2. 出厂序列号 SN 精确命中 (+55)
      const cSn = normalizeToken(card.sn);
      const eSn = normalizeToken(eq.sn);
      if (cSn && eSn && cSn.length >= 4 && (cSn === eSn || cSn.includes(eSn) || eSn.includes(cSn))) {
        score += 55;
        reasons.push('出厂序列号(SN)一致');
      }

      // 3. 设备名称相似度 (0~28)
      const nameSim = diceSimilarity(card.assetName, eq.name);
      if (nameSim >= 0.85) {
        score += 28;
        reasons.push('资产名称高度一致');
      } else if (nameSim >= 0.55) {
        score += Math.round(nameSim * 25);
        reasons.push('资产名称相近');
      }

      // 4. 规格型号相似度 (0~18)
      const modelSim = diceSimilarity(card.model, eq.model);
      if (modelSim >= 0.85) {
        score += 18;
        reasons.push('规格型号吻合');
      } else if (modelSim >= 0.5) {
        score += 10;
        reasons.push('规格型号部分匹配');
      }

      // 5. 金额吻合度 (0~22)
      const eqPrice = Number(eq.purchasePrice) || 0;
      const cardVal = Number(card.originalValue) || 0;
      if (cardVal > 0 && eqPrice > 0) {
        const diffRatio = Math.abs(cardVal - eqPrice) / Math.max(cardVal, eqPrice);
        if (diffRatio <= 0.005) {
          score += 22;
          reasons.push('原值与采购价完全吻合');
        } else if (diffRatio <= 0.05) {
          score += 14;
          reasons.push(`金额误差≤5%`);
        } else if (diffRatio <= 0.12) {
          score += 6;
        }
      }

      // 6. 使用科室一致 (+12)
      if (departmentMatches(card.department, eq.department)) {
        score += 12;
        reasons.push('使用科室一致');
      }

      // 7. 入账/购置日期临近 (+8)
      const dayGap = daysBetween(card.accountingDate, eq.purchaseDate || eq.enableDate);
      if (dayGap !== null && dayGap <= 60) {
        score += 8;
        reasons.push('入账与购置日期临近');
      } else if (dayGap !== null && dayGap <= 180) {
        score += 4;
      }

      const capped = Math.min(99, score);
      if (capped > bestScore) {
        bestScore = capped;
        bestEq = eq;
        bestReasons = reasons;
      }
    }

    if (bestEq && bestScore >= 52) {
      const sugId = `SUG-1TO1-${card.id}-${bestEq.id}`;
      if (!ignoredIds.has(sugId)) {
        usedCardInSuggestion.add(card.id);
        suggestions.push({
          id: sugId,
          suggestionType: 'one_to_one',
          tier: bestScore >= 78 ? 'high' : 'medium',
          confidence: bestScore,
          cards: [
            {
              id: card.id,
              cardNo: card.cardNo,
              assetName: card.assetName,
              model: card.model,
              sn: card.sn,
              department: card.department,
              originalValue: card.originalValue,
              accountingDate: card.accountingDate
            }
          ],
          equipments: [
            {
              id: bestEq.id,
              name: bestEq.name,
              model: bestEq.model,
              sn: bestEq.sn,
              registrationNo: bestEq.registrationNo,
              department: bestEq.department,
              purchasePrice: Number(bestEq.purchasePrice) || 0,
              purchaseDate: bestEq.purchaseDate,
              suggestedRole: 'primary_host',
              suggestedAmount: round2(card.originalValue),
              suggestedRatio: 100
            }
          ],
          reasons: bestReasons.slice(0, 4),
          amountDiff: round2(card.originalValue - (Number(bestEq.purchasePrice) || 0))
        });
      }
    }
  }

  // ---------- Phase B: 1:N 成套资产拆分推荐 ----------
  // 条件：未匹配高额卡片（或名称含系统/成套/内窥镜等），同科室有多台未匹配设备且合价逼近卡片原值或名称语义关联
  for (const card of unlinkedCards) {
    if (usedCardInSuggestion.has(card.id)) continue;
    const cardVal = Number(card.originalValue) || 0;
    if (cardVal < 15000 && !isLikelyBundleAssetName(card.assetName)) continue;

    const deptPool = unlinkedEqs.filter(eq => {
      if (!departmentMatches(card.department, eq.department)) return false;
      const eqPrice = Number(eq.purchasePrice) || 0;
      if (cardVal > 0 && eqPrice >= cardVal * 0.96) return false; // 单机几乎等于总价更偏 1:1
      return true;
    });

    if (deptPool.length < 2) continue;

    // 按日期临近 + 名称相关性排序取前 2~5 台尝试组合
    const scoredPool = deptPool
      .map(eq => {
        const dGap = daysBetween(card.accountingDate, eq.purchaseDate || eq.enableDate);
        const nameScore = diceSimilarity(card.assetName, eq.name);
        const compBonus = isLikelyBundleAssetName(card.assetName) && isLikelyIndependentComponent(eq.name) ? 0.35 : 0;
        const dateBonus = dGap !== null && dGap <= 90 ? 0.35 : dGap !== null && dGap <= 240 ? 0.15 : 0;
        return {
          eq,
          relevance: nameScore + compBonus + dateBonus
        };
      })
      .sort((a, b) => b.relevance - a.relevance)
      .slice(0, 6);

    // 贪心选出总价最逼近卡片原值的 2~4 台设备子集
    const chosen: MedicalEquipment[] = [];
    let runningSum = 0;
    for (const item of scoredPool) {
      const p = Number(item.eq.purchasePrice) || 0;
      if (chosen.length === 0 || runningSum + p <= cardVal * 1.18) {
        chosen.push(item.eq);
        runningSum += p;
        if (chosen.length >= 4) break;
      }
    }

    if (chosen.length >= 2) {
      const diffRatio = cardVal > 0 ? Math.abs(cardVal - runningSum) / cardVal : 1;
      const isBundleNamed = isLikelyBundleAssetName(card.assetName);
      if (diffRatio <= 0.28 || (isBundleNamed && chosen.some(c => isLikelyIndependentComponent(c.name)))) {
        const sugId = `SUG-1TON-${card.id}-${chosen.map(c => c.id).sort().join('_')}`;
        if (!ignoredIds.has(sugId)) {
          const allocMap = computeDynamicAllocation(
            cardVal,
            chosen.map(c => ({ id: c.id, price: Number(c.purchasePrice) || 0 }))
          );
          const conf = Math.min(
            93,
            Math.round(
              62 +
                (isBundleNamed ? 12 : 0) +
                (diffRatio <= 0.05 ? 18 : diffRatio <= 0.15 ? 10 : 4)
            )
          );
          const reasons: string[] = [`同科室 ${chosen.length} 台独立台账设备成组聚类`];
          if (isBundleNamed) reasons.push('财务卡片名称为成套/系统资产');
          if (diffRatio <= 0.15) reasons.push(`多机合价与卡片原值吻合度 ${Math.round((1 - diffRatio) * 100)}%`);
          if (chosen.some(c => isLikelyIndependentComponent(c.name))) {
            reasons.push('含独立注册证核心配件(如视管/探头/光源)');
          }

          suggestions.push({
            id: sugId,
            suggestionType: 'one_to_many_bundle',
            tier: 'bundle',
            confidence: conf,
            cards: [
              {
                id: card.id,
                cardNo: card.cardNo,
                assetName: card.assetName,
                model: card.model,
                sn: card.sn,
                department: card.department,
                originalValue: card.originalValue,
                accountingDate: card.accountingDate
              }
            ],
            equipments: chosen.map((c, idx) => {
              const a = allocMap.get(c.id) || { amount: 0, ratio: 0 };
              return {
                id: c.id,
                name: c.name,
                model: c.model,
                sn: c.sn,
                registrationNo: c.registrationNo,
                department: c.department,
                purchasePrice: Number(c.purchasePrice) || 0,
                purchaseDate: c.purchaseDate,
                suggestedRole:
                  idx === 0
                    ? 'primary_host'
                    : isLikelyIndependentComponent(c.name)
                    ? 'independent_component'
                    : 'accessory',
                suggestedAmount: a.amount,
                suggestedRatio: a.ratio
              };
            }),
            reasons,
            amountDiff: round2(cardVal - runningSum)
          });
        }
      }
    }
  }

  // ---------- Phase C: N:1 原值追加/升级卡片推荐 ----------
  // 条件：未匹配卡片像增购探头/升级模块，且同科室已存在一台已匹配或核心主机在名称/型号上高度吻合
  for (const card of unlinkedCards) {
    if (usedCardInSuggestion.has(card.id)) continue;
    if (!isLikelyUpgradeCard(card.assetName)) continue;

    let bestHost: MedicalEquipment | null = null;
    let bestSim = 0;
    for (const eq of equipment) {
      if (!departmentMatches(card.department, eq.department)) continue;
      const sim = Math.max(diceSimilarity(card.assetName, eq.name), diceSimilarity(card.model, eq.model));
      if (sim > bestSim) {
        bestSim = sim;
        bestHost = eq;
      }
    }

    if (bestHost && bestSim >= 0.42) {
      const sugId = `SUG-NTO1-${card.id}-${bestHost.id}`;
      if (!ignoredIds.has(sugId)) {
        const existingHostLinks = links.filter(l => l.equipmentId === bestHost!.id);
        suggestions.push({
          id: sugId,
          suggestionType: 'many_to_one_upgrade',
          tier: 'bundle',
          confidence: Math.min(90, Math.round(64 + bestSim * 28)),
          cards: [
            {
              id: card.id,
              cardNo: card.cardNo,
              assetName: card.assetName,
              model: card.model,
              sn: card.sn,
              department: card.department,
              originalValue: card.originalValue,
              accountingDate: card.accountingDate
            }
          ],
          equipments: [
            {
              id: bestHost.id,
              name: bestHost.name,
              model: bestHost.model,
              sn: bestHost.sn,
              registrationNo: bestHost.registrationNo,
              department: bestHost.department,
              purchasePrice: Number(bestHost.purchasePrice) || 0,
              purchaseDate: bestHost.purchaseDate,
              suggestedRole: 'upgrade_module',
              suggestedAmount: round2(card.originalValue),
              suggestedRatio: 100
            }
          ],
          reasons: [
            '识别为探头/模块/升级类后续建卡',
            `与同科室主机【${bestHost.name}】名称型号高度关联`,
            existingHostLinks.length > 0 ? '该主机已有主财务卡片，建议 N:1 原值合并挂接' : '建议作为升级原值卡归属主机'
          ],
          amountDiff: 0
        });
      }
    }
  }

  // 防止同一主机在 N:1 推荐中缺失 eq 引用
  void eqById;

  return suggestions.sort((a, b) => b.confidence - a.confidence);
}

export function registerFinanceFixedAssetRoutes(
  app: express.Express,
  deps: FinanceFixedAssetRoutesDeps
) {
  const {
    dataDir,
    requireRbac,
    extractRequestUser,
    getEquipment,
    setEquipment,
    getWorkOrders,
    audit
  } = deps;

  const STORE_FILE = path.join(dataDir, 'finance_fixed_assets_store.json');
  const INBOUND_STORE_FILE = path.join(dataDir, 'fixed_asset_inbound_store.json');

  let store: FinanceFixedAssetStorePayload = (() => {
    const loaded = readJsonSafe<FinanceFixedAssetStorePayload | null>(STORE_FILE, null);
    if (loaded && Array.isArray(loaded.cards) && Array.isArray(loaded.links)) {
      return {
        cards: loaded.cards,
        links: loaded.links,
        classifications: loaded.classifications || {},
        importBatches: Array.isArray(loaded.importBatches) ? loaded.importBatches : [],
        ignoredSuggestionIds: Array.isArray(loaded.ignoredSuggestionIds)
          ? loaded.ignoredSuggestionIds
          : [],
        updatedAt: loaded.updatedAt || nowStamp()
      };
    }
    const seed = buildInitialSeedStore(getEquipment());
    atomicWriteJson(STORE_FILE, seed);
    return seed;
  })();

  function saveStore() {
    store.updatedAt = nowStamp();
    atomicWriteJson(STORE_FILE, store);
  }

  /**
   * 同步关联结果到医械主台账的 financeAssetCardNo / financeVoucherNo 字段（保持既有列表与检索兼容）
   */
  function syncEquipmentPrimaryFinanceFields(affectedEquipmentIds?: Set<string>) {
    const eqList = [...getEquipment()];
    const cardById = new Map(store.cards.map(c => [c.id, c]));
    let changed = false;

    for (let i = 0; i < eqList.length; i++) {
      const eq = eqList[i];
      if (affectedEquipmentIds && !affectedEquipmentIds.has(eq.id)) continue;
      const eqLinks = store.links.filter(l => l.equipmentId === eq.id);
      if (eqLinks.length === 0) {
        if (affectedEquipmentIds && eq.financeAssetCardNo) {
          eqList[i] = { ...eq, financeAssetCardNo: undefined };
          changed = true;
        }
        continue;
      }
      // 优先选择 primary_host 关联卡片，否则取首张关联卡片
      const primaryLink =
        eqLinks.find(l => l.componentRole === 'primary_host') || eqLinks[0];
      const primaryCard = cardById.get(primaryLink.cardId);
      if (!primaryCard) continue;

      const nextCardNo =
        eqLinks.length > 1
          ? `${primaryCard.cardNo} (+${eqLinks.length - 1}卡)`
          : primaryCard.cardNo;
      const nextVoucherNo = primaryCard.voucherNo || eq.financeVoucherNo;
      if (eq.financeAssetCardNo !== nextCardNo || eq.financeVoucherNo !== nextVoucherNo) {
        eqList[i] = {
          ...eq,
          financeAssetCardNo: nextCardNo,
          financeVoucherNo: nextVoucherNo
        };
        changed = true;
      }
    }

    if (changed) {
      setEquipment(eqList);
    }
  }

  /**
   * 汇总单台医械的维修工单与历史维修成本（供 1:N 成套卡片上卷光学视管等独立组件维修费用）
   */
  function buildRepairStatsByEquipment(): Map<
    string,
    {
      count: number;
      cost: number;
      downtimeHours: number;
      lastDate?: string;
      recent: ComponentRepairRollupItem['recentRepairs'];
    }
  > {
    const map = new Map<
      string,
      {
        count: number;
        cost: number;
        downtimeHours: number;
        lastDate?: string;
        recent: ComponentRepairRollupItem['recentRepairs'];
      }
    >();

    const ensure = (eqId: string) => {
      let cur = map.get(eqId);
      if (!cur) {
        cur = { count: 0, cost: 0, downtimeHours: 0, recent: [] };
        map.set(eqId, cur);
      }
      return cur;
    };

    const workOrders = getWorkOrders();
    for (const wo of workOrders) {
      if (!wo.equipmentId) continue;
      const cur = ensure(wo.equipmentId);
      const cost =
        Number(wo.totalRepairCost || wo.estimatedOutsourceCost || wo.estimatedCost || 0) || 0;
      const downtime = Number(wo.totalDowntimeHours || 0) || 0;
      const dateStr = String(wo.reportTime || wo.repairFinishedTime || '').slice(0, 10);
      cur.count += 1;
      cur.cost = round2(cur.cost + cost);
      cur.downtimeHours = round2(cur.downtimeHours + downtime);
      if (dateStr && (!cur.lastDate || dateStr > cur.lastDate)) {
        cur.lastDate = dateStr;
      }
      cur.recent.push({
        id: wo.id,
        date: dateStr || '-',
        description: wo.faultDescription || wo.solutionDescription || '维修工单',
        cost: round2(cost),
        status: wo.status || '已记录',
        source: 'work_order'
      });
    }

    const eqList = getEquipment();
    for (const eq of eqList) {
      const hist = Array.isArray(eq.repairRecords) ? eq.repairRecords : [];
      if (hist.length === 0) continue;
      const cur = ensure(eq.id);
      const existingWoIds = new Set(cur.recent.map(r => r.id));
      for (const h of hist) {
        if (h.id && existingWoIds.has(h.id)) continue;
        const cost = Number(h.cost || 0) || 0;
        const downtime = Number(h.downtimeHours || 0) || 0;
        const dateStr = String(h.faultDate || '').slice(0, 10);
        cur.count += 1;
        cur.cost = round2(cur.cost + cost);
        cur.downtimeHours = round2(cur.downtimeHours + downtime);
        if (dateStr && (!cur.lastDate || dateStr > cur.lastDate)) {
          cur.lastDate = dateStr;
        }
        cur.recent.push({
          id: h.id || `RH-${eq.id}-${cur.count}`,
          date: dateStr || '-',
          description: h.faultDescription || '历史维修记录',
          cost: round2(cost),
          status: h.status || '已完工',
          source: 'history'
        });
      }
    }

    for (const val of map.values()) {
      val.recent.sort((a, b) => (b.date || '').localeCompare(a.date || ''));
      val.recent = val.recent.slice(0, 8);
    }

    return map;
  }

  function buildOverviewPayload(): FinanceFixedAssetOverviewPayload {
    const equipment = getEquipment();
    const eqById = new Map(equipment.map(e => [e.id, e]));
    const repairStats = buildRepairStatsByEquipment();

    // 清理指向已不存在设备的孤儿 link（保护性视图过滤）
    const validLinks = store.links.filter(l => eqById.has(l.equipmentId));
    const linksByCard = new Map<string, AssetEquipmentMappingLink[]>();
    const linksByEq = new Map<string, AssetEquipmentMappingLink[]>();

    for (const link of validLinks) {
      const cArr = linksByCard.get(link.cardId) || [];
      cArr.push(link);
      linksByCard.set(link.cardId, cArr);

      const eArr = linksByEq.get(link.equipmentId) || [];
      eArr.push(link);
      linksByEq.set(link.equipmentId, eArr);
    }

    let matchedCardCount = 0;
    let matchedOriginalValue = 0;
    let oneToOneCount = 0;
    let oneToManyBundleCount = 0;
    let manyToOneUpgradeCount = 0;
    let unbalancedBundleCount = 0;
    let bookWithoutAssetCount = 0;
    let bookWithoutAssetValue = 0;
    let totalOriginalValue = 0;
    let totalNetBookValue = 0;

    const enrichedCards: EnrichedFinanceCard[] = store.cards.map(card => {
      const cardLinks = linksByCard.get(card.id) || [];
      totalOriginalValue = round2(totalOriginalValue + (Number(card.originalValue) || 0));
      totalNetBookValue = round2(totalNetBookValue + (Number(card.netBookValue) || 0));

      const allocatedTotal = round2(
        cardLinks.reduce((s, l) => s + (Number(l.allocatedAmount) || 0), 0)
      );
      const allocationDiff = round2((Number(card.originalValue) || 0) - allocatedTotal);
      const allocationBalanced = cardLinks.length === 0 ? false : Math.abs(allocationDiff) <= 0.5;

      let effectiveRelationType: EnrichedFinanceCard['effectiveRelationType'] = 'unmatched';
      if (cardLinks.length > 1) {
        effectiveRelationType = 'one_to_many_bundle';
      } else if (cardLinks.length === 1) {
        const onlyLink = cardLinks[0];
        const eqLinksCount = (linksByEq.get(onlyLink.equipmentId) || []).length;
        effectiveRelationType =
          eqLinksCount > 1 || onlyLink.relationType === 'many_to_one_upgrade'
            ? 'many_to_one_upgrade'
            : onlyLink.relationType === 'one_to_many_bundle'
            ? 'one_to_many_bundle'
            : 'one_to_one';
      }

      const reconciliationStatus: EnrichedFinanceCard['reconciliationStatus'] =
        cardLinks.length === 0
          ? 'book_without_asset'
          : allocationBalanced
          ? 'matched_balanced'
          : 'matched_unbalanced';

      if (cardLinks.length > 0) {
        matchedCardCount += 1;
        matchedOriginalValue = round2(matchedOriginalValue + (Number(card.originalValue) || 0));
        if (effectiveRelationType === 'one_to_one') oneToOneCount += 1;
        if (effectiveRelationType === 'one_to_many_bundle') oneToManyBundleCount += 1;
        if (effectiveRelationType === 'many_to_one_upgrade') manyToOneUpgradeCount += 1;
        if (!allocationBalanced) unbalancedBundleCount += 1;
      } else {
        bookWithoutAssetCount += 1;
        bookWithoutAssetValue = round2(bookWithoutAssetValue + (Number(card.originalValue) || 0));
      }

      const componentRepairBreakdown: ComponentRepairRollupItem[] = [];
      let totalRepairCount = 0;
      let totalRepairCost = 0;
      let totalDowntimeHours = 0;

      const detailedLinks = cardLinks.map(l => {
        const eq = eqById.get(l.equipmentId)!;
        const rStat = repairStats.get(l.equipmentId);
        const rCount = rStat?.count || 0;
        const rCost = rStat?.cost || 0;
        const rDown = rStat?.downtimeHours || 0;
        totalRepairCount += rCount;
        totalRepairCost = round2(totalRepairCost + rCost);
        totalDowntimeHours = round2(totalDowntimeHours + rDown);

        componentRepairBreakdown.push({
          equipmentId: eq.id,
          equipmentName: eq.name,
          model: eq.model,
          sn: eq.sn,
          registrationNo: eq.registrationNo,
          componentRole: l.componentRole,
          allocatedAmount: l.allocatedAmount,
          allocationRatio: l.allocationRatio,
          repairCount: rCount,
          repairCostTotal: rCost,
          downtimeHoursTotal: rDown,
          lastRepairDate: rStat?.lastDate,
          recentRepairs: rStat?.recent || []
        });

        return {
          ...l,
          equipmentName: eq.name,
          equipmentModel: eq.model,
          equipmentSn: eq.sn,
          equipmentRegistrationNo: eq.registrationNo,
          equipmentDepartment: eq.department,
          equipmentStatus: eq.status,
          equipmentPurchasePrice: Number(eq.purchasePrice) || 0
        };
      });

      const repairToValueRatio =
        card.originalValue > 0 ? round2((totalRepairCost / card.originalValue) * 100) : 0;

      return {
        ...card,
        links: detailedLinks,
        reconciliationStatus,
        effectiveRelationType,
        allocatedTotal,
        allocationDiff,
        allocationBalanced,
        totalRepairCount,
        totalRepairCost,
        totalDowntimeHours,
        repairToValueRatio,
        componentRepairBreakdown
      };
    });

    const unmatchedEquipments: UnmatchedEquipmentRow[] = equipment
      .filter(eq => (linksByEq.get(eq.id) || []).length === 0)
      .map(eq => ({
        id: eq.id,
        name: eq.name,
        model: eq.model,
        sn: eq.sn,
        assetNo: eq.assetNo,
        registrationNo: eq.registrationNo,
        manufacturer: eq.manufacturer,
        department: eq.department || '未分配科室',
        location: eq.location || eq.usageLocation,
        purchasePrice: Number(eq.purchasePrice) || 0,
        purchaseDate: eq.purchaseDate,
        status: eq.status,
        assetOwnership: eq.assetOwnership,
        classification: store.classifications[eq.id]
      }));

    const assetWithoutBookExemptCount = unmatchedEquipments.filter(
      u => u.classification && u.classification.reason !== 'suspected_missing_card'
    ).length;
    const assetWithoutBookUnclassifiedCount =
      unmatchedEquipments.length - assetWithoutBookExemptCount;

    const ignoredSet = new Set(store.ignoredSuggestionIds);
    const suggestions = computeSmartSuggestions(
      store.cards,
      validLinks,
      equipment,
      store.classifications,
      ignoredSet
    );

    const kpi: FinanceReconciliationKpi = {
      totalCardCount: store.cards.length,
      totalOriginalValue,
      totalNetBookValue,
      matchedCardCount,
      matchedOriginalValue,
      cardMatchRate:
        store.cards.length > 0 ? round2((matchedCardCount / store.cards.length) * 100) : 0,
      valueMatchRate:
        totalOriginalValue > 0 ? round2((matchedOriginalValue / totalOriginalValue) * 100) : 0,
      oneToOneCount,
      oneToManyBundleCount,
      manyToOneUpgradeCount,
      unbalancedBundleCount,
      bookWithoutAssetCount,
      bookWithoutAssetValue,
      assetWithoutBookTotalCount: unmatchedEquipments.length,
      assetWithoutBookUnclassifiedCount,
      assetWithoutBookExemptCount,
      pendingSuggestionCount: suggestions.length,
      highConfidenceSuggestionCount: suggestions.filter(s => s.tier === 'high').length
    };

    return {
      kpi,
      cards: enrichedCards,
      links: validLinks,
      suggestions,
      unmatchedEquipments,
      importBatches: store.importBatches,
      ignoredSuggestionIds: store.ignoredSuggestionIds,
      updatedAt: store.updatedAt
    };
  }

  function buildEquipmentIndex(): Record<string, EquipmentFinanceIndexEntry> {
    const overview = buildOverviewPayload();
    const equipment = getEquipment();
    const cardMap = new Map(overview.cards.map(c => [c.id, c]));
    const index: Record<string, EquipmentFinanceIndexEntry> = {};

    for (const eq of equipment) {
      const eqLinks = overview.links.filter(l => l.equipmentId === eq.id);
      const cls = store.classifications[eq.id];

      if (eqLinks.length === 0) {
        index[eq.id] = {
          equipmentId: eq.id,
          reconciliationStatus:
            cls && cls.reason !== 'suspected_missing_card'
              ? 'exempt_non_fixed'
              : 'unmatched_asset_without_book',
          totalAllocatedValue: 0,
          totalCardOriginalValue: 0,
          totalCardNetValue: 0,
          cards: [],
          classification: cls
        };
        continue;
      }

      const cardsArr: EquipmentFinanceIndexEntry['cards'] = [];
      let totalAlloc = 0;
      let totalOrig = 0;
      let totalNet = 0;

      for (const link of eqLinks) {
        const card = cardMap.get(link.cardId);
        if (!card) continue;
        totalAlloc = round2(totalAlloc + link.allocatedAmount);
        totalOrig = round2(totalOrig + card.originalValue);
        totalNet = round2(totalNet + card.netBookValue);

        const siblings = card.links
          .filter(sl => sl.equipmentId !== eq.id)
          .map(sl => ({
            equipmentId: sl.equipmentId,
            name: sl.equipmentName,
            model: sl.equipmentModel,
            registrationNo: sl.equipmentRegistrationNo,
            componentRole: sl.componentRole,
            allocatedAmount: sl.allocatedAmount,
            allocationRatio: sl.allocationRatio
          }));

        cardsArr.push({
          linkId: link.id,
          cardId: card.id,
          cardNo: card.cardNo,
          assetName: card.assetName,
          voucherNo: card.voucherNo,
          accountingDate: card.accountingDate,
          originalValue: card.originalValue,
          netBookValue: card.netBookValue,
          depreciationStatus: card.depreciationStatus,
          relationType:
            card.effectiveRelationType === 'unmatched'
              ? link.relationType
              : card.effectiveRelationType,
          componentRole: link.componentRole,
          allocatedAmount: link.allocatedAmount,
          allocationRatio: link.allocationRatio,
          allocationBalanced: card.allocationBalanced,
          totalBundleRepairCost: card.totalRepairCost,
          totalBundleRepairCount: card.totalRepairCount,
          siblingEquipments: siblings
        });
      }

      const primary =
        cardsArr.find(c => c.componentRole === 'primary_host') || cardsArr[0];

      index[eq.id] = {
        equipmentId: eq.id,
        reconciliationStatus: 'matched',
        primaryCardNo: primary?.cardNo,
        totalAllocatedValue: totalAlloc,
        totalCardOriginalValue: totalOrig,
        totalCardNetValue: totalNet,
        cards: cardsArr,
        classification: cls
      };
    }

    return index;
  }

  // ==================== 1. 获取完整财务固定资产对账工作台数据 ====================
  app.get(
    '/api/finance-fixed-assets/overview',
    requireRbac(canReadFinanceLedger, '查看财务固定资产账目与对账工作台'),
    (_req, res) => {
      try {
        const data = buildOverviewPayload();
        res.json({ success: true, data });
      } catch (err: any) {
        res.status(500).json({ success: false, error: err?.message || '加载财务固定资产账目失败' });
      }
    }
  );

  // ==================== 2. 跨模块轻量索引（供医械档案详情弹窗 & 年度盘点调用） ====================
  app.get(
    '/api/finance-fixed-assets/equipment-index',
    requireRbac(canReadEquipmentFinanceIndex, '查看设备关联财务固定资产卡片状态'),
    (req, res) => {
      try {
        const equipmentId = typeof req.query.equipmentId === 'string' ? req.query.equipmentId.trim() : '';
        const index = buildEquipmentIndex();
        if (equipmentId) {
          return res.json({ success: true, data: index[equipmentId] || null });
        }
        res.json({ success: true, data: index });
      } catch (err: any) {
        res.status(500).json({ success: false, error: err?.message || '查询设备财务关联索引失败' });
      }
    }
  );

  // ==================== 3. 批量导入财务 Excel / CSV 解析结果 ====================
  app.post(
    '/api/finance-fixed-assets/import',
    requireRbac(canManageFinanceLedger, '导入财务固定资产账目报表'),
    (req, res) => {
      try {
        const user = extractRequestUser(req);
        const body = req.body || {};
        const fileName = String(body.fileName || '财务固定资产导入表.xlsx').trim().slice(0, 120);
        const importMode: 'merge_by_card_no' | 'replace_all' =
          body.importMode === 'replace_all' ? 'replace_all' : 'merge_by_card_no';
        const rows = Array.isArray(body.rows) ? body.rows : [];

        if (rows.length === 0) {
          return res.status(400).json({ success: false, error: '导入数据为空，请检查文件内容与列映射' });
        }
        if (rows.length > MAX_IMPORT_ROWS) {
          return res.status(400).json({
            success: false,
            error: `单次导入行数超过上限（最多 ${MAX_IMPORT_ROWS} 行）`
          });
        }

        const now = nowStamp();
        const batchId = `BATCH-${Date.now()}`;

        if (importMode === 'replace_all') {
          store.cards = [];
          store.links = [];
        }

        const existingByCardNo = new Map(
          store.cards.map(c => [normalizeToken(c.cardNo), c])
        );

        let insertedCount = 0;
        let updatedCount = 0;
        let skippedCount = 0;

        for (const raw of rows) {
          const cardNo = String(raw?.cardNo || '').trim().slice(0, 64);
          const assetName = String(raw?.assetName || '').trim().slice(0, 160);
          if (!cardNo || !assetName) {
            skippedCount += 1;
            continue;
          }

          const origVal = Number(raw?.originalValue);
          if (!Number.isFinite(origVal) || origVal < 0) {
            skippedCount += 1;
            continue;
          }
          const accDepRaw = Number(raw?.accumulatedDepreciation ?? 0);
          const accDep = Number.isFinite(accDepRaw) && accDepRaw >= 0 ? round2(accDepRaw) : 0;
          const netRaw =
            raw?.netBookValue !== undefined && raw?.netBookValue !== ''
              ? Number(raw.netBookValue)
              : origVal - accDep;
          const netVal = Number.isFinite(netRaw) ? Math.max(0, round2(netRaw)) : Math.max(0, round2(origVal - accDep));

          const statusRaw = String(raw?.bookStatus || 'in_use').trim();
          const bookStatus: FinanceAssetBookStatus = VALID_BOOK_STATUS.includes(
            statusRaw as FinanceAssetBookStatus
          )
            ? (statusRaw as FinanceAssetBookStatus)
            : /报废/.test(statusRaw)
            ? 'pending_scrap'
            : /处置|核销|注销/.test(statusRaw)
            ? 'disposed'
            : /闲置/.test(statusRaw)
            ? 'idle'
            : 'in_use';

          const key = normalizeToken(cardNo);
          const prev = existingByCardNo.get(key);

          if (prev) {
            const updated: FinanceFixedAssetCard = {
              ...prev,
              cardNo,
              assetName,
              model: raw?.model !== undefined ? String(raw.model || '').trim().slice(0, 120) : prev.model,
              brand: raw?.brand !== undefined ? String(raw.brand || '').trim().slice(0, 80) : prev.brand,
              manufacturer:
                raw?.manufacturer !== undefined
                  ? String(raw.manufacturer || '').trim().slice(0, 120)
                  : prev.manufacturer,
              sn: raw?.sn !== undefined ? String(raw.sn || '').trim().slice(0, 80) : prev.sn,
              gbCategoryCode:
                raw?.gbCategoryCode !== undefined
                  ? String(raw.gbCategoryCode || '').trim().slice(0, 40)
                  : prev.gbCategoryCode,
              gbCategoryName:
                raw?.gbCategoryName !== undefined
                  ? String(raw.gbCategoryName || '').trim().slice(0, 80)
                  : prev.gbCategoryName,
              originalValue: round2(origVal),
              accumulatedDepreciation: accDep,
              netBookValue: netVal,
              depreciationYears:
                raw?.depreciationYears !== undefined && Number(raw.depreciationYears) > 0
                  ? Math.min(50, Math.round(Number(raw.depreciationYears)))
                  : prev.depreciationYears,
              depreciationStatus:
                raw?.depreciationStatus !== undefined
                  ? String(raw.depreciationStatus || '').trim().slice(0, 40)
                  : prev.depreciationStatus,
              accountingDate:
                raw?.accountingDate !== undefined && String(raw.accountingDate).trim()
                  ? String(raw.accountingDate).trim().slice(0, 20)
                  : prev.accountingDate,
              department: String(raw?.department || prev.department || '未分配科室').trim().slice(0, 80),
              location:
                raw?.location !== undefined
                  ? String(raw.location || '').trim().slice(0, 120)
                  : prev.location,
              voucherNo:
                raw?.voucherNo !== undefined
                  ? String(raw.voucherNo || '').trim().slice(0, 64)
                  : prev.voucherNo,
              fundingSource:
                raw?.fundingSource !== undefined
                  ? String(raw.fundingSource || '').trim().slice(0, 40)
                  : prev.fundingSource,
              bookStatus,
              importBatchId: batchId,
              sourceType: 'excel_import',
              updatedAt: now
            };
            const idx = store.cards.findIndex(c => c.id === prev.id);
            if (idx >= 0) store.cards[idx] = updated;
            existingByCardNo.set(key, updated);
            updatedCount += 1;
          } else {
            const newCard: FinanceFixedAssetCard = {
              id: `FC-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
              cardNo,
              assetName,
              model: String(raw?.model || '').trim().slice(0, 120) || undefined,
              brand: String(raw?.brand || '').trim().slice(0, 80) || undefined,
              manufacturer: String(raw?.manufacturer || '').trim().slice(0, 120) || undefined,
              sn: String(raw?.sn || '').trim().slice(0, 80) || undefined,
              gbCategoryCode: String(raw?.gbCategoryCode || '').trim().slice(0, 40) || undefined,
              gbCategoryName: String(raw?.gbCategoryName || '').trim().slice(0, 80) || undefined,
              originalValue: round2(origVal),
              accumulatedDepreciation: accDep,
              netBookValue: netVal,
              depreciationYears:
                raw?.depreciationYears !== undefined && Number(raw.depreciationYears) > 0
                  ? Math.min(50, Math.round(Number(raw.depreciationYears)))
                  : undefined,
              depreciationStatus:
                String(raw?.depreciationStatus || '').trim().slice(0, 40) ||
                (netVal <= 0.01 && origVal > 0 ? '已提足折旧' : '正常计提'),
              accountingDate: String(raw?.accountingDate || '').trim().slice(0, 20) || undefined,
              department: String(raw?.department || '未分配科室').trim().slice(0, 80),
              location: String(raw?.location || '').trim().slice(0, 120) || undefined,
              voucherNo: String(raw?.voucherNo || '').trim().slice(0, 64) || undefined,
              fundingSource: String(raw?.fundingSource || '').trim().slice(0, 40) || undefined,
              bookStatus,
              auditResolution: 'unreviewed',
              importBatchId: batchId,
              sourceType: 'excel_import',
              createdBy: user?.name || '财务导入',
              createdAt: now,
              updatedAt: now
            };
            store.cards.unshift(newCard);
            existingByCardNo.set(key, newCard);
            insertedCount += 1;
          }
        }

        const batch: FinanceImportBatch = {
          id: batchId,
          fileName,
          importMode,
          totalRows: rows.length,
          insertedCount,
          updatedCount,
          skippedCount,
          operatorName: user?.name || '财务资产管理',
          importedAt: now
        };
        store.importBatches = [batch, ...store.importBatches].slice(0, 50);
        saveStore();
        syncEquipmentPrimaryFinanceFields();

        audit?.record({
          module: 'fixed_asset_inbound',
          action: 'IMPORT_FINANCE_LEDGER',
          entityType: 'FinanceImportBatch',
          entityId: batchId,
          entityName: fileName,
          operatorName: user?.name || '管理员',
          operatorRole: user?.role || '财务资产管理',
          summary: `导入财务固定资产报表《${fileName}》（${importMode === 'replace_all' ? '全量替换' : '按卡片号增量合并'}）：新增 ${insertedCount} 张，更新 ${updatedCount} 张，跳过异常 ${skippedCount} 行`
        });

        res.json({
          success: true,
          batch,
          data: buildOverviewPayload()
        });
      } catch (err: any) {
        res.status(500).json({ success: false, error: err?.message || '导入财务固定资产账目失败' });
      }
    }
  );

  // ==================== 4. 从既有「固定资产入库单」一键同步已入账卡片 ====================
  app.post(
    '/api/finance-fixed-assets/sync-from-inbound',
    requireRbac(canManageFinanceLedger, '从固定资产入库单同步已建卡财务卡片'),
    (req, res) => {
      try {
        const user = extractRequestUser(req);
        const inbound = readJsonSafe<{ vouchers?: FixedAssetInboundVoucher[] }>(
          INBOUND_STORE_FILE,
          { vouchers: [] }
        );
        const vouchers = (inbound.vouchers || []).filter(
          v => v.inboundStatus === 'accounted' && v.financeAssetCardNo
        );

        const now = nowStamp();
        let syncedCount = 0;
        let linkedCount = 0;
        const touchedEqIds = new Set<string>();

        for (const v of vouchers) {
          const cardNo = String(v.financeAssetCardNo || '').trim();
          if (!cardNo) continue;
          let card = store.cards.find(c => normalizeToken(c.cardNo) === normalizeToken(cardNo));
          if (!card) {
            card = {
              id: `FC-INB-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
              cardNo,
              assetName: v.equipmentName,
              model: v.model,
              manufacturer: v.manufacturer,
              sn: v.sn,
              gbCategoryCode: v.gbCategoryCode,
              gbCategoryName: v.gbCategoryName,
              originalValue: round2(v.totalAmount || v.unitPrice || 0),
              accumulatedDepreciation: 0,
              netBookValue: round2(v.totalAmount || v.unitPrice || 0),
              depreciationYears: v.depreciationYears,
              depreciationStatus: '正常计提',
              accountingDate: v.accountedAt || v.acceptanceDate || v.purchaseDate,
              department: v.department,
              location: v.usageLocation,
              voucherNo: v.accountingVoucherNo,
              fundingSource: v.fundingSource,
              bookStatus: 'in_use',
              sourceType: 'erp_inbound',
              createdBy: user?.name || '入库单同步',
              createdAt: now,
              updatedAt: now
            };
            store.cards.unshift(card);
            syncedCount += 1;
          }

          if (v.equipmentId) {
            const existsLink = store.links.some(
              l => l.cardId === card!.id && l.equipmentId === v.equipmentId
            );
            if (!existsLink) {
              store.links.push({
                id: `LINK-INB-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
                cardId: card.id,
                equipmentId: v.equipmentId,
                relationType: 'one_to_one',
                componentRole: 'primary_host',
                allocatedAmount: round2(card.originalValue),
                allocationRatio: 100,
                matchSource: 'auto_confirmed',
                confidenceScore: 100,
                matchReasons: [`由固定资产入库单 ${v.voucherNo} 自动同步建卡`],
                confirmedBy: user?.name || '入库单同步',
                confirmedAt: now
              });
              touchedEqIds.add(v.equipmentId);
              linkedCount += 1;
            }
          }
        }

        saveStore();
        syncEquipmentPrimaryFinanceFields(touchedEqIds.size > 0 ? touchedEqIds : undefined);

        res.json({
          success: true,
          syncedCount,
          linkedCount,
          data: buildOverviewPayload()
        });
      } catch (err: any) {
        res.status(500).json({ success: false, error: err?.message || '同步入库单财务卡片失败' });
      }
    }
  );

  // ==================== 5. 手工新增 / 编辑 / 删除财务卡片（含「有账无物」核查备注） ====================
  app.post(
    '/api/finance-fixed-assets/cards',
    requireRbac(canManageFinanceLedger, '手工新增财务固定资产卡片'),
    (req, res) => {
      try {
        const user = extractRequestUser(req);
        const body = req.body || {};
        const cardNo = String(body.cardNo || '').trim().slice(0, 64);
        const assetName = String(body.assetName || '').trim().slice(0, 160);
        if (!cardNo || !assetName) {
          return res.status(400).json({ success: false, error: '财务卡片号与资产名称为必填项' });
        }
        if (store.cards.some(c => normalizeToken(c.cardNo) === normalizeToken(cardNo))) {
          return res.status(409).json({ success: false, error: `财务卡片号 ${cardNo} 已存在` });
        }

        const originalValue = round2(Number(body.originalValue || 0));
        if (originalValue < 0) {
          return res.status(400).json({ success: false, error: '卡片原值不能为负数' });
        }
        const accumulatedDepreciation = Math.max(0, round2(Number(body.accumulatedDepreciation || 0)));
        const netBookValue =
          body.netBookValue !== undefined && body.netBookValue !== ''
            ? Math.max(0, round2(Number(body.netBookValue)))
            : Math.max(0, round2(originalValue - accumulatedDepreciation));

        const now = nowStamp();
        const card: FinanceFixedAssetCard = {
          id: `FC-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          cardNo,
          assetName,
          model: String(body.model || '').trim().slice(0, 120) || undefined,
          brand: String(body.brand || '').trim().slice(0, 80) || undefined,
          manufacturer: String(body.manufacturer || '').trim().slice(0, 120) || undefined,
          sn: String(body.sn || '').trim().slice(0, 80) || undefined,
          gbCategoryCode: String(body.gbCategoryCode || '').trim().slice(0, 40) || undefined,
          gbCategoryName: String(body.gbCategoryName || '').trim().slice(0, 80) || undefined,
          originalValue,
          accumulatedDepreciation,
          netBookValue,
          depreciationYears:
            body.depreciationYears !== undefined && Number(body.depreciationYears) > 0
              ? Math.min(50, Math.round(Number(body.depreciationYears)))
              : undefined,
          depreciationStatus:
            String(body.depreciationStatus || '').trim().slice(0, 40) ||
            (netBookValue <= 0.01 && originalValue > 0 ? '已提足折旧' : '正常计提'),
          accountingDate: String(body.accountingDate || '').trim().slice(0, 20) || undefined,
          department: String(body.department || '未分配科室').trim().slice(0, 80),
          location: String(body.location || '').trim().slice(0, 120) || undefined,
          voucherNo: String(body.voucherNo || '').trim().slice(0, 64) || undefined,
          fundingSource: String(body.fundingSource || '').trim().slice(0, 40) || undefined,
          bookStatus: VALID_BOOK_STATUS.includes(body.bookStatus) ? body.bookStatus : 'in_use',
          auditResolution: VALID_AUDIT_RES.includes(body.auditResolution)
            ? body.auditResolution
            : 'unreviewed',
          auditNote: String(body.auditNote || '').trim().slice(0, 300) || undefined,
          sourceType: 'manual',
          createdBy: user?.name || '财务资产管理',
          createdAt: now,
          updatedAt: now
        };

        store.cards.unshift(card);
        saveStore();

        audit?.record({
          module: 'fixed_asset_inbound',
          action: 'CREATE_FINANCE_CARD',
          entityType: 'FinanceFixedAssetCard',
          entityId: card.cardNo,
          entityName: card.assetName,
          operatorName: user?.name || '管理员',
          operatorRole: user?.role || '财务资产管理',
          summary: `手工新增财务固定资产卡片 ${card.cardNo}（${card.assetName}，原值 ¥${card.originalValue.toLocaleString()}）`
        });

        res.json({ success: true, card, data: buildOverviewPayload() });
      } catch (err: any) {
        res.status(500).json({ success: false, error: err?.message || '新增财务卡片失败' });
      }
    }
  );

  app.put(
    '/api/finance-fixed-assets/cards/:id',
    requireRbac(canManageFinanceLedger, '修改财务固定资产卡片或核查状态'),
    (req, res) => {
      try {
        const user = extractRequestUser(req);
        const { id } = req.params;
        const idx = store.cards.findIndex(c => c.id === id);
        if (idx < 0) {
          return res.status(404).json({ success: false, error: '未找到指定财务资产卡片' });
        }
        const prev = store.cards[idx];
        const body = req.body || {};

        const nextCardNo =
          body.cardNo !== undefined ? String(body.cardNo).trim().slice(0, 64) : prev.cardNo;
        if (!nextCardNo) {
          return res.status(400).json({ success: false, error: '财务卡片号不能为空' });
        }
        if (
          normalizeToken(nextCardNo) !== normalizeToken(prev.cardNo) &&
          store.cards.some(c => c.id !== id && normalizeToken(c.cardNo) === normalizeToken(nextCardNo))
        ) {
          return res.status(409).json({ success: false, error: `财务卡片号 ${nextCardNo} 已被占用` });
        }

        const nextOriginalValue =
          body.originalValue !== undefined ? round2(Number(body.originalValue)) : prev.originalValue;
        if (nextOriginalValue < 0) {
          return res.status(400).json({ success: false, error: '卡片原值不能为负数' });
        }
        const nextAccDep =
          body.accumulatedDepreciation !== undefined
            ? Math.max(0, round2(Number(body.accumulatedDepreciation)))
            : prev.accumulatedDepreciation;
        const nextNetVal =
          body.netBookValue !== undefined
            ? Math.max(0, round2(Number(body.netBookValue)))
            : prev.netBookValue;

        const updated: FinanceFixedAssetCard = {
          ...prev,
          cardNo: nextCardNo,
          assetName:
            body.assetName !== undefined
              ? String(body.assetName).trim().slice(0, 160) || prev.assetName
              : prev.assetName,
          model: body.model !== undefined ? String(body.model).trim().slice(0, 120) : prev.model,
          brand: body.brand !== undefined ? String(body.brand).trim().slice(0, 80) : prev.brand,
          manufacturer:
            body.manufacturer !== undefined
              ? String(body.manufacturer).trim().slice(0, 120)
              : prev.manufacturer,
          sn: body.sn !== undefined ? String(body.sn).trim().slice(0, 80) : prev.sn,
          originalValue: nextOriginalValue,
          accumulatedDepreciation: nextAccDep,
          netBookValue: nextNetVal,
          depreciationYears:
            body.depreciationYears !== undefined && Number(body.depreciationYears) > 0
              ? Math.min(50, Math.round(Number(body.depreciationYears)))
              : prev.depreciationYears,
          depreciationStatus:
            body.depreciationStatus !== undefined
              ? String(body.depreciationStatus).trim().slice(0, 40)
              : prev.depreciationStatus,
          accountingDate:
            body.accountingDate !== undefined
              ? String(body.accountingDate).trim().slice(0, 20)
              : prev.accountingDate,
          department:
            body.department !== undefined
              ? String(body.department).trim().slice(0, 80) || prev.department
              : prev.department,
          location:
            body.location !== undefined ? String(body.location).trim().slice(0, 120) : prev.location,
          voucherNo:
            body.voucherNo !== undefined ? String(body.voucherNo).trim().slice(0, 64) : prev.voucherNo,
          fundingSource:
            body.fundingSource !== undefined
              ? String(body.fundingSource).trim().slice(0, 40)
              : prev.fundingSource,
          bookStatus: VALID_BOOK_STATUS.includes(body.bookStatus) ? body.bookStatus : prev.bookStatus,
          auditResolution: VALID_AUDIT_RES.includes(body.auditResolution)
            ? body.auditResolution
            : prev.auditResolution,
          auditNote:
            body.auditNote !== undefined ? String(body.auditNote).trim().slice(0, 300) : prev.auditNote,
          updatedAt: nowStamp()
        };

        store.cards[idx] = updated;
        saveStore();

        const linkedEqIds = new Set(
          store.links.filter(l => l.cardId === id).map(l => l.equipmentId)
        );
        if (linkedEqIds.size > 0) {
          syncEquipmentPrimaryFinanceFields(linkedEqIds);
        }

        audit?.record({
          module: 'fixed_asset_inbound',
          action: 'UPDATE_FINANCE_CARD',
          entityType: 'FinanceFixedAssetCard',
          entityId: updated.cardNo,
          entityName: updated.assetName,
          operatorName: user?.name || '管理员',
          operatorRole: user?.role || '财务资产管理',
          summary: `更新财务卡片 ${updated.cardNo}（状态：${updated.bookStatus}，核查结论：${updated.auditResolution || '未变更'}）`
        });

        res.json({ success: true, card: updated, data: buildOverviewPayload() });
      } catch (err: any) {
        res.status(500).json({ success: false, error: err?.message || '更新财务卡片失败' });
      }
    }
  );

  app.delete(
    '/api/finance-fixed-assets/cards/:id',
    requireRbac(canManageFinanceLedger, '删除财务固定资产卡片'),
    (req, res) => {
      try {
        const user = extractRequestUser(req);
        const { id } = req.params;
        const target = store.cards.find(c => c.id === id);
        if (!target) {
          return res.status(404).json({ success: false, error: '未找到指定财务卡片' });
        }
        const affectedEqIds = new Set(
          store.links.filter(l => l.cardId === id).map(l => l.equipmentId)
        );
        store.cards = store.cards.filter(c => c.id !== id);
        store.links = store.links.filter(l => l.cardId !== id);
        saveStore();
        if (affectedEqIds.size > 0) {
          syncEquipmentPrimaryFinanceFields(affectedEqIds);
        }

        audit?.record({
          module: 'fixed_asset_inbound',
          action: 'DELETE_FINANCE_CARD',
          entityType: 'FinanceFixedAssetCard',
          entityId: target.cardNo,
          entityName: target.assetName,
          operatorName: user?.name || '管理员',
          operatorRole: user?.role || '财务资产管理',
          summary: `删除财务固定资产卡片 ${target.cardNo}（${target.assetName}）并同步解除 ${affectedEqIds.size} 条关联`
        });

        res.json({ success: true, data: buildOverviewPayload() });
      } catch (err: any) {
        res.status(500).json({ success: false, error: err?.message || '删除财务卡片失败' });
      }
    }
  );

  // ==================== 6. 建立或批量确认多对多账实关联（1:1 / 1:N / N:1） ====================
  app.post(
    '/api/finance-fixed-assets/mappings',
    requireRbac(canManageFinanceLedger, '建立或确认财务卡片与医械台账关联'),
    (req, res) => {
      try {
        const user = extractRequestUser(req);
        const body = req.body || {};
        const items: Array<{
          cardId: string;
          equipmentId: string;
          relationType?: AssetMappingRelationType;
          componentRole?: AssetComponentRole;
          allocatedAmount?: number;
          allocationRatio?: number;
          matchSource?: 'auto_confirmed' | 'manual';
          confidenceScore?: number;
          matchReasons?: string[];
          remark?: string;
        }> = Array.isArray(body.items) ? body.items : [body];

        if (items.length === 0) {
          return res.status(400).json({ success: false, error: '请提供至少一条关联项' });
        }

        const equipment = getEquipment();
        const eqById = new Map(equipment.map(e => [e.id, e]));
        const cardById = new Map(store.cards.map(c => [c.id, c]));
        const now = nowStamp();
        const touchedEqIds = new Set<string>();
        let createdCount = 0;

        for (const item of items) {
          const cardId = String(item?.cardId || '').trim();
          const equipmentId = String(item?.equipmentId || '').trim();
          const card = cardById.get(cardId);
          const eq = eqById.get(equipmentId);
          if (!card || !eq) continue;

          const existingIdx = store.links.findIndex(
            l => l.cardId === cardId && l.equipmentId === equipmentId
          );

          const relationType: AssetMappingRelationType = VALID_RELATION_TYPES.includes(
            item.relationType as AssetMappingRelationType
          )
            ? (item.relationType as AssetMappingRelationType)
            : 'one_to_one';

          const componentRole: AssetComponentRole = VALID_COMPONENT_ROLES.includes(
            item.componentRole as AssetComponentRole
          )
            ? (item.componentRole as AssetComponentRole)
            : relationType === 'many_to_one_upgrade'
            ? 'upgrade_module'
            : 'primary_host';

          const allocatedAmount =
            item.allocatedAmount !== undefined && Number.isFinite(Number(item.allocatedAmount))
              ? Math.max(0, round2(Number(item.allocatedAmount)))
              : round2(card.originalValue);

          const allocationRatio =
            item.allocationRatio !== undefined && Number.isFinite(Number(item.allocationRatio))
              ? Math.max(0, Math.min(100, round2(Number(item.allocationRatio))))
              : card.originalValue > 0
              ? Math.min(100, round2((allocatedAmount / card.originalValue) * 100))
              : 100;

          const record: AssetEquipmentMappingLink = {
            id:
              existingIdx >= 0
                ? store.links[existingIdx].id
                : `LINK-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            cardId,
            equipmentId,
            relationType,
            componentRole,
            allocatedAmount,
            allocationRatio,
            matchSource: item.matchSource === 'auto_confirmed' ? 'auto_confirmed' : 'manual',
            confidenceScore:
              item.confidenceScore !== undefined ? Number(item.confidenceScore) : undefined,
            matchReasons: Array.isArray(item.matchReasons)
              ? item.matchReasons.map(r => String(r).slice(0, 80)).slice(0, 6)
              : undefined,
            remark: item.remark ? String(item.remark).trim().slice(0, 200) : undefined,
            confirmedBy: user?.name || '财务/设备对账',
            confirmedAt: now
          };

          if (existingIdx >= 0) {
            store.links[existingIdx] = record;
          } else {
            store.links.push(record);
            createdCount += 1;
          }

          // 若此前标记了非固资分类，成功匹配后自动清除豁免分类
          if (store.classifications[equipmentId]) {
            delete store.classifications[equipmentId];
          }
          touchedEqIds.add(equipmentId);
        }

        saveStore();
        syncEquipmentPrimaryFinanceFields(touchedEqIds);

        audit?.record({
          module: 'fixed_asset_inbound',
          action: 'CONFIRM_ASSET_MAPPINGS',
          entityType: 'AssetEquipmentMappingLink',
          entityId: `MAP-${Date.now()}`,
          entityName: `确认 ${items.length} 条账实关联`,
          operatorName: user?.name || '管理员',
          operatorRole: user?.role || '财务/设备对账',
          summary: `建立/更新 ${items.length} 条财务卡片与医械台账关联（新增 ${createdCount} 条）`
        });

        res.json({ success: true, createdCount, data: buildOverviewPayload() });
      } catch (err: any) {
        res.status(500).json({ success: false, error: err?.message || '保存账实关联失败' });
      }
    }
  );

  // ==================== 7. 成套资产拆分与原值分摊配置（按卡片整体保存并守恒校验） ====================
  app.put(
    '/api/finance-fixed-assets/cards/:cardId/allocations',
    requireRbac(canManageFinanceLedger, '调整成套固定资产拆分明细与原值分摊'),
    (req, res) => {
      try {
        const user = extractRequestUser(req);
        const { cardId } = req.params;
        const card = store.cards.find(c => c.id === cardId);
        if (!card) {
          return res.status(404).json({ success: false, error: '未找到指定财务固定资产卡片' });
        }

        const allocations: Array<{
          equipmentId: string;
          componentRole: AssetComponentRole;
          allocatedAmount: number;
          allocationRatio: number;
          remark?: string;
        }> = Array.isArray(req.body?.allocations) ? req.body.allocations : [];

        const eqById = new Map(getEquipment().map(e => [e.id, e]));
        const seenEq = new Set<string>();
        let sumAmount = 0;

        for (const a of allocations) {
          const eqId = String(a?.equipmentId || '').trim();
          if (!eqId || !eqById.has(eqId)) {
            return res.status(400).json({ success: false, error: `存在无效的医械台账 ID：${eqId}` });
          }
          if (seenEq.has(eqId)) {
            return res.status(400).json({ success: false, error: '同一财务卡片下不能重复关联同一台设备' });
          }
          seenEq.add(eqId);
          const amt = round2(Number(a.allocatedAmount));
          if (!Number.isFinite(amt) || amt < 0) {
            return res.status(400).json({ success: false, error: '分摊金额必须为非负数值' });
          }
          sumAmount = round2(sumAmount + amt);
        }

        // 防止分摊超额（允许 0.50 元四舍五入尾差，但明确阻止超额）
        if (allocations.length > 0 && card.originalValue > 0 && sumAmount > card.originalValue + 0.5) {
          return res.status(400).json({
            success: false,
            error: `分摊合计（¥${sumAmount.toLocaleString()}）超出卡片原值（¥${card.originalValue.toLocaleString()}），请调整后保存`
          });
        }

        const prevLinks = store.links.filter(l => l.cardId === cardId);
        const touchedEqIds = new Set<string>([
          ...prevLinks.map(l => l.equipmentId),
          ...Array.from(seenEq)
        ]);

        const now = nowStamp();
        const nextRelationType: AssetMappingRelationType =
          allocations.length > 1
            ? 'one_to_many_bundle'
            : allocations.length === 1
            ? store.links.some(
                l => l.cardId !== cardId && l.equipmentId === allocations[0].equipmentId
              )
              ? 'many_to_one_upgrade'
              : 'one_to_one'
            : 'one_to_one';

        store.links = store.links.filter(l => l.cardId !== cardId);

        for (const a of allocations) {
          const role: AssetComponentRole = VALID_COMPONENT_ROLES.includes(a.componentRole)
            ? a.componentRole
            : 'independent_component';
          const amt = round2(Number(a.allocatedAmount));
          const ratio =
            card.originalValue > 0
              ? round2((amt / card.originalValue) * 100)
              : round2(Number(a.allocationRatio || 0));

          store.links.push({
            id: `LINK-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            cardId,
            equipmentId: a.equipmentId,
            relationType: nextRelationType,
            componentRole: role,
            allocatedAmount: amt,
            allocationRatio: Math.max(0, Math.min(100, ratio)),
            matchSource: 'manual',
            remark: a.remark ? String(a.remark).trim().slice(0, 200) : undefined,
            confirmedBy: user?.name || '财务/设备对账',
            confirmedAt: now
          });

          if (store.classifications[a.equipmentId]) {
            delete store.classifications[a.equipmentId];
          }
        }

        saveStore();
        syncEquipmentPrimaryFinanceFields(touchedEqIds);

        audit?.record({
          module: 'fixed_asset_inbound',
          action: 'SAVE_BUNDLE_ALLOCATIONS',
          entityType: 'FinanceFixedAssetCard',
          entityId: card.cardNo,
          entityName: card.assetName,
          operatorName: user?.name || '管理员',
          operatorRole: user?.role || '财务/设备对账',
          summary: `保存卡片 ${card.cardNo} 拆分与原值分摊：关联 ${allocations.length} 台设备，合计分摊 ¥${sumAmount.toLocaleString()} / 卡片原值 ¥${card.originalValue.toLocaleString()}`
        });

        res.json({ success: true, data: buildOverviewPayload() });
      } catch (err: any) {
        res.status(500).json({ success: false, error: err?.message || '保存分摊配置失败' });
      }
    }
  );

  // ==================== 8. 解除单条账实关联 ====================
  app.delete(
    '/api/finance-fixed-assets/mappings/:linkId',
    requireRbac(canManageFinanceLedger, '解除财务卡片与医械台账关联'),
    (req, res) => {
      try {
        const user = extractRequestUser(req);
        const { linkId } = req.params;
        const target = store.links.find(l => l.id === linkId);
        if (!target) {
          return res.status(404).json({ success: false, error: '未找到指定关联记录' });
        }
        store.links = store.links.filter(l => l.id !== linkId);
        saveStore();
        syncEquipmentPrimaryFinanceFields(new Set([target.equipmentId]));

        audit?.record({
          module: 'fixed_asset_inbound',
          action: 'UNLINK_ASSET_MAPPING',
          entityType: 'AssetEquipmentMappingLink',
          entityId: linkId,
          entityName: `${target.cardId} <-> ${target.equipmentId}`,
          operatorName: user?.name || '管理员',
          operatorRole: user?.role || '财务/设备对账',
          summary: `解除财务卡片与医械台账关联（设备ID: ${target.equipmentId}）`
        });

        res.json({ success: true, data: buildOverviewPayload() });
      } catch (err: any) {
        res.status(500).json({ success: false, error: err?.message || '解除关联失败' });
      }
    }
  );

  // ==================== 9. 忽略或重置智能匹配推荐 ====================
  app.post(
    '/api/finance-fixed-assets/suggestions/ignore',
    requireRbac(canManageFinanceLedger, '忽略智能匹配推荐项'),
    (req, res) => {
      const suggestionId = String(req.body?.suggestionId || '').trim();
      if (!suggestionId) {
        return res.status(400).json({ success: false, error: '缺少推荐项 ID' });
      }
      if (!store.ignoredSuggestionIds.includes(suggestionId)) {
        store.ignoredSuggestionIds.push(suggestionId);
        saveStore();
      }
      res.json({ success: true, data: buildOverviewPayload() });
    }
  );

  app.delete(
    '/api/finance-fixed-assets/suggestions/ignore',
    requireRbac(canManageFinanceLedger, '恢复全部已忽略的智能匹配推荐'),
    (_req, res) => {
      store.ignoredSuggestionIds = [];
      saveStore();
      res.json({ success: true, data: buildOverviewPayload() });
    }
  );

  // ==================== 10. 「有物无账」非固定资产合规标定（支持批量） ====================
  app.post(
    '/api/finance-fixed-assets/classifications',
    requireRbac(canManageFinanceLedger, '标定有物无账设备的非固定资产合规分类'),
    (req, res) => {
      try {
        const user = extractRequestUser(req);
        const body = req.body || {};
        const equipmentIds: string[] = Array.isArray(body.equipmentIds)
          ? body.equipmentIds.map((x: unknown) => String(x || '').trim()).filter(Boolean)
          : body.equipmentId
          ? [String(body.equipmentId).trim()]
          : [];
        const reason = String(body.reason || '').trim() as NonFixedAssetReason;
        const note = String(body.note || '').trim().slice(0, 300);

        if (equipmentIds.length === 0) {
          return res.status(400).json({ success: false, error: '请选择至少一台医械设备' });
        }
        if (!VALID_NON_FIXED_REASONS.includes(reason)) {
          return res.status(400).json({ success: false, error: '非固定资产分类原因无效' });
        }

        const now = nowStamp();
        for (const eqId of equipmentIds) {
          store.classifications[eqId] = {
            equipmentId: eqId,
            reason,
            note: note || undefined,
            updatedBy: user?.name || '财务/设备对账',
            updatedAt: now
          };
        }
        saveStore();

        audit?.record({
          module: 'fixed_asset_inbound',
          action: 'CLASSIFY_NON_FIXED_ASSET',
          entityType: 'NonFixedAssetClassification',
          entityId: equipmentIds.slice(0, 3).join(','),
          entityName: `${equipmentIds.length} 台未入固资台账设备`,
          operatorName: user?.name || '管理员',
          operatorRole: user?.role || '财务/设备对账',
          summary: `批量标定 ${equipmentIds.length} 台「有物无账」设备分类为 ${reason}${note ? `（备注：${note}）` : ''}`
        });

        res.json({ success: true, data: buildOverviewPayload() });
      } catch (err: any) {
        res.status(500).json({ success: false, error: err?.message || '保存非固资标定失败' });
      }
    }
  );

  app.delete(
    '/api/finance-fixed-assets/classifications/:equipmentId',
    requireRbac(canManageFinanceLedger, '撤销设备的非固资分类标定'),
    (req, res) => {
      const { equipmentId } = req.params;
      if (store.classifications[equipmentId]) {
        delete store.classifications[equipmentId];
        saveStore();
      }
      res.json({ success: true, data: buildOverviewPayload() });
    }
  );

  // ==================== 11. 从「有账无物」财务卡片一键补建医械档案草稿并完成 1:1 关联 ====================
  app.post(
    '/api/finance-fixed-assets/cards/:cardId/create-equipment-draft',
    requireRbac(canManageFinanceLedger, '从有账无物财务卡片补建医械档案并自动关联'),
    (req, res) => {
      try {
        const user = extractRequestUser(req);
        const { cardId } = req.params;
        const card = store.cards.find(c => c.id === cardId);
        if (!card) {
          return res.status(404).json({ success: false, error: '未找到指定财务资产卡片' });
        }

        const now = nowStamp();
        const today = new Date().toISOString().slice(0, 10);
        const newEqId = `EQ-FA-${Date.now().toString().slice(-6)}`;
        const initialEqStatus =
          card.bookStatus === 'pending_scrap' || card.bookStatus === 'disposed'
            ? '停用/报废'
            : '正常运行';
        const newEquipment: MedicalEquipment = {
          id: newEqId,
          assetNo: card.cardNo,
          financeAssetCardNo: card.cardNo,
          financeVoucherNo: card.voucherNo,
          name: card.assetName,
          model: card.model || '待补充型号',
          manufacturer: card.manufacturer || card.brand || '待补充厂商',
          sn: card.sn || `SN-${card.cardNo}`,
          department: card.department || '待确认科室',
          location: card.location || card.department || '待现场核实位置',
          status: initialEqStatus,
          purchaseDate: card.accountingDate || today,
          enableDate: card.accountingDate || today,
          warrantyUntil: '',
          purchasePrice: round2(card.originalValue),
          category: card.gbCategoryName || '专业医疗设备',
          lastMaintenanceDate: '',
          nextMaintenanceDate: '',
          assetOwnership: '医院自有',
          registrationNo: '待补录药监注册证号',
          repairCount: 0,
          repairRecords: [],
          statusLogs: [
            {
              id: `LOG-DRAFT-${Date.now()}`,
              equipmentId: newEqId,
              oldStatus: initialEqStatus,
              newStatus: initialEqStatus,
              reason: `由财务固定资产卡片 ${card.cardNo}（有账无物差异池）一键补建医械档案草稿，请补充注册证与现场照片`,
              operator: user?.name || '财务/设备对账',
              timestamp: now
            }
          ]
        };

        const eqList = [newEquipment, ...getEquipment()];
        setEquipment(eqList);

        store.links.push({
          id: `LINK-DRAFT-${Date.now()}`,
          cardId: card.id,
          equipmentId: newEqId,
          relationType: 'one_to_one',
          componentRole: 'primary_host',
          allocatedAmount: round2(card.originalValue),
          allocationRatio: 100,
          matchSource: 'manual',
          matchReasons: ['由有账无物卡片一键补建医械档案并自动平账'],
          confirmedBy: user?.name || '财务/设备对账',
          confirmedAt: now
        });

        card.auditResolution = 'resolved_manual';
        card.auditNote = `${card.auditNote ? `${card.auditNote}；` : ''}已补建医械台账 ${newEqId} 完成平账`;
        card.updatedAt = now;
        saveStore();

        audit?.record({
          module: 'fixed_asset_inbound',
          action: 'CREATE_EQUIPMENT_FROM_FINANCE_CARD',
          entityType: 'MedicalEquipment',
          entityId: newEqId,
          entityName: newEquipment.name,
          operatorName: user?.name || '管理员',
          operatorRole: user?.role || '财务/设备对账',
          summary: `从「有账无物」财务卡片 ${card.cardNo} 补建医械档案草稿 ${newEqId} 并自动建立 1:1 关联`
        });

        res.json({
          success: true,
          equipment: newEquipment,
          data: buildOverviewPayload()
        });
      } catch (err: any) {
        res.status(500).json({ success: false, error: err?.message || '补建医械档案失败' });
      }
    }
  );
}
