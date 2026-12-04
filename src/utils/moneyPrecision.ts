/**
 * 医院财务级精确金额运算引擎（整数「分」定点模型）
 *
 * 规范依据：
 * 1. 严禁使用二进制浮点数（FLOAT / DOUBLE / 直接 JS number 累加）进行金额结算与价税核销，
 *    避免出现 0.1 + 0.2 = 0.30000000000000004 或 19.99 * 100 = 1998.9999999999998 导致对账分差。
 * 2. 所有加减汇总、合同余额扣减、发票价税平衡校验均先无损转为整数「分」（1 元 = 100 分），
 *    使用安全整数运算后再按需格式化输出，与 PostgreSQL BIGINT (amount_fen) / NUMERIC(14, 2) 完全对齐。
 */

/**
 * 将「元」（数字或字符串，如 "12800.50" / 19.99）无损解析为整数「分」。
 * 通过十进制字符串拆位而非 `val * 100` 规避 IEEE-754 浮点尾数误差。
 */
export function yuanToFen(value: number | string | null | undefined): number {
  if (value === null || value === undefined || value === '') return 0;

  let str = '';
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) return 0;
    // 对科学计数法或长尾数做定点标准化（保留至多 6 位小数再按十进制四舍五入至分）
    str = value.toFixed(6);
  } else {
    str = String(value).replace(/[,，¥￥\s]/g, '').trim();
    if (!str) return 0;
    const asNum = Number(str);
    if (!Number.isFinite(asNum)) return 0;
    if (/[eE]/.test(str)) {
      str = asNum.toFixed(6);
    }
  }

  const isNegative = str.startsWith('-');
  const unsigned = str.replace(/^[+-]/, '');
  const [rawInt = '0', rawFrac = ''] = unsigned.split('.');
  const cleanInt = rawInt.replace(/\D/g, '') || '0';
  const cleanFrac = rawFrac.replace(/\D/g, '');

  const paddedFrac = (cleanFrac + '000').slice(0, 3);
  const firstTwo = Number(paddedFrac.slice(0, 2));
  const thirdDigit = Number(paddedFrac.slice(2, 3));

  let totalFen = Number(cleanInt) * 100 + firstTwo + (thirdDigit >= 5 ? 1 : 0);
  if (!Number.isSafeInteger(totalFen)) {
    totalFen = Math.round(Number(value) * 100);
  }
  return isNegative ? -totalFen : totalFen;
}

/**
 * 将整数「分」转换为精确到 2 位小数的「元」数值（用于兼容现有 JSON 接口与图表展示）。
 */
export function fenToYuan(fen: number): number {
  if (!Number.isFinite(fen)) return 0;
  const roundedFen = Math.round(fen);
  return Number(fenToYuanString(roundedFen));
}

/**
 * 将整数「分」格式化为精确十进制字符串（例如 123405 -> "1234.05"，-50 -> "-0.50"）。
 */
export function fenToYuanString(fen: number): string {
  if (!Number.isFinite(fen)) return '0.00';
  const rounded = Math.round(fen);
  const sign = rounded < 0 ? '-' : '';
  const abs = Math.abs(rounded);
  const yuanPart = Math.floor(abs / 100);
  const fenPart = String(abs % 100).padStart(2, '0');
  return `${sign}${yuanPart}.${fenPart}`;
}

/**
 * 格式化为带千分位的财务金额显示字符串（例如 "12,340.50"）。
 */
export function formatFenCurrency(fen: number): string {
  const raw = fenToYuanString(fen);
  const isNeg = raw.startsWith('-');
  const unsigned = isNeg ? raw.slice(1) : raw;
  const [intPart, decPart] = unsigned.split('.');
  const withCommas = intPart.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return `${isNeg ? '-' : ''}${withCommas}.${decPart}`;
}

/**
 * 对一组「元」金额执行零误差整数「分」求和，返回总「分」。
 */
export function sumYuanToFen(values: Array<number | string | null | undefined>): number {
  let accFen = 0;
  for (const v of values) {
    accFen += yuanToFen(v);
  }
  return accFen;
}

/**
 * 对一组「元」金额执行零误差求和，返回精确「元」。
 */
export function sumYuanExact(values: Array<number | string | null | undefined>): number {
  return fenToYuan(sumYuanToFen(values));
}

/**
 * 精确减法（元），默认可选是否下限归零（如合同剩余可开票额度）。
 */
export function subtractYuanExact(
  minuendYuan: number | string | null | undefined,
  subtrahendYuan: number | string | null | undefined,
  clampZero = false
): number {
  const diffFen = yuanToFen(minuendYuan) - yuanToFen(subtrahendYuan);
  return fenToYuan(clampZero ? Math.max(0, diffFen) : diffFen);
}

/**
 * 精确计算「单价（元） × 数量」，在分位做唯一一次四舍五入，防止 0.14 * 3 浮点尾数漂移。
 */
export function multiplyYuanByQtyExact(
  unitPriceYuan: number | string | null | undefined,
  quantity: number
): number {
  const qty = Number(quantity);
  if (!Number.isFinite(qty)) return 0;
  const unitFen = yuanToFen(unitPriceYuan);
  return fenToYuan(Math.round(unitFen * qty));
}

/**
 * 精确价税分离（已知含税总额与税率，确保 不含税金额 + 税额 === 含税总额，零分差）。
 */
export function splitTaxInclusiveExact(
  totalYuan: number | string | null | undefined,
  taxRate: number
): {
  totalFen: number;
  amountWithoutTaxFen: number;
  taxAmountFen: number;
  totalAmount: number;
  amountWithoutTax: number;
  taxAmount: number;
} {
  const totalFen = yuanToFen(totalYuan);
  const safeRate = Number.isFinite(taxRate) && taxRate >= 0 ? taxRate : 0;
  const amountWithoutTaxFen = safeRate > 0 ? Math.round(totalFen / (1 + safeRate)) : totalFen;
  const taxAmountFen = totalFen - amountWithoutTaxFen;
  return {
    totalFen,
    amountWithoutTaxFen,
    taxAmountFen,
    totalAmount: fenToYuan(totalFen),
    amountWithoutTax: fenToYuan(amountWithoutTaxFen),
    taxAmount: fenToYuan(taxAmountFen)
  };
}

/**
 * 发票价税平衡校验（整数「分」比对，允许税控系统开票 0~5 分尾差容忍度，默认 5 分）。
 */
export function checkTaxBalanceExact(
  amountWithoutTaxYuan: number | string | null | undefined,
  taxAmountYuan: number | string | null | undefined,
  totalAmountYuan: number | string | null | undefined,
  maxToleranceFen = 5
): {
  valid: boolean;
  preTaxFen: number;
  taxFen: number;
  totalFen: number;
  diffFen: number;
} {
  const preTaxFen = yuanToFen(amountWithoutTaxYuan);
  const taxFen = yuanToFen(taxAmountYuan);
  const totalFen = yuanToFen(totalAmountYuan);
  const diffFen = Math.abs(preTaxFen + taxFen - totalFen);
  const valid = totalFen > 0 && preTaxFen >= 0 && taxFen >= 0 && diffFen <= maxToleranceFen;
  return { valid, preTaxFen, taxFen, totalFen, diffFen };
}

/**
 * 规范化单个金额值为精确两位小数「元」（用于入库前清洗）。
 */
export function normalizeYuanExact(value: number | string | null | undefined): number {
  return fenToYuan(yuanToFen(value));
}
