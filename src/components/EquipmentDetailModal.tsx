import React, { useState, useMemo, useEffect } from 'react';
import { MedicalEquipment, MetrologyCatalogueItem, ThirdPartyInspectionReport, AcceptanceSignoffDetail, AuthUser } from '../types';
import { canEditEquipment, canChangeEquipmentStatus, canInitiateRepair, canAccessTab } from '../utils/authUtils';
import { ThirdPartyReportPreviewModal } from './ThirdPartyReportPreviewModal';
import { CaoliaoLabelCard } from './CaoliaoLabelCard';
import { EquipmentEnterpriseDossierCard } from './EquipmentEnterpriseDossierCard';
import { EquipmentFinanceCardSection } from './finance_assets/EquipmentFinanceCardSection';
import { EquipmentVisualGallerySection } from './visual_recognition/EquipmentVisualGallerySection';
import {
  X,
  Wrench,
  ShieldCheck,
  Calendar,
  MapPin,
  DollarSign,
  Building,
  Building2,
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  FileText,
  Activity,
  Sparkles,
  TrendingUp,
  Scale,
  Hourglass,
  Phone,
  Eye,
  FileCheck,
  FileCheck2,
  Trash2,
  ArrowRightLeft,
  RotateCcw,
  PackageCheck,
  Printer,
  ChevronRight,
  ChevronLeft,
  ChevronDown,
  ChevronUp,
  ExternalLink,
  Cpu,
  Info,
  Clock,
  Tag,
  Coins,
  Smartphone,
  QrCode,
  ShieldAlert,
  Star,
  Check,
  UserCheck,
  MessageSquare,
  ThumbsUp,
  Package,
  Zap,
  GraduationCap,
  Users,
  Camera,
  Upload,
  Maximize2,
  Minimize2,
  Video,
  Play,
  Layers,
  LayoutDashboard,
  Wind,
  Gauge,
  RefreshCw,
  ArrowLeft,
  MoreHorizontal,
  PanelRight,
  Search
} from 'lucide-react';
import { loadStoredWorkOrders } from '../utils/dispatchData';
import { getVendorCollaborationOrders } from '../utils/vendorCollaborationData';
import { isWorkOrderForEquipment, isVendorOrderForEquipment } from '../utils/equipmentMatchUtils';
import { EngineeringWorkOrder } from '../types/dispatchTypes';
import { WorkOrderStepBar } from './WorkOrderStepBar';
import { WorkOrderTrackingModal } from './WorkOrderTrackingModal';
import { WorkOrderPrintModal } from './WorkOrderPrintModal';
import { EquipmentAcceptanceModal } from './EquipmentAcceptanceModal';
import { getEquipmentAcceptanceDossier } from '../utils/equipmentAcceptanceData';
import { loadStoredAdverseEvents } from '../utils/adverseEventData';
import { getEquipmentValidityInfo } from '../utils/validityUtils';
import { getEquipmentHealthScore, getEquipmentMaintenanceNode } from '../utils/equipmentUtils';
import { getEquipmentCalibrationInfo } from '../utils/calibrationUtils';
import { isNonMedicalSpecialEquipment, isLaminarPurificationEquipment, getOverallLaminarFilterSummary, getLaminarStageStatus, isStageEnabled, getLaminarUnitRole, getLaminarUnitRoleLabel } from '../utils/laminarFilterUtils';
import { getDepartmentMasterInfo } from '../utils/masterData';
import { getEquipmentPhoto } from '../utils/equipmentPhotoUtils';
import { resolveMainCategory, resolveLevel1Category, resolveLevel2Category } from '../utils/categoryFormatter';
import { calculateEquipmentFinancialProfile, estimateRealisticPurchasePrice } from '../utils/roiEconomicsUtils';
import { EquipmentCostAnalysisTab } from './EquipmentCostAnalysisTab';
import { ImagePreviewModal } from './ImagePreviewModal';
import { HealthScoreDetailModal } from './HealthScoreDetailModal';
import { EquipmentLifecycleTimeline } from './EquipmentLifecycleTimeline';
import { ApprovalApplication } from '../types/approvalTypes';
import { EquipmentLoanRecord } from '../types';
import { LoanCountdownBadge, computeLoanTimeProgress } from './LoanTimeProgressBar';
import { VendorCollaborationRepairTracker } from './VendorCollaborationRepairTracker';
import { MaintenanceForecastTrendChart } from './MaintenanceForecastTrendChart';

export interface StackedDeckItem {
  id: string;
  tag: string;
  tagClass: string;
  statusText?: string;
  statusClass?: string;
  title: string;
  subtitle?: string;
  metaLeft?: string;
  metaRight?: string;
}

interface StackedMessageDeckProps {
  title: string;
  icon: React.ReactNode;
  items: StackedDeckItem[];
  emptyTitle: string;
  emptySubtitle: string;
  actionLabel: string;
  onNavigateFull: () => void;
  resetKey?: string;
}

const StackedMessageDeck: React.FC<StackedMessageDeckProps> = ({
  title,
  icon,
  items,
  emptyTitle,
  actionLabel,
  onNavigateFull,
  resetKey,
}) => {
  const [activeIndex, setActiveIndex] = useState(0);
  const [isExpanded, setIsExpanded] = useState(false);

  useEffect(() => {
    setActiveIndex(0);
    setIsExpanded(false);
  }, [resetKey]);

  const count = items.length;
  const safeIndex = count > 0 ? Math.min(activeIndex, count - 1) : 0;
  const currentItem = count > 0 ? items[safeIndex] : null;
  const hasMultiple = count > 1;

  // 空态极致淡化：收束为单行低对比静默信息，不喧宾夺主
  if (count === 0) {
    return (
      <div className="py-2.5 flex items-center justify-between gap-2 text-xs text-slate-400 dark:text-slate-500">
        <div className="flex items-center gap-2 min-w-0">
          <span className="opacity-55 shrink-0">{icon}</span>
          <span className="truncate">{title}</span>
          <span aria-hidden="true" className="text-slate-300 dark:text-slate-700">·</span>
          <span className="text-[11px] truncate">{emptyTitle}</span>
        </div>
        <button
          type="button"
          onClick={onNavigateFull}
          className="text-[11px] text-slate-400 hover:text-slate-700 dark:hover:text-slate-300 whitespace-nowrap shrink-0 cursor-pointer transition-colors"
        >
          {actionLabel}
        </button>
      </div>
    );
  }

  return (
    <div className="py-3 space-y-2">
      {/* 精简标题行（零胶囊） */}
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 min-w-0">
          {icon}
          <h4 className="text-xs font-semibold text-slate-800 dark:text-slate-200 truncate">{title}</h4>
          <span className="text-[11px] font-mono tabular-nums text-slate-400 dark:text-slate-500">
            ({count})
          </span>
        </div>
        <button
          type="button"
          onClick={onNavigateFull}
          className="text-[11px] font-medium text-blue-600 dark:text-blue-400 hover:underline whitespace-nowrap inline-flex items-center gap-0.5 cursor-pointer shrink-0"
        >
          <span>{actionLabel}</span>
          <ChevronRight className="w-3 h-3" />
        </button>
      </div>

      {isExpanded && hasMultiple ? (
        <div className="rounded-lg border border-[var(--app-border)] bg-[var(--app-surface-subtle)] p-2.5 space-y-2">
          <div className="flex items-center justify-between pb-1.5 border-b border-[var(--app-border)] px-0.5">
            <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400 font-mono tabular-nums">
              共 {count} 条动态
            </span>
            <button
              type="button"
              onClick={() => setIsExpanded(false)}
              className="text-[11px] text-slate-500 hover:text-slate-900 dark:hover:text-slate-200 inline-flex items-center gap-0.5 cursor-pointer whitespace-nowrap"
            >
              <span>收起</span>
              <ChevronUp className="w-3 h-3" />
            </button>
          </div>
          <div className="max-h-56 overflow-y-auto divide-y divide-[var(--app-border)]">
            {items.map((item, idx) => (
              <div
                key={item.id}
                onClick={onNavigateFull}
                className="py-2 px-1 hover:bg-[var(--app-surface)] transition cursor-pointer space-y-1 rounded"
              >
                <div className="flex items-center justify-between gap-2 text-[11px]">
                  <span className="text-slate-500 dark:text-slate-400 truncate">
                    <span className="font-mono text-slate-400 mr-1.5">#{idx + 1}</span>
                    <span className="font-medium text-slate-700 dark:text-slate-300">{item.tag}</span>
                  </span>
                  {item.statusText && (
                    <span className="text-slate-500 dark:text-slate-400 whitespace-nowrap shrink-0">
                      {item.statusText}
                    </span>
                  )}
                </div>
                <p className="text-xs font-medium text-slate-900 dark:text-slate-100 line-clamp-2 leading-snug">
                  {item.title}
                </p>
                {(item.metaLeft || item.metaRight) && (
                  <div className="flex items-center justify-between text-[11px] text-slate-400 font-mono tabular-nums">
                    <span className="truncate font-sans">{item.metaLeft}</span>
                    <span className="shrink-0">{item.metaRight}</span>
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      ) : (
        currentItem && (
          <div className="rounded-lg border border-[var(--app-border)] bg-[var(--app-surface-subtle)]/70 p-3 space-y-2 transition-colors hover:border-slate-300 dark:hover:border-slate-700">
            <div className="flex items-center justify-between gap-2 text-[11px]">
              <span className="font-medium text-slate-600 dark:text-slate-300 truncate">
                {currentItem.tag}
              </span>
              {currentItem.statusText && (
                <span className="text-slate-500 dark:text-slate-400 whitespace-nowrap shrink-0">
                  {currentItem.statusText}
                </span>
              )}
            </div>

            <p
              className="text-[13px] font-medium text-slate-900 dark:text-slate-100 line-clamp-2 leading-snug"
              title={currentItem.title}
            >
              {currentItem.title}
            </p>

            {currentItem.subtitle && (
              <p className="text-xs text-slate-500 dark:text-slate-400 line-clamp-1 leading-relaxed">
                {currentItem.subtitle}
              </p>
            )}

            <div className="pt-2 border-t border-[var(--app-border)] flex items-center justify-between gap-2 text-[11px]">
              <div className="text-slate-400 dark:text-slate-500 truncate min-w-0">
                <span className="text-slate-600 dark:text-slate-300">{currentItem.metaLeft || '-'}</span>
                {currentItem.metaRight && (
                  <span className="font-mono tabular-nums ml-1.5">· {currentItem.metaRight}</span>
                )}
              </div>

              {hasMultiple && (
                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      setActiveIndex((prev) => (prev - 1 + count) % count);
                    }}
                    className="w-5 h-5 rounded border border-[var(--app-border)] bg-[var(--app-surface)] hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-500 flex items-center justify-center transition cursor-pointer"
                    title="上一条"
                  >
                    <ChevronLeft className="w-3 h-3" />
                  </button>
                  <span className="font-mono text-[10px] text-slate-500 px-1 tabular-nums">
                    {safeIndex + 1}/{count}
                  </span>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      setActiveIndex((prev) => (prev + 1) % count);
                    }}
                    className="w-5 h-5 rounded border border-[var(--app-border)] bg-[var(--app-surface)] hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-500 flex items-center justify-center transition cursor-pointer"
                    title="下一条"
                  >
                    <ChevronRight className="w-3 h-3" />
                  </button>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      setIsExpanded(true);
                    }}
                    className="ml-1 text-[11px] text-blue-600 dark:text-blue-400 hover:underline cursor-pointer whitespace-nowrap"
                  >
                    展开
                  </button>
                </div>
              )}
            </div>
          </div>
        )
      )}
    </div>
  );
};

interface EquipmentDetailModalProps {
  equipment: MedicalEquipment | null;
  metrologyCatalogue?: MetrologyCatalogueItem[];
  onClose: () => void;
  onOpenRepairForDevice: (item: MedicalEquipment) => void;
  onOpenStatusChange: (item: MedicalEquipment) => void;
  onViewDepartmentDetails?: (departmentName: string) => void;
  onViewAgencyTransactions?: (agencyName: string, item: MedicalEquipment) => void;
  onNavigateToApprovals?: (data: Partial<ApprovalApplication>) => void;
  onBorrowEquipment?: (item: MedicalEquipment) => void;
  onReturnEquipment?: (item: MedicalEquipment) => void;
  onPrintLoanVoucher?: (equipment: MedicalEquipment, loanRecord: EquipmentLoanRecord, mode: 'loan' | 'return') => void;
  onNavigateToRoi?: (equipmentId: string) => void;
  onOpenAiDimensionModal?: (item: MedicalEquipment, initialDimension?: string) => void;
  onNavigateToInspection?: (item: MedicalEquipment) => void;
  onReportAdverseEvent?: (item: MedicalEquipment) => void;
  onOpenOverdueFiling?: (item: MedicalEquipment) => void;
  onPrintQrLabel?: (item: MedicalEquipment) => void;
  onViewAcceptanceDossier?: (item: MedicalEquipment) => void;
  workOrders?: EngineeringWorkOrder[];
  allEquipment?: MedicalEquipment[];
  initialTab?:
    | 'overview'
    | 'maintenance'
    | 'compliance'
    | 'dossier'
    | 'lifecycle_analytics'
    | 'basic'
    | 'gallery'
    | 'timeline'
    | 'roi'
    | 'repairs'
    | 'cost_analysis'
    | 'forecast'
    | 'logs'
    | 'loans'
    | 'acceptance'
    | 'laminar_filters'
    | 'caoliao_badge';
  onSaveEquipment?: (item: MedicalEquipment) => void;
  onOpenOfficialReport?: (item: MedicalEquipment, reason?: string) => void;
  onNavigateToScrap?: (item: MedicalEquipment) => void;
  onOpenTroubleshootModal?: (item: MedicalEquipment) => void;
  onOpenLaminarScan?: (item: MedicalEquipment) => void;
  onSelectEquipment?: (item: MedicalEquipment) => void;
  currentUser?: AuthUser | {
    name?: string;
    role?: string;
    department?: string;
    phone?: string;
  } | null;
}

interface FolderTabItem<T extends string = string> {
  id: T;
  label: string;
  active?: boolean;
  meta?: string | number | null;
  alert?: boolean;
}

const FOLDER_STACK_Z_CLASSES = [
  'z-[26]',
  'z-[23]',
  'z-[20]',
  'z-[17]',
  'z-[14]',
  'z-[11]',
  'z-[9]',
  'z-[7]',
  'z-[5]',
  'z-[3]',
  'z-[2]',
  'z-[1]'
] as const;

function FolderTabStrip<T extends string>({
  tabs,
  activeId,
  onSelect,
  ariaLabel,
  variant = 'primary',
  rightSlot
}: {
  tabs: FolderTabItem<T>[];
  activeId: T;
  onSelect: (id: T) => void;
  ariaLabel: string;
  variant?: 'primary' | 'secondary';
  rightSlot?: React.ReactNode;
}) {
  const activeIdx = Math.max(
    0,
    tabs.findIndex((t) => (t.active !== undefined ? t.active : t.id === activeId))
  );
  const isPrimary = variant === 'primary';

  return (
    <div
      className={
        isPrimary
          ? 'relative bg-slate-100/90 dark:bg-slate-900/75 border-t border-[var(--app-border)] shadow-[inset_0_-4px_8px_-5px_rgba(15,23,42,0.12)]'
          : 'relative bg-slate-100/60 dark:bg-slate-900/50 rounded-t-xl pt-1.5 px-2 shadow-[inset_0_-4px_8px_-6px_rgba(15,23,42,0.10)]'
      }
    >
      {/* 前景纸张底边分界线：位于后排叠放选项卡之前、当前激活选项卡之后，形成真实前后夹层 */}
      <div className="pointer-events-none absolute inset-x-0 bottom-0 h-px bg-[var(--app-border)] z-[30]" />

      <div
        className={
          isPrimary
            ? 'max-w-[1440px] mx-auto px-4 sm:px-6 lg:px-8 pt-2.5 flex items-end justify-between gap-3'
            : 'flex items-end justify-between gap-2 flex-wrap'
        }
      >
        <div
          role="tablist"
          aria-label={ariaLabel}
          className="flex items-end overflow-x-auto pl-2.5 pr-3 pt-1.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
        >
          {tabs.map((tab, idx) => {
            const isActive = tab.active !== undefined ? tab.active : tab.id === activeId;
            const distance = Math.abs(idx - activeIdx);
            const inactiveZ =
              FOLDER_STACK_Z_CLASSES[Math.min(distance, FOLDER_STACK_Z_CLASSES.length - 1)];

            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={isActive}
                onClick={() => onSelect(tab.id)}
                className={`group relative select-none cursor-pointer whitespace-nowrap shrink-0 inline-flex items-center gap-1.5 rounded-t-[11px] border border-b-0 transition-all duration-150 ${
                  idx === 0 ? 'ml-0' : '-ml-2'
                } ${
                  isActive
                    ? 'z-[40] px-4 py-2 text-xs font-semibold text-slate-900 dark:text-slate-50 bg-[var(--app-surface)] border-[var(--app-border)] shadow-[0_-3px_10px_rgba(15,23,42,0.06),6px_0_10px_-6px_rgba(15,23,42,0.18),-6px_0_10px_-6px_rgba(15,23,42,0.18)]'
                    : `${inactiveZ} px-3.5 py-1.5 text-xs font-normal text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200 bg-gradient-to-b from-slate-50 to-slate-200/80 dark:from-slate-800/95 dark:to-slate-900/95 hover:from-white hover:to-slate-100 dark:hover:from-slate-700/95 dark:hover:to-slate-800 border-slate-300/85 dark:border-slate-700/85 shadow-[inset_0_-6px_8px_-5px_rgba(15,23,42,0.16),2px_0_5px_-2px_rgba(15,23,42,0.10)] hover:z-[35] hover:-translate-y-0.5`
                }`}
              >
                {/* 激活卡顶边细蓝标识线 */}
                {isActive && (
                  <span
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-x-3 top-0 h-[2px] rounded-b-full bg-blue-600"
                  />
                )}

                {/* 激活卡底部无缝融合桥 + 真实模切凹弧耳脚 */}
                {isActive && (
                  <>
                    <span
                      aria-hidden="true"
                      className="pointer-events-none absolute inset-x-0 bottom-0 h-[2px] bg-[var(--app-surface)]"
                    />
                    <svg
                      aria-hidden="true"
                      viewBox="0 0 9 9"
                      className="pointer-events-none absolute -left-[8px] bottom-0 w-[9px] h-[9px]"
                    >
                      <path
                        d="M 0 9 L 9 9 L 9 0 A 9 9 0 0 1 0 9 Z"
                        fill="var(--app-surface)"
                      />
                      <path
                        d="M 8.5 0 A 8.5 8.5 0 0 1 0 8.5"
                        fill="none"
                        stroke="var(--app-border)"
                        strokeWidth="1"
                      />
                    </svg>
                    <svg
                      aria-hidden="true"
                      viewBox="0 0 9 9"
                      className="pointer-events-none absolute -right-[8px] bottom-0 w-[9px] h-[9px] -scale-x-100"
                    >
                      <path
                        d="M 0 9 L 9 9 L 9 0 A 9 9 0 0 1 0 9 Z"
                        fill="var(--app-surface)"
                      />
                      <path
                        d="M 8.5 0 A 8.5 8.5 0 0 1 0 8.5"
                        fill="none"
                        stroke="var(--app-border)"
                        strokeWidth="1"
                      />
                    </svg>
                  </>
                )}

                <span>{tab.label}</span>
                {tab.meta !== null && tab.meta !== undefined && (
                  <span
                    className={`font-mono tabular-nums text-[10.5px] ${
                      tab.alert
                        ? 'text-amber-600 dark:text-amber-400 font-medium'
                        : isActive
                        ? 'text-slate-500 dark:text-slate-400'
                        : 'text-slate-400 dark:text-slate-500'
                    }`}
                  >
                    {tab.meta}
                  </span>
                )}
              </button>
            );
          })}
        </div>

        {rightSlot && <div className="pb-1.5 shrink-0 z-[35]">{rightSlot}</div>}
      </div>
    </div>
  );
}

function CollapsibleArchiveSection({
  id,
  title,
  summary,
  hasData,
  isOpen,
  onToggle,
  actionSlot,
  children
}: {
  id?: string;
  title: string;
  summary: string;
  hasData: boolean;
  isOpen: boolean;
  onToggle: () => void;
  actionSlot?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <section
      id={id}
      className={`rounded-xl border transition-colors overflow-hidden ${
        hasData || isOpen
          ? 'border-[var(--app-border)] bg-[var(--app-surface)]'
          : 'border-dashed border-[var(--app-border)] bg-[var(--app-surface-subtle)]/40'
      }`}
    >
      <div className="px-4 py-2.5 flex items-center justify-between gap-3">
        <button
          type="button"
          onClick={onToggle}
          aria-expanded={isOpen}
          className="flex-1 min-w-0 flex items-center gap-2.5 text-left cursor-pointer group"
        >
          <ChevronDown
            className={`w-4 h-4 shrink-0 transition-transform duration-150 ${
              isOpen ? 'rotate-0 text-slate-600 dark:text-slate-300' : '-rotate-90 text-slate-400 dark:text-slate-500'
            }`}
          />
          <span
            className={`text-xs truncate ${
              hasData || isOpen
                ? 'font-semibold text-slate-900 dark:text-slate-100'
                : 'font-medium text-slate-500 dark:text-slate-400 group-hover:text-slate-800 dark:group-hover:text-slate-200'
            }`}
          >
            {title}
          </span>
          <span className="text-slate-300 dark:text-slate-600 shrink-0" aria-hidden="true">
            ·
          </span>
          <span
            className={`text-[11px] truncate ${
              hasData
                ? 'text-slate-500 dark:text-slate-400 font-mono tabular-nums'
                : 'text-slate-400 dark:text-slate-500'
            }`}
          >
            {summary}
          </span>
        </button>

        <div className="flex items-center gap-3 shrink-0">
          {actionSlot}
          <button
            type="button"
            onClick={onToggle}
            className="text-[11px] text-slate-400 dark:text-slate-500 hover:text-blue-600 dark:hover:text-blue-400 transition-colors cursor-pointer whitespace-nowrap"
          >
            {isOpen ? '收起' : '展开'}
          </button>
        </div>
      </div>

      {isOpen && (
        <div className="p-4 pt-3 border-t border-[var(--app-border)]">
          {children}
        </div>
      )}
    </section>
  );
}

export const EquipmentDetailModal: React.FC<EquipmentDetailModalProps> = ({
  equipment,
  metrologyCatalogue,
  allEquipment,
  onClose,
  onOpenRepairForDevice,
  onOpenStatusChange,
  onViewDepartmentDetails,
  onViewAgencyTransactions,
  onNavigateToApprovals,
  onBorrowEquipment,
  onReturnEquipment,
  onPrintLoanVoucher,
  onNavigateToRoi,
  onOpenAiDimensionModal,
  onNavigateToInspection,
  onReportAdverseEvent,
  onOpenOverdueFiling,
  onPrintQrLabel,
  onViewAcceptanceDossier,
  workOrders: workOrdersProp,
  initialTab,
  onSaveEquipment,
  onOpenOfficialReport,
  onNavigateToScrap,
  onOpenTroubleshootModal,
  onOpenLaminarScan,
  onSelectEquipment,
  currentUser,
}) => {
  const rbacUser = currentUser as AuthUser | null | undefined;
  const allowEdit = currentUser ? canEditEquipment(rbacUser) : true;
  const allowStatus = currentUser ? canChangeEquipmentStatus(rbacUser) : true;
  const allowRepair = currentUser ? canInitiateRepair(rbacUser) : true;
  const canViewScrap = currentUser ? canAccessTab(rbacUser, 'scrap_workflow') : true;
  const allowApprovals = currentUser ? canAccessTab(rbacUser, 'approvals') : true;

  type PrimaryDetailTabKey = 'overview' | 'maintenance' | 'compliance' | 'dossier' | 'lifecycle_analytics';
  type InsightSubTabKey = 'timeline' | 'loans' | 'analytics';
  type AnalyticsViewKey = 'roi' | 'cost_analysis' | 'forecast';
  type DossierSectionKey = 'gallery' | 'acceptance' | 'caoliao';

  const [activeTab, setActiveTab] = useState<PrimaryDetailTabKey>('overview');
  const [insightSubTab, setInsightSubTab] = useState<InsightSubTabKey>('timeline');
  const [timelineMode, setTimelineMode] = useState<'all' | 'status_logs'>('all');
  const [analyticsView, setAnalyticsView] = useState<AnalyticsViewKey>('roi');
  const [dossierOpenSections, setDossierOpenSections] = useState<Record<DossierSectionKey, boolean>>({
    gallery: false,
    acceptance: false,
    caoliao: false
  });
  const [overdueFilingExpanded, setOverdueFilingExpanded] = useState<boolean>(Boolean(equipment?.overdueFiling));

  const toggleDossierSection = (key: DossierSectionKey) => {
    setDossierOpenSections((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const openDetailSection = (
    target?: EquipmentDetailModalProps['initialTab'],
    opts?: { scrollToId?: string }
  ) => {
    const t = target || 'overview';
    switch (t) {
      case 'overview':
      case 'basic':
        setActiveTab('overview');
        break;
      case 'maintenance':
      case 'repairs':
        setActiveTab('maintenance');
        if (equipment?.status === '故障待修' || equipment?.status === '维护保养中') {
          setRepairSubTab('vendor_collab');
        } else {
          setRepairSubTab('all');
        }
        break;
      case 'laminar_filters':
        setActiveTab('maintenance');
        setRepairSubTab('laminar_filters');
        break;
      case 'compliance':
        setActiveTab('compliance');
        break;
      case 'dossier':
        setActiveTab('dossier');
        break;
      case 'gallery':
        setActiveTab('dossier');
        setDossierOpenSections((prev) => ({ ...prev, gallery: true }));
        break;
      case 'acceptance':
        setActiveTab('dossier');
        setDossierOpenSections((prev) => ({ ...prev, acceptance: true }));
        break;
      case 'caoliao_badge':
        setActiveTab('dossier');
        setDossierOpenSections((prev) => ({ ...prev, caoliao: true }));
        break;
      case 'lifecycle_analytics':
      case 'timeline':
        setActiveTab('lifecycle_analytics');
        setInsightSubTab('timeline');
        setTimelineMode('all');
        break;
      case 'logs':
        setActiveTab('lifecycle_analytics');
        setInsightSubTab('timeline');
        setTimelineMode('status_logs');
        break;
      case 'loans':
        setActiveTab('lifecycle_analytics');
        setInsightSubTab('loans');
        break;
      case 'roi':
        setActiveTab('lifecycle_analytics');
        setInsightSubTab('analytics');
        setAnalyticsView('roi');
        break;
      case 'cost_analysis':
        setActiveTab('lifecycle_analytics');
        setInsightSubTab('analytics');
        setAnalyticsView('cost_analysis');
        break;
      case 'forecast':
        setActiveTab('lifecycle_analytics');
        setInsightSubTab('analytics');
        setAnalyticsView('forecast');
        break;
      default:
        setActiveTab('overview');
    }

    if (opts?.scrollToId) {
      window.setTimeout(() => {
        document.getElementById(opts.scrollToId!)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }, 60);
    }
  };

  useEffect(() => {
    const hasUploadedGallery = Boolean(
      (equipment?.imageUrl && !equipment.imageUrl.startsWith('data:image/svg')) ||
        (equipment?.caoliaoPhotos && equipment.caoliaoPhotos.length > 0)
    );
    const hasBoundBadge = Boolean(
      equipment?.codeId || equipment?.caoliaoUrl || equipment?.caoliaoLabelImageUrl
    );
    setDossierOpenSections({
      gallery: hasUploadedGallery,
      acceptance: false,
      caoliao: hasBoundBadge
    });
    setOverdueFilingExpanded(Boolean(equipment?.overdueFiling));

    if (initialTab) {
      openDetailSection(initialTab);
    } else {
      setActiveTab('overview');
      setRepairSubTab('all');
      setInsightSubTab('timeline');
      setTimelineMode('all');
      setAnalyticsView('roi');
    }
  }, [initialTab, equipment?.id]);

  const [showHealthModal, setShowHealthModal] = useState(false);
  const [showPhotoPreview, setShowPhotoPreview] = useState(false);
  const [zoomedLaminarPhoto, setZoomedLaminarPhoto] = useState<{ url: string; title: string } | null>(null);
  const [showAcceptanceModal, setShowAcceptanceModal] = useState(false);
  const [acceptanceModalInitialTab, setAcceptanceModalInitialTab] = useState<
    'paper' | 'training_paper' | 'unboxing' | 'technical' | 'photos' | 'signoffs'
  >('paper');
  const [previewingReport, setPreviewingReport] = useState<ThirdPartyInspectionReport | null>(null);

  // 新机开箱验收档案数据
  const acceptanceDossier = useMemo(() => {
    if (!equipment) return null;
    return getEquipmentAcceptanceDossier(equipment);
  }, [equipment]);

  // 工作区视图模式：默认独立全屏设备档案工作台，可随时切换为右侧分屏抽屉预览
  const [workspaceMode, setWorkspaceMode] = useState<'page' | 'drawer'>('page');
  const [showActionsMenu, setShowActionsMenu] = useState(false);
  const [showDeviceSwitcher, setShowDeviceSwitcher] = useState(false);
  const [deviceSwitchKeyword, setDeviceSwitchKeyword] = useState('');

  // 设备快捷切换索引（支持上一台 / 下一台 / 关键词快搜）
  const currentDeviceIdx = useMemo(() => {
    if (!equipment || !Array.isArray(allEquipment) || allEquipment.length === 0) return -1;
    return allEquipment.findIndex((item) => item.id === equipment.id);
  }, [equipment, allEquipment]);

  const switcherFilteredEquipment = useMemo(() => {
    if (!Array.isArray(allEquipment) || allEquipment.length === 0) return [];
    const q = deviceSwitchKeyword.trim().toLowerCase();
    const list = q
      ? allEquipment.filter((item) =>
          `${item.name} ${item.model || ''} ${item.sn || ''} ${item.department || ''} ${item.internalNo || ''} ${item.assetNo || ''}`
            .toLowerCase()
            .includes(q)
        )
      : allEquipment;
    return list.slice(0, 40);
  }, [allEquipment, deviceSwitchKeyword]);

  // 维修履历专用状态：流转追踪弹窗、打印弹窗与二级过滤
  const [selectedTrackingOrder, setSelectedTrackingOrder] = useState<EngineeringWorkOrder | null>(null);
  const [selectedPrintOrder, setSelectedPrintOrder] = useState<EngineeringWorkOrder | null>(null);
  const [repairSubTab, setRepairSubTab] = useState<'all' | 'vendor_collab' | 'work_orders' | 'routine' | 'caoliao' | 'laminar_filters'>('all');
  const [caoliaoLiveRepairs, setCaoliaoLiveRepairs] = useState<any[]>([]);
  const [detailVideoModalUrl, setDetailVideoModalUrl] = useState<string | null>(null);
  const [customLabelImageUrl, setCustomLabelImageUrl] = useState<string | undefined>(equipment?.caoliaoLabelImageUrl);
  const [isSyncingBadgeMeta, setIsSyncingBadgeMeta] = useState(false);
  const [badgeSyncNotice, setBadgeSyncNotice] = useState<string | null>(null);

  // ESC 键快速关闭弹窗/返回台账（仅在无二级弹窗打开时生效）
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (showActionsMenu) {
        setShowActionsMenu(false);
        return;
      }
      if (showDeviceSwitcher) {
        setShowDeviceSwitcher(false);
        return;
      }
      if (
        showHealthModal ||
        showPhotoPreview ||
        zoomedLaminarPhoto ||
        showAcceptanceModal ||
        previewingReport ||
        selectedTrackingOrder ||
        selectedPrintOrder ||
        detailVideoModalUrl
      ) {
        return;
      }
      onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [
    showActionsMenu,
    showDeviceSwitcher,
    showHealthModal,
    showPhotoPreview,
    zoomedLaminarPhoto,
    showAcceptanceModal,
    previewingReport,
    selectedTrackingOrder,
    selectedPrintOrder,
    detailVideoModalUrl,
    onClose
  ]);

  useEffect(() => {
    setCustomLabelImageUrl(equipment?.caoliaoLabelImageUrl);
    setBadgeSyncNotice(null);
  }, [equipment?.id, equipment?.caoliaoLabelImageUrl]);

  const handleSaveLabelImage = async (dataUrl: string, decodedQrText?: string | null) => {
    if (!equipment) return;
    setCustomLabelImageUrl(dataUrl || undefined);
    try {
      const res = await fetch(`/api/caoliao/equipment/${encodeURIComponent(equipment.id)}/label-image`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          labelImageUrl: dataUrl,
          caoliaoUrl: decodedQrText && /^https?:\/\//i.test(decodedQrText) ? decodedQrText : undefined
        })
      });
      const json = await res.json();
      if (json.success && json.data) {
        onSaveEquipment?.(json.data);
        window.dispatchEvent(new CustomEvent('medical_equipment_updated'));
      }
    } catch {
      // ignore network error in standalone preview
    }
  };

  const handleSyncSingleDeviceCaoliaoMeta = async () => {
    setIsSyncingBadgeMeta(true);
    setBadgeSyncNotice(null);
    try {
      const res = await fetch('/api/caoliao/sync-equipment-codes', { method: 'POST' });
      const json = await res.json();
      if (json.success) {
        if (equipment?.id && onSaveEquipment) {
          try {
            const listRes = await fetch('/api/equipments');
            const listJson = await listRes.json();
            const items = Array.isArray(listJson) ? listJson : Array.isArray(listJson?.data) ? listJson.data : [];
            const refreshed = items.find((item: MedicalEquipment) => item.id === equipment.id);
            if (refreshed) onSaveEquipment(refreshed);
          } catch {
            // ignore refresh fallback error
          }
        }
        window.dispatchEvent(new CustomEvent('medical_equipment_updated'));
        setBadgeSyncNotice(json.message || '已从草料「医疗设备」根目录同步注册证号、活码URL与设备图片档案');
      } else {
        setBadgeSyncNotice(json.error || '同步失败');
      }
    } catch {
      setBadgeSyncNotice('网络异常，未能连接草料 RDS 服务');
    } finally {
      setIsSyncingBadgeMeta(false);
    }
  };

  // 实时直连草料 RDS 数据库（仅在设备已绑定草料 codeId 时查询，切换设备立即清零并取消过期请求）
  useEffect(() => {
    setCaoliaoLiveRepairs([]);
    const codeId = String(equipment?.codeId || '').trim();
    if (!equipment || !codeId) return;

    const controller = new AbortController();
    let cancelled = false;
    fetch(`/api/caoliao/equipment-repairs/${encodeURIComponent(codeId)}`, {
      signal: controller.signal
    })
      .then(res => res.json())
      .then(json => {
        if (!cancelled && json.success && Array.isArray(json.repairs)) {
          setCaoliaoLiveRepairs(json.repairs);
        }
      })
      .catch(() => {});

    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [equipment?.id, equipment?.codeId]);

  // 获取与当前设备匹配的工单全集
  const allStoredOrders = useMemo(() => {
    if (workOrdersProp && workOrdersProp.length > 0) return workOrdersProp;
    try {
      return loadStoredWorkOrders();
    } catch {
      return [];
    }
  }, [workOrdersProp]);

  // 严格过滤出归属于本设备的工程维修派工单（防止因默认院内序号 "1" 或同名子串匹配导致跨设备串单）
  const deviceWorkOrders = useMemo(() => {
    if (!equipment) return [];
    return allStoredOrders.filter(order => isWorkOrderForEquipment(order, equipment));
  }, [allStoredOrders, equipment]);

  // 统计具有临床评分的工单
  const ratedOrders = useMemo(() => {
    return deviceWorkOrders.filter(o => typeof o.ratingScore === 'number' && o.ratingScore > 0);
  }, [deviceWorkOrders]);

  const avgRating = useMemo(() => {
    if (ratedOrders.length === 0) return null;
    const total = ratedOrders.reduce((sum, o) => sum + (o.ratingScore || 0), 0);
    return (total / ratedOrders.length).toFixed(1);
  }, [ratedOrders]);

  const avgTimeliness = useMemo(() => {
    if (ratedOrders.length === 0) return null;
    const total = ratedOrders.reduce((sum, o) => sum + (o.ratingTimeliness || o.ratingScore || 5), 0);
    return (total / ratedOrders.length).toFixed(1);
  }, [ratedOrders]);

  const avgQuality = useMemo(() => {
    if (ratedOrders.length === 0) return null;
    const total = ratedOrders.reduce((sum, o) => sum + (o.ratingQuality || o.ratingScore || 5), 0);
    return (total / ratedOrders.length).toFixed(1);
  }, [ratedOrders]);

  const avgAttitude = useMemo(() => {
    if (ratedOrders.length === 0) return null;
    const total = ratedOrders.reduce((sum, o) => sum + (o.ratingAttitude || o.ratingScore || 5), 0);
    return (total / ratedOrders.length).toFixed(1);
  }, [ratedOrders]);

  // 当前是否存在正在进行中（未闭环）的派工维修工单
  const activeWorkOrder = useMemo(() => {
    return deviceWorkOrders.find(o => o.status !== 'closed');
  }, [deviceWorkOrders]);

  // 成本与报废阈值计算 (必须放置在所有条件 return 之前，遵守 React Hooks 规则)
  const devicePurchasePrice = useMemo(() => {
    return equipment ? estimateRealisticPurchasePrice(equipment) : 0;
  }, [equipment]);

  const deviceTotalRepairExpenditure = useMemo(() => {
    if (!equipment) return 0;
    const fromRecords = (equipment.repairRecords || []).reduce((sum, r) => sum + (r.cost || 0), 0);
    const fromOrders = deviceWorkOrders.reduce((sum, o) => {
      const isDupe = (equipment.repairRecords || []).some(r => r.id === o.id);
      return isDupe ? sum : sum + (o.totalRepairCost || 0);
    }, 0);
    return fromRecords + fromOrders;
  }, [equipment, deviceWorkOrders]);

  const repairPricePercent = useMemo(() => {
    if (!devicePurchasePrice || devicePurchasePrice <= 0) return 0;
    return Math.round((deviceTotalRepairExpenditure / devicePurchasePrice) * 100);
  }, [deviceTotalRepairExpenditure, devicePurchasePrice]);

  // 关联当前设备的外协协同维保工单与院企留言记录（严格按本设备 ID / 已关联工单 / 有效 SN 过滤）
  const deviceVendorOrders = useMemo(() => {
    if (!equipment) return [];
    try {
      const allVendor = getVendorCollaborationOrders();
      const woIds = new Set<string>(deviceWorkOrders.map(w => w.id));
      return allVendor.filter(vo => isVendorOrderForEquipment(vo, equipment, woIds));
    } catch {
      return [];
    }
  }, [equipment, deviceWorkOrders]);

  // 叠放卡组 1：维保工单 + 常规维保 + 草料实时扫码报修（倒序最新在前）
  const stackedRepairFeed: StackedDeckItem[] = useMemo(() => {
    if (!equipment) return [];
    const items: StackedDeckItem[] = [];

    // 1) 草料 RDS 实时未同步工单
    const localIds = new Set((equipment.repairRecords || []).map(r => r.id));
    const localNos = new Set(
      (equipment.repairRecords || [])
        .flatMap(r => [r.recordNo, ...(r.followupRecordNos || [])])
        .filter(Boolean)
    );
    caoliaoLiveRepairs
      .filter(cl => !localNos.has(cl.recordNo) && !localIds.has(`REP-CL-${cl.recordNo || cl.recordId}`))
      .forEach((cl) => {
        items.push({
          id: `cl-${cl.recordId || cl.recordNo}`,
          tag: '草料实时报修',
          tagClass: 'bg-emerald-50 text-emerald-800 border-emerald-300',
          statusText: cl.processStatus || '待响应',
          statusClass: 'bg-amber-100 text-amber-800',
          title: cl.faultDescription || '扫码现场提交故障反馈',
          subtitle: `单号: ${cl.recordNo || cl.recordId} · 渠道: ${cl.createSource || '扫码直报'}`,
          metaLeft: cl.reporterName || '临床报修人',
          metaRight: cl.recordTime || '',
        });
      });

    // 2) 工程派工单
    deviceWorkOrders.forEach((wo) => {
      const woStatusMap: Record<string, string> = {
        pending_dispatch: '待指派',
        dispatched: '已派单',
        arrived_inspecting: '现场排查中',
        waiting_parts: '待配件',
        repaired_pending_acceptance: '待临床验收',
        closed: '已验收闭环',
      };
      items.push({
        id: `wo-${wo.id}`,
        tag: wo.priority === 'P1_CRITICAL' ? 'P1 特急工单' : '工程派工单',
        tagClass: wo.priority === 'P1_CRITICAL' ? 'bg-rose-50 text-rose-800 border-rose-300' : 'bg-indigo-50 text-indigo-800 border-indigo-200',
        statusText: woStatusMap[wo.status] || '推进中',
        statusClass: wo.status === 'closed' ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-900',
        title: wo.faultDescription || `${wo.workOrderType} (${wo.id})`,
        subtitle: wo.repairAction || wo.faultAnalysis || `工程师: ${wo.assignedEngineerName || '待指派'} · 费用 ¥${(wo.totalRepairCost || 0).toLocaleString()}`,
        metaLeft: wo.assignedEngineerName || wo.biomedicalGroup || '医学工程科',
        metaRight: wo.reportTime || '',
      });
    });

    // 3) 设备台账维修记录（最新倒序）
    [...(equipment.repairRecords || [])].reverse().forEach((rec) => {
      const isCaoliao = rec.repairType?.includes('草料') || rec.source === 'caoliao' || rec.id?.startsWith('REP-CL');
      items.push({
        id: `rec-${rec.id}`,
        tag: isCaoliao ? '草料扫码档案' : (rec.repairType || '维保记录'),
        tagClass: isCaoliao ? 'bg-emerald-50 text-emerald-800 border-emerald-200' : 'bg-blue-50 text-blue-800 border-blue-200',
        statusText: rec.status || '已完成',
        statusClass: rec.status === '已完成' ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-800',
        title: rec.faultDescription || '预防性维护与常规检修',
        subtitle: rec.resolution || `更换备件: ${rec.partsReplaced || '无'}`,
        metaLeft: rec.reporterName || rec.technician || '维保工程师',
        metaRight: rec.faultDate || rec.completionDate || '',
      });
    });

    return items;
  }, [equipment, deviceWorkOrders, caoliaoLiveRepairs]);

  // 叠放卡组 2：外协维保协同留言 & 临床验收反馈消息
  const stackedCollabFeed: StackedDeckItem[] = useMemo(() => {
    if (!equipment) return [];
    const items: StackedDeckItem[] = [];

    // 1) 外协单位协同留言板消息（倒序最新在前）
    deviceVendorOrders.forEach((vo) => {
      const msgs = [...(vo.messages || [])].reverse();
      msgs.forEach((m, idx) => {
        items.push({
          id: `vmsg-${vo.id}-${m.id || idx}`,
          tag: m.senderRole === 'VENDOR' ? '外协工程师留言' : '院方医工协同',
          tagClass: m.senderRole === 'VENDOR' ? 'bg-purple-50 text-purple-800 border-purple-200' : 'bg-indigo-50 text-indigo-800 border-indigo-200',
          statusText: vo.vendorName ? vo.vendorName.slice(0, 6) : '外协协同',
          statusClass: 'bg-slate-100 text-slate-700',
          title: m.content,
          subtitle: `关联工单: ${vo.workOrderId || vo.id} · 故障: ${vo.faultDescription}`,
          metaLeft: m.senderName || vo.vendorContact || '协同经办人',
          metaRight: m.timestamp || vo.createdAt || '',
        });
      });

      if (msgs.length === 0) {
        items.push({
          id: `vorder-${vo.id}`,
          tag: '外协维保协同单',
          tagClass: 'bg-indigo-50 text-indigo-800 border-indigo-200',
          statusText: vo.urgencyLevel === 'HIGH' ? '紧急外协' : '协同处理中',
          statusClass: 'bg-amber-100 text-amber-900',
          title: vo.faultDescription,
          subtitle: `服务商: ${vo.vendorName} · 报价 ¥${(vo.finalNegotiatedPrice || vo.quoteGrandTotal || 0).toLocaleString()}`,
          metaLeft: vo.vendorContact || vo.vendorName,
          metaRight: vo.createdAt || '',
        });
      }
    });

    // 2) 工单临床验收评价 / 待验收提醒
    deviceWorkOrders.forEach((wo) => {
      if (wo.ratingScore) {
        items.push({
          id: `rating-${wo.id}`,
          tag: `临床评价 ${wo.ratingScore}.0★`,
          tagClass: 'bg-amber-50 text-amber-800 border-amber-300',
          statusText: '已签字验收',
          statusClass: 'bg-emerald-100 text-emerald-800',
          title: wo.clinicalFeedback || `${wo.acceptanceStaffName || '临床科室'} 完成试机核验并给予 ${wo.ratingScore} 星评价`,
          subtitle: `工单 ${wo.id} · 响应${wo.ratingTimeliness || 5}★ 质量${wo.ratingQuality || 5}★ 态度${wo.ratingAttitude || 5}★`,
          metaLeft: wo.acceptanceStaffName || '科室验收人',
          metaRight: wo.acceptanceTime || wo.reportTime || '',
        });
      } else if (wo.status === 'repaired_pending_acceptance') {
        items.push({
          id: `pending-acc-${wo.id}`,
          tag: '待临床验收',
          tagClass: 'bg-sky-50 text-sky-800 border-sky-300',
          statusText: '需签字评分',
          statusClass: 'bg-sky-100 text-sky-900',
          title: `工程师 ${wo.assignedEngineerName || ''} 已完成检修，请使用科室试机确认与服务评分`,
          subtitle: wo.faultDescription,
          metaLeft: wo.assignedEngineerName || '医学工程科',
          metaRight: wo.reportTime || '',
        });
      }
    });

    return items;
  }, [equipment, deviceVendorOrders, deviceWorkOrders]);

  // 叠放卡组 3：状态变动审计日志 + 跨科借调流转轨迹
  const stackedAuditLoanFeed: StackedDeckItem[] = useMemo(() => {
    if (!equipment) return [];
    const items: StackedDeckItem[] = [];

    const activeLoanItem = equipment.currentLoan && equipment.currentLoan.loanStatus !== 'returned' ? equipment.currentLoan : null;
    if (activeLoanItem) {
      items.push({
        id: `active-loan-${activeLoanItem.id}`,
        tag: activeLoanItem.loanStatus === 'overdue' ? '借调超期预警' : '跨科借出中',
        tagClass: activeLoanItem.loanStatus === 'overdue' ? 'bg-rose-50 text-rose-800 border-rose-300' : 'bg-teal-50 text-teal-800 border-teal-300',
        statusText: `至 ${activeLoanItem.borrowingDepartment}`,
        statusClass: activeLoanItem.loanStatus === 'overdue' ? 'bg-rose-100 text-rose-800' : 'bg-amber-100 text-amber-900',
        title: `设备当前外借至【${activeLoanItem.borrowingDepartment}】，预计 ${activeLoanItem.expectedReturnTime} 归还`,
        subtitle: `借用人: ${activeLoanItem.borrowerName} · 事由: ${activeLoanItem.borrowReason || '临床临时急用'}`,
        metaLeft: activeLoanItem.borrowerName || '借用人',
        metaRight: activeLoanItem.borrowTime || '',
      });
    }

    [...(equipment.statusLogs || [])].reverse().forEach((log) => {
      items.push({
        id: `slog-${log.id}`,
        tag: '状态变更审计',
        tagClass: 'bg-blue-50 text-blue-800 border-blue-200',
        statusText: log.newStatus,
        statusClass: log.newStatus === '正常运行' ? 'bg-emerald-100 text-emerald-800' : log.newStatus === '故障待修' ? 'bg-rose-100 text-rose-800' : 'bg-amber-100 text-amber-800',
        title: `${log.oldStatus} ➔ ${log.newStatus}`,
        subtitle: log.reason || '日常运维状态更新',
        metaLeft: `操作人: ${log.operator || '系统'}`,
        metaRight: log.timestamp || '',
      });
    });

    [...(equipment.loanHistory || [])].reverse().forEach((lh) => {
      items.push({
        id: `lh-${lh.id}`,
        tag: '历史借调归还',
        tagClass: 'bg-teal-50 text-teal-800 border-teal-200',
        statusText: '已归还',
        statusClass: 'bg-slate-100 text-slate-700',
        title: `跨科借调至【${lh.borrowingDepartment}】已完成归还验收`,
        subtitle: lh.borrowReason || `借调单号: ${lh.id}`,
        metaLeft: lh.borrowerName || '借用科室',
        metaRight: lh.actualReturnTime || lh.borrowTime || '',
      });
    });

    return items;
  }, [equipment]);

  if (!equipment) return null;

  const roiProfile = calculateEquipmentFinancialProfile(equipment);
  const photoUrl = getEquipmentPhoto(equipment);
  const activeLoan = equipment.currentLoan && equipment.currentLoan.loanStatus !== 'returned' ? equipment.currentLoan : null;
  const loanProgress = activeLoan ? computeLoanTimeProgress(activeLoan.borrowTime, activeLoan.expectedReturnTime) : null;
  const isOverdue = activeLoan?.loanStatus === 'overdue' || (loanProgress?.isOverdue ?? false);
  const totalLoanRecords = (equipment.loanHistory?.length || 0) + (activeLoan ? 1 : 0);
  const unmergedCaoliaoLiveCount = caoliaoLiveRepairs.filter(cl => !(equipment.repairRecords || []).some(r =>
    r.recordNo === cl.recordNo ||
    (r.followupRecordNos || []).includes(cl.recordNo) ||
    r.id === `REP-CL-${cl.recordNo || cl.recordId}`
  )).length;
  const totalRepairAndCollabCount =
    (equipment.repairRecords || []).length +
    deviceWorkOrders.length +
    unmergedCaoliaoLiveCount;
  const totalLifecycleEvents = 
    (equipment.manufactureDate ? 1 : 0) +
    1 + // purchase / procurement
    (equipment.enableDate ? 1 : 0) + // commissioning
    (equipment.lastCalibrationDate ? 1 : 0) +
    (equipment.repairRecords?.length || 0) +
    totalLoanRecords +
    (equipment.statusLogs?.length || 0) +
    unmergedCaoliaoLiveCount +
    (equipment.status === '停用/报废' ? 1 : 0);

  const catInfo = resolveMainCategory(equipment.categoryNo, equipment.category, `${equipment.name || ''} ${equipment.level2Category || ''} ${equipment.level1Category || ''}`);
  const l1Info = resolveLevel1Category(equipment.level1No, equipment.level1Category, equipment.categoryNo);
  const l2Info = resolveLevel2Category(equipment.level2No, equipment.level2Category, equipment.level1No);

  const deptMaster = getDepartmentMasterInfo(equipment.department);
  const nursePhone = equipment.nursePhone || deptMaster.nursePhone;
  const repairCount = equipment.repairRecords?.length || equipment.repairCount || 0;
  const totalRepairCost = equipment.repairRecords?.reduce((sum, r) => sum + (r.cost || 0), 0) || 0;
  const healthInfo = getEquipmentHealthScore(equipment);
  const maintenanceNode = getEquipmentMaintenanceNode(equipment);
  const validityInfo = getEquipmentValidityInfo(equipment);
  const calibrationInfo = getEquipmentCalibrationInfo(equipment, metrologyCatalogue);
  const isLaminarUnit = isLaminarPurificationEquipment(equipment) || isNonMedicalSpecialEquipment(equipment);
  const laminarSummary = getOverallLaminarFilterSummary(equipment);
  const laminarUrgentCount = (laminarSummary?.overdueCount || 0) + (laminarSummary?.dueSoonCount || 0);

  const isCostOverThreshold = repairPricePercent >= 50 || equipment.status === '停用/报废';
  const isCostNearThreshold = !isCostOverThreshold && repairPricePercent >= 35;

  // 状态色彩判定（极简语义色，避免胶囊堆叠）
  const getStatusTextClass = () => {
    switch (equipment.status) {
      case '正常运行':
        return 'text-emerald-700 dark:text-emerald-400';
      case '维护保养中':
        return 'text-amber-700 dark:text-amber-400';
      case '故障待修':
        return 'text-rose-700 dark:text-rose-400';
      default:
        return 'text-slate-600 dark:text-slate-400';
    }
  };

  const getStatusDotClass = () => {
    switch (equipment.status) {
      case '正常运行':
        return 'bg-emerald-500';
      case '维护保养中':
        return 'bg-amber-500';
      case '故障待修':
        return 'bg-rose-500';
      default:
        return 'bg-slate-400';
    }
  };

  type DetailTabKey = PrimaryDetailTabKey;
  const totalDynamicFeedCount =
    stackedRepairFeed.length + stackedCollabFeed.length + stackedAuditLoanFeed.length;

  const hasComplianceAlert =
    calibrationInfo.statusType === 'overdue' ||
    calibrationInfo.statusType === 'due_soon' ||
    validityInfo.riskLevel === 'high';

  const primaryNavTabs: Array<{
    id: DetailTabKey;
    label: string;
    activeMatch?: boolean;
    meta?: string | number | null;
    alert?: boolean;
  }> = [
    { id: 'overview', label: '运维速览' },
    {
      id: 'maintenance',
      label: '维保维修',
      meta:
        isLaminarUnit && laminarUrgentCount > 0
          ? `${laminarUrgentCount}预警`
          : totalRepairAndCollabCount > 0
          ? totalRepairAndCollabCount
          : null,
      alert: Boolean(activeWorkOrder || (isLaminarUnit && laminarUrgentCount > 0))
    },
    {
      id: 'compliance',
      label: '计量合规',
      meta:
        calibrationInfo.statusType === 'overdue'
          ? '超期'
          : validityInfo.riskLevel === 'high'
          ? '超龄'
          : calibrationInfo.statusType === 'due_soon'
          ? '临期'
          : null,
      alert: hasComplianceAlert
    },
    { id: 'dossier', label: '台账档案' },
    {
      id: 'lifecycle_analytics',
      label: '流转与效益',
      meta: activeLoan
        ? isOverdue
          ? '借调超期'
          : '在借'
        : isCostOverThreshold
        ? '超阈值'
        : null,
      alert: Boolean((activeLoan && isOverdue) || isCostOverThreshold)
    }
  ];

  const canSwitchDevices = Boolean(onSelectEquipment && Array.isArray(allEquipment) && allEquipment.length > 1);
  const handleSelectPrevDevice = () => {
    if (!canSwitchDevices || !allEquipment || currentDeviceIdx < 0) return;
    const prevIdx = (currentDeviceIdx - 1 + allEquipment.length) % allEquipment.length;
    onSelectEquipment?.(allEquipment[prevIdx]);
  };
  const handleSelectNextDevice = () => {
    if (!canSwitchDevices || !allEquipment || currentDeviceIdx < 0) return;
    const nextIdx = (currentDeviceIdx + 1) % allEquipment.length;
    onSelectEquipment?.(allEquipment[nextIdx]);
  };

  return (
    <div
      className={
        workspaceMode === 'drawer'
          ? 'fixed inset-0 z-40 bg-slate-900/35 flex justify-end transition-all duration-150'
          : 'fixed inset-0 z-40 w-screen h-dvh bg-[var(--app-bg)] flex flex-col transition-all duration-150'
      }
      onClick={workspaceMode === 'drawer' ? onClose : undefined}
    >
      <div
        className={
          workspaceMode === 'drawer'
            ? 'max-w-none w-full sm:w-[min(1280px,92vw)] h-full max-h-none bg-[var(--app-bg)] border-l border-[var(--app-border)] shadow-2xl flex flex-col overflow-hidden'
            : 'max-w-none max-h-none w-full h-full flex-1 flex flex-col overflow-hidden bg-[var(--app-bg)] rounded-none border-0 shadow-none'
        }
        onClick={(e) => e.stopPropagation()}
      >
        {/* ===================== 1. 精简顶栏（低视觉权重辅助导览：返回 + 面包屑 + 切设备 + 视图切换） ===================== */}
        <div className="h-10 px-4 sm:px-6 lg:px-8 bg-[var(--app-surface)] border-b border-[var(--app-border)] flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <button
              type="button"
              onClick={onClose}
              className="inline-flex items-center gap-1.5 px-2 py-1 rounded-md hover:bg-slate-100 dark:hover:bg-slate-800 text-xs font-medium text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100 transition cursor-pointer whitespace-nowrap shrink-0"
              title="返回上一视图 (Esc)"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>返回列表</span>
            </button>

            <span className="hidden sm:inline text-slate-200 dark:text-slate-700">|</span>

            <div className="hidden sm:flex items-center gap-1.5 text-xs text-slate-400 dark:text-slate-500 min-w-0">
              {onViewDepartmentDetails && equipment.department ? (
                <button
                  type="button"
                  onClick={() => onViewDepartmentDetails(equipment.department)}
                  className="hover:text-slate-800 dark:hover:text-slate-200 truncate max-w-[160px] cursor-pointer transition-colors"
                >
                  {equipment.department}
                </button>
              ) : (
                <span className="truncate max-w-[160px]">{equipment.department || '未分配科室'}</span>
              )}
              <ChevronRight className="w-3 h-3 text-slate-300 dark:text-slate-700 shrink-0" />
              <span className="text-slate-600 dark:text-slate-300 truncate max-w-[260px]">
                {equipment.name}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {/* 淡化的快捷切换设备控件 */}
            {canSwitchDevices && (
              <div className="relative flex items-center">
                <div className="inline-flex items-center rounded-md border border-[var(--app-border)] bg-[var(--app-surface)] overflow-hidden">
                  <button
                    type="button"
                    onClick={handleSelectPrevDevice}
                    className="px-1.5 py-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition cursor-pointer"
                    title="上一台设备"
                  >
                    <ChevronLeft className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setShowDeviceSwitcher((prev) => !prev);
                      setShowActionsMenu(false);
                    }}
                    className="px-2 py-1 border-x border-[var(--app-border)] text-[11px] text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 inline-flex items-center gap-1 transition cursor-pointer whitespace-nowrap font-mono tabular-nums"
                    title="快速切换其他设备"
                  >
                    <Search className="w-3 h-3 text-slate-400" />
                    <span>
                      {currentDeviceIdx >= 0 ? `${currentDeviceIdx + 1}/${allEquipment!.length}` : '切换'}
                    </span>
                    <ChevronDown className="w-3 h-3 text-slate-400" />
                  </button>
                  <button
                    type="button"
                    onClick={handleSelectNextDevice}
                    className="px-1.5 py-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition cursor-pointer"
                    title="下一台设备"
                  >
                    <ChevronRight className="w-3.5 h-3.5" />
                  </button>
                </div>

                {showDeviceSwitcher && (
                  <>
                    <div
                      className="fixed inset-0 z-40"
                      onClick={() => setShowDeviceSwitcher(false)}
                    />
                    <div className="absolute right-0 top-full mt-1.5 w-80 bg-[var(--app-surface)] border border-[var(--app-border)] rounded-lg shadow-xl z-50 overflow-hidden">
                      <div className="p-2 border-b border-[var(--app-border)]">
                        <div className="relative">
                          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                          <input
                            type="text"
                            autoFocus
                            value={deviceSwitchKeyword}
                            onChange={(e) => setDeviceSwitchKeyword(e.target.value)}
                            placeholder="搜索设备名 / 科室 / 型号 / SN..."
                            className="w-full pl-8 pr-2.5 py-1.5 text-xs bg-[var(--app-surface-subtle)] border border-[var(--app-border)] rounded text-[var(--app-text)] focus:outline-hidden focus:border-blue-500"
                          />
                        </div>
                      </div>
                      <div className="max-h-72 overflow-y-auto divide-y divide-[var(--app-border)]">
                        {switcherFilteredEquipment.length === 0 ? (
                          <div className="p-4 text-center text-xs text-slate-400">未找到匹配设备</div>
                        ) : (
                          switcherFilteredEquipment.map((item) => {
                            const isCurrent = item.id === equipment.id;
                            return (
                              <button
                                key={item.id}
                                type="button"
                                onClick={() => {
                                  onSelectEquipment?.(item);
                                  setShowDeviceSwitcher(false);
                                  setDeviceSwitchKeyword('');
                                }}
                                className={`w-full px-3 py-2 text-left transition flex items-center justify-between gap-2 cursor-pointer ${
                                  isCurrent
                                    ? 'bg-blue-50/70 dark:bg-blue-950/40'
                                    : 'hover:bg-slate-50 dark:hover:bg-slate-800/70'
                                }`}
                              >
                                <div className="min-w-0">
                                  <div className="text-xs font-medium text-slate-900 dark:text-slate-100 truncate">
                                    {item.name}
                                  </div>
                                  <div className="text-[11px] text-slate-400 truncate">
                                    {item.department} · {item.model || '-'}
                                  </div>
                                </div>
                                <span
                                  className={`text-[11px] font-medium shrink-0 ${
                                    item.status === '故障待修'
                                      ? 'text-rose-600'
                                      : item.status === '维护保养中'
                                        ? 'text-amber-600'
                                        : 'text-emerald-600'
                                  }`}
                                >
                                  {item.status}
                                </span>
                              </button>
                            );
                          })
                        )}
                      </div>
                    </div>
                  </>
                )}
              </div>
            )}

            {/* 淡化的全屏 / 抽屉切换 */}
            <div className="hidden md:inline-flex items-center p-0.5 rounded-md border border-[var(--app-border)] bg-[var(--app-surface-subtle)]">
              <button
                type="button"
                onClick={() => setWorkspaceMode('page')}
                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] transition cursor-pointer whitespace-nowrap ${
                  workspaceMode === 'page'
                    ? 'bg-[var(--app-surface)] text-slate-800 dark:text-slate-100 font-medium shadow-2xs'
                    : 'text-slate-400 hover:text-slate-700 dark:hover:text-slate-200'
                }`}
                title="独立全屏页"
              >
                <Maximize2 className="w-3 h-3" />
                <span>独立页</span>
              </button>
              <button
                type="button"
                onClick={() => setWorkspaceMode('drawer')}
                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] transition cursor-pointer whitespace-nowrap ${
                  workspaceMode === 'drawer'
                    ? 'bg-[var(--app-surface)] text-slate-800 dark:text-slate-100 font-medium shadow-2xs'
                    : 'text-slate-400 hover:text-slate-700 dark:hover:text-slate-200'
                }`}
                title="右侧分屏抽屉"
              >
                <PanelRight className="w-3 h-3" />
                <span>抽屉</span>
              </button>
            </div>

            <button
              type="button"
              onClick={onClose}
              className="p-1 rounded-md text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition cursor-pointer"
              title="关闭工作台 (Esc)"
              aria-label="关闭工作台"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* ===================== 2. 设备核心身份与标准选项卡栏（单屏高空间利用率） ===================== */}
        <div className="bg-[var(--app-surface)] shrink-0">
          <div className="max-w-[1440px] mx-auto px-4 sm:px-6 lg:px-8 py-2.5 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            {/* 左侧：清晰视觉锚点（照片 + 设备名 + 语义状态 + 淡化溯源元数据） */}
            <div className="flex items-center gap-3 min-w-0 flex-1">
              <button
                type="button"
                onClick={() => setShowPhotoPreview(true)}
                className="w-11 h-11 rounded-lg bg-slate-100 dark:bg-slate-800 overflow-hidden shrink-0 border border-[var(--app-border)] cursor-pointer relative group/p"
                title="点击放大查看设备实物照片"
              >
                <img
                  src={photoUrl}
                  alt={equipment.name}
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover group-hover/p:scale-105 transition-transform duration-200"
                />
                <div className="absolute inset-0 bg-black/35 opacity-0 group-hover/p:opacity-100 flex items-center justify-center text-white transition">
                  <Eye className="w-3.5 h-3.5" />
                </div>
              </button>

              <div className="min-w-0 flex-1 space-y-0.5">
                <div className="flex items-baseline gap-2.5 flex-wrap">
                  <h2 className="text-base sm:text-lg font-semibold text-slate-900 dark:text-slate-50 tracking-tight truncate">
                    {equipment.name}
                  </h2>
                  <span className={`text-xs font-medium whitespace-nowrap ${getStatusTextClass()}`}>
                    {equipment.status}
                  </span>
                  {isNonMedicalSpecialEquipment(equipment) && (
                    <span className="text-xs text-slate-400 whitespace-nowrap">
                      · 非医特殊设备
                    </span>
                  )}
                  {validityInfo.dualBadge ? (
                    <button
                      type="button"
                      onClick={() => onOpenOverdueFiling?.(equipment)}
                      className="text-xs text-emerald-700 dark:text-emerald-400 hover:underline font-medium cursor-pointer whitespace-nowrap"
                    >
                      · 超龄准用 ({validityInfo.dualBadge.filingNo})
                    </button>
                  ) : validityInfo.riskLevel === 'high' && allowStatus ? (
                    <button
                      type="button"
                      onClick={() => onOpenOverdueFiling?.(equipment)}
                      className="text-xs text-amber-700 dark:text-amber-400 hover:underline font-medium cursor-pointer whitespace-nowrap"
                    >
                      · 超龄+{validityInfo.yearsPast}年 (待办备案)
                    </button>
                  ) : null}
                  {activeLoan && (
                    <button
                      type="button"
                      onClick={() => openDetailSection('loans')}
                      className={`text-xs font-medium hover:underline cursor-pointer whitespace-nowrap ${
                        isOverdue ? 'text-rose-700 dark:text-rose-400' : 'text-teal-700 dark:text-teal-400'
                      }`}
                    >
                      · {isOverdue ? '借调已超期' : `借至 ${activeLoan.borrowingDepartment}`}
                    </button>
                  )}
                </div>

                {/* 淡化的关键溯源元数据行：键名弱化、键值清晰 */}
                <div className="flex items-center gap-x-2.5 gap-y-0.5 text-xs flex-wrap font-mono tabular-nums">
                  <span>
                    <span className="font-sans text-slate-400 dark:text-slate-500 mr-1">资产号</span>
                    <span className="text-slate-600 dark:text-slate-300">{equipment.assetNo || `ZC-2023-${equipment.id}`}</span>
                  </span>
                  <span className="text-slate-200 dark:text-slate-700">·</span>
                  <span>
                    <span className="font-sans text-slate-400 dark:text-slate-500 mr-1">SN</span>
                    <span className="text-slate-600 dark:text-slate-300">{equipment.sn || '未登记'}</span>
                  </span>
                  <span className="text-slate-200 dark:text-slate-700">·</span>
                  <span className="font-sans">
                    <span className="text-slate-400 dark:text-slate-500 mr-1">型号</span>
                    <span className="text-slate-600 dark:text-slate-300">{equipment.model || '-'}</span>
                  </span>
                  {equipment.internalNo && (
                    <>
                      <span className="text-slate-200 dark:text-slate-700">·</span>
                      <span>
                        <span className="font-sans text-slate-400 dark:text-slate-500 mr-1">内号</span>
                        <span className="text-slate-600 dark:text-slate-300">{equipment.internalNo}</span>
                      </span>
                    </>
                  )}
                  <span className="text-slate-200 dark:text-slate-700 hidden xl:inline">·</span>
                  <span className="font-sans text-slate-400 dark:text-slate-500 hidden xl:inline truncate max-w-[260px]">
                    [{catInfo.code}] {catInfo.name}
                  </span>
                </div>
              </div>
            </div>

            {/* 右侧：克制的 1 主操作 + 1 辅助研判 + 1 业务办理收纳菜单 */}
            <div className="flex items-center gap-2 shrink-0 flex-wrap">
              {equipment.status === '故障待修' && allowStatus && (
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onOpenStatusChange(equipment);
                  }}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-medium transition cursor-pointer whitespace-nowrap"
                >
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  <span>修复恢复运行</span>
                </button>
              )}

              {allowRepair && (
                <button
                  type="button"
                  onClick={() => onOpenRepairForDevice(equipment)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-medium transition cursor-pointer whitespace-nowrap"
                >
                  <Wrench className="w-3.5 h-3.5" />
                  <span>登记报修</span>
                </button>
              )}

              {onOpenAiDimensionModal && (
                <button
                  type="button"
                  onClick={() => onOpenAiDimensionModal(equipment)}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-[var(--app-border)] bg-[var(--app-surface)] hover:bg-[var(--app-surface-subtle)] text-slate-600 dark:text-slate-300 text-xs font-medium transition cursor-pointer whitespace-nowrap"
                >
                  <Sparkles className="w-3.5 h-3.5 text-slate-400" />
                  <span>AI 研判</span>
                </button>
              )}

              <div className="relative">
                <button
                  type="button"
                  onClick={() => {
                    setShowActionsMenu((prev) => !prev);
                    setShowDeviceSwitcher(false);
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-[var(--app-border)] bg-[var(--app-surface)] hover:bg-[var(--app-surface-subtle)] text-slate-600 dark:text-slate-300 text-xs font-medium transition cursor-pointer whitespace-nowrap"
                >
                  <MoreHorizontal className="w-3.5 h-3.5 text-slate-400" />
                  <span>业务办理</span>
                  <ChevronDown className="w-3 h-3 text-slate-400" />
                </button>

                {showActionsMenu && (
                  <>
                    <div
                      className="fixed inset-0 z-40"
                      onClick={() => setShowActionsMenu(false)}
                    />
                    <div className="absolute right-0 top-full mt-1.5 w-60 bg-[var(--app-surface)] border border-[var(--app-border)] rounded-lg shadow-xl z-50 py-1.5 text-xs">
                      <div className="px-3 py-1 text-[10px] font-medium text-slate-400">
                        现场作业与单据
                      </div>
                      {allowStatus && (
                        <button
                          type="button"
                          onClick={() => {
                            setShowActionsMenu(false);
                            onOpenStatusChange(equipment);
                          }}
                          className="w-full px-3 py-2 text-left text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 flex items-center gap-2 cursor-pointer"
                        >
                          <Activity className="w-3.5 h-3.5 text-slate-400" />
                          <span>变更设备运行状态</span>
                        </button>
                      )}
                      {isLaminarUnit && onOpenLaminarScan && (
                        <button
                          type="button"
                          onClick={() => {
                            setShowActionsMenu(false);
                            onOpenLaminarScan(equipment);
                          }}
                          className="w-full px-3 py-2 text-left text-cyan-700 dark:text-cyan-400 hover:bg-slate-50 dark:hover:bg-slate-800 flex items-center gap-2 cursor-pointer"
                        >
                          <Camera className="w-3.5 h-3.5" />
                          <span>扫码换网 · 拍照存证</span>
                        </button>
                      )}
                      {onNavigateToInspection && (
                        <button
                          type="button"
                          onClick={() => {
                            setShowActionsMenu(false);
                            onClose();
                            onNavigateToInspection(equipment);
                          }}
                          className="w-full px-3 py-2 text-left text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 flex items-center gap-2 cursor-pointer"
                        >
                          <Smartphone className="w-3.5 h-3.5 text-slate-400" />
                          <span>进入移动扫码巡检</span>
                        </button>
                      )}
                      {activeLoan && onReturnEquipment ? (
                        <button
                          type="button"
                          onClick={() => {
                            setShowActionsMenu(false);
                            onClose();
                            onReturnEquipment(equipment);
                          }}
                          className="w-full px-3 py-2 text-left text-emerald-700 dark:text-emerald-400 hover:bg-slate-50 dark:hover:bg-slate-800 flex items-center gap-2 cursor-pointer"
                        >
                          <RotateCcw className="w-3.5 h-3.5" />
                          <span>办理借用归还</span>
                        </button>
                      ) : !activeLoan && onBorrowEquipment ? (
                        <button
                          type="button"
                          onClick={() => {
                            setShowActionsMenu(false);
                            onClose();
                            onBorrowEquipment(equipment);
                          }}
                          className="w-full px-3 py-2 text-left text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 flex items-center gap-2 cursor-pointer"
                        >
                          <ArrowRightLeft className="w-3.5 h-3.5 text-slate-400" />
                          <span>发起跨科借出</span>
                        </button>
                      ) : null}
                      {onOpenTroubleshootModal && (
                        <button
                          type="button"
                          onClick={() => {
                            setShowActionsMenu(false);
                            onClose();
                            onOpenTroubleshootModal(equipment);
                          }}
                          className="w-full px-3 py-2 text-left text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 flex items-center gap-2 cursor-pointer"
                        >
                          <Zap className="w-3.5 h-3.5 text-slate-400" />
                          <span>AI 智能故障树排障</span>
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => {
                          setShowActionsMenu(false);
                          setShowAcceptanceModal(true);
                        }}
                        className="w-full px-3 py-2 text-left text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 flex items-center gap-2 cursor-pointer"
                      >
                        <FileCheck2 className="w-3.5 h-3.5 text-slate-400" />
                        <span>查看纸质开箱验收单</span>
                      </button>
                      {onPrintQrLabel && (
                        <button
                          type="button"
                          onClick={() => {
                            setShowActionsMenu(false);
                            onPrintQrLabel(equipment);
                          }}
                          className="w-full px-3 py-2 text-left text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 flex items-center gap-2 cursor-pointer"
                        >
                          <QrCode className="w-3.5 h-3.5 text-slate-400" />
                          <span>打印二维码与准用标签</span>
                        </button>
                      )}
                      {onOpenOfficialReport && (
                        <button
                          type="button"
                          onClick={() => {
                            setShowActionsMenu(false);
                            onOpenOfficialReport(equipment);
                          }}
                          className="w-full px-3 py-2 text-left text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 flex items-center gap-2 cursor-pointer"
                        >
                          <FileText className="w-3.5 h-3.5 text-slate-400" />
                          <span>开具请示报告单 (A4)</span>
                        </button>
                      )}

                      <div className="my-1 border-t border-[var(--app-border)]" />
                      <div className="px-3 py-1 text-[10px] font-medium text-slate-400">
                        审批与合规上报
                      </div>
                      {onNavigateToApprovals && allowApprovals && (allowEdit || allowStatus) && (
                        <button
                          type="button"
                          onClick={() => {
                            setShowActionsMenu(false);
                            onClose();
                            onNavigateToApprovals({
                              type: 'part_replacement',
                              equipmentId: equipment.id,
                              equipmentName: equipment.name,
                              equipmentModel: equipment.model,
                              equipmentLocation: equipment.location,
                              equipmentPurchasePrice: equipment.purchasePrice,
                              applicantDepartment: equipment.department,
                              title: `【${equipment.department}】${equipment.name} (${equipment.model}) 大额换件审批申请`
                            });
                          }}
                          className="w-full px-3 py-2 text-left text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 flex items-center gap-2 cursor-pointer"
                        >
                          <FileCheck className="w-3.5 h-3.5 text-amber-600" />
                          <span>发起大额换件审批</span>
                        </button>
                      )}
                      {(equipment.overdueFiling || (validityInfo.riskLevel === 'high' && allowStatus)) && (
                        <button
                          type="button"
                          onClick={() => {
                            setShowActionsMenu(false);
                            onOpenOverdueFiling?.(equipment);
                          }}
                          className="w-full px-3 py-2 text-left text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 flex items-center gap-2 cursor-pointer"
                        >
                          <ShieldCheck className="w-3.5 h-3.5 text-amber-600" />
                          <span>{equipment.overdueFiling ? '查看超期准用备案' : '办理超期准用备案'}</span>
                        </button>
                      )}
                      {onReportAdverseEvent && (
                        <button
                          type="button"
                          onClick={() => {
                            setShowActionsMenu(false);
                            onClose();
                            onReportAdverseEvent(equipment);
                          }}
                          className="w-full px-3 py-2 text-left text-rose-700 dark:text-rose-400 hover:bg-rose-50/70 dark:hover:bg-rose-950/40 flex items-center gap-2 cursor-pointer"
                        >
                          <ShieldAlert className="w-3.5 h-3.5" />
                          <span>不良事件警戒直报</span>
                        </button>
                      )}
                      {onNavigateToApprovals && allowApprovals && canViewScrap && (allowEdit || allowStatus) && (
                        <button
                          type="button"
                          onClick={() => {
                            setShowActionsMenu(false);
                            onClose();
                            onNavigateToApprovals({
                              type: 'scrap_disposal',
                              equipmentId: equipment.id,
                              equipmentName: equipment.name,
                              equipmentModel: equipment.model,
                              equipmentLocation: equipment.location,
                              equipmentPurchasePrice: equipment.purchasePrice,
                              equipmentPurchaseDate: equipment.purchaseDate,
                              equipmentCumulativeMaintenanceCost: (equipment.repairRecords || []).reduce((s, r) => s + (r.cost || 0), 0),
                              applicantDepartment: equipment.department,
                              title: `【${equipment.department}】${equipment.name} 报废技术鉴定申请`
                            });
                          }}
                          className="w-full px-3 py-2 text-left text-rose-700 dark:text-rose-400 hover:bg-rose-50/70 dark:hover:bg-rose-950/40 flex items-center gap-2 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          <span>发起报废技术审批</span>
                        </button>
                      )}
                      {onNavigateToScrap && canViewScrap && (allowEdit || allowStatus) && (
                        <button
                          type="button"
                          onClick={() => {
                            setShowActionsMenu(false);
                            onNavigateToScrap(equipment);
                            onClose();
                          }}
                          className="w-full px-3 py-2 text-left text-rose-700 dark:text-rose-400 hover:bg-rose-50/70 dark:hover:bg-rose-950/40 flex items-center gap-2 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          <span>进入报废鉴定工作流</span>
                        </button>
                      )}
                    </div>
                  </>
                )}
              </div>
            </div>
          </div>

          {/* 实体档案袋叠放选项卡条（前后层次叠放 + 模切圆弧耳脚 + 无缝融合前景纸张） */}
          <FolderTabStrip
            tabs={primaryNavTabs.map((t) => ({
              id: t.id,
              label: t.label,
              active: t.activeMatch,
              meta: t.meta,
              alert: t.alert
            }))}
            activeId={activeTab}
            onSelect={(id) => setActiveTab(id)}
            ariaLabel="设备档案选项卡"
            variant="primary"
          />
        </div>

        {/* ===================== 3. 单屏选项卡内容主视窗 (Tabbed Single-Screen Workspace) ===================== */}
        <div className="flex-1 min-h-0 overflow-y-auto bg-[var(--app-surface)]">
          <div className="max-w-[1440px] mx-auto px-4 sm:px-6 lg:px-8 py-4 space-y-4">
          {activeTab === 'overview' && (
            <div className="space-y-4">
              {/* ---------------- 1. 扁平 4 格核心状态速览条 (紧凑单行，不占多余纵向高度) ---------------- */}
              <div className="rounded-xl border border-[var(--app-border)] bg-[var(--app-surface)] grid grid-cols-2 lg:grid-cols-4 divide-y lg:divide-y-0 lg:divide-x divide-[var(--app-border)] overflow-hidden">
                {/* 1.1 使用科室与场所 */}
                <div className="px-4 py-2.5 flex flex-col justify-between gap-1 min-w-0">
                  <span className="text-[11px] font-normal text-slate-400 dark:text-slate-500">
                    使用科室与场所
                  </span>
                  <div className="min-w-0">
                    {equipment.department ? (
                      <button
                        type="button"
                        onClick={() => onViewDepartmentDetails?.(equipment.department)}
                        className="text-sm font-semibold text-slate-900 dark:text-slate-100 hover:text-blue-600 dark:hover:text-blue-400 transition-colors text-left truncate inline-flex items-center gap-1 max-w-full group cursor-pointer"
                        title={`查看【${equipment.department}】全景资产`}
                      >
                        <span className="truncate">{equipment.department}</span>
                        <ExternalLink className="w-3 h-3 text-slate-300 dark:text-slate-600 group-hover:text-blue-500 shrink-0" />
                      </button>
                    ) : (
                      <span className="text-sm font-normal text-slate-400 dark:text-slate-500">未分配科室</span>
                    )}
                    <div className="text-[11px] text-slate-400 dark:text-slate-500 truncate flex items-center gap-1.5">
                      <span className="truncate" title={equipment.usageLocation || equipment.location}>
                        {equipment.usageLocation || equipment.location || '未登记具体房间'}
                      </span>
                      {nursePhone && (
                        <>
                          <span className="text-slate-300 dark:text-slate-600">·</span>
                          <a
                            href={`tel:${nursePhone}`}
                            className="font-mono tabular-nums text-slate-500 dark:text-slate-400 hover:text-blue-600 dark:hover:text-blue-400 shrink-0"
                          >
                            {nursePhone}
                          </a>
                        </>
                      )}
                    </div>
                  </div>
                </div>

                {/* 1.2 资产原值与维保支出 */}
                <div className="px-4 py-2.5 flex flex-col justify-between gap-1 min-w-0">
                  <span className="text-[11px] font-normal text-slate-400 dark:text-slate-500">
                    资产原值
                  </span>
                  <div className="min-w-0">
                    <div className="text-base font-semibold font-mono tabular-nums text-slate-900 dark:text-slate-50 notranslate" translate="no">
                      ￥{equipment.purchasePrice.toLocaleString()}
                    </div>
                    <div className="text-[11px] text-slate-400 dark:text-slate-500 font-mono tabular-nums truncate">
                      {repairCount > 0 ? (
                        <>
                          报修 {repairCount} 次 · 支出{' '}
                          <span className={repairPricePercent >= 25 ? 'text-amber-600 dark:text-amber-400 font-medium' : 'text-slate-500 dark:text-slate-400'}>
                            ￥{totalRepairCost.toLocaleString()}
                          </span>
                        </>
                      ) : (
                        <span>暂无历史报修支出</span>
                      )}
                    </div>
                  </div>
                </div>

                {/* 1.3 设备健康综合评分 */}
                <button
                  type="button"
                  onClick={() => setShowHealthModal(true)}
                  className="px-4 py-2.5 flex flex-col justify-between gap-1 text-left hover:bg-[var(--app-surface-subtle)]/70 transition-colors cursor-pointer min-w-0 group"
                  title="点击查看健康评分扣分细则"
                >
                  <div className="flex items-center justify-between gap-2 w-full">
                    <span className="text-[11px] font-normal text-slate-400 dark:text-slate-500">
                      健康综合评分
                    </span>
                    <span className="text-[11px] text-slate-300 dark:text-slate-600 group-hover:text-blue-600 dark:group-hover:text-blue-400 transition-colors">
                      详情 ›
                    </span>
                  </div>
                  <div className="min-w-0">
                    <div className="flex items-baseline gap-2">
                      <span className="text-base font-semibold font-mono tabular-nums text-slate-900 dark:text-slate-50">
                        {healthInfo.score}
                        <span className="text-[11px] font-normal text-slate-400 dark:text-slate-500 ml-0.5">分</span>
                      </span>
                      <span
                        className={`text-xs font-medium ${
                          healthInfo.score >= 85
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : healthInfo.score >= 60
                            ? 'text-amber-600 dark:text-amber-400'
                            : 'text-rose-600 dark:text-rose-400'
                        }`}
                      >
                        {healthInfo.label}
                      </span>
                    </div>
                    <div className="text-[11px] text-slate-400 dark:text-slate-500 font-mono tabular-nums truncate">
                      ROI {roiProfile.annualRoi}% · 维修占比 {repairPricePercent.toFixed(1)}%
                    </div>
                  </div>
                </button>

                {/* 1.4 保养与计量合规（点击直达合规寿命选项卡） */}
                <button
                  type="button"
                  onClick={() => setActiveTab('compliance')}
                  className="px-4 py-2.5 flex flex-col justify-between gap-1 text-left hover:bg-[var(--app-surface-subtle)]/70 transition-colors cursor-pointer min-w-0 group"
                  title="点击切换至合规寿命选项卡查看计量与老龄化详情"
                >
                  <div className="flex items-center justify-between gap-2 w-full">
                    <span className="text-[11px] font-normal text-slate-400 dark:text-slate-500">
                      保养与计量合规
                    </span>
                    <span className="text-[11px] text-slate-300 dark:text-slate-600 group-hover:text-blue-600 dark:group-hover:text-blue-400 transition-colors">
                      合规 ›
                    </span>
                  </div>
                  <div className="min-w-0">
                    <div className="text-sm font-semibold font-mono tabular-nums text-slate-900 dark:text-slate-100 truncate">
                      {maintenanceNode.nextDate || maintenanceNode.statusTag}
                    </div>
                    <div className="text-[11px] text-slate-400 dark:text-slate-500 truncate flex items-center gap-1.5">
                      <span
                        className={
                          maintenanceNode.statusTag.includes('超期')
                            ? 'text-rose-600 dark:text-rose-400 font-medium'
                            : maintenanceNode.statusTag.includes('临期') || maintenanceNode.statusTag.includes('待')
                            ? 'text-amber-600 dark:text-amber-400 font-medium'
                            : 'text-slate-500 dark:text-slate-400'
                        }
                      >
                        {maintenanceNode.statusTag}
                      </span>
                      <span className="text-slate-300 dark:text-slate-600">·</span>
                      <span
                        className={
                          calibrationInfo.statusType === 'overdue'
                            ? 'text-rose-600 dark:text-rose-400 font-medium'
                            : calibrationInfo.statusType === 'due_soon'
                            ? 'text-amber-600 dark:text-amber-400 font-medium'
                            : 'text-slate-400 dark:text-slate-500'
                        }
                      >
                        计量：{calibrationInfo.statusLabel}
                      </span>
                    </div>
                  </div>
                </button>
              </div>

              {/* ---------------- 2. 紧凑单行条件提示条（仅借调中或超期准用时展示，常态零占高） ---------------- */}
              {activeLoan && loanProgress && (
                <div
                  className={`rounded-lg border px-3.5 py-2 flex items-center justify-between gap-3 flex-wrap text-xs ${
                    loanProgress.isOverdue
                      ? 'border-rose-200 dark:border-rose-900/70 bg-rose-50/50 dark:bg-rose-950/25'
                      : loanProgress.colorTheme === 'approaching'
                      ? 'border-amber-200 dark:border-amber-900/70 bg-amber-50/50 dark:bg-amber-950/25'
                      : 'border-blue-200/80 dark:border-blue-900/60 bg-blue-50/40 dark:bg-blue-950/20'
                  }`}
                >
                  <div className="flex items-center gap-2 min-w-0 flex-wrap">
                    <ArrowRightLeft className={`w-3.5 h-3.5 shrink-0 ${loanProgress.isOverdue ? 'text-rose-600' : 'text-blue-600'}`} />
                    <span className="font-semibold text-slate-900 dark:text-slate-100">
                      借调至 {activeLoan.borrowingDepartment}
                    </span>
                    <LoanCountdownBadge loan={activeLoan} variant="badge" className="text-[11px]" />
                    <span className="text-[11px] text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                      借用人 {activeLoan.borrowerName} · 应还 {activeLoan.expectedReturnTime}
                    </span>
                  </div>
                  <div className="flex items-center gap-2.5 shrink-0">
                    {onReturnEquipment && (
                      <button
                        type="button"
                        onClick={() => {
                          onClose();
                          onReturnEquipment(equipment);
                        }}
                        className="text-xs font-medium text-emerald-700 dark:text-emerald-400 hover:underline cursor-pointer"
                      >
                        办理归还
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => openDetailSection('loans')}
                      className="text-xs text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
                    >
                      借调详情 ›
                    </button>
                  </div>
                </div>
              )}

              {(activeWorkOrder || equipment.status === '故障待修') && (
                <div className="rounded-lg border border-amber-200 dark:border-amber-900/70 bg-amber-50/50 dark:bg-amber-950/25 px-3.5 py-2 flex items-center justify-between gap-3 flex-wrap text-xs">
                  <div className="flex items-center gap-2 min-w-0 flex-wrap">
                    <Wrench className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400 shrink-0" />
                    <span className="font-semibold text-slate-900 dark:text-slate-100">
                      {activeWorkOrder ? `在途维修工单 ${activeWorkOrder.id}` : '当前设备处于故障待修状态'}
                    </span>
                    <span className="text-[11px] text-amber-700 dark:text-amber-400">
                      {activeWorkOrder?.faultDescription || '请尽快安排医工现场排查或外协联动'}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => openDetailSection('repairs')}
                    className="text-xs font-medium text-amber-700 dark:text-amber-400 hover:underline cursor-pointer shrink-0"
                  >
                    进入维保协同 ›
                  </button>
                </div>
              )}

              {calibrationInfo.statusType === 'overdue' && (
                <div className="rounded-lg border border-rose-200 dark:border-rose-900/70 bg-rose-50/50 dark:bg-rose-950/25 px-3.5 py-2 flex items-center justify-between gap-3 flex-wrap text-xs">
                  <div className="flex items-center gap-2 min-w-0 flex-wrap">
                    <Scale className="w-3.5 h-3.5 text-rose-600 dark:text-rose-400 shrink-0" />
                    <span className="font-semibold text-slate-900 dark:text-slate-100">
                      法定计量检定已超期
                    </span>
                    <span className="text-[11px] font-mono tabular-nums text-rose-700 dark:text-rose-400">
                      截止日期 {calibrationInfo.nextDate} · {calibrationInfo.calibrationType}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => openDetailSection('compliance')}
                    className="text-xs font-medium text-rose-700 dark:text-rose-400 hover:underline cursor-pointer shrink-0"
                  >
                    去处理送检 ›
                  </button>
                </div>
              )}

              {equipment.overdueFiling && (
                <div className="rounded-lg border border-emerald-200/80 dark:border-emerald-900/60 bg-emerald-50/35 dark:bg-emerald-950/20 px-3.5 py-2 flex items-center justify-between gap-3 flex-wrap text-xs">
                  <div className="flex items-center gap-2 min-w-0 flex-wrap">
                    <ShieldCheck className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                    <span className="font-semibold text-slate-900 dark:text-slate-100">超期服役特许准用有效</span>
                    <span className="text-[11px] font-mono tabular-nums text-emerald-700 dark:text-emerald-400">
                      {equipment.overdueFiling.filingNo} · 准用至 {equipment.overdueFiling.validUntil}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => openDetailSection('compliance')}
                    className="text-xs text-emerald-700 dark:text-emerald-400 hover:underline cursor-pointer shrink-0"
                  >
                    查看备案与 CMA 报告 ›
                  </button>
                </div>
              )}

              {/* ---------------- 3. 单屏双栏主工作区 (8 / 4，一屏完整呈现，免上下滚动) ---------------- */}
              <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-start">
                {/* 左侧主信息栏 (xl:col-span-8)：核心台账主数据 */}
                <section className="xl:col-span-8 rounded-xl border border-[var(--app-border)] bg-[var(--app-surface)] overflow-hidden min-w-0">
                  <div className="px-4 py-2.5 border-b border-[var(--app-border)] flex items-center justify-between gap-3">
                    <h3 className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                      核心台账主数据
                    </h3>
                    <div className="flex items-center gap-3 text-[11px]">
                      <span className="font-mono tabular-nums text-slate-400 dark:text-slate-500">
                        ID #{equipment.id}
                      </span>
                      <button
                        type="button"
                        onClick={() => setActiveTab('dossier')}
                        className="text-slate-400 dark:text-slate-500 hover:text-blue-600 dark:hover:text-blue-400 transition-colors cursor-pointer"
                      >
                        财务卡片与全周期档案 ›
                      </button>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 divide-y md:divide-y-0 md:divide-x divide-[var(--app-border)]">
                    {/* 左半列：资产身份 + 规格制造 */}
                    <div className="divide-y divide-[var(--app-border)]">
                      {/* 分组 1：资产身份与溯源 */}
                      <div className="p-4 space-y-2.5">
                        <h4 className="text-[11px] font-medium text-slate-400 dark:text-slate-500">
                          资产身份与溯源
                        </h4>
                        <dl className="grid grid-cols-2 gap-x-4 gap-y-2.5">
                          <div className="min-w-0">
                            <dt className="text-[11px] font-normal text-slate-400 dark:text-slate-500">资产编号</dt>
                            <dd className="mt-0.5 text-[13px] font-mono tabular-nums font-medium text-slate-900 dark:text-slate-100 truncate">
                              {equipment.assetNo || `ZC-2023-${equipment.id}`}
                            </dd>
                          </div>
                          <div className="min-w-0">
                            <dt className="text-[11px] font-normal text-slate-400 dark:text-slate-500">出厂序列号 (SN)</dt>
                            <dd className={`mt-0.5 text-[13px] font-mono tabular-nums truncate ${equipment.sn ? 'font-medium text-slate-900 dark:text-slate-100' : 'font-normal text-slate-400 dark:text-slate-500'}`}>
                              {equipment.sn || '未登记'}
                            </dd>
                          </div>
                          <div className="min-w-0">
                            <dt className="text-[11px] font-normal text-slate-400 dark:text-slate-500">资产归属</dt>
                            <dd className="mt-0.5 text-[13px] font-medium text-slate-800 dark:text-slate-200 truncate">
                              {equipment.assetOwnership || '医院自有'}
                            </dd>
                          </div>
                          <div className="min-w-0">
                            <dt className="text-[11px] font-normal text-slate-400 dark:text-slate-500">科室内部号</dt>
                            <dd className={`mt-0.5 text-[13px] font-mono tabular-nums truncate ${equipment.internalNo ? 'font-medium text-slate-900 dark:text-slate-100' : 'font-normal text-slate-400 dark:text-slate-500'}`}>
                              {equipment.internalNo || '未登记'}
                            </dd>
                          </div>
                          <div className="min-w-0 col-span-2">
                            <dt className="text-[11px] font-normal text-slate-400 dark:text-slate-500">统一溯源码 (code_id)</dt>
                            <dd className="mt-0.5 flex items-center gap-2.5 flex-wrap">
                              <span className={`text-[13px] font-mono tabular-nums ${equipment.codeId ? 'font-medium text-slate-800 dark:text-slate-200' : 'font-normal text-slate-400 dark:text-slate-500'}`}>
                                {equipment.codeId || `COD-${equipment.id}`}
                              </span>
                              <button
                                type="button"
                                onClick={() => openDetailSection('caoliao_badge', { scrollToId: 'dossier-caoliao' })}
                                className="text-[11px] text-blue-600 dark:text-blue-400 hover:underline inline-flex items-center gap-1 cursor-pointer"
                              >
                                <QrCode className="w-3 h-3" />
                                <span>查看标牌</span>
                              </button>
                            </dd>
                          </div>
                          {equipment.registrationNo && (
                            <div className="min-w-0 col-span-2">
                              <dt className="text-[11px] font-normal text-slate-400 dark:text-slate-500">注册证编号</dt>
                              <dd className="mt-0.5 text-[13px] font-mono tabular-nums font-medium text-slate-800 dark:text-slate-200 truncate" title={equipment.registrationNo}>
                                {equipment.registrationNo}
                              </dd>
                            </div>
                          )}
                        </dl>
                      </div>

                      {/* 分组 2：规格型号与制造 */}
                      <div className="p-4 space-y-2.5">
                        <h4 className="text-[11px] font-medium text-slate-400 dark:text-slate-500">
                          规格型号与生产制造
                        </h4>
                        <dl className="grid grid-cols-2 gap-x-4 gap-y-2.5">
                          <div className="min-w-0">
                            <dt className="text-[11px] font-normal text-slate-400 dark:text-slate-500">规格型号</dt>
                            <dd className={`mt-0.5 text-[13px] font-mono truncate ${equipment.model ? 'font-medium text-slate-900 dark:text-slate-100' : 'font-normal text-slate-400 dark:text-slate-500'}`} title={equipment.model}>
                              {equipment.model || '未登记'}
                            </dd>
                          </div>
                          <div className="min-w-0">
                            <dt className="text-[11px] font-normal text-slate-400 dark:text-slate-500">生产制造厂商</dt>
                            <dd className="mt-0.5 text-[13px] min-w-0">
                              {equipment.manufacturer && equipment.manufacturer !== '-' ? (
                                <button
                                  type="button"
                                  onClick={() => onViewAgencyTransactions?.(equipment.manufacturer, equipment)}
                                  className="font-medium text-blue-600 dark:text-blue-400 hover:underline inline-flex items-center gap-1 max-w-full text-left cursor-pointer"
                                  title={`查看【${equipment.manufacturer}】往来档案`}
                                >
                                  <span className="truncate">{equipment.manufacturer}</span>
                                  <ExternalLink className="w-3 h-3 shrink-0" />
                                </button>
                              ) : (
                                <span className="text-slate-400 dark:text-slate-500">未登记</span>
                              )}
                            </dd>
                          </div>
                          <div className="min-w-0 col-span-2">
                            <dt className="text-[11px] font-normal text-slate-400 dark:text-slate-500">器械分类与品目 (NMPA)</dt>
                            <dd className="mt-0.5 text-[13px] text-slate-700 dark:text-slate-300 truncate" title={`[${catInfo.code}] ${catInfo.name} · [${l2Info.code}] ${l2Info.name}`}>
                              <span className="font-mono text-xs text-slate-500 dark:text-slate-400">[{catInfo.code}]</span>{' '}
                              {catInfo.name}
                              <span className="text-slate-300 dark:text-slate-600 mx-1.5">·</span>
                              <span className="font-mono text-xs text-slate-500 dark:text-slate-400">[{l2Info.code}]</span>{' '}
                              {l2Info.name}
                            </dd>
                          </div>
                        </dl>
                      </div>
                    </div>

                    {/* 右半列：空间归属 + 财务周期 */}
                    <div className="divide-y divide-[var(--app-border)]">
                      {/* 分组 3：空间与责任归属 */}
                      <div className="p-4 space-y-2.5">
                        <h4 className="text-[11px] font-medium text-slate-400 dark:text-slate-500">
                          空间位置与责任归属
                        </h4>
                        <dl className="grid grid-cols-2 gap-x-4 gap-y-2.5">
                          <div className="min-w-0">
                            <dt className="text-[11px] font-normal text-slate-400 dark:text-slate-500">使用科室</dt>
                            <dd className={`mt-0.5 text-[13px] truncate ${equipment.department ? 'font-medium text-slate-900 dark:text-slate-100' : 'text-slate-400 dark:text-slate-500'}`}>
                              {equipment.department || '未分配'}
                            </dd>
                          </div>
                          <div className="min-w-0">
                            <dt className="text-[11px] font-normal text-slate-400 dark:text-slate-500">具体使用场所</dt>
                            <dd className={`mt-0.5 text-[13px] truncate ${equipment.usageLocation || equipment.location ? 'font-medium text-slate-900 dark:text-slate-100' : 'text-slate-400 dark:text-slate-500'}`}>
                              {equipment.usageLocation || equipment.location || '未登记'}
                            </dd>
                          </div>
                          <div className="min-w-0 col-span-2">
                            <dt className="text-[11px] font-normal text-slate-400 dark:text-slate-500">楼宇与楼层</dt>
                            <dd className="mt-0.5 text-[13px] font-medium text-slate-800 dark:text-slate-200 truncate">
                              {equipment.building || deptMaster.building || '1号楼 综合楼'} · {equipment.floor ? `${equipment.floor}` : `${deptMaster.floor}`}
                            </dd>
                          </div>
                          <div className="min-w-0">
                            <dt className="text-[11px] font-normal text-slate-400 dark:text-slate-500">管理责任人</dt>
                            <dd className="mt-0.5 text-[13px] font-medium text-slate-800 dark:text-slate-200 truncate">
                              {equipment.manager || deptMaster.manager || '崔工 (设备科)'}
                            </dd>
                          </div>
                          <div className="min-w-0">
                            <dt className="text-[11px] font-normal text-slate-400 dark:text-slate-500">科室联系电话</dt>
                            <dd className={`mt-0.5 text-[13px] font-mono tabular-nums truncate ${nursePhone ? 'font-medium text-slate-800 dark:text-slate-200' : 'text-slate-400 dark:text-slate-500'}`}>
                              {nursePhone || '未登记'}
                            </dd>
                          </div>
                        </dl>
                      </div>

                      {/* 分组 4：财务与服役周期 */}
                      <div className="p-4 space-y-2.5">
                        <h4 className="text-[11px] font-medium text-slate-400 dark:text-slate-500">
                          财务建账与服役周期
                        </h4>
                        <dl className="grid grid-cols-2 gap-x-4 gap-y-2.5">
                          <div className="min-w-0">
                            <dt className="text-[11px] font-normal text-slate-400 dark:text-slate-500">购置入库日期</dt>
                            <dd className={`mt-0.5 text-[13px] font-mono tabular-nums ${equipment.purchaseDate ? 'font-medium text-slate-900 dark:text-slate-100' : 'text-slate-400 dark:text-slate-500'}`}>
                              {equipment.purchaseDate || '未登记'}
                            </dd>
                          </div>
                          <div className="min-w-0">
                            <dt className="text-[11px] font-normal text-slate-400 dark:text-slate-500">临床启用日期</dt>
                            <dd className={`mt-0.5 text-[13px] font-mono tabular-nums ${equipment.enableDate ? 'font-medium text-slate-900 dark:text-slate-100' : 'text-slate-400 dark:text-slate-500'}`}>
                              {equipment.enableDate || '未登记'}
                            </dd>
                          </div>
                          <div className="min-w-0">
                            <dt className="text-[11px] font-normal text-slate-400 dark:text-slate-500">设计使用年限</dt>
                            <dd className={`mt-0.5 text-[13px] font-mono tabular-nums ${equipment.productValidity ? 'font-medium text-slate-800 dark:text-slate-200' : 'text-slate-400 dark:text-slate-500'}`}>
                              {equipment.productValidity ? `${equipment.productValidity} 年` : '未标定'}
                            </dd>
                          </div>
                          <div className="min-w-0">
                            <dt className="text-[11px] font-normal text-slate-400 dark:text-slate-500">累计报修支出</dt>
                            <dd className={`mt-0.5 text-[13px] font-mono tabular-nums notranslate ${repairCount > 0 ? 'font-medium text-slate-900 dark:text-slate-100' : 'text-slate-400 dark:text-slate-500'}`} translate="no">
                              ￥{totalRepairCost.toLocaleString()}
                              <span className="text-[11px] font-normal text-slate-400 dark:text-slate-500 ml-1">({repairCount}次)</span>
                            </dd>
                          </div>
                        </dl>
                      </div>
                    </div>
                  </div>
                </section>

                {/* 右侧辅助动态栏 (xl:col-span-4)：运维速览 + 验收/活码紧凑摘要 */}
                <div className="xl:col-span-4 space-y-3.5 min-w-0">
                  {/* 运维动态速览（无动态时视觉弱化，有动态时紧凑翻阅） */}
                  {totalDynamicFeedCount === 0 ? (
                    <section className="rounded-xl border border-dashed border-[var(--app-border)] bg-[var(--app-surface)]/50 p-3.5 space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <h3 className="text-xs font-medium text-slate-500 dark:text-slate-400">
                          运维动态速览
                        </h3>
                        <span className="text-[11px] font-mono tabular-nums text-slate-400 dark:text-slate-500">
                          0 条记录
                        </span>
                      </div>
                      <p className="text-xs text-slate-400 dark:text-slate-500 leading-relaxed">
                        当前运行平稳，暂无维修工单、外协协同或异常状态流转记录。
                      </p>
                      <div className="pt-0.5 flex items-center gap-4 text-[11px]">
                        {allowRepair && (
                          <button
                            type="button"
                            onClick={() => {
                              onClose();
                              onOpenRepairForDevice(equipment);
                            }}
                            className="text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
                          >
                            登记报修
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => openDetailSection('timeline')}
                          className="text-slate-400 dark:text-slate-500 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
                        >
                          全周期轨迹 ({totalLifecycleEvents})
                        </button>
                      </div>
                    </section>
                  ) : (
                    <section className="rounded-xl border border-[var(--app-border)] bg-[var(--app-surface)] p-3.5 space-y-3">
                      <div className="flex items-center justify-between gap-2 pb-2 border-b border-[var(--app-border)]">
                        <div className="flex items-center gap-2">
                          <h3 className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                            运维动态速览
                          </h3>
                          <span className="text-[11px] font-mono tabular-nums text-slate-400 dark:text-slate-500">
                            {totalDynamicFeedCount} 条
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={() => openDetailSection('timeline')}
                          className="text-[11px] text-slate-400 dark:text-slate-500 hover:text-blue-600 dark:hover:text-blue-400 transition-colors cursor-pointer"
                        >
                          全周期轨迹 ({totalLifecycleEvents}) ›
                        </button>
                      </div>

                      <div className="space-y-2.5 divide-y divide-[var(--app-border)]/70">
                        <div>
                          <StackedMessageDeck
                            title="维修与扫码动态"
                            icon={<Wrench className="w-3.5 h-3.5 text-slate-400 shrink-0" />}
                            items={stackedRepairFeed}
                            emptyTitle="暂无报修记录"
                            emptySubtitle=""
                            actionLabel="维保维修"
                            onNavigateFull={() => openDetailSection('maintenance')}
                            resetKey={equipment.id}
                          />
                        </div>
                        <div className="pt-2.5">
                          <StackedMessageDeck
                            title="外协协同与验收"
                            icon={<MessageSquare className="w-3.5 h-3.5 text-slate-400 shrink-0" />}
                            items={stackedCollabFeed}
                            emptyTitle="暂无外协留言"
                            emptySubtitle=""
                            actionLabel="协同看板"
                            onNavigateFull={() => {
                              setActiveTab('maintenance');
                              setRepairSubTab('vendor_collab');
                            }}
                            resetKey={equipment.id}
                          />
                        </div>
                        <div className="pt-2.5">
                          <StackedMessageDeck
                            title="状态变动与借调"
                            icon={<Activity className="w-3.5 h-3.5 text-slate-400 shrink-0" />}
                            items={stackedAuditLoanFeed}
                            emptyTitle="暂无变动记录"
                            emptySubtitle=""
                            actionLabel="流转记录"
                            onNavigateFull={() =>
                              openDetailSection(activeLoan || (equipment.loanHistory?.length || 0) > 0 ? 'loans' : 'logs')
                            }
                            resetKey={equipment.id}
                          />
                        </div>
                      </div>
                    </section>
                  )}

                  {/* 档案直达紧凑联卡（验收 / 活码 / 外观图库归并至「台账档案」，此处保留轻量入口） */}
                  {(() => {
                    const isBadgeBound = Boolean(equipment.codeId || equipment.caoliaoUrl || customLabelImageUrl);
                    return (
                      <section className="rounded-xl border border-[var(--app-border)] bg-[var(--app-surface)] divide-y divide-[var(--app-border)] overflow-hidden">
                        {acceptanceDossier && (
                          <div className="p-3.5 space-y-2">
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                                开箱验收与固资建卡
                              </span>
                              <span className="text-[11px] font-medium text-emerald-600 dark:text-emerald-400">
                                五方签章合格
                              </span>
                            </div>
                            <dl className="grid grid-cols-2 gap-x-3 gap-y-1.5 text-xs">
                              <div className="min-w-0">
                                <dt className="text-[10.5px] text-slate-400 dark:text-slate-500">验收单号</dt>
                                <dd className="font-mono tabular-nums text-slate-700 dark:text-slate-300 truncate">
                                  {acceptanceDossier.acceptanceNo}
                                </dd>
                              </div>
                              <div className="min-w-0">
                                <dt className="text-[10.5px] text-slate-400 dark:text-slate-500">国资卡片号</dt>
                                <dd className={`font-mono tabular-nums truncate ${equipment.financeAssetCardNo ? 'text-slate-700 dark:text-slate-300' : 'text-slate-400 dark:text-slate-500'}`}>
                                  {equipment.financeAssetCardNo || '待财务回写'}
                                </dd>
                              </div>
                            </dl>
                            <div className="pt-0.5 flex items-center justify-between gap-2 text-[11px]">
                              <button
                                type="button"
                                onClick={() => setShowAcceptanceModal(true)}
                                className="font-medium text-blue-600 dark:text-blue-400 hover:underline inline-flex items-center gap-1 cursor-pointer"
                              >
                                <Printer className="w-3 h-3" />
                                <span>纸质验收单 (A4)</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => openDetailSection('acceptance', { scrollToId: 'dossier-acceptance' })}
                                className="text-slate-400 dark:text-slate-500 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
                              >
                                验收档案 ›
                              </button>
                            </div>
                          </div>
                        )}

                        <div className={`p-3.5 space-y-1.5 ${isBadgeBound ? '' : 'bg-[var(--app-surface-subtle)]/40'}`}>
                          <div className="flex items-center justify-between gap-2">
                            <span className={`text-xs ${isBadgeBound ? 'font-semibold text-slate-900 dark:text-slate-100' : 'font-medium text-slate-500 dark:text-slate-400'}`}>
                              活码与外观档案
                            </span>
                            <span className={`text-[11px] ${isBadgeBound ? 'text-emerald-600 dark:text-emerald-400 font-medium' : 'text-slate-400 dark:text-slate-500'}`}>
                              {isBadgeBound ? '已绑定活码' : '未绑定活码'}
                            </span>
                          </div>
                          <div className="flex items-center justify-between gap-2 text-[11px]">
                            <button
                              type="button"
                              onClick={() => openDetailSection('caoliao_badge', { scrollToId: 'dossier-caoliao' })}
                              className="text-blue-600 dark:text-blue-400 hover:underline inline-flex items-center gap-1 cursor-pointer"
                            >
                              <QrCode className="w-3 h-3" />
                              <span>{isBadgeBound ? `溯源码 ${equipment.codeId || `COD-${equipment.id}`}` : '去绑定活码标牌'}</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => openDetailSection('gallery', { scrollToId: 'dossier-gallery' })}
                              className="text-slate-400 dark:text-slate-500 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
                            >
                              外观图库 ›
                            </button>
                          </div>
                        </div>
                      </section>
                    );
                  })()}
                </div>
              </div>
            </div>
          )}

          {/* ---------------- Tab: 合规寿命 (法定计量校准 + 设计寿命老龄化 + 超期准用备案) ---------------- */}
          {activeTab === 'compliance' && (
            <div className="space-y-4">
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                {/* 法定计量检定/校准 */}
                <section
                  className={`rounded-xl border p-5 flex flex-col justify-between gap-4 ${
                    calibrationInfo.statusType === 'overdue'
                      ? 'border-rose-200 dark:border-rose-900/70 bg-rose-50/35 dark:bg-rose-950/20'
                      : calibrationInfo.statusType === 'due_soon'
                      ? 'border-amber-200 dark:border-amber-900/70 bg-amber-50/35 dark:bg-amber-950/20'
                      : 'border-[var(--app-border)] bg-[var(--app-surface)]'
                  }`}
                >
                  <div className="space-y-3.5">
                    <div className="flex items-center justify-between gap-2 pb-2.5 border-b border-[var(--app-border)]">
                      <h4 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                        法定计量与校准档案
                      </h4>
                      <span
                        className={`text-xs font-medium ${
                          calibrationInfo.statusType === 'overdue'
                            ? 'text-rose-600 dark:text-rose-400'
                            : calibrationInfo.statusType === 'due_soon'
                            ? 'text-amber-600 dark:text-amber-400'
                            : 'text-emerald-600 dark:text-emerald-400'
                        }`}
                      >
                        {calibrationInfo.statusLabel}
                      </span>
                    </div>

                    <dl className="grid grid-cols-2 gap-x-5 gap-y-3 text-xs">
                      <div className="min-w-0">
                        <dt className="text-[11px] text-slate-400 dark:text-slate-500">管理类别</dt>
                        <dd className="mt-0.5 text-[13px] font-medium text-slate-900 dark:text-slate-100 truncate">
                          {calibrationInfo.calibrationType}
                        </dd>
                      </div>
                      <div className="min-w-0">
                        <dt className="text-[11px] text-slate-400 dark:text-slate-500">费用政策</dt>
                        <dd className="mt-0.5 text-[13px] font-medium text-slate-800 dark:text-slate-200 truncate">
                          {calibrationInfo.feePolicyLabel}
                        </dd>
                      </div>
                      <div className="min-w-0">
                        <dt className="text-[11px] text-slate-400 dark:text-slate-500">上次检定日期</dt>
                        <dd className="mt-0.5 text-[13px] font-mono tabular-nums text-slate-800 dark:text-slate-200">
                          {calibrationInfo.lastDate}
                        </dd>
                      </div>
                      <div className="min-w-0">
                        <dt className="text-[11px] text-slate-400 dark:text-slate-500">到期截止日期</dt>
                        <dd className="mt-0.5 text-[13px] font-mono tabular-nums font-semibold text-slate-900 dark:text-slate-100">
                          {calibrationInfo.nextDate}
                        </dd>
                      </div>
                      <div className="min-w-0">
                        <dt className="text-[11px] text-slate-400 dark:text-slate-500">证书编号</dt>
                        <dd className={`mt-0.5 text-[13px] font-mono tabular-nums truncate ${calibrationInfo.certificateNo ? 'text-slate-800 dark:text-slate-200' : 'text-slate-400 dark:text-slate-500'}`}>
                          {calibrationInfo.certificateNo || '未登记'}
                        </dd>
                      </div>
                      <div className="min-w-0">
                        <dt className="text-[11px] text-slate-400 dark:text-slate-500">检定/校准机构</dt>
                        <dd className="mt-0.5 text-[13px] min-w-0">
                          {calibrationInfo.agency && calibrationInfo.agency !== '-' && calibrationInfo.agency !== '免检' ? (
                            <button
                              type="button"
                              onClick={() => onViewAgencyTransactions?.(calibrationInfo.agency, equipment)}
                              className="text-blue-600 dark:text-blue-400 hover:underline inline-flex items-center gap-0.5 max-w-full text-left cursor-pointer"
                              title={`查看【${calibrationInfo.agency}】往来档案`}
                            >
                              <span className="truncate">{calibrationInfo.agency}</span>
                              <ExternalLink className="w-3 h-3 shrink-0" />
                            </button>
                          ) : (
                            <span className="text-slate-400 dark:text-slate-500">{calibrationInfo.agency || '未登记'}</span>
                          )}
                        </dd>
                      </div>
                    </dl>

                    <p className="text-xs text-slate-400 dark:text-slate-500 leading-relaxed">
                      {calibrationInfo.description}
                    </p>
                  </div>

                  <div className="pt-3 border-t border-[var(--app-border)] flex items-center justify-between gap-2 text-xs">
                    <span className="text-[11px] text-slate-400 dark:text-slate-500 truncate">
                      {calibrationInfo.catalogueCode ? `国家强检目录代码 ${calibrationInfo.catalogueCode}` : '医院自主等级评审质控'}
                    </span>
                    {calibrationInfo.isMandatory && (
                      <button
                        type="button"
                        onClick={() => {
                          onClose();
                          onOpenRepairForDevice(equipment);
                        }}
                        className="text-blue-600 dark:text-blue-400 hover:underline font-medium shrink-0 cursor-pointer"
                      >
                        登记送检记录
                      </button>
                    )}
                  </div>
                </section>

                {/* 设计寿命与老龄化评估 */}
                <section
                  className={`rounded-xl border p-5 flex flex-col justify-between gap-4 ${
                    validityInfo.riskLevel === 'high'
                      ? 'border-amber-200 dark:border-amber-900/70 bg-amber-50/35 dark:bg-amber-950/20'
                      : 'border-[var(--app-border)] bg-[var(--app-surface)]'
                  }`}
                >
                  <div className="space-y-3.5">
                    <div className="flex items-center justify-between gap-2 pb-2.5 border-b border-[var(--app-border)]">
                      <h4 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                        设计寿命与老龄化服役评估
                      </h4>
                      <span
                        className={`text-xs font-medium ${
                          validityInfo.riskLevel === 'high'
                            ? 'text-rose-600 dark:text-rose-400'
                            : validityInfo.riskLevel === 'medium'
                            ? 'text-amber-600 dark:text-amber-400'
                            : 'text-emerald-600 dark:text-emerald-400'
                        }`}
                      >
                        {validityInfo.riskLabel}
                      </span>
                    </div>

                    <dl className="grid grid-cols-3 gap-4 text-xs">
                      <div className="min-w-0">
                        <dt className="text-[11px] text-slate-400 dark:text-slate-500">生产日期</dt>
                        <dd className="mt-0.5 text-[13px] font-mono tabular-nums font-medium text-slate-800 dark:text-slate-200 truncate">
                          {validityInfo.manufactureDateStr}
                        </dd>
                      </div>
                      <div className="min-w-0">
                        <dt className="text-[11px] text-slate-400 dark:text-slate-500">标称年限</dt>
                        <dd className={`mt-0.5 text-[13px] font-mono tabular-nums truncate ${validityInfo.validityYears ? 'font-medium text-slate-800 dark:text-slate-200' : 'text-slate-400 dark:text-slate-500'}`}>
                          {validityInfo.validityYears ? `${validityInfo.validityYears} 年` : '未登记'}
                        </dd>
                      </div>
                      <div className="min-w-0">
                        <dt className="text-[11px] text-slate-400 dark:text-slate-500">设计到期</dt>
                        <dd className="mt-0.5 text-[13px] font-mono tabular-nums font-semibold text-slate-900 dark:text-slate-100 truncate">
                          {validityInfo.expirationDateStr}
                        </dd>
                      </div>
                    </dl>

                    <p className="text-xs text-slate-400 dark:text-slate-500 leading-relaxed">
                      {validityInfo.riskDescription}
                    </p>
                  </div>

                  <div className="pt-3 border-t border-[var(--app-border)] flex items-center justify-between gap-2 text-xs flex-wrap">
                    <span className="text-[11px] text-slate-400 dark:text-slate-500">依据原厂出厂标准核定</span>
                    <div className="flex items-center gap-3">
                      {validityInfo.riskLevel === 'high' && !equipment.overdueFiling && onOpenOverdueFiling && allowStatus && (
                        <button
                          type="button"
                          onClick={() => onOpenOverdueFiling(equipment)}
                          className="text-emerald-600 dark:text-emerald-400 hover:underline font-medium cursor-pointer"
                        >
                          办理超期准用备案
                        </button>
                      )}
                      {validityInfo.riskLevel === 'high' && allowStatus && canViewScrap && (
                        <button
                          type="button"
                          onClick={() => {
                            onClose();
                            onOpenStatusChange(equipment);
                          }}
                          className="text-amber-700 dark:text-amber-400 hover:underline font-medium cursor-pointer"
                        >
                          申请报废鉴定
                        </button>
                      )}
                    </div>
                  </div>
                </section>
              </div>

              {/* 超期服役特许准用备案（有则默认展开，无则自动折叠为单行弱化提示） */}
              <CollapsibleArchiveSection
                title="超期服役稳定性检测与特许准用备案档案"
                summary={
                  equipment.overdueFiling
                    ? `备案号 ${equipment.overdueFiling.filingNo} · 准用至 ${equipment.overdueFiling.validUntil}`
                    : '暂无特许准用备案记录'
                }
                hasData={Boolean(equipment.overdueFiling)}
                isOpen={overdueFilingExpanded}
                onToggle={() => setOverdueFilingExpanded((v) => !v)}
                actionSlot={
                  !equipment.overdueFiling && validityInfo.riskLevel === 'high' && onOpenOverdueFiling && allowStatus ? (
                    <button
                      type="button"
                      onClick={() => onOpenOverdueFiling(equipment)}
                      className="text-[11px] font-medium text-emerald-600 dark:text-emerald-400 hover:underline cursor-pointer whitespace-nowrap"
                    >
                      办理准用备案
                    </button>
                  ) : undefined
                }
              >
                {equipment.overdueFiling ? (
                  <div className="space-y-3">
                    <div className="flex items-center justify-between flex-wrap gap-3">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <ShieldCheck className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                        <div className="min-w-0">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                              备案号 {equipment.overdueFiling.filingNo}
                            </span>
                            <span className="text-[11px] font-mono tabular-nums text-emerald-700 dark:text-emerald-400">
                              准用至 {equipment.overdueFiling.validUntil}
                            </span>
                          </div>
                          <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                            {equipment.overdueFiling.continuousRunHours}h 满载稳定（漂移 {equipment.overdueFiling.driftRate}）· 责任工程师 {equipment.overdueFiling.leadEngineer}
                          </p>
                        </div>
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        {onPrintQrLabel && (
                          <button
                            type="button"
                            onClick={() => onPrintQrLabel(equipment)}
                            className="h-8 px-3 rounded-lg bg-[var(--app-surface)] hover:bg-[var(--app-surface-subtle)] text-slate-700 dark:text-slate-200 border border-[var(--app-border)] text-xs font-medium inline-flex items-center gap-1.5 transition-colors cursor-pointer"
                          >
                            <Printer className="w-3.5 h-3.5 text-slate-400" />
                            <span>准用标牌贴</span>
                          </button>
                        )}
                        {onOpenOverdueFiling && (
                          <button
                            type="button"
                            onClick={() => onOpenOverdueFiling(equipment)}
                            className="h-8 px-3 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-medium inline-flex items-center gap-1.5 transition-colors cursor-pointer"
                          >
                            <FileText className="w-3.5 h-3.5" />
                            <span>查阅完整备案档案</span>
                          </button>
                        )}
                      </div>
                    </div>

                    {equipment.overdueFiling.reports && equipment.overdueFiling.reports.length > 0 && (
                      <div className="pt-2.5 border-t border-[var(--app-border)] flex items-center flex-wrap gap-x-4 gap-y-1.5 text-xs">
                        <span className="text-[11px] text-slate-400 dark:text-slate-500">
                          CMA/CNAS 第三方检测报告 ({equipment.overdueFiling.reports.length})
                        </span>
                        {equipment.overdueFiling.reports.map((rep) => (
                          <button
                            key={rep.id}
                            type="button"
                            onClick={() => setPreviewingReport(rep)}
                            className="text-xs text-emerald-700 dark:text-emerald-400 hover:underline inline-flex items-center gap-1 cursor-pointer"
                            title={rep.fileName}
                          >
                            <Eye className="w-3 h-3 shrink-0" />
                            <span className="truncate max-w-[220px]">{rep.fileName}</span>
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="flex items-center justify-between flex-wrap gap-3 text-xs text-slate-500 dark:text-slate-400">
                    <span>依据原厂标称设计年限自动监测服役状态，仅在设备超期且仍需临床使用时办理稳定性检测与特许准用备案。</span>
                    {onOpenOverdueFiling && allowStatus && (
                      <button
                        type="button"
                        onClick={() => onOpenOverdueFiling(equipment)}
                        className="text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline cursor-pointer shrink-0"
                      >
                        发起特许准用备案
                      </button>
                    )}
                  </div>
                )}
              </CollapsibleArchiveSection>
            </div>
          )}

          {/* ---------------- Tab 4: 台账档案 (财务卡片 + 360°档案 + 可折叠扩展档案组) ---------------- */}
          {activeTab === 'dossier' && (
            <div className="space-y-4">
              <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-start">
                <div className="xl:col-span-5 min-w-0">
                  <EquipmentFinanceCardSection
                    equipmentId={equipment.id}
                    allEquipment={allEquipment}
                    onSelectEquipment={onSelectEquipment}
                  />
                </div>
                <div className="xl:col-span-7 min-w-0">
                  <EquipmentEnterpriseDossierCard equipmentId={equipment.id} />
                </div>
              </div>

              {/* 可折叠档案 1：外观实拍图库与视觉指纹（无图默认折叠） */}
              {(() => {
                const hasUploadedPhotos = Boolean(
                  (equipment.imageUrl && !equipment.imageUrl.startsWith('data:image/svg')) ||
                    (equipment.caoliaoPhotos && equipment.caoliaoPhotos.length > 0)
                );
                return (
                  <CollapsibleArchiveSection
                    id="dossier-gallery"
                    title="外观实拍图库与视觉指纹"
                    summary={
                      hasUploadedPhotos
                        ? equipment.caoliaoPhotos && equipment.caoliaoPhotos.length > 0
                          ? `已收录主图及 ${equipment.caoliaoPhotos.length} 张云端实拍图`
                          : '已收录设备外观主图'
                        : '暂无实拍照片'
                    }
                    hasData={hasUploadedPhotos}
                    isOpen={dossierOpenSections.gallery}
                    onToggle={() => toggleDossierSection('gallery')}
                    actionSlot={
                      !dossierOpenSections.gallery && allowEdit ? (
                        <button
                          type="button"
                          onClick={() => setDossierOpenSections((prev) => ({ ...prev, gallery: true }))}
                          className="text-[11px] font-medium text-blue-600 dark:text-blue-400 hover:underline cursor-pointer whitespace-nowrap"
                        >
                          上传照片
                        </button>
                      ) : undefined
                    }
                  >
                    <EquipmentVisualGallerySection
                      equipmentId={equipment.id}
                      equipmentName={equipment.name}
                      canEdit={allowEdit}
                      onMainPhotoSynced={(newImageUrl) => {
                        if (allowEdit && onSaveEquipment) {
                          onSaveEquipment({ ...equipment, imageUrl: newImageUrl });
                        }
                      }}
                    />
                  </CollapsibleArchiveSection>
                );
              })()}
            </div>
          )}

          {/* ---------------- Tab 5: 流转与效益 (二级叠放选项卡：轨迹与审计 / 跨科借调流转 / 效益与预测) ---------------- */}
          {activeTab === 'lifecycle_analytics' && (
            <div className="space-y-4">
              <FolderTabStrip
                tabs={[
                  {
                    id: 'timeline' as const,
                    label: '轨迹与审计',
                    meta: totalLifecycleEvents > 0 ? totalLifecycleEvents : null
                  },
                  {
                    id: 'loans' as const,
                    label: '跨科借调流转',
                    meta: activeLoan ? (isOverdue ? '已超期' : '在借') : totalLoanRecords > 0 ? totalLoanRecords : null,
                    alert: Boolean(activeLoan && isOverdue)
                  },
                  {
                    id: 'analytics' as const,
                    label: '效益与预测',
                    meta: isCostOverThreshold ? '超阈值' : null,
                    alert: isCostOverThreshold
                  }
                ]}
                activeId={insightSubTab}
                onSelect={(id) => setInsightSubTab(id)}
                ariaLabel="流转与效益子选项卡"
                variant="secondary"
              />

              {/* 子视图 A：轨迹与审计（全生命周期时间轴与状态审计合一，彻底消除重复） */}
              {insightSubTab === 'timeline' && (
                <div className="flex items-center justify-between gap-3 flex-wrap">
                  <div className="inline-flex items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-800/80 border border-[var(--app-border)]">
                    <button
                      type="button"
                      onClick={() => setTimelineMode('all')}
                      className={`px-3 py-1 rounded-md text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                        timelineMode === 'all'
                          ? 'bg-[var(--app-surface)] text-slate-900 dark:text-slate-50 shadow-2xs'
                          : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
                      }`}
                    >
                      全部生命周期 ({totalLifecycleEvents})
                    </button>
                    <button
                      type="button"
                      onClick={() => setTimelineMode('status_logs')}
                      className={`px-3 py-1 rounded-md text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                        timelineMode === 'status_logs'
                          ? 'bg-[var(--app-surface)] text-slate-900 dark:text-slate-50 shadow-2xs'
                          : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
                      }`}
                    >
                      仅状态变更审计 ({equipment.statusLogs?.length || 0})
                    </button>
                  </div>
                  <span className="text-[11px] text-slate-400 dark:text-slate-500">
                    涵盖入库验收、维保派工、计量校准、借调流转与运行状态变更全记录
                  </span>
                </div>
              )}

              {/* 子视图 C：效益与预测（ROI / 报废阈值 / 未来12月维保预测分段切换） */}
              {insightSubTab === 'analytics' && (
                <div className="flex items-center justify-between gap-3 flex-wrap">
                  <div className="inline-flex items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-800/80 border border-[var(--app-border)]">
                    <button
                      type="button"
                      onClick={() => setAnalyticsView('roi')}
                      className={`px-3 py-1 rounded-md text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                        analyticsView === 'roi'
                          ? 'bg-[var(--app-surface)] text-slate-900 dark:text-slate-50 shadow-2xs'
                          : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
                      }`}
                    >
                      成本效益与 ROI
                    </button>
                    <button
                      type="button"
                      onClick={() => setAnalyticsView('cost_analysis')}
                      className={`px-3 py-1 rounded-md text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                        analyticsView === 'cost_analysis'
                          ? 'bg-[var(--app-surface)] text-slate-900 dark:text-slate-50 shadow-2xs'
                          : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
                      }`}
                    >
                      维保成本与报废阈值
                    </button>
                    <button
                      type="button"
                      onClick={() => setAnalyticsView('forecast')}
                      className={`px-3 py-1 rounded-md text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                        analyticsView === 'forecast'
                          ? 'bg-[var(--app-surface)] text-slate-900 dark:text-slate-50 shadow-2xs'
                          : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
                      }`}
                    >
                      未来 12 月维保预测
                    </button>
                  </div>
                  <span className="text-[11px] font-mono tabular-nums text-slate-400 dark:text-slate-500">
                    原值 ￥{equipment.purchasePrice.toLocaleString()} · 累计维修 ￥{totalRepairCost.toLocaleString()} ({repairPricePercent.toFixed(1)}%)
                  </span>
                </div>
              )}
            </div>
          )}

          {/* ---------------- Tab 5 -> 轨迹与审计 -> 全部生命周期时间轴 ---------------- */}
          {activeTab === 'lifecycle_analytics' && insightSubTab === 'timeline' && timelineMode === 'all' && (
            <EquipmentLifecycleTimeline
              equipment={equipment}
              metrologyCatalogue={metrologyCatalogue}
              onOpenRepair={onOpenRepairForDevice}
              onOpenStatusChange={onOpenStatusChange}
              onPrintLoanVoucher={onPrintLoanVoucher}
              onPrintAcceptanceDossier={() => setShowAcceptanceModal(true)}
            />
          )}

          {/* ---------------- Tab 5 -> 效益与预测 -> 单机成本效益与ROI ---------------- */}
          {activeTab === 'lifecycle_analytics' && insightSubTab === 'analytics' && analyticsView === 'roi' && (
            <div className="space-y-5">
              {/* 顶部经济效益总览卡片 */}
              <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-2xs space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-3">
                  <div className="flex items-center gap-2">
                    <div className="w-8 h-8 rounded-lg bg-emerald-50 text-emerald-600 flex items-center justify-center font-bold">
                      <Coins className="w-4.5 h-4.5" />
                    </div>
                    <div>
                      <div className="flex items-center gap-2">
                        <h4 className="font-bold text-sm text-slate-800">单机全生命周期成本效益与投资回报分析</h4>
                        <span className={`px-2 py-0.5 rounded-full text-xs font-bold border ${roiProfile.badgeClass}`}>
                          {roiProfile.quadrantLabel}
                        </span>
                      </div>
                      <p className="text-xs text-slate-500 mt-0.5">
                        基于资产原值、年折旧计提、历史维保配件支出、临床人次收费及专用耗材测算
                      </p>
                    </div>
                  </div>

                  {onNavigateToRoi && (
                    <button
                      onClick={() => {
                        onClose();
                        onNavigateToRoi(equipment.id);
                      }}
                      className="px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-xs font-bold transition flex items-center gap-1.5 shadow-2xs cursor-pointer"
                    >
                      <Coins className="w-3.5 h-3.5 text-amber-300" />
                      <span>进入全院ROI决策看板与推演沙盘</span>
                      <ChevronRight className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>

                {/* 核心指标 4 宫格 */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  <div className="bg-slate-50 p-3 rounded-lg border border-slate-100">
                    <span className="text-[11px] text-slate-500 font-medium">设备核算原值</span>
                    <p className="text-base font-bold text-slate-900 mt-0.5 font-mono notranslate" translate="no">
                      ￥{roiProfile.purchasePrice.toLocaleString()}
                    </p>
                    <p className="text-[10px] text-slate-400 mt-0.5">已服役 {roiProfile.serviceYears} 年 / {roiProfile.depreciationYears} 年折旧期</p>
                  </div>

                  <div className="bg-slate-50 p-3 rounded-lg border border-slate-100">
                    <span className="text-[11px] text-slate-500 font-medium">年度业务创收</span>
                    <p className="text-base font-bold text-emerald-600 mt-0.5 font-mono notranslate" translate="no">
                      ￥{roiProfile.annualGrossRevenue.toLocaleString()}
                    </p>
                    <p className="text-[10px] text-slate-400 mt-0.5">月均 {roiProfile.monthlyExaminations} 人次 · ￥{roiProfile.unitPrice}/次</p>
                  </div>

                  <div className="bg-slate-50 p-3 rounded-lg border border-slate-100">
                    <span className="text-[11px] text-slate-500 font-medium">年度净现金收益</span>
                    <p className={`text-base font-bold mt-0.5 font-mono notranslate ${roiProfile.annualNetProfit >= 0 ? 'text-amber-600' : 'text-rose-600'}`} translate="no">
                      {roiProfile.annualNetProfit >= 0 ? '+' : ''}￥{roiProfile.annualNetProfit.toLocaleString()}
                    </p>
                    <p className="text-[10px] text-slate-400 mt-0.5">年化 ROI: <span className="font-bold text-slate-700">{roiProfile.annualRoi}%</span></p>
                  </div>

                  <div className="bg-slate-50 p-3 rounded-lg border border-slate-100">
                    <span className="text-[11px] text-slate-500 font-medium">保本月均工作量</span>
                    <p className="text-base font-bold text-indigo-600 mt-0.5 font-mono">
                      {roiProfile.breakEvenMonthlyVolume} <span className="text-xs text-indigo-400 font-normal">人次/月</span>
                    </p>
                    <p className="text-[10px] text-slate-400 mt-0.5">负荷利用率: <span className="font-bold text-slate-700">{roiProfile.capacityUtilization}%</span></p>
                  </div>
                </div>
              </div>

              {/* 成本要素拆解与投资回收进度 */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {/* 成本结构 */}
                <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-2xs space-y-3">
                  <h5 className="font-bold text-xs text-slate-800 flex items-center justify-between border-b border-slate-100 pb-2">
                    <span>年度运营全成本结构拆解</span>
                    <span className="font-mono text-slate-500 notranslate" translate="no">年总成本: ￥{roiProfile.annualTotalCost.toLocaleString()}</span>
                  </h5>

                  <div className="space-y-2.5 text-xs">
                    <div>
                      <div className="flex justify-between text-[11px] text-slate-600 mb-1">
                        <span>1. 设备折旧计提 (直线法)</span>
                        <span className="font-mono font-bold notranslate" translate="no">￥{roiProfile.annualDepreciation.toLocaleString()}</span>
                      </div>
                      <div className="w-full h-1.5 bg-slate-100 rounded-full overflow-hidden">
                        <div className="h-full bg-blue-500 rounded-full" style={{ width: `${Math.round((roiProfile.annualDepreciation / roiProfile.annualTotalCost) * 100)}%` }} />
                      </div>
                    </div>

                    <div>
                      <div className="flex justify-between text-[11px] text-slate-600 mb-1">
                        <span>2. 维保保养与配件更换</span>
                        <span className="font-mono font-bold text-amber-700 notranslate" translate="no">￥{roiProfile.annualMaintenanceCost.toLocaleString()}</span>
                      </div>
                      <div className="w-full h-1.5 bg-slate-100 rounded-full overflow-hidden">
                        <div className="h-full bg-amber-500 rounded-full" style={{ width: `${Math.round((roiProfile.annualMaintenanceCost / roiProfile.annualTotalCost) * 100)}%` }} />
                      </div>
                    </div>

                    <div>
                      <div className="flex justify-between text-[11px] text-slate-600 mb-1">
                        <span>3. 专用耗材与试剂</span>
                        <span className="font-mono font-bold notranslate" translate="no">￥{roiProfile.annualConsumableCost.toLocaleString()}</span>
                      </div>
                      <div className="w-full h-1.5 bg-slate-100 rounded-full overflow-hidden">
                        <div className="h-full bg-purple-500 rounded-full" style={{ width: `${Math.round((roiProfile.annualConsumableCost / roiProfile.annualTotalCost) * 100)}%` }} />
                      </div>
                    </div>

                    <div>
                      <div className="flex justify-between text-[11px] text-slate-600 mb-1">
                        <span>4. 能耗动力、场地与人工工时</span>
                        <span className="font-mono font-bold notranslate" translate="no">￥{(roiProfile.annualUtilitiesAndSpace + roiProfile.annualLaborCost).toLocaleString()}</span>
                      </div>
                      <div className="w-full h-1.5 bg-slate-100 rounded-full overflow-hidden">
                        <div className="h-full bg-emerald-500 rounded-full" style={{ width: `${Math.round(((roiProfile.annualUtilitiesAndSpace + roiProfile.annualLaborCost) / roiProfile.annualTotalCost) * 100)}%` }} />
                      </div>
                    </div>
                  </div>
                </div>

                {/* 投资回收与管理建议 */}
                <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-2xs flex flex-col justify-between space-y-3">
                  <div>
                    <h5 className="font-bold text-xs text-slate-800 border-b border-slate-100 pb-2">
                      投资回收周期与经济评价
                    </h5>

                    <div className="p-3 bg-slate-50 rounded-lg border border-slate-200 mt-2.5 space-y-2">
                      <div className="flex items-center justify-between text-xs">
                        <span className="text-slate-600">累计回本进度：</span>
                        <span className="font-bold text-emerald-700">{roiProfile.paybackProgressPercent}%</span>
                      </div>
                      <div className="w-full h-2 bg-slate-200 rounded-full overflow-hidden">
                        <div 
                          className="h-full bg-emerald-500 rounded-full" 
                          style={{ width: `${roiProfile.paybackProgressPercent}%` }}
                        />
                      </div>
                      <div className="flex justify-between text-[11px] text-slate-500">
                        <span>已服役 {roiProfile.serviceYears} 年</span>
                        <span>投资回收期 {roiProfile.paybackYears} 年</span>
                      </div>
                    </div>
                  </div>

                  <div className="p-3 rounded-lg bg-emerald-50/80 border border-emerald-200 text-xs">
                    <p className="font-bold text-emerald-900 mb-0.5 flex items-center gap-1">
                      <Sparkles className="w-3.5 h-3.5 text-emerald-600" />
                      <span>医学装备经济运行建议：</span>
                    </p>
                    <p className="text-[11px] leading-relaxed text-emerald-800">
                      {roiProfile.managementAdvice}
                    </p>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* ---------------- Tab 2: 维保维修 (Repairs, Work Orders & Laminar Filters) ---------------- */}
          {activeTab === 'maintenance' && (
            <div className="space-y-4">
              {/* 顶部指标统计栏 */}
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                {/* 指标 1: 累计履历次数 */}
                <div className="bg-white p-3 rounded-xl border border-slate-200 shadow-2xs">
                  <span className="text-2xs font-semibold text-slate-500 flex items-center gap-1 mb-1">
                    <Wrench className="w-3.5 h-3.5 text-blue-600" />
                    <span>累计维保与工单数</span>
                  </span>
                  <div className="flex items-baseline gap-1.5">
                    <span className="text-xl font-bold font-mono text-slate-900">
                      {(equipment.repairRecords || []).length + deviceWorkOrders.length}
                    </span>
                    <span className="text-xs text-slate-500">次</span>
                  </div>
                  <p className="text-2xs text-slate-400 mt-0.5 truncate">
                    {deviceWorkOrders.length} 张工程派工单 · {(equipment.repairRecords || []).length} 条常规维保
                  </p>
                </div>

                {/* 指标 2: 当前工单状态 */}
                <div className={`p-3 rounded-xl border shadow-2xs ${
                  activeWorkOrder 
                    ? 'bg-amber-50/70 border-amber-300 text-amber-950' 
                    : 'bg-white border-slate-200 text-slate-900'
                }`}>
                  <span className="text-2xs font-semibold flex items-center gap-1 mb-1 text-slate-500">
                    <Clock className="w-3.5 h-3.5 text-indigo-600" />
                    <span>当前工单流转状态</span>
                  </span>
                  {activeWorkOrder ? (
                    <div>
                      <div className="flex items-center gap-1.5">
                        <span className="w-2 h-2 rounded-full bg-amber-500" />
                        <span className="text-xs font-bold text-amber-900">
                          在修中 ({activeWorkOrder.id})
                        </span>
                      </div>
                      <div className="flex items-center justify-between mt-1">
                        <span className="text-2xs font-bold px-1.5 py-0.5 rounded bg-amber-200/80 text-amber-900">
                          {activeWorkOrder.status === 'pending_dispatch' ? '待指派' :
                           activeWorkOrder.status === 'dispatched' ? '已派单' :
                           activeWorkOrder.status === 'arrived_inspecting' ? '现场排查中' :
                           activeWorkOrder.status === 'waiting_parts' ? '待配件' :
                           activeWorkOrder.status === 'repaired_pending_acceptance' ? '待临床验收' : '作业中'}
                        </span>
                        <button
                          onClick={() => setSelectedTrackingOrder(activeWorkOrder)}
                          className="text-2xs text-indigo-600 hover:text-indigo-800 font-bold underline cursor-pointer"
                        >
                          流转追踪 &gt;
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div>
                      <div className="flex items-center gap-1.5">
                        <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                        <span className="text-xs font-bold text-emerald-800">全部工单已闭环</span>
                      </div>
                      <p className="text-2xs text-slate-400 mt-0.5 truncate">
                        设备当前运行状态良好，无未结工单
                      </p>
                    </div>
                  )}
                </div>

                {/* 指标 3: 工程师综合服务评分 */}
                <div className="bg-white p-3 rounded-xl border border-slate-200 shadow-2xs">
                  <span className="text-2xs font-semibold text-slate-500 flex items-center gap-1 mb-1">
                    <Star className="w-3.5 h-3.5 text-amber-500 fill-amber-400" />
                    <span>工程师服务评分</span>
                  </span>
                  <div className="flex items-center gap-2">
                    <div className="flex items-baseline gap-1">
                      <span className="text-xl font-bold font-mono text-amber-900">
                        {avgRating || '5.0'}
                      </span>
                      <span className="text-2xs text-amber-700">/ 5.0</span>
                    </div>
                    <div className="flex items-center text-amber-400">
                      {[1, 2, 3, 4, 5].map(st => (
                        <Star key={st} className="w-3 h-3 fill-amber-400" />
                      ))}
                    </div>
                  </div>
                  <div className="flex items-center gap-2 text-2xs text-slate-500 mt-0.5 font-mono">
                    <span>时效 {avgTimeliness || '5.0'}★</span>
                    <span>质量 {avgQuality || '5.0'}★</span>
                    <span>态度 {avgAttitude || '5.0'}★</span>
                  </div>
                </div>

                {/* 指标 4: 累计维保支出 */}
                <div className="bg-white p-3 rounded-xl border border-slate-200 shadow-2xs">
                  <span className="text-2xs font-semibold text-slate-500 flex items-center gap-1 mb-1">
                    <DollarSign className="w-3.5 h-3.5 text-emerald-600" />
                    <span>累计维保支出费用</span>
                  </span>
                  <div className="flex items-baseline gap-1 font-mono text-slate-900">
                    <span className="text-sm font-semibold">￥</span>
                    <span className="text-xl font-bold">
                      {(
                        deviceWorkOrders.reduce((sum, w) => sum + (w.totalRepairCost || 0), 0) +
                        (equipment.repairRecords || []).reduce((sum, r) => sum + (r.cost || 0), 0)
                      ).toLocaleString()}
                    </span>
                  </div>
                  <p className="text-2xs text-slate-400 mt-0.5 truncate">
                    包含原厂配件、自维备件与外包工时
                  </p>
                </div>
              </div>

              {/* 过滤选项卡栏与新建操作（真实叠放选项卡样式） */}
              <FolderTabStrip
                tabs={[
                  {
                    id: 'all' as const,
                    label: '全部履历',
                    meta: (equipment.repairRecords || []).length + deviceWorkOrders.length
                  },
                  {
                    id: 'vendor_collab' as const,
                    label: '外协维保协同与验收复核',
                    meta: equipment.status === '故障待修' || activeWorkOrder ? '待处理' : null,
                    alert: Boolean(equipment.status === '故障待修' || activeWorkOrder)
                  },
                  {
                    id: 'work_orders' as const,
                    label: '工程派工单',
                    meta: deviceWorkOrders.length,
                    alert: Boolean(activeWorkOrder)
                  },
                  {
                    id: 'routine' as const,
                    label: '常规维保/巡检',
                    meta: (equipment.repairRecords || []).length
                  },
                  ...(equipment.codeId
                    ? [
                        {
                          id: 'caoliao' as const,
                          label: '草料扫码直报',
                          meta:
                            caoliaoLiveRepairs.length ||
                            (equipment.repairRecords || []).filter(
                              (r) => r.source === 'caoliao' || r.repairType?.includes('草料')
                            ).length
                        }
                      ]
                    : []),
                  ...(isLaminarUnit
                    ? [
                        {
                          id: 'laminar_filters' as const,
                          label: '滤网周期',
                          meta: laminarUrgentCount > 0 ? `${laminarUrgentCount}预警` : null,
                          alert: laminarUrgentCount > 0
                        }
                      ]
                    : [])
                ]}
                activeId={repairSubTab}
                onSelect={(id) => setRepairSubTab(id)}
                ariaLabel="维保维修子选项卡"
                variant="secondary"
                rightSlot={
                  allowRepair ? (
                    <button
                      type="button"
                      onClick={() => onOpenRepairForDevice(equipment)}
                      className="px-3 py-1.5 bg-blue-600 hover:bg-blue-700 text-white rounded-lg text-xs font-medium transition flex items-center gap-1 cursor-pointer"
                    >
                      <Wrench className="w-3.5 h-3.5" />
                      <span>登记新维修工单</span>
                    </button>
                  ) : undefined
                }
              />

              {/* 外协协同进度、阶段性反馈与临床复核验收专区 */}
              {(repairSubTab === 'vendor_collab' || repairSubTab === 'all') && (
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
                      <Building2 className="w-3.5 h-3.5 text-indigo-600" />
                      <span>外协单位维保协同进度、阶段性技术反馈与科室复核验收</span>
                    </span>
                    <span className="text-2xs text-slate-400">
                      原厂技术方案 · 备件专车直配 · 现场试机临床复核闭环
                    </span>
                  </div>
                  <VendorCollaborationRepairTracker
                    equipment={equipment}
                    workOrders={deviceWorkOrders}
                    onUpdateEquipment={allowEdit ? onSaveEquipment : undefined}
                    currentUser={currentUser}
                  />
                </div>
              )}

              {/* 空数据提示 */}
              {((equipment.repairRecords || []).length === 0 && deviceWorkOrders.length === 0 && repairSubTab !== 'vendor_collab' && repairSubTab !== 'all' && repairSubTab !== 'laminar_filters') ? (
                <div className="p-12 text-center bg-white rounded-xl border border-slate-200 text-slate-400 text-xs">
                  <ShieldCheck className="w-10 h-10 text-emerald-400 mx-auto mb-2 opacity-80" />
                  <p className="font-semibold text-slate-700 text-sm">该设备暂无历史维修或派工记录</p>
                  <p className="text-slate-400 text-xs mt-1">设备运行状况良好，定期预防性维护执行正常。</p>
                  {allowRepair && (
                    <button
                      onClick={() => onOpenRepairForDevice(equipment)}
                      className="mt-3 px-3.5 py-1.5 bg-slate-100 hover:bg-blue-50 text-blue-600 rounded-lg text-xs font-bold border border-blue-200 transition cursor-pointer inline-flex items-center gap-1"
                    >
                      <Wrench className="w-3.5 h-3.5" />
                      <span>若设备发生异常，点击发起故障报修</span>
                    </button>
                  )}
                </div>
              ) : repairSubTab === 'laminar_filters' ? null : (
                <div className="space-y-4">
                  {/* ====== 1. 调度派工单列表 (含步骤条流转状态、责任工程师、临床评价与打分) ====== */}
                  {(repairSubTab === 'all' || repairSubTab === 'work_orders') && deviceWorkOrders.length > 0 && (
                    <div className="space-y-3">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-bold text-slate-700 flex items-center gap-1.5">
                          <Activity className="w-3.5 h-3.5 text-indigo-600" />
                          <span>维修派工单及实时状态流转 ({deviceWorkOrders.length})</span>
                        </span>
                        <span className="text-2xs text-slate-400">
                          点击步骤条节点可直接唤起全流程追踪时间轴
                        </span>
                      </div>

                      {deviceWorkOrders.map((order) => {
                        const isClosed = order.status === 'closed';
                        const isPendingAccept = order.status === 'repaired_pending_acceptance';

                        return (
                          <div
                            key={order.id}
                            className={`bg-white p-4 rounded-xl border transition-all shadow-2xs space-y-3.5 ${
                              !isClosed
                                ? 'border-indigo-300 ring-1 ring-indigo-200/50'
                                : 'border-slate-200 hover:border-slate-300'
                            }`}
                          >
                            {/* 工单卡片头部 */}
                            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-2.5">
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="font-mono text-xs font-bold text-slate-900">
                                  {order.id}
                                </span>
                                <span className={`px-2 py-0.5 rounded text-2xs font-bold border ${
                                  order.priority === 'P1_CRITICAL'
                                    ? 'bg-rose-100 text-rose-800 border-rose-300'
                                    : order.priority === 'P2_URGENT'
                                    ? 'bg-amber-100 text-amber-800 border-amber-300'
                                    : 'bg-blue-100 text-blue-800 border-blue-300'
                                }`}>
                                  {order.priority === 'P1_CRITICAL' ? 'P1 特急 / 急救支持' :
                                   order.priority === 'P2_URGENT' ? 'P2 紧急 / 关键医技' : 'P3 普通工单'}
                                </span>
                                <span className="px-2 py-0.5 rounded text-2xs font-semibold bg-slate-100 text-slate-700 border border-slate-200">
                                  {order.workOrderType === 'emergency_breakdown' ? '紧急故障维修' :
                                   order.workOrderType === 'routine_pm' ? '定期预防性保养' : '日常巡检维护'}
                                </span>
                                <span className="text-xs text-slate-400 font-mono">
                                  报修于 {order.reportTime}
                                </span>
                              </div>

                              <div className="flex items-center gap-2">
                                {order.totalDowntimeHours ? (
                                  <span className="text-2xs font-mono px-2 py-0.5 rounded bg-slate-100 text-slate-600">
                                    累计停机: <strong className="text-slate-800">{order.totalDowntimeHours}h</strong>
                                  </span>
                                ) : null}
                                <span className={`px-2.5 py-0.5 rounded-full text-xs font-bold ${
                                  isClosed
                                    ? 'bg-emerald-100 text-emerald-800'
                                    : isPendingAccept
                                    ? 'bg-sky-100 text-sky-800'
                                    : 'bg-amber-100 text-amber-800'
                                }`}>
                                  {isClosed ? '已验收闭环' :
                                   isPendingAccept ? '待临床验收' :
                                   order.status === 'pending_dispatch' ? '待指派调度' : '工程师作业中'}
                                </span>
                              </div>
                            </div>

                            {/* 4步流转步骤条 WorkOrderStepBar */}
                            <div className="bg-slate-50/90 p-2.5 rounded-xl border border-slate-150">
                              <WorkOrderStepBar
                                status={order.status}
                                size="sm"
                                showSubStatus={true}
                                onStepClick={() => setSelectedTrackingOrder(order)}
                              />
                            </div>

                            {/* 故障现象与分析 */}
                            <div className="space-y-1.5 text-xs">
                              <div className="flex items-start gap-2">
                                <span className="text-slate-500 font-semibold shrink-0">故障现象:</span>
                                <span className="text-slate-800 font-medium">{order.faultDescription}</span>
                              </div>
                              {order.faultAnalysis && (
                                <div className="flex items-start gap-2">
                                  <span className="text-slate-500 font-semibold shrink-0">检测定位:</span>
                                  <span className="text-slate-700">{order.faultAnalysis}</span>
                                </div>
                              )}
                              {order.repairAction && (
                                <div className="flex items-start gap-2">
                                  <span className="text-slate-500 font-semibold shrink-0">修复措施:</span>
                                  <span className="text-slate-700">{order.repairAction}</span>
                                </div>
                              )}
                            </div>

                            {/* 工程师、费用与零备件明细网格 */}
                            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs text-slate-600 bg-slate-50 p-2.5 rounded-lg border border-slate-100">
                              <div>
                                <span className="text-slate-400 block text-2xs">责任工程师</span>
                                <strong className="text-slate-800 font-medium">
                                  {order.assignedEngineerName || '调度待指派'}
                                </strong>
                                {order.assignedEngineerPhone && (
                                  <span className="block text-2xs text-slate-400 font-mono">{order.assignedEngineerPhone}</span>
                                )}
                              </div>
                              <div>
                                <span className="text-slate-400 block text-2xs">技术班组 / 响应耗时</span>
                                <strong className="text-slate-800 font-medium">{order.biomedicalGroup || '医学工程科'}</strong>
                                <span className="block text-2xs text-indigo-600 font-mono">
                                  {order.responseTimeMinutes ? `响应 ${order.responseTimeMinutes} 分钟` : '快速响应'}
                                </span>
                              </div>
                              <div>
                                <span className="text-slate-400 block text-2xs">维修总支出</span>
                                <strong className="text-slate-900 font-mono text-sm notranslate" translate="no">
                                  ￥{(order.totalRepairCost || 0).toLocaleString()}
                                </strong>
                                <span className="block text-2xs text-slate-400 font-mono">工时 {order.laborHours || 0}h</span>
                              </div>
                              <div>
                                <span className="text-slate-400 block text-2xs">更换备件</span>
                                <strong className="text-slate-800 font-medium truncate block" title={
                                  order.partsReplaced && order.partsReplaced.length > 0
                                    ? order.partsReplaced.map(p => `${p.partName} x${p.quantity}`).join('、')
                                    : '无配件更换'
                                }>
                                  {order.partsReplaced && order.partsReplaced.length > 0
                                    ? order.partsReplaced.map(p => `${p.partName}${p.quantity > 1 ? ` x${p.quantity}` : ''}`).join('、')
                                    : '无更换备件'}
                                </strong>
                                <span className="block text-2xs text-slate-400 font-mono">
                                  质检自检: {order.electricalSafetyPassed ? '电安PASS' : '合格'}
                                </span>
                              </div>
                            </div>

                            {/* ⭐⭐⭐ 核心重点：工程师评分与临床科室服务评价专区 ⭐⭐⭐ */}
                            {order.ratingScore ? (
                              <div className="bg-gradient-to-r from-amber-50/90 via-orange-50/40 to-amber-50/80 p-3 rounded-xl border border-amber-200/90 space-y-2">
                                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-amber-200/60 pb-1.5">
                                  <div className="flex items-center gap-2">
                                    <div className="flex items-center text-amber-500">
                                      {[1, 2, 3, 4, 5].map((star) => (
                                        <Star
                                          key={star}
                                          className={`w-4 h-4 ${
                                            star <= (order.ratingScore || 5)
                                              ? 'fill-amber-400 text-amber-400'
                                              : 'text-amber-200'
                                          }`}
                                        />
                                      ))}
                                    </div>
                                    <span className="text-xs font-bold text-amber-900 font-mono">
                                      {order.ratingScore}.0分
                                    </span>
                                    <span className="px-2 py-0.5 rounded-full text-2xs font-bold bg-amber-200/70 text-amber-900 border border-amber-300">
                                      临床验收极佳满意
                                    </span>
                                  </div>

                                  <div className="flex items-center gap-3 text-2xs text-amber-900 font-medium">
                                    <span>响应时效: <strong className="font-mono text-amber-950">{order.ratingTimeliness || 5}★</strong></span>
                                    <span>修复质量: <strong className="font-mono text-amber-950">{order.ratingQuality || 5}★</strong></span>
                                    <span>服务态度: <strong className="font-mono text-amber-950">{order.ratingAttitude || 5}★</strong></span>
                                  </div>
                                </div>

                                {order.clinicalFeedback && (
                                  <div className="flex items-start gap-2 text-xs text-amber-950">
                                    <MessageSquare className="w-3.5 h-3.5 text-amber-600 shrink-0 mt-0.5" />
                                    <p className="italic text-amber-900 leading-relaxed">
                                      “{order.clinicalFeedback}”
                                    </p>
                                  </div>
                                )}

                                <div className="flex flex-wrap items-center justify-between text-2xs text-amber-800/90 pt-0.5 font-medium">
                                  <div className="flex items-center gap-1.5">
                                    <UserCheck className="w-3.5 h-3.5 text-amber-700" />
                                    <span>
                                      临床验收签字人: <strong className="text-amber-950">{order.acceptanceStaffName || '临床负责人'}</strong> ({order.acceptanceStaffRole || '科室经办'})
                                    </span>
                                    {order.acceptanceSignature && (
                                      <span className="text-emerald-700 font-mono">· 电子验签存证已上链</span>
                                    )}
                                  </div>
                                  {order.acceptanceTime && (
                                    <span className="font-mono text-amber-700">验收时间: {order.acceptanceTime}</span>
                                  )}
                                </div>
                              </div>
                            ) : isPendingAccept ? (
                              <div className="bg-sky-50 p-2.5 rounded-xl border border-sky-200 text-xs text-sky-900 flex items-center justify-between">
                                <div className="flex items-center gap-2">
                                  <Clock className="w-4 h-4 text-sky-600 animate-spin" />
                                  <span className="font-medium">
                                    工程师现场已修复并完成质检定标，等待使用科室护士长/医生试机核验与服务打分
                                  </span>
                                </div>
                                <span className="px-2 py-0.5 rounded bg-sky-200/80 text-sky-900 text-2xs font-bold font-mono">
                                  待科室评分
                                </span>
                              </div>
                            ) : (
                              <div className="bg-slate-50 p-2.5 rounded-lg border border-slate-200 text-xs text-slate-500 flex items-center justify-between">
                                <span className="flex items-center gap-1.5">
                                  <Wrench className="w-3.5 h-3.5 text-slate-400" />
                                  <span>工单处于推进作业中，待工程师现场修复完成试机后，由临床科室进行验收评分</span>
                                </span>
                                <span className="text-2xs text-slate-400 font-mono">SLA时效闭环中</span>
                              </div>
                            )}

                            {/* 卡片底部操作按钮：直接打开追踪和打印，不用离开详情弹窗 */}
                            <div className="flex items-center justify-between pt-1 border-t border-slate-100 flex-wrap gap-2">
                              <div className="flex items-center gap-2">
                                <button
                                  type="button"
                                  onClick={() => setRepairSubTab('vendor_collab')}
                                  className="px-2.5 py-1.5 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 rounded-lg text-xs font-semibold border border-indigo-200 transition cursor-pointer flex items-center gap-1 shadow-2xs"
                                  title="查看该工单对应的外协单位协同进度、阶段性技术反馈与验收复核"
                                >
                                  <Building2 className="w-3.5 h-3.5 text-indigo-600" />
                                  <span>外协协同进度 · 验收复核</span>
                                </button>
                                <button
                                  onClick={() => setSelectedPrintOrder(order)}
                                  className="px-2.5 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-lg text-xs font-medium transition cursor-pointer flex items-center gap-1"
                                  title="打印标准医学工程A4维修工程单"
                                >
                                  <Printer className="w-3.5 h-3.5 text-slate-500" />
                                  <span>打印工程单</span>
                                </button>
                              </div>

                              <button
                                onClick={() => setSelectedTrackingOrder(order)}
                                className="px-3 py-1.5 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200 rounded-lg text-xs font-bold transition cursor-pointer flex items-center gap-1.5 shadow-2xs"
                                title="打开工单全景流转追踪与各节点详情"
                              >
                                <Eye className="w-3.5 h-3.5 text-indigo-600" />
                                <span>实时流转追踪看板</span>
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}

                  {/* ====== 2. 常规维保/巡检历史记录与草料扫码报修列表 ====== */}
                  {(repairSubTab === 'all' || repairSubTab === 'routine' || repairSubTab === 'caoliao') && (
                    <div className="space-y-3">
                      <div className="flex items-center justify-between flex-wrap gap-2">
                        <span className="text-xs font-bold text-slate-700 flex items-center gap-1.5">
                          <ShieldCheck className="w-3.5 h-3.5 text-blue-600" />
                          <span>常规维保、预防性保养及草料扫码直报档案 ({(equipment.repairRecords || []).length + caoliaoLiveRepairs.filter(cl => !(equipment.repairRecords || []).some(r => r.id === `REP-CL-${cl.recordNo || cl.recordId}`)).length})</span>
                        </span>
                        <span className="text-2xs text-slate-400">
                          包含院内自维、原厂巡检及阿里云 RDS 草料二维码现场实时报修
                        </span>
                      </div>

                      {/* 渲染本地设备记录 */}
                      {equipment.repairRecords
                        ?.filter(record => {
                          if (repairSubTab === 'caoliao') return record.repairType?.includes('草料') || record.source === 'caoliao' || record.id?.startsWith('REP-CL');
                          if (repairSubTab === 'routine') return !record.repairType?.includes('草料') && record.source !== 'caoliao';
                          return true;
                        })
                        .map((record) => {
                          const isCaoliao = record.repairType?.includes('草料') || record.source === 'caoliao' || record.id?.startsWith('REP-CL');
                          return (
                            <div key={record.id} className={`p-4 rounded-xl border shadow-2xs space-y-2.5 ${
                              isCaoliao ? 'bg-emerald-50/30 border-emerald-300' : 'bg-white border-slate-200'
                            }`}>
                              <div className="flex items-center justify-between border-b border-slate-100 pb-2 flex-wrap gap-2">
                                <div className="flex items-center gap-2 flex-wrap">
                                  {isCaoliao ? (
                                    <span className="px-2 py-0.5 rounded text-xs font-bold bg-emerald-100 text-emerald-800 border border-emerald-300 flex items-center gap-1">
                                      <QrCode className="w-3.5 h-3.5 text-emerald-600" />
                                      <span>草料二维码现场报修</span>
                                    </span>
                                  ) : (
                                    <span className={`px-2 py-0.5 rounded text-xs font-bold ${
                                      record.repairType === '紧急故障维修' ? 'bg-rose-100 text-rose-700' : 'bg-blue-100 text-blue-700'
                                    }`}>
                                      {record.repairType}
                                    </span>
                                  )}
                                  <span className="font-mono text-xs text-slate-500 font-bold bg-slate-100 px-1.5 py-0.5 rounded border border-slate-200">{record.id}</span>
                                  {record.recordNo && (
                                    <span className="font-mono tabular-nums text-xs text-emerald-700 font-semibold">
                                      草料 {record.recordNo}
                                      {Array.isArray(record.followupRecordNos) && record.followupRecordNos.length > 0
                                        ? ` → 维保 ${record.followupRecordNos.join('/')}`
                                        : ''}
                                      {record.downtimeHours ? ` · ${record.downtimeHours}h` : ''}
                                    </span>
                                  )}
                                  <span className="text-xs text-slate-500 font-medium">{record.faultDate}</span>
                                </div>
                                <div className="flex items-center gap-2">
                                  <span className="text-2xs font-mono text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded border border-emerald-200 flex items-center gap-1">
                                    <Check className="w-3 h-3 text-emerald-600 stroke-[3]" />
                                    <span>质检验收合格 (5.0★)</span>
                                  </span>
                                  <span className={`px-2.5 py-0.5 rounded-full text-xs font-bold ${
                                    record.status === '已完成' ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-800'
                                  }`}>
                                    {record.status}
                                  </span>
                                </div>
                              </div>

                              <p className="text-xs text-slate-800 font-medium">
                                故障现象/事由: <span className="text-slate-700">{record.faultDescription}</span>
                              </p>

                              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs text-slate-600 bg-slate-50/90 p-2.5 rounded-lg border border-slate-100">
                                <div>{isCaoliao ? '报修人员' : '维保工程师'}: <strong className="text-slate-800">{record.reporterName || record.technician}</strong></div>
                                {isCaoliao && record.reporterPhone ? (
                                  <div>联系手机: <strong className="text-slate-800 font-mono">{record.reporterPhone}</strong></div>
                                ) : (
                                  <div>维修支出: <strong className="text-slate-900 font-mono notranslate" translate="no">￥{(record.cost || 0).toLocaleString()}</strong></div>
                                )}
                                <div>更换配件: <strong className="text-slate-800">{record.partsReplaced || '无'}</strong></div>
                                <div>完成日期: <strong className="text-slate-800 font-mono">{record.completionDate || '推进中'}</strong></div>
                              </div>

                              {/* 现场多媒体佐证 */}
                              {(record.videoUrl || record.photoUrl) && (
                                <div className="flex items-center justify-between bg-emerald-100/40 p-2.5 rounded-lg border border-emerald-200 text-xs flex-wrap gap-2">
                                  <span className="text-emerald-900 font-medium flex items-center gap-1">
                                    <Video className="w-3.5 h-3.5 text-emerald-700" />
                                    <span>扫码现场填报录像/照片凭据</span>
                                  </span>
                                  <div className="flex items-center gap-2">
                                    {record.videoUrl && (
                                      <button
                                        type="button"
                                        onClick={() => setDetailVideoModalUrl(record.videoUrl!)}
                                        className="px-2.5 py-1 bg-rose-600 hover:bg-rose-700 text-white rounded text-2xs font-bold flex items-center gap-1 transition cursor-pointer"
                                      >
                                        <Play className="w-3 h-3 fill-current" />
                                        <span>播放现场故障视频</span>
                                      </button>
                                    )}
                                  </div>
                                </div>
                              )}

                              <p className="text-xs text-slate-600 pt-1">
                                <strong>修复方案与结论:</strong> {record.resolution}
                              </p>
                            </div>
                          );
                        })}

                      {/* 若本地未包含该草料记录，实时补充渲染从 RDS 直查到的工单 */}
                      {caoliaoLiveRepairs
                        .filter(cl => !(equipment.repairRecords || []).some(r =>
                          r.id === `REP-CL-${cl.recordNo || cl.recordId}` ||
                          (cl.recordNo && r.recordNo === cl.recordNo) ||
                          (cl.recordNo && Array.isArray(r.followupRecordNos) && r.followupRecordNos.includes(cl.recordNo))
                        ))
                        .map(cl => (
                          <div key={cl.recordId} className="p-4 rounded-xl border border-emerald-300 bg-emerald-50/40 shadow-2xs space-y-2.5">
                            <div className="flex items-center justify-between border-b border-emerald-200 pb-2 flex-wrap gap-2">
                              <div className="flex items-center gap-2 flex-wrap">
                                <span className="px-2 py-0.5 rounded text-xs font-bold bg-emerald-200 text-emerald-900 border border-emerald-400 flex items-center gap-1">
                                  <QrCode className="w-3.5 h-3.5 text-emerald-700" />
                                  <span>草料二维码官方实时直报 (RDS)</span>
                                </span>
                                <span className="font-mono text-xs text-slate-700 font-bold bg-white px-1.5 py-0.5 rounded border border-slate-200">单号: {cl.recordNo || cl.recordId}</span>
                                <span className="text-xs text-slate-500 font-medium">{cl.recordTime}</span>
                              </div>
                              <span className="px-2.5 py-0.5 rounded-full text-xs font-bold bg-amber-100 text-amber-800 border border-amber-300">
                                {cl.processStatus || '待响应'}
                              </span>
                            </div>

                            <p className="text-xs text-slate-800 font-medium">
                              故障表现: <span className="text-slate-900 font-bold">{cl.faultDescription}</span>
                            </p>

                            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs text-slate-600 bg-white p-2.5 rounded-lg border border-emerald-100">
                              <div>现场报修人: <strong className="text-slate-900">{cl.reporterName}</strong></div>
                              <div>联系手机: <strong className="text-slate-900 font-mono">{cl.reporterPhone || '未留'}</strong></div>
                              <div>渠道来源: <strong className="text-slate-800">{cl.createSource}</strong></div>
                              <div>活码ID: <strong className="text-emerald-700 font-mono">{cl.codeId}</strong></div>
                            </div>

                            {cl.videoUrl && (
                              <div className="flex items-center justify-between bg-emerald-100/50 p-2.5 rounded-lg border border-emerald-200 text-xs flex-wrap gap-2">
                                <span className="text-emerald-950 font-medium flex items-center gap-1">
                                  <Video className="w-3.5 h-3.5 text-rose-600" />
                                  <span>手机移动端实拍故障视频已就绪</span>
                                </span>
                                <button
                                  type="button"
                                  onClick={() => setDetailVideoModalUrl(cl.videoUrl)}
                                  className="px-2.5 py-1 bg-rose-600 hover:bg-rose-700 text-white rounded text-2xs font-bold flex items-center gap-1 transition cursor-pointer"
                                >
                                  <Play className="w-3 h-3 fill-current" />
                                  <span>播放现场故障视频 (MP4)</span>
                                </button>
                              </div>
                            )}
                          </div>
                        ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {/* ---------------- Tab 5 -> 效益与预测 -> 成本分析与报废/更新阈值评估 ---------------- */}
          {activeTab === 'lifecycle_analytics' && insightSubTab === 'analytics' && analyticsView === 'cost_analysis' && (
            <EquipmentCostAnalysisTab
              equipment={equipment}
              deviceWorkOrders={deviceWorkOrders}
              allEquipment={allEquipment}
              onNavigateToApprovals={onNavigateToApprovals}
              onNavigateToRoi={(eqId) => {
                setAnalyticsView('roi');
                if (onNavigateToRoi) {
                  onNavigateToRoi(eqId);
                }
              }}
              onCloseModal={onClose}
            />
          )}

          {/* ---------------- Tab 5 -> 效益与预测 -> 未来12个月维保费用预测 ---------------- */}
          {activeTab === 'lifecycle_analytics' && insightSubTab === 'analytics' && analyticsView === 'forecast' && (
            <div className="space-y-4">
              <MaintenanceForecastTrendChart
                equipment={equipment}
                deviceWorkOrders={deviceWorkOrders}
                onNavigateToApprovals={onNavigateToApprovals}
                onNavigateToRoi={(eqId) => {
                  setAnalyticsView('roi');
                  if (onNavigateToRoi) {
                    onNavigateToRoi(eqId);
                  }
                }}
              />
            </div>
          )}

          {/* ---------------- Tab 5 -> 轨迹与审计 -> 仅状态变更审计 ---------------- */}
          {activeTab === 'lifecycle_analytics' && insightSubTab === 'timeline' && timelineMode === 'status_logs' && (
            <div className="space-y-3">
              {(!equipment.statusLogs || equipment.statusLogs.length === 0) ? (
                <div className="p-10 text-center rounded-xl border border-dashed border-[var(--app-border)] bg-[var(--app-surface-subtle)]/40 text-slate-400 dark:text-slate-500 text-xs">
                  暂无运行状态变更审计履历。
                </div>
              ) : (
                <div className="rounded-xl border border-[var(--app-border)] bg-[var(--app-surface)] divide-y divide-[var(--app-border)] overflow-hidden">
                  {equipment.statusLogs.map((log) => (
                    <div key={log.id} className="p-3.5 space-y-1.5">
                      <div className="flex items-center justify-between gap-2 text-xs font-mono tabular-nums text-slate-400 dark:text-slate-500">
                        <span>{log.timestamp}</span>
                        <span className="font-sans text-slate-500 dark:text-slate-400">操作人：{log.operator}</span>
                      </div>
                      <div className="flex items-center gap-2 text-xs">
                        <span className="text-slate-500 dark:text-slate-400">{log.oldStatus}</span>
                        <span className="text-slate-300 dark:text-slate-600">→</span>
                        <span className="font-semibold text-blue-700 dark:text-blue-400">{log.newStatus}</span>
                      </div>
                      <p className="text-xs text-slate-600 dark:text-slate-300">
                        变更原因/工单：{log.reason}
                      </p>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* ---------------- Tab 5 -> 跨科借调流转档案 ---------------- */}
          {activeTab === 'lifecycle_analytics' && insightSubTab === 'loans' && (
            <div className="space-y-4">
              <div className="flex items-center justify-between flex-wrap gap-2">
                <div>
                  <h4 className="font-bold text-sm text-slate-900 flex items-center gap-1.5">
                    <ArrowRightLeft className="w-4 h-4 text-teal-600" />
                    <span>跨科室借调流转与资产监管档案</span>
                  </h4>
                  <p className="text-xs text-slate-500 mt-0.5">
                    产权科室：<strong className="text-slate-800">{equipment.ownerDepartment || equipment.department}</strong> · 记录所有外借借出、归还验收、配件交接及超期预警
                  </p>
                </div>

                <div className="flex items-center gap-2">
                  {!activeLoan && onBorrowEquipment && (
                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        onBorrowEquipment(equipment);
                      }}
                      className="px-3.5 py-1.5 bg-teal-600 hover:bg-teal-700 text-white rounded-lg text-xs font-bold shadow-2xs transition flex items-center gap-1 cursor-pointer"
                    >
                      <ArrowRightLeft className="w-3.5 h-3.5" />
                      <span>登记外借出借</span>
                    </button>
                  )}
                  {activeLoan && onReturnEquipment && (
                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        onReturnEquipment(equipment);
                      }}
                      className="px-3.5 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-xs font-bold shadow-2xs transition flex items-center gap-1 cursor-pointer"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      <span>办理归还验收</span>
                    </button>
                  )}
                </div>
              </div>

              {/* 当前借出中卡片 */}
              {activeLoan && (
                <div className={`p-4 rounded-xl border ${
                  isOverdue ? 'bg-rose-50/90 border-rose-300 text-rose-950 shadow-sm' : 'bg-amber-50/90 border-amber-300 text-amber-950 shadow-sm'
                }`}>
                  <div className="flex items-center justify-between border-b border-amber-300/60 pb-2.5 mb-3 flex-wrap gap-2">
                    <div className="flex items-center gap-2">
                      <span className="font-mono font-bold text-xs bg-white px-2 py-0.5 rounded border border-amber-300">
                        借调单号: {activeLoan.id}
                      </span>
                      <span className={`px-2 py-0.5 rounded text-xs font-bold ${
                        isOverdue ? 'bg-rose-600 text-white' : 'bg-amber-200 text-amber-900 border border-amber-300'
                      }`}>
                        {isOverdue ? '🚨 超期未还 (逾期告警)' : '🔄 跨科借用在用中'}
                      </span>
                    </div>

                    <div className="text-xs text-slate-600 flex items-center gap-2">
                      <span>出借经办人: <strong>{activeLoan.lenderName || activeLoan.recordedBy || '设备管理员'}</strong></span>
                      {onPrintLoanVoucher && (
                        <button
                          type="button"
                          onClick={() => onPrintLoanVoucher(equipment, activeLoan, 'loan')}
                          className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold text-emerald-800 bg-white hover:bg-emerald-50 border border-emerald-300 rounded-md shadow-2xs transition-colors cursor-pointer"
                          title="查看电子交接流转单 (无纸化数字存证)"
                        >
                          <FileCheck2 className="w-3.5 h-3.5 text-emerald-600" />
                          <span>电子交接单</span>
                        </button>
                      )}
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-3 text-xs">
                    <div>
                      <span className="text-slate-500 block text-[11px]">借入使用科室:</span>
                      <strong className="text-slate-900 text-sm font-bold">{activeLoan.borrowingDepartment}</strong>
                    </div>
                    <div>
                      <span className="text-slate-500 block text-[11px]">借用人 / 经手人:</span>
                      <span className="text-slate-900 font-semibold">{activeLoan.borrowerName}</span>
                      {activeLoan.borrowerPhone && <span className="font-mono text-slate-600 block text-[11px]">{activeLoan.borrowerPhone}</span>}
                    </div>
                    <div>
                      <span className="text-slate-500 block text-[11px]">借出时间:</span>
                      <span className="font-mono text-slate-800">{activeLoan.borrowTime}</span>
                    </div>
                    <div>
                      <span className="text-slate-500 block text-[11px]">应归还时间:</span>
                      <span className={`font-mono font-bold text-sm ${isOverdue ? 'text-rose-700' : 'text-slate-900'}`}>
                        {activeLoan.expectedReturnTime}
                      </span>
                    </div>
                  </div>

                  <div className="mt-3 pt-2.5 border-t border-amber-300/40 text-xs flex flex-col gap-1.5">
                    <div>
                      <span className="text-slate-600 font-semibold">借用事由: </span>
                      <span className="text-slate-800">{activeLoan.borrowReason}</span>
                    </div>
                    {((activeLoan.accessories && activeLoan.accessories.length > 0) || (activeLoan.accessoriesList && activeLoan.accessoriesList.length > 0)) && (
                      <div>
                        <span className="text-slate-600 font-semibold">随借配件清单: </span>
                        <span className="bg-white/90 px-2 py-0.5 rounded border border-amber-200 text-slate-800 font-medium text-[11px]">
                          {(activeLoan.accessories || activeLoan.accessoriesList || []).join('、')}
                        </span>
                      </div>
                    )}
                  </div>
                </div>
              )}

              {/* 历史归档记录列表 */}
              <div className="space-y-2.5">
                <h5 className="font-bold text-xs text-slate-700 flex items-center gap-1">
                  <PackageCheck className="w-3.5 h-3.5 text-slate-500" />
                  <span>历史借还与交接归档记录 ({equipment.loanHistory?.length || 0})</span>
                </h5>

                {(!equipment.loanHistory || equipment.loanHistory.length === 0) ? (
                  <div className="p-8 text-center bg-white rounded-xl border border-slate-200 text-slate-400 text-xs">
                    暂无历史已归还的借调记录。
                  </div>
                ) : (
                  <div className="space-y-2.5">
                    {equipment.loanHistory.map((rec) => (
                      <div key={rec.id} className="bg-white p-3.5 rounded-xl border border-slate-200 shadow-2xs text-xs space-y-2">
                        <div className="flex items-center justify-between flex-wrap gap-1 border-b border-slate-100 pb-1.5">
                          <div className="flex items-center gap-2">
                            <span className="font-mono font-bold text-slate-700 bg-slate-100 px-1.5 py-0.2 rounded text-[11px]">
                              {rec.id}
                            </span>
                            <span className="font-bold text-slate-900">
                              借至【{rec.borrowingDepartment}】
                            </span>
                            <span className="px-2 py-0.5 rounded-md bg-emerald-50 text-emerald-800 border border-emerald-200 text-[10px] font-bold">
                              ✅ 已归还
                            </span>
                          </div>
                          <div className="flex items-center gap-2">
                            <span className="text-[11px] text-slate-400 font-mono">
                              归还: {rec.actualReturnTime}
                            </span>
                            {onPrintLoanVoucher && (
                              <button
                                type="button"
                                onClick={() => onPrintLoanVoucher(equipment, rec, 'return')}
                                className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-semibold text-emerald-800 bg-emerald-50 hover:bg-emerald-100 rounded border border-emerald-300 transition-colors cursor-pointer"
                                title="查看电子闭环交接结案单 (已自动完成云端存证)"
                              >
                                <FileCheck2 className="w-3 h-3 text-emerald-600" />
                                <span>电子闭环单</span>
                              </button>
                            )}
                          </div>
                        </div>

                        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[11px]">
                          <div>
                            <span className="text-slate-400 block">借用人:</span>
                            <span className="font-medium text-slate-800">{rec.borrowerName}</span>
                          </div>
                          <div>
                            <span className="text-slate-400 block">借用周期:</span>
                            <span className="font-mono text-slate-700">{rec.borrowTime.slice(0, 10)} ~ {rec.actualReturnTime?.slice(0, 10)}</span>
                          </div>
                          <div>
                            <span className="text-slate-400 block">验收接收人:</span>
                            <span className="font-medium text-slate-800">{rec.returnReceiverName || '科室管理员'}</span>
                          </div>
                          <div>
                            <span className="text-slate-400 block">归还验收结论:</span>
                            <span className="font-medium text-emerald-700">{rec.returnNotes || rec.returnConditionNotes || '完好无损，附件齐全'}</span>
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* ---------------- Tab 4 -> 可折叠档案 2：新机到货开箱与安装综合验收档案 ---------------- */}
          {activeTab === 'dossier' && (
            <CollapsibleArchiveSection
              id="dossier-acceptance"
              title="新机到货开箱与安装综合验收档案"
              summary={
                acceptanceDossier
                  ? `验收单号 ${acceptanceDossier.acceptanceNo} · 竣工 ${acceptanceDossier.acceptanceDate}`
                  : '暂无入库开箱验收档案'
              }
              hasData={Boolean(acceptanceDossier)}
              isOpen={dossierOpenSections.acceptance}
              onToggle={() => toggleDossierSection('acceptance')}
              actionSlot={
                acceptanceDossier ? (
                  <button
                    type="button"
                    onClick={() => setShowAcceptanceModal(true)}
                    className="text-[11px] font-medium text-blue-600 dark:text-blue-400 hover:underline inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
                  >
                    <Printer className="w-3 h-3" />
                    <span>纸质验收单</span>
                  </button>
                ) : undefined
              }
            >
            {acceptanceDossier ? (
            <div className="space-y-6">
              {/* 1. 顶部操作与实体纸质单据快速呼出横幅 */}
              <div className="bg-gradient-to-r from-slate-900 via-slate-800 to-indigo-950 rounded-2xl p-5 text-white shadow-md border border-slate-700 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div className="space-y-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="px-2.5 py-0.5 rounded-full text-xs font-bold bg-emerald-500/20 text-emerald-300 border border-emerald-500/40">
                      ★ 法定新机入库综合凭据
                    </span>
                    <span className="font-mono text-xs text-slate-400">
                      验收单号: {acceptanceDossier.acceptanceNo}
                    </span>
                    <span className="font-mono text-xs text-slate-400">
                      竣工日期: {acceptanceDossier.acceptanceDate}
                    </span>
                  </div>
                  <h3 className="text-base sm:text-lg font-bold text-white flex items-center gap-2">
                    <span>{equipment.name} 到货开箱验收与投用技术档案</span>
                  </h3>
                  <p className="text-xs text-slate-300 leading-relaxed max-w-2xl">
                    按照国家医疗器械临床使用安全准入与固定资产管理规范，建立涵盖“资质三证核查、开箱实物核验、GB 9706.1 电气安全与技术参数实测、临床人员培训、五方联合签署”全闭环实体纸质档案。
                  </p>
                </div>

                <div className="flex items-center gap-2.5 shrink-0 flex-wrap">
                  <button
                    type="button"
                    onClick={() => {
                      setAcceptanceModalInitialTab('paper');
                      setShowAcceptanceModal(true);
                    }}
                    className="px-3.5 py-2.5 bg-emerald-600 hover:bg-emerald-500 text-white rounded-xl text-xs font-bold transition flex items-center gap-2 shadow-sm cursor-pointer"
                    title="调用 A4 纸张排版打印或导出多联验收入库单"
                  >
                    <Printer className="w-4 h-4" />
                    <span>打印 A4 验收入库单 (一式四联)</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setAcceptanceModalInitialTab('training_paper');
                      setShowAcceptanceModal(true);
                    }}
                    className="px-3.5 py-2.5 bg-purple-700 hover:bg-purple-600 text-white rounded-xl text-xs font-bold transition flex items-center gap-2 shadow-sm cursor-pointer"
                    title="调用 A4 纸张排版打印或导出带现场照片的临床培训考核交接单"
                  >
                    <GraduationCap className="w-4 h-4" />
                    <span>打印 A4 培训交接单 (带现场照片)</span>
                  </button>
                </div>
              </div>

              {/* 2. 四大关键环节综合达标指标 */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div className="bg-white p-3.5 rounded-xl border border-slate-200 shadow-2xs space-y-1">
                  <div className="flex items-center justify-between text-xs text-slate-500">
                    <span>三证资质审查</span>
                    <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                  </div>
                  <div className="text-base font-bold text-slate-900">
                    合法合规
                  </div>
                  <span className="text-[11px] text-slate-500 block truncate" title={acceptanceDossier.registrationCertNo}>
                    {acceptanceDossier.registrationCertNo}
                  </span>
                </div>

                <div className="bg-white p-3.5 rounded-xl border border-slate-200 shadow-2xs space-y-1">
                  <div className="flex items-center justify-between text-xs text-slate-500">
                    <span>开箱清点查验</span>
                    <Package className="w-4 h-4 text-amber-600" />
                  </div>
                  <div className="text-base font-bold text-slate-900">
                    {acceptanceDossier.unboxingItems.length} 项物品实收
                  </div>
                  <span className="text-[11px] text-emerald-700 font-medium block">
                    无缺件 / 防震封条完好
                  </span>
                </div>

                <div className="bg-white p-3.5 rounded-xl border border-slate-200 shadow-2xs space-y-1">
                  <div className="flex items-center justify-between text-xs text-slate-500">
                    <span>电气安全与性能</span>
                    <Zap className="w-4 h-4 text-blue-600" />
                  </div>
                  <div className="text-base font-bold text-slate-900">
                    {acceptanceDossier.technicalTests.length} 项实测合格
                  </div>
                  <span className="text-[11px] text-blue-700 font-medium block">
                    GB 9706.1 / 72h带载试运行
                  </span>
                </div>

                <div className="bg-white p-3.5 rounded-xl border border-slate-200 shadow-2xs space-y-1">
                  <div className="flex items-center justify-between text-xs text-slate-500">
                    <span>多方联签归档</span>
                    <Users className="w-4 h-4 text-purple-600" />
                  </div>
                  <div className="text-base font-bold text-slate-900">
                    五方联合签章
                  </div>
                  <span className="text-[11px] text-purple-700 font-medium block">
                    厂商/医学工程/临床/科长/财务
                  </span>
                </div>
              </div>

              {/* 3. 商务立项与法定技术准入明细表 (标头置顶) */}
              <div className="bg-white rounded-xl border border-slate-200 shadow-2xs overflow-hidden">
                <div className="p-4 border-b border-slate-100 flex items-center justify-between bg-slate-50/50">
                  <div className="flex items-center gap-2">
                    <Building className="w-4 h-4 text-blue-600" />
                    <h4 className="font-bold text-slate-900 text-xs sm:text-sm">
                      仪器设备商务立项与法定技术准入明细表
                    </h4>
                  </div>
                  <span className="text-xs text-slate-500 font-mono">
                    采购方式: <strong>{acceptanceDossier.procurementMethod}</strong>
                  </span>
                </div>
                <div className="overflow-x-auto border-t border-slate-200 space-y-3 p-3 bg-slate-50/30">
                  {/* 分项 1: 设备身份与准入证照信息 */}
                  <table className="min-w-[880px] w-full border-collapse text-xs sm:text-[13px] text-left bg-white border border-slate-300 rounded-lg overflow-hidden shadow-2xs">
                    <thead className="bg-gradient-to-r from-slate-200 via-slate-100 to-slate-200 text-slate-950 font-bold border-b border-slate-300">
                      <tr>
                        <th className="p-2.5">设备名称与型号</th>
                        <th className="p-2.5">生产制造厂商</th>
                        <th className="p-2.5">序列号 (SN)</th>
                        <th className="p-2.5">医疗器械注册证号</th>
                        <th className="p-2.5">出厂质检合格证</th>
                        <th className="p-2.5 text-right">购置入账总值</th>
                      </tr>
                    </thead>
                    <tbody>
                      <tr className="hover:bg-slate-50/70 transition">
                        <td className="p-2.5 font-bold text-slate-900">
                          {equipment.name}
                          <span className="block font-mono text-xs text-slate-600 font-normal">{equipment.model}</span>
                        </td>
                        <td className="p-2.5 text-slate-700">{equipment.manufacturer || '原厂原装正品'}</td>
                        <td className="p-2.5 font-mono font-bold text-indigo-900">{equipment.sn}</td>
                        <td className="p-2.5 font-mono text-slate-700">{acceptanceDossier.registrationCertNo}</td>
                        <td className="p-2.5 font-mono text-slate-700">{acceptanceDossier.qualityInspectionCertNo}</td>
                        <td className="p-2.5 font-mono font-bold text-red-700 text-right">
                          ￥{(equipment.purchasePrice || 0).toLocaleString()} 元
                        </td>
                      </tr>
                    </tbody>
                  </table>

                  {/* 分项 2: 供货配送与就位质保信息 */}
                  <table className="min-w-[880px] w-full border-collapse text-xs sm:text-[13px] text-left bg-white border border-slate-300 rounded-lg overflow-hidden shadow-2xs">
                    <thead className="bg-gradient-to-r from-slate-200 via-slate-100 to-slate-200 text-slate-950 font-bold border-b border-slate-300">
                      <tr>
                        <th className="p-2.5">中标供货企业</th>
                        <th className="p-2.5">发票代码及号码</th>
                        <th className="p-2.5">配属科室</th>
                        <th className="p-2.5">具体就位地点</th>
                        <th className="p-2.5">整机质保承诺</th>
                      </tr>
                    </thead>
                    <tbody>
                      <tr className="hover:bg-slate-50/70 transition">
                        <td className="p-2.5 font-medium text-slate-800">{equipment.supplier || '中标指定配送机构'}</td>
                        <td className="p-2.5 font-mono text-slate-700">{acceptanceDossier.invoiceCode} / No.{acceptanceDossier.invoiceNo}</td>
                        <td className="p-2.5 font-semibold text-slate-900">{equipment.department}</td>
                        <td className="p-2.5 text-slate-700">{acceptanceDossier.installationLocation}</td>
                        <td className="p-2.5 font-semibold text-emerald-800">
                          整机 {acceptanceDossier.warrantyMonths} 个月 / 核心关键部件 {acceptanceDossier.corePartWarrantyYears} 年原厂质保
                        </td>
                      </tr>
                    </tbody>
                  </table>
                </div>
              </div>

              {/* 4. 开箱附件与随机资料清点明细 */}
              <div className="bg-white rounded-xl border border-slate-200 shadow-2xs overflow-hidden">
                <div className="p-4 border-b border-slate-100 flex items-center justify-between bg-slate-50/50">
                  <div className="flex items-center gap-2">
                    <Package className="w-4 h-4 text-amber-600" />
                    <h4 className="font-bold text-slate-900 text-xs sm:text-sm">
                      开箱实物查验与标配/选配附件明细表
                    </h4>
                  </div>
                  <span className="text-xs text-slate-500 font-mono">
                    序列号核验: <strong>{equipment.sn}</strong> (吻合)
                  </span>
                </div>
                <div className="overflow-x-auto border-t border-slate-200">
                  <table className="min-w-[880px] w-full border-collapse text-xs sm:text-[13px] text-left">
                    <colgroup>
                      <col className="w-12 text-center" />
                      <col className="w-28" />
                      <col className="min-w-[220px]" />
                      <col className="w-24 text-center" />
                      <col className="w-24 text-center" />
                      <col className="w-28 text-center" />
                      <col className="min-w-[180px]" />
                    </colgroup>
                    <thead className="bg-gradient-to-r from-slate-200 via-slate-100 to-slate-200 text-slate-950 font-bold border-b border-slate-300">
                      <tr>
                        <th className="p-3 text-center">序号</th>
                        <th className="p-3">分类</th>
                        <th className="p-3">物品部件名称与规格参数</th>
                        <th className="p-3 text-center">标准数量</th>
                        <th className="p-3 text-center">实收数量</th>
                        <th className="p-3 text-center">核验状态</th>
                        <th className="p-3">外观与防伪核查情况</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200/80">
                      {acceptanceDossier.unboxingItems.map((item, idx) => (
                        <tr key={item.id} className="hover:bg-slate-50/80 transition">
                          <td className="p-3 text-center font-mono text-slate-500">{idx + 1}</td>
                          <td className="p-3">
                            <span className="px-2 py-0.5 rounded text-xs font-semibold bg-slate-100 text-slate-700 border border-slate-300">
                              {item.category}
                            </span>
                          </td>
                          <td className="p-3">
                            <strong className="text-slate-900 block">{item.itemName}</strong>
                            {item.specification && (
                              <span className="text-[11px] text-slate-600 block leading-tight mt-0.5">{item.specification}</span>
                            )}
                          </td>
                          <td className="p-3 text-center font-mono text-slate-700">{item.standardQuantity} {item.unit}</td>
                          <td className="p-3 text-center font-mono font-bold text-slate-950">{item.actualQuantity} {item.unit}</td>
                          <td className="p-3 text-center">
                            <span className="inline-flex items-center gap-1 text-xs font-bold text-emerald-800 bg-emerald-50 px-2.5 py-0.5 rounded-full border border-emerald-300 shadow-2xs">
                              <Check className="w-3.5 h-3.5" />
                              <span>合格</span>
                            </span>
                          </td>
                          <td className="p-3 text-xs text-slate-700">{item.remarks}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <div className="p-3 bg-slate-50 border-t border-slate-100 text-xs text-slate-600 flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                  <span><strong>开箱总评：</strong>{acceptanceDossier.unboxingConclusion}</span>
                </div>
              </div>

              {/* 4. 工程技术性能与电气安全指标实测台账 (标准规范表格) */}
              <div className="bg-white rounded-xl border border-slate-200 shadow-2xs overflow-hidden">
                <div className="p-4 border-b border-slate-100 flex items-center justify-between bg-slate-50/50">
                  <div className="flex items-center gap-2">
                    <Zap className="w-4 h-4 text-emerald-600" />
                    <h4 className="font-bold text-slate-900 text-xs sm:text-sm">
                      工程技术指标与 GB 9706.1 强制电气安全现场实测记录
                    </h4>
                  </div>
                  <span className="text-xs text-emerald-700 font-bold bg-emerald-50 px-2.5 py-0.5 rounded-full border border-emerald-200">
                    连续 72 小时带载负荷试运行达标
                  </span>
                </div>
                <div className="overflow-x-auto border-t border-slate-200">
                  <table className="min-w-[920px] w-full border-collapse text-xs sm:text-[13px] text-left">
                    <colgroup>
                      <col className="w-12 text-center" />
                      <col className="w-28" />
                      <col className="min-w-[200px]" />
                      <col className="min-w-[240px]" />
                      <col className="w-36 text-center" />
                      <col className="w-36" />
                      <col className="w-28 text-center" />
                    </colgroup>
                    <thead className="bg-gradient-to-r from-slate-200 via-slate-100 to-slate-200 text-slate-950 font-bold border-b border-slate-300">
                      <tr>
                        <th className="p-3 text-center">序号</th>
                        <th className="p-3">检验分类</th>
                        <th className="p-3">技术指标与实测项目</th>
                        <th className="p-3">国家/行业规程要求 (GB 9706.1)</th>
                        <th className="p-3 text-center">现场实测准确读数</th>
                        <th className="p-3">专用计量/检测仪器</th>
                        <th className="p-3 text-center">单项结论</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200/80">
                      {acceptanceDossier.technicalTests.map((t, idx) => (
                        <tr key={t.id} className="hover:bg-slate-50/80 transition">
                          <td className="p-3 text-center font-mono text-slate-500">{idx + 1}</td>
                          <td className="p-3">
                            <span className="font-semibold px-2 py-0.5 rounded bg-slate-100 text-slate-700 text-xs border border-slate-300">
                              {t.testCategory}
                            </span>
                          </td>
                          <td className="p-3 font-bold text-slate-900">{t.parameterName}</td>
                          <td className="p-3 font-mono text-xs text-slate-600">{t.standardRequirement}</td>
                          <td className="p-3 text-center font-mono font-bold text-indigo-800 bg-indigo-50/50">
                            {t.measuredValue}
                          </td>
                          <td className="p-3 text-slate-700 text-xs">{t.testInstrument || '综合电气安全分析仪'}</td>
                          <td className="p-3 text-center">
                            <span className="inline-flex items-center gap-1 text-xs font-bold text-emerald-800 bg-emerald-50 px-2.5 py-0.5 rounded-full border border-emerald-300 shadow-2xs">
                              <Check className="w-3.5 h-3.5" />
                              <span>合格 PASS</span>
                            </span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <div className="p-3 bg-slate-50 border-t border-slate-100 text-xs sm:text-[13px] text-slate-700 flex items-center justify-between flex-wrap gap-2">
                  <div className="flex items-center gap-2">
                    <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                    <span><strong>测试总评：</strong>{acceptanceDossier.testingConclusion}</span>
                  </div>
                  <span className="text-slate-500 font-mono text-xs">
                    见证工程师: {acceptanceDossier.signoffs.biomedicalEngineer.signatoryName} · 仪器校准有效期内受控
                  </span>
                </div>
              </div>

              {/* 5. 临床培训与交接档案 + 质保承诺与售后SLA */}
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-2xs space-y-3">
                  <div className="flex items-center gap-2 border-b border-slate-100 pb-2.5">
                    <GraduationCap className="w-4 h-4 text-purple-600" />
                    <h4 className="font-bold text-slate-900 text-xs sm:text-sm">临床应用操作与日常规范维护培训档案</h4>
                  </div>
                  <div className="space-y-2 text-xs sm:text-[13px]">
                    <div className="overflow-x-auto border border-slate-200 rounded-lg bg-white shadow-2xs">
                      <table className="w-full border-collapse text-xs sm:text-[13px] text-left">
                        <thead className="bg-gradient-to-r from-slate-200 via-slate-100 to-slate-200 text-slate-950 font-bold border-b border-slate-300">
                          <tr>
                            <th className="p-2.5">主讲培训专家</th>
                            <th className="p-2.5">讲师所属单位</th>
                            <th className="p-2.5 text-center">考核日期</th>
                            <th className="p-2.5 text-center">培训学时</th>
                            <th className="p-2.5 text-center">考核达标率</th>
                          </tr>
                        </thead>
                        <tbody>
                          <tr>
                            <td className="p-2.5 font-bold text-slate-900">
                              {acceptanceDossier.trainingRecord.trainerName}
                              <span className="block font-normal text-xs text-slate-500">{acceptanceDossier.trainingRecord.trainerTitle}</span>
                            </td>
                            <td className="p-2.5 text-slate-700 text-xs">{acceptanceDossier.trainingRecord.trainerCompany}</td>
                            <td className="p-2.5 text-center font-mono text-slate-800">{acceptanceDossier.trainingRecord.trainingDate}</td>
                            <td className="p-2.5 text-center font-mono font-bold text-slate-900">{acceptanceDossier.trainingRecord.trainingHours} 课时</td>
                            <td className="p-2.5 text-center font-bold text-emerald-700 bg-emerald-50/40">100% (全员通过)</td>
                          </tr>
                        </tbody>
                      </table>
                    </div>
                    <div className="pt-2 border-t border-slate-100">
                      <span className="text-slate-700 font-bold block mb-1.5 text-xs sm:text-[13px]">科室受训骨干人员考核成绩册：</span>
                      <div className="overflow-x-auto border border-slate-200 rounded-lg bg-white shadow-2xs">
                        <table className="min-w-[500px] w-full border-collapse text-xs sm:text-[13px] text-left">
                          <colgroup>
                            <col className="w-10 text-center" />
                            <col className="w-20" />
                            <col className="min-w-[120px]" />
                            <col className="w-20 text-center" />
                            <col className="w-20 text-center" />
                            <col className="w-24 text-center" />
                          </colgroup>
                          <thead className="bg-gradient-to-r from-slate-200 via-slate-100 to-slate-200 text-slate-950 font-bold border-b border-slate-300">
                            <tr>
                              <th className="p-2 text-center">序号</th>
                              <th className="p-2">姓名</th>
                              <th className="p-2">岗位角色</th>
                              <th className="p-2 text-center">学时</th>
                              <th className="p-2 text-center">得分</th>
                              <th className="p-2 text-center">准用结论</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-200/80">
                            {acceptanceDossier.trainingRecord.trainees.map((tr, idx) => (
                              <tr key={tr.name} className="hover:bg-slate-50/80">
                                <td className="p-2 text-center font-mono text-slate-400">{idx + 1}</td>
                                <td className="p-2 font-bold text-slate-900">{tr.name}</td>
                                <td className="p-2 text-slate-600 text-xs">{tr.role}</td>
                                <td className="p-2 text-center text-emerald-700 font-medium">{tr.attendance}</td>
                                <td className="p-2 text-center font-mono font-bold text-purple-700 bg-purple-50/40">
                                  {tr.score || 98}分
                                </td>
                                <td className="p-2 text-center">
                                  <span className="text-emerald-800 bg-emerald-50 px-2 py-0.5 rounded-full text-xs font-bold border border-emerald-300 shadow-2xs">
                                    {tr.assessmentResult}
                                  </span>
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </div>

                    {/* 现场培训照片展示与上传 */}
                    <div className="pt-2.5 border-t border-slate-100 space-y-2">
                      <div className="flex items-center justify-between">
                        <span className="text-slate-800 font-bold text-xs sm:text-[13px] flex items-center gap-1.5">
                          <Camera className="w-4 h-4 text-purple-600" />
                          <span>现场实操培训照片 ({(acceptanceDossier.trainingRecord.photos || []).length} 张)</span>
                        </span>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => {
                              setAcceptanceModalInitialTab('photos');
                              setShowAcceptanceModal(true);
                            }}
                            className="text-xs text-purple-700 hover:text-purple-900 font-bold flex items-center gap-1 bg-purple-50 hover:bg-purple-100 px-2.5 py-1 rounded-md border border-purple-200 transition cursor-pointer shadow-2xs"
                          >
                            <Upload className="w-3.5 h-3.5" />
                            <span>上传照片</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setAcceptanceModalInitialTab('training_paper');
                              setShowAcceptanceModal(true);
                            }}
                            className="text-xs text-purple-700 hover:text-purple-900 font-bold underline cursor-pointer"
                          >
                            A4 打印预览 &gt;
                          </button>
                        </div>
                      </div>

                      <div className="grid grid-cols-3 gap-2.5">
                        {(acceptanceDossier.trainingRecord.photos || []).slice(0, 3).map((photo, pIdx) => (
                          <div 
                            key={photo.id}
                            onClick={() => {
                              setAcceptanceModalInitialTab('photos');
                              setShowAcceptanceModal(true);
                            }}
                            className="border border-slate-300 rounded-lg overflow-hidden bg-white shadow-2xs flex flex-col cursor-pointer group hover:border-purple-400 hover:shadow-xs transition ring-1 ring-slate-900/5"
                          >
                            <div className="h-20 w-full bg-slate-950 overflow-hidden relative">
                              <img
                                src={photo.url}
                                alt={photo.caption}
                                className="w-full h-full object-cover group-hover:scale-105 transition duration-300"
                                referrerPolicy="no-referrer"
                              />
                              <span className="absolute bottom-1 right-1 bg-black/75 backdrop-blur-xs text-white text-[10px] px-1.5 py-0.2 rounded font-mono shadow-xs">
                                图{pIdx + 1}
                              </span>
                            </div>
                            <div className="p-1.5 text-xs text-slate-800 font-medium leading-tight">
                              <span className="line-clamp-1">{photo.caption}</span>
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  </div>
                </div>

                <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-2xs space-y-3">
                  <div className="flex items-center gap-2 border-b border-slate-100 pb-2.5">
                    <ShieldCheck className="w-4 h-4 text-emerald-600" />
                    <h4 className="font-bold text-slate-900 text-xs sm:text-sm">质保服务承诺与原厂售后保障 SLA</h4>
                  </div>
                  <div className="space-y-2 text-xs">
                    <div className="flex items-center justify-between">
                      <span className="text-slate-500">整机保修期限：</span>
                      <strong className="text-emerald-800">{acceptanceDossier.warrantyMonths} 个月整机原厂质保</strong>
                    </div>
                    <div className="flex items-center justify-between">
                      <span className="text-slate-500">关键核心部件：</span>
                      <strong className="text-emerald-800">{acceptanceDossier.corePartWarrantyYears} 年专项质保</strong>
                    </div>
                    <div className="flex items-center justify-between">
                      <span className="text-slate-500">紧急响应时效：</span>
                      <span className="font-semibold text-slate-800">{acceptanceDossier.responseSlaHours} 小时内响应 / {acceptanceDossier.onsiteSlaHours} 小时到场</span>
                    </div>
                    <div className="flex items-center justify-between">
                      <span className="text-slate-500">每年免费深度巡检：</span>
                      <span className="font-semibold text-slate-800">每年至少 {acceptanceDossier.preventiveMaintenancePerYear} 次全面保养</span>
                    </div>
                    <div className="pt-2 border-t border-slate-100">
                      <span className="text-slate-500 block mb-1">过保后服务优惠承诺：</span>
                      <p className="text-[11px] text-slate-600 bg-slate-50 p-2.5 rounded-lg border border-slate-200 leading-relaxed">
                        {acceptanceDossier.postWarrantyPolicy}
                      </p>
                    </div>
                  </div>
                </div>
              </div>

              {/* 6. 五方代表联合签署及审定意见卡片 (完整展示5方) */}
              <div className="bg-white rounded-xl border border-slate-200 shadow-2xs p-4 space-y-3">
                <div className="flex items-center justify-between border-b border-slate-100 pb-2.5">
                  <div className="flex items-center gap-2">
                    <Users className="w-4 h-4 text-indigo-600" />
                    <h4 className="font-bold text-slate-900 text-xs sm:text-sm">五方代表联合验收入库签署意见</h4>
                  </div>
                  <span className="text-xs text-indigo-700 font-bold bg-indigo-50 px-2.5 py-0.5 rounded-full border border-indigo-200">
                    全员已会签通过 · 准予财务正式入账
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5 gap-3.5">
                  {(Object.values(acceptanceDossier.signoffs) as AcceptanceSignoffDetail[]).map((s) => (
                    <div key={s.roleCode} className="p-3 rounded-xl border border-slate-200 bg-slate-50/60 flex flex-col justify-between text-xs space-y-2 hover:border-indigo-300 transition">
                      <div>
                        <div className="flex items-center justify-between mb-1">
                          <span className="font-bold text-slate-900">{s.roleTitle.split('·')[0].trim()}</span>
                          <span className="text-[10px] font-mono text-slate-400">{s.signDate}</span>
                        </div>
                        <p className="text-[11px] text-slate-600 line-clamp-3 leading-relaxed">
                          {s.opinion}
                        </p>
                      </div>
                      <div className="pt-2 border-t border-slate-200 flex items-center justify-between">
                        <div>
                          <span className="text-[10px] text-slate-400 block">经办签署人:</span>
                          <strong className="text-slate-900">{s.signatoryName}</strong>
                        </div>
                        <span className="text-[10px] text-emerald-700 font-bold bg-emerald-50 px-2 py-0.5 rounded border border-emerald-200">
                          已核签
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
            ) : (
              <div className="text-xs text-slate-400 dark:text-slate-500 py-4 text-center">
                当前设备暂未登记新机到货开箱验收档案。
              </div>
            )}
            </CollapsibleArchiveSection>
          )}

          {/* ===================== Tab 2 -> 滤网周期子选项卡（手术室层流初/中/高过滤器） ===================== */}
          {activeTab === 'maintenance' && repairSubTab === 'laminar_filters' && (
            <div className="space-y-4 animate-in fade-in duration-150">
              {/* 顶部摘要与现场扫码触发 */}
              <div className="bg-white rounded-xl border border-slate-200 p-4 flex flex-wrap items-center justify-between gap-3">
                <div className="space-y-1 min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <Wind className="w-4 h-4 text-cyan-700 shrink-0" />
                    <h3 className="text-sm font-bold text-slate-900">
                      {equipment.laminarFilterConfig?.roomName || equipment.usageLocation || equipment.name} · 过滤器生命周期
                    </h3>
                    <span className="text-xs font-mono text-slate-500">
                      {getLaminarUnitRoleLabel(getLaminarUnitRole(equipment))}
                      {equipment.laminarFilterConfig?.upstreamUnitId ? ` · 上级 ${equipment.laminarFilterConfig.upstreamUnitId}` : ''}
                      {' · '}风量 {equipment.laminarFilterConfig?.airVolumeM3h || 12000} m³/h
                    </span>
                  </div>
                  {equipment.laminarFilterConfig?.servedRoomNames && equipment.laminarFilterConfig.servedRoomNames.length > 0 && (
                    <p className="text-xs text-slate-500">
                      保障手术室：<strong className="text-slate-700">{equipment.laminarFilterConfig.servedRoomNames.join('、')}</strong>
                    </p>
                  )}
                </div>

                {onOpenLaminarScan && (
                  <button
                    type="button"
                    onClick={() => onOpenLaminarScan(equipment)}
                    className="px-3.5 py-2 bg-cyan-700 hover:bg-cyan-800 text-white rounded-lg text-xs font-semibold flex items-center gap-1.5 cursor-pointer shrink-0"
                  >
                    <Camera className="w-4 h-4" />
                    <span>现场换网扫码与拍照登记</span>
                  </button>
                )}
              </div>

              {/* 实配过滤网周期状态卡片 */}
              {equipment.laminarFilterConfig ? (
                <div className="grid grid-cols-1 md:grid-cols-3 gap-3.5">
                  {(['coarse', 'medium', 'hepa'] as const)
                    .filter((stKey) => isStageEnabled(equipment.laminarFilterConfig![stKey]))
                    .map((stKey) => {
                    const stCfg = equipment.laminarFilterConfig![stKey];
                    const stStatus = getLaminarStageStatus(stCfg);
                    return (
                      <div key={stKey} className="bg-white rounded-xl border border-slate-200 p-4 flex flex-col justify-between gap-3">
                        <div>
                          <div className="flex items-center justify-between gap-2 pb-2.5 border-b border-slate-100">
                            <div>
                              <div className="text-sm font-bold text-slate-900">
                                {stCfg.stageLabel} ({stCfg.gradeCode})
                              </div>
                              <div className="text-[11px] font-mono text-slate-500 mt-0.5">
                                更换周期：每 {stCfg.cycleMonths} 个月
                              </div>
                            </div>
                            <span className={`px-2 py-0.5 rounded border text-xs font-bold font-mono tabular-nums ${stStatus.badgeClass}`}>
                              {stStatus.statusText}
                            </span>
                          </div>

                          <div className="mt-3 space-y-1.5 text-xs">
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-slate-500">滤网规格：</span>
                              <span className="font-mono text-slate-800 text-right truncate max-w-[200px]" title={stCfg.specModel}>
                                {stCfg.specModel}
                              </span>
                            </div>
                            <div className="flex items-center justify-between">
                              <span className="text-slate-500">单台装机数量：</span>
                              <span className="font-mono tabular-nums font-semibold text-slate-900">{stCfg.quantity} 套/台</span>
                            </div>
                            <div className="flex items-center justify-between">
                              <span className="text-slate-500">初阻 / 终阻报警：</span>
                              <span className="font-mono tabular-nums text-slate-800">
                                {stCfg.initialPressurePa} Pa / {stCfg.finalPressureAlarmPa} Pa
                              </span>
                            </div>
                          </div>
                        </div>

                        <div className="pt-2.5 border-t border-slate-100 flex items-center justify-between text-xs font-mono tabular-nums">
                          <span className="text-slate-500">上次：{stCfg.lastReplacedDate}</span>
                          <span className={`font-bold ${stStatus.textClass}`}>下次：{stCfg.nextDueDate}</span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <div className="bg-white rounded-xl border border-slate-200 p-6 text-center text-xs text-slate-500">
                  暂无初/中/高三级过滤器周期配置，可通过“编辑设备档案”或直接扫码换网自动生成。
                </div>
              )}

              {/* 扫码换网与拍照存证历史台账 */}
              <div className="bg-white rounded-xl border border-slate-200 p-4 space-y-3">
                <div className="flex items-center justify-between border-b border-slate-100 pb-2.5">
                  <div className="flex items-center gap-2">
                    <Camera className="w-4 h-4 text-cyan-700" />
                    <h4 className="text-sm font-bold text-slate-900">
                      过滤器扫码更换与现场照片存证档案 ({(equipment.laminarFilterRecords || []).length} 条)
                    </h4>
                  </div>
                  <span className="text-xs text-slate-500">点击照片可放大核验密封条与滤框细节</span>
                </div>

                {(equipment.laminarFilterRecords || []).length === 0 ? (
                  <div className="py-8 text-center text-xs text-slate-500">
                    尚未收到该机组的扫码换网拍照记录
                  </div>
                ) : (
                  <div className="space-y-3">
                    {(equipment.laminarFilterRecords || []).map((rec) => (
                      <div key={rec.id} className="border border-slate-200 rounded-lg p-3.5 bg-slate-50/40 flex flex-col sm:flex-row gap-3.5 items-start">
                        {rec.photoUrl && (
                          <button
                            type="button"
                            onClick={() => setZoomedLaminarPhoto({ url: rec.photoUrl, title: `${equipment.name} · ${rec.replacedDate} 更换现场存证` })}
                            className="w-full sm:w-44 h-28 rounded-lg overflow-hidden border border-slate-300 bg-white shrink-0 relative group cursor-pointer"
                            title="点击放大照片"
                          >
                            <img src={rec.photoUrl} alt="换网现场存证" className="w-full h-full object-cover group-hover:scale-105 transition-transform" />
                            <span className="absolute bottom-1 right-1 bg-slate-900/75 text-white text-[10px] px-1.5 py-0.5 rounded font-mono">
                              放大查验
                            </span>
                          </button>
                        )}
                        <div className="flex-1 min-w-0 space-y-1.5 text-xs">
                          <div className="flex items-center justify-between flex-wrap gap-2">
                            <div className="flex items-center gap-2 flex-wrap">
                              <span className="font-bold text-slate-900">
                                {rec.replacedStages.map(s => (s === 'coarse' ? '初效(G4)' : s === 'medium' ? '中效(F8)' : '高效(HEPA)')).join(' + ')}
                              </span>
                              <span className="text-[11px] font-mono text-slate-500">
                                · {rec.source === 'caoliao_qr' ? '草料扫码回传' : '系统现场扫码'}
                                {rec.caoliaoRecordNo ? ` (${rec.caoliaoRecordNo})` : ''}
                              </span>
                            </div>
                            <span className="font-mono tabular-nums text-slate-600 font-semibold">
                              更换日期: {rec.replacedDate}
                            </span>
                          </div>

                          <div className="flex flex-wrap items-center gap-3 text-[11px] text-slate-600 font-mono tabular-nums">
                            <span>执行人: <strong className="text-slate-900 font-sans">{rec.operatorName}</strong>{rec.operatorPhone ? ` (${rec.operatorPhone})` : ''}</span>
                            {rec.differentialPressurePa !== undefined && (
                              <span className="inline-flex items-center gap-1 text-cyan-800 font-semibold">
                                <Gauge className="w-3 h-3" />
                                实测压差 {rec.differentialPressurePa} Pa
                              </span>
                            )}
                            {rec.filterBatchModel && <span>批次规格: {rec.filterBatchModel}</span>}
                          </div>

                          {rec.notes && <p className="text-slate-700 leading-relaxed">{rec.notes}</p>}

                          <div className="pt-1 flex items-center justify-between flex-wrap gap-2 text-[11px] font-mono tabular-nums text-emerald-700 font-semibold">
                            <span>周期刷新：{rec.nextDueSummary}</span>
                            {rec.beforePhotoUrl && (
                              <button
                                type="button"
                                onClick={() => setZoomedLaminarPhoto({ url: rec.beforePhotoUrl!, title: `${equipment.name} · ${rec.replacedDate} 更换前旧滤网对比` })}
                                className="text-blue-700 hover:underline font-sans cursor-pointer"
                              >
                                查看拆前旧滤网对比照
                              </button>
                            )}
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* ===================== Tab 4 -> 可折叠档案 3：草料活码信息与设备管理标识牌 ===================== */}
          {activeTab === 'dossier' && (
            <CollapsibleArchiveSection
              id="dossier-caoliao"
              title="草料活码与设备管理标识牌"
              summary={
                equipment.codeId
                  ? `已绑定活码 #${equipment.codeId}${equipment.caoliaoDirectory ? ` · ${equipment.caoliaoDirectory}` : ''}`
                  : customLabelImageUrl || equipment.caoliaoUrl
                  ? '已配置自定义标识牌'
                  : '未绑定草料活码'
              }
              hasData={Boolean(equipment.codeId || equipment.caoliaoUrl || customLabelImageUrl)}
              isOpen={dossierOpenSections.caoliao}
              onToggle={() => toggleDossierSection('caoliao')}
              actionSlot={
                dossierOpenSections.caoliao ? (
                  <button
                    type="button"
                    onClick={handleSyncSingleDeviceCaoliaoMeta}
                    disabled={isSyncingBadgeMeta}
                    className="text-[11px] font-medium text-emerald-700 dark:text-emerald-400 hover:underline inline-flex items-center gap-1 cursor-pointer whitespace-nowrap disabled:opacity-50"
                  >
                    <RefreshCw className={`w-3 h-3 ${isSyncingBadgeMeta ? 'animate-spin' : ''}`} />
                    <span>{isSyncingBadgeMeta ? '同步中...' : '同步活码'}</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => setDossierOpenSections((prev) => ({ ...prev, caoliao: true }))}
                    className="text-[11px] font-medium text-blue-600 dark:text-blue-400 hover:underline cursor-pointer whitespace-nowrap"
                  >
                    {equipment.codeId ? '查看标牌' : '去绑定'}
                  </button>
                )
              }
            >
            <div className="space-y-4">

              {badgeSyncNotice && (
                <div className="px-3.5 py-2.5 rounded-lg bg-emerald-50 border border-emerald-200 text-xs text-emerald-800 flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                  <span>{badgeSyncNotice}</span>
                </div>
              )}

              <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-start">
                {/* 左侧：五莲县人民医院设备管理标识牌 */}
                <div className="xl:col-span-7 bg-white rounded-xl border border-slate-200 p-4 space-y-3">
                  <div className="flex items-center justify-between border-b border-slate-100 pb-2">
                    <span className="text-xs font-semibold text-slate-900">设备管理标识牌</span>
                    <span className="text-xs font-mono text-slate-500">
                      {equipment.caoliaoStatus || '状态正常'}
                    </span>
                  </div>
                  <CaoliaoLabelCard
                    equipmentId={equipment.id}
                    codeId={equipment.codeId}
                    caoliaoUrl={equipment.caoliaoUrl}
                    caoliaoCodeName={equipment.caoliaoCodeName}
                    caoliaoDirectory={equipment.caoliaoDirectory}
                    productName={equipment.caoliaoProductName || equipment.name}
                    model={equipment.model}
                    sn={equipment.sn}
                    registrationNo={equipment.registrationNo}
                    department={equipment.department}
                    category={equipment.caoliaoCategory || catInfo.name}
                    labelImageUrl={customLabelImageUrl}
                    onSaveLabelImage={handleSaveLabelImage}
                    onEquipmentBound={(updated) => {
                      onSaveEquipment?.(updated);
                      setBadgeSyncNotice(
                        updated.codeId
                          ? `已成功绑定草料活码 #${updated.codeId}（归口目录：${updated.caoliaoDirectory || '医疗设备'}）`
                          : '已解除草料活码关联'
                      );
                    }}
                    onSyncCaoliao={handleSyncSingleDeviceCaoliaoMeta}
                  />
                </div>

                {/* 右侧：RDS 活码结构化属性 + 云端照片/手册附件 */}
                <div className="xl:col-span-5 space-y-4">
                  <div className="bg-white rounded-xl border border-slate-200 p-4 space-y-3">
                    <h4 className="text-xs font-bold text-slate-900 border-b border-slate-100 pb-2">
                      草料云端活码结构化信息
                    </h4>
                    <dl className="grid grid-cols-1 gap-2 text-xs">
                      <div className="flex items-center justify-between gap-2 py-1 border-b border-slate-100">
                        <dt className="text-slate-500">活码编号 (code_id)</dt>
                        <dd className="font-mono font-bold text-slate-900">{equipment.codeId || '未绑定'}</dd>
                      </div>
                      <div className="flex items-center justify-between gap-2 py-1 border-b border-slate-100">
                        <dt className="text-slate-500">草料码名称</dt>
                        <dd className="font-semibold text-slate-900 text-right truncate max-w-[230px]" title={equipment.caoliaoCodeName}>
                          {equipment.caoliaoCodeName || `${equipment.department}-${equipment.name}`}
                        </dd>
                      </div>
                      <div className="flex items-center justify-between gap-2 py-1 border-b border-slate-100">
                        <dt className="text-slate-500">草料商品名</dt>
                        <dd className="font-semibold text-slate-900 text-right truncate max-w-[230px]">
                          {equipment.caoliaoProductName || equipment.name}
                        </dd>
                      </div>
                      <div className="flex items-center justify-between gap-2 py-1 border-b border-slate-100">
                        <dt className="text-slate-500">注册证编号</dt>
                        <dd className="font-mono font-semibold text-slate-900">{equipment.registrationNo || '未登记'}</dd>
                      </div>
                      <div className="flex items-center justify-between gap-2 py-1 border-b border-slate-100">
                        <dt className="text-slate-500">模板 / 目录</dt>
                        <dd className="text-slate-800">{equipment.caoliaoTemplateName || '医疗设备'} · {equipment.caoliaoDirectory || '医疗设备'}（根目录）</dd>
                      </div>
                      <div className="flex items-center justify-between gap-2 py-1">
                        <dt className="text-slate-500">活码直链</dt>
                        <dd className="font-mono truncate max-w-[230px]">
                          {equipment.caoliaoUrl ? (
                            <a
                              href={equipment.caoliaoUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="text-emerald-700 hover:underline inline-flex items-center gap-1"
                            >
                              <span>{equipment.caoliaoUrl}</span>
                              <ExternalLink className="w-3 h-3 shrink-0" />
                            </a>
                          ) : (
                            <span className="text-slate-400">未同步</span>
                          )}
                        </dd>
                      </div>
                    </dl>
                  </div>

                  {/* 草料云端图片与使用手册 */}
                  <div className="bg-white rounded-xl border border-slate-200 p-4 space-y-3">
                    <h4 className="text-xs font-bold text-slate-900 border-b border-slate-100 pb-2">
                      草料云端实景照片与说明书 ({(equipment.caoliaoPhotos || []).length} 张图片 / {(equipment.caoliaoManualUrls || []).length} 份手册)
                    </h4>
                    {(equipment.caoliaoPhotos || []).length > 0 ? (
                      <div className="grid grid-cols-2 gap-2">
                        {(equipment.caoliaoPhotos || []).map((pUrl, pIdx) => (
                          <button
                            key={pIdx}
                            type="button"
                            onClick={() => setZoomedLaminarPhoto({ url: pUrl, title: `${equipment.name} · 草料云端图片 ${pIdx + 1}` })}
                            className="rounded-lg border border-slate-200 overflow-hidden bg-slate-50 hover:border-emerald-400 transition cursor-pointer text-left"
                          >
                            <img
                              src={pUrl}
                              alt={`${equipment.name} 草料图片 ${pIdx + 1}`}
                              className="w-full h-24 object-cover"
                              referrerPolicy="no-referrer"
                            />
                          </button>
                        ))}
                      </div>
                    ) : (
                      <p className="text-xs text-slate-500">
                        该设备在草料模板图片字段暂未上传设备照片。
                      </p>
                    )}

                    {((equipment.caoliaoManualUrls || []).length > 0 || (equipment.caoliaoVideoUrls || []).length > 0) && (
                      <div className="pt-2 border-t border-slate-100 flex flex-wrap gap-2">
                        {(equipment.caoliaoManualUrls || []).map((mUrl, mIdx) => (
                          <a
                            key={`manual-${mIdx}`}
                            href={mUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="px-2.5 py-1.5 rounded-lg border border-blue-200 bg-blue-50 text-blue-800 text-xs font-semibold inline-flex items-center gap-1 hover:bg-blue-100"
                          >
                            <FileText className="w-3.5 h-3.5" />
                            <span>使用手册 {mIdx + 1}</span>
                            <ExternalLink className="w-3 h-3" />
                          </a>
                        ))}
                        {(equipment.caoliaoVideoUrls || []).map((vUrl, vIdx) => (
                          <a
                            key={`video-${vIdx}`}
                            href={vUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="px-2.5 py-1.5 rounded-lg border border-purple-200 bg-purple-50 text-purple-800 text-xs font-semibold inline-flex items-center gap-1 hover:bg-purple-100"
                          >
                            <Video className="w-3.5 h-3.5" />
                            <span>示教视频 {vIdx + 1}</span>
                            <ExternalLink className="w-3 h-3" />
                          </a>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              </div>
            </div>
            </CollapsibleArchiveSection>
          )}
          </div>
        </div>
      </div>

      {/* 辅助弹窗 */}
      <HealthScoreDetailModal
        isOpen={showHealthModal}
        equipment={equipment}
        onClose={() => setShowHealthModal(false)}
        onAddRepairForDevice={onOpenRepairForDevice}
        onChangeStatusForDevice={onOpenStatusChange}
      />

      <ImagePreviewModal
        isOpen={showPhotoPreview}
        equipment={equipment}
        photoUrl={photoUrl}
        onClose={() => setShowPhotoPreview(false)}
      />

      {/* 维修工单流转全景追踪弹窗 */}
      <WorkOrderTrackingModal
        isOpen={Boolean(selectedTrackingOrder)}
        workOrder={selectedTrackingOrder}
        onClose={() => setSelectedTrackingOrder(null)}
      />

      {/* 标准医学工程A4工程维修单打印弹窗 */}
      <WorkOrderPrintModal
        isOpen={Boolean(selectedPrintOrder)}
        workOrder={selectedPrintOrder}
        onClose={() => setSelectedPrintOrder(null)}
      />

      {/* 第三方检测报告全屏高保真查验弹窗 */}
      {previewingReport && (
        <ThirdPartyReportPreviewModal
          report={previewingReport}
          equipmentName={equipment?.name}
          equipmentModel={equipment?.model}
          equipmentSn={equipment?.sn}
          department={equipment?.department}
          onClose={() => setPreviewingReport(null)}
        />
      )}

      {/* 新机开箱与工程综合验收单 A4 实体纸质凭据弹窗 (支持四联单、A4培训交接单、现场照片与PDF导出) */}
      <EquipmentAcceptanceModal
        isOpen={showAcceptanceModal}
        equipment={equipment}
        initialViewMode={acceptanceModalInitialTab}
        onClose={() => setShowAcceptanceModal(false)}
        onEquipmentUpdated={(updated) => {
          window.dispatchEvent(new CustomEvent('medtech:equipment-updated', { detail: { equipment: updated } }));
        }}
      />

      {/* 草料扫码报修现场故障录像弹窗 */}
      {detailVideoModalUrl && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-slate-900 border border-slate-700 rounded-2xl overflow-hidden max-w-2xl w-full shadow-2xl space-y-3">
            <div className="p-4 bg-slate-800/90 border-b border-slate-700 flex items-center justify-between">
              <div className="flex items-center gap-2 text-white font-bold text-sm">
                <Video className="w-4 h-4 text-rose-500" />
                <span>草料移动端现场扫码填报故障视频 (MP4)</span>
              </div>
              <button
                type="button"
                onClick={() => setDetailVideoModalUrl(null)}
                className="w-7 h-7 rounded-lg bg-slate-700 hover:bg-slate-600 text-slate-300 flex items-center justify-center transition cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-4">
              <div className="rounded-xl overflow-hidden bg-black flex items-center justify-center aspect-video">
                <video
                  controls
                  autoPlay
                  src={detailVideoModalUrl}
                  className="max-h-full max-w-full"
                >
                  您的浏览器暂不支持此视频播放。
                </video>
              </div>
              <div className="flex items-center justify-between text-xs text-slate-400 mt-3">
                <span className="truncate max-w-md font-mono text-[11px]">{detailVideoModalUrl}</span>
                <a
                  href={detailVideoModalUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-emerald-400 hover:underline flex items-center gap-1 shrink-0 font-bold"
                >
                  <span>新窗口播放</span>
                  <ExternalLink className="w-3 h-3" />
                </a>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* 层流过滤器换网照片高清放大查看器 */}
      {zoomedLaminarPhoto && (
        <div
          className="fixed inset-0 z-[60] bg-slate-950/80 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setZoomedLaminarPhoto(null)}
        >
          <div
            className="bg-white rounded-xl overflow-hidden max-w-3xl w-full border border-slate-200 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between bg-slate-50">
              <span className="text-sm font-bold text-slate-900">{zoomedLaminarPhoto.title}</span>
              <button
                type="button"
                onClick={() => setZoomedLaminarPhoto(null)}
                className="p-1 text-slate-500 hover:text-slate-800 rounded-lg"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-3 bg-slate-900 flex items-center justify-center max-h-[75vh]">
              <img src={zoomedLaminarPhoto.url} alt={zoomedLaminarPhoto.title} className="max-h-[70vh] w-auto object-contain rounded" />
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

