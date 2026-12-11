import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  CheckSquare,
  ClipboardPaste,
  Hash,
  PenLine,
  Plus,
  Printer,
  QrCode,
  RefreshCw,
  Search,
  Square,
  Trash2
} from 'lucide-react';
import type { MedicalEquipment, TerminalAssetRecord } from '../../types';
import { QrLabelModal } from '../../components/QrLabelModal';
import { isNonMedicalSpecialEquipment } from '../../utils/laminarFilterUtils';
import { parseApiJsonResponse } from '../../utils/safeApiJson';
import {
  PRINT_DOMAIN_LIST,
  adaptTerminalToPrintableEquipment,
  createSamplePrintableEquipment,
  getPrintDomainConfig,
  hasRealCaoliaoCode
} from './adapters';
import {
  HOSPITAL_CUSTOM_LABEL_PRESETS,
  type CustomLabelEntry,
  adaptCustomLabelToPrintableEquipment,
  buildAdaptiveCustomB32Template,
  createCustomLabelId,
  generateSequentialCustomLabels,
  parseFreeformPasteLines
} from './customPrintHelpers';
import type { PrintableAssetDomain } from './types';

export interface PrintCenterPageProps {
  /** 全院医疗与非医设备台账 */
  allEquipment: MedicalEquipment[];
  /** 可选科室列表 */
  departmentOptions: string[];
  /** 默认进入的资产域（仅在切换至跨台账补打时作为初始选中域） */
  initialDomain?: PrintableAssetDomain;
  /** 当打印中心内触发草料生码后回写全院设备状态 */
  onEquipmentUpdated?: (updatedItems: MedicalEquipment[]) => void;
  /** 跳转到全页面入库工作台的快捷入口 */
  onOpenIntake?: (domain: PrintableAssetDomain) => void;
}

type PrintCenterPrimaryMode = 'custom_freeform' | 'ledger_reprint';
type CustomInputMode = 'single' | 'sequence' | 'paste';
type CustomLayoutMode = 'adaptive_freeform' | 'saved_permanent';

export const PrintCenterPage: React.FC<PrintCenterPageProps> = ({
  allEquipment,
  departmentOptions,
  initialDomain = 'medical',
  onEquipmentUpdated,
  onOpenIntake
}) => {
  // 默认首屏即进入「自由自定义打印」（区别于各台账内直接打印）
  const [primaryMode, setPrimaryMode] = useState<PrintCenterPrimaryMode>('custom_freeform');

  // ==================== 模式一：自由自定义打印状态 ====================
  const [customInputMode, setCustomInputMode] = useState<CustomInputMode>('single');
  const [customLayoutMode, setCustomLayoutMode] = useState<CustomLayoutMode>('adaptive_freeform');
  const [activePresetId, setActivePresetId] = useState<string>(HOSPITAL_CUSTOM_LABEL_PRESETS[0].id);

  const [singleDraft, setSingleDraft] = useState<CustomLabelEntry>(() => ({
    id: 'DRAFT-LIVE-01',
    ...HOSPITAL_CUSTOM_LABEL_PRESETS[0].draft
  }));
  const [customQueue, setCustomQueue] = useState<CustomLabelEntry[]>([]);

  // 批量连号表单状态
  const [seqPrefix, setSeqPrefix] = useState('备件库A-');
  const [seqSuffix, setSeqSuffix] = useState('位');
  const [seqStart, setSeqStart] = useState(1);
  const [seqCount, setSeqCount] = useState(10);
  const [seqPad, setSeqPad] = useState(2);
  const [seqHeader, setSeqHeader] = useState('五莲县人民医院 · 备品配件库');
  const [seqLine1, setSeqLine1] = useState('货位编号：{code}');
  const [seqLine2, setSeqLine2] = useState('管理科室：医学工程科');
  const [seqLine3, setSeqLine3] = useState('');
  const [seqFooter, setSeqFooter] = useState('领用请登记 · 请勿挪动标签');
  const [seqIncludeQr, setSeqIncludeQr] = useState(true);
  const [seqQrTemplate, setSeqQrTemplate] = useState('BIN:{code}');

  // Excel / 多行粘贴状态
  const [pasteText, setPasteText] = useState('');
  const [pasteHeader, setPasteHeader] = useState('五莲县人民医院 · 自定义标识');
  const [pasteFooter, setPasteFooter] = useState('');
  const [pasteIncludeQr, setPasteIncludeQr] = useState(false);
  const [customNotice, setCustomNotice] = useState<string | null>(null);

  const handleApplyPreset = (presetId: string) => {
    const preset = HOSPITAL_CUSTOM_LABEL_PRESETS.find((p) => p.id === presetId);
    if (!preset) return;
    setActivePresetId(preset.id);
    setSingleDraft({
      id: 'DRAFT-LIVE-01',
      ...preset.draft
    });
    setCustomNotice(`已套用「${preset.label}」预设，可直接修改内容后在右侧预览并打印。`);
  };

  const handleAddDraftToQueue = () => {
    if (!singleDraft.title.trim()) {
      setCustomNotice('请先填写主标题后再加入自定义打印队列。');
      return;
    }
    const entry: CustomLabelEntry = {
      ...singleDraft,
      id: createCustomLabelId('FREE')
    };
    setCustomQueue((prev) => [...prev, entry]);
    setCustomNotice(`已将「${entry.title}」加入自定义打印队列（当前队列共 ${customQueue.length + 1} 张）。`);
  };

  const handleGenerateSequence = (replaceQueue: boolean) => {
    const generated = generateSequentialCustomLabels({
      prefix: seqPrefix,
      suffix: seqSuffix,
      startNo: seqStart,
      count: seqCount,
      padDigits: seqPad,
      header: seqHeader,
      line1Template: seqLine1,
      line2Template: seqLine2,
      line3Template: seqLine3,
      footer: seqFooter,
      includeQr: seqIncludeQr,
      qrTemplate: seqQrTemplate
    });
    if (generated.length === 0) return;
    setCustomQueue((prev) => (replaceQueue ? generated : [...prev, ...generated]));
    const first = generated[0].title;
    const last = generated[generated.length - 1].title;
    setCustomNotice(
      `已批量生成 ${generated.length} 张连号标签（${first} 至 ${last}），右侧已同步就绪，可直接连打。`
    );
  };

  const handleApplyPaste = (replaceQueue: boolean) => {
    const parsed = parseFreeformPasteLines(pasteText, {
      header: pasteHeader,
      footer: pasteFooter,
      includeQr: pasteIncludeQr
    });
    if (parsed.length === 0) {
      setCustomNotice('未识别到有效行，请每行输入至少一个主标题（多列可用 Tab 或逗号分隔）。');
      return;
    }
    setCustomQueue((prev) => (replaceQueue ? parsed : [...prev, ...parsed]));
    setCustomNotice(`已从粘贴内容解析 ${parsed.length} 张自定义标签，右侧可实时预览并批量打印。`);
  };

  const handleRemoveCustomItem = (id: string) => {
    setCustomQueue((prev) => prev.filter((item) => item.id !== id));
  };

  const handleLoadQueueItemToEditor = (entry: CustomLabelEntry) => {
    setSingleDraft({ ...entry, id: 'DRAFT-LIVE-01' });
    setCustomInputMode('single');
  };

  // 当前在右侧打印工作台生效的自由标签列表：队列有内容时打队列，队列为空时实时预览当前单张草稿
  const activeCustomEntries = useMemo<CustomLabelEntry[]>(
    () => (customQueue.length > 0 ? customQueue : [singleDraft]),
    [customQueue, singleDraft]
  );

  const customPrintableList = useMemo(
    () => activeCustomEntries.map(adaptCustomLabelToPrintableEquipment),
    [activeCustomEntries]
  );

  const adaptiveSampleEntry = activeCustomEntries[0] || singleDraft;
  const adaptiveTemplateKey = useMemo(
    () =>
      [
        adaptiveSampleEntry.header.trim() ? 'H' : '',
        adaptiveSampleEntry.line1.trim() ? '1' : '',
        adaptiveSampleEntry.line2.trim() ? '2' : '',
        adaptiveSampleEntry.line3.trim() ? '3' : '',
        adaptiveSampleEntry.footer.trim() ? 'F' : '',
        adaptiveSampleEntry.includeQr ? 'Q' : ''
      ].join('-'),
    [
      adaptiveSampleEntry.header,
      adaptiveSampleEntry.line1,
      adaptiveSampleEntry.line2,
      adaptiveSampleEntry.line3,
      adaptiveSampleEntry.footer,
      adaptiveSampleEntry.includeQr
    ]
  );

  const adaptiveTemplateFactory = useCallback(
    (size: {
      sizePreset: string;
      widthMm: number;
      heightMm: number;
      paperColor?: 'white' | 'yellow';
    }) =>
      buildAdaptiveCustomB32Template({
        sizePreset: size.sizePreset,
        widthMm: size.widthMm,
        heightMm: size.heightMm,
        paperColor: size.paperColor,
        sample: adaptiveSampleEntry
      }),
    [adaptiveSampleEntry]
  );

  const seqPreviewRange = useMemo(() => {
    const safeCount = Math.max(1, Math.min(200, Math.floor(seqCount || 1)));
    const safeStart = Math.max(0, Math.floor(seqStart || 1));
    const safePad = Math.max(1, Math.min(8, Math.floor(seqPad || 2)));
    const first = `${seqPrefix}${String(safeStart).padStart(safePad, '0')}${seqSuffix}`;
    const last = `${seqPrefix}${String(safeStart + safeCount - 1).padStart(safePad, '0')}${seqSuffix}`;
    return { first, last, safeCount };
  }, [seqPrefix, seqSuffix, seqStart, seqCount, seqPad]);

  // ==================== 模式二：跨台账补打与永久模板状态 ====================
  const [domain, setDomain] = useState<PrintableAssetDomain>(initialDomain);
  const [keyword, setKeyword] = useState('');
  const [departmentFilter, setDepartmentFilter] = useState('all');
  const [codeFilter, setCodeFilter] = useState<'all' | 'coded' | 'uncoded'>('all');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);

  const [terminals, setTerminals] = useState<TerminalAssetRecord[]>([]);
  const [isLoadingTerminals, setIsLoadingTerminals] = useState(false);
  const [terminalLoadError, setTerminalLoadError] = useState<string | null>(null);
  const [hasLoadedTerminals, setHasLoadedTerminals] = useState(false);

  useEffect(() => {
    setDomain(initialDomain);
  }, [initialDomain]);

  const fetchTerminals = useCallback(async () => {
    setIsLoadingTerminals(true);
    setTerminalLoadError(null);
    try {
      const res = await fetch('/api/terminals');
      const json = await parseApiJsonResponse<{
        success?: boolean;
        data?: TerminalAssetRecord[];
        error?: string;
      }>(res);
      if (res.ok && json.success && Array.isArray(json.data)) {
        setTerminals(json.data);
        setHasLoadedTerminals(true);
      } else {
        setTerminalLoadError(json.error || `加载终端台账失败 (HTTP ${res.status})`);
      }
    } catch (err: any) {
      setTerminalLoadError(err?.message || '无法连接服务端终端台账接口');
    } finally {
      setIsLoadingTerminals(false);
    }
  }, []);

  useEffect(() => {
    if (
      primaryMode === 'ledger_reprint' &&
      domain === 'terminal' &&
      !hasLoadedTerminals &&
      !isLoadingTerminals
    ) {
      fetchTerminals();
    }
  }, [primaryMode, domain, hasLoadedTerminals, isLoadingTerminals, fetchTerminals]);

  const handleSwitchDomain = (nextDomain: PrintableAssetDomain) => {
    if (nextDomain === domain) return;
    setDomain(nextDomain);
    setSelectedIds([]);
    setKeyword('');
    setDepartmentFilter('all');
    setCodeFilter('all');
  };

  const domainAssets = useMemo<MedicalEquipment[]>(() => {
    if (domain === 'terminal') {
      return terminals.map(adaptTerminalToPrintableEquipment);
    }
    if (domain === 'non_medical') {
      return allEquipment.filter((eq) => isNonMedicalSpecialEquipment(eq));
    }
    return allEquipment.filter((eq) => !isNonMedicalSpecialEquipment(eq));
  }, [allEquipment, domain, terminals]);

  const domainCounts = useMemo(() => {
    let med = 0;
    let nonMed = 0;
    for (const eq of allEquipment) {
      if (isNonMedicalSpecialEquipment(eq)) nonMed += 1;
      else med += 1;
    }
    return {
      medical: med,
      non_medical: nonMed,
      terminal: terminals.length
    };
  }, [allEquipment, terminals.length]);

  const filteredAssets = useMemo(() => {
    const q = keyword.trim().toLowerCase();
    return domainAssets.filter((item) => {
      if (departmentFilter !== 'all' && item.department !== departmentFilter) {
        return false;
      }
      const coded = hasRealCaoliaoCode(item);
      if (codeFilter === 'coded' && !coded) return false;
      if (codeFilter === 'uncoded' && coded) return false;
      if (!q) return true;
      const extra = item as MedicalEquipment & Record<string, unknown>;
      const haystack = [
        item.name,
        item.model,
        item.sn,
        item.assetNo,
        item.internalNo,
        item.department,
        item.location,
        String(extra.ipAddress || ''),
        String(extra.hostname || '')
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      return haystack.includes(q);
    });
  }, [domainAssets, departmentFilter, codeFilter, keyword]);

  const visibleAssets = useMemo(() => filteredAssets.slice(0, 120), [filteredAssets]);
  const selectedIdSet = useMemo(() => new Set(selectedIds), [selectedIds]);
  const selectedQueue = useMemo(
    () => domainAssets.filter((item) => selectedIdSet.has(item.id)),
    [domainAssets, selectedIdSet]
  );

  const toggleSelectOne = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const handleSelectVisible = () => {
    const batchIds = visibleAssets.slice(0, 50).map((item) => item.id);
    setSelectedIds((prev) => Array.from(new Set([...prev, ...batchIds])));
  };

  const activeDomainCfg = getPrintDomainConfig(domain);
  const isLedgerSampleMode = selectedQueue.length === 0;
  const ledgerWorkbenchList = useMemo(
    () =>
      selectedQueue.length > 0
        ? selectedQueue
        : [createSamplePrintableEquipment(domain)],
    [selectedQueue, domain]
  );

  const handleLedgerWorkbenchUpdated = (updatedItems: MedicalEquipment[]) => {
    if (domain === 'terminal') {
      const byId = new Map(updatedItems.map((u) => [u.id, u]));
      setTerminals((prev) =>
        prev.map((t) => {
          const hit = byId.get(t.id);
          if (!hit) return t;
          return {
            ...t,
            codeId: hit.codeId || t.codeId,
            caoliaoUrl: hit.caoliaoUrl || t.caoliaoUrl,
            caoliaoCodeName: hit.caoliaoCodeName || t.caoliaoCodeName,
            caoliaoTemplateName: hit.caoliaoTemplateName || t.caoliaoTemplateName,
            caoliaoStatus: hit.caoliaoStatus || t.caoliaoStatus
          };
        })
      );
      return;
    }
    onEquipmentUpdated?.(updatedItems);
  };

  return (
    <div className="flex flex-col h-full min-h-0 gap-4">
      {/* 顶部主标题与双模式切换条 */}
      <div className="bg-white border border-slate-200 rounded-xl px-5 py-3.5 flex flex-wrap items-center justify-between gap-4 shrink-0">
        <div className="min-w-0">
          <div className="flex items-center gap-2.5">
            <Printer className="w-4 h-4 text-slate-800 shrink-0" />
            <h1 className="text-base font-semibold text-slate-900 tracking-tight truncate">
              自定义标牌打印与模板中心
            </h1>
          </div>
          <p className="text-xs text-slate-500 mt-1 flex flex-wrap items-center gap-1.5 font-mono tabular-nums">
            {primaryMode === 'custom_freeform' ? (
              <>
                <span>脱离台账自由制签</span>
                <span aria-hidden="true">·</span>
                <span>
                  {customQueue.length > 0
                    ? `自定义打印队列 ${customQueue.length} 张`
                    : '实时草稿直打（1 张）'}
                </span>
                <span aria-hidden="true">·</span>
                <span>
                  {customLayoutMode === 'adaptive_freeform'
                    ? '自由自适应排版'
                    : '套用已保存永久模板'}
                </span>
              </>
            ) : (
              <>
                <span>{activeDomainCfg.label}在册 {domainAssets.length} 台</span>
                <span aria-hidden="true">·</span>
                <span>待补打队列 {selectedQueue.length} 台</span>
                <span aria-hidden="true">·</span>
                <span>集中维护 60×40 / 50×30 永久医院模板</span>
              </>
            )}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3 shrink-0">
          <div className="inline-flex items-center p-1 bg-slate-100 rounded-lg">
            <button
              type="button"
              onClick={() => setPrimaryMode('custom_freeform')}
              className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                primaryMode === 'custom_freeform'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              自由自定义打印
            </button>
            <button
              type="button"
              onClick={() => setPrimaryMode('ledger_reprint')}
              className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                primaryMode === 'ledger_reprint'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              跨台账补打与永久模板
            </button>
          </div>

          {primaryMode === 'ledger_reprint' && onOpenIntake && (
            <button
              type="button"
              onClick={() => onOpenIntake(domain)}
              className="px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              前往{activeDomainCfg.shortLabel}批量入库
            </button>
          )}
        </div>
      </div>

      {/* ==================== 主体工作区 ==================== */}
      {primaryMode === 'custom_freeform' ? (
        <div className="flex-1 min-h-0 grid grid-cols-1 xl:grid-cols-[400px_minmax(0,1fr)] gap-4">
          {/* 左侧：自由内容编辑器 / 批量连号 / Excel粘贴 + 打印队列 */}
          <section className="bg-white border border-slate-200 rounded-xl flex flex-col min-h-[440px] xl:min-h-0 overflow-hidden">
            {/* 录入方式分段条 */}
            <div className="px-4 py-3 border-b border-slate-200 space-y-3 shrink-0">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-xs font-semibold text-slate-900">1. 编排自定义标签内容</h2>
                <div className="inline-flex items-center p-0.5 bg-slate-100 rounded-lg">
                  <button
                    type="button"
                    onClick={() => setCustomLayoutMode('adaptive_freeform')}
                    className={`px-2 py-1 text-[11px] font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                      customLayoutMode === 'adaptive_freeform'
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    自适应排版
                  </button>
                  <button
                    type="button"
                    onClick={() => setCustomLayoutMode('saved_permanent')}
                    className={`px-2 py-1 text-[11px] font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                      customLayoutMode === 'saved_permanent'
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    套用永久模板
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-3 gap-1 p-1 bg-slate-100 rounded-lg">
                <button
                  type="button"
                  onClick={() => setCustomInputMode('single')}
                  className={`inline-flex items-center justify-center gap-1.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                    customInputMode === 'single'
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <PenLine className="w-3.5 h-3.5" />
                  单张编辑
                </button>
                <button
                  type="button"
                  onClick={() => setCustomInputMode('sequence')}
                  className={`inline-flex items-center justify-center gap-1.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                    customInputMode === 'sequence'
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <Hash className="w-3.5 h-3.5" />
                  批量连号
                </button>
                <button
                  type="button"
                  onClick={() => setCustomInputMode('paste')}
                  className={`inline-flex items-center justify-center gap-1.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                    customInputMode === 'paste'
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <ClipboardPaste className="w-3.5 h-3.5" />
                  Excel 粘贴
                </button>
              </div>
            </div>

            {/* 可滚动表单区 */}
            <div className="flex-1 min-h-0 overflow-y-auto px-4 py-3.5 space-y-4">
              {customNotice && (
                <div className="px-3 py-2 text-xs text-slate-700 bg-slate-50 border border-slate-200 rounded-lg flex items-center justify-between gap-2">
                  <span className="leading-relaxed">{customNotice}</span>
                  <button
                    type="button"
                    onClick={() => setCustomNotice(null)}
                    className="text-slate-400 hover:text-slate-700 text-[11px] shrink-0 cursor-pointer"
                  >
                    关闭
                  </button>
                </div>
              )}

              {/* 子模式 1：单张自由编辑 */}
              {customInputMode === 'single' && (
                <div className="space-y-3.5">
                  <div>
                    <div className="text-[11px] font-medium text-slate-500 mb-1.5">
                      医院常用贴纸一键预设
                    </div>
                    <div className="grid grid-cols-2 gap-1.5">
                      {HOSPITAL_CUSTOM_LABEL_PRESETS.map((preset) => {
                        const isActive = activePresetId === preset.id;
                        return (
                          <button
                            key={preset.id}
                            type="button"
                            onClick={() => handleApplyPreset(preset.id)}
                            className={`text-left px-2.5 py-2 rounded-lg border text-xs transition-colors cursor-pointer ${
                              isActive
                                ? 'border-slate-900 bg-slate-900 text-white'
                                : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                            }`}
                          >
                            <div className="font-medium truncate">{preset.label}</div>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div className="space-y-2.5 pt-1 border-t border-slate-100">
                    <div>
                      <label className="block text-[11px] font-medium text-slate-600 mb-1">
                        抬头文字（可选，居中加粗）
                      </label>
                      <input
                        type="text"
                        value={singleDraft.header}
                        onChange={(e) =>
                          setSingleDraft((prev) => ({ ...prev, header: e.target.value }))
                        }
                        placeholder="如：五莲县人民医院 · 设备状态警示"
                        className="w-full px-3 py-1.5 text-xs bg-white border border-slate-200 rounded-lg text-slate-900 focus:outline-none focus:border-slate-400"
                      />
                    </div>

                    <div>
                      <label className="block text-[11px] font-medium text-slate-600 mb-1">
                        主标题（醒目大字）
                      </label>
                      <input
                        type="text"
                        value={singleDraft.title}
                        onChange={(e) =>
                          setSingleDraft((prev) => ({ ...prev, title: e.target.value }))
                        }
                        placeholder="如：故障停用 · 待维修 / A区-01层-01位"
                        className="w-full px-3 py-1.5 text-xs font-medium bg-white border border-slate-200 rounded-lg text-slate-900 focus:outline-none focus:border-slate-400"
                      />
                    </div>

                    <div>
                      <label className="block text-[11px] font-medium text-slate-600 mb-1">
                        明细行 1（留空自动隐藏）
                      </label>
                      <input
                        type="text"
                        value={singleDraft.line1}
                        onChange={(e) =>
                          setSingleDraft((prev) => ({ ...prev, line1: e.target.value }))
                        }
                        placeholder="如：使用科室 / 起始端 / 备件名称"
                        className="w-full px-3 py-1.5 text-xs bg-white border border-slate-200 rounded-lg text-slate-900 focus:outline-none focus:border-slate-400"
                      />
                    </div>

                    <div>
                      <label className="block text-[11px] font-medium text-slate-600 mb-1">
                        明细行 2（留空自动隐藏）
                      </label>
                      <input
                        type="text"
                        value={singleDraft.line2}
                        onChange={(e) =>
                          setSingleDraft((prev) => ({ ...prev, line2: e.target.value }))
                        }
                        placeholder="如：规格参数 / 目标端 / 故障说明"
                        className="w-full px-3 py-1.5 text-xs bg-white border border-slate-200 rounded-lg text-slate-900 focus:outline-none focus:border-slate-400"
                      />
                    </div>

                    <div>
                      <label className="block text-[11px] font-medium text-slate-600 mb-1">
                        明细行 3（留空自动隐藏）
                      </label>
                      <input
                        type="text"
                        value={singleDraft.line3}
                        onChange={(e) =>
                          setSingleDraft((prev) => ({ ...prev, line3: e.target.value }))
                        }
                        placeholder="如：日期 / 责任人 / 编号"
                        className="w-full px-3 py-1.5 text-xs bg-white border border-slate-200 rounded-lg text-slate-900 focus:outline-none focus:border-slate-400"
                      />
                    </div>

                    <div>
                      <label className="block text-[11px] font-medium text-slate-600 mb-1">
                        底部小字（可选）
                      </label>
                      <input
                        type="text"
                        value={singleDraft.footer}
                        onChange={(e) =>
                          setSingleDraft((prev) => ({ ...prev, footer: e.target.value }))
                        }
                        placeholder="如：医疗设备科 · 24H应急值班"
                        className="w-full px-3 py-1.5 text-xs bg-white border border-slate-200 rounded-lg text-slate-900 focus:outline-none focus:border-slate-400"
                      />
                    </div>

                    {/* 自定义二维码开关与内容 */}
                    <div className="pt-2 border-t border-slate-100 space-y-2">
                      <label className="flex items-center justify-between gap-2 cursor-pointer">
                        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-800">
                          <QrCode className="w-3.5 h-3.5 text-slate-600" />
                          包含自定义二维码
                        </span>
                        <input
                          type="checkbox"
                          checked={singleDraft.includeQr}
                          onChange={(e) =>
                            setSingleDraft((prev) => ({
                              ...prev,
                              includeQr: e.target.checked,
                              qrContent:
                                e.target.checked && !prev.qrContent
                                  ? prev.title || 'CUSTOM-TAG'
                                  : prev.qrContent
                            }))
                          }
                          className="w-4 h-4 accent-slate-900 rounded cursor-pointer"
                        />
                      </label>
                      {singleDraft.includeQr && (
                        <input
                          type="text"
                          value={singleDraft.qrContent}
                          onChange={(e) =>
                            setSingleDraft((prev) => ({ ...prev, qrContent: e.target.value }))
                          }
                          placeholder="输入任意网址、文本、编号或 Wi-Fi 编码"
                          className="w-full px-3 py-1.5 text-xs font-mono bg-slate-50 border border-slate-200 rounded-lg text-slate-900 focus:outline-none focus:bg-white focus:border-slate-400"
                        />
                      )}
                    </div>

                    <div className="pt-1 flex items-center gap-2">
                      <button
                        type="button"
                        onClick={handleAddDraftToQueue}
                        className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg transition-colors cursor-pointer whitespace-nowrap"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        加入多张批打队列
                      </button>
                    </div>
                  </div>
                </div>
              )}

              {/* 子模式 2：批量连号生成 */}
              {customInputMode === 'sequence' && (
                <div className="space-y-3">
                  <div className="text-xs text-slate-600 bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 font-mono tabular-nums">
                    预览范围：{seqPreviewRange.first} … {seqPreviewRange.last}（共{' '}
                    {seqPreviewRange.safeCount} 张）
                  </div>

                  <div className="grid grid-cols-2 gap-2.5">
                    <div>
                      <label className="block text-[11px] font-medium text-slate-600 mb-1">
                        编号前缀
                      </label>
                      <input
                        type="text"
                        value={seqPrefix}
                        onChange={(e) => setSeqPrefix(e.target.value)}
                        placeholder="如：ICU-网口-"
                        className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-200 rounded-lg text-slate-900"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-medium text-slate-600 mb-1">
                        编号后缀（可选）
                      </label>
                      <input
                        type="text"
                        value={seqSuffix}
                        onChange={(e) => setSeqSuffix(e.target.value)}
                        placeholder="如：位 / 号"
                        className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-200 rounded-lg text-slate-900"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-3 gap-2">
                    <div>
                      <label className="block text-[11px] font-medium text-slate-600 mb-1">
                        起始号
                      </label>
                      <input
                        type="number"
                        min={0}
                        value={seqStart}
                        onChange={(e) => setSeqStart(Number(e.target.value) || 0)}
                        className="w-full px-2.5 py-1.5 text-xs font-mono tabular-nums bg-white border border-slate-200 rounded-lg text-slate-900"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-medium text-slate-600 mb-1">
                        生成张数
                      </label>
                      <input
                        type="number"
                        min={1}
                        max={200}
                        value={seqCount}
                        onChange={(e) => setSeqCount(Number(e.target.value) || 1)}
                        className="w-full px-2.5 py-1.5 text-xs font-mono tabular-nums bg-white border border-slate-200 rounded-lg text-slate-900"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-medium text-slate-600 mb-1">
                        补零位数
                      </label>
                      <input
                        type="number"
                        min={1}
                        max={6}
                        value={seqPad}
                        onChange={(e) => setSeqPad(Number(e.target.value) || 2)}
                        className="w-full px-2.5 py-1.5 text-xs font-mono tabular-nums bg-white border border-slate-200 rounded-lg text-slate-900"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-[11px] font-medium text-slate-600 mb-1">
                      公共抬头文字
                    </label>
                    <input
                      type="text"
                      value={seqHeader}
                      onChange={(e) => setSeqHeader(e.target.value)}
                      className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-200 rounded-lg text-slate-900"
                    />
                  </div>

                  <div>
                    <label className="block text-[11px] font-medium text-slate-600 mb-1">
                      明细行 1（可用 {'{code}'} 或 {'{no}'} 变量）
                    </label>
                    <input
                      type="text"
                      value={seqLine1}
                      onChange={(e) => setSeqLine1(e.target.value)}
                      className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-200 rounded-lg text-slate-900"
                    />
                  </div>

                  <div>
                    <label className="block text-[11px] font-medium text-slate-600 mb-1">
                      明细行 2（可选）
                    </label>
                    <input
                      type="text"
                      value={seqLine2}
                      onChange={(e) => setSeqLine2(e.target.value)}
                      className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-200 rounded-lg text-slate-900"
                    />
                  </div>

                  <div>
                    <label className="block text-[11px] font-medium text-slate-600 mb-1">
                      底部小字（可选）
                    </label>
                    <input
                      type="text"
                      value={seqFooter}
                      onChange={(e) => setSeqFooter(e.target.value)}
                      className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-200 rounded-lg text-slate-900"
                    />
                  </div>

                  <div className="pt-1 border-t border-slate-100 space-y-2">
                    <label className="flex items-center justify-between gap-2 cursor-pointer">
                      <span className="text-xs font-medium text-slate-800">每张生成独立二维码</span>
                      <input
                        type="checkbox"
                        checked={seqIncludeQr}
                        onChange={(e) => setSeqIncludeQr(e.target.checked)}
                        className="w-4 h-4 accent-slate-900 cursor-pointer"
                      />
                    </label>
                    {seqIncludeQr && (
                      <input
                        type="text"
                        value={seqQrTemplate}
                        onChange={(e) => setSeqQrTemplate(e.target.value)}
                        placeholder="如：BIN:{code} 或 https://.../bin/{no}"
                        className="w-full px-2.5 py-1.5 text-xs font-mono bg-slate-50 border border-slate-200 rounded-lg text-slate-900"
                      />
                    )}
                  </div>

                  <div className="flex items-center gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => handleGenerateSequence(true)}
                      className="flex-1 px-3 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg transition-colors cursor-pointer whitespace-nowrap"
                    >
                      生成并替换队列
                    </button>
                    <button
                      type="button"
                      onClick={() => handleGenerateSequence(false)}
                      className="px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg transition-colors cursor-pointer whitespace-nowrap"
                    >
                      追加队列
                    </button>
                  </div>
                </div>
              )}

              {/* 子模式 3：Excel / 多行自由粘贴 */}
              {customInputMode === 'paste' && (
                <div className="space-y-3">
                  <div className="text-[11px] text-slate-500 leading-relaxed">
                    直接从 Excel 复制或逐行输入，每行生成 1 张标签。支持多列（Tab 或逗号分隔）：
                    <span className="font-mono text-slate-700">
                      {' '}
                      主标题, 明细行1, 明细行2, 明细行3, 二维码内容
                    </span>
                  </div>

                  <textarea
                    rows={6}
                    value={pasteText}
                    onChange={(e) => setPasteText(e.target.value)}
                    placeholder={`示例：\n血氧探头（成人）, A区-01层-01位, 适用迈瑞监护仪, 库存≥5条\n心电导联线（5导）, A区-01层-02位, 适用迈瑞/飞利浦, 库存≥5条`}
                    className="w-full p-2.5 text-xs font-mono bg-slate-50 border border-slate-200 rounded-lg text-slate-900 placeholder:text-slate-400 focus:outline-none focus:bg-white focus:border-slate-400"
                  />

                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="block text-[11px] font-medium text-slate-600 mb-1">
                        统一抬头（可选）
                      </label>
                      <input
                        type="text"
                        value={pasteHeader}
                        onChange={(e) => setPasteHeader(e.target.value)}
                        className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-200 rounded-lg text-slate-900"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-medium text-slate-600 mb-1">
                        统一底部（可选）
                      </label>
                      <input
                        type="text"
                        value={pasteFooter}
                        onChange={(e) => setPasteFooter(e.target.value)}
                        className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-200 rounded-lg text-slate-900"
                      />
                    </div>
                  </div>

                  <label className="flex items-center justify-between gap-2 cursor-pointer">
                    <span className="text-xs text-slate-700">无第 5 列时默认将主标题转为二维码</span>
                    <input
                      type="checkbox"
                      checked={pasteIncludeQr}
                      onChange={(e) => setPasteIncludeQr(e.target.checked)}
                      className="w-4 h-4 accent-slate-900 cursor-pointer"
                    />
                  </label>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => handleApplyPaste(true)}
                      className="flex-1 px-3 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg transition-colors cursor-pointer whitespace-nowrap"
                    >
                      解析并替换队列
                    </button>
                    <button
                      type="button"
                      onClick={() => handleApplyPaste(false)}
                      className="px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg transition-colors cursor-pointer whitespace-nowrap"
                    >
                      追加队列
                    </button>
                  </div>
                </div>
              )}

              {/* 已加入队列预览清单 */}
              <div className="pt-3 border-t border-slate-200 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-slate-800 font-mono tabular-nums">
                    当前批打队列 ({customQueue.length} 张)
                  </span>
                  {customQueue.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setCustomQueue([])}
                      className="inline-flex items-center gap-1 text-[11px] text-slate-500 hover:text-rose-600 cursor-pointer"
                    >
                      <Trash2 className="w-3 h-3" />
                      清空队列
                    </button>
                  )}
                </div>

                {customQueue.length === 0 ? (
                  <p className="text-[11px] text-slate-500">
                    队列为空时，右侧直接实时预览并打印当前单张草稿；需要连打多张不同内容时可加入队列或使用批量连号 / Excel 粘贴。
                  </p>
                ) : (
                  <div className="max-h-48 overflow-y-auto border border-slate-200 rounded-lg divide-y divide-slate-100">
                    {customQueue.map((item, idx) => (
                      <div
                        key={item.id}
                        className="px-2.5 py-2 flex items-center justify-between gap-2 hover:bg-slate-50"
                      >
                        <button
                          type="button"
                          onClick={() => handleLoadQueueItemToEditor(item)}
                          className="min-w-0 flex-1 text-left cursor-pointer"
                          title="点击载入上方单张编辑器微调"
                        >
                          <div className="text-xs font-medium text-slate-900 truncate font-mono tabular-nums">
                            {idx + 1}. {item.title}
                          </div>
                          {(item.line1 || item.line2) && (
                            <div className="text-[11px] text-slate-500 truncate">
                              {[item.line1, item.line2].filter(Boolean).join(' · ')}
                            </div>
                          )}
                        </button>
                        <button
                          type="button"
                          onClick={() => handleRemoveCustomItem(item.id)}
                          aria-label="删除该条标签"
                          className="p-1 text-slate-400 hover:text-rose-600 cursor-pointer shrink-0"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </section>

          {/* 右侧：实时可视化排版 + 精臣热敏 / 系统驱动 / A4 自由打印工作台 */}
          <section className="min-w-0 min-h-[560px] xl:min-h-0 flex flex-col">
            <QrLabelModal
              isOpen={true}
              embedded={true}
              hideCaoliaoMintBanner={true}
              headerTitle={
                customQueue.length > 0
                  ? `2. 自由自定义批量打印（队列 ${customQueue.length} 张）`
                  : `2. 自由自定义实时预览与打印（${singleDraft.title || '未命名标签'}）`
              }
              customSubtitle={
                customLayoutMode === 'adaptive_freeform'
                  ? '自适应自由贴纸排版 · 自动隐藏空行并适配 60×40 / 50×30 / 50×25 等任意纸张，不覆盖您的永久医院模板'
                  : '已切换为「套用永久模板」模式 · 可直接使用已保存的医院标准模板打印自定义内容'
              }
              adaptiveTemplateFactory={
                customLayoutMode === 'adaptive_freeform' ? adaptiveTemplateFactory : undefined
              }
              adaptiveTemplateKey={
                customLayoutMode === 'adaptive_freeform' ? adaptiveTemplateKey : undefined
              }
              onClose={() => {}}
              equipmentList={customPrintableList}
            />
          </section>
        </div>
      ) : (
        /* ==================== 模式二：跨台账补打与永久模板维护 ==================== */
        <div className="flex-1 min-h-0 grid grid-cols-1 xl:grid-cols-[364px_minmax(0,1fr)] gap-4">
          <section className="bg-white border border-slate-200 rounded-xl flex flex-col min-h-[380px] xl:min-h-0 overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-200 space-y-2.5 shrink-0">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-xs font-semibold text-slate-900">1. 选择跨台账补打资产</h2>
                <div className="flex items-center gap-2 text-xs">
                  <span className="text-slate-500 font-mono tabular-nums">
                    已选 {selectedQueue.length}
                  </span>
                  {selectedQueue.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setSelectedIds([])}
                      className="inline-flex items-center gap-1 text-slate-600 hover:text-rose-600 cursor-pointer whitespace-nowrap"
                    >
                      <Trash2 className="w-3 h-3" />
                      清空
                    </button>
                  )}
                </div>
              </div>

              {/* 资产域切换 */}
              <div className="grid grid-cols-3 gap-1 p-1 bg-slate-100 rounded-lg">
                {PRINT_DOMAIN_LIST.map((cfg) => {
                  const active = domain === cfg.id;
                  const countVal =
                    cfg.id === 'terminal' && !hasLoadedTerminals
                      ? ''
                      : ` ${domainCounts[cfg.id]}`;
                  return (
                    <button
                      key={cfg.id}
                      type="button"
                      onClick={() => handleSwitchDomain(cfg.id)}
                      className={`py-1.5 text-[11px] font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                        active
                          ? 'bg-white text-slate-900 shadow-xs'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      {cfg.shortLabel}
                      <span className="font-mono tabular-nums opacity-75">{countVal}</span>
                    </button>
                  );
                })}
              </div>

              <div className="relative">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={keyword}
                  onChange={(e) => setKeyword(e.target.value)}
                  placeholder={
                    domain === 'terminal'
                      ? '搜索终端名称、SN、IP、主机名、科室...'
                      : '搜索设备名称、型号、SN、资产编号、科室...'
                  }
                  className="w-full pl-8 pr-3 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-lg text-slate-900 placeholder:text-slate-400 focus:outline-none focus:bg-white focus:border-slate-400"
                />
              </div>

              <div className="flex items-center gap-2">
                <select
                  value={departmentFilter}
                  onChange={(e) => setDepartmentFilter(e.target.value)}
                  aria-label="按科室筛选"
                  className="flex-1 min-w-0 px-2.5 py-1.5 text-xs bg-white border border-slate-200 rounded-lg text-slate-700 focus:outline-none focus:border-slate-400"
                >
                  <option value="all">全部科室</option>
                  {departmentOptions.map((dept) => (
                    <option key={dept} value={dept}>
                      {dept}
                    </option>
                  ))}
                </select>

                <div className="inline-flex items-center p-0.5 bg-slate-100 rounded-lg shrink-0">
                  {(
                    [
                      { id: 'all', label: '全部' },
                      { id: 'coded', label: '已生码' },
                      { id: 'uncoded', label: '未生码' }
                    ] as const
                  ).map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setCodeFilter(opt.id)}
                      className={`px-2 py-1 text-[11px] font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                        codeFilter === opt.id
                          ? 'bg-white text-slate-900 shadow-xs'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex items-center justify-between gap-2 pt-1 text-[11px] text-slate-500">
                <span className="font-mono tabular-nums">
                  匹配 {filteredAssets.length} 台
                  {filteredAssets.length > 120 ? '（展示前 120 条）' : ''}
                </span>
                <div className="flex items-center gap-2.5">
                  {domain === 'terminal' && (
                    <button
                      type="button"
                      onClick={fetchTerminals}
                      disabled={isLoadingTerminals}
                      className="inline-flex items-center gap-1 text-slate-600 hover:text-slate-900 cursor-pointer whitespace-nowrap"
                    >
                      <RefreshCw className={`w-3 h-3 ${isLoadingTerminals ? 'animate-spin' : ''}`} />
                      刷新
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={handleSelectVisible}
                    disabled={visibleAssets.length === 0}
                    className="text-slate-700 font-medium hover:text-slate-950 disabled:opacity-40 cursor-pointer whitespace-nowrap"
                  >
                    勾选前 {Math.min(visibleAssets.length, 50)} 台
                  </button>
                </div>
              </div>
            </div>

            <div className="flex-1 min-h-0 overflow-y-auto divide-y divide-slate-100">
              {domain === 'terminal' && isLoadingTerminals && !hasLoadedTerminals ? (
                <div className="p-6 text-center text-xs text-slate-500 flex flex-col items-center gap-2">
                  <RefreshCw className="w-4 h-4 animate-spin text-slate-400" />
                  <span>正在加载院内电脑及 PDA 终端台账...</span>
                </div>
              ) : domain === 'terminal' && terminalLoadError ? (
                <div className="p-6 text-center text-xs text-rose-600 space-y-2">
                  <p>{terminalLoadError}</p>
                  <button
                    type="button"
                    onClick={fetchTerminals}
                    className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg cursor-pointer"
                  >
                    重新加载
                  </button>
                </div>
              ) : visibleAssets.length === 0 ? (
                <div className="p-8 text-center text-xs text-slate-500 space-y-2">
                  <p className="font-medium text-slate-700">当前筛选条件下暂无资产</p>
                  <p>右侧仍可直接调试精臣打印机或编辑并保存全院永久模板。</p>
                </div>
              ) : (
                visibleAssets.map((item) => {
                  const checked = selectedIdSet.has(item.id);
                  const coded = hasRealCaoliaoCode(item);
                  const extra = item as MedicalEquipment & Record<string, unknown>;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => toggleSelectOne(item.id)}
                      className={`w-full text-left px-4 py-2.5 flex items-start gap-2.5 transition-colors cursor-pointer ${
                        checked ? 'bg-slate-50' : 'hover:bg-slate-50/70'
                      }`}
                    >
                      <span className="mt-0.5 text-slate-500 shrink-0">
                        {checked ? (
                          <CheckSquare className="w-4 h-4 text-slate-900" />
                        ) : (
                          <Square className="w-4 h-4 text-slate-300" />
                        )}
                      </span>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-medium text-slate-900 truncate">
                            {item.name}
                          </span>
                          <span
                            className={`text-[11px] shrink-0 font-medium ${
                              coded ? 'text-emerald-700' : 'text-amber-700'
                            }`}
                          >
                            {coded ? '已有活码' : '未生码'}
                          </span>
                        </div>
                        <div className="mt-0.5 text-[11px] text-slate-500 truncate flex items-center gap-1.5 font-mono tabular-nums">
                          <span className="font-sans">{item.department || '未分配科室'}</span>
                          <span aria-hidden="true">·</span>
                          <span>{item.model || '-'}</span>
                          {domain === 'terminal' && extra.ipAddress && extra.ipAddress !== '-' ? (
                            <>
                              <span aria-hidden="true">·</span>
                              <span>{String(extra.ipAddress)}</span>
                            </>
                          ) : item.sn && item.sn !== '-' ? (
                            <>
                              <span aria-hidden="true">·</span>
                              <span>SN:{item.sn}</span>
                            </>
                          ) : null}
                        </div>
                      </div>
                    </button>
                  );
                })
              )}
            </div>
          </section>

          <section className="min-w-0 min-h-[560px] xl:min-h-0 flex flex-col">
            <QrLabelModal
              isOpen={true}
              embedded={true}
              isSamplePreview={isLedgerSampleMode}
              headerTitle={
                isLedgerSampleMode
                  ? `2. 永久模板维护与打印机调试 · ${activeDomainCfg.label}`
                  : `2. ${activeDomainCfg.label}标牌补打工作台（已选 ${selectedQueue.length} 台）`
              }
              onClose={() => {}}
              equipmentList={ledgerWorkbenchList}
              caoliaoTemplateId={activeDomainCfg.caoliaoTemplateId}
              mintEndpoint={activeDomainCfg.mintEndpoint}
              mintPayloadKey={activeDomainCfg.mintPayloadKey}
              onEquipmentUpdated={handleLedgerWorkbenchUpdated}
            />
          </section>
        </div>
      )}
    </div>
  );
};
