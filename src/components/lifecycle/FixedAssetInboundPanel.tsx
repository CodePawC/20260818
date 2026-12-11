import React, { useState, useEffect, useMemo, useCallback } from 'react';
import {
  FileSpreadsheet,
  Send,
  CheckCircle2,
  SlidersHorizontal,
  Search,
  RefreshCw,
  Download,
  Code2,
  Calculator,
  Plus,
  X,
  Copy,
  Check,
  Printer,
  Link2,
  AlertTriangle,
  ShieldCheck
} from 'lucide-react';
import type { AuthUser, MedicalEquipment } from '../../types';
import type {
  AssetAccountingDecision,
  AssetFundingSource,
  AssetValuationBasis,
  FixedAssetErpIntegrationConfig,
  FixedAssetInboundStatus,
  FixedAssetInboundVoucher,
  FixedAssetPushLog
} from '../../types/fixedAssetInboundTypes';
import {
  ASSET_DECISION_LABELS,
  evaluateFixedAssetCapitalization
} from '../../utils/fixedAssetCapitalizationEngine';
import {
  canApproveFinanceOrAuditByPolicy,
  canManageMasterDataByPolicy,
  resolveRoleArchetype
} from '../../utils/rbacPolicy';
import { FixedAssetDepreciationPanel } from './FixedAssetDepreciationPanel';
import { AssetChangeOrdersPanel } from './AssetChangeOrdersPanel';

interface FixedAssetInboundPanelProps {
  equipmentList: MedicalEquipment[];
  currentUser?: AuthUser;
  showToast?: (message: string, type?: 'success' | 'info' | 'warning') => void;
}

const INBOUND_STATUS_META: Record<FixedAssetInboundStatus, { label: string; color: string }> = {
  pending_commissioning: { label: '待五方验收转固', color: 'text-amber-700' },
  ready_for_erp: { label: '待财务建卡入账', color: 'text-blue-700' },
  pushed: { label: '已推送待回写', color: 'text-indigo-700' },
  accounted: { label: '财务已正式入账', color: 'text-emerald-700' },
  rejected: { label: '财务退回补正', color: 'text-rose-600' },
  not_applicable: { label: '非固资分流归档', color: 'text-slate-500' }
};

function escapeCsvCell(val: unknown): string {
  const s = String(val ?? '');
  const safe = /^[=+\-@]/.test(s) ? `'${s}` : s;
  return `"${safe.replace(/"/g, '""')}"`;
}

export const FixedAssetInboundPanel: React.FC<FixedAssetInboundPanelProps> = ({
  equipmentList,
  currentUser,
  showToast
}) => {
  const canManage = useMemo(
    () => canApproveFinanceOrAuditByPolicy(currentUser) || canManageMasterDataByPolicy(currentUser),
    [currentUser]
  );
  const canConfigErp = useMemo(() => {
    const arch = resolveRoleArchetype(currentUser);
    return arch === 'admin' || arch === 'financial';
  }, [currentUser]);

  const [sectionView, setSectionView] = useState<
    'vouchers' | 'depreciation' | 'change_orders' | 'evaluator' | 'api_config'
  >('vouchers');
  const [vouchers, setVouchers] = useState<FixedAssetInboundVoucher[]>([]);
  const [config, setConfig] = useState<FixedAssetErpIntegrationConfig | null>(null);
  const [envStatus, setEnvStatus] = useState<{ erpApiKeyConfigured: boolean; webhookSecretConfigured: boolean }>({
    erpApiKeyConfigured: false,
    webhookSecretConfigured: false
  });
  const [pushLogs, setPushLogs] = useState<FixedAssetPushLog[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  // 筛选
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [decisionFilter, setDecisionFilter] = useState<string>('all');
  const [keyword, setKeyword] = useState<string>('');

  // 实时判定测算器输入
  const [evalName, setEvalName] = useState<string>('多参数心电监护仪');
  const [evalPrice, setEvalPrice] = useState<string>('18500');
  const [evalQty, setEvalQty] = useState<string>('1');
  const [evalLifespan, setEvalLifespan] = useState<string>('6');
  const [evalOwnership, setEvalOwnership] = useState<string>('医院自有');
  const [evalBasis, setEvalBasis] = useState<AssetValuationBasis>('medical_specialized');
  const [evalBulk, setEvalBulk] = useState<boolean>(false);

  // 新建入库单弹窗
  const [isGenerateOpen, setIsGenerateOpen] = useState<boolean>(false);
  const [genEqSearch, setGenEqSearch] = useState<string>('');
  const [genEquipmentId, setGenEquipmentId] = useState<string>('');
  const [genBasis, setGenBasis] = useState<AssetValuationBasis>('medical_specialized');
  const [genFunding, setGenFunding] = useState<AssetFundingSource>('医院自筹');
  const [genSubmitting, setGenSubmitting] = useState<boolean>(false);

  // 查看标准入库单与 JSON 报文弹窗
  const [inspectVoucher, setInspectVoucher] = useState<FixedAssetInboundVoucher | null>(null);
  const [copiedJson, setCopiedJson] = useState<boolean>(false);

  // 财务复核修改弹窗
  const [editingVoucher, setEditingVoucher] = useState<FixedAssetInboundVoucher | null>(null);
  const [editDecision, setEditDecision] = useState<AssetAccountingDecision>('fixed_asset');
  const [editGbCode, setEditGbCode] = useState<string>('');
  const [editGbName, setEditGbName] = useState<string>('');
  const [editFunding, setEditFunding] = useState<AssetFundingSource>('医院自筹');
  const [editYears, setEditYears] = useState<string>('6');
  const [editOverrideReason, setEditOverrideReason] = useState<string>('');

  // 财务回写（正式卡片号与凭证号）弹窗
  const [callbackVoucher, setCallbackVoucher] = useState<FixedAssetInboundVoucher | null>(null);
  const [cbStatus, setCbStatus] = useState<'accounted' | 'rejected'>('accounted');
  const [cbCardNo, setCbCardNo] = useState<string>('');
  const [cbVoucherNo, setCbVoucherNo] = useState<string>('');
  const [cbDate, setCbDate] = useState<string>(() => new Date().toISOString().slice(0, 10));
  const [cbRejectReason, setCbRejectReason] = useState<string>('');
  const [pushingId, setPushingId] = useState<string | null>(null);

  // ERP 配置表单
  const [cfgSystemName, setCfgSystemName] = useState<string>('');
  const [cfgWebhookUrl, setCfgWebhookUrl] = useState<string>('');
  const [cfgOrgCode, setCfgOrgCode] = useState<string>('');
  const [cfgOrgName, setCfgOrgName] = useState<string>('');
  const [cfgAutoPush, setCfgAutoPush] = useState<boolean>(false);
  const [cfgSaving, setCfgSaving] = useState<boolean>(false);

  const fetchAll = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const [vRes, cRes, lRes] = await Promise.all([
        fetch('/api/fixed-asset-inbound/vouchers'),
        fetch('/api/fixed-asset-inbound/integration-config'),
        fetch('/api/fixed-asset-inbound/push-logs')
      ]);
      const [vJson, cJson, lJson] = await Promise.all([vRes.json(), cRes.json(), lRes.json()]);
      if (!vRes.ok || !vJson?.success) throw new Error(vJson?.error || '读取固定资产入库单失败');
      setVouchers(vJson.data || []);
      if (cRes.ok && cJson?.success && cJson.data) {
        setConfig(cJson.data);
        setCfgSystemName(cJson.data.erpSystemName || '');
        setCfgWebhookUrl(cJson.data.webhookUrl || '');
        setCfgOrgCode(cJson.data.hospitalOrgCode || '');
        setCfgOrgName(cJson.data.hospitalOrgName || '');
        setCfgAutoPush(Boolean(cJson.data.autoPushOnCommissioned));
        if (cJson.envStatus) setEnvStatus(cJson.envStatus);
      }
      if (lRes.ok && lJson?.success) {
        setPushLogs(lJson.data || []);
      }
    } catch (err: any) {
      setLoadError(err?.message || '读取固定资产入库数据失败');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void fetchAll();
  }, [fetchAll]);

  const evalResult = useMemo(
    () =>
      evaluateFixedAssetCapitalization({
        equipmentName: evalName,
        unitPrice: Number(evalPrice) || 0,
        quantity: Number(evalQty) || 1,
        expectedLifespanYears: Number(evalLifespan) || 0,
        assetOwnership: evalOwnership,
        valuationBasis: evalBasis,
        isBulkPurchase: evalBulk,
        isUpgradeToExisting: evalBasis === 'upgrade_module'
      }),
    [evalName, evalPrice, evalQty, evalLifespan, evalOwnership, evalBasis, evalBulk]
  );

  const kpis = useMemo(() => {
    const pendingComm = vouchers.filter(v => v.inboundStatus === 'pending_commissioning').length;
    const readyForErp = vouchers.filter(v => v.inboundStatus === 'ready_for_erp' || v.inboundStatus === 'pushed').length;
    const accounted = vouchers.filter(v => v.inboundStatus === 'accounted').length;
    const diverted = vouchers.filter(v => !v.shouldCreateFixedAssetCard).length;
    const accountedAmount = vouchers
      .filter(v => v.inboundStatus === 'accounted')
      .reduce((s, v) => s + (v.totalAmount || 0), 0);
    return { pendingComm, readyForErp, accounted, diverted, accountedAmount };
  }, [vouchers]);

  const filteredVouchers = useMemo(() => {
    return vouchers.filter(v => {
      if (statusFilter !== 'all' && v.inboundStatus !== statusFilter) return false;
      if (decisionFilter !== 'all' && v.decision !== decisionFilter) return false;
      if (keyword.trim()) {
        const q = keyword.trim().toLowerCase();
        const hit =
          v.voucherNo.toLowerCase().includes(q) ||
          v.equipmentName.toLowerCase().includes(q) ||
          v.assetNo.toLowerCase().includes(q) ||
          v.department.toLowerCase().includes(q) ||
          (v.contractNo || '').toLowerCase().includes(q) ||
          (v.financeAssetCardNo || '').toLowerCase().includes(q) ||
          (v.accountingVoucherNo || '').toLowerCase().includes(q);
        if (!hit) return false;
      }
      return true;
    });
  }, [vouchers, statusFilter, decisionFilter, keyword]);

  const selectableEquipment = useMemo(() => {
    const q = genEqSearch.trim().toLowerCase();
    const active = equipmentList.filter(e => e.status !== '停用/报废');
    if (!q) return active.slice(0, 80);
    return active
      .filter(
        e =>
          e.name.toLowerCase().includes(q) ||
          e.department.toLowerCase().includes(q) ||
          (e.assetNo || '').toLowerCase().includes(q) ||
          (e.sn || '').toLowerCase().includes(q)
      )
      .slice(0, 80);
  }, [equipmentList, genEqSearch]);

  const handleGenerateVoucher = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!genEquipmentId) {
      showToast?.('请选择要生成固定资产入库单的设备', 'warning');
      return;
    }
    setGenSubmitting(true);
    try {
      const res = await fetch('/api/fixed-asset-inbound/vouchers', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          equipmentId: genEquipmentId,
          valuationBasis: genBasis,
          fundingSource: genFunding,
          isUpgradeToExisting: genBasis === 'upgrade_module'
        })
      });
      const json = await res.json();
      if (!res.ok || !json?.success) throw new Error(json?.error || '生成入库单失败');
      setIsGenerateOpen(false);
      setGenEquipmentId('');
      showToast?.(`已生成标准入库单【${json.data.voucherNo}】（判定：${json.data.decisionLabel}）`, 'success');
      await fetchAll();
    } catch (err: any) {
      showToast?.(err?.message || '生成失败', 'warning');
    } finally {
      setGenSubmitting(false);
    }
  };

  const handleSaveFinanceEdit = async () => {
    if (!editingVoucher) return;
    try {
      const res = await fetch(`/api/fixed-asset-inbound/vouchers/${encodeURIComponent(editingVoucher.id)}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          decision: editDecision,
          gbCategoryCode: editGbCode.trim(),
          gbCategoryName: editGbName.trim(),
          fundingSource: editFunding,
          depreciationYears: Number(editYears) || 0,
          overrideReason: editOverrideReason.trim()
        })
      });
      const json = await res.json();
      if (!res.ok || !json?.success) throw new Error(json?.error || '保存复核口径失败');
      setEditingVoucher(null);
      showToast?.(`已更新入库单【${editingVoucher.voucherNo}】的财务核算口径`, 'success');
      await fetchAll();
    } catch (err: any) {
      showToast?.(err?.message || '保存失败', 'warning');
    }
  };

  const handlePushToErp = async (voucher: FixedAssetInboundVoucher) => {
    if (pushingId) return;
    setPushingId(voucher.id);
    try {
      const res = await fetch(`/api/fixed-asset-inbound/vouchers/${encodeURIComponent(voucher.id)}/push`, {
        method: 'POST'
      });
      const json = await res.json();
      if (!res.ok || !json?.success) {
        showToast?.(json?.message || json?.error || '推送失败，请检查外部接口配置', 'warning');
      } else {
        showToast?.(json.message || '已成功推送至外部财务/国资系统', 'success');
      }
      await fetchAll();
    } catch (err: any) {
      showToast?.(err?.message || '推送异常', 'warning');
    } finally {
      setPushingId(null);
    }
  };

  const handleSubmitErpCallback = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!callbackVoucher) return;
    try {
      const res = await fetch('/api/external/fixed-assets/inbound-callback', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          voucherId: callbackVoucher.id,
          voucherNo: callbackVoucher.voucherNo,
          status: cbStatus,
          financeAssetCardNo: cbCardNo.trim(),
          accountingVoucherNo: cbVoucherNo.trim(),
          accountedAt: cbDate,
          rejectionReason: cbRejectReason.trim()
        })
      });
      const json = await res.json();
      if (!res.ok || !json?.success) throw new Error(json?.error || '财务回写失败');
      if (json.updatedEquipment) {
        window.dispatchEvent(
          new CustomEvent('medtech:equipment-updated', { detail: { equipment: json.updatedEquipment } })
        );
      }
      setCallbackVoucher(null);
      showToast?.(
        cbStatus === 'accounted'
          ? `财务入账回写完成：国资卡片号 ${cbCardNo.trim()} 已反向同步至设备主台账`
          : `已标记财务退回补正（单号 ${callbackVoucher.voucherNo}）`,
        cbStatus === 'accounted' ? 'success' : 'info'
      );
      await fetchAll();
    } catch (err: any) {
      showToast?.(err?.message || '回写失败', 'warning');
    }
  };

  const handleSaveErpConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    setCfgSaving(true);
    try {
      const res = await fetch('/api/fixed-asset-inbound/integration-config', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          enabled: true,
          erpSystemName: cfgSystemName.trim(),
          webhookUrl: cfgWebhookUrl.trim(),
          hospitalOrgCode: cfgOrgCode.trim(),
          hospitalOrgName: cfgOrgName.trim(),
          autoPushOnCommissioned: cfgAutoPush
        })
      });
      const json = await res.json();
      if (!res.ok || !json?.success) throw new Error(json?.error || '保存接口配置失败');
      setConfig(json.data);
      showToast?.('外部财务/国资对接参数已保存', 'success');
    } catch (err: any) {
      showToast?.(err?.message || '保存失败', 'warning');
    } finally {
      setCfgSaving(false);
    }
  };

  const handleExportCsv = () => {
    const headers = [
      '入库单号',
      '核算判定结论',
      '是否建固资卡',
      '设备名称',
      '规格型号',
      '序列号SN',
      '注册证号',
      '国标分类编码(GB/T 14885)',
      '国标分类名称',
      '使用科室',
      '产权归属',
      '资金来源',
      '购置原值(元)',
      '折旧方法',
      '折旧年限(年)',
      '采购合同号',
      '验收单号',
      '发票号码汇总',
      '入账状态',
      '国资正式卡片号',
      '财务凭证号',
      '入账日期'
    ];
    const rows = filteredVouchers.map(v => [
      v.voucherNo,
      v.decisionLabel,
      v.shouldCreateFixedAssetCard ? '是' : '否',
      v.equipmentName,
      v.model,
      v.sn,
      v.registrationNo || '',
      v.gbCategoryCode,
      v.gbCategoryName,
      v.department,
      v.assetOwnership,
      v.fundingSource,
      v.totalAmount,
      v.depreciationMethod,
      v.depreciationYears,
      v.contractNo || '',
      v.acceptanceNo || '',
      (v.invoices || []).map(i => i.invoiceNumber).join('; '),
      INBOUND_STATUS_META[v.inboundStatus]?.label || v.inboundStatus,
      v.financeAssetCardNo || '',
      v.accountingVoucherNo || '',
      v.accountedAt || ''
    ]);
    const csv = '\uFEFF' + [headers, ...rows].map(r => r.map(escapeCsvCell).join(',')).join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `固定资产标准入库单导出_${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    showToast?.(`已导出 ${filteredVouchers.length} 条固定资产标准入库单 CSV（可直接导入财务/国资系统）`, 'success');
  };

  const inspectJsonString = useMemo(() => {
    if (!inspectVoucher) return '';
    return JSON.stringify(
      {
        schemaVersion: '1.0',
        hospitalOrgCode: config?.hospitalOrgCode || '12371121494695031X',
        hospitalOrgName: config?.hospitalOrgName || '五莲县人民医院',
        voucherNo: inspectVoucher.voucherNo,
        accountingDecision: inspectVoucher.decision,
        shouldCreateFixedAssetCard: inspectVoucher.shouldCreateFixedAssetCard,
        assetInfo: {
          equipmentId: inspectVoucher.equipmentId,
          tempAssetNo: inspectVoucher.assetNo,
          name: inspectVoucher.equipmentName,
          model: inspectVoucher.model,
          serialNumber: inspectVoucher.sn,
          registrationNo: inspectVoucher.registrationNo || '',
          gbCategoryCode: inspectVoucher.gbCategoryCode,
          gbCategoryName: inspectVoucher.gbCategoryName,
          manufacturer: inspectVoucher.manufacturer,
          supplier: inspectVoucher.supplier,
          department: inspectVoucher.department,
          usageLocation: inspectVoucher.usageLocation,
          assetOwnership: inspectVoucher.assetOwnership
        },
        financialInfo: {
          fundingSource: inspectVoucher.fundingSource,
          quantity: inspectVoucher.quantity,
          unitPrice: inspectVoucher.unitPrice,
          totalAmount: inspectVoucher.totalAmount,
          depreciationMethod: inspectVoucher.depreciationMethod,
          depreciationYears: inspectVoucher.depreciationYears,
          residualRate: inspectVoucher.residualRate,
          purchaseDate: inspectVoucher.purchaseDate,
          enableDate: inspectVoucher.enableDate || inspectVoucher.acceptanceDate || ''
        },
        sourceDocuments: {
          contractNo: inspectVoucher.contractNo || '',
          acceptanceNo: inspectVoucher.acceptanceNo || '',
          invoices: inspectVoucher.invoices
        },
        erpWriteback: {
          inboundStatus: inspectVoucher.inboundStatus,
          financeAssetCardNo: inspectVoucher.financeAssetCardNo || '',
          accountingVoucherNo: inspectVoucher.accountingVoucherNo || '',
          accountedAt: inspectVoucher.accountedAt || ''
        }
      },
      null,
      2
    );
  }, [inspectVoucher, config]);

  return (
    <div className="space-y-4">
      {/* 4 项核心 KPI */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="bg-white p-4 rounded-xl border border-slate-200">
          <div className="text-[11px] font-medium text-slate-500">待五方转固门禁放行</div>
          <div className="mt-1.5 text-xl font-bold font-mono tabular-nums text-amber-700">
            {kpis.pendingComm} 单
          </div>
          <div className="mt-1 text-[11px] text-slate-400">验收合格转固后自动进入财务队列</div>
        </div>
        <div className="bg-white p-4 rounded-xl border border-slate-200">
          <div className="text-[11px] font-medium text-slate-500">已转固 · 待财务建卡入账</div>
          <div className="mt-1.5 text-xl font-bold font-mono tabular-nums text-blue-700">
            {kpis.readyForErp} 单
          </div>
          <div className="mt-1 text-[11px] text-slate-400">可供 ERP 拉取或主动推送建卡</div>
        </div>
        <div className="bg-white p-4 rounded-xl border border-slate-200">
          <div className="text-[11px] font-medium text-slate-500">财务已正式入账建卡</div>
          <div className="mt-1.5 text-xl font-bold font-mono tabular-nums text-emerald-700">
            {kpis.accounted} 单
          </div>
          <div className="mt-1 text-[11px] text-slate-400 font-mono tabular-nums">
            累计入账 ¥{(kpis.accountedAmount / 10000).toFixed(1)} 万
          </div>
        </div>
        <div className="bg-white p-4 rounded-xl border border-slate-200">
          <div className="text-[11px] font-medium text-slate-500">低值/投放/费用化分流</div>
          <div className="mt-1.5 text-xl font-bold font-mono tabular-nums text-slate-800">
            {kpis.diverted} 单
          </div>
          <div className="mt-1 text-[11px] text-slate-400">未达固资红线或非自有产权已自动拦截</div>
        </div>
      </div>

      {/* 内部分区切换 + 快捷动作 */}
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex items-center gap-1.5 flex-wrap">
          <button
            type="button"
            onClick={() => setSectionView('vouchers')}
            className={`px-3 py-1.5 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              sectionView === 'vouchers'
                ? 'bg-blue-600 text-white'
                : 'bg-white text-slate-600 border border-slate-200 hover:text-slate-900'
            }`}
          >
            标准固定资产入库单 ({vouchers.length})
          </button>
          <button
            type="button"
            onClick={() => setSectionView('depreciation')}
            className={`px-3 py-1.5 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer inline-flex items-center gap-1 ${
              sectionView === 'depreciation'
                ? 'bg-blue-600 text-white'
                : 'bg-white text-slate-600 border border-slate-200 hover:text-slate-900'
            }`}
          >
            <FileSpreadsheet className="w-3.5 h-3.5" />
            月度折旧与财务对账
          </button>
          <button
            type="button"
            onClick={() => setSectionView('change_orders')}
            className={`px-3 py-1.5 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer inline-flex items-center gap-1 ${
              sectionView === 'change_orders'
                ? 'bg-blue-600 text-white'
                : 'bg-white text-slate-600 border border-slate-200 hover:text-slate-900'
            }`}
          >
            <SlidersHorizontal className="w-3.5 h-3.5" />
            资产变动单(调拨/增资/封存)
          </button>
          <button
            type="button"
            onClick={() => setSectionView('evaluator')}
            className={`px-3 py-1.5 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer inline-flex items-center gap-1 ${
              sectionView === 'evaluator'
                ? 'bg-blue-600 text-white'
                : 'bg-white text-slate-600 border border-slate-200 hover:text-slate-900'
            }`}
          >
            <Calculator className="w-3.5 h-3.5" />
            固定资产入账判定规则与试算
          </button>
          <button
            type="button"
            onClick={() => setSectionView('api_config')}
            className={`px-3 py-1.5 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer inline-flex items-center gap-1 ${
              sectionView === 'api_config'
                ? 'bg-blue-600 text-white'
                : 'bg-white text-slate-600 border border-slate-200 hover:text-slate-900'
            }`}
          >
            <Link2 className="w-3.5 h-3.5" />
            财务/国资标准接口与 Webhook ({pushLogs.length})
          </button>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => void fetchAll()}
            disabled={loading}
            className="px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-white hover:bg-slate-50 border border-slate-200 rounded-lg inline-flex items-center gap-1 whitespace-nowrap cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            刷新
          </button>
          <button
            type="button"
            onClick={handleExportCsv}
            className="px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-white hover:bg-slate-50 border border-slate-200 rounded-lg inline-flex items-center gap-1 whitespace-nowrap cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            导出财务 CSV
          </button>
          {canManage && (
            <button
              type="button"
              onClick={() => setIsGenerateOpen(true)}
              className="px-3 py-1.5 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg inline-flex items-center gap-1 whitespace-nowrap cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              生成设备入库单
            </button>
          )}
        </div>
      </div>

      {loadError && (
        <div className="p-3.5 rounded-lg bg-rose-50 border border-rose-200 text-xs text-rose-700">
          {loadError}
        </div>
      )}

      {/* 分区 1.5：月度折旧计提台账与财务卡片号对账 */}
      {sectionView === 'depreciation' && <FixedAssetDepreciationPanel />}

      {/* 分区 1.8：固定资产正式变动单闭环（调拨 / 增资 / 封存停提折旧 / 产权变更） */}
      {sectionView === 'change_orders' && (
        <AssetChangeOrdersPanel
          equipmentList={equipmentList}
          currentUser={currentUser}
          onApprovedSync={() => void fetchAll()}
          showToast={showToast}
        />
      )}

      {/* 分区 1：标准固定资产入库单台账 */}
      {sectionView === 'vouchers' && (
        <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
          <div className="p-3.5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2.5">
            <div className="flex flex-wrap items-center gap-2">
              <select
                value={statusFilter}
                onChange={e => setStatusFilter(e.target.value)}
                className="py-1.5 px-2.5 text-xs border border-slate-200 rounded-lg bg-white text-slate-700"
              >
                <option value="all">全部入账状态</option>
                <option value="pending_commissioning">待五方验收转固</option>
                <option value="ready_for_erp">待财务建卡入账</option>
                <option value="pushed">已推送待回写</option>
                <option value="accounted">财务已正式入账</option>
                <option value="rejected">财务退回补正</option>
                <option value="not_applicable">非固资分流归档</option>
              </select>
              <select
                value={decisionFilter}
                onChange={e => setDecisionFilter(e.target.value)}
                className="py-1.5 px-2.5 text-xs border border-slate-200 rounded-lg bg-white text-slate-700"
              >
                <option value="all">全部判定口径</option>
                <option value="fixed_asset">入库固定资产</option>
                <option value="original_value_upgrade">既有资产原值调增</option>
                <option value="low_value_durable">低值耐用品</option>
                <option value="external_memo_asset">投放/租赁备查账</option>
                <option value="consumable_expense">费用化/低值易耗品</option>
              </select>
            </div>
            <div className="relative w-full sm:w-64">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={keyword}
                onChange={e => setKeyword(e.target.value)}
                placeholder="搜索入库单号、设备、卡片号、凭证号..."
                className="w-full pl-8 pr-3 py-1.5 text-xs border border-slate-200 rounded-lg focus:outline-none focus:border-blue-500"
              />
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left border-collapse">
              <thead className="bg-slate-50 text-slate-600 font-semibold border-b border-slate-200">
                <tr>
                  <th className="py-3 px-4">入库单号与设备资产信息</th>
                  <th className="py-3 px-3">核算判定与国标分类</th>
                  <th className="py-3 px-3 text-right">原值 / 资金来源</th>
                  <th className="py-3 px-3">合同 / 发票 / 验收溯源</th>
                  <th className="py-3 px-3">入账状态与财务回写</th>
                  <th className="py-3 px-4 text-right">操作</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {filteredVouchers.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-10 text-center text-slate-400">
                      暂无匹配的固定资产入库单记录
                    </td>
                  </tr>
                ) : (
                  filteredVouchers.map(v => {
                    const st = INBOUND_STATUS_META[v.inboundStatus];
                    return (
                      <tr key={v.id} className="hover:bg-slate-50/70 transition-colors">
                        <td className="py-3.5 px-4">
                          <div className="font-mono font-bold text-slate-900">{v.voucherNo}</div>
                          <div className="font-semibold text-slate-800 mt-0.5">{v.equipmentName}</div>
                          <div className="text-[11px] text-slate-500 mt-0.5">
                            {v.department} · {v.model} · SN {v.sn} · {v.assetOwnership}
                          </div>
                        </td>
                        <td className="py-3.5 px-3">
                          <div
                            className={`font-semibold ${
                              v.shouldCreateFixedAssetCard ? 'text-blue-700' : 'text-slate-600'
                            }`}
                          >
                            {v.decisionLabel}
                          </div>
                          <div className="text-[11px] font-mono text-slate-500 mt-0.5">
                            {v.gbCategoryCode} · {v.gbCategoryName}
                          </div>
                          <div className="text-[11px] text-slate-400 mt-0.5">
                            {v.depreciationMethod}
                            {v.depreciationYears > 0 ? ` · ${v.depreciationYears}年` : ''}
                            {v.isManualOverride ? ' · 财务复核覆写' : ''}
                          </div>
                        </td>
                        <td className="py-3.5 px-3 text-right font-mono tabular-nums whitespace-nowrap">
                          <div className="font-bold text-slate-900">¥{v.totalAmount.toLocaleString()}</div>
                          <div className="text-[11px] text-slate-500 font-sans mt-0.5">{v.fundingSource}</div>
                        </td>
                        <td className="py-3.5 px-3 text-[11px] text-slate-600">
                          <div>合同 {v.contractNo || '—'} · 验收 {v.acceptanceNo || '—'}</div>
                          <div className="font-mono tabular-nums text-slate-500 mt-0.5">
                            发票 {v.invoices?.length || 0} 张（¥{(v.invoiceTotalAmount || 0).toLocaleString()}）
                          </div>
                        </td>
                        <td className="py-3.5 px-3">
                          <div className={`font-semibold ${st?.color || 'text-slate-700'}`}>
                            {st?.label || v.inboundStatus}
                          </div>
                          {v.financeAssetCardNo && (
                            <div className="text-[11px] font-mono text-emerald-700 mt-0.5">
                              卡片 {v.financeAssetCardNo} · 凭证 {v.accountingVoucherNo}
                            </div>
                          )}
                          {v.erpRejectionReason && (
                            <div className="text-[11px] text-rose-600 mt-0.5">{v.erpRejectionReason}</div>
                          )}
                        </td>
                        <td className="py-3.5 px-4 text-right whitespace-nowrap space-x-1.5">
                          <button
                            type="button"
                            onClick={() => {
                              setInspectVoucher(v);
                              setCopiedJson(false);
                            }}
                            className="px-2 py-1 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded inline-flex items-center gap-1 whitespace-nowrap cursor-pointer"
                          >
                            <Code2 className="w-3 h-3" />
                            入库单/JSON
                          </button>

                          {canManage && v.inboundStatus !== 'accounted' && (
                            <button
                              type="button"
                              onClick={() => {
                                setEditingVoucher(v);
                                setEditDecision(v.decision);
                                setEditGbCode(v.gbCategoryCode);
                                setEditGbName(v.gbCategoryName);
                                setEditFunding(v.fundingSource);
                                setEditYears(String(v.depreciationYears));
                                setEditOverrideReason(v.overrideReason || '');
                              }}
                              className="px-2 py-1 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded inline-flex items-center gap-1 whitespace-nowrap cursor-pointer"
                            >
                              <SlidersHorizontal className="w-3 h-3" />
                              财务复核
                            </button>
                          )}

                          {canManage &&
                            v.shouldCreateFixedAssetCard &&
                            (v.inboundStatus === 'ready_for_erp' ||
                              v.inboundStatus === 'pushed' ||
                              v.inboundStatus === 'rejected') && (
                              <>
                                {config?.webhookUrl && (
                                  <button
                                    type="button"
                                    disabled={pushingId === v.id}
                                    onClick={() => void handlePushToErp(v)}
                                    className="px-2 py-1 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded inline-flex items-center gap-1 whitespace-nowrap cursor-pointer disabled:opacity-50"
                                  >
                                    <Send className="w-3 h-3" />
                                    {pushingId === v.id ? '推送中...' : '推送ERP'}
                                  </button>
                                )}
                                <button
                                  type="button"
                                  onClick={() => {
                                    setCallbackVoucher(v);
                                    setCbStatus('accounted');
                                    setCbCardNo(
                                      v.financeAssetCardNo ||
                                        `GZKP-${new Date().getFullYear()}-${v.voucherNo.slice(-4)}`
                                    );
                                    setCbVoucherNo(
                                      v.accountingVoucherNo ||
                                        `记-${new Date().toISOString().slice(0, 7).replace('-', '')}-${v.voucherNo.slice(-4)}`
                                    );
                                    setCbRejectReason('');
                                  }}
                                  className="px-2 py-1 text-xs font-semibold text-emerald-700 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 rounded inline-flex items-center gap-1 whitespace-nowrap cursor-pointer"
                                >
                                  <CheckCircle2 className="w-3 h-3" />
                                  回写卡片/凭证
                                </button>
                              </>
                            )}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* 分区 2：固定资产入账判定规则与实时试算 */}
      {sectionView === 'evaluator' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div className="bg-white rounded-xl border border-slate-200 p-5 space-y-4">
            <div>
              <h3 className="text-sm font-bold text-slate-900">公立医院固定资产入账判定试算器</h3>
              <p className="text-xs text-slate-500 mt-0.5">
                依据《政府会计制度》：医疗专用设备 ≥ ¥1,500、通用设备 ≥ ¥1,000 且寿命 &gt; 1 年，或大批同类耐用物资，且为医院自有产权时纳入固定资产核算
              </p>
            </div>
            <div className="grid grid-cols-2 gap-3 text-xs">
              <div className="col-span-2">
                <label className="block font-medium text-slate-700 mb-1">设备/器械名称</label>
                <input
                  type="text"
                  value={evalName}
                  onChange={e => setEvalName(e.target.value)}
                  className="w-full p-2 border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">设备核算口径</label>
                <select
                  value={evalBasis}
                  onChange={e => setEvalBasis(e.target.value as AssetValuationBasis)}
                  className="w-full p-2 border border-slate-300 rounded-lg bg-white"
                >
                  <option value="medical_specialized">医疗专用设备（≥1,500元）</option>
                  <option value="general_equipment">通用/办公信息化设备（≥1,000元）</option>
                  <option value="bulk_durable">大批同类耐用物资</option>
                  <option value="upgrade_module">既有资产升级改造/加装模块</option>
                </select>
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">产权归属</label>
                <select
                  value={evalOwnership}
                  onChange={e => setEvalOwnership(e.target.value)}
                  className="w-full p-2 border border-slate-300 rounded-lg bg-white"
                >
                  <option value="医院自有">医院自有（自购/财政拨款）</option>
                  <option value="接受捐赠">接受捐赠（医院产权）</option>
                  <option value="厂家投放">厂家投放（无医院产权）</option>
                  <option value="租赁">融资/经营租赁</option>
                  <option value="试用">临床试用设备</option>
                </select>
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">单台含税原值 (元)</label>
                <input
                  type="number"
                  min={0}
                  value={evalPrice}
                  onChange={e => setEvalPrice(e.target.value)}
                  className="w-full p-2 border border-slate-300 rounded-lg font-mono"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">数量 (台/套) 与预计年限</label>
                <div className="grid grid-cols-2 gap-2">
                  <input
                    type="number"
                    min={1}
                    value={evalQty}
                    onChange={e => setEvalQty(e.target.value)}
                    className="w-full p-2 border border-slate-300 rounded-lg font-mono"
                    title="数量"
                  />
                  <input
                    type="number"
                    min={0}
                    step="0.5"
                    value={evalLifespan}
                    onChange={e => setEvalLifespan(e.target.value)}
                    className="w-full p-2 border border-slate-300 rounded-lg font-mono"
                    title="预计使用年限(年)"
                  />
                </div>
              </div>
              <div className="col-span-2">
                <label className="inline-flex items-center gap-2 cursor-pointer text-slate-700">
                  <input
                    type="checkbox"
                    checked={evalBulk}
                    onChange={e => setEvalBulk(e.target.checked)}
                    className="rounded border-slate-300 text-blue-600"
                  />
                  <span>属于成批购置的大批同类耐用物资（数量 ≥ 5 且总价 ≥ ¥5,000）</span>
                </label>
              </div>
            </div>
          </div>

          <div className="bg-white rounded-xl border border-slate-200 p-5 flex flex-col justify-between space-y-4">
            <div className="space-y-3">
              <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                <span className="text-xs font-semibold text-slate-500">系统自动判定结论</span>
                <span
                  className={`text-sm font-bold ${
                    evalResult.shouldCreateFixedAssetCard ? 'text-blue-700' : 'text-amber-700'
                  }`}
                >
                  {evalResult.decisionLabel}
                </span>
              </div>

              <div className="grid grid-cols-2 gap-3 text-xs">
                <div className="p-3 bg-slate-50 rounded-lg border border-slate-200">
                  <div className="text-[11px] text-slate-500">是否需要推送财务建固定资产卡</div>
                  <div className="mt-1 text-sm font-bold text-slate-900">
                    {evalResult.shouldCreateFixedAssetCard ? '需要（进入转固与财务入库队列）' : '不需要（自动分流）'}
                  </div>
                </div>
                <div className="p-3 bg-slate-50 rounded-lg border border-slate-200">
                  <div className="text-[11px] text-slate-500">推荐国标分类 (GB/T 14885)</div>
                  <div className="mt-1 text-sm font-bold font-mono text-slate-900">
                    {evalResult.gbCategoryCode}
                  </div>
                  <div className="text-[11px] text-slate-500 truncate">{evalResult.gbCategoryName}</div>
                </div>
                <div className="p-3 bg-slate-50 rounded-lg border border-slate-200">
                  <div className="text-[11px] text-slate-500">适用价值判定线</div>
                  <div className="mt-1 text-sm font-bold font-mono tabular-nums text-slate-900">
                    ¥{evalResult.thresholdYuan.toLocaleString()} / 台
                  </div>
                </div>
                <div className="p-3 bg-slate-50 rounded-lg border border-slate-200">
                  <div className="text-[11px] text-slate-500">折旧方法与年限</div>
                  <div className="mt-1 text-sm font-bold text-slate-900">
                    {evalResult.depreciationMethod}
                    {evalResult.defaultDepreciationYears > 0 ? ` · ${evalResult.defaultDepreciationYears}年` : ''}
                  </div>
                </div>
              </div>

              <div className="space-y-1.5 text-xs">
                <div className="font-semibold text-slate-800">命中规则依据：</div>
                <ul className="list-disc pl-5 space-y-1 text-slate-600">
                  {evalResult.matchedRules.map((r, i) => (
                    <li key={i}>{r}</li>
                  ))}
                </ul>
              </div>
            </div>

            <div className="p-3 rounded-lg bg-slate-50 border border-slate-200 text-xs text-slate-700">
              <strong className="text-slate-900">财务与医工协同指引：</strong>
              {evalResult.accountingHint}
            </div>
          </div>
        </div>
      )}

      {/* 分区 3：外部财务/国资标准接口文档、Webhook 配置与推送日志 */}
      {sectionView === 'api_config' && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {/* 标准 REST 接口说明 */}
            <div className="bg-white rounded-xl border border-slate-200 p-5 space-y-3.5 text-xs">
              <div className="flex items-center justify-between border-b border-slate-100 pb-2.5">
                <h3 className="text-sm font-bold text-slate-900">外部财务/国资系统标准开放接口</h3>
                <span className="text-[11px] font-mono text-slate-500">Schema v1.0 · REST JSON</span>
              </div>

              <div className="space-y-2.5">
                <div className="p-3 bg-slate-50 rounded-lg border border-slate-200 space-y-1">
                  <div className="font-semibold text-slate-900">1. 待入库固定资产队列拉取接口（供 ERP 定时拉取）</div>
                  <div className="font-mono text-blue-700 break-all">
                    GET /api/external/fixed-assets/inbound-queue?status=ready_for_erp&amp;limit=50
                  </div>
                  <div className="text-slate-500">
                    返回已通过五方验收转固的设备完整入库包（资产主信息、GB/T 14885 国标码、折旧年限、合同号、发票清单、验收单号）。
                  </div>
                </div>

                <div className="p-3 bg-slate-50 rounded-lg border border-slate-200 space-y-1">
                  <div className="font-semibold text-slate-900">2. 财务建卡与凭证号反向回写接口（账实对齐）</div>
                  <div className="font-mono text-emerald-700 break-all">
                    POST /api/external/fixed-assets/inbound-callback
                  </div>
                  <div className="text-slate-500">
                    Body 字段：<code className="font-mono">voucherNo, status (&quot;accounted&quot;|&quot;rejected&quot;), financeAssetCardNo, accountingVoucherNo, accountedAt</code>。回写后自动同步更新设备主台账正式资产卡片号。
                  </div>
                </div>

                <div className="p-3 bg-slate-50 rounded-lg border border-slate-200 space-y-1.5">
                  <div className="font-semibold text-slate-900 flex items-center gap-1.5">
                    <ShieldCheck className="w-4 h-4 text-emerald-600" />
                    服务端鉴权与签名配置状态
                  </div>
                  <div className="text-slate-600">
                    · 外部拉取/回写令牌（环境变量 <code className="font-mono">FIXED_ASSET_ERP_API_KEY</code>）：
                    <strong className={envStatus.erpApiKeyConfigured ? 'text-emerald-700 ml-1' : 'text-amber-700 ml-1'}>
                      {envStatus.erpApiKeyConfigured ? '已配置' : '未配置（当前仅限院内财务/管理员会话调用）'}
                    </strong>
                  </div>
                  <div className="text-slate-600">
                    · 出站推送 HMAC-SHA256 签名密钥（<code className="font-mono">FIXED_ASSET_WEBHOOK_SECRET</code>）：
                    <strong className={envStatus.webhookSecretConfigured ? 'text-emerald-700 ml-1' : 'text-slate-500 ml-1'}>
                      {envStatus.webhookSecretConfigured ? '已启用签名校验' : '未配置（可在服务端环境变量启用）'}
                    </strong>
                  </div>
                </div>
              </div>
            </div>

            {/* Webhook 推送目标配置表单 */}
            <form onSubmit={handleSaveErpConfig} className="bg-white rounded-xl border border-slate-200 p-5 space-y-3 text-xs">
              <div className="border-b border-slate-100 pb-2.5">
                <h3 className="text-sm font-bold text-slate-900">出站推送与医疗机构对接参数</h3>
                <p className="text-slate-500 mt-0.5">
                  配置医院财务 ERP / 国资平台的 HTTPS 接收地址，支持五方转固通过后自动推送
                </p>
              </div>

              <div>
                <label className="block font-medium text-slate-700 mb-1">对接财务/国资系统名称</label>
                <input
                  type="text"
                  disabled={!canConfigErp}
                  value={cfgSystemName}
                  onChange={e => setCfgSystemName(e.target.value)}
                  placeholder="例如：医院用友HRP / 望海财务 / 省财政资产一体化"
                  className="w-full p-2 border border-slate-300 rounded-lg disabled:bg-slate-50"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-medium text-slate-700 mb-1">机构名称</label>
                  <input
                    type="text"
                    disabled={!canConfigErp}
                    value={cfgOrgName}
                    onChange={e => setCfgOrgName(e.target.value)}
                    className="w-full p-2 border border-slate-300 rounded-lg disabled:bg-slate-50"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">统一社会信用代码</label>
                  <input
                    type="text"
                    disabled={!canConfigErp}
                    value={cfgOrgCode}
                    onChange={e => setCfgOrgCode(e.target.value)}
                    className="w-full p-2 border border-slate-300 rounded-lg font-mono disabled:bg-slate-50"
                  />
                </div>
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">外部 Webhook 接收地址（仅支持公网 HTTPS）</label>
                <input
                  type="url"
                  disabled={!canConfigErp}
                  value={cfgWebhookUrl}
                  onChange={e => setCfgWebhookUrl(e.target.value)}
                  placeholder="https://erp.hospital.example.com/api/fixed-asset/inbound"
                  className="w-full p-2 border border-slate-300 rounded-lg font-mono disabled:bg-slate-50"
                />
              </div>
              <label className="flex items-center gap-2 cursor-pointer text-slate-700 pt-1">
                <input
                  type="checkbox"
                  disabled={!canConfigErp}
                  checked={cfgAutoPush}
                  onChange={e => setCfgAutoPush(e.target.checked)}
                  className="rounded border-slate-300 text-blue-600"
                />
                <span>设备通过「五方验收转固门禁」后自动推送固定资产入库单至上述地址</span>
              </label>

              {canConfigErp && (
                <div className="flex justify-end pt-2">
                  <button
                    type="submit"
                    disabled={cfgSaving}
                    className="px-4 py-2 bg-slate-900 hover:bg-slate-800 text-white rounded-lg font-semibold cursor-pointer disabled:opacity-50"
                  >
                    {cfgSaving ? '保存中...' : '保存对接配置'}
                  </button>
                </div>
              )}
            </form>
          </div>

          {/* 推送与回写流水日志 */}
          <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-200 text-xs font-bold text-slate-900">
              接口推送与财务回写流水日志 ({pushLogs.length})
            </div>
            <div className="overflow-x-auto max-h-72">
              <table className="w-full text-xs text-left border-collapse">
                <thead className="bg-slate-50 text-slate-600 font-semibold border-b border-slate-200">
                  <tr>
                    <th className="py-2.5 px-4">时间</th>
                    <th className="py-2.5 px-3">入库单 / 设备</th>
                    <th className="py-2.5 px-3">交互类型</th>
                    <th className="py-2.5 px-3">结果</th>
                    <th className="py-2.5 px-4">回执与经办</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {pushLogs.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="py-8 text-center text-slate-400">
                        暂无外部接口推送或财务回写日志
                      </td>
                    </tr>
                  ) : (
                    pushLogs.map(log => (
                      <tr key={log.id} className="hover:bg-slate-50/70">
                        <td className="py-2.5 px-4 font-mono tabular-nums text-slate-500 whitespace-nowrap">
                          {log.createdAt}
                        </td>
                        <td className="py-2.5 px-3">
                          <span className="font-mono font-semibold text-slate-800">{log.voucherNo}</span>
                          <span className="text-slate-500 ml-1.5">{log.equipmentName}</span>
                        </td>
                        <td className="py-2.5 px-3 text-slate-600 whitespace-nowrap">
                          {log.triggerType === 'erp_callback'
                            ? '财务回写回调'
                            : log.triggerType === 'auto_commissioned'
                            ? '转固自动推送'
                            : '人工触发推送'}
                        </td>
                        <td className="py-2.5 px-3 whitespace-nowrap">
                          <span className={log.status === 'success' ? 'text-emerald-700 font-semibold' : 'text-rose-600 font-semibold'}>
                            {log.status === 'success' ? '成功' : '失败/退回'}
                          </span>
                        </td>
                        <td className="py-2.5 px-4 text-slate-600">
                          {log.message} · {log.operatorName}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* 弹窗 1：从全院设备生成固定资产入库单 */}
      {isGenerateOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white rounded-xl border border-slate-200 max-w-lg w-full p-6 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="text-base font-bold text-slate-900">为在册设备生成标准固定资产入库单</h3>
              <button
                type="button"
                onClick={() => setIsGenerateOpen(false)}
                className="text-slate-400 hover:text-slate-600 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleGenerateVoucher} className="space-y-3 text-xs">
              <div>
                <label className="block font-medium text-slate-700 mb-1">检索并选择设备</label>
                <input
                  type="text"
                  value={genEqSearch}
                  onChange={e => setGenEqSearch(e.target.value)}
                  placeholder="输入设备名、科室、资产号或 SN..."
                  className="w-full p-2 mb-1.5 border border-slate-200 rounded-lg"
                />
                <select
                  required
                  value={genEquipmentId}
                  onChange={e => setGenEquipmentId(e.target.value)}
                  className="w-full p-2 border border-slate-300 rounded-lg bg-white"
                >
                  <option value="">-- 请选择设备 --</option>
                  {selectableEquipment.map(eq => (
                    <option key={eq.id} value={eq.id}>
                      [{eq.department}] {eq.name} ({eq.assetNo || eq.id}) · ¥{(eq.purchasePrice || 0).toLocaleString()}
                    </option>
                  ))}
                </select>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-medium text-slate-700 mb-1">核算口径类型</label>
                  <select
                    value={genBasis}
                    onChange={e => setGenBasis(e.target.value as AssetValuationBasis)}
                    className="w-full p-2 border border-slate-300 rounded-lg bg-white"
                  >
                    <option value="medical_specialized">医疗专用设备（≥1,500元）</option>
                    <option value="general_equipment">通用/办公信息化设备（≥1,000元）</option>
                    <option value="bulk_durable">大批同类耐用物资</option>
                    <option value="upgrade_module">既有固定资产原值调增</option>
                  </select>
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">资金来源科目</label>
                  <select
                    value={genFunding}
                    onChange={e => setGenFunding(e.target.value as AssetFundingSource)}
                    className="w-full p-2 border border-slate-300 rounded-lg bg-white"
                  >
                    <option value="医院自筹">医院自筹</option>
                    <option value="财政拨款">财政拨款</option>
                    <option value="科教专项">科教专项</option>
                    <option value="接受捐赠">接受捐赠</option>
                    <option value="调拨划转">调拨划转</option>
                  </select>
                </div>
              </div>
              <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setIsGenerateOpen(false)}
                  className="px-4 py-2 border border-slate-200 rounded-lg text-slate-600 cursor-pointer"
                >
                  取消
                </button>
                <button
                  type="submit"
                  disabled={genSubmitting}
                  className="px-4 py-2 bg-slate-900 hover:bg-slate-800 text-white rounded-lg font-semibold cursor-pointer disabled:opacity-50"
                >
                  {genSubmitting ? '生成中...' : '自动判定并生成入库单'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* 弹窗 2：标准固定资产入库单详情 + 标准 ERP JSON 报文 */}
      {inspectVoucher && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white rounded-xl border border-slate-200 max-w-3xl w-full p-6 space-y-4 my-8">
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <div>
                <h3 className="text-base font-bold text-slate-900">
                  固定资产标准入库单 · {inspectVoucher.voucherNo}
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  {inspectVoucher.decisionLabel} · {inspectVoucher.gbCategoryCode} {inspectVoucher.gbCategoryName}
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg inline-flex items-center gap-1 cursor-pointer print:hidden"
                >
                  <Printer className="w-3.5 h-3.5" />
                  打印入库单
                </button>
                <button
                  type="button"
                  onClick={() => setInspectVoucher(null)}
                  className="text-slate-400 hover:text-slate-600 cursor-pointer print:hidden"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 text-xs bg-slate-50 p-4 rounded-lg border border-slate-200">
              <div><span className="text-slate-500 block">设备名称</span><strong className="text-slate-900">{inspectVoucher.equipmentName}</strong></div>
              <div><span className="text-slate-500 block">规格型号 / SN</span><strong className="font-mono text-slate-900">{inspectVoucher.model} · {inspectVoucher.sn}</strong></div>
              <div><span className="text-slate-500 block">使用科室 / 产权</span><strong className="text-slate-900">{inspectVoucher.department} · {inspectVoucher.assetOwnership}</strong></div>
              <div><span className="text-slate-500 block">购置原值 / 资金来源</span><strong className="font-mono tabular-nums text-slate-900">¥{inspectVoucher.totalAmount.toLocaleString()} · {inspectVoucher.fundingSource}</strong></div>
              <div><span className="text-slate-500 block">折旧口径</span><strong className="text-slate-900">{inspectVoucher.depreciationMethod} ({inspectVoucher.depreciationYears}年)</strong></div>
              <div><span className="text-slate-500 block">合同 / 验收单号</span><strong className="font-mono text-slate-900">{inspectVoucher.contractNo || '—'} · {inspectVoucher.acceptanceNo || '—'}</strong></div>
              <div><span className="text-slate-500 block">生产厂商 / 供应商</span><strong className="text-slate-900">{inspectVoucher.manufacturer} / {inspectVoucher.supplier}</strong></div>
              <div><span className="text-slate-500 block">国资正式卡片号</span><strong className="font-mono text-emerald-700">{inspectVoucher.financeAssetCardNo || '待财务建卡回写'}</strong></div>
              <div><span className="text-slate-500 block">财务凭证号 / 入账日</span><strong className="font-mono text-emerald-700">{inspectVoucher.accountingVoucherNo || '—'} {inspectVoucher.accountedAt || ''}</strong></div>
            </div>

            <div className="space-y-1.5 print:hidden">
              <div className="flex items-center justify-between text-xs">
                <span className="font-semibold text-slate-800">财务/国资 ERP 标准对接报文 (JSON Schema v1.0)</span>
                <button
                  type="button"
                  onClick={() => {
                    void navigator.clipboard?.writeText(inspectJsonString);
                    setCopiedJson(true);
                    setTimeout(() => setCopiedJson(false), 1800);
                  }}
                  className="px-2.5 py-1 text-xs font-medium text-blue-700 bg-blue-50 hover:bg-blue-100 rounded inline-flex items-center gap-1 cursor-pointer"
                >
                  {copiedJson ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                  {copiedJson ? '已复制 JSON' : '复制报文'}
                </button>
              </div>
              <pre className="p-3 bg-slate-900 text-slate-100 rounded-lg text-[11px] font-mono overflow-auto max-h-64 leading-relaxed">
                {inspectJsonString}
              </pre>
            </div>
          </div>
        </div>
      )}

      {/* 弹窗 3：财务复核调整口径 */}
      {editingVoucher && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white rounded-xl border border-slate-200 max-w-md w-full p-6 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="text-base font-bold text-slate-900">财务复核入库口径与国标编码</h3>
              <button
                type="button"
                onClick={() => setEditingVoucher(null)}
                className="text-slate-400 hover:text-slate-600 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="space-y-3 text-xs">
              <div>
                <label className="block font-medium text-slate-700 mb-1">固定资产核算判定结论</label>
                <select
                  value={editDecision}
                  onChange={e => setEditDecision(e.target.value as AssetAccountingDecision)}
                  className="w-full p-2 border border-slate-300 rounded-lg bg-white"
                >
                  {(Object.keys(ASSET_DECISION_LABELS) as AssetAccountingDecision[]).map(k => (
                    <option key={k} value={k}>{ASSET_DECISION_LABELS[k]}</option>
                  ))}
                </select>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-medium text-slate-700 mb-1">国标分类编码</label>
                  <input
                    type="text"
                    value={editGbCode}
                    onChange={e => setEditGbCode(e.target.value)}
                    className="w-full p-2 border border-slate-300 rounded-lg font-mono"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">折旧年限 (年)</label>
                  <input
                    type="number"
                    min={0}
                    max={50}
                    value={editYears}
                    onChange={e => setEditYears(e.target.value)}
                    className="w-full p-2 border border-slate-300 rounded-lg font-mono"
                  />
                </div>
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">国标分类名称</label>
                <input
                  type="text"
                  value={editGbName}
                  onChange={e => setEditGbName(e.target.value)}
                  className="w-full p-2 border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">资金来源科目</label>
                <select
                  value={editFunding}
                  onChange={e => setEditFunding(e.target.value as AssetFundingSource)}
                  className="w-full p-2 border border-slate-300 rounded-lg bg-white"
                >
                  <option value="医院自筹">医院自筹</option>
                  <option value="财政拨款">财政拨款</option>
                  <option value="科教专项">科教专项</option>
                  <option value="接受捐赠">接受捐赠</option>
                  <option value="调拨划转">调拨划转</option>
                </select>
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">财务复核说明（选填）</label>
                <input
                  type="text"
                  value={editOverrideReason}
                  onChange={e => setEditOverrideReason(e.target.value)}
                  placeholder="如：经财务资产科核定按大批同类物资建卡"
                  className="w-full p-2 border border-slate-300 rounded-lg"
                />
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setEditingVoucher(null)}
                className="px-4 py-2 border border-slate-200 rounded-lg text-slate-600 text-xs cursor-pointer"
              >
                取消
              </button>
              <button
                type="button"
                onClick={() => void handleSaveFinanceEdit()}
                className="px-4 py-2 bg-slate-900 hover:bg-slate-800 text-white rounded-lg text-xs font-semibold cursor-pointer"
              >
                保存复核口径
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 弹窗 4：财务正式入账回写（国资卡片号与会计凭证号） */}
      {callbackVoucher && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white rounded-xl border border-slate-200 max-w-md w-full p-6 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="text-base font-bold text-slate-900">财务/国资正式入账回写</h3>
              <button
                type="button"
                onClick={() => setCallbackVoucher(null)}
                className="text-slate-400 hover:text-slate-600 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-3 bg-slate-50 rounded-lg text-xs space-y-1">
              <div className="font-semibold text-slate-900">
                {callbackVoucher.voucherNo} · {callbackVoucher.equipmentName}
              </div>
              <div className="text-slate-500 font-mono tabular-nums">
                原值 ¥{callbackVoucher.totalAmount.toLocaleString()} · 同步回写后将更新设备主台账资产编号
              </div>
            </div>
            <form onSubmit={handleSubmitErpCallback} className="space-y-3 text-xs">
              <div>
                <label className="block font-medium text-slate-700 mb-1">财务审核回写结果</label>
                <select
                  value={cbStatus}
                  onChange={e => setCbStatus(e.target.value as 'accounted' | 'rejected')}
                  className="w-full p-2 border border-slate-300 rounded-lg bg-white"
                >
                  <option value="accounted">已正式入账建卡（回写国资卡片号与凭证号）</option>
                  <option value="rejected">退回补正（资料或发票不齐）</option>
                </select>
              </div>
              {cbStatus === 'accounted' ? (
                <>
                  <div>
                    <label className="block font-medium text-slate-700 mb-1">国资系统正式资产卡片号 *</label>
                    <input
                      type="text"
                      required
                      value={cbCardNo}
                      onChange={e => setCbCardNo(e.target.value)}
                      className="w-full p-2 border border-slate-300 rounded-lg font-mono"
                    />
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block font-medium text-slate-700 mb-1">财务会计凭证号 *</label>
                      <input
                        type="text"
                        required
                        value={cbVoucherNo}
                        onChange={e => setCbVoucherNo(e.target.value)}
                        className="w-full p-2 border border-slate-300 rounded-lg font-mono"
                      />
                    </div>
                    <div>
                      <label className="block font-medium text-slate-700 mb-1">财务入账日期</label>
                      <input
                        type="date"
                        value={cbDate}
                        onChange={e => setCbDate(e.target.value)}
                        className="w-full p-2 border border-slate-300 rounded-lg font-mono"
                      />
                    </div>
                  </div>
                </>
              ) : (
                <div>
                  <label className="block font-medium text-slate-700 mb-1">退回补正原因 *</label>
                  <textarea
                    required
                    rows={2}
                    value={cbRejectReason}
                    onChange={e => setCbRejectReason(e.target.value)}
                    placeholder="如：缺少发票联或医疗器械注册证扫描件..."
                    className="w-full p-2 border border-slate-300 rounded-lg"
                  />
                </div>
              )}
              <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setCallbackVoucher(null)}
                  className="px-4 py-2 border border-slate-200 rounded-lg text-slate-600 cursor-pointer"
                >
                  取消
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg font-semibold cursor-pointer"
                >
                  确认回写并同步台账
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
