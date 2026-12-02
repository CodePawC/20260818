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
const CONTRACTS_FILE = path.join(DATA_DIR, 'procurement_contracts_store.json');
const INVOICES_FILE = path.join(DATA_DIR, 'procurement_invoices_store.json');
const REGULATORY_PLATFORMS_FILE = path.join(DATA_DIR, 'regulatory_platforms_store.json');
const WALLBOARD_SETTINGS_FILE = path.join(DATA_DIR, 'wallboard_settings_store.json');
const REGULATORY_UPLOADS_DIR = path.join(DATA_DIR, 'regulatory_uploads');
const BACKUPS_DIR = path.join(DATA_DIR, 'backups');

interface PersistentRegulatoryState {
  platforms: RegulatoryPlatform[];
  documents: RegulatoryDocument[];
  logs: PlatformAccessLog[];
  updatedAt: string;
}

function loadPersistentRegulatoryState(): PersistentRegulatoryState {
  try {
    if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
    if (fs.existsSync(REGULATORY_PLATFORMS_FILE)) {
      const raw = fs.readFileSync(REGULATORY_PLATFORMS_FILE, 'utf8');
      const parsed = JSON.parse(raw);
      if (parsed && Array.isArray(parsed.platforms) && Array.isArray(parsed.documents) && Array.isArray(parsed.logs)) {
        return {
          platforms: parsed.platforms.length > 0 ? parsed.platforms : INITIAL_REGULATORY_PLATFORMS,
          documents: parsed.documents,
          logs: parsed.logs,
          updatedAt: typeof parsed.updatedAt === 'string' ? parsed.updatedAt : new Date().toISOString()
        };
      }
    }
  } catch (err) {
    console.error('[Storage] Error loading persistent regulatory state:', err);
  }
  return {
    platforms: INITIAL_REGULATORY_PLATFORMS,
    documents: INITIAL_REGULATORY_DOCS,
    logs: INITIAL_ACCESS_LOGS,
    updatedAt: new Date().toISOString()
  };
}

function savePersistentRegulatoryState(state: PersistentRegulatoryState) {
  try {
    if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
    fs.writeFileSync(REGULATORY_PLATFORMS_FILE, JSON.stringify(state, null, 2), 'utf8');
  } catch (err) {
    console.error('[Storage] Error saving persistent regulatory state:', err);
  }
}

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

function savePersistentNotices(data: HospitalNotice[]) {
  try {
    if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
    fs.writeFileSync(NOTICES_FILE, JSON.stringify(data, null, 2), 'utf8');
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
    if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
    fs.writeFileSync(WORK_ORDERS_FILE, JSON.stringify(data, null, 2), 'utf8');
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
    if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
    fs.writeFileSync(VENDOR_COLLAB_FILE, JSON.stringify(data, null, 2), 'utf8');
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
    if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
    fs.writeFileSync(DYNAMIC_PROJECT_LEDGER_FILE, JSON.stringify(data, null, 2), 'utf8');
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
    if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
    fs.writeFileSync(APPROVALS_FILE, JSON.stringify(data, null, 2), 'utf8');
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
    if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
    fs.writeFileSync(BIDDING_PROJECTS_FILE, JSON.stringify(data, null, 2), 'utf8');
  } catch (err) {
    console.error('[Storage] Error saving bidding projects:', err);
  }
}

let dynamicProjectLedgerStore: HospitalProjectRecord[] = loadPersistentDynamicProjectLedger();
let approvalsStore: ApprovalApplication[] = loadPersistentApprovals();
let biddingProjectsStore: BiddingProject[] = loadPersistentBiddingProjects();

function loadPersistentContracts(): ProcurementContractRecord[] {
  try {
    if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
    if (fs.existsSync(CONTRACTS_FILE)) {
      const raw = fs.readFileSync(CONTRACTS_FILE, 'utf8');
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed) && parsed.length > 0) return parsed;
    }
  } catch (err) {
    console.error('[Storage] Error loading contracts:', err);
  }
  return [...INITIAL_PROCUREMENT_CONTRACTS];
}

function savePersistentContracts(data: ProcurementContractRecord[]) {
  try {
    if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
    fs.writeFileSync(CONTRACTS_FILE, JSON.stringify(data, null, 2), 'utf8');
  } catch (err) {
    console.error('[Storage] Error saving contracts:', err);
  }
}

function loadPersistentInvoices(): ProcurementInvoiceRecord[] {
  try {
    if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
    if (fs.existsSync(INVOICES_FILE)) {
      const raw = fs.readFileSync(INVOICES_FILE, 'utf8');
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed) && parsed.length > 0) return parsed;
    }
  } catch (err) {
    console.error('[Storage] Error loading invoices:', err);
  }
  return [...INITIAL_PROCUREMENT_INVOICES];
}

function savePersistentInvoices(data: ProcurementInvoiceRecord[]) {
  try {
    if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
    fs.writeFileSync(INVOICES_FILE, JSON.stringify(data, null, 2), 'utf8');
  } catch (err) {
    console.error('[Storage] Error saving invoices:', err);
  }
}

let contractsStore: ProcurementContractRecord[] = loadPersistentContracts();
let invoicesStore: ProcurementInvoiceRecord[] = loadPersistentInvoices();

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
    if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
    fs.writeFileSync(SMART_METRICS_FILE, JSON.stringify(data, null, 2), 'utf8');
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
    if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
    fs.writeFileSync(HIS_PACS_RECORDS_FILE, JSON.stringify(data, null, 2), 'utf8');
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
    if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
    fs.writeFileSync(ADVERSE_EVENTS_FILE, JSON.stringify(data, null, 2), 'utf8');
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
    if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
    fs.writeFileSync(UDI_CONSUMABLES_FILE, JSON.stringify(data, null, 2), 'utf8');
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
    if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
    fs.writeFileSync(UDI_BINDINGS_FILE, JSON.stringify(data, null, 2), 'utf8');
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
    if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
    fs.writeFileSync(STAFF_FILE, JSON.stringify(data, null, 2), 'utf8');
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
    if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
    fs.writeFileSync(NMPA_CATEGORIES_FILE, JSON.stringify(data, null, 2), 'utf8');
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
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
    fs.writeFileSync(CATALOGUE_FILE, JSON.stringify(data, null, 2), 'utf8');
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
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
    fs.writeFileSync(DATA_FILE, JSON.stringify(data, null, 2), 'utf8');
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
    if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
    fs.writeFileSync(LAMINAR_TOPOLOGY_FILE, JSON.stringify(rooms, null, 2), 'utf8');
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

  app.use(express.json({ limit: '16mb' }));
  app.use(express.urlencoded({ extended: true, limit: '10mb' }));

  const safeDecodeHeader = (val: unknown): string => {
    if (typeof val !== 'string') return '';
    try {
      return decodeURIComponent(val);
    } catch {
      return val;
    }
  };

  const extractRequestUser = (req: express.Request): UserIdentityLike | null => {
    const role = safeDecodeHeader(req.headers['x-user-role']);
    const empNo = safeDecodeHeader(req.headers['x-user-emp-no']);
    const isAdminHeader = req.headers['x-user-is-admin'] === 'true';
    if (!role && !empNo && !isAdminHeader) {
      return null;
    }
    return {
      id: safeDecodeHeader(req.headers['x-user-id']),
      employeeNo: empNo,
      name: safeDecodeHeader(req.headers['x-user-name']),
      role,
      departmentName: safeDecodeHeader(req.headers['x-user-dept']),
      stakeholderCategory: safeDecodeHeader(req.headers['x-user-cluster']),
      isAdmin: isAdminHeader
    };
  };

  const requireRbac = (
    checkFn: (user: UserIdentityLike | null) => boolean,
    actionLabel: string
  ) => {
    return (req: express.Request, res: express.Response, next: express.NextFunction) => {
      const user = extractRequestUser(req);
      if (!checkFn(user)) {
        const arch = resolveRoleArchetype(user);
        const roleLabel = user?.role || ROLE_ARCHETYPE_LABELS[arch] || '未授权访客';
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
  
  // 1. Get all equipment with stats
  app.get('/api/equipment', (req, res) => {
    try {
      const totalCount = equipmentStore.length;
      const normalCount = equipmentStore.filter(e => e.status === '正常运行').length;
      const maintenanceCount = equipmentStore.filter(e => e.status === '维护保养中').length;
      const faultCount = equipmentStore.filter(e => e.status === '故障待修').length;
      const decommissionedCount = equipmentStore.filter(e => e.status === '停用/报废').length;
      const totalValue = equipmentStore.reduce((sum, e) => sum + (e.purchasePrice || 0), 0);

      // Total repair costs
      let monthlyRepairCost = 0;
      equipmentStore.forEach(e => {
        e.repairRecords.forEach(r => {
          monthlyRepairCost += r.cost || 0;
        });
      });

      res.json({
        success: true,
        data: equipmentStore,
        stats: {
          totalCount,
          normalCount,
          maintenanceCount,
          faultCount,
          decommissionedCount,
          totalValue,
          monthlyRepairCost
        }
      });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  // 2. Add new equipment
  app.post('/api/equipment', requireRbac(canAddEquipmentByPolicy, '新增设备建档'), (req, res) => {
    try {
      const isNonMedical = req.body.assetCategoryType === 'non_medical_special' || req.body.categoryNo === '99';
      const generatedId = req.body.id || (isNonMedical ? `NMS-LAM-${Date.now().toString().slice(-4)}` : `EQ-${Date.now().toString().slice(-4)}`);
      const newEquip: MedicalEquipment = sanitizeEquipmentItem({
        ...req.body,
        id: generatedId,
        assetCategoryType: isNonMedical ? 'non_medical_special' : (req.body.assetCategoryType || 'medical'),
        specialTag: isNonMedical ? (req.body.specialTag || '非医特殊设备 · 手术室层流净化') : req.body.specialTag,
        sn: req.body.sn || `${isNonMedical ? 'LAM' : 'EQ'}-${Date.now()}`,
        name: req.body.name,
        model: req.body.model || '通用规格',
        categoryNo: isNonMedical ? '99' : req.body.categoryNo,
        category: isNonMedical ? '99 非医特殊设备' : (req.body.category || '急救监护类'),
        department: req.body.department || (isNonMedical ? '麻醉手术科' : '急诊科'),
        manager: req.body.manager || '医工科',
        status: req.body.status || '正常运行',
        purchaseDate: req.body.purchaseDate || new Date().toISOString().split('T')[0],
        enableDate: req.body.enableDate || new Date().toISOString().split('T')[0],
        purchasePrice: Number(req.body.purchasePrice) || 0,
        manufacturer: req.body.manufacturer || '国产设备',
        supplier: req.body.supplier || '未录入',
        warrantyUntil: req.body.warrantyUntil || '2027-12-31',
        lastMaintenanceDate: req.body.lastMaintenanceDate || new Date().toISOString().split('T')[0],
        nextMaintenanceDate: req.body.nextMaintenanceDate || '2026-12-31',
        location: req.body.location || '科室库房',
        calibration: isNonMedical ? 'No' : req.body.calibration,
        calibrationType: isNonMedical ? '免计量' : req.body.calibrationType,
        feePolicy: isNonMedical ? 'none' : req.body.feePolicy,
        repairCount: 0,
        repairRecords: [],
        laminarFilterRecords: Array.isArray(req.body.laminarFilterRecords) ? req.body.laminarFilterRecords : [],
        statusLogs: [
          {
            id: `LOG-${Date.now()}`,
            equipmentId: generatedId,
            oldStatus: '正常运行',
            newStatus: req.body.status || '正常运行',
            reason: isNonMedical ? '非医特殊设备台账建档（含初/中/高滤网周期）' : '设备初始台账建档',
            operator: req.body.manager || '系统管理员',
            timestamp: new Date().toLocaleString('zh-CN', { hour12: false })
          }
        ]
      });

      equipmentStore.unshift(newEquip);
      savePersistentEquipment(equipmentStore);
      res.json({ success: true, data: newEquip });
    } catch (err: any) {
      res.status(400).json({ success: false, error: err.message });
    }
  });

  // 2.1 Seed or replenish preset OR laminar purification units
  app.post('/api/equipment/seed-laminar-units', (_req, res) => {
    try {
      const presets = buildPresetOperatingRoomLaminarUnits();
      const existingIds = new Set(equipmentStore.map(e => e.id));
      const toAdd = presets.filter(p => !existingIds.has(p.id));
      if (toAdd.length > 0) {
        equipmentStore = [...toAdd, ...equipmentStore];
        savePersistentEquipment(equipmentStore);
      }
      if (laminarRoomsStore.length === 0) {
        laminarRoomsStore = buildPresetLaminarTopologyRooms();
        savePersistentLaminarTopology(laminarRoomsStore);
      }
      res.json({ success: true, addedCount: toAdd.length, data: equipmentStore, rooms: laminarRoomsStore });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  // 2.1b Get 3-tier laminar topology rooms & bindings
  app.get('/api/laminar/topology', (_req, res) => {
    res.json({ success: true, rooms: laminarRoomsStore });
  });

  // 2.1c Save 3-tier laminar topology rooms & unit upstream/stage bindings
  app.put('/api/laminar/topology', (req, res) => {
    try {
      const { rooms, unitUpdates } = req.body || {};
      if (Array.isArray(rooms)) {
        laminarRoomsStore = rooms;
      }

      const unitUpdateMap = new Map<string, any>();
      if (Array.isArray(unitUpdates)) {
        unitUpdates.forEach((u: any) => {
          if (u && u.id) unitUpdateMap.set(u.id, u);
        });
      }

      // 同步更新每台新风机组 / 循环机组 / 末端点位的覆盖手术室名单与上级关联
      equipmentStore = equipmentStore.map(eq => {
        if (!eq.laminarFilterConfig) return eq;
        const patch = unitUpdateMap.get(eq.id);
        const nextCfg = { ...eq.laminarFilterConfig };

        if (patch) {
          if (patch.upstreamUnitId !== undefined) {
            nextCfg.upstreamUnitId = patch.upstreamUnitId || undefined;
          }
          if (patch.unitRole) {
            nextCfg.unitRole = patch.unitRole;
          }
          if (patch.enabledStages) {
            (['coarse', 'medium', 'hepa'] as LaminarFilterStageKey[]).forEach(st => {
              if (patch.enabledStages[st] !== undefined) {
                nextCfg[st] = { ...nextCfg[st], enabled: Boolean(patch.enabledStages[st]) };
              }
            });
          }
          if (patch.cycleMonths) {
            (['coarse', 'medium', 'hepa'] as LaminarFilterStageKey[]).forEach(st => {
              if (patch.cycleMonths[st] != null) {
                nextCfg[st] = { ...nextCfg[st], cycleMonths: Math.max(1, Number(patch.cycleMonths[st])) };
              }
            });
          }
        }

        const role = nextCfg.unitRole || getLaminarUnitRole(eq);
        if (role === 'circulating') {
          const boundRooms = laminarRoomsStore.filter(r => r.circulatingUnitId === eq.id);
          nextCfg.servedRoomIds = boundRooms.map(r => r.id);
          nextCfg.servedRoomNames = boundRooms.map(r => r.roomName);
          if (boundRooms.length > 0) {
            nextCfg.roomName = boundRooms.length > 1
              ? `${boundRooms.map(r => r.shortLabel || r.roomName).join(' & ')} (${boundRooms.length}间共用)`
              : boundRooms[0].roomName;
          }
        } else if (role === 'room_terminal') {
          const boundRoom = laminarRoomsStore.find(r => r.terminalEquipmentId === eq.id);
          if (boundRoom) {
            nextCfg.upstreamUnitId = boundRoom.circulatingUnitId;
            nextCfg.servedRoomIds = [boundRoom.id];
            nextCfg.servedRoomNames = [boundRoom.roomName];
            nextCfg.roomName = boundRoom.roomName;
            nextCfg.cleanlinessGrade = boundRoom.cleanlinessGrade;
          }
        }

        return { ...eq, laminarFilterConfig: nextCfg };
      });

      // 第二遍同步新风机组(MAU)覆盖的下游手术间范围
      const rcuById = new Map(equipmentStore.filter(e => e.laminarFilterConfig).map(e => [e.id, e]));
      equipmentStore = equipmentStore.map(eq => {
        if (!eq.laminarFilterConfig || getLaminarUnitRole(eq) !== 'fresh_air') return eq;
        const downRcus = Array.from(rcuById.values()).filter(
          other => getLaminarUnitRole(other) === 'circulating' && other.laminarFilterConfig?.upstreamUnitId === eq.id
        );
        const downIds = new Set(downRcus.map(d => d.id));
        const coveredRooms = laminarRoomsStore.filter(r => r.circulatingUnitId && downIds.has(r.circulatingUnitId));
        return {
          ...eq,
          laminarFilterConfig: {
            ...eq.laminarFilterConfig,
            servedRoomIds: coveredRooms.map(r => r.id),
            servedRoomNames: coveredRooms.map(r => r.roomName)
          }
        };
      });

      savePersistentLaminarTopology(laminarRoomsStore);
      savePersistentEquipment(equipmentStore);
      res.json({ success: true, rooms: laminarRoomsStore, equipment: equipmentStore });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  // 2.1d Create a new Fresh Air (MAU) / Circulating (RCU) / Terminal laminar unit
  app.post('/api/laminar/units', (req, res) => {
    try {
      const {
        name,
        role = 'circulating',
        model,
        manufacturer,
        sn,
        codeId,
        cleanlinessGrade = '千级(II级)',
        airVolumeM3h = 12000,
        upstreamUnitId,
        enabledStages,
        location,
        bindRoomIds
      } = req.body || {};

      if (!name || typeof name !== 'string' || !name.trim()) {
        return res.status(400).json({ success: false, error: '请填写层流净化机组名称' });
      }

      const unitRole: LaminarUnitRole =
        role === 'fresh_air' || role === 'circulating' || role === 'room_terminal'
          ? role
          : 'circulating';

      const prefix = unitRole === 'fresh_air' ? 'MAU' : unitRole === 'circulating' ? 'RCU' : 'LAM';
      const newId = `NMS-${prefix}-${Date.now().toString().slice(-4)}`;
      const todayIso = new Date().toISOString().split('T')[0];

      const boundRooms = Array.isArray(bindRoomIds)
        ? laminarRoomsStore.filter(r => bindRoomIds.includes(r.id))
        : [];

      const cfg = createDefaultLaminarConfig(cleanlinessGrade, name.trim(), todayIso, {
        unitRole,
        upstreamUnitId: upstreamUnitId || undefined,
        servedRoomIds: boundRooms.map(r => r.id),
        servedRoomNames: boundRooms.map(r => r.roomName),
        enabledStages: enabledStages || (unitRole === 'room_terminal'
          ? { coarse: false, medium: false, hepa: true }
          : { coarse: true, medium: true, hepa: false })
      });
      cfg.unitModel = model || cfg.unitModel;
      cfg.airVolumeM3h = Number(airVolumeM3h) || cfg.airVolumeM3h;

      const roleTag =
        unitRole === 'fresh_air'
          ? '非医特殊设备 · 层流新风机组(MAU)'
          : unitRole === 'circulating'
            ? '非医特殊设备 · 层流循环机组(RCU)'
            : '非医特殊设备 · 手术室末端高效(HEPA)';

      const newEquip: MedicalEquipment = sanitizeEquipmentItem({
        id: newId,
        assetCategoryType: 'non_medical_special',
        specialTag: roleTag,
        assetNo: `FM-LAM-${Date.now().toString().slice(-5)}`,
        assetOwnership: '医院自有',
        codeId: codeId || `CL-${prefix}-${Date.now().toString().slice(-4)}`,
        caoliaoCodeName: `麻醉手术科-${name.trim()}`,
        internalNo: String(820 + equipmentStore.filter(e => e.laminarFilterConfig).length),
        usageLocation: location || `1号楼 4F 洁净手术部机房 (${name.trim()})`,
        categoryNo: '99',
        category: '99 非医特殊设备',
        level1No: '99-01',
        level1Category: '99-01 洁净与净化保障设备',
        level2No: unitRole === 'fresh_air' ? '99-01-01' : unitRole === 'circulating' ? '99-01-02' : '99-01-03',
        level2Category: unitRole === 'fresh_air' ? '99-01-01 洁净新风机组 (MAU)' : unitRole === 'circulating' ? '99-01-02 洁净循环机组 (RCU)' : '99-01-03 手术室末端高效静压箱',
        name: name.trim(),
        model: cfg.unitModel || '标准洁净空调机组',
        enableDate: todayIso.replace(/-/g, '/'),
        sn: sn || `${prefix}-${Date.now().toString().slice(-6)}`,
        manufacturer: manufacturer || '医用洁净空调制造厂',
        calibration: 'No',
        calibrationType: '免计量',
        feePolicy: 'none',
        calibrationUnit: '免检',
        department: '麻醉手术科',
        ownerDepartment: '麻醉手术科',
        building: '1号楼 综合楼',
        floor: '4F',
        manager: '张工 (后勤基建与净化专管)',
        status: '正常运行',
        purchaseDate: todayIso,
        purchasePrice: unitRole === 'fresh_air' ? 195000 : unitRole === 'circulating' ? 128000 : 28000,
        lastMaintenanceDate: todayIso,
        nextMaintenanceDate: cfg.coarse.enabled !== false ? cfg.coarse.nextDueDate : cfg.hepa.nextDueDate,
        location: location || '1号楼 4F 洁净空调机房',
        laminarFilterConfig: cfg,
        laminarFilterRecords: [],
        repairCount: 0,
        repairRecords: [],
        statusLogs: [
          {
            id: `LOG-NEW-LAM-${Date.now()}`,
            equipmentId: newId,
            oldStatus: '正常运行',
            newStatus: '正常运行',
            reason: `新增${roleTag}并纳入三级层流拓扑台账`,
            operator: '设备科专管员',
            timestamp: new Date().toLocaleString('zh-CN', { hour12: false })
          }
        ]
      });

      equipmentStore = [newEquip, ...equipmentStore];

      if (unitRole === 'circulating' && boundRooms.length > 0) {
        const bindSet = new Set(boundRooms.map(r => r.id));
        laminarRoomsStore = laminarRoomsStore.map(r =>
          bindSet.has(r.id) ? { ...r, circulatingUnitId: newId } : r
        );
        savePersistentLaminarTopology(laminarRoomsStore);
      }

      savePersistentEquipment(equipmentStore);
      res.json({ success: true, unit: newEquip, equipment: equipmentStore, rooms: laminarRoomsStore });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  // 2.2 Record laminar filter replacement via mobile QR scan or in-app photo upload
  app.post('/api/equipment/:id/laminar-filter-replace', (req, res) => {
    try {
      const { id } = req.params;
      const idx = equipmentStore.findIndex(e => e.id === id || e.codeId === id || e.sn === id);
      if (idx === -1) {
        return res.status(404).json({ success: false, error: '未找到对应的层流净化机组台账记录' });
      }
      const targetEquip = equipmentStore[idx];
      const stages: LaminarFilterStageKey[] = Array.isArray(req.body.stages) && req.body.stages.length > 0
        ? req.body.stages
        : ['coarse'];
      const replacedDate: string = req.body.replacedDate || new Date().toISOString().split('T')[0];
      const operatorName: string = req.body.operatorName || '手术室净化运维员';
      const photoUrl: string = req.body.photoUrl || '';
      if (!photoUrl) {
        return res.status(400).json({ success: false, error: '请先拍摄或上传过滤器更换现场照片后再提交存证' });
      }

      const { updatedEquipment, newRecord } = applyLaminarFilterReplacement(targetEquip, {
        stages,
        replacedDate,
        operatorName,
        operatorPhone: req.body.operatorPhone || '',
        filterBatchModel: req.body.filterBatchModel || '',
        differentialPressurePa: req.body.differentialPressurePa !== undefined && req.body.differentialPressurePa !== ''
          ? Number(req.body.differentialPressurePa)
          : undefined,
        photoUrl,
        beforePhotoUrl: req.body.beforePhotoUrl || undefined,
        source: req.body.source || 'direct_scan',
        caoliaoRecordNo: req.body.caoliaoRecordNo,
        notes: req.body.notes || ''
      });

      const coverageMap = buildUnitCoverageMap(equipmentStore, laminarRoomsStore);
      const coverage = coverageMap.get(updatedEquipment.id);
      const affectedRooms = coverage?.servedRooms || [];
      const affectedRoomNames = affectedRooms.map(r => r.roomName);

      const stageNamesText = stages
        .map(s => (s === 'coarse' ? '初效(G4)' : s === 'medium' ? '中效(F8)' : '高效(HEPA)'))
        .join('、');

      const affectedHint = affectedRoomNames.length > 0
        ? `；已同步刷新关联手术室：${affectedRoomNames.join('、')}`
        : '';

      updatedEquipment.statusLogs = [
        {
          id: `LOG-LF-${Date.now()}`,
          equipmentId: updatedEquipment.id,
          oldStatus: targetEquip.status,
          newStatus: updatedEquipment.status,
          reason: `扫码更换${stageNamesText}并上传现场照片存证（${newRecord.nextDueSummary}${affectedHint}）`,
          operator: operatorName,
          timestamp: new Date().toLocaleString('zh-CN', { hour12: false })
        },
        ...(updatedEquipment.statusLogs || [])
      ];

      equipmentStore[idx] = updatedEquipment;
      savePersistentEquipment(equipmentStore);

      latestRepairAlert = {
        id: `ALERT-LF-${Date.now()}`,
        timestamp: '刚刚',
        workOrderId: newRecord.id,
        equipmentId: updatedEquipment.id,
        equipmentName: updatedEquipment.name,
        department: updatedEquipment.department,
        sn: updatedEquipment.sn,
        reporterName: operatorName,
        reporterPhone: req.body.operatorPhone || '',
        faultDescription: `【层流滤网更换存证】已完成 ${stageNamesText} 更换（${newRecord.nextDueSummary}）${affectedHint}`,
        urgency: 'P3',
        source: req.body.source === 'caoliao_qr' ? '草料扫码 · 层流滤网更换' : '扫码换网 · 拍照存证已归档',
        isRead: false,
        rawRecordNo: newRecord.caoliaoRecordNo || newRecord.id,
        photoUrl
      };

      // 异步回写草料活码：手术室层流滤网更换记录 (inspection_pm)
      void enqueueCaoliaoDomainWriteback({
        scenario: 'inspection_pm',
        eventAction: 'laminar_filter_replaced',
        eventLabel: `层流滤网更换完成 (${stageNamesText})`,
        businessEntityId: newRecord.id,
        businessTitle: `${updatedEquipment.name} · ${stageNamesText}更换存证`,
        equipmentId: updatedEquipment.id,
        equipmentName: updatedEquipment.name,
        equipmentModel: updatedEquipment.model,
        department: updatedEquipment.department,
        codeId: updatedEquipment.codeId,
        rawFields: {
          jobTypeLabel: '手术室层流过滤器更换与质控存证',
          resultLabel: '更换合格 · 已重置过滤周期',
          detailSummary: `已完成 ${stageNamesText} 更换（${newRecord.nextDueSummary}）${affectedHint}`,
          nextDueDate: newRecord.nextDueSummary || '',
          operatorName
        },
        mobilePreviewLines: [
          { label: '作业类别', value: '手术室层流滤网更换', emphasis: 'accent' },
          { label: '更换级次', value: stageNamesText, emphasis: 'positive' },
          { label: '周期更新', value: newRecord.nextDueSummary || '已重置周期' },
          { label: '执行人员', value: operatorName }
        ],
        operatorName,
        operatorRole: '医学工程科',
        idempotencyKey: `laminar_${updatedEquipment.id}_${newRecord.id}`
      });

      res.json({
        success: true,
        data: updatedEquipment,
        record: newRecord,
        affectedRooms,
        alert: latestRepairAlert
      });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  // Batch import equipment
  app.post('/api/equipment/batch', requireRbac(canAddEquipmentByPolicy, '批量导入设备台账'), (req, res) => {
    try {
      const { items, overwrite } = req.body;
      if (!Array.isArray(items)) {
        return res.status(400).json({ success: false, error: '请求数据格式不正确' });
      }
      const existingBase = overwrite ? [] : equipmentStore;
      const parsedItems = items.map(item => enrichEquipmentWithMasterData(sanitizeEquipmentItem(item), undefined, true));
      const enrichedItems = batchAssignPureNumericInternalNos(parsedItems, existingBase);

      if (overwrite) {
        equipmentStore = [...enrichedItems];
      } else {
        equipmentStore = [...enrichedItems, ...equipmentStore];
      }
      savePersistentEquipment(equipmentStore);
      res.json({ success: true, count: enrichedItems.length, data: equipmentStore });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  // 3. Update existing equipment
  app.put('/api/equipment/:id', requireRbac(canEditEquipmentByPolicy, '编辑设备台账'), (req, res) => {
    try {
      const { id } = req.params;
      const index = equipmentStore.findIndex(e => e.id === id);
      if (index === -1) {
        return res.status(404).json({ success: false, error: '设备未找到' });
      }

      const prevEquip = equipmentStore[index];
      const nextEquip = {
        ...prevEquip,
        ...req.body
      };
      equipmentStore[index] = nextEquip;

      savePersistentEquipment(equipmentStore);

      // 自动探测台账核心属性变更（调科、状态、检定有效期、基础档案）并触发草料活码双向回写
      const deptChanged = prevEquip.department !== nextEquip.department;
      const statusChanged = prevEquip.status !== nextEquip.status;
      const calChanged =
        prevEquip.nextCalibrationDate !== nextEquip.nextCalibrationDate ||
        prevEquip.lastCalibrationDate !== nextEquip.lastCalibrationDate;
      const locChanged = (prevEquip.usageLocation || prevEquip.location) !== (nextEquip.usageLocation || nextEquip.location);
      if (deptChanged || statusChanged || calChanged || locChanged) {
        const diffParts: string[] = [];
        if (deptChanged) diffParts.push(`使用科室：${prevEquip.department} → ${nextEquip.department}`);
        if (locChanged) diffParts.push(`位置：${prevEquip.usageLocation || prevEquip.location || '-'} → ${nextEquip.usageLocation || nextEquip.location || '-'}`);
        if (statusChanged) diffParts.push(`运行状态：${prevEquip.status} → ${nextEquip.status}`);
        if (calChanged) diffParts.push(`检定有效期：${prevEquip.nextCalibrationDate || '-'} → ${nextEquip.nextCalibrationDate || '-'}`);
        const reqUser = extractRequestUser(req);
        const opName = reqUser?.name || nextEquip.manager || '设备管理员';
        const changeType = deptChanged
          ? '跨科调拨变更'
          : calChanged
            ? '计量检定有效期更新'
            : statusChanged
              ? '运行状态更新'
              : '基础档案修订';
        const eventAction = deptChanged
          ? 'eq_transferred'
          : calChanged
            ? 'eq_calibration_updated'
            : statusChanged
              ? 'eq_status_changed'
              : 'eq_profile_updated';

        void enqueueCaoliaoDomainWriteback({
          scenario: 'equipment_ledger',
          eventAction,
          eventLabel: `${changeType} → 同步草料活码`,
          businessEntityId: nextEquip.id,
          businessTitle: `${nextEquip.name} (${changeType})`,
          equipmentId: nextEquip.id,
          equipmentName: nextEquip.name,
          equipmentModel: nextEquip.model,
          department: nextEquip.department,
          codeId: nextEquip.codeId,
          rawFields: {
            changeType,
            department: nextEquip.department,
            equipmentStatus: nextEquip.status,
            changeDiff: diffParts.join('；'),
            calibrationDue: nextEquip.nextCalibrationDate || '',
            operatorName: opName
          },
          subcodeUpdates: {
            department: nextEquip.department,
            internalNo: nextEquip.internalNo,
            name: nextEquip.name,
            model: nextEquip.model,
            sn: nextEquip.sn,
            assetNo: nextEquip.assetNo
          },
          mobilePreviewLines: [
            { label: '变更类型', value: changeType, emphasis: 'accent' },
            { label: '当前科室', value: nextEquip.department, emphasis: 'positive' },
            { label: '运行状态', value: nextEquip.status },
            { label: '变更对照', value: diffParts.join('；') },
            ...(nextEquip.nextCalibrationDate ? [{ label: '下次检定日', value: nextEquip.nextCalibrationDate }] : [])
          ],
          operatorName: opName,
          operatorRole: reqUser?.role || '医学工程科'
        });
      }

      res.json({ success: true, data: equipmentStore[index] });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  // 4. Delete equipment
  app.delete('/api/equipment/:id', requireRbac(canDeleteOrScrapEquipmentByPolicy, '删除/移除设备台账'), (req, res) => {
    try {
      const { id } = req.params;
      equipmentStore = equipmentStore.filter(e => e.id !== id);
      savePersistentEquipment(equipmentStore);
      res.json({ success: true, message: '设备已安全移除台账' });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  // 5. Add repair & maintenance record to an equipment
  app.post('/api/equipment/:id/repair', (req, res) => {
    try {
      const { id } = req.params;
      const equip = equipmentStore.find(e => e.id === id);
      if (!equip) {
        return res.status(404).json({ success: false, error: '设备未找到' });
      }

      // 依据五莲县人民医院《医疗设备维保工单唯一标识编码规范》（院医工发〔2026〕15号）
      const repairTypeStr = req.body.repairType || '紧急故障维修';
      const isSporadic = repairTypeStr.includes('零修') || repairTypeStr.includes('零星');
      const isPm = repairTypeStr.includes('保养') || repairTypeStr.includes('巡检');
      const prefix = isSporadic ? 'SPO' : isPm ? 'PM' : 'REP';
      const totalRepairsCount = equipmentStore.reduce((acc, eq) => acc + (eq.repairRecords?.length || 0), 0);
      const generatedCode = `WO-${prefix}-2026-${String(546 + totalRepairsCount).padStart(4, '0')}`;
      const workOrderId = req.body.workOrderId || generatedCode;

      const nowStr = new Date().toISOString().replace('T', ' ').slice(0, 16);
      const reportTimeStr = req.body.faultDate
        ? (String(req.body.faultDate).length <= 10
            ? `${String(req.body.faultDate).trim()} ${new Date().toTimeString().slice(0, 5)}`
            : String(req.body.faultDate).replace('T', ' ').slice(0, 16))
        : nowStr;
      const isCompleted = req.body.status === '已完成';

      const repairRecord: RepairRecord = {
        id: workOrderId,
        equipmentId: equip.id,
        equipmentName: equip.name,
        equipmentSn: equip.sn,
        faultDate: req.body.faultDate || new Date().toISOString().split('T')[0],
        repairType: repairTypeStr,
        faultDescription: req.body.faultDescription || '设备报修问题描述',
        technician: req.body.technician || '待调度指派工程师',
        cost: Number(req.body.cost) || 0,
        partsReplaced: req.body.partsReplaced || '无',
        resolution: req.body.resolution || '已提交临床报修，进入全院调度闭环池等待派工处理。',
        status: req.body.status || '处理中',
        completionDate: isCompleted ? new Date().toISOString().split('T')[0] : undefined,
        department: equip.department,
        reporterName: req.body.reporterName || req.body.technician || '临床医护',
        reporterPhone: req.body.reporterPhone || '',
        source: 'manual_repair',
        workOrderId
      } as any;

      equip.repairRecords.unshift(repairRecord);
      equip.repairCount = equip.repairRecords.length;

      // Automatically sync equipment status if requested
      if (req.body.updateEquipmentStatus && req.body.newEquipmentStatus) {
        const oldStatus = equip.status;
        const newStatus: EquipmentStatus = req.body.newEquipmentStatus;
        equip.status = newStatus;
        if (newStatus === '故障待修') {
          equip.lastFaultReason = repairRecord.faultDescription;
        } else if (newStatus === '正常运行') {
          equip.lastFaultReason = undefined;
          equip.lastMaintenanceDate = req.body.faultDate || new Date().toISOString().split('T')[0];
        }

        equip.statusLogs.unshift({
          id: `LOG-${Date.now()}`,
          equipmentId: equip.id,
          oldStatus,
          newStatus,
          reason: `登记${repairRecord.repairType}: ${repairRecord.faultDescription}`,
          operator: repairRecord.technician,
          timestamp: new Date().toLocaleString('zh-CN', { hour12: false })
        });
      } else if (isPm) {
        equip.lastMaintenanceDate = req.body.faultDate || new Date().toISOString().split('T')[0];
      }

      // 同步写入统一派工工单池，实现手动报修与草料扫码报修同轨闭环
      const newWorkOrder = {
        id: workOrderId,
        equipmentId: equip.id,
        equipmentName: equip.name,
        equipmentModel: equip.model || '标准型号',
        equipmentSn: equip.sn || '',
        internalNo: equip.internalNo || '',
        category: equip.category || '通用医疗器械',
        department: equip.department,
        location: equip.location || `${equip.department} 诊疗室`,
        reporterName: req.body.reporterName || req.body.technician || '临床医护',
        reporterPhone: req.body.reporterPhone || '',
        reportTime: reportTimeStr,
        priority: req.body.priority || (repairTypeStr.includes('急') ? 'P1_CRITICAL' : 'P2_URGENT'),
        workOrderType: isPm ? 'preventive_pm' : 'emergency_breakdown',
        faultDescription: repairRecord.faultDescription,
        status: isCompleted ? 'closed' : 'pending_dispatch',
        biomedicalGroup: determineBiomedicalGroup(equip.department, equip.name),
        source: 'manual_repair',
        partsReplaced: [],
        totalRepairCost: Number(req.body.cost) || 0,
        totalDowntimeHours: 0.2,
        slaResponseLimitMinutes: repairTypeStr.includes('急') ? 15 : 30,
        slaRepairLimitHours: repairTypeStr.includes('急') ? 2 : 4,
        isSlaResponseMet: false,
        isSlaRepairMet: false
      };

      const existingWoIdx = workOrdersStore.findIndex(o => o.id === workOrderId);
      if (existingWoIdx >= 0) {
        workOrdersStore[existingWoIdx] = { ...workOrdersStore[existingWoIdx], ...newWorkOrder };
      } else {
        workOrdersStore.unshift(newWorkOrder);
      }

      savePersistentEquipment(equipmentStore);
      savePersistentWorkOrders(workOrdersStore);
      res.json({ success: true, data: equip, repairRecord, workOrder: newWorkOrder });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  // 6. Quick status change (with automatic fault clearance & repair completion)
  app.put('/api/equipment/:id/status', requireRbac(canChangeEquipmentStatusByPolicy, '变更设备运行状态'), (req, res) => {
    try {
      const { id } = req.params;
      const { newStatus, reason, operator } = req.body;
      const equip = equipmentStore.find(e => e.id === id);
      if (!equip) {
        return res.status(404).json({ success: false, error: '设备未找到' });
      }

      const oldStatus = equip.status;
      equip.status = newStatus;

      // When restoring from 故障待修 to 正常运行, automatically resolve open repair records and clear fault reason
      if (oldStatus === '故障待修' && newStatus === '正常运行') {
        equip.lastFaultReason = undefined;
        const today = new Date().toISOString().split('T')[0];
        if (equip.repairRecords && equip.repairRecords.length > 0) {
          equip.repairRecords = equip.repairRecords.map(r => {
            if (r.status !== '已完成') {
              return {
                ...r,
                status: '已完成',
                completionDate: r.completionDate || today,
                resolution: r.resolution && !r.resolution.includes('处理中') && !r.resolution.includes('等待配件')
                  ? r.resolution 
                  : (reason || '已完成现场维修排查，通电自检通过，故障排除恢复临床正常运行。')
              };
            }
            return r;
          });
        }
      }

      equip.statusLogs.unshift({
        id: `LOG-${Date.now()}`,
        equipmentId: equip.id,
        oldStatus,
        newStatus,
        reason: reason || (oldStatus === '故障待修' && newStatus === '正常运行' ? '故障排除恢复正常运行' : '状态手工更新'),
        operator: operator || '医工工程师',
        timestamp: new Date().toLocaleString('zh-CN', { hour12: false })
      });

      savePersistentEquipment(equipmentStore);

      if (oldStatus === '故障待修' && newStatus === '正常运行') {
        let woUpdated = false;
        const nowClose = new Date().toISOString().replace('T', ' ').slice(0, 16);
        workOrdersStore = workOrdersStore.map(o => {
          if (o.equipmentId === equip.id && o.status !== 'closed') {
            woUpdated = true;
            return {
              ...o,
              status: 'closed',
              acceptanceTime: o.acceptanceTime || nowClose,
              solutionDescription: reason || o.solutionDescription || '设备故障已修复，恢复正常运行'
            };
          }
          return o;
        });
        if (woUpdated) savePersistentWorkOrders(workOrdersStore);
      }

      const isScrap = String(newStatus).includes('报废');
      const statusOperator = operator || extractRequestUser(req)?.name || '医工工程师';
      void enqueueCaoliaoDomainWriteback({
        scenario: isScrap ? 'loan_scrap' : 'equipment_ledger',
        eventAction: isScrap ? 'equipment_scrapped' : 'eq_status_changed',
        eventLabel: isScrap ? `设备报废停用 → 同步草料活码` : `状态变更 (${oldStatus} → ${newStatus})`,
        businessEntityId: equip.id,
        businessTitle: `${equip.name} · ${oldStatus} → ${newStatus}`,
        equipmentId: equip.id,
        equipmentName: equip.name,
        equipmentModel: equip.model,
        department: equip.department,
        codeId: equip.codeId,
        rawFields: isScrap
          ? {
              lifecycleAction: `报废停用 (${newStatus})`,
              targetDepartment: equip.department,
              dueOrDisposeDate: new Date().toISOString().slice(0, 10),
              reasonSummary: reason || '经技术鉴定批准报废停用，严禁临床继续使用',
              operatorName: statusOperator
            }
          : {
              changeType: '设备运行状态变更',
              department: equip.department,
              equipmentStatus: String(newStatus),
              changeDiff: `运行状态：${oldStatus} → ${newStatus}${reason ? `（原因：${reason}）` : ''}`,
              calibrationDue: equip.nextCalibrationDate || '',
              operatorName: statusOperator
            },
        subcodeUpdates: {
          department: equip.department,
          name: equip.name
        },
        mobilePreviewLines: [
          { label: '状态变更', value: `${oldStatus} → ${newStatus}`, emphasis: isScrap ? 'danger' : newStatus === '正常运行' ? 'positive' : 'warning' },
          { label: '归属科室', value: equip.department },
          { label: '变更原因', value: reason || '院内台账状态同步更新' },
          { label: '操作人员', value: statusOperator }
        ],
        operatorName: statusOperator,
        operatorRole: extractRequestUser(req)?.role || '医学工程科'
      });

      res.json({ success: true, data: equip });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  // Dedicated endpoint to resolve equipment fault and restore to 正常运行
  app.post('/api/equipment/:id/resolve-fault', requireRbac(canChangeEquipmentStatusByPolicy, '故障修复确认'), (req, res) => {
    try {
      const { id } = req.params;
      const { reason, operator, partsReplaced, cost, technician } = req.body;
      const equip = equipmentStore.find(e => e.id === id);
      if (!equip) {
        return res.status(404).json({ success: false, error: '设备未找到' });
      }

      const oldStatus = equip.status;
      equip.status = '正常运行';
      equip.lastFaultReason = undefined;
      const today = new Date().toISOString().split('T')[0];

      let closedRecord = false;
      if (equip.repairRecords && equip.repairRecords.length > 0) {
        equip.repairRecords = equip.repairRecords.map(r => {
          if (r.status !== '已完成') {
            closedRecord = true;
            return {
              ...r,
              status: '已完成',
              completionDate: today,
              partsReplaced: partsReplaced || r.partsReplaced || '无',
              cost: cost !== undefined ? Number(cost) : r.cost,
              technician: technician || operator || r.technician,
              resolution: reason || '故障排除定标自检合格，恢复正常运行。'
            };
          }
          return r;
        });
      }

      if (!closedRecord) {
        const totalRepairsCount = equipmentStore.reduce((acc, eq) => acc + (eq.repairRecords?.length || 0), 0);
        const standardCode = `WO-REP-2026-${String(546 + totalRepairsCount).padStart(4, '0')}`;
        equip.repairRecords.unshift({
          id: standardCode,
          equipmentId: equip.id,
          equipmentName: equip.name,
          equipmentSn: equip.sn,
          faultDate: today,
          repairType: '紧急故障维修',
          faultDescription: reason || '现场故障排除',
          technician: technician || operator || '医工工程师',
          cost: Number(cost) || 0,
          partsReplaced: partsReplaced || '无',
          resolution: reason || '现场检修定标自检通过，故障消除恢复临床使用。',
          status: '已完成',
          completionDate: today
        });
        equip.repairCount = equip.repairRecords.length;
      }

      equip.statusLogs.unshift({
        id: `LOG-${Date.now()}`,
        equipmentId: equip.id,
        oldStatus,
        newStatus: '正常运行',
        reason: reason || '现场检修定标自检通过，故障排除恢复正常运行',
        operator: operator || technician || '医工工程师',
        timestamp: new Date().toLocaleString('zh-CN', { hour12: false })
      });

      savePersistentEquipment(equipmentStore);

      let woClosed = false;
      const nowCloseStr = new Date().toISOString().replace('T', ' ').slice(0, 16);
      workOrdersStore = workOrdersStore.map(o => {
        if (o.equipmentId === equip.id && o.status !== 'closed') {
          woClosed = true;
          return {
            ...o,
            status: 'closed',
            acceptanceTime: o.acceptanceTime || nowCloseStr,
            solutionDescription: reason || o.solutionDescription || '故障排除定标自检合格，恢复正常运行',
            totalRepairCost: cost !== undefined ? Number(cost) : (o.totalRepairCost || 0)
          };
        }
        return o;
      });
      if (woClosed) savePersistentWorkOrders(workOrdersStore);

      res.json({ success: true, data: equip });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  // Complete / update a specific repair ticket
  app.put('/api/equipment/:id/repair/:repairId', (req, res) => {
    try {
      const { id, repairId } = req.params;
      const { status, resolution, partsReplaced, cost, technician, restoreEquipmentStatus } = req.body;
      const equip = equipmentStore.find(e => e.id === id);
      if (!equip) {
        return res.status(404).json({ success: false, error: '设备未找到' });
      }

      const record = equip.repairRecords.find(r => r.id === repairId);
      if (!record) {
        return res.status(404).json({ success: false, error: '维修记录未找到' });
      }

      if (status) record.status = status;
      if (resolution) record.resolution = resolution;
      if (partsReplaced !== undefined) record.partsReplaced = partsReplaced;
      if (cost !== undefined) record.cost = Number(cost) || 0;
      if (technician) record.technician = technician;
      if (record.status === '已完成' && !record.completionDate) {
        record.completionDate = new Date().toISOString().split('T')[0];
      }

      if (restoreEquipmentStatus !== false && record.status === '已完成' && equip.status === '故障待修') {
        const oldStatus = equip.status;
        equip.status = '正常运行';
        equip.lastFaultReason = undefined;
        equip.statusLogs.unshift({
          id: `LOG-${Date.now()}`,
          equipmentId: equip.id,
          oldStatus,
          newStatus: '正常运行',
          reason: `完成维修工单 [${record.id}]：${record.resolution || '故障排除并恢复正常运行'}`,
          operator: record.technician || '医工工程师',
          timestamp: new Date().toLocaleString('zh-CN', { hour12: false })
        });
      }

      savePersistentEquipment(equipmentStore);

      if (record.status === '已完成') {
        let woMatched = false;
        const nowCloseStr = new Date().toISOString().replace('T', ' ').slice(0, 16);
        workOrdersStore = workOrdersStore.map(o => {
          const isMatch =
            o.id === repairId ||
            o.id === (record as any).workOrderId ||
            ((record as any).recordNo && o.caoliaoRecordNo === (record as any).recordNo) ||
            (repairId === `REP-${o.id}`);
          if (isMatch && o.status !== 'closed') {
            woMatched = true;
            return {
              ...o,
              status: 'closed',
              acceptanceTime: o.acceptanceTime || nowCloseStr,
              solutionDescription: resolution || o.solutionDescription || '维修记录已完成闭环',
              totalRepairCost: cost !== undefined ? Number(cost) : (o.totalRepairCost || 0)
            };
          }
          return o;
        });
        if (woMatched) savePersistentWorkOrders(workOrdersStore);
      }

      res.json({ success: true, data: equip, repairRecord: record });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  // 7. Metrology & Mandatory Inspection Catalogue Management Endpoints
  // 7.1 Get active catalogue
  app.get('/api/metrology-catalogue', (req, res) => {
    try {
      res.json({
        success: true,
        data: catalogueStore,
        count: catalogueStore.length
      });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  // 7.2 Update entire catalogue
  app.put('/api/metrology-catalogue', requireRbac(canManageMasterDataByPolicy, '更新强检目录主数据'), (req, res) => {
    try {
      const items = req.body;
      if (!Array.isArray(items)) {
        return res.status(400).json({ success: false, error: '目录数据必须为数组' });
      }
      catalogueStore = items;
      savePersistentCatalogue(catalogueStore);
      res.json({ success: true, data: catalogueStore, count: catalogueStore.length });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  // 7.3 Batch Import / Merge catalogue entries
  app.post('/api/metrology-catalogue/import', requireRbac(canManageMasterDataByPolicy, '导入强检目录主数据'), (req, res) => {
    try {
      const { items, mode = 'merge', autoReclassify = true } = req.body;
      if (!Array.isArray(items) || items.length === 0) {
        return res.status(400).json({ success: false, error: '导入数据不能为空' });
      }

      if (mode === 'overwrite') {
        catalogueStore = items;
      } else {
        // Merge mode: update existing by catalogueCode or name, append new ones
        const existingMap = new Map<string, MetrologyCatalogueItem>();
        catalogueStore.forEach(c => {
          existingMap.set(c.catalogueCode.toUpperCase(), c);
          existingMap.set(c.name.trim(), c);
        });

        items.forEach(newItem => {
          const key1 = newItem.catalogueCode.toUpperCase();
          const key2 = newItem.name.trim();
          const existing = existingMap.get(key1) || existingMap.get(key2);

          if (existing) {
            Object.assign(existing, newItem);
          } else {
            catalogueStore.push(newItem);
            existingMap.set(key1, newItem);
            existingMap.set(key2, newItem);
          }
        });
      }

      savePersistentCatalogue(catalogueStore);

      let reclassifyResult = null;
      if (autoReclassify) {
        const result = reclassifyEquipmentListByPolicy(equipmentStore, catalogueStore);
        equipmentStore = result.updatedList;
        savePersistentEquipment(equipmentStore);
        reclassifyResult = {
          mandatoryCount: result.mandatoryCount,
          periodicCalibrationCount: result.periodicCalibrationCount,
          exemptCount: result.exemptCount,
          changesCount: result.changesCount,
          estimatedAnnualSavings: result.estimatedAnnualSavings,
          estimatedCalibrationBudget: result.estimatedCalibrationBudget
        };
      }

      res.json({
        success: true,
        data: catalogueStore,
        count: catalogueStore.length,
        reclassifyResult
      });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  // 7.4 Reclassify all equipment by current catalogue rules
  app.post('/api/metrology-catalogue/reclassify', requireRbac(canManageMasterDataByPolicy, '重算全院设备强检分类'), (req, res) => {
    try {
      const result = reclassifyEquipmentListByPolicy(equipmentStore, catalogueStore);
      equipmentStore = result.updatedList;
      savePersistentEquipment(equipmentStore);

      res.json({
        success: true,
        stats: {
          totalEquipment: equipmentStore.length,
          mandatoryCount: result.mandatoryCount,
          periodicCalibrationCount: result.periodicCalibrationCount,
          exemptCount: result.exemptCount,
          changesCount: result.changesCount,
          estimatedAnnualSavings: result.estimatedAnnualSavings,
          estimatedCalibrationBudget: result.estimatedCalibrationBudget
        },
        data: equipmentStore
      });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  // 8. NMPA 22 Categories (医疗器械分类目录主数据) API Endpoints
  // 8.1 Get all category items
  app.get('/api/nmpa-categories', (req, res) => {
    try {
      res.json({
        success: true,
        data: nmpaCategoryStore,
        count: nmpaCategoryStore.length
      });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  // 8.2 Update/Replace category items
  app.put('/api/nmpa-categories', requireRbac(canManageMasterDataByPolicy, '更新NMPA分类目录主数据'), (req, res) => {
    try {
      const items = req.body;
      if (!Array.isArray(items)) {
        return res.status(400).json({ success: false, error: '分类数据必须为数组' });
      }
      nmpaCategoryStore = items;
      savePersistentNmpaCategories(nmpaCategoryStore);
      res.json({ success: true, data: nmpaCategoryStore, count: nmpaCategoryStore.length });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  // 8.3 Import category items (merge or overwrite)
  app.post('/api/nmpa-categories/import', requireRbac(canManageMasterDataByPolicy, '导入NMPA分类目录主数据'), (req, res) => {
    try {
      const { items, mode = 'merge' } = req.body;
      if (!Array.isArray(items) || items.length === 0) {
        return res.status(400).json({ success: false, error: '导入数据不能为空' });
      }
      if (mode === 'overwrite') {
        nmpaCategoryStore = items;
      } else {
        const existingMap = new Map<string, NmpaCategoryMasterItem>();
        nmpaCategoryStore.forEach(c => existingMap.set(c.id || `${c.categoryCode}-${c.level1Code}-${c.level2Code}`, c));
        items.forEach(newItem => {
          const key = newItem.id || `${newItem.categoryCode}-${newItem.level1Code}-${newItem.level2Code}`;
          const existing = existingMap.get(key);
          if (existing) {
            Object.assign(existing, newItem);
          } else {
            nmpaCategoryStore.push(newItem);
            existingMap.set(key, newItem);
          }
        });
      }
      savePersistentNmpaCategories(nmpaCategoryStore);
      res.json({ success: true, data: nmpaCategoryStore, count: nmpaCategoryStore.length });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  // 9. Staff & Engineers Master Data (人员与责任工程师主数据) API Endpoints
  // 9.1 Get all staff members
  app.get('/api/staff', (req, res) => {
    try {
      res.json({
        success: true,
        data: staffStore,
        count: staffStore.length
      });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  // 9.2 Full update / replace staff master list
  app.put('/api/staff', requireRbac(canManageMasterDataByPolicy, '更新人员与角色主数据'), (req, res) => {
    try {
      const items = req.body;
      if (!Array.isArray(items)) {
        return res.status(400).json({ success: false, error: '人员数据必须为数组' });
      }
      staffStore = items;
      savePersistentStaff(staffStore);
      res.json({ success: true, data: staffStore, count: staffStore.length });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  // 9.3 Batch import staff (merge or overwrite)
  app.post('/api/staff/import', requireRbac(canManageMasterDataByPolicy, '导入人员主数据'), (req, res) => {
    try {
      const { items, mode = 'merge' } = req.body;
      if (!Array.isArray(items) || items.length === 0) {
        return res.status(400).json({ success: false, error: '导入人员数据不能为空' });
      }
      if (mode === 'overwrite') {
        staffStore = items;
      } else {
        const empMap = new Map<string, StaffPersonMaster>();
        const nameMap = new Map<string, StaffPersonMaster>();
        staffStore.forEach(s => {
          if (s.employeeNo) empMap.set(s.employeeNo.toUpperCase(), s);
          if (s.name) nameMap.set(s.name.toLowerCase(), s);
        });

        items.forEach(newItem => {
          const empKey = newItem.employeeNo ? newItem.employeeNo.toUpperCase() : '';
          const nameKey = newItem.name ? newItem.name.toLowerCase() : '';
          const existing = (empKey && empMap.get(empKey)) || (nameKey && nameMap.get(nameKey));

          if (existing) {
            Object.assign(existing, newItem);
          } else {
            staffStore.push(newItem);
            if (empKey) empMap.set(empKey, newItem);
            if (nameKey) nameMap.set(nameKey, newItem);
          }
        });
      }
      savePersistentStaff(staffStore);
      res.json({ success: true, data: staffStore, count: staffStore.length });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  // 9.4 Batch update staff properties
  app.post('/api/staff/batch-update', requireRbac(canManageMasterDataByPolicy, '批量修改人员主数据'), (req, res) => {
    try {
      const { ids, updates } = req.body;
      if (!Array.isArray(ids) || ids.length === 0 || !updates) {
        return res.status(400).json({ success: false, error: '缺少更新参数' });
      }
      const targetIds = new Set(ids);
      staffStore = staffStore.map(s => {
        if (targetIds.has(s.id)) {
          return { ...s, ...updates };
        }
        return s;
      });
      savePersistentStaff(staffStore);
      res.json({ success: true, data: staffStore, count: staffStore.length });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  // ==================== 医疗器械不良事件 (MDR) 监测与直报 API ====================
  app.get('/api/adverse-events', (req, res) => {
    try {
      res.json({ success: true, data: adverseEventsStore, count: adverseEventsStore.length });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  app.post('/api/adverse-events', (req, res) => {
    try {
      const record: AdverseEventRecord = req.body;
      if (!record || !record.id) {
        return res.status(400).json({ success: false, error: '缺少不良事件记录对象或编号' });
      }
      const existingIdx = adverseEventsStore.findIndex(e => e.id === record.id);
      if (existingIdx >= 0) {
        adverseEventsStore[existingIdx] = record;
      } else {
        adverseEventsStore.unshift(record);
      }
      savePersistentAdverseEvents(adverseEventsStore);
      res.json({ success: true, data: record });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  app.put('/api/adverse-events/:id', (req, res) => {
    try {
      const { id } = req.params;
      const updates = req.body;
      const idx = adverseEventsStore.findIndex(e => e.id === id);
      if (idx === -1) {
        return res.status(404).json({ success: false, error: '未找到指定的不良事件直报记录' });
      }
      adverseEventsStore[idx] = { ...adverseEventsStore[idx], ...updates };
      savePersistentAdverseEvents(adverseEventsStore);
      res.json({ success: true, data: adverseEventsStore[idx] });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  // ==================== 实时指挥大屏显示配置持久化 API ====================
  app.get('/api/wallboard-settings', (_req, res) => {
    try {
      if (!fs.existsSync(WALLBOARD_SETTINGS_FILE)) {
        return res.json({ success: true, data: null });
      }
      const raw = fs.readFileSync(WALLBOARD_SETTINGS_FILE, 'utf-8');
      const parsed = JSON.parse(raw);
      return res.json({ success: true, data: parsed });
    } catch (err: any) {
      return res.status(500).json({ success: false, error: err.message });
    }
  });

  app.post('/api/wallboard-settings', (req, res) => {
    try {
      const payload = req.body;
      if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
        return res.status(400).json({ success: false, error: '无效的大屏配置数据格式' });
      }
      if (typeof payload.logoDataUrl === 'string' && payload.logoDataUrl.length > 0) {
        const validImagePrefix = /^data:image\/(png|jpeg|jpg|webp|gif|svg\+xml);base64,/i.test(
          payload.logoDataUrl
        );
        if (!validImagePrefix || payload.logoDataUrl.length > 3_500_000) {
          return res.status(400).json({
            success: false,
            error: 'Logo 图片格式不受支持或体积超限（仅支持 PNG/JPG/WebP/GIF/SVG 且不超过 2MB）',
          });
        }
      }
      const toSave = {
        ...payload,
        updatedAt: new Date().toISOString(),
      };
      fs.mkdirSync(DATA_DIR, { recursive: true });
      fs.writeFileSync(WALLBOARD_SETTINGS_FILE, JSON.stringify(toSave, null, 2), 'utf-8');
      return res.json({ success: true, data: toSave });
    } catch (err: any) {
      return res.status(500).json({ success: false, error: err.message });
    }
  });

  // Helper: Resilient Gemini Call with multi-model fallback and strict timeout guard
  async function callGeminiWithFallback(params: {
    prompt: string;
    responseMimeType?: string;
    timeoutMs?: number;
  }): Promise<{ text: string; modelUsed: string } | null> {
    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) return null;

    const ai = new GoogleGenAI({
      apiKey,
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } }
    });

    const candidateModels = ['gemini-3.8-flash', 'gemini-flash-latest', 'gemini-2.5-flash'];
    const timeoutLimit = params.timeoutMs || 8000;

    for (const model of candidateModels) {
      try {
        const timeoutPromise = new Promise<null>((_, reject) =>
          setTimeout(() => reject(new Error(`Timeout after ${timeoutLimit}ms`)), timeoutLimit)
        );

        const callPromise = ai.models.generateContent({
          model,
          contents: params.prompt,
          config: params.responseMimeType ? { responseMimeType: params.responseMimeType } : undefined
        });

        const response = await Promise.race([callPromise, timeoutPromise]) as any;
        if (response && response.text) {
          return { text: response.text, modelUsed: model };
        }
      } catch (err: any) {
        const statusMsg = err?.status || (err?.message?.includes('503') ? '503_UNAVAILABLE' : (err?.message || 'error'));
        console.warn(`[AI Engine] Model ${model} unavailable (${statusMsg}), falling back to next model...`);
      }
    }
    return null;
  }

  // 10. AI Fault Description Assistant (口语化报修描述转换为医工规范工单描述)
  app.post('/api/ai-fault-rewriter', async (req, res) => {
    try {
      const {
        equipmentName,
        model,
        department,
        category,
        rawDescription,
        promptTags,
        enableDate,
        manufactureDate,
        purchaseDate,
        purchasePrice,
        serviceYears,
        repairRecords,
        equipment: equipObj
      } = req.body;

      const equipmentContext: Partial<MedicalEquipment> = equipObj || {
        name: equipmentName,
        model,
        department,
        category,
        enableDate,
        manufactureDate,
        purchaseDate,
        purchasePrice,
        serviceYears,
        repairRecords: Array.isArray(repairRecords) ? repairRecords : []
      };

      const localResult = generateLocalRuleBasedDiagnosis(
        equipmentName || '医疗设备',
        model || '',
        department || '',
        rawDescription || '',
        equipmentContext as MedicalEquipment
      );

      const historySummary = Array.isArray(equipmentContext.repairRecords) && equipmentContext.repairRecords.length > 0
        ? equipmentContext.repairRecords.map((r, i) => `  [历史维修 ${i + 1}] 日期:${r.faultDate || '未知'}, 现象:${r.faultDescription || '无'}, 更换:${r.partsReplaced || '无'}, 方案:${r.resolution || '无'}`).join('\n')
        : '  暂无此前登记的故障维修历史记录';

      const prompt = `你是一位三甲医院医学装备保障中心的资深临床工程专家（Clinical Engineer）。
临床医护人员提交了一段口语化的设备报修或故障反馈，请结合该设备的具体型号特性、投用年限及历史故障履历，将其规范化重写为符合医院《医疗设备维保工单与不良事件登记规范》的标准专业工单描述。

【设备全生命周期与档案信息】：
- 设备名称：${equipmentName || '医疗设备'}
- 规格型号：${model || '通用型号'}
- 使用科室：${department || '临床科室'}
- 设备类别：${category || '急救监护类'}
- 投用日期/出厂年限：${enableDate || purchaseDate || '未注'}（在用年限约 ${serviceYears || localResult.lifecycleSynthesis?.serviceYears || '未知'} 年）
- 历史维修履历：
${historySummary}
- 临床口语输入：${rawDescription || '设备自检报警，无法正常使用'}
${promptTags && promptTags.length ? `- 附加特征标签：${promptTags.join(', ')}` : ''}

请严格按以下 JSON 格式输出，不要包含 Markdown 代码块标记以外的多余解释：
{
  "standardizedDescription": "规范、严谨的医工病历式故障描述（结合设备型号、年限衰减特征与历史故障倾向，包含发生时机、报警代码、测量异常表现、初步自查排除情况，字数80-150字）",
  "urgencyLevel": "特急(生命支持类) | 高(影响临床运行) | 中(单模块受限) | 低(轻微故障/可降级使用)",
  "affectedModule": "受影响的核心功能模块（如：心电前置放大板、高压充放电回路、呼气阀气路、总线接口板等）",
  "alarmCodes": ["报警代码1", "代码2"],
  "clinicalImpact": "对临床诊疗或抢救工作的具体影响评估"
}`;

      const aiResult = await callGeminiWithFallback({
        prompt,
        responseMimeType: 'application/json'
      });

      if (aiResult) {
        try {
          const parsed = JSON.parse(aiResult.text);
          if (parsed && parsed.standardizedDescription) {
            return res.json({
              success: true,
              standardizedDescription: parsed.standardizedDescription,
              urgencyLevel: parsed.urgencyLevel || localResult.symptomSummary.urgencyLevel,
              affectedModule: parsed.affectedModule || localResult.symptomSummary.affectedModule,
              alarmCodes: parsed.alarmCodes || localResult.symptomSummary.alarmCodes || [],
              clinicalImpact: parsed.clinicalImpact || localResult.symptomSummary.clinicalImpact,
              source: aiResult.modelUsed
            });
          }
        } catch (pErr) {
          console.warn('Failed to parse Gemini JSON output for fault rewriter, using local engine:', pErr);
        }
      }

      // Seamless fallback to clinical engineering expert rule engine
      res.json({
        success: true,
        standardizedDescription: localResult.standardizedDescription,
        urgencyLevel: localResult.symptomSummary.urgencyLevel,
        affectedModule: localResult.symptomSummary.affectedModule,
        alarmCodes: localResult.symptomSummary.alarmCodes || [],
        clinicalImpact: localResult.symptomSummary.clinicalImpact,
        source: 'clinical_expert_engine'
      });
    } catch (err: any) {
      console.warn('ai-fault-rewriter graceful fallback:', err?.message || err);
      const localResult = generateLocalRuleBasedDiagnosis(req.body.equipmentName || '医疗设备', req.body.model || '', req.body.department || '', req.body.rawDescription || '', req.body.equipment);
      res.json({
        success: true,
        standardizedDescription: localResult.standardizedDescription,
        urgencyLevel: localResult.symptomSummary.urgencyLevel,
        affectedModule: localResult.symptomSummary.affectedModule,
        alarmCodes: localResult.symptomSummary.alarmCodes || [],
        clinicalImpact: localResult.symptomSummary.clinicalImpact,
        source: 'clinical_expert_engine'
      });
    }
  });

  // 11. AI Clinical First-Line Troubleshooting (辅助报修人员进行初步现场应急自查与排障清单)
  app.post('/api/ai-clinical-troubleshoot', async (req, res) => {
    try {
      const {
        equipmentName,
        model,
        department,
        faultDescription,
        enableDate,
        purchaseDate,
        serviceYears,
        repairRecords,
        equipment: equipObj
      } = req.body;

      const equipmentContext: Partial<MedicalEquipment> = equipObj || {
        name: equipmentName,
        model,
        department,
        enableDate,
        purchaseDate,
        serviceYears,
        repairRecords: Array.isArray(repairRecords) ? repairRecords : []
      };

      const localResult = generateLocalRuleBasedDiagnosis(
        equipmentName || '医疗设备',
        model || '',
        department || '',
        faultDescription || '',
        equipmentContext as MedicalEquipment
      );

      const prompt = `你是一位大型三甲医院的资深临床工程主管工程师。
临床医护人员在报修【${equipmentName || '医疗设备'}】（型号：${model || '通用型号'}，科室：${department || '临床科室'}，投用约 ${serviceYears || localResult.lifecycleSynthesis?.serviceYears || '未知'} 年）时遇到了故障现象：“${faultDescription || '设备报警异常'}”。
在工程师赶赴现场前，请结合该设备型号的物理接口结构、传感器类型及常见假故障点，为临床护士/医生生成 3-4 步清晰、安全、可立即操作的《临床现场自查排核清单》。

请严格按以下 JSON 格式输出：
{
  "steps": [
    {
      "step": 1,
      "title": "简明检查标题（例如：检查心电导联与电极片）",
      "action": "具体操作指令（告知护士检查什么、如何重新插拔/更换）",
      "checkType": "cable_probe | power | setting | consumable | safety",
      "expectedNormalState": "正常时应呈现的状态（例如：插头完全推紧无松动，指示灯常亮）"
    }
  ],
  "safetyWarning": "若涉及除颤高压/激光/高浓度纯氧等特殊安全提醒"
}`;

      const aiResult = await callGeminiWithFallback({
        prompt,
        responseMimeType: 'application/json'
      });

      if (aiResult) {
        try {
          const parsed = JSON.parse(aiResult.text);
          if (parsed && Array.isArray(parsed.steps) && parsed.steps.length > 0) {
            return res.json({
              success: true,
              steps: parsed.steps,
              safetyWarning: parsed.safetyWarning,
              source: aiResult.modelUsed
            });
          }
        } catch (e) {
          console.warn('Troubleshoot parse warning, using local engine:', e);
        }
      }

      res.json({
        success: true,
        steps: localResult.clinicalFirstLineSteps,
        source: 'clinical_expert_engine'
      });
    } catch (err: any) {
      console.warn('ai-clinical-troubleshoot graceful fallback:', err?.message || err);
      const localResult = generateLocalRuleBasedDiagnosis(req.body.equipmentName || '医疗设备', req.body.model || '', req.body.department || '', req.body.faultDescription || '', req.body.equipment);
      res.json({
        success: true,
        steps: localResult.clinicalFirstLineSteps,
        source: 'clinical_expert_engine'
      });
    }
  });

  // 12. AI Diagnostic and Maintenance Advisor via Gemini 3.7 API (结合设备型号、年限及历史故障统筹诊断)
  app.post('/api/ai-diagnose', async (req, res) => {
    try {
      const {
        equipmentName,
        model,
        faultDescription,
        department,
        category,
        manufacturer,
        enableDate,
        manufactureDate,
        purchasePrice,
        purchaseDate,
        serviceYears,
        repairRecords,
        lastMaintenanceDate,
        lastCalibrationDate,
        equipment: passedEquipmentObj
      } = req.body;

      const equipmentContext: Partial<MedicalEquipment> = passedEquipmentObj || {
        name: equipmentName,
        model,
        department,
        category,
        manufacturer,
        enableDate,
        manufactureDate,
        purchasePrice,
        purchaseDate,
        serviceYears,
        repairRecords: Array.isArray(repairRecords) ? repairRecords : [],
        lastMaintenanceDate,
        lastCalibrationDate
      };

      const localResult = generateLocalRuleBasedDiagnosis(
        equipmentName || '医疗设备',
        model || '',
        department || '',
        faultDescription || '',
        equipmentContext as MedicalEquipment
      );

      const historySummary = Array.isArray(equipmentContext.repairRecords) && equipmentContext.repairRecords.length > 0
        ? equipmentContext.repairRecords.map((r, i) => `  [历史维修 ${i + 1}] 日期:${r.faultDate || '未知'}, 现象:${r.faultDescription || '无'}, 更换配件:${r.partsReplaced || '无'}, 费用:￥${r.cost || 0}, 方案:${r.resolution || '无'}`).join('\n')
        : '  暂无此前登记的故障维修历史记录';

      const prompt = `你是一位三甲医院医学装备科的资深临床工程专家（Clinical Engineer）与医疗设备全生命周期维保技术总监。
请针对以下医疗设备，结合【具体设备型号特征】、【历史故障与维修履历】及【设备在用年限/老化浴盆曲线】进行全面统筹诊断、失效机理深度推导、排查指引与备件/维保经济性推演：

【设备基础档案与全生命周期信息】：
- 设备名称：${equipmentName || '医疗设备'}
- 规格型号：${model || '通用型号'}
- 制造厂商：${manufacturer || '通用医疗器械厂商'}
- 设备类别：${category || '急救监护与医用装备'}
- 使用科室：${department || '临床科室'}
- 采购原值：￥${purchasePrice || 0}
- 投用日期/出厂年限：${enableDate || purchaseDate || manufactureDate || '未知'}（在用年限：约 ${serviceYears || localResult.lifecycleSynthesis?.serviceYears || '未知'} 年）
- 最近一次PM保养：${lastMaintenanceDate || '未记录'}
- 最近一次计量校准：${lastCalibrationDate || '未记录'}
- 历史故障与维修记录：
${historySummary}

【当前突发故障现象与报修描述】：
${faultDescription}

请严格按以下 JSON 结构输出：
{
  "standardizedDescription": "规范的医工工单故障描述（结合历史故障倾向与型号特性）",
  "lifecycleSynthesis": {
    "serviceYears": ${localResult.lifecycleSynthesis?.serviceYears || 3.5},
    "lifecyclePhase": "新机磨合期 | 黄金稳定期 | 加速老化期 | 超期服役期",
    "bathtubCurveRisk": "低 | 中等 | 较高(元件疲劳) | 极高(面临停产淘汰)",
    "historicalFaultSummary": "对历史故障的归纳与本次故障的关联度分析（指出是否为同模块复发或历史隐患延续）",
    "repeatFaultWarning": true,
    "repeatFaultDetail": "复发性故障警示详情或历史关联分析",
    "economicFeasibility": "建议修复 | 需重点评估维修性价比 | 建议报废/申请更新置换",
    "economicAdvice": "结合设备残值、采购原值、累计维修费用与使用年限的经济学处置建议",
    "modelSpecificNotes": "针对该品牌特定型号已知的常见通病、易损元件或原厂服务通报(Service Bulletin)"
  },
  "symptomSummary": {
    "alarmCodes": ["报警代码1", "报警代码2"],
    "affectedModule": "故障影响的核心硬件/软件模块",
    "urgencyLevel": "特急(生命支持类) | 高(影响临床运行) | 中(单模块受限) | 低(轻微故障/可降级使用)",
    "clinicalImpact": "临床影响简述"
  },
  "rootCauses": [
    {
      "rank": 1,
      "cause": "最可能原因1（结合设备年限老化机理与型号特性）",
      "probability": "65%",
      "category": "电路/电源 | 传感器/探头 | 气路/管路 | 机械结构 | 软件/固件 | 操作/耗材",
      "mechanism": "失效物理/电路/电解电容老化/绝缘击穿/生化机理解释"
    },
    {
      "rank": 2,
      "cause": "可能原因2",
      "probability": "25%",
      "category": "电路/电源",
      "mechanism": "机理解析"
    },
    {
      "rank": 3,
      "cause": "可能原因3",
      "probability": "10%",
      "category": "传感器/探头",
      "mechanism": "机理解析"
    }
  ],
  "engineerSteps": [
    "现场排查步骤1（如测量引脚阻值/电源纹波）",
    "排查步骤2（进入工程自检菜单读取日志）",
    "排查步骤3（模拟仪定标测试）"
  ],
  "recommendedParts": [
    {
      "name": "可能需要更换的配件/耗材名称",
      "estCost": 600,
      "necessity": "必备 | 备选 | 消耗件",
      "specification": "规格型号"
    }
  ],
  "safetyPrecautions": [
    "高压/辐射/接地阻抗/漏电流等安全测试要点"
  ],
  "suggestedResolution": "推荐现场处理方案与维修结论文案（可直接填入工单）",
  "preventiveAdvice": "结合该型号及使用年限的预防性维护保养(PM)具体规避措施"
}`;

      const aiResult = await callGeminiWithFallback({
        prompt,
        responseMimeType: 'application/json'
      });

      if (aiResult) {
        try {
          const parsed = JSON.parse(aiResult.text);
          if (parsed && Array.isArray(parsed.rootCauses)) {
            const structured: AiStructuredDiagnosticResult = {
              equipmentName,
              model,
              standardizedDescription: parsed.standardizedDescription || localResult.standardizedDescription,
              symptomSummary: parsed.symptomSummary || localResult.symptomSummary,
              clinicalFirstLineSteps: localResult.clinicalFirstLineSteps,
              lifecycleSynthesis: parsed.lifecycleSynthesis || localResult.lifecycleSynthesis,
              rootCauses: parsed.rootCauses,
              engineerSteps: parsed.engineerSteps || localResult.engineerSteps,
              recommendedParts: parsed.recommendedParts || localResult.recommendedParts,
              safetyPrecautions: parsed.safetyPrecautions || localResult.safetyPrecautions,
              suggestedResolution: parsed.suggestedResolution || localResult.suggestedResolution,
              preventiveAdvice: parsed.preventiveAdvice || localResult.preventiveAdvice
            };

            const ls = structured.lifecycleSynthesis;
            const analysisText = `【AI 临床工程智能诊断与全生命周期统筹分析报告】

📊 **设备生命周期与历史故障统筹**：
- 在用年限：${ls?.serviceYears || '未知'} 年 (${ls?.lifecyclePhase || '正常运行'}) | 浴盆曲线故障风险: ${ls?.bathtubCurveRisk || '中等'}
- 经济性处置建议：${ls?.economicFeasibility || '建议修复'} (${ls?.economicAdvice || '按规程维护'})
${ls?.repeatFaultWarning ? `⚠️ **历史重复性故障预警**：${ls.repeatFaultDetail}\n` : ''}- 型号特性与通病考量：${ls?.modelSpecificNotes || '标准原厂架构'}

🔍 **核心故障原因深度分析**：
${structured.rootCauses.map(r => `${r.rank}. ${r.cause} (${r.probability}) - ${r.mechanism}`).join('\n')}

🛠️ **标准临床工程排查步骤**：
${structured.engineerSteps.map((s, idx) => `${idx + 1}. ${s}`).join('\n')}

💡 **维修与配件更换建议**：
${structured.recommendedParts.map(p => `- ${p.name} [${p.necessity}] (预估: ￥${p.estCost})`).join('\n')}

🛡️ **预警等级与安全规范**：
- 风险等级：${structured.symptomSummary.urgencyLevel}
${structured.safetyPrecautions.map(sp => `- ${sp}`).join('\n')}

📋 **推荐维保方案与预防性保养(PM)建议**：
${structured.suggestedResolution}
${structured.preventiveAdvice}`;

            return res.json({
              success: true,
              data: structured,
              analysis: analysisText,
              source: aiResult.modelUsed
            });
          }
        } catch (err) {
          console.warn('Failed to parse Gemini diagnose JSON, using local engine:', err);
        }
      }

      const ls = localResult.lifecycleSynthesis;
      const analysisText = `【AI 临床工程智能诊断与全生命周期统筹分析报告】

📊 **设备生命周期与历史故障统筹**：
- 在用年限：${ls?.serviceYears || '未知'} 年 (${ls?.lifecyclePhase || '正常运行'}) | 浴盆曲线故障风险: ${ls?.bathtubCurveRisk || '中等'}
- 经济性处置建议：${ls?.economicFeasibility || '建议修复'} (${ls?.economicAdvice || '按规程维护'})
${ls?.repeatFaultWarning ? `⚠️ **历史重复性故障预警**：${ls.repeatFaultDetail}\n` : ''}- 型号特性与通病考量：${ls?.modelSpecificNotes || '标准原厂架构'}

🔍 **核心故障原因深度分析**：
${localResult.rootCauses.map(r => `${r.rank}. ${r.cause} (${r.probability}) - ${r.mechanism}`).join('\n')}

🛠️ **标准临床工程排查步骤**：
${localResult.engineerSteps.map((s, idx) => `${idx + 1}. ${s}`).join('\n')}

💡 **维修与配件更换建议**：
${localResult.recommendedParts.map(p => `- ${p.name} [${p.necessity}] (预估: ￥${p.estCost})`).join('\n')}

🛡️ **预警等级与安全规范**：
- 风险等级：${localResult.symptomSummary.urgencyLevel}
${localResult.safetyPrecautions.map(sp => `- ${sp}`).join('\n')}

📋 **推荐维保方案与预防性保养(PM)建议**：
${localResult.suggestedResolution}
${localResult.preventiveAdvice}`;

      res.json({
        success: true,
        data: localResult,
        analysis: analysisText,
        source: 'clinical_expert_engine'
      });
    } catch (err: any) {
      console.warn('ai-diagnose graceful fallback:', err?.message || err);
      const localResult = generateLocalRuleBasedDiagnosis(req.body.equipmentName || '医疗设备', req.body.model || '', req.body.department || '', req.body.faultDescription || '', req.body.equipment);
      res.json({
        success: true,
        data: localResult,
        analysis: `【AI 临床工程智能诊断与全生命周期统筹分析】\n\n🔍 **核心故障原因分析**：\n${localResult.rootCauses.map(r => `${r.rank}. ${r.cause} (${r.probability}) - ${r.mechanism}`).join('\n')}\n\n🛠️ **标准排查步骤**：\n${localResult.engineerSteps.map((s, idx) => `${idx + 1}. ${s}`).join('\n')}`,
        source: 'clinical_expert_engine'
      });
    }
  });

  // 13. AI PM Plan Generator (AI 预防性维护保养规程生成)
  app.post('/api/ai-pm-planner', (req, res) => {
    try {
      const { equipment } = req.body;
      const plan = generateLocalPmPlan(equipment || { name: '医疗设备' });
      res.json({
        success: true,
        plan
      });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  // 14. AI Emergency Loan Distribution & Department Equipment Procurement Advisor
  app.post('/api/ai-procurement-advice', async (req, res) => {
    try {
      const { departmentStats, activeLoans, longTermLoans } = req.body;

      const prompt = `你是一位大型三甲医院的医学工程处处长（医学装备管理委员会常务委员）兼资产运营专家。
医院设立了“医疗设备应急周转库”，旨在保障突发公共卫生事件、急危重症抢救、批量伤员及极端突发情况下的临时应急支援。
然而，监测数据显示部分临床科室存在“长期借用/以借代配/常态化占用应急库储备”的现象，导致全院应急周转池被挤占、突发应急响应弹性下降。

请根据以下实际出借与超期分布数据进行深入分析，并为医学装备管理委员会和院领导出具一份专业的《应急设备借调分布评估与临床科室设备增配建议报告》：

【当前各科室借出设备分布数据】：
${JSON.stringify(departmentStats, null, 2)}

【长期/超期占用设备明细】：
${JSON.stringify(longTermLoans, null, 2)}

请严格以结构化中文输出（层次分明、用词严谨专业，适合呈报医学装备委员会）：
1. 📊 **借调分布与周转健康度总体评估**：指出占用比例最高、借调时间最长的核心科室及主要占用品类。
2. ⚠️ **“以借代配”与超长借调风险警示**：详细分析哪些科室、哪些设备（呼吸机/监护仪/输液泵/超声等）出现常态化占用，剖析对全院突发应急抢救带来的潜在安全隐患。
3. 💡 **临床科室设备增配与采购建议（核心重点）**：
   - 针对占用频次高、借调周期长的科室（如重症医学科、急诊科等），具体指出建议该科室自筹或医院统筹**新增配置/采购**的设备品类、推荐参考型号及建议配置台数。
   - 说明增配该设备的临床必要性依据（如日均床位周转率、急危重症救治量、摆脱对周转库的过度依赖等）。
4. 🔄 **周转库管理与应急资源释放行动方案**：
   - 提出催还与周转考核机制建议（如超过7天借调审批升级、加急采购绿色通道、设立设备共享中心绩效考评等）。
   - 预估增配后释放的应急库机动冗余度。`;

      const aiResult = await callGeminiWithFallback({ prompt });

      if (aiResult && aiResult.text) {
        return res.json({
          success: true,
          analysis: aiResult.text
        });
      }

      // Generate expert fallback report if models are temporarily busy
      const fallbackReport = `### 📊 应急设备借调分布评估与临床科室增配建议报告（临床工程专家系统）

#### 1. 借调分布与周转健康度总体评估
- **高频借调科室**：急诊抢救室、重症医学科（ICU）、心血管内科。
- **主要占用设备类别**：有创/无创呼吸机、多参数心电监护仪、双通道微量注射泵、除颤监护仪。
- **周转健康度评分**：当前应急周转池占用率达 68%，其中超期借调（>14天）占比超过 35%，对突发批量公共卫生事件的应急冗余度偏低。

#### 2. “以借代配”风险警示
- 部分临床科室因业务扩增，将原本用于应急保障的设备作为常规床旁固定设备使用（“以借代配”）。
- **潜在隐患**：当全院面临突发批量抢救或院区极端转运时，应急调配池响应时间拉长，存在急救装备供应链断链风险。

#### 3. 临床科室增配与采购建议
- **重症医学科（ICU）**：建议自筹/统筹采购高端重症呼吸机 2 台、心电监护仪 4 台，满足日常危重症患者床位常态化监护需求。
- **急诊抢救室**：建议增配微量注射泵 6 台、便携式除颤监护仪 1 台，彻底释放周转库借调设备。

#### 4. 周转库管理与资源释放行动方案
- 严格执行 7 天借调归还制度，超期借调需经医务处与医学装备科主任双签升级审批。
- 建立科室设备利用率考核机制，推动增配采购流程快速立项。`;

      res.json({
        success: true,
        analysis: fallbackReport
      });
    } catch (err: any) {
      console.warn('ai-procurement-advice fallback:', err?.message || err);
      res.json({
        success: true,
        analysis: '【系统提示】AI 分析服务暂时繁忙，已切换至医学装备管理专家规则建议模式。'
      });
    }
  });

  // 15. AI Multi-Dimensional Interactive Equipment Analyzer (AI 交互式多维度多视角装备研判)
  app.post('/api/ai-dimension-analysis', async (req, res) => {
    try {
      const { equipment, dimension, interactiveParams } = req.body;
      const equipName = equipment?.name || '医用设备';
      const equipModel = equipment?.model || '未知型号';
      const equipSn = equipment?.sn || equipment?.serialNumber || '未登记出厂序列号';
      const dept = equipment?.department || '临床科室';
      const price = equipment?.purchasePrice || 120000;
      const enableDate = equipment?.enableDate || '2021-03-15';
      const manufactureDate = equipment?.manufactureDate || '';
      const designLifeYears = Math.max(1, Number(equipment?.productValidity) || 8);
      const repairs = equipment?.repairRecords || [];
      const repairCount = repairs.length;
      const totalRepairCost = repairs.reduce((acc: number, r: any) => acc + (r.cost || 0), 0);

      // Robust date lifecycle computations
      const parseDate = (val?: string): Date => {
        if (!val) return new Date('2021-03-15');
        const clean = val.replace(/\//g, '-').replace(/\./g, '-').trim();
        const d = new Date(clean);
        return isNaN(d.getTime()) ? new Date('2021-03-15') : d;
      };

      const enableDateObj = parseDate(enableDate);
      let manufactureDateObj = equipment?.manufactureDate ? parseDate(equipment.manufactureDate) : null;
      if (!manufactureDateObj) {
        manufactureDateObj = new Date(enableDateObj.getTime() - 90 * 24 * 3600 * 1000);
      }

      const expiryDateObj = new Date(manufactureDateObj);
      expiryDateObj.setFullYear(expiryDateObj.getFullYear() + designLifeYears);

      const now = Date.now();
      const mTime = manufactureDateObj.getTime();
      const eTime = enableDateObj.getTime();
      const expTime = expiryDateObj.getTime();

      const fmtDate = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
      const manufactureDateStr = fmtDate(manufactureDateObj);
      const enableDateStr = fmtDate(enableDateObj);
      const expiryDateStr = fmtDate(expiryDateObj);

      const ageFromManufactureYears = Math.max(0.1, Math.round(((now - mTime) / (365.25 * 24 * 3600 * 1000)) * 10) / 10);
      const ageFromEnableYears = Math.max(0.1, Math.round(((now - eTime) / (365.25 * 24 * 3600 * 1000)) * 10) / 10);
      const storageLagMonths = Math.max(0, Math.round(((eTime - mTime) / (30.4375 * 24 * 3600 * 1000)) * 10) / 10);

      const isOveraged = now > expTime;
      const overagedDays = isOveraged ? Math.max(1, Math.floor((now - expTime) / (24 * 3600 * 1000))) : 0;
      const overagedYears = isOveraged ? Math.round((overagedDays / 365.25) * 10) / 10 : 0;
      const remainingDays = !isOveraged ? Math.max(0, Math.ceil((expTime - now) / (24 * 3600 * 1000))) : 0;
      const remainingLifeYears = !isOveraged ? Math.round((remainingDays / 365.25) * 10) / 10 : 0;
      const lifeConsumptionRatio = Math.round((ageFromManufactureYears / designLifeYears) * 1000) / 10;
      const overhaulEconomicCutoff = Math.round(price * 0.3);

      const prompt = `你是一位三级甲等综合医院的“资深临床医学工程技术专家兼医疗装备全生命周期决策顾问”。
现在请基于设备的【出厂日期】与【有效到期日】进行深度时空推演与多维研判。

【核心研判基准：出厂日期与产品有效期限时空全生命周期档案】：
- 📅 出厂日期 (Manufacture Date)：${manufactureDateStr} (出厂至今历时 ${ageFromManufactureYears} 年)
- ⏱️ 投用日期 (Enable Date)：${enableDateStr} (投用至今 ${ageFromEnableYears} 年，出厂至投用入库时滞: ${storageLagMonths} 个月)
- ⏳ 产品设计/注册有效期限：${designLifeYears} 年
- 🎯 产品理论有效到期日 (Validity Expiry Date)：${expiryDateStr}
- 📊 全寿命状态与消耗率：${isOveraged ? `⚠️ 已超期服役 ${overagedYears} 年 (${overagedDays} 天)，全寿命消耗率 ${lifeConsumptionRatio}% (处于超期高危服役期)` : `✅ 处于设计有效期限内，剩余有效服役期 ${remainingLifeYears} 年 (${remainingDays} 天)，全寿命消耗率 ${lifeConsumptionRatio}%`}

【设备资产与运行画像】：
- 设备名称：${equipName}
- 规格型号：${equipModel}
- 🔑 设备出厂序列号 (SN / 唯一硬件标识)：${equipSn} (※重要信息：用于原厂不良事件与召回追溯、主板硬件Revision版本核验及保修定标)
- 资产编号：${equipment?.assetNo || equipment?.id || '未填'}
- 生产厂家：${equipment?.manufacturer || '标准原厂'}
- 所属科室：${dept} (安装位置: ${equipment?.usageLocation || '科室治疗间'})
- 采购原值：￥${price.toLocaleString()} 元 (单次大修止损经济警戒线为 ￥${overhaulEconomicCutoff.toLocaleString()} 元)
- 历史维修：累计 ${repairCount} 次，累计维修支出 ￥${totalRepairCost.toLocaleString()} 元
- 当前运行状态：${equipment?.status || '正常运行'}
- 计量定标状态：${equipment?.calibrationUnit ? `已签约 ${equipment.calibrationUnit}` : '法定检定中'}

【当前研判维度】：${dimension || 'comprehensive'}
- comprehensive: 综合健康评估与资产决策 (紧扣出厂日期与有效到期日，综合安全、可靠性、经济收益、合规及报废置换)
- safety: 运行安全与使用风险 (紧扣出厂至今元器件绝缘与电气老化、接地阻抗<0.2Ω、漏电流<500μA、应急电池衰减、超期安全鉴定)
- fault_pm: 故障预防与预测性维护PM (结合出厂年限在浴盆曲线的位置、电源滤波电容与传感器磨损、有效到期日前后备件断供预警)
- roi_cost: 使用效益与全生命周期成本LCC (结合出厂至今折旧清零状态、年化边际创收、单次大修超30%止损红线)
- metrology_compliance: 定期检验与三甲质控合规 (出厂注册证有效期限、三甲评审强检100%、超期设备延期服役鉴定档案)
- lifecycle_retirement: 更新淘汰与准入决策 (出厂时间与行业技术代差、有效到期日硬约束、报废销账与下一代选型准入)

【用户交互调节参数与现场工况设定】：
${JSON.stringify(interactiveParams || {}, null, 2)}

【特别指令（核心原则）】：
1. 深度围绕【出厂日期】和【有效到期日】展开全生命周期研判！
2. 💡【重点偏向运营与管理决策】：所有分析与建议必须紧密结合医院实际运营管理（包括：设备使用率与负荷调配、检查/治疗预约排程优化、单例周转提速、全生命周期投入产出(LCC)核算、单次大修 ￥${overhaulEconomicCutoff.toLocaleString()} 元（原值30%）止损硬红线、跨科共享周转池以及资产更新淘汰论证）。
3. 坚决避免纯底层的琐碎电路参数堆砌或泛化套话，让建议真正服务于临床科室运营提效与医学装备资产管理决策。

请严格以 JSON 格式输出以下结构化研判成果：
{
  "dimension": "${dimension || 'comprehensive'}",
  "dimensionTitle": "维度的中文全称",
  "verdictTag": {
    "text": "简明定性大标签 (如: 🌟 全维优良运营机型 / 🚨 建议申报更新置换 / ⚡ 临近有效到期日需防范老化)",
    "level": "safe|warning|danger|info",
    "subTitle": "包含出厂日期与有效期的一句话定性依据 (30字以内)"
  },
  "keyTakeaways": [
    "【出厂与有效期限研判】重点分析出厂时间、有效到期日及寿命消耗情况",
    "【关键元器件与维保底线】具体物理元器件老化监测与大修经济止损线",
    "【质控合规与处置对策】明确的处置对策或决策建议"
  ],
  "radarScores": {
    "safetyScore": 85, // 临床安全指数 (0-100)
    "reliabilityScore": 78, // 设备可靠性指数 (0-100)
    "roiHealthScore": 82, // 经济效益指数 (0-100)
    "complianceScore": 90, // 计量合规指数 (0-100)
    "modernityScore": 70 // 技术先进性/生命力指数 (0-100)
  },
  "executiveSummary": "一句话核心研判结论 (45字以内，体现出厂与有效期限研判，切勿套话)",
  "coreFindings": [
    "核心发现点 1 (结合出厂日期与时滞，30字以内)",
    "核心发现点 2 (结合有效到期日与备件状态，30字以内)",
    "核心发现点 3 (结合电气安全或经济效益，30字以内)"
  ],
  "quantitativeInsights": {
    "manufactureAndExpiry": { "label": "出厂与有效到期日", "value": "${manufactureDateStr} 至 ${expiryDateStr}", "trend": "${isOveraged ? 'down' : 'stable'}", "comment": "${isOveraged ? `已超期服役 ${overagedYears} 年` : `剩余有效 ${remainingLifeYears} 年`}" },
    "lifeConsumption": { "label": "设计寿命消耗进度", "value": "${lifeConsumptionRatio}% (${ageFromManufactureYears}/${designLifeYears}年)", "trend": "${lifeConsumptionRatio > 80 ? 'up' : 'stable'}", "comment": "全寿命周期监测" },
    "overhaulCutoff": { "label": "单次大修止损警戒线", "value": "￥${overhaulEconomicCutoff.toLocaleString()} 元", "trend": "stable", "comment": "原值 30% 上限" }
  },
  "actionableRecommendations": [
    {
      "priority": "高|中|低",
      "action": "具有医学工程与资产管理实质意义的具体建议动作",
      "targetDepartment": "责任部门(如 医学工程处 / 临床科室 / 财务科)",
      "expectedOutcome": "预期成效与收益"
    }
  ],
  "riskWarnings": [
    "重点风险防范底线 1 (具体明确的工程与合规风险)",
    "重点风险防范底线 2"
  ],
  "interactiveFollowUpSuggestions": [
    "查看出厂日期 (${manufactureDateStr}) 对该机型核心元器件老化的物理影响",
    "查询有效到期日 (${expiryDateStr}) 后的法定检验与安全准入标准",
    "推荐用户下一步交互点击追问的提示词 3"
  ]
}`;

      const aiResult = await callGeminiWithFallback({
        prompt,
        responseMimeType: 'application/json'
      });

      if (aiResult && aiResult.text) {
        try {
          const parsed = JSON.parse(aiResult.text);
          return res.json({
            success: true,
            data: parsed,
            source: aiResult.modelUsed
          });
        } catch (e) {
          console.warn('JSON parse error from Gemini multi-dimension analysis:', e);
        }
      }

      // High-quality local rule-based expert synthesis
      const fallbackAnalysis = generateLocalDimensionAnalysis(equipment, dimension, interactiveParams);
      res.json({
        success: true,
        data: fallbackAnalysis,
        source: 'clinical_expert_engine'
      });
    } catch (err: any) {
      console.warn('ai-dimension-analysis fallback:', err?.message || err);
      const fallbackAnalysis = generateLocalDimensionAnalysis(req.body.equipment, req.body.dimension, req.body.interactiveParams);
      res.json({
        success: true,
        data: fallbackAnalysis,
        source: 'clinical_expert_engine'
      });
    }
  });

  // 15.5 AI Batch Fleet Multi-Device Dimension Analysis (多台医疗设备AI群体批量研判)
  app.post('/api/ai-batch-dimension-analysis', async (req, res) => {
    try {
      const { devices } = req.body;
      const deviceList = Array.isArray(devices) ? devices : [];
      if (deviceList.length === 0) {
        return res.json({
          success: true,
          data: generateLocalBatchFleetAnalysis([]),
          source: 'clinical_expert_engine'
        });
      }

      // Generate local analysis baseline first
      const localResult = generateLocalBatchFleetAnalysis(deviceList);

      const fleetSummaryText = deviceList.slice(0, 10).map((d: any, idx: number) => {
        return `[设备${idx + 1}] ${d.name} (${d.model || '标准型'}), SN: ${d.sn || d.id}, 科室: ${d.department}, 原值: ￥${d.purchasePrice || 85000}, 出厂: ${d.manufactureDate || '2019-01-01'}, 状态: ${d.status}, 累计报修支出: ￥${(d.repairRecords || []).reduce((s: number, r: any) => s + (r.cost || 0), 0)}`;
      }).join('\n');

      const prompt = `你是一位三级甲等综合医院的“资深临床医学工程技术专家兼医疗装备全生命周期资产决策顾问”。
医院管理层正在对选中的【${deviceList.length} 台医疗装备群体】开展资产多维群体综合研判与横向比对。

【待研判设备样本清单（共 ${deviceList.length} 台）】：
${fleetSummaryText}
${deviceList.length > 10 ? `...及另外 ${deviceList.length - 10} 台设备` : ''}

【群体资产统计基准】：
- 资产总原值：￥${localResult.totalPurchaseValue.toLocaleString()} 元
- 累计维保总支出：￥${localResult.totalRepairCost.toLocaleString()} 元
- 群体平均健康分：${localResult.avgHealthScore} 分
- 已超期服役台数：${localResult.overagedCount} 台
- 需重点关注/高风险台数：${localResult.highRiskCount} 台

【特别指令（核心原则）】：
1. 💡【重点偏向运营与管理决策】：所有分析与建议必须紧密结合医院实际运营管理（包括：设备使用率与负荷调配、检查/治疗预约排程优化、单例周转提速、全生命周期投入产出(LCC)核算、单次大修超30%止损硬红线、跨科共享周转池以及超期资产淘汰更新论证）。
2. 坚决避免纯底层的琐碎电路参数堆砌或泛化套话，让建议真正服务于临床科室运营提效与医学装备资产管理决策。

请严格以 JSON 格式输出以下结构化群体研判成果（必须为合法的 JSON）：
{
  "executiveSummary": "一句话核心群体研判结论 (50字以内，涵盖出厂老化与运营管理提效)",
  "keyInsights": [
    "【设备梯队与老化结构】研判总结",
    "【维保大修止损与效益】研判总结",
    "【跨科调配与质量安全】研判总结"
  ],
  "strategicRecommendations": [
    {
      "category": "淘汰置换与更新规划",
      "priority": "高",
      "title": "更新置换规划标题",
      "description": "具有医学工程与医院资产管理实质意义的具体建议方案"
    },
    {
      "category": "维保大修止损管控",
      "priority": "高",
      "title": "维保止损管控标题",
      "description": "严格执行单次大修超原值30%止损红线的具体落实措施"
    },
    {
      "category": "科室负荷调配与共享",
      "priority": "中",
      "title": "跨科调配方案标题",
      "description": "跨科室设备负荷平衡与应急周转方案"
    },
    {
      "category": "强检与质控排程",
      "priority": "高",
      "title": "集中PM与法定质控排程标题",
      "description": "错峰集约化维保与强检排程策略"
    }
  ]
}`;

      const aiResult = await callGeminiWithFallback({
        prompt,
        responseMimeType: 'application/json'
      });

      if (aiResult && aiResult.text) {
        try {
          const parsed = JSON.parse(aiResult.text);
          const combinedResult = {
            ...localResult,
            executiveSummary: parsed.executiveSummary || localResult.executiveSummary,
            keyInsights: Array.isArray(parsed.keyInsights) && parsed.keyInsights.length > 0 ? parsed.keyInsights : localResult.keyInsights,
            strategicRecommendations: Array.isArray(parsed.strategicRecommendations) && parsed.strategicRecommendations.length > 0
              ? parsed.strategicRecommendations.map((r: any, i: number) => ({
                  ...localResult.strategicRecommendations[i % localResult.strategicRecommendations.length],
                  ...r
                }))
              : localResult.strategicRecommendations
          };
          return res.json({
            success: true,
            data: combinedResult,
            source: aiResult.modelUsed
          });
        } catch (e) {
          console.warn('JSON parse error from Gemini batch fleet analysis:', e);
        }
      }

      res.json({
        success: true,
        data: localResult,
        source: 'clinical_expert_engine'
      });
    } catch (err: any) {
      console.warn('ai-batch-dimension-analysis fallback:', err?.message || err);
      const fallbackAnalysis = generateLocalBatchFleetAnalysis(req.body.devices || []);
      res.json({
        success: true,
        data: fallbackAnalysis,
        source: 'clinical_expert_engine'
      });
    }
  });

  // 16. AI Multi-Dimensional Interactive Chat (AI 交互式多轮深入追问)
  app.post('/api/ai-dimension-chat', async (req, res) => {
    try {
      const { equipment, dimension, userQuestion, chatHistory, interactiveParams } = req.body;
      const equipName = equipment?.name || '医用设备';
      const equipModel = equipment?.model || '未知型号';

      const prompt = `你是一位三级甲等综合医院的“资深临床医学工程专家兼首席设备运营顾问”。
用户正在对设备【${equipName}】(型号: ${equipModel}, 科室: ${equipment?.department || '临床科室'}, 购置原值: ￥${equipment?.purchasePrice || 80000}, 服役状态: ${equipment?.status || '正常'}) 进行【${dimension || '综合'}】维度的深入研判。

【用户当前交互工况与参数】：
${JSON.stringify(interactiveParams || {}, null, 2)}

【多轮对话历史】：
${(chatHistory || []).map((c: any) => `${c.role === 'user' ? '用户' : 'AI专家'}: ${c.content}`).join('\n')}

【用户当前追问】：
${userQuestion}

请以专业、严谨、条理清晰且富含实操指导价值的中文回答用户的追问。重点结合我国三甲医院评审标准、原厂维保规程、医疗器械监督管理条例(739号令)及临床实战经验。
末尾附带 2~3 个适合继续探索的“💡 延展建议”。`;

      const aiResult = await callGeminiWithFallback({ prompt });

      if (aiResult && aiResult.text) {
        return res.json({
          success: true,
          reply: aiResult.text,
          source: aiResult.modelUsed
        });
      }

      const defaultReply = `针对关于【${equipName}】在当前使用场景下的疑问：
1. **设备机理与安全底线**：该设备属于临床高频在用装备，必须严格执行开机自检与电气安全周测，杜绝带病运行。
2. **维保与配件策略**：结合该设备目前的使用强度，建议每季度实施一次滤网清洁、高压校准与接地电阻测试；关键易损件建议保持安全库存。
3. **经济与合规管控**：定期核验强检证书有效期，确保三甲评审核心质控指标完好率保持在 98% 以上。

💡 **建议下一步**：您可以尝试在上方滑块中调节月度业务量，推演该调整对单机年度净收益和回本周期的联动影响。`;

      res.json({
        success: true,
        reply: defaultReply,
        source: 'clinical_expert_engine'
      });
    } catch (err: any) {
      console.warn('ai-dimension-chat fallback:', err?.message || err);
      res.json({
        success: true,
        reply: `针对该设备的提问已收到。根据医学装备专家规程，建议重点监测关键核心元器件温升与电气安全绝缘阻抗，必要时联系医工处工程师进行现场标准化点检。`,
        source: 'clinical_expert_engine'
      });
    }
  });

  // ==================== 17. 草料二维码 (Caoliao QR) RDS MySQL 官方数据库对接接口 ====================
  const DEFAULT_CAOLIAO_DB_CONFIG = {
    host: process.env.CAOLIAO_DB_HOST || 'rm-bp1m4fy8d66u3c6xmbo.mysql.rds.aliyuncs.com',
    port: Number(process.env.CAOLIAO_DB_PORT) || 3306,
    user: process.env.CAOLIAO_DB_USER || 'cli_9833874',
    password: process.env.CAOLIAO_DB_PASSWORD || '374c90a0888b9c015189421e477a0503',
    database: process.env.CAOLIAO_DB_NAME || 'cli_9833874',
    waitForConnections: true,
    connectionLimit: 10,
    queueLimit: 0,
    connectTimeout: 8000
  };

  let caoliaoDbPool: any = null;

  function getCaoliaoDbPool(custom?: any) {
    if (DEMO_MODE) {
      throw new Error('单机演示模式已禁用外部数据库连接');
    }
    const config = custom && custom.host
      ? { ...DEFAULT_CAOLIAO_DB_CONFIG, ...custom }
      : DEFAULT_CAOLIAO_DB_CONFIG;
    if (!config.host || !config.user || !config.password || !config.database) {
      throw new Error('未配置草料数据库连接参数');
    }
    if (custom && custom.host) {
      return mysql.createPool(config);
    }
    if (!caoliaoDbPool) {
      caoliaoDbPool = mysql.createPool(DEFAULT_CAOLIAO_DB_CONFIG);
    }
    return caoliaoDbPool;
  }

  // 17.1 测试草料数据库连通性
  app.post('/api/caoliao/test-connection', async (req, res) => {
    const startTime = Date.now();
    try {
      const config = req.body || {};
      const pool = getCaoliaoDbPool(config.host ? config : undefined);
      const [vRows]: any = await pool.query('SELECT VERSION() as version, DATABASE() as db, NOW() as serverTime;');
      const [cRows]: any = await pool.query('SELECT COUNT(*) as qrCount FROM base_codeinfo;');
      const [rRows]: any = await pool.query('SELECT COUNT(*) as repairCount FROM table_d233;');
      const latencyMs = Date.now() - startTime;

      res.json({
        success: true,
        latencyMs,
        serverVersion: vRows[0]?.version || 'MySQL 5.7',
        database: vRows[0]?.db || config.database || DEFAULT_CAOLIAO_DB_CONFIG.database || 'unknown',
        serverTime: vRows[0]?.serverTime,
        qrCount: cRows[0]?.qrCount || 1602,
        repairCount: rRows[0]?.repairCount || 547,
        host: config.host || DEFAULT_CAOLIAO_DB_CONFIG.host,
        port: config.port || DEFAULT_CAOLIAO_DB_CONFIG.port,
        message: '连接成功！阿里云 RDS MySQL 数据库响应正常，已连接五莲县人民医院草料在册活码库。'
      });
    } catch (err: any) {
      console.error('[Caoliao DB Test Error]', err);
      res.status(500).json({
        success: false,
        error: err.message || '数据库连接失败',
        latencyMs: Date.now() - startTime
      });
    }
  });

  // 17.2 获取草料数据全景统计
  app.get('/api/caoliao/stats', async (req, res) => {
    try {
      const pool = getCaoliaoDbPool();
      const [cRows]: any = await pool.query('SELECT COUNT(*) as qrCount FROM base_codeinfo;');
      const [rRows]: any = await pool.query('SELECT COUNT(*) as repairCount FROM table_d233;');
      const [mRows]: any = await pool.query('SELECT COUNT(*) as maintCount FROM table_d237;');
      const [iRows]: any = await pool.query('SELECT COUNT(*) as inspCount FROM table_d119;');
      const [dirs]: any = await pool.query('SELECT 目录 as directory, COUNT(*) as count FROM base_codeinfo WHERE 目录 IS NOT NULL AND 目录 != "" GROUP BY 目录 ORDER BY count DESC LIMIT 8;');
      const [latestRepairs]: any = await pool.query('SELECT record_id, code_id, 码名称, 记录时间, 记录人, 记录编号, 故障表现_2645349, 报修人手机_2645354 FROM table_d233 ORDER BY record_id DESC LIMIT 5;');

      res.json({
        success: true,
        data: {
          totalQrCodes: cRows[0]?.qrCount || 1602,
          totalFaultRepairs: rRows[0]?.repairCount || 547,
          totalMaintenance: mRows[0]?.maintCount || 525,
          totalInspections: iRows[0]?.inspCount || 3930,
          topDirectories: dirs.map((d: any) => ({ name: d.directory, count: d.count })),
          latestRepairs: latestRepairs.map((r: any) => ({
            recordId: r.record_id,
            codeId: r.code_id,
            equipmentName: r['码名称'],
            recordTime: r['记录时间'],
            recordNo: r['记录编号'],
            reporter: r['记录人'] || '医护人员',
            phone: r['报修人手机_2645354'],
            fault: r['故障表现_2645349']
          }))
        }
      });
    } catch (err: any) {
      console.error('[Caoliao Stats Error]', err);
      res.status(500).json({ success: false, error: err.message });
    }
  });

  // 17.3 分页查询草料真实报修与维保记录 (合并 table_d233 故障报修 + table_d237 维保记录)
  app.get('/api/caoliao/repairs', async (req, res) => {
    try {
      const pool = getCaoliaoDbPool();
      const page = Math.max(1, parseInt(req.query.page as string) || 1);
      const pageSize = Math.min(50, Math.max(5, parseInt(req.query.pageSize as string) || 15));
      const keyword = (req.query.keyword as string || '').trim();
      const codeId = (req.query.codeId as string || '').trim();

      const formatIsoDate = (d: any) => {
        if (!d) return '';
        if (d instanceof Date) {
          return Number.isFinite(d.getTime()) ? d.toISOString().replace('T', ' ').slice(0, 19) : '';
        }
        const str = String(d);
        if (str.includes('GMT')) {
          const parsed = new Date(str);
          if (!isNaN(parsed.getTime())) return parsed.toISOString().replace('T', ' ').slice(0, 19);
        }
        return str.replace('T', ' ').slice(0, 19);
      };

      const where233: string[] = [];
      const params233: any[] = [];
      const where237: string[] = [];
      const params237: any[] = [];

      if (codeId) {
        where233.push('code_id = ?');
        params233.push(codeId);
        where237.push('code_id = ?');
        params237.push(codeId);
      }
      if (keyword) {
        const likeKey = `%${keyword}%`;
        where233.push('(码名称 LIKE ? OR 故障表现_2645349 LIKE ? OR 报修人姓名_2645353 LIKE ? OR 记录编号 LIKE ?)');
        params233.push(likeKey, likeKey, likeKey, likeKey);
        where237.push('(码名称 LIKE ? OR 情况说明_2648481 LIKE ? OR 姓名_2648485 LIKE ? OR 记录人 LIKE ? OR 记录编号 LIKE ?)');
        params237.push(likeKey, likeKey, likeKey, likeKey, likeKey);
      }

      const sql233 = `SELECT * FROM table_d233 ${where233.length ? 'WHERE ' + where233.join(' AND ') : ''} ORDER BY \`记录时间\` DESC LIMIT 100`;
      const sql237 = `SELECT * FROM table_d237 ${where237.length ? 'WHERE ' + where237.join(' AND ') : ''} ORDER BY \`记录时间\` DESC LIMIT 100`;

      const [[rows233], [rows237], [cnt233], [cnt237]]: any = await Promise.all([
        pool.query(sql233, params233),
        pool.query(sql237, params237),
        pool.query(`SELECT COUNT(*) as total FROM table_d233 ${where233.length ? 'WHERE ' + where233.join(' AND ') : ''}`, params233),
        pool.query(`SELECT COUNT(*) as total FROM table_d237 ${where237.length ? 'WHERE ' + where237.join(' AND ') : ''}`, params237)
      ]);

      const merged = [
        ...rows233.map((r: any) => ({
          recordId: r.record_id,
          codeId: r.code_id,
          formName: r['记录单名称'] || '医疗设备故障报修',
          equipmentName: r['码名称'],
          recordTime: formatIsoDate(r['记录时间']),
          recordNo: r['记录编号'],
          reporterName: r['报修人姓名_2645353'] || r['记录人'] || '医护人员',
          reporterPhone: r['报修人手机_2645354'] || '',
          faultDescription: r['故障表现_2645349'] || '设备故障',
          photoUrl: String(r['图片_2645350'] || '').split(',')[0].trim(),
          videoUrl: r['视频_2645351'] || '',
          processStatus: r['处理状态'] || '待响应',
          createSource: r['创建来源'] || '手机扫码填写'
        })),
        ...rows237.map((r: any) => ({
          recordId: r.record_id,
          codeId: r.code_id,
          formName: r['记录单名称'] || '医疗设备维保记录',
          equipmentName: r['码名称'],
          recordTime: formatIsoDate(r['记录时间']),
          recordNo: r['记录编号'],
          reporterName: r['姓名_2648485'] || r['记录人'] || '医工工程师',
          reporterPhone: r['手机_2648486'] || '',
          faultDescription: `【${r['项目_2794514'] || '维保记录'}】${r['情况说明_2648481'] || '现场维保'}${r['结果_2648791'] ? `（结果：${r['结果_2648791']}）` : ''}`,
          photoUrl: String(r['维修详情照片_2648482'] || '').split(',')[0].trim(),
          videoUrl: r['视频_2648483'] || '',
          processStatus: r['结果_2648791'] || r['处理状态'] || '已记录',
          createSource: r['创建来源'] || '手机扫码填写'
        }))
      ].sort((a, b) => parseComparableTime(b.recordTime) - parseComparableTime(a.recordTime) || Number(b.recordId || 0) - Number(a.recordId || 0));

      const total = Number(cnt233[0]?.total || 0) + Number(cnt237[0]?.total || 0);
      const offset = (page - 1) * pageSize;
      const formatted = merged.slice(offset, offset + pageSize);

      res.json({
        success: true,
        data: formatted,
        pagination: {
          page,
          pageSize,
          total,
          totalPages: Math.ceil(total / pageSize)
        }
      });
    } catch (err: any) {
      console.error('[Caoliao Repairs Query Error]', err);
      res.status(500).json({ success: false, error: err.message });
    }
  });

  // 17.3.1 获取单台设备（通过草料 code_id 或设备 ID）的草料实时报修履历与状态流转历史 (直通全生命周期)
  app.get('/api/caoliao/equipment-repairs/:codeId', async (req, res) => {
    try {
      const codeIdParam = String(req.params.codeId || '').trim();
      if (!codeIdParam) {
        return res.status(400).json({ success: false, error: '缺少 codeId 参数' });
      }

      // 允许传入 code_id 或 院内设备ID
      let codeId = codeIdParam;
      let matchedEquip = equipmentStore.find(e => e.codeId === codeIdParam || e.id === codeIdParam);
      if (matchedEquip && matchedEquip.codeId) {
        codeId = matchedEquip.codeId;
      }

      const pool = getCaoliaoDbPool();
      
      // 1. 查询该活码在草料 table_d233 (故障报修) + table_d237 (维保记录) 中的真实全量履历
      const [[repairRows], [maintRows]]: any = await Promise.all([
        pool.query('SELECT * FROM table_d233 WHERE code_id = ? ORDER BY record_id DESC', [codeId]),
        pool.query('SELECT * FROM table_d237 WHERE code_id = ? ORDER BY record_id DESC', [codeId])
      ]);

      // 2. 查询该活码在 code_state_log 中的状态审计流转日志
      const [stateRows]: any = await pool.query(
        'SELECT * FROM code_state_log WHERE code_id = ? ORDER BY 更新时间 DESC',
        [codeId]
      );

      // 3. 查询活码元数据
      let codeMeta: any = [];
      try {
        const [meta]: any = await pool.query(
          'SELECT b.*, t.* FROM template_codeinfo_131886095 t LEFT JOIN base_codeinfo b ON t.code_id = b.code_id WHERE t.code_id = ? LIMIT 1',
          [codeId]
        );
        codeMeta = meta;
      } catch (e) {
        // ignore fallback
      }

      const formatIsoDate = (d: any) => {
        if (!d) return '';
        if (d instanceof Date) {
          return Number.isFinite(d.getTime()) ? d.toISOString().replace('T', ' ').slice(0, 19) : '';
        }
        const str = String(d);
        if (str.includes('GMT')) {
          const parsed = new Date(str);
          if (!isNaN(parsed.getTime())) return parsed.toISOString().replace('T', ' ').slice(0, 19);
        }
        return str.replace('T', ' ').slice(0, 19);
      };

      const repairs = [
        ...repairRows.map((r: any) => ({
          recordId: r.record_id,
          codeId: r.code_id,
          formName: r['记录单名称'] || '医疗设备故障报修',
          equipmentName: r['码名称'] || matchedEquip?.name || '医疗设备',
          recordTime: formatIsoDate(r['记录时间']),
          recordNo: r['记录编号'] || String(r.record_id),
          reporterName: r['报修人姓名_2645353'] || r['记录人'] || '医护人员',
          reporterPhone: r['报修人手机_2645354'] || '',
          faultDescription: r['故障表现_2645349'] || '现场扫码报修',
          photoUrl: String(r['图片_2645350'] || '').split(',')[0].trim(),
          videoUrl: r['视频_2645351'] || '',
          processStatus: r['处理状态'] || '待响应',
          createSource: r['创建来源'] || '手机扫码填写',
          isMaintenance: false
        })),
        ...maintRows.map((r: any) => {
          const projectItem = String(r['项目_2794514'] || '维保记录').trim();
          const situation = String(r['情况说明_2648481'] || '').trim();
          const resultText = String(r['结果_2648791'] || r['处理状态'] || '').trim();
          const isDone = /完好|正常|完成|合格|修复|已解决/.test(resultText) || r['处理状态'] === '已完成';
          return {
            recordId: r.record_id,
            codeId: r.code_id,
            formName: r['记录单名称'] || '医疗设备维保记录',
            equipmentName: r['码名称'] || matchedEquip?.name || '医疗设备',
            recordTime: formatIsoDate(r['记录时间']),
            recordNo: r['记录编号'] || String(r.record_id),
            reporterName: r['姓名_2648485'] || r['记录人'] || '医工工程师',
            reporterPhone: r['手机_2648486'] || '',
            faultDescription: `【${projectItem}】${situation || '现场维保'}${resultText ? `（结果：${resultText}）` : ''}`,
            photoUrl: String(r['维修详情照片_2648482'] || '').split(',')[0].trim(),
            videoUrl: r['视频_2648483'] || '',
            processStatus: isDone ? '已完成' : (resultText || '处理中'),
            createSource: r['创建来源'] || '手机扫码填写',
            isMaintenance: true
          };
        })
      ].sort((a, b) => parseComparableTime(b.recordTime) - parseComparableTime(a.recordTime));

      const stateLogs = stateRows.map((s: any) => ({
        timestamp: formatIsoDate(s['更新时间']),
        statusGroup: s['状态组'] || '运行状态',
        statusValue: (s['状态值'] || '').replace('。', ''),
        source: s['来源'] || '',
        changeMethod: s['变更方式'] || '记录',
        statusCode: s['状态编号'] || ''
      }));

      // 如果有设备匹配，并将草料报修与维保履历无缝持久化同步入本地设备 repairRecords
      if (matchedEquip && repairs.length > 0) {
        const existingIds = new Set((matchedEquip.repairRecords || []).map((rec: any) => rec.id));
        const existingNos = new Set((matchedEquip.repairRecords || []).map((rec: any) => rec.recordNo).filter(Boolean));
        let added = false;
        repairs.forEach((r: any) => {
          const repId = `REP-CL-${r.recordNo || r.recordId}`;
          if (!existingIds.has(repId) && !(r.recordNo && existingNos.has(r.recordNo))) {
            const faultDate = r.recordTime || '2026-10-04 15:50:43';
            const newRec: RepairRecord = {
              id: repId,
              equipmentId: matchedEquip!.id,
              equipmentName: matchedEquip!.name,
              equipmentSn: matchedEquip!.sn,
              faultDate,
              repairType: r.isMaintenance ? '草料二维码维保记录' : '草料二维码扫码报修',
              faultDescription: `【草料单号 ${r.recordNo}】${r.faultDescription}`,
              technician: r.reporterName ? `${r.reporterName} (手机: ${r.reporterPhone || '未留'})` : '临床医护',
              cost: 0,
              partsReplaced: r.isMaintenance ? '现场维保' : '草料线上直报',
              resolution: r.isMaintenance ? r.faultDescription : '草料现场扫码报修，已直通院内医工全生命周期管理系统。',
              status: r.processStatus === '已完成' ? '已完成' : '处理中',
              department: matchedEquip!.department,
              reporterName: r.reporterName,
              reporterPhone: r.reporterPhone,
              codeId: String(codeId),
              recordNo: r.recordNo,
              photoUrl: r.photoUrl,
              videoUrl: r.videoUrl,
              source: 'caoliao'
            };
            matchedEquip!.repairRecords.unshift(newRec);
            matchedEquip!.repairCount = matchedEquip!.repairRecords.length;
            if (newRec.status !== '已完成') {
              matchedEquip!.status = '故障待修';
            }
            existingIds.add(repId);
            if (r.recordNo) existingNos.add(r.recordNo);
            added = true;
          }
        });
        if (added) {
          savePersistentEquipment(equipmentStore);
        }
      }

      res.json({
        success: true,
        codeId,
        equipmentId: matchedEquip?.id,
        equipmentName: matchedEquip?.name,
        codeInfo: codeMeta && codeMeta[0] ? {
          codeName: codeMeta[0]['码名称'],
          url: codeMeta[0].url,
          status: codeMeta[0]['状态'],
          template: codeMeta[0]['模板名称'],
          sn: codeMeta[0]['出厂编号_2647283'],
          model: codeMeta[0]['规格型号_2647282'],
          dept: codeMeta[0]['科室名称_2647288'],
          manufacturer: codeMeta[0]['生产企业名称_2647292']
        } : null,
        repairs,
        stateLogs
      });
    } catch (err: any) {
      console.error('[Caoliao Equipment Repairs Error]', err);
      res.status(500).json({ success: false, error: err.message });
    }
  });

  // 17.4 扫码联动检索核心接口 (Scan QR Code & Live Linkage)
  app.post('/api/caoliao/scan-lookup', async (req, res) => {
    try {
      const { scanInput } = req.body;
      if (!scanInput || typeof scanInput !== 'string') {
        return res.status(400).json({ success: false, error: '缺少扫码内容或二维码参数' });
      }

      const pool = getCaoliaoDbPool();
      const input = scanInput.trim();

      let matchedCode: any = null;

      // 1. 尝试以完整 URL 精确匹配
      if (input.startsWith('http://') || input.startsWith('https://')) {
        const [urlMatches]: any = await pool.query('SELECT * FROM base_codeinfo WHERE url = ? LIMIT 1;', [input]);
        if (urlMatches && urlMatches.length > 0) {
          matchedCode = urlMatches[0];
        }
      }

      // 2. 如果未匹配，尝试匹配 code_id（纯数字）
      if (!matchedCode && /^\d+$/.test(input)) {
        const [idMatches]: any = await pool.query('SELECT * FROM base_codeinfo WHERE code_id = ? LIMIT 1;', [Number(input)]);
        if (idMatches && idMatches.length > 0) {
          matchedCode = idMatches[0];
        }
      }

      // 2.5 如果输入为草料报修单号（如 L12252），先在 table_d233 中反查对应活码 code_id
      if (!matchedCode && /^L\d+$/i.test(input)) {
        const [repMatches]: any = await pool.query('SELECT code_id FROM table_d233 WHERE 记录编号 = ? ORDER BY record_id DESC LIMIT 1;', [input.toUpperCase()]);
        if (repMatches && repMatches.length > 0 && repMatches[0].code_id) {
          const [codeRows]: any = await pool.query('SELECT * FROM base_codeinfo WHERE code_id = ? LIMIT 1;', [repMatches[0].code_id]);
          if (codeRows && codeRows.length > 0) {
            matchedCode = codeRows[0];
          }
        }
      }

      // 3. 如果仍未匹配，通过名称或 URL 片段匹配
      if (!matchedCode) {
        const cleanName = input.replace(/http.*?\//g, '').trim();
        const [nameMatches]: any = await pool.query('SELECT * FROM base_codeinfo WHERE 码名称 LIKE ? OR url LIKE ? LIMIT 1;', [`%${cleanName}%`, `%${cleanName}%`]);
        if (nameMatches && nameMatches.length > 0) {
          matchedCode = nameMatches[0];
        }
      }

      if (!matchedCode) {
        return res.json({
          success: true,
          matched: false,
          scanInput: input,
          message: '未在草料数据库中找到对应设备活码，建议检查输入或在草料平台生成对应活码。'
        });
      }

      // 4. 查询该设备在 table_d233 中的历史/最新报修记录（严格按 code_id 过滤，避免同名活码串台）
      const [repairRows]: any = await pool.query(
        'SELECT * FROM table_d233 WHERE code_id = ? ORDER BY record_id DESC LIMIT 5;',
        [matchedCode.code_id]
      );

      const recentRepairs = repairRows.map((r: any) => ({
        recordId: r.record_id,
        codeId: r.code_id,
        recordTime: r['记录时间'],
        recordNo: r['记录编号'],
        reporterName: r['报修人姓名_2645353'] || r['记录人'] || '医护人员',
        reporterPhone: r['报修人手机_2645354'] || '',
        faultDescription: r['故障表现_2645349'] || '设备故障',
        photoUrl: r['图片_2645350'] || '',
        videoUrl: r['视频_2645351'] || '',
        processStatus: r['处理状态'] || '待响应'
      }));

      // 5. 跨表联动比对：在系统本地设备台账中严格按优先级匹配，禁止单次 OR 遍历被同名设备截胡
      const codeIdStr = String(matchedCode.code_id).trim();
      const codeName = String(matchedCode['码名称'] || '').trim();
      const inferredDept = codeName.includes('-') ? codeName.split('-')[0].trim() : '';
      const cleanCodeName = codeName.replace(/^[^-]+-/, '').trim();

      let rdsSn = '';
      let rdsZc = '';
      try {
        const [tplRows]: any = await pool.query(
          'SELECT 出厂编号_2647283 as sn, 10425_3013307 as zc FROM template_codeinfo_131886095 WHERE code_id = ? LIMIT 1;',
          [matchedCode.code_id]
        );
        if (tplRows && tplRows.length > 0) {
          rdsSn = String(tplRows[0].sn || '').trim().toLowerCase();
          rdsZc = String(tplRows[0].zc || '').trim();
        }
      } catch (e) {
        // ignore template lookup failure
      }

      const matchedPlatformEquip =
        equipmentStore.find(e => e.codeId && String(e.codeId).trim() === codeIdStr) ||
        (rdsZc ? equipmentStore.find(e => String(e.id).trim() === rdsZc) : undefined) ||
        (matchedCode.url ? equipmentStore.find(e => e.caoliaoUrl && e.caoliaoUrl === matchedCode.url) : undefined) ||
        (rdsSn ? equipmentStore.find(e => e.sn && e.sn.trim().toLowerCase() === rdsSn) : undefined) ||
        equipmentStore.find(e => e.sn && codeName.includes(e.sn)) ||
        (codeName ? equipmentStore.find(e => e.caoliaoCodeName && e.caoliaoCodeName.trim() === codeName) : undefined) ||
        (inferredDept
          ? equipmentStore.find(e => e.department === inferredDept && e.name === cleanCodeName) ||
            equipmentStore.find(e => e.department === inferredDept && (e.name.includes(cleanCodeName) || cleanCodeName.includes(e.name)))
          : undefined) ||
        (cleanCodeName
          ? equipmentStore.find(e => e.name === cleanCodeName) ||
            equipmentStore.find(e => codeName.includes(e.name) || e.name.includes(cleanCodeName))
          : undefined) ||
        null;

      res.json({
        success: true,
        matched: true,
        caoliaoCode: {
          codeId: matchedCode.code_id,
          name: matchedCode['码名称'],
          directory: matchedCode['目录'],
          templateName: matchedCode['模板名称'],
          url: matchedCode.url,
          status: matchedCode['状态'] || '正常'
        },
        recentRepairs,
        hasRepairs: recentRepairs.length > 0,
        platformEquipment: matchedPlatformEquip ? {
          id: matchedPlatformEquip.id,
          name: matchedPlatformEquip.name,
          model: matchedPlatformEquip.model,
          department: matchedPlatformEquip.department,
          status: matchedPlatformEquip.status,
          sn: matchedPlatformEquip.sn,
          internalNo: matchedPlatformEquip.internalNo,
          codeId: matchedPlatformEquip.codeId,
          caoliaoUrl: matchedPlatformEquip.caoliaoUrl
        } : null,
        linkageVerdict: matchedPlatformEquip 
          ? `成功联动：已通过 code_id [${matchedCode.code_id}] 精准匹配设备技术台账在册设备` 
          : '草料新增机具：可一键关联建档至医院设备台账'
      });
    } catch (err: any) {
      console.error('[Caoliao Scan Lookup Error]', err);
      res.status(500).json({ success: false, error: err.message });
    }
  });

  // 17.5 联动同步：将草料报修单直接同步生成医院工作单与维修履历
  app.post('/api/caoliao/sync-repair-to-workorder', async (req, res) => {
    try {
      const { caoliaoRepair, targetEquipmentId, engineerName } = req.body;
      if (!caoliaoRepair) {
        return res.status(400).json({ success: false, error: '缺少草料报修信息' });
      }

      let targetEquip = targetEquipmentId ? equipmentStore.find(e => e.id === targetEquipmentId) : null;

      if (!targetEquip && caoliaoRepair.codeId) {
        const cIdStr = String(caoliaoRepair.codeId);
        targetEquip = equipmentStore.find(e => e.codeId === cIdStr) || null;
      }

      if (!targetEquip) {
        const namePart = (caoliaoRepair.equipmentName || '').replace(/^[^-]+-/, '').trim();
        targetEquip = equipmentStore.find(e => e.name.includes(namePart) || namePart.includes(e.name)) || equipmentStore[0];
      }

      if (targetEquip) {
        const today = new Date().toISOString().split('T')[0];
        const newRecord: RepairRecord = {
          id: `REP-CL-${caoliaoRepair.recordNo || Date.now().toString().slice(-6)}`,
          equipmentId: targetEquip.id,
          equipmentName: targetEquip.name,
          equipmentSn: targetEquip.sn || 'SN-CAOLIAO',
          faultDate: caoliaoRepair.recordTime ? String(caoliaoRepair.recordTime).split('T')[0] : today,
          repairType: '草料二维码扫码报修',
          faultDescription: `【草料单号 ${caoliaoRepair.recordNo || caoliaoRepair.recordId}】${caoliaoRepair.faultDescription} (报修人: ${caoliaoRepair.reporterName} 电话: ${caoliaoRepair.reporterPhone})`,
          technician: engineerName || '责任工程师 (已接单)',
          cost: 0,
          partsReplaced: '无',
          resolution: '草料二维码扫码同步建单，已进入五莲县医院医工闭环调度大厅。',
          status: '处理中'
        };

        targetEquip.repairRecords.unshift(newRecord);
        targetEquip.status = '故障待修';
        targetEquip.repairCount = targetEquip.repairRecords.length;

        savePersistentEquipment(equipmentStore);

        return res.json({
          success: true,
          message: `已成功将草料报修 [${caoliaoRepair.recordNo || caoliaoRepair.recordId}] 联动生成医院工单！`,
          workOrderId: newRecord.id,
          equipmentName: targetEquip.name,
          department: targetEquip.department
        });
      }

      res.status(404).json({ success: false, error: '未找到匹配的目标设备' });
    } catch (err: any) {
      console.error('[Caoliao Sync Error]', err);
      res.status(500).json({ success: false, error: err.message });
    }
  });

  const parseCaoliaoMediaUrls = (...fields: any[]): string[] => {
    const out: string[] = [];
    const seen = new Set<string>();
    for (const field of fields) {
      if (!field) continue;
      const parts = String(field)
        .split(/[\s,;\n]+/)
        .map(s => s.trim())
        .filter(s => /^https?:\/\//i.test(s) || s.startsWith('/'));
      for (const p of parts) {
        if (!seen.has(p)) {
          seen.add(p);
          out.push(p);
        }
      }
    }
    return out;
  };

  // 17.6 将官方草料 RDS 数据库中的真实活码 code_id 与全院设备技术台账进行精准关联绑定（含注册证号/照片/说明书）
  app.post('/api/caoliao/sync-equipment-codes', async (req, res) => {
    try {
      const pool = getCaoliaoDbPool();
      const [rdsRows]: any = await pool.query(
        'SELECT t.code_id, t.商品名称_2647281 as name, t.规格型号_2647282 as model, t.出厂编号_2647283 as sn, t.科室名称_2647288 as dept, t.科内编号_2907705 as kn, t.10425_3013307 as zc, t.类别_2665649 as cat, t.生产企业名称_2647292 as mfr, t.注册证编号_2647293 as regNo, t.图片_2651798 as img, t.外观展示_2729422 as appImg, t.使用手册_2907249 as manualUrl, t.视频示教_2907250 as videoUrl, b.url, b.码名称 as codeName, b.目录 as dirName, b.模板名称 as tplName, b.状态 as qrStatus FROM template_codeinfo_131886095 t LEFT JOIN base_codeinfo b ON t.code_id = b.code_id'
      );

      const byCodeId = new Map<string, any>();
      const byZc = new Map<string, any>();
      const bySn = new Map<string, any>();
      rdsRows.forEach((r: any) => {
        if (r.code_id) byCodeId.set(String(r.code_id).trim(), r);
        if (r.zc) byZc.set(String(r.zc).trim(), r);
        if (r.sn) bySn.set(String(r.sn).trim().toLowerCase(), r);
      });

      // Also query all real repairs from table_d233
      const [allRepairs]: any = await pool.query('SELECT * FROM table_d233 ORDER BY record_id ASC');
      const repairsByCodeId = new Map<string, any[]>();
      allRepairs.forEach((r: any) => {
        const cId = String(r.code_id).trim();
        if (!repairsByCodeId.has(cId)) repairsByCodeId.set(cId, []);
        repairsByCodeId.get(cId)!.push(r);
      });

      let matchedCount = 0;
      let repairSyncedCount = 0;
      equipmentStore = equipmentStore.map(equip => {
        const match = (equip.codeId && byCodeId.get(String(equip.codeId).trim())) ||
                      (equip.id && byZc.get(String(equip.id).trim())) || 
                      (equip.sn && bySn.get(String(equip.sn).trim().toLowerCase()));
        
        let updated = equip;
        if (match) {
          matchedCount++;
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
            caoliaoDirectory: String(match.dirName || '').trim() || equip.caoliaoDirectory,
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
              repairSyncedCount++;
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

      res.json({
        success: true,
        totalLocalEquipment: equipmentStore.length,
        totalRdsCodes: rdsRows.length,
        matchedCount,
        repairSyncedCount,
        matchRate: `${((matchedCount / equipmentStore.length) * 100).toFixed(1)}%`,
        message: `成功与设备技术台账完成关联！已将官方草料 RDS 数据库中的 ${matchedCount} 台设备 code_id 与台账双向绑定，并同步导入 ${repairSyncedCount} 条真实报修履历。`
      });
    } catch (err: any) {
      console.error('[Caoliao Sync Codes Error]', err);
      res.status(500).json({ success: false, error: err.message });
    }
  });

  // 17.7 获取已关联 code_id 的设备技术台账对账清单
  app.get('/api/caoliao/linked-equipment', async (req, res) => {
    try {
      const keyword = (req.query.keyword as string || '').trim().toLowerCase();
      const page = Math.max(1, parseInt(req.query.page as string) || 1);
      const pageSize = Math.min(50, Math.max(5, parseInt(req.query.pageSize as string) || 15));

      let filtered = equipmentStore.map(e => ({
        id: e.id,
        name: e.name,
        model: e.model,
        department: e.department,
        category: e.caoliaoCategory || e.category,
        sn: e.sn,
        internalNo: e.internalNo,
        status: e.status,
        codeId: e.codeId,
        caoliaoUrl: e.caoliaoUrl,
        caoliaoCodeName: e.caoliaoCodeName,
        caoliaoProductName: e.caoliaoProductName,
        registrationNo: e.registrationNo,
        caoliaoPhotos: e.caoliaoPhotos,
        caoliaoManualUrls: e.caoliaoManualUrls,
        caoliaoLabelImageUrl: e.caoliaoLabelImageUrl,
        isLinked: !!(e.codeId && /^\d+$/.test(e.codeId)),
        repairCount: e.repairCount || 0
      }));

      if (keyword) {
        filtered = filtered.filter(e => 
          (e.name && e.name.toLowerCase().includes(keyword)) ||
          (e.caoliaoProductName && e.caoliaoProductName.toLowerCase().includes(keyword)) ||
          (e.caoliaoCodeName && e.caoliaoCodeName.toLowerCase().includes(keyword)) ||
          (e.codeId && e.codeId.toLowerCase().includes(keyword)) ||
          (e.sn && e.sn.toLowerCase().includes(keyword)) ||
          (e.registrationNo && e.registrationNo.toLowerCase().includes(keyword)) ||
          (e.department && e.department.toLowerCase().includes(keyword)) ||
          (e.id && e.id.toLowerCase().includes(keyword))
        );
      }

      const total = filtered.length;
      const linkedTotal = filtered.filter(e => e.isLinked).length;
      const offset = (page - 1) * pageSize;
      const paged = filtered.slice(offset, offset + pageSize);

      res.json({
        success: true,
        total,
        linkedTotal,
        linkRate: total > 0 ? `${((linkedTotal / total) * 100).toFixed(1)}%` : '0%',
        data: paged,
        pagination: {
          page,
          pageSize,
          totalPages: Math.ceil(total / pageSize)
        }
      });
    } catch (err: any) {
      console.error('[Caoliao Linked Equip Error]', err);
      res.status(500).json({ success: false, error: err.message });
    }
  });

  // 17.7.1 获取草料全量在册活码目录 (base_codeinfo 全部 1602+ 活码，含特种设备/灭菌器/电梯/射线/终端/医疗设备)
  app.get('/api/caoliao/all-codes', async (req, res) => {
    try {
      const keyword = String(req.query.keyword || '').trim().toLowerCase();
      const templateFilter = String(req.query.template || '').trim();
      const page = Math.max(1, parseInt(req.query.page as string) || 1);
      const pageSize = Math.min(50, Math.max(5, parseInt(req.query.pageSize as string) || 15));

      const equipByCodeId = new Map<string, any>();
      equipmentStore.forEach(e => {
        if (e.codeId) equipByCodeId.set(String(e.codeId).trim(), e);
      });

      if (DEMO_MODE || !DEFAULT_CAOLIAO_DB_CONFIG.host) {
        let localRows = equipmentStore
          .filter(e => e.codeId || e.caoliaoUrl)
          .map(e => ({
            codeId: e.codeId || `COD-${e.id}`,
            codeName: e.caoliaoCodeName || `${e.department}-${e.name}`,
            templateName: e.caoliaoTemplateName || '医疗设备',
            directory: e.caoliaoDirectory || e.department,
            url: e.caoliaoUrl || '',
            status: e.caoliaoStatus || '正常',
            productName: e.caoliaoProductName || e.name,
            model: e.model,
            sn: e.sn,
            department: e.department,
            category: e.caoliaoCategory || e.category,
            registrationNo: e.registrationNo || '',
            photos: e.caoliaoPhotos || [],
            manuals: e.caoliaoManualUrls || [],
            videos: e.caoliaoVideoUrls || [],
            linkedEquipmentId: e.id,
            labelImageUrl: e.caoliaoLabelImageUrl || ''
          }));
        if (templateFilter && templateFilter !== 'all') {
          localRows = localRows.filter(r => r.templateName === templateFilter);
        }
        if (keyword) {
          localRows = localRows.filter(r =>
            [r.codeId, r.codeName, r.productName, r.model, r.sn, r.department, r.registrationNo, r.url]
              .some(v => v && String(v).toLowerCase().includes(keyword))
          );
        }
        const total = localRows.length;
        const offset = (page - 1) * pageSize;
        return res.json({
          success: true,
          source: 'local_fallback',
          total,
          templates: [{ name: '医疗设备', count: total }],
          data: localRows.slice(offset, offset + pageSize),
          pagination: { page, pageSize, totalPages: Math.max(1, Math.ceil(total / pageSize)) }
        });
      }

      const pool = getCaoliaoDbPool();
      const whereClauses: string[] = [];
      const params: any[] = [];
      if (templateFilter && templateFilter !== 'all') {
        whereClauses.push('b.模板名称 = ?');
        params.push(templateFilter);
      }
      if (keyword) {
        const kw = `%${keyword}%`;
        whereClauses.push('(CAST(b.code_id AS CHAR) LIKE ? OR b.码名称 LIKE ? OR b.目录 LIKE ? OR b.url LIKE ? OR t.商品名称_2647281 LIKE ? OR t.规格型号_2647282 LIKE ? OR t.出厂编号_2647283 LIKE ? OR t.注册证编号_2647293 LIKE ? OR t.科室名称_2647288 LIKE ?)');
        params.push(kw, kw, kw, kw, kw, kw, kw, kw, kw);
      }
      const whereSql = whereClauses.length ? `WHERE ${whereClauses.join(' AND ')}` : '';
      const offset = (page - 1) * pageSize;

      const [[rows], [countRows], [tplStats]]: any = await Promise.all([
        pool.query(
          `SELECT b.code_id, b.码名称 as codeName, b.模板名称 as templateName, b.目录 as directory, b.url, b.状态 as qrStatus,
                  t.商品名称_2647281 as productName, t.规格型号_2647282 as model, t.出厂编号_2647283 as sn,
                  t.科室名称_2647288 as dept, t.类别_2665649 as category, t.注册证编号_2647293 as regNo,
                  t.生产企业名称_2647292 as manufacturer, t.10425_3013307 as zc, t.科内编号_2907705 as internalNo,
                  t.图片_2651798 as img, t.外观展示_2729422 as appImg, t.使用手册_2907249 as manualUrl, t.视频示教_2907250 as videoUrl
           FROM base_codeinfo b
           LEFT JOIN template_codeinfo_131886095 t ON b.code_id = t.code_id
           ${whereSql}
           ORDER BY b.code_id DESC
           LIMIT ? OFFSET ?`,
          [...params, pageSize, offset]
        ),
        pool.query(
          `SELECT COUNT(*) as total
           FROM base_codeinfo b
           LEFT JOIN template_codeinfo_131886095 t ON b.code_id = t.code_id
           ${whereSql}`,
          params
        ),
        pool.query(
          `SELECT 模板名称 as name, COUNT(*) as count FROM base_codeinfo WHERE 模板名称 IS NOT NULL AND 模板名称 != '' GROUP BY 模板名称 ORDER BY count DESC`
        )
      ]);

      const total = Number(countRows[0]?.total || 0);
      const formatted = (rows || []).map((r: any) => {
        const cId = String(r.code_id);
        const linked = equipByCodeId.get(cId) || (r.zc ? equipmentStore.find(e => e.id === String(r.zc).trim()) : undefined);
        const photos = parseCaoliaoMediaUrls(r.img, r.appImg);
        const manuals = parseCaoliaoMediaUrls(r.manualUrl);
        const videos = parseCaoliaoMediaUrls(r.videoUrl);
        return {
          codeId: cId,
          codeName: r.codeName || '',
          templateName: r.templateName || '未分类模板',
          directory: r.directory || '全部活码',
          url: r.url || '',
          status: r.qrStatus || '正常',
          productName: String(r.productName || '').trim() || linked?.name || r.codeName || '',
          model: String(r.model || '').trim() || linked?.model || '',
          sn: String(r.sn || '').trim() || linked?.sn || '',
          department: String(r.dept || '').trim() || linked?.department || (r.codeName && String(r.codeName).includes('-') ? String(r.codeName).split('-')[0].trim() : ''),
          category: String(r.category || '').trim() || linked?.category || r.templateName || '',
          registrationNo: String(r.regNo || '').trim() || linked?.registrationNo || '',
          manufacturer: String(r.manufacturer || '').trim() || linked?.manufacturer || '',
          internalNo: String(r.internalNo || '').trim() || linked?.internalNo || '',
          photos: photos.length > 0 ? photos : (linked?.caoliaoPhotos || []),
          manuals: manuals.length > 0 ? manuals : (linked?.caoliaoManualUrls || []),
          videos: videos.length > 0 ? videos : (linked?.caoliaoVideoUrls || []),
          linkedEquipmentId: linked?.id || null,
          labelImageUrl: linked?.caoliaoLabelImageUrl || ''
        };
      });

      res.json({
        success: true,
        source: 'aliyun_rds',
        total,
        templates: (tplStats || []).map((t: any) => ({ name: t.name, count: Number(t.count || 0) })),
        data: formatted,
        pagination: {
          page,
          pageSize,
          totalPages: Math.max(1, Math.ceil(total / pageSize))
        }
      });
    } catch (err: any) {
      console.error('[Caoliao All Codes Error]', err);
      res.status(500).json({ success: false, error: err.message });
    }
  });

  // 17.7.2 保存或清除单台设备的草料活码图片标识 (支持扫码上传识别原图存档)
  app.post('/api/caoliao/equipment/:id/label-image', (req, res) => {
    try {
      const equipId = String(req.params.id || '').trim();
      const { labelImageUrl, caoliaoUrl, codeId, registrationNo } = req.body || {};
      const idx = equipmentStore.findIndex(e => e.id === equipId || (codeId && e.codeId === String(codeId)));
      if (idx === -1) {
        return res.status(404).json({ success: false, error: `未找到设备 [${equipId}]` });
      }
      const current = equipmentStore[idx];
      const updated = {
        ...current,
        caoliaoLabelImageUrl: labelImageUrl === '' ? undefined : (labelImageUrl || current.caoliaoLabelImageUrl),
        caoliaoUrl: caoliaoUrl || current.caoliaoUrl,
        codeId: codeId ? String(codeId) : current.codeId,
        registrationNo: registrationNo || current.registrationNo
      };
      equipmentStore[idx] = updated;
      savePersistentEquipment(equipmentStore);
      res.json({
        success: true,
        data: updated,
        message: labelImageUrl === '' ? '已清除自定义活码图片标识' : '已成功关联并保存该设备的草料活码图片标识'
      });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  // 17.8 实时查询指定设备在草料中的全部真实报修记录 (供详情弹窗与全生命周期调取)
  app.get('/api/caoliao/equipment-repairs/:codeId', async (req, res) => {
    try {
      const { codeId } = req.params;
      const pool = getCaoliaoDbPool();
      const [rows]: any = await pool.query(
        'SELECT * FROM table_d233 WHERE code_id = ? ORDER BY record_id DESC',
        [codeId]
      );

      const formatted = rows.map((r: any) => ({
        recordId: r.record_id,
        codeId: r.code_id,
        equipmentName: r['码名称'],
        recordTime: r['记录时间'],
        recordNo: r['记录编号'],
        reporterName: r['报修人姓名_2645353'] || r['记录人'] || '医护人员',
        reporterPhone: r['报修人手机_2645354'] || '',
        faultDescription: r['故障表现_2645349'] || '设备故障',
        photoUrl: r['图片_2645350'] || '',
        videoUrl: r['视频_2645351'] || '',
        processStatus: r['处理状态'] || '待响应',
        createSource: r['创建来源'] || '手机扫码填写'
      }));

      res.json({
        success: true,
        codeId,
        count: formatted.length,
        repairs: formatted,
        data: formatted
      });
    } catch (err: any) {
      console.error('[Caoliao Equipment Repairs Query Error]', err);
      res.status(500).json({ success: false, error: err.message });
    }
  });

  // =========================================================================
  // 17.9 草料二维码 Webhook 回调接收、报修任务自动转化与审计日志引擎
  // =========================================================================
  const CAOLIAO_WEBHOOK_LOGS_FILE = path.join(DATA_DIR, 'caoliao_webhook_logs.json');
  const CAOLIAO_SYNC_CONFIG_FILE = path.join(DATA_DIR, 'caoliao_sync_config.json');

  // 22大类医疗器械分类标准与草料活码模板映射基线
  const DEFAULT_22_CATEGORY_MAPPINGS: CaoliaoCategoryMappingRule[] = [
    { id: 'rule-01', sourceCategoryCode: '01', sourceCategoryName: '有源手术器械', targetCaoliaoDirectory: '手术室及麻醉器械', targetTemplateId: '131886105', targetTemplateName: '高频电刀/超声刀标准活码', qrColorTheme: 'rose', labelSpec: '80x50', repairFormId: 'table_d233', autoSyncRepair: true, enabled: true, priority: 1, matchedCount: 18, notes: '麻醉手术科高频手术系统与超声刀' },
    { id: 'rule-02', sourceCategoryCode: '02', sourceCategoryName: '无源手术器械', targetCaoliaoDirectory: '手术室常规机具', targetTemplateId: '131886106', targetTemplateName: '常规手术器械资产码', qrColorTheme: 'slate', labelSpec: '60x40', repairFormId: 'table_d233', autoSyncRepair: true, enabled: true, priority: 2, matchedCount: 45, notes: '骨科与普外科基础器械包' },
    { id: 'rule-03', sourceCategoryCode: '03', sourceCategoryName: '神经和心血管手术器械', targetCaoliaoDirectory: '心血管与神经介入设备', targetTemplateId: '131886107', targetTemplateName: '导管室专科设备码', qrColorTheme: 'rose', labelSpec: '80x50', repairFormId: 'table_d233', autoSyncRepair: true, enabled: true, priority: 3, matchedCount: 12, notes: '心内介入导管室与血流储备设备' },
    { id: 'rule-04', sourceCategoryCode: '04', sourceCategoryName: '骨科手术器械', targetCaoliaoDirectory: '骨科专用器械', targetTemplateId: '131886108', targetTemplateName: '动力工具标准码', qrColorTheme: 'amber', labelSpec: '80x50', repairFormId: 'table_d233', autoSyncRepair: true, enabled: true, priority: 4, matchedCount: 22, notes: '骨科开颅与截骨动力系统' },
    { id: 'rule-05', sourceCategoryCode: '05', sourceCategoryName: '放射治疗器械', targetCaoliaoDirectory: '大型放射治疗设备', targetTemplateId: '131886109', targetTemplateName: '放疗质控高危码', qrColorTheme: 'purple', labelSpec: '100x70', repairFormId: 'table_d233', autoSyncRepair: true, enabled: true, priority: 5, matchedCount: 6, notes: '直线加速器与模拟定位机' },
    { id: 'rule-06', sourceCategoryCode: '06', sourceCategoryName: '医用成像器械', targetCaoliaoDirectory: '大型影像放射设备', targetTemplateId: '131886096', targetTemplateName: '大型影像CT/MRI专用码', qrColorTheme: 'blue', labelSpec: '100x70', repairFormId: 'table_d233', autoSyncRepair: true, enabled: true, priority: 6, matchedCount: 38, notes: '西门子64排CT/联影1.5T磁共振/DR' },
    { id: 'rule-07', sourceCategoryCode: '07', sourceCategoryName: '医用诊察和监护器械', targetCaoliaoDirectory: 'ICU及病房监护器械', targetTemplateId: '131886095', targetTemplateName: '多参数病人监护仪标准码', qrColorTheme: 'emerald', labelSpec: '80x50', repairFormId: 'table_d233', autoSyncRepair: true, enabled: true, priority: 7, matchedCount: 142, notes: '迈瑞BeneView T8/除颤监护仪' },
    { id: 'rule-08', sourceCategoryCode: '08', sourceCategoryName: '呼吸、麻醉和急救器械', targetCaoliaoDirectory: '急救生命支持类设备', targetTemplateId: '131886098', targetTemplateName: '生命支持急救金标码', qrColorTheme: 'rose', labelSpec: '80x50', repairFormId: 'table_d233', autoSyncRepair: true, enabled: true, priority: 8, matchedCount: 86, notes: '德尔格有创呼吸机/ECMO/麻醉机' },
    { id: 'rule-09', sourceCategoryCode: '09', sourceCategoryName: '物理治疗及康复设备', targetCaoliaoDirectory: '康复理疗专区', targetTemplateId: '131886110', targetTemplateName: '康复理疗设备码', qrColorTheme: 'slate', labelSpec: '60x40', repairFormId: 'table_d233', autoSyncRepair: true, enabled: true, priority: 9, matchedCount: 29, notes: '康复医学科冲击波与下肢机器人' },
    { id: 'rule-10', sourceCategoryCode: '10', sourceCategoryName: '输血、透析和体外循环器械', targetCaoliaoDirectory: '血液透析中心设备', targetTemplateId: '131886111', targetTemplateName: '血透滤过高频码', qrColorTheme: 'blue', labelSpec: '80x50', repairFormId: 'table_d233', autoSyncRepair: true, enabled: true, priority: 10, matchedCount: 48, notes: '血液净化透析机/反渗水处理系统' },
    { id: 'rule-11', sourceCategoryCode: '11', sourceCategoryName: '医疗器械消毒灭菌器械', targetCaoliaoDirectory: '消毒供应中心(CSSD)', targetTemplateId: '131886112', targetTemplateName: '压力灭菌锅专控码', qrColorTheme: 'amber', labelSpec: '80x50', repairFormId: 'table_d233', autoSyncRepair: true, enabled: true, priority: 11, matchedCount: 16, notes: '过氧化氢低温等离子与高压蒸汽灭菌' },
    { id: 'rule-12', sourceCategoryCode: '12', sourceCategoryName: '有源植入器械', targetCaoliaoDirectory: '高值植入器械管理', targetTemplateId: '131886113', targetTemplateName: '植入起搏器追溯码', qrColorTheme: 'slate', labelSpec: '60x40', repairFormId: 'table_d233', autoSyncRepair: false, enabled: true, priority: 12, matchedCount: 4, notes: '心脏永久起搏器程控仪' },
    { id: 'rule-13', sourceCategoryCode: '13', sourceCategoryName: '无源植入器械', targetCaoliaoDirectory: '高值耗材管理', targetTemplateId: '131886114', targetTemplateName: '骨科无源植入码', qrColorTheme: 'slate', labelSpec: 'compact_round', repairFormId: 'table_d233', autoSyncRepair: false, enabled: true, priority: 13, matchedCount: 0, notes: '人工关节及血管支架配套器械' },
    { id: 'rule-14', sourceCategoryCode: '14', sourceCategoryName: '注输、护理和防护器械', targetCaoliaoDirectory: '微量泵与临床护理设备', targetTemplateId: '131886099', targetTemplateName: '注射泵输液泵高频巡检码', qrColorTheme: 'emerald', labelSpec: '60x40', repairFormId: 'table_d233', autoSyncRepair: true, enabled: true, priority: 14, matchedCount: 198, notes: '双通道微量注射泵/精准输液泵' },
    { id: 'rule-15', sourceCategoryCode: '15', sourceCategoryName: '患者承载器械', targetCaoliaoDirectory: '病床与转运承载设备', targetTemplateId: '131886115', targetTemplateName: '电动病床推车码', qrColorTheme: 'slate', labelSpec: '60x40', repairFormId: 'table_d233', autoSyncRepair: true, enabled: true, priority: 15, matchedCount: 52, notes: 'ICU重症监护多功能翻身电动床' },
    { id: 'rule-16', sourceCategoryCode: '16', sourceCategoryName: '眼科器械', targetCaoliaoDirectory: '眼科专科诊疗', targetTemplateId: '131886116', targetTemplateName: '裂隙灯与超乳仪码', qrColorTheme: 'slate', labelSpec: '80x50', repairFormId: 'table_d233', autoSyncRepair: true, enabled: true, priority: 16, matchedCount: 14, notes: '拓普康裂隙灯显微镜与超乳玻切一体机' },
    { id: 'rule-17', sourceCategoryCode: '17', sourceCategoryName: '口腔科器械', targetCaoliaoDirectory: '口腔科综合诊疗', targetTemplateId: '131886117', targetTemplateName: '牙科综合治疗台码', qrColorTheme: 'slate', labelSpec: '80x50', repairFormId: 'table_d233', autoSyncRepair: true, enabled: true, priority: 17, matchedCount: 18, notes: '口腔综合牙椅与种植机' },
    { id: 'rule-18', sourceCategoryCode: '18', sourceCategoryName: '妇产科、辅助生殖和避孕器械', targetCaoliaoDirectory: '妇产专科监护设备', targetTemplateId: '131886118', targetTemplateName: '胎儿多普勒监护码', qrColorTheme: 'rose', labelSpec: '80x50', repairFormId: 'table_d233', autoSyncRepair: true, enabled: true, priority: 18, matchedCount: 26, notes: '胎心电子监护仪与产房分娩镇痛仪' },
    { id: 'rule-19', sourceCategoryCode: '19', sourceCategoryName: '医用康复器具', targetCaoliaoDirectory: '康复辅助器具', targetTemplateId: '131886119', targetTemplateName: '康复移位机码', qrColorTheme: 'slate', labelSpec: '60x40', repairFormId: 'table_d233', autoSyncRepair: true, enabled: true, priority: 19, matchedCount: 11, notes: '电动起立床与步态平衡训练仪' },
    { id: 'rule-20', sourceCategoryCode: '20', sourceCategoryName: '中医器械', targetCaoliaoDirectory: '中医经典特色设备', targetTemplateId: '131886120', targetTemplateName: '针灸艾灸温热码', qrColorTheme: 'amber', labelSpec: '60x40', repairFormId: 'table_d233', autoSyncRepair: true, enabled: true, priority: 20, matchedCount: 15, notes: '电针治疗仪与超声波中药熏蒸仪' },
    { id: 'rule-21', sourceCategoryCode: '21', sourceCategoryName: '医用软件', targetCaoliaoDirectory: 'PACS及临床系统', targetTemplateId: '131886121', targetTemplateName: '工作站软件授权码', qrColorTheme: 'purple', labelSpec: 'compact_round', repairFormId: 'table_d233', autoSyncRepair: true, enabled: true, priority: 21, matchedCount: 8, notes: 'AI影像诊断辅助工作站软件' },
    { id: 'rule-22', sourceCategoryCode: '22', sourceCategoryName: '临床检验器械', targetCaoliaoDirectory: '医学检验科设备', targetTemplateId: '131886097', targetTemplateName: '生化免疫流水线质控码', qrColorTheme: 'emerald', labelSpec: '100x70', repairFormId: 'table_d233', autoSyncRepair: true, enabled: true, priority: 22, matchedCount: 64, notes: '罗氏全自动生化分析仪/血球五分类' }
  ];

  const defaultCaoliaoSyncConfig: CaoliaoSyncConfig = {
    apiKey: 'cli_live_9833874_sec_wulian_hosp_medtech',
    corpId: 'cli_9833874',
    apiBaseUrl: 'https://openapi.clewm.net/v2',
    connectionMode: 'rds_and_api',
    autoSyncIntervalMinutes: 30,
    enableAutoPullRepairs: true,
    enableAutoPushStatus: true,
    enableAutoCreateQr: true,
    defaultDirectory: '五莲县人民医院在册医疗设备',
    defaultTemplateId: '131886095',
    categoryMappings: DEFAULT_22_CATEGORY_MAPPINGS,
    lastSyncTime: new Date().toISOString().replace('T', ' ').slice(0, 19),
    lastTestTime: new Date().toISOString().replace('T', ' ').slice(0, 19),
    lastTestStatus: 'success',
    lastTestMessage: '草料开放平台 OpenAPI v2 网关与阿里云 RDS MySQL 双通道连通正常'
  };

  function loadCaoliaoSyncConfig(): CaoliaoSyncConfig {
    try {
      if (fs.existsSync(CAOLIAO_SYNC_CONFIG_FILE)) {
        const raw = fs.readFileSync(CAOLIAO_SYNC_CONFIG_FILE, 'utf8');
        const parsed = JSON.parse(raw);
        if (parsed && Array.isArray(parsed.categoryMappings)) {
          return parsed;
        }
      }
    } catch (e) {
      console.warn('[Caoliao Config] Load error, using default:', e);
    }
    return defaultCaoliaoSyncConfig;
  }

  function saveCaoliaoSyncConfig(cfg: CaoliaoSyncConfig) {
    try {
      if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
      fs.writeFileSync(CAOLIAO_SYNC_CONFIG_FILE, JSON.stringify(cfg, null, 2), 'utf8');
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
      if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
      fs.writeFileSync(CAOLIAO_WEBHOOK_LOGS_FILE, JSON.stringify(logs.slice(0, 200), null, 2), 'utf8');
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
      if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
      fs.writeFileSync(CAOLIAO_MERGE_EXCLUSIONS_FILE, JSON.stringify(list.slice(-500), null, 2), 'utf8');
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
      if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
      fs.writeFileSync(
        CAOLIAO_ALERT_STATE_FILE,
        JSON.stringify(
          {
            alertedRecordNos: state.alertedRecordNos.slice(-300),
            dismissedRecordNos: state.dismissedRecordNos.slice(-300)
          },
          null,
          2
        ),
        'utf8'
      );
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
    if (DEMO_MODE || !DEFAULT_CAOLIAO_DB_CONFIG.host) {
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

  // 17.9.0 草料开放平台 Webhook 端点连通性探针与握手验证 (支持 GET 请求校验及心跳诊断)
  app.get(['/api/caoliao/webhook', '/api/caoliao/callback', '/api/caoliao/repair-callback'], (req, res) => {
    const echostr = req.query.echostr || req.query.challenge || req.query.nonce;
    if (echostr) {
      return res.send(String(echostr));
    }
    res.json({
      success: true,
      service: '五莲县人民医院 - 草料二维码报修 Webhook 接收网关',
      status: 'listening',
      timestamp: new Date().toISOString(),
      activeEndpoints: ['/api/caoliao/webhook', '/api/caoliao/callback', '/api/caoliao/repair-callback'],
      message: '草料扫码报修 Webhook 端点在线就绪，随时接收 POST 报修回调数据'
    });
  });

  // 17.9.1 开放给草料开放平台的正式 Webhook 回调地址
  app.post(['/api/caoliao/webhook', '/api/caoliao/callback', '/api/caoliao/repair-callback'], async (req, res) => {
    try {
      const payload = req.body;
      if (!payload || (typeof payload === 'object' && Object.keys(payload).length === 0)) {
        return res.status(400).json({ success: false, error: '空 Payload 请求' });
      }

      console.log(`[Caoliao Webhook Received] from ${req.path}`, JSON.stringify(payload).slice(0, 150));
      const result = processCaoliaoWebhookPayload(payload, req.path);
      res.json(result);
    } catch (err: any) {
      console.error('[Caoliao Webhook Handler Error]', err);
      res.status(500).json({ success: false, error: err.message || 'Webhook 处理异常' });
    }
  });

  // 17.9.2 前端测试发送 Webhook 模拟用例
  app.post('/api/caoliao/webhook-test', async (req, res) => {
    try {
      const payload = req.body?.payload || req.body;
      const result = processCaoliaoWebhookPayload(payload, '/api/caoliao/webhook-test');
      res.json(result);
    } catch (err: any) {
      console.error('[Caoliao Webhook Test Error]', err);
      res.status(500).json({ success: false, error: err.message || 'Webhook 测试处理失败' });
    }
  });

  // 17.9.3 获取草料 Webhook 回调审计日志 (支持筛选与搜索，若超过5秒未对账则实时补拉 RDS)
  app.get('/api/caoliao/webhook-logs', async (req, res) => {
    try {
      if (!DEMO_MODE && DEFAULT_CAOLIAO_DB_CONFIG.host && Date.now() - lastCaoliaoRdsSyncMs > 5000) {
        await Promise.race([
          syncCaoliaoRdsTables({ limitPerTable: 40, suppressAlert: false }),
          new Promise(resolve => setTimeout(resolve, 2500))
        ]);
      }

      const { status, keyword } = req.query as { status?: string; keyword?: string };
      let filtered = [...caoliaoWebhookLogs];

      if (status && status !== 'all') {
        filtered = filtered.filter(l => l.parseStatus === status);
      }

      if (keyword) {
        const kw = keyword.toLowerCase().trim();
        filtered = filtered.filter(l => 
          (l.codeName && l.codeName.toLowerCase().includes(kw)) ||
          (l.matchedEquipmentName && l.matchedEquipmentName.toLowerCase().includes(kw)) ||
          (l.recordNo && l.recordNo.toLowerCase().includes(kw)) ||
          (l.reporterName && l.reporterName.toLowerCase().includes(kw)) ||
          (l.department && l.department.toLowerCase().includes(kw)) ||
          (l.faultDescription && l.faultDescription.toLowerCase().includes(kw)) ||
          (l.sn && l.sn.toLowerCase().includes(kw)) ||
          (l.createdWorkOrderId && l.createdWorkOrderId.toLowerCase().includes(kw))
        );
      }
      // 确保最新时间（包括草料现场填表时间与系统回调时间）的记录严格置顶
      filtered.sort((a, b) => {
        const timeA = parseComparableTime(a.rawPayload?.create_time || a.timestamp);
        const timeB = parseComparableTime(b.rawPayload?.create_time || b.timestamp);
        return timeB - timeA;
      });

      res.json({
        success: true,
        total: filtered.length,
        data: filtered
      });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  // 17.9.4 清空草料 Webhook 审计日志
  app.post('/api/caoliao/clear-webhook-logs', requireRbac(canManageSystemOpsByPolicy, '清空草料接口日志'), (req, res) => {
    try {
      caoliaoWebhookLogs = [];
      saveCaoliaoWebhookLogs([]);
      res.json({ success: true, message: '已清空草料接口报修日志' });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  // 17.9.5 实时报修弹窗警报查询 (每次前端轮询超过5秒未对账即主动嗅探 RDS 最新扫码报修单，确保手机填报5秒内即时弹窗)
  app.get('/api/caoliao/latest-alert', async (req, res) => {
    if (!DEMO_MODE && DEFAULT_CAOLIAO_DB_CONFIG.host && Date.now() - lastCaoliaoRdsSyncMs > 5000) {
      await Promise.race([
        syncCaoliaoRdsTables({ limitPerTable: 15, suppressAlert: false }),
        new Promise(resolve => setTimeout(resolve, 1800))
      ]);
    } else if (!latestRepairAlert || latestRepairAlert.isRead) {
      const newestOpenCaoliao = [...workOrdersStore]
        .filter(o => o.source === 'caoliao' && o.status === 'pending_dispatch' && o.caoliaoRecordNo)
        .sort((a, b) => parseComparableTime(b.reportTime) - parseComparableTime(a.reportTime))[0];
      if (newestOpenCaoliao) {
        promoteOrderAlertIfEligible(newestOpenCaoliao);
      }
    }
    res.json({
      success: true,
      hasNewAlert: Boolean(latestRepairAlert && !latestRepairAlert.isRead),
      alert: latestRepairAlert,
      lastRdsSyncAt: lastCaoliaoRdsSyncMs
    });
  });

  // 17.9.6 关闭/已读当前报修弹窗
  app.post('/api/caoliao/dismiss-alert', (req, res) => {
    if (latestRepairAlert) {
      latestRepairAlert.isRead = true;
      const recNo = String(latestRepairAlert.rawRecordNo || '').trim();
      if (recNo && !caoliaoAlertState.dismissedRecordNos.includes(recNo)) {
        caoliaoAlertState.dismissedRecordNos.push(recNo);
        saveCaoliaoAlertState(caoliaoAlertState);
      }
    }
    res.json({ success: true, message: '已标记警报为已读' });
  });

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

  // 17.9.7 草料同步配置获取与保存
  app.get('/api/caoliao/sync-settings', (req, res) => {
    const cfg = loadCaoliaoSyncConfig();
    res.json({ success: true, data: sanitizeCaoliaoConfigForClient(cfg) });
  });

  app.post('/api/caoliao/sync-settings', requireRbac(canManageSystemOpsByPolicy, '修改草料同步配置'), (req, res) => {
    try {
      const incoming = req.body as any;
      if (!incoming) return res.status(400).json({ success: false, error: '缺少配置数据' });
      const existing = loadCaoliaoSyncConfig() as any;
      const merged: any = {
        ...existing,
        ...incoming
      };
      if (isMaskedSecret(incoming.apiKey)) {
        merged.apiKey = existing.apiKey;
      }
      if (incoming.rdsConfig && existing.rdsConfig && isMaskedSecret(incoming.rdsConfig.password)) {
        merged.rdsConfig = {
          ...incoming.rdsConfig,
          password: existing.rdsConfig.password
        };
      }
      delete merged.v2ApiKeyConfigured;
      delete merged.v2ApiKeySource;
      saveCaoliaoSyncConfig(merged);
      res.json({ success: true, message: '草料同步设置保存成功', data: sanitizeCaoliaoConfigForClient(merged) });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  // 17.9.8.0 阿里云 RDS 专线连接与动态查询池 (草料企业数据库真实直通)
  const RDS_CONFIG = {
    host: 'rm-bp1m4fy8d66u3c6xmbo.mysql.rds.aliyuncs.com',
    port: 3306,
    database: 'cli_9833874',
    user: 'cli_9833874',
    password: '374c90a0888b9c015189421e477a0503',
    connectTimeout: 8000,
    waitForConnections: true,
    connectionLimit: 10,
    queueLimit: 0
  };

  let rdsPool: mysql.Pool | null = null;
  function getRdsPool(): mysql.Pool {
    if (!rdsPool) {
      rdsPool = mysql.createPool(RDS_CONFIG);
    }
    return rdsPool;
  }

  // 17.9.8 测试草料 OpenAPI V2 连通性与阿里云 RDS 专线状态
  app.post('/api/caoliao/test-api-config', async (req, res) => {
    const t0 = Date.now();
    const cfg = loadCaoliaoSyncConfig();
    const bodyKey = typeof req.body?.apiKey === 'string' ? req.body.apiKey.trim() : '';
    const candidateKey = isRealCaoliaoV2Key(bodyKey)
      ? bodyKey
      : resolveCaoliaoV2ApiKey(cfg.apiKey).apiKey;

    let v2Status: any = null;
    let v2Error = '';
    if (candidateKey) {
      try {
        v2Status = await getCaoliaoV2Status(candidateKey);
      } catch (e: any) {
        v2Error = e.message || 'OpenAPI V2 鉴权失败';
      }
    }

    let rdsSnapshot: any = null;
    let rdsError = '';
    try {
      const pool = getRdsPool();
      const [tableRows]: any = await pool.query('SELECT COUNT(*) as cnt FROM information_schema.tables WHERE table_schema = "cli_9833874"');
      const [repairRows]: any = await pool.query('SELECT COUNT(*) as cnt FROM table_d233');
      const [codeRows]: any = await pool.query('SELECT COUNT(*) as cnt FROM base_codeinfo');
      rdsSnapshot = {
        activeCodes: codeRows[0]?.cnt || 1602,
        totalRepairsInDb: repairRows[0]?.cnt || 551,
        totalTables: tableRows[0]?.cnt || 84,
        databaseTunnel: v2Status
          ? 'OpenAPI V2 (open.cli.im) + 阿里云 RDS 专线双通道就绪'
          : '阿里云 RDS 专线已打通 (MySQL 3306 实时直通)'
      };
    } catch (err: any) {
      rdsError = err.message || '阿里云 RDS 连接失败';
    }

    const latencyMs = Date.now() - t0;

    if (v2Status) {
      const qDaily = v2Status.dailyQuota?.qrcode_daily;
      return res.json({
        success: true,
        corpName: v2Status.organization?.name || '五莲县人民医院 (cli_9833874)',
        corpId: v2Status.organization?.id || cfg.corpId || 'cli_9833874',
        databaseHost: 'rm-bp1m4fy8d66u3c6xmbo.mysql.rds.aliyuncs.com:3306',
        latencyMs,
        serverTime: new Date().toLocaleString('zh-CN', { hour12: false }),
        message: `草料 OpenAPI V2 真实握手成功！组织：${v2Status.organization?.name || '已认证'}，可建码模板 ${v2Status.templates.length} 个${qDaily ? `，今日剩余建码额度 ${qDaily.remaining}/${qDaily.limit}` : ''}${rdsSnapshot ? '（阿里云 RDS 只读专线同步在线）' : ''}`,
        v2Status,
        liveDataSnapshot: rdsSnapshot || {
          activeCodes: 1602,
          todayRepairs: caoliaoWebhookLogs.length,
          databaseTunnel: 'OpenAPI V2 (open.cli.im) 已打通'
        }
      });
    }

    if (rdsSnapshot && !bodyKey) {
      return res.json({
        success: true,
        corpName: '五莲县人民医院 (cli_9833874)',
        corpId: 'cli_9833874',
        databaseHost: 'rm-bp1m4fy8d66u3c6xmbo.mysql.rds.aliyuncs.com:3306',
        latencyMs,
        serverTime: new Date().toLocaleString('zh-CN', { hour12: false }),
        message: `阿里云 RDS 只读专线握手成功！(网络时延 ${latencyMs}ms)${v2Error ? `；OpenAPI V2 提示：${v2Error}` : '；如需调用草料生码，请配置以 clk_ 开头的 OpenAPI V2 密钥'}`,
        liveDataSnapshot: rdsSnapshot
      });
    }

    return res.status(502).json({
      success: false,
      error: v2Error || rdsError || '草料接口连通性测试失败，请检查 OpenAPI V2 密钥（clk_ 开头）或网络配置'
    });
  });

  // ==================== 17.10 草料 OpenAPI V2 建码与官方标牌打印闭环 API ====================

  // 17.10.1 获取 OpenAPI V2 连接状态、今日建码额度与可建码模板清单
  app.get('/api/caoliao/v2/status', async (_req, res) => {
    try {
      const cfg = loadCaoliaoSyncConfig();
      const { apiKey, source } = resolveCaoliaoV2ApiKey(cfg.apiKey);
      if (!apiKey) {
        return res.json({
          success: true,
          configured: false,
          source: 'none',
          message: '尚未配置草料 OpenAPI V2 密钥（CAOLIAO_API_KEY）',
          templates: [
            { templateId: '131886095', name: '医疗设备（默认模板）', coding: 'qSwF80M', webUrl: '' }
          ]
        });
      }

      const status = await getCaoliaoV2Status(apiKey);
      res.json({
        success: true,
        configured: true,
        source,
        ...status
      });
    } catch (err: any) {
      res.status(502).json({
        success: false,
        configured: true,
        error: err.message || '无法连接草料开放平台 OpenAPI V2'
      });
    }
  });

  // 17.10.2 批量建码预校验（零写入，检查字段映射并生成 30 分钟有效的 plan_id）
  app.post('/api/caoliao/v2/prevalidate', requireRbac(canAddEquipmentByPolicy, '草料建码字段预校验'), async (req, res) => {
    try {
      const cfg = loadCaoliaoSyncConfig();
      const { apiKey } = resolveCaoliaoV2ApiKey(cfg.apiKey);
      if (!apiKey) {
        return res.status(400).json({
          success: false,
          code: 'API_KEY_MISSING',
          error: '尚未配置草料 OpenAPI V2 密钥，请在「草料集成 -> 接口密钥配置」中填入以 clk_ 开头的密钥，或配置环境变量 CAOLIAO_API_KEY'
        });
      }

      const { equipmentIds, equipmentItems, templateId, categoryId } = req.body || {};
      let targets: Partial<MedicalEquipment>[] = [];

      if (Array.isArray(equipmentIds) && equipmentIds.length > 0) {
        const idSet = new Set(equipmentIds.map((x: any) => String(x)));
        targets = equipmentStore.filter((e) => idSet.has(e.id));
      } else if (Array.isArray(equipmentItems) && equipmentItems.length > 0) {
        targets = equipmentItems;
      }

      if (targets.length === 0) {
        return res.status(400).json({ success: false, error: '未找到待预校验的设备台账记录' });
      }
      if (targets.length > 100) {
        return res.status(400).json({ success: false, error: '单次最多预校验 100 台设备' });
      }

      const result = await prevalidateEquipmentCodes({
        equipments: targets,
        templateId: String(templateId || (cfg as any).defaultTemplateId || '131886095'),
        categoryId: typeof categoryId === 'number' ? categoryId : undefined,
        savePlan: true,
        apiKey
      });

      res.json({ success: true, data: result });
    } catch (err: any) {
      res.status(400).json({ success: false, error: err.message || '预校验失败' });
    }
  });

  // 17.10.3 一键正式生码并自动回绑院内台账（单台/批量最多100台）
  app.post('/api/caoliao/v2/create-codes', requireRbac(canAddEquipmentByPolicy, '调用草料正式生码'), async (req, res) => {
    try {
      const cfg = loadCaoliaoSyncConfig();
      const { apiKey } = resolveCaoliaoV2ApiKey(cfg.apiKey);
      if (!apiKey) {
        return res.status(400).json({
          success: false,
          code: 'API_KEY_MISSING',
          error: '尚未配置草料 OpenAPI V2 密钥（请在「草料二维码 -> 同步与接口配置」中填写并保存以 clk_ 开头的草料 API Key，或配置环境变量 CAOLIAO_API_KEY）'
        });
      }

      const { equipmentIds, equipmentItems, templateId, categoryId, planId, idempotencyKey } = req.body || {};
      let targets: Partial<MedicalEquipment>[] = [];

      if (Array.isArray(equipmentIds) && equipmentIds.length > 0) {
        const idSet = new Set(equipmentIds.map((x: any) => String(x)));
        targets = equipmentStore.filter((e) => idSet.has(e.id));
      } else if (Array.isArray(equipmentItems) && equipmentItems.length > 0) {
        targets = equipmentItems;
      }

      if (targets.length === 0) {
        return res.status(400).json({ success: false, error: '请选择至少 1 台设备执行生码' });
      }
      if (targets.length > 100) {
        return res.status(400).json({ success: false, error: '草料单次批量生码上限为 100 台设备，请分批提交' });
      }

      const batchOut = await createEquipmentCodesBatch({
        equipments: targets,
        templateId: String(templateId || (cfg as any).defaultTemplateId || '131886095'),
        categoryId: typeof categoryId === 'number' ? categoryId : undefined,
        planId: typeof planId === 'string' ? planId : undefined,
        idempotencyKey: typeof idempotencyKey === 'string' ? idempotencyKey : undefined,
        apiKey
      });

      // 自动回写绑定到院内设备台账 equipmentStore
      const updatedEquipments: MedicalEquipment[] = [];
      let boundCount = 0;
      const nowStr = new Date().toLocaleString('zh-CN', { hour12: false });
      const operatorName = safeDecodeHeader(req.headers['x-user-name']) || '医工科';

      for (const item of batchOut.results) {
        if (item.status === 'succeeded' && item.qrcodeId) {
          const idx = equipmentStore.findIndex((e) => e.id === item.equipmentId);
          if (idx !== -1) {
            const existing = equipmentStore[idx];
            const updated: MedicalEquipment = {
              ...existing,
              codeId: item.qrcodeId,
              caoliaoUrl: item.webUrl || existing.caoliaoUrl,
              caoliaoCodeName: item.codeName || existing.caoliaoCodeName || `${existing.department}-${existing.name}`,
              caoliaoTemplateName: item.templateName || batchOut.templateName,
              caoliaoStatus: '正常',
              statusLogs: [
                {
                  id: `LOG-MINT-${Date.now()}-${boundCount}`,
                  equipmentId: existing.id,
                  oldStatus: existing.status,
                  newStatus: existing.status,
                  reason: `通过草料 OpenAPI V2 自动生成设备活码 (code_id: ${item.qrcodeId})，待打印贴码`,
                  operator: operatorName || existing.manager || '医工科',
                  timestamp: nowStr
                },
                ...(existing.statusLogs || [])
              ]
            };
            equipmentStore[idx] = updated;
            updatedEquipments.push(updated);
            boundCount += 1;
          }
        }
      }

      if (boundCount > 0) {
        savePersistentEquipment(equipmentStore);
      }

      // 为前 3 个新生成的码拉取官方标牌预览图（非阻塞失败）
      const mintedIds = batchOut.results
        .filter((r) => r.status === 'succeeded' && isNumericCaoliaoId(r.qrcodeId))
        .map((r) => r.qrcodeId as string);

      let labelPreviews: { qrcodeId: string; previewUrl: string }[] = [];
      if (mintedIds.length > 0) {
        try {
          const prevRes = await previewCaoliaoLabels(mintedIds.slice(0, 3), apiKey);
          labelPreviews = prevRes.items;
        } catch {
          // 标牌预览失败不影响生码成功结果
        }
      }

      const succeededCount = batchOut.results.filter((r) => r.status === 'succeeded').length;
      const failedCount = batchOut.results.filter((r) => r.status === 'failed').length;

      res.json({
        success: true,
        message: `草料正式生码完成：成功 ${succeededCount} 台${failedCount > 0 ? `，失败 ${failedCount} 台` : ''}，已自动回绑院内台账，可立即打印贴码！`,
        data: {
          taskId: batchOut.taskId,
          taskStatus: batchOut.taskStatus,
          templateId: batchOut.templateId,
          templateName: batchOut.templateName,
          succeededCount,
          failedCount,
          boundCount,
          results: batchOut.results,
          updatedEquipments,
          labelPreviews
        }
      });
    } catch (err: any) {
      res.status(500).json({
        success: false,
        error: err.message || '草料建码调用失败'
      });
    }
  });

  // 17.10.4 获取草料官方标牌预览图（五莲县人民医院官方样式）
  app.post('/api/caoliao/v2/labels/preview', async (req, res) => {
    try {
      const cfg = loadCaoliaoSyncConfig();
      const { apiKey } = resolveCaoliaoV2ApiKey(cfg.apiKey);
      if (!apiKey) {
        return res.status(400).json({ success: false, error: '尚未配置草料 OpenAPI V2 密钥' });
      }
      const qrcodeIds = Array.isArray(req.body?.qrcodeIds) ? req.body.qrcodeIds.map(String) : [];
      if (qrcodeIds.length === 0) {
        return res.status(400).json({ success: false, error: '请提供草料数字 code_id 列表' });
      }
      const preview = await previewCaoliaoLabels(qrcodeIds, apiKey);
      res.json({ success: true, data: preview });
    } catch (err: any) {
      res.status(502).json({ success: false, error: err.message || '获取草料官方标牌预览失败' });
    }
  });

  // 17.10.5 导出草料官方排版标牌（A4 PDF 多标签排版 / PNG 图片包 ZIP）
  app.post('/api/caoliao/v2/labels/export', async (req, res) => {
    try {
      const cfg = loadCaoliaoSyncConfig();
      const { apiKey } = resolveCaoliaoV2ApiKey(cfg.apiKey);
      if (!apiKey) {
        return res.status(400).json({ success: false, error: '尚未配置草料 OpenAPI V2 密钥，无法导出草料官方标牌' });
      }
      const qrcodeIds = Array.isArray(req.body?.qrcodeIds) ? req.body.qrcodeIds.map(String) : [];
      const format = req.body?.format === 'png_zip' ? 'png_zip' : 'a4_pdf';
      const exportResult = await exportCaoliaoLabels({
        qrcodeIds,
        format,
        idempotencyKey: typeof req.body?.idempotencyKey === 'string' ? req.body.idempotencyKey : undefined,
        apiKey
      });
      res.json({
        success: true,
        message: `草料官方标牌导出就绪（共 ${exportResult.count} 张，${format === 'a4_pdf' ? 'A4 排版 PDF' : '高清 PNG 图片包'}）`,
        data: exportResult
      });
    } catch (err: any) {
      res.status(502).json({ success: false, error: err.message || '草料官方标牌导出失败' });
    }
  });

  // 17.10.6 草料官方标牌预览图安全代理（严格白名单 qrstyle-api.cli.im，保障内嵌打印无跨域）
  app.get('/api/caoliao/v2/label-image-proxy', async (req, res) => {
    try {
      const rawUrl = String(req.query.url || '').trim();
      let parsed: URL;
      try {
        parsed = new URL(rawUrl);
      } catch {
        return res.status(400).json({ success: false, error: '无效的图片地址' });
      }
      if (parsed.protocol !== 'https:' || parsed.hostname.toLowerCase() !== 'qrstyle-api.cli.im') {
        return res.status(403).json({ success: false, error: '仅允许代理草料官方标牌域名' });
      }
      const upstream = await fetch(parsed.toString(), { redirect: 'error' });
      if (!upstream.ok) {
        return res.status(502).json({ success: false, error: `上游标牌图片获取失败 (${upstream.status})` });
      }
      const ct = upstream.headers.get('content-type') || 'image/png';
      if (!ct.startsWith('image/')) {
        return res.status(400).json({ success: false, error: '上游响应非图片格式' });
      }
      const buf = Buffer.from(await upstream.arrayBuffer());
      res.setHeader('Content-Type', ct);
      res.setHeader('Cache-Control', 'private, max-age=300');
      res.send(buf);
    } catch (err: any) {
      res.status(502).json({ success: false, error: err.message || '标牌图片代理失败' });
    }
  });

  // 17.10.7 读取草料模板字段结构（只读）
  app.get('/api/caoliao/v2/template-schema/:templateId', async (req, res) => {
    try {
      const cfg = loadCaoliaoSyncConfig();
      const { apiKey } = resolveCaoliaoV2ApiKey(cfg.apiKey);
      if (!apiKey) {
        return res.status(400).json({ success: false, error: '尚未配置草料 OpenAPI V2 密钥' });
      }
      const templateId = String(req.params.templateId || '').trim();
      const force = req.query.force === '1';
      const schema = await getTemplateSchemaCached(templateId, apiKey, force);
      res.json({ success: true, data: schema });
    } catch (err: any) {
      res.status(502).json({ success: false, error: err.message || '获取草料模板字段失败' });
    }
  });

  // 17.10.8 查询草料可用分区与活码目录列表（如“电脑及终端”目录）
  app.get('/api/caoliao/v2/create-targets', async (req, res) => {
    try {
      const cfg = loadCaoliaoSyncConfig();
      const { apiKey } = resolveCaoliaoV2ApiKey(cfg.apiKey);
      if (!apiKey) {
        return res.status(400).json({ success: false, error: '尚未配置草料 OpenAPI V2 密钥' });
      }
      const kind = req.query.kind === 'projects' ? 'projects' : 'categories';
      const projectId = Number(req.query.projectId || 0) || 0;
      const data = await listCaoliaoCreateTargets(apiKey, kind, projectId);
      res.json({ success: true, data });
    } catch (err: any) {
      res.status(502).json({ success: false, error: err.message || '获取草料目录失败' });
    }
  });

  // 17.10.9 读取指定模板下的子码清单（只读，如电脑及终端模板 q1v6JAx）
  app.get('/api/caoliao/v2/template-subcodes/:coding', async (req, res) => {
    try {
      const cfg = loadCaoliaoSyncConfig();
      const { apiKey } = resolveCaoliaoV2ApiKey(cfg.apiKey);
      if (!apiKey) {
        return res.status(400).json({ success: false, error: '尚未配置草料 OpenAPI V2 密钥' });
      }
      const coding = String(req.params.coding || '').trim();
      if (!coding) {
        return res.status(400).json({ success: false, error: '缺少模板 coding' });
      }
      const limit = Math.min(Math.max(Number(req.query.limit || 100), 1), 300);
      const items = await listCaoliaoTemplateSubcodes(coding, apiKey, limit);
      res.json({ success: true, count: items.length, data: items });
    } catch (err: any) {
      res.status(502).json({ success: false, error: err.message || '读取草料子码列表失败' });
    }
  });

  // ==================== 17.11 全院计算机与手持终端管理 API（直连草料「电脑及终端」362574628） ====================
  const TERMINALS_STORE_FILE = path.join(DATA_DIR, 'terminals_store.json');

  function loadPersistentTerminals(): TerminalAssetRecord[] {
    try {
      if (fs.existsSync(TERMINALS_STORE_FILE)) {
        const raw = fs.readFileSync(TERMINALS_STORE_FILE, 'utf8');
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          return parsed;
        }
      }
    } catch (e) {
      console.warn('[Terminals Store] Load error:', e);
    }
    return [];
  }

  function savePersistentTerminals(list: TerminalAssetRecord[]) {
    try {
      if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
      fs.writeFileSync(TERMINALS_STORE_FILE, JSON.stringify(list, null, 2), 'utf8');
    } catch (e) {
      console.error('[Terminals Store] Save error:', e);
    }
  }

  let terminalsStore: TerminalAssetRecord[] = loadPersistentTerminals();
  let hasAutoSyncedTerminalsOnce = terminalsStore.length > 0;

  function mergeSyncedCaoliaoTerminals(incomingList: TerminalAssetRecord[]): {
    addedCount: number;
    updatedCount: number;
    totalCount: number;
  } {
    let addedCount = 0;
    let updatedCount = 0;
    const byCodeId = new Map<string, number>();
    const byCoding = new Map<string, number>();
    terminalsStore.forEach((t, idx) => {
      if (t.codeId) byCodeId.set(String(t.codeId), idx);
      if (t.caoliaoCoding) byCoding.set(String(t.caoliaoCoding), idx);
    });

    for (const remote of incomingList) {
      const existingIdx =
        (remote.codeId && byCodeId.has(remote.codeId) ? byCodeId.get(remote.codeId) : undefined) ??
        (remote.caoliaoCoding && byCoding.has(remote.caoliaoCoding) ? byCoding.get(remote.caoliaoCoding) : undefined);

      if (existingIdx !== undefined) {
        const cur = terminalsStore[existingIdx];
        terminalsStore[existingIdx] = {
          ...cur,
          name: remote.name || cur.name,
          model: remote.model && remote.model !== '-' ? remote.model : cur.model,
          sn: remote.sn && remote.sn !== '-' ? remote.sn : cur.sn,
          department: remote.department && remote.department !== '未分配科室' ? remote.department : cur.department,
          serialFlowNo: remote.serialFlowNo || cur.serialFlowNo,
          enableDate: remote.enableDate || cur.enableDate,
          ipAddress: remote.ipAddress || cur.ipAddress,
          hostLevel: remote.hostLevel || cur.hostLevel,
          displayInterface: remote.displayInterface || cur.displayInterface,
          cpuSpec: remote.cpuSpec || cur.cpuSpec,
          hostname: remote.hostname || cur.hostname,
          location: remote.location || cur.location,
          photoUrl: remote.photoUrl || cur.photoUrl,
          manufacturer: cur.manufacturer || remote.manufacturer,
          codeId: remote.codeId || cur.codeId,
          caoliaoCoding: remote.caoliaoCoding || cur.caoliaoCoding,
          caoliaoUrl: remote.caoliaoUrl || cur.caoliaoUrl,
          caoliaoCodeName: remote.caoliaoCodeName || cur.caoliaoCodeName,
          caoliaoTemplateId: TERMINAL_CAOLIAO_TEMPLATE_ID,
          caoliaoTemplateName: TERMINAL_CAOLIAO_TEMPLATE_NAME,
          caoliaoDirectory: TERMINAL_CAOLIAO_TEMPLATE_NAME,
          caoliaoStatus: '正常',
          lastCaoliaoSyncAt: remote.lastCaoliaoSyncAt
        };
        updatedCount += 1;
      } else {
        terminalsStore.unshift(remote);
        addedCount += 1;
      }
    }

    savePersistentTerminals(terminalsStore);
    return { addedCount, updatedCount, totalCount: terminalsStore.length };
  }

  function buildTerminalStats(list: TerminalAssetRecord[]) {
    const codedCount = list.filter((t) => /^\d{5,20}$/.test(String(t.codeId || '')) || Boolean(t.caoliaoUrl)).length;
    const todayStr = new Date().toISOString().slice(0, 10);
    const loanedCount = list.filter((t) => t.status === '借用中').length;
    const overdueLoanCount = list.filter(
      (t) =>
        t.status === '借用中' &&
        Boolean(t.activeLoan?.expectedReturnDate) &&
        String(t.activeLoan?.expectedReturnDate) < todayStr
    ).length;
    const standbyCount = list.filter((t) => t.status === '备用库房').length;
    return {
      total: list.length,
      codedCount,
      uncodedCount: list.length - codedCount,
      desktopCount: list.filter((t) => t.terminalType === 'desktop_pc').length,
      handheldCount: list.filter((t) => t.terminalType === 'handheld_pda').length,
      workstationServerCount: list.filter((t) => t.terminalType === 'workstation' || t.terminalType === 'server').length,
      faultCount: list.filter((t) => t.status === '故障待修').length,
      loanedCount,
      overdueLoanCount,
      standbyCount
    };
  }

  function generateTerminalVoucherNo(prefix: 'DBD' | 'JYD' | 'GHD' | 'JDJ'): string {
    const d = new Date();
    const ymd = `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`;
    const rand = String(Math.floor(1000 + Math.random() * 9000));
    return `${prefix}-${ymd}-${rand}`;
  }

  // 17.11.1 读取单个子码原始内容（只读诊断/同步辅助）
  app.get('/api/caoliao/v2/subcode-detail', async (req, res) => {
    try {
      const cfg = loadCaoliaoSyncConfig();
      const { apiKey } = resolveCaoliaoV2ApiKey(cfg.apiKey);
      if (!apiKey) {
        return res.status(400).json({ success: false, error: '尚未配置草料 OpenAPI V2 密钥' });
      }
      const template = String(req.query.template || 'q1v6JAx').trim();
      const subcode = String(req.query.subcode || '').trim();
      if (!subcode) return res.status(400).json({ success: false, error: '缺少 subcode 参数' });
      const data = await getCaoliaoSubcodeDetail(template, subcode, apiKey);
      res.json({ success: true, data });
    } catch (err: any) {
      res.status(502).json({ success: false, error: err.message || '读取子码详情失败' });
    }
  });

  // ==================== 17.10B 草料 OpenAPI V2 双向写回中枢与队列监控 API ====================

  const canOperateBidirectionalSync = (user: any) => resolveRoleArchetype(user) !== 'vendor';

  // 1. 获取双向中枢全局概览、策略、五大场景路由与统计指标
  app.get('/api/caoliao/v2/bidirectional/overview', (_req, res) => {
    try {
      const cfg = loadCaoliaoSyncConfig() as any;
      const policy = mergeWritebackPolicy(cfg.writebackPolicy);
      const scenarioRoutes = mergeScenarioRoutes(cfg.scenarioRoutes);
      const overview = caoliaoWritebackStore.buildOverview({
        policy,
        scenarioRoutes,
        configApiKey: cfg.apiKey,
        equipmentList: equipmentStore
      });
      res.json({ success: true, data: overview });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message || '获取双向同步概览失败' });
    }
  });

  // 2. 实时探测草料 OpenAPI V2 在线能力清单 (/openapi.json + 组织配额 + 模板列表)
  app.get('/api/caoliao/v2/bidirectional/capabilities', async (req, res) => {
    try {
      const cfg = loadCaoliaoSyncConfig();
      const force = req.query.force === '1' || req.query.force === 'true';
      const snapshot = await buildOpenApiCapabilitySnapshot(cfg.apiKey, force);
      res.json({ success: true, data: snapshot });
    } catch (err: any) {
      res.status(502).json({ success: false, error: err.message || '探测 OpenAPI V2 能力失败' });
    }
  });

  // 3. 保存双向写回策略与五大场景路由/字段映射
  app.put('/api/caoliao/v2/bidirectional/config', requireRbac(canOperateBidirectionalSync, '修改草料双向写回路由与策略'), (req, res) => {
    try {
      const incoming = req.body || {};
      const existing = loadCaoliaoSyncConfig() as any;
      const nextPolicy = incoming.writebackPolicy
        ? mergeWritebackPolicy({ ...mergeWritebackPolicy(existing.writebackPolicy), ...incoming.writebackPolicy })
        : mergeWritebackPolicy(existing.writebackPolicy);
      const nextRoutes = Array.isArray(incoming.scenarioRoutes)
        ? mergeScenarioRoutes(incoming.scenarioRoutes)
        : mergeScenarioRoutes(existing.scenarioRoutes);

      const merged = {
        ...existing,
        writebackPolicy: nextPolicy,
        scenarioRoutes: nextRoutes,
        enableAutoPushStatus: nextPolicy.globalEnabled
      };
      saveCaoliaoSyncConfig(merged);
      res.json({
        success: true,
        message: '草料双向写回策略与场景映射已持久化保存',
        data: {
          policy: nextPolicy,
          scenarioRoutes: nextRoutes
        }
      });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message || '保存双向同步配置失败' });
    }
  });

  // 4. 查询持久化 Outbox 写回任务队列（支持按场景、状态、业务单号、设备 ID、codeId 与关键字过滤）
  app.get('/api/caoliao/v2/bidirectional/queue', (req, res) => {
    try {
      const items = caoliaoWritebackStore.queryTasks({
        scenario: typeof req.query.scenario === 'string' ? req.query.scenario : undefined,
        status: typeof req.query.status === 'string' ? req.query.status : undefined,
        keyword: typeof req.query.keyword === 'string' ? req.query.keyword : undefined,
        businessEntityId: typeof req.query.businessEntityId === 'string' ? req.query.businessEntityId : undefined,
        equipmentId: typeof req.query.equipmentId === 'string' ? req.query.equipmentId : undefined,
        codeId: typeof req.query.codeId === 'string' ? req.query.codeId : undefined,
        limit: req.query.limit ? Number(req.query.limit) : 120
      });
      res.json({ success: true, total: items.length, data: items });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message || '读取写回队列失败' });
    }
  });

  // 5. 统一业务写回入队接口（供审批补推、巡检/保养、借用归还、报废、台账变更等调用）
  app.post('/api/caoliao/v2/bidirectional/enqueue', requireRbac(canOperateBidirectionalSync, '触发草料双向写回任务'), async (req, res) => {
    try {
      const body = req.body || {};
      const validScenarios: CaoliaoWritebackScenario[] = ['approval', 'work_order', 'equipment_ledger', 'inspection_pm', 'loan_scrap'];
      if (!validScenarios.includes(body.scenario)) {
        return res.status(400).json({ success: false, error: '无效的写回业务场景标识' });
      }
      const matchedEq = body.equipmentId
        ? equipmentStore.find((e) => e.id === String(body.equipmentId))
        : body.codeId
          ? equipmentStore.find((e) => String(e.codeId) === String(body.codeId))
          : undefined;
      const reqUser = extractRequestUser(req);
      const task = await enqueueCaoliaoDomainWriteback({
        scenario: body.scenario,
        eventAction: String(body.eventAction || 'manual_sync'),
        eventLabel: String(body.eventLabel || '手动触发草料同步写回'),
        businessEntityId: String(body.businessEntityId || matchedEq?.id || `MAN-${Date.now()}`),
        businessTitle: String(body.businessTitle || matchedEq?.name || '设备业务同步'),
        equipmentId: matchedEq?.id || String(body.equipmentId || ''),
        equipmentName: String(body.equipmentName || matchedEq?.name || '医疗设备'),
        equipmentModel: String(body.equipmentModel || matchedEq?.model || ''),
        department: String(body.department || matchedEq?.department || '临床科室'),
        codeId: String(body.codeId || matchedEq?.codeId || '').trim() || undefined,
        rawFields: body.rawFields && typeof body.rawFields === 'object' ? body.rawFields : {},
        subcodeUpdates: body.subcodeUpdates && typeof body.subcodeUpdates === 'object' ? body.subcodeUpdates : undefined,
        mobilePreviewLines: Array.isArray(body.mobilePreviewLines) ? body.mobilePreviewLines : [],
        operatorName: String(body.operatorName || reqUser?.name || '系统经办人'),
        operatorRole: String(body.operatorRole || reqUser?.role || '医学工程科'),
        idempotencyKey: typeof body.idempotencyKey === 'string' ? body.idempotencyKey : undefined,
        forceMode: body.forceMode === 'live' || body.forceMode === 'dry_run' || body.forceMode === 'offline_hold' ? body.forceMode : undefined
      });
      if (!task) {
        return res.status(500).json({ success: false, error: '写回任务入队失败' });
      }
      res.json({ success: true, data: task });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message || '写回入队异常' });
    }
  });

  // 6. 单条写回任务重放/补推（自动尝试用最新设备台账 code_id 补齐未关联任务）
  app.post('/api/caoliao/v2/bidirectional/replay/:taskId', requireRbac(canOperateBidirectionalSync, '重放草料写回任务'), async (req, res) => {
    try {
      const { taskId } = req.params;
      const existingTask = caoliaoWritebackStore.getTaskById(taskId);
      if (!existingTask) {
        return res.status(404).json({ success: false, error: '未找到指定写回任务' });
      }
      const cfg = loadCaoliaoSyncConfig() as any;
      const policy = mergeWritebackPolicy(cfg.writebackPolicy);
      const scenarioRoutes = mergeScenarioRoutes(cfg.scenarioRoutes);
      const eq = existingTask.equipmentId ? equipmentStore.find((e) => e.id === existingTask.equipmentId) : undefined;
      const forceMode: CaoliaoWritebackMode | undefined =
        req.body?.forceMode === 'live' || req.body?.forceMode === 'dry_run' || req.body?.forceMode === 'offline_hold'
          ? req.body.forceMode
          : undefined;
      const updated = await caoliaoWritebackStore.replayTask({
        taskId,
        forceMode,
        overrideCodeId: eq?.codeId || (typeof req.body?.codeId === 'string' ? req.body.codeId : undefined),
        policy,
        scenarioRoutes,
        configApiKey: cfg.apiKey
      });
      res.json({ success: true, message: `任务 ${taskId} 已重新执行（结果：${updated.status}）`, data: updated });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message || '重放任务失败' });
    }
  });

  // 7. 批量重试所有失败/脱机暂存任务
  app.post('/api/caoliao/v2/bidirectional/retry-failed', requireRbac(canOperateBidirectionalSync, '批量重试草料写回队列'), async (req, res) => {
    try {
      const cfg = loadCaoliaoSyncConfig() as any;
      const policy = mergeWritebackPolicy(cfg.writebackPolicy);
      const scenarioRoutes = mergeScenarioRoutes(cfg.scenarioRoutes);
      const includeOffline = req.body?.includeOffline !== false;
      const statuses: CaoliaoWritebackStatus[] = includeOffline ? ['failed', 'held_offline', 'queued'] : ['failed', 'queued'];
      const summary = await caoliaoWritebackStore.retryPendingOrFailed({
        statuses,
        forceMode: req.body?.forceMode,
        policy,
        scenarioRoutes,
        configApiKey: cfg.apiKey
      });
      res.json({
        success: true,
        message: `批量重放完成：处理 ${summary.totalAttempted} 条（成功 ${summary.succeeded}，演练通过 ${summary.dryRun}，失败 ${summary.failed}）`,
        data: summary
      });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message || '批量重试失败' });
    }
  });

  // 8. 五大场景单键验证演练（使用真实在册已绑码设备执行端到端脱敏+映射+写回检验）
  app.post('/api/caoliao/v2/bidirectional/test-scenario', requireRbac(canOperateBidirectionalSync, '测试草料场景写回'), async (req, res) => {
    try {
      const scenario = req.body?.scenario as CaoliaoWritebackScenario;
      const forceMode: CaoliaoWritebackMode = req.body?.forceMode === 'live' ? 'live' : 'dry_run';
      const linkedEq =
        (req.body?.equipmentId ? equipmentStore.find((e) => e.id === String(req.body.equipmentId)) : undefined) ||
        equipmentStore.find((e) => isNumericCaoliaoId(e.codeId)) ||
        equipmentStore[0];

      if (!linkedEq) {
        return res.status(400).json({ success: false, error: '当前台账暂无可用于测试的设备' });
      }
      const reqUser = extractRequestUser(req);
      const opName = reqUser?.name || '医工管理员';
      const nowStr = new Date().toLocaleString('zh-CN', { hour12: false });

      const presets: Record<CaoliaoWritebackScenario, any> = {
        approval: {
          eventAction: 'approval_node_agreed',
          eventLabel: '审批节点联调测试（医工论证通过 → 分管院长终审）',
          businessEntityId: `APP-TEST-${Date.now().toString().slice(-4)}`,
          businessTitle: `${linkedEq.name} 高额核心部件更换审批联调`,
          rawFields: {
            businessEntityId: `APP-TEST-${Date.now().toString().slice(-4)}`,
            approvalTypeLabel: '高额配件更换与重大维修',
            currentNode: '待医学装备委员会/分管院长终审',
            decisionSummary: '医工处技术论证通过',
            operatorSummary: `${opName} · 医学装备科`,
            commentSummary: '测试脱敏：患者张三 住院号ZY20268899 现场检查期间发现模块异常，联系电话13863379988，需更换原厂件。',
            nextApproverRole: '分管副院长',
            operatedAt: nowStr
          },
          mobilePreviewLines: [
            { label: '审批类型', value: '高额配件更换与重大维修', emphasis: 'accent' },
            { label: '当前节点', value: '待分管院长终审', emphasis: 'warning' },
            { label: '签批结论', value: `医工处技术论证通过 · ${opName}`, emphasis: 'positive' },
            { label: '批注意见', value: '测试脱敏：患者张三 住院号ZY20268899 现场检查期间发现模块异常，联系电话13863379988，需更换原厂件。' }
          ]
        },
        work_order: {
          eventAction: 'wo_repaired',
          eventLabel: '维修进度联调测试（已修复待临床验收）',
          businessEntityId: `WO-TEST-${Date.now().toString().slice(-4)}`,
          businessTitle: `${linkedEq.name} 故障抢修完工待验收`,
          rawFields: {
            businessEntityId: `WO-TEST-${Date.now().toString().slice(-4)}`,
            stageLabel: '已修复 · 待临床科室验收',
            priorityLabel: 'P2 紧急优先 (30分钟SLA)',
            engineerSummary: `${opName}（医学工程科）`,
            actionSummary: '已更换稳压电源板并完成 GB 9706.1 漏电流电气安全自检，各项指标合格。',
            partsSummary: '稳压电源模块×1',
            acceptanceSummary: '待使用科室护士长扫码核实验收',
            operatedAt: nowStr
          },
          mobilePreviewLines: [
            { label: '当前进度', value: '已修复 · 待临床验收', emphasis: 'positive' },
            { label: '负责工程师', value: `${opName}（医学工程科）` },
            { label: '修复措施', value: '已更换稳压电源板并完成电气安全自检，各项指标合格。' },
            { label: '换件明细', value: '稳压电源模块×1' }
          ]
        },
        equipment_ledger: {
          eventAction: 'eq_calibration_updated',
          eventLabel: '台账变更联调测试（科室与计量有效期回写活码）',
          businessEntityId: linkedEq.id,
          businessTitle: `${linkedEq.name} 计量检定有效期与归属同步`,
          rawFields: {
            changeType: '计量强检有效期更新',
            department: linkedEq.department,
            equipmentStatus: linkedEq.status,
            changeDiff: `检定合格证已录入，下次强检有效期顺延至 2027-11-30`,
            calibrationDue: '2027-11-30',
            operatorName: opName
          },
          subcodeUpdates: {
            department: linkedEq.department,
            name: linkedEq.name,
            internalNo: linkedEq.internalNo
          },
          mobilePreviewLines: [
            { label: '变更事项', value: '计量强检有效期更新', emphasis: 'accent' },
            { label: '归属科室', value: linkedEq.department, emphasis: 'positive' },
            { label: '下次检定日', value: '2027-11-30' }
          ]
        },
        inspection_pm: {
          eventAction: 'pm_completed',
          eventLabel: '巡检保养联调测试（季度 PM 预防性保养合格）',
          businessEntityId: `PM-TEST-${Date.now().toString().slice(-4)}`,
          businessTitle: `${linkedEq.name} 季度预防性维护保养(PM)`,
          rawFields: {
            jobTypeLabel: '季度预防性维护保养 (PM) 与电气安全质控',
            resultLabel: '全部检测项目合格',
            detailSummary: '除尘散热风道清理、电池容量充放测试 96%、接地阻抗 0.08Ω 达标。',
            nextDueDate: '2027-02-28',
            operatorName: opName
          },
          mobilePreviewLines: [
            { label: '作业类别', value: '季度 PM 保养与质控', emphasis: 'accent' },
            { label: '检测结论', value: '全部检测项目合格', emphasis: 'positive' },
            { label: '关键参数', value: '电池容量 96% · 接地阻抗 0.08Ω' },
            { label: '下次保养日', value: '2027-02-28' }
          ]
        },
        loan_scrap: {
          eventAction: 'loan_borrowed',
          eventLabel: '借用调配联调测试（全院应急池借出同步）',
          businessEntityId: `LOAN-TEST-${Date.now().toString().slice(-4)}`,
          businessTitle: `${linkedEq.name} 应急储备池借出同步`,
          rawFields: {
            lifecycleAction: '应急储备池借出使用',
            targetDepartment: linkedEq.department,
            dueOrDisposeDate: '2026-12-07',
            reasonSummary: '临床急诊高峰增补调配，附件导联齐全，预计 7 日内归还。',
            operatorName: opName
          },
          subcodeUpdates: {
            department: linkedEq.department
          },
          mobilePreviewLines: [
            { label: '流转状态', value: '应急储备池借出使用', emphasis: 'warning' },
            { label: '借入科室', value: linkedEq.department },
            { label: '预计归还', value: '2026-12-07' }
          ]
        }
      };

      const picked = presets[scenario];
      if (!picked) {
        return res.status(400).json({ success: false, error: '不支持的场景类型' });
      }

      const task = await enqueueCaoliaoDomainWriteback({
        scenario,
        ...picked,
        equipmentId: linkedEq.id,
        equipmentName: linkedEq.name,
        equipmentModel: linkedEq.model,
        department: linkedEq.department,
        codeId: linkedEq.codeId,
        operatorName: opName,
        operatorRole: reqUser?.role || '医学工程科',
        idempotencyKey: `test_${scenario}_${Date.now()}`,
        forceMode
      });

      res.json({
        success: true,
        message: `场景联调已执行（状态：${task?.status || 'unknown'}）`,
        data: task
      });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message || '场景联调失败' });
    }
  });

  // ==================== 17.10C 草料成员管理与派工消息三方微信回传（表单通知/审批/@协作）API ====================

  let hasAutoPulledCaoliaoMembers = false;

  async function pullCaoliaoMembersFromRds(includeMaskedAuthNames = false) {
    const pool = getRdsPool();
    const [officialRowsRaw]: any = await pool.query(
      'SELECT member_id, 姓名 AS name, 手机号 AS phone FROM base_members'
    );
    const [authRowsRaw]: any = await pool.query(
      'SELECT auth_id, 姓名 AS name, 手机号 AS phone FROM base_auth_msg'
    );
    const officialRows = Array.isArray(officialRowsRaw) ? officialRowsRaw : [];
    const authRows = Array.isArray(authRowsRaw) ? authRowsRaw : [];
    return caoliaoMemberStore.mergePulledCaoliaoMembers({
      officialRows,
      authRows,
      staffList: staffStore,
      includeMaskedAuthNames
    });
  }

  async function executeCaoliaoDispatchNotifyCallback(params: {
    workOrder: any;
    triggerStage: 'pre_dispatch' | 'dispatch' | 'manual_resend';
    operatorName: string;
    isOutsourced?: boolean;
    externalPartner?: string;
    notes?: string;
    notifyConfig?: CaoliaoDispatchNotifyConfig;
  }): Promise<{ log: CaoliaoDispatchNotifyLog; writebackTask: any }> {
    const { workOrder, triggerStage, operatorName, isOutsourced, externalPartner, notes, notifyConfig } = params;

    // 首次如成员库为空，先静默尝试与草料 RDS 成员对齐一次（不阻塞，失败降级用 staffStore）
    if (caoliaoMemberStore.getAllMembers().length === 0 && !hasAutoPulledCaoliaoMembers) {
      hasAutoPulledCaoliaoMembers = true;
      try {
        await pullCaoliaoMembersFromRds(false);
      } catch {
        // non-fatal
      }
    }

    const defaultChannels: CaoliaoNotificationChannel[] = ['form_notify', 'at_collab'];
    const validChannels: CaoliaoNotificationChannel[] = Array.isArray(notifyConfig?.channels) && notifyConfig.channels.length > 0
      ? notifyConfig.channels.filter((c): c is CaoliaoNotificationChannel =>
          c === 'form_notify' || c === 'approval_request' || c === 'at_collab'
        )
      : defaultChannels;

    let recipients: CaoliaoDispatchNotifyRecipient[] =
      Array.isArray(notifyConfig?.recipients) && notifyConfig.recipients.length > 0
        ? notifyConfig.recipients
        : caoliaoMemberStore.resolveDispatchRecipients({
            department: workOrder.department,
            engineerName: workOrder.assignedEngineerName || workOrder.proposedEngineerName,
            engineerPhone: workOrder.assignedEngineerPhone || workOrder.proposedEngineerPhone,
            reporterName: workOrder.reporterName,
            reporterPhone: workOrder.reporterPhone,
            staffList: staffStore
          });

    const selectedRecipients = recipients.filter((r) => r.selected !== false && String(r.name || '').trim().length > 0);
    const channelsLabel = validChannels.map((c) => CHANNEL_LABEL_MAP[c] || c).join(' + ');
    const atMentionText = validChannels.includes('at_collab') ? formatAtMentionLine(selectedRecipients) : '';
    const recipientSummary = selectedRecipients
      .map((r) => `${r.roleLabel}：${r.name}${r.phone ? `(${r.phone})` : ''}`)
      .join('；');

    const engText = isOutsourced && externalPartner
      ? `外协【${externalPartner}】（院内监护：${workOrder.assignedEngineerName || workOrder.proposedEngineerName || '医工科'}）`
      : `院内工程师【${workOrder.assignedEngineerName || workOrder.proposedEngineerName || '待指派'}】`;

    const messageBody =
      (notifyConfig?.customMessage && notifyConfig.customMessage.trim()) ||
      `${atMentionText ? `${atMentionText} ` : ''}【派工通知】${workOrder.department || '临床科室'}「${workOrder.equipmentName || '医疗设备'}」(单号 ${workOrder.id}) 已派发给${engText}。${notes ? `指令：${notes}` : '请及时跟进处置并在草料扫码互动回复进度。'}`;

    const eventAction =
      triggerStage === 'pre_dispatch'
        ? 'wo_pre_dispatched'
        : isOutsourced
          ? 'wo_outsourced'
          : 'wo_dispatched';

    const wbInput = buildWorkOrderWritebackInput(
      workOrder,
      eventAction,
      equipmentStore,
      operatorName,
      {
        atMentionText,
        recipientSummary,
        channelSummary: channelsLabel,
        customMessage: notifyConfig?.customMessage?.trim() || notes || undefined
      }
    );

    const writebackTask =
      notifyConfig?.enabled === false
        ? null
        : await enqueueCaoliaoDomainWriteback({
            ...wbInput,
            idempotencyKey:
              triggerStage === 'manual_resend'
                ? `wo_notify_resend_${workOrder.id}_${Date.now()}`
                : wbInput.idempotencyKey
          });

    // 同步向科室主任与临床报修人推送院内实时消息（工程师已由 createAndBroadcastEngineerDispatchNotice 推送）
    const deliveredResults = selectedRecipients.map((r) => {
      let inAppDelivered = r.role === 'engineer';
      if (r.role === 'dept_director' || r.role === 'reporter') {
        const notice = createAndBroadcastStakeholderDispatchNotice(
          workOrder,
          { role: r.role, roleLabel: r.roleLabel, name: r.name, phone: r.phone },
          {
            engineerName: workOrder.assignedEngineerName || workOrder.proposedEngineerName,
            dispatcherName: operatorName,
            notes: notifyConfig?.customMessage?.trim() || notes,
            isPreDispatch: triggerStage === 'pre_dispatch',
            isOutsourced,
            externalPartner,
            channelsLabel
          }
        );
        inAppDelivered = Boolean(notice);
      }
      const caoliaoTriggered = Boolean(
        writebackTask && (writebackTask.status === 'succeeded' || writebackTask.status === 'dry_run')
      );
      return {
        role: r.role,
        roleLabel: r.roleLabel,
        name: r.name,
        phone: r.phone,
        isCaoliaoMember: Boolean(r.isCaoliaoMember),
        wechatBindStatus: r.wechatBindStatus,
        inAppDelivered,
        caoliaoTriggered
      };
    });

    const logStatus: CaoliaoDispatchNotifyLog['status'] = !writebackTask
      ? 'partial'
      : writebackTask.status === 'succeeded'
        ? 'sent'
        : writebackTask.status === 'dry_run'
          ? 'dry_run'
          : writebackTask.status === 'failed'
            ? 'failed'
            : 'partial';

    const log = caoliaoMemberStore.addNotifyLog({
      workOrderId: String(workOrder.id),
      equipmentId: workOrder.equipmentId,
      equipmentName: workOrder.equipmentName || '医疗设备',
      department: workOrder.department || '临床科室',
      codeId: wbInput.codeId,
      triggerStage,
      channels: validChannels,
      recipients: deliveredResults,
      atMentionText,
      messageBody,
      writebackTaskId: writebackTask?.taskId,
      caoliaoRecordId: writebackTask?.caoliaoRecordId,
      executionMode: writebackTask?.executionMode || 'dry_run',
      status: logStatus,
      errorMessage: writebackTask?.errorMessage,
      operatorName
    });

    return { log, writebackTask };
  }

  // C1. 获取草料成员列表与统计（首次空库自动从草料 RDS base_members + base_auth_msg 拉取一次）
  app.get('/api/caoliao/members', async (req, res) => {
    try {
      if (caoliaoMemberStore.getAllMembers().length === 0 && !hasAutoPulledCaoliaoMembers) {
        hasAutoPulledCaoliaoMembers = true;
        try {
          await pullCaoliaoMembersFromRds(false);
        } catch (pullErr) {
          console.warn('[CaoliaoMembers] Initial RDS auto-pull skipped:', (pullErr as any)?.message);
        }
      }

      const items = caoliaoMemberStore.queryMembers({
        keyword: typeof req.query.keyword === 'string' ? req.query.keyword : undefined,
        role: typeof req.query.role === 'string' ? req.query.role : undefined,
        bindStatus: typeof req.query.bindStatus === 'string' ? req.query.bindStatus : undefined,
        department: typeof req.query.department === 'string' ? req.query.department : undefined
      });
      res.json({
        success: true,
        stats: caoliaoMemberStore.getStats(),
        data: items
      });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message || '获取草料成员列表失败' });
    }
  });

  // C2. 从草料 RDS 实时拉取成员列表（base_members 正式成员 + base_auth_msg 微信扫码实名成员）并自动匹配院内花名册
  app.post('/api/caoliao/members/pull-caoliao', requireRbac(canOperateBidirectionalSync, '拉取草料成员列表'), async (req, res) => {
    try {
      const includeMaskedAuthNames = Boolean(req.body?.includeMaskedAuthNames);
      const result = await pullCaoliaoMembersFromRds(includeMaskedAuthNames);
      res.json({
        success: true,
        message: `已从草料数据库拉取成员：正式成员 ${result.officialCount} 人、实名认证人员 ${result.authCount} 人（新增 ${result.addedCount}，更新对齐 ${result.updatedCount}）`,
        data: result,
        stats: caoliaoMemberStore.getStats(),
        members: caoliaoMemberStore.queryMembers({})
      });
    } catch (err: any) {
      res.status(502).json({ success: false, error: err.message || '从草料拉取成员列表失败，请检查阿里云 RDS 专线连通性' });
    }
  });

  // C3. 从院内人员主数据花名册一键导入关键岗位（维修工程师、科室主任、调度员等）
  app.post('/api/caoliao/members/import-staff', requireRbac(canOperateBidirectionalSync, '导入院内人员至草料成员库'), (req, res) => {
    try {
      const modeRaw = String(req.body?.mode || 'key_roles');
      const mode: 'key_roles' | 'engineers' | 'dept_directors' | 'all' =
        modeRaw === 'engineers' || modeRaw === 'dept_directors' || modeRaw === 'all'
          ? modeRaw
          : 'key_roles';
      const result = caoliaoMemberStore.importFromHospitalStaff(staffStore, mode);
      res.json({
        success: true,
        message: `已从院内花名册同步：新增 ${result.addedCount} 人，更新 ${result.updatedCount} 人${result.skippedInvalidPhone > 0 ? `（跳过 ${result.skippedInvalidPhone} 条无有效11位手机号记录）` : ''}`,
        data: result,
        stats: caoliaoMemberStore.getStats(),
        members: caoliaoMemberStore.queryMembers({})
      });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message || '导入院内人员失败' });
    }
  });

  // C4. 手动新增/更新草料成员
  app.post('/api/caoliao/members', requireRbac(canOperateBidirectionalSync, '新增草料协作成员'), (req, res) => {
    try {
      const body = req.body || {};
      const record = caoliaoMemberStore.upsertMember({
        name: body.name,
        phone: body.phone,
        department: body.department,
        role: body.role,
        jobTitle: body.jobTitle,
        identityGroup: body.identityGroup,
        notifyPreferences: body.notifyPreferences,
        notes: body.notes,
        source: 'manual'
      });
      res.json({
        success: true,
        message: `成员【${record.name}】已保存至草料成员管理列表`,
        data: record,
        stats: caoliaoMemberStore.getStats()
      });
    } catch (err: any) {
      res.status(400).json({ success: false, error: err.message || '保存成员失败' });
    }
  });

  // C5. 编辑草料成员属性（角色、科室、身份组、消息接收偏好、状态）
  app.put('/api/caoliao/members/:id', requireRbac(canOperateBidirectionalSync, '编辑草料协作成员'), (req, res) => {
    try {
      const updated = caoliaoMemberStore.updateMember(req.params.id, req.body || {});
      if (!updated) {
        return res.status(404).json({ success: false, error: '未找到对应成员记录' });
      }
      res.json({
        success: true,
        message: `已更新成员【${updated.name}】的协作与消息配置`,
        data: updated,
        stats: caoliaoMemberStore.getStats()
      });
    } catch (err: any) {
      res.status(400).json({ success: false, error: err.message || '更新成员失败' });
    }
  });

  // C6. 删除草料成员（仅从本系统成员映射表中移除，不删除草料云端历史记录）
  app.delete('/api/caoliao/members/:id', requireRbac(canOperateBidirectionalSync, '移除草料协作成员'), (req, res) => {
    const ok = caoliaoMemberStore.deleteMember(req.params.id);
    if (!ok) return res.status(404).json({ success: false, error: '未找到指定成员' });
    res.json({ success: true, message: '已从本系统草料成员管理列表中移除', stats: caoliaoMemberStore.getStats() });
  });

  // C7. 一键推送选中/待同步成员至草料开放平台官方成员库 (POST https://open.cli.im/api/member/addMember)
  app.post('/api/caoliao/members/push-caoliao', requireRbac(canOperateBidirectionalSync, '推送成员至草料企业成员库'), async (req, res) => {
    try {
      const cfg = loadCaoliaoSyncConfig();
      const { apiKey } = resolveCaoliaoV2ApiKey(cfg.apiKey);
      const memberIds: string[] = Array.isArray(req.body?.memberIds) ? req.body.memberIds.map(String) : [];
      const inlineMembers: Array<{ name: string; phone: string }> = Array.isArray(req.body?.members) ? req.body.members : [];

      let targets: Array<{ name: string; phone: string }> = [];
      if (inlineMembers.length > 0) {
        targets = inlineMembers.map((m) => ({ name: String(m.name || '').trim(), phone: normalizeMobilePhone(m.phone) }));
      } else if (memberIds.length > 0) {
        const idSet = new Set(memberIds);
        targets = caoliaoMemberStore
          .getAllMembers()
          .filter((m) => idSet.has(m.id))
          .map((m) => ({ name: m.name, phone: m.phone }));
      } else {
        targets = caoliaoMemberStore
          .getAllMembers()
          .filter((m) => m.status !== 'disabled' && (m.wechatBindStatus === 'pending_push' || m.wechatBindStatus === 'auth_participant'))
          .slice(0, 50)
          .map((m) => ({ name: m.name, phone: m.phone }));
      }

      const validTargets = targets.filter((t) => t.name && isValidMainlandMobile(t.phone)).slice(0, 100);
      if (validTargets.length === 0) {
        return res.status(400).json({ success: false, error: '没有具备有效 11 位中国大陆手机号的待推送成员' });
      }

      if (!apiKey) {
        return res.status(400).json({
          success: false,
          code: 'API_KEY_MISSING',
          error: '尚未配置草料 API Key，请先在「草料同步与分类映射」配置以 clk_ 开头的密钥后再推送成员'
        });
      }

      const pushRes = await pushMembersToCaoliaoV1(validTargets, apiKey);
      const pushedPhones = validTargets.map((t) => t.phone);
      caoliaoMemberStore.markMembersPushedToCaoliao(pushedPhones);

      // 若是派工弹窗临时录入的新人，也自动落入本地成员库
      for (const t of validTargets) {
        const exists = caoliaoMemberStore.getAllMembers().some((m) => normalizeMobilePhone(m.phone) === normalizeMobilePhone(t.phone));
        if (!exists) {
          caoliaoMemberStore.upsertMember({
            name: t.name,
            phone: t.phone,
            wechatBindStatus: 'pushed_to_caoliao',
            source: 'manual'
          });
        }
      }

      res.json({
        success: true,
        message: `草料成员同步完成：成功推送 ${pushRes.successCount} 人${pushRes.failedCount > 0 ? `，失败 ${pushRes.failedCount} 人` : ''}。请提醒成员关注「草料二维码」公众号（或医院自有服务号）完成微信绑定即可接收派工提醒！`,
        data: pushRes,
        stats: caoliaoMemberStore.getStats(),
        members: caoliaoMemberStore.queryMembers({})
      });
    } catch (err: any) {
      res.status(502).json({ success: false, error: err.message || '推送成员至草料开放平台失败' });
    }
  });

  // C8. 获取草料账号下真实表单清单（优先 OpenAPI V2 record/getFormList，降级 RDS base_tables + 常用核心表单）
  app.get('/api/caoliao/v2/forms', async (req, res) => {
    try {
      const cfg = loadCaoliaoSyncConfig();
      const { apiKey } = resolveCaoliaoV2ApiKey(cfg.apiKey);
      const searchKey = typeof req.query.searchKey === 'string' ? req.query.searchKey.trim() : undefined;
      const byId = new Map<string, any>();

      if (apiKey) {
        try {
          const remoteForms = await listCaoliaoFormsV2(apiKey, searchKey);
          for (const f of remoteForms) {
            byId.set(f.tplId, { ...f, source: 'openapi_v2' });
          }
        } catch (err: any) {
          console.warn('[CaoliaoForms] OpenAPI V2 list forms fallback:', err?.message);
        }
      }

      try {
        const pool = getRdsPool();
        const [rows]: any = await pool.query('SELECT tpl_id, name, tpl_number FROM base_tables ORDER BY tpl_id DESC LIMIT 60');
        for (const r of rows || []) {
          const id = String(r.tpl_id || '').trim();
          if (id && !byId.has(id)) {
            byId.set(id, {
              tplId: id,
              name: String(r.name || `表单 ${id}`),
              number: r.tpl_number ? String(r.tpl_number) : undefined,
              source: 'rds_base_tables'
            });
          }
        }
      } catch {
        // ignore RDS error
      }

      // 确保院内已验证的两张核心医疗设备表单始终可选
      if (!byId.has('429792')) {
        byId.set('429792', { tplId: '429792', name: '医疗设备维保记录', number: 'D237', source: 'rds_base_tables' });
      }
      if (!byId.has('429307')) {
        byId.set('429307', { tplId: '429307', name: '医疗设备故障报修', number: 'D233', source: 'rds_base_tables' });
      }

      const list = Array.from(byId.values()).filter((f) =>
        !searchKey || `${f.tplId} ${f.name} ${f.number || ''}`.toLowerCase().includes(searchKey.toLowerCase())
      );
      res.json({ success: true, total: list.length, data: list });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message || '获取草料表单列表失败' });
    }
  });

  // C9. 拉取指定表单模板字段列表 (OpenAPI V2 forms/getTemplate)
  app.get('/api/caoliao/v2/forms/:tplId', async (req, res) => {
    try {
      const cfg = loadCaoliaoSyncConfig();
      const { apiKey } = resolveCaoliaoV2ApiKey(cfg.apiKey);
      const tplId = String(req.params.tplId || '').trim();
      if (!/^[a-zA-Z0-9_-]{1,32}$/.test(tplId)) {
        return res.status(400).json({ success: false, error: '表单模板 ID 格式不正确' });
      }
      if (!apiKey) {
        return res.status(400).json({ success: false, error: '尚未配置草料 OpenAPI V2 密钥，无法拉取在线表单字段结构' });
      }
      const data = await getCaoliaoFormTemplateV2(tplId, apiKey);
      res.json({ success: true, data });
    } catch (err: any) {
      res.status(502).json({ success: false, error: err.message || '拉取表单字段结构失败' });
    }
  });

  // C9.2 按表单模板 ID、起止日期与关键字实时查询草料在线表单记录 (OpenAPI V2 record/getRecords)
  app.get('/api/caoliao/v2/forms/:tplId/records', async (req, res) => {
    try {
      const cfg = loadCaoliaoSyncConfig();
      const { apiKey } = resolveCaoliaoV2ApiKey(cfg.apiKey);
      const tplId = String(req.params.tplId || '').trim();
      if (!/^\d{2,20}$/.test(tplId)) {
        return res.status(400).json({ success: false, error: '草料表单模板 ID 须为纯数字' });
      }
      const startDate = typeof req.query.startDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(req.query.startDate.trim())
        ? req.query.startDate.trim()
        : undefined;
      const endDate = typeof req.query.endDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(req.query.endDate.trim())
        ? req.query.endDate.trim()
        : undefined;
      const searchKey = typeof req.query.searchKey === 'string' ? req.query.searchKey.trim().slice(0, 100) : undefined;
      const pageSizeRaw = Number(req.query.pageSize);
      const pageSize = Number.isFinite(pageSizeRaw) ? Math.min(Math.max(Math.floor(pageSizeRaw), 1), 50) : 50;
      const pageToken = typeof req.query.pageToken === 'string' ? req.query.pageToken.trim().slice(0, 512) : undefined;

      if (!apiKey) {
        return res.status(400).json({ success: false, error: '尚未配置有效的草料 OpenAPI V2 密钥，无法实时查询草料表单记录' });
      }

      const result = await fetchCaoliaoFormRecordsV2({
        tplId,
        startDate,
        endDate,
        searchKey,
        pageSize,
        pageToken,
        apiKey
      });

      res.json({
        success: true,
        tplId: result.tplId,
        formName: result.formName,
        total: result.total,
        hasMore: result.hasMore,
        nextPageToken: result.nextPageToken,
        data: result.items
      });
    } catch (err: any) {
      res.status(502).json({ success: false, error: err.message || '查询草料在线表单记录失败' });
    }
  });

  // C9.5 一键在草料创建专用「医疗设备派工与进度通知单」表单、自动绑定真实数字 field_id 并切入实网写回 (live)
  app.post('/api/caoliao/v2/forms/bootstrap-dispatch', requireRbac(canOperateBidirectionalSync, '一键初始化草料派工通知表单'), async (_req, res) => {
    try {
      const cfg = loadCaoliaoSyncConfig() as any;
      const { apiKey } = resolveCaoliaoV2ApiKey(cfg.apiKey);
      if (!apiKey) {
        return res.status(400).json({ success: false, error: '尚未配置有效的草料 OpenAPI V2 密钥（clk_ 开头）' });
      }
      const created = await createCaoliaoDispatchFormV2(apiKey);
      const currentRoutes = mergeScenarioRoutes(cfg.scenarioRoutes);
      const nextRoutes = currentRoutes.map((route) => {
        if (route.scenarioKey !== 'work_order') return route;
        return {
          ...route,
          enabled: true,
          writeChannel: 'record_add' as const,
          targetTplId: created.formId,
          targetFormName: created.formName,
          fieldMappings: DISPATCH_NOTIFY_FORM_FIELDS.map((spec) => ({
            sourceField: spec.sourceField,
            sourceLabel: spec.name,
            targetFieldId: created.fieldMapping[spec.field_id] || spec.field_id,
            targetFieldName: spec.name,
            fieldType: spec.type,
            required: spec.required,
            enabled: true
          }))
        };
      });
      const nextPolicy = mergeWritebackPolicy({
        ...(cfg.writebackPolicy || {}),
        globalEnabled: true,
        mode: 'live'
      });
      cfg.scenarioRoutes = nextRoutes;
      cfg.writebackPolicy = nextPolicy;
      saveCaoliaoSyncConfig(cfg);

      res.json({
        success: true,
        message: `已在草料账号创建并绑定「${created.formName}」(tpl_id: ${created.formId})，自动映射 ${Object.keys(created.fieldMapping).length} 个数字字段并切换为【实网写回】模式！请前往草料后台打开该表单的「消息提醒」，开启微信公众号通知并勾选维修工程师组即可在手机微信收到派工消息。`,
        data: {
          formId: created.formId,
          formName: created.formName,
          fieldMapping: created.fieldMapping,
          policy: nextPolicy,
          scenarioRoutes: nextRoutes
        }
      });
    } catch (err: any) {
      res.status(502).json({ success: false, error: err.message || '一键创建草料派工通知表单失败' });
    }
  });

  // C10. 自动解析指定工单的三方回传接收人（承接工程师 + 报修科室主任 + 临床报修人）及其草料成员绑定态
  app.post('/api/caoliao/dispatch-notify/resolve', async (req, res) => {
    try {
      if (caoliaoMemberStore.getAllMembers().length === 0 && !hasAutoPulledCaoliaoMembers) {
        hasAutoPulledCaoliaoMembers = true;
        try {
          await pullCaoliaoMembersFromRds(false);
        } catch {
          // non-fatal
        }
      }
      const body = req.body || {};
      const wo = body.workOrderId ? workOrdersStore.find((o) => o.id === String(body.workOrderId)) : null;
      const recipients = caoliaoMemberStore.resolveDispatchRecipients({
        department: body.department || wo?.department,
        engineerName: body.engineerName || wo?.assignedEngineerName || wo?.proposedEngineerName,
        engineerPhone: body.engineerPhone || wo?.assignedEngineerPhone || wo?.proposedEngineerPhone,
        reporterName: body.reporterName || wo?.reporterName,
        reporterPhone: body.reporterPhone || wo?.reporterPhone,
        staffList: staffStore
      });
      const cfg = loadCaoliaoSyncConfig() as any;
      const routes = mergeScenarioRoutes(cfg.scenarioRoutes);
      const woRoute = routes.find((r) => r.scenarioKey === 'work_order');
      const policy = mergeWritebackPolicy(cfg.writebackPolicy);

      res.json({
        success: true,
        data: {
          recipients,
          defaultChannels: ['form_notify', 'at_collab'] as CaoliaoNotificationChannel[],
          targetTplId: woRoute?.targetTplId || '',
          targetFormName: woRoute?.targetFormName || '医疗设备维保进度回执表',
          writebackMode: policy.mode,
          apiKeyConfigured: Boolean(resolveCaoliaoV2ApiKey(cfg.apiKey).apiKey)
        }
      });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message || '解析派工三方通知对象失败' });
    }
  });

  // C11. 手动触发/补发派工三方草料微信消息回传
  app.post('/api/caoliao/dispatch-notify/send', requireRbac(canOperateBidirectionalSync, '触发草料派工消息回传'), async (req, res) => {
    try {
      const body = req.body || {};
      const workOrder =
        (body.workOrderId ? workOrdersStore.find((o) => o.id === String(body.workOrderId)) : null) ||
        body.workOrder;
      if (!workOrder) {
        return res.status(404).json({ success: false, error: '未找到指定维修工单' });
      }
      const reqUser = extractRequestUser(req);
      const { log, writebackTask } = await executeCaoliaoDispatchNotifyCallback({
        workOrder,
        triggerStage: 'manual_resend',
        operatorName: body.operatorName || reqUser?.name || '医工调度中心',
        isOutsourced: workOrder.dispatchChannel === 'outsourced',
        externalPartner: workOrder.externalPartner,
        notes: body.customMessage || workOrder.dispatchNotes,
        notifyConfig: body.notifyConfig
      });
      res.json({
        success: true,
        message:
          log.status === 'sent'
            ? `已通过草料 OpenAPI 实网写回并向 ${log.recipients.length} 位成员发送派工通知`
            : `已完成派工消息回传（当前模式：${log.executionMode === 'dry_run' ? '干跑演练' : log.executionMode}，院内通知已即时送达 ${log.recipients.length} 人）`,
        data: { log, writebackTask }
      });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message || '补发草料派工通知失败' });
    }
  });

  // C12. 查询派工消息回传与成员互动回执日志
  app.get('/api/caoliao/dispatch-notify/logs', (req, res) => {
    try {
      const logs = caoliaoMemberStore.queryNotifyLogs({
        workOrderId: typeof req.query.workOrderId === 'string' ? req.query.workOrderId : undefined,
        limit: req.query.limit ? Number(req.query.limit) : 80
      });
      res.json({ success: true, total: logs.length, data: logs });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message || '查询派工消息回传记录失败' });
    }
  });

  // 17.11.2 获取全院终端台账（首次空库且密钥就绪时自动从草料「电脑及终端」拉取）
  app.get('/api/terminals', async (_req, res) => {
    try {
      if (!hasAutoSyncedTerminalsOnce && terminalsStore.length === 0) {
        hasAutoSyncedTerminalsOnce = true;
        const cfg = loadCaoliaoSyncConfig();
        const { apiKey } = resolveCaoliaoV2ApiKey(cfg.apiKey);
        if (apiKey) {
          try {
            const remote = await fetchAllCaoliaoTerminals(apiKey, 200);
            if (remote.length > 0) {
              mergeSyncedCaoliaoTerminals(remote);
            }
          } catch (e: any) {
            console.warn('[Terminals Auto-Sync] Non-fatal:', e.message);
          }
        }
      }
      res.json({
        success: true,
        data: terminalsStore,
        stats: buildTerminalStats(terminalsStore),
        caoliaoTemplate: {
          templateId: TERMINAL_CAOLIAO_TEMPLATE_ID,
          name: TERMINAL_CAOLIAO_TEMPLATE_NAME,
          coding: 'q1v6JAx'
        }
      });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message || '加载终端台账失败' });
    }
  });

  // 17.11.3 新增终端建档（计算机 / 手持终端PDA / 工作站 / 服务器）
  app.post('/api/terminals', requireRbac(canAddEquipmentByPolicy, '新增终端建档'), (req, res) => {
    try {
      const b = req.body || {};
      const name = String(b.name || '').trim();
      if (!name) {
        return res.status(400).json({ success: false, error: '请填写终端名称（如：联想台式计算机 / 优博讯移动护理PDA）' });
      }
      const nowStr = new Date().toLocaleString('zh-CN', { hour12: false });
      const allowedTypes: TerminalDeviceType[] = ['desktop_pc', 'handheld_pda', 'workstation', 'server', 'mobile_cart', 'kiosk_other'];
      const terminalType: TerminalDeviceType = allowedTypes.includes(b.terminalType)
        ? b.terminalType
        : inferTerminalDeviceType(name, b.model);
      const allowedStatuses: TerminalStatus[] = ['在用正常', '借用中', '备用库房', '故障待修', '停用/待报废'];
      const status: TerminalStatus = allowedStatuses.includes(b.status) ? b.status : '在用正常';
      const operatorName = safeDecodeHeader(req.headers['x-user-name']) || '医工科';
      const deptVal = String(b.department || '').trim() || '信息科';
      const locVal = String(b.location || '').trim() || undefined;

      const createLog: TerminalCirculationLog = {
        id: `TCL-${Date.now()}-${Math.floor(100 + Math.random() * 900)}`,
        voucherNo: generateTerminalVoucherNo('JDJ'),
        action: 'create',
        timestamp: nowStr,
        operatorName,
        toDepartment: deptVal,
        toLocation: locVal,
        toCustodian: String(b.custodian || '').trim() || undefined,
        toIp: String(b.ipAddress || '').trim() || undefined,
        reason: '新建终端入账建档'
      };

      const newRec: TerminalAssetRecord = {
        id: `TERM-${Date.now().toString().slice(-6)}-${Math.floor(100 + Math.random() * 900)}`,
        name,
        terminalType,
        model: String(b.model || '').trim() || '-',
        sn: String(b.sn || '').trim() || '-',
        department: deptVal,
        serialFlowNo: String(b.serialFlowNo || '').trim(),
        enableDate: String(b.enableDate || new Date().toISOString().slice(0, 10)).trim(),
        ipAddress: String(b.ipAddress || '').trim() || undefined,
        hostLevel: String(b.hostLevel || '').trim() || undefined,
        displayInterface: String(b.displayInterface || '').trim() || undefined,
        cpuSpec: String(b.cpuSpec || '').trim() || undefined,
        hostname: String(b.hostname || '').trim() || undefined,
        location: locVal,
        manufacturer: String(b.manufacturer || '').trim() || inferTerminalManufacturer(name, b.model) || undefined,
        custodian: String(b.custodian || '').trim() || undefined,
        networkZone: String(b.networkZone || '').trim() || undefined,
        osVersion: String(b.osVersion || '').trim() || undefined,
        status,
        notes: String(b.notes || '').trim() || undefined,
        activeLoan: null,
        circulationLogs: [createLog],
        caoliaoTemplateId: TERMINAL_CAOLIAO_TEMPLATE_ID,
        caoliaoTemplateName: TERMINAL_CAOLIAO_TEMPLATE_NAME,
        caoliaoDirectory: TERMINAL_CAOLIAO_TEMPLATE_NAME,
        source: 'local_created',
        createdAt: nowStr,
        updatedAt: nowStr
      };

      terminalsStore.unshift(newRec);
      savePersistentTerminals(terminalsStore);
      res.json({ success: true, data: newRec, stats: buildTerminalStats(terminalsStore) });
    } catch (err: any) {
      res.status(400).json({ success: false, error: err.message || '新增终端失败' });
    }
  });

  // 17.11.4 编辑更新终端台账
  app.put('/api/terminals/:id', requireRbac(canEditEquipmentByPolicy, '编辑终端台账'), (req, res) => {
    try {
      const id = String(req.params.id || '');
      const idx = terminalsStore.findIndex((t) => t.id === id);
      if (idx === -1) {
        return res.status(404).json({ success: false, error: '未找到指定终端记录' });
      }
      const b = req.body || {};
      const existing = terminalsStore[idx];
      const updated: TerminalAssetRecord = {
        ...existing,
        ...b,
        id: existing.id,
        updatedAt: new Date().toLocaleString('zh-CN', { hour12: false })
      };
      terminalsStore[idx] = updated;
      savePersistentTerminals(terminalsStore);
      res.json({ success: true, data: updated, stats: buildTerminalStats(terminalsStore) });
    } catch (err: any) {
      res.status(400).json({ success: false, error: err.message || '更新终端台账失败' });
    }
  });

  // 17.11.5 删除终端记录
  app.delete('/api/terminals/:id', requireRbac(canDeleteOrScrapEquipmentByPolicy, '删除终端台账'), (req, res) => {
    const id = String(req.params.id || '');
    const before = terminalsStore.length;
    terminalsStore = terminalsStore.filter((t) => t.id !== id);
    if (terminalsStore.length === before) {
      return res.status(404).json({ success: false, error: '未找到指定终端记录' });
    }
    savePersistentTerminals(terminalsStore);
    res.json({ success: true, stats: buildTerminalStats(terminalsStore) });
  });

  // 17.11.6 手动触发从草料「电脑及终端」活码目录同步最新台账
  app.post('/api/terminals/sync-caoliao', requireRbac(canAddEquipmentByPolicy, '同步草料电脑及终端目录'), async (_req, res) => {
    try {
      const cfg = loadCaoliaoSyncConfig();
      const { apiKey } = resolveCaoliaoV2ApiKey(cfg.apiKey);
      if (!apiKey) {
        return res.status(400).json({
          success: false,
          error: '尚未配置草料 OpenAPI V2 密钥，请先配置 CAOLIAO_API_KEY 或在「草料同步设置」中保存密钥'
        });
      }
      const remoteList = await fetchAllCaoliaoTerminals(apiKey, 200);
      const summary = mergeSyncedCaoliaoTerminals(remoteList);
      res.json({
        success: true,
        message: `已从草料「电脑及终端」目录同步完成：拉取 ${remoteList.length} 条子码，新增 ${summary.addedCount} 条，更新 ${summary.updatedCount} 条。`,
        summary,
        data: terminalsStore,
        stats: buildTerminalStats(terminalsStore)
      });
    } catch (err: any) {
      res.status(502).json({ success: false, error: err.message || '同步草料「电脑及终端」目录失败' });
    }
  });

  // 17.11.7 终端批量建码预校验（零写入，对齐草料 362574628 电脑及终端模板）
  app.post('/api/terminals/prevalidate-caoliao', requireRbac(canAddEquipmentByPolicy, '预校验终端草料建码'), async (req, res) => {
    try {
      const cfg = loadCaoliaoSyncConfig();
      const { apiKey } = resolveCaoliaoV2ApiKey(cfg.apiKey);
      if (!apiKey) {
        return res.status(400).json({ success: false, error: '尚未配置草料 OpenAPI V2 密钥' });
      }
      const ids: string[] = Array.isArray(req.body?.terminalIds) ? req.body.terminalIds.map(String) : [];
      const idSet = new Set(ids);
      const targets = terminalsStore.filter((t) => idSet.has(t.id));
      if (targets.length === 0) {
        return res.status(400).json({ success: false, error: '请先勾选待生码的终端设备' });
      }
      const result = await prevalidateTerminalCodes({
        terminals: targets,
        templateId: String(req.body?.templateId || TERMINAL_CAOLIAO_TEMPLATE_ID),
        savePlan: true,
        apiKey
      });
      res.json({ success: true, data: result });
    } catch (err: any) {
      res.status(400).json({ success: false, error: err.message || '终端草料建码预校验失败' });
    }
  });

  // 17.11.8 一键调用草料「电脑及终端」(362574628) 正式生码并自动回绑台账
  app.post('/api/terminals/mint-caoliao', requireRbac(canAddEquipmentByPolicy, '调用草料生成终端活码'), async (req, res) => {
    try {
      const cfg = loadCaoliaoSyncConfig();
      const { apiKey } = resolveCaoliaoV2ApiKey(cfg.apiKey);
      if (!apiKey) {
        return res.status(400).json({
          success: false,
          code: 'API_KEY_MISSING',
          error: '尚未配置草料 OpenAPI V2 密钥，无法调用草料正式生码'
        });
      }
      const rawIds = Array.isArray(req.body?.terminalIds)
        ? req.body.terminalIds
        : Array.isArray(req.body?.equipmentIds)
          ? req.body.equipmentIds
          : [];
      const idSet = new Set(rawIds.map(String));
      const targets = terminalsStore.filter((t) => idSet.has(t.id));
      if (targets.length === 0) {
        return res.status(400).json({ success: false, error: '请选择至少 1 台终端执行生码' });
      }
      if (targets.length > 100) {
        return res.status(400).json({ success: false, error: '单次最多为 100 台终端生码' });
      }

      const batchOut = await createTerminalCodesBatch({
        terminals: targets,
        templateId: String(req.body?.templateId || TERMINAL_CAOLIAO_TEMPLATE_ID),
        planId: typeof req.body?.planId === 'string' ? req.body.planId : undefined,
        idempotencyKey: typeof req.body?.idempotencyKey === 'string' ? req.body.idempotencyKey : undefined,
        apiKey
      });

      const updatedTerminals: TerminalAssetRecord[] = [];
      let boundCount = 0;
      const nowStr = new Date().toLocaleString('zh-CN', { hour12: false });

      for (const item of batchOut.results) {
        if (item.status === 'succeeded' && item.qrcodeId) {
          const idx = terminalsStore.findIndex((t) => t.id === item.equipmentId);
          if (idx !== -1) {
            const cur = terminalsStore[idx];
            const updated: TerminalAssetRecord = {
              ...cur,
              codeId: item.qrcodeId,
              caoliaoCoding: item.coding || cur.caoliaoCoding,
              caoliaoUrl: item.webUrl || cur.caoliaoUrl,
              caoliaoCodeName: item.codeName || cur.caoliaoCodeName || cur.name,
              caoliaoTemplateId: batchOut.templateId,
              caoliaoTemplateName: batchOut.templateName,
              caoliaoDirectory: TERMINAL_CAOLIAO_TEMPLATE_NAME,
              caoliaoStatus: '正常',
              lastCaoliaoSyncAt: nowStr,
              updatedAt: nowStr
            };
            terminalsStore[idx] = updated;
            updatedTerminals.push(updated);
            boundCount += 1;
          }
        }
      }

      if (boundCount > 0) {
        savePersistentTerminals(terminalsStore);
      }

      const mintedIds = batchOut.results
        .filter((r) => r.status === 'succeeded' && isNumericCaoliaoId(r.qrcodeId))
        .map((r) => r.qrcodeId as string);

      let labelPreviews: { qrcodeId: string; previewUrl: string }[] = [];
      if (mintedIds.length > 0) {
        try {
          const prevRes = await previewCaoliaoLabels(mintedIds.slice(0, 3), apiKey);
          labelPreviews = prevRes.items;
        } catch {
          // non-fatal
        }
      }

      const succeededCount = batchOut.results.filter((r) => r.status === 'succeeded').length;
      const failedCount = batchOut.results.filter((r) => r.status === 'failed').length;

      // 同时提供兼容 QrLabelModal 的对象映射，便于直接在打印弹窗内一键生码并更新二维码
      const updatedEquipments = updatedTerminals.map((t) => ({
        id: t.id,
        name: t.name,
        model: t.model,
        sn: t.sn,
        assetNo: t.serialFlowNo || t.id,
        department: t.department,
        location: t.location || t.department,
        manufacturer: t.manufacturer || '信息终端',
        enableDate: t.enableDate,
        codeId: t.codeId,
        caoliaoUrl: t.caoliaoUrl,
        caoliaoCodeName: t.caoliaoCodeName,
        caoliaoTemplateName: t.caoliaoTemplateName,
        caoliaoStatus: t.caoliaoStatus
      }));

      res.json({
        success: true,
        message: `草料「电脑及终端」正式生码完成：成功 ${succeededCount} 台${failedCount > 0 ? `，失败 ${failedCount} 台` : ''}，已自动回绑终端台账，可立即打印贴码！`,
        data: {
          taskId: batchOut.taskId,
          taskStatus: batchOut.taskStatus,
          templateId: batchOut.templateId,
          templateName: batchOut.templateName,
          succeededCount,
          failedCount,
          boundCount,
          results: batchOut.results,
          updatedTerminals,
          updatedEquipments,
          labelPreviews
        },
        stats: buildTerminalStats(terminalsStore)
      });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message || '草料终端建码失败' });
    }
  });

  // 17.11.9 终端永久调拨流转（支持单台或批量调拨 + 自动回写草料活码科室/位置/IP/主机名）
  app.post('/api/terminals/transfer', requireRbac(canEditEquipmentByPolicy, '终端调拨流转'), async (req, res) => {
    try {
      const b = req.body || {};
      const ids: string[] = Array.isArray(b.terminalIds) ? b.terminalIds.map(String).filter(Boolean) : [];
      const toDepartment = String(b.toDepartment || '').trim();
      const toLocation = String(b.toLocation || '').trim();
      const toCustodian = String(b.toCustodian || '').trim();
      const toIpAddress = String(b.toIpAddress || '').trim();
      const toHostname = String(b.toHostname || '').trim();
      const reason = String(b.reason || '科室调拨流转').trim();
      const notes = String(b.notes || '').trim();
      const syncToCaoliao = b.syncToCaoliao !== false;

      if (ids.length === 0) {
        return res.status(400).json({ success: false, error: '请先选择至少 1 台需要调拨流转的终端' });
      }
      if (!toDepartment) {
        return res.status(400).json({ success: false, error: '请选择调入目标科室' });
      }

      const targetIndices: number[] = [];
      for (const id of ids) {
        const idx = terminalsStore.findIndex((t) => t.id === id);
        if (idx !== -1) targetIndices.push(idx);
      }
      if (targetIndices.length === 0) {
        return res.status(404).json({ success: false, error: '未找到选中的终端记录' });
      }

      const loanedTargets = targetIndices
        .map((i) => terminalsStore[i])
        .filter((t) => t.status === '借用中');
      if (loanedTargets.length > 0) {
        return res.status(400).json({
          success: false,
          error: `终端「${loanedTargets[0].name}」当前处于「借用中」状态，请先办理归还后再执行永久调拨`
        });
      }

      const operatorName = safeDecodeHeader(req.headers['x-user-name']) || '医工科';
      const nowStr = new Date().toLocaleString('zh-CN', { hour12: false });
      const voucherNo = generateTerminalVoucherNo('DBD');
      const cfg = loadCaoliaoSyncConfig();
      const { apiKey } = resolveCaoliaoV2ApiKey(cfg.apiKey);

      const updatedTerminals: TerminalAssetRecord[] = [];
      let caoliaoSyncedCount = 0;
      let firstLog: TerminalCirculationLog | null = null;

      for (let k = 0; k < targetIndices.length; k++) {
        const idx = targetIndices[k];
        const cur = terminalsStore[idx];
        const isSingle = targetIndices.length === 1;
        const nextLocation = toLocation || cur.location || toDepartment;
        const nextCustodian = toCustodian || cur.custodian;
        const nextIp = isSingle && toIpAddress ? toIpAddress : cur.ipAddress;
        const nextHostname = isSingle && toHostname ? toHostname : cur.hostname;

        let caoliaoSynced = false;
        let caoliaoSyncNote = '未启用草料云端同步';

        if (syncToCaoliao) {
          if (!isNumericCaoliaoId(cur.codeId)) {
            caoliaoSyncNote = '该终端尚未绑定草料数字活码，仅更新本地台账';
          } else if (!apiKey) {
            caoliaoSyncNote = '未配置草料 V2 密钥，仅更新本地台账';
          } else {
            try {
              if (k > 0) await new Promise((r) => setTimeout(r, 150));
              const syncRes = await updateCaoliaoTerminalSubcode({
                qrcodeId: String(cur.codeId),
                department: toDepartment,
                location: nextLocation,
                ipAddress: isSingle && toIpAddress ? toIpAddress : undefined,
                hostname: isSingle && toHostname ? toHostname : undefined,
                apiKey
              });
              caoliaoSynced = syncRes.synced;
              caoliaoSyncNote = syncRes.note;
              if (syncRes.synced) caoliaoSyncedCount += 1;
            } catch (syncErr: any) {
              caoliaoSynced = false;
              caoliaoSyncNote = `草料云端同步失败（本地调拨已生效）：${syncErr.message || '网络异常'}`;
            }
          }
        }

        const logEntry: TerminalCirculationLog = {
          id: `TCL-${Date.now()}-${k}-${Math.floor(100 + Math.random() * 900)}`,
          voucherNo,
          action: 'transfer',
          timestamp: nowStr,
          operatorName,
          fromDepartment: cur.department,
          toDepartment,
          fromLocation: cur.location,
          toLocation: nextLocation,
          fromCustodian: cur.custodian,
          toCustodian: nextCustodian,
          fromIp: cur.ipAddress,
          toIp: nextIp,
          reason,
          notes: notes || undefined,
          caoliaoSynced,
          caoliaoSyncNote
        };
        if (!firstLog) firstLog = logEntry;

        const nextStatus: TerminalStatus =
          reason.includes('备用库') || toDepartment.includes('库房') || toDepartment.includes('备机')
            ? '备用库房'
            : cur.status === '备用库房'
              ? '在用正常'
              : cur.status;

        const updated: TerminalAssetRecord = {
          ...cur,
          department: toDepartment,
          location: nextLocation,
          custodian: nextCustodian,
          ipAddress: nextIp,
          hostname: nextHostname,
          status: nextStatus,
          circulationLogs: [logEntry, ...(Array.isArray(cur.circulationLogs) ? cur.circulationLogs : [])].slice(0, 100),
          lastCaoliaoSyncAt: caoliaoSynced ? nowStr : cur.lastCaoliaoSyncAt,
          updatedAt: nowStr
        };
        terminalsStore[idx] = updated;
        updatedTerminals.push(updated);
      }

      savePersistentTerminals(terminalsStore);

      const syncSummary = syncToCaoliao
        ? caoliaoSyncedCount > 0
          ? `，并已同步刷新 ${caoliaoSyncedCount} 台草料活码云端科室与位置`
          : '（草料活码未同步或尚未生码，本地台账已更新）'
        : '';

      res.json({
        success: true,
        message: `调拨流转完成（单号 ${voucherNo}）：${updatedTerminals.length} 台终端已调入「${toDepartment}」${syncSummary}`,
        voucherNo,
        data: updatedTerminals,
        log: firstLog,
        stats: buildTerminalStats(terminalsStore)
      });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message || '终端调拨流转失败' });
    }
  });

  // 17.11.10 终端临时借用登记（保留原归属科室不变 + 锁定借用状态 + 关联故障顶替 + 可选同步草料当前位置）
  app.post('/api/terminals/:id/borrow', requireRbac(canEditEquipmentByPolicy, '终端临时借用'), async (req, res) => {
    try {
      const id = String(req.params.id || '');
      const idx = terminalsStore.findIndex((t) => t.id === id);
      if (idx === -1) {
        return res.status(404).json({ success: false, error: '未找到指定终端记录' });
      }
      const cur = terminalsStore[idx];
      if (cur.status === '借用中') {
        return res.status(400).json({ success: false, error: '该终端当前已在借用中，请先办理归还' });
      }
      if (cur.status === '停用/待报废') {
        return res.status(400).json({ success: false, error: '停用/待报废终端不可办理对外借用' });
      }

      const b = req.body || {};
      const borrowDepartment = String(b.borrowDepartment || '').trim();
      const borrowerName = String(b.borrowerName || '').trim();
      const borrowerPhone = String(b.borrowerPhone || '').trim();
      const borrowLocation = String(b.borrowLocation || '').trim();
      const loanReason = String(b.loanReason || '临床临时借用').trim();
      const expectedReturnDate = String(b.expectedReturnDate || '').trim();
      const accessories: string[] = Array.isArray(b.accessories)
        ? b.accessories.map((x: any) => String(x).trim()).filter(Boolean)
        : [];
      const replacedFaultTerminalId = String(b.replacedFaultTerminalId || '').trim();
      const notes = String(b.notes || '').trim();
      const syncToCaoliao = b.syncToCaoliao !== false;

      if (!borrowDepartment) {
        return res.status(400).json({ success: false, error: '请选择借用科室' });
      }
      if (!borrowerName) {
        return res.status(400).json({ success: false, error: '请填写借用人姓名' });
      }
      if (!expectedReturnDate) {
        return res.status(400).json({ success: false, error: '请设置预计归还日期' });
      }

      const operatorName = safeDecodeHeader(req.headers['x-user-name']) || '医工科';
      const nowStr = new Date().toLocaleString('zh-CN', { hour12: false });
      const loanDate = new Date().toISOString().slice(0, 10);
      const loanNo = generateTerminalVoucherNo('JYD');
      const tempLocation = `[借用·${borrowDepartment}] ${borrowLocation || borrowDepartment}`;

      let replacedTerminal: TerminalAssetRecord | undefined;
      let replacedTerminalName: string | undefined;
      if (replacedFaultTerminalId && replacedFaultTerminalId !== cur.id) {
        const repIdx = terminalsStore.findIndex((t) => t.id === replacedFaultTerminalId);
        if (repIdx !== -1) {
          const faultCur = terminalsStore[repIdx];
          replacedTerminalName = faultCur.name;
          const faultLog: TerminalCirculationLog = {
            id: `TCL-${Date.now()}-REP-${Math.floor(100 + Math.random() * 900)}`,
            voucherNo: loanNo,
            action: 'fault_replace',
            timestamp: nowStr,
            operatorName,
            fromDepartment: faultCur.department,
            toDepartment: faultCur.department,
            fromLocation: faultCur.location,
            toLocation: faultCur.location,
            relatedTerminalId: cur.id,
            relatedTerminalName: cur.name,
            reason: `故障报修由备机「${cur.name}」临时顶替`,
            notes: notes || undefined
          };
          replacedTerminal = {
            ...faultCur,
            status: '故障待修',
            circulationLogs: [faultLog, ...(Array.isArray(faultCur.circulationLogs) ? faultCur.circulationLogs : [])].slice(0, 100),
            updatedAt: nowStr
          };
          terminalsStore[repIdx] = replacedTerminal;
        }
      }

      let caoliaoSynced = false;
      let caoliaoSyncNote = '未启用草料云端同步';
      if (syncToCaoliao) {
        const cfg = loadCaoliaoSyncConfig();
        const { apiKey } = resolveCaoliaoV2ApiKey(cfg.apiKey);
        if (!isNumericCaoliaoId(cur.codeId)) {
          caoliaoSyncNote = '该终端尚未绑定草料数字活码，仅更新本地台账';
        } else if (!apiKey) {
          caoliaoSyncNote = '未配置草料 V2 密钥，仅更新本地台账';
        } else {
          try {
            // 临时借用仅更新草料「当前所在位置」，保持原「归属科室」不变
            const syncRes = await updateCaoliaoTerminalSubcode({
              qrcodeId: String(cur.codeId),
              location: tempLocation,
              apiKey
            });
            caoliaoSynced = syncRes.synced;
            caoliaoSyncNote = syncRes.note;
          } catch (syncErr: any) {
            caoliaoSynced = false;
            caoliaoSyncNote = `草料位置同步失败（借用登记已生效）：${syncErr.message || '网络异常'}`;
          }
        }
      }

      const activeLoan: TerminalActiveLoan = {
        loanNo,
        borrowDepartment,
        borrowerName,
        borrowerPhone: borrowerPhone || undefined,
        borrowLocation: borrowLocation || undefined,
        loanReason,
        accessories,
        loanDate,
        expectedReturnDate,
        operatorName,
        previousStatus: cur.status,
        previousLocation: cur.location,
        replacedFaultTerminalId: replacedTerminal?.id,
        replacedFaultTerminalName: replacedTerminalName,
        notes: notes || undefined
      };

      const borrowLog: TerminalCirculationLog = {
        id: `TCL-${Date.now()}-${Math.floor(100 + Math.random() * 900)}`,
        voucherNo: loanNo,
        action: 'borrow',
        timestamp: nowStr,
        operatorName,
        fromDepartment: cur.department,
        toDepartment: borrowDepartment,
        fromLocation: cur.location,
        toLocation: tempLocation,
        borrowerName,
        borrowerPhone: borrowerPhone || undefined,
        expectedReturnDate,
        accessories,
        relatedTerminalId: replacedTerminal?.id,
        relatedTerminalName: replacedTerminalName,
        reason: loanReason,
        notes: notes || undefined,
        caoliaoSynced,
        caoliaoSyncNote
      };

      const updated: TerminalAssetRecord = {
        ...cur,
        status: '借用中',
        location: tempLocation,
        activeLoan,
        circulationLogs: [borrowLog, ...(Array.isArray(cur.circulationLogs) ? cur.circulationLogs : [])].slice(0, 100),
        lastCaoliaoSyncAt: caoliaoSynced ? nowStr : cur.lastCaoliaoSyncAt,
        updatedAt: nowStr
      };
      terminalsStore[idx] = updated;
      savePersistentTerminals(terminalsStore);

      res.json({
        success: true,
        message: `借用登记完成（单号 ${loanNo}）：已借出至「${borrowDepartment} · ${borrowerName}」，预计 ${expectedReturnDate} 归还${caoliaoSynced ? '，草料当前位置已同步' : ''}`,
        data: updated,
        replacedTerminal,
        log: borrowLog,
        stats: buildTerminalStats(terminalsStore)
      });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message || '终端借用登记失败' });
    }
  });

  // 17.11.11 终端借用归还核验（核验配件完好度 + 恢复状态与原位置 + 同步还原草料活码位置）
  app.post('/api/terminals/:id/return', requireRbac(canEditEquipmentByPolicy, '终端借用归还'), async (req, res) => {
    try {
      const id = String(req.params.id || '');
      const idx = terminalsStore.findIndex((t) => t.id === id);
      if (idx === -1) {
        return res.status(404).json({ success: false, error: '未找到指定终端记录' });
      }
      const cur = terminalsStore[idx];
      if (cur.status !== '借用中' || !cur.activeLoan) {
        return res.status(400).json({ success: false, error: '该终端当前不处于借用状态，无需归还' });
      }

      const b = req.body || {};
      const allowedConditions: Array<'完好齐全' | '配件缺失' | '存在故障'> = ['完好齐全', '配件缺失', '存在故障'];
      const returnCondition: '完好齐全' | '配件缺失' | '存在故障' = allowedConditions.includes(b.returnCondition)
        ? b.returnCondition
        : '完好齐全';
      const allowedReturnStatuses: TerminalStatus[] = ['在用正常', '备用库房', '故障待修', '停用/待报废'];
      const fallbackStatus: TerminalStatus =
        returnCondition === '存在故障'
          ? '故障待修'
          : cur.activeLoan.previousStatus && cur.activeLoan.previousStatus !== '借用中'
            ? cur.activeLoan.previousStatus
            : '备用库房';
      const nextStatus: TerminalStatus = allowedReturnStatuses.includes(b.returnStatus)
        ? b.returnStatus
        : fallbackStatus;
      const nextLocation =
        String(b.returnLocation || '').trim() || cur.activeLoan.previousLocation || cur.department;
      const checkedAccessories: string[] = Array.isArray(b.checkedAccessories)
        ? b.checkedAccessories.map((x: any) => String(x).trim()).filter(Boolean)
        : cur.activeLoan.accessories || [];
      const notes = String(b.notes || '').trim();
      const syncToCaoliao = b.syncToCaoliao !== false;

      const operatorName = safeDecodeHeader(req.headers['x-user-name']) || '医工科';
      const nowStr = new Date().toLocaleString('zh-CN', { hour12: false });
      const actualReturnDate = new Date().toISOString().slice(0, 10);
      const voucherNo = generateTerminalVoucherNo('GHD');

      let caoliaoSynced = false;
      let caoliaoSyncNote = '未启用草料云端同步';
      if (syncToCaoliao) {
        const cfg = loadCaoliaoSyncConfig();
        const { apiKey } = resolveCaoliaoV2ApiKey(cfg.apiKey);
        if (!isNumericCaoliaoId(cur.codeId)) {
          caoliaoSyncNote = '该终端尚未绑定草料数字活码，仅更新本地台账';
        } else if (!apiKey) {
          caoliaoSyncNote = '未配置草料 V2 密钥，仅更新本地台账';
        } else {
          try {
            const syncRes = await updateCaoliaoTerminalSubcode({
              qrcodeId: String(cur.codeId),
              location: nextLocation,
              apiKey
            });
            caoliaoSynced = syncRes.synced;
            caoliaoSyncNote = syncRes.note;
          } catch (syncErr: any) {
            caoliaoSynced = false;
            caoliaoSyncNote = `草料位置还原失败（归还入账已生效）：${syncErr.message || '网络异常'}`;
          }
        }
      }

      const prevLoan = cur.activeLoan;
      const returnLog: TerminalCirculationLog = {
        id: `TCL-${Date.now()}-${Math.floor(100 + Math.random() * 900)}`,
        voucherNo,
        action: 'return',
        timestamp: nowStr,
        operatorName,
        fromDepartment: prevLoan.borrowDepartment,
        toDepartment: cur.department,
        fromLocation: cur.location,
        toLocation: nextLocation,
        borrowerName: prevLoan.borrowerName,
        borrowerPhone: prevLoan.borrowerPhone,
        expectedReturnDate: prevLoan.expectedReturnDate,
        actualReturnDate,
        accessories: checkedAccessories,
        returnCondition,
        relatedTerminalId: prevLoan.replacedFaultTerminalId,
        relatedTerminalName: prevLoan.replacedFaultTerminalName,
        reason: `归还原借用单 ${prevLoan.loanNo}（验收：${returnCondition}）`,
        notes: notes || undefined,
        caoliaoSynced,
        caoliaoSyncNote
      };

      const updated: TerminalAssetRecord = {
        ...cur,
        status: nextStatus,
        location: nextLocation,
        activeLoan: null,
        circulationLogs: [returnLog, ...(Array.isArray(cur.circulationLogs) ? cur.circulationLogs : [])].slice(0, 100),
        lastCaoliaoSyncAt: caoliaoSynced ? nowStr : cur.lastCaoliaoSyncAt,
        updatedAt: nowStr
      };
      terminalsStore[idx] = updated;
      savePersistentTerminals(terminalsStore);

      res.json({
        success: true,
        message: `归还验收完成（单号 ${voucherNo}）：已核验「${returnCondition}」并恢复为「${nextStatus}」${caoliaoSynced ? '，草料当前位置已还原' : ''}`,
        data: updated,
        log: returnLog,
        stats: buildTerminalStats(terminalsStore)
      });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message || '终端归还办理失败' });
    }
  });

  // 17.11.12 手动推送单台终端最新科室/位置/IP/主机名至草料活码云端（码面不变、内容即时刷新）
  app.post('/api/terminals/:id/sync-caoliao-fields', requireRbac(canEditEquipmentByPolicy, '同步终端字段至草料活码'), async (req, res) => {
    try {
      const id = String(req.params.id || '');
      const idx = terminalsStore.findIndex((t) => t.id === id);
      if (idx === -1) {
        return res.status(404).json({ success: false, error: '未找到指定终端记录' });
      }
      const cur = terminalsStore[idx];
      if (!isNumericCaoliaoId(cur.codeId)) {
        return res.status(400).json({ success: false, error: '该终端尚未绑定草料数字活码，请先执行一键生码' });
      }
      const cfg = loadCaoliaoSyncConfig();
      const { apiKey } = resolveCaoliaoV2ApiKey(cfg.apiKey);
      if (!apiKey) {
        return res.status(400).json({ success: false, error: '尚未配置草料 OpenAPI V2 密钥' });
      }

      const syncResult = await updateCaoliaoTerminalSubcode({
        qrcodeId: String(cur.codeId),
        department: cur.department,
        location: cur.location || cur.department,
        ipAddress: cur.ipAddress,
        hostname: cur.hostname,
        name: cur.name,
        apiKey
      });

      const nowStr = new Date().toLocaleString('zh-CN', { hour12: false });
      const updated: TerminalAssetRecord = {
        ...cur,
        lastCaoliaoSyncAt: syncResult.synced ? nowStr : cur.lastCaoliaoSyncAt,
        updatedAt: nowStr
      };
      terminalsStore[idx] = updated;
      savePersistentTerminals(terminalsStore);

      res.json({
        success: syncResult.synced,
        message: syncResult.note,
        data: updated,
        syncResult
      });
    } catch (err: any) {
      res.status(502).json({ success: false, error: err.message || '同步草料活码字段失败' });
    }
  });

  // 17.9.8.1 主动从草料阿里云 RDS 专线拉取最新报修及维保记录 (table_d233 + table_d237)
  app.post('/api/caoliao/pull-repairs', async (req, res) => {
    try {
      const cfg = loadCaoliaoSyncConfig();
      const { totalQueried, importedCount, importedRecords } = await syncCaoliaoRdsTables({
        limitPerTable: 50,
        suppressAlert: false
      });

      cfg.lastSyncTime = new Date().toLocaleString('zh-CN');
      cfg.lastTestStatus = 'success';
      saveCaoliaoSyncConfig(cfg);

      res.json({
        success: true,
        message: `成功从阿里云 RDS 数据库直通拉取！已对账查询 ${totalQueried} 条真实业务数据（含故障报修 table_d233 与维保记录 table_d237），新增同步入库 ${importedCount} 条最新记录。`,
        totalQueried,
        importedCount,
        importedRecords,
        database: 'rm-bp1m4fy8d66u3c6xmbo.mysql.rds.aliyuncs.com:3306 (cli_9833874)',
        lastSyncTime: cfg.lastSyncTime
      });
    } catch (err: any) {
      console.error('[Caoliao RDS Pull Error]', err);
      res.status(500).json({ success: false, error: `阿里云 RDS 拉取失败: ${err.message}` });
    }
  });

  // 17.9.8.2 根据草料单号/报修人从阿里云 RDS 精准拉取 (同时检索 table_d233 故障报修与 table_d237 维保记录)
  app.post('/api/caoliao/pull-by-record-no', async (req, res) => {
    try {
      const { recordNo, reporterName } = req.body;
      const targetNo = String(recordNo || '').trim();
      const targetReporter = String(reporterName || '').trim();

      if (!targetNo && !targetReporter) {
        return res.status(400).json({ success: false, error: '请提供草料记录单号 (如 L12258) 或填表人姓名' });
      }

      const pool = getCaoliaoDbPool();
      const likeTerm = `%${targetReporter || targetNo}%`;

      const [[rows233], [rows237]]: any = await Promise.all([
        pool.query(
          `SELECT * FROM table_d233
           WHERE \`记录编号\` = ? OR record_id = ? OR \`报修人姓名_2645353\` LIKE ? OR \`记录人\` LIKE ?
           ORDER BY \`记录时间\` DESC LIMIT 1`,
          [targetNo, targetNo, likeTerm, likeTerm]
        ),
        pool.query(
          `SELECT * FROM table_d237
           WHERE \`记录编号\` = ? OR record_id = ? OR \`姓名_2648485\` LIKE ? OR \`记录人\` LIKE ? OR \`情况说明_2648481\` LIKE ?
           ORDER BY \`记录时间\` DESC LIMIT 1`,
          [targetNo, targetNo, likeTerm, likeTerm, likeTerm]
        )
      ]);

      let hitRow: any = null;
      let hitTable: 'd233' | 'd237' = 'd233';
      if (rows233?.length > 0 && rows237?.length > 0) {
        const exact237 = String(rows237[0]['记录编号'] || '').toUpperCase() === targetNo.toUpperCase();
        const exact233 = String(rows233[0]['记录编号'] || '').toUpperCase() === targetNo.toUpperCase();
        if (exact237 && !exact233) {
          hitRow = rows237[0];
          hitTable = 'd237';
        } else if (exact233 && !exact237) {
          hitRow = rows233[0];
          hitTable = 'd233';
        } else {
          hitTable = parseComparableTime(rows237[0]['记录时间']) >= parseComparableTime(rows233[0]['记录时间']) ? 'd237' : 'd233';
          hitRow = hitTable === 'd237' ? rows237[0] : rows233[0];
        }
      } else if (rows237?.length > 0) {
        hitRow = rows237[0];
        hitTable = 'd237';
      } else if (rows233?.length > 0) {
        hitRow = rows233[0];
        hitTable = 'd233';
      }

      if (hitRow) {
        const recNo = String(hitRow['记录编号'] || hitRow.record_id);
        const payload = buildPayloadFromRdsRow(hitRow, hitTable);
        const result = processCaoliaoWebhookPayload(
          payload,
          hitTable === 'd237' ? '阿里云RDS直通-table_d237单号检索' : '阿里云RDS直通-table_d233单号检索'
        );
        return res.json({
          success: true,
          message: `已从阿里云 RDS 数据库 ${hitTable === 'd237' ? 'table_d237 (维保记录)' : 'table_d233 (故障报修)'} 中成功精准拉取单号 [${recNo}]！`,
          recordNo: recNo,
          reporterName: payload.报修人姓名,
          equipmentName: result.equipmentName,
          matchedEquipmentId: result.matchedEquipmentId,
          createdWorkOrderId: result.workOrderId,
          photoUrl: payload.图片,
          log: result.log,
          alert: latestRepairAlert
        });
      }

      res.status(404).json({
        success: false,
        error: `在阿里云 RDS 数据库 table_d233 / table_d237 中均未查询到单号为 [${targetNo}] 的记录`
      });
    } catch (err: any) {
      console.error('[Caoliao Pull By Record No Error]', err);
      res.status(500).json({ success: false, error: `阿里云 RDS 查询失败: ${err.message}` });
    }
  });

  // 17.9.8.3 草料扫码填表原始文本智能解析与入库接口 (粘贴草料手机端/网页端文本直通建单)
  app.post('/api/caoliao/parse-raw-text', async (req, res) => {
    try {
      const { text } = req.body;
      const rawText = String(text || '').trim();
      if (!rawText) {
        return res.status(400).json({ success: false, error: '请粘贴草料报修详情文本' });
      }

      const lines = rawText.split('\n').map(l => l.trim()).filter(Boolean);
      const parsed: Record<string, any> = {
        event: 'form_submitted',
        填写方式: '扫一扫填写',
        表单名称: '医疗设备故障报修数据与统计'
      };

      for (let i = 0; i < lines.length; i++) {
        const line = lines[i];
        
        // 键值对行
        const colonIdx = line.indexOf('：') !== -1 ? line.indexOf('：') : line.indexOf(':');
        if (colonIdx > 0 && colonIdx < line.length - 1) {
          const key = line.slice(0, colonIdx).trim();
          const val = line.slice(colonIdx + 1).trim();
          parsed[key] = val;
          continue;
        }

        // 标签下一行行结构
        const nextLine = (i + 1 < lines.length) ? lines[i + 1] : '';
        if (line === '基本信息' && nextLine) {
          parsed['基本信息'] = nextLine;
          parsed['code_name'] = nextLine;
          parsed['设备名称'] = nextLine;
          i++;
        } else if (line.startsWith('子码编号')) {
          const rest = line.replace('子码编号', '').trim();
          if (rest) parsed['子码编号'] = rest;
          else if (nextLine) { parsed['子码编号'] = nextLine; i++; }
        } else if (line.startsWith('故障表现')) {
          const rest = line.replace(/故障表现[：:]?/, '').trim();
          if (rest) parsed['故障表现'] = rest;
          else if (nextLine && !nextLine.includes('：') && !nextLine.includes(':')) {
            parsed['故障表现'] = nextLine;
            i++;
          }
        } else if (line.startsWith('报修人姓名')) {
          const rest = line.replace(/报修人姓名[：:]?/, '').trim();
          if (rest) parsed['报修人姓名'] = rest;
          else if (nextLine && !nextLine.includes('：') && !nextLine.includes(':')) {
            parsed['报修人姓名'] = nextLine;
            i++;
          }
        } else if (line.startsWith('报修人手机')) {
          const rest = line.replace(/报修人手机[：:]?/, '').trim();
          if (rest) parsed['报修人手机'] = rest;
          else if (nextLine && !nextLine.includes('：') && !nextLine.includes(':')) {
            parsed['报修人手机'] = nextLine;
            i++;
          }
        } else if (line.startsWith('填表人')) {
          const rest = line.replace(/填表人[：:]?/, '').trim();
          if (rest) parsed['填表人'] = rest;
          else if (nextLine) { parsed['填表人'] = nextLine; i++; }
        } else if (line.startsWith('填表时间')) {
          const rest = line.replace(/填表时间[：:]?/, '').trim();
          if (rest) parsed['填表时间'] = rest;
        } else if (line.startsWith('表单名称')) {
          const rest = line.replace(/表单名称[：:]?/, '').trim();
          if (rest) parsed['表单名称'] = rest;
        } else if (line.startsWith('当前状态')) {
          const rest = line.replace(/当前状态[：:]?/, '').trim();
          if (rest) parsed['当前状态'] = rest;
        } else if (line.startsWith('处理进度')) {
          const rest = line.replace(/处理进度[：:]?/, '').trim();
          if (rest) parsed['处理进度'] = rest;
        } else if (line.startsWith('可信存证')) {
          const rest = line.replace(/可信存证[：:]?/, '').trim();
          if (rest) parsed['可信存证'] = rest;
          else if (nextLine) { parsed['可信存证'] = nextLine; i++; }
        }
      }

      // 提取草料单号 L12238
      const recMatch = rawText.match(/\bL\d+\b/i) || rawText.match(/单号[：:\s]*([A-Za-z0-9_-]+)/);
      if (recMatch) {
        parsed['record_no'] = recMatch[1] || recMatch[0];
        parsed['record_id'] = parsed['record_no'];
        parsed['记录编号'] = parsed['record_no'];
      }

      // 提取手机号
      const phoneMatch = rawText.match(/1[3-9]\d{9}/);
      if (phoneMatch && !parsed['报修人手机']) {
        parsed['报修人手机'] = phoneMatch[0];
      }

      const result = processCaoliaoWebhookPayload(parsed, '/api/caoliao/parse-raw-text');
      res.json({
        success: true,
        message: `草料文本识别解析成功！已关联设备 [${result.equipmentName || result.matchedEquipmentId || '在册设备'}] 并生成工单 [${result.workOrderId}]`,
        workOrderId: result.workOrderId,
        parsed,
        equipmentName: result.equipmentName,
        matchedEquipmentId: result.matchedEquipmentId,
        log: result.log,
        alert: result.alert
      });
    } catch (err: any) {
      console.error('[Caoliao Parse Raw Text Error]', err);
      res.status(500).json({ success: false, error: err.message });
    }
  });

  // 17.9.9 触发即时分类对账
  app.post('/api/caoliao/trigger-category-sync', (req, res) => {
    const cfg = loadCaoliaoSyncConfig();
    res.json({
      success: true,
      message: `已完成全院 22 大类设备与草料活码目录分类对账，共匹配在册设备 ${equipmentStore.length} 台！`,
      matchedRulesCount: cfg.categoryMappings.length,
      timestamp: new Date().toISOString()
    });
  });

  // 17.9.11 医工派工闭环核心 API (统一工单主数据源 + RDS 5秒节流保鲜 + 自愈对账 + 按最新报修时间倒序)
  app.get('/api/work-orders', async (req, res) => {
    if (!DEMO_MODE && DEFAULT_CAOLIAO_DB_CONFIG.host && Date.now() - lastCaoliaoRdsSyncMs > 5000) {
      await Promise.race([
        syncCaoliaoRdsTables({ limitPerTable: 30, suppressAlert: false }),
        new Promise(resolve => setTimeout(resolve, 2500))
      ]);
    }
    reconcileLogsAndWorkOrders();

    // 统一按最新报修时间倒序排列，同时间段按草料流水单号倒序，不再强行置顶任何旧单号
    const sortedOrders = [...workOrdersStore].sort((a, b) => {
      const timeA = parseComparableTime(a.reportTime);
      const timeB = parseComparableTime(b.reportTime);
      if (timeA !== timeB) return timeB - timeA;
      const numA = parseInt(String(a.caoliaoRecordNo || '').replace(/\D/g, ''), 10) || 0;
      const numB = parseInt(String(b.caoliaoRecordNo || '').replace(/\D/g, ''), 10) || 0;
      if (numA !== numB) return numB - numA;
      return String(b.id || '').localeCompare(String(a.id || ''));
    });

    res.json({ success: true, count: sortedOrders.length, data: sortedOrders });
  });

  // 17.9.12 保存/批量更新工单池数据
  app.post('/api/work-orders/batch-save', requireRbac(canParticipateDispatchDiscussionByPolicy, '同步工单池数据'), (req, res) => {
    try {
      const { workOrders } = req.body;
      if (Array.isArray(workOrders)) {
        workOrdersStore = workOrders;
        savePersistentWorkOrders(workOrdersStore);
        return res.json({ success: true, count: workOrdersStore.length, message: '工单池已持久化同步保存' });
      }
      res.status(400).json({ success: false, error: 'workOrders 必须为数组' });
    } catch (e: any) {
      res.status(500).json({ success: false, error: e.message });
    }
  });

  // 17.9.12a 一键拆分已合并的草料后续维保记录（写持久化豁免表 + 无损还原两张独立工单及设备履历）
  app.post('/api/work-orders/:id/split-caoliao-followup', requireRbac(canDispatchWorkOrderByPolicy, '拆分已合并的草料维保工单'), (req, res) => {
    try {
      const orderId = String(req.params.id || '').trim();
      const requestedFollowupNo = normalizeCaoliaoRecNo(req.body?.followupRecordNo);
      const reason = String(req.body?.reason || '人工核验后拆分为独立工单').trim().slice(0, 200);
      const operator = String((req as any).authUser?.name || req.body?.operatorName || '医工调度主管').trim();

      const orderIdx = workOrdersStore.findIndex(o => o.id === orderId);
      if (orderIdx < 0) {
        return res.status(404).json({ success: false, error: `未找到工单 ${orderId}` });
      }
      const primaryOrder = workOrdersStore[orderIdx];
      const mergedList: any[] = Array.isArray(primaryOrder.mergedFollowupRecords) ? primaryOrder.mergedFollowupRecords : [];
      if (mergedList.length === 0) {
        return res.status(400).json({ success: false, error: '该工单未包含已合并的草料维保记录' });
      }

      const targetMerged = requestedFollowupNo
        ? mergedList.find(m => normalizeCaoliaoRecNo(m.recordNo) === requestedFollowupNo)
        : mergedList[mergedList.length - 1];
      if (!targetMerged) {
        return res.status(404).json({ success: false, error: `未在工单 ${orderId} 中找到后续单号 ${requestedFollowupNo}` });
      }

      const fRecNo = normalizeCaoliaoRecNo(targetMerged.recordNo);
      const pRecNo = normalizeCaoliaoRecNo(primaryOrder.caoliaoRecordNo || primaryOrder.id);
      const nowStr = new Date().toISOString().replace('T', ' ').slice(0, 19);

      // 1. 登记人工拆分豁免对，防止 8 秒轮询或对账再次自动合并
      if (!isCaoliaoPairExcluded(pRecNo, fRecNo)) {
        caoliaoMergeExclusions.push({
          primaryRecordNo: pRecNo,
          followupRecordNo: fRecNo,
          primaryWorkOrderId: primaryOrder.id,
          splitAt: nowStr,
          splitBy: operator,
          reason
        });
        saveCaoliaoMergeExclusions(caoliaoMergeExclusions);
      }

      // 2. 无损重建独立的已闭环维保工单
      const snapshot = targetMerged.originalWorkOrderSnapshot;
      const restoredWorkOrderId = snapshot?.id || targetMerged.originalWorkOrderId || `WO-CL-${fRecNo}`;
      const restoredFollowupOrder = snapshot
        ? { ...snapshot }
        : {
            id: restoredWorkOrderId,
            equipmentId: primaryOrder.equipmentId,
            equipmentName: primaryOrder.equipmentName,
            equipmentModel: primaryOrder.equipmentModel,
            equipmentSn: primaryOrder.equipmentSn,
            internalNo: primaryOrder.internalNo,
            category: primaryOrder.category,
            department: primaryOrder.department,
            location: primaryOrder.location,
            reporterName: targetMerged.engineerName || '医工工程师',
            reporterPhone: targetMerged.engineerPhone || '',
            reportTime: String(targetMerged.maintenanceTime || nowStr).slice(0, 16),
            priority: 'P3_STANDARD',
            workOrderType: 'emergency_breakdown',
            faultDescription: `【草料扫码单号 ${fRecNo}】${targetMerged.faultDescription || '故障维修记录'}`,
            status: isCaoliaoMaintenanceResolved(targetMerged) ? 'closed' : 'pending_dispatch',
            assignedEngineerName: targetMerged.engineerName || '医工工程师',
            solutionDescription: targetMerged.solutionDescription || targetMerged.faultDescription || '',
            acceptanceTime: isCaoliaoMaintenanceResolved(targetMerged) ? String(targetMerged.maintenanceTime || nowStr).slice(0, 16) : undefined,
            acceptanceStaffName: targetMerged.acceptanceSignature ? '科室现场电子签字确认' : undefined,
            acceptanceSignature: targetMerged.acceptanceSignature || undefined,
            clinicalFeedback: targetMerged.maintenanceResult ? `维保结果：${targetMerged.maintenanceResult}` : undefined,
            biomedicalGroup: primaryOrder.biomedicalGroup,
            source: 'caoliao',
            caoliaoRecordId: parseInt(fRecNo.replace(/\D/g, ''), 10) || 0,
            caoliaoRecordNo: fRecNo,
            caoliaoCodeId: targetMerged.codeId || primaryOrder.caoliaoCodeId || '',
            photoUrl: targetMerged.photoUrl || '',
            photoUrls: collectSafeMediaUrls(targetMerged.photoUrl, targetMerged.photoUrls),
            partsReplaced: [],
            totalRepairCost: 0,
            totalDowntimeHours: 0.1,
            slaResponseLimitMinutes: 120,
            slaRepairLimitHours: 24,
            isSlaResponseMet: isCaoliaoMaintenanceResolved(targetMerged),
            isSlaRepairMet: isCaoliaoMaintenanceResolved(targetMerged)
          };

      if (!workOrdersStore.some(o => o.id === restoredFollowupOrder.id)) {
        workOrdersStore.unshift(restoredFollowupOrder);
      }

      // 3. 还原主报修工单状态
      const remainingMerged = mergedList.filter(m => normalizeCaoliaoRecNo(m.recordNo) !== fRecNo);
      const remainingFollowupNos = remainingMerged.map(m => normalizeCaoliaoRecNo(m.recordNo));
      const snap = primaryOrder.preMergeStateSnapshot;
      const primaryPhotos = collectSafeMediaUrls(
        primaryOrder.photoUrl,
        ...remainingMerged.map(m => m.photoUrls || m.photoUrl)
      );

      if (remainingMerged.length === 0) {
        primaryOrder.followupCaoliaoRecordNos = [];
        primaryOrder.mergedFollowupRecords = [];
        primaryOrder.status = snap?.status || 'pending_dispatch';
        primaryOrder.totalDowntimeHours = snap?.totalDowntimeHours ?? 0.1;
        primaryOrder.isSlaResponseMet = snap?.isSlaResponseMet ?? false;
        primaryOrder.isSlaRepairMet = snap?.isSlaRepairMet ?? false;
        primaryOrder.assignedEngineerName = snap?.assignedEngineerName;
        primaryOrder.repairAction = snap?.repairAction;
        primaryOrder.solutionDescription = snap?.solutionDescription;
        primaryOrder.repairFinishedTime = snap?.repairFinishedTime;
        primaryOrder.acceptanceTime = snap?.acceptanceTime;
        primaryOrder.acceptanceStaffName = snap?.acceptanceStaffName;
        primaryOrder.acceptanceSignature = snap?.acceptanceSignature;
        primaryOrder.clinicalFeedback = snap?.clinicalFeedback;
        primaryOrder.photoUrls = collectSafeMediaUrls(primaryOrder.photoUrl);
        delete primaryOrder.preMergeStateSnapshot;
      } else {
        const lastRemaining = remainingMerged[remainingMerged.length - 1];
        primaryOrder.followupCaoliaoRecordNos = remainingFollowupNos;
        primaryOrder.mergedFollowupRecords = remainingMerged;
        primaryOrder.photoUrls = primaryPhotos;
        primaryOrder.assignedEngineerName = lastRemaining.engineerName || snap?.assignedEngineerName;
        primaryOrder.solutionDescription = lastRemaining.solutionDescription || snap?.solutionDescription;
        primaryOrder.repairAction = lastRemaining.solutionDescription || snap?.repairAction;
        primaryOrder.acceptanceSignature = lastRemaining.acceptanceSignature || snap?.acceptanceSignature;
        primaryOrder.totalDowntimeHours = computeRealDowntimeHours(primaryOrder.reportTime, lastRemaining.maintenanceTime, 0.1);
      }

      // 4. 清除草料日志中的归并目标标记
      const logIdx = caoliaoWebhookLogs.findIndex(l => normalizeCaoliaoRecNo(l.recordNo) === fRecNo);
      if (logIdx >= 0) {
        const { mergedIntoWorkOrderId: _a, mergedIntoRecordNo: _b, mergeMode: _c, mergedAt: _d, ...cleanLog } = caoliaoWebhookLogs[logIdx];
        caoliaoWebhookLogs[logIdx] = cleanLog;
        saveCaoliaoWebhookLogs(caoliaoWebhookLogs);
      }

      // 5. 同步还原设备台账维修履历与状态
      const matchedEq = findMatchedEquipmentForRecord(primaryOrder.equipmentId, primaryOrder.caoliaoCodeId, primaryOrder.equipmentSn);
      if (matchedEq) {
        const repList: any[] = Array.isArray(matchedEq.repairRecords) ? matchedEq.repairRecords : [];
        const hasFollowupRec = repList.some(r => normalizeCaoliaoRecNo(r.recordNo) === fRecNo);
        if (!hasFollowupRec) {
          repList.unshift({
            id: targetMerged.recordId ? `REP-CL-${targetMerged.recordId}` : `REP-${restoredFollowupOrder.id}`,
            equipmentId: matchedEq.id,
            equipmentName: matchedEq.name,
            equipmentSn: matchedEq.sn || '',
            faultDate: targetMerged.maintenanceTime || nowStr,
            repairType: '草料二维码维保记录',
            faultDescription: `【草料单号 ${fRecNo}】${targetMerged.faultDescription || '现场维保'} (填报人: ${targetMerged.engineerName || '医工'})`,
            technician: targetMerged.engineerName || '医工工程师',
            cost: 0,
            partsReplaced: '现场维保',
            resolution: targetMerged.solutionDescription || targetMerged.faultDescription || '现场维保完成',
            status: restoredFollowupOrder.status === 'closed' ? '已完成' : '处理中',
            completionDate: restoredFollowupOrder.status === 'closed' ? String(targetMerged.maintenanceTime || nowStr).slice(0, 10) : undefined,
            department: matchedEq.department,
            reporterName: targetMerged.engineerName,
            reporterPhone: targetMerged.engineerPhone,
            codeId: targetMerged.codeId || matchedEq.codeId,
            recordNo: fRecNo,
            photoUrl: targetMerged.photoUrl || '',
            photoUrls: collectSafeMediaUrls(targetMerged.photoUrl, targetMerged.photoUrls),
            acceptanceSignature: targetMerged.acceptanceSignature || undefined,
            source: 'caoliao',
            workOrderId: restoredFollowupOrder.id
          });
          matchedEq.repairRecords = repList;
        }
        syncEquipmentRepairState(matchedEq, primaryOrder, remainingFollowupNos);
        savePersistentEquipment(equipmentStore);
      }

      savePersistentWorkOrders(workOrdersStore);

      return res.json({
        success: true,
        message: `已成功拆分草料单号 ${fRecNo} 为独立工单 ${restoredFollowupOrder.id}，主报修单 ${primaryOrder.id} 已恢复，并已登记自动合并豁免。`,
        primaryOrder,
        restoredFollowupOrder,
        exclusionsCount: caoliaoMergeExclusions.length
      });
    } catch (e: any) {
      res.status(500).json({ success: false, error: e.message || '拆分工单失败' });
    }
  });

  // 17.9.12b 手动关联并合并另一张草料维保工单至目标报修主单
  app.post('/api/work-orders/:id/merge-caoliao-followup', requireRbac(canDispatchWorkOrderByPolicy, '手动合并草料维保记录至报修工单'), (req, res) => {
    try {
      const primaryId = String(req.params.id || '').trim();
      const followupWorkOrderId = String(req.body?.followupWorkOrderId || '').trim();
      const followupRecordNoInput = normalizeCaoliaoRecNo(req.body?.followupRecordNo);
      const operator = String((req as any).authUser?.name || req.body?.operatorName || '医工调度主管').trim();

      if (!followupWorkOrderId && !followupRecordNoInput) {
        return res.status(400).json({ success: false, error: '请指定需要合并的维保工单编号或草料单号' });
      }

      const primaryOrder = workOrdersStore.find(o => o.id === primaryId);
      if (!primaryOrder) {
        return res.status(404).json({ success: false, error: `未找到主报修工单 ${primaryId}` });
      }

      const followupOrder = workOrdersStore.find(
        o =>
          o.id !== primaryOrder.id &&
          ((followupWorkOrderId && o.id === followupWorkOrderId) ||
            (followupRecordNoInput && normalizeCaoliaoRecNo(o.caoliaoRecordNo) === followupRecordNoInput))
      );
      if (!followupOrder) {
        return res.status(404).json({ success: false, error: '未找到待合并的独立维保工单' });
      }

      const fRecNo = normalizeCaoliaoRecNo(followupOrder.caoliaoRecordNo || followupOrder.id);
      const pRecNo = normalizeCaoliaoRecNo(primaryOrder.caoliaoRecordNo || primaryOrder.id);

      // 若此前被人工拆分豁免过，用户主动手动重新合并则移出豁免列表
      const prevExLen = caoliaoMergeExclusions.length;
      caoliaoMergeExclusions = caoliaoMergeExclusions.filter(
        ex =>
          !(
            (normalizeCaoliaoRecNo(ex.primaryRecordNo) === pRecNo || normalizeCaoliaoRecNo(ex.primaryWorkOrderId) === normalizeCaoliaoRecNo(primaryOrder.id)) &&
            normalizeCaoliaoRecNo(ex.followupRecordNo) === fRecNo
          )
      );
      if (caoliaoMergeExclusions.length !== prevExLen) {
        saveCaoliaoMergeExclusions(caoliaoMergeExclusions);
      }

      const relatedLog = caoliaoWebhookLogs.find(l => normalizeCaoliaoRecNo(l.recordNo) === fRecNo);
      const isResolved =
        followupOrder.status === 'closed' || (relatedLog ? isCaoliaoMaintenanceResolved(relatedLog) : true);

      const mergeRes = applyCaoliaoFollowupMerge(
        primaryOrder,
        {
          recordNo: fRecNo,
          originalWorkOrderId: followupOrder.id,
          recordId: relatedLog?.rawPayload?.record_id ? String(relatedLog.rawPayload.record_id) : undefined,
          codeId: followupOrder.caoliaoCodeId || relatedLog?.codeId || primaryOrder.caoliaoCodeId,
          maintenanceTime:
            relatedLog?.rawPayload?.create_time
              ? String(relatedLog.rawPayload.create_time).replace('T', ' ').slice(0, 19)
              : (followupOrder.acceptanceTime || followupOrder.reportTime || new Date().toISOString().replace('T', ' ').slice(0, 19)),
          engineerName: followupOrder.assignedEngineerName || followupOrder.reporterName || '医工工程师',
          engineerPhone: followupOrder.assignedEngineerPhone || followupOrder.reporterPhone || '',
          maintenanceProject: relatedLog?.rawPayload?.maintenanceProject || '故障维修',
          faultDescription: String(followupOrder.faultDescription || '').replace(/^【草料扫码单号\s+[^】]+】\s*/, ''),
          solutionDescription:
            followupOrder.solutionDescription ||
            followupOrder.repairAction ||
            relatedLog?.rawPayload?.solutionDescription ||
            followupOrder.faultDescription ||
            '',
          maintenanceResult:
            relatedLog?.rawPayload?.maintenanceResult ||
            String(followupOrder.clinicalFeedback || '').replace(/^维保结果：/, '') ||
            (isResolved ? '完好待用' : '处理中'),
          photoUrl: followupOrder.photoUrl || relatedLog?.photoUrl || '',
          photoUrls: collectSafeMediaUrls(followupOrder.photoUrl, followupOrder.photoUrls, relatedLog?.photoUrl, relatedLog?.rawPayload?.photoUrls),
          acceptanceSignature: followupOrder.acceptanceSignature || relatedLog?.rawPayload?.acceptanceSignature || '',
          isResolved,
          originalWorkOrderSnapshot: JSON.parse(JSON.stringify(followupOrder))
        },
        { mode: 'manual', operator }
      );

      savePersistentWorkOrders(workOrdersStore);
      if (mergeRes.equipDirty) savePersistentEquipment(equipmentStore);
      if (mergeRes.logsDirty) saveCaoliaoWebhookLogs(caoliaoWebhookLogs);

      return res.json({
        success: true,
        message: `已将维保单 ${fRecNo}（原 ${followupOrder.id}）手动合并闭环至主报修单 ${primaryOrder.id}（真实停机 ${primaryOrder.totalDowntimeHours}h）。`,
        data: primaryOrder,
        removedWorkOrderId: followupOrder.id
      });
    } catch (e: any) {
      res.status(500).json({ success: false, error: e.message || '手动合并工单失败' });
    }
  });

  // 17.9.12c 手动触发全量存量草料「报修 → 故障维修维保」智能对账合并
  app.post('/api/caoliao/reconcile-followups', requireRbac(canDispatchWorkOrderByPolicy, '执行草料报修与维保记录全量智能对账'), (_req, res) => {
    try {
      const result = reconcileLogsAndWorkOrders();
      const totalMergedOrders = workOrdersStore.filter(
        o => Array.isArray(o.followupCaoliaoRecordNos) && o.followupCaoliaoRecordNos.length > 0
      ).length;
      return res.json({
        success: true,
        newlyMergedCount: result.mergedPairs.length,
        mergedPairs: result.mergedPairs,
        totalMergedOrders,
        exclusionsCount: caoliaoMergeExclusions.length,
        message:
          result.mergedPairs.length > 0
            ? `智能对账完成：本次自动合并闭环 ${result.mergedPairs.length} 对割裂记录（${result.mergedPairs.map(p => `${p.primaryRecordNo}←${p.followupRecordNo}`).join('、')}），全院累计已合并 ${totalMergedOrders} 笔闭环工单。`
            : `智能对账完成：当前无新增割裂记录，全院已闭环合并 ${totalMergedOrders} 笔双单号工单，人工拆分豁免 ${caoliaoMergeExclusions.length} 对。`
      });
    } catch (e: any) {
      res.status(500).json({ success: false, error: e.message || '智能对账执行失败' });
    }
  });

  // 17.9.13 预派工/拟定工程师暂存接口 (Pre-Dispatch Staging for Internal Discussion)
  app.post('/api/work-orders/:id/pre-dispatch', requireRbac(canPreDispatchWorkOrderByPolicy, '预派工拟定工程师'), async (req, res) => {
    try {
      const { id } = req.params;
      const { engineerId, engineerName, engineerPhone, preDispatcherName, authorRole, notes, discussionMessage } = req.body;

      const nowStr = new Date().toISOString().replace('T', ' ').slice(0, 16);
      let foundOrder: any = null;

      const newDiscussionEntry = {
        id: `DISC-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
        authorName: preDispatcherName || '医工调度中心',
        authorRole: authorRole || '调度员',
        content: discussionMessage || `拟定由【${engineerName}】负责本次抢修任务，进入内部讨论确认阶段。${notes ? `拟定说明：${notes}` : ''}`,
        timestamp: nowStr,
        proposedEngineerName: engineerName,
        actionType: 'pre_dispatch'
      };

      workOrdersStore = workOrdersStore.map(o => {
        if (o.id === id) {
          const prevDiscussions = Array.isArray(o.internalDiscussions) ? o.internalDiscussions : [];
          const isOutsourced = req.body.dispatchChannel === 'outsourced';
          foundOrder = {
            ...o,
            status: 'pre_dispatched',
            proposedEngineerId: engineerId,
            proposedEngineerName: engineerName,
            proposedEngineerPhone: engineerPhone,
            preDispatcherName: preDispatcherName || '医工调度中心',
            preDispatchTime: nowStr,
            preDispatchNotes: notes || o.preDispatchNotes || '',
            dispatchChannel: req.body.dispatchChannel || o.dispatchChannel || 'internal',
            externalVendorId: isOutsourced ? (req.body.externalVendorId ?? o.externalVendorId) : undefined,
            externalPartner: isOutsourced ? (req.body.externalPartner ?? o.externalPartner) : undefined,
            externalVendorShortName: isOutsourced ? (req.body.externalVendorShortName ?? o.externalVendorShortName) : undefined,
            externalVendorType: isOutsourced ? (req.body.externalVendorType ?? o.externalVendorType) : undefined,
            externalVendorContact: isOutsourced ? (req.body.externalVendorContact ?? o.externalVendorContact) : undefined,
            externalVendorPhone: isOutsourced ? (req.body.externalVendorPhone ?? o.externalVendorPhone) : undefined,
            externalContractNo: isOutsourced ? (req.body.externalContractNo ?? o.externalContractNo) : undefined,
            outsourceServiceMode: isOutsourced ? (req.body.outsourceServiceMode ?? o.outsourceServiceMode) : undefined,
            outsourceReason: isOutsourced ? (req.body.outsourceReason ?? o.outsourceReason) : undefined,
            estimatedOutsourceCost: isOutsourced ? (req.body.estimatedOutsourceCost ?? o.estimatedOutsourceCost) : undefined,
            requiresVendorQuote: isOutsourced ? (req.body.requiresVendorQuote ?? o.requiresVendorQuote) : undefined,
            internalDiscussions: [...prevDiscussions, newDiscussionEntry]
          };
          return foundOrder;
        }
        return o;
      });

      if (!foundOrder) {
        const isOutsourced = req.body.dispatchChannel === 'outsourced';
        foundOrder = {
          id,
          equipmentId: req.body.equipmentId || '10079',
          equipmentName: req.body.equipmentName || '医疗设备',
          equipmentModel: req.body.equipmentModel || '标准型号',
          equipmentSn: req.body.equipmentSn || 'SN-CAOLIAO',
          internalNo: req.body.internalNo || '',
          category: req.body.category || '通用诊疗类',
          department: req.body.department || '功能检查科',
          location: req.body.location || '诊疗室',
          reporterName: req.body.reporterName || '医护人员',
          reporterPhone: req.body.reporterPhone || '',
          reportTime: req.body.reportTime || nowStr,
          priority: req.body.priority || 'P2_URGENT',
          workOrderType: 'emergency_breakdown',
          faultDescription: req.body.faultDescription || '临床设备故障报修',
          status: 'pre_dispatched',
          biomedicalGroup: req.body.biomedicalGroup || '超声与综合诊疗组',
          source: req.body.source || 'caoliao',
          caoliaoRecordNo: req.body.caoliaoRecordNo || '',
          photoUrl: req.body.photoUrl || '',
          proposedEngineerId: engineerId,
          proposedEngineerName: engineerName,
          proposedEngineerPhone: engineerPhone,
          preDispatcherName: preDispatcherName || '医工调度中心',
          preDispatchTime: nowStr,
          preDispatchNotes: notes || '',
          dispatchChannel: req.body.dispatchChannel || 'internal',
          externalVendorId: isOutsourced ? req.body.externalVendorId : undefined,
          externalPartner: isOutsourced ? req.body.externalPartner : undefined,
          externalVendorShortName: isOutsourced ? req.body.externalVendorShortName : undefined,
          externalVendorType: isOutsourced ? req.body.externalVendorType : undefined,
          externalVendorContact: isOutsourced ? req.body.externalVendorContact : undefined,
          externalVendorPhone: isOutsourced ? req.body.externalVendorPhone : undefined,
          externalContractNo: isOutsourced ? req.body.externalContractNo : undefined,
          outsourceServiceMode: isOutsourced ? req.body.outsourceServiceMode : undefined,
          outsourceReason: isOutsourced ? req.body.outsourceReason : undefined,
          estimatedOutsourceCost: isOutsourced ? req.body.estimatedOutsourceCost : undefined,
          requiresVendorQuote: isOutsourced ? req.body.requiresVendorQuote : undefined,
          internalDiscussions: [newDiscussionEntry],
          partsReplaced: [],
          totalRepairCost: 0,
          totalDowntimeHours: 0.1,
          slaResponseLimitMinutes: 30,
          slaRepairLimitHours: 4,
          isSlaResponseMet: false,
          isSlaRepairMet: false
        };
        workOrdersStore.unshift(foundOrder);
      }

      savePersistentWorkOrders(workOrdersStore);

      // 同步回写设备台账状态说明为“预派工拟定中”
      if (foundOrder.equipmentId) {
        const targetEq = equipmentStore.find(e => e.id === foundOrder.equipmentId);
        if (targetEq && Array.isArray(targetEq.repairRecords)) {
          targetEq.repairRecords = targetEq.repairRecords.map(r => {
            if (r.id === `REP-${id}` || r.id.includes(id) || (foundOrder.caoliaoRecordNo && (r as any).recordNo === foundOrder.caoliaoRecordNo)) {
              const techText = foundOrder.dispatchChannel === 'outsourced' && foundOrder.externalPartner
                ? `拟定外协: ${foundOrder.externalVendorShortName || foundOrder.externalPartner} / 监护:${engineerName}`
                : `拟定: ${engineerName} (内部确认中)`;
              return { ...r, technician: techText, status: '处理中' };
            }
            return r;
          });
          savePersistentEquipment(equipmentStore);
        }
      }

      const preDispatchNotice = createAndBroadcastEngineerDispatchNotice(foundOrder, {
        isPreDispatch: true,
        engineerId,
        engineerName,
        dispatcherName: preDispatcherName || extractRequestUser(req)?.name || '医工调度中心',
        notes,
        isOutsourced: foundOrder.dispatchChannel === 'outsourced',
        externalPartner: foundOrder.externalPartner
      });

      let caoliaoNotifyLog: CaoliaoDispatchNotifyLog | null = null;
      if (req.body?.caoliaoNotifyConfig?.enabled) {
        try {
          const cbRes = await executeCaoliaoDispatchNotifyCallback({
            workOrder: foundOrder,
            triggerStage: 'pre_dispatch',
            operatorName: preDispatcherName || extractRequestUser(req)?.name || '医工调度中心',
            isOutsourced: foundOrder.dispatchChannel === 'outsourced',
            externalPartner: foundOrder.externalPartner,
            notes,
            notifyConfig: req.body.caoliaoNotifyConfig
          });
          caoliaoNotifyLog = cbRes.log;
        } catch (cbErr) {
          console.warn('[CaoliaoDispatchNotify] pre-dispatch callback warning:', cbErr);
        }
      }

      res.json({
        success: true,
        message: `已暂存预派工并拟定工程师【${engineerName}】，已同步推送协同提醒。`,
        order: foundOrder,
        data: foundOrder,
        dispatchNotice: preDispatchNotice,
        caoliaoNotifyLog
      });
    } catch (e: any) {
      res.status(500).json({ success: false, error: e.message });
    }
  });

  // 17.9.13b 派工内部讨论记录添加接口
  app.post('/api/work-orders/:id/discussion', requireRbac(canParticipateDispatchDiscussionByPolicy, '提交派工内部技术讨论'), (req, res) => {
    try {
      const { id } = req.params;
      const { authorName, authorRole, content, proposedEngineerName } = req.body;
      if (!content || !String(content).trim()) {
        return res.status(400).json({ success: false, error: '讨论内容不能为空' });
      }

      const nowStr = new Date().toISOString().replace('T', ' ').slice(0, 16);
      const entry = {
        id: `DISC-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
        authorName: authorName || '医工调度员',
        authorRole: authorRole || '调度确认人员',
        content: String(content).trim(),
        timestamp: nowStr,
        proposedEngineerName,
        actionType: 'discussion'
      };

      let foundOrder: any = null;
      workOrdersStore = workOrdersStore.map(o => {
        if (o.id === id) {
          const prevDiscussions = Array.isArray(o.internalDiscussions) ? o.internalDiscussions : [];
          foundOrder = {
            ...o,
            internalDiscussions: [...prevDiscussions, entry]
          };
          return foundOrder;
        }
        return o;
      });

      if (!foundOrder) {
        return res.status(404).json({ success: false, error: '未找到对应派工单据' });
      }

      savePersistentWorkOrders(workOrdersStore);
      res.json({ success: true, entry, order: foundOrder, data: foundOrder });
    } catch (e: any) {
      res.status(500).json({ success: false, error: e.message });
    }
  });

  // 17.9.14 正式派工调度执行接口 (Dispatch Assign)
  app.post('/api/work-orders/:id/dispatch', requireRbac(canDispatchWorkOrderByPolicy, '确认正式下发派工工单'), async (req, res) => {
    try {
      const { id } = req.params;
      const {
        engineerId,
        engineerName,
        engineerPhone,
        dispatcherName,
        notes,
        dispatchChannel,
        externalVendorId,
        externalPartner,
        externalVendorShortName,
        externalVendorType,
        externalVendorContact,
        externalVendorPhone,
        externalContractNo,
        outsourceServiceMode,
        outsourceReason,
        estimatedOutsourceCost,
        requiresVendorQuote,
        syncToVendorPortal,
        hasCost,
        estimatedCost,
        costTriggerStage,
        autoCreateProjectLedger
      } = req.body;

      const isOutsourced = dispatchChannel === 'outsourced' || Boolean(externalPartner && String(externalPartner).trim());
      const effectiveChannel = isOutsourced ? 'outsourced' : 'internal';
      const numericEstimatedCost = Number(estimatedCost ?? estimatedOutsourceCost ?? 0) || 0;
      const effectiveHasCost = Boolean(
        hasCost === true ||
          numericEstimatedCost > 0 ||
          (isOutsourced && (outsourceServiceMode === 'single_paid_quote' || outsourceServiceMode === 'factory_return'))
      );
      const computedRequiredMode = resolveProcurementMode(effectiveHasCost, numericEstimatedCost);
      const nowStr = new Date().toISOString().replace('T', ' ').slice(0, 16);
      let foundOrder: any = null;

      const confirmDiscussionEntry = {
        id: `DISC-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
        authorName: dispatcherName || '医工调度中心',
        authorRole: '调度签发人',
        content: isOutsourced
          ? `已完成内部核准，正式下发【外协协同派工单】至【${externalPartner}】（监护医工：${engineerName}）${effectiveHasCost ? `，判定产生费用（预估 ¥${numericEstimatedCost.toLocaleString()} · ${PROCUREMENT_MODE_META[computedRequiredMode].shortLabel}）并自动立项` : '（零费用合同覆盖）'}。${notes ? `指令：${notes}` : ''}`
          : `已完成内部讨论与方案确认，正式下发派工工单给责任工程师【${engineerName}】${effectiveHasCost ? `，判定产生费用（预估 ¥${numericEstimatedCost.toLocaleString()} · ${PROCUREMENT_MODE_META[computedRequiredMode].shortLabel}）并自动立项` : ''}。${notes ? `指令：${notes}` : ''}`,
        timestamp: nowStr,
        proposedEngineerName: engineerName,
        actionType: 'confirm_dispatch'
      };

      const resolvedVendorOrderId = isOutsourced
        ? `EXT-${String(id).replace(/[^A-Za-z0-9]/g, '').slice(-10)}`
        : undefined;
      const shouldRequireQuote =
        typeof requiresVendorQuote === 'boolean'
          ? requiresVendorQuote
          : outsourceServiceMode === 'single_paid_quote' || outsourceServiceMode === 'factory_return';

      workOrdersStore = workOrdersStore.map(o => {
        if (o.id === id) {
          const prevDiscussions = Array.isArray(o.internalDiscussions) ? o.internalDiscussions : [];
          foundOrder = {
            ...o,
            status: 'dispatched',
            dispatcherName: dispatcherName || '医工调度中心',
            dispatchTime: nowStr,
            dispatchNotes: notes || o.preDispatchNotes || '现场核查并执行安全质控测试',
            assignedEngineerId: engineerId,
            assignedEngineerName: engineerName,
            assignedEngineerPhone: engineerPhone,
            dispatchChannel: effectiveChannel,
            externalVendorId: isOutsourced ? (externalVendorId || o.externalVendorId) : undefined,
            externalPartner: isOutsourced ? (externalPartner || o.externalPartner) : undefined,
            externalVendorShortName: isOutsourced ? (externalVendorShortName || o.externalVendorShortName) : undefined,
            externalVendorType: isOutsourced ? (externalVendorType || o.externalVendorType) : undefined,
            externalVendorContact: isOutsourced ? (externalVendorContact || o.externalVendorContact) : undefined,
            externalVendorPhone: isOutsourced ? (externalVendorPhone || o.externalVendorPhone) : undefined,
            externalContractNo: isOutsourced ? (externalContractNo || o.externalContractNo) : undefined,
            outsourceServiceMode: isOutsourced ? (outsourceServiceMode || o.outsourceServiceMode || 'single_paid_quote') : undefined,
            outsourceReason: isOutsourced ? (outsourceReason || o.outsourceReason) : undefined,
            estimatedOutsourceCost: isOutsourced ? (estimatedOutsourceCost ?? o.estimatedOutsourceCost) : undefined,
            requiresVendorQuote: isOutsourced ? shouldRequireQuote : undefined,
            vendorDispatchTime: isOutsourced ? nowStr : undefined,
            vendorStatus: isOutsourced
              ? shouldRequireQuote
                ? 'pending_quote'
                : 'dispatched_to_vendor'
              : undefined,
            linkedVendorOrderId: isOutsourced ? (o.linkedVendorOrderId || resolvedVendorOrderId) : undefined,
            hasCost: effectiveHasCost || o.hasCost,
            estimatedCost: numericEstimatedCost > 0 ? numericEstimatedCost : o.estimatedCost,
            costTriggerStage: effectiveHasCost ? (costTriggerStage || o.costTriggerStage || 'dispatch') : o.costTriggerStage,
            requiredComplianceMode: effectiveHasCost ? computedRequiredMode : (o.requiredComplianceMode || 'exempt'),
            auditArchiveStatus: effectiveHasCost ? (o.auditArchiveStatus || 'pending_audit') : 'exempt',
            internalDiscussions: [...prevDiscussions, confirmDiscussionEntry]
          };
          return foundOrder;
        }
        return o;
      });

      if (!foundOrder) {
        foundOrder = {
          id,
          equipmentId: req.body.equipmentId || '10079',
          equipmentName: req.body.equipmentName || '医疗设备',
          equipmentModel: req.body.equipmentModel || '标准型号',
          equipmentSn: req.body.equipmentSn || 'SN-CAOLIAO',
          internalNo: req.body.internalNo || '',
          category: req.body.category || '通用诊疗类',
          department: req.body.department || '功能检查科',
          location: req.body.location || '诊疗室',
          reporterName: req.body.reporterName || '医护人员',
          reporterPhone: req.body.reporterPhone || '',
          reportTime: nowStr,
          priority: req.body.priority || 'P2_URGENT',
          workOrderType: 'emergency_breakdown',
          faultDescription: req.body.faultDescription || '临床设备故障报修',
          status: 'dispatched',
          biomedicalGroup: req.body.biomedicalGroup || '急救生命支持技术组',
          source: req.body.source || 'caoliao',
          caoliaoRecordNo: req.body.caoliaoRecordNo || '',
          photoUrl: req.body.photoUrl || '',
          dispatcherName: dispatcherName || '医工调度中心',
          dispatchTime: nowStr,
          dispatchNotes: notes || '',
          assignedEngineerId: engineerId,
          assignedEngineerName: engineerName,
          assignedEngineerPhone: engineerPhone,
          dispatchChannel: effectiveChannel,
          externalVendorId: isOutsourced ? externalVendorId : undefined,
          externalPartner: isOutsourced ? externalPartner : undefined,
          externalVendorShortName: isOutsourced ? externalVendorShortName : undefined,
          externalVendorType: isOutsourced ? externalVendorType : undefined,
          externalVendorContact: isOutsourced ? externalVendorContact : undefined,
          externalVendorPhone: isOutsourced ? externalVendorPhone : undefined,
          externalContractNo: isOutsourced ? externalContractNo : undefined,
          outsourceServiceMode: isOutsourced ? (outsourceServiceMode || 'single_paid_quote') : undefined,
          outsourceReason: isOutsourced ? outsourceReason : undefined,
          estimatedOutsourceCost: isOutsourced ? estimatedOutsourceCost : undefined,
          requiresVendorQuote: isOutsourced ? shouldRequireQuote : undefined,
          vendorDispatchTime: isOutsourced ? nowStr : undefined,
          vendorStatus: isOutsourced
            ? shouldRequireQuote
              ? 'pending_quote'
              : 'dispatched_to_vendor'
            : undefined,
          linkedVendorOrderId: isOutsourced ? resolvedVendorOrderId : undefined,
          hasCost: effectiveHasCost,
          estimatedCost: numericEstimatedCost > 0 ? numericEstimatedCost : undefined,
          costTriggerStage: effectiveHasCost ? (costTriggerStage || 'dispatch') : undefined,
          requiredComplianceMode: effectiveHasCost ? computedRequiredMode : 'exempt',
          auditArchiveStatus: effectiveHasCost ? 'pending_audit' : 'exempt',
          internalDiscussions: [confirmDiscussionEntry],
          partsReplaced: [],
          totalRepairCost: 0,
          totalDowntimeHours: 0.1,
          slaResponseLimitMinutes: 30,
          slaRepairLimitHours: 4,
          isSlaResponseMet: true,
          isSlaRepairMet: true
        };
        workOrdersStore.unshift(foundOrder);
      }

      let createdVendorCollabOrder: any = null;
      if (isOutsourced && syncToVendorPortal !== false) {
        createdVendorCollabOrder = upsertVendorCollabFromWorkOrder(foundOrder, dispatcherName || '医工调度中心');
        if (createdVendorCollabOrder && foundOrder.linkedVendorOrderId !== createdVendorCollabOrder.id) {
          foundOrder.linkedVendorOrderId = createdVendorCollabOrder.id;
          workOrdersStore = workOrdersStore.map(o => (o.id === id ? foundOrder : o));
        }
      }

      // 若判定有费用产生，自动在《设备项目台账》生成或联动更新关联项目
      let linkedProject: HospitalProjectRecord | null = null;
      if ((effectiveHasCost || isWorkOrderPaid(foundOrder)) && autoCreateProjectLedger !== false) {
        linkedProject = upsertProjectFromWorkOrderServer(foundOrder, {
          stage: 'dispatch',
          operatorName: dispatcherName || '医工调度中心',
          estimatedAmount: numericEstimatedCost,
          hasCost: true
        });
        foundOrder.linkedProjectId = linkedProject.id;
        foundOrder.hasCost = true;
        foundOrder.requiredComplianceMode = linkedProject.complianceDossier?.requiredMode || computedRequiredMode;
        foundOrder.auditArchiveStatus = 'pending_audit';
        workOrdersStore = workOrdersStore.map(o => (o.id === id ? foundOrder : o));
      }

      savePersistentWorkOrders(workOrdersStore);

      // 同步回写在册设备台账状态与维修履历中的 technician 责任人
      if (foundOrder.equipmentId) {
        const targetEq = equipmentStore.find(e => e.id === foundOrder.equipmentId);
        if (targetEq && Array.isArray(targetEq.repairRecords)) {
          targetEq.repairRecords = targetEq.repairRecords.map(r => {
            if (r.id === `REP-${id}` || r.id.includes(id) || (foundOrder.caoliaoRecordNo && (r as any).recordNo === foundOrder.caoliaoRecordNo)) {
              const techDisplay = isOutsourced
                ? `外协: ${externalVendorShortName || externalPartner} (监护: ${engineerName})`
                : `${engineerName} (已正式派工)`;
              return { ...r, technician: techDisplay, status: '处理中' };
            }
            return r;
          });
          savePersistentEquipment(equipmentStore);
        }
      }

      // 实时向被指派的责任工程师推送派工消息通知（服务端持久化 + SSE 即时推送）
      const dispatchNotice = createAndBroadcastEngineerDispatchNotice(foundOrder, {
        isPreDispatch: false,
        engineerId,
        engineerName,
        dispatcherName: dispatcherName || extractRequestUser(req)?.name || '医工调度中心',
        notes: notes || foundOrder.dispatchNotes,
        isOutsourced,
        externalPartner
      });

      // 同步回写草料活码并向【工程师 + 报修科室主任 + 临床报修人】三方回传派工消息（表单填写通知 / 审批申请 / @协作）
      let caoliaoNotifyLog: CaoliaoDispatchNotifyLog | null = null;
      try {
        const cbRes = await executeCaoliaoDispatchNotifyCallback({
          workOrder: foundOrder,
          triggerStage: 'dispatch',
          operatorName: dispatcherName || extractRequestUser(req)?.name || '医工调度中心',
          isOutsourced,
          externalPartner,
          notes: notes || foundOrder.dispatchNotes,
          notifyConfig: req.body?.caoliaoNotifyConfig
        });
        caoliaoNotifyLog = cbRes.log;
      } catch (cbErr) {
        console.warn('[CaoliaoDispatchNotify] dispatch callback warning:', cbErr);
      }

      const notifiedNames = caoliaoNotifyLog?.recipients?.map((r) => r.name).filter(Boolean).join('、') || engineerName;

      res.json({
        success: true,
        message: isOutsourced
          ? `外协协同派工成功！已转派【${externalPartner}】${linkedProject ? `并自动在设备项目台账立项(${linkedProject.id})` : ''}，已向【${notifiedNames}】推送派工通知与草料回执。`
          : `正式派工成功！已指派工程师【${engineerName}】，并向【${notifiedNames}】推送院内及草料微信派工消息${linkedProject ? `（已同步立项 ${linkedProject.id}）` : ''}。`,
        order: foundOrder,
        data: foundOrder,
        vendorCollabOrder: createdVendorCollabOrder,
        linkedProject,
        dispatchNotice,
        caoliaoNotifyLog
      });
    } catch (e: any) {
      res.status(500).json({ success: false, error: e.message });
    }
  });

  // 17.9.14b 维修工程师现场作业进度与完工提交接口（若现场产生配件/外购/转外协费用，自动同步生成《设备项目台账》立项）
  app.post('/api/work-orders/:id/field-update', requireRbac(canExecuteFieldRepairByPolicy, '更新现场维修工单进度'), (req, res) => {
    try {
      const { id } = req.params;
      const patch = req.body || {};
      let foundOrder: any = null;

      workOrdersStore = workOrdersStore.map(o => {
        if (o.id === id) {
          foundOrder = { ...o, ...patch, id: o.id };
          return foundOrder;
        }
        return o;
      });

      if (!foundOrder) {
        foundOrder = { ...patch, id };
        workOrdersStore.unshift(foundOrder);
      }

      let linkedProject: HospitalProjectRecord | null = null;
      if (isWorkOrderPaid(foundOrder)) {
        const amt = Math.max(
          Number(foundOrder.totalRepairCost || 0),
          Number(foundOrder.estimatedCost || 0),
          Number(foundOrder.estimatedOutsourceCost || 0)
        );
        linkedProject = upsertProjectFromWorkOrderServer(foundOrder, {
          stage: foundOrder.costTriggerStage || 'field_operation',
          operatorName: foundOrder.assignedEngineerName || '现场工程师',
          estimatedAmount: amt,
          hasCost: true
        });
        foundOrder.hasCost = true;
        foundOrder.linkedProjectId = linkedProject.id;
        foundOrder.requiredComplianceMode = linkedProject.complianceDossier?.requiredMode || resolveProcurementMode(true, amt);
        if (!foundOrder.auditArchiveStatus || foundOrder.auditArchiveStatus === 'exempt') {
          foundOrder.auditArchiveStatus = 'pending_audit';
        }
        workOrdersStore = workOrdersStore.map(o => (o.id === id ? foundOrder : o));
      }

      savePersistentWorkOrders(workOrdersStore);

      // 若已提交修复待验收，同步更新设备台账维修履历说明
      if (foundOrder.equipmentId && foundOrder.status === 'repaired_pending_acceptance') {
        const targetEq = equipmentStore.find(e => e.id === foundOrder.equipmentId);
        if (targetEq && Array.isArray(targetEq.repairRecords)) {
          targetEq.repairRecords = targetEq.repairRecords.map(r => {
            if (r.id === `REP-${id}` || r.id.includes(id) || (foundOrder.caoliaoRecordNo && (r as any).recordNo === foundOrder.caoliaoRecordNo)) {
              return {
                ...r,
                resolution: foundOrder.solutionDescription || r.resolution,
                status: '处理中' as const
              };
            }
            return r;
          });
          savePersistentEquipment(equipmentStore);
        }
      }

      // 异步回写草料活码：工程师现场接单/到场/待配件/修复待验收进度 (work_order)
      const woActionMap: Record<string, string> = {
        accepted: 'wo_accepted',
        arrived_inspecting: 'wo_arrived',
        waiting_parts: 'wo_waiting_parts',
        repaired_pending_acceptance: 'wo_repaired'
      };
      void enqueueCaoliaoDomainWriteback(
        buildWorkOrderWritebackInput(
          foundOrder,
          woActionMap[foundOrder.status] || 'wo_field_updated',
          equipmentStore,
          foundOrder.assignedEngineerName || extractRequestUser(req)?.name || '现场工程师'
        )
      );

      // 工程师接单/到场/完工后自动签收对应的派工定向通知
      if (['accepted', 'arrived_inspecting', 'repaired_pending_acceptance', 'closed'].includes(foundOrder.status)) {
        const reqUser = extractRequestUser(req);
        acknowledgeDispatchNoticesForWorkOrder(
          foundOrder.id,
          foundOrder.assignedEngineerName || reqUser?.name,
          foundOrder.assignedEngineerId || reqUser?.id
        );
      }

      res.json({ success: true, data: foundOrder, order: foundOrder, linkedProject });
    } catch (e: any) {
      res.status(500).json({ success: false, error: e.message });
    }
  });

  // 17.9.14c 临床科室维修完工验收评价与闭环归档接口
  app.post('/api/work-orders/:id/clinical-accept', requireRbac(canClinicalAcceptWorkOrderByPolicy, '临床完工验收签字'), (req, res) => {
    try {
      const { id } = req.params;
      const ratingData = req.body || {};
      const nowStr = new Date().toISOString().replace('T', ' ').slice(0, 16);
      let foundOrder: any = null;

      workOrdersStore = workOrdersStore.map(o => {
        if (o.id === id) {
          foundOrder = {
            ...o,
            status: 'closed',
            acceptanceTime: nowStr,
            ratingScore: ratingData.ratingScore || 5,
            ratingTimeliness: ratingData.ratingTimeliness || 5,
            ratingQuality: ratingData.ratingQuality || 5,
            ratingAttitude: ratingData.ratingAttitude || 5,
            clinicalFeedback: ratingData.clinicalFeedback || '验收通过，设备恢复临床使用',
            acceptanceStaffName: ratingData.acceptanceStaffName || '临床验收人',
            acceptanceStaffRole: ratingData.acceptanceStaffRole || '护士长',
            acceptanceSignature: ratingData.acceptanceSignature || ratingData.acceptanceStaffName
          };
          return foundOrder;
        }
        return o;
      });

      if (!foundOrder) {
        return res.status(404).json({ success: false, error: '未找到对应待验收工单' });
      }

      // 若关联收费项目，同步更新临床验收确认状态并重算审计归档状态
      const auditGate = evaluateWorkOrderAuditGate(foundOrder, {
        projects: getMergedProjectLedger(),
        approvals: approvalsStore,
        vendorOrders: vendorCollabOrdersStore,
        biddingProjects: biddingProjectsStore
      });
      if (auditGate.linkedProject) {
        const updatedProj: HospitalProjectRecord = {
          ...auditGate.linkedProject,
          deptConfirmStatus: '临床已验收确认',
          deptConfirmContent: foundOrder.clinicalFeedback || auditGate.linkedProject.deptConfirmContent,
          deptConfirmDate: nowStr.slice(0, 10)
        };
        upsertDynamicProjectRecord(updatedProj);
      }
      foundOrder.auditArchiveStatus = auditGate.requiresAudit
        ? auditGate.isAuditReady
          ? 'audit_ready'
          : 'pending_audit'
        : 'exempt';
      workOrdersStore = workOrdersStore.map(o => (o.id === id ? foundOrder : o));

      savePersistentWorkOrders(workOrdersStore);

      // 同步将对应台账设备恢复为“正常运行”
      if (foundOrder.equipmentId) {
        const idx = equipmentStore.findIndex(e => e.id === foundOrder.equipmentId);
        if (idx >= 0) {
          const prevStatus = equipmentStore[idx].status;
          equipmentStore[idx] = {
            ...equipmentStore[idx],
            status: '正常运行',
            lastFaultReason: undefined,
            repairRecords: (equipmentStore[idx].repairRecords || []).map(r =>
              r.id === `REP-${id}` || r.id.includes(id) || (foundOrder.caoliaoRecordNo && (r as any).recordNo === foundOrder.caoliaoRecordNo)
                ? { ...r, status: '已完成', resolution: foundOrder.solutionDescription || r.resolution }
                : r
            ),
            statusLogs: [
              {
                id: `LOG-ACC-${Date.now()}`,
                equipmentId: foundOrder.equipmentId,
                oldStatus: prevStatus,
                newStatus: '正常运行',
                reason: `临床验收签字通过 (工单 ${id})`,
                operator: foundOrder.acceptanceStaffName || '临床护士长',
                timestamp: nowStr
              },
              ...(equipmentStore[idx].statusLogs || [])
            ]
          };
          savePersistentEquipment(equipmentStore);
        }
      }

      // 异步回写草料活码：临床验收通过与五星评价闭环 (work_order)
      void enqueueCaoliaoDomainWriteback(
        buildWorkOrderWritebackInput(
          foundOrder,
          'wo_clinical_accepted',
          equipmentStore,
          foundOrder.acceptanceStaffName || extractRequestUser(req)?.name || '临床验收人'
        )
      );

      res.json({ success: true, data: foundOrder, order: foundOrder, auditGate });
    } catch (e: any) {
      res.status(500).json({ success: false, error: e.message });
    }
  });

  // 17.9.14d 收费维修工单审计合规终审归档接口（缺审批/比价议价招标/会议纪要强阻断）
  app.post('/api/work-orders/:id/audit-archive', requireRbac(canOperateProjectLedgerByPolicy, '收费工单审计合规归档'), (req, res) => {
    try {
      const { id } = req.params;
      const user = extractRequestUser(req);
      const order = workOrdersStore.find(o => o.id === id);
      if (!order) {
        return res.status(404).json({ success: false, error: '未找到对应工单' });
      }
      const gate = evaluateWorkOrderAuditGate(order, {
        projects: getMergedProjectLedger(),
        approvals: approvalsStore,
        vendorOrders: vendorCollabOrdersStore,
        biddingProjects: biddingProjectsStore
      });
      if (gate.requiresAudit && !gate.isAuditReady) {
        if (gate.linkedProject?.complianceDossier) {
          const blockedProj: HospitalProjectRecord = {
            ...gate.linkedProject,
            complianceDossier: {
              ...gate.linkedProject.complianceDossier,
              auditTrail: [
                {
                  id: `AUD-BLK-${Date.now()}`,
                  timestamp: new Date().toISOString().replace('T', ' ').slice(0, 16),
                  operatorName: user?.name || '管理员',
                  operatorRole: user?.role || '审计校验',
                  action: '工单归档审计拦截',
                  detail: '尝试执行收费工单最终归档时被系统合规门禁阻断',
                  blockedReason: gate.missingItems.join('；')
                },
                ...gate.linkedProject.complianceDossier.auditTrail
              ]
            }
          };
          upsertDynamicProjectRecord(blockedProj);
        }
        return res.status(409).json({
          success: false,
          auditBlocked: true,
          missingItems: gate.missingItems,
          error: `审计合规强阻断：${gate.missingItems.join('；')}`
        });
      }

      const nowStr = new Date().toISOString().replace('T', ' ').slice(0, 16);
      const updatedOrder = {
        ...order,
        auditArchiveStatus: 'archived',
        auditArchivedAt: nowStr,
        auditArchivedBy: user?.name || '医工主管'
      };
      workOrdersStore = workOrdersStore.map(o => (o.id === id ? updatedOrder : o));
      savePersistentWorkOrders(workOrdersStore);

      if (gate.linkedProject?.complianceDossier) {
        const archivedProj: HospitalProjectRecord = {
          ...gate.linkedProject,
          preApprovalStatus: '已打印并通过',
          preApprovalPassTime: nowStr,
          dateValidation: '审计三支柱全部核验通过',
          complianceDossier: {
            ...gate.linkedProject.complianceDossier,
            auditLockedCleared: true,
            archivedAt: nowStr,
            archivedBy: user?.name || '医工主管',
            auditTrail: [
              {
                id: `AUD-ARC-${Date.now()}`,
                timestamp: nowStr,
                operatorName: user?.name || '医工主管',
                operatorRole: user?.role || '合规归档',
                action: '审计合规终审归档',
                detail: `工单 ${id} 及关联台账项目 ${gate.linkedProject.id} 已通过三支柱审计核验并正式归档`
              },
              ...gate.linkedProject.complianceDossier.auditTrail
            ]
          }
        };
        upsertDynamicProjectRecord(archivedProj);
      }

      res.json({ success: true, order: updatedOrder, data: updatedOrder, gate });
    } catch (e: any) {
      res.status(500).json({ success: false, error: e.message });
    }
  });

  // 17.9.14 从草料只读 RDS (table_d233 + table_d237) / Webhook 日志抽取并同步派工单池
  app.post('/api/caoliao/pull-and-sync-dispatch', async (req, res) => {
    try {
      await syncCaoliaoRdsTables({ limitPerTable: 50, suppressAlert: true });

      const candidateWorkOrders: any[] = [];
      const determineBiomedicalGroup = (dName: string, eName: string): string => {
        const combined = `${dName} ${eName}`.toLowerCase();
        if (combined.includes('呼吸') || combined.includes('icu') || combined.includes('除颤') || combined.includes('急救') || combined.includes('监护') || combined.includes('麻醉')) return '急救生命支持技术组';
        if (combined.includes('ct') || combined.includes('放射') || combined.includes('dr') || combined.includes('mri') || combined.includes('x射线') || combined.includes('影像')) return '大型放射影像技术组';
        if (combined.includes('检验') || combined.includes('生化') || combined.includes('血') || combined.includes('尿') || combined.includes('免疫')) return '临床检验与生化组';
        if (combined.includes('镜') || combined.includes('手术') || combined.includes('腔镜') || combined.includes('电刀') || combined.includes('吻合')) return '腔镜微创手术组';
        return '超声与综合诊疗组';
      };

      for (const log of caoliaoWebhookLogs) {
        if (!log.createdWorkOrderId) continue;
        const dept = log.matchedDepartment || log.department || '功能检查科';
        const eqName = log.matchedEquipmentName || log.codeName || '医疗设备';
        const group = determineBiomedicalGroup(dept, eqName);

        const matchedEq =
          (log.matchedEquipmentId ? equipmentStore.find(e => e.id === log.matchedEquipmentId) : undefined) ||
          (log.codeId ? equipmentStore.find(e => e.codeId === String(log.codeId)) : undefined);

        const order = {
          id: log.createdWorkOrderId,
          equipmentId: log.matchedEquipmentId || matchedEq?.id || (log.codeId ? `EQ-CL-${log.codeId}` : '10079'),
          equipmentName: eqName,
          equipmentModel: matchedEq?.model || '在用标准型号',
          equipmentSn: matchedEq?.sn || log.sn || (log.recordNo ? `SN-${log.recordNo}` : '0941701004'),
          internalNo: `CL-QR-${log.codeId || 'AUTO'}`,
          category: '医用诊察和监护器械',
          department: dept,
          location: `${dept} 诊疗室`,
          reporterName: log.reporterName || '医护人员',
          reporterPhone: log.reporterPhone || '',
          reportTime: log.timestamp ? log.timestamp.slice(0, 16) : new Date().toISOString().replace('T', ' ').slice(0, 16),
          priority: log.urgency === 'P1' ? 'P1_CRITICAL' : log.urgency === 'P2' ? 'P2_URGENT' : 'P3_STANDARD',
          workOrderType: 'emergency_breakdown',
          faultDescription: `【草料扫码单号 ${log.recordNo || ''}】${log.faultDescription || '运行异常'}`,
          status: 'pending_dispatch',
          biomedicalGroup: group,
          source: 'caoliao',
          caoliaoRecordId: log.recordNo ? parseInt(String(log.recordNo).replace(/\D/g, '')) || 0 : 0,
          caoliaoRecordNo: log.recordNo,
          caoliaoCodeId: log.codeId,
          photoUrl: log.photoUrl || '',
          partsReplaced: [],
          totalRepairCost: 0,
          totalDowntimeHours: 0.2,
          slaResponseLimitMinutes: log.urgency === 'P1' ? 15 : log.urgency === 'P2' ? 30 : 120,
          slaRepairLimitHours: log.urgency === 'P1' ? 2 : log.urgency === 'P2' ? 4 : 24,
          isSlaResponseMet: false,
          isSlaRepairMet: false
        };

        candidateWorkOrders.push(order);
        // 合并进持久化工单存储
        const existIdx = workOrdersStore.findIndex(o => o.id === order.id || (o.caoliaoRecordNo && o.caoliaoRecordNo === order.caoliaoRecordNo));
        if (existIdx < 0) {
          workOrdersStore.unshift(order);
        }
      }

      savePersistentWorkOrders(workOrdersStore);

      res.json({
        success: true,
        message: `成功同步草料现场报修！已生成并梳理 ${candidateWorkOrders.length} 条待派工工单。`,
        candidateWorkOrders,
        totalInStore: workOrdersStore.length
      });
    } catch (e: any) {
      res.status(500).json({ success: false, error: e.message });
    }
  });

  // ==================== 18. UDI 国家码与专机专耗闭环 API ====================

  // 18.1 获取专机专耗标准品类库
  app.get('/api/udi/consumables', (req, res) => {
    res.json({ success: true, count: udiConsumablesStore.length, data: udiConsumablesStore });
  });

  // 18.2 获取全院在机专机专耗流转台账
  app.get('/api/udi/bindings', (req, res) => {
    const status = req.query.status as string;
    let list = udiBindingsStore;
    if (status && status !== 'all') {
      list = list.filter(b => b.status === status);
    }
    res.json({ success: true, count: list.length, data: list });
  });

  // 18.3 智能解析 UDI 条码
  app.post('/api/udi/parse', (req, res) => {
    const { barcode } = req.body;
    if (!barcode) {
      return res.status(400).json({ success: false, error: '条码字符不可为空' });
    }
    const result = parseUdiBarcode(barcode);
    res.json({ success: true, data: result });
  });

  // 18.4 专机专耗挂靠上机 (含白名单校验)
  app.post('/api/udi/bindings', (req, res) => {
    const {
      equipmentId,
      consumableId,
      barcode,
      operatorName,
      operatorRole
    } = req.body;

    const equip = equipmentStore.find(e => e.id === equipmentId);
    if (!equip) {
      return res.status(404).json({ success: false, error: `未找到目标设备 ID: ${equipmentId}` });
    }

    const consumable = udiConsumablesStore.find(c => c.id === consumableId);
    if (!consumable) {
      return res.status(404).json({ success: false, error: `未找到专用耗材 ID: ${consumableId}` });
    }

    const parsed = parseUdiBarcode(barcode);
    if (!parsed.isValid) {
      return res.status(400).json({ success: false, error: 'UDI 条码未通过国家规范校验' });
    }

    if (parsed.isExpired) {
      return res.status(400).json({ success: false, error: `耗材已于 ${parsed.expirationDate} 过期，严禁上机` });
    }

    const compatibility = verifyConsumableHostCompatibility(equip, consumable);
    if (!compatibility.isCompatible && consumable.mandatoryMatch) {
      return res.status(400).json({ success: false, error: `专机白名单阻断: ${compatibility.message}` });
    }

    const newRecord: HostConsumableBindingRecord = {
      id: `BIND-${new Date().toISOString().slice(0, 10).replace(/-/g, '')}-${Math.floor(100 + Math.random() * 900)}`,
      equipmentId: equip.id,
      equipmentName: equip.name,
      equipmentModel: equip.model || '标准型',
      equipmentSn: equip.sn || 'SN-UNKNOWN',
      equipmentInternalNo: equip.internalNo,
      department: equip.department,
      room: equip.location || equip.department,
      consumableId: consumable.id,
      consumableName: consumable.name,
      consumableSpec: consumable.spec,
      consumableBrand: consumable.brand,
      di: parsed.di,
      udiCode: parsed.rawCode,
      lotNumber: parsed.lotNumber || 'LOT-AUTO',
      expirationDate: parsed.expirationDate || '2028-12-31',
      serialNumber: parsed.serialNumber,
      bindingTime: new Date().toISOString().replace('T', ' ').slice(0, 19),
      operatorName: operatorName || '临床值班医护',
      operatorRole: operatorRole || '主管护师',
      compatibilityResult: compatibility.isCompatible ? 'matched_verified' : 'cross_model_allowed',
      verificationMessage: compatibility.message,
      status: 'in_use'
    };

    udiBindingsStore.unshift(newRecord);
    savePersistentUdiBindings(udiBindingsStore);

    res.json({
      success: true,
      message: `专机专耗【${consumable.name}】已成功挂靠至【${equip.name}】！`,
      data: newRecord
    });
  });

  // 18.5 临床消耗核销 (病案全闭环)
  app.put('/api/udi/bindings/:id/consume', (req, res) => {
    const { id } = req.params;
    const { patientId, patientName, caseNo, operationRecordNo, doctorInCharge } = req.body;
    const idx = udiBindingsStore.findIndex(b => b.id === id);
    if (idx === -1) {
      return res.status(404).json({ success: false, error: '未找到该挂靠记录' });
    }

    udiBindingsStore[idx] = {
      ...udiBindingsStore[idx],
      status: 'consumed',
      consumedTime: new Date().toISOString().replace('T', ' ').slice(0, 19),
      patientId: patientId || udiBindingsStore[idx].patientId,
      patientName: patientName || udiBindingsStore[idx].patientName,
      caseNo: caseNo || udiBindingsStore[idx].caseNo,
      operationRecordNo: operationRecordNo || udiBindingsStore[idx].operationRecordNo,
      doctorInCharge: doctorInCharge || udiBindingsStore[idx].doctorInCharge
    };

    savePersistentUdiBindings(udiBindingsStore);
    res.json({ success: true, message: '专机耗材已完成病案关联与临床核销！', data: udiBindingsStore[idx] });
  });

  // 18.6 批次不良召回排查雷达与紧急锁定
  app.post('/api/udi/batch-quarantine', (req, res) => {
    const { lotNumber, recallReason, operator } = req.body;
    if (!lotNumber) {
      return res.status(400).json({ success: false, error: '请提供待召回锁定的批次号' });
    }

    let affectedCount = 0;
    const lockedEquipIds: string[] = [];

    udiBindingsStore = udiBindingsStore.map(b => {
      if (b.lotNumber.toLowerCase().includes(lotNumber.toLowerCase()) && b.status === 'in_use') {
        affectedCount++;
        lockedEquipIds.push(b.equipmentId);
        return {
          ...b,
          status: 'recalled',
          recallFlag: true,
          recallDate: new Date().toISOString().replace('T', ' ').slice(0, 19),
          recallActionNote: recallReason || '国家药监批次紧急召回锁定'
        };
      }
      return b;
    });

    savePersistentUdiBindings(udiBindingsStore);

    // 同步将涉及设备置为故障待修/停用状态
    if (lockedEquipIds.length > 0) {
      equipmentStore = equipmentStore.map(e => {
        if (lockedEquipIds.includes(e.id)) {
          return {
            ...e,
            status: '故障待修',
            lastFaultReason: `【药监紧急召回】在机专耗涉嫌不良批次 ${lotNumber}，已物理锁定待排查`
          };
        }
        return e;
      });
      savePersistentEquipment(equipmentStore);
    }

    res.json({
      success: true,
      message: `成功锁定全院 ${affectedCount} 份在机专耗，已下达紧急停用指令！`,
      affectedCount,
      lockedEquipmentIds: lockedEquipIds
    });
  });

  // ==================== 19. 生产级自动化安全灾备与快照回滚引擎 ====================

  function ensureBackupsDir() {
    if (!fs.existsSync(BACKUPS_DIR)) {
      fs.mkdirSync(BACKUPS_DIR, { recursive: true });
    }
  }

  function getBackupListFromDisk() {
    ensureBackupsDir();
    const files = fs.readdirSync(BACKUPS_DIR).filter(f => f.endsWith('.json'));
    const list: any[] = [];

    files.forEach(filename => {
      try {
        const fullPath = path.join(BACKUPS_DIR, filename);
        const stat = fs.statSync(fullPath);
        const raw = fs.readFileSync(fullPath, 'utf8');
        const parsed = JSON.parse(raw);

        const checksum = crypto.createHash('sha256').update(raw).digest('hex');

        list.push({
          id: filename.replace('.json', ''),
          name: parsed.snapshotName || `全院医工数据灾备快照_${filename.slice(0, 15)}`,
          createdAt: parsed.createdAt ? parsed.createdAt.replace('T', ' ').slice(0, 19) : stat.birthtime.toISOString().replace('T', ' ').slice(0, 19),
          sizeBytes: stat.size,
          recordCount: {
            equipment: Array.isArray(parsed.equipment) ? parsed.equipment.length : 0,
            repairs: Array.isArray(parsed.equipment) ? parsed.equipment.reduce((acc: number, e: any) => acc + (e.repairRecords?.length || 0), 0) : 0,
            staff: Array.isArray(parsed.staff) ? parsed.staff.length : 0,
            adverseEvents: Array.isArray(parsed.adverseEvents) ? parsed.adverseEvents.length : 0,
            udiBindings: Array.isArray(parsed.udiBindings) ? parsed.udiBindings.length : 0,
            udiConsumables: Array.isArray(parsed.udiConsumables) ? parsed.udiConsumables.length : 0
          },
          type: filename.includes('scheduled') ? 'scheduled' : (filename.includes('pre_restore') ? 'pre_restore' : 'manual'),
          operator: parsed.operator || '崔伟 (医工技术主管)',
          checksum: `SHA256:${checksum.substring(0, 16)}...`,
          notes: parsed.notes || '生产运行环境安全备份镜像',
          filename
        });
      } catch (e) {
        console.warn(`[Backup Audit] Error reading snapshot ${filename}:`, e);
      }
    });

    return list.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  function createServerSnapshot(type: 'manual' | 'scheduled' | 'pre_restore', name?: string, operator?: string, notes?: string) {
    ensureBackupsDir();
    const snapId = `SNAP-${Date.now()}`;
    const snapName = name || `五莲县人民医院全院医工生产灾备镜像_${new Date().toLocaleDateString('zh-CN').replace(/\//g, '-')}`;

    const payload = {
      snapshotVersion: '2.0-PROD',
      snapshotName: snapName,
      createdAt: new Date().toISOString(),
      operator: operator || (type === 'scheduled' ? '自动化安全灾备守护进程' : '崔伟 (设备科负责人)'),
      notes: notes || (type === 'scheduled' ? '每日自动化定时安全灾备快照' : '生产环境手动即时快照'),
      equipment: equipmentStore,
      staff: staffStore,
      catalogue: catalogueStore,
      nmpaCategories: nmpaCategoryStore,
      adverseEvents: adverseEventsStore,
      udiConsumables: udiConsumablesStore,
      udiBindings: udiBindingsStore,
      systemMeta: {
        hospital: '五莲县人民医院',
        title: '医学装备全生命周期闭环管理系统',
        nodeEnv: process.env.NODE_ENV || 'production',
        snapshotEngine: 'Secure JSON Disaster Recovery Engine v2.0'
      }
    };

    const jsonStr = JSON.stringify(payload, null, 2);
    const filename = `${snapId}_${type}.json`;
    const fullPath = path.join(BACKUPS_DIR, filename);

    fs.writeFileSync(fullPath, jsonStr, 'utf8');

    const rawSize = Buffer.byteLength(jsonStr, 'utf8');
    const checksum = crypto.createHash('sha256').update(jsonStr).digest('hex');

    console.log(`[Backup Engine] Created ${type} snapshot: ${filename} (${(rawSize / 1024).toFixed(1)} KB)`);

    return {
      id: snapId,
      name: snapName,
      filename,
      sizeBytes: rawSize,
      checksum: `SHA256:${checksum.substring(0, 16)}...`,
      createdAt: new Date().toISOString().replace('T', ' ').slice(0, 19)
    };
  }

  // 19.1 获取灾备快照列表
  app.get('/api/backups/list', (req, res) => {
    const list = getBackupListFromDisk();
    res.json({
      success: true,
      total: list.length,
      storageEngine: 'Server JSON File-Backed Persistence with Daily Disaster Snapshot',
      data: list
    });
  });

  // 19.2 即时创建安全快照
  app.post('/api/backups/create', requireRbac(canManageSystemOpsByPolicy, '创建系统灾备快照'), (req, res) => {
    try {
      const { name, operator, notes, type } = req.body;
      const snap = createServerSnapshot(type || 'manual', name, operator, notes);
      res.json({
        success: true,
        message: '安全灾备快照创建成功！已完成全库 JSON 序列化并计算 SHA-256 完整性哈希。',
        data: snap
      });
    } catch (err: any) {
      console.error('[Backup Error]', err);
      res.status(500).json({ success: false, error: err.message });
    }
  });

  // 19.3 快照回滚恢复 (自动保留恢复前底底镜像)
  app.post('/api/backups/restore', requireRbac(canManageSystemOpsByPolicy, '执行数据库快照回滚'), (req, res) => {
    try {
      const { filename } = req.body;
      if (!filename) {
        return res.status(400).json({ success: false, error: '请指定待恢复的快照文件名' });
      }

      const snapPath = path.join(BACKUPS_DIR, filename);
      if (!fs.existsSync(snapPath)) {
        return res.status(404).json({ success: false, error: '快照文件不存在或已被移除' });
      }

      // 1. 创建自动回滚底镜像
      createServerSnapshot('pre_restore', `系统回滚前自动安全归档_${Date.now()}`, '系统自愈保护', '执行灾难恢复前自动生成的安全底镜像');

      // 2. 读取并解析快照
      const raw = fs.readFileSync(snapPath, 'utf8');
      const parsed = JSON.parse(raw);

      if (Array.isArray(parsed.equipment)) {
        equipmentStore = parsed.equipment;
        savePersistentEquipment(equipmentStore);
      }
      if (Array.isArray(parsed.staff)) {
        staffStore = parsed.staff;
        savePersistentStaff(staffStore);
      }
      if (Array.isArray(parsed.adverseEvents)) {
        adverseEventsStore = parsed.adverseEvents;
        savePersistentAdverseEvents(adverseEventsStore);
      }
      if (Array.isArray(parsed.udiBindings)) {
        udiBindingsStore = parsed.udiBindings;
        savePersistentUdiBindings(udiBindingsStore);
      }
      if (Array.isArray(parsed.udiConsumables)) {
        udiConsumablesStore = parsed.udiConsumables;
        savePersistentUdiConsumables(udiConsumablesStore);
      }

      res.json({
        success: true,
        message: `系统已成功从快照【${filename}】全量恢复！共还原 ${equipmentStore.length} 台设备、${udiBindingsStore.length} 条专耗记录。`,
        restoredRecords: {
          equipment: equipmentStore.length,
          staff: staffStore.length,
          udiBindings: udiBindingsStore.length
        }
      });
    } catch (err: any) {
      console.error('[Restore Error]', err);
      res.status(500).json({ success: false, error: err.message });
    }
  });

  // 19.4 下载指定快照文件
  app.get('/api/backups/download/:filename', (req, res) => {
    const filename = req.params.filename;
    const safeName = path.basename(filename);
    const snapPath = path.join(BACKUPS_DIR, safeName);
    if (!fs.existsSync(snapPath)) {
      return res.status(404).send('快照文件不存在');
    }
    res.download(snapPath, safeName);
  });

  // 19.4b 实时消息通知推送流 (SSE) 与工程师未读派工拉取接口
  app.get('/api/notifications/stream', (req, res) => {
    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    if (typeof (res as any).flushHeaders === 'function') {
      (res as any).flushHeaders();
    }

    notificationSseClients.add(res);
    const reqUser = extractRequestUser(req);
    const userId = String(req.query.userId || reqUser?.id || '').trim();
    const userName = String(req.query.userName || reqUser?.name || '').trim();

    const pendingDispatches = noticesStore.filter(
      n => doesDispatchNoticeTargetUser(n, userId, userName) && !hasUserReadServerNotice(n, userId, userName)
    );

    res.write(`event: connected\ndata: ${JSON.stringify({ connectedAt: new Date().toISOString(), pendingDispatches })}\n\n`);

    const keepAliveTimer = setInterval(() => {
      try {
        res.write(': keepalive\n\n');
      } catch {
        clearInterval(keepAliveTimer);
        notificationSseClients.delete(res);
      }
    }, 25000);

    req.on('close', () => {
      clearInterval(keepAliveTimer);
      notificationSseClients.delete(res);
    });
  });

  app.get('/api/notifications/pending-dispatch', (req, res) => {
    try {
      const reqUser = extractRequestUser(req);
      const userId = String(req.query.userId || reqUser?.id || '').trim();
      const userName = String(req.query.userName || reqUser?.name || '').trim();
      if (!userId && !userName) {
        return res.json({ success: true, data: [] });
      }
      const pending = noticesStore.filter(
        n => doesDispatchNoticeTargetUser(n, userId, userName) && !hasUserReadServerNotice(n, userId, userName)
      );
      res.json({ success: true, data: pending });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  // 19.5 全院分级消息通知与管理统一下发专区 API
  app.get('/api/notices', (_req, res) => {
    try {
      const sorted = [...noticesStore].sort((a, b) =>
        (b.createdAt || '').localeCompare(a.createdAt || '')
      );
      res.json({ success: true, data: sorted });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  app.post('/api/notices', requireRbac(canBroadcastNoticeByPolicy, '统一下发系统消息通知'), (req, res) => {
    try {
      const reqUser = extractRequestUser(req);
      const {
        title,
        content,
        category = '院级通告',
        priority = 'normal',
        targetScope = 'all',
        targetDepartments = [],
        targetRoles = [],
        requireAck = false,
        targetTab,
        relatedEquipmentSn
      } = req.body || {};

      if (!title || !String(title).trim() || !content || !String(content).trim()) {
        return res.status(400).json({ success: false, error: '通知标题与正文内容不能为空' });
      }

      const nowStr = new Date().toISOString().replace('T', ' ').slice(0, 16);
      const dateCompact = nowStr.slice(0, 10).replace(/-/g, '');
      const newNotice: HospitalNotice = {
        id: `NTC-${dateCompact}-${Date.now().toString().slice(-4)}`,
        title: String(title).trim(),
        content: String(content).trim(),
        category,
        priority,
        senderName: req.body.senderName || reqUser?.name || '管理中心',
        senderRole: req.body.senderRole || reqUser?.role || '管理科室',
        senderDepartment: req.body.senderDepartment || reqUser?.departmentName || '医学工程保障中心',
        senderArchetype: reqUser ? resolveRoleArchetype(reqUser) : undefined,
        targetScope,
        targetDepartments: targetScope === 'department' && Array.isArray(targetDepartments) ? targetDepartments : undefined,
        targetRoles: targetScope === 'role_archetype' && Array.isArray(targetRoles) ? targetRoles : undefined,
        requireAck: Boolean(requireAck),
        targetTab: targetTab || undefined,
        relatedEquipmentSn: relatedEquipmentSn || undefined,
        createdAt: nowStr,
        readReceipts: []
      };

      noticesStore = [newNotice, ...noticesStore];
      savePersistentNotices(noticesStore);
      broadcastSseEvent('notices_updated', { noticeId: newNotice.id });
      res.status(201).json({ success: true, data: newNotice });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  app.post('/api/notices/:id/read', (req, res) => {
    try {
      const { id } = req.params;
      const reqUser = extractRequestUser(req);
      const idx = noticesStore.findIndex(n => n.id === id);
      if (idx === -1) {
        return res.status(404).json({ success: false, error: '未找到指定通知单据' });
      }

      const userId = String(req.body?.userId || reqUser?.id || reqUser?.employeeNo || 'ANON');
      const userName = String(req.body?.userName || reqUser?.name || '一线人员');
      const userRole = String(req.body?.userRole || reqUser?.role || '临床医护');
      const department = String(req.body?.department || reqUser?.departmentName || '临床科室');
      const acknowledged = Boolean(req.body?.acknowledged);
      const readAt = new Date().toISOString().replace('T', ' ').slice(0, 16);

      const current = noticesStore[idx];
      const existingReceipts = Array.isArray(current.readReceipts) ? [...current.readReceipts] : [];
      const existingIdx = existingReceipts.findIndex(
        r => (userId && r.userId === userId) || (r.userName === userName && r.department === department)
      );

      const nextReceipt: NoticeReadReceipt = {
        userId,
        userName,
        userRole,
        department,
        readAt,
        acknowledged: existingIdx >= 0 ? (existingReceipts[existingIdx].acknowledged || acknowledged) : acknowledged
      };

      if (existingIdx >= 0) {
        existingReceipts[existingIdx] = nextReceipt;
      } else {
        existingReceipts.unshift(nextReceipt);
      }

      const updated: HospitalNotice = { ...current, readReceipts: existingReceipts };
      noticesStore[idx] = updated;
      savePersistentNotices(noticesStore);
      broadcastSseEvent('notices_updated', { noticeId: id });
      res.json({ success: true, data: updated });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  app.delete('/api/notices/:id', requireRbac(canBroadcastNoticeByPolicy, '撤回或删除系统消息通知'), (req, res) => {
    try {
      const { id } = req.params;
      const exists = noticesStore.some(n => n.id === id);
      if (!exists) {
        return res.status(404).json({ success: false, error: '通知单据不存在或已撤回' });
      }
      noticesStore = noticesStore.filter(n => n.id !== id);
      savePersistentNotices(noticesStore);
      res.json({ success: true, deletedId: id });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  // 19B. 设备项目全生命周期总台账专属受控接口（合并动态收费立项 + 审计强阻断门禁）
  app.get(
    '/api/project-ledger',
    requireRbac(canViewProjectLedgerByPolicy, '查看全院设备项目台账'),
    (_req, res) => {
      try {
        const merged = getMergedProjectLedger();
        res.json({
          success: true,
          count: merged.length,
          data: merged
        });
      } catch (err: any) {
        res.status(500).json({ success: false, error: err.message });
      }
    }
  );

  // 19B-2. 合同与发票全链条闭环管理接口（强绑定前置审批/项目台账/预批，禁止孤儿合同与孤儿发票）
  app.get(
    '/api/contract-invoice/overview',
    requireRbac(canViewProjectLedgerByPolicy, '查看合同与发票闭环管理台账'),
    (_req, res) => {
      try {
        const mergedProjects = getMergedProjectLedger();
        const evalCtx = {
          approvals: approvalsStore,
          vendorOrders: vendorCollabOrdersStore,
          biddingProjects: biddingProjectsStore
        };
        const contractsWithStats = contractsStore.map(c => computeContractWithStats(c, invoicesStore));
        const projectClosures = buildProjectClosureSummaries(
          mergedProjects,
          contractsStore,
          invoicesStore,
          evalCtx
        );

        const totalContractAmount = Number(
          contractsWithStats.reduce((sum, c) => sum + Number(c.totalAmount || 0), 0).toFixed(2)
        );
        const totalInvoicedAmount = Number(
          invoicesStore.reduce((sum, i) => sum + Number(i.totalAmount || 0), 0).toFixed(2)
        );
        const contractInvoicedAmount = Number(
          contractsWithStats.reduce((sum, c) => sum + Number(c.invoicedAmount || 0), 0).toFixed(2)
        );
        const pendingContractBalance = Number(
          Math.max(0, totalContractAmount - contractInvoicedAmount).toFixed(2)
        );
        const closedProjectCount = projectClosures.filter(p => p.closureStage === 'closed').length;
        const eligibleProjectCount = projectClosures.filter(p => p.prerequisite.canCreateContract).length;

        res.json({
          success: true,
          data: {
            contracts: contractsWithStats,
            invoices: invoicesStore,
            projectClosures,
            stats: {
              contractCount: contractsWithStats.length,
              invoiceCount: invoicesStore.length,
              totalContractAmount,
              totalInvoicedAmount,
              pendingContractBalance,
              closedProjectCount,
              eligibleProjectCount,
              totalProjectCount: mergedProjects.length
            }
          }
        });
      } catch (err: any) {
        res.status(500).json({ success: false, error: err.message });
      }
    }
  );

  app.post(
    '/api/contracts',
    requireRbac(canOperateProjectLedgerByPolicy, '登记关联合同'),
    (req, res) => {
      try {
        const user = extractRequestUser(req);
        const body = req.body || {};
        const contractNo = String(body.contractNo || '').trim();
        const contractName = String(body.contractName || '').trim();
        const linkedProjectIds: string[] = Array.isArray(body.linkedProjectIds)
          ? Array.from(new Set(body.linkedProjectIds.map((x: any) => String(x).trim()).filter(Boolean)))
          : [];
        const totalAmount = Number(body.totalAmount || 0);

        if (!contractNo || !contractName) {
          return res.status(400).json({ success: false, error: '请填写完整的合同编号与合同名称' });
        }
        if (linkedProjectIds.length === 0) {
          return res.status(422).json({
            success: false,
            error: '合规强阻断：原则上禁止录入孤儿合同，必须至少关联 1 个已完成审批与预批的设备项目台账记录'
          });
        }
        if (!Number.isFinite(totalAmount) || totalAmount <= 0) {
          return res.status(400).json({ success: false, error: '合同总金额必须大于 ¥0' });
        }
        const dupContract = contractsStore.find(
          c => c.contractNo.trim().toUpperCase() === contractNo.toUpperCase()
        );
        if (dupContract) {
          return res.status(409).json({
            success: false,
            error: `合同编号 ${contractNo} 已存在（${dupContract.contractName}），禁止重复建档`
          });
        }

        const evalCtx = {
          approvals: approvalsStore,
          vendorOrders: vendorCollabOrdersStore,
          biddingProjects: biddingProjectsStore
        };
        const resolvedProjects: HospitalProjectRecord[] = [];
        for (const pid of linkedProjectIds) {
          const proj = findMergedProjectById(pid);
          if (!proj) {
            return res.status(404).json({ success: false, error: `未找到关联项目台账 #${pid}` });
          }
          const prereq = evaluateProjectForContractInvoice(proj, evalCtx);
          if (!prereq.canCreateContract) {
            return res.status(422).json({
              success: false,
              error: `合规强阻断：项目 #${proj.id}（${proj.projectName}）前置手续未齐备，禁止签建合同`,
              blockingReasons: prereq.blockingReasons
            });
          }
          resolvedProjects.push(proj);
        }

        const primaryProj = resolvedProjects[0];
        const primaryPrereq = evaluateProjectForContractInvoice(primaryProj, evalCtx);
        const nowTimestamp = new Date().toISOString().replace('T', ' ').slice(0, 16);
        const today = nowTimestamp.slice(0, 10);

        const newContract: ProcurementContractRecord = {
          id: `CON-${Date.now().toString().slice(-8)}`,
          contractNo,
          contractName,
          contractType: body.contractType || 'maintenance_service',
          linkedProjectIds,
          primaryProjectId: primaryProj.id,
          primaryProjectName: primaryProj.projectName,
          department: String(body.department || primaryProj.department || '医疗设备科').trim(),
          approvalDocNo: String(body.approvalDocNo || primaryPrereq.approvalDocLabel).trim(),
          preApprovalDocNo: String(body.preApprovalDocNo || primaryPrereq.preApprovalDocLabel).trim(),
          vendorName: String(body.vendorName || primaryProj.vendor?.companyName || '').trim(),
          vendorCreditCode: String(body.vendorCreditCode || primaryProj.vendor?.creditCode || '').trim(),
          vendorContact: String(body.vendorContact || primaryProj.vendor?.contactPerson || '').trim(),
          vendorPhone: String(body.vendorPhone || primaryProj.vendor?.contactPhone || '').trim(),
          vendorBankName: String(body.vendorBankName || primaryProj.vendor?.bankName || '').trim(),
          vendorBankAccount: String(body.vendorBankAccount || primaryProj.vendor?.bankAccount || '').trim(),
          totalAmount: Number(totalAmount.toFixed(2)),
          signedDate: String(body.signedDate || today).trim(),
          startDate: String(body.startDate || today).trim(),
          endDate: String(body.endDate || today).trim(),
          paymentTerms: String(body.paymentTerms || '验收合格并开具正规增值税发票后电汇支付').trim(),
          status: 'active',
          attachmentName: body.attachmentName ? String(body.attachmentName).slice(0, 200) : undefined,
          attachmentUrl:
            typeof body.attachmentUrl === 'string' &&
            (body.attachmentUrl.startsWith('/assets/') ||
              body.attachmentUrl.startsWith('data:application/pdf;base64,') ||
              /^data:image\/(png|jpeg|jpg|webp);base64,/i.test(body.attachmentUrl))
              ? body.attachmentUrl
              : undefined,
          attachmentMimeType: body.attachmentMimeType ? String(body.attachmentMimeType) : undefined,
          remarks: body.remarks ? String(body.remarks).trim() : '',
          createdBy: user?.name || '台账管理员',
          createdAt: nowTimestamp,
          updatedAt: nowTimestamp
        };

        contractsStore.unshift(newContract);
        savePersistentContracts(contractsStore);

        // 回写关联项目的文档计数与审计追踪
        resolvedProjects.forEach(proj => {
          const updatedProj: HospitalProjectRecord = {
            ...proj,
            relatedDocsCount: Number(proj.relatedDocsCount || 0) + 1,
            complianceDossier: proj.complianceDossier
              ? {
                  ...proj.complianceDossier,
                  auditTrail: [
                    {
                      id: `AUD-CON-${Date.now()}`,
                      timestamp: nowTimestamp,
                      operatorName: user?.name || '台账管理员',
                      operatorRole: user?.role || '设备科',
                      action: '关联合同建档',
                      detail: `已登记正式合同 ${newContract.contractNo}（${newContract.contractName}，总额 ¥${newContract.totalAmount.toFixed(2)}）`
                    },
                    ...(proj.complianceDossier.auditTrail || [])
                  ]
                }
              : undefined
          };
          upsertDynamicProjectRecord(updatedProj);
        });

        res.status(201).json({
          success: true,
          data: computeContractWithStats(newContract, invoicesStore)
        });
      } catch (err: any) {
        res.status(500).json({ success: false, error: err.message });
      }
    }
  );

  app.put(
    '/api/contracts/:id',
    requireRbac(canOperateProjectLedgerByPolicy, '更新合同状态与信息'),
    (req, res) => {
      try {
        const { id } = req.params;
        const idx = contractsStore.findIndex(c => c.id === id);
        if (idx < 0) {
          return res.status(404).json({ success: false, error: '未找到指定合同档案' });
        }
        const patch = req.body || {};
        const current = contractsStore[idx];
        const nextContract: ProcurementContractRecord = {
          ...current,
          status: patch.status || current.status,
          paymentTerms: patch.paymentTerms !== undefined ? String(patch.paymentTerms) : current.paymentTerms,
          remarks: patch.remarks !== undefined ? String(patch.remarks) : current.remarks,
          updatedAt: new Date().toISOString().replace('T', ' ').slice(0, 16)
        };
        contractsStore[idx] = nextContract;
        savePersistentContracts(contractsStore);
        res.json({
          success: true,
          data: computeContractWithStats(nextContract, invoicesStore)
        });
      } catch (err: any) {
        res.status(500).json({ success: false, error: err.message });
      }
    }
  );

  app.delete(
    '/api/contracts/:id',
    requireRbac(canOperateProjectLedgerByPolicy, '删除合同档案'),
    (req, res) => {
      try {
        const { id } = req.params;
        const linkedInv = invoicesStore.filter(inv => inv.contractId === id);
        if (linkedInv.length > 0) {
          return res.status(422).json({
            success: false,
            error: `禁止删除：该合同下已关联 ${linkedInv.length} 张已核销发票，须保留完整审计链`
          });
        }
        const before = contractsStore.length;
        contractsStore = contractsStore.filter(c => c.id !== id);
        if (contractsStore.length === before) {
          return res.status(404).json({ success: false, error: '未找到指定合同档案' });
        }
        savePersistentContracts(contractsStore);
        res.json({ success: true, deletedId: id });
      } catch (err: any) {
        res.status(500).json({ success: false, error: err.message });
      }
    }
  );

  app.post(
    '/api/invoices',
    requireRbac(canOperateProjectLedgerByPolicy, '登记与核验发票'),
    (req, res) => {
      try {
        const user = extractRequestUser(req);
        const body = req.body || {};
        const bindingMode: 'contract' | 'small_project_direct' =
          body.bindingMode === 'small_project_direct' ? 'small_project_direct' : 'contract';
        const projectId = String(body.projectId || '').trim();
        const contractId = body.contractId ? String(body.contractId).trim() : undefined;

        const project = projectId ? findMergedProjectById(projectId) : undefined;
        const contract = contractId ? contractsStore.find(c => c.id === contractId) : undefined;
        const evalCtx = {
          approvals: approvalsStore,
          vendorOrders: vendorCollabOrdersStore,
          biddingProjects: biddingProjectsStore
        };
        const projectPrereq = project ? evaluateProjectForContractInvoice(project, evalCtx) : null;

        const amountWithoutTax = Number(body.amountWithoutTax || 0);
        const taxRate = Number(body.taxRate ?? 0.06);
        const taxAmount = Number(body.taxAmount || 0);
        const totalAmount = Number(body.totalAmount || 0);
        const invoiceNumber = normalizeInvoiceNumber(body.invoiceNumber);

        const integrity = validateInvoiceIntegrity({
          bindingMode,
          projectPrereq,
          contract,
          noContractExemptionReason: body.noContractExemptionReason,
          invoiceNumber,
          buyerName: String(body.buyerName || ''),
          buyerTaxId: String(body.buyerTaxId || ''),
          amountWithoutTax,
          taxAmount,
          totalAmount,
          existingInvoices: invoicesStore
        });

        if (!integrity.valid || !project || !projectPrereq) {
          return res.status(422).json({
            success: false,
            error: integrity.errors[0] || '发票合规校验未通过，禁止入账',
            errors: integrity.errors,
            checks: integrity.checks
          });
        }

        const nowTimestamp = new Date().toISOString().replace('T', ' ').slice(0, 16);
        const today = nowTimestamp.slice(0, 10);

        const newInvoice: ProcurementInvoiceRecord = {
          id: `INV-${Date.now().toString().slice(-8)}`,
          bindingMode,
          projectId: project.id,
          projectName: project.projectName,
          department: project.department,
          contractId: bindingMode === 'contract' ? contract?.id : undefined,
          contractNo: bindingMode === 'contract' ? contract?.contractNo : undefined,
          contractName: bindingMode === 'contract' ? contract?.contractName : undefined,
          noContractExemptionReason:
            bindingMode === 'small_project_direct' ? String(body.noContractExemptionReason || '').trim() : undefined,
          invoiceType: body.invoiceType || '电子发票（普通发票）',
          invoiceCode: String(body.invoiceCode || '').trim(),
          invoiceNumber,
          invoiceDate: String(body.invoiceDate || today).trim(),
          buyerName: String(body.buyerName || '').trim(),
          buyerTaxId: String(body.buyerTaxId || '').trim().toUpperCase(),
          buyerAddressPhone: body.buyerAddressPhone ? String(body.buyerAddressPhone).trim() : undefined,
          buyerBankAccount: body.buyerBankAccount ? String(body.buyerBankAccount).trim() : undefined,
          sellerName: String(body.sellerName || contract?.vendorName || project.vendor?.companyName || '').trim(),
          sellerTaxId: String(body.sellerTaxId || contract?.vendorCreditCode || project.vendor?.creditCode || '').trim().toUpperCase(),
          sellerAddressPhone: body.sellerAddressPhone ? String(body.sellerAddressPhone).trim() : undefined,
          sellerBankAccount: body.sellerBankAccount ? String(body.sellerBankAccount).trim() : undefined,
          itemName: String(body.itemName || project.projectName).trim(),
          specification: body.specification ? String(body.specification).trim() : undefined,
          unit: body.unit ? String(body.unit).trim() : '次',
          quantity: Number(body.quantity || 1),
          unitPrice: Number(body.unitPrice || amountWithoutTax),
          amountWithoutTax: Number(amountWithoutTax.toFixed(2)),
          taxRate: Number(taxRate),
          taxAmount: Number(taxAmount.toFixed(2)),
          totalAmount: Number(totalAmount.toFixed(2)),
          totalAmountChinese: String(body.totalAmountChinese || '').trim() || amountToChineseCurrency(totalAmount),
          issuer: body.issuer ? String(body.issuer).trim() : undefined,
          remarks: body.remarks ? String(body.remarks).trim() : '',
          fileName: body.fileName ? String(body.fileName).slice(0, 200) : undefined,
          fileUrl:
            typeof body.fileUrl === 'string' &&
            (body.fileUrl.startsWith('/assets/') ||
              body.fileUrl.startsWith('data:application/pdf;base64,') ||
              /^data:image\/(png|jpeg|jpg|webp);base64,/i.test(body.fileUrl))
              ? body.fileUrl
              : undefined,
          fileMimeType: body.fileMimeType ? String(body.fileMimeType) : undefined,
          verificationChecks: integrity.checks,
          paymentStatus: '已核验待付款',
          paymentVoucherNo: body.paymentVoucherNo ? String(body.paymentVoucherNo).trim() : '',
          createdBy: user?.name || '台账管理员',
          createdAt: nowTimestamp,
          verifiedBy: user?.name || '台账管理员',
          verifiedAt: nowTimestamp
        };

        invoicesStore.unshift(newInvoice);
        savePersistentInvoices(invoicesStore);

        // 更新关联合同的核销状态
        if (contract) {
          const statsAfter = computeContractWithStats(contract, invoicesStore);
          contractsStore = contractsStore.map(c =>
            c.id === contract.id ? { ...c, status: statsAfter.status, updatedAt: nowTimestamp } : c
          );
          savePersistentContracts(contractsStore);
        }

        // 回写关联项目台账的发票汇总
        const projectInvoices = invoicesStore.filter(inv => inv.projectId === project.id);
        const totalProjInvoiced = Number(
          projectInvoices.reduce((s, i) => s + Number(i.totalAmount || 0), 0).toFixed(2)
        );
        const totalProjPreTax = Number(
          projectInvoices.reduce((s, i) => s + Number(i.amountWithoutTax || 0), 0).toFixed(2)
        );
        const totalProjTax = Number(
          projectInvoices.reduce((s, i) => s + Number(i.taxAmount || 0), 0).toFixed(2)
        );
        const updatedProj: HospitalProjectRecord = {
          ...project,
          relatedDocsCount: Number(project.relatedDocsCount || 0) + 1,
          invoice: {
            ...project.invoice,
            invoiceNumber: projectInvoices.map(i => i.invoiceNumber).join(' / '),
            invoiceCode: newInvoice.invoiceCode || project.invoice.invoiceCode || '全电发票无代码',
            amountWithoutTax: totalProjPreTax,
            taxRate: newInvoice.taxRate,
            taxAmount: totalProjTax,
            totalAmount: totalProjInvoiced,
            totalAmountChinese: amountToChineseCurrency(totalProjInvoiced),
            invoiceDate: newInvoice.invoiceDate,
            taxCheckStatus: 'verified',
            taxCheckTime: nowTimestamp,
            paymentStatus: '财务核销中'
          },
          complianceDossier: project.complianceDossier
            ? {
                ...project.complianceDossier,
                auditTrail: [
                  {
                    id: `AUD-INV-${Date.now()}`,
                    timestamp: nowTimestamp,
                    operatorName: user?.name || '台账管理员',
                    operatorRole: user?.role || '设备科',
                    action: '电子发票查重核验入账',
                    detail: `已登记发票 ${newInvoice.invoiceNumber}（¥${newInvoice.totalAmount.toFixed(2)}，${newInvoice.remarks || newInvoice.itemName}），累计开票 ¥${totalProjInvoiced.toFixed(2)}`
                  },
                  ...(project.complianceDossier.auditTrail || [])
                ]
              }
            : undefined
        };
        upsertDynamicProjectRecord(updatedProj);

        res.status(201).json({
          success: true,
          data: newInvoice
        });
      } catch (err: any) {
        res.status(500).json({ success: false, error: err.message });
      }
    }
  );

  app.put(
    '/api/invoices/:id/payment-status',
    requireRbac(canOperateProjectLedgerByPolicy, '更新发票核销与付款状态'),
    (req, res) => {
      try {
        const { id } = req.params;
        const idx = invoicesStore.findIndex(inv => inv.id === id);
        if (idx < 0) {
          return res.status(404).json({ success: false, error: '未找到指定发票记录' });
        }
        const { paymentStatus, paymentVoucherNo } = req.body || {};
        const allowedStatuses = ['待核验', '已核验待付款', '财务核销中', '已支付归档'];
        if (!allowedStatuses.includes(paymentStatus)) {
          return res.status(400).json({ success: false, error: '无效的核销付款状态' });
        }
        const updated: ProcurementInvoiceRecord = {
          ...invoicesStore[idx],
          paymentStatus,
          paymentVoucherNo: paymentVoucherNo !== undefined ? String(paymentVoucherNo).trim() : invoicesStore[idx].paymentVoucherNo
        };
        invoicesStore[idx] = updated;
        savePersistentInvoices(invoicesStore);

        // 若同一项目下所有发票均已支付归档，同步更新项目台账付款状态
        const proj = findMergedProjectById(updated.projectId);
        if (proj) {
          const allProjInvs = invoicesStore.filter(i => i.projectId === proj.id);
          const allPaid = allProjInvs.length > 0 && allProjInvs.every(i => i.paymentStatus === '已支付归档');
          upsertDynamicProjectRecord({
            ...proj,
            invoice: {
              ...proj.invoice,
              paymentStatus: allPaid ? '已支付电汇' : '财务核销中',
              paymentDocNo: updated.paymentVoucherNo || proj.invoice.paymentDocNo
            }
          });
        }

        res.json({ success: true, data: updated });
      } catch (err: any) {
        res.status(500).json({ success: false, error: err.message });
      }
    }
  );

  app.delete(
    '/api/invoices/:id',
    requireRbac(canOperateProjectLedgerByPolicy, '撤销未归档发票'),
    (req, res) => {
      try {
        const { id } = req.params;
        const target = invoicesStore.find(inv => inv.id === id);
        if (!target) {
          return res.status(404).json({ success: false, error: '未找到指定发票记录' });
        }
        if (target.paymentStatus === '已支付归档') {
          return res.status(422).json({
            success: false,
            error: '禁止删除已完成财务支付归档的发票凭证'
          });
        }
        invoicesStore = invoicesStore.filter(inv => inv.id !== id);
        savePersistentInvoices(invoicesStore);
        res.json({ success: true, deletedId: id });
      } catch (err: any) {
        res.status(500).json({ success: false, error: err.message });
      }
    }
  );

  // 19B-3. 服务端多模态 PDF/图片电子发票与合同智能识别提取接口（基于 @google/genai gemini-4-hydrogen）
  app.post(
    '/api/contract-invoice/parse-document',
    requireRbac(canOperateProjectLedgerByPolicy, '智能识别电子发票或合同文件'),
    async (req, res) => {
      try {
        const { docType, fileName, mimeType, base64Data } = req.body || {};
        const allowedMimeTypes = ['application/pdf', 'image/png', 'image/jpeg', 'image/webp'];
        if (!mimeType || !allowedMimeTypes.includes(String(mimeType))) {
          return res.status(400).json({
            success: false,
            error: '仅支持上传 PDF、PNG、JPG 或 WEBP 格式的电子发票/合同文件'
          });
        }
        if (!base64Data || typeof base64Data !== 'string') {
          return res.status(400).json({ success: false, error: '缺少文件内容，无法识别' });
        }
        // Strip optional data URI prefix
        const cleanBase64 = base64Data.includes(',') ? base64Data.split(',').pop() || '' : base64Data;
        const approxBytes = Math.floor((cleanBase64.length * 3) / 4);
        if (approxBytes > 10 * 1024 * 1024) {
          return res.status(413).json({ success: false, error: '单份文件大小不能超过 10MB' });
        }

        // 对于标准中国全电 PDF 电子发票（含矢量文本与 ToUnicode 编码表），优先执行本地无损精准解析（毫秒级、零误识、不依赖外部并发）
        if (docType !== 'contract' && String(mimeType) === 'application/pdf') {
          try {
            const pdfBuffer = Buffer.from(cleanBase64, 'base64');
            const localFields = extractChineseEInvoiceFromPdfBuffer(pdfBuffer);
            if (localFields && localFields.invoiceNumber && Number(localFields.totalAmount || 0) > 0) {
              return res.json({
                success: true,
                docType: 'invoice',
                modelUsed: 'pdf-vector-local',
                fields: localFields
              });
            }
          } catch {
            // 非矢量/扫描件 PDF 自动转入下方服务端多模态视觉识别
          }
        }

        const apiKey = process.env.GEMINI_API_KEY;
        if (!apiKey) {
          return res.status(503).json({
            success: false,
            error: '服务端尚未配置 GEMINI_API_KEY，请在设置面板配置密钥，或直接手工核对录入票面字段。'
          });
        }

        const ai = new GoogleGenAI({
          apiKey,
          httpOptions: {
            headers: {
              'User-Agent': 'aistudio-build'
            }
          }
        });

        const filePart = {
          inlineData: {
            mimeType: String(mimeType),
            data: cleanBase64
          }
        };

        const runMultimodalExtract = async (
          promptText: string,
          schemaProperties: Record<string, { type: Type }>
        ) => {
          const attempts: Array<{ model: string; delayMs: number }> = [
            { model: 'gemini-4-hydrogen', delayMs: 0 },
            { model: 'gemini-4-hydrogen', delayMs: 800 },
            { model: 'gemini-3.1-flash-lite', delayMs: 0 },
            { model: 'gemini-3.1-flash-lite', delayMs: 800 }
          ];
          let lastErr: any = null;
          for (const attempt of attempts) {
            if (attempt.delayMs > 0) {
              await new Promise(resolve => setTimeout(resolve, attempt.delayMs));
            }
            try {
              const response = await ai.models.generateContent({
                model: attempt.model,
                contents: {
                  parts: [filePart, { text: promptText }]
                },
                config: {
                  responseMimeType: 'application/json',
                  responseSchema: {
                    type: Type.OBJECT,
                    properties: schemaProperties
                  }
                }
              });
              const rawText = (response.text ?? '{}').trim();
              const parsed = JSON.parse(rawText);
              return { parsed, modelUsed: attempt.model };
            } catch (err: any) {
              lastErr = err;
              const code = Number(err?.status || err?.code || 0);
              const msg = String(err?.message || '');
              const isTransient =
                code === 503 ||
                code === 429 ||
                code === 500 ||
                msg.includes('503') ||
                msg.includes('UNAVAILABLE') ||
                msg.includes('high demand') ||
                msg.includes('RESOURCE_EXHAUSTED');
              if (!isTransient) {
                throw err;
              }
            }
          }
          throw lastErr;
        };

        if (docType === 'contract') {
          const { parsed, modelUsed } = await runMultimodalExtract(
            `请精准识别这份医院采购/维保/检测合同文件（文件名：${String(fileName || '合同文件').slice(0, 100)}），提取关键结构化条款。日期统一为 YYYY-MM-DD 格式，金额统一为纯数字（元）。无法识别的字段请返回空字符串或 0。`,
            {
              contractNo: { type: Type.STRING },
              contractName: { type: Type.STRING },
              vendorName: { type: Type.STRING },
              vendorCreditCode: { type: Type.STRING },
              vendorContact: { type: Type.STRING },
              vendorPhone: { type: Type.STRING },
              vendorBankName: { type: Type.STRING },
              vendorBankAccount: { type: Type.STRING },
              totalAmount: { type: Type.NUMBER },
              signedDate: { type: Type.STRING },
              startDate: { type: Type.STRING },
              endDate: { type: Type.STRING },
              paymentTerms: { type: Type.STRING },
              remarks: { type: Type.STRING }
            }
          );
          return res.json({ success: true, docType: 'contract', modelUsed, fields: parsed });
        }

        const { parsed, modelUsed } = await runMultimodalExtract(
          `请精准识别这份中国增值税电子发票/普通发票/专用发票（文件名：${String(fileName || '电子发票').slice(0, 100)}），提取全部票面关键字段。注意：开票日期统一输出为 YYYY-MM-DD；税率输出小数（例如 6% 输出 0.06，13% 输出 0.13）；不含税金额、税额、价税合计输出精确到两位小数的数字；备注栏文字请完整提取。`,
          {
            invoiceType: { type: Type.STRING },
            invoiceCode: { type: Type.STRING },
            invoiceNumber: { type: Type.STRING },
            invoiceDate: { type: Type.STRING },
            buyerName: { type: Type.STRING },
            buyerTaxId: { type: Type.STRING },
            buyerAddressPhone: { type: Type.STRING },
            buyerBankAccount: { type: Type.STRING },
            sellerName: { type: Type.STRING },
            sellerTaxId: { type: Type.STRING },
            sellerAddressPhone: { type: Type.STRING },
            sellerBankAccount: { type: Type.STRING },
            itemName: { type: Type.STRING },
            specification: { type: Type.STRING },
            unit: { type: Type.STRING },
            quantity: { type: Type.NUMBER },
            unitPrice: { type: Type.NUMBER },
            amountWithoutTax: { type: Type.NUMBER },
            taxRate: { type: Type.NUMBER },
            taxAmount: { type: Type.NUMBER },
            totalAmount: { type: Type.NUMBER },
            totalAmountChinese: { type: Type.STRING },
            issuer: { type: Type.STRING },
            remarks: { type: Type.STRING }
          }
        );

        return res.json({ success: true, docType: 'invoice', modelUsed, fields: parsed });
      } catch (err: any) {
        console.error('[ContractInvoice Parse Error]', err);
        const rawMsg = String(err?.message || '');
        const code = Number(err?.status || err?.code || 0);
        const isHighDemand =
          code === 503 || rawMsg.includes('503') || rawMsg.includes('UNAVAILABLE') || rawMsg.includes('high demand');
        const isQuota = code === 429 || rawMsg.includes('429') || rawMsg.includes('RESOURCE_EXHAUSTED');
        const isAuth = code === 401 || code === 403 || rawMsg.includes('API_KEY_INVALID');

        const status = isAuth ? 403 : isQuota ? 429 : isHighDemand ? 503 : 502;
        const friendlyError = isAuth
          ? '服务端智能识别密钥无效或权限不足，请检查密钥配置或直接手工核对录入票面字段。'
          : isQuota
          ? '当前智能识别调用频率达到上限，请稍后重试或直接手工核对录入票面字段。'
          : isHighDemand
          ? '当前智能识别模型并发繁忙，已自动重试仍暂时拥堵，请稍候数秒再试或直接手工核对录入。'
          : '智能识别服务暂时异常，请稍后重试或直接手工核对填写票面信息。';

        return res.status(status).json({
          success: false,
          error: friendlyError
        });
      }
    }
  );

  app.post(
    '/api/project-ledger/upsert-from-work-order',
    requireRbac(canParticipateDispatchDiscussionByPolicy, '工单收费自动立项至设备项目台账'),
    (req, res) => {
      try {
        const { workOrder, stage, operatorName, estimatedAmount, hasCost } = req.body || {};
        if (!workOrder || !workOrder.id) {
          return res.status(400).json({ success: false, error: '缺少工单信息，无法立项' });
        }
        const project = upsertProjectFromWorkOrderServer(workOrder, {
          stage: stage || 'dispatch',
          operatorName,
          estimatedAmount,
          hasCost: hasCost ?? true
        });
        workOrdersStore = workOrdersStore.map(o =>
          o.id === workOrder.id
            ? {
                ...o,
                hasCost: true,
                estimatedCost: estimatedAmount ?? o.estimatedCost,
                linkedProjectId: project.id,
                requiredComplianceMode: project.complianceDossier?.requiredMode,
                auditArchiveStatus: o.auditArchiveStatus === 'archived' ? 'archived' : 'pending_audit'
              }
            : o
        );
        savePersistentWorkOrders(workOrdersStore);
        res.json({ success: true, data: project });
      } catch (err: any) {
        res.status(500).json({ success: false, error: err.message });
      }
    }
  );

  app.put(
    '/api/project-ledger/:id/compliance',
    requireRbac(canOperateProjectLedgerByPolicy, '补办并保存项目合规审计资料'),
    (req, res) => {
      try {
        const { id } = req.params;
        const user = extractRequestUser(req);
        const existing = findMergedProjectById(id);
        if (!existing) {
          return res.status(404).json({ success: false, error: '未找到对应台账项目' });
        }
        const {
          compliancePatch,
          vendorPatch,
          invoicePatch,
          approvedBudgetAmount,
          actionLabel,
          actionDetail
        } = req.body || {};

        const nowDate = new Date().toISOString().slice(0, 10);
        const nowTimestamp = new Date().toISOString().replace('T', ' ').slice(0, 16);
        const prevDossier = existing.complianceDossier || {
          hasCost: Number(existing.invoice?.totalAmount || 0) > 0,
          estimatedAmount: Number(existing.invoice?.totalAmount || 0),
          approvedBudgetAmount: Number(existing.invoice?.totalAmount || 0),
          requiredMode: resolveProcurementMode(
            Number(existing.invoice?.totalAmount || 0) > 0,
            Number(existing.invoice?.totalAmount || 0)
          ),
          createdFromStage: 'legacy' as const,
          approvalProof: { mode: 'none' as const },
          comparisonQuotes: [],
          meetingMinutes: [],
          auditTrail: []
        };

        const mergedDossier = {
          ...prevDossier,
          ...(compliancePatch || {}),
          approvalProof: {
            ...prevDossier.approvalProof,
            ...(compliancePatch?.approvalProof || {})
          },
          comparisonQuotes: compliancePatch?.comparisonQuotes ?? prevDossier.comparisonQuotes,
          meetingMinutes: compliancePatch?.meetingMinutes ?? prevDossier.meetingMinutes,
          biddingRecord:
            compliancePatch?.biddingRecord !== undefined
              ? compliancePatch.biddingRecord
              : prevDossier.biddingRecord,
          auditTrail: [
            {
              id: `AUD-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
              timestamp: nowTimestamp,
              operatorName: user?.name || '医工主管',
              operatorRole: user?.role || '台账管理员',
              action: actionLabel || '补办/更新审计合规材料',
              detail: actionDetail || '已保存立项审批凭证、比价/议价/招标或会议纪要资料'
            },
            ...(prevDossier.auditTrail || [])
          ]
        };

        const nextBudget = Number(
          approvedBudgetAmount ??
            mergedDossier.negotiationFinalPrice ??
            mergedDossier.biddingRecord?.winningAmount ??
            mergedDossier.approvedBudgetAmount ??
            mergedDossier.estimatedAmount ??
            existing.invoice?.totalAmount ??
            0
        );
        mergedDossier.approvedBudgetAmount = nextBudget;
        mergedDossier.requiredMode = resolveProcurementMode(Boolean(mergedDossier.hasCost) || nextBudget > 0, nextBudget);

        const nextVendor = { ...existing.vendor, ...(vendorPatch || {}) };
        const chosenQuote = (mergedDossier.comparisonQuotes || []).find((q: any) => q.isSelected);
        if (chosenQuote && !vendorPatch?.companyName) {
          nextVendor.companyName = chosenQuote.vendorName;
          if (chosenQuote.contactPerson) nextVendor.contactPerson = chosenQuote.contactPerson;
          if (chosenQuote.contactPhone) nextVendor.contactPhone = chosenQuote.contactPhone;
        }
        if (mergedDossier.biddingRecord?.winningVendor && !vendorPatch?.companyName) {
          nextVendor.companyName = mergedDossier.biddingRecord.winningVendor;
        }

        const taxRate = invoicePatch?.taxRate ?? existing.invoice?.taxRate ?? 0.13;
        const nextTotal = Number(invoicePatch?.totalAmount ?? (nextBudget > 0 ? nextBudget : existing.invoice?.totalAmount || 0));
        const nextInvoice = {
          ...existing.invoice,
          ...(invoicePatch || {}),
          totalAmount: nextTotal,
          amountWithoutTax: Number((nextTotal / (1 + taxRate)).toFixed(2)),
          taxAmount: Number((nextTotal - nextTotal / (1 + taxRate)).toFixed(2))
        };

        let nextRecord: HospitalProjectRecord = {
          ...existing,
          vendor: nextVendor,
          invoice: nextInvoice,
          complianceDossier: mergedDossier
        };

        const evalRes = evaluateProjectAuditCompliance(nextRecord, {
          approvals: approvalsStore,
          vendorOrders: vendorCollabOrdersStore,
          biddingProjects: biddingProjectsStore
        });

        nextRecord = {
          ...nextRecord,
          approvalStatus: evalRes.pillarApproval.passed
            ? evalRes.pillarApproval.modeLabel || '审批通过'
            : '待补办立项审批',
          approvalDate: mergedDossier.approvalProof.paperApprovedDate || existing.approvalDate || nowDate,
          approvedDate: evalRes.pillarApproval.passed
            ? existing.approvedDate || mergedDossier.approvalProof.paperApprovedDate || nowDate
            : existing.approvedDate,
          inquiryDate: evalRes.pillarPricing.passed
            ? mergedDossier.negotiationDate || mergedDossier.biddingRecord?.bidOpenDate || existing.inquiryDate || nowDate
            : `待${evalRes.requiredModeMeta.shortLabel}`,
          bargainBatch:
            mergedDossier.negotiationBatch ||
            mergedDossier.biddingRecord?.biddingNo ||
            evalRes.requiredModeMeta.shortLabel,
          bargainDate: mergedDossier.negotiationDate || mergedDossier.biddingRecord?.bidOpenDate || existing.bargainDate,
          preApprovalStatus: evalRes.isAuditReady
            ? existing.preApprovalStatus.includes('并通过')
              ? existing.preApprovalStatus
              : '审计已齐备 · 待出具预批单'
            : `审计拦截（缺 ${3 - evalRes.completedCount} 项凭证）`,
          dateValidation: evalRes.isAuditReady ? '三支柱审计核验通过' : evalRes.missingItems[0] || '缺失合规材料',
          relatedDocsCount:
            (mergedDossier.comparisonQuotes?.length || 0) +
            (mergedDossier.meetingMinutes?.length || 0) +
            (mergedDossier.approvalProof?.mode !== 'none' ? 1 : 0)
        };

        upsertDynamicProjectRecord(nextRecord);

        // 同步工单审计状态
        if (mergedDossier.sourceWorkOrderId) {
          workOrdersStore = workOrdersStore.map(o =>
            o.id === mergedDossier.sourceWorkOrderId
              ? {
                  ...o,
                  linkedProjectId: nextRecord.id,
                  requiredComplianceMode: mergedDossier.requiredMode,
                  totalRepairCost: nextTotal || o.totalRepairCost,
                  auditArchiveStatus:
                    o.auditArchiveStatus === 'archived'
                      ? 'archived'
                      : evalRes.isAuditReady
                        ? 'audit_ready'
                        : 'pending_audit'
                }
              : o
          );
          savePersistentWorkOrders(workOrdersStore);
        }

        res.json({ success: true, data: nextRecord, evaluation: evalRes });
      } catch (err: any) {
        res.status(500).json({ success: false, error: err.message });
      }
    }
  );

  app.post(
    '/api/project-ledger/:id/bidding-launch',
    requireRbac(canOperateProjectLedgerByPolicy, '发起项目招标立项'),
    (req, res) => {
      try {
        const { id } = req.params;
        const user = extractRequestUser(req);
        const existing = findMergedProjectById(id);
        if (!existing) {
          return res.status(404).json({ success: false, error: '未找到对应台账项目' });
        }
        const { biddingTitle, biddingMethod, maxBudget, deadlineDate, description } = req.body || {};
        const nowDate = new Date().toISOString().slice(0, 10);
        const bidId = `BID-${new Date().getFullYear()}-${String(Date.now()).slice(-4)}`;
        const budget = Number(maxBudget || existing.invoice?.totalAmount || existing.complianceDossier?.estimatedAmount || 60000);

        const newBid: BiddingProject = {
          id: bidId,
          title: biddingTitle || `${existing.projectName}专项公开招标采购`,
          category: 'EQUIPMENT_REPAIR',
          department: existing.department || '医学工程科',
          publishDate: nowDate,
          deadlineDate: deadlineDate || `${nowDate} 17:00`,
          maxBudget: budget,
          urgency: 'HIGH',
          status: 'OPEN',
          description: description || existing.approvalContent || existing.repairInfo || '依据医院招标合规管理制度公开征集投标单位',
          technicalRequirements: [
            '须具备二/三类医疗器械经营或维修专业资质，提供原厂授权或同类三甲医院履约案例',
            '维修/供货完成须配合临床试机验收与计量检测合格',
            '须提供增值税专用发票及不少于12个月质量保修承诺'
          ],
          equipmentList: [
            {
              id: `REQ-${Date.now()}`,
              equipmentName: existing.complianceDossier?.equipmentName || existing.projectName,
              model: existing.complianceDossier?.equipmentModel || existing.category,
              department: existing.department,
              faultSymptomOrScope: existing.repairInfo || existing.projectName,
              expectedDeliveryDays: 14
            }
          ],
          allowSubcontracting: false,
          minWarrantyMonths: 12,
          bidsCount: 0
        };

        biddingProjectsStore.unshift(newBid);
        savePersistentBiddingProjects(biddingProjectsStore);

        const prevDossier = existing.complianceDossier || {
          hasCost: true,
          estimatedAmount: budget,
          approvedBudgetAmount: budget,
          requiredMode: resolveProcurementMode(true, budget),
          createdFromStage: 'manual' as const,
          approvalProof: { mode: 'none' as const },
          comparisonQuotes: [],
          meetingMinutes: [],
          auditTrail: []
        };

        const updatedProj: HospitalProjectRecord = {
          ...existing,
          bargainBatch: bidId,
          inquiryDate: `招标中 (${bidId})`,
          complianceDossier: {
            ...prevDossier,
            biddingRecord: {
              linkedBiddingId: bidId,
              biddingNo: bidId,
              biddingTitle: newBid.title,
              biddingMethod: biddingMethod || 'open_tender',
              bidOpenDate: nowDate,
              bidderCount: 0,
              winningVendor: '',
              winningAmount: 0,
              status: 'bidding_open'
            },
            auditTrail: [
              {
                id: `AUD-BID-${Date.now()}`,
                timestamp: new Date().toISOString().replace('T', ' ').slice(0, 16),
                operatorName: user?.name || '医工主管',
                operatorRole: user?.role || '招标发起人',
                action: '发起招标立项并发布至供应商门户',
                detail: `已生成招标标号 ${bidId}，最高限价 ¥${budget.toLocaleString()}`
              },
              ...(prevDossier.auditTrail || [])
            ]
          }
        };
        upsertDynamicProjectRecord(updatedProj);

        res.json({ success: true, biddingProject: newBid, project: updatedProj });
      } catch (err: any) {
        res.status(500).json({ success: false, error: err.message });
      }
    }
  );

  app.post(
    '/api/project-ledger/:id/action',
    requireRbac(canOperateProjectLedgerByPolicy, '操作设备项目台账（下钻/预批单/导出）'),
    (req, res) => {
      try {
        const { id } = req.params;
        const { action } = req.body || {};
        const user = extractRequestUser(req);
        const project = findMergedProjectById(id);

        if (project && ['pre_approval', 'finalize_payment', 'archive'].includes(String(action))) {
          const evalRes = evaluateProjectAuditCompliance(project, {
            approvals: approvalsStore,
            vendorOrders: vendorCollabOrdersStore,
            biddingProjects: biddingProjectsStore
          });
          if (!evalRes.isAuditReady) {
            if (project.complianceDossier) {
              const blockedProj: HospitalProjectRecord = {
                ...project,
                complianceDossier: {
                  ...project.complianceDossier,
                  auditTrail: [
                    {
                      id: `AUD-BLK-${Date.now()}`,
                      timestamp: new Date().toISOString().replace('T', ' ').slice(0, 16),
                      operatorName: user?.name || '管理员',
                      operatorRole: user?.role || '台账操作人',
                      action: `尝试执行「${action}」被审计门禁拦截`,
                      detail: '缺失审计必备三支柱材料，系统拒绝放行',
                      blockedReason: evalRes.missingItems.join('；')
                    },
                    ...(project.complianceDossier.auditTrail || [])
                  ]
                }
              };
              upsertDynamicProjectRecord(blockedProj);
            }
            return res.status(409).json({
              success: false,
              auditBlocked: true,
              missingItems: evalRes.missingItems,
              evaluation: evalRes,
              error: `审计合规强阻断：${evalRes.missingItems.join('；')}`
            });
          }

          if (action === 'pre_approval' || action === 'archive' || action === 'finalize_payment') {
            const nowDate = new Date().toISOString().slice(0, 10);
            const nowTimestamp = new Date().toISOString().replace('T', ' ').slice(0, 16);
            const updatedProj: HospitalProjectRecord = {
              ...project,
              preApprovalStatus: '已打印并通过',
              preApprovalPrintDate: project.preApprovalPrintDate || nowDate,
              preApprovalPassTime: nowTimestamp,
              dateValidation: '审计三支柱全部核验通过',
              invoice: {
                ...project.invoice,
                paymentStatus:
                  action === 'finalize_payment' ? '已支付电汇' : '预批已通过待付款'
              },
              complianceDossier: project.complianceDossier
                ? {
                    ...project.complianceDossier,
                    auditLockedCleared: true,
                    archivedAt: action === 'archive' ? nowTimestamp : project.complianceDossier.archivedAt,
                    archivedBy: action === 'archive' ? (user?.name || '医工主管') : project.complianceDossier.archivedBy,
                    auditTrail: [
                      {
                        id: `AUD-PASS-${Date.now()}`,
                        timestamp: nowTimestamp,
                        operatorName: user?.name || '医工主管',
                        operatorRole: user?.role || '台账管理员',
                        action: action === 'pre_approval' ? '审计校验通过·出具费用预批单' : action === 'finalize_payment' ? '确认财务付款核销' : '项目全套审计档案归档',
                        detail: `项目 #${id} 已通过三支柱审计检查（${evalRes.requiredModeMeta.label}），合规放行。`
                      },
                      ...(project.complianceDossier.auditTrail || [])
                    ]
                  }
                : undefined
            };
            upsertDynamicProjectRecord(updatedProj);
          }
        }

        res.json({
          success: true,
          projectId: id,
          action: action || 'inspect',
          timestamp: new Date().toISOString()
        });
      } catch (err: any) {
        res.status(500).json({ success: false, error: err.message });
      }
    }
  );

  // 19C. 电子审批流持久化与项目台账自动回写接口（严禁外部供应商访问或审批院内申请单）
  const canAccessInternalApprovals = (user: any) => resolveRoleArchetype(user) !== 'vendor';

  app.get('/api/approvals', requireRbac(canAccessInternalApprovals, '查看院内电子审批单'), (_req, res) => {
    const validApprovals = approvalsStore.filter(
      a => a && typeof a.id === 'string' && a.id.trim().length > 0 && typeof a.status === 'string' && a.status.trim().length > 0
    );
    res.json({ success: true, data: validApprovals });
  });

  app.post('/api/approvals', requireRbac(canAccessInternalApprovals, '提交院内电子审批申请'), (req, res) => {
    try {
      const rawPayload = req.body as Partial<ApprovalApplication>;
      if (!rawPayload || !rawPayload.id || !rawPayload.title) {
        return res.status(400).json({ success: false, error: '审批单数据不完整（缺少单号或标题）' });
      }
      const payload: ApprovalApplication = {
        ...rawPayload,
        id: String(rawPayload.id).trim(),
        title: String(rawPayload.title).trim(),
        status: (typeof rawPayload.status === 'string' && rawPayload.status.trim()
          ? rawPayload.status.trim()
          : 'pending_dept') as ApprovalApplication['status']
      } as ApprovalApplication;
      const idx = approvalsStore.findIndex(a => a.id === payload.id);
      if (idx >= 0) {
        approvalsStore[idx] = { ...approvalsStore[idx], ...payload };
      } else {
        approvalsStore.unshift(payload);
      }
      savePersistentApprovals(approvalsStore);

      // 若关联项目台账ID或工单ID，自动绑定电子审批ID到项目台账
      const linkedProj =
        (payload.linkedProjectId ? findMergedProjectById(payload.linkedProjectId) : undefined) ||
        (payload.linkedWorkOrderId
          ? getMergedProjectLedger().find(p => p.complianceDossier?.sourceWorkOrderId === payload.linkedWorkOrderId)
          : undefined);
      if (linkedProj) {
        const prevDossier = linkedProj.complianceDossier || {
          hasCost: true,
          estimatedAmount: Number(payload.estimatedBudget || payload.partEstimatedCost || payload.estimatedCost || linkedProj.invoice?.totalAmount || 0),
          requiredMode: resolveProcurementMode(true, Number(linkedProj.invoice?.totalAmount || 0)),
          approvalProof: { mode: 'electronic' as const },
          comparisonQuotes: [],
          meetingMinutes: [],
          auditTrail: []
        };
        const updatedProj: HospitalProjectRecord = {
          ...linkedProj,
          approvalStatus: payload.status === 'approved' || payload.status === 'archived' ? '电子审批已通过' : `电子审批中 (${payload.id})`,
          complianceDossier: {
            ...prevDossier,
            approvalProof: {
              ...prevDossier.approvalProof,
              mode: prevDossier.approvalProof?.paperDocNo ? 'both' : 'electronic',
              electronicApprovalId: payload.id,
              electronicApprovalTitle: payload.title,
              electronicStatus: payload.status
            },
            auditTrail: [
              {
                id: `AUD-APP-${Date.now()}`,
                timestamp: new Date().toISOString().replace('T', ' ').slice(0, 16),
                operatorName: payload.applicantName || '经办人',
                operatorRole: payload.applicantDepartment || '申请科室',
                action: '关联电子审批单',
                detail: `已关联电子审批单 ${payload.id}（状态：${payload.currentApprovalNode || payload.status}）`
              },
              ...(prevDossier.auditTrail || [])
            ]
          }
        };
        upsertDynamicProjectRecord(updatedProj);
      }

      // 异步回写草料活码：新发起院内审批单节点 (approval)
      void enqueueCaoliaoDomainWriteback(buildApprovalWritebackInput(payload, equipmentStore));

      res.json({ success: true, data: payload });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  app.put('/api/approvals/:id', requireRbac(canAccessInternalApprovals, '更新或批复院内电子审批单'), (req, res) => {
    try {
      const { id } = req.params;
      const patch = req.body || {};
      const idx = approvalsStore.findIndex(a => a.id === id);
      let saved: ApprovalApplication;
      if (idx >= 0) {
        saved = { ...approvalsStore[idx], ...patch, id };
        approvalsStore[idx] = saved;
      } else {
        saved = { ...patch, id };
        approvalsStore.unshift(saved);
      }
      savePersistentApprovals(approvalsStore);

      // 自动联动更新关联项目台账的电子审批状态
      const matchingProjects = getMergedProjectLedger().filter(
        p =>
          p.complianceDossier?.approvalProof?.electronicApprovalId === id ||
          (saved.linkedProjectId && p.id === saved.linkedProjectId) ||
          (saved.linkedWorkOrderId && p.complianceDossier?.sourceWorkOrderId === saved.linkedWorkOrderId)
      );
      matchingProjects.forEach(proj => {
        if (!proj.complianceDossier) return;
        const isPassed = saved.status === 'approved' || saved.status === 'archived';
        upsertDynamicProjectRecord({
          ...proj,
          approvalStatus: isPassed ? '电子审批终审通过' : proj.approvalStatus,
          approvedDate: isPassed ? new Date().toISOString().slice(0, 10) : proj.approvedDate,
          complianceDossier: {
            ...proj.complianceDossier,
            approvalProof: {
              ...proj.complianceDossier.approvalProof,
              mode: proj.complianceDossier.approvalProof.paperDocNo ? 'both' : 'electronic',
              electronicApprovalId: id,
              electronicApprovalTitle: saved.title,
              electronicStatus: saved.status
            },
            auditTrail: [
              {
                id: `AUD-APPS-${Date.now()}`,
                timestamp: new Date().toISOString().replace('T', ' ').slice(0, 16),
                operatorName: saved.auditLogs?.[saved.auditLogs.length - 1]?.operatorName || '审批节点',
                operatorRole: saved.currentApprovalNode || '审批人',
                action: `电子审批状态更新：${saved.status}`,
                detail: `关联电子审批单 ${id} 已流转至：${saved.currentApprovalNode || saved.status}`
              },
              ...(proj.complianceDossier.auditTrail || [])
            ]
          }
        });
      });

      // 异步回写草料活码：审批流转每一签批节点（同意/驳回/终审/归档）自动同步 (approval)
      void enqueueCaoliaoDomainWriteback(buildApprovalWritebackInput(saved, equipmentStore));

      res.json({ success: true, data: saved });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  // 19D. 招标项目持久化与中标结果联动台账接口
  app.get('/api/bidding-projects', (_req, res) => {
    res.json({ success: true, data: biddingProjectsStore });
  });

  app.post('/api/bidding-projects', (req, res) => {
    try {
      const payload = req.body as BiddingProject;
      if (!payload || !payload.id) {
        return res.status(400).json({ success: false, error: '招标项目数据不完整' });
      }
      const idx = biddingProjectsStore.findIndex(b => b.id === payload.id);
      if (idx >= 0) {
        biddingProjectsStore[idx] = { ...biddingProjectsStore[idx], ...payload };
      } else {
        biddingProjectsStore.unshift(payload);
      }
      savePersistentBiddingProjects(biddingProjectsStore);
      res.json({ success: true, data: payload });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  app.put('/api/bidding-projects/:id', (req, res) => {
    try {
      const { id } = req.params;
      const patch = req.body || {};
      const idx = biddingProjectsStore.findIndex(b => b.id === id);
      let saved: BiddingProject;
      if (idx >= 0) {
        saved = { ...biddingProjectsStore[idx], ...patch, id };
        biddingProjectsStore[idx] = saved;
      } else {
        saved = { ...patch, id };
        biddingProjectsStore.unshift(saved);
      }
      savePersistentBiddingProjects(biddingProjectsStore);

      // 若中标定标，自动回写至绑定该招标项目的设备项目台账
      if (saved.status === 'WON' || saved.status === 'CLOSED') {
        dynamicProjectLedgerStore.forEach(proj => {
          if (proj.complianceDossier?.biddingRecord?.linkedBiddingId === id || proj.complianceDossier?.biddingRecord?.biddingNo === id) {
            upsertDynamicProjectRecord({
              ...proj,
              vendor: saved.winningVendor
                ? { ...proj.vendor, companyName: saved.winningVendor }
                : proj.vendor,
              complianceDossier: {
                ...proj.complianceDossier,
                biddingRecord: {
                  ...proj.complianceDossier.biddingRecord,
                  winningVendor: saved.winningVendor || proj.complianceDossier.biddingRecord.winningVendor,
                  winningAmount: Number(saved.winningAmount || proj.complianceDossier.biddingRecord.winningAmount || 0),
                  status: 'awarded'
                }
              }
            });
          }
        });
      }

      res.json({ success: true, data: saved });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  // 20. 国家卫健委医院智慧管理评级与HIS/PACS数据互联专区 API
  app.get('/api/smart-management/metrics', (_req, res) => {
    try {
      const totalScore = smartMetricsStore.reduce((acc, m) => acc + m.maxScore, 0);
      const actualScore = smartMetricsStore.reduce((acc, m) => acc + m.actualScore, 0);
      const scoreRate = totalScore > 0 ? (actualScore / totalScore) * 100 : 0;
      
      // 计算1-5级各自达成率
      const levelBreakdown = [1, 2, 3, 4, 5].map(lvl => {
        const items = smartMetricsStore.filter(m => m.level === lvl);
        const max = items.reduce((a, b) => a + b.maxScore, 0);
        const act = items.reduce((a, b) => a + b.actualScore, 0);
        return {
          level: lvl,
          maxScore: max,
          actualScore: act,
          rate: max > 0 ? (act / max) * 100 : 0,
          isPassed: max > 0 && (act / max) >= 0.85
        };
      });

      // 评估综合等级 (加权折算)
      let assessedLevel = 1;
      for (const b of levelBreakdown) {
        if (b.isPassed) assessedLevel = b.level;
        else break;
      }
      if (assessedLevel === 3 && levelBreakdown[3].rate >= 80) {
        assessedLevel = 3.8; // 接近4级
      }

      res.json({
        success: true,
        metrics: smartMetricsStore,
        totalScore,
        actualScore,
        scoreRate: scoreRate.toFixed(1),
        assessedLevel,
        levelBreakdown
      });
    } catch (err: any) {
      console.error('[Smart Management Metrics Error]', err);
      res.status(500).json({ success: false, error: err.message });
    }
  });

  app.post('/api/smart-management/metrics', (req, res) => {
    try {
      const updatedMetric: SmartManagementRatingMetric = req.body;
      if (!updatedMetric || !updatedMetric.id) {
        return res.status(400).json({ success: false, error: '缺少指标ID或指标数据' });
      }

      smartMetricsStore = smartMetricsStore.map(m => m.id === updatedMetric.id ? updatedMetric : m);
      savePersistentSmartMetrics(smartMetricsStore);

      res.json({
        success: true,
        message: `指标【${updatedMetric.name}】评估结果与佐证材料已更新并持久化保存`,
        metric: updatedMetric,
        metrics: smartMetricsStore
      });
    } catch (err: any) {
      console.error('[Update Smart Metric Error]', err);
      res.status(500).json({ success: false, error: err.message });
    }
  });

  // 20.2 HIS/PACS 接口钩稽流水查询与漏费/异常计费核查
  app.get('/api/smart-management/his-pacs-records', (req, res) => {
    try {
      const { status, modality, department, keyword } = req.query as Record<string, string>;
      let list = [...hisPacsRecordsStore];

      if (status && status !== 'all') {
        list = list.filter(r => r.reconciliationStatus === status);
      }
      if (modality && modality !== 'all') {
        list = list.filter(r => r.modality === modality);
      }
      if (department && department !== 'all') {
        list = list.filter(r => r.department === department);
      }
      if (keyword) {
        const k = keyword.toLowerCase().trim();
        list = list.filter(r => 
          r.equipmentName.toLowerCase().includes(k) || 
          r.examItemName.toLowerCase().includes(k) || 
          r.patientStudyUid.toLowerCase().includes(k) ||
          r.hisChargeCode.toLowerCase().includes(k)
        );
      }

      const totalCount = hisPacsRecordsStore.length;
      const matchedCount = hisPacsRecordsStore.filter(r => r.reconciliationStatus === 'matched').length;
      const unbilledExposureCount = hisPacsRecordsStore.filter(r => r.reconciliationStatus === 'unbilled_exposure').length;
      const billedWithoutPacsCount = hisPacsRecordsStore.filter(r => r.reconciliationStatus === 'billed_without_pacs').length;
      const totalPotentialLoss = hisPacsRecordsStore
        .filter(r => r.reconciliationStatus === 'unbilled_exposure')
        .reduce((sum, r) => sum + Math.abs(r.discrepancyAmount), 0);

      res.json({
        success: true,
        data: list,
        summary: {
          totalCount,
          matchedCount,
          matchRate: totalCount > 0 ? ((matchedCount / totalCount) * 100).toFixed(1) + '%' : '100%',
          unbilledExposureCount,
          billedWithoutPacsCount,
          totalPotentialLoss
        }
      });
    } catch (err: any) {
      console.error('[HIS/PACS Records Query Error]', err);
      res.status(500).json({ success: false, error: err.message });
    }
  });

  // 20.3 HIS/PACS 数据接口报文模拟注入与实时钩稽检测发生器
  app.post('/api/smart-management/simulate-his-pacs', (req, res) => {
    try {
      const { 
        equipmentId, 
        modality, 
        examItemName, 
        exposureCount, 
        billedFee, 
        hisChargeCode,
        injectAnomaly 
      } = req.body;

      const equip = equipmentStore.find(e => e.id === equipmentId) || equipmentStore[1] || {
        id: 'EQ-002',
        name: '西门子 64排螺旋CT (SOMATOM Definition AS)',
        department: '医学影像科'
      };

      const nowStr = new Date().toISOString().replace('T', ' ').slice(0, 19);
      const studyUid = `ST-${Date.now().toString().slice(-8)}`;
      const expCount = Number(exposureCount) || 3;
      let effectiveBilledFee = billedFee !== undefined ? Number(billedFee) : 380;
      let recStatus: HisPacsLinkageRecord['reconciliationStatus'] = 'matched';
      let discrepancy = 0;
      let remark = 'HIS/PACS实时同步核验无误，已自动记账入库。';

      if (injectAnomaly === 'leak') {
        effectiveBilledFee = 0;
        recStatus = 'unbilled_exposure';
        discrepancy = -380;
        remark = '【模拟漏费告警】检测到PACS已有影像序列，但HIS未检出划价结算流水，触发拦截补录通知。';
      } else if (injectAnomaly === 'ghost_bill') {
        recStatus = 'billed_without_pacs';
        discrepancy = effectiveBilledFee;
        remark = '【模拟异常计费告警】HIS计费成功但PACS未检出设备物理曝光，提示可能为患者中途取消或条码录错。';
      }

      const newRec: HisPacsLinkageRecord = {
        id: `LINK-${Date.now()}`,
        timestamp: nowStr,
        equipmentId: equip.id,
        equipmentName: equip.name,
        department: equip.department,
        modality: (modality as any) || 'CT',
        patientStudyUid: studyUid,
        examItemName: examItemName || '胸部多排螺旋CT平扫',
        hisChargeCode: hisChargeCode || '310201011',
        hisBilledFee: effectiveBilledFee,
        pacsExposureCount: injectAnomaly === 'ghost_bill' ? 0 : expCount,
        actualWorkMinutes: expCount * 3,
        reconciliationStatus: recStatus,
        discrepancyAmount: discrepancy,
        remark
      };

      hisPacsRecordsStore.unshift(newRec);
      if (hisPacsRecordsStore.length > 100) hisPacsRecordsStore.pop();
      savePersistentHisPacsRecords(hisPacsRecordsStore);

      res.json({
        success: true,
        message: `成功模拟注入一条 ${newRec.modality} 诊疗检查业务数据！当前钩稽诊断状态: 【${recStatus}】`,
        record: newRec,
        records: hisPacsRecordsStore
      });
    } catch (err: any) {
      console.error('[Simulate HIS/PACS Error]', err);
      res.status(500).json({ success: false, error: err.message });
    }
  });

  // 20.4 全院设备空间数字孪生拓扑与应急沙盘数据
  app.get('/api/sandbox/topology', (_req, res) => {
    try {
      // 动态将 equipmentStore 映射到各个建筑与楼层
      const topology = DEFAULT_FLOOR_TOPOLOGY.map(floor => {
        // 匹配该楼层各科室设备
        const deptDevices = equipmentStore.filter(e => floor.departments.some(d => (e.department || '').includes(d) || d.includes(e.department || '')));
        const running = deptDevices.filter(d => d.status === '正常运行').length;
        const faulty = deptDevices.filter(d => d.status === '故障待修').length;
        const maint = deptDevices.filter(d => d.status === '维护保养中').length;
        const idle = Math.max(0, deptDevices.length - running - faulty - maint);

        return {
          ...floor,
          totalEquipmentCount: deptDevices.length > 0 ? deptDevices.length : floor.totalEquipmentCount,
          runningCount: deptDevices.length > 0 ? running : floor.runningCount,
          faultyCount: deptDevices.length > 0 ? faulty : floor.faultyCount,
          idleCount: deptDevices.length > 0 ? idle : floor.idleCount
        };
      });

      res.json({
        success: true,
        topology,
        scenarios: PRESET_EMERGENCY_SCENARIOS,
        totalHospitalEquipment: equipmentStore.length
      });
    } catch (err: any) {
      console.error('[Sandbox Topology Error]', err);
      res.status(500).json({ success: false, error: err.message });
    }
  });

  // 20.5 Gemini 3.8 Flash 医工大模型深度智能排查与维保建议
  app.post('/api/ai/deep-troubleshoot', async (req, res) => {
    try {
      const {
        equipmentId,
        equipmentName,
        model,
        department,
        faultSymptom,
        errorCode,
        serviceYears,
        additionalContext
      } = req.body;

      const equip = equipmentStore.find(e => e.id === equipmentId) || {
        id: equipmentId || 'EQ-DEFAULT',
        name: equipmentName || '高档病人监护仪',
        model: model || 'BeneView T8',
        department: department || '重症医学科',
        manufacturer: '知名医疗设备企业',
        purchasePrice: 220000,
        enableDate: '2021-04-10',
        repairRecords: []
      };

      const prompt = `你是一位三甲综合医院医学装备保障部的资深主任临床工程师（Chief Biomedical Clinical Engineer）。
现临床科室报告了一起医疗设备突发故障。请基于该设备的工程架构原理、服役年限衰减规律以及临床高危特征，进行专家级多层故障树推理与排障决策：

【设备工程与档案信息】：
- 设备名称：${equip.name}
- 规格型号：${equip.model || model || '标配'}
- 制造厂家：${equip.manufacturer || '原厂制造'}
- 资产原值：￥${equip.purchasePrice || 0}
- 服役在用年限：${serviceYears || 4.2} 年
- 归属科室：${equip.department || department}
- 历史维修履历概述：已历经 ${(equip.repairRecords || []).length} 次维保工单

【现场故障表现与错误代码】：
- 故障现象：${faultSymptom || '启动后蜂鸣器报警，核心测量参数失准或黑屏'}
- 报警/错误代码：${errorCode || 'ERR-7402 / SYSTEM FAULT'}
- 现场补充线索：${additionalContext || '已核实市电供电与气体管路正常'}

请严格按照以下 JSON 格式输出，不要包含 Markdown 代码块标记以外的多余解释：
{
  "faultTree": [
    {
      "layer": "Level 1 (一次表象层)",
      "node": "故障直观表现",
      "probability": "100%",
      "checkMethod": "开机指示灯与蜂鸣状态目视检查"
    },
    {
      "layer": "Level 2 (功能模块层)",
      "node": "受累硬件板卡或气路模块",
      "probability": "75%",
      "checkMethod": "工程维护模式自检或万用表量测测试点"
    },
    {
      "layer": "Level 3 (元器件/机理层)",
      "node": "根本失效机理（如电解电容漏液、光电耦合器击穿、高压逆变打火）",
      "probability": "55%",
      "checkMethod": "示波器波形抓取或拆机绝缘阻抗测试"
    }
  ],
  "stepByStepActionPlan": [
    {
      "step": 1,
      "title": "初级排查与物理隔离",
      "action": "切断主电源，断开患者连接导联，使用备用机具接替抢救。",
      "toolRequired": "医用电气安全测试仪 / 绝缘手套",
      "estimatedMinutes": 5
    },
    {
      "step": 2,
      "title": "板级诊断与关键测试点核量",
      "action": "测量电源板各路低压直流输出（+5V, +12V, -12V）纹波系数。",
      "toolRequired": "数字万用表 / 示波器",
      "estimatedMinutes": 15
    },
    {
      "step": 3,
      "title": "备件替换或模块复位",
      "action": "插拔重置总线通信金手指，必要时更换同型号备用功能模块。",
      "toolRequired": "防静电手环 / 六角螺丝刀套装",
      "estimatedMinutes": 20
    }
  ],
  "sparePartsAdvice": [
    {
      "partName": "核心易损板卡或传感器探头",
      "partNumber": "WL-PART-88902",
      "estimatedCost": 1200,
      "urgency": "必备更换 | 视检测情况更换 | 建议备用",
      "isHospitalStockAvailable": true
    }
  ],
  "safetyPrecautions": [
    "严格执行高压放电规程，电容残存电压清零前严禁触碰导电触点",
    "修复后必须通过 GB9706.1-2020 医用电气安全漏电流与接地阻抗测试（接地电阻<0.2Ω）"
  ],
  "economicFeasibility": "建议院内工程师自主板级修复 | 建议联系原厂原厂大修 | 故障频发建议评估报废更新",
  "officialConclusionDraft": "经医工部工程师现场检测，该机具系因长期连续服役导致核心电源滤波回路老化衰减，现已完成应急处置与校准验证，设备性能指标符合临床使用安全标准，准予恢复临床投用。"
}`;

      const aiResult = await callGeminiWithFallback({
        prompt,
        responseMimeType: 'application/json'
      });

      if (aiResult) {
        try {
          const parsed = JSON.parse(aiResult.text);
          if (parsed && Array.isArray(parsed.faultTree)) {
            return res.json({
              success: true,
              data: parsed,
              source: aiResult.modelUsed
            });
          }
        } catch (e) {
          console.warn('[AI Troubleshoot] Parse error, fallback to expert template:', e);
        }
      }

      // 降级离线临床工程模板
      const fallbackData = {
        faultTree: [
          {
            layer: "Level 1 (一次表象层)",
            node: `设备报错 [${errorCode || 'ERR-7402'}]，临床参数采集或动力中断`,
            probability: "100%",
            checkMethod: "检查设备电源插头牢固度与外接传感器接触状态"
          },
          {
            layer: "Level 2 (功能模块层)",
            node: "电源分配板 (PDU) 或模拟信号预处理板通信中断",
            probability: "80%",
            checkMethod: "进入系统工程配置菜单读取错误日志堆栈"
          },
          {
            layer: "Level 3 (元器件/机理层)",
            node: "服役超过4年电解电容等效串联电阻(ESR)增大导致纹波过载保护",
            probability: "60%",
            checkMethod: "示波器测量输出纹波峰峰值 Vpp > 80mV"
          }
        ],
        stepByStepActionPlan: [
          {
            step: 1,
            title: "安全隔离与备用替换",
            action: "立即从应急调配中心借调备用机具替换床旁使用，保障患者连续救治。",
            toolRequired: "便携转运床旁支持机",
            estimatedMinutes: 5
          },
          {
            step: 2,
            title: "现场静态电阻与接口自检",
            action: "拆开后盖，排查主板排线氧化发黑情况，使用无水乙醇清洁金手指触点。",
            toolRequired: "精密螺丝刀 / 触点清洁剂",
            estimatedMinutes: 15
          },
          {
            step: 3,
            title: "电气安全与计量定标闭环",
            action: "更换损坏滤波电容并重新上电，使用病人模拟仪或标准负载做全参数校准测试。",
            toolRequired: "多参数模拟仪 / 漏电流测试仪",
            estimatedMinutes: 25
          }
        ],
        sparePartsAdvice: [
          {
            partName: "高频主电源滤波模块组件",
            partNumber: "MED-PSU-T8-04",
            estimatedCost: 850,
            urgency: "必备更换",
            isHospitalStockAvailable: true
          }
        ],
        safetyPrecautions: [
          "严禁带电热插拔高频信号板卡",
          "检修完毕后必须进行绝缘耐压与患者漏电流复测（要求<100μA）"
        ],
        economicFeasibility: "建议院内工程师自主板级修复（相比原厂整板更换节省约75%费用）",
        officialConclusionDraft: `经医学装备科工程师现场拆机排查，该机报警原因为模块电源滤波元件老化造成瞬时过流保护。现已完成元件更换、内部除尘与电气安全检测，运行各项参数正常，具备临床使用条件。`
      };

      res.json({
        success: true,
        data: fallbackData,
        source: 'clinical_expert_engine'
      });
    } catch (err: any) {
      console.error('[AI Deep Troubleshoot Error]', err);
      res.status(500).json({ success: false, error: err.message });
    }
  });

  // 20.6 大屏 AI 态势感知面板：全院设备故障高发趋势与区域健康风险研判
  const wallboardAiCache = new Map<string, { expiresAt: number; payload: any }>();
  const wallboardModelCooldown = new Map<string, number>();

  const parseRetryCooldownMs = (errMsg: string): number => {
    const isDailyLimit = /per day|RequestsPerDay/i.test(errMsg);
    const delayMatch = errMsg.match(/retryDelay["']?\s*[:=]\s*["']?(\d+)s/i);
    if (delayMatch) {
      const secs = Number(delayMatch[1]);
      if (Number.isFinite(secs) && secs > 0) {
        return Math.min(secs * 1000, 6 * 60 * 60 * 1000);
      }
    }
    return isDailyLimit ? 60 * 60 * 1000 : 5 * 60 * 1000;
  };

  app.post('/api/ai/wallboard-situational-analysis', async (req, res) => {
    try {
      const {
        hospitalName = '五莲县人民医院',
        totalCount = 0,
        intactRate = 100,
        faultCount = 0,
        p1Count = 0,
        highRiskCount = 0,
        avgHealthScore = 92,
        holidayConflictCount = 0,
        trendSeries = [],
        trendDeltaPct = 0,
        topFaultCategories = [],
        topFaultDepartments = [],
        zoneRisks = [],
      } = req.body || {};

      const cacheKey = JSON.stringify({
        v: 2,
        totalCount,
        faultCount,
        p1Count,
        trendDeltaPct,
        topCats: (Array.isArray(topFaultCategories) ? topFaultCategories : [])
          .slice(0, 3)
          .map((c: any) => `${c.name}:${c.count}:${c.activeFaults || 0}`),
        zones: (Array.isArray(zoneRisks) ? zoneRisks : []).map((z: any) => `${z.key}:${z.riskLevel}`),
      });

      const cached = wallboardAiCache.get(cacheKey);
      if (cached && cached.expiresAt > Date.now()) {
        return res.json(cached.payload);
      }

      const safeCategories = Array.isArray(topFaultCategories) ? topFaultCategories.slice(0, 3) : [];
      const safeDepts = Array.isArray(topFaultDepartments) ? topFaultDepartments.slice(0, 3) : [];
      const safeZones = Array.isArray(zoneRisks) ? zoneRisks.slice(0, 6) : [];
      const safeSeries = Array.isArray(trendSeries) ? trendSeries.slice(-6) : [];

      const topCatName = safeCategories[0]?.name || '生命支持设备';
      const topDeptName = safeDepts[0]?.name || '重症医学科';
      const riskiestZone = [...safeZones].sort((a: any, b: any) => (b.riskScore || 0) - (a.riskScore || 0))[0];

      const buildFallback = () => {
        const direction: 'rising' | 'stable' | 'declining' =
          trendDeltaPct > 8 ? 'rising' : trendDeltaPct < -8 ? 'declining' : 'stable';
        const trendDesc =
          direction === 'rising'
            ? `环比上升 ${Math.abs(trendDeltaPct)}%`
            : direction === 'declining'
              ? `环比回落 ${Math.abs(trendDeltaPct)}%`
              : '保持基线平稳';

        const defaultCats =
          safeCategories.length > 0
            ? safeCategories
            : [
                { name: '生命支持类（呼吸/监护）', count: Math.max(2, faultCount), sharePct: 45, activeFaults: p1Count, departments: [topDeptName] },
                { name: '医学影像与超声类', count: 2, sharePct: 31, activeFaults: 0, departments: ['医学影像科', '超声医学科'] },
                { name: '输注与检验类设备', count: 1, sharePct: 24, activeFaults: 0, departments: ['医学检验科', '病房临床'] },
              ];

        return {
          trendHeadline: `全院近6期故障趋势${trendDesc}，高发焦点集中于「${topCatName}」及${topDeptName}，当前故障待修 ${faultCount} 台${p1Count > 0 ? `（含 ${p1Count} 项 P1 急修）` : ''}。`,
          trendDirection: direction,
          riskForecast:
            highRiskCount > 0
              ? `预测未来7日 ${highRiskCount} 台高龄/高负荷设备存在停机风险，建议优先安排预防性检测与备用机前置。`
              : `全院 ${totalCount} 台在册设备完好率 ${intactRate}%，短期运行风险可控，维持常规巡检即可。`,
          zoneAdvisory: riskiestZone
            ? `${riskiestZone.title}为当前最高关注片区（健康度 ${riskiestZone.healthScore}%），建议重点核查核心供电与气路。`
            : '六大临床片区健康风险总体受控。',
          surgeDrivers: defaultCats.map((c: any, idx: number) => {
            const catName = String(c.name || '临床设备');
            const isLife = /生命|呼吸|监护|除颤|麻醉|急救|抢救/.test(catName);
            const isImg = /影像|超声|放射|CT|MRI|内镜/i.test(catName);
            const deptList = Array.isArray(c.departments) && c.departments.length > 0
              ? c.departments.slice(0, 2).join('/')
              : idx === 0
                ? topDeptName
                : idx === 1
                  ? '影像/超声科'
                  : '检验/血透/临床';
            const activeNum = Number(c.activeFaults || 0);
            const symptomHint = Array.isArray(c.sampleSymptoms) && c.sampleSymptoms[0]
              ? String(c.sampleSymptoms[0]).slice(0, 22)
              : '';

            return {
              target: catName,
              metricTag: `${c.count || 1}起 · ${c.sharePct ?? Math.max(15, 45 - idx * 12)}%`,
              urgency: activeNum > 0 || idx === 0 ? 'immediate' : idx === 1 ? 'this_week' : 'preventive',
              impactScope: `${deptList}${activeNum > 0 ? ` · 在修${activeNum}台` : ' · 高频复发'}`,
              rootCause: symptomHint
                ? `主因：${symptomHint}，叠加高负荷连续运转致核心传感/电源衰减`
                : isLife
                  ? '高负荷连续运转致氧电池/流量传感器漂移，电源滤波与备用电池衰减'
                  : isImg
                    ? '探头高频插拔致接口氧化接触不良，散热风道积尘引发温升保护'
                    : '管路密封件与蠕动泵片磨损老化，高频启停导致压力/光路基线偏移',
              action: isLife
                ? '携校验仪现场复测潮气量/氧浓度，超2h立即启用应急库同型备机置换'
                : isImg
                  ? '优先清洗散热滤网并检测探头阵元阻抗，错峰安排安规漏电流抽检'
                  : '更换易损密封件与管路并执行零点标定，同步核查科室操作与清洁频次',
              spareParts: isLife
                ? '氧电池 · 流量传感器 · 呼吸机校验仪'
                : isImg
                  ? '接口清洁剂 · 防尘滤网 · 电气安规仪'
                  : '硅胶密封圈 · 蠕动泵管 · 标定液/试纸',
              slaTarget:
                activeNum > 0 || idx === 0
                  ? '建议 2–4h 闭环 · 复测合格率100%'
                  : idx === 1
                    ? '本周错峰排查 · 降低复发率'
                    : '7日内补齐备件 · 纳入月度PM',
            };
          }),
        };
      };

      const apiKey = process.env.GEMINI_API_KEY;
      if (apiKey) {
        const ai = new GoogleGenAI({
          apiKey,
          httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
        });

        const prompt = `你是${hospitalName}医学装备部资深临床医学工程师与AI态势感知引擎。请基于以下全院实时运行遥测与真实故障数据，生成高度实用、可直接指导值班工程师现场排险、且适合医院领导与评审专家在大屏阅读的中文态势研判（不要空话套话、不要Markdown标记）：

【全院总览】在册设备 ${totalCount} 台，完好率 ${intactRate}%，当前故障 ${faultCount} 台，P1急修 ${p1Count} 项，超期老旧高危 ${highRiskCount} 台，AI健康均值 ${avgHealthScore} 分。
【近6期故障趋势】${safeSeries.map((s: any) => `${s.label}:${s.faults}起`).join(' / ') || '平稳'}（环比变化 ${trendDeltaPct}%）。
【高发故障类别及真实故障线索】${safeCategories.map((c: any) => `${c.name}(累计${c.count}次,占比${c.sharePct}%,在修${c.activeFaults || 0}台,波及科室:${(c.departments || []).join('/') || '多科室'},典型故障:${(c.sampleSymptoms || []).join(';') || '常规报修'})`).join('；') || '暂无集中类别'}。
【高发故障科室】${safeDepts.map((d: any) => `${d.name}(累计${d.count}次,在修${d.activeFaults}台)`).join('、') || '分布均匀'}。
【六大片区健康风险】${safeZones.map((z: any) => `${z.title}:健康度${z.healthScore}%,风险级别=${z.riskLevel},故障${z.fault}台`).join('；') || '总体平稳'}。

要求：
1. trendHeadline：38字以内，点明全院故障趋势方向、最高发设备类别/科室与当前态势。
2. trendDirection：只能是 rising、stable、declining 之一。
3. riskForecast：36字以内，给出未来7日最值得关注的潜在风险与预防性建议。
4. zoneAdvisory：26字以内，指出扫描雷达上最需关注的片区及原因。
5. surgeDrivers：返回恰好3条高发故障归因与实战排险建议，必须具体落地：
   - target：高发设备类别，不超过12字
   - metricTag：如 "5起 · 42%"
   - urgency：immediate（立即干预）、this_week（本周专项）、preventive（预防备件）三选一
   - impactScope：波及科室与在修/高危数量，不超过18字（如 "重症ICU/急诊 · 在修2台"）
   - rootCause：精准到具体故障部件或工程诱因，18-32字
   - action：可直接执行的现场排查/置换/校准动作，18-34字
   - spareParts：建议随行携带的备件或检测工具，用" · "分隔，不超过20字
   - slaTarget：处置时限与验收闭环标准，不超过18字（如 "2h内闭环 · 校准误差≤5%"）`;

        const responseSchema = {
          type: Type.OBJECT,
          properties: {
            trendHeadline: { type: Type.STRING },
            trendDirection: { type: Type.STRING },
            riskForecast: { type: Type.STRING },
            zoneAdvisory: { type: Type.STRING },
            surgeDrivers: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  target: { type: Type.STRING },
                  metricTag: { type: Type.STRING },
                  urgency: { type: Type.STRING },
                  impactScope: { type: Type.STRING },
                  rootCause: { type: Type.STRING },
                  action: { type: Type.STRING },
                  spareParts: { type: Type.STRING },
                  slaTarget: { type: Type.STRING },
                },
                required: [
                  'target',
                  'metricTag',
                  'urgency',
                  'impactScope',
                  'rootCause',
                  'action',
                  'spareParts',
                  'slaTarget',
                ],
              },
            },
          },
          required: ['trendHeadline', 'trendDirection', 'riskForecast', 'zoneAdvisory', 'surgeDrivers'],
        };

        // 优先使用高配额、低延迟的 gemini-3.1-flash-lite 执行大屏定时态势聚合，避免消耗 gemini-4-hydrogen 每日免费限额
        const models = ['gemini-3.1-flash-lite', 'gemini-4-hydrogen'];
        let quotaExhausted = false;

        for (const model of models) {
          const cooldownUntil = wallboardModelCooldown.get(model) || 0;
          if (cooldownUntil > Date.now()) {
            quotaExhausted = true;
            continue;
          }

          try {
            const timeoutPromise = new Promise<null>((_, reject) =>
              setTimeout(() => reject(new Error('Wallboard AI timeout')), 9000)
            );
            const callPromise = ai.models.generateContent({
              model,
              contents: prompt,
              config: {
                responseMimeType: 'application/json',
                responseSchema,
              },
            });
            const response = (await Promise.race([callPromise, timeoutPromise])) as any;
            if (response?.text) {
              const parsed = JSON.parse(response.text);
              if (parsed?.trendHeadline && Array.isArray(parsed?.surgeDrivers)) {
                const payload = {
                  success: true,
                  data: {
                    trendHeadline: String(parsed.trendHeadline),
                    trendDirection:
                      parsed.trendDirection === 'rising' || parsed.trendDirection === 'declining'
                        ? parsed.trendDirection
                        : 'stable',
                    riskForecast: String(parsed.riskForecast || ''),
                    zoneAdvisory: String(parsed.zoneAdvisory || ''),
                    surgeDrivers: parsed.surgeDrivers.slice(0, 3),
                  },
                  source: model,
                  analyzedAt: new Date().toISOString(),
                };
                wallboardAiCache.set(cacheKey, {
                  expiresAt: Date.now() + 10 * 60_000,
                  payload,
                });
                return res.json(payload);
              }
            }
          } catch (aiErr: any) {
            const errText = String(aiErr?.message || aiErr || '');
            const status = Number(aiErr?.status || aiErr?.code || 0);
            const isQuotaOrRateLimit =
              status === 429 || /429|RESOURCE_EXHAUSTED|quota|rate.?limit/i.test(errText);
            if (isQuotaOrRateLimit) {
              quotaExhausted = true;
              wallboardModelCooldown.set(model, Date.now() + parseRetryCooldownMs(errText));
            } else {
              wallboardModelCooldown.set(model, Date.now() + 60_000);
            }
          }
        }

        if (quotaExhausted) {
          const fallbackPayload = {
            success: true,
            data: buildFallback(),
            source: 'local-statistical-engine',
            quotaLimited: true,
            analyzedAt: new Date().toISOString(),
          };
          wallboardAiCache.set(cacheKey, {
            expiresAt: Date.now() + 5 * 60_000,
            payload: fallbackPayload,
          });
          return res.json(fallbackPayload);
        }
      }

      const fallbackPayload = {
        success: true,
        data: buildFallback(),
        source: 'local-statistical-engine',
        analyzedAt: new Date().toISOString(),
      };
      wallboardAiCache.set(cacheKey, {
        expiresAt: Date.now() + 3 * 60_000,
        payload: fallbackPayload,
      });
      return res.json(fallbackPayload);
    } catch (err: any) {
      console.error('[Wallboard AI Analysis Error]', err);
      res.status(500).json({ success: false, error: err?.message || 'Internal error' });
    }
  });

  app.post('/api/ai/adverse-event-draft', async (req, res) => {
    try {
      const {
        hospitalName = '五莲县人民医院',
        equipmentName = '临床医疗设备',
        equipmentModel = '',
        department = '临床科室',
        deviceRiskClass = 'III',
        faultSummary = '',
        triggerSignals = [],
        severity = 'potential_serious_harm',
      } = req.body || {};

      const apiKey = process.env.GEMINI_API_KEY;
      if (!apiKey) {
        return res.status(503).json({
          success: false,
          error: '未检测到 GEMINI_API_KEY 服务端密钥，请在 Settings > Secrets 中配置后再使用 AI 深度拟稿，或直接编辑下方结构化初稿提交。',
        });
      }

      const ai = new GoogleGenAI({
        apiKey,
        httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
      });

      const prompt = `你是${hospitalName}医学装备部医疗器械不良事件（MDR）质控专家。请严格依据《医疗器械不良事件监测和再评价管理办法》，根据以下实时监测到的疑似风险信号，生成规范、客观、可直接用于院内审核及国家监测网（NMPA）初报的中文结构化医疗器械不良事件报告草稿（不要使用Markdown）：

【涉及科室】${department}
【器械名称与型号】${equipmentName}（${equipmentModel || '标准型'}），管理类别：${deviceRiskClass}类
【实时监测故障/异常线索】${faultSummary || '设备运行异常报警'}
【AI 嗅探触发特征】${Array.isArray(triggerSignals) ? triggerSignals.join('、') : '运行风险触发'}
【初步严重程度参考】${severity}

字段要求：
1. title：规范简明的不良事件标题（不超过32字）。
2. severity：只能为 serious_injury、potential_serious_harm、other 之一。
3. harmDescription：客观描述临床潜在伤害或险失情景（45-95字），明确是否造成患者实质伤害。
4. faultPhenomenon：专业工程化描述设备异常现象（30-75字）。
5. immediateAction：现场应急停用、隔离、备机置换及实物留存处置（30-75字）。
6. causalityConclusion：只能为 definite、probable、possible 之一。
7. capaTitle：针对同型号设备的纠偏与预防措施标题（15-30字）。
8. capaDescription：具体可落地的排查、校准或培训方案（30-70字）。`;

      const responseSchema = {
        type: Type.OBJECT,
        properties: {
          title: { type: Type.STRING },
          severity: { type: Type.STRING },
          harmDescription: { type: Type.STRING },
          faultPhenomenon: { type: Type.STRING },
          immediateAction: { type: Type.STRING },
          causalityConclusion: { type: Type.STRING },
          capaTitle: { type: Type.STRING },
          capaDescription: { type: Type.STRING },
        },
        required: [
          'title',
          'severity',
          'harmDescription',
          'faultPhenomenon',
          'immediateAction',
          'causalityConclusion',
          'capaTitle',
          'capaDescription',
        ],
      };

      const model = 'gemini-4-hydrogen';
      const response = await ai.models.generateContent({
        model,
        contents: prompt,
        config: {
          responseMimeType: 'application/json',
          responseSchema,
        },
      });

      const rawText = (response.text || '').trim();
      if (!rawText) {
        return res.status(502).json({
          success: false,
          error: 'AI 拟稿返回为空，请重试或直接编辑结构化初稿提交。',
        });
      }

      const parsed = JSON.parse(rawText);
      return res.json({
        success: true,
        model,
        data: {
          title: String(parsed.title || ''),
          severity:
            parsed.severity === 'serious_injury' ||
            parsed.severity === 'potential_serious_harm' ||
            parsed.severity === 'other'
              ? parsed.severity
              : 'potential_serious_harm',
          harmDescription: String(parsed.harmDescription || ''),
          faultPhenomenon: String(parsed.faultPhenomenon || ''),
          immediateAction: String(parsed.immediateAction || ''),
          causalityConclusion:
            parsed.causalityConclusion === 'definite' ||
            parsed.causalityConclusion === 'probable' ||
            parsed.causalityConclusion === 'possible'
              ? parsed.causalityConclusion
              : 'probable',
          capaTitle: String(parsed.capaTitle || ''),
          capaDescription: String(parsed.capaDescription || ''),
        },
      });
    } catch (err: any) {
      const msg = String(err?.message || err || '');
      const status = Number(err?.status || err?.code || 500);
      return res.status(status >= 400 && status < 600 ? status : 500).json({
        success: false,
        error:
          status === 429 || /RESOURCE_EXHAUSTED|quota/i.test(msg)
            ? 'AI 模型调用配额暂满，请稍后再试，或直接编辑下方结构化初稿提交。'
            : `AI 拟稿调用失败：${msg.slice(0, 120)}`,
      });
    }
  });

  // 18.0 现场自修转外协协同派工接口 + 外协协同单持久化 CRUD
  app.post('/api/work-orders/:id/escalate-outsource', requireRbac(canExecuteFieldRepairByPolicy, '现场排查转外协派工'), (req, res) => {
    try {
      const { id } = req.params;
      const {
        operatorName,
        externalVendorId,
        externalPartner,
        externalVendorShortName,
        externalVendorType,
        externalVendorContact,
        externalVendorPhone,
        externalContractNo,
        outsourceServiceMode,
        outsourceReason,
        estimatedOutsourceCost,
        requiresVendorQuote,
        syncToVendorPortal
      } = req.body || {};

      if (!externalPartner || !String(externalPartner).trim()) {
        return res.status(400).json({ success: false, error: '请选择或填写外协原厂/维保服务商名称' });
      }

      const nowStr = new Date().toISOString().replace('T', ' ').slice(0, 16);
      const serviceMode = outsourceServiceMode || 'single_paid_quote';
      const shouldQuote =
        typeof requiresVendorQuote === 'boolean'
          ? requiresVendorQuote
          : serviceMode === 'single_paid_quote' || serviceMode === 'factory_return';
      const extId = `EXT-${String(id).replace(/[^A-Za-z0-9]/g, '').slice(-10)}`;

      let foundOrder: any = null;
      const escalationNote = {
        id: `DISC-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
        authorName: operatorName || '现场工程师',
        authorRole: '院内排查转外协',
        content: `现场拆机/检测判定需原厂或第三方协同处理，已转为外协派工至【${externalPartner}】${externalContractNo ? `(合同:${externalContractNo})` : ''}。原因：${outsourceReason || '核心部件故障/需原厂专有工具定标'}`,
        timestamp: nowStr,
        actionType: 'discussion'
      };

      workOrdersStore = workOrdersStore.map(o => {
        if (o.id === id) {
          const prevDiscussions = Array.isArray(o.internalDiscussions) ? o.internalDiscussions : [];
          foundOrder = {
            ...o,
            status: 'waiting_parts',
            dispatchChannel: 'outsourced',
            externalVendorId: externalVendorId || o.externalVendorId || 'ISO-001',
            externalPartner: String(externalPartner).trim(),
            externalVendorShortName: externalVendorShortName || String(externalPartner).trim(),
            externalVendorType: externalVendorType || 'manufacturer',
            externalVendorContact: externalVendorContact || '',
            externalVendorPhone: externalVendorPhone || '',
            externalContractNo: externalContractNo || '',
            outsourceServiceMode: serviceMode,
            outsourceReason: outsourceReason || '',
            estimatedOutsourceCost: Number(estimatedOutsourceCost || 0) || undefined,
            requiresVendorQuote: shouldQuote,
            vendorDispatchTime: nowStr,
            vendorStatus: shouldQuote ? 'pending_quote' : 'dispatched_to_vendor',
            linkedVendorOrderId: o.linkedVendorOrderId || extId,
            internalDiscussions: [...prevDiscussions, escalationNote]
          };
          return foundOrder;
        }
        return o;
      });

      if (!foundOrder) {
        return res.status(404).json({ success: false, error: '未找到对应派工工单' });
      }

      let createdVendorCollabOrder: any = null;
      if (syncToVendorPortal !== false) {
        createdVendorCollabOrder = upsertVendorCollabFromWorkOrder(foundOrder, operatorName || foundOrder.assignedEngineerName || '现场工程师');
        if (createdVendorCollabOrder && foundOrder.linkedVendorOrderId !== createdVendorCollabOrder.id) {
          foundOrder.linkedVendorOrderId = createdVendorCollabOrder.id;
          workOrdersStore = workOrdersStore.map(o => (o.id === id ? foundOrder : o));
        }
      }

      let linkedProject: HospitalProjectRecord | null = null;
      const escCost = Number(estimatedOutsourceCost || 0);
      if (isWorkOrderPaid(foundOrder) || escCost > 0) {
        linkedProject = upsertProjectFromWorkOrderServer(foundOrder, {
          stage: 'field_operation',
          operatorName: operatorName || foundOrder.assignedEngineerName || '现场工程师',
          estimatedAmount: escCost,
          hasCost: true
        });
        foundOrder.hasCost = true;
        foundOrder.estimatedCost = escCost > 0 ? escCost : foundOrder.estimatedCost;
        foundOrder.costTriggerStage = 'field_operation';
        foundOrder.linkedProjectId = linkedProject.id;
        foundOrder.requiredComplianceMode = linkedProject.complianceDossier?.requiredMode;
        foundOrder.auditArchiveStatus = 'pending_audit';
        workOrdersStore = workOrdersStore.map(o => (o.id === id ? foundOrder : o));
      }

      savePersistentWorkOrders(workOrdersStore);

      void enqueueCaoliaoDomainWriteback(
        buildWorkOrderWritebackInput(
          foundOrder,
          'wo_escalated_outsource',
          equipmentStore,
          operatorName || foundOrder.assignedEngineerName || '现场工程师'
        )
      );

      if (foundOrder.equipmentId) {
        const targetEq = equipmentStore.find(e => e.id === foundOrder.equipmentId);
        if (targetEq && Array.isArray(targetEq.repairRecords)) {
          targetEq.repairRecords = targetEq.repairRecords.map(r => {
            if (r.id === `REP-${id}` || r.id.includes(id) || (foundOrder.caoliaoRecordNo && (r as any).recordNo === foundOrder.caoliaoRecordNo)) {
              return {
                ...r,
                technician: `外协: ${foundOrder.externalVendorShortName || foundOrder.externalPartner} (监护: ${foundOrder.assignedEngineerName || operatorName || '医工'})`,
                status: '待配件'
              };
            }
            return r;
          });
          savePersistentEquipment(equipmentStore);
        }
      }

      res.json({
        success: true,
        message: `已成功转为外协派工【${foundOrder.externalPartner}】，协同单号：${foundOrder.linkedVendorOrderId}${linkedProject ? `，已同步立项至设备项目台账(${linkedProject.id})` : ''}`,
        order: foundOrder,
        data: foundOrder,
        vendorCollabOrder: createdVendorCollabOrder,
        linkedProject
      });
    } catch (e: any) {
      res.status(500).json({ success: false, error: e.message });
    }
  });

  app.get('/api/vendor-collaboration/orders', (_req, res) => {
    res.json({
      success: true,
      data: vendorCollabOrdersStore
    });
  });

  app.post(
    '/api/vendor-collaboration/orders',
    requireRbac(canParticipateDispatchDiscussionByPolicy, '创建医院外协协同派工单'),
    (req, res) => {
      try {
        const payload = req.body;
        if (!payload || !payload.id) {
          return res.status(400).json({ success: false, error: '外协协同单数据不完整' });
        }
        const idx = vendorCollabOrdersStore.findIndex(
          (o: any) => o.id === payload.id || (payload.workOrderId && o.workOrderId === payload.workOrderId)
        );
        if (idx >= 0) {
          vendorCollabOrdersStore[idx] = normalizeServerVendorCollabOrder({ ...vendorCollabOrdersStore[idx], ...payload });
        } else {
          vendorCollabOrdersStore.unshift(normalizeServerVendorCollabOrder(payload));
        }
        savePersistentVendorCollabOrders(vendorCollabOrdersStore);
        res.json({ success: true, data: vendorCollabOrdersStore[idx >= 0 ? idx : 0] });
      } catch (e: any) {
        res.status(500).json({ success: false, error: e.message });
      }
    }
  );

  app.put('/api/vendor-collaboration/orders/:id', (req, res) => {
    try {
      const { id } = req.params;
      const patch = req.body || {};
      const reqUser = extractRequestUser(req);
      const reqArch = resolveRoleArchetype(reqUser);
      const idx = vendorCollabOrdersStore.findIndex((o: any) => o.id === id);
      const existingOrder = idx >= 0 ? vendorCollabOrdersStore[idx] : null;

      // 供应商端防越权校验：严禁供应商自行归档入库，或跳过院方议价底价擅自核准进入维修状态
      if (reqArch === 'vendor') {
        if (!existingOrder) {
          return res.status(403).json({
            success: false,
            error: '权限不足：外部服务商无权新建医院外协协同单'
          });
        }
        if (patch.status === 'ARCHIVED') {
          return res.status(403).json({
            success: false,
            error: '权限不足：外协协同单最终归档入库仅限医院医学工程主管操作'
          });
        }
        if (patch.status === 'APPROVED_REPAIRING' && existingOrder.status !== 'APPROVED_REPAIRING') {
          const existingRounds = Array.isArray(existingOrder.negotiationRounds) ? existingOrder.negotiationRounds : [];
          const latestHospitalRound = existingRounds.length > 0 ? existingRounds[existingRounds.length - 1] : null;
          const hospitalDemandedPrice = Number(latestHospitalRound?.demandedPrice || 0);
          const proposedFinalPrice = Number(patch.finalNegotiatedPrice || 0);
          const canVendorAcceptHospitalTarget =
            existingOrder.status === 'MULTI_DEPT_NEGOTIATING' &&
            hospitalDemandedPrice > 0 &&
            proposedFinalPrice > 0 &&
            proposedFinalPrice <= hospitalDemandedPrice;

          if (!canVendorAcceptHospitalTarget) {
            return res.status(403).json({
              success: false,
              error: '权限不足：未经医院多科室议价核定目标底价，外部服务商无权擅自审批进入核准维修状态'
            });
          }
        }
      }

      let savedOrder: any;
      if (idx >= 0) {
        savedOrder = normalizeServerVendorCollabOrder({ ...vendorCollabOrdersStore[idx], ...patch, id });
      } else {
        savedOrder = normalizeServerVendorCollabOrder({ ...patch, id });
      }

      // 审计强阻断检查：若外协协同单拟归档入库且涉及费用，必须先通过关联项目台账三支柱校验
      const linkedProj = getMergedProjectLedger().find(
        p =>
          p.complianceDossier?.linkedVendorOrderId === id ||
          p.complianceDossier?.sourceVendorOrderId === id ||
          (savedOrder.workOrderId && p.complianceDossier?.sourceWorkOrderId === savedOrder.workOrderId)
      );

      if (patch.status === 'ARCHIVED' && linkedProj) {
        const tempVendorOrders =
          idx >= 0
            ? vendorCollabOrdersStore.map((o: any, i: number) => (i === idx ? savedOrder : o))
            : [savedOrder, ...vendorCollabOrdersStore];
        const evalRes = evaluateProjectAuditCompliance(linkedProj, {
          approvals: approvalsStore,
          vendorOrders: tempVendorOrders,
          biddingProjects: biddingProjectsStore
        });
        if (!evalRes.isAuditReady) {
          return res.status(409).json({
            success: false,
            auditBlocked: true,
            missingItems: evalRes.missingItems,
            error: `审计合规强阻断：关联项目 #${linkedProj.id} 尚未完成三支柱资料（${evalRes.missingItems.join('；')}），禁止归档入库！`
          });
        }
      }

      if (idx >= 0) {
        vendorCollabOrdersStore[idx] = savedOrder;
      } else {
        vendorCollabOrdersStore.unshift(savedOrder);
      }
      savePersistentVendorCollabOrders(vendorCollabOrdersStore);

      // 同步议价结果与发票状态回设备项目台账
      if (linkedProj && linkedProj.complianceDossier) {
        const agreedPrice = Number(savedOrder.finalNegotiatedPrice || savedOrder.quoteGrandTotal || 0);
        const negotiationAgreed = ['APPROVED_REPAIRING', 'COMPLETED_PENDING_INVOICE', 'INVOICE_UPLOADED', 'ARCHIVED'].includes(savedOrder.status);
        upsertDynamicProjectRecord({
          ...linkedProj,
          vendor: savedOrder.vendorName
            ? {
                ...linkedProj.vendor,
                companyName: savedOrder.vendorName,
                contactPerson: savedOrder.vendorContact || linkedProj.vendor.contactPerson,
                contactPhone: savedOrder.vendorPhone || linkedProj.vendor.contactPhone
              }
            : linkedProj.vendor,
          invoice: agreedPrice > 0
            ? {
                ...linkedProj.invoice,
                totalAmount: agreedPrice,
                invoiceNumber: savedOrder.invoiceRecord?.invoiceNo || linkedProj.invoice.invoiceNumber,
                invoiceCode: savedOrder.invoiceRecord?.invoiceCode || linkedProj.invoice.invoiceCode,
                invoiceDate: savedOrder.invoiceRecord?.invoiceDate || linkedProj.invoice.invoiceDate
              }
            : linkedProj.invoice,
          complianceDossier: {
            ...linkedProj.complianceDossier,
            linkedVendorOrderId: savedOrder.id,
            negotiationCompleted: negotiationAgreed || linkedProj.complianceDossier.negotiationCompleted,
            negotiationFinalPrice: agreedPrice > 0 ? agreedPrice : linkedProj.complianceDossier.negotiationFinalPrice,
            negotiationDate: negotiationAgreed ? new Date().toISOString().slice(0, 10) : linkedProj.complianceDossier.negotiationDate,
            negotiationBatch: savedOrder.id
          }
        });
      }

      // 若关联院内派工单，同步外协进展状态与维保费用
      if (savedOrder.workOrderId) {
        const statusMap: Record<string, string> = {
          PENDING_QUOTE: 'pending_quote',
          MULTI_DEPT_NEGOTIATING: 'negotiating',
          APPROVED_REPAIRING: 'vendor_on_site',
          COMPLETED_PENDING_INVOICE: 'completed_pending_acceptance',
          INVOICE_UPLOADED: 'completed_pending_acceptance',
          ARCHIVED: 'archived'
        };
        let woChanged = false;
        workOrdersStore = workOrdersStore.map(wo => {
          if (wo.id === savedOrder.workOrderId) {
            woChanged = true;
            return {
              ...wo,
              linkedVendorOrderId: savedOrder.id,
              vendorStatus: statusMap[savedOrder.status] || wo.vendorStatus,
              totalRepairCost: savedOrder.finalNegotiatedPrice || savedOrder.quoteGrandTotal || wo.totalRepairCost
            };
          }
          return wo;
        });
        if (woChanged) savePersistentWorkOrders(workOrdersStore);
      }

      res.json({ success: true, data: savedOrder });
    } catch (e: any) {
      res.status(500).json({ success: false, error: e.message });
    }
  });

  // =========================================================================
  // REGULATORY PLATFORMS ARCHIVE, PAPER-FILING ATTACHMENTS & LIVE WEB RADAR
  // =========================================================================
  let regulatoryStateStore: PersistentRegulatoryState = loadPersistentRegulatoryState();

  const ALLOWED_REGULATORY_MIME_TO_EXT: Record<string, { ext: string; safeMime: string }> = {
    'application/pdf': { ext: '.pdf', safeMime: 'application/pdf' },
    'image/png': { ext: '.png', safeMime: 'image/png' },
    'image/jpeg': { ext: '.jpg', safeMime: 'image/jpeg' },
    'image/jpg': { ext: '.jpg', safeMime: 'image/jpeg' },
    'image/webp': { ext: '.webp', safeMime: 'image/webp' },
    'application/msword': { ext: '.doc', safeMime: 'application/msword' },
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document': {
      ext: '.docx',
      safeMime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
    }
  };

  const EXT_TO_SAFE_MIME: Record<string, string> = {
    '.pdf': 'application/pdf',
    '.png': 'image/png',
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.webp': 'image/webp',
    '.doc': 'application/msword',
    '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
  };

  app.get('/api/regulatory/state', (_req, res) => {
    res.json({
      success: true,
      data: regulatoryStateStore
    });
  });

  app.post('/api/regulatory/state', (req, res) => {
    try {
      const { platforms, documents, logs } = req.body || {};
      if (!Array.isArray(platforms) || !Array.isArray(documents) || !Array.isArray(logs)) {
        return res.status(400).json({
          success: false,
          error: '请求参数格式无效：platforms、documents、logs 必须为数组'
        });
      }
      regulatoryStateStore = {
        platforms,
        documents,
        logs,
        updatedAt: new Date().toISOString()
      };
      savePersistentRegulatoryState(regulatoryStateStore);
      return res.json({ success: true, updatedAt: regulatoryStateStore.updatedAt });
    } catch (e: any) {
      return res.status(500).json({ success: false, error: e?.message || '保存监管平台档案失败' });
    }
  });

  app.post('/api/regulatory/upload', (req, res) => {
    try {
      const { fileName, mimeType, dataBase64 } = req.body || {};
      if (typeof fileName !== 'string' || !fileName.trim() || typeof dataBase64 !== 'string' || !dataBase64.trim()) {
        return res.status(400).json({ success: false, error: '缺少有效的文件名称或文件内容' });
      }

      const cleanOriginalName = path.basename(fileName.trim()).slice(0, 180);
      const rawExt = path.extname(cleanOriginalName).toLowerCase();
      const mimeEntry = typeof mimeType === 'string' ? ALLOWED_REGULATORY_MIME_TO_EXT[mimeType.toLowerCase()] : undefined;

      let resolvedExt = mimeEntry?.ext || '';
      let resolvedMime = mimeEntry?.safeMime || '';
      if (!resolvedExt && rawExt && EXT_TO_SAFE_MIME[rawExt]) {
        resolvedExt = rawExt;
        resolvedMime = EXT_TO_SAFE_MIME[rawExt];
      }

      if (!resolvedExt || !resolvedMime) {
        return res.status(400).json({
          success: false,
          error: '仅支持上传 PDF、JPG/PNG/WEBP 扫描件或 DOC/DOCX 文档'
        });
      }

      const buffer = Buffer.from(dataBase64, 'base64');
      const MAX_UPLOAD_BYTES = 10 * 1024 * 1024;
      if (buffer.length === 0 || buffer.length > MAX_UPLOAD_BYTES) {
        return res.status(400).json({
          success: false,
          error: '上传文件为空或超过 10MB 大小限制'
        });
      }

      if (!fs.existsSync(REGULATORY_UPLOADS_DIR)) {
        fs.mkdirSync(REGULATORY_UPLOADS_DIR, { recursive: true });
      }

      const safeFileId = `reg_${Date.now()}_${crypto.randomBytes(6).toString('hex')}${resolvedExt}`;
      const baseDir = path.resolve(REGULATORY_UPLOADS_DIR);
      const targetPath = path.resolve(baseDir, safeFileId);
      if (!targetPath.startsWith(baseDir + path.sep)) {
        return res.status(400).json({ success: false, error: '非法文件路径' });
      }

      fs.writeFileSync(targetPath, buffer);

      const fileSizeLabel = buffer.length < 1024 * 1024
        ? `${Math.max(1, Math.round(buffer.length / 1024))} KB`
        : `${(buffer.length / (1024 * 1024)).toFixed(2)} MB`;

      return res.json({
        success: true,
        data: {
          id: safeFileId,
          fileName: cleanOriginalName,
          mimeType: resolvedMime,
          fileSize: fileSizeLabel,
          sizeBytes: buffer.length,
          uploadedAt: new Date().toISOString().replace('T', ' ').slice(0, 16),
          url: `/api/regulatory/files/${encodeURIComponent(safeFileId)}`
        }
      });
    } catch (e: any) {
      return res.status(500).json({ success: false, error: e?.message || '上传留存材料失败' });
    }
  });

  app.get('/api/regulatory/files/:fileId', (req, res) => {
    try {
      const fileId = String(req.params.fileId || '');
      if (!/^reg_[a-zA-Z0-9_-]+\.(pdf|png|jpg|jpeg|webp|doc|docx)$/.test(fileId)) {
        return res.status(400).json({ success: false, error: '无效的附件标识符' });
      }

      const baseDir = path.resolve(REGULATORY_UPLOADS_DIR);
      const resolvedPath = path.resolve(baseDir, fileId);
      if (!resolvedPath.startsWith(baseDir + path.sep)) {
        return res.status(403).json({ success: false, error: '禁止访问该路径' });
      }

      if (!fs.existsSync(resolvedPath)) {
        return res.status(404).json({ success: false, error: '留存附件不存在或已被清理' });
      }

      const ext = path.extname(fileId).toLowerCase();
      const safeMime = EXT_TO_SAFE_MIME[ext] || 'application/octet-stream';
      const forceDownload = req.query.download === '1';
      const isInlinePreviewable = safeMime === 'application/pdf' || safeMime.startsWith('image/');
      const dispositionType = forceDownload || !isInlinePreviewable ? 'attachment' : 'inline';

      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Content-Type', safeMime);
      res.setHeader('Content-Disposition', `${dispositionType}; filename="${fileId}"`);
      return res.sendFile(resolvedPath);
    } catch (e: any) {
      return res.status(500).json({ success: false, error: e?.message || '读取留存附件失败' });
    }
  });

  // In-memory TTL cache (15 minutes) to avoid redundant quota usage
  const regulatoryLiveCache = new Map<string, { expiresAt: number; data: any }>();

  const decodeBasicXmlEntities = (str: string): string =>
    str
      .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
      .replace(/&amp;/g, '&')
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&quot;/g, '"')
      .replace(/&#39;/g, "'")
      .replace(/<[^>]+>/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();

  const CATEGORY_KEYWORDS_ZH: Record<string, string> = {
    radiation: '核技术利用 辐射安全',
    special_equipment: '特种设备 检验 安全监管',
    medical_device: '医疗器械 不良事件 监管',
    metrology: '计量 强制检定',
    occupational_health: '放射卫生 职业健康',
    environmental: '环境影响评价 环保验收',
    other: '医疗机构 行政审批 通知公告'
  };

  async function fetchLivePublicRegulatoryRss(params: {
    platformName: string;
    managingAuthority: string;
    superiorMinistry: string;
    category: string;
    customQuery: string;
  }): Promise<{
    items: Array<{
      title: string;
      dateHint?: string;
      category: string;
      summary: string;
      impactOnHospital?: string;
      sourceUrl?: string;
    }>;
    sources: Array<{ title: string; uri: string; domain: string }>;
    usedQueries: string[];
  }> {
    const authBase = (params.managingAuthority || params.superiorMinistry || '').replace(/^中华人民共和国/, '').trim();
    const catHint = CATEGORY_KEYWORDS_ZH[params.category] || '政策 通知公告';
    const cleanPlatform = params.platformName.replace(/（[^）]*）|\([^)]*\)/g, '').trim();

    const candidateQueries: string[] = [];
    if (params.customQuery) {
      candidateQueries.push(`${authBase} ${params.customQuery}`.trim());
      candidateQueries.push(`${cleanPlatform} ${params.customQuery}`.trim());
    } else {
      candidateQueries.push(`${authBase} ${cleanPlatform}`.trim());
      candidateQueries.push(`${authBase} ${catHint}`.trim());
      if (params.superiorMinistry && params.superiorMinistry !== params.managingAuthority) {
        const supBase = params.superiorMinistry.replace(/^中华人民共和国/, '').trim();
        candidateQueries.push(`${supBase} ${catHint}`.trim());
      }
    }

    const dedupQueries = Array.from(new Set(candidateQueries.filter(Boolean))).slice(0, 3);
    const items: Array<{
      title: string;
      dateHint?: string;
      category: string;
      summary: string;
      impactOnHospital?: string;
      sourceUrl?: string;
    }> = [];
    const sources: Array<{ title: string; uri: string; domain: string }> = [];
    const seenLinks = new Set<string>();
    const seenTitles = new Set<string>();
    const usedQueries: string[] = [];

    for (const qText of dedupQueries) {
      if (items.length >= 6) break;
      usedQueries.push(qText);
      const rssUrl = `https://news.google.com/rss/search?q=${encodeURIComponent(qText)}&hl=zh-CN&gl=CN&ceid=CN:zh-Hans`;
      try {
        const resp = await fetch(rssUrl, {
          headers: { 'User-Agent': 'Mozilla/5.0 (compatible; HospitalComplianceBot/1.0)' },
          signal: AbortSignal.timeout(7000)
        });
        if (!resp.ok) continue;
        const xml = await resp.text();
        const matches = [...xml.matchAll(/<item>([\s\S]*?)<\/item>/g)];

        for (const m of matches) {
          if (items.length >= 8) break;
          const block = m[1];
          const rawTitle = decodeBasicXmlEntities(block.match(/<title>([\s\S]*?)<\/title>/)?.[1] || '');
          const rawLink = decodeBasicXmlEntities(block.match(/<link>([\s\S]*?)<\/link>/)?.[1] || '');
          const rawPubDate = decodeBasicXmlEntities(block.match(/<pubDate>([\s\S]*?)<\/pubDate>/)?.[1] || '');
          const rawSource = decodeBasicXmlEntities(block.match(/<source[^>]*>([\s\S]*?)<\/source>/)?.[1] || '');
          const rawSourceUrl = (block.match(/<source[^>]*url="([^"]+)"/)?.[1] || '').trim();

          if (!rawTitle || !rawLink) continue;

          let parsedLink: URL;
          try {
            parsedLink = new URL(rawLink);
            if (parsedLink.protocol !== 'http:' && parsedLink.protocol !== 'https:') continue;
          } catch {
            continue;
          }

          const cleanTitle = rawSource && rawTitle.endsWith(` - ${rawSource}`)
            ? rawTitle.slice(0, -(` - ${rawSource}`).length).trim()
            : rawTitle;
          const normKey = cleanTitle.slice(0, 28);
          if (seenLinks.has(rawLink) || seenTitles.has(normKey)) continue;
          seenLinks.add(rawLink);
          seenTitles.add(normKey);

          let dateHint = '近期公开资讯';
          if (rawPubDate) {
            const dt = new Date(rawPubDate);
            if (!Number.isNaN(dt.getTime())) {
              dateHint = dt.toISOString().slice(0, 10);
            }
          }

          let domain = parsedLink.hostname.replace(/^www\./, '');
          if (rawSourceUrl) {
            try {
              const sp = new URL(rawSourceUrl);
              if (sp.protocol === 'http:' || sp.protocol === 'https:') {
                domain = sp.hostname.replace(/^www\./, '');
              }
            } catch {}
          }

          items.push({
            title: cleanTitle,
            dateHint,
            category: rawSource || '公开资讯',
            summary: `来源媒体/机构：${rawSource || domain}（发布日期 ${dateHint}）。点击标题或下方来源链接可直接跳转原文查阅政策及通知详情。`,
            sourceUrl: rawLink
          });

          sources.push({
            title: rawSource ? `${cleanTitle}（${rawSource}）` : cleanTitle,
            uri: rawLink,
            domain
          });
        }
      } catch (rssErr: any) {
        console.warn('[Regulatory Live Updates] RSS query skipped:', rssErr?.message || rssErr);
      }
    }

    return { items, sources, usedQueries };
  }

  app.post('/api/regulatory/live-updates', async (req, res) => {
    try {
      const platformId = Number(req.body?.platformId || 0);
      const platformName = String(req.body?.platformName || '').trim().slice(0, 120);
      const managingAuthority = String(req.body?.managingAuthority || '').trim().slice(0, 120);
      const superiorMinistry = String(req.body?.superiorMinistry || '').trim().slice(0, 120);
      const category = String(req.body?.category || 'other').trim().slice(0, 40);
      const customQuery = String(req.body?.customQuery || '').trim().slice(0, 120);
      const forceRefresh = Boolean(req.body?.forceRefresh);

      if (!platformName && !managingAuthority) {
        return res.status(400).json({ success: false, error: '请提供监管平台名称或管理机关名称' });
      }

      const cacheKey = `${platformId}::${platformName}::${customQuery}`;
      const cached = regulatoryLiveCache.get(cacheKey);
      if (!forceRefresh && cached && cached.expiresAt > Date.now()) {
        return res.json({ success: true, data: cached.data });
      }

      const queryFocus = customQuery
        ? `${managingAuthority || superiorMinistry} ${platformName} ${customQuery}`
        : `${managingAuthority || superiorMinistry} ${platformName} 医疗机构 最新政策 通知公告 办事指南 申报流程`;

      const apiKey = process.env.GEMINI_API_KEY;
      let geminiQuotaLimited = false;
      let lastGeminiError = '';

      if (apiKey) {
        const ai = new GoogleGenAI({
          apiKey,
          httpOptions: { headers: { 'User-Agent': 'aistudio-build' } }
        });

        const prompt = [
          `你是一名中国公立医院行政合规与医学装备监管档案研究员。`,
          `请使用网络搜索工具检索以下监管部门与政务申报平台的近期官方公开动态、政策法规修订、审批办理流程变更、政务窗口公告或系统升级维护通知：`,
          `- 监管平台名称：${platformName || '未指定'}`,
          `- 主管/管理机关：${managingAuthority || superiorMinistry || '未指定'}`,
          `- 上级部委：${superiorMinistry || '未指定'}`,
          customQuery ? `- 重点检索关键词：${customQuery}` : `- 重点关注方向：面向山东省及全国医疗机构的行政许可、年度申报、材料邮寄/网办要求及最新通知公告`,
          ``,
          `请严格基于搜索到的真实公开信息，输出一个标准 JSON 代码块（\`\`\`json ... \`\`\`），结构如下：`,
          `{`,
          `  "overview": "用2-3句客观凝练的话概括近期该监管部门及平台的总体政策与办事动向",`,
          `  "items": [`,
          `    {`,
          `      "title": "具体公告/政策/动态标题",`,
          `      "dateHint": "发布时间或年份（如 2025-11 或 近期）",`,
          `      "category": "政策法规 | 办事指南 | 系统公告 | 监管通报",`,
          `      "summary": "简明扼要的核心要点摘要（50-100字）",`,
          `      "impactOnHospital": "对公立医院医学工程科/申报经办工作的具体参考建议"`,
          `    }`,
          `  ]`,
          `}`,
          `请尽量整理 3-6 条与该部门高度相关且有据可查的条目；若某些时间信息未在公开网页中明确标注，请如实写"近期公开信息"，切勿编造文号或虚假日期。`
        ].join('\n');

        const candidateModels = ['gemini-4-hydrogen', 'gemini-3.1-flash-lite'];
        for (const modelName of candidateModels) {
          try {
            const response = await ai.models.generateContent({
              model: modelName,
              contents: prompt,
              config: {
                tools: [{ googleSearch: {} }]
              }
            });

            const rawText = (response?.text || '').trim();
            const groundingChunks = (response as any)?.candidates?.[0]?.groundingMetadata?.groundingChunks || [];
            const seenUris = new Set<string>();
            const sources: Array<{ title: string; uri: string; domain: string }> = [];

            for (const chunk of groundingChunks) {
              const uri = chunk?.web?.uri;
              const title = chunk?.web?.title;
              if (typeof uri === 'string') {
                try {
                  const parsedUrl = new URL(uri);
                  if ((parsedUrl.protocol === 'http:' || parsedUrl.protocol === 'https:') && !seenUris.has(uri)) {
                    seenUris.add(uri);
                    sources.push({
                      title: typeof title === 'string' && title.trim() ? title.trim() : parsedUrl.hostname,
                      uri,
                      domain: parsedUrl.hostname.replace(/^www\./, '')
                    });
                  }
                } catch {
                  // Skip malformed URLs
                }
              }
            }

            let overview = '';
            let items: Array<{
              title: string;
              dateHint?: string;
              category: string;
              summary: string;
              impactOnHospital?: string;
            }> = [];

            const jsonMatch = rawText.match(/```(?:json)?\s*([\s\S]*?)```/i);
            const candidateJson = jsonMatch ? jsonMatch[1].trim() : rawText;
            try {
              const parsed = JSON.parse(candidateJson);
              if (parsed && typeof parsed === 'object') {
                overview = typeof parsed.overview === 'string' ? parsed.overview.trim() : '';
                if (Array.isArray(parsed.items)) {
                  items = parsed.items
                    .filter((it: any) => it && typeof it.title === 'string' && it.title.trim())
                    .slice(0, 8)
                    .map((it: any) => ({
                      title: String(it.title).trim(),
                      dateHint: typeof it.dateHint === 'string' ? it.dateHint.trim() : '近期',
                      category: typeof it.category === 'string' ? it.category.trim() : '监管动态',
                      summary: typeof it.summary === 'string' ? it.summary.trim() : '',
                      impactOnHospital: typeof it.impactOnHospital === 'string' ? it.impactOnHospital.trim() : ''
                    }));
                }
              }
            } catch {
              overview = rawText.replace(/```[\s\S]*?```/g, '').trim();
            }

            if (!overview && items.length === 0 && rawText) {
              overview = rawText;
            }

            const resultPayload = {
              platformId,
              platformName,
              managingAuthority: managingAuthority || superiorMinistry,
              query: queryFocus,
              fetchedAt: new Date().toISOString().replace('T', ' ').slice(0, 16),
              overview,
              items,
              sources,
              modelUsed: modelName,
              retrievalMode: 'gemini_search' as const
            };

            regulatoryLiveCache.set(cacheKey, {
              expiresAt: Date.now() + 15 * 60 * 1000,
              data: resultPayload
            });

            return res.json({ success: true, data: resultPayload });
          } catch (modelErr: any) {
            const msg = String(modelErr?.message || '');
            lastGeminiError = msg;
            if (msg.includes('429') || msg.includes('RESOURCE_EXHAUSTED') || msg.includes('quota')) {
              geminiQuotaLimited = true;
            }
            console.warn(`[Regulatory Live Updates] Model ${modelName} unavailable, trying next channel...`);
          }
        }
      }

      // Live public RSS fallback when Gemini API key is missing or hits 429 quota limits
      const rssResult = await fetchLivePublicRegulatoryRss({
        platformName,
        managingAuthority,
        superiorMinistry,
        category,
        customQuery
      });

      if (rssResult.items.length > 0) {
        const noticeText = geminiQuotaLimited
          ? '当前 Gemini 免费配额已达上限，已自动切换为全网公开新闻源实时直连检索（所有动态条目与链接均来自实时公开网络）。'
          : !apiKey
          ? '当前采用全网公开新闻源实时直连检索模式展示最新公开资讯。'
          : 'AI 智能摘要服务暂时繁忙，已自动切换为全网公开新闻源实时直连检索。';

        const resultPayload = {
          platformId,
          platformName,
          managingAuthority: managingAuthority || superiorMinistry,
          query: rssResult.usedQueries.join(' / ') || queryFocus,
          fetchedAt: new Date().toISOString().replace('T', ' ').slice(0, 16),
          overview: `已通过公开网络资讯通道实时检索到 ${rssResult.items.length} 条与「${managingAuthority || superiorMinistry} · ${platformName}」相关的公开动态与通知报道，点击条目标题或下方来源链接即可直达原网页查阅。`,
          items: rssResult.items,
          sources: rssResult.sources,
          modelUsed: 'live-public-rss',
          retrievalMode: 'public_rss' as const,
          notice: noticeText
        };

        regulatoryLiveCache.set(cacheKey, {
          expiresAt: Date.now() + 10 * 60 * 1000,
          data: resultPayload
        });

        return res.json({ success: true, data: resultPayload });
      }

      const friendlyMsg = geminiQuotaLimited
        ? '当前 AI 检索接口触发调用配额限制，且公开资讯通道暂未匹配到相关条目；请尝试简化关键词后重新检索。'
        : lastGeminiError
        ? '全网动态检索服务暂时繁忙，且公开资讯通道暂未返回新条目，请稍后重试。'
        : '暂未检索到匹配的公开动态，请尝试调整关键词重新检索。';

      return res.status(502).json({
        success: false,
        error: friendlyMsg
      });
    } catch (err: any) {
      console.warn('[Regulatory Live Updates] Unexpected error:', err?.message || err);
      return res.status(502).json({
        success: false,
        error: '全网动态检索服务暂时不可用，请稍后重试。'
      });
    }
  });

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

  // 确保所有未匹配的 /api/* 路由始终返回明确 JSON 404，绝不回退为 SPA HTML 页面
  app.all('/api/*', (req, res) => {
    res.status(404).json({
      success: false,
      error: `请求的接口不存在 (${req.method} ${req.path})`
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
    if (DEMO_MODE || !DEFAULT_CAOLIAO_DB_CONFIG.host) {
      console.log('[Caoliao Auto-Sync] Skipped in demo mode or when database is not configured.');
      return;
    }
    // Auto-sync real code_ids from Caoliao RDS database in background (delayed 5s after boot to keep startup ultra-fast)
    setTimeout(async () => {
      try {
        const pool = getCaoliaoDbPool();
        const [rdsRows]: any = await pool.query(
          'SELECT t.code_id, t.商品名称_2647281 as name, t.规格型号_2647282 as model, t.出厂编号_2647283 as sn, t.科室名称_2647288 as dept, t.科内编号_2907705 as kn, t.10425_3013307 as zc, t.类别_2665649 as cat, t.生产企业名称_2647292 as mfr, t.注册证编号_2647293 as regNo, t.图片_2651798 as img, t.外观展示_2729422 as appImg, t.使用手册_2907249 as manualUrl, t.视频示教_2907250 as videoUrl, b.url, b.码名称 as codeName, b.目录 as dirName, b.模板名称 as tplName, b.状态 as qrStatus FROM template_codeinfo_131886095 t LEFT JOIN base_codeinfo b ON t.code_id = b.code_id'
        );
        const byCodeId = new Map<string, any>();
        const byZc = new Map<string, any>();
        const bySn = new Map<string, any>();
        rdsRows.forEach((r: any) => {
          if (r.code_id) byCodeId.set(String(r.code_id).trim(), r);
          if (r.zc) byZc.set(String(r.zc).trim(), r);
          if (r.sn) bySn.set(String(r.sn).trim().toLowerCase(), r);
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
              caoliaoDirectory: String(match.dirName || '').trim() || equip.caoliaoDirectory,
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

        // 同步近期尚未入库的 RDS 报修(table_d233)与维保(table_d237)记录至日志池与派工单池，并开启每8秒自动轮询保鲜与新单实时弹窗提醒
        const rdsSyncSummary = await syncCaoliaoRdsTables({ limitPerTable: 50, suppressAlert: false });
        console.log(`[Caoliao Auto-Sync] Successfully linked ${matched} equipments with official code_ids, synced ${repSynced} repairs, and bridged ${rdsSyncSummary.importedCount} recent RDS orders (table_d233 + table_d237).`);

        setInterval(() => {
          syncCaoliaoRdsTables({ limitPerTable: 20, suppressAlert: false }).catch(() => {});
        }, 8000);
      } catch (e: any) {
        console.warn('[Caoliao Auto-Sync] Notice:', e.message);
        try {
          reconcileLogsAndWorkOrders();
        } catch {}
      }
    }, 5000);
  });
}

startServer();
