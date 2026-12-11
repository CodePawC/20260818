import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
  MedicalEquipment,
  EquipmentStatus,
  DepartmentMaster,
  StaffPersonMaster,
  LocationRoomMaster,
  BuildingMaster,
  CampusMaster,
  MetrologyCatalogueItem,
  NmpaCategoryMasterItem,
  NonMedicalSubCategory,
  NonMedicalCertType,
  TerminalAssetRecord,
  TerminalDeviceType,
  TerminalStatus
} from '../types';
import {
  ArrowLeft,
  Save,
  Printer,
  Sparkles,
  Wand2,
  RefreshCw,
  Check,
  AlertCircle,
  Plus,
  Trash2,
  Copy,
  ScanBarcode,
  ClipboardPaste,
  Split,
  Hash,
  RotateCcw,
  ChevronDown,
  ChevronUp,
  SlidersHorizontal,
  WifiOff,
  History,
  CloudUpload,
  Loader2,
  X
} from 'lucide-react';
import {
  DepartmentSearchSelect,
  CascadingSpacePicker,
  StaffSearchSelect,
  CascadingCategoryPicker
} from './StandardMasterDataSelector';
import {
  matchEquipmentToMetrologyCatalogue,
  enrichEquipmentWithMetrologyPolicy,
  DEFAULT_METROLOGY_CATALOGUE
} from '../utils/metrologyCatalogueData';
import {
  DEFAULT_NMPA_CATEGORY_MASTER,
  NMPA_22_MAIN_CATEGORIES
} from '../utils/nmpaCategoryData';
import {
  NON_MEDICAL_SUBCATEGORY_META,
  NON_MEDICAL_CERT_TYPE_LABELS,
  classifyNonMedicalSubCategory,
  addMonthsToDate
} from '../utils/specialRegulatoryStore';
import { enrichEquipmentWithMasterData } from '../utils/masterData';
import {
  NameplateVisualIntakePanel,
  type NameplateApplyPayload
} from './visual_recognition/NameplateVisualIntakePanel';
import type { PendingVisualBindingPhoto } from '../types/visualRecognitionTypes';
import {
  getTodayIsoDate,
  inferResponsibleManager,
  loadHospitalProcurementContracts,
  normalizeToIsoDate,
  runSmartEquipmentIntakeInference,
  shiftIsoDate
} from '../utils/smartEquipmentIntakeEngine';
import { parseApiJsonResponse } from '../utils/safeApiJson';
import {
  type BatchIntakeUnitRow,
  detectBatchSnDuplicates,
  formatSequentialAssetNo,
  generateIntakeBatchNo,
  parseBulkSnPasteText,
  parseScannedSnOrUdi,
  recalculateBatchInternalNos,
  suggestAssetNoPrefixAndStart
} from '../utils/batchIntakeHelpers';

import {
  type EquipmentIntakeDomain,
  inferTerminalBrandFromText,
  inferTerminalTypeFromText
} from '../modules/asset-intake/domainRegistry';
import {
  type AssetIntakeDraftSnapshot,
  type OfflineIntakeQueueItem,
  enqueueOfflineIntake,
  formatShortClock,
  isNetworkOrTimeoutError,
  listOfflineIntakeQueue,
  loadIntakeDraft,
  purgeExpiredIntakeStorage,
  removeOfflineIntakeItem,
  updateOfflineIntakeError,
  useDebouncedIntakeDraft
} from '../modules/asset-intake/intakeResilience';

export type { EquipmentIntakeDomain };

export interface EquipmentBatchIntakeSubmitPayload {
  domain: 'medical' | 'non_medical';
  items: Partial<MedicalEquipment>[];
  intakeBatchNo: string;
  autoMintAndPrint: boolean;
  visualBindings?: {
    photos: PendingVisualBindingPhoto[];
    profilePatch?: NameplateApplyPayload['profilePatch'];
    applyToAllUnits: boolean;
  };
}

export interface TerminalBatchIntakeSubmitPayload {
  items: Partial<TerminalAssetRecord>[];
  intakeBatchNo: string;
  autoMintAndPrint: boolean;
}

interface EquipmentIntakeWorkspaceProps {
  departments: DepartmentMaster[];
  staff: StaffPersonMaster[];
  rooms: LocationRoomMaster[];
  buildings: BuildingMaster[];
  campuses: CampusMaster[];
  allEquipment: MedicalEquipment[];
  metrologyCatalogue?: MetrologyCatalogueItem[];
  categoryMaster?: NmpaCategoryMasterItem[];
  initialDepartment?: string;
  initialDomain?: EquipmentIntakeDomain;
  onBackToLedger: () => void;
  onBackToTargetLedger?: (domain: EquipmentIntakeDomain) => void;
  onSubmitBatch: (payload: EquipmentBatchIntakeSubmitPayload) => Promise<void>;
  onSubmitTerminalBatch?: (payload: TerminalBatchIntakeSubmitPayload) => Promise<void>;
}

const NON_MEDICAL_SUBCAT_LIST: NonMedicalSubCategory[] = [
  'cold_chain_aux',
  'medical_gas_water',
  'disinfection_weixiao',
  'laminar_cleanroom',
  'special_non_medical',
  'other_non_medical'
];

const TERMINAL_TYPE_OPTIONS: Array<{ value: TerminalDeviceType; label: string }> = [
  { value: 'desktop_pc', label: '台式计算机' },
  { value: 'handheld_pda', label: '手持终端 / PDA' },
  { value: 'workstation', label: '临床工作站' },
  { value: 'server', label: '院内服务器' },
  { value: 'mobile_cart', label: '笔记本 / 查房车' },
  { value: 'kiosk_other', label: '自助 / 打印终端' }
];

const TERMINAL_HOST_LEVEL_OPTIONS = ['A', 'B', 'C', '手持移动终端', '核心业务主机'];
const TERMINAL_DISPLAY_OPTIONS = ['VGA-HDMI', 'VGA', 'HDMI', 'DP', 'HDMI-DP', '内置触控屏'];
const TERMINAL_STATUS_LIST: TerminalStatus[] = ['在用正常', '备用库房', '故障待修', '停用/待报废'];

type SmartOverrideKey =
  | 'category'
  | 'department'
  | 'manager'
  | 'manufactureDate'
  | 'enableDate'
  | 'purchaseDate'
  | 'contractNo';

function createRowKey(): string {
  return `UNIT-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

const FORM_CONTROL_BASE =
  'w-full h-10 px-3 bg-[var(--app-surface)] border border-[var(--app-border)] rounded-lg text-[13px] font-medium text-slate-900 dark:text-slate-50 placeholder:text-xs placeholder:font-normal placeholder:text-slate-300 dark:placeholder:text-slate-600 hover:border-slate-300 dark:hover:border-slate-600 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 transition-colors';

interface IntakeFormRowProps {
  label: string;
  required?: boolean;
  fullWidth?: boolean;
  labelHint?: React.ReactNode;
  meta?: React.ReactNode;
  children: React.ReactNode;
}

const IntakeFormRow: React.FC<IntakeFormRowProps> = ({
  label,
  required = false,
  fullWidth = false,
  labelHint,
  meta,
  children
}) => (
  <div className={`min-w-0 flex flex-col ${fullWidth ? 'md:col-span-2' : ''}`}>
    <div className="min-h-[18px] mb-1.5 flex items-center justify-between gap-2">
      <label className="text-[11px] font-normal tracking-wide text-slate-400 dark:text-slate-400/80 select-none whitespace-nowrap">
        {label}
        {required && <span className="text-rose-400 ml-0.5">*</span>}
      </label>
      {labelHint && <div className="shrink-0 flex items-center gap-2">{labelHint}</div>}
    </div>
    <div className="min-w-0">
      {children}
      {meta && <div className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1.5">{meta}</div>}
    </div>
  </div>
);

export const EquipmentIntakeWorkspace: React.FC<EquipmentIntakeWorkspaceProps> = ({
  departments,
  staff,
  rooms,
  buildings,
  campuses,
  allEquipment,
  metrologyCatalogue,
  categoryMaster,
  initialDepartment,
  initialDomain = 'medical',
  onBackToLedger,
  onBackToTargetLedger,
  onSubmitBatch,
  onSubmitTerminalBatch
}) => {
  const todayIso = useMemo(() => getTodayIsoDate(), []);
  const [intakeDomain, setIntakeDomain] = useState<EquipmentIntakeDomain>(initialDomain);

  const initialAssetSuggest = useMemo(() => {
    const base = suggestAssetNoPrefixAndStart(allEquipment, todayIso);
    const year = todayIso.slice(0, 4);
    if (initialDomain === 'non_medical') {
      return { prefix: `NM-${year}-`, startSeq: base.startSeq, padWidth: 5 };
    }
    if (initialDomain === 'terminal') {
      return { prefix: `ZD-${year}-`, startSeq: 1, padWidth: 4 };
    }
    return base;
  }, [allEquipment, todayIso, initialDomain]);

  // 工作台模式：单台入库 vs 同型号批量入库
  const [intakeMode, setIntakeMode] = useState<'single' | 'batch'>('single');
  const [intakeBatchNo, setIntakeBatchNo] = useState<string>(() =>
    generateIntakeBatchNo(
      todayIso,
      initialDomain === 'terminal' ? 'ZD' : initialDomain === 'non_medical' ? 'FY' : 'RK'
    )
  );
  const [inboundDate, setInboundDate] = useState<string>(todayIso);
  const [assetPrefix, setAssetPrefix] = useState<string>(initialAssetSuggest.prefix);
  const [assetStartSeq, setAssetStartSeq] = useState<number>(initialAssetSuggest.startSeq);

  // 非医设备专属主信息
  const [nonMedicalSubCat, setNonMedicalSubCat] = useState<NonMedicalSubCategory>('cold_chain_aux');
  const [manualNonMedicalSubCat, setManualNonMedicalSubCat] = useState(false);
  const [nonMedicalCertType, setNonMedicalCertType] = useState<NonMedicalCertType>('metrology_calibration');
  const [nonMedicalCertNo, setNonMedicalCertNo] = useState('');
  const [nonMedicalNextMaintDate, setNonMedicalNextMaintDate] = useState(() =>
    addMonthsToDate(todayIso, 6)
  );
  const [nonMedicalSpecialTag, setNonMedicalSpecialTag] = useState('');

  // 电脑及 PDA 终端专属主信息
  const [terminalType, setTerminalType] = useState<TerminalDeviceType>('desktop_pc');
  const [manualTerminalType, setManualTerminalType] = useState(false);
  const [terminalStatus, setTerminalStatus] = useState<TerminalStatus>('在用正常');
  const [terminalHostLevel, setTerminalHostLevel] = useState<string>('B');
  const [terminalDisplayInterface, setTerminalDisplayInterface] = useState<string>('VGA-HDMI');
  const [terminalCpuSpec, setTerminalCpuSpec] = useState<string>('');
  const [terminalOsVersion, setTerminalOsVersion] = useState<string>('Windows 10 专业版');
  const [terminalNetworkZone, setTerminalNetworkZone] = useState<string>('院内医疗业务内网');
  const [terminalNotes, setTerminalNotes] = useState<string>('');
  const [existingTerminals, setExistingTerminals] = useState<TerminalAssetRecord[]>([]);

  const [manualOverrides, setManualOverrides] = useState<Partial<Record<SmartOverrideKey, boolean>>>(() =>
    initialDepartment ? { department: true } : {}
  );
  const [manufactureSourceTag, setManufactureSourceTag] = useState<string>('默认推算');
  const [isAiInferring, setIsAiInferring] = useState(false);
  const [aiInferStage, setAiInferStage] = useState<string>('');
  const [aiInferElapsedMs, setAiInferElapsedMs] = useState<number>(0);
  const [aiInferBanner, setAiInferBanner] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  // 右侧拍照识铭牌 + 外观参考图库联动状态
  const [applyVisualsToAllUnits, setApplyVisualsToAllUnits] = useState(true);
  const [pendingVisualBindings, setPendingVisualBindings] = useState<{
    photos: PendingVisualBindingPhoto[];
    profilePatch?: NameplateApplyPayload['profilePatch'];
  } | null>(null);
  const [ocrFilledFields, setOcrFilledFields] = useState<Record<string, boolean>>({});
  const [showOptionalDetails, setShowOptionalDetails] = useState(false);
  const nameInputRef = useRef<HTMLInputElement>(null);

  // 防抖草稿恢复 + 断网/弱网本地兜底补传队列状态
  const [restorableDraft, setRestorableDraft] = useState<AssetIntakeDraftSnapshot | null>(() => {
    purgeExpiredIntakeStorage();
    return loadIntakeDraft(intakeDomain);
  });
  const [offlineQueue, setOfflineQueue] = useState<OfflineIntakeQueueItem[]>(() => listOfflineIntakeQueue());
  const [isOnline, setIsOnline] = useState<boolean>(() =>
    typeof navigator === 'undefined' ? true : navigator.onLine !== false
  );
  const [retryingQueueId, setRetryingQueueId] = useState<string | null>(null);
  const [retryingAllOffline, setRetryingAllOffline] = useState(false);
  const [fallbackNotice, setFallbackNotice] = useState<{ type: 'warning' | 'success'; text: string } | null>(null);

  // 批量辅助面板状态
  const [scanInputValue, setScanInputValue] = useState('');
  const [scanFeedback, setScanFeedback] = useState<{ type: 'success' | 'warn'; text: string } | null>(null);
  const scanInputRef = useRef<HTMLInputElement>(null);

  const [showPastePanel, setShowPastePanel] = useState(false);
  const [pasteRawText, setPasteRawText] = useState('');

  const [showSplitPanel, setShowSplitPanel] = useState(false);
  const [splitTargetDept, setSplitTargetDept] = useState('');
  const [splitTargetLocation, setSplitTargetLocation] = useState('');
  const [splitCount, setSplitCount] = useState<number>(2);

  const [batchQuantityInput, setBatchQuantityInput] = useState<number>(5);

  const defaultDept = useMemo(() => {
    if (initialDepartment) {
      const matched = departments.find((d) => d.name === initialDepartment);
      if (matched) return matched;
      return {
        id: 'DEPT-INITIAL',
        name: initialDepartment,
        buildingName: '',
        defaultFloor: '',
        nursePhone: '',
        defaultManager: ''
      };
    }
    return (
      departments[0] || {
        id: 'DEPT-FALLBACK',
        name: '急诊科',
        buildingName: '1号楼 综合楼',
        defaultFloor: '1F',
        nursePhone: '7991000',
        defaultManager: '崔伟'
      }
    );
  }, [departments, initialDepartment]);

  // 共性主信息（整批共用）
  const [sharedSpec, setSharedSpec] = useState<Partial<MedicalEquipment>>({
    assetOwnership: '医院自有',
    categoryNo: '',
    category: '',
    level1No: '',
    level1Category: '',
    level2No: '',
    level2Category: '',
    name: '',
    model: '',
    manufacturer: '',
    registrationNo: '',
    purchasePrice: 0,
    productValidity: '10',
    status: '正常运行' as EquipmentStatus,
    contractNo: '',
    purchaseDate: todayIso,
    manufactureDate: shiftIsoDate(todayIso, -30),
    enableDate: todayIso,
    department: defaultDept.name,
    building: defaultDept.buildingName,
    floor: defaultDept.defaultFloor,
    nursePhone: defaultDept.nursePhone,
    manager: defaultDept.defaultManager,
    usageLocation: '',
    location: '',
    calibration: 'Yes',
    calibrationUnit: '市级'
  });

  const hasAiInferInput = Boolean(
    sharedSpec.name?.trim() ||
    sharedSpec.model?.trim() ||
    sharedSpec.registrationNo?.trim()
  );
  const isSmartCardActive =
    intakeDomain === 'medical'
      ? hasAiInferInput
      : Boolean(sharedSpec.name?.trim() || sharedSpec.model?.trim());

  // 逐台明细行（单台模式默认 1 行；批量模式支持 1~200 行）
  const [unitRows, setUnitRows] = useState<BatchIntakeUnitRow[]>(() => [
    {
      rowKey: createRowKey(),
      assetNo: formatSequentialAssetNo(initialAssetSuggest.prefix, initialAssetSuggest.startSeq),
      sn: '',
      internalNo: '1',
      manufactureDate: shiftIsoDate(todayIso, -30),
      manufactureSource: '默认推算',
      department: defaultDept.name,
      building: defaultDept.buildingName || '',
      floor: defaultDept.defaultFloor || '',
      nursePhone: defaultDept.nursePhone || '',
      usageLocation: '',
      manager: defaultDept.defaultManager || '',
      purchasePrice: 0,
      codeId: ''
    }
  ]);

  const activeCatalogue = useMemo(
    () => (metrologyCatalogue && metrologyCatalogue.length > 0 ? metrologyCatalogue : DEFAULT_METROLOGY_CATALOGUE),
    [metrologyCatalogue]
  );

  const activeCategoryMaster = useMemo(() => {
    const base = categoryMaster && categoryMaster.length > 0 ? [...categoryMaster] : [];
    const ids = new Set(base.map(c => c.id));
    for (const defItem of DEFAULT_NMPA_CATEGORY_MASTER) {
      if (!ids.has(defItem.id)) {
        base.push(defItem);
        ids.add(defItem.id);
      }
    }
    return base;
  }, [categoryMaster]);

  const procurementContracts = useMemo(
    () =>
      loadHospitalProcurementContracts().filter(
        c => c.contractType === 'equipment_procurement' || !c.contractType
      ),
    []
  );

  const markManual = (...keys: SmartOverrideKey[]) => {
    setManualOverrides(prev => {
      const next = { ...prev };
      keys.forEach(k => {
        next[k] = true;
      });
      return next;
    });
  };

  // 取首行 SN 作为共性出厂日期推演参考（单台模式下尤其直接）
  const primaryRowSn = unitRows[0]?.sn || '';

  // 实时综合智能推演
  const smartInference = useMemo(() => {
    return runSmartEquipmentIntakeInference({
      name: sharedSpec.name,
      model: sharedSpec.model,
      sn: primaryRowSn,
      manufacturer: sharedSpec.manufacturer,
      registrationNo: sharedSpec.registrationNo,
      usageLocation: sharedSpec.usageLocation || sharedSpec.location,
      inboundDate,
      contractNo: manualOverrides.contractNo ? sharedSpec.contractNo : undefined,
      selectedDepartment: manualOverrides.department ? sharedSpec.department : undefined,
      allEquipment,
      departments,
      staff,
      categoryMaster: activeCategoryMaster,
      contracts: procurementContracts
    });
  }, [
    sharedSpec.name,
    sharedSpec.model,
    primaryRowSn,
    sharedSpec.manufacturer,
    sharedSpec.registrationNo,
    sharedSpec.usageLocation,
    sharedSpec.location,
    sharedSpec.contractNo,
    sharedSpec.department,
    inboundDate,
    manualOverrides.contractNo,
    manualOverrides.department,
    allEquipment,
    departments,
    staff,
    activeCategoryMaster,
    procurementContracts
  ]);

  const liveCategoryMatch = smartInference.category?.value.matchedItem || null;

  const livePolicyMatch = useMemo(() => {
    return matchEquipmentToMetrologyCatalogue(
      sharedSpec.name || '',
      sharedSpec.model || '',
      `${sharedSpec.category || ''} ${sharedSpec.level1Category || ''} ${sharedSpec.level2Category || ''}`,
      activeCatalogue
    );
  }, [sharedSpec.name, sharedSpec.model, sharedSpec.category, sharedSpec.level1Category, sharedSpec.level2Category, activeCatalogue]);

  // 实时将 smartInference 同步到未被人工锁定的共性字段
  useEffect(() => {
    setSharedSpec(prev => {
      let changed = false;
      const next: Partial<MedicalEquipment> = { ...prev };

      if (!manualOverrides.category && smartInference.category) {
        const cat = smartInference.category.value;
        if (
          next.categoryNo !== cat.categoryNo ||
          next.category !== cat.category ||
          next.level1Category !== cat.level1Category ||
          next.level2Category !== cat.level2Category
        ) {
          next.categoryNo = cat.categoryNo;
          next.category = cat.category;
          next.level1No = cat.level1No;
          next.level1Category = cat.level1Category;
          next.level2No = cat.level2No;
          next.level2Category = cat.level2Category;
          if (cat.riskClass) next.riskClass = cat.riskClass;
          if (cat.depreciationYears) next.depreciationYears = cat.depreciationYears;
          if (cat.productValidity) next.productValidity = cat.productValidity;
          changed = true;
        }
      }

      if (!manualOverrides.department && smartInference.department) {
        const dept = smartInference.department.value;
        if (next.department !== dept.name) {
          next.department = dept.name;
          next.building = dept.buildingName || next.building;
          next.floor = dept.defaultFloor || next.floor;
          next.nursePhone = dept.nursePhone || next.nursePhone;
          changed = true;
        }
      }

      if (!manualOverrides.manager && smartInference.manager) {
        const mgrName = smartInference.manager.value.name;
        if (mgrName && next.manager !== mgrName) {
          next.manager = mgrName;
          changed = true;
        }
      }

      if (!manualOverrides.contractNo) {
        const matchedNo = smartInference.matchedContract?.contract.contractNo || '';
        if ((next.contractNo || '') !== matchedNo) {
          next.contractNo = matchedNo;
          changed = true;
        }
      }

      if (!manualOverrides.purchaseDate) {
        const targetPurchase = smartInference.purchaseDate.value;
        if (next.purchaseDate !== targetPurchase) {
          next.purchaseDate = targetPurchase;
          changed = true;
        }
      }

      if (!manualOverrides.enableDate) {
        const targetEnable = smartInference.enableDate.value;
        if (next.enableDate !== targetEnable) {
          next.enableDate = targetEnable;
          changed = true;
        }
      }

      if (!manualOverrides.manufactureDate) {
        const targetMfg = smartInference.manufactureDate.value;
        if (next.manufactureDate !== targetMfg) {
          next.manufactureDate = targetMfg;
          changed = true;
        }
      }

      return changed ? next : prev;
    });

    if (!manualOverrides.manufactureDate) {
      setManufactureSourceTag(smartInference.manufactureDate.source);
    }
  }, [smartInference, manualOverrides]);

  // 共性主信息的默认科室、责任人、单价、默认出厂日期、位置变更时，自动联动同步到未被单行手工锁定的明细行
  useEffect(() => {
    setUnitRows(prev => {
      let anyChanged = false;
      const updated = prev.map(row => {
        const nextRow = { ...row };
        if (!row.manualDepartment && sharedSpec.department && row.department !== sharedSpec.department) {
          nextRow.department = sharedSpec.department;
          nextRow.building = sharedSpec.building || '';
          nextRow.floor = sharedSpec.floor || '';
          nextRow.nursePhone = sharedSpec.nursePhone || '';
          anyChanged = true;
        }
        if (!row.manualManager && sharedSpec.manager && row.manager !== sharedSpec.manager) {
          nextRow.manager = sharedSpec.manager;
          anyChanged = true;
        }
        if (!row.manualPrice && Number(sharedSpec.purchasePrice || 0) !== row.purchasePrice) {
          nextRow.purchasePrice = Number(sharedSpec.purchasePrice || 0);
          anyChanged = true;
        }
        if (!row.manualLocation && (sharedSpec.usageLocation || '') !== row.usageLocation) {
          nextRow.usageLocation = sharedSpec.usageLocation || '';
          anyChanged = true;
        }
        if (!row.manualManufactureDate && sharedSpec.manufactureDate && row.manufactureDate !== sharedSpec.manufactureDate) {
          nextRow.manufactureDate = sharedSpec.manufactureDate;
          nextRow.manufactureSource = manufactureSourceTag;
          anyChanged = true;
        }
        return nextRow;
      });
      if (!anyChanged) return prev;
      return recalculateBatchInternalNos(
        updated,
        {
          category: sharedSpec.category,
          level2Category: sharedSpec.level2Category,
          name: sharedSpec.name
        },
        allEquipment
      );
    });
  }, [
    sharedSpec.department,
    sharedSpec.building,
    sharedSpec.floor,
    sharedSpec.nursePhone,
    sharedSpec.manager,
    sharedSpec.purchasePrice,
    sharedSpec.usageLocation,
    sharedSpec.manufactureDate,
    sharedSpec.category,
    sharedSpec.level2Category,
    sharedSpec.name,
    manufactureSourceTag,
    allEquipment
  ]);

  // 当切换或进入「电脑及PDA终端」模式时，拉取已有终端台账用于 SN 防重与流水号续编
  useEffect(() => {
    if (intakeDomain !== 'terminal' || existingTerminals.length > 0) return;
    let cancelled = false;
    fetch('/api/terminals')
      .then((res) => (res.ok ? res.json() : null))
      .then((json) => {
        if (cancelled || !json?.success || !Array.isArray(json.data)) return;
        setExistingTerminals(json.data);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [intakeDomain, existingTerminals.length]);

  // 非医设备 / 终端名称输入时的智能归类与品牌补全
  useEffect(() => {
    const rawName = (sharedSpec.name || '').trim();
    const rawModel = (sharedSpec.model || '').trim();
    if (!rawName && !rawModel) return;

    if (intakeDomain === 'non_medical' && !manualNonMedicalSubCat) {
      const inferred = classifyNonMedicalSubCategory({
        name: rawName,
        model: rawModel,
        specialTag: nonMedicalSpecialTag
      } as MedicalEquipment);
      if (inferred !== nonMedicalSubCat) {
        setNonMedicalSubCat(inferred);
      }
    }

    if (intakeDomain === 'terminal') {
      if (!manualTerminalType) {
        const inferredType = inferTerminalTypeFromText(rawName, rawModel);
        if (inferredType !== terminalType) {
          setTerminalType(inferredType);
          if (inferredType === 'handheld_pda') {
            setTerminalHostLevel('手持移动终端');
            setTerminalDisplayInterface('内置触控屏');
            setTerminalOsVersion('Android 11');
            setTerminalNetworkZone('无线移动护理内网');
          } else if (inferredType === 'server') {
            setTerminalHostLevel('核心业务主机');
          }
        }
      }
      if (!sharedSpec.manufacturer?.trim()) {
        const inferredBrand = inferTerminalBrandFromText(rawName, rawModel);
        if (inferredBrand) {
          setSharedSpec((prev) => (prev.manufacturer?.trim() ? prev : { ...prev, manufacturer: inferredBrand }));
        }
      }
    }
  }, [
    intakeDomain,
    sharedSpec.name,
    sharedSpec.model,
    sharedSpec.manufacturer,
    manualNonMedicalSubCat,
    nonMedicalSubCat,
    nonMedicalSpecialTag,
    manualTerminalType,
    terminalType
  ]);

  // 构建防抖草稿快照（隔离三类资产归口，自动防抖写入 localStorage 并在卸载/隐藏时刷盘）
  const intakeDraftSnapshot = useMemo(
    () => ({
      domain: intakeDomain,
      intakeMode,
      intakeBatchNo,
      inboundDate,
      assetPrefix,
      assetStartSeq,
      batchQuantityInput,
      sharedSpec,
      unitRows,
      manualOverrides: manualOverrides as Record<string, boolean>,
      manufactureSourceTag,
      ocrFilledFields,
      showOptionalDetails,
      applyVisualsToAllUnits,
      nonMedical: {
        subCat: nonMedicalSubCat,
        manualSubCat: manualNonMedicalSubCat,
        certType: nonMedicalCertType,
        certNo: nonMedicalCertNo,
        nextMaintDate: nonMedicalNextMaintDate,
        specialTag: nonMedicalSpecialTag
      },
      terminal: {
        type: terminalType,
        manualType: manualTerminalType,
        status: terminalStatus,
        hostLevel: terminalHostLevel,
        displayInterface: terminalDisplayInterface,
        cpuSpec: terminalCpuSpec,
        osVersion: terminalOsVersion,
        networkZone: terminalNetworkZone,
        notes: terminalNotes
      },
      pendingVisualBindings
    }),
    [
      intakeDomain,
      intakeMode,
      intakeBatchNo,
      inboundDate,
      assetPrefix,
      assetStartSeq,
      batchQuantityInput,
      sharedSpec,
      unitRows,
      manualOverrides,
      manufactureSourceTag,
      ocrFilledFields,
      showOptionalDetails,
      applyVisualsToAllUnits,
      nonMedicalSubCat,
      manualNonMedicalSubCat,
      nonMedicalCertType,
      nonMedicalCertNo,
      nonMedicalNextMaintDate,
      nonMedicalSpecialTag,
      terminalType,
      manualTerminalType,
      terminalStatus,
      terminalHostLevel,
      terminalDisplayInterface,
      terminalCpuSpec,
      terminalOsVersion,
      terminalNetworkZone,
      terminalNotes,
      pendingVisualBindings
    ]
  );

  const {
    lastSavedAt: draftLastSavedAt,
    clearCurrentDraft,
    flushDraftNow
  } = useDebouncedIntakeDraft({
    snapshot: intakeDraftSnapshot,
    debounceMs: 600,
    paused: Boolean(restorableDraft),
    suppressFlush: isSubmitting
  });

  // 监听断网与网络恢复事件（自动清理监听，避免内存泄漏）
  useEffect(() => {
    const handleOnline = () => {
      setIsOnline(true);
      const pending = listOfflineIntakeQueue();
      setOfflineQueue(pending);
      if (pending.length > 0) {
        setFallbackNotice({
          type: 'success',
          text: `网络已恢复，本地共有 ${pending.length} 笔待补传入库单，点击下方「立即补传」即可提交。`
        });
      }
    };
    const handleOffline = () => {
      setIsOnline(false);
    };
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  const handleRestoreDraft = () => {
    if (!restorableDraft) return;
    const d = restorableDraft;
    setIntakeDomain(d.domain);
    setIntakeMode(d.intakeMode);
    setIntakeBatchNo(d.intakeBatchNo);
    setInboundDate(d.inboundDate);
    setAssetPrefix(d.assetPrefix);
    setAssetStartSeq(d.assetStartSeq);
    setBatchQuantityInput(d.batchQuantityInput || Math.max(1, d.unitRows.length));
    setSharedSpec(d.sharedSpec);
    if (Array.isArray(d.unitRows) && d.unitRows.length > 0) {
      setUnitRows(d.unitRows);
    }
    setManualOverrides((d.manualOverrides || {}) as Partial<Record<SmartOverrideKey, boolean>>);
    setManufactureSourceTag(d.manufactureSourceTag || '默认推算');
    setOcrFilledFields(d.ocrFilledFields || {});
    setShowOptionalDetails(Boolean(d.showOptionalDetails));
    setApplyVisualsToAllUnits(d.applyVisualsToAllUnits ?? true);
    if (d.nonMedical) {
      setNonMedicalSubCat(d.nonMedical.subCat);
      setManualNonMedicalSubCat(Boolean(d.nonMedical.manualSubCat));
      setNonMedicalCertType(d.nonMedical.certType);
      setNonMedicalCertNo(d.nonMedical.certNo || '');
      if (d.nonMedical.nextMaintDate) setNonMedicalNextMaintDate(d.nonMedical.nextMaintDate);
      setNonMedicalSpecialTag(d.nonMedical.specialTag || '');
    }
    if (d.terminal) {
      setTerminalType(d.terminal.type);
      setManualTerminalType(Boolean(d.terminal.manualType));
      setTerminalStatus(d.terminal.status);
      setTerminalHostLevel(d.terminal.hostLevel || 'B');
      setTerminalDisplayInterface(d.terminal.displayInterface || 'VGA-HDMI');
      setTerminalCpuSpec(d.terminal.cpuSpec || '');
      setTerminalOsVersion(d.terminal.osVersion || 'Windows 10 专业版');
      setTerminalNetworkZone(d.terminal.networkZone || '院内医疗业务内网');
      setTerminalNotes(d.terminal.notes || '');
    }
    if (d.pendingVisualBindings && d.pendingVisualBindings.photos.length > 0) {
      setPendingVisualBindings(d.pendingVisualBindings);
    }
    setRestorableDraft(null);
    setFormError(null);
  };

  const handleDiscardRestorableDraft = () => {
    clearCurrentDraft(intakeDomain);
    setRestorableDraft(null);
  };

  // 切换入库归口（医疗器械 / 非医设备 / 电脑及PDA终端）
  const handleSwitchDomain = (nextDomain: EquipmentIntakeDomain) => {
    if (nextDomain === intakeDomain) return;
    flushDraftNow();
    setIntakeDomain(nextDomain);
    setFormError(null);
    setScanFeedback(null);
    setAiInferBanner(null);

    const year = normalizeToIsoDate(inboundDate, todayIso).slice(0, 4);
    const nextBatchPrefix =
      nextDomain === 'terminal' ? 'ZD' : nextDomain === 'non_medical' ? 'FY' : 'RK';
    setIntakeBatchNo(generateIntakeBatchNo(inboundDate, nextBatchPrefix));

    let nextPrefix = `ZC-${year}-`;
    let nextStart = initialAssetSuggest.startSeq;
    if (nextDomain === 'non_medical') {
      nextPrefix = `NM-${year}-`;
    } else if (nextDomain === 'terminal') {
      nextPrefix = `ZD-${year}-`;
      nextStart = existingTerminals.length + 1;
    }
    const padW = nextDomain === 'terminal' ? 4 : 5;
    setAssetPrefix(nextPrefix);
    setAssetStartSeq(nextStart);
    setUnitRows((prev) =>
      prev.map((row, idx) => ({
        ...row,
        assetNo: formatSequentialAssetNo(nextPrefix, nextStart + idx, padW)
      }))
    );
    setRestorableDraft(loadIntakeDraft(nextDomain));
  };

  // 检测重复 SN（终端模式同时校验已有终端台账）
  const duplicateCheckPool = useMemo<MedicalEquipment[]>(() => {
    if (intakeDomain === 'terminal') {
      return existingTerminals.map(
        (t) =>
          ({
            id: t.id,
            name: t.name,
            department: t.department,
            sn: t.sn
          }) as MedicalEquipment
      );
    }
    return allEquipment;
  }, [intakeDomain, existingTerminals, allEquipment]);

  const { inBatchDupKeys, inLedgerDupKeys } = useMemo(
    () => detectBatchSnDuplicates(unitRows, duplicateCheckPool),
    [unitRows, duplicateCheckPool]
  );

  // 实时汇总统计（台数、总原值、涉及科室数）
  const batchSummary = useMemo(() => {
    const activeRows = intakeMode === 'single' ? unitRows.slice(0, 1) : unitRows;
    const totalCount = activeRows.length;
    const totalPrice = activeRows.reduce((acc, r) => acc + (Number(r.purchasePrice) || 0), 0);
    const deptCounts = new Map<string, number>();
    activeRows.forEach(r => {
      const d = r.department || sharedSpec.department || '未指定';
      deptCounts.set(d, (deptCounts.get(d) || 0) + 1);
    });
    const filledSnCount = activeRows.filter(r => r.sn.trim().length > 0).length;
    return {
      totalCount,
      totalPrice,
      deptCount: deptCounts.size,
      deptBreakdown: Array.from(deptCounts.entries()),
      filledSnCount
    };
  }, [intakeMode, unitRows, sharedSpec.department]);

  // 构造单条新行（继承当前共性规格）
  const createUnitRow = (
    seqOffset: number,
    overrides: Partial<BatchIntakeUnitRow> = {}
  ): BatchIntakeUnitRow => ({
    rowKey: createRowKey(),
    assetNo: formatSequentialAssetNo(assetPrefix, assetStartSeq + seqOffset),
    sn: '',
    internalNo: '',
    manufactureDate: sharedSpec.manufactureDate || shiftIsoDate(inboundDate, -30),
    manufactureSource: manufactureSourceTag,
    department: sharedSpec.department || defaultDept.name,
    building: sharedSpec.building || defaultDept.buildingName || '',
    floor: sharedSpec.floor || defaultDept.defaultFloor || '',
    nursePhone: sharedSpec.nursePhone || defaultDept.nursePhone || '',
    usageLocation: sharedSpec.usageLocation || '',
    manager: sharedSpec.manager || defaultDept.defaultManager || '',
    purchasePrice: Number(sharedSpec.purchasePrice || 0),
    codeId: '',
    ...overrides
  });

  // 按目标数量设置/增补明细行
  const handleSetBatchQuantity = (targetQty: number) => {
    const safeQty = Math.max(1, Math.min(200, Math.floor(targetQty) || 1));
    setBatchQuantityInput(safeQty);
    if (safeQty > 1 && intakeMode === 'single') {
      setIntakeMode('batch');
    }
    setUnitRows(prev => {
      let next = [...prev];
      if (safeQty > next.length) {
        const toAdd = safeQty - next.length;
        for (let i = 0; i < toAdd; i++) {
          next.push(createUnitRow(next.length));
        }
      } else if (safeQty < next.length) {
        next = next.slice(0, safeQty);
      }
      return recalculateBatchInternalNos(
        next,
        {
          category: sharedSpec.category,
          level2Category: sharedSpec.level2Category,
          name: sharedSpec.name
        },
        allEquipment
      );
    });
  };

  const handleAppendRows = (count: number) => {
    setIntakeMode('batch');
    setUnitRows(prev => {
      const next = [...prev];
      const maxAdd = Math.min(count, Math.max(0, 200 - next.length));
      for (let i = 0; i < maxAdd; i++) {
        next.push(createUnitRow(next.length));
      }
      setBatchQuantityInput(next.length);
      return recalculateBatchInternalNos(
        next,
        {
          category: sharedSpec.category,
          level2Category: sharedSpec.level2Category,
          name: sharedSpec.name
        },
        allEquipment
      );
    });
  };

  // 扫码枪连续扫 SN / UDI（自动回车写入首个空 SN 行或追加新行，并防重号）
  const handleContinuousScanSubmit = (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const raw = scanInputValue.trim();
    if (!raw) return;

    const contractSigned = smartInference.matchedContract?.contract.signedDate;
    const parsed = parseScannedSnOrUdi(raw, inboundDate, contractSigned);
    const cleanSn = parsed.sn.toLowerCase();

    const dupInBatch = unitRows.some(r => r.sn.trim().toLowerCase() === cleanSn);
    if (dupInBatch) {
      setScanFeedback({
        type: 'warn',
        text: `检测到重复序列号「${parsed.sn}」已在本批次明细中，已拦截避免重复录入。`
      });
      setScanInputValue('');
      scanInputRef.current?.focus();
      return;
    }

    const dupInLedger = allEquipment.find(
      eq => eq.sn && eq.sn.trim().toLowerCase() === cleanSn
    );

    setIntakeMode('batch');
    setUnitRows(prev => {
      const emptyIdx = prev.findIndex(r => !r.sn.trim());
      let next: BatchIntakeUnitRow[];
      if (emptyIdx >= 0) {
        next = prev.map((r, idx) =>
          idx === emptyIdx
            ? {
                ...r,
                sn: parsed.sn,
                manufactureDate: parsed.manufactureDate,
                manufactureSource: parsed.manufactureSource,
                manualManufactureDate: true
              }
            : r
        );
      } else {
        next = [
          ...prev,
          createUnitRow(prev.length, {
            sn: parsed.sn,
            manufactureDate: parsed.manufactureDate,
            manufactureSource: parsed.manufactureSource,
            manualManufactureDate: true
          })
        ];
      }
      setBatchQuantityInput(next.length);
      return recalculateBatchInternalNos(
        next,
        {
          category: sharedSpec.category,
          level2Category: sharedSpec.level2Category,
          name: sharedSpec.name
        },
        allEquipment
      );
    });

    setScanFeedback(
      dupInLedger
        ? {
            type: 'warn',
            text: `已录入 SN「${parsed.sn}」（出厂日 ${parsed.manufactureDate}），注意：台账中已有同 SN 设备「${dupInLedger.name}」，请核对！`
          }
        : {
            type: 'success',
            text: `已录入 SN「${parsed.sn}」· 出厂日期 ${parsed.manufactureDate}（${parsed.manufactureSource}），可继续扫下一台`
          }
    );
    setScanInputValue('');
    scanInputRef.current?.focus();
  };

  // 批量粘贴 SN / Excel 明细解析展开
  const handleApplyBulkPaste = () => {
    const contractSigned = smartInference.matchedContract?.contract.signedDate;
    const items = parseBulkSnPasteText(
      pasteRawText,
      inboundDate,
      contractSigned,
      intakeDomain === 'terminal' ? 'terminal' : 'equipment'
    );
    if (items.length === 0) {
      setScanFeedback({ type: 'warn', text: '未从粘贴文本中解析到有效序列号，请检查每行内容。' });
      return;
    }

    const padW = intakeDomain === 'terminal' ? 4 : 5;
    setIntakeMode('batch');
    setUnitRows(prev => {
      // 如果当前只有 1 行且 SN 为空，则直接替换该空白行；否则追加
      const base = prev.length === 1 && !prev[0].sn.trim() ? [] : [...prev];
      const next = [...base];

      for (const item of items) {
        if (next.length >= 200) break;
        const matchedDept = item.department
          ? departments.find(
              d => d.name === item.department || d.name.includes(item.department!) || item.department!.includes(d.name)
            )
          : undefined;
        const rowDeptName = matchedDept?.name || sharedSpec.department || defaultDept.name;
        const rowManager = matchedDept
          ? inferResponsibleManager({
              departmentName: matchedDept.name,
              categoryNo: sharedSpec.categoryNo,
              allEquipment,
              departments,
              staff
            })?.value.name || matchedDept.defaultManager || sharedSpec.manager || ''
          : sharedSpec.manager || '';

        next.push(
          createUnitRow(next.length, {
            sn: item.sn,
            assetNo: item.assetNo || formatSequentialAssetNo(assetPrefix, assetStartSeq + next.length, padW),
            ipAddress: item.ipAddress || '',
            hostname: item.hostname || '',
            manufactureDate: item.manufactureDate || sharedSpec.manufactureDate || shiftIsoDate(inboundDate, -30),
            manufactureSource: item.manufactureSource || '默认推算',
            manualManufactureDate: item.manufactureSource !== '默认推算',
            department: rowDeptName,
            building: matchedDept?.buildingName || sharedSpec.building || '',
            floor: matchedDept?.defaultFloor || sharedSpec.floor || '',
            nursePhone: matchedDept?.nursePhone || sharedSpec.nursePhone || '',
            usageLocation: item.usageLocation || sharedSpec.usageLocation || '',
            manager: rowManager,
            manualDepartment: Boolean(matchedDept),
            manualManager: Boolean(matchedDept),
            manualLocation: Boolean(item.usageLocation)
          })
        );
      }

      setBatchQuantityInput(next.length);
      return recalculateBatchInternalNos(
        next,
        {
          category: sharedSpec.category,
          level2Category: sharedSpec.level2Category,
          name: sharedSpec.name
        },
        allEquipment
      );
    });

    setPasteRawText('');
    setShowPastePanel(false);
    setScanFeedback({
      type: 'success',
      text:
        intakeDomain === 'terminal'
          ? `已从装箱单粘贴展开 ${items.length} 台终端明细，流水号与归属科室已自动编排。`
          : `已从装箱单粘贴展开 ${items.length} 台设备明细，资产编号与科内号已自动顺序编排。`
    });
  };

  // 同批跨科室快速拆分（将前 N 台仍归属默认科室的设备划拨到目标科室）
  const handleQuickSplitDepartment = () => {
    if (!splitTargetDept) return;
    const targetDeptObj = departments.find(d => d.name === splitTargetDept);
    if (!targetDeptObj) return;
    const countToAssign = Math.max(1, Math.min(unitRows.length, splitCount || 1));

    const smartMgr =
      inferResponsibleManager({
        departmentName: targetDeptObj.name,
        categoryNo: sharedSpec.categoryNo,
        allEquipment,
        departments,
        staff
      })?.value.name ||
      targetDeptObj.defaultManager ||
      sharedSpec.manager ||
      '';

    setUnitRows(prev => {
      let remaining = countToAssign;
      // 优先分配尚未手工拆分科室的行；不够再从尾部未匹配目标科室的行取
      const next = prev.map(row => {
        if (remaining > 0 && !row.manualDepartment && row.department !== targetDeptObj.name) {
          remaining -= 1;
          return {
            ...row,
            department: targetDeptObj.name,
            building: targetDeptObj.buildingName || '',
            floor: targetDeptObj.defaultFloor || '',
            nursePhone: targetDeptObj.nursePhone || '',
            usageLocation: splitTargetLocation.trim() || row.usageLocation,
            manager: smartMgr,
            manualDepartment: true,
            manualManager: false,
            manualLocation: Boolean(splitTargetLocation.trim()) || row.manualLocation
          };
        }
        return row;
      });
      if (remaining > 0) {
        for (let i = next.length - 1; i >= 0 && remaining > 0; i--) {
          if (next[i].department !== targetDeptObj.name) {
            remaining -= 1;
            next[i] = {
              ...next[i],
              department: targetDeptObj.name,
              building: targetDeptObj.buildingName || '',
              floor: targetDeptObj.defaultFloor || '',
              nursePhone: targetDeptObj.nursePhone || '',
              usageLocation: splitTargetLocation.trim() || next[i].usageLocation,
              manager: smartMgr,
              manualDepartment: true,
              manualManager: false,
              manualLocation: Boolean(splitTargetLocation.trim()) || next[i].manualLocation
            };
          }
        }
      }
      return recalculateBatchInternalNos(
        next,
        {
          category: sharedSpec.category,
          level2Category: sharedSpec.level2Category,
          name: sharedSpec.name
        },
        allEquipment
      );
    });

    setShowSplitPanel(false);
    setScanFeedback({
      type: 'success',
      text: `已将 ${countToAssign} 台划拨至「${targetDeptObj.name}」，楼宇/责任人及科室内部序号已同步重算。`
    });
  };

  // 无 SN 批量补全临时号（光学视管/小器械）
  const handleFillTempSns = () => {
    const compactDate = inboundDate.replace(/-/g, '');
    const batchTail = intakeBatchNo.slice(-3);
    setUnitRows(prev =>
      prev.map((row, idx) =>
        row.sn.trim()
          ? row
          : {
              ...row,
              sn: `TMP-${compactDate}-${batchTail}-${String(idx + 1).padStart(2, '0')}`
            }
      )
    );
  };

  // 重排全部资产编号与各科室内部编号
  const handleRenumberAssetAndInternal = () => {
    setUnitRows(prev => {
      const renumbered = prev.map((row, idx) => ({
        ...row,
        assetNo: formatSequentialAssetNo(assetPrefix, assetStartSeq + idx)
      }));
      return recalculateBatchInternalNos(
        renumbered,
        {
          category: sharedSpec.category,
          level2Category: sharedSpec.level2Category,
          name: sharedSpec.name
        },
        allEquipment
      );
    });
  };

  // 更新单行字段（SN 变更支持 UDI 自动拆解；科室变更自动联动楼宇/楼层/责任人/科内号）
  const handleUpdateUnitRow = (rowKey: string, patch: Partial<BatchIntakeUnitRow>) => {
    setUnitRows(prev => {
      let needRecalcInternal = false;
      const next = prev.map(row => {
        if (row.rowKey !== rowKey) return row;
        const updated: BatchIntakeUnitRow = { ...row, ...patch };

        if (patch.department !== undefined && patch.department !== row.department) {
          needRecalcInternal = true;
          const deptObj = departments.find(d => d.name === patch.department);
          if (deptObj) {
            updated.building = deptObj.buildingName || '';
            updated.floor = deptObj.defaultFloor || '';
            updated.nursePhone = deptObj.nursePhone || '';
            const smartMgr =
              inferResponsibleManager({
                departmentName: deptObj.name,
                categoryNo: sharedSpec.categoryNo,
                allEquipment,
                departments,
                staff
              })?.value.name ||
              deptObj.defaultManager ||
              row.manager;
            updated.manager = smartMgr;
          }
          updated.manualDepartment = true;
        }
        return updated;
      });

      return needRecalcInternal
        ? recalculateBatchInternalNos(
            next,
            {
              category: sharedSpec.category,
              level2Category: sharedSpec.level2Category,
              name: sharedSpec.name
            },
            allEquipment
          )
        : next;
    });
  };

  const handleRowSnChange = (rowKey: string, rawVal: string) => {
    const contractSigned = smartInference.matchedContract?.contract.signedDate;
    const parsed = parseScannedSnOrUdi(rawVal, inboundDate, contractSigned);
    const hasExplicitDate = parsed.manufactureSource !== '默认推算';
    handleUpdateUnitRow(rowKey, {
      sn: parsed.isUdi ? parsed.sn : rawVal,
      ...(hasExplicitDate
        ? {
            manufactureDate: parsed.manufactureDate,
            manufactureSource: parsed.manufactureSource,
            manualManufactureDate: true
          }
        : {})
    });
  };

  const handleDuplicateRow = (rowKey: string) => {
    setIntakeMode('batch');
    setUnitRows(prev => {
      const idx = prev.findIndex(r => r.rowKey === rowKey);
      if (idx < 0 || prev.length >= 200) return prev;
      const src = prev[idx];
      const copy: BatchIntakeUnitRow = {
        ...src,
        rowKey: createRowKey(),
        sn: '',
        codeId: '',
        assetNo: formatSequentialAssetNo(assetPrefix, assetStartSeq + prev.length)
      };
      const next = [...prev.slice(0, idx + 1), copy, ...prev.slice(idx + 1)];
      setBatchQuantityInput(next.length);
      return recalculateBatchInternalNos(
        next,
        {
          category: sharedSpec.category,
          level2Category: sharedSpec.level2Category,
          name: sharedSpec.name
        },
        allEquipment
      );
    });
  };

  const handleDeleteRow = (rowKey: string) => {
    setUnitRows(prev => {
      if (prev.length <= 1) return prev;
      const next = prev.filter(r => r.rowKey !== rowKey);
      setBatchQuantityInput(next.length);
      return recalculateBatchInternalNos(
        next,
        {
          category: sharedSpec.category,
          level2Category: sharedSpec.level2Category,
          name: sharedSpec.name
        },
        allEquipment
      );
    });
  };

  // 将默认科室与空间同步应用到所有明细行（解除单行科室锁定）
  const handleSyncDefaultDeptToAllRows = () => {
    setUnitRows(prev => {
      const synced = prev.map(row => ({
        ...row,
        department: sharedSpec.department || defaultDept.name,
        building: sharedSpec.building || '',
        floor: sharedSpec.floor || '',
        nursePhone: sharedSpec.nursePhone || '',
        usageLocation: sharedSpec.usageLocation || '',
        manager: sharedSpec.manager || '',
        manualDepartment: false,
        manualManager: false,
        manualLocation: false
      }));
      return recalculateBatchInternalNos(
        synced,
        {
          category: sharedSpec.category,
          level2Category: sharedSpec.level2Category,
          name: sharedSpec.name
        },
        allEquipment
      );
    });
  };

  // 调用服务端 AI 深度识别补全（带实时过程提示与瞬时热身自动重连）
  const handleAiDeepInfer = async () => {
    if (!hasAiInferInput) {
      return;
    }
    setIsAiInferring(true);
    setAiInferBanner(null);
    setAiInferElapsedMs(0);
    setAiInferStage('1/3 正在整理本院台账与 NMPA 分类候选...');
    const startedAt = Date.now();
    const timer = window.setInterval(() => {
      setAiInferElapsedMs(Date.now() - startedAt);
    }, 100);

    try {
      const engineeringPool = staff
        .filter(
          s =>
            s.status === 'active' &&
            (s.stakeholderCategory === 'hospital_engineering' ||
              s.role === '维修工程师' ||
              s.role === '设备管理员' ||
              s.isEquipmentAdmin)
        )
        .slice(0, 25)
        .map(s => ({
          name: s.name,
          departmentName: s.departmentName,
          role: s.role,
          specialties: s.specialties || []
        }));

      const payloadBody = JSON.stringify({
        name: sharedSpec.name || '',
        model: sharedSpec.model || '',
        sn: primaryRowSn,
        manufacturer: sharedSpec.manufacturer || '',
        registrationNo: sharedSpec.registrationNo || '',
        usageLocation: sharedSpec.usageLocation || sharedSpec.location || '',
        inboundDate,
        categoryCandidates: activeCategoryMaster.map(c => ({
          id: c.id,
          categoryCode: c.categoryCode,
          categoryName: c.categoryName,
          level1Name: c.level1Name,
          level2Name: c.level2Name
        })),
        departmentNames: departments.map(d => d.name),
        engineerCandidates: engineeringPool
      });

      setAiInferStage('2/3 正在调用 AI 深度推理分类、科室与使用年限...');
      let res: Response | null = null;
      let json: any = null;
      for (let attempt = 1; attempt <= 2; attempt += 1) {
        res = await fetch('/api/equipment/smart-intake-infer', {
          method: 'POST',
          credentials: 'same-origin',
          headers: {
            'Content-Type': 'application/json',
            Accept: 'application/json'
          },
          body: payloadBody
        });
        const contentType = (res.headers.get('content-type') || '').toLowerCase();
        if (contentType.includes('text/html') && attempt < 2) {
          setAiInferStage('检测到服务端热身中，正在自动重连...');
          await fetch('/api/health', { method: 'GET', credentials: 'same-origin', cache: 'no-store' }).catch(() => null);
          await new Promise(resolve => window.setTimeout(resolve, 1000));
          setAiInferStage('2/3 正在重新调用 AI 深度推理...');
          continue;
        }
        json = await parseApiJsonResponse<any>(res, 'AI 深度智能补全失败');
        break;
      }
      if (!res || !res.ok || !json?.success || !json?.data) {
        throw new Error(json?.error || 'AI 深度智能补全失败');
      }

      setAiInferStage('3/3 正在匹配目录并回填左侧表单...');
      const ai = json.data;
      const matchedMaster =
        (ai.categoryMasterId && activeCategoryMaster.find(c => c.id === ai.categoryMasterId)) ||
        (ai.categoryCode &&
          activeCategoryMaster.find(
            c =>
              c.categoryCode === String(ai.categoryCode).padStart(2, '0') &&
              (ai.level2Category
                ? c.level2Name.includes(ai.level2Category) || ai.level2Category.includes(c.level2Name)
                : true)
          )) ||
        (ai.categoryCode &&
          activeCategoryMaster.find(c => c.categoryCode === String(ai.categoryCode).padStart(2, '0')));

      const matchedDept = ai.recommendedDepartment
        ? departments.find(
            d => d.name === ai.recommendedDepartment || d.name.includes(ai.recommendedDepartment)
          )
        : undefined;

      const aiMfgDate = normalizeToIsoDate(ai.manufactureDate, '');

      setSharedSpec(prev => ({
        ...prev,
        ...(matchedMaster
          ? {
              categoryNo: matchedMaster.categoryCode,
              category: matchedMaster.categoryName,
              level1No: matchedMaster.level1Code,
              level1Category: matchedMaster.level1Name,
              level2No: matchedMaster.level2Code,
              level2Category: matchedMaster.level2Name,
              riskClass: ai.riskClass || matchedMaster.riskClass,
              depreciationYears: matchedMaster.defaultDepreciationYears || prev.depreciationYears
            }
          : ai.categoryCode
          ? (() => {
              const code = String(ai.categoryCode).padStart(2, '0');
              const mainMeta = NMPA_22_MAIN_CATEGORIES.find(m => m.code === code);
              return {
                categoryNo: code,
                category: mainMeta ? mainMeta.name : `${code} ${ai.level1Category || ''}`.trim(),
                level1No: `${code}-01`,
                level1Category: ai.level1Category || mainMeta?.shortName || prev.level1Category,
                level2No: '01',
                level2Category: ai.level2Category || ai.level1Category || prev.level2Category
              };
            })()
          : {}),
        ...(matchedDept
          ? {
              department: matchedDept.name,
              building: matchedDept.buildingName || prev.building,
              floor: matchedDept.defaultFloor || prev.floor,
              nursePhone: matchedDept.nursePhone || prev.nursePhone
            }
          : {}),
        ...(ai.recommendedManager ? { manager: ai.recommendedManager } : {}),
        ...(!prev.manufacturer?.trim() && ai.suggestedManufacturer
          ? { manufacturer: ai.suggestedManufacturer }
          : {}),
        ...(aiMfgDate ? { manufactureDate: aiMfgDate } : {}),
        ...(ai.productValidityYears && Number(ai.productValidityYears) > 0
          ? { productValidity: String(ai.productValidityYears) }
          : {})
      }));

      setManualOverrides(prev => ({
        ...prev,
        ...(matchedMaster || ai.categoryCode ? { category: true } : {}),
        ...(matchedDept ? { department: true } : {}),
        ...(ai.recommendedManager ? { manager: true } : {}),
        ...(aiMfgDate ? { manufactureDate: true } : {})
      }));
      if (aiMfgDate) {
        setManufactureSourceTag('AI识别');
      }

      const summaryParts = [
        matchedMaster
          ? `分类「${matchedMaster.categoryName} / ${matchedMaster.level1Name} / ${matchedMaster.level2Name}」`
          : ai.categoryCode
          ? `大类 ${String(ai.categoryCode).padStart(2, '0')}`
          : '',
        matchedDept ? `科室「${matchedDept.name}」` : '',
        ai.recommendedManager ? `责任人「${ai.recommendedManager}」` : '',
        aiMfgDate ? `出厂日 ${aiMfgDate}` : ''
      ].filter(Boolean);

      setAiInferBanner({
        type: 'success',
        text: `AI 深度补全完成：${summaryParts.join(' · ') || '已更新推荐字段'}`
      });
    } catch (err: any) {
      setAiInferBanner({
        type: 'error',
        text: err?.message || 'AI 深度识别暂不可用，当前已启用本地规则引擎自动识别。'
      });
    } finally {
      window.clearInterval(timer);
      setIsAiInferring(false);
      setAiInferStage('');
    }
  };

  // 重置清空整个工作台
  const handleResetWorkspace = () => {
    const freshToday = getTodayIsoDate();
    const freshSuggest = suggestAssetNoPrefixAndStart(allEquipment, freshToday);
    const year = freshToday.slice(0, 4);
    const nextBatchPrefix =
      intakeDomain === 'terminal' ? 'ZD' : intakeDomain === 'non_medical' ? 'FY' : 'RK';
    const nextPrefix =
      intakeDomain === 'terminal'
        ? `ZD-${year}-`
        : intakeDomain === 'non_medical'
        ? `NM-${year}-`
        : freshSuggest.prefix;
    const nextStart = intakeDomain === 'terminal' ? existingTerminals.length + 1 : freshSuggest.startSeq;
    const padW = intakeDomain === 'terminal' ? 4 : 5;

    setIntakeBatchNo(generateIntakeBatchNo(freshToday, nextBatchPrefix));
    setInboundDate(freshToday);
    setAssetPrefix(nextPrefix);
    setAssetStartSeq(nextStart);
    setManualOverrides({});
    setManualNonMedicalSubCat(false);
    setManualTerminalType(false);
    setNonMedicalCertNo('');
    setNonMedicalSpecialTag('');
    setNonMedicalNextMaintDate(addMonthsToDate(freshToday, 6));
    setTerminalCpuSpec('');
    setTerminalNotes('');
    setManufactureSourceTag('默认推算');
    setAiInferBanner(null);
    setScanFeedback(null);
    setFormError(null);
    setPendingVisualBindings(null);
    setOcrFilledFields({});
    setSharedSpec({
      assetOwnership: '医院自有',
      categoryNo: '',
      category: '',
      level1No: '',
      level1Category: '',
      level2No: '',
      level2Category: '',
      name: '',
      model: '',
      manufacturer: '',
      registrationNo: '',
      purchasePrice: 0,
      productValidity: '10',
      status: '正常运行',
      contractNo: '',
      purchaseDate: freshToday,
      manufactureDate: shiftIsoDate(freshToday, -30),
      enableDate: freshToday,
      department: defaultDept.name,
      building: defaultDept.buildingName,
      floor: defaultDept.defaultFloor,
      nursePhone: defaultDept.nursePhone,
      manager: defaultDept.defaultManager,
      usageLocation: '',
      location: '',
      calibration: intakeDomain === 'non_medical' ? 'No' : 'Yes',
      calibrationUnit: '市级'
    });
    setUnitRows([
      {
        rowKey: createRowKey(),
        assetNo: formatSequentialAssetNo(nextPrefix, nextStart, padW),
        sn: '',
        internalNo: '1',
        manufactureDate: shiftIsoDate(freshToday, -30),
        manufactureSource: '默认推算',
        department: defaultDept.name,
        building: defaultDept.buildingName || '',
        floor: defaultDept.defaultFloor || '',
        nursePhone: defaultDept.nursePhone || '',
        usageLocation: '',
        manager: defaultDept.defaultManager || '',
        purchasePrice: 0,
        codeId: '',
        ipAddress: '',
        hostname: ''
      }
    ]);
    setBatchQuantityInput(1);
    clearCurrentDraft(intakeDomain);
    setRestorableDraft(null);
    setFallbackNotice(null);
  };

  // 重试单笔本地离线兜底队列入库单
  const handleRetryOfflineItem = async (item: OfflineIntakeQueueItem) => {
    if (retryingQueueId || retryingAllOffline) return;
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      setFallbackNotice({ type: 'warning', text: '当前仍处于离线状态，请待网络恢复后再执行补传。' });
      return;
    }
    setRetryingQueueId(item.id);
    setFormError(null);
    try {
      if (item.kind === 'terminal') {
        if (!onSubmitTerminalBatch) {
          throw new Error('当前页面未接入终端入库通道');
        }
        await onSubmitTerminalBatch(item.payload);
      } else {
        await onSubmitBatch(item.payload);
      }
      const nextQueue = removeOfflineIntakeItem(item.id);
      setOfflineQueue(nextQueue);
      setFallbackNotice({
        type: 'success',
        text: `批次 ${item.intakeBatchNo}（${item.summaryTitle} × ${item.itemCount} 台）已补传成功并清理本地暂存。`
      });
    } catch (err: any) {
      const msg = err?.message || '补传失败，仍保留在本地待补传队列中';
      const nextQueue = updateOfflineIntakeError(item.id, msg);
      setOfflineQueue(nextQueue);
      setFallbackNotice({ type: 'warning', text: `批次 ${item.intakeBatchNo} 补传未成功：${msg}` });
    } finally {
      setRetryingQueueId(null);
    }
  };

  // 一键按序补传全部本地离线兜底入库单
  const handleRetryAllOffline = async () => {
    if (retryingAllOffline || offlineQueue.length === 0) return;
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      setFallbackNotice({ type: 'warning', text: '当前仍处于离线状态，请待网络恢复后再执行补传。' });
      return;
    }
    setRetryingAllOffline(true);
    setFormError(null);
    let successCount = 0;
    let failCount = 0;
    const snapshotList = [...offlineQueue];
    for (const item of snapshotList) {
      setRetryingQueueId(item.id);
      try {
        if (item.kind === 'terminal') {
          if (!onSubmitTerminalBatch) throw new Error('终端通道未就绪');
          await onSubmitTerminalBatch(item.payload);
        } else {
          await onSubmitBatch(item.payload);
        }
        removeOfflineIntakeItem(item.id);
        successCount += 1;
      } catch (err: any) {
        updateOfflineIntakeError(item.id, err?.message || '补传失败');
        failCount += 1;
      }
    }
    setRetryingQueueId(null);
    setRetryingAllOffline(false);
    setOfflineQueue(listOfflineIntakeQueue());
    if (failCount === 0) {
      setFallbackNotice({
        type: 'success',
        text: `已全部补传成功（共 ${successCount} 笔），本地待补传队列已清空。`
      });
    } else {
      setFallbackNotice({
        type: 'warning',
        text: `补传完成：成功 ${successCount} 笔，失败 ${failCount} 笔（失败项已继续保留在本地队列）。`
      });
    }
  };

  const handleRemoveOfflineItem = (id: string) => {
    setOfflineQueue(removeOfflineIntakeItem(id));
  };

  // 最终校验并提交（医疗器械 / 非医设备 / 电脑及PDA终端 统一原子批量入库闭环）
  const handleSubmit = async (autoMintAndPrint: boolean) => {
    if (!sharedSpec.name?.trim()) {
      setFormError(
        intakeDomain === 'terminal'
          ? '请填写终端名称（如：联想台式计算机 / 优博讯移动护理PDA）后再提交入库。'
          : '请填写设备名称后再提交入库。'
      );
      return;
    }
    if (inBatchDupKeys.size > 0) {
      setFormError('明细清单中存在重复的出厂序列号 (SN)，请先修改红色标注行后再提交。');
      return;
    }
    setFormError(null);

    const effectiveInbound = normalizeToIsoDate(inboundDate, getTodayIsoDate());
    const finalEnableDate = normalizeToIsoDate(sharedSpec.enableDate, effectiveInbound);
    const activeRows = intakeMode === 'single' ? unitRows.slice(0, 1) : unitRows;
    const compactDate = effectiveInbound.replace(/-/g, '');
    const batchTail = intakeBatchNo.slice(-3);

    // 通道 A：电脑及 PDA 终端批量/单台入库
    if (intakeDomain === 'terminal') {
      if (!onSubmitTerminalBatch) {
        setFormError('当前页面未接入终端批量入库通道，请返回终端台账重试。');
        return;
      }
      const preparedTerminals: Partial<TerminalAssetRecord>[] = activeRows.map((row, idx) => {
        const finalSn =
          row.sn.trim() || `TMP-ZD-${compactDate}-${batchTail}-${String(idx + 1).padStart(2, '0')}`;
        return {
          name: sharedSpec.name?.trim() || '院内信息终端',
          terminalType,
          model: sharedSpec.model?.trim() || '-',
          manufacturer: sharedSpec.manufacturer?.trim() || undefined,
          sn: finalSn,
          serialFlowNo:
            row.assetNo.trim() || formatSequentialAssetNo(assetPrefix, assetStartSeq + idx, 4),
          department: row.department || sharedSpec.department || defaultDept.name || '信息科',
          location: row.usageLocation || sharedSpec.usageLocation || undefined,
          custodian: row.manager || sharedSpec.manager || undefined,
          ipAddress: row.ipAddress?.trim() || undefined,
          hostname: row.hostname?.trim() || undefined,
          hostLevel: terminalHostLevel || undefined,
          displayInterface: terminalDisplayInterface || undefined,
          cpuSpec: terminalCpuSpec.trim() || undefined,
          osVersion: terminalOsVersion.trim() || undefined,
          networkZone: terminalNetworkZone.trim() || undefined,
          enableDate: finalEnableDate,
          status: terminalStatus,
          notes: terminalNotes.trim() || undefined
        };
      });

      const terminalPayload: TerminalBatchIntakeSubmitPayload = {
        items: preparedTerminals,
        intakeBatchNo,
        autoMintAndPrint
      };

      // 断网立即走本地兜底队列，避免提交阻塞或丢失
      if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        const queued = enqueueOfflineIntake({
          kind: 'terminal',
          payload: terminalPayload,
          lastError: '离线自动暂存'
        });
        setOfflineQueue(listOfflineIntakeQueue());
        handleResetWorkspace();
        setFallbackNotice({
          type: 'warning',
          text: queued.saved
            ? `当前已断网，批次 ${terminalPayload.intakeBatchNo}（${preparedTerminals.length} 台终端）已安全转入本地待补传队列，联网后可一键补传。`
            : '当前已断网且浏览器存储空间不足，请保持当前页面勿关闭，联网后重试。'
        });
        return;
      }

      setIsSubmitting(true);
      try {
        await onSubmitTerminalBatch(terminalPayload);
        // 提交成功后立即清理当前域本地草稿
        clearCurrentDraft('terminal');
      } catch (err: any) {
        if (isNetworkOrTimeoutError(err)) {
          const queued = enqueueOfflineIntake({
            kind: 'terminal',
            payload: terminalPayload,
            lastError: err?.message || '弱网请求超时'
          });
          setOfflineQueue(listOfflineIntakeQueue());
          if (queued.saved) {
            handleResetWorkspace();
            setFallbackNotice({
              type: 'warning',
              text: `弱网/连接超时，批次 ${terminalPayload.intakeBatchNo}（${preparedTerminals.length} 台终端）已自动转入本地待补传队列兜底，恢复网络后点击「立即补传」即可。`
            });
          } else {
            setFormError(err?.message || '网络异常，请保持页面并稍后重试。');
          }
        } else {
          setFormError(err?.message || '终端入库提交失败，请重试。');
        }
      } finally {
        setIsSubmitting(false);
      }
      return;
    }

    // 通道 B：医疗器械 / 非医设备批量入库
    const finalPurchaseDate = normalizeToIsoDate(
      sharedSpec.purchaseDate,
      smartInference.purchaseDate.value || effectiveInbound
    );
    const nonMedMeta = NON_MEDICAL_SUBCATEGORY_META[nonMedicalSubCat];

    const preparedItems: Partial<MedicalEquipment>[] = activeRows.map((row, idx) => {
      const finalSn =
        row.sn.trim() || `TMP-${compactDate}-${batchTail}-${String(idx + 1).padStart(2, '0')}`;
      const finalMfg = normalizeToIsoDate(
        row.manufactureDate,
        sharedSpec.manufactureDate || shiftIsoDate(finalPurchaseDate, -30)
      );

      const baseItem: MedicalEquipment = {
        ...(sharedSpec as MedicalEquipment),
        id: '',
        intakeBatchNo,
        fixedAssetInboundVoucherNo: intakeBatchNo,
        assetNo: row.assetNo.trim() || formatSequentialAssetNo(assetPrefix, assetStartSeq + idx),
        sn: finalSn,
        internalNo: row.internalNo.trim() || String(idx + 1),
        codeId: row.codeId.trim() || '',
        manufactureDate: finalMfg,
        purchaseDate: finalPurchaseDate,
        enableDate: finalEnableDate,
        contractNo: sharedSpec.contractNo?.trim() || undefined,
        department: row.department || sharedSpec.department || defaultDept.name,
        building: row.building || sharedSpec.building || '',
        floor: row.floor || sharedSpec.floor || '',
        nursePhone: row.nursePhone || sharedSpec.nursePhone || '',
        usageLocation: row.usageLocation || sharedSpec.usageLocation || '',
        location: row.usageLocation || sharedSpec.usageLocation || '',
        manager: row.manager || sharedSpec.manager || '',
        purchasePrice: Number(row.purchasePrice ?? sharedSpec.purchasePrice ?? 0),
        repairCount: 0,
        repairRecords: [],
        statusLogs: []
      };

      if (intakeDomain === 'non_medical') {
        const nonMedItem: MedicalEquipment = {
          ...baseItem,
          assetCategoryType: 'non_medical_special',
          categoryNo: '99',
          category: '99 非医特殊设备',
          level1No: '99-01',
          level1Category: nonMedMeta.shortLabel,
          level2No: '01',
          level2Category: nonMedMeta.label,
          registrationNo: '',
          nonMedicalSubCategory: nonMedicalSubCat,
          nonMedicalCertType,
          nonMedicalCertNo: nonMedicalCertNo.trim() || undefined,
          specialTag: nonMedicalSpecialTag.trim() || nonMedMeta.shortLabel,
          nextMaintenanceDate: nonMedicalNextMaintDate || addMonthsToDate(effectiveInbound, 6),
          calibration: 'No',
          calibrationType: '免计量',
          feePolicy: 'none'
        };
        return enrichEquipmentWithMasterData(nonMedItem, departments, false);
      }

      const withMaster = enrichEquipmentWithMasterData(baseItem, departments, false);
      return enrichEquipmentWithMetrologyPolicy(withMaster, activeCatalogue);
    });

    const equipmentPayload: EquipmentBatchIntakeSubmitPayload = {
      domain: intakeDomain === 'non_medical' ? 'non_medical' : 'medical',
      items: preparedItems,
      intakeBatchNo,
      autoMintAndPrint,
      visualBindings:
        pendingVisualBindings && pendingVisualBindings.photos.length > 0
          ? {
              photos: pendingVisualBindings.photos,
              profilePatch: pendingVisualBindings.profilePatch,
              applyToAllUnits: applyVisualsToAllUnits
            }
          : undefined
    };

    // 断网立即走本地兜底队列，保障数据不丢且不阻塞后续登记
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      const queued = enqueueOfflineIntake({
        kind: 'equipment',
        payload: equipmentPayload,
        lastError: '离线自动暂存'
      });
      setOfflineQueue(listOfflineIntakeQueue());
      handleResetWorkspace();
      setFallbackNotice({
        type: 'warning',
        text: queued.saved
          ? `当前已断网，批次 ${equipmentPayload.intakeBatchNo}（${preparedItems.length} 台）已安全转入本地待补传队列${
              queued.item.strippedPhotosCount ? '（超大原图已略过，结构化字段完整保留）' : ''
            }，联网后可一键补传。`
          : '当前已断网且浏览器存储空间不足，请保持当前页面勿关闭，联网后重试。'
      });
      return;
    }

    setIsSubmitting(true);
    try {
      await onSubmitBatch(equipmentPayload);
      // 提交成功后立即清理当前域本地草稿
      clearCurrentDraft(intakeDomain);
    } catch (err: any) {
      if (isNetworkOrTimeoutError(err)) {
        const queued = enqueueOfflineIntake({
          kind: 'equipment',
          payload: equipmentPayload,
          lastError: err?.message || '弱网请求超时'
        });
        setOfflineQueue(listOfflineIntakeQueue());
        if (queued.saved) {
          handleResetWorkspace();
          setFallbackNotice({
            type: 'warning',
            text: `弱网/连接超时，批次 ${equipmentPayload.intakeBatchNo}（${preparedItems.length} 台）已自动转入本地待补传队列兜底${
              queued.item.strippedPhotosCount ? '（超大原图已略过，结构化字段完整保留）' : ''
            }，恢复网络后点击「立即补传」即可。`
          });
        } else {
          setFormError(err?.message || '网络异常，请保持页面并稍后重试。');
        }
      } else {
        setFormError(err?.message || '入库提交失败，请重试。');
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  const filteredRoomsForDept = useMemo(
    () =>
      rooms.filter(
        r => r.departmentName === sharedSpec.department || r.buildingName === sharedSpec.building
      ),
    [rooms, sharedSpec.department, sharedSpec.building]
  );

  const singleRow = unitRows[0];

  const clearOcrFlag = (key: string) => {
    setOcrFilledFields(prev => {
      if (!prev[key]) return prev;
      const next = { ...prev };
      delete next[key];
      return next;
    });
  };

  // 右侧铭牌/外观识别完成后，直接将识别结果回填至左侧对应输入框并标记来源
  const handleSidebarNameplateApply = (payload: NameplateApplyPayload) => {
    const patch = payload.equipmentPatch;
    const ocrMfg = normalizeToIsoDate(patch.manufactureDate, '');
    const filledKeys: Record<string, boolean> = {};

    setSharedSpec(prev => {
      const next: Partial<MedicalEquipment> = { ...prev };
      if (patch.name?.trim()) {
        next.name = patch.name.trim();
        filledKeys.name = true;
      }
      if (patch.model?.trim()) {
        next.model = patch.model.trim();
        filledKeys.model = true;
      }
      if (patch.manufacturer?.trim()) {
        next.manufacturer = patch.manufacturer.trim();
        filledKeys.manufacturer = true;
      }
      if (patch.registrationNo?.trim()) {
        next.registrationNo = patch.registrationNo.trim();
        filledKeys.registrationNo = true;
      }
      if (patch.categoryNo && !manualOverrides.category) {
        next.categoryNo = patch.categoryNo;
        next.category = patch.category;
        next.level1No = patch.level1No;
        next.level1Category = patch.level1Category;
        next.level2No = patch.level2No;
        next.level2Category = patch.level2Category;
        filledKeys.category = true;
      }
      if (ocrMfg) {
        next.manufactureDate = ocrMfg;
        filledKeys.manufactureDate = true;
      }
      if (patch.imageUrl) {
        next.imageUrl = patch.imageUrl;
      }
      next.enableDate = prev.enableDate || inboundDate;
      return next;
    });

    if (patch.sn?.trim() && unitRows[0]) {
      handleRowSnChange(unitRows[0].rowKey, patch.sn.trim());
      filledKeys.sn = true;
    }
    if (ocrMfg) {
      setManufactureSourceTag('铭牌识别');
      markManual('manufactureDate');
    }
    if (Object.keys(filledKeys).length > 0) {
      setOcrFilledFields(prev => ({ ...prev, ...filledKeys }));
    }
    if (payload.bindingPhotos.length > 0) {
      setPendingVisualBindings({
        photos: payload.bindingPhotos,
        profilePatch: payload.profilePatch
      });
    }
  };

  // 折叠选填区摘要（展示当前已自动填充的默认值，减少视觉干扰）
  const optionalSummaryText = useMemo(() => {
    const parts: string[] = [];
    if (intakeDomain === 'terminal') {
      if (terminalCpuSpec.trim()) parts.push(`配置 ${terminalCpuSpec.trim()}`);
      if (terminalDisplayInterface) parts.push(`接口 ${terminalDisplayInterface}`);
      if (terminalNetworkZone.trim()) parts.push(terminalNetworkZone.trim());
      if (sharedSpec.enableDate) parts.push(`启用 ${sharedSpec.enableDate}`);
      if (sharedSpec.building) parts.push(`${sharedSpec.building}${sharedSpec.floor ? ` ${sharedSpec.floor}` : ''}`);
    } else {
      if (sharedSpec.contractNo) parts.push(`合同 ${sharedSpec.contractNo}`);
      if (sharedSpec.purchaseDate) parts.push(`购入 ${sharedSpec.purchaseDate}`);
      if (sharedSpec.manufactureDate) parts.push(`出厂 ${sharedSpec.manufactureDate}`);
      if (sharedSpec.enableDate) parts.push(`启用 ${sharedSpec.enableDate}`);
      if (sharedSpec.assetOwnership) parts.push(sharedSpec.assetOwnership);
      if (sharedSpec.building) parts.push(`${sharedSpec.building}${sharedSpec.floor ? ` ${sharedSpec.floor}` : ''}`);
    }
    return parts.join(' · ');
  }, [
    intakeDomain,
    terminalCpuSpec,
    terminalDisplayInterface,
    terminalNetworkZone,
    sharedSpec.contractNo,
    sharedSpec.purchaseDate,
    sharedSpec.manufactureDate,
    sharedSpec.enableDate,
    sharedSpec.assetOwnership,
    sharedSpec.building,
    sharedSpec.floor
  ]);

  const renderFillHint = (ocrKey: string, smartHint?: string) => {
    if (ocrFilledFields[ocrKey]) {
      return (
        <span className="text-[10px] font-normal text-emerald-600 dark:text-emerald-400 whitespace-nowrap">
          已识物回填
        </span>
      );
    }
    if (smartHint) {
      return (
        <span className="text-[10px] font-normal text-indigo-600 dark:text-indigo-400 whitespace-nowrap">
          {smartHint}
        </span>
      );
    }
    return null;
  };

  const hasMissingName = !sharedSpec.name?.trim();

  return (
    <div className="flex-1 min-h-0 flex flex-col bg-[var(--app-surface)] border border-[var(--app-border)] rounded-2xl overflow-hidden">
      {/* 顶部工作台标题栏（与下方左右工作区严格对齐 px-6） */}
      <div className="px-6 py-3.5 border-b border-[var(--app-border)] bg-[var(--app-surface)] flex flex-wrap items-center justify-between gap-3 shrink-0">
        <div className="min-w-0">
          <div className="flex items-center gap-2 text-[11px] text-[var(--app-text-muted)] mb-1">
            <button
              type="button"
              onClick={() =>
                onBackToTargetLedger ? onBackToTargetLedger(intakeDomain) : onBackToLedger()
              }
              className="hover:text-[var(--app-text)] transition-colors inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>
                {intakeDomain === 'terminal'
                  ? '电脑与终端台账'
                  : intakeDomain === 'non_medical'
                  ? '非医设备隔离台账'
                  : '医械台账'}
              </span>
            </button>
            <span aria-hidden="true">/</span>
            <span>左录右识 · 入库工作台</span>
          </div>
          <div className="flex flex-wrap items-center gap-x-3.5 gap-y-2">
            <h1 className="text-base font-semibold text-[var(--app-text)] tracking-tight whitespace-nowrap">
              {intakeDomain === 'terminal'
                ? '新增终端入库建档'
                : intakeDomain === 'non_medical'
                ? '新增非医设备入库登记'
                : '新增设备入库登记'}
            </h1>

            {/* 资产归口切换：医疗器械 / 非医设备 / 电脑及PDA终端 */}
            <div
              className="inline-flex items-center p-0.5 rounded-lg bg-[var(--app-bg)] border border-[var(--app-border)]"
              role="tablist"
              aria-label="资产归口切换"
            >
              {(
                [
                  { id: 'medical', label: '医疗器械' },
                  { id: 'non_medical', label: '非医设备' },
                  { id: 'terminal', label: '电脑及PDA终端' }
                ] as const
              ).map(tab => (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={intakeDomain === tab.id}
                  onClick={() => handleSwitchDomain(tab.id)}
                  className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                    intakeDomain === tab.id
                      ? 'bg-[var(--app-surface)] text-[var(--app-text)] shadow-xs'
                      : 'text-[var(--app-text-muted)] hover:text-[var(--app-text)]'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            <div className="flex items-center gap-1.5 text-xs text-[var(--app-text-muted)]">
              <span className="whitespace-nowrap">批次号</span>
              <input
                type="text"
                value={intakeBatchNo}
                onChange={e => setIntakeBatchNo(e.target.value)}
                aria-label="入库批次号"
                className="px-2 py-0.5 border border-[var(--app-border)] rounded bg-[var(--app-bg)] font-mono tabular-nums text-xs text-[var(--app-text)] w-32 focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2.5 shrink-0">
          {/* 单台 / 同型号批量 分段切换 */}
          <div
            className="inline-flex items-center p-0.5 rounded-lg bg-[var(--app-bg)] border border-[var(--app-border)]"
            role="tablist"
            aria-label="入库模式切换"
          >
            <button
              type="button"
              role="tab"
              aria-selected={intakeMode === 'single'}
              onClick={() => setIntakeMode('single')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                intakeMode === 'single'
                  ? 'bg-[var(--app-surface)] text-[var(--app-text)] shadow-xs'
                  : 'text-[var(--app-text-muted)] hover:text-[var(--app-text)]'
              }`}
            >
              单台入库
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={intakeMode === 'batch'}
              onClick={() => {
                setIntakeMode('batch');
                if (unitRows.length <= 1) {
                  handleSetBatchQuantity(Math.max(2, batchQuantityInput));
                }
              }}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                intakeMode === 'batch'
                  ? 'bg-[var(--app-surface)] text-[var(--app-text)] shadow-xs'
                  : 'text-[var(--app-text-muted)] hover:text-[var(--app-text)]'
              }`}
            >
              同型号批量 ({unitRows.length} 台)
            </button>
          </div>

          <button
            type="button"
            onClick={() =>
              onBackToTargetLedger ? onBackToTargetLedger(intakeDomain) : onBackToLedger()
            }
            className="px-3 py-1.5 text-xs font-medium border border-[var(--app-border)] rounded-lg text-[var(--app-text-muted)] hover:text-[var(--app-text)] hover:bg-[var(--app-bg)] transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            返回台账
          </button>
        </div>
      </div>

      {/* 主体双栏工作区：左侧手工录入与核对 + 右侧宽敞拍照识物与智能识别辅助 */}
      <div className="flex-1 min-h-0 grid grid-cols-1 xl:grid-cols-[minmax(0,1fr)_520px] 2xl:grid-cols-[minmax(0,1fr)_580px] overflow-hidden">
        {/* ==================== 左侧栏：手工录入与核对区 ==================== */}
        <div className="min-h-0 overflow-y-auto px-6 py-5 space-y-6 text-xs border-b xl:border-b-0 xl:border-r border-[var(--app-border)]">
          {/* 按需呈现：本地未提交草稿恢复 / 断网弱网兜底提示 / 待补传队列（常态隐藏，零视觉打扰） */}
          {(restorableDraft || fallbackNotice || !isOnline || offlineQueue.length > 0) && (
            <div className="space-y-2.5">
              {restorableDraft && (
                <div className="px-3.5 py-2.5 rounded-lg border border-indigo-200 dark:border-indigo-900/60 bg-indigo-50/70 dark:bg-indigo-950/30 flex flex-wrap items-center justify-between gap-2.5">
                  <div className="flex items-center gap-2 min-w-0 text-indigo-900 dark:text-indigo-200">
                    <History className="w-3.5 h-3.5 shrink-0 text-indigo-600 dark:text-indigo-400" />
                    <span className="truncate">
                      发现未提交草稿（{formatShortClock(restorableDraft.savedAt)}
                      {restorableDraft.sharedSpec.name?.trim()
                        ? ` · ${restorableDraft.sharedSpec.name.trim()}`
                        : ''}
                      {restorableDraft.unitRows.length > 1
                        ? ` · ${restorableDraft.unitRows.length} 台`
                        : ''}
                      ）
                    </span>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={handleRestoreDraft}
                      className="px-2.5 py-1 rounded-md bg-indigo-600 hover:bg-indigo-700 text-white text-[11px] font-medium cursor-pointer whitespace-nowrap transition-colors"
                    >
                      恢复草稿
                    </button>
                    <button
                      type="button"
                      onClick={handleDiscardRestorableDraft}
                      className="px-2 py-1 rounded-md border border-indigo-200 dark:border-indigo-800 text-[11px] text-indigo-700 dark:text-indigo-300 hover:bg-indigo-100/70 dark:hover:bg-indigo-900/40 cursor-pointer whitespace-nowrap transition-colors"
                    >
                      丢弃
                    </button>
                  </div>
                </div>
              )}

              {!isOnline && (
                <div className="px-3.5 py-2 rounded-lg border border-amber-200 dark:border-amber-900/60 bg-amber-50/80 dark:bg-amber-950/30 text-amber-900 dark:text-amber-200 flex items-center gap-2">
                  <WifiOff className="w-3.5 h-3.5 shrink-0 text-amber-600 dark:text-amber-400" />
                  <span>当前处于离线状态：录入内容自动本地防抖暂存，提交时将自动转入本地待补传队列。</span>
                </div>
              )}

              {fallbackNotice && (
                <div
                  className={`px-3.5 py-2 rounded-lg border flex items-center justify-between gap-2 ${
                    fallbackNotice.type === 'success'
                      ? 'border-emerald-200 dark:border-emerald-900/60 bg-emerald-50/80 dark:bg-emerald-950/30 text-emerald-800 dark:text-emerald-200'
                      : 'border-amber-200 dark:border-amber-900/60 bg-amber-50/80 dark:bg-amber-950/30 text-amber-900 dark:text-amber-200'
                  }`}
                >
                  <span className="leading-relaxed">{fallbackNotice.text}</span>
                  <button
                    type="button"
                    onClick={() => setFallbackNotice(null)}
                    className="p-0.5 rounded hover:bg-black/5 dark:hover:bg-white/10 shrink-0 cursor-pointer"
                    aria-label="关闭提示"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}

              {offlineQueue.length > 0 && (
                <div className="rounded-lg border border-amber-200 dark:border-amber-900/60 bg-[var(--app-surface)] overflow-hidden">
                  <div className="px-3.5 py-2 bg-amber-50/70 dark:bg-amber-950/25 border-b border-amber-200/70 dark:border-amber-900/40 flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 text-amber-900 dark:text-amber-200 font-medium">
                      <CloudUpload className="w-3.5 h-3.5 shrink-0 text-amber-600 dark:text-amber-400" />
                      <span>本地待补传入库队列（{offlineQueue.length} 笔）</span>
                    </div>
                    <button
                      type="button"
                      disabled={!isOnline || retryingAllOffline || Boolean(retryingQueueId)}
                      onClick={() => void handleRetryAllOffline()}
                      className="px-2.5 py-1 rounded-md bg-amber-600 hover:bg-amber-700 disabled:opacity-50 text-white text-[11px] font-medium cursor-pointer whitespace-nowrap transition-colors"
                    >
                      {retryingAllOffline ? '补传中...' : '全部补传'}
                    </button>
                  </div>
                  <div className="divide-y divide-[var(--app-border)]">
                    {offlineQueue.map(item => (
                      <div
                        key={item.id}
                        className="px-3.5 py-2 flex flex-wrap items-center justify-between gap-2 text-[11px]"
                      >
                        <div className="min-w-0 flex items-center gap-2">
                          <span className="font-mono tabular-nums text-slate-500 shrink-0">
                            {item.intakeBatchNo}
                          </span>
                          <span className="font-medium text-[var(--app-text)] truncate">
                            {item.summaryTitle}
                          </span>
                          <span className="font-mono tabular-nums text-slate-400 shrink-0">
                            {item.itemCount} 台 · {formatShortClock(item.queuedAt)}
                          </span>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          <button
                            type="button"
                            disabled={!isOnline || retryingAllOffline || retryingQueueId === item.id}
                            onClick={() => void handleRetryOfflineItem(item)}
                            className="text-indigo-600 dark:text-indigo-400 hover:underline disabled:opacity-50 font-medium cursor-pointer whitespace-nowrap"
                          >
                            {retryingQueueId === item.id ? '补传中...' : '立即补传'}
                          </button>
                          <button
                            type="button"
                            disabled={retryingAllOffline || retryingQueueId === item.id}
                            onClick={() => handleRemoveOfflineItem(item.id)}
                            className="text-slate-400 hover:text-rose-600 cursor-pointer whitespace-nowrap"
                          >
                            移除
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* 01. 核心信息与分类归口（左上弱化标签 + 高对比录入信息 + 严格两栏视觉对齐） */}
          <section className="space-y-4">
            <div className="min-h-[30px] pb-2.5 border-b border-[var(--app-border)] flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm font-semibold text-[var(--app-text)]">
                01.{' '}
                {intakeDomain === 'terminal'
                  ? '终端核心信息与型号规格'
                  : intakeDomain === 'non_medical'
                  ? '非医设备核心信息与监管归类'
                  : '设备核心信息与分类归口'}
                {intakeMode === 'batch' && (
                  <span className="ml-2 text-xs font-normal text-slate-400">
                    整批同型号共用基准
                  </span>
                )}
              </h2>
            </div>

            {intakeDomain === 'terminal' ? (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-x-5 gap-y-4">
                <IntakeFormRow label="终端名称" required labelHint={renderFillHint('name')}>
                  <input
                    ref={nameInputRef}
                    type="text"
                    value={sharedSpec.name || ''}
                    onChange={e => {
                      clearOcrFlag('name');
                      setSharedSpec(prev => ({ ...prev, name: e.target.value }));
                    }}
                    placeholder="例：联想启天台式计算机 / 优博讯移动护理PDA"
                    className={FORM_CONTROL_BASE}
                  />
                </IntakeFormRow>

                <IntakeFormRow
                  label="终端类型"
                  labelHint={
                    !manualTerminalType && sharedSpec.name?.trim() ? (
                      <span className="text-[10px] text-indigo-600 dark:text-indigo-400">
                        智能识别
                      </span>
                    ) : undefined
                  }
                >
                  <select
                    value={terminalType}
                    onChange={e => {
                      setManualTerminalType(true);
                      setTerminalType(e.target.value as TerminalDeviceType);
                    }}
                    className={FORM_CONTROL_BASE}
                  >
                    {TERMINAL_TYPE_OPTIONS.map(opt => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </IntakeFormRow>

                <IntakeFormRow label="规格型号" labelHint={renderFillHint('model')}>
                  <input
                    type="text"
                    value={sharedSpec.model || ''}
                    onChange={e => {
                      clearOcrFlag('model');
                      setSharedSpec(prev => ({ ...prev, model: e.target.value }));
                    }}
                    placeholder="例：M435 / DT50 / OptiPlex 7010"
                    className={`${FORM_CONTROL_BASE} font-mono`}
                  />
                </IntakeFormRow>

                <IntakeFormRow label="品牌厂商" labelHint={renderFillHint('manufacturer')}>
                  <input
                    type="text"
                    value={sharedSpec.manufacturer || ''}
                    onChange={e => {
                      clearOcrFlag('manufacturer');
                      setSharedSpec(prev => ({ ...prev, manufacturer: e.target.value }));
                    }}
                    placeholder="例：联想 Lenovo / 优博讯 / 戴尔"
                    className={FORM_CONTROL_BASE}
                  />
                </IntakeFormRow>

                <IntakeFormRow label="主机等级">
                  <select
                    value={terminalHostLevel}
                    onChange={e => setTerminalHostLevel(e.target.value)}
                    className={FORM_CONTROL_BASE}
                  >
                    {TERMINAL_HOST_LEVEL_OPTIONS.map(opt => (
                      <option key={opt} value={opt}>
                        {opt}
                      </option>
                    ))}
                  </select>
                </IntakeFormRow>

                <IntakeFormRow label="操作系统">
                  <input
                    type="text"
                    value={terminalOsVersion}
                    onChange={e => setTerminalOsVersion(e.target.value)}
                    placeholder="例：Windows 10 专业版 / 银河麒麟 V10"
                    className={FORM_CONTROL_BASE}
                  />
                </IntakeFormRow>
              </div>
            ) : intakeDomain === 'non_medical' ? (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-x-5 gap-y-4">
                <IntakeFormRow label="设备名称" required labelHint={renderFillHint('name')}>
                  <input
                    ref={nameInputRef}
                    type="text"
                    value={sharedSpec.name || ''}
                    onChange={e => {
                      clearOcrFlag('name');
                      setSharedSpec(prev => ({ ...prev, name: e.target.value }));
                    }}
                    placeholder="例：医用低温保存箱 / 等离子空气消毒机"
                    className={FORM_CONTROL_BASE}
                  />
                </IntakeFormRow>

                <IntakeFormRow
                  label="监管分类"
                  labelHint={
                    !manualNonMedicalSubCat && sharedSpec.name?.trim() ? (
                      <span className="text-[10px] text-indigo-600 dark:text-indigo-400">
                        智能归类
                      </span>
                    ) : undefined
                  }
                >
                  <select
                    value={nonMedicalSubCat}
                    onChange={e => {
                      setManualNonMedicalSubCat(true);
                      setNonMedicalSubCat(e.target.value as NonMedicalSubCategory);
                    }}
                    className={FORM_CONTROL_BASE}
                  >
                    {NON_MEDICAL_SUBCAT_LIST.map(key => (
                      <option key={key} value={key}>
                        {NON_MEDICAL_SUBCATEGORY_META[key].label}
                      </option>
                    ))}
                  </select>
                </IntakeFormRow>

                <IntakeFormRow label="规格型号" labelHint={renderFillHint('model')}>
                  <input
                    type="text"
                    value={sharedSpec.model || ''}
                    onChange={e => {
                      clearOcrFlag('model');
                      setSharedSpec(prev => ({ ...prev, model: e.target.value }));
                    }}
                    placeholder="例：HYC-390 / KJF-800"
                    className={`${FORM_CONTROL_BASE} font-mono`}
                  />
                </IntakeFormRow>

                <IntakeFormRow label="生产厂商" labelHint={renderFillHint('manufacturer')}>
                  <input
                    type="text"
                    value={sharedSpec.manufacturer || ''}
                    onChange={e => {
                      clearOcrFlag('manufacturer');
                      setSharedSpec(prev => ({ ...prev, manufacturer: e.target.value }));
                    }}
                    placeholder="例：海尔生物 / 澳柯玛 / 新华医疗"
                    className={FORM_CONTROL_BASE}
                  />
                </IntakeFormRow>

                <IntakeFormRow label="资质类型">
                  <select
                    value={nonMedicalCertType}
                    onChange={e => setNonMedicalCertType(e.target.value as NonMedicalCertType)}
                    className={FORM_CONTROL_BASE}
                  >
                    {(Object.keys(NON_MEDICAL_CERT_TYPE_LABELS) as NonMedicalCertType[]).map(key => (
                      <option key={key} value={key}>
                        {NON_MEDICAL_CERT_TYPE_LABELS[key]}
                      </option>
                    ))}
                  </select>
                </IntakeFormRow>

                <IntakeFormRow label="凭证编号">
                  <input
                    type="text"
                    value={nonMedicalCertNo}
                    onChange={e => setNonMedicalCertNo(e.target.value)}
                    placeholder="例：鲁卫消证字(2024)第0018号（选填）"
                    className={`${FORM_CONTROL_BASE} font-mono`}
                  />
                </IntakeFormRow>
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-x-5 gap-y-4">
                <IntakeFormRow label="设备名称" required labelHint={renderFillHint('name')}>
                  <input
                    ref={nameInputRef}
                    type="text"
                    value={sharedSpec.name || ''}
                    onChange={e => {
                      clearOcrFlag('name');
                      setSharedSpec(prev => ({ ...prev, name: e.target.value }));
                    }}
                    placeholder="例：医用多参数监护仪 / 30度腹腔镜光学视管"
                    className={FORM_CONTROL_BASE}
                  />
                </IntakeFormRow>

                <IntakeFormRow label="规格型号" labelHint={renderFillHint('model')}>
                  <input
                    type="text"
                    value={sharedSpec.model || ''}
                    onChange={e => {
                      clearOcrFlag('model');
                      setSharedSpec(prev => ({ ...prev, model: e.target.value }));
                    }}
                    placeholder="例：BeneVision N17 / WA50042A"
                    className={`${FORM_CONTROL_BASE} font-mono`}
                  />
                </IntakeFormRow>

                <IntakeFormRow label="生产厂商" labelHint={renderFillHint('manufacturer')}>
                  <input
                    type="text"
                    value={sharedSpec.manufacturer || ''}
                    onChange={e => {
                      clearOcrFlag('manufacturer');
                      setSharedSpec(prev => ({ ...prev, manufacturer: e.target.value }));
                    }}
                    placeholder="例：深圳迈瑞 / 奥林巴斯 / GE医疗"
                    className={FORM_CONTROL_BASE}
                  />
                </IntakeFormRow>

                <IntakeFormRow label="注册证号" labelHint={renderFillHint('registrationNo')}>
                  <input
                    type="text"
                    value={sharedSpec.registrationNo || ''}
                    onChange={e => {
                      clearOcrFlag('registrationNo');
                      setSharedSpec(prev => ({ ...prev, registrationNo: e.target.value }));
                    }}
                    placeholder="例：国械注准20223070123"
                    className={`${FORM_CONTROL_BASE} font-mono`}
                  />
                </IntakeFormRow>

                <IntakeFormRow label="NMPA 分类（大类 / 一级 / 二级）" required fullWidth>
                  <CascadingCategoryPicker
                    hideLabels
                    categoryMaster={activeCategoryMaster}
                    selectedCategoryNo={sharedSpec.categoryNo || ''}
                    selectedCategory={sharedSpec.category || ''}
                    selectedLevel1={sharedSpec.level1Category || ''}
                    selectedLevel2={sharedSpec.level2Category || ''}
                    quickMatchedItem={liveCategoryMatch}
                    onSelect={res => {
                      markManual('category');
                      clearOcrFlag('category');
                      setSharedSpec(prev => ({
                        ...prev,
                        categoryNo: res.categoryNo,
                        category: res.category,
                        level1No: res.level1No,
                        level1Category: res.level1Category,
                        level2No: res.level2No,
                        level2Category: res.level2Category,
                        riskClass: res.item?.riskClass || prev.riskClass,
                        depreciationYears: res.item?.defaultDepreciationYears || prev.depreciationYears,
                        productValidity: res.item?.defaultDepreciationYears
                          ? String(res.item.defaultDepreciationYears)
                          : prev.productValidity
                      }));
                    }}
                  />
                </IntakeFormRow>
              </div>
            )}
          </section>

          {/* 02. 使用科室、责任人与入库基准 */}
          <section className="space-y-4">
            <div className="min-h-[30px] pb-2.5 border-b border-[var(--app-border)] flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm font-semibold text-[var(--app-text)]">
                02.{' '}
                {intakeMode === 'batch'
                  ? '默认科室、责任人与入库日期（下方可逐台跨科拆分）'
                  : '使用科室、责任人与入库日期'}
              </h2>
              {intakeMode === 'batch' && (
                <button
                  type="button"
                  onClick={handleSyncDefaultDeptToAllRows}
                  className="text-xs font-medium text-indigo-600 hover:text-indigo-700 cursor-pointer whitespace-nowrap"
                >
                  同步默认科室与空间至全部 {unitRows.length} 台
                </button>
              )}
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-x-5 gap-y-4">
              <IntakeFormRow label="使用科室" required>
                <DepartmentSearchSelect
                  hideLabel
                  departments={departments}
                  selectedDepartmentName={sharedSpec.department || ''}
                  onSelectDepartment={dept => {
                    markManual('department');
                    setSharedSpec(prev => ({
                      ...prev,
                      department: dept.name,
                      building: dept.buildingName || prev.building,
                      floor: dept.defaultFloor || prev.floor,
                      nursePhone: dept.nursePhone || prev.nursePhone,
                      manager: manualOverrides.manager ? prev.manager : dept.defaultManager || prev.manager
                    }));
                  }}
                />
              </IntakeFormRow>

              <IntakeFormRow label="专管人员">
                <StaffSearchSelect
                  hideLabel
                  staff={staff}
                  currentDepartmentName={sharedSpec.department}
                  selectedStaffName={sharedSpec.manager || ''}
                  onSelectStaff={person => {
                    markManual('manager');
                    setSharedSpec(prev => ({ ...prev, manager: person.name }));
                  }}
                />
              </IntakeFormRow>

              <IntakeFormRow
                label="入库日期"
                labelHint={<span className="text-[10px] text-slate-400">自动联动启用日</span>}
              >
                <input
                  type="date"
                  value={inboundDate}
                  onChange={e => setInboundDate(normalizeToIsoDate(e.target.value, getTodayIsoDate()))}
                  className={`${FORM_CONTROL_BASE} font-mono tabular-nums`}
                />
              </IntakeFormRow>

              {intakeDomain !== 'terminal' ? (
                <IntakeFormRow label={intakeMode === 'batch' ? '单台金额 (元)' : '采购金额 (元)'}>
                  <div className="relative">
                    <span className="absolute left-3 top-1/2 -translate-y-1/2 text-xs text-slate-400 font-mono pointer-events-none">
                      ¥
                    </span>
                    <input
                      type="number"
                      min={0}
                      step="0.01"
                      value={sharedSpec.purchasePrice ?? 0}
                      onChange={e =>
                        setSharedSpec(prev => ({
                          ...prev,
                          purchasePrice: Math.max(0, Number(e.target.value) || 0)
                        }))
                      }
                      className={`${FORM_CONTROL_BASE} pl-7 font-mono tabular-nums ${
                        !sharedSpec.purchasePrice ? 'text-slate-400 dark:text-slate-500 font-normal' : ''
                      }`}
                    />
                  </div>
                </IntakeFormRow>
              ) : (
                <IntakeFormRow
                  label="存放工位 / 房间"
                  meta={
                    filteredRoomsForDept.length > 0 ? (
                      <>
                        <span className="text-[11px] text-slate-400">快捷空间：</span>
                        {filteredRoomsForDept.slice(0, 6).map(rm => (
                          <button
                            key={rm.id}
                            type="button"
                            onClick={() => {
                              if (rm.departmentName) markManual('department');
                              setSharedSpec(prev => ({
                                ...prev,
                                building: rm.buildingName,
                                floor: rm.floor,
                                usageLocation: rm.fullLocationPath,
                                location: rm.fullLocationPath,
                                department: rm.departmentName || prev.department
                              }));
                            }}
                            className="px-2 py-0.5 rounded border border-[var(--app-border)] bg-[var(--app-bg)]/60 hover:border-indigo-400 text-[11px] font-mono text-[var(--app-text-secondary)] hover:text-indigo-600 cursor-pointer transition-colors"
                          >
                            {rm.roomName}
                          </button>
                        ))}
                      </>
                    ) : undefined
                  }
                >
                  <input
                    type="text"
                    value={sharedSpec.usageLocation || ''}
                    onChange={e =>
                      setSharedSpec(prev => ({
                        ...prev,
                        usageLocation: e.target.value,
                        location: e.target.value
                      }))
                    }
                    placeholder="例：1号楼 3F 护士站"
                    className={FORM_CONTROL_BASE}
                  />
                </IntakeFormRow>
              )}

              {intakeDomain !== 'terminal' && (
                <IntakeFormRow
                  label="存放位置 / 房间"
                  fullWidth
                  meta={
                    filteredRoomsForDept.length > 0 ? (
                      <>
                        <span className="text-[11px] text-slate-400">本科室快捷空间：</span>
                        {filteredRoomsForDept.slice(0, 6).map(rm => (
                          <button
                            key={rm.id}
                            type="button"
                            onClick={() => {
                              if (rm.departmentName) markManual('department');
                              setSharedSpec(prev => ({
                                ...prev,
                                building: rm.buildingName,
                                floor: rm.floor,
                                usageLocation: rm.fullLocationPath,
                                location: rm.fullLocationPath,
                                department: rm.departmentName || prev.department
                              }));
                            }}
                            className="px-2 py-0.5 rounded border border-[var(--app-border)] bg-[var(--app-bg)]/60 hover:border-indigo-400 text-[11px] font-mono text-[var(--app-text-secondary)] hover:text-indigo-600 cursor-pointer transition-colors"
                          >
                            {rm.roomName}
                          </button>
                        ))}
                      </>
                    ) : undefined
                  }
                >
                  <input
                    type="text"
                    value={sharedSpec.usageLocation || ''}
                    onChange={e =>
                      setSharedSpec(prev => ({
                        ...prev,
                        usageLocation: e.target.value,
                        location: e.target.value
                      }))
                    }
                    placeholder="例：1号楼 3F 抢救室（可点下方快捷空间一键填入）"
                    className={FORM_CONTROL_BASE}
                  />
                </IntakeFormRow>
              )}
            </div>

            {/* 低频选填项折叠分组（默认折叠，展开后严格沿用同一两栏左上标签对齐） */}
            <div className="rounded-xl border border-[var(--app-border)] bg-[var(--app-bg)]/35 overflow-hidden">
              <button
                type="button"
                onClick={() => setShowOptionalDetails(prev => !prev)}
                className="w-full px-4 py-3 flex items-center justify-between gap-3 text-left hover:bg-[var(--app-bg)]/70 transition-colors cursor-pointer"
              >
                <div className="min-w-0 flex items-center gap-2.5">
                  <SlidersHorizontal className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                  <div className="min-w-0">
                    <div className="text-xs font-medium text-[var(--app-text)]">
                      {intakeDomain === 'terminal'
                        ? '更多硬件配置、网络与空间信息（选填）'
                        : '更多采购合同、日期、空间与合规信息（选填）'}
                    </div>
                    {!showOptionalDetails && optionalSummaryText && (
                      <div className="text-[11px] text-slate-400 font-mono truncate mt-0.5">
                        当前默认：{optionalSummaryText}
                      </div>
                    )}
                  </div>
                </div>
                <span className="text-[11px] font-medium text-indigo-600 dark:text-indigo-400 inline-flex items-center gap-1 whitespace-nowrap shrink-0">
                  <span>{showOptionalDetails ? '收起选填' : '展开修改'}</span>
                  {showOptionalDetails ? (
                    <ChevronUp className="w-3.5 h-3.5" />
                  ) : (
                    <ChevronDown className="w-3.5 h-3.5" />
                  )}
                </span>
              </button>

              {showOptionalDetails && (
                <div className="px-4 py-4 border-t border-[var(--app-border)] bg-[var(--app-surface)] space-y-5">
                  {intakeDomain === 'terminal' ? (
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-x-5 gap-y-4">
                      <IntakeFormRow label="CPU / 内存硬盘配置">
                        <input
                          type="text"
                          value={terminalCpuSpec}
                          onChange={e => setTerminalCpuSpec(e.target.value)}
                          placeholder="例：i5-12400 / 16G / 512G SSD"
                          className={`${FORM_CONTROL_BASE} font-mono`}
                        />
                      </IntakeFormRow>

                      <IntakeFormRow label="显示接口">
                        <select
                          value={terminalDisplayInterface}
                          onChange={e => setTerminalDisplayInterface(e.target.value)}
                          className={FORM_CONTROL_BASE}
                        >
                          {TERMINAL_DISPLAY_OPTIONS.map(opt => (
                            <option key={opt} value={opt}>
                              {opt}
                            </option>
                          ))}
                        </select>
                      </IntakeFormRow>

                      <IntakeFormRow label="所属网络区域">
                        <input
                          type="text"
                          value={terminalNetworkZone}
                          onChange={e => setTerminalNetworkZone(e.target.value)}
                          placeholder="例：院内医疗业务内网 / 无线护理网"
                          className={FORM_CONTROL_BASE}
                        />
                      </IntakeFormRow>

                      <IntakeFormRow label="运行状态">
                        <select
                          value={terminalStatus}
                          onChange={e => setTerminalStatus(e.target.value as TerminalStatus)}
                          className={FORM_CONTROL_BASE}
                        >
                          {TERMINAL_STATUS_LIST.map(st => (
                            <option key={st} value={st}>
                              {st}
                            </option>
                          ))}
                        </select>
                      </IntakeFormRow>

                      <IntakeFormRow
                        label="终端启用日期"
                        labelHint={
                          <span className="text-[10px] text-slate-400">
                            {manualOverrides.enableDate ? '手工修改' : '默认同入库日'}
                          </span>
                        }
                      >
                        <input
                          type="date"
                          value={sharedSpec.enableDate || ''}
                          onChange={e => {
                            markManual('enableDate');
                            setSharedSpec(prev => ({ ...prev, enableDate: e.target.value }));
                          }}
                          className={`${FORM_CONTROL_BASE} font-mono tabular-nums`}
                        />
                      </IntakeFormRow>

                      <IntakeFormRow label="批次备注 / 配件清单">
                        <input
                          type="text"
                          value={terminalNotes}
                          onChange={e => setTerminalNotes(e.target.value)}
                          placeholder="例：含24寸显示器、键鼠 / PDA底座"
                          className={FORM_CONTROL_BASE}
                        />
                      </IntakeFormRow>
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-x-5 gap-y-4">
                      <IntakeFormRow
                        label="关联采购合同"
                        fullWidth
                        labelHint={
                          smartInference.matchedContract ? (
                            <span className="text-[10px] text-indigo-600 dark:text-indigo-400">
                              已自动匹配：{smartInference.matchedContract.reason}
                            </span>
                          ) : undefined
                        }
                      >
                        <select
                          value={sharedSpec.contractNo || ''}
                          onChange={e => {
                            const nextContractNo = e.target.value;
                            const picked = procurementContracts.find(c => c.contractNo === nextContractNo);
                            setManualOverrides(prev => ({ ...prev, contractNo: true, purchaseDate: false }));
                            setSharedSpec(prev => ({
                              ...prev,
                              contractNo: nextContractNo,
                              purchaseDate: picked
                                ? normalizeToIsoDate(picked.signedDate, inboundDate)
                                : inboundDate
                            }));
                          }}
                          className={`${FORM_CONTROL_BASE} ${
                            !sharedSpec.contractNo ? 'text-xs font-normal text-slate-400 dark:text-slate-500' : ''
                          }`}
                        >
                          <option value="">无关联采购合同（购入日期默认同入库日期）</option>
                          {procurementContracts.map(c => (
                            <option key={c.id} value={c.contractNo}>
                              {c.contractNo} · {c.contractName}（签约 {c.signedDate}）
                            </option>
                          ))}
                        </select>
                      </IntakeFormRow>

                      <IntakeFormRow
                        label="购入日期"
                        labelHint={
                          <span className="text-[10px] text-slate-400">
                            {manualOverrides.purchaseDate
                              ? '手工修改'
                              : smartInference.matchedContract
                              ? '合同签约日'
                              : '同入库日'}
                          </span>
                        }
                      >
                        <input
                          type="date"
                          value={sharedSpec.purchaseDate || ''}
                          onChange={e => {
                            markManual('purchaseDate');
                            setSharedSpec(prev => ({ ...prev, purchaseDate: e.target.value }));
                          }}
                          className={`${FORM_CONTROL_BASE} font-mono tabular-nums`}
                        />
                      </IntakeFormRow>

                      <IntakeFormRow
                        label="出厂日期"
                        labelHint={
                          <span
                            className="text-[10px] text-indigo-600 dark:text-indigo-400"
                            title={smartInference.manufactureDate.reason}
                          >
                            {ocrFilledFields.manufactureDate ? '已识物回填' : manufactureSourceTag}
                          </span>
                        }
                      >
                        <input
                          type="date"
                          value={sharedSpec.manufactureDate || ''}
                          onChange={e => {
                            markManual('manufactureDate');
                            clearOcrFlag('manufactureDate');
                            setManufactureSourceTag('手工修改');
                            setSharedSpec(prev => ({ ...prev, manufactureDate: e.target.value }));
                          }}
                          className={`${FORM_CONTROL_BASE} font-mono tabular-nums`}
                        />
                      </IntakeFormRow>

                      <IntakeFormRow
                        label={intakeDomain === 'non_medical' ? '投入使用日期' : '临床启用日期'}
                        labelHint={
                          <span className="text-[10px] text-slate-400">
                            {manualOverrides.enableDate ? '手工修改' : '同入库日'}
                          </span>
                        }
                      >
                        <input
                          type="date"
                          value={sharedSpec.enableDate || ''}
                          onChange={e => {
                            markManual('enableDate');
                            setSharedSpec(prev => ({ ...prev, enableDate: e.target.value }));
                          }}
                          className={`${FORM_CONTROL_BASE} font-mono tabular-nums`}
                        />
                      </IntakeFormRow>

                      <IntakeFormRow label="资产归属">
                        <select
                          value={sharedSpec.assetOwnership || '医院自有'}
                          onChange={e => setSharedSpec(prev => ({ ...prev, assetOwnership: e.target.value }))}
                          className={FORM_CONTROL_BASE}
                        >
                          <option value="医院自有">医院自有 (固定资产)</option>
                          <option value="经营性租赁">经营性租赁</option>
                          {intakeDomain === 'medical' && <option value="融资租赁">融资租赁</option>}
                          <option value="厂商投放">厂商投放</option>
                          {intakeDomain === 'medical' && <option value="借用设备">跨机构/跨科借用</option>}
                          <option value="受赠资产">公益受赠资产</option>
                          <option value="科室自筹">科室自筹</option>
                        </select>
                      </IntakeFormRow>

                      <IntakeFormRow label={intakeDomain === 'non_medical' ? '预计使用年限' : '设计机械寿命'}>
                        <div className="relative">
                          <input
                            type="number"
                            min={1}
                            value={sharedSpec.productValidity || ''}
                            onChange={e => setSharedSpec(prev => ({ ...prev, productValidity: e.target.value }))}
                            placeholder={intakeDomain === 'non_medical' ? '例：8' : '例：10'}
                            className={`${FORM_CONTROL_BASE} pr-8 font-mono tabular-nums`}
                          />
                          <span className="absolute right-3 top-1/2 -translate-y-1/2 text-[11px] text-slate-400 pointer-events-none">
                            年
                          </span>
                        </div>
                      </IntakeFormRow>

                      <IntakeFormRow label="运行状态">
                        <select
                          value={sharedSpec.status || '正常运行'}
                          onChange={e =>
                            setSharedSpec(prev => ({ ...prev, status: e.target.value as EquipmentStatus }))
                          }
                          className={FORM_CONTROL_BASE}
                        >
                          <option value="正常运行">正常运行</option>
                          <option value="维护保养中">维护保养中</option>
                          <option value="故障待修">故障待修</option>
                          <option value="停用/报废">停用/报废</option>
                        </select>
                      </IntakeFormRow>

                      {intakeDomain === 'non_medical' && (
                        <>
                          <IntakeFormRow label="下次巡检到期日">
                            <input
                              type="date"
                              value={nonMedicalNextMaintDate}
                              onChange={e => setNonMedicalNextMaintDate(e.target.value)}
                              className={`${FORM_CONTROL_BASE} font-mono tabular-nums`}
                            />
                          </IntakeFormRow>

                          <IntakeFormRow label="专项管理标签">
                            <input
                              type="text"
                              value={nonMedicalSpecialTag}
                              onChange={e => setNonMedicalSpecialTag(e.target.value)}
                              placeholder="例：疫苗冷链监控 / 空气感控"
                              className={FORM_CONTROL_BASE}
                            />
                          </IntakeFormRow>
                        </>
                      )}
                    </div>
                  )}

                  {/* 空间楼宇详情与级联选择器（三类通用，严格两栏对齐） */}
                  <div className="pt-4 border-t border-[var(--app-border)] space-y-4">
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-x-5 gap-y-4">
                      <IntakeFormRow label="归属楼宇">
                        <input
                          type="text"
                          value={sharedSpec.building || ''}
                          onChange={e => setSharedSpec(prev => ({ ...prev, building: e.target.value }))}
                          placeholder="例：1号楼 综合楼"
                          className={FORM_CONTROL_BASE}
                        />
                      </IntakeFormRow>

                      <IntakeFormRow label="所在楼层">
                        <input
                          type="text"
                          value={sharedSpec.floor || ''}
                          onChange={e => setSharedSpec(prev => ({ ...prev, floor: e.target.value }))}
                          placeholder="例：3F"
                          className={`${FORM_CONTROL_BASE} font-mono`}
                        />
                      </IntakeFormRow>

                      <IntakeFormRow label="科室分机电话">
                        <input
                          type="text"
                          value={sharedSpec.nursePhone || ''}
                          onChange={e => setSharedSpec(prev => ({ ...prev, nursePhone: e.target.value }))}
                          placeholder="例：7991000"
                          className={`${FORM_CONTROL_BASE} font-mono`}
                        />
                      </IntakeFormRow>
                    </div>

                    <CascadingSpacePicker
                      campuses={campuses}
                      buildings={buildings}
                      rooms={rooms}
                      currentBuilding={sharedSpec.building || ''}
                      currentFloor={sharedSpec.floor || ''}
                      currentLocationPath={sharedSpec.usageLocation || ''}
                      onSelectSpace={spaceData => {
                        if (spaceData.departmentName) {
                          markManual('department');
                        }
                        setSharedSpec(prev => ({
                          ...prev,
                          building: spaceData.buildingName,
                          floor: spaceData.floor,
                          usageLocation: spaceData.fullLocationPath,
                          location: spaceData.fullLocationPath,
                          department: spaceData.departmentName || prev.department
                        }));
                      }}
                    />
                  </div>
                </div>
              )}
            </div>
          </section>

          {/* 03. 逐台明细区（单台精简对齐视图 / 同型号批量表格工作台） */}
          <section className="space-y-4">
            <div className="min-h-[30px] pb-2.5 border-b border-[var(--app-border)] flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm font-semibold text-[var(--app-text)]">
                03. {intakeMode === 'batch' ? `逐台入库明细清单（共 ${unitRows.length} 台）` : '单台身份编号与序列号'}
              </h2>
              <div className="flex items-center gap-3 text-[11px] text-slate-400">
                {intakeMode === 'single' ? (
                  <button
                    type="button"
                    onClick={() => {
                      setIntakeMode('batch');
                      handleSetBatchQuantity(Math.max(2, batchQuantityInput));
                    }}
                    className="text-indigo-600 hover:text-indigo-700 font-medium inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>同型号有多台？一键切换为批量入库</span>
                  </button>
                ) : (
                  <span className="font-mono tabular-nums">
                    已录 SN {batchSummary.filledSnCount}/{batchSummary.totalCount} 台 · 分布 {batchSummary.deptCount} 个科室
                  </span>
                )}
              </div>
            </div>

            {intakeMode === 'single' && singleRow ? (
              intakeDomain === 'terminal' ? (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-x-5 gap-y-4">
                  <IntakeFormRow label="终端流水号">
                    <input
                      type="text"
                      value={singleRow.assetNo}
                      onChange={e => handleUpdateUnitRow(singleRow.rowKey, { assetNo: e.target.value })}
                      placeholder="例：ZD-2026-0001"
                      className={`${FORM_CONTROL_BASE} font-mono tabular-nums`}
                    />
                  </IntakeFormRow>

                  <IntakeFormRow
                    label="出厂序列号 (SN)"
                    labelHint={renderFillHint('sn')}
                    meta={
                      inLedgerDupKeys.has(singleRow.rowKey) ? (
                        <span className="text-[11px] text-amber-600">
                          台账已存在同 SN（{inLedgerDupKeys.get(singleRow.rowKey)}），请核对
                        </span>
                      ) : undefined
                    }
                  >
                    <div className="flex items-center gap-1.5">
                      <input
                        type="text"
                        value={singleRow.sn}
                        onChange={e => {
                          clearOcrFlag('sn');
                          handleRowSnChange(singleRow.rowKey, e.target.value);
                        }}
                        placeholder="扫入机身条码或输入 SN"
                        className={`${FORM_CONTROL_BASE} font-mono flex-1 min-w-0 ${
                          inLedgerDupKeys.has(singleRow.rowKey) ? 'border-amber-400' : ''
                        }`}
                      />
                      <button
                        type="button"
                        onClick={handleFillTempSns}
                        className="h-10 px-3 rounded-lg border border-[var(--app-border)] bg-[var(--app-bg)]/50 hover:border-indigo-400 hover:text-indigo-600 text-xs font-medium text-[var(--app-text-secondary)] cursor-pointer whitespace-nowrap shrink-0 transition-colors"
                      >
                        临时号
                      </button>
                    </div>
                  </IntakeFormRow>

                  <IntakeFormRow label="IP 地址（选填）">
                    <input
                      type="text"
                      value={singleRow.ipAddress || ''}
                      onChange={e => handleUpdateUnitRow(singleRow.rowKey, { ipAddress: e.target.value })}
                      placeholder="例：192.168.10.52"
                      className={`${FORM_CONTROL_BASE} font-mono tabular-nums`}
                    />
                  </IntakeFormRow>

                  <IntakeFormRow label="主机名称（选填）">
                    <input
                      type="text"
                      value={singleRow.hostname || ''}
                      onChange={e => handleUpdateUnitRow(singleRow.rowKey, { hostname: e.target.value })}
                      placeholder="例：HIS-ICU-PC01"
                      className={`${FORM_CONTROL_BASE} font-mono`}
                    />
                  </IntakeFormRow>
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-x-5 gap-y-4">
                  <IntakeFormRow label="资产编号">
                    <input
                      type="text"
                      value={singleRow.assetNo}
                      onChange={e => handleUpdateUnitRow(singleRow.rowKey, { assetNo: e.target.value })}
                      placeholder="例：ZC-2026-10001"
                      className={`${FORM_CONTROL_BASE} font-mono tabular-nums`}
                    />
                  </IntakeFormRow>

                  <IntakeFormRow
                    label="出厂序列号 (SN / UDI)"
                    labelHint={renderFillHint('sn')}
                    meta={
                      inLedgerDupKeys.has(singleRow.rowKey) ? (
                        <span className="text-[11px] text-amber-600">
                          台账已存在同 SN（{inLedgerDupKeys.get(singleRow.rowKey)}），请核对
                        </span>
                      ) : undefined
                    }
                  >
                    <div className="flex items-center gap-1.5">
                      <input
                        type="text"
                        value={singleRow.sn}
                        onChange={e => {
                          clearOcrFlag('sn');
                          handleRowSnChange(singleRow.rowKey, e.target.value);
                        }}
                        placeholder="扫入 UDI / SN（自动解析出厂日）"
                        className={`${FORM_CONTROL_BASE} font-mono flex-1 min-w-0 ${
                          inLedgerDupKeys.has(singleRow.rowKey) ? 'border-amber-400' : ''
                        }`}
                      />
                      <button
                        type="button"
                        onClick={handleFillTempSns}
                        className="h-10 px-3 rounded-lg border border-[var(--app-border)] bg-[var(--app-bg)]/50 hover:border-indigo-400 hover:text-indigo-600 text-xs font-medium text-[var(--app-text-secondary)] cursor-pointer whitespace-nowrap shrink-0 transition-colors"
                      >
                        临时号
                      </button>
                    </div>
                  </IntakeFormRow>

                  <IntakeFormRow label="科室内部编号">
                    <input
                      type="text"
                      value={singleRow.internalNo}
                      onChange={e =>
                        handleUpdateUnitRow(singleRow.rowKey, { internalNo: e.target.value.replace(/\D/g, '') })
                      }
                      placeholder="纯数字自动递增"
                      className={`${FORM_CONTROL_BASE} font-mono tabular-nums`}
                    />
                  </IntakeFormRow>

                  <IntakeFormRow label="草料 code_id（选填）">
                    <input
                      type="text"
                      value={singleRow.codeId}
                      onChange={e => handleUpdateUnitRow(singleRow.rowKey, { codeId: e.target.value })}
                      placeholder="留空可保存时自动生码"
                      className={`${FORM_CONTROL_BASE} font-mono`}
                    />
                  </IntakeFormRow>
                </div>
              )
            ) : (
              <div className="space-y-3">
                {/* 批量提效工具条：数量生成 + 扫码枪连扫 + 批量粘贴 + 跨科拆分 + 重排编号 */}
                <div className="p-3.5 rounded-xl border border-[var(--app-border)] bg-[var(--app-bg)]/50 space-y-3">
                  <div className="flex flex-wrap items-center gap-2.5">
                    <div className="flex items-center gap-1.5">
                      <span className="text-xs font-medium text-[var(--app-text)] whitespace-nowrap">入库数量</span>
                      <input
                        type="number"
                        min={1}
                        max={200}
                        value={batchQuantityInput}
                        onChange={e => handleSetBatchQuantity(Number(e.target.value))}
                        className="w-16 px-2 py-1.5 bg-[var(--app-surface)] border border-[var(--app-border)] rounded-lg font-mono tabular-nums text-xs font-semibold text-center text-[var(--app-text)] focus:outline-none focus:ring-2 focus:ring-indigo-500"
                      />
                      <button
                        type="button"
                        onClick={() => handleAppendRows(1)}
                        className="px-2 py-1.5 rounded-lg border border-[var(--app-border)] bg-[var(--app-surface)] hover:bg-[var(--app-bg)] text-xs font-medium text-[var(--app-text)] cursor-pointer whitespace-nowrap"
                      >
                        +1台
                      </button>
                      <button
                        type="button"
                        onClick={() => handleAppendRows(5)}
                        className="px-2 py-1.5 rounded-lg border border-[var(--app-border)] bg-[var(--app-surface)] hover:bg-[var(--app-bg)] text-xs font-medium text-[var(--app-text)] cursor-pointer whitespace-nowrap"
                      >
                        +5台
                      </button>
                      <button
                        type="button"
                        onClick={() => handleAppendRows(10)}
                        className="px-2 py-1.5 rounded-lg border border-[var(--app-border)] bg-[var(--app-surface)] hover:bg-[var(--app-bg)] text-xs font-medium text-[var(--app-text)] cursor-pointer whitespace-nowrap"
                      >
                        +10台
                      </button>
                    </div>

                    <form
                      onSubmit={handleContinuousScanSubmit}
                      className="flex-1 min-w-[220px] flex items-center gap-1.5"
                    >
                      <div className="relative flex-1">
                        <ScanBarcode className="w-4 h-4 text-indigo-600 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                        <input
                          ref={scanInputRef}
                          type="text"
                          value={scanInputValue}
                          onChange={e => setScanInputValue(e.target.value)}
                          placeholder="扫码枪连扫 SN / UDI 自动回车填入下一台"
                          className="w-full pl-8 pr-3 py-1.5 bg-[var(--app-surface)] border border-indigo-300 dark:border-indigo-700 rounded-lg font-mono text-xs text-[var(--app-text)] focus:outline-none focus:ring-2 focus:ring-indigo-500"
                        />
                      </div>
                      <button
                        type="submit"
                        className="px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-medium cursor-pointer whitespace-nowrap shrink-0"
                      >
                        录入一台
                      </button>
                    </form>
                  </div>

                  {/* 第二排工具 */}
                  <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[var(--app-border)]">
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          setShowPastePanel(p => !p);
                          setShowSplitPanel(false);
                        }}
                        className={`px-2.5 py-1.5 rounded-lg border text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap transition-colors ${
                          showPastePanel
                            ? 'border-indigo-500 bg-indigo-50 text-indigo-700 dark:bg-indigo-950/40 dark:text-indigo-300'
                            : 'border-[var(--app-border)] bg-[var(--app-surface)] text-[var(--app-text)] hover:bg-[var(--app-bg)]'
                        }`}
                      >
                        <ClipboardPaste className="w-3.5 h-3.5" />
                        <span>批量粘贴 SN</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          setShowSplitPanel(p => !p);
                          setShowPastePanel(false);
                          if (!splitTargetDept && departments[0]) {
                            setSplitTargetDept(departments[0].name);
                          }
                        }}
                        className={`px-2.5 py-1.5 rounded-lg border text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap transition-colors ${
                          showSplitPanel
                            ? 'border-indigo-500 bg-indigo-50 text-indigo-700 dark:bg-indigo-950/40 dark:text-indigo-300'
                            : 'border-[var(--app-border)] bg-[var(--app-surface)] text-[var(--app-text)] hover:bg-[var(--app-bg)]'
                        }`}
                      >
                        <Split className="w-3.5 h-3.5" />
                        <span>按科室拆分</span>
                      </button>

                      <button
                        type="button"
                        onClick={handleFillTempSns}
                        className="px-2.5 py-1.5 rounded-lg border border-[var(--app-border)] bg-[var(--app-surface)] hover:bg-[var(--app-bg)] text-xs font-medium text-[var(--app-text)] cursor-pointer whitespace-nowrap transition-colors"
                      >
                        无SN补临时号
                      </button>
                    </div>

                    <div className="flex items-center gap-1.5 text-[11px]">
                      <span className="text-[var(--app-text-muted)] whitespace-nowrap">
                        {intakeDomain === 'terminal' ? '流水号' : '资产号'}
                      </span>
                      <input
                        type="text"
                        value={assetPrefix}
                        onChange={e => setAssetPrefix(e.target.value)}
                        aria-label={intakeDomain === 'terminal' ? '终端流水号前缀' : '资产编号前缀'}
                        className="w-24 px-2 py-1 bg-[var(--app-surface)] border border-[var(--app-border)] rounded font-mono text-xs text-[var(--app-text)]"
                      />
                      <input
                        type="number"
                        min={1}
                        value={assetStartSeq}
                        onChange={e => setAssetStartSeq(Math.max(1, Number(e.target.value) || 1))}
                        aria-label="起始流水号"
                        className="w-18 px-2 py-1 bg-[var(--app-surface)] border border-[var(--app-border)] rounded font-mono tabular-nums text-xs text-[var(--app-text)]"
                      />
                      <button
                        type="button"
                        onClick={handleRenumberAssetAndInternal}
                        className="px-2.5 py-1 rounded border border-[var(--app-border)] bg-[var(--app-surface)] hover:border-indigo-400 text-xs font-medium text-[var(--app-text)] inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
                      >
                        <Hash className="w-3 h-3" />
                        <span>重排</span>
                      </button>
                    </div>
                  </div>

                  {showPastePanel && (
                    <div className="pt-3 border-t border-[var(--app-border)] space-y-2">
                      <div className="text-[11px] text-[var(--app-text-muted)]">
                        {intakeDomain === 'terminal' ? (
                          <>
                            每行 1 台，支持 Excel 粘贴：<code className="font-mono">SN</code> 或{' '}
                            <code className="font-mono">SN [Tab/逗号] 流水号 [Tab/逗号] IP [Tab/逗号] 主机名 [Tab/逗号] 科室 [Tab/逗号] 工位</code>
                          </>
                        ) : (
                          <>
                            每行 1 台，支持 Excel 粘贴：<code className="font-mono">SN</code> 或{' '}
                            <code className="font-mono">SN [Tab/逗号] 资产编号 [Tab/逗号] 使用科室 [Tab/逗号] 房间位置</code>
                          </>
                        )}
                      </div>
                      <textarea
                        rows={4}
                        value={pasteRawText}
                        onChange={e => setPasteRawText(e.target.value)}
                        placeholder={
                          intakeDomain === 'terminal'
                            ? `例：\nPC-SN-202601\nPC-SN-202602\tZD-2026-0002\t192.168.10.22\tHIS-ICU-02\t重症医学科\tICU护士站`
                            : `例：\nEQ-20260301-01\nEQ-20260301-02\tZC-2026-10022\t重症医学科\tICU 3床`
                        }
                        className="w-full p-2.5 bg-[var(--app-surface)] border border-[var(--app-border)] rounded-lg font-mono text-xs text-[var(--app-text)] focus:outline-none focus:ring-2 focus:ring-indigo-500"
                      />
                      <div className="flex items-center justify-end gap-2">
                        <button
                          type="button"
                          onClick={() => setShowPastePanel(false)}
                          className="px-3 py-1.5 rounded-lg border border-[var(--app-border)] text-xs text-[var(--app-text-muted)] cursor-pointer"
                        >
                          取消
                        </button>
                        <button
                          type="button"
                          onClick={handleApplyBulkPaste}
                          className="px-3.5 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-medium cursor-pointer"
                        >
                          解析并展开到明细表
                        </button>
                      </div>
                    </div>
                  )}

                  {showSplitPanel && (
                    <div className="pt-3 border-t border-[var(--app-border)] flex flex-wrap items-end gap-3">
                      <div className="min-w-[160px] flex-1">
                        <label className="block text-[11px] font-medium text-[var(--app-text)] mb-1">
                          目标分配科室
                        </label>
                        <select
                          value={splitTargetDept}
                          onChange={e => setSplitTargetDept(e.target.value)}
                          className="w-full px-2.5 py-1.5 bg-[var(--app-surface)] border border-[var(--app-border)] rounded-lg text-xs text-[var(--app-text)]"
                        >
                          {departments.map(d => (
                            <option key={d.id || d.name} value={d.name}>
                              {d.name}（{d.buildingName} {d.defaultFloor}）
                            </option>
                          ))}
                        </select>
                      </div>
                      <div className="w-20">
                        <label className="block text-[11px] font-medium text-[var(--app-text)] mb-1">划拨台数</label>
                        <input
                          type="number"
                          min={1}
                          max={unitRows.length}
                          value={splitCount}
                          onChange={e => setSplitCount(Math.max(1, Number(e.target.value) || 1))}
                          className="w-full px-2.5 py-1.5 bg-[var(--app-surface)] border border-[var(--app-border)] rounded-lg font-mono tabular-nums text-xs text-[var(--app-text)]"
                        />
                      </div>
                      <div className="min-w-[150px] flex-1">
                        <label className="block text-[11px] font-medium text-[var(--app-text)] mb-1">
                          目标房间/位置（选填）
                        </label>
                        <input
                          type="text"
                          value={splitTargetLocation}
                          onChange={e => setSplitTargetLocation(e.target.value)}
                          placeholder="例：ICU 一病区 1-4床"
                          className="w-full px-2.5 py-1.5 bg-[var(--app-surface)] border border-[var(--app-border)] rounded-lg text-xs text-[var(--app-text)]"
                        />
                      </div>
                      <button
                        type="button"
                        onClick={handleQuickSplitDepartment}
                        className="px-3.5 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-medium cursor-pointer whitespace-nowrap"
                      >
                        确认划拨
                      </button>
                    </div>
                  )}

                  {scanFeedback && (
                    <div
                      className={`text-[11px] flex items-center justify-between gap-2 pt-1 ${
                        scanFeedback.type === 'success'
                          ? 'text-emerald-700 dark:text-emerald-300'
                          : 'text-amber-700 dark:text-amber-300'
                      }`}
                    >
                      <span>{scanFeedback.text}</span>
                      <button
                        type="button"
                        onClick={() => setScanFeedback(null)}
                        className="underline cursor-pointer shrink-0"
                      >
                        关闭
                      </button>
                    </div>
                  )}
                </div>

                {/* 高密度可编辑逐台明细表格 */}
                <div className="border border-[var(--app-border)] rounded-xl overflow-x-auto bg-[var(--app-surface)]">
                  <table className="w-full text-left border-collapse min-w-[920px]">
                    <thead>
                      <tr className="bg-[var(--app-bg)] border-b border-[var(--app-border)] text-[11px] font-semibold text-[var(--app-text-muted)]">
                        <th className="py-2.5 px-2 w-9 text-center">#</th>
                        <th className="py-2.5 px-2 w-32">
                          {intakeDomain === 'terminal' ? '终端流水号' : '资产编号'}
                        </th>
                        <th className="py-2.5 px-2 min-w-[175px]">
                          {intakeDomain === 'terminal' ? '出厂序列号 (SN)' : '出厂序列号 (SN / UDI)'}
                        </th>
                        {intakeDomain === 'terminal' ? (
                          <>
                            <th className="py-2.5 px-2 w-32">IP 地址</th>
                            <th className="py-2.5 px-2 w-32">主机名</th>
                          </>
                        ) : (
                          <th className="py-2.5 px-2 w-32">出厂日期</th>
                        )}
                        <th className="py-2.5 px-2 w-36">
                          {intakeDomain === 'terminal' ? '归属科室' : '使用科室'}
                        </th>
                        <th className="py-2.5 px-2 w-32">
                          {intakeDomain === 'terminal' ? '具体工位' : '具体房间'}
                        </th>
                        {intakeDomain !== 'terminal' && (
                          <th className="py-2.5 px-2 w-18 text-center">科内号</th>
                        )}
                        <th className="py-2.5 px-2 w-24">
                          {intakeDomain === 'terminal' ? '保管人' : '责任人'}
                        </th>
                        {intakeDomain !== 'terminal' && (
                          <th className="py-2.5 px-2 w-26 text-right">单台原值</th>
                        )}
                        <th className="py-2.5 px-2 w-16 text-center">操作</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--app-border)] text-xs">
                      {unitRows.map((row, idx) => {
                        const isBatchDup = inBatchDupKeys.has(row.rowKey);
                        const ledgerDupInfo = inLedgerDupKeys.get(row.rowKey);
                        return (
                          <tr
                            key={row.rowKey}
                            className={`hover:bg-[var(--app-bg)]/60 transition-colors ${
                              isBatchDup ? 'bg-rose-50/60 dark:bg-rose-950/20' : ''
                            }`}
                          >
                            <td className="py-2 px-2 text-center font-mono tabular-nums text-[var(--app-text-muted)]">
                              {idx + 1}
                            </td>

                            <td className="py-2 px-1.5">
                              <input
                                type="text"
                                value={row.assetNo}
                                onChange={e =>
                                  handleUpdateUnitRow(row.rowKey, { assetNo: e.target.value })
                                }
                                className="w-full px-2 py-1 bg-[var(--app-surface)] border border-[var(--app-border)] rounded font-mono tabular-nums text-xs text-[var(--app-text)] focus:outline-none focus:ring-1 focus:ring-indigo-500"
                              />
                            </td>

                            <td className="py-2 px-1.5">
                              <input
                                type="text"
                                value={row.sn}
                                onChange={e => handleRowSnChange(row.rowKey, e.target.value)}
                                placeholder="扫码或输入SN（留空自动生成临时号）"
                                className={`w-full px-2 py-1 bg-[var(--app-surface)] border rounded font-mono text-xs text-[var(--app-text)] focus:outline-none focus:ring-1 focus:ring-indigo-500 ${
                                  isBatchDup
                                    ? 'border-rose-500'
                                    : ledgerDupInfo
                                    ? 'border-amber-400'
                                    : 'border-[var(--app-border)]'
                                }`}
                              />
                              {isBatchDup && (
                                <div className="text-[10px] text-rose-600 mt-0.5">
                                  本批次内 SN 重复，请修改
                                </div>
                              )}
                              {!isBatchDup && ledgerDupInfo && (
                                <div className="text-[10px] text-amber-600 mt-0.5 truncate" title={ledgerDupInfo}>
                                  台账已有同 SN：{ledgerDupInfo}
                                </div>
                              )}
                            </td>

                            {intakeDomain === 'terminal' ? (
                              <>
                                <td className="py-2 px-1.5">
                                  <input
                                    type="text"
                                    value={row.ipAddress || ''}
                                    onChange={e =>
                                      handleUpdateUnitRow(row.rowKey, { ipAddress: e.target.value })
                                    }
                                    placeholder="192.168.x.x"
                                    className="w-full px-2 py-1 bg-[var(--app-surface)] border border-[var(--app-border)] rounded font-mono tabular-nums text-xs text-[var(--app-text)] focus:outline-none focus:ring-1 focus:ring-indigo-500"
                                  />
                                </td>
                                <td className="py-2 px-1.5">
                                  <input
                                    type="text"
                                    value={row.hostname || ''}
                                    onChange={e =>
                                      handleUpdateUnitRow(row.rowKey, { hostname: e.target.value })
                                    }
                                    placeholder="HIS-PC-01"
                                    className="w-full px-2 py-1 bg-[var(--app-surface)] border border-[var(--app-border)] rounded font-mono text-xs text-[var(--app-text)] focus:outline-none focus:ring-1 focus:ring-indigo-500"
                                  />
                                </td>
                              </>
                            ) : (
                              <td className="py-2 px-1.5">
                                <input
                                  type="date"
                                  value={row.manufactureDate}
                                  onChange={e =>
                                    handleUpdateUnitRow(row.rowKey, {
                                      manufactureDate: e.target.value,
                                      manufactureSource: '手工修改',
                                      manualManufactureDate: true
                                    })
                                  }
                                  title={`来源：${row.manufactureSource}`}
                                  className="w-full px-1.5 py-1 bg-[var(--app-surface)] border border-[var(--app-border)] rounded font-mono tabular-nums text-[11px] text-[var(--app-text)] focus:outline-none focus:ring-1 focus:ring-indigo-500"
                                />
                              </td>
                            )}

                            <td className="py-2 px-1.5">
                              <select
                                value={row.department}
                                onChange={e =>
                                  handleUpdateUnitRow(row.rowKey, { department: e.target.value })
                                }
                                className="w-full px-2 py-1 bg-[var(--app-surface)] border border-[var(--app-border)] rounded text-xs text-[var(--app-text)] focus:outline-none focus:ring-1 focus:ring-indigo-500"
                              >
                                {departments.map(d => (
                                  <option key={d.id || d.name} value={d.name}>
                                    {d.name}
                                  </option>
                                ))}
                              </select>
                            </td>

                            <td className="py-2 px-1.5">
                              <input
                                type="text"
                                value={row.usageLocation}
                                onChange={e =>
                                  handleUpdateUnitRow(row.rowKey, {
                                    usageLocation: e.target.value,
                                    manualLocation: true
                                  })
                                }
                                placeholder={intakeDomain === 'terminal' ? '工位/诊室' : '房间/床位'}
                                className="w-full px-2 py-1 bg-[var(--app-surface)] border border-[var(--app-border)] rounded text-xs text-[var(--app-text)] focus:outline-none focus:ring-1 focus:ring-indigo-500"
                              />
                            </td>

                            {intakeDomain !== 'terminal' && (
                              <td className="py-2 px-1.5">
                                <input
                                  type="text"
                                  value={row.internalNo}
                                  onChange={e =>
                                    handleUpdateUnitRow(row.rowKey, {
                                      internalNo: e.target.value.replace(/\D/g, '')
                                    })
                                  }
                                  className="w-full px-1.5 py-1 bg-[var(--app-surface)] border border-[var(--app-border)] rounded font-mono tabular-nums text-xs text-center font-semibold text-[var(--app-text)] focus:outline-none focus:ring-1 focus:ring-indigo-500"
                                />
                              </td>
                            )}

                            <td className="py-2 px-1.5">
                              <input
                                type="text"
                                value={row.manager}
                                onChange={e =>
                                  handleUpdateUnitRow(row.rowKey, {
                                    manager: e.target.value,
                                    manualManager: true
                                  })
                                }
                                className="w-full px-2 py-1 bg-[var(--app-surface)] border border-[var(--app-border)] rounded text-xs text-[var(--app-text)] focus:outline-none focus:ring-1 focus:ring-indigo-500"
                              />
                            </td>

                            {intakeDomain !== 'terminal' && (
                              <td className="py-2 px-1.5">
                                <input
                                  type="number"
                                  min={0}
                                  step="0.01"
                                  value={row.purchasePrice}
                                  onChange={e =>
                                    handleUpdateUnitRow(row.rowKey, {
                                      purchasePrice: Math.max(0, Number(e.target.value) || 0),
                                      manualPrice: true
                                    })
                                  }
                                  className="w-full px-2 py-1 bg-[var(--app-surface)] border border-[var(--app-border)] rounded font-mono tabular-nums text-xs text-right text-[var(--app-text)] focus:outline-none focus:ring-1 focus:ring-indigo-500"
                                />
                              </td>
                            )}

                            <td className="py-2 px-1.5">
                              <div className="flex items-center justify-center gap-0.5">
                                <button
                                  type="button"
                                  onClick={() => handleDuplicateRow(row.rowKey)}
                                  title="复制此行（清空SN）"
                                  className="p-1 rounded hover:bg-[var(--app-bg)] text-[var(--app-text-muted)] hover:text-indigo-600 cursor-pointer"
                                >
                                  <Copy className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  type="button"
                                  disabled={unitRows.length <= 1}
                                  onClick={() => handleDeleteRow(row.rowKey)}
                                  title="删除此行"
                                  className="p-1 rounded hover:bg-[var(--app-bg)] text-[var(--app-text-muted)] hover:text-rose-600 disabled:opacity-30 cursor-pointer"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </section>

          {formError && (
            <div className="px-4 py-3 rounded-lg border border-rose-300 bg-rose-50 dark:bg-rose-950/30 text-rose-700 dark:text-rose-300 text-xs font-medium flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{formError}</span>
            </div>
          )}
        </div>

        {/* ==================== 右侧栏：视觉识物与智能识别辅助区 ==================== */}
        <aside className="min-h-0 overflow-y-auto bg-[var(--app-bg)]/45 px-6 py-5 space-y-5 text-xs">
          {/* 与左侧 01. 标题栏完全同高同基线对齐 */}
          <div className="min-h-[30px] pb-2.5 border-b border-[var(--app-border)] flex items-center justify-between gap-3">
            <h2 className="text-sm font-semibold text-[var(--app-text)]">
              视觉识物与智能辅助
            </h2>
          </div>

          {/* 卡片 1：铭牌与外观采集（紧凑双栏，上传后自动隐藏按钮） */}
          <div className="rounded-xl border border-[var(--app-border)] bg-[var(--app-surface)] p-4 space-y-3">
            <NameplateVisualIntakePanel
              departments={departments}
              categoryMaster={activeCategoryMaster}
              mode="sidebar_assist"
              title={
                intakeDomain === 'terminal'
                  ? '铭牌 / 配置贴纸采集'
                  : '铭牌与整机外观'
              }
              onPrefillApply={handleSidebarNameplateApply}
              onResetVisuals={() => {
                setPendingVisualBindings(null);
                setOcrFilledFields({});
              }}
            />

            {pendingVisualBindings && pendingVisualBindings.photos.length > 0 && (
              <div className="pt-2.5 border-t border-[var(--app-border)] space-y-2 text-[11px]">
                <div className="flex items-center justify-between gap-2 text-emerald-700 dark:text-emerald-300">
                  <span className="inline-flex items-center gap-1.5 font-medium">
                    <Check className="w-3.5 h-3.5 shrink-0" />
                    <span>已就绪 {pendingVisualBindings.photos.length} 张照片</span>
                  </span>
                  <button
                    type="button"
                    onClick={() => setPendingVisualBindings(null)}
                    className="underline cursor-pointer shrink-0 text-slate-400 hover:text-[var(--app-text)]"
                  >
                    取消绑定
                  </button>
                </div>
                {intakeMode === 'batch' && (
                  <label className="inline-flex items-center gap-2 text-[var(--app-text-secondary)] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={applyVisualsToAllUnits}
                      onChange={e => setApplyVisualsToAllUnits(e.target.checked)}
                      className="rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                    />
                    <span>同步绑定到本批全部 {unitRows.length} 台</span>
                  </label>
                )}
              </div>
            )}
          </div>

          {/* 卡片 2：实时智能识别与回填摘要（无设备核心输入前整体视觉弱化） */}
          <div
            className={`rounded-xl border p-5 space-y-4 transition-all duration-200 ${
              isSmartCardActive
                ? 'border-[var(--app-border)] bg-[var(--app-surface)] opacity-100'
                : 'border-dashed border-[var(--app-border)] bg-[var(--app-surface)]/55 opacity-60'
            }`}
          >
            <div className="flex items-center justify-between gap-3 pb-2.5 border-b border-[var(--app-border)]">
              <div
                className={`flex items-center gap-2 text-xs font-semibold transition-colors ${
                  isSmartCardActive
                    ? 'text-[var(--app-text)]'
                    : 'text-slate-500 dark:text-slate-400'
                }`}
              >
                <Wand2
                  className={`w-4 h-4 shrink-0 transition-colors ${
                    isSmartCardActive ? 'text-indigo-600' : 'text-slate-400 dark:text-slate-500'
                  }`}
                />
                <span>智能识别与联动回填</span>
              </div>
              {intakeDomain === 'medical' && isSmartCardActive && Object.values(manualOverrides).some(Boolean) && (
                <button
                  type="button"
                  onClick={() => {
                    setManualOverrides({});
                    setAiInferBanner(null);
                  }}
                  className="text-[11px] font-medium text-slate-400 hover:text-indigo-600 inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
                >
                  <RefreshCw className="w-3 h-3" />
                  <span>重新智能填充</span>
                </button>
              )}
            </div>

            <dl className="divide-y divide-[var(--app-border)] text-xs">
              {intakeDomain === 'terminal' ? (
                <>
                  <div className="py-2.5 flex items-baseline justify-between gap-4">
                    <dt className="text-[11px] font-normal text-slate-400 dark:text-slate-400/80 shrink-0">终端类型</dt>
                    <dd className="text-right text-[13px] font-medium text-slate-900 dark:text-slate-50 truncate">
                      {TERMINAL_TYPE_OPTIONS.find(t => t.value === terminalType)?.label || '台式计算机'}
                    </dd>
                  </div>
                  <div className="py-2.5 flex items-baseline justify-between gap-4">
                    <dt className="text-[11px] font-normal text-slate-400 dark:text-slate-400/80 shrink-0">归属科室</dt>
                    <dd
                      className={`text-right truncate ${
                        sharedSpec.department
                          ? 'text-[13px] font-medium text-slate-900 dark:text-slate-50'
                          : 'text-xs font-normal text-slate-400 dark:text-slate-500'
                      }`}
                    >
                      {sharedSpec.department || '待指定'}
                    </dd>
                  </div>
                  <div className="py-2.5 flex items-baseline justify-between gap-4">
                    <dt className="text-[11px] font-normal text-slate-400 dark:text-slate-400/80 shrink-0">保管人</dt>
                    <dd
                      className={`text-right truncate ${
                        sharedSpec.manager
                          ? 'text-[13px] font-medium text-slate-900 dark:text-slate-50'
                          : 'text-xs font-normal text-slate-400 dark:text-slate-500'
                      }`}
                    >
                      {sharedSpec.manager || '待指定'}
                    </dd>
                  </div>
                  <div className="py-2.5 flex items-baseline justify-between gap-4">
                    <dt className="text-[11px] font-normal text-slate-400 dark:text-slate-400/80 shrink-0">草料目录</dt>
                    <dd className="text-right font-mono text-xs text-slate-600 dark:text-slate-300 truncate">
                      电脑及终端 (132606763)
                    </dd>
                  </div>
                </>
              ) : intakeDomain === 'non_medical' ? (
                <>
                  <div className="py-2.5 flex items-baseline justify-between gap-4">
                    <dt className="text-[11px] font-normal text-slate-400 dark:text-slate-400/80 shrink-0">监管归类</dt>
                    <dd className="text-right text-[13px] font-medium text-slate-900 dark:text-slate-50 truncate">
                      {NON_MEDICAL_SUBCATEGORY_META[nonMedicalSubCat].shortLabel}
                    </dd>
                  </div>
                  <div className="py-2.5 flex items-baseline justify-between gap-4">
                    <dt className="text-[11px] font-normal text-slate-400 dark:text-slate-400/80 shrink-0">资质凭证</dt>
                    <dd className="text-right text-[13px] font-medium text-slate-900 dark:text-slate-50 truncate">
                      {NON_MEDICAL_CERT_TYPE_LABELS[nonMedicalCertType]}
                    </dd>
                  </div>
                  <div className="py-2.5 flex items-baseline justify-between gap-4">
                    <dt className="text-[11px] font-normal text-slate-400 dark:text-slate-400/80 shrink-0">使用科室</dt>
                    <dd
                      className={`text-right truncate ${
                        sharedSpec.department
                          ? 'text-[13px] font-medium text-slate-900 dark:text-slate-50'
                          : 'text-xs font-normal text-slate-400 dark:text-slate-500'
                      }`}
                    >
                      {sharedSpec.department || '待指定'}
                    </dd>
                  </div>
                  <div className="py-2.5 flex items-baseline justify-between gap-4">
                    <dt className="text-[11px] font-normal text-slate-400 dark:text-slate-400/80 shrink-0">合规策略</dt>
                    <dd className="text-right text-xs text-slate-600 dark:text-slate-300">
                      豁免医疗注册证与强检
                    </dd>
                  </div>
                </>
              ) : (
                <>
                  <div className="py-2.5 flex items-baseline justify-between gap-4">
                    <dt className="text-[11px] font-normal text-slate-400 dark:text-slate-400/80 shrink-0">NMPA 分类</dt>
                    <dd
                      className={`text-right truncate ${
                        sharedSpec.category
                          ? 'text-[13px] font-medium text-slate-900 dark:text-slate-50'
                          : 'text-xs font-normal text-slate-400 dark:text-slate-500'
                      }`}
                      title={[sharedSpec.category, sharedSpec.level1Category, sharedSpec.level2Category]
                        .filter(Boolean)
                        .join(' / ')}
                    >
                      {sharedSpec.category
                        ? [sharedSpec.category, sharedSpec.level1Category, sharedSpec.level2Category]
                            .filter(Boolean)
                            .join(' / ')
                        : '输入品名自动匹配'}
                    </dd>
                  </div>
                  <div className="py-2.5 flex items-baseline justify-between gap-4">
                    <dt className="text-[11px] font-normal text-slate-400 dark:text-slate-400/80 shrink-0">计量判定</dt>
                    <dd
                      className={`text-right ${
                        !sharedSpec.name?.trim()
                          ? 'text-xs font-normal text-slate-400 dark:text-slate-500'
                          : livePolicyMatch.matchType === 'mandatory'
                          ? 'text-[13px] font-medium text-amber-700 dark:text-amber-400'
                          : livePolicyMatch.matchType === 'periodic_calibration'
                          ? 'text-[13px] font-medium text-indigo-700 dark:text-indigo-400'
                          : 'text-[13px] font-medium text-slate-700 dark:text-slate-200'
                      }`}
                    >
                      {!sharedSpec.name?.trim()
                        ? '待识别'
                        : livePolicyMatch.matchType === 'mandatory'
                        ? '法定强检（国家免费）'
                        : livePolicyMatch.matchType === 'periodic_calibration'
                        ? '医院定期校准'
                        : '常规免计量'}
                    </dd>
                  </div>
                  <div className="py-2.5 flex items-baseline justify-between gap-4">
                    <dt className="text-[11px] font-normal text-slate-400 dark:text-slate-400/80 shrink-0">推荐科室</dt>
                    <dd
                      className={`text-right truncate ${
                        sharedSpec.department
                          ? 'text-[13px] font-medium text-slate-900 dark:text-slate-50'
                          : 'text-xs font-normal text-slate-400 dark:text-slate-500'
                      }`}
                    >
                      {sharedSpec.department || '待识别'}
                      {smartInference.department && (
                        <span className="ml-1 font-normal text-[11px] text-slate-400">
                          ({manualOverrides.department ? '手工' : smartInference.department.source})
                        </span>
                      )}
                    </dd>
                  </div>
                  <div className="py-2.5 flex items-baseline justify-between gap-4">
                    <dt className="text-[11px] font-normal text-slate-400 dark:text-slate-400/80 shrink-0">专管责任人</dt>
                    <dd
                      className={`text-right truncate ${
                        sharedSpec.manager
                          ? 'text-[13px] font-medium text-slate-900 dark:text-slate-50'
                          : 'text-xs font-normal text-slate-400 dark:text-slate-500'
                      }`}
                    >
                      {sharedSpec.manager || '待分配'}
                      {smartInference.manager && (
                        <span className="ml-1 font-normal text-[11px] text-slate-400">
                          ({manualOverrides.manager ? '手工' : smartInference.manager.source})
                        </span>
                      )}
                    </dd>
                  </div>
                  <div className="py-2.5 flex items-baseline justify-between gap-4">
                    <dt className="text-[11px] font-normal text-slate-400 dark:text-slate-400/80 shrink-0">出厂日来源</dt>
                    <dd className="text-right font-mono tabular-nums text-xs text-slate-700 dark:text-slate-200">
                      {sharedSpec.manufactureDate || '—'} · <span className="text-slate-400">{manufactureSourceTag}</span>
                    </dd>
                  </div>
                  <div className="py-2.5 flex items-baseline justify-between gap-4">
                    <dt className="text-[11px] font-normal text-slate-400 dark:text-slate-400/80 shrink-0">采购合同</dt>
                    <dd
                      className={`text-right font-mono truncate ${
                        sharedSpec.contractNo
                          ? 'text-xs font-medium text-slate-900 dark:text-slate-50'
                          : 'text-xs font-normal text-slate-400 dark:text-slate-500'
                      }`}
                    >
                      {sharedSpec.contractNo || '未关联（购入日同入库日）'}
                    </dd>
                  </div>
                </>
              )}
            </dl>

            {/* 备选科室一键切换 */}
            {smartInference.alternativeDepartments.length > 0 && (
              <div className="pt-3 border-t border-[var(--app-border)] space-y-2">
                <div className="text-[11px] text-slate-400">备选推荐科室（点击回填左侧）：</div>
                <div className="flex flex-wrap gap-2">
                  {smartInference.alternativeDepartments.map(alt => (
                    <button
                      key={alt.id || alt.name}
                      type="button"
                      onClick={() => {
                        markManual('department');
                        setSharedSpec(prev => ({
                          ...prev,
                          department: alt.name,
                          building: alt.buildingName || prev.building,
                          floor: alt.defaultFloor || prev.floor,
                          nursePhone: alt.nursePhone || prev.nursePhone,
                          manager: manualOverrides.manager ? prev.manager : alt.defaultManager || prev.manager
                        }));
                      }}
                      className="px-2.5 py-1 rounded-md border border-[var(--app-border)] bg-[var(--app-bg)] hover:border-indigo-400 hover:text-indigo-700 text-xs text-[var(--app-text)] cursor-pointer transition-colors"
                    >
                      {alt.name}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* 医疗器械 AI 深度补全按钮（未输入设备名称/型号/注册证号时禁用且弱化） */}
            {intakeDomain === 'medical' && (
              <div className="pt-3 border-t border-[var(--app-border)] space-y-2.5">
                <button
                  type="button"
                  disabled={isAiInferring || !hasAiInferInput}
                  onClick={handleAiDeepInfer}
                  title={
                    hasAiInferInput
                      ? '调用 AI 深度推理 NMPA 分类、临床科室、专管责任人与使用年限'
                      : '请先在左侧输入或通过铭牌识物填充设备名称、规格型号或注册证号'
                  }
                  className={`w-full h-10 px-3.5 rounded-lg border text-xs font-medium inline-flex items-center justify-center gap-1.5 whitespace-nowrap transition-all ${
                    !hasAiInferInput
                      ? 'border-[var(--app-border)] bg-[var(--app-surface-subtle)] text-slate-400 dark:text-slate-500 cursor-not-allowed'
                      : 'border-indigo-200 dark:border-indigo-800/70 bg-indigo-50/70 dark:bg-indigo-950/30 hover:bg-indigo-100/80 dark:hover:bg-indigo-950/50 disabled:opacity-60 text-indigo-700 dark:text-indigo-300 cursor-pointer'
                  }`}
                >
                  {isAiInferring ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                  ) : (
                    <Sparkles className="w-3.5 h-3.5 shrink-0" />
                  )}
                  <span>
                    {isAiInferring
                      ? 'AI 深度推理中...'
                      : hasAiInferInput
                      ? 'AI 深度识别补全分类、科室与寿命'
                      : '输入名称 / 型号 / 注册证号后启用 AI 深度补全'}
                  </span>
                </button>

                {isAiInferring && aiInferStage && (
                  <div className="rounded-lg border border-indigo-200/70 dark:border-indigo-800/50 bg-[var(--app-surface-subtle)] px-3 py-2 flex items-center justify-between gap-2 text-[11px]">
                    <span className="inline-flex items-center gap-1.5 text-slate-700 dark:text-slate-200 min-w-0 truncate">
                      <Loader2 className="w-3 h-3 text-indigo-600 dark:text-indigo-400 animate-spin shrink-0" />
                      <span className="truncate">{aiInferStage}</span>
                    </span>
                    <span className="font-mono tabular-nums text-[10px] text-slate-400 shrink-0">
                      {(aiInferElapsedMs / 1000).toFixed(1)}s
                    </span>
                  </div>
                )}

                {aiInferBanner && hasAiInferInput && (
                  <div
                    className={`text-xs flex items-start justify-between gap-2 leading-relaxed ${
                      aiInferBanner.type === 'success'
                        ? 'text-emerald-700 dark:text-emerald-300'
                        : 'text-amber-700 dark:text-amber-300'
                    }`}
                  >
                    <span className="flex items-start gap-1.5">
                      {aiInferBanner.type === 'success' ? (
                        <Check className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                      ) : (
                        <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                      )}
                      <span>{aiInferBanner.text}</span>
                    </span>
                    <button
                      type="button"
                      onClick={() => setAiInferBanner(null)}
                      className="underline cursor-pointer shrink-0"
                    >
                      关闭
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>
        </aside>
      </div>

      {/* 底部固定汇总与提交操作栏（与顶部及主体左右边线严格对齐 px-6） */}
      <div className="px-6 py-3 border-t border-[var(--app-border)] bg-[var(--app-surface)] flex flex-wrap items-center justify-between gap-3 shrink-0">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[var(--app-text-muted)]">
          <span>
            本批合计{' '}
            <strong className="font-mono tabular-nums text-[var(--app-text)] text-sm">
              {batchSummary.totalCount}
            </strong>{' '}
            台
          </span>
          <span aria-hidden="true">·</span>
          {intakeDomain === 'terminal' ? (
            <span>
              目标目录{' '}
              <strong className="text-[var(--app-text)] font-medium">草料「电脑及终端」</strong>
            </span>
          ) : (
            <span>
              合计原值{' '}
              <strong className="font-mono tabular-nums text-[var(--app-text)] text-sm">
                ¥{batchSummary.totalPrice.toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
              </strong>
            </span>
          )}
          <span aria-hidden="true">·</span>
          <span>
            分布{' '}
            <strong className="font-mono tabular-nums text-[var(--app-text)]">
              {batchSummary.deptCount}
            </strong>{' '}
            个科室
          </span>
          {batchSummary.deptBreakdown.length > 1 && (
            <span className="text-[11px] truncate max-w-sm">
              （{batchSummary.deptBreakdown.map(([d, n]) => `${d} ${n}台`).join(' / ')}）
            </span>
          )}
          {hasMissingName && (
            <>
              <span aria-hidden="true">·</span>
              <button
                type="button"
                onClick={() => nameInputRef.current?.focus()}
                className="text-amber-600 dark:text-amber-400 hover:underline font-medium cursor-pointer whitespace-nowrap"
              >
                待补必填：{intakeDomain === 'terminal' ? '终端名称' : '设备名称'}
              </button>
            </>
          )}
        </div>

        <div className="flex items-center gap-2 flex-wrap shrink-0">
          {draftLastSavedAt && (
            <span className="text-[11px] font-mono tabular-nums text-slate-400 whitespace-nowrap mr-1">
              草稿已暂存 {formatShortClock(draftLastSavedAt)}
            </span>
          )}
          <button
            type="button"
            disabled={isSubmitting}
            onClick={handleResetWorkspace}
            className="px-3 py-2 border border-[var(--app-border)] rounded-lg text-xs font-medium text-[var(--app-text-muted)] hover:text-[var(--app-text)] hover:bg-[var(--app-bg)] inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0 transition-colors"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>重置清空</span>
          </button>

          <button
            type="button"
            disabled={isSubmitting}
            onClick={() => handleSubmit(false)}
            className="px-4 py-2 bg-slate-800 hover:bg-slate-900 dark:bg-slate-700 dark:hover:bg-slate-600 disabled:opacity-60 text-white rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0 transition-colors"
          >
            <Save className="w-4 h-4" />
            <span>
              {isSubmitting
                ? '正在提交入库...'
                : intakeDomain === 'terminal'
                ? batchSummary.totalCount > 1
                  ? `仅批量保存终端 (${batchSummary.totalCount} 台)`
                  : '仅保存终端入库'
                : batchSummary.totalCount > 1
                ? `仅批量保存 (${batchSummary.totalCount} 台)`
                : '仅保存入库'}
            </span>
          </button>

          <button
            type="button"
            disabled={isSubmitting}
            onClick={() => handleSubmit(true)}
            className="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0 transition-colors"
          >
            <Printer className="w-4 h-4" />
            <span>
              {isSubmitting
                ? '正在入库并生码...'
                : intakeDomain === 'terminal'
                ? batchSummary.totalCount > 1
                  ? `批量入库并生成草料终端码 · 打印 (${batchSummary.totalCount} 台)`
                  : '保存并生成草料终端码 · 打印'
                : batchSummary.totalCount > 1
                ? `批量入库并生成草料码 · 打印标牌 (${batchSummary.totalCount} 台)`
                : '保存并生成草料码 · 打印贴码'}
            </span>
          </button>
        </div>
      </div>
    </div>
  );
};
