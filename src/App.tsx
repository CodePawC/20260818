import { VendorCollaborationOrder, VendorUserAccount } from "./types/vendorCollaborationTypes";
import { 
  getVendorCollaborationOrders, 
  saveVendorCollaborationOrders, 
  syncVendorCollaborationToPartner, 
  normalizeVendorCollaborationOrder,
  VENDOR_ACCOUNTS 
} from "./utils/vendorCollaborationData";
import "./utils/fontSizeScale";
import "./utils/userPreferences";
import React, { useState, useEffect, useMemo, useRef, Suspense } from 'react';
import { 
  MedicalEquipment, 
  RepairRecord,
  EquipmentFilterState, 
  SystemStats, 
  EquipmentStatus, 
  SortField, 
  SortOrder, 
  ColumnVisibility, 
  DEFAULT_COLUMN_VISIBILITY, 
  PartnerOrganization,
  CampusMaster,
  BuildingMaster,
  LocationRoomMaster,
  DepartmentMaster,
  StaffPersonMaster,
  NmpaCategoryMasterItem,
  AuthUser,
  OverdueFilingRecord,
  EquipmentViewMode,
  HospitalNotice
} from './types';
import { DEFAULT_NMPA_CATEGORY_MASTER } from './utils/nmpaCategoryData';
import { INITIAL_EQUIPMENT } from './mockData';
import { Sidebar, ActiveTab } from './components/Sidebar';
import { Header } from './components/Header';
import { DashboardView } from './components/DashboardView';
import { LoginPage } from './components/LoginPage';
import { SessionIdleGuard } from './components/SessionIdleGuard';
import { PersonalSettingsView } from './components/PersonalSettingsView';
import type { RepairAlertData } from './components/RepairAlertPopupModal';
import type { RepairReportDetailData } from './components/RepairReportDetailModal';
import { DEFAULT_BIOMEDICAL_ENGINEERS, buildVendorOrderFromWorkOrder, upsertVendorCollaborationOrder } from './utils/dispatchData';
import { EngineeringWorkOrder, OutsourcedDispatchMeta } from './types/dispatchTypes';
import {
  INITIAL_EMERGENCY_EQUIPMENT,
  syncEquipmentBorrowToEmergencyLoans,
  syncEquipmentReturnToEmergencyLoans,
} from './utils/emergencyReserveData';
import { ApprovalApplication } from './types/approvalTypes';
import { INITIAL_APPROVAL_APPLICATIONS } from './utils/approvalMockData';
import { HospitalProjectRecord } from './types/hospitalProjectLedgerTypes';
import { EquipmentLoanRecord } from './types';
import { CheckCircle2 } from 'lucide-react';
import { 
  HospitalOfficialReportData, 
  SEED_REPORT_546,
  SEED_REPORT_545, 
  generateReportFromEquipment, 
  generateReportFromRepair, 
  generateReportFromApproval 
} from './utils/hospitalReportGenerator';

import { getEquipmentValidityInfo } from './utils/validityUtils';
import { getEquipmentCalibrationInfo } from './utils/calibrationUtils';
import { getEquipmentHealthScore } from './utils/equipmentUtils';
import { enqueueBidirectionalWritebackSafe } from './utils/caoliaoWritebackClient';
import { parseApiJsonResponse } from './utils/safeApiJson';
import {
  submitEquipmentBatchIntake,
  submitTerminalBatchIntake,
  getIntakeDomainConfig,
  type EquipmentBatchIntakeSubmitPayload,
  type EquipmentIntakeDomain,
  type TerminalBatchIntakeSubmitPayload
} from './modules/asset-intake';
import {
  PrintCenterProvider,
  type PrintCenterContextValue,
  type PrintableAssetDomain
} from './modules/print-center';
import type { LaminarModalTab } from './components/LaminarFilterModal';
import { isNonMedicalSpecialEquipment, buildPresetOperatingRoomLaminarUnits, buildPresetLaminarTopologyRooms } from './utils/laminarFilterUtils';
import { buildDefaultNonMedicalSeedEquipment } from './utils/specialRegulatoryStore';
import { installGlobalButtonSoundListener, playUiSound } from './utils/uiSoundEffects';
import type { LaminarFilterStageKey, LaminarTopologyRoom } from './types';
import { DEFAULT_PARTNERS, findOrCreatePartnerProfile } from './utils/partnerData';
import {
  isDispatchNoticeForUser,
  hasUserReadNotice,
  playDispatchChime,
  showDesktopDispatchNotification
} from './utils/noticeUtils';
import { EngineerDispatchAlertModal } from './components/EngineerDispatchAlertModal';
import { UnifiedHubBar } from './components/UnifiedHubBar';
import { hydrateDutyRosterFromServer } from './utils/dutyRosterStore';
import { hydrateSparePartsFromServer } from './utils/sparePartsData';
import { hydrateScrapOrdersFromServer } from './utils/scrapEquipmentData';
import { hydrateMonthlyFrameworkBatchesFromServer } from './utils/monthlyFrameworkData';
import type { PendingVisualBindingPhoto } from './types/visualRecognitionTypes';
import type { NameplateApplyPayload } from './components/visual_recognition/NameplateVisualIntakePanel';
import { enrichEquipmentWithMetrologyPolicy, DEFAULT_METROLOGY_CATALOGUE } from './utils/metrologyCatalogueData';

function lazyNamed<T extends React.ComponentType<any>>(
  loader: () => Promise<Record<string, any>>,
  exportName: string
): React.LazyExoticComponent<T> {
  return React.lazy(async () => {
    try {
      const mod = await loader();
      return { default: mod[exportName] as T };
    } catch (firstErr) {
      // 网络瞬时抖动：延迟 600ms 重试一次
      await new Promise((r) => setTimeout(r, 600));
      try {
        const mod = await loader();
        return { default: mod[exportName] as T };
      } catch (secondErr) {
        // 若是版本发布/重新构建导致的旧分包哈希失效，自动刷新拉取最新入口（30秒内最多1次防止死循环）
        const errMsg = String((secondErr as any)?.message || secondErr || '').toLowerCase();
        const isChunkMismatch =
          errMsg.includes('failed to fetch dynamically imported module') ||
          errMsg.includes('importing a module script failed') ||
          errMsg.includes('loading chunk') ||
          errMsg.includes('unexpected token');
        if (isChunkMismatch) {
          try {
            const lastAt = Number(sessionStorage.getItem('medtech_chunk_reload_at') || '0');
            if (Date.now() - lastAt > 30000) {
              sessionStorage.setItem('medtech_chunk_reload_at', String(Date.now()));
              const u = new URL(window.location.href);
              u.searchParams.set('_boot_r', String(Date.now()));
              window.location.replace(u.toString());
              return new Promise<{ default: T }>(() => {});
            }
          } catch {}
        }
        throw firstErr;
      }
    }
  });
}

const VendorPortalView = lazyNamed(() => import('./components/VendorPortalView'), 'VendorPortalView');
const VendorCollaborationHospitalView = lazyNamed(() => import('./components/VendorCollaborationHospitalView'), 'VendorCollaborationHospitalView');
const StatsOverview = lazyNamed(() => import('./components/StatsOverview'), 'StatsOverview');
const EquipmentFilterBar = lazyNamed(() => import('./components/EquipmentFilterBar'), 'EquipmentFilterBar');
const EquipmentTable = lazyNamed(() => import('./components/EquipmentTable'), 'EquipmentTable');
const Pagination = lazyNamed(() => import('./components/Pagination'), 'Pagination');
const EquipmentDetailModal = lazyNamed(() => import('./components/EquipmentDetailModal'), 'EquipmentDetailModal');
const OverdueEquipmentFilingModal = lazyNamed(() => import('./components/OverdueEquipmentFilingModal'), 'OverdueEquipmentFilingModal');
const AddEquipmentModal = lazyNamed(() => import('./components/AddEquipmentModal'), 'AddEquipmentModal');
const EquipmentIntakeWorkspace = lazyNamed(() => import('./components/EquipmentIntakeWorkspace'), 'EquipmentIntakeWorkspace');
const PrintCenterPage = lazyNamed(() => import('./modules/print-center/PrintCenterPage'), 'PrintCenterPage');
const AddRepairModal = lazyNamed(() => import('./components/AddRepairModal'), 'AddRepairModal');
const StatusChangeModal = lazyNamed(() => import('./components/StatusChangeModal'), 'StatusChangeModal');
const AiDiagnosticsModal = lazyNamed(() => import('./components/AiDiagnosticsModal'), 'AiDiagnosticsModal');
const AiDimensionAnalysisModal = lazyNamed(() => import('./components/AiDimensionAnalysisModal'), 'AiDimensionAnalysisModal');
const ImportModal = lazyNamed(() => import('./components/ImportModal'), 'ImportModal');
const ExportModal = lazyNamed(() => import('./components/ExportModal'), 'ExportModal');
const BatchTransferModal = lazyNamed(() => import('./components/BatchTransferModal'), 'BatchTransferModal');
const CalibrationAgencyModal = lazyNamed(() => import('./components/CalibrationAgencyModal'), 'CalibrationAgencyModal');
const DepartmentDetailModal = lazyNamed(() => import('./components/DepartmentDetailModal'), 'DepartmentDetailModal');
const MaintenancePlansView = lazyNamed(() => import('./components/MaintenancePlansView'), 'MaintenancePlansView');
const RepairLogsView = lazyNamed(() => import('./components/RepairLogsView'), 'RepairLogsView');
const FormRecordsCenterView = lazyNamed(() => import('./components/FormRecordsCenterView'), 'FormRecordsCenterView');
const DispatchWorkOrderView = lazyNamed(() => import('./components/DispatchWorkOrderView'), 'DispatchWorkOrderView');
const DutyRosterView = lazyNamed(() => import('./components/DutyRosterView'), 'DutyRosterView');
const DepartmentTimelineView = lazyNamed(() => import('./components/DepartmentTimelineView'), 'DepartmentTimelineView');
const SparePartsWarehouseView = lazyNamed(() => import('./components/SparePartsWarehouseView'), 'SparePartsWarehouseView');
const AdverseEventReportingView = lazyNamed(() => import('./components/AdverseEventReportingView'), 'AdverseEventReportingView');
const TrackingView = lazyNamed(() => import('./components/TrackingView'), 'TrackingView');
const AnalyticsView = lazyNamed(() => import('./components/AnalyticsView'), 'AnalyticsView');
const RoiAnalyticsView = lazyNamed(() => import('./components/RoiAnalyticsView'), 'RoiAnalyticsView');
const DrgCostAuditView = lazyNamed(() => import('./components/drg/DrgCostAuditView'), 'DrgCostAuditView');
const PartnerManagementView = lazyNamed(() => import('./components/PartnerManagementView'), 'PartnerManagementView');
const PartnerDetailModal = lazyNamed(() => import('./components/PartnerDetailModal'), 'PartnerDetailModal');
const AddPartnerModal = lazyNamed(() => import('./components/AddPartnerModal'), 'AddPartnerModal');
const MasterDataView = lazyNamed(() => import('./components/MasterDataView'), 'MasterDataView');
const EmergencyReserveView = lazyNamed(() => import('./components/EmergencyReserveView'), 'EmergencyReserveView');
const MobileInspectionView = lazyNamed(() => import('./components/MobileInspectionView'), 'MobileInspectionView');
const ApprovalsView = lazyNamed(() => import('./components/ApprovalsView'), 'ApprovalsView');
const FactoryRepairWorkflowView = lazyNamed(() => import('./components/factory_repair/FactoryRepairWorkflowView'), 'FactoryRepairWorkflowView');
const RepairClosedLoopView = lazyNamed(() => import('./components/RepairClosedLoopView'), 'RepairClosedLoopView');
const RegulationsView = lazyNamed(() => import('./components/RegulationsView'), 'RegulationsView');
const ProjectConcludingView = lazyNamed(() => import('./components/project_concluding/ProjectConcludingView'), 'ProjectConcludingView');
const SystemOpsUnifiedView = lazyNamed(() => import('./components/SystemOpsUnifiedView'), 'SystemOpsUnifiedView');
const VisualRecognitionCenterView = lazyNamed(() => import('./components/visual_recognition/VisualRecognitionCenterView'), 'VisualRecognitionCenterView');
const VisualSearchQuickModal = lazyNamed(() => import('./components/visual_recognition/VisualSearchQuickModal'), 'VisualSearchQuickModal');
const AccreditationQualityView = lazyNamed(() => import('./components/accreditation/AccreditationQualityView'), 'AccreditationQualityView');
const EquipmentScrapWorkflowView = lazyNamed(() => import('./components/scrap/EquipmentScrapWorkflowView'), 'EquipmentScrapWorkflowView');
const SmartManagementRatingView = lazyNamed(() => import('./components/smart_management/SmartManagementRatingView'), 'SmartManagementRatingView');
const EquipmentDigitalTwinSandbox = lazyNamed(() => import('./components/smart_management/EquipmentDigitalTwinSandbox'), 'EquipmentDigitalTwinSandbox');
const NonMedicalLedgerView = lazyNamed(() => import('./components/regulatory_special/NonMedicalLedgerView'), 'NonMedicalLedgerView');
const FinanceFixedAssetLedgerView = lazyNamed(() => import('./components/finance_assets/FinanceFixedAssetLedgerView'), 'FinanceFixedAssetLedgerView');
const TerminalManagementView = lazyNamed(() => import('./components/regulatory_special/TerminalManagementView'), 'TerminalManagementView');
const LaminarManagementView = lazyNamed(() => import('./components/regulatory_special/LaminarManagementView'), 'LaminarManagementView');
const SpecialEquipmentView = lazyNamed(() => import('./components/regulatory_special/SpecialEquipmentView'), 'SpecialEquipmentView');
const HyperbaricChamberView = lazyNamed(() => import('./components/regulatory_special/HyperbaricChamberView'), 'HyperbaricChamberView');
const RadiationSafetyView = lazyNamed(() => import('./components/regulatory_special/RadiationSafetyView'), 'RadiationSafetyView');
const AiTroubleshootModal = lazyNamed(() => import('./components/smart_management/AiTroubleshootModal'), 'AiTroubleshootModal');
const UserManualView = lazyNamed(() => import('./components/UserManualView'), 'UserManualView');
const RegulatoryPlatformsView = lazyNamed(() => import('./components/regulatory/RegulatoryPlatformsView'), 'RegulatoryPlatformsView');
const HospitalProjectLedgerView = lazyNamed(() => import('./components/ledger/HospitalProjectLedgerView'), 'HospitalProjectLedgerView');
const ContractInvoiceManagementView = lazyNamed(() => import('./components/contract_invoice/ContractInvoiceManagementView'), 'ContractInvoiceManagementView');
const BudgetAndLoopCenterView = lazyNamed(() => import('./components/lifecycle/BudgetAndLoopCenterView'), 'BudgetAndLoopCenterView');
const UsageAndTrainingCenterView = lazyNamed(() => import('./components/lifecycle/UsageAndTrainingCenterView'), 'UsageAndTrainingCenterView');
const EquipmentTrainingCenterView = lazyNamed(() => import('./components/lifecycle/EquipmentTrainingCenterView'), 'EquipmentTrainingCenterView');
const MobileCollaborationView = lazyNamed(() => import('./components/mobile_collaboration/MobileCollaborationView'), 'MobileCollaborationView');
const MobileNotificationCenterDrawer = lazyNamed(() => import('./components/mobile_collaboration/MobileNotificationCenterDrawer'), 'MobileNotificationCenterDrawer');
const RepairAlertPopupModal = lazyNamed(() => import('./components/RepairAlertPopupModal'), 'RepairAlertPopupModal');
const RepairReportDetailModal = lazyNamed(() => import('./components/RepairReportDetailModal'), 'RepairReportDetailModal');
const DispatchAssignModal = lazyNamed(() => import('./components/DispatchAssignModal'), 'DispatchAssignModal');
const BorrowEquipmentModal = lazyNamed(() => import('./components/BorrowEquipmentModal'), 'BorrowEquipmentModal');
const ReturnEquipmentModal = lazyNamed(() => import('./components/ReturnEquipmentModal'), 'ReturnEquipmentModal');
const LoanVoucherPrintModal = lazyNamed(() => import('./components/LoanVoucherPrintModal'), 'LoanVoucherPrintModal');
const ClinicalQuickActionPortal = lazyNamed(() => import('./components/clinical/ClinicalQuickActionPortal'), 'ClinicalQuickActionPortal');
const UdiConsumableManagementModal = lazyNamed(() => import('./components/udi/UdiConsumableManagementModal'), 'UdiConsumableManagementModal');
const BatchRecallRadarModal = lazyNamed(() => import('./components/udi/BatchRecallRadarModal'), 'BatchRecallRadarModal');
const HealthScoreDetailModal = lazyNamed(() => import('./components/HealthScoreDetailModal'), 'HealthScoreDetailModal');
const MetrologyCertificateViewModal = lazyNamed(() => import('./components/metrology/MetrologyCertificateViewModal'), 'MetrologyCertificateViewModal');
const HospitalOfficialReportModal = lazyNamed(() => import('./components/official_report/HospitalOfficialReportModal'), 'HospitalOfficialReportModal');
const LaminarFilterModal = lazyNamed(() => import('./components/LaminarFilterModal'), 'LaminarFilterModal');
const LiveOperationsWallboard = lazyNamed(() => import('./components/wallboard/LiveOperationsWallboard'), 'LiveOperationsWallboard');
import { 
  loadSavedUser, 
  saveUserToStorage, 
  canAccessTab, 
  canManageEquipment,
  canAddEquipment,
  canEditEquipment,
  canDeleteEquipment,
  canChangeEquipmentStatus,
  canDispatchWorkOrder,
  canParticipateDispatchDiscussion,
  canManageMasterData,
  canManageSystemOps,
  canViewCaoliaoLogs,
  canInitiateRepair,
  createAuthUserFromStaff,
  isHeadNurse,
  isClinicalStaff,
  isHospitalWidePerspective,
  canViewAllEquipment,
  isDepartmentRestricted,
  isEquipmentBelongingToDepartment,
  getUserDepartment,
  SUPER_ADMIN_USER
} from './utils/authUtils';
import { setAuthSessionToken, clearAuthFetchSession } from './utils/authFetch';
import { resolveRoleArchetype } from './utils/rbacPolicy';
import { 
  loadMasterData, 
  saveMasterData, 
  DEFAULT_CAMPUSES, 
  DEFAULT_BUILDINGS, 
  DEFAULT_DEPARTMENTS, 
  DEFAULT_STAFF, 
  DEFAULT_ROOMS,
  MASTER_DATA_STORAGE_KEYS,
  enrichEquipmentWithMasterData
} from './utils/masterData';
import { batchAssignPureNumericInternalNos } from './utils/internalNoGenerator';
import { Lock, ShieldAlert, ArrowRight, RefreshCw, LayoutDashboard } from 'lucide-react';

export default function App() {
  const [currentVendor, setCurrentVendor] = useState<VendorUserAccount | null>(null);
  const [isBootstrappingAuth, setIsBootstrappingAuth] = useState<boolean>(true);
  const [authSessionNotice, setAuthSessionNotice] = useState<string>('');
  const [isUsingDefaultPassword, setIsUsingDefaultPassword] = useState<boolean>(false);
  const [defaultPwdBannerDismissed, setDefaultPwdBannerDismissed] = useState<boolean>(false);

  const [vendorCollabOrders, setVendorCollabOrders] = useState<VendorCollaborationOrder[]>(() => {
    return getVendorCollaborationOrders();
  });
  const [focusedVendorOrderId, setFocusedVendorOrderId] = useState<string>('');

  const syncVendorOrdersFromServer = async () => {
    try {
      const res = await fetch('/api/vendor-collaboration/orders');
      const json = await res.json();
      if (json.success && Array.isArray(json.data)) {
        setVendorCollabOrders(prev => {
          const map = new Map<string, VendorCollaborationOrder>();
          prev.forEach(o => map.set(o.id, normalizeVendorCollaborationOrder(o)));
          json.data.forEach((o: VendorCollaborationOrder) => map.set(o.id, normalizeVendorCollaborationOrder(o)));
          const merged = Array.from(map.values());
          saveVendorCollaborationOrders(merged);
          return merged;
        });
      }
    } catch {
      // ignore background fetch error
    }
  };

  const handleUpdateVendorOrder = (updatedOrder: VendorCollaborationOrder) => {
    const nextOrders = vendorCollabOrders.some(o => o.id === updatedOrder.id)
      ? vendorCollabOrders.map(o => o.id === updatedOrder.id ? updatedOrder : o)
      : [updatedOrder, ...vendorCollabOrders];
    setVendorCollabOrders(nextOrders);
    saveVendorCollaborationOrders(nextOrders);
    fetch(`/api/vendor-collaboration/orders/${encodeURIComponent(updatedOrder.id)}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(updatedOrder)
    }).catch(() => {});
  };

  const handleArchiveVendorOrder = async (archivedOrder: VendorCollaborationOrder): Promise<{
    success: boolean;
    auditBlocked?: boolean;
    error?: string;
    missingItems?: string[];
  }> => {
    try {
      const res = await fetch(`/api/vendor-collaboration/orders/${encodeURIComponent(archivedOrder.id)}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(archivedOrder)
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        return {
          success: false,
          auditBlocked: Boolean(json?.auditBlocked || res.status === 409),
          error: json?.error || '审计合规强阻断：关联项目台账尚未完成审批/议价招标/会议纪要闭环，禁止归档',
          missingItems: Array.isArray(json?.missingItems) ? json.missingItems : []
        };
      }
      const savedOrder: VendorCollaborationOrder = json?.data || archivedOrder;
      const nextOrders = vendorCollabOrders.some(o => o.id === savedOrder.id)
        ? vendorCollabOrders.map(o => o.id === savedOrder.id ? savedOrder : o)
        : [savedOrder, ...vendorCollabOrders];
      setVendorCollabOrders(nextOrders);
      saveVendorCollaborationOrders(nextOrders);
      syncVendorCollaborationToPartner(savedOrder);
      window.dispatchEvent(new CustomEvent('medtech:project-ledger-updated'));
      return { success: true };
    } catch (e) {
      return {
        success: false,
        error: e instanceof Error ? e.message : '网络异常，外协归档同步失败'
      };
    }
  };

  const handleLoginAsVendor = (vendor: VendorUserAccount) => {
    setAuthSessionNotice('');
    setCurrentVendor(vendor);
  };

  const handleLogoutVendor = () => {
    // 若是医院管理员在院内管理端预览服务商门户，退出预览时保留医院管理员会话；
    // 若是外部服务商直接登录，则吊销服务端会话并返回登录页。
    if (!currentUser) {
      fetch('/api/auth/logout', { method: 'POST' }).catch(() => {});
      clearAuthFetchSession();
    }
    setCurrentVendor(null);
    try {
      sessionStorage.removeItem('active_vendor_account');
    } catch {}
  };

  const [currentUser, setCurrentUser] = useState<AuthUser | null>(() => {
    return loadSavedUser();
  });

  useEffect(() => {
    if (!currentUser && !currentVendor) return;
    syncVendorOrdersFromServer();
    const handleUpdated = () => {
      const localList = getVendorCollaborationOrders();
      setVendorCollabOrders(localList);
      syncVendorOrdersFromServer();
    };
    const handleFocusVendorOrder = (e: Event) => {
      const detail = (e as CustomEvent)?.detail;
      if (detail?.vendorOrderId) {
        setFocusedVendorOrderId(detail.vendorOrderId);
      }
      setActiveTab('vendor_collaboration');
      syncVendorOrdersFromServer();
    };
    window.addEventListener('vendor_orders_updated', handleUpdated);
    window.addEventListener('medtech:focus-vendor-order', handleFocusVendorOrder as EventListener);
    return () => {
      window.removeEventListener('vendor_orders_updated', handleUpdated);
      window.removeEventListener('medtech:focus-vendor-order', handleFocusVendorOrder as EventListener);
    };
  }, [currentUser, currentVendor]);

  // 启动时向服务端校验 HttpOnly 签名会话（无 localStorage 令牌暴露）并自动恢复身份
  useEffect(() => {
    let active = true;
    fetch('/api/auth/me')
      .then((res) => (res.ok ? res.json() : null))
      .then((payload) => {
        if (!active) return;
        if (payload?.success && payload.authenticated && payload.token) {
          setAuthSessionToken(payload.token);
          setIsUsingDefaultPassword(Boolean(payload.security?.isDefaultPassword));
          if (payload.portalType === 'vendor' && payload.vendor) {
            setCurrentVendor(payload.vendor as VendorUserAccount);
          } else if (payload.isAdmin) {
            const adminUser: AuthUser = {
              ...SUPER_ADMIN_USER,
              loginAt: payload.security?.lastLoginAt
                ? new Date(payload.security.lastLoginAt).toLocaleString('zh-CN', { hour12: false })
                : SUPER_ADMIN_USER.loginAt
            };
            saveUserToStorage(adminUser);
            setCurrentUser(adminUser);
            try {
              sessionStorage.setItem('medtech_admin_audit_origin', '1');
            } catch {}
          } else if (payload.staff) {
            const staffUser = createAuthUserFromStaff(payload.staff as StaffPersonMaster);
            saveUserToStorage(staffUser);
            setCurrentUser(staffUser);
            try {
              if (payload.auditFromAdmin) {
                sessionStorage.setItem('medtech_admin_audit_origin', '1');
              } else {
                sessionStorage.removeItem('medtech_admin_audit_origin');
              }
            } catch {}
          } else if (payload.user) {
            const restoredUser: AuthUser = createAuthUserFromStaff({
              id: payload.user.id || payload.user.employeeNo,
              employeeNo: payload.user.employeeNo,
              name: payload.user.name,
              role: payload.user.role,
              departmentId: '101',
              departmentName: payload.user.departmentName || '全院',
              organization: payload.user.organization || '五莲县人民医院',
              stakeholderCategory: payload.user.stakeholderCategory,
              phone: '7991000',
              isPrimaryContact: false,
              status: 'active'
            });
            saveUserToStorage(restoredUser);
            setCurrentUser(restoredUser);
            try {
              if (payload.auditFromAdmin) {
                sessionStorage.setItem('medtech_admin_audit_origin', '1');
              } else {
                sessionStorage.removeItem('medtech_admin_audit_origin');
              }
            } catch {}
          }
        } else {
          clearAuthFetchSession();
          setCurrentUser(null);
          setCurrentVendor(null);
        }
      })
      .catch(() => {})
      .finally(() => {
        if (active) setIsBootstrappingAuth(false);
      });

    const handleAuthExpired = (e: Event) => {
      const detail = (e as CustomEvent)?.detail;
      clearAuthFetchSession();
      setCurrentUser(null);
      setCurrentVendor(null);
      setIsUsingDefaultPassword(false);
      setAuthSessionNotice(detail?.message || '当前登录会话已失效，请重新登录');
    };

    const handlePasswordUpdated = () => {
      setIsUsingDefaultPassword(false);
      setDefaultPwdBannerDismissed(true);
    };

    window.addEventListener('medtech:auth-expired', handleAuthExpired as EventListener);
    window.addEventListener('medtech:password-updated', handlePasswordUpdated);
    return () => {
      active = false;
      window.removeEventListener('medtech:auth-expired', handleAuthExpired as EventListener);
      window.removeEventListener('medtech:password-updated', handlePasswordUpdated);
    };
  }, []);
  const [activeTab, setActiveTab] = useState<ActiveTab>('dashboard');
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);
  const [equipmentList, setEquipmentList] = useState<MedicalEquipment[]>(() => {
    // 确保医疗设备应急库与手术室层流净化机组(非医特殊设备)全部加载到全院台账中
    const existingIds = new Set(INITIAL_EQUIPMENT.map(e => e.id));
    const merged = [...INITIAL_EQUIPMENT];
    INITIAL_EMERGENCY_EQUIPMENT.forEach(item => {
      if (!existingIds.has(item.id)) {
        merged.push(item);
        existingIds.add(item.id);
      }
    });
    buildPresetOperatingRoomLaminarUnits().forEach(item => {
      if (!existingIds.has(item.id)) {
        merged.push(item);
        existingIds.add(item.id);
      }
    });
    buildDefaultNonMedicalSeedEquipment().forEach(item => {
      if (!existingIds.has(item.id)) {
        merged.push(item);
        existingIds.add(item.id);
      }
    });
    // 全量按照「科室 + 二级品目」纯数字自增规则赋予内部编号
    const enriched = merged.map(item => enrichEquipmentWithMasterData(item));
    return batchAssignPureNumericInternalNos(enriched);
  });
  
  // Partners & External Collaborators state
  const [partners, setPartners] = useState<PartnerOrganization[]>(() => {
    try {
      const saved = localStorage.getItem('hospital-partner-organizations');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length > 0) return parsed;
      }
    } catch (err) {
      console.warn('Failed to load partners from storage', err);
    }
    return DEFAULT_PARTNERS;
  });

  useEffect(() => {
    try {
      localStorage.setItem('hospital-partner-organizations', JSON.stringify(partners));
    } catch (err) {
      console.warn('Failed to persist partners', err);
    }
  }, [partners]);

  // ==================== 组织与空间主数据 (Master Data) ====================
  const [campuses, setCampuses] = useState<CampusMaster[]>(() => {
    return loadMasterData().campuses;
  });
  const [buildings, setBuildings] = useState<BuildingMaster[]>(() => {
    return loadMasterData().buildings;
  });
  const [rooms, setRooms] = useState<LocationRoomMaster[]>(() => {
    return loadMasterData().rooms;
  });
  const [departments, setDepartments] = useState<DepartmentMaster[]>(() => {
    return loadMasterData().departments;
  });
  const [staff, setStaff] = useState<StaffPersonMaster[]>(() => {
    return loadMasterData().staff;
  });

  // NMPA 22大类医疗器械分类目录主数据（自动合并默认 22 大类新增条目，防止旧缓存缺失分类）
  const [categoryMaster, setCategoryMaster] = useState<NmpaCategoryMasterItem[]>(() => {
    try {
      const saved = localStorage.getItem('hospital-nmpa-category-master');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length > 0) {
          const existingIds = new Set(parsed.map((item: NmpaCategoryMasterItem) => item.id));
          const missingDefaults = DEFAULT_NMPA_CATEGORY_MASTER.filter(d => !existingIds.has(d.id));
          return missingDefaults.length > 0 ? [...parsed, ...missingDefaults] : parsed;
        }
      }
    } catch (e) {
      console.warn('Failed to parse nmpa category master from storage', e);
    }
    return DEFAULT_NMPA_CATEGORY_MASTER;
  });

  // ==================== 业务审批流与立项流转数据 (Approval Hub Applications) ====================
  const sanitizeApprovalList = (list: unknown): ApprovalApplication[] => {
    if (!Array.isArray(list)) return [];
    return list.filter(
      (item): item is ApprovalApplication =>
        Boolean(
          item &&
            typeof item === 'object' &&
            typeof (item as ApprovalApplication).id === 'string' &&
            (item as ApprovalApplication).id.trim().length > 0 &&
            typeof (item as ApprovalApplication).status === 'string' &&
            (item as ApprovalApplication).status.trim().length > 0
        )
    );
  };

  const [approvalApplications, setApprovalApplications] = useState<ApprovalApplication[]>(() => {
    try {
      const saved = localStorage.getItem('hospital-approval-applications');
      if (saved) {
        const parsed = sanitizeApprovalList(JSON.parse(saved));
        if (parsed.length > 0) return parsed;
      }
    } catch (e) {
      console.warn('Failed to load approvals from storage', e);
    }
    return INITIAL_APPROVAL_APPLICATIONS;
  });

  useEffect(() => {
    try {
      localStorage.setItem('hospital-approval-applications', JSON.stringify(approvalApplications));
    } catch (e) {
      console.warn('Failed to persist approvals', e);
    }
  }, [approvalApplications]);

  // 登录鉴权通过后从后端拉取电子审批记录并与本地合并
  useEffect(() => {
    if (!currentUser) return;
    let active = true;
    fetch('/api/approvals')
      .then(res => res.json())
      .then(json => {
        if (!active || !json?.success || !Array.isArray(json.data) || json.data.length === 0) return;
        const validRemote = sanitizeApprovalList(json.data);
        if (validRemote.length === 0) return;
        setApprovalApplications(prev => {
          const map = new Map<string, ApprovalApplication>();
          sanitizeApprovalList(prev).forEach(a => map.set(a.id, a));
          validRemote.forEach(a => map.set(a.id, a));
          return Array.from(map.values());
        });
      })
      .catch(() => {});
    return () => { active = false; };
  }, [currentUser]);

  const handleUpdateApprovalApplications = (nextApps: ApprovalApplication[]) => {
    const prevMap = new Map<string, ApprovalApplication>();
    approvalApplications.forEach(a => prevMap.set(a.id, a));

    setApprovalApplications(nextApps);

    nextApps.forEach(app => {
      const existing = prevMap.get(app.id);
      if (!existing) {
        fetch('/api/approvals', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(app)
        })
          .then(() => {
            window.dispatchEvent(new CustomEvent('medtech:project-ledger-updated'));
          })
          .catch(() => {});
      } else if (
        existing.status !== app.status ||
        existing.updatedAt !== app.updatedAt ||
        (existing.auditLogs?.length || 0) !== (app.auditLogs?.length || 0)
      ) {
        fetch(`/api/approvals/${encodeURIComponent(app.id)}`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(app)
        })
          .then(res => res.json())
          .then(json => {
            window.dispatchEvent(new CustomEvent('medtech:project-ledger-updated'));
            if (json?.success && json?.data) {
              setApprovalApplications(curr =>
                curr.map(item => (item.id === json.data.id ? { ...item, ...json.data } : item))
              );
            }
            if (json?.createdProject?.id) {
              showToast(
                `申购论证终审通过，已自动立项生成设备项目台账【${json.createdProject.id}】`,
                'success'
              );
            }
            if (json?.createdScrapOrder?.applicationNo) {
              void hydrateScrapOrdersFromServer();
              showToast(
                `报废审批已同步生成统一报废处置工单【${json.createdScrapOrder.applicationNo}】`,
                'success'
              );
            }
          })
          .catch(() => {});
      }
    });
  };

  const [initialApprovalData, setInitialApprovalData] = useState<Partial<ApprovalApplication> | null>(null);
  const [focusedProjectId, setFocusedProjectId] = useState<string | null>(null);
  const [focusedContractProjectId, setFocusedContractProjectId] = useState<string | null>(null);

  const pendingApprovalCount = useMemo(() => {
    return approvalApplications.filter(a => typeof a?.status === 'string' && a.status.startsWith('pending_')).length;
  }, [approvalApplications]);

  const handleNavigateToApprovals = (data: Partial<ApprovalApplication>) => {
    setInitialApprovalData(data);
    setActiveTab('approvals');
  };

  const handleStartProjectApproval = (project: HospitalProjectRecord) => {
    const amount = project.complianceDossier?.estimatedAmount || project.invoice?.totalAmount || 0;
    handleNavigateToApprovals({
      type: 'part_replacement',
      linkedProjectId: project.id,
      linkedWorkOrderId: project.complianceDossier?.sourceWorkOrderId,
      equipmentId: project.complianceDossier?.equipmentId,
      equipmentName: project.complianceDossier?.equipmentName || project.projectName,
      partName: `${project.projectName}（维修与合规采购）`,
      partEstimatedCost: amount,
      estimatedBudget: amount,
      applicantDepartment: project.department || '医学工程科',
      title: `【${project.id}】${project.projectName} 收费维修立项与采购合规补办审批`
    });
  };

  useEffect(() => {
    const onFocusLedger = (e: Event) => {
      const detail = (e as CustomEvent<{ projectId?: string }>)?.detail;
      if (detail?.projectId) {
        setFocusedProjectId(detail.projectId);
      }
      setActiveTab('project_ledger');
    };
    const onFocusContractInvoice = (e: Event) => {
      const detail = (e as CustomEvent<{ projectId?: string }>)?.detail;
      if (detail?.projectId) {
        setFocusedContractProjectId(detail.projectId);
      }
      setActiveTab('contract_invoice');
    };
    const onStartApproval = (e: Event) => {
      const detail = (e as CustomEvent<{ project?: HospitalProjectRecord }>)?.detail;
      if (detail?.project) {
        handleStartProjectApproval(detail.project);
      }
    };
    const onEquipmentUpdatedEvent = (e: Event) => {
      const updated = (e as CustomEvent<{ equipment?: MedicalEquipment }>)?.detail?.equipment;
      if (!updated?.id) return;
      setEquipmentList(prev => prev.map(item => (item.id === updated.id ? { ...item, ...updated } : item)));
      setDetailDevice(prev => (prev && prev.id === updated.id ? { ...prev, ...updated } : prev));
    };
    const onNavigateTabEvent = (e: Event) => {
      const tab = (e as CustomEvent<{ tab?: ActiveTab }>)?.detail?.tab;
      if (tab) {
        setActiveTab(tab);
      }
    };
    window.addEventListener('medtech:focus-project-ledger', onFocusLedger as EventListener);
    window.addEventListener('medtech:focus-contract-invoice', onFocusContractInvoice as EventListener);
    window.addEventListener('medtech:start-project-approval', onStartApproval as EventListener);
    window.addEventListener('medtech:equipment-updated', onEquipmentUpdatedEvent as EventListener);
    window.addEventListener('medtech:navigate-tab', onNavigateTabEvent as EventListener);
    return () => {
      window.removeEventListener('medtech:focus-project-ledger', onFocusLedger as EventListener);
      window.removeEventListener('medtech:focus-contract-invoice', onFocusContractInvoice as EventListener);
      window.removeEventListener('medtech:start-project-approval', onStartApproval as EventListener);
      window.removeEventListener('medtech:equipment-updated', onEquipmentUpdatedEvent as EventListener);
      window.removeEventListener('medtech:navigate-tab', onNavigateTabEvent as EventListener);
    };
  }, []);

  // 不良事件 (MDR) 直报联动选定设备
  const [initialAdverseEventEquipment, setInitialAdverseEventEquipment] = useState<MedicalEquipment | null>(null);

  // 全局交互操作反馈通知 (Toast)
  const [toastMessage, setToastMessage] = useState<{ text: string; type?: 'success' | 'info' | 'warning' } | null>(null);

  const showToast = (text: string, type: 'success' | 'info' | 'warning' = 'success') => {
    setToastMessage({ text, type });
    if (type === 'warning') {
      playUiSound('danger_delete');
    } else if (type === 'info') {
      playUiSound('alert_incoming');
    } else {
      playUiSound('success_chime');
    }
    setTimeout(() => {
      setToastMessage(prev => prev?.text === text ? null : prev);
    }, 4500);
  };

  // 全局安装按键差异化音效监听器
  useEffect(() => {
    return installGlobalButtonSoundListener();
  }, []);

  // 全局监听后端 RBAC 403 拦截事件并即时弹出提示
  useEffect(() => {
    const handleForbidden = (e: Event) => {
      const custom = e as CustomEvent<{ message?: string }>;
      showToast(custom.detail?.message || '权限不足：当前角色无权执行该操作', 'warning');
    };
    window.addEventListener('medtech:rbac-forbidden', handleForbidden);
    return () => window.removeEventListener('medtech:rbac-forbidden', handleForbidden);
  }, []);

  const handleNavigateToAdverseEvent = (eq?: MedicalEquipment) => {
    setInitialAdverseEventEquipment(eq || null);
    setActiveTab('adverse_events');
  };

  // 全局移动即时协同与推送抽屉状态
  const [isMobileNotificationDrawerOpen, setIsMobileNotificationDrawerOpen] = useState(false);
  const [isVisualSearchModalOpen, setIsVisualSearchModalOpen] = useState(false);

  // 全局草料报修弹窗警报状态（保留最近报修信息，收起后可随时从右上角顶栏「报修提醒」重新展开）
  const [globalRepairAlert, setGlobalRepairAlert] = useState<RepairAlertData | null>(null);
  const [isRepairAlertOpen, setIsRepairAlertOpen] = useState<boolean>(false);
  const [hasUnreadRepairAlert, setHasUnreadRepairAlert] = useState<boolean>(false);
  const [highlightRepairAlertAnchor, setHighlightRepairAlertAnchor] = useState<boolean>(false);
  const repairAlertHighlightTimerRef = React.useRef<number | null>(null);
  const [selectedGlobalRepairDetail, setSelectedGlobalRepairDetail] = useState<RepairReportDetailData | null>(null);

  // 全局直通现场智能派工指派弹窗 (在任意页面点击立即派工即可直接指派，无需跳转)
  const [globalDirectAssignOrder, setGlobalDirectAssignOrder] = useState<EngineeringWorkOrder | null>(null);
  const [focusedDispatchOrderId, setFocusedDispatchOrderId] = useState<string | null>(null);

  // 实时工程师定向派工通知队列 (由服务端 SSE 实时推送 + 登录时拉取未读)
  const [pendingDispatchNotices, setPendingDispatchNotices] = useState<HospitalNotice[]>([]);
  const dismissedDispatchIdsRef = React.useRef<Set<string>>(new Set());

  useEffect(() => {
    dismissedDispatchIdsRef.current.clear();
    setPendingDispatchNotices([]);
    if (!currentUser) return;

    let cancelled = false;
    const params = new URLSearchParams();
    if (currentUser.id) params.set('userId', currentUser.id);
    if (currentUser.name) params.set('userName', currentUser.name);

    const mergeIncomingNotices = (incoming: HospitalNotice[], shouldAlertNew: boolean) => {
      if (cancelled || !Array.isArray(incoming) || incoming.length === 0) return;
      const matched = incoming.filter(
        n =>
          isDispatchNoticeForUser(n, currentUser) &&
          !hasUserReadNotice(n, currentUser) &&
          !dismissedDispatchIdsRef.current.has(n.id)
      );
      if (matched.length === 0) return;

      setPendingDispatchNotices(prev => {
        const existingIds = new Set(prev.map(p => p.id));
        const trulyNew = matched.filter(m => !existingIds.has(m.id));
        if (trulyNew.length === 0) return prev;
        if (shouldAlertNew) {
          playDispatchChime();
          showDesktopDispatchNotification(trulyNew[0]);
        }
        return [...trulyNew, ...prev];
      });
    };

    // 1. 登录后立即拉取未读的定向派工消息
    fetch(`/api/notifications/pending-dispatch?${params.toString()}`)
      .then(r => r.json())
      .then(json => {
        if (json.success && Array.isArray(json.data) && json.data.length > 0) {
          mergeIncomingNotices(json.data, true);
        }
      })
      .catch(() => {});

    // 2. 建立真实 SSE 实时推送通道，调度派工后目标工程师秒级弹出通知
    let eventSource: EventSource | null = null;
    try {
      eventSource = new EventSource(`/api/notifications/stream?${params.toString()}`);
      eventSource.addEventListener('connected', (evt: MessageEvent) => {
        try {
          const payload = JSON.parse(evt.data);
          if (Array.isArray(payload?.pendingDispatches)) {
            mergeIncomingNotices(payload.pendingDispatches, false);
          }
        } catch {}
      });
      eventSource.addEventListener('engineer_dispatch', (evt: MessageEvent) => {
        try {
          const payload = JSON.parse(evt.data);
          if (payload?.notice) {
            mergeIncomingNotices([payload.notice], true);
            window.dispatchEvent(new CustomEvent('work_orders_updated'));
            window.dispatchEvent(new CustomEvent('hospital_notices_updated'));
          }
        } catch {}
      });
      eventSource.addEventListener('notices_updated', () => {
        window.dispatchEvent(new CustomEvent('hospital_notices_updated'));
      });
    } catch {
      // 忽略极少数不支持 EventSource 的环境
    }

    return () => {
      cancelled = true;
      if (eventSource) {
        eventSource.close();
      }
    };
  }, [currentUser?.id, currentUser?.name, currentUser?.employeeNo]);

  const markDispatchNoticeRead = async (notice: HospitalNotice, acknowledged: boolean) => {
    dismissedDispatchIdsRef.current.add(notice.id);
    setPendingDispatchNotices(prev => prev.filter(n => n.id !== notice.id));
    try {
      await fetch(`/api/notices/${encodeURIComponent(notice.id)}/read`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          userId: currentUser?.id || currentUser?.employeeNo,
          userName: currentUser?.name,
          userRole: currentUser?.role,
          department: currentUser?.departmentName || '医疗设备科',
          acknowledged
        })
      });
      window.dispatchEvent(new CustomEvent('hospital_notices_updated'));
    } catch {
      // ignore offline error
    }
  };

  const handleAcceptDispatchNotice = async (notice: HospitalNotice) => {
    const workOrderId = notice.dispatchMeta?.workOrderId || notice.relatedWorkOrderId;
    const isPreDispatch = Boolean(notice.dispatchMeta?.isPreDispatch);

    if (workOrderId && !isPreDispatch) {
      try {
        const nowStr = new Date().toISOString().replace('T', ' ').slice(0, 16);
        const res = await fetch(`/api/work-orders/${encodeURIComponent(workOrderId)}/field-update`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            status: 'accepted',
            acceptedTime: nowStr,
            assignedEngineerName: currentUser?.name || notice.targetUserNames?.[0]
          })
        });
        const json = await res.json().catch(() => ({}));
        if (res.ok && json.success) {
          showToast(`已成功接单工单 ${workOrderId}，请尽快前往 ${notice.dispatchMeta?.department || '临床科室'} 排查处置！`, 'success');
        } else {
          showToast(json.error || `已签收派工通知 ${workOrderId}`, 'info');
        }
      } catch {
        showToast(`已签收派工通知 ${workOrderId}`, 'info');
      }
    } else {
      showToast(`已签收预派工协同通知，正在进入调度大厅参与方案确认`, 'success');
    }

    await markDispatchNoticeRead(notice, true);
    window.dispatchEvent(new CustomEvent('work_orders_updated'));
    if (workOrderId) {
      setFocusedDispatchOrderId(workOrderId);
      setActiveTab('dispatch');
    }
  };

  const handleOpenDispatchFromNotice = async (notice: HospitalNotice) => {
    await markDispatchNoticeRead(notice, false);
    const workOrderId = notice.dispatchMeta?.workOrderId || notice.relatedWorkOrderId;
    if (workOrderId) {
      setFocusedDispatchOrderId(workOrderId);
    }
    setActiveTab('dispatch');
  };

  const handleDismissDispatchNotice = async (notice: HospitalNotice) => {
    await markDispatchNoticeRead(notice, false);
  };

  // 电视/大屏实时监控模式（支持 ?mode=wallboard 免登录只读直连，及系统内一键全屏进入）
  const [isStandaloneWallboard, setIsStandaloneWallboard] = useState<boolean>(() => {
    try {
      const params = new URLSearchParams(window.location.search);
      const mode = (params.get('mode') || params.get('screen') || '').toLowerCase();
      return mode === 'wallboard' || mode === 'tv' || mode === 'screen';
    } catch {
      return false;
    }
  });
  const [isWallboardMode, setIsWallboardMode] = useState<boolean>(() => {
    try {
      const params = new URLSearchParams(window.location.search);
      const mode = (params.get('mode') || params.get('screen') || '').toLowerCase();
      return mode === 'wallboard' || mode === 'tv' || mode === 'screen';
    } catch {
      return false;
    }
  });
  const [pendingClaimWorkOrderId, setPendingClaimWorkOrderId] = useState<string | null>(() => {
    try {
      const params = new URLSearchParams(window.location.search);
      return params.get('claimWorkOrder') || null;
    } catch {
      return null;
    }
  });

  // 工程师扫描大屏二维码认领工单：登录就绪后自动跳转至派工大厅并锁定对应工单
  useEffect(() => {
    if (!currentUser) return;
    if (pendingClaimWorkOrderId) {
      setIsWallboardMode(false);
      setIsStandaloneWallboard(false);
      setFocusedDispatchOrderId(pendingClaimWorkOrderId);
      setActiveTab('dispatch');
      setPendingClaimWorkOrderId(null);
      try {
        const u = new URL(window.location.href);
        u.searchParams.delete('claimWorkOrder');
        window.history.replaceState({}, '', u.toString());
      } catch {}
    } else {
      try {
        const params = new URLSearchParams(window.location.search);
        if ((params.get('mode') || '').toLowerCase() === 'dispatch') {
          setActiveTab('dispatch');
          const u = new URL(window.location.href);
          u.searchParams.delete('mode');
          window.history.replaceState({}, '', u.toString());
        }
      } catch {}
    }
  }, [currentUser, pendingClaimWorkOrderId]);

  const handleOpenDirectDispatch = (target: any) => {
    if (!target) return;
    if (!canParticipateDispatchDiscussion(currentUser)) {
      showToast('权限不足：仅医工主管/调度员、系统管理员或维修工程师可进入派工协同窗口', 'warning');
      return;
    }
    let resolvedOrder: EngineeringWorkOrder;
    if (target.id && (target.priority || target.biomedicalGroup || target.workOrderType)) {
      resolvedOrder = target;
    } else {
      resolvedOrder = {
        id: target?.workOrderId || target?.id || `WO-${Date.now().toString().slice(-6)}`,
        equipmentId: target?.equipmentId || target?.id || '',
        equipmentName: target?.equipmentName || target?.name || '报修设备',
        equipmentModel: target?.equipmentModel || target?.model || '',
        equipmentSn: target?.equipmentSn || target?.sn || '',
        internalNo: target?.internalNo || '',
        category: target?.category || '通用医疗器械',
        department: target?.department || '临床科室',
        location: target?.location || '科室现场',
        reporterName: target?.reporterName || target?.reporter || '临床医护',
        reporterPhone: target?.reporterPhone || target?.phone || '',
        reportTime: target?.reportTime || target?.faultDate || target?.timestamp || new Date().toISOString().slice(0, 16).replace('T', ' '),
        priority: (target?.priority || (target?.faultDescription?.includes('急') ? 'P1_CRITICAL' : 'P2_URGENT')) as any,
        workOrderType: 'emergency_breakdown',
        faultDescription: target?.faultDescription || '临床设备故障现场报修',
        status: target?.status || 'pending_dispatch',
        biomedicalGroup: target?.biomedicalGroup || '急救生命支持技术组',
        source: target?.source === '草料二维码' || target?.source === 'caoliao' || target?.recordNo || target?.caoliaoRecordNo ? 'caoliao' : (target?.source || 'manual'),
        caoliaoRecordNo: target?.caoliaoRecordNo || target?.recordNo || undefined,
        photoUrl: target?.photoUrl,
        partsReplaced: [],
        totalRepairCost: 0,
        totalDowntimeHours: 0.5,
        slaResponseLimitMinutes: 15,
        slaRepairLimitHours: 2,
        isSlaResponseMet: false,
        isSlaRepairMet: false
      };
    }

    setGlobalDirectAssignOrder(resolvedOrder);

    // 同步向后端查询该工单最新状态（确保预派工拟定工程师与内部讨论记录实时回显）
    fetch('/api/work-orders')
      .then(res => res.json())
      .then(json => {
        if (json.success && Array.isArray(json.data)) {
          const fresh = json.data.find((o: EngineeringWorkOrder) =>
            o.id === resolvedOrder.id ||
            (resolvedOrder.caoliaoRecordNo && o.caoliaoRecordNo === resolvedOrder.caoliaoRecordNo)
          );
          if (fresh) {
            setGlobalDirectAssignOrder(prev => prev && prev.id === resolvedOrder.id ? fresh : prev);
          }
        }
      })
      .catch(() => {
        // ignore background refresh error
      });
  };

  const handleGlobalPreDispatch = async (
    orderId: string,
    engineer: any,
    notes: string,
    discussionContent?: string,
    dispatchMeta?: OutsourcedDispatchMeta
  ) => {
    if (!canDispatchWorkOrder(currentUser)) {
      showToast('权限不足：仅系统管理员或医工主管/调度员可执行预派工拟定', 'warning');
      return;
    }
    try {
      const res = await fetch(`/api/work-orders/${encodeURIComponent(orderId)}/pre-dispatch`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          engineerId: engineer.id,
          engineerName: engineer.name,
          engineerPhone: engineer.phone,
          preDispatcherName: currentUser?.name || '医工调度中心',
          authorRole: currentUser?.role || '设备科调度员',
          notes,
          discussionMessage: discussionContent,
          ...(dispatchMeta || {})
        })
      });
      if (!res.ok) return;
      const json = await res.json();
      if (json.success && json.data) {
        setGlobalDirectAssignOrder(prev => prev && prev.id === orderId ? json.data : prev);
        window.dispatchEvent(new CustomEvent('work_orders_updated'));
      }
      showToast(
        dispatchMeta?.dispatchChannel === 'outsourced'
          ? `已暂存【外协预派工：${dispatchMeta.externalPartner}】（院内监护：${engineer.name}）`
          : `已暂存预派工方案（拟定：${engineer.name}），可继续内部讨论确认后正式派工。`,
        'success'
      );
      return json.data;
    } catch (e) {
      console.error('Failed to pre-dispatch globally:', e);
    }
  };

  const handleGlobalAddDiscussion = async (
    orderId: string,
    content: string,
    proposedEngineer?: any
  ) => {
    if (!canParticipateDispatchDiscussion(currentUser)) {
      showToast('权限不足：当前角色无权提交派工内部技术讨论', 'warning');
      return;
    }
    try {
      const engName = typeof proposedEngineer === 'string' ? proposedEngineer : proposedEngineer?.name;
      const res = await fetch(`/api/work-orders/${encodeURIComponent(orderId)}/discussion`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          authorName: currentUser?.name || '医工调度中心',
          authorRole: currentUser?.role || '设备科调度员',
          content,
          proposedEngineerName: engName
        })
      });
      if (!res.ok) return;
      const json = await res.json();
      if (json.success && json.data) {
        setGlobalDirectAssignOrder(prev => prev && prev.id === orderId ? json.data : prev);
        window.dispatchEvent(new CustomEvent('work_orders_updated'));
      }
      showToast('已留存内部调度讨论意见。', 'success');
      return json.data;
    } catch (e) {
      console.error('Failed to add global discussion:', e);
    }
  };

  const handleConfirmGlobalDispatch = async (
    orderId: string,
    engineer: any,
    notes: string,
    dispatchMeta?: OutsourcedDispatchMeta
  ) => {
    if (!canDispatchWorkOrder(currentUser)) {
      showToast('权限不足：仅系统管理员或医工主管/调度员可执行正式派工', 'warning');
      return;
    }
    try {
      const res = await fetch(`/api/work-orders/${encodeURIComponent(orderId)}/dispatch`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          engineerId: engineer.id,
          engineerName: engineer.name,
          engineerPhone: engineer.phone,
          dispatcherName: currentUser?.name || '医工调度中心',
          authorRole: currentUser?.role || '设备科调度员',
          notes,
          ...(dispatchMeta || {})
        })
      });
      if (!res.ok) return;
      const json = await res.json();
      if (json.vendorCollabOrder) {
        const nextList = upsertVendorCollaborationOrder(json.vendorCollabOrder);
        setVendorCollabOrders(nextList);
      } else if (json.success && json.data && dispatchMeta?.dispatchChannel === 'outsourced' && dispatchMeta.syncToVendorPortal !== false) {
        const nextList = upsertVendorCollaborationOrder(buildVendorOrderFromWorkOrder(json.data, currentUser?.name || '医工调度中心'));
        setVendorCollabOrders(nextList);
      }
      if (json.success && json.data) {
        setGlobalDirectAssignOrder(prev => prev && prev.id === orderId ? json.data : prev);
      }
      if (json.linkedProject || json.data?.linkedProjectId) {
        window.dispatchEvent(new CustomEvent('medtech:project-ledger-updated', {
          detail: { projectId: json.linkedProject?.id || json.data?.linkedProjectId }
        }));
      }
      window.dispatchEvent(new CustomEvent('work_orders_updated'));
      const linkedProjTag = json.linkedProject?.id ? ` · 已自动在《设备项目台账》生成项目 ${json.linkedProject.id}` : '';
      showToast(
        (dispatchMeta?.dispatchChannel === 'outsourced'
          ? `外协协同派工成功！已转派【${dispatchMeta.externalPartner}】并同步外协协同单，院内监护：${engineer.name}`
          : `已正式下发派工单至责任工程师【${engineer.name}】(${engineer.phone})，响应SLA计时启动！`) + linkedProjTag,
        'success'
      );
      return json;
    } catch (e) {
      console.error('Failed to confirm global dispatch:', e);
    }
  };

  const handleCollapseRepairAlert = React.useCallback(async () => {
    setIsRepairAlertOpen(false);
    setHasUnreadRepairAlert(false);
    setGlobalRepairAlert(prev => (prev ? { ...prev, isRead: true } : prev));
    setHighlightRepairAlertAnchor(true);
    if (repairAlertHighlightTimerRef.current) {
      window.clearTimeout(repairAlertHighlightTimerRef.current);
    }
    repairAlertHighlightTimerRef.current = window.setTimeout(() => {
      setHighlightRepairAlertAnchor(false);
    }, 2200);
    window.dispatchEvent(new CustomEvent('caoliao_alert_dismissed'));
    try {
      await fetch('/api/caoliao/dismiss-alert', { method: 'POST' });
    } catch {}
  }, []);

  const handleToggleRepairAlert = React.useCallback(() => {
    if (isRepairAlertOpen) {
      void handleCollapseRepairAlert();
      return;
    }
    setHighlightRepairAlertAnchor(false);
    setHasUnreadRepairAlert(false);
    setIsRepairAlertOpen(true);
  }, [isRepairAlertOpen, handleCollapseRepairAlert]);

  useEffect(() => {
    let isMounted = true;
    let lastAlertId = '';

    const checkAlert = async () => {
      try {
        const res = await fetch('/api/caoliao/latest-alert');
        const json = await res.json();
        if (!isMounted || !json.success || !json.alert) return;

        // 即使已被用户收起（hasNewAlert=false），也保留最近一条报修记录供顶栏「报修提醒」随时回看
        setGlobalRepairAlert(prev => {
          if (prev && prev.id === json.alert.id) {
            return { ...json.alert, isRead: prev.isRead || json.alert.isRead };
          }
          return json.alert;
        });

        if (json.hasNewAlert && json.alert.id !== lastAlertId) {
          lastAlertId = json.alert.id;
          setIsRepairAlertOpen(true);
          setHasUnreadRepairAlert(true);
          window.dispatchEvent(new CustomEvent('work_orders_updated'));
          window.dispatchEvent(new CustomEvent('medical_equipment_updated'));
        }
      } catch (e) {}
    };

    checkAlert();
    const t = setInterval(checkAlert, 4000);

    const handleAlert = (e: any) => {
      const incomingAlert: RepairAlertData | null = e.detail?.alert
        ? e.detail.alert
        : e.detail?.workOrderId
          ? {
              id: `ALERT-${Date.now()}`,
              timestamp: '刚刚',
              workOrderId: e.detail.workOrderId,
              equipmentId: e.detail.matchedEquipmentId || '',
              equipmentName: e.detail.equipmentName || '报修设备',
              department: e.detail.department || '临床科室',
              reporterName: e.detail.reporterName || '临床医护',
              reporterPhone: e.detail.reporterPhone || '',
              faultDescription: e.detail.faultDescription || '现场扫码报修：设备运行异常，需医工人员及时核查处置',
              urgency: e.detail.urgency || 'P1',
              source: '草料二维码现场扫码',
              isRead: false
            }
          : null;

      if (incomingAlert) {
        setGlobalRepairAlert(incomingAlert);
        setIsRepairAlertOpen(true);
        setHasUnreadRepairAlert(true);
        if (incomingAlert.id !== lastAlertId) {
          lastAlertId = incomingAlert.id;
        }
      }
      window.dispatchEvent(new CustomEvent('work_orders_updated'));
      window.dispatchEvent(new CustomEvent('medical_equipment_updated'));
    };

    window.addEventListener('caoliao_repair_received', handleAlert);

    return () => {
      isMounted = false;
      clearInterval(t);
      if (repairAlertHighlightTimerRef.current) {
        window.clearTimeout(repairAlertHighlightTimerRef.current);
      }
      window.removeEventListener('caoliao_repair_received', handleAlert);
    };
  }, []);

  // 从后端API获取最新的分类目录、人员、往来单位、空间主数据与业务持久化数据（登录鉴权通过后自动同步）
  useEffect(() => {
    if (!currentUser) return;

    fetch('/api/nmpa-categories')
      .then(res => res.json())
      .then(json => {
        if (json.success && Array.isArray(json.data) && json.data.length > 0) {
          setCategoryMaster(json.data);
          try {
            localStorage.setItem('hospital-nmpa-category-master', JSON.stringify(json.data));
          } catch (e) {}
        }
      })
      .catch(err => {
        console.warn('Could not fetch nmpa categories from server', err);
      });

    // 从后端API获取人员与工程师最新数据
    fetch('/api/staff')
      .then(res => res.json())
      .then(json => {
        if (json.success && Array.isArray(json.data) && json.data.length > 0) {
          setStaff(json.data);
          saveMasterData(undefined, undefined, undefined, undefined, json.data);
        }
      })
      .catch(err => {
        console.warn('Could not fetch staff from server', err);
      });

    // 从后端API拉取往来合作单位档案
    fetch('/api/partners')
      .then(res => res.json())
      .then(json => {
        if (json.success && Array.isArray(json.data) && json.data.length > 0) {
          setPartners(json.data);
        }
      })
      .catch(err => {
        console.warn('Could not fetch partners from server', err);
      });

    // 从后端API拉取院区/楼宇/房间/科室空间主数据
    fetch('/api/master-data')
      .then(res => res.json())
      .then(json => {
        if (json.success && json.data) {
          const { campuses: c, buildings: b, rooms: r, departments: d } = json.data;
          if (Array.isArray(c) && c.length > 0) setCampuses(c);
          if (Array.isArray(b) && b.length > 0) setBuildings(b);
          if (Array.isArray(r) && r.length > 0) setRooms(r);
          if (Array.isArray(d) && d.length > 0) setDepartments(d);
        }
      })
      .catch(err => {
        console.warn('Could not fetch master data from server', err);
      });

    // 从后端预热值班排班矩阵、备品备件库存、报废处置单与月度框架结算批次，确保多终端数据实时一致
    void hydrateDutyRosterFromServer();
    void hydrateSparePartsFromServer();
    void hydrateScrapOrdersFromServer();
    void hydrateMonthlyFrameworkBatchesFromServer();
  }, [currentUser?.id]);

  const syncMasterDataToServer = async (patch: {
    campuses?: CampusMaster[];
    buildings?: BuildingMaster[];
    rooms?: LocationRoomMaster[];
    departments?: DepartmentMaster[];
  }) => {
    try {
      await fetch('/api/master-data', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(patch)
      });
    } catch (err) {
      console.error('Failed to sync master data to backend', err);
    }
  };

  const handleUpdateCampuses = (next: CampusMaster[]) => {
    setCampuses(next);
    void syncMasterDataToServer({ campuses: next });
  };

  const handleUpdateBuildings = (next: BuildingMaster[]) => {
    setBuildings(next);
    void syncMasterDataToServer({ buildings: next });
  };

  const handleUpdateRooms = (next: LocationRoomMaster[]) => {
    setRooms(next);
    void syncMasterDataToServer({ rooms: next });
  };

  const handleUpdateDepartments = (next: DepartmentMaster[]) => {
    setDepartments(next);
    void syncMasterDataToServer({ departments: next });
  };

  const handleUpdateStaff = async (newStaff: StaffPersonMaster[]) => {
    setStaff(newStaff);
    saveMasterData(undefined, undefined, undefined, undefined, newStaff);
    try {
      await fetch('/api/staff', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(newStaff)
      });
    } catch (err) {
      console.error('Failed to sync staff to backend', err);
    }
  };

  const handleUpdateCategoryMaster = async (newCategories: NmpaCategoryMasterItem[]) => {
    setCategoryMaster(newCategories);
    try {
      localStorage.setItem('hospital-nmpa-category-master', JSON.stringify(newCategories));
    } catch (e) {}
    try {
      await fetch('/api/nmpa-categories', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(newCategories)
      });
    } catch (err) {
      console.error('Failed to sync nmpa categories to backend', err);
    }
  };

  useEffect(() => {
    saveMasterData(campuses, buildings, rooms, departments, staff);
  }, [campuses, buildings, rooms, departments, staff]);

  const handleResetAllMasterData = () => {
    setCampuses(DEFAULT_CAMPUSES);
    setBuildings(DEFAULT_BUILDINGS);
    setRooms(DEFAULT_ROOMS);
    setDepartments(DEFAULT_DEPARTMENTS);
    setStaff(DEFAULT_STAFF);
    saveMasterData(DEFAULT_CAMPUSES, DEFAULT_BUILDINGS, DEFAULT_ROOMS, DEFAULT_DEPARTMENTS, DEFAULT_STAFF);
    void syncMasterDataToServer({
      campuses: DEFAULT_CAMPUSES,
      buildings: DEFAULT_BUILDINGS,
      rooms: DEFAULT_ROOMS,
      departments: DEFAULT_DEPARTMENTS
    });
    void fetch('/api/staff', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(DEFAULT_STAFF)
    }).catch(() => {});
  };

  const [selectedPartnerDetail, setSelectedPartnerDetail] = useState<PartnerOrganization | null>(null);
  const [isAddPartnerModalOpen, setIsAddPartnerModalOpen] = useState<boolean>(false);
  const [editingPartner, setEditingPartner] = useState<PartnerOrganization | null>(null);

  const [stats, setStats] = useState<SystemStats>({
    totalCount: INITIAL_EQUIPMENT.length,
    normalCount: INITIAL_EQUIPMENT.filter(e => e.status === '正常运行').length,
    maintenanceCount: INITIAL_EQUIPMENT.filter(e => e.status === '维护保养中').length,
    faultCount: INITIAL_EQUIPMENT.filter(e => e.status === '故障待修').length,
    decommissionedCount: INITIAL_EQUIPMENT.filter(e => e.status === '停用/报废').length,
    totalValue: INITIAL_EQUIPMENT.reduce((s, e) => s + e.purchasePrice, 0),
    monthlyRepairCost: INITIAL_EQUIPMENT.reduce((s, e) => s + (e.repairRecords || []).reduce((rs, r) => rs + (r.cost || 0), 0), 0)
  });

  // Filters state
  const [filterState, setFilterState] = useState<EquipmentFilterState>({
    keyword: '',
    department: '',
    status: '',
    category: '',
    assetCategoryType: 'medical',
    sortField: 'categoryNo',
    sortOrder: 'asc'
  });

  // 资产/强检总览统计口径：默认不计入非医特殊设备，支持用户随时勾选计入
  const [includeNonMedicalSpecial, setIncludeNonMedicalSpecial] = useState<boolean>(false);

  // 手术室层流净化机组 滤网更换扫码存证 / 草料生码表导出 / 三级拓扑状态
  const [laminarRooms, setLaminarRooms] = useState<LaminarTopologyRoom[]>(() => buildPresetLaminarTopologyRooms());
  const [isLaminarModalOpen, setIsLaminarModalOpen] = useState<boolean>(false);
  const [laminarModalTab, setLaminarModalTab] = useState<LaminarModalTab>('scan_replace');
  const [laminarTargetDeviceId, setLaminarTargetDeviceId] = useState<string | null>(null);
  const [laminarPreselectedStages, setLaminarPreselectedStages] = useState<LaminarFilterStageKey[] | null>(null);

  useEffect(() => {
    try {
      const params = new URLSearchParams(window.location.search);
      const scanId = params.get('laminarScan');
      if (scanId) {
        setActiveTab('laminar_health');
        setLaminarTargetDeviceId(scanId);
        setLaminarModalTab('scan_replace');
        setIsLaminarModalOpen(true);
      }
    } catch {
      // ignore URLSearchParams error
    }
  }, []);

  // Table selection & pagination & density & split columns & column visibility
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [currentPage, setCurrentPage] = useState<number>(1);
  const [pageSize, setPageSize] = useState<number>(20);
  const [tableDensity, setTableDensity] = useState<'default' | 'compact'>('default');

  // 台账视图模式：紧凑表格 | 状态分类聚合卡片 | 科室分类聚合卡片 | 大卡片平铺 | 设备照片流
  const [viewMode, setViewMode] = useState<EquipmentViewMode>(() => {
    try {
      const saved = localStorage.getItem('equipment-ledger-view-mode');
      if (
        saved === 'compact_table' || 
        saved === 'group_by_status' || 
        saved === 'group_by_department' || 
        saved === 'card_grid' || 
        saved === 'photo_stream'
      ) {
        return saved as EquipmentViewMode;
      }
    } catch (err) {
      console.warn('Failed to load view mode', err);
    }
    return 'compact_table';
  });

  const handleViewModeChange = (newMode: EquipmentViewMode) => {
    setViewMode(newMode);
    try {
      localStorage.setItem('equipment-ledger-view-mode', newMode);
    } catch (err) {
      console.warn('Failed to save view mode', err);
    }
  };

  const [splitCategories, setSplitCategories] = useState<boolean>(() => {
    try {
      const saved = localStorage.getItem('equipment-table-split-categories');
      if (saved !== null) {
        return JSON.parse(saved);
      }
    } catch (err) {
      console.warn('Failed to load split categories setting', err);
    }
    return false; // 默认使用分类合并模式
  });

  useEffect(() => {
    try {
      localStorage.setItem('equipment-table-split-categories', JSON.stringify(splitCategories));
    } catch (err) {
      console.warn('Failed to save split categories setting', err);
    }
  }, [splitCategories]);

  const [columnVisibility, setColumnVisibility] = useState<ColumnVisibility>(() => {
    try {
      const saved = localStorage.getItem('equipment-table-column-visibility');
      if (saved) {
        return { ...DEFAULT_COLUMN_VISIBILITY, ...JSON.parse(saved) };
      }
    } catch (err) {
      console.warn('Failed to load column visibility settings', err);
    }
    return DEFAULT_COLUMN_VISIBILITY;
  });

  useEffect(() => {
    try {
      localStorage.setItem('equipment-table-column-visibility', JSON.stringify(columnVisibility));
    } catch (err) {
      console.warn('Failed to save column visibility settings', err);
    }
  }, [columnVisibility]);

  const handleToggleColumn = (key: keyof ColumnVisibility) => {
    setColumnVisibility(prev => ({
      ...prev,
      [key]: !prev[key]
    }));
  };

  const handleResetColumns = () => {
    setColumnVisibility(DEFAULT_COLUMN_VISIBILITY);
  };

  // Modals
  const [detailDevice, setDetailDevice] = useState<MedicalEquipment | null>(null);
  const [detailInitialTab, setDetailInitialTab] = useState<'basic' | 'timeline' | 'roi' | 'repairs' | 'cost_analysis' | 'forecast' | 'logs' | 'loans' | 'acceptance' | 'laminar_filters' | undefined>(undefined);

  const handleUpdateEquipmentDirectly = (updatedItem: MedicalEquipment) => {
    setEquipmentList(prev => prev.map(e => e.id === updatedItem.id ? updatedItem : e));
    if (detailDevice && detailDevice.id === updatedItem.id) {
      setDetailDevice(updatedItem);
    }
  };
  const [isAddModalOpen, setIsAddModalOpen] = useState<boolean>(false);
  const [editingDevice, setEditingDevice] = useState<MedicalEquipment | null>(null);
  const [intakeInitialDepartment, setIntakeInitialDepartment] = useState<string | undefined>(undefined);
  const [intakeInitialDomain, setIntakeInitialDomain] = useState<EquipmentIntakeDomain>('medical');

  const openEquipmentIntakeWorkspace = (dept?: string, domain: EquipmentIntakeDomain = 'medical') => {
    if (!canAddEquipment(currentUser)) {
      showToast('权限不足：当前角色无权新增设备入库建档', 'warning');
      return;
    }
    setEditingDevice(null);
    setIntakeInitialDepartment(dept);
    setIntakeInitialDomain(domain);
    setActiveTab('equipment_intake');
  };

  const [isRepairModalOpen, setIsRepairModalOpen] = useState<boolean>(false);
  const [repairPreSelectedDevice, setRepairPreSelectedDevice] = useState<MedicalEquipment | null>(null);

  const [isStatusChangeModalOpen, setIsStatusChangeModalOpen] = useState<boolean>(false);
  const [statusChangeDevice, setStatusChangeDevice] = useState<MedicalEquipment | null>(null);

  const [isAiModalOpen, setIsAiModalOpen] = useState<boolean>(false);
  const [aiPreSelectedDevice, setAiPreSelectedDevice] = useState<MedicalEquipment | null>(null);

  // 全局智慧命令盘搜索模态框状态与快捷键

  // 规章制度中心目标直达制度
  const [targetRegulationId, setTargetRegulationId] = useState<string>('REG-019');

  const handleOpenRegulation = (regId: string) => {
    setTargetRegulationId(regId);
    setActiveTab('regulations');
  };

  // 五莲县人民医院请示报告单 (A4 自动生成与高保真打印) 模态框状态
  const [activeOfficialReport, setActiveOfficialReport] = useState<HospitalOfficialReportData | null>(null);
  const [isOfficialReportModalOpen, setIsOfficialReportModalOpen] = useState<boolean>(false);

  const handleOpenOfficialReport = (target?: MedicalEquipment | ApprovalApplication | RepairRecord | null, reason?: string) => {
    if (!target) {
      setActiveOfficialReport(SEED_REPORT_546);
      setIsOfficialReportModalOpen(true);
      return;
    }
    if ('applicantDepartment' in target) {
      const rep = generateReportFromApproval(target as ApprovalApplication, undefined, currentUser);
      setActiveOfficialReport(rep);
    } else if ('faultDate' in target) {
      const rep = generateReportFromRepair(target as RepairRecord, undefined, currentUser);
      setActiveOfficialReport(rep);
    } else {
      const rep = generateReportFromEquipment(target as MedicalEquipment, reason, 'repair', currentUser);
      setActiveOfficialReport(rep);
    }
    setIsOfficialReportModalOpen(true);
  };

  // 生产级：临床极简流 vs 医工全能双轨模式与 UDI 闭环状态
  const [isClinicalQuickMode, setIsClinicalQuickMode] = useState<boolean>(false);
  const [isUdiModalOpen, setIsUdiModalOpen] = useState<boolean>(false);
  const [isBatchRecallRadarOpen, setIsBatchRecallRadarOpen] = useState<boolean>(false);
  const [udiPreSelectedDevice, setUdiPreSelectedDevice] = useState<MedicalEquipment | null>(null);
  const [radarPreSelectedLot, setRadarPreSelectedLot] = useState<string>('');

  // 超期服役稳定性检测与备案申报模态框状态
  const [overdueFilingDevice, setOverdueFilingDevice] = useState<MedicalEquipment | null>(null);

  // 保存超期服役稳定性检测备案，并自动关联审批流与建立台账复合标识
  const handleSaveOverdueFiling = (equipmentId: string, filing: OverdueFilingRecord) => {
    // 1. 同步更新设备台账中的 overdueFiling 信息
    setEquipmentList(prev => prev.map(eq => {
      if (eq.id === equipmentId) {
        return {
          ...eq,
          overdueFiling: filing,
          notes: `${eq.notes ? eq.notes + ' | ' : ''}超期服役稳定性检测备案生效 (备案号: ${filing.filingNo}, 准用至: ${filing.validUntil})`
        };
      }
      return eq;
    }));

    // 2. 自动生成并在审批流中归档超期准用审批单
    const targetEq = equipmentList.find(e => e.id === equipmentId);
    const eqName = targetEq?.name || '申报设备';
    const deptName = targetEq?.department || currentUser?.departmentName || '医学工程保障中心';
    const newApprovalId = `APP-EXT-${new Date().getFullYear()}-${Date.now().toString().slice(-4)}`;

    const newApprovalApp: ApprovalApplication = {
      id: newApprovalId,
      type: 'overdue_filing',
      title: `超期服役稳定性检测与准用备案: ${eqName} (超期+${filing.overdueYears}年)`,
      applicantId: currentUser?.id || 'STAFF-1002',
      applicantName: filing.leadEngineer || currentUser?.name || '崔伟',
      applicantDepartment: deptName,
      applicantPhone: filing.leadEngineerPhone || currentUser?.phone || '6802',
      urgency: 'high',
      status: 'approved',
      currentApprovalNode: '审批通过 · 准予实施与备案生效',
      nextApproverRole: '归档实施',
      createdAt: new Date().toLocaleString('zh-CN').slice(0, 16),
      updatedAt: new Date().toLocaleString('zh-CN').slice(0, 16),
      equipmentId: equipmentId,
      equipmentName: eqName,
      equipmentModel: targetEq?.model || '标准型',
      originalLifespanYears: filing.originalLifespanYears,
      overdueYears: filing.overdueYears,
      filingNo: filing.filingNo,
      refurbishDate: filing.refurbishDate,
      refurbishProvider: filing.refurbishProvider,
      refurbishCost: filing.refurbishCost,
      refurbishSummary: filing.refurbishSummary,
      partsReplacedList: filing.partsReplaced,
      stabilityTestDate: filing.stabilityTestDate,
      stabilityTestAgency: filing.stabilityTestAgency,
      stabilityTestReportNo: filing.stabilityTestReportNo,
      continuousRunHours: filing.continuousRunHours,
      extendedValidUntil: filing.validUntil,
      monitoringFrequency: filing.monitoringFrequency,
      technicalAssessment: `【72h稳定性测试与电气安全鉴定】\n检测机构: ${filing.stabilityTestAgency}\n检测报告号: ${filing.stabilityTestReportNo}\n连续满载运转工况: 满负荷连续运行 ${filing.continuousRunHours} 小时无故障，核心参数最大漂移率 ${filing.driftRate}\n医用电气安全（GB 9706.1）: 合格 (漏电流及保护接地阻抗符合国家标准)\n核定准用有效期限: 至 ${filing.validUntil}\n整修实施单位: ${filing.refurbishProvider} (支出 ¥${filing.refurbishCost.toLocaleString()})`,
      auditLogs: [
        {
          id: `LOG-APPLY-${Date.now()}`,
          nodeName: '临床使用科室 · 备案申报发起',
          operatorName: filing.leadEngineer || currentUser?.name || '崔伟',
          operatorRole: '主任工程师 / 申报科室负责人',
          operatorDept: deptName,
          action: 'agreed',
          comment: `设备经深度翻新整修并完成权威机构 72h 满负荷稳定性测试及 GB 9706.1 安全检验，测试数据全部达标，呈报备案。`,
          signatureUrl: `${filing.leadEngineer || '崔伟'}_signature`,
          operatedAt: new Date().toLocaleString('zh-CN')
        },
        {
          id: `LOG-COMMITTEE-${Date.now() + 1}`,
          nodeName: '医学装备管理委员会 · 特许准用终审',
          operatorName: filing.approverName || '张明理',
          operatorRole: filing.approverRole || '医学装备管理委员会主任 / 分管副院长',
          operatorDept: '院领导 / 医学装备管理委员会',
          action: 'agreed',
          comment: `准予备案生效。核发备案编号【${filing.filingNo}】，特许准用有效期至 ${filing.validUntil}。责令医学工程处严格落实【${filing.monitoringFrequency === 'MONTHLY' ? '按月缩周期重点质控巡检' : '按季度重点巡检'}】制度，并附贴专属绿色准用标识。`,
          signatureUrl: `${filing.approverName || '张明理'}_signature`,
          operatedAt: new Date().toLocaleString('zh-CN')
        }
      ]
    };

    setApprovalApplications(prev => [newApprovalApp, ...prev]);

    // 3. 弹出 Toast 提示
    showToast(`✅ 超期服役准用备案【${filing.filingNo}】已生效！台账已建立复合标识与专属准用标签。`);

    // 4. 同步更新当前打开的详情弹窗
    if (detailDevice && detailDevice.id === equipmentId) {
      setDetailDevice(prev => prev ? ({ ...prev, overdueFiling: filing }) : null);
    }
  };

  // AI 多维交互研判状态
  const [isAiDimensionModalOpen, setIsAiDimensionModalOpen] = useState<boolean>(false);
  const [aiDimensionSelectedDevice, setAiDimensionSelectedDevice] = useState<MedicalEquipment | null>(null);
  const [aiDimensionInitialDim, setAiDimensionInitialDim] = useState<any>(undefined);

  // 移动扫码巡检快捷联动设备
  const [preSelectedInspectionDeviceId, setPreSelectedInspectionDeviceId] = useState<string | null>(null);
  const handleNavigateToInspection = (device: MedicalEquipment) => {
    setDetailDevice(null);
    setPreSelectedInspectionDeviceId(device.id);
    setActiveTab('mobile_inspection');
  };

  const handleOpenAiDimensionModal = (device?: MedicalEquipment | any, initialDimension?: string) => {
    const isValidDevice = device && typeof device === 'object' && typeof device.id === 'string' && typeof device.name === 'string';
    const chosenDevice = isValidDevice
      ? device
      : (selectedIds.length === 1 ? (equipmentList.find(e => selectedIds.includes(e.id)) || equipmentList[0]) : null);

    const validDim = (typeof initialDimension === 'string' && initialDimension !== 'roi' 
      ? initialDimension 
      : (initialDimension === 'roi' ? 'roi_cost' : undefined));

    setAiDimensionSelectedDevice(chosenDevice);
    setAiDimensionInitialDim(validDim);
    setIsAiDimensionModalOpen(true);
  };

  // ROI Dashboard Selected Device State
  const [selectedRoiEquipmentId, setSelectedRoiEquipmentId] = useState<string | undefined>(undefined);

  // Agency Modal State
  const [agencyModalName, setAgencyModalName] = useState<string | null>(null);

  // Department Detail Modal State
  const [departmentModalName, setDepartmentModalName] = useState<string | null>(null);

  // Health Score & Metrology Certificate Detail Modal States
  const [healthScoreDevice, setHealthScoreDevice] = useState<MedicalEquipment | null>(null);
  const [metrologyCertDevice, setMetrologyCertDevice] = useState<MedicalEquipment | null>(null);

  const [isImportModalOpen, setIsImportModalOpen] = useState<boolean>(false);
  const [isExportModalOpen, setIsExportModalOpen] = useState<boolean>(false);

  // Global Print Center imperative handle & initial domain for standalone Print Center page
  const printCenterRef = useRef<PrintCenterContextValue | null>(null);
  const [printCenterInitialDomain, setPrintCenterInitialDomain] = useState<PrintableAssetDomain>('medical');

  // Inter-Department Loan / Borrowing Modals State
  const [borrowModalEquipment, setBorrowModalEquipment] = useState<MedicalEquipment | null>(null);
  const [returnModalEquipment, setReturnModalEquipment] = useState<MedicalEquipment | null>(null);

  // Gemini 3.8 Flash 医工大模型深度排查顾问模态框状态
  const [isAiTroubleshootModalOpen, setIsAiTroubleshootModalOpen] = useState<boolean>(false);
  const [troubleshootTargetEquipment, setTroubleshootTargetEquipment] = useState<MedicalEquipment | null>(null);

  const handleOpenAiTroubleshoot = (equipment?: MedicalEquipment) => {
    setTroubleshootTargetEquipment(equipment || null);
    setIsAiTroubleshootModalOpen(true);
  };

  const [printVoucherModalData, setPrintVoucherModalData] = useState<{
    equipment: MedicalEquipment;
    loanRecord: EquipmentLoanRecord;
    mode: 'loan' | 'return';
  } | null>(null);

  const handleConfirmBorrow = (
    equipmentId: string,
    loanRecord: EquipmentLoanRecord,
    shouldPrint?: boolean
  ) => {
    let targetEquipment: MedicalEquipment | null = null;

    setEquipmentList(prev => prev.map(item => {
      if (item.id === equipmentId) {
        const updated = {
          ...item,
          ownerDepartment: item.ownerDepartment || item.department,
          currentLoan: loanRecord
        };
        targetEquipment = updated;
        return updated;
      }
      return item;
    }));

    setDetailDevice(prev => {
      if (prev && prev.id === equipmentId) {
        return {
          ...prev,
          ownerDepartment: prev.ownerDepartment || prev.department,
          currentLoan: loanRecord
        };
      }
      return prev;
    });

    const borrowedEq = targetEquipment || equipmentList.find(e => e.id === equipmentId);
    syncEquipmentBorrowToEmergencyLoans(borrowedEq, loanRecord);

    if (borrowedEq) {
      void enqueueBidirectionalWritebackSafe({
        scenario: 'loan_scrap',
        eventAction: 'loan_borrowed',
        eventLabel: `应急设备借出：${borrowedEq.ownerDepartment || borrowedEq.department} → ${loanRecord.borrowingDepartment}`,
        businessEntityId: loanRecord.id || `LOAN-${Date.now()}`,
        businessTitle: `${borrowedEq.name} 跨科应急调配借出`,
        equipmentId: borrowedEq.id,
        equipmentName: borrowedEq.name,
        equipmentModel: borrowedEq.model,
        department: loanRecord.borrowingDepartment || borrowedEq.department,
        codeId: borrowedEq.codeId,
        rawFields: {
          businessEntityId: loanRecord.id || `LOAN-${Date.now()}`,
          actionTypeLabel: '应急调配借出',
          departmentFlow: `${borrowedEq.ownerDepartment || borrowedEq.department} → ${loanRecord.borrowingDepartment}`,
          borrowerSummary: `${loanRecord.borrowerName || '临床经办人'}`,
          dueDateOrScrapBasis: `预计归还：${loanRecord.expectedReturnTime || '按院内调配约定'}`,
          assetStatusAfter: '应急借用中',
          operatedAt: new Date().toLocaleString('zh-CN', { hour12: false })
        },
        subcodeUpdates: {
          department: `${loanRecord.borrowingDepartment}（借用中）`,
          status: '应急借用中'
        },
        mobilePreviewLines: [
          { label: '处置状态', value: '应急调配借出中', emphasis: 'warning' },
          { label: '流向科室', value: `${borrowedEq.ownerDepartment || borrowedEq.department} → ${loanRecord.borrowingDepartment}` },
          { label: '借用领用人', value: loanRecord.borrowerName || '临床领用人' },
          { label: '预计归还', value: loanRecord.expectedReturnTime || '按调配单约定' }
        ],
        operatorName: currentUser?.name || loanRecord.borrowerName || '医工调配员',
        operatorRole: currentUser?.role || '医学工程科'
      });
    }

    setBorrowModalEquipment(null);

    if (shouldPrint) {
      const eq = equipmentList.find(e => e.id === equipmentId);
      if (eq) {
        setPrintVoucherModalData({
          equipment: { ...eq, currentLoan: loanRecord },
          loanRecord,
          mode: 'loan'
        });
      }
    }
  };

  const handleConfirmReturn = (
    equipmentId: string,
    returnDetails: {
      actualReturnTime: string;
      returnReceiverName: string;
      returnNotes: string;
      equipmentStatusAfterReturn: '正常运行' | '维护保养中' | '故障待修';
    },
    shouldPrint?: boolean
  ) => {
    let completedRecord: EquipmentLoanRecord | null = null;
    let targetEquipment: MedicalEquipment | null = null;

    setEquipmentList(prev => prev.map(item => {
      if (item.id === equipmentId && item.currentLoan) {
        completedRecord = {
          ...item.currentLoan,
          loanStatus: 'returned',
          actualReturnTime: returnDetails.actualReturnTime,
          returnReceiverName: returnDetails.returnReceiverName,
          returnNotes: returnDetails.returnNotes
        };
        const updated: MedicalEquipment = {
          ...item,
          status: returnDetails.equipmentStatusAfterReturn,
          currentLoan: undefined,
          loanHistory: [completedRecord, ...(item.loanHistory || [])]
        };
        targetEquipment = updated;
        return updated;
      }
      return item;
    }));

    setDetailDevice(prev => {
      if (prev && prev.id === equipmentId && prev.currentLoan) {
        const completed: EquipmentLoanRecord = {
          ...prev.currentLoan,
          loanStatus: 'returned',
          actualReturnTime: returnDetails.actualReturnTime,
          returnReceiverName: returnDetails.returnReceiverName,
          returnNotes: returnDetails.returnNotes
        };
        return {
          ...prev,
          status: returnDetails.equipmentStatusAfterReturn,
          currentLoan: undefined,
          loanHistory: [completed, ...(prev.loanHistory || [])]
        };
      }
      return prev;
    });

    syncEquipmentReturnToEmergencyLoans(equipmentId, returnDetails);

    const returnedEq = targetEquipment || equipmentList.find(e => e.id === equipmentId);
    if (returnedEq) {
      void enqueueBidirectionalWritebackSafe({
        scenario: 'loan_scrap',
        eventAction: 'loan_returned',
        eventLabel: `应急设备归还验收：恢复${returnDetails.equipmentStatusAfterReturn}`,
        businessEntityId: completedRecord?.id || `RET-${Date.now()}`,
        businessTitle: `${returnedEq.name} 借用归还核验`,
        equipmentId: returnedEq.id,
        equipmentName: returnedEq.name,
        equipmentModel: returnedEq.model,
        department: returnedEq.ownerDepartment || returnedEq.department,
        codeId: returnedEq.codeId,
        rawFields: {
          businessEntityId: completedRecord?.id || `RET-${Date.now()}`,
          actionTypeLabel: '应急设备归还验收',
          departmentFlow: `${completedRecord?.borrowingDepartment || '借用科室'} → ${returnedEq.ownerDepartment || returnedEq.department}`,
          borrowerSummary: `接收核验：${returnDetails.returnReceiverName}`,
          dueDateOrScrapBasis: returnDetails.returnNotes || '配件齐全、开机自检正常',
          assetStatusAfter: returnDetails.equipmentStatusAfterReturn,
          operatedAt: returnDetails.actualReturnTime || new Date().toLocaleString('zh-CN', { hour12: false })
        },
        subcodeUpdates: {
          department: returnedEq.ownerDepartment || returnedEq.department,
          status: returnDetails.equipmentStatusAfterReturn
        },
        mobilePreviewLines: [
          { label: '处置状态', value: `已归还 · ${returnDetails.equipmentStatusAfterReturn}`, emphasis: 'positive' },
          { label: '归属科室', value: returnedEq.ownerDepartment || returnedEq.department },
          { label: '验收接收人', value: returnDetails.returnReceiverName },
          { label: '归还核验', value: returnDetails.returnNotes || '外观及功能核验合格' }
        ],
        operatorName: returnDetails.returnReceiverName || currentUser?.name || '医工调配员',
        operatorRole: currentUser?.role || '医学工程科'
      });
    }

    setReturnModalEquipment(null);

    if (shouldPrint) {
      const eq = equipmentList.find(e => e.id === equipmentId);
      if (eq && eq.currentLoan) {
        const rec: EquipmentLoanRecord = {
          ...eq.currentLoan,
          loanStatus: 'returned',
          actualReturnTime: returnDetails.actualReturnTime,
          returnReceiverName: returnDetails.returnReceiverName,
          returnNotes: returnDetails.returnNotes
        };
        setPrintVoucherModalData({
          equipment: eq,
          loanRecord: rec,
          mode: 'return'
        });
      }
    }
  };

  // Transfer Modal State
  const [isTransferModalOpen, setIsTransferModalOpen] = useState<boolean>(false);
  const [transferEquipmentList, setTransferEquipmentList] = useState<MedicalEquipment[]>([]);

  const handleOpenQrModal = (
    specificItems?: MedicalEquipment[],
    mode: PrintableAssetDomain = 'medical'
  ) => {
    const items =
      specificItems && specificItems.length > 0
        ? specificItems
        : (() => {
            const selected = medicalDeviceLedgerEquipment.filter((eq) => selectedIds.includes(eq.id));
            return selected.length > 0 ? selected : filteredEquipment.slice(0, 10);
          })();
    if (items.length === 0) return;
    printCenterRef.current?.openEquipmentPrint(items, { domain: mode });
  };

  const handleOpenTransferModal = () => {
    if (!canEditEquipment(currentUser)) {
      showToast('权限不足：当前角色无权执行科室调拨', 'warning');
      return;
    }
    const selected = medicalDeviceLedgerEquipment.filter((eq) => selectedIds.includes(eq.id));
    if (selected.length === 0) {
      showToast('请先勾选需要进行科室调拨的设备！', 'warning');
      return;
    }
    setTransferEquipmentList(selected);
    setIsTransferModalOpen(true);
  };

  const handleConfirmTransfer = async (
    ids: string[],
    newDept: string,
    newBuilding: string,
    newFloor: string,
    newPhone: string,
    newManager: string,
    reason: string
  ) => {
    const locationStr = `${newBuilding} ${newFloor}F`;
    const updated = equipmentList.map((eq) => {
      if (ids.includes(eq.id)) {
        return {
          ...eq,
          department: newDept,
          location: locationStr,
          building: newBuilding,
          floor: newFloor,
          nursePhone: newPhone,
          departmentPhone: newPhone,
          manager: newManager,
          notes: `${eq.notes ? eq.notes + ' | ' : ''}科室调拨: ${eq.department} -> ${newDept} (${reason})`
        };
      }
      return eq;
    });

    setEquipmentList(updated);

    // Save to backend
    try {
      const itemsToUpdate = updated.filter((eq) => ids.includes(eq.id));
      await fetch('/api/equipment/batch', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ items: itemsToUpdate, overwrite: false })
      });

      itemsToUpdate.slice(0, 20).forEach((item) => {
        const beforeEq = equipmentList.find((e) => e.id === item.id);
        void enqueueBidirectionalWritebackSafe({
          scenario: 'equipment_ledger',
          eventAction: 'batch_transfer',
          eventLabel: `批量科室调拨：${beforeEq?.department || '原科室'} → ${newDept}`,
          businessEntityId: item.id,
          businessTitle: `${item.name} 科室调拨与地点变更`,
          equipmentId: item.id,
          equipmentName: item.name,
          equipmentModel: item.model,
          department: newDept,
          codeId: item.codeId,
          rawFields: {
            equipmentId: item.id,
            changeTypeLabel: '跨科室调拨',
            departmentAfter: newDept,
            locationAfter: locationStr,
            statusAfter: item.status,
            calibrationExpiry: item.nextCalibrationDate || '—',
            changeReason: reason || '院内资产统筹调拨',
            operatedAt: new Date().toLocaleString('zh-CN', { hour12: false })
          },
          subcodeUpdates: {
            department: newDept,
            location: locationStr,
            status: item.status
          },
          mobilePreviewLines: [
            { label: '变更类型', value: '跨科室调拨', emphasis: 'accent' },
            { label: '调入科室', value: newDept, emphasis: 'positive' },
            { label: '最新位置', value: locationStr },
            { label: '调拨原因', value: reason || '院内资产调拨' }
          ],
          operatorName: currentUser?.name || newManager || '资产管理员',
          operatorRole: currentUser?.role || '医学装备科'
        });
      });
    } catch (err) {
      console.warn('Failed to save batch transfer to server', err);
    }
  };

  const handleBatchImport = async (importedItems: MedicalEquipment[], overwrite: boolean) => {
    try {
      const res = await fetch('/api/equipment/batch', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ items: importedItems, overwrite })
      });
      const json = await res.json();
      if (json.success && json.data) {
        setEquipmentList(json.data);
      } else {
        if (overwrite) {
          setEquipmentList(importedItems);
        } else {
          const incomingIds = new Set(importedItems.map(i => i.id));
          setEquipmentList(prev => [...importedItems, ...prev.filter(e => !incomingIds.has(e.id))]);
        }
      }
    } catch {
      if (overwrite) {
        setEquipmentList(importedItems);
      } else {
        const incomingIds = new Set(importedItems.map(i => i.id));
        setEquipmentList(prev => [...importedItems, ...prev.filter(e => !incomingIds.has(e.id))]);
      }
    }
  };

  // Fetch data from server on boot
  const fetchEquipmentData = async () => {
    try {
      const [eqRes, topRes] = await Promise.all([
        fetch('/api/equipment'),
        fetch('/api/laminar/topology').catch(() => null)
      ]);
      const json = await eqRes.json();
      if (json.success && json.data) {
        setEquipmentList(json.data);
        if (json.stats) {
          setStats(json.stats);
        }
      }
      if (topRes) {
        const topJson = await topRes.json().catch(() => null);
        if (topJson?.success && Array.isArray(topJson.rooms) && topJson.rooms.length > 0) {
          setLaminarRooms(topJson.rooms);
        }
      }
    } catch (err) {
      console.warn('API connection failed, falling back to local memory store', err);
    }
  };

  useEffect(() => {
    if (!currentUser) return;

    let lastSyncAt = Date.now();
    const silentSync = (force = false) => {
      const now = Date.now();
      if (!force && now - lastSyncAt < 15000) return;
      lastSyncAt = now;
      fetchEquipmentData();
    };

    fetchEquipmentData();
    // 兜底捕获服务端启动 1.5s 异步 RDS 对账结果，避免首屏加载早于后端同步完成
    const bootCatchupTimer = setTimeout(() => {
      silentSync(true);
    }, 2800);

    // 切回页面或网络恢复时自动静默同步，无需人工手动刷新
    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        silentSync(false);
      }
    };
    const handleOnline = () => silentSync(true);
    const backgroundSyncTimer = setInterval(() => {
      if (document.visibilityState === 'visible') {
        silentSync(false);
      }
    }, 60000);

    const handleRefresh = () => {
      silentSync(true);
    };
    window.addEventListener('medical_equipment_updated', handleRefresh);
    window.addEventListener('medtech:equipment-updated', handleRefresh);
    window.addEventListener('caoliao_repair_received', handleRefresh);
    window.addEventListener('work_orders_updated', handleRefresh);
    document.addEventListener('visibilitychange', handleVisibilityChange);
    window.addEventListener('online', handleOnline);
    return () => {
      clearTimeout(bootCatchupTimer);
      clearInterval(backgroundSyncTimer);
      window.removeEventListener('medical_equipment_updated', handleRefresh);
      window.removeEventListener('medtech:equipment-updated', handleRefresh);
      window.removeEventListener('caoliao_repair_received', handleRefresh);
      window.removeEventListener('work_orders_updated', handleRefresh);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('online', handleOnline);
    };
  }, [currentUser?.id]);

  // Recalculate stats whenever equipmentList changes locally
  useEffect(() => {
    const userDept = getUserDepartment(currentUser);
    const isRestricted = isDepartmentRestricted(currentUser);
    const targetList = (isRestricted && userDept)
      ? equipmentList.filter(e => isEquipmentBelongingToDepartment(e, userDept))
      : equipmentList;

    const totalCount = targetList.length;
    const normalCount = targetList.filter(e => e.status === '正常运行').length;
    const maintenanceCount = targetList.filter(e => e.status === '维护保养中').length;
    const faultCount = targetList.filter(e => e.status === '故障待修').length;
    const decommissionedCount = targetList.filter(e => e.status === '停用/报废').length;
    const totalValue = targetList.reduce((sum, e) => sum + e.purchasePrice, 0);

    let monthlyRepairCost = 0;
    targetList.forEach(e => {
      (e.repairRecords || []).forEach(r => {
        monthlyRepairCost += r.cost || 0;
      });
    });

    setStats({
      totalCount,
      normalCount,
      maintenanceCount,
      faultCount,
      decommissionedCount,
      totalValue,
      monthlyRepairCost
    });
  }, [equipmentList, currentUser]);

  // 科室专属技术台账数据范围严格隔离：不同科室只能查看自己科室的设备（含在册自有资产及从应急库借调在用的机具）
  const userAccessibleEquipment = useMemo(() => {
    const userDept = getUserDepartment(currentUser);
    if (isDepartmentRestricted(currentUser) && userDept) {
      return equipmentList.filter(e => isEquipmentBelongingToDepartment(e, userDept));
    }
    return equipmentList;
  }, [equipmentList, currentUser]);

  // 医疗器械台账专属数据源：严格剔除非医设备（非医设备统一归口至「非医设备台账」）
  const medicalDeviceLedgerEquipment = useMemo(
    () => userAccessibleEquipment.filter((item) => !isNonMedicalSpecialEquipment(item)),
    [userAccessibleEquipment]
  );

  // Filtered and Sorted Medical Equipment List (never includes non-medical equipment)
  const filteredEquipment = useMemo(() => {
    const list = medicalDeviceLedgerEquipment.filter((item) => {
      const kw = filterState.keyword.toLowerCase().trim();
      const ownerDept = item.ownerDepartment || item.department;
      const isCurrentlyBorrowed = Boolean(item.currentLoan && item.currentLoan.loanStatus !== 'returned');
      const borrowingDept = item.currentLoan?.borrowingDepartment;

      const matchesKeyword =
        !kw ||
        item.id.toLowerCase().includes(kw) ||
        item.name.toLowerCase().includes(kw) ||
        item.sn.toLowerCase().includes(kw) ||
        item.model.toLowerCase().includes(kw) ||
        (item.internalNo && item.internalNo.toLowerCase().includes(kw)) ||
        (item.assetNo && item.assetNo.toLowerCase().includes(kw)) ||
        (item.contractNo && item.contractNo.toLowerCase().includes(kw)) ||
        (item.assetOwnership && item.assetOwnership.toLowerCase().includes(kw)) ||
        (item.codeId && item.codeId.toLowerCase().includes(kw)) ||
        (item.usageLocation && item.usageLocation.toLowerCase().includes(kw)) ||
        item.manufacturer.toLowerCase().includes(kw) ||
        item.category.toLowerCase().includes(kw) ||
        (item.level1Category && item.level1Category.toLowerCase().includes(kw)) ||
        (item.level2Category && item.level2Category.toLowerCase().includes(kw)) ||
        (item.building && item.building.toLowerCase().includes(kw)) ||
        (item.floor && item.floor.toLowerCase().includes(kw)) ||
        (item.calibrationUnit && item.calibrationUnit.toLowerCase().includes(kw)) ||
        (item.calibrationCertificateNo && item.calibrationCertificateNo.toLowerCase().includes(kw)) ||
        (ownerDept && ownerDept.toLowerCase().includes(kw)) ||
        (borrowingDept && borrowingDept.toLowerCase().includes(kw)) ||
        (item.currentLoan?.borrowerName && item.currentLoan.borrowerName.toLowerCase().includes(kw)) ||
        (item.nursePhone && item.nursePhone.toLowerCase().includes(kw)) ||
        (item.repairRecords || []).some((r: any) =>
          (r.recordNo && String(r.recordNo).toLowerCase().includes(kw)) ||
          (r.id && String(r.id).toLowerCase().includes(kw)) ||
          (r.faultDescription && String(r.faultDescription).toLowerCase().includes(kw))
        );

      let matchesDept = true;
      if (filterState.department) {
        if (filterState.deptScopeMode === 'in_use') {
          matchesDept = (!isCurrentlyBorrowed && ownerDept === filterState.department) || (isCurrentlyBorrowed && borrowingDept === filterState.department);
        } else {
          matchesDept = (ownerDept === filterState.department) || (isCurrentlyBorrowed && borrowingDept === filterState.department);
        }
      }

      let matchesLoan = true;
      if (filterState.loanStatus) {
        if (filterState.loanStatus === 'self_use') {
          matchesLoan = !isCurrentlyBorrowed;
        } else if (filterState.loanStatus === 'lent_out') {
          matchesLoan = isCurrentlyBorrowed;
        } else if (filterState.loanStatus === 'borrowed_in') {
          if (filterState.department) {
            matchesLoan = isCurrentlyBorrowed && borrowingDept === filterState.department;
          } else {
            matchesLoan = isCurrentlyBorrowed;
          }
        } else if (filterState.loanStatus === 'overdue') {
          matchesLoan = isCurrentlyBorrowed && item.currentLoan?.loanStatus === 'overdue';
        }
      }

      const matchesStatus = !filterState.status || item.status === filterState.status;
      
      const matchesCategory = (() => {
        if (!filterState.category) return true;
        const sel = filterState.category.trim();
        const selCodeMatch = sel.match(/^(\d{2})/);
        const selCode = selCodeMatch ? selCodeMatch[1] : '';
        const selClean = sel.replace(/^\d{2}\s*/, '').trim();

        // 1. Match by 2-digit categoryNo
        if (selCode && item.categoryNo === selCode) return true;

        // 2. Match by category name
        if (item.category === sel) return true;
        if (item.category) {
          const itemClean = item.category.replace(/^\d{2}\s*/, '').trim();
          if (itemClean === selClean) return true;
          if (selClean && (itemClean.includes(selClean) || selClean.includes(itemClean))) return true;
          if (item.category.includes(sel) || sel.includes(item.category)) return true;
        }
        return false;
      })();

      const matchesLevel1 = (() => {
        if (!filterState.level1Category) return true;
        const selL1 = filterState.level1Category.trim();
        const selL1CodeMatch = selL1.match(/^(\d{2}-\d{2})/);
        const selL1Code = selL1CodeMatch ? selL1CodeMatch[1] : '';
        const selL1Clean = selL1.replace(/^\d{2}-\d{2}\s*/, '').trim();

        if (selL1Code && (item.level1No === selL1Code || (item.categoryNo ? `${item.categoryNo}-${item.level1No}` === selL1Code : false))) return true;
        if (item.level1Category === selL1) return true;
        if (item.level1Category && selL1Clean && (item.level1Category.includes(selL1Clean) || selL1Clean.includes(item.level1Category))) return true;
        return false;
      })();

      let matchesValidity = true;
      if (filterState.validityRisk) {
        const vInfo = getEquipmentValidityInfo(item);
        if (filterState.validityRisk === 'high') {
          matchesValidity = vInfo.riskLevel === 'high';
        } else if (filterState.validityRisk === 'medium') {
          matchesValidity = vInfo.riskLevel === 'medium';
        } else if (filterState.validityRisk === 'low') {
          matchesValidity = vInfo.riskLevel === 'low';
        } else if (filterState.validityRisk === 'warning') {
          matchesValidity = vInfo.riskLevel === 'high' || vInfo.riskLevel === 'medium';
        }
      }

      let matchesCalibration = true;
      if (filterState.calibrationStatus) {
        const calInfo = getEquipmentCalibrationInfo(item);
        if (filterState.calibrationStatus === 'valid') {
          matchesCalibration = calInfo.statusType === 'valid';
        } else if (filterState.calibrationStatus === 'due_soon') {
          matchesCalibration = calInfo.statusType === 'due_soon';
        } else if (filterState.calibrationStatus === 'overdue') {
          matchesCalibration = calInfo.statusType === 'overdue';
        } else if (filterState.calibrationStatus === 'exempt') {
          matchesCalibration = calInfo.statusType === 'exempt';
        } else if (filterState.calibrationStatus === 'warning') {
          matchesCalibration = calInfo.statusType === 'due_soon' || calInfo.statusType === 'overdue';
        }
      }

      let matchesOverdue = true;
      if (filterState.overdueStatus) {
        const vInfo = getEquipmentValidityInfo(item);
        if (filterState.overdueStatus === 'all_overdue') {
          matchesOverdue = vInfo.isExpired;
        } else if (filterState.overdueStatus === 'filed_permitted') {
          matchesOverdue = vInfo.isExpired && vInfo.isFilingActive;
        } else if (filterState.overdueStatus === 'unfiled_pending') {
          matchesOverdue = vInfo.isExpired && !vInfo.isFilingActive;
        } else if (filterState.overdueStatus === 'near_expiry') {
          matchesOverdue = !vInfo.isExpired && vInfo.isExpiringSoon;
        }
      }

      // 视图模式专属一键快速筛选过滤 (例如：待维修、高价值、有照片、低健康分、计量待校准等)
      let matchesQuickFilter = true;
      if (filterState.quickFilter && filterState.quickFilter !== 'all') {
        const qKey = filterState.quickFilter;
        if (qKey === 'pending_repair') {
          // 待维修：故障待修 或 维护保养中
          matchesQuickFilter = item.status === '故障待修' || item.status === '维护保养中';
        } else if (qKey === 'high_value') {
          // 高价值设备：原值 >= 50万元
          matchesQuickFilter = (item.purchasePrice || 0) >= 500000;
        } else if (qKey === 'with_real_photo') {
          // 有实物照片
          matchesQuickFilter = Boolean(item.photoUrl || (item.devicePhotos && item.devicePhotos.length > 0));
        } else if (qKey === 'overdue_service') {
          // 超期/近失效
          const vInfo = getEquipmentValidityInfo(item);
          matchesQuickFilter = vInfo.isExpired || vInfo.isExpiringSoon || vInfo.isFilingActive;
        } else if (qKey === 'low_health') {
          // 健康评分预警 (<80分)
          const health = getEquipmentHealthScore(item);
          matchesQuickFilter = health.score < 80;
        } else if (qKey === 'calibration_due') {
          // 计量待校准 (到期或临期)
          const calInfo = getEquipmentCalibrationInfo(item);
          matchesQuickFilter = calInfo.statusType === 'due_soon' || calInfo.statusType === 'overdue';
        } else if (qKey === 'in_loan') {
          // 借调流转中
          matchesQuickFilter = Boolean(item.currentLoan && item.currentLoan.loanStatus !== 'returned');
        }
      }

      return matchesKeyword && matchesDept && matchesLoan && matchesStatus && matchesCategory && matchesLevel1 && matchesValidity && matchesCalibration && matchesOverdue && matchesQuickFilter;
    });

    const field = filterState.sortField;
    const order = filterState.sortOrder || 'asc';
    const mult = order === 'asc' ? 1 : -1;

    if (!field) return list;

    return [...list].sort((a, b) => {
      if (field === 'id') {
        const numA = parseInt(a.id, 10);
        const numB = parseInt(b.id, 10);
        if (!isNaN(numA) && !isNaN(numB)) {
          return (numA - numB) * mult;
        }
        return a.id.localeCompare(b.id, 'zh-CN', { numeric: true }) * mult;
      }
      if (field === 'categoryNo') {
        const cA = a.categoryNo || '';
        const cB = b.categoryNo || '';
        if (cA !== cB) return cA.localeCompare(cB, 'zh-CN', { numeric: true }) * mult;
        const l1A = a.level1No || '';
        const l1B = b.level1No || '';
        if (l1A !== l1B) return l1A.localeCompare(l1B, 'zh-CN', { numeric: true }) * mult;
        return (a.level2No || '').localeCompare(b.level2No || '', 'zh-CN', { numeric: true }) * mult;
      }
      if (field === 'level1No') {
        const l1A = a.level1No || '';
        const l1B = b.level1No || '';
        if (l1A !== l1B) return l1A.localeCompare(l1B, 'zh-CN', { numeric: true }) * mult;
        return (a.level2No || '').localeCompare(b.level2No || '', 'zh-CN', { numeric: true }) * mult;
      }
      if (field === 'level2No') {
        return (a.level2No || '').localeCompare(b.level2No || '', 'zh-CN', { numeric: true }) * mult;
      }
      if (field === 'category') {
        return (a.category || '').localeCompare(b.category || '', 'zh-CN') * mult;
      }
      if (field === 'level1Category') {
        return (a.level1Category || '').localeCompare(b.level1Category || '', 'zh-CN') * mult;
      }
      if (field === 'level2Category') {
        return (a.level2Category || '').localeCompare(b.level2Category || '', 'zh-CN') * mult;
      }
      if (field === 'enableDate') {
        const tA = new Date(a.enableDate || '1970/1/1').getTime();
        const tB = new Date(b.enableDate || '1970/1/1').getTime();
        return (tA - tB) * mult;
      }
      if (field === 'manufactureDate') {
        const tA = new Date(a.manufactureDate || '1970/1/1').getTime();
        const tB = new Date(b.manufactureDate || '1970/1/1').getTime();
        return (tA - tB) * mult;
      }
      if (field === 'name') {
        return (a.name || '').localeCompare(b.name || '', 'zh-CN') * mult;
      }
      if (field === 'sn') {
        return (a.sn || '').localeCompare(b.sn || '', 'zh-CN') * mult;
      }
      if (field === 'department') {
        return (a.department || '').localeCompare(b.department || '', 'zh-CN') * mult;
      }
      if (field === 'building') {
        return (a.building || '').localeCompare(b.building || '', 'zh-CN', { numeric: true }) * mult;
      }
      if (field === 'floor') {
        const fA = parseFloat(a.floor || '0');
        const fB = parseFloat(b.floor || '0');
        if (!isNaN(fA) && !isNaN(fB)) {
          return (fA - fB) * mult;
        }
        return (a.floor || '').localeCompare(b.floor || '', 'zh-CN', { numeric: true }) * mult;
      }
      if (field === 'purchasePrice') {
        const pA = a.purchasePrice ?? 0;
        const pB = b.purchasePrice ?? 0;
        return (pA - pB) * mult;
      }
      if (field === 'repairCount') {
        const countA = a.repairRecords?.length || a.repairCount || 0;
        const countB = b.repairRecords?.length || b.repairCount || 0;
        return (countA - countB) * mult;
      }
      if (field === 'repairCost') {
        const costA = a.repairRecords?.reduce((sum, r) => sum + (r.cost || 0), 0) || 0;
        const costB = b.repairRecords?.reduce((sum, r) => sum + (r.cost || 0), 0) || 0;
        return (costA - costB) * mult;
      }
      if (field === 'status') {
        return (a.status || '').localeCompare(b.status || '', 'zh-CN') * mult;
      }
      if (field === 'internalNo') {
        return (a.internalNo || '').localeCompare(b.internalNo || '', 'zh-CN', { numeric: true }) * mult;
      }
      if (field === 'assetNo') {
        return (a.assetNo || '').localeCompare(b.assetNo || '', 'zh-CN', { numeric: true }) * mult;
      }
      if (field === 'codeId') {
        return (a.codeId || '').localeCompare(b.codeId || '', 'zh-CN', { numeric: true }) * mult;
      }
      if (field === 'assetOwnership') {
        return (a.assetOwnership || '').localeCompare(b.assetOwnership || '', 'zh-CN') * mult;
      }
      if (field === 'usageLocation') {
        return (a.usageLocation || '').localeCompare(b.usageLocation || '', 'zh-CN') * mult;
      }

      return 0;
    });
  }, [medicalDeviceLedgerEquipment, filterState]);

  // 医疗器械台账 KPI 统计口径：严格仅统计医疗器械（非医设备统一归口至非医设备台账）
  const statsScopeEquipment = filteredEquipment;

  // Dynamically calculate stats based on current filtered & scoped equipment
  const filteredStats = useMemo(() => {
    const totalCount = statsScopeEquipment.length;
    const normalCount = statsScopeEquipment.filter(e => e.status === '正常运行').length;
    const maintenanceCount = statsScopeEquipment.filter(e => e.status === '维护保养中').length;
    const faultCount = statsScopeEquipment.filter(e => e.status === '故障待修').length;
    const decommissionedCount = statsScopeEquipment.filter(e => e.status === '停用/报废').length;
    const totalValue = statsScopeEquipment.reduce((sum, e) => sum + e.purchasePrice, 0);

    let monthlyRepairCost = 0;
    statsScopeEquipment.forEach(e => {
      e.repairRecords?.forEach(r => {
        monthlyRepairCost += r.cost || 0;
      });
    });

    return {
      totalCount,
      normalCount,
      maintenanceCount,
      faultCount,
      decommissionedCount,
      totalValue,
      monthlyRepairCost
    };
  }, [statsScopeEquipment]);

  // Paginated equipment list
  const paginatedEquipment = useMemo(() => {
    const start = (currentPage - 1) * pageSize;
    return filteredEquipment.slice(start, start + pageSize);
  }, [filteredEquipment, currentPage, pageSize]);

  // Handlers
  const handleSortFieldChange = (field: SortField) => {
    setFilterState(prev => {
      if (prev.sortField === field) {
        return {
          ...prev,
          sortOrder: prev.sortOrder === 'asc' ? 'desc' : 'asc'
        };
      } else {
        return {
          ...prev,
          sortField: field,
          sortOrder: 'asc'
        };
      }
    });
  };

  const handleResetFilters = () => {
    const userDept = getUserDepartment(currentUser);
    const isRestricted = isDepartmentRestricted(currentUser);
    setFilterState({
      keyword: '',
      department: isRestricted && userDept ? userDept : '',
      status: '',
      category: '',
      level1Category: '',
      assetCategoryType: 'medical',
      quickFilter: 'all',
      sortField: 'categoryNo',
      sortOrder: 'asc'
    });
    setCurrentPage(1);
  };

  const handleToggleSelectAll = () => {
    if (selectedIds.length === paginatedEquipment.length) {
      setSelectedIds([]);
    } else {
      setSelectedIds(paginatedEquipment.map(item => item.id));
    }
  };

  const handleToggleSelectRow = (id: string) => {
    setSelectedIds(prev =>
      prev.includes(id) ? prev.filter(i => i !== id) : [...prev, id]
    );
  };

  // Add / Edit Equipment (supports one-click Save + Visual Library Binding + Caoliao OpenAPI V2 Mint)
  const bindVisualReferencesToEquipment = async (
    equipmentId: string,
    photos: PendingVisualBindingPhoto[],
    profilePatch?: NameplateApplyPayload['profilePatch']
  ) => {
    if (!equipmentId || !Array.isArray(photos) || photos.length === 0) return;
    try {
      await fetch(`/api/visual-recognition/equipment/${encodeURIComponent(equipmentId)}/references`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          photos,
          profilePatch,
          syncToMainPhoto: true,
          autoAnalyze: false
        })
      });
    } catch {
      // Non-fatal: equipment record itself is already saved
    }
  };

  const handleCreateEquipmentFromVisualIntake = async (payload: NameplateApplyPayload) => {
    if (!canAddEquipment(currentUser)) {
      showToast('权限不足：当前角色无权新增设备建卡', 'warning');
      throw new Error('权限不足：当前角色无权新增设备建卡');
    }
    const randomId = (10000 + Math.floor(Math.random() * 89000)).toString();
    const defaultDept = departments[0]?.name || '急诊科';
    const baseEquipment: MedicalEquipment = {
      id: randomId,
      assetNo: `ZC-${new Date().getFullYear()}-${randomId}`,
      assetOwnership: '医院自有',
      codeId: '',
      internalNo: '',
      categoryNo: '06',
      category: '医用成像器械',
      level1No: '01',
      level1Category: '诊断X射线机',
      level2No: '01',
      level2Category: '血管造影X射线机',
      name: '',
      model: '',
      sn: '',
      manufacturer: '',
      enableDate: new Date().toISOString().split('T')[0].replace(/-/g, '/'),
      productValidity: '10',
      calibration: 'Yes',
      calibrationUnit: '市级',
      department: defaultDept,
      building: '',
      floor: '',
      nursePhone: '',
      manager: currentUser?.name || '设备管理员',
      status: '正常运行',
      purchasePrice: 0,
      location: '',
      ...payload.equipmentPatch
    } as MedicalEquipment;

    let processed = enrichEquipmentWithMasterData(baseEquipment, departments, false);
    processed = enrichEquipmentWithMetrologyPolicy(processed, DEFAULT_METROLOGY_CATALOGUE);

    const res = await fetch('/api/equipment', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(processed)
    });
    const json = await res.json();
    if (!res.ok || !json.success || !json.data) {
      throw new Error(json.error || '新建设备台账失败');
    }
    const savedDevice: MedicalEquipment = json.data;
    setEquipmentList(prev => [savedDevice, ...prev]);

    if (payload.bindingPhotos.length > 0) {
      await bindVisualReferencesToEquipment(savedDevice.id, payload.bindingPhotos, payload.profilePatch);
    }
    showToast(`视觉建档成功：设备【${savedDevice.name}】已入库并绑定 ${payload.bindingPhotos.length} 张外观/铭牌照`, 'success');
  };

  const handleSaveEquipment = async (
    data: Partial<MedicalEquipment>,
    options?: {
      autoMintAndPrint?: boolean;
      visualBindings?: {
        photos: PendingVisualBindingPhoto[];
        profilePatch?: NameplateApplyPayload['profilePatch'];
      };
    }
  ) => {
    if (editingDevice && !canEditEquipment(currentUser)) {
      showToast('权限不足：当前角色无权修改设备台账档案', 'warning');
      return;
    }
    if (!editingDevice && !canAddEquipment(currentUser)) {
      showToast('权限不足：当前角色无权新增设备建卡', 'warning');
      return;
    }
    if (editingDevice) {
      // Edit
      try {
        const res = await fetch(`/api/equipment/${editingDevice.id}`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(data)
        });
        if (!res.ok) return;
        const json = await res.json();
        if (json.success && json.data) {
          setEquipmentList(prev => prev.map(e => e.id === editingDevice.id ? json.data : e));
        } else {
          setEquipmentList(prev => prev.map(e => e.id === editingDevice.id ? { ...e, ...data } as MedicalEquipment : e));
        }
      } catch (err) {
        setEquipmentList(prev => prev.map(e => e.id === editingDevice.id ? { ...e, ...data } as MedicalEquipment : e));
      }
    } else {
      // Add
      let savedDevice: MedicalEquipment | null = null;
      try {
        const res = await fetch('/api/equipment', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(data)
        });
        if (!res.ok) return;
        const json = await res.json();
        if (json.success && json.data) {
          savedDevice = json.data;
          setEquipmentList(prev => [json.data, ...prev]);
        } else {
          fetchEquipmentData();
        }
      } catch (err) {
        fetchEquipmentData();
      }

      if (savedDevice && options?.visualBindings && options.visualBindings.photos.length > 0) {
        await bindVisualReferencesToEquipment(
          savedDevice.id,
          options.visualBindings.photos,
          options.visualBindings.profilePatch
        );
        showToast(
          `设备【${savedDevice.name}】建档成功，并已自动绑定 ${options.visualBindings.photos.length} 张铭牌/外观参考图`,
          'success'
        );
      }

      if (savedDevice && options?.autoMintAndPrint) {
        showToast(`设备「${savedDevice.name}」已入库，正在调用草料 OpenAPI V2 自动生码...`, 'info');
        try {
          const mintRes = await fetch('/api/caoliao/v2/create-codes', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              equipmentIds: [savedDevice.id],
              templateId: '131886095'
            })
          });
          const mintText = await mintRes.text();
          let mintJson: any = {};
          try {
            mintJson = JSON.parse(mintText);
          } catch {
            mintJson = { success: false, error: `生码接口返回异常 (HTTP ${mintRes.status})` };
          }
          if (mintRes.ok && mintJson.success && Array.isArray(mintJson.data?.updatedEquipments) && mintJson.data.updatedEquipments.length > 0) {
            const mintedDevice: MedicalEquipment = mintJson.data.updatedEquipments[0];
            setEquipmentList(prev => prev.map(e => e.id === mintedDevice.id ? mintedDevice : e));
            showToast(`生码成功 (code_id: ${mintedDevice.codeId})！已打开标牌打印窗口，可直接打印贴码。`, 'success');
            handleOpenQrModal([mintedDevice]);
          } else {
            showToast(mintJson.error || '设备已建档，但草料云端生码未完成，您可在打印窗口一键重试生码。', 'warning');
            handleOpenQrModal([savedDevice]);
          }
        } catch {
          showToast('设备已建档，草料云端生码请求异常，您可在打印窗口点击「一键调用草料正式生码」。', 'warning');
          handleOpenQrModal([savedDevice]);
        }
      }
    }
    setEditingDevice(null);
  };

  // 同型号单台/批量入库建档（复用独立资产入库服务模块 + 全局打印中心）
  const handleBatchIntakeEquipment = async (payload: EquipmentBatchIntakeSubmitPayload) => {
    if (!canAddEquipment(currentUser)) {
      showToast('权限不足：当前角色无权新增设备入库建档', 'warning');
      throw new Error('当前登录账号无权执行新增设备入库建档');
    }

    await submitEquipmentBatchIntake(payload, {
      onToast: (message, type) => showToast(message, type || 'info'),
      onEquipmentCreated: (createdItems) => setEquipmentList((prev) => [...createdItems, ...prev]),
      onEquipmentUpdated: (updatedItems) => {
        const byId = new Map(updatedItems.map((item) => [item.id, item]));
        setEquipmentList((prev) => prev.map((e) => byId.get(e.id) || e));
      },
      onBindVisualReferences: bindVisualReferencesToEquipment,
      onNavigateAfterSubmit: (targetTab) => {
        setIntakeInitialDepartment(undefined);
        setActiveTab(targetTab);
      },
      onOpenPrintModal: (items, domain) => {
        printCenterRef.current?.openEquipmentPrint(items, { domain });
      }
    });
  };

  // 同型号单台/批量终端入库建档（复用独立资产入库服务模块 + 全局打印中心）
  const handleBatchIntakeTerminals = async (payload: TerminalBatchIntakeSubmitPayload) => {
    if (!canAddEquipment(currentUser)) {
      showToast('权限不足：当前角色无权新增终端入库建档', 'warning');
      throw new Error('当前登录账号无权执行新增终端入库建档');
    }

    await submitTerminalBatchIntake(payload, {
      onToast: (message, type) => showToast(message, type || 'info'),
      onNavigateAfterSubmit: (targetTab) => {
        setIntakeInitialDepartment(undefined);
        setActiveTab(targetTab);
      },
      onOpenTerminalPrintModal: (terminals) => {
        printCenterRef.current?.openTerminalPrint(terminals);
      }
    });
  };

  // Delete Equipment
  const handleDeleteEquipment = async (id: string) => {
    if (!canDeleteEquipment(currentUser)) {
      showToast('权限不足：当前角色无权删除或报废设备台账', 'warning');
      return;
    }
    if (window.confirm('确定将该设备从台账中永久移除吗？此操作不可撤销。')) {
      try {
        const res = await fetch(`/api/equipment/${id}`, { method: 'DELETE' });
        if (!res.ok) return;
        setEquipmentList(prev => prev.filter(e => e.id !== id));
      } catch (err) {
        setEquipmentList(prev => prev.filter(e => e.id !== id));
      }
    }
  };

  // Submit Repair Record
  const handleSubmitRepair = async (repairData: any) => {
    try {
      const res = await fetch(`/api/equipment/${repairData.equipmentId}/repair`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...repairData,
          reporterName: repairData.reporterName || currentUser?.name || repairData.technician,
          reporterPhone: repairData.reporterPhone || currentUser?.phone || ''
        })
      });
      const json = await res.json();
      if (json.success && json.data) {
        setEquipmentList(prev => prev.map(e => e.id === repairData.equipmentId ? json.data : e));
        window.dispatchEvent(new CustomEvent('work_orders_updated', { detail: json.workOrder }));
        window.dispatchEvent(new CustomEvent('medical_equipment_updated'));
      } else {
        fetchEquipmentData();
      }
    } catch (err) {
      fetchEquipmentData();
    }
  };

  // Partner Handlers
  const handleOpenPartnerByName = (partnerName: string) => {
    if (!partnerName || partnerName === '-' || partnerName === '免检') return;
    const profile = findOrCreatePartnerProfile(partnerName, partners, userAccessibleEquipment);
    setSelectedPartnerDetail(profile);
  };

  const handleSavePartner = (partner: PartnerOrganization) => {
    setPartners(prev => {
      const idx = prev.findIndex(p => p.id === partner.id);
      if (idx >= 0) {
        const next = [...prev];
        next[idx] = partner;
        return next;
      }
      return [partner, ...prev];
    });
    fetch('/api/partners', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(partner)
    }).catch(err => console.error('Failed to save partner to backend', err));
    setIsAddPartnerModalOpen(false);
    setEditingPartner(null);
  };

  const handleDeletePartner = (partnerId: string) => {
    if (window.confirm('确定要删除该往来单位档案吗？')) {
      setPartners(prev => prev.filter(p => p.id !== partnerId));
      fetch(`/api/partners/${encodeURIComponent(partnerId)}`, {
        method: 'DELETE'
      }).catch(err => console.error('Failed to delete partner on backend', err));
      if (selectedPartnerDetail?.id === partnerId) {
        setSelectedPartnerDetail(null);
      }
    }
  };

  // Status Change
  const handleSubmitStatusChange = async (id: string, newStatus: EquipmentStatus, reason: string, operator: string) => {
    if (!canChangeEquipmentStatus(currentUser)) {
      showToast('权限不足：仅医工人员或系统管理员可变更设备运行状态', 'warning');
      return;
    }
    try {
      const res = await fetch(`/api/equipment/${id}/status`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ newStatus, reason, operator })
      });
      if (!res.ok) return;
      const json = await res.json();
      if (json.success && json.data) {
        setEquipmentList(prev => prev.map(e => e.id === id ? json.data : e));
        if (detailDevice && detailDevice.id === id) {
          setDetailDevice(json.data);
        }
        showToast(
          newStatus === '正常运行'
            ? `✅ 设备【${json.data.name}】已成功排除故障，恢复正常运行！`
            : `设备【${json.data.name}】状态已更新为【${newStatus}】`
        );
        fetchEquipmentData();
      } else {
        fetchEquipmentData();
      }
    } catch (err) {
      fetchEquipmentData();
    }
  };

  // Batch Actions
  const handleBatchDelete = () => {
    if (!canDeleteEquipment(currentUser)) {
      showToast('权限不足：当前角色无权批量删除设备台账', 'warning');
      return;
    }
    if (selectedIds.length === 0) return;
    if (confirm(`确定要删除选中的 ${selectedIds.length} 台设备台账记录吗？`)) {
      setEquipmentList(prev => prev.filter(item => !selectedIds.includes(item.id)));
      setSelectedIds([]);
    }
  };

  const handleBatchStatusChange = async (newStatus: EquipmentStatus) => {
    if (!canChangeEquipmentStatus(currentUser)) {
      showToast('权限不足：仅医工人员或系统管理员可批量变更设备状态', 'warning');
      return;
    }
    if (selectedIds.length === 0) return;
    const targetIds = [...selectedIds];
    setEquipmentList(prev =>
      prev.map(item => (targetIds.includes(item.id) ? { ...item, status: newStatus, lastFaultReason: newStatus === '正常运行' ? undefined : item.lastFaultReason } : item))
    );
    try {
      await Promise.all(
        targetIds.map(id => 
          fetch(`/api/equipment/${id}/status`, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ 
              newStatus, 
              reason: newStatus === '正常运行' ? '批量故障排除并恢复正常运行' : `批量状态调整为${newStatus}`,
              operator: currentUser?.name || '医工工程师'
            })
          })
        )
      );
      showToast(
        newStatus === '正常运行'
          ? `✅ 选中的 ${targetIds.length} 台设备故障已全部修复并恢复正常运行！`
          : `已批量将 ${targetIds.length} 台设备状态更新为【${newStatus}】`
      );
      fetchEquipmentData();
    } catch (e) {
      console.error('Batch status change sync failed', e);
      fetchEquipmentData();
    }
  };

  const handleBatchExport = () => {
    setIsExportModalOpen(true);
  };

  // CSV Export
  const handleExportCsv = () => {
    setIsExportModalOpen(true);
  };

  // 认证与切换登录人员处理
  const handleLogin = (user: AuthUser, rememberMe: boolean = true) => {
    setAuthSessionNotice('');
    setDefaultPwdBannerDismissed(false);
    setCurrentUser(user);
    saveUserToStorage(user, rememberMe);
    fetch('/api/auth/session-info')
      .then((r) => (r.ok ? r.json() : null))
      .then((payload) => {
        if (payload?.success && payload.data) {
          setIsUsingDefaultPassword(Boolean(payload.data.isDefaultPassword));
        }
      })
      .catch(() => {});
    const dept = getUserDepartment(user);
    if (isDepartmentRestricted(user) && dept) {
      setFilterState(prev => ({ ...prev, department: dept }));
    } else {
      // 医疗设备科、工程师、院级管理员、外部维保/特检等一律重置为全院视角
      setFilterState(prev => ({ ...prev, department: '' }));
    }
    setCurrentPage(1);
    setActiveTab('dashboard');
  };

  const handleLogout = () => {
    fetch('/api/auth/logout', { method: 'POST' }).catch(() => {});
    clearAuthFetchSession();
    setCurrentUser(null);
    saveUserToStorage(null);
    setAuthSessionNotice('');
    try {
      sessionStorage.removeItem('medtech_admin_audit_origin');
    } catch {}
  };

  const handleSwitchUser = (newUser: AuthUser) => {
    setCurrentUser(newUser);
    saveUserToStorage(newUser, true);
    const dept = getUserDepartment(newUser);
    if (isDepartmentRestricted(newUser) && dept) {
      setFilterState(prev => ({ ...prev, department: dept }));
    } else {
      // 医疗设备科、工程师、院级管理员、外部维保/特检等一律重置为全院视角
      setFilterState(prev => ({ ...prev, department: '' }));
    }
    setCurrentPage(1);
    if (!canAccessTab(newUser, activeTab)) {
      setActiveTab('dashboard');
    }
  };

  // 检查当前Tab对于当前用户的访问权限（必须在所有条件 return 之前调用 Hook，避免登录/登出时触发 React Hooks 数量不一致崩溃）
  const isCurrentTabRestricted = currentUser ? !canAccessTab(currentUser, activeTab) : false;

  // 若非指定人员试图打开设备项目台账，主动触发后端 RBAC 403 权限拦截校验
  useEffect(() => {
    if (currentUser && activeTab === 'project_ledger' && isCurrentTabRestricted) {
      fetch('/api/project-ledger').catch(() => {});
    }
  }, [currentUser, activeTab, isCurrentTabRestricted]);

  // 如果未登录，展示医疗系统登录及主数据角色矩阵授权页面
  
  // 若已登录供应商身份，直接渲染专属供应商协同门户
  if (currentVendor) {
    return (
      <Suspense fallback={<div className="h-screen w-full flex items-center justify-center bg-slate-50 text-sm text-slate-500">正在加载供应商协同门户…</div>}>
        <VendorPortalView
          currentVendor={currentVendor}
          orders={vendorCollabOrders}
          onUpdateOrder={handleUpdateVendorOrder}
          onLogout={handleLogoutVendor}
          isHospitalPreview={Boolean(currentUser?.isAdmin)}
          onSwitchVendor={currentUser?.isAdmin ? handleLoginAsVendor : undefined}
        />
      </Suspense>
    );
  }
  // 独立免登录只读大屏模式（?mode=wallboard）或系统内全屏大屏视图
  if (isWallboardMode) {
    return (
      <Suspense fallback={<div className="h-screen w-screen flex items-center justify-center bg-[#F4F6F9] text-sm text-[#475569]">正在加载实时监控大屏…</div>}>
        <LiveOperationsWallboard
          equipmentList={equipmentList}
          isStandaloneMode={isStandaloneWallboard && !currentUser}
          onRequestRefresh={syncVendorOrdersFromServer}
          onExitWallboard={() => {
            setIsWallboardMode(false);
            setIsStandaloneWallboard(false);
            try {
              const u = new URL(window.location.href);
              u.searchParams.delete('mode');
              u.searchParams.delete('screen');
              window.history.replaceState({}, '', u.toString());
            } catch {}
          }}
        />
      </Suspense>
    );
  }

  if (isBootstrappingAuth) {
    return (
      <div className="min-h-screen w-full flex flex-col items-center justify-center bg-[#F5F5F7] text-[#6E6E73] gap-3">
        <RefreshCw className="w-5 h-5 animate-spin text-[#0071E3]" />
        <span className="text-[0.8125rem]">正在校验安全会话…</span>
      </div>
    );
  }

  if (!currentUser) {
    return (
      <LoginPage
        onLogin={handleLogin}
        onLoginAsVendor={handleLoginAsVendor}
        masterStaff={staff}
        sessionNotice={authSessionNotice}
      />
    );
  }

  return (
    <PrintCenterProvider
      ref={printCenterRef}
      onGlobalEquipmentUpdated={(updatedItems) => {
        const map = new Map(updatedItems.map((e) => [e.id, e]));
        setEquipmentList((prev) => prev.map((e) => map.get(e.id) || e));
      }}
      onNavigateToPrintCenter={(dom) => {
        if (dom) setPrintCenterInitialDomain(dom);
        setActiveTab('print_center');
      }}
    >
    <div className="flex h-screen w-full max-w-full overflow-hidden bg-[var(--app-bg)] font-sans antialiased text-[var(--app-text)] transition-colors duration-200">
      {/* 1. Left Sidebar */}
      <Sidebar
        activeTab={activeTab}
        setActiveTab={setActiveTab}
        faultyCount={stats.faultCount}
        maintenanceCount={stats.maintenanceCount}
        emergencyReserveCount={equipmentList.filter(e => e.department === '医疗设备应急库' || e.department.includes('应急') || e.id.startsWith('EMG-')).length}
        partnerCount={partners.length}
        departmentCount={departments.length}
        pendingApprovalCount={pendingApprovalCount}
        currentUser={currentUser}
        onLogout={handleLogout}
        onSwitchUser={handleSwitchUser}
        masterStaff={staff}
        onOpenPersonalSettings={() => {
          setIsClinicalQuickMode(false);
          setActiveTab('personal_settings');
        }}
        onGoHome={() => {
          setIsClinicalQuickMode(false);
          setActiveTab('dashboard');
        }}
        mobileOpen={isMobileMenuOpen}
        onCloseMobile={() => setIsMobileMenuOpen(false)}
      />

      {/* 2. Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0 h-full overflow-hidden">
        {/* Top Header (Clean Global Bar) */}
        <Header
          activeTab={activeTab}
          onGoHome={() => {
            setIsClinicalQuickMode(false);
            setActiveTab('dashboard');
          }}
          onOpenMobileMenu={() => setIsMobileMenuOpen(true)}
          onOpenAiModal={() => {
            setAiPreSelectedDevice(null);
            setIsAiModalOpen(true);
          }}
          currentUser={currentUser}
          onLogout={handleLogout}
          onSwitchUser={handleSwitchUser}
          masterStaff={staff}
          onQuickRepair={() => {
            setRepairPreSelectedDevice(null);
            setIsRepairModalOpen(true);
          }}
          onQuickEmergency={() => setActiveTab('emergency_reserve')}
          onQuickApprovals={() => setActiveTab('approvals')}
          onOpenMobileNotifications={() => setIsMobileNotificationDrawerOpen(true)}
          onSwitchToVendorPortal={handleLoginAsVendor}
          pendingAlertsCount={stats.faultCount + pendingApprovalCount + pendingDispatchNotices.length}
          faultCount={stats.faultCount}
          isClinicalQuickMode={isClinicalQuickMode}
          onToggleDualTrackMode={
            ['admin', 'engineering_supervisor', 'engineer', 'clinical_nurse', 'clinical_director'].includes(resolveRoleArchetype(currentUser))
              ? () => setIsClinicalQuickMode(prev => !prev)
              : undefined
          }
          onOpenUdiModal={
            ['admin', 'engineering_supervisor', 'engineer', 'clinical_director', 'executive'].includes(resolveRoleArchetype(currentUser))
              ? () => {
                  setUdiPreSelectedDevice(null);
                  setIsUdiModalOpen(true);
                }
              : undefined
          }
          onOpenBatchRecallRadar={
            ['admin', 'engineering_supervisor', 'engineer', 'clinical_director', 'executive'].includes(resolveRoleArchetype(currentUser))
              ? () => {
                  setRadarPreSelectedLot('');
                  setIsBatchRecallRadarOpen(true);
                }
              : undefined
          }
          onOpenWallboard={
            ['admin', 'engineering_supervisor', 'engineer', 'clinical_director', 'executive', 'financial'].includes(resolveRoleArchetype(currentUser))
              ? () => {
                  setIsWallboardMode(true);
                  document.documentElement.requestFullscreen?.().catch(() => {});
                }
              : undefined
          }
          hasActiveRepairAlert={Boolean(globalRepairAlert)}
          isRepairAlertOpen={isRepairAlertOpen}
          hasUnreadRepairAlert={hasUnreadRepairAlert}
          repairAlertUrgency={globalRepairAlert?.urgency || 'P2'}
          highlightRepairAlertAnchor={highlightRepairAlertAnchor}
          onToggleRepairAlert={handleToggleRepairAlert}
        />

        {/* 首次登录默认密码安全提醒横条（简洁可关闭，一键直达修改密码弹窗） */}
        {isUsingDefaultPassword && !defaultPwdBannerDismissed && (
          <div className="px-4 py-2 bg-[#FFFBEB] dark:bg-[#F59E0B]/10 border-b border-[#F59E0B]/25 flex items-center justify-between gap-3 text-[0.75rem] text-[#92400E] dark:text-[#FBBF24] shrink-0 print:hidden">
            <div className="flex items-center gap-2 min-w-0">
              <ShieldAlert className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">
                当前账号仍在使用初始默认密码，为保障院内医疗设备资产与审计数据安全，建议尽快修改登录密码。
              </span>
            </div>
            <div className="flex items-center gap-3 shrink-0">
              <button
                type="button"
                onClick={() => window.dispatchEvent(new CustomEvent('medtech:open-change-password'))}
                className="font-semibold text-[#0071E3] dark:text-[#60A5FA] hover:underline cursor-pointer"
              >
                立即修改密码
              </button>
              <button
                type="button"
                onClick={() => setDefaultPwdBannerDismissed(true)}
                className="text-[#92400E]/70 dark:text-[#FBBF24]/70 hover:text-[#92400E] dark:hover:text-[#FBBF24] cursor-pointer"
              >
                暂不提醒
              </button>
            </div>
          </div>
        )}

        {/* 医院工作站无操作自动锁屏与离岗手动锁屏守卫 */}
        <SessionIdleGuard currentUser={currentUser} onLogout={handleLogout} />

        {/* Main Workspace Body */}
        <main className={`app-main-viewport flex-1 w-full min-w-0 min-h-0 flex flex-col overflow-x-hidden transition-colors duration-200 ${
          activeTab === 'mobile_collaboration'
            ? 'p-0 overflow-hidden bg-slate-950'
            : activeTab === 'vendor_collaboration' || activeTab === 'dispatch'
            ? 'p-2 sm:p-2.5 gap-2 overflow-hidden bg-[var(--app-bg)]' 
            : activeTab === 'ledger' ||
              activeTab === 'equipment_intake' ||
              activeTab === 'print_center' ||
              activeTab === 'non_medical_ledger' ||
              activeTab === 'terminal_management' ||
              activeTab === 'laminar_health' ||
              activeTab === 'special_equipment' ||
              activeTab === 'hyperbaric_chamber' ||
              activeTab === 'duty_roster' ||
              activeTab === 'department_timeline' ||
              activeTab === 'project_ledger' ||
              activeTab === 'maintenance' ||
              activeTab === 'repairs' ||
              activeTab === 'form_records_center' ||
              activeTab === 'parts_inventory' ||
              activeTab === 'emergency_reserve' ||
              activeTab === 'approvals' ||
              activeTab === 'tracking' ||
              activeTab === 'adverse_events' ||
              activeTab === 'partners' ||
              activeTab === 'master_data' ||
              activeTab === 'mobile_inspection' ||
              activeTab === 'repair_closed_loop'
            ? 'p-4 sm:p-5 lg:p-6 overflow-hidden gap-4 bg-[var(--app-bg)]'
            : activeTab === 'system_ops' || activeTab === 'ai_config' || activeTab === 'database_backup' || activeTab === 'system_update' || activeTab === 'caoliao_integration' || activeTab === 'caoliao_sync_settings' || activeTab === 'caoliao_webhook_logs'
            ? 'p-0 overflow-y-auto bg-[var(--app-bg)]'
            : 'p-4 sm:p-5 lg:p-6 overflow-y-auto gap-4 bg-[var(--app-bg)]'
        }`}>
          <Suspense fallback={<div className="flex-1 w-full flex items-center justify-center py-20 text-sm text-[var(--app-text-muted)]">正在加载功能模块…</div>}>
          {isCurrentTabRestricted ? (
            <div className="bg-white rounded-xl border border-slate-200 p-8 flex flex-col items-center justify-center text-center space-y-4 my-auto max-w-xl mx-auto shadow-xs">
              <div className="w-14 h-14 rounded-full bg-amber-50 text-amber-600 flex items-center justify-center">
                <Lock className="w-7 h-7" />
              </div>
              <div>
                <h3 className="text-base md:text-lg font-bold text-slate-800">功能模块访问受限 (Permission Required)</h3>
                <p className="text-xs text-slate-500 mt-1.5 leading-relaxed">
                  当前登录身份 <strong className="text-slate-800 font-semibold">【{currentUser.name} ({currentUser.role})】</strong> 尚未分配此功能模块的管理权限。
                </p>
                <div className="mt-3 p-3.5 bg-slate-50 rounded-lg text-xs text-left text-slate-600 space-y-1.5 border border-slate-100">
                  <div>· 所属单位: <span className="font-semibold text-slate-700">{currentUser.organization}</span></div>
                  <div>· 归属部门: <span className="font-semibold text-slate-700">{currentUser.departmentName}</span></div>
                  <div>· 已获授权: <span className="font-semibold text-indigo-600">{currentUser.permissions.join('、') || '基础查阅'}</span></div>
                </div>
              </div>
              <div className="flex items-center gap-3">
                <button
                  onClick={() => setActiveTab('dashboard')}
                  className="px-4 py-2 bg-indigo-600 hover:bg-indigo-700 active:scale-95 text-white rounded-lg text-xs font-bold transition flex items-center gap-1.5 cursor-pointer shadow-xs"
                >
                  <LayoutDashboard className="w-4 h-4" />
                  <span>返回主页</span>
                </button>
              </div>
            </div>
          ) : (
            <>
              {/* 统一业务枢纽二级导航栏：收敛重复入口，保留100%原有业务深度 */}
              {(activeTab === 'repairs' || activeTab === 'dispatch' || activeTab === 'repair_closed_loop' || activeTab === 'factory_repair_workflow') && (
                <UnifiedHubBar
                  hubTitle={isHeadNurse(currentUser) || isDepartmentRestricted(currentUser) ? '科室报修与验收中心' : '报修与工单中心'}
                  hubSubtitle="临床接报 · 智能派工 · 现场核验与返厂闭环唯一主线"
                  activeTab={activeTab}
                  onSelectTab={setActiveTab}
                  tabs={[
                    { key: 'repairs', label: '报修总览与验收', count: stats.faultCount, countTone: 'danger' },
                    { key: 'dispatch', label: '智能派工调度' },
                    { key: 'repair_closed_loop', label: '现场核验与返厂闭环' },
                    { key: 'factory_repair_workflow', label: '返厂维修审批流' }
                  ].filter(t => canAccessTab(currentUser, t.key as ActiveTab)) as any}
                  actionLink={
                    canAccessTab(currentUser, 'vendor_collaboration')
                      ? { label: '前往外协维修协同', onClick: () => setActiveTab('vendor_collaboration') }
                      : undefined
                  }
                />
              )}

              {(activeTab === 'non_medical_ledger' || activeTab === 'terminal_management') && (
                <UnifiedHubBar
                  hubTitle="非医与终端台账"
                  hubSubtitle="无注册证非医资产与全院电脑/PDA终端统一管理"
                  activeTab={activeTab}
                  onSelectTab={setActiveTab}
                  tabs={[
                    { key: 'non_medical_ledger', label: '非医设备隔离台账' },
                    { key: 'terminal_management', label: '电脑与手持终端 (PDA)' }
                  ].filter(t => canAccessTab(currentUser, t.key as ActiveTab)) as any}
                />
              )}

              {(activeTab === 'special_equipment' || activeTab === 'laminar_health' || activeTab === 'hyperbaric_chamber') && (
                <UnifiedHubBar
                  hubTitle="特种与专项安全监管"
                  hubSubtitle="特种设备 · 层流净化 · 医用氧舱合规监管 · 快捷跳转辐射安全管理中心"
                  activeTab={activeTab}
                  onSelectTab={setActiveTab}
                  tabs={[
                    { key: 'special_equipment', label: '特种设备定检' },
                    { key: 'laminar_health', label: '手术室层流净化' },
                    { key: 'hyperbaric_chamber', label: '医用氧舱维护' },
                    { key: 'radiation_safety', label: '辐射安全管理 ↗' }
                  ].filter(t => canAccessTab(currentUser, t.key as ActiveTab)) as any}
                />
              )}

              {(activeTab === 'analytics' || activeTab === 'roi' || activeTab === 'drg_cost_audit' || activeTab === 'accreditation_quality' || activeTab === 'smart_management' || activeTab === 'project_concluding') && (
                <UnifiedHubBar
                  hubTitle="决策与评审中心"
                  hubSubtitle="运行效能 · 单机效益 · 专耗核算与评审自评"
                  activeTab={activeTab}
                  onSelectTab={setActiveTab}
                  tabs={[
                    { key: 'analytics', label: '运维效能分析' },
                    { key: 'roi', label: '单机效益 (ROI)' },
                    { key: 'drg_cost_audit', label: '医保专耗 (DRG)' },
                    { key: 'accreditation_quality', label: '三甲国考质控' },
                    { key: 'smart_management', label: '智慧管理评级' },
                    { key: 'project_concluding', label: '课题结项成果' }
                  ].filter(t => canAccessTab(currentUser, t.key as ActiveTab)) as any}
                />
              )}

              {/* Dashboard View */}
              {(activeTab === 'dashboard' || activeTab === 'welcome') && (
                 <DashboardView
                   stats={stats}
                   equipmentList={userAccessibleEquipment}
                   allEquipmentList={equipmentList}
                   departmentOptions={departments.map(d => d.name)}
                   currentUser={currentUser}
                   approvalApplications={approvalApplications}
                   onNavigateToTab={setActiveTab}
                   onNavigateToApprovals={handleNavigateToApprovals}
                   onBorrowEquipment={(item) => setBorrowModalEquipment(item)}
                   onReturnEquipment={(item) => setReturnModalEquipment(item)}
                   onNavigateToLedger={(statusFilter, departmentFilter) => {
                     setFilterState(prev => ({
                       ...prev,
                       ...(statusFilter !== undefined ? { status: statusFilter } : {}),
                       ...(departmentFilter !== undefined ? { department: departmentFilter } : {})
                     }));
                     setActiveTab('ledger');
                   }}
                   onOpenAddModal={() => {
                     openEquipmentIntakeWorkspace();
                   }}
                   onOpenRepairModal={(device) => {
                     setRepairPreSelectedDevice(device || null);
                     setIsRepairModalOpen(true);
                   }}
                   onOpenAiModal={(device) => {
                     setAiPreSelectedDevice(device || null);
                     setIsAiModalOpen(true);
                   }}
                   onOpenStatusModal={(device) => {
                     setStatusChangeDevice(device);
                     setIsStatusChangeModalOpen(true);
                   }}
                   onSelectDeviceDetail={(device) => setDetailDevice(device)}
                   onOpenOfficialReport={handleOpenOfficialReport}
                   onDirectDispatch={handleOpenDirectDispatch}
                 />
               )}


           {/* Full-Page Equipment Intake Workspace (Single + Same-Model Batch for Medical / Non-Medical / Terminal) */}
           {activeTab === 'equipment_intake' && (
             <EquipmentIntakeWorkspace
               key={`intake-${intakeInitialDomain}-${intakeInitialDepartment || 'all'}`}
               departments={departments}
               staff={staff}
               rooms={rooms}
               buildings={buildings}
               campuses={campuses}
               allEquipment={equipmentList}
               categoryMaster={categoryMaster}
               initialDomain={intakeInitialDomain}
               initialDepartment={intakeInitialDepartment}
               onBackToLedger={() => {
                 setIntakeInitialDepartment(undefined);
                 setActiveTab('ledger');
               }}
               onBackToTargetLedger={(dom) => {
                 setIntakeInitialDepartment(undefined);
                 setActiveTab(getIntakeDomainConfig(dom).ledgerTab);
               }}
               onSubmitBatch={handleBatchIntakeEquipment}
               onSubmitTerminalBatch={handleBatchIntakeTerminals}
             />
           )}

           {/* Standalone Full-Page Label Print & Permanent Template Center */}
           {activeTab === 'print_center' && (
             <PrintCenterPage
               allEquipment={userAccessibleEquipment}
               departmentOptions={departments.map((d) => d.name)}
               initialDomain={printCenterInitialDomain}
               onEquipmentUpdated={(updatedItems) => {
                 const map = new Map(updatedItems.map((e) => [e.id, e]));
                 setEquipmentList((prev) => prev.map((e) => map.get(e.id) || e));
               }}
               onOpenIntake={(dom) => openEquipmentIntakeWorkspace(undefined, dom)}
             />
           )}

           {/* Equipment Ledger View */}
           {activeTab === 'ledger' && (
             <>
               <StatsOverview
                 stats={filteredStats}
                 equipmentList={statsScopeEquipment}
                 activeStatusFilter={filterState.status}
                 onFilterByStatus={(status) => setFilterState(prev => ({ ...prev, status }))}
               />

               <div className="bg-[var(--app-surface)] rounded-2xl border border-[var(--app-border)] shadow-[var(--app-shadow-card)] flex-1 min-h-0 flex flex-col overflow-hidden">
                 {/* Segment 1: Filter Bar with Dedicated Ledger Actions */}
                 <EquipmentFilterBar
                   filterState={filterState}
                   setFilterState={setFilterState}
                   onReset={handleResetFilters}
                   totalFilteredCount={filteredEquipment.length}
                   departmentOptions={departments.map(d => d.name)}
                   categoryMaster={categoryMaster}
                   density={tableDensity}
                   onToggleDensity={() => setTableDensity(d => d === 'default' ? 'compact' : 'default')}
                   splitCategories={splitCategories}
                   onToggleSplitCategories={() => setSplitCategories(s => !s)}
                   columnVisibility={columnVisibility}
                   onToggleColumn={handleToggleColumn}
                   onResetColumnVisibility={handleResetColumns}
                   viewMode={viewMode}
                   onChangeViewMode={handleViewModeChange}
                   currentUser={currentUser}
                   onOpenAddModal={() => {
                     openEquipmentIntakeWorkspace();
                   }}
                   onOpenImportModal={() => setIsImportModalOpen(true)}
                   onOpenQrModal={() => handleOpenQrModal()}
                   onExportCsv={handleExportCsv}
                   onOpenAiDimensionModal={() => handleOpenAiDimensionModal()}
                   onOpenVisualSearch={() => setIsVisualSearchModalOpen(true)}
                 />

                 {/* Segment 2: Data Table */}
                 <EquipmentTable
                   equipmentList={paginatedEquipment}
                   filteredEquipment={filteredEquipment}
                   selectedIds={selectedIds}
                   currentPage={currentPage}
                   pageSize={pageSize}
                   sortField={filterState.sortField}
                   sortOrder={filterState.sortOrder}
                   density={tableDensity}
                   splitCategories={splitCategories}
                   columnVisibility={columnVisibility}
                   viewMode={viewMode}
                   onChangeViewMode={handleViewModeChange}
                   activeQuickFilter={filterState.quickFilter || 'all'}
                   onSelectQuickFilter={(quickKey) => {
                     setFilterState((prev) => ({
                       ...prev,
                       quickFilter: quickKey,
                     }));
                   }}
                   onSortFieldChange={handleSortFieldChange}
                   onToggleSelectAll={handleToggleSelectAll}
                   onToggleSelectRow={handleToggleSelectRow}
                   onViewDetails={(item, initialTab) => {
                     setDetailDevice(item);
                     setDetailInitialTab(initialTab);
                   }}
                   onAddRepairForDevice={(item) => {
                     setRepairPreSelectedDevice(item);
                     setIsRepairModalOpen(true);
                   }}
                   onChangeStatusForDevice={(item) => {
                     setStatusChangeDevice(item);
                     setIsStatusChangeModalOpen(true);
                   }}
                   onEditDevice={(item) => {
                     setEditingDevice(item);
                     setIsAddModalOpen(true);
                   }}
                   onDeleteDevice={handleDeleteEquipment}
                   onAiDiagnoseDevice={(item) => {
                     setAiPreSelectedDevice(item);
                     setIsAiModalOpen(true);
                   }}
                   onOpenAiDimensionModal={(device, dim) => {
                     handleOpenAiDimensionModal(device, dim);
                   }}
                   onViewDepartmentDetails={(deptName) => {
                     setDepartmentModalName(deptName);
                   }}
                   onViewAgencyTransactions={(agencyName) => {
                     handleOpenPartnerByName(agencyName);
                   }}
                   onBorrowEquipment={(item) => setBorrowModalEquipment(item)}
                   onReturnEquipment={(item) => setReturnModalEquipment(item)}
                   onBatchDelete={handleBatchDelete}
                   onBatchStatusChange={handleBatchStatusChange}
                   onBatchExport={handleBatchExport}
                   onBatchTransfer={handleOpenTransferModal}
                   onBatchQrPrint={handleOpenQrModal}
                   onClearSelection={() => setSelectedIds([])}
                   onNavigateToInspection={handleNavigateToInspection}
                   onPrintQrLabel={(device) => handleOpenQrModal([device])}
                   onOpenOverdueFiling={(device) => setOverdueFilingDevice(device)}
                   onOpenTroubleshootModal={handleOpenAiTroubleshoot}
                   currentUser={currentUser}
                 />

                 {/* Segment 3: Fixed Footer Pagination */}
                 <Pagination
                   currentPage={currentPage}
                   pageSize={pageSize}
                   totalCount={filteredEquipment.length}
                   onPageChange={setCurrentPage}
                   onPageSizeChange={(size) => {
                     setPageSize(size);
                     setCurrentPage(1);
                   }}
                 />
               </div>
             </>
           )}

           {activeTab === 'emergency_reserve' && (
             <EmergencyReserveView
               equipmentList={equipmentList}
               currentUser={currentUser}
               departments={departments}
               staff={staff}
               onConfirmBorrow={handleConfirmBorrow}
               onConfirmReturn={handleConfirmReturn}
               onOpenRepairModal={(device) => {
                 setRepairPreSelectedDevice(device);
                 setIsRepairModalOpen(true);
               }}
               onOpenAiModal={(device) => {
                 setAiPreSelectedDevice(device);
                 setIsAiModalOpen(true);
               }}
               onViewDeviceDetail={(device) => setDetailDevice(device)}
               onNavigateToApprovals={handleNavigateToApprovals}
             />
           )}

           {activeTab === 'approvals' && (
             <ApprovalsView
               applications={approvalApplications}
               onUpdateApplications={handleUpdateApprovalApplications}
               equipmentList={equipmentList}
               currentUser={currentUser}
               initialCreateData={initialApprovalData}
               onClearInitialCreateData={() => setInitialApprovalData(null)}
               onUpdateEquipmentStatus={(eqId, status, reason) => {
                 handleSubmitStatusChange(eqId, status as EquipmentStatus, reason, currentUser?.name || '审批流联动执行');
               }}
               onUpdateEquipmentFiling={handleSaveOverdueFiling}
               onOpenPrintLabel={(eq) => handleOpenQrModal([eq])}
               onOpenOverdueFilingModal={(eq) => setOverdueFilingDevice(eq)}
               onOpenOfficialReport={handleOpenOfficialReport}
               onNavigateToProjectLedger={(projectId) => {
                 if (projectId) setFocusedProjectId(projectId);
                 setActiveTab('project_ledger');
               }}
               onNavigateToScrapWorkflow={() => setActiveTab('scrap_workflow')}
             />
           )}

           {activeTab === 'fixed_asset_ledger' && (
             <FinanceFixedAssetLedgerView
               currentUser={currentUser}
               allEquipment={equipmentList}
               departments={departments}
               onRefreshEquipment={() => {
                 fetch('/api/equipment')
                   .then(r => r.json())
                   .then(data => {
                     if (Array.isArray(data)) setEquipmentList(data);
                   })
                   .catch(() => {});
               }}
               onViewEquipmentDetails={(device) => setDetailDevice(device)}
               onNavigateTab={(tab) => setActiveTab(tab)}
             />
           )}

           {activeTab === 'visual_recognition' && (
             <VisualRecognitionCenterView
               currentUser={currentUser}
               equipmentList={equipmentList}
               departments={departments}
               categoryMaster={categoryMaster}
               onInspectEquipment={(device) => setDetailDevice(device)}
               onReportRepair={(device) => {
                 setRepairPreSelectedDevice(device);
                 setIsRepairModalOpen(true);
               }}
               onCreateEquipmentWithVisuals={handleCreateEquipmentFromVisualIntake}
               onSyncEquipmentMainPhoto={(eqId, newImageUrl) => {
                 setEquipmentList(prev => prev.map(e => (e.id === eqId ? { ...e, imageUrl: newImageUrl } : e)));
               }}
             />
           )}

           {activeTab === 'budget_management' && (
             <BudgetAndLoopCenterView
               equipmentList={equipmentList}
               currentUser={currentUser}
               onNavigateTab={(tab) => setActiveTab(tab)}
               onLaunchProcurementApproval={(prefill) => {
                 handleNavigateToApprovals(prefill);
               }}
               showToast={showToast}
             />
           )}

           {activeTab === 'usage_training' && (
             <UsageAndTrainingCenterView
               equipmentList={equipmentList}
               currentUser={currentUser}
               onEquipmentUpdated={(updated) => {
                 setEquipmentList(prev =>
                   prev.map(item => (item.id === updated.id ? { ...item, ...updated } : item))
                 );
               }}
               onViewDeviceDetail={(device) => setDetailDevice(device)}
               onNavigateToTraining={() => setActiveTab('training_center')}
               showToast={showToast}
             />
           )}

           {activeTab === 'training_center' && (
             <EquipmentTrainingCenterView
               equipmentList={equipmentList}
               currentUser={currentUser}
               showToast={showToast}
             />
           )}

           {activeTab === 'project_ledger' && (
             <HospitalProjectLedgerView
               currentUser={currentUser}
               showToast={showToast}
               onNavigateTab={(tab) => setActiveTab(tab as ActiveTab)}
               focusedProjectId={focusedProjectId}
               onClearFocusedProject={() => setFocusedProjectId(null)}
               approvals={approvalApplications}
               vendorOrders={vendorCollabOrders}
               onStartProjectApproval={handleStartProjectApproval}
               onNavigateToVendorOrder={(vendorOrderId) => {
                 setFocusedVendorOrderId(vendorOrderId);
                 setActiveTab('vendor_collaboration');
               }}
               onNavigateToContractInvoice={(projectId) => {
                 setFocusedContractProjectId(projectId);
                 setActiveTab('contract_invoice');
               }}
             />
           )}

           {activeTab === 'contract_invoice' && (
             <ContractInvoiceManagementView
               currentUser={currentUser}
               focusedProjectId={focusedContractProjectId}
               onClearFocusedProject={() => setFocusedContractProjectId(null)}
               onNavigateToProjectLedger={(projectId) => {
                 if (projectId) setFocusedProjectId(projectId);
                 setActiveTab('project_ledger');
               }}
               onNavigateToApprovals={() => setActiveTab('approvals')}
               onEquipmentIntaked={(items) => {
                 setEquipmentList(prev => [
                   ...items,
                   ...prev.filter(e => !items.some(n => n.id === e.id))
                 ]);
               }}
               onJumpToEquipmentLedger={(kw) => {
                 setFilterState(prev => ({ ...prev, keyword: kw }));
                 setActiveTab('ledger');
                 setCurrentPage(1);
               }}
               showToast={showToast}
             />
           )}

           {activeTab === 'maintenance' && (
             <MaintenancePlansView
               equipmentList={userAccessibleEquipment}
               currentUser={currentUser}
               onOpenRepairModalForDevice={(device) => {
                 setRepairPreSelectedDevice(device);
                 setIsRepairModalOpen(true);
               }}
               onUpdateEquipment={(updated) => {
                 setEquipmentList(prev => prev.map(e => e.id === updated.id ? updated : e));
                 void enqueueBidirectionalWritebackSafe({
                   scenario: 'inspection_pm',
                   eventAction: 'pm_maintenance_updated',
                   eventLabel: '预防性保养 (PM) 与维保记录更新',
                   businessEntityId: `PM-${updated.id}-${Date.now().toString().slice(-4)}`,
                   businessTitle: `${updated.name} PM 维保执行回写`,
                   equipmentId: updated.id,
                   equipmentName: updated.name,
                   equipmentModel: updated.model,
                   department: updated.department,
                   codeId: updated.codeId,
                   rawFields: {
                     equipmentId: updated.id,
                     recordTypeLabel: '预防性保养 (PM) / 质控维护',
                     resultLabel: `已完成 · 设备状态：${updated.status}`,
                     checklistSummary: `下次检定/维保日期：${updated.nextCalibrationDate || updated.nextMaintenanceDate || '按计划周期'}`,
                     inspectorName: currentUser?.name || '医工维保工程师',
                     nextDueDate: updated.nextCalibrationDate || updated.nextMaintenanceDate || '—',
                     operatedAt: new Date().toLocaleString('zh-CN', { hour12: false })
                   },
                   mobilePreviewLines: [
                     { label: '任务类型', value: '预防性保养 (PM) 与质控', emphasis: 'accent' },
                     { label: '核验结论', value: `已完成 · ${updated.status}`, emphasis: 'positive' },
                     { label: '下次维保', value: updated.nextCalibrationDate || updated.nextMaintenanceDate || '按年度周期' },
                     { label: '执行人员', value: currentUser?.name || '医学工程科' }
                   ],
                   operatorName: currentUser?.name || '医学工程科',
                   operatorRole: currentUser?.role || '临床工程师'
                 });
               }}
               onViewDeviceDetail={(device) => setDetailDevice(device)}
               onOpenLaminarScan={(device, stages) => {
                 setLaminarTargetDeviceId(device.id);
                 setLaminarPreselectedStages(stages || null);
                 setLaminarModalTab('scan_replace');
                 setIsLaminarModalOpen(true);
               }}
               onOpenLaminarExport={() => {
                 setLaminarTargetDeviceId(null);
                 setLaminarPreselectedStages(null);
                 setLaminarModalTab('caoliao_export');
                 setIsLaminarModalOpen(true);
               }}
               includeNonMedicalSpecial={includeNonMedicalSpecial}
               onToggleIncludeNonMedicalSpecial={setIncludeNonMedicalSpecial}
             />
           )}

           {activeTab === 'non_medical_ledger' && (
             <NonMedicalLedgerView
               equipmentList={userAccessibleEquipment}
               departmentOptions={departments.map(d => d.name)}
               onAddNonMedicalEquipment={(newEq) => {
                 setEquipmentList(prev => [newEq, ...prev]);
               }}
               onUpdateEquipment={(updatedEq) => {
                 handleUpdateEquipmentDirectly(updatedEq);
               }}
               onSelectDeviceDetail={(device) => {
                 setDetailDevice(device);
                 setDetailInitialTab('basic');
               }}
               onOpenRepairModal={(device) => {
                 setRepairPreSelectedDevice(device);
                 setIsRepairModalOpen(true);
               }}
               onOpenPrintLabels={(devices) => {
                 if (devices.length === 0) return;
                 handleOpenQrModal(devices, 'non_medical');
               }}
               onOpenBatchIntake={() => openEquipmentIntakeWorkspace(undefined, 'non_medical')}
               onNavigateToTab={setActiveTab}
               onShowToast={showToast}
             />
           )}

           {activeTab === 'terminal_management' && (
             <div className="h-full overflow-y-auto pr-0.5">
               <TerminalManagementView
                 departmentOptions={departments.map(d => d.name)}
                 canEdit={canAddEquipment(currentUser)}
                 onOpenBatchIntake={() => openEquipmentIntakeWorkspace(undefined, 'terminal')}
                 onShowToast={showToast}
               />
             </div>
           )}

           {activeTab === 'laminar_health' && (
             <LaminarManagementView
               equipmentList={userAccessibleEquipment}
               laminarRooms={laminarRooms}
               onOpenFilterScan={(device, stages) => {
                 setLaminarTargetDeviceId(device.id);
                 setLaminarPreselectedStages(stages || null);
                 setLaminarModalTab('scan_replace');
                 setIsLaminarModalOpen(true);
               }}
               onOpenExportQr={() => {
                 setLaminarTargetDeviceId(null);
                 setLaminarPreselectedStages(null);
                 setLaminarModalTab('caoliao_export');
                 setIsLaminarModalOpen(true);
               }}
               onSelectDeviceDetail={(device, initialTab) => {
                 setDetailDevice(device);
                 setDetailInitialTab(initialTab || 'laminar_filters');
               }}
               onNavigateToNonMedicalLedger={() => {
                 setActiveTab('non_medical_ledger');
               }}
               onTopologySaved={(newRooms, updatedList, msg) => {
                 setLaminarRooms(newRooms);
                 setEquipmentList(updatedList);
                 showToast(msg, 'success');
               }}
               onUnitCreated={(_unit, updatedList, updatedRooms, msg) => {
                 setEquipmentList(updatedList);
                 setLaminarRooms(updatedRooms);
                 showToast(msg, 'success');
               }}
               onUnitEquipmentUpdated={(updatedUnit, msg) => {
                 handleUpdateEquipmentDirectly(updatedUnit);
                 showToast(msg, updatedUnit.status === '故障待修' ? 'warning' : 'success');
                 window.dispatchEvent(new CustomEvent('work_orders_updated'));
                 window.dispatchEvent(new CustomEvent('medical_equipment_updated'));
               }}
               onShowToast={showToast}
             />
           )}

           {activeTab === 'special_equipment' && (
             <SpecialEquipmentView
               equipmentList={userAccessibleEquipment}
               onSelectDeviceDetail={(device) => {
                 setDetailDevice(device);
                 setDetailInitialTab('basic');
               }}
               onShowToast={showToast}
             />
           )}

           {activeTab === 'hyperbaric_chamber' && (
             <HyperbaricChamberView
               currentUserName={currentUser?.name || '王建国'}
               onShowToast={showToast}
             />
           )}

           {activeTab === 'radiation_safety' && (
             <RadiationSafetyView
               equipmentList={userAccessibleEquipment}
               currentUser={currentUser}
               onSelectDeviceDetail={(device) => {
                 setDetailDevice(device);
                 setDetailInitialTab('basic');
               }}
               onNavigateTab={(tab) => setActiveTab(tab)}
               onShowToast={showToast}
             />
           )}

           {activeTab === 'repairs' && (
             <RepairLogsView
               equipmentList={userAccessibleEquipment}
               currentUser={currentUser}
               onOpenRepairModal={() => {
                 setRepairPreSelectedDevice(null);
                 setIsRepairModalOpen(true);
               }}
               onOpenAiDiagnose={(device) => {
                 setAiPreSelectedDevice(device);
                 setIsAiModalOpen(true);
               }}
               onViewPartner={handleOpenPartnerByName}
               onNavigateToApprovals={handleNavigateToApprovals}
               onOpenStatusChange={(device) => setStatusChangeDevice(device)}
               onViewEquipmentDetails={(item, initialTab) => {
                 const fullItem = equipmentList.find(e => e.id === item.id || (item.codeId && String(e.codeId) === String(item.codeId))) || item;
                 setDetailDevice(fullItem);
                 setDetailInitialTab(initialTab as any);
               }}
               onNavigateToTab={(tab) => setActiveTab(tab)}
               onOpenRegulation={handleOpenRegulation}
               onDirectDispatch={handleOpenDirectDispatch}
             />
           )}

           {activeTab === 'form_records_center' && (
             <FormRecordsCenterView
               equipmentList={userAccessibleEquipment}
               currentUser={currentUser}
               onViewEquipmentDetails={(item, initialTab) => {
                 const fullItem = equipmentList.find(e => e.id === item.id || (item.codeId && String(e.codeId) === String(item.codeId))) || item;
                 setDetailDevice(fullItem);
                 setDetailInitialTab(initialTab as any);
               }}
               onNavigateToTab={(tab) => setActiveTab(tab)}
             />
           )}

           {activeTab === 'dispatch' && (
             <DispatchWorkOrderView
               equipmentList={userAccessibleEquipment}
               currentUser={currentUser}
               initialFocusedOrderId={focusedDispatchOrderId || undefined}
               onEquipmentUpdated={(updated) => {
                 setEquipmentList(prev => prev.map(e => e.id === updated.id ? updated : e));
               }}
               onNavigateToVendorCollab={(vendorOrderId) => {
                 if (vendorOrderId) setFocusedVendorOrderId(vendorOrderId);
                 setActiveTab('vendor_collaboration');
               }}
               onNavigateToDutyRoster={() => setActiveTab('duty_roster')}
             />
           )}

           {activeTab === 'duty_roster' && (
             <DutyRosterView
               currentUser={currentUser}
               onNavigateToDispatchOrder={(orderId) => {
                 if (orderId) setFocusedDispatchOrderId(orderId);
                 setActiveTab('dispatch');
               }}
               onShowToast={(msg, type) => showToast(msg, type === 'warning' || type === 'error' ? 'warning' : type === 'info' ? 'info' : 'success')}
             />
           )}

           {activeTab === 'department_timeline' && (
             <DepartmentTimelineView
               equipmentList={userAccessibleEquipment}
               currentUser={currentUser}
               onNavigateTab={(tab, orderId) => {
                 if (tab === 'dispatch' && orderId) {
                   setFocusedDispatchOrderId(orderId);
                 }
                 setActiveTab(tab);
               }}
               onShowToast={(msg, type) => showToast(msg, type === 'warning' || type === 'error' ? 'warning' : type === 'info' ? 'info' : 'success')}
             />
           )}

           {activeTab === 'parts_inventory' && (
             <SparePartsWarehouseView
               currentUserName={currentUser?.name}
               onNavigateToWorkOrder={() => {
                 setActiveTab('dispatch');
               }}
             />
           )}

           {activeTab === 'adverse_events' && (
             <AdverseEventReportingView
               equipmentList={userAccessibleEquipment}
               currentUserName={currentUser?.name}
               initialEquipmentForReport={initialAdverseEventEquipment}
               onNavigateToWorkOrder={() => {
                 setActiveTab('dispatch');
               }}
               onNavigateToEquipment={(eqId) => {
                 const target = equipmentList.find(e => e.id === eqId);
                 if (target) {
                   setDetailDevice(target);
                 }
               }}
             />
           )}

           {activeTab === 'tracking' && (
             <TrackingView
               equipmentList={userAccessibleEquipment}
               departments={departments}
               campuses={campuses}
               buildings={buildings}
               rooms={rooms}
               currentUser={currentUser}
               onOpenStatusChange={(device) => {
                 setStatusChangeDevice(device);
                 setIsStatusChangeModalOpen(true);
               }}
               onViewDeviceDetail={(device) => setDetailDevice(device)}
               onNavigateToApprovals={handleNavigateToApprovals}
             />
           )}

           {activeTab === 'mobile_inspection' && (
             <MobileInspectionView
               equipmentList={userAccessibleEquipment}
               currentUser={currentUser}
               departments={departments}
               campuses={campuses}
               buildings={buildings}
               rooms={rooms}
               staff={staff}
               preSelectedEquipmentId={preSelectedInspectionDeviceId}
               onClearPreSelectedEquipment={() => setPreSelectedInspectionDeviceId(null)}
               onOpenQrModal={(list) => {
                 handleOpenQrModal(list);
               }}
               onUpdateEquipmentLocation={(id, newLocation, newBuilding, newFloor, newDept) => {
                 const target = equipmentList.find(e => e.id === id);
                 setEquipmentList(prev => prev.map(e => {
                   if (e.id === id) {
                     return {
                       ...e,
                       location: newLocation,
                       building: newBuilding || e.building,
                       floor: newFloor || e.floor,
                       department: newDept || e.department,
                       notes: `${e.notes ? e.notes + ' | ' : ''}移动盘点校准: ${newLocation}`
                     };
                   }
                   return e;
                 }));
                 if (target) {
                   void enqueueBidirectionalWritebackSafe({
                     scenario: 'inspection_pm',
                     eventAction: 'mobile_inspection_verified',
                     eventLabel: `移动巡检与位置核验：${newLocation}`,
                     businessEntityId: `INSP-${target.id}-${Date.now().toString().slice(-4)}`,
                     businessTitle: `${target.name} 临床移动巡检盘点`,
                     equipmentId: target.id,
                     equipmentName: target.name,
                     equipmentModel: target.model,
                     department: newDept || target.department,
                     codeId: target.codeId,
                     rawFields: {
                       equipmentId: target.id,
                       recordTypeLabel: '移动巡检与位置校准',
                       resultLabel: '在位正常 · 位置已核验',
                       checklistSummary: `核验位置：${newLocation}${newDept ? `（科室：${newDept}）` : ''}`,
                       inspectorName: currentUser?.name || '巡检工程师',
                       nextDueDate: target.nextCalibrationDate || '—',
                       operatedAt: new Date().toLocaleString('zh-CN', { hour12: false })
                     },
                     mobilePreviewLines: [
                       { label: '巡检类型', value: '临床移动巡检盘点', emphasis: 'accent' },
                       { label: '巡检结论', value: '在位核验通过', emphasis: 'positive' },
                       { label: '核验位置', value: newLocation },
                       { label: '巡检人员', value: currentUser?.name || '医工巡检员' }
                     ],
                     operatorName: currentUser?.name || '医工巡检员',
                     operatorRole: currentUser?.role || '医学工程科'
                   });
                 }
               }}
               onSubmitStatusChange={handleSubmitStatusChange}
               onSubmitRepair={handleSubmitRepair}
               onViewDeviceDetail={(device) => setDetailDevice(device)}
                onOpenHealthScoreDetail={(device) => setHealthScoreDevice(device)}
                onOpenUdiConsumables={(device) => {
                  setUdiPreSelectedDevice(device);
                  setIsUdiModalOpen(true);
                }}
                onOpenCertificateModal={(device) => setMetrologyCertDevice(device)}
             />
           )}

           {activeTab === 'analytics' && (
             <AnalyticsView
               equipmentList={userAccessibleEquipment}
               onViewDeviceDetail={(device) => setDetailDevice(device)}
               onNavigateToApprovals={handleNavigateToApprovals}
             />
           )}

           {activeTab === 'roi' && (
             <RoiAnalyticsView
               equipmentList={userAccessibleEquipment}
               initialSelectedEquipmentId={selectedRoiEquipmentId}
               onViewDeviceDetails={(device) => setDetailDevice(device)}
               onOpenAiDimensionModal={(device, dim) => handleOpenAiDimensionModal(device, dim)}
               onNavigateToTab={(tab) => setActiveTab(tab)}
             />
           )}

          {activeTab === 'drg_cost_audit' && (
            <DrgCostAuditView
              currentUser={currentUser}
              equipmentList={equipmentList}
              onNavigateToLedger={(eqId) => {
                if (eqId) {
                  const found = equipmentList.find(e => e.id === eqId || e.internalNo === eqId);
                  if (found) setDetailDevice(found);
                }
                setActiveTab('ledger');
              }}
              onNavigateToRoi={() => setActiveTab('roi')}
            />
          )}

          {activeTab === "vendor_collaboration" && (
            <VendorCollaborationHospitalView
              orders={vendorCollabOrders}
              currentUser={currentUser}
              departments={departments}
              focusedVendorOrderId={focusedVendorOrderId}
              onClearFocusedOrder={() => setFocusedVendorOrderId('')}
              onUpdateOrder={handleUpdateVendorOrder}
              onArchiveOrder={handleArchiveVendorOrder}
              onSwitchToVendorPortal={handleLoginAsVendor}
            />
          )}

          {activeTab === 'factory_repair_workflow' && (
            <FactoryRepairWorkflowView currentUser={currentUser} />
          )}

          {activeTab === 'repair_closed_loop' && (
            <RepairClosedLoopView
              currentUser={currentUser}
              equipmentList={equipmentList}
              onUpdateEquipmentStatus={handleSubmitStatusChange}
              onNavigateToFactoryWorkflow={() => setActiveTab('factory_repair_workflow')}
              onNavigateToApprovals={() => setActiveTab('approvals')}
              approvalApplications={approvalApplications}
              onUpdateApprovalApplications={handleUpdateApprovalApplications}
              showToast={showToast}
            />
          )}

          {activeTab === 'partners' && (
            <PartnerManagementView
              partners={partners}
              equipmentList={equipmentList}
              currentUser={currentUser}
              onOpenPartnerDetail={(partner) => setSelectedPartnerDetail(partner)}
              onOpenAddPartnerModal={() => {
                setEditingPartner(null);
                setIsAddPartnerModalOpen(true);
              }}
              onEditPartner={(partner) => {
                setEditingPartner(partner);
                setIsAddPartnerModalOpen(true);
              }}
              onDeletePartner={handleDeletePartner}
              onPartnerUpdated={(updated) => {
                setPartners((prev) => prev.map((p) => (p.id === updated.id ? updated : p)));
                setSelectedPartnerDetail((prev) => (prev && prev.id === updated.id ? updated : prev));
              }}
              onShowToast={showToast}
              onNavigateToEquipmentLedger={(partnerName) => {
                setFilterState((prev) => ({ ...prev, keyword: partnerName }));
                setActiveTab('ledger');
                setCurrentPage(1);
              }}
            />
          )}

          {activeTab === 'user_manual' && (
            <UserManualView
              currentUser={currentUser}
              onNavigateTab={(tab) => setActiveTab(tab)}
              showToast={showToast}
            />
          )}

          {activeTab === 'regulatory_platforms' && (
            <RegulatoryPlatformsView />
          )}

          {activeTab === 'personal_settings' && (
            <PersonalSettingsView
              currentUser={currentUser}
              onShowToast={showToast}
            />
          )}

          {activeTab === 'regulations' && (
            <RegulationsView
              currentUser={currentUser}
              departments={departments}
              initialSelectedId={targetRegulationId}
              onNavigateToTab={(tab) => {
                setActiveTab(tab);
              }}
              showToast={(msg) => {
                showToast(msg);
              }}
            />
          )}

          {activeTab === 'master_data' && (
            <MasterDataView
              campuses={campuses}
              buildings={buildings}
              rooms={rooms}
              departments={departments}
              staff={staff}
              equipmentList={equipmentList}
              categoryMaster={categoryMaster}
              currentUser={currentUser}
              onUpdateCampuses={handleUpdateCampuses}
              onUpdateBuildings={handleUpdateBuildings}
              onUpdateRooms={handleUpdateRooms}
              onUpdateDepartments={handleUpdateDepartments}
              onUpdateStaff={handleUpdateStaff}
              onUpdateCategoryMaster={handleUpdateCategoryMaster}
              onUpdateEquipmentList={setEquipmentList}
              onResetAllMasterData={handleResetAllMasterData}
              onResetDefaults={handleResetAllMasterData}
              onNavigateToDepartmentEquipment={(deptName) => {
                setFilterState(prev => ({ ...prev, department: deptName, keyword: '' }));
                setActiveTab('ledger');
                setCurrentPage(1);
              }}
            />
          )}

          {activeTab === 'project_concluding' && (
            <ProjectConcludingView
              currentUser={currentUser}
              onNavigateToTab={(tab) => setActiveTab(tab)}
            />
          )}

          {activeTab === 'accreditation_quality' && (
            <AccreditationQualityView
              equipmentList={equipmentList}
              currentUser={currentUser}
            />
          )}

          {activeTab === 'scrap_workflow' && (
            <EquipmentScrapWorkflowView
              equipmentList={equipmentList}
              currentUser={currentUser}
              onEquipmentStatusChange={handleSubmitStatusChange}
              onCreateReplacementApproval={(prefill) => {
                handleNavigateToApprovals(prefill);
              }}
              onNavigateToBudget={() => setActiveTab('budget_management')}
              showToast={showToast}
            />
          )}

          {(activeTab === 'system_ops' || activeTab === 'diagnostics' || activeTab === 'ai' || activeTab === 'ai_config' || activeTab === 'database_backup' || activeTab === 'system_update' || activeTab === 'caoliao_integration' || activeTab === 'caoliao_sync_settings' || activeTab === 'caoliao_webhook_logs') && (
            <SystemOpsUnifiedView
              currentUser={currentUser}
              initialSubTab={
                activeTab === 'diagnostics'
                  ? 'diagnostics'
                  : activeTab === 'database_backup' 
                  ? 'database_backup' 
                  : activeTab === 'system_update' 
                  ? 'system_update' 
                  : activeTab === 'caoliao_integration'
                  ? 'caoliao_integration'
                  : activeTab === 'caoliao_sync_settings'
                  ? 'caoliao_sync_settings'
                  : activeTab === 'caoliao_webhook_logs'
                  ? 'caoliao_webhook_logs'
                  : 'diagnostics'
              }
              onNavigateTab={(tab) => setActiveTab(tab)}
              onOpenWallboard={() => setIsWallboardMode(true)}
              equipmentList={equipmentList}
              onUpdateEquipment={setEquipmentList}
              onOpenQrPrint={(items) => handleOpenQrModal(items)}
              onOpenAddEquipment={() => {
                openEquipmentIntakeWorkspace();
              }}
              onViewEquipmentDetails={(item, initialTab) => {
                // Find full item from equipmentList if possible
                const fullItem = equipmentList.find(e => e.id === item.id || (item.codeId && String(e.codeId) === String(item.codeId))) || item;
                setDetailDevice(fullItem);
                setDetailInitialTab(initialTab as any);
              }}
            />
          )}

          {/* 移动端即时协同与消息推送中枢 (企业微信 / 钉钉 / 移动护理PDA) */}
          {activeTab === 'mobile_collaboration' && (
            <MobileCollaborationView
              currentUser={currentUser}
              onNavigateTab={(tab) => setActiveTab(tab)}
            />
          )}

          {/* 国家卫健委智慧管理评级与 HIS/PACS 数据互联质控专区 */}
          {activeTab === 'smart_management' && (
            <SmartManagementRatingView
              equipments={equipmentList}
              onOpenTroubleshootModal={handleOpenAiTroubleshoot}
            />
          )}

          {/* 全院设备空间数字孪生模拟沙盘与突发应急动员推演 */}
          {activeTab === 'digital_twin_sandbox' && (
            <EquipmentDigitalTwinSandbox
              equipments={equipmentList}
              onOpenBorrowModal={(eq) => setBorrowModalEquipment(eq || equipmentList[0])}
              onOpenTroubleshootModal={handleOpenAiTroubleshoot}
            />
          )}
            </>
          )}
          </Suspense>
        </main>
      </div>

      <Suspense fallback={null}>
      {/* 移动端即时协同与消息推送抽屉 (企业微信 / 钉钉 / 移动护理PDA) */}
      {isMobileNotificationDrawerOpen && (
      <MobileNotificationCenterDrawer
        isOpen={isMobileNotificationDrawerOpen}
        onClose={() => setIsMobileNotificationDrawerOpen(false)}
        onNavigateToMobileCollaboration={() => setActiveTab('mobile_collaboration')}
        currentUserName={currentUser?.name}
        currentUser={currentUser}
        onAcceptDispatchNotice={handleAcceptDispatchNotice}
        onOpenDispatchOrder={(workOrderId) => {
          setIsMobileNotificationDrawerOpen(false);
          setFocusedDispatchOrderId(workOrderId);
          setActiveTab('dispatch');
        }}
      />
      )}

      {/* Modals */}
      {Boolean(detailDevice) && (
      <EquipmentDetailModal
        equipment={detailDevice}
        allEquipment={userAccessibleEquipment}
        initialTab={detailInitialTab}
        onSaveEquipment={handleUpdateEquipmentDirectly}
        currentUser={currentUser}
        onClose={() => {
          setDetailDevice(null);
          setDetailInitialTab(undefined);
        }}
        onOpenRepairForDevice={(device) => {
          setDetailDevice(null);
          setRepairPreSelectedDevice(device);
          setIsRepairModalOpen(true);
        }}
        onOpenStatusChange={(device) => {
          setDetailDevice(null);
          setStatusChangeDevice(device);
          setIsStatusChangeModalOpen(true);
        }}
        onViewDepartmentDetails={(deptName) => {
          setDetailDevice(null);
          setDepartmentModalName(deptName);
        }}
        onViewAgencyTransactions={(agency) => {
          handleOpenPartnerByName(agency);
        }}
        onNavigateToApprovals={handleNavigateToApprovals}
        onNavigateToInspection={handleNavigateToInspection}
        onReportAdverseEvent={(device) => {
          setDetailDevice(null);
          handleNavigateToAdverseEvent(device);
        }}
        onBorrowEquipment={(item) => setBorrowModalEquipment(item)}
        onReturnEquipment={(item) => setReturnModalEquipment(item)}
        onNavigateToRoi={(eqId) => {
          setSelectedRoiEquipmentId(eqId);
          setActiveTab('roi');
        }}
        onOpenAiDimensionModal={(device, dim) => {
          handleOpenAiDimensionModal(device, dim);
        }}
        onPrintLoanVoucher={(eq, rec, mode) => {
          setPrintVoucherModalData({
            equipment: eq,
            loanRecord: rec,
            mode
          });
        }}
        onOpenOverdueFiling={(device) => {
          setDetailDevice(null);
          setOverdueFilingDevice(device);
        }}
        onPrintQrLabel={(device) => {
          handleOpenQrModal([device]);
        }}
        onOpenOfficialReport={handleOpenOfficialReport}
        onOpenTroubleshootModal={handleOpenAiTroubleshoot}
        onOpenLaminarScan={(item) => {
          setLaminarTargetDeviceId(item.id);
          setLaminarModalTab('scan_replace');
          setIsLaminarModalOpen(true);
        }}
        onNavigateToScrap={() => {
          setDetailDevice(null);
          setActiveTab('scrap_workflow');
        }}
        onSelectEquipment={(nextEq) => {
          setDetailDevice(nextEq);
        }}
      />
      )}

      {/* Department Detail Dossier Modal */}
      {Boolean(departmentModalName) && (
      <DepartmentDetailModal
        isOpen={!!departmentModalName}
        departmentName={departmentModalName}
        allEquipment={userAccessibleEquipment}
        currentUser={currentUser}
        customDepartments={departments}
        customStaff={staff}
        customRooms={rooms}
        onClose={() => setDepartmentModalName(null)}
        onFilterByDepartment={(dept) => {
          setDepartmentModalName(null);
          setFilterState((prev) => ({
            ...prev,
            department: dept
          }));
          setActiveTab('ledger');
          setCurrentPage(1);
        }}
        onViewEquipmentDetail={(eq) => {
          setDepartmentModalName(null);
          setDetailDevice(eq);
        }}
        onAddRepairForEquipment={(eq) => {
          setDepartmentModalName(null);
          setRepairPreSelectedDevice(eq);
          setIsRepairModalOpen(true);
        }}
        onAddEquipmentForDepartment={(dept) => {
          setDepartmentModalName(null);
          openEquipmentIntakeWorkspace(dept);
        }}
      />
      )}

      {Boolean(agencyModalName) && (
      <CalibrationAgencyModal
        isOpen={!!agencyModalName}
        agencyName={agencyModalName}
        allEquipment={userAccessibleEquipment}
        currentUser={currentUser}
        onClose={() => setAgencyModalName(null)}
        onFilterByAgency={(agency) => {
          setAgencyModalName(null);
          const dept = getUserDepartment(currentUser);
          setFilterState((prev) => ({
            ...prev,
            keyword: agency,
            ...(isDepartmentRestricted(currentUser) && dept ? { department: dept } : {})
          }));
          setActiveTab('ledger');
          setCurrentPage(1);
        }}
        onViewEquipmentDetail={(eq) => {
          setAgencyModalName(null);
          setDetailDevice(eq);
        }}
        onAddRepairForEquipment={(eq) => {
          setAgencyModalName(null);
          setRepairPreSelectedDevice(eq);
          setIsRepairModalOpen(true);
        }}
      />
      )}

      {/* Partner Organization Detail Dossier Modal */}
      {Boolean(selectedPartnerDetail) && (
      <PartnerDetailModal
        isOpen={!!selectedPartnerDetail}
        partner={selectedPartnerDetail}
        allEquipment={userAccessibleEquipment}
        currentUser={currentUser}
        onClose={() => setSelectedPartnerDetail(null)}
        onEditPartner={(partner) => {
          setSelectedPartnerDetail(null);
          setEditingPartner(partner);
          setIsAddPartnerModalOpen(true);
        }}
        onPartnerUpdated={(updated) => {
          setPartners((prev) => prev.map((p) => (p.id === updated.id ? updated : p)));
          setSelectedPartnerDetail((prev) => (prev && prev.id === updated.id ? updated : prev));
        }}
        onShowToast={showToast}
        onFilterByPartner={(partnerName) => {
          setSelectedPartnerDetail(null);
          const dept = getUserDepartment(currentUser);
          setFilterState((prev) => ({
            ...prev,
            keyword: partnerName,
            ...(isDepartmentRestricted(currentUser) && dept ? { department: dept } : {})
          }));
          setActiveTab('ledger');
          setCurrentPage(1);
        }}
        onAddRepairForEquipment={(eq) => {
          setSelectedPartnerDetail(null);
          if (eq) {
            setRepairPreSelectedDevice(eq);
          }
          setIsRepairModalOpen(true);
        }}
        onViewEquipmentDetail={(eq) => {
          setSelectedPartnerDetail(null);
          setDetailDevice(eq);
        }}
      />
      )}

      {/* Add / Edit Partner Modal */}
      {isAddPartnerModalOpen && (
      <AddPartnerModal
        isOpen={isAddPartnerModalOpen}
        editingPartner={editingPartner}
        onClose={() => {
          setIsAddPartnerModalOpen(false);
          setEditingPartner(null);
        }}
        onSubmit={handleSavePartner}
      />
      )}

      {isAddModalOpen && (
      <AddEquipmentModal
        isOpen={isAddModalOpen}
        editingEquipment={editingDevice}
        departments={departments}
        staff={staff}
        rooms={rooms}
        buildings={buildings}
        campuses={campuses}
        categoryMaster={categoryMaster}
        allEquipment={equipmentList}
        onClose={() => {
          setIsAddModalOpen(false);
          setEditingDevice(null);
        }}
        onSubmit={handleSaveEquipment}
      />
      )}

      {isVisualSearchModalOpen && (
      <VisualSearchQuickModal
        isOpen={isVisualSearchModalOpen}
        onClose={() => setIsVisualSearchModalOpen(false)}
        equipmentList={equipmentList}
        departments={departments}
        defaultDepartment={filterState.department}
        onInspectEquipment={(device) => setDetailDevice(device)}
        onReportRepair={(device) => {
          setRepairPreSelectedDevice(device);
          setIsRepairModalOpen(true);
        }}
      />
      )}

      {isRepairModalOpen && (
      <AddRepairModal
        isOpen={isRepairModalOpen}
        equipmentList={equipmentList}
        preSelectedDevice={repairPreSelectedDevice}
        currentUser={currentUser}
        onClose={() => {
          setIsRepairModalOpen(false);
          setRepairPreSelectedDevice(null);
        }}
        onSubmitRepair={handleSubmitRepair}
        onNavigateToApprovals={handleNavigateToApprovals}
      />
      )}

      {Boolean(statusChangeDevice) && (
      <StatusChangeModal
        equipment={statusChangeDevice}
        onClose={() => setStatusChangeDevice(null)}
        onSubmitStatusChange={handleSubmitStatusChange}
      />
      )}

      {isAiModalOpen && (
      <AiDiagnosticsModal
        isOpen={isAiModalOpen}
        equipmentList={equipmentList}
        preSelectedDevice={aiPreSelectedDevice}
        onClose={() => {
          setIsAiModalOpen(false);
          setAiPreSelectedDevice(null);
        }}
        onOpenRepairModalWithData={(device, initialDesc, initialResolution) => {
          setRepairPreSelectedDevice(device);
          setIsRepairModalOpen(true);
        }}
        onOpenStatusChange={(device) => setStatusChangeDevice(device)}
      />
      )}

      {isAiDimensionModalOpen && (
      <AiDimensionAnalysisModal
        isOpen={isAiDimensionModalOpen}
        onClose={() => {
          setIsAiDimensionModalOpen(false);
          setAiDimensionSelectedDevice(null);
          setAiDimensionInitialDim(undefined);
        }}
        equipmentList={equipmentList}
        preSelectedDevice={aiDimensionSelectedDevice}
        selectedIds={selectedIds}
        initialDimension={aiDimensionInitialDim}
        onOpenRepairModal={(device) => {
          setIsAiDimensionModalOpen(false);
          setRepairPreSelectedDevice(device);
          setIsRepairModalOpen(true);
        }}
        onOpenRepairModalWithData={(device, initialDesc, initialResolution) => {
          setIsAiDimensionModalOpen(false);
          setRepairPreSelectedDevice(device);
          setIsRepairModalOpen(true);
        }}
        onChangeStatusForDevice={(device) => {
          setIsAiDimensionModalOpen(false);
          setStatusChangeDevice(device);
          setIsStatusChangeModalOpen(true);
        }}
        onOpenRoiDashboard={(equipmentId) => {
          setIsAiDimensionModalOpen(false);
          setSelectedRoiEquipmentId(equipmentId);
          setActiveTab('roi');
        }}
        onOpenDetailsModal={(device) => {
          setIsAiDimensionModalOpen(false);
          setDetailDevice(device);
        }}
      />
      )}

      {isImportModalOpen && (
      <ImportModal
        isOpen={isImportModalOpen}
        onClose={() => setIsImportModalOpen(false)}
        onImport={handleBatchImport}
        existingEquipment={equipmentList}
      />
      )}

      {isExportModalOpen && (
      <ExportModal
        isOpen={isExportModalOpen}
        onClose={() => setIsExportModalOpen(false)}
        allEquipment={medicalDeviceLedgerEquipment}
        filteredEquipment={filteredEquipment}
        selectedEquipment={medicalDeviceLedgerEquipment.filter(e => selectedIds.includes(e.id))}
      />
      )}

      {/* Global QrLabelModal is now hosted centrally inside PrintCenterProvider */}

      {/* 手术室层流净化机组 初/中/高效滤网扫码换网存证 & 草料批量生码导出模态框 */}
      {isLaminarModalOpen && (
      <LaminarFilterModal
        isOpen={isLaminarModalOpen}
        onClose={() => {
          setIsLaminarModalOpen(false);
          setLaminarTargetDeviceId(null);
          setLaminarPreselectedStages(null);
        }}
        initialTab={laminarModalTab}
        equipmentList={userAccessibleEquipment}
        rooms={laminarRooms}
        preselectedEquipmentId={laminarTargetDeviceId}
        preselectedStages={laminarPreselectedStages}
        onFilterReplaced={(updatedEquipment, message) => {
          handleUpdateEquipmentDirectly(updatedEquipment);
          showToast(message, 'success');
          window.dispatchEvent(new CustomEvent('work_orders_updated'));
          window.dispatchEvent(new CustomEvent('medical_equipment_updated'));
        }}
        onNotice={(msg, type) => showToast(msg, type === 'error' ? 'warning' : (type || 'info'))}
      />
      )}

      {/* 超期服役稳定性检测与准用备案档案申报办理模态框 */}
      {Boolean(overdueFilingDevice) && (
      <OverdueEquipmentFilingModal
        equipment={overdueFilingDevice}
        currentUserName={currentUser?.name}
        onClose={() => setOverdueFilingDevice(null)}
        onSubmitFiling={handleSaveOverdueFiling}
        onOpenPrintLabel={(eq) => {
          setOverdueFilingDevice(null);
          handleOpenQrModal([eq]);
        }}
      />
      )}

      {isTransferModalOpen && (
      <BatchTransferModal
        isOpen={isTransferModalOpen}
        onClose={() => setIsTransferModalOpen(false)}
        selectedEquipment={transferEquipmentList}
        departments={departments}
        staff={staff}
        campuses={campuses}
        buildings={buildings}
        rooms={rooms}
        onConfirmTransfer={handleConfirmTransfer}
      />
      )}

      {/* 跨科室借用/调配出借登记弹窗 (主数据科室与人员调用、动态配件匹配) */}
      {Boolean(borrowModalEquipment) && (
      <BorrowEquipmentModal
        isOpen={!!borrowModalEquipment}
        equipment={borrowModalEquipment}
        onClose={() => setBorrowModalEquipment(null)}
        departments={departments}
        staff={staff}
        currentUser={currentUser}
        onConfirm={handleConfirmBorrow}
      />
      )}

      {/* 借用设备归还验收交接弹窗 (主数据人员核验、配件清点) */}
      {Boolean(returnModalEquipment) && (
      <ReturnEquipmentModal
        isOpen={!!returnModalEquipment}
        equipment={returnModalEquipment}
        onClose={() => setReturnModalEquipment(null)}
        departments={departments}
        staff={staff}
        currentUser={currentUser}
        onConfirm={handleConfirmReturn}
      />
      )}

      {/* 纸质借还交接单据打印预览弹窗 (双联签字、归档留底) */}
      {Boolean(printVoucherModalData) && (
      <LoanVoucherPrintModal
        isOpen={!!printVoucherModalData}
        equipment={printVoucherModalData?.equipment || null}
        loanRecord={printVoucherModalData?.loanRecord || null}
        mode={printVoucherModalData?.mode || 'loan'}
        onClose={() => setPrintVoucherModalData(null)}
      />
      )}

      {/* 全局操作交互反馈 (Apple 磨砂悬浮提示条) */}
      {toastMessage && (
        <div
          className={`fixed top-5 right-5 z-50 max-w-[400px] px-4 py-3 apple-floating-toast flex items-center gap-2.5 text-xs font-medium ${
            toastMessage.type === 'warning'
              ? 'border-[#FF3B30]/30'
              : ''
          }`}
        >
          {toastMessage.type === 'warning' ? (
            <ShieldAlert className="w-4 h-4 text-[#FF3B30] shrink-0" />
          ) : (
            <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
          )}
          <span className="leading-snug">{toastMessage.text}</span>
        </div>
      )}

      {/* 临床极速流（统一 Apple HIG Tier-L 悬浮窗，不破坏当前业务页面上下文） */}
      {isClinicalQuickMode && (
        <ClinicalQuickActionPortal
          equipments={equipmentList}
          onAddRepair={(equipmentId, repair) => {
            const target = equipmentList.find(e => e.id === equipmentId);
            if (target) {
              const fullRepair: RepairRecord = {
                id: repair.id || `REP-CLINICAL-${Date.now().toString().slice(-6)}`,
                equipmentId,
                equipmentName: target.name,
                equipmentSn: target.sn,
                faultDate: repair.faultDate || new Date().toISOString().replace('T', ' ').slice(0, 19),
                repairType: (repair.repairType as any) || '紧急故障维修',
                faultDescription: repair.faultDescription || '临床极速报修',
                technician: repair.technician || '待医工值班工程师响应',
                cost: 0,
                partsReplaced: '-',
                resolution: '临床极速报修已直连医工微信/钉钉响应中枢',
                status: '处理中',
                department: target.department,
                reporterName: repair.reporterName,
                reporterPhone: repair.reporterPhone,
                source: 'platform'
              };
              setEquipmentList(prev => prev.map(e => e.id === equipmentId ? {
                ...e,
                status: '故障待修' as EquipmentStatus,
                repairCount: (e.repairCount || 0) + 1,
                repairRecords: [fullRepair, ...(e.repairRecords || [])]
              } : e));
              fetch(`/api/equipment/${equipmentId}/repairs`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(fullRepair)
              }).catch(e => console.warn(e));
            }
          }}
          onSwitchToEngineeringMode={() => setIsClinicalQuickMode(false)}
          onOpenUdiModal={(equipment) => {
            setUdiPreSelectedDevice(equipment || null);
            setIsUdiModalOpen(true);
          }}
        />
      )}

      {/* 全局报修实时提醒悬浮窗（统一锚定在右上角顶栏「报修提醒」下方，收起后点击顶栏按钮即可重新打开） */}
      {Boolean(globalRepairAlert) && (
        <RepairAlertPopupModal
          alert={globalRepairAlert}
          isOpen={isRepairAlertOpen}
          currentUser={currentUser}
          onClose={handleCollapseRepairAlert}
          onFastDispatch={(device, alert) => {
            handleOpenDirectDispatch(alert || device);
          }}
          onViewLogs={
            canViewCaoliaoLogs(currentUser)
              ? () => {
                  setActiveTab('caoliao_webhook_logs');
                }
              : undefined
          }
          onViewEquipmentDetail={(device) => {
            setDetailDevice(device);
          }}
          onViewRepairDetail={(alert) => {
            setSelectedGlobalRepairDetail({
              id: alert.workOrderId,
              workOrderId: alert.workOrderId,
              recordNo: alert.rawRecordNo,
              timestamp: alert.timestamp,
              equipmentId: alert.equipmentId,
              equipmentName: alert.equipmentName,
              equipmentSn: alert.sn,
              department: alert.department,
              reporterName: alert.reporterName,
              reporterPhone: alert.reporterPhone,
              faultDescription: alert.faultDescription,
              photoUrl: alert.photoUrl,
              urgency: alert.urgency,
              source: alert.source
            });
          }}
          equipmentList={equipmentList}
        />
      )}

      {/* 全局报修详情模态框 */}
      {Boolean(selectedGlobalRepairDetail) && (
      <RepairReportDetailModal
        isOpen={!!selectedGlobalRepairDetail}
        onClose={() => setSelectedGlobalRepairDetail(null)}
        data={selectedGlobalRepairDetail}
        equipmentList={equipmentList}
        currentUser={currentUser}
        onFastDispatch={(device, detail) => {
          setSelectedGlobalRepairDetail(null);
          handleOpenDirectDispatch(detail || device);
        }}
        onViewEquipmentDetail={(device) => {
          setSelectedGlobalRepairDetail(null);
          setDetailDevice(device);
        }}
      />
      )}

      {/* 国家 UDI 编码解析与专机专耗闭环工作台 */}
      {isUdiModalOpen && (
      <UdiConsumableManagementModal
        isOpen={isUdiModalOpen}
        onClose={() => setIsUdiModalOpen(false)}
        equipments={equipmentList}
        preselectedEquipment={udiPreSelectedDevice}
        onOpenBatchRecallRadar={(lot) => {
          setRadarPreSelectedLot(lot || '');
          setIsBatchRecallRadarOpen(true);
        }}
      />
      )}

      {/* 国家药监局 UDI 批次不良召回排查雷达 */}
      {isBatchRecallRadarOpen && (
      <BatchRecallRadarModal
        isOpen={isBatchRecallRadarOpen}
        onClose={() => setIsBatchRecallRadarOpen(false)}
        equipments={equipmentList}
        initialLotNumber={radarPreSelectedLot}
        onLockEquipment={(equipId, reason) => {
          if (!canChangeEquipmentStatus(currentUser)) {
            showToast('权限不足：仅医工人员或系统管理员可锁定故障设备', 'warning');
            return;
          }
          setEquipmentList(prev => prev.map(e => e.id === equipId ? {
            ...e,
            status: '故障待修' as EquipmentStatus,
            lastFaultReason: reason
          } : e));
          fetch(`/api/equipment/${equipId}/status`, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              newStatus: '故障待修',
              reason,
              operator: currentUser?.name || '药监紧急排查守护'
            })
          }).catch(e => console.warn(e));
        }}
      />
      )}

      {/* 设备全生命周期综合健康指数与多维扣分诊断模态框 */}
      {Boolean(healthScoreDevice) && (
      <HealthScoreDetailModal
        isOpen={!!healthScoreDevice}
        equipment={healthScoreDevice}
        onClose={() => setHealthScoreDevice(null)}
        onAddRepairForDevice={(device) => {
          setHealthScoreDevice(null);
          setRepairPreSelectedDevice(device);
          setIsRepairModalOpen(true);
        }}
        onChangeStatusForDevice={(device) => {
          setHealthScoreDevice(null);
          setStatusChangeDevice(device);
          setIsStatusChangeModalOpen(true);
        }}
        onViewDetails={(device) => {
          setHealthScoreDevice(null);
          setDetailDevice(device);
        }}
      />
      )}

      {/* 国家法定计量检定 / 校准证书全景防伪预览模态框 */}
      {Boolean(metrologyCertDevice) && (
      <MetrologyCertificateViewModal
        isOpen={!!metrologyCertDevice}
        equipment={metrologyCertDevice}
        onClose={() => setMetrologyCertDevice(null)}
      />
      )}

      {/* 五莲县人民医院请示报告单 (A4 高保真打印与自动生成模态框) */}
      {isOfficialReportModalOpen && (
      <HospitalOfficialReportModal
        isOpen={isOfficialReportModalOpen}
        onClose={() => setIsOfficialReportModalOpen(false)}
        reportData={activeOfficialReport}
        onSaveReport={(updated) => {
          setActiveOfficialReport(updated);
        }}
        onOpenRegulation={handleOpenRegulation}
      />
      )}

      {/* Gemini 3.8 Flash 医工专家大模型排查与维保建议模态框 */}
      {isAiTroubleshootModalOpen && (
      <AiTroubleshootModal
        isOpen={isAiTroubleshootModalOpen}
        onClose={() => setIsAiTroubleshootModalOpen(false)}
        initialEquipment={troubleshootTargetEquipment}
        allEquipments={equipmentList}
        onApplyResolutionToWorkOrder={(conclusion) => {
          setIsAiTroubleshootModalOpen(false);
          if (detailDevice) {
            handleUpdateEquipmentDirectly({
              ...detailDevice,
              lastFaultReason: conclusion
            });
          }
        }}
      />
      )}

      {/* 全局直通现场智能派工指派单模态框 (支持在任意页面进行预派工拟定、内部讨论确认与正式下发派工) */}
      {Boolean(globalDirectAssignOrder) && (
      <DispatchAssignModal
        isOpen={Boolean(globalDirectAssignOrder)}
        workOrder={globalDirectAssignOrder}
        engineers={DEFAULT_BIOMEDICAL_ENGINEERS}
        currentUserName={currentUser?.name || '医工调度中心'}
        currentUserRole={currentUser?.role || '设备科调度员'}
        canDispatch={canDispatchWorkOrder(currentUser)}
        onClose={() => setGlobalDirectAssignOrder(null)}
        onPreDispatch={handleGlobalPreDispatch}
        onAddDiscussion={handleGlobalAddDiscussion}
        onConfirmDispatch={handleConfirmGlobalDispatch}
        onNavigateToDispatchTab={(orderId) => {
          setGlobalDirectAssignOrder(null);
          setFocusedDispatchOrderId(orderId);
          setActiveTab('dispatch');
        }}
        onNavigateToVendorCollab={(vendorOrderId) => {
          setGlobalDirectAssignOrder(null);
          if (vendorOrderId) setFocusedVendorOrderId(vendorOrderId);
          setActiveTab('vendor_collaboration');
        }}
        onNavigateToProjectLedger={(projectId) => {
          setGlobalDirectAssignOrder(null);
          setFocusedProjectId(projectId);
          setActiveTab('project_ledger');
        }}
      />
      )}
      {/* 实时工程师派工任务通知弹窗（调度派工后被指派工程师即时收到） */}
      {pendingDispatchNotices.length > 0 && (
        <EngineerDispatchAlertModal
          notice={pendingDispatchNotices[0]}
          currentUser={currentUser}
          pendingCount={pendingDispatchNotices.length}
          onAcceptOrder={handleAcceptDispatchNotice}
          onOpenDispatchHall={handleOpenDispatchFromNotice}
          onDismiss={handleDismissDispatchNotice}
        />
      )}
      </Suspense>
    </div>
    </PrintCenterProvider>
  );
}
