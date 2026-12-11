import React, { useEffect, useMemo, useState } from 'react';
import QRCode from 'qrcode';
import {
  X,
  Printer,
  QrCode,
  CheckCircle2,
  AlertTriangle,
  Sparkles,
  Download,
  RefreshCw,
  FileDown,
  ExternalLink,
  StopCircle
} from 'lucide-react';
import { MedicalEquipment } from '../types';
import {
  A4OfficePrintSettings,
  BadgePaperMode,
  BadgeSizePresetId,
  BadgeStyleMode,
  DEFAULT_A4_OFFICE_SETTINGS,
  SystemDriverPrinterProfile,
  buildBadgePrintItemFromEquipment,
  getAllBadgeSizePresets,
  getBadgeSizePreset,
  loadA4OfficePrintSettings,
  loadActiveSystemDriverPrinterId,
  loadBadgePrintPrefs,
  loadSystemDriverPrinters,
  normalizeA4OfficeSettings,
  printEquipmentBadges,
  saveA4OfficePrintSettings,
  saveActiveSystemDriverPrinterId,
  saveBadgePrintPrefs,
  saveSystemDriverPrinters
} from '../utils/badgePrintEngine';
import {
  B32LabelTemplate,
  B32PersistentConfig,
  NIIMBOT_CONSUMABLE_PRESETS,
  NiimbotB32Settings,
  NiimbotConsumablePreset,
  NiimbotPrinterModelId,
  NiimbotSdkState,
  SavedB32TemplateRecord,
  fetchB32PersistentConfigFromServer,
  getB32FontCss,
  getNiimbotPrinterProfile,
  inferNiimbotModelFromPrinterName,
  loadB32PersistentConfigLocal,
  loadB32Template,
  loadNiimbotB32Settings,
  niimbotB32Client,
  resetB32Template,
  resolveB32TextTemplate,
  saveB32PersistentConfigToServer,
  saveB32Template,
  saveNiimbotB32Settings
} from '../utils/niimbotB32Sdk';
import { B32PrintWorkspace } from './B32PrintWorkspace';
import { A4OfficePrintWorkspace } from './A4OfficePrintWorkspace';

export interface QrLabelModalProps {
  isOpen: boolean;
  onClose: () => void;
  equipmentList: MedicalEquipment[];
  onEquipmentUpdated?: (updatedItems: MedicalEquipment[]) => void;
  caoliaoTemplateId?: string;
  mintEndpoint?: string;
  mintPayloadKey?: 'equipmentIds' | 'terminalIds';
  /** 以嵌入式工作台模式渲染（用于独立「标牌打印中心」页面，无弹窗遮罩） */
  embedded?: boolean;
  /** 自定义标题（可选） */
  headerTitle?: string;
  /** 自定义副标题（可选） */
  customSubtitle?: string;
  /** 当前展示是否为示例预览数据（队列为空时用于模板排版与打印机调试） */
  isSamplePreview?: boolean;
  /** 隐藏草料未生码提示条（用于自由自定义贴纸打印） */
  hideCaoliaoMintBanner?: boolean;
  /** 自由自定义打印自适应模板工厂（传入时按当前纸张规格自动生成贴纸版式，不覆盖永久模板） */
  adaptiveTemplateFactory?: (size: {
    sizePreset: BadgeSizePresetId;
    widthMm: number;
    heightMm: number;
    paperColor?: 'white' | 'yellow';
  }) => B32LabelTemplate | null;
  /** 当自适应模板输入变化时递增/变更此 key 以实时刷新排版预览 */
  adaptiveTemplateKey?: string;
}

function isRealCaoliaoCode(eq: MedicalEquipment): boolean {
  const numericId = /^\d{5,20}$/.test(String(eq.codeId || '').trim());
  const hasUrl = Boolean(eq.caoliaoUrl && /^https?:\/\//i.test(eq.caoliaoUrl));
  return numericId || hasUrl;
}

function getRealNumericCodeId(eq: MedicalEquipment): string | null {
  const c = String(eq.codeId || '').trim();
  return /^\d{5,20}$/.test(c) ? c : null;
}

export const QrLabelModal: React.FC<QrLabelModalProps> = ({
  isOpen,
  onClose,
  equipmentList,
  onEquipmentUpdated,
  caoliaoTemplateId = '131886095',
  mintEndpoint = '/api/caoliao/v2/create-codes',
  mintPayloadKey = 'equipmentIds',
  embedded = false,
  headerTitle,
  customSubtitle,
  isSamplePreview = false,
  hideCaoliaoMintBanner = false,
  adaptiveTemplateFactory,
  adaptiveTemplateKey
}) => {
  const [localList, setLocalList] = useState<MedicalEquipment[]>(equipmentList);
  const [styleMode, setStyleMode] = useState<BadgeStyleMode>('caoliao_mint');
  const savedPrefs = loadBadgePrintPrefs();
  const [sizePreset, setSizePreset] = useState<BadgeSizePresetId>(savedPrefs.sizePreset);
  const [paperMode, setPaperMode] = useState<BadgePaperMode>(savedPrefs.paperMode);
  const [showCutLines, setShowCutLines] = useState<boolean>(savedPrefs.showCutLines);
  const [copiesPerDevice, setCopiesPerDevice] = useState<number>(1);
  const [isPrinting, setIsPrinting] = useState(false);
  const [qrDataMap, setQrDataMap] = useState<Record<string, string>>({});
  const [officialPreviewMap, setOfficialPreviewMap] = useState<Record<string, string>>({});
  const [isLoadingOfficial, setIsLoadingOfficial] = useState(false);
  const [isMinting, setIsMinting] = useState(false);
  const [exportingFormat, setExportingFormat] = useState<'a4_pdf' | 'png_zip' | null>(null);
  const [statusBanner, setStatusBanner] = useState<{ type: 'success' | 'error' | 'info'; text: string } | null>(null);
  const [exportFiles, setExportFiles] = useState<{ url: string; filename?: string }[]>([]);

  // 精臣 B32 状态、参数、永久模板与自定义纸张规格
  const [persistentConfig, setPersistentConfig] = useState<B32PersistentConfig>(() =>
    loadB32PersistentConfigLocal()
  );
  const [b32Settings, setB32Settings] = useState<NiimbotB32Settings>(() => loadNiimbotB32Settings());
  const [b32State, setB32State] = useState<NiimbotSdkState>(() => niimbotB32Client.getState());
  const [b32PreviewUrl, setB32PreviewUrl] = useState<string | null>(null);
  const [isGeneratingB32Preview, setIsGeneratingB32Preview] = useState(false);
  const [isScanningWifi, setIsScanningWifi] = useState(false);
  const [showB32Trace, setShowB32Trace] = useState(false);
  const [activeTemplateId, setActiveTemplateId] = useState<string | null>(() => {
    const cfg = loadB32PersistentConfigLocal();
    const mappedId = cfg.activeTemplateBySize?.[savedPrefs.sizePreset];
    return mappedId && cfg.savedTemplates.some((t) => t.id === mappedId) ? mappedId : null;
  });
  const [hasUnsavedTemplateChanges, setHasUnsavedTemplateChanges] = useState(false);
  const [isSavingConfig, setIsSavingConfig] = useState(false);
  const [b32Template, setB32Template] = useState<B32LabelTemplate>(() => {
    const cfg = loadB32PersistentConfigLocal();
    const mappedId = cfg.activeTemplateBySize?.[savedPrefs.sizePreset];
    const matched = mappedId ? cfg.savedTemplates.find((t) => t.id === mappedId) : null;
    return matched ? matched.template : loadB32Template(savedPrefs.sizePreset, 'caoliao_mint');
  });

  // 系统驱动标签机：多台驱动打印机方案（保存各自纸张、偏移、旋转、份数与模板）
  const [systemPrinters, setSystemPrinters] = useState<SystemDriverPrinterProfile[]>(() =>
    loadSystemDriverPrinters()
  );
  const [activeSystemPrinterId, setActiveSystemPrinterId] = useState<string>(() =>
    loadActiveSystemDriverPrinterId(loadSystemDriverPrinters())
  );

  // A4 办公打印：排版网格、出血、裁切线与整页偏移设置（本地持久化）
  const [officeSettings, setOfficeSettings] = useState<A4OfficePrintSettings>(() =>
    loadA4OfficePrintSettings()
  );

  const updateOfficeSettings = (patch: Partial<A4OfficePrintSettings>) => {
    setOfficeSettings((prev) => {
      const next = normalizeA4OfficeSettings({ ...prev, ...patch });
      saveA4OfficePrintSettings(next);
      return next;
    });
    if (patch.cutMarkStyle !== undefined) {
      updatePrintPrefs({ showCutLines: patch.cutMarkStyle !== 'none' });
    }
  };

  const resetOfficeSettings = () => {
    const fresh = { ...DEFAULT_A4_OFFICE_SETTINGS };
    setOfficeSettings(fresh);
    saveA4OfficePrintSettings(fresh);
    updatePrintPrefs({ showCutLines: true });
  };

  useEffect(() => {
    return niimbotB32Client.subscribe(setB32State);
  }, []);

  // 打开弹窗时从服务端同步最新的永久模板与自定义纸张规格
  useEffect(() => {
    if (!isOpen) return;
    let cancelled = false;
    fetchB32PersistentConfigFromServer().then((cfg) => {
      if (cancelled) return;
      setPersistentConfig(cfg);
      if (adaptiveTemplateFactory) return;
      const mappedId = cfg.activeTemplateBySize?.[sizePreset];
      if (mappedId) {
        const matched = cfg.savedTemplates.find((t) => t.id === mappedId);
        if (matched) {
          setActiveTemplateId(matched.id);
          setB32Template(matched.template);
          setHasUnsavedTemplateChanges(false);
        }
      }
    });
    return () => {
      cancelled = true;
    };
  }, [isOpen, Boolean(adaptiveTemplateFactory)]);

  // 尺寸、版式或自由自定义自适应模板变化时，自动刷新当前排版
  useEffect(() => {
    if (adaptiveTemplateFactory) {
      const preset = getBadgeSizePreset(sizePreset);
      const generated = adaptiveTemplateFactory({
        sizePreset,
        widthMm: preset.widthMm,
        heightMm: preset.heightMm,
        paperColor: preset.paperColor
      });
      if (generated) {
        setActiveTemplateId(null);
        setB32Template(generated);
        setHasUnsavedTemplateChanges(false);
        return;
      }
    }
    const mappedId = persistentConfig.activeTemplateBySize?.[sizePreset];
    const matched = mappedId
      ? persistentConfig.savedTemplates.find((t) => t.id === mappedId)
      : null;
    if (matched) {
      setActiveTemplateId(matched.id);
      setB32Template(matched.template);
    } else {
      setActiveTemplateId(null);
      setB32Template(loadB32Template(sizePreset, styleMode));
    }
    setHasUnsavedTemplateChanges(false);
  }, [sizePreset, styleMode, Boolean(adaptiveTemplateFactory), adaptiveTemplateKey]);

  const persistConfigAndNotify = async (
    nextConfig: B32PersistentConfig,
    successText: string
  ) => {
    setPersistentConfig(nextConfig);
    setIsSavingConfig(true);
    const result = await saveB32PersistentConfigToServer(nextConfig);
    setIsSavingConfig(false);
    if (result.syncedToServer) {
      setStatusBanner({ type: 'success', text: successText });
    } else {
      setStatusBanner({
        type: 'info',
        text: `${successText}（已保存至本机浏览器，服务端同步提示：${result.error || '离线'}）`
      });
    }
  };

  const patchActiveSystemPrinter = (patch: Partial<SystemDriverPrinterProfile>) => {
    setSystemPrinters((prev) => {
      const next = prev.map((p) => (p.id === activeSystemPrinterId ? { ...p, ...patch } : p));
      saveSystemDriverPrinters(next);
      return next;
    });
  };

  const handleSelectSystemPrinter = (printerId: string) => {
    const target = systemPrinters.find((p) => p.id === printerId);
    if (!target) return;
    setActiveSystemPrinterId(target.id);
    saveActiveSystemDriverPrinterId(target.id);
    updatePrintPrefs({ sizePreset: target.sizePreset, paperMode: 'thermal_roll' });
    setCopiesPerDevice(Math.max(1, Math.min(20, target.copies || 1)));
    updateB32Settings(
      {
        consumableId: target.consumableId,
        offsetXMm: target.offsetXMm || 0,
        offsetYMm: target.offsetYMm || 0,
        rotate: target.rotate || 0
      },
      target.sizePreset
    );
    if (target.templateId) {
      const tpl = persistentConfig.savedTemplates.find((t) => t.id === target.templateId);
      if (tpl) {
        setActiveTemplateId(tpl.id);
        setB32Template(tpl.template);
        setHasUnsavedTemplateChanges(false);
      }
    }
    setStatusBanner({
      type: 'info',
      text: `已切换系统驱动方案「${target.name}」（${getBadgeSizePreset(target.sizePreset).label}，偏移 ${target.offsetXMm}/${target.offsetYMm}mm，旋转 ${target.rotate}°）。`
    });
  };

  const handleAddSystemPrinter = (name: string, note?: string) => {
    const newId = `sys_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`;
    const newProfile: SystemDriverPrinterProfile = {
      id: newId,
      name,
      note,
      sizePreset,
      consumableId: b32Settings.consumableId,
      offsetXMm: b32Settings.offsetXMm || 0,
      offsetYMm: b32Settings.offsetYMm || 0,
      rotate: b32Settings.rotate || 0,
      copies: copiesPerDevice,
      templateId: activeTemplateId,
      isCustom: true
    };
    const next = [...systemPrinters, newProfile];
    setSystemPrinters(next);
    saveSystemDriverPrinters(next);
    setActiveSystemPrinterId(newId);
    saveActiveSystemDriverPrinterId(newId);
    setStatusBanner({
      type: 'success',
      text: `已添加系统驱动打印机方案「${name}」，后续切换可自动恢复其纸张与偏移校准。`
    });
  };

  const handleDeleteSystemPrinter = (printerId: string) => {
    const target = systemPrinters.find((p) => p.id === printerId);
    if (!target?.isCustom) return;
    const next = systemPrinters.filter((p) => p.id !== printerId);
    setSystemPrinters(next);
    saveSystemDriverPrinters(next);
    if (activeSystemPrinterId === printerId && next[0]) {
      setActiveSystemPrinterId(next[0].id);
      saveActiveSystemDriverPrinterId(next[0].id);
    }
    setStatusBanner({
      type: 'info',
      text: `已删除系统驱动打印机方案「${target.name}」。`
    });
  };

  const updateB32Settings = (patch: Partial<NiimbotB32Settings>, targetSize?: BadgeSizePresetId) => {
    const activeSizeKey = targetSize || sizePreset;
    setB32Settings((prev) => {
      const next: NiimbotB32Settings = { ...prev, ...patch };
      next.calibrationBySize = {
        ...(prev.calibrationBySize || {}),
        [activeSizeKey]: {
          offsetXMm: next.offsetXMm,
          offsetYMm: next.offsetYMm,
          density: next.density,
          paperType: next.paperType,
          rotate: next.rotate
        }
      };
      saveNiimbotB32Settings(next);
      return next;
    });
    if (paperMode === 'thermal_roll') {
      const sysPatch: Partial<SystemDriverPrinterProfile> = {};
      if (patch.offsetXMm !== undefined) sysPatch.offsetXMm = patch.offsetXMm;
      if (patch.offsetYMm !== undefined) sysPatch.offsetYMm = patch.offsetYMm;
      if (patch.rotate !== undefined) sysPatch.rotate = patch.rotate;
      if (patch.consumableId !== undefined) sysPatch.consumableId = patch.consumableId;
      if (Object.keys(sysPatch).length > 0) {
        patchActiveSystemPrinter(sysPatch);
      }
    }
    setB32PreviewUrl(null);
  };

  const handleSelectB32Consumable = (consumable: NiimbotConsumablePreset) => {
    const nextPaperMode: BadgePaperMode = paperMode === 'thermal_roll' ? 'thermal_roll' : 'niimbot_b32';
    updatePrintPrefs({ sizePreset: consumable.sizePreset, paperMode: nextPaperMode });
    setB32Settings((prev) => {
      const profile = getNiimbotPrinterProfile(prev.printerModel);
      const savedCal = prev.calibrationBySize?.[consumable.sizePreset];
      const rawDensity = savedCal?.density ?? consumable.defaultDensity;
      const clampedDensity = Math.max(profile.minDensity, Math.min(profile.maxDensity, rawDensity));
      const next: NiimbotB32Settings = {
        ...prev,
        consumableId: consumable.id,
        paperType: savedCal?.paperType ?? consumable.paperType,
        printMode: profile.allowManualPrintMode ? prev.printMode : profile.printMode,
        density: clampedDensity,
        rotate: savedCal?.rotate ?? 0,
        offsetXMm: savedCal?.offsetXMm ?? 0,
        offsetYMm: savedCal?.offsetYMm ?? 0
      };
      saveNiimbotB32Settings(next);
      return next;
    });
    if (paperMode === 'thermal_roll') {
      patchActiveSystemPrinter({
        sizePreset: consumable.sizePreset,
        consumableId: consumable.id
      });
    }
    setB32PreviewUrl(null);
  };

  const handlePrinterModelChange = (modelId: NiimbotPrinterModelId) => {
    const profile = getNiimbotPrinterProfile(modelId);
    const prevProfile = getNiimbotPrinterProfile(b32Settings.printerModel);
    const connectedName = b32State.selectedPrinter;
    const onlinePrinters = b32State.printers;
    const modelMap: Record<string, NiimbotPrinterModelId> = {
      ...(b32Settings.modelByPrinterName || {})
    };
    const hwMap = b32State.hardwareModeByPrinter || {};

    // 在线多台 USB 打印机时，按「历史绑定 -> 名称前缀 -> 硬件热敏/热转印特征」自动匹配对应端口
    let autoTargetPrinter = onlinePrinters.find((p) => modelMap[p.name] === profile.id);
    if (!autoTargetPrinter) {
      autoTargetPrinter = onlinePrinters.find(
        (p) => inferNiimbotModelFromPrinterName(p.name) === profile.id
      );
    }
    if (!autoTargetPrinter && !profile.allowManualPrintMode && onlinePrinters.length > 1) {
      const desiredHw = profile.printMode === 2 ? 'thermal_transfer' : 'thermal';
      const oppositeHw = desiredHw === 'thermal_transfer' ? 'thermal' : 'thermal_transfer';
      autoTargetPrinter = onlinePrinters.find((p) => hwMap[p.name] === desiredHw);
      if (!autoTargetPrinter && connectedName) {
        const currentHw =
          hwMap[connectedName] ||
          (b32State.detectedHardwareMode === 'thermal_transfer' ? 'thermal_transfer' : undefined);
        if (currentHw === oppositeHw) {
          autoTargetPrinter = onlinePrinters.find(
            (p) => p.name !== connectedName && hwMap[p.name] !== oppositeHw
          );
        }
      }
    }

    const shouldAutoSwitchPort = Boolean(
      autoTargetPrinter &&
        b32State.wsConnected &&
        (!b32State.printerConnected || autoTargetPrinter.name !== connectedName)
    );

    if (shouldAutoSwitchPort && autoTargetPrinter) {
      // 自动切走前，如旧设备尚未记住型号且模式吻合，先保留旧设备的型号绑定，方便下次切回时自动切回端口
      if (connectedName && !modelMap[connectedName]) {
        const currentHw =
          hwMap[connectedName] ||
          (b32State.detectedHardwareMode === 'thermal_transfer' ? 'thermal_transfer' : undefined);
        const prevHw = prevProfile.printMode === 2 ? 'thermal_transfer' : 'thermal';
        if (!currentHw || currentHw === prevHw) {
          modelMap[connectedName] = prevProfile.id;
        }
      }
      modelMap[autoTargetPrinter.name] = profile.id;

      updateB32Settings({
        printerModel: profile.id,
        printMode: profile.printMode,
        density: profile.defaultDensity,
        modelByPrinterName: modelMap
      });

      const targetDevice = autoTargetPrinter;
      setStatusBanner({
        type: 'info',
        text: `已切换机型为「${profile.shortLabel}」，正在自动切换至 USB 设备 ${targetDevice.name} (端口 ${targetDevice.port})...`
      });
      niimbotB32Client
        .selectAndInitPrinter(targetDevice.name)
        .then(() => {
          setStatusBanner({
            type: 'success',
            text: `已切换至「${profile.shortLabel}」，并自动连接 USB 设备 ${targetDevice.name} (端口 ${targetDevice.port})。`
          });
        })
        .catch((err: any) => {
          setStatusBanner({
            type: 'error',
            text: err?.message || `自动切换至 ${targetDevice.name} 失败`
          });
        });
      return;
    }

    if (connectedName) {
      const currentHw =
        hwMap[connectedName] ||
        (b32State.detectedHardwareMode === 'thermal_transfer' ? 'thermal_transfer' : undefined);
      const desiredHw = profile.printMode === 2 ? 'thermal_transfer' : 'thermal';
      if (profile.allowManualPrintMode || !currentHw || currentHw === desiredHw) {
        modelMap[connectedName] = profile.id;
      }
    }

    updateB32Settings({
      printerModel: profile.id,
      printMode: profile.printMode,
      density: profile.defaultDensity,
      modelByPrinterName: modelMap
    });
    setStatusBanner({
      type: 'info',
      text: `已切换打印机型号为「${profile.shortLabel}」（${profile.dpi}dpi ${profile.printModeLabel}，最大宽度 ${profile.maxWidthMm}mm，浓度 ${profile.minDensity}~${profile.maxDensity}）。`
    });
  };

  const handleAddCustomPaper = async (newPreset: NiimbotConsumablePreset) => {
    const nextConfig: B32PersistentConfig = {
      ...persistentConfig,
      customPaperPresets: [...persistentConfig.customPaperPresets, newPreset]
    };
    await persistConfigAndNotify(
      nextConfig,
      `已永久保存自定义纸张规格「${newPreset.code}」(${newPreset.widthMm}×${newPreset.heightMm}mm)`
    );
    handleSelectB32Consumable(newPreset);
  };

  const handleDeleteCustomPaper = async (paperId: string) => {
    const removed = persistentConfig.customPaperPresets.find((p) => p.id === paperId);
    const nextCustom = persistentConfig.customPaperPresets.filter((p) => p.id !== paperId);
    const nextActiveMap = { ...persistentConfig.activeTemplateBySize };
    if (removed) {
      delete nextActiveMap[removed.sizePreset];
    }
    const nextConfig: B32PersistentConfig = {
      ...persistentConfig,
      customPaperPresets: nextCustom,
      activeTemplateBySize: nextActiveMap
    };
    await persistConfigAndNotify(
      nextConfig,
      `已删除自定义纸张规格「${removed?.code || paperId}」`
    );
    if (removed && sizePreset === removed.sizePreset) {
      handleSelectB32Consumable(NIIMBOT_CONSUMABLE_PRESETS[0]);
    }
  };

  const handleSelectSavedTemplate = async (templateId: string | null) => {
    if (!templateId) {
      setActiveTemplateId(null);
      setB32Template(loadB32Template(sizePreset, styleMode));
      setHasUnsavedTemplateChanges(false);
      setB32PreviewUrl(null);
      const nextActiveMap = { ...persistentConfig.activeTemplateBySize };
      delete nextActiveMap[sizePreset];
      const nextConfig: B32PersistentConfig = {
        ...persistentConfig,
        activeTemplateBySize: nextActiveMap
      };
      setPersistentConfig(nextConfig);
      saveB32PersistentConfigToServer(nextConfig);
      return;
    }

    const found = persistentConfig.savedTemplates.find((t) => t.id === templateId);
    if (!found) return;

    const nextActiveMap = {
      ...persistentConfig.activeTemplateBySize,
      [found.sizePreset]: found.id
    };
    const nextConfig: B32PersistentConfig = {
      ...persistentConfig,
      activeTemplateBySize: nextActiveMap
    };
    setPersistentConfig(nextConfig);
    saveB32PersistentConfigToServer(nextConfig);

    if (found.sizePreset !== sizePreset) {
      updatePrintPrefs({
        sizePreset: found.sizePreset,
        paperMode: paperMode === 'thermal_roll' ? 'thermal_roll' : 'niimbot_b32'
      });
    }
    if (paperMode === 'thermal_roll') {
      patchActiveSystemPrinter({ sizePreset: found.sizePreset, templateId: found.id });
    }
    setActiveTemplateId(found.id);
    setB32Template(found.template);
    setHasUnsavedTemplateChanges(false);
    setB32PreviewUrl(null);
    updateB32Settings(
      {
        paperType: found.paperType,
        ...(found.defaultDensity ? { density: found.defaultDensity } : {})
      },
      found.sizePreset
    );
  };

  const handleSaveCurrentTemplate = async (name?: string) => {
    const presetNow = getBadgeSizePreset(sizePreset);
    const nowIso = new Date().toISOString();
    const existing = activeTemplateId
      ? persistentConfig.savedTemplates.find((t) => t.id === activeTemplateId)
      : null;

    if (existing) {
      const updatedRecord: SavedB32TemplateRecord = {
        ...existing,
        name: (name || existing.name).trim() || existing.name,
        sizePreset,
        widthMm: presetNow.widthMm,
        heightMm: presetNow.heightMm,
        paperColor: b32Template.paperColor,
        paperType: b32Settings.paperType,
        defaultDensity: b32Settings.density,
        template: { ...b32Template, sizePreset, widthMm: presetNow.widthMm, heightMm: presetNow.heightMm },
        updatedAt: nowIso
      };
      const nextConfig: B32PersistentConfig = {
        ...persistentConfig,
        savedTemplates: persistentConfig.savedTemplates.map((t) =>
          t.id === existing.id ? updatedRecord : t
        ),
        activeTemplateBySize: {
          ...persistentConfig.activeTemplateBySize,
          [sizePreset]: existing.id
        }
      };
      setHasUnsavedTemplateChanges(false);
      await persistConfigAndNotify(nextConfig, `已永久更新模板「${updatedRecord.name}」`);
      return;
    }

    await handleSaveAsNewTemplate(name || `${presetNow.widthMm}×${presetNow.heightMm} 自定义模板`);
  };

  const handleSaveAsNewTemplate = async (name: string) => {
    const presetNow = getBadgeSizePreset(sizePreset);
    const trimmedName = name.trim() || `${presetNow.widthMm}×${presetNow.heightMm} 自定义模板`;
    const newId = `tpl_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
    const newRecord: SavedB32TemplateRecord = {
      id: newId,
      name: trimmedName.slice(0, 40),
      sizePreset,
      widthMm: presetNow.widthMm,
      heightMm: presetNow.heightMm,
      paperColor: b32Template.paperColor,
      paperType: b32Settings.paperType,
      defaultDensity: b32Settings.density,
      template: { ...b32Template, sizePreset, widthMm: presetNow.widthMm, heightMm: presetNow.heightMm },
      updatedAt: new Date().toISOString()
    };
    const nextConfig: B32PersistentConfig = {
      ...persistentConfig,
      savedTemplates: [newRecord, ...persistentConfig.savedTemplates],
      activeTemplateBySize: {
        ...persistentConfig.activeTemplateBySize,
        [sizePreset]: newId
      }
    };
    setActiveTemplateId(newId);
    setHasUnsavedTemplateChanges(false);
    await persistConfigAndNotify(nextConfig, `已永久保存新模板「${newRecord.name}」`);
  };

  const handleDeleteSavedTemplate = async (templateId: string) => {
    const removed = persistentConfig.savedTemplates.find((t) => t.id === templateId);
    const nextTemplates = persistentConfig.savedTemplates.filter((t) => t.id !== templateId);
    const nextActiveMap: Record<string, string> = {};
    for (const [sz, tid] of Object.entries(persistentConfig.activeTemplateBySize || {})) {
      if (typeof tid === 'string' && tid !== templateId) {
        nextActiveMap[sz] = tid;
      }
    }
    const nextConfig: B32PersistentConfig = {
      ...persistentConfig,
      savedTemplates: nextTemplates,
      activeTemplateBySize: nextActiveMap
    };
    if (activeTemplateId === templateId) {
      setActiveTemplateId(null);
      setB32Template(loadB32Template(sizePreset, styleMode));
      setHasUnsavedTemplateChanges(false);
    }
    await persistConfigAndNotify(
      nextConfig,
      `已删除永久模板「${removed?.name || templateId}」`
    );
  };

  const handleUpdateB32Template = (nextTpl: B32LabelTemplate) => {
    setB32Template(nextTpl);
    saveB32Template(nextTpl, styleMode);
    if (activeTemplateId) {
      setHasUnsavedTemplateChanges(true);
    }
    setB32PreviewUrl(null);
  };

  const handleResetB32Template = () => {
    const fresh = resetB32Template(sizePreset, styleMode);
    setB32Template(fresh);
    if (activeTemplateId) {
      setHasUnsavedTemplateChanges(true);
    }
    setB32PreviewUrl(null);
  };

  const allSizePresets = useMemo(
    () => getAllBadgeSizePresets(),
    [persistentConfig.customPaperPresets]
  );

  const updatePrintPrefs = (next: Partial<{ sizePreset: BadgeSizePresetId; paperMode: BadgePaperMode; showCutLines: boolean }>) => {
    const merged = {
      sizePreset: next.sizePreset ?? sizePreset,
      paperMode: next.paperMode ?? paperMode,
      showCutLines: next.showCutLines ?? showCutLines
    };
    setSizePreset(merged.sizePreset);
    setPaperMode(merged.paperMode);
    setShowCutLines(merged.showCutLines);
    saveBadgePrintPrefs(merged);
    if (next.sizePreset && next.sizePreset !== sizePreset) {
      setB32PreviewUrl(null);
      const matchedCustom = persistentConfig.customPaperPresets.find(
        (c) => c.sizePreset === next.sizePreset
      );
      setB32Settings((prev) => {
        const profile = getNiimbotPrinterProfile(prev.printerModel);
        const savedCal = prev.calibrationBySize?.[next.sizePreset!];
        const nextConsumableId = matchedCustom
          ? matchedCustom.id
          : next.sizePreset === '60x40'
            ? 'v60x40_white'
            : next.sizePreset === '50x25'
              ? 'p50x25_yellow'
              : undefined;
        const rawDensity =
          savedCal?.density ??
          matchedCustom?.defaultDensity ??
          (next.sizePreset === '50x25' ? 10 : prev.density);
        const clampedDensity = Math.max(
          profile.minDensity,
          Math.min(profile.maxDensity, rawDensity)
        );
        const nextSettings: NiimbotB32Settings = {
          ...prev,
          consumableId: nextConsumableId,
          offsetXMm: savedCal?.offsetXMm ?? 0,
          offsetYMm: savedCal?.offsetYMm ?? 0,
          density: clampedDensity,
          paperType: savedCal?.paperType ?? matchedCustom?.paperType ?? prev.paperType,
          rotate: savedCal?.rotate ?? prev.rotate
        };
        saveNiimbotB32Settings(nextSettings);
        return nextSettings;
      });
    }
  };

  useEffect(() => {
    setLocalList(equipmentList);
    setStatusBanner(null);
    setExportFiles([]);
    setB32PreviewUrl(null);
  }, [equipmentList, isOpen]);

  const uncodedDevices = useMemo(
    () => localList.filter((eq) => !isRealCaoliaoCode(eq)),
    [localList]
  );

  const numericCodeIds = useMemo(
    () => localList.map(getRealNumericCodeId).filter((x): x is string => Boolean(x)),
    [localList]
  );

  // 本地生成高清晰度二维码 DataURL（优先真实草料活码链接）
  useEffect(() => {
    if (!isOpen || localList.length === 0) return;
    let cancelled = false;

    const generateAll = async () => {
      const nextMap: Record<string, string> = {};
      for (const eq of localList) {
        const numericId = getRealNumericCodeId(eq);
        const customQrPayload = String(
          (eq as MedicalEquipment & Record<string, unknown>).customQrPayload || ''
        ).trim();
        const qrPayload =
          customQrPayload ||
          eq.caoliaoUrl ||
          (numericId ? `https://cli.im/code/${numericId}` : `ID:${eq.id}|SN:${eq.sn || ''}|DEPT:${eq.department || ''}`);
        try {
          nextMap[eq.id] = await QRCode.toDataURL(qrPayload, {
            width: 300,
            margin: 1,
            errorCorrectionLevel: 'M',
            color: { dark: '#000000', light: '#FFFFFF' }
          });
        } catch {
          nextMap[eq.id] = '';
        }
      }
      if (!cancelled) setQrDataMap(nextMap);
    };

    generateAll();
    return () => {
      cancelled = true;
    };
  }, [isOpen, localList]);

  const safeParseJsonResponse = async (res: Response) => {
    const rawText = await res.text();
    try {
      return JSON.parse(rawText);
    } catch {
      throw new Error(`服务端返回了非 JSON 响应 (HTTP ${res.status})，请刷新页面或联系管理员重启服务`);
    }
  };

  // 当切换到“草料官方渲染原图”时，自动拉取 labels/preview
  const handleLoadOfficialPreviews = async (targetIds?: string[]) => {
    const ids = targetIds || numericCodeIds;
    if (ids.length === 0) {
      setStatusBanner({ type: 'info', text: '当前设备尚未绑定草料数字 code_id，请先点击「一键调用草料正式生码」。' });
      return;
    }
    setIsLoadingOfficial(true);
    try {
      const res = await fetch('/api/caoliao/v2/labels/preview', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ qrcodeIds: ids })
      });
      const json = await safeParseJsonResponse(res);
      if (json.success && Array.isArray(json.data?.items)) {
        const next: Record<string, string> = { ...officialPreviewMap };
        for (const item of json.data.items) {
          if (item.qrcodeId && item.previewUrl) {
            next[item.qrcodeId] = `/api/caoliao/v2/label-image-proxy?url=${encodeURIComponent(item.previewUrl)}`;
          }
        }
        setOfficialPreviewMap(next);
        if (json.data.items.length === 0) {
          setStatusBanner({ type: 'info', text: '草料云端暂未返回官方标牌预览图，可使用「五莲医院草料标准标识」直接打印。' });
        }
      } else {
        setStatusBanner({ type: 'error', text: json.error || '加载草料官方标牌预览失败' });
      }
    } catch (err: any) {
      setStatusBanner({ type: 'error', text: err.message || '网络异常，无法加载草料官方标牌预览' });
    } finally {
      setIsLoadingOfficial(false);
    }
  };

  useEffect(() => {
    if (isOpen && styleMode === 'caoliao_official' && numericCodeIds.length > 0) {
      const missing = numericCodeIds.filter((id) => !officialPreviewMap[id]);
      if (missing.length > 0) {
        handleLoadOfficialPreviews(missing);
      }
    }
  }, [isOpen, styleMode, numericCodeIds.join(',')]);

  if (!isOpen || localList.length === 0) return null;

  // 一键为当前列表中尚未生码的设备调用草料 OpenAPI V2 正式生码
  const handleMintUncodedNow = async () => {
    if (uncodedDevices.length === 0) return;
    setIsMinting(true);
    setStatusBanner(null);
    try {
      const mintBody: Record<string, any> = {
        [mintPayloadKey]: uncodedDevices.map((e) => e.id),
        templateId: caoliaoTemplateId
      };
      if (mintPayloadKey === 'equipmentIds') {
        mintBody.categoryId = 27368038;
      }
      const res = await fetch(mintEndpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(mintBody)
      });
      const json = await safeParseJsonResponse(res);
      if (!res.ok || !json.success) {
        setStatusBanner({ type: 'error', text: json.error || '草料正式生码失败，请检查 OpenAPI V2 密钥配置' });
        return;
      }

      const updatedArr: MedicalEquipment[] = Array.isArray(json.data?.updatedEquipments)
        ? json.data.updatedEquipments
        : [];
      const updatedMap = new Map(updatedArr.map((e) => [e.id, e]));

      const nextList = localList.map((eq) => updatedMap.get(eq.id) || eq);
      setLocalList(nextList);

      // 写入随生码返回的官方标牌预览图
      if (Array.isArray(json.data?.labelPreviews) && json.data.labelPreviews.length > 0) {
        const nextPreview: Record<string, string> = { ...officialPreviewMap };
        for (const p of json.data.labelPreviews) {
          if (p.qrcodeId && p.previewUrl) {
            nextPreview[p.qrcodeId] = `/api/caoliao/v2/label-image-proxy?url=${encodeURIComponent(p.previewUrl)}`;
          }
        }
        setOfficialPreviewMap(nextPreview);
      }

      if (onEquipmentUpdated && updatedArr.length > 0) {
        onEquipmentUpdated(updatedArr);
      }
      window.dispatchEvent(new CustomEvent('medical_equipment_updated'));

      setStatusBanner({
        type: 'success',
        text: json.message || `已为 ${updatedArr.length} 台设备正式生成草料活码并回绑台账，现在可直接打印贴码！`
      });
    } catch (err: any) {
      setStatusBanner({ type: 'error', text: err.message || '网络异常，生码请求失败' });
    } finally {
      setIsMinting(false);
    }
  };

  // 导出草料官方 A4 PDF 排版 / PNG 高清包
  const handleExportOfficialLabels = async (format: 'a4_pdf' | 'png_zip') => {
    if (numericCodeIds.length === 0) {
      setStatusBanner({ type: 'error', text: '当前选中设备均无草料数字 code_id，请先点击「一键调用草料正式生码」。' });
      return;
    }
    setExportingFormat(format);
    setStatusBanner(null);
    setExportFiles([]);
    try {
      const res = await fetch('/api/caoliao/v2/labels/export', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          qrcodeIds: numericCodeIds,
          format
        })
      });
      const json = await safeParseJsonResponse(res);
      if (!res.ok || !json.success) {
        setStatusBanner({ type: 'error', text: json.error || '导出草料官方标牌失败' });
        return;
      }
      const files = Array.isArray(json.data?.files) ? json.data.files : [];
      setExportFiles(files);
      setStatusBanner({
        type: 'success',
        text: json.message || `已生成草料官方${format === 'a4_pdf' ? 'A4 排版 PDF' : '高清 PNG 图片包'}，请点击下方链接下载打印。`
      });
      // 自动触发第一个文件下载
      if (files[0]?.url) {
        const a = document.createElement('a');
        a.href = files[0].url;
        a.target = '_blank';
        a.rel = 'noopener noreferrer';
        if (files[0].filename) a.download = files[0].filename;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
      }
    } catch (err: any) {
      setStatusBanner({ type: 'error', text: err.message || '导出官方标牌请求失败' });
    } finally {
      setExportingFormat(null);
    }
  };

  const buildPrintItems = () =>
    localList.map((eq) => {
      const numericId = getRealNumericCodeId(eq);
      const officialSrc = numericId ? officialPreviewMap[numericId] : undefined;
      const customQrPayload = String(
        (eq as MedicalEquipment & Record<string, unknown>).customQrPayload || ''
      ).trim();
      const item = buildBadgePrintItemFromEquipment(eq, {
        qrDataUrl: qrDataMap[eq.id],
        officialImageUrl: officialSrc
      });
      if (customQrPayload) {
        item.caoliaoUrl = customQrPayload;
      }
      return item;
    });

  const activePrinterProfile = getNiimbotPrinterProfile(b32Settings.printerModel);

  const syncModelFromConnectedName = (printerName: string) => {
    const remembered = b32Settings.modelByPrinterName?.[printerName];
    const targetModelId = remembered || inferNiimbotModelFromPrinterName(printerName);
    if (!targetModelId || targetModelId === b32Settings.printerModel) {
      return activePrinterProfile;
    }
    const nextProfile = getNiimbotPrinterProfile(targetModelId);
    const clampedDensity = Math.max(
      nextProfile.minDensity,
      Math.min(nextProfile.maxDensity, b32Settings.density)
    );
    updateB32Settings({
      printerModel: nextProfile.id,
      printMode: nextProfile.printMode,
      density: clampedDensity
    });
    return nextProfile;
  };

  const handleConnectB32 = async () => {
    setStatusBanner(null);
    try {
      const preferredEntry = Object.entries(b32Settings.modelByPrinterName || {}).find(
        ([, savedModel]) => savedModel === b32Settings.printerModel
      );
      const preferredPrinter = preferredEntry?.[0];
      const printerName = await niimbotB32Client.connectAndPrepare(preferredPrinter, b32Settings.wsUrl);
      const matchedProfile = syncModelFromConnectedName(printerName);
      setStatusBanner({
        type: 'success',
        text: `已连接 ${matchedProfile.shortLabel} (${printerName})，SDK 初始化完成，可直接打印。`
      });
    } catch (err: any) {
      setStatusBanner({
        type: 'error',
        text: err?.message || `连接 ${activePrinterProfile.shortLabel} 打印机失败`
      });
    }
  };

  const handleScanWifiPrinters = async () => {
    setIsScanningWifi(true);
    setStatusBanner(null);
    try {
      const list = await niimbotB32Client.scanWifiPrinters();
      if (list.length === 0) {
        setStatusBanner({
          type: 'info',
          text: '未扫描到局域网内的精臣 WiFi 打印机，请确认打印机已连入同一局域网并开启电源。'
        });
      } else {
        setStatusBanner({
          type: 'success',
          text: `扫描到 ${list.length} 台局域网精臣 WiFi 打印机，点击下方设备即可连接。`
        });
      }
    } catch (err: any) {
      setStatusBanner({
        type: 'error',
        text: err?.message || '扫描 WiFi 打印机失败，请确认本机精臣打印服务已启动'
      });
    } finally {
      setIsScanningWifi(false);
    }
  };

  const handleConnectWifiPrinter = async (deviceName: string, tcpPort: number) => {
    setStatusBanner(null);
    try {
      await niimbotB32Client.connectWifiPrinter(deviceName, tcpPort);
      const matchedProfile = syncModelFromConnectedName(deviceName);
      setStatusBanner({
        type: 'success',
        text: `已通过 WiFi 连接 ${matchedProfile.shortLabel} (${deviceName})，SDK 已就绪。`
      });
    } catch (err: any) {
      setStatusBanner({
        type: 'error',
        text: err?.message || `连接 WiFi 打印机 ${deviceName} 失败`
      });
    }
  };

  const handleGenerateB32Preview = async () => {
    const items = buildPrintItems();
    if (items.length === 0) return;
    setIsGeneratingB32Preview(true);
    setStatusBanner(null);
    try {
      const dataUrl = await niimbotB32Client.generatePreview(items[0], {
        sizePreset,
        styleMode,
        settings: b32Settings,
        template: b32Template
      });
      setB32PreviewUrl(dataUrl);
    } catch (err: any) {
      setStatusBanner({
        type: 'error',
        text: err?.message || `生成 ${activePrinterProfile.shortLabel} 预览图失败`
      });
    } finally {
      setIsGeneratingB32Preview(false);
    }
  };

  // 使用统一打印入口（支持精臣 SDK 直打、系统驱动标签机、A4 办公打印）
  const handlePrintViaIframe = async () => {
    setIsPrinting(true);
    setStatusBanner(null);
    try {
      const items = buildPrintItems();

      if (paperMode === 'niimbot_b32') {
        await niimbotB32Client.printBadges(items, {
          sizePreset,
          styleMode,
          copies: copiesPerDevice,
          settings: b32Settings,
          template: b32Template
        });
        setStatusBanner({
          type: 'success',
          text: `${activePrinterProfile.shortLabel} 打印完成，共输出 ${items.length * copiesPerDevice} 张设备标识牌。`
        });
        return;
      }

      if (paperMode === 'thermal_roll' && b32State.printerConnected) {
        // 先释放精臣 SDK 占用的 USB/COM 端口，避免与 Windows 系统驱动抢占端口导致卡在「打印中」
        await niimbotB32Client.disconnectPrinter();
      }

      const useCustomTemplateForDriver =
        paperMode === 'thermal_roll' && styleMode !== 'caoliao_official';
      const activeDriverPageSizeMode =
        (systemPrinters.find((p) => p.id === activeSystemPrinterId) || systemPrinters[0])
          ?.pageSizeMode || 'driver_managed';

      await printEquipmentBadges(items, {
        styleMode,
        paperMode,
        sizePreset,
        copies: copiesPerDevice,
        showCutLines: officeSettings.cutMarkStyle !== 'none',
        documentTitle: `五莲县人民医院设备标识牌-${localList.length}台`,
        ...(paperMode === 'a4_sheet' ? { officeLayout: officeSettings } : {}),
        ...(paperMode === 'thermal_roll'
          ? {
              offsetXMm: b32Settings.offsetXMm,
              offsetYMm: b32Settings.offsetYMm,
              rotate: b32Settings.rotate,
              pageSizeMode: activeDriverPageSizeMode
            }
          : {}),
        ...(useCustomTemplateForDriver
          ? {
              customTemplate: {
                widthMm: b32Template.widthMm,
                heightMm: b32Template.heightMm,
                defaultFontFamily: b32Template.defaultFontFamily,
                elements: b32Template.elements,
                resolveText: resolveB32TextTemplate,
                resolveFontCss: (fontId?: string) => getB32FontCss(fontId as any)
              }
            }
          : {})
      });
    } catch (err: any) {
      setStatusBanner({
        type: 'error',
        text: err?.message || '标识牌打印失败，请检查打印机连接状态'
      });
    } finally {
      setIsPrinting(false);
    }
  };

  const activePreset = getBadgeSizePreset(sizePreset);
  const activeSystemPrinter =
    systemPrinters.find((p) => p.id === activeSystemPrinterId) || systemPrinters[0];
  const isWorkspaceMode = paperMode === 'niimbot_b32' || paperMode === 'thermal_roll';
  const b32PrintHeadWidthMm =
    b32Settings.rotate === 90 || b32Settings.rotate === 270
      ? activePreset.heightMm
      : activePreset.widthMm;
  const b32WidthExceedsLimit =
    paperMode === 'niimbot_b32' && b32PrintHeadWidthMm > activePrinterProfile.maxWidthMm;

  const panelBody = (
    <div
      className={
        embedded
          ? 'bg-white border border-slate-200 rounded-xl flex flex-col h-full min-h-0 overflow-hidden'
          : 'apple-modal-panel apple-modal-lg !max-w-[1160px]'
      }
      onClick={embedded ? undefined : (e) => e.stopPropagation()}
    >
      {/* Header */}
      <div className={embedded ? 'px-5 py-3.5 border-b border-slate-200 flex items-center justify-between gap-3 bg-white shrink-0' : 'apple-modal-header'}>
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-8 h-8 rounded-lg bg-emerald-50 text-emerald-700 border border-emerald-200 flex items-center justify-center shrink-0">
            <QrCode className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <h3 className="font-semibold text-[var(--app-text)] text-[0.95rem] tracking-[-0.015em] truncate">
              {headerTitle || `设备生码与贴码标牌打印 (${localList.length} 台)`}
            </h3>
            <p className="text-[11px] text-slate-500 truncate">
              {customSubtitle
                ? customSubtitle
                : isSamplePreview
                  ? '当前为模板排版与打印机调试示例 · 左侧勾选真实资产即可批量生码打印'
                  : `已绑定真实草料活码 ${localList.length - uncodedDevices.length} 台 · 待生码 ${uncodedDevices.length} 台`}
            </p>
          </div>
        </div>
        {!embedded && (
          <button
            type="button"
            onClick={onClose}
            className="apple-close-btn"
            aria-label="关闭"
          >
            <X className="w-4 h-4" />
          </button>
        )}
      </div>

      {/* 未生码提醒与一键生码条 */}
        {!isSamplePreview && !hideCaoliaoMintBanner && uncodedDevices.length > 0 && (
          <div className="px-6 py-3 bg-amber-50 border-b border-amber-200 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2 text-xs text-amber-950">
              <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
              <span>
                检测到 <strong>{uncodedDevices.length} 台</strong>设备尚未生成草料云端活码（当前仅显示院内编号码，微信扫码无法进入草料报修页）。
              </span>
            </div>
            <button
              type="button"
              onClick={handleMintUncodedNow}
              disabled={isMinting}
              className="px-3.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold flex items-center gap-1.5 shadow-xs transition cursor-pointer disabled:opacity-50 shrink-0"
            >
              {isMinting ? (
                <RefreshCw className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Sparkles className="w-3.5 h-3.5" />
              )}
              <span>{isMinting ? '正在调用草料生码...' : `一键调用草料正式生码 (${uncodedDevices.length}台)`}</span>
            </button>
          </div>
        )}

        {/* 状态通知与导出文件下载链接 */}
        {statusBanner && (
          <div
            className={`px-6 py-2.5 border-b text-xs flex flex-wrap items-center justify-between gap-2 ${
              statusBanner.type === 'success'
                ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                : statusBanner.type === 'error'
                  ? 'bg-rose-50 border-rose-200 text-rose-900'
                  : 'bg-sky-50 border-sky-200 text-sky-900'
            }`}
          >
            <div className="flex items-center gap-2 font-medium">
              {statusBanner.type === 'success' ? (
                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
              ) : (
                <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
              )}
              <span>{statusBanner.text}</span>
            </div>
            {exportFiles.length > 0 && (
              <div className="flex items-center gap-2 flex-wrap">
                {exportFiles.map((f, idx) => (
                  <a
                    key={idx}
                    href={f.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    download={f.filename}
                    className="px-2.5 py-1 rounded bg-emerald-700 hover:bg-emerald-800 text-white font-bold inline-flex items-center gap-1"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>下载 {f.filename || `标牌文件 ${idx + 1}`}</span>
                  </a>
                ))}
              </div>
            )}
          </div>
        )}

        {/* 精简单行工具栏：打印机通道 + 版式 + （非精臣模式下的纸张/份数）+ 导出与打印 */}
        <div className="px-6 py-2.5 bg-slate-50 border-b border-slate-200 space-y-2.5 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2.5">
            <div className="flex flex-wrap items-center gap-2">
              <div className="inline-flex bg-white p-0.5 rounded-lg border border-slate-200 shadow-2xs">
                <button
                  type="button"
                  onClick={() => updatePrintPrefs({ paperMode: 'niimbot_b32' })}
                  className={`px-2.5 py-1 rounded-md text-xs font-medium whitespace-nowrap transition cursor-pointer ${
                    paperMode === 'niimbot_b32'
                      ? 'bg-emerald-700 text-white font-semibold'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  精臣标签机
                </button>
                <button
                  type="button"
                  onClick={() => updatePrintPrefs({ paperMode: 'thermal_roll' })}
                  className={`px-2.5 py-1 rounded-md text-xs font-medium whitespace-nowrap transition cursor-pointer ${
                    paperMode === 'thermal_roll'
                      ? 'bg-slate-900 text-white font-semibold'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  系统驱动标签机
                </button>
                <button
                  type="button"
                  onClick={() => updatePrintPrefs({ paperMode: 'a4_sheet' })}
                  className={`px-2.5 py-1 rounded-md text-xs font-medium whitespace-nowrap transition cursor-pointer ${
                    paperMode === 'a4_sheet'
                      ? 'bg-slate-900 text-white font-semibold'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  A4 办公打印
                </button>
              </div>

              <select
                value={styleMode}
                onChange={(e) => setStyleMode(e.target.value as BadgeStyleMode)}
                className="h-8 px-2.5 rounded-lg border border-slate-200 bg-white text-xs font-medium text-slate-700 focus:outline-none focus:border-blue-600"
                aria-label="选择标牌版式"
              >
                <option value="caoliao_mint">版式：标准绿标</option>
                <option value="asset_thermal">版式：黑白热敏</option>
                <option value="caoliao_official">版式：草料原图</option>
              </select>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              {numericCodeIds.length > 0 && (
                <>
                  <button
                    type="button"
                    onClick={() => handleExportOfficialLabels('a4_pdf')}
                    disabled={exportingFormat !== null}
                    className="h-8 px-2.5 bg-white hover:bg-slate-100 text-slate-700 border border-slate-200 rounded-lg text-xs font-medium whitespace-nowrap transition inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                  >
                    {exportingFormat === 'a4_pdf' ? (
                      <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <FileDown className="w-3.5 h-3.5" />
                    )}
                    <span>导出 PDF</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleExportOfficialLabels('png_zip')}
                    disabled={exportingFormat !== null}
                    className="h-8 px-2.5 bg-white hover:bg-slate-100 text-slate-700 border border-slate-200 rounded-lg text-xs font-medium whitespace-nowrap transition inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                  >
                    {exportingFormat === 'png_zip' ? (
                      <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Download className="w-3.5 h-3.5" />
                    )}
                    <span>PNG</span>
                  </button>
                </>
              )}

              <button
                type="button"
                onClick={handlePrintViaIframe}
                disabled={isPrinting || b32State.isPrinting}
                className="h-8 px-3.5 bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white rounded-lg text-xs font-semibold whitespace-nowrap transition inline-flex items-center gap-1.5 shadow-xs cursor-pointer"
              >
                {isPrinting || b32State.isPrinting ? (
                  <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Printer className="w-3.5 h-3.5" />
                )}
                <span>
                  {paperMode === 'niimbot_b32'
                    ? `${activePrinterProfile.shortLabel} 打印 (${localList.length * copiesPerDevice} 张)`
                    : paperMode === 'thermal_roll'
                      ? `系统驱动打印 (${localList.length * copiesPerDevice} 张)`
                      : `${officeSettings.paperSize} 办公打印 (${localList.length * copiesPerDevice} 张)`}
                </span>
              </button>
            </div>
          </div>

          {/* 精臣实时提醒、打印进度、连接诊断与报文（仅在触发时展示） */}
          {paperMode === 'niimbot_b32' &&
            (b32WidthExceedsLimit ||
              (b32State.isPrinting && b32State.printProgress) ||
              b32State.failedStep ||
              showB32Trace) && (
              <div className="pt-2 border-t border-slate-200/80 space-y-2">
                {b32WidthExceedsLimit && (
                  <div className="px-3 py-1.5 rounded-lg bg-amber-50 border border-amber-200 text-[11px] text-amber-900 flex items-center justify-between gap-2">
                    <span>
                      当前出纸方向宽度 {b32PrintHeadWidthMm}mm 超出 {activePrinterProfile.shortLabel} 最大 {activePrinterProfile.maxWidthMm}mm 有效打印宽度，建议旋转 90° 或更换更窄纸张。
                    </span>
                    <button
                      type="button"
                      onClick={() => updateB32Settings({ rotate: 90 })}
                      className="px-2 py-0.5 rounded bg-amber-700 hover:bg-amber-800 text-white font-semibold shrink-0 cursor-pointer"
                    >
                      设为 90°
                    </button>
                  </div>
                )}

                {b32State.isPrinting && b32State.printProgress && (
                  <div className="px-3 py-2 rounded-lg bg-emerald-50 border border-emerald-200 flex items-center justify-between gap-3">
                    <div className="flex items-center gap-2 text-[11px] text-emerald-900 font-medium">
                      <RefreshCw className="w-3.5 h-3.5 animate-spin text-emerald-700" />
                      <span>
                        {activePrinterProfile.shortLabel} 正在输出：第 {b32State.printProgress.completedTotal} / {b32State.printProgress.totalCount} 张
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => niimbotB32Client.cancelJob()}
                      className="px-2.5 py-1 rounded-md bg-rose-600 hover:bg-rose-700 text-white text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                    >
                      <StopCircle className="w-3 h-3" />
                      <span>取消打印</span>
                    </button>
                  </div>
                )}

              {b32State.failedStep && (
                <div className="p-3 rounded-lg bg-white border border-rose-200 space-y-2 text-[11px]">
                  {b32State.isEmbeddedIframe && b32State.isHttpsPage && b32State.failedStep === 'websocket' && (
                    <div className="p-2.5 rounded-md bg-amber-50 border border-amber-200 flex flex-wrap items-center justify-between gap-2 text-amber-950">
                      <span>
                        当前处于嵌套预览窗口（HTTPS iframe），浏览器会拦截访问本机 <code className="font-mono">127.0.0.1:37989</code>。请在新标签页直接打开系统后再连接精臣打印机。
                      </span>
                      <a
                        href={typeof window !== 'undefined' ? window.location.href : '#'}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="px-2.5 py-1 rounded-md bg-amber-700 hover:bg-amber-800 text-white font-semibold inline-flex items-center gap-1 shrink-0"
                      >
                        <ExternalLink className="w-3 h-3" />
                        <span>在独立标签页打开</span>
                      </a>
                    </div>
                  )}

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                    {b32State.diagnosticSteps.map((step, idx) => (
                      <div
                        key={step.key}
                        className={`px-2 py-1.5 rounded border flex items-start gap-1.5 ${
                          step.status === 'ok'
                            ? 'bg-emerald-50/70 border-emerald-200 text-emerald-900'
                            : step.status === 'error'
                              ? 'bg-rose-50/70 border-rose-200 text-rose-900'
                              : 'bg-slate-50 border-slate-200 text-slate-500'
                        }`}
                      >
                        <span className="font-mono font-bold shrink-0">{idx + 1}.</span>
                        <div className="min-w-0 flex-1">
                          <div className="font-semibold truncate">{step.label}</div>
                          {step.detail && (
                            <div className="text-[10px] opacity-80 break-all font-mono">{step.detail}</div>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-slate-100">
                    <div className="flex items-center gap-1.5 flex-1 min-w-[220px]">
                      <span className="text-slate-500 shrink-0">服务地址</span>
                      <input
                        type="text"
                        value={b32Settings.wsUrl}
                        onChange={(e) => updateB32Settings({ wsUrl: e.target.value })}
                        placeholder="ws://127.0.0.1:37989"
                        className="flex-1 h-6.5 px-2 rounded border border-slate-200 bg-slate-50 font-mono text-[11px] text-slate-800 focus:bg-white focus:outline-none focus:border-blue-600"
                      />
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setStatusBanner(null);
                        niimbotB32Client
                          .connectAndPrepare(undefined, b32Settings.wsUrl)
                          .then((name) => {
                            const matched = syncModelFromConnectedName(name);
                            setStatusBanner({
                              type: 'success',
                              text: `已连接 ${matched.shortLabel} (${name})，SDK 就绪。`
                            });
                          })
                          .catch((err: any) =>
                            setStatusBanner({
                              type: 'error',
                              text: err?.message || `连接 ${activePrinterProfile.shortLabel} 失败`
                            })
                          );
                      }}
                      disabled={b32State.isConnecting}
                      className="h-6.5 px-2.5 rounded bg-slate-900 hover:bg-slate-800 text-white font-semibold cursor-pointer disabled:opacity-50 shrink-0"
                    >
                      重新探测连接
                    </button>
                  </div>
                </div>
              )}

              {showB32Trace && (
                <div className="p-2.5 rounded-lg bg-slate-900 text-slate-100 space-y-1.5 text-[11px]">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-slate-300">
                      精臣 SDK 通信报文（最近 {b32State.traceLogs.length} 条）
                    </span>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          const text = b32State.traceLogs
                            .map((t) => `[${t.time}] ${t.dir} ${t.apiName} ${t.summary}`)
                            .join('\n');
                          navigator.clipboard?.writeText(text).then(() => {
                            setStatusBanner({ type: 'info', text: '已复制精臣通信报文到剪贴板。' });
                          }).catch(() => {});
                        }}
                        disabled={b32State.traceLogs.length === 0}
                        className="px-2 py-0.5 rounded bg-slate-700 hover:bg-slate-600 text-slate-100 text-[10px] cursor-pointer disabled:opacity-40"
                      >
                        复制
                      </button>
                      <button
                        type="button"
                        onClick={() => niimbotB32Client.clearTraceLogs()}
                        disabled={b32State.traceLogs.length === 0}
                        className="px-2 py-0.5 rounded bg-slate-800 hover:bg-slate-700 text-slate-300 text-[10px] cursor-pointer disabled:opacity-40"
                      >
                        清空
                      </button>
                    </div>
                  </div>
                  {b32State.traceLogs.length === 0 ? (
                    <div className="text-slate-400 font-mono text-[10px] py-1">
                      暂无报文记录，请先点击「连接 {activePrinterProfile.shortLabel}」或「打印」后查看。
                    </div>
                  ) : (
                    <div className="max-h-36 overflow-y-auto space-y-1 font-mono text-[10px] leading-relaxed pr-1">
                      {b32State.traceLogs.map((log, i) => (
                        <div key={`${log.time}-${i}`} className="break-all">
                          <span className="text-slate-500">[{log.time}]</span>{' '}
                          <span className={log.dir === 'TX' ? 'text-sky-400 font-semibold' : 'text-emerald-400 font-semibold'}>
                            {log.dir}
                          </span>{' '}
                          <span className="text-amber-300">{log.apiName}</span>{' '}
                          <span className="text-slate-300">{log.summary}</span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Labels Preview Grid */}
        <div className="p-5 overflow-y-auto flex-1 bg-slate-50/60">
          {b32PreviewUrl && paperMode === 'niimbot_b32' && (
            <div className="mb-4 p-3.5 bg-white rounded-xl border border-emerald-200 shadow-2xs flex flex-col sm:flex-row items-center justify-between gap-4">
              <div className="flex items-center gap-4 min-w-0">
                <img
                  src={b32PreviewUrl}
                  alt={`${activePrinterProfile.shortLabel} ${activePrinterProfile.dpi}dpi 实际出纸预览`}
                  className="max-h-32 max-w-[260px] object-contain border border-slate-300 rounded bg-white p-1"
                />
                <div className="text-xs space-y-1">
                  <div className="font-semibold text-slate-900">
                    {activePrinterProfile.shortLabel} 实机 {activePrinterProfile.dpi}dpi 渲染预览（首张）
                  </div>
                  <div className="text-slate-500 font-mono text-[11px]">
                    {activePreset.label} · 旋转 {b32Settings.rotate}° · 浓度 {b32Settings.density} · 偏移 ({b32Settings.offsetXMm}, {b32Settings.offsetYMm})mm
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setB32PreviewUrl(null)}
                className="px-2.5 py-1 rounded-lg border border-slate-200 text-xs text-slate-600 hover:bg-slate-100 cursor-pointer shrink-0"
              >
                收起预览
              </button>
            </div>
          )}

          {styleMode === 'caoliao_official' && isLoadingOfficial && (
            <div className="mb-4 px-4 py-3 bg-white rounded-xl border border-slate-200 text-xs text-slate-600 flex items-center gap-2">
              <RefreshCw className="w-4 h-4 animate-spin text-emerald-600" />
              <span>正在从草料开放平台实时拉取五莲县人民医院官方标牌原图...</span>
            </div>
          )}

          {isWorkspaceMode ? (
            <B32PrintWorkspace
              workspaceMode={paperMode === 'thermal_roll' ? 'system_driver' : 'niimbot_sdk'}
              systemPrinters={systemPrinters}
              activeSystemPrinterId={activeSystemPrinter?.id}
              onSelectSystemPrinter={handleSelectSystemPrinter}
              onAddSystemPrinter={handleAddSystemPrinter}
              onDeleteSystemPrinter={handleDeleteSystemPrinter}
              systemPageSizeMode={activeSystemPrinter?.pageSizeMode || 'driver_managed'}
              onSystemPageSizeModeChange={(mode) => patchActiveSystemPrinter({ pageSizeMode: mode })}
              items={buildPrintItems()}
              sizePreset={sizePreset}
              copies={copiesPerDevice}
              onCopiesChange={(nextCopies) => {
                setCopiesPerDevice(nextCopies);
                if (paperMode === 'thermal_roll') {
                  patchActiveSystemPrinter({ copies: nextCopies });
                }
              }}
              settings={b32Settings}
              onSettingsChange={(patch) => updateB32Settings(patch)}
              onSelectConsumable={handleSelectB32Consumable}
              customPaperPresets={persistentConfig.customPaperPresets}
              onAddCustomPaper={handleAddCustomPaper}
              onDeleteCustomPaper={handleDeleteCustomPaper}
              b32State={b32State}
              onConnectB32={handleConnectB32}
              onDisconnectB32={() => niimbotB32Client.disconnectPrinter()}
              onSwitchPrinter={(printerName) => {
                niimbotB32Client
                  .selectAndInitPrinter(printerName)
                  .then(() => {
                    const matched = syncModelFromConnectedName(printerName);
                    setStatusBanner({
                      type: 'success',
                      text: `已切换至 ${matched.shortLabel} (${printerName})。`
                    });
                  })
                  .catch((err) => {
                    setStatusBanner({ type: 'error', text: err?.message || '切换打印机失败' });
                  });
              }}
              onPrinterModelChange={handlePrinterModelChange}
              onScanWifiPrinters={handleScanWifiPrinters}
              onConnectWifiPrinter={handleConnectWifiPrinter}
              isScanningWifi={isScanningWifi}
              template={b32Template}
              onTemplateChange={handleUpdateB32Template}
              onResetTemplate={handleResetB32Template}
              savedTemplates={persistentConfig.savedTemplates}
              activeTemplateId={activeTemplateId}
              hasUnsavedTemplateChanges={hasUnsavedTemplateChanges}
              isSavingConfig={isSavingConfig}
              onSelectSavedTemplate={handleSelectSavedTemplate}
              onSaveCurrentTemplate={handleSaveCurrentTemplate}
              onSaveAsNewTemplate={handleSaveAsNewTemplate}
              onDeleteSavedTemplate={handleDeleteSavedTemplate}
              isGeneratingPreview={isGeneratingB32Preview}
              onGenerateSdkPreview={handleGenerateB32Preview}
              showTrace={showB32Trace}
              onToggleTrace={() => setShowB32Trace((v) => !v)}
              isImageOnlyMode={styleMode === 'caoliao_official'}
            />
          ) : (
            <A4OfficePrintWorkspace
              items={buildPrintItems()}
              styleMode={styleMode}
              sizePreset={sizePreset}
              allSizePresets={allSizePresets}
              onSizePresetChange={(nextSize) => updatePrintPrefs({ sizePreset: nextSize })}
              copies={copiesPerDevice}
              onCopiesChange={setCopiesPerDevice}
              settings={officeSettings}
              onSettingsChange={updateOfficeSettings}
              onResetSettings={resetOfficeSettings}
            />
          )}
        </div>

        {/* Footer */}
        <div className="px-6 py-3 bg-slate-50 border-t border-slate-200 flex items-center justify-between gap-2 shrink-0">
          <div className="text-xs text-slate-500 font-mono tabular-nums">
            {activePreset.widthMm}×{activePreset.heightMm}mm ·{' '}
            {paperMode === 'niimbot_b32'
              ? `${activePrinterProfile.shortLabel} ${b32Settings.printMode === 1 ? '热敏' : '热转印'} (${activePrinterProfile.dpi}dpi · 浓度 ${b32Settings.density}${
                  b32Settings.offsetXMm !== 0 || b32Settings.offsetYMm !== 0
                    ? ` · 偏移 X:${b32Settings.offsetXMm > 0 ? '+' : ''}${b32Settings.offsetXMm.toFixed(1)} Y:${b32Settings.offsetYMm > 0 ? '+' : ''}${b32Settings.offsetYMm.toFixed(1)}mm`
                    : ''
                })`
              : paperMode === 'thermal_roll'
                ? '系统驱动标签机分页'
                : `${officeSettings.paperSize} ${officeSettings.orientation === 'portrait' ? '纵向' : '横向'}拼版${
                    officeSettings.bleedMm > 0 ? ` · 出血 +${officeSettings.bleedMm.toFixed(1)}mm` : ''
                  }${
                    officeSettings.offsetXMm !== 0 || officeSettings.offsetYMm !== 0
                      ? ` · 偏移 X:${officeSettings.offsetXMm > 0 ? '+' : ''}${officeSettings.offsetXMm.toFixed(1)} Y:${officeSettings.offsetYMm > 0 ? '+' : ''}${officeSettings.offsetYMm.toFixed(1)}mm`
                      : ''
                  }`}{' '}
            · 共 {localList.length * copiesPerDevice} 张
          </div>
          {!embedded && (
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-200 bg-slate-100 rounded-lg transition cursor-pointer"
            >
              关闭
            </button>
          )}
        </div>
      </div>
  );

  if (embedded) {
    return panelBody;
  }

  return (
    <div className="apple-modal-backdrop" onClick={onClose}>
      {panelBody}
    </div>
  );
};
