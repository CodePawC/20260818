import React, { useMemo, useRef, useState } from 'react';
import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  Bold,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Database,
  Eye,
  EyeOff,
  FilePlus2,
  Grid,
  Italic,
  Minus,
  Plus,
  RefreshCw,
  RotateCcw,
  Save,
  Search,
  Trash2,
  Type,
  Usb,
  Wifi,
  X
} from 'lucide-react';
import {
  BadgePrintItem,
  BadgeSizePresetId,
  SystemDriverPageSizeMode,
  SystemDriverPrinterProfile,
  getBadgeSizePreset
} from '../utils/badgePrintEngine';
import {
  B32FontFamilyId,
  B32LabelTemplate,
  B32TemplateElement,
  B32TemplateVariableDef,
  B32_FONT_OPTIONS,
  B32_TEMPLATE_VARIABLES,
  NIIMBOT_CONSUMABLE_PRESETS,
  NIIMBOT_PAPER_TYPE_OPTIONS,
  NIIMBOT_PRINTER_MODELS,
  NIIMBOT_ROTATE_OPTIONS,
  NiimbotB32Settings,
  NiimbotConsumablePreset,
  NiimbotPaperType,
  NiimbotPrintMode,
  NiimbotPrinterModelId,
  NiimbotRotate,
  NiimbotSdkState,
  SavedB32TemplateRecord,
  getB32FontCss,
  getNiimbotPrinterProfile,
  resolveB32FieldValue,
  resolveB32TextTemplate
} from '../utils/niimbotB32Sdk';

interface B32PrintWorkspaceProps {
  workspaceMode?: 'niimbot_sdk' | 'system_driver';
  systemPrinters?: SystemDriverPrinterProfile[];
  activeSystemPrinterId?: string;
  onSelectSystemPrinter?: (id: string) => void;
  onAddSystemPrinter?: (name: string, note?: string) => void;
  onDeleteSystemPrinter?: (id: string) => void;
  systemPageSizeMode?: SystemDriverPageSizeMode;
  onSystemPageSizeModeChange?: (mode: SystemDriverPageSizeMode) => void;
  items: BadgePrintItem[];
  sizePreset: BadgeSizePresetId;
  copies: number;
  onCopiesChange: (copies: number) => void;
  settings: NiimbotB32Settings;
  onSettingsChange: (patch: Partial<NiimbotB32Settings>) => void;
  onSelectConsumable: (preset: NiimbotConsumablePreset) => void;
  customPaperPresets: NiimbotConsumablePreset[];
  onAddCustomPaper: (preset: NiimbotConsumablePreset) => void;
  onDeleteCustomPaper: (id: string) => void;
  b32State: NiimbotSdkState;
  onConnectB32: () => void;
  onDisconnectB32: () => void;
  onSwitchPrinter: (printerName: string) => void;
  onPrinterModelChange: (modelId: NiimbotPrinterModelId) => void;
  onScanWifiPrinters?: () => void;
  onConnectWifiPrinter?: (deviceName: string, tcpPort: number) => void;
  isScanningWifi?: boolean;
  template: B32LabelTemplate;
  onTemplateChange: (next: B32LabelTemplate) => void;
  onResetTemplate: () => void;
  savedTemplates: SavedB32TemplateRecord[];
  activeTemplateId: string | null;
  hasUnsavedTemplateChanges: boolean;
  isSavingConfig: boolean;
  onSelectSavedTemplate: (id: string | null) => void;
  onSaveCurrentTemplate: (name?: string) => void;
  onSaveAsNewTemplate: (name: string) => void;
  onDeleteSavedTemplate: (id: string) => void;
  isGeneratingPreview: boolean;
  onGenerateSdkPreview: () => void;
  showTrace: boolean;
  onToggleTrace: () => void;
  isImageOnlyMode: boolean;
}

type DragMode = 'move' | 'resize';
type FieldPickerMode = 'insert' | 'new_row';
type FieldGroupFilter = '全部' | B32TemplateVariableDef['group'];

interface DragSession {
  elementId: string;
  mode: DragMode;
  startClientX: number;
  startClientY: number;
  originX: number;
  originY: number;
  originW: number;
  originH: number;
  isQr: boolean;
}

const FIELD_GROUPS: FieldGroupFilter[] = [
  '全部',
  '基础标识',
  '科室位置',
  '分类资质',
  '厂家采购',
  '计量运维',
  '终端硬件'
];

const QUICK_FIELD_KEYS = ['name', 'model', 'department', 'manufacturer', 'enableDate', 'assetNo'];

function round1(n: number): number {
  return Math.round(n * 10) / 10;
}

function clampMm(n: number, min: number, max: number): number {
  return round1(Math.max(min, Math.min(max, n)));
}

export const B32PrintWorkspace: React.FC<B32PrintWorkspaceProps> = ({
  workspaceMode = 'niimbot_sdk',
  systemPrinters = [],
  activeSystemPrinterId,
  onSelectSystemPrinter,
  onAddSystemPrinter,
  onDeleteSystemPrinter,
  systemPageSizeMode = 'driver_managed',
  onSystemPageSizeModeChange,
  items,
  sizePreset,
  copies,
  onCopiesChange,
  settings,
  onSettingsChange,
  onSelectConsumable,
  customPaperPresets,
  onAddCustomPaper,
  onDeleteCustomPaper,
  b32State,
  onConnectB32,
  onDisconnectB32,
  onSwitchPrinter,
  onPrinterModelChange,
  onScanWifiPrinters,
  onConnectWifiPrinter,
  isScanningWifi = false,
  template,
  onTemplateChange,
  onResetTemplate,
  savedTemplates,
  activeTemplateId,
  hasUnsavedTemplateChanges,
  isSavingConfig,
  onSelectSavedTemplate,
  onSaveCurrentTemplate,
  onSaveAsNewTemplate,
  onDeleteSavedTemplate,
  isGeneratingPreview,
  onGenerateSdkPreview,
  showTrace,
  onToggleTrace,
  isImageOnlyMode
}) => {
  const isSystemDriverMode = workspaceMode === 'system_driver';
  const printerProfile = getNiimbotPrinterProfile(settings.printerModel);
  const [previewIdx, setPreviewIdx] = useState(0);
  const [selectedId, setSelectedId] = useState<string | null>('header_title');
  const [showOffsetSection, setShowOffsetSection] = useState<boolean>(
    () => (settings.offsetXMm || 0) !== 0 || (settings.offsetYMm || 0) !== 0
  );
  const [showGrid, setShowGrid] = useState(true);

  // 系统驱动打印机配置方案新增表单
  const [showAddSysPrinter, setShowAddSysPrinter] = useState(false);
  const [sysPrinterName, setSysPrinterName] = useState('');
  const [sysPrinterNote, setSysPrinterNote] = useState('');

  // 自定义纸张规格表单
  const [showCustomPaperForm, setShowCustomPaperForm] = useState(false);
  const [cpName, setCpName] = useState('');
  const [cpWidthMm, setCpWidthMm] = useState('50');
  const [cpHeightMm, setCpHeightMm] = useState('30');
  const [cpMaterial, setCpMaterial] = useState('白色热转印纸');
  const [cpColor, setCpColor] = useState<'white' | 'yellow'>('white');
  const [cpPaperType, setCpPaperType] = useState<NiimbotPaperType>(1);
  const [cpDensity, setCpDensity] = useState(String(printerProfile.defaultDensity));
  const [cpError, setCpError] = useState<string | null>(null);
  const [confirmDeletePaperId, setConfirmDeletePaperId] = useState<string | null>(null);

  // 永久模板保存/另存为/删除状态
  const [templateNameDialogMode, setTemplateNameDialogMode] = useState<'save' | 'save_as' | null>(null);
  const [templateNameInput, setTemplateNameInput] = useState('');
  const [confirmDeleteTpl, setConfirmDeleteTpl] = useState(false);

  // 任意字段选择器状态
  const [fieldPickerMode, setFieldPickerMode] = useState<FieldPickerMode | null>(null);
  const [fieldSearch, setFieldSearch] = useState('');
  const [fieldGroup, setFieldGroup] = useState<FieldGroupFilter>('全部');
  const [includeFieldPrefix, setIncludeFieldPrefix] = useState(true);

  const dragRef = useRef<DragSession | null>(null);
  const textInputRef = useRef<HTMLInputElement | null>(null);

  const safeIdx = Math.min(previewIdx, Math.max(0, items.length - 1));
  const activeItem = items[safeIdx] || items[0];
  const preset = getBadgeSizePreset(sizePreset);

  const allConsumables = useMemo(
    () => [...NIIMBOT_CONSUMABLE_PRESETS, ...customPaperPresets],
    [customPaperPresets]
  );

  // 动态缩放画布，让不同尺寸在预览区中保持舒适可拖拽尺寸
  const pxPerMm = useMemo(() => {
    const maxW = 420;
    const maxH = 260;
    return Math.min(maxW / preset.widthMm, maxH / preset.heightMm, 8.2);
  }, [preset.widthMm, preset.heightMm]);

  const canvasW = Math.round(preset.widthMm * pxPerMm);
  const canvasH = Math.round(preset.heightMm * pxPerMm);

  const activeConsumable = allConsumables.find(
    (c) => c.id === settings.consumableId || c.sizePreset === sizePreset
  );
  const isYellowPaper =
    activeConsumable?.paperColor === 'yellow' ||
    template.paperColor === 'yellow' ||
    preset.paperColor === 'yellow' ||
    sizePreset === '50x25';

  const selectedElement = useMemo(
    () => template.elements.find((e) => e.id === selectedId) || null,
    [template.elements, selectedId]
  );

  const activeSavedTemplate = useMemo(
    () => savedTemplates.find((t) => t.id === activeTemplateId) || null,
    [savedTemplates, activeTemplateId]
  );

  const filteredVariables = useMemo(() => {
    const q = fieldSearch.trim().toLowerCase();
    return B32_TEMPLATE_VARIABLES.filter((v) => {
      if (fieldGroup !== '全部' && v.group !== fieldGroup) return false;
      if (!q) return true;
      const previewVal = activeItem ? resolveB32FieldValue(v.key, activeItem).toLowerCase() : '';
      return (
        v.label.toLowerCase().includes(q) ||
        v.key.toLowerCase().includes(q) ||
        v.group.toLowerCase().includes(q) ||
        previewVal.includes(q)
      );
    });
  }, [fieldGroup, fieldSearch, activeItem]);

  const quickVariables = useMemo(
    () =>
      QUICK_FIELD_KEYS.map((k) => B32_TEMPLATE_VARIABLES.find((v) => v.key === k)).filter(
        (v): v is B32TemplateVariableDef => Boolean(v)
      ),
    []
  );

  const updateElement = (id: string, patch: Partial<B32TemplateElement>) => {
    onTemplateChange({
      ...template,
      elements: template.elements.map((el) => (el.id === id ? { ...el, ...patch } : el))
    });
  };

  const computeNextTextY = (): number => {
    const visibleTextEls = template.elements.filter(
      (e) => e.visible && e.type === 'text' && e.id !== 'footer_left' && e.id !== 'footer_right'
    );
    if (visibleTextEls.length === 0) return round1(Math.max(1.5, preset.heightMm * 0.3));
    const lowest = Math.max(...visibleTextEls.map((e) => e.y + e.height));
    const candidate = round1(Math.min(lowest + 0.5, preset.heightMm - 5));
    return Math.max(1.5, candidate);
  };

  const handleAddTextElement = (initialLabel = '自定义文本', initialText = '资产归口：医学装备科') => {
    const newId = `custom_text_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`;
    const nextEl: B32TemplateElement = {
      id: newId,
      label: initialLabel,
      type: 'text',
      visible: true,
      x: round1(Math.max(1.5, preset.widthMm * 0.06)),
      y: computeNextTextY(),
      width: round1(Math.min(34, preset.widthMm * 0.56)),
      height: preset.heightMm <= 26 ? 3.5 : 4.2,
      rotate: 0,
      textTemplate: initialText,
      fontFamily: template.defaultFontFamily || 'default',
      fontSize: preset.heightMm <= 26 ? 2.0 : 2.4,
      bold: false,
      italic: false,
      alignH: 0,
      alignV: 1,
      custom: true
    };
    onTemplateChange({
      ...template,
      elements: [...template.elements, nextEl]
    });
    setSelectedId(newId);
  };

  const insertVariableIntoSelected = (variable: B32TemplateVariableDef, withPrefix: boolean) => {
    if (!selectedElement || selectedElement.type !== 'text') return;
    const snippet = withPrefix && variable.prefix ? `${variable.prefix}${variable.token}` : variable.token;
    const current = selectedElement.textTemplate || '';
    const input = textInputRef.current;

    if (input && typeof input.selectionStart === 'number' && typeof input.selectionEnd === 'number') {
      const start = input.selectionStart;
      const end = input.selectionEnd;
      const nextValue = `${current.slice(0, start)}${snippet}${current.slice(end)}`;
      updateElement(selectedElement.id, { textTemplate: nextValue });
      requestAnimationFrame(() => {
        if (textInputRef.current) {
          const caret = start + snippet.length;
          textInputRef.current.focus();
          textInputRef.current.setSelectionRange(caret, caret);
        }
      });
    } else {
      updateElement(selectedElement.id, { textTemplate: `${current}${snippet}` });
    }
  };

  const handlePickField = (variable: B32TemplateVariableDef) => {
    if (fieldPickerMode === 'new_row') {
      const text = includeFieldPrefix && variable.prefix ? `${variable.prefix}${variable.token}` : variable.token;
      handleAddTextElement(variable.label, text);
      setFieldPickerMode(null);
      return;
    }
    insertVariableIntoSelected(variable, includeFieldPrefix);
  };

  const handleApplyFontToAll = (fontFamily: B32FontFamilyId) => {
    onTemplateChange({
      ...template,
      defaultFontFamily: fontFamily,
      elements: template.elements.map((el) =>
        el.type === 'text' ? { ...el, fontFamily } : el
      )
    });
  };

  const handleDeleteElement = (id: string) => {
    onTemplateChange({
      ...template,
      elements: template.elements.filter((e) => e.id !== id)
    });
    if (selectedId === id) {
      setSelectedId(null);
    }
  };

  const handleCreateCustomPaper = (e: React.FormEvent) => {
    e.preventDefault();
    const w = round1(Number(cpWidthMm));
    const h = round1(Number(cpHeightMm));
    const d = Math.round(Number(cpDensity));
    if (!Number.isFinite(w) || w < 15 || w > 150) {
      setCpError('标签宽度须在 15 ~ 150 mm 之间');
      return;
    }
    if (!Number.isFinite(h) || h < 10 || h > 150) {
      setCpError('标签高度须在 10 ~ 150 mm 之间');
      return;
    }
    const safeDensity = Number.isFinite(d)
      ? Math.max(printerProfile.minDensity, Math.min(printerProfile.maxDensity, d))
      : printerProfile.defaultDensity;
    const trimmedName = cpName.trim() || `自定义 ${w}×${h}mm`;
    const paperTypeObj = NIIMBOT_PAPER_TYPE_OPTIONS.find((o) => o.value === cpPaperType);
    const uid = `custom_${Math.round(w)}x${Math.round(h)}_${Date.now().toString(36).slice(-4)}`;

    const newPreset: NiimbotConsumablePreset = {
      id: uid,
      code: trimmedName.slice(0, 32),
      material: (cpMaterial.trim() || (cpColor === 'yellow' ? '黄色热转印纸' : '白色 PVC')).slice(0, 24),
      paperTypeLabel: paperTypeObj?.label || '间隙纸',
      sizePreset: uid,
      widthMm: w,
      heightMm: h,
      paperType: cpPaperType,
      printMode: printerProfile.allowManualPrintMode ? settings.printMode : printerProfile.printMode,
      defaultDensity: safeDensity,
      paperColor: cpColor,
      isCustom: true
    };

    onAddCustomPaper(newPreset);
    setCpError(null);
    setCpName('');
    setShowCustomPaperForm(false);
  };

  const openSaveTemplatePrompt = (mode: 'save' | 'save_as') => {
    if (mode === 'save' && activeSavedTemplate) {
      onSaveCurrentTemplate(activeSavedTemplate.name);
      return;
    }
    const defaultName = activeSavedTemplate
      ? `${activeSavedTemplate.name} 副本`
      : `${preset.widthMm}×${preset.heightMm} 标准模板`;
    setTemplateNameInput(defaultName);
    setTemplateNameDialogMode(mode);
  };

  const confirmSaveTemplateName = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = templateNameInput.trim();
    if (!trimmed) return;
    if (templateNameDialogMode === 'save_as') {
      onSaveAsNewTemplate(trimmed);
    } else {
      onSaveCurrentTemplate(trimmed);
    }
    setTemplateNameDialogMode(null);
    setTemplateNameInput('');
  };

  const adjustOffset = (axis: 'x' | 'y', delta: number) => {
    if (axis === 'x') {
      onSettingsChange({ offsetXMm: clampMm((settings.offsetXMm || 0) + delta, -10, 10) });
    } else {
      onSettingsChange({ offsetYMm: clampMm((settings.offsetYMm || 0) + delta, -10, 10) });
    }
  };

  const startDrag = (e: React.PointerEvent, el: B32TemplateElement, mode: DragMode) => {
    if (isImageOnlyMode) return;
    e.stopPropagation();
    e.preventDefault();
    setSelectedId(el.id);

    const target = e.currentTarget as HTMLElement;
    try {
      target.setPointerCapture(e.pointerId);
    } catch {
      // ignore if capture unavailable
    }

    dragRef.current = {
      elementId: el.id,
      mode,
      startClientX: e.clientX,
      startClientY: e.clientY,
      originX: el.x,
      originY: el.y,
      originW: el.width,
      originH: el.height,
      isQr: el.type === 'qrCode'
    };
  };

  const handlePointerMove = (e: React.PointerEvent) => {
    const session = dragRef.current;
    if (!session) return;
    const dxMm = (e.clientX - session.startClientX) / pxPerMm;
    const dyMm = (e.clientY - session.startClientY) / pxPerMm;

    if (session.mode === 'move') {
      const nextX = clampMm(session.originX + dxMm, -5, preset.widthMm - 1);
      const nextY = clampMm(session.originY + dyMm, -5, preset.heightMm - 1);
      updateElement(session.elementId, { x: nextX, y: nextY });
    } else {
      const rawW = clampMm(session.originW + dxMm, 2, preset.widthMm);
      const rawH = clampMm(session.originH + dyMm, 0.2, preset.heightMm);
      if (session.isQr) {
        const side = Math.max(5, Math.min(rawW, rawH));
        updateElement(session.elementId, { width: side, height: side });
      } else {
        updateElement(session.elementId, { width: rawW, height: rawH });
      }
    }
  };

  const endDrag = () => {
    dragRef.current = null;
  };

  const handleCanvasKeyDown = (e: React.KeyboardEvent) => {
    if (!selectedElement || isImageOnlyMode) return;
    // Do not intercept arrow keys when typing inside an input
    if (
      document.activeElement &&
      (document.activeElement.tagName === 'INPUT' ||
        document.activeElement.tagName === 'SELECT' ||
        document.activeElement.tagName === 'TEXTAREA')
    ) {
      return;
    }
    const step = e.shiftKey ? 0.1 : 0.5;
    if (e.key === 'ArrowLeft') {
      e.preventDefault();
      updateElement(selectedElement.id, { x: clampMm(selectedElement.x - step, -5, preset.widthMm - 1) });
    } else if (e.key === 'ArrowRight') {
      e.preventDefault();
      updateElement(selectedElement.id, { x: clampMm(selectedElement.x + step, -5, preset.widthMm - 1) });
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      updateElement(selectedElement.id, { y: clampMm(selectedElement.y - step, -5, preset.heightMm - 1) });
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      updateElement(selectedElement.id, { y: clampMm(selectedElement.y + step, -5, preset.heightMm - 1) });
    }
  };

  const feedDirectionLabel =
    settings.rotate === 90
      ? '出纸方向 ←'
      : settings.rotate === 180
        ? '出纸方向 ↓'
        : settings.rotate === 270
          ? '出纸方向 →'
          : '出纸方向 ↑';

  const offsetX = settings.offsetXMm || 0;
  const offsetY = settings.offsetYMm || 0;

  const hasCustomFontInTemplate = useMemo(
    () =>
      template.elements.some(
        (el) =>
          el.visible &&
          el.type === 'text' &&
          ((el.fontFamily && el.fontFamily !== 'default') ||
            (!el.fontFamily && template.defaultFontFamily && template.defaultFontFamily !== 'default') ||
            Boolean(el.italic))
      ),
    [template]
  );

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
      {/* 左侧：打印机配置、纸张规格、浓度与偏移校准 */}
      <div className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-4 space-y-4">
        {isSystemDriverMode ? (
          /* 系统驱动标签机：多台驱动打印机方案管理（自动保存各自纸张/偏移/方向/模板） */
          <div className="space-y-2">
            <div className="flex items-center justify-between text-xs">
              <span className="font-medium text-slate-700">系统驱动打印机方案</span>
              {onAddSystemPrinter && (
                <button
                  type="button"
                  onClick={() => setShowAddSysPrinter((v) => !v)}
                  className="text-[11px] font-medium text-blue-600 hover:text-blue-700 inline-flex items-center gap-0.5 cursor-pointer"
                >
                  <Plus className="w-3 h-3" />
                  <span>{showAddSysPrinter ? '收起' : '添加打印机'}</span>
                </button>
              )}
            </div>

            <div className="flex items-center gap-1.5">
              <select
                value={activeSystemPrinterId || systemPrinters[0]?.id || ''}
                onChange={(e) => onSelectSystemPrinter?.(e.target.value)}
                className="flex-1 h-9 px-2.5 rounded-lg border border-slate-200 bg-white text-xs font-medium text-slate-800 focus:outline-none focus:border-blue-600"
                aria-label="选择系统驱动打印机方案"
              >
                {systemPrinters.map((sp) => (
                  <option key={sp.id} value={sp.id}>
                    {sp.name}{sp.note ? ` · ${sp.note}` : ''}
                  </option>
                ))}
              </select>
              {onDeleteSystemPrinter &&
                systemPrinters.find((p) => p.id === activeSystemPrinterId)?.isCustom && (
                  <button
                    type="button"
                    onClick={() => activeSystemPrinterId && onDeleteSystemPrinter(activeSystemPrinterId)}
                    title="删除此驱动打印机方案"
                    className="h-9 px-2 rounded-lg border border-slate-200 text-slate-400 hover:text-rose-600 hover:border-rose-200 cursor-pointer shrink-0"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                )}
            </div>

            {showAddSysPrinter && onAddSystemPrinter && (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  const trimmed = sysPrinterName.trim();
                  if (!trimmed) return;
                  onAddSystemPrinter(trimmed, sysPrinterNote.trim() || undefined);
                  setSysPrinterName('');
                  setSysPrinterNote('');
                  setShowAddSysPrinter(false);
                }}
                className="p-2.5 rounded-lg bg-slate-50 border border-slate-200 space-y-2 text-xs"
              >
                <input
                  type="text"
                  value={sysPrinterName}
                  onChange={(e) => setSysPrinterName(e.target.value)}
                  placeholder="驱动打印机名称，如：NIIMBOT B32 / NIIMBOT K3"
                  maxLength={32}
                  className="w-full h-8 px-2 rounded border border-slate-200 bg-white text-xs text-slate-900 focus:outline-none focus:border-blue-600"
                />
                <div className="flex items-center gap-1.5">
                  <input
                    type="text"
                    value={sysPrinterNote}
                    onChange={(e) => setSysPrinterNote(e.target.value)}
                    placeholder="备注（可选），如：设备科办公桌 60×40"
                    maxLength={28}
                    className="flex-1 h-7.5 px-2 rounded border border-slate-200 bg-white text-xs text-slate-900 focus:outline-none focus:border-blue-600"
                  />
                  <button
                    type="submit"
                    className="h-7.5 px-3 rounded bg-slate-900 hover:bg-slate-800 text-white text-[11px] font-semibold cursor-pointer shrink-0"
                  >
                    保存
                  </button>
                </div>
              </form>
            )}

            {onSystemPageSizeModeChange && (
              <div className="flex items-center justify-between gap-2 pt-1 text-xs">
                <span className="text-slate-600 shrink-0">弹窗纸张模式</span>
                <div className="inline-flex rounded-lg border border-slate-200 overflow-hidden bg-white">
                  <button
                    type="button"
                    onClick={() => onSystemPageSizeModeChange('driver_managed')}
                    className={`px-2 py-1 text-[11px] cursor-pointer ${
                      systemPageSizeMode === 'driver_managed'
                        ? 'bg-slate-900 text-white font-semibold'
                        : 'text-slate-600 hover:bg-slate-50'
                    }`}
                  >
                    跟随驱动纸张
                  </button>
                  <button
                    type="button"
                    onClick={() => onSystemPageSizeModeChange('exact_css')}
                    className={`px-2 py-1 text-[11px] cursor-pointer ${
                      systemPageSizeMode === 'exact_css'
                        ? 'bg-slate-900 text-white font-semibold'
                        : 'text-slate-600 hover:bg-slate-50'
                    }`}
                  >
                    锁定 @page 尺寸
                  </button>
                </div>
              </div>
            )}

            <div className="text-[11px] text-slate-500 leading-relaxed px-0.5 space-y-1">
              <div>
                受浏览器安全限制，网页无法直接读取 Windows 驱动列表和驱动硬件状态；实际目标打印机需在打印弹窗中选择。
              </div>
              <div>
                若预览尺寸与纸张不符或 B32 停在「打印中」，请使用「跟随驱动纸张」，在弹窗「更多设置」中将纸张尺寸设为与机内纸卷一致（如 {preset.widthMm}×{preset.heightMm}mm）、边距选「无」、缩放选「100%」。精臣机型更推荐切换到左侧「精臣标签机」直打通道（可实时显示在线设备与状态）。
              </div>
            </div>
          </div>
        ) : (
        /* 精臣 SDK 直打：打印机型号与 USB/WiFi 连接 */
        <div className="space-y-2">
          <div className="flex items-center justify-between text-xs">
            <span className="font-medium text-slate-700">打印机型号与设备</span>
            {b32State.printerConnected && b32State.coverOpen === true && (
              <span className="text-[11px] font-semibold text-rose-600">盒盖已打开</span>
            )}
            {b32State.printerConnected && b32State.coverOpen === false && (
              <span className="text-[11px] text-emerald-700">盒盖已闭合</span>
            )}
          </div>

          <select
            value={printerProfile.id}
            onChange={(e) => onPrinterModelChange(e.target.value as NiimbotPrinterModelId)}
            disabled={b32State.isPrinting}
            className="w-full h-9 px-2.5 rounded-lg border border-slate-200 bg-white text-xs font-medium text-slate-800 focus:outline-none focus:border-blue-600"
            aria-label="选择精臣打印机型号"
          >
            {NIIMBOT_PRINTER_MODELS.map((m) => (
              <option key={m.id} value={m.id}>
                {m.name}
              </option>
            ))}
          </select>

          <div className="text-[11px] text-slate-500 flex items-center justify-between gap-2 px-0.5">
            <span>
              协议：{(printerProfile.allowManualPrintMode ? settings.printMode : printerProfile.printMode) === 2 ? '热转印 (mode=2)' : '热敏 (mode=1)'} · {printerProfile.dpi}dpi
            </span>
            <span className="font-mono shrink-0">
              限宽 {printerProfile.maxWidthMm}mm · 浓度 {printerProfile.minDensity}~{printerProfile.maxDensity}
            </span>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onConnectB32}
              disabled={b32State.isConnecting || b32State.isPrinting}
              className={`flex-1 h-9 px-3 rounded-lg border text-xs font-semibold inline-flex items-center justify-between gap-2 transition cursor-pointer disabled:opacity-50 ${
                b32State.printerConnected && b32State.sdkInitialized
                  ? 'bg-emerald-50/70 border-emerald-300 text-emerald-900 hover:bg-emerald-50'
                  : 'bg-slate-50 border-slate-300 text-slate-800 hover:bg-slate-100'
              }`}
            >
              <span className="inline-flex items-center gap-2 truncate">
                {b32State.isConnecting ? (
                  <RefreshCw className="w-3.5 h-3.5 animate-spin shrink-0" />
                ) : b32State.connectionType === 'wifi' && b32State.printerConnected ? (
                  <Wifi className="w-3.5 h-3.5 shrink-0" />
                ) : (
                  <Usb className="w-3.5 h-3.5 shrink-0" />
                )}
                <span className="font-mono truncate">
                  {b32State.printerConnected && b32State.sdkInitialized
                    ? b32State.selectedPrinter
                    : b32State.isConnecting
                      ? `正在连接 ${printerProfile.shortLabel}...`
                      : `连接 ${printerProfile.shortLabel}`}
                </span>
              </span>
              <span className="text-[11px] font-normal opacity-75 shrink-0">
                {b32State.printerConnected && b32State.sdkInitialized
                  ? b32State.connectionType === 'wifi'
                    ? 'WiFi 已就绪'
                    : 'USB 已就绪'
                  : 'USB'}
              </span>
            </button>

            {printerProfile.supportsWifi && onScanWifiPrinters && (
              <button
                type="button"
                onClick={onScanWifiPrinters}
                disabled={isScanningWifi || b32State.isConnecting || b32State.isPrinting}
                title="扫描局域网内的精臣 WiFi 打印机 (K3W 等)"
                className="h-9 px-2.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs text-slate-700 inline-flex items-center gap-1 transition cursor-pointer disabled:opacity-50 shrink-0"
              >
                <Wifi className={`w-3.5 h-3.5 ${isScanningWifi ? 'animate-pulse text-blue-600' : ''}`} />
                <span>{isScanningWifi ? '扫描中' : 'WiFi'}</span>
              </button>
            )}

            {b32State.printerConnected && (
              <button
                type="button"
                onClick={onDisconnectB32}
                disabled={b32State.isPrinting}
                className="h-9 px-2.5 rounded-lg border border-slate-200 text-xs text-slate-500 hover:text-slate-800 hover:bg-slate-50 transition cursor-pointer shrink-0"
              >
                断开
              </button>
            )}
          </div>

          {b32State.printers.length > 1 && (
            <div className="p-2 rounded-lg border border-blue-200 bg-blue-50/60 space-y-1.5">
              <div className="text-[11px] font-medium text-blue-900">
                检测到 {b32State.printers.length} 台 USB 打印机，点击切换目标设备：
              </div>
              <div className="grid grid-cols-2 gap-1.5">
                {b32State.printers.map((p) => {
                  const isCurrent = p.name === b32State.selectedPrinter && b32State.printerConnected;
                  const savedModelId = settings.modelByPrinterName?.[p.name];
                  const savedModelLabel = savedModelId
                    ? getNiimbotPrinterProfile(savedModelId).shortLabel.replace(/^精臣\s*/, '')
                    : null;
                  return (
                    <button
                      key={p.name}
                      type="button"
                      disabled={b32State.isPrinting || b32State.isConnecting}
                      onClick={() => onSwitchPrinter(p.name)}
                      className={`px-2 py-1.5 rounded-md border text-left transition cursor-pointer disabled:opacity-50 ${
                        isCurrent
                          ? 'border-blue-600 bg-blue-600 text-white'
                          : 'border-blue-200 bg-white text-slate-800 hover:border-blue-400'
                      }`}
                    >
                      <div className="text-[11px] font-mono font-semibold truncate">{p.name}</div>
                      <div className={`text-[10px] truncate ${isCurrent ? 'text-blue-100' : 'text-slate-500'}`}>
                        端口 {p.port}{savedModelLabel ? ` · ${savedModelLabel}` : isCurrent ? ' · 当前使用' : ' · 点击切换'}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {b32State.printerConnected &&
            b32State.detectedHardwareMode === 'thermal_transfer' &&
            (printerProfile.allowManualPrintMode ? settings.printMode : printerProfile.printMode) === 1 && (
              <div className="p-2 rounded-lg border border-amber-300 bg-amber-50 text-[11px] text-amber-900 space-y-1.5">
                <div>
                  硬件检测到当前设备 <span className="font-mono font-semibold">{b32State.selectedPrinter}</span> 装有碳带（热转印机），但上方选择了热敏模式，打印会报错 <span className="font-mono">setPrintMode:fail</span>。
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => onPrinterModelChange('B32')}
                    className="px-2 py-0.5 rounded bg-amber-700 hover:bg-amber-800 text-white font-medium cursor-pointer"
                  >
                    切换为 B32 热转印
                  </button>
                  {b32State.printers
                    .filter((p) => p.name !== b32State.selectedPrinter)
                    .map((other) => (
                      <button
                        key={other.name}
                        type="button"
                        onClick={() => onSwitchPrinter(other.name)}
                        className="px-2 py-0.5 rounded border border-amber-400 bg-white hover:bg-amber-100 text-amber-900 font-mono cursor-pointer"
                      >
                        改连 {other.name} (端口{other.port})
                      </button>
                    ))}
                </div>
              </div>
            )}

          {printerProfile.supportsWifi && b32State.wifiPrinters.length > 0 && onConnectWifiPrinter && (
            <div className="space-y-1 pt-1">
              <div className="text-[11px] text-slate-500">已发现局域网 WiFi 打印机：</div>
              <div className="space-y-1 max-h-24 overflow-y-auto">
                {b32State.wifiPrinters.map((wp) => (
                  <button
                    key={`${wp.deviceName}-${wp.tcpPort}`}
                    type="button"
                    onClick={() => onConnectWifiPrinter(wp.deviceName, wp.tcpPort)}
                    className="w-full px-2.5 py-1.5 rounded-md border border-slate-200 bg-slate-50 hover:bg-blue-50 hover:border-blue-300 text-left text-[11px] flex items-center justify-between gap-2 cursor-pointer"
                  >
                    <span className="font-mono font-medium text-slate-800 truncate">{wp.deviceName}</span>
                    <span className="text-slate-500 font-mono shrink-0">
                      {wp.ipAddress ? `${wp.ipAddress}:${wp.tcpPort}` : `端口 ${wp.tcpPort}`}
                    </span>
                  </button>
                ))}
              </div>
            </div>
          )}

          {printerProfile.allowManualPrintMode && (
            <div className="flex items-center justify-between gap-2 pt-1 text-xs">
              <span className="text-slate-600">打印原理</span>
              <div className="inline-flex rounded-lg border border-slate-200 overflow-hidden bg-white">
                <button
                  type="button"
                  onClick={() => onSettingsChange({ printMode: 1 as NiimbotPrintMode })}
                  className={`px-2.5 py-1 text-[11px] cursor-pointer ${
                    settings.printMode === 1
                      ? 'bg-slate-900 text-white font-semibold'
                      : 'text-slate-600 hover:bg-slate-50'
                  }`}
                >
                  热敏
                </button>
                <button
                  type="button"
                  onClick={() => onSettingsChange({ printMode: 2 as NiimbotPrintMode })}
                  className={`px-2.5 py-1 text-[11px] cursor-pointer ${
                    settings.printMode === 2
                      ? 'bg-slate-900 text-white font-semibold'
                      : 'text-slate-600 hover:bg-slate-50'
                  }`}
                >
                  热转印
                </button>
              </div>
            </div>
          )}
        </div>
        )}

        {/* 纸张与耗材规格（内置 + 自定义持久化） */}
        <div className="space-y-2 pt-3 border-t border-slate-100">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-slate-700">
              纸张规格 <span className="font-mono font-normal text-slate-400">({preset.widthMm}×{preset.heightMm}mm)</span>
            </span>
            <button
              type="button"
              onClick={() => {
                setShowCustomPaperForm((v) => !v);
                setCpDensity(String(printerProfile.defaultDensity));
                setCpError(null);
              }}
              className="text-[11px] font-medium text-blue-600 hover:text-blue-700 inline-flex items-center gap-0.5 cursor-pointer"
            >
              <Plus className="w-3 h-3" />
              <span>{showCustomPaperForm ? '收起表单' : '自定义纸张'}</span>
            </button>
          </div>

          <div className="grid grid-cols-2 gap-2 max-h-44 overflow-y-auto pr-0.5">
            {allConsumables.map((item) => {
              const isSelected =
                settings.consumableId === item.id ||
                (sizePreset === item.sizePreset &&
                  (!settings.consumableId ||
                    !allConsumables.some((c) => c.id === settings.consumableId)));
              const isConfirmingDelete = confirmDeletePaperId === item.id;

              return (
                <div
                  key={item.id}
                  className={`relative rounded-lg border transition ${
                    isSelected
                      ? 'border-slate-900 bg-slate-900 text-white'
                      : 'border-slate-200 bg-white hover:border-slate-300 text-slate-800'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => {
                      setConfirmDeletePaperId(null);
                      onSelectConsumable(item);
                    }}
                    className="w-full p-2.5 text-left cursor-pointer"
                  >
                    <div className="flex items-center justify-between gap-1.5 pr-4">
                      <span className="text-xs font-semibold font-mono truncate">{item.code}</span>
                      <span
                        className={`w-3 h-3 rounded-xs border shrink-0 ${
                          item.paperColor === 'yellow'
                            ? 'bg-amber-200 border-amber-400'
                            : 'bg-white border-slate-300'
                        }`}
                        aria-hidden="true"
                      />
                    </div>
                    <div
                      className={`text-[11px] mt-0.5 truncate ${
                        isSelected ? 'text-slate-300' : 'text-slate-500'
                      }`}
                    >
                      {item.widthMm}×{item.heightMm}mm · {item.material}
                    </div>
                  </button>

                  {item.isCustom && (
                    <div className="absolute top-1.5 right-1.5">
                      {isConfirmingDelete ? (
                        <div className="inline-flex items-center gap-0.5 bg-rose-600 text-white rounded px-1 py-0.5 text-[10px]">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setConfirmDeletePaperId(null);
                              onDeleteCustomPaper(item.id);
                            }}
                            className="font-semibold hover:underline cursor-pointer"
                          >
                            删
                          </button>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setConfirmDeletePaperId(null);
                            }}
                            className="opacity-80 hover:opacity-100 cursor-pointer"
                            aria-label="取消删除"
                          >
                            <X className="w-2.5 h-2.5" />
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setConfirmDeletePaperId(item.id);
                          }}
                          title="删除此自定义纸张"
                          className={`p-0.5 rounded transition cursor-pointer ${
                            isSelected
                              ? 'text-slate-400 hover:text-rose-300'
                              : 'text-slate-400 hover:text-rose-600'
                          }`}
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          {showCustomPaperForm && (
            <form
              onSubmit={handleCreateCustomPaper}
              className="p-3 rounded-lg bg-slate-50 border border-slate-200 space-y-2.5 text-xs"
            >
              <div className="font-semibold text-slate-800">新建自定义纸张规格（永久保存）</div>
              <div className="grid grid-cols-2 gap-2">
                <label className="col-span-2 space-y-1">
                  <span className="text-[11px] text-slate-600 block">规格名称</span>
                  <input
                    type="text"
                    value={cpName}
                    onChange={(e) => setCpName(e.target.value)}
                    placeholder="如 EW40*30-白色 或 资产小标"
                    maxLength={32}
                    className="w-full h-7.5 px-2 rounded border border-slate-200 bg-white text-xs text-slate-900 focus:outline-none focus:border-blue-600"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-[11px] text-slate-600 block">宽度 (mm)</span>
                  <input
                    type="number"
                    step={1}
                    min={15}
                    max={150}
                    value={cpWidthMm}
                    onChange={(e) => setCpWidthMm(e.target.value)}
                    className="w-full h-7.5 px-2 rounded border border-slate-200 bg-white font-mono tabular-nums text-xs text-slate-900 focus:outline-none focus:border-blue-600"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-[11px] text-slate-600 block">高度 (mm)</span>
                  <input
                    type="number"
                    step={1}
                    min={10}
                    max={150}
                    value={cpHeightMm}
                    onChange={(e) => setCpHeightMm(e.target.value)}
                    className="w-full h-7.5 px-2 rounded border border-slate-200 bg-white font-mono tabular-nums text-xs text-slate-900 focus:outline-none focus:border-blue-600"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-[11px] text-slate-600 block">材质备注</span>
                  <input
                    type="text"
                    value={cpMaterial}
                    onChange={(e) => setCpMaterial(e.target.value)}
                    placeholder="白色 PVC"
                    maxLength={24}
                    className="w-full h-7.5 px-2 rounded border border-slate-200 bg-white text-xs text-slate-900 focus:outline-none focus:border-blue-600"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-[11px] text-slate-600 block">走纸类型</span>
                  <select
                    value={cpPaperType}
                    onChange={(e) => setCpPaperType(Number(e.target.value) as NiimbotPaperType)}
                    className="w-full h-7.5 px-1.5 rounded border border-slate-200 bg-white text-xs text-slate-900"
                  >
                    {NIIMBOT_PAPER_TYPE_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </label>
                <div className="space-y-1">
                  <span className="text-[11px] text-slate-600 block">标签底色</span>
                  <div className="inline-flex w-full rounded border border-slate-200 overflow-hidden bg-white">
                    <button
                      type="button"
                      onClick={() => setCpColor('white')}
                      className={`flex-1 h-7.5 text-[11px] cursor-pointer ${
                        cpColor === 'white' ? 'bg-slate-900 text-white font-medium' : 'text-slate-600'
                      }`}
                    >
                      白色
                    </button>
                    <button
                      type="button"
                      onClick={() => setCpColor('yellow')}
                      className={`flex-1 h-7.5 text-[11px] cursor-pointer ${
                        cpColor === 'yellow' ? 'bg-amber-400 text-slate-950 font-medium' : 'text-slate-600'
                      }`}
                    >
                      黄色
                    </button>
                  </div>
                </div>
                <label className="space-y-1">
                  <span className="text-[11px] text-slate-600 block">
                    默认浓度 ({printerProfile.minDensity}~{printerProfile.maxDensity})
                  </span>
                  <input
                    type="number"
                    min={printerProfile.minDensity}
                    max={printerProfile.maxDensity}
                    value={cpDensity}
                    onChange={(e) => setCpDensity(e.target.value)}
                    className="w-full h-7.5 px-2 rounded border border-slate-200 bg-white font-mono tabular-nums text-xs text-slate-900 focus:outline-none focus:border-blue-600"
                  />
                </label>
              </div>

              {cpError && <div className="text-[11px] text-rose-600">{cpError}</div>}

              <div className="flex items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => {
                    setShowCustomPaperForm(false);
                    setCpError(null);
                  }}
                  className="h-7 px-2.5 rounded border border-slate-200 bg-white text-[11px] text-slate-600 hover:bg-slate-100 cursor-pointer"
                >
                  取消
                </button>
                <button
                  type="submit"
                  className="h-7 px-3 rounded bg-slate-900 hover:bg-slate-800 text-white text-[11px] font-semibold cursor-pointer"
                >
                  保存并应用
                </button>
              </div>
            </form>
          )}
        </div>

        {/* 打印浓度滑块（仅精臣 SDK 模式） */}
        {!isSystemDriverMode && (
          <div className="space-y-1.5 pt-3 border-t border-slate-100">
            <div className="flex items-center justify-between text-xs">
              <span className="font-medium text-slate-700">
                打印浓度 <span className="font-normal text-slate-400">({printerProfile.minDensity}~{printerProfile.maxDensity})</span>
              </span>
              <span className="font-mono tabular-nums text-sm font-semibold text-slate-900">
                {Math.max(printerProfile.minDensity, Math.min(printerProfile.maxDensity, settings.density))}
              </span>
            </div>
            <input
              type="range"
              min={printerProfile.minDensity}
              max={printerProfile.maxDensity}
              step={1}
              value={Math.max(printerProfile.minDensity, Math.min(printerProfile.maxDensity, settings.density))}
              onChange={(e) => onSettingsChange({ density: Number(e.target.value) })}
              className="w-full h-1.5 bg-slate-200 rounded-lg appearance-none cursor-pointer accent-rose-500"
            />
            <div className="flex justify-between text-[10px] font-mono text-slate-400">
              <span>{printerProfile.minDensity}</span>
              <span>{Math.round((printerProfile.minDensity + printerProfile.maxDensity) / 2)}</span>
              <span>{printerProfile.maxDensity}</span>
            </div>
          </div>
        )}

        {/* 打印份数 */}
        <div className="flex items-center justify-between gap-3 pt-3 border-t border-slate-100">
          <span className="text-xs font-medium text-slate-700">打印份数</span>
          <div className="inline-flex items-center border border-slate-200 rounded-lg overflow-hidden bg-white">
            <button
              type="button"
              onClick={() => onCopiesChange(Math.max(1, copies - 1))}
              disabled={copies <= 1}
              className="w-9 h-8 flex items-center justify-center text-slate-600 hover:bg-slate-50 disabled:opacity-35 cursor-pointer"
              aria-label="减少份数"
            >
              <Minus className="w-3.5 h-3.5" />
            </button>
            <input
              type="number"
              min={1}
              max={20}
              value={copies}
              onChange={(e) =>
                onCopiesChange(Math.max(1, Math.min(20, Math.floor(Number(e.target.value) || 1))))
              }
              className="w-14 h-8 text-center font-mono tabular-nums text-xs font-semibold text-slate-900 border-x border-slate-200 focus:outline-none"
            />
            <button
              type="button"
              onClick={() => onCopiesChange(Math.min(20, copies + 1))}
              disabled={copies >= 20}
              className="w-9 h-8 flex items-center justify-center text-slate-600 hover:bg-slate-50 disabled:opacity-35 cursor-pointer"
              aria-label="增加份数"
            >
              <Plus className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {/* 偏移校准（水平/垂直，步进 0.5mm，可手动精确到 0.1mm） */}
        <div className="space-y-2.5 pt-3 border-t border-slate-100">
          <div className="flex items-center justify-between">
            <button
              type="button"
              onClick={() => setShowOffsetSection((v) => !v)}
              className="inline-flex items-center gap-1 text-xs font-medium text-slate-600 hover:text-slate-900 cursor-pointer"
            >
              <span>偏移校准 (mm)</span>
              {showOffsetSection ? (
                <ChevronUp className="w-3.5 h-3.5" />
              ) : (
                <ChevronDown className="w-3.5 h-3.5" />
              )}
            </button>
            {(offsetX !== 0 || offsetY !== 0) && (
              <button
                type="button"
                onClick={() => onSettingsChange({ offsetXMm: 0, offsetYMm: 0 })}
                className="text-[11px] text-blue-600 hover:text-blue-700 cursor-pointer"
              >
                归零
              </button>
            )}
          </div>

          {showOffsetSection && (
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs text-slate-700">打印水平偏移</span>
                <div className="inline-flex items-center border border-slate-200 rounded-lg overflow-hidden bg-white">
                  <button
                    type="button"
                    onClick={() => adjustOffset('x', -0.5)}
                    title="整体左移 0.5mm"
                    className="w-9 h-8 flex items-center justify-center text-slate-600 hover:bg-slate-50 cursor-pointer"
                    aria-label="向左偏移"
                  >
                    <ArrowLeft className="w-3.5 h-3.5" />
                  </button>
                  <input
                    type="number"
                    step={0.5}
                    min={-10}
                    max={10}
                    value={offsetX.toFixed(1)}
                    onChange={(e) =>
                      onSettingsChange({ offsetXMm: clampMm(Number(e.target.value) || 0, -10, 10) })
                    }
                    className="w-14 h-8 text-center font-mono tabular-nums text-xs text-slate-900 border-x border-slate-200 focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => adjustOffset('x', 0.5)}
                    title="整体右移 0.5mm"
                    className="w-9 h-8 flex items-center justify-center text-slate-600 hover:bg-slate-50 cursor-pointer"
                    aria-label="向右偏移"
                  >
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              <div className="flex items-center justify-between gap-2">
                <span className="text-xs text-slate-700">打印垂直偏移</span>
                <div className="inline-flex items-center border border-slate-200 rounded-lg overflow-hidden bg-white">
                  <button
                    type="button"
                    onClick={() => adjustOffset('y', 0.5)}
                    title="整体下移 0.5mm"
                    className="w-9 h-8 flex items-center justify-center text-slate-600 hover:bg-slate-50 cursor-pointer"
                    aria-label="向下偏移"
                  >
                    <ArrowDown className="w-3.5 h-3.5" />
                  </button>
                  <input
                    type="number"
                    step={0.5}
                    min={-10}
                    max={10}
                    value={offsetY.toFixed(1)}
                    onChange={(e) =>
                      onSettingsChange({ offsetYMm: clampMm(Number(e.target.value) || 0, -10, 10) })
                    }
                    className="w-14 h-8 text-center font-mono tabular-nums text-xs text-slate-900 border-x border-slate-200 focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => adjustOffset('y', -0.5)}
                    title="整体上移 0.5mm"
                    className="w-9 h-8 flex items-center justify-center text-slate-600 hover:bg-slate-50 cursor-pointer"
                    aria-label="向上偏移"
                  >
                    <ArrowUp className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* 纸张类型与打印方向 */}
        <div className={`grid ${isSystemDriverMode ? 'grid-cols-1' : 'grid-cols-2'} gap-2.5 pt-3 border-t border-slate-100`}>
          {!isSystemDriverMode && (
            <label className="space-y-1 text-xs">
              <span className="text-slate-600 block">走纸类型</span>
              <select
                value={settings.paperType}
                onChange={(e) =>
                  onSettingsChange({ paperType: Number(e.target.value) as NiimbotPaperType })
                }
                className="w-full h-8 px-2 rounded-lg border border-slate-200 bg-white text-xs text-slate-900"
              >
                {NIIMBOT_PAPER_TYPE_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </label>
          )}
          <label className="space-y-1 text-xs">
            <span className="text-slate-600 block">出纸方向</span>
            <select
              value={settings.rotate}
              onChange={(e) =>
                onSettingsChange({ rotate: Number(e.target.value) as NiimbotRotate })
              }
              className="w-full h-8 px-2 rounded-lg border border-slate-200 bg-white text-xs text-slate-900"
            >
              {NIIMBOT_ROTATE_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </label>
        </div>

        {/* 辅助实机预览与报文（仅精臣 SDK 模式） */}
        {!isSystemDriverMode && (
          <div className="flex items-center justify-between gap-2 pt-3 border-t border-slate-100">
            <button
              type="button"
              onClick={onGenerateSdkPreview}
              disabled={isGeneratingPreview || b32State.isPrinting}
              className="h-8 px-3 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-medium inline-flex items-center gap-1.5 transition cursor-pointer disabled:opacity-50"
            >
              {isGeneratingPreview ? (
                <RefreshCw className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Eye className="w-3.5 h-3.5" />
              )}
              <span>{printerProfile.dpi}dpi 实机预览</span>
            </button>

            <button
              type="button"
              onClick={onToggleTrace}
              className={`h-8 px-2.5 rounded-lg border text-xs transition cursor-pointer ${
                showTrace
                  ? 'border-slate-400 bg-slate-100 text-slate-900 font-medium'
                  : 'border-slate-200 bg-white text-slate-500 hover:text-slate-800'
              }`}
            >
              通信报文
            </button>
          </div>
        )}
      </div>

      {/* 右侧：永久模板管理 + 所见即所得模板画布 + 任意字段与字体编辑 */}
      <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-4 space-y-3.5">
        {/* 永久模板栏 */}
        {!isImageOnlyMode && (
          <div className="p-2.5 rounded-lg bg-slate-50 border border-slate-200/90 space-y-2 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 flex-1 min-w-[200px]">
                <span className="font-semibold text-slate-700 shrink-0">永久模板</span>
                <select
                  value={activeTemplateId || ''}
                  onChange={(e) => {
                    setConfirmDeleteTpl(false);
                    onSelectSavedTemplate(e.target.value || null);
                  }}
                  className="flex-1 min-w-0 h-7.5 px-2 rounded-md border border-slate-200 bg-white text-xs text-slate-900 focus:outline-none focus:border-blue-600"
                >
                  <option value="">
                    默认排版 ({preset.widthMm}×{preset.heightMm}mm)
                  </option>
                  {savedTemplates.map((tpl) => (
                    <option key={tpl.id} value={tpl.id}>
                      {tpl.name} ({tpl.widthMm}×{tpl.heightMm}mm)
                    </option>
                  ))}
                </select>
              </div>

              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => openSaveTemplatePrompt('save')}
                  disabled={isSavingConfig}
                  className="h-7.5 px-2.5 rounded-md bg-slate-900 hover:bg-slate-800 disabled:opacity-50 text-white text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                >
                  <Save className="w-3 h-3" />
                  <span>{activeSavedTemplate ? '保存修改' : '存为永久模板'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => openSaveTemplatePrompt('save_as')}
                  disabled={isSavingConfig}
                  className="h-7.5 px-2 rounded-md border border-slate-200 bg-white hover:bg-slate-100 text-slate-700 text-[11px] inline-flex items-center gap-1 cursor-pointer"
                >
                  <FilePlus2 className="w-3 h-3" />
                  <span>另存为</span>
                </button>
                {activeSavedTemplate && (
                  confirmDeleteTpl ? (
                    <div className="inline-flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => {
                          setConfirmDeleteTpl(false);
                          onDeleteSavedTemplate(activeSavedTemplate.id);
                        }}
                        className="h-7.5 px-2 rounded-md bg-rose-600 hover:bg-rose-700 text-white text-[11px] font-semibold cursor-pointer"
                      >
                        确认删除
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteTpl(false)}
                        className="h-7.5 px-1.5 rounded-md border border-slate-200 bg-white text-[11px] text-slate-600 cursor-pointer"
                      >
                        取消
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteTpl(true)}
                      className="h-7.5 px-2 rounded-md border border-slate-200 bg-white hover:text-rose-600 hover:border-rose-200 text-slate-500 text-[11px] inline-flex items-center gap-1 cursor-pointer"
                      title="删除当前永久模板"
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  )
                )}
              </div>
            </div>

            {templateNameDialogMode && (
              <form
                onSubmit={confirmSaveTemplateName}
                className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-200/80"
              >
                <input
                  type="text"
                  value={templateNameInput}
                  onChange={(e) => setTemplateNameInput(e.target.value)}
                  placeholder="输入模板名称，如 60x40 医疗设备通用版"
                  maxLength={40}
                  autoFocus
                  className="flex-1 min-w-[180px] h-7.5 px-2.5 rounded-md border border-blue-400 bg-white text-xs text-slate-900 focus:outline-none"
                />
                <button
                  type="submit"
                  className="h-7.5 px-3 rounded-md bg-blue-600 hover:bg-blue-700 text-white text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                >
                  <Check className="w-3 h-3" />
                  <span>确认保存</span>
                </button>
                <button
                  type="button"
                  onClick={() => setTemplateNameDialogMode(null)}
                  className="h-7.5 px-2 rounded-md border border-slate-200 bg-white text-[11px] text-slate-600 cursor-pointer"
                >
                  取消
                </button>
              </form>
            )}

            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500">
              <div className="flex items-center gap-2">
                {isSavingConfig ? (
                  <span className="text-blue-600">正在同步保存到服务端...</span>
                ) : activeSavedTemplate ? (
                  hasUnsavedTemplateChanges ? (
                    <span className="text-amber-700 font-medium">
                      当前模板「{activeSavedTemplate.name}」有修改未保存
                    </span>
                  ) : (
                    <span className="text-emerald-700">
                      已应用永久模板「{activeSavedTemplate.name}」（服务端持久保存）
                    </span>
                  )
                ) : (
                  <span>调整位置、字段或字体后，点击「存为永久模板」即可长期复用</span>
                )}
              </div>

              {/* 整卡字体快捷切换 */}
              <label className="inline-flex items-center gap-1.5 text-[11px] text-slate-600">
                <Type className="w-3 h-3 text-slate-400" />
                <span>整卡字体</span>
                <select
                  value={template.defaultFontFamily || 'default'}
                  onChange={(e) => handleApplyFontToAll(e.target.value as B32FontFamilyId)}
                  className="h-6.5 px-1.5 rounded border border-slate-200 bg-white text-[11px] text-slate-800"
                >
                  {B32_FONT_OPTIONS.map((f) => (
                    <option key={f.id} value={f.id}>
                      {f.label}
                    </option>
                  ))}
                </select>
              </label>
            </div>
          </div>
        )}

        {/* 画布顶栏 */}
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="flex items-center gap-2 text-slate-600">
            <span className="font-semibold text-slate-900">模板排版画布</span>
            <span className="text-slate-300">·</span>
            <span className="font-mono tabular-nums text-slate-500">
              {preset.widthMm}×{preset.heightMm}mm
            </span>
            {(offsetX !== 0 || offsetY !== 0) && (
              <>
                <span className="text-slate-300">·</span>
                <span className="font-mono tabular-nums text-rose-600">
                  偏移 {offsetX >= 0 ? `+${offsetX}` : offsetX}, {offsetY >= 0 ? `+${offsetY}` : offsetY}mm
                </span>
              </>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {items.length > 1 && (
              <div className="inline-flex items-center gap-1 border border-slate-200 rounded-lg px-1 h-7 bg-slate-50">
                <button
                  type="button"
                  onClick={() => setPreviewIdx((i) => Math.max(0, i - 1))}
                  disabled={safeIdx === 0}
                  className="p-0.5 text-slate-600 hover:text-slate-900 disabled:opacity-30 cursor-pointer"
                  aria-label="上一台设备"
                >
                  <ChevronLeft className="w-3.5 h-3.5" />
                </button>
                <span className="font-mono tabular-nums text-[11px] px-1 text-slate-700">
                  {safeIdx + 1}/{items.length}
                </span>
                <button
                  type="button"
                  onClick={() => setPreviewIdx((i) => Math.min(items.length - 1, i + 1))}
                  disabled={safeIdx >= items.length - 1}
                  className="p-0.5 text-slate-600 hover:text-slate-900 disabled:opacity-30 cursor-pointer"
                  aria-label="下一台设备"
                >
                  <ChevronRight className="w-3.5 h-3.5" />
                </button>
              </div>
            )}

            {!isImageOnlyMode && (
              <>
                <button
                  type="button"
                  onClick={() => setShowGrid((v) => !v)}
                  className={`h-7 px-2 rounded-lg border text-[11px] inline-flex items-center gap-1 cursor-pointer ${
                    showGrid
                      ? 'border-slate-300 bg-slate-100 text-slate-800'
                      : 'border-slate-200 bg-white text-slate-500 hover:text-slate-800'
                  }`}
                >
                  <Grid className="w-3 h-3" />
                  <span>网格</span>
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setFieldPickerMode((m) => (m === 'new_row' ? null : 'new_row'))
                  }
                  className={`h-7 px-2.5 rounded-lg border text-[11px] font-medium inline-flex items-center gap-1 cursor-pointer ${
                    fieldPickerMode === 'new_row'
                      ? 'border-blue-600 bg-blue-50 text-blue-800'
                      : 'border-slate-200 bg-white hover:bg-slate-50 text-slate-700'
                  }`}
                >
                  <Database className="w-3 h-3" />
                  <span>添加字段行</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleAddTextElement()}
                  className="h-7 px-2 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-[11px] inline-flex items-center gap-1 cursor-pointer"
                >
                  <Plus className="w-3 h-3" />
                  <span>自定义文本</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onResetTemplate();
                    setSelectedId('header_title');
                  }}
                  className="h-7 px-2 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-500 hover:text-slate-800 text-[11px] inline-flex items-center gap-1 cursor-pointer"
                >
                  <RotateCcw className="w-3 h-3" />
                  <span>恢复默认</span>
                </button>
              </>
            )}
          </div>
        </div>

        {/* 仿真出纸画布舞台 */}
        <div
          className="rounded-xl bg-slate-100/90 border border-slate-200/80 py-5 px-4 flex flex-col items-center justify-center gap-3 select-none"
          onClick={() => setSelectedId(null)}
          onPointerMove={handlePointerMove}
          onPointerUp={endDrag}
          onPointerCancel={endDrag}
          onKeyDown={handleCanvasKeyDown}
          tabIndex={0}
        >
          <div className="text-[11px] text-slate-400 font-medium tracking-wide">
            {feedDirectionLabel}
          </div>

          <div
            className="relative overflow-hidden shadow-xs border border-dashed border-rose-400"
            style={{
              width: `${canvasW}px`,
              height: `${canvasH}px`,
              backgroundColor: isYellowPaper ? '#FEF08A' : '#FFFFFF',
              backgroundImage: showGrid
                ? `linear-gradient(to right, rgba(15,23,42,0.06) 1px, transparent 1px), linear-gradient(to bottom, rgba(15,23,42,0.06) 1px, transparent 1px)`
                : undefined,
              backgroundSize: showGrid ? `${5 * pxPerMm}px ${5 * pxPerMm}px` : undefined
            }}
          >
            {isImageOnlyMode && (activeItem?.officialImageUrl || activeItem?.uploadedImageUrl) ? (
              <img
                src={activeItem.officialImageUrl || activeItem.uploadedImageUrl}
                alt={activeItem.name}
                className="absolute object-contain pointer-events-none"
                style={{
                  left: `${offsetX * pxPerMm}px`,
                  top: `${offsetY * pxPerMm}px`,
                  width: `${canvasW}px`,
                  height: `${canvasH}px`
                }}
              />
            ) : (
              template.elements.map((el) => {
                if (!el.visible) return null;
                const isSelected = selectedId === el.id;
                const leftPx = (el.x + offsetX) * pxPerMm;
                const topPx = (el.y + offsetY) * pxPerMm;
                const widthPx = Math.max(4, el.width * pxPerMm);
                const heightPx = Math.max(6, el.height * pxPerMm);

                const commonBoxStyle: React.CSSProperties = {
                  left: `${leftPx}px`,
                  top: `${topPx}px`,
                  width: `${widthPx}px`,
                  height: `${heightPx}px`,
                  zIndex: el.type === 'graph' ? 1 : isSelected ? 30 : 10
                };

                const effectiveFont = el.fontFamily || template.defaultFontFamily || 'default';

                return (
                  <div
                    key={el.id}
                    onPointerDown={(e) => startDrag(e, el, 'move')}
                    onClick={(e) => {
                      e.stopPropagation();
                      setSelectedId(el.id);
                    }}
                    style={commonBoxStyle}
                    className={`absolute cursor-move transition-shadow ${
                      isSelected
                        ? 'ring-1.5 ring-blue-600 bg-blue-500/5'
                        : 'hover:ring-1 hover:ring-blue-400/60'
                    }`}
                  >
                    {el.type === 'graph' && (
                      <div
                        className="w-full h-full pointer-events-none"
                        style={{
                          border: `${Math.max(1, (el.lineWidth || 0.35) * pxPerMm)}px ${
                            el.lineType === 2 ? 'dashed' : 'solid'
                          } #0f172a`
                        }}
                      />
                    )}

                    {el.type === 'line' && (
                      <div
                        className="w-full pointer-events-none"
                        style={{
                          borderTop: `${Math.max(1, el.height * pxPerMm)}px ${
                            el.lineType === 2 ? 'dashed' : 'solid'
                          } #0f172a`,
                          marginTop: '1px'
                        }}
                      />
                    )}

                    {el.type === 'qrCode' && (
                      <div className="w-full h-full bg-white flex items-center justify-center pointer-events-none p-0.5">
                        {activeItem?.qrDataUrl ? (
                          <img
                            src={activeItem.qrDataUrl}
                            alt="QR"
                            className="w-full h-full object-contain"
                          />
                        ) : (
                          <div className="w-full h-full border border-slate-400 flex items-center justify-center text-[9px] text-slate-500 font-mono">
                            QR
                          </div>
                        )}
                      </div>
                    )}

                    {el.type === 'text' && (
                      <div
                        className="w-full h-full overflow-hidden flex items-center pointer-events-none px-0.5 leading-tight text-slate-950 whitespace-nowrap"
                        style={{
                          fontSize: `${Math.max(8, (el.fontSize || 2.4) * pxPerMm * 0.92)}px`,
                          fontWeight: el.bold ? 700 : 400,
                          fontStyle: el.italic ? 'italic' : 'normal',
                          justifyContent:
                            el.alignH === 1
                              ? 'center'
                              : el.alignH === 2
                                ? 'flex-end'
                                : 'flex-start',
                          alignItems:
                            el.alignV === 0
                              ? 'flex-start'
                              : el.alignV === 2
                                ? 'flex-end'
                                : 'center',
                          fontFamily: getB32FontCss(effectiveFont)
                        }}
                      >
                        <span className="truncate">
                          {activeItem
                            ? resolveB32TextTemplate(el.textTemplate || '', activeItem)
                            : el.textTemplate}
                        </span>
                      </div>
                    )}

                    {isSelected && (
                      <div
                        onPointerDown={(e) => startDrag(e, el, 'resize')}
                        className="absolute -right-1.5 -bottom-1.5 w-3 h-3 rounded-xs bg-blue-600 border border-white cursor-nwse-resize shadow-xs"
                        title="拖拽缩放尺寸"
                      />
                    )}
                  </div>
                );
              })
            )}
          </div>
        </div>

        {/* 任意字段选择器面板（支持光标处插入或直接新增独立字段行） */}
        {!isImageOnlyMode && fieldPickerMode && (
          <div className="p-3 rounded-lg bg-white border border-blue-200 shadow-xs space-y-2.5 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="font-semibold text-slate-900">
                {fieldPickerMode === 'new_row'
                  ? '选择任意台账字段新增为文本行'
                  : `向「${selectedElement?.label || '当前文本'}」光标处插入任意字段`}
              </div>
              <div className="flex items-center gap-3">
                <label className="inline-flex items-center gap-1.5 text-[11px] text-slate-600 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={includeFieldPrefix}
                    onChange={(e) => setIncludeFieldPrefix(e.target.checked)}
                    className="rounded border-slate-300 accent-blue-600"
                  />
                  <span>附带字段名（如 厂家：）</span>
                </label>
                <button
                  type="button"
                  onClick={() => setFieldPickerMode(null)}
                  className="p-1 rounded text-slate-400 hover:text-slate-700 hover:bg-slate-100 cursor-pointer"
                  aria-label="关闭字段选择器"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="relative flex-1 min-w-[180px]">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={fieldSearch}
                  onChange={(e) => setFieldSearch(e.target.value)}
                  placeholder="搜索字段名或值，如 厂家 / 电话 / 检定 / 位置..."
                  className="w-full h-7.5 pl-8 pr-2.5 rounded-md border border-slate-200 bg-slate-50 focus:bg-white text-xs text-slate-900 focus:outline-none focus:border-blue-600"
                />
              </div>

              <div className="flex flex-wrap items-center gap-1">
                {FIELD_GROUPS.map((g) => (
                  <button
                    key={g}
                    type="button"
                    onClick={() => setFieldGroup(g)}
                    className={`h-7 px-2 rounded-md text-[11px] transition cursor-pointer ${
                      fieldGroup === g
                        ? 'bg-slate-900 text-white font-medium'
                        : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                    }`}
                  >
                    {g}
                  </button>
                ))}
              </div>
            </div>

            <div className="max-h-44 overflow-y-auto grid grid-cols-1 sm:grid-cols-2 gap-1.5 pr-1">
              {filteredVariables.map((v) => {
                const liveVal = activeItem ? resolveB32FieldValue(v.key, activeItem) : '-';
                return (
                  <button
                    key={v.key}
                    type="button"
                    onClick={() => handlePickField(v)}
                    className="px-2.5 py-1.5 rounded-md border border-slate-200 hover:border-blue-400 hover:bg-blue-50/50 text-left flex items-center justify-between gap-2 transition cursor-pointer"
                  >
                    <div className="min-w-0">
                      <div className="text-[11px] font-semibold text-slate-800 truncate">
                        {v.label}
                      </div>
                      <div className="text-[10px] text-slate-500 truncate">
                        当前值：{liveVal}
                      </div>
                    </div>
                    <span className="text-[10px] font-mono text-slate-400 shrink-0">
                      {fieldPickerMode === 'new_row' ? '+ 添加行' : '+ 插入'}
                    </span>
                  </button>
                );
              })}
              {filteredVariables.length === 0 && (
                <div className="col-span-2 py-4 text-center text-[11px] text-slate-400">
                  未找到匹配的设备字段
                </div>
              )}
            </div>
          </div>
        )}

        {/* 元素图层切换与精细属性调节 */}
        {!isImageOnlyMode && (
          <div className="space-y-3 pt-1">
            {/* 元素可见性快捷条 */}
            <div className="flex flex-wrap items-center gap-1.5">
              {template.elements.map((el) => {
                const isSelected = selectedId === el.id;
                return (
                  <div
                    key={el.id}
                    className={`inline-flex items-center rounded-md border text-[11px] overflow-hidden ${
                      isSelected
                        ? 'border-blue-600 bg-blue-50 text-blue-900'
                        : el.visible
                          ? 'border-slate-200 bg-white text-slate-700'
                          : 'border-slate-200 bg-slate-50 text-slate-400'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => setSelectedId(el.id)}
                      className="px-2 py-1 hover:bg-slate-100/70 cursor-pointer"
                    >
                      {el.label}
                    </button>
                    <button
                      type="button"
                      onClick={() => updateElement(el.id, { visible: !el.visible })}
                      className="px-1.5 py-1 border-l border-slate-200/80 hover:bg-slate-100 cursor-pointer"
                      title={el.visible ? '隐藏此元素' : '显示此元素'}
                    >
                      {el.visible ? (
                        <Eye className="w-3 h-3" />
                      ) : (
                        <EyeOff className="w-3 h-3 opacity-60" />
                      )}
                    </button>
                  </div>
                );
              })}
            </div>

            {/* 选中元素详细参数 */}
            {selectedElement && (
              <div className="p-3 rounded-lg bg-slate-50 border border-slate-200/90 space-y-2.5 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="font-semibold text-slate-800">{selectedElement.label}</span>
                    {selectedElement.type === 'text' && (
                      <span className="text-[11px] text-slate-400">
                        支持键盘方向键微调（Shift 步进 0.1mm）
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-2">
                    {selectedElement.custom && (
                      <button
                        type="button"
                        onClick={() => handleDeleteElement(selectedElement.id)}
                        className="text-[11px] text-rose-600 hover:text-rose-700 inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Trash2 className="w-3 h-3" />
                        <span>删除</span>
                      </button>
                    )}
                  </div>
                </div>

                {selectedElement.type === 'text' && (
                  <div className="space-y-1.5">
                    <div className="flex items-center gap-1.5">
                      <input
                        ref={textInputRef}
                        type="text"
                        value={selectedElement.textTemplate || ''}
                        onChange={(e) =>
                          updateElement(selectedElement.id, { textTemplate: e.target.value })
                        }
                        placeholder="输入文字内容，或从右侧插入任意台账字段"
                        className="flex-1 h-8 px-2.5 rounded-lg border border-slate-200 bg-white text-xs text-slate-900 focus:outline-none focus:border-blue-600"
                      />
                      <button
                        type="button"
                        onClick={() =>
                          setFieldPickerMode((m) => (m === 'insert' ? null : 'insert'))
                        }
                        className={`h-8 px-2.5 rounded-lg border text-[11px] font-medium inline-flex items-center gap-1 shrink-0 cursor-pointer ${
                          fieldPickerMode === 'insert'
                            ? 'border-blue-600 bg-blue-600 text-white'
                            : 'border-slate-300 bg-white hover:bg-slate-100 text-slate-800'
                        }`}
                      >
                        <Database className="w-3 h-3" />
                        <span>全部字段 ({B32_TEMPLATE_VARIABLES.length})</span>
                      </button>
                    </div>
                    <div className="flex flex-wrap items-center gap-1">
                      <span className="text-[10px] text-slate-400 mr-1">常用插入</span>
                      {quickVariables.map((v) => (
                        <button
                          key={v.key}
                          type="button"
                          onClick={() => insertVariableIntoSelected(v, false)}
                          className="px-1.5 py-0.5 rounded border border-slate-200 bg-white hover:bg-slate-100 text-[10px] text-slate-600 cursor-pointer"
                        >
                          {v.label}
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {/* 位置与尺寸参数 */}
                <div className="flex flex-wrap items-center gap-2.5">
                  <label className="inline-flex items-center gap-1 text-[11px] text-slate-600">
                    <span>X</span>
                    <input
                      type="number"
                      step={0.5}
                      value={selectedElement.x}
                      onChange={(e) =>
                        updateElement(selectedElement.id, {
                          x: clampMm(Number(e.target.value) || 0, -5, preset.widthMm)
                        })
                      }
                      className="w-14 h-7 px-1.5 rounded border border-slate-200 bg-white font-mono tabular-nums text-slate-900"
                    />
                  </label>
                  <label className="inline-flex items-center gap-1 text-[11px] text-slate-600">
                    <span>Y</span>
                    <input
                      type="number"
                      step={0.5}
                      value={selectedElement.y}
                      onChange={(e) =>
                        updateElement(selectedElement.id, {
                          y: clampMm(Number(e.target.value) || 0, -5, preset.heightMm)
                        })
                      }
                      className="w-14 h-7 px-1.5 rounded border border-slate-200 bg-white font-mono tabular-nums text-slate-900"
                    />
                  </label>
                  <label className="inline-flex items-center gap-1 text-[11px] text-slate-600">
                    <span>宽</span>
                    <input
                      type="number"
                      step={0.5}
                      min={1}
                      value={selectedElement.width}
                      onChange={(e) => {
                        const val = clampMm(Number(e.target.value) || 2, 1, preset.widthMm);
                        updateElement(
                          selectedElement.id,
                          selectedElement.type === 'qrCode'
                            ? { width: val, height: val }
                            : { width: val }
                        );
                      }}
                      className="w-14 h-7 px-1.5 rounded border border-slate-200 bg-white font-mono tabular-nums text-slate-900"
                    />
                  </label>
                  <label className="inline-flex items-center gap-1 text-[11px] text-slate-600">
                    <span>高</span>
                    <input
                      type="number"
                      step={0.2}
                      min={0.2}
                      value={selectedElement.height}
                      onChange={(e) => {
                        const val = clampMm(Number(e.target.value) || 1, 0.2, preset.heightMm);
                        updateElement(
                          selectedElement.id,
                          selectedElement.type === 'qrCode'
                            ? { width: val, height: val }
                            : { height: val }
                        );
                      }}
                      className="w-14 h-7 px-1.5 rounded border border-slate-200 bg-white font-mono tabular-nums text-slate-900"
                    />
                  </label>

                  {selectedElement.type === 'text' && (
                    <>
                      <label className="inline-flex items-center gap-1 text-[11px] text-slate-600">
                        <span>字体</span>
                        <select
                          value={selectedElement.fontFamily || template.defaultFontFamily || 'default'}
                          onChange={(e) =>
                            updateElement(selectedElement.id, {
                              fontFamily: e.target.value as B32FontFamilyId
                            })
                          }
                          className="h-7 px-1.5 rounded border border-slate-200 bg-white text-[11px] text-slate-900"
                        >
                          {B32_FONT_OPTIONS.map((f) => (
                            <option key={f.id} value={f.id}>
                              {f.label}
                            </option>
                          ))}
                        </select>
                      </label>

                      <label className="inline-flex items-center gap-1 text-[11px] text-slate-600">
                        <span>字号</span>
                        <input
                          type="number"
                          step={0.2}
                          min={1.2}
                          max={12}
                          value={selectedElement.fontSize ?? 2.4}
                          onChange={(e) =>
                            updateElement(selectedElement.id, {
                              fontSize: clampMm(Number(e.target.value) || 2.4, 1.2, 12)
                            })
                          }
                          className="w-14 h-7 px-1.5 rounded border border-slate-200 bg-white font-mono tabular-nums text-slate-900"
                        />
                      </label>

                      <button
                        type="button"
                        onClick={() =>
                          updateElement(selectedElement.id, { bold: !selectedElement.bold })
                        }
                        className={`w-7 h-7 rounded border flex items-center justify-center cursor-pointer ${
                          selectedElement.bold
                            ? 'border-slate-900 bg-slate-900 text-white'
                            : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-100'
                        }`}
                        title="加粗"
                      >
                        <Bold className="w-3.5 h-3.5" />
                      </button>

                      <button
                        type="button"
                        onClick={() =>
                          updateElement(selectedElement.id, { italic: !selectedElement.italic })
                        }
                        className={`w-7 h-7 rounded border flex items-center justify-center cursor-pointer ${
                          selectedElement.italic
                            ? 'border-slate-900 bg-slate-900 text-white'
                            : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-100'
                        }`}
                        title="斜体"
                      >
                        <Italic className="w-3.5 h-3.5" />
                      </button>

                      <div className="inline-flex rounded border border-slate-200 overflow-hidden bg-white">
                        {(
                          [
                            { v: 0 as const, icon: AlignLeft, label: '左对齐' },
                            { v: 1 as const, icon: AlignCenter, label: '居中' },
                            { v: 2 as const, icon: AlignRight, label: '右对齐' }
                          ] as const
                        ).map(({ v, icon: Icon, label }) => (
                          <button
                            key={v}
                            type="button"
                            onClick={() => updateElement(selectedElement.id, { alignH: v })}
                            className={`w-7 h-7 flex items-center justify-center cursor-pointer ${
                              (selectedElement.alignH ?? 0) === v
                                ? 'bg-slate-900 text-white'
                                : 'text-slate-600 hover:bg-slate-100'
                            }`}
                            title={label}
                          >
                            <Icon className="w-3.5 h-3.5" />
                          </button>
                        ))}
                      </div>
                    </>
                  )}

                  {(selectedElement.type === 'line' || selectedElement.type === 'graph') && (
                    <div className="inline-flex rounded border border-slate-200 overflow-hidden bg-white text-[11px]">
                      <button
                        type="button"
                        onClick={() => updateElement(selectedElement.id, { lineType: 1 })}
                        className={`px-2 h-7 cursor-pointer ${
                          (selectedElement.lineType ?? 1) === 1
                            ? 'bg-slate-900 text-white'
                            : 'text-slate-600 hover:bg-slate-100'
                        }`}
                      >
                        实线
                      </button>
                      <button
                        type="button"
                        onClick={() => updateElement(selectedElement.id, { lineType: 2 })}
                        className={`px-2 h-7 cursor-pointer ${
                          selectedElement.lineType === 2
                            ? 'bg-slate-900 text-white'
                            : 'text-slate-600 hover:bg-slate-100'
                        }`}
                      >
                        虚线
                      </button>
                    </div>
                  )}
                </div>

                {hasCustomFontInTemplate && selectedElement.type === 'text' && (
                  <div className="text-[11px] text-slate-500 pt-1 border-t border-slate-200/70">
                    已启用自定义字体/斜体：打印时将按 {printerProfile.shortLabel} {printerProfile.dpi}dpi 原生分辨率渲染输出，确保实机字体与预览完全一致。
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
