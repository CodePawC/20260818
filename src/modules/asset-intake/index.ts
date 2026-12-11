export {
  EquipmentIntakeWorkspace as AssetIntakeWorkspace,
  EquipmentIntakeWorkspace
} from '../../components/EquipmentIntakeWorkspace';
export type {
  EquipmentIntakeDomain,
  EquipmentBatchIntakeSubmitPayload,
  TerminalBatchIntakeSubmitPayload
} from '../../components/EquipmentIntakeWorkspace';
export {
  ASSET_INTAKE_DOMAINS,
  ASSET_INTAKE_DOMAIN_LIST,
  getIntakeDomainConfig,
  inferTerminalTypeFromText,
  inferTerminalBrandFromText
} from './domainRegistry';
export type { AssetIntakeDomainConfig } from './domainRegistry';
export {
  submitEquipmentBatchIntake,
  submitTerminalBatchIntake
} from './intakeService';
export type {
  IntakeToastType,
  EquipmentBatchIntakeHooks,
  TerminalBatchIntakeHooks
} from './intakeService';
export {
  INTAKE_DRAFT_VERSION,
  INTAKE_DRAFT_TTL_MS,
  OFFLINE_QUEUE_TTL_MS,
  IntakeNetworkFallbackError,
  isNetworkOrTimeoutError,
  fetchWithTimeoutAndRetry,
  hasMeaningfulIntakeDraft,
  saveIntakeDraft,
  loadIntakeDraft,
  clearIntakeDraft,
  purgeExpiredIntakeStorage,
  listOfflineIntakeQueue,
  enqueueOfflineIntake,
  removeOfflineIntakeItem,
  updateOfflineIntakeError,
  formatShortClock,
  useDebouncedIntakeDraft
} from './intakeResilience';
export type {
  AssetIntakeDraftSnapshot,
  OfflineIntakeQueueItem,
  FetchRetryOptions,
  UseDebouncedIntakeDraftOptions
} from './intakeResilience';
