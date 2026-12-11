import React, { useMemo, useState } from 'react';
import { DepartmentIndexedSelect } from '../common/DepartmentIndexedSelect';
import {
  Search,
  Plus,
  Download,
  Eye,
  Wrench,
  CheckCircle2,
  AlertTriangle,
  ArrowUpRight,
  X,
  ClipboardCheck,
  Printer
} from 'lucide-react';
import {
  ActiveTab,
  MedicalEquipment,
  NonMedicalCertType,
  NonMedicalSubCategory
} from '../../types';
import { isNonMedicalSpecialEquipment } from '../../utils/laminarFilterUtils';
import {
  NON_MEDICAL_SUBCATEGORY_META,
  NON_MEDICAL_CERT_TYPE_LABELS,
  classifyNonMedicalSubCategory,
  getDueStatus,
  addMonthsToDate,
  exportRowsToCsv
} from '../../utils/specialRegulatoryStore';
import { Pagination } from '../Pagination';

interface NonMedicalLedgerViewProps {
  equipmentList: MedicalEquipment[];
  departmentOptions: string[];
  onAddNonMedicalEquipment: (newEq: MedicalEquipment) => void;
  onUpdateEquipment: (updatedEq: MedicalEquipment) => void;
  onSelectDeviceDetail: (device: MedicalEquipment) => void;
  onOpenRepairModal: (device: MedicalEquipment) => void;
  onOpenPrintLabels?: (devices: MedicalEquipment[]) => void;
  onOpenBatchIntake?: () => void;
  onNavigateToTab: (tab: ActiveTab) => void;
  onShowToast?: (message: string, type?: 'success' | 'warning' | 'error' | 'info') => void;
}

const SUBCATEGORY_ORDER: NonMedicalSubCategory[] = [
  'medical_gas_water',
  'cold_chain_aux',
  'disinfection_weixiao',
  'laminar_cleanroom',
  'special_non_medical',
  'other_non_medical'
];

export const NonMedicalLedgerView: React.FC<NonMedicalLedgerViewProps> = ({
  equipmentList,
  departmentOptions,
  onAddNonMedicalEquipment,
  onUpdateEquipment,
  onSelectDeviceDetail,
  onOpenRepairModal,
  onOpenPrintLabels,
  onOpenBatchIntake,
  onNavigateToTab,
  onShowToast
}) => {
  const [subCategoryFilter, setSubCategoryFilter] = useState<'all' | NonMedicalSubCategory>('all');
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [deptFilter, setDeptFilter] = useState<string>('all');
  const [keyword, setKeyword] = useState<string>('');
  const [currentPage, setCurrentPage] = useState<number>(1);
  const [pageSize, setPageSize] = useState<number>(20);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());

  // Add non-medical modal state
  const [isAddModalOpen, setIsAddModalOpen] = useState(false);
  const [formName, setFormName] = useState('');
  const [formModel, setFormModel] = useState('');
  const [formSn, setFormSn] = useState('');
  const [formManufacturer, setFormManufacturer] = useState('');
  const [formDepartment, setFormDepartment] = useState('');
  const [formLocation, setFormLocation] = useState('');
  const [formSubCat, setFormSubCat] = useState<NonMedicalSubCategory>('cold_chain_aux');
  const [formCertType, setFormCertType] = useState<NonMedicalCertType>('metrology_calibration');
  const [formCertNo, setFormCertNo] = useState('');
  const [formNextMaintDate, setFormNextMaintDate] = useState(() => addMonthsToDate(new Date().toISOString().slice(0, 10), 6));
  const [formPrice, setFormPrice] = useState('');

  // Quick inspection log modal state
  const [inspectTarget, setInspectTarget] = useState<MedicalEquipment | null>(null);
  const [inspectDate, setInspectDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [inspectCycleMonths, setInspectCycleMonths] = useState<number>(6);
  const [inspectCertNo, setInspectCertNo] = useState('');
  const [inspectNote, setInspectNote] = useState('');

  const nonMedicalItems = useMemo(() => {
    return equipmentList
      .filter(eq => isNonMedicalSpecialEquipment(eq))
      .map(eq => ({
        eq,
        subCategory: classifyNonMedicalSubCategory(eq),
        dueInfo: getDueStatus(eq.nextMaintenanceDate || eq.nextCalibrationDate, 30)
      }));
  }, [equipmentList]);

  const countsBySubCat = useMemo(() => {
    const counts: Record<NonMedicalSubCategory, number> = {
      medical_gas_water: 0,
      cold_chain_aux: 0,
      disinfection_weixiao: 0,
      laminar_cleanroom: 0,
      special_non_medical: 0,
      other_non_medical: 0
    };
    let warningCount = 0;
    for (const item of nonMedicalItems) {
      counts[item.subCategory] += 1;
      if (item.dueInfo.level === 'overdue' || item.dueInfo.level === 'due_soon') {
        warningCount += 1;
      }
    }
    return { counts, warningCount };
  }, [nonMedicalItems]);

  const availableDepts = useMemo(() => {
    const set = new Set<string>(departmentOptions);
    nonMedicalItems.forEach(({ eq }) => {
      if (eq.department) set.add(eq.department);
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'zh-CN'));
  }, [departmentOptions, nonMedicalItems]);

  const filteredItems = useMemo(() => {
    const q = keyword.trim().toLowerCase();
    return nonMedicalItems.filter(({ eq, subCategory }) => {
      if (subCategoryFilter !== 'all' && subCategory !== subCategoryFilter) return false;
      if (statusFilter !== 'all' && eq.status !== statusFilter) return false;
      if (deptFilter !== 'all' && eq.department !== deptFilter) return false;
      if (q) {
        const hay = `${eq.name} ${eq.model} ${eq.sn} ${eq.assetNo || ''} ${eq.department} ${eq.manufacturer} ${eq.nonMedicalCertNo || ''} ${eq.usageLocation || ''} ${eq.specialTag || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [nonMedicalItems, subCategoryFilter, statusFilter, deptFilter, keyword]);

  const pagedItems = useMemo(() => {
    const start = (currentPage - 1) * pageSize;
    return filteredItems.slice(start, start + pageSize);
  }, [filteredItems, currentPage, pageSize]);

  const selectedEquipments = useMemo(
    () => nonMedicalItems.filter(({ eq }) => selectedIds.has(eq.id)).map(({ eq }) => eq),
    [nonMedicalItems, selectedIds]
  );

  const allPageSelected =
    pagedItems.length > 0 && pagedItems.every(({ eq }) => selectedIds.has(eq.id));

  const toggleSelectRow = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else {
        if (next.size >= 100) {
          onShowToast?.('单次批量打印上限为 100 台设备', 'info');
          return prev;
        }
        next.add(id);
      }
      return next;
    });
  };

  const toggleSelectPage = () => {
    const pageIds = pagedItems.map(({ eq }) => eq.id);
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (allPageSelected) {
        pageIds.forEach((id) => next.delete(id));
      } else {
        for (const id of pageIds) {
          if (next.size >= 100) break;
          next.add(id);
        }
      }
      return next;
    });
  };

  const handleSelectAllFiltered = () => {
    const ids = filteredItems.slice(0, 100).map(({ eq }) => eq.id);
    setSelectedIds(new Set(ids));
    if (filteredItems.length > 100) {
      onShowToast?.('已勾选当前筛选前 100 台非医设备（单次批量上限 100 台）', 'info');
    }
  };

  const handleBatchPrint = () => {
    if (!onOpenPrintLabels) return;
    if (selectedEquipments.length > 0) {
      onOpenPrintLabels(selectedEquipments);
      return;
    }
    if (filteredItems.length === 0) {
      onShowToast?.('当前筛选条件下暂无可打印的非医设备', 'warning');
      return;
    }
    const batch = filteredItems.slice(0, 100).map(({ eq }) => eq);
    if (filteredItems.length > 100) {
      onShowToast?.('已载入当前筛选前 100 台非医设备进入批量打印（如需指定设备可先勾选）', 'info');
    }
    onOpenPrintLabels(batch);
  };

  const handleCreateNonMedical = (e: React.FormEvent) => {
    e.preventDefault();
    if (!formName.trim()) return;
    const today = new Date().toISOString().slice(0, 10);
    const meta = NON_MEDICAL_SUBCATEGORY_META[formSubCat];
    const newId = `NM-${Date.now().toString().slice(-6)}`;
    const newEq: MedicalEquipment = {
      id: newId,
      assetCategoryType: 'non_medical_special',
      nonMedicalSubCategory: formSubCat,
      nonMedicalCertType: formCertType,
      nonMedicalCertNo: formCertNo.trim() || undefined,
      regulatoryDomains: formSubCat === 'special_non_medical' ? ['special_equipment'] : undefined,
      specialTag: `非医设备 · ${meta.shortLabel}`,
      assetNo: `FY-${new Date().getFullYear()}-${newId.slice(-4)}`,
      assetOwnership: '医院自有',
      category: `非医设备 · ${meta.shortLabel}`,
      level1Category: meta.label,
      level2Category: formName.trim(),
      name: formName.trim(),
      model: formModel.trim() || '-',
      enableDate: today,
      sn: formSn.trim() || `SN-${newId}`,
      manufacturer: formManufacturer.trim() || '待补充厂家',
      calibration: formCertType === 'metrology_calibration' ? 'Yes' : 'No',
      calibrationType: formCertType === 'metrology_calibration' ? '定期校准(自费)' : '免计量',
      department: formDepartment || availableDepts[0] || '医学工程处',
      ownerDepartment: formDepartment || '医学工程处',
      usageLocation: formLocation.trim() || '-',
      status: '正常运行',
      purchasePrice: formPrice ? Number(formPrice) : undefined,
      lastMaintenanceDate: today,
      nextMaintenanceDate: formNextMaintDate || addMonthsToDate(today, 6),
      repairCount: 0,
      repairRecords: [],
      statusLogs: []
    };
    onAddNonMedicalEquipment(newEq);
    setIsAddModalOpen(false);
    setFormName('');
    setFormModel('');
    setFormSn('');
    setFormManufacturer('');
    setFormLocation('');
    setFormCertNo('');
    setFormPrice('');
    onShowToast?.(`已登记非医设备「${newEq.name}」，已自动与医疗器械台账隔离`, 'success');
  };

  const handleOpenInspectModal = (eq: MedicalEquipment) => {
    setInspectTarget(eq);
    setInspectDate(new Date().toISOString().slice(0, 10));
    setInspectCycleMonths(6);
    setInspectCertNo(eq.nonMedicalCertNo || '');
    setInspectNote('');
  };

  const handleSubmitInspection = (e: React.FormEvent) => {
    e.preventDefault();
    if (!inspectTarget) return;
    const nextDate = addMonthsToDate(inspectDate, inspectCycleMonths);
    const updated: MedicalEquipment = {
      ...inspectTarget,
      lastMaintenanceDate: inspectDate,
      nextMaintenanceDate: nextDate,
      nonMedicalCertNo: inspectCertNo.trim() || inspectTarget.nonMedicalCertNo,
      statusLogs: [
        {
          id: `LOG-${Date.now()}`,
          date: inspectDate,
          operator: '设备管理员',
          previousStatus: inspectTarget.status,
          newStatus: inspectTarget.status,
          reason: `【非医巡检/验证登记】${inspectNote.trim() || '周期巡检/校准合格'}，下次到期：${nextDate}`
        },
        ...(inspectTarget.statusLogs || [])
      ]
    };
    onUpdateEquipment(updated);
    setInspectTarget(null);
    onShowToast?.(`已更新「${updated.name}」巡检与验证到期日为 ${nextDate}`, 'success');
  };

  const handleExportCsv = () => {
    exportRowsToCsv(
      `非医设备独立台账_${new Date().toISOString().slice(0, 10)}.csv`,
      ['资产编号', '设备名称', '非医细分大类', '规格型号', '出厂编号', '生产厂家', '所属科室', '安装场所', '非医凭证类型', '凭证/卫消证编号', '运行状态', '下次巡检/验证到期'],
      filteredItems.map(({ eq, subCategory }) => [
        eq.assetNo || eq.id,
        eq.name,
        NON_MEDICAL_SUBCATEGORY_META[subCategory].label,
        eq.model,
        eq.sn,
        eq.manufacturer,
        eq.department,
        eq.usageLocation || eq.location || '-',
        eq.nonMedicalCertType ? NON_MEDICAL_CERT_TYPE_LABELS[eq.nonMedicalCertType] : '无单独医疗器械注册证',
        eq.nonMedicalCertNo || '-',
        eq.status,
        eq.nextMaintenanceDate || eq.nextCalibrationDate || '-'
      ])
    );
    onShowToast?.(`已导出 ${filteredItems.length} 条非医设备台账`, 'success');
  };

  return (
    <div className="flex-1 min-h-0 h-full w-full flex flex-col gap-3.5 overflow-hidden">
      {/* 顶部法规隔离说明与核心指标带 */}
      <div className="bg-[var(--app-surface)] rounded-2xl border border-[var(--app-border)] p-4 shrink-0 flex flex-col gap-3">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="flex items-center gap-2.5 flex-wrap">
              <h2 className="text-base font-semibold text-[var(--app-text)] tracking-tight">
                非医设备独立台账
              </h2>
              <span className="text-xs text-[var(--app-text-muted)]">
                无医疗器械注册证资产隔离管理 · 不计入医疗器械三甲合规分母
              </span>
            </div>
            <p className="text-xs text-[var(--app-text-secondary)] mt-1">
              覆盖医用气水生命保障系统、医用冷链与实验室辅助、卫消证字消毒感控设备、层流净化与纯非医特种设施。
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0 flex-wrap">
            <button
              type="button"
              onClick={() => onNavigateToTab('laminar_health')}
              className="px-3 py-1.5 text-xs font-medium text-[var(--app-text-secondary)] hover:text-[var(--app-text)] bg-[var(--app-surface-subtle)] hover:bg-[var(--app-surface-hover)] border border-[var(--app-border)] rounded-lg transition cursor-pointer whitespace-nowrap flex items-center gap-1"
            >
              <span>层流净化管理</span>
              <ArrowUpRight className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => onNavigateToTab('special_equipment')}
              className="px-3 py-1.5 text-xs font-medium text-[var(--app-text-secondary)] hover:text-[var(--app-text)] bg-[var(--app-surface-subtle)] hover:bg-[var(--app-surface-hover)] border border-[var(--app-border)] rounded-lg transition cursor-pointer whitespace-nowrap flex items-center gap-1"
            >
              <span>特种设备监管</span>
              <ArrowUpRight className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => onNavigateToTab('hyperbaric_chamber')}
              className="px-3 py-1.5 text-xs font-medium text-[var(--app-text-secondary)] hover:text-[var(--app-text)] bg-[var(--app-surface-subtle)] hover:bg-[var(--app-surface-hover)] border border-[var(--app-border)] rounded-lg transition cursor-pointer whitespace-nowrap flex items-center gap-1"
            >
              <span>医用氧舱维护</span>
              <ArrowUpRight className="w-3.5 h-3.5" />
            </button>
            {onOpenPrintLabels && (
              <button
                type="button"
                onClick={handleBatchPrint}
                disabled={filteredItems.length === 0 && selectedEquipments.length === 0}
                className="px-3 py-1.5 text-xs font-medium text-[var(--app-text)] bg-[var(--app-surface)] hover:bg-[var(--app-surface-subtle)] border border-[var(--app-border)] rounded-lg transition cursor-pointer disabled:opacity-50 whitespace-nowrap flex items-center gap-1.5"
              >
                <Printer className="w-3.5 h-3.5" />
                <span>
                  {selectedEquipments.length > 0
                    ? `批量打印 (${selectedEquipments.length}台)`
                    : '批量打印标牌'}
                </span>
              </button>
            )}
            <button
              type="button"
              onClick={handleExportCsv}
              className="px-3 py-1.5 text-xs font-medium text-[var(--app-text)] bg-[var(--app-surface)] hover:bg-[var(--app-surface-subtle)] border border-[var(--app-border)] rounded-lg transition cursor-pointer whitespace-nowrap flex items-center gap-1.5"
            >
              <Download className="w-3.5 h-3.5" />
              <span>导出清单</span>
            </button>
            <button
              type="button"
              onClick={() => (onOpenBatchIntake ? onOpenBatchIntake() : setIsAddModalOpen(true))}
              className="px-3.5 py-1.5 text-xs font-semibold text-white bg-[var(--app-accent-solid)] hover:opacity-92 rounded-lg transition cursor-pointer whitespace-nowrap flex items-center gap-1.5"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>新增非医设备入库</span>
            </button>
          </div>
        </div>

        {/* 5列无嵌套KPI统计条 */}
        <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 pt-2.5 border-t border-[var(--app-border-subtle)]">
          <div>
            <div className="text-xs text-[var(--app-text-muted)]">非医资产总数</div>
            <div className="text-xl font-semibold text-[var(--app-text)] font-mono tabular-nums mt-0.5">
              {nonMedicalItems.length}
              <span className="text-xs font-normal text-[var(--app-text-muted)] ml-1">台/套</span>
            </div>
          </div>
          <div>
            <div className="text-xs text-[var(--app-text-muted)]">医用气水系统</div>
            <div className="text-xl font-semibold text-[var(--app-text)] font-mono tabular-nums mt-0.5">
              {countsBySubCat.counts.medical_gas_water}
              <span className="text-xs font-normal text-[var(--app-text-muted)] ml-1">套</span>
            </div>
          </div>
          <div>
            <div className="text-xs text-[var(--app-text-muted)]">冷链与辅助设施</div>
            <div className="text-xl font-semibold text-[var(--app-text)] font-mono tabular-nums mt-0.5">
              {countsBySubCat.counts.cold_chain_aux}
              <span className="text-xs font-normal text-[var(--app-text-muted)] ml-1">台</span>
            </div>
          </div>
          <div>
            <div className="text-xs text-[var(--app-text-muted)]">卫消证字感控</div>
            <div className="text-xl font-semibold text-[var(--app-text)] font-mono tabular-nums mt-0.5">
              {countsBySubCat.counts.disinfection_weixiao}
              <span className="text-xs font-normal text-[var(--app-text-muted)] ml-1">台</span>
            </div>
          </div>
          <div>
            <div className="text-xs text-[var(--app-text-muted)]">巡检/验证临期超期</div>
            <div className={`text-xl font-semibold font-mono tabular-nums mt-0.5 ${countsBySubCat.warningCount > 0 ? 'text-amber-600' : 'text-emerald-600'}`}>
              {countsBySubCat.warningCount}
              <span className="text-xs font-normal text-[var(--app-text-muted)] ml-1">项</span>
            </div>
          </div>
        </div>
      </div>

      {/* 主数据区：固定筛选栏 + 独立滚动表体 + 固定底部分页 */}
      <div className="bg-[var(--app-surface)] rounded-2xl border border-[var(--app-border)] flex-1 min-h-0 flex flex-col overflow-hidden">
        {/* 分类分段切换 & 搜索栏 */}
        <div className="px-4 py-3 border-b border-[var(--app-border-subtle)] flex flex-col gap-2.5 shrink-0">
          <div className="flex items-center gap-1 p-1 bg-[var(--app-surface-subtle)] rounded-xl overflow-x-auto no-scrollbar">
            <button
              type="button"
              onClick={() => { setSubCategoryFilter('all'); setCurrentPage(1); }}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium transition whitespace-nowrap cursor-pointer ${
                subCategoryFilter === 'all'
                  ? 'bg-[var(--app-surface)] text-[var(--app-text)] font-semibold shadow-2xs'
                  : 'text-[var(--app-text-secondary)] hover:text-[var(--app-text)]'
              }`}
            >
              全部非医 ({nonMedicalItems.length})
            </button>
            {SUBCATEGORY_ORDER.map(key => (
              <button
                key={key}
                type="button"
                onClick={() => { setSubCategoryFilter(key); setCurrentPage(1); }}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium transition whitespace-nowrap cursor-pointer ${
                  subCategoryFilter === key
                    ? 'bg-[var(--app-surface)] text-[var(--app-accent)] font-semibold shadow-2xs'
                    : 'text-[var(--app-text-secondary)] hover:text-[var(--app-text)]'
                }`}
              >
                {NON_MEDICAL_SUBCATEGORY_META[key].shortLabel} ({countsBySubCat.counts[key]})
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <div className="relative flex-1 min-w-[220px] max-w-md">
              <Search className="w-4 h-4 text-[var(--app-text-muted)] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={keyword}
                onChange={e => { setKeyword(e.target.value); setCurrentPage(1); }}
                placeholder="检索名称、型号、SN、卫消证号、科室或场所..."
                className="w-full pl-9 pr-3 py-1.5 text-xs bg-[var(--app-surface-subtle)] border border-[var(--app-border)] rounded-lg text-[var(--app-text)] focus:outline-hidden focus:border-[var(--app-accent)]"
              />
            </div>

            <DepartmentIndexedSelect
              value={deptFilter}
              onChange={(val) => { setDeptFilter(val); setCurrentPage(1); }}
              options={availableDepts}
              allValue="all"
              allLabel="全部所属科室"
              ariaLabel="按所属科室筛选非医资产"
              className="max-w-[180px]"
            />

            <select
              value={statusFilter}
              onChange={e => { setStatusFilter(e.target.value); setCurrentPage(1); }}
              className="px-2.5 py-1.5 text-xs bg-[var(--app-surface-subtle)] border border-[var(--app-border)] rounded-lg text-[var(--app-text)] cursor-pointer"
            >
              <option value="all">全部运行状态</option>
              <option value="正常运行">正常运行</option>
              <option value="维护保养中">维护保养中</option>
              <option value="故障待修">故障待修</option>
              <option value="停用/报废">停用/报废</option>
            </select>

            <span className="text-xs text-[var(--app-text-muted)] ml-auto font-mono tabular-nums whitespace-nowrap">
              共 {filteredItems.length} 项非医资产
            </span>
          </div>
        </div>

        {/* 批量打印选择操作条 */}
        {selectedEquipments.length > 0 && (
          <div className="px-4 py-2.5 bg-[var(--app-surface-subtle)] border-b border-[var(--app-border-subtle)] flex flex-wrap items-center justify-between gap-2 shrink-0 text-xs">
            <div className="flex items-center gap-2 text-[var(--app-text-secondary)]">
              <span>
                已勾选 <strong className="font-mono tabular-nums text-[var(--app-text)]">{selectedEquipments.length}</strong> 台非医设备
              </span>
              {filteredItems.length > selectedEquipments.length && (
                <>
                  <span aria-hidden="true">·</span>
                  <button
                    type="button"
                    onClick={handleSelectAllFiltered}
                    className="text-[var(--app-accent)] hover:underline cursor-pointer whitespace-nowrap"
                  >
                    全选当前筛选 ({Math.min(filteredItems.length, 100)} 台)
                  </button>
                </>
              )}
            </div>
            <div className="flex items-center gap-2">
              {onOpenPrintLabels && (
                <button
                  type="button"
                  onClick={() => onOpenPrintLabels(selectedEquipments)}
                  className="px-3 py-1.5 rounded-lg bg-[var(--app-accent-solid)] text-white text-xs font-semibold hover:opacity-92 transition cursor-pointer inline-flex items-center gap-1.5 whitespace-nowrap"
                >
                  <Printer className="w-3.5 h-3.5" />
                  <span>批量打印标牌 ({selectedEquipments.length}台)</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => setSelectedIds(new Set())}
                className="px-2.5 py-1.5 rounded-lg border border-[var(--app-border)] bg-[var(--app-surface)] text-[var(--app-text-secondary)] hover:text-[var(--app-text)] text-xs cursor-pointer whitespace-nowrap"
              >
                取消勾选
              </button>
            </div>
          </div>
        )}

        {/* 独立滚动数据表体（表头吸顶） */}
        <div className="flex-1 min-h-0 w-full overflow-auto relative panoramic-scrollbar">
          <table className="w-full text-left text-xs border-collapse min-w-[1120px]">
            <thead className="sticky top-0 z-10">
              <tr>
                <th className="py-2.5 pl-4 pr-2 w-10">
                  <input
                    type="checkbox"
                    checked={allPageSelected}
                    onChange={toggleSelectPage}
                    aria-label="全选本页非医设备"
                    className="rounded border-slate-300 accent-slate-900 cursor-pointer"
                  />
                </th>
                <th className="py-2.5 px-3 whitespace-nowrap">资产编号 / 名称</th>
                <th className="py-2.5 px-3 whitespace-nowrap">非医监管分类</th>
                <th className="py-2.5 px-3 whitespace-nowrap">型号 / 出厂编号</th>
                <th className="py-2.5 px-3 whitespace-nowrap">所属科室与安装场所</th>
                <th className="py-2.5 px-3 whitespace-nowrap">非医资质/凭证编号</th>
                <th className="py-2.5 px-3 whitespace-nowrap">巡检 / 验证到期</th>
                <th className="py-2.5 px-3 whitespace-nowrap">状态</th>
                <th className="py-2.5 px-4 text-right whitespace-nowrap">操作</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--app-border-subtle)]">
              {pagedItems.length === 0 ? (
                <tr>
                  <td colSpan={9} className="py-16 text-center text-sm text-[var(--app-text-muted)]">
                    暂无符合条件的非医设备记录，可点击右上角“登记非医设备”新增建档。
                  </td>
                </tr>
              ) : (
                pagedItems.map(({ eq, subCategory, dueInfo }) => {
                  const meta = NON_MEDICAL_SUBCATEGORY_META[subCategory];
                  const certLabel = eq.nonMedicalCertType
                    ? NON_MEDICAL_CERT_TYPE_LABELS[eq.nonMedicalCertType]
                    : '无医疗器械注册证';
                  const isChecked = selectedIds.has(eq.id);
                  return (
                    <tr
                      key={eq.id}
                      onDoubleClick={(e) => {
                        const target = e.target as HTMLElement;
                        if (target.closest('input, button, a')) return;
                        onSelectDeviceDetail(eq);
                      }}
                      title="双击行进入非医设备档案详情"
                      className={`group cursor-pointer select-none hover:bg-[var(--app-surface-subtle)]/70 transition-colors ${
                        isChecked ? 'bg-[var(--app-surface-subtle)]/60' : ''
                      }`}
                    >
                      <td className="py-3 pl-4 pr-2 align-middle">
                        <input
                          type="checkbox"
                          checked={isChecked}
                          onChange={() => toggleSelectRow(eq.id)}
                          aria-label={`勾选 ${eq.name}`}
                          className="rounded border-slate-300 accent-slate-900 cursor-pointer"
                        />
                      </td>
                      <td className="py-3 px-3 max-w-[280px]">
                        <div
                          className="text-left font-medium text-[var(--app-text)] group-hover:text-[var(--app-accent)] transition line-clamp-1"
                          title={`${eq.name}（双击行查看详情）`}
                        >
                          {eq.name}
                        </div>
                        <div className="text-[11px] text-[var(--app-text-muted)] font-mono tabular-nums mt-0.5 truncate">
                          {eq.assetNo || eq.id} · {eq.manufacturer}
                        </div>
                      </td>
                      <td className="py-3 px-3 whitespace-nowrap">
                        <div className="font-medium text-[var(--app-text)]">{meta.shortLabel}</div>
                        <div className="text-[11px] text-[var(--app-text-muted)] mt-0.5">{meta.regulatoryRef}</div>
                      </td>
                      <td className="py-3 px-3 whitespace-nowrap">
                        <div className="text-[var(--app-text)] truncate max-w-[160px]" title={eq.model}>{eq.model || '-'}</div>
                        <div className="text-[11px] text-[var(--app-text-muted)] font-mono tabular-nums mt-0.5">{eq.sn || '-'}</div>
                      </td>
                      <td className="py-3 px-3">
                        <div className="text-[var(--app-text)] whitespace-nowrap">{eq.department}</div>
                        <div className="text-[11px] text-[var(--app-text-muted)] truncate max-w-[180px] mt-0.5">
                          {eq.usageLocation || eq.location || `${eq.building || ''} ${eq.floor || ''}`.trim() || '-'}
                        </div>
                      </td>
                      <td className="py-3 px-3">
                        <div className={`text-xs font-medium ${subCategory === 'disinfection_weixiao' ? 'text-indigo-600' : 'text-[var(--app-text)]'}`}>
                          {certLabel}
                        </div>
                        <div className="text-[11px] text-[var(--app-text-muted)] font-mono tabular-nums mt-0.5 truncate max-w-[190px]">
                          {eq.nonMedicalCertNo || '非械字号资产'}
                        </div>
                      </td>
                      <td className="py-3 px-3 whitespace-nowrap">
                        <div className="font-mono tabular-nums text-[var(--app-text)]">
                          {eq.nextMaintenanceDate || eq.nextCalibrationDate || '未排期'}
                        </div>
                        <div
                          className={`text-[11px] font-medium mt-0.5 flex items-center gap-1 ${
                            dueInfo.level === 'overdue'
                              ? 'text-rose-600'
                              : dueInfo.level === 'due_soon'
                              ? 'text-amber-600'
                              : 'text-emerald-600'
                          }`}
                        >
                          {dueInfo.level === 'overdue' || dueInfo.level === 'due_soon' ? (
                            <AlertTriangle className="w-3 h-3 shrink-0" />
                          ) : (
                            <CheckCircle2 className="w-3 h-3 shrink-0" />
                          )}
                          <span>{dueInfo.label}</span>
                        </div>
                      </td>
                      <td className="py-3 px-3 whitespace-nowrap">
                        <span
                          className={`text-xs font-medium ${
                            eq.status === '正常运行'
                              ? 'text-emerald-600'
                              : eq.status === '故障待修'
                              ? 'text-rose-600'
                              : 'text-amber-600'
                          }`}
                        >
                          {eq.status}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-2.5">
                          {onOpenPrintLabels && (
                            <button
                              type="button"
                              onClick={() => onOpenPrintLabels([eq])}
                              className="text-xs font-medium text-[var(--app-text)] hover:text-[var(--app-accent)] cursor-pointer inline-flex items-center gap-1"
                              title="打印此非医设备标识牌（支持 B32 / 标签机 / A4）"
                            >
                              <Printer className="w-3.5 h-3.5" />
                              <span>打印</span>
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => handleOpenInspectModal(eq)}
                            className="text-xs font-medium text-[var(--app-accent)] hover:underline cursor-pointer inline-flex items-center gap-1"
                            title="登记周期巡检或冷链/水质验证记录"
                          >
                            <ClipboardCheck className="w-3.5 h-3.5" />
                            <span>巡检</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => onSelectDeviceDetail(eq)}
                            className="text-xs font-medium text-[var(--app-text-secondary)] hover:text-[var(--app-text)] cursor-pointer inline-flex items-center gap-1"
                          >
                            <Eye className="w-3.5 h-3.5" />
                            <span>档案</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => onOpenRepairModal(eq)}
                            className="text-xs font-medium text-[var(--app-text-secondary)] hover:text-rose-600 cursor-pointer inline-flex items-center gap-1"
                          >
                            <Wrench className="w-3.5 h-3.5" />
                            <span>报修</span>
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {/* 固定底部分页条 */}
        <Pagination
          currentPage={currentPage}
          pageSize={pageSize}
          totalCount={filteredItems.length}
          onPageChange={setCurrentPage}
          onPageSizeChange={size => { setPageSize(size); setCurrentPage(1); }}
        />
      </div>

      {/* 新增非医设备弹窗 */}
      {isAddModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/45 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-[var(--app-surface)] border border-[var(--app-border)] rounded-2xl w-full max-w-xl overflow-hidden shadow-xl flex flex-col max-h-[90vh]">
            <div className="px-5 py-3.5 border-b border-[var(--app-border)] flex items-center justify-between shrink-0">
              <div>
                <h3 className="text-sm font-semibold text-[var(--app-text)]">登记非医设备（无医疗器械注册证）</h3>
                <p className="text-xs text-[var(--app-text-muted)] mt-0.5">
                  资产将直接入库至非医独立台账，自动与医疗器械合规分母隔离
                </p>
              </div>
              <button type="button" onClick={() => setIsAddModalOpen(false)} className="p-1.5 text-[var(--app-text-muted)] hover:text-[var(--app-text)] cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleCreateNonMedical} className="p-5 overflow-y-auto space-y-3.5 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="sm:col-span-2">
                  <label className="block text-[var(--app-text-secondary)] font-medium mb-1">设备/设施名称 *</label>
                  <input
                    required
                    value={formName}
                    onChange={e => setFormName(e.target.value)}
                    placeholder="如：药剂科 2~8℃ 医用冷链冷藏柜 / 血透双级RO纯水机"
                    className="w-full px-3 py-2 rounded-lg border border-[var(--app-border)] bg-[var(--app-surface-subtle)] text-[var(--app-text)]"
                  />
                </div>
                <div>
                  <label className="block text-[var(--app-text-secondary)] font-medium mb-1">非医监管分类 *</label>
                  <select
                    value={formSubCat}
                    onChange={e => {
                      const val = e.target.value as NonMedicalSubCategory;
                      setFormSubCat(val);
                      if (val === 'disinfection_weixiao') setFormCertType('weixiao');
                      else if (val === 'special_non_medical') setFormCertType('special_equip_reg');
                    }}
                    className="w-full px-3 py-2 rounded-lg border border-[var(--app-border)] bg-[var(--app-surface-subtle)] text-[var(--app-text)]"
                  >
                    {SUBCATEGORY_ORDER.map(key => (
                      <option key={key} value={key}>{NON_MEDICAL_SUBCATEGORY_META[key].label}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-[var(--app-text-secondary)] font-medium mb-1">非医凭证/合规类型 *</label>
                  <select
                    value={formCertType}
                    onChange={e => setFormCertType(e.target.value as NonMedicalCertType)}
                    className="w-full px-3 py-2 rounded-lg border border-[var(--app-border)] bg-[var(--app-surface-subtle)] text-[var(--app-text)]"
                  >
                    {(Object.keys(NON_MEDICAL_CERT_TYPE_LABELS) as NonMedicalCertType[]).map(k => (
                      <option key={k} value={k}>{NON_MEDICAL_CERT_TYPE_LABELS[k]}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-[var(--app-text-secondary)] font-medium mb-1">凭证/卫消证编号</label>
                  <input
                    value={formCertNo}
                    onChange={e => setFormCertNo(e.target.value)}
                    placeholder="如：鲁卫消证字(2024)第xxxx号 或 无"
                    className="w-full px-3 py-2 rounded-lg border border-[var(--app-border)] bg-[var(--app-surface-subtle)] text-[var(--app-text)] font-mono"
                  />
                </div>
                <div>
                  <label className="block text-[var(--app-text-secondary)] font-medium mb-1">规格型号</label>
                  <input
                    value={formModel}
                    onChange={e => setFormModel(e.target.value)}
                    placeholder="如：HYC-940"
                    className="w-full px-3 py-2 rounded-lg border border-[var(--app-border)] bg-[var(--app-surface-subtle)] text-[var(--app-text)]"
                  />
                </div>
                <div>
                  <label className="block text-[var(--app-text-secondary)] font-medium mb-1">出厂编号 (SN)</label>
                  <input
                    value={formSn}
                    onChange={e => setFormSn(e.target.value)}
                    placeholder="选填，留空自动生成"
                    className="w-full px-3 py-2 rounded-lg border border-[var(--app-border)] bg-[var(--app-surface-subtle)] text-[var(--app-text)] font-mono"
                  />
                </div>
                <div>
                  <label className="block text-[var(--app-text-secondary)] font-medium mb-1">生产厂家</label>
                  <input
                    value={formManufacturer}
                    onChange={e => setFormManufacturer(e.target.value)}
                    placeholder="生产厂家名称"
                    className="w-full px-3 py-2 rounded-lg border border-[var(--app-border)] bg-[var(--app-surface-subtle)] text-[var(--app-text)]"
                  />
                </div>
                <div>
                  <label className="block text-[var(--app-text-secondary)] font-medium mb-1">所属科室/责任部门</label>
                  <select
                    value={formDepartment}
                    onChange={e => setFormDepartment(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-[var(--app-border)] bg-[var(--app-surface-subtle)] text-[var(--app-text)]"
                  >
                    <option value="">请选择科室</option>
                    {availableDepts.map(d => (
                      <option key={d} value={d}>{d}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-[var(--app-text-secondary)] font-medium mb-1">安装/使用场所</label>
                  <input
                    value={formLocation}
                    onChange={e => setFormLocation(e.target.value)}
                    placeholder="如：综合病房楼4F 血透纯水间"
                    className="w-full px-3 py-2 rounded-lg border border-[var(--app-border)] bg-[var(--app-surface-subtle)] text-[var(--app-text)]"
                  />
                </div>
                <div>
                  <label className="block text-[var(--app-text-secondary)] font-medium mb-1">下次巡检/验证到期日</label>
                  <input
                    type="date"
                    value={formNextMaintDate}
                    onChange={e => setFormNextMaintDate(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-[var(--app-border)] bg-[var(--app-surface-subtle)] text-[var(--app-text)] font-mono"
                  />
                </div>
                <div>
                  <label className="block text-[var(--app-text-secondary)] font-medium mb-1">购置原值 (元)</label>
                  <input
                    type="number"
                    min="0"
                    value={formPrice}
                    onChange={e => setFormPrice(e.target.value)}
                    placeholder="选填"
                    className="w-full px-3 py-2 rounded-lg border border-[var(--app-border)] bg-[var(--app-surface-subtle)] text-[var(--app-text)] font-mono"
                  />
                </div>
              </div>
              <div className="pt-3 border-t border-[var(--app-border)] flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setIsAddModalOpen(false)}
                  className="px-4 py-1.5 rounded-lg border border-[var(--app-border)] text-[var(--app-text-secondary)] hover:bg-[var(--app-surface-subtle)] cursor-pointer"
                >
                  取消
                </button>
                <button
                  type="submit"
                  className="px-4 py-1.5 rounded-lg bg-[var(--app-accent-solid)] text-white font-semibold hover:opacity-92 cursor-pointer"
                >
                  保存至非医台账
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* 登记周期巡检/冷链水质验证弹窗 */}
      {inspectTarget && (
        <div className="fixed inset-0 z-50 bg-black/45 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-[var(--app-surface)] border border-[var(--app-border)] rounded-2xl w-full max-w-md overflow-hidden shadow-xl">
            <div className="px-5 py-3.5 border-b border-[var(--app-border)] flex items-center justify-between">
              <h3 className="text-sm font-semibold text-[var(--app-text)]">登记非医巡检与合规验证</h3>
              <button type="button" onClick={() => setInspectTarget(null)} className="p-1 text-[var(--app-text-muted)] hover:text-[var(--app-text)] cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleSubmitInspection} className="p-5 space-y-3.5 text-xs">
              <div className="text-[var(--app-text)] font-medium">{inspectTarget.name}</div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[var(--app-text-secondary)] mb-1">本次核验日期</label>
                  <input
                    type="date"
                    required
                    value={inspectDate}
                    onChange={e => setInspectDate(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-[var(--app-border)] bg-[var(--app-surface-subtle)] text-[var(--app-text)] font-mono"
                  />
                </div>
                <div>
                  <label className="block text-[var(--app-text-secondary)] mb-1">复检周期 (月)</label>
                  <select
                    value={inspectCycleMonths}
                    onChange={e => setInspectCycleMonths(Number(e.target.value))}
                    className="w-full px-3 py-2 rounded-lg border border-[var(--app-border)] bg-[var(--app-surface-subtle)] text-[var(--app-text)]"
                  >
                    <option value={1}>1 个月 (血透水质)</option>
                    <option value={3}>3 个月 (季度巡检)</option>
                    <option value={6}>6 个月 (半年验证)</option>
                    <option value={12}>12 个月 (年度检测)</option>
                  </select>
                </div>
              </div>
              <div>
                <label className="block text-[var(--app-text-secondary)] mb-1">最新报告 / 凭证编号</label>
                <input
                  value={inspectCertNo}
                  onChange={e => setInspectCertNo(e.target.value)}
                  placeholder="报告编号或卫消证核验号"
                  className="w-full px-3 py-2 rounded-lg border border-[var(--app-border)] bg-[var(--app-surface-subtle)] text-[var(--app-text)] font-mono"
                />
              </div>
              <div>
                <label className="block text-[var(--app-text-secondary)] mb-1">核验结论说明</label>
                <textarea
                  rows={2}
                  value={inspectNote}
                  onChange={e => setInspectNote(e.target.value)}
                  placeholder="如：冷链2~8℃温湿度探头校准合格 / 纯水电导率及内毒素达标"
                  className="w-full px-3 py-2 rounded-lg border border-[var(--app-border)] bg-[var(--app-surface-subtle)] text-[var(--app-text)]"
                />
              </div>
              <div className="pt-2 border-t border-[var(--app-border)] flex justify-end gap-2">
                <button type="button" onClick={() => setInspectTarget(null)} className="px-3.5 py-1.5 rounded-lg border border-[var(--app-border)] text-[var(--app-text-secondary)] cursor-pointer">
                  取消
                </button>
                <button type="submit" className="px-4 py-1.5 rounded-lg bg-[var(--app-accent-solid)] text-white font-semibold cursor-pointer">
                  确认登记
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
