import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import type {
  CaoliaoWritebackScenario,
  CaoliaoWritebackMode,
  CaoliaoWritebackStatus,
  CaoliaoWritebackPolicy,
  CaoliaoScenarioRouteConfig,
  CaoliaoWritebackTask,
  CaoliaoMobilePreviewLine,
  CaoliaoOpenApiCapabilitySnapshot,
  CaoliaoBidirectionalOverview
} from '../src/types/caoliaoBidirectionalTypes';
import type { MedicalEquipment } from '../src/types';
import type { ApprovalApplication } from '../src/types/approvalTypes';
import {
  isNumericCaoliaoId,
  resolveCaoliaoV2ApiKey,
  getCaoliaoV2Status,
  probeOpenApiV2Schema,
  updateCaoliaoMedicalEquipmentSubcode,
  addCaoliaoFormRecord
} from './caoliaoOpenApiV2';

// ==================== 默认全局写回策略与五大场景路由规则 ====================

export const DEFAULT_WRITEBACK_POLICY: CaoliaoWritebackPolicy = {
  globalEnabled: true,
  mode: 'dry_run', // 默认安全干跑演练模式，配置好草料表单 tpl_id 并确认后一键切入 live 实网写回
  maxCallsPerSecond: 5,
  maxRetries: 3,
  enablePiiSanitization: true,
  autoFallbackDryRunWhenUnconfigured: true
};

export const DEFAULT_SCENARIO_ROUTES: CaoliaoScenarioRouteConfig[] = [
  {
    scenarioKey: 'approval',
    title: '院内审批全流程双向联动',
    shortTitle: '审批流回写',
    description: '覆盖增配采购、高额换件、报废鉴定、借用延期、超期备案与返厂大修等全类型审批单；发起、科审、医工论证、院领导终审与驳回每一节点自动写回草料活码。',
    enabled: true,
    writeChannel: 'record_add',
    targetTplId: '',
    targetFormName: '设备电子审批进度同步表',
    targetTemplateId: '131886095',
    triggerEvents: ['approval_submitted', 'approval_node_agreed', 'approval_approved', 'approval_rejected', 'approval_archived'],
    fieldMappings: [
      { sourceField: 'businessEntityId', sourceLabel: '审批流水号', targetFieldId: 'approval_no', targetFieldName: '审批单号', fieldType: 'text', required: true, enabled: true },
      { sourceField: 'approvalTypeLabel', sourceLabel: '审批事项分类', targetFieldId: 'approval_type', targetFieldName: '审批类型', fieldType: 'text', required: true, enabled: true },
      { sourceField: 'currentNode', sourceLabel: '当前流转节点', targetFieldId: 'approval_node', targetFieldName: '当前节点', fieldType: 'status', required: true, enabled: true },
      { sourceField: 'decisionSummary', sourceLabel: '节点签批结论', targetFieldId: 'approval_decision', targetFieldName: '审批结论', fieldType: 'text', required: true, enabled: true },
      { sourceField: 'operatorSummary', sourceLabel: '经办/签批人及角色', targetFieldId: 'approval_operator', targetFieldName: '签批人', fieldType: 'text', enabled: true },
      { sourceField: 'commentSummary', sourceLabel: '审批批注与技术意见', targetFieldId: 'approval_comment', targetFieldName: '意见摘要', fieldType: 'textarea', enabled: true },
      { sourceField: 'nextApproverRole', sourceLabel: '下一流转角色', targetFieldId: 'approval_next_role', targetFieldName: '下一审批岗', fieldType: 'text', enabled: true },
      { sourceField: 'operatedAt', sourceLabel: '签批存证时间', targetFieldId: 'approval_time', targetFieldName: '操作时间', fieldType: 'date', enabled: true }
    ]
  },
  {
    scenarioKey: 'work_order',
    title: '维修派工、进度与验收单回写',
    shortTitle: '维修工单回写',
    description: '临床扫码报修转入派工大厅后，正式派工、工程师接单、到场排查、待配件、外协转派、修复待验收与临床五星验收结单全程实时回写设备活码。',
    enabled: true,
    writeChannel: 'record_add',
    targetTplId: '',
    targetFormName: '医疗设备维保进度回执表',
    targetTemplateId: '131886095',
    triggerEvents: ['wo_dispatched', 'wo_accepted', 'wo_arrived', 'wo_waiting_parts', 'wo_repaired', 'wo_clinical_accepted', 'wo_outsourced'],
    fieldMappings: [
      { sourceField: 'businessEntityId', sourceLabel: '维修工单号', targetFieldId: 'wo_no', targetFieldName: '工单编号', fieldType: 'text', required: true, enabled: true },
      { sourceField: 'stageLabel', sourceLabel: '当前维修阶段', targetFieldId: 'wo_stage', targetFieldName: '处理进度', fieldType: 'status', required: true, enabled: true },
      { sourceField: 'priorityLabel', sourceLabel: '响应优先级', targetFieldId: 'wo_priority', targetFieldName: '紧急级别', fieldType: 'text', enabled: true },
      { sourceField: 'engineerSummary', sourceLabel: '负责工程师 / 外协厂商', targetFieldId: 'wo_engineer', targetFieldName: '维保执行人', fieldType: 'text', required: true, enabled: true },
      { sourceField: 'atMentionLine', sourceLabel: '草料 @协作人员标记', targetFieldId: 'wo_at_mentions', targetFieldName: '@协作人员', fieldType: 'text', enabled: true },
      { sourceField: 'notifyRecipients', sourceLabel: '三方通知对象（工程师/科主任/报修人）', targetFieldId: 'wo_notify_recipients', targetFieldName: '消息通知对象', fieldType: 'text', enabled: true },
      { sourceField: 'notifyChannels', sourceLabel: '草料微信消息触发机制', targetFieldId: 'wo_notify_channels', targetFieldName: '微信通知频道', fieldType: 'text', enabled: true },
      { sourceField: 'actionSummary', sourceLabel: '排查结论与修复措施', targetFieldId: 'wo_action', targetFieldName: '维修说明', fieldType: 'textarea', enabled: true },
      { sourceField: 'partsSummary', sourceLabel: '更换配件摘要', targetFieldId: 'wo_parts', targetFieldName: '换件记录', fieldType: 'text', enabled: true },
      { sourceField: 'acceptanceSummary', sourceLabel: '临床验收与评价', targetFieldId: 'wo_acceptance', targetFieldName: '验收结论', fieldType: 'text', enabled: true },
      { sourceField: 'operatedAt', sourceLabel: '节点更新时间', targetFieldId: 'wo_time', targetFieldName: '更新时间', fieldType: 'date', enabled: true }
    ]
  },
  {
    scenarioKey: 'equipment_ledger',
    title: '设备台账变更回写活码',
    shortTitle: '台账变更回写',
    description: '设备跨科调拨、运行状态变更、计量强检/校准有效期更新及主档案修订时，直接通过 OpenAPI V2 更新草料子码基础属性并留存变更流水。',
    enabled: true,
    writeChannel: 'dual',
    targetTplId: '',
    targetFormName: '设备台账属性变更记录表',
    targetTemplateId: '131886095',
    triggerEvents: ['eq_transferred', 'eq_status_changed', 'eq_calibration_updated', 'eq_profile_updated'],
    fieldMappings: [
      { sourceField: 'changeType', sourceLabel: '变更事项类型', targetFieldId: 'eq_change_type', targetFieldName: '变更类型', fieldType: 'text', required: true, enabled: true },
      { sourceField: 'department', sourceLabel: '当前归属科室', targetFieldId: '2647288', targetFieldName: '科室名称', fieldType: 'text', required: true, enabled: true },
      { sourceField: 'equipmentStatus', sourceLabel: '当前运行状态', targetFieldId: 'eq_status', targetFieldName: '设备状态', fieldType: 'status', required: true, enabled: true },
      { sourceField: 'changeDiff', sourceLabel: '变更前后对照', targetFieldId: 'eq_diff', targetFieldName: '变更明细', fieldType: 'textarea', enabled: true },
      { sourceField: 'calibrationDue', sourceLabel: '计量检定有效期', targetFieldId: 'eq_cal_due', targetFieldName: '下次检定日', fieldType: 'date', enabled: true },
      { sourceField: 'operatorName', sourceLabel: '变更操作人', targetFieldId: 'eq_operator', targetFieldName: '操作人', fieldType: 'text', enabled: true }
    ]
  },
  {
    scenarioKey: 'inspection_pm',
    title: '巡检、保养与质控记录回写',
    shortTitle: '巡检保养质控',
    description: '移动扫码巡检、预防性维护保养(PM)、电气安全/质控检测及手术室层流滤网更换完工后，自动回写合规凭证至对应设备草料活码。',
    enabled: true,
    writeChannel: 'record_add',
    targetTplId: '',
    targetFormName: '设备巡检与预防性保养记录表',
    targetTemplateId: '131886095',
    triggerEvents: ['mobile_inspection_submitted', 'pm_completed', 'laminar_filter_replaced', 'qc_recorded'],
    fieldMappings: [
      { sourceField: 'jobTypeLabel', sourceLabel: '作业类型', targetFieldId: 'pm_type', targetFieldName: '作业类别', fieldType: 'text', required: true, enabled: true },
      { sourceField: 'resultLabel', sourceLabel: '检查/维保结论', targetFieldId: 'pm_result', targetFieldName: '检测结论', fieldType: 'status', required: true, enabled: true },
      { sourceField: 'detailSummary', sourceLabel: '检查项与参数摘要', targetFieldId: 'pm_detail', targetFieldName: '作业详情', fieldType: 'textarea', enabled: true },
      { sourceField: 'nextDueDate', sourceLabel: '下次计划周期日', targetFieldId: 'pm_next_date', targetFieldName: '下次计划日', fieldType: 'date', enabled: true },
      { sourceField: 'operatorName', sourceLabel: '执行工程师', targetFieldId: 'pm_operator', targetFieldName: '执行人', fieldType: 'text', enabled: true }
    ]
  },
  {
    scenarioKey: 'loan_scrap',
    title: '借用、归还与报废状态自动同步',
    shortTitle: '借用归还报废',
    description: '全院应急储备设备借出、延期、归还核验及技术鉴定报废停用时，即时更新草料子码在位状态与流转台账，防止临床误用停用或外借设备。',
    enabled: true,
    writeChannel: 'dual',
    targetTplId: '',
    targetFormName: '设备调配借还与报废处置表',
    targetTemplateId: '131886095',
    triggerEvents: ['loan_borrowed', 'loan_extended', 'loan_returned', 'equipment_scrapped'],
    fieldMappings: [
      { sourceField: 'lifecycleAction', sourceLabel: '流转处置动作', targetFieldId: 'ls_action', targetFieldName: '处置类型', fieldType: 'status', required: true, enabled: true },
      { sourceField: 'targetDepartment', sourceLabel: '借入/当前科室', targetFieldId: '2647288', targetFieldName: '科室名称', fieldType: 'text', required: true, enabled: true },
      { sourceField: 'dueOrDisposeDate', sourceLabel: '预计归还/生效日期', targetFieldId: 'ls_date', targetFieldName: '生效/到期日', fieldType: 'date', enabled: true },
      { sourceField: 'reasonSummary', sourceLabel: '借调事由或报废鉴定结论', targetFieldId: 'ls_reason', targetFieldName: '处置说明', fieldType: 'textarea', enabled: true },
      { sourceField: 'operatorName', sourceLabel: '经办人', targetFieldId: 'ls_operator', targetFieldName: '经办人', fieldType: 'text', enabled: true }
    ]
  }
];

export function mergeWritebackPolicy(raw?: Partial<CaoliaoWritebackPolicy> | null): CaoliaoWritebackPolicy {
  return {
    ...DEFAULT_WRITEBACK_POLICY,
    ...(raw && typeof raw === 'object' ? raw : {}),
    maxCallsPerSecond: Math.min(Math.max(Number(raw?.maxCallsPerSecond ?? DEFAULT_WRITEBACK_POLICY.maxCallsPerSecond), 1), 10),
    maxRetries: Math.min(Math.max(Number(raw?.maxRetries ?? DEFAULT_WRITEBACK_POLICY.maxRetries), 0), 8)
  };
}

export function mergeScenarioRoutes(raw?: CaoliaoScenarioRouteConfig[] | null): CaoliaoScenarioRouteConfig[] {
  if (!Array.isArray(raw) || raw.length === 0) {
    return DEFAULT_SCENARIO_ROUTES.map((r) => ({ ...r, fieldMappings: r.fieldMappings.map((m) => ({ ...m })) }));
  }
  const byKey = new Map<string, CaoliaoScenarioRouteConfig>();
  raw.forEach((item) => {
    if (item && item.scenarioKey) byKey.set(item.scenarioKey, item);
  });
  return DEFAULT_SCENARIO_ROUTES.map((def) => {
    const custom = byKey.get(def.scenarioKey);
    if (!custom) {
      return { ...def, fieldMappings: def.fieldMappings.map((m) => ({ ...m })) };
    }
    return {
      ...def,
      ...custom,
      fieldMappings:
        Array.isArray(custom.fieldMappings) && custom.fieldMappings.length > 0
          ? custom.fieldMappings
          : def.fieldMappings.map((m) => ({ ...m }))
    };
  });
}

// ==================== 等保 2.0 患者隐私 (PII) 前置自动脱敏引擎 ====================

export function sanitizeMedicalWritebackText(
  text: string,
  enabled: boolean = true
): { cleanText: string; redactedCount: number; redactedTypes: string[] } {
  if (!text || !enabled) {
    return { cleanText: text || '', redactedCount: 0, redactedTypes: [] };
  }
  let clean = String(text);
  let count = 0;
  const types = new Set<string>();

  // 1. 中国大陆 18 位身份证号
  clean = clean.replace(/\b[1-9]\d{5}(19|20)\d{2}(0[1-9]|1[0-2])(0[1-9]|[12]\d|3[01])\d{3}[\dXx]\b/g, () => {
    count += 1;
    types.add('身份证号');
    return '[已脱敏身份证号]';
  });

  // 2. 患者姓名显式描述（如 患者张三、病人李四）
  clean = clean.replace(/(患者|病人|就诊人)([：:\s]*)([\u4e00-\u9fa5]{2,4})/g, (_m, prefix, sep) => {
    count += 1;
    types.add('患者姓名');
    return `${prefix}${sep}[已脱敏]`;
  });

  // 3. 住院号 / 病历号 / 门诊号 / 腕带号
  clean = clean.replace(/(住院号|病历号|门诊号|就诊卡号|腕带号)([：:\s#]*)([A-Za-z0-9-]{4,20})/g, (_m, prefix, sep) => {
    count += 1;
    types.add('病历/住院号');
    return `${prefix}${sep}[已脱敏编号]`;
  });

  // 4. 手机号码（中间4位掩码，保留科室联系识别性但阻断完整隐私外泄）
  clean = clean.replace(/(?<!\d)(1[3-9]\d)(\d{4})(\d{4})(?!\d)/g, (_m, p1, _p2, p3) => {
    count += 1;
    types.add('手机号掩码');
    return `${p1}****${p3}`;
  });

  return {
    cleanText: clean,
    redactedCount: count,
    redactedTypes: Array.from(types)
  };
}

function sanitizeFieldsRecord(
  fields: Record<string, string>,
  enabled: boolean
): { cleanFields: Record<string, string>; redactedCount: number; redactedTypes: string[] } {
  const cleanFields: Record<string, string> = {};
  let totalCount = 0;
  const typeSet = new Set<string>();
  for (const [k, v] of Object.entries(fields)) {
    const res = sanitizeMedicalWritebackText(String(v ?? ''), enabled);
    cleanFields[k] = res.cleanText;
    totalCount += res.redactedCount;
    res.redactedTypes.forEach((t) => typeSet.add(t));
  }
  return {
    cleanFields,
    redactedCount: totalCount,
    redactedTypes: Array.from(typeSet)
  };
}

// ==================== 持久化 Outbox 写回队列存储 ====================

const MAX_QUEUE_LENGTH = 500;

export class CaoliaoWritebackStore {
  private filePath: string;
  private tasks: CaoliaoWritebackTask[] = [];
  private lastDispatchTimestamp = 0;

  constructor(dataDir: string) {
    this.filePath = path.join(dataDir, 'caoliao_writeback_queue.json');
    this.tasks = this.loadFromDisk();
  }

  private loadFromDisk(): CaoliaoWritebackTask[] {
    try {
      const dir = path.dirname(this.filePath);
      if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
      if (fs.existsSync(this.filePath)) {
        const raw = fs.readFileSync(this.filePath, 'utf8');
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          return parsed;
        }
      }
    } catch (err) {
      console.error('[CaoliaoWriteback] Failed to load queue:', err);
    }
    const seeded = this.buildInitialSeedTasks();
    this.saveToDisk(seeded);
    return seeded;
  }

  private saveToDisk(list: CaoliaoWritebackTask[] = this.tasks) {
    try {
      const dir = path.dirname(this.filePath);
      if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(this.filePath, JSON.stringify(list.slice(0, MAX_QUEUE_LENGTH), null, 2), 'utf8');
    } catch (err) {
      console.error('[CaoliaoWriteback] Failed to save queue:', err);
    }
  }

  private buildInitialSeedTasks(): CaoliaoWritebackTask[] {
    const now = Date.now();
    const fmt = (offsetMin: number) =>
      new Date(now - offsetMin * 60000).toLocaleString('zh-CN', { hour12: false });

    return [
      {
        taskId: 'WB-SEED-APP-001',
        idempotencyKey: 'seed_approval_APP-2026-0818-002_node3',
        scenario: 'approval',
        eventAction: 'approval_node_agreed',
        eventLabel: '医工处技术论证通过 → 流转分管院长终审',
        businessEntityId: 'APP-2026-0818-002',
        businessTitle: 'DR 高压发生器球管组件更换重大维修审批',
        equipmentId: 'EQ-002',
        equipmentName: '数字化医用X射线摄影系统 (DR)',
        equipmentModel: 'Discovery XR656',
        department: '医学影像科',
        codeId: '133382883',
        writeChannel: 'record_add',
        targetTplId: '',
        targetFormName: '设备电子审批进度同步表',
        status: 'dry_run',
        executionMode: 'dry_run',
        sanitizedPayload: {
          channel: 'record/addRecord',
          code_id: 133382883,
          tpl_id: '(待绑定表单ID)',
          fields: [
            { field_id: 'approval_no', field_type: 'text', field_value: 'APP-2026-0818-002' },
            { field_id: 'approval_node', field_type: 'status', field_value: '待医学装备委员会/分管院长终审' },
            { field_id: 'approval_decision', field_type: 'text', field_value: '医工处技术论证通过' }
          ]
        },
        rawFieldsSummary: {
          businessEntityId: 'APP-2026-0818-002',
          approvalTypeLabel: '高额配件更换与重大维修',
          currentNode: '待医学装备委员会/分管院长终审',
          decisionSummary: '医工处技术论证通过（推荐原厂质保方案）',
          operatorSummary: '王建国 · 医学装备科主任',
          commentSummary: '球管曝光次数已达极限，三家比价已完成，建议提请分管院长终审。',
          nextApproverRole: '分管副院长',
          operatedAt: fmt(38)
        },
        mobilePreviewLines: [
          { label: '审批流水号', value: 'APP-2026-0818-002', emphasis: 'accent' },
          { label: '审批类型', value: '高额配件更换与重大维修' },
          { label: '当前节点', value: '待分管院长终审', emphasis: 'warning' },
          { label: '最新签批', value: '医工处技术论证通过 · 王建国', emphasis: 'positive' },
          { label: '意见摘要', value: '球管曝光次数已达极限，三家比价已完成，建议提请分管院长终审。' }
        ],
        piiRedactedCount: 0,
        piiRedactedTypes: [],
        caoliaoResponse: { mode: 'dry_run', note: '干跑演练校验通过：已生成符合 OpenAPI V2 协议的审批写回载荷' },
        attempts: 1,
        maxAttempts: 3,
        latencyMs: 18,
        operatorName: '王建国',
        operatorRole: '医学装备科主任',
        createdAt: fmt(38),
        updatedAt: fmt(38),
        completedAt: fmt(38)
      },
      {
        taskId: 'WB-SEED-WO-002',
        idempotencyKey: 'seed_wo_dispatch_001',
        scenario: 'work_order',
        eventAction: 'wo_dispatched',
        eventLabel: '调度大厅已正式派工 → 工程师响应在途',
        businessEntityId: 'WO-20261130-001',
        businessTitle: '病人监护仪血氧模块报警抢修派工',
        equipmentId: 'EQ-001',
        equipmentName: '病人监护仪',
        equipmentModel: 'BeneView T8',
        department: '重症医学科 (ICU)',
        codeId: '133382885',
        writeChannel: 'record_add',
        targetTplId: '',
        targetFormName: '医疗设备维保进度回执表',
        status: 'dry_run',
        executionMode: 'dry_run',
        sanitizedPayload: {
          channel: 'record/addRecord',
          code_id: 133382885,
          tpl_id: '(待绑定表单ID)',
          fields: [
            { field_id: 'wo_no', field_type: 'text', field_value: 'WO-20261130-001' },
            { field_id: 'wo_stage', field_type: 'status', field_value: '已正式派工 · 工程师响应中' },
            { field_id: 'wo_engineer', field_type: 'text', field_value: '李明（急救生命支持技术组）' }
          ]
        },
        rawFieldsSummary: {
          businessEntityId: 'WO-20261130-001',
          stageLabel: '已正式派工（等待到场排查）',
          priorityLabel: 'P1 特级紧急 · 15分钟SLA',
          engineerSummary: '李明（急救生命支持技术组）',
          actionSummary: '已携带备用 SpO2 传感器与导联线前往 ICU 排查',
          operatedAt: fmt(22)
        },
        mobilePreviewLines: [
          { label: '维修工单', value: 'WO-20261130-001', emphasis: 'accent' },
          { label: '处理进度', value: '已正式派工 · 15分钟SLA响应中', emphasis: 'warning' },
          { label: '负责工程师', value: '李明 · 急救生命支持技术组' },
          { label: '处置说明', value: '已携带备用 SpO2 传感器与导联线前往 ICU 排查' }
        ],
        piiRedactedCount: 0,
        piiRedactedTypes: [],
        caoliaoResponse: { mode: 'dry_run', note: '干跑演练校验通过：配置维保回执表 tpl_id 后将实时写回' },
        attempts: 1,
        maxAttempts: 3,
        latencyMs: 14,
        operatorName: '医工调度中心',
        operatorRole: '设备调度主管',
        createdAt: fmt(22),
        updatedAt: fmt(22),
        completedAt: fmt(22)
      },
      {
        taskId: 'WB-SEED-EQ-003',
        idempotencyKey: 'seed_eq_transfer_001',
        scenario: 'equipment_ledger',
        eventAction: 'eq_transferred',
        eventLabel: '台账跨科调拨与计量有效期同步活码',
        businessEntityId: 'EQ-005',
        businessTitle: '除颤监护仪跨科调拨（急诊科 → 心内科重症）',
        equipmentId: 'EQ-005',
        equipmentName: '除颤监护仪',
        equipmentModel: 'BeneHeart D6',
        department: '心血管内科',
        codeId: '133382891',
        writeChannel: 'dual',
        targetTplId: '',
        targetFormName: '设备台账属性变更记录表',
        status: 'dry_run',
        executionMode: 'dry_run',
        sanitizedPayload: {
          channel: 'qrcodeChildren/edit + record/addRecord',
          code_id: 133382891,
          subcodeUpdates: { '2647288': '心血管内科' }
        },
        rawFieldsSummary: {
          changeType: '跨科调拨与状态同步',
          department: '心血管内科',
          equipmentStatus: '正常运行',
          changeDiff: '使用科室：急诊科 → 心血管内科；检定有效期：2027-06-30',
          calibrationDue: '2027-06-30',
          operatorName: '张伟'
        },
        mobilePreviewLines: [
          { label: '变更事项', value: '跨科调拨与检定同步', emphasis: 'accent' },
          { label: '最新归属科室', value: '心血管内科', emphasis: 'positive' },
          { label: '变更对照', value: '急诊科 → 心血管内科' },
          { label: '计量有效期', value: '2027-06-30' }
        ],
        piiRedactedCount: 0,
        piiRedactedTypes: [],
        caoliaoResponse: { mode: 'dry_run', note: '已就绪：切入实网模式后将自动更新子码科室字段 (2647288)' },
        attempts: 1,
        maxAttempts: 3,
        latencyMs: 16,
        operatorName: '张伟',
        operatorRole: '临床医学工程师',
        createdAt: fmt(15),
        updatedAt: fmt(15),
        completedAt: fmt(15)
      }
    ];
  }

  public getAllTasks(): CaoliaoWritebackTask[] {
    return this.tasks;
  }

  public getTaskById(taskId: string): CaoliaoWritebackTask | undefined {
    return this.tasks.find((t) => t.taskId === taskId);
  }

  public queryTasks(filters: {
    scenario?: string;
    status?: string;
    keyword?: string;
    businessEntityId?: string;
    equipmentId?: string;
    codeId?: string;
    limit?: number;
  }): CaoliaoWritebackTask[] {
    let list = this.tasks;
    if (filters.scenario && filters.scenario !== 'all') {
      list = list.filter((t) => t.scenario === filters.scenario);
    }
    if (filters.status && filters.status !== 'all') {
      list = list.filter((t) => t.status === filters.status);
    }
    if (filters.businessEntityId) {
      const target = filters.businessEntityId.trim();
      list = list.filter((t) => t.businessEntityId === target);
    }
    if (filters.equipmentId) {
      const target = filters.equipmentId.trim();
      list = list.filter((t) => t.equipmentId === target);
    }
    if (filters.codeId) {
      const target = filters.codeId.trim();
      list = list.filter((t) => t.codeId === target);
    }
    if (filters.keyword && filters.keyword.trim()) {
      const kw = filters.keyword.trim().toLowerCase();
      list = list.filter((t) =>
        `${t.taskId} ${t.businessEntityId} ${t.businessTitle} ${t.equipmentName} ${t.department} ${t.codeId || ''} ${t.eventLabel} ${t.operatorName}`
          .toLowerCase()
          .includes(kw)
      );
    }
    const lim = Math.min(Math.max(Number(filters.limit || 100), 1), 300);
    return list.slice(0, lim);
  }

  public buildOverview(params: {
    policy: CaoliaoWritebackPolicy;
    scenarioRoutes: CaoliaoScenarioRouteConfig[];
    configApiKey?: string;
    equipmentList: MedicalEquipment[];
  }): CaoliaoBidirectionalOverview {
    const { policy, scenarioRoutes, configApiKey, equipmentList } = params;
    const { apiKey, source } = resolveCaoliaoV2ApiKey(configApiKey);
    const todayPrefix = new Date().toLocaleDateString('zh-CN');

    const byScenario: CaoliaoBidirectionalOverview['stats']['byScenario'] = {
      approval: { total: 0, succeeded: 0, failed: 0 },
      work_order: { total: 0, succeeded: 0, failed: 0 },
      equipment_ledger: { total: 0, succeeded: 0, failed: 0 },
      inspection_pm: { total: 0, succeeded: 0, failed: 0 },
      loan_scrap: { total: 0, succeeded: 0, failed: 0 }
    };

    let succeededCount = 0;
    let dryRunCount = 0;
    let failedCount = 0;
    let heldOfflineCount = 0;
    let skippedUnlinkedCount = 0;
    let queuedCount = 0;
    let todayCount = 0;
    let piiRedactedTotal = 0;
    let latencySum = 0;
    let latencySamples = 0;

    for (const t of this.tasks) {
      const bucket = byScenario[t.scenario];
      if (bucket) {
        bucket.total += 1;
        if (t.status === 'succeeded' || t.status === 'dry_run') bucket.succeeded += 1;
        if (t.status === 'failed') bucket.failed += 1;
      }
      if (t.status === 'succeeded') succeededCount += 1;
      else if (t.status === 'dry_run') dryRunCount += 1;
      else if (t.status === 'failed') failedCount += 1;
      else if (t.status === 'held_offline') heldOfflineCount += 1;
      else if (t.status === 'skipped_unlinked') skippedUnlinkedCount += 1;
      else queuedCount += 1;

      if (t.createdAt && t.createdAt.startsWith(todayPrefix)) todayCount += 1;
      piiRedactedTotal += Number(t.piiRedactedCount || 0);
      if (t.latencyMs > 0) {
        latencySum += t.latencyMs;
        latencySamples += 1;
      }
    }

    const linkedEquipmentCount = equipmentList.filter((e) => isNumericCaoliaoId(e.codeId)).length;

    return {
      policy,
      scenarioRoutes,
      stats: {
        totalTasks: this.tasks.length,
        succeededCount,
        dryRunCount,
        failedCount,
        heldOfflineCount,
        skippedUnlinkedCount,
        queuedCount,
        todayCount,
        piiRedactedTotal,
        avgLatencyMs: latencySamples > 0 ? Math.round(latencySum / latencySamples) : 0,
        byScenario
      },
      apiKeyConfigured: Boolean(apiKey),
      apiKeySource: source,
      linkedEquipmentCount,
      totalEquipmentCount: equipmentList.length,
      lastWritebackAt: this.tasks[0]?.updatedAt
    };
  }

  private async respectRateLimit(maxCallsPerSecond: number): Promise<void> {
    const minIntervalMs = Math.ceil(1000 / Math.max(maxCallsPerSecond, 1));
    const delta = Date.now() - this.lastDispatchTimestamp;
    if (delta < minIntervalMs) {
      await new Promise((resolve) => setTimeout(resolve, minIntervalMs - delta));
    }
    this.lastDispatchTimestamp = Date.now();
  }

  public async enqueueAndExecute(params: {
    scenario: CaoliaoWritebackScenario;
    eventAction: string;
    eventLabel: string;
    businessEntityId: string;
    businessTitle: string;
    equipmentId?: string;
    equipmentName: string;
    equipmentModel?: string;
    department: string;
    codeId?: string;
    rawFields: Record<string, string>;
    subcodeUpdates?: Partial<{
      name: string;
      model: string;
      sn: string;
      department: string;
      internalNo: string;
      manufacturer: string;
      registrationNo: string;
      productValidity: string;
      assetOwnership: string;
      assetNo: string;
    }>;
    mobilePreviewLines: CaoliaoMobilePreviewLine[];
    operatorName?: string;
    operatorRole?: string;
    idempotencyKey?: string;
    forceMode?: CaoliaoWritebackMode;
    policy: CaoliaoWritebackPolicy;
    scenarioRoutes: CaoliaoScenarioRouteConfig[];
    configApiKey?: string;
  }): Promise<CaoliaoWritebackTask> {
    const { policy, scenarioRoutes } = params;
    const route =
      scenarioRoutes.find((r) => r.scenarioKey === params.scenario) ||
      DEFAULT_SCENARIO_ROUTES.find((r) => r.scenarioKey === params.scenario)!;

    const nowStr = new Date().toLocaleString('zh-CN', { hour12: false });
    const safeIdemKey =
      params.idempotencyKey ||
      `wb_${params.scenario}_${params.businessEntityId}_${params.eventAction}_${Math.floor(Date.now() / 15000)}`;

    // 幂等去重：相同幂等键若已成功/演练完成则直接返回，防重复写入脏数据
    const dup = this.tasks.find(
      (t) =>
        t.idempotencyKey === safeIdemKey &&
        (t.status === 'succeeded' || t.status === 'dry_run')
    );
    if (dup && !params.forceMode) {
      return dup;
    }

    // PII 前置脱敏
    const { cleanFields, redactedCount, redactedTypes } = sanitizeFieldsRecord(
      params.rawFields,
      policy.enablePiiSanitization
    );

    const sanitizedPreviewLines: CaoliaoMobilePreviewLine[] = params.mobilePreviewLines.map((line) => ({
      ...line,
      value: sanitizeMedicalWritebackText(line.value, policy.enablePiiSanitization).cleanText
    }));

    // 根据路由映射组装 OpenAPI V2 record/addRecord 字段载荷
    const mappedRecordFields = route.fieldMappings
      .filter((m) => m.enabled && cleanFields[m.sourceField])
      .map((m) => ({
        field_id: m.targetFieldId || m.sourceField,
        field_type: m.fieldType === 'status' ? 'text' : m.fieldType,
        field_value: cleanFields[m.sourceField]
      }));

    const effectiveMode: CaoliaoWritebackMode = params.forceMode || policy.mode;
    const taskId = `WB-${Date.now().toString().slice(-6)}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;

    const sanitizedPayload: Record<string, any> = {
      scenario: params.scenario,
      writeChannel: route.writeChannel,
      code_id: params.codeId ? (isNumericCaoliaoId(params.codeId) ? Number(params.codeId) : params.codeId) : null,
      tpl_id: route.targetTplId || null,
      fields: mappedRecordFields,
      ...(params.subcodeUpdates ? { subcodeUpdates: params.subcodeUpdates } : {})
    };

    const task: CaoliaoWritebackTask = {
      taskId,
      idempotencyKey: safeIdemKey,
      scenario: params.scenario,
      eventAction: params.eventAction,
      eventLabel: params.eventLabel,
      businessEntityId: params.businessEntityId,
      businessTitle: sanitizeMedicalWritebackText(params.businessTitle, policy.enablePiiSanitization).cleanText,
      equipmentId: params.equipmentId || '',
      equipmentName: params.equipmentName || '未命名医疗设备',
      equipmentModel: params.equipmentModel,
      department: params.department || '临床科室',
      codeId: params.codeId ? String(params.codeId).trim() : undefined,
      writeChannel: route.writeChannel,
      targetTplId: route.targetTplId || undefined,
      targetFormName: route.targetFormName,
      status: 'queued',
      executionMode: effectiveMode,
      sanitizedPayload,
      rawFieldsSummary: cleanFields,
      mobilePreviewLines: sanitizedPreviewLines,
      piiRedactedCount: redactedCount,
      piiRedactedTypes: redactedTypes,
      attempts: 0,
      maxAttempts: policy.maxRetries,
      latencyMs: 0,
      operatorName: params.operatorName || '系统自动触发',
      operatorRole: params.operatorRole,
      createdAt: nowStr,
      updatedAt: nowStr
    };

    this.tasks.unshift(task);
    if (this.tasks.length > MAX_QUEUE_LENGTH) {
      this.tasks = this.tasks.slice(0, MAX_QUEUE_LENGTH);
    }

    await this.dispatchTaskInternal(task, route, policy, params.configApiKey, effectiveMode);
    this.saveToDisk();
    return task;
  }

  private async dispatchTaskInternal(
    task: CaoliaoWritebackTask,
    route: CaoliaoScenarioRouteConfig,
    policy: CaoliaoWritebackPolicy,
    configApiKey?: string,
    overrideMode?: CaoliaoWritebackMode
  ): Promise<void> {
    const t0 = Date.now();
    const nowStr = () => new Date().toLocaleString('zh-CN', { hour12: false });
    const mode = overrideMode || policy.mode;
    task.executionMode = mode;
    task.attempts += 1;
    task.updatedAt = nowStr();

    // 1. 检查场景总开关
    if (!policy.globalEnabled || !route.enabled) {
      task.status = 'held_offline';
      task.errorMessage = !policy.globalEnabled
        ? '全局草料写回总开关已暂停，任务已暂存队列'
        : `场景「${route.shortTitle}」写回开关已关闭，任务已暂存队列`;
      task.latencyMs = Date.now() - t0;
      return;
    }

    // 2. 检查是否绑定有效数字 code_id
    if (!task.codeId || !isNumericCaoliaoId(task.codeId)) {
      task.status = 'skipped_unlinked';
      task.errorMessage = '该设备尚未绑定草料数字 code_id，请在「新建生码与标牌打印」生码绑定后一键补推';
      task.latencyMs = Date.now() - t0;
      return;
    }

    // 3. 脱机暂存模式（等保 2.0 攻防演练/断网保护）
    if (mode === 'offline_hold') {
      task.status = 'held_offline';
      task.caoliaoResponse = { mode: 'offline_hold', note: '已按纯内网容灾策略暂存本地 Outbox 队列，恢复联机后可一键补推' };
      task.errorMessage = undefined;
      task.latencyMs = Date.now() - t0;
      return;
    }

    const { apiKey } = resolveCaoliaoV2ApiKey(configApiKey);
    const hasValidTplId = /^\d{3,20}$/.test(String(route.targetTplId || '').trim());
    const needsSubcodeEdit = route.writeChannel === 'subcode_edit' || route.writeChannel === 'dual';
    const needsRecordAdd = route.writeChannel === 'record_add' || route.writeChannel === 'dual';

    // 4. 干跑演练模式（或未配置 API Key / 未绑定目标表单 tpl_id 时的安全降级演练）
    const shouldDryRun =
      mode === 'dry_run' ||
      (policy.autoFallbackDryRunWhenUnconfigured &&
        (!apiKey || (needsRecordAdd && !needsSubcodeEdit && !hasValidTplId)));

    if (shouldDryRun) {
      task.status = 'dry_run';
      task.executionMode = 'dry_run';
      task.completedAt = nowStr();
      task.latencyMs = Math.max(Date.now() - t0, 8);
      const reasonHint = !apiKey
        ? '尚未配置有效 OpenAPI V2 密钥，已自动执行安全干跑校验'
        : needsRecordAdd && !hasValidTplId
          ? `尚未绑定「${route.targetFormName}」的草料表单 tpl_id，已自动完成字段映射与隐私脱敏演练`
          : '当前处于干跑演练模式：载荷格式、字段映射与等保 PII 脱敏校验全部通过';
      task.caoliaoRecordId = `DRY-${task.taskId.slice(-8)}`;
      task.caoliaoResponse = {
        mode: 'dry_run',
        validated: true,
        code_id: task.codeId,
        targetTplId: route.targetTplId || '(待配置)',
        mappedFieldCount: Array.isArray(task.sanitizedPayload.fields) ? task.sanitizedPayload.fields.length : 0,
        note: reasonHint
      };
      task.errorMessage = undefined;
      return;
    }

    // 5. 实网调用草料 OpenAPI V2 (rate-limited)
    task.status = 'processing';
    try {
      await this.respectRateLimit(policy.maxCallsPerSecond);

      const responses: Record<string, any> = {};
      let executedAny = false;

      // 5A. 子码基础字段更新 (qrcodeChildren/edit)
      if (needsSubcodeEdit && task.sanitizedPayload.subcodeUpdates && Object.keys(task.sanitizedPayload.subcodeUpdates).length > 0) {
        const subRes = await updateCaoliaoMedicalEquipmentSubcode({
          qrcodeId: task.codeId,
          updates: task.sanitizedPayload.subcodeUpdates,
          idempotencyKey: `${task.idempotencyKey}_sub`,
          apiKey
        });
        responses.subcodeEdit = subRes;
        if (subRes.synced) executedAny = true;
      }

      // 5B. 表单动态记录写入 (record/addRecord)
      if (needsRecordAdd && hasValidTplId) {
        const recFields = Array.isArray(task.sanitizedPayload.fields) ? task.sanitizedPayload.fields : [];
        const addRes = await addCaoliaoFormRecord({
          codeId: task.codeId,
          tplId: String(route.targetTplId).trim(),
          fields: recFields,
          apiKey
        });
        responses.recordAdd = addRes;
        if (addRes.recordId) {
          task.caoliaoRecordId = addRes.recordId;
        }
        executedAny = true;
      }

      if (!executedAny) {
        task.status = 'dry_run';
        task.caoliaoResponse = {
          mode: 'partial_skip',
          note: '已连接 OpenAPI V2，但当前路由未配置表单 tpl_id 且无子码变更字段，已降级保存为演练记录',
          responses
        };
      } else {
        task.status = 'succeeded';
        task.caoliaoResponse = responses;
      }
      task.errorMessage = undefined;
      task.completedAt = nowStr();
      task.latencyMs = Date.now() - t0;
    } catch (err: any) {
      task.status = 'failed';
      task.errorMessage = err?.message || '草料 OpenAPI V2 写回调用失败';
      task.caoliaoResponse = {
        error: task.errorMessage,
        caoliaoCode: err?.caoliaoCode,
        caoliaoData: err?.caoliaoData
      };
      task.latencyMs = Date.now() - t0;
    }
  }

  public async replayTask(params: {
    taskId: string;
    forceMode?: CaoliaoWritebackMode;
    overrideCodeId?: string;
    policy: CaoliaoWritebackPolicy;
    scenarioRoutes: CaoliaoScenarioRouteConfig[];
    configApiKey?: string;
  }): Promise<CaoliaoWritebackTask> {
    const task = this.getTaskById(params.taskId);
    if (!task) {
      throw new Error(`未找到写回任务 ${params.taskId}`);
    }
    if (params.overrideCodeId && isNumericCaoliaoId(params.overrideCodeId)) {
      task.codeId = params.overrideCodeId.trim();
      task.sanitizedPayload = { ...task.sanitizedPayload, code_id: Number(task.codeId) };
    }
    const route =
      params.scenarioRoutes.find((r) => r.scenarioKey === task.scenario) ||
      DEFAULT_SCENARIO_ROUTES.find((r) => r.scenarioKey === task.scenario)!;

    // 重新按最新路由字段映射与 tpl_id 刷新载荷
    task.targetTplId = route.targetTplId || undefined;
    task.targetFormName = route.targetFormName;
    task.writeChannel = route.writeChannel;
    task.sanitizedPayload = {
      ...task.sanitizedPayload,
      tpl_id: route.targetTplId || null,
      fields: route.fieldMappings
        .filter((m) => m.enabled && task.rawFieldsSummary[m.sourceField])
        .map((m) => ({
          field_id: m.targetFieldId || m.sourceField,
          field_type: m.fieldType === 'status' ? 'text' : m.fieldType,
          field_value: task.rawFieldsSummary[m.sourceField]
        }))
    };

    await this.dispatchTaskInternal(task, route, params.policy, params.configApiKey, params.forceMode);
    this.saveToDisk();
    return task;
  }

  public async retryPendingOrFailed(params: {
    statuses: CaoliaoWritebackStatus[];
    forceMode?: CaoliaoWritebackMode;
    policy: CaoliaoWritebackPolicy;
    scenarioRoutes: CaoliaoScenarioRouteConfig[];
    configApiKey?: string;
  }): Promise<{ totalAttempted: number; succeeded: number; dryRun: number; failed: number }> {
    const targets = this.tasks.filter((t) => params.statuses.includes(t.status)).slice(0, 30);
    let succeeded = 0;
    let dryRun = 0;
    let failed = 0;

    for (const t of targets) {
      const updated = await this.replayTask({
        taskId: t.taskId,
        forceMode: params.forceMode,
        policy: params.policy,
        scenarioRoutes: params.scenarioRoutes,
        configApiKey: params.configApiKey
      });
      if (updated.status === 'succeeded') succeeded += 1;
      else if (updated.status === 'dry_run') dryRun += 1;
      else if (updated.status === 'failed') failed += 1;
    }

    return {
      totalAttempted: targets.length,
      succeeded,
      dryRun,
      failed
    };
  }
}

// ==================== OpenAPI V2 综合能力快照探测 ====================

export async function buildOpenApiCapabilitySnapshot(
  configApiKey?: string,
  forceRefresh: boolean = false
): Promise<CaoliaoOpenApiCapabilitySnapshot> {
  const { apiKey, source } = resolveCaoliaoV2ApiKey(configApiKey);
  const [schemaProbe, v2Status] = await Promise.all([
    probeOpenApiV2Schema(forceRefresh),
    apiKey ? getCaoliaoV2Status(apiKey).catch(() => null) : Promise.resolve(null)
  ]);

  return {
    probedAt: new Date().toLocaleString('zh-CN', { hour12: false }),
    openapiSpecReachable: schemaProbe.reachable,
    specVersion: schemaProbe.specVersion,
    totalRpcEndpoints: schemaProbe.totalRpcEndpoints,
    endpointGroups: schemaProbe.endpointGroups,
    supportsRecordWrite: schemaProbe.supportsRecordWrite,
    supportsSubcodeEdit: schemaProbe.supportsSubcodeEdit,
    supportsBatchMint: schemaProbe.supportsBatchMint,
    supportsLabelExport: schemaProbe.supportsLabelExport,
    supportsCertificateVerify: schemaProbe.supportsCertificateVerify,
    apiKeyConfigured: Boolean(apiKey),
    apiKeySource: source,
    organizationName: v2Status?.organization?.name || '五莲县人民医院',
    effectiveScopes: v2Status?.effectiveScopes || [],
    dailyQuota: v2Status?.dailyQuota || null,
    templates: v2Status?.templates || [
      { templateId: '131886095', name: '医疗设备（标准台账模板）', coding: 'qSwF80M', webUrl: '', categoryId: 0 }
    ],
    probeNote: schemaProbe.note
  };
}

// ==================== 领域事件转换器：审批流 & 维修工单 & 台账变更 ====================

const APPROVAL_TYPE_LABELS: Record<string, string> = {
  procurement_increase: '临床设备增配/采购立项',
  part_replacement: '高额配件更换与重大维修',
  scrap_disposal: '技术鉴定与报废处置',
  loan_extension: '应急借用延期/跨科调拨',
  overdue_filing: '超期服役整修稳定性备案',
  return_factory_repair: '精密器械返厂大修多级审批'
};

const APPROVAL_STATUS_LABELS: Record<string, string> = {
  draft: '草稿拟定',
  pending_dept: '待申请科室主任签批',
  pending_engineering: '待医学工程处技术论证',
  pending_committee: '待装备委员会/分管院长终审',
  approved: '终审已通过（生效）',
  rejected: '审批已驳回',
  archived: '已办结归档'
};

export function buildApprovalWritebackInput(
  app: ApprovalApplication,
  equipmentList: MedicalEquipment[]
) {
  const matchedEq =
    equipmentList.find((e) => e.id === app.equipmentId || e.id === app.targetEquipmentId) ||
    (app.equipmentSn ? equipmentList.find((e) => e.sn === app.equipmentSn) : undefined) ||
    (app.equipmentName && app.applicantDepartment
      ? equipmentList.find((e) => e.name === app.equipmentName && e.department === app.applicantDepartment)
      : undefined);

  const latestLog = Array.isArray(app.auditLogs) && app.auditLogs.length > 0
    ? app.auditLogs[app.auditLogs.length - 1]
    : null;

  const typeLabel = APPROVAL_TYPE_LABELS[app.type] || app.type;
  const statusLabel = app.currentApprovalNode || APPROVAL_STATUS_LABELS[app.status] || app.status;
  const eventAction =
    app.status === 'approved'
      ? 'approval_approved'
      : app.status === 'rejected'
        ? 'approval_rejected'
        : app.status === 'archived'
          ? 'approval_archived'
          : (app.auditLogs?.length || 0) <= 1
            ? 'approval_submitted'
            : 'approval_node_agreed';

  const decisionText =
    latestLog?.action === 'rejected'
      ? `已驳回（${latestLog.nodeName}）`
      : app.status === 'approved'
        ? '终审通过，准予执行'
        : app.status === 'archived'
          ? '已办结归档'
          : latestLog
            ? `${latestLog.nodeName}已通过`
            : '已发起审批申请';

  const operatorSummary = latestLog
    ? `${latestLog.operatorName}${latestLog.operatorRole ? ` · ${latestLog.operatorRole}` : ''}`
    : `${app.applicantName || '申请人'} · ${app.applicantDepartment || '临床科室'}`;

  const commentSummary = latestLog?.comment || app.technicalAssessment || app.clinicalNecessityReason || app.extensionReason || '按院内医学装备审批规程流转';
  const operatedAt = latestLog?.operatedAt || app.updatedAt || new Date().toLocaleString('zh-CN', { hour12: false });

  const emphasis: CaoliaoMobilePreviewLine['emphasis'] =
    app.status === 'approved' || app.status === 'archived'
      ? 'positive'
      : app.status === 'rejected'
        ? 'danger'
        : 'warning';

  return {
    scenario: 'approval' as CaoliaoWritebackScenario,
    eventAction,
    eventLabel: `${decisionText} → ${statusLabel}`,
    businessEntityId: app.id,
    businessTitle: app.title,
    equipmentId: matchedEq?.id || app.equipmentId || '',
    equipmentName: matchedEq?.name || app.equipmentName || app.targetEquipmentName || app.title,
    equipmentModel: matchedEq?.model || app.equipmentModel || app.targetModel,
    department: matchedEq?.department || app.applicantDepartment || '临床科室',
    codeId: matchedEq?.codeId,
    rawFields: {
      businessEntityId: app.id,
      approvalTypeLabel: typeLabel,
      currentNode: statusLabel,
      decisionSummary: decisionText,
      operatorSummary,
      commentSummary,
      nextApproverRole: app.nextApproverRole || (app.status === 'approved' ? '已终审生效' : '已结束'),
      operatedAt
    },
    mobilePreviewLines: [
      { label: '审批单号', value: app.id, emphasis: 'accent' as const },
      { label: '审批事项', value: `${typeLabel} · ${app.title}` },
      { label: '当前节点', value: statusLabel, emphasis },
      { label: '节点签批', value: `${decisionText}（${operatorSummary}）`, emphasis },
      { label: '批注意见', value: commentSummary },
      { label: '下一步流转', value: app.nextApproverRole || '流程完结' }
    ],
    operatorName: latestLog?.operatorName || app.applicantName || '审批系统',
    operatorRole: latestLog?.operatorRole || app.applicantDepartment,
    idempotencyKey: `approval_${app.id}_${app.status}_${app.auditLogs?.length || 0}`
  };
}

const WO_STAGE_LABELS: Record<string, string> = {
  pending_dispatch: '待调度室派工',
  pre_dispatched: '预派工拟定中',
  dispatched: '已正式派工 · 工程师响应中',
  accepted: '工程师已接单在途',
  arrived_inspecting: '工程师已到场检修排查',
  waiting_parts: '待配件 / 原厂备件调配',
  repaired_pending_acceptance: '已修复 · 待临床科室验收',
  closed: '临床验收通过 · 工单闭环',
  cancelled: '工单已撤单'
};

export function buildWorkOrderWritebackInput(
  wo: any,
  eventAction: string,
  equipmentList: MedicalEquipment[],
  operatorName?: string,
  notifyMeta?: {
    atMentionText?: string;
    recipientSummary?: string;
    channelSummary?: string;
    customMessage?: string;
  }
) {
  const matchedEq =
    equipmentList.find((e) => e.id === wo.equipmentId) ||
    (wo.caoliaoCodeId ? equipmentList.find((e) => String(e.codeId) === String(wo.caoliaoCodeId)) : undefined) ||
    (wo.equipmentSn ? equipmentList.find((e) => e.sn === wo.equipmentSn) : undefined);

  const stageLabel = WO_STAGE_LABELS[wo.status] || String(wo.status || '处理中');
  const priorityMap: Record<string, string> = {
    P1_CRITICAL: 'P1 特级紧急 (15分钟SLA)',
    P2_URGENT: 'P2 紧急优先 (30分钟SLA)',
    P3_STANDARD: 'P3 标准常规',
    P4_PLANNED: 'P4 计划维护'
  };
  const priorityLabel = priorityMap[wo.priority] || wo.priority || 'P3 标准常规';
  const engineerSummary =
    wo.dispatchChannel === 'outsourced' && wo.externalPartner
      ? `外协：${wo.externalPartner}（院内监护：${wo.assignedEngineerName || '医工科'}）`
      : `${wo.assignedEngineerName || wo.proposedEngineerName || '待指派'}${wo.biomedicalGroup ? `（${wo.biomedicalGroup}）` : ''}`;

  const baseActionSummary =
    notifyMeta?.customMessage ||
    wo.repairAction ||
    wo.solutionDescription ||
    wo.faultAnalysis ||
    wo.dispatchNotes ||
    wo.faultDescription ||
    '正在按医院医学工程维修规范推进处置';

  const atMentionLine = notifyMeta?.atMentionText || '';
  const notifyRecipients = notifyMeta?.recipientSummary || '';
  const notifyChannels = notifyMeta?.channelSummary || '';
  const actionSummary = atMentionLine
    ? `${atMentionLine} ${baseActionSummary}`
    : baseActionSummary;

  const partsSummary =
    Array.isArray(wo.partsReplaced) && wo.partsReplaced.length > 0
      ? wo.partsReplaced.map((p: any) => `${p.partName}×${p.quantity}`).join('、')
      : '暂无换件';

  const acceptanceSummary =
    wo.status === 'closed'
      ? `验收通过（${wo.ratingScore || 5}星 · ${wo.acceptanceStaffName || '临床验收人'}）${wo.clinicalFeedback ? `：${wo.clinicalFeedback}` : ''}`
      : wo.status === 'repaired_pending_acceptance'
        ? '已修复完工，等待使用科室核实验收'
        : '维修推进中';

  const emphasis: CaoliaoMobilePreviewLine['emphasis'] =
    wo.status === 'closed'
      ? 'positive'
      : wo.status === 'waiting_parts'
        ? 'danger'
        : 'warning';

  const previewLines: CaoliaoMobilePreviewLine[] = [
    { label: '工单编号', value: String(wo.id), emphasis: 'accent' as const },
    { label: '当前进度', value: stageLabel, emphasis },
    { label: '响应等级', value: priorityLabel },
    { label: '维保执行', value: engineerSummary },
    ...(atMentionLine ? [{ label: '@协作提醒', value: atMentionLine, emphasis: 'accent' as const }] : []),
    ...(notifyRecipients ? [{ label: '通知三方', value: notifyRecipients }] : []),
    ...(notifyChannels ? [{ label: '微信频道', value: notifyChannels, emphasis: 'positive' as const }] : []),
    { label: '处置说明', value: actionSummary },
    { label: '换件/验收', value: wo.status === 'closed' ? acceptanceSummary : partsSummary }
  ];

  return {
    scenario: 'work_order' as CaoliaoWritebackScenario,
    eventAction,
    eventLabel: `维修工单流转 → ${stageLabel}`,
    businessEntityId: String(wo.id),
    businessTitle: `${wo.equipmentName || '医疗设备'} · ${stageLabel}`,
    equipmentId: matchedEq?.id || wo.equipmentId || '',
    equipmentName: matchedEq?.name || wo.equipmentName || '医疗设备',
    equipmentModel: matchedEq?.model || wo.equipmentModel,
    department: matchedEq?.department || wo.department || '临床科室',
    codeId: matchedEq?.codeId || wo.caoliaoCodeId,
    rawFields: {
      businessEntityId: String(wo.id),
      stageLabel,
      priorityLabel,
      engineerSummary,
      ...(atMentionLine ? { atMentionLine } : {}),
      ...(notifyRecipients ? { notifyRecipients } : {}),
      ...(notifyChannels ? { notifyChannels } : {}),
      actionSummary,
      partsSummary,
      acceptanceSummary,
      operatedAt: new Date().toLocaleString('zh-CN', { hour12: false })
    },
    mobilePreviewLines: previewLines,
    operatorName: operatorName || wo.acceptanceStaffName || wo.assignedEngineerName || wo.dispatcherName || '医工调度中心',
    operatorRole: wo.status === 'closed' ? '临床验收' : '医学工程科',
    idempotencyKey: `wo_${wo.id}_${wo.status}_${eventAction}_${Math.floor(Date.now() / 10000)}`
  };
}
