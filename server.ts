import express from 'express';
import path from 'path';
import fs from 'fs';
import zlib from 'zlib';
import crypto from 'crypto';
import mysql from 'mysql2/promise';
import { createServer as createViteServer } from 'vite';
import { GoogleGenAI, Type } from '@google/genai';
import { INITIAL_EQUIPMENT } from './src/mockData';
import { MedicalEquipment, RepairRecord, StatusLog, EquipmentStatus, MetrologyCatalogueItem, NmpaCategoryMasterItem, StaffPersonMaster, CaoliaoCategoryMappingRule, CaoliaoSyncConfig, LaminarFilterStageKey, LaminarTopologyRoom, LaminarUnitRole, TerminalAssetRecord, TerminalDeviceType, TerminalStatus, TerminalActiveLoan, TerminalCirculationLog } from './src/types';
import { enrichEquipmentWithMasterData, DEFAULT_STAFF } from './src/utils/masterData';
import { batchAssignPureNumericInternalNos } from './src/utils/internalNoGenerator';
import { DEFAULT_METROLOGY_CATALOGUE, reclassifyEquipmentListByPolicy, matchEquipmentToMetrologyCatalogue } from './src/utils/metrologyCatalogueData';
import { DEFAULT_NMPA_CATEGORY_MASTER } from './src/utils/nmpaCategoryData';
import { resolveMainCategory, resolveLevel1Category, resolveLevel2Category } from './src/utils/categoryFormatter';
import {
  buildPresetOperatingRoomLaminarUnits,
  buildPresetLaminarTopologyRooms,
  upgradeLegacyLaminarEquipmentIfNeeded,
  buildUnitCoverageMap,
  createDefaultLaminarConfig,
  deriveLaminarTopologyRooms,
  getLaminarUnitRole,
  applyLaminarFilterReplacement,
  isNonMedicalSpecialEquipment
} from './src/utils/laminarFilterUtils';
import { generateLocalRuleBasedDiagnosis, generateLocalPmPlan, AiStructuredDiagnosticResult } from './src/utils/aiBiomedicalEngine';
import { generateLocalDimensionAnalysis, generateLocalBatchFleetAnalysis } from './src/utils/aiDimensionEngine';
import { INITIAL_ADVERSE_EVENTS } from './src/utils/adverseEventData';
import { AdverseEventRecord } from './src/types/adverseEventTypes';
import { DedicatedConsumableMaster, HostConsumableBindingRecord, BatchRecallAlert } from './src/types/udiTypes';
import { DEFAULT_DEDICATED_CONSUMABLES, INITIAL_HOST_CONSUMABLE_BINDINGS, INITIAL_BATCH_RECALL_ALERTS } from './src/utils/udiData';
import { parseUdiBarcode, verifyConsumableHostCompatibility } from './src/utils/udiParser';
import { 
  DEFAULT_SMART_MANAGEMENT_METRICS, 
  INITIAL_HIS_PACS_RECORDS, 
  DEFAULT_FLOOR_TOPOLOGY, 
  PRESET_EMERGENCY_SCENARIOS 
} from './src/utils/smartManagementData';
import { SmartManagementRatingMetric, HisPacsLinkageRecord, FloorSpaceTopology, HospitalNotice, NoticeReadReceipt } from './src/types';
import { DEFAULT_SEED_NOTICES } from './src/utils/noticeUtils';
import { HOSPITAL_PROJECTS_FULL_LEDGER } from './src/utils/hospitalProjectsFullData';
import { HospitalProjectRecord } from './src/types/hospitalProjectLedgerTypes';
import { ApprovalApplication } from './src/types/approvalTypes';
import { BiddingProject } from './src/types/vendorCollaborationTypes';
import { INITIAL_APPROVAL_APPLICATIONS } from './src/utils/approvalMockData';
import { extractChineseEInvoiceFromPdfBuffer } from './src/utils/chineseEInvoicePdfParser';
import { INITIAL_BIDDING_PROJECTS } from './src/utils/vendorBiddingAndDocsData';
import {
  resolveCaoliaoV2ApiKey,
  maskSecretValue,
  isMaskedSecret,
  isRealCaoliaoV2Key,
  isNumericCaoliaoId,
  getCaoliaoV2Status,
  getTemplateSchemaCached,
  prevalidateEquipmentCodes,
  createEquipmentCodesBatch,
  previewCaoliaoLabels,
  exportCaoliaoLabels,
  listCaoliaoCreateTargets,
  listCaoliaoTemplateSubcodes,
  getCaoliaoSubcodeDetail,
  TERMINAL_CAOLIAO_TEMPLATE_ID,
  TERMINAL_CAOLIAO_TEMPLATE_NAME,
  inferTerminalDeviceType,
  inferTerminalManufacturer,
  prevalidateTerminalCodes,
  createTerminalCodesBatch,
  fetchAllCaoliaoTerminals,
  updateCaoliaoTerminalSubcode,
  pushMembersToCaoliaoV1,
  listCaoliaoFormsV2,
  getCaoliaoFormTemplateV2,
  createCaoliaoDispatchFormV2,
  fetchCaoliaoFormRecordsV2,
  DISPATCH_NOTIFY_FORM_FIELDS
} from './server/caoliaoOpenApiV2';
import {
  CaoliaoWritebackStore,
  mergeWritebackPolicy,
  mergeScenarioRoutes,
  buildOpenApiCapabilitySnapshot,
  buildApprovalWritebackInput,
  buildWorkOrderWritebackInput
} from './server/caoliaoWritebackEngine';
import {
  CaoliaoMemberStore,
  CHANNEL_LABEL_MAP,
  formatAtMentionLine,
  isValidMainlandMobile,
  normalizeMobilePhone
} from './server/caoliaoMemberStore';
import { registerCorePersistenceRoutes } from './server/corePersistenceRoutes';
import { registerMasterDataRoutes } from './server/masterDataRoutes';
import { registerUdiAndSmartRoutes } from './server/udiAndSmartRoutes';
import { registerRegulatoryRoutes } from './server/regulatoryRoutes';
import { registerAiRoutes } from './server/aiRoutes';
import { registerBackupRoutes } from './server/backupRoutes';
import { registerTerminalRoutes } from './server/terminalRoutes';
import { registerContractInvoiceRoutes } from './server/contractInvoiceRoutes';
import { registerGovernanceRoutes } from './server/governanceRoutes';
import { registerLifecycleLoopRoutes } from './server/lifecycleLoopRoutes';
import { registerFixedAssetInboundRoutes } from './server/fixedAssetInboundRoutes';
import { registerFinanceFixedAssetRoutes } from './server/financeFixedAssetRoutes';
import { registerVisualRecognitionRoutes } from './server/visualRecognitionRoutes';
import { registerSmartIntakeRoutes } from './server/smartIntakeRoutes';
import { registerSystemKeysOverviewRoutes } from './server/systemKeysOverviewRoutes';
import { registerStocktakeRoutes } from './server/stocktakeRoutes';
import { createBusinessAuditEngine } from './server/businessAuditEngine';
import { registerEnterpriseExtensionRoutes } from './server/enterpriseExtensionRoutes';
import { registerRadiationSafetyRoutes } from './server/radiationSafetyRoutes';
import { registerEquipmentRoutes } from './server/equipmentRoutes';
import { registerWorkOrderRoutes } from './server/workOrderRoutes';
import { registerCaoliaoOpenApiRoutes } from './server/caoliaoOpenApiRoutes';
import { registerCaoliaoRdsRoutes, parseCaoliaoMediaUrls } from './server/caoliaoRdsRoutes';
import { registerAuthRoutes } from './server/authRoutes';
import { createAuthSessionEngine } from './server/authSessionEngine';
import {
  yuanToFen,
  fenToYuan,
  fenToYuanString,
  multiplyYuanByQtyExact,
  splitTaxInclusiveExact
} from './src/utils/moneyPrecision';
import type {
  CaoliaoDispatchNotifyConfig,
  CaoliaoDispatchNotifyLog,
  CaoliaoDispatchNotifyRecipient,
  CaoliaoNotificationChannel
} from './src/types/caoliaoMemberTypes';
import type {
  CaoliaoWritebackScenario,
  CaoliaoWritebackMode,
  CaoliaoWritebackStatus
} from './src/types/caoliaoBidirectionalTypes';
import {
  buildProjectRecordFromWorkOrder,
  evaluateProjectAuditCompliance,
  evaluateWorkOrderAuditGate,
  isWorkOrderPaid,
  resolveProcurementMode,
  PROCUREMENT_MODE_META
} from './src/utils/complianceAuditEngine';
import {
  ProcurementContractRecord,
  ProcurementInvoiceRecord
} from './src/types/contractInvoiceTypes';
import {
  RegulatoryPlatform,
  RegulatoryDocument,
  PlatformAccessLog
} from './src/types/regulatoryPlatformTypes';
import {
  INITIAL_REGULATORY_PLATFORMS,
  INITIAL_REGULATORY_DOCS,
  INITIAL_ACCESS_LOGS
} from './src/utils/regulatoryPlatformData';
import {
  SEED_CONTRACT_LINKED_PROJECTS,
  INITIAL_PROCUREMENT_CONTRACTS,
  INITIAL_PROCUREMENT_INVOICES,
  evaluateProjectForContractInvoice,
  computeContractWithStats,
  validateInvoiceIntegrity,
  buildProjectClosureSummaries,
  amountToChineseCurrency,
  normalizeInvoiceNumber
} from './src/utils/contractInvoiceEngine';
import {
  UserIdentityLike,
  ROLE_ARCHETYPE_LABELS,
  resolveRoleArchetype,
  canDispatchWorkOrderByPolicy,
  canPreDispatchWorkOrderByPolicy,
  canParticipateDispatchDiscussionByPolicy,
  canExecuteFieldRepairByPolicy,
  canClinicalAcceptWorkOrderByPolicy,
  canAddEquipmentByPolicy,
  canEditEquipmentByPolicy,
  canDeleteOrScrapEquipmentByPolicy,
  canChangeEquipmentStatusByPolicy,
  canManageMasterDataByPolicy,
  canManageSystemOpsByPolicy,
  canBroadcastNoticeByPolicy,
  canViewProjectLedgerByPolicy,
  canOperateProjectLedgerByPolicy
} from './src/utils/rbacPolicy';

// Persistent file-backed storage
const DATA_DIR = process.env.APP_DATA_DIR
  ? path.resolve(process.env.APP_DATA_DIR)
  : path.join(process.cwd(), 'data');
const DATA_FILE = path.join(DATA_DIR, 'equipment_store.json');
const CATALOGUE_FILE = path.join(DATA_DIR, 'metrology_catalogue.json');
const NMPA_CATEGORIES_FILE = path.join(DATA_DIR, 'nmpa_categories.json');
const STAFF_FILE = path.join(DATA_DIR, 'staff_store.json');
const ADVERSE_EVENTS_FILE = path.join(DATA_DIR, 'adverse_events.json');
const WORK_ORDERS_FILE = path.join(DATA_DIR, 'work_orders_store.json');
const VENDOR_COLLAB_FILE = path.join(DATA_DIR, 'vendor_collaboration_orders.json');
const DYNAMIC_PROJECT_LEDGER_FILE = path.join(DATA_DIR, 'dynamic_project_ledger.json');
const APPROVALS_FILE = path.join(DATA_DIR, 'approvals_store.json');
const BIDDING_PROJECTS_FILE = path.join(DATA_DIR, 'bidding_projects_store.json');
const UDI_CONSUMABLES_FILE = path.join(DATA_DIR, 'udi_consumables_store.json');
const UDI_BINDINGS_FILE = path.join(DATA_DIR, 'udi_bindings_store.json');
const SMART_METRICS_FILE = path.join(DATA_DIR, 'smart_management_metrics.json');
const HIS_PACS_RECORDS_FILE = path.join(DATA_DIR, 'his_pacs_records.json');
const NOTICES_FILE = path.join(DATA_DIR, 'notices_store.json');
const LAMINAR_TOPOLOGY_FILE = path.join(DATA_DIR, 'laminar_topology.json');
const WALLBOARD_SETTINGS_FILE = path.join(DATA_DIR, 'wallboard_settings_store.json');
const BACKUPS_DIR = path.join(DATA_DIR, 'backups');

function loadPersistentNotices(): HospitalNotice[] {
  try {
    if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
    if (fs.existsSync(NOTICES_FILE)) {
      const raw = fs.readFileSync(NOTICES_FILE, 'utf8');
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed) && parsed.length > 0) return parsed;
    }
  } catch (err) {
    console.error('[Storage] Error loading persistent notices:', err);
  }
  return DEFAULT_SEED_NOTICES;
}

function atomicWriteJsonFile(filePath: string, data: unknown) {
  if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
  const tmpPath = `${filePath}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(data, null, 2), 'utf8');
  fs.renameSync(tmpPath, filePath);
}

function savePersistentNotices(data: HospitalNotice[]) {
  try {
    atomicWriteJsonFile(NOTICES_FILE, data);
  } catch (err) {
    console.error('[Storage] Error saving persistent notices:', err);
  }
}

let noticesStore: HospitalNotice[] = loadPersistentNotices();

// ==================== 实时工程师派工与消息推送 (SSE Server-Sent Events) ====================
const notificationSseClients = new Set<express.Response>();

function normalizeServerPersonName(name?: string | null): string {
  if (!name) return '';
  return String(name)
    .replace(/[（(][^）)]*[）)]/g, '')
    .replace(/\s+/g, '')
    .trim();
}

function broadcastSseEvent(eventName: string, payload: any) {
  const dataStr = `event: ${eventName}\ndata: ${JSON.stringify(payload)}\n\n`;
  for (const client of Array.from(notificationSseClients)) {
    try {
      client.write(dataStr);
    } catch {
      notificationSseClients.delete(client);
    }
  }
}

function doesDispatchNoticeTargetUser(
  notice: HospitalNotice,
  userId?: string,
  userName?: string
): boolean {
  if (notice.targetScope !== 'specific_user') return false;
  const ids = (notice.targetUserIds || []).map(v => String(v || '').trim()).filter(Boolean);
  const names = (notice.targetUserNames || []).map(v => normalizeServerPersonName(v)).filter(Boolean);
  if (userId && ids.includes(String(userId).trim())) return true;
  const norm = normalizeServerPersonName(userName);
  if (norm && names.includes(norm)) return true;
  return false;
}

function hasUserReadServerNotice(
  notice: HospitalNotice,
  userId?: string,
  userName?: string
): boolean {
  const norm = normalizeServerPersonName(userName);
  return (notice.readReceipts || []).some(
    r =>
      (userId && r.userId === userId) ||
      (norm && normalizeServerPersonName(r.userName) === norm)
  );
}

function createAndBroadcastEngineerDispatchNotice(
  workOrder: any,
  options: {
    isPreDispatch?: boolean;
    engineerId?: string;
    engineerName?: string;
    dispatcherName?: string;
    notes?: string;
    isOutsourced?: boolean;
    externalPartner?: string;
  }
): HospitalNotice | null {
  const cleanEngName = String(options.engineerName || '').trim();
  if (!cleanEngName) return null;

  const isPre = Boolean(options.isPreDispatch);
  const normEng = normalizeServerPersonName(cleanEngName);

  // 关联匹配主数据员工 ID 与工号，确保无论以哪种账号维度登录都能精准匹配
  const targetUserIds = new Set<string>();
  if (options.engineerId) targetUserIds.add(String(options.engineerId).trim());
  if (typeof staffStore !== 'undefined' && Array.isArray(staffStore)) {
    for (const person of staffStore) {
      if (normalizeServerPersonName(person.name) === normEng) {
        if (person.id) targetUserIds.add(String(person.id).trim());
        if (person.employeeNo) targetUserIds.add(String(person.employeeNo).trim());
      }
    }
  }

  // 10秒内相同工单同工程师同类型的幂等去重
  const recentDup = noticesStore.find(n => {
    if (n.targetScope !== 'specific_user') return false;
    if (n.relatedWorkOrderId !== workOrder.id) return false;
    if (Boolean(n.dispatchMeta?.isPreDispatch) !== isPre) return false;
    const sameEng = (n.targetUserNames || []).some(t => normalizeServerPersonName(t) === normEng);
    if (!sameEng) return false;
    const diffMs = Date.now() - Date.parse(n.createdAt.replace(' ', 'T'));
    return Number.isFinite(diffMs) && Math.abs(diffMs) < 10_000;
  });
  if (recentDup) {
    broadcastSseEvent('engineer_dispatch', { notice: recentDup });
    return recentDup;
  }

  const nowStr = new Date().toISOString().replace('T', ' ').slice(0, 16);
  const isUrgent = workOrder.priority === 'P1_CRITICAL' || workOrder.priority === 'P2_URGENT';
  const dispatcher = options.dispatcherName || '医工调度中心';
  const eqName = workOrder.equipmentName || '医疗设备';
  const dept = workOrder.department || '临床科室';
  const loc = workOrder.location || '临床使用现场';
  const fault = workOrder.faultDescription || '临床设备故障报修';

  const title = isPre
    ? `【预派工协同】${dept} · ${eqName}（拟指派 ${cleanEngName}）`
    : options.isOutsourced && options.externalPartner
      ? `【外协派工监护指令】${dept} · ${eqName}（外协：${options.externalPartner}）`
      : `【新派工任务】${dept} · ${eqName}（${workOrder.id}）`;

  const content = isPre
    ? `${dispatcher}已拟定由您负责 ${dept}（${loc}）${eqName} 抢修任务，故障描述：${fault}。${options.notes ? `拟定说明：${options.notes}` : '请尽快进入调度大厅参与方案确认。'}`
    : `${dispatcher}已正式向您下发工单 ${workOrder.id}：${dept}（${loc}）${eqName} 报修，故障现象：${fault}。${options.notes ? `调度指令：${options.notes}` : '请立即接单响应并前往现场排查。'}`;

  const notice: HospitalNotice = {
    id: `NTC-DISP-${String(workOrder.id).replace(/[^A-Za-z0-9]/g, '').slice(-8)}-${Date.now().toString().slice(-4)}`,
    title,
    content,
    category: '工作协同',
    priority: isUrgent ? 'urgent' : 'important',
    senderName: dispatcher,
    senderRole: '医工调度中心',
    senderDepartment: '医疗设备科',
    senderArchetype: 'engineering_supervisor',
    targetScope: 'specific_user',
    targetUserIds: Array.from(targetUserIds),
    targetUserNames: [cleanEngName],
    relatedWorkOrderId: workOrder.id,
    dispatchMeta: {
      workOrderId: workOrder.id,
      equipmentId: workOrder.equipmentId,
      equipmentName: eqName,
      equipmentModel: workOrder.equipmentModel,
      department: dept,
      location: loc,
      priority: workOrder.priority || 'P2_URGENT',
      faultDescription: fault,
      dispatcherName: dispatcher,
      dispatchTime: nowStr,
      dispatchNotes: options.notes || workOrder.dispatchNotes || workOrder.preDispatchNotes || '',
      dispatchChannel: options.isOutsourced ? 'outsourced' : 'internal',
      externalPartner: options.externalPartner || workOrder.externalPartner,
      reporterName: workOrder.reporterName,
      reporterPhone: workOrder.reporterPhone,
      isPreDispatch: isPre
    },
    requireAck: true,
    targetTab: 'dispatch',
    relatedEquipmentSn: workOrder.equipmentSn || undefined,
    createdAt: nowStr,
    readReceipts: []
  };

  noticesStore = [notice, ...noticesStore].slice(0, 300);
  savePersistentNotices(noticesStore);

  broadcastSseEvent('engineer_dispatch', { notice });
  broadcastSseEvent('notices_updated', { noticeId: notice.id, workOrderId: workOrder.id });
  return notice;
}

function createAndBroadcastStakeholderDispatchNotice(
  workOrder: any,
  recipient: { role: 'dept_director' | 'reporter'; roleLabel: string; name: string; phone?: string },
  options: {
    engineerName?: string;
    dispatcherName?: string;
    notes?: string;
    isPreDispatch?: boolean;
    isOutsourced?: boolean;
    externalPartner?: string;
    channelsLabel?: string;
  }
): HospitalNotice | null {
  const cleanName = String(recipient.name || '').trim();
  if (!cleanName) return null;

  const normName = normalizeServerPersonName(cleanName);
  const targetUserIds = new Set<string>();
  if (typeof staffStore !== 'undefined' && Array.isArray(staffStore)) {
    for (const person of staffStore) {
      if (normalizeServerPersonName(person.name) === normName) {
        if (person.id) targetUserIds.add(String(person.id).trim());
        if (person.employeeNo) targetUserIds.add(String(person.employeeNo).trim());
      }
    }
  }

  const nowStr = new Date().toISOString().replace('T', ' ').slice(0, 16);
  const eqName = workOrder.equipmentName || '医疗设备';
  const dept = workOrder.department || '临床科室';
  const engDisplay = options.isOutsourced && options.externalPartner
    ? `外协【${options.externalPartner}】（院内监护：${options.engineerName || '医工科'}）`
    : `院内维修工程师【${options.engineerName || '医工科'}】`;
  const stageText = options.isPreDispatch ? '已拟定预派工方案' : '已正式派工受理';
  const roleTag = recipient.role === 'dept_director' ? '科室主任知会' : '报修进度回执';

  const notice: HospitalNotice = {
    id: `NTC-STK-${recipient.role === 'dept_director' ? 'DIR' : 'REP'}-${String(workOrder.id).replace(/[^A-Za-z0-9]/g, '').slice(-6)}-${Date.now().toString().slice(-4)}`,
    title: `【${roleTag}】${dept} · ${eqName} ${stageText}`,
    content: `${options.dispatcherName || '医工调度中心'}已对工单 ${workOrder.id} 完成派工，承接人：${engDisplay}。${options.notes ? `处置说明：${options.notes}` : '请留意工程师到场检修并配合临床验收。'}${options.channelsLabel ? `（已同步草料：${options.channelsLabel}）` : ''}`,
    category: '工作协同',
    priority: workOrder.priority === 'P1_CRITICAL' ? 'urgent' : 'important',
    senderName: options.dispatcherName || '医工调度中心',
    senderRole: '医工调度中心',
    senderDepartment: '医疗设备科',
    senderArchetype: 'engineering_supervisor',
    targetScope: 'specific_user',
    targetUserIds: Array.from(targetUserIds),
    targetUserNames: [cleanName],
    relatedWorkOrderId: workOrder.id,
    requireAck: false,
    targetTab: 'dispatch',
    relatedEquipmentSn: workOrder.equipmentSn || undefined,
    createdAt: nowStr,
    readReceipts: []
  };

  noticesStore = [notice, ...noticesStore].slice(0, 300);
  savePersistentNotices(noticesStore);
  broadcastSseEvent('notices_updated', { noticeId: notice.id, workOrderId: workOrder.id });
  return notice;
}

function acknowledgeDispatchNoticesForWorkOrder(
  workOrderId: string,
  operatorName?: string,
  operatorId?: string
) {
  let changed = false;
  const readAt = new Date().toISOString().replace('T', ' ').slice(0, 16);
  const normOp = normalizeServerPersonName(operatorName);

  noticesStore = noticesStore.map(n => {
    if (n.targetScope !== 'specific_user' || n.relatedWorkOrderId !== workOrderId) return n;
    const alreadyAck = (n.readReceipts || []).some(
      r => r.acknowledged && ((operatorId && r.userId === operatorId) || (normOp && normalizeServerPersonName(r.userName) === normOp))
    );
    if (alreadyAck) return n;
    changed = true;
    const nextReceipts = [
      {
        userId: operatorId || n.targetUserIds?.[0] || 'ENG',
        userName: operatorName || n.targetUserNames?.[0] || '维修工程师',
        userRole: '维修工程师',
        department: '医疗设备科',
        readAt,
        acknowledged: true
      },
      ...(n.readReceipts || [])
    ];
    return { ...n, readReceipts: nextReceipts };
  });

  if (changed) {
    savePersistentNotices(noticesStore);
    broadcastSseEvent('notices_updated', { workOrderId });
  }
}

function normalizeWorkOrderRecord(raw: any): any | null {
  if (!raw || typeof raw !== 'object' || !raw.id) return null;
  // 过滤掉无设备与故障信息的孤立测试残片（例如仅含验收签名的测试桩）
  if (!raw.equipmentName && !raw.faultDescription && !raw.department && !raw.reportTime) {
    return null;
  }
  const priority = raw.priority || 'P3_STANDARD';
  return {
    ...raw,
    id: String(raw.id),
    equipmentId: raw.equipmentId || '',
    equipmentName: raw.equipmentName || '未命名设备',
    equipmentSn: raw.equipmentSn || '—',
    department: raw.department || '临床科室',
    location: raw.location || raw.department || '院内诊疗区',
    faultDescription: raw.faultDescription || raw.solutionDescription || '设备故障报修处置',
    priority,
    status: raw.status || 'pending_dispatch',
    biomedicalGroup: raw.biomedicalGroup || '超声与综合诊疗组',
    reportTime: raw.reportTime || raw.acceptanceTime || '',
    partsReplaced: Array.isArray(raw.partsReplaced) ? raw.partsReplaced : [],
    totalRepairCost: Number(raw.totalRepairCost ?? 0),
    totalDowntimeHours: Number(raw.totalDowntimeHours ?? 0),
    slaResponseLimitMinutes: Number(raw.slaResponseLimitMinutes ?? (priority === 'P1_CRITICAL' ? 15 : priority === 'P2_URGENT' ? 30 : 120)),
    slaRepairLimitHours: Number(raw.slaRepairLimitHours ?? (priority === 'P1_CRITICAL' ? 2 : priority === 'P2_URGENT' ? 4 : 24))
  };
}

function loadPersistentWorkOrders(): any[] {
  try {
    if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
    if (fs.existsSync(WORK_ORDERS_FILE)) {
      const raw = fs.readFileSync(WORK_ORDERS_FILE, 'utf8');
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed) && parsed.length > 0) {
        return parsed.map(normalizeWorkOrderRecord).filter(Boolean);
      }
    }
  } catch (err) {
    console.error('[Storage] Error loading persistent work orders:', err);
  }
  return [];
}

function savePersistentWorkOrders(data: any[]) {
  try {
    atomicWriteJsonFile(WORK_ORDERS_FILE, data);
  } catch (err) {
    console.error('[Storage] Error saving persistent work orders:', err);
  }
}

let workOrdersStore: any[] = loadPersistentWorkOrders();

function normalizeServerVendorCollabOrder(raw: any): any {
  if (!raw || typeof raw !== 'object') return raw;
  const quoteLaborCost = Number(raw.quoteLaborCost ?? 0);
  const quoteTravelCost = Number(raw.quoteTravelCost ?? 0);
  const quoteParts = Array.isArray(raw.quoteParts) ? raw.quoteParts : [];
  const quotePartsTotal =
    raw.quotePartsTotal !== undefined
      ? Number(raw.quotePartsTotal)
      : quoteParts.reduce((s: number, p: any) => s + Number(p?.totalPrice ?? 0), 0);
  const quoteGrandTotal = Number(raw.quoteGrandTotal ?? (quotePartsTotal + quoteLaborCost + quoteTravelCost));
  const finalNegotiatedPrice =
    raw.finalNegotiatedPrice !== undefined ? Number(raw.finalNegotiatedPrice) : quoteGrandTotal;
  const savingsAmount =
    raw.savingsAmount !== undefined
      ? Number(raw.savingsAmount)
      : Math.max(0, quoteGrandTotal - finalNegotiatedPrice);
  const savingsRate =
    raw.savingsRate !== undefined
      ? Number(raw.savingsRate)
      : quoteGrandTotal > 0
      ? Number(((savingsAmount / quoteGrandTotal) * 100).toFixed(2))
      : 0;
  return {
    ...raw,
    quoteLaborCost,
    quoteTravelCost,
    quotePartsTotal,
    quoteGrandTotal,
    finalNegotiatedPrice,
    savingsAmount,
    savingsRate,
    quoteParts,
    multiDeptOpinions: Array.isArray(raw.multiDeptOpinions) ? raw.multiDeptOpinions : [],
    negotiationRounds: Array.isArray(raw.negotiationRounds) ? raw.negotiationRounds : [],
    messages: Array.isArray(raw.messages) ? raw.messages : [],
    faultImages: Array.isArray(raw.faultImages) ? raw.faultImages : [],
    isDossierArchived: Boolean(raw.isDossierArchived)
  };
}

function loadPersistentVendorCollabOrders(): any[] {
  try {
    if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
    if (fs.existsSync(VENDOR_COLLAB_FILE)) {
      const raw = fs.readFileSync(VENDOR_COLLAB_FILE, 'utf8');
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) return parsed.map(normalizeServerVendorCollabOrder);
    }
  } catch (err) {
    console.error('[Storage] Error loading vendor collaboration orders:', err);
  }
  return [];
}

function savePersistentVendorCollabOrders(data: any[]) {
  try {
    atomicWriteJsonFile(VENDOR_COLLAB_FILE, data);
  } catch (err) {
    console.error('[Storage] Error saving vendor collaboration orders:', err);
  }
}

let vendorCollabOrdersStore: any[] = loadPersistentVendorCollabOrders();

function loadPersistentDynamicProjectLedger(): HospitalProjectRecord[] {
  try {
    if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
    if (fs.existsSync(DYNAMIC_PROJECT_LEDGER_FILE)) {
      const raw = fs.readFileSync(DYNAMIC_PROJECT_LEDGER_FILE, 'utf8');
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) return parsed;
    }
  } catch (err) {
    console.error('[Storage] Error loading dynamic project ledger:', err);
  }
  return [];
}

function savePersistentDynamicProjectLedger(data: HospitalProjectRecord[]) {
  try {
    atomicWriteJsonFile(DYNAMIC_PROJECT_LEDGER_FILE, data);
  } catch (err) {
    console.error('[Storage] Error saving dynamic project ledger:', err);
  }
}

function loadPersistentApprovals(): ApprovalApplication[] {
  try {
    if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
    if (fs.existsSync(APPROVALS_FILE)) {
      const raw = fs.readFileSync(APPROVALS_FILE, 'utf8');
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed) && parsed.length > 0) return parsed;
    }
  } catch (err) {
    console.error('[Storage] Error loading approvals:', err);
  }
  return INITIAL_APPROVAL_APPLICATIONS;
}

function savePersistentApprovals(data: ApprovalApplication[]) {
  try {
    atomicWriteJsonFile(APPROVALS_FILE, data);
  } catch (err) {
    console.error('[Storage] Error saving approvals:', err);
  }
}

function loadPersistentBiddingProjects(): BiddingProject[] {
  try {
    if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
    if (fs.existsSync(BIDDING_PROJECTS_FILE)) {
      const raw = fs.readFileSync(BIDDING_PROJECTS_FILE, 'utf8');
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed) && parsed.length > 0) return parsed;
    }
  } catch (err) {
    console.error('[Storage] Error loading bidding projects:', err);
  }
  return INITIAL_BIDDING_PROJECTS;
}

function savePersistentBiddingProjects(data: BiddingProject[]) {
  try {
    atomicWriteJsonFile(BIDDING_PROJECTS_FILE, data);
  } catch (err) {
    console.error('[Storage] Error saving bidding projects:', err);
  }
}

let dynamicProjectLedgerStore: HospitalProjectRecord[] = loadPersistentDynamicProjectLedger();
let approvalsStore: ApprovalApplication[] = loadPersistentApprovals();
let biddingProjectsStore: BiddingProject[] = loadPersistentBiddingProjects();

function getMergedProjectLedger(): HospitalProjectRecord[] {
  const staticBaseline: HospitalProjectRecord[] = [
    ...SEED_CONTRACT_LINKED_PROJECTS,
    ...HOSPITAL_PROJECTS_FULL_LEDGER
  ];
  const overrideMap = new Map<string, HospitalProjectRecord>();
  const newDynamicItems: HospitalProjectRecord[] = [];
  const staticIds = new Set(staticBaseline.map(p => p.id));
  dynamicProjectLedgerStore.forEach(item => {
    if (staticIds.has(item.id)) {
      overrideMap.set(item.id, item);
    } else {
      newDynamicItems.push(item);
    }
  });
  const baseMerged = staticBaseline.map(p => overrideMap.get(p.id) || p);
  return [...newDynamicItems, ...baseMerged];
}

function findMergedProjectById(id: string): HospitalProjectRecord | undefined {
  return (
    dynamicProjectLedgerStore.find(p => p.id === id) ||
    SEED_CONTRACT_LINKED_PROJECTS.find(p => p.id === id) ||
    HOSPITAL_PROJECTS_FULL_LEDGER.find(p => p.id === id)
  );
}

function upsertDynamicProjectRecord(record: HospitalProjectRecord): HospitalProjectRecord {
  const idx = dynamicProjectLedgerStore.findIndex(p => p.id === record.id);
  if (idx >= 0) {
    dynamicProjectLedgerStore[idx] = record;
  } else {
    dynamicProjectLedgerStore.unshift(record);
  }
  savePersistentDynamicProjectLedger(dynamicProjectLedgerStore);
  return record;
}

function upsertProjectFromWorkOrderServer(
  workOrder: any,
  opts: { stage: 'dispatch' | 'field_operation' | 'manual'; operatorName?: string; estimatedAmount?: number; hasCost?: boolean }
): HospitalProjectRecord {
  const existing =
    (workOrder.linkedProjectId ? findMergedProjectById(workOrder.linkedProjectId) : undefined) ||
    dynamicProjectLedgerStore.find(p => p.complianceDossier?.sourceWorkOrderId === workOrder.id);
  const project = buildProjectRecordFromWorkOrder(workOrder, {
    existingProject: existing,
    stage: opts.stage,
    operatorName: opts.operatorName,
    estimatedAmount: opts.estimatedAmount,
    hasCost: opts.hasCost
  });
  return upsertDynamicProjectRecord(project);
}

function upsertVendorCollabFromWorkOrder(workOrder: any, operatorName = '医工调度中心') {
  if (!workOrder || workOrder.dispatchChannel !== 'outsourced' || !workOrder.externalPartner) {
    return null;
  }
  const nowStr = new Date().toISOString().replace('T', ' ').slice(0, 16);
  const serviceMode = workOrder.outsourceServiceMode || 'single_paid_quote';
  const requiresQuote =
    typeof workOrder.requiresVendorQuote === 'boolean'
      ? workOrder.requiresVendorQuote
      : serviceMode === 'single_paid_quote' || serviceMode === 'factory_return';

  const existingIdx = vendorCollabOrdersStore.findIndex(
    (o: any) => o.workOrderId === workOrder.id || (workOrder.linkedVendorOrderId && o.id === workOrder.linkedVendorOrderId)
  );
  const extId =
    existingIdx >= 0
      ? vendorCollabOrdersStore[existingIdx].id
      : workOrder.linkedVendorOrderId || `EXT-${String(workOrder.id).replace(/[^A-Za-z0-9]/g, '').slice(-10)}`;

  const estCost = Number(workOrder.estimatedOutsourceCost || 0);
  const modeLabelMap: Record<string, string> = {
    annual_contract: '年度全保/技术保覆盖',
    warranty_free: '质保期内原厂免费保修',
    single_paid_quote: '单次付费报价议价',
    factory_return: '返厂检测/探头周转'
  };
  const modeLabel = modeLabelMap[serviceMode] || '外协专项维保';

  const baseRecord = {
    id: extId,
    workOrderId: workOrder.id,
    equipmentId: workOrder.equipmentId || '',
    equipmentName: workOrder.equipmentName || '医疗设备',
    equipmentModel: workOrder.equipmentModel || '标准型号',
    equipmentSerialNo: workOrder.equipmentSn || '',
    equipmentDept: workOrder.department || '临床科室',
    faultDescription: `[外协方式：${modeLabel}${workOrder.externalContractNo ? ` / 合同号:${workOrder.externalContractNo}` : ''}] ${workOrder.outsourceReason ? `转外协原因：${workOrder.outsourceReason}。` : ''}${workOrder.faultDescription || ''}`,
    faultImages: workOrder.photoUrl ? [workOrder.photoUrl] : [],
    urgencyLevel: workOrder.priority === 'P1_CRITICAL' || workOrder.priority === 'P2_URGENT' ? 'HIGH' : 'NORMAL',
    vendorId: workOrder.externalVendorId || 'ISO-001',
    vendorName: workOrder.externalPartner,
    vendorContact: workOrder.externalVendorContact || '外协技术代表',
    vendorPhone: workOrder.externalVendorPhone || workOrder.reporterPhone || '400-880-9911',
    createdAt: workOrder.vendorDispatchTime || workOrder.dispatchTime || nowStr,
    status: requiresQuote ? 'PENDING_QUOTE' : 'APPROVED_REPAIRING',
    quoteLaborCost: 0,
    quoteTravelCost: 0,
    quotePartsTotal: 0,
    quoteGrandTotal: requiresQuote ? (estCost > 0 ? estCost : 0) : 0,
    finalNegotiatedPrice: requiresQuote ? (estCost > 0 ? estCost : 0) : 0,
    savingsAmount: 0,
    savingsRate: 0,
    quoteParts: [],
    multiDeptOpinions: [],
    negotiationRounds: [],
    messages: [
      {
        id: `msg-${Date.now()}`,
        senderType: 'HOSPITAL',
        senderName: `${operatorName} (院内监护: ${workOrder.assignedEngineerName || workOrder.proposedEngineerName || '医工调度'})`,
        senderDept: '医学工程科',
        timestamp: nowStr,
        content: `已通过外协派工单下发至【${workOrder.externalPartner}】（${modeLabel}）。${workOrder.dispatchNotes || '请尽快安排原厂/认证工程师响应协同。'}`
      }
    ],
    isDossierArchived: false
  };

  if (existingIdx >= 0) {
    const prev = vendorCollabOrdersStore[existingIdx];
    vendorCollabOrdersStore[existingIdx] = {
      ...prev,
      vendorId: baseRecord.vendorId,
      vendorName: baseRecord.vendorName,
      vendorContact: baseRecord.vendorContact,
      vendorPhone: baseRecord.vendorPhone,
      faultDescription: baseRecord.faultDescription
    };
  } else {
    vendorCollabOrdersStore.unshift(baseRecord);
  }
  savePersistentVendorCollabOrders(vendorCollabOrdersStore);
  return vendorCollabOrdersStore[existingIdx >= 0 ? existingIdx : 0];
}

function parseComparableTime(val?: any): number {
  if (!val) return 0;
  if (val instanceof Date) {
    const t = val.getTime();
    return Number.isFinite(t) ? t : 0;
  }
  const normalized = String(val).trim().replace(/\//g, '-').replace('T', ' ');
  if (!normalized) return 0;
  const parsed = Date.parse(normalized.includes(' ') ? normalized.replace(' ', 'T') : normalized);
  if (Number.isFinite(parsed)) return parsed;
  const fallback = Date.parse(normalized);
  return Number.isFinite(fallback) ? fallback : 0;
}

function determineBiomedicalGroup(dName: string, eName: string): string {
  const combined = `${dName || ''} ${eName || ''}`.toLowerCase();
  if (
    combined.includes('呼吸') ||
    combined.includes('icu') ||
    combined.includes('除颤') ||
    combined.includes('急救') ||
    combined.includes('监护') ||
    combined.includes('麻醉')
  ) {
    return '急救生命支持技术组';
  }
  if (
    combined.includes('ct') ||
    combined.includes('放射') ||
    combined.includes('dr') ||
    combined.includes('mri') ||
    combined.includes('x射线') ||
    combined.includes('影像')
  ) {
    return '大型放射影像技术组';
  }
  if (
    combined.includes('检验') ||
    combined.includes('生化') ||
    combined.includes('血') ||
    combined.includes('尿') ||
    combined.includes('免疫')
  ) {
    return '临床检验与生化组';
  }
  if (
    combined.includes('镜') ||
    combined.includes('手术') ||
    combined.includes('腔镜') ||
    combined.includes('电刀') ||
    combined.includes('吻合')
  ) {
    return '腔镜微创手术组';
  }
  return '超声与综合诊疗组';
}

function loadPersistentSmartMetrics(): SmartManagementRatingMetric[] {
  try {
    if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
    if (fs.existsSync(SMART_METRICS_FILE)) {
      const raw = fs.readFileSync(SMART_METRICS_FILE, 'utf8');
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed) && parsed.length > 0) return parsed;
    }
  } catch (err) {
    console.error('[Storage] Error loading smart management metrics:', err);
  }
  return DEFAULT_SMART_MANAGEMENT_METRICS;
}

function savePersistentSmartMetrics(data: SmartManagementRatingMetric[]) {
  try {
    atomicWriteJsonFile(SMART_METRICS_FILE, data);
  } catch (err) {
    console.error('[Storage] Error saving smart management metrics:', err);
  }
}

let smartMetricsStore: SmartManagementRatingMetric[] = loadPersistentSmartMetrics();

function loadPersistentHisPacsRecords(): HisPacsLinkageRecord[] {
  try {
    if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
    if (fs.existsSync(HIS_PACS_RECORDS_FILE)) {
      const raw = fs.readFileSync(HIS_PACS_RECORDS_FILE, 'utf8');
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed) && parsed.length > 0) return parsed;
    }
  } catch (err) {
    console.error('[Storage] Error loading HIS/PACS records:', err);
  }
  return INITIAL_HIS_PACS_RECORDS;
}

function savePersistentHisPacsRecords(data: HisPacsLinkageRecord[]) {
  try {
    atomicWriteJsonFile(HIS_PACS_RECORDS_FILE, data);
  } catch (err) {
    console.error('[Storage] Error saving HIS/PACS records:', err);
  }
}

let hisPacsRecordsStore: HisPacsLinkageRecord[] = loadPersistentHisPacsRecords();

function loadPersistentAdverseEvents(): AdverseEventRecord[] {
  try {
    if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
    if (fs.existsSync(ADVERSE_EVENTS_FILE)) {
      const raw = fs.readFileSync(ADVERSE_EVENTS_FILE, 'utf8');
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed) && parsed.length > 0) return parsed;
    }
  } catch (err) {
    console.error('[Storage] Error loading adverse events:', err);
  }
  return INITIAL_ADVERSE_EVENTS;
}

function savePersistentAdverseEvents(data: AdverseEventRecord[]) {
  try {
    atomicWriteJsonFile(ADVERSE_EVENTS_FILE, data);
  } catch (err) {
    console.error('[Storage] Error saving adverse events:', err);
  }
}

let adverseEventsStore: AdverseEventRecord[] = loadPersistentAdverseEvents();

function loadPersistentUdiConsumables(): DedicatedConsumableMaster[] {
  try {
    if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
    if (fs.existsSync(UDI_CONSUMABLES_FILE)) {
      const raw = fs.readFileSync(UDI_CONSUMABLES_FILE, 'utf8');
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed) && parsed.length > 0) return parsed;
    }
  } catch (err) {
    console.error('[Storage] Error loading persistent udi consumables:', err);
  }
  return DEFAULT_DEDICATED_CONSUMABLES;
}

function savePersistentUdiConsumables(data: DedicatedConsumableMaster[]) {
  try {
    atomicWriteJsonFile(UDI_CONSUMABLES_FILE, data);
  } catch (err) {
    console.error('[Storage] Error saving persistent udi consumables:', err);
  }
}

let udiConsumablesStore: DedicatedConsumableMaster[] = loadPersistentUdiConsumables();

function loadPersistentUdiBindings(): HostConsumableBindingRecord[] {
  try {
    if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
    if (fs.existsSync(UDI_BINDINGS_FILE)) {
      const raw = fs.readFileSync(UDI_BINDINGS_FILE, 'utf8');
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed) && parsed.length > 0) return parsed;
    }
  } catch (err) {
    console.error('[Storage] Error loading persistent udi bindings:', err);
  }
  return INITIAL_HOST_CONSUMABLE_BINDINGS;
}

function savePersistentUdiBindings(data: HostConsumableBindingRecord[]) {
  try {
    atomicWriteJsonFile(UDI_BINDINGS_FILE, data);
  } catch (err) {
    console.error('[Storage] Error saving persistent udi bindings:', err);
  }
}

let udiBindingsStore: HostConsumableBindingRecord[] = loadPersistentUdiBindings();

function loadPersistentStaff(): StaffPersonMaster[] {
  try {
    if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
    if (fs.existsSync(STAFF_FILE)) {
      const raw = fs.readFileSync(STAFF_FILE, 'utf8');
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed) && parsed.length > 0) return parsed;
    }
  } catch (err) {
    console.error('[Storage] Error loading persistent staff:', err);
  }
  return DEFAULT_STAFF;
}

function savePersistentStaff(data: StaffPersonMaster[]) {
  try {
    atomicWriteJsonFile(STAFF_FILE, data);
  } catch (err) {
    console.error('[Storage] Error saving persistent staff:', err);
  }
}

let staffStore: StaffPersonMaster[] = loadPersistentStaff();

function loadPersistentNmpaCategories(): NmpaCategoryMasterItem[] {
  try {
    if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
    if (fs.existsSync(NMPA_CATEGORIES_FILE)) {
      const raw = fs.readFileSync(NMPA_CATEGORIES_FILE, 'utf8');
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed) && parsed.length > 0) return parsed;
    }
  } catch (err) {
    console.error('[Storage] Error loading persistent nmpa categories:', err);
  }
  return DEFAULT_NMPA_CATEGORY_MASTER;
}

function savePersistentNmpaCategories(data: NmpaCategoryMasterItem[]) {
  try {
    atomicWriteJsonFile(NMPA_CATEGORIES_FILE, data);
  } catch (err) {
    console.error('[Storage] Error saving persistent nmpa categories:', err);
  }
}

let nmpaCategoryStore: NmpaCategoryMasterItem[] = loadPersistentNmpaCategories();

function loadPersistentCatalogue(): MetrologyCatalogueItem[] {
  try {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
    if (fs.existsSync(CATALOGUE_FILE)) {
      const raw = fs.readFileSync(CATALOGUE_FILE, 'utf8');
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed) && parsed.length > 0) {
        console.log(`[Storage] Loaded ${parsed.length} metrology catalogue entries.`);
        return parsed;
      }
    }
  } catch (err) {
    console.error('[Storage] Error loading persistent catalogue file:', err);
  }
  return DEFAULT_METROLOGY_CATALOGUE;
}

function savePersistentCatalogue(data: MetrologyCatalogueItem[]) {
  try {
    atomicWriteJsonFile(CATALOGUE_FILE, data);
  } catch (err) {
    console.error('[Storage] Error saving persistent catalogue file:', err);
  }
}

let catalogueStore: MetrologyCatalogueItem[] = loadPersistentCatalogue();

function sanitizeEquipmentItem(item: MedicalEquipment): MedicalEquipment {
  // 非医特殊设备（如手术室层流净化机组）保留 99 专属分类、名称及免计量规则，禁止被 NMPA 医疗器械分类或关键词清洗覆盖
  if (
    item.assetCategoryType === 'non_medical_special' ||
    item.categoryNo === '99' ||
    String(item.category || '').includes('非医特殊') ||
    Boolean(item.laminarFilterConfig)
  ) {
    return {
      ...item,
      assetCategoryType: 'non_medical_special',
      specialTag: item.specialTag || '非医特殊设备 · 手术室层流净化',
      categoryNo: item.categoryNo || '99',
      category: item.category || '99 非医特殊设备',
      level1No: item.level1No || '99-01',
      level1Category: item.level1Category || '99-01 洁净与净化保障设备',
      level2No: item.level2No || '99-01-01',
      level2Category: item.level2Category || '99-01-01 手术室层流净化机组',
      calibration: 'No',
      calibrationType: '免计量',
      feePolicy: 'none',
      calibrationUnit: '免检',
      name: item.name || '手术室层流净化机组',
      manufacturer: item.manufacturer && item.manufacturer !== '-' ? item.manufacturer : '医用洁净空调制造厂'
    };
  }

  let name = item.name;
  let manufacturer = item.manufacturer;
  const isMfr = !name || name === '未命名设备' || /公司|厂|有限|制药|系统|电子|仪器|设备厂|集团|社|Inc|Corp|Ltd|GmbH|Co\.|LLC|Siemens|Philips|GE|Mindray|Drager|Olympus|Stryker|Nihon|Fresenius/i.test(name);

  if (isMfr || name === manufacturer) {
    if (name && name !== '未命名设备' && (!manufacturer || manufacturer === '-' || manufacturer === '国产/进口医疗器械' || manufacturer === name)) {
      manufacturer = name;
    }
    const l2 = item.level2Category?.trim();
    const l1 = item.level1Category?.trim();
    const cat = item.category?.trim();
    name = l2 || cat || l1 || '医疗设备';
    if (name === '病人监护设备') name = '病人监护仪';
    if (name === '血液透析设备') name = '血液透析机';
    if (name === '急救和转运用呼吸机') name = '急救转运呼吸机';
  }

  if (!manufacturer || manufacturer.trim() === '' || manufacturer === '-') {
    manufacturer = '知名医疗器械制造企业';
  }

  const context = `${name || ''} ${item.level2Category || ''} ${item.level1Category || ''}`;
  const catInfo = resolveMainCategory(item.categoryNo, item.category, context);
  const l1Info = resolveLevel1Category(item.level1No, item.level1Category, catInfo.code);
  const l2Info = resolveLevel2Category(item.level2No, item.level2Category, l1Info.code);

  return {
    ...item,
    categoryNo: catInfo.code,
    category: catInfo.name,
    level1No: l1Info.code,
    level1Category: l1Info.name,
    level2No: l2Info.code,
    level2Category: l2Info.name,
    name,
    manufacturer
  };
}

function loadPersistentEquipment(): MedicalEquipment[] {
  const presetLaminarUnits = buildPresetOperatingRoomLaminarUnits();
  try {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
    if (fs.existsSync(DATA_FILE)) {
      const raw = fs.readFileSync(DATA_FILE, 'utf8');
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed) && parsed.length > 0) {
        console.log(`[Storage] Loaded ${parsed.length} equipment records from persistent storage.`);
        // Merge initial faulty / maintenance / repair state if parsed records lost them
        const initialMap = new Map(INITIAL_EQUIPMENT.map(item => [item.id, item]));
        const mergedWithInitial = parsed.map(item => {
          const init = initialMap.get(item.id);
          if (init) {
            if ((!item.repairRecords || item.repairRecords.length === 0) && init.repairRecords && init.repairRecords.length > 0) {
              return {
                ...item,
                status: item.status === '正常运行' && init.status !== '正常运行' ? init.status : item.status,
                lastFaultReason: item.lastFaultReason || init.lastFaultReason,
                repairCount: init.repairRecords.length,
                repairRecords: init.repairRecords
              };
            }
          }
          return item;
        });
        const hasAnyLaminar = mergedWithInitial.some(e => isNonMedicalSpecialEquipment(e));
        const combinedRaw = hasAnyLaminar ? mergedWithInitial : [...presetLaminarUnits, ...mergedWithInitial];
        const upgradedResult = upgradeLegacyLaminarEquipmentIfNeeded(combinedRaw);
        const sanitized = upgradedResult.equipmentList.map(item => {
          const safe = sanitizeEquipmentItem(item);
          return safe.assetCategoryType === 'non_medical_special'
            ? safe
            : enrichEquipmentWithMasterData(safe, undefined, true);
        });
        const numAssigned = batchAssignPureNumericInternalNos(sanitized);
        savePersistentEquipment(numAssigned);
        return numAssigned;
      }
    }
  } catch (err) {
    console.error('[Storage] Error loading persistent equipment file:', err);
  }
  const defaultList = [...presetLaminarUnits, ...INITIAL_EQUIPMENT].map(item => {
    const safe = sanitizeEquipmentItem(item);
    return safe.assetCategoryType === 'non_medical_special'
      ? safe
      : enrichEquipmentWithMasterData(safe, undefined, true);
  });
  return batchAssignPureNumericInternalNos(defaultList);
}

function savePersistentEquipment(data: MedicalEquipment[]) {
  try {
    atomicWriteJsonFile(DATA_FILE, data);
  } catch (err) {
    console.error('[Storage] Error saving persistent equipment file:', err);
  }
}

function loadPersistentLaminarTopology(equipList: MedicalEquipment[]): LaminarTopologyRoom[] {
  try {
    if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
    if (fs.existsSync(LAMINAR_TOPOLOGY_FILE)) {
      const raw = fs.readFileSync(LAMINAR_TOPOLOGY_FILE, 'utf8');
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed) && parsed.length > 0) {
        return parsed;
      }
    }
  } catch (err) {
    console.error('[Storage] Error loading persistent laminar topology:', err);
  }
  const initialRooms = deriveLaminarTopologyRooms(equipList, buildPresetLaminarTopologyRooms());
  savePersistentLaminarTopology(initialRooms);
  return initialRooms;
}

function savePersistentLaminarTopology(rooms: LaminarTopologyRoom[]) {
  try {
    atomicWriteJsonFile(LAMINAR_TOPOLOGY_FILE, rooms);
  } catch (err) {
    console.error('[Storage] Error saving persistent laminar topology:', err);
  }
}

// In-memory data store for server runtime backed by persistent storage
let equipmentStore: MedicalEquipment[] = loadPersistentEquipment();
let laminarRoomsStore: LaminarTopologyRoom[] = loadPersistentLaminarTopology(equipmentStore);
const caoliaoWritebackStore = new CaoliaoWritebackStore(DATA_DIR);
const caoliaoMemberStore = new CaoliaoMemberStore(DATA_DIR);

async function startServer() {
  const app = express();
  const portArgIdx = process.argv.indexOf('--port');
  const portFromArg = portArgIdx !== -1 ? Number(process.argv[portArgIdx + 1]) : null;
  const envPort = Number(process.env.PORT);
  const nginxPort = Number(process.env.NGINX_PORT);
  const PORT = portFromArg || (envPort && envPort !== nginxPort ? envPort : 3000);
  const DEMO_MODE = process.env.DEMO_MODE === '1';

  app.use(express.json({ limit: '25mb' }));
  app.use(express.urlencoded({ extended: true, limit: '16mb' }));

  const safeDecodeHeader = (val: unknown): string => {
    if (typeof val !== 'string') return '';
    try {
      return decodeURIComponent(val);
    } catch {
      return val;
    }
  };

  const authSessionEngine = createAuthSessionEngine({
    dataDir: DATA_DIR,
    atomicWriteJsonFile
  });

  const extractRequestUser = (req: express.Request): UserIdentityLike | null => {
    const verified = authSessionEngine.verifySessionFromRequest(req);
    if (!verified) {
      return null;
    }
    const { user } = verified.session;
    return {
      id: user.id,
      employeeNo: user.employeeNo,
      name: user.name,
      role: user.role,
      departmentName: user.departmentName,
      stakeholderCategory: user.stakeholderCategory,
      isAdmin: user.isAdmin
    };
  };

  const requireRbac = (
    checkFn: (user: UserIdentityLike | null) => boolean,
    actionLabel: string
  ) => {
    return (req: express.Request, res: express.Response, next: express.NextFunction) => {
      const user = extractRequestUser(req);
      if (!user) {
        return res.status(401).json({
          success: false,
          code: 'AUTH_SESSION_REQUIRED',
          error: '登录会话已失效或尚未登录，请重新登录系统'
        });
      }
      if (!checkFn(user)) {
        const arch = resolveRoleArchetype(user);
        const roleLabel = user.role || ROLE_ARCHETYPE_LABELS[arch] || '未授权角色';
        return res.status(403).json({
          success: false,
          error: `权限不足：当前岗位【${roleLabel}】无权执行「${actionLabel}」操作`
        });
      }
      next();
    };
  };

  app.get('/api/health', (_req, res) => {
    res.json({ success: true, mode: DEMO_MODE ? 'demo' : 'standard' });
  });

  // API Routes
  
  // 1 ~ 6. 设备台账 CRUD、三级层流净化拓扑与换网存证、设备故障修复与单机维修履历路由已模块化拆分至 server/equipmentRoutes.ts

  // 7-16. 主数据、不良事件、大屏配置与 AI 引擎路由已模块化拆分至 server/masterDataRoutes.ts 与 server/aiRoutes.ts

  // ==================== 17. 草料二维码 (Caoliao QR) RDS MySQL 官方数据库对接接口 ====================
  const isValidDbHost = (host: string): boolean => {
    const h = host.trim();
    if (!h) return false;
    if (h === 'localhost' || h === '127.0.0.1') return true;
    // 真实域名或 IPv4（拦截如 "123456" 这类纯数字占位符）
    return h.includes('.') && !/^\d+$/.test(h);
  };

  const parseValidTcpPort = (rawPort: unknown): number | null => {
    const n = Number(rawPort);
    if (!Number.isInteger(n) || n < 1 || n > 65535) return null;
    return n;
  };

  const resolveEffectiveCaoliaoDbConfig = () => {
    const envHost = String(process.env.CAOLIAO_DB_HOST || '').trim();
    const envPort = parseValidTcpPort(process.env.CAOLIAO_DB_PORT || 3306);
    const envUser = String(process.env.CAOLIAO_DB_USER || '').trim();
    const envPassword = String(process.env.CAOLIAO_DB_PASSWORD || '').trim();
    const envDatabase = String(process.env.CAOLIAO_DB_NAME || '').trim();

    if (isValidDbHost(envHost) && envPort && envUser && envPassword && envDatabase) {
      return {
        host: envHost,
        port: envPort,
        user: envUser,
        password: envPassword,
        database: envDatabase,
        waitForConnections: true,
        connectionLimit: 10,
        queueLimit: 0,
        connectTimeout: 8000
      };
    }

    // 当环境变量未配置或填写了无效占位符时，自动回退读取管理员在「草料同步配置」中保存的持久化 RDS 参数
    try {
      const cfgFile = path.join(DATA_DIR, 'caoliao_sync_config.json');
      if (fs.existsSync(cfgFile)) {
        const parsed = JSON.parse(fs.readFileSync(cfgFile, 'utf8'));
        const rds = parsed?.rdsConfig;
        const cfgHost = String(rds?.host || '').trim();
        const cfgPort = parseValidTcpPort(rds?.port ?? 3306);
        const cfgUser = String(rds?.user || '').trim();
        const cfgPassword = String(rds?.password || '').trim();
        const cfgDatabase = String(rds?.database || '').trim();
        if (isValidDbHost(cfgHost) && cfgPort && cfgUser && cfgPassword && cfgDatabase) {
          return {
            host: cfgHost,
            port: cfgPort,
            user: cfgUser,
            password: cfgPassword,
            database: cfgDatabase,
            waitForConnections: true,
            connectionLimit: 10,
            queueLimit: 0,
            connectTimeout: 8000
          };
        }
      }
    } catch {
      // ignore invalid config json
    }
    return null;
  };

  const hasCaoliaoDbConfig = (): boolean => !DEMO_MODE && Boolean(resolveEffectiveCaoliaoDbConfig());

  let caoliaoDbPool: mysql.Pool | null = null;
  let caoliaoDbPoolKey = '';

  function getCaoliaoDbPool(custom?: any): mysql.Pool {
    if (DEMO_MODE) {
      throw new Error('单机演示模式已禁用外部数据库连接');
    }
    if (custom && custom.host) {
      const customHost = String(custom.host || '').trim();
      const customPort = parseValidTcpPort(custom.port ?? 3306);
      if (!isValidDbHost(customHost) || !customPort) {
        throw new Error('草料数据库主机名或端口(1~65535)格式无效');
      }
      const fallback = resolveEffectiveCaoliaoDbConfig();
      const merged = {
        waitForConnections: true,
        connectionLimit: 10,
        queueLimit: 0,
        connectTimeout: 8000,
        ...(fallback || {}),
        ...custom,
        host: customHost,
        port: customPort
      };
      if (!merged.user || !merged.password || !merged.database) {
        throw new Error('未配置完整的草料数据库连接参数');
      }
      return mysql.createPool(merged);
    }

    const effective = resolveEffectiveCaoliaoDbConfig();
    if (!effective) {
      throw new Error('未配置有效的草料 RDS 数据库连接参数（请检查环境变量或草料同步设置）');
    }
    const nextKey = `${effective.host}:${effective.port}/${effective.database}/${effective.user}`;
    if (!caoliaoDbPool || caoliaoDbPoolKey !== nextKey) {
      if (caoliaoDbPool) {
        caoliaoDbPool.end().catch(() => {});
      }
      caoliaoDbPool = mysql.createPool(effective);
      caoliaoDbPoolKey = nextKey;
    }
    return caoliaoDbPool;
  }

  // 17.1 ~ 17.7.2 草料 RDS 查询、扫码联动、设备活码同步与对账路由已模块化拆分至 server/caoliaoRdsRoutes.ts

  // =========================================================================
  // 17.9 草料二维码 Webhook 回调接收、报修任务自动转化与审计日志引擎
  // =========================================================================
  const CAOLIAO_WEBHOOK_LOGS_FILE = path.join(DATA_DIR, 'caoliao_webhook_logs.json');
  const CAOLIAO_SYNC_CONFIG_FILE = path.join(DATA_DIR, 'caoliao_sync_config.json');

  // 22大类医疗器械分类标准与草料活码模板映射基线（统一归口至草料「医疗设备」根目录 category_id=27368038）
  const DEFAULT_MEDICAL_ROOT_DIR = '医疗设备';
  const DEFAULT_MEDICAL_ROOT_CATEGORY_ID = 27368038;
  const DEFAULT_MEDICAL_ROOT_TEMPLATE_ID = '131886095';

  const DEFAULT_22_CATEGORY_MAPPINGS: CaoliaoCategoryMappingRule[] = [
    { id: 'rule-01', sourceCategoryCode: '01', sourceCategoryName: '有源手术器械', targetCaoliaoDirectory: DEFAULT_MEDICAL_ROOT_DIR, targetTemplateId: DEFAULT_MEDICAL_ROOT_TEMPLATE_ID, targetTemplateName: '医疗设备标准码（医疗设备根目录）', qrColorTheme: 'rose', labelSpec: '80x50', repairFormId: 'table_d233', autoSyncRepair: true, enabled: true, priority: 1, matchedCount: 18, notes: '统一归口「医疗设备」根目录，覆盖麻醉手术科高频手术系统与超声刀' },
    { id: 'rule-02', sourceCategoryCode: '02', sourceCategoryName: '无源手术器械', targetCaoliaoDirectory: DEFAULT_MEDICAL_ROOT_DIR, targetTemplateId: DEFAULT_MEDICAL_ROOT_TEMPLATE_ID, targetTemplateName: '医疗设备标准码（医疗设备根目录）', qrColorTheme: 'slate', labelSpec: '60x40', repairFormId: 'table_d233', autoSyncRepair: true, enabled: true, priority: 2, matchedCount: 45, notes: '统一归口「医疗设备」根目录，覆盖骨科与普外科基础器械包' },
    { id: 'rule-03', sourceCategoryCode: '03', sourceCategoryName: '神经和心血管手术器械', targetCaoliaoDirectory: DEFAULT_MEDICAL_ROOT_DIR, targetTemplateId: DEFAULT_MEDICAL_ROOT_TEMPLATE_ID, targetTemplateName: '医疗设备标准码（医疗设备根目录）', qrColorTheme: 'rose', labelSpec: '80x50', repairFormId: 'table_d233', autoSyncRepair: true, enabled: true, priority: 3, matchedCount: 12, notes: '统一归口「医疗设备」根目录，覆盖心内介入导管室与血流储备设备' },
    { id: 'rule-04', sourceCategoryCode: '04', sourceCategoryName: '骨科手术器械', targetCaoliaoDirectory: DEFAULT_MEDICAL_ROOT_DIR, targetTemplateId: DEFAULT_MEDICAL_ROOT_TEMPLATE_ID, targetTemplateName: '医疗设备标准码（医疗设备根目录）', qrColorTheme: 'amber', labelSpec: '80x50', repairFormId: 'table_d233', autoSyncRepair: true, enabled: true, priority: 4, matchedCount: 22, notes: '统一归口「医疗设备」根目录，覆盖骨科开颅与截骨动力系统' },
    { id: 'rule-05', sourceCategoryCode: '05', sourceCategoryName: '放射治疗器械', targetCaoliaoDirectory: DEFAULT_MEDICAL_ROOT_DIR, targetTemplateId: DEFAULT_MEDICAL_ROOT_TEMPLATE_ID, targetTemplateName: '医疗设备标准码（医疗设备根目录）', qrColorTheme: 'purple', labelSpec: '100x70', repairFormId: 'table_d233', autoSyncRepair: true, enabled: true, priority: 5, matchedCount: 6, notes: '统一归口「医疗设备」根目录（兼容射线装置模板 131833878）' },
    { id: 'rule-06', sourceCategoryCode: '06', sourceCategoryName: '医用成像器械', targetCaoliaoDirectory: DEFAULT_MEDICAL_ROOT_DIR, targetTemplateId: DEFAULT_MEDICAL_ROOT_TEMPLATE_ID, targetTemplateName: '医疗设备标准码（医疗设备根目录）', qrColorTheme: 'blue', labelSpec: '100x70', repairFormId: 'table_d233', autoSyncRepair: true, enabled: true, priority: 6, matchedCount: 38, notes: '统一归口「医疗设备」根目录，覆盖CT/MRI/DR/超声（兼容射线装置模板）' },
    { id: 'rule-07', sourceCategoryCode: '07', sourceCategoryName: '医用诊察和监护器械', targetCaoliaoDirectory: DEFAULT_MEDICAL_ROOT_DIR, targetTemplateId: DEFAULT_MEDICAL_ROOT_TEMPLATE_ID, targetTemplateName: '医疗设备标准码（医疗设备根目录）', qrColorTheme: 'emerald', labelSpec: '80x50', repairFormId: 'table_d233', autoSyncRepair: true, enabled: true, priority: 7, matchedCount: 142, notes: '统一归口「医疗设备」根目录，覆盖病人监护仪/心电图机/除颤监护仪' },
    { id: 'rule-08', sourceCategoryCode: '08', sourceCategoryName: '呼吸、麻醉和急救器械', targetCaoliaoDirectory: DEFAULT_MEDICAL_ROOT_DIR, targetTemplateId: DEFAULT_MEDICAL_ROOT_TEMPLATE_ID, targetTemplateName: '医疗设备标准码（医疗设备根目录）', qrColorTheme: 'rose', labelSpec: '80x50', repairFormId: 'table_d233', autoSyncRepair: true, enabled: true, priority: 8, matchedCount: 86, notes: '统一归口「医疗设备」根目录，覆盖呼吸机/麻醉机/除颤仪/心肺复苏机' },
    { id: 'rule-09', sourceCategoryCode: '09', sourceCategoryName: '物理治疗及康复设备', targetCaoliaoDirectory: DEFAULT_MEDICAL_ROOT_DIR, targetTemplateId: DEFAULT_MEDICAL_ROOT_TEMPLATE_ID, targetTemplateName: '医疗设备标准码（医疗设备根目录）', qrColorTheme: 'slate', labelSpec: '60x40', repairFormId: 'table_d233', autoSyncRepair: true, enabled: true, priority: 9, matchedCount: 29, notes: '统一归口「医疗设备」根目录，覆盖康复理疗与冲击波设备' },
    { id: 'rule-10', sourceCategoryCode: '10', sourceCategoryName: '输血、透析和体外循环器械', targetCaoliaoDirectory: DEFAULT_MEDICAL_ROOT_DIR, targetTemplateId: DEFAULT_MEDICAL_ROOT_TEMPLATE_ID, targetTemplateName: '医疗设备标准码（医疗设备根目录）', qrColorTheme: 'blue', labelSpec: '80x50', repairFormId: 'table_d233', autoSyncRepair: true, enabled: true, priority: 10, matchedCount: 48, notes: '统一归口「医疗设备」根目录，覆盖血液透析机/反渗水处理系统' },
    { id: 'rule-11', sourceCategoryCode: '11', sourceCategoryName: '医疗器械消毒灭菌器械', targetCaoliaoDirectory: DEFAULT_MEDICAL_ROOT_DIR, targetTemplateId: DEFAULT_MEDICAL_ROOT_TEMPLATE_ID, targetTemplateName: '医疗设备标准码（医疗设备根目录）', qrColorTheme: 'amber', labelSpec: '80x50', repairFormId: 'table_d233', autoSyncRepair: true, enabled: true, priority: 11, matchedCount: 16, notes: '统一归口「医疗设备」根目录，覆盖低温等离子与消毒灭菌设备' },
    { id: 'rule-12', sourceCategoryCode: '12', sourceCategoryName: '有源植入器械', targetCaoliaoDirectory: DEFAULT_MEDICAL_ROOT_DIR, targetTemplateId: DEFAULT_MEDICAL_ROOT_TEMPLATE_ID, targetTemplateName: '医疗设备标准码（医疗设备根目录）', qrColorTheme: 'slate', labelSpec: '60x40', repairFormId: 'table_d233', autoSyncRepair: false, enabled: true, priority: 12, matchedCount: 4, notes: '统一归口「医疗设备」根目录，覆盖起搏器程控仪等设备' },
    { id: 'rule-13', sourceCategoryCode: '13', sourceCategoryName: '无源植入器械', targetCaoliaoDirectory: DEFAULT_MEDICAL_ROOT_DIR, targetTemplateId: DEFAULT_MEDICAL_ROOT_TEMPLATE_ID, targetTemplateName: '医疗设备标准码（医疗设备根目录）', qrColorTheme: 'slate', labelSpec: 'compact_round', repairFormId: 'table_d233', autoSyncRepair: false, enabled: true, priority: 13, matchedCount: 0, notes: '统一归口「医疗设备」根目录，覆盖无源植入配套工具' },
    { id: 'rule-14', sourceCategoryCode: '14', sourceCategoryName: '注输、护理和防护器械', targetCaoliaoDirectory: DEFAULT_MEDICAL_ROOT_DIR, targetTemplateId: DEFAULT_MEDICAL_ROOT_TEMPLATE_ID, targetTemplateName: '医疗设备标准码（医疗设备根目录）', qrColorTheme: 'emerald', labelSpec: '60x40', repairFormId: 'table_d233', autoSyncRepair: true, enabled: true, priority: 14, matchedCount: 198, notes: '统一归口「医疗设备」根目录，覆盖双通道微量注射泵/精准输液泵' },
    { id: 'rule-15', sourceCategoryCode: '15', sourceCategoryName: '患者承载器械', targetCaoliaoDirectory: DEFAULT_MEDICAL_ROOT_DIR, targetTemplateId: DEFAULT_MEDICAL_ROOT_TEMPLATE_ID, targetTemplateName: '医疗设备标准码（医疗设备根目录）', qrColorTheme: 'slate', labelSpec: '60x40', repairFormId: 'table_d233', autoSyncRepair: true, enabled: true, priority: 15, matchedCount: 52, notes: '统一归口「医疗设备」根目录，覆盖电动病床与手术转运床' },
    { id: 'rule-16', sourceCategoryCode: '16', sourceCategoryName: '眼科器械', targetCaoliaoDirectory: DEFAULT_MEDICAL_ROOT_DIR, targetTemplateId: DEFAULT_MEDICAL_ROOT_TEMPLATE_ID, targetTemplateName: '医疗设备标准码（医疗设备根目录）', qrColorTheme: 'slate', labelSpec: '80x50', repairFormId: 'table_d233', autoSyncRepair: true, enabled: true, priority: 16, matchedCount: 14, notes: '统一归口「医疗设备」根目录，覆盖裂隙灯显微镜与超乳玻切一体机' },
    { id: 'rule-17', sourceCategoryCode: '17', sourceCategoryName: '口腔科器械', targetCaoliaoDirectory: DEFAULT_MEDICAL_ROOT_DIR, targetTemplateId: DEFAULT_MEDICAL_ROOT_TEMPLATE_ID, targetTemplateName: '医疗设备标准码（医疗设备根目录）', qrColorTheme: 'slate', labelSpec: '80x50', repairFormId: 'table_d233', autoSyncRepair: true, enabled: true, priority: 17, matchedCount: 18, notes: '统一归口「医疗设备」根目录，覆盖口腔综合治疗台与种植机' },
    { id: 'rule-18', sourceCategoryCode: '18', sourceCategoryName: '妇产科、辅助生殖和避孕器械', targetCaoliaoDirectory: DEFAULT_MEDICAL_ROOT_DIR, targetTemplateId: DEFAULT_MEDICAL_ROOT_TEMPLATE_ID, targetTemplateName: '医疗设备标准码（医疗设备根目录）', qrColorTheme: 'rose', labelSpec: '80x50', repairFormId: 'table_d233', autoSyncRepair: true, enabled: true, priority: 18, matchedCount: 26, notes: '统一归口「医疗设备」根目录，覆盖胎心监护仪与产科设备' },
    { id: 'rule-19', sourceCategoryCode: '19', sourceCategoryName: '医用康复器具', targetCaoliaoDirectory: DEFAULT_MEDICAL_ROOT_DIR, targetTemplateId: DEFAULT_MEDICAL_ROOT_TEMPLATE_ID, targetTemplateName: '医疗设备标准码（医疗设备根目录）', qrColorTheme: 'slate', labelSpec: '60x40', repairFormId: 'table_d233', autoSyncRepair: true, enabled: true, priority: 19, matchedCount: 11, notes: '统一归口「医疗设备」根目录，覆盖康复训练与移位设备' },
    { id: 'rule-20', sourceCategoryCode: '20', sourceCategoryName: '中医器械', targetCaoliaoDirectory: DEFAULT_MEDICAL_ROOT_DIR, targetTemplateId: DEFAULT_MEDICAL_ROOT_TEMPLATE_ID, targetTemplateName: '医疗设备标准码（医疗设备根目录）', qrColorTheme: 'amber', labelSpec: '60x40', repairFormId: 'table_d233', autoSyncRepair: true, enabled: true, priority: 20, matchedCount: 15, notes: '统一归口「医疗设备」根目录，覆盖电针与中医熏蒸理疗仪' },
    { id: 'rule-21', sourceCategoryCode: '21', sourceCategoryName: '医用软件', targetCaoliaoDirectory: DEFAULT_MEDICAL_ROOT_DIR, targetTemplateId: DEFAULT_MEDICAL_ROOT_TEMPLATE_ID, targetTemplateName: '医疗设备标准码（医疗设备根目录）', qrColorTheme: 'purple', labelSpec: 'compact_round', repairFormId: 'table_d233', autoSyncRepair: true, enabled: true, priority: 21, matchedCount: 8, notes: '统一归口「医疗设备」根目录，覆盖AI影像诊断与临床工作站软件' },
    { id: 'rule-22', sourceCategoryCode: '22', sourceCategoryName: '临床检验器械', targetCaoliaoDirectory: DEFAULT_MEDICAL_ROOT_DIR, targetTemplateId: DEFAULT_MEDICAL_ROOT_TEMPLATE_ID, targetTemplateName: '医疗设备标准码（医疗设备根目录）', qrColorTheme: 'emerald', labelSpec: '100x70', repairFormId: 'table_d233', autoSyncRepair: true, enabled: true, priority: 22, matchedCount: 64, notes: '统一归口「医疗设备」根目录，覆盖全自动生化免疫与血球分析仪' }
  ];

  const defaultCaoliaoSyncConfig: CaoliaoSyncConfig = {
    apiKey: '',
    corpId: String(process.env.CAOLIAO_CORP_ID || '').trim(),
    apiBaseUrl: 'https://openapi.clewm.net/v2',
    connectionMode: 'rds_and_api',
    autoSyncIntervalMinutes: 30,
    enableAutoPullRepairs: true,
    enableAutoPushStatus: true,
    enableAutoCreateQr: true,
    defaultDirectory: DEFAULT_MEDICAL_ROOT_DIR,
    defaultCategoryId: DEFAULT_MEDICAL_ROOT_CATEGORY_ID,
    defaultTemplateId: DEFAULT_MEDICAL_ROOT_TEMPLATE_ID,
    categoryMappings: DEFAULT_22_CATEGORY_MAPPINGS,
    lastSyncTime: new Date().toISOString().replace('T', ' ').slice(0, 19),
    lastTestTime: new Date().toISOString().replace('T', ' ').slice(0, 19),
    lastTestStatus: 'success',
    lastTestMessage: '草料开放平台 OpenAPI v2 网关与阿里云 RDS MySQL 双通道连通正常（已对齐「医疗设备」根目录）'
  };

  function loadCaoliaoSyncConfig(): CaoliaoSyncConfig {
    try {
      if (fs.existsSync(CAOLIAO_SYNC_CONFIG_FILE)) {
        const raw = fs.readFileSync(CAOLIAO_SYNC_CONFIG_FILE, 'utf8');
        const parsed = JSON.parse(raw);
        if (parsed && Array.isArray(parsed.categoryMappings)) {
          const legacyDirNames = new Set(['五莲县人民医院在册医疗设备', '医疗设备全生命周期', '']);
          const normalizedDir = legacyDirNames.has(String(parsed.defaultDirectory || '').trim())
            ? DEFAULT_MEDICAL_ROOT_DIR
            : String(parsed.defaultDirectory).trim();
          return {
            ...parsed,
            defaultDirectory: normalizedDir,
            defaultCategoryId: Number(parsed.defaultCategoryId) || DEFAULT_MEDICAL_ROOT_CATEGORY_ID,
            defaultTemplateId: String(parsed.defaultTemplateId || DEFAULT_MEDICAL_ROOT_TEMPLATE_ID).trim() || DEFAULT_MEDICAL_ROOT_TEMPLATE_ID
          };
        }
      }
    } catch (e) {
      console.warn('[Caoliao Config] Load error, using default:', e);
    }
    return defaultCaoliaoSyncConfig;
  }

  function saveCaoliaoSyncConfig(cfg: CaoliaoSyncConfig) {
    try {
      atomicWriteJsonFile(CAOLIAO_SYNC_CONFIG_FILE, cfg);
    } catch (e) {
      console.error('[Caoliao Config] Save error:', e);
    }
  }

  // 审计日志持久化
  const INITIAL_SEED_WEBHOOK_LOGS = [
    {
      id: 'LOG-CL-001',
      timestamp: '2026-10-16 08:05:21',
      source: '草料二维码扫码 Webhook',
      endpoint: '/api/caoliao/webhook',
      event: 'form_submitted',
      codeId: '131886095',
      codeName: '重症医学科-迈瑞病人监护仪',
      recordNo: 'REC-20261016-011',
      reporterName: '林瑞芳 (ICU护士长)',
      reporterPhone: '13863371002',
      sn: 'MR-BENEVIEW-T8-001',
      department: '重症医学科 (ICU)',
      faultDescription: '病人监护仪心电导联阻抗报警，SpO2血氧探头插头松动无波形显示，危重患者床旁需紧急处置',
      photoUrl: 'https://images.unsplash.com/photo-1516549655169-df83a0774514?auto=format&fit=crop&w=800&q=80',
      matchedEquipmentId: 'EQ-001',
      matchedEquipmentName: '迈瑞病人监护仪 (BeneView T8)',
      matchedDepartment: '重症医学科',
      parseStatus: 'success',
      urgency: 'P1',
      responseTimeMs: 38,
      createdWorkOrderId: 'WO-CL-882101',
      errorMessage: null,
      rawPayload: {
        event: 'form_submitted',
        code_id: '131886095',
        '码名称': '重症医学科-迈瑞病人监护仪',
        '记录编号': 'REC-20261016-011',
        '故障表现_2645349': '病人监护仪心电导联阻抗报警，SpO2血氧探头插头松动无波形显示',
        '报修人姓名_2645353': '林瑞芳 (ICU护士长)',
        '报修人手机_2645354': '13863371002',
        '出厂编号_2647283': 'MR-BENEVIEW-T8-001'
      }
    },
    {
      id: 'LOG-CL-002',
      timestamp: '2026-10-16 07:42:10',
      source: '草料二维码扫码 Webhook',
      endpoint: '/api/caoliao/webhook',
      event: 'form_submitted',
      codeId: '131886096',
      codeName: '医学影像科-西门子64排螺旋CT',
      recordNo: 'REC-20261016-009',
      reporterName: '赵庆华 (放射技师长)',
      reporterPhone: '13963388112',
      sn: 'SOMATOM-DEF-AS-2019-09',
      department: '医学影像科',
      faultDescription: '机架旋转自检报错 ERR-7402，高压发生器逆变打火，急诊扫描受阻，需工程师进场复位',
      photoUrl: 'https://images.unsplash.com/photo-1579684385127-1ef15d508118?auto=format&fit=crop&w=800&q=80',
      matchedEquipmentId: 'EQ-002',
      matchedEquipmentName: '西门子 64排螺旋CT (SOMATOM Definition AS)',
      matchedDepartment: '医学影像科',
      parseStatus: 'success',
      urgency: 'P2',
      responseTimeMs: 42,
      createdWorkOrderId: 'WO-CL-882102',
      errorMessage: null,
      rawPayload: {
        event: 'form_submitted',
        code_id: '131886096',
        '码名称': '医学影像科-西门子64排螺旋CT',
        '记录编号': 'REC-20261016-009',
        '出厂编号_2647283': 'SOMATOM-DEF-AS-2019-09'
      }
    },
    {
      id: 'LOG-CL-003',
      timestamp: '2026-10-16 06:18:45',
      source: '草料二维码扫码 Webhook',
      endpoint: '/api/caoliao/webhook',
      event: 'form_submitted',
      codeId: '131889999',
      codeName: '急诊科-未知转运输液泵',
      recordNo: 'REC-20261016-003',
      reporterName: '周小芳 (急诊护士)',
      reporterPhone: '13763399001',
      sn: 'SN-UNKNOWN-9981',
      department: '急诊科',
      faultDescription: '车载转运输液泵气泡探测频繁误报，无法输入滴速',
      photoUrl: '',
      matchedEquipmentId: null,
      matchedEquipmentName: '未精准匹配',
      matchedDepartment: '急诊科 (待人工核验)',
      parseStatus: 'device_not_found',
      urgency: 'P2',
      responseTimeMs: 51,
      createdWorkOrderId: 'WO-CL-882103 (待关联)',
      errorMessage: '【设备关联失败】未能基于出厂编号 [SN-UNKNOWN-9981] 或草料活码 [131889999] 匹配到系统在册唯一设备，已归入未知待人工关联设备池。',
      rawPayload: {
        event: 'form_submitted',
        code_id: '131889999',
        '码名称': '急诊科-未知转运输液泵',
        '记录编号': 'REC-20261016-003',
        '出厂编号_2647283': 'SN-UNKNOWN-9981'
      }
    }
  ];

  let caoliaoWebhookLogs: any[] = (() => {
    try {
      if (fs.existsSync(CAOLIAO_WEBHOOK_LOGS_FILE)) {
        const raw = fs.readFileSync(CAOLIAO_WEBHOOK_LOGS_FILE, 'utf8');
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed) && parsed.length > 0) return parsed;
      }
    } catch (e) {
      console.warn('[Caoliao Logs] Load error, using initial seed:', e);
    }
    return INITIAL_SEED_WEBHOOK_LOGS;
  })();

  function saveCaoliaoWebhookLogs(logs: any[]) {
    try {
      atomicWriteJsonFile(CAOLIAO_WEBHOOK_LOGS_FILE, logs.slice(0, 200));
    } catch (e) {
      console.error('[Caoliao Logs] Save error:', e);
    }
  }

  const CAOLIAO_MERGE_EXCLUSIONS_FILE = path.join(DATA_DIR, 'caoliao_merge_exclusions.json');

  interface CaoliaoMergeExclusion {
    primaryRecordNo: string;
    followupRecordNo: string;
    primaryWorkOrderId?: string;
    splitAt: string;
    splitBy: string;
    reason?: string;
  }

  function loadCaoliaoMergeExclusions(): CaoliaoMergeExclusion[] {
    try {
      if (fs.existsSync(CAOLIAO_MERGE_EXCLUSIONS_FILE)) {
        const parsed = JSON.parse(fs.readFileSync(CAOLIAO_MERGE_EXCLUSIONS_FILE, 'utf8'));
        if (Array.isArray(parsed)) return parsed;
      }
    } catch (e) {
      console.warn('[Caoliao Exclusions] Load error:', e);
    }
    return [];
  }

  let caoliaoMergeExclusions: CaoliaoMergeExclusion[] = loadCaoliaoMergeExclusions();

  function saveCaoliaoMergeExclusions(list: CaoliaoMergeExclusion[]) {
    try {
      atomicWriteJsonFile(CAOLIAO_MERGE_EXCLUSIONS_FILE, list.slice(-500));
    } catch (e) {
      console.error('[Caoliao Exclusions] Save error:', e);
    }
  }

  function normalizeCaoliaoRecNo(val: any): string {
    return String(val || '').trim().toUpperCase();
  }

  function isCaoliaoPairExcluded(primaryKey: string, followupKey: string): boolean {
    const p = normalizeCaoliaoRecNo(primaryKey);
    const f = normalizeCaoliaoRecNo(followupKey);
    if (!p || !f) return false;
    return caoliaoMergeExclusions.some(
      ex =>
        (normalizeCaoliaoRecNo(ex.primaryRecordNo) === p || normalizeCaoliaoRecNo(ex.primaryWorkOrderId) === p) &&
        normalizeCaoliaoRecNo(ex.followupRecordNo) === f
    );
  }

  function collectSafeMediaUrls(...sources: any[]): string[] {
    const seen = new Set<string>();
    const out: string[] = [];
    const pushUrl = (raw: any) => {
      if (!raw) return;
      if (Array.isArray(raw)) {
        raw.forEach(pushUrl);
        return;
      }
      for (const part of String(raw).split(',')) {
        const trimmed = part.trim();
        if (!trimmed) continue;
        if (!/^https?:\/\//i.test(trimmed) && !trimmed.startsWith('/')) continue;
        if (!seen.has(trimmed)) {
          seen.add(trimmed);
          out.push(trimmed);
        }
      }
    };
    sources.forEach(pushUrl);
    return out;
  }

  function isCaoliaoMaintenanceLog(log: any): boolean {
    if (!log) return false;
    const raw = log.rawPayload || {};
    return Boolean(
      raw.isMaintenanceRecord ||
      String(raw['表单名称'] || '').includes('维保') ||
      String(log.endpoint || '').includes('table_d237') ||
      String(log.source || '').includes('维保记录')
    );
  }

  function isCaoliaoFaultRepairMaintenanceLog(log: any): boolean {
    if (!isCaoliaoMaintenanceLog(log)) return false;
    const raw = log.rawPayload || {};
    const project = String(raw.maintenanceProject || raw['项目_2794514'] || '').trim();
    const desc = String(log.faultDescription || raw['故障表现'] || raw.solutionDescription || '').trim();
    const combined = `${project} ${desc}`;
    if (/初效|中效|高效|HEPA|滤网更换|更换滤网/i.test(combined) && !/故障维修/.test(combined)) {
      return false;
    }
    if (/故障维修|故障抢修|紧急维修|故障排除|故障处理|报修处置/.test(combined)) {
      return true;
    }
    if (/巡检|预防性保养|定期保养|常规保养|日常保养|质控|计量|检定|校准|清洁|消毒/.test(project || desc)) {
      return false;
    }
    return /维修|抢修|换件|修复/.test(project || desc);
  }

  function isCaoliaoMaintenanceResolved(logOrMeta: any): boolean {
    const raw = logOrMeta?.rawPayload || logOrMeta || {};
    const resultText = String(raw.maintenanceResult || raw['结果_2648791'] || logOrMeta?.maintenanceResult || '').trim();
    const statusText = String(raw['当前状态'] || raw['处理进度'] || '').trim();
    const descText = String(logOrMeta?.faultDescription || raw['故障表现'] || '').trim();
    const probe = `${resultText} ${statusText} ${descText}`;
    if (/待配件|等待配件|需外协|暂未修复|未修复|无法修复|停机待修|待报废|未解决/.test(resultText || probe)) {
      return false;
    }
    return /完好待用|完好|正常运行|正常|已修复|已完成|合格|已解决/.test(resultText || statusText || descText);
  }

  function isOrderStandaloneMaintenance(order: any): boolean {
    if (!order) return false;
    if (Array.isArray(order.mergedFollowupRecords) && order.mergedFollowupRecords.length > 0) return false;
    const recNo = normalizeCaoliaoRecNo(order.caoliaoRecordNo);
    if (recNo) {
      const log = caoliaoWebhookLogs.find(l => normalizeCaoliaoRecNo(l.recordNo) === recNo);
      if (log) return isCaoliaoMaintenanceLog(log);
    }
    return Boolean(order.clinicalFeedback && String(order.clinicalFeedback).startsWith('维保结果：'));
  }

  function findMatchedEquipmentForRecord(equipmentId?: string | null, codeId?: string | null, sn?: string | null) {
    return (
      (equipmentId ? equipmentStore.find(e => e.id === equipmentId) : undefined) ||
      (codeId ? equipmentStore.find(e => e.codeId && String(e.codeId).trim() === String(codeId).trim()) : undefined) ||
      (sn ? equipmentStore.find(e => e.sn && e.sn.trim().toLowerCase() === String(sn).trim().toLowerCase()) : undefined)
    );
  }

  function computeRealDowntimeHours(reportTime?: string, endTime?: string, fallback: number = 0.1): number {
    const startMs = parseComparableTime(reportTime);
    const endMs = parseComparableTime(endTime);
    if (startMs > 0 && endMs > 0 && endMs >= startMs) {
      return Math.max(0.1, Number(((endMs - startMs) / 3600000).toFixed(1)));
    }
    return fallback;
  }

  function dismissResolvedOrderAlert(recNo?: string) {
    const norm = normalizeCaoliaoRecNo(recNo);
    if (!norm) return;
    try {
      if (typeof caoliaoAlertState !== 'undefined' && caoliaoAlertState) {
        if (!caoliaoAlertState.dismissedRecordNos.includes(norm)) {
          caoliaoAlertState.dismissedRecordNos.push(norm);
          saveCaoliaoAlertState(caoliaoAlertState);
        }
      }
      if (typeof latestRepairAlert !== 'undefined' && latestRepairAlert && normalizeCaoliaoRecNo(latestRepairAlert.rawRecordNo) === norm) {
        latestRepairAlert = { ...latestRepairAlert, isRead: true };
      }
    } catch {
      // ignore during early boot before alert state init
    }
  }

  function syncEquipmentRepairState(matchedEq: any, primaryOrder: any, absorbedFollowupRecNos: string[] = []): boolean {
    if (!matchedEq) return false;
    let dirty = false;
    const absorbedSet = new Set(absorbedFollowupRecNos.map(normalizeCaoliaoRecNo).filter(Boolean));
    const primaryRecNo = normalizeCaoliaoRecNo(primaryOrder?.caoliaoRecordNo);
    const prevRecords: any[] = Array.isArray(matchedEq.repairRecords) ? matchedEq.repairRecords : [];

    // 1. 移除已被吸收的维保单重复履历，并对同 recordNo 去重
    const seenRecNos = new Set<string>();
    const dedupedRecords: any[] = [];
    for (const r of prevRecords) {
      const rNo = normalizeCaoliaoRecNo(r.recordNo);
      if (rNo && absorbedSet.has(rNo) && r.workOrderId !== primaryOrder?.id) {
        dirty = true;
        continue;
      }
      if (rNo && seenRecNos.has(rNo)) {
        dirty = true;
        continue;
      }
      if (rNo) seenRecNos.add(rNo);
      dedupedRecords.push(r);
    }

    // 2. 将主工单合并后的闭环信息回写至对应设备维修履历条目
    if (primaryOrder) {
      const followups: string[] = Array.isArray(primaryOrder.followupCaoliaoRecordNos)
        ? primaryOrder.followupCaoliaoRecordNos
        : [];
      const orderStatusLabel =
        primaryOrder.status === 'closed'
          ? '已完成'
          : primaryOrder.status === 'waiting_parts'
          ? '待配件'
          : '处理中';
      const completionDate =
        primaryOrder.status === 'closed'
          ? String(primaryOrder.acceptanceTime || primaryOrder.repairFinishedTime || '').slice(0, 10) || undefined
          : undefined;
      const mergedChainHint =
        followups.length > 0 && primaryRecNo
          ? `【草料闭环 ${primaryRecNo} → ${followups.join(' / ')}】`
          : '';
      const resolvedSolution = primaryOrder.repairAction || primaryOrder.solutionDescription || '';
      const targetIdx = dedupedRecords.findIndex(
        r =>
          (primaryRecNo && normalizeCaoliaoRecNo(r.recordNo) === primaryRecNo) ||
          r.workOrderId === primaryOrder.id ||
          r.id === `REP-${primaryOrder.id}`
      );
      if (targetIdx >= 0) {
        const cur = dedupedRecords[targetIdx];
        const nextRec = {
          ...cur,
          workOrderId: primaryOrder.id,
          recordNo: primaryOrder.caoliaoRecordNo || cur.recordNo,
          followupRecordNos: followups.length > 0 ? followups : undefined,
          status: orderStatusLabel,
          completionDate,
          technician: primaryOrder.assignedEngineerName
            ? `${primaryOrder.assignedEngineerName}${followups.length > 0 ? ' (维保闭环)' : ''}`
            : cur.technician,
          resolution:
            followups.length > 0
              ? `${mergedChainHint}${resolvedSolution || cur.resolution || '现场维保修复完成'}${primaryOrder.totalDowntimeHours ? `（历时 ${primaryOrder.totalDowntimeHours}h）` : ''}`
              : resolvedSolution || cur.resolution,
          photoUrl: primaryOrder.photoUrl || cur.photoUrl,
          photoUrls: Array.isArray(primaryOrder.photoUrls) && primaryOrder.photoUrls.length > 0 ? primaryOrder.photoUrls : cur.photoUrls,
          acceptanceSignature: primaryOrder.acceptanceSignature || cur.acceptanceSignature,
          downtimeHours: primaryOrder.totalDowntimeHours
        };
        if (JSON.stringify(cur) !== JSON.stringify(nextRec)) {
          dedupedRecords[targetIdx] = nextRec;
          dirty = true;
        }
      }
    }

    if (dedupedRecords.length !== prevRecords.length || dirty) {
      matchedEq.repairRecords = dedupedRecords;
      matchedEq.repairCount = dedupedRecords.length;
      dirty = true;
    } else if (matchedEq.repairCount !== dedupedRecords.length) {
      matchedEq.repairCount = dedupedRecords.length;
      dirty = true;
    }

    // 3. 根据当前是否存在未结故障工单/晚于本次结案的新未结故障记录，自动校准设备运行状态
    const hasOpenOrdersOnEq = workOrdersStore.some(
      o =>
        (o.equipmentId === matchedEq.id || (matchedEq.codeId && o.caoliaoCodeId && String(o.caoliaoCodeId) === String(matchedEq.codeId))) &&
        o.status !== 'closed' &&
        o.status !== 'cancelled'
    );
    const primaryClosedMs =
      primaryOrder?.status === 'closed'
        ? parseComparableTime(primaryOrder.acceptanceTime || primaryOrder.repairFinishedTime || primaryOrder.reportTime)
        : 0;
    const hasNewerOpenRepairRecs = dedupedRecords.some(r => {
      if (r.status === '已完成') return false;
      if (primaryClosedMs > 0) {
        const recMs = parseComparableTime(r.faultDate || r.completionDate);
        // 晚于最新结案维保的未完成报修才阻断恢复正常（早期的历史孤立草料记录不阻断最新“完好待用”结论）
        return recMs > primaryClosedMs;
      }
      return true;
    });
    if (!hasOpenOrdersOnEq && !hasNewerOpenRepairRecs && matchedEq.status === '故障待修') {
      matchedEq.status = '正常运行';
      matchedEq.lastFaultReason = undefined;
      dirty = true;
    } else if ((hasOpenOrdersOnEq || hasNewerOpenRepairRecs) && matchedEq.status === '正常运行') {
      matchedEq.status = '故障待修';
      dirty = true;
    }

    return dirty;
  }

  function applyCaoliaoFollowupMerge(
    primaryOrder: any,
    followupMeta: {
      recordNo: string;
      originalWorkOrderId: string;
      recordId?: string;
      codeId?: string;
      maintenanceTime: string;
      engineerName: string;
      engineerPhone?: string;
      maintenanceProject?: string;
      faultDescription: string;
      solutionDescription?: string;
      maintenanceResult?: string;
      photoUrl?: string;
      photoUrls?: string[];
      acceptanceSignature?: string;
      isResolved: boolean;
      originalWorkOrderSnapshot?: any;
    },
    options: { mode: 'auto' | 'manual'; operator?: string }
  ): { merged: boolean; primaryOrder: any; equipDirty: boolean; logsDirty: boolean } {
    const fRecNo = normalizeCaoliaoRecNo(followupMeta.recordNo);
    const pRecNo = normalizeCaoliaoRecNo(primaryOrder.caoliaoRecordNo || primaryOrder.id);
    if (!fRecNo || fRecNo === pRecNo) {
      return { merged: false, primaryOrder, equipDirty: false, logsDirty: false };
    }

    const existingFollowupNos: string[] = Array.isArray(primaryOrder.followupCaoliaoRecordNos)
      ? primaryOrder.followupCaoliaoRecordNos.map(normalizeCaoliaoRecNo)
      : [];
    const existingFollowupRecords: any[] = Array.isArray(primaryOrder.mergedFollowupRecords)
      ? primaryOrder.mergedFollowupRecords
      : [];

    const nowStr = new Date().toISOString().replace('T', ' ').slice(0, 19);

    // 首次合并前保留主单快照，支持 100% 无损拆分撤销
    if (!primaryOrder.preMergeStateSnapshot) {
      primaryOrder.preMergeStateSnapshot = {
        status: primaryOrder.status || 'pending_dispatch',
        totalDowntimeHours: primaryOrder.totalDowntimeHours ?? 0.1,
        isSlaResponseMet: Boolean(primaryOrder.isSlaResponseMet),
        isSlaRepairMet: Boolean(primaryOrder.isSlaRepairMet),
        assignedEngineerName: primaryOrder.assignedEngineerName,
        repairAction: primaryOrder.repairAction,
        solutionDescription: primaryOrder.solutionDescription,
        repairFinishedTime: primaryOrder.repairFinishedTime,
        acceptanceTime: primaryOrder.acceptanceTime,
        acceptanceStaffName: primaryOrder.acceptanceStaffName,
        acceptanceSignature: primaryOrder.acceptanceSignature,
        clinicalFeedback: primaryOrder.clinicalFeedback
      };
    }

    // 捕获可能存在的独立维保工单快照，随后从工单池移除重复单
    const standaloneIdx = workOrdersStore.findIndex(
      o =>
        o.id !== primaryOrder.id &&
        (o.id === followupMeta.originalWorkOrderId || normalizeCaoliaoRecNo(o.caoliaoRecordNo) === fRecNo)
    );
    const standaloneSnapshot =
      followupMeta.originalWorkOrderSnapshot ||
      (standaloneIdx >= 0 ? JSON.parse(JSON.stringify(workOrdersStore[standaloneIdx])) : undefined);

    if (standaloneIdx >= 0) {
      workOrdersStore.splice(standaloneIdx, 1);
    }

    const cleanFollowupPhotos = collectSafeMediaUrls(followupMeta.photoUrl, followupMeta.photoUrls);
    const mergedPhotoUrls = collectSafeMediaUrls(primaryOrder.photoUrl, primaryOrder.photoUrls, cleanFollowupPhotos);
    const downtimeHours = computeRealDowntimeHours(
      primaryOrder.reportTime,
      followupMeta.maintenanceTime,
      primaryOrder.totalDowntimeHours || 0.1
    );

    const recordEntry = {
      recordNo: fRecNo,
      originalWorkOrderId: followupMeta.originalWorkOrderId || `WO-CL-${fRecNo}`,
      recordId: followupMeta.recordId,
      codeId: followupMeta.codeId || primaryOrder.caoliaoCodeId,
      maintenanceTime: followupMeta.maintenanceTime,
      engineerName: followupMeta.engineerName || '医工工程师',
      engineerPhone: followupMeta.engineerPhone || '',
      maintenanceProject: followupMeta.maintenanceProject || '故障维修',
      faultDescription: followupMeta.faultDescription || '',
      solutionDescription: followupMeta.solutionDescription || followupMeta.faultDescription || '',
      maintenanceResult: followupMeta.maintenanceResult || (followupMeta.isResolved ? '完好待用' : '处理中'),
      photoUrl: cleanFollowupPhotos[0] || '',
      photoUrls: cleanFollowupPhotos,
      acceptanceSignature: followupMeta.acceptanceSignature || '',
      mergedAt: nowStr,
      mergeMode: options.mode,
      mergedBy: options.operator || (options.mode === 'auto' ? '系统智能归并引擎' : '医工调度管理员'),
      originalWorkOrderSnapshot: standaloneSnapshot
    };

    if (!existingFollowupNos.includes(fRecNo)) {
      primaryOrder.followupCaoliaoRecordNos = [...existingFollowupNos, fRecNo];
    }
    const existingRecIdx = existingFollowupRecords.findIndex(r => normalizeCaoliaoRecNo(r.recordNo) === fRecNo);
    if (existingRecIdx >= 0) {
      primaryOrder.mergedFollowupRecords = existingFollowupRecords.map((r, i) =>
        i === existingRecIdx ? { ...r, ...recordEntry, originalWorkOrderSnapshot: r.originalWorkOrderSnapshot || standaloneSnapshot } : r
      );
    } else {
      primaryOrder.mergedFollowupRecords = [...existingFollowupRecords, recordEntry];
    }

    primaryOrder.photoUrls = mergedPhotoUrls;
    if (!primaryOrder.photoUrl && mergedPhotoUrls.length > 0) {
      primaryOrder.photoUrl = mergedPhotoUrls[0];
    }
    if (followupMeta.engineerName) {
      primaryOrder.assignedEngineerName = followupMeta.engineerName;
    }
    if (followupMeta.engineerPhone && !primaryOrder.assignedEngineerPhone) {
      primaryOrder.assignedEngineerPhone = followupMeta.engineerPhone;
    }
    const cleanSolution = followupMeta.solutionDescription || followupMeta.faultDescription || '';
    if (cleanSolution) {
      primaryOrder.solutionDescription = cleanSolution;
      primaryOrder.repairAction = cleanSolution;
    }
    if (followupMeta.acceptanceSignature) {
      primaryOrder.acceptanceSignature = followupMeta.acceptanceSignature;
      primaryOrder.acceptanceStaffName = '科室现场电子签字确认';
    }
    if (followupMeta.maintenanceResult) {
      primaryOrder.clinicalFeedback = `维保结果：${followupMeta.maintenanceResult}（草料维保单 ${fRecNo} 自动关联）`;
    }

    primaryOrder.totalDowntimeHours = downtimeHours;
    const slaLimit = primaryOrder.slaRepairLimitHours || 24;

    if (followupMeta.isResolved) {
      primaryOrder.status = 'closed';
      primaryOrder.repairFinishedTime = followupMeta.maintenanceTime.slice(0, 16);
      primaryOrder.acceptanceTime = followupMeta.maintenanceTime.slice(0, 16);
      primaryOrder.isSlaResponseMet = true;
      primaryOrder.isSlaRepairMet = downtimeHours <= slaLimit;
      dismissResolvedOrderAlert(primaryOrder.caoliaoRecordNo);
    } else {
      const resStr = String(followupMeta.maintenanceResult || followupMeta.faultDescription || '');
      if (/待配件|等待配件|备件/.test(resStr)) {
        primaryOrder.status = 'waiting_parts';
      } else if (primaryOrder.status === 'pending_dispatch' || primaryOrder.status === 'pre_dispatched') {
        primaryOrder.status = 'arrived_inspecting';
      }
      primaryOrder.isSlaResponseMet = true;
      primaryOrder.isSlaRepairMet = downtimeHours <= slaLimit;
    }

    // 回写草料同步审计日志的归并去向
    let logsDirty = false;
    const logIdx = caoliaoWebhookLogs.findIndex(l => normalizeCaoliaoRecNo(l.recordNo) === fRecNo);
    if (logIdx >= 0) {
      const targetLog = caoliaoWebhookLogs[logIdx];
      if (
        targetLog.mergedIntoWorkOrderId !== primaryOrder.id ||
        targetLog.mergedIntoRecordNo !== (primaryOrder.caoliaoRecordNo || primaryOrder.id) ||
        targetLog.mergeMode !== options.mode
      ) {
        caoliaoWebhookLogs[logIdx] = {
          ...targetLog,
          mergedIntoWorkOrderId: primaryOrder.id,
          mergedIntoRecordNo: primaryOrder.caoliaoRecordNo || primaryOrder.id,
          mergeMode: options.mode,
          mergedAt: nowStr
        };
        logsDirty = true;
      }
    }

    const matchedEq = findMatchedEquipmentForRecord(
      primaryOrder.equipmentId,
      primaryOrder.caoliaoCodeId || followupMeta.codeId,
      primaryOrder.equipmentSn
    );
    const equipDirty = syncEquipmentRepairState(matchedEq, primaryOrder, primaryOrder.followupCaoliaoRecordNos || []);

    return { merged: true, primaryOrder, equipDirty, logsDirty };
  }

  function reconcileLogsAndWorkOrders(): {
    mergedPairs: Array<{ primaryWorkOrderId: string; primaryRecordNo: string; followupRecordNo: string; equipmentName: string; downtimeHours: number }>;
    ordersDirty: boolean;
    equipDirty: boolean;
    logsDirty: boolean;
  } {
    let ordersDirty = false;
    let equipDirty = false;
    let logsDirty = false;
    const mergedPairs: Array<{ primaryWorkOrderId: string; primaryRecordNo: string; followupRecordNo: string; equipmentName: string; downtimeHours: number }> = [];

    // 按时间升序处理草料日志，确保先建立临床报修主单（如 L12282），再处理后续故障维修维保单（如 L12286）
    const chronologicalLogs = [...caoliaoWebhookLogs].sort((a, b) => {
      const tA = parseComparableTime(a.rawPayload?.create_time || a.timestamp);
      const tB = parseComparableTime(b.rawPayload?.create_time || b.timestamp);
      if (tA !== tB) return tA - tB;
      const nA = parseInt(String(a.recordNo || '').replace(/\D/g, ''), 10) || 0;
      const nB = parseInt(String(b.recordNo || '').replace(/\D/g, ''), 10) || 0;
      return nA - nB;
    });

    // 1. 将草料审计日志全量与派工单池、设备维修履历幂等对账，并自动合并同设备故障维修后续记录
    for (const log of chronologicalLogs) {
      const recNo = normalizeCaoliaoRecNo(log.recordNo);
      const fallbackWoId = recNo && /^L\d+$/i.test(recNo)
        ? `WO-CL-${recNo}`
        : `WO-CL-${String(log.id || '').replace(/\D/g, '').slice(-6) || 'AUTO'}`;
      const woId = log.createdWorkOrderId || fallbackWoId;

      const matchedEq = findMatchedEquipmentForRecord(log.matchedEquipmentId, log.codeId, log.sn);

      const safeLogDept = log.department && !/^https?:\/\//i.test(String(log.department)) ? log.department : '';
      if (log.department && /^https?:\/\//i.test(String(log.department))) {
        log.department = matchedEq?.department || log.matchedDepartment || (log.codeName?.includes('-') ? log.codeName.split('-')[0].trim() : '未识别科室');
        logsDirty = true;
      }
      const dept = matchedEq?.department || (log.matchedDepartment && !/^https?:\/\//i.test(String(log.matchedDepartment)) ? log.matchedDepartment : '') || safeLogDept || '功能检查科';
      const eqName = matchedEq?.name || log.matchedEquipmentName || log.codeName || '医疗设备';
      const group = determineBiomedicalGroup(dept, eqName);
      const reportTimeStr = log.rawPayload?.create_time
        ? String(log.rawPayload.create_time).replace('T', ' ').slice(0, 16)
        : (log.timestamp ? String(log.timestamp).replace('T', ' ').slice(0, 16) : new Date().toISOString().replace('T', ' ').slice(0, 16));
      const isMaintenanceLog = isCaoliaoMaintenanceLog(log);
      const isFaultRepairMaint = isCaoliaoFaultRepairMaintenanceLog(log);
      const isCompletedInLog = isMaintenanceLog
        ? isCaoliaoMaintenanceResolved(log)
        : (log.rawPayload?.['当前状态'] === '已完成' || log.rawPayload?.['处理进度'] === '已完成');
      const cleanPhotoUrls = collectSafeMediaUrls(log.photoUrl, log.rawPayload?.photoUrls, log.rawPayload?.['图片']);
      const cleanPhotoUrl = cleanPhotoUrls[0] || '';

      // 1a. 如果该维保单已被合并到某张主报修工单中，则保持幂等（确保不重生独立工单、同步日志标记和设备履历去重）
      if (recNo) {
        const alreadyMergedHost = workOrdersStore.find(
          o => Array.isArray(o.followupCaoliaoRecordNos) && o.followupCaoliaoRecordNos.map(normalizeCaoliaoRecNo).includes(recNo)
        );
        if (alreadyMergedHost) {
          const orphanIdx = workOrdersStore.findIndex(
            o => o.id !== alreadyMergedHost.id && (o.id === woId || normalizeCaoliaoRecNo(o.caoliaoRecordNo) === recNo)
          );
          if (orphanIdx >= 0) {
            workOrdersStore.splice(orphanIdx, 1);
            ordersDirty = true;
          }
          if (log.mergedIntoWorkOrderId !== alreadyMergedHost.id || log.mergedIntoRecordNo !== (alreadyMergedHost.caoliaoRecordNo || alreadyMergedHost.id)) {
            log.mergedIntoWorkOrderId = alreadyMergedHost.id;
            log.mergedIntoRecordNo = alreadyMergedHost.caoliaoRecordNo || alreadyMergedHost.id;
            log.mergeMode = log.mergeMode || 'auto';
            logsDirty = true;
          }
          if (matchedEq && syncEquipmentRepairState(matchedEq, alreadyMergedHost, alreadyMergedHost.followupCaoliaoRecordNos || [])) {
            equipDirty = true;
          }
          continue;
        }
      }

      // 1b. 若当前记录为「故障维修类」维保记录，按规则自动匹配同设备在维保时间之前最近的未结案故障报修单（不限时间窗口，遵守人工拆分豁免列表）
      if (isFaultRepairMaint && recNo) {
        const maintMs = parseComparableTime(log.rawPayload?.create_time || log.timestamp || reportTimeStr);
        const candidates = workOrdersStore.filter(o => {
          if (!o || o.id === woId || normalizeCaoliaoRecNo(o.caoliaoRecordNo) === recNo) return false;
          if (o.status === 'closed' || o.status === 'cancelled') return false;
          if (isOrderStandaloneMaintenance(o)) return false;

          const sameEquipById = Boolean(matchedEq && o.equipmentId && String(o.equipmentId) === String(matchedEq.id));
          const sameEquipByCode = Boolean(log.codeId && o.caoliaoCodeId && String(o.caoliaoCodeId).trim() === String(log.codeId).trim());
          const sameEquipBySn = Boolean(
            (matchedEq?.sn || log.sn) &&
            o.equipmentSn &&
            String(o.equipmentSn).trim().toLowerCase() === String(matchedEq?.sn || log.sn).trim().toLowerCase()
          );
          if (!sameEquipById && !sameEquipByCode && !sameEquipBySn) return false;

          const reportMs = parseComparableTime(o.reportTime);
          if (maintMs > 0 && reportMs > 0 && reportMs > maintMs) return false;

          if (isCaoliaoPairExcluded(o.caoliaoRecordNo || o.id, recNo)) return false;
          return true;
        });

        if (candidates.length > 0) {
          // 匹配最近一条未结故障报修单
          candidates.sort((a, b) => parseComparableTime(b.reportTime) - parseComparableTime(a.reportTime));
          const targetPrimary = candidates[0];
          const mergeRes = applyCaoliaoFollowupMerge(
            targetPrimary,
            {
              recordNo: recNo,
              originalWorkOrderId: woId,
              recordId: log.rawPayload?.record_id ? String(log.rawPayload.record_id) : undefined,
              codeId: log.codeId || matchedEq?.codeId || '',
              maintenanceTime: log.rawPayload?.create_time
                ? String(log.rawPayload.create_time).replace('T', ' ').slice(0, 19)
                : (log.timestamp ? String(log.timestamp).replace('T', ' ').slice(0, 19) : reportTimeStr),
              engineerName: log.reporterName || '医工工程师',
              engineerPhone: log.reporterPhone || '',
              maintenanceProject: log.rawPayload?.maintenanceProject || '故障维修',
              faultDescription: log.faultDescription || '',
              solutionDescription: log.rawPayload?.solutionDescription || log.faultDescription || '',
              maintenanceResult: log.rawPayload?.maintenanceResult || (isCompletedInLog ? '完好待用' : '处理中'),
              photoUrl: cleanPhotoUrl,
              photoUrls: cleanPhotoUrls,
              acceptanceSignature: log.rawPayload?.acceptanceSignature || log.rawPayload?.['科室签字_3473415'] || '',
              isResolved: isCompletedInLog
            },
            { mode: 'auto' }
          );
          if (mergeRes.merged) {
            ordersDirty = true;
            if (mergeRes.equipDirty) equipDirty = true;
            if (mergeRes.logsDirty) logsDirty = true;
            mergedPairs.push({
              primaryWorkOrderId: targetPrimary.id,
              primaryRecordNo: targetPrimary.caoliaoRecordNo || targetPrimary.id,
              followupRecordNo: recNo,
              equipmentName: targetPrimary.equipmentName,
              downtimeHours: targetPrimary.totalDowntimeHours
            });
            continue;
          }
        }
      }

      const existingOrderIdx = workOrdersStore.findIndex(
        o => o.id === woId || (recNo && normalizeCaoliaoRecNo(o.caoliaoRecordNo) === recNo)
      );

      if (existingOrderIdx < 0) {
        workOrdersStore.unshift({
          id: woId,
          equipmentId: log.matchedEquipmentId || matchedEq?.id || `EQ-CL-${log.codeId || 'AUTO'}`,
          equipmentName: eqName,
          equipmentModel: matchedEq?.model || '标准型号',
          equipmentSn: matchedEq?.sn || log.sn || (recNo ? `SN-${recNo}` : ''),
          internalNo: matchedEq?.internalNo || `CL-QR-${log.codeId || 'AUTO'}`,
          category: matchedEq?.category || '医用诊察和监护器械',
          department: dept,
          location: matchedEq?.location || `${dept} 诊疗室`,
          reporterName: log.reporterName || '医护人员',
          reporterPhone: log.reporterPhone || '',
          reportTime: reportTimeStr,
          priority: log.urgency === 'P1' ? 'P1_CRITICAL' : log.urgency === 'P2' ? 'P2_URGENT' : 'P3_STANDARD',
          workOrderType: log.rawPayload?.workOrderType || 'emergency_breakdown',
          faultDescription: recNo
            ? `【草料扫码单号 ${recNo}】${log.faultDescription || '运行异常'}`
            : (log.faultDescription || '运行异常'),
          status: isCompletedInLog ? 'closed' : 'pending_dispatch',
          assignedEngineerName: isCompletedInLog ? (log.reporterName || '医工工程师') : undefined,
          solutionDescription: log.rawPayload?.solutionDescription || (isCompletedInLog ? log.faultDescription : undefined),
          acceptanceTime: isCompletedInLog ? reportTimeStr : undefined,
          acceptanceStaffName: log.rawPayload?.acceptanceSignature ? '科室现场电子签字确认' : undefined,
          acceptanceSignature: log.rawPayload?.acceptanceSignature || undefined,
          clinicalFeedback: log.rawPayload?.maintenanceResult ? `维保结果：${log.rawPayload.maintenanceResult}` : undefined,
          biomedicalGroup: group,
          source: 'caoliao',
          caoliaoRecordId: recNo ? parseInt(recNo.replace(/\D/g, ''), 10) || 0 : 0,
          caoliaoRecordNo: recNo,
          caoliaoCodeId: log.codeId || matchedEq?.codeId || '',
          photoUrl: cleanPhotoUrl,
          photoUrls: cleanPhotoUrls,
          partsReplaced: [],
          totalRepairCost: 0,
          totalDowntimeHours: 0.2,
          slaResponseLimitMinutes: log.urgency === 'P1' ? 15 : log.urgency === 'P2' ? 30 : 120,
          slaRepairLimitHours: log.urgency === 'P1' ? 2 : log.urgency === 'P2' ? 4 : 24,
          isSlaResponseMet: isCompletedInLog,
          isSlaRepairMet: isCompletedInLog
        });
        ordersDirty = true;
      } else if (matchedEq) {
        const existingOrder = workOrdersStore[existingOrderIdx];
        const hasUrlDept = /^https?:\/\//i.test(String(existingOrder.department || '')) || /^https?:\/\//i.test(String(existingOrder.location || ''));
        const needsEnrich =
          hasUrlDept ||
          !existingOrder.equipmentModel ||
          existingOrder.equipmentModel === '在用标准型号' ||
          existingOrder.equipmentModel === '标准型号' ||
          existingOrder.equipmentId !== matchedEq.id ||
          existingOrder.equipmentName === '未精准匹配' ||
          existingOrder.equipmentName === '医疗设备';
        if (needsEnrich) {
          workOrdersStore[existingOrderIdx] = {
            ...existingOrder,
            equipmentId: matchedEq.id,
            equipmentName: matchedEq.name,
            equipmentModel: matchedEq.model || existingOrder.equipmentModel,
            equipmentSn: matchedEq.sn || existingOrder.equipmentSn,
            department: matchedEq.department || (!hasUrlDept ? existingOrder.department : dept),
            location: matchedEq.location || `${matchedEq.department || dept} 诊疗室`,
            caoliaoCodeId: matchedEq.codeId || existingOrder.caoliaoCodeId || log.codeId,
            photoUrl: cleanPhotoUrl || existingOrder.photoUrl,
            photoUrls: collectSafeMediaUrls(existingOrder.photoUrl, existingOrder.photoUrls, cleanPhotoUrls)
          };
          ordersDirty = true;
        }
      }

      const activeOrder = workOrdersStore.find(o => o.id === woId || (recNo && normalizeCaoliaoRecNo(o.caoliaoRecordNo) === recNo));
      const orderClosed = activeOrder?.status === 'closed' || isCompletedInLog;

      if (matchedEq) {
        const repList = Array.isArray(matchedEq.repairRecords) ? matchedEq.repairRecords : [];
        const hasRepair = repList.some(
          (r: any) =>
            (recNo && normalizeCaoliaoRecNo(r.recordNo) === recNo) ||
            (recNo && Array.isArray(r.followupRecordNos) && r.followupRecordNos.map(normalizeCaoliaoRecNo).includes(recNo)) ||
            r.workOrderId === woId ||
            r.id === `REP-${woId}` ||
            (log.rawPayload?.record_id && r.id === `REP-CL-${log.rawPayload.record_id}`)
        );

        if (!hasRepair) {
          const newRec: any = {
            id: log.rawPayload?.record_id ? `REP-CL-${log.rawPayload.record_id}` : `REP-${woId}`,
            equipmentId: matchedEq.id,
            equipmentName: matchedEq.name,
            equipmentSn: matchedEq.sn || log.sn || '',
            faultDate: log.timestamp ? String(log.timestamp).replace('T', ' ').slice(0, 19) : reportTimeStr,
            repairType: isMaintenanceLog ? '草料二维码维保记录' : '草料二维码扫码报修',
            faultDescription: recNo
              ? `【草料单号 ${recNo}】${log.faultDescription || '运行异常'} (填报人: ${log.reporterName || '医护'} 电话: ${log.reporterPhone || '未留'})`
              : (log.faultDescription || '现场扫码报修'),
            technician: activeOrder?.assignedEngineerName
              ? `${activeOrder.assignedEngineerName} (已处置记录)`
              : activeOrder?.proposedEngineerName
              ? `拟定: ${activeOrder.proposedEngineerName} (内部确认中)`
              : (log.reporterName ? `${log.reporterName} (手机: ${log.reporterPhone || '未留'})` : '待派工分配'),
            cost: 0,
            partsReplaced: isMaintenanceLog ? '现场维保' : '待检',
            resolution: activeOrder?.solutionDescription || `草料二维码实时同步建单 (工单号: ${woId})，已纳入全院闭环。`,
            status: orderClosed ? '已完成' : '处理中',
            completionDate: orderClosed ? reportTimeStr.slice(0, 10) : undefined,
            department: matchedEq.department,
            reporterName: log.reporterName,
            reporterPhone: log.reporterPhone,
            codeId: log.codeId || matchedEq.codeId,
            recordNo: recNo,
            photoUrl: cleanPhotoUrl,
            photoUrls: cleanPhotoUrls,
            source: 'caoliao',
            workOrderId: woId
          };
          matchedEq.repairRecords = [newRec, ...repList];
          matchedEq.repairCount = matchedEq.repairRecords.length;
          equipDirty = true;
        }

        if (activeOrder && syncEquipmentRepairState(matchedEq, activeOrder, activeOrder.followupCaoliaoRecordNos || [])) {
          equipDirty = true;
        }
      }
    }

    // 2. 将设备台账中未闭环的手工报修单同步补齐到统一派工单池
    for (const eq of equipmentStore) {
      const records = Array.isArray(eq.repairRecords) ? eq.repairRecords : [];
      for (const rec of records as any[]) {
        if (rec.status === '已完成') continue;
        if (rec.source === 'caoliao' || rec.recordNo) continue;
        const targetWoId = rec.workOrderId || rec.id;
        const existsInOrders = workOrdersStore.some(
          o => o.id === targetWoId || (rec.id && o.id === rec.id)
        );
        if (!existsInOrders) {
          workOrdersStore.unshift({
            id: targetWoId,
            equipmentId: eq.id,
            equipmentName: eq.name,
            equipmentModel: eq.model || '标准型号',
            equipmentSn: eq.sn || '',
            internalNo: eq.internalNo || '',
            category: eq.category || '通用医疗器械',
            department: rec.department || eq.department,
            location: eq.location || `${eq.department} 诊疗室`,
            reporterName: rec.reporterName || rec.technician || '临床医护',
            reporterPhone: rec.reporterPhone || '',
            reportTime: rec.faultDate ? String(rec.faultDate).slice(0, 16) : new Date().toISOString().replace('T', ' ').slice(0, 16),
            priority: (rec.repairType || '').includes('急') ? 'P1_CRITICAL' : 'P2_URGENT',
            workOrderType: 'emergency_breakdown',
            faultDescription: rec.faultDescription || '临床设备故障报修',
            status: 'pending_dispatch',
            biomedicalGroup: determineBiomedicalGroup(eq.department, eq.name),
            source: 'manual_repair',
            partsReplaced: [],
            totalRepairCost: Number(rec.cost) || 0,
            totalDowntimeHours: 0.2,
            slaResponseLimitMinutes: 30,
            slaRepairLimitHours: 4,
            isSlaResponseMet: false,
            isSlaRepairMet: false
          });
          ordersDirty = true;
        }
      }
    }

    if (ordersDirty) {
      savePersistentWorkOrders(workOrdersStore);
    }
    if (equipDirty) {
      savePersistentEquipment(equipmentStore);
    }
    if (logsDirty) {
      saveCaoliaoWebhookLogs(caoliaoWebhookLogs);
    }
    return { mergedPairs, ordersDirty, equipDirty, logsDirty };
  }

  // 最新报修弹出消息广播对象 (供监控大盘实时轮询与消息弹出)
  let latestRepairAlert: {
    id: string;
    timestamp: string;
    workOrderId: string;
    equipmentId: string;
    equipmentName: string;
    department: string;
    sn: string;
    reporterName: string;
    reporterPhone: string;
    faultDescription: string;
    urgency: 'P1' | 'P2' | 'P3';
    source: string;
    isRead: boolean;
    rawRecordNo?: string;
    photoUrl?: string;
  } | null = null;

  // 智能通用草料二维码 Webhook 数据解析器 (支持标准开放平台、嵌套 data、自定义表单字段及多种编码)
  function extractCaoliaoFields(rawInput: any) {
    let root = rawInput;
    if (typeof root === 'string') {
      try { root = JSON.parse(root); } catch (e) {}
    }
    const candidate = root?.data || root?.record || root?.form_data || root?.content || root || {};
    
    // 合并根层、candidate层及 fields 数组
    const fieldMap: Record<string, any> = { ...root, ...candidate };
    if (Array.isArray(candidate.fields)) {
      candidate.fields.forEach((f: any) => {
        if (f.field_name && f.value !== undefined) fieldMap[f.field_name] = f.value;
        if (f.field_id && f.value !== undefined) fieldMap[f.field_id] = f.value;
      });
    }
    if (Array.isArray(root.fields)) {
      root.fields.forEach((f: any) => {
        if (f.field_name && f.value !== undefined) fieldMap[f.field_name] = f.value;
        if (f.field_id && f.value !== undefined) fieldMap[f.field_id] = f.value;
      });
    }

    // 模糊键名匹配提取器（按关键字优先级顺序匹配，并支持排除签字/URL字段）
    const findVal = (
      keywords: string[],
      fallback: string = '',
      opts?: { excludeKeys?: string[]; rejectUrl?: boolean }
    ) => {
      const keys = Object.keys(fieldMap);
      for (const kw of keywords) {
        const lowerKw = kw.toLowerCase();
        for (const k of keys) {
          const lowerKey = k.toLowerCase();
          if (opts?.excludeKeys?.some(ex => lowerKey.includes(ex.toLowerCase()))) continue;
          if (lowerKey.includes(lowerKw)) {
            const val = fieldMap[k];
            if (val !== undefined && val !== null) {
              const strVal = typeof val === 'object' ? JSON.stringify(val) : String(val).trim();
              if (!strVal) continue;
              if (opts?.rejectUrl && /^https?:\/\//i.test(strVal)) continue;
              return strVal;
            }
          }
        }
      }
      return fallback;
    };

    const event = root?.event || root?.action || candidate?.event || 'form_submitted';
    const codeId = String(
      candidate?.code_id || root?.code_id || candidate?.codeId || root?.codeId ||
      candidate?.code_info?.code_id || root?.code_info?.code_id ||
      findVal(['码编号', 'code_id', 'codeid'], '')
    );
    const codeName = candidate?.code_name || root?.code_name || candidate?.codeName || root?.codeName ||
      findVal(['码名称', '基本信息', '设备名称', 'codename'], '草料扫码报修设备', { rejectUrl: true });
    const subcode = findVal(['子码编号', '子码', 'subcode', 'sub_code', 'sub_no'], '', { rejectUrl: true });
    const recordNo = candidate?.record_no || root?.record_no || candidate?.recordNo || root?.recordNo ||
      candidate?.record_id || root?.record_id ||
      findVal(['记录编号', '单号', 'record_no', 'recordno'], `REC-${Date.now().toString().slice(-8)}`, { rejectUrl: true });

    const faultDesc = findVal(
      ['故障表现', '故障描述', '故障现象', '报修描述', '故障原因', '故障详情', '报修内容', '情况说明', '问题描述', 'fault', 'desc'],
      '设备运行异常，扫码报修',
      { excludeKeys: ['solution', '照片', 'photo', '签字'], rejectUrl: true }
    );
    const reporterName = findVal(
      ['报修人姓名', '报修人', '报修姓名', '填表人', '联系人', '记录人', '填报人', '姓名', 'reporter', 'creater_name'],
      '医护人员',
      { rejectUrl: true }
    );
    const reporterPhone = findVal(
      ['报修人手机', '报修人电话', '联系电话', '手机号', '电话', '联系手机', '手机', 'phone', 'mobile', 'tel'],
      '',
      { rejectUrl: true }
    );
    const sn = findVal(['出厂编号', '序列号', '机身编号', '出厂序号', 'sn', 'serial'], '', { rejectUrl: true });
    const dept = findVal(
      ['科室名称', '报修科室', '所属科室', '科室', '部门', '病区', 'dept', 'department'],
      '',
      { excludeKeys: ['签字', '签名', 'signature', '照片', '图片', 'photo', 'image', 'img', 'feedback'], rejectUrl: true }
    );
    const rawPhotoVal = findVal(
      ['更换后照片', '更换照片', '滤网照片', '图片', '维修详情照片', '照片', '现场照片', 'photo', 'image', 'img'],
      '',
      { excludeKeys: ['签字', '签名', 'signature', '更换前', '换前'] }
    );
    const photoUrl = rawPhotoVal ? rawPhotoVal.split(',').map((s: string) => s.trim()).filter(Boolean)[0] || '' : '';

    const rawBeforePhotoVal = findVal(
      ['更换前照片', '换前照片', '拆前照片'],
      '',
      { excludeKeys: ['签字', '签名', 'signature'] }
    );
    const beforePhotoUrl = rawBeforePhotoVal ? rawBeforePhotoVal.split(',').map((s: string) => s.trim()).filter(Boolean)[0] || '' : '';

    const formTitle = String(candidate?.form_name || root?.form_name || fieldMap['表单名称'] || '');
    const laminarStageText = findVal(
      ['更换滤网级别', '滤网级别', '更换级别', '过滤器级别', '滤网类型', '维护项目', '更换内容'],
      '',
      { rejectUrl: true }
    );
    const laminarReplacedDateRaw = findVal(
      ['更换日期', '更换时间', '维保日期'],
      '',
      { rejectUrl: true }
    );
    const laminarPaRaw = findVal(
      ['压差', '压差Pa', '实测压差', '压差读数'],
      '',
      { rejectUrl: true }
    );
    const laminarBatchModel = findVal(
      ['滤网批次', '耗材规格', '滤网型号', '批次'],
      '',
      { rejectUrl: true }
    );

    return {
      event,
      codeId,
      codeName,
      subcode,
      recordNo,
      faultDesc,
      reporterName,
      reporterPhone,
      sn,
      dept,
      photoUrl,
      beforePhotoUrl,
      formTitle,
      laminarStageText,
      laminarReplacedDateRaw,
      laminarPaRaw,
      laminarBatchModel,
      rawFlat: fieldMap
    };
  }

  // 核心函数：处理从草料二维码发来的报修/维保请求，解析并自动转化为闭环工单与设备履历
  function processCaoliaoWebhookPayload(
    payload: any,
    endpoint: string = '/api/caoliao/webhook',
    options?: { suppressAlert?: boolean }
  ) {
    const startTime = Date.now();
    const extracted = extractCaoliaoFields(payload);
    const event = extracted.event;
    const codeId = extracted.codeId;
    const codeName = extracted.codeName;
    const subcode = extracted.subcode;
    const recordNo = extracted.recordNo;
    const faultDesc = extracted.faultDesc;
    const reporterName = extracted.reporterName;
    const reporterPhone = extracted.reporterPhone;
    const sn = extracted.sn;
    const dept = extracted.dept;
    const photoUrl = extracted.photoUrl;
    const isMaintenancePayloadRaw = Boolean(payload?.isMaintenanceRecord || String(payload?.['表单名称'] || extracted.formTitle || '').includes('维保'));
    const isCompletedPayloadRaw = payload?.['当前状态'] === '已完成' || payload?.['处理进度'] === '已完成';

    // 1. 在全院设备技术台账中执行精准关联匹配
    let matchedEquip: MedicalEquipment | null = null;
    let matchStrategy = 'none';

    // 优先：出厂编号 SN 精准匹配，其次包含匹配
    if (sn) {
      const snClean = sn.trim().toLowerCase();
      matchedEquip =
        equipmentStore.find(e => e.sn && e.sn.trim().toLowerCase() === snClean) ||
        equipmentStore.find(e => {
          if (!e.sn) return false;
          const eSn = e.sn.trim().toLowerCase();
          return eSn.includes(snClean) || snClean.includes(eSn);
        }) ||
        null;
      if (matchedEquip) matchStrategy = 'sn_exact';
    }

    // 次优：草料活码 codeId 匹配 (codeId 或 设备ID 或 url)
    if (!matchedEquip && codeId) {
      const cIdStr = String(codeId).trim();
      matchedEquip =
        equipmentStore.find(e => e.codeId && String(e.codeId).trim() === cIdStr) ||
        equipmentStore.find(e => e.id && String(e.id).trim() === cIdStr) ||
        equipmentStore.find(e => e.caoliaoUrl && e.caoliaoUrl.includes(cIdStr)) ||
        null;
      if (matchedEquip) matchStrategy = 'code_id';
    }

    // 再次：草料活码名称与子码编号匹配 (先精确后模糊，避免子串碰撞错误机型)
    if (!matchedEquip) {
      const cleanDeptHint = (dept || (codeName.includes('-') ? codeName.split('-')[0] : '')).replace(/\([^)]*\)/g, '').trim().toLowerCase();
      if (subcode) {
        matchedEquip = equipmentStore.find(e => (e as any).subcode === subcode || (e as any).subCode === subcode) || null;
      }
      if (!matchedEquip && codeName) {
        const trimmedCodeName = codeName.trim();
        matchedEquip =
          equipmentStore.find(e => e.caoliaoCodeName && e.caoliaoCodeName.trim() === trimmedCodeName && (!cleanDeptHint || (e.department || '').toLowerCase().includes(cleanDeptHint))) ||
          equipmentStore.find(e => e.caoliaoCodeName && e.caoliaoCodeName.trim() === trimmedCodeName) ||
          equipmentStore.find(e => e.caoliaoCodeName && (e.caoliaoCodeName.includes(trimmedCodeName) || trimmedCodeName.includes(e.caoliaoCodeName)) && (!cleanDeptHint || (e.department || '').toLowerCase().includes(cleanDeptHint))) ||
          equipmentStore.find(e => e.caoliaoCodeName && (e.caoliaoCodeName.includes(trimmedCodeName) || trimmedCodeName.includes(e.caoliaoCodeName))) ||
          ((trimmedCodeName.includes('肌电图') || trimmedCodeName.includes('诱发电位')) ? equipmentStore.find(e => e.caoliaoCodeName?.includes('肌电图')) || null : null);
      }
      if (matchedEquip) matchStrategy = 'caoliao_codename_subcode';
    }

    // 再次：预设核心设备映射（支持典型演示用例）
    if (!matchedEquip && codeId) {
      if (codeId === '131886095') {
        matchedEquip = equipmentStore.find(e => e.name.includes('监护') && (e.department?.includes('重症') || e.department?.includes('ICU'))) || 
                       equipmentStore.find(e => e.name.includes('监护')) || null;
        if (matchedEquip) matchStrategy = 'preset_icu_monitor';
      } else if (codeId === '131886096') {
        matchedEquip = equipmentStore.find(e => e.name.includes('CT') || e.category?.includes('成像') || e.department?.includes('影像')) || null;
        if (matchedEquip) matchStrategy = 'preset_ct';
      }
    }

    // 降级：基于名称与科室精确/模糊对齐
    if (!matchedEquip) {
      const pureName = codeName.replace(/^[^-]+-/, '').trim().toLowerCase();
      const cleanDept = (dept || (codeName.includes('-') ? codeName.split('-')[0] : '')).replace(/\([^)]*\)/g, '').trim().toLowerCase();

      if (pureName) {
        matchedEquip =
          equipmentStore.find(e => {
            const eName = (e.name || '').toLowerCase();
            const eDept = (e.department || '').toLowerCase();
            return eName === pureName && (!cleanDept || eDept.includes(cleanDept));
          }) ||
          equipmentStore.find(e => {
            const eName = (e.name || '').toLowerCase();
            const eDept = (e.department || '').toLowerCase();
            const nameMatch = eName.includes(pureName) || pureName.includes(eName);
            const deptMatch = !cleanDept || eDept.includes(cleanDept);
            return nameMatch && deptMatch;
          }) ||
          null;
      }

      if (matchedEquip) {
        matchStrategy = 'fuzzy_name_dept';
      } else if (pureName) {
        matchedEquip =
          equipmentStore.find(e => (e.name || '').toLowerCase() === pureName) ||
          equipmentStore.find(e => {
            const eName = (e.name || '').toLowerCase();
            return eName.includes(pureName) || pureName.includes(eName);
          }) ||
          null;
        if (matchedEquip) matchStrategy = 'name_only';
      }
    }

    // 检测是否为【手术室层流净化过滤器更换】扫码提交（初效/中效/高效滤网）
    const combinedSignalText = `${extracted.formTitle} ${extracted.laminarStageText} ${codeName} ${faultDesc}`;
    const hasFilterKeywords = /层流|滤网|过滤器|初效|中效|高效|HEPA|G4|F8|H13|H14/i.test(combinedSignalText);
    const hasExplicitFaultKeywords = /故障|报错|停机|异响|漏水|跳闸|坏了|无法启动/.test(faultDesc);
    const isLaminarFilterPayload =
      Boolean(extracted.laminarStageText) ||
      /过滤器更换|滤网更换|更换滤网|层流.*(更换|巡检|保养)/.test(combinedSignalText) ||
      (Boolean(matchedEquip?.laminarFilterConfig) && hasFilterKeywords && !hasExplicitFaultKeywords);

    const parsedStages: LaminarFilterStageKey[] = [];
    if (isLaminarFilterPayload) {
      const stageSrc = `${extracted.laminarStageText} ${faultDesc} ${extracted.formTitle}`;
      if (/初效|G4|coarse/i.test(stageSrc)) parsedStages.push('coarse');
      if (/中效|F8|medium/i.test(stageSrc)) parsedStages.push('medium');
      if (/高效|H13|H14|HEPA|hepa/i.test(stageSrc)) parsedStages.push('hepa');
      if (parsedStages.length === 0) parsedStages.push('coarse');
    }

    const isMaintenancePayload = isMaintenancePayloadRaw || isLaminarFilterPayload;
    const isCompletedPayload = isCompletedPayloadRaw || isLaminarFilterPayload;

    const isMatchSuccess = Boolean(matchedEquip);
    const parseStatus = isMatchSuccess ? 'success' : 'device_not_found';
    const errorMessage = isMatchSuccess 
      ? null 
      : `【设备关联失败】未能基于出厂编号 [${sn || '未提供'}] 或草料活码ID [${codeId || '未提供'}] 在系统在册设备库中精准匹配到对应设备ID。已创建待人工核验工单。`;

    // 2. 计算紧急度 (P1 特级紧急 / P2 紧急 / P3 常规)
    const isLifeSupportOrEmergency = 
      (dept && (dept.includes('重症') || dept.includes('ICU') || dept.includes('急诊') || dept.includes('手术'))) ||
      faultDesc.includes('报警') || faultDesc.includes('生命') || faultDesc.includes('停机') || faultDesc.includes('危重');
    const urgency: 'P1' | 'P2' | 'P3' = isMaintenancePayload && isCompletedPayload
      ? 'P3'
      : (isLifeSupportOrEmergency ? 'P1' : (dept.includes('影像') || dept.includes('介入') ? 'P2' : 'P3'));

    // 3. 自动转化为本系统的维修/维保闭环工单（按 recordNo 保持幂等工单号，避免重复建单）
    const existingOrderForRecord = recordNo
      ? workOrdersStore.find(o => o.caoliaoRecordNo && o.caoliaoRecordNo === recordNo)
      : undefined;
    const workOrderNumber =
      existingOrderForRecord?.id ||
      (recordNo && /^L\d+$/i.test(recordNo) ? `WO-CL-${recordNo.toUpperCase()}` : `WO-CL-${Date.now().toString().slice(-6)}`);
    const today = new Date().toISOString().split('T')[0];

    let effectiveFaultDesc = faultDesc;
    let laminarNextSummary = '';

    // 如果匹配到了真实设备，按是否层流换网 / 是否已闭环更新设备状态并写入履历
    if (matchedEquip) {
      if (isLaminarFilterPayload) {
        const alreadySyncedLaminar = (matchedEquip.laminarFilterRecords || []).some(
          (r: any) => recordNo && r.caoliaoRecordNo === recordNo
        );
        const replacedDateMatch = extracted.laminarReplacedDateRaw.match(/\d{4}[-/]\d{1,2}[-/]\d{1,2}/);
        const createDateMatch = payload?.create_time ? String(payload.create_time).match(/\d{4}-\d{2}-\d{2}/) : null;
        const normalizedReplacedDate = replacedDateMatch
          ? replacedDateMatch[0].replace(/\//g, '-')
          : createDateMatch
          ? createDateMatch[0]
          : today;
        const parsedPaNum = extracted.laminarPaRaw
          ? Number(String(extracted.laminarPaRaw).replace(/[^\d.]/g, ''))
          : undefined;
        const stageLabelsText = parsedStages
          .map(s => (s === 'coarse' ? '初效(G4)' : s === 'medium' ? '中效(F8)' : '高效(HEPA)'))
          .join('+');
        effectiveFaultDesc = `层流滤网更换：${stageLabelsText}${parsedPaNum ? ` · 压差 ${parsedPaNum}Pa` : ''}`;

        if (!alreadySyncedLaminar) {
          const { updatedEquipment, newRecord } = applyLaminarFilterReplacement(matchedEquip, {
            stages: parsedStages,
            replacedDate: normalizedReplacedDate,
            operatorName: reporterName,
            operatorPhone: reporterPhone,
            filterBatchModel: extracted.laminarBatchModel || `${stageLabelsText} 洁净滤网`,
            differentialPressurePa: Number.isFinite(parsedPaNum) ? parsedPaNum : undefined,
            photoUrl: photoUrl || '',
            beforePhotoUrl: extracted.beforePhotoUrl || undefined,
            source: 'caoliao_qr',
            caoliaoRecordNo: recordNo,
            notes: faultDesc && faultDesc !== '设备运行异常，扫码报修' ? faultDesc : `草料扫码上传更换照片并自动更新 ${stageLabelsText} 下次到期日`
          });
          const coverageMap = buildUnitCoverageMap(equipmentStore, laminarRoomsStore);
          const affectedRooms = coverageMap.get(updatedEquipment.id)?.servedRooms || [];
          const affectedHint = affectedRooms.length > 0
            ? `；同步更新关联手术室：${affectedRooms.map(r => r.roomName).join('、')}`
            : '';

          updatedEquipment.statusLogs = [
            {
              id: `LOG-CL-LF-${Date.now()}`,
              equipmentId: updatedEquipment.id,
              oldStatus: matchedEquip.status,
              newStatus: updatedEquipment.status,
              reason: `草料扫码接收层流滤网更换(${stageLabelsText})，自动重算周期：${newRecord.nextDueSummary}${affectedHint}`,
              operator: reporterName,
              timestamp: new Date().toLocaleString('zh-CN', { hour12: false })
            },
            ...(updatedEquipment.statusLogs || [])
          ];
          const eqIdx = equipmentStore.findIndex(e => e.id === matchedEquip!.id);
          if (eqIdx >= 0) {
            equipmentStore[eqIdx] = updatedEquipment;
            matchedEquip = updatedEquipment;
          }
          laminarNextSummary = `${newRecord.nextDueSummary}${affectedHint}`;
          savePersistentEquipment(equipmentStore);
        }
      } else {
        const alreadyHasRepair = (matchedEquip.repairRecords || []).some(
          (r: any) =>
            (recordNo && r.recordNo === recordNo) ||
            r.id === `REP-${workOrderNumber}` ||
            (payload?.record_id && r.id === `REP-CL-${payload.record_id}`)
        );

        if (!alreadyHasRepair) {
          const newRepair: any = {
            id: payload?.record_id ? `REP-CL-${payload.record_id}` : `REP-${workOrderNumber}`,
            equipmentId: matchedEquip.id,
            equipmentName: matchedEquip.name,
            equipmentSn: matchedEquip.sn || sn || 'SN-CAOLIAO',
            faultDate: (payload?.create_time ? String(payload.create_time).replace('T', ' ').slice(0, 19) : '') || today,
            repairType: isMaintenancePayload ? '草料二维码维保记录' : '草料二维码扫码报修',
            faultDescription: `【草料单号 ${recordNo}】${faultDesc} (填报人: ${reporterName} 电话: ${reporterPhone || '未留'})`,
            technician: reporterName ? `${reporterName} (手机: ${reporterPhone || '未留'})` : '待派工分配',
            cost: 0,
            partsReplaced: isMaintenancePayload ? '现场维保' : '待检',
            resolution: isMaintenancePayload
              ? (payload?.solutionDescription || faultDesc)
              : `草料二维码实时同步建单 (工单号: ${workOrderNumber})，等待医工派工响应。`,
            status: isCompletedPayload ? '已完成' : '处理中',
            completionDate: isCompletedPayload
              ? ((payload?.create_time ? String(payload.create_time).replace('T', ' ').slice(0, 10) : '') || today)
              : undefined,
            department: matchedEquip.department,
            reporterName,
            reporterPhone,
            codeId: codeId || matchedEquip.codeId,
            recordNo,
            photoUrl: photoUrl || '',
            source: 'caoliao',
            workOrderId: workOrderNumber
          };

          matchedEquip.repairRecords = [newRepair, ...(matchedEquip.repairRecords || [])];
        }

        if (!isCompletedPayload) {
          matchedEquip.status = '故障待修';
          matchedEquip.lastFaultReason = faultDesc;
        } else {
          const hasOtherOpenRepairs = (matchedEquip.repairRecords || []).some((r: any) => r.status !== '已完成');
          if (!hasOtherOpenRepairs && (matchedEquip.status === '维护保养中' || matchedEquip.status === '故障待修')) {
            matchedEquip.status = '正常运行';
            matchedEquip.lastFaultReason = undefined;
          }
        }
        matchedEquip.repairCount = (matchedEquip.repairRecords || []).length;

        savePersistentEquipment(equipmentStore);
      }
    }

    const responseTimeMs = Date.now() - startTime;
    const nowTimeStr = new Date().toISOString().replace('T', ' ').slice(0, 19);
    const eventTimeStr = (payload?.create_time ? String(payload.create_time).replace('T', ' ').slice(0, 19) : '') || nowTimeStr;

    // 4.1 自动生成医工派工/维保闭环工单 (EngineeringWorkOrder)
    const cleanDept = dept && !/^https?:\/\//i.test(dept) ? dept : '';
    const codeDeptHint = codeName && codeName.includes('-') ? codeName.split('-')[0].trim() : '';
    const targetDept = (matchedEquip ? matchedEquip.department : '') || cleanDept || codeDeptHint || '功能检查科';
    const assignedGroup = determineBiomedicalGroup(
      targetDept,
      matchedEquip ? matchedEquip.name : codeName
    );
    const targetEqName = matchedEquip ? matchedEquip.name : codeName;

    const engineeringOrder = {
      id: workOrderNumber,
      equipmentId: matchedEquip ? matchedEquip.id : (codeId ? `EQ-CL-${codeId}` : 'EQ-PENDING'),
      equipmentName: targetEqName,
      equipmentModel: matchedEquip?.model || '标准型号',
      equipmentSn: matchedEquip?.sn || sn || (recordNo ? `SN-${recordNo}` : ''),
      internalNo: matchedEquip?.internalNo || `CL-QR-${codeId || 'AUTO'}`,
      category: matchedEquip?.category || '医用诊察和监护器械',
      department: targetDept,
      location: matchedEquip?.location || `${targetDept} 检查诊疗室`,
      reporterName: reporterName || '临床医护',
      reporterPhone: reporterPhone || '',
      reportTime: (payload?.create_time ? String(payload.create_time).replace('T', ' ').slice(0, 16) : '') || nowTimeStr.slice(0, 16),
      priority: urgency === 'P1' ? 'P1_CRITICAL' : urgency === 'P2' ? 'P2_URGENT' : 'P3_STANDARD',
      workOrderType: isLaminarFilterPayload ? 'preventive_pm' : (payload?.workOrderType || 'emergency_breakdown'),
      faultDescription: `【草料扫码单号 ${recordNo}】${effectiveFaultDesc}`,
      status: isCompletedPayload ? 'closed' : 'pending_dispatch',
      assignedEngineerName: isCompletedPayload ? (reporterName || '医工工程师') : undefined,
      solutionDescription: isLaminarFilterPayload
        ? `已完成滤网更换并留存现场照片，${laminarNextSummary || '周期到期日已自动刷新'}`
        : (payload?.solutionDescription || (isCompletedPayload ? faultDesc : undefined)),
      acceptanceTime: isCompletedPayload ? eventTimeStr.slice(0, 16) : undefined,
      acceptanceStaffName: payload?.acceptanceSignature ? '科室现场电子签字确认' : (isCompletedPayload ? '临床科室确认' : undefined),
      acceptanceSignature: payload?.acceptanceSignature || undefined,
      clinicalFeedback: payload?.maintenanceResult ? `维保结果：${payload.maintenanceResult}` : undefined,
      biomedicalGroup: assignedGroup,
      source: 'caoliao',
      caoliaoRecordId: recordNo ? parseInt(recordNo.replace(/\D/g, '')) || 0 : 0,
      caoliaoRecordNo: recordNo,
      caoliaoCodeId: codeId || matchedEquip?.codeId || '',
      photoUrl: photoUrl || '',
      partsReplaced: [],
      totalRepairCost: 0,
      totalDowntimeHours: 0.1,
      slaResponseLimitMinutes: urgency === 'P1' ? 15 : urgency === 'P2' ? 30 : 120,
      slaRepairLimitHours: urgency === 'P1' ? 2 : urgency === 'P2' ? 4 : 24,
      isSlaResponseMet: isCompletedPayload,
      isSlaRepairMet: isCompletedPayload
    };

    // 写入持久化工单存储：若已存在该工单，仅更新设备匹配/照片/科室等基础信息，严格保留派工流转状态与讨论记录
    const existingIdx = workOrdersStore.findIndex(o => o.id === workOrderNumber || (o.caoliaoRecordNo && o.caoliaoRecordNo === recordNo));
    if (existingIdx >= 0) {
      const prevOrder = workOrdersStore[existingIdx];
      const prevDeptBroken = !prevOrder.department || /^https?:\/\//i.test(String(prevOrder.department));
      const prevLocBroken = !prevOrder.location || /^https?:\/\//i.test(String(prevOrder.location));
      workOrdersStore[existingIdx] = {
        ...prevOrder,
        equipmentId: engineeringOrder.equipmentId,
        equipmentName: engineeringOrder.equipmentName,
        equipmentModel: engineeringOrder.equipmentModel,
        equipmentSn: engineeringOrder.equipmentSn || prevOrder.equipmentSn,
        department: prevDeptBroken ? engineeringOrder.department : (engineeringOrder.department || prevOrder.department),
        location: prevLocBroken ? engineeringOrder.location : (engineeringOrder.location || prevOrder.location),
        caoliaoCodeId: engineeringOrder.caoliaoCodeId || prevOrder.caoliaoCodeId,
        photoUrl: engineeringOrder.photoUrl || prevOrder.photoUrl,
        reportTime: prevOrder.reportTime || engineeringOrder.reportTime,
        solutionDescription: engineeringOrder.solutionDescription || prevOrder.solutionDescription,
        acceptanceSignature: engineeringOrder.acceptanceSignature || prevOrder.acceptanceSignature,
        acceptanceStaffName: engineeringOrder.acceptanceStaffName || prevOrder.acceptanceStaffName,
        acceptanceTime: engineeringOrder.acceptanceTime || prevOrder.acceptanceTime,
        clinicalFeedback: engineeringOrder.clinicalFeedback || prevOrder.clinicalFeedback,
        assignedEngineerName: prevOrder.assignedEngineerName || engineeringOrder.assignedEngineerName,
        status: isCompletedPayload ? 'closed' : (prevOrder.status || engineeringOrder.status)
      };
    } else {
      workOrdersStore = [engineeringOrder, ...workOrdersStore];
    }
    savePersistentWorkOrders(workOrdersStore);

    // 4. 构建并写入审计日志（按 recordNo 去重更新）
    const logItem = {
      id: `LOG-CL-${recordNo || Date.now().toString().slice(-6)}`,
      timestamp: eventTimeStr,
      source: endpoint.includes('RDS')
        ? (isLaminarFilterPayload ? '阿里云 RDS 专线同步 (层流滤网)' : isMaintenancePayload ? '阿里云 RDS 专线同步 (维保记录)' : '阿里云 RDS 专线同步')
        : (isLaminarFilterPayload ? '草料扫码 · 层流滤网更换' : '草料二维码扫码 Webhook'),
      endpoint,
      event,
      codeId,
      codeName,
      recordNo,
      reporterName,
      reporterPhone,
      sn: matchedEquip?.sn || sn,
      department: matchedEquip ? matchedEquip.department : (cleanDept || codeDeptHint || '未识别科室'),
      faultDescription: effectiveFaultDesc,
      photoUrl,
      matchedEquipmentId: matchedEquip ? matchedEquip.id : null,
      matchedEquipmentName: matchedEquip ? matchedEquip.name : '未精准匹配',
      matchedDepartment: matchedEquip ? matchedEquip.department : (dept || '待人工核验'),
      matchStrategy,
      parseStatus,
      urgency,
      responseTimeMs,
      createdWorkOrderId: workOrderNumber,
      errorMessage,
      rawPayload: payload
    };

    const existLogIdx = recordNo
      ? caoliaoWebhookLogs.findIndex(l => l.recordNo && l.recordNo === recordNo)
      : -1;
    if (existLogIdx >= 0) {
      caoliaoWebhookLogs[existLogIdx] = { ...caoliaoWebhookLogs[existLogIdx], ...logItem };
    } else {
      caoliaoWebhookLogs = [logItem, ...caoliaoWebhookLogs];
    }
    saveCaoliaoWebhookLogs(caoliaoWebhookLogs);

    // 5. 更新大盘实时弹窗提醒消息（后台静默同步时不弹打扰提示）
    if (!options?.suppressAlert) {
      latestRepairAlert = {
        id: `ALERT-${Date.now()}`,
        timestamp: '刚刚',
        workOrderId: workOrderNumber,
        equipmentId: matchedEquip ? matchedEquip.id : 'EQ-PENDING',
        equipmentName: matchedEquip ? matchedEquip.name : codeName,
        department: matchedEquip ? matchedEquip.department : (dept || '全院科室'),
        sn: matchedEquip ? matchedEquip.sn : sn,
        reporterName,
        reporterPhone,
        faultDescription: isLaminarFilterPayload && laminarNextSummary
          ? `${effectiveFaultDesc}（${laminarNextSummary}）`
          : effectiveFaultDesc,
        urgency,
        source: isLaminarFilterPayload ? '草料扫码 · 层流滤网更换' : (isMaintenancePayload ? '草料二维码现场维保' : '草料二维码现场扫码'),
        isRead: false,
        rawRecordNo: recordNo,
        photoUrl
      };
    }

    // 4.5 若本次为故障维修类维保单，立即执行一次幂等归并尝试（实时闭环同设备未结报修单）
    if (isMaintenancePayload && !isLaminarFilterPayload) {
      reconcileLogsAndWorkOrders();
    }

    return {
      success: true,
      message: isMatchSuccess
        ? isLaminarFilterPayload
          ? `层流滤网更换记录解析成功！已刷新 [${matchedEquip!.id} - ${matchedEquip!.name}] 下次到期日${laminarNextSummary ? `（${laminarNextSummary}）` : ''}并留存现场照片。`
          : `${isMaintenancePayload ? '维保记录' : '报修请求'}解析成功！已自动同步至 [${workOrderNumber}]，关联设备 [${matchedEquip!.id} - ${matchedEquip!.name}]。`
        : `${isMaintenancePayload ? '维保记录' : '报修请求'}已接收并生成工单 [${workOrderNumber}]。注意：设备未在台账中自动匹配，需运维人工关联。`,
      workOrderId: workOrderNumber,
      parseStatus,
      matchedEquipmentId: matchedEquip ? matchedEquip.id : null,
      equipmentName: matchedEquip ? matchedEquip.name : codeName,
      department: matchedEquip ? matchedEquip.department : dept,
      urgency,
      log: logItem,
      alert: latestRepairAlert
    };
  }

  const formatRdsDateTime = (d: any): string => {
    if (!d) return '';
    if (d instanceof Date) {
      return Number.isFinite(d.getTime()) ? d.toISOString().replace('T', ' ').slice(0, 19) : '';
    }
    const str = String(d).trim();
    if (str.includes('GMT')) {
      const parsed = new Date(str);
      if (!isNaN(parsed.getTime())) return parsed.toISOString().replace('T', ' ').slice(0, 19);
    }
    return str.replace('T', ' ').slice(0, 19);
  };

  function buildPayloadFromRdsRow(row: any, tableType: 'd233' | 'd237') {
    const recNo = String(row['记录编号'] || row.record_id || '').trim();
    const createTime = formatRdsDateTime(row['记录时间']);
    if (tableType === 'd237') {
      const projectItem = String(row['项目_2794514'] || '维保作业').trim();
      const situation = String(row['情况说明_2648481'] || '').trim();
      const resultText = String(row['结果_2648791'] || row['处理状态'] || '').trim();
      const photoUrls = String(row['维修详情照片_2648482'] || '')
        .split(',')
        .map(s => s.trim())
        .filter(Boolean);
      const signatureUrl = String(row['科室签字_3473415'] || '').trim();
      const isDone = /完好|正常|完成|合格|修复|已解决/.test(resultText) || row['处理状态'] === '已完成';
      const summary = `【${projectItem}】${situation || '现场维保'}${resultText ? `（结果：${resultText}）` : ''}`;
      const reporter = row['姓名_2648485'] || row['记录人'] || '医工工程师';
      const codeDept = String(row['码名称'] || '').includes('-') ? String(row['码名称']).split('-')[0].trim() : '';
      return {
        event: 'form_submitted',
        表单名称: row['记录单名称'] || '医疗设备维保记录',
        code_id: String(row.code_id || ''),
        code_name: row['码名称'] || '',
        报修科室: row['科室'] || row['所属科室'] || codeDept || '',
        record_id: String(row.record_id || recNo),
        record_no: recNo,
        create_time: createTime,
        填表人: reporter,
        报修人姓名: reporter,
        报修人手机: row['手机_2648486'] || '',
        故障表现: summary,
        图片: photoUrls[0] || '',
        photoUrls,
        维修详情照片_2648482: row['维修详情照片_2648482'] || '',
        科室签字_3473415: signatureUrl,
        acceptanceSignature: signatureUrl,
        当前状态: isDone ? '已完成' : '故障待修',
        处理进度: isDone ? '已完成' : '处理中',
        创建来源: row['创建来源'] || '手机扫码填写',
        isMaintenanceRecord: true,
        maintenanceProject: projectItem,
        maintenanceResult: resultText,
        solutionDescription: situation || summary,
        workOrderType: /维护|保养|巡检|校准/.test(projectItem) ? 'preventive_pm' : 'emergency_breakdown',
        urgency: isDone ? 'P3' : 'P2'
      };
    }

    const repairPhotos = String(row['图片_2645350'] || '')
      .split(',')
      .map(s => s.trim())
      .filter(Boolean);
    const reporter = row['报修人姓名_2645353'] || row['记录人'] || '医护人员';
    return {
      event: 'form_submitted',
      表单名称: row['记录单名称'] || '医疗设备故障报修',
      code_id: String(row.code_id || ''),
      code_name: row['码名称'] || '',
      record_id: String(row.record_id || recNo),
      record_no: recNo,
      create_time: createTime,
      填表人: reporter,
      报修人姓名: reporter,
      报修人手机: row['报修人手机_2645354'] || '',
      故障表现: row['故障表现_2645349'] || '设备运行异常',
      图片: repairPhotos[0] || '',
      photoUrls: repairPhotos,
      当前状态: row['处理状态'] || '故障待修',
      处理进度: row['处理状态'] || '处理中',
      创建来源: row['创建来源'] || '手机扫码填写',
      isMaintenanceRecord: false,
      urgency: 'P2'
    };
  }

  let isSyncingCaoliaoRds = false;
  let lastCaoliaoRdsSyncMs = 0;

  const CAOLIAO_ALERT_STATE_FILE = path.join(DATA_DIR, 'caoliao_alert_state.json');
  interface CaoliaoAlertState {
    alertedRecordNos: string[];
    dismissedRecordNos: string[];
  }
  function loadCaoliaoAlertState(): CaoliaoAlertState {
    try {
      if (fs.existsSync(CAOLIAO_ALERT_STATE_FILE)) {
        const parsed = JSON.parse(fs.readFileSync(CAOLIAO_ALERT_STATE_FILE, 'utf8'));
        return {
          alertedRecordNos: Array.isArray(parsed?.alertedRecordNos) ? parsed.alertedRecordNos : [],
          dismissedRecordNos: Array.isArray(parsed?.dismissedRecordNos) ? parsed.dismissedRecordNos : []
        };
      }
    } catch {}
    return { alertedRecordNos: [], dismissedRecordNos: [] };
  }
  function saveCaoliaoAlertState(state: CaoliaoAlertState) {
    try {
      atomicWriteJsonFile(CAOLIAO_ALERT_STATE_FILE, {
        alertedRecordNos: state.alertedRecordNos.slice(-300),
        dismissedRecordNos: state.dismissedRecordNos.slice(-300)
      });
    } catch {}
  }

  let caoliaoAlertState: CaoliaoAlertState = loadCaoliaoAlertState();

  function promoteOrderAlertIfEligible(order: any) {
    if (!order || order.source !== 'caoliao' || order.status === 'closed') return;
    const recNo = String(order.caoliaoRecordNo || '').trim();
    if (!recNo) return;
    if (caoliaoAlertState.dismissedRecordNos.includes(recNo)) return;

    // 仅对最近 72 小时内的待派工草料报修触发弹窗（按北京时间与UTC兼容窗口），避免历史旧单误弹
    const reportMs = parseComparableTime(order.reportTime);
    if (reportMs > 0 && Date.now() - reportMs > 72 * 3600 * 1000) return;

    if (!caoliaoAlertState.alertedRecordNos.includes(recNo)) {
      caoliaoAlertState.alertedRecordNos.push(recNo);
      saveCaoliaoAlertState(caoliaoAlertState);
    }

    latestRepairAlert = {
      id: `ALERT-RDS-${recNo}-${Date.now()}`,
      timestamp: order.reportTime || '刚刚',
      workOrderId: order.id,
      equipmentId: order.equipmentId || 'EQ-PENDING',
      equipmentName: order.equipmentName || '草料报修设备',
      department: order.department || '临床科室',
      sn: order.equipmentSn || '',
      reporterName: order.reporterName || '临床医护',
      reporterPhone: order.reporterPhone || '',
      faultDescription: String(order.faultDescription || '设备运行异常').replace(/^【草料扫码单号\s+[^】]+】\s*/, ''),
      urgency: order.priority === 'P1_CRITICAL' ? 'P1' : order.priority === 'P2_URGENT' ? 'P2' : 'P3',
      source: '草料二维码现场扫码 (RDS实时同步)',
      isRead: false,
      rawRecordNo: recNo,
      photoUrl: order.photoUrl || ''
    };
  }

  async function syncCaoliaoRdsTables(options?: { limitPerTable?: number; suppressAlert?: boolean }) {
    if (!hasCaoliaoDbConfig()) {
      return { totalQueried: 0, importedCount: 0, importedRecords: [] as any[] };
    }
    if (isSyncingCaoliaoRds) {
      return { totalQueried: 0, importedCount: 0, importedRecords: [] as any[] };
    }
    isSyncingCaoliaoRds = true;
    const limitPerTable = options?.limitPerTable || 40;
    const suppressAlert = options?.suppressAlert !== undefined ? options.suppressAlert : false;
    let totalQueried = 0;
    let importedCount = 0;
    const importedRecords: any[] = [];

    try {
      const pool = getCaoliaoDbPool();
      const [[rows233], [rows237]]: any = await Promise.all([
        pool.query('SELECT * FROM table_d233 ORDER BY record_id DESC LIMIT ?', [limitPerTable]),
        pool.query('SELECT * FROM table_d237 ORDER BY record_id DESC LIMIT ?', [limitPerTable])
      ]);

      totalQueried = (rows233?.length || 0) + (rows237?.length || 0);
      const taggedRows = [
        ...(rows233 || []).map((row: any) => ({ row, tableType: 'd233' as const })),
        ...(rows237 || []).map((row: any) => ({ row, tableType: 'd237' as const }))
      ].sort((a, b) => parseComparableTime(a.row['记录时间']) - parseComparableTime(b.row['记录时间']));

      for (const { row, tableType } of taggedRows) {
        const recNo = normalizeCaoliaoRecNo(row['记录编号'] || row.record_id || '');
        if (!recNo) continue;
        const alreadyLogged = caoliaoWebhookLogs.some(l => normalizeCaoliaoRecNo(l.recordNo) === recNo);
        const alreadyOrder = workOrdersStore.some(
          o =>
            normalizeCaoliaoRecNo(o.caoliaoRecordNo) === recNo ||
            (Array.isArray(o.followupCaoliaoRecordNos) && o.followupCaoliaoRecordNos.map(normalizeCaoliaoRecNo).includes(recNo))
        );
        if (!alreadyLogged || !alreadyOrder) {
          const payload = buildPayloadFromRdsRow(row, tableType);
          const endpoint = tableType === 'd237' ? '阿里云RDS直通-table_d237' : '阿里云RDS直通-table_d233';
          // 仅对未闭环的故障报修/维保新单允许触发实时弹窗警报；历史已完成记录保持静默
          const isCompletedRow = payload['当前状态'] === '已完成' || payload['处理进度'] === '已完成';
          const shouldSuppress = suppressAlert || isCompletedRow || caoliaoAlertState.dismissedRecordNos.includes(recNo);
          const processed = processCaoliaoWebhookPayload(payload, endpoint, { suppressAlert: shouldSuppress });
          if (processed.success) {
            importedCount++;
            importedRecords.push(processed);
            if (!shouldSuppress && !caoliaoAlertState.alertedRecordNos.includes(recNo)) {
              caoliaoAlertState.alertedRecordNos.push(recNo);
              saveCaoliaoAlertState(caoliaoAlertState);
            }
          }
        }
      }

      reconcileLogsAndWorkOrders();

      // 若存在尚未弹窗且未处理的近期草料故障报修新单（如服务端刚重启补拉到的最新记录），自动补发一次实时提醒
      if (!suppressAlert && (!latestRepairAlert || latestRepairAlert.isRead)) {
        const newestOpenCaoliao = [...workOrdersStore]
          .filter(o => o.source === 'caoliao' && o.status === 'pending_dispatch' && o.caoliaoRecordNo)
          .sort((a, b) => parseComparableTime(b.reportTime) - parseComparableTime(a.reportTime))[0];
        if (newestOpenCaoliao) {
          promoteOrderAlertIfEligible(newestOpenCaoliao);
        }
      }

      lastCaoliaoRdsSyncMs = Date.now();
    } catch (err: any) {
      console.warn('[Caoliao RDS Sync Warning]', err.message);
    } finally {
      isSyncingCaoliaoRds = false;
    }

    return { totalQueried, importedCount, importedRecords };
  }

  // 17.9.0 ~ 17.9.6 草料 Webhook 接收网关、审计日志与实时报修告警路由已模块化拆分至 server/caoliaoRdsRoutes.ts

  function sanitizeCaoliaoConfigForClient(cfg: CaoliaoSyncConfig) {
    const resolved = resolveCaoliaoV2ApiKey(cfg.apiKey);
    const anyCfg = cfg as any;
    return {
      ...cfg,
      apiKey: cfg.apiKey ? maskSecretValue(cfg.apiKey) : '',
      v2ApiKeyConfigured: Boolean(resolved.apiKey),
      v2ApiKeySource: resolved.source,
      writebackPolicy: mergeWritebackPolicy(anyCfg.writebackPolicy),
      scenarioRoutes: mergeScenarioRoutes(anyCfg.scenarioRoutes),
      rdsConfig: anyCfg.rdsConfig
        ? {
            ...anyCfg.rdsConfig,
            password: anyCfg.rdsConfig.password ? maskSecretValue(anyCfg.rdsConfig.password) : ''
          }
        : undefined
    };
  }

  async function enqueueCaoliaoDomainWriteback(
    input: Omit<Parameters<CaoliaoWritebackStore['enqueueAndExecute']>[0], 'policy' | 'scenarioRoutes' | 'configApiKey'>
  ) {
    try {
      const cfg = loadCaoliaoSyncConfig() as any;
      const policy = mergeWritebackPolicy(cfg.writebackPolicy);
      const scenarioRoutes = mergeScenarioRoutes(cfg.scenarioRoutes);
      return await caoliaoWritebackStore.enqueueAndExecute({
        ...input,
        policy,
        scenarioRoutes,
        configApiKey: cfg.apiKey
      });
    } catch (err) {
      console.error('[CaoliaoWriteback] Non-blocking enqueue error:', err);
      return null;
    }
  }

  // 17.9.7 草料同步配置读写路由已模块化拆分至 server/caoliaoRdsRoutes.ts

  // 17.9.8.0 阿里云 RDS 专线连接与动态查询池 (统一复用环境变量/同步配置解析，严禁硬编码密码)
  function getRdsPool(): mysql.Pool {
    return getCaoliaoDbPool();
  }

  // 17.9.8 ~ 17.10C 草料 OpenAPI V2 建码/标牌/双向写回/成员管理/派工通知与 RDS 拉取路由已模块化拆分至 server/caoliaoOpenApiRoutes.ts 与 server/caoliaoRdsRoutes.ts

  // 17.9.11 ~ 17.9.14d 医工派工工单、预派工讨论、现场维修、临床验收、合规归档与草料对账合并拆分路由已模块化拆分至 server/workOrderRoutes.ts

  // 18. UDI 专机专耗与召回路由已模块化拆分至 server/udiAndSmartRoutes.ts

  // 19. 生产级自动化安全灾备与快照回滚引擎已模块化拆分至 server/backupRoutes.ts

  // 19.4b ~ 19D & 18.0 通知SSE/项目台账/电子审批/招标采购/外协协同路由已模块化拆分至 server/governanceRoutes.ts

  // 监管平台档案与实时动态检索路由已模块化拆分至 server/regulatoryRoutes.ts

  // 智能静态产物优先策略：
  // 在 DISABLE_HMR / 无文件监听环境下，若 dist/index.html 已是最新编译产物（晚于 index.html 与 src/ 修改时间），
  // 直接以 Express + 内置 Gzip 压缩提供编译后的静态包（2个压缩文件替代100+未打包ESM瀑布流），
  // 彻底根治 Vite watch:null 缓存过期、504 Outdated Optimize Dep 及弱网/冷启动超时；
  // 仅当存在未编译源码改动或尚未构建 dist 时自动回退到 Vite 中间件模式。
  const distPath = path.join(process.cwd(), 'dist');
  const distHtmlPath = path.join(distPath, 'index.html');
  const hasDist = fs.existsSync(distHtmlPath);

  const getLatestSourceMtimeMs = (): number => {
    let latest = 0;
    const checkFile = (p: string) => {
      try {
        const st = fs.statSync(p);
        if (st.mtimeMs > latest) latest = st.mtimeMs;
      } catch {}
    };
    const walkDir = (dir: string) => {
      try {
        const entries = fs.readdirSync(dir, { withFileTypes: true });
        for (const entry of entries) {
          const full = path.join(dir, entry.name);
          if (entry.isDirectory()) {
            walkDir(full);
          } else if (entry.isFile()) {
            checkFile(full);
          }
        }
      } catch {}
    };
    checkFile(path.join(process.cwd(), 'index.html'));
    walkDir(path.join(process.cwd(), 'src'));
    return latest;
  };

  const isDistFresh = (() => {
    if (!hasDist) return false;
    try {
      const distMtime = fs.statSync(distHtmlPath).mtimeMs;
      const srcMtime = getLatestSourceMtimeMs();
      return distMtime + 2000 >= srcMtime;
    } catch {
      return false;
    }
  })();

  // 挂载核心基础与协同业务持久化路由（合作单位 / 值班排班 / 备品备件 / 院区楼宇科室主数据 / 报废工单）
  const corePersistenceHooks = registerCorePersistenceRoutes(app, {
    dataDir: DATA_DIR,
    requireRbac
  });

  // 挂载生产级身份认证、签名会话与账号安全审计路由（外协登录与往来单位手动授权联动）
  registerAuthRoutes(app, {
    dataDir: DATA_DIR,
    atomicWriteJsonFile,
    getStaff: () => staffStore,
    getPartners: corePersistenceHooks.getPartners,
    updatePartnerPortalAccess: corePersistenceHooks.updatePartnerPortalAccess,
    sessionEngine: authSessionEngine
  });

  // 初始化业务级不可篡改审计日志引擎，供固定资产入账、盘点、工单领料及进阶闭环路由统一记账
  const businessAudit = createBusinessAuditEngine(DATA_DIR);

  // 挂载固定资产入账判定、入库单与外部财务/国资标准对接路由
  const fixedAssetInboundHooks = registerFixedAssetInboundRoutes(app, {
    dataDir: DATA_DIR,
    requireRbac,
    extractRequestUser,
    getEquipment: () => equipmentStore,
    setEquipment: (next) => { equipmentStore = next; savePersistentEquipment(equipmentStore); },
    audit: businessAudit
  });

  // 挂载财务固定资产账目、多维智能匹配（1:1 / 1:N / N:1）、成套分摊与差异联审路由
  registerFinanceFixedAssetRoutes(app, {
    dataDir: DATA_DIR,
    requireRbac,
    extractRequestUser,
    getEquipment: () => equipmentStore,
    setEquipment: (next) => { equipmentStore = next; savePersistentEquipment(equipmentStore); },
    getWorkOrders: () => workOrdersStore,
    audit: businessAudit
  });

  // 挂载多模态视觉识物、多角度参考图库、房间全景盘点与铭牌建档路由
  registerVisualRecognitionRoutes(app, {
    dataDir: DATA_DIR,
    requireRbac,
    extractRequestUser,
    getEquipment: () => equipmentStore,
    setEquipment: (next) => { equipmentStore = next; savePersistentEquipment(equipmentStore); },
    audit: businessAudit
  });

  // 挂载新增设备入库 AI 深度智能识别补全路由
  registerSmartIntakeRoutes(app, {
    getEquipment: () => equipmentStore
  });

  // 挂载全生命周期闭环路由（年度预算池 / 更新需求回流 / 验收转固门禁持久化 / 培训授权台账 / 临床使用登记）
  const lifecycleLoopHooks = registerLifecycleLoopRoutes(app, {
    dataDir: DATA_DIR,
    requireRbac,
    extractRequestUser,
    getEquipment: () => equipmentStore,
    setEquipment: (next) => { equipmentStore = next; savePersistentEquipment(equipmentStore); },
    getApprovals: () => approvalsStore,
    setApprovals: (next) => { approvalsStore = next; savePersistentApprovals(approvalsStore); },
    getMergedProjectLedger,
    getWorkOrders: () => workOrdersStore,
    onSyncInboundVoucherOnCommissioned: fixedAssetInboundHooks.syncVoucherOnCommissioned
  });

  // 挂载年度固定资产清查盘点批次闭环路由
  registerStocktakeRoutes(app, {
    dataDir: DATA_DIR,
    requireRbac,
    extractRequestUser,
    getEquipment: () => equipmentStore,
    setEquipment: (next) => { equipmentStore = next; savePersistentEquipment(equipmentStore); },
    audit: businessAudit
  });

  // 挂载7项三甲医院进阶闭环路由（科室预算收集/维保合同/资产变动单/PM模板派单/大型设备配置证/实绩ROI报表/单机360°档案）
  registerEnterpriseExtensionRoutes(app, {
    dataDir: DATA_DIR,
    requireRbac,
    extractRequestUser,
    getEquipment: () => equipmentStore,
    setEquipment: (next) => { equipmentStore = next; savePersistentEquipment(equipmentStore); },
    getWorkOrders: () => workOrdersStore,
    setWorkOrders: (next) => { workOrdersStore = next; savePersistentWorkOrders(workOrdersStore); },
    audit: businessAudit,
    onMergeApprovedBudgetIntoPool: lifecycleLoopHooks.mergeApprovedDeptBudgetIntoPool
  });

  // 挂载独立辐射安全管理中心路由（职业健康档案/新进人员入职审批/90天个人剂量计换发/场所管理/辐射培训同步）
  registerRadiationSafetyRoutes(app, {
    dataDir: DATA_DIR,
    requireRbac,
    extractRequestUser,
    audit: businessAudit,
    onSyncTrainingToHospitalLedger: lifecycleLoopHooks.syncExternalTrainingSession
  });

  registerMasterDataRoutes(app, {
    dataDir: DATA_DIR,
    wallboardSettingsFile: WALLBOARD_SETTINGS_FILE,
    requireRbac,
    getEquipment: () => equipmentStore,
    setEquipment: (next) => { equipmentStore = next; savePersistentEquipment(equipmentStore); },
    getCatalogue: () => catalogueStore,
    setCatalogue: (next) => { catalogueStore = next; savePersistentCatalogue(catalogueStore); },
    getNmpaCategories: () => nmpaCategoryStore,
    setNmpaCategories: (next) => { nmpaCategoryStore = next; savePersistentNmpaCategories(nmpaCategoryStore); },
    getStaff: () => staffStore,
    setStaff: (next) => { staffStore = next; savePersistentStaff(staffStore); },
    getAdverseEvents: () => adverseEventsStore,
    setAdverseEvents: (next) => { adverseEventsStore = next; savePersistentAdverseEvents(adverseEventsStore); }
  });

  registerUdiAndSmartRoutes(app, {
    requireRbac,
    getEquipment: () => equipmentStore,
    setEquipment: (next) => { equipmentStore = next; savePersistentEquipment(equipmentStore); },
    getUdiConsumables: () => udiConsumablesStore,
    getUdiBindings: () => udiBindingsStore,
    setUdiBindings: (next) => { udiBindingsStore = next; savePersistentUdiBindings(udiBindingsStore); },
    getSmartMetrics: () => smartMetricsStore,
    setSmartMetrics: (next) => { smartMetricsStore = next; savePersistentSmartMetrics(smartMetricsStore); },
    getHisPacsRecords: () => hisPacsRecordsStore,
    setHisPacsRecords: (next) => { hisPacsRecordsStore = next; savePersistentHisPacsRecords(hisPacsRecordsStore); }
  });

  registerRegulatoryRoutes(app, {
    dataDir: DATA_DIR,
    requireRbac
  });

  registerAiRoutes(app, {
    getEquipment: () => equipmentStore
  });

  registerBackupRoutes(app, {
    dataDir: DATA_DIR,
    backupsDir: BACKUPS_DIR,
    requireRbac,
    getEquipment: () => equipmentStore,
    setEquipment: (next) => { equipmentStore = next; savePersistentEquipment(equipmentStore); },
    getStaff: () => staffStore,
    setStaff: (next) => { staffStore = next; savePersistentStaff(staffStore); },
    getCatalogue: () => catalogueStore,
    getNmpaCategories: () => nmpaCategoryStore,
    getAdverseEvents: () => adverseEventsStore,
    setAdverseEvents: (next) => { adverseEventsStore = next; savePersistentAdverseEvents(adverseEventsStore); },
    getUdiConsumables: () => udiConsumablesStore,
    setUdiConsumables: (next) => { udiConsumablesStore = next; savePersistentUdiConsumables(udiConsumablesStore); },
    getUdiBindings: () => udiBindingsStore,
    setUdiBindings: (next) => { udiBindingsStore = next; savePersistentUdiBindings(udiBindingsStore); },
    getApprovals: () => approvalsStore,
    setApprovals: (next) => { approvalsStore = next; savePersistentApprovals(approvalsStore); },
    getWorkOrders: () => workOrdersStore,
    setWorkOrders: (next) => { workOrdersStore = next; savePersistentWorkOrders(workOrdersStore); },
    getNotices: () => noticesStore,
    setNotices: (next) => { noticesStore = next; savePersistentNotices(noticesStore); },
    getBiddingProjects: () => biddingProjectsStore,
    setBiddingProjects: (next) => { biddingProjectsStore = next; savePersistentBiddingProjects(biddingProjectsStore); },
    getVendorCollabOrders: () => vendorCollabOrdersStore,
    setVendorCollabOrders: (next) => { vendorCollabOrdersStore = next; savePersistentVendorCollabOrders(vendorCollabOrdersStore); }
  });

  registerTerminalRoutes(app, {
    dataDir: DATA_DIR,
    requireRbac,
    loadCaoliaoSyncConfig
  });

  registerContractInvoiceRoutes(app, {
    dataDir: DATA_DIR,
    requireRbac,
    extractRequestUser,
    getMergedProjectLedger,
    findMergedProjectById,
    upsertDynamicProjectRecord,
    sanitizeEquipmentItem,
    enqueueCaoliaoDomainWriteback,
    getEquipment: () => equipmentStore,
    setEquipment: (next) => { equipmentStore = next; savePersistentEquipment(equipmentStore); },
    getApprovals: () => approvalsStore,
    getVendorCollabOrders: () => vendorCollabOrdersStore,
    getBiddingProjects: () => biddingProjectsStore,
    onCreateAcceptanceForIntake: lifecycleLoopHooks.upsertPersistedAcceptanceForIntake,
    onUpsertInboundVoucherForIntake: fixedAssetInboundHooks.upsertVoucherFromIntake
  });

  registerGovernanceRoutes(app, {
    requireRbac,
    extractRequestUser,
    notificationSseClients,
    broadcastSseEvent,
    doesDispatchNoticeTargetUser,
    hasUserReadServerNotice,
    getNotices: () => noticesStore,
    setNotices: (next) => { noticesStore = next; savePersistentNotices(noticesStore); },
    getMergedProjectLedger,
    findMergedProjectById,
    upsertDynamicProjectRecord,
    upsertProjectFromWorkOrderServer,
    getDynamicProjectLedger: () => dynamicProjectLedgerStore,
    getWorkOrders: () => workOrdersStore,
    setWorkOrders: (next) => { workOrdersStore = next; savePersistentWorkOrders(workOrdersStore); },
    getApprovals: () => approvalsStore,
    setApprovals: (next) => { approvalsStore = next; savePersistentApprovals(approvalsStore); },
    getBiddingProjects: () => biddingProjectsStore,
    setBiddingProjects: (next) => { biddingProjectsStore = next; savePersistentBiddingProjects(biddingProjectsStore); },
    getVendorCollabOrders: () => vendorCollabOrdersStore,
    setVendorCollabOrders: (next) => { vendorCollabOrdersStore = next; savePersistentVendorCollabOrders(vendorCollabOrdersStore); },
    upsertVendorCollabFromWorkOrder,
    normalizeServerVendorCollabOrder,
    getEquipment: () => equipmentStore,
    setEquipment: (next) => { equipmentStore = next; savePersistentEquipment(equipmentStore); },
    enqueueCaoliaoDomainWriteback,
    upsertScrapOrder: corePersistenceHooks.upsertScrapOrder,
    onMarkReplacementDemandApplied: lifecycleLoopHooks.markReplacementDemandApplied
  });

  registerEquipmentRoutes(app, {
    requireRbac,
    extractRequestUser,
    sanitizeEquipmentItem,
    determineBiomedicalGroup,
    getEquipment: () => equipmentStore,
    setEquipment: (next) => { equipmentStore = next; savePersistentEquipment(equipmentStore); },
    getLaminarRooms: () => laminarRoomsStore,
    setLaminarRooms: (next) => { laminarRoomsStore = next; savePersistentLaminarTopology(laminarRoomsStore); },
    getWorkOrders: () => workOrdersStore,
    setWorkOrders: (next) => { workOrdersStore = next; savePersistentWorkOrders(workOrdersStore); },
    setLatestRepairAlert: (alert) => { latestRepairAlert = alert; },
    enqueueCaoliaoDomainWriteback
  });

  const { executeCaoliaoDispatchNotifyCallback } = registerCaoliaoOpenApiRoutes(app, {
    getEquipment: () => equipmentStore,
    setEquipment: (next) => { equipmentStore = next; savePersistentEquipment(equipmentStore); },
    getStaff: () => staffStore,
    getWorkOrders: () => workOrdersStore,
    getRdsPool,
    loadCaoliaoSyncConfig,
    saveCaoliaoSyncConfig,
    caoliaoWritebackStore,
    caoliaoMemberStore,
    enqueueCaoliaoDomainWriteback,
    createAndBroadcastStakeholderDispatchNotice,
    requireRbac,
    extractRequestUser,
    safeDecodeHeader
  });

  registerCaoliaoRdsRoutes(app, {
    isDemoMode: DEMO_MODE,
    defaultCaoliaoDbConfig: (() => {
      const cfg = resolveEffectiveCaoliaoDbConfig();
      return {
        host: cfg?.host || '',
        port: cfg?.port || 3306,
        database: cfg?.database || ''
      };
    })(),
    hasCaoliaoDbConfig,
    getCaoliaoDbPool,
    getRdsPool,
    getEquipment: () => equipmentStore,
    setEquipment: (next) => { equipmentStore = next; savePersistentEquipment(equipmentStore); },
    getWorkOrders: () => workOrdersStore,
    getCaoliaoWebhookLogs: () => caoliaoWebhookLogs,
    setCaoliaoWebhookLogs: (next) => { caoliaoWebhookLogs = next; saveCaoliaoWebhookLogs(caoliaoWebhookLogs); },
    getLatestRepairAlert: () => latestRepairAlert,
    getCaoliaoAlertState: () => caoliaoAlertState,
    saveCaoliaoAlertState,
    getLastCaoliaoRdsSyncMs: () => lastCaoliaoRdsSyncMs,
    loadCaoliaoSyncConfig,
    saveCaoliaoSyncConfig,
    sanitizeCaoliaoConfigForClient,
    processCaoliaoWebhookPayload,
    syncCaoliaoRdsTables,
    buildPayloadFromRdsRow,
    promoteOrderAlertIfEligible,
    parseComparableTime,
    requireRbac
  });

  registerWorkOrderRoutes(app, {
    isDemoMode: DEMO_MODE,
    hasCaoliaoDbHost: hasCaoliaoDbConfig,
    getLastCaoliaoRdsSyncMs: () => lastCaoliaoRdsSyncMs,
    syncCaoliaoRdsTables,
    reconcileLogsAndWorkOrders,
    parseComparableTime,
    determineBiomedicalGroup,
    normalizeCaoliaoRecNo,
    isCaoliaoPairExcluded,
    isCaoliaoMaintenanceResolved,
    collectSafeMediaUrls,
    computeRealDowntimeHours,
    findMatchedEquipmentForRecord,
    syncEquipmentRepairState,
    applyCaoliaoFollowupMerge,
    createAndBroadcastEngineerDispatchNotice,
    acknowledgeDispatchNoticesForWorkOrder,
    executeCaoliaoDispatchNotifyCallback,
    requireRbac,
    extractRequestUser,
    getWorkOrders: () => workOrdersStore,
    setWorkOrders: (next) => { workOrdersStore = next; savePersistentWorkOrders(workOrdersStore); },
    getEquipment: () => equipmentStore,
    setEquipment: (next) => { equipmentStore = next; savePersistentEquipment(equipmentStore); },
    getCaoliaoWebhookLogs: () => caoliaoWebhookLogs,
    setCaoliaoWebhookLogs: (next) => { caoliaoWebhookLogs = next; saveCaoliaoWebhookLogs(caoliaoWebhookLogs); },
    getCaoliaoMergeExclusions: () => caoliaoMergeExclusions,
    setCaoliaoMergeExclusions: (next) => { caoliaoMergeExclusions = next; saveCaoliaoMergeExclusions(caoliaoMergeExclusions); },
    getMergedProjectLedger,
    upsertDynamicProjectRecord,
    upsertProjectFromWorkOrderServer,
    upsertVendorCollabFromWorkOrder,
    getApprovals: () => approvalsStore,
    getVendorCollabOrders: () => vendorCollabOrdersStore,
    getBiddingProjects: () => biddingProjectsStore,
    enqueueCaoliaoDomainWriteback,
    issueSparePartForWorkOrder: corePersistenceHooks.issueSparePartForWorkOrder,
    audit: businessAudit
  });

  registerSystemKeysOverviewRoutes(app, {
    dataDir: DATA_DIR,
    requireRbac,
    loadCaoliaoSyncConfig
  });

  // 确保所有未匹配的 /api/* 路由始终返回明确 JSON 404，绝不回退为 SPA HTML 页面
  app.all('/api/*', (req, res) => {
    res.status(404).json({
      success: false,
      error: `请求的接口不存在 (${req.method} ${req.path})`
    });
  });

  // 统一拦截 /api/* 中间件异常（如请求体过大 413、非法 JSON 400 等），严禁返回 Express 默认 HTML 错误页
  app.use('/api', (err: any, _req: express.Request, res: express.Response, next: express.NextFunction) => {
    if (res.headersSent) {
      return next(err);
    }
    const status = Number(err?.status || err?.statusCode || 500);
    if (err?.type === 'entity.too.large' || status === 413) {
      return res.status(413).json({
        success: false,
        error: '上传的图片总体积超过服务端限制，请减少单次上传张数或重新拍摄后再试。'
      });
    }
    if (err instanceof SyntaxError && status === 400) {
      return res.status(400).json({
        success: false,
        error: '请求参数 JSON 格式无效，请刷新页面后重试。'
      });
    }
    return res.status(status >= 400 && status < 600 ? status : 500).json({
      success: false,
      error: err?.message || '服务端处理请求时发生异常，请稍后重试。'
    });
  });

  const isForceViteDev = process.env.FORCE_VITE_DEV === 'true';

  if (!isForceViteDev && isDistFresh) {
    console.log('[Server Mode] Serving freshly compiled dist/ bundle with gzip compression (fast & zero-timeout mode).');

    // 对带内容哈希的 JS/CSS 静态资源启用内存级 Gzip 压缩缓存（可将 ~1.8MB 压缩至 ~400KB，提速 4 倍以上）
    const gzipCache = new Map<string, { buf: Buffer; mtimeMs: number; contentType: string }>();
    const mimeByExt: Record<string, string> = {
      '.js': 'application/javascript; charset=utf-8',
      '.mjs': 'application/javascript; charset=utf-8',
      '.css': 'text/css; charset=utf-8',
      '.svg': 'image/svg+xml',
      '.json': 'application/json; charset=utf-8',
    };

    app.get('/assets/*', (req, res, next) => {
      const relPath = decodeURIComponent(req.path).replace(/^\/+/, '');
      const fullPath = path.resolve(distPath, relPath);
      if (!fullPath.startsWith(distPath + path.sep)) {
        return res.status(403).end();
      }
      if (!fs.existsSync(fullPath)) {
        // 严禁把不存在的旧哈希 JS/CSS 回退成 index.html（否则会触发 MIME text/html 致命加载报错）
        return res.status(404).type('text/plain').send('Asset not found');
      }
      const ext = path.extname(fullPath).toLowerCase();
      const contentType = mimeByExt[ext];
      const acceptEnc = String(req.headers['accept-encoding'] || '');
      if (contentType && acceptEnc.includes('gzip')) {
        try {
          const stat = fs.statSync(fullPath);
          let cached = gzipCache.get(fullPath);
          if (!cached || cached.mtimeMs !== stat.mtimeMs) {
            const raw = fs.readFileSync(fullPath);
            cached = {
              buf: zlib.gzipSync(raw, { level: 6 }),
              mtimeMs: stat.mtimeMs,
              contentType,
            };
            if (gzipCache.size > 180) gzipCache.clear();
            gzipCache.set(fullPath, cached);
          }
          res.setHeader('Content-Type', cached.contentType);
          res.setHeader('Content-Encoding', 'gzip');
          res.setHeader('Vary', 'Accept-Encoding');
          res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
          return res.send(cached.buf);
        } catch {
          return next();
        }
      }
      res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
      return res.sendFile(fullPath);
    });

    app.use(
      express.static(distPath, {
        index: false,
        maxAge: '1d',
      })
    );

    app.get('*', (req, res) => {
      // 静态资源后缀缺失时返回明确 404，绝不误返回 HTML
      if (/\.(js|mjs|css|map|png|jpg|jpeg|webp|svg|ico|woff2?)$/i.test(req.path)) {
        return res.status(404).end();
      }
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
      res.setHeader('Pragma', 'no-cache');
      res.setHeader('Expires', '0');
      res.sendFile(distHtmlPath);
    });
  } else {
    console.log('[Server Mode] Falling back to Vite dev middleware (unbuilt source changes detected).');
    process.env.DISABLE_HMR = 'true';
    app.use((req, res, next) => {
      if (req.path === '/' || req.path.startsWith('/src/') || req.path.endsWith('.html')) {
        res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
      }
      next();
    });
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: false,
        watch: null
      },
      appType: 'spa'
    });
    app.use(vite.middlewares);
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Medical Equipment Management Server running on http://localhost:${PORT}`);
    // 将耗时的存量数据合并与外部 RDS 同步延后至事件循环空闲后执行，确保首屏 HTTP 请求零阻塞秒级响应
    setTimeout(() => {
      try {
        const initReconcile = reconcileLogsAndWorkOrders();
        if (initReconcile.mergedPairs.length > 0) {
          console.log(
            `[Caoliao Merge Engine] Startup auto-merged ${initReconcile.mergedPairs.length} split pairs: ${initReconcile.mergedPairs
              .map(p => `${p.primaryRecordNo}<-${p.followupRecordNo}(${p.downtimeHours}h)`)
              .join(', ')}`
          );
        }
      } catch (e: any) {
        console.warn('[Caoliao Merge Engine] Startup reconcile notice:', e.message);
      }
    }, 800);
    if (!hasCaoliaoDbConfig()) {
      console.log('[Caoliao Auto-Sync] Skipped in demo mode or when database is not configured.');
      return;
    }
    // Auto-sync real code_ids from Caoliao RDS database in background (delayed 5s after boot to keep startup ultra-fast)
    setTimeout(async () => {
      try {
        const pool = getCaoliaoDbPool();
        const [rdsRows]: any = await pool.query(
          `SELECT b.code_id,
                  COALESCE(NULLIF(t.商品名称_2647281, ''), NULLIF(r.设备名称_2643376, ''), b.码名称) as name,
                  COALESCE(NULLIF(t.规格型号_2647282, ''), NULLIF(r.设备型号_2643378, '')) as model,
                  COALESCE(NULLIF(t.出厂编号_2647283, ''), NULLIF(r.设备编号_2643379, '')) as sn,
                  COALESCE(NULLIF(t.科室名称_2647288, ''), NULLIF(r.所在场所_2643382, '')) as dept,
                  t.科内编号_2907705 as kn,
                  t.10425_3013307 as zc,
                  COALESCE(NULLIF(t.类别_2665649, ''), NULLIF(r.类别_2643608, ''), b.模板名称) as cat,
                  COALESCE(NULLIF(t.生产企业名称_2647292, ''), NULLIF(r.生产厂家_2643377, '')) as mfr,
                  t.注册证编号_2647293 as regNo,
                  t.图片_2651798 as img,
                  t.外观展示_2729422 as appImg,
                  t.使用手册_2907249 as manualUrl,
                  t.视频示教_2907250 as videoUrl,
                  b.url,
                  b.码名称 as codeName,
                  b.目录 as dirName,
                  b.模板名称 as tplName,
                  b.状态 as qrStatus
           FROM base_codeinfo b
           LEFT JOIN template_codeinfo_131886095 t ON b.code_id = t.code_id
           LEFT JOIN template_codeinfo_131833878 r ON b.code_id = r.code_id
           WHERE b.目录 = '医疗设备' OR t.code_id IS NOT NULL`
        );
        const byCodeId = new Map<string, any>();
        const byZc = new Map<string, any>();
        const bySn = new Map<string, any>();
        rdsRows.forEach((r: any) => {
          if (r.code_id) byCodeId.set(String(r.code_id).trim(), r);
          if (r.zc) byZc.set(String(r.zc).trim(), r);
          if (r.sn && String(r.sn).trim() !== '-' && String(r.sn).trim().length >= 4) {
            bySn.set(String(r.sn).trim().toLowerCase(), r);
          }
        });
        const [allRepairs]: any = await pool.query('SELECT * FROM table_d233 ORDER BY record_id ASC');
        const repairsByCodeId = new Map<string, any[]>();
        allRepairs.forEach((r: any) => {
          const cId = String(r.code_id).trim();
          if (!repairsByCodeId.has(cId)) repairsByCodeId.set(cId, []);
          repairsByCodeId.get(cId)!.push(r);
        });

        let matched = 0;
        let repSynced = 0;
        equipmentStore = equipmentStore.map(equip => {
          const match = (equip.codeId && byCodeId.get(String(equip.codeId).trim())) ||
                        (equip.id && byZc.get(String(equip.id).trim())) ||
                        (equip.assetNo && byZc.get(String(equip.assetNo).trim())) ||
                        (equip.sn && bySn.get(String(equip.sn).trim().toLowerCase()));
          let updated = equip;
          if (match) {
            matched++;
            const photos = parseCaoliaoMediaUrls(match.img, match.appImg);
            const manuals = parseCaoliaoMediaUrls(match.manualUrl);
            const videos = parseCaoliaoMediaUrls(match.videoUrl);
            const regNoStr = String(match.regNo || '').trim();
            const knStr = String(match.kn || '').trim();
            const mfrStr = String(match.mfr || '').trim();
            updated = {
              ...equip,
              codeId: String(match.code_id),
              caoliaoUrl: match.url || equip.caoliaoUrl,
              caoliaoCodeName: match.codeName || match.name || equip.caoliaoCodeName,
              caoliaoProductName: String(match.name || '').trim() || equip.caoliaoProductName,
              caoliaoCategory: String(match.cat || '').trim() || equip.caoliaoCategory,
              caoliaoDirectory: String(match.dirName || '医疗设备').trim() || '医疗设备',
              caoliaoTemplateName: String(match.tplName || '').trim() || equip.caoliaoTemplateName,
              caoliaoStatus: String(match.qrStatus || '').trim() || equip.caoliaoStatus,
              registrationNo: regNoStr || equip.registrationNo,
              internalNo: equip.internalNo || knStr || undefined,
              manufacturer: (equip.manufacturer && equip.manufacturer !== '-') ? equip.manufacturer : (mfrStr || equip.manufacturer),
              caoliaoPhotos: photos.length > 0 ? photos : equip.caoliaoPhotos,
              caoliaoManualUrls: manuals.length > 0 ? manuals : equip.caoliaoManualUrls,
              caoliaoVideoUrls: videos.length > 0 ? videos : equip.caoliaoVideoUrls
            };
          }

          const effectiveCodeId = updated.codeId;
          if (effectiveCodeId && repairsByCodeId.has(effectiveCodeId)) {
            const caoliaoList = repairsByCodeId.get(effectiveCodeId) || [];
            const existingIds = new Set((updated.repairRecords || []).map((rec: any) => rec.id));
            const newRepairs: RepairRecord[] = [...(updated.repairRecords || [])];

            caoliaoList.forEach((r: any) => {
              const repId = `REP-CL-${r.record_id || r['记录编号']}`;
              if (!existingIds.has(repId)) {
                repSynced++;
                let faultDate = '2026-10-04 15:50:43';
                if (r['记录时间']) {
                  if (r['记录时间'] instanceof Date) {
                    const pad = (n: number) => String(n).padStart(2, '0');
                    faultDate = `${r['记录时间'].getFullYear()}-${pad(r['记录时间'].getMonth() + 1)}-${pad(r['记录时间'].getDate())} ${pad(r['记录时间'].getHours())}:${pad(r['记录时间'].getMinutes())}:${pad(r['记录时间'].getSeconds())}`;
                  } else {
                    faultDate = String(r['记录时间']).replace('T', ' ').slice(0, 19);
                  }
                }
                const newRec: RepairRecord = {
                  id: repId,
                  equipmentId: updated.id,
                  equipmentName: updated.name,
                  equipmentSn: updated.sn,
                  faultDate,
                  repairType: '草料二维码扫码报修',
                  faultDescription: `【草料单号 ${r['记录编号'] || r.record_id}】${r['故障表现_2645349'] || '现场扫码报修'}`,
                  technician: r['报修人姓名_2645353'] ? `${r['报修人姓名_2645353']} (手机: ${r['报修人手机_2645354'] || '未留'})` : (r['记录人'] || '临床医护'),
                  cost: 0,
                  partsReplaced: '草料线上直报',
                  resolution: r['处理状态'] ? `草料工单状态: ${r['处理状态']}` : '已同步至院内医工技术台账',
                  status: r['处理状态'] === '已完成' ? '已完成' : '处理中',
                  completionDate: r['处理状态'] === '已完成' ? faultDate : undefined,
                  department: updated.department,
                  reporterName: r['报修人姓名_2645353'] || r['记录人'],
                  reporterPhone: r['报修人手机_2645354'] || '',
                  codeId: effectiveCodeId,
                  recordNo: r['记录编号'] || String(r.record_id),
                  photoUrl: r['图片_2645350'] || '',
                  videoUrl: r['视频_2645351'] || '',
                  source: 'caoliao'
                };
                newRepairs.unshift(newRec);
                existingIds.add(repId);
              }
            });

            updated = {
              ...updated,
              repairRecords: newRepairs,
              repairCount: newRepairs.length,
              status: newRepairs.some(r => r.status !== '已完成') ? '故障待修' : updated.status
            };
          }

          return updated;
        });
        savePersistentEquipment(equipmentStore);

        // 启动后立即执行一次本地存量草料「报修 → 维保后续」幂等回溯合并（即使 RDS 暂不可用也能自愈存量割裂记录）
        const bootReconcile = reconcileLogsAndWorkOrders();
        if (bootReconcile.mergedPairs.length > 0) {
          console.log(`[Caoliao Merge Engine] Boot auto-merged ${bootReconcile.mergedPairs.length} split pairs: ${bootReconcile.mergedPairs.map(p => `${p.primaryRecordNo}<-${p.followupRecordNo}(${p.downtimeHours}h)`).join(', ')}`);
        }

        // 同步近期尚未入库的 RDS 报修(table_d233)与维保(table_d237)记录至日志池与派工单池
        const rdsSyncSummary = await syncCaoliaoRdsTables({ limitPerTable: 50, suppressAlert: false });
        console.log(`[Caoliao Auto-Sync] Successfully linked ${matched} equipments with official code_ids, synced ${repSynced} repairs, and bridged ${rdsSyncSummary.importedCount} recent RDS orders (table_d233 + table_d237).`);
      } catch (e: any) {
        console.warn('[Caoliao Auto-Sync] Notice:', e.message);
        try {
          reconcileLogsAndWorkOrders();
        } catch {}
      } finally {
        // 无论启动首轮拉取是否偶发网络抖动，均常驻开启每 8 秒草料 RDS 增量轮询与实时报修弹窗推送
        setInterval(() => {
          syncCaoliaoRdsTables({ limitPerTable: 20, suppressAlert: false }).catch(() => {});
        }, 8000);
      }
    }, 5000);
  });
}

startServer();
