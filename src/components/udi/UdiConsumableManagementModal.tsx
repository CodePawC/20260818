import React, { useState, useMemo, useEffect } from 'react';
import {
  Barcode,
  ShieldCheck,
  AlertTriangle,
  CheckCircle2,
  X,
  Search,
  Cpu,
  Filter,
  FileText,
  Tag,
  ArrowRight,
  Database,
  Radio,
  FileCheck2
} from 'lucide-react';
import { MedicalEquipment } from '../../types';
import {
  DedicatedConsumableMaster,
  HostConsumableBindingRecord,
  UdiParsedResult
} from '../../types/udiTypes';
import {
  DEFAULT_DEDICATED_CONSUMABLES,
  INITIAL_HOST_CONSUMABLE_BINDINGS
} from '../../utils/udiData';
import {
  parseUdiBarcode,
  verifyConsumableHostCompatibility
} from '../../utils/udiParser';

interface UdiConsumableManagementModalProps {
  isOpen: boolean;
  onClose: () => void;
  equipments: MedicalEquipment[];
  preselectedEquipment?: MedicalEquipment | null;
  onOpenBatchRecallRadar?: (lot?: string) => void;
}

export const UdiConsumableManagementModal: React.FC<UdiConsumableManagementModalProps> = ({
  isOpen,
  onClose,
  equipments,
  preselectedEquipment,
  onOpenBatchRecallRadar
}) => {
  const [activeTab, setActiveTab] = useState<'scan_mount' | 'active_bindings' | 'consumable_catalog'>('scan_mount');
  const [consumables] = useState<DedicatedConsumableMaster[]>(DEFAULT_DEDICATED_CONSUMABLES);
  const [bindings, setBindings] = useState<HostConsumableBindingRecord[]>(INITIAL_HOST_CONSUMABLE_BINDINGS);

  const [barcodeInput, setBarcodeInput] = useState('');
  const [selectedEquipmentId, setSelectedEquipmentId] = useState<string>(
    preselectedEquipment ? preselectedEquipment.id : (equipments[0]?.id || '')
  );
  const [selectedConsumableId, setSelectedConsumableId] = useState<string>(consumables[0]?.id || '');
  const [operatorName, setOperatorName] = useState('李秀华 (主管护师)');
  const [toastMessage, setToastMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const [verifyingBinding, setVerifyingBinding] = useState<HostConsumableBindingRecord | null>(null);
  const [patientIdInput, setPatientIdInput] = useState('');
  const [patientNameInput, setPatientNameInput] = useState('');
  const [caseNoInput, setCaseNoInput] = useState('');

  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('all');

  useEffect(() => {
    if (preselectedEquipment) {
      setSelectedEquipmentId(preselectedEquipment.id);
    }
  }, [preselectedEquipment]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (verifyingBinding) setVerifyingBinding(null);
        else onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, verifyingBinding, onClose]);

  const showToast = (type: 'success' | 'error', text: string) => {
    setToastMessage({ type, text });
    setTimeout(() => setToastMessage(null), 3500);
  };

  const targetEquipment = useMemo(() => {
    return equipments.find(e => e.id === selectedEquipmentId) || equipments[0];
  }, [equipments, selectedEquipmentId]);

  const targetConsumable = useMemo(() => {
    return consumables.find(c => c.id === selectedConsumableId) || consumables[0];
  }, [consumables, selectedConsumableId]);

  const parsedUdi = useMemo<UdiParsedResult>(() => {
    return parseUdiBarcode(barcodeInput);
  }, [barcodeInput]);

  const compatibility = useMemo(() => {
    if (!targetEquipment || !targetConsumable) {
      return { isCompatible: false, matchType: 'strict_mismatch' as const, message: '请选择完整设备与耗材' };
    }
    return verifyConsumableHostCompatibility(targetEquipment, targetConsumable);
  }, [targetEquipment, targetConsumable]);

  if (!isOpen) return null;

  const loadPresetBarcode = (type: 'olympus' | 'fmc' | 'mindray' | 'expired' | 'mismatch') => {
    if (type === 'olympus') {
      setSelectedConsumableId('CON-OLY-01');
      const gastro = equipments.find(e => e.name.includes('胃镜') || e.name.includes('内镜') || e.model?.includes('290'));
      if (gastro) setSelectedEquipmentId(gastro.id);
      setBarcodeInput('(01)04547628001293(17)280930(10)LOT202607A(21)SN889210');
      showToast('success', '已载入【奥林巴斯活检钳】官方标准 UDI 码。');
    } else if (type === 'fmc') {
      setSelectedConsumableId('CON-FMC-02');
      const dialyzer = equipments.find(e => e.name.includes('透析') || e.model?.includes('5008'));
      if (dialyzer) setSelectedEquipmentId(dialyzer.id);
      setBarcodeInput('(01)04039361008271(17)281115(10)LOT202608B(21)SN552019');
      showToast('success', '已载入【费森尤斯超高通量透析器】GS1 复合条码。');
    } else if (type === 'mindray') {
      setSelectedConsumableId('CON-MR-03');
      const vent = equipments.find(e => e.name.includes('呼吸机') || e.model?.includes('SV'));
      if (vent) setSelectedEquipmentId(vent.id);
      setBarcodeInput('(01)06921478201944(17)280630(10)LOT202606C(21)SN773911');
      showToast('success', '已载入【迈瑞呼吸机专用呼气回路】国家药监 UDI。');
    } else if (type === 'expired') {
      setSelectedConsumableId('CON-PHI-04');
      setBarcodeInput('(01)00884838012398(17)240101(10)LOT202209X(21)SN100021');
      showToast('error', '已载入【过期耗材测试码 (2024到期)】，已触发效期阻断拦截。');
    } else if (type === 'mismatch') {
      setSelectedConsumableId('CON-OLY-01');
      const mismatchEquip = equipments.find(e => e.name.includes('呼吸机') || e.name.includes('监护仪'));
      if (mismatchEquip) setSelectedEquipmentId(mismatchEquip.id);
      setBarcodeInput('(01)04547628001293(17)280930(10)LOT202607A(21)SN889210');
      showToast('error', '已构造【专机错配违规上机】场景（内镜活检钳混用呼吸机）。');
    }
  };

  const handleConfirmBinding = () => {
    if (!parsedUdi.isValid) {
      showToast('error', '条码未通过合规校验，无法挂靠上机。');
      return;
    }
    if (parsedUdi.isExpired) {
      showToast('error', '耗材已超过有效使用期，系统严禁上机。');
      return;
    }
    if (!compatibility.isCompatible && targetConsumable.mandatoryMatch) {
      showToast('error', `配伍阻断：${compatibility.message}`);
      return;
    }

    const newBinding: HostConsumableBindingRecord = {
      id: `BIND-${new Date().toISOString().slice(0, 10).replace(/-/g, '')}-${Math.floor(100 + Math.random() * 900)}`,
      equipmentId: targetEquipment.id,
      equipmentName: targetEquipment.name,
      equipmentModel: targetEquipment.model || '标准型号',
      equipmentSn: targetEquipment.sn || 'SN-UNKNOWN',
      equipmentInternalNo: targetEquipment.internalNo,
      department: targetEquipment.department || '临床科室',
      room: targetEquipment.location || '住院部病房',
      consumableId: targetConsumable.id,
      consumableName: targetConsumable.name,
      consumableSpec: targetConsumable.spec,
      consumableBrand: targetConsumable.brand,
      di: parsedUdi.di,
      udiCode: parsedUdi.rawCode,
      lotNumber: parsedUdi.lotNumber || 'LOT-AUTO',
      expirationDate: parsedUdi.expirationDate || '2028-12-31',
      serialNumber: parsedUdi.serialNumber,
      bindingTime: new Date().toISOString().replace('T', ' ').slice(0, 19),
      operatorName,
      operatorRole: '临床主管/专科护士',
      compatibilityResult: compatibility.isCompatible ? 'matched_verified' : 'cross_model_allowed',
      verificationMessage: compatibility.message,
      status: 'in_use'
    };

    setBindings(prev => [newBinding, ...prev]);
    showToast('success', `已将专用耗材【${targetConsumable.name}】挂靠至设备【${targetEquipment.name}】。`);
    setActiveTab('active_bindings');
    setBarcodeInput('');
  };

  const handleSavePatientConsumption = () => {
    if (!verifyingBinding) return;
    setBindings(prev => prev.map(b => {
      if (b.id === verifyingBinding.id) {
        return {
          ...b,
          status: 'consumed',
          consumedTime: new Date().toISOString().replace('T', ' ').slice(0, 19),
          patientId: patientIdInput || 'ZY-202610-DEFAULT',
          patientName: patientNameInput || '患者已核销',
          caseNo: caseNoInput || 'EMR-2026-AUTO'
        };
      }
      return b;
    }));
    showToast('success', `已核销该专机耗材并与病案号【${caseNoInput || patientIdInput}】建立追溯链。`);
    setVerifyingBinding(null);
    setPatientIdInput('');
    setPatientNameInput('');
    setCaseNoInput('');
  };

  const filteredBindings = bindings.filter(b => {
    if (statusFilter !== 'all' && b.status !== statusFilter) return false;
    if (searchQuery) {
      const q = searchQuery.toLowerCase();
      return (
        b.equipmentName.toLowerCase().includes(q) ||
        b.consumableName.toLowerCase().includes(q) ||
        b.lotNumber.toLowerCase().includes(q) ||
        b.di.toLowerCase().includes(q) ||
        b.department.toLowerCase().includes(q) ||
        (b.patientName && b.patientName.toLowerCase().includes(q))
      );
    }
    return true;
  });

  return (
    <div
      className="apple-modal-backdrop"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="UDI 专机专耗闭环追溯中心"
    >
      <div
        className="apple-modal-panel apple-modal-lg"
        onClick={e => e.stopPropagation()}
      >
        {/* 顶部标题栏 */}
        <div className="apple-modal-header">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-[11px] bg-[var(--app-accent-soft)] border border-[var(--app-accent-border)] text-[var(--app-accent)] flex items-center justify-center shrink-0">
              <Barcode className="w-4.5 h-4.5" strokeWidth={2} />
            </div>
            <div className="min-w-0">
              <h2 className="text-[0.95rem] font-semibold text-[var(--app-text)] tracking-[-0.015em] truncate">
                UDI 专机专耗闭环追溯
              </h2>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {onOpenBatchRecallRadar && (
              <button
                type="button"
                onClick={() => onOpenBatchRecallRadar()}
                className="h-8 px-3 rounded-[10px] inline-flex items-center gap-1.5 text-xs font-medium text-[#D70015] dark:text-[#FF6961] bg-[#FF3B30]/[0.08] hover:bg-[#FF3B30]/[0.14] border border-[#FF3B30]/20 transition-colors cursor-pointer whitespace-nowrap"
              >
                <AlertTriangle className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">召回排查雷达</span>
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="apple-close-btn"
              title="关闭 (ESC)"
              aria-label="关闭窗口"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* 提示条 */}
        {toastMessage && (
          <div className={`px-5 py-2.5 text-xs font-medium flex items-center justify-between border-b shrink-0 ${
            toastMessage.type === 'success'
              ? 'bg-emerald-50/90 dark:bg-emerald-500/15 border-emerald-200/80 dark:border-emerald-500/30 text-emerald-800 dark:text-emerald-300'
              : 'bg-rose-50/90 dark:bg-rose-500/15 border-rose-200/80 dark:border-rose-500/30 text-rose-800 dark:text-rose-300'
          }`}>
            <span className="flex items-center gap-2">
              {toastMessage.type === 'success' ? <CheckCircle2 className="w-4 h-4 shrink-0" /> : <AlertTriangle className="w-4 h-4 shrink-0" />}
              <span>{toastMessage.text}</span>
            </span>
            <button type="button" onClick={() => setToastMessage(null)} className="opacity-70 hover:opacity-100 cursor-pointer">
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {/* Apple 分段导航栏 */}
        <div className="px-5 py-2.5 border-b border-[var(--app-border)] bg-[var(--app-surface-subtle)]/55 flex flex-wrap items-center justify-between gap-3 shrink-0">
          <div className="inline-flex items-center p-0.5 rounded-[11px] bg-[var(--app-surface-subtle)] border border-[var(--app-border)] gap-0.5">
            <button
              type="button"
              onClick={() => setActiveTab('scan_mount')}
              className={`px-3 py-1.5 rounded-[9px] text-xs font-medium transition-all flex items-center gap-1.5 cursor-pointer ${
                activeTab === 'scan_mount'
                  ? 'bg-[var(--app-surface)] text-[var(--app-text)] shadow-2xs font-semibold'
                  : 'text-[var(--app-text-secondary)] hover:text-[var(--app-text)]'
              }`}
            >
              <Barcode className="w-3.5 h-3.5 text-[var(--app-accent)]" />
              <span>UDI 扫码挂靠</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('active_bindings')}
              className={`px-3 py-1.5 rounded-[9px] text-xs font-medium transition-all flex items-center gap-1.5 cursor-pointer ${
                activeTab === 'active_bindings'
                  ? 'bg-[var(--app-surface)] text-[var(--app-text)] shadow-2xs font-semibold'
                  : 'text-[var(--app-text-secondary)] hover:text-[var(--app-text)]'
              }`}
            >
              <Cpu className="w-3.5 h-3.5 text-[var(--app-accent)]" />
              <span>在机专耗台账</span>
              <span className="font-mono tabular-nums text-[11px] text-[var(--app-text-muted)]">
                ({bindings.length})
              </span>
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('consumable_catalog')}
              className={`px-3 py-1.5 rounded-[9px] text-xs font-medium transition-all flex items-center gap-1.5 cursor-pointer ${
                activeTab === 'consumable_catalog'
                  ? 'bg-[var(--app-surface)] text-[var(--app-text)] shadow-2xs font-semibold'
                  : 'text-[var(--app-text-secondary)] hover:text-[var(--app-text)]'
              }`}
            >
              <Database className="w-3.5 h-3.5 text-[var(--app-accent)]" />
              <span>白名单标准库</span>
              <span className="font-mono tabular-nums text-[11px] text-[var(--app-text-muted)]">
                ({consumables.length})
              </span>
            </button>
          </div>

          <div className="text-xs text-[var(--app-text-muted)]">
            操作责任人：<span className="text-[var(--app-text)] font-medium">{operatorName}</span>
          </div>
        </div>

        {/* 内容主体 */}
        <div className="flex-1 min-h-0 overflow-y-auto p-5 custom-scrollbar">
          {activeTab === 'scan_mount' && (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
              {/* 左侧：扫码输入与目标选择 */}
              <div className="lg:col-span-7 space-y-4">
                <div className="p-3.5 rounded-[14px] bg-[var(--app-surface-subtle)] border border-[var(--app-border)]">
                  <div className="flex items-center justify-between mb-2.5">
                    <span className="text-xs font-semibold text-[var(--app-text)] flex items-center gap-1.5">
                      <Tag className="w-3.5 h-3.5 text-[var(--app-accent)]" />
                      <span>示例条码</span>
                    </span>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    <button
                      type="button"
                      onClick={() => loadPresetBarcode('olympus')}
                      className="px-2.5 py-1.5 rounded-[8px] text-xs bg-[var(--app-surface)] hover:bg-[var(--app-surface-hover)] text-[var(--app-text)] border border-[var(--app-border)] transition-colors cursor-pointer"
                    >
                      内镜活检钳 (匹配)
                    </button>
                    <button
                      type="button"
                      onClick={() => loadPresetBarcode('fmc')}
                      className="px-2.5 py-1.5 rounded-[8px] text-xs bg-[var(--app-surface)] hover:bg-[var(--app-surface-hover)] text-[var(--app-text)] border border-[var(--app-border)] transition-colors cursor-pointer"
                    >
                      血透滤器 (匹配)
                    </button>
                    <button
                      type="button"
                      onClick={() => loadPresetBarcode('mindray')}
                      className="px-2.5 py-1.5 rounded-[8px] text-xs bg-[var(--app-surface)] hover:bg-[var(--app-surface-hover)] text-[var(--app-text)] border border-[var(--app-border)] transition-colors cursor-pointer"
                    >
                      呼吸机回路 (匹配)
                    </button>
                    <button
                      type="button"
                      onClick={() => loadPresetBarcode('expired')}
                      className="px-2.5 py-1.5 rounded-[8px] text-xs bg-[#FF3B30]/[0.08] hover:bg-[#FF3B30]/[0.14] text-[#D70015] dark:text-[#FF6961] border border-[#FF3B30]/20 transition-colors cursor-pointer"
                    >
                      过期耗材测试 (阻断)
                    </button>
                    <button
                      type="button"
                      onClick={() => loadPresetBarcode('mismatch')}
                      className="px-2.5 py-1.5 rounded-[8px] text-xs bg-amber-500/10 hover:bg-amber-500/18 text-amber-700 dark:text-amber-300 border border-amber-500/25 transition-colors cursor-pointer"
                    >
                      跨机型错配 (拦截)
                    </button>
                  </div>
                </div>

                <div className="p-4 rounded-[14px] bg-[var(--app-surface)] border border-[var(--app-border)] space-y-4">
                  <div>
                    <label className="text-xs font-medium text-[var(--app-text)] mb-1.5 flex items-center gap-1.5">
                      <Barcode className="w-3.5 h-3.5 text-[var(--app-accent)]" />
                      <span>UDI 条码</span>
                    </label>
                    <textarea
                      rows={2}
                      value={barcodeInput}
                      onChange={e => setBarcodeInput(e.target.value)}
                      placeholder="请对准扫码枪或粘贴，如: (01)04547628001293(17)280930(10)LOT202607A(21)SN889210"
                      className="w-full px-3 py-2 text-xs font-mono bg-[var(--app-surface-subtle)] border border-[var(--app-border)] text-[var(--app-text)] placeholder:text-[var(--app-text-muted)] rounded-[10px] resize-none focus:outline-none"
                    />
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
                    <div>
                      <label className="block text-xs font-medium text-[var(--app-text-secondary)] mb-1.5">
                        挂靠目标主机
                      </label>
                      <select
                        value={selectedEquipmentId}
                        onChange={e => setSelectedEquipmentId(e.target.value)}
                        className="w-full h-9 px-2.5 text-xs bg-[var(--app-surface-subtle)] border border-[var(--app-border)] text-[var(--app-text)] rounded-[10px] focus:outline-none"
                      >
                        {equipments.map(e => (
                          <option key={e.id} value={e.id}>
                            {e.department} - {e.name} ({e.model || '无型号'}) [{e.id}]
                          </option>
                        ))}
                      </select>
                      {targetEquipment && (
                        <div className="mt-1.5 text-[11px] text-[var(--app-text-muted)] flex items-center justify-between font-mono tabular-nums">
                          <span className="font-sans truncate">{targetEquipment.department}</span>
                          <span>SN: {targetEquipment.sn || '-'}</span>
                        </div>
                      )}
                    </div>

                    <div>
                      <label className="block text-xs font-medium text-[var(--app-text-secondary)] mb-1.5">
                        对应专机专耗品类
                      </label>
                      <select
                        value={selectedConsumableId}
                        onChange={e => setSelectedConsumableId(e.target.value)}
                        className="w-full h-9 px-2.5 text-xs bg-[var(--app-surface-subtle)] border border-[var(--app-border)] text-[var(--app-text)] rounded-[10px] focus:outline-none"
                      >
                        {consumables.map(c => (
                          <option key={c.id} value={c.id}>
                            {c.name} ({c.spec}) [DI: {c.diCode}]
                          </option>
                        ))}
                      </select>
                      {targetConsumable && (
                        <div className="mt-1.5 text-[11px] text-[var(--app-text-muted)] flex items-center justify-between font-mono tabular-nums">
                          <span className="font-sans">{targetConsumable.brand}</span>
                          <span className="text-[var(--app-accent)] font-semibold">¥{targetConsumable.unitPrice}</span>
                        </div>
                      )}
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-[var(--app-text-secondary)] mb-1">
                      上机操作护士 / 临床工程师
                    </label>
                    <input
                      type="text"
                      value={operatorName}
                      onChange={e => setOperatorName(e.target.value)}
                      className="w-full h-9 px-3 text-xs bg-[var(--app-surface-subtle)] border border-[var(--app-border)] text-[var(--app-text)] rounded-[10px] focus:outline-none"
                    />
                  </div>
                </div>

                <div className="flex items-center justify-between gap-3 pt-1">
                  <div className="text-xs">
                    {parsedUdi.isValid ? (
                      <span className="text-emerald-600 dark:text-emerald-400 flex items-center gap-1.5 font-medium">
                        <CheckCircle2 className="w-3.5 h-3.5" /> UDI 编码解析通过
                      </span>
                    ) : (
                      <span className="text-[var(--app-text-muted)]">待扫入或输入 UDI 条码</span>
                    )}
                  </div>
                  <button
                    type="button"
                    disabled={!parsedUdi.isValid || parsedUdi.isExpired}
                    onClick={handleConfirmBinding}
                    className="h-9.5 px-4 rounded-[11px] inline-flex items-center gap-2 text-xs font-semibold bg-[var(--app-accent-solid)] hover:bg-[var(--app-accent-hover)] disabled:opacity-40 text-white transition-colors cursor-pointer disabled:cursor-not-allowed"
                  >
                    <ShieldCheck className="w-4 h-4" />
                    <span>确认核验并挂靠上机</span>
                  </button>
                </div>
              </div>

              {/* 右侧：实时解析与配伍校验 */}
              <div className="lg:col-span-5 space-y-3.5">
                <div className={`p-4 rounded-[14px] border ${
                  !barcodeInput
                    ? 'bg-[var(--app-surface-subtle)] border-[var(--app-border)] text-[var(--app-text-secondary)]'
                    : parsedUdi.isExpired
                    ? 'bg-rose-50/90 dark:bg-rose-500/15 border-rose-200 dark:border-rose-500/30 text-rose-800 dark:text-rose-200'
                    : compatibility.isCompatible
                    ? 'bg-emerald-50/90 dark:bg-emerald-500/15 border-emerald-200 dark:border-emerald-500/30 text-emerald-800 dark:text-emerald-200'
                    : 'bg-amber-50/90 dark:bg-amber-500/15 border-amber-200 dark:border-amber-500/30 text-amber-800 dark:text-amber-200'
                }`}>
                  <div className="flex items-start gap-3">
                    <div className="w-8 h-8 rounded-[10px] bg-[var(--app-surface)]/80 border border-current/15 flex items-center justify-center shrink-0">
                      {!barcodeInput ? (
                        <Radio className="w-4 h-4 text-[var(--app-text-muted)]" />
                      ) : parsedUdi.isExpired ? (
                        <AlertTriangle className="w-4 h-4 text-[#FF3B30]" />
                      ) : compatibility.isCompatible ? (
                        <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                      ) : (
                        <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400" />
                      )}
                    </div>
                    <div className="min-w-0">
                      <h4 className="text-xs font-semibold">
                        {!barcodeInput ? '等待扫码解析' : parsedUdi.isExpired ? '效期超限阻断' : compatibility.isCompatible ? '专机专耗合规准用' : '配伍校验告警'}
                      </h4>
                      <p className="text-xs mt-1 leading-relaxed opacity-90">
                        {!barcodeInput
                          ? '在左侧扫入或预填 UDI 条码以触发自动解析与白名单校验。'
                          : parsedUdi.isExpired
                          ? `该批次耗材已于 ${parsedUdi.expirationDate} 过期，医疗器械法规禁止上机。`
                          : compatibility.message}
                      </p>
                    </div>
                  </div>
                </div>

                <div className="rounded-[14px] bg-[var(--app-surface)] border border-[var(--app-border)] p-4">
                  <div className="flex items-center justify-between pb-2.5 border-b border-[var(--app-border-subtle)]">
                    <span className="text-xs font-semibold text-[var(--app-text)] flex items-center gap-1.5">
                      <FileCheck2 className="w-3.5 h-3.5 text-[var(--app-accent)]" />
                      <span>UDI 结构化要素</span>
                    </span>
                    <span className="text-[11px] font-mono text-[var(--app-text-muted)]">
                      {parsedUdi.standard}
                    </span>
                  </div>

                  <div className="mt-2.5 space-y-1.5 text-xs font-mono tabular-nums">
                    <div className="flex justify-between py-1 border-b border-[var(--app-border-subtle)]">
                      <span className="text-[var(--app-text-muted)] font-sans">(01) DI 器械标识</span>
                      <span className="text-[var(--app-accent)] font-semibold">{parsedUdi.di || '-'}</span>
                    </div>
                    <div className="flex justify-between py-1 border-b border-[var(--app-border-subtle)]">
                      <span className="text-[var(--app-text-muted)] font-sans">(10) 生产批号 LOT</span>
                      <span className="text-[var(--app-text)]">{parsedUdi.lotNumber || '-'}</span>
                    </div>
                    <div className="flex justify-between py-1 border-b border-[var(--app-border-subtle)]">
                      <span className="text-[var(--app-text-muted)] font-sans">(17) 有效期至 EXP</span>
                      <span className={parsedUdi.isExpired ? 'text-[#D70015] dark:text-[#FF6961] font-semibold' : 'text-[var(--app-text)]'}>
                        {parsedUdi.expirationDate || '-'}
                      </span>
                    </div>
                    <div className="flex justify-between py-1 border-b border-[var(--app-border-subtle)]">
                      <span className="text-[var(--app-text-muted)] font-sans">(21) 单件序列号 SN</span>
                      <span className="text-[var(--app-text)]">{parsedUdi.serialNumber || '-'}</span>
                    </div>
                    <div className="flex justify-between py-1">
                      <span className="text-[var(--app-text-muted)] font-sans">条码完整性</span>
                      <span className={parsedUdi.isValid ? 'text-emerald-600 dark:text-emerald-400 font-sans font-medium' : 'text-[var(--app-text-muted)] font-sans'}>
                        {parsedUdi.isValid ? '格式合规' : '未完整'}
                      </span>
                    </div>
                  </div>

                  {parsedUdi.validationErrors && (
                    <div className="mt-2.5 p-2.5 rounded-[10px] bg-rose-50/80 dark:bg-rose-500/12 border border-rose-200 dark:border-rose-500/30 text-[11px] text-rose-700 dark:text-rose-300 space-y-0.5">
                      {parsedUdi.validationErrors.map((err, i) => (
                        <div key={i}>• {err}</div>
                      ))}
                    </div>
                  )}
                </div>

                {targetConsumable && (
                  <div className="rounded-[14px] bg-[var(--app-surface)] border border-[var(--app-border)] p-4 text-xs space-y-2">
                    <div className="font-semibold text-[var(--app-text)] flex items-center gap-1.5 pb-2 border-b border-[var(--app-border-subtle)]">
                      <ShieldCheck className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                      <span>配伍白名单规格</span>
                    </div>
                    <div className="text-[var(--app-text-muted)]">
                      注册证号：<span className="text-[var(--app-text)] font-mono">{targetConsumable.registrationNo}</span>
                    </div>
                    <div className="text-[var(--app-text-muted)]">
                      灭菌储存：<span className="text-[var(--app-text)]">{targetConsumable.sterilizationType} · {targetConsumable.storageRequirement}</span>
                    </div>
                    <div className="text-[var(--app-text-muted)]">
                      适配型号：
                      <span className="text-[var(--app-accent)] font-mono ml-1">
                        {targetConsumable.compatibleEquipmentModels.join(' · ')}
                      </span>
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}

          {activeTab === 'active_bindings' && (
            <div className="space-y-3.5">
              <div className="flex flex-wrap items-center justify-between gap-2.5 p-3 rounded-[14px] bg-[var(--app-surface-subtle)] border border-[var(--app-border)]">
                <div className="relative flex-1 min-w-[240px]">
                  <Search className="w-3.5 h-3.5 text-[var(--app-text-muted)] absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={e => setSearchQuery(e.target.value)}
                    placeholder="按设备名称、专耗、批号 LOT、DI 或患者姓名穿透检索..."
                    className="w-full h-8.5 pl-8.5 pr-3 text-xs bg-[var(--app-surface)] border border-[var(--app-border)] text-[var(--app-text)] rounded-[10px] focus:outline-none"
                  />
                </div>

                <div className="flex items-center gap-2">
                  <Filter className="w-3.5 h-3.5 text-[var(--app-text-muted)]" />
                  <select
                    value={statusFilter}
                    onChange={e => setStatusFilter(e.target.value)}
                    className="h-8.5 px-2.5 text-xs bg-[var(--app-surface)] border border-[var(--app-border)] text-[var(--app-text)] rounded-[10px] focus:outline-none"
                  >
                    <option value="all">全部挂靠状态</option>
                    <option value="in_use">在机运行中</option>
                    <option value="consumed">已消耗核销</option>
                    <option value="recalled">批次召回锁定</option>
                  </select>
                </div>
              </div>

              <div className="rounded-[14px] border border-[var(--app-border)] overflow-x-auto bg-[var(--app-surface)]">
                <table className="w-full text-left text-xs border-collapse">
                  <thead>
                    <tr className="bg-[var(--app-surface-subtle)] text-[var(--app-text-secondary)] border-b border-[var(--app-border)]">
                      <th className="py-2.5 px-3 font-semibold">绑定单号</th>
                      <th className="py-2.5 px-3 font-semibold">挂靠设备 / 型号</th>
                      <th className="py-2.5 px-3 font-semibold">在用科室</th>
                      <th className="py-2.5 px-3 font-semibold">专用耗材 / DI</th>
                      <th className="py-2.5 px-3 font-semibold">生产批号</th>
                      <th className="py-2.5 px-3 font-semibold">有效期至</th>
                      <th className="py-2.5 px-3 font-semibold">状态 / 病案号</th>
                      <th className="py-2.5 px-3 font-semibold text-right">操作</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--app-border-subtle)]">
                    {filteredBindings.map(b => (
                      <tr key={b.id} className="hover:bg-[var(--app-surface-hover)] transition-colors">
                        <td className="py-2.5 px-3 font-mono tabular-nums text-[var(--app-accent)] font-medium whitespace-nowrap">
                          {b.id}
                        </td>
                        <td className="py-2.5 px-3">
                          <div className="font-medium text-[var(--app-text)]">{b.equipmentName}</div>
                          <div className="text-[11px] text-[var(--app-text-muted)] font-mono">{b.equipmentModel}</div>
                        </td>
                        <td className="py-2.5 px-3 text-[var(--app-text-secondary)] whitespace-nowrap">
                          {b.department}
                        </td>
                        <td className="py-2.5 px-3">
                          <div className="text-[var(--app-text)] font-medium">{b.consumableName}</div>
                          <div className="text-[11px] text-[var(--app-text-muted)] font-mono">DI: {b.di}</div>
                        </td>
                        <td className="py-2.5 px-3 font-mono tabular-nums text-amber-700 dark:text-amber-300 font-semibold whitespace-nowrap">
                          {b.lotNumber}
                        </td>
                        <td className="py-2.5 px-3 font-mono tabular-nums text-[var(--app-text-secondary)] whitespace-nowrap">
                          {b.expirationDate}
                        </td>
                        <td className="py-2.5 px-3">
                          {b.status === 'in_use' && (
                            <span className="text-[11px] font-semibold text-[var(--app-accent)] whitespace-nowrap">
                              在机运行中
                            </span>
                          )}
                          {b.status === 'consumed' && (
                            <div>
                              <span className="text-[11px] font-semibold text-emerald-600 dark:text-emerald-400 whitespace-nowrap">
                                已核销消耗
                              </span>
                              <div className="text-[10.5px] text-[var(--app-text-muted)] font-mono mt-0.5">
                                {b.patientName} ({b.caseNo || b.patientId})
                              </div>
                            </div>
                          )}
                          {b.status === 'recalled' && (
                            <span className="text-[11px] font-semibold text-[#D70015] dark:text-[#FF6961] whitespace-nowrap">
                              已召回封存
                            </span>
                          )}
                        </td>
                        <td className="py-2.5 px-3 text-right whitespace-nowrap">
                          {b.status === 'in_use' ? (
                            <button
                              type="button"
                              onClick={() => {
                                setVerifyingBinding(b);
                                setPatientIdInput(b.patientId || '');
                                setPatientNameInput(b.patientName || '');
                                setCaseNoInput(b.caseNo || '');
                              }}
                              className="px-2.5 py-1 rounded-[8px] text-xs font-medium bg-[var(--app-accent-soft)] hover:bg-[var(--app-accent-border)] text-[var(--app-accent)] transition-colors cursor-pointer"
                            >
                              关联病案核销
                            </button>
                          ) : (
                            <span className="text-[11px] text-[var(--app-text-muted)]">已闭环</span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {activeTab === 'consumable_catalog' && (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3.5">
              {consumables.map(c => (
                <div key={c.id} className="rounded-[14px] bg-[var(--app-surface)] border border-[var(--app-border)] p-4 flex flex-col justify-between gap-3">
                  <div className="space-y-2">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="text-[11px] font-medium text-[var(--app-text-muted)]">{c.category}</div>
                        <h4 className="text-[13px] font-semibold text-[var(--app-text)] mt-0.5">{c.name}</h4>
                        <p className="text-[11px] text-[var(--app-text-muted)] font-mono">{c.spec}</p>
                      </div>
                      <span className="text-xs font-mono tabular-nums font-semibold text-[var(--app-accent)] shrink-0">
                        ¥{c.unitPrice}
                      </span>
                    </div>

                    <div className="space-y-1 text-[11px] text-[var(--app-text-muted)] border-t border-[var(--app-border-subtle)] pt-2 font-mono tabular-nums">
                      <div>DI: <span className="text-[var(--app-text)]">{c.diCode}</span></div>
                      <div>注册证: <span className="text-[var(--app-text)] font-sans">{c.registrationNo}</span></div>
                      <div>库存: <span className="text-emerald-600 dark:text-emerald-400 font-semibold">{c.stockCount} {c.unit}</span> (预警 {c.warningThreshold})</div>
                    </div>

                    <div className="text-[11px] text-[var(--app-text-muted)] border-t border-[var(--app-border-subtle)] pt-2">
                      <span className="font-medium text-[var(--app-text-secondary)]">适配机型：</span>
                      <span className="font-mono">{c.compatibleEquipmentModels.join(' · ')}</span>
                    </div>
                  </div>

                  <div className="pt-2 flex items-center justify-between border-t border-[var(--app-border-subtle)]">
                    <span className="text-[11px] text-[var(--app-text-muted)]">{c.brand}</span>
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedConsumableId(c.id);
                        setActiveTab('scan_mount');
                      }}
                      className="text-xs font-medium text-[var(--app-accent)] hover:underline inline-flex items-center gap-1 cursor-pointer"
                    >
                      <span>挂靠上机</span>
                      <ArrowRight className="w-3 h-3" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* 底部操作栏 */}
        <div className="apple-modal-footer justify-end text-xs">
          <button
            type="button"
            onClick={onClose}
            className="h-8 px-3.5 rounded-[10px] text-xs font-medium bg-[var(--app-surface)] hover:bg-[var(--app-surface-hover)] text-[var(--app-text)] border border-[var(--app-border)] transition-colors cursor-pointer"
          >
            关闭
          </button>
        </div>

        {/* 临床核销病案关联子悬浮窗 (Tier S: 520px) */}
        {verifyingBinding && (
          <div
            className="apple-modal-backdrop z-60"
            onClick={() => setVerifyingBinding(null)}
          >
            <div
              className="apple-modal-panel apple-modal-sm"
              onClick={e => e.stopPropagation()}
            >
              <div className="apple-modal-header">
                <h3 className="text-sm font-semibold text-[var(--app-text)] flex items-center gap-2">
                  <FileText className="w-4 h-4 text-[var(--app-accent)]" />
                  <span>专机耗材临床消耗核销</span>
                </h3>
                <button
                  type="button"
                  onClick={() => setVerifyingBinding(null)}
                  className="apple-close-btn"
                  aria-label="关闭核销窗口"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="p-5 space-y-4">
                <div className="text-xs text-[var(--app-text-secondary)] space-y-1 bg-[var(--app-surface-subtle)] p-3 rounded-[12px] border border-[var(--app-border)] font-mono">
                  <div>设备：<span className="text-[var(--app-text)] font-sans font-medium">{verifyingBinding.equipmentName}</span></div>
                  <div>耗材：<span className="text-[var(--app-accent)] font-sans font-medium">{verifyingBinding.consumableName}</span></div>
                  <div>批号 LOT：<span className="text-amber-700 dark:text-amber-300 font-semibold">{verifyingBinding.lotNumber}</span></div>
                </div>

                <div className="space-y-3 text-xs">
                  <div>
                    <label className="block text-[var(--app-text-secondary)] font-medium mb-1">患者住院号 / 门诊号 *</label>
                    <input
                      type="text"
                      value={patientIdInput}
                      onChange={e => setPatientIdInput(e.target.value)}
                      placeholder="如: ZY202610992"
                      className="w-full h-9 px-3 bg-[var(--app-surface)] border border-[var(--app-border)] text-[var(--app-text)] rounded-[10px] font-mono focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-[var(--app-text-secondary)] font-medium mb-1">患者姓名 (支持脱敏) *</label>
                    <input
                      type="text"
                      value={patientNameInput}
                      onChange={e => setPatientNameInput(e.target.value)}
                      placeholder="如: 王*平"
                      className="w-full h-9 px-3 bg-[var(--app-surface)] border border-[var(--app-border)] text-[var(--app-text)] rounded-[10px] focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-[var(--app-text-secondary)] font-medium mb-1">电子病案单号 / 手术记录号</label>
                    <input
                      type="text"
                      value={caseNoInput}
                      onChange={e => setCaseNoInput(e.target.value)}
                      placeholder="如: EMR-2026-8812"
                      className="w-full h-9 px-3 bg-[var(--app-surface)] border border-[var(--app-border)] text-[var(--app-text)] rounded-[10px] font-mono focus:outline-none"
                    />
                  </div>
                </div>
              </div>

              <div className="apple-modal-footer justify-end">
                <button
                  type="button"
                  onClick={() => setVerifyingBinding(null)}
                  className="h-8.5 px-3.5 rounded-[10px] text-xs font-medium bg-[var(--app-surface)] hover:bg-[var(--app-surface-hover)] text-[var(--app-text-secondary)] border border-[var(--app-border)] cursor-pointer"
                >
                  取消
                </button>
                <button
                  type="button"
                  onClick={handleSavePatientConsumption}
                  className="h-8.5 px-4 rounded-[10px] text-xs font-semibold bg-emerald-600 hover:bg-emerald-500 text-white cursor-pointer"
                >
                  确认核销并归档
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
