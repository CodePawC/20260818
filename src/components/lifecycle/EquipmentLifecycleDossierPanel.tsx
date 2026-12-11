import React, { useState, useEffect, useCallback } from 'react';
import {
  CheckCircle2,
  Clock,
  AlertCircle,
  RefreshCw,
  Download,
  FileCheck2,
  Plus,
  Loader2,
  ArrowRight,
  CircleDashed
} from 'lucide-react';
import type { MedicalEquipment } from '../../types';
import type {
  DossierStageState,
  EquipmentLifecycleDossierPayload,
  EquipmentLifecycleDossierStage
} from '../../types/lifecycleLoopTypes';

interface EquipmentLifecycleDossierPanelProps {
  equipment: MedicalEquipment;
  onOpenAcceptance?: () => void;
  onOpenRepair?: () => void;
  onDossierLoaded?: (dossier: EquipmentLifecycleDossierPayload) => void;
}

function escapeCsvCell(val: unknown): string {
  const s = String(val ?? '');
  const safe = /^[=+\-@]/.test(s) ? `'${s}` : s;
  return `"${safe.replace(/"/g, '""')}"`;
}

function getStageColorClasses(state: DossierStageState, isSelected: boolean): string {
  if (isSelected) {
    return 'border-slate-900 bg-slate-900 text-white';
  }
  switch (state) {
    case 'completed':
      return 'border-slate-200 bg-white hover:border-emerald-400 text-slate-900';
    case 'in_progress':
      return 'border-blue-200 bg-blue-50/40 hover:border-blue-400 text-slate-900';
    case 'warning':
      return 'border-rose-300 bg-rose-50/50 hover:border-rose-400 text-slate-900';
    case 'pending':
      return 'border-amber-200 bg-amber-50/30 hover:border-amber-400 text-slate-900';
    default:
      return 'border-slate-200 bg-slate-50/60 hover:border-slate-300 text-slate-600';
  }
}

export const EquipmentLifecycleDossierPanel: React.FC<EquipmentLifecycleDossierPanelProps> = ({
  equipment,
  onOpenAcceptance,
  onOpenRepair,
  onDossierLoaded
}) => {
  const [dossier, setDossier] = useState<EquipmentLifecycleDossierPayload | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const [selectedStageKey, setSelectedStageKey] = useState<EquipmentLifecycleDossierStage['key'] | null>(null);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [actionFeedback, setActionFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const fetchDossier = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/lifecycle/equipment/${encodeURIComponent(equipment.id)}/dossier`);
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json?.success || !json.data) {
        throw new Error(json?.error || '读取单机全生命周期档案失败');
      }
      const payload = json.data as EquipmentLifecycleDossierPayload;
      setDossier(payload);
      onDossierLoaded?.(payload);
    } catch (err: any) {
      setError(err?.message || '网络异常，请稍后重试');
    } finally {
      setLoading(false);
    }
  }, [equipment.id, onDossierLoaded]);

  useEffect(() => {
    setSelectedStageKey(null);
    setActionFeedback(null);
    void fetchDossier();
  }, [fetchDossier]);

  const handleCreateInboundVoucher = async () => {
    setBusyAction('create_inbound_voucher');
    setActionFeedback(null);
    try {
      const res = await fetch('/api/fixed-asset-inbound/vouchers', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          equipmentId: equipment.id,
          valuationBasis: 'medical_specialized',
          fundingSource: '医院自筹'
        })
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json?.success) {
        throw new Error(json?.error || '生成固定资产入库判定单失败');
      }
      setActionFeedback({
        type: 'success',
        text: `已生成标准固定资产入库判定单 ${json.data?.voucherNo || ''}（${json.data?.decisionLabel || '已判定'}）`
      });
      if (json.updatedEquipment) {
        window.dispatchEvent(
          new CustomEvent('medtech:equipment-updated', { detail: { equipment: json.updatedEquipment } })
        );
      }
      await fetchDossier();
    } catch (err: any) {
      setActionFeedback({ type: 'error', text: err?.message || '操作失败，请检查权限后重试' });
    } finally {
      setBusyAction(null);
    }
  };

  const handleCreateReplacementDemand = async () => {
    setBusyAction('create_replacement_demand');
    setActionFeedback(null);
    try {
      const ratio = dossier?.linkedRecords.repairTco.repairToPriceRatioPct || 0;
      const isScrap = equipment.status === '停用/报废' || Boolean(dossier?.linkedRecords.scrapOrder);
      const res = await fetch('/api/lifecycle/replacement-demands', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          targetFiscalYear: new Date().getFullYear() + 1,
          source: isScrap ? 'scrap_deregistered' : 'high_repair_ratio',
          sourceEquipmentId: equipment.id,
          sourceEquipmentName: equipment.name,
          sourceAssetNo: equipment.assetNo || equipment.id,
          sourceScrapOrderId: dossier?.linkedRecords.scrapOrder?.id,
          department: equipment.department,
          targetEquipmentName: `${equipment.name}（更新替代）`,
          targetCount: 1,
          estimatedBudget: Math.max(50000, Math.round(equipment.purchasePrice || 100000)),
          priority: isScrap || ratio >= 50 ? 'high' : 'normal',
          reason: isScrap
            ? `原设备【${equipment.name}】已停用/报废，由单机全生命周期档案自动回流下期更新预算。`
            : `原设备累计维保费用占原值达 ${ratio}%，已超经济维修阈值，建议纳入下年度设备更新预算。`
        })
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json?.success) {
        throw new Error(json?.error || '生成下期更新需求失败');
      }
      setActionFeedback({
        type: 'success',
        text: `已将本设备回流至下期更新需求池（单号 ${json.data?.id || ''}），可在「年度预算与更新闭环」挂接预算并发起申购。`
      });
      await fetchDossier();
    } catch (err: any) {
      setActionFeedback({ type: 'error', text: err?.message || '回流需求失败' });
    } finally {
      setBusyAction(null);
    }
  };

  const handleExportAuditCsv = () => {
    if (!dossier) return;
    const headers = ['环序', '全生命周期环节', '当前闭环状态', '关键结论/主题', '关联合同/单据号', '时间节点', '核查明细'];
    const rows = dossier.stages.map(s => [
      s.stepNo,
      s.label,
      s.stateLabel,
      s.headline,
      s.docRef || '-',
      s.dateLabel || '-',
      s.summary
    ]);
    const csvLines = [
      [
        '设备名称',
        dossier.equipmentName,
        '资产编号',
        dossier.assetNo,
        '归属科室',
        dossier.department,
        '资产原值(元)',
        dossier.purchasePrice,
        '闭环完成度',
        `${dossier.completedStageCount}/${dossier.totalStageCount} (${dossier.closureScorePct}%)`
      ]
        .map(escapeCsvCell)
        .join(','),
      '',
      headers.map(escapeCsvCell).join(','),
      ...rows.map(r => r.map(escapeCsvCell).join(','))
    ];
    const blob = new Blob(['\uFEFF' + csvLines.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `全生命周期十环审计档案_${dossier.assetNo}_${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const selectedStage = dossier?.stages.find(s => s.key === selectedStageKey) || null;

  return (
    <div className="bg-white rounded-xl border border-slate-200 p-4 sm:p-5 space-y-4">
      {/* 顶部摘要栏 */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 border-b border-slate-200 pb-3.5">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <h4 className="text-sm font-bold text-slate-900">单机十环全生命周期全景档案</h4>
            {dossier && (
              <span className="text-xs text-slate-500">
                当前阶段：{dossier.currentPhaseLabel}
                {' · '}
                <span className="font-mono tabular-nums font-semibold text-slate-800">
                  已闭环 {dossier.completedStageCount} / {dossier.totalStageCount} 环 ({dossier.closureScorePct}%)
                </span>
              </span>
            )}
          </div>
          <p className="text-xs text-slate-500">
            实时聚合本设备的年度预算、申购论证、合同发票、四步验收、固定资产建卡、临床培训、开机使用、计量维保与报废更新回流数据
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0 flex-wrap">
          <button
            type="button"
            onClick={() => void fetchDossier()}
            disabled={loading}
            className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-white hover:bg-slate-50 border border-slate-200 rounded-lg inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            刷新穿透
          </button>
          <button
            type="button"
            onClick={handleExportAuditCsv}
            disabled={!dossier}
            className="px-3 py-1.5 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 disabled:bg-slate-300 rounded-lg inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            导出十环审计清单
          </button>
        </div>
      </div>

      {actionFeedback && (
        <div
          className={`px-3.5 py-2.5 rounded-lg border text-xs flex items-center justify-between gap-2 ${
            actionFeedback.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
              : 'bg-rose-50 border-rose-200 text-rose-800'
          }`}
        >
          <span>{actionFeedback.text}</span>
          <button
            type="button"
            onClick={() => setActionFeedback(null)}
            className="text-current opacity-70 hover:opacity-100 font-medium cursor-pointer whitespace-nowrap"
          >
            关闭
          </button>
        </div>
      )}

      {error ? (
        <div className="p-4 rounded-lg bg-rose-50 border border-rose-200 text-xs text-rose-700 flex items-center justify-between">
          <span>{error}</span>
          <button
            type="button"
            onClick={() => void fetchDossier()}
            className="px-2.5 py-1 bg-white border border-rose-200 rounded font-medium cursor-pointer"
          >
            重试
          </button>
        </div>
      ) : loading && !dossier ? (
        <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5">
          {Array.from({ length: 10 }).map((_, idx) => (
            <div key={idx} className="h-24 rounded-lg bg-slate-100 animate-pulse" />
          ))}
        </div>
      ) : dossier ? (
        <>
          {/* 十环全景矩阵（2 行 × 5 列） */}
          <div className="grid grid-cols-2 md:grid-cols-5 gap-2.5">
            {dossier.stages.map(stage => {
              const isSelected = selectedStageKey === stage.key;
              return (
                <button
                  key={stage.key}
                  type="button"
                  onClick={() => setSelectedStageKey(prev => (prev === stage.key ? null : stage.key))}
                  className={`text-left p-3 rounded-lg border transition-colors cursor-pointer flex flex-col justify-between min-h-[96px] ${getStageColorClasses(
                    stage.state,
                    isSelected
                  )}`}
                >
                  <div className="flex items-center justify-between gap-1.5">
                    <span
                      className={`text-[11px] font-semibold truncate ${
                        isSelected ? 'text-slate-200' : 'text-slate-700'
                      }`}
                    >
                      {String(stage.stepNo).padStart(2, '0')}. {stage.label}
                    </span>
                    {stage.state === 'completed' ? (
                      <CheckCircle2
                        className={`w-3.5 h-3.5 shrink-0 ${isSelected ? 'text-emerald-400' : 'text-emerald-600'}`}
                      />
                    ) : stage.state === 'warning' ? (
                      <AlertCircle
                        className={`w-3.5 h-3.5 shrink-0 ${isSelected ? 'text-rose-400' : 'text-rose-600'}`}
                      />
                    ) : stage.state === 'in_progress' ? (
                      <Clock
                        className={`w-3.5 h-3.5 shrink-0 ${isSelected ? 'text-blue-300' : 'text-blue-600'}`}
                      />
                    ) : (
                      <CircleDashed
                        className={`w-3.5 h-3.5 shrink-0 ${isSelected ? 'text-slate-400' : 'text-slate-400'}`}
                      />
                    )}
                  </div>

                  <div className="mt-1.5 space-y-0.5">
                    <div
                      className={`text-xs font-semibold truncate ${
                        isSelected
                          ? 'text-white'
                          : stage.state === 'warning'
                          ? 'text-rose-700'
                          : stage.state === 'completed'
                          ? 'text-emerald-700'
                          : stage.state === 'in_progress'
                          ? 'text-blue-700'
                          : 'text-slate-700'
                      }`}
                    >
                      {stage.stateLabel}
                    </div>
                    <div
                      className={`text-[11px] truncate ${isSelected ? 'text-slate-300' : 'text-slate-500'}`}
                      title={stage.headline}
                    >
                      {stage.headline}
                    </div>
                  </div>
                </button>
              );
            })}
          </div>

          {/* 选中环节穿透详情区 */}
          {selectedStage && (
            <div className="p-3.5 rounded-lg bg-slate-50 border border-slate-200 space-y-2.5 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="font-semibold text-slate-900">
                  第 {selectedStage.stepNo} 环 · {selectedStage.label}（{selectedStage.stateLabel}）
                </div>
                {selectedStage.docRef && (
                  <span className="font-mono text-[11px] text-slate-600">
                    关联单号：{selectedStage.docRef}
                  </span>
                )}
              </div>
              <div className="text-slate-700 leading-relaxed">{selectedStage.summary}</div>

              {/* 针对关键环节展示穿透明细 */}
              {selectedStage.key === 'contract_invoice' && dossier.linkedRecords.invoices.length > 0 && (
                <div className="pt-2 border-t border-slate-200 space-y-1">
                  <div className="text-[11px] font-semibold text-slate-600">已核销电子发票明细</div>
                  {dossier.linkedRecords.invoices.map(inv => (
                    <div
                      key={inv.id}
                      className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono tabular-nums text-slate-700"
                    >
                      <span>
                        发票 {inv.invoiceNumber} · {inv.invoiceDate}
                      </span>
                      <span>
                        ¥{inv.totalAmount.toLocaleString()} · {inv.paymentStatus}
                        {inv.paymentVoucherNo ? ` (${inv.paymentVoucherNo})` : ''}
                      </span>
                    </div>
                  ))}
                </div>
              )}

              {selectedStage.key === 'fixed_asset_inbound' && dossier.linkedRecords.fixedAssetVoucher && (
                <div className="pt-2 border-t border-slate-200 grid grid-cols-2 sm:grid-cols-4 gap-2 text-[11px]">
                  <div>
                    <span className="text-slate-500 block">固资入库单号</span>
                    <span className="font-mono font-semibold text-slate-900">
                      {dossier.linkedRecords.fixedAssetVoucher.voucherNo}
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-500 block">国标分类与折旧</span>
                    <span className="font-mono text-slate-900">
                      {dossier.linkedRecords.fixedAssetVoucher.gbCategoryCode} ·{' '}
                      {dossier.linkedRecords.fixedAssetVoucher.depreciationYears}年
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-500 block">财务国资卡片号</span>
                    <span className="font-mono font-semibold text-emerald-700">
                      {dossier.linkedRecords.fixedAssetVoucher.financeAssetCardNo || '待财务回写'}
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-500 block">会计凭证号</span>
                    <span className="font-mono text-slate-900">
                      {dossier.linkedRecords.fixedAssetVoucher.accountingVoucherNo || '待财务回写'}
                    </span>
                  </div>
                </div>
              )}

              {selectedStage.key === 'training_auth' && dossier.linkedRecords.training.authorizedStaff.length > 0 && (
                <div className="pt-2 border-t border-slate-200 space-y-1">
                  <div className="text-[11px] font-semibold text-slate-600">考核合格持证上岗人员清单</div>
                  <div className="flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-slate-700">
                    {dossier.linkedRecords.training.authorizedStaff.map((st, idx) => (
                      <span key={`${st.name}-${idx}`}>
                        {st.name}（{st.department}
                        {st.certNo ? ` · 证号 ${st.certNo}` : ''}）
                      </span>
                    ))}
                  </div>
                </div>
              )}

              {selectedStage.key === 'clinical_usage' && dossier.linkedRecords.usage.recentLogs.length > 0 && (
                <div className="pt-2 border-t border-slate-200 space-y-1">
                  <div className="text-[11px] font-semibold text-slate-600">最近临床开机自检记录</div>
                  {dossier.linkedRecords.usage.recentLogs.map(log => (
                    <div
                      key={log.id}
                      className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-700"
                    >
                      <span className="font-mono tabular-nums">
                        {log.logDate} {log.shift} · {log.operatorName}
                      </span>
                      <span className="font-mono tabular-nums">
                        运行 {log.runHours}h · 服务 {log.examCount} 人次 · 自检
                        {log.preUseCheckPassed ? '合格' : '异常'}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* 闭环补齐与联动快捷动作条 */}
          <div className="pt-2 border-t border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
            <div className="text-xs text-slate-600">
              <span className="font-semibold text-slate-800">闭环诊断建议：</span>
              {dossier.nextRecommendations[0]?.title} — {dossier.nextRecommendations[0]?.detail}
            </div>

            <div className="flex items-center gap-2 shrink-0 flex-wrap">
              {dossier.nextRecommendations.some(r => r.actionType === 'open_acceptance') && onOpenAcceptance && (
                <button
                  type="button"
                  onClick={onOpenAcceptance}
                  className="px-3 py-1.5 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-lg inline-flex items-center gap-1 whitespace-nowrap cursor-pointer"
                >
                  <FileCheck2 className="w-3.5 h-3.5" />
                  办理四步验收转固
                </button>
              )}

              {dossier.nextRecommendations.some(r => r.actionType === 'create_inbound_voucher') && (
                <button
                  type="button"
                  disabled={busyAction === 'create_inbound_voucher'}
                  onClick={() => void handleCreateInboundVoucher()}
                  className="px-3 py-1.5 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-700 disabled:bg-slate-300 rounded-lg inline-flex items-center gap-1 whitespace-nowrap cursor-pointer"
                >
                  {busyAction === 'create_inbound_voucher' ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Plus className="w-3.5 h-3.5" />
                  )}
                  一键生成固资入库单
                </button>
              )}

              {dossier.nextRecommendations.some(r => r.actionType === 'create_replacement_demand') && (
                <button
                  type="button"
                  disabled={busyAction === 'create_replacement_demand'}
                  onClick={() => void handleCreateReplacementDemand()}
                  className="px-3 py-1.5 text-xs font-semibold text-amber-800 bg-amber-50 hover:bg-amber-100 border border-amber-300 rounded-lg inline-flex items-center gap-1 whitespace-nowrap cursor-pointer"
                >
                  {busyAction === 'create_replacement_demand' ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <ArrowRight className="w-3.5 h-3.5" />
                  )}
                  纳入下期更新预算池
                </button>
              )}

              {onOpenRepair && (
                <button
                  type="button"
                  onClick={onOpenRepair}
                  className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg whitespace-nowrap cursor-pointer"
                >
                  登记维修工单
                </button>
              )}
            </div>
          </div>
        </>
      ) : null}
    </div>
  );
};
