import {
  MedicalEquipment,
  LaminarFilterConfig,
  LaminarFilterStageConfig,
  LaminarFilterStageKey,
  LaminarFilterReplacementRecord,
  LaminarTopologyRoom,
  LaminarUnitRole,
  RepairRecord
} from '../types';

export function isNonMedicalSpecialEquipment(eq?: Partial<MedicalEquipment> | null): boolean {
  if (!eq) return false;
  if (eq.assetCategoryType === 'non_medical_special') return true;
  if (eq.nonMedicalSubCategory) return true;
  if (eq.categoryNo === '99') return true;
  if (eq.specialTag && eq.specialTag.includes('非医')) return true;
  if (eq.laminarFilterConfig) return true;
  const text = `${eq.category || ''} ${eq.level1Category || ''} ${eq.name || ''}`;
  return text.includes('非医') || text.includes('层流净化');
}

export function isLaminarPurificationEquipment(eq?: Partial<MedicalEquipment> | null): boolean {
  if (!eq) return false;
  if (eq.laminarFilterConfig) return true;
  const text = `${eq.name || ''} ${eq.level1Category || ''} ${eq.level2Category || ''} ${eq.specialTag || ''}`;
  return text.includes('层流') || text.includes('净化机组') || text.includes('新风机组') || text.includes('循环机组') || text.includes('过滤器');
}

export function isStageEnabled(stageCfg?: LaminarFilterStageConfig | null): boolean {
  if (!stageCfg) return false;
  return stageCfg.enabled !== false;
}

export function getLaminarUnitRole(eq?: Partial<MedicalEquipment> | null): LaminarUnitRole {
  if (!eq) return 'room_terminal';
  if (eq.laminarFilterConfig?.unitRole) return eq.laminarFilterConfig.unitRole;
  const idAndName = `${eq.id || ''} ${eq.name || ''}`;
  if (idAndName.includes('MAU') || idAndName.includes('新风机组')) return 'fresh_air';
  if (idAndName.includes('RCU') || idAndName.includes('循环机组')) return 'circulating';
  return 'room_terminal';
}

export function getLaminarUnitRoleLabel(role: LaminarUnitRole): string {
  if (role === 'fresh_air') return '新风机组 (MAU)';
  if (role === 'circulating') return '循环机组 (RCU)';
  return '手术室末端 (HEPA)';
}

export function getEnabledStagesForConfig(cfg?: LaminarFilterConfig | null): LaminarFilterStageConfig[] {
  if (!cfg) return [];
  const all = [cfg.coarse, cfg.medium, cfg.hepa];
  const enabled = all.filter(s => isStageEnabled(s));
  return enabled.length > 0 ? enabled : [cfg.hepa];
}

export function calculateNextFilterDueDate(lastDateStr: string, cycleMonths: number): string {
  const safeDate = lastDateStr && /^\d{4}-\d{2}-\d{2}$/.test(lastDateStr.trim())
    ? new Date(`${lastDateStr.trim()}T00:00:00`)
    : new Date();
  if (isNaN(safeDate.getTime())) {
    const fallback = new Date();
    fallback.setMonth(fallback.getMonth() + (cycleMonths || 1));
    return fallback.toISOString().split('T')[0];
  }
  const d = new Date(safeDate.getTime());
  d.setMonth(d.getMonth() + Math.max(1, cycleMonths || 1));
  return d.toISOString().split('T')[0];
}

export interface LaminarStageStatusInfo {
  stage: LaminarFilterStageKey;
  stageLabel: string;
  gradeCode: string;
  status: 'normal' | 'due_soon' | 'overdue';
  daysRemaining: number;
  statusText: string;
  badgeClass: string;
  textClass: string;
  nextDueDate: string;
  lastReplacedDate: string;
  cycleMonths: number;
  enabled: boolean;
}

export function getLaminarStageStatus(stageConfig: LaminarFilterStageConfig, refDate?: Date): LaminarStageStatusInfo {
  const now = refDate ? new Date(refDate) : new Date();
  const todayMidnight = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const nextDateStr = stageConfig.nextDueDate || calculateNextFilterDueDate(stageConfig.lastReplacedDate, stageConfig.cycleMonths);
  const dueDate = new Date(`${nextDateStr}T00:00:00`);
  const diffDays = isNaN(dueDate.getTime())
    ? 30
    : Math.round((dueDate.getTime() - todayMidnight) / (1000 * 60 * 60 * 24));

  let status: 'normal' | 'due_soon' | 'overdue' = 'normal';
  let statusText = `正常 · 剩${diffDays}天`;
  let badgeClass = 'bg-emerald-50 text-emerald-700 border-emerald-200';
  let textClass = 'text-emerald-700';

  if (diffDays < 0) {
    status = 'overdue';
    statusText = `已超期 ${Math.abs(diffDays)} 天`;
    badgeClass = 'bg-rose-50 text-rose-700 border-rose-300';
    textClass = 'text-rose-700';
  } else if (diffDays <= 30) {
    status = 'due_soon';
    statusText = diffDays === 0 ? '今日到期' : `临期 ${diffDays} 天`;
    badgeClass = 'bg-amber-50 text-amber-800 border-amber-300';
    textClass = 'text-amber-700';
  }

  return {
    stage: stageConfig.stage,
    stageLabel: stageConfig.stageLabel,
    gradeCode: stageConfig.gradeCode,
    status,
    daysRemaining: diffDays,
    statusText,
    badgeClass,
    textClass,
    nextDueDate: nextDateStr,
    lastReplacedDate: stageConfig.lastReplacedDate,
    cycleMonths: stageConfig.cycleMonths,
    enabled: isStageEnabled(stageConfig)
  };
}

export function getOverallLaminarFilterSummary(eq: Partial<MedicalEquipment>, refDate?: Date) {
  if (!eq.laminarFilterConfig) return null;
  const cfg = eq.laminarFilterConfig;
  const stages = [
    getLaminarStageStatus(cfg.coarse, refDate),
    getLaminarStageStatus(cfg.medium, refDate),
    getLaminarStageStatus(cfg.hepa, refDate)
  ].filter(s => s.enabled);

  const activeStages = stages.length > 0 ? stages : [getLaminarStageStatus(cfg.hepa, refDate)];
  const overdueCount = activeStages.filter(s => s.status === 'overdue').length;
  const dueSoonCount = activeStages.filter(s => s.status === 'due_soon').length;
  const earliest = [...activeStages].sort((a, b) => a.daysRemaining - b.daysRemaining)[0];

  const overallStatus: 'normal' | 'due_soon' | 'overdue' =
    overdueCount > 0 ? 'overdue' : dueSoonCount > 0 ? 'due_soon' : 'normal';

  return {
    stages: activeStages,
    earliest,
    overdueCount,
    dueSoonCount,
    overallStatus,
    roomName: cfg.roomName,
    cleanlinessGrade: cfg.cleanlinessGrade,
    unitRole: getLaminarUnitRole(eq)
  };
}

function addMonthsFromDate(base: Date, monthsOffset: number): string {
  const d = new Date(base.getTime());
  d.setMonth(d.getMonth() + monthsOffset);
  return d.toISOString().split('T')[0];
}

function addDaysFromDate(base: Date, daysOffset: number): string {
  const d = new Date(base.getTime());
  d.setDate(d.getDate() + daysOffset);
  return d.toISOString().split('T')[0];
}

export function createDefaultLaminarConfig(
  cleanlinessGrade: LaminarFilterConfig['cleanlinessGrade'],
  roomName: string,
  baseDateStr?: string,
  options?: {
    unitRole?: LaminarUnitRole;
    upstreamUnitId?: string;
    servedRoomIds?: string[];
    servedRoomNames?: string[];
    enabledStages?: Partial<Record<LaminarFilterStageKey, boolean>>;
  }
): LaminarFilterConfig {
  const base = baseDateStr ? new Date(`${baseDateStr}T00:00:00`) : new Date();
  const safeBase = isNaN(base.getTime()) ? new Date() : base;
  const baseIso = safeBase.toISOString().split('T')[0];

  const role = options?.unitRole || 'circulating';
  const coarseCycle = cleanlinessGrade === '百级(I级)' ? 1 : 2;
  const mediumCycle = cleanlinessGrade === '百级(I级)' ? 3 : 4;
  const hepaCycle = cleanlinessGrade === '百级(I级)' ? 12 : cleanlinessGrade === '千级(II级)' ? 18 : 24;

  const defaultEnabled = {
    coarse: options?.enabledStages?.coarse ?? (role !== 'room_terminal'),
    medium: options?.enabledStages?.medium ?? (role !== 'room_terminal'),
    hepa: options?.enabledStages?.hepa ?? (role === 'room_terminal')
  };

  return {
    roomName,
    cleanlinessGrade,
    unitRole: role,
    upstreamUnitId: options?.upstreamUnitId,
    servedRoomIds: options?.servedRoomIds,
    servedRoomNames: options?.servedRoomNames,
    unitModel:
      role === 'fresh_air'
        ? 'YORK-FAU-24000 医用洁净集中新风机组'
        : role === 'circulating'
          ? (cleanlinessGrade === '百级(I级)' ? 'ZKW-18000-I 医用循环净化机组' : 'ZKW-12000-II 恒温恒湿循环机组')
          : 'OP-HEPA-T 手术室末端高效静压箱',
    airVolumeM3h: role === 'fresh_air' ? 24000 : cleanlinessGrade === '百级(I级)' ? 18000 : cleanlinessGrade === '千级(II级)' ? 12000 : 8500,
    coarse: {
      stage: 'coarse',
      stageLabel: '初效过滤器',
      gradeCode: 'G4',
      specModel: '595×595×46mm 镀锌框板式无纺布滤网',
      quantity: role === 'fresh_air' ? 8 : cleanlinessGrade === '百级(I级)' ? 4 : 2,
      cycleMonths: coarseCycle,
      lastReplacedDate: baseIso,
      nextDueDate: calculateNextFilterDueDate(baseIso, coarseCycle),
      initialPressurePa: 45,
      finalPressureAlarmPa: 120,
      enabled: defaultEnabled.coarse
    },
    medium: {
      stage: 'medium',
      stageLabel: '中效过滤器',
      gradeCode: 'F8',
      specModel: '592×592×500mm 6袋式玻纤中效过滤袋',
      quantity: role === 'fresh_air' ? 8 : cleanlinessGrade === '百级(I级)' ? 4 : 2,
      cycleMonths: mediumCycle,
      lastReplacedDate: baseIso,
      nextDueDate: calculateNextFilterDueDate(baseIso, mediumCycle),
      initialPressurePa: 95,
      finalPressureAlarmPa: 250,
      enabled: defaultEnabled.medium
    },
    hepa: {
      stage: 'hepa',
      stageLabel: '高效过滤器',
      gradeCode: cleanlinessGrade === '百级(I级)' ? 'H14' : 'H13',
      specModel: '610×610×150mm 液槽无隔板超细玻璃纤维 HEPA',
      quantity: cleanlinessGrade === '百级(I级)' ? 12 : cleanlinessGrade === '千级(II级)' ? 6 : 4,
      cycleMonths: hepaCycle,
      lastReplacedDate: baseIso,
      nextDueDate: calculateNextFilterDueDate(baseIso, hepaCycle),
      initialPressurePa: 140,
      finalPressureAlarmPa: 380,
      enabled: defaultEnabled.hepa
    }
  };
}

/**
 * 生成安全的本地 SVG 滤网现场更换存证照片（离线零依赖）
 */
export function createLaminarFilterSampleSvgPhoto(title: string, subtitle: string, accent: string = '#0f766e'): string {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="640" height="400" viewBox="0 0 640 400">
    <defs>
      <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stop-color="#f8fafc"/>
        <stop offset="100%" stop-color="#e2e8f0"/>
      </linearGradient>
    </defs>
    <rect width="640" height="400" fill="url(#bg)"/>
    <rect x="28" y="28" width="584" height="344" rx="14" fill="#ffffff" stroke="#cbd5e1" stroke-width="2"/>
    <rect x="52" y="56" width="240" height="240" rx="8" fill="#f1f5f9" stroke="${accent}" stroke-width="3"/>
    <g stroke="#94a3b8" stroke-width="1.5">
      <line x1="72" y1="76" x2="272" y2="76"/><line x1="72" y1="106" x2="272" y2="106"/>
      <line x1="72" y1="136" x2="272" y2="136"/><line x1="72" y1="166" x2="272" y2="166"/>
      <line x1="72" y1="196" x2="272" y2="196"/><line x1="72" y1="226" x2="272" y2="226"/>
      <line x1="72" y1="256" x2="272" y2="256"/>
      <line x1="102" y1="68" x2="102" y2="284"/><line x1="142" y1="68" x2="142" y2="284"/>
      <line x1="182" y1="68" x2="182" y2="284"/><line x1="222" y1="68" x2="222" y2="284"/>
      <line x1="258" y1="68" x2="258" y2="284"/>
    </g>
    <rect x="320" y="64" width="260" height="38" rx="6" fill="${accent}"/>
    <text x="336" y="88" font-family="sans-serif" font-size="16" font-weight="bold" fill="#ffffff">层流滤网现场更换存证</text>
    <text x="320" y="138" font-family="sans-serif" font-size="18" font-weight="bold" fill="#0f172a">${title}</text>
    <text x="320" y="172" font-family="monospace" font-size="13" fill="#475569">${subtitle}</text>
    <rect x="320" y="205" width="250" height="90" rx="8" fill="#f8fafc" stroke="#cbd5e1"/>
    <text x="336" y="232" font-family="sans-serif" font-size="13" fill="#334155">滤框密封条密闭完好 · 无漏风</text>
    <text x="336" y="256" font-family="monospace" font-size="13" fill="#0f766e">初始压差回落至安全基线范围内</text>
    <text x="336" y="280" font-family="monospace" font-size="12" fill="#64748b">洁净手术部设备维护水印存证</text>
  </svg>`;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

/**
 * 预设手术室及洁净辅助区拓扑主数据（示范：1对多新风、1对多循环，其中7间与8间共用1台循环机组 RCU-0708）
 */
export function buildPresetLaminarTopologyRooms(): LaminarTopologyRoom[] {
  return [
    {
      id: 'OR-01',
      roomName: '洁净手术1间（百级心脏/骨科）',
      shortLabel: '1间',
      floor: '4F',
      cleanlinessGrade: '百级(I级)',
      circulatingUnitId: 'NMS-RCU-01',
      terminalEquipmentId: 'NMS-LAM-01',
      notes: '东区百级核心间，由 MAU-01 供新风 + RCU-01 独立循环'
    },
    {
      id: 'OR-02',
      roomName: '洁净手术2间（百级神经外科）',
      shortLabel: '2间',
      floor: '4F',
      cleanlinessGrade: '百级(I级)',
      circulatingUnitId: 'NMS-RCU-02',
      terminalEquipmentId: 'NMS-LAM-02',
      notes: '东区百级核心间，由 MAU-01 供新风 + RCU-02 独立循环'
    },
    {
      id: 'OR-03',
      roomName: '洁净手术3间（千级普外腔镜）',
      shortLabel: '3间',
      floor: '4F',
      cleanlinessGrade: '千级(II级)',
      circulatingUnitId: 'NMS-RCU-03',
      terminalEquipmentId: 'NMS-LAM-03',
      notes: '东区千级专科间，由 MAU-01 供新风 + RCU-03 独立循环'
    },
    {
      id: 'OR-04',
      roomName: '洁净手术4间（千级妇产/泌尿）',
      shortLabel: '4间',
      floor: '4F',
      cleanlinessGrade: '千级(II级)',
      circulatingUnitId: 'NMS-RCU-04',
      terminalEquipmentId: 'NMS-LAM-04',
      notes: '东区千级专科间，由 MAU-01 供新风 + RCU-04 独立循环'
    },
    {
      id: 'OR-05',
      roomName: '洁净手术5间（千级综合急诊）',
      shortLabel: '5间',
      floor: '4F',
      cleanlinessGrade: '千级(II级)',
      circulatingUnitId: 'NMS-RCU-05',
      terminalEquipmentId: 'NMS-LAM-05',
      notes: '西区千级急诊间，由 MAU-02 供新风 + RCU-05 独立循环'
    },
    {
      id: 'OR-06',
      roomName: '洁净手术6间（万级眼科/耳鼻喉）',
      shortLabel: '6间',
      floor: '4F',
      cleanlinessGrade: '万级(III级)',
      circulatingUnitId: 'NMS-RCU-06',
      terminalEquipmentId: 'NMS-LAM-06',
      notes: '西区万级专科间，由 MAU-02 供新风 + RCU-06 独立循环'
    },
    {
      id: 'OR-07',
      roomName: '洁净手术7间（千级洁净骨科）',
      shortLabel: '7间',
      floor: '4F',
      cleanlinessGrade: '千级(II级)',
      circulatingUnitId: 'NMS-RCU-0708',
      terminalEquipmentId: 'NMS-LAM-07',
      notes: '与洁净手术8间共用循环机组 RCU-0708，扫码或故障将同步联动两间'
    },
    {
      id: 'OR-08',
      roomName: '洁净手术8间（万级复苏/急诊）',
      shortLabel: '8间',
      floor: '4F',
      cleanlinessGrade: '万级(III级)',
      circulatingUnitId: 'NMS-RCU-0708',
      terminalEquipmentId: 'NMS-LAM-08',
      notes: '与洁净手术7间共用循环机组 RCU-0708，扫码或故障将同步联动两间'
    }
  ];
}

interface PresetUnitSeed {
  id: string;
  internalNo: string;
  name: string;
  role: LaminarUnitRole;
  roomLabel: string;
  grade: LaminarFilterConfig['cleanlinessGrade'];
  manufacturer: string;
  model: string;
  sn: string;
  codeId: string;
  upstreamUnitId?: string;
  servedRoomIds: string[];
  servedRoomNames: string[];
  enabledStages: Record<LaminarFilterStageKey, boolean>;
  coarseDueOffsetDays: number;
  mediumDueOffsetDays: number;
  hepaDueOffsetDays: number;
  price: number;
  airVolumeM3h: number;
  location: string;
}

function buildEquipmentFromSeed(seed: PresetUnitSeed, idx: number, today: Date): MedicalEquipment {
  const baseCfg = createDefaultLaminarConfig(seed.grade, seed.roomLabel, undefined, {
    unitRole: seed.role,
    upstreamUnitId: seed.upstreamUnitId,
    servedRoomIds: seed.servedRoomIds,
    servedRoomNames: seed.servedRoomNames,
    enabledStages: seed.enabledStages
  });

  const coarseNext = addDaysFromDate(today, seed.coarseDueOffsetDays);
  const mediumNext = addDaysFromDate(today, seed.mediumDueOffsetDays);
  const hepaNext = addDaysFromDate(today, seed.hepaDueOffsetDays);

  const coarseLast = addMonthsFromDate(new Date(`${coarseNext}T00:00:00`), -baseCfg.coarse.cycleMonths);
  const mediumLast = addMonthsFromDate(new Date(`${mediumNext}T00:00:00`), -baseCfg.medium.cycleMonths);
  const hepaLast = addMonthsFromDate(new Date(`${hepaNext}T00:00:00`), -baseCfg.hepa.cycleMonths);

  baseCfg.unitModel = seed.model;
  baseCfg.airVolumeM3h = seed.airVolumeM3h;
  baseCfg.coarse.lastReplacedDate = coarseLast;
  baseCfg.coarse.nextDueDate = coarseNext;
  baseCfg.medium.lastReplacedDate = mediumLast;
  baseCfg.medium.nextDueDate = mediumNext;
  baseCfg.hepa.lastReplacedDate = hepaLast;
  baseCfg.hepa.nextDueDate = hepaNext;

  const activeStageKey: LaminarFilterStageKey = seed.enabledStages.coarse
    ? 'coarse'
    : seed.enabledStages.medium
      ? 'medium'
      : 'hepa';
  const activeStageCfg = baseCfg[activeStageKey];
  const lastActiveDate = activeStageCfg.lastReplacedDate;

  const samplePhoto = createLaminarFilterSampleSvgPhoto(
    `${seed.name} · ${activeStageCfg.stageLabel}(${activeStageCfg.gradeCode})`,
    `SN: ${seed.sn} | 压差: 52 Pa | 日期: ${lastActiveDate}`,
    seed.role === 'fresh_air' ? '#0f766e' : seed.role === 'circulating' ? '#0369a1' : '#334155'
  );

  const sampleRecord: LaminarFilterReplacementRecord = {
    id: `LFR-INIT-${seed.id}`,
    equipmentId: seed.id,
    equipmentName: seed.name,
    roomName: seed.servedRoomNames.length > 0 ? seed.servedRoomNames.join('、') : seed.roomLabel,
    replacedStages: [activeStageKey],
    replacedDate: lastActiveDate,
    submittedAt: `${lastActiveDate} 18:20:00`,
    operatorName: '王明辉 (手术室净化运维组)',
    operatorPhone: '13863372208',
    filterBatchModel: `${activeStageCfg.gradeCode}-批次#2026A`,
    differentialPressurePa: 52,
    photoUrl: samplePhoto,
    source: 'caoliao_qr',
    caoliaoRecordNo: `CL-LF-${1101 + idx}`,
    notes: `例行更换${activeStageCfg.stageLabel}，清洁风柜并确认压差回落正常。`,
    nextDueSummary: `${activeStageCfg.stageLabel.replace('过滤器', '')}下次到期 ${activeStageCfg.nextDueDate}`
  };

  const enabledDueDates = [baseCfg.coarse, baseCfg.medium, baseCfg.hepa]
    .filter(s => isStageEnabled(s))
    .map(s => s.nextDueDate)
    .sort();
  const earliestNext = enabledDueDates[0] || activeStageCfg.nextDueDate;

  const roleTagText =
    seed.role === 'fresh_air'
      ? '非医特殊设备 · 层流新风机组(MAU)'
      : seed.role === 'circulating'
        ? '非医特殊设备 · 层流循环机组(RCU)'
        : '非医特殊设备 · 手术室末端高效(HEPA)';

  return {
    id: seed.id,
    assetCategoryType: 'non_medical_special',
    specialTag: roleTagText,
    assetNo: `FM-LAM-2024-${String(idx + 1).padStart(3, '0')}`,
    assetOwnership: '医院自有',
    codeId: seed.codeId,
    caoliaoCodeName: `麻醉手术科-${seed.name}`,
    internalNo: seed.internalNo,
    usageLocation: seed.location,
    categoryNo: '99',
    category: '99 非医特殊设备',
    level1No: '99-01',
    level1Category: '99-01 洁净与净化保障设备',
    level2No: seed.role === 'fresh_air' ? '99-01-01' : seed.role === 'circulating' ? '99-01-02' : '99-01-03',
    level2Category:
      seed.role === 'fresh_air'
        ? '99-01-01 洁净新风机组 (MAU)'
        : seed.role === 'circulating'
          ? '99-01-02 洁净循环机组 (RCU)'
          : '99-01-03 手术室末端高效静压箱',
    name: seed.name,
    model: seed.model,
    enableDate: '2024/03/15',
    manufactureDate: '2023/12/01',
    productValidity: '15',
    sn: seed.sn,
    manufacturer: seed.manufacturer,
    calibration: 'No',
    calibrationType: '免计量',
    feePolicy: 'none',
    calibrationUnit: '免检',
    department: '麻醉手术科',
    ownerDepartment: '麻醉手术科',
    building: '1号楼 综合楼',
    floor: '4F',
    nursePhone: '7994100',
    manager: '张工 (后勤基建与净化专管)',
    status: '正常运行',
    purchaseDate: '2024-02-20',
    purchasePrice: seed.price,
    supplier: '山东医用洁净工程有限公司',
    warrantyUntil: '2029-03-14',
    lastMaintenanceDate: lastActiveDate,
    nextMaintenanceDate: earliestNext,
    location: seed.location,
    laminarFilterConfig: baseCfg,
    laminarFilterRecords: [sampleRecord],
    repairCount: 1,
    repairRecords: [
      {
        id: `PM-LAM-${seed.id}`,
        equipmentId: seed.id,
        equipmentName: seed.name,
        equipmentSn: seed.sn,
        faultDate: lastActiveDate,
        repairType: '定期预防性保养',
        faultDescription: `【层流滤网更换】${activeStageCfg.stageLabel}(${activeStageCfg.gradeCode})周期更换完成，实时压差 52Pa`,
        technician: '王明辉',
        cost: 0,
        partsReplaced: `${activeStageCfg.stageLabel}(${activeStageCfg.gradeCode})`,
        resolution: `已完成滤网更换并留存现场照片，下次到期日 ${activeStageCfg.nextDueDate}`,
        status: '已完成',
        completionDate: lastActiveDate,
        photoUrl: samplePhoto,
        source: 'caoliao'
      }
    ],
    statusLogs: [
      {
        id: `LOG-LAM-INIT-${seed.id}`,
        equipmentId: seed.id,
        oldStatus: '正常运行',
        newStatus: '正常运行',
        reason: `${roleTagText}建档，覆盖范围：${seed.servedRoomNames.join('、') || seed.roomLabel}`,
        operator: '系统初始化',
        timestamp: '2024-03-15 09:00:00'
      }
    ]
  };
}

/**
 * 预设手术室三维层流净化机组台账：2台新风机组(MAU) + 7台循环机组(含7/8间共用RCU-0708) + 8间手术室末端高效(HEPA)
 */
export function buildPresetOperatingRoomLaminarUnits(): MedicalEquipment[] {
  const today = new Date();
  const rooms = buildPresetLaminarTopologyRooms();
  const roomNameById = new Map(rooms.map(r => [r.id, r.roomName]));

  const seeds: PresetUnitSeed[] = [
    // --- 2 台新风机组 (MAU: 1对多带循环机组，承担前端初效+中效预过滤) ---
    {
      id: 'NMS-MAU-01',
      internalNo: '801',
      name: '1# 洁净新风机组 MAU-01（东区供风）',
      role: 'fresh_air',
      roomLabel: '东区手术1-4间新风预处理',
      grade: '百级(I级)',
      manufacturer: '约克(中国)医用洁净空调',
      model: 'YORK-FAU-24000-E',
      sn: 'MAU-01-20220310',
      codeId: 'CL-MAU-01',
      servedRoomIds: ['OR-01', 'OR-02', 'OR-03', 'OR-04'],
      servedRoomNames: ['洁净手术1间', '洁净手术2间', '洁净手术3间', '洁净手术4间'],
      enabledStages: { coarse: true, medium: true, hepa: false },
      coarseDueOffsetDays: 38,
      mediumDueOffsetDays: 72,
      hepaDueOffsetDays: 365,
      price: 215000,
      airVolumeM3h: 24000,
      location: '1号楼 5F 洁净空调东区机房 (新风机组1#)'
    },
    {
      id: 'NMS-MAU-02',
      internalNo: '802',
      name: '2# 洁净新风机组 MAU-02（西区供风）',
      role: 'fresh_air',
      roomLabel: '西区手术5-8间新风预处理',
      grade: '千级(II级)',
      manufacturer: '盾安人工环境洁净系统',
      model: 'DUNAN-FAU-22000-W',
      sn: 'MAU-02-20230105',
      codeId: 'CL-MAU-02',
      servedRoomIds: ['OR-05', 'OR-06', 'OR-07', 'OR-08'],
      servedRoomNames: ['洁净手术5间', '洁净手术6间', '洁净手术7间', '洁净手术8间'],
      enabledStages: { coarse: true, medium: true, hepa: false },
      coarseDueOffsetDays: 18,
      mediumDueOffsetDays: 84,
      hepaDueOffsetDays: 365,
      price: 198000,
      airVolumeM3h: 22000,
      location: '1号楼 5F 洁净空调西区机房 (新风机组2#)'
    },

    // --- 7 台循环机组 (RCU/AHU: 挂载在新风下，承担区段初/中效，RCU-0708 共用带 7间 + 8间) ---
    {
      id: 'NMS-RCU-01',
      internalNo: '811',
      name: '1# 循环净化机组 RCU-01（供手术1间）',
      role: 'circulating',
      roomLabel: roomNameById.get('OR-01') || '洁净手术1间',
      grade: '百级(I级)',
      manufacturer: '约克(中国)医用洁净空调',
      model: 'YORK-RCU-18000-I',
      sn: 'RCU-01-20220401',
      codeId: 'CL-RCU-01',
      upstreamUnitId: 'NMS-MAU-01',
      servedRoomIds: ['OR-01'],
      servedRoomNames: ['洁净手术1间（百级心脏/骨科）'],
      enabledStages: { coarse: true, medium: true, hepa: false },
      coarseDueOffsetDays: -4,
      mediumDueOffsetDays: 22,
      hepaDueOffsetDays: 365,
      price: 142000,
      airVolumeM3h: 18000,
      location: '1号楼 4F 洁净夹层机房 (RCU-01)'
    },
    {
      id: 'NMS-RCU-02',
      internalNo: '812',
      name: '2# 循环净化机组 RCU-02（供手术2间）',
      role: 'circulating',
      roomLabel: roomNameById.get('OR-02') || '洁净手术2间',
      grade: '百级(I级)',
      manufacturer: '约克(中国)医用洁净空调',
      model: 'YORK-RCU-18000-I',
      sn: 'RCU-02-20220402',
      codeId: 'CL-RCU-02',
      upstreamUnitId: 'NMS-MAU-01',
      servedRoomIds: ['OR-02'],
      servedRoomNames: ['洁净手术2间（百级神经外科）'],
      enabledStages: { coarse: true, medium: true, hepa: false },
      coarseDueOffsetDays: 5,
      mediumDueOffsetDays: 42,
      hepaDueOffsetDays: 365,
      price: 142000,
      airVolumeM3h: 18000,
      location: '1号楼 4F 洁净夹层机房 (RCU-02)'
    },
    {
      id: 'NMS-RCU-03',
      internalNo: '813',
      name: '3# 循环净化机组 RCU-03（供手术3间）',
      role: 'circulating',
      roomLabel: roomNameById.get('OR-03') || '洁净手术3间',
      grade: '千级(II级)',
      manufacturer: '盾安人工环境洁净系统',
      model: 'DUNAN-RCU-12000-II',
      sn: 'RCU-03-20230115',
      codeId: 'CL-RCU-03',
      upstreamUnitId: 'NMS-MAU-01',
      servedRoomIds: ['OR-03'],
      servedRoomNames: ['洁净手术3间（千级普外腔镜）'],
      enabledStages: { coarse: true, medium: true, hepa: false },
      coarseDueOffsetDays: 44,
      mediumDueOffsetDays: 7,
      hepaDueOffsetDays: 365,
      price: 108000,
      airVolumeM3h: 12000,
      location: '1号楼 4F 洁净夹层机房 (RCU-03)'
    },
    {
      id: 'NMS-RCU-04',
      internalNo: '814',
      name: '4# 循环净化机组 RCU-04（供手术4间）',
      role: 'circulating',
      roomLabel: roomNameById.get('OR-04') || '洁净手术4间',
      grade: '千级(II级)',
      manufacturer: '盾安人工环境洁净系统',
      model: 'DUNAN-RCU-12000-II',
      sn: 'RCU-04-20230116',
      codeId: 'CL-RCU-04',
      upstreamUnitId: 'NMS-MAU-01',
      servedRoomIds: ['OR-04'],
      servedRoomNames: ['洁净手术4间（千级妇产/泌尿）'],
      enabledStages: { coarse: true, medium: true, hepa: false },
      coarseDueOffsetDays: 46,
      mediumDueOffsetDays: 78,
      hepaDueOffsetDays: 365,
      price: 108000,
      airVolumeM3h: 12000,
      location: '1号楼 4F 洁净夹层机房 (RCU-04)'
    },
    {
      id: 'NMS-RCU-05',
      internalNo: '815',
      name: '5# 循环净化机组 RCU-05（供手术5间）',
      role: 'circulating',
      roomLabel: roomNameById.get('OR-05') || '洁净手术5间',
      grade: '千级(II级)',
      manufacturer: '盾安人工环境洁净系统',
      model: 'DUNAN-RCU-12000-II',
      sn: 'RCU-05-20230610',
      codeId: 'CL-RCU-05',
      upstreamUnitId: 'NMS-MAU-02',
      servedRoomIds: ['OR-05'],
      servedRoomNames: ['洁净手术5间（千级综合急诊）'],
      enabledStages: { coarse: true, medium: true, hepa: false },
      coarseDueOffsetDays: 49,
      mediumDueOffsetDays: 92,
      hepaDueOffsetDays: 365,
      price: 112000,
      airVolumeM3h: 12000,
      location: '1号楼 4F 洁净夹层机房 (RCU-05)'
    },
    {
      id: 'NMS-RCU-06',
      internalNo: '816',
      name: '6# 循环净化机组 RCU-06（供手术6间）',
      role: 'circulating',
      roomLabel: roomNameById.get('OR-06') || '洁净手术6间',
      grade: '万级(III级)',
      manufacturer: '天加医用洁净空气设备',
      model: 'TICA-RCU-8500-III',
      sn: 'RCU-06-20240301',
      codeId: 'CL-RCU-06',
      upstreamUnitId: 'NMS-MAU-02',
      servedRoomIds: ['OR-06'],
      servedRoomNames: ['洁净手术6间（万级眼科/耳鼻喉）'],
      enabledStages: { coarse: true, medium: true, hepa: false },
      coarseDueOffsetDays: 52,
      mediumDueOffsetDays: 88,
      hepaDueOffsetDays: 365,
      price: 92000,
      airVolumeM3h: 8500,
      location: '1号楼 4F 洁净夹层机房 (RCU-06)'
    },
    {
      id: 'NMS-RCU-0708',
      internalNo: '817',
      name: '手术7-8间共用循环机组 RCU-0708',
      role: 'circulating',
      roomLabel: '洁净手术7间 & 洁净手术8间 (一拖二共用)',
      grade: '千级(II级)',
      manufacturer: '天加医用洁净空气设备',
      model: 'TICA-RCU-16000-DUAL',
      sn: 'RCU-0708-20240308',
      codeId: 'CL-RCU-708',
      upstreamUnitId: 'NMS-MAU-02',
      servedRoomIds: ['OR-07', 'OR-08'],
      servedRoomNames: ['洁净手术7间（千级洁净骨科）', '洁净手术8间（万级复苏/急诊）'],
      enabledStages: { coarse: true, medium: true, hepa: false },
      coarseDueOffsetDays: 9,
      mediumDueOffsetDays: 64,
      hepaDueOffsetDays: 365,
      price: 156000,
      airVolumeM3h: 16000,
      location: '1号楼 4F 洁净西区夹层机房 (7/8间共用 RCU-0708)'
    },

    // --- 8 间手术室末端高效点位 (末端 HEPA H13/H14) ---
    {
      id: 'NMS-LAM-01',
      internalNo: '901',
      name: '洁净手术1间末端高效送风口',
      role: 'room_terminal',
      roomLabel: roomNameById.get('OR-01') || '洁净手术1间',
      grade: '百级(I级)',
      manufacturer: '约克(中国)医用洁净空调',
      model: 'YORK-HEPA-H14-BOX',
      sn: 'LAM-OR01-20220401',
      codeId: 'CL-LAM-101',
      upstreamUnitId: 'NMS-RCU-01',
      servedRoomIds: ['OR-01'],
      servedRoomNames: ['洁净手术1间（百级心脏/骨科）'],
      enabledStages: { coarse: false, medium: false, hepa: true },
      coarseDueOffsetDays: 99,
      mediumDueOffsetDays: 99,
      hepaDueOffsetDays: 145,
      price: 38000,
      airVolumeM3h: 18000,
      location: '1号楼 4F 洁净手术1间吊顶末端'
    },
    {
      id: 'NMS-LAM-02',
      internalNo: '902',
      name: '洁净手术2间末端高效送风口',
      role: 'room_terminal',
      roomLabel: roomNameById.get('OR-02') || '洁净手术2间',
      grade: '百级(I级)',
      manufacturer: '约克(中国)医用洁净空调',
      model: 'YORK-HEPA-H14-BOX',
      sn: 'LAM-OR02-20220402',
      codeId: 'CL-LAM-102',
      upstreamUnitId: 'NMS-RCU-02',
      servedRoomIds: ['OR-02'],
      servedRoomNames: ['洁净手术2间（百级神经外科）'],
      enabledStages: { coarse: false, medium: false, hepa: true },
      coarseDueOffsetDays: 99,
      mediumDueOffsetDays: 99,
      hepaDueOffsetDays: 190,
      price: 38000,
      airVolumeM3h: 18000,
      location: '1号楼 4F 洁净手术2间吊顶末端'
    },
    {
      id: 'NMS-LAM-03',
      internalNo: '903',
      name: '洁净手术3间末端高效送风口',
      role: 'room_terminal',
      roomLabel: roomNameById.get('OR-03') || '洁净手术3间',
      grade: '千级(II级)',
      manufacturer: '盾安人工环境洁净系统',
      model: 'DUNAN-HEPA-H13-BOX',
      sn: 'LAM-OR03-20230115',
      codeId: 'CL-LAM-103',
      upstreamUnitId: 'NMS-RCU-03',
      servedRoomIds: ['OR-03'],
      servedRoomNames: ['洁净手术3间（千级普外腔镜）'],
      enabledStages: { coarse: false, medium: false, hepa: true },
      coarseDueOffsetDays: 99,
      mediumDueOffsetDays: 99,
      hepaDueOffsetDays: 260,
      price: 26000,
      airVolumeM3h: 12000,
      location: '1号楼 4F 洁净手术3间吊顶末端'
    },
    {
      id: 'NMS-LAM-04',
      internalNo: '904',
      name: '洁净手术4间末端高效送风口',
      role: 'room_terminal',
      roomLabel: roomNameById.get('OR-04') || '洁净手术4间',
      grade: '千级(II级)',
      manufacturer: '盾安人工环境洁净系统',
      model: 'DUNAN-HEPA-H13-BOX',
      sn: 'LAM-OR04-20230116',
      codeId: 'CL-LAM-104',
      upstreamUnitId: 'NMS-RCU-04',
      servedRoomIds: ['OR-04'],
      servedRoomNames: ['洁净手术4间（千级妇产/泌尿）'],
      enabledStages: { coarse: false, medium: false, hepa: true },
      coarseDueOffsetDays: 99,
      mediumDueOffsetDays: 99,
      hepaDueOffsetDays: 310,
      price: 26000,
      airVolumeM3h: 12000,
      location: '1号楼 4F 洁净手术4间吊顶末端'
    },
    {
      id: 'NMS-LAM-05',
      internalNo: '905',
      name: '洁净手术5间末端高效送风口',
      role: 'room_terminal',
      roomLabel: roomNameById.get('OR-05') || '洁净手术5间',
      grade: '千级(II级)',
      manufacturer: '盾安人工环境洁净系统',
      model: 'DUNAN-HEPA-H13-BOX',
      sn: 'LAM-OR05-20230610',
      codeId: 'CL-LAM-105',
      upstreamUnitId: 'NMS-RCU-05',
      servedRoomIds: ['OR-05'],
      servedRoomNames: ['洁净手术5间（千级综合急诊）'],
      enabledStages: { coarse: false, medium: false, hepa: true },
      coarseDueOffsetDays: 99,
      mediumDueOffsetDays: 99,
      hepaDueOffsetDays: 11,
      price: 26000,
      airVolumeM3h: 12000,
      location: '1号楼 4F 洁净手术5间吊顶末端'
    },
    {
      id: 'NMS-LAM-06',
      internalNo: '906',
      name: '洁净手术6间末端高效送风口',
      role: 'room_terminal',
      roomLabel: roomNameById.get('OR-06') || '洁净手术6间',
      grade: '万级(III级)',
      manufacturer: '天加医用洁净空气设备',
      model: 'TICA-HEPA-H13-BOX',
      sn: 'LAM-OR06-20240301',
      codeId: 'CL-LAM-106',
      upstreamUnitId: 'NMS-RCU-06',
      servedRoomIds: ['OR-06'],
      servedRoomNames: ['洁净手术6间（万级眼科/耳鼻喉）'],
      enabledStages: { coarse: false, medium: false, hepa: true },
      coarseDueOffsetDays: 99,
      mediumDueOffsetDays: 99,
      hepaDueOffsetDays: 410,
      price: 22000,
      airVolumeM3h: 8500,
      location: '1号楼 4F 洁净手术6间吊顶末端'
    },
    {
      id: 'NMS-LAM-07',
      internalNo: '907',
      name: '洁净手术7间末端高效送风口',
      role: 'room_terminal',
      roomLabel: roomNameById.get('OR-07') || '洁净手术7间',
      grade: '千级(II级)',
      manufacturer: '天加医用洁净空气设备',
      model: 'TICA-HEPA-H13-BOX',
      sn: 'LAM-OR07-20240302',
      codeId: 'CL-LAM-107',
      upstreamUnitId: 'NMS-RCU-0708',
      servedRoomIds: ['OR-07'],
      servedRoomNames: ['洁净手术7间（千级洁净骨科）'],
      enabledStages: { coarse: false, medium: false, hepa: true },
      coarseDueOffsetDays: 99,
      mediumDueOffsetDays: 99,
      hepaDueOffsetDays: 365,
      price: 24000,
      airVolumeM3h: 8500,
      location: '1号楼 4F 洁净手术7间吊顶末端'
    },
    {
      id: 'NMS-LAM-08',
      internalNo: '908',
      name: '洁净手术8间末端高效送风口',
      role: 'room_terminal',
      roomLabel: roomNameById.get('OR-08') || '洁净手术8间',
      grade: '万级(III级)',
      manufacturer: '天加医用洁净空气设备',
      model: 'TICA-HEPA-H13-BOX',
      sn: 'LAM-OR08-20240303',
      codeId: 'CL-LAM-108',
      upstreamUnitId: 'NMS-RCU-0708',
      servedRoomIds: ['OR-08'],
      servedRoomNames: ['洁净手术8间（万级复苏/急诊）'],
      enabledStages: { coarse: false, medium: false, hepa: true },
      coarseDueOffsetDays: 99,
      mediumDueOffsetDays: 99,
      hepaDueOffsetDays: 520,
      price: 22000,
      airVolumeM3h: 7500,
      location: '1号楼 4F 洁净手术8间吊顶末端'
    }
  ];

  return seeds.map((s, idx) => buildEquipmentFromSeed(s, idx, today));
}

/**
 * 将历史 1:1 手术室层流数据平滑升级为 3 级拓扑架构（保留原有换网/维修记录）
 */
export function upgradeLegacyLaminarEquipmentIfNeeded(
  equipmentList: MedicalEquipment[],
  existingRooms?: LaminarTopologyRoom[]
): { equipmentList: MedicalEquipment[]; rooms: LaminarTopologyRoom[]; upgraded: boolean } {
  const hasHierarchicalUnits = equipmentList.some(eq => {
    if (!eq.laminarFilterConfig) return false;
    const r = getLaminarUnitRole(eq);
    return r === 'fresh_air' || r === 'circulating';
  });

  if (hasHierarchicalUnits) {
    const rooms =
      existingRooms && existingRooms.length > 0
        ? existingRooms
        : deriveLaminarTopologyRooms(equipmentList);
    return { equipmentList, rooms, upgraded: false };
  }

  const presets = buildPresetOperatingRoomLaminarUnits();
  const presetMap = new Map(presets.map(p => [p.id, p]));
  const existingMap = new Map(equipmentList.map(e => [e.id, e]));

  // 合并已有 NMS-LAM-01..08 的末端记录，并补充 MAU + RCU 机组
  const mergedExisting = equipmentList.map(eq => {
    const presetMatch = presetMap.get(eq.id);
    if (presetMatch && eq.laminarFilterConfig) {
      return {
        ...eq,
        specialTag: presetMatch.specialTag,
        laminarFilterConfig: {
          ...eq.laminarFilterConfig,
          unitRole: 'room_terminal' as LaminarUnitRole,
          upstreamUnitId: presetMatch.laminarFilterConfig?.upstreamUnitId,
          servedRoomIds: presetMatch.laminarFilterConfig?.servedRoomIds,
          servedRoomNames: presetMatch.laminarFilterConfig?.servedRoomNames,
          coarse: { ...eq.laminarFilterConfig.coarse, enabled: false },
          medium: { ...eq.laminarFilterConfig.medium, enabled: false },
          hepa: { ...eq.laminarFilterConfig.hepa, enabled: true }
        }
      };
    }
    return eq;
  });

  const missingPresets = presets.filter(p => !existingMap.has(p.id));
  const combined = [...missingPresets, ...mergedExisting];
  const rooms = existingRooms && existingRooms.length > 0
    ? existingRooms
    : buildPresetLaminarTopologyRooms();

  return { equipmentList: combined, rooms, upgraded: true };
}

/**
 * 从设备列表或持久化房间配置推导手术室列表
 */
export function deriveLaminarTopologyRooms(
  equipmentList: MedicalEquipment[],
  savedRooms?: LaminarTopologyRoom[]
): LaminarTopologyRoom[] {
  if (savedRooms && savedRooms.length > 0) {
    return savedRooms;
  }

  const presetRooms = buildPresetLaminarTopologyRooms();
  const hasPresetRcu = equipmentList.some(e => e.id === 'NMS-RCU-0708' || e.id === 'NMS-RCU-01');
  if (hasPresetRcu) {
    return presetRooms;
  }

  // Fallback for standalone custom laminar units without saved rooms
  return equipmentList
    .filter(eq => Boolean(eq.laminarFilterConfig) && getLaminarUnitRole(eq) === 'room_terminal')
    .map((eq, idx) => ({
      id: eq.laminarFilterConfig?.servedRoomIds?.[0] || `OR-${String(idx + 1).padStart(2, '0')}`,
      roomName: eq.laminarFilterConfig?.roomName || eq.usageLocation || eq.name,
      shortLabel: `${idx + 1}间`,
      floor: eq.floor || '4F',
      cleanlinessGrade: eq.laminarFilterConfig?.cleanlinessGrade || '千级(II级)',
      circulatingUnitId: eq.laminarFilterConfig?.upstreamUnitId,
      terminalEquipmentId: eq.id
    }));
}

export interface TopologyUnitCoverage {
  unit: MedicalEquipment;
  role: LaminarUnitRole;
  upstreamUnit?: MedicalEquipment;
  downstreamUnits: MedicalEquipment[];
  servedRooms: LaminarTopologyRoom[];
  isFaulted: boolean;
  isMaintenanceHold: boolean;
  statusAlertText?: string;
}

export function buildUnitCoverageMap(
  equipmentList: MedicalEquipment[],
  rooms: LaminarTopologyRoom[]
): Map<string, TopologyUnitCoverage> {
  const laminarEquip = equipmentList.filter(e => Boolean(e.laminarFilterConfig));
  const equipById = new Map(laminarEquip.map(e => [e.id, e]));
  const map = new Map<string, TopologyUnitCoverage>();

  laminarEquip.forEach(unit => {
    const role = getLaminarUnitRole(unit);
    const upId = unit.laminarFilterConfig?.upstreamUnitId;
    const upstreamUnit = upId ? equipById.get(upId) : undefined;

    let downstreamUnits: MedicalEquipment[] = [];
    let servedRooms: LaminarTopologyRoom[] = [];

    if (role === 'fresh_air') {
      downstreamUnits = laminarEquip.filter(
        other => getLaminarUnitRole(other) === 'circulating' && other.laminarFilterConfig?.upstreamUnitId === unit.id
      );
      const downIds = new Set(downstreamUnits.map(d => d.id));
      servedRooms = rooms.filter(r => r.circulatingUnitId && downIds.has(r.circulatingUnitId));
    } else if (role === 'circulating') {
      downstreamUnits = laminarEquip.filter(
        other => getLaminarUnitRole(other) === 'room_terminal' &&
          (other.laminarFilterConfig?.upstreamUnitId === unit.id ||
           rooms.some(r => r.circulatingUnitId === unit.id && r.terminalEquipmentId === other.id))
      );
      servedRooms = rooms.filter(r => r.circulatingUnitId === unit.id);
    } else {
      servedRooms = rooms.filter(r => r.terminalEquipmentId === unit.id);
    }

    const isFaulted = unit.status === '故障待修' || unit.status === '停用/报废';
    const isMaintenanceHold = unit.status === '维护保养中';
    const statusAlertText = isFaulted
      ? `${unit.name} ${unit.status}${unit.lastFaultReason ? `（${unit.lastFaultReason}）` : ''}`
      : isMaintenanceHold
        ? `${unit.name} 正在维护保养中`
        : undefined;

    map.set(unit.id, {
      unit,
      role,
      upstreamUnit,
      downstreamUnits,
      servedRooms,
      isFaulted,
      isMaintenanceHold,
      statusAlertText
    });
  });

  return map;
}

export interface AggregatedStageHorizonInfo {
  stage: LaminarFilterStageKey;
  stageLabel: string;
  englishLabel: string;
  gradeCode: string;
  quantity: number;
  cycleMonths: number;
  lastReplacedDate: string;
  nextDueDate: string;
  daysRemaining: number;
  healthLevel: 'green' | 'yellow' | 'red';
  statusLabel: string;
  cyclePercentRemaining: number;
  specModel: string;
  sourceUnit: MedicalEquipment;
  sourceRole: LaminarUnitRole;
  sourceUnitLabel: string;
  initialPressurePa?: number;
  finalPressureAlarmPa?: number;
}

export interface OperatingRoomTopologyHealth {
  room: LaminarTopologyRoom;
  freshAirUnit?: MedicalEquipment;
  circulatingUnit?: MedicalEquipment;
  terminalUnit?: MedicalEquipment;
  primaryTargetUnit?: MedicalEquipment; // default scan target (shared circulating or terminal)
  sharedWithRooms: LaminarTopologyRoom[];
  allStages: AggregatedStageHorizonInfo[];
  upcomingWithin30Days: AggregatedStageHorizonInfo[];
  overdueStages: AggregatedStageHorizonInfo[];
  yellowStages: AggregatedStageHorizonInfo[];
  earliestStage?: AggregatedStageHorizonInfo;
  faultedUnits: MedicalEquipment[];
  maintenanceHoldUnits: MedicalEquipment[];
  roomHealthLevel: 'green' | 'yellow' | 'red';
  roomHealthText: string;
  clinicalNoticeText: string;
  latestEvidenceUnit?: MedicalEquipment;
  latestRecord?: LaminarFilterReplacementRecord;
  airVolumeM3h: number;
}

function buildAggregatedStageItem(
  stageCfg: LaminarFilterStageConfig,
  sourceUnit: MedicalEquipment,
  refDate: Date
): AggregatedStageHorizonInfo {
  const stInfo = getLaminarStageStatus(stageCfg, refDate);
  const totalCycleDays = Math.max(28, (stageCfg.cycleMonths || 1) * 30);
  const cyclePercentRemaining = Math.max(
    0,
    Math.min(100, Math.round((stInfo.daysRemaining / totalCycleDays) * 100))
  );
  const englishMap: Record<LaminarFilterStageKey, string> = {
    coarse: 'Primary',
    medium: 'Medium',
    hepa: 'HEPA'
  };
  const role = getLaminarUnitRole(sourceUnit);
  const roleShort = role === 'fresh_air' ? '新风机组' : role === 'circulating' ? '循环机组' : '手术室末端';
  const healthLevel: 'green' | 'yellow' | 'red' =
    stInfo.status === 'overdue' ? 'red' : stInfo.status === 'due_soon' ? 'yellow' : 'green';

  return {
    stage: stageCfg.stage,
    stageLabel: stageCfg.stageLabel,
    englishLabel: englishMap[stageCfg.stage],
    gradeCode: stageCfg.gradeCode,
    quantity: stageCfg.quantity,
    cycleMonths: stageCfg.cycleMonths,
    lastReplacedDate: stageCfg.lastReplacedDate,
    nextDueDate: stInfo.nextDueDate,
    daysRemaining: stInfo.daysRemaining,
    healthLevel,
    statusLabel: stInfo.statusText,
    cyclePercentRemaining,
    specModel: stageCfg.specModel,
    sourceUnit,
    sourceRole: role,
    sourceUnitLabel: `${roleShort} · ${sourceUnit.id}`,
    initialPressurePa: stageCfg.initialPressurePa,
    finalPressureAlarmPa: stageCfg.finalPressureAlarmPa
  };
}

/**
 * 手术室临床视角核心聚合引擎：自动沿「新风机组 → 循环机组 → 手术室末端」向下传播状态与预警
 */
export function evaluateOperatingRoomsTopologyHealth(
  rooms: LaminarTopologyRoom[],
  equipmentList: MedicalEquipment[],
  refDate?: Date
): OperatingRoomTopologyHealth[] {
  const now = refDate || new Date();
  const equipById = new Map(equipmentList.map(e => [e.id, e]));

  return rooms.map(room => {
    const terminalUnit = room.terminalEquipmentId ? equipById.get(room.terminalEquipmentId) : undefined;
    const circulatingId = room.circulatingUnitId || terminalUnit?.laminarFilterConfig?.upstreamUnitId;
    const circulatingUnit = circulatingId ? equipById.get(circulatingId) : undefined;
    const freshAirId = circulatingUnit?.laminarFilterConfig?.upstreamUnitId;
    const freshAirUnit = freshAirId ? equipById.get(freshAirId) : undefined;

    const chainUnits = [freshAirUnit, circulatingUnit, terminalUnit].filter(
      (u): u is MedicalEquipment => Boolean(u)
    );

    const faultedUnits = chainUnits.filter(u => u.status === '故障待修' || u.status === '停用/报废');
    const maintenanceHoldUnits = chainUnits.filter(u => u.status === '维护保养中');

    const allStages: AggregatedStageHorizonInfo[] = [];
    chainUnits.forEach(unit => {
      const cfg = unit.laminarFilterConfig;
      if (!cfg) return;
      (['coarse', 'medium', 'hepa'] as LaminarFilterStageKey[]).forEach(stKey => {
        const stCfg = cfg[stKey];
        if (isStageEnabled(stCfg)) {
          allStages.push(buildAggregatedStageItem(stCfg, unit, now));
        }
      });
    });

    const overdueStages = allStages
      .filter(s => s.healthLevel === 'red')
      .sort((a, b) => a.daysRemaining - b.daysRemaining);
    const yellowStages = allStages
      .filter(s => s.healthLevel === 'yellow')
      .sort((a, b) => a.daysRemaining - b.daysRemaining);
    const upcomingWithin30Days = allStages
      .filter(s => s.daysRemaining <= 30)
      .sort((a, b) => a.daysRemaining - b.daysRemaining);
    const earliestStage = [...allStages].sort((a, b) => a.daysRemaining - b.daysRemaining)[0];

    const hasUnitFault = faultedUnits.length > 0;
    const hasUnitHold = maintenanceHoldUnits.length > 0;

    let roomHealthLevel: 'green' | 'yellow' | 'red' = 'green';
    if (hasUnitFault || overdueStages.length > 0) {
      roomHealthLevel = 'red';
    } else if (hasUnitHold || yellowStages.length > 0) {
      roomHealthLevel = 'yellow';
    }

    let roomHealthText = '运行保障正常 (>30天)';
    let clinicalNoticeText = '上游新风、循环机组及本室末端全级达标';

    if (hasUnitFault) {
      const f = faultedUnits[0];
      const fRole = getLaminarUnitRoleLabel(getLaminarUnitRole(f));
      roomHealthText = `供风异常 · ${f.status}`;
      clinicalNoticeText = `${fRole} [${f.id}] ${f.status}${f.lastFaultReason ? `：${f.lastFaultReason}` : ''}`;
    } else if (overdueStages.length > 0) {
      roomHealthText = `滤网超期 (${overdueStages.length}项)`;
      clinicalNoticeText = `存在超期未换滤网，请安排机房或末端换网`;
    } else if (hasUnitHold) {
      const m = maintenanceHoldUnits[0];
      roomHealthText = '上游维护保养中';
      clinicalNoticeText = `${m.name} 正在执行预防性维护保养`;
    } else if (yellowStages.length > 0) {
      roomHealthText = `30天内待换 (${yellowStages.length}项)`;
      clinicalNoticeText = `未来30天待换：${yellowStages
        .map(s => `${s.stageLabel.replace('过滤器', '')}(${s.gradeCode})`)
        .join(' · ')}`;
    }

    const sharedWithRooms = circulatingUnit
      ? rooms.filter(r => r.id !== room.id && r.circulatingUnitId === circulatingUnit.id)
      : [];

    // Find latest evidence record across chain
    let latestRecord: LaminarFilterReplacementRecord | undefined;
    let latestEvidenceUnit: MedicalEquipment | undefined;
    chainUnits.forEach(u => {
      const topRec = u.laminarFilterRecords?.[0];
      if (topRec) {
        if (!latestRecord || (topRec.replacedDate || '') >= (latestRecord.replacedDate || '')) {
          latestRecord = topRec;
          latestEvidenceUnit = u;
        }
      }
    });

    const primaryTargetUnit =
      earliestStage?.sourceUnit || circulatingUnit || terminalUnit || freshAirUnit;

    const airVolumeM3h =
      terminalUnit?.laminarFilterConfig?.airVolumeM3h ||
      circulatingUnit?.laminarFilterConfig?.airVolumeM3h ||
      freshAirUnit?.laminarFilterConfig?.airVolumeM3h ||
      12000;

    return {
      room,
      freshAirUnit,
      circulatingUnit,
      terminalUnit,
      primaryTargetUnit,
      sharedWithRooms,
      allStages,
      upcomingWithin30Days,
      overdueStages,
      yellowStages,
      earliestStage,
      faultedUnits,
      maintenanceHoldUnits,
      roomHealthLevel,
      roomHealthText,
      clinicalNoticeText,
      latestEvidenceUnit,
      latestRecord,
      airVolumeM3h
    };
  }).sort((a, b) => {
    const weight = { red: 0, yellow: 1, green: 2 };
    if (weight[a.roomHealthLevel] !== weight[b.roomHealthLevel]) {
      return weight[a.roomHealthLevel] - weight[b.roomHealthLevel];
    }
    const dayA = a.earliestStage?.daysRemaining ?? 999;
    const dayB = b.earliestStage?.daysRemaining ?? 999;
    return dayA - dayB;
  });
}

export interface ApplyFilterReplacementParams {
  stages: LaminarFilterStageKey[];
  replacedDate: string;
  operatorName: string;
  operatorPhone?: string;
  filterBatchModel?: string;
  differentialPressurePa?: number;
  photoUrl: string;
  beforePhotoUrl?: string;
  source: 'caoliao_qr' | 'direct_scan' | 'manual';
  caoliaoRecordNo?: string;
  notes?: string;
  recordId?: string;
}

/**
 * 统一更新层流净化物理机组的初/中/高滤网周期，写入照片存证并刷新下次到期日（保持设备正常运行状态）
 */
export function applyLaminarFilterReplacement(
  equipment: MedicalEquipment,
  params: ApplyFilterReplacementParams
): { updatedEquipment: MedicalEquipment; newRecord: LaminarFilterReplacementRecord; newRepairRecord: RepairRecord } {
  const replacedDate = params.replacedDate && /^\d{4}-\d{2}-\d{2}$/.test(params.replacedDate)
    ? params.replacedDate
    : new Date().toISOString().split('T')[0];

  const baseConfig: LaminarFilterConfig = equipment.laminarFilterConfig
    ? JSON.parse(JSON.stringify(equipment.laminarFilterConfig))
    : createDefaultLaminarConfig('千级(II级)', equipment.usageLocation || equipment.name, replacedDate);

  const stageNames: string[] = [];
  const nextDueList: string[] = [];
  const validStages: LaminarFilterStageKey[] = params.stages.length > 0 ? params.stages : ['coarse'];

  validStages.forEach((st) => {
    const stageObj = baseConfig[st];
    if (stageObj) {
      stageObj.enabled = true;
      stageObj.lastReplacedDate = replacedDate;
      stageObj.nextDueDate = calculateNextFilterDueDate(replacedDate, stageObj.cycleMonths);
      stageNames.push(`${stageObj.stageLabel}(${stageObj.gradeCode})`);
      nextDueList.push(`${stageObj.stageLabel.replace('过滤器', '')}→${stageObj.nextDueDate}`);
    }
  });

  const enabledDueDates = [baseConfig.coarse, baseConfig.medium, baseConfig.hepa]
    .filter(s => isStageEnabled(s))
    .map(s => s.nextDueDate)
    .filter(Boolean)
    .sort();
  const earliestNextDue = enabledDueDates[0] || replacedDate;

  const submittedAt = new Date().toISOString().replace('T', ' ').slice(0, 19);
  const recordId = params.recordId || `LFR-${Date.now().toString().slice(-6)}`;

  const servedScopeText = baseConfig.servedRoomNames && baseConfig.servedRoomNames.length > 0
    ? baseConfig.servedRoomNames.join('、')
    : (baseConfig.roomName || equipment.usageLocation || equipment.department);

  const newRecord: LaminarFilterReplacementRecord = {
    id: recordId,
    equipmentId: equipment.id,
    equipmentName: equipment.name,
    roomName: servedScopeText,
    replacedStages: validStages,
    replacedDate,
    submittedAt,
    operatorName: params.operatorName || '净化运维人员',
    operatorPhone: params.operatorPhone || '',
    filterBatchModel: params.filterBatchModel || '',
    differentialPressurePa: params.differentialPressurePa,
    photoUrl: params.photoUrl,
    beforePhotoUrl: params.beforePhotoUrl,
    source: params.source,
    caoliaoRecordNo: params.caoliaoRecordNo,
    notes: params.notes || '',
    nextDueSummary: nextDueList.join(' · ')
  };

  const newRepairRecord: RepairRecord = {
    id: params.caoliaoRecordNo ? `REP-LF-${params.caoliaoRecordNo}` : `PM-LF-${Date.now().toString().slice(-6)}`,
    equipmentId: equipment.id,
    equipmentName: equipment.name,
    equipmentSn: equipment.sn,
    faultDate: replacedDate,
    repairType: '定期预防性保养',
    faultDescription: `【层流滤网更换 · ${stageNames.join('+')}】${params.differentialPressurePa != null ? `压差 ${params.differentialPressurePa}Pa，` : ''}${params.notes || '扫码上传更换现场照片并自动更新下周期到期日'}`,
    technician: params.operatorName || '净化运维人员',
    cost: 0,
    partsReplaced: stageNames.join(' + '),
    resolution: `已完成 ${stageNames.join('、')} 更换并存证照片，下次到期：${nextDueList.join(' / ')}`,
    status: '已完成',
    completionDate: replacedDate,
    department: equipment.department,
    reporterName: params.operatorName,
    reporterPhone: params.operatorPhone,
    recordNo: params.caoliaoRecordNo,
    photoUrl: params.photoUrl,
    source: params.source === 'caoliao_qr' ? 'caoliao' : 'platform'
  };

  const updatedEquipment: MedicalEquipment = {
    ...equipment,
    assetCategoryType: 'non_medical_special',
    specialTag: equipment.specialTag || '非医特殊设备 · 手术室层流净化',
    calibration: 'No',
    calibrationType: '免计量',
    feePolicy: 'none',
    status: equipment.status === '停用/报废' ? equipment.status : '正常运行',
    lastMaintenanceDate: replacedDate,
    nextMaintenanceDate: earliestNextDue,
    laminarFilterConfig: baseConfig,
    laminarFilterRecords: [newRecord, ...(equipment.laminarFilterRecords || [])],
    repairRecords: [newRepairRecord, ...(equipment.repairRecords || [])],
    repairCount: (equipment.repairRecords?.length || 0) + 1
  };

  return { updatedEquipment, newRecord, newRepairRecord };
}
