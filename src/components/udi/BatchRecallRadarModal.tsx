import React, { useState, useMemo, useEffect } from 'react';
import {
  AlertTriangle,
  ShieldAlert,
  Search,
  CheckCircle2,
  X,
  Lock,
  Radio,
  AlertCircle
} from 'lucide-react';
import { BatchRecallAlert, HostConsumableBindingRecord } from '../../types/udiTypes';
import { INITIAL_BATCH_RECALL_ALERTS, INITIAL_HOST_CONSUMABLE_BINDINGS } from '../../utils/udiData';
import { MedicalEquipment } from '../../types';

interface BatchRecallRadarModalProps {
  isOpen: boolean;
  onClose: () => void;
  equipments: MedicalEquipment[];
  initialLotNumber?: string;
  onLockEquipment?: (equipmentId: string, reason: string) => void;
}

export const BatchRecallRadarModal: React.FC<BatchRecallRadarModalProps> = ({
  isOpen,
  onClose,
  initialLotNumber = '',
  onLockEquipment
}) => {
  const [alerts] = useState<BatchRecallAlert[]>(INITIAL_BATCH_RECALL_ALERTS);
  const [activeAlertId, setActiveAlertId] = useState<string>(alerts[0]?.id || '');
  const [searchLotInput, setSearchLotInput] = useState<string>(initialLotNumber);
  const [isSearching, setIsSearching] = useState(false);
  const [toastMessage, setToastMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [allBindings, setAllBindings] = useState<HostConsumableBindingRecord[]>(INITIAL_HOST_CONSUMABLE_BINDINGS);

  useEffect(() => {
    setSearchLotInput(initialLotNumber);
  }, [initialLotNumber]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  const showToast = (type: 'success' | 'error', text: string) => {
    setToastMessage({ type, text });
    setTimeout(() => setToastMessage(null), 3500);
  };

  const selectedAlert = useMemo(() => {
    return alerts.find(a => a.id === activeAlertId) || alerts[0];
  }, [alerts, activeAlertId]);

  const penetrationResult = useMemo(() => {
    const lotToSearch = (searchLotInput || selectedAlert?.targetLotNumber || '').trim();
    if (!lotToSearch) {
      return {
        lot: '',
        activeInUse: [],
        consumed: [],
        affectedEquipmentCount: 0,
        departments: []
      };
    }

    const matchedBindings = allBindings.filter(b =>
      b.lotNumber.toLowerCase().includes(lotToSearch.toLowerCase())
    );

    const activeInUse = matchedBindings.filter(b => b.status === 'in_use' || b.status === 'recalled');
    const consumed = matchedBindings.filter(b => b.status === 'consumed');
    const depts = Array.from(new Set(matchedBindings.map(b => b.department)));

    return {
      lot: lotToSearch,
      activeInUse,
      consumed,
      affectedEquipmentCount: activeInUse.length,
      departments: depts
    };
  }, [searchLotInput, selectedAlert, allBindings]);

  if (!isOpen) return null;

  const handleTriggerPenetrationSearch = () => {
    setIsSearching(true);
    setTimeout(() => {
      setIsSearching(false);
      showToast('success', `全院穿透排查完成：已检出批号 [${searchLotInput || selectedAlert?.targetLotNumber}] 关联记录。`);
    }, 350);
  };

  const handleLockAllInUse = () => {
    const inUseItems = penetrationResult.activeInUse;
    if (inUseItems.length === 0) {
      showToast('error', '当前全院未发现运行中的涉险主机，无需锁定。');
      return;
    }

    setAllBindings(prev => prev.map(b => {
      if (inUseItems.some(item => item.id === b.id)) {
        return {
          ...b,
          status: 'recalled',
          recallFlag: true,
          recallDate: new Date().toISOString().replace('T', ' ').slice(0, 19),
          recallActionNote: `依据 ${selectedAlert?.recallNoticeNo || '药监紧急通告'}，启动设备与耗材物理锁定`
        };
      }
      return b;
    }));

    inUseItems.forEach(item => {
      if (onLockEquipment) {
        onLockEquipment(item.equipmentId, `【药监召回阻断】涉嫌批号 ${item.lotNumber} 专耗排查`);
      }
    });

    showToast('success', `已阻断并物理锁定 ${inUseItems.length} 台涉险在机设备，紧急停机令已推送科室。`);
  };

  return (
    <div
      className="apple-modal-backdrop"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="国家药监局 UDI 批次不良召回排查雷达"
    >
      <div
        className="apple-modal-panel apple-modal-lg"
        onClick={e => e.stopPropagation()}
      >
        {/* 顶部标题栏 */}
        <div className="apple-modal-header">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-[11px] bg-[#FF3B30]/[0.10] border border-[#FF3B30]/25 text-[#D70015] dark:text-[#FF6961] flex items-center justify-center shrink-0">
              <ShieldAlert className="w-4.5 h-4.5" strokeWidth={2} />
            </div>
            <div className="min-w-0">
              <h2 className="text-[0.95rem] font-semibold text-[var(--app-text)] tracking-[-0.015em] truncate">
                UDI 批次召回排查雷达
              </h2>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="apple-close-btn"
            title="关闭 (ESC)"
            aria-label="关闭召回雷达"
          >
            <X className="w-4 h-4" />
          </button>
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

        {/* 主体内容 */}
        <div className="flex-1 min-h-0 overflow-y-auto p-5 space-y-5 custom-scrollbar">
          {/* 批号输入检索与官方召回库快选 */}
          <div className="grid grid-cols-1 md:grid-cols-12 gap-4">
            <div className="md:col-span-7 rounded-[14px] bg-[var(--app-surface)] border border-[var(--app-border)] p-4 space-y-3">
              <label className="block text-xs font-semibold text-[var(--app-text)]">
                输入或扫描待排查 UDI 生产批号 (LOT Number)
              </label>
              <div className="flex items-center gap-2">
                <div className="relative flex-1">
                  <Search className="w-3.5 h-3.5 text-[var(--app-text-muted)] absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={searchLotInput}
                    onChange={e => setSearchLotInput(e.target.value)}
                    placeholder="如: LOT202607A 或 LOT202608B..."
                    className="w-full h-9 pl-8.5 pr-3 text-xs font-mono bg-[var(--app-surface-subtle)] border border-[var(--app-border)] text-[var(--app-text)] rounded-[10px] focus:outline-none"
                  />
                </div>
                <button
                  type="button"
                  onClick={handleTriggerPenetrationSearch}
                  disabled={isSearching}
                  className="h-9 px-4 rounded-[10px] text-xs font-semibold bg-[#FF3B30] hover:bg-[#E02D23] text-white transition-colors cursor-pointer inline-flex items-center gap-1.5 whitespace-nowrap"
                >
                  <Radio className={`w-3.5 h-3.5 ${isSearching ? 'animate-spin' : ''}`} />
                  <span>穿透排查</span>
                </button>
              </div>
            </div>

            <div className="md:col-span-5 rounded-[14px] bg-[var(--app-surface-subtle)] border border-[var(--app-border)] p-4 space-y-2">
              <div className="text-xs font-semibold text-[var(--app-text)] flex items-center justify-between">
                <span>官方召回公告列表</span>
                <span className="text-[10.5px] font-mono text-[var(--app-text-muted)]">NMPA 同步</span>
              </div>
              <div className="space-y-1.5">
                {alerts.map(a => {
                  const isActive = activeAlertId === a.id;
                  return (
                    <button
                      key={a.id}
                      type="button"
                      onClick={() => {
                        setActiveAlertId(a.id);
                        setSearchLotInput(a.targetLotNumber);
                      }}
                      className={`w-full text-left p-2.5 rounded-[10px] border text-xs cursor-pointer transition-all ${
                        isActive
                          ? 'bg-[#FF3B30]/[0.08] border-[#FF3B30]/35 text-[var(--app-text)]'
                          : 'bg-[var(--app-surface)] border-[var(--app-border-subtle)] text-[var(--app-text-secondary)] hover:border-[var(--app-border-strong)]'
                      }`}
                    >
                      <div className="flex items-center justify-between font-mono tabular-nums text-[11px]">
                        <span className="font-semibold text-[#D70015] dark:text-[#FF6961]">{a.targetLotNumber}</span>
                        <span className="text-[10.5px] text-[var(--app-text-muted)]">{a.publishDate}</span>
                      </div>
                      <div className="truncate text-[var(--app-text)] font-medium mt-0.5">{a.consumableName}</div>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {/* 召回公文详情 */}
          {selectedAlert && (
            <div className="rounded-[14px] bg-[var(--app-surface)] border border-[var(--app-border)] p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-[var(--app-border-subtle)]">
                <div className="flex items-center gap-2 text-xs">
                  <span className="font-semibold text-[#D70015] dark:text-[#FF6961]">{selectedAlert.severity}</span>
                  <span className="text-[var(--app-text-muted)]">·</span>
                  <span className="font-mono text-[var(--app-text-secondary)]">文号 {selectedAlert.recallNoticeNo}</span>
                </div>
                <div className="text-xs text-[var(--app-text-muted)]">
                  发布来源：<span className="text-[var(--app-text)] font-medium">{selectedAlert.alertSource}</span>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5 text-xs">
                <div className="rounded-[10px] bg-[var(--app-surface-subtle)] p-2.5 border border-[var(--app-border-subtle)]">
                  <span className="text-[var(--app-text-muted)] block text-[11px]">召回目标品类</span>
                  <span className="text-[var(--app-text)] font-medium mt-0.5 block">{selectedAlert.consumableName}</span>
                </div>
                <div className="rounded-[10px] bg-[var(--app-surface-subtle)] p-2.5 border border-[var(--app-border-subtle)]">
                  <span className="text-[var(--app-text-muted)] block text-[11px]">生产企业</span>
                  <span className="text-[var(--app-text)] font-medium mt-0.5 block">{selectedAlert.manufacturer}</span>
                </div>
                <div className="rounded-[10px] bg-[var(--app-surface-subtle)] p-2.5 border border-[var(--app-border-subtle)]">
                  <span className="text-[var(--app-text-muted)] block text-[11px]">目标 DI 编码</span>
                  <span className="text-[var(--app-accent)] font-mono font-semibold mt-0.5 block">{selectedAlert.targetDi}</span>
                </div>
              </div>

              <div className="rounded-[12px] bg-[#FF3B30]/[0.05] border border-[#FF3B30]/18 p-3 text-xs space-y-1.5">
                <div className="font-semibold text-[#D70015] dark:text-[#FF6961] flex items-center gap-1.5">
                  <AlertCircle className="w-3.5 h-3.5" />
                  <span>召回原因与处置指引</span>
                </div>
                <p className="text-[var(--app-text-secondary)] leading-relaxed">{selectedAlert.recallReason}</p>
                <div className="pt-1.5 border-t border-[#FF3B30]/12 text-[var(--app-text-secondary)]">
                  <span className="text-amber-700 dark:text-amber-300 font-semibold">处置要求：</span>
                  {selectedAlert.actionRequired}
                </div>
              </div>
            </div>
          )}

          {/* 穿透统计与锁定操作 */}
          <div className="space-y-3.5">
            <div className="flex flex-wrap items-center justify-between gap-4 p-4 rounded-[14px] bg-[var(--app-surface-subtle)] border border-[var(--app-border)]">
              <div className="flex items-center gap-6">
                <div>
                  <span className="text-[11px] text-[var(--app-text-muted)] block">在机挂靠（需阻断）</span>
                  <span className={`text-xl font-bold font-mono tabular-nums ${
                    penetrationResult.activeInUse.length > 0 ? 'text-[#D70015] dark:text-[#FF6961]' : 'text-emerald-600 dark:text-emerald-400'
                  }`}>
                    {penetrationResult.activeInUse.length} 台
                  </span>
                </div>
                <div className="h-8 w-px bg-[var(--app-border)]" />
                <div>
                  <span className="text-[11px] text-[var(--app-text-muted)] block">波及临床科室</span>
                  <span className="text-xl font-bold font-mono tabular-nums text-[var(--app-text)]">
                    {penetrationResult.departments.length} 个
                  </span>
                </div>
                <div className="h-8 w-px bg-[var(--app-border)]" />
                <div>
                  <span className="text-[11px] text-[var(--app-text-muted)] block">病案历史消耗</span>
                  <span className="text-xl font-bold font-mono tabular-nums text-[var(--app-text-secondary)]">
                    {penetrationResult.consumed.length} 例
                  </span>
                </div>
              </div>

              <button
                type="button"
                onClick={handleLockAllInUse}
                disabled={penetrationResult.activeInUse.length === 0}
                className="h-9 px-4 rounded-[10px] text-xs font-semibold bg-[#FF3B30] hover:bg-[#E02D23] disabled:opacity-40 text-white transition-colors cursor-pointer disabled:cursor-not-allowed inline-flex items-center gap-1.5"
              >
                <Lock className="w-3.5 h-3.5" />
                <span>一键下发停用令并锁定在机设备</span>
              </button>
            </div>

            {/* 穿透明细清单 */}
            <div className="rounded-[14px] border border-[var(--app-border)] overflow-hidden bg-[var(--app-surface)]">
              <div className="px-4 py-2.5 bg-[var(--app-surface-subtle)] border-b border-[var(--app-border)] text-xs font-semibold text-[var(--app-text)] flex items-center justify-between">
                <span>穿透结果明细（批号：{penetrationResult.lot || '未选择'}）</span>
                <span className="text-[11px] text-[var(--app-text-muted)] font-mono tabular-nums">
                  共检出 {penetrationResult.activeInUse.length + penetrationResult.consumed.length} 条记录
                </span>
              </div>

              {penetrationResult.activeInUse.length === 0 && penetrationResult.consumed.length === 0 ? (
                <div className="p-8 text-center text-[var(--app-text-muted)] text-xs">
                  <CheckCircle2 className="w-7 h-7 text-emerald-600 dark:text-emerald-400 mx-auto mb-2" />
                  当前全院未检索到批次号 [{penetrationResult.lot}] 的在机挂靠或消耗记录，状态安全。
                </div>
              ) : (
                <div className="divide-y divide-[var(--app-border-subtle)] text-xs">
                  {penetrationResult.activeInUse.map(item => (
                    <div key={item.id} className="p-3.5 flex flex-wrap items-center justify-between gap-3 hover:bg-[var(--app-surface-hover)] transition-colors">
                      <div className="space-y-1">
                        <div className="flex items-center gap-2">
                          <span className={`text-[11px] font-semibold ${
                            item.status === 'recalled' ? 'text-[#D70015] dark:text-[#FF6961]' : 'text-amber-600 dark:text-amber-400'
                          }`}>
                            {item.status === 'recalled' ? '已物理锁定' : '在机急需停机'}
                          </span>
                          <span className="text-[var(--app-text-muted)]">·</span>
                          <span className="font-semibold text-[var(--app-text)]">{item.equipmentName}</span>
                          <span className="text-[var(--app-text-muted)] font-mono">({item.equipmentModel})</span>
                        </div>
                        <div className="text-[11px] text-[var(--app-text-muted)] flex flex-wrap items-center gap-3 font-mono tabular-nums">
                          <span className="font-sans">科室：<strong className="text-[var(--app-text)] font-medium">{item.department}</strong></span>
                          <span className="font-sans">专耗：{item.consumableName}</span>
                          <span>批号：<strong className="text-[#D70015] dark:text-[#FF6961]">{item.lotNumber}</strong></span>
                        </div>
                      </div>

                      <div className="flex items-center gap-2.5">
                        <span className="text-[11px] text-[var(--app-text-muted)] font-mono tabular-nums">{item.bindingTime}</span>
                        {item.status !== 'recalled' && (
                          <button
                            type="button"
                            onClick={() => {
                              setAllBindings(prev => prev.map(b => b.id === item.id ? { ...b, status: 'recalled' } : b));
                              if (onLockEquipment) {
                                onLockEquipment(item.equipmentId, `【药监单机紧急召回】批号 ${item.lotNumber}`);
                              }
                              showToast('success', `已单台锁定设备【${item.equipmentName}】。`);
                            }}
                            className="px-3 py-1.5 rounded-[8px] text-xs font-medium bg-[#FF3B30]/[0.10] hover:bg-[#FF3B30]/[0.18] text-[#D70015] dark:text-[#FF6961] border border-[#FF3B30]/25 transition-colors cursor-pointer"
                          >
                            立即锁定停机
                          </button>
                        )}
                      </div>
                    </div>
                  ))}

                  {penetrationResult.consumed.map(item => (
                    <div key={item.id} className="p-3.5 flex flex-wrap items-center justify-between gap-3 bg-[var(--app-surface-subtle)]/40">
                      <div className="space-y-1">
                        <div className="flex items-center gap-2">
                          <span className="text-[11px] font-medium text-[var(--app-text-muted)]">病案已核销</span>
                          <span className="text-[var(--app-text-muted)]">·</span>
                          <span className="text-[var(--app-text)] font-medium">{item.consumableName}</span>
                          <span className="text-[var(--app-text-muted)] font-mono">[{item.lotNumber}]</span>
                        </div>
                        <div className="text-[11px] text-[var(--app-text-muted)] font-mono tabular-nums">
                          患者：<strong className="text-[var(--app-text)] font-sans font-medium">{item.patientName}</strong> (住院号 {item.patientId}) · 病案号 {item.caseNo}
                        </div>
                      </div>
                      <div className="text-[11px] text-[var(--app-text-muted)] font-mono tabular-nums">
                        消耗时间 {item.consumedTime}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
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
      </div>
    </div>
  );
};
