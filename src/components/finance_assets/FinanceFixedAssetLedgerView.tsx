import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Check,
  CheckCircle2,
  ExternalLink,
  FileSpreadsheet,
  GitBranch,
  Link2,
  Pencil,
  Plus,
  RefreshCw,
  RotateCcw,
  Scale,
  Search,
  Sparkles,
  Trash2,
  Upload,
  Wrench,
  X
} from 'lucide-react';
import type { ActiveTab, AuthUser, DepartmentMaster, MedicalEquipment } from '../../types';
import {
  AUDIT_RESOLUTION_LABELS,
  BOOK_STATUS_LABELS,
  COMPONENT_ROLE_LABELS,
  NON_FIXED_REASON_LABELS,
  RELATION_TYPE_LABELS,
  type EnrichedFinanceCard,
  type FinanceAssetBookStatus,
  type FinanceCardAuditResolution,
  type FinanceFixedAssetOverviewPayload,
  type FinanceMatchSuggestion,
  type NonFixedAssetReason,
  type UnmatchedEquipmentRow
} from '../../types/financeFixedAssetTypes';
import {
  canApproveFinanceOrAuditByPolicy,
  canManageMasterDataByPolicy
} from '../../utils/rbacPolicy';
import { FinanceExcelImportModal } from './FinanceExcelImportModal';
import { BundleAllocationDrawer } from './BundleAllocationDrawer';
import { JointReconciliationExportModal } from './JointReconciliationExportModal';

interface FinanceFixedAssetLedgerViewProps {
  currentUser: AuthUser;
  allEquipment: MedicalEquipment[];
  departments: DepartmentMaster[];
  onRefreshEquipment?: () => void;
  onViewEquipmentDetails?: (equipment: MedicalEquipment) => void;
  onNavigateTab?: (tab: ActiveTab) => void;
}

type WorkspaceSubTab = 'cards' | 'matching' | 'discrepancies' | 'bundles';

const formatCurrency = (val: number) =>
  `¥${(Number(val) || 0).toLocaleString('zh-CN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  })}`;

export const FinanceFixedAssetLedgerView: React.FC<FinanceFixedAssetLedgerViewProps> = ({
  currentUser,
  allEquipment,
  departments,
  onRefreshEquipment,
  onViewEquipmentDetails,
  onNavigateTab
}) => {
  const [overview, setOverview] = useState<FinanceFixedAssetOverviewPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [busyKey, setBusyKey] = useState<string | null>(null);

  const [subTab, setSubTab] = useState<WorkspaceSubTab>('cards');
  const [discrepancyTab, setDiscrepancyTab] = useState<'book_only' | 'asset_only'>('book_only');
  const [matchingFilter, setMatchingFilter] = useState<'all' | 'one_to_one' | 'one_to_many_bundle' | 'many_to_one_upgrade'>('all');

  // Cards table filters
  const [keyword, setKeyword] = useState('');
  const [deptFilter, setDeptFilter] = useState('ALL');
  const [statusFilter, setStatusFilter] = useState<'all' | 'matched' | 'unmatched' | 'unbalanced'>('all');
  const [relationFilter, setRelationFilter] = useState<'all' | 'one_to_one' | 'one_to_many_bundle' | 'many_to_one_upgrade'>('all');

  // Asset-without-book filters & batch selection
  const [assetOnlyFilter, setAssetOnlyFilter] = useState<'pending' | 'exempt' | 'all'>('pending');
  const [assetOnlySearch, setAssetOnlySearch] = useState('');
  const [selectedUnmatchedIds, setSelectedUnmatchedIds] = useState<string[]>([]);
  const [batchReason, setBatchReason] = useState<NonFixedAssetReason>('low_value_non_fixed');
  const [batchReasonNote, setBatchReasonNote] = useState('');

  // Modals & Drawers
  const [showImportModal, setShowImportModal] = useState(false);
  const [showExportModal, setShowExportModal] = useState(false);
  const [allocationCardId, setAllocationCardId] = useState<string | null>(null);
  const [editingCard, setEditingCard] = useState<EnrichedFinanceCard | null>(null);
  const [showCreateCardModal, setShowCreateCardModal] = useState(false);

  // Quick bind modal for 「有物无账」 equipment -> bind to any existing finance card
  const [quickBindEquipment, setQuickBindEquipment] = useState<UnmatchedEquipmentRow | null>(null);
  const [quickBindSearch, setQuickBindSearch] = useState('');

  // Card form state
  const [formCardNo, setFormCardNo] = useState('');
  const [formAssetName, setFormAssetName] = useState('');
  const [formModel, setFormModel] = useState('');
  const [formManufacturer, setFormManufacturer] = useState('');
  const [formSn, setFormSn] = useState('');
  const [formOriginalValue, setFormOriginalValue] = useState('');
  const [formAccDep, setFormAccDep] = useState('');
  const [formNetValue, setFormNetValue] = useState('');
  const [formAccountingDate, setFormAccountingDate] = useState('');
  const [formDepartment, setFormDepartment] = useState('');
  const [formLocation, setFormLocation] = useState('');
  const [formVoucherNo, setFormVoucherNo] = useState('');
  const [formFundingSource, setFormFundingSource] = useState('医院自筹');
  const [formBookStatus, setFormBookStatus] = useState<FinanceAssetBookStatus>('in_use');
  const [formAuditResolution, setFormAuditResolution] = useState<FinanceCardAuditResolution>('unreviewed');
  const [formAuditNote, setFormAuditNote] = useState('');

  const canManage = useMemo(
    () => canApproveFinanceOrAuditByPolicy(currentUser) || canManageMasterDataByPolicy(currentUser),
    [currentUser]
  );

  const showMessage = useCallback((type: 'success' | 'error', text: string) => {
    setToast({ type, text });
    window.setTimeout(() => {
      setToast(prev => (prev?.text === text ? null : prev));
    }, 4500);
  }, []);

  const fetchOverview = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch('/api/finance-fixed-assets/overview');
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json.error || '加载财务固定资产账目失败');
      }
      setOverview(json.data);
    } catch (err: any) {
      setError(err?.message || '无法加载财务固定资产数据');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void fetchOverview();
  }, [fetchOverview]);

  const deptOptions = useMemo(() => {
    const set = new Set<string>();
    departments.forEach(d => {
      if (d?.name) set.add(d.name);
    });
    overview?.cards.forEach(c => {
      if (c.department) set.add(c.department);
    });
    return Array.from(set).sort();
  }, [departments, overview]);

  const eqById = useMemo(() => new Map(allEquipment.map(e => [e.id, e])), [allEquipment]);

  const activeAllocationCard = useMemo(
    () => (allocationCardId && overview ? overview.cards.find(c => c.id === allocationCardId) || null : null),
    [allocationCardId, overview]
  );

  const filteredCards = useMemo(() => {
    if (!overview) return [];
    const q = keyword.trim().toLowerCase();
    return overview.cards.filter(card => {
      if (deptFilter !== 'ALL' && card.department !== deptFilter) return false;
      if (statusFilter === 'matched' && card.links.length === 0) return false;
      if (statusFilter === 'unmatched' && card.links.length > 0) return false;
      if (statusFilter === 'unbalanced' && card.reconciliationStatus !== 'matched_unbalanced') return false;
      if (relationFilter !== 'all' && card.effectiveRelationType !== relationFilter) return false;
      if (q) {
        const linkedNames = card.links
          .map(l => `${l.equipmentName} ${l.equipmentSn || ''} ${l.equipmentRegistrationNo || ''}`)
          .join(' ');
        const hay = `${card.cardNo} ${card.assetName} ${card.model || ''} ${card.sn || ''} ${card.department} ${card.voucherNo || ''} ${linkedNames}`.toLowerCase();
        if (!q.split(/\s+/).every(tok => hay.includes(tok))) return false;
      }
      return true;
    });
  }, [overview, keyword, deptFilter, statusFilter, relationFilter]);

  const filteredSuggestions = useMemo(() => {
    if (!overview) return [];
    if (matchingFilter === 'all') return overview.suggestions;
    return overview.suggestions.filter(s => s.suggestionType === matchingFilter);
  }, [overview, matchingFilter]);

  const bookWithoutAssetCards = useMemo(
    () => (overview ? overview.cards.filter(c => c.links.length === 0) : []),
    [overview]
  );

  const filteredAssetWithoutBook = useMemo(() => {
    if (!overview) return [];
    const q = assetOnlySearch.trim().toLowerCase();
    return overview.unmatchedEquipments.filter(eq => {
      const isExempt = Boolean(
        eq.classification && eq.classification.reason !== 'suspected_missing_card'
      );
      if (assetOnlyFilter === 'pending' && isExempt) return false;
      if (assetOnlyFilter === 'exempt' && !isExempt) return false;
      if (q) {
        const hay = `${eq.name} ${eq.model || ''} ${eq.sn || ''} ${eq.registrationNo || ''} ${eq.department} ${eq.assetNo || ''}`.toLowerCase();
        if (!q.split(/\s+/).every(tok => hay.includes(tok))) return false;
      }
      return true;
    });
  }, [overview, assetOnlyFilter, assetOnlySearch]);

  const bundleAndUpgradeCards = useMemo(
    () =>
      overview
        ? overview.cards.filter(
            c =>
              c.effectiveRelationType === 'one_to_many_bundle' ||
              c.effectiveRelationType === 'many_to_one_upgrade'
          )
        : [],
    [overview]
  );

  const openCreateModal = () => {
    setEditingCard(null);
    setFormCardNo('');
    setFormAssetName('');
    setFormModel('');
    setFormManufacturer('');
    setFormSn('');
    setFormOriginalValue('');
    setFormAccDep('0');
    setFormNetValue('');
    setFormAccountingDate(new Date().toISOString().slice(0, 10));
    setFormDepartment(deptOptions[0] || '医学影像科');
    setFormLocation('');
    setFormVoucherNo('');
    setFormFundingSource('医院自筹');
    setFormBookStatus('in_use');
    setFormAuditResolution('unreviewed');
    setFormAuditNote('');
    setShowCreateCardModal(true);
  };

  const openEditModal = (card: EnrichedFinanceCard) => {
    setEditingCard(card);
    setFormCardNo(card.cardNo);
    setFormAssetName(card.assetName);
    setFormModel(card.model || '');
    setFormManufacturer(card.manufacturer || '');
    setFormSn(card.sn || '');
    setFormOriginalValue(String(card.originalValue));
    setFormAccDep(String(card.accumulatedDepreciation));
    setFormNetValue(String(card.netBookValue));
    setFormAccountingDate(card.accountingDate || '');
    setFormDepartment(card.department);
    setFormLocation(card.location || '');
    setFormVoucherNo(card.voucherNo || '');
    setFormFundingSource(card.fundingSource || '医院自筹');
    setFormBookStatus(card.bookStatus);
    setFormAuditResolution(card.auditResolution || 'unreviewed');
    setFormAuditNote(card.auditNote || '');
    setShowCreateCardModal(true);
  };

  const handleSaveCard = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusyKey('save-card');
    try {
      const origVal = Number(formOriginalValue);
      const accDep = Number(formAccDep) || 0;
      const netVal = formNetValue.trim() !== '' ? Number(formNetValue) : Math.max(0, origVal - accDep);
      const payload = {
        cardNo: formCardNo.trim(),
        assetName: formAssetName.trim(),
        model: formModel.trim(),
        manufacturer: formManufacturer.trim(),
        sn: formSn.trim(),
        originalValue: origVal,
        accumulatedDepreciation: accDep,
        netBookValue: netVal,
        accountingDate: formAccountingDate.trim(),
        department: formDepartment.trim(),
        location: formLocation.trim(),
        voucherNo: formVoucherNo.trim(),
        fundingSource: formFundingSource.trim(),
        bookStatus: formBookStatus,
        auditResolution: formAuditResolution,
        auditNote: formAuditNote.trim()
      };
      const url = editingCard
        ? `/api/finance-fixed-assets/cards/${encodeURIComponent(editingCard.id)}`
        : '/api/finance-fixed-assets/cards';
      const res = await fetch(url, {
        method: editingCard ? 'PUT' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
      const json = await res.json();
      if (!res.ok || !json.success) throw new Error(json.error || '保存卡片失败');
      setOverview(json.data);
      setShowCreateCardModal(false);
      showMessage('success', editingCard ? `已更新财务卡片 ${payload.cardNo}` : `已新增财务卡片 ${payload.cardNo}`);
      onRefreshEquipment?.();
    } catch (err: any) {
      showMessage('error', err?.message || '保存卡片失败');
    } finally {
      setBusyKey(null);
    }
  };

  const handleDeleteCard = async (card: EnrichedFinanceCard) => {
    setBusyKey(`del-${card.id}`);
    try {
      const res = await fetch(`/api/finance-fixed-assets/cards/${encodeURIComponent(card.id)}`, {
        method: 'DELETE'
      });
      const json = await res.json();
      if (!res.ok || !json.success) throw new Error(json.error || '删除失败');
      setOverview(json.data);
      showMessage('success', `已删除财务卡片 ${card.cardNo}`);
      onRefreshEquipment?.();
    } catch (err: any) {
      showMessage('error', err?.message || '删除失败');
    } finally {
      setBusyKey(null);
    }
  };

  const handleSyncFromInbound = async () => {
    setBusyKey('sync-inbound');
    try {
      const res = await fetch('/api/finance-fixed-assets/sync-from-inbound', { method: 'POST' });
      const json = await res.json();
      if (!res.ok || !json.success) throw new Error(json.error || '同步失败');
      setOverview(json.data);
      showMessage(
        'success',
        `已从固定资产入库单同步 ${json.syncedCount} 张卡片，新增自动关联 ${json.linkedCount} 条`
      );
      onRefreshEquipment?.();
    } catch (err: any) {
      showMessage('error', err?.message || '同步失败');
    } finally {
      setBusyKey(null);
    }
  };

  const handleConfirmSuggestion = async (sug: FinanceMatchSuggestion) => {
    setBusyKey(`confirm-${sug.id}`);
    try {
      const card = sug.cards[0];
      const items = sug.equipments.map(eq => ({
        cardId: card.id,
        equipmentId: eq.id,
        relationType: sug.suggestionType,
        componentRole: eq.suggestedRole,
        allocatedAmount: eq.suggestedAmount,
        allocationRatio: eq.suggestedRatio,
        matchSource: 'auto_confirmed' as const,
        confidenceScore: sug.confidence,
        matchReasons: sug.reasons
      }));
      const res = await fetch('/api/finance-fixed-assets/mappings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ items })
      });
      const json = await res.json();
      if (!res.ok || !json.success) throw new Error(json.error || '确认匹配失败');
      setOverview(json.data);
      showMessage('success', `已确认【${card.cardNo}】与 ${sug.equipments.length} 台医械台账匹配`);
      onRefreshEquipment?.();
    } catch (err: any) {
      showMessage('error', err?.message || '确认匹配失败');
    } finally {
      setBusyKey(null);
    }
  };

  const handleBatchConfirmHighConfidence = async () => {
    if (!overview) return;
    const highList = overview.suggestions.filter(
      s => s.suggestionType === 'one_to_one' && s.tier === 'high'
    );
    if (highList.length === 0) return;
    setBusyKey('batch-confirm');
    try {
      const items = highList.map(sug => ({
        cardId: sug.cards[0].id,
        equipmentId: sug.equipments[0].id,
        relationType: 'one_to_one' as const,
        componentRole: 'primary_host' as const,
        allocatedAmount: sug.equipments[0].suggestedAmount,
        allocationRatio: 100,
        matchSource: 'auto_confirmed' as const,
        confidenceScore: sug.confidence,
        matchReasons: sug.reasons
      }));
      const res = await fetch('/api/finance-fixed-assets/mappings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ items })
      });
      const json = await res.json();
      if (!res.ok || !json.success) throw new Error(json.error || '批量确认失败');
      setOverview(json.data);
      showMessage('success', `已一键批量确认 ${items.length} 组高置信度 1:1 账实匹配`);
      onRefreshEquipment?.();
    } catch (err: any) {
      showMessage('error', err?.message || '批量确认失败');
    } finally {
      setBusyKey(null);
    }
  };

  const handleIgnoreSuggestion = async (suggestionId: string) => {
    setBusyKey(`ignore-${suggestionId}`);
    try {
      const res = await fetch('/api/finance-fixed-assets/suggestions/ignore', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ suggestionId })
      });
      const json = await res.json();
      if (!res.ok || !json.success) throw new Error(json.error || '忽略失败');
      setOverview(json.data);
    } catch (err: any) {
      showMessage('error', err?.message || '操作失败');
    } finally {
      setBusyKey(null);
    }
  };

  const handleRestoreIgnored = async () => {
    setBusyKey('restore-ignored');
    try {
      const res = await fetch('/api/finance-fixed-assets/suggestions/ignore', { method: 'DELETE' });
      const json = await res.json();
      if (!res.ok || !json.success) throw new Error(json.error || '恢复失败');
      setOverview(json.data);
      showMessage('success', '已恢复全部忽略的智能匹配推荐');
    } catch (err: any) {
      showMessage('error', err?.message || '恢复失败');
    } finally {
      setBusyKey(null);
    }
  };

  const handleCreateEquipmentDraftFromCard = async (card: EnrichedFinanceCard) => {
    setBusyKey(`draft-${card.id}`);
    try {
      const res = await fetch(
        `/api/finance-fixed-assets/cards/${encodeURIComponent(card.id)}/create-equipment-draft`,
        { method: 'POST' }
      );
      const json = await res.json();
      if (!res.ok || !json.success) throw new Error(json.error || '补建医械档案失败');
      setOverview(json.data);
      showMessage(
        'success',
        `已由财务卡片 ${card.cardNo} 补建医械档案【${json.equipment?.name}】并完成 1:1 平账`
      );
      onRefreshEquipment?.();
    } catch (err: any) {
      showMessage('error', err?.message || '补建失败');
    } finally {
      setBusyKey(null);
    }
  };

  const handleUpdateGhostResolution = async (
    card: EnrichedFinanceCard,
    auditResolution: FinanceCardAuditResolution,
    auditNote: string
  ) => {
    setBusyKey(`res-${card.id}`);
    try {
      const res = await fetch(`/api/finance-fixed-assets/cards/${encodeURIComponent(card.id)}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ auditResolution, auditNote })
      });
      const json = await res.json();
      if (!res.ok || !json.success) throw new Error(json.error || '更新核查状态失败');
      setOverview(json.data);
      showMessage('success', `已更新卡片 ${card.cardNo} 差异核查结论`);
    } catch (err: any) {
      showMessage('error', err?.message || '更新失败');
    } finally {
      setBusyKey(null);
    }
  };

  const handleBatchClassifyNonFixed = async (ids: string[], reason: NonFixedAssetReason, note: string) => {
    if (ids.length === 0) return;
    setBusyKey('classify-batch');
    try {
      const res = await fetch('/api/finance-fixed-assets/classifications', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ equipmentIds: ids, reason, note })
      });
      const json = await res.json();
      if (!res.ok || !json.success) throw new Error(json.error || '标定失败');
      setOverview(json.data);
      setSelectedUnmatchedIds([]);
      setBatchReasonNote('');
      showMessage('success', `已将 ${ids.length} 台设备标定为「${NON_FIXED_REASON_LABELS[reason]}」`);
    } catch (err: any) {
      showMessage('error', err?.message || '标定失败');
    } finally {
      setBusyKey(null);
    }
  };

  const handleClearClassification = async (equipmentId: string) => {
    setBusyKey(`uncls-${equipmentId}`);
    try {
      const res = await fetch(
        `/api/finance-fixed-assets/classifications/${encodeURIComponent(equipmentId)}`,
        { method: 'DELETE' }
      );
      const json = await res.json();
      if (!res.ok || !json.success) throw new Error(json.error || '撤销标定失败');
      setOverview(json.data);
      showMessage('success', '已撤销非固资标定，设备已退回待查清单');
    } catch (err: any) {
      showMessage('error', err?.message || '撤销失败');
    } finally {
      setBusyKey(null);
    }
  };

  const handleQuickBindToCard = async (card: EnrichedFinanceCard, eq: UnmatchedEquipmentRow) => {
    setBusyKey(`qbind-${card.id}`);
    try {
      const isBundle = card.links.length >= 1;
      const allocAmount = isBundle
        ? Math.max(0, Math.min(card.allocationDiff > 0 ? card.allocationDiff : 0, eq.purchasePrice || 0))
        : card.originalValue;
      const allocRatio =
        card.originalValue > 0 ? Math.round((allocAmount / card.originalValue) * 10000) / 100 : 0;
      const res = await fetch('/api/finance-fixed-assets/mappings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          items: [
            {
              cardId: card.id,
              equipmentId: eq.id,
              relationType: isBundle ? 'one_to_many_bundle' : 'one_to_one',
              componentRole: isBundle ? 'independent_component' : 'primary_host',
              allocatedAmount: allocAmount,
              allocationRatio: allocRatio,
              matchSource: 'manual'
            }
          ]
        })
      });
      const json = await res.json();
      if (!res.ok || !json.success) throw new Error(json.error || '关联失败');
      setOverview(json.data);
      setQuickBindEquipment(null);
      setQuickBindSearch('');
      if (isBundle) {
        setAllocationCardId(card.id);
        showMessage('success', `已将【${eq.name}】加入成套卡片 ${card.cardNo}，请在右侧抽屉完成原值分摊配平`);
      } else {
        showMessage('success', `已将【${eq.name}】与财务卡片 ${card.cardNo} 建立 1:1 关联`);
      }
      onRefreshEquipment?.();
    } catch (err: any) {
      showMessage('error', err?.message || '绑定失败');
    } finally {
      setBusyKey(null);
    }
  };

  if (loading && !overview) {
    return (
      <div className="p-6 space-y-5 max-w-[1600px] mx-auto">
        <div className="h-10 w-72 rounded-lg bg-[var(--app-surface)] border border-[var(--app-border)] animate-pulse" />
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
          {[1, 2, 3, 4].map(i => (
            <div
              key={i}
              className="h-24 rounded-xl bg-[var(--app-surface)] border border-[var(--app-border)] animate-pulse"
            />
          ))}
        </div>
        <div className="h-96 rounded-xl bg-[var(--app-surface)] border border-[var(--app-border)] animate-pulse" />
      </div>
    );
  }

  if (error && !overview) {
    return (
      <div className="p-8 max-w-2xl mx-auto text-center space-y-4">
        <AlertTriangle className="w-8 h-8 text-amber-500 mx-auto" />
        <div className="text-sm font-medium">{error}</div>
        <button
          type="button"
          onClick={() => void fetchOverview()}
          className="px-4 py-2 text-xs font-medium rounded-lg bg-[var(--app-accent)] text-white cursor-pointer"
        >
          重试加载
        </button>
      </div>
    );
  }

  const kpi = overview!.kpi;

  return (
    <div className="p-5 md:p-6 space-y-5 max-w-[1680px] mx-auto text-[var(--app-text)]">
      {/* Top Action Header */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-1">
          <h1 className="text-xl font-semibold tracking-tight">固定资产账目与账实匹配</h1>
          <p className="text-xs text-[var(--app-text-muted)]">
            双账并行多对多（1:1 / 1:N 成套拆分 / N:1 原值追加）对账中心 · 保留药监注册证独立管理颗粒度，自动平账与组件维修归集
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {onNavigateTab && (
            <button
              type="button"
              onClick={() => onNavigateTab('budget_management')}
              className="px-3 py-2 text-xs font-medium rounded-lg border border-[var(--app-border)] bg-[var(--app-surface)] hover:bg-[var(--app-surface-hover)] cursor-pointer whitespace-nowrap"
            >
              入库转固与月度折旧
            </button>
          )}
          {canManage && (
            <button
              type="button"
              disabled={busyKey === 'sync-inbound'}
              onClick={() => void handleSyncFromInbound()}
              className="px-3 py-2 text-xs font-medium rounded-lg border border-[var(--app-border)] bg-[var(--app-surface)] hover:bg-[var(--app-surface-hover)] inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${busyKey === 'sync-inbound' ? 'animate-spin' : ''}`} />
              同步入库单
            </button>
          )}
          <button
            type="button"
            onClick={() => setShowExportModal(true)}
            className="px-3.5 py-2 text-xs font-medium rounded-lg border border-[var(--app-border)] bg-[var(--app-surface)] hover:bg-[var(--app-surface-hover)] inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
          >
            <FileSpreadsheet className="w-3.5 h-3.5" />
            联合对账平账表
          </button>
          {canManage && (
            <>
              <button
                type="button"
                onClick={openCreateModal}
                className="px-3 py-2 text-xs font-medium rounded-lg border border-[var(--app-border)] bg-[var(--app-surface)] hover:bg-[var(--app-surface-hover)] inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
              >
                <Plus className="w-3.5 h-3.5" />
                手工建卡
              </button>
              <button
                type="button"
                onClick={() => setShowImportModal(true)}
                className="px-4 py-2 text-xs font-medium rounded-lg bg-[var(--app-accent)] text-white hover:opacity-90 inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
              >
                <Upload className="w-3.5 h-3.5" />
                导入财务账目
              </button>
            </>
          )}
        </div>
      </div>

      {/* Inline Toast */}
      {toast && (
        <div
          className={`px-4 py-2.5 rounded-lg border text-xs flex items-center justify-between gap-3 ${
            toast.type === 'success'
              ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-400'
              : 'border-red-500/30 bg-red-500/10 text-red-600 dark:text-red-400'
          }`}
        >
          <span>{toast.text}</span>
          <button type="button" onClick={() => setToast(null)} className="cursor-pointer">
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* 4-Column Flat 1px KPI Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3.5">
        <button
          type="button"
          onClick={() => {
            setSubTab('cards');
            setStatusFilter('all');
          }}
          className="text-left p-4 rounded-xl border border-[var(--app-border)] bg-[var(--app-surface)] hover:border-[var(--app-border-strong)] transition-colors cursor-pointer"
        >
          <div className="text-xs text-[var(--app-text-muted)]">财务固定资产总账</div>
          <div className="mt-1.5 flex items-baseline justify-between gap-2">
            <span className="text-2xl font-semibold font-mono tabular-nums">
              {kpi.totalCardCount}
              <span className="text-xs font-normal text-[var(--app-text-muted)] ml-1">张</span>
            </span>
            <span className="text-xs font-mono tabular-nums font-medium">
              {formatCurrency(kpi.totalOriginalValue)}
            </span>
          </div>
          <div className="mt-1.5 text-[11px] text-[var(--app-text-muted)] font-mono tabular-nums">
            账面净值 {formatCurrency(kpi.totalNetBookValue)}
          </div>
        </button>

        <button
          type="button"
          onClick={() => setSubTab('matching')}
          className="text-left p-4 rounded-xl border border-[var(--app-border)] bg-[var(--app-surface)] hover:border-[var(--app-border-strong)] transition-colors cursor-pointer"
        >
          <div className="text-xs text-[var(--app-text-muted)]">账实平账覆盖率</div>
          <div className="mt-1.5 flex items-baseline justify-between gap-2">
            <span className="text-2xl font-semibold font-mono tabular-nums text-emerald-600 dark:text-emerald-400">
              {kpi.valueMatchRate}%
            </span>
            <span className="text-xs font-mono tabular-nums text-[var(--app-text-muted)]">
              已匹配 {kpi.matchedCardCount}/{kpi.totalCardCount} 张
            </span>
          </div>
          <div className="mt-1.5 text-[11px] text-[var(--app-text-muted)] font-mono tabular-nums">
            待审智能推荐 {kpi.pendingSuggestionCount} 组 · 高置信度 {kpi.highConfidenceSuggestionCount} 组
          </div>
        </button>

        <button
          type="button"
          onClick={() => setSubTab('bundles')}
          className="text-left p-4 rounded-xl border border-[var(--app-border)] bg-[var(--app-surface)] hover:border-[var(--app-border-strong)] transition-colors cursor-pointer"
        >
          <div className="text-xs text-[var(--app-text-muted)]">复杂多维映射（成套 / 追加）</div>
          <div className="mt-1.5 flex items-baseline justify-between gap-2">
            <span className="text-2xl font-semibold font-mono tabular-nums">
              {kpi.oneToManyBundleCount + kpi.manyToOneUpgradeCount}
              <span className="text-xs font-normal text-[var(--app-text-muted)] ml-1">张</span>
            </span>
            <span className="text-xs font-mono tabular-nums text-[var(--app-text-muted)]">
              1:N {kpi.oneToManyBundleCount} · N:1 {kpi.manyToOneUpgradeCount}
            </span>
          </div>
          <div className="mt-1.5 text-[11px] font-mono tabular-nums text-[var(--app-text-muted)]">
            {kpi.unbalancedBundleCount > 0 ? (
              <span className="text-amber-600 dark:text-amber-400">
                {kpi.unbalancedBundleCount} 张分摊差额待配平
              </span>
            ) : (
              '全部已匹配卡片原值守恒'
            )}
          </div>
        </button>

        <button
          type="button"
          onClick={() => {
            setSubTab('discrepancies');
            setDiscrepancyTab(kpi.bookWithoutAssetCount > 0 ? 'book_only' : 'asset_only');
          }}
          className="text-left p-4 rounded-xl border border-[var(--app-border)] bg-[var(--app-surface)] hover:border-[var(--app-border-strong)] transition-colors cursor-pointer"
        >
          <div className="text-xs text-[var(--app-text-muted)]">待治理双账差异</div>
          <div className="mt-1.5 flex items-baseline justify-between gap-2">
            <span
              className={`text-2xl font-semibold font-mono tabular-nums ${
                kpi.bookWithoutAssetCount > 0 ? 'text-red-600 dark:text-red-400' : ''
              }`}
            >
              {kpi.bookWithoutAssetCount}
              <span className="text-xs font-normal text-[var(--app-text-muted)] ml-1">有账无物</span>
            </span>
            <span className="text-xs font-mono tabular-nums text-amber-600 dark:text-amber-400">
              {kpi.assetWithoutBookUnclassifiedCount} 有物无账
            </span>
          </div>
          <div className="mt-1.5 text-[11px] text-[var(--app-text-muted)] font-mono tabular-nums">
            有账无物原值 {formatCurrency(kpi.bookWithoutAssetValue)} · 已豁免非固资 {kpi.assetWithoutBookExemptCount} 台
          </div>
        </button>
      </div>

      {/* Segmented Workspace Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--app-border)] pb-3">
        <div className="inline-flex p-1 rounded-lg border border-[var(--app-border)] bg-[var(--app-bg)] gap-1 overflow-x-auto max-w-full">
          {[
            { id: 'cards' as const, label: '财务卡片台账', count: kpi.totalCardCount },
            { id: 'matching' as const, label: '智能匹配工作台', count: kpi.pendingSuggestionCount },
            {
              id: 'discrepancies' as const,
              label: '差异治理池',
              count: kpi.bookWithoutAssetCount + kpi.assetWithoutBookUnclassifiedCount
            },
            {
              id: 'bundles' as const,
              label: '成套拆分与分摊',
              count: kpi.oneToManyBundleCount + kpi.manyToOneUpgradeCount
            }
          ].map(tab => {
            const active = subTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setSubTab(tab.id)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer ${
                  active
                    ? 'bg-[var(--app-surface)] text-[var(--app-text)] shadow-xs border border-[var(--app-border)]'
                    : 'text-[var(--app-text-muted)] hover:text-[var(--app-text)]'
                }`}
              >
                <span>{tab.label}</span>
                <span className="font-mono tabular-nums text-[11px] opacity-75">{tab.count}</span>
              </button>
            );
          })}
        </div>

        {overview && overview.importBatches.length > 0 && (
          <div className="text-xs text-[var(--app-text-muted)] font-mono tabular-nums truncate max-w-md">
            最近财务基线：{overview.importBatches[0].fileName} · {overview.importBatches[0].importedAt}
          </div>
        )}
      </div>

      {/* ==================== TAB 1: 财务卡片台账 ==================== */}
      {subTab === 'cards' && (
        <div className="space-y-3.5">
          <div className="flex flex-wrap items-center gap-2.5">
            <div className="relative flex-1 min-w-[240px] max-w-md">
              <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-[var(--app-text-muted)]" />
              <input
                type="text"
                value={keyword}
                onChange={e => setKeyword(e.target.value)}
                placeholder="搜卡片号 / 资产名 / 规格型号 / SN / 凭证号 / 关联设备..."
                className="w-full h-9 pl-8.5 pr-3 text-xs rounded-lg border border-[var(--app-border)] bg-[var(--app-surface)] text-[var(--app-text)] focus:outline-none focus:border-[var(--app-accent)]"
              />
            </div>

            <select
              value={deptFilter}
              onChange={e => setDeptFilter(e.target.value)}
              className="h-9 px-2.5 text-xs rounded-lg border border-[var(--app-border)] bg-[var(--app-surface)] text-[var(--app-text)]"
            >
              <option value="ALL">全部科室</option>
              {deptOptions.map(d => (
                <option key={d} value={d}>
                  {d}
                </option>
              ))}
            </select>

            <select
              value={statusFilter}
              onChange={e => setStatusFilter(e.target.value as any)}
              className="h-9 px-2.5 text-xs rounded-lg border border-[var(--app-border)] bg-[var(--app-surface)] text-[var(--app-text)]"
            >
              <option value="all">全部对账状态</option>
              <option value="matched">已匹配关联</option>
              <option value="unmatched">有账无物（未匹配）</option>
              <option value="unbalanced">分摊差额待配平</option>
            </select>

            <select
              value={relationFilter}
              onChange={e => setRelationFilter(e.target.value as any)}
              className="h-9 px-2.5 text-xs rounded-lg border border-[var(--app-border)] bg-[var(--app-surface)] text-[var(--app-text)]"
            >
              <option value="all">全部映射关系</option>
              <option value="one_to_one">1对1 标准单机</option>
              <option value="one_to_many_bundle">1对多 成套拆分</option>
              <option value="many_to_one_upgrade">多对1 原值追加</option>
            </select>
          </div>

          <div className="border border-[var(--app-border)] rounded-xl bg-[var(--app-surface)] overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="bg-[var(--app-bg)] text-[var(--app-text-muted)] border-b border-[var(--app-border)]">
                <tr>
                  <th className="py-2.5 px-3.5 text-left font-medium whitespace-nowrap">资产卡片号 / 凭证</th>
                  <th className="py-2.5 px-3.5 text-left font-medium">财务资产名称 / 型号</th>
                  <th className="py-2.5 px-3.5 text-left font-medium whitespace-nowrap">使用科室</th>
                  <th className="py-2.5 px-3.5 text-right font-medium whitespace-nowrap">原值 / 净值</th>
                  <th className="py-2.5 px-3.5 text-left font-medium">关联医械台账（映射与分摊）</th>
                  <th className="py-2.5 px-3.5 text-right font-medium whitespace-nowrap">整套维修汇总</th>
                  <th className="py-2.5 px-3.5 text-right font-medium whitespace-nowrap">操作</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--app-border)]">
                {filteredCards.map(card => (
                  <tr key={card.id} className="hover:bg-[var(--app-surface-hover)] align-top">
                    <td className="py-3 px-3.5 font-mono tabular-nums whitespace-nowrap">
                      <div className="font-medium text-[var(--app-text)]">{card.cardNo}</div>
                      <div className="text-[11px] text-[var(--app-text-muted)] mt-0.5">
                        {card.voucherNo || '无凭证号'} · {card.accountingDate || '-'}
                      </div>
                    </td>

                    <td className="py-3 px-3.5 max-w-[260px]">
                      <div className="font-medium text-[var(--app-text)] leading-snug">{card.assetName}</div>
                      <div className="text-[11px] text-[var(--app-text-muted)] mt-0.5 truncate font-mono">
                        {card.model || '-'} {card.sn ? `· SN ${card.sn}` : ''} · {BOOK_STATUS_LABELS[card.bookStatus]}
                      </div>
                    </td>

                    <td className="py-3 px-3.5 whitespace-nowrap">
                      <div>{card.department}</div>
                      <div className="text-[11px] text-[var(--app-text-muted)] mt-0.5">
                        {card.fundingSource || '-'}
                      </div>
                    </td>

                    <td className="py-3 px-3.5 text-right font-mono tabular-nums whitespace-nowrap">
                      <div className="font-medium">{formatCurrency(card.originalValue)}</div>
                      <div className="text-[11px] text-[var(--app-text-muted)] mt-0.5">
                        净值 {formatCurrency(card.netBookValue)}
                      </div>
                    </td>

                    <td className="py-3 px-3.5 min-w-[260px]">
                      {card.links.length === 0 ? (
                        <div className="space-y-0.5">
                          <div className="text-red-600 dark:text-red-400 font-medium">
                            有账无物 · 暂未关联医械台账
                          </div>
                          {card.auditNote && (
                            <div className="text-[11px] text-[var(--app-text-muted)] truncate max-w-[280px]">
                              {card.auditNote}
                            </div>
                          )}
                        </div>
                      ) : (
                        <div className="space-y-1">
                          <div className="flex items-center gap-1.5 text-[11px]">
                            <span
                              className={`font-medium ${
                                card.allocationBalanced
                                  ? 'text-emerald-600 dark:text-emerald-400'
                                  : 'text-amber-600 dark:text-amber-400'
                              }`}
                            >
                              {card.effectiveRelationType === 'unmatched'
                                ? '未匹配'
                                : RELATION_TYPE_LABELS[card.effectiveRelationType]}
                            </span>
                            <span className="text-[var(--app-text-muted)]">·</span>
                            <span className="text-[var(--app-text-muted)] font-mono tabular-nums">
                              {card.allocationBalanced
                                ? '已平账'
                                : `未分摊差额 ${formatCurrency(card.allocationDiff)}`}
                            </span>
                          </div>
                          <div className="space-y-0.5">
                            {card.links.slice(0, 3).map(l => {
                              const fullEq = eqById.get(l.equipmentId);
                              return (
                                <div
                                  key={l.id}
                                  className="text-[11px] flex items-center justify-between gap-2 text-[var(--app-text-muted)]"
                                >
                                  <button
                                    type="button"
                                    onClick={() => fullEq && onViewEquipmentDetails?.(fullEq)}
                                    className="truncate hover:text-[var(--app-accent)] hover:underline text-left cursor-pointer"
                                  >
                                    {l.equipmentName}
                                    {l.componentRole === 'independent_component' && '（独立证配件）'}
                                  </button>
                                  <span className="font-mono tabular-nums shrink-0">
                                    {formatCurrency(l.allocatedAmount)} ({l.allocationRatio}%)
                                  </span>
                                </div>
                              );
                            })}
                            {card.links.length > 3 && (
                              <div className="text-[11px] text-[var(--app-text-muted)]">
                                另有 {card.links.length - 3} 台关联设备...
                              </div>
                            )}
                          </div>
                        </div>
                      )}
                    </td>

                    <td className="py-3 px-3.5 text-right font-mono tabular-nums whitespace-nowrap">
                      {card.totalRepairCount > 0 ? (
                        <div>
                          <div>{formatCurrency(card.totalRepairCost)}</div>
                          <div className="text-[11px] text-[var(--app-text-muted)] mt-0.5">
                            {card.totalRepairCount} 次 · 维原比 {card.repairToValueRatio}%
                          </div>
                        </div>
                      ) : (
                        <span className="text-[var(--app-text-muted)]">0 次</span>
                      )}
                    </td>

                    <td className="py-3 px-3.5 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => setAllocationCardId(card.id)}
                          className="px-2.5 py-1 text-xs font-medium rounded-md border border-[var(--app-border)] hover:border-[var(--app-accent)] hover:text-[var(--app-accent)] cursor-pointer"
                        >
                          {card.links.length === 0 ? '去匹配' : '拆分与分摊'}
                        </button>
                        {canManage && (
                          <>
                            <button
                              type="button"
                              onClick={() => openEditModal(card)}
                              className="p-1.5 rounded-md text-[var(--app-text-muted)] hover:text-[var(--app-text)] hover:bg-[var(--app-bg)] cursor-pointer"
                              title="编辑卡片"
                            >
                              <Pencil className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              disabled={busyKey === `del-${card.id}`}
                              onClick={() => void handleDeleteCard(card)}
                              className="p-1.5 rounded-md text-[var(--app-text-muted)] hover:text-red-600 hover:bg-red-500/10 cursor-pointer"
                              title="删除卡片"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}

                {filteredCards.length === 0 && (
                  <tr>
                    <td colSpan={7} className="py-12 text-center space-y-2">
                      <div className="text-sm text-[var(--app-text-muted)]">
                        当前筛选条件下暂无财务固定资产卡片
                      </div>
                      {canManage && (
                        <button
                          type="button"
                          onClick={() => setShowImportModal(true)}
                          className="px-3.5 py-1.5 text-xs font-medium rounded-lg bg-[var(--app-accent)] text-white cursor-pointer"
                        >
                          导入财务 Excel / CSV 报表
                        </button>
                      )}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* ==================== TAB 2: 智能匹配工作台 ==================== */}
      {subTab === 'matching' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="inline-flex p-0.5 rounded-lg border border-[var(--app-border)] bg-[var(--app-bg)] gap-1">
              {[
                { id: 'all' as const, label: '全部推荐' },
                { id: 'one_to_one' as const, label: '1对1 单机' },
                { id: 'one_to_many_bundle' as const, label: '1对多 成套拆分' },
                { id: 'many_to_one_upgrade' as const, label: '多对1 原值追加' }
              ].map(f => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setMatchingFilter(f.id)}
                  className={`px-2.5 py-1 text-xs font-medium rounded-md cursor-pointer whitespace-nowrap ${
                    matchingFilter === f.id
                      ? 'bg-[var(--app-surface)] text-[var(--app-text)] shadow-xs'
                      : 'text-[var(--app-text-muted)] hover:text-[var(--app-text)]'
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>

            <div className="flex items-center gap-2">
              {canManage && overview && overview.ignoredSuggestionIds.length > 0 && (
                <button
                  type="button"
                  disabled={busyKey === 'restore-ignored'}
                  onClick={() => void handleRestoreIgnored()}
                  className="px-3 py-1.5 text-xs font-medium rounded-lg border border-[var(--app-border)] hover:bg-[var(--app-surface-hover)] inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  恢复已忽略 ({overview.ignoredSuggestionIds.length})
                </button>
              )}
              {canManage && kpi.highConfidenceSuggestionCount > 0 && (
                <button
                  type="button"
                  disabled={busyKey === 'batch-confirm'}
                  onClick={() => void handleBatchConfirmHighConfidence()}
                  className="px-3.5 py-1.5 text-xs font-medium rounded-lg bg-[var(--app-accent)] text-white hover:opacity-90 inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap disabled:opacity-50"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  一键确认全部高置信度 1:1 匹配 ({kpi.highConfidenceSuggestionCount})
                </button>
              )}
            </div>
          </div>

          {filteredSuggestions.length === 0 ? (
            <div className="p-10 rounded-xl border border-[var(--app-border)] bg-[var(--app-surface)] text-center space-y-2">
              <CheckCircle2 className="w-8 h-8 text-emerald-500 mx-auto" />
              <div className="text-sm font-medium">当前无待处理的自动匹配建议</div>
              <div className="text-xs text-[var(--app-text-muted)]">
                您可以导入新一期财务固定资产报表，或前往「财务卡片台账」/「差异治理池」进行手工精准关联与成套拆分。
              </div>
            </div>
          ) : (
            <div className="space-y-3">
              {filteredSuggestions.map(sug => {
                const card = sug.cards[0];
                return (
                  <div
                    key={sug.id}
                    className="p-4 rounded-xl border border-[var(--app-border)] bg-[var(--app-surface)] space-y-3"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-semibold text-[var(--app-text)]">
                          {RELATION_TYPE_LABELS[sug.suggestionType]}
                        </span>
                        <span className="text-[var(--app-text-muted)]">·</span>
                        <span
                          className={`font-mono tabular-nums font-medium ${
                            sug.confidence >= 80
                              ? 'text-emerald-600 dark:text-emerald-400'
                              : 'text-amber-600 dark:text-amber-400'
                          }`}
                        >
                          匹配度 {sug.confidence}%
                        </span>
                        <span className="text-[var(--app-text-muted)]">·</span>
                        <span className="text-[var(--app-text-muted)]">{sug.reasons.join(' / ')}</span>
                      </div>
                      <span className="font-mono tabular-nums text-[var(--app-text-muted)]">
                        金额差额 {formatCurrency(sug.amountDiff)}
                      </span>
                    </div>

                    <div className="grid grid-cols-1 lg:grid-cols-[1fr_auto_1.2fr] gap-3 items-center">
                      {/* Left: Finance Card */}
                      <div className="p-3 rounded-lg border border-[var(--app-border)] bg-[var(--app-bg)]/60 space-y-1">
                        <div className="text-[11px] text-[var(--app-text-muted)] font-mono tabular-nums">
                          财务卡片 {card.cardNo} · {card.department}
                        </div>
                        <div className="text-sm font-medium">{card.assetName}</div>
                        <div className="text-xs text-[var(--app-text-muted)] font-mono tabular-nums flex items-center justify-between">
                          <span>
                            {card.model || '-'} {card.sn ? `· SN ${card.sn}` : ''}
                          </span>
                          <span className="font-semibold text-[var(--app-text)]">
                            {formatCurrency(card.originalValue)}
                          </span>
                        </div>
                      </div>

                      <div className="hidden lg:flex items-center justify-center text-[var(--app-text-muted)]">
                        <ArrowRight className="w-4 h-4" />
                      </div>

                      {/* Right: Matched Equipment(s) */}
                      <div className="space-y-1.5">
                        {sug.equipments.map(eq => (
                          <div
                            key={eq.id}
                            className="p-3 rounded-lg border border-[var(--app-border)] bg-[var(--app-bg)]/60 flex items-center justify-between gap-3"
                          >
                            <div className="min-w-0">
                              <div className="text-xs font-medium truncate">
                                {eq.name}
                                <span className="ml-2 text-[11px] font-normal text-[var(--app-text-muted)]">
                                  {COMPONENT_ROLE_LABELS[eq.suggestedRole]}
                                </span>
                              </div>
                              <div className="text-[11px] text-[var(--app-text-muted)] font-mono tabular-nums truncate mt-0.5">
                                {eq.department} · {eq.model || '-'} {eq.sn ? `· SN ${eq.sn}` : ''}{' '}
                                {eq.registrationNo ? `· 注册证 ${eq.registrationNo}` : ''}
                              </div>
                            </div>
                            <div className="text-right font-mono tabular-nums shrink-0">
                              <div className="text-xs font-medium">
                                建议分摊 {formatCurrency(eq.suggestedAmount)}
                              </div>
                              <div className="text-[11px] text-[var(--app-text-muted)]">
                                占比 {eq.suggestedRatio}% · 参考价 {formatCurrency(eq.purchasePrice)}
                              </div>
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>

                    {canManage && (
                      <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
                        <button
                          type="button"
                          disabled={busyKey === `ignore-${sug.id}`}
                          onClick={() => void handleIgnoreSuggestion(sug.id)}
                          className="px-3 py-1.5 text-xs rounded-lg border border-[var(--app-border)] text-[var(--app-text-muted)] hover:text-[var(--app-text)] cursor-pointer"
                        >
                          忽略此推荐
                        </button>
                        <button
                          type="button"
                          onClick={() => setAllocationCardId(card.id)}
                          className="px-3 py-1.5 text-xs font-medium rounded-lg border border-[var(--app-border)] hover:bg-[var(--app-surface-hover)] cursor-pointer"
                        >
                          手工微调分摊
                        </button>
                        <button
                          type="button"
                          disabled={busyKey === `confirm-${sug.id}`}
                          onClick={() => void handleConfirmSuggestion(sug)}
                          className="px-3.5 py-1.5 text-xs font-medium rounded-lg bg-[var(--app-accent)] text-white hover:opacity-90 inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                        >
                          <Check className="w-3.5 h-3.5" />
                          确认关联平账
                        </button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* ==================== TAB 3: 差异治理池 ==================== */}
      {subTab === 'discrepancies' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="inline-flex p-0.5 rounded-lg border border-[var(--app-border)] bg-[var(--app-bg)] gap-1">
              <button
                type="button"
                onClick={() => setDiscrepancyTab('book_only')}
                className={`px-3 py-1.5 text-xs font-medium rounded-md cursor-pointer whitespace-nowrap ${
                  discrepancyTab === 'book_only'
                    ? 'bg-[var(--app-surface)] text-red-600 dark:text-red-400 shadow-xs'
                    : 'text-[var(--app-text-muted)]'
                }`}
              >
                有账无物（财务有卡无实物 · {bookWithoutAssetCards.length}）
              </button>
              <button
                type="button"
                onClick={() => setDiscrepancyTab('asset_only')}
                className={`px-3 py-1.5 text-xs font-medium rounded-md cursor-pointer whitespace-nowrap ${
                  discrepancyTab === 'asset_only'
                    ? 'bg-[var(--app-surface)] text-amber-600 dark:text-amber-400 shadow-xs'
                    : 'text-[var(--app-text-muted)]'
                }`}
              >
                有物无账（医械在用无财务卡 · 待查 {kpi.assetWithoutBookUnclassifiedCount} / 豁免 {kpi.assetWithoutBookExemptCount}）
              </button>
            </div>
          </div>

          {/* 3A. 有账无物 */}
          {discrepancyTab === 'book_only' && (
            <div className="border border-[var(--app-border)] rounded-xl bg-[var(--app-surface)] overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="bg-[var(--app-bg)] text-[var(--app-text-muted)] border-b border-[var(--app-border)]">
                  <tr>
                    <th className="py-2.5 px-3.5 text-left font-medium">财务卡片号</th>
                    <th className="py-2.5 px-3.5 text-left font-medium">资产名称 / 规格</th>
                    <th className="py-2.5 px-3.5 text-left font-medium">使用科室 / 入账日</th>
                    <th className="py-2.5 px-3.5 text-right font-medium">原值 / 净值</th>
                    <th className="py-2.5 px-3.5 text-left font-medium">核查处置结论</th>
                    <th className="py-2.5 px-3.5 text-right font-medium">闭环操作</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--app-border)]">
                  {bookWithoutAssetCards.map(card => (
                    <tr key={card.id} className="hover:bg-[var(--app-surface-hover)] align-top">
                      <td className="py-3 px-3.5 font-mono tabular-nums whitespace-nowrap font-medium">
                        {card.cardNo}
                      </td>
                      <td className="py-3 px-3.5">
                        <div className="font-medium">{card.assetName}</div>
                        <div className="text-[11px] text-[var(--app-text-muted)] font-mono mt-0.5">
                          {card.model || '-'} · {BOOK_STATUS_LABELS[card.bookStatus]}
                        </div>
                      </td>
                      <td className="py-3 px-3.5 whitespace-nowrap">
                        <div>{card.department}</div>
                        <div className="text-[11px] text-[var(--app-text-muted)] font-mono mt-0.5">
                          {card.accountingDate || '-'}
                        </div>
                      </td>
                      <td className="py-3 px-3.5 text-right font-mono tabular-nums whitespace-nowrap">
                        <div className="font-medium">{formatCurrency(card.originalValue)}</div>
                        <div className="text-[11px] text-[var(--app-text-muted)] mt-0.5">
                          净值 {formatCurrency(card.netBookValue)}
                        </div>
                      </td>
                      <td className="py-3 px-3.5 min-w-[200px]">
                        {canManage ? (
                          <select
                            value={card.auditResolution || 'unreviewed'}
                            onChange={e =>
                              void handleUpdateGhostResolution(
                                card,
                                e.target.value as FinanceCardAuditResolution,
                                card.auditNote || ''
                              )
                            }
                            className="h-8 px-2 text-xs rounded-lg border border-[var(--app-border)] bg-[var(--app-bg)] text-[var(--app-text)]"
                          >
                            {(Object.keys(AUDIT_RESOLUTION_LABELS) as FinanceCardAuditResolution[]).map(k => (
                              <option key={k} value={k}>
                                {AUDIT_RESOLUTION_LABELS[k]}
                              </option>
                            ))}
                          </select>
                        ) : (
                          <span>{AUDIT_RESOLUTION_LABELS[card.auditResolution || 'unreviewed']}</span>
                        )}
                        {card.auditNote && (
                          <div className="text-[11px] text-[var(--app-text-muted)] mt-1 max-w-[240px]">
                            {card.auditNote}
                          </div>
                        )}
                      </td>
                      <td className="py-3 px-3.5 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => setAllocationCardId(card.id)}
                            className="px-2.5 py-1 text-xs font-medium rounded-md border border-[var(--app-border)] hover:border-[var(--app-accent)] hover:text-[var(--app-accent)] cursor-pointer"
                          >
                            关联现有设备
                          </button>
                          {canManage && (
                            <button
                              type="button"
                              disabled={busyKey === `draft-${card.id}`}
                              onClick={() => void handleCreateEquipmentDraftFromCard(card)}
                              className="px-2.5 py-1 text-xs font-medium rounded-md border border-[var(--app-accent)]/40 text-[var(--app-accent)] hover:bg-[var(--app-accent)]/10 cursor-pointer disabled:opacity-50"
                            >
                              一键补建医械档
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                  {bookWithoutAssetCards.length === 0 && (
                    <tr>
                      <td colSpan={6} className="py-10 text-center text-emerald-600 dark:text-emerald-400">
                        全部财务固定资产卡片均已匹配实物，当前无「有账无物」差异
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          )}

          {/* 3B. 有物无账 + 非固资合规分类标定 */}
          {discrepancyTab === 'asset_only' && (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2.5">
                <div className="flex flex-wrap items-center gap-2">
                  <div className="relative w-64">
                    <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-[var(--app-text-muted)]" />
                    <input
                      type="text"
                      value={assetOnlySearch}
                      onChange={e => setAssetOnlySearch(e.target.value)}
                      placeholder="搜设备名 / 型号 / SN / 科室"
                      className="w-full h-8.5 pl-8 pr-2.5 text-xs rounded-lg border border-[var(--app-border)] bg-[var(--app-surface)] text-[var(--app-text)]"
                    />
                  </div>
                  <div className="inline-flex p-0.5 rounded-lg border border-[var(--app-border)] bg-[var(--app-bg)]">
                    {[
                      { id: 'pending' as const, label: `待查有物无账 (${kpi.assetWithoutBookUnclassifiedCount})` },
                      { id: 'exempt' as const, label: `已标定非固资 (${kpi.assetWithoutBookExemptCount})` },
                      { id: 'all' as const, label: `全部 (${kpi.assetWithoutBookTotalCount})` }
                    ].map(f => (
                      <button
                        key={f.id}
                        type="button"
                        onClick={() => {
                          setAssetOnlyFilter(f.id);
                          setSelectedUnmatchedIds([]);
                        }}
                        className={`px-2.5 py-1 text-xs font-medium rounded-md cursor-pointer whitespace-nowrap ${
                          assetOnlyFilter === f.id
                            ? 'bg-[var(--app-surface)] text-[var(--app-text)] shadow-xs'
                            : 'text-[var(--app-text-muted)]'
                        }`}
                      >
                        {f.label}
                      </button>
                    ))}
                  </div>
                </div>

                {canManage && selectedUnmatchedIds.length > 0 && (
                  <div className="flex flex-wrap items-center gap-2 p-2 rounded-lg border border-[var(--app-accent)]/35 bg-[var(--app-surface)]">
                    <span className="text-xs font-medium font-mono">
                      已选 {selectedUnmatchedIds.length} 台 →
                    </span>
                    <select
                      value={batchReason}
                      onChange={e => setBatchReason(e.target.value as NonFixedAssetReason)}
                      className="h-7.5 px-2 text-xs rounded-md border border-[var(--app-border)] bg-[var(--app-bg)]"
                    >
                      {(Object.keys(NON_FIXED_REASON_LABELS) as NonFixedAssetReason[]).map(r => (
                        <option key={r} value={r}>
                          {NON_FIXED_REASON_LABELS[r]}
                        </option>
                      ))}
                    </select>
                    <input
                      type="text"
                      value={batchReasonNote}
                      onChange={e => setBatchReasonNote(e.target.value)}
                      placeholder="选填说明..."
                      className="h-7.5 w-36 px-2 text-xs rounded-md border border-[var(--app-border)] bg-[var(--app-bg)]"
                    />
                    <button
                      type="button"
                      disabled={busyKey === 'classify-batch'}
                      onClick={() =>
                        void handleBatchClassifyNonFixed(
                          selectedUnmatchedIds,
                          batchReason,
                          batchReasonNote
                        )
                      }
                      className="px-3 py-1 text-xs font-medium rounded-md bg-[var(--app-accent)] text-white cursor-pointer whitespace-nowrap"
                    >
                      批量标定
                    </button>
                  </div>
                )}
              </div>

              <div className="border border-[var(--app-border)] rounded-xl bg-[var(--app-surface)] overflow-x-auto">
                <table className="w-full text-xs">
                  <thead className="bg-[var(--app-bg)] text-[var(--app-text-muted)] border-b border-[var(--app-border)]">
                    <tr>
                      {canManage && (
                        <th className="py-2.5 px-3 w-8 text-center">
                          <input
                            type="checkbox"
                            checked={
                              filteredAssetWithoutBook.length > 0 &&
                              selectedUnmatchedIds.length === filteredAssetWithoutBook.length
                            }
                            onChange={e =>
                              setSelectedUnmatchedIds(
                                e.target.checked ? filteredAssetWithoutBook.map(x => x.id) : []
                              )
                            }
                          />
                        </th>
                      )}
                      <th className="py-2.5 px-3 text-left font-medium">医械台账名称 / 注册证</th>
                      <th className="py-2.5 px-3 text-left font-medium">使用科室 / 权属</th>
                      <th className="py-2.5 px-3 text-right font-medium">采购参考价</th>
                      <th className="py-2.5 px-3 text-left font-medium">非固资合规标定</th>
                      <th className="py-2.5 px-3 text-right font-medium">操作</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--app-border)]">
                    {filteredAssetWithoutBook.slice(0, 80).map(eq => {
                      const checked = selectedUnmatchedIds.includes(eq.id);
                      const fullEq = eqById.get(eq.id);
                      return (
                        <tr key={eq.id} className="hover:bg-[var(--app-surface-hover)]">
                          {canManage && (
                            <td className="py-2.5 px-3 text-center">
                              <input
                                type="checkbox"
                                checked={checked}
                                onChange={e =>
                                  setSelectedUnmatchedIds(prev =>
                                    e.target.checked
                                      ? [...prev, eq.id]
                                      : prev.filter(id => id !== eq.id)
                                  )
                                }
                              />
                            </td>
                          )}
                          <td className="py-2.5 px-3">
                            <div className="flex items-center gap-1.5">
                              <span className="font-medium">{eq.name}</span>
                              {fullEq && onViewEquipmentDetails && (
                                <button
                                  type="button"
                                  onClick={() => onViewEquipmentDetails(fullEq)}
                                  className="text-[var(--app-accent)] hover:underline cursor-pointer"
                                  title="查看医械档案"
                                >
                                  <ExternalLink className="w-3 h-3" />
                                </button>
                              )}
                            </div>
                            <div className="text-[11px] text-[var(--app-text-muted)] font-mono mt-0.5">
                              {eq.model || '-'} · SN {eq.sn || '-'}
                              {eq.registrationNo ? ` · 注册证 ${eq.registrationNo}` : ''}
                            </div>
                          </td>
                          <td className="py-2.5 px-3 whitespace-nowrap">
                            <div>{eq.department}</div>
                            <div className="text-[11px] text-[var(--app-text-muted)] mt-0.5">
                              {eq.assetOwnership || '医院自有'} · {eq.status}
                            </div>
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums whitespace-nowrap">
                            {formatCurrency(eq.purchasePrice)}
                          </td>
                          <td className="py-2.5 px-3">
                            {eq.classification ? (
                              <div>
                                <div className="font-medium text-emerald-600 dark:text-emerald-400">
                                  {NON_FIXED_REASON_LABELS[eq.classification.reason]}
                                </div>
                                {eq.classification.note && (
                                  <div className="text-[11px] text-[var(--app-text-muted)] mt-0.5 max-w-[240px] truncate">
                                    {eq.classification.note}
                                  </div>
                                )}
                              </div>
                            ) : (
                              <span className="text-amber-600 dark:text-amber-400">待核查 · 未绑定财务卡</span>
                            )}
                          </td>
                          <td className="py-2.5 px-3 text-right whitespace-nowrap">
                            {canManage && (
                              <div className="inline-flex items-center gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => {
                                    setQuickBindEquipment(eq);
                                    setQuickBindSearch(eq.department || '');
                                  }}
                                  className="px-2.5 py-1 text-xs font-medium rounded-md border border-[var(--app-border)] hover:border-[var(--app-accent)] hover:text-[var(--app-accent)] inline-flex items-center gap-1 cursor-pointer"
                                >
                                  <Link2 className="w-3 h-3" />
                                  绑定财务卡
                                </button>
                                {eq.classification ? (
                                  <button
                                    type="button"
                                    disabled={busyKey === `uncls-${eq.id}`}
                                    onClick={() => void handleClearClassification(eq.id)}
                                    className="px-2 py-1 text-xs text-[var(--app-text-muted)] hover:text-[var(--app-text)] cursor-pointer"
                                  >
                                    撤销标定
                                  </button>
                                ) : (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      void handleBatchClassifyNonFixed(
                                        [eq.id],
                                        eq.purchasePrice > 0 && eq.purchasePrice < 1500
                                          ? 'low_value_non_fixed'
                                          : 'suspected_missing_card',
                                        eq.purchasePrice > 0 && eq.purchasePrice < 1500
                                          ? '单价未达固资门槛'
                                          : '待通知财务科核实补录卡片'
                                      )
                                    }
                                    className="px-2 py-1 text-xs rounded-md border border-[var(--app-border)] hover:bg-[var(--app-bg)] cursor-pointer"
                                  >
                                    {eq.purchasePrice > 0 && eq.purchasePrice < 1500
                                      ? '标低值非固资'
                                      : '标记待补卡'}
                                  </button>
                                )}
                              </div>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                    {filteredAssetWithoutBook.length === 0 && (
                      <tr>
                        <td colSpan={canManage ? 6 : 5} className="py-10 text-center text-[var(--app-text-muted)]">
                          当前筛选分类下暂无「有物无账」设备记录
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
                {filteredAssetWithoutBook.length > 80 && (
                  <div className="px-4 py-2 text-xs text-[var(--app-text-muted)] border-t border-[var(--app-border)] bg-[var(--app-bg)]/40">
                    仅展示前 80 条（共 {filteredAssetWithoutBook.length} 条），请使用搜索框按科室或设备名精准筛选
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      )}

      {/* ==================== TAB 4: 成套拆分与原值分摊 ==================== */}
      {subTab === 'bundles' && (
        <div className="space-y-4">
          {bundleAndUpgradeCards.length === 0 ? (
            <div className="p-10 rounded-xl border border-[var(--app-border)] bg-[var(--app-surface)] text-center space-y-2">
              <GitBranch className="w-8 h-8 text-[var(--app-text-muted)] mx-auto" />
              <div className="text-sm font-medium">暂无 1:N 成套拆分或 N:1 原值追加卡片</div>
              <div className="text-xs text-[var(--app-text-muted)]">
                在「财务卡片台账」中对任意一套组合设备（如腹腔镜系统）点击「拆分与分摊」，即可将主机、光源与光学视管等独立注册证台账关联并分摊原值。
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
              {bundleAndUpgradeCards.map(card => (
                <div
                  key={card.id}
                  className="p-4 rounded-xl border border-[var(--app-border)] bg-[var(--app-surface)] space-y-3.5 flex flex-col"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 text-xs text-[var(--app-text-muted)] font-mono tabular-nums">
                        <span>{card.cardNo}</span>
                        <span>·</span>
                        <span className="text-[var(--app-accent)] font-sans font-medium">
                          {card.effectiveRelationType === 'unmatched'
                            ? '-'
                            : RELATION_TYPE_LABELS[card.effectiveRelationType]}
                        </span>
                        <span>·</span>
                        <span>{card.department}</span>
                      </div>
                      <h3 className="text-sm font-semibold mt-0.5 truncate">{card.assetName}</h3>
                    </div>
                    <button
                      type="button"
                      onClick={() => setAllocationCardId(card.id)}
                      className="px-3 py-1.5 text-xs font-medium rounded-lg border border-[var(--app-border)] hover:border-[var(--app-accent)] hover:text-[var(--app-accent)] cursor-pointer shrink-0 whitespace-nowrap"
                    >
                      调整拆分与分摊
                    </button>
                  </div>

                  {/* Balance & Repair Metrics */}
                  <div className="grid grid-cols-3 gap-3 p-3 rounded-lg bg-[var(--app-bg)]/60 border border-[var(--app-border)] text-xs">
                    <div>
                      <div className="text-[11px] text-[var(--app-text-muted)]">卡片原值</div>
                      <div className="font-mono tabular-nums font-semibold mt-0.5">
                        {formatCurrency(card.originalValue)}
                      </div>
                    </div>
                    <div>
                      <div className="text-[11px] text-[var(--app-text-muted)]">原值分摊状态</div>
                      <div
                        className={`font-mono tabular-nums font-medium mt-0.5 ${
                          card.allocationBalanced
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : 'text-amber-600 dark:text-amber-400'
                        }`}
                      >
                        {card.allocationBalanced
                          ? '100% 守恒平账'
                          : `差额 ${formatCurrency(card.allocationDiff)}`}
                      </div>
                    </div>
                    <div>
                      <div className="text-[11px] text-[var(--app-text-muted)]">整套维修归集</div>
                      <div className="font-mono tabular-nums font-medium mt-0.5 flex items-center gap-1">
                        <Wrench className="w-3 h-3 text-[var(--app-text-muted)]" />
                        <span>
                          {card.totalRepairCount}次 / ¥{card.totalRepairCost.toLocaleString()}
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* Components Breakdown */}
                  <div className="divide-y divide-[var(--app-border)] border border-[var(--app-border)] rounded-lg overflow-hidden">
                    {card.componentRepairBreakdown.map(comp => {
                      const fullEq = eqById.get(comp.equipmentId);
                      return (
                        <div
                          key={comp.equipmentId}
                          className="px-3 py-2.5 flex items-center justify-between gap-3 text-xs hover:bg-[var(--app-surface-hover)]"
                        >
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => fullEq && onViewEquipmentDetails?.(fullEq)}
                                className="font-medium truncate hover:text-[var(--app-accent)] hover:underline cursor-pointer text-left"
                              >
                                {comp.equipmentName}
                              </button>
                              <span className="text-[11px] text-[var(--app-text-muted)] shrink-0">
                                · {COMPONENT_ROLE_LABELS[comp.componentRole]}
                              </span>
                            </div>
                            <div className="text-[11px] text-[var(--app-text-muted)] font-mono tabular-nums mt-0.5 truncate">
                              {comp.registrationNo ? `注册证 ${comp.registrationNo}` : `SN ${comp.sn || '-'}`} · 维修{' '}
                              {comp.repairCount}次 / ¥{comp.repairCostTotal.toLocaleString()}
                            </div>
                          </div>
                          <div className="text-right font-mono tabular-nums shrink-0">
                            <div className="font-medium">{formatCurrency(comp.allocatedAmount)}</div>
                            <div className="text-[11px] text-[var(--app-text-muted)]">{comp.allocationRatio}%</div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* ==================== MODALS & DRAWERS ==================== */}
      {showImportModal && (
        <FinanceExcelImportModal
          onClose={() => setShowImportModal(false)}
          onImported={(nextData, batch) => {
            setOverview(nextData);
            setSubTab('matching');
            showMessage(
              'success',
              `已导入《${batch.fileName}》：新增 ${batch.insertedCount} 张，更新 ${batch.updatedCount} 张，已为您生成 ${nextData.suggestions.length} 组智能匹配推荐`
            );
            onRefreshEquipment?.();
          }}
        />
      )}

      {showExportModal && overview && (
        <JointReconciliationExportModal
          overview={overview}
          operatorName={currentUser?.name || '管理员'}
          onClose={() => setShowExportModal(false)}
        />
      )}

      {activeAllocationCard && (
        <BundleAllocationDrawer
          card={activeAllocationCard}
          allEquipment={allEquipment}
          canManage={canManage}
          onClose={() => setAllocationCardId(null)}
          onSaved={(nextData, msg) => {
            setOverview(nextData);
            showMessage('success', msg);
            onRefreshEquipment?.();
          }}
          onViewEquipmentDetails={onViewEquipmentDetails}
        />
      )}

      {/* Manual Create / Edit Finance Card Modal */}
      {showCreateCardModal && (
        <div className="fixed inset-0 z-50 bg-black/45 backdrop-blur-[2px] flex items-center justify-center p-4">
          <form
            onSubmit={handleSaveCard}
            className="w-full max-w-2xl max-h-[90vh] bg-[var(--app-surface)] text-[var(--app-text)] border border-[var(--app-border)] rounded-xl shadow-2xl flex flex-col overflow-hidden"
          >
            <div className="px-6 py-4 border-b border-[var(--app-border)] flex items-center justify-between">
              <h2 className="text-base font-semibold">
                {editingCard ? `编辑财务固定资产卡片 · ${editingCard.cardNo}` : '手工新增财务固定资产卡片'}
              </h2>
              <button
                type="button"
                onClick={() => setShowCreateCardModal(false)}
                className="w-8 h-8 rounded-lg flex items-center justify-center hover:bg-[var(--app-surface-hover)] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-6 grid grid-cols-1 sm:grid-cols-2 gap-3.5 text-xs">
              <label className="space-y-1">
                <span className="text-[var(--app-text-muted)]">
                  财务资产卡片号 <span className="text-red-500">*</span>
                </span>
                <input
                  required
                  value={formCardNo}
                  onChange={e => setFormCardNo(e.target.value)}
                  placeholder="如 GZ-2025-0321"
                  className="w-full h-9 px-3 rounded-lg border border-[var(--app-border)] bg-[var(--app-bg)] font-mono"
                />
              </label>

              <label className="space-y-1">
                <span className="text-[var(--app-text-muted)]">
                  财务资产名称 <span className="text-red-500">*</span>
                </span>
                <input
                  required
                  value={formAssetName}
                  onChange={e => setFormAssetName(e.target.value)}
                  placeholder="如 高清腹腔镜系统"
                  className="w-full h-9 px-3 rounded-lg border border-[var(--app-border)] bg-[var(--app-bg)]"
                />
              </label>

              <label className="space-y-1">
                <span className="text-[var(--app-text-muted)]">
                  卡片原值 (元) <span className="text-red-500">*</span>
                </span>
                <input
                  required
                  type="number"
                  min={0}
                  step="0.01"
                  value={formOriginalValue}
                  onChange={e => setFormOriginalValue(e.target.value)}
                  className="w-full h-9 px-3 rounded-lg border border-[var(--app-border)] bg-[var(--app-bg)] font-mono tabular-nums"
                />
              </label>

              <label className="space-y-1">
                <span className="text-[var(--app-text-muted)]">使用科室</span>
                <input
                  list="fa-dept-datalist"
                  value={formDepartment}
                  onChange={e => setFormDepartment(e.target.value)}
                  className="w-full h-9 px-3 rounded-lg border border-[var(--app-border)] bg-[var(--app-bg)]"
                />
                <datalist id="fa-dept-datalist">
                  {deptOptions.map(d => (
                    <option key={d} value={d} />
                  ))}
                </datalist>
              </label>

              <label className="space-y-1">
                <span className="text-[var(--app-text-muted)]">累计折旧 (元)</span>
                <input
                  type="number"
                  min={0}
                  step="0.01"
                  value={formAccDep}
                  onChange={e => setFormAccDep(e.target.value)}
                  className="w-full h-9 px-3 rounded-lg border border-[var(--app-border)] bg-[var(--app-bg)] font-mono tabular-nums"
                />
              </label>

              <label className="space-y-1">
                <span className="text-[var(--app-text-muted)]">账面净值 (留空则自动计算)</span>
                <input
                  type="number"
                  min={0}
                  step="0.01"
                  value={formNetValue}
                  onChange={e => setFormNetValue(e.target.value)}
                  className="w-full h-9 px-3 rounded-lg border border-[var(--app-border)] bg-[var(--app-bg)] font-mono tabular-nums"
                />
              </label>

              <label className="space-y-1">
                <span className="text-[var(--app-text-muted)]">规格型号</span>
                <input
                  value={formModel}
                  onChange={e => setFormModel(e.target.value)}
                  className="w-full h-9 px-3 rounded-lg border border-[var(--app-border)] bg-[var(--app-bg)]"
                />
              </label>

              <label className="space-y-1">
                <span className="text-[var(--app-text-muted)]">出厂序列号 (SN)</span>
                <input
                  value={formSn}
                  onChange={e => setFormSn(e.target.value)}
                  className="w-full h-9 px-3 rounded-lg border border-[var(--app-border)] bg-[var(--app-bg)] font-mono"
                />
              </label>

              <label className="space-y-1">
                <span className="text-[var(--app-text-muted)]">会计凭证号</span>
                <input
                  value={formVoucherNo}
                  onChange={e => setFormVoucherNo(e.target.value)}
                  placeholder="如 记-202505-0108"
                  className="w-full h-9 px-3 rounded-lg border border-[var(--app-border)] bg-[var(--app-bg)] font-mono"
                />
              </label>

              <label className="space-y-1">
                <span className="text-[var(--app-text-muted)]">入账日期</span>
                <input
                  type="date"
                  value={formAccountingDate}
                  onChange={e => setFormAccountingDate(e.target.value)}
                  className="w-full h-9 px-3 rounded-lg border border-[var(--app-border)] bg-[var(--app-bg)] font-mono"
                />
              </label>

              <label className="space-y-1">
                <span className="text-[var(--app-text-muted)]">生产厂家 / 品牌</span>
                <input
                  value={formManufacturer}
                  onChange={e => setFormManufacturer(e.target.value)}
                  className="w-full h-9 px-3 rounded-lg border border-[var(--app-border)] bg-[var(--app-bg)]"
                />
              </label>

              <label className="space-y-1">
                <span className="text-[var(--app-text-muted)]">资金来源</span>
                <select
                  value={formFundingSource}
                  onChange={e => setFormFundingSource(e.target.value)}
                  className="w-full h-9 px-3 rounded-lg border border-[var(--app-border)] bg-[var(--app-bg)]"
                >
                  {['医院自筹', '财政拨款', '科教专项', '接受捐赠', '调拨划转'].map(s => (
                    <option key={s} value={s}>
                      {s}
                    </option>
                  ))}
                </select>
              </label>

              <label className="space-y-1">
                <span className="text-[var(--app-text-muted)]">账面状态</span>
                <select
                  value={formBookStatus}
                  onChange={e => setFormBookStatus(e.target.value as FinanceAssetBookStatus)}
                  className="w-full h-9 px-3 rounded-lg border border-[var(--app-border)] bg-[var(--app-bg)]"
                >
                  {(Object.keys(BOOK_STATUS_LABELS) as FinanceAssetBookStatus[]).map(k => (
                    <option key={k} value={k}>
                      {BOOK_STATUS_LABELS[k]}
                    </option>
                  ))}
                </select>
              </label>

              <label className="space-y-1">
                <span className="text-[var(--app-text-muted)]">差异核查结论</span>
                <select
                  value={formAuditResolution}
                  onChange={e => setFormAuditResolution(e.target.value as FinanceCardAuditResolution)}
                  className="w-full h-9 px-3 rounded-lg border border-[var(--app-border)] bg-[var(--app-bg)]"
                >
                  {(Object.keys(AUDIT_RESOLUTION_LABELS) as FinanceCardAuditResolution[]).map(k => (
                    <option key={k} value={k}>
                      {AUDIT_RESOLUTION_LABELS[k]}
                    </option>
                  ))}
                </select>
              </label>

              <label className="sm:col-span-2 space-y-1">
                <span className="text-[var(--app-text-muted)]">存放地点 / 核查备注</span>
                <input
                  value={formAuditNote}
                  onChange={e => setFormAuditNote(e.target.value)}
                  placeholder="填写对账核查情况或成套说明"
                  className="w-full h-9 px-3 rounded-lg border border-[var(--app-border)] bg-[var(--app-bg)]"
                />
              </label>
            </div>

            <div className="px-6 py-3.5 border-t border-[var(--app-border)] flex justify-end gap-2 bg-[var(--app-bg)]/40">
              <button
                type="button"
                onClick={() => setShowCreateCardModal(false)}
                className="px-4 py-2 text-xs font-medium rounded-lg border border-[var(--app-border)] cursor-pointer"
              >
                取消
              </button>
              <button
                type="submit"
                disabled={busyKey === 'save-card'}
                className="px-4 py-2 text-xs font-medium rounded-lg bg-[var(--app-accent)] text-white cursor-pointer disabled:opacity-50"
              >
                {busyKey === 'save-card' ? '保存中...' : '保存财务卡片'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Quick Bind Modal (from 「有物无账」 equipment -> bind to any existing finance card) */}
      {quickBindEquipment && overview && (
        <div className="fixed inset-0 z-50 bg-black/45 backdrop-blur-[2px] flex items-center justify-center p-4">
          <div className="w-full max-w-xl bg-[var(--app-surface)] text-[var(--app-text)] border border-[var(--app-border)] rounded-xl shadow-2xl overflow-hidden flex flex-col max-h-[82vh]">
            <div className="px-5 py-3.5 border-b border-[var(--app-border)] flex items-center justify-between gap-3">
              <div className="min-w-0">
                <h3 className="text-sm font-semibold truncate">
                  为「{quickBindEquipment.name}」绑定财务资产卡片
                </h3>
                <p className="text-xs text-[var(--app-text-muted)] font-mono mt-0.5">
                  {quickBindEquipment.department} · 参考价 {formatCurrency(quickBindEquipment.purchasePrice)}（可绑定未匹配卡片，或加入已有成套卡片）
                </p>
              </div>
              <button
                type="button"
                onClick={() => setQuickBindEquipment(null)}
                className="w-7 h-7 rounded-lg flex items-center justify-center hover:bg-[var(--app-surface-hover)] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-4 border-b border-[var(--app-border)]">
              <div className="relative">
                <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-[var(--app-text-muted)]" />
                <input
                  type="text"
                  value={quickBindSearch}
                  onChange={e => setQuickBindSearch(e.target.value)}
                  placeholder="搜索财务卡片号 / 资产名称 / 使用科室..."
                  className="w-full h-9 pl-8.5 pr-3 text-xs rounded-lg border border-[var(--app-border)] bg-[var(--app-bg)]"
                />
              </div>
            </div>

            <div className="flex-1 overflow-y-auto divide-y divide-[var(--app-border)]">
              {overview.cards
                .filter(c => {
                  const q = quickBindSearch.trim().toLowerCase();
                  if (!q) return true;
                  return `${c.cardNo} ${c.assetName} ${c.department} ${c.model || ''}`
                    .toLowerCase()
                    .includes(q);
                })
                .slice(0, 25)
                .map(card => (
                  <div
                    key={card.id}
                    className="px-4 py-3 flex items-center justify-between gap-3 hover:bg-[var(--app-surface-hover)]"
                  >
                    <div className="min-w-0">
                      <div className="text-xs font-medium truncate">
                        <span className="font-mono mr-1.5">{card.cardNo}</span>
                        {card.assetName}
                      </div>
                      <div className="text-[11px] text-[var(--app-text-muted)] font-mono tabular-nums mt-0.5">
                        {card.department} · 原值 {formatCurrency(card.originalValue)} ·{' '}
                        {card.links.length === 0
                          ? '未匹配（将建立 1:1）'
                          : `已关联 ${card.links.length} 台（将加入 1:N 成套拆分）`}
                      </div>
                    </div>
                    <button
                      type="button"
                      disabled={busyKey === `qbind-${card.id}`}
                      onClick={() => void handleQuickBindToCard(card, quickBindEquipment)}
                      className="px-3 py-1.5 text-xs font-medium rounded-md bg-[var(--app-accent)] text-white hover:opacity-90 cursor-pointer shrink-0 whitespace-nowrap"
                    >
                      {card.links.length === 0 ? '建立 1:1 关联' : '加入成套卡片'}
                    </button>
                  </div>
                ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
