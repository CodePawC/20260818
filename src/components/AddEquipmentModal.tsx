import React, { useState, useEffect, useMemo } from 'react';
import { MedicalEquipment, EquipmentStatus, DepartmentMaster, StaffPersonMaster, LocationRoomMaster, BuildingMaster, CampusMaster, MetrologyCatalogueItem, NmpaCategoryMasterItem, LaminarFilterConfig, LaminarFilterStageKey } from '../types';
import { X, Save, Building2, MapPin, Phone, Sparkles, Check, ShieldCheck, Scale, AlertCircle, Info, Tag, Hash, Wind, QrCode, Printer, Wand2, RefreshCw, FileText, Calendar, UserCheck } from 'lucide-react';
import { DepartmentSearchSelect, CascadingSpacePicker, StaffSearchSelect, CascadingCategoryPicker } from './StandardMasterDataSelector';
import { matchEquipmentToMetrologyCatalogue, enrichEquipmentWithMetrologyPolicy, DEFAULT_METROLOGY_CATALOGUE } from '../utils/metrologyCatalogueData';
import { DEFAULT_NMPA_CATEGORY_MASTER, NMPA_22_MAIN_CATEGORIES } from '../utils/nmpaCategoryData';
import { enrichEquipmentWithMasterData } from '../utils/masterData';
import { generatePureNumericInternalNo } from '../utils/internalNoGenerator';
import { createDefaultLaminarConfig, calculateNextFilterDueDate } from '../utils/laminarFilterUtils';
import { NameplateVisualIntakePanel, type NameplateApplyPayload } from './visual_recognition/NameplateVisualIntakePanel';
import type { PendingVisualBindingPhoto } from '../types/visualRecognitionTypes';
import {
  getTodayIsoDate,
  loadHospitalProcurementContracts,
  normalizeToIsoDate,
  runSmartEquipmentIntakeInference,
  shiftIsoDate
} from '../utils/smartEquipmentIntakeEngine';
import { parseUdiBarcode } from '../utils/udiParser';
import { parseApiJsonResponse } from '../utils/safeApiJson';

interface AddEquipmentModalProps {
  isOpen: boolean;
  editingEquipment: MedicalEquipment | null;
  departments: DepartmentMaster[];
  staff: StaffPersonMaster[];
  rooms: LocationRoomMaster[];
  buildings: BuildingMaster[];
  campuses: CampusMaster[];
  allEquipment?: MedicalEquipment[];
  metrologyCatalogue?: MetrologyCatalogueItem[];
  categoryMaster?: NmpaCategoryMasterItem[];
  onClose: () => void;
  onSubmit: (
    equipmentData: Partial<MedicalEquipment>,
    options?: {
      autoMintAndPrint?: boolean;
      visualBindings?: {
        photos: PendingVisualBindingPhoto[];
        profilePatch?: NameplateApplyPayload['profilePatch'];
      };
    }
  ) => void;
}

type SmartOverrideKey =
  | 'category'
  | 'department'
  | 'manager'
  | 'manufactureDate'
  | 'enableDate'
  | 'purchaseDate'
  | 'contractNo';

export const AddEquipmentModal: React.FC<AddEquipmentModalProps> = ({
  isOpen,
  editingEquipment,
  departments,
  staff,
  rooms,
  buildings,
  campuses,
  allEquipment = [],
  metrologyCatalogue,
  categoryMaster,
  onClose,
  onSubmit,
}) => {
  const todayIso = getTodayIsoDate();
  const [inboundDate, setInboundDate] = useState<string>(todayIso);
  const [manualOverrides, setManualOverrides] = useState<Partial<Record<SmartOverrideKey, boolean>>>({});
  const [manufactureSourceTag, setManufactureSourceTag] = useState<string>('默认推算');
  const [isAiInferring, setIsAiInferring] = useState(false);
  const [aiInferBanner, setAiInferBanner] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const [formData, setFormData] = useState<Partial<MedicalEquipment>>({
    id: '',
    assetNo: '',
    assetOwnership: '医院自有',
    codeId: '',
    internalNo: '',
    usageLocation: '',
    categoryNo: '',
    category: '',
    level1No: '',
    level1Category: '',
    level2No: '',
    level2Category: '',
    name: '',
    model: '',
    purchaseDate: todayIso,
    manufactureDate: shiftIsoDate(todayIso, -30),
    enableDate: todayIso,
    productValidity: '10',
    sn: '',
    manufacturer: '',
    calibration: 'Yes',
    calibrationUnit: '市级',
    department: '',
    building: '',
    floor: '',
    nursePhone: '',
    manager: '',
    status: '正常运行',
    purchasePrice: 0,
    location: '',
    registrationNo: '',
    contractNo: ''
  });
  const [formError, setFormError] = useState<string | null>(null);
  const [showVisualIntake, setShowVisualIntake] = useState(false);
  const [pendingVisualBindings, setPendingVisualBindings] = useState<{
    photos: PendingVisualBindingPhoto[];
    profilePatch?: NameplateApplyPayload['profilePatch'];
  } | null>(null);

  const activeCatalogue = metrologyCatalogue && metrologyCatalogue.length > 0
    ? metrologyCatalogue
    : DEFAULT_METROLOGY_CATALOGUE;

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

  const procurementContracts = useMemo(() => {
    if (!isOpen) return [];
    return loadHospitalProcurementContracts().filter(
      c => c.contractType === 'equipment_procurement' || !c.contractType
    );
  }, [isOpen]);

  const markManual = (...keys: SmartOverrideKey[]) => {
    setManualOverrides(prev => {
      const next = { ...prev };
      keys.forEach(k => { next[k] = true; });
      return next;
    });
  };

  // 实时综合智能推演（NMPA三级分类、使用科室、责任人、合同/购入日、出厂日、临床启用日）
  const smartInference = useMemo(() => {
    return runSmartEquipmentIntakeInference({
      name: formData.name,
      model: formData.model,
      sn: formData.sn,
      manufacturer: formData.manufacturer,
      registrationNo: formData.registrationNo,
      usageLocation: formData.usageLocation || formData.location,
      inboundDate,
      contractNo: manualOverrides.contractNo ? formData.contractNo : undefined,
      selectedDepartment: manualOverrides.department ? formData.department : undefined,
      allEquipment,
      departments,
      staff,
      categoryMaster: activeCategoryMaster,
      contracts: procurementContracts
    });
  }, [
    formData.name,
    formData.model,
    formData.sn,
    formData.manufacturer,
    formData.registrationNo,
    formData.usageLocation,
    formData.location,
    formData.contractNo,
    formData.department,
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

  // 动态计算该设备名称/型号/分类匹配到的国家强检目录规则
  const livePolicyMatch = useMemo(() => {
    return matchEquipmentToMetrologyCatalogue(
      formData.name || '',
      formData.model || '',
      `${formData.category || ''} ${formData.level1Category || ''} ${formData.level2Category || ''}`,
      activeCatalogue
    );
  }, [formData.name, formData.model, formData.category, formData.level1Category, formData.level2Category, activeCatalogue]);

  // 快捷从标准空间房间字典点选
  const handleSelectRoom = (room: LocationRoomMaster) => {
    if (room.departmentName) {
      markManual('department');
    }
    setFormData(prev => ({
      ...prev,
      building: room.buildingName,
      floor: room.floor,
      location: room.fullLocationPath,
      usageLocation: room.fullLocationPath,
      department: room.departmentName || prev.department
    }));
  };

  // 初始化表单（区分新建 vs 编辑）
  useEffect(() => {
    if (!isOpen) return;
    const nowIso = getTodayIsoDate();
    if (editingEquipment) {
      const normEnable = normalizeToIsoDate(editingEquipment.enableDate, nowIso);
      const normPurchase = normalizeToIsoDate(editingEquipment.purchaseDate, '');
      const normMfg = normalizeToIsoDate(editingEquipment.manufactureDate, '');
      setInboundDate(normEnable || nowIso);
      setFormData({
        ...editingEquipment,
        enableDate: normEnable,
        purchaseDate: normPurchase,
        manufactureDate: normMfg
      });
      setManualOverrides({
        category: true,
        department: true,
        manager: true,
        manufactureDate: Boolean(normMfg),
        enableDate: true,
        purchaseDate: Boolean(normPurchase),
        contractNo: Boolean(editingEquipment.contractNo)
      });
      setManufactureSourceTag(normMfg ? '历史档案' : '未填写');
    } else {
      const randomId = (10000 + Math.floor(Math.random() * 9000)).toString();
      const defaultDept = departments[0] || {
        name: '急诊科',
        buildingName: '1号楼 综合楼',
        defaultFloor: '1F',
        nursePhone: '7991000',
        defaultManager: '崔伟'
      };
      setInboundDate(nowIso);
      setManualOverrides({});
      setManufactureSourceTag('默认推算');
      setFormData({
        id: randomId,
        assetNo: `ZC-${new Date().getFullYear()}-${randomId}`,
        assetOwnership: '医院自有',
        codeId: '',
        internalNo: '',
        usageLocation: '',
        categoryNo: '',
        category: '',
        level1No: '',
        level1Category: '',
        level2No: '',
        level2Category: '',
        name: '',
        model: '',
        registrationNo: '',
        purchaseDate: nowIso,
        manufactureDate: shiftIsoDate(nowIso, -30),
        enableDate: nowIso,
        productValidity: '10',
        sn: '',
        manufacturer: '',
        calibration: 'Yes',
        calibrationUnit: '市级',
        department: defaultDept.name,
        building: defaultDept.buildingName,
        floor: defaultDept.defaultFloor,
        nursePhone: defaultDept.nursePhone,
        manager: defaultDept.defaultManager,
        status: '正常运行',
        purchasePrice: 0,
        location: '',
        contractNo: ''
      });
    }
    setFormError(null);
    setAiInferBanner(null);
    setShowVisualIntake(false);
    setPendingVisualBindings(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editingEquipment, isOpen]);

  // 新建模式下：根据 smartInference 自动同步未被人工锁定的字段
  useEffect(() => {
    if (!isOpen || editingEquipment || formData.assetCategoryType === 'non_medical_special') return;

    setFormData(prev => {
      let changed = false;
      const next: Partial<MedicalEquipment> = { ...prev };

      // 1. NMPA 大类 / 一级分类 / 二级分类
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
          if (cat.riskClass) next.riskClass = cat.riskClass as any;
          if (cat.depreciationYears) next.depreciationYears = cat.depreciationYears;
          if (cat.productValidity) next.productValidity = cat.productValidity;
          changed = true;
        }
      }

      // 2. 使用科室（并联动楼宇、楼层、护士站分机）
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

      // 3. 设备责任人
      if (!manualOverrides.manager && smartInference.manager) {
        const mgrName = smartInference.manager.value.name;
        if (mgrName && next.manager !== mgrName) {
          next.manager = mgrName;
          changed = true;
        }
      }

      // 4. 采购合同号自动关联
      if (!manualOverrides.contractNo) {
        const matchedNo = smartInference.matchedContract?.contract.contractNo || '';
        if ((next.contractNo || '') !== matchedNo) {
          next.contractNo = matchedNo;
          changed = true;
        }
      }

      // 5. 购入日期（有合同取合同签约日，无合同默认同入库日期）
      if (!manualOverrides.purchaseDate) {
        const targetPurchase = smartInference.purchaseDate.value;
        if (next.purchaseDate !== targetPurchase) {
          next.purchaseDate = targetPurchase;
          changed = true;
        }
      }

      // 6. 临床启用日期（默认同入库日期）
      if (!manualOverrides.enableDate) {
        const targetEnable = smartInference.enableDate.value;
        if (next.enableDate !== targetEnable) {
          next.enableDate = targetEnable;
          changed = true;
        }
      }

      // 7. 出厂日期（UDI/SN日期码解析或默认推算）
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
  }, [isOpen, editingEquipment, formData.assetCategoryType, smartInference, manualOverrides]);

  // 调用服务端 AI 深度识别补全（针对疑难/生僻品名或需要语义归口的设备）
  const handleAiDeepInfer = async () => {
    if (!formData.name?.trim() && !formData.model?.trim() && !formData.registrationNo?.trim()) {
      setAiInferBanner({ type: 'error', text: '请先输入设备名称、规格型号或注册证号，再点击 AI 深度补全。' });
      return;
    }
    setIsAiInferring(true);
    setAiInferBanner(null);
    try {
      const engineeringPool = staff
        .filter(s => s.status === 'active' && (s.stakeholderCategory === 'hospital_engineering' || s.role === '维修工程师' || s.role === '设备管理员' || s.isEquipmentAdmin))
        .slice(0, 25)
        .map(s => ({
          name: s.name,
          departmentName: s.departmentName,
          role: s.role,
          specialties: s.specialties || []
        }));

      const res = await fetch('/api/equipment/smart-intake-infer', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: formData.name || '',
          model: formData.model || '',
          sn: formData.sn || '',
          manufacturer: formData.manufacturer || '',
          registrationNo: formData.registrationNo || '',
          usageLocation: formData.usageLocation || formData.location || '',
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
        })
      });
      const json = await parseApiJsonResponse<any>(res, 'AI 深度智能补全失败');
      if (!res.ok || !json.success || !json.data) {
        throw new Error(json.error || 'AI 深度智能补全失败');
      }

      const ai = json.data;
      const matchedMaster =
        (ai.categoryMasterId && activeCategoryMaster.find(c => c.id === ai.categoryMasterId)) ||
        (ai.categoryCode &&
          activeCategoryMaster.find(
            c =>
              c.categoryCode === String(ai.categoryCode).padStart(2, '0') &&
              (ai.level2Category ? c.level2Name.includes(ai.level2Category) || ai.level2Category.includes(c.level2Name) : true)
          )) ||
        (ai.categoryCode && activeCategoryMaster.find(c => c.categoryCode === String(ai.categoryCode).padStart(2, '0')));

      const matchedDept = ai.recommendedDepartment
        ? departments.find(d => d.name === ai.recommendedDepartment || d.name.includes(ai.recommendedDepartment))
        : undefined;

      const aiMfgDate = normalizeToIsoDate(ai.manufactureDate, '');

      setFormData(prev => ({
        ...prev,
        ...(matchedMaster
          ? {
              categoryNo: matchedMaster.categoryCode,
              category: matchedMaster.categoryName,
              level1No: matchedMaster.level1Code,
              level1Category: matchedMaster.level1Name,
              level2No: matchedMaster.level2Code,
              level2Category: matchedMaster.level2Name,
              riskClass: (ai.riskClass || matchedMaster.riskClass) as any,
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
        ...(!prev.manufacturer?.trim() && ai.suggestedManufacturer ? { manufacturer: ai.suggestedManufacturer } : {}),
        ...(aiMfgDate ? { manufactureDate: aiMfgDate } : {}),
        ...(ai.productValidityYears && Number(ai.productValidityYears) > 0
          ? { productValidity: String(ai.productValidityYears) }
          : {})
      }));

      // 锁定 AI 深度补全结果，避免立刻被本地规则覆盖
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
        matchedMaster ? `分类「${matchedMaster.categoryName} / ${matchedMaster.level1Name} / ${matchedMaster.level2Name}」` : '',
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
      setIsAiInferring(false);
    }
  };

  // 一键解锁所有人工覆写并重新按本地智能规则全量同步
  const handleResetSmartAutoFill = () => {
    setManualOverrides({});
    setAiInferBanner(null);
  };

  // 处理 SN 输入（若扫入完整 UDI 条码，自动拆解 SN 与出厂日期）
  const handleSnChange = (rawVal: string) => {
    const trimmed = rawVal.trim();
    if (trimmed.length >= 18 && (trimmed.includes('(01)') || trimmed.includes('(11)') || trimmed.includes('(21)'))) {
      const udi = parseUdiBarcode(trimmed);
      if (udi.serialNumber || udi.manufacturingDate) {
        setFormData(prev => ({
          ...prev,
          sn: udi.serialNumber || trimmed,
          ...(udi.manufacturingDate ? { manufactureDate: udi.manufacturingDate } : {})
        }));
        if (udi.manufacturingDate) {
          setManufactureSourceTag('UDI解析');
          markManual('manufactureDate');
        }
        return;
      }
    }
    setFormData(prev => ({ ...prev, sn: rawVal }));
  };

  if (!isOpen) return null;

  const isNonMedicalSpecial = formData.assetCategoryType === 'non_medical_special';

  const handleToggleAssetCategoryType = (targetType: 'medical' | 'non_medical_special') => {
    if (targetType === 'non_medical_special') {
      const orDept = departments.find(d => d.name.includes('手术'))?.name || '麻醉手术科';
      const defaultRoom = formData.usageLocation || '洁净手术间';
      const nextCfg = formData.laminarFilterConfig || createDefaultLaminarConfig('千级(II级)', defaultRoom);
      setFormData(prev => ({
        ...prev,
        assetCategoryType: 'non_medical_special',
        specialTag: '非医特殊设备 · 手术室层流净化',
        categoryNo: '99',
        category: '99 非医特殊设备',
        level1No: '99-01',
        level1Category: '99-01 洁净与净化保障设备',
        level2No: '99-01-01',
        level2Category: '99-01-01 手术室层流净化机组',
        department: prev.department === '急诊科' ? orDept : prev.department,
        calibration: 'No',
        calibrationType: '免计量',
        feePolicy: 'none',
        calibrationUnit: '免检',
        laminarFilterConfig: nextCfg
      }));
    } else {
      setManualOverrides(prev => ({ ...prev, category: false }));
      setFormData(prev => ({
        ...prev,
        assetCategoryType: 'medical',
        specialTag: undefined,
        categoryNo: '06',
        category: '06 医用成像器械',
        level1No: '06-01',
        level1Category: '诊断X射线机',
        level2No: '01',
        level2Category: '血管造影X射线机',
        calibration: 'Yes',
        calibrationType: undefined,
        feePolicy: undefined,
        calibrationUnit: '市级'
      }));
    }
  };

  const updateLaminarStageField = (
    stageKey: LaminarFilterStageKey,
    patch: Partial<LaminarFilterConfig['coarse']>
  ) => {
    setFormData(prev => {
      const baseCfg = prev.laminarFilterConfig || createDefaultLaminarConfig('千级(II级)', prev.usageLocation || '洁净手术间');
      const currentStage = baseCfg[stageKey];
      const updatedStage = { ...currentStage, ...patch };
      updatedStage.nextDueDate = calculateNextFilterDueDate(updatedStage.lastReplacedDate, updatedStage.cycleMonths);
      return {
        ...prev,
        laminarFilterConfig: {
          ...baseCfg,
          [stageKey]: updatedStage
        }
      };
    });
  };

  const submitWithOptions = (autoMintAndPrint: boolean) => {
    if (!formData.name?.trim()) {
      setFormError('请填写设备名称！');
      return;
    }
    setFormError(null);

    const effectiveInbound = normalizeToIsoDate(inboundDate, getTodayIsoDate());
    const finalEnableDate = normalizeToIsoDate(formData.enableDate, effectiveInbound);
    const finalPurchaseDate = normalizeToIsoDate(
      formData.purchaseDate,
      smartInference.purchaseDate.value || effectiveInbound
    );
    const finalManufactureDate = normalizeToIsoDate(
      formData.manufactureDate,
      smartInference.manufactureDate.value || shiftIsoDate(finalPurchaseDate, -30)
    );
    const finalSn =
      formData.sn?.trim() ||
      `TMP-${effectiveInbound.replace(/-/g, '')}-${(formData.id || Date.now().toString()).slice(-4)}`;

    const normalizedDraft: MedicalEquipment = {
      ...(formData as MedicalEquipment),
      sn: finalSn,
      enableDate: finalEnableDate,
      purchaseDate: finalPurchaseDate,
      manufactureDate: finalManufactureDate,
      contractNo: formData.contractNo?.trim() || undefined
    };

    if (normalizedDraft.assetCategoryType === 'non_medical_special') {
      const cfg = normalizedDraft.laminarFilterConfig || createDefaultLaminarConfig('千级(II级)', normalizedDraft.usageLocation || normalizedDraft.name);
      const earliestDue = [cfg.coarse.nextDueDate, cfg.medium.nextDueDate, cfg.hepa.nextDueDate].filter(Boolean).sort()[0];
      const latestLast = [cfg.coarse.lastReplacedDate, cfg.medium.lastReplacedDate, cfg.hepa.lastReplacedDate].filter(Boolean).sort().reverse()[0];

      const nonMedProcessed: MedicalEquipment = {
        ...normalizedDraft,
        assetCategoryType: 'non_medical_special',
        specialTag: normalizedDraft.specialTag || '非医特殊设备 · 手术室层流净化',
        categoryNo: '99',
        category: '99 非医特殊设备',
        level1No: '99-01',
        level1Category: '99-01 洁净与净化保障设备',
        level2No: '99-01-01',
        level2Category: '99-01-01 手术室层流净化机组',
        calibration: 'No',
        calibrationType: '免计量',
        feePolicy: 'none',
        calibrationUnit: '免检',
        caoliaoCodeName: normalizedDraft.caoliaoCodeName || `${normalizedDraft.department || '麻醉手术科'}-${normalizedDraft.name}`,
        lastMaintenanceDate: latestLast || normalizedDraft.lastMaintenanceDate || effectiveInbound,
        nextMaintenanceDate: earliestDue || normalizedDraft.nextMaintenanceDate || effectiveInbound,
        laminarFilterConfig: cfg
      };
      onSubmit(nonMedProcessed, { autoMintAndPrint });
      onClose();
      return;
    }

    // 1. 同步主数据 (科室电话、标准空间、责任人)
    let processed = enrichEquipmentWithMasterData(
      normalizedDraft,
      departments,
      false
    );

    // 2. 同步强检目录政策动态判定
    processed = enrichEquipmentWithMetrologyPolicy(processed, activeCatalogue);

    onSubmit(processed, {
      autoMintAndPrint,
      visualBindings: pendingVisualBindings || undefined
    });
    onClose();
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    submitWithOptions(false);
  };

  // 匹配当前选中科室相关的人员名册
  const filteredStaffForDept = staff.filter(
    s => s.departmentName === formData.department || s.role === '设备管理员' || s.role === '维修工程师'
  );

  // 匹配当前科室关联的空间房间
  const filteredRoomsForDept = rooms.filter(
    r => r.departmentName === formData.department || r.buildingName === formData.building
  );


  return (
    <div className="apple-modal-backdrop" onClick={onClose}>
      <div
        className="apple-modal-panel apple-modal-lg"
        onClick={e => e.stopPropagation()}
      >
        {/* Header */}
        <div className="apple-modal-header">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-xl bg-[var(--app-accent-soft)] text-[var(--app-accent)] border border-[var(--app-accent-border)] flex items-center justify-center shrink-0">
              <Building2 className="w-4 h-4" />
            </div>
            <h2 className="text-[0.95rem] font-semibold text-[var(--app-text)] tracking-[-0.015em] truncate">
              {editingEquipment ? '编辑设备档案' : '新增设备入库登记'}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="apple-close-btn"
            aria-label="关闭"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Form Body */}
        <form onSubmit={handleSubmit} className="flex-1 overflow-y-auto p-6 space-y-5 text-xs">
          {/* 铭牌+外观视觉快速建档快捷入口（仅新建模式） */}
          {!editingEquipment && (
            <div className="rounded-xl border border-[var(--app-accent-border)] bg-[var(--app-accent-soft)] p-3.5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Sparkles className="w-4 h-4 text-[var(--app-accent)] shrink-0" />
                  <div>
                    <div className="text-xs font-semibold text-[var(--app-text)]">
                      拍照识铭牌 + 外观自动预填（视觉快速建档）
                    </div>
                    <div className="text-[11px] text-[var(--app-text-muted)]">
                      拍摄设备铭牌与外观照，AI 自动提取名称、型号、序列号、注册证与厂家，提交时同步绑定多角度参考图库
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setShowVisualIntake(prev => !prev)}
                  className="px-3 py-1.5 rounded-lg bg-[var(--app-accent-solid)] hover:bg-[var(--app-accent-hover)] text-white text-xs font-semibold cursor-pointer whitespace-nowrap"
                >
                  {showVisualIntake ? '收起视觉识铭牌' : '打开拍照识铭牌'}
                </button>
              </div>

              {pendingVisualBindings && pendingVisualBindings.photos.length > 0 && (
                <div className="px-3 py-2 rounded-lg border border-emerald-200 dark:border-emerald-900 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-300 text-[11px] flex items-center justify-between gap-2">
                  <span className="flex items-center gap-1.5">
                    <Check className="w-3.5 h-3.5 shrink-0" />
                    <span>
                      已预填铭牌字段，并将于提交建档时自动绑定 <strong>{pendingVisualBindings.photos.length}</strong> 张外观与铭牌参考照至设备图库
                    </span>
                  </span>
                  <button
                    type="button"
                    onClick={() => setPendingVisualBindings(null)}
                    className="underline cursor-pointer shrink-0"
                  >
                    取消图库绑定
                  </button>
                </div>
              )}

              {showVisualIntake && (
                <div className="pt-2 border-t border-[var(--app-accent-border)]">
                  <NameplateVisualIntakePanel
                    departments={departments}
                    categoryMaster={categoryMaster}
                    mode="prefill_modal"
                    onPrefillApply={(payload) => {
                      const patch = payload.equipmentPatch;
                      const ocrMfg = normalizeToIsoDate(patch.manufactureDate, '');
                      setFormData(prev => ({
                        ...prev,
                        ...patch,
                        ...(ocrMfg ? { manufactureDate: ocrMfg } : {}),
                        enableDate: prev.enableDate || inboundDate,
                        department: manualOverrides.department
                          ? prev.department
                          : patch.department || prev.department
                      }));
                      if (ocrMfg) {
                        setManufactureSourceTag('铭牌识别');
                        markManual('manufactureDate');
                      }
                      setPendingVisualBindings({
                        photos: payload.bindingPhotos,
                        profilePatch: payload.profilePatch
                      });
                      setShowVisualIntake(false);
                    }}
                  />
                </div>
              )}
            </div>
          )}

          {/* 智能入库实时识别与 AI 深度补全栏 */}
          {!isNonMedicalSpecial && (() => {
            const hasAiInput = Boolean(
              formData.name?.trim() || formData.model?.trim() || formData.registrationNo?.trim()
            );
            return (
            <div
              className={`rounded-xl border p-3 space-y-2 transition-all duration-200 ${
                hasAiInput
                  ? 'border-indigo-200/80 bg-gradient-to-r from-indigo-50/80 via-white to-sky-50/70 opacity-100'
                  : 'border-dashed border-slate-200 bg-slate-50/60 opacity-65'
              }`}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <div
                    className={`w-7 h-7 rounded-lg flex items-center justify-center shrink-0 transition-colors ${
                      hasAiInput
                        ? 'bg-indigo-600 text-white shadow-2xs'
                        : 'bg-slate-300 text-white'
                    }`}
                  >
                    <Wand2 className="w-3.5 h-3.5" />
                  </div>
                  <div className="min-w-0">
                    <div
                      className={`text-xs font-bold flex items-center gap-1.5 flex-wrap ${
                        hasAiInput ? 'text-slate-900' : 'text-slate-500'
                      }`}
                    >
                      <span>智能入库识别引擎</span>
                      <span
                        className={`text-[10px] font-medium px-1.5 py-0.5 rounded ${
                          hasAiInput
                            ? 'text-indigo-700 bg-indigo-100/80'
                            : 'text-slate-500 bg-slate-200/70'
                        }`}
                      >
                        输入名称/型号/注册证/SN 实时自动补全
                      </span>
                    </div>
                    <div className="text-[11px] text-slate-600 truncate">
                      {hasAiInput ? (
                        <>
                          分类：
                          <strong className="text-slate-900">
                            {formData.categoryNo ? `${formData.categoryNo} ` : ''}
                            {formData.level2Category || formData.level1Category || formData.category || '待识别'}
                          </strong>
                          {' · '}科室：<strong className="text-slate-900">{formData.department || '待识别'}</strong>
                          {' · '}责任人：<strong className="text-slate-900">{formData.manager || '待分配'}</strong>
                          {' · '}购入日：
                          <strong className="text-slate-900">
                            {formData.contractNo ? '合同签约日' : '无合同默认同入库日'}
                          </strong>
                        </>
                      ) : (
                        '请先输入设备名称、规格型号或注册证号，将自动启用实时识别与 AI 深度补全'
                      )}
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  {!editingEquipment && hasAiInput && Object.values(manualOverrides).some(Boolean) && (
                    <button
                      type="button"
                      onClick={handleResetSmartAutoFill}
                      className="px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-[11px] font-semibold flex items-center gap-1 cursor-pointer transition"
                      title="解除手工锁定并按当前名称/型号/注册证重新智能填充"
                    >
                      <RefreshCw className="w-3 h-3" />
                      <span>重新智能填充</span>
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={isAiInferring || !hasAiInput}
                    onClick={handleAiDeepInfer}
                    className={`px-3 py-1.5 rounded-lg text-[11px] font-semibold flex items-center gap-1.5 transition ${
                      !hasAiInput
                        ? 'border border-slate-200 bg-slate-100 text-slate-400 cursor-not-allowed'
                        : 'bg-indigo-600 hover:bg-indigo-700 disabled:opacity-60 text-white cursor-pointer shadow-2xs'
                    }`}
                    title={
                      hasAiInput
                        ? '调用 AI 模型对生僻品名或复杂注册证进行深度分类、科室与责任人推理补全'
                        : '请先输入设备名称、规格型号或注册证号'
                    }
                  >
                    <Sparkles className={`w-3.5 h-3.5 ${isAiInferring ? 'animate-spin' : ''}`} />
                    <span>{isAiInferring ? 'AI 识别中...' : 'AI 深度识别补全'}</span>
                  </button>
                </div>
              </div>

              {aiInferBanner && hasAiInput && (
                <div
                  className={`px-2.5 py-1.5 rounded-lg text-[11px] flex items-center justify-between gap-2 border ${
                    aiInferBanner.type === 'success'
                      ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                      : 'bg-amber-50 border-amber-200 text-amber-800'
                  }`}
                >
                  <span className="flex items-center gap-1.5">
                    {aiInferBanner.type === 'success' ? (
                      <Check className="w-3.5 h-3.5 shrink-0 text-emerald-600" />
                    ) : (
                      <AlertCircle className="w-3.5 h-3.5 shrink-0 text-amber-600" />
                    )}
                    <span>{aiInferBanner.text}</span>
                  </span>
                  <button
                    type="button"
                    onClick={() => setAiInferBanner(null)}
                    className="text-[10px] underline opacity-75 hover:opacity-100 cursor-pointer shrink-0"
                  >
                    关闭
                  </button>
                </div>
              )}
            </div>
            );
          })()}

          {/* Section 1: 设备基础规格 */}
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="font-bold text-slate-800 text-xs uppercase tracking-wider text-indigo-700 flex items-center gap-1.5">
                <span>1. 设备基本资产规格</span>
              </h3>
              {editingEquipment && isNonMedicalSpecial && (
                <div className="inline-flex bg-slate-100 p-0.5 rounded-lg border border-slate-200">
                  <button
                    type="button"
                    onClick={() => handleToggleAssetCategoryType('medical')}
                    className="px-2.5 py-1 rounded text-[11px] font-semibold transition text-slate-600 hover:text-slate-900"
                  >
                    转为医疗器械
                  </button>
                  <span className="px-2.5 py-1 rounded text-[11px] font-semibold flex items-center gap-1 bg-cyan-700 text-white shadow-2xs">
                    <Wind className="w-3 h-3" />
                    非医设备档案
                  </span>
                </div>
              )}
            </div>
            
            {/* 资产编号、资产归属、code_id、课内编号 */}
            <div className="grid grid-cols-2 md:grid-cols-4 gap-3 bg-blue-50/50 p-3 rounded-xl border border-blue-100">
              <div>
                <label className="block font-bold text-slate-800 text-xs mb-1">
                  资产编号 <span className="text-slate-400 font-normal">(Asset No.)</span>
                </label>
                <input
                  type="text"
                  value={formData.assetNo || ''}
                  onChange={(e) => setFormData({ ...formData, assetNo: e.target.value })}
                  placeholder="例：ZC-2023-10086"
                  className="w-full px-3 py-1.5 bg-white border border-slate-300 rounded-md font-mono text-xs focus:ring-2 focus:ring-blue-500 font-semibold"
                />
              </div>

              <div>
                <label className="block font-bold text-slate-800 text-xs mb-1">
                  资产归属 <span className="text-slate-400 font-normal">(Ownership)</span>
                </label>
                <select
                  value={formData.assetOwnership || '医院自有'}
                  onChange={(e) => setFormData({ ...formData, assetOwnership: e.target.value })}
                  className="w-full px-3 py-1.5 bg-white border border-slate-300 rounded-md text-xs font-semibold focus:ring-2 focus:ring-blue-500"
                >
                  <option value="医院自有">医院自有 (固定资产)</option>
                  <option value="经营性租赁">经营性租赁</option>
                  <option value="融资租赁">融资租赁</option>
                  <option value="厂商投放">厂商投放 (耗材联动)</option>
                  <option value="借用设备">跨机构/跨科借用</option>
                  <option value="受赠资产">公益受赠资产</option>
                  <option value="科室自筹">科室自筹</option>
                </select>
              </div>

              <div>
                <label className="block font-bold text-slate-800 text-xs mb-1">
                  code_id <span className="text-slate-400 font-normal">(草料活码ID)</span>
                </label>
                <input
                  type="text"
                  value={formData.codeId || ''}
                  onChange={(e) => setFormData({ ...formData, codeId: e.target.value })}
                  placeholder="留空可保存后自动草料生码"
                  className="w-full px-3 py-1.5 bg-white border border-slate-300 rounded-md font-mono text-xs focus:ring-2 focus:ring-blue-500"
                />
              </div>

              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="block font-bold text-slate-800 text-xs">
                    科室内部编号 <span className="text-slate-400 font-normal">(纯数字自增)</span>
                  </label>
                  <button
                    type="button"
                    onClick={() => {
                      const nextNo = generatePureNumericInternalNo(formData, allEquipment);
                      setFormData(prev => ({ ...prev, internalNo: nextNo }));
                    }}
                    className="text-[11px] text-blue-600 hover:text-blue-800 font-bold flex items-center gap-0.5 cursor-pointer bg-blue-50 hover:bg-blue-100 px-1.5 py-0.5 rounded transition"
                    title="按【当前科室 + 二级品目】生成纯数字顺序号"
                  >
                    <Hash className="w-3 h-3" />
                    <span>自动分配</span>
                  </button>
                </div>
                <input
                  type="text"
                  value={formData.internalNo || ''}
                  onChange={(e) => setFormData({ ...formData, internalNo: e.target.value.replace(/\D/g, '') })}
                  placeholder="例：1, 2, 3 (纯数字)"
                  className="w-full px-3 py-1.5 bg-white border border-slate-300 rounded-md font-mono text-xs focus:ring-2 focus:ring-blue-500 font-bold text-amber-900"
                  title="纯数字编号：同科室同二级品目下自动按自然数1,2,3顺序递增"
                />
              </div>
            </div>

            <div className="grid grid-cols-3 gap-3">
              <div>
                <label className="block font-medium text-slate-700 mb-1">
                  设备名称 <span className="text-rose-500">*</span>
                </label>
                <input
                  type="text"
                  required
                  value={formData.name || ''}
                  onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                  placeholder="例：医用多参数监护仪"
                  className="w-full px-3 py-1.5 border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-indigo-500 font-semibold"
                />
              </div>

              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="block font-medium text-slate-700">
                    出厂序列号(SN)
                  </label>
                  <button
                    type="button"
                    onClick={() => {
                      const tempSn = `TMP-${inboundDate.replace(/-/g, '')}-${(formData.id || Date.now().toString()).slice(-4)}`;
                      setFormData(prev => ({ ...prev, sn: tempSn }));
                    }}
                    className="text-[10px] text-indigo-600 hover:text-indigo-800 font-semibold cursor-pointer"
                    title="针对无序列号的光学视管/小器械生成临时号"
                  >
                    无SN生成临时号
                  </button>
                </div>
                <input
                  type="text"
                  value={formData.sn || ''}
                  onChange={(e) => handleSnChange(e.target.value)}
                  placeholder="支持扫入UDI或填SN（自动解析出厂日）"
                  className="w-full px-3 py-1.5 border border-slate-300 rounded-md font-mono focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>

              <div>
                <label className="block font-medium text-slate-700 mb-1">规格型号</label>
                <input
                  type="text"
                  value={formData.model || ''}
                  onChange={(e) => setFormData({ ...formData, model: e.target.value })}
                  placeholder="例：BeneVision N17"
                  className="w-full px-3 py-1.5 border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>
            </div>

            {isNonMedicalSpecial ? (
              <div className="p-3.5 bg-cyan-50/40 border border-cyan-200 rounded-xl space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-cyan-200/60">
                  <div className="flex items-center gap-1.5">
                    <Wind className="w-4 h-4 text-cyan-700" />
                    <span className="font-bold text-slate-900 text-xs">
                      非医特殊设备 · 手术室层流净化机组与初/中/高三级过滤器周期
                    </span>
                  </div>
                  <span className="text-[11px] font-mono text-cyan-800">
                    类目 99 · 豁免医疗强检
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">独立建档手术间 / 洁净区域名称</label>
                    <input
                      type="text"
                      value={formData.laminarFilterConfig?.roomName || ''}
                      onChange={(e) =>
                        setFormData(prev => ({
                          ...prev,
                          usageLocation: e.target.value,
                          laminarFilterConfig: {
                            ...(prev.laminarFilterConfig || createDefaultLaminarConfig('千级(II级)', e.target.value)),
                            roomName: e.target.value
                          }
                        }))
                      }
                      placeholder="例：洁净手术9间（百级骨科）"
                      className="w-full px-3 py-1.5 bg-white border border-slate-300 rounded-md focus:ring-2 focus:ring-cyan-500"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">手术室洁净度级别</label>
                    <select
                      value={formData.laminarFilterConfig?.cleanlinessGrade || '千级(II级)'}
                      onChange={(e) => {
                        const grade = e.target.value as LaminarFilterConfig['cleanlinessGrade'];
                        const room = formData.laminarFilterConfig?.roomName || formData.usageLocation || '洁净手术间';
                        setFormData(prev => ({
                          ...prev,
                          laminarFilterConfig: createDefaultLaminarConfig(grade, room)
                        }));
                      }}
                      className="w-full px-3 py-1.5 bg-white border border-slate-300 rounded-md focus:ring-2 focus:ring-cyan-500 font-semibold"
                    >
                      <option value="百级(I级)">百级 (I级 · 心脏/关节/神经外科)</option>
                      <option value="千级(II级)">千级 (II级 · 普外/妇产/泌尿微创)</option>
                      <option value="万级(III级)">万级 (III级 · 眼科/五官/辅助洁净区)</option>
                      <option value="十万级(辅助区)">十万级 (洁净走廊/辅助用房)</option>
                    </select>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  {(['coarse', 'medium', 'hepa'] as LaminarFilterStageKey[]).map(stKey => {
                    const stCfg = (formData.laminarFilterConfig || createDefaultLaminarConfig('千级(II级)', '手术间'))[stKey];
                    return (
                      <div key={stKey} className="p-2.5 bg-white border border-slate-200 rounded-lg space-y-2">
                        <div className="flex items-center justify-between">
                          <span className="font-bold text-slate-800">{stCfg.stageLabel} ({stCfg.gradeCode})</span>
                          <span className="text-[10px] font-mono text-cyan-700">到期 {stCfg.nextDueDate}</span>
                        </div>
                        <div className="grid grid-cols-2 gap-1.5">
                          <div>
                            <label className="block text-[10px] text-slate-500 mb-0.5">周期(月)</label>
                            <input
                              type="number"
                              min={1}
                              value={stCfg.cycleMonths}
                              onChange={(e) => updateLaminarStageField(stKey, { cycleMonths: Math.max(1, Number(e.target.value) || 1) })}
                              className="w-full px-2 py-1 border border-slate-300 rounded font-mono text-xs"
                            />
                          </div>
                          <div>
                            <label className="block text-[10px] text-slate-500 mb-0.5">上次更换日</label>
                            <input
                              type="date"
                              value={stCfg.lastReplacedDate}
                              onChange={(e) => updateLaminarStageField(stKey, { lastReplacedDate: e.target.value })}
                              className="w-full px-1.5 py-1 border border-slate-300 rounded font-mono text-[11px]"
                            />
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            ) : (
              <>
                {/* NMPA 22大类国家医疗器械分类目录主数据 (级联/智能推荐) */}
                <div className="p-3 bg-slate-50 border border-slate-200 rounded-xl space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2 pb-1 border-b border-slate-200/60">
                    <div className="flex items-center gap-1.5">
                      <Tag className="w-3.5 h-3.5 text-indigo-600" />
                      <span className="font-bold text-slate-800 text-[11px]">
                        医疗器械分类目录主数据 (大类 / 一级分类 / 二级分类)
                      </span>
                      {smartInference.category && !manualOverrides.category && (
                        <span
                          className="text-[10px] font-semibold text-indigo-700 bg-indigo-100 px-1.5 py-0.5 rounded"
                          title={smartInference.category.reason}
                        >
                          已智能识别 · {smartInference.category.source}
                        </span>
                      )}
                    </div>
                    <span className="text-[10px] text-slate-500">
                      {smartInference.category && !manualOverrides.category
                        ? smartInference.category.reason
                        : 'NMPA 2017版 22大类标准编码体系'}
                    </span>
                  </div>

                  <CascadingCategoryPicker
                    categoryMaster={activeCategoryMaster}
                    selectedCategoryNo={formData.categoryNo || ''}
                    selectedCategory={formData.category || ''}
                    selectedLevel1={formData.level1Category || ''}
                    selectedLevel2={formData.level2Category || ''}
                    quickMatchedItem={liveCategoryMatch}
                    onSelect={(res) => {
                      markManual('category');
                      setFormData(prev => ({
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
                </div>

                {/* 动态强检目录政策合规实时判定卡片 */}
                {formData.name && (
                  <div className={`p-2.5 rounded-lg border flex items-center justify-between gap-2 text-xs transition-all ${
                    livePolicyMatch.matchType === 'mandatory'
                      ? 'bg-emerald-50/90 border-emerald-300 text-emerald-950'
                      : livePolicyMatch.matchType === 'periodic_calibration'
                      ? 'bg-sky-50/90 border-sky-300 text-sky-950'
                      : 'bg-slate-50 border-slate-200 text-slate-700'
                  }`}>
                    <div className="flex items-center gap-2">
                      {livePolicyMatch.matchType === 'mandatory' ? (
                        <ShieldCheck className="w-4 h-4 text-emerald-600 shrink-0" />
                      ) : livePolicyMatch.matchType === 'periodic_calibration' ? (
                        <Scale className="w-4 h-4 text-sky-600 shrink-0" />
                      ) : (
                        <Info className="w-4 h-4 text-slate-400 shrink-0" />
                      )}
                      <div>
                        <div className="flex items-center gap-1.5">
                          <span className="font-bold">
                            {livePolicyMatch.matchType === 'mandatory' ? '⚖️ 动态匹配国家法定强检目录' : livePolicyMatch.matchType === 'periodic_calibration' ? '📐 动态匹配医院定期校准目录' : '⚪ 常规免计量设备'}
                          </span>
                          {livePolicyMatch.matchedItem && (
                            <span className="font-mono font-bold px-1.5 py-0.2 rounded bg-white border text-[11px]">
                              {livePolicyMatch.matchedItem.catalogueCode} {livePolicyMatch.matchedItem.name}
                            </span>
                          )}
                        </div>
                        <p className="text-[11px] opacity-85 mt-0.5">
                          {livePolicyMatch.matchReason}（保存时将自动对齐政策与申报平台）
                        </p>
                      </div>
                    </div>
                    <div className="text-right shrink-0">
                      <span className={`px-2 py-0.5 rounded font-bold text-[10px] border ${
                        livePolicyMatch.matchType === 'mandatory'
                          ? 'bg-emerald-200/60 text-emerald-900 border-emerald-400'
                          : livePolicyMatch.matchType === 'periodic_calibration'
                          ? 'bg-sky-200/60 text-sky-900 border-sky-400'
                          : 'bg-slate-200 text-slate-700 border-slate-300'
                      }`}>
                        {livePolicyMatch.matchType === 'mandatory' ? '国家财政免费检定' : livePolicyMatch.matchType === 'periodic_calibration' ? '医院自费定期校准' : '免检'}
                      </span>
                    </div>
                  </div>
                )}
              </>
            )}

            <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
              <div>
                <label className="block font-medium text-slate-700 mb-1">生产制造厂商</label>
                <input
                  type="text"
                  value={formData.manufacturer || ''}
                  onChange={(e) => setFormData({ ...formData, manufacturer: e.target.value })}
                  placeholder="例：深圳迈瑞 / GE医疗"
                  className="w-full px-3 py-1.5 border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>

              <div>
                <label className="block font-medium text-slate-700 mb-1">
                  医疗器械注册证编号 <span className="text-slate-400 font-normal">(标牌印制)</span>
                </label>
                <input
                  type="text"
                  value={formData.registrationNo || ''}
                  onChange={(e) => setFormData({ ...formData, registrationNo: e.target.value })}
                  placeholder="例：国械注准20223070123"
                  className="w-full px-3 py-1.5 border border-slate-300 rounded-md font-mono focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>

              <div>
                <label className="block font-medium text-slate-700 mb-1">采购金额 (元)</label>
                <input
                  type="number"
                  value={formData.purchasePrice || 0}
                  onChange={(e) => setFormData({ ...formData, purchasePrice: Number(e.target.value) })}
                  className="w-full px-3 py-1.5 border border-slate-300 rounded-md font-mono focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>

              <div>
                <label className="block font-medium text-slate-700 mb-1">运行状态</label>
                <select
                  value={formData.status || '正常运行'}
                  onChange={(e) => setFormData({ ...formData, status: e.target.value as EquipmentStatus })}
                  className="w-full px-3 py-1.5 border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-indigo-500 font-semibold"
                >
                  <option value="正常运行">正常运行</option>
                  <option value="维护保养中">维护保养中</option>
                  <option value="故障待修">故障待修</option>
                  <option value="停用/报废">停用/报废</option>
                </select>
              </div>
            </div>
          </div>

          {/* Section 2: 组织与空间归属 (级联/检索式标准化选择) */}
          <div className="p-4 bg-indigo-50/40 border border-indigo-200 rounded-xl space-y-4 shadow-2xs">
            <div className="flex items-center justify-between pb-2 border-b border-indigo-100">
              <div className="flex items-center gap-2">
                <div className="p-1.5 bg-indigo-600 text-white rounded-md shadow-2xs">
                  <Sparkles className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="font-bold text-indigo-950 text-xs flex items-center gap-1.5">
                    <span>2. 组织架构与空间主数据级联/检索配置</span>
                  </h3>
                  <p className="text-[11px] text-indigo-700">
                    支持按科室名称/拼音即时检索，自动级联带出空间、电话与管理专管员
                  </p>
                </div>
              </div>
              <span className="px-2 py-0.5 text-[10px] font-bold rounded-full bg-indigo-100 text-indigo-800 border border-indigo-200">
                主数据标准化校验
              </span>
            </div>

            {/* 科室检索 + 责任人检索 */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <DepartmentSearchSelect
                  departments={departments}
                  selectedDepartmentName={formData.department || ''}
                  onSelectDepartment={(dept) => {
                    markManual('department');
                    setFormData(prev => ({
                      ...prev,
                      department: dept.name,
                      building: dept.buildingName || prev.building,
                      floor: dept.defaultFloor || prev.floor,
                      nursePhone: dept.nursePhone || prev.nursePhone,
                      manager: manualOverrides.manager ? prev.manager : dept.defaultManager || prev.manager
                    }));
                  }}
                />
                {!editingEquipment && smartInference.department && (
                  <div className="text-[11px] text-indigo-800/90 flex flex-wrap items-center gap-1.5">
                    <span className="px-1.5 py-0.5 rounded bg-indigo-100/80 font-semibold text-[10px]">
                      {manualOverrides.department ? '已手动选定' : `智能识别 · ${smartInference.department.source}`}
                    </span>
                    <span className="text-slate-600">{smartInference.department.reason}</span>
                  </div>
                )}
                {!editingEquipment && smartInference.alternativeDepartments.length > 0 && (
                  <div className="flex flex-wrap items-center gap-1">
                    <span className="text-[10px] text-slate-500">备选科室：</span>
                    {smartInference.alternativeDepartments.map(alt => (
                      <button
                        key={alt.id || alt.name}
                        type="button"
                        onClick={() => {
                          markManual('department');
                          setFormData(prev => ({
                            ...prev,
                            department: alt.name,
                            building: alt.buildingName || prev.building,
                            floor: alt.defaultFloor || prev.floor,
                            nursePhone: alt.nursePhone || prev.nursePhone,
                            manager: manualOverrides.manager ? prev.manager : alt.defaultManager || prev.manager
                          }));
                        }}
                        className="px-1.5 py-0.5 rounded border border-indigo-200 bg-white hover:bg-indigo-100 text-[10px] text-indigo-800 font-medium cursor-pointer transition"
                      >
                        {alt.name}
                      </button>
                    ))}
                  </div>
                )}
              </div>

              <div className="space-y-1.5">
                <StaffSearchSelect
                  staff={staff}
                  currentDepartmentName={formData.department}
                  selectedStaffName={formData.manager || ''}
                  onSelectStaff={(person) => {
                    markManual('manager');
                    setFormData(prev => ({
                      ...prev,
                      manager: person.name
                    }));
                  }}
                />
                {!editingEquipment && smartInference.manager && (
                  <div className="text-[11px] text-emerald-800/90 flex flex-wrap items-center gap-1.5">
                    <span className="px-1.5 py-0.5 rounded bg-emerald-100/80 font-semibold text-[10px] flex items-center gap-0.5">
                      <UserCheck className="w-3 h-3" />
                      <span>{manualOverrides.manager ? '已手动指定' : `智能分配 · ${smartInference.manager.source}`}</span>
                    </span>
                    <span className="text-slate-600">{smartInference.manager.reason}</span>
                  </div>
                )}
              </div>
            </div>

            {/* 电话与楼层微调 & 具体使用场所 */}
            <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
              <div>
                <label className="block font-bold text-slate-800 text-xs mb-1 flex items-center gap-1">
                  <Building2 className="w-3.5 h-3.5 text-slate-500" />
                  <span>归属楼宇 (Building)</span>
                </label>
                <input
                  type="text"
                  value={formData.building || ''}
                  onChange={(e) => setFormData({ ...formData, building: e.target.value })}
                  placeholder="例：1号楼 综合楼"
                  className="w-full px-3 py-1.5 bg-white border border-slate-300 rounded-md text-xs font-medium focus:ring-2 focus:ring-indigo-500"
                />
              </div>

              <div>
                <label className="block font-bold text-slate-800 text-xs mb-1 flex items-center gap-1">
                  <span className="font-mono">#</span>
                  <span>所在楼层 (Floor)</span>
                </label>
                <input
                  type="text"
                  value={formData.floor || ''}
                  onChange={(e) => setFormData({ ...formData, floor: e.target.value })}
                  placeholder="例：1F / 3F"
                  className="w-full px-3 py-1.5 bg-white border border-slate-300 rounded-md text-xs font-mono font-bold text-indigo-900 focus:ring-2 focus:ring-indigo-500"
                />
              </div>

              <div>
                <label className="block font-bold text-slate-800 text-xs mb-1 flex items-center gap-1">
                  <Phone className="w-3.5 h-3.5 text-blue-600" />
                  <span>护士站 / 抢救台分机</span>
                </label>
                <input
                  type="text"
                  value={formData.nursePhone || ''}
                  onChange={(e) => setFormData({ ...formData, nursePhone: e.target.value })}
                  placeholder="例：7991000"
                  className="w-full px-3 py-1.5 bg-white border border-slate-300 rounded-md text-xs font-mono font-medium focus:ring-2 focus:ring-indigo-500"
                />
              </div>

              <div>
                <label className="block font-bold text-slate-800 text-xs mb-1 flex items-center gap-1">
                  <MapPin className="w-3.5 h-3.5 text-emerald-600" />
                  <span>具体使用场所 / 房间</span>
                </label>
                <input
                  type="text"
                  value={formData.usageLocation || formData.location || ''}
                  onChange={(e) => setFormData({ ...formData, usageLocation: e.target.value, location: e.target.value })}
                  placeholder="例：1号楼 3F 超声科1室"
                  className="w-full px-3 py-1.5 bg-white border border-slate-300 rounded-md text-xs font-medium focus:ring-2 focus:ring-indigo-500"
                />
              </div>
            </div>

            {/* 4级级联空间选择器 (院区 -> 楼宇 -> 楼层 -> 房间) */}
            <div className="pt-2 border-t border-indigo-100/80">
              <CascadingSpacePicker
                campuses={campuses}
                buildings={buildings}
                rooms={rooms}
                currentBuilding={formData.building || ''}
                currentFloor={formData.floor || ''}
                currentLocationPath={formData.location || ''}
                onSelectSpace={(spaceData) => {
                  setFormData(prev => ({
                    ...prev,
                    building: spaceData.buildingName,
                    floor: spaceData.floor,
                    location: spaceData.fullLocationPath,
                    department: spaceData.departmentName || prev.department
                  }));
                }}
              />

              {/* 空间房间推荐快捷 Chips */}
              {filteredRoomsForDept.length > 0 && (
                <div className="mt-2.5 flex flex-wrap gap-1.5 items-center">
                  <span className="text-[10px] font-bold text-indigo-700">本科室/当前楼宇标准空间:</span>
                  {filteredRoomsForDept.slice(0, 5).map(rm => (
                    <button
                      type="button"
                      key={rm.id}
                      onClick={() => handleSelectRoom(rm)}
                      className="px-2 py-0.5 rounded bg-white hover:bg-indigo-100 border border-indigo-200 text-slate-700 text-[11px] font-mono transition cursor-pointer flex items-center gap-1 shadow-2xs hover:text-indigo-900"
                    >
                      <MapPin className="w-3 h-3 text-indigo-500" />
                      <span>{rm.roomName}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* Section 3: 入库、合同采购、出厂与临床启用节点 */}
          <div className="space-y-3 p-3.5 rounded-xl border border-slate-200 bg-slate-50/60">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="font-bold text-xs uppercase tracking-wider text-indigo-700 flex items-center gap-1.5">
                <Calendar className="w-3.5 h-3.5" />
                <span>3. 入库、采购合同与寿命时间节点</span>
              </h3>
              <span className="text-[10px] text-slate-500">
                临床启用日默认同入库日 · 无采购合同时购入日默认同入库日
              </span>
            </div>

            {/* 第一行：入库日期 + 关联采购合同 */}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              <div>
                <label className="block font-semibold text-slate-800 mb-1 flex items-center justify-between">
                  <span>入库日期</span>
                  <span className="text-[10px] font-normal text-indigo-600">基准日期（自动联动）</span>
                </label>
                <input
                  type="date"
                  value={inboundDate}
                  onChange={(e) => {
                    const nextInbound = normalizeToIsoDate(e.target.value, getTodayIsoDate());
                    setInboundDate(nextInbound);
                  }}
                  className="w-full px-2.5 py-1.5 bg-white border border-indigo-300 rounded-md font-mono font-semibold text-indigo-950 focus:ring-2 focus:ring-indigo-500"
                />
              </div>

              <div className="md:col-span-2">
                <label className="block font-semibold text-slate-800 mb-1 flex items-center justify-between gap-2">
                  <span className="flex items-center gap-1">
                    <FileText className="w-3.5 h-3.5 text-slate-500" />
                    <span>关联采购合同</span>
                  </span>
                  <span className="text-[10px] font-normal text-slate-500 truncate">
                    {smartInference.matchedContract
                      ? `已匹配：${smartInference.matchedContract.reason}`
                      : '未命中采购合同，购入日期默认同入库日期'}
                  </span>
                </label>
                <select
                  value={formData.contractNo || ''}
                  onChange={(e) => {
                    const nextContractNo = e.target.value;
                    markManual('contractNo');
                    const picked = procurementContracts.find(c => c.contractNo === nextContractNo);
                    setManualOverrides(prev => ({ ...prev, contractNo: true, purchaseDate: false }));
                    setFormData(prev => ({
                      ...prev,
                      contractNo: nextContractNo,
                      purchaseDate: picked
                        ? normalizeToIsoDate(picked.signedDate, inboundDate)
                        : inboundDate
                    }));
                  }}
                  className="w-full px-2.5 py-1.5 bg-white border border-slate-300 rounded-md text-xs focus:ring-2 focus:ring-indigo-500"
                >
                  <option value="">无关联采购合同（购入日期默认同入库日期）</option>
                  {procurementContracts.map(c => (
                    <option key={c.id} value={c.contractNo}>
                      {c.contractNo} · {c.contractName}（签约 {c.signedDate}）
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {/* 第二行：购入日期、出厂日期、临床启用日期、设计机械寿命 */}
            <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
              <div>
                <label className="block font-medium text-slate-700 mb-1 flex items-center justify-between gap-1">
                  <span>购入日期</span>
                  <span className="text-[10px] px-1 py-0.2 rounded bg-white border border-slate-200 text-slate-600">
                    {manualOverrides.purchaseDate
                      ? '手工修改'
                      : smartInference.matchedContract
                      ? '合同签约日'
                      : '无合同·同入库日'}
                  </span>
                </label>
                <input
                  type="date"
                  value={formData.purchaseDate || ''}
                  onChange={(e) => {
                    markManual('purchaseDate');
                    setFormData({ ...formData, purchaseDate: e.target.value });
                  }}
                  className="w-full px-2.5 py-1.5 bg-white border border-slate-300 rounded-md font-mono focus:ring-2 focus:ring-indigo-500"
                />
              </div>

              <div>
                <label className="block font-medium text-slate-700 mb-1 flex items-center justify-between gap-1">
                  <span>出厂日期</span>
                  <span
                    className="text-[10px] px-1 py-0.2 rounded bg-white border border-slate-200 text-indigo-700"
                    title={smartInference.manufactureDate.reason}
                  >
                    {manufactureSourceTag}
                  </span>
                </label>
                <input
                  type="date"
                  value={formData.manufactureDate || ''}
                  onChange={(e) => {
                    markManual('manufactureDate');
                    setManufactureSourceTag('手工修改');
                    setFormData({ ...formData, manufactureDate: e.target.value });
                  }}
                  className="w-full px-2.5 py-1.5 bg-white border border-slate-300 rounded-md font-mono focus:ring-2 focus:ring-indigo-500"
                />
              </div>

              <div>
                <label className="block font-medium text-slate-700 mb-1 flex items-center justify-between gap-1">
                  <span>临床启用日期</span>
                  <span className="text-[10px] px-1 py-0.2 rounded bg-white border border-slate-200 text-emerald-700">
                    {manualOverrides.enableDate ? '手工修改' : '默认同入库日'}
                  </span>
                </label>
                <input
                  type="date"
                  value={formData.enableDate || ''}
                  onChange={(e) => {
                    markManual('enableDate');
                    setFormData({ ...formData, enableDate: e.target.value });
                  }}
                  className="w-full px-2.5 py-1.5 bg-white border border-slate-300 rounded-md font-mono focus:ring-2 focus:ring-indigo-500"
                />
              </div>

              <div>
                <label className="block font-medium text-slate-700 mb-1">设计机械寿命 (年)</label>
                <input
                  type="number"
                  placeholder="例：10"
                  value={formData.productValidity || ''}
                  onChange={(e) => setFormData({ ...formData, productValidity: e.target.value })}
                  className="w-full px-2.5 py-1.5 bg-white border border-slate-300 rounded-md font-mono focus:ring-2 focus:ring-indigo-500"
                />
              </div>
            </div>
          </div>

          {formError && (
            <div className="px-3.5 py-2.5 rounded-lg bg-rose-50 border border-rose-200 text-rose-800 text-xs font-semibold flex items-center gap-2">
              <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
              <span>{formError}</span>
            </div>
          )}

          {/* Footer actions */}
          <div className="pt-4 border-t border-slate-200 flex flex-wrap items-center justify-between gap-3">
            <div className="text-[11px] text-slate-500 flex items-center gap-1.5">
              <QrCode className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
              <span>
                {editingEquipment
                  ? '保存后如需补打标牌，可在台账列表点击「打印标签」'
                  : '点击「保存并生成草料码 · 打印贴码」可一步完成建档、云端生码与标牌打印'}
              </span>
            </div>
            <div className="flex items-center gap-2.5 flex-wrap">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 border border-slate-300 text-slate-700 rounded-md hover:bg-slate-50 font-medium transition cursor-pointer"
              >
                取消
              </button>
              <button
                type="submit"
                className="px-4 py-2 bg-slate-800 text-white rounded-md hover:bg-slate-900 font-bold shadow-xs transition flex items-center gap-1.5 cursor-pointer"
              >
                <Save className="w-4 h-4" />
                <span>{editingEquipment ? '保存设备档案' : '仅保存档案'}</span>
              </button>
              {!editingEquipment && (
                <button
                  type="button"
                  onClick={() => submitWithOptions(true)}
                  className="px-5 py-2 bg-emerald-600 text-white rounded-md hover:bg-emerald-700 font-bold shadow-sm transition flex items-center gap-1.5 cursor-pointer"
                >
                  <Printer className="w-4 h-4" />
                  <span>保存并生成草料码 · 打印贴码</span>
                </button>
              )}
            </div>
          </div>
        </form>
      </div>
    </div>
  );
};
