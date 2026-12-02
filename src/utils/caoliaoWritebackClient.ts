import {
  CaoliaoBidirectionalOverview,
  CaoliaoMobilePreviewLine,
  CaoliaoOpenApiCapabilitySnapshot,
  CaoliaoScenarioRouteConfig,
  CaoliaoSyncReceiptSummary,
  CaoliaoWritebackMode,
  CaoliaoWritebackPolicy,
  CaoliaoWritebackScenario,
  CaoliaoWritebackStatus,
  CaoliaoWritebackTask
} from '../types/caoliaoBidirectionalTypes';

export const CAOLIAO_WRITEBACK_UPDATED_EVENT = 'caoliao_writeback_updated';

export const SCENARIO_META: Record<
  CaoliaoWritebackScenario,
  { label: string; shortLabel: string; description: string }
> = {
  approval: {
    label: '院内审批全节点回写',
    shortLabel: '审批流转',
    description: '发起、科审、医工论证、院领导终审、驳回与归档每步自动写回草料'
  },
  work_order: {
    label: '维修派工、进度与验收回写',
    shortLabel: '维修工单',
    description: '派工、接单、现场排查、待配件、外协转派、完工待验与临床验收全同步'
  },
  equipment_ledger: {
    label: '设备台账变更回写活码',
    shortLabel: '台账变更',
    description: '调科、状态变更、放置地点更新、计量检定有效期自动回写草料活码'
  },
  inspection_pm: {
    label: '巡检、保养与质控记录回写',
    shortLabel: '巡检保养',
    description: '移动巡检、PM 预防性保养、层流滤网更换与质控核验自动写入草料表单'
  },
  loan_scrap: {
    label: '借用、归还与报废状态同步',
    shortLabel: '借用报废',
    description: '应急调配借出、延期、归还核验与报废停用处置自动同步活码状态'
  }
};

export const WRITEBACK_STATUS_META: Record<
  CaoliaoWritebackStatus,
  { label: string; toneClass: string }
> = {
  succeeded: {
    label: '实网已写回',
    toneClass: 'text-emerald-700 dark:text-emerald-400'
  },
  dry_run: {
    label: '演练验证通过',
    toneClass: 'text-blue-700 dark:text-blue-400'
  },
  held_offline: {
    label: '脱机暂存待推',
    toneClass: 'text-amber-700 dark:text-amber-400'
  },
  queued: {
    label: '排队待执行',
    toneClass: 'text-slate-600 dark:text-slate-400'
  },
  processing: {
    label: '正在写回',
    toneClass: 'text-blue-600 dark:text-blue-400'
  },
  failed: {
    label: '写回失败',
    toneClass: 'text-rose-700 dark:text-rose-400'
  },
  skipped_unlinked: {
    label: '未绑码跳过',
    toneClass: 'text-slate-500 dark:text-slate-400'
  }
};

export const WRITEBACK_MODE_META: Record<
  CaoliaoWritebackMode,
  { label: string; shortLabel: string; summary: string }
> = {
  dry_run: {
    label: '干跑演练模式',
    shortLabel: '干跑演练',
    summary: '完整执行等保脱敏、字段映射与幂等留痕，不向草料线上写入真实数据'
  },
  live: {
    label: '实网双向写回',
    shortLabel: '实网写回',
    summary: '自动调用草料 OpenAPI V2 实时回写审批/工单/活码（未配 Key 时可自动降级演练）'
  },
  offline_hold: {
    label: '等保脱机暂存',
    shortLabel: '脱机暂存',
    summary: '切断外网写回通道，所有院内变更安全暂存本地队列，恢复网络后一键补推'
  }
};

export const WRITEBACK_CHANNEL_LABEL: Record<'record_add' | 'subcode_edit' | 'dual', string> = {
  record_add: '动态表单记录 (record/addRecord)',
  subcode_edit: '活码属性更新 (qrcodeChildren/edit)',
  dual: '双通道联动 (属性更新 + 变更流水)'
};

export function emitCaoliaoWritebackUpdated(): void {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(CAOLIAO_WRITEBACK_UPDATED_EVENT));
  }
}

export async function fetchBidirectionalOverview(): Promise<CaoliaoBidirectionalOverview> {
  const res = await fetch('/api/caoliao/v2/bidirectional/overview');
  const json = await res.json();
  if (!res.ok || !json.success) {
    throw new Error(json.error || '加载草料双向中枢概览失败');
  }
  return json.data as CaoliaoBidirectionalOverview;
}

export async function fetchOpenApiCapabilities(force = false): Promise<CaoliaoOpenApiCapabilitySnapshot> {
  const res = await fetch(`/api/caoliao/v2/bidirectional/capabilities${force ? '?force=1' : ''}`);
  const json = await res.json();
  if (!res.ok || !json.success) {
    throw new Error(json.error || '探测草料 OpenAPI V2 能力失败');
  }
  return json.data as CaoliaoOpenApiCapabilitySnapshot;
}

export async function saveBidirectionalConfig(payload: {
  writebackPolicy?: Partial<CaoliaoWritebackPolicy>;
  scenarioRoutes?: CaoliaoScenarioRouteConfig[];
}): Promise<{ policy: CaoliaoWritebackPolicy; scenarioRoutes: CaoliaoScenarioRouteConfig[]; message?: string }> {
  const res = await fetch('/api/caoliao/v2/bidirectional/config', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload)
  });
  const json = await res.json();
  if (!res.ok || !json.success) {
    throw new Error(json.error || '保存双向写回策略失败');
  }
  emitCaoliaoWritebackUpdated();
  return {
    policy: json.data.policy,
    scenarioRoutes: json.data.scenarioRoutes,
    message: json.message
  };
}

export async function fetchWritebackQueue(params?: {
  scenario?: string;
  status?: string;
  keyword?: string;
  businessEntityId?: string;
  equipmentId?: string;
  codeId?: string;
  limit?: number;
}): Promise<CaoliaoWritebackTask[]> {
  const search = new URLSearchParams();
  if (params?.scenario && params.scenario !== 'all') search.set('scenario', params.scenario);
  if (params?.status && params.status !== 'all') search.set('status', params.status);
  if (params?.keyword) search.set('keyword', params.keyword);
  if (params?.businessEntityId) search.set('businessEntityId', params.businessEntityId);
  if (params?.equipmentId) search.set('equipmentId', params.equipmentId);
  if (params?.codeId) search.set('codeId', params.codeId);
  if (params?.limit) search.set('limit', String(params.limit));

  const queryStr = search.toString();
  const res = await fetch(`/api/caoliao/v2/bidirectional/queue${queryStr ? `?${queryStr}` : ''}`);
  const json = await res.json();
  if (!res.ok || !json.success) {
    throw new Error(json.error || '查询写回任务队列失败');
  }
  return Array.isArray(json.data) ? (json.data as CaoliaoWritebackTask[]) : [];
}

export async function fetchEntitySyncReceipt(params: {
  businessEntityId?: string;
  equipmentId?: string;
  codeId?: string;
}): Promise<CaoliaoSyncReceiptSummary> {
  const tasks = await fetchWritebackQueue({
    businessEntityId: params.businessEntityId,
    equipmentId: params.equipmentId,
    codeId: params.codeId,
    limit: 40
  });
  const latest = tasks[0];
  const syncedNodes = tasks.filter((t) => t.status === 'succeeded' || t.status === 'dry_run').length;
  return {
    codeId: latest?.codeId || params.codeId,
    latestTaskId: latest?.taskId,
    latestStatus: latest?.status,
    latestEventLabel: latest?.eventLabel,
    latestSyncedAt: latest?.completedAt || latest?.updatedAt,
    totalSyncedNodes: syncedNodes,
    tasks
  };
}

export interface EnqueueWritebackPayload {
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
  rawFields?: Record<string, any>;
  subcodeUpdates?: Record<string, string>;
  mobilePreviewLines?: CaoliaoMobilePreviewLine[];
  operatorName?: string;
  operatorRole?: string;
  idempotencyKey?: string;
  forceMode?: CaoliaoWritebackMode;
}

export async function enqueueBidirectionalWriteback(
  payload: EnqueueWritebackPayload
): Promise<CaoliaoWritebackTask | null> {
  try {
    const res = await fetch('/api/caoliao/v2/bidirectional/enqueue', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
    const json = await res.json();
    if (!res.ok || !json.success) {
      throw new Error(json.error || '草料写回入队失败');
    }
    emitCaoliaoWritebackUpdated();
    return json.data as CaoliaoWritebackTask;
  } catch (err) {
    console.warn('[CaoliaoWritebackClient] Enqueue failed:', err);
    throw err;
  }
}

export async function enqueueBidirectionalWritebackSafe(
  payload: EnqueueWritebackPayload
): Promise<CaoliaoWritebackTask | null> {
  try {
    return await enqueueBidirectionalWriteback(payload);
  } catch {
    return null;
  }
}

export async function replayWritebackTask(
  taskId: string,
  options?: { forceMode?: CaoliaoWritebackMode; codeId?: string }
): Promise<CaoliaoWritebackTask> {
  const res = await fetch(`/api/caoliao/v2/bidirectional/replay/${encodeURIComponent(taskId)}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(options || {})
  });
  const json = await res.json();
  if (!res.ok || !json.success) {
    throw new Error(json.error || '重放写回任务失败');
  }
  emitCaoliaoWritebackUpdated();
  return json.data as CaoliaoWritebackTask;
}

export async function retryFailedWritebacks(options?: {
  includeOffline?: boolean;
  forceMode?: CaoliaoWritebackMode;
}): Promise<{
  totalAttempted: number;
  succeeded: number;
  dryRun: number;
  failed: number;
  message: string;
}> {
  const res = await fetch('/api/caoliao/v2/bidirectional/retry-failed', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(options || { includeOffline: true })
  });
  const json = await res.json();
  if (!res.ok || !json.success) {
    throw new Error(json.error || '批量重试失败');
  }
  emitCaoliaoWritebackUpdated();
  return {
    ...(json.data || { totalAttempted: 0, succeeded: 0, dryRun: 0, failed: 0 }),
    message: json.message || '批量重试已完成'
  };
}

export async function runScenarioWritebackTest(params: {
  scenario: CaoliaoWritebackScenario;
  forceMode?: 'dry_run' | 'live';
  equipmentId?: string;
}): Promise<{ task: CaoliaoWritebackTask; message: string }> {
  const res = await fetch('/api/caoliao/v2/bidirectional/test-scenario', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params)
  });
  const json = await res.json();
  if (!res.ok || !json.success) {
    throw new Error(json.error || '场景写回测试失败');
  }
  emitCaoliaoWritebackUpdated();
  return {
    task: json.data as CaoliaoWritebackTask,
    message: json.message || '测试任务已执行'
  };
}

export async function fetchCaoliaoTemplateSchema(templateId: string): Promise<any> {
  const res = await fetch(`/api/caoliao/v2/template-schema/${encodeURIComponent(templateId)}`);
  const json = await res.json();
  if (!res.ok || !json.success) {
    throw new Error(json.error || '获取草料模板字段 Schema 失败');
  }
  return json.data;
}
