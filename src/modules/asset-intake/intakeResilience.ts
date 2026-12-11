import { useCallback, useEffect, useRef, useState } from 'react';
import type {
  MedicalEquipment,
  NonMedicalCertType,
  NonMedicalSubCategory,
  TerminalDeviceType,
  TerminalStatus
} from '../../types';
import type { BatchIntakeUnitRow } from '../../utils/batchIntakeHelpers';
import type { EquipmentIntakeDomain } from './domainRegistry';
import type {
  EquipmentBatchIntakeSubmitPayload,
  TerminalBatchIntakeSubmitPayload
} from '../../components/EquipmentIntakeWorkspace';
import type { PendingVisualBindingPhoto } from '../../types/visualRecognitionTypes';
import type { NameplateApplyPayload } from '../../components/visual_recognition/NameplateVisualIntakePanel';

const DRAFT_STORAGE_PREFIX = 'wlrmyy:asset-intake:draft:v1:';
const OFFLINE_QUEUE_STORAGE_KEY = 'wlrmyy:asset-intake:offline-queue:v1';

export const INTAKE_DRAFT_VERSION = 1;
export const INTAKE_DRAFT_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 天自动过期清理
export const OFFLINE_QUEUE_TTL_MS = 14 * 24 * 60 * 60 * 1000; // 14 天待补传保留期
const MAX_LOCAL_PHOTO_CHARS = 900_000; // 单草稿/单队列项本地图片安全上限，避免撑爆 localStorage

export interface AssetIntakeDraftSnapshot {
  version: number;
  domain: EquipmentIntakeDomain;
  savedAt: number;
  intakeMode: 'single' | 'batch';
  intakeBatchNo: string;
  inboundDate: string;
  assetPrefix: string;
  assetStartSeq: number;
  batchQuantityInput: number;
  sharedSpec: Partial<MedicalEquipment>;
  unitRows: BatchIntakeUnitRow[];
  manualOverrides: Record<string, boolean>;
  manufactureSourceTag: string;
  ocrFilledFields: Record<string, boolean>;
  showOptionalDetails: boolean;
  applyVisualsToAllUnits: boolean;
  nonMedical: {
    subCat: NonMedicalSubCategory;
    manualSubCat: boolean;
    certType: NonMedicalCertType;
    certNo: string;
    nextMaintDate: string;
    specialTag: string;
  };
  terminal: {
    type: TerminalDeviceType;
    manualType: boolean;
    status: TerminalStatus;
    hostLevel: string;
    displayInterface: string;
    cpuSpec: string;
    osVersion: string;
    networkZone: string;
    notes: string;
  };
  pendingVisualBindings?: {
    photos: PendingVisualBindingPhoto[];
    profilePatch?: NameplateApplyPayload['profilePatch'];
  } | null;
}

export type OfflineIntakeQueueItem =
  | {
      id: string;
      kind: 'equipment';
      domain: 'medical' | 'non_medical';
      intakeBatchNo: string;
      summaryTitle: string;
      itemCount: number;
      queuedAt: number;
      retryCount: number;
      lastError?: string;
      strippedPhotosCount?: number;
      payload: EquipmentBatchIntakeSubmitPayload;
    }
  | {
      id: string;
      kind: 'terminal';
      domain: 'terminal';
      intakeBatchNo: string;
      summaryTitle: string;
      itemCount: number;
      queuedAt: number;
      retryCount: number;
      lastError?: string;
      strippedPhotosCount?: number;
      payload: TerminalBatchIntakeSubmitPayload;
    };

export class IntakeNetworkFallbackError extends Error {
  readonly isNetworkFailure = true;
  readonly statusCode?: number;

  constructor(message: string, statusCode?: number) {
    super(message);
    this.name = 'IntakeNetworkFallbackError';
    this.statusCode = statusCode;
  }
}

export function isNetworkOrTimeoutError(err: unknown): boolean {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return true;
  }
  if (!err) return false;
  if (err instanceof IntakeNetworkFallbackError) {
    return true;
  }
  if (typeof err === 'object' && (err as { isNetworkFailure?: boolean }).isNetworkFailure) {
    return true;
  }
  const name = err instanceof Error ? err.name : '';
  const msg = (err instanceof Error ? err.message : String(err)).toLowerCase();
  if (name === 'AbortError' || name === 'TimeoutError') return true;
  if (
    msg.includes('failed to fetch') ||
    msg.includes('networkerror') ||
    msg.includes('network request failed') ||
    msg.includes('load failed') ||
    msg.includes('err_internet_disconnected') ||
    msg.includes('err_network') ||
    msg.includes('timeout') ||
    msg.includes('超时') ||
    msg.includes('断网') ||
    msg.includes('网络异常') ||
    msg.includes('http 502') ||
    msg.includes('http 503') ||
    msg.includes('http 504') ||
    msg.includes('http 408')
  ) {
    return true;
  }
  return false;
}

export interface FetchRetryOptions {
  timeoutMs?: number;
  maxRetries?: number;
  retryDelayMs?: number;
  idempotencyKey?: string;
}

/**
 * 弱网韧性请求：支持 AbortController 超时中断 + 仅对断网/超时/502/503/504 执行幂等重试
 */
export async function fetchWithTimeoutAndRetry(
  url: string,
  init: RequestInit,
  options: FetchRetryOptions = {}
): Promise<Response> {
  const { timeoutMs = 15000, maxRetries = 1, retryDelayMs = 1200, idempotencyKey } = options;

  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    throw new IntakeNetworkFallbackError('当前网络已断开，无法连接服务器');
  }

  let lastError: unknown = null;

  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const headers = new Headers(init.headers || {});
      if (idempotencyKey && !headers.has('X-Idempotency-Key')) {
        headers.set('X-Idempotency-Key', idempotencyKey);
      }

      const res = await fetch(url, {
        ...init,
        headers,
        signal: controller.signal
      });
      clearTimeout(timer);

      // 仅对网关/瞬时拥塞状态码执行重试，4xx 业务/权限校验错误立即返回
      if ([408, 502, 503, 504].includes(res.status)) {
        lastError = new IntakeNetworkFallbackError(`服务响应超时或网关繁忙 (HTTP ${res.status})`, res.status);
        if (attempt < maxRetries) {
          await new Promise(resolve => setTimeout(resolve, retryDelayMs * (attempt + 1)));
          continue;
        }
        throw lastError;
      }

      return res;
    } catch (err) {
      clearTimeout(timer);
      if (err instanceof IntakeNetworkFallbackError) {
        lastError = err;
      } else if (err instanceof Error && err.name === 'AbortError') {
        lastError = new IntakeNetworkFallbackError(`网络请求超时（超过 ${Math.round(timeoutMs / 1000)} 秒）`);
      } else if (isNetworkOrTimeoutError(err)) {
        lastError = new IntakeNetworkFallbackError('网络连接中断或信号极弱，暂无法送达服务器');
      } else {
        throw err;
      }

      if (attempt < maxRetries) {
        await new Promise(resolve => setTimeout(resolve, retryDelayMs * (attempt + 1)));
        continue;
      }
      throw lastError;
    }
  }

  throw lastError instanceof Error
    ? lastError
    : new IntakeNetworkFallbackError('弱网提交失败，已触发本地兜底保护');
}

function getDraftStorageKey(domain: EquipmentIntakeDomain): string {
  return `${DRAFT_STORAGE_PREFIX}${domain}`;
}

function isStorageAvailable(): boolean {
  try {
    return typeof window !== 'undefined' && typeof window.localStorage !== 'undefined';
  } catch {
    return false;
  }
}

export function hasMeaningfulIntakeDraft(draft: Omit<AssetIntakeDraftSnapshot, 'version' | 'savedAt'>): boolean {
  const s = draft.sharedSpec;
  if (
    s.name?.trim() ||
    s.model?.trim() ||
    s.manufacturer?.trim() ||
    s.registrationNo?.trim() ||
    s.contractNo?.trim() ||
    s.usageLocation?.trim() ||
    Number(s.purchasePrice || 0) > 0
  ) {
    return true;
  }
  if (draft.unitRows.length > 1) return true;
  if (
    draft.unitRows.some(
      r => r.sn?.trim() || r.ipAddress?.trim() || r.hostname?.trim() || r.codeId?.trim() || Number(r.purchasePrice || 0) > 0
    )
  ) {
    return true;
  }
  if (draft.pendingVisualBindings && draft.pendingVisualBindings.photos.length > 0) return true;
  if (draft.domain === 'non_medical' && (draft.nonMedical.certNo.trim() || draft.nonMedical.specialTag.trim())) {
    return true;
  }
  if (draft.domain === 'terminal' && (draft.terminal.cpuSpec.trim() || draft.terminal.notes.trim())) {
    return true;
  }
  return false;
}

function stripHeavyMediaFromDraft(snapshot: AssetIntakeDraftSnapshot): AssetIntakeDraftSnapshot {
  const { imageUrl: _ignoredImageUrl, ...lightSpec } = snapshot.sharedSpec;
  return {
    ...snapshot,
    sharedSpec: lightSpec,
    pendingVisualBindings: snapshot.pendingVisualBindings
      ? {
          photos: [],
          profilePatch: snapshot.pendingVisualBindings.profilePatch
        }
      : null
  };
}

export function saveIntakeDraft(
  draft: Omit<AssetIntakeDraftSnapshot, 'version' | 'savedAt'>
): { ok: boolean; trimmedMedia?: boolean; savedAt: number } {
  const savedAt = Date.now();
  if (!isStorageAvailable()) return { ok: false, savedAt };

  const fullSnapshot: AssetIntakeDraftSnapshot = {
    ...draft,
    version: INTAKE_DRAFT_VERSION,
    savedAt
  };

  const key = getDraftStorageKey(draft.domain);
  const photoChars = (fullSnapshot.pendingVisualBindings?.photos || []).reduce(
    (sum, p) => sum + (p.imageDataUrl?.length || 0),
    0
  );

  // 若图片数据体积过大，优先裁剪大图保核心表单数据，避免触碰浏览器配额限制
  if (photoChars > MAX_LOCAL_PHOTO_CHARS) {
    try {
      window.localStorage.setItem(key, JSON.stringify(stripHeavyMediaFromDraft(fullSnapshot)));
      return { ok: true, trimmedMedia: true, savedAt };
    } catch {
      return { ok: false, savedAt };
    }
  }

  try {
    window.localStorage.setItem(key, JSON.stringify(fullSnapshot));
    return { ok: true, savedAt };
  } catch {
    // QuotaExceededError 兜底：移除大图后二次写入，确保所有手工录入与明细字段绝不丢失
    try {
      window.localStorage.setItem(key, JSON.stringify(stripHeavyMediaFromDraft(fullSnapshot)));
      return { ok: true, trimmedMedia: true, savedAt };
    } catch {
      return { ok: false, savedAt };
    }
  }
}

export function loadIntakeDraft(domain: EquipmentIntakeDomain): AssetIntakeDraftSnapshot | null {
  if (!isStorageAvailable()) return null;
  const key = getDraftStorageKey(domain);
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as AssetIntakeDraftSnapshot;
    if (
      !parsed ||
      parsed.version !== INTAKE_DRAFT_VERSION ||
      parsed.domain !== domain ||
      typeof parsed.savedAt !== 'number'
    ) {
      window.localStorage.removeItem(key);
      return null;
    }
    if (Date.now() - parsed.savedAt > INTAKE_DRAFT_TTL_MS) {
      window.localStorage.removeItem(key);
      return null;
    }
    if (!hasMeaningfulIntakeDraft(parsed)) {
      window.localStorage.removeItem(key);
      return null;
    }
    return parsed;
  } catch {
    try {
      window.localStorage.removeItem(key);
    } catch {
      // ignore
    }
    return null;
  }
}

export function clearIntakeDraft(domain: EquipmentIntakeDomain): void {
  if (!isStorageAvailable()) return;
  try {
    window.localStorage.removeItem(getDraftStorageKey(domain));
  } catch {
    // ignore
  }
}

/**
 * 生命周期巡检：自动清理已过期或损坏的入库草稿与超时队列项
 */
export function purgeExpiredIntakeStorage(): void {
  if (!isStorageAvailable()) return;
  const now = Date.now();
  const domains: EquipmentIntakeDomain[] = ['medical', 'non_medical', 'terminal'];
  for (const dom of domains) {
    const key = getDraftStorageKey(dom);
    try {
      const raw = window.localStorage.getItem(key);
      if (!raw) continue;
      const parsed = JSON.parse(raw) as Partial<AssetIntakeDraftSnapshot>;
      if (
        !parsed ||
        parsed.version !== INTAKE_DRAFT_VERSION ||
        typeof parsed.savedAt !== 'number' ||
        now - parsed.savedAt > INTAKE_DRAFT_TTL_MS
      ) {
        window.localStorage.removeItem(key);
      }
    } catch {
      try {
        window.localStorage.removeItem(key);
      } catch {
        // ignore
      }
    }
  }

  // 同时巡检离线补传队列
  const queue = listOfflineIntakeQueue();
  const validQueue = queue.filter(item => now - item.queuedAt <= OFFLINE_QUEUE_TTL_MS);
  if (validQueue.length !== queue.length) {
    persistOfflineQueue(validQueue);
  }
}

function persistOfflineQueue(items: OfflineIntakeQueueItem[]): boolean {
  if (!isStorageAvailable()) return false;
  try {
    if (items.length === 0) {
      window.localStorage.removeItem(OFFLINE_QUEUE_STORAGE_KEY);
    } else {
      window.localStorage.setItem(OFFLINE_QUEUE_STORAGE_KEY, JSON.stringify(items));
    }
    return true;
  } catch {
    return false;
  }
}

export function listOfflineIntakeQueue(): OfflineIntakeQueueItem[] {
  if (!isStorageAvailable()) return [];
  try {
    const raw = window.localStorage.getItem(OFFLINE_QUEUE_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) {
      window.localStorage.removeItem(OFFLINE_QUEUE_STORAGE_KEY);
      return [];
    }
    return parsed.filter(
      (item): item is OfflineIntakeQueueItem =>
        Boolean(item && typeof item.id === 'string' && typeof item.queuedAt === 'number' && item.payload)
    );
  } catch {
    try {
      window.localStorage.removeItem(OFFLINE_QUEUE_STORAGE_KEY);
    } catch {
      // ignore
    }
    return [];
  }
}

export function enqueueOfflineIntake(
  entry:
    | {
        kind: 'equipment';
        payload: EquipmentBatchIntakeSubmitPayload;
        lastError?: string;
      }
    | {
        kind: 'terminal';
        payload: TerminalBatchIntakeSubmitPayload;
        lastError?: string;
      }
): { item: OfflineIntakeQueueItem; saved: boolean } {
  const existing = listOfflineIntakeQueue();
  const firstItem = entry.payload.items[0];
  const summaryTitle =
    (firstItem?.name || '').trim() ||
    (entry.kind === 'terminal' ? '院内信息终端' : '未命名设备');

  // 防止同一批次号重复入队：若已存在同批次则原地更新
  const existingIdx = existing.findIndex(
    q => q.intakeBatchNo === entry.payload.intakeBatchNo && q.kind === entry.kind
  );
  const id =
    existingIdx >= 0
      ? existing[existingIdx].id
      : `OFFQ-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;

  let strippedPhotosCount = 0;
  let item: OfflineIntakeQueueItem;

  if (entry.kind === 'equipment') {
    const photoChars = (entry.payload.visualBindings?.photos || []).reduce(
      (sum, p) => sum + (p.imageDataUrl?.length || 0),
      0
    );
    let safePayload = entry.payload;
    if (photoChars > MAX_LOCAL_PHOTO_CHARS && entry.payload.visualBindings) {
      strippedPhotosCount = entry.payload.visualBindings.photos.length;
      safePayload = {
        ...entry.payload,
        items: entry.payload.items.map(({ imageUrl: _img, ...rest }) => rest),
        visualBindings: undefined
      };
    }
    item = {
      id,
      kind: 'equipment',
      domain: entry.payload.domain,
      intakeBatchNo: entry.payload.intakeBatchNo,
      summaryTitle,
      itemCount: entry.payload.items.length,
      queuedAt: Date.now(),
      retryCount: existingIdx >= 0 ? existing[existingIdx].retryCount + 1 : 0,
      lastError: entry.lastError,
      strippedPhotosCount: strippedPhotosCount || undefined,
      payload: safePayload
    };
  } else {
    item = {
      id,
      kind: 'terminal',
      domain: 'terminal',
      intakeBatchNo: entry.payload.intakeBatchNo,
      summaryTitle,
      itemCount: entry.payload.items.length,
      queuedAt: Date.now(),
      retryCount: existingIdx >= 0 ? existing[existingIdx].retryCount + 1 : 0,
      lastError: entry.lastError,
      payload: entry.payload
    };
  }

  const nextQueue =
    existingIdx >= 0
      ? existing.map((q, idx) => (idx === existingIdx ? item : q))
      : [item, ...existing];

  let saved = persistOfflineQueue(nextQueue);
  if (!saved && item.kind === 'equipment' && item.payload.visualBindings?.photos.length) {
    // 浏览器配额紧张时自动裁掉大体积照片保底结构化入库数据
    const fallbackItem: OfflineIntakeQueueItem = {
      ...item,
      strippedPhotosCount: item.payload.visualBindings.photos.length,
      payload: {
        ...item.payload,
        items: item.payload.items.map(({ imageUrl: _img, ...rest }) => rest),
        visualBindings: undefined
      }
    };
    const trimmedQueue =
      existingIdx >= 0
        ? existing.map((q, idx) => (idx === existingIdx ? fallbackItem : q))
        : [fallbackItem, ...existing];
    saved = persistOfflineQueue(trimmedQueue);
    return { item: fallbackItem, saved };
  }

  return { item, saved };
}

export function removeOfflineIntakeItem(id: string): OfflineIntakeQueueItem[] {
  const next = listOfflineIntakeQueue().filter(item => item.id !== id);
  persistOfflineQueue(next);
  return next;
}

export function updateOfflineIntakeError(id: string, errorMessage: string): OfflineIntakeQueueItem[] {
  const next = listOfflineIntakeQueue().map(item =>
    item.id === id
      ? {
          ...item,
          retryCount: item.retryCount + 1,
          lastError: errorMessage
        }
      : item
  );
  persistOfflineQueue(next);
  return next;
}

export function formatShortClock(ts: number): string {
  try {
    const d = new Date(ts);
    const hh = String(d.getHours()).padStart(2, '0');
    const mm = String(d.getMinutes()).padStart(2, '0');
    return `${hh}:${mm}`;
  } catch {
    return '';
  }
}

export interface UseDebouncedIntakeDraftOptions {
  snapshot: Omit<AssetIntakeDraftSnapshot, 'version' | 'savedAt'>;
  debounceMs?: number;
  paused?: boolean; // 当存在未决恢复草稿提示时暂停自动覆盖
  suppressFlush?: boolean; // 正在提交入库时禁止卸载刷盘覆盖已清理草稿
}

/**
 * 防抖监听 + 本地存储 + 生命周期清理 Hook
 * - 输入变更经 debounceMs 防抖后写入 localStorage
 * - 页面隐藏/刷新/卸载时立即 flush 未落盘草稿（若已显式清空或正在提交则跳过）
 * - 组件销毁时清理所有定时器与事件监听器
 */
export function useDebouncedIntakeDraft({
  snapshot,
  debounceMs = 600,
  paused = false,
  suppressFlush = false
}: UseDebouncedIntakeDraftOptions) {
  const [lastSavedAt, setLastSavedAt] = useState<number | null>(null);
  const [trimmedMedia, setTrimmedMedia] = useState(false);

  const latestSnapshotRef = useRef(snapshot);
  const pausedRef = useRef(paused);
  const suppressFlushPropRef = useRef(suppressFlush);
  const suppressFlushRef = useRef(false);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastSignatureRef = useRef<string>('');
  const isFirstRenderRef = useRef(true);

  latestSnapshotRef.current = snapshot;
  pausedRef.current = paused;
  suppressFlushPropRef.current = suppressFlush;

  const commitDraftNow = useCallback((target: Omit<AssetIntakeDraftSnapshot, 'version' | 'savedAt'>) => {
    if (pausedRef.current || suppressFlushPropRef.current || suppressFlushRef.current) return;
    if (!hasMeaningfulIntakeDraft(target)) return;
    const res = saveIntakeDraft(target);
    if (res.ok) {
      setLastSavedAt(res.savedAt);
      setTrimmedMedia(Boolean(res.trimmedMedia));
    }
  }, []);

  const clearCurrentDraft = useCallback((domain?: EquipmentIntakeDomain) => {
    if (timerRef.current) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    suppressFlushRef.current = true;
    clearIntakeDraft(domain || latestSnapshotRef.current.domain);
    setLastSavedAt(null);
    setTrimmedMedia(false);
    lastSignatureRef.current = '';
  }, []);

  // 防抖监听表单快照变更
  useEffect(() => {
    if (paused || suppressFlush) return;

    // 首次挂载不触发自动落盘，避免初始默认字段误写草稿
    if (isFirstRenderRef.current) {
      isFirstRenderRef.current = false;
      return;
    }

    // 任意有效新编辑解除「已清空/已提交」静默锁
    const meaningful = hasMeaningfulIntakeDraft(snapshot);
    if (!meaningful) {
      return;
    }

    const sig = JSON.stringify({
      d: snapshot.domain,
      m: snapshot.intakeMode,
      b: snapshot.intakeBatchNo,
      i: snapshot.inboundDate,
      p: snapshot.assetPrefix,
      s: snapshot.assetStartSeq,
      sp: snapshot.sharedSpec,
      r: snapshot.unitRows,
      nm: snapshot.nonMedical,
      tm: snapshot.terminal,
      vp: snapshot.pendingVisualBindings?.photos.length || 0
    });

    if (sig === lastSignatureRef.current) {
      return;
    }
    lastSignatureRef.current = sig;
    suppressFlushRef.current = false;

    if (timerRef.current) {
      clearTimeout(timerRef.current);
    }

    timerRef.current = setTimeout(() => {
      timerRef.current = null;
      commitDraftNow(latestSnapshotRef.current);
    }, debounceMs);

    return () => {
      if (timerRef.current) {
        clearTimeout(timerRef.current);
        timerRef.current = null;
      }
    };
  }, [snapshot, debounceMs, paused, suppressFlush, commitDraftNow]);

  // 生命周期兜底：页面切后台 / 关闭刷新 / 组件卸载前立即刷盘并清理监听器与计时器
  useEffect(() => {
    const flushPendingIfNeeded = () => {
      if (timerRef.current) {
        clearTimeout(timerRef.current);
        timerRef.current = null;
      }
      if (
        !pausedRef.current &&
        !suppressFlushPropRef.current &&
        !suppressFlushRef.current &&
        hasMeaningfulIntakeDraft(latestSnapshotRef.current)
      ) {
        saveIntakeDraft(latestSnapshotRef.current);
      }
    };

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        flushPendingIfNeeded();
      }
    };

    window.addEventListener('beforeunload', flushPendingIfNeeded);
    window.addEventListener('pagehide', flushPendingIfNeeded);
    document.addEventListener('visibilitychange', handleVisibilityChange);

    return () => {
      flushPendingIfNeeded();
      window.removeEventListener('beforeunload', flushPendingIfNeeded);
      window.removeEventListener('pagehide', flushPendingIfNeeded);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, []);

  return {
    lastSavedAt,
    trimmedMedia,
    clearCurrentDraft,
    flushDraftNow: () => commitDraftNow(latestSnapshotRef.current)
  };
}
