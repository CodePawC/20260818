import React, { useEffect, useMemo, useState } from 'react';
import {
  X,
  ArrowRightLeft,
  HandHelping,
  RotateCcw,
  AlertTriangle,
  Check,
  RefreshCw,
  Clock
} from 'lucide-react';
import {
  TerminalAssetRecord,
  TerminalCirculationLog,
  TerminalStatus
} from '../../types';
import { DepartmentIndexedSelect } from '../common/DepartmentIndexedSelect';

export type TerminalCirculationMode = 'transfer' | 'borrow' | 'return';

interface TerminalCirculationModalProps {
  isOpen: boolean;
  mode: TerminalCirculationMode;
  targets: TerminalAssetRecord[];
  allTerminals: TerminalAssetRecord[];
  departmentOptions: string[];
  onClose: () => void;
  onCompleted: (result: {
    updatedTerminals: TerminalAssetRecord[];
    log?: TerminalCirculationLog;
    message: string;
    voucherTerminals: TerminalAssetRecord[];
    openVoucherAfter?: boolean;
  }) => void;
}

const TRANSFER_REASON_PRESETS = [
  '科室业务调整',
  '新开诊室配发',
  '设备升级置换',
  '回收至备用库'
];

const BORROW_REASON_PRESETS = [
  '临床故障顶替',
  '学术会议/培训',
  '院外义诊/体检',
  '病区临增工位'
];

const ACCESSORY_PRESETS = [
  '电源适配器',
  '充电底座',
  '备用电池',
  '键鼠套装',
  '网线/转接头',
  '扫描腕带/保护套'
];

function addDaysToDateStr(days: number): string {
  const d = new Date();
  d.setDate(d.getDate() + days);
  return d.toISOString().slice(0, 10);
}

function getOverdueDays(expectedReturnDate?: string): number {
  if (!expectedReturnDate) return 0;
  const today = new Date().toISOString().slice(0, 10);
  if (expectedReturnDate >= today) return 0;
  const diffMs = new Date(today).getTime() - new Date(expectedReturnDate).getTime();
  return Math.max(1, Math.floor(diffMs / 86400000));
}

async function safeParseJson(res: Response) {
  const txt = await res.text();
  try {
    return JSON.parse(txt);
  } catch {
    throw new Error(`服务端返回非 JSON 响应 (HTTP ${res.status})`);
  }
}

export const TerminalCirculationModal: React.FC<TerminalCirculationModalProps> = ({
  isOpen,
  mode,
  targets,
  allTerminals,
  departmentOptions,
  onClose,
  onCompleted
}) => {
  const primaryTarget = targets[0] || null;
  const isBatch = targets.length > 1;
  const hasCodedTargets = useMemo(
    () => targets.some((t) => /^\d{5,20}$/.test(String(t.codeId || '').trim())),
    [targets]
  );

  // Common state
  const [syncToCaoliao, setSyncToCaoliao] = useState(true);
  const [notes, setNotes] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Transfer state
  const [toDepartment, setToDepartment] = useState('');
  const [toLocation, setToLocation] = useState('');
  const [toCustodian, setToCustodian] = useState('');
  const [toIpAddress, setToIpAddress] = useState('');
  const [toHostname, setToHostname] = useState('');
  const [transferReason, setTransferReason] = useState('科室业务调整');

  // Borrow state
  const [borrowDepartment, setBorrowDepartment] = useState('');
  const [borrowerName, setBorrowerName] = useState('');
  const [borrowerPhone, setBorrowerPhone] = useState('');
  const [borrowLocation, setBorrowLocation] = useState('');
  const [loanReason, setLoanReason] = useState('临床故障顶替');
  const [expectedReturnDate, setExpectedReturnDate] = useState(() => addDaysToDateStr(7));
  const [accessories, setAccessories] = useState<string[]>(['电源适配器']);
  const [replacedFaultTerminalId, setReplacedFaultTerminalId] = useState('');

  // Return state
  const [returnCondition, setReturnCondition] = useState<'完好齐全' | '配件缺失' | '存在故障'>('完好齐全');
  const [returnStatus, setReturnStatus] = useState<TerminalStatus>('备用库房');
  const [returnLocation, setReturnLocation] = useState('');
  const [checkedAccessories, setCheckedAccessories] = useState<string[]>([]);

  useEffect(() => {
    if (!isOpen || !primaryTarget) return;
    setErrorMsg(null);
    setNotes('');
    setSyncToCaoliao(true);

    if (mode === 'transfer') {
      setToDepartment('');
      setToLocation('');
      setToCustodian(isBatch ? '' : primaryTarget.custodian || '');
      setToIpAddress(isBatch ? '' : primaryTarget.ipAddress || '');
      setToHostname(isBatch ? '' : primaryTarget.hostname || '');
      setTransferReason('科室业务调整');
    } else if (mode === 'borrow') {
      setBorrowDepartment('');
      setBorrowerName('');
      setBorrowerPhone('');
      setBorrowLocation('');
      setLoanReason('临床故障顶替');
      setExpectedReturnDate(addDaysToDateStr(7));
      setAccessories(
        primaryTarget.terminalType === 'handheld_pda'
          ? ['电源适配器', '充电底座', '扫描腕带/保护套']
          : ['电源适配器', '键鼠套装']
      );
      setReplacedFaultTerminalId('');
    } else if (mode === 'return') {
      const loan = primaryTarget.activeLoan;
      setReturnCondition('完好齐全');
      const prevSt =
        loan?.previousStatus && loan.previousStatus !== '借用中'
          ? loan.previousStatus
          : '备用库房';
      setReturnStatus(prevSt);
      setReturnLocation(loan?.previousLocation || primaryTarget.department || '');
      setCheckedAccessories(loan?.accessories ? [...loan.accessories] : []);
    }
  }, [isOpen, mode, primaryTarget?.id, targets.length]);

  const replaceableFaultCandidates = useMemo(() => {
    if (!primaryTarget) return [];
    return allTerminals.filter(
      (t) => t.id !== primaryTarget.id && t.status !== '停用/待报废'
    );
  }, [allTerminals, primaryTarget]);

  if (!isOpen || !primaryTarget) return null;

  const toggleAccessory = (item: string) => {
    setAccessories((prev) =>
      prev.includes(item) ? prev.filter((x) => x !== item) : [...prev, item]
    );
  };

  const toggleCheckedAccessory = (item: string) => {
    setCheckedAccessories((prev) =>
      prev.includes(item) ? prev.filter((x) => x !== item) : [...prev, item]
    );
  };

  const handleSubmit = async (openVoucherAfter: boolean) => {
    setErrorMsg(null);

    if (mode === 'transfer') {
      if (!toDepartment.trim()) {
        setErrorMsg('请选择调入目标科室');
        return;
      }
    } else if (mode === 'borrow') {
      if (!borrowDepartment.trim()) {
        setErrorMsg('请选择借用科室');
        return;
      }
      if (!borrowerName.trim()) {
        setErrorMsg('请填写借用人姓名');
        return;
      }
      if (!expectedReturnDate.trim()) {
        setErrorMsg('请设置预计归还日期');
        return;
      }
    }

    setSubmitting(true);
    try {
      let url = '';
      let body: Record<string, any> = {};

      if (mode === 'transfer') {
        url = '/api/terminals/transfer';
        body = {
          terminalIds: targets.map((t) => t.id),
          toDepartment: toDepartment.trim(),
          toLocation: toLocation.trim(),
          toCustodian: toCustodian.trim(),
          toIpAddress: isBatch ? '' : toIpAddress.trim(),
          toHostname: isBatch ? '' : toHostname.trim(),
          reason: transferReason.trim() || '科室调拨流转',
          notes: notes.trim(),
          syncToCaoliao
        };
      } else if (mode === 'borrow') {
        url = `/api/terminals/${primaryTarget.id}/borrow`;
        body = {
          borrowDepartment: borrowDepartment.trim(),
          borrowerName: borrowerName.trim(),
          borrowerPhone: borrowerPhone.trim(),
          borrowLocation: borrowLocation.trim(),
          loanReason: loanReason.trim() || '临床临时借用',
          expectedReturnDate: expectedReturnDate.trim(),
          accessories,
          replacedFaultTerminalId: replacedFaultTerminalId || undefined,
          notes: notes.trim(),
          syncToCaoliao
        };
      } else {
        url = `/api/terminals/${primaryTarget.id}/return`;
        body = {
          returnCondition,
          returnStatus,
          returnLocation: returnLocation.trim(),
          checkedAccessories,
          notes: notes.trim(),
          syncToCaoliao
        };
      }

      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body)
      });
      const json = await safeParseJson(res);
      if (!res.ok || !json.success) {
        setErrorMsg(json.error || '操作提交失败');
        return;
      }

      const updatedTerminals: TerminalAssetRecord[] = [];
      if (Array.isArray(json.data)) {
        updatedTerminals.push(...json.data);
      } else if (json.data) {
        updatedTerminals.push(json.data);
      }
      if (json.replacedTerminal) {
        updatedTerminals.push(json.replacedTerminal);
      }

      const voucherTerminals = Array.isArray(json.data)
        ? json.data
        : json.data
          ? [json.data]
          : targets;

      onCompleted({
        updatedTerminals,
        log: json.log,
        message: json.message || '终端流转登记已完成',
        voucherTerminals,
        openVoucherAfter
      });
      onClose();
    } catch (err: any) {
      setErrorMsg(err.message || '网络请求异常，请稍后重试');
    } finally {
      setSubmitting(false);
    }
  };

  const titleMap: Record<TerminalCirculationMode, { title: string; subtitle: string; icon: React.ElementType }> = {
    transfer: {
      title: isBatch ? `批量调拨流转（共 ${targets.length} 台终端）` : '终端永久调拨流转',
      subtitle: '变更归属科室与所在位置，草料二维码码面不变、云端内容实时刷新',
      icon: ArrowRightLeft
    },
    borrow: {
      title: '终端临时借用登记',
      subtitle: '保留原归属科室不变，锁定在借状态并记录随行配件与到期日',
      icon: HandHelping
    },
    return: {
      title: '终端借用归还验收',
      subtitle: '核验机身及随行配件完好度，释放借用锁定并还原所在位置',
      icon: RotateCcw
    }
  };

  const HeaderIcon = titleMap[mode].icon;
  const activeLoan = primaryTarget.activeLoan;
  const overdueDays = mode === 'return' ? getOverdueDays(activeLoan?.expectedReturnDate) : 0;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-[1px]">
      <div className="bg-white border border-slate-200 rounded-xl w-full max-w-2xl max-h-[90vh] flex flex-col shadow-xl overflow-hidden">
        {/* Header */}
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-lg bg-slate-100 text-slate-800 flex items-center justify-center shrink-0">
              <HeaderIcon className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h3 className="text-base font-bold text-slate-900 truncate">
                {titleMap[mode].title}
              </h3>
              <p className="text-xs text-slate-500 mt-0.5 truncate">
                {titleMap[mode].subtitle}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded-lg shrink-0"
            aria-label="关闭弹窗"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto px-6 py-5 space-y-5">
          {errorMsg && (
            <div className="px-3.5 py-2.5 rounded-lg bg-rose-50 border border-rose-200 text-xs text-rose-800 flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
              <span>{errorMsg}</span>
            </div>
          )}

          {/* Target summary strip */}
          <div className="rounded-lg bg-slate-50 border border-slate-200 px-4 py-3 text-xs">
            {isBatch ? (
              <div>
                <div className="font-semibold text-slate-900">
                  已选 {targets.length} 台待调拨终端
                </div>
                <div className="mt-1.5 max-h-24 overflow-y-auto space-y-1 text-slate-600">
                  {targets.map((t) => (
                    <div key={t.id} className="flex items-center justify-between gap-2">
                      <span className="truncate font-medium text-slate-800">{t.name}</span>
                      <span className="shrink-0 text-slate-500 font-mono tabular-nums">
                        {t.department} · {t.sn && t.sn !== '-' ? t.sn : t.id}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            ) : (
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="font-semibold text-slate-900 truncate">{primaryTarget.name}</div>
                  <div className="text-slate-500 mt-0.5 flex flex-wrap items-center gap-x-2">
                    <span>{primaryTarget.model && primaryTarget.model !== '-' ? primaryTarget.model : '型号未填'}</span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono tabular-nums">SN: {primaryTarget.sn || '-'}</span>
                    {primaryTarget.codeId && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono tabular-nums text-emerald-700">草料码 {primaryTarget.codeId}</span>
                      </>
                    )}
                  </div>
                </div>
                <div className="text-right shrink-0">
                  <div className="text-slate-800 font-medium">{primaryTarget.department || '未分配科室'}</div>
                  <div className="text-slate-500 mt-0.5">{primaryTarget.location || '位置未登记'}</div>
                </div>
              </div>
            )}
          </div>

          {/* MODE 1: TRANSFER */}
          {mode === 'transfer' && (
            <div className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    调入目标科室 <span className="text-rose-600">*</span>
                  </label>
                  <DepartmentIndexedSelect
                    value={toDepartment}
                    onChange={setToDepartment}
                    options={departmentOptions}
                    allValue=""
                    allLabel="请选择调入科室"
                    placeholder="检索或选择调入科室"
                    ariaLabel="选择调入目标科室"
                    className="w-full"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    调入后具体位置 / 工位
                  </label>
                  <input
                    type="text"
                    value={toLocation}
                    onChange={(e) => setToLocation(e.target.value)}
                    placeholder="如：门诊楼3楼西诊室 / 住院部7楼护士站"
                    className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg focus:outline-none focus:border-slate-500"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    接收人 / 新责任人
                  </label>
                  <input
                    type="text"
                    value={toCustodian}
                    onChange={(e) => setToCustodian(e.target.value)}
                    placeholder="调入科室使用人或护士长"
                    className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg focus:outline-none focus:border-slate-500"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    调拨事由
                  </label>
                  <input
                    type="text"
                    value={transferReason}
                    onChange={(e) => setTransferReason(e.target.value)}
                    placeholder="填写调拨原因"
                    className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg focus:outline-none focus:border-slate-500"
                  />
                  <div className="mt-1.5 flex flex-wrap gap-1.5">
                    {TRANSFER_REASON_PRESETS.map((preset) => (
                      <button
                        key={preset}
                        type="button"
                        onClick={() => setTransferReason(preset)}
                        className={`px-2 py-0.5 text-[11px] rounded border transition-colors whitespace-nowrap ${
                          transferReason === preset
                            ? 'bg-slate-900 text-white border-slate-900'
                            : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                        }`}
                      >
                        {preset}
                      </button>
                    ))}
                  </div>
                </div>

                {!isBatch && (
                  <>
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">
                        新 IP 地址（选填，跨网段调拨时修改）
                      </label>
                      <input
                        type="text"
                        value={toIpAddress}
                        onChange={(e) => setToIpAddress(e.target.value)}
                        placeholder="保持不变可留空"
                        className="w-full px-3 py-2 text-xs font-mono border border-slate-200 rounded-lg focus:outline-none focus:border-slate-500"
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">
                        新主机名（选填）
                      </label>
                      <input
                        type="text"
                        value={toHostname}
                        onChange={(e) => setToHostname(e.target.value)}
                        placeholder="保持不变可留空"
                        className="w-full px-3 py-2 text-xs font-mono border border-slate-200 rounded-lg focus:outline-none focus:border-slate-500"
                      />
                    </div>
                  </>
                )}
              </div>
            </div>
          )}

          {/* MODE 2: BORROW */}
          {mode === 'borrow' && (
            <div className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    借用科室 <span className="text-rose-600">*</span>
                  </label>
                  <DepartmentIndexedSelect
                    value={borrowDepartment}
                    onChange={setBorrowDepartment}
                    options={departmentOptions}
                    allValue=""
                    allLabel="请选择借用科室"
                    placeholder="检索或选择借用科室"
                    ariaLabel="选择借用科室"
                    className="w-full"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    临时使用位置
                  </label>
                  <input
                    type="text"
                    value={borrowLocation}
                    onChange={(e) => setBorrowLocation(e.target.value)}
                    placeholder="如：急诊抢救室2号台 / 学术报告厅"
                    className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg focus:outline-none focus:border-slate-500"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    借用人姓名 <span className="text-rose-600">*</span>
                  </label>
                  <input
                    type="text"
                    value={borrowerName}
                    onChange={(e) => setBorrowerName(e.target.value)}
                    placeholder="实际领用人姓名"
                    className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg focus:outline-none focus:border-slate-500"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    借用人联系电话 / 院内短号
                  </label>
                  <input
                    type="text"
                    value={borrowerPhone}
                    onChange={(e) => setBorrowerPhone(e.target.value)}
                    placeholder="便于到期提醒归还"
                    className="w-full px-3 py-2 text-xs font-mono border border-slate-200 rounded-lg focus:outline-none focus:border-slate-500"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    预计归还日期 <span className="text-rose-600">*</span>
                  </label>
                  <input
                    type="date"
                    value={expectedReturnDate}
                    onChange={(e) => setExpectedReturnDate(e.target.value)}
                    className="w-full px-3 py-2 text-xs font-mono border border-slate-200 rounded-lg focus:outline-none focus:border-slate-500"
                  />
                  <div className="mt-1.5 flex flex-wrap gap-1.5">
                    {[
                      { label: '+3天', days: 3 },
                      { label: '+7天', days: 7 },
                      { label: '+15天', days: 15 },
                      { label: '+30天', days: 30 }
                    ].map((opt) => (
                      <button
                        key={opt.days}
                        type="button"
                        onClick={() => setExpectedReturnDate(addDaysToDateStr(opt.days))}
                        className="px-2 py-0.5 text-[11px] font-mono rounded border border-slate-200 text-slate-600 hover:bg-slate-50"
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    借用事由
                  </label>
                  <input
                    type="text"
                    value={loanReason}
                    onChange={(e) => setLoanReason(e.target.value)}
                    placeholder="填写借用事由"
                    className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg focus:outline-none focus:border-slate-500"
                  />
                  <div className="mt-1.5 flex flex-wrap gap-1.5">
                    {BORROW_REASON_PRESETS.map((preset) => (
                      <button
                        key={preset}
                        type="button"
                        onClick={() => setLoanReason(preset)}
                        className={`px-2 py-0.5 text-[11px] rounded border transition-colors whitespace-nowrap ${
                          loanReason === preset
                            ? 'bg-slate-900 text-white border-slate-900'
                            : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                        }`}
                      >
                        {preset}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              {/* 随行配件勾选 */}
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1.5">
                  随行配件清单（归还时将逐项核验）
                </label>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                  {ACCESSORY_PRESETS.map((item) => {
                    const checked = accessories.includes(item);
                    return (
                      <label
                        key={item}
                        className={`flex items-center gap-2 px-3 py-2 rounded-lg border text-xs cursor-pointer transition-colors ${
                          checked
                            ? 'bg-slate-900/5 border-slate-400 text-slate-900 font-medium'
                            : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleAccessory(item)}
                          className="rounded border-slate-300 text-slate-900 focus:ring-slate-900"
                        />
                        <span className="truncate">{item}</span>
                      </label>
                    );
                  })}
                </div>
              </div>

              {/* 可选关联原故障终端（备机顶替联动） */}
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  关联被顶替的原故障终端（选填，选中后将自动标为「故障待修」）
                </label>
                <select
                  value={replacedFaultTerminalId}
                  onChange={(e) => setReplacedFaultTerminalId(e.target.value)}
                  className="w-full px-3 py-2 text-xs bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-slate-500"
                >
                  <option value="">不关联原故障终端（普通临时借用）</option>
                  {replaceableFaultCandidates.map((cand) => (
                    <option key={cand.id} value={cand.id}>
                      [{cand.department}] {cand.name} ({cand.sn && cand.sn !== '-' ? cand.sn : cand.id}) - {cand.status}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          )}

          {/* MODE 3: RETURN */}
          {mode === 'return' && activeLoan && (
            <div className="space-y-4">
              {/* 原借用信息核对框 */}
              <div className="rounded-lg border border-slate-200 px-4 py-3 text-xs space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-slate-900">
                    原借用单号 <span className="font-mono">{activeLoan.loanNo}</span>
                  </span>
                  {overdueDays > 0 ? (
                    <span className="inline-flex items-center gap-1 text-rose-700 font-semibold font-mono tabular-nums">
                      <Clock className="w-3.5 h-3.5" />
                      已超期 {overdueDays} 天
                    </span>
                  ) : (
                    <span className="text-emerald-700 font-medium">按期归还</span>
                  )}
                </div>
                <div className="text-slate-600 flex flex-wrap items-center gap-x-3 gap-y-1">
                  <span>借用科室：{activeLoan.borrowDepartment}</span>
                  <span>借用人：{activeLoan.borrowerName}{activeLoan.borrowerPhone ? ` (${activeLoan.borrowerPhone})` : ''}</span>
                  <span className="font-mono tabular-nums">
                    借期：{activeLoan.loanDate} 至 {activeLoan.expectedReturnDate}
                  </span>
                </div>
                <div className="text-slate-500">
                  事由：{activeLoan.loanReason}
                  {activeLoan.replacedFaultTerminalName ? ` · 顶替故障机「${activeLoan.replacedFaultTerminalName}」` : ''}
                </div>
              </div>

              {/* 归还随行配件逐项核验 */}
              {activeLoan.accessories && activeLoan.accessories.length > 0 && (
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1.5">
                    随行配件归还核对（勾选已收回配件）
                  </label>
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                    {activeLoan.accessories.map((item) => {
                      const checked = checkedAccessories.includes(item);
                      return (
                        <label
                          key={item}
                          className={`flex items-center gap-2 px-3 py-2 rounded-lg border text-xs cursor-pointer ${
                            checked
                              ? 'bg-emerald-50/70 border-emerald-300 text-emerald-900 font-medium'
                              : 'bg-amber-50/50 border-amber-200 text-amber-800'
                          }`}
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => toggleCheckedAccessory(item)}
                            className="rounded border-slate-300 text-emerald-700 focus:ring-emerald-600"
                          />
                          <span className="truncate">{item}</span>
                        </label>
                      );
                    })}
                  </div>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1.5">
                    归还验收结论
                  </label>
                  <div className="grid grid-cols-3 gap-1.5 p-1 bg-slate-100 rounded-lg">
                    {(['完好齐全', '配件缺失', '存在故障'] as const).map((cond) => (
                      <button
                        key={cond}
                        type="button"
                        onClick={() => {
                          setReturnCondition(cond);
                          if (cond === '存在故障') setReturnStatus('故障待修');
                        }}
                        className={`py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                          returnCondition === cond
                            ? 'bg-white text-slate-900 shadow-xs'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        {cond}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1.5">
                    归还后入库 / 恢复状态
                  </label>
                  <select
                    value={returnStatus}
                    onChange={(e) => setReturnStatus(e.target.value as TerminalStatus)}
                    className="w-full px-3 py-2 text-xs bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-slate-500"
                  >
                    <option value="备用库房">备用库房（入信息备机库）</option>
                    <option value="在用正常">在用正常（放回原科室工位）</option>
                    <option value="故障待修">故障待修（转维修处置）</option>
                    <option value="停用/待报废">停用/待报废</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  归还后存放位置（将同步还原至台账与草料活码）
                </label>
                <input
                  type="text"
                  value={returnLocation}
                  onChange={(e) => setReturnLocation(e.target.value)}
                  placeholder="默认恢复借出前原位置"
                  className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg focus:outline-none focus:border-slate-500"
                />
              </div>
            </div>
          )}

          {/* Notes */}
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              流转 / 交接备注（选填）
            </label>
            <textarea
              rows={2}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="例如：系统已重装、数据已清理、随附原装电源线等..."
              className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg focus:outline-none focus:border-slate-500"
            />
          </div>

          {/* Caoliao Live-Sync Switch */}
          <label className="flex items-start gap-2.5 px-3.5 py-3 rounded-lg bg-slate-50 border border-slate-200 cursor-pointer">
            <input
              type="checkbox"
              checked={syncToCaoliao}
              onChange={(e) => setSyncToCaoliao(e.target.checked)}
              className="mt-0.5 rounded border-slate-300 text-slate-900 focus:ring-slate-900"
            />
            <div className="text-xs leading-relaxed">
              <div className="font-medium text-slate-900">
                同步刷新草料「电脑及终端」活码云端字段（码面不变、扫码即时见最新归属与位置）
              </div>
              <div className="text-slate-500 mt-0.5">
                {hasCodedTargets
                  ? mode === 'transfer'
                    ? '将自动调用草料 V2 接口更新子码的「归属科室」「当前所在位置」等字段，无需重贴物理标牌。'
                    : '将自动更新草料子码的「当前所在位置」以反映借用/归还去向，原「归属科室」保持不变。'
                  : '当前选中终端尚未绑定草料数字活码，将仅保存至本地流转履历，待生码后自动带入最新位置。'}
              </div>
            </div>
          </label>
        </div>

        {/* Footer */}
        <div className="px-6 py-4 border-t border-slate-200 bg-slate-50 flex flex-wrap items-center justify-end gap-2.5">
          <button
            type="button"
            onClick={onClose}
            disabled={submitting}
            className="px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-100 whitespace-nowrap"
          >
            取消
          </button>

          <button
            type="button"
            disabled={submitting}
            onClick={() => handleSubmit(false)}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-slate-900 bg-white border border-slate-300 rounded-lg hover:bg-slate-100 disabled:opacity-60 whitespace-nowrap"
          >
            {submitting ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <Check className="w-3.5 h-3.5" />}
            确认提交
          </button>

          <button
            type="button"
            disabled={submitting}
            onClick={() => handleSubmit(true)}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 disabled:opacity-60 whitespace-nowrap"
          >
            {submitting ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <Check className="w-3.5 h-3.5" />}
            确认并打印交接单
          </button>
        </div>
      </div>
    </div>
  );
};
