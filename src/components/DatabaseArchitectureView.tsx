import React, { useMemo, useState } from 'react';
import {
  Database,
  Table2,
  GitBranch,
  FileCode2,
  Terminal,
  Copy,
  Check,
  Download,
  Search,
  ShieldCheck,
  AlertTriangle,
  KeyRound,
  Link2,
  Layers,
  Calculator,
  BookOpen,
  ArrowRight,
  CheckCircle2,
  Sparkles,
  FileSpreadsheet,
  FileText
} from 'lucide-react';
import {
  SCHEMA_DOMAINS,
  SCHEMA_TABLES,
  SCHEMA_RELATIONS,
  SQL_PLAYBOOKS,
  SchemaDomainKey,
  SchemaTableSpec,
  buildDdlSteps,
  generateTableDdl,
  generateFullPostgresDdl,
  generateIntegrationDictionaryMarkdown,
  getSchemaBlueprintStats
} from '../data/databaseSchemaBlueprint';
import {
  yuanToFen,
  fenToYuanString,
  splitTaxInclusiveExact
} from '../utils/moneyPrecision';

type ArchSubView = 'er_overview' | 'dictionary' | 'ddl_steps' | 'sql_playbooks';

function sanitizeCsvCell(val: unknown): string {
  const raw = String(val ?? '').replace(/\r?\n/g, ' ').trim();
  const safe = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  return `"${safe.replace(/"/g, '""')}"`;
}

function triggerTextDownload(filename: string, content: string, mimeType: string) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export const DatabaseArchitectureView: React.FC = () => {
  const [activeView, setActiveView] = useState<ArchSubView>('er_overview');
  const [selectedDomain, setSelectedDomain] = useState<SchemaDomainKey | 'all'>('all');
  const [tableSearch, setTableSearch] = useState<string>('');
  const [selectedTableName, setSelectedTableName] = useState<string>('procurement_invoices');
  const [showTableDdl, setShowTableDdl] = useState<boolean>(false);

  // DDL 建库步骤状态
  const ddlSteps = useMemo(() => buildDdlSteps(), []);
  const [activeStepNo, setActiveStepNo] = useState<string>('01');
  const [showMergedDdl, setShowMergedDdl] = useState<boolean>(false);

  // 构建后 SQL 实战状态
  const [playbookCategory, setPlaybookCategory] = useState<'all' | 'transaction' | 'query' | 'integration' | 'precision'>('all');
  const [selectedPlaybookId, setSelectedPlaybookId] = useState<string>('invoice_verify_tx');

  // 复制提示状态
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const handleCopy = async (key: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey((prev) => (prev === key ? null : prev)), 2000);
    } catch {
      // 忽略剪贴板权限受限
    }
  };

  // 金额定点 vs 浮点交互式验证器
  const [calcUnitPrice, setCalcUnitPrice] = useState<string>('19.99');
  const [calcQty, setCalcQty] = useState<string>('3');
  const [calcTaxRate, setCalcTaxRate] = useState<string>('0.13');

  const precisionDemo = useMemo(() => {
    const unitNum = Number(calcUnitPrice);
    const qtyNum = Number(calcQty);
    const rateNum = Number(calcTaxRate);
    const safeUnit = Number.isFinite(unitNum) ? unitNum : 0;
    const safeQty = Number.isFinite(qtyNum) ? qtyNum : 0;
    const safeRate = Number.isFinite(rateNum) && rateNum >= 0 ? rateNum : 0;

    // 浮点直接计算（反面示例）
    const floatSumRaw = safeUnit * safeQty;
    const floatDemoClassic = 0.1 + 0.2;
    const floatPreTaxRaw = safeRate > 0 ? floatSumRaw / (1 + safeRate) : floatSumRaw;
    const floatTaxRaw = floatSumRaw - floatPreTaxRaw;

    // 整数「分」精确计算（本系统生产标准）
    const unitFen = yuanToFen(calcUnitPrice);
    const totalFen = Math.round(unitFen * safeQty);
    const split = splitTaxInclusiveExact(fenToYuanString(totalFen), safeRate);

    return {
      floatDemoClassic: String(floatDemoClassic),
      floatSumRaw: String(floatSumRaw),
      floatPreTaxRaw: String(floatPreTaxRaw),
      floatTaxRaw: String(floatTaxRaw),
      unitFen,
      totalFen,
      exactTotalYuan: fenToYuanString(totalFen),
      exactPreTaxYuan: fenToYuanString(split.amountWithoutTaxFen),
      exactTaxYuan: fenToYuanString(split.taxAmountFen),
      exactPreTaxFen: split.amountWithoutTaxFen,
      exactTaxFen: split.taxAmountFen,
      balanceZeroDiff: split.amountWithoutTaxFen + split.taxAmountFen === split.totalFen
    };
  }, [calcUnitPrice, calcQty, calcTaxRate]);

  const stats = useMemo(() => getSchemaBlueprintStats(), []);

  const filteredTables = useMemo(() => {
    const kw = tableSearch.trim().toLowerCase();
    return SCHEMA_TABLES.filter((t) => {
      if (selectedDomain !== 'all' && t.domain !== selectedDomain) return false;
      if (!kw) return true;
      return (
        t.tableName.toLowerCase().includes(kw) ||
        t.zhName.toLowerCase().includes(kw) ||
        t.summary.toLowerCase().includes(kw) ||
        t.columns.some(
          (c) =>
            c.name.toLowerCase().includes(kw) ||
            c.comment.toLowerCase().includes(kw) ||
            (c.externalMapping && c.externalMapping.toLowerCase().includes(kw))
        )
      );
    });
  }, [selectedDomain, tableSearch]);

  const activeTable: SchemaTableSpec = useMemo(() => {
    return (
      SCHEMA_TABLES.find((t) => t.tableName === selectedTableName) ||
      filteredTables[0] ||
      SCHEMA_TABLES[0]
    );
  }, [selectedTableName, filteredTables]);

  const filteredPlaybooks = useMemo(() => {
    if (playbookCategory === 'all') return SQL_PLAYBOOKS;
    return SQL_PLAYBOOKS.filter((p) => p.category === playbookCategory);
  }, [playbookCategory]);

  const activePlaybook = useMemo(() => {
    return (
      filteredPlaybooks.find((p) => p.id === selectedPlaybookId) ||
      filteredPlaybooks[0] ||
      SQL_PLAYBOOKS[0]
    );
  }, [filteredPlaybooks, selectedPlaybookId]);

  const activeDdlStep = useMemo(() => {
    return ddlSteps.find((s) => s.stepNo === activeStepNo) || ddlSteps[0];
  }, [ddlSteps, activeStepNo]);

  const handleOpenTableDictionary = (tableName: string) => {
    setSelectedTableName(tableName);
    setSelectedDomain('all');
    setTableSearch('');
    setShowTableDdl(false);
    setActiveView('dictionary');
  };

  const handleExportFullSql = () => {
    const sql = generateFullPostgresDdl();
    triggerTextDownload('medtech_hospital_postgresql16_schema.sql', sql, 'text/sql;charset=utf-8');
  };

  const handleExportDictionaryCsv = () => {
    const headers = [
      '业务域',
      '表名(PostgreSQL)',
      '中文表名',
      '字段名',
      'PostgreSQL类型',
      '是否可空',
      '主键/外键/唯一',
      '是否定点金额列',
      '业务说明',
      'HIS/HRP/财务对接映射',
      '当前JSON映射文件'
    ];
    const rows: string[][] = [];
    for (const t of SCHEMA_TABLES) {
      const domainLabel = SCHEMA_DOMAINS.find((d) => d.key === t.domain)?.label || t.domain;
      for (const c of t.columns) {
        const keySpec = [
          c.isPk ? 'PK' : '',
          c.isFk ? `FK->${c.fkRef}` : '',
          c.isUnique ? 'UNIQUE' : ''
        ]
          .filter(Boolean)
          .join(' / ');
        rows.push([
          domainLabel,
          t.tableName,
          t.zhName,
          c.name,
          c.pgType,
          c.nullable ? '可空' : '必填',
          keySpec || '-',
          c.isMoney ? '是(禁止浮点)' : '否',
          c.comment,
          c.externalMapping || '-',
          t.currentJsonStore
        ]);
      }
    }
    const csvContent =
      '\uFEFF' +
      [headers.map(sanitizeCsvCell).join(','), ...rows.map((r) => r.map(sanitizeCsvCell).join(','))].join('\n');
    triggerTextDownload('medtech_database_interface_dictionary.csv', csvContent, 'text/csv;charset=utf-8');
  };

  const handleExportMarkdownSpec = () => {
    const md = generateIntegrationDictionaryMarkdown();
    triggerTextDownload('medtech_database_integration_spec.md', md, 'text/markdown;charset=utf-8');
  };

  const domainMetaOf = (domain: SchemaDomainKey) =>
    SCHEMA_DOMAINS.find((d) => d.key === domain) || SCHEMA_DOMAINS[0];

  return (
    <div className="w-full space-y-5">
      {/* 顶部标题与全局导出栏 */}
      <div className="bg-white rounded-xl border border-slate-200/90 shadow-2xs p-5">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2.5 flex-wrap">
              <div className="w-9 h-9 rounded-lg bg-blue-600 text-white flex items-center justify-center shadow-xs">
                <Database className="w-5 h-5" />
              </div>
              <div>
                <h2 className="text-base sm:text-lg font-bold text-slate-900 tracking-tight">
                  PostgreSQL 数据库架构蓝图与第三方接口字典
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  唯一真相源设计：供医院 HIS / HRP / 财务总账对接参照，并完整拆解从 0 建库 DDL 与构建后高频业务 SQL
                </p>
              </div>
            </div>
          </div>

          {/* 厂商交付一键导出组 */}
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleExportFullSql}
              className="px-3 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold flex items-center gap-1.5 transition cursor-pointer shadow-2xs"
            >
              <FileCode2 className="w-3.5 h-3.5" />
              <span>导出全库建表 .SQL</span>
            </button>
            <button
              type="button"
              onClick={handleExportDictionaryCsv}
              className="px-3 py-2 rounded-lg bg-white hover:bg-slate-50 text-slate-700 border border-slate-200 text-xs font-semibold flex items-center gap-1.5 transition cursor-pointer"
            >
              <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-600" />
              <span>导出接口字典 .CSV</span>
            </button>
            <button
              type="button"
              onClick={handleExportMarkdownSpec}
              className="px-3 py-2 rounded-lg bg-white hover:bg-slate-50 text-slate-700 border border-slate-200 text-xs font-semibold flex items-center gap-1.5 transition cursor-pointer"
            >
              <FileText className="w-3.5 h-3.5 text-blue-600" />
              <span>导出接口对接手册 .MD</span>
            </button>
          </div>
        </div>

        {/* 5 项核心架构与财务规范 KPI */}
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3 mt-5 pt-4 border-t border-slate-100">
          <div className="rounded-lg bg-slate-50/80 border border-slate-200/70 px-3.5 py-2.5">
            <div className="text-[11px] font-medium text-slate-500">核心关系表 / 字段总数</div>
            <div className="mt-1 flex items-baseline gap-1.5">
              <span className="text-xl font-bold text-slate-900 tabular-nums">{stats.totalTables}</span>
              <span className="text-xs text-slate-500">张表 · {stats.totalColumns} 列</span>
            </div>
          </div>
          <div className="rounded-lg bg-emerald-50/70 border border-emerald-200/80 px-3.5 py-2.5">
            <div className="text-[11px] font-medium text-emerald-800">定点金额列（BIGINT 分 / NUMERIC）</div>
            <div className="mt-1 flex items-baseline gap-1.5">
              <span className="text-xl font-bold text-emerald-700 tabular-nums">{stats.moneyColumns}</span>
              <span className="text-xs text-emerald-700">处零误差存储</span>
            </div>
          </div>
          <div className="rounded-lg bg-emerald-50/70 border border-emerald-200/80 px-3.5 py-2.5">
            <div className="text-[11px] font-medium text-emerald-800">FLOAT / DOUBLE 金额列</div>
            <div className="mt-1 flex items-baseline gap-1.5">
              <span className="text-xl font-bold text-emerald-700 tabular-nums">{stats.floatMoneyColumns}</span>
              <span className="text-xs text-emerald-700">彻底清零禁用</span>
            </div>
          </div>
          <div className="rounded-lg bg-blue-50/60 border border-blue-200/70 px-3.5 py-2.5">
            <div className="text-[11px] font-medium text-blue-800">外键关联与 CHECK 强约束</div>
            <div className="mt-1 flex items-baseline gap-1.5">
              <span className="text-xl font-bold text-blue-700 tabular-nums">
                {stats.foreignKeys + stats.totalConstraints}
              </span>
              <span className="text-xs text-blue-700">
                {stats.foreignKeys} 外键 · {stats.totalConstraints} 校验
              </span>
            </div>
          </div>
          <div className="rounded-lg bg-slate-50/80 border border-slate-200/70 px-3.5 py-2.5">
            <div className="text-[11px] font-medium text-slate-500">高频查询复合索引 / 视图</div>
            <div className="mt-1 flex items-baseline gap-1.5">
              <span className="text-xl font-bold text-slate-900 tabular-nums">{stats.totalIndexes}</span>
              <span className="text-xs text-slate-500">个索引 · 2 对接视图</span>
            </div>
          </div>
        </div>

        {/* 子模块切换导航 */}
        <div className="flex items-center gap-1.5 mt-4 p-1 bg-slate-100 rounded-lg overflow-x-auto">
          {[
            { id: 'er_overview' as const, label: '1. 全景 ER 关系与金额定点规范', icon: GitBranch },
            { id: 'dictionary' as const, label: '2. 逐表数据字典与外部接口映射', icon: Table2 },
            { id: 'ddl_steps' as const, label: '3. 从 0 建库过程 DDL 分步拆解', icon: FileCode2 },
            { id: 'sql_playbooks' as const, label: '4. 构建后高频业务 SQL 实战', icon: Terminal }
          ].map((tab) => {
            const Icon = tab.icon;
            const active = activeView === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveView(tab.id)}
                className={`px-3.5 py-2 rounded-md text-xs font-semibold flex items-center gap-2 transition cursor-pointer whitespace-nowrap ${
                  active
                    ? 'bg-white text-slate-900 shadow-xs border border-slate-200/90'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Icon className={`w-3.5 h-3.5 ${active ? 'text-blue-600' : 'text-slate-400'}`} />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* ==================== 子视图 1：全景 ER 关系与金额定点规范 ==================== */}
      {activeView === 'er_overview' && (
        <div className="space-y-5">
          {/* 六大业务域表清单 */}
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
            {SCHEMA_DOMAINS.map((domain) => {
              const tables = SCHEMA_TABLES.filter((t) => t.domain === domain.key);
              return (
                <div
                  key={domain.key}
                  className="bg-white rounded-xl border border-slate-200/90 shadow-2xs p-4 flex flex-col justify-between"
                >
                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <span
                        className={`text-xs font-bold px-2.5 py-1 rounded-md border ${domain.accentBg} ${domain.accentText} ${domain.accentBorder}`}
                      >
                        {domain.label}
                      </span>
                      <span className="text-xs font-semibold text-slate-400 tabular-nums">
                        {tables.length} 张表
                      </span>
                    </div>
                    <p className="text-xs text-slate-500 mt-2.5 leading-relaxed">{domain.description}</p>

                    <div className="mt-3.5 space-y-2">
                      {tables.map((t) => {
                        const moneyCount = t.columns.filter((c) => c.isMoney).length;
                        return (
                          <button
                            key={t.tableName}
                            type="button"
                            onClick={() => handleOpenTableDictionary(t.tableName)}
                            className="w-full text-left px-3 py-2 rounded-lg border border-slate-200/80 hover:border-blue-300 hover:bg-blue-50/40 transition flex items-center justify-between gap-2 group cursor-pointer"
                          >
                            <div className="min-w-0">
                              <div className="flex items-center gap-2">
                                <code className="text-xs font-bold text-slate-800 group-hover:text-blue-700 truncate">
                                  {t.tableName}
                                </code>
                                {moneyCount > 0 && (
                                  <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-emerald-50 text-emerald-700 border border-emerald-200 shrink-0">
                                    定点金额 ×{moneyCount}
                                  </span>
                                )}
                              </div>
                              <div className="text-[11px] text-slate-500 truncate mt-0.5">{t.zhName}</div>
                            </div>
                            <ArrowRight className="w-3.5 h-3.5 text-slate-300 group-hover:text-blue-600 shrink-0" />
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>

          {/* 核心跨表外键关联图谱 */}
          <div className="bg-white rounded-xl border border-slate-200/90 shadow-2xs p-5">
            <div className="flex items-center justify-between flex-wrap gap-2 mb-3.5">
              <div className="flex items-center gap-2">
                <Link2 className="w-4 h-4 text-blue-600" />
                <h3 className="text-sm font-bold text-slate-900">核心跨表外键关联关系（业务闭环链路）</h3>
              </div>
              <span className="text-xs text-slate-500">点击任意表名可直接跳转查看完整字段字典与接口映射</span>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left border-collapse">
                <thead>
                  <tr className="bg-slate-50 border-y border-slate-200 text-slate-600">
                    <th className="py-2.5 px-3 font-semibold">子表（外键持有方）</th>
                    <th className="py-2.5 px-3 font-semibold">外键字段</th>
                    <th className="py-2.5 px-3 font-semibold text-center">基数</th>
                    <th className="py-2.5 px-3 font-semibold">父表（主档参照方）</th>
                    <th className="py-2.5 px-3 font-semibold">业务闭环与数据一致性作用</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {SCHEMA_RELATIONS.map((rel, idx) => (
                    <tr key={idx} className="hover:bg-slate-50/70">
                      <td className="py-2 px-3">
                        <button
                          type="button"
                          onClick={() => handleOpenTableDictionary(rel.fromTable)}
                          className="font-mono font-semibold text-blue-700 hover:underline cursor-pointer"
                        >
                          {rel.fromTable}
                        </button>
                      </td>
                      <td className="py-2 px-3 font-mono text-slate-700">{rel.fromColumn}</td>
                      <td className="py-2 px-3 text-center">
                        <span className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-700 font-mono text-[11px] font-semibold">
                          {rel.cardinality}
                        </span>
                      </td>
                      <td className="py-2 px-3">
                        <button
                          type="button"
                          onClick={() => handleOpenTableDictionary(rel.toTable)}
                          className="font-mono font-semibold text-slate-800 hover:text-blue-700 hover:underline cursor-pointer"
                        >
                          {rel.toTable}.{rel.toColumn}
                        </button>
                      </td>
                      <td className="py-2 px-3 text-slate-600">{rel.label}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* 金额定点存储铁律 & 交互式精度实测器 */}
          <div className="bg-white rounded-xl border border-slate-200/90 shadow-2xs p-5">
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-2 pb-3.5 border-b border-slate-100">
              <div className="flex items-center gap-2">
                <Calculator className="w-4 h-4 text-emerald-600" />
                <h3 className="text-sm font-bold text-slate-900">
                  财务金额精度规范与实时对比器（为什么严禁 FLOAT / DOUBLE）
                </h3>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {[
                  { label: '经典 0.1×3 漂移', price: '0.10', qty: '3', rate: '0.06' },
                  { label: '配件 19.99×3', price: '19.99', qty: '3', rate: '0.13' },
                  { label: '维保合同 12800.50', price: '12800.50', qty: '1', rate: '0.06' },
                  { label: '设备采购 198600.00', price: '198600.00', qty: '2', rate: '0.13' }
                ].map((preset) => (
                  <button
                    key={preset.label}
                    type="button"
                    onClick={() => {
                      setCalcUnitPrice(preset.price);
                      setCalcQty(preset.qty);
                      setCalcTaxRate(preset.rate);
                    }}
                    className="px-2.5 py-1 rounded-md border border-slate-200 hover:border-blue-300 bg-slate-50 hover:bg-blue-50 text-[11px] font-medium text-slate-700 transition cursor-pointer"
                  >
                    {preset.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 mt-4">
              {/* 输入参数 */}
              <div className="space-y-3 bg-slate-50/80 rounded-lg border border-slate-200/70 p-3.5">
                <div className="text-xs font-bold text-slate-700">输入测试业务单据金额</div>
                <div>
                  <label className="block text-[11px] text-slate-500 mb-1">含税单价（元）</label>
                  <input
                    type="text"
                    value={calcUnitPrice}
                    onChange={(e) => setCalcUnitPrice(e.target.value)}
                    className="w-full px-2.5 py-1.5 rounded-md border border-slate-300 bg-white text-xs font-mono text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500/30"
                  />
                </div>
                <div className="grid grid-cols-2 gap-2.5">
                  <div>
                    <label className="block text-[11px] text-slate-500 mb-1">数量</label>
                    <input
                      type="number"
                      min="1"
                      value={calcQty}
                      onChange={(e) => setCalcQty(e.target.value)}
                      className="w-full px-2.5 py-1.5 rounded-md border border-slate-300 bg-white text-xs font-mono text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500/30"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-slate-500 mb-1">增值税率</label>
                    <select
                      value={calcTaxRate}
                      onChange={(e) => setCalcTaxRate(e.target.value)}
                      className="w-full px-2.5 py-1.5 rounded-md border border-slate-300 bg-white text-xs font-mono text-slate-900"
                    >
                      <option value="0.13">13%（设备购销）</option>
                      <option value="0.06">6%（维保检测）</option>
                      <option value="0.03">3%（小规模）</option>
                      <option value="0.01">1%（优惠税率）</option>
                    </select>
                  </div>
                </div>
              </div>

              {/* 反面：二进制浮点误差 */}
              <div className="rounded-lg border border-rose-200 bg-rose-50/50 p-3.5 space-y-2">
                <div className="flex items-center gap-1.5 text-xs font-bold text-rose-800">
                  <AlertTriangle className="w-4 h-4 text-rose-600" />
                  <span>错误做法：FLOAT / DOUBLE 浮点计算</span>
                </div>
                <div className="space-y-1.5 text-xs font-mono text-rose-900/90">
                  <div className="flex justify-between gap-2">
                    <span className="text-slate-600 font-sans">经典 0.1 + 0.2 =</span>
                    <span className="font-bold">{precisionDemo.floatDemoClassic}</span>
                  </div>
                  <div className="flex justify-between gap-2">
                    <span className="text-slate-600 font-sans">单价 × 数量 =</span>
                    <span className="font-bold break-all">{precisionDemo.floatSumRaw}</span>
                  </div>
                  <div className="flex justify-between gap-2">
                    <span className="text-slate-600 font-sans">浮点不含税 =</span>
                    <span className="truncate max-w-[160px]">{precisionDemo.floatPreTaxRaw}</span>
                  </div>
                  <div className="flex justify-between gap-2">
                    <span className="text-slate-600 font-sans">浮点税额 =</span>
                    <span className="truncate max-w-[160px]">{precisionDemo.floatTaxRaw}</span>
                  </div>
                </div>
                <p className="text-[11px] text-rose-700 leading-relaxed pt-1 border-t border-rose-200/70">
                  风险：二进制尾数误差在多张发票累加、合同余额比对或财务总账导出时会产生 0.01 元对账分差，导致财务凭证平账失败。
                </p>
              </div>

              {/* 正面：本系统整数分 + NUMERIC(14,2) */}
              <div className="rounded-lg border border-emerald-200 bg-emerald-50/50 p-3.5 space-y-2">
                <div className="flex items-center gap-1.5 text-xs font-bold text-emerald-800">
                  <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                  <span>本系统已落地：BIGINT「分」+ NUMERIC(14,2)</span>
                </div>
                <div className="space-y-1.5 text-xs font-mono text-emerald-950">
                  <div className="flex justify-between gap-2">
                    <span className="text-slate-600 font-sans">入库 BIGINT (分) =</span>
                    <span className="font-bold">{precisionDemo.totalFen} 分</span>
                  </div>
                  <div className="flex justify-between gap-2">
                    <span className="text-slate-600 font-sans">含税总额 NUMERIC =</span>
                    <span className="font-bold">¥{precisionDemo.exactTotalYuan}</span>
                  </div>
                  <div className="flex justify-between gap-2">
                    <span className="text-slate-600 font-sans">不含税额 =</span>
                    <span>¥{precisionDemo.exactPreTaxYuan} ({precisionDemo.exactPreTaxFen}分)</span>
                  </div>
                  <div className="flex justify-between gap-2">
                    <span className="text-slate-600 font-sans">精确税额 =</span>
                    <span>¥{precisionDemo.exactTaxYuan} ({precisionDemo.exactTaxFen}分)</span>
                  </div>
                </div>
                <p className="text-[11px] text-emerald-800 leading-relaxed pt-1 border-t border-emerald-200/70">
                  校验结果：{precisionDemo.balanceZeroDiff ? '不含税(分) + 税额(分) === 含税总额(分)，零分差恒等。' : '待校准'}
                  合同、发票、维修工单和项目台账均已启用此定点运算引擎。
                </p>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ==================== 子视图 2：逐表数据字典与外部接口映射 ==================== */}
      {activeView === 'dictionary' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
          {/* 左侧表目录 */}
          <div className="lg:col-span-4 xl:col-span-3 bg-white rounded-xl border border-slate-200/90 shadow-2xs p-3.5 space-y-3">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={tableSearch}
                onChange={(e) => setTableSearch(e.target.value)}
                placeholder="搜表名、字段名或 HIS/财务映射..."
                className="w-full pl-8 pr-3 py-1.5 rounded-lg border border-slate-200 text-xs focus:outline-none focus:ring-2 focus:ring-blue-500/30"
              />
            </div>

            <div className="flex flex-wrap gap-1">
              <button
                type="button"
                onClick={() => setSelectedDomain('all')}
                className={`px-2 py-1 rounded text-[11px] font-semibold cursor-pointer ${
                  selectedDomain === 'all'
                    ? 'bg-slate-900 text-white'
                    : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                }`}
              >
                全部 ({SCHEMA_TABLES.length})
              </button>
              {SCHEMA_DOMAINS.map((d) => (
                <button
                  key={d.key}
                  type="button"
                  onClick={() => setSelectedDomain(d.key)}
                  className={`px-2 py-1 rounded text-[11px] font-semibold cursor-pointer ${
                    selectedDomain === d.key
                      ? 'bg-blue-600 text-white'
                      : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                  }`}
                >
                  {d.shortLabel}
                </button>
              ))}
            </div>

            <div className="space-y-1 max-h-[640px] overflow-y-auto pr-0.5">
              {filteredTables.map((t) => {
                const isSelected = t.tableName === activeTable.tableName;
                const moneyCols = t.columns.filter((c) => c.isMoney).length;
                return (
                  <button
                    key={t.tableName}
                    type="button"
                    onClick={() => {
                      setSelectedTableName(t.tableName);
                      setShowTableDdl(false);
                    }}
                    className={`w-full text-left px-3 py-2.5 rounded-lg border transition cursor-pointer ${
                      isSelected
                        ? 'bg-blue-50/80 border-blue-300 shadow-2xs'
                        : 'bg-white border-transparent hover:bg-slate-50 hover:border-slate-200'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <code
                        className={`text-xs font-bold truncate ${
                          isSelected ? 'text-blue-700' : 'text-slate-800'
                        }`}
                      >
                        {t.tableName}
                      </code>
                      {moneyCols > 0 && (
                        <span className="text-[10px] font-bold text-emerald-700 bg-emerald-50 border border-emerald-200 px-1.5 py-0.5 rounded shrink-0">
                          ¥×{moneyCols}
                        </span>
                      )}
                    </div>
                    <div className="text-[11px] text-slate-600 mt-0.5 truncate">{t.zhName}</div>
                    <div className="text-[10px] text-slate-400 font-mono mt-0.5 truncate">
                      {t.columns.length} 列 · {t.indexes.length} 索引
                    </div>
                  </button>
                );
              })}
              {filteredTables.length === 0 && (
                <div className="py-8 text-center text-xs text-slate-400">未匹配到表或字段</div>
              )}
            </div>
          </div>

          {/* 右侧表详情 */}
          <div className="lg:col-span-8 xl:col-span-9 bg-white rounded-xl border border-slate-200/90 shadow-2xs p-5 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3 pb-4 border-b border-slate-100">
              <div className="space-y-1.5">
                <div className="flex items-center gap-2 flex-wrap">
                  <code className="text-base font-bold text-slate-900 bg-slate-100 px-2.5 py-0.5 rounded-md">
                    {activeTable.tableName}
                  </code>
                  <span className="text-sm font-bold text-slate-700">{activeTable.zhName}</span>
                  <span
                    className={`text-[11px] font-semibold px-2 py-0.5 rounded border ${
                      domainMetaOf(activeTable.domain).accentBg
                    } ${domainMetaOf(activeTable.domain).accentText} ${
                      domainMetaOf(activeTable.domain).accentBorder
                    }`}
                  >
                    {domainMetaOf(activeTable.domain).shortLabel}
                  </span>
                </div>
                <p className="text-xs text-slate-600 leading-relaxed">{activeTable.summary}</p>
                <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-slate-500 pt-1">
                  <span>
                    <strong className="text-slate-700">当前试运行文件：</strong>
                    <code className="bg-slate-100 px-1.5 py-0.5 rounded text-slate-700">
                      {activeTable.currentJsonStore}
                    </code>
                  </span>
                  <span>
                    <strong className="text-slate-700">外部对接定位：</strong>
                    {activeTable.integrationRole}
                  </span>
                </div>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => setShowTableDdl((v) => !v)}
                  className={`px-3 py-1.5 rounded-lg border text-xs font-semibold flex items-center gap-1.5 cursor-pointer transition ${
                    showTableDdl
                      ? 'bg-slate-900 text-white border-slate-900'
                      : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                  }`}
                >
                  <FileCode2 className="w-3.5 h-3.5" />
                  <span>{showTableDdl ? '收起建表 SQL' : '查看本表建表 SQL'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleCopy(`ddl-${activeTable.tableName}`, generateTableDdl(activeTable))}
                  className="px-3 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold flex items-center gap-1.5 cursor-pointer transition"
                >
                  {copiedKey === `ddl-${activeTable.tableName}` ? (
                    <>
                      <Check className="w-3.5 h-3.5 text-emerald-600" />
                      <span className="text-emerald-700">已复制</span>
                    </>
                  ) : (
                    <>
                      <Copy className="w-3.5 h-3.5" />
                      <span>复制本表 SQL</span>
                    </>
                  )}
                </button>
              </div>
            </div>

            {showTableDdl && (
              <div className="rounded-lg bg-slate-950 text-slate-100 p-4 overflow-x-auto border border-slate-800">
                <pre className="text-xs font-mono leading-relaxed whitespace-pre">
                  {generateTableDdl(activeTable)}
                </pre>
              </div>
            )}

            {/* 字段明细表格 */}
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left border-collapse">
                <thead>
                  <tr className="bg-slate-50 border-y border-slate-200 text-slate-600">
                    <th className="py-2.5 px-3 font-semibold">字段名</th>
                    <th className="py-2.5 px-3 font-semibold">PostgreSQL 类型</th>
                    <th className="py-2.5 px-3 font-semibold text-center">必填</th>
                    <th className="py-2.5 px-3 font-semibold">键与财务约束</th>
                    <th className="py-2.5 px-3 font-semibold">业务含义</th>
                    <th className="py-2.5 px-3 font-semibold">HIS / HRP / 财务映射</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {activeTable.columns.map((col) => (
                    <tr
                      key={col.name}
                      className={col.isMoney ? 'bg-emerald-50/40 hover:bg-emerald-50/70' : 'hover:bg-slate-50/70'}
                    >
                      <td className="py-2.5 px-3 font-mono font-semibold text-slate-900 whitespace-nowrap">
                        {col.name}
                      </td>
                      <td className="py-2.5 px-3 font-mono whitespace-nowrap">
                        <span
                          className={`px-1.5 py-0.5 rounded text-[11px] font-semibold ${
                            col.isMoney
                              ? 'bg-emerald-100 text-emerald-900'
                              : 'bg-slate-100 text-slate-700'
                          }`}
                        >
                          {col.pgType}
                        </span>
                      </td>
                      <td className="py-2.5 px-3 text-center whitespace-nowrap">
                        {col.nullable ? (
                          <span className="text-slate-400">可空</span>
                        ) : (
                          <span className="font-semibold text-slate-700">NOT NULL</span>
                        )}
                      </td>
                      <td className="py-2.5 px-3 whitespace-nowrap">
                        <div className="flex flex-wrap gap-1">
                          {col.isPk && (
                            <span className="px-1.5 py-0.5 rounded bg-amber-100 text-amber-900 font-mono text-[10px] font-bold">
                              PK
                            </span>
                          )}
                          {col.isFk && (
                            <span className="px-1.5 py-0.5 rounded bg-blue-100 text-blue-800 font-mono text-[10px] font-semibold">
                              FK→{col.fkRef}
                            </span>
                          )}
                          {col.isUnique && (
                            <span className="px-1.5 py-0.5 rounded bg-indigo-100 text-indigo-800 font-mono text-[10px] font-semibold">
                              UNIQUE
                            </span>
                          )}
                          {col.isMoney && (
                            <span className="px-1.5 py-0.5 rounded bg-emerald-600 text-white text-[10px] font-semibold">
                              定点金额
                            </span>
                          )}
                          {!col.isPk && !col.isFk && !col.isUnique && !col.isMoney && (
                            <span className="text-slate-300">-</span>
                          )}
                        </div>
                      </td>
                      <td className="py-2.5 px-3 text-slate-700 leading-relaxed min-w-[200px]">
                        {col.comment}
                        {col.defaultValue && (
                          <span className="ml-1.5 text-[10px] font-mono text-slate-400">
                            默认: {col.defaultValue}
                          </span>
                        )}
                      </td>
                      <td className="py-2.5 px-3 font-mono text-[11px] text-slate-600 whitespace-nowrap">
                        {col.externalMapping || <span className="text-slate-300">—</span>}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* 表级约束与索引 */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5 pt-2">
              <div className="rounded-lg border border-slate-200/80 bg-slate-50/70 p-3.5 space-y-2">
                <div className="flex items-center gap-1.5 text-xs font-bold text-slate-800">
                  <ShieldCheck className="w-3.5 h-3.5 text-emerald-600" />
                  <span>数据库级强校验约束 ({activeTable.constraints.length})</span>
                </div>
                {activeTable.constraints.length > 0 ? (
                  <div className="space-y-2">
                    {activeTable.constraints.map((c) => (
                      <div key={c.name} className="bg-white rounded-md border border-slate-200 p-2.5 space-y-1">
                        <div className="flex items-center justify-between gap-2">
                          <code className="text-[11px] font-bold text-slate-800">{c.name}</code>
                          <span className="text-[10px] font-mono font-semibold px-1.5 py-0.5 rounded bg-emerald-50 text-emerald-700">
                            {c.type}
                          </span>
                        </div>
                        <code className="block text-[11px] text-slate-600 bg-slate-50 px-2 py-1 rounded break-all">
                          {c.expression}
                        </code>
                        <div className="text-[11px] text-slate-500">{c.purpose}</div>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="text-xs text-slate-400">本表由主键、NOT NULL、外键及唯一索引保障完整性。</p>
                )}
              </div>

              <div className="rounded-lg border border-slate-200/80 bg-slate-50/70 p-3.5 space-y-2">
                <div className="flex items-center gap-1.5 text-xs font-bold text-slate-800">
                  <KeyRound className="w-3.5 h-3.5 text-blue-600" />
                  <span>高频查询索引设计 ({activeTable.indexes.length})</span>
                </div>
                {activeTable.indexes.length > 0 ? (
                  <div className="space-y-2">
                    {activeTable.indexes.map((idx) => (
                      <div key={idx.name} className="bg-white rounded-md border border-slate-200 p-2.5 space-y-1">
                        <code className="text-[11px] font-bold text-blue-700">{idx.name}</code>
                        <div className="text-[11px] font-mono text-slate-700">
                          ({idx.columns.join(', ')})
                          {idx.whereClause ? ` WHERE ${idx.whereClause}` : ''}
                        </div>
                        <div className="text-[11px] text-slate-500">{idx.purpose}</div>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="text-xs text-slate-400">使用主键与唯一约束默认 B-Tree 索引。</p>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ==================== 子视图 3：从 0 建库过程 DDL 分步拆解 ==================== */}
      {activeView === 'ddl_steps' && (
        <div className="space-y-4">
          {/* 步骤条与模式切换 */}
          <div className="bg-white rounded-xl border border-slate-200/90 shadow-2xs p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              {ddlSteps.map((step) => {
                const isActive = !showMergedDdl && activeStepNo === step.stepNo;
                return (
                  <button
                    key={step.stepNo}
                    type="button"
                    onClick={() => {
                      setShowMergedDdl(false);
                      setActiveStepNo(step.stepNo);
                    }}
                    className={`px-3 py-2 rounded-lg border text-xs font-semibold flex items-center gap-2 transition cursor-pointer ${
                      isActive
                        ? 'bg-blue-600 text-white border-blue-600 shadow-xs'
                        : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                    }`}
                  >
                    <span
                      className={`font-mono text-[11px] px-1.5 py-0.5 rounded ${
                        isActive ? 'bg-white/20 text-white' : 'bg-slate-100 text-slate-600'
                      }`}
                    >
                      {step.stepNo}
                    </span>
                    <span>{step.title}</span>
                  </button>
                );
              })}
            </div>

            <button
              type="button"
              onClick={() => setShowMergedDdl((v) => !v)}
              className={`px-3 py-2 rounded-lg border text-xs font-semibold flex items-center gap-1.5 cursor-pointer shrink-0 transition ${
                showMergedDdl
                  ? 'bg-slate-900 text-white border-slate-900'
                  : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
              }`}
            >
              <Layers className="w-3.5 h-3.5" />
              <span>{showMergedDdl ? '返回分步教学视图' : '查看完整合集 DDL'}</span>
            </button>
          </div>

          {showMergedDdl ? (
            <div className="bg-white rounded-xl border border-slate-200/90 shadow-2xs p-5 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-bold text-slate-900">完整 PostgreSQL 16 建库脚本（一步到位可直接在院内库执行）</h3>
                  <p className="text-xs text-slate-500 mt-0.5">
                    包含全部 {stats.totalTables} 张表、定点金额域、外键与 CHECK 约束、复合索引及 2 个第三方对接只读视图
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => handleCopy('full-ddl', generateFullPostgresDdl())}
                    className="px-3 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 flex items-center gap-1.5 cursor-pointer"
                  >
                    {copiedKey === 'full-ddl' ? (
                      <>
                        <Check className="w-3.5 h-3.5 text-emerald-600" />
                        <span className="text-emerald-700">已复制全部 SQL</span>
                      </>
                    ) : (
                      <>
                        <Copy className="w-3.5 h-3.5" />
                        <span>复制完整 SQL</span>
                      </>
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={handleExportFullSql}
                    className="px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>下载 .SQL</span>
                  </button>
                </div>
              </div>
              <div className="rounded-lg bg-slate-950 text-slate-100 p-4 max-h-[620px] overflow-auto border border-slate-800">
                <pre className="text-xs font-mono leading-relaxed whitespace-pre">{generateFullPostgresDdl()}</pre>
              </div>
            </div>
          ) : (
            <div className="bg-white rounded-xl border border-slate-200/90 shadow-2xs p-5 space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                <div>
                  <div className="flex items-center gap-2">
                    <span className="px-2 py-0.5 rounded bg-blue-600 text-white font-mono text-xs font-bold">
                      STEP {activeDdlStep.stepNo}
                    </span>
                    <h3 className="text-base font-bold text-slate-900">{activeDdlStep.title}</h3>
                  </div>
                  <p className="text-xs text-slate-500 mt-1">{activeDdlStep.subtitle}</p>
                </div>
                <button
                  type="button"
                  onClick={() => handleCopy(`step-${activeDdlStep.stepNo}`, activeDdlStep.sql)}
                  className="px-3 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold flex items-center gap-1.5 cursor-pointer shrink-0"
                >
                  {copiedKey === `step-${activeDdlStep.stepNo}` ? (
                    <>
                      <Check className="w-3.5 h-3.5 text-emerald-600" />
                      <span className="text-emerald-700">已复制本步 SQL</span>
                    </>
                  ) : (
                    <>
                      <Copy className="w-3.5 h-3.5" />
                      <span>复制本步 SQL</span>
                    </>
                  )}
                </button>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
                <div className="rounded-lg bg-blue-50/60 border border-blue-200/70 p-3.5">
                  <div className="flex items-center gap-1.5 text-xs font-bold text-blue-900 mb-1.5">
                    <BookOpen className="w-3.5 h-3.5 text-blue-600" />
                    <span>为什么按这个顺序构建？</span>
                  </div>
                  <p className="text-xs text-blue-950/80 leading-relaxed">{activeDdlStep.whyItMatters}</p>
                </div>
                <div className="rounded-lg bg-amber-50/60 border border-amber-200/80 p-3.5">
                  <div className="flex items-center gap-1.5 text-xs font-bold text-amber-900 mb-1.5">
                    <AlertTriangle className="w-3.5 h-3.5 text-amber-600" />
                    <span>实战避坑要点</span>
                  </div>
                  <ul className="space-y-1 text-xs text-amber-950/85 list-disc pl-4">
                    {activeDdlStep.pitfalls.map((tip, i) => (
                      <li key={i} className="leading-relaxed">
                        {tip}
                      </li>
                    ))}
                  </ul>
                </div>
              </div>

              <div className="rounded-lg bg-slate-950 text-slate-100 p-4 max-h-[540px] overflow-auto border border-slate-800">
                <pre className="text-xs font-mono leading-relaxed whitespace-pre">{activeDdlStep.sql}</pre>
              </div>
            </div>
          )}
        </div>
      )}

      {/* ==================== 子视图 4：构建后高频业务 SQL 实战 ==================== */}
      {activeView === 'sql_playbooks' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
          {/* 左侧场景列表 */}
          <div className="lg:col-span-4 bg-white rounded-xl border border-slate-200/90 shadow-2xs p-3.5 space-y-3">
            <div className="flex flex-wrap gap-1">
              {[
                { key: 'all' as const, label: '全部场景' },
                { key: 'transaction' as const, label: '核心事务写入' },
                { key: 'query' as const, label: '聚合报表查询' },
                { key: 'integration' as const, label: '外部接口对接' },
                { key: 'precision' as const, label: '浮点避坑实测' }
              ].map((cat) => (
                <button
                  key={cat.key}
                  type="button"
                  onClick={() => setPlaybookCategory(cat.key)}
                  className={`px-2.5 py-1 rounded text-[11px] font-semibold cursor-pointer ${
                    playbookCategory === cat.key
                      ? 'bg-slate-900 text-white'
                      : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                  }`}
                >
                  {cat.label}
                </button>
              ))}
            </div>

            <div className="space-y-1.5">
              {filteredPlaybooks.map((item) => {
                const selected = item.id === activePlaybook.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setSelectedPlaybookId(item.id)}
                    className={`w-full text-left p-3 rounded-lg border transition cursor-pointer ${
                      selected
                        ? 'bg-blue-50/80 border-blue-300 shadow-2xs'
                        : 'bg-white border-slate-100 hover:border-slate-200 hover:bg-slate-50'
                    }`}
                  >
                    <div className="text-[10px] font-bold text-blue-700 mb-1">{item.categoryLabel}</div>
                    <div className="text-xs font-bold text-slate-900 leading-snug">{item.title}</div>
                    <div className="text-[11px] text-slate-500 mt-1 line-clamp-2">{item.triggerAction}</div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* 右侧 SQL 实战详解 */}
          <div className="lg:col-span-8 bg-white rounded-xl border border-slate-200/90 shadow-2xs p-5 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3 pb-3.5 border-b border-slate-100">
              <div className="space-y-1.5">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="px-2 py-0.5 rounded bg-blue-50 text-blue-700 border border-blue-200 text-[11px] font-bold">
                    {activePlaybook.categoryLabel}
                  </span>
                  <h3 className="text-base font-bold text-slate-900">{activePlaybook.title}</h3>
                </div>
                <p className="text-xs text-slate-500">
                  <strong className="text-slate-700">系统触发点：</strong>
                  {activePlaybook.triggerAction}
                </p>
              </div>
              <button
                type="button"
                onClick={() => handleCopy(`pb-${activePlaybook.id}`, activePlaybook.sql)}
                className="px-3 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold flex items-center gap-1.5 cursor-pointer shrink-0"
              >
                {copiedKey === `pb-${activePlaybook.id}` ? (
                  <>
                    <Check className="w-3.5 h-3.5 text-emerald-600" />
                    <span className="text-emerald-700">已复制 SQL</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5" />
                    <span>复制实战 SQL</span>
                  </>
                )}
              </button>
            </div>

            <div className="rounded-lg bg-slate-50 border border-slate-200/80 p-3.5 space-y-2.5">
              <div className="flex items-center gap-1.5 text-xs font-bold text-slate-800">
                <Sparkles className="w-3.5 h-3.5 text-blue-600" />
                <span>原理解析与并发/财务保障</span>
              </div>
              <p className="text-xs text-slate-700 leading-relaxed">{activePlaybook.explanation}</p>
              <div className="flex flex-wrap items-center gap-2 pt-1">
                <span className="text-[11px] font-semibold text-slate-500">核心机制：</span>
                {activePlaybook.keyConcepts.map((k) => (
                  <span
                    key={k}
                    className="px-2 py-0.5 rounded bg-white border border-slate-200 text-[11px] font-medium text-slate-700"
                  >
                    {k}
                  </span>
                ))}
              </div>
              {activePlaybook.tablesInvolved.length > 0 && (
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-[11px] font-semibold text-slate-500">涉及表/视图：</span>
                  {activePlaybook.tablesInvolved.map((tbl) => {
                    const existsInTables = SCHEMA_TABLES.some((t) => t.tableName === tbl);
                    return existsInTables ? (
                      <button
                        key={tbl}
                        type="button"
                        onClick={() => handleOpenTableDictionary(tbl)}
                        className="px-2 py-0.5 rounded bg-blue-50 hover:bg-blue-100 text-blue-700 border border-blue-200 font-mono text-[11px] font-semibold cursor-pointer"
                      >
                        {tbl}
                      </button>
                    ) : (
                      <code
                        key={tbl}
                        className="px-2 py-0.5 rounded bg-slate-200/70 text-slate-700 font-mono text-[11px]"
                      >
                        {tbl}
                      </code>
                    );
                  })}
                </div>
              )}
            </div>

            <div className="rounded-lg bg-slate-950 text-slate-100 p-4 overflow-x-auto border border-slate-800">
              <pre className="text-xs font-mono leading-relaxed whitespace-pre">{activePlaybook.sql}</pre>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
