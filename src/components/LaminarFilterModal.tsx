import React, { useState, useEffect, useMemo } from 'react';
import {
  X,
  Wind,
  Camera,
  Upload,
  Check,
  QrCode,
  Download,
  FileSpreadsheet,
  Calendar,
  Gauge,
  Copy,
  AlertTriangle,
  CheckCircle2,
  Clock,
  Sparkles,
  Image as ImageIcon,
  Layers
} from 'lucide-react';
import { MedicalEquipment, LaminarFilterStageKey, LaminarTopologyRoom } from '../types';
import {
  isNonMedicalSpecialEquipment,
  getOverallLaminarFilterSummary,
  getLaminarStageStatus,
  calculateNextFilterDueDate,
  isStageEnabled,
  getLaminarUnitRole,
  getLaminarUnitRoleLabel,
  deriveLaminarTopologyRooms,
  buildUnitCoverageMap
} from '../utils/laminarFilterUtils';
import { exportCaoliaoBatchQrCSV } from '../utils/equipmentExportUtils';

export type LaminarModalTab = 'scan_replace' | 'caoliao_export';

interface LaminarFilterModalProps {
  isOpen: boolean;
  onClose: () => void;
  initialTab?: LaminarModalTab;
  equipmentList: MedicalEquipment[];
  rooms?: LaminarTopologyRoom[];
  preselectedEquipmentId?: string | null;
  preselectedStages?: LaminarFilterStageKey[] | null;
  onFilterReplaced: (updatedEquipment: MedicalEquipment, message: string) => void;
  onNotice?: (message: string, type?: 'success' | 'error' | 'info') => void;
}

/**
 * 浏览器端将现场拍摄的大图压缩为高清晰度、轻量化 DataURL（≤1280px，JPEG 0.82），确保存证直存无卡顿
 */
async function compressImageFileToDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('图片读取失败'));
    reader.onload = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      if (!result) {
        reject(new Error('图片内容为空'));
        return;
      }
      const img = new Image();
      img.onload = () => {
        const maxDim = 1280;
        let { width, height } = img;
        if (width > maxDim || height > maxDim) {
          const ratio = Math.min(maxDim / width, maxDim / height);
          width = Math.round(width * ratio);
          height = Math.round(height * ratio);
        }
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(result);
          return;
        }
        ctx.drawImage(img, 0, 0, width, height);
        resolve(canvas.toDataURL('image/jpeg', 0.82));
      };
      img.onerror = () => resolve(result);
      img.src = result;
    };
    reader.readAsDataURL(file);
  });
}

export const LaminarFilterModal: React.FC<LaminarFilterModalProps> = ({
  isOpen,
  onClose,
  initialTab = 'scan_replace',
  equipmentList,
  rooms,
  preselectedEquipmentId,
  preselectedStages,
  onFilterReplaced,
  onNotice
}) => {
  const [activeTab, setActiveTab] = useState<LaminarModalTab>(initialTab);

  const effectiveRooms = useMemo(
    () => deriveLaminarTopologyRooms(equipmentList, rooms),
    [equipmentList, rooms]
  );

  const coverageMap = useMemo(
    () => buildUnitCoverageMap(equipmentList, effectiveRooms),
    [equipmentList, effectiveRooms]
  );

  const laminarUnits = useMemo(() => {
    const roleOrder = { fresh_air: 0, circulating: 1, room_terminal: 2 };
    return equipmentList
      .filter(e => isNonMedicalSpecialEquipment(e) || Boolean(e.laminarFilterConfig))
      .sort((a, b) => roleOrder[getLaminarUnitRole(a)] - roleOrder[getLaminarUnitRole(b)]);
  }, [equipmentList]);

  const [selectedId, setSelectedId] = useState<string>('');
  const [selectedStages, setSelectedStages] = useState<LaminarFilterStageKey[]>(['coarse']);
  const [replacedDate, setReplacedDate] = useState<string>(() => new Date().toISOString().split('T')[0]);
  const [operatorName, setOperatorName] = useState<string>('王明辉');
  const [operatorPhone, setOperatorPhone] = useState<string>('13863372208');
  const [filterBatchModel, setFilterBatchModel] = useState<string>('');
  const [differentialPressurePa, setDifferentialPressurePa] = useState<string>('52');
  const [notes, setNotes] = useState<string>('');
  const [photoUrl, setPhotoUrl] = useState<string>('');
  const [beforePhotoUrl, setBeforePhotoUrl] = useState<string>('');
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);
  const [submitError, setSubmitError] = useState<string>('');
  const [copiedKey, setCopiedKey] = useState<string>('');
  const [selectedExportIds, setSelectedExportIds] = useState<string[]>([]);

  useEffect(() => {
    if (!isOpen) return;
    setActiveTab(initialTab);
    setSubmitError('');
  }, [isOpen, initialTab]);

  useEffect(() => {
    if (!isOpen) return;
    if (preselectedEquipmentId && laminarUnits.some(u => u.id === preselectedEquipmentId)) {
      setSelectedId(preselectedEquipmentId);
    } else if (laminarUnits.length > 0 && !laminarUnits.some(u => u.id === selectedId)) {
      const urgentUnit = laminarUnits.find(u => {
        const s = getOverallLaminarFilterSummary(u);
        return s && (s.overdueCount > 0 || s.dueSoonCount > 0);
      });
      setSelectedId((urgentUnit || laminarUnits[0]).id);
    }
    setSelectedExportIds(laminarUnits.map(u => u.id));
  }, [isOpen, preselectedEquipmentId, laminarUnits]);

  const selectedUnit = useMemo(
    () => laminarUnits.find(u => u.id === selectedId) || laminarUnits[0] || null,
    [laminarUnits, selectedId]
  );

  const selectedCoverage = selectedUnit ? coverageMap.get(selectedUnit.id) : undefined;

  useEffect(() => {
    if (!selectedUnit?.laminarFilterConfig) return;
    const enabledKeys = (['coarse', 'medium', 'hepa'] as LaminarFilterStageKey[]).filter(k =>
      isStageEnabled(selectedUnit.laminarFilterConfig![k])
    );
    if (preselectedStages && preselectedStages.length > 0 && selectedUnit.id === preselectedEquipmentId) {
      const filteredPre = preselectedStages.filter(s => enabledKeys.includes(s));
      setSelectedStages(filteredPre.length > 0 ? filteredPre : (enabledKeys.length > 0 ? [enabledKeys[0]] : ['coarse']));
      return;
    }
    const summary = getOverallLaminarFilterSummary(selectedUnit);
    if (summary) {
      const dueOrOverdue = summary.stages
        .filter(s => s.status === 'overdue' || s.status === 'due_soon')
        .map(s => s.stage);
      setSelectedStages(dueOrOverdue.length > 0 ? dueOrOverdue : (enabledKeys.length > 0 ? [enabledKeys[0]] : ['coarse']));
    }
  }, [selectedUnit?.id, preselectedStages, preselectedEquipmentId]);

  if (!isOpen) return null;

  const toggleStage = (st: LaminarFilterStageKey) => {
    setSelectedStages(prev => {
      if (prev.includes(st)) {
        return prev.length > 1 ? prev.filter(x => x !== st) : prev;
      }
      return [...prev, st];
    });
  };

  const handlePhotoUpload = async (e: React.ChangeEvent<HTMLInputElement>, target: 'after' | 'before') => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const dataUrl = await compressImageFileToDataUrl(file);
      if (target === 'after') {
        setPhotoUrl(dataUrl);
        setSubmitError('');
      } else {
        setBeforePhotoUrl(dataUrl);
      }
    } catch (err: any) {
      setSubmitError(err?.message || '照片处理失败，请重试');
    }
  };

  const handleSubmitReplacement = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedUnit) {
      setSubmitError('暂无可选的层流净化机组');
      return;
    }
    if (selectedStages.length === 0) {
      setSubmitError('请至少选择一个更换的过滤器级别');
      return;
    }
    if (!photoUrl) {
      setSubmitError('必须拍摄或上传更换后现场照片才能归档存证');
      return;
    }

    setIsSubmitting(true);
    setSubmitError('');
    try {
      const res = await fetch(`/api/equipment/${encodeURIComponent(selectedUnit.id)}/laminar-filter-replace`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          stages: selectedStages,
          replacedDate,
          operatorName: operatorName.trim() || '手术室净化运维员',
          operatorPhone: operatorPhone.trim(),
          filterBatchModel: filterBatchModel.trim(),
          differentialPressurePa: differentialPressurePa !== '' ? Number(differentialPressurePa) : undefined,
          photoUrl,
          beforePhotoUrl: beforePhotoUrl || undefined,
          notes: notes.trim(),
          source: 'direct_scan'
        })
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json.error || '提交失败');
      }

      const stageNames = selectedStages
        .map(s => (s === 'coarse' ? '初效(G4)' : s === 'medium' ? '中效(F8)' : '高效(HEPA)'))
        .join('+');

      const affectedNames: string[] = Array.isArray(json.affectedRooms) && json.affectedRooms.length > 0
        ? json.affectedRooms.map((r: LaminarTopologyRoom) => r.shortLabel || r.roomName)
        : (selectedCoverage?.servedRooms.map(r => r.shortLabel || r.roomName) || []);

      const affectedText = affectedNames.length > 0
        ? `，已同步联动刷新 ${affectedNames.length} 间手术室（${affectedNames.join('、')}）`
        : '';

      onFilterReplaced(
        json.data,
        `已完成「${selectedUnit.name}」${stageNames} 更换并照片存证${affectedText}`
      );
      setPhotoUrl('');
      setBeforePhotoUrl('');
      setNotes('');
      onClose();
    } catch (err: any) {
      setSubmitError(err?.message || '网络异常，提交失败');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleBatchExport = () => {
    const targets = laminarUnits.filter(u => selectedExportIds.includes(u.id));
    if (targets.length === 0) {
      onNotice?.('请至少勾选一台需要批量生码的层流净化设备', 'error');
      return;
    }
    const result = exportCaoliaoBatchQrCSV(targets, {
      originUrl: typeof window !== 'undefined' ? window.location.origin : ''
    });
    if (result.success) {
      onNotice?.(`已导出 ${result.count} 台层流净化设备草料批量生码专用表：${result.fileName}`, 'success');
    }
  };

  const handleCopyText = (key: string, text: string) => {
    navigator.clipboard?.writeText(text).catch(() => {});
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(''), 1800);
  };

  const webhookUrl =
    typeof window !== 'undefined'
      ? `${window.location.origin}/api/caoliao/webhook`
      : '/api/caoliao/webhook';

  const scanDirectUrl =
    selectedUnit && typeof window !== 'undefined'
      ? `${window.location.origin}/?laminarScan=${encodeURIComponent(selectedUnit.id)}`
      : '';

  const cfg = selectedUnit?.laminarFilterConfig;

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-[2px] flex items-center justify-center p-2 sm:p-4 overflow-y-auto">
      <div className="bg-white border border-slate-200 rounded-xl shadow-2xl w-full max-w-4xl max-h-[92vh] flex flex-col overflow-hidden">
        {/* Header */}
        <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between bg-slate-50/70 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-lg bg-cyan-50 border border-cyan-200 flex items-center justify-center text-cyan-700 shrink-0">
              <Wind className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h2 className="text-base font-bold text-slate-900 truncate">
                  手术室层流净化滤网扫码更换 & 草料生码中心
                </h2>
                <span className="text-[11px] font-medium text-slate-500 font-mono">
                  非医特殊设备 · 三级周期联动
                </span>
              </div>
              <p className="text-xs text-slate-500 mt-0.5 truncate">
                支持现场扫码选级拍照存证、自动推算初/中/高下次更换日期，以及一键导出草料批量生码专用 CSV
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 text-slate-400 hover:text-slate-700 hover:bg-slate-200/70 rounded-lg transition-colors"
            title="关闭"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Sub-nav segmented bar */}
        <div className="px-5 py-2.5 border-b border-slate-200 bg-white flex flex-wrap items-center justify-between gap-3 shrink-0">
          <div className="inline-flex bg-slate-100 p-0.5 rounded-lg border border-slate-200">
            <button
              type="button"
              onClick={() => setActiveTab('scan_replace')}
              className={`px-3.5 py-1.5 rounded-md text-xs font-semibold flex items-center gap-1.5 transition-all ${
                activeTab === 'scan_replace'
                  ? 'bg-white text-cyan-800 shadow-sm border border-slate-200/70'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Camera className="w-3.5 h-3.5" />
              扫码更换滤网与拍照存证
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('caoliao_export')}
              className={`px-3.5 py-1.5 rounded-md text-xs font-semibold flex items-center gap-1.5 transition-all ${
                activeTab === 'caoliao_export'
                  ? 'bg-white text-slate-900 shadow-sm border border-slate-200/70'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <FileSpreadsheet className="w-3.5 h-3.5" />
              导出草料批量生码表 & 表单对接 ({laminarUnits.length}台)
            </button>
          </div>

          <div className="text-xs text-slate-500 font-mono tabular-nums">
            在册洁净区机组 <strong className="text-slate-900">{laminarUnits.length}</strong> 台
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5">
          {activeTab === 'scan_replace' ? (
            <form onSubmit={handleSubmitReplacement} className="space-y-4">
              {/* 1. 选择新风 / 循环 / 手术间末端层流机组 */}
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3 items-end">
                <div className="md:col-span-2">
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    选择层流净化物理机组（支持新风机组 / 共享循环机组 / 手术间末端）
                  </label>
                  <select
                    value={selectedUnit?.id || ''}
                    onChange={(e) => setSelectedId(e.target.value)}
                    className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-cyan-500 font-medium text-slate-900"
                  >
                    {laminarUnits.map(unit => {
                      const summary = getOverallLaminarFilterSummary(unit);
                      const roleLabel = getLaminarUnitRoleLabel(getLaminarUnitRole(unit));
                      const covRooms = coverageMap.get(unit.id)?.servedRooms || [];
                      const scopeHint = covRooms.length > 1 ? ` · 共用带${covRooms.length}间` : '';
                      const hint = summary
                        ? summary.overdueCount > 0
                          ? ` [超期${summary.overdueCount}级]`
                          : summary.dueSoonCount > 0
                          ? ` [临期${summary.dueSoonCount}级]`
                          : ' [周期正常]'
                        : '';
                      return (
                        <option key={unit.id} value={unit.id}>
                          [{roleLabel}{scopeHint}] {unit.id} · {unit.name}{hint}
                        </option>
                      );
                    })}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    更换施工日期
                  </label>
                  <div className="relative">
                    <Calendar className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="date"
                      value={replacedDate}
                      onChange={(e) => setReplacedDate(e.target.value)}
                      className="w-full pl-9 pr-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-cyan-500 font-mono tabular-nums"
                      required
                    />
                  </div>
                </div>
              </div>

              {selectedCoverage && selectedCoverage.servedRooms.length > 0 && (
                <div className="px-3.5 py-2.5 rounded-lg border border-cyan-200 bg-cyan-50/50 text-xs text-cyan-900 flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <span className="font-bold">联动响应范围：</span>
                    <span>
                      本机组同步覆盖 {selectedCoverage.servedRooms.length} 间手术室（
                      {selectedCoverage.servedRooms.map(r => r.roomName).join('、')}
                      ），提交换网存证后所有关联手术室将同步刷新状态。
                    </span>
                  </div>
                </div>
              )}

              {/* 2. 本机组实配过滤网现状 & 本次更换勾选 */}
              {cfg && (
                <div>
                  <div className="flex items-center justify-between mb-2">
                    <span className="text-xs font-semibold text-slate-700 flex items-center gap-1.5">
                      <Layers className="w-3.5 h-3.5 text-cyan-700" />
                      勾选本次实际更换的过滤器级别（仅显示当前机组实配级次，提交后自动刷新到期日）
                    </span>
                    {scanDirectUrl && (
                      <button
                        type="button"
                        onClick={() => handleCopyText('scanUrl', scanDirectUrl)}
                        className="text-[11px] text-cyan-700 hover:text-cyan-900 font-medium flex items-center gap-1"
                      >
                        {copiedKey === 'scanUrl' ? <Check className="w-3 h-3" /> : <QrCode className="w-3 h-3" />}
                        {copiedKey === 'scanUrl' ? '已复制直达扫码链接' : '复制本机组扫码换网直链'}
                      </button>
                    )}
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    {(['coarse', 'medium', 'hepa'] as LaminarFilterStageKey[])
                      .filter(stKey => isStageEnabled(cfg[stKey]))
                      .map((stKey) => {
                      const stageCfg = cfg[stKey];
                      const stInfo = getLaminarStageStatus(stageCfg);
                      const isChecked = selectedStages.includes(stKey);
                      const predictedNext = isChecked
                        ? calculateNextFilterDueDate(replacedDate, stageCfg.cycleMonths)
                        : stageCfg.nextDueDate;

                      return (
                        <button
                          key={stKey}
                          type="button"
                          onClick={() => toggleStage(stKey)}
                          className={`text-left p-3 rounded-lg border transition-all ${
                            isChecked
                              ? 'border-cyan-600 bg-cyan-50/50 ring-1 ring-cyan-600/30'
                              : 'border-slate-200 bg-white hover:border-slate-300'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <div className="flex items-center gap-2">
                              <span
                                className={`w-4 h-4 rounded border flex items-center justify-center shrink-0 ${
                                  isChecked
                                    ? 'bg-cyan-600 border-cyan-600 text-white'
                                    : 'bg-white border-slate-300'
                                }`}
                              >
                                {isChecked && <Check className="w-3 h-3" />}
                              </span>
                              <span className="text-xs font-bold text-slate-900">
                                {stageCfg.stageLabel} ({stageCfg.gradeCode})
                              </span>
                            </div>
                            <span className={`text-[11px] font-semibold font-mono tabular-nums ${stInfo.textClass}`}>
                              {stInfo.status === 'overdue'
                                ? `超期${Math.abs(stInfo.daysRemaining)}天`
                                : stInfo.status === 'due_soon'
                                ? `临期${stInfo.daysRemaining}天`
                                : `剩${stInfo.daysRemaining}天`}
                            </span>
                          </div>

                          <div className="mt-2 text-[11px] text-slate-500 truncate" title={stageCfg.specModel}>
                            规格：{stageCfg.specModel} × {stageCfg.quantity}
                          </div>

                          <div className="mt-1.5 pt-1.5 border-t border-slate-200/70 flex items-center justify-between text-[11px] font-mono tabular-nums">
                            <span className="text-slate-500">周期 {stageCfg.cycleMonths}个月</span>
                            <span className={isChecked ? 'text-cyan-800 font-semibold' : 'text-slate-600'}>
                              {isChecked ? `新到期 ${predictedNext}` : `原到期 ${stageCfg.nextDueDate}`}
                            </span>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* 3. 现场施工人与压差读数 */}
              <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    更换执行人
                  </label>
                  <input
                    type="text"
                    value={operatorName}
                    onChange={(e) => setOperatorName(e.target.value)}
                    placeholder="姓名"
                    className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-cyan-500"
                    required
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    联系电话
                  </label>
                  <input
                    type="text"
                    value={operatorPhone}
                    onChange={(e) => setOperatorPhone(e.target.value)}
                    placeholder="手机号"
                    className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-cyan-500 font-mono tabular-nums"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    换网后实测压差 (Pa)
                  </label>
                  <div className="relative">
                    <Gauge className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="number"
                      value={differentialPressurePa}
                      onChange={(e) => setDifferentialPressurePa(e.target.value)}
                      placeholder="例如 52"
                      className="w-full pl-9 pr-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-cyan-500 font-mono tabular-nums"
                    />
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    新滤网批次 / 型号
                  </label>
                  <input
                    type="text"
                    value={filterBatchModel}
                    onChange={(e) => setFilterBatchModel(e.target.value)}
                    placeholder="如 G4-2026B"
                    className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-cyan-500 font-mono"
                  />
                </div>
              </div>

              {/* 4. 现场拍照上传存证（必传更换后照片 + 选传拆前旧滤网照片） */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="border border-slate-200 rounded-lg p-3 bg-slate-50/50">
                  <div className="flex items-center justify-between mb-2">
                    <span className="text-xs font-semibold text-slate-800 flex items-center gap-1.5">
                      <Camera className="w-3.5 h-3.5 text-cyan-700" />
                      更换后新滤网安装照 <span className="text-rose-600">*必传</span>
                    </span>
                    {photoUrl && (
                      <button
                        type="button"
                        onClick={() => setPhotoUrl('')}
                        className="text-[11px] text-rose-600 hover:underline"
                      >
                        清除重拍
                      </button>
                    )}
                  </div>
                  {photoUrl ? (
                    <div className="relative rounded-md overflow-hidden border border-slate-200 bg-white h-36">
                      <img src={photoUrl} alt="更换后滤网存证" className="w-full h-full object-cover" />
                    </div>
                  ) : (
                    <label className="flex flex-col items-center justify-center h-36 border border-dashed border-slate-300 rounded-md bg-white hover:bg-cyan-50/30 hover:border-cyan-400 cursor-pointer transition-colors px-3 text-center">
                      <Upload className="w-6 h-6 text-cyan-600 mb-1.5" />
                      <span className="text-xs font-medium text-slate-700">点击调用相机拍照或相册上传</span>
                      <span className="text-[11px] text-slate-400 mt-0.5">需清晰拍到新滤网压框密闭贴合情况</span>
                      <input
                        type="file"
                        accept="image/*"
                        capture="environment"
                        onChange={(e) => handlePhotoUpload(e, 'after')}
                        className="hidden"
                      />
                    </label>
                  )}
                </div>

                <div className="border border-slate-200 rounded-lg p-3 bg-slate-50/50">
                  <div className="flex items-center justify-between mb-2">
                    <span className="text-xs font-semibold text-slate-700 flex items-center gap-1.5">
                      <ImageIcon className="w-3.5 h-3.5 text-slate-500" />
                      更换前旧滤网积尘照（选填对比）
                    </span>
                    {beforePhotoUrl && (
                      <button
                        type="button"
                        onClick={() => setBeforePhotoUrl('')}
                        className="text-[11px] text-rose-600 hover:underline"
                      >
                        清除
                      </button>
                    )}
                  </div>
                  {beforePhotoUrl ? (
                    <div className="relative rounded-md overflow-hidden border border-slate-200 bg-white h-36">
                      <img src={beforePhotoUrl} alt="更换前旧滤网照片" className="w-full h-full object-cover" />
                    </div>
                  ) : (
                    <label className="flex flex-col items-center justify-center h-36 border border-dashed border-slate-300 rounded-md bg-white hover:bg-slate-50 hover:border-slate-400 cursor-pointer transition-colors px-3 text-center">
                      <ImageIcon className="w-6 h-6 text-slate-400 mb-1.5" />
                      <span className="text-xs font-medium text-slate-600">上传旧滤网对比照（可选）</span>
                      <span className="text-[11px] text-slate-400 mt-0.5">用于留存前后压差及积尘对比记录</span>
                      <input
                        type="file"
                        accept="image/*"
                        capture="environment"
                        onChange={(e) => handlePhotoUpload(e, 'before')}
                        className="hidden"
                      />
                    </label>
                  )}
                </div>
              </div>

              {/* 5. 备注 */}
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  洁净空调箱体清洁与风口检漏备注
                </label>
                <input
                  type="text"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="例如：风柜内部擦拭消毒完成，密封胶条完好无旁通漏风，压差回落至绿区"
                  className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-cyan-500"
                />
              </div>

              {submitError && (
                <div className="px-3 py-2 rounded-lg bg-rose-50 border border-rose-200 text-xs text-rose-700 flex items-center gap-2">
                  <AlertTriangle className="w-4 h-4 shrink-0" />
                  <span>{submitError}</span>
                </div>
              )}

              <div className="pt-2 flex items-center justify-end gap-2.5 border-t border-slate-100">
                <button
                  type="button"
                  onClick={onClose}
                  className="px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50"
                >
                  取消
                </button>
                <button
                  type="submit"
                  disabled={isSubmitting}
                  className="px-4 py-2 text-xs font-semibold text-white bg-cyan-700 hover:bg-cyan-800 rounded-lg shadow-sm disabled:opacity-50 flex items-center gap-1.5"
                >
                  <CheckCircle2 className="w-4 h-4" />
                  {isSubmitting ? '正在写入台账并重算周期...' : '提交更换照片存证并刷新周期'}
                </button>
              </div>
            </form>
          ) : (
            <div className="space-y-4">
              {/* 说明与一键导出操作条 */}
              <div className="border border-slate-200 rounded-lg p-4 bg-slate-50/70 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                    <QrCode className="w-4 h-4 text-cyan-700" />
                    草料二维码「批量生码」标准模板导出
                  </h3>
                  <p className="text-xs text-slate-600 mt-1">
                    导出的 UTF-8 CSV 可直接在草料二维码后台选择 <strong className="text-slate-900">「批量生码 → 上传 Excel/CSV」</strong>，自动为每间手术室生成独立资产活码（含初/中/高滤网周期及本系统扫码直链）。
                  </p>
                </div>
                <button
                  type="button"
                  onClick={handleBatchExport}
                  className="px-4 py-2 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-semibold flex items-center gap-1.5 shrink-0 shadow-sm"
                >
                  <Download className="w-4 h-4" />
                  下载草料生码表 ({selectedExportIds.length}台)
                </button>
              </div>

              {/* 设备选择列表 */}
              <div className="border border-slate-200 rounded-lg overflow-hidden">
                <div className="px-3.5 py-2 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2 text-xs">
                  <label className="flex items-center gap-2 font-semibold text-slate-700 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={laminarUnits.length > 0 && selectedExportIds.length === laminarUnits.length}
                      onChange={(e) =>
                        setSelectedExportIds(e.target.checked ? laminarUnits.map(u => u.id) : [])
                      }
                      className="rounded border-slate-300 text-cyan-600"
                    />
                    全选物理层流机组 ({laminarUnits.length} 台)
                  </label>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        setSelectedExportIds(
                          laminarUnits
                            .filter(u => {
                              const r = getLaminarUnitRole(u);
                              return r === 'fresh_air' || r === 'circulating';
                            })
                            .map(u => u.id)
                        )
                      }
                      className="text-[11px] font-semibold text-cyan-700 hover:text-cyan-900 underline underline-offset-2 cursor-pointer"
                    >
                      仅选机房新风/循环机组
                    </button>
                    <span className="text-slate-300">|</span>
                    <span className="text-slate-500">含层级角色、覆盖手术间与扫码直链</span>
                  </div>
                </div>
                <div className="divide-y divide-slate-100 max-h-60 overflow-y-auto">
                  {laminarUnits.map(u => {
                    const summary = getOverallLaminarFilterSummary(u);
                    const checked = selectedExportIds.includes(u.id);
                    const cov = coverageMap.get(u.id);
                    const roleText = getLaminarUnitRoleLabel(getLaminarUnitRole(u));
                    return (
                      <label
                        key={u.id}
                        className="px-3.5 py-2.5 flex items-center justify-between gap-3 hover:bg-slate-50/80 cursor-pointer text-xs"
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() =>
                              setSelectedExportIds(prev =>
                                prev.includes(u.id) ? prev.filter(x => x !== u.id) : [...prev, u.id]
                              )
                            }
                            className="rounded border-slate-300 text-cyan-600 shrink-0"
                          />
                          <div className="min-w-0">
                            <div className="font-semibold text-slate-900 truncate">
                              [{roleText}] {u.caoliaoCodeName || `${u.department}-${u.name}`}
                            </div>
                            <div className="text-[11px] text-slate-500 font-mono tabular-nums truncate">
                              ID:{u.id} · 活码:{u.codeId || '-'}
                              {cov && cov.servedRooms.length > 0 && (
                                <span className="font-sans text-cyan-800 ml-1.5">
                                  · 覆盖 {cov.servedRooms.map(r => r.shortLabel || r.roomName).join('+')}
                                </span>
                              )}
                            </div>
                          </div>
                        </div>
                        {summary && (
                          <div className="flex items-center gap-2 text-[11px] font-mono tabular-nums shrink-0">
                            {summary.stages.map(st => (
                              <span
                                key={st.stage}
                                className={st.status === 'overdue' ? 'text-rose-700 font-bold' : st.status === 'due_soon' ? 'text-amber-700 font-semibold' : 'text-slate-600'}
                              >
                                {st.stage === 'coarse' ? '初' : st.stage === 'medium' ? '中' : '高'}:{st.nextDueDate.slice(5)}
                              </span>
                            ))}
                          </div>
                        )}
                      </label>
                    );
                  })}
                </div>
              </div>

              {/* 草料表单字段 & Webhook 接收契约指引 */}
              <div className="border border-slate-200 rounded-lg p-4 bg-white space-y-3">
                <div className="flex items-center justify-between flex-wrap gap-2">
                  <div className="text-xs font-bold text-slate-900 flex items-center gap-1.5">
                    <Sparkles className="w-3.5 h-3.5 text-cyan-700" />
                    草料二维码表单字段配置与 Webhook 回传规范（自动识别并更新周期）
                  </div>
                  <button
                    type="button"
                    onClick={() => handleCopyText('webhook', webhookUrl)}
                    className="px-2.5 py-1 rounded border border-slate-200 bg-slate-50 hover:bg-slate-100 text-[11px] font-mono text-slate-700 flex items-center gap-1"
                  >
                    {copiedKey === 'webhook' ? <Check className="w-3 h-3 text-emerald-600" /> : <Copy className="w-3 h-3" />}
                    {copiedKey === 'webhook' ? '已复制 Webhook 地址' : `Webhook: ${webhookUrl}`}
                  </button>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
                  <div className="p-2.5 rounded border border-slate-200 bg-slate-50/60">
                    <div className="font-semibold text-slate-800 mb-1">推荐草料表单字段命名（系统自动模糊匹配）</div>
                    <ul className="space-y-1 text-[11px] text-slate-600 font-mono">
                      <li>• <strong>更换滤网级别</strong>：多选（初效G4 / 中效F8 / 高效HEPA）</li>
                      <li>• <strong>更换日期</strong>：日期选择器（YYYY-MM-DD）</li>
                      <li>• <strong>压差Pa</strong>：数值输入（更换后压差读数）</li>
                      <li>• <strong>更换后照片</strong>：图片组件（强制现场拍照）</li>
                      <li>• <strong>填表人 / 联系电话</strong>：自动关联施工人员</li>
                    </ul>
                  </div>
                  <div className="p-2.5 rounded border border-slate-200 bg-slate-50/60">
                    <div className="font-semibold text-slate-800 mb-1">回传后系统自动化闭环动作</div>
                    <ul className="space-y-1 text-[11px] text-slate-600">
                      <li className="flex items-start gap-1.5">
                        <Clock className="w-3.5 h-3.5 text-cyan-700 shrink-0 mt-0.5" />
                        <span>自动保持设备处于 <strong>正常运行</strong>（绝不误标故障待修）</span>
                      </li>
                      <li className="flex items-start gap-1.5">
                        <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0 mt-0.5" />
                        <span>分别重算本次更换的初/中/高滤网 <strong>下次到期日</strong></span>
                      </li>
                      <li className="flex items-start gap-1.5">
                        <Camera className="w-3.5 h-3.5 text-indigo-600 shrink-0 mt-0.5" />
                        <span>现场照片同步归档至台账详情「滤网周期」与「维保记录」</span>
                      </li>
                    </ul>
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
