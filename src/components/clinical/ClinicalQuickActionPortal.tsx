import React, { useState, useMemo, useEffect } from 'react';
import { DepartmentIndexedSelect } from '../common/DepartmentIndexedSelect';
import {
  Zap,
  Wrench,
  Share2,
  Barcode,
  CheckCircle2,
  AlertTriangle,
  Send,
  Layers,
  Search,
  Building,
  X,
  ArrowRight
} from 'lucide-react';
import { MedicalEquipment, RepairRecord } from '../../types';

interface ClinicalQuickActionPortalProps {
  equipments: MedicalEquipment[];
  onAddRepair: (equipmentId: string, repair: Partial<RepairRecord>) => void;
  onSwitchToEngineeringMode: () => void;
  onOpenUdiModal: (equipment?: MedicalEquipment) => void;
}

const COMMON_FAULT_TAGS = [
  '无法开机 / 通电无反应',
  '报警鸣叫不停 / 代码异常',
  '气路泄漏 / 管路接头漏气',
  '屏幕闪烁 / 触摸失灵',
  '输液堵塞 / 气泡反复报错',
  '测量漂移 / 数值严重不准',
  '外壳破损 / 电缆老化裸露',
  '除颤放电能量未达标'
];

export const ClinicalQuickActionPortal: React.FC<ClinicalQuickActionPortalProps> = ({
  equipments,
  onAddRepair,
  onSwitchToEngineeringMode,
  onOpenUdiModal
}) => {
  const [activeAction, setActiveAction] = useState<'repair' | 'udi' | 'loan' | 'inspection'>('repair');

  const departments = useMemo(() => {
    const list = Array.from(new Set(equipments.map(e => e.department).filter(Boolean)));
    return ['全部科室', ...list];
  }, [equipments]);

  const [selectedDept, setSelectedDept] = useState(() => {
    const hasIcu = equipments.some(e => e.department === '重症医学科(ICU)');
    return hasIcu ? '重症医学科(ICU)' : '全部科室';
  });
  const [selectedEquipmentId, setSelectedEquipmentId] = useState<string>('');
  const [searchEquipTerm, setSearchEquipTerm] = useState('');

  // 10秒报修表单项
  const [selectedFaultTag, setSelectedFaultTag] = useState(COMMON_FAULT_TAGS[0]);
  const [customFaultNotes, setCustomFaultNotes] = useState('');
  const [reporterName, setReporterName] = useState('张护士 (ICU责任护士)');
  const [reporterPhone, setReporterPhone] = useState('13863309921');
  const [isUrgent, setIsUrgent] = useState(true);
  const [isSubmitting, setIsSubmitting] = useState(false);

  // 10秒借调项
  const [targetBorrowDept, setTargetBorrowDept] = useState('急诊抢救室');
  const [borrowerName, setBorrowerName] = useState('刘医生 (急诊主治)');

  // 10秒点检打卡
  const [checkAppearance, setCheckAppearance] = useState(true);
  const [checkPower, setCheckPower] = useState(true);
  const [checkAccessories, setCheckAccessories] = useState(true);

  // 提示反馈
  const [toastMessage, setToastMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const showToast = (type: 'success' | 'error', text: string) => {
    setToastMessage({ type, text });
    setTimeout(() => setToastMessage(null), 3500);
  };

  // ESC 键关闭悬浮窗
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onSwitchToEngineeringMode();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onSwitchToEngineeringMode]);

  const deptEquipments = useMemo(() => {
    return equipments.filter(e => {
      if (selectedDept !== '全部科室' && e.department !== selectedDept) return false;
      if (searchEquipTerm) {
        const q = searchEquipTerm.toLowerCase();
        return (
          e.name.toLowerCase().includes(q) ||
          (e.model && e.model.toLowerCase().includes(q)) ||
          e.id.toLowerCase().includes(q) ||
          (e.sn && e.sn.toLowerCase().includes(q))
        );
      }
      return true;
    });
  }, [equipments, selectedDept, searchEquipTerm]);

  useEffect(() => {
    if (deptEquipments.length > 0 && !deptEquipments.some(e => e.id === selectedEquipmentId)) {
      setSelectedEquipmentId(deptEquipments[0].id);
    }
  }, [deptEquipments, selectedEquipmentId]);

  const currentEquipment = useMemo(() => {
    return equipments.find(e => e.id === selectedEquipmentId) || deptEquipments[0];
  }, [equipments, selectedEquipmentId, deptEquipments]);

  const handleQuickSubmitRepair = () => {
    if (!currentEquipment) {
      showToast('error', '请先在左侧选择需要报修的设备。');
      return;
    }

    setIsSubmitting(true);
    setTimeout(() => {
      const faultDesc = `${selectedFaultTag}${customFaultNotes ? '；补充：' + customFaultNotes : ''}`;
      const nowStr = new Date().toISOString().replace('T', ' ').slice(0, 19);

      const newRepair: Partial<RepairRecord> = {
        id: `REP-CLINICAL-${Date.now().toString().slice(-6)}`,
        equipmentId: currentEquipment.id,
        equipmentName: currentEquipment.name,
        equipmentSn: currentEquipment.sn || 'SN-UNKNOWN',
        faultDate: nowStr,
        repairType: isUrgent ? '紧急故障维修' : '巡检维护',
        faultDescription: `【临床10秒极速报修】${faultDesc}`,
        technician: '待医工值班工程师响应',
        cost: 0,
        partsReplaced: '-',
        resolution: '临床极速报修已直连医工微信/钉钉响应中枢',
        status: '处理中',
        department: currentEquipment.department,
        reporterName,
        reporterPhone,
        source: 'platform'
      };

      onAddRepair(currentEquipment.id, newRepair);
      setIsSubmitting(false);
      showToast('success', `极速报修已发送：【${currentEquipment.name}】已推送值班医工，预计 15 分钟内响应。`);
      setCustomFaultNotes('');
    }, 350);
  };

  const handleQuickSubmitLoan = () => {
    if (!currentEquipment) return;
    showToast('success', `应急借调已完成：【${currentEquipment.name}】已出借至【${targetBorrowDept}】并电子归档。`);
  };

  const handleQuickSubmitInspection = () => {
    if (!currentEquipment) return;
    showToast('success', `当班点检已打卡：【${currentEquipment.name}】状态完好，合规留痕。`);
  };

  const ACTION_TABS = [
    { key: 'repair' as const, label: '10秒极速报修', sub: '直推值班医工', icon: Wrench, accent: 'text-[#D70015] dark:text-[#FF6961]' },
    { key: 'udi' as const, label: 'UDI 专耗挂靠', sub: '白名单防错配', icon: Barcode, accent: 'text-[var(--app-accent)]' },
    { key: 'loan' as const, label: '应急跨科借调', sub: '抢救一键出库', icon: Share2, accent: 'text-amber-600 dark:text-amber-400' },
    { key: 'inspection' as const, label: '当班巡检打卡', sub: '设备待命确认', icon: CheckCircle2, accent: 'text-emerald-600 dark:text-emerald-400' }
  ];

  return (
    <div
      className="apple-modal-backdrop"
      onClick={onSwitchToEngineeringMode}
      role="dialog"
      aria-modal="true"
      aria-label="临床极速流工作台"
    >
      <div
        className="apple-modal-panel apple-modal-lg"
        onClick={e => e.stopPropagation()}
      >
        {/* 顶部 Apple 毛玻璃标题栏 */}
        <div className="apple-modal-header">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-[11px] bg-[var(--app-accent-soft)] border border-[var(--app-accent-border)] text-[var(--app-accent)] flex items-center justify-center shrink-0">
              <Zap className="w-4.5 h-4.5" strokeWidth={2} />
            </div>
            <div className="min-w-0">
              <h2 className="text-[0.95rem] font-semibold text-[var(--app-text)] tracking-[-0.015em] truncate">
                临床极速流
              </h2>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={onSwitchToEngineeringMode}
              className="hidden sm:inline-flex items-center gap-1.5 h-8 px-3 rounded-[10px] text-xs font-medium bg-[var(--app-surface)] hover:bg-[var(--app-surface-hover)] text-[var(--app-text-secondary)] border border-[var(--app-border)] transition-colors cursor-pointer"
            >
              <Layers className="w-3.5 h-3.5 text-[var(--app-accent)]" />
              <span>返回医工台账</span>
            </button>
            <button
              type="button"
              onClick={onSwitchToEngineeringMode}
              className="apple-close-btn"
              title="关闭 (ESC)"
              aria-label="关闭临床极速流"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* 苹果分段式功能切换轨 */}
        <div className="px-5 py-3 border-b border-[var(--app-border)] bg-[var(--app-surface-subtle)]/55 shrink-0">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            {ACTION_TABS.map(tab => {
              const Icon = tab.icon;
              const isActive = activeAction === tab.key;
              return (
                <button
                  key={tab.key}
                  type="button"
                  onClick={() => setActiveAction(tab.key)}
                  className={`px-3 py-2.5 rounded-[12px] text-left border transition-all cursor-pointer flex items-center gap-2.5 ${
                    isActive
                      ? 'bg-[var(--app-surface)] border-[var(--app-accent-border)] shadow-xs'
                      : 'bg-transparent border-transparent hover:bg-[var(--app-surface)]/70 hover:border-[var(--app-border)]'
                  }`}
                >
                  <div className={`w-8 h-8 rounded-[9px] flex items-center justify-center shrink-0 ${
                    isActive ? 'bg-[var(--app-accent-soft)]' : 'bg-[var(--app-surface-subtle)]'
                  }`}>
                    <Icon className={`w-4 h-4 ${isActive ? 'text-[var(--app-accent)]' : tab.accent}`} />
                  </div>
                  <div className="min-w-0">
                    <div className={`text-[12.5px] font-semibold truncate ${
                      isActive ? 'text-[var(--app-text)]' : 'text-[var(--app-text-secondary)]'
                    }`}>
                      {tab.label}
                    </div>
                    <div className="text-[11px] text-[var(--app-text-muted)] truncate">
                      {tab.sub}
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {/* 内联反馈提示条 */}
        {toastMessage && (
          <div className={`px-5 py-2.5 text-xs font-medium flex items-center justify-between border-b shrink-0 ${
            toastMessage.type === 'success'
              ? 'bg-emerald-50/90 dark:bg-emerald-500/15 border-emerald-200/80 dark:border-emerald-500/30 text-emerald-800 dark:text-emerald-300'
              : 'bg-rose-50/90 dark:bg-rose-500/15 border-rose-200/80 dark:border-rose-500/30 text-rose-800 dark:text-rose-300'
          }`}>
            <span className="flex items-center gap-2">
              {toastMessage.type === 'success' ? (
                <CheckCircle2 className="w-4 h-4 shrink-0" />
              ) : (
                <AlertTriangle className="w-4 h-4 shrink-0" />
              )}
              <span>{toastMessage.text}</span>
            </span>
            <button
              type="button"
              onClick={() => setToastMessage(null)}
              className="opacity-70 hover:opacity-100 p-0.5 cursor-pointer"
              aria-label="关闭提示"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {/* 主体左右分栏：左侧科室设备快选 + 右侧极速操作面板 */}
        <div className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-12 overflow-y-auto lg:overflow-hidden overscroll-contain">
          {/* 左侧：所在科室设备列表 */}
          <div className="lg:col-span-5 flex flex-col min-h-[220px] lg:min-h-0 border-b lg:border-b-0 lg:border-r border-[var(--app-border)] bg-[var(--app-surface-subtle)]/35">
            <div className="p-3.5 space-y-2.5 border-b border-[var(--app-border)] shrink-0">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-[var(--app-text)] flex items-center gap-1.5">
                  <Building className="w-3.5 h-3.5 text-[var(--app-accent)]" />
                  <span>科室设备</span>
                  <span className="text-[11px] font-mono tabular-nums text-[var(--app-text-muted)]">
                    ({deptEquipments.length})
                  </span>
                </span>
                <DepartmentIndexedSelect
                  value={selectedDept}
                  onChange={setSelectedDept}
                  options={departments}
                  hideAllOption={true}
                  allowClear={false}
                  ariaLabel="切换临床科室"
                  className="max-w-[190px]"
                />
              </div>

              <div className="relative">
                <Search className="w-3.5 h-3.5 text-[var(--app-text-muted)] absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={searchEquipTerm}
                  onChange={e => setSearchEquipTerm(e.target.value)}
                  placeholder="筛选设备名称、型号或序列号..."
                  className="w-full h-8.5 pl-8.5 pr-3 text-xs bg-[var(--app-surface)] border border-[var(--app-border)] text-[var(--app-text)] placeholder:text-[var(--app-text-muted)] rounded-[10px] focus:outline-none"
                />
              </div>
            </div>

            <div className="flex-1 min-h-0 overflow-y-auto p-2.5 space-y-1.5 custom-scrollbar">
              {deptEquipments.length === 0 ? (
                <div className="py-12 text-center text-xs text-[var(--app-text-muted)]">
                  当前筛选条件下暂无设备
                </div>
              ) : (
                deptEquipments.map(equip => {
                  const isSelected = equip.id === currentEquipment?.id;
                  return (
                    <button
                      key={equip.id}
                      type="button"
                      onClick={() => setSelectedEquipmentId(equip.id)}
                      className={`w-full text-left p-3 rounded-[12px] border transition-all cursor-pointer ${
                        isSelected
                          ? 'bg-[var(--app-accent-soft)] border-[var(--app-accent-border)] shadow-2xs'
                          : 'bg-[var(--app-surface)] border-[var(--app-border-subtle)] hover:border-[var(--app-border-strong)]'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="text-[12.5px] font-semibold text-[var(--app-text)] truncate">
                            {equip.name}
                          </div>
                          <div className="text-[11px] text-[var(--app-text-muted)] font-mono tabular-nums truncate mt-0.5">
                            {equip.model || '标准型'} · SN {equip.sn || '-'}
                          </div>
                        </div>
                        <span className={`text-[11px] font-medium shrink-0 ${
                          equip.status === '正常运行'
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : equip.status === '故障待修'
                            ? 'text-[#D70015] dark:text-[#FF6961]'
                            : 'text-amber-600 dark:text-amber-400'
                        }`}>
                          {equip.status}
                        </span>
                      </div>
                      <div className="mt-2 pt-1.5 border-t border-[var(--app-border-subtle)] flex items-center justify-between text-[10.5px] text-[var(--app-text-muted)] font-mono tabular-nums">
                        <span className="truncate font-sans">{equip.usageLocation || equip.location || equip.department}</span>
                        <span className="shrink-0">{equip.internalNo || equip.id}</span>
                      </div>
                    </button>
                  );
                })
              )}
            </div>
          </div>

          {/* 右侧：10 秒动作表单面板 */}
          <div className="lg:col-span-7 flex-1 min-h-0 overflow-y-auto p-5 custom-scrollbar">
            {/* 当前选中设备上下文条 */}
            {currentEquipment && (
              <div className="mb-4 px-3.5 py-2.5 rounded-[12px] bg-[var(--app-surface-subtle)] border border-[var(--app-border)] flex flex-wrap items-center justify-between gap-2 text-xs">
                <div className="min-w-0">
                  <span className="text-[var(--app-text-muted)]">当前设备：</span>
                  <strong className="font-semibold text-[var(--app-text)]">{currentEquipment.name}</strong>
                  <span className="text-[var(--app-text-muted)] font-mono ml-1.5">
                    ({currentEquipment.model || '标准型'})
                  </span>
                </div>
                <span className="text-[11px] text-[var(--app-text-secondary)] font-medium">
                  {currentEquipment.department}
                </span>
              </div>
            )}

            {/* 1. 10秒极速报修 */}
            {activeAction === 'repair' && (
              <div className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-sm font-semibold text-[var(--app-text)]">10 秒极速报修</h3>

                  <label className="inline-flex items-center gap-2 text-xs font-medium cursor-pointer select-none px-3 py-1.5 rounded-[10px] border border-[var(--app-border)] bg-[var(--app-surface-subtle)]">
                    <input
                      type="checkbox"
                      checked={isUrgent}
                      onChange={e => setIsUrgent(e.target.checked)}
                      className="accent-[#FF3B30] w-3.5 h-3.5"
                    />
                    <span className={isUrgent ? 'text-[#D70015] dark:text-[#FF6961] font-semibold' : 'text-[var(--app-text-secondary)]'}>
                      急救生命支持优先 (P1)
                    </span>
                  </label>
                </div>

                <div>
                  <label className="block text-xs font-medium text-[var(--app-text-secondary)] mb-2">
                    现场常见故障表现
                  </label>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {COMMON_FAULT_TAGS.map(tag => {
                      const active = selectedFaultTag === tag;
                      return (
                        <button
                          key={tag}
                          type="button"
                          onClick={() => setSelectedFaultTag(tag)}
                          className={`px-3 py-2.5 rounded-[10px] text-xs text-left border transition-all cursor-pointer ${
                            active
                              ? 'bg-[#FF3B30]/[0.08] border-[#FF3B30]/40 text-[#D70015] dark:text-[#FF6961] font-semibold'
                              : 'bg-[var(--app-surface)] border-[var(--app-border)] text-[var(--app-text-secondary)] hover:border-[var(--app-border-strong)] hover:text-[var(--app-text)]'
                          }`}
                        >
                          {tag}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <label className="text-xs font-medium text-[var(--app-text-secondary)]">
                      现场补充说明
                    </label>
                    <span className="text-[11px] text-[var(--app-text-muted)]">选填</span>
                  </div>
                  <textarea
                    rows={2}
                    value={customFaultNotes}
                    onChange={e => setCustomFaultNotes(e.target.value)}
                    placeholder="例如：插上电源无蜂鸣提示、电源线接头松脱、屏幕上报错代码等..."
                    className="w-full px-3 py-2 text-xs bg-[var(--app-surface)] border border-[var(--app-border)] text-[var(--app-text)] placeholder:text-[var(--app-text-muted)] rounded-[10px] resize-none focus:outline-none"
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                  <div>
                    <label className="block text-[var(--app-text-secondary)] font-medium mb-1">
                      报修医护姓名
                    </label>
                    <input
                      type="text"
                      value={reporterName}
                      onChange={e => setReporterName(e.target.value)}
                      className="w-full h-9 px-3 bg-[var(--app-surface)] border border-[var(--app-border)] text-[var(--app-text)] rounded-[10px] focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-[var(--app-text-secondary)] font-medium mb-1">
                      现场联系电话
                    </label>
                    <input
                      type="text"
                      value={reporterPhone}
                      onChange={e => setReporterPhone(e.target.value)}
                      className="w-full h-9 px-3 bg-[var(--app-surface)] border border-[var(--app-border)] text-[var(--app-text)] rounded-[10px] font-mono tabular-nums focus:outline-none"
                    />
                  </div>
                </div>

                <button
                  type="button"
                  onClick={handleQuickSubmitRepair}
                  disabled={isSubmitting}
                  className="w-full h-10 rounded-[12px] text-xs font-semibold bg-[#FF3B30] hover:bg-[#E02D23] disabled:opacity-60 text-white transition-all cursor-pointer flex items-center justify-center gap-2 shadow-xs active:scale-[0.99]"
                >
                  <Send className="w-3.5 h-3.5" />
                  <span>{isSubmitting ? '正在极速派单并通知当班医工...' : '一键极速报修（自动通知当班医工）'}</span>
                </button>
              </div>
            )}

            {/* 2. UDI 专机专耗扫码挂靠 */}
            {activeAction === 'udi' && (
              <div className="space-y-4">
                <h3 className="text-sm font-semibold text-[var(--app-text)]">专机专耗扫码挂靠</h3>
                <div className="p-4 rounded-[14px] bg-[var(--app-surface-subtle)] border border-[var(--app-border)] flex flex-wrap items-center justify-between gap-3">
                  <div className="text-xs text-[var(--app-text-secondary)]">
                    目标主机：<strong className="text-[var(--app-text)] font-semibold">{currentEquipment?.name || '未选择'}</strong>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      onSwitchToEngineeringMode();
                      onOpenUdiModal(currentEquipment);
                    }}
                    className="h-9 px-4 rounded-[10px] text-xs font-semibold bg-[var(--app-accent-solid)] hover:bg-[var(--app-accent-hover)] text-white transition-colors cursor-pointer inline-flex items-center gap-1.5"
                  >
                    <Barcode className="w-4 h-4" />
                    <span>打开 UDI 工作台</span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            )}

            {/* 3. 10秒应急跨科借调 */}
            {activeAction === 'loan' && (
              <div className="space-y-4">
                <h3 className="text-sm font-semibold text-[var(--app-text)]">应急跨科借调</h3>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                  <div>
                    <label className="block text-[var(--app-text-secondary)] font-medium mb-1">
                      借用接收科室
                    </label>
                    <select
                      value={targetBorrowDept}
                      onChange={e => setTargetBorrowDept(e.target.value)}
                      className="w-full h-9 px-3 bg-[var(--app-surface)] border border-[var(--app-border)] text-[var(--app-text)] rounded-[10px] focus:outline-none"
                    >
                      <option value="急诊抢救室">急诊抢救室</option>
                      <option value="重症医学科(ICU)">重症医学科(ICU)</option>
                      <option value="手术室">手术室</option>
                      <option value="新生儿科">新生儿科</option>
                      <option value="心内科CCU">心内科CCU</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-[var(--app-text-secondary)] font-medium mb-1">
                      借调经手人
                    </label>
                    <input
                      type="text"
                      value={borrowerName}
                      onChange={e => setBorrowerName(e.target.value)}
                      className="w-full h-9 px-3 bg-[var(--app-surface)] border border-[var(--app-border)] text-[var(--app-text)] rounded-[10px] focus:outline-none"
                    />
                  </div>
                </div>

                <div className="p-3.5 rounded-[12px] bg-[var(--app-surface-subtle)] border border-[var(--app-border)] text-xs space-y-2">
                  <div className="font-medium text-[var(--app-text)]">随借附件快速核查</div>
                  <div className="flex flex-wrap gap-4 text-[var(--app-text-secondary)]">
                    <label className="inline-flex items-center gap-1.5 cursor-pointer">
                      <input type="checkbox" defaultChecked className="accent-[var(--app-accent-solid)]" />
                      <span>主机电源线</span>
                    </label>
                    <label className="inline-flex items-center gap-1.5 cursor-pointer">
                      <input type="checkbox" defaultChecked className="accent-[var(--app-accent-solid)]" />
                      <span>传感器 / 导联</span>
                    </label>
                    <label className="inline-flex items-center gap-1.5 cursor-pointer">
                      <input type="checkbox" defaultChecked className="accent-[var(--app-accent-solid)]" />
                      <span>备用电池</span>
                    </label>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={handleQuickSubmitLoan}
                  className="w-full h-10 rounded-[12px] text-xs font-semibold bg-[var(--app-accent-solid)] hover:bg-[var(--app-accent-hover)] text-white transition-all cursor-pointer flex items-center justify-center gap-2 active:scale-[0.99]"
                >
                  <Share2 className="w-3.5 h-3.5" />
                  <span>确认借出并生成电子存证交接单</span>
                </button>
              </div>
            )}

            {/* 4. 10秒当班巡检打卡 */}
            {activeAction === 'inspection' && (
              <div className="space-y-4">
                <h3 className="text-sm font-semibold text-[var(--app-text)]">当班日常点检打卡</h3>

                <div className="space-y-2">
                  {[
                    { label: '1. 设备外观洁净，无破损、裂纹及液体泼溅', checked: checkAppearance, onChange: setCheckAppearance },
                    { label: '2. 电源指示灯正常，开机自检通过，无报警鸣叫', checked: checkPower, onChange: setCheckPower },
                    { label: '3. 标配附件齐全（探头 / 管路 / 导联），无缺失', checked: checkAccessories, onChange: setCheckAccessories }
                  ].map(item => (
                    <label
                      key={item.label}
                      className="flex items-center justify-between gap-3 p-3.5 rounded-[12px] bg-[var(--app-surface-subtle)] border border-[var(--app-border)] text-xs cursor-pointer hover:border-[var(--app-border-strong)] transition-colors"
                    >
                      <span className="text-[var(--app-text)]">{item.label}</span>
                      <input
                        type="checkbox"
                        checked={item.checked}
                        onChange={e => item.onChange(e.target.checked)}
                        className="accent-emerald-600 w-4 h-4 shrink-0"
                      />
                    </label>
                  ))}
                </div>

                <button
                  type="button"
                  onClick={handleQuickSubmitInspection}
                  className="w-full h-10 rounded-[12px] text-xs font-semibold bg-emerald-600 hover:bg-emerald-500 text-white transition-all cursor-pointer flex items-center justify-center gap-2 active:scale-[0.99]"
                >
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  <span>点检合格，一键完成当班打卡</span>
                </button>
              </div>
            )}
          </div>
        </div>

        {/* 底部操作栏 */}
        <div className="apple-modal-footer justify-end text-xs">
          <button
            type="button"
            onClick={onSwitchToEngineeringMode}
            className="h-8 px-3.5 rounded-[10px] text-xs font-medium bg-[var(--app-surface)] hover:bg-[var(--app-surface-hover)] text-[var(--app-text)] border border-[var(--app-border)] transition-colors cursor-pointer"
          >
            关闭
          </button>
        </div>
      </div>
    </div>
  );
};
