import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ScanText,
  Sparkles,
  CheckCircle2,
  AlertTriangle,
  AlertCircle,
  Save,
  ArrowDownToLine,
  RotateCcw,
  Tag,
  Loader2,
  Circle
} from 'lucide-react';
import type {
  DepartmentMaster,
  MedicalEquipment,
  NmpaCategoryMasterItem
} from '../../types';
import {
  DEFAULT_NMPA_CATEGORY_MASTER,
  matchEquipmentToNmpaCategory
} from '../../utils/nmpaCategoryData';
import type {
  NameplateFieldConfidence,
  NameplateIntakeResponse,
  PendingVisualBindingPhoto
} from '../../types/visualRecognitionTypes';
import {
  VisualPhotoCaptureZone,
  type CapturedPhotoItem
} from './VisualPhotoCaptureZone';

export interface NameplateApplyPayload {
  equipmentPatch: Partial<MedicalEquipment>;
  bindingPhotos: PendingVisualBindingPhoto[];
  profilePatch?: {
    instrumentType?: string;
    scopeAngle?: string;
    colorRing?: string;
    distinctiveFeatures?: string[];
    nameplateSummary?: string;
  };
}

interface NameplateVisualIntakePanelProps {
  departments: DepartmentMaster[];
  categoryMaster?: NmpaCategoryMasterItem[];
  mode: 'standalone' | 'prefill_modal' | 'sidebar_assist';
  title?: string;
  onPrefillApply?: (payload: NameplateApplyPayload) => void;
  onCreateEquipmentWithVisuals?: (payload: NameplateApplyPayload) => Promise<void>;
  onInspectExistingEquipment?: (equipmentId: string) => void;
  onResetVisuals?: () => void;
}

const CONFIDENCE_TEXT: Record<NameplateFieldConfidence, { label: string; cls: string }> = {
  high: { label: '清晰', cls: 'text-emerald-700 dark:text-emerald-400' },
  medium: { label: '建议复核', cls: 'text-amber-700 dark:text-amber-400' },
  low: { label: '需补录', cls: 'text-rose-600 dark:text-rose-400' }
};

const OPTICAL_PRESETS = [
  { label: '绿0°', ring: '绿色色环', angle: '0°', dot: 'bg-emerald-500' },
  { label: '红12°', ring: '红色色环', angle: '12°', dot: 'bg-rose-500' },
  { label: '蓝30°', ring: '蓝色色环', angle: '30°', dot: 'bg-blue-500' },
  { label: '黄45°', ring: '黄色色环', angle: '45°', dot: 'bg-amber-400' },
  { label: '橙70°', ring: '橙色色环', angle: '70°', dot: 'bg-orange-500' }
];

export const NameplateVisualIntakePanel: React.FC<NameplateVisualIntakePanelProps> = ({
  departments,
  categoryMaster,
  mode,
  title,
  onPrefillApply,
  onCreateEquipmentWithVisuals,
  onInspectExistingEquipment,
  onResetVisuals
}) => {
  const [nameplatePhotos, setNameplatePhotos] = useState<CapturedPhotoItem[]>([]);
  const [exteriorPhotos, setExteriorPhotos] = useState<CapturedPhotoItem[]>([]);

  const [parsing, setParsing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [parsedResult, setParsedResult] = useState<NameplateIntakeResponse | null>(null);
  const [parseSteps, setParseSteps] = useState<
    Array<{
      id: 'upload' | 'validate' | 'vision' | 'apply';
      label: string;
      detail?: string;
      status: 'pending' | 'active' | 'done' | 'error';
    }>
  >([]);
  const [parseElapsedMs, setParseElapsedMs] = useState(0);
  const parseAbortRef = useRef<AbortController | null>(null);
  const parseTickerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  useEffect(() => {
    return () => {
      parseAbortRef.current?.abort();
      if (parseTickerRef.current) {
        clearInterval(parseTickerRef.current);
        parseTickerRef.current = null;
      }
    };
  }, []);

  // Editable review form state (always visible in standalone mode!)
  const [name, setName] = useState('');
  const [model, setModel] = useState('');
  const [sn, setSn] = useState('');
  const [manufacturer, setManufacturer] = useState('');
  const [registrationNo, setRegistrationNo] = useState('');
  const [manufactureDate, setManufactureDate] = useState('');
  const [enableDate, setEnableDate] = useState(new Date().toISOString().split('T')[0]);
  const [department, setDepartment] = useState(departments[0]?.name || '急诊科');
  const [purchasePrice, setPurchasePrice] = useState('0');
  const [usageLocation, setUsageLocation] = useState('');
  const [scopeAngle, setScopeAngle] = useState('');
  const [colorRing, setColorRing] = useState('');
  const [visualSummary, setVisualSummary] = useState('');

  const [submitting, setSubmitting] = useState(false);
  const [submitNotice, setSubmitNotice] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const activeCategoryMaster = useMemo(
    () => (categoryMaster && categoryMaster.length > 0 ? categoryMaster : DEFAULT_NMPA_CATEGORY_MASTER),
    [categoryMaster]
  );

  const liveMatchedNmpa = useMemo(() => {
    if (!name.trim()) return null;
    return matchEquipmentToNmpaCategory(name.trim(), model.trim(), activeCategoryMaster).matchedItem;
  }, [name, model, activeCategoryMaster]);

  const buildPayloadFromData = (params: {
    nameVal: string;
    modelVal: string;
    snVal: string;
    manufacturerVal: string;
    registrationNoVal: string;
    manufactureDateVal: string;
    enableDateVal: string;
    departmentVal?: string;
    usageLocationVal?: string;
    purchasePriceVal?: string;
    scopeAngleVal: string;
    colorRingVal: string;
    visualSummaryVal: string;
    resultObj: NameplateIntakeResponse | null;
  }): NameplateApplyPayload => {
    const bindingPhotos: PendingVisualBindingPhoto[] = [
      ...exteriorPhotos.map((p, idx) => ({
        angle: p.angle || 'exterior',
        imageDataUrl: p.dataUrl,
        caption: idx === 0 ? '视觉建档绑定整机外观照' : '视觉建档绑定细节外观照',
        isPrimary: idx === 0
      })),
      ...nameplatePhotos.map((p, idx) => ({
        angle: 'nameplate' as const,
        imageDataUrl: p.dataUrl,
        caption: idx === 0 ? '视觉建档绑定原厂铭牌特写' : `设备铭牌补充照 #${idx + 1}`,
        isPrimary: exteriorPhotos.length === 0 && idx === 0
      }))
    ];

    const primaryImageUrl = exteriorPhotos[0]?.dataUrl || nameplatePhotos[0]?.dataUrl;
    const cleanName = params.nameVal.trim();
    const cleanModel = params.modelVal.trim();
    const matchedNmpa = cleanName
      ? matchEquipmentToNmpaCategory(cleanName, cleanModel, activeCategoryMaster).matchedItem
      : null;

    const equipmentPatch: Partial<MedicalEquipment> = {
      ...(cleanName ? { name: cleanName } : {}),
      ...(cleanModel ? { model: cleanModel } : {}),
      ...(params.snVal.trim() ? { sn: params.snVal.trim() } : {}),
      ...(params.manufacturerVal.trim() ? { manufacturer: params.manufacturerVal.trim() } : {}),
      ...(params.registrationNoVal.trim() ? { registrationNo: params.registrationNoVal.trim() } : {}),
      ...(params.manufactureDateVal.trim() ? { manufactureDate: params.manufactureDateVal.trim() } : {}),
      ...(mode !== 'sidebar_assist'
        ? {
            enableDate: params.enableDateVal.trim().replace(/\//g, '-') || new Date().toISOString().split('T')[0],
            department: params.departmentVal,
            usageLocation: params.usageLocationVal?.trim() || undefined,
            purchasePrice: Number(params.purchasePriceVal) || 0
          }
        : {}),
      ...(primaryImageUrl ? { imageUrl: primaryImageUrl } : {}),
      ...(matchedNmpa
        ? {
            categoryNo: matchedNmpa.categoryCode,
            category: matchedNmpa.categoryName,
            level1No: matchedNmpa.level1Code,
            level1Category: matchedNmpa.level1Name,
            level2No: matchedNmpa.level2Code,
            level2Category: matchedNmpa.level2Name
          }
        : {})
    };

    return {
      equipmentPatch,
      bindingPhotos,
      profilePatch: {
        instrumentType: cleanName || params.resultObj?.fields.categorySuggestion || '医疗设备',
        scopeAngle: params.scopeAngleVal.trim() || undefined,
        colorRing: params.colorRingVal.trim() || undefined,
        distinctiveFeatures: params.resultObj?.fields.distinctiveFeatures || [],
        nameplateSummary: params.resultObj?.fields.rawReadableText || params.visualSummaryVal.trim() || undefined
      }
    };
  };

  const handleResetAll = () => {
    setNameplatePhotos([]);
    setExteriorPhotos([]);
    setParsedResult(null);
    setError(null);
    setSubmitNotice(null);
    setName('');
    setModel('');
    setSn('');
    setManufacturer('');
    setRegistrationNo('');
    setManufactureDate('');
    setUsageLocation('');
    setPurchasePrice('0');
    setScopeAngle('');
    setColorRing('');
    setVisualSummary('');
    setParseSteps([]);
    setParseElapsedMs(0);
    onResetVisuals?.();
  };

  const handleParseImages = async () => {
    if (nameplatePhotos.length === 0 && exteriorPhotos.length === 0) {
      setError('请至少拍摄或上传 1 张设备铭牌照或外观照');
      return;
    }

    parseAbortRef.current?.abort();
    if (parseTickerRef.current) {
      clearInterval(parseTickerRef.current);
      parseTickerRef.current = null;
    }

    const totalCount = nameplatePhotos.length + exteriorPhotos.length;
    const totalKb = [...nameplatePhotos, ...exteriorPhotos].reduce((acc, p) => acc + (p.sizeKb || 0), 0);
    const startedAt = Date.now();

    const updateStep = (
      id: 'upload' | 'validate' | 'vision' | 'apply',
      status: 'pending' | 'active' | 'done' | 'error',
      detail?: string
    ) => {
      setParseSteps(prev =>
        prev.map(step =>
          step.id === id ? { ...step, status, detail: detail !== undefined ? detail : step.detail } : step
        )
      );
    };

    const markBeforeDone = (activeId: 'upload' | 'validate' | 'vision' | 'apply', detail?: string) => {
      const order: Array<'upload' | 'validate' | 'vision' | 'apply'> = ['upload', 'validate', 'vision', 'apply'];
      const targetIdx = order.indexOf(activeId);
      setParseSteps(prev =>
        prev.map(step => {
          const idx = order.indexOf(step.id);
          if (idx < targetIdx) return { ...step, status: 'done' };
          if (idx === targetIdx) {
            return { ...step, status: 'active', detail: detail !== undefined ? detail : step.detail };
          }
          return step;
        })
      );
    };

    setParseSteps([
      {
        id: 'upload',
        label: '上传图像并建立视觉连接',
        detail: `${totalCount} 张照片${totalKb > 0 ? `（约 ${totalKb} KB）` : ''}`,
        status: 'active'
      },
      { id: 'validate', label: '服务端校验图像与清晰度', status: 'pending' },
      { id: 'vision', label: '多模态引擎识读铭牌与外观', status: 'pending' },
      { id: 'apply', label: '台账查重并回填左侧表单', status: 'pending' }
    ]);
    setParseElapsedMs(0);
    setParsing(true);
    setError(null);
    setSubmitNotice(null);

    parseTickerRef.current = setInterval(() => {
      setParseElapsedMs(Date.now() - startedAt);
    }, 150);

    const runSingleAttempt = async (attemptIndex: number): Promise<NameplateIntakeResponse> => {
      const controller = new AbortController();
      parseAbortRef.current = controller;
      const timeoutTimer = setTimeout(() => controller.abort(), 45000);

      try {
        const res = await fetch('/api/visual-recognition/parse-nameplate', {
          method: 'POST',
          credentials: 'same-origin',
          headers: {
            'Content-Type': 'application/json',
            Accept: 'application/x-ndjson, application/json'
          },
          body: JSON.stringify({
            nameplateImages: nameplatePhotos.map(p => p.dataUrl),
            exteriorImages: exteriorPhotos.map(p => p.dataUrl),
            stream: true
          }),
          signal: controller.signal
        });

        const contentType = (res.headers.get('content-type') || '').toLowerCase();

        // 若上游网关/预览容器热身返回了 HTML（即使 HTTP 200），抛出可自愈标记触发自动重试
        if (contentType.includes('text/html')) {
          const htmlErr = new Error('RETRYABLE_HTML_PROXY') as Error & { retryableHtml?: boolean; httpStatus?: number };
          htmlErr.retryableHtml = true;
          htmlErr.httpStatus = res.status;
          throw htmlErr;
        }

        // 流式 NDJSON 实时过程解析
        if (contentType.includes('application/x-ndjson') && res.body) {
          const reader = res.body.getReader();
          const decoder = new TextDecoder('utf-8');
          let buffer = '';
          let finalData: NameplateIntakeResponse | null = null;
          let streamError: string | null = null;

          const processLine = (line: string) => {
            const trimmed = line.trim();
            if (!trimmed) return;
            if (trimmed.startsWith('<')) {
              const htmlErr = new Error('RETRYABLE_HTML_PROXY') as Error & { retryableHtml?: boolean; httpStatus?: number };
              htmlErr.retryableHtml = true;
              htmlErr.httpStatus = res.status;
              throw htmlErr;
            }
            const evt = JSON.parse(trimmed);
            if (evt.type === 'progress') {
              const stage = String(evt.stage || '');
              const detailText = evt.detail ? String(evt.detail) : String(evt.label || '');
              if (stage === 'validate' || stage === 'validated') {
                markBeforeDone('validate', detailText);
              } else if (stage === 'vision_call' || stage === 'vision_retry' || stage === 'vision_fallback') {
                markBeforeDone('vision', detailText);
              } else if (stage === 'dedup') {
                markBeforeDone('apply', detailText);
              }
            } else if (evt.type === 'result' && evt.success && evt.data) {
              finalData = evt.data as NameplateIntakeResponse;
            } else if (evt.type === 'error') {
              streamError = String(evt.error || '铭牌与外观视觉解析失败');
            }
          };

          while (true) {
            const { value, done } = await reader.read();
            if (done) break;
            buffer += decoder.decode(value, { stream: true });
            const lines = buffer.split('\n');
            buffer = lines.pop() || '';
            for (const line of lines) {
              processLine(line);
            }
          }
          if (buffer.trim()) {
            processLine(buffer);
          }

          if (streamError) {
            throw new Error(streamError);
          }
          if (!finalData) {
            throw new Error('视觉解析连接提前结束，未返回识别结果，请重试');
          }
          return finalData;
        }

        // 标准 JSON 兼容通道（如代理合并了响应体或返回 401/400/503 错误 JSON）
        const rawText = await res.text();
        const trimmed = rawText.trim();
        if (trimmed.startsWith('<')) {
          const htmlErr = new Error('RETRYABLE_HTML_PROXY') as Error & { retryableHtml?: boolean; httpStatus?: number };
          htmlErr.retryableHtml = true;
          htmlErr.httpStatus = res.status;
          throw htmlErr;
        }

        // 兼容代理把整段 NDJSON 缓存在普通 200 响应体中的情况
        if (trimmed.includes('\n') && trimmed.startsWith('{"type":')) {
          let finalData: NameplateIntakeResponse | null = null;
          let streamError: string | null = null;
          for (const line of trimmed.split('\n')) {
            const t = line.trim();
            if (!t) continue;
            const evt = JSON.parse(t);
            if (evt.type === 'result' && evt.success && evt.data) {
              finalData = evt.data as NameplateIntakeResponse;
            } else if (evt.type === 'error') {
              streamError = String(evt.error || '铭牌与外观视觉解析失败');
            }
          }
          if (streamError) throw new Error(streamError);
          if (finalData) return finalData;
        }

        const json = trimmed ? JSON.parse(trimmed) : {};
        if (!res.ok || !json.success || !json.data) {
          throw new Error(json.error || `铭牌与外观视觉解析失败（HTTP ${res.status}）`);
        }
        return json.data as NameplateIntakeResponse;
      } catch (err: any) {
        if (err?.name === 'AbortError') {
          throw new Error('视觉识别响应超时（超过 45 秒），建议减少单次照片张数后重试');
        }
        if (err?.retryableHtml && attemptIndex < 2) {
          updateStep('upload', 'active', `检测到服务端正在重启或热身，自动重连中（第 ${attemptIndex + 2} 次）...`);
          try {
            await fetch('/api/health', { cache: 'no-store', credentials: 'same-origin' });
          } catch {
            // ignore warmup ping errors
          }
          await new Promise(resolve => setTimeout(resolve, 1100 * (attemptIndex + 1)));
          return runSingleAttempt(attemptIndex + 1);
        }
        if (err?.retryableHtml) {
          throw new Error('服务端网关返回了网页而非接口数据（可能处于热身或会话过期），请刷新页面后重试。');
        }
        throw err;
      } finally {
        clearTimeout(timeoutTimer);
      }
    };

    try {
      const data = await runSingleAttempt(0);
      markBeforeDone('apply', '已提取结构化字段，正在写入表单...');
      setParsedResult(data);

      const nextName = data.fields.name || '';
      const nextModel = data.fields.model || '';
      const nextSn = data.fields.sn || '';
      const nextManufacturer = data.fields.manufacturer || '';
      const nextRegNo = data.fields.registrationNo || '';
      const nextMfgDate = data.fields.productionDate ? data.fields.productionDate.replace(/\//g, '-') : '';
      const nextScopeAngle = data.fields.scopeAngle || '';
      const nextColorRing = data.fields.colorRing || '';
      const nextSummary = data.fields.visualSummary || '';

      setName(nextName);
      setModel(nextModel);
      setSn(nextSn);
      setManufacturer(nextManufacturer);
      setRegistrationNo(nextRegNo);
      if (nextMfgDate) {
        setManufactureDate(nextMfgDate);
      }
      setScopeAngle(nextScopeAngle);
      setColorRing(nextColorRing);
      setVisualSummary(nextSummary);

      const matchedFieldCount = [nextName, nextModel, nextSn, nextManufacturer, nextRegNo, nextMfgDate].filter(Boolean).length;

      // 右侧联动模式：识别完成后立即自动回填左侧表单，避免重复核对表
      if (mode === 'sidebar_assist' && onPrefillApply) {
        const autoPayload = buildPayloadFromData({
          nameVal: nextName,
          modelVal: nextModel,
          snVal: nextSn,
          manufacturerVal: nextManufacturer,
          registrationNoVal: nextRegNo,
          manufactureDateVal: nextMfgDate,
          enableDateVal: enableDate,
          scopeAngleVal: nextScopeAngle,
          colorRingVal: nextColorRing,
          visualSummaryVal: nextSummary,
          resultObj: data
        });
        onPrefillApply(autoPayload);
      }

      setParseSteps(prev =>
        prev.map(step => ({
          ...step,
          status: 'done',
          detail: step.id === 'apply' ? `已识别并回填 ${matchedFieldCount} 项字段` : step.detail
        }))
      );
      setParseElapsedMs(Date.now() - startedAt);
    } catch (err: any) {
      const msg = err?.message || '视觉解析服务暂不可用，请重试';
      setError(msg);
      setParseSteps(prev => {
        const activeIdx = prev.findIndex(s => s.status === 'active');
        const failIdx = activeIdx >= 0 ? activeIdx : 0;
        return prev.map((step, idx) =>
          idx === failIdx ? { ...step, status: 'error', detail: msg } : step
        );
      });
    } finally {
      if (parseTickerRef.current) {
        clearInterval(parseTickerRef.current);
        parseTickerRef.current = null;
      }
      setParsing(false);
    }
  };

  const buildPayload = (): NameplateApplyPayload =>
    buildPayloadFromData({
      nameVal: name,
      modelVal: model,
      snVal: sn,
      manufacturerVal: manufacturer,
      registrationNoVal: registrationNo,
      manufactureDateVal: manufactureDate,
      enableDateVal: enableDate,
      departmentVal: department,
      usageLocationVal: usageLocation,
      purchasePriceVal: purchasePrice,
      scopeAngleVal: scopeAngle,
      colorRingVal: colorRing,
      visualSummaryVal: visualSummary,
      resultObj: parsedResult
    });

  const handleConfirmSubmit = async () => {
    if (!name.trim()) {
      setSubmitNotice({ type: 'error', text: '请先确认并填写设备名称后再落库。' });
      return;
    }
    const payload = buildPayload();

    if ((mode === 'prefill_modal' || mode === 'sidebar_assist') && onPrefillApply) {
      onPrefillApply(payload);
      return;
    }

    if (onCreateEquipmentWithVisuals) {
      setSubmitting(true);
      setSubmitNotice(null);
      try {
        await onCreateEquipmentWithVisuals(payload);
        setSubmitNotice({
          type: 'success',
          text: `新设备【${name.trim()}】已成功建档，并自动绑定 ${payload.bindingPhotos.length} 张外观与铭牌照至视觉参考图库。`
        });
        setNameplatePhotos([]);
        setExteriorPhotos([]);
        setParsedResult(null);
        setName('');
        setModel('');
        setSn('');
        setManufacturer('');
        setRegistrationNo('');
        setScopeAngle('');
        setColorRing('');
        setVisualSummary('');
      } catch (err: any) {
        setSubmitNotice({ type: 'error', text: err?.message || '视觉建档写入失败' });
      } finally {
        setSubmitting(false);
      }
    }
  };

  const renderConfidenceHint = (fieldKey: keyof NameplateIntakeResponse['fields']['fieldConfidence']) => {
    if (!parsedResult) return null;
    const conf = parsedResult.fields.fieldConfidence[fieldKey];
    const meta = CONFIDENCE_TEXT[conf];
    return <span className={`text-[10px] font-medium ${meta.cls}`}>({meta.label})</span>;
  };

  const isSidebarAssist = mode === 'sidebar_assist';
  const showForm = !isSidebarAssist && (mode === 'standalone' || Boolean(parsedResult));

  const sidebarComparisonRows = useMemo(() => {
    if (!parsedResult) return [];
    return [
      { label: '设备名称', value: parsedResult.fields.name, confKey: 'name' as const },
      { label: '规格型号', value: parsedResult.fields.model, confKey: 'model' as const, mono: true },
      { label: '序列号 SN', value: parsedResult.fields.sn, confKey: 'sn' as const, mono: true },
      { label: '生产厂商', value: parsedResult.fields.manufacturer, confKey: 'manufacturer' as const },
      { label: '注册证号', value: parsedResult.fields.registrationNo, confKey: 'registrationNo' as const, mono: true },
      { label: '出厂日期', value: parsedResult.fields.productionDate, confKey: 'productionDate' as const, mono: true }
    ];
  }, [parsedResult]);

  const handleBindPhotosOnly = () => {
    if (!onPrefillApply || (nameplatePhotos.length === 0 && exteriorPhotos.length === 0)) return;
    const bindingPhotos: PendingVisualBindingPhoto[] = [
      ...exteriorPhotos.map((p, idx) => ({
        angle: p.angle || 'exterior',
        imageDataUrl: p.dataUrl,
        caption: idx === 0 ? '视觉建档绑定整机外观照' : '视觉建档绑定细节外观照',
        isPrimary: idx === 0
      })),
      ...nameplatePhotos.map((p, idx) => ({
        angle: 'nameplate' as const,
        imageDataUrl: p.dataUrl,
        caption: idx === 0 ? '视觉建档绑定原厂铭牌特写' : `设备铭牌补充照 #${idx + 1}`,
        isPrimary: exteriorPhotos.length === 0 && idx === 0
      }))
    ];
    onPrefillApply({
      equipmentPatch: {
        imageUrl: exteriorPhotos[0]?.dataUrl || nameplatePhotos[0]?.dataUrl
      },
      bindingPhotos
    });
  };

  const hasAnyPhotos = nameplatePhotos.length > 0 || exteriorPhotos.length > 0;

  const handleNameplatePhotosChange = (next: CapturedPhotoItem[]) => {
    setNameplatePhotos(next);
    if (next.length === 0 && exteriorPhotos.length === 0) {
      setParsedResult(null);
      setError(null);
    }
  };

  const handleExteriorPhotosChange = (next: CapturedPhotoItem[]) => {
    setExteriorPhotos(next);
    if (next.length === 0 && nameplatePhotos.length === 0) {
      setParsedResult(null);
      setError(null);
    }
  };

  return (
    <div className={mode === 'standalone' ? 'grid grid-cols-1 xl:grid-cols-12 gap-3 items-start' : 'space-y-2.5'}>
      {/* Capture Card (Left in standalone, top in sidebar_assist/prefill_modal) */}
      <div
        className={`${mode === 'standalone' ? 'xl:col-span-5' : ''} ${
          isSidebarAssist ? 'space-y-2.5' : 'rounded-xl border border-[var(--app-border)] bg-[var(--app-surface)] p-3.5 space-y-3'
        }`}
      >
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 min-w-0">
            <ScanText className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400 shrink-0" />
            <h3 className="text-xs font-semibold text-[var(--app-text)] truncate">
              {title || (isSidebarAssist ? '铭牌与整机外观' : '铭牌 + 外观采集')}
            </h3>
          </div>
          {(hasAnyPhotos || parsedResult) && (
            <button
              type="button"
              onClick={handleResetAll}
              className="text-[11px] text-slate-400 hover:text-[var(--app-text)] inline-flex items-center gap-1 cursor-pointer shrink-0 whitespace-nowrap transition-colors"
            >
              <RotateCcw className="w-3 h-3" />
              <span>清空</span>
            </button>
          )}
        </div>

        <div
          className={
            isSidebarAssist
              ? 'grid grid-cols-1 sm:grid-cols-2 gap-2.5'
              : mode === 'prefill_modal'
              ? 'grid grid-cols-1 lg:grid-cols-2 gap-3'
              : 'space-y-2.5'
          }
        >
          <VisualPhotoCaptureZone
            photos={nameplatePhotos}
            onChange={handleNameplatePhotosChange}
            maxPhotos={2}
            defaultAngle="nameplate"
            compact={!isSidebarAssist}
            layout={isSidebarAssist ? 'compact_slot' : 'row'}
            hideControlsWhenFilled={isSidebarAssist || mode === 'prefill_modal'}
            title={isSidebarAssist ? '铭牌特写' : '铭牌 / 贴纸特写'}
            disabled={parsing || submitting}
          />
          <VisualPhotoCaptureZone
            photos={exteriorPhotos}
            onChange={handleExteriorPhotosChange}
            maxPhotos={3}
            defaultAngle="exterior"
            showAngleSelector={true}
            compact={!isSidebarAssist}
            layout={isSidebarAssist ? 'compact_slot' : 'row'}
            hideControlsWhenFilled={isSidebarAssist || mode === 'prefill_modal'}
            title={isSidebarAssist ? '整机外观' : '整机外观照'}
            disabled={parsing || submitting}
          />
        </div>

        {/* 实时识别过程进度条（识别中或出错时清晰展示当前环节与耗时） */}
        {(parsing || (error && parseSteps.length > 0)) && (
          <div className="rounded-lg border border-[var(--app-border)] bg-[var(--app-surface-subtle)]/70 p-2.5 space-y-2">
            <div className="flex items-center justify-between gap-2 text-[11px]">
              <span className="font-medium text-[var(--app-text)] inline-flex items-center gap-1.5">
                {parsing ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin text-indigo-600 dark:text-indigo-400 shrink-0" />
                    <span>视觉识别进行中</span>
                  </>
                ) : (
                  <>
                    <AlertCircle className="w-3.5 h-3.5 text-rose-600 dark:text-rose-400 shrink-0" />
                    <span className="text-rose-700 dark:text-rose-300">识别中断</span>
                  </>
                )}
              </span>
              <span className="font-mono tabular-nums text-[10px] text-slate-400">
                {(parseElapsedMs / 1000).toFixed(1)}s
              </span>
            </div>

            <ol className="space-y-1.5">
              {parseSteps.map(step => (
                <li key={step.id} className="flex items-start gap-2 text-[11px]">
                  <span className="mt-0.5 shrink-0">
                    {step.status === 'done' ? (
                      <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                    ) : step.status === 'active' ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin text-indigo-600 dark:text-indigo-400" />
                    ) : step.status === 'error' ? (
                      <AlertCircle className="w-3.5 h-3.5 text-rose-600 dark:text-rose-400" />
                    ) : (
                      <Circle className="w-3.5 h-3.5 text-slate-300 dark:text-slate-600" />
                    )}
                  </span>
                  <div className="min-w-0 flex-1 leading-snug">
                    <div
                      className={
                        step.status === 'done'
                          ? 'text-slate-600 dark:text-slate-300'
                          : step.status === 'active'
                          ? 'font-medium text-slate-900 dark:text-slate-50'
                          : step.status === 'error'
                          ? 'font-medium text-rose-700 dark:text-rose-300'
                          : 'text-slate-400 dark:text-slate-500'
                      }
                    >
                      {step.label}
                    </div>
                    {step.detail && (
                      <div
                        className={`text-[10px] mt-0.5 break-words ${
                          step.status === 'error'
                            ? 'text-rose-600 dark:text-rose-400'
                            : 'text-slate-400 dark:text-slate-400/80'
                        }`}
                      >
                        {step.detail}
                      </div>
                    )}
                  </div>
                </li>
              ))}
            </ol>
          </div>
        )}

        {error && parseSteps.length === 0 && (
          <div className="px-2.5 py-2 rounded-lg border border-rose-200 dark:border-rose-900/60 bg-rose-50 dark:bg-rose-950/30 text-rose-700 dark:text-rose-300 text-[11px] flex items-center gap-1.5">
            <AlertCircle className="w-3.5 h-3.5 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        {/* Action bar: in sidebar_assist, only shown when photos exist and recognition hasn't completed yet */}
        {(!isSidebarAssist || (hasAnyPhotos && !parsedResult)) && (
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={parsing || !hasAnyPhotos}
              onClick={() => void handleParseImages()}
              className={`flex-1 px-3 rounded-lg bg-[var(--app-accent-solid)] hover:bg-[var(--app-accent-hover)] disabled:opacity-50 text-white text-xs font-medium flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap transition-colors ${
                isSidebarAssist ? 'h-8' : 'py-2 font-semibold'
              }`}
            >
              {parsing ? (
                <>
                  <Sparkles className="w-3.5 h-3.5 animate-spin shrink-0" />
                  <span>正在识别...</span>
                </>
              ) : (
                <>
                  <Sparkles className="w-3.5 h-3.5 shrink-0" />
                  <span>
                    {isSidebarAssist ? '开始识别并回填' : '识别铭牌与外观并预填建档单'}
                  </span>
                </>
              )}
            </button>

            {isSidebarAssist && hasAnyPhotos && !parsedResult && (
              <button
                type="button"
                disabled={parsing}
                onClick={handleBindPhotosOnly}
                className="h-8 px-2.5 rounded-lg border border-[var(--app-border)] bg-[var(--app-surface)] hover:bg-[var(--app-bg)] text-[11px] font-medium text-[var(--app-text-secondary)] cursor-pointer whitespace-nowrap shrink-0 transition-colors"
              >
                仅绑图
              </button>
            )}
          </div>
        )}

        {/* 右侧联动模式：紧凑型识别结果对照卡 */}
        {isSidebarAssist && parsedResult && (
          <div className="rounded-lg border border-[var(--app-border)] bg-[var(--app-surface-subtle)]/50 p-2.5 space-y-2">
            <div className="flex items-center justify-between gap-2 pb-1.5 border-b border-[var(--app-border)]">
              <div className="flex items-center gap-1.5 text-[11px] font-medium text-emerald-700 dark:text-emerald-400">
                <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                <span>已识别并回填</span>
              </div>
              <div className="flex items-center gap-2.5 shrink-0">
                {hasAnyPhotos && (
                  <button
                    type="button"
                    disabled={parsing}
                    onClick={() => void handleParseImages()}
                    className="text-[11px] text-slate-400 hover:text-[var(--app-text)] inline-flex items-center gap-1 cursor-pointer whitespace-nowrap transition-colors"
                  >
                    <Sparkles className={`w-3 h-3 ${parsing ? 'animate-spin' : ''}`} />
                    <span>{parsing ? '识别中' : '重识'}</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => onPrefillApply?.(buildPayload())}
                  className="text-[11px] font-medium text-[var(--app-accent)] hover:underline inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
                >
                  <ArrowDownToLine className="w-3 h-3" />
                  <span>重新回填</span>
                </button>
              </div>
            </div>

            {/* 重复 SN 预警 */}
            {parsedResult.duplicateSnMatches.length > 0 && (
              <div className="p-2 rounded-lg border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 text-amber-900 dark:text-amber-200 text-[11px] space-y-1">
                <div className="font-semibold flex items-center gap-1">
                  <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                  <span>台账已存在相同 SN，请核对：</span>
                </div>
                {parsedResult.duplicateSnMatches.map(dup => (
                  <div key={dup.equipmentId} className="font-mono text-[10px] pl-4 truncate">
                    {dup.name}（{dup.sn} · {dup.department}）
                  </div>
                ))}
              </div>
            )}

            {/* 识别字段只读对照清单 */}
            <dl className="divide-y divide-[var(--app-border)] text-[11px]">
              {sidebarComparisonRows.map(item => {
                const conf = parsedResult.fields.fieldConfidence[item.confKey];
                const meta = CONFIDENCE_TEXT[conf];
                return (
                  <div key={item.label} className="py-1.5 flex items-baseline justify-between gap-2">
                    <dt className="text-[var(--app-text-muted)] shrink-0">{item.label}</dt>
                    <dd className="min-w-0 text-right flex items-baseline justify-end gap-1.5">
                      <span
                        className={`truncate ${
                          item.value
                            ? 'text-[var(--app-text)] font-medium'
                            : 'text-[var(--app-text-muted)] italic'
                        } ${item.mono ? 'font-mono tabular-nums' : ''}`}
                        title={item.value || '未识别'}
                      >
                        {item.value || '未检出'}
                      </span>
                      <span className={`text-[10px] shrink-0 ${meta.cls}`}>{meta.label}</span>
                    </dd>
                  </div>
                );
              })}
            </dl>

            {/* 光学视管色环/视角（仅检出时显示） */}
            {(parsedResult.fields.colorRing || parsedResult.fields.scopeAngle) && (
              <div className="pt-1.5 border-t border-[var(--app-border)] text-[11px] text-[var(--app-text-secondary)] flex items-center justify-between gap-2">
                <span className="text-[var(--app-text-muted)]">光学特征</span>
                <span className="font-mono text-[var(--app-text)]">
                  {[parsedResult.fields.colorRing, parsedResult.fields.scopeAngle].filter(Boolean).join(' · ')}
                </span>
              </div>
            )}

            {parsedResult.fields.rawReadableText && (
              <details className="pt-1 border-t border-[var(--app-border)] text-[11px] text-[var(--app-text-muted)]">
                <summary className="cursor-pointer hover:text-[var(--app-text)] select-none">
                  查看铭牌原始文字摘录
                </summary>
                <div className="mt-1.5 p-2 rounded bg-[var(--app-surface-subtle)] font-mono text-[10px] break-all leading-relaxed text-[var(--app-text-secondary)]">
                  {parsedResult.fields.rawReadableText}
                </div>
              </details>
            )}
          </div>
        )}

        {!isSidebarAssist && parsedResult?.fields.rawReadableText && (
          <div className="p-2.5 rounded-lg border border-[var(--app-border)] bg-[var(--app-surface-subtle)] text-[11px] text-[var(--app-text-muted)]">
            <div className="font-semibold text-[var(--app-text-secondary)] mb-0.5">铭牌原始可读文字摘录</div>
            <div className="font-mono break-all leading-relaxed">{parsedResult.fields.rawReadableText}</div>
          </div>
        )}
      </div>

      {/* Right: Always-Ready Review & Confirm Form (in standalone mode) */}
      {showForm && (
        <div className={`${mode === 'standalone' ? 'xl:col-span-7' : ''} rounded-xl border border-[var(--app-border)] bg-[var(--app-surface)] p-3.5 space-y-3`}>
          <div className="flex items-center justify-between gap-2 flex-wrap pb-2 border-b border-[var(--app-border)]">
            <div className="text-xs font-semibold text-[var(--app-text)] flex items-center gap-1.5">
              <CheckCircle2 className={`w-4 h-4 ${parsedResult ? 'text-emerald-600' : 'text-[var(--app-text-muted)]'}`} />
              <span>
                {parsedResult ? 'AI 预填完成 · 请人工复核后落库' : '新设备视觉建档核对单（拍照自动预填，亦可直接补录）'}
              </span>
            </div>
            <span className="text-[11px] font-mono tabular-nums text-[var(--app-text-muted)]">
              待绑定：{exteriorPhotos.length} 外观 + {nameplatePhotos.length} 铭牌
            </span>
          </div>

          {/* Duplicate SN Warning */}
          {parsedResult && parsedResult.duplicateSnMatches.length > 0 && (
            <div className="p-2.5 rounded-xl border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 text-amber-900 dark:text-amber-200 text-xs space-y-1">
              <div className="font-semibold flex items-center gap-1.5">
                <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                <span>检测到台账已存在相同序列号（SN），请核实是否重复建档：</span>
              </div>
              {parsedResult.duplicateSnMatches.map(dup => (
                <div key={dup.equipmentId} className="flex items-center justify-between gap-2 pl-5">
                  <span className="font-mono text-[11px]">
                    {dup.name}（{dup.model} · SN:{dup.sn} · {dup.department}）
                  </span>
                  {onInspectExistingEquipment && (
                    <button
                      type="button"
                      onClick={() => onInspectExistingEquipment(dup.equipmentId)}
                      className="underline font-semibold cursor-pointer text-[11px]"
                    >
                      查看已有档案
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}

          {/* Auto-Matched NMPA 3-Level Category Hint */}
          {liveMatchedNmpa && (
            <div className="px-2.5 py-1.5 rounded-lg border border-[var(--app-accent-border)] bg-[var(--app-accent-soft)] text-[11px] text-[var(--app-accent)] flex items-center gap-1.5 flex-wrap">
              <Tag className="w-3 h-3 shrink-0" />
              <span className="font-medium">自动匹配 NMPA 分类：</span>
              <span className="font-mono">
                {liveMatchedNmpa.categoryCode} {liveMatchedNmpa.categoryName} / {liveMatchedNmpa.level1Name} / {liveMatchedNmpa.level2Name}
              </span>
            </div>
          )}

          {/* Compact 3-column form */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5 text-xs">
            <div>
              <label className="block text-[11px] font-medium text-[var(--app-text-secondary)] mb-0.5">
                设备标准名称 * {renderConfidenceHint('name')}
              </label>
              <input
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="如：关节镜光学视管 / 监护仪"
                className="w-full px-2.5 py-1.5 rounded-lg border border-[var(--app-border)] bg-[var(--app-surface-subtle)] text-[var(--app-text)]"
              />
            </div>

            <div>
              <label className="block text-[11px] font-medium text-[var(--app-text-secondary)] mb-0.5">
                规格型号 {renderConfidenceHint('model')}
              </label>
              <input
                type="text"
                value={model}
                onChange={(e) => setModel(e.target.value)}
                placeholder="如：28731BWA / N15"
                className="w-full px-2.5 py-1.5 rounded-lg border border-[var(--app-border)] bg-[var(--app-surface-subtle)] text-[var(--app-text)] font-mono"
              />
            </div>

            <div>
              <label className="block text-[11px] font-medium text-[var(--app-text-secondary)] mb-0.5">
                出厂序列号 (SN) {renderConfidenceHint('sn')}
              </label>
              <input
                type="text"
                value={sn}
                onChange={(e) => setSn(e.target.value)}
                placeholder="无SN小器械可留空"
                className="w-full px-2.5 py-1.5 rounded-lg border border-[var(--app-border)] bg-[var(--app-surface-subtle)] text-[var(--app-text)] font-mono"
              />
            </div>

            <div>
              <label className="block text-[11px] font-medium text-[var(--app-text-secondary)] mb-0.5">
                生产企业 / 品牌 {renderConfidenceHint('manufacturer')}
              </label>
              <input
                type="text"
                value={manufacturer}
                onChange={(e) => setManufacturer(e.target.value)}
                placeholder="如：卡尔史托斯 / 迈瑞"
                className="w-full px-2.5 py-1.5 rounded-lg border border-[var(--app-border)] bg-[var(--app-surface-subtle)] text-[var(--app-text)]"
              />
            </div>

            <div>
              <label className="block text-[11px] font-medium text-[var(--app-text-secondary)] mb-0.5">
                医疗器械注册证号 {renderConfidenceHint('registrationNo')}
              </label>
              <input
                type="text"
                value={registrationNo}
                onChange={(e) => setRegistrationNo(e.target.value)}
                placeholder="国械注准 / 国械注进..."
                className="w-full px-2.5 py-1.5 rounded-lg border border-[var(--app-border)] bg-[var(--app-surface-subtle)] text-[var(--app-text)] font-mono"
              />
            </div>

            <div>
              <label className="block text-[11px] font-medium text-[var(--app-text-secondary)] mb-0.5">
                启用 / 生产日期 {renderConfidenceHint('productionDate')}
              </label>
              <input
                type="text"
                value={enableDate}
                onChange={(e) => setEnableDate(e.target.value)}
                placeholder="YYYY/MM/DD"
                className="w-full px-2.5 py-1.5 rounded-lg border border-[var(--app-border)] bg-[var(--app-surface-subtle)] text-[var(--app-text)] font-mono"
              />
            </div>

            {mode === 'standalone' && (
              <>
                <div>
                  <label className="block text-[11px] font-medium text-[var(--app-text-secondary)] mb-0.5">
                    分配使用科室
                  </label>
                  <select
                    value={department}
                    onChange={(e) => setDepartment(e.target.value)}
                    className="w-full px-2.5 py-1.5 rounded-lg border border-[var(--app-border)] bg-[var(--app-surface-subtle)] text-[var(--app-text)]"
                  >
                    {departments.map(d => (
                      <option key={d.id || d.name} value={d.name}>{d.name}</option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-[11px] font-medium text-[var(--app-text-secondary)] mb-0.5">
                    购置原值（元）
                  </label>
                  <input
                    type="number"
                    min="0"
                    value={purchasePrice}
                    onChange={(e) => setPurchasePrice(e.target.value)}
                    className="w-full px-2.5 py-1.5 rounded-lg border border-[var(--app-border)] bg-[var(--app-surface-subtle)] text-[var(--app-text)] font-mono"
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-medium text-[var(--app-text-secondary)] mb-0.5">
                    存放房间 / 位置
                  </label>
                  <input
                    type="text"
                    value={usageLocation}
                    onChange={(e) => setUsageLocation(e.target.value)}
                    placeholder="如：手术室3号间器械柜"
                    className="w-full px-2.5 py-1.5 rounded-lg border border-[var(--app-border)] bg-[var(--app-surface-subtle)] text-[var(--app-text)]"
                  />
                </div>
              </>
            )}

            {/* Optical Scope Visual Fingerprint Strip */}
            <div className="sm:col-span-2 lg:col-span-3 pt-1 border-t border-[var(--app-border)] space-y-2">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <span className="text-[11px] font-medium text-[var(--app-text-secondary)]">
                  外观视觉指纹绑定（光学视管可一键点选色环与角度）
                </span>
                <div className="flex items-center gap-1 flex-wrap">
                  {OPTICAL_PRESETS.map(p => (
                    <button
                      key={p.label}
                      type="button"
                      onClick={() => {
                        setColorRing(p.ring);
                        setScopeAngle(p.angle);
                      }}
                      className="px-1.5 py-0.5 rounded border border-[var(--app-border)] bg-[var(--app-surface-subtle)] hover:border-[var(--app-accent)] text-[10px] text-[var(--app-text-secondary)] inline-flex items-center gap-1 cursor-pointer"
                    >
                      <span className={`w-2 h-2 rounded-full ${p.dot}`} />
                      <span>{p.label}</span>
                    </button>
                  ))}
                </div>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                <input
                  type="text"
                  value={colorRing}
                  onChange={(e) => setColorRing(e.target.value)}
                  placeholder="色环颜色（如：蓝色色环）"
                  className="px-2.5 py-1.5 rounded-lg border border-[var(--app-border)] bg-[var(--app-surface-subtle)] text-[var(--app-text)] text-xs"
                />
                <input
                  type="text"
                  value={scopeAngle}
                  onChange={(e) => setScopeAngle(e.target.value)}
                  placeholder="视向角（如：30°）"
                  className="px-2.5 py-1.5 rounded-lg border border-[var(--app-border)] bg-[var(--app-surface-subtle)] text-[var(--app-text)] text-xs font-mono"
                />
                <input
                  type="text"
                  value={visualSummary}
                  onChange={(e) => setVisualSummary(e.target.value)}
                  placeholder="外观辨识特征摘要"
                  className="px-2.5 py-1.5 rounded-lg border border-[var(--app-border)] bg-[var(--app-surface-subtle)] text-[var(--app-text)] text-xs"
                />
              </div>
            </div>
          </div>

          {submitNotice && (
            <div
              className={`px-3 py-2 rounded-xl border text-xs flex items-center gap-2 ${
                submitNotice.type === 'success'
                  ? 'border-emerald-200 dark:border-emerald-900/60 bg-emerald-50 dark:bg-emerald-950/30 text-emerald-700 dark:text-emerald-300'
                  : 'border-rose-200 dark:border-rose-900/60 bg-rose-50 dark:bg-rose-950/30 text-rose-700 dark:text-rose-300'
              }`}
            >
              {submitNotice.type === 'success' ? (
                <CheckCircle2 className="w-4 h-4 shrink-0" />
              ) : (
                <AlertCircle className="w-4 h-4 shrink-0" />
              )}
              <span>{submitNotice.text}</span>
            </div>
          )}

          <div className="flex items-center justify-end gap-2 pt-1">
            <button
              type="button"
              disabled={submitting || !name.trim()}
              onClick={() => void handleConfirmSubmit()}
              className="px-4 py-2 rounded-xl bg-[var(--app-accent-solid)] hover:bg-[var(--app-accent-hover)] disabled:opacity-50 text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
            >
              {mode === 'prefill_modal' ? (
                <>
                  <ArrowDownToLine className="w-3.5 h-3.5" />
                  <span>确认回填至建档表单并附带图库绑定</span>
                </>
              ) : (
                <>
                  <Save className="w-3.5 h-3.5" />
                  <span>{submitting ? '正在建档并绑定图库...' : '人工确认并一步建档 + 绑定视觉图库'}</span>
                </>
              )}
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
