import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Camera,
  CheckCircle2,
  ClipboardCheck,
  Download,
  Eye,
  FileCheck2,
  FileText,
  FolderArchive,
  Image as ImageIcon,
  Plus,
  Printer,
  Search,
  Trash2,
  Upload,
  AlertTriangle,
  X,
  RefreshCw,
  Edit3
} from 'lucide-react';
import {
  AIR_QUALITY_STANDARDS,
  AirQualityManualTestRecord,
  HYPERBARIC_CHAMBER_UPDATED_EVENT,
  HYPERBARIC_SELF_INSPECTION_TEMPLATE,
  HyperbaricAnnualDossierItem,
  HyperbaricChamberProfile,
  HyperbaricSelfInspectionRecord,
  SelfInspectCategoryKey,
  SelfInspectionItemResult,
  StoredFileAttachment,
  evaluateAirQualityPass,
  loadAirQualityTests,
  loadAnnualDossier,
  loadChamberProfile,
  loadSelfInspections,
  readVoucherOrPhotoFile,
  saveAirQualityTests,
  saveAnnualDossier,
  saveChamberProfile,
  saveSelfInspections
} from '../../utils/hyperbaricChamberStore';
import { exportRowsToCsv, getDueStatus } from '../../utils/specialRegulatoryStore';

interface HyperbaricChamberViewProps {
  currentUserName?: string;
  onShowToast?: (message: string, type?: 'success' | 'warning' | 'error' | 'info') => void;
}

type HyperbaricSubTab = 'air_quality' | 'self_inspection' | 'annual_dossier';

interface PreviewAsset {
  title: string;
  subtitle?: string;
  dataUrl: string;
  mimeType: string;
  fileName: string;
}

const SELF_INSPECT_SECTIONS: { key: SelfInspectCategoryKey; title: string }[] = [
  { key: 'vessel_structure', title: '一、舱体结构与承压部件' },
  { key: 'safety_accessories', title: '二、安全附件与紧急保护装置' },
  { key: 'air_oxygen_supply', title: '三、供排气与压缩空气品质系统' },
  { key: 'electrical_grounding', title: '四、电气安全、防静电与通讯监控' },
  { key: 'staff_records', title: '五、人员持证与运行管理台账' }
];

function nowDateTimeInput(): string {
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function todayISO(): string {
  return new Date().toISOString().slice(0, 10);
}

function buildInitialChecklistResults(latestAir?: AirQualityManualTestRecord | null): SelfInspectionItemResult[] {
  return HYPERBARIC_SELF_INSPECTION_TEMPLATE.map((tpl) => {
    let measuredValue = tpl.defaultValueHint || '正常';
    let result: 'pass' | 'rectify' | 'na' = 'pass';

    if (tpl.isAirQualityLink === 'moisture' && latestAir) {
      measuredValue = `露点 ${latestAir.dewPointC}℃ / 含水 ${latestAir.moistureMgM3} mg/m³（单号 ${latestAir.voucherCode}）`;
      result = latestAir.moisturePass ? 'pass' : 'rectify';
    } else if (tpl.isAirQualityLink === 'oil' && latestAir) {
      measuredValue = `油气 ${latestAir.oilVaporMgM3.toFixed(2)} mg/m³（单号 ${latestAir.voucherCode}）`;
      result = latestAir.oilPass ? 'pass' : 'rectify';
    }

    return {
      itemId: tpl.id,
      code: tpl.code,
      category: tpl.category,
      title: tpl.title,
      requirement: tpl.requirement,
      result,
      measuredValue,
      remark: ''
    };
  });
}

export const HyperbaricChamberView: React.FC<HyperbaricChamberViewProps> = ({
  currentUserName = '王建国',
  onShowToast
}) => {
  const [subTab, setSubTab] = useState<HyperbaricSubTab>('air_quality');

  const [chamberProfile, setChamberProfile] = useState<HyperbaricChamberProfile>(() => loadChamberProfile());
  const [airTests, setAirTests] = useState<AirQualityManualTestRecord[]>(() => loadAirQualityTests());
  const [selfInspections, setSelfInspections] = useState<HyperbaricSelfInspectionRecord[]>(() => loadSelfInspections());
  const [annualDossier, setAnnualDossier] = useState<HyperbaricAnnualDossierItem[]>(() => loadAnnualDossier());

  const [keyword, setKeyword] = useState('');
  const [airStatusFilter, setAirStatusFilter] = useState<'all' | 'pass' | 'fail' | 'with_voucher'>('all');
  const [dossierStatusFilter, setDossierStatusFilter] = useState<'all' | 'ready' | 'expiring' | 'missing'>('all');

  // Lightbox preview modal
  const [previewAsset, setPreviewAsset] = useState<PreviewAsset | null>(null);

  // ==================== Modal 1: 压缩空气质量人工抄录（含水量/温度/颗粒物/油气） ====================
  const [isAirModalOpen, setIsAirModalOpen] = useState(false);
  const [editingAirId, setEditingAirId] = useState<string | null>(null);
  const [aqTestedAt, setAqTestedAt] = useState(() => nowDateTimeInput());
  const [aqVoucherCode, setAqVoucherCode] = useState('');
  const [aqSamplePoint, setAqSamplePoint] = useState('医用氧舱无油空压储气罐出口总管（含全院压缩空气支路复核）');
  const [aqDewPoint, setAqDewPoint] = useState('-28.0');
  const [aqMoistureMg, setAqMoistureMg] = useState('38.5');
  const [aqTempC, setAqTempC] = useState('21.4');
  const [aqMoistureMethod, setAqMoistureMethod] = useState('SUTO S600 压缩空气质量检测仪（人工抄录）');
  const [aqOilVapor, setAqOilVapor] = useState('0.03');
  const [aqOilMethod, setAqOilMethod] = useState('SUTO S600 光离子油雾传感器 + 德尔格检测盒复核');
  const [aqParticle01to05, setAqParticle01to05] = useState('1240');
  const [aqParticle05to10, setAqParticle05to10] = useState('68');
  const [aqParticle10to50, setAqParticle10to50] = useState('4');
  const [aqInspector, setAqInspector] = useState(currentUserName);
  const [aqReviewer, setAqReviewer] = useState('周敏');
  const [aqArchiveBox, setAqArchiveBox] = useState('高压氧室资料柜 A-03 盒（压缩空气品质检测原件）');
  const [aqNotes, setAqNotes] = useState('');
  const [aqFieldPhoto, setAqFieldPhoto] = useState<{ dataUrl: string; fileName: string } | null>(null);
  const [aqVoucherFile, setAqVoucherFile] = useState<{ dataUrl: string; fileName: string; mimeType: string } | null>(null);

  const fieldPhotoInputRef = useRef<HTMLInputElement>(null);
  const voucherFileInputRef = useRef<HTMLInputElement>(null);

  // 监听大屏或其他标签页写入的新抄录记录
  useEffect(() => {
    const syncFromStore = () => {
      setAirTests(loadAirQualityTests());
      setAnnualDossier(loadAnnualDossier());
    };
    window.addEventListener(HYPERBARIC_CHAMBER_UPDATED_EVENT, syncFromStore);
    window.addEventListener('storage', syncFromStore);
    return () => {
      window.removeEventListener(HYPERBARIC_CHAMBER_UPDATED_EVENT, syncFromStore);
      window.removeEventListener('storage', syncFromStore);
    };
  }, []);

  // ==================== Modal 2: 医用氧舱定期自查巡检 ====================
  const [isInspectModalOpen, setIsInspectModalOpen] = useState(false);
  const [viewInspectionDetail, setViewInspectionDetail] = useState<HyperbaricSelfInspectionRecord | null>(null);
  const [siType, setSiType] = useState<HyperbaricSelfInspectionRecord['inspectionType']>('月度定期巡检');
  const [siDate, setSiDate] = useState(() => todayISO());
  const [siReportNo, setSiReportNo] = useState('');
  const [siInspector, setSiInspector] = useState(currentUserName);
  const [siReviewer, setSiReviewer] = useState('周敏');
  const [siCycles, setSiCycles] = useState(() => String(chamberProfile.viewportAccumulatedCycles));
  const [siGroundingOhm, setSiGroundingOhm] = useState('2.1');
  const [siO2AlarmPct, setSiO2AlarmPct] = useState('23.0');
  const [siLinkedAirId, setSiLinkedAirId] = useState<string | undefined>(undefined);
  const [siAirDew, setSiAirDew] = useState<number | undefined>(undefined);
  const [siAirMoisture, setSiAirMoisture] = useState<number | undefined>(undefined);
  const [siAirOil, setSiAirOil] = useState<number | undefined>(undefined);
  const [siItems, setSiItems] = useState<SelfInspectionItemResult[]>(() => buildInitialChecklistResults(airTests[0]));
  const [siRectificationNotes, setSiRectificationNotes] = useState('');
  const [siFieldPhotos, setSiFieldPhotos] = useState<StoredFileAttachment[]>([]);
  const [siSignedVoucher, setSiSignedVoucher] = useState<StoredFileAttachment | undefined>(undefined);

  // ==================== Modal 3: 年检必备资料维护/原件上传 ====================
  const [editingDossier, setEditingDossier] = useState<HyperbaricAnnualDossierItem | null>(null);
  const [dosStatus, setDosStatus] = useState<HyperbaricAnnualDossierItem['status']>('ready');
  const [dosDocNo, setDosDocNo] = useState('');
  const [dosExpiry, setDosExpiry] = useState('');
  const [dosArchiveRef, setDosArchiveRef] = useState('');
  const [dosNotes, setDosNotes] = useState('');
  const [dosAttachments, setDosAttachments] = useState<StoredFileAttachment[]>([]);

  // ==================== 聚合统计与派生指标 ====================
  const sortedAirTests = useMemo(
    () => [...airTests].sort((a, b) => b.testedAt.localeCompare(a.testedAt)),
    [airTests]
  );

  const latestAirTest = sortedAirTests[0] || null;
  const latestInspection = useMemo(
    () => [...selfInspections].sort((a, b) => b.inspectDate.localeCompare(a.inspectDate))[0] || null,
    [selfInspections]
  );

  const airVoucherArchivedCount = useMemo(
    () => airTests.filter((t) => Boolean(t.voucherDataUrl || t.fieldPhotoDataUrl)).length,
    [airTests]
  );

  const dossierMetrics = useMemo(() => {
    const total = annualDossier.length;
    const ready = annualDossier.filter((d) => d.status === 'ready').length;
    const expiring = annualDossier.filter((d) => d.status === 'expiring').length;
    const missing = annualDossier.filter((d) => d.status === 'missing').length;
    const pct = total > 0 ? Math.round((ready / total) * 100) : 0;
    return { total, ready, expiring, missing, pct };
  }, [annualDossier]);

  const viewportLifeInfo = useMemo(() => {
    const installMs = Date.parse(chamberProfile.viewportInstallDate);
    const yearsUsed = Number.isFinite(installMs)
      ? Math.max(0, (Date.now() - installMs) / (1000 * 60 * 60 * 24 * 365.25))
      : 0;
    const yearsRemain = Math.max(0, AIR_QUALITY_STANDARDS.maxViewportYears - yearsUsed);
    const cyclePct = Math.min(
      100,
      Math.round((chamberProfile.viewportAccumulatedCycles / AIR_QUALITY_STANDARDS.maxViewportCycles) * 100)
    );
    const isWarn = yearsRemain <= 1.5 || chamberProfile.viewportAccumulatedCycles >= 4200;
    return {
      yearsUsed: yearsUsed.toFixed(1),
      yearsRemain: yearsRemain.toFixed(1),
      cyclePct,
      isWarn
    };
  }, [chamberProfile.viewportInstallDate, chamberProfile.viewportAccumulatedCycles]);

  const annualInspectDue = useMemo(
    () => getDueStatus(chamberProfile.nextAnnualInspectDate, 45),
    [chamberProfile.nextAnnualInspectDate]
  );

  // Filtered lists
  const filteredAirTests = useMemo(() => {
    const q = keyword.trim().toLowerCase();
    return sortedAirTests.filter((rec) => {
      if (airStatusFilter === 'pass' && !rec.overallPass) return false;
      if (airStatusFilter === 'fail' && rec.overallPass) return false;
      if (airStatusFilter === 'with_voucher' && !rec.voucherDataUrl) return false;
      if (q) {
        const hay = `${rec.voucherCode} ${rec.samplePoint} ${rec.inspector} ${rec.reviewer} ${rec.moistureMethod} ${rec.oilMethod} ${rec.voucherRetainedLocation} ${rec.notes || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [sortedAirTests, airStatusFilter, keyword]);

  const filteredInspections = useMemo(() => {
    const q = keyword.trim().toLowerCase();
    const sorted = [...selfInspections].sort((a, b) => b.inspectDate.localeCompare(a.inspectDate));
    if (!q) return sorted;
    return sorted.filter((rec) =>
      `${rec.reportNo} ${rec.inspectionType} ${rec.inspectDate} ${rec.inspector} ${rec.reviewer} ${rec.overallConclusion} ${rec.rectificationNotes || ''}`
        .toLowerCase()
        .includes(q)
    );
  }, [selfInspections, keyword]);

  const filteredDossier = useMemo(() => {
    const q = keyword.trim().toLowerCase();
    return annualDossier.filter((item) => {
      if (dossierStatusFilter !== 'all' && item.status !== dossierStatusFilter) return false;
      if (q) {
        const hay = `${item.orderNo} ${item.title} ${item.category} ${item.regulationRef} ${item.docNo} ${item.physicalArchiveRef} ${item.notes || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [annualDossier, dossierStatusFilter, keyword]);

  // Live air quality preview judgment inside modal
  const liveAirEval = useMemo(() => {
    const dew = Number(aqDewPoint);
    const moist = Number(aqMoistureMg);
    const oil = Number(aqOilVapor);
    const p01 = Number(aqParticle01to05);
    const p05 = Number(aqParticle05to10);
    const p10 = Number(aqParticle10to50);
    const temp = Number(aqTempC);
    return evaluateAirQualityPass(dew, moist, oil, p01, p05, p10, temp);
  }, [aqDewPoint, aqMoistureMg, aqOilVapor, aqParticle01to05, aqParticle05to10, aqParticle10to50, aqTempC]);

  // ==================== Handlers: 压缩空气质量人工抄录 ====================
  const openCreateAirModal = () => {
    setEditingAirId(null);
    const d = new Date();
    const codeSuffix = `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}-${String(airTests.length + 1).padStart(2, '0')}`;
    setAqTestedAt(nowDateTimeInput());
    setAqVoucherCode(`KQPZ-${codeSuffix}`);
    setAqSamplePoint('医用氧舱无油空压储气罐出口总管（含全院压缩空气支路复核）');
    setAqDewPoint('-28.0');
    setAqMoistureMg('38.5');
    setAqTempC('21.4');
    setAqMoistureMethod('SUTO S600 压缩空气质量检测仪（人工抄录）');
    setAqOilVapor('0.03');
    setAqOilMethod('SUTO S600 光离子油雾传感器 + 德尔格检测盒复核');
    setAqParticle01to05('1240');
    setAqParticle05to10('68');
    setAqParticle10to50('4');
    setAqInspector(currentUserName);
    setAqReviewer('周敏');
    setAqArchiveBox('高压氧室资料柜 A-03 盒（压缩空气品质检测原件）');
    setAqNotes('');
    setAqFieldPhoto(null);
    setAqVoucherFile(null);
    setIsAirModalOpen(true);
  };

  const openEditAirModal = (rec: AirQualityManualTestRecord) => {
    setEditingAirId(rec.id);
    setAqTestedAt(rec.testedAt);
    setAqVoucherCode(rec.voucherCode);
    setAqSamplePoint(rec.samplePoint);
    setAqDewPoint(String(rec.dewPointC));
    setAqMoistureMg(String(rec.moistureMgM3));
    setAqTempC(String(rec.temperatureC));
    setAqMoistureMethod(rec.moistureMethod);
    setAqOilVapor(String(rec.oilVaporMgM3));
    setAqOilMethod(rec.oilMethod);
    setAqParticle01to05(String(rec.particle01to05));
    setAqParticle05to10(String(rec.particle05to10));
    setAqParticle10to50(String(rec.particle10to50));
    setAqInspector(rec.inspector);
    setAqReviewer(rec.reviewer);
    setAqArchiveBox(rec.voucherRetainedLocation);
    setAqNotes(rec.notes || '');
    setAqFieldPhoto(
      rec.fieldPhotoDataUrl
        ? { dataUrl: rec.fieldPhotoDataUrl, fileName: rec.fieldPhotoName || '现场检测照片.jpg' }
        : null
    );
    setAqVoucherFile(
      rec.voucherDataUrl
        ? {
            dataUrl: rec.voucherDataUrl,
            fileName: rec.voucherFileName || '原始检测单据.jpg',
            mimeType: rec.voucherMimeType || 'image/jpeg'
          }
        : null
    );
    setIsAirModalOpen(true);
  };

  const handleUploadFieldPhoto = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const res = await readVoucherOrPhotoFile(file, { maxWidth: 1200, quality: 0.78, allowPdf: false });
      setAqFieldPhoto({ dataUrl: res.dataUrl, fileName: res.fileName });
      onShowToast?.(`已录入现场检测照片：${res.fileName}`, 'success');
    } catch (err) {
      onShowToast?.(err instanceof Error ? err.message : '照片读取失败', 'error');
    }
  };

  const handleUploadVoucherFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const res = await readVoucherOrPhotoFile(file, { maxWidth: 1400, quality: 0.82, allowPdf: true });
      setAqVoucherFile(res);
      onShowToast?.(`已留存原始检测单据：${res.fileName}`, 'success');
    } catch (err) {
      onShowToast?.(err instanceof Error ? err.message : '原始单据读取失败', 'error');
    }
  };

  const handleSaveAirQualityTest = (e: React.FormEvent) => {
    e.preventDefault();
    const dewPointC = Number(aqDewPoint);
    const moistureMgM3 = Number(aqMoistureMg);
    const temperatureC = Number(aqTempC);
    const oilVaporMgM3 = Number(aqOilVapor);
    const particle01to05 = Number(aqParticle01to05);
    const particle05to10 = Number(aqParticle05to10);
    const particle10to50 = Number(aqParticle10to50);
    if (
      !Number.isFinite(dewPointC) ||
      !Number.isFinite(moistureMgM3) ||
      !Number.isFinite(temperatureC) ||
      !Number.isFinite(oilVaporMgM3) ||
      !Number.isFinite(particle01to05) ||
      !Number.isFinite(particle05to10) ||
      !Number.isFinite(particle10to50)
    ) {
      onShowToast?.('请准确填写含水量、温度、露点、油气及三档颗粒物数值', 'warning');
      return;
    }

    const { moisturePass, oilPass, particlePass, particleIsoClass, overallPass } = evaluateAirQualityPass(
      dewPointC,
      moistureMgM3,
      oilVaporMgM3,
      particle01to05,
      particle05to10,
      particle10to50,
      temperatureC
    );
    const record: AirQualityManualTestRecord = {
      id: editingAirId || `AQ-${Date.now().toString().slice(-8)}`,
      voucherCode: aqVoucherCode.trim() || `KQPZ-${todayISO().replace(/-/g, '')}`,
      testedAt: aqTestedAt.trim() || nowDateTimeInput(),
      samplePoint: aqSamplePoint.trim() || '医用氧舱压缩空气总管',
      dewPointC,
      moistureMgM3,
      temperatureC,
      moisturePass,
      moistureMethod: aqMoistureMethod.trim() || '压缩空气质量检测仪（人工抄录）',
      oilVaporMgM3,
      oilPass,
      oilMethod: aqOilMethod.trim() || '油雾传感器/检测盒',
      particle01to05: Math.max(0, Math.round(particle01to05)),
      particle05to10: Math.max(0, Math.round(particle05to10)),
      particle10to50: Math.max(0, Math.round(particle10to50)),
      particlePass,
      particleIsoClass,
      overallPass,
      inspector: aqInspector.trim() || currentUserName,
      reviewer: aqReviewer.trim() || '周敏',
      fieldPhotoDataUrl: aqFieldPhoto?.dataUrl,
      fieldPhotoName: aqFieldPhoto?.fileName,
      voucherDataUrl: aqVoucherFile?.dataUrl,
      voucherFileName: aqVoucherFile?.fileName,
      voucherMimeType: aqVoucherFile?.mimeType,
      voucherRetainedLocation: aqArchiveBox.trim() || '高压氧室资料柜 A-03 盒',
      notes: aqNotes.trim()
    };

    const nextList = editingAirId
      ? airTests.map((item) => (item.id === editingAirId ? record : item))
      : [record, ...airTests];

    const saved = saveAirQualityTests(nextList);
    if (!saved) {
      onShowToast?.('浏览器本地存储空间不足，请尝试上传更轻量的照片或清理旧附件', 'error');
      return;
    }
    setAirTests(nextList);

    // 同步刷新年检必备资料第 07 项（压缩空气品质检测原始单据）
    const nextDossier = annualDossier.map((d) =>
      d.autoLinkType === 'air_quality_vouchers'
        ? {
            ...d,
            status: overallPass ? ('ready' as const) : ('expiring' as const),
            docNo: `${record.voucherCode} 等 ${nextList.length} 份`,
            updatedBy: record.inspector,
            updatedAt: record.testedAt.slice(0, 10)
          }
        : d
    );
    setAnnualDossier(nextDossier);
    saveAnnualDossier(nextDossier);

    setIsAirModalOpen(false);
    onShowToast?.(
      overallPass
        ? `已保存抄录（含水 ${moistureMgM3} mg/Nm³ · 温度 ${temperatureC}℃ · 颗粒物 ${particleIsoClass}）并同步指挥大屏`
        : `已登记超标抄录记录（${record.voucherCode}），实时指挥大屏已同步触发告警`,
      overallPass ? 'success' : 'warning'
    );
  };

  const handleDeleteAirTest = (rec: AirQualityManualTestRecord) => {
    const nextList = airTests.filter((item) => item.id !== rec.id);
    setAirTests(nextList);
    saveAirQualityTests(nextList);
    onShowToast?.(`已删除检测记录 ${rec.voucherCode}`, 'info');
  };

  // ==================== Handlers: 医用氧舱定期自查巡检 ====================
  const openCreateSelfInspectionModal = () => {
    const latestAir = sortedAirTests[0] || null;
    setSiType('月度定期巡检');
    setSiDate(todayISO());
    setSiReportNo(`WL-YYYC-ZC-${todayISO().replace(/-/g, '').slice(0, 6)}-${String(selfInspections.length + 1).padStart(2, '0')}`);
    setSiInspector(currentUserName);
    setSiReviewer('周敏');
    setSiCycles(String(chamberProfile.viewportAccumulatedCycles));
    setSiGroundingOhm('2.1');
    setSiO2AlarmPct('23.0');
    setSiLinkedAirId(latestAir?.id);
    setSiAirDew(latestAir?.dewPointC);
    setSiAirMoisture(latestAir?.moistureMgM3);
    setSiAirOil(latestAir?.oilVaporMgM3);
    setSiItems(buildInitialChecklistResults(latestAir));
    setSiRectificationNotes('');
    setSiFieldPhotos([]);
    setSiSignedVoucher(undefined);
    setIsInspectModalOpen(true);
  };

  const handleSyncLatestAirToChecklist = () => {
    if (!latestAirTest) {
      onShowToast?.('暂无压缩空气水分/油气实测记录，请先录入手动检测数据', 'warning');
      return;
    }
    setSiLinkedAirId(latestAirTest.id);
    setSiAirDew(latestAirTest.dewPointC);
    setSiAirMoisture(latestAirTest.moistureMgM3);
    setSiAirOil(latestAirTest.oilVaporMgM3);
    setSiItems((prev) =>
      prev.map((item) => {
        if (item.itemId === 'HC-11') {
          return {
            ...item,
            result: latestAirTest.moisturePass ? 'pass' : 'rectify',
            measuredValue: `露点 ${latestAirTest.dewPointC}℃ / 含水 ${latestAirTest.moistureMgM3} mg/m³（单号 ${latestAirTest.voucherCode}）`
          };
        }
        if (item.itemId === 'HC-12') {
          return {
            ...item,
            result: latestAirTest.oilPass ? 'pass' : 'rectify',
            measuredValue: `油气 ${latestAirTest.oilVaporMgM3.toFixed(2)} mg/m³（单号 ${latestAirTest.voucherCode}）`
          };
        }
        return item;
      })
    );
    onShowToast?.(`已同步最新实测单据 ${latestAirTest.voucherCode} 至自查表第 3.2、3.3 项`, 'success');
  };

  const handleUpdateSiItem = (itemId: string, patch: Partial<SelfInspectionItemResult>) => {
    setSiItems((prev) => prev.map((it) => (it.itemId === itemId ? { ...it, ...patch } : it)));
  };

  const handleUploadInspectionPhoto = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const res = await readVoucherOrPhotoFile(file, { maxWidth: 1100, quality: 0.76, allowPdf: false });
      setSiFieldPhotos((prev) => [
        ...prev,
        {
          id: `PH-${Date.now()}`,
          fileName: res.fileName,
          mimeType: res.mimeType,
          dataUrl: res.dataUrl,
          uploadedAt: nowDateTimeInput(),
          uploadedBy: siInspector
        }
      ]);
    } catch (err) {
      onShowToast?.(err instanceof Error ? err.message : '巡检照片上传失败', 'error');
    }
  };

  const handleUploadSignedInspectionVoucher = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const res = await readVoucherOrPhotoFile(file, { maxWidth: 1400, quality: 0.8, allowPdf: true });
      setSiSignedVoucher({
        id: `SV-${Date.now()}`,
        fileName: res.fileName,
        mimeType: res.mimeType,
        dataUrl: res.dataUrl,
        uploadedAt: nowDateTimeInput(),
        uploadedBy: siInspector
      });
      onShowToast?.(`已附带签字版原始自查报告：${res.fileName}`, 'success');
    } catch (err) {
      onShowToast?.(err instanceof Error ? err.message : '自查报告原件读取失败', 'error');
    }
  };

  const handleSaveSelfInspection = (e: React.FormEvent) => {
    e.preventDefault();
    const passCount = siItems.filter((i) => i.result === 'pass').length;
    const rectifyCount = siItems.filter((i) => i.result === 'rectify').length;
    const naCount = siItems.filter((i) => i.result === 'na').length;
    const groundingOhm = Number(siGroundingOhm) || 2.1;
    const cycles = Number(siCycles) || chamberProfile.viewportAccumulatedCycles;
    const overallConclusion: HyperbaricSelfInspectionRecord['overallConclusion'] =
      rectifyCount === 0 && groundingOhm <= AIR_QUALITY_STANDARDS.maxStaticResistanceOhm ? '合格' : '限期整改';

    // 将静电接地实测值同步回第 4.2 项（如果用户未改写）
    const normalizedItems = siItems.map((it) => {
      if (it.itemId === 'HC-15' && (!it.measuredValue || it.measuredValue.includes('≤ 4.0Ω'))) {
        return {
          ...it,
          measuredValue: `实测 ${groundingOhm.toFixed(1)} Ω（标准 ≤4.0Ω）`,
          result: groundingOhm <= AIR_QUALITY_STANDARDS.maxStaticResistanceOhm ? it.result : ('rectify' as const)
        };
      }
      return it;
    });

    const record: HyperbaricSelfInspectionRecord = {
      id: `HCSI-${Date.now().toString().slice(-8)}`,
      reportNo: siReportNo.trim() || `WL-YYYC-ZC-${siDate.replace(/-/g, '')}`,
      inspectionType: siType,
      inspectDate: siDate,
      chamberName: chamberProfile.chamberName,
      inspector: siInspector.trim() || currentUserName,
      reviewer: siReviewer.trim() || '周敏',
      chamberCyclesAtInspect: cycles,
      staticResistanceOhm: groundingOhm,
      oxygenAlarmThresholdPct: Number(siO2AlarmPct) || 23.0,
      linkedAirTestId: siLinkedAirId,
      airDewPointC: siAirDew,
      airMoistureMgM3: siAirMoisture,
      airOilVaporMgM3: siAirOil,
      items: normalizedItems,
      passCount,
      rectifyCount,
      naCount,
      overallConclusion,
      rectificationNotes:
        siRectificationNotes.trim() ||
        (rectifyCount === 0
          ? '本周期医用氧舱自查20项全部符合要求，运行安全受控。'
          : `发现 ${rectifyCount} 项待整改项，已下发整改通知并跟踪闭环。`),
      fieldPhotos: siFieldPhotos,
      signedVoucher: siSignedVoucher,
      createdAt: nowDateTimeInput()
    };

    const nextInspections = [record, ...selfInspections];
    if (!saveSelfInspections(nextInspections)) {
      onShowToast?.('存储空间不足，请减少单次上传的大图数量', 'error');
      return;
    }
    setSelfInspections(nextInspections);

    // 同步更新氧舱累计加压次数档案
    if (cycles !== chamberProfile.viewportAccumulatedCycles) {
      const updatedProfile = { ...chamberProfile, viewportAccumulatedCycles: cycles };
      setChamberProfile(updatedProfile);
      saveChamberProfile(updatedProfile);
    }

    // 同步年检必备资料第 04 项（年度安全自查报告）
    const nextDossier = annualDossier.map((d) =>
      d.autoLinkType === 'self_inspection_reports'
        ? {
            ...d,
            status: overallConclusion === '合格' ? ('ready' as const) : ('expiring' as const),
            docNo: record.reportNo,
            updatedBy: record.inspector,
            updatedAt: record.inspectDate,
            attachments: siSignedVoucher ? [siSignedVoucher, ...d.attachments] : d.attachments
          }
        : d
    );
    setAnnualDossier(nextDossier);
    saveAnnualDossier(nextDossier);

    setIsInspectModalOpen(false);
    onShowToast?.(`已归档《医用氧舱自查报告》${record.reportNo}（结论：${overallConclusion}）`, overallConclusion === '合格' ? 'success' : 'warning');
  };

  // ==================== Handlers: 年检必备资料库 ====================
  const openEditDossierModal = (item: HyperbaricAnnualDossierItem) => {
    setEditingDossier(item);
    setDosStatus(item.status);
    setDosDocNo(item.docNo);
    setDosExpiry(item.expiryDate || '');
    setDosArchiveRef(item.physicalArchiveRef);
    setDosNotes(item.notes || '');
    setDosAttachments(item.attachments || []);
  };

  const handleUploadDossierAttachment = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const res = await readVoucherOrPhotoFile(file, { maxWidth: 1400, quality: 0.82, allowPdf: true });
      const att: StoredFileAttachment = {
        id: `ATT-${Date.now()}`,
        fileName: res.fileName,
        mimeType: res.mimeType,
        dataUrl: res.dataUrl,
        uploadedAt: nowDateTimeInput(),
        uploadedBy: currentUserName
      };
      setDosAttachments((prev) => [att, ...prev]);
      if (dosStatus === 'missing') setDosStatus('ready');
      onShowToast?.(`已添加资料原件：${res.fileName}`, 'success');
    } catch (err) {
      onShowToast?.(err instanceof Error ? err.message : '原件读取失败', 'error');
    }
  };

  const handleQuickUploadDossierFile = async (
    item: HyperbaricAnnualDossierItem,
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const res = await readVoucherOrPhotoFile(file, { maxWidth: 1400, quality: 0.82, allowPdf: true });
      const att: StoredFileAttachment = {
        id: `ATT-${Date.now()}`,
        fileName: res.fileName,
        mimeType: res.mimeType,
        dataUrl: res.dataUrl,
        uploadedAt: nowDateTimeInput(),
        uploadedBy: currentUserName
      };
      const next = annualDossier.map((d) =>
        d.id === item.id
          ? {
              ...d,
              status: d.status === 'missing' ? ('ready' as const) : d.status,
              updatedBy: currentUserName,
              updatedAt: todayISO(),
              attachments: [att, ...(d.attachments || [])]
            }
          : d
      );
      if (!saveAnnualDossier(next)) {
        onShowToast?.('浏览器存储空间已满，请压缩文件后重试', 'error');
        return;
      }
      setAnnualDossier(next);
      onShowToast?.(`已将「${res.fileName}」归档至【${item.orderNo}. ${item.title}】`, 'success');
    } catch (err) {
      onShowToast?.(err instanceof Error ? err.message : '原件上传失败', 'error');
    }
  };

  const handleSaveDossierModal = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingDossier) return;
    const next = annualDossier.map((d) =>
      d.id === editingDossier.id
        ? {
            ...d,
            status: dosStatus,
            docNo: dosDocNo.trim() || d.docNo,
            expiryDate: dosExpiry.trim() || undefined,
            physicalArchiveRef: dosArchiveRef.trim() || d.physicalArchiveRef,
            notes: dosNotes.trim(),
            attachments: dosAttachments,
            updatedBy: currentUserName,
            updatedAt: todayISO()
          }
        : d
    );
    if (!saveAnnualDossier(next)) {
      onShowToast?.('本地存储配额不足，请删除部分超大附件后保存', 'error');
      return;
    }
    setAnnualDossier(next);
    setEditingDossier(null);
    onShowToast?.(`已更新年检必备资料「${editingDossier.orderNo}. ${editingDossier.title}」`, 'success');
  };

  // ==================== CSV 迎检清单导出 ====================
  const handleExportCsv = () => {
    const dateTag = todayISO();
    if (subTab === 'air_quality') {
      exportRowsToCsv(
        `氧舱压缩空气质量人工抄录台账_${dateTag}.csv`,
        [
          '单据编号',
          '检测抄录时间',
          '采样点',
          '含水量(mg/Nm³/标准≤67)',
          '气体温度(℃)',
          '常压露点(℃/标准≤-20)',
          '水分判定',
          '颗粒物 0.1<d≤0.5(个/m³)',
          '颗粒物 0.5<d≤1.0(个/m³)',
          '颗粒物 1.0<d≤5.0(个/m³)',
          '颗粒物等级',
          '油气含量(mg/Nm³/标准≤0.10)',
          '油气判定',
          '综合结论',
          '抄录检测人',
          '复核人',
          '现场拍照',
          '原始电子单据',
          '纸质原件归档盒号',
          '备注'
        ],
        filteredAirTests.map((r) => [
          r.voucherCode,
          r.testedAt,
          r.samplePoint,
          r.moistureMgM3,
          r.temperatureC.toFixed(1),
          r.dewPointC,
          r.moisturePass ? '合格' : '超标',
          r.particle01to05,
          r.particle05to10,
          r.particle10to50,
          r.particleIsoClass,
          r.oilVaporMgM3.toFixed(2),
          r.oilPass ? '合格' : '超标',
          r.overallPass ? '合格' : '超标告警',
          r.inspector,
          r.reviewer,
          r.fieldPhotoDataUrl ? '已拍照录入' : '未补传',
          r.voucherDataUrl ? r.voucherFileName || '已存电子件' : '纸质留存',
          r.voucherRetainedLocation,
          r.notes || ''
        ])
      );
    } else if (subTab === 'self_inspection') {
      exportRowsToCsv(
        `医用氧舱定期自查巡检台账_${dateTag}.csv`,
        [
          '自查报告编号',
          '巡检类别',
          '巡检日期',
          '氧舱名称',
          '合格项',
          '待整改项',
          '不适用项',
          '累计加压次数',
          '静电接地电阻(Ω)',
          '关联空气露点(℃)',
          '关联空气油气(mg/m³)',
          '自查结论',
          '自查人',
          '复核人',
          '整改与说明'
        ],
        filteredInspections.map((r) => [
          r.reportNo,
          r.inspectionType,
          r.inspectDate,
          r.chamberName,
          r.passCount,
          r.rectifyCount,
          r.naCount,
          r.chamberCyclesAtInspect,
          r.staticResistanceOhm,
          r.airDewPointC ?? '-',
          r.airOilVaporMgM3 != null ? r.airOilVaporMgM3.toFixed(2) : '-',
          r.overallConclusion,
          r.inspector,
          r.reviewer,
          r.rectificationNotes || ''
        ])
      );
    } else {
      exportRowsToCsv(
        `医用氧舱年检必备资料清单_${dateTag}.csv`,
        ['序号', '年检必备资料名称', '资料分类', '法规标准依据', '准备状态', '证照/报告编号', '有效期至', '纸质原件存档位置', '电子扫描件数', '更新日期', '备注'],
        filteredDossier.map((d) => [
          d.orderNo,
          d.title,
          d.category,
          d.regulationRef,
          d.status === 'ready' ? '已齐全' : d.status === 'expiring' ? '临期预警' : '缺失待补',
          d.docNo,
          d.expiryDate || '长期有效',
          d.physicalArchiveRef,
          d.attachments.length,
          d.updatedAt,
          d.notes || ''
        ])
      );
    }
    onShowToast?.('已导出医用氧舱迎检台账 CSV', 'success');
  };

  return (
    <div className="flex-1 min-h-0 h-full w-full flex flex-col gap-3.5 overflow-hidden">
      {/* 1. 顶部医用氧舱专项概览与 5 列无嵌套 KPI 指标条 */}
      <div className="bg-[var(--app-surface)] rounded-2xl border border-[var(--app-border)] p-4 shrink-0 flex flex-col gap-3">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="flex items-center gap-2.5 flex-wrap">
              <h2 className="text-base font-semibold text-[var(--app-text)] tracking-tight">
                医用氧舱维护与压缩空气品质监测
              </h2>
              <span className="text-xs text-[var(--app-text-muted)]">
                TSG 24-2015 氧舱安全规程 · GB 50751 医用气体水分/油气标准 · 实时同步大屏监测区
              </span>
            </div>
            <p className="text-xs text-[var(--app-text-secondary)] mt-1">
              {chamberProfile.chamberName}（{chamberProfile.model} · 登记证 {chamberProfile.regCertNo} · {chamberProfile.location}）· 下次特检院年检：{chamberProfile.nextAnnualInspectDate}（{annualInspectDue.label}）
            </p>
          </div>

          <div className="flex items-center gap-2 shrink-0 flex-wrap">
            <button
              type="button"
              onClick={handleExportCsv}
              className="px-3 py-1.5 text-xs font-medium text-[var(--app-text)] border border-[var(--app-border)] rounded-lg hover:bg-[var(--app-surface-subtle)] cursor-pointer whitespace-nowrap shrink-0 flex items-center gap-1.5"
            >
              <Download className="w-3.5 h-3.5" />
              <span>导出台账</span>
            </button>
            <button
              type="button"
              onClick={openCreateSelfInspectionModal}
              className={`px-3 py-1.5 text-xs font-semibold rounded-lg cursor-pointer whitespace-nowrap shrink-0 flex items-center gap-1.5 ${
                subTab === 'self_inspection'
                  ? 'text-white bg-[var(--app-accent-solid)] hover:opacity-92'
                  : 'text-[var(--app-text)] border border-[var(--app-border)] hover:bg-[var(--app-surface-subtle)]'
              }`}
            >
              <ClipboardCheck className="w-3.5 h-3.5" />
              <span>新建氧舱自查巡检</span>
            </button>
            <button
              type="button"
              onClick={openCreateAirModal}
              className={`px-3.5 py-1.5 text-xs font-semibold rounded-lg cursor-pointer whitespace-nowrap shrink-0 flex items-center gap-1.5 ${
                subTab !== 'self_inspection'
                  ? 'text-white bg-[var(--app-accent-solid)] hover:opacity-92'
                  : 'text-[var(--app-text)] border border-[var(--app-border)] hover:bg-[var(--app-surface-subtle)]'
              }`}
            >
              <Camera className="w-3.5 h-3.5" />
              <span>人工抄录压缩空气检测</span>
            </button>
          </div>
        </div>

        {/* 5列无嵌套KPI统计条 */}
        <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 pt-2.5 border-t border-[var(--app-border-subtle)]">
          <div>
            <div className="text-xs text-[var(--app-text-muted)]">最近抄录含水量（设≤67）</div>
            <div className="flex items-baseline gap-1.5 mt-0.5 font-mono tabular-nums">
              <span
                className={`text-xl font-semibold ${
                  latestAirTest ? (latestAirTest.moisturePass ? 'text-emerald-600' : 'text-rose-600') : 'text-[var(--app-text-muted)]'
                }`}
              >
                {latestAirTest ? latestAirTest.moistureMgM3.toFixed(1) : '--'}
              </span>
              <span className="text-[11px] text-[var(--app-text-muted)]">
                mg/Nm³ · 温 {latestAirTest ? `${latestAirTest.temperatureC.toFixed(1)}℃` : '--'}
              </span>
            </div>
          </div>

          <div>
            <div className="text-xs text-[var(--app-text-muted)]">颗粒物三通道（个/m³）</div>
            <div className="flex items-baseline gap-1.5 mt-0.5 font-mono tabular-nums">
              <span
                className={`text-base font-semibold ${
                  latestAirTest ? (latestAirTest.particlePass ? 'text-emerald-600' : 'text-rose-600') : 'text-[var(--app-text-muted)]'
                }`}
              >
                {latestAirTest
                  ? `${latestAirTest.particle01to05.toLocaleString()} / ${latestAirTest.particle05to10} / ${latestAirTest.particle10to50}`
                  : '--'}
              </span>
              <span className="text-[11px] text-[var(--app-text-muted)] font-sans">
                {latestAirTest ? latestAirTest.particleIsoClass : '待抄录'}
              </span>
            </div>
          </div>

          <div>
            <div className="text-xs text-[var(--app-text-muted)]">最近定期自查巡检</div>
            <div className="flex items-baseline gap-1.5 mt-0.5 font-mono tabular-nums">
              <span
                className={`text-xl font-semibold ${
                  latestInspection?.overallConclusion === '合格' ? 'text-[var(--app-text)]' : 'text-amber-600'
                }`}
              >
                {latestInspection ? `${latestInspection.passCount}/${latestInspection.items.length}` : '--'}
              </span>
              <span className="text-[11px] text-[var(--app-text-muted)] font-sans">
                {latestInspection ? `${latestInspection.overallConclusion} · ${latestInspection.inspectDate.slice(5)}` : '暂无记录'}
              </span>
            </div>
          </div>

          <div>
            <div className="text-xs text-[var(--app-text-muted)]">有机玻璃观察窗寿命红线</div>
            <div className="flex items-baseline gap-1.5 mt-0.5 font-mono tabular-nums">
              <span className={`text-xl font-semibold ${viewportLifeInfo.isWarn ? 'text-amber-600' : 'text-[var(--app-text)]'}`}>
                {chamberProfile.viewportAccumulatedCycles.toLocaleString()}
              </span>
              <span className="text-[11px] text-[var(--app-text-muted)]">
                / 5,000次 · 余{viewportLifeInfo.yearsRemain}年
              </span>
            </div>
          </div>

          <div>
            <div className="text-xs text-[var(--app-text-muted)]">年检必备资料齐备率</div>
            <div className="flex items-baseline gap-1.5 mt-0.5 font-mono tabular-nums">
              <span
                className={`text-xl font-semibold ${
                  dossierMetrics.missing > 0
                    ? 'text-rose-600'
                    : dossierMetrics.expiring > 0
                      ? 'text-amber-600'
                      : 'text-emerald-600'
                }`}
              >
                {dossierMetrics.ready}/{dossierMetrics.total}
              </span>
              <span className="text-[11px] text-[var(--app-text-muted)] font-sans">
                项齐全{dossierMetrics.missing > 0 ? ` · ${dossierMetrics.missing}待补` : ''}
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* 2. 主内容卡片（3个业务子视图 + 搜索筛选栏） */}
      <div className="bg-[var(--app-surface)] rounded-2xl border border-[var(--app-border)] flex-1 min-h-0 flex flex-col overflow-hidden">
        {/* 子视图切换栏 + 搜索 */}
        <div className="px-4 py-3 border-b border-[var(--app-border-subtle)] flex flex-col md:flex-row md:items-center justify-between gap-2.5 shrink-0">
          <div className="flex items-center gap-1 p-1 bg-[var(--app-surface-subtle)] rounded-xl overflow-x-auto no-scrollbar">
            {[
              { key: 'air_quality' as const, label: `压缩空气水分/油气检测 (${airTests.length})` },
              { key: 'self_inspection' as const, label: `定期巡检 · 自查报告项 (${selfInspections.length})` },
              { key: 'annual_dossier' as const, label: `医用氧舱年检必备资料 (${dossierMetrics.ready}/${dossierMetrics.total})` }
            ].map((tab) => (
              <button
                key={tab.key}
                type="button"
                onClick={() => {
                  setSubTab(tab.key);
                  setKeyword('');
                }}
                className={`px-3 py-1.5 text-xs font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  subTab === tab.key
                    ? 'bg-[var(--app-surface)] text-[var(--app-text)] shadow-xs font-semibold'
                    : 'text-[var(--app-text-secondary)] hover:text-[var(--app-text)]'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-2 shrink-0 flex-wrap">
            {subTab === 'air_quality' && (
              <select
                value={airStatusFilter}
                onChange={(e) => setAirStatusFilter(e.target.value as any)}
                className="h-8 px-2.5 text-xs bg-[var(--app-surface-subtle)] border border-[var(--app-border)] rounded-lg text-[var(--app-text)] focus:outline-none"
              >
                <option value="all">全部检测记录</option>
                <option value="pass">仅看合格</option>
                <option value="fail">仅看超标告警</option>
                <option value="with_voucher">已传原始电子单据</option>
              </select>
            )}
            {subTab === 'annual_dossier' && (
              <select
                value={dossierStatusFilter}
                onChange={(e) => setDossierStatusFilter(e.target.value as any)}
                className="h-8 px-2.5 text-xs bg-[var(--app-surface-subtle)] border border-[var(--app-border)] rounded-lg text-[var(--app-text)] focus:outline-none"
              >
                <option value="all">全部 10 项必备资料</option>
                <option value="ready">已齐全 ({dossierMetrics.ready})</option>
                <option value="expiring">临期预警 ({dossierMetrics.expiring})</option>
                <option value="missing">缺失待补 ({dossierMetrics.missing})</option>
              </select>
            )}
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-[var(--app-text-muted)] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={keyword}
                onChange={(e) => setKeyword(e.target.value)}
                placeholder={
                  subTab === 'air_quality'
                    ? '搜索单据编号、采样点、检测人、档案盒...'
                    : subTab === 'self_inspection'
                      ? '搜索自查报告编号、巡检类别、巡检人...'
                      : '搜索必备资料名称、证号、法规依据...'
                }
                className="h-8 w-56 sm:w-64 pl-8 pr-3 text-xs bg-[var(--app-surface-subtle)] border border-[var(--app-border)] rounded-lg text-[var(--app-text)] placeholder:text-[var(--app-text-muted)] focus:outline-none focus:border-[var(--app-accent)]"
              />
            </div>
          </div>
        </div>

        {/* ==================== SUB-TAB 1: 压缩空气水分与油气手动检测（拍照+原始单据） ==================== */}
        {subTab === 'air_quality' && (
          <div className="flex-1 min-h-0 flex flex-col overflow-hidden">
            {/* 标准提示说明带 */}
            <div className="px-4 py-2 bg-[var(--app-surface-subtle)]/70 border-b border-[var(--app-border-subtle)] flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--app-text-secondary)] shrink-0">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="font-semibold text-[var(--app-text)]">检测合规基准（GB 50751 / ISO 8573-1）</span>
                <span className="text-[var(--app-text-muted)]">·</span>
                <span className="font-mono tabular-nums">含水量 ≤ 67 mg/Nm³（露点≤-20℃）</span>
                <span className="text-[var(--app-text-muted)]">·</span>
                <span className="font-mono tabular-nums">颗粒物 0.1&lt;d≤0.5 / 0.5&lt;d≤1.0 / 1.0&lt;d≤5.0</span>
                <span className="text-[var(--app-text-muted)]">·</span>
                <span className="font-mono tabular-nums">油气 ≤ 0.10 mg/Nm³</span>
              </div>
              <div className="text-[11px] text-[var(--app-text-muted)]">
                仪器人工抄录后保存将<strong className="text-[var(--app-text)] font-medium">实时同步至指挥大屏监测区</strong>（已留存电子原件 {airVoucherArchivedCount}/{airTests.length} 份）
              </div>
            </div>

            <div className="flex-1 min-h-0 overflow-auto">
              {filteredAirTests.length === 0 ? (
                <div className="h-full flex flex-col items-center justify-center py-16 text-center px-4">
                  <Camera className="w-8 h-8 text-[var(--app-text-muted)] mb-2" />
                  <p className="text-sm font-medium text-[var(--app-text)]">暂无符合条件的压缩空气品质抄录记录</p>
                  <p className="text-xs text-[var(--app-text-muted)] mt-1">
                    点击右上角「人工抄录压缩空气检测」录入仪器含水量、温度与颗粒物数值并留存原始检测单据。
                  </p>
                  <button
                    type="button"
                    onClick={openCreateAirModal}
                    className="mt-4 px-4 py-2 text-xs font-semibold text-white bg-[var(--app-accent-solid)] rounded-lg cursor-pointer"
                  >
                    录入首条抄录记录
                  </button>
                </div>
              ) : (
                <table className="w-full text-left border-collapse min-w-[1180px]">
                  <thead className="sticky top-0 z-10 bg-[var(--app-surface-subtle)] border-b border-[var(--app-border)] text-[11px] font-semibold text-[var(--app-text-muted)]">
                    <tr>
                      <th className="py-2.5 px-4">抄录时间 / 单据编号</th>
                      <th className="py-2.5 px-3">采样点与检测仪器</th>
                      <th className="py-2.5 px-3 text-right">含水量 (mg/Nm³) / 温度</th>
                      <th className="py-2.5 px-3 text-right">颗粒物 (0.1~0.5 / 0.5~1.0 / 1.0~5.0)</th>
                      <th className="py-2.5 px-3 text-right">油气 (mg/Nm³)</th>
                      <th className="py-2.5 px-3">现场拍照</th>
                      <th className="py-2.5 px-3">原始检测单据留存</th>
                      <th className="py-2.5 px-3">抄录 / 复核</th>
                      <th className="py-2.5 px-3">结论</th>
                      <th className="py-2.5 px-4 text-right">操作</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--app-border-subtle)] text-xs">
                    {filteredAirTests.map((rec) => (
                      <tr key={rec.id} className="hover:bg-[var(--app-surface-subtle)]/55 transition-colors">
                        <td className="py-3 px-4 align-top whitespace-nowrap">
                          <div className="font-mono font-semibold text-[var(--app-text)] tabular-nums">{rec.voucherCode}</div>
                          <div className="text-[11px] text-[var(--app-text-muted)] font-mono tabular-nums mt-0.5">
                            {rec.testedAt}
                          </div>
                        </td>
                        <td className="py-3 px-3 align-top max-w-[220px]">
                          <div className="font-medium text-[var(--app-text)] leading-snug">{rec.samplePoint}</div>
                          <div className="text-[11px] text-[var(--app-text-muted)] mt-0.5 truncate" title={`${rec.moistureMethod} / ${rec.oilMethod}`}>
                            {rec.moistureMethod}
                          </div>
                        </td>
                        <td className="py-3 px-3 align-top text-right font-mono tabular-nums whitespace-nowrap">
                          <div className={`font-semibold text-[13px] ${rec.moisturePass ? 'text-emerald-700' : 'text-rose-600'}`}>
                            {rec.moistureMgM3.toFixed(1)} mg/Nm³
                          </div>
                          <div className="text-[11px] text-[var(--app-text-muted)] mt-0.5">
                            温度 {rec.temperatureC.toFixed(1)}℃ · 露点 {rec.dewPointC.toFixed(1)}℃
                          </div>
                        </td>
                        <td className="py-3 px-3 align-top text-right font-mono tabular-nums whitespace-nowrap">
                          <div className={`font-semibold text-[12px] ${rec.particlePass ? 'text-[var(--app-text)]' : 'text-rose-600'}`}>
                            {rec.particle01to05.toLocaleString()} / {rec.particle05to10.toLocaleString()} / {rec.particle10to50.toLocaleString()}
                          </div>
                          <div className="text-[11px] text-[var(--app-text-muted)] mt-0.5">
                            个/m³ · <span className={rec.particlePass ? 'text-emerald-700 font-medium' : 'text-rose-600 font-semibold'}>{rec.particleIsoClass}</span>
                          </div>
                        </td>
                        <td className="py-3 px-3 align-top text-right font-mono tabular-nums whitespace-nowrap">
                          <div className={`font-semibold text-[13px] ${rec.oilPass ? 'text-emerald-700' : 'text-rose-600'}`}>
                            {rec.oilVaporMgM3.toFixed(2)}
                          </div>
                          <div className="text-[11px] text-[var(--app-text-muted)] mt-0.5">
                            限值 ≤0.10 · {rec.oilPass ? '达标' : '超标'}
                          </div>
                        </td>
                        <td className="py-3 px-3 align-top whitespace-nowrap">
                          {rec.fieldPhotoDataUrl ? (
                            <button
                              type="button"
                              onClick={() =>
                                setPreviewAsset({
                                  title: `现场检测照片 · ${rec.voucherCode}`,
                                  subtitle: `${rec.testedAt} · 检测人 ${rec.inspector} · 露点 ${rec.dewPointC}℃ / 油气 ${rec.oilVaporMgM3.toFixed(2)} mg/m³`,
                                  dataUrl: rec.fieldPhotoDataUrl!,
                                  mimeType: 'image/jpeg',
                                  fileName: rec.fieldPhotoName || `${rec.voucherCode}_现场照片.jpg`
                                })
                              }
                              className="group flex items-center gap-2 text-left cursor-pointer"
                            >
                              <img
                                src={rec.fieldPhotoDataUrl}
                                alt="现场检测照片"
                                className="w-10 h-10 rounded-lg object-cover border border-[var(--app-border)] shrink-0"
                              />
                              <span className="text-[11px] text-[var(--app-accent)] group-hover:underline">查看照片</span>
                            </button>
                          ) : (
                            <button
                              type="button"
                              onClick={() => openEditAirModal(rec)}
                              className="text-[11px] text-[var(--app-text-muted)] hover:text-[var(--app-accent)] flex items-center gap-1 cursor-pointer"
                            >
                              <Camera className="w-3.5 h-3.5" />
                              <span>补拍/补传</span>
                            </button>
                          )}
                        </td>
                        <td className="py-3 px-3 align-top max-w-[230px]">
                          {rec.voucherDataUrl ? (
                            <button
                              type="button"
                              onClick={() =>
                                setPreviewAsset({
                                  title: `原始检测单据 · ${rec.voucherCode}`,
                                  subtitle: `纸质原件归档：${rec.voucherRetainedLocation}`,
                                  dataUrl: rec.voucherDataUrl!,
                                  mimeType: rec.voucherMimeType || 'image/jpeg',
                                  fileName: rec.voucherFileName || `${rec.voucherCode}_原始单据`
                                })
                              }
                              className="text-xs font-medium text-[var(--app-accent)] hover:underline flex items-center gap-1 cursor-pointer"
                            >
                              <FileCheck2 className="w-3.5 h-3.5 shrink-0" />
                              <span className="truncate max-w-[170px]">{rec.voucherFileName || '查看电子原始单据'}</span>
                            </button>
                          ) : (
                            <button
                              type="button"
                              onClick={() => openEditAirModal(rec)}
                              className="text-[11px] text-amber-700 hover:underline flex items-center gap-1 cursor-pointer"
                            >
                              <Upload className="w-3.5 h-3.5 shrink-0" />
                              <span>上传原始单据扫描/照片</span>
                            </button>
                          )}
                          <div className="text-[11px] text-[var(--app-text-muted)] mt-0.5 truncate" title={rec.voucherRetainedLocation}>
                            纸质：{rec.voucherRetainedLocation}
                          </div>
                        </td>
                        <td className="py-3 px-3 align-top whitespace-nowrap text-[var(--app-text)]">
                          <div>{rec.inspector}</div>
                          <div className="text-[11px] text-[var(--app-text-muted)] mt-0.5">复核：{rec.reviewer}</div>
                        </td>
                        <td className="py-3 px-3 align-top whitespace-nowrap">
                          <span
                            className={`inline-flex items-center gap-1 text-xs font-semibold ${
                              rec.overallPass ? 'text-emerald-700' : 'text-rose-600'
                            }`}
                          >
                            {rec.overallPass ? <CheckCircle2 className="w-3.5 h-3.5" /> : <AlertTriangle className="w-3.5 h-3.5" />}
                            <span>{rec.overallPass ? '合格' : '超标告警'}</span>
                          </span>
                        </td>
                        <td className="py-3 px-4 align-top text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => openEditAirModal(rec)}
                              className="text-xs text-[var(--app-accent)] hover:underline cursor-pointer"
                            >
                              编辑/补传单据
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDeleteAirTest(rec)}
                              className="text-xs text-[var(--app-text-muted)] hover:text-rose-600 cursor-pointer"
                              title="删除此记录"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          </div>
        )}

        {/* ==================== SUB-TAB 2: 医用氧舱定期巡检（按自查报告项目） ==================== */}
        {subTab === 'self_inspection' && (
          <div className="flex-1 min-h-0 flex flex-col overflow-hidden">
            <div className="px-4 py-2 bg-[var(--app-surface-subtle)]/70 border-b border-[var(--app-border-subtle)] flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--app-text-secondary)] shrink-0">
              <span>
                严格对照《医用氧舱安全自查报告》5大章节 20 项标准设置（舱体承压 · 安全附件 · 供排气及空气品质 · 电气防静电 · 持证演练），自动关联水分/油气实测记录。
              </span>
              <span className="text-[11px] text-[var(--app-text-muted)]">点击任意巡检报告可查看全部 20 项明细并直接打印签章</span>
            </div>

            <div className="flex-1 min-h-0 overflow-auto">
              {filteredInspections.length === 0 ? (
                <div className="h-full flex flex-col items-center justify-center py-16 text-center px-4">
                  <ClipboardCheck className="w-8 h-8 text-[var(--app-text-muted)] mb-2" />
                  <p className="text-sm font-medium text-[var(--app-text)]">暂无氧舱定期自查巡检记录</p>
                  <button
                    type="button"
                    onClick={openCreateSelfInspectionModal}
                    className="mt-4 px-4 py-2 text-xs font-semibold text-white bg-[var(--app-accent-solid)] rounded-lg cursor-pointer"
                  >
                    发起首次自查巡检
                  </button>
                </div>
              ) : (
                <table className="w-full text-left border-collapse min-w-[980px]">
                  <thead className="sticky top-0 z-10 bg-[var(--app-surface-subtle)] border-b border-[var(--app-border)] text-[11px] font-semibold text-[var(--app-text-muted)]">
                    <tr>
                      <th className="py-2.5 px-4">自查报告编号 / 日期</th>
                      <th className="py-2.5 px-3">巡检类别</th>
                      <th className="py-2.5 px-3 text-right">20项自查结果</th>
                      <th className="py-2.5 px-3 text-right">关键实测参数</th>
                      <th className="py-2.5 px-3">关联空气水分/油气</th>
                      <th className="py-2.5 px-3">自查 / 复核</th>
                      <th className="py-2.5 px-3">签字原件 / 照片</th>
                      <th className="py-2.5 px-3">结论</th>
                      <th className="py-2.5 px-4 text-right">操作</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--app-border-subtle)] text-xs">
                    {filteredInspections.map((rec) => (
                      <tr key={rec.id} className="hover:bg-[var(--app-surface-subtle)]/55 transition-colors">
                        <td className="py-3 px-4 align-top whitespace-nowrap">
                          <div className="font-mono font-semibold text-[var(--app-text)]">{rec.reportNo}</div>
                          <div className="text-[11px] text-[var(--app-text-muted)] font-mono tabular-nums mt-0.5">
                            {rec.inspectDate}
                          </div>
                        </td>
                        <td className="py-3 px-3 align-top whitespace-nowrap">
                          <div className="font-medium text-[var(--app-text)]">{rec.inspectionType}</div>
                          <div className="text-[11px] text-[var(--app-text-muted)] mt-0.5 truncate max-w-[180px]" title={rec.rectificationNotes}>
                            {rec.rectificationNotes || '-'}
                          </div>
                        </td>
                        <td className="py-3 px-3 align-top text-right font-mono tabular-nums whitespace-nowrap">
                          <div className="font-semibold text-[var(--app-text)]">
                            合格 {rec.passCount} / {rec.items.length}
                          </div>
                          <div className={`text-[11px] mt-0.5 ${rec.rectifyCount > 0 ? 'text-rose-600 font-semibold' : 'text-[var(--app-text-muted)]'}`}>
                            待整改 {rec.rectifyCount} 项
                          </div>
                        </td>
                        <td className="py-3 px-3 align-top text-right font-mono tabular-nums whitespace-nowrap">
                          <div className="text-[var(--app-text)]">接地 {rec.staticResistanceOhm.toFixed(1)} Ω</div>
                          <div className="text-[11px] text-[var(--app-text-muted)] mt-0.5">
                            累计加压 {rec.chamberCyclesAtInspect.toLocaleString()} 次
                          </div>
                        </td>
                        <td className="py-3 px-3 align-top font-mono tabular-nums whitespace-nowrap">
                          {rec.airDewPointC != null && rec.airOilVaporMgM3 != null ? (
                            <>
                              <div className="text-[var(--app-text)]">露点 {rec.airDewPointC.toFixed(1)} ℃</div>
                              <div className="text-[11px] text-[var(--app-text-muted)] mt-0.5">
                                油气 {rec.airOilVaporMgM3.toFixed(2)} mg/m³
                              </div>
                            </>
                          ) : (
                            <span className="text-[11px] text-[var(--app-text-muted)]">未关联实测</span>
                          )}
                        </td>
                        <td className="py-3 px-3 align-top whitespace-nowrap">
                          <div className="text-[var(--app-text)]">{rec.inspector}</div>
                          <div className="text-[11px] text-[var(--app-text-muted)] mt-0.5">复核：{rec.reviewer}</div>
                        </td>
                        <td className="py-3 px-3 align-top whitespace-nowrap">
                          <div className="flex flex-col gap-1">
                            {rec.signedVoucher ? (
                              <button
                                type="button"
                                onClick={() =>
                                  setPreviewAsset({
                                    title: `签字版自查报告原件 · ${rec.reportNo}`,
                                    subtitle: `${rec.inspectDate} · ${rec.inspectionType}`,
                                    dataUrl: rec.signedVoucher!.dataUrl,
                                    mimeType: rec.signedVoucher!.mimeType,
                                    fileName: rec.signedVoucher!.fileName
                                  })
                                }
                                className="text-[11px] text-[var(--app-accent)] hover:underline flex items-center gap-1 cursor-pointer"
                              >
                                <FileCheck2 className="w-3.5 h-3.5" />
                                <span>查看签字原件</span>
                              </button>
                            ) : (
                              <span className="text-[11px] text-[var(--app-text-muted)]">可打印签章</span>
                            )}
                            {rec.fieldPhotos.length > 0 && (
                              <span className="text-[11px] text-[var(--app-text-secondary)]">
                                现场照片 {rec.fieldPhotos.length} 张
                              </span>
                            )}
                          </div>
                        </td>
                        <td className="py-3 px-3 align-top whitespace-nowrap">
                          <span
                            className={`inline-flex items-center gap-1 text-xs font-semibold ${
                              rec.overallConclusion === '合格' ? 'text-emerald-700' : 'text-amber-600'
                            }`}
                          >
                            {rec.overallConclusion === '合格' ? (
                              <CheckCircle2 className="w-3.5 h-3.5" />
                            ) : (
                              <AlertTriangle className="w-3.5 h-3.5" />
                            )}
                            <span>{rec.overallConclusion}</span>
                          </span>
                        </td>
                        <td className="py-3 px-4 align-top text-right whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => setViewInspectionDetail(rec)}
                            className="text-xs font-medium text-[var(--app-accent)] hover:underline cursor-pointer inline-flex items-center gap-1"
                          >
                            <Eye className="w-3.5 h-3.5" />
                            <span>查看/打印自查报告</span>
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          </div>
        )}

        {/* ==================== SUB-TAB 3: 医用氧舱年检必备资料库 ==================== */}
        {subTab === 'annual_dossier' && (
          <div className="flex-1 min-h-0 flex flex-col overflow-hidden">
            {/* 年检迎检准备度横幅 */}
            <div className="px-4 py-2.5 bg-[var(--app-surface-subtle)]/70 border-b border-[var(--app-border-subtle)] flex flex-col sm:flex-row sm:items-center justify-between gap-2 shrink-0">
              <div className="flex items-center gap-3 flex-wrap text-xs">
                <span className="font-semibold text-[var(--app-text)]">特检院年度定期检验迎检准备度</span>
                <div className="w-36 h-2 rounded-full bg-[var(--app-border)] overflow-hidden">
                  <div
                    className={`h-full rounded-full transition-all ${
                      dossierMetrics.missing > 0 ? 'bg-amber-500' : 'bg-emerald-500'
                    }`}
                    style={{ width: `${dossierMetrics.pct}%` }}
                  />
                </div>
                <span className="font-mono font-semibold tabular-nums text-[var(--app-text)]">
                  {dossierMetrics.pct}%（{dossierMetrics.ready}/{dossierMetrics.total} 项已齐全）
                </span>
                {dossierMetrics.expiring > 0 && (
                  <span className="text-amber-700 font-medium">临期预警 {dossierMetrics.expiring} 项</span>
                )}
                {dossierMetrics.missing > 0 && (
                  <span className="text-rose-600 font-semibold">缺失待补 {dossierMetrics.missing} 项</span>
                )}
              </div>
              <div className="text-[11px] text-[var(--app-text-muted)]">
                特检机构：{chamberProfile.inspectionAgency} · 下次年检：{chamberProfile.nextAnnualInspectDate}
              </div>
            </div>

            <div className="flex-1 min-h-0 overflow-auto">
              <table className="w-full text-left border-collapse min-w-[1040px]">
                <thead className="sticky top-0 z-10 bg-[var(--app-surface-subtle)] border-b border-[var(--app-border)] text-[11px] font-semibold text-[var(--app-text-muted)]">
                  <tr>
                    <th className="py-2.5 px-4 w-14">序号</th>
                    <th className="py-2.5 px-3">医用氧舱年检必备资料及审查要点</th>
                    <th className="py-2.5 px-3">法规标准依据</th>
                    <th className="py-2.5 px-3">证照/报告编号与效期</th>
                    <th className="py-2.5 px-3">纸质原件归档</th>
                    <th className="py-2.5 px-3">电子扫描原件</th>
                    <th className="py-2.5 px-3">状态</th>
                    <th className="py-2.5 px-4 text-right">操作</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--app-border-subtle)] text-xs">
                  {filteredDossier.map((item) => {
                    const due = item.expiryDate ? getDueStatus(item.expiryDate, 30) : null;
                    return (
                      <tr key={item.id} className="hover:bg-[var(--app-surface-subtle)]/55 transition-colors">
                        <td className="py-3 px-4 align-top font-mono font-semibold text-[var(--app-text-muted)]">
                          {item.orderNo}
                        </td>
                        <td className="py-3 px-3 align-top max-w-[330px]">
                          <div className="font-semibold text-[var(--app-text)] leading-snug">{item.title}</div>
                          <div className="text-[11px] text-[var(--app-text-muted)] mt-0.5 leading-relaxed">
                            {item.requirementDesc}
                          </div>
                          {item.autoLinkType === 'air_quality_vouchers' && (
                            <button
                              type="button"
                              onClick={() => setSubTab('air_quality')}
                              className="mt-1 text-[11px] font-medium text-[var(--app-accent)] hover:underline cursor-pointer"
                            >
                              联动查看 {airTests.length} 条水分/油气检测原件台账 →
                            </button>
                          )}
                          {item.autoLinkType === 'self_inspection_reports' && latestInspection && (
                            <button
                              type="button"
                              onClick={() => setViewInspectionDetail(latestInspection)}
                              className="mt-1 text-[11px] font-medium text-[var(--app-accent)] hover:underline cursor-pointer"
                            >
                              联动打印最新自查报告（{latestInspection.reportNo}）→
                            </button>
                          )}
                          {item.notes && (
                            <div className="text-[11px] text-[var(--app-text-secondary)] mt-1">
                              备注：{item.notes}
                            </div>
                          )}
                        </td>
                        <td className="py-3 px-3 align-top whitespace-nowrap">
                          <div className="text-[var(--app-text)]">{item.category}</div>
                          <div className="text-[11px] font-mono text-[var(--app-text-muted)] mt-0.5">{item.regulationRef}</div>
                        </td>
                        <td className="py-3 px-3 align-top max-w-[200px]">
                          <div className="font-mono text-[var(--app-text)] break-all">{item.docNo}</div>
                          {item.expiryDate ? (
                            <div
                              className={`text-[11px] font-mono tabular-nums mt-0.5 ${
                                due?.level === 'overdue'
                                  ? 'text-rose-600 font-semibold'
                                  : due?.level === 'due_soon'
                                    ? 'text-amber-700 font-semibold'
                                    : 'text-[var(--app-text-muted)]'
                              }`}
                            >
                              效期至 {item.expiryDate}（{due?.label}）
                            </div>
                          ) : (
                            <div className="text-[11px] text-[var(--app-text-muted)] mt-0.5">长期存档有效</div>
                          )}
                        </td>
                        <td className="py-3 px-3 align-top max-w-[160px]">
                          <div className="text-[var(--app-text)] flex items-start gap-1">
                            <FolderArchive className="w-3.5 h-3.5 text-[var(--app-text-muted)] shrink-0 mt-0.5" />
                            <span>{item.physicalArchiveRef}</span>
                          </div>
                          <div className="text-[11px] text-[var(--app-text-muted)] mt-0.5">
                            {item.updatedBy} · {item.updatedAt}
                          </div>
                        </td>
                        <td className="py-3 px-3 align-top">
                          <div className="flex flex-col gap-1">
                            {item.attachments.length > 0 ? (
                              item.attachments.map((att) => (
                                <button
                                  key={att.id}
                                  type="button"
                                  onClick={() =>
                                    setPreviewAsset({
                                      title: `${item.orderNo}. ${item.title}`,
                                      subtitle: `上传于 ${att.uploadedAt} · ${att.fileName}`,
                                      dataUrl: att.dataUrl,
                                      mimeType: att.mimeType,
                                      fileName: att.fileName
                                    })
                                  }
                                  className="text-[11px] text-[var(--app-accent)] hover:underline flex items-center gap-1 text-left cursor-pointer"
                                >
                                  <FileText className="w-3 h-3 shrink-0" />
                                  <span className="truncate max-w-[140px]">{att.fileName}</span>
                                </button>
                              ))
                            ) : (
                              <span className="text-[11px] text-[var(--app-text-muted)]">暂无电子扫描件</span>
                            )}
                            <label className="inline-flex items-center gap-1 text-[11px] font-medium text-[var(--app-text-secondary)] hover:text-[var(--app-accent)] cursor-pointer mt-0.5 w-fit">
                              <Upload className="w-3 h-3" />
                              <span>上传原件/拍照</span>
                              <input
                                type="file"
                                accept="image/*,application/pdf"
                                className="hidden"
                                onChange={(e) => void handleQuickUploadDossierFile(item, e)}
                              />
                            </label>
                          </div>
                        </td>
                        <td className="py-3 px-3 align-top whitespace-nowrap">
                          <span
                            className={`inline-flex items-center gap-1 text-xs font-semibold ${
                              item.status === 'ready'
                                ? 'text-emerald-700'
                                : item.status === 'expiring'
                                  ? 'text-amber-700'
                                  : 'text-rose-600'
                            }`}
                          >
                            {item.status === 'ready' ? (
                              <CheckCircle2 className="w-3.5 h-3.5" />
                            ) : (
                              <AlertTriangle className="w-3.5 h-3.5" />
                            )}
                            <span>
                              {item.status === 'ready' ? '已齐全' : item.status === 'expiring' ? '临期预警' : '缺失待补'}
                            </span>
                          </span>
                        </td>
                        <td className="py-3 px-4 align-top text-right whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => openEditDossierModal(item)}
                            className="text-xs font-medium text-[var(--app-accent)] hover:underline inline-flex items-center gap-1 cursor-pointer"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                            <span>维护档案</span>
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>

      {/* =====================================================================
          MODAL 1: 压缩空气水分与油气人工检测拍照录入 + 原始单据留存
      ===================================================================== */}
      {isAirModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-[2px] flex items-center justify-center p-4">
          <div className="bg-[var(--app-surface)] border border-[var(--app-border)] rounded-2xl w-full max-w-2xl max-h-[90vh] flex flex-col overflow-hidden shadow-2xl">
            <div className="px-5 py-4 border-b border-[var(--app-border-subtle)] flex items-center justify-between">
              <div>
                <h3 className="text-base font-semibold text-[var(--app-text)]">
                  {editingAirId ? '编辑/补传氧舱压缩空气质量抄录记录' : '人工抄录氧舱压缩空气质量检测数据'}
                </h3>
                <p className="text-xs text-[var(--app-text-muted)] mt-0.5">
                  请按压缩空气质量检测仪屏幕读数逐项抄录含水量、温度与三通道颗粒物；保存后实时同步指挥大屏。
                </p>
              </div>
              <button
                type="button"
                onClick={() => setIsAirModalOpen(false)}
                className="w-8 h-8 rounded-lg flex items-center justify-center text-[var(--app-text-muted)] hover:bg-[var(--app-surface-subtle)] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveAirQualityTest} className="flex-1 min-h-0 overflow-y-auto p-5 space-y-4">
              {/* 实测核心指标区 A：含水量、气体温度、露点与油气 */}
              <div className="p-3.5 rounded-xl bg-[var(--app-surface-subtle)] border border-[var(--app-border-subtle)] space-y-3">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-[var(--app-text)]">一、含水量、温度与油气抄录</span>
                  <span className="text-[11px] text-[var(--app-text-muted)] font-mono">GB 50751 / GB/T 12130</span>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-[var(--app-text)] mb-1">
                      含水量 (mg/Nm³) <span className="text-[11px] text-[var(--app-text-muted)]">≤67</span>
                    </label>
                    <input
                      type="number"
                      step="0.1"
                      min="0"
                      required
                      value={aqMoistureMg}
                      onChange={(e) => setAqMoistureMg(e.target.value)}
                      className="w-full h-9 px-3 text-sm font-mono tabular-nums bg-[var(--app-surface)] border border-[var(--app-border)] rounded-lg text-[var(--app-text)] focus:outline-none focus:border-[var(--app-accent)]"
                    />
                    <div className={`text-[11px] mt-1 font-medium ${Number(aqMoistureMg) <= AIR_QUALITY_STANDARDS.maxMoistureMgM3 ? 'text-emerald-700' : 'text-rose-600'}`}>
                      {Number(aqMoistureMg) <= AIR_QUALITY_STANDARDS.maxMoistureMgM3 ? '含水量达标' : '含水量超标'}
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-[var(--app-text)] mb-1">
                      气体温度 (℃) <span className="text-[11px] text-[var(--app-text-muted)]">5–40</span>
                    </label>
                    <input
                      type="number"
                      step="0.1"
                      required
                      value={aqTempC}
                      onChange={(e) => setAqTempC(e.target.value)}
                      className="w-full h-9 px-3 text-sm font-mono tabular-nums bg-[var(--app-surface)] border border-[var(--app-border)] rounded-lg text-[var(--app-text)] focus:outline-none focus:border-[var(--app-accent)]"
                    />
                    <div className={`text-[11px] mt-1 font-medium ${liveAirEval.tempPass ? 'text-emerald-700' : 'text-rose-600'}`}>
                      {liveAirEval.tempPass ? '温度正常' : '温度异常'}
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-[var(--app-text)] mb-1">
                      常压露点 (℃) <span className="text-[11px] text-[var(--app-text-muted)]">≤-20</span>
                    </label>
                    <input
                      type="number"
                      step="0.1"
                      required
                      value={aqDewPoint}
                      onChange={(e) => setAqDewPoint(e.target.value)}
                      className="w-full h-9 px-3 text-sm font-mono tabular-nums bg-[var(--app-surface)] border border-[var(--app-border)] rounded-lg text-[var(--app-text)] focus:outline-none focus:border-[var(--app-accent)]"
                    />
                    <div className={`text-[11px] mt-1 font-medium ${Number(aqDewPoint) <= AIR_QUALITY_STANDARDS.maxDewPointC ? 'text-emerald-700' : 'text-rose-600'}`}>
                      {Number(aqDewPoint) <= AIR_QUALITY_STANDARDS.maxDewPointC ? '露点达标' : '露点偏高'}
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-[var(--app-text)] mb-1">
                      油气含量 (mg/Nm³) <span className="text-[11px] text-[var(--app-text-muted)]">≤0.10</span>
                    </label>
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      required
                      value={aqOilVapor}
                      onChange={(e) => setAqOilVapor(e.target.value)}
                      className="w-full h-9 px-3 text-sm font-mono tabular-nums bg-[var(--app-surface)] border border-[var(--app-border)] rounded-lg text-[var(--app-text)] focus:outline-none focus:border-[var(--app-accent)]"
                    />
                    <div className={`text-[11px] mt-1 font-medium ${liveAirEval.oilPass ? 'text-emerald-700' : 'text-rose-600'}`}>
                      {liveAirEval.oilPass ? '油气达标' : '油气超标'}
                    </div>
                  </div>
                </div>

                {/* 实测核心指标区 B：颗粒物三通道抄录 */}
                <div className="pt-3 border-t border-[var(--app-border-subtle)] space-y-2">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-semibold text-[var(--app-text)]">二、颗粒物粒径分级抄录 (个/m³)</span>
                    <span className={`text-[11px] font-semibold ${liveAirEval.particlePass ? 'text-emerald-700' : 'text-rose-600'}`}>
                      实时评级：{liveAirEval.particleIsoClass}（ISO 8573-1）
                    </span>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div>
                      <label className="block text-xs font-medium text-[var(--app-text)] mb-1 font-mono">
                        0.1&lt;d≤0.5 μm <span className="text-[11px] text-[var(--app-text-muted)] font-sans">2级≤40万</span>
                      </label>
                      <input
                        type="number"
                        step="1"
                        min="0"
                        required
                        value={aqParticle01to05}
                        onChange={(e) => setAqParticle01to05(e.target.value)}
                        className="w-full h-9 px-3 text-sm font-mono tabular-nums bg-[var(--app-surface)] border border-[var(--app-border)] rounded-lg text-[var(--app-text)] focus:outline-none focus:border-[var(--app-accent)]"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-[var(--app-text)] mb-1 font-mono">
                        0.5&lt;d≤1.0 μm <span className="text-[11px] text-[var(--app-text-muted)] font-sans">2级≤6000</span>
                      </label>
                      <input
                        type="number"
                        step="1"
                        min="0"
                        required
                        value={aqParticle05to10}
                        onChange={(e) => setAqParticle05to10(e.target.value)}
                        className="w-full h-9 px-3 text-sm font-mono tabular-nums bg-[var(--app-surface)] border border-[var(--app-border)] rounded-lg text-[var(--app-text)] focus:outline-none focus:border-[var(--app-accent)]"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-[var(--app-text)] mb-1 font-mono">
                        1.0&lt;d≤5.0 μm <span className="text-[11px] text-[var(--app-text-muted)] font-sans">2级≤100</span>
                      </label>
                      <input
                        type="number"
                        step="1"
                        min="0"
                        required
                        value={aqParticle10to50}
                        onChange={(e) => setAqParticle10to50(e.target.value)}
                        className="w-full h-9 px-3 text-sm font-mono tabular-nums bg-[var(--app-surface)] border border-[var(--app-border)] rounded-lg text-[var(--app-text)] focus:outline-none focus:border-[var(--app-accent)]"
                      />
                    </div>
                  </div>
                </div>
              </div>

              {/* 拍照录入 + 原始检测单据上传区 */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                {/* 1. 现场检测拍照 */}
                <div className="rounded-xl border border-dashed border-[var(--app-border)] p-3.5 flex flex-col justify-between gap-2.5 bg-[var(--app-surface)]">
                  <div>
                    <div className="text-xs font-semibold text-[var(--app-text)] flex items-center gap-1.5">
                      <Camera className="w-4 h-4 text-[var(--app-accent)]" />
                      <span>1. 现场检测拍照录入</span>
                    </div>
                    <p className="text-[11px] text-[var(--app-text-muted)] mt-0.5">
                      拍摄检测管显色刻度或便携露点仪读数屏幕（支持手机直接调用相机）。
                    </p>
                  </div>

                  {aqFieldPhoto ? (
                    <div className="relative rounded-lg overflow-hidden border border-[var(--app-border)] bg-slate-50">
                      <img src={aqFieldPhoto.dataUrl} alt="现场检测照片预览" className="w-full h-32 object-cover" />
                      <div className="px-2 py-1.5 flex items-center justify-between text-[11px] bg-[var(--app-surface)] border-t border-[var(--app-border-subtle)]">
                        <span className="truncate text-[var(--app-text-secondary)]">{aqFieldPhoto.fileName}</span>
                        <button
                          type="button"
                          onClick={() => setAqFieldPhoto(null)}
                          className="text-rose-600 hover:underline shrink-0 ml-2 cursor-pointer"
                        >
                          移除
                        </button>
                      </div>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => fieldPhotoInputRef.current?.click()}
                      className="h-24 rounded-lg bg-[var(--app-surface-subtle)] hover:bg-[var(--app-surface-hover)] border border-[var(--app-border-subtle)] flex flex-col items-center justify-center gap-1 text-xs text-[var(--app-text-secondary)] cursor-pointer transition-colors"
                    >
                      <ImageIcon className="w-5 h-5 text-[var(--app-text-muted)]" />
                      <span>点击拍照 / 选择现场照片</span>
                    </button>
                  )}
                  <input
                    ref={fieldPhotoInputRef}
                    type="file"
                    accept="image/*"
                    capture="environment"
                    className="hidden"
                    onChange={(e) => void handleUploadFieldPhoto(e)}
                  />
                </div>

                {/* 2. 原始检测单据保留 */}
                <div className="rounded-xl border border-dashed border-[var(--app-border)] p-3.5 flex flex-col justify-between gap-2.5 bg-[var(--app-surface)]">
                  <div>
                    <div className="text-xs font-semibold text-[var(--app-text)] flex items-center gap-1.5">
                      <FileCheck2 className="w-4 h-4 text-emerald-600" />
                      <span>2. 保留原始检测单据（图片/PDF）</span>
                    </div>
                    <p className="text-[11px] text-[var(--app-text-muted)] mt-0.5">
                      上传纸质原始检测单、签字记录表或第三方检验单扫描件长期留档备查。
                    </p>
                  </div>

                  {aqVoucherFile ? (
                    <div className="rounded-lg overflow-hidden border border-[var(--app-border)] bg-slate-50">
                      {aqVoucherFile.mimeType === 'application/pdf' ? (
                        <div className="h-32 flex flex-col items-center justify-center gap-1.5 text-xs text-[var(--app-text)] bg-emerald-50/50">
                          <FileText className="w-7 h-7 text-emerald-600" />
                          <span className="font-medium px-2 text-center truncate max-w-full">{aqVoucherFile.fileName}</span>
                          <span className="text-[11px] text-[var(--app-text-muted)]">PDF 原始单据已就绪</span>
                        </div>
                      ) : (
                        <img src={aqVoucherFile.dataUrl} alt="原始检测单据预览" className="w-full h-32 object-cover" />
                      )}
                      <div className="px-2 py-1.5 flex items-center justify-between text-[11px] bg-[var(--app-surface)] border-t border-[var(--app-border-subtle)]">
                        <span className="truncate text-[var(--app-text-secondary)]">{aqVoucherFile.fileName}</span>
                        <button
                          type="button"
                          onClick={() => setAqVoucherFile(null)}
                          className="text-rose-600 hover:underline shrink-0 ml-2 cursor-pointer"
                        >
                          移除
                        </button>
                      </div>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => voucherFileInputRef.current?.click()}
                      className="h-24 rounded-lg bg-[var(--app-surface-subtle)] hover:bg-[var(--app-surface-hover)] border border-[var(--app-border-subtle)] flex flex-col items-center justify-center gap-1 text-xs text-[var(--app-text-secondary)] cursor-pointer transition-colors"
                    >
                      <Upload className="w-5 h-5 text-[var(--app-text-muted)]" />
                      <span>点击上传原始检测单据（照片/PDF）</span>
                    </button>
                  )}
                  <input
                    ref={voucherFileInputRef}
                    type="file"
                    accept="image/*,application/pdf"
                    className="hidden"
                    onChange={(e) => void handleUploadVoucherFile(e)}
                  />
                </div>
              </div>

              {/* 基本信息与纸质原件归档位置 */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-[var(--app-text)] mb-1">原始单据编号</label>
                  <input
                    type="text"
                    required
                    value={aqVoucherCode}
                    onChange={(e) => setAqVoucherCode(e.target.value)}
                    className="w-full h-9 px-3 text-xs font-mono bg-[var(--app-surface)] border border-[var(--app-border)] rounded-lg text-[var(--app-text)]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[var(--app-text)] mb-1">检测时间</label>
                  <input
                    type="text"
                    required
                    value={aqTestedAt}
                    onChange={(e) => setAqTestedAt(e.target.value)}
                    placeholder="YYYY-MM-DD HH:mm"
                    className="w-full h-9 px-3 text-xs font-mono bg-[var(--app-surface)] border border-[var(--app-border)] rounded-lg text-[var(--app-text)]"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-[var(--app-text)] mb-1">检测采样点 / 关联管网</label>
                  <input
                    type="text"
                    required
                    value={aqSamplePoint}
                    onChange={(e) => setAqSamplePoint(e.target.value)}
                    className="w-full h-9 px-3 text-xs bg-[var(--app-surface)] border border-[var(--app-border)] rounded-lg text-[var(--app-text)]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[var(--app-text)] mb-1">水分检测仪器 / 检测管</label>
                  <input
                    type="text"
                    value={aqMoistureMethod}
                    onChange={(e) => setAqMoistureMethod(e.target.value)}
                    className="w-full h-9 px-3 text-xs bg-[var(--app-surface)] border border-[var(--app-border)] rounded-lg text-[var(--app-text)]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[var(--app-text)] mb-1">油气检测盒 / 检测管</label>
                  <input
                    type="text"
                    value={aqOilMethod}
                    onChange={(e) => setAqOilMethod(e.target.value)}
                    className="w-full h-9 px-3 text-xs bg-[var(--app-surface)] border border-[var(--app-border)] rounded-lg text-[var(--app-text)]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[var(--app-text)] mb-1">现场检测人</label>
                  <input
                    type="text"
                    required
                    value={aqInspector}
                    onChange={(e) => setAqInspector(e.target.value)}
                    className="w-full h-9 px-3 text-xs bg-[var(--app-surface)] border border-[var(--app-border)] rounded-lg text-[var(--app-text)]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[var(--app-text)] mb-1">复核人</label>
                  <input
                    type="text"
                    required
                    value={aqReviewer}
                    onChange={(e) => setAqReviewer(e.target.value)}
                    className="w-full h-9 px-3 text-xs bg-[var(--app-surface)] border border-[var(--app-border)] rounded-lg text-[var(--app-text)]"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-[var(--app-text)] mb-1">纸质原始检测单据存放位置 / 档案盒号</label>
                  <input
                    type="text"
                    required
                    value={aqArchiveBox}
                    onChange={(e) => setAqArchiveBox(e.target.value)}
                    placeholder="如：高压氧室资料柜 A-03 盒"
                    className="w-full h-9 px-3 text-xs bg-[var(--app-surface)] border border-[var(--app-border)] rounded-lg text-[var(--app-text)]"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-[var(--app-text)] mb-1">异常处置与检测说明</label>
                  <textarea
                    rows={2}
                    value={aqNotes}
                    onChange={(e) => setAqNotes(e.target.value)}
                    placeholder="可记录冷干机露点、三级过滤器滤芯压差、储气罐排水排油情况..."
                    className="w-full px-3 py-2 text-xs bg-[var(--app-surface)] border border-[var(--app-border)] rounded-lg text-[var(--app-text)]"
                  />
                </div>
              </div>

              <div className="pt-3 border-t border-[var(--app-border-subtle)] flex items-center justify-between gap-3">
                <span className={`text-xs font-semibold ${liveAirEval.overallPass ? 'text-emerald-700' : 'text-rose-600'}`}>
                  自动判定：{liveAirEval.overallPass ? '水分与油气均合格（保存后自动同步大屏）' : '存在超标指标（将同步大屏告警）'}
                </span>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => setIsAirModalOpen(false)}
                    className="px-4 py-2 text-xs font-medium text-[var(--app-text-secondary)] border border-[var(--app-border)] rounded-lg cursor-pointer"
                  >
                    取消
                  </button>
                  <button
                    type="submit"
                    className="px-4 py-2 text-xs font-semibold text-white bg-[var(--app-accent-solid)] rounded-lg hover:opacity-92 cursor-pointer"
                  >
                    保存并同步大屏
                  </button>
                </div>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* =====================================================================
          MODAL 2: 新建医用氧舱定期自查巡检（完整 5 章节 20 项自查报告）
      ===================================================================== */}
      {isInspectModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-[2px] flex items-center justify-center p-4">
          <div className="bg-[var(--app-surface)] border border-[var(--app-border)] rounded-2xl w-full max-w-4xl max-h-[92vh] flex flex-col overflow-hidden shadow-2xl">
            <div className="px-5 py-4 border-b border-[var(--app-border-subtle)] flex items-center justify-between gap-3">
              <div>
                <h3 className="text-base font-semibold text-[var(--app-text)]">
                  医用氧舱定期巡检（按《医用氧舱安全自查报告》标准项目）
                </h3>
                <p className="text-xs text-[var(--app-text-muted)] mt-0.5">
                  逐项填报 5 大章节 20 项法定自查内容，支持一键引用最新空气水分/油气实测数据并上传签字版原始自查单。
                </p>
              </div>
              <button
                type="button"
                onClick={() => setIsInspectModalOpen(false)}
                className="w-8 h-8 rounded-lg flex items-center justify-center text-[var(--app-text-muted)] hover:bg-[var(--app-surface-subtle)] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveSelfInspection} className="flex-1 min-h-0 overflow-y-auto p-5 space-y-5">
              {/* 表头基础参数 */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 p-3.5 rounded-xl bg-[var(--app-surface-subtle)] border border-[var(--app-border-subtle)]">
                <div>
                  <label className="block text-[11px] font-medium text-[var(--app-text-muted)] mb-1">巡检/自查类别</label>
                  <select
                    value={siType}
                    onChange={(e) => setSiType(e.target.value as HyperbaricSelfInspectionRecord['inspectionType'])}
                    className="w-full h-8 px-2.5 text-xs bg-[var(--app-surface)] border border-[var(--app-border)] rounded-lg text-[var(--app-text)]"
                  >
                    <option value="月度定期巡检">月度定期巡检</option>
                    <option value="季度自查">季度自查</option>
                    <option value="年度安全自查报告">年度安全自查报告</option>
                    <option value="特检院迎检前专项自查">特检院迎检前专项自查</option>
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-[var(--app-text-muted)] mb-1">自查报告编号</label>
                  <input
                    type="text"
                    required
                    value={siReportNo}
                    onChange={(e) => setSiReportNo(e.target.value)}
                    className="w-full h-8 px-2.5 text-xs font-mono bg-[var(--app-surface)] border border-[var(--app-border)] rounded-lg text-[var(--app-text)]"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-[var(--app-text-muted)] mb-1">巡检日期</label>
                  <input
                    type="date"
                    required
                    value={siDate}
                    onChange={(e) => setSiDate(e.target.value)}
                    className="w-full h-8 px-2.5 text-xs font-mono bg-[var(--app-surface)] border border-[var(--app-border)] rounded-lg text-[var(--app-text)]"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-[var(--app-text-muted)] mb-1">巡检人 / 复核人</label>
                  <div className="grid grid-cols-2 gap-1.5">
                    <input
                      type="text"
                      required
                      value={siInspector}
                      onChange={(e) => setSiInspector(e.target.value)}
                      placeholder="巡检人"
                      className="h-8 px-2 text-xs bg-[var(--app-surface)] border border-[var(--app-border)] rounded-lg text-[var(--app-text)]"
                    />
                    <input
                      type="text"
                      required
                      value={siReviewer}
                      onChange={(e) => setSiReviewer(e.target.value)}
                      placeholder="复核人"
                      className="h-8 px-2 text-xs bg-[var(--app-surface)] border border-[var(--app-border)] rounded-lg text-[var(--app-text)]"
                    />
                  </div>
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-[var(--app-text-muted)] mb-1">累计加压次数 (≤5000)</label>
                  <input
                    type="number"
                    min="0"
                    value={siCycles}
                    onChange={(e) => setSiCycles(e.target.value)}
                    className="w-full h-8 px-2.5 text-xs font-mono tabular-nums bg-[var(--app-surface)] border border-[var(--app-border)] rounded-lg text-[var(--app-text)]"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-[var(--app-text-muted)] mb-1">防静电接地电阻 (Ω, ≤4.0)</label>
                  <input
                    type="number"
                    step="0.1"
                    min="0"
                    value={siGroundingOhm}
                    onChange={(e) => setSiGroundingOhm(e.target.value)}
                    className="w-full h-8 px-2.5 text-xs font-mono tabular-nums bg-[var(--app-surface)] border border-[var(--app-border)] rounded-lg text-[var(--app-text)]"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-[var(--app-text-muted)] mb-1">高氧报警阈值 (%)</label>
                  <input
                    type="number"
                    step="0.1"
                    value={siO2AlarmPct}
                    onChange={(e) => setSiO2AlarmPct(e.target.value)}
                    className="w-full h-8 px-2.5 text-xs font-mono tabular-nums bg-[var(--app-surface)] border border-[var(--app-border)] rounded-lg text-[var(--app-text)]"
                  />
                </div>
                <div className="flex items-end">
                  <button
                    type="button"
                    onClick={handleSyncLatestAirToChecklist}
                    className="w-full h-8 px-2.5 text-xs font-medium text-[var(--app-accent)] bg-[var(--app-surface)] border border-[var(--app-border)] rounded-lg hover:bg-[var(--app-surface-hover)] flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    <span>同步最新水分/油气</span>
                  </button>
                </div>
              </div>

              {/* 5大章节 20项自查明细 */}
              <div className="space-y-4">
                {SELF_INSPECT_SECTIONS.map((sec) => {
                  const secItems = siItems.filter((it) => it.category === sec.key);
                  return (
                    <div key={sec.key} className="border border-[var(--app-border)] rounded-xl overflow-hidden">
                      <div className="px-3.5 py-2 bg-[var(--app-surface-subtle)] border-b border-[var(--app-border-subtle)] flex items-center justify-between">
                        <span className="text-xs font-semibold text-[var(--app-text)]">{sec.title}</span>
                        <span className="text-[11px] font-mono tabular-nums text-[var(--app-text-muted)]">
                          合格 {secItems.filter((i) => i.result === 'pass').length}/{secItems.length}
                        </span>
                      </div>
                      <div className="divide-y divide-[var(--app-border-subtle)]">
                        {secItems.map((it) => (
                          <div key={it.itemId} className="px-3.5 py-2.5 flex flex-col lg:flex-row lg:items-center gap-2.5">
                            <div className="flex-1 min-w-0">
                              <div className="text-xs font-medium text-[var(--app-text)]">
                                <span className="font-mono text-[var(--app-text-muted)] mr-1.5">{it.code}</span>
                                {it.title}
                              </div>
                              <div className="text-[11px] text-[var(--app-text-muted)] mt-0.5 leading-snug">
                                {it.requirement}
                              </div>
                            </div>
                            <div className="flex items-center gap-2 shrink-0 flex-wrap">
                              <input
                                type="text"
                                value={it.measuredValue || ''}
                                onChange={(e) => handleUpdateSiItem(it.itemId, { measuredValue: e.target.value })}
                                placeholder="实测数据/现场情况"
                                className="h-7 w-48 sm:w-56 px-2 text-[11px] bg-[var(--app-surface)] border border-[var(--app-border)] rounded-md text-[var(--app-text)]"
                              />
                              <div className="inline-flex rounded-md border border-[var(--app-border)] overflow-hidden text-[11px]">
                                {(
                                  [
                                    { v: 'pass', l: '合格' },
                                    { v: 'rectify', l: '待整改' },
                                    { v: 'na', l: '不适用' }
                                  ] as const
                                ).map((opt) => (
                                  <button
                                    key={opt.v}
                                    type="button"
                                    onClick={() => handleUpdateSiItem(it.itemId, { result: opt.v })}
                                    className={`px-2 py-1 font-medium cursor-pointer transition-colors ${
                                      it.result === opt.v
                                        ? opt.v === 'pass'
                                          ? 'bg-emerald-600 text-white'
                                          : opt.v === 'rectify'
                                            ? 'bg-rose-600 text-white'
                                            : 'bg-slate-600 text-white'
                                        : 'bg-[var(--app-surface)] text-[var(--app-text-secondary)] hover:bg-[var(--app-surface-subtle)]'
                                    }`}
                                  >
                                    {opt.l}
                                  </button>
                                ))}
                              </div>
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* 整改说明 + 巡检照片/签字版原件留存 */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-[var(--app-text)] mb-1">自查综述与隐患整改措施</label>
                  <textarea
                    rows={2}
                    value={siRectificationNotes}
                    onChange={(e) => setSiRectificationNotes(e.target.value)}
                    placeholder="填写本周期自查综述、存在隐患的整改期限及责任人..."
                    className="w-full px-3 py-2 text-xs bg-[var(--app-surface)] border border-[var(--app-border)] rounded-lg text-[var(--app-text)]"
                  />
                </div>

                <div className="p-3 rounded-xl border border-[var(--app-border)] flex flex-col gap-2">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-[var(--app-text)]">现场巡检拍照（{siFieldPhotos.length} 张）</span>
                    <label className="text-xs font-medium text-[var(--app-accent)] hover:underline cursor-pointer flex items-center gap-1">
                      <Camera className="w-3.5 h-3.5" />
                      <span>拍照/添加</span>
                      <input type="file" accept="image/*" capture="environment" className="hidden" onChange={(e) => void handleUploadInspectionPhoto(e)} />
                    </label>
                  </div>
                  {siFieldPhotos.length > 0 ? (
                    <div className="flex flex-wrap gap-2">
                      {siFieldPhotos.map((ph) => (
                        <div key={ph.id} className="relative w-14 h-14 rounded-lg overflow-hidden border border-[var(--app-border)]">
                          <img src={ph.dataUrl} alt={ph.fileName} className="w-full h-full object-cover" />
                          <button
                            type="button"
                            onClick={() => setSiFieldPhotos((prev) => prev.filter((p) => p.id !== ph.id))}
                            className="absolute top-0.5 right-0.5 w-4 h-4 rounded-full bg-black/65 text-white flex items-center justify-center cursor-pointer"
                          >
                            <X className="w-2.5 h-2.5" />
                          </button>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <span className="text-[11px] text-[var(--app-text-muted)]">可拍摄观察窗、安全阀铅封、储气罐排污等巡检现场。</span>
                  )}
                </div>

                <div className="p-3 rounded-xl border border-[var(--app-border)] flex flex-col gap-2">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-[var(--app-text)]">签字版原始自查报告（图/PDF）</span>
                    <label className="text-xs font-medium text-[var(--app-accent)] hover:underline cursor-pointer flex items-center gap-1">
                      <Upload className="w-3.5 h-3.5" />
                      <span>上传原件</span>
                      <input type="file" accept="image/*,application/pdf" className="hidden" onChange={(e) => void handleUploadSignedInspectionVoucher(e)} />
                    </label>
                  </div>
                  {siSignedVoucher ? (
                    <div className="flex items-center justify-between text-xs text-emerald-700 bg-emerald-50/60 px-2.5 py-1.5 rounded-lg">
                      <span className="truncate">{siSignedVoucher.fileName}</span>
                      <button
                        type="button"
                        onClick={() => setSiSignedVoucher(undefined)}
                        className="text-rose-600 ml-2 shrink-0 cursor-pointer"
                      >
                        移除
                      </button>
                    </div>
                  ) : (
                    <span className="text-[11px] text-[var(--app-text-muted)]">上传纸质签字盖章的自查报告照片或 PDF，自动归档至年检资料库。</span>
                  )}
                </div>
              </div>

              <div className="pt-3 border-t border-[var(--app-border-subtle)] flex items-center justify-between gap-3">
                <div className="text-xs font-mono tabular-nums text-[var(--app-text-secondary)]">
                  合计：合格 <strong className="text-emerald-700">{siItems.filter((i) => i.result === 'pass').length}</strong> · 待整改{' '}
                  <strong className="text-rose-600">{siItems.filter((i) => i.result === 'rectify').length}</strong> · 不适用{' '}
                  <strong>{siItems.filter((i) => i.result === 'na').length}</strong>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => setIsInspectModalOpen(false)}
                    className="px-4 py-2 text-xs font-medium text-[var(--app-text-secondary)] border border-[var(--app-border)] rounded-lg cursor-pointer"
                  >
                    取消
                  </button>
                  <button
                    type="submit"
                    className="px-4 py-2 text-xs font-semibold text-white bg-[var(--app-accent-solid)] rounded-lg hover:opacity-92 cursor-pointer"
                  >
                    提交自查巡检报告
                  </button>
                </div>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* =====================================================================
          MODAL 3: 《医用氧舱安全自查报告》完整预览与打印弹窗
      ===================================================================== */}
      {viewInspectionDetail && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-[2px] flex items-center justify-center p-4">
          <div className="bg-[var(--app-surface)] border border-[var(--app-border)] rounded-2xl w-full max-w-4xl max-h-[92vh] flex flex-col overflow-hidden shadow-2xl">
            <div className="px-5 py-3.5 border-b border-[var(--app-border-subtle)] flex items-center justify-between print:hidden">
              <div>
                <h3 className="text-base font-semibold text-[var(--app-text)]">
                  医用氧舱定期安全自查报告（{viewInspectionDetail.reportNo}）
                </h3>
                <p className="text-xs text-[var(--app-text-muted)]">
                  {viewInspectionDetail.inspectionType} · 自查日期：{viewInspectionDetail.inspectDate} · 结论：{viewInspectionDetail.overallConclusion}
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="px-3 py-1.5 text-xs font-semibold text-white bg-[var(--app-accent-solid)] rounded-lg flex items-center gap-1.5 cursor-pointer"
                >
                  <Printer className="w-3.5 h-3.5" />
                  <span>打印自查报告</span>
                </button>
                <button
                  type="button"
                  onClick={() => setViewInspectionDetail(null)}
                  className="w-8 h-8 rounded-lg flex items-center justify-center text-[var(--app-text-muted)] hover:bg-[var(--app-surface-subtle)] cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            <div className="flex-1 min-h-0 overflow-y-auto p-6 space-y-4 text-xs">
              <div className="text-center border-b border-[var(--app-border)] pb-3">
                <div className="text-lg font-bold text-[var(--app-text)]">
                  五莲县人民医院《医用氧舱定期安全自查报告》
                </div>
                <div className="text-xs text-[var(--app-text-muted)] mt-1 font-mono">
                  报告编号：{viewInspectionDetail.reportNo} · 登记证号：{chamberProfile.regCertNo} · 设备代码：{chamberProfile.registrationCode}
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 p-3 rounded-xl bg-[var(--app-surface-subtle)] border border-[var(--app-border-subtle)]">
                <div>
                  <span className="text-[var(--app-text-muted)]">设备名称：</span>
                  <span className="font-medium text-[var(--app-text)]">{viewInspectionDetail.chamberName}</span>
                </div>
                <div>
                  <span className="text-[var(--app-text-muted)]">自查日期：</span>
                  <span className="font-mono text-[var(--app-text)]">{viewInspectionDetail.inspectDate}</span>
                </div>
                <div>
                  <span className="text-[var(--app-text-muted)]">累计加压次数：</span>
                  <span className="font-mono font-semibold text-[var(--app-text)]">{viewInspectionDetail.chamberCyclesAtInspect} 次</span>
                </div>
                <div>
                  <span className="text-[var(--app-text-muted)]">防静电接地：</span>
                  <span className="font-mono font-semibold text-[var(--app-text)]">{viewInspectionDetail.staticResistanceOhm.toFixed(1)} Ω</span>
                </div>
              </div>

              <table className="w-full border border-[var(--app-border)] border-collapse text-xs">
                <thead>
                  <tr className="bg-[var(--app-surface-subtle)] text-[11px] font-semibold text-[var(--app-text-muted)]">
                    <th className="border border-[var(--app-border)] py-2 px-2.5 w-14 text-center">编号</th>
                    <th className="border border-[var(--app-border)] py-2 px-2.5 text-left">自查项目及安全技术要求</th>
                    <th className="border border-[var(--app-border)] py-2 px-2.5 text-left w-56">实测值 / 现场检查情况</th>
                    <th className="border border-[var(--app-border)] py-2 px-2.5 text-center w-20">判定</th>
                  </tr>
                </thead>
                <tbody>
                  {viewInspectionDetail.items.map((it) => (
                    <tr key={it.itemId}>
                      <td className="border border-[var(--app-border)] py-2 px-2.5 text-center font-mono">{it.code}</td>
                      <td className="border border-[var(--app-border)] py-2 px-2.5">
                        <div className="font-medium text-[var(--app-text)]">{it.title}</div>
                        <div className="text-[11px] text-[var(--app-text-muted)]">{it.requirement}</div>
                      </td>
                      <td className="border border-[var(--app-border)] py-2 px-2.5 font-mono text-[11px] text-[var(--app-text)]">
                        {it.measuredValue || '-'}
                      </td>
                      <td className="border border-[var(--app-border)] py-2 px-2.5 text-center font-semibold">
                        <span
                          className={
                            it.result === 'pass'
                              ? 'text-emerald-700'
                              : it.result === 'rectify'
                                ? 'text-rose-600'
                                : 'text-[var(--app-text-muted)]'
                          }
                        >
                          {it.result === 'pass' ? '合格' : it.result === 'rectify' ? '待整改' : '不适用'}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>

              <div className="p-3.5 rounded-xl border border-[var(--app-border)] space-y-2">
                <div className="font-semibold text-[var(--app-text)]">
                  综合自查结论：{viewInspectionDetail.overallConclusion}（合格 {viewInspectionDetail.passCount} 项，待整改 {viewInspectionDetail.rectifyCount} 项）
                </div>
                <div className="text-[var(--app-text-secondary)]">
                  综述与整改说明：{viewInspectionDetail.rectificationNotes || '无'}
                </div>
                <div className="pt-3 mt-2 border-t border-[var(--app-border-subtle)] grid grid-cols-3 gap-4 text-[var(--app-text)]">
                  <div>自查维护员签字：{viewInspectionDetail.inspector}</div>
                  <div>操舱负责人复核：{viewInspectionDetail.reviewer}</div>
                  <div>医学工程处/院方盖章：______________</div>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* =====================================================================
          MODAL 4: 年检必备资料维护与原件上传弹窗
      ===================================================================== */}
      {editingDossier && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-[2px] flex items-center justify-center p-4">
          <div className="bg-[var(--app-surface)] border border-[var(--app-border)] rounded-2xl w-full max-w-xl max-h-[90vh] flex flex-col overflow-hidden shadow-2xl">
            <div className="px-5 py-4 border-b border-[var(--app-border-subtle)] flex items-center justify-between">
              <div>
                <h3 className="text-base font-semibold text-[var(--app-text)]">
                  {editingDossier.orderNo}. {editingDossier.title}
                </h3>
                <p className="text-xs text-[var(--app-text-muted)] mt-0.5">{editingDossier.regulationRef}</p>
              </div>
              <button
                type="button"
                onClick={() => setEditingDossier(null)}
                className="w-8 h-8 rounded-lg flex items-center justify-center text-[var(--app-text-muted)] hover:bg-[var(--app-surface-subtle)] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveDossierModal} className="flex-1 min-h-0 overflow-y-auto p-5 space-y-4">
              <div className="text-xs text-[var(--app-text-secondary)] bg-[var(--app-surface-subtle)] p-3 rounded-xl border border-[var(--app-border-subtle)]">
                审查要点：{editingDossier.requirementDesc}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-[var(--app-text)] mb-1">准备状态</label>
                  <select
                    value={dosStatus}
                    onChange={(e) => setDosStatus(e.target.value as HyperbaricAnnualDossierItem['status'])}
                    className="w-full h-9 px-3 text-xs bg-[var(--app-surface)] border border-[var(--app-border)] rounded-lg text-[var(--app-text)]"
                  >
                    <option value="ready">已齐全（迎检就绪）</option>
                    <option value="expiring">临期预警（需复检/换证）</option>
                    <option value="missing">缺失待补（迎检阻断）</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-[var(--app-text)] mb-1">有效期至（长期有效可留空）</label>
                  <input
                    type="date"
                    value={dosExpiry}
                    onChange={(e) => setDosExpiry(e.target.value)}
                    className="w-full h-9 px-3 text-xs font-mono bg-[var(--app-surface)] border border-[var(--app-border)] rounded-lg text-[var(--app-text)]"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-[var(--app-text)] mb-1">证照 / 检验报告编号</label>
                  <input
                    type="text"
                    value={dosDocNo}
                    onChange={(e) => setDosDocNo(e.target.value)}
                    className="w-full h-9 px-3 text-xs font-mono bg-[var(--app-surface)] border border-[var(--app-border)] rounded-lg text-[var(--app-text)]"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-[var(--app-text)] mb-1">纸质原件存放盒号 / 档案位置</label>
                  <input
                    type="text"
                    value={dosArchiveRef}
                    onChange={(e) => setDosArchiveRef(e.target.value)}
                    className="w-full h-9 px-3 text-xs bg-[var(--app-surface)] border border-[var(--app-border)] rounded-lg text-[var(--app-text)]"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-[var(--app-text)] mb-1">迎检备注</label>
                  <textarea
                    rows={2}
                    value={dosNotes}
                    onChange={(e) => setDosNotes(e.target.value)}
                    className="w-full px-3 py-2 text-xs bg-[var(--app-surface)] border border-[var(--app-border)] rounded-lg text-[var(--app-text)]"
                  />
                </div>
              </div>

              {/* 电子扫描件列表 + 上传 */}
              <div className="p-3.5 rounded-xl border border-dashed border-[var(--app-border)] space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-[var(--app-text)]">
                    电子原始扫描件 / 拍照留痕（{dosAttachments.length} 份）
                  </span>
                  <label className="px-2.5 py-1 text-xs font-medium text-white bg-[var(--app-accent-solid)] rounded-lg cursor-pointer inline-flex items-center gap-1">
                    <Plus className="w-3.5 h-3.5" />
                    <span>添加原件（图/PDF）</span>
                    <input type="file" accept="image/*,application/pdf" className="hidden" onChange={(e) => void handleUploadDossierAttachment(e)} />
                  </label>
                </div>
                {dosAttachments.length === 0 ? (
                  <p className="text-[11px] text-[var(--app-text-muted)]">尚未上传电子扫描件，可拍照或上传 PDF 原件留档备检。</p>
                ) : (
                  <div className="space-y-1.5">
                    {dosAttachments.map((att) => (
                      <div
                        key={att.id}
                        className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-[var(--app-surface-subtle)] text-xs"
                      >
                        <button
                          type="button"
                          onClick={() =>
                            setPreviewAsset({
                              title: `${editingDossier.orderNo}. ${editingDossier.title}`,
                              subtitle: `${att.uploadedAt} · ${att.fileName}`,
                              dataUrl: att.dataUrl,
                              mimeType: att.mimeType,
                              fileName: att.fileName
                            })
                          }
                          className="text-[var(--app-accent)] hover:underline truncate text-left cursor-pointer"
                        >
                          {att.fileName}
                        </button>
                        <button
                          type="button"
                          onClick={() => setDosAttachments((prev) => prev.filter((a) => a.id !== att.id))}
                          className="text-[11px] text-rose-600 hover:underline shrink-0 cursor-pointer"
                        >
                          移除
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="pt-3 border-t border-[var(--app-border-subtle)] flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setEditingDossier(null)}
                  className="px-4 py-2 text-xs font-medium text-[var(--app-text-secondary)] border border-[var(--app-border)] rounded-lg cursor-pointer"
                >
                  取消
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 text-xs font-semibold text-white bg-[var(--app-accent-solid)] rounded-lg hover:opacity-92 cursor-pointer"
                >
                  保存资料档案
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* =====================================================================
          MODAL 5: 现场检测照片与原始检测单据（图片/PDF）高清预览弹窗
      ===================================================================== */}
      {previewAsset && (
        <div className="fixed inset-0 z-[60] bg-slate-950/75 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-[var(--app-surface)] border border-[var(--app-border)] rounded-2xl w-full max-w-4xl max-h-[92vh] flex flex-col overflow-hidden shadow-2xl">
            <div className="px-5 py-3.5 border-b border-[var(--app-border-subtle)] flex items-center justify-between gap-3">
              <div className="min-w-0">
                <div className="text-sm font-semibold text-[var(--app-text)] truncate">{previewAsset.title}</div>
                {previewAsset.subtitle && (
                  <div className="text-xs text-[var(--app-text-muted)] truncate mt-0.5">{previewAsset.subtitle}</div>
                )}
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <a
                  href={previewAsset.dataUrl}
                  download={previewAsset.fileName}
                  className="px-3 py-1.5 text-xs font-medium text-[var(--app-text)] border border-[var(--app-border)] rounded-lg hover:bg-[var(--app-surface-subtle)] flex items-center gap-1.5"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>下载原件</span>
                </a>
                <button
                  type="button"
                  onClick={() => setPreviewAsset(null)}
                  className="w-8 h-8 rounded-lg flex items-center justify-center text-[var(--app-text-muted)] hover:bg-[var(--app-surface-subtle)] cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            <div className="flex-1 min-h-0 bg-slate-900/95 flex items-center justify-center overflow-auto p-4">
              {previewAsset.mimeType === 'application/pdf' ? (
                <iframe
                  src={previewAsset.dataUrl}
                  title={previewAsset.title}
                  className="w-full h-[72vh] rounded-lg bg-white"
                />
              ) : (
                <img
                  src={previewAsset.dataUrl}
                  alt={previewAsset.title}
                  className="max-w-full max-h-[76vh] object-contain rounded-lg"
                />
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default HyperbaricChamberView;
