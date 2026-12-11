import React, { useEffect, useMemo, useState } from 'react';
import { ArrowUpRight, CheckCircle2, GitBranch, Landmark, RefreshCw, Wrench } from 'lucide-react';
import type { MedicalEquipment } from '../../types';
import {
  COMPONENT_ROLE_LABELS,
  NON_FIXED_REASON_LABELS,
  RELATION_TYPE_LABELS,
  type EquipmentFinanceIndexEntry
} from '../../types/financeFixedAssetTypes';

interface EquipmentFinanceCardSectionProps {
  equipmentId: string;
  allEquipment?: MedicalEquipment[];
  onSelectEquipment?: (item: MedicalEquipment) => void;
}

const fmtCurrency = (v: number) =>
  `¥${(Number(v) || 0).toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

export const EquipmentFinanceCardSection: React.FC<EquipmentFinanceCardSectionProps> = ({
  equipmentId,
  allEquipment,
  onSelectEquipment
}) => {
  const [entry, setEntry] = useState<EquipmentFinanceIndexEntry | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadEntry = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(
        `/api/finance-fixed-assets/equipment-index?equipmentId=${encodeURIComponent(equipmentId)}`
      );
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json.error || '查询财务卡片失败');
      }
      setEntry(json.data || null);
    } catch (err: any) {
      setError(err?.message || '暂无法获取财务固定资产映射');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (!equipmentId) return;
    void loadEntry();
  }, [equipmentId]);

  const eqMap = useMemo(
    () => new Map((allEquipment || []).map(e => [e.id, e])),
    [allEquipment]
  );

  const jumpToFinanceLedger = () => {
    window.dispatchEvent(
      new CustomEvent('medtech:navigate-tab', { detail: { tab: 'fixed_asset_ledger' } })
    );
  };

  return (
    <div className="p-4 rounded-xl border border-[var(--app-border)] bg-[var(--app-surface)] text-[var(--app-text)] space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Landmark className="w-4 h-4 text-[var(--app-accent)] shrink-0" />
          <h4 className="text-sm font-semibold">关联财务固定资产卡片与账实对账</h4>
        </div>
        <div className="flex items-center gap-2 text-xs">
          {error && (
            <button
              type="button"
              onClick={() => void loadEntry()}
              className="text-[var(--app-text-muted)] hover:text-[var(--app-text)] inline-flex items-center gap-1 cursor-pointer"
            >
              <RefreshCw className="w-3 h-3" />
              重试
            </button>
          )}
          <button
            type="button"
            onClick={jumpToFinanceLedger}
            className="text-[var(--app-accent)] hover:underline inline-flex items-center gap-0.5 cursor-pointer whitespace-nowrap"
          >
            前往固定资产对账中心
            <ArrowUpRight className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {loading ? (
        <div className="h-16 rounded-lg bg-[var(--app-bg)] animate-pulse" />
      ) : error ? (
        <div className="text-xs text-[var(--app-text-muted)]">{error}</div>
      ) : !entry || entry.cards.length === 0 ? (
        <div className="p-3 rounded-lg border border-[var(--app-border)] bg-[var(--app-bg)]/50 text-xs flex flex-wrap items-center justify-between gap-2">
          {entry?.reconciliationStatus === 'exempt_non_fixed' && entry.classification ? (
            <div className="space-y-0.5">
              <div className="font-medium text-emerald-600 dark:text-emerald-400">
                已标定合规非固资 · {NON_FIXED_REASON_LABELS[entry.classification.reason]}
              </div>
              {entry.classification.note && (
                <div className="text-[11px] text-[var(--app-text-muted)]">
                  说明：{entry.classification.note}
                </div>
              )}
            </div>
          ) : (
            <div className="space-y-0.5">
              <div className="font-medium text-amber-600 dark:text-amber-400">
                当前未关联财务固定资产卡片（有物无账待核查）
              </div>
              <div className="text-[11px] text-[var(--app-text-muted)]">
                可在「固定资产」模块建立 1:1 / 1:N 成套拆分关联，或标定为低值非固资/投放/捐赠设备
              </div>
            </div>
          )}
        </div>
      ) : (
        <div className="space-y-2.5">
          {entry.cards.map(c => (
            <div
              key={c.linkId}
              className="p-3 rounded-lg border border-[var(--app-border)] bg-[var(--app-bg)]/50 space-y-2 text-xs"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2 font-mono tabular-nums">
                  <span className="font-semibold text-[var(--app-text)]">{c.cardNo}</span>
                  <span className="text-[var(--app-text-muted)]">·</span>
                  <span className="font-sans font-medium">{c.assetName}</span>
                </div>
                <div className="flex items-center gap-1.5 text-[11px]">
                  <span className="text-[var(--app-accent)] font-medium">
                    {RELATION_TYPE_LABELS[c.relationType]}
                  </span>
                  <span className="text-[var(--app-text-muted)]">·</span>
                  <span className="text-[var(--app-text-muted)]">
                    {COMPONENT_ROLE_LABELS[c.componentRole]}
                  </span>
                  {c.allocationBalanced && (
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500 ml-0.5" />
                  )}
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-1 font-mono tabular-nums">
                <div>
                  <div className="text-[11px] font-sans text-[var(--app-text-muted)]">卡片总原值</div>
                  <div className="font-medium mt-0.5">{fmtCurrency(c.originalValue)}</div>
                </div>
                <div>
                  <div className="text-[11px] font-sans text-[var(--app-text-muted)]">本机分摊原值</div>
                  <div className="font-semibold text-emerald-600 dark:text-emerald-400 mt-0.5">
                    {fmtCurrency(c.allocatedAmount)} ({c.allocationRatio}%)
                  </div>
                </div>
                <div>
                  <div className="text-[11px] font-sans text-[var(--app-text-muted)]">卡片账面净值</div>
                  <div className="font-medium mt-0.5">{fmtCurrency(c.netBookValue)}</div>
                </div>
                <div>
                  <div className="text-[11px] font-sans text-[var(--app-text-muted)]">整套维修归集</div>
                  <div className="font-medium mt-0.5 inline-flex items-center gap-1">
                    <Wrench className="w-3 h-3 text-[var(--app-text-muted)]" />
                    {c.totalBundleRepairCount}次 / ¥{c.totalBundleRepairCost.toLocaleString()}
                  </div>
                </div>
              </div>

              {c.siblingEquipments.length > 0 && (
                <div className="pt-2 border-t border-[var(--app-border)] space-y-1">
                  <div className="text-[11px] text-[var(--app-text-muted)] flex items-center gap-1">
                    <GitBranch className="w-3 h-3" />
                    <span>同属本财务卡片的成套关联组件（{c.siblingEquipments.length} 台）：</span>
                  </div>
                  <div className="flex flex-wrap gap-x-3 gap-y-1 text-[11px]">
                    {c.siblingEquipments.map(sib => {
                      const target = eqMap.get(sib.equipmentId);
                      return target && onSelectEquipment ? (
                        <button
                          key={sib.equipmentId}
                          type="button"
                          onClick={() => onSelectEquipment(target)}
                          className="text-[var(--app-accent)] hover:underline cursor-pointer"
                        >
                          {sib.name}（{COMPONENT_ROLE_LABELS[sib.componentRole]} · {sib.allocationRatio}%）
                        </button>
                      ) : (
                        <span key={sib.equipmentId} className="text-[var(--app-text-muted)]">
                          {sib.name}（{COMPONENT_ROLE_LABELS[sib.componentRole]} · {sib.allocationRatio}%）
                        </span>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
