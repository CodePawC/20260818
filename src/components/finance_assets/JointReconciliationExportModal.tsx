import React, { useMemo, useState } from 'react';
import * as XLSX from 'xlsx';
import { Download, FileSpreadsheet, Printer, X } from 'lucide-react';
import {
  AUDIT_RESOLUTION_LABELS,
  BOOK_STATUS_LABELS,
  COMPONENT_ROLE_LABELS,
  NON_FIXED_REASON_LABELS,
  RELATION_TYPE_LABELS,
  type FinanceFixedAssetOverviewPayload
} from '../../types/financeFixedAssetTypes';

interface JointReconciliationExportModalProps {
  overview: FinanceFixedAssetOverviewPayload;
  operatorName: string;
  onClose: () => void;
}

function sanitizeCell(val: unknown): string | number {
  if (typeof val === 'number') return Number.isFinite(val) ? val : 0;
  const s = String(val ?? '').replace(/\r?\n/g, ' ').trim();
  if (/^[=+\-@\t\r]/.test(s)) return `'${s}`;
  return s;
}

function csvCell(val: unknown): string {
  const safe = String(sanitizeCell(val));
  return `"${safe.replace(/"/g, '""')}"`;
}

export const JointReconciliationExportModal: React.FC<JointReconciliationExportModalProps> = ({
  overview,
  operatorName,
  onClose
}) => {
  const [selectedDept, setSelectedDept] = useState<string>('ALL');
  const [exportNotice, setExportNotice] = useState<string | null>(null);

  const departments = useMemo(() => {
    const set = new Set<string>();
    overview.cards.forEach(c => {
      if (c.department) set.add(c.department);
    });
    overview.unmatchedEquipments.forEach(e => {
      if (e.department) set.add(e.department);
    });
    return Array.from(set).sort();
  }, [overview]);

  const scoped = useMemo(() => {
    const cards =
      selectedDept === 'ALL'
        ? overview.cards
        : overview.cards.filter(c => c.department === selectedDept);
    const unmatchedEq =
      selectedDept === 'ALL'
        ? overview.unmatchedEquipments
        : overview.unmatchedEquipments.filter(e => e.department === selectedDept);

    const matchedCards = cards.filter(c => c.links.length > 0);
    const bookWithoutAsset = cards.filter(c => c.links.length === 0);
    const bundles = matchedCards.filter(c => c.effectiveRelationType === 'one_to_many_bundle');
    const upgrades = matchedCards.filter(c => c.effectiveRelationType === 'many_to_one_upgrade');
    const exemptEq = unmatchedEq.filter(
      e => e.classification && e.classification.reason !== 'suspected_missing_card'
    );
    const pendingEq = unmatchedEq.filter(
      e => !e.classification || e.classification.reason === 'suspected_missing_card'
    );

    const totalOrig = cards.reduce((s, c) => s + c.originalValue, 0);
    const totalNet = cards.reduce((s, c) => s + c.netBookValue, 0);
    const matchedOrig = matchedCards.reduce((s, c) => s + c.originalValue, 0);
    const ghostOrig = bookWithoutAsset.reduce((s, c) => s + c.originalValue, 0);
    const pendingEqOrig = pendingEq.reduce((s, e) => s + e.purchasePrice, 0);

    return {
      cards,
      matchedCards,
      bookWithoutAsset,
      bundles,
      upgrades,
      unmatchedEq,
      exemptEq,
      pendingEq,
      totalOrig,
      totalNet,
      matchedOrig,
      ghostOrig,
      pendingEqOrig,
      matchRate: cards.length > 0 ? Math.round((matchedCards.length / cards.length) * 10000) / 100 : 0,
      valueMatchRate: totalOrig > 0 ? Math.round((matchedOrig / totalOrig) * 10000) / 100 : 0
    };
  }, [overview, selectedDept]);

  const today = new Date().toISOString().slice(0, 10);
  const scopeLabel = selectedDept === 'ALL' ? '全院汇总' : selectedDept;

  const handleExportExcel = () => {
    const wb = XLSX.utils.book_new();

    // Sheet 1: 联合对账汇总平账表
    const summaryRows = [
      ['报表名称', '医院财务科与医学装备科固定资产联合对账平账表'],
      ['对账范围', scopeLabel],
      ['制表日期', today],
      ['制表经办人', operatorName],
      [],
      ['核对指标', '数量(张/台)', '原值金额(元)', '备注说明'],
      ['财务固定资产总账卡片', scoped.cards.length, scoped.totalOrig, `账面净值合计 ¥${scoped.totalNet.toLocaleString()}`],
      [
        '已平账匹配卡片（含1:1/1:N/N:1）',
        scoped.matchedCards.length,
        scoped.matchedOrig,
        `卡片匹配率 ${scoped.matchRate}% / 金额匹配率 ${scoped.valueMatchRate}%`
      ],
      [
        '其中：1对多成套拆分卡片',
        scoped.bundles.length,
        scoped.bundles.reduce((s, c) => s + c.originalValue, 0),
        '按药监注册证独立建档并完成原值守恒分摊'
      ],
      [
        '其中：多对1原值追加卡片',
        scoped.upgrades.length,
        scoped.upgrades.reduce((s, c) => s + c.originalValue, 0),
        '含增购探头、升级模块合并归属主设备'
      ],
      [
        '差异一：有账无物（财务有卡无医械实物）',
        scoped.bookWithoutAsset.length,
        scoped.ghostOrig,
        '见工作表《有账无物差异清单》逐笔核查'
      ],
      [
        '差异二：有物无账（待追查/疑似漏建卡）',
        scoped.pendingEq.length,
        scoped.pendingEqOrig,
        '见工作表《有物无账及非固资说明》'
      ],
      [
        '已解释合规非固资（低值/投放/捐赠等）',
        scoped.exemptEq.length,
        scoped.exemptEq.reduce((s, e) => s + e.purchasePrice, 0),
        '经双科确认合理不在固定资产账内'
      ],
      [],
      ['设备科经办人签字', '', '财务科固资会计签字', ''],
      ['设备科科长审核', '', '财务科科长审核', ''],
      ['分管院领导审定', '', '日期', today]
    ].map(row => row.map(sanitizeCell));

    const ws1 = XLSX.utils.aoa_to_sheet(summaryRows);
    XLSX.utils.book_append_sheet(wb, ws1, '联合对账汇总平账表');

    // Sheet 2: 账实匹配与 1:N 成套拆分明细
    const matchedDetailRows = scoped.matchedCards.flatMap(card =>
      card.links.map(link => ({
        财务卡片号: sanitizeCell(card.cardNo),
        财务资产名称: sanitizeCell(card.assetName),
        使用科室: sanitizeCell(card.department),
        卡片原值: sanitizeCell(card.originalValue),
        账面净值: sanitizeCell(card.netBookValue),
        会计凭证号: sanitizeCell(card.voucherNo || ''),
        入账日期: sanitizeCell(card.accountingDate || ''),
        映射模式: sanitizeCell(
          card.effectiveRelationType === 'unmatched'
            ? '-'
            : RELATION_TYPE_LABELS[card.effectiveRelationType]
        ),
        是否平账: sanitizeCell(card.allocationBalanced ? '原值守恒已平账' : `差额 ${card.allocationDiff}`),
        关联医械ID: sanitizeCell(link.equipmentId),
        医械台账名称: sanitizeCell(link.equipmentName),
        医械规格型号: sanitizeCell(link.equipmentModel || ''),
        出厂序列号SN: sanitizeCell(link.equipmentSn || ''),
        药监注册证号: sanitizeCell(link.equipmentRegistrationNo || ''),
        组件角色: sanitizeCell(COMPONENT_ROLE_LABELS[link.componentRole]),
        分摊原值: sanitizeCell(link.allocatedAmount),
        分摊比例Pct: sanitizeCell(link.allocationRatio),
        整套累计维修次数: sanitizeCell(card.totalRepairCount),
        整套累计维修费: sanitizeCell(card.totalRepairCost),
        拆分说明: sanitizeCell(link.remark || '')
      }))
    );
    const ws2 = XLSX.utils.json_to_sheet(
      matchedDetailRows.length > 0
        ? matchedDetailRows
        : [{ 说明: '当前筛选范围内暂无已匹配财务卡片记录' }]
    );
    XLSX.utils.book_append_sheet(wb, ws2, '账实匹配与1对多拆分明细');

    // Sheet 3: 有账无物差异清单
    const ghostRows = scoped.bookWithoutAsset.map(card => ({
      财务卡片号: sanitizeCell(card.cardNo),
      财务资产名称: sanitizeCell(card.assetName),
      规格型号: sanitizeCell(card.model || ''),
      使用科室: sanitizeCell(card.department),
      卡片原值: sanitizeCell(card.originalValue),
      累计折旧: sanitizeCell(card.accumulatedDepreciation),
      账面净值: sanitizeCell(card.netBookValue),
      入账日期: sanitizeCell(card.accountingDate || ''),
      会计凭证号: sanitizeCell(card.voucherNo || ''),
      账面状态: sanitizeCell(BOOK_STATUS_LABELS[card.bookStatus]),
      核查处置结论: sanitizeCell(
        AUDIT_RESOLUTION_LABELS[card.auditResolution || 'unreviewed']
      ),
      核查备注: sanitizeCell(card.auditNote || '')
    }));
    const ws3 = XLSX.utils.json_to_sheet(
      ghostRows.length > 0 ? ghostRows : [{ 说明: '当前筛选范围内无「有账无物」差异卡片' }]
    );
    XLSX.utils.book_append_sheet(wb, ws3, '有账无物差异清单');

    // Sheet 4: 有物无账及非固资说明清单
    const assetOnlyRows = scoped.unmatchedEq.map(eq => ({
      医械台账ID: sanitizeCell(eq.id),
      资产编号: sanitizeCell(eq.assetNo || ''),
      设备名称: sanitizeCell(eq.name),
      规格型号: sanitizeCell(eq.model || ''),
      出厂序列号SN: sanitizeCell(eq.sn || ''),
      药监注册证号: sanitizeCell(eq.registrationNo || ''),
      使用科室: sanitizeCell(eq.department),
      购置单价: sanitizeCell(eq.purchasePrice),
      购置日期: sanitizeCell(eq.purchaseDate || ''),
      在用状态: sanitizeCell(eq.status),
      权属类别: sanitizeCell(eq.assetOwnership || '医院自有'),
      非固资合规标定: sanitizeCell(
        eq.classification
          ? NON_FIXED_REASON_LABELS[eq.classification.reason]
          : '未标定（待查有物无账）'
      ),
      说明备注: sanitizeCell(eq.classification?.note || '')
    }));
    const ws4 = XLSX.utils.json_to_sheet(
      assetOnlyRows.length > 0
        ? assetOnlyRows
        : [{ 说明: '当前筛选范围内无「有物无账」设备' }]
    );
    XLSX.utils.book_append_sheet(wb, ws4, '有物无账及非固资说明');

    const safeFileScope = scopeLabel.replace(/[^\u4e00-\u9fa5a-zA-Z0-9_-]/g, '');
    XLSX.writeFile(wb, `财务科与设备科联合对账平账表_${safeFileScope}_${today}.xlsx`);
    setExportNotice('已导出包含 4 个规范工作表的联合对账平账 Excel 文件。');
  };

  const handleExportCsv = () => {
    const header = [
      '财务卡片号',
      '财务资产名称',
      '使用科室',
      '卡片原值',
      '账面净值',
      '对账状态',
      '映射模式',
      '关联医械设备',
      '分摊原值',
      '组件角色',
      '整套维修费'
    ];
    const lines = [header.map(csvCell).join(',')];

    for (const card of scoped.cards) {
      if (card.links.length === 0) {
        lines.push(
          [
            card.cardNo,
            card.assetName,
            card.department,
            card.originalValue,
            card.netBookValue,
            '有账无物',
            '未匹配',
            '-',
            0,
            '-',
            0
          ]
            .map(csvCell)
            .join(',')
        );
      } else {
        for (const link of card.links) {
          lines.push(
            [
              card.cardNo,
              card.assetName,
              card.department,
              card.originalValue,
              card.netBookValue,
              card.allocationBalanced ? '已平账' : '分摊待平',
              card.effectiveRelationType === 'unmatched'
                ? '-'
                : RELATION_TYPE_LABELS[card.effectiveRelationType],
              link.equipmentName,
              link.allocatedAmount,
              COMPONENT_ROLE_LABELS[link.componentRole],
              card.totalRepairCost
            ]
              .map(csvCell)
              .join(',')
          );
        }
      }
    }

    const blob = new Blob([`\uFEFF${lines.join('\r\n')}`], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `财务与设备科对账明细_${scopeLabel}_${today}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    setExportNotice('已导出 UTF-8 CSV 明细表。');
  };

  const handlePrint = () => {
    window.print();
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-[2px] flex items-center justify-center p-4 print:static print:bg-white print:p-0">
      <div className="w-full max-w-4xl max-h-[92vh] bg-[var(--app-surface)] text-[var(--app-text)] border border-[var(--app-border)] rounded-xl shadow-2xl flex flex-col overflow-hidden print:max-w-none print:max-h-none print:border-none print:shadow-none print:bg-white print:text-black">
        {/* Modal Header (Hidden on Print) */}
        <div className="px-6 py-4 border-b border-[var(--app-border)] flex flex-wrap items-center justify-between gap-3 shrink-0 print:hidden">
          <div>
            <h2 className="text-lg font-semibold">财务科与设备科联合对账平账表</h2>
            <p className="text-xs text-[var(--app-text-muted)] mt-0.5">
              支持导出多工作表 Excel（含汇总、1:N 拆分明细、有账无物、有物无账）及 A4 签字打印版
            </p>
          </div>
          <div className="flex items-center gap-2">
            <select
              value={selectedDept}
              onChange={e => setSelectedDept(e.target.value)}
              className="h-8.5 px-2.5 text-xs rounded-lg border border-[var(--app-border)] bg-[var(--app-bg)] text-[var(--app-text)]"
            >
              <option value="ALL">全院汇总</option>
              {departments.map(d => (
                <option key={d} value={d}>
                  仅科室：{d}
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={onClose}
              className="w-8 h-8 rounded-lg flex items-center justify-center hover:bg-[var(--app-surface-hover)] text-[var(--app-text-muted)] cursor-pointer"
              aria-label="关闭导出预览"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Printable A4 Sheet Preview */}
        <div className="flex-1 overflow-y-auto p-6 space-y-6 a4-report-sheet print:overflow-visible print:p-4">
          {exportNotice && (
            <div className="p-3 rounded-lg border border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 text-xs print:hidden">
              {exportNotice}
            </div>
          )}

          {/* Official Document Header */}
          <div className="border-b border-[var(--app-border)] pb-4 text-center space-y-1 print:border-black">
            <h1 className="text-xl font-bold tracking-tight">
              医院财务科与医学装备科固定资产联合对账平账表
            </h1>
            <div className="text-xs text-[var(--app-text-muted)] font-mono tabular-nums flex items-center justify-center gap-4 print:text-neutral-700">
              <span>统计范围：{scopeLabel}</span>
              <span>对账基准日：{today}</span>
              <span>制表经办：{operatorName}</span>
            </div>
          </div>

          {/* Reconciliation Summary Matrix */}
          <div className="border border-[var(--app-border)] rounded-lg overflow-hidden print:border-black print:rounded-none">
            <table className="w-full text-xs">
              <thead className="bg-[var(--app-bg)] text-[var(--app-text-muted)] border-b border-[var(--app-border)] print:bg-neutral-100 print:text-black print:border-black">
                <tr>
                  <th className="py-2.5 px-3 text-left font-semibold">对账核算项目</th>
                  <th className="py-2.5 px-3 text-right font-semibold">数量</th>
                  <th className="py-2.5 px-3 text-right font-semibold">原值合计 (元)</th>
                  <th className="py-2.5 px-3 text-left font-semibold">核对说明</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--app-border)] print:divide-neutral-300">
                <tr>
                  <td className="py-2.5 px-3 font-medium">一、财务固定资产总账卡片</td>
                  <td className="py-2.5 px-3 text-right font-mono tabular-nums">{scoped.cards.length} 张</td>
                  <td className="py-2.5 px-3 text-right font-mono tabular-nums font-medium">
                    ¥{scoped.totalOrig.toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                  </td>
                  <td className="py-2.5 px-3 text-[var(--app-text-muted)] font-mono tabular-nums">
                    账面净值 ¥{scoped.totalNet.toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                  </td>
                </tr>
                <tr>
                  <td className="py-2.5 px-3 font-medium text-emerald-700 dark:text-emerald-400 print:text-black">
                    二、已匹配平账财务卡片
                  </td>
                  <td className="py-2.5 px-3 text-right font-mono tabular-nums">{scoped.matchedCards.length} 张</td>
                  <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                    ¥{scoped.matchedOrig.toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                  </td>
                  <td className="py-2.5 px-3 text-[var(--app-text-muted)] font-mono tabular-nums">
                    卡片匹配率 {scoped.matchRate}% · 金额覆盖率 {scoped.valueMatchRate}%
                  </td>
                </tr>
                <tr>
                  <td className="py-2 px-3 pl-7 text-[var(--app-text-muted)]">其中：1对多成套拆分卡片（如内窥镜/视管）</td>
                  <td className="py-2 px-3 text-right font-mono tabular-nums">{scoped.bundles.length} 张</td>
                  <td className="py-2 px-3 text-right font-mono tabular-nums">
                    ¥{scoped.bundles.reduce((s, c) => s + c.originalValue, 0).toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                  </td>
                  <td className="py-2 px-3 text-[var(--app-text-muted)]">独立注册证建档，原值守恒分摊</td>
                </tr>
                <tr>
                  <td className="py-2 px-3 pl-7 text-[var(--app-text-muted)]">其中：多对1原值追加卡片（探头/升级）</td>
                  <td className="py-2 px-3 text-right font-mono tabular-nums">{scoped.upgrades.length} 张</td>
                  <td className="py-2 px-3 text-right font-mono tabular-nums">
                    ¥{scoped.upgrades.reduce((s, c) => s + c.originalValue, 0).toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                  </td>
                  <td className="py-2 px-3 text-[var(--app-text-muted)]">合并归属同一主设备全周期核算</td>
                </tr>
                <tr>
                  <td className="py-2.5 px-3 font-medium text-red-600 dark:text-red-400 print:text-black">
                    三、有账无物差异卡片（待核查/销账）
                  </td>
                  <td className="py-2.5 px-3 text-right font-mono tabular-nums">{scoped.bookWithoutAsset.length} 张</td>
                  <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                    ¥{scoped.ghostOrig.toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                  </td>
                  <td className="py-2.5 px-3 text-[var(--app-text-muted)]">财务有卡但未对应医械实物</td>
                </tr>
                <tr>
                  <td className="py-2.5 px-3 font-medium text-amber-700 dark:text-amber-400 print:text-black">
                    四、有物无账待查设备（未标定/疑似漏建卡）
                  </td>
                  <td className="py-2.5 px-3 text-right font-mono tabular-nums">{scoped.pendingEq.length} 台</td>
                  <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                    ¥{scoped.pendingEqOrig.toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                  </td>
                  <td className="py-2.5 px-3 text-[var(--app-text-muted)]">医械台账在用但暂未匹配财务卡</td>
                </tr>
                <tr>
                  <td className="py-2.5 px-3 text-[var(--app-text-muted)]">五、已解释合规非固资设备（低值/投放/捐赠）</td>
                  <td className="py-2.5 px-3 text-right font-mono tabular-nums">{scoped.exemptEq.length} 台</td>
                  <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                    ¥{scoped.exemptEq.reduce((s, e) => s + e.purchasePrice, 0).toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                  </td>
                  <td className="py-2.5 px-3 text-[var(--app-text-muted)]">已分类标定，合理不纳入固资差异</td>
                </tr>
              </tbody>
            </table>
          </div>

          {/* 1:N Bundle Split Highlight Preview */}
          {scoped.bundles.length > 0 && (
            <div className="space-y-2">
              <h3 className="text-xs font-semibold">附表摘要：1对多成套资产拆分平账明细（前 {Math.min(5, scoped.bundles.length)} 组）</h3>
              <div className="border border-[var(--app-border)] rounded-lg overflow-hidden print:border-black print:rounded-none">
                <table className="w-full text-xs">
                  <thead className="bg-[var(--app-bg)] text-[var(--app-text-muted)] border-b border-[var(--app-border)] print:bg-neutral-100 print:text-black">
                    <tr>
                      <th className="py-2 px-3 text-left font-medium">财务卡片号</th>
                      <th className="py-2 px-3 text-left font-medium">成套财务资产名称</th>
                      <th className="py-2 px-3 text-right font-medium">卡片原值</th>
                      <th className="py-2 px-3 text-left font-medium">拆分对应医械与分摊比例</th>
                      <th className="py-2 px-3 text-right font-medium">整套累计维修</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--app-border)]">
                    {scoped.bundles.slice(0, 5).map(card => (
                      <tr key={card.id}>
                        <td className="py-2 px-3 font-mono tabular-nums whitespace-nowrap">{card.cardNo}</td>
                        <td className="py-2 px-3">{card.assetName}</td>
                        <td className="py-2 px-3 text-right font-mono tabular-nums whitespace-nowrap">
                          ¥{card.originalValue.toLocaleString()}
                        </td>
                        <td className="py-2 px-3 text-[var(--app-text-muted)]">
                          {card.links
                            .map(l => `${l.equipmentName}(${l.allocationRatio}%)`)
                            .join(' + ')}
                        </td>
                        <td className="py-2 px-3 text-right font-mono tabular-nums whitespace-nowrap">
                          {card.totalRepairCount}次 / ¥{card.totalRepairCost.toLocaleString()}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* 5-Party Sign-Off Grid */}
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 pt-4 border-t border-[var(--app-border)] text-xs print:border-black">
            {['设备科经办人', '设备科科长', '财务科固资会计', '财务科科长', '分管院领导'].map(role => (
              <div
                key={role}
                className="p-3 rounded-lg border border-[var(--app-border)] space-y-5 print:border-black print:rounded-none"
              >
                <div className="text-[var(--app-text-muted)] print:text-black font-medium">{role}</div>
                <div className="border-b border-dashed border-[var(--app-border-strong)] print:border-black" />
                <div className="text-[11px] text-[var(--app-text-muted)] font-mono">日期：____-__-__</div>
              </div>
            ))}
          </div>
        </div>

        {/* Action Footer (Hidden on Print) */}
        <div className="px-6 py-4 border-t border-[var(--app-border)] flex flex-wrap items-center justify-between gap-3 shrink-0 bg-[var(--app-bg)]/40 print:hidden">
          <span className="text-xs text-[var(--app-text-muted)]">
            导出的 Excel 文件已对公式注入风险进行自动安全转义
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleExportCsv}
              className="px-3.5 py-2 text-xs font-medium rounded-lg border border-[var(--app-border)] hover:bg-[var(--app-surface-hover)] inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5" />
              导出 CSV 明细
            </button>
            <button
              type="button"
              onClick={handlePrint}
              className="px-3.5 py-2 text-xs font-medium rounded-lg border border-[var(--app-border)] hover:bg-[var(--app-surface-hover)] inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
            >
              <Printer className="w-3.5 h-3.5" />
              打印 A4 签字表
            </button>
            <button
              type="button"
              onClick={handleExportExcel}
              className="px-4 py-2 text-xs font-medium rounded-lg bg-[var(--app-accent)] text-white hover:opacity-90 inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
            >
              <FileSpreadsheet className="w-3.5 h-3.5" />
              一键导出 4 表联合对账 Excel (.xlsx)
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
