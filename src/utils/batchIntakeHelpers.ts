import type { MedicalEquipment } from '../types';
import { generatePureNumericInternalNo } from './internalNoGenerator';
import { parseUdiBarcode } from './udiParser';
import { inferManufactureDateFromSn, normalizeToIsoDate } from './smartEquipmentIntakeEngine';

export interface BatchIntakeUnitRow {
  rowKey: string;
  assetNo: string;
  sn: string;
  internalNo: string;
  manufactureDate: string;
  manufactureSource: string;
  department: string;
  building: string;
  floor: string;
  nursePhone: string;
  usageLocation: string;
  manager: string;
  purchasePrice: number;
  codeId: string;
  // 终端专属逐台字段（电脑 / 手持PDA / 工作站 / 服务器）
  ipAddress?: string;
  hostname?: string;
  // 记录该行是否被人工单独覆写过（用于共性主信息联动时不覆盖用户单行调整）
  manualDepartment?: boolean;
  manualManager?: boolean;
  manualManufactureDate?: boolean;
  manualPrice?: boolean;
  manualLocation?: boolean;
}

/**
 * 生成默认入库批次号：RK/FY/ZD-YYYYMMDD-XXX
 */
export function generateIntakeBatchNo(
  inboundDate?: string,
  prefix: 'RK' | 'FY' | 'ZD' = 'RK'
): string {
  const iso = normalizeToIsoDate(inboundDate, new Date().toISOString().split('T')[0]);
  const compact = iso.replace(/-/g, '');
  const suffix = String(Math.floor(100 + Math.random() * 900));
  return `${prefix}-${compact}-${suffix}`;
}

/**
 * 计算下一组不与现有台账冲突的资产编号前缀与起始序号
 */
export function suggestAssetNoPrefixAndStart(
  allEquipment: MedicalEquipment[],
  inboundDate?: string
): { prefix: string; startSeq: number; padWidth: number } {
  const year = normalizeToIsoDate(inboundDate, new Date().toISOString().split('T')[0]).slice(0, 4);
  const prefix = `ZC-${year}-`;
  let maxSeq = 10000;
  for (const eq of allEquipment) {
    const an = String(eq.assetNo || '').trim();
    if (an.startsWith(prefix)) {
      const tail = an.slice(prefix.length);
      if (/^\d+$/.test(tail)) {
        const n = parseInt(tail, 10);
        if (n > maxSeq) maxSeq = n;
      }
    }
  }
  return {
    prefix,
    startSeq: maxSeq + 1,
    padWidth: 5
  };
}

export function formatSequentialAssetNo(prefix: string, seq: number, padWidth = 5): string {
  return `${prefix}${String(seq).padStart(padWidth, '0')}`;
}

/**
 * 解析扫码枪扫入的单条 SN 或 UDI 字符串
 */
export function parseScannedSnOrUdi(
  rawInput: string,
  inboundDate: string,
  contractSignedDate?: string
): {
  sn: string;
  manufactureDate: string;
  manufactureSource: string;
  isUdi: boolean;
} {
  const trimmed = String(rawInput || '').trim();
  if (!trimmed) {
    const fallback = inferManufactureDateFromSn('', inboundDate, contractSignedDate);
    return {
      sn: '',
      manufactureDate: fallback.value,
      manufactureSource: fallback.source,
      isUdi: false
    };
  }

  const looksLikeUdi =
    trimmed.length >= 18 &&
    (trimmed.includes('(01)') || trimmed.includes('(11)') || trimmed.includes('(21)') || trimmed.startsWith('01'));

  if (looksLikeUdi) {
    const udi = parseUdiBarcode(trimmed);
    if (udi.serialNumber || udi.manufacturingDate) {
      const mfg = udi.manufacturingDate
        ? { value: udi.manufacturingDate, source: 'UDI解析' }
        : inferManufactureDateFromSn(udi.serialNumber || trimmed, inboundDate, contractSignedDate);
      return {
        sn: udi.serialNumber || trimmed,
        manufactureDate: mfg.value,
        manufactureSource: mfg.source,
        isUdi: true
      };
    }
  }

  const mfg = inferManufactureDateFromSn(trimmed, inboundDate, contractSignedDate);
  return {
    sn: trimmed,
    manufactureDate: mfg.value,
    manufactureSource: mfg.source,
    isUdi: false
  };
}

export interface ParsedBulkPasteItem {
  sn: string;
  assetNo?: string;
  department?: string;
  usageLocation?: string;
  ipAddress?: string;
  hostname?: string;
  manufactureDate?: string;
  manufactureSource?: string;
}

/**
 * 解析批量粘贴文本（支持 Excel 多列 Tab 分隔、逗号分隔、或每行一个 SN / UDI）
 * - 医疗/非医列顺序：SN [, 资产编号] [, 使用科室] [, 具体房间/位置]
 * - 终端列顺序：SN [, 流水号] [, IP地址] [, 主机名] [, 归属科室] [, 具体位置]
 */
export function parseBulkSnPasteText(
  rawText: string,
  inboundDate: string,
  contractSignedDate?: string,
  mode: 'equipment' | 'terminal' = 'equipment'
): ParsedBulkPasteItem[] {
  const lines = String(rawText || '')
    .split(/\r?\n/)
    .map(l => l.trim())
    .filter(Boolean);

  const results: ParsedBulkPasteItem[] = [];
  for (const line of lines) {
    // 优先按 Tab 分隔（Excel 复制），其次按中文/英文逗号或分号分隔
    const parts = line.includes('\t')
      ? line.split('\t').map(s => s.trim())
      : line.split(/[,，;；]/).map(s => s.trim());

    const rawSn = parts[0] || '';
    if (!rawSn) continue;
    // 仅跳过精确表头行（避免误杀以 SN 开头的真实序列号如 SN001、SN-2025001）
    if (/^(sn|s\/n|serial(\s*no\.?)?|序列号|出厂编号|出厂序列号|设备sn|条码)$/i.test(rawSn)) continue;
    const scanned = parseScannedSnOrUdi(rawSn, inboundDate, contractSignedDate);
    if (mode === 'terminal') {
      results.push({
        sn: scanned.sn || rawSn,
        assetNo: parts[1] || undefined,
        ipAddress: parts[2] || undefined,
        hostname: parts[3] || undefined,
        department: parts[4] || undefined,
        usageLocation: parts[5] || undefined,
        manufactureDate: scanned.manufactureDate,
        manufactureSource: scanned.manufactureSource
      });
    } else {
      results.push({
        sn: scanned.sn || rawSn,
        assetNo: parts[1] || undefined,
        department: parts[2] || undefined,
        usageLocation: parts[3] || undefined,
        manufactureDate: scanned.manufactureDate,
        manufactureSource: scanned.manufactureSource
      });
    }
  }

  return results;
}

/**
 * 为整批明细行按各自「科室 + 二级品目/类别」重算连续递增的纯数字科室内部编号
 */
export function recalculateBatchInternalNos(
  rows: BatchIntakeUnitRow[],
  sharedCategory: { category?: string; level2Category?: string; name?: string },
  allEquipment: MedicalEquipment[]
): BatchIntakeUnitRow[] {
  const virtualPool: MedicalEquipment[] = [...allEquipment];
  return rows.map(row => {
    const draft: Partial<MedicalEquipment> = {
      department: row.department,
      category: sharedCategory.category || '',
      level2Category: sharedCategory.level2Category || '',
      name: sharedCategory.name || ''
    };
    const nextNo = generatePureNumericInternalNo(draft, virtualPool);
    virtualPool.push({
      ...(draft as MedicalEquipment),
      id: `VIRTUAL-${row.rowKey}`,
      internalNo: nextNo
    });
    return {
      ...row,
      internalNo: nextNo
    };
  });
}

/**
 * 校验本批次内重复 SN 以及与在册台账冲突的 SN
 */
export function detectBatchSnDuplicates(
  rows: BatchIntakeUnitRow[],
  allEquipment: MedicalEquipment[]
): {
  inBatchDupKeys: Set<string>;
  inLedgerDupKeys: Map<string, string>; // rowKey -> existing equipment name + dept
} {
  const snCounts = new Map<string, string[]>();
  const ledgerSnMap = new Map<string, MedicalEquipment>();
  for (const eq of allEquipment) {
    const clean = String(eq.sn || '').trim().toLowerCase();
    if (clean && !clean.startsWith('tmp-')) {
      ledgerSnMap.set(clean, eq);
    }
  }

  const inBatchDupKeys = new Set<string>();
  const inLedgerDupKeys = new Map<string, string>();

  for (const row of rows) {
    const clean = String(row.sn || '').trim().toLowerCase();
    if (!clean) continue;
    const prev = snCounts.get(clean) || [];
    prev.push(row.rowKey);
    snCounts.set(clean, prev);

    const existing = ledgerSnMap.get(clean);
    if (existing) {
      inLedgerDupKeys.set(row.rowKey, `${existing.name}（${existing.department}）`);
    }
  }

  for (const keys of snCounts.values()) {
    if (keys.length > 1) {
      keys.forEach(k => inBatchDupKeys.add(k));
    }
  }

  return { inBatchDupKeys, inLedgerDupKeys };
}
