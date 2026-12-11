import React, { useMemo, useRef, useState } from 'react';
import * as XLSX from 'xlsx';
import {
  AlertCircle,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  Upload,
  X
} from 'lucide-react';
import type { FinanceFixedAssetOverviewPayload, FinanceImportBatch } from '../../types/financeFixedAssetTypes';

interface FinanceExcelImportModalProps {
  onClose: () => void;
  onImported: (payload: FinanceFixedAssetOverviewPayload, batch: FinanceImportBatch) => void;
}

type TargetFieldKey =
  | 'cardNo'
  | 'assetName'
  | 'model'
  | 'brand'
  | 'manufacturer'
  | 'sn'
  | 'originalValue'
  | 'accumulatedDepreciation'
  | 'netBookValue'
  | 'accountingDate'
  | 'department'
  | 'location'
  | 'voucherNo'
  | 'fundingSource'
  | 'depreciationYears'
  | 'bookStatus';

interface TargetFieldDef {
  key: TargetFieldKey;
  label: string;
  required?: boolean;
  aliases: string[];
}

const TARGET_FIELDS: TargetFieldDef[] = [
  {
    key: 'cardNo',
    label: '资产卡片号',
    required: true,
    aliases: ['卡片号', '资产卡片号', '固定资产编号', '资产编号', '国资卡片号', '卡片编号', 'cardno', 'assetno']
  },
  {
    key: 'assetName',
    label: '资产名称',
    required: true,
    aliases: ['资产名称', '固定资产名称', '设备名称', '名称', 'assetname', 'name']
  },
  {
    key: 'originalValue',
    label: '资产原值(元)',
    required: true,
    aliases: ['原值', '资产原值', '入账原值', '价值', '金额', '原价', '购置金额', 'originalvalue', 'amount']
  },
  {
    key: 'department',
    label: '使用科室',
    aliases: ['使用科室', '使用部门', '管理科室', '科室', '部门', '保管部门', 'department']
  },
  {
    key: 'model',
    label: '规格型号',
    aliases: ['规格型号', '型号', '规格', 'model']
  },
  {
    key: 'sn',
    label: '序列号/出厂号',
    aliases: ['序列号', '出厂编号', '机身号', 'sn', 'serial']
  },
  {
    key: 'accumulatedDepreciation',
    label: '累计折旧(元)',
    aliases: ['累计折旧', '已提折旧', '折旧额', 'accumulateddepreciation']
  },
  {
    key: 'netBookValue',
    label: '账面净值(元)',
    aliases: ['净值', '账面净值', '净额', '剩余价值', 'netbookvalue', 'netvalue']
  },
  {
    key: 'accountingDate',
    label: '入账日期',
    aliases: ['入账日期', '取得日期', '购置日期', '建卡日期', '启用日期', 'accountingdate', 'date']
  },
  {
    key: 'voucherNo',
    label: '会计凭证号',
    aliases: ['凭证号', '会计凭证号', '入账凭证号', '记账凭证', 'voucherno']
  },
  {
    key: 'manufacturer',
    label: '生产厂家',
    aliases: ['生产厂家', '厂家', '制造商', '生产商', 'manufacturer']
  },
  {
    key: 'brand',
    label: '品牌',
    aliases: ['品牌', '商标', 'brand']
  },
  {
    key: 'location',
    label: '存放地点',
    aliases: ['存放地点', '安装位置', '位置', '地点', 'location']
  },
  {
    key: 'fundingSource',
    label: '资金来源',
    aliases: ['资金来源', '经费来源', 'fundingsource']
  },
  {
    key: 'depreciationYears',
    label: '折旧年限',
    aliases: ['折旧年限', '使用年限', '预计年限', 'years']
  },
  {
    key: 'bookStatus',
    label: '账面状态',
    aliases: ['资产状态', '账面状态', '使用状态', '状态', 'status']
  }
];

const MAX_FILE_BYTES = 10 * 1024 * 1024;
const MAX_ROWS = 5000;

function normalizeHeader(h: string): string {
  return String(h || '')
    .trim()
    .toLowerCase()
    .replace(/[\s\-_()（）:：]/g, '');
}

function parseNumericCell(val: unknown): number {
  if (typeof val === 'number') return Number.isFinite(val) ? val : NaN;
  const cleaned = String(val ?? '')
    .trim()
    .replace(/[¥￥,\s元]/g, '');
  if (!cleaned) return 0;
  const num = Number(cleaned);
  return Number.isFinite(num) ? num : NaN;
}

function parseDateCell(val: unknown): string {
  if (val === null || val === undefined || val === '') return '';
  if (typeof val === 'number' && val > 25000 && val < 70000) {
    // Excel serial date
    const utcDays = Math.floor(val - 25569);
    const dt = new Date(utcDays * 86400 * 1000);
    if (!Number.isNaN(dt.getTime())) {
      return dt.toISOString().slice(0, 10);
    }
  }
  const s = String(val).trim().replace(/[./年]/g, '-').replace(/月/g, '-').replace(/日/g, '');
  const m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (m) {
    return `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`;
  }
  return s.slice(0, 20);
}

function autoDetectMapping(headers: string[]): Record<TargetFieldKey, string> {
  const result = {} as Record<TargetFieldKey, string>;
  const usedHeaders = new Set<string>();

  for (const field of TARGET_FIELDS) {
    let matched = '';
    for (const alias of field.aliases) {
      const normAlias = normalizeHeader(alias);
      const exact = headers.find(h => !usedHeaders.has(h) && normalizeHeader(h) === normAlias);
      if (exact) {
        matched = exact;
        break;
      }
    }
    if (!matched) {
      for (const alias of field.aliases) {
        const normAlias = normalizeHeader(alias);
        const partial = headers.find(
          h =>
            !usedHeaders.has(h) &&
            (normalizeHeader(h).includes(normAlias) || normAlias.includes(normalizeHeader(h)))
        );
        if (partial) {
          matched = partial;
          break;
        }
      }
    }
    result[field.key] = matched;
    if (matched) usedHeaders.add(matched);
  }
  return result;
}

export const FinanceExcelImportModal: React.FC<FinanceExcelImportModalProps> = ({
  onClose,
  onImported
}) => {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [fileName, setFileName] = useState<string>('');
  const [headers, setHeaders] = useState<string[]>([]);
  const [rawRows, setRawRows] = useState<Record<string, unknown>[]>([]);
  const [mapping, setMapping] = useState<Record<TargetFieldKey, string>>(() => {
    const init = {} as Record<TargetFieldKey, string>;
    TARGET_FIELDS.forEach(f => {
      init[f.key] = '';
    });
    return init;
  });
  const [importMode, setImportMode] = useState<'merge_by_card_no' | 'replace_all'>('merge_by_card_no');
  const [parseError, setParseError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const handleDownloadTemplate = () => {
    const sampleRows = [
      {
        资产卡片号: 'GZ-2025-1001',
        资产名称: '全高清电子腹腔镜系统（含主机及30°光学视管）',
        规格型号: 'OTV-S190 / WA50042A',
        品牌: '奥林巴斯',
        生产厂家: '奥林巴斯医疗株式会社',
        出厂编号: 'OLY-2025-88210',
        资产原值: 860000,
        累计折旧: 89583.33,
        账面净值: 770416.67,
        入账日期: '2025-02-18',
        使用科室: '手术室',
        存放地点: '手术部 3号腔镜间',
        会计凭证号: '记-202502-0142',
        资金来源: '医院自筹',
        折旧年限: 8,
        账面状态: '在用'
      },
      {
        资产卡片号: 'GZ-2025-1002',
        资产名称: '多参数床旁监护仪',
        规格型号: 'BeneVision N15',
        品牌: '迈瑞',
        生产厂家: '深圳迈瑞生物医疗电子股份有限公司',
        出厂编号: 'MR-N15-20250311',
        资产原值: 42000,
        累计折旧: 4900,
        账面净值: 37100,
        入账日期: '2025-03-20',
        使用科室: '重症医学科',
        存放地点: 'ICU 6床',
        会计凭证号: '记-202503-0218',
        资金来源: '财政拨款',
        折旧年限: 6,
        账面状态: '在用'
      }
    ];
    const ws = XLSX.utils.json_to_sheet(sampleRows);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, '财务固定资产卡片模板');
    XLSX.writeFile(wb, '财务固定资产账目标准导入模板.xlsx');
  };

  const handleFileSelected = async (file: File) => {
    setParseError(null);
    if (file.size > MAX_FILE_BYTES) {
      setParseError('文件体积超过 10MB 上限，请分批导出后导入。');
      return;
    }
    const ext = file.name.toLowerCase().split('.').pop() || '';
    if (!['xlsx', 'xls', 'csv'].includes(ext)) {
      setParseError('仅支持 .xlsx、.xls 或 .csv 格式的财务导出报表。');
      return;
    }

    try {
      const buf = await file.arrayBuffer();
      const workbook = XLSX.read(buf, { type: 'array' });
      const firstSheetName = workbook.SheetNames[0];
      if (!firstSheetName) {
        setParseError('未在文件中识别到有效工作表。');
        return;
      }
      const sheet = workbook.Sheets[firstSheetName];
      const jsonRows = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, {
        defval: ''
      });
      if (jsonRows.length === 0) {
        setParseError('工作表为空，请确认首行为中文或英文表头。');
        return;
      }
      if (jsonRows.length > MAX_ROWS) {
        setParseError(`文件共 ${jsonRows.length} 行，超过单次 ${MAX_ROWS} 行导入限制，请拆分后导入。`);
        return;
      }

      const detectedHeaders = Array.from(
        new Set(jsonRows.flatMap(r => Object.keys(r)).filter(k => k && !k.startsWith('__EMPTY')))
      );
      if (detectedHeaders.length === 0) {
        setParseError('未能识别到有效表头列，请检查文件首行格式。');
        return;
      }

      setFileName(file.name);
      setHeaders(detectedHeaders);
      setRawRows(jsonRows);
      setMapping(autoDetectMapping(detectedHeaders));
    } catch (err: any) {
      setParseError(err?.message || '解析报表文件失败，请确认文件未加密或损坏。');
    }
  };

  const parsedPreview = useMemo(() => {
    if (rawRows.length === 0) {
      return { validRows: [], invalidRows: [] as Array<{ rowNo: number; reason: string; raw: Record<string, unknown> }> };
    }
    const validRows: Array<Record<string, unknown>> = [];
    const invalidRows: Array<{ rowNo: number; reason: string; raw: Record<string, unknown> }> = [];

    rawRows.forEach((raw, idx) => {
      const cardNo = mapping.cardNo ? String(raw[mapping.cardNo] ?? '').trim() : '';
      const assetName = mapping.assetName ? String(raw[mapping.assetName] ?? '').trim() : '';
      const origVal = mapping.originalValue ? parseNumericCell(raw[mapping.originalValue]) : 0;

      if (!cardNo) {
        invalidRows.push({ rowNo: idx + 2, reason: '缺少资产卡片号', raw });
        return;
      }
      if (!assetName) {
        invalidRows.push({ rowNo: idx + 2, reason: '缺少资产名称', raw });
        return;
      }
      if (Number.isNaN(origVal) || origVal < 0) {
        invalidRows.push({ rowNo: idx + 2, reason: '原值非有效非负数值', raw });
        return;
      }

      const accDepRaw = mapping.accumulatedDepreciation
        ? parseNumericCell(raw[mapping.accumulatedDepreciation])
        : 0;
      const accDep = Number.isNaN(accDepRaw) || accDepRaw < 0 ? 0 : accDepRaw;

      const netRaw = mapping.netBookValue ? parseNumericCell(raw[mapping.netBookValue]) : NaN;
      const netVal = Number.isNaN(netRaw) ? Math.max(0, origVal - accDep) : Math.max(0, netRaw);

      validRows.push({
        cardNo,
        assetName,
        model: mapping.model ? String(raw[mapping.model] ?? '').trim() : '',
        brand: mapping.brand ? String(raw[mapping.brand] ?? '').trim() : '',
        manufacturer: mapping.manufacturer ? String(raw[mapping.manufacturer] ?? '').trim() : '',
        sn: mapping.sn ? String(raw[mapping.sn] ?? '').trim() : '',
        originalValue: origVal,
        accumulatedDepreciation: accDep,
        netBookValue: netVal,
        accountingDate: mapping.accountingDate ? parseDateCell(raw[mapping.accountingDate]) : '',
        department: mapping.department ? String(raw[mapping.department] ?? '').trim() : '',
        location: mapping.location ? String(raw[mapping.location] ?? '').trim() : '',
        voucherNo: mapping.voucherNo ? String(raw[mapping.voucherNo] ?? '').trim() : '',
        fundingSource: mapping.fundingSource ? String(raw[mapping.fundingSource] ?? '').trim() : '',
        depreciationYears: mapping.depreciationYears
          ? parseNumericCell(raw[mapping.depreciationYears]) || undefined
          : undefined,
        bookStatus: mapping.bookStatus ? String(raw[mapping.bookStatus] ?? '').trim() : 'in_use'
      });
    });

    return { validRows, invalidRows };
  }, [rawRows, mapping]);

  const missingRequiredMapping =
    !mapping.cardNo || !mapping.assetName || !mapping.originalValue;

  const handleConfirmImport = async () => {
    if (missingRequiredMapping || parsedPreview.validRows.length === 0) return;
    setSubmitting(true);
    setParseError(null);
    try {
      const res = await fetch('/api/finance-fixed-assets/import', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fileName,
          importMode,
          rows: parsedPreview.validRows
        })
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json.error || '导入提交失败');
      }
      onImported(json.data, json.batch);
      onClose();
    } catch (err: any) {
      setParseError(err?.message || '导入失败，请稍后重试');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-[2px] flex items-center justify-center p-4">
      <div className="w-full max-w-5xl max-h-[90vh] bg-[var(--app-surface)] text-[var(--app-text)] border border-[var(--app-border)] rounded-xl shadow-2xl flex flex-col overflow-hidden">
        {/* Header */}
        <div className="px-6 py-4 border-b border-[var(--app-border)] flex items-center justify-between gap-4 shrink-0">
          <div>
            <h2 className="text-lg font-semibold tracking-tight">导入财务固定资产账目（Excel / CSV）</h2>
            <p className="text-xs text-[var(--app-text-muted)] mt-0.5">
              支持自动识别常见财务导出表头、列映射预览校验，导入后自动触发 1:1 / 1:N / N:1 多维智能匹配
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleDownloadTemplate}
              className="px-3 py-1.5 text-xs font-medium rounded-lg border border-[var(--app-border)] hover:bg-[var(--app-surface-hover)] flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              下载标准模板
            </button>
            <button
              type="button"
              onClick={onClose}
              className="w-8 h-8 rounded-lg flex items-center justify-center hover:bg-[var(--app-surface-hover)] text-[var(--app-text-muted)] cursor-pointer"
              aria-label="关闭导入弹窗"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-6 space-y-6">
          {/* Step 1: File Picker */}
          <div
            onDragOver={e => e.preventDefault()}
            onDrop={e => {
              e.preventDefault();
              const f = e.dataTransfer.files?.[0];
              if (f) void handleFileSelected(f);
            }}
            className="border border-dashed border-[var(--app-border-strong)] rounded-xl p-6 text-center bg-[var(--app-bg)]/50 hover:border-[var(--app-accent)] transition-colors"
          >
            <input
              ref={fileInputRef}
              type="file"
              accept=".xlsx,.xls,.csv"
              className="hidden"
              onChange={e => {
                const f = e.target.files?.[0];
                if (f) void handleFileSelected(f);
                e.target.value = '';
              }}
            />
            <FileSpreadsheet className="w-8 h-8 mx-auto text-[var(--app-accent)] mb-2" strokeWidth={1.6} />
            {fileName ? (
              <div className="space-y-1">
                <div className="text-sm font-medium">{fileName}</div>
                <div className="text-xs text-[var(--app-text-muted)] font-mono tabular-nums">
                  共解析 {rawRows.length} 行 · {headers.length} 列
                </div>
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="mt-2 px-3 py-1.5 text-xs font-medium rounded-lg border border-[var(--app-border)] hover:bg-[var(--app-surface)] cursor-pointer"
                >
                  重新选择文件
                </button>
              </div>
            ) : (
              <div className="space-y-2">
                <div className="text-sm font-medium">拖拽财务导出的 Excel / CSV 文件到此处，或点击上传</div>
                <div className="text-xs text-[var(--app-text-muted)]">
                  支持 .xlsx / .xls / .csv 格式，单次最多 5,000 条固定资产卡片，文件不超过 10MB
                </div>
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-lg bg-[var(--app-accent)] text-white hover:opacity-90 cursor-pointer"
                >
                  <Upload className="w-3.5 h-3.5" />
                  选择财务报表文件
                </button>
              </div>
            )}
          </div>

          {parseError && (
            <div className="p-3.5 rounded-lg border border-red-500/30 bg-red-500/10 text-red-600 dark:text-red-400 text-xs flex items-start gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{parseError}</span>
            </div>
          )}

          {/* Step 2: Column Mapping & Import Strategy */}
          {headers.length > 0 && (
            <>
              <div className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <h3 className="text-sm font-semibold">列字段智能映射（标 * 为必填项）</h3>
                  <div className="flex items-center gap-2 text-xs">
                    <span className="text-[var(--app-text-muted)]">导入策略：</span>
                    <div className="inline-flex p-0.5 rounded-lg border border-[var(--app-border)] bg-[var(--app-bg)]">
                      <button
                        type="button"
                        onClick={() => setImportMode('merge_by_card_no')}
                        className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors cursor-pointer ${
                          importMode === 'merge_by_card_no'
                            ? 'bg-[var(--app-surface)] text-[var(--app-text)] shadow-xs'
                            : 'text-[var(--app-text-muted)]'
                        }`}
                      >
                        按卡片号增量合并（保留既有匹配）
                      </button>
                      <button
                        type="button"
                        onClick={() => setImportMode('replace_all')}
                        className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors cursor-pointer ${
                          importMode === 'replace_all'
                            ? 'bg-[var(--app-surface)] text-red-600 dark:text-red-400 shadow-xs'
                            : 'text-[var(--app-text-muted)]'
                        }`}
                      >
                        清空覆盖全量重建
                      </button>
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                  {TARGET_FIELDS.map(f => (
                    <label key={f.key} className="block space-y-1">
                      <span className="text-xs text-[var(--app-text-muted)]">
                        {f.label}
                        {f.required && <span className="text-red-500 ml-0.5">*</span>}
                      </span>
                      <select
                        value={mapping[f.key] || ''}
                        onChange={e =>
                          setMapping(prev => ({
                            ...prev,
                            [f.key]: e.target.value
                          }))
                        }
                        className="w-full h-8.5 px-2.5 text-xs rounded-lg border border-[var(--app-border)] bg-[var(--app-bg)] text-[var(--app-text)] focus:outline-none focus:border-[var(--app-accent)]"
                      >
                        <option value="">— 不导入 —</option>
                        {headers.map(h => (
                          <option key={h} value={h}>
                            {h}
                          </option>
                        ))}
                      </select>
                    </label>
                  ))}
                </div>
              </div>

              {/* Step 3: Live Validation Preview */}
              <div className="space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div className="flex items-center gap-3 font-mono tabular-nums">
                    <span className="inline-flex items-center gap-1 text-emerald-600 dark:text-emerald-400 font-medium">
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      校验通过 {parsedPreview.validRows.length} 条
                    </span>
                    {parsedPreview.invalidRows.length > 0 && (
                      <span className="inline-flex items-center gap-1 text-amber-600 dark:text-amber-400 font-medium">
                        <AlertCircle className="w-3.5 h-3.5" />
                        跳过异常 {parsedPreview.invalidRows.length} 行
                      </span>
                    )}
                  </div>
                  <span className="text-[var(--app-text-muted)]">
                    预览前 {Math.min(8, parsedPreview.validRows.length)} 条有效数据
                  </span>
                </div>

                <div className="border border-[var(--app-border)] rounded-lg overflow-x-auto">
                  <table className="w-full text-xs">
                    <thead className="bg-[var(--app-bg)] text-[var(--app-text-muted)] border-b border-[var(--app-border)]">
                      <tr>
                        <th className="py-2 px-3 text-left font-medium">资产卡片号</th>
                        <th className="py-2 px-3 text-left font-medium">资产名称</th>
                        <th className="py-2 px-3 text-left font-medium">规格型号</th>
                        <th className="py-2 px-3 text-left font-medium">使用科室</th>
                        <th className="py-2 px-3 text-right font-medium">原值(元)</th>
                        <th className="py-2 px-3 text-right font-medium">账面净值(元)</th>
                        <th className="py-2 px-3 text-left font-medium">入账日期</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--app-border)]">
                      {parsedPreview.validRows.slice(0, 8).map((row, i) => (
                        <tr key={`${row.cardNo}-${i}`} className="hover:bg-[var(--app-surface-hover)]">
                          <td className="py-2 px-3 font-mono tabular-nums whitespace-nowrap">
                            {String(row.cardNo)}
                          </td>
                          <td className="py-2 px-3 max-w-[220px] truncate">{String(row.assetName)}</td>
                          <td className="py-2 px-3 text-[var(--app-text-muted)] max-w-[140px] truncate">
                            {String(row.model || '-')}
                          </td>
                          <td className="py-2 px-3 whitespace-nowrap">{String(row.department || '-')}</td>
                          <td className="py-2 px-3 text-right font-mono tabular-nums whitespace-nowrap">
                            ¥{Number(row.originalValue).toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                          </td>
                          <td className="py-2 px-3 text-right font-mono tabular-nums whitespace-nowrap">
                            ¥{Number(row.netBookValue).toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                          </td>
                          <td className="py-2 px-3 font-mono tabular-nums whitespace-nowrap text-[var(--app-text-muted)]">
                            {String(row.accountingDate || '-')}
                          </td>
                        </tr>
                      ))}
                      {parsedPreview.validRows.length === 0 && (
                        <tr>
                          <td colSpan={7} className="py-6 text-center text-[var(--app-text-muted)]">
                            请先完成必填列（资产卡片号、资产名称、资产原值）映射
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>

                {parsedPreview.invalidRows.length > 0 && (
                  <div className="p-3 rounded-lg border border-amber-500/30 bg-amber-500/5 text-xs space-y-1">
                    <div className="font-medium text-amber-700 dark:text-amber-400">
                      异常行摘要（导入时自动跳过）：
                    </div>
                    <div className="text-[var(--app-text-muted)] font-mono">
                      {parsedPreview.invalidRows
                        .slice(0, 5)
                        .map(r => `第 ${r.rowNo} 行：${r.reason}`)
                        .join('；')}
                      {parsedPreview.invalidRows.length > 5
                        ? ` 等共 ${parsedPreview.invalidRows.length} 行`
                        : ''}
                    </div>
                  </div>
                )}
              </div>
            </>
          )}
        </div>

        {/* Footer */}
        <div className="px-6 py-4 border-t border-[var(--app-border)] flex items-center justify-between gap-4 shrink-0 bg-[var(--app-bg)]/40">
          <div className="text-xs text-[var(--app-text-muted)]">
            {importMode === 'replace_all'
              ? '注意：全量重建将清空现有财务卡片与映射关联，并按新表重新生成智能匹配建议。'
              : '增量合并按资产卡片号更新净值与折旧数据，完整保留已确认的 1:1 / 1:N / N:1 映射。'}
          </div>
          <div className="flex items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-xs font-medium rounded-lg border border-[var(--app-border)] hover:bg-[var(--app-surface-hover)] cursor-pointer whitespace-nowrap"
            >
              取消
            </button>
            <button
              type="button"
              disabled={submitting || missingRequiredMapping || parsedPreview.validRows.length === 0}
              onClick={handleConfirmImport}
              className="px-4 py-2 text-xs font-medium rounded-lg bg-[var(--app-accent)] text-white hover:opacity-90 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer whitespace-nowrap"
            >
              {submitting
                ? '正在导入并运算智能匹配...'
                : `确认导入 ${parsedPreview.validRows.length} 张卡片并自动匹配`}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
