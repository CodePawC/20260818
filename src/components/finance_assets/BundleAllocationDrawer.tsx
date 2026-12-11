import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ExternalLink,
  Plus,
  Scale,
  Search,
  Trash2,
  Wrench,
  X
} from 'lucide-react';
import type { MedicalEquipment } from '../../types';
import {
  COMPONENT_ROLE_LABELS,
  type AssetComponentRole,
  type EnrichedFinanceCard,
  type FinanceFixedAssetOverviewPayload
} from '../../types/financeFixedAssetTypes';

interface AllocationDraftRow {
  equipmentId: string;
  equipmentName: string;
  equipmentModel?: string;
  equipmentSn?: string;
  equipmentRegistrationNo?: string;
  equipmentDepartment?: string;
  equipmentPurchasePrice: number;
  componentRole: AssetComponentRole;
  allocatedAmount: number;
  allocationRatio: number;
  remark: string;
}

interface BundleAllocationDrawerProps {
  card: EnrichedFinanceCard;
  allEquipment: MedicalEquipment[];
  canManage: boolean;
  onClose: () => void;
  onSaved: (payload: FinanceFixedAssetOverviewPayload, msg: string) => void;
  onViewEquipmentDetails?: (equipment: MedicalEquipment) => void;
}

const round2 = (n: number) => Math.round((Number(n) || 0) * 100) / 100;

export const BundleAllocationDrawer: React.FC<BundleAllocationDrawerProps> = ({
  card,
  allEquipment,
  canManage,
  onClose,
  onSaved,
  onViewEquipmentDetails
}) => {
  const [rows, setRows] = useState<AllocationDraftRow[]>(() =>
    card.links.map(l => ({
      equipmentId: l.equipmentId,
      equipmentName: l.equipmentName,
      equipmentModel: l.equipmentModel,
      equipmentSn: l.equipmentSn,
      equipmentRegistrationNo: l.equipmentRegistrationNo,
      equipmentDepartment: l.equipmentDepartment,
      equipmentPurchasePrice: l.equipmentPurchasePrice,
      componentRole: l.componentRole,
      allocatedAmount: l.allocatedAmount,
      allocationRatio: l.allocationRatio,
      remark: l.remark || ''
    }))
  );

  const [searchTerm, setSearchTerm] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const selectedIds = useMemo(() => new Set(rows.map(r => r.equipmentId)), [rows]);

  const candidateEquipment = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    const list = allEquipment.filter(eq => {
      if (selectedIds.has(eq.id)) return false;
      if (!q) return true;
      const text = `${eq.name} ${eq.model || ''} ${eq.sn || ''} ${eq.registrationNo || ''} ${eq.department || ''} ${eq.assetNo || ''}`.toLowerCase();
      return q.split(/\s+/).every(tok => text.includes(tok));
    });
    // 同科室优先排序
    return list
      .sort((a, b) => {
        const aSame = a.department === card.department ? 1 : 0;
        const bSame = b.department === card.department ? 1 : 0;
        return bSame - aSame;
      })
      .slice(0, 12);
  }, [allEquipment, selectedIds, searchTerm, card.department]);

  const allocatedSum = useMemo(
    () => round2(rows.reduce((s, r) => s + (Number(r.allocatedAmount) || 0), 0)),
    [rows]
  );
  const diff = useMemo(() => round2(card.originalValue - allocatedSum), [card.originalValue, allocatedSum]);
  const isOverAllocated = rows.length > 0 && card.originalValue > 0 && allocatedSum > card.originalValue + 0.5;
  const isBalanced = rows.length > 0 && Math.abs(diff) <= 0.5;

  const handleAddEquipment = (eq: MedicalEquipment) => {
    const defaultRole: AssetComponentRole =
      rows.length === 0
        ? 'primary_host'
        : /视管|镜|探头|镜头/.test(eq.name)
        ? 'independent_component'
        : 'accessory';
    const remaining = Math.max(0, round2(card.originalValue - allocatedSum));
    const suggestedAmt =
      rows.length === 0
        ? round2(card.originalValue)
        : Math.min(remaining, Number(eq.purchasePrice) || remaining);
    const ratio = card.originalValue > 0 ? round2((suggestedAmt / card.originalValue) * 100) : 0;

    setRows(prev => [
      ...prev,
      {
        equipmentId: eq.id,
        equipmentName: eq.name,
        equipmentModel: eq.model,
        equipmentSn: eq.sn,
        equipmentRegistrationNo: eq.registrationNo,
        equipmentDepartment: eq.department,
        equipmentPurchasePrice: Number(eq.purchasePrice) || 0,
        componentRole: defaultRole,
        allocatedAmount: suggestedAmt,
        allocationRatio: ratio,
        remark: ''
      }
    ]);
  };

  const handleRemoveRow = (equipmentId: string) => {
    setRows(prev => prev.filter(r => r.equipmentId !== equipmentId));
  };

  const handleAmountChange = (equipmentId: string, rawVal: string) => {
    const num = Math.max(0, round2(Number(rawVal) || 0));
    const ratio = card.originalValue > 0 ? round2((num / card.originalValue) * 100) : 0;
    setRows(prev =>
      prev.map(r =>
        r.equipmentId === equipmentId
          ? { ...r, allocatedAmount: num, allocationRatio: Math.min(100, ratio) }
          : r
      )
    );
  };

  const handleRatioChange = (equipmentId: string, rawVal: string) => {
    const pct = Math.max(0, Math.min(100, round2(Number(rawVal) || 0)));
    const amt = round2((card.originalValue * pct) / 100);
    setRows(prev =>
      prev.map(r =>
        r.equipmentId === equipmentId
          ? { ...r, allocationRatio: pct, allocatedAmount: amt }
          : r
      )
    );
  };

  const handleAllocateByPriceWeight = () => {
    if (rows.length === 0) return;
    const totalPrice = rows.reduce((s, r) => s + (r.equipmentPurchasePrice > 0 ? r.equipmentPurchasePrice : 0), 0);
    let remAmt = round2(card.originalValue);
    let remPct = 100;
    setRows(prev =>
      prev.map((r, idx) => {
        if (idx === prev.length - 1) {
          return {
            ...r,
            allocatedAmount: Math.max(0, round2(remAmt)),
            allocationRatio: Math.max(0, round2(remPct))
          };
        }
        const weight =
          totalPrice > 0
            ? r.equipmentPurchasePrice > 0
              ? r.equipmentPurchasePrice / totalPrice
              : 0
            : 1 / prev.length;
        const amt = round2(card.originalValue * weight);
        const pct = round2(weight * 100);
        remAmt = round2(remAmt - amt);
        remPct = round2(remPct - pct);
        return { ...r, allocatedAmount: amt, allocationRatio: pct };
      })
    );
  };

  const handleEqualSplit = () => {
    if (rows.length === 0) return;
    let remAmt = round2(card.originalValue);
    let remPct = 100;
    const n = rows.length;
    setRows(prev =>
      prev.map((r, idx) => {
        if (idx === n - 1) {
          return {
            ...r,
            allocatedAmount: Math.max(0, round2(remAmt)),
            allocationRatio: Math.max(0, round2(remPct))
          };
        }
        const amt = round2(card.originalValue / n);
        const pct = round2(100 / n);
        remAmt = round2(remAmt - amt);
        remPct = round2(remPct - pct);
        return { ...r, allocatedAmount: amt, allocationRatio: pct };
      })
    );
  };

  const handleAssignDiffToPrimary = () => {
    if (rows.length === 0 || Math.abs(diff) < 0.01) return;
    const primaryIdx = rows.findIndex(r => r.componentRole === 'primary_host');
    const targetIdx = primaryIdx >= 0 ? primaryIdx : 0;
    setRows(prev =>
      prev.map((r, idx) => {
        if (idx !== targetIdx) return r;
        const nextAmt = Math.max(0, round2(r.allocatedAmount + diff));
        const nextPct = card.originalValue > 0 ? round2((nextAmt / card.originalValue) * 100) : 0;
        return { ...r, allocatedAmount: nextAmt, allocationRatio: Math.min(100, nextPct) };
      })
    );
  };

  const handleSave = async () => {
    if (isOverAllocated) {
      setError('分摊总额超出卡片原值，请调减或点击自动分摊后再保存');
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const res = await fetch(`/api/finance-fixed-assets/cards/${encodeURIComponent(card.id)}/allocations`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          allocations: rows.map(r => ({
            equipmentId: r.equipmentId,
            componentRole: r.componentRole,
            allocatedAmount: r.allocatedAmount,
            allocationRatio: r.allocationRatio,
            remark: r.remark
          }))
        })
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json.error || '保存分摊失败');
      }
      onSaved(json.data, `已保存财务卡片 ${card.cardNo} 的 ${rows.length} 台关联拆分与原值分摊`);
      onClose();
    } catch (err: any) {
      setError(err?.message || '保存失败');
    } finally {
      setSaving(false);
    }
  };

  const eqLookup = useMemo(() => new Map(allEquipment.map(e => [e.id, e])), [allEquipment]);

  return (
    <div className="fixed inset-0 z-50 bg-black/45 backdrop-blur-[2px] flex justify-end">
      <div className="w-full max-w-3xl h-full bg-[var(--app-surface)] text-[var(--app-text)] border-l border-[var(--app-border)] shadow-2xl flex flex-col">
        {/* Top Bar */}
        <div className="px-6 py-4 border-b border-[var(--app-border)] flex items-start justify-between gap-4 shrink-0">
          <div className="min-w-0">
            <div className="flex items-center gap-2 text-xs text-[var(--app-text-muted)] font-mono tabular-nums">
              <span>财务卡片 {card.cardNo}</span>
              <span>·</span>
              <span>{card.department}</span>
              {card.voucherNo && (
                <>
                  <span>·</span>
                  <span>凭证 {card.voucherNo}</span>
                </>
              )}
            </div>
            <h2 className="text-base font-semibold mt-0.5 truncate">{card.assetName}</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-8 h-8 rounded-lg flex items-center justify-center hover:bg-[var(--app-surface-hover)] text-[var(--app-text-muted)] cursor-pointer shrink-0"
            aria-label="关闭分摊抽屉"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Scrollable Content */}
        <div className="flex-1 overflow-y-auto p-6 space-y-6">
          {/* Conservation Summary Bar */}
          <div className="p-4 rounded-xl border border-[var(--app-border)] bg-[var(--app-bg)]/60 space-y-3">
            <div className="grid grid-cols-3 gap-4">
              <div>
                <div className="text-xs text-[var(--app-text-muted)]">卡片原值</div>
                <div className="text-lg font-semibold font-mono tabular-nums mt-0.5">
                  ¥{card.originalValue.toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                </div>
              </div>
              <div>
                <div className="text-xs text-[var(--app-text-muted)]">已分摊合计（{rows.length} 台）</div>
                <div
                  className={`text-lg font-semibold font-mono tabular-nums mt-0.5 ${
                    isOverAllocated
                      ? 'text-red-600 dark:text-red-400'
                      : isBalanced
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : 'text-amber-600 dark:text-amber-400'
                  }`}
                >
                  ¥{allocatedSum.toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                </div>
              </div>
              <div>
                <div className="text-xs text-[var(--app-text-muted)]">待分摊差额</div>
                <div className="text-lg font-semibold font-mono tabular-nums mt-0.5 flex items-center gap-1.5">
                  <span
                    className={
                      isOverAllocated
                        ? 'text-red-600 dark:text-red-400'
                        : isBalanced
                        ? 'text-emerald-600 dark:text-emerald-400'
                        : 'text-amber-600 dark:text-amber-400'
                    }
                  >
                    {diff >= 0 ? `¥${diff.toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` : `-¥${Math.abs(diff).toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`}
                  </span>
                </div>
              </div>
            </div>

            {/* Progress bar */}
            <div className="w-full h-1.5 rounded-full bg-[var(--app-border)] overflow-hidden">
              <div
                className={`h-full transition-all duration-150 ${
                  isOverAllocated ? 'bg-red-500' : isBalanced ? 'bg-emerald-500' : 'bg-amber-500'
                }`}
                style={{
                  width: `${
                    card.originalValue > 0
                      ? Math.min(100, Math.max(0, (allocatedSum / card.originalValue) * 100))
                      : 0
                  }%`
                }}
              />
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="flex items-center gap-1.5">
                {isOverAllocated ? (
                  <span className="inline-flex items-center gap-1 text-red-600 dark:text-red-400 font-medium">
                    <AlertTriangle className="w-3.5 h-3.5" />
                    分摊超额，须调整至不超过卡片原值
                  </span>
                ) : isBalanced ? (
                  <span className="inline-flex items-center gap-1 text-emerald-600 dark:text-emerald-400 font-medium">
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    原值分摊已守恒平账
                  </span>
                ) : rows.length === 0 ? (
                  <span className="text-[var(--app-text-muted)]">尚未关联任何医械台账，请从下方搜索添加</span>
                ) : (
                  <span className="inline-flex items-center gap-1 text-amber-600 dark:text-amber-400 font-medium">
                    <Scale className="w-3.5 h-3.5" />
                    尚有未分摊余额，可使用快捷配平工具
                  </span>
                )}
              </div>

              {canManage && rows.length > 0 && (
                <div className="flex items-center gap-1.5 flex-wrap">
                  <button
                    type="button"
                    onClick={handleAllocateByPriceWeight}
                    className="px-2.5 py-1 rounded-md border border-[var(--app-border)] bg-[var(--app-surface)] hover:bg-[var(--app-surface-hover)] cursor-pointer whitespace-nowrap"
                  >
                    按采购价权重分摊
                  </button>
                  <button
                    type="button"
                    onClick={handleEqualSplit}
                    className="px-2.5 py-1 rounded-md border border-[var(--app-border)] bg-[var(--app-surface)] hover:bg-[var(--app-surface-hover)] cursor-pointer whitespace-nowrap"
                  >
                    均摊原值
                  </button>
                  {Math.abs(diff) >= 0.01 && (
                    <button
                      type="button"
                      onClick={handleAssignDiffToPrimary}
                      className="px-2.5 py-1 rounded-md border border-[var(--app-accent)]/40 text-[var(--app-accent)] bg-[var(--app-surface)] hover:bg-[var(--app-surface-hover)] cursor-pointer whitespace-nowrap"
                    >
                      尾差归主资产
                    </button>
                  )}
                </div>
              )}
            </div>
          </div>

          {error && (
            <div className="p-3 rounded-lg border border-red-500/30 bg-red-500/10 text-red-600 dark:text-red-400 text-xs">
              {error}
            </div>
          )}

          {/* Linked Equipments & Allocation Table */}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold">
                已关联医械台账明细（支持 1:N 成套拆分至独立注册证配件）
              </h3>
              <span className="text-xs text-[var(--app-text-muted)]">
                例如：主机 + 冷光源 + 光学视管各自独立建档、共同归属本卡片
              </span>
            </div>

            {rows.length === 0 ? (
              <div className="py-8 text-center border border-dashed border-[var(--app-border)] rounded-xl text-xs text-[var(--app-text-muted)]">
                暂无关联医械设备，请在下方检索并添加设备
              </div>
            ) : (
              <div className="space-y-2">
                {rows.map(row => {
                  const fullEq = eqLookup.get(row.equipmentId);
                  return (
                    <div
                      key={row.equipmentId}
                      className="p-3.5 rounded-xl border border-[var(--app-border)] bg-[var(--app-surface)] space-y-2.5"
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <span className="text-sm font-medium truncate">{row.equipmentName}</span>
                            {fullEq && onViewEquipmentDetails && (
                              <button
                                type="button"
                                onClick={() => onViewEquipmentDetails(fullEq)}
                                className="text-xs text-[var(--app-accent)] hover:underline inline-flex items-center gap-0.5 shrink-0 cursor-pointer"
                              >
                                档案
                                <ExternalLink className="w-3 h-3" />
                              </button>
                            )}
                          </div>
                          <div className="text-xs text-[var(--app-text-muted)] mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 font-mono tabular-nums">
                            <span>型号 {row.equipmentModel || '-'}</span>
                            <span>·</span>
                            <span>SN {row.equipmentSn || '-'}</span>
                            {row.equipmentRegistrationNo && (
                              <>
                                <span>·</span>
                                <span>注册证 {row.equipmentRegistrationNo}</span>
                              </>
                            )}
                            <span>·</span>
                            <span>采购参考价 ¥{row.equipmentPurchasePrice.toLocaleString()}</span>
                          </div>
                        </div>
                        {canManage && (
                          <button
                            type="button"
                            onClick={() => handleRemoveRow(row.equipmentId)}
                            className="p-1.5 rounded-lg text-[var(--app-text-muted)] hover:text-red-600 hover:bg-red-500/10 cursor-pointer shrink-0"
                            title="移除关联"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-4 gap-2.5">
                        <label className="block space-y-1">
                          <span className="text-[11px] text-[var(--app-text-muted)]">组件角色</span>
                          <select
                            disabled={!canManage}
                            value={row.componentRole}
                            onChange={e =>
                              setRows(prev =>
                                prev.map(r =>
                                  r.equipmentId === row.equipmentId
                                    ? { ...r, componentRole: e.target.value as AssetComponentRole }
                                    : r
                                )
                              )
                            }
                            className="w-full h-8 px-2 text-xs rounded-lg border border-[var(--app-border)] bg-[var(--app-bg)] text-[var(--app-text)]"
                          >
                            {(Object.keys(COMPONENT_ROLE_LABELS) as AssetComponentRole[]).map(k => (
                              <option key={k} value={k}>
                                {COMPONENT_ROLE_LABELS[k]}
                              </option>
                            ))}
                          </select>
                        </label>

                        <label className="block space-y-1">
                          <span className="text-[11px] text-[var(--app-text-muted)]">分摊原值 (元)</span>
                          <input
                            type="number"
                            min={0}
                            step="0.01"
                            disabled={!canManage}
                            value={row.allocatedAmount}
                            onChange={e => handleAmountChange(row.equipmentId, e.target.value)}
                            className="w-full h-8 px-2 text-xs font-mono tabular-nums text-right rounded-lg border border-[var(--app-border)] bg-[var(--app-bg)] text-[var(--app-text)]"
                          />
                        </label>

                        <label className="block space-y-1">
                          <span className="text-[11px] text-[var(--app-text-muted)]">分摊占比 (%)</span>
                          <input
                            type="number"
                            min={0}
                            max={100}
                            step="0.01"
                            disabled={!canManage}
                            value={row.allocationRatio}
                            onChange={e => handleRatioChange(row.equipmentId, e.target.value)}
                            className="w-full h-8 px-2 text-xs font-mono tabular-nums text-right rounded-lg border border-[var(--app-border)] bg-[var(--app-bg)] text-[var(--app-text)]"
                          />
                        </label>

                        <label className="block space-y-1">
                          <span className="text-[11px] text-[var(--app-text-muted)]">拆分说明</span>
                          <input
                            type="text"
                            disabled={!canManage}
                            placeholder="如：30°视管单独送修"
                            value={row.remark}
                            onChange={e =>
                              setRows(prev =>
                                prev.map(r =>
                                  r.equipmentId === row.equipmentId
                                    ? { ...r, remark: e.target.value }
                                    : r
                                )
                              )
                            }
                            className="w-full h-8 px-2 text-xs rounded-lg border border-[var(--app-border)] bg-[var(--app-bg)] text-[var(--app-text)]"
                          />
                        </label>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Add Equipment Picker */}
          {canManage && (
            <div className="space-y-2.5 pt-2 border-t border-[var(--app-border)]">
              <div className="flex items-center justify-between gap-3">
                <h3 className="text-sm font-semibold">添加医械台账到本财务卡片</h3>
                <div className="relative w-64">
                  <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-[var(--app-text-muted)]" />
                  <input
                    type="text"
                    value={searchTerm}
                    onChange={e => setSearchTerm(e.target.value)}
                    placeholder="搜设备名 / 型号 / SN / 注册证 / 科室"
                    className="w-full h-8 pl-8 pr-2.5 text-xs rounded-lg border border-[var(--app-border)] bg-[var(--app-bg)] text-[var(--app-text)] focus:outline-none focus:border-[var(--app-accent)]"
                  />
                </div>
              </div>

              <div className="border border-[var(--app-border)] rounded-xl divide-y divide-[var(--app-border)] max-h-52 overflow-y-auto">
                {candidateEquipment.map(eq => (
                  <div
                    key={eq.id}
                    className="px-3.5 py-2.5 flex items-center justify-between gap-3 hover:bg-[var(--app-surface-hover)]"
                  >
                    <div className="min-w-0">
                      <div className="text-xs font-medium truncate">
                        {eq.name}
                        {eq.department === card.department && (
                          <span className="ml-2 text-[11px] text-emerald-600 dark:text-emerald-400 font-normal">
                            同科室
                          </span>
                        )}
                      </div>
                      <div className="text-[11px] text-[var(--app-text-muted)] font-mono tabular-nums truncate">
                        {eq.department} · {eq.model || '-'} · SN {eq.sn || '-'} · ¥{(Number(eq.purchasePrice) || 0).toLocaleString()}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleAddEquipment(eq)}
                      className="px-2.5 py-1 text-xs font-medium rounded-md border border-[var(--app-border)] hover:border-[var(--app-accent)] hover:text-[var(--app-accent)] inline-flex items-center gap-1 shrink-0 cursor-pointer whitespace-nowrap"
                    >
                      <Plus className="w-3 h-3" />
                      加入卡片
                    </button>
                  </div>
                ))}
                {candidateEquipment.length === 0 && (
                  <div className="py-5 text-center text-xs text-[var(--app-text-muted)]">
                    未检索到更多可关联的医械台账
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Component Repair Cost Rollup Panel */}
          <div className="space-y-2.5 pt-2 border-t border-[var(--app-border)]">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm font-semibold flex items-center gap-1.5">
                <Wrench className="w-4 h-4 text-[var(--app-text-muted)]" />
                整套组件维修成本自动汇总（光学视管等独立维修回溯）
              </h3>
              <div className="text-xs font-mono tabular-nums text-[var(--app-text-muted)]">
                累计 {card.totalRepairCount} 次 · ¥{card.totalRepairCost.toLocaleString()} · 维原比{' '}
                <span
                  className={
                    card.repairToValueRatio >= 15
                      ? 'text-red-600 dark:text-red-400 font-semibold'
                      : 'text-[var(--app-text)] font-medium'
                  }
                >
                  {card.repairToValueRatio}%
                </span>
              </div>
            </div>

            {card.componentRepairBreakdown.length === 0 ? (
              <div className="p-4 rounded-xl border border-[var(--app-border)] text-xs text-[var(--app-text-muted)]">
                保存设备关联后，系统将自动按独立医械台账实时归集各组件（主机、光学视管、探头等）的历次维修工单、维修费用与停机工时至本财务卡片。
              </div>
            ) : (
              <div className="border border-[var(--app-border)] rounded-xl overflow-x-auto">
                <table className="w-full text-xs">
                  <thead className="bg-[var(--app-bg)] text-[var(--app-text-muted)] border-b border-[var(--app-border)]">
                    <tr>
                      <th className="py-2 px-3 text-left font-medium">独立台账设备 / 注册证</th>
                      <th className="py-2 px-3 text-left font-medium">组件角色</th>
                      <th className="py-2 px-3 text-right font-medium">维修次数</th>
                      <th className="py-2 px-3 text-right font-medium">累计维修费</th>
                      <th className="py-2 px-3 text-right font-medium">停机(h)</th>
                      <th className="py-2 px-3 text-left font-medium">最近维修</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--app-border)]">
                    {card.componentRepairBreakdown.map(comp => (
                      <tr key={comp.equipmentId} className="hover:bg-[var(--app-surface-hover)]">
                        <td className="py-2 px-3">
                          <div className="font-medium">{comp.equipmentName}</div>
                          <div className="text-[11px] text-[var(--app-text-muted)] font-mono">
                            {comp.registrationNo || comp.sn || '-'}
                          </div>
                        </td>
                        <td className="py-2 px-3 text-[var(--app-text-muted)] whitespace-nowrap">
                          {COMPONENT_ROLE_LABELS[comp.componentRole]}
                        </td>
                        <td className="py-2 px-3 text-right font-mono tabular-nums">{comp.repairCount}</td>
                        <td className="py-2 px-3 text-right font-mono tabular-nums">
                          ¥{comp.repairCostTotal.toLocaleString()}
                        </td>
                        <td className="py-2 px-3 text-right font-mono tabular-nums">
                          {comp.downtimeHoursTotal}
                        </td>
                        <td className="py-2 px-3 font-mono tabular-nums text-[var(--app-text-muted)]">
                          {comp.lastRepairDate || '无故障'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>

        {/* Bottom Action Bar */}
        <div className="px-6 py-4 border-t border-[var(--app-border)] flex items-center justify-between gap-3 shrink-0 bg-[var(--app-bg)]/40">
          <div className="text-xs text-[var(--app-text-muted)]">
            {rows.length > 1
              ? '当前卡片将以「1对多 成套拆分」模式保存并同步各子设备档案'
              : rows.length === 1
              ? '当前卡片将以「单卡关联」模式保存并自动回写卡片号至医械档案'
              : '清空关联并保存后，该卡片将进入「有账无物」差异治理池'}
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-xs font-medium rounded-lg border border-[var(--app-border)] hover:bg-[var(--app-surface-hover)] cursor-pointer whitespace-nowrap"
            >
              关闭
            </button>
            {canManage && (
              <button
                type="button"
                disabled={saving || isOverAllocated}
                onClick={handleSave}
                className="px-4 py-2 text-xs font-medium rounded-lg bg-[var(--app-accent)] text-white hover:opacity-90 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer whitespace-nowrap"
              >
                {saving ? '保存中...' : '保存拆分与原值分摊'}
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
