export type CaoliaoWritebackScenario =
  | 'approval'          // 1. 院内审批结果与全节点流转回写
  | 'work_order'        // 2. 维修派工、进度与临床验收回写
  | 'equipment_ledger'  // 3. 设备台账变更（调科、状态、检定）回写活码
  | 'inspection_pm'     // 4. 巡检、保养与质控记录回写草料表单
  | 'loan_scrap';       // 5. 设备借用、归还与报废状态自动同步

export type CaoliaoWritebackMode = 'live' | 'dry_run' | 'offline_hold';

export type CaoliaoWritebackChannel = 'record_add' | 'subcode_edit' | 'dual';

export type CaoliaoWritebackStatus =
  | 'queued'
  | 'processing'
  | 'succeeded'
  | 'failed'
  | 'dry_run'
  | 'held_offline'
  | 'skipped_unlinked';

export interface CaoliaoFieldMappingItem {
  sourceField: string;
  sourceLabel: string;
  targetFieldId: string;
  targetFieldName: string;
  fieldType: 'text' | 'textarea' | 'date' | 'status' | 'number';
  required?: boolean;
  enabled: boolean;
}

export interface CaoliaoScenarioRouteConfig {
  scenarioKey: CaoliaoWritebackScenario;
  title: string;
  shortTitle: string;
  description: string;
  enabled: boolean;
  writeChannel: CaoliaoWritebackChannel;
  targetTplId: string;
  targetFormName: string;
  targetTemplateId?: string;
  triggerEvents: string[];
  fieldMappings: CaoliaoFieldMappingItem[];
  updatedAt?: string;
}

export interface CaoliaoWritebackPolicy {
  globalEnabled: boolean;
  mode: CaoliaoWritebackMode;
  maxCallsPerSecond: number;
  maxRetries: number;
  enablePiiSanitization: boolean;
  autoFallbackDryRunWhenUnconfigured: boolean;
}

export interface CaoliaoMobilePreviewLine {
  label: string;
  value: string;
  emphasis?: 'normal' | 'positive' | 'warning' | 'danger' | 'accent';
}

export interface CaoliaoWritebackTask {
  taskId: string;
  idempotencyKey: string;
  scenario: CaoliaoWritebackScenario;
  eventAction: string;
  eventLabel: string;
  businessEntityId: string;
  businessTitle: string;
  equipmentId: string;
  equipmentName: string;
  equipmentModel?: string;
  department: string;
  codeId?: string;
  writeChannel: CaoliaoWritebackChannel;
  targetTplId?: string;
  targetFormName?: string;
  status: CaoliaoWritebackStatus;
  executionMode: CaoliaoWritebackMode;
  sanitizedPayload: Record<string, any>;
  rawFieldsSummary: Record<string, string>;
  mobilePreviewLines: CaoliaoMobilePreviewLine[];
  piiRedactedCount: number;
  piiRedactedTypes: string[];
  caoliaoRecordId?: string;
  caoliaoResponse?: any;
  errorMessage?: string;
  attempts: number;
  maxAttempts: number;
  latencyMs: number;
  operatorName: string;
  operatorRole?: string;
  createdAt: string;
  updatedAt: string;
  completedAt?: string;
}

export interface CaoliaoOpenApiCapabilitySnapshot {
  probedAt: string;
  openapiSpecReachable: boolean;
  specVersion?: string;
  totalRpcEndpoints: number;
  endpointGroups: {
    group: string;
    label: string;
    methods: string[];
  }[];
  supportsRecordWrite: boolean;
  supportsSubcodeEdit: boolean;
  supportsBatchMint: boolean;
  supportsLabelExport: boolean;
  supportsCertificateVerify: boolean;
  apiKeyConfigured: boolean;
  apiKeySource: 'env' | 'config' | 'none';
  organizationName?: string;
  effectiveScopes: string[];
  dailyQuota?: {
    qrcode_daily?: { used?: number; remaining?: number; limit?: number };
    [key: string]: any;
  } | null;
  templates: {
    templateId: string;
    name: string;
    coding: string;
    webUrl: string;
    categoryId: number;
  }[];
  probeNote?: string;
}

export interface CaoliaoBidirectionalOverview {
  policy: CaoliaoWritebackPolicy;
  scenarioRoutes: CaoliaoScenarioRouteConfig[];
  stats: {
    totalTasks: number;
    succeededCount: number;
    dryRunCount: number;
    failedCount: number;
    heldOfflineCount: number;
    skippedUnlinkedCount: number;
    queuedCount: number;
    todayCount: number;
    piiRedactedTotal: number;
    avgLatencyMs: number;
    byScenario: Record<CaoliaoWritebackScenario, { total: number; succeeded: number; failed: number }>;
  };
  apiKeyConfigured: boolean;
  apiKeySource: 'env' | 'config' | 'none';
  linkedEquipmentCount: number;
  totalEquipmentCount: number;
  lastWritebackAt?: string;
}

export interface CaoliaoSyncReceiptSummary {
  codeId?: string;
  latestTaskId?: string;
  latestStatus?: CaoliaoWritebackStatus;
  latestEventLabel?: string;
  latestSyncedAt?: string;
  totalSyncedNodes: number;
  tasks: CaoliaoWritebackTask[];
}
