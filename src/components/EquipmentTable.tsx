import React, { useState } from 'react';
import { MedicalEquipment, EquipmentStatus, SortField, SortOrder, ColumnVisibility, DEFAULT_COLUMN_VISIBILITY, DepartmentMaster, EquipmentViewMode, EquipmentQuickFilterKey, AuthUser } from '../types';
import { canEditEquipment, canDeleteEquipment, canChangeEquipmentStatus, canInitiateRepair, canExportData } from '../utils/authUtils';
import { getEquipmentValidityInfo } from '../utils/validityUtils';
import { getEquipmentHealthScore, getEquipmentMaintenanceNode } from '../utils/equipmentUtils';
import { getEquipmentCalibrationInfo } from '../utils/calibrationUtils';
import { isNonMedicalSpecialEquipment, getOverallLaminarFilterSummary } from '../utils/laminarFilterUtils';
import { getDepartmentMasterInfo } from '../utils/masterData';
import { resolveMainCategory, resolveLevel1Category, resolveLevel2Category } from '../utils/categoryFormatter';
import { calculateEquipmentBudgetProfile } from '../utils/budgetExecutionUtils';
import { HealthScoreDetailModal } from './HealthScoreDetailModal';
import { EquipmentCardGrid } from './EquipmentCardGrid';
import { EquipmentPhotoStream } from './EquipmentPhotoStream';
import { EquipmentGroupedCardDeck } from './EquipmentGroupedCardDeck';
import {
  Eye,
  Wrench,
  RefreshCw,
  Edit,
  Trash2,
  Bot,
  ArrowUpDown,
  ArrowUp,
  ArrowDown,
  Copy,
  Check,
  Download,
  CheckSquare,
  XSquare,
  AlertCircle,
  AlertTriangle,
  AlertOctagon,
  CheckCircle2,
  MoreHorizontal,
  ChevronDown,
  Columns,
  Scale,
  Hourglass,
  QrCode,
  Building2,
  Sparkles,
  Calendar,
  ArrowRightLeft,
  RotateCcw,
  Smartphone,
  ShieldCheck,
  FileCheck,
  Printer,
  Table2,
  LayoutGrid,
  Images,
  Activity,
  Layers,
  Wind,
  Camera
} from 'lucide-react';
import { computeLoanTimeProgress, LoanCountdownBadge } from './LoanTimeProgressBar';

interface EquipmentTableProps {
  equipmentList: MedicalEquipment[];
  filteredEquipment?: MedicalEquipment[];
  selectedIds: string[];
  currentPage?: number;
  pageSize?: number;
  sortField?: SortField;
  sortOrder?: SortOrder;
  density?: 'default' | 'compact';
  splitCategories?: boolean;
  columnVisibility?: ColumnVisibility;
  // 视图模式 (紧凑表格 | 大卡片平铺 | 设备照片流)
  viewMode?: EquipmentViewMode;
  onChangeViewMode?: (mode: EquipmentViewMode) => void;
  // 视图模式专属快速筛选
  activeQuickFilter?: EquipmentQuickFilterKey;
  onSelectQuickFilter?: (key: EquipmentQuickFilterKey) => void;
  onSortFieldChange?: (field: SortField) => void;
  onToggleSelectAll: () => void;
  onToggleSelectRow: (id: string) => void;
  onViewDetails: (item: MedicalEquipment, initialTab?: 'basic' | 'timeline' | 'roi' | 'repairs' | 'cost_analysis' | 'logs' | 'loans' | 'acceptance' | 'laminar_filters') => void;
  onAddRepairForDevice: (item: MedicalEquipment) => void;
  onChangeStatusForDevice: (item: MedicalEquipment) => void;
  onEditDevice: (item: MedicalEquipment) => void;
  onDeleteDevice: (id: string) => void;
  onAiDiagnoseDevice: (item: MedicalEquipment) => void;
  onOpenAiDimensionModal?: (item: MedicalEquipment, initialDimension?: string) => void;
  onViewDepartmentDetails?: (departmentName: string) => void;
  onViewAgencyTransactions?: (agencyName: string, item: MedicalEquipment) => void;
  onBorrowEquipment?: (item: MedicalEquipment) => void;
  onReturnEquipment?: (item: MedicalEquipment) => void;
  onBatchDelete?: () => void;
  onBatchStatusChange?: (status: EquipmentStatus) => void;
  onBatchExport?: () => void;
  onBatchTransfer?: () => void;
  onBatchQrPrint?: (items?: MedicalEquipment[]) => void;
  onClearSelection?: () => void;
  onNavigateToInspection?: (item: MedicalEquipment) => void;
  onOpenOverdueFiling?: (item: MedicalEquipment) => void;
  onPrintQrLabel?: (item: MedicalEquipment) => void;
  onOpenTroubleshootModal?: (item: MedicalEquipment) => void;
  onOpenLaminarScan?: (item: MedicalEquipment) => void;
  currentUser?: AuthUser | null;
}

export const EquipmentTable: React.FC<EquipmentTableProps> = ({
  equipmentList,
  filteredEquipment,
  selectedIds,
  currentPage = 1,
  pageSize = 20,
  sortField = 'categoryNo',
  sortOrder = 'asc',
  density = 'default',
  splitCategories = false,
  columnVisibility,
  viewMode = 'compact_table',
  onChangeViewMode,
  activeQuickFilter = 'all',
  onSelectQuickFilter,
  onSortFieldChange,
  onToggleSelectAll,
  onToggleSelectRow,
  onViewDetails,
  onAddRepairForDevice,
  onChangeStatusForDevice,
  onEditDevice,
  onDeleteDevice,
  onAiDiagnoseDevice,
  onOpenAiDimensionModal,
  onViewDepartmentDetails,
  onViewAgencyTransactions,
  onBorrowEquipment,
  onReturnEquipment,
  onBatchDelete,
  onBatchStatusChange,
  onBatchExport,
  onBatchTransfer,
  onBatchQrPrint,
  onClearSelection,
  onNavigateToInspection,
  onOpenOverdueFiling,
  onPrintQrLabel,
  onOpenTroubleshootModal,
  onOpenLaminarScan,
  currentUser,
}) => {
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [contextMenu, setContextMenu] = useState<{ x: number; y: number; item: MedicalEquipment } | null>(null);
  const [healthModalDevice, setHealthModalDevice] = useState<MedicalEquipment | null>(null);

  const allowEdit = currentUser ? canEditEquipment(currentUser) : true;
  const allowDelete = currentUser ? canDeleteEquipment(currentUser) : true;
  const allowStatus = currentUser ? canChangeEquipmentStatus(currentUser) : true;
  const allowRepair = currentUser ? canInitiateRepair(currentUser) : true;
  const allowExport = currentUser ? canExportData(currentUser) : true;

  const cols = columnVisibility || DEFAULT_COLUMN_VISIBILITY;

  const handleRowClick = (e: React.MouseEvent, item: MedicalEquipment) => {
    const target = e.target as HTMLElement;
    // 过滤选择框、按钮、链接或标记阻止穿透的元素
    if (target.closest('input, button, a, [data-prevent-row-click="true"]')) {
      return;
    }
    // 报修跟踪逻辑：当设备处于故障待修/维保状态，或存在报修记录时，行点击直接穿透科室报修跟踪与外协协同视图
    const hasRepairContext = item.status === '故障待修' || item.status === '维护保养中' || (item.repairRecords && item.repairRecords.length > 0);
    onViewDetails(item, hasRepairContext ? 'repairs' : undefined);
  };

  const handleRowDoubleClick = (e: React.MouseEvent, item: MedicalEquipment) => {
    e.preventDefault();
    const x = Math.min(e.clientX, Math.max(10, window.innerWidth - 220));
    const y = Math.min(e.clientY, Math.max(10, window.innerHeight - 280));
    setContextMenu({ x, y, item });
  };

  const handleRowContextMenu = (e: React.MouseEvent, item: MedicalEquipment) => {
    e.preventDefault();
    const x = Math.min(e.clientX, Math.max(10, window.innerWidth - 220));
    const y = Math.min(e.clientY, Math.max(10, window.innerHeight - 280));
    setContextMenu({ x, y, item });
  };

  const isAllSelected = equipmentList.length > 0 && selectedIds.length === equipmentList.length;

  const handleCopyText = (text: string, typeKey: string) => {
    navigator.clipboard.writeText(text);
    setCopiedId(typeKey);
    setTimeout(() => {
      setCopiedId(null);
    }, 1500);
  };

  const handleSortClick = (field: SortField) => {
    if (onSortFieldChange) {
      onSortFieldChange(field);
    }
  };

  const renderSortIndicator = (field: SortField) => {
    if (sortField !== field) {
      return <ArrowUpDown className="w-3 h-3 text-[var(--app-text-muted)]/40 group-hover/th:text-[var(--app-text-secondary)] inline ml-1 transition-colors" />;
    }
    return sortOrder === 'asc' ? (
      <ArrowUp className="w-3 h-3 text-[var(--app-accent)] inline ml-1" strokeWidth={2.2} />
    ) : (
      <ArrowDown className="w-3 h-3 text-[var(--app-accent)] inline ml-1" strokeWidth={2.2} />
    );
  };

  const renderStatusBadge = (status: EquipmentStatus, item?: MedicalEquipment) => {
    switch (status) {
      case '正常运行':
        return (
          <span className="inline-flex items-center gap-1.5 text-[0.78rem] font-medium text-[var(--app-text)] shrink-0 whitespace-nowrap">
            <span className="w-[6px] h-[6px] rounded-full bg-emerald-500 shrink-0" />
            <span>正常运行</span>
          </span>
        );
      case '维护保养中':
        return (
          <span className="inline-flex items-center gap-1.5 text-[0.78rem] font-medium text-amber-700 dark:text-amber-400 shrink-0 whitespace-nowrap">
            <span className="w-[6px] h-[6px] rounded-full bg-amber-500 shrink-0" />
            <span>维护保养中</span>
          </span>
        );
      case '故障待修':
        return (
          <div className="inline-flex items-center gap-2 justify-center flex-wrap">
            <span className="inline-flex items-center gap-1.5 text-[0.78rem] font-semibold text-rose-600 dark:text-rose-400 shrink-0 whitespace-nowrap">
              <span className="w-[6px] h-[6px] rounded-full bg-rose-500 shrink-0" />
              <span>故障待修</span>
            </span>
            {item && allowStatus && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onChangeStatusForDevice(item);
                }}
                className="px-2 py-0.5 bg-emerald-600 hover:bg-emerald-700 active:scale-[0.98] text-white rounded-md text-[0.7rem] font-medium inline-flex items-center gap-1 transition cursor-pointer"
                title="现场已完成排查或检修，点击修复故障并恢复正常运行"
              >
                <CheckCircle2 className="w-3 h-3" />
                <span>修复</span>
              </button>
            )}
          </div>
        );
      case '停用/报废':
        return (
          <span className="inline-flex items-center gap-1.5 text-[0.78rem] font-medium text-[var(--app-text-muted)] shrink-0 whitespace-nowrap">
            <span className="w-[6px] h-[6px] rounded-full bg-slate-400/80 shrink-0" />
            <span>停用/报废</span>
          </span>
        );
      default:
        return (
          <span className="text-[0.78rem] font-medium text-[var(--app-text-secondary)] shrink-0 whitespace-nowrap">
            {status}
          </span>
        );
    }
  };

  const cellPyClass = density === 'compact' ? 'py-2.5 px-3.5 align-middle' : 'py-3.5 px-4 align-middle';

  return (
    <div className="flex-1 flex flex-col min-h-0 relative bg-[var(--app-surface)] overflow-hidden">
      {/* 台账表格头功能栏：按状态/科室分类视图切换与状态摘要 */}
      <div className="px-4 py-2 bg-[var(--app-surface-subtle)] border-b border-[var(--app-border)] flex flex-wrap items-center justify-between gap-2.5 shrink-0 select-none text-[0.78rem]">
        {/* 左侧：当前视图模式标识与台账计数 */}
        <div className="flex items-center gap-2 min-w-0">
          <span className="font-semibold text-[var(--app-text)] flex items-center gap-1.5">
            {viewMode === 'group_by_status' ? (
              <Activity className="w-4 h-4 text-emerald-500" />
            ) : viewMode === 'group_by_department' ? (
              <Building2 className="w-4 h-4 text-[var(--app-accent)]" />
            ) : viewMode === 'card_grid' ? (
              <LayoutGrid className="w-4 h-4 text-[var(--app-accent)]" />
            ) : viewMode === 'photo_stream' ? (
              <Images className="w-4 h-4 text-[var(--app-accent)]" />
            ) : (
              <Table2 className="w-4 h-4 text-[var(--app-accent)]" />
            )}
            <span className="text-[0.82rem] font-semibold text-[var(--app-text)] tracking-tight">
              {viewMode === 'group_by_status'
                ? '状态聚合视图'
                : viewMode === 'group_by_department'
                ? '科室聚合视图'
                : viewMode === 'card_grid'
                ? '大卡片视图'
                : viewMode === 'photo_stream'
                ? '实物照片流'
                : '紧凑表格'}
            </span>
          </span>
          <span className="text-[var(--app-border-strong)]">·</span>
          <span className="text-[var(--app-text-muted)] font-mono tabular-nums text-[0.76rem]">
            {viewMode === 'group_by_status' || viewMode === 'group_by_department' ? (
              <>
                聚合 <strong className="text-[var(--app-text)] font-semibold">{(filteredEquipment || equipmentList).length}</strong> 台
              </>
            ) : (
              <>
                当前页 <strong className="text-[var(--app-text)] font-semibold">{equipmentList.length}</strong> 台
              </>
            )}
            {selectedIds.length > 0 && (
              <span className="ml-1.5 text-[var(--app-accent)] font-semibold">已选 {selectedIds.length} 台</span>
            )}
          </span>
        </div>

        {/* 右侧：Apple 风格视图切换分段控件 */}
        {onChangeViewMode && (
          <div className="flex items-center gap-1.5 flex-wrap">
            <div className="inline-flex items-center p-0.5 bg-[var(--app-bg)] rounded-xl border border-[var(--app-border)]">
              <button
                type="button"
                onClick={() => onChangeViewMode('compact_table')}
                className={`px-2.5 py-1 rounded-lg text-[0.75rem] font-medium flex items-center gap-1 transition cursor-pointer whitespace-nowrap ${
                  viewMode === 'compact_table'
                    ? 'bg-[var(--app-surface)] text-[var(--app-accent)] shadow-2xs font-semibold'
                    : 'text-[var(--app-text-secondary)] hover:text-[var(--app-text)]'
                }`}
                title="切换为紧凑数据表格排版模式"
              >
                <Table2 className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">表格</span>
              </button>

              <button
                type="button"
                onClick={() => onChangeViewMode('group_by_status')}
                className={`px-2.5 py-1 rounded-lg text-[0.75rem] font-medium flex items-center gap-1 transition cursor-pointer whitespace-nowrap ${
                  viewMode === 'group_by_status'
                    ? 'bg-[var(--app-surface)] text-[var(--app-accent)] shadow-2xs font-semibold'
                    : 'text-[var(--app-text-secondary)] hover:text-[var(--app-text)]'
                }`}
                title="按「设备状态」动态聚合分类卡片组"
              >
                <Activity className="w-3.5 h-3.5" />
                <span>按状态分类</span>
              </button>

              <button
                type="button"
                onClick={() => onChangeViewMode('group_by_department')}
                className={`px-2.5 py-1 rounded-lg text-[0.75rem] font-medium flex items-center gap-1 transition cursor-pointer whitespace-nowrap ${
                  viewMode === 'group_by_department'
                    ? 'bg-[var(--app-surface)] text-[var(--app-accent)] shadow-2xs font-semibold'
                    : 'text-[var(--app-text-secondary)] hover:text-[var(--app-text)]'
                }`}
                title="按「所属科室」自动分类聚合并分栏展示"
              >
                <Building2 className="w-3.5 h-3.5" />
                <span>按科室分类</span>
              </button>

              <button
                type="button"
                onClick={() => onChangeViewMode('card_grid')}
                className={`px-2.5 py-1 rounded-lg text-[0.75rem] font-medium flex items-center gap-1 transition cursor-pointer whitespace-nowrap ${
                  viewMode === 'card_grid'
                    ? 'bg-[var(--app-surface)] text-[var(--app-accent)] shadow-2xs font-semibold'
                    : 'text-[var(--app-text-secondary)] hover:text-[var(--app-text)]'
                }`}
                title="切换为大卡片平铺网格视图"
              >
                <LayoutGrid className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">卡片</span>
              </button>

              <button
                type="button"
                onClick={() => onChangeViewMode('photo_stream')}
                className={`px-2.5 py-1 rounded-lg text-[0.75rem] font-medium flex items-center gap-1 transition cursor-pointer whitespace-nowrap ${
                  viewMode === 'photo_stream'
                    ? 'bg-[var(--app-surface)] text-[var(--app-accent)] shadow-2xs font-semibold'
                    : 'text-[var(--app-text-secondary)] hover:text-[var(--app-text)]'
                }`}
                title="切换为实物照片流画廊视图"
              >
                <Images className="w-3.5 h-3.5" />
                <span className="hidden md:inline">图库</span>
              </button>
            </div>
          </div>
        )}
      </div>

      {/* 视图内容区按模式动态渲染 */}
      {viewMode === 'group_by_status' || viewMode === 'group_by_department' ? (
        <EquipmentGroupedCardDeck
          equipmentList={equipmentList}
          filteredEquipment={filteredEquipment}
          groupBy={viewMode === 'group_by_department' ? 'department' : 'status'}
          onChangeGroupBy={(newGroup) => {
            if (onChangeViewMode) {
              onChangeViewMode(newGroup === 'department' ? 'group_by_department' : 'group_by_status');
            }
          }}
          selectedIds={selectedIds}
          onToggleSelectRow={onToggleSelectRow}
          onBackToTable={() => onChangeViewMode && onChangeViewMode('compact_table')}
          onViewDetails={onViewDetails}
          onAddRepairForDevice={onAddRepairForDevice}
          onChangeStatusForDevice={onChangeStatusForDevice}
          onEditDevice={onEditDevice}
          onDeleteDevice={onDeleteDevice}
          onAiDiagnoseDevice={onAiDiagnoseDevice}
          onOpenAiDimensionModal={onOpenAiDimensionModal}
          onViewDepartmentDetails={onViewDepartmentDetails}
          onViewAgencyTransactions={onViewAgencyTransactions}
          onBorrowEquipment={onBorrowEquipment}
          onReturnEquipment={onReturnEquipment}
          onNavigateToInspection={onNavigateToInspection}
          onOpenOverdueFiling={onOpenOverdueFiling}
          onPrintQrLabel={onPrintQrLabel}
          onHealthScoreClick={(device) => setHealthModalDevice(device)}
          currentUser={currentUser}
        />
      ) : viewMode === 'card_grid' ? (
        <EquipmentCardGrid
          equipmentList={equipmentList}
          selectedIds={selectedIds}
          currentPage={currentPage}
          pageSize={pageSize}
          onToggleSelectRow={onToggleSelectRow}
          onViewDetails={onViewDetails}
          onAddRepairForDevice={onAddRepairForDevice}
          onChangeStatusForDevice={onChangeStatusForDevice}
          onEditDevice={onEditDevice}
          onDeleteDevice={onDeleteDevice}
          onAiDiagnoseDevice={onAiDiagnoseDevice}
          onOpenAiDimensionModal={onOpenAiDimensionModal}
          onViewDepartmentDetails={onViewDepartmentDetails}
          onViewAgencyTransactions={onViewAgencyTransactions}
          onBorrowEquipment={onBorrowEquipment}
          onReturnEquipment={onReturnEquipment}
          onNavigateToInspection={onNavigateToInspection}
          onOpenOverdueFiling={onOpenOverdueFiling}
          onPrintQrLabel={onPrintQrLabel}
          onHealthScoreClick={(device) => setHealthModalDevice(device)}
          currentUser={currentUser}
        />
      ) : viewMode === 'photo_stream' ? (
        <EquipmentPhotoStream
          equipmentList={equipmentList}
          selectedIds={selectedIds}
          currentPage={currentPage}
          pageSize={pageSize}
          onToggleSelectRow={onToggleSelectRow}
          onViewDetails={onViewDetails}
          onAddRepairForDevice={onAddRepairForDevice}
          onChangeStatusForDevice={onChangeStatusForDevice}
          onAiDiagnoseDevice={onAiDiagnoseDevice}
          onPrintQrLabel={onPrintQrLabel}
          onHealthScoreClick={(device) => setHealthModalDevice(device)}
          currentUser={currentUser}
        />
      ) : (
        /* Scrollable Container for Table */
        <div className="flex-1 min-h-0 overflow-auto relative panoramic-scrollbar pb-1">
          {equipmentList.length === 0 ? (
          <div className="p-16 text-center text-[var(--app-text-muted)] my-auto">
            <AlertCircle className="w-9 h-9 text-[var(--app-text-muted)]/40 mx-auto mb-2.5" strokeWidth={1.5} />
            <p className="text-[0.92rem] font-semibold text-[var(--app-text)]">未找到符合条件的设备记录</p>
            <p className="text-[0.76rem] text-[var(--app-text-muted)] mt-1">请尝试调整关键字、科室或运行状态筛选条件</p>
          </div>
        ) : (
          <table className="w-full text-left border-collapse min-w-max">
          {/* Apple 风格扁平磨砂吸顶表头（无纵向网格线、克制字色与微字距） */}
          <thead className="sticky top-0 bg-[var(--app-surface-subtle)]/95 backdrop-blur-md z-10 select-none">
            <tr className="text-[var(--app-text-muted)] text-[0.74rem] font-semibold tracking-[0.01em] border-b border-[var(--app-border)]">
              {/* Checkbox & 序号 */}
              <th className={`text-center font-semibold text-[var(--app-text-muted)] whitespace-nowrap ${density === 'compact' ? 'py-2.5 px-2.5' : 'py-3 px-3'}`} style={{ width: '68px', minWidth: '68px' }}>
                <div className="flex items-center justify-center gap-2 whitespace-nowrap">
                  <input
                    type="checkbox"
                    checked={isAllSelected}
                    onChange={onToggleSelectAll}
                    className="rounded border-[var(--app-border-strong)] accent-[var(--app-accent-solid)] cursor-pointer shrink-0"
                    title={isAllSelected ? "取消全选" : "全选当前页"}
                  />
                  {cols.indexNumber && <span className="text-[0.74rem] font-semibold">序号</span>}
                </div>
              </th>

              {/* 设备ID */}
              {cols.id && (
                <th
                  onClick={() => handleSortClick('id')}
                  className={`w-20 min-w-[78px] font-semibold cursor-pointer transition-colors group/th whitespace-nowrap ${density === 'compact' ? 'py-2.5 px-3.5' : 'py-3 px-4'}`}
                  title="按设备ID排序"
                >
                  <div className="flex items-center gap-0.5 whitespace-nowrap">
                    <span className="group-hover/th:text-[var(--app-text)] transition-colors">设备ID</span>
                    {renderSortIndicator('id')}
                  </div>
                </th>
              )}

              {/* Category Columns: Split 3 Columns OR Single Merged Column */}
              {splitCategories ? (
                <>
                  {cols.category && (
                    <th
                      onClick={() => handleSortClick('categoryNo')}
                      className={`min-w-[115px] font-semibold cursor-pointer transition-colors group/th whitespace-nowrap ${density === 'compact' ? 'py-2.5 px-3.5' : 'py-3 px-4'}`}
                      title="按大类编号排序"
                    >
                      <div className="flex items-center gap-0.5 whitespace-nowrap">
                        <span className="group-hover/th:text-[var(--app-text)] transition-colors">大类</span>
                        {renderSortIndicator('categoryNo')}
                      </div>
                    </th>
                  )}
                  {cols.level1Category && (
                    <th
                      onClick={() => handleSortClick('level1No')}
                      className={`min-w-[125px] font-semibold cursor-pointer transition-colors group/th whitespace-nowrap ${density === 'compact' ? 'py-2.5 px-3.5' : 'py-3 px-4'}`}
                      title="按一级分类编号排序"
                    >
                      <div className="flex items-center gap-0.5 whitespace-nowrap">
                        <span className="group-hover/th:text-[var(--app-text)] transition-colors">一级分类</span>
                        {renderSortIndicator('level1No')}
                      </div>
                    </th>
                  )}
                  {cols.level2Category && (
                    <th
                      onClick={() => handleSortClick('level2No')}
                      className={`min-w-[135px] font-semibold cursor-pointer transition-colors group/th whitespace-nowrap ${density === 'compact' ? 'py-2.5 px-3.5' : 'py-3 px-4'}`}
                      title="按二级分类编号排序"
                    >
                      <div className="flex items-center gap-0.5 whitespace-nowrap">
                        <span className="group-hover/th:text-[var(--app-text)] transition-colors">二级分类</span>
                        {renderSortIndicator('level2No')}
                      </div>
                    </th>
                  )}
                </>
              ) : (
                (cols.category || cols.level1Category || cols.level2Category) && (
                  <th
                    onClick={() => handleSortClick('categoryNo')}
                    className={`font-semibold min-w-[170px] cursor-pointer transition-colors group/th whitespace-nowrap ${density === 'compact' ? 'py-2.5 px-3.5' : 'py-3 px-4'}`}
                    title="按大类编号排序"
                  >
                    <div className="flex items-center gap-0.5 whitespace-nowrap">
                      <span className="group-hover/th:text-[var(--app-text)] transition-colors">分类层级</span>
                      {renderSortIndicator('categoryNo')}
                    </div>
                  </th>
                )
              )}

              {/* 设备名称 / 型号 */}
              {cols.nameModel && (
                <th
                  onClick={() => handleSortClick('name')}
                  className={`min-w-[190px] font-semibold cursor-pointer transition-colors group/th whitespace-nowrap ${density === 'compact' ? 'py-2.5 px-3.5' : 'py-3 px-4'}`}
                  title="按设备名称排序"
                >
                  <div className="flex items-center gap-0.5 whitespace-nowrap">
                    <span className="group-hover/th:text-[var(--app-text)] transition-colors">设备名称 / 规格型号</span>
                    {renderSortIndicator('name')}
                  </div>
                </th>
              )}

              {/* 出厂编号 / 生产厂家 */}
              {(cols.sn || cols.manufacturer) && (
                <th
                  onClick={() => handleSortClick('sn')}
                  className={`min-w-[155px] font-semibold cursor-pointer transition-colors group/th whitespace-nowrap ${density === 'compact' ? 'py-2.5 px-3.5' : 'py-3 px-4'}`}
                  title="按出厂编号SN排序"
                >
                  <div className="flex items-center gap-0.5 whitespace-nowrap">
                    <span className="group-hover/th:text-[var(--app-text)] transition-colors">
                      {cols.sn && cols.manufacturer
                        ? '出厂编号 / 生产厂家'
                        : cols.sn
                        ? '出厂编号 (SN)'
                        : '生产厂家'}
                    </span>
                    {renderSortIndicator('sn')}
                  </div>
                </th>
              )}

              {/* 使用科室 / 存放位置 */}
              {(cols.department || cols.location) && (
                <th
                  onClick={() => handleSortClick('department')}
                  className={`min-w-[150px] font-semibold cursor-pointer transition-colors group/th whitespace-nowrap ${density === 'compact' ? 'py-2.5 px-3.5' : 'py-3 px-4'}`}
                  title="按使用科室排序"
                >
                  <div className="flex items-center gap-0.5 whitespace-nowrap">
                    <span className="group-hover/th:text-[var(--app-text)] transition-colors">
                      {cols.department && cols.location
                        ? '使用科室 / 存放位置'
                        : cols.department
                        ? '使用科室'
                        : '存放位置'}
                    </span>
                    {renderSortIndicator('department')}
                  </div>
                </th>
              )}

              {/* 使用场所 */}
              {cols.usageLocation && (
                <th
                  onClick={() => handleSortClick('usageLocation')}
                  className={`min-w-[130px] font-semibold cursor-pointer transition-colors group/th whitespace-nowrap ${density === 'compact' ? 'py-2.5 px-3.5' : 'py-3 px-4'}`}
                  title="按具体使用场所排序"
                >
                  <div className="flex items-center gap-0.5 whitespace-nowrap">
                    <span className="group-hover/th:text-[var(--app-text)] transition-colors">使用场所</span>
                    {renderSortIndicator('usageLocation')}
                  </div>
                </th>
              )}

              {/* 运行状态 */}
              {cols.status && (
                <th
                  onClick={() => handleSortClick('status')}
                  className={`w-28 min-w-[104px] text-center font-semibold cursor-pointer transition-colors group/th whitespace-nowrap ${density === 'compact' ? 'py-2.5 px-3' : 'py-3 px-3.5'}`}
                  title="按运行状态排序"
                >
                  <div className="flex items-center justify-center gap-0.5 whitespace-nowrap">
                    <span className="group-hover/th:text-[var(--app-text)] transition-colors">运行状态</span>
                    {renderSortIndicator('status')}
                  </div>
                </th>
              )}

              {/* 生产日期 / 设计寿命 */}
              {cols.manufactureDate && (
                <th
                  onClick={() => handleSortClick('manufactureDate')}
                  className={`min-w-[145px] font-semibold cursor-pointer transition-colors group/th whitespace-nowrap ${density === 'compact' ? 'py-2.5 px-3.5' : 'py-3 px-4'}`}
                  title="出厂生产日期与产品设计使用寿命（老龄化服役期）"
                >
                  <div className="flex items-center gap-1 whitespace-nowrap">
                    <span className="group-hover/th:text-[var(--app-text)] transition-colors">生产日期 / 寿命</span>
                    {renderSortIndicator('manufactureDate')}
                  </div>
                </th>
              )}

              {/* 投用时间 */}
              {cols.enableDate && (
                <th
                  onClick={() => handleSortClick('enableDate')}
                  className={`w-28 min-w-[105px] font-semibold cursor-pointer transition-colors group/th whitespace-nowrap ${density === 'compact' ? 'py-2.5 px-3.5' : 'py-3 px-4'}`}
                  title="按投用时间排序"
                >
                  <div className="flex items-center gap-0.5 whitespace-nowrap">
                    <span className="group-hover/th:text-[var(--app-text)] transition-colors">投用时间</span>
                    {renderSortIndicator('enableDate')}
                  </div>
                </th>
              )}

              {/* 法定计量 / 周期检定 */}
              {cols.calibration && (
                <th
                  className={`min-w-[165px] font-semibold whitespace-nowrap ${density === 'compact' ? 'py-2.5 px-3.5' : 'py-3 px-4'}`}
                  title="法定计量部门周期性强制检定与量值溯源证书效期"
                >
                  <div className="flex items-center gap-1 whitespace-nowrap">
                    <span>法定计量 / 检定</span>
                  </div>
                </th>
              )}

              {/* 购置金额 */}
              {cols.purchasePrice && (
                <th
                  onClick={() => handleSortClick('purchasePrice')}
                  className={`w-28 min-w-[105px] text-right font-semibold cursor-pointer transition-colors group/th whitespace-nowrap ${density === 'compact' ? 'py-2.5 px-3.5' : 'py-3 px-4'}`}
                  title="按购置金额排序"
                >
                  <div className="flex items-center justify-end gap-0.5 whitespace-nowrap">
                    <span className="group-hover/th:text-[var(--app-text)] transition-colors">购置金额</span>
                    {renderSortIndicator('purchasePrice')}
                  </div>
                </th>
              )}

              {/* 累计维保 / 支出费用 */}
              {cols.repairStats && (
                <th
                  onClick={() => handleSortClick('repairCost')}
                  className={`w-40 min-w-[155px] font-semibold cursor-pointer transition-colors group/th whitespace-nowrap ${density === 'compact' ? 'py-2.5 px-3.5' : 'py-3 px-4'}`}
                  title="点击按合计支出/维保费用排序"
                >
                  <div className="flex items-center gap-0.5 whitespace-nowrap">
                    <span className="group-hover/th:text-[var(--app-text)] transition-colors">累计维保 / 费用</span>
                    {renderSortIndicator('repairCost')}
                  </div>
                </th>
              )}

              {/* AI健康得分 */}
              {cols.healthScore && (
                <th className={`w-28 min-w-[100px] text-center font-semibold whitespace-nowrap ${density === 'compact' ? 'py-2.5 px-3' : 'py-3 px-3.5'}`}>
                  <span>健康得分</span>
                </th>
              )}

              {/* 保养节点 / 状态 */}
              {cols.maintenanceNode && (
                <th className={`min-w-[140px] font-semibold whitespace-nowrap ${density === 'compact' ? 'py-2.5 px-3.5' : 'py-3 px-4'}`}>
                  <span>保养节点 / 状态</span>
                </th>
              )}

              {/* 资产编号 */}
              {cols.assetNo && (
                <th
                  onClick={() => handleSortClick('assetNo')}
                  className={`min-w-[125px] font-semibold cursor-pointer transition-colors group/th whitespace-nowrap ${density === 'compact' ? 'py-2.5 px-3.5' : 'py-3 px-4'}`}
                  title="按资产编号排序"
                >
                  <div className="flex items-center gap-0.5 whitespace-nowrap">
                    <span className="group-hover/th:text-[var(--app-text)] transition-colors">资产编号</span>
                    {renderSortIndicator('assetNo')}
                  </div>
                </th>
              )}

              {/* 资产归属 */}
              {cols.assetOwnership && (
                <th
                  onClick={() => handleSortClick('assetOwnership')}
                  className={`min-w-[95px] font-semibold cursor-pointer transition-colors group/th whitespace-nowrap ${density === 'compact' ? 'py-2.5 px-3.5' : 'py-3 px-4'}`}
                  title="按资产归属排序"
                >
                  <div className="flex items-center gap-0.5 whitespace-nowrap">
                    <span className="group-hover/th:text-[var(--app-text)] transition-colors">资产归属</span>
                    {renderSortIndicator('assetOwnership')}
                  </div>
                </th>
              )}

              {/* code_id */}
              {cols.codeId && (
                <th
                  onClick={() => handleSortClick('codeId')}
                  className={`min-w-[115px] font-semibold cursor-pointer transition-colors group/th whitespace-nowrap ${density === 'compact' ? 'py-2.5 px-3.5' : 'py-3 px-4'}`}
                  title="按code_id追溯码排序"
                >
                  <div className="flex items-center gap-0.5 whitespace-nowrap">
                    <span className="group-hover/th:text-[var(--app-text)] transition-colors">code_id</span>
                    {renderSortIndicator('codeId')}
                  </div>
                </th>
              )}
            </tr>
          </thead>
          <tbody className="divide-y divide-[var(--app-border-subtle)] text-[0.8rem] text-[var(--app-text)] leading-relaxed">
            {equipmentList.map((item, index) => {
              const isSelected = selectedIds.includes(item.id);
              const rowNum = (currentPage - 1) * pageSize + index + 1;
              const vInfo = getEquipmentValidityInfo(item);

              return (
                <tr
                  key={item.id}
                  onClick={(e) => handleRowClick(e, item)}
                  onDoubleClick={(e) => handleRowDoubleClick(e, item)}
                  onContextMenu={(e) => handleRowContextMenu(e, item)}
                  title="单击行查看设备详情与科室报修跟踪（右键或双击展开快捷菜单）"
                  className={`group transition-colors cursor-pointer select-none ${
                    isSelected
                      ? 'bg-[var(--app-accent-soft)]'
                      : vInfo.riskLevel === 'high'
                      ? 'bg-rose-500/[0.04] hover:bg-rose-500/[0.08]'
                      : vInfo.riskLevel === 'medium'
                      ? 'bg-amber-500/[0.03] hover:bg-amber-500/[0.07]'
                      : 'hover:bg-[var(--app-surface-hover)]'
                  }`}
                >
                  <td className={`text-center align-middle ${density === 'compact' ? 'py-2.5 px-2.5' : 'py-3.5 px-3'}`} style={{ width: '68px', minWidth: '68px' }}>
                    <div className="flex items-center justify-center gap-2 whitespace-nowrap">
                      <input
                        type="checkbox"
                        checked={isSelected}
                        onChange={() => onToggleSelectRow(item.id)}
                        className="rounded border-[var(--app-border-strong)] accent-[var(--app-accent-solid)] cursor-pointer shrink-0"
                      />
                      {cols.indexNumber && (
                        <span className="font-mono tabular-nums font-medium text-[var(--app-text-muted)] text-[0.76rem] shrink-0 select-none">
                          {rowNum}
                        </span>
                      )}
                    </div>
                  </td>
                  {cols.id && (
                    <td className={`${cellPyClass} font-mono tabular-nums text-[0.78rem] w-20 min-w-[78px] whitespace-nowrap`}>
                      <div className="flex items-center gap-1 group/copy">
                        <span className="text-[var(--app-text-secondary)] font-medium">{item.id}</span>
                        <button
                          type="button"
                          onClick={() => handleCopyText(item.id, `id-${item.id}`)}
                          className="opacity-0 group-hover/copy:opacity-100 text-[var(--app-text-muted)] hover:text-[var(--app-accent)] transition cursor-pointer p-0.5 rounded"
                          title="复制设备ID"
                        >
                          {copiedId === `id-${item.id}` ? (
                            <Check className="w-3 h-3 text-emerald-500" />
                          ) : (
                            <Copy className="w-3 h-3" />
                          )}
                        </button>
                      </div>
                    </td>
                  )}

                  {/* Category Cells: Split 3 Columns OR Merged 1 Column */}
                  {splitCategories ? (
                    <>
                      {/* Column 1: 大类 */}
                      {cols.category && (() => {
                        const catInfo = resolveMainCategory(item.categoryNo, item.category, `${item.name || ''} ${item.level2Category || ''} ${item.level1Category || ''}`);
                        return (
                          <td className={cellPyClass}>
                            <div className="flex items-center gap-1.5">
                              <span className="font-mono tabular-nums text-[0.72rem] text-[var(--app-text-muted)] shrink-0">
                                {catInfo.code}
                              </span>
                              <span className="truncate max-w-[140px] font-medium text-[var(--app-text)] text-[0.8rem]" title={catInfo.name}>
                                {catInfo.name}
                              </span>
                            </div>
                          </td>
                        );
                      })()}
                      {/* Column 2: 一级分类 */}
                      {cols.level1Category && (() => {
                        const l1Info = resolveLevel1Category(item.level1No, item.level1Category, item.categoryNo);
                        return (
                          <td className={cellPyClass}>
                            <div className="flex items-center gap-1.5">
                              <span className="font-mono tabular-nums text-[0.72rem] text-[var(--app-text-muted)] shrink-0">
                                {l1Info.code}
                              </span>
                              <span className="truncate max-w-[140px] text-[var(--app-text-secondary)] text-[0.78rem]" title={l1Info.name}>
                                {l1Info.name}
                              </span>
                            </div>
                          </td>
                        );
                      })()}
                      {/* Column 3: 二级分类 */}
                      {cols.level2Category && (() => {
                        const l2Info = resolveLevel2Category(item.level2No, item.level2Category, item.level1No);
                        return (
                          <td className={cellPyClass}>
                            <div className="flex items-center gap-1.5">
                              <span className="font-mono tabular-nums text-[0.72rem] text-[var(--app-text-muted)] shrink-0">
                                {l2Info.code}
                              </span>
                              <span className="truncate max-w-[150px] text-[var(--app-text-secondary)] text-[0.78rem]" title={l2Info.name}>
                                {l2Info.name}
                              </span>
                            </div>
                          </td>
                        );
                      })()}
                    </>
                  ) : (
                    (cols.category || cols.level1Category || cols.level2Category) && (
                      <td className={cellPyClass}>
                        <div className="flex flex-col gap-0.5 max-w-[270px]">
                          {/* Level 1: 大类 */}
                          {cols.category && (() => {
                            const catInfo = resolveMainCategory(item.categoryNo, item.category, `${item.name || ''} ${item.level2Category || ''} ${item.level1Category || ''}`);
                            return (
                              <div className="flex items-center gap-1.5">
                                <span className="font-mono tabular-nums text-[0.7rem] text-[var(--app-text-muted)] shrink-0">
                                  {catInfo.code}
                                </span>
                                <span className="truncate font-medium text-[var(--app-text)] text-[0.8rem]" title={catInfo.name}>
                                  {catInfo.name}
                                </span>
                              </div>
                            );
                          })()}

                          {/* Level 2: 一级分类 */}
                          {cols.level1Category && (() => {
                            const l1Info = resolveLevel1Category(item.level1No, item.level1Category, item.categoryNo);
                            return (
                              <div className="flex items-center gap-1.5 pl-2 border-l border-[var(--app-border)]">
                                <span className="font-mono tabular-nums text-[0.68rem] text-[var(--app-text-muted)] shrink-0">
                                  {l1Info.code}
                                </span>
                                <span className="truncate text-[var(--app-text-secondary)] text-[0.75rem]" title={item.level1Category}>
                                  {l1Info.name}
                                </span>
                              </div>
                            );
                          })()}

                          {/* Level 3: 二级分类 */}
                          {cols.level2Category && (() => {
                            const l2Info = resolveLevel2Category(item.level2No, item.level2Category, item.level1No);
                            return (
                              <div className="flex items-center gap-1.5 pl-2 border-l border-[var(--app-border)]">
                                <span className="font-mono tabular-nums text-[0.68rem] text-[var(--app-text-muted)] shrink-0">
                                  {l2Info.code}
                                </span>
                                <span className="truncate text-[var(--app-text-muted)] text-[0.74rem]" title={item.level2Category}>
                                  {l2Info.name}
                                </span>
                              </div>
                            );
                          })()}
                        </div>
                      </td>
                    )
                  )}

                  {cols.nameModel && (
                    <td className={cellPyClass}>
                      <div className="flex flex-col gap-0.5">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span
                            onClick={() => onViewDetails(item)}
                            className="font-semibold text-[var(--app-text)] text-[0.86rem] tracking-[-0.01em] hover:text-[var(--app-accent)] transition-colors cursor-pointer leading-snug"
                            title="点击查看详情"
                          >
                            {item.name}
                          </span>
                          {item.internalNo && (
                            <span
                              className="text-[0.73rem] font-mono tabular-nums text-[var(--app-text-muted)] shrink-0"
                              title={`科室内部编号: ${item.internalNo} (临床科室日常区分及报修呼叫)`}
                            >
                              #{item.internalNo}
                            </span>
                          )}
                          {isNonMedicalSpecialEquipment(item) && (
                            <span
                              className="inline-flex items-center gap-0.5 text-[0.7rem] font-medium text-teal-700 dark:text-teal-400 shrink-0"
                              title={item.specialTag || '非医特殊设备（独立建档与豁免医疗强检）'}
                            >
                              <Wind className="w-3 h-3" />
                              <span>非医</span>
                            </span>
                          )}
                        </div>
                        <div className="flex items-center gap-2.5 flex-wrap">
                          <span className="text-[0.75rem] text-[var(--app-text-muted)] font-mono tracking-tight">
                            {item.model || '-'}
                          </span>
                          {/* 静默悬停显形行内微操作（平时无彩虹色块干扰，悬停行自然浮现） */}
                          <div className={`inline-flex items-center gap-2 transition-opacity duration-150 ${
                            item.status === '故障待修' ? 'opacity-100' : 'opacity-0 group-hover:opacity-100 focus-within:opacity-100'
                          }`}>
                            {isNonMedicalSpecialEquipment(item) && onOpenLaminarScan && (
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  onOpenLaminarScan(item);
                                }}
                                className="text-[0.72rem] font-medium text-teal-700 dark:text-teal-400 hover:underline inline-flex items-center gap-0.5 cursor-pointer"
                                title="扫码登记初/中/高过滤器更换并拍照存证"
                              >
                                <Camera className="w-3 h-3" />
                                <span>换网</span>
                              </button>
                            )}
                            {onOpenAiDimensionModal && (
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  onOpenAiDimensionModal(item);
                                }}
                                className="text-[0.72rem] font-medium text-[var(--app-accent)] hover:underline inline-flex items-center gap-0.5 cursor-pointer"
                                title="点击启动该设备的 AI 多维交互式深度研判"
                              >
                                <Sparkles className="w-3 h-3" />
                                <span>研判</span>
                              </button>
                            )}
                            {onOpenTroubleshootModal && (
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  onOpenTroubleshootModal(item);
                                }}
                                className={`text-[0.72rem] font-medium hover:underline inline-flex items-center gap-0.5 cursor-pointer ${
                                  item.status === '故障待修'
                                    ? 'text-rose-600 dark:text-rose-400'
                                    : 'text-[var(--app-text-secondary)] hover:text-[var(--app-accent)]'
                                }`}
                                title="启动医工大模型故障树深度排查与维保建议"
                              >
                                <Bot className="w-3 h-3" />
                                <span>{item.status === '故障待修' ? 'AI排障' : '诊断'}</span>
                              </button>
                            )}
                          </div>
                        </div>
                      </div>
                    </td>
                  )}
                  {(cols.sn || cols.manufacturer) && (
                    <td className={cellPyClass}>
                      <div className="flex flex-col gap-0.5 max-w-[205px]">
                        {cols.sn && (
                          <div className="flex items-center gap-1 group/sn">
                            <span className="font-mono tabular-nums font-medium text-[var(--app-text)] text-[0.78rem] truncate" title={item.sn}>{item.sn || '-'}</span>
                            {item.sn && (
                              <button
                                type="button"
                                onClick={() => handleCopyText(item.sn, `sn-${item.id}`)}
                                className="opacity-0 group-hover/sn:opacity-100 text-[var(--app-text-muted)] hover:text-[var(--app-accent)] transition cursor-pointer p-0.5 rounded"
                                title="复制出厂SN编号"
                              >
                                {copiedId === `sn-${item.id}` ? (
                                  <Check className="w-3 h-3 text-emerald-500" />
                                ) : (
                                  <Copy className="w-3 h-3" />
                                )}
                              </button>
                            )}
                          </div>
                        )}
                        {cols.manufacturer && (
                          item.manufacturer && item.manufacturer !== '-' ? (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                if (onViewAgencyTransactions) {
                                  onViewAgencyTransactions(item.manufacturer, item);
                                }
                              }}
                              className="text-[0.75rem] text-[var(--app-text-secondary)] hover:text-[var(--app-accent)] truncate text-left hover:underline cursor-pointer transition-colors"
                              title={`点击查看生产厂家【${item.manufacturer}】的往来档案与资质`}
                            >
                              {item.manufacturer}
                            </button>
                          ) : (
                            <span className="text-[0.75rem] text-[var(--app-text-muted)] truncate" title={item.manufacturer}>{item.manufacturer || '-'}</span>
                          )
                        )}
                      </div>
                    </td>
                  )}
                  {(cols.department || cols.location) && (
                    <td className={cellPyClass}>
                      {(() => {
                        const ownerDept = item.ownerDepartment || item.department;
                        const deptMaster = getDepartmentMasterInfo(ownerDept);
                        const building = (item.building && item.building.trim() !== '') ? item.building : deptMaster.building;
                        const floor = (item.floor && item.floor.trim() !== '') ? item.floor : deptMaster.floor;
                        const activeLoan = item.currentLoan && item.currentLoan.loanStatus !== 'returned' ? item.currentLoan : null;
                        const loanProgress = activeLoan ? computeLoanTimeProgress(activeLoan.borrowTime, activeLoan.expectedReturnTime) : null;

                        return (
                          <div className="flex flex-col gap-0.5">
                            {cols.department && (
                              <div className="flex items-center gap-2 flex-wrap">
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    onViewDepartmentDetails?.(ownerDept);
                                  }}
                                  className="font-medium text-[var(--app-text)] hover:text-[var(--app-accent)] hover:underline text-[0.82rem] text-left cursor-pointer transition-colors truncate max-w-full"
                                  title={`点击查看产权科室【${ownerDept}】全景档案与在账设备`}
                                >
                                  {ownerDept}
                                </button>

                                {!activeLoan && onBorrowEquipment && (
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      onBorrowEquipment(item);
                                    }}
                                    className="opacity-0 group-hover:opacity-100 focus:opacity-100 text-[0.72rem] font-medium text-[var(--app-text-muted)] hover:text-[var(--app-accent)] transition inline-flex items-center gap-0.5 cursor-pointer"
                                    title="登记跨科室借出/调配"
                                  >
                                    <ArrowRightLeft className="w-3 h-3" />
                                    <span>借出</span>
                                  </button>
                                )}
                              </div>
                            )}

                            {/* 跨科借用状态卡片（柔和半透明玻璃质感） */}
                            {activeLoan && loanProgress ? (
                              <div
                                onClick={(e) => {
                                  e.stopPropagation();
                                  onViewDetails(item);
                                }}
                                className={`mt-1 p-2 rounded-xl border text-[0.74rem] flex flex-col gap-1 transition cursor-pointer ${
                                  loanProgress.isOverdue
                                    ? 'bg-rose-500/[0.06] border-rose-500/25 text-rose-700 dark:text-rose-300'
                                    : loanProgress.colorTheme === 'approaching'
                                    ? 'bg-amber-500/[0.06] border-amber-500/25 text-amber-800 dark:text-amber-300'
                                    : 'bg-[var(--app-accent-soft)] border-[var(--app-accent-border)] text-[var(--app-text)]'
                                }`}
                                title={`【跨科借用中】\n借入科室: ${activeLoan.borrowingDepartment}\n经手人: ${activeLoan.borrowerName}\n借出时间: ${activeLoan.borrowTime}\n预计归还: ${activeLoan.expectedReturnTime}\n时效分析: ${loanProgress.countdownLabel}\n事由: ${activeLoan.borrowReason || '临床应急抢救支撑'}`}
                              >
                                <div className="flex items-center justify-between gap-1.5 flex-wrap font-medium">
                                  <div className="flex items-center gap-1 truncate">
                                    <ArrowRightLeft className="w-3 h-3 shrink-0 opacity-75" />
                                    <span className="truncate">借至 {activeLoan.borrowingDepartment}</span>
                                  </div>
                                  <LoanCountdownBadge loan={activeLoan} variant="badge" className="font-semibold" />
                                </div>

                                <div className="flex items-center justify-between gap-1.5 text-[0.7rem] text-[var(--app-text-muted)] pt-1 border-t border-[var(--app-border-subtle)]">
                                  <span className="font-mono tabular-nums truncate">
                                    预还 {activeLoan.expectedReturnTime ? activeLoan.expectedReturnTime.slice(5, 10) : '-'} · {loanProgress.rawPercent}%
                                  </span>
                                  {onReturnEquipment && (
                                    <button
                                      type="button"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        onReturnEquipment(item);
                                      }}
                                      className="text-emerald-600 dark:text-emerald-400 hover:underline font-semibold inline-flex items-center gap-0.5 cursor-pointer shrink-0"
                                      title="办理设备归还验收"
                                    >
                                      <RotateCcw className="w-2.5 h-2.5" />
                                      <span>归还</span>
                                    </button>
                                  )}
                                </div>
                              </div>
                            ) : (
                              cols.location && (
                                <div className="text-[0.74rem] text-[var(--app-text-muted)] flex items-center gap-1.5 flex-wrap">
                                  <span>{building || '1号楼 综合楼'}</span>
                                  {floor && (
                                    <>
                                      <span className="opacity-40">·</span>
                                      <span className="font-mono tabular-nums">{floor}F</span>
                                    </>
                                  )}
                                </div>
                              )
                            )}
                          </div>
                        );
                      })()}
                    </td>
                  )}
                  {cols.usageLocation && (
                    <td className={cellPyClass}>
                      <span className="text-[0.78rem] text-[var(--app-text-secondary)] max-w-[170px] truncate block" title={item.usageLocation || item.location}>
                        {item.usageLocation || item.location || '-'}
                      </span>
                    </td>
                  )}
                  {cols.status && (
                    <td className={`${cellPyClass} text-center`}>{renderStatusBadge(item.status, item)}</td>
                  )}
                  {cols.manufactureDate && (
                    <td className={cellPyClass}>
                      <div className="flex flex-col gap-0.5" title={vInfo.riskDescription}>
                        <div className="flex items-center gap-1.5 font-mono tabular-nums text-[0.78rem]">
                          <span className="text-[var(--app-text)] font-medium">{item.manufactureDate || '-'}</span>
                          {item.productValidity ? (
                            <span className="text-[var(--app-text-muted)] text-[0.72rem]" title={`厂家设计寿命: ${item.productValidity}年`}>
                              {item.productValidity}年
                            </span>
                          ) : null}
                        </div>

                        {vInfo.dualBadge ? (
                          <div className="flex flex-col gap-0.5 w-fit">
                            <div className="flex items-center gap-1.5 text-[0.72rem] font-medium flex-wrap">
                              <span className="text-amber-700 dark:text-amber-400">{vInfo.dualBadge.overdueText}</span>
                              <span className="text-[var(--app-border-strong)]">·</span>
                              <span className="text-emerald-600 dark:text-emerald-400 inline-flex items-center gap-0.5">
                                <ShieldCheck className="w-3 h-3 shrink-0" />
                                <span>{vInfo.dualBadge.complianceText}</span>
                              </span>
                            </div>
                            <div className="flex items-center gap-2 text-[0.7rem] text-[var(--app-text-muted)]">
                              <span className="font-mono tabular-nums">备案 {vInfo.dualBadge.filingNo}</span>
                              {onPrintQrLabel && (
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    onPrintQrLabel(item);
                                  }}
                                  className="text-emerald-600 dark:text-emerald-400 hover:underline font-medium cursor-pointer inline-flex items-center gap-0.5"
                                  title="打印该超期设备的专属绿色特许准用合格标签贴"
                                >
                                  <Printer className="w-2.5 h-2.5" />
                                  <span>准用贴</span>
                                </button>
                              )}
                              {onOpenOverdueFiling && (
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    onOpenOverdueFiling(item);
                                  }}
                                  className="text-[var(--app-accent)] hover:underline font-medium cursor-pointer"
                                  title="查看/更新超期设备特许准用备案凭证与稳定性测试报告"
                                >
                                  备案
                                </button>
                              )}
                            </div>
                          </div>
                        ) : vInfo.riskLevel === 'high' ? (
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="inline-flex items-center gap-1 text-[0.74rem] font-medium text-amber-700 dark:text-amber-400">
                              <span className="w-[5px] h-[5px] rounded-full bg-amber-500 shrink-0" />
                              <span>超龄 +{vInfo.yearsPast}年</span>
                            </span>
                            {onOpenOverdueFiling && allowStatus && (
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  onOpenOverdueFiling(item);
                                }}
                                className="opacity-0 group-hover:opacity-100 focus:opacity-100 text-[0.72rem] text-[var(--app-accent)] hover:underline font-medium cursor-pointer transition-opacity"
                                title="该设备已达到或超出设计使用寿命，点击发起整修与稳定性合格备案准用"
                              >
                                办理备案
                              </button>
                            )}
                          </div>
                        ) : vInfo.riskLevel === 'medium' ? (
                          <span className="inline-flex items-center gap-1 text-[0.74rem] font-medium text-amber-600 dark:text-amber-400">
                            <span className="w-[5px] h-[5px] rounded-full bg-amber-400 shrink-0" />
                            <span>临期 剩{vInfo.daysRemaining}天</span>
                          </span>
                        ) : vInfo.riskLevel === 'low' ? (
                          <span className="inline-flex items-center gap-1 text-[0.74rem] text-[var(--app-text-muted)]">
                            <span className="w-[5px] h-[5px] rounded-full bg-emerald-500/80 shrink-0" />
                            <span>服役正常</span>
                          </span>
                        ) : (
                          <span className="text-[0.74rem] text-[var(--app-text-muted)]">未登记年限</span>
                        )}
                      </div>
                    </td>
                  )}
                  {cols.enableDate && (
                    <td className={cellPyClass}>
                      <span className="font-mono tabular-nums text-[0.78rem] text-[var(--app-text-secondary)]">
                        {item.enableDate || '-'}
                      </span>
                    </td>
                  )}
                  {cols.calibration && (
                    <td className={cellPyClass}>
                      {(() => {
                        const calInfo = getEquipmentCalibrationInfo(item);
                        const calToneClass = calInfo.statusLabel.includes('超期') || calInfo.statusLabel.includes('过期')
                          ? 'text-rose-600 dark:text-rose-400'
                          : calInfo.statusLabel.includes('临期') || calInfo.statusLabel.includes('待检')
                          ? 'text-amber-700 dark:text-amber-400'
                          : calInfo.statusLabel.includes('免检') || calInfo.statusLabel.includes('无需')
                          ? 'text-[var(--app-text-muted)]'
                          : 'text-emerald-700 dark:text-emerald-400';
                        const calDotClass = calInfo.statusLabel.includes('超期') || calInfo.statusLabel.includes('过期')
                          ? 'bg-rose-500'
                          : calInfo.statusLabel.includes('临期') || calInfo.statusLabel.includes('待检')
                          ? 'bg-amber-500'
                          : calInfo.statusLabel.includes('免检') || calInfo.statusLabel.includes('无需')
                          ? 'bg-slate-400/70'
                          : 'bg-emerald-500';
                        return (
                          <div className="flex flex-col gap-0.5 max-w-[215px]" title={calInfo.description}>
                            <div className="flex items-center gap-2 whitespace-nowrap">
                              <span className={`inline-flex items-center gap-1.5 text-[0.76rem] font-medium shrink-0 ${calToneClass}`}>
                                <span className={`w-[5px] h-[5px] rounded-full shrink-0 ${calDotClass}`} />
                                <span>{calInfo.statusLabel}</span>
                              </span>
                              {calInfo.isMandatory && calInfo.nextDate !== '-' && (
                                <span className="text-[0.75rem] font-mono tabular-nums text-[var(--app-text-secondary)] shrink-0" title={`下次强检定标到期日: ${calInfo.nextDate}`}>
                                  {calInfo.nextDate}
                                </span>
                              )}
                            </div>
                            {calInfo.agency && calInfo.agency !== '-' && calInfo.agency !== '免检' ? (
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  onViewAgencyTransactions?.(calInfo.agency, item);
                                }}
                                className="text-[0.73rem] text-[var(--app-text-muted)] hover:text-[var(--app-accent)] hover:underline transition truncate text-left cursor-pointer w-fit max-w-full"
                                title={`点击查看与【${calInfo.agency}】的往来业务档案与设备明细`}
                              >
                                {calInfo.agency}
                              </button>
                            ) : calInfo.agency && calInfo.agency !== '-' ? (
                              <span className="text-[0.73rem] text-[var(--app-text-muted)] truncate">{calInfo.agency}</span>
                            ) : null}
                          </div>
                        );
                      })()}
                    </td>
                  )}
                  {cols.purchasePrice && (
                    <td className={`${cellPyClass} text-right`}>
                      <span className="text-[var(--app-text)] font-mono tabular-nums font-semibold text-[0.82rem] notranslate" translate="no">
                        ¥{((item.purchasePrice || 85000)).toLocaleString()}
                      </span>
                    </td>
                  )}

                  {/* 累计维修与费用及预算预警标记 */}
                  {cols.repairStats && (() => {
                    const count = item.repairRecords?.length || item.repairCount || 0;
                    const cost = item.repairRecords?.reduce((sum, r) => sum + (r.cost || 0), 0) || 0;
                    const budgetProfile = calculateEquipmentBudgetProfile(item);
                    return (
                      <td className={`${cellPyClass} min-w-[160px]`}>
                        <div className="flex flex-col gap-0.5 whitespace-nowrap">
                          <div className="flex items-center justify-between gap-2">
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                onViewDetails(item, 'repairs');
                              }}
                              className="font-medium text-[var(--app-text)] text-[0.8rem] font-mono tabular-nums hover:text-[var(--app-accent)] transition-colors cursor-pointer text-left"
                              title="点击穿透查看科室报修跟踪、外协协同进度及验收复核"
                            >
                              {count} 次
                            </button>
                            <span className="font-mono tabular-nums text-[0.76rem] text-[var(--app-text-secondary)] notranslate" translate="no">
                              ¥{cost.toLocaleString()}
                            </span>
                          </div>

                          {/* 外协协同进度与临床复核快捷通道（无边框蓝字链接） */}
                          {(item.status === '故障待修' || count > 0) && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                onViewDetails(item, 'repairs');
                              }}
                              className={`inline-flex items-center gap-1 text-[0.72rem] font-medium hover:underline w-fit transition cursor-pointer ${
                                item.status === '故障待修'
                                  ? 'text-rose-600 dark:text-rose-400'
                                  : 'text-[var(--app-accent)]'
                              }`}
                              title="点击即刻查询外协单位维保协同进度、阶段反馈与临床验收选项"
                            >
                              <span>外协协同 · 验收复核</span>
                            </button>
                          )}

                          {/* 预算上限预警（克制无框语义点） */}
                          {budgetProfile.warningLevel === 'exceeded' && (
                            <span
                              className="inline-flex items-center gap-1 text-[0.72rem] font-medium text-rose-600 dark:text-rose-400 w-fit"
                              title={`预算执行率 ${budgetProfile.budgetExecutionRate}%: 已触及原值40%维保预算上限(￥${budgetProfile.maintenanceBudgetCeiling.toLocaleString()})，累计维保￥${budgetProfile.totalMaintenanceCost.toLocaleString()}，折旧进度 ${budgetProfile.depreciationProgressRate}%`}
                            >
                              <span className="w-[5px] h-[5px] rounded-full bg-rose-500 shrink-0" />
                              <span>超预算 {budgetProfile.budgetExecutionRate}%</span>
                            </span>
                          )}
                          {budgetProfile.warningLevel === 'approaching' && (
                            <span
                              className="inline-flex items-center gap-1 text-[0.72rem] font-medium text-amber-700 dark:text-amber-400 w-fit"
                              title={`预算执行率 ${budgetProfile.budgetExecutionRate}%: 即将触及维保预算上限(已消耗￥${budgetProfile.totalMaintenanceCost.toLocaleString()}/上限￥${budgetProfile.maintenanceBudgetCeiling.toLocaleString()})，折旧进度 ${budgetProfile.depreciationProgressRate}%`}
                            >
                              <span className="w-[5px] h-[5px] rounded-full bg-amber-500 shrink-0" />
                              <span>近上限 {budgetProfile.budgetExecutionRate}%</span>
                            </span>
                          )}
                        </div>
                      </td>
                    );
                  })()}

                  {/* AI健康评估得分（Apple Health 风格纯数字与圆点，零多余边框与emoji） */}
                  {cols.healthScore && (() => {
                    const hInfo = getEquipmentHealthScore(item);
                    const scoreDotColor =
                      hInfo.score >= 85
                        ? 'bg-emerald-500'
                        : hInfo.score >= 70
                        ? 'bg-amber-500'
                        : 'bg-rose-500';
                    const scoreTextColor =
                      hInfo.score >= 85
                        ? 'text-[var(--app-text)]'
                        : hInfo.score >= 70
                        ? 'text-amber-700 dark:text-amber-400'
                        : 'text-rose-600 dark:text-rose-400';
                    return (
                      <td className={`${cellPyClass} text-center`}>
                        <button
                          type="button"
                          className="inline-flex flex-col items-center gap-0.5 cursor-pointer group/score"
                          onClick={(e) => {
                            e.stopPropagation();
                            setHealthModalDevice(item);
                          }}
                          title={`点击查看“${item.name}”的健康得分 (${hInfo.score}分) 扣分归因明细`}
                        >
                          <span className={`inline-flex items-center gap-1.5 font-mono tabular-nums text-[0.84rem] font-semibold group-hover/score:text-[var(--app-accent)] transition-colors ${scoreTextColor}`}>
                            <span className={`w-[6px] h-[6px] rounded-full shrink-0 ${scoreDotColor}`} />
                            <span>{hInfo.score}</span>
                            <span className="text-[0.7rem] font-sans font-normal text-[var(--app-text-muted)]">{hInfo.label}</span>
                          </span>
                          <span className="text-[0.68rem] text-[var(--app-accent)] opacity-0 group-hover/score:opacity-100 transition-opacity whitespace-nowrap">
                            扣分明细
                          </span>
                        </button>
                      </td>
                    );
                  })()}

                  {/* 保养节点与状态（层流机组展示初/中/高三级滤网倒计时） */}
                  {cols.maintenanceNode && (() => {
                    const laminarSummary = getOverallLaminarFilterSummary(item);
                    if (laminarSummary) {
                      return (
                        <td
                          className={cellPyClass}
                          onClick={(e) => {
                            e.stopPropagation();
                            onViewDetails(item, 'laminar_filters');
                          }}
                        >
                          <div className="flex flex-col gap-0.5 min-w-[175px]">
                            <div className="flex items-center gap-1.5 flex-wrap font-mono tabular-nums text-[0.74rem]">
                              {laminarSummary.stages.map((st, idx) => {
                                const shortLabel = st.stage === 'coarse' ? '初G4' : st.stage === 'medium' ? '中F8' : '高HEPA';
                                const dayLabel =
                                  st.daysRemaining < 0
                                    ? `超${Math.abs(st.daysRemaining)}d`
                                    : st.daysRemaining === 0
                                    ? '今日'
                                    : `剩${st.daysRemaining}d`;
                                return (
                                  <React.Fragment key={st.stage}>
                                    {idx > 0 && <span className="text-[var(--app-border-strong)]">·</span>}
                                    <span
                                      className={
                                        st.status === 'overdue'
                                          ? 'text-rose-600 dark:text-rose-400 font-semibold'
                                          : st.status === 'due_soon'
                                          ? 'text-amber-700 dark:text-amber-400 font-semibold'
                                          : 'text-[var(--app-text-secondary)]'
                                      }
                                      title={`${st.stageLabel} (${st.gradeCode}): 下次到期 ${st.nextDueDate}`}
                                    >
                                      {shortLabel} {dayLabel}
                                    </span>
                                  </React.Fragment>
                                );
                              })}
                            </div>
                            <div className="flex items-center justify-between gap-2 text-[0.72rem] font-mono tabular-nums text-[var(--app-text-muted)]">
                              <span>最近换网 {item.lastMaintenanceDate || '-'}</span>
                              <span className="text-[var(--app-accent)] font-sans font-medium hover:underline">详情</span>
                            </div>
                          </div>
                        </td>
                      );
                    }

                    const mNode = getEquipmentMaintenanceNode(item);
                    const pmTone = mNode.statusTag.includes('超期') || mNode.statusTag.includes('逾期')
                      ? 'text-rose-600 dark:text-rose-400'
                      : mNode.statusTag.includes('临期') || mNode.statusTag.includes('近期') || mNode.statusTag.includes('待')
                      ? 'text-amber-700 dark:text-amber-400'
                      : 'text-emerald-700 dark:text-emerald-400';
                    return (
                      <td className={cellPyClass}>
                        <div className="flex flex-col gap-0.5">
                          <div className="flex items-center gap-2 font-mono tabular-nums text-[0.78rem]">
                            <span className="text-[var(--app-text)] font-medium">{mNode.nextDate}</span>
                            <span className={`font-sans text-[0.72rem] font-medium ${pmTone}`}>
                              {mNode.statusTag}
                            </span>
                          </div>
                          <span className="text-[0.72rem] text-[var(--app-text-muted)] font-mono tabular-nums">
                            上次 {mNode.lastDate}
                          </span>
                        </div>
                      </td>
                    );
                  })()}

                  {/* 资产编号（无框等宽字体） */}
                  {cols.assetNo && (
                    <td className={cellPyClass}>
                      <div className="flex items-center gap-1 group/asset">
                        <span className="font-mono tabular-nums text-[var(--app-text-secondary)] text-[0.76rem] whitespace-nowrap">
                          {item.assetNo || `ZC-2023-${item.id}`}
                        </span>
                        <button
                          type="button"
                          onClick={() => handleCopyText(item.assetNo || `ZC-2023-${item.id}`, `asset-${item.id}`)}
                          className="opacity-0 group-hover/asset:opacity-100 text-[var(--app-text-muted)] hover:text-[var(--app-accent)] transition cursor-pointer p-0.5 rounded"
                          title="复制资产编号"
                        >
                          {copiedId === `asset-${item.id}` ? <Check className="w-3 h-3 text-emerald-500" /> : <Copy className="w-3 h-3" />}
                        </button>
                      </div>
                    </td>
                  )}

                  {/* 资产归属（无框静谧排版） */}
                  {cols.assetOwnership && (
                    <td className={cellPyClass}>
                      <span className="text-[0.76rem] text-[var(--app-text-secondary)] whitespace-nowrap">
                        {item.assetOwnership || '医院自有'}
                      </span>
                    </td>
                  )}

                  {/* code_id（无框等宽字体） */}
                  {cols.codeId && (
                    <td className={cellPyClass}>
                      <div className="flex items-center gap-1.5 group/code">
                        <span className="font-mono tabular-nums text-[var(--app-text-muted)] text-[0.75rem] whitespace-nowrap">
                          {item.codeId || `COD-${item.id}`}
                        </span>
                        {item.caoliaoUrl && (
                          <a
                            href={item.caoliaoUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="text-[var(--app-text-muted)] hover:text-[var(--app-accent)] p-0.5 rounded transition-colors"
                            title="打开草料在线活码页面"
                          >
                            <QrCode className="w-3.5 h-3.5" />
                          </a>
                        )}
                        <button
                          type="button"
                          onClick={() => handleCopyText(item.codeId || `COD-${item.id}`, `code-${item.id}`)}
                          className="opacity-0 group-hover/code:opacity-100 text-[var(--app-text-muted)] hover:text-[var(--app-accent)] transition cursor-pointer p-0.5 rounded"
                          title="复制code_id"
                        >
                          {copiedId === `code-${item.id}` ? <Check className="w-3 h-3 text-emerald-500" /> : <Copy className="w-3 h-3" />}
                        </button>
                      </div>
                    </td>
                  )}
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
    </div>
      )}

      {/* Floating Bulk Actions Bar — Apple 深色磨砂悬浮 Dock */}
      {selectedIds.length > 0 && (
        <div className="sticky bottom-3 mx-auto my-2 z-20 bg-[#1D1D1F]/92 backdrop-blur-xl text-white px-4 py-2 rounded-2xl shadow-[0_12px_36px_rgba(0,0,0,0.28)] border border-white/12 flex items-center gap-3.5 text-[0.76rem] animate-in fade-in slide-in-from-bottom-2 duration-200">
          <div className="flex items-center gap-2 pr-3 border-r border-white/12">
            <CheckSquare className="w-3.5 h-3.5 text-[#2997FF]" />
            <span className="text-white/85">已选 <strong className="text-white font-mono tabular-nums font-semibold">{selectedIds.length}</strong> 台</span>
          </div>

          <div className="flex items-center gap-1.5 flex-wrap">
            {onBatchStatusChange && allowStatus && (
              <div className="flex items-center gap-1.5 flex-wrap">
                {selectedIds.some(id => equipmentList.find(e => e.id === id)?.status === '故障待修') && (
                  <button
                    type="button"
                    onClick={() => onBatchStatusChange('正常运行')}
                    className="px-2.5 py-1 bg-emerald-600 hover:bg-emerald-500 active:scale-[0.98] text-white rounded-lg font-medium cursor-pointer transition flex items-center gap-1"
                    title="将所选故障设备批量排除故障并恢复正常运行"
                  >
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    <span>一键修复</span>
                  </button>
                )}
                <span className="text-white/45 px-1">状态:</span>
                <button
                  type="button"
                  onClick={() => onBatchStatusChange('正常运行')}
                  className="px-2.5 py-1 bg-white/10 hover:bg-white/18 text-white rounded-lg font-medium cursor-pointer transition"
                >
                  正常
                </button>
                <button
                  type="button"
                  onClick={() => onBatchStatusChange('维护保养中')}
                  className="px-2.5 py-1 bg-white/10 hover:bg-white/18 text-amber-300 rounded-lg font-medium cursor-pointer transition"
                >
                  维保中
                </button>
                <button
                  type="button"
                  onClick={() => onBatchStatusChange('停用/报废')}
                  className="px-2.5 py-1 bg-white/10 hover:bg-white/18 text-white/75 rounded-lg font-medium cursor-pointer transition"
                >
                  停用/报废
                </button>
              </div>
            )}

            {onOpenAiDimensionModal && (
              <button
                type="button"
                onClick={() => {
                  if (selectedIds.length > 1) {
                    onOpenAiDimensionModal(undefined);
                  } else {
                    const firstSelected = equipmentList.find(e => selectedIds.includes(e.id));
                    onOpenAiDimensionModal(firstSelected || equipmentList[0]);
                  }
                }}
                className="px-2.5 py-1 bg-[#0071E3] hover:bg-[#0077ED] text-white rounded-lg font-medium transition flex items-center gap-1 cursor-pointer active:scale-[0.98]"
              >
                <Sparkles className="w-3.5 h-3.5" />
                <span>{selectedIds.length > 1 ? `AI 研判 (${selectedIds.length})` : 'AI 研判'}</span>
              </button>
            )}

            {onBatchTransfer && allowEdit && (
              <button
                type="button"
                onClick={onBatchTransfer}
                className="px-2.5 py-1 bg-white/10 hover:bg-white/18 text-white rounded-lg font-medium transition flex items-center gap-1 cursor-pointer"
              >
                <Building2 className="w-3.5 h-3.5" />
                <span>科室调拨</span>
              </button>
            )}

            {onBatchQrPrint && (
              <button
                type="button"
                onClick={() => onBatchQrPrint()}
                className="px-2.5 py-1 bg-white/10 hover:bg-white/18 text-white rounded-lg font-medium transition flex items-center gap-1 cursor-pointer"
              >
                <QrCode className="w-3.5 h-3.5" />
                <span>打印标签</span>
              </button>
            )}

            {onBatchExport && allowExport && (
              <button
                type="button"
                onClick={onBatchExport}
                className="px-2.5 py-1 bg-white/10 hover:bg-white/18 text-white rounded-lg font-medium transition flex items-center gap-1 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                <span>导出</span>
              </button>
            )}

            {onBatchDelete && allowDelete && (
              <button
                type="button"
                onClick={onBatchDelete}
                className="px-2.5 py-1 bg-rose-600/90 hover:bg-rose-500 text-white rounded-lg font-medium transition flex items-center gap-1 cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>删除</span>
              </button>
            )}
          </div>

          {onClearSelection && (
            <button
              type="button"
              onClick={onClearSelection}
              className="ml-auto text-white/50 hover:text-white transition p-1 cursor-pointer"
              title="取消选择"
            >
              <XSquare className="w-4 h-4" />
            </button>
          )}
        </div>
      )}

      {/* Floating Context Menu — macOS 风格毛玻璃右键菜单 */}
      {contextMenu && (
        <>
          <div
            className="fixed inset-0 z-40"
            onClick={() => setContextMenu(null)}
            onContextMenu={(e) => {
              e.preventDefault();
              setContextMenu(null);
            }}
          />
          <div
            style={{ top: `${contextMenu.y}px`, left: `${contextMenu.x}px` }}
            className="fixed z-50 w-56 bg-[var(--app-surface)]/95 backdrop-blur-xl rounded-2xl shadow-[var(--app-shadow-float)] border border-[var(--app-border)] p-1.5 text-[0.78rem] flex flex-col text-left animate-in fade-in zoom-in-95 duration-100"
          >
            <div className="px-2.5 py-2 mb-1 border-b border-[var(--app-border-subtle)] flex flex-col gap-0.5">
              <span className="font-semibold text-[var(--app-text)] text-[0.8rem] truncate">{contextMenu.item.name}</span>
              <div className="flex items-center gap-1.5 text-[0.7rem] text-[var(--app-text-muted)] font-mono">
                <span>{contextMenu.item.id}</span>
                <span>·</span>
                <span className="font-sans truncate">{contextMenu.item.department}</span>
              </div>
            </div>

            <div className="flex flex-col gap-0.5">
              {contextMenu.item.status === '故障待修' && allowStatus && (
                <button
                  type="button"
                  onClick={() => {
                    onChangeStatusForDevice(contextMenu.item);
                    setContextMenu(null);
                  }}
                  className="w-full text-left px-2.5 py-1.5 rounded-lg text-emerald-700 dark:text-emerald-400 hover:bg-emerald-500/10 font-semibold flex items-center gap-2 transition cursor-pointer"
                >
                  <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                  <span>修复故障 · 恢复正常</span>
                </button>
              )}

              <button
                type="button"
                onClick={() => {
                  onViewDetails(contextMenu.item, 'repairs');
                  setContextMenu(null);
                }}
                className="w-full text-left px-2.5 py-1.5 rounded-lg text-[var(--app-text)] hover:bg-[var(--app-surface-subtle)] font-medium flex items-center gap-2 transition cursor-pointer"
              >
                <Building2 className="w-3.5 h-3.5 text-[var(--app-accent)] shrink-0" />
                <span className="truncate">报修跟踪与外协复核</span>
                {contextMenu.item.status === '故障待修' && (
                  <span className="ml-auto text-[0.68rem] font-semibold text-rose-600 dark:text-rose-400">待复核</span>
                )}
              </button>

              <button
                type="button"
                onClick={() => {
                  onViewDetails(contextMenu.item);
                  setContextMenu(null);
                }}
                className="w-full text-left px-2.5 py-1.5 rounded-lg text-[var(--app-text)] hover:bg-[var(--app-surface-subtle)] font-medium flex items-center gap-2 transition cursor-pointer"
              >
                <Eye className="w-3.5 h-3.5 text-[var(--app-text-muted)] shrink-0" />
                <span>查看台账详情</span>
              </button>

              {isNonMedicalSpecialEquipment(contextMenu.item) && onOpenLaminarScan && (
                <button
                  type="button"
                  onClick={() => {
                    onOpenLaminarScan(contextMenu.item);
                    setContextMenu(null);
                  }}
                  className="w-full text-left px-2.5 py-1.5 rounded-lg text-[var(--app-text)] hover:bg-[var(--app-surface-subtle)] font-medium flex items-center gap-2 transition cursor-pointer"
                >
                  <Camera className="w-3.5 h-3.5 text-teal-600 dark:text-teal-400 shrink-0" />
                  <span>登记滤网更换 / 存证</span>
                </button>
              )}

              {allowRepair && (
                <button
                  type="button"
                  onClick={() => {
                    onAddRepairForDevice(contextMenu.item);
                    setContextMenu(null);
                  }}
                  className="w-full text-left px-2.5 py-1.5 rounded-lg text-[var(--app-text)] hover:bg-[var(--app-surface-subtle)] font-medium flex items-center gap-2 transition cursor-pointer"
                >
                  <Wrench className="w-3.5 h-3.5 text-[var(--app-text-muted)] shrink-0" />
                  <span>登记维保工单</span>
                </button>
              )}

              {onNavigateToInspection && (
                <button
                  type="button"
                  onClick={() => {
                    onNavigateToInspection(contextMenu.item);
                    setContextMenu(null);
                  }}
                  className="w-full text-left px-2.5 py-1.5 rounded-lg text-[var(--app-text)] hover:bg-[var(--app-surface-subtle)] font-medium flex items-center gap-2 transition cursor-pointer"
                >
                  <Smartphone className="w-3.5 h-3.5 text-[var(--app-text-muted)] shrink-0" />
                  <span>移动巡检 · 现场核验</span>
                </button>
              )}

              <div className="border-t border-[var(--app-border-subtle)] my-1" />

              {onOpenAiDimensionModal && (
                <button
                  type="button"
                  onClick={() => {
                    onOpenAiDimensionModal(contextMenu.item);
                    setContextMenu(null);
                  }}
                  className="w-full text-left px-2.5 py-1.5 rounded-lg text-[var(--app-accent)] hover:bg-[var(--app-accent-soft)] font-medium flex items-center gap-2 transition cursor-pointer"
                >
                  <Sparkles className="w-3.5 h-3.5 shrink-0" />
                  <span>AI 交互多维研判</span>
                </button>
              )}

              <button
                type="button"
                onClick={() => {
                  onAiDiagnoseDevice(contextMenu.item);
                  setContextMenu(null);
                }}
                className="w-full text-left px-2.5 py-1.5 rounded-lg text-[var(--app-text)] hover:bg-[var(--app-surface-subtle)] font-medium flex items-center gap-2 transition cursor-pointer"
              >
                <Bot className="w-3.5 h-3.5 text-[var(--app-text-muted)] shrink-0" />
                <span>AI 智能排查</span>
              </button>

              {onOpenTroubleshootModal && (
                <button
                  type="button"
                  onClick={() => {
                    onOpenTroubleshootModal(contextMenu.item);
                    setContextMenu(null);
                  }}
                  className="w-full text-left px-2.5 py-1.5 rounded-lg text-[var(--app-text)] hover:bg-[var(--app-surface-subtle)] font-medium flex items-center gap-2 transition cursor-pointer"
                >
                  <Sparkles className="w-3.5 h-3.5 text-[var(--app-accent)] shrink-0" />
                  <span>医工深度排障推演</span>
                  {contextMenu.item.status === '故障待修' && (
                    <span className="ml-auto text-[0.68rem] font-semibold text-rose-600 dark:text-rose-400">急修</span>
                  )}
                </button>
              )}

              <div className="border-t border-[var(--app-border-subtle)] my-1" />

              <button
                type="button"
                onClick={() => {
                  if (onBatchQrPrint) onBatchQrPrint([contextMenu.item]);
                  setContextMenu(null);
                }}
                className="w-full text-left px-2.5 py-1.5 rounded-lg text-[var(--app-text)] hover:bg-[var(--app-surface-subtle)] font-medium flex items-center gap-2 transition cursor-pointer"
              >
                <QrCode className="w-3.5 h-3.5 text-[var(--app-text-muted)] shrink-0" />
                <span>打印资产二维码贴</span>
              </button>

              {onOpenOverdueFiling && (allowStatus || contextMenu.item.overdueFiling?.filingStatus === 'ACTIVE') && (
                <button
                  type="button"
                  onClick={() => {
                    onOpenOverdueFiling(contextMenu.item);
                    setContextMenu(null);
                  }}
                  className="w-full text-left px-2.5 py-1.5 rounded-lg text-[var(--app-text)] hover:bg-[var(--app-surface-subtle)] font-medium flex items-center gap-2 transition cursor-pointer"
                >
                  <ShieldCheck className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                  <span>超期整修与准用备案</span>
                  {contextMenu.item.overdueFiling?.filingStatus === 'ACTIVE' && (
                    <span className="ml-auto text-[0.68rem] text-emerald-600 dark:text-emerald-400 font-semibold">已备案</span>
                  )}
                </button>
              )}

              {contextMenu.item.overdueFiling?.filingStatus === 'ACTIVE' && onPrintQrLabel && (
                <button
                  type="button"
                  onClick={() => {
                    onPrintQrLabel(contextMenu.item);
                    setContextMenu(null);
                  }}
                  className="w-full text-left px-2.5 py-1.5 rounded-lg text-[var(--app-text)] hover:bg-[var(--app-surface-subtle)] font-medium flex items-center gap-2 transition cursor-pointer"
                >
                  <Printer className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                  <span>打印特许准用专属标签</span>
                </button>
              )}

              {contextMenu.item.calibrationUnit && (
                <button
                  type="button"
                  onClick={() => {
                    const calInfo = getEquipmentCalibrationInfo(contextMenu.item);
                    if (onViewAgencyTransactions && calInfo.agency) {
                      onViewAgencyTransactions(calInfo.agency, contextMenu.item);
                    }
                    setContextMenu(null);
                  }}
                  className="w-full text-left px-2.5 py-1.5 rounded-lg text-[var(--app-text)] hover:bg-[var(--app-surface-subtle)] font-medium flex items-center gap-2 transition cursor-pointer"
                >
                  <Building2 className="w-3.5 h-3.5 text-[var(--app-text-muted)] shrink-0" />
                  <span>计量单位往来档案</span>
                </button>
              )}

              {allowStatus && (
                <button
                  type="button"
                  onClick={() => {
                    onChangeStatusForDevice(contextMenu.item);
                    setContextMenu(null);
                  }}
                  className="w-full text-left px-2.5 py-1.5 rounded-lg text-[var(--app-text)] hover:bg-[var(--app-surface-subtle)] font-medium flex items-center gap-2 transition cursor-pointer"
                >
                  <RefreshCw className="w-3.5 h-3.5 text-[var(--app-text-muted)] shrink-0" />
                  <span>变更设备状态</span>
                </button>
              )}

              {allowEdit && (
                <button
                  type="button"
                  onClick={() => {
                    onEditDevice(contextMenu.item);
                    setContextMenu(null);
                  }}
                  className="w-full text-left px-2.5 py-1.5 rounded-lg text-[var(--app-text)] hover:bg-[var(--app-surface-subtle)] font-medium flex items-center gap-2 transition cursor-pointer"
                >
                  <Edit className="w-3.5 h-3.5 text-[var(--app-text-muted)] shrink-0" />
                  <span>编辑设备资料</span>
                </button>
              )}

              {allowDelete && (
                <>
                  <div className="border-t border-[var(--app-border-subtle)] my-1" />
                  <button
                    type="button"
                    onClick={() => {
                      onDeleteDevice(contextMenu.item.id);
                      setContextMenu(null);
                    }}
                    className="w-full text-left px-2.5 py-1.5 rounded-lg text-rose-600 dark:text-rose-400 hover:bg-rose-500/10 font-medium flex items-center gap-2 transition cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5 shrink-0" />
                    <span>删除设备条目</span>
                  </button>
                </>
              )}
            </div>
          </div>
        </>
      )}
      {/* AI Health Score Detail Breakdown Modal */}
      <HealthScoreDetailModal
        isOpen={!!healthModalDevice}
        equipment={healthModalDevice}
        onClose={() => setHealthModalDevice(null)}
        onAddRepairForDevice={onAddRepairForDevice}
        onChangeStatusForDevice={onChangeStatusForDevice}
        onViewDetails={onViewDetails}
      />
    </div>
  );
};

