import type { ActiveTab, MedicalEquipment, TerminalAssetRecord } from '../../types';
import type {
  EquipmentBatchIntakeSubmitPayload,
  TerminalBatchIntakeSubmitPayload
} from '../../components/EquipmentIntakeWorkspace';
import { parseApiJsonResponse } from '../../utils/safeApiJson';
import { getIntakeDomainConfig } from './domainRegistry';
import { clearIntakeDraft, fetchWithTimeoutAndRetry } from './intakeResilience';

export type IntakeToastType = 'success' | 'warning' | 'info';

export interface EquipmentBatchIntakeHooks {
  onToast: (message: string, type?: IntakeToastType) => void;
  onEquipmentCreated: (createdItems: MedicalEquipment[]) => void;
  onEquipmentUpdated: (updatedItems: MedicalEquipment[]) => void;
  onBindVisualReferences?: (
    equipmentId: string,
    photos: NonNullable<EquipmentBatchIntakeSubmitPayload['visualBindings']>['photos'],
    profilePatch?: NonNullable<EquipmentBatchIntakeSubmitPayload['visualBindings']>['profilePatch']
  ) => Promise<void>;
  onNavigateAfterSubmit: (targetTab: ActiveTab) => void;
  onOpenPrintModal: (items: MedicalEquipment[], domain: 'medical' | 'non_medical') => void;
}

export interface TerminalBatchIntakeHooks {
  onToast: (message: string, type?: IntakeToastType) => void;
  onNavigateAfterSubmit: (targetTab: ActiveTab) => void;
  onOpenTerminalPrintModal: (terminals: TerminalAssetRecord[]) => void;
}

/**
 * 统一医疗/非医资产批量入库提交服务（建档 -> 视觉参考图绑定 -> 可选草料批量生码 -> 拉起标牌打印中心）
 */
export async function submitEquipmentBatchIntake(
  payload: EquipmentBatchIntakeSubmitPayload,
  hooks: EquipmentBatchIntakeHooks
): Promise<MedicalEquipment[]> {
  const domainCfg = getIntakeDomainConfig(payload.domain);

  const res = await fetchWithTimeoutAndRetry(
    domainCfg.intakeEndpoint,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        items: payload.items,
        intakeBatchNo: payload.intakeBatchNo
      })
    },
    {
      timeoutMs: 15000,
      maxRetries: 1,
      retryDelayMs: 1200,
      idempotencyKey: `eq-intake-${payload.intakeBatchNo}`
    }
  );

  const json = await parseApiJsonResponse<{
    success?: boolean;
    error?: string;
    count?: number;
    intakeBatchNo?: string;
    createdItems?: MedicalEquipment[];
  }>(res);

  if (!res.ok || !json.success || !Array.isArray(json.createdItems) || json.createdItems.length === 0) {
    const msg = json.error || `批量入库建档失败 (HTTP ${res.status})`;
    hooks.onToast(msg, 'warning');
    throw new Error(msg);
  }

  const createdItems = json.createdItems;
  const batchCode = json.intakeBatchNo || payload.intakeBatchNo;
  clearIntakeDraft(payload.domain);
  hooks.onEquipmentCreated(createdItems);

  // 绑定外观/铭牌参考图（支持同步绑定至本批次全部设备或仅首台）
  if (
    hooks.onBindVisualReferences &&
    payload.visualBindings &&
    payload.visualBindings.photos.length > 0
  ) {
    const targetDevices = payload.visualBindings.applyToAllUnits
      ? createdItems
      : [createdItems[0]];
    const CHUNK_SIZE = 5;
    for (let idx = 0; idx < targetDevices.length; idx += CHUNK_SIZE) {
      const chunk = targetDevices.slice(idx, idx + CHUNK_SIZE);
      await Promise.all(
        chunk.map((dev) =>
          hooks
            .onBindVisualReferences!(
              dev.id,
              payload.visualBindings!.photos,
              payload.visualBindings!.profilePatch
            )
            .catch(() => {})
        )
      );
    }
  }

  hooks.onNavigateAfterSubmit(domainCfg.ledgerTab);

  if (payload.autoMintAndPrint) {
    hooks.onToast(
      `批次 ${batchCode} 共 ${createdItems.length} 台${domainCfg.entityLabel}已入库，正在调用草料 OpenAPI V2 批量生码...`,
      'info'
    );
    try {
      const mintRes = await fetchWithTimeoutAndRetry(
        domainCfg.caoliaoMintEndpoint,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            [domainCfg.caoliaoMintPayloadKey]: createdItems.map((d) => d.id),
            templateId: domainCfg.caoliaoTemplateId
          })
        },
        { timeoutMs: 15000, maxRetries: 1, retryDelayMs: 1000 }
      );
      const mintJson = await parseApiJsonResponse<{
        success?: boolean;
        error?: string;
        data?: { updatedEquipments?: MedicalEquipment[] };
      }>(mintRes);

      if (
        mintRes.ok &&
        mintJson.success &&
        Array.isArray(mintJson.data?.updatedEquipments) &&
        mintJson.data.updatedEquipments.length > 0
      ) {
        const mintedById = new Map(
          mintJson.data.updatedEquipments.map((item) => [item.id, item])
        );
        const mergedDevices = createdItems.map((item) => mintedById.get(item.id) || item);
        hooks.onEquipmentUpdated(mintJson.data.updatedEquipments);
        hooks.onToast(
          `批次 ${batchCode} 共 ${createdItems.length} 台${domainCfg.entityLabel}建档并批量生码成功（已生码 ${mintJson.data.updatedEquipments.length} 台），已打开连续打印窗口。`,
          'success'
        );
        hooks.onOpenPrintModal(mergedDevices, payload.domain);
      } else {
        hooks.onToast(
          mintJson.error ||
            `批次 ${batchCode} 共 ${createdItems.length} 台${domainCfg.entityLabel}已建档，但草料云端生码未完成，可在打印窗口一键补生码。`,
          'warning'
        );
        hooks.onOpenPrintModal(createdItems, payload.domain);
      }
    } catch {
      hooks.onToast(
        `批次 ${batchCode} 共 ${createdItems.length} 台${domainCfg.entityLabel}已建档，草料云端生码请求异常，可在打印窗口一键补生码。`,
        'warning'
      );
      hooks.onOpenPrintModal(createdItems, payload.domain);
    }
  } else {
    hooks.onToast(
      `入库成功：批次 ${batchCode} 共 ${createdItems.length} 台${domainCfg.entityLabel}已写入${domainCfg.ledgerLabel}`,
      'success'
    );
  }

  return createdItems;
}

/**
 * 统一电脑及 PDA 终端批量入库提交服务（建档 -> 可选草料终端生码 -> 拉起标牌打印中心）
 */
export async function submitTerminalBatchIntake(
  payload: TerminalBatchIntakeSubmitPayload,
  hooks: TerminalBatchIntakeHooks
): Promise<TerminalAssetRecord[]> {
  const domainCfg = getIntakeDomainConfig('terminal');

  const res = await fetchWithTimeoutAndRetry(
    domainCfg.intakeEndpoint,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        items: payload.items,
        intakeBatchNo: payload.intakeBatchNo
      })
    },
    {
      timeoutMs: 15000,
      maxRetries: 1,
      retryDelayMs: 1200,
      idempotencyKey: `tm-intake-${payload.intakeBatchNo}`
    }
  );

  const json = await parseApiJsonResponse<{
    success?: boolean;
    error?: string;
    count?: number;
    intakeBatchNo?: string;
    createdItems?: TerminalAssetRecord[];
  }>(res);

  if (!res.ok || !json.success || !Array.isArray(json.createdItems) || json.createdItems.length === 0) {
    const msg = json.error || `批量终端入库建档失败 (HTTP ${res.status})`;
    hooks.onToast(msg, 'warning');
    throw new Error(msg);
  }

  const createdItems = json.createdItems;
  const batchCode = json.intakeBatchNo || payload.intakeBatchNo;
  clearIntakeDraft('terminal');
  hooks.onNavigateAfterSubmit(domainCfg.ledgerTab);

  if (payload.autoMintAndPrint) {
    hooks.onToast(
      `批次 ${batchCode} 共 ${createdItems.length} 台终端已入库，正在调用草料「电脑及终端」模板批量生码...`,
      'info'
    );
    try {
      const mintRes = await fetchWithTimeoutAndRetry(
        domainCfg.caoliaoMintEndpoint,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            [domainCfg.caoliaoMintPayloadKey]: createdItems.map((t) => t.id),
            templateId: domainCfg.caoliaoTemplateId
          })
        },
        { timeoutMs: 15000, maxRetries: 1, retryDelayMs: 1000 }
      );
      const mintJson = await parseApiJsonResponse<{
        success?: boolean;
        error?: string;
        data?: { updatedTerminals?: TerminalAssetRecord[] };
      }>(mintRes);

      if (
        mintRes.ok &&
        mintJson.success &&
        Array.isArray(mintJson.data?.updatedTerminals) &&
        mintJson.data.updatedTerminals.length > 0
      ) {
        const mintedById = new Map(
          mintJson.data.updatedTerminals.map((item) => [item.id, item])
        );
        const mergedTerminals = createdItems.map((item) => mintedById.get(item.id) || item);
        hooks.onToast(
          `批次 ${batchCode} 共 ${createdItems.length} 台终端建档并批量生码成功（已生码 ${mintJson.data.updatedTerminals.length} 台），已打开连续标牌打印窗口。`,
          'success'
        );
        hooks.onOpenTerminalPrintModal(mergedTerminals);
      } else {
        hooks.onToast(
          mintJson.error ||
            `批次 ${batchCode} 共 ${createdItems.length} 台终端已建档，但草料云端生码未完成，可在打印窗口一键补生码。`,
          'warning'
        );
        hooks.onOpenTerminalPrintModal(createdItems);
      }
    } catch {
      hooks.onToast(
        `批次 ${batchCode} 共 ${createdItems.length} 台终端已建档，草料云端生码请求异常，可在打印窗口一键补生码。`,
        'warning'
      );
      hooks.onOpenTerminalPrintModal(createdItems);
    }
  } else {
    hooks.onToast(
      `入库成功：批次 ${batchCode} 共 ${createdItems.length} 台终端已写入${domainCfg.ledgerLabel}`,
      'success'
    );
  }

  return createdItems;
}
