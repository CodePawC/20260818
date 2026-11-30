import { MedicalEquipment } from '../types';
import { EngineeringWorkOrder } from '../types/dispatchTypes';
import {
  AdverseEventRecord,
  AdverseEventSeverity,
  CausalityConclusion,
} from '../types/adverseEventTypes';
import { getEquipmentValidityInfo } from './validityUtils';

export const ADVERSE_EVENTS_UPDATED_EVENT = 'medtech_adverse_events_updated_v1';

export interface SuspectedAdverseEventSignal {
  id: string;
  sourceType: 'work_order' | 'equipment_fault' | 'repeat_risk';
  workOrderId?: string;
  equipmentId?: string;
  equipmentAssetNo?: string;
  equipmentName: string;
  equipmentModel: string;
  equipmentSn: string;
  udiCode?: string;
  manufacturer: string;
  registrationNo: string;
  department: string;
  deviceRiskClass: 'I' | 'II' | 'III';
  isKeyDept: boolean;
  confidencePct: number;
  severity: AdverseEventSeverity;
  severityLabel: string;
  statutoryWindowLabel: string;
  statutoryDays: number;
  triggerSignals: string[];
  faultSummary: string;
  detectedAt: string;
  causalityPreConclusion: CausalityConclusion;
  alreadyReportedId?: string;
}

export interface AiMdrDraftPayload {
  title: string;
  severity: AdverseEventSeverity;
  harmDescription: string;
  faultPhenomenon: string;
  immediateAction: string;
  causalityConclusion: CausalityConclusion;
  capaTitle: string;
  capaDescription: string;
}

const CLASS_III_LIFE_SUPPORT_REGEX =
  /呼吸机|麻醉机|除颤|监护仪|血透|血液透析|高频电刀|输液泵|注射泵|ECMO|心肺复苏|高压氧|起搏|超声刀|腔镜|直线加速器|CT|MRI|DSA/i;

const KEY_MDR_DEPT_REGEX = /重症|ICU|手术|麻醉|急诊|急救|血透|透析|新生儿|产科|心内|介入/i;

const SAFETY_KEYWORD_RULES: Array<{ regex: RegExp; label: string; weight: number; harmHint?: boolean }> = [
  { regex: /灼伤|烫伤|电击|漏电|起火|冒烟|触电/, label: '电气/热损伤风险', weight: 28, harmHint: true },
  { regex: /气道高压|窒息|断氧|供氧|缺氧|停机|死机|黑屏|突然关机/, label: '生命支持中断风险', weight: 26 },
  { regex: /除颤|放电|充电延时|电池|蓄电|断电/, label: '急救供电/放电异常', weight: 22 },
  { regex: /流速|剂量|跳档|过量|误给药|压力异常|电导率/, label: '参数/剂量偏离风险', weight: 22 },
  { regex: /报警|卡阻|漏气|自检失败|误报|探头|传感器漂移/, label: '传感/报警链异常', weight: 16 },
];

function inferRiskClass(name: string, category?: string): 'I' | 'II' | 'III' {
  const combined = `${name} ${category || ''}`;
  if (CLASS_III_LIFE_SUPPORT_REGEX.test(combined)) return 'III';
  if (/超声|内镜|监护|心电|生化|检验|消毒|灭菌|射线|DR/i.test(combined)) return 'II';
  return 'I';
}

function formatDateTime(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  const hh = String(date.getHours()).padStart(2, '0');
  const mm = String(date.getMinutes()).padStart(2, '0');
  return `${y}-${m}-${d} ${hh}:${mm}`;
}

function addDaysFormatted(base: Date, days: number): string {
  const target = new Date(base.getTime() + days * 24 * 60 * 60 * 1000);
  const y = target.getFullYear();
  const m = String(target.getMonth() + 1).padStart(2, '0');
  const d = String(target.getDate()).padStart(2, '0');
  return `${y}-${m}-${d} 23:59`;
}

function classifySeverity(
  confidencePct: number,
  hasDirectHarmHint: boolean,
  isP1: boolean,
  riskClass: 'I' | 'II' | 'III'
): {
  severity: AdverseEventSeverity;
  severityLabel: string;
  statutoryWindowLabel: string;
  statutoryDays: number;
} {
  if (hasDirectHarmHint && riskClass === 'III') {
    return {
      severity: 'serious_injury',
      severityLabel: '疑似严重伤害',
      statutoryWindowLabel: '7日内法定直报',
      statutoryDays: 7,
    };
  }
  if (confidencePct >= 74 || isP1 || riskClass === 'III') {
    return {
      severity: 'potential_serious_harm',
      severityLabel: '潜在严重伤害 (Near-Miss)',
      statutoryWindowLabel: '7日内警戒直报',
      statutoryDays: 7,
    };
  }
  return {
    severity: 'other',
    severityLabel: '一般不良事件监测',
    statutoryWindowLabel: '20日内常规直报',
    statutoryDays: 20,
  };
}

function isEquipmentExcludedFromMdrSensing(eq?: MedicalEquipment): boolean {
  if (!eq) return false;
  if (eq.status === '停用/报废') return true;
  if (eq.assetCategoryType === 'non_medical_special') return true;
  if (eq.overdueFiling) return true;
  return getEquipmentValidityInfo(eq).isExpired;
}

/**
 * AI Medical Device Adverse Event (MDR) Real-Time Sensor
 * Scans active work orders & high-risk faulty equipment (strictly limited to
 * non-overaged / within-validity medical devices) against NMPA risk rules
 * to surface unreported suspected adverse events on the wallboard.
 */
export function senseSuspectedAdverseEvents(
  equipmentList: MedicalEquipment[],
  workOrders: EngineeringWorkOrder[],
  existingEvents: AdverseEventRecord[]
): SuspectedAdverseEventSignal[] {
  const eqById = new Map<string, MedicalEquipment>();
  for (const eq of equipmentList) {
    eqById.set(eq.id, eq);
  }

  const reportedWorkOrderMap = new Map<string, string>();
  const reportedEquipMap = new Map<string, string>();
  for (const ev of existingEvents) {
    if (ev.associatedWorkOrderId) {
      reportedWorkOrderMap.set(ev.associatedWorkOrderId, ev.id);
    }
    if (ev.equipmentId && ev.status !== 'closed') {
      reportedEquipMap.set(ev.equipmentId, ev.id);
    }
  }

  const signals: SuspectedAdverseEventSignal[] = [];
  const coveredEquipIds = new Set<string>();

  // 1. Scan active/recent non-cancelled work orders (non-overaged medical devices only)
  const candidateOrders = workOrders.filter((wo) => wo.status !== 'cancelled').slice(0, 40);
  for (const wo of candidateOrders) {
    const eq = wo.equipmentId ? eqById.get(wo.equipmentId) : undefined;
    if (isEquipmentExcludedFromMdrSensing(eq)) continue;
    const eqName = wo.equipmentName || eq?.name || '临床医疗设备';
    const dept = wo.department || eq?.department || '临床科室';
    const riskClass = inferRiskClass(eqName, eq?.category);
    const isKeyDept = KEY_MDR_DEPT_REGEX.test(dept);
    const faultText = `${wo.faultDescription || ''} ${eq?.lastFaultReason || ''}`.trim();

    let score = 38;
    const triggers: string[] = [];
    let hasDirectHarmHint = false;

    if (riskClass === 'III') {
      score += 24;
      triggers.push('III类高风险器械');
    } else if (riskClass === 'II') {
      score += 12;
      triggers.push('II类临床器械');
    }

    const isP1 = wo.priority === 'P1_CRITICAL';
    if (isP1) {
      score += 22;
      triggers.push('P1急救停机工单');
    } else if (wo.priority === 'P2_URGENT') {
      score += 13;
      triggers.push('P2紧急报修');
    }

    if (isKeyDept) {
      score += 7;
      triggers.push('不良事件重点监测科');
    }

    for (const rule of SAFETY_KEYWORD_RULES) {
      if (rule.regex.test(faultText)) {
        score += rule.weight;
        triggers.push(rule.label);
        if (rule.harmHint) hasDirectHarmHint = true;
        break;
      }
    }

    const repeatCount = eq?.repairCount || eq?.repairRecords?.length || 0;
    if (repeatCount >= 3) {
      score += 9;
      triggers.push(`累计频发故障${repeatCount}次`);
    }

    // Only surface clinically meaningful MDR candidates
    if (score < 64) continue;

    const confidencePct = Math.min(97, Math.max(64, Math.round(score)));
    const sev = classifySeverity(confidencePct, hasDirectHarmHint, isP1, riskClass);
    const alreadyReportedId =
      reportedWorkOrderMap.get(wo.id) || (wo.equipmentId ? reportedEquipMap.get(wo.equipmentId) : undefined);

    if (wo.equipmentId) coveredEquipIds.add(wo.equipmentId);

    signals.push({
      id: `SIG-WO-${wo.id}`,
      sourceType: 'work_order',
      workOrderId: wo.id,
      equipmentId: eq?.id || wo.equipmentId,
      equipmentAssetNo: eq?.assetNo || eq?.internalNo || wo.equipmentId,
      equipmentName: eqName,
      equipmentModel: wo.equipmentModel || eq?.model || '临床标准型',
      equipmentSn: eq?.sn || `SN-${(eq?.id || wo.id).slice(-6)}`,
      udiCode: eq?.codeId,
      manufacturer: eq?.manufacturer || '原厂医疗器械制造商',
      registrationNo: eq?.registrationNo || '国械注准待核验',
      department: dept,
      deviceRiskClass: riskClass,
      isKeyDept,
      confidencePct,
      severity: sev.severity,
      severityLabel: sev.severityLabel,
      statutoryWindowLabel: sev.statutoryWindowLabel,
      statutoryDays: sev.statutoryDays,
      triggerSignals: triggers.slice(0, 3),
      faultSummary:
        wo.faultDescription ||
        eq?.lastFaultReason ||
        `${dept}${eqName}运行异常触发告警，建议开展不良事件因果排查`,
      detectedAt: wo.reportTime || formatDateTime(new Date()),
      causalityPreConclusion: confidencePct >= 82 ? 'probable' : 'possible',
      alreadyReportedId,
    });
  }

  // 2. Scan faulty or high-frequency repeat-failure Class III/II non-overaged devices not yet covered by work orders
  for (const eq of equipmentList) {
    if (coveredEquipIds.has(eq.id) || isEquipmentExcludedFromMdrSensing(eq)) continue;
    const isFaulty = eq.status === '故障待修';
    const repeatCount = eq.repairCount || eq.repairRecords?.length || 0;
    const riskClass = inferRiskClass(eq.name, eq.category);
    if (!isFaulty && !(riskClass === 'III' && repeatCount >= 2)) continue;

    const isKeyDept = KEY_MDR_DEPT_REGEX.test(eq.department || '');
    const latestRecDesc = eq.repairRecords?.[0]?.faultDescription || '';
    const faultText = `${eq.lastFaultReason || ''} ${latestRecDesc}`.trim();

    let score = isFaulty ? 52 : 42;
    const triggers: string[] = [];
    let hasDirectHarmHint = false;

    if (riskClass === 'III') {
      score += 22;
      triggers.push('III类生命支持');
    } else if (riskClass === 'II') {
      score += 12;
      triggers.push('II类临床器械');
    }

    if (isFaulty) triggers.push('设备当前故障待修');
    if (repeatCount >= 2) {
      score += Math.min(14, repeatCount * 4);
      triggers.push(`历史复发${repeatCount}次`);
    }
    if (isKeyDept) {
      score += 7;
      triggers.push('重点监测科室');
    }

    for (const rule of SAFETY_KEYWORD_RULES) {
      if (rule.regex.test(faultText)) {
        score += rule.weight;
        triggers.push(rule.label);
        if (rule.harmHint) hasDirectHarmHint = true;
        break;
      }
    }

    if (score < 64) continue;

    const confidencePct = Math.min(95, Math.max(64, Math.round(score)));
    const sev = classifySeverity(confidencePct, hasDirectHarmHint, false, riskClass);

    signals.push({
      id: `SIG-EQ-${eq.id}`,
      sourceType: isFaulty ? 'equipment_fault' : 'repeat_risk',
      equipmentId: eq.id,
      equipmentAssetNo: eq.assetNo || eq.internalNo || eq.id,
      equipmentName: eq.name,
      equipmentModel: eq.model || '临床标准型',
      equipmentSn: eq.sn || `SN-${eq.id.slice(-6)}`,
      udiCode: eq.codeId,
      manufacturer: eq.manufacturer || '原厂医疗器械制造商',
      registrationNo: eq.registrationNo || '国械注准待核验',
      department: eq.department || '临床科室',
      deviceRiskClass: riskClass,
      isKeyDept,
      confidencePct,
      severity: sev.severity,
      severityLabel: sev.severityLabel,
      statutoryWindowLabel: sev.statutoryWindowLabel,
      statutoryDays: sev.statutoryDays,
      triggerSignals: triggers.slice(0, 3),
      faultSummary:
        faultText ||
        `${eq.department}${eq.name}${isFaulty ? '当前故障停机' : `累计出现 ${repeatCount} 次同类故障`}，触发不良事件主动嗅探阈值`,
      detectedAt: formatDateTime(new Date()),
      causalityPreConclusion: confidencePct >= 82 ? 'probable' : 'possible',
      alreadyReportedId: reportedEquipMap.get(eq.id),
    });
  }

  // Sort: unreported signals first, then highest AI confidence descending
  return signals
    .sort((a, b) => {
      const repA = a.alreadyReportedId ? 1 : 0;
      const repB = b.alreadyReportedId ? 1 : 0;
      if (repA !== repB) return repA - repB;
      return b.confidencePct - a.confidencePct;
    })
    .slice(0, 8);
}

/**
 * Deterministic structured NMPA initial template derived from signal metadata
 * (Used as editable baseline before or alongside Gemini AI enrichment)
 */
export function buildDefaultDraftFromSignal(signal: SuspectedAdverseEventSignal): AiMdrDraftPayload {
  const isLife = signal.deviceRiskClass === 'III';
  return {
    title: `${signal.department}${signal.equipmentName}运行异常潜在安全事件`,
    severity: signal.severity,
    harmDescription: isLife
      ? `${signal.department}在临床诊疗或待机巡检期间监测到${signal.equipmentName}（${signal.equipmentModel}）发生异常（${signal.faultSummary}）。所幸及时发现并采取防范措施，未造成患者实质性机体伤害，判定为潜在严重伤害险失事件（Near-Miss）。`
      : `${signal.department}使用${signal.equipmentName}（${signal.equipmentModel}）期间出现运行故障（${signal.faultSummary}），存在延误诊疗或影响监测准确性的风险，未导致明显临床伤害。`,
    faultPhenomenon: signal.faultSummary,
    immediateAction:
      '立即暂停故障器械临床使用并贴示隔离标识，联动应急调配池启用备用机保障临床连续性，保留现场运行日志与相关耗材样品待医工技术核查。',
    causalityConclusion: signal.causalityPreConclusion,
    capaTitle: `开展${signal.department}同型号${signal.equipmentName}预防性安全排查与参数校准`,
    capaDescription: `针对${signal.equipmentModel}同批次在用设备实施电气安全、报警阈值与关键易损件专项复核，并同步复盘科室日常自检规范。`,
  };
}

/**
 * Assemble a complete statutory AdverseEventRecord ready for persistence to
 * both localStorage and POST /api/adverse-events.
 */
export function createAdverseEventRecordFromDraft(
  signal: SuspectedAdverseEventSignal,
  draft: AiMdrDraftPayload,
  operatorName: string = 'AI 态势感知中枢',
  generatedByModel?: string
): AdverseEventRecord {
  const now = new Date();
  const dateCompact = `${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, '0')}${String(
    now.getDate()
  ).padStart(2, '0')}`;
  const seq = String(Math.floor(100 + Math.random() * 899));
  const nowStr = formatDateTime(now);
  const statutoryDays =
    draft.severity === 'death' ? 1 : draft.severity === 'other' ? 20 : 7;

  return {
    id: `MDR-${dateCompact}-${seq}`,
    title: draft.title.trim() || `${signal.department}${signal.equipmentName}不良事件初报`,
    status: 'pending_review',
    severity: draft.severity,
    occurredAt: signal.detectedAt || nowStr,
    discoveredAt: nowStr,
    reportedAt: nowStr,
    statutoryDeadline: addDaysFormatted(now, statutoryDays),
    isOverdueRisk: false,

    department: signal.department,
    reporterName: operatorName,
    reporterPhone: '值班内线',
    reporterProfession: 'clinical_engineer',
    isAdverseKeyDepartment: signal.isKeyDept,

    equipmentId: signal.equipmentId,
    equipmentAssetNo: signal.equipmentAssetNo,
    equipmentName: signal.equipmentName,
    equipmentModel: signal.equipmentModel,
    equipmentSn: signal.equipmentSn,
    udiCode: signal.udiCode,
    manufacturer: signal.manufacturer,
    registrationNo: signal.registrationNo,
    deviceRiskClass: signal.deviceRiskClass,
    deviceUsageState: 'in_use',

    patientNameMasked: '待临床补录 (AI 主动嗅探初报)',
    patientMedicalRecordNo: `AI-MDR-${dateCompact}-${seq}`,
    patientGender: '其他',
    patientAge: 0,
    primaryDiagnosis: '由实时运维态势感知主动识别，待临床科室补录患者诊疗信息',
    deviceUsagePurpose: `${signal.department}临床诊疗与生命体征保障`,
    harmDescription: draft.harmDescription.trim(),
    clinicalOutcome: 'no_harm',
    remedialMedicalAction: '临床已同步启用备用设备过渡，患者生命体征平稳。',

    faultPhenomenon: draft.faultPhenomenon.trim(),
    immediateAction: draft.immediateAction.trim(),
    deviceCurrentStatus: 'quarantined',
    samplePreserved: true,
    associatedWorkOrderId: signal.workOrderId,

    causalityCriterion1_timeSequence: true,
    causalityCriterion2_knownRisk: true,
    causalityCriterion3_dechallenge: true,
    causalityCriterion4_rechallenge: null,
    causalityCriterion5_alternativeCause: 'excluded',
    causalityConclusion: draft.causalityConclusion,
    evaluatorName: `${operatorName} (初评待复核)`,
    evaluatedAt: nowStr,

    capaList: [
      {
        id: `CAPA-AI-${Date.now().toString().slice(-4)}`,
        type: 'maintenance_strengthening',
        title: draft.capaTitle.trim(),
        description: draft.capaDescription.trim(),
        targetDepartment: `${signal.department} / 医学装备保障科`,
        responsiblePerson: '值班医工工程师',
        deadline: addDaysFormatted(now, 7).slice(0, 10),
        status: 'pending',
      },
    ],

    timeline: [
      {
        id: `LOG-AI-${Date.now()}`,
        timestamp: nowStr,
        operator: generatedByModel ? `AI 态势感知中枢 (${generatedByModel})` : 'AI 态势感知中枢',
        action: 'AI 主动嗅探并生成不良事件直报初稿',
        details: `置信度 ${signal.confidencePct}% · 触发特征：${signal.triggerSignals.join(' / ')}。已同步写入不良事件直报中心待医工处审核。`,
      },
    ],
    remarks: `由实时指挥大屏 AI 态势感知中枢自动嗅探生成（信号源：${signal.id}）`,
  };
}
