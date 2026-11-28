import zlib from 'zlib';
import { ParsedInvoiceFields } from '../types/contractInvoiceTypes';

interface PdfObjectEntry {
  body: string;
  inflated: string | null;
}

function parseToUnicodeCMap(cmapStr: string): Map<string, string> {
  const map = new Map<string, string>();
  const bfcharBlocks = cmapStr.match(/beginbfchar[\s\S]*?endbfchar/g) || [];
  for (const blk of bfcharBlocks) {
    for (const p of blk.matchAll(/<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>/g)) {
      const src = p[1].toUpperCase();
      const dstHex = p[2];
      let text = '';
      for (let i = 0; i < dstHex.length; i += 4) {
        const code = parseInt(dstHex.slice(i, i + 4), 16);
        if (!Number.isNaN(code)) text += String.fromCharCode(code);
      }
      map.set(src, text);
    }
  }

  const bfrangeBlocks = cmapStr.match(/beginbfrange[\s\S]*?endbfrange/g) || [];
  for (const blk of bfrangeBlocks) {
    for (const r of blk.matchAll(/<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>/g)) {
      const startCode = parseInt(r[1], 16);
      const endCode = parseInt(r[2], 16);
      const dstStart = parseInt(r[3], 16);
      const padLen = r[1].length;
      if (endCode - startCode > 4096) continue;
      for (let c = startCode; c <= endCode; c++) {
        const src = c.toString(16).toUpperCase().padStart(padLen, '0');
        map.set(src, String.fromCharCode(dstStart + (c - startCode)));
      }
    }
  }
  return map;
}

function decodeHexWithCMap(hexRaw: string, cmap: Map<string, string> | null): string {
  const hex = hexRaw.toUpperCase();
  if (!cmap) return '';
  let out = '';
  const step = hex.length % 4 === 0 ? 4 : 2;
  for (let i = 0; i < hex.length; i += step) {
    const chunk = hex.slice(i, i + step);
    const hit = cmap.get(chunk) ?? (step === 4 ? cmap.get(chunk.slice(2)) : undefined);
    if (hit !== undefined) out += hit;
  }
  return out;
}

function extractFontMapFromDict(
  dictStr: string,
  objMap: Map<number, PdfObjectEntry>,
  cmapCache: Map<number, Map<string, string>>
): Map<string, Map<string, string>> {
  const result = new Map<string, Map<string, string>>();
  let fontSection = dictStr;

  // Follow /Resources ref if present
  const resRef = dictStr.match(/\/Resources\s+(\d+)\s+0\s+R/);
  if (resRef) {
    const resObj = objMap.get(Number(resRef[1]));
    if (resObj) fontSection += '\n' + resObj.body;
  }
  // Follow /Font ref if present
  const fontRef = fontSection.match(/\/Font\s+(\d+)\s+0\s+R/);
  if (fontRef) {
    const fObj = objMap.get(Number(fontRef[1]));
    if (fObj) fontSection += '\n' + fObj.body;
  }

  for (const fm of fontSection.matchAll(/\/([A-Za-z0-9_]+)\s+(\d+)\s+0\s+R/g)) {
    const fontName = fm[1];
    const fontObjNum = Number(fm[2]);
    const fontObj = objMap.get(fontObjNum);
    if (!fontObj || !fontObj.body.includes('/Font')) continue;
    const tuMatch = fontObj.body.match(/\/ToUnicode\s+(\d+)\s+0\s+R/);
    if (!tuMatch) continue;
    const tuNum = Number(tuMatch[1]);
    let cmap = cmapCache.get(tuNum);
    if (!cmap) {
      const tuObj = objMap.get(tuNum);
      if (tuObj?.inflated) {
        cmap = parseToUnicodeCMap(tuObj.inflated);
        cmapCache.set(tuNum, cmap);
      }
    }
    if (cmap) {
      result.set(fontName, cmap);
    }
  }
  return result;
}

function decodeContentStream(content: string, fontMap: Map<string, Map<string, string>>): string[] {
  const lines: string[] = [];
  const btBlocks = content.match(/BT[\s\S]*?ET/g) || [];
  for (const blk of btBlocks) {
    let curFont: string | null = null;
    const tokens =
      blk.match(
        /\/([A-Za-z0-9_]+)\s+[\d.]+\s+Tf|<[0-9A-Fa-f]+>\s*Tj|\[[^\]]*\]\s*TJ|\((?:\\.|[^\\)])*\)\s*Tj/g
      ) || [];
    let lineText = '';
    for (const tok of tokens) {
      const fm = tok.match(/^\/([A-Za-z0-9_]+)\s+/);
      if (fm) {
        curFont = fm[1];
        continue;
      }
      const cmap = curFont ? fontMap.get(curFont) || null : null;
      if (tok.endsWith('Tj') && tok.startsWith('<')) {
        const hex = tok.slice(1, tok.indexOf('>'));
        lineText += decodeHexWithCMap(hex, cmap);
      } else if (tok.endsWith('TJ')) {
        for (const h of tok.matchAll(/<([0-9A-Fa-f]+)>/g)) {
          lineText += decodeHexWithCMap(h[1], cmap);
        }
        for (const p of tok.matchAll(/\((?:\\.|[^\\)])*\)/g)) {
          lineText += p[0].slice(1, -1).replace(/\\([()\\])/g, '$1');
        }
      } else if (tok.endsWith('Tj') && tok.startsWith('(')) {
        lineText += tok.slice(1, tok.lastIndexOf(')')).replace(/\\([()\\])/g, '$1');
      }
    }
    const cleaned = lineText.trim();
    if (cleaned) lines.push(cleaned);
  }
  return lines;
}

/**
 * 纯本地解析矢量中国全电 PDF 发票（支持每页/XObject 独立 Font ToUnicode CMap），
 * 作为云端多模态模型偶发 503/拥堵时的零依赖确定性兜底方案。
 */
export function extractChineseEInvoiceFromPdfBuffer(buf: Buffer): ParsedInvoiceFields | null {
  if (!buf || buf.length < 100 || buf.subarray(0, 5).toString('latin1') !== '%PDF-') {
    return null;
  }

  const str = buf.toString('latin1');
  const objRegex = /(\d+)\s+0\s+obj\b([\s\S]*?)endobj/g;
  const objMap = new Map<number, PdfObjectEntry>();
  let m: RegExpExecArray | null;
  while ((m = objRegex.exec(str)) !== null) {
    const objNum = Number(m[1]);
    const body = m[2];
    let inflated: string | null = null;
    const relStream = m[0].indexOf('stream');
    if (relStream !== -1) {
      let start = m.index + relStream + 6;
      if (str[start] === '\r' && str[start + 1] === '\n') start += 2;
      else if (str[start] === '\n') start += 1;
      const end = str.indexOf('endstream', start);
      if (end !== -1 && end > start) {
        try {
          inflated = zlib.inflateSync(buf.subarray(start, end)).toString('latin1');
        } catch {
          inflated = null;
        }
      }
    }
    objMap.set(objNum, { body, inflated });
  }

  const cmapCache = new Map<number, Map<string, string>>();
  const extractedLines: string[] = [];

  // 1. Decode Page objects with their own scoped Font maps (so watermarks/XObjects don't overwrite /F1)
  for (const [, obj] of objMap) {
    if (!obj.body.includes('/Type /Page') || obj.body.includes('/Type /Pages')) continue;
    const pageFontMap = extractFontMapFromDict(obj.body, objMap, cmapCache);
    const contentIds: number[] = [];
    const singleContent = obj.body.match(/\/Contents\s+(\d+)\s+0\s+R/);
    if (singleContent) {
      contentIds.push(Number(singleContent[1]));
    } else {
      const arrayContent = obj.body.match(/\/Contents\s*\[([^\]]+)\]/);
      if (arrayContent) {
        for (const ref of arrayContent[1].matchAll(/(\d+)\s+0\s+R/g)) {
          contentIds.push(Number(ref[1]));
        }
      }
    }
    for (const cid of contentIds) {
      const cObj = objMap.get(cid);
      if (cObj?.inflated && cObj.inflated.includes('BT')) {
        extractedLines.push(...decodeContentStream(cObj.inflated, pageFontMap));
      }
    }
  }

  // 2. Also decode any Form XObjects that have their own /Resources (e.g. embedded tables)
  for (const [, obj] of objMap) {
    if (!obj.body.includes('/Subtype /Form') || !obj.inflated || !obj.inflated.includes('BT')) continue;
    const formFontMap = extractFontMapFromDict(obj.body, objMap, cmapCache);
    if (formFontMap.size > 0) {
      extractedLines.push(...decodeContentStream(obj.inflated, formFontMap));
    }
  }

  if (extractedLines.length < 5) {
    return null;
  }

  const fullText = extractedLines.join('\n');

  // 20-digit Chinese Full-Digital e-Invoice Number (全电发票号码)
  const invNoMatch = fullText.match(/\b(\d{20})\b/) || fullText.match(/发票号码[：:\s]*(\d{8,20})/);
  const invoiceNumber = invNoMatch ? invNoMatch[1] : '';

  // Date: 2026年11月24日 -> 2026-11-24
  const dateMatch = fullText.match(/(\d{4})年(\d{1,2})月(\d{1,2})日/);
  const invoiceDate = dateMatch
    ? `${dateMatch[1]}-${dateMatch[2].padStart(2, '0')}-${dateMatch[3].padStart(2, '0')}`
    : '';

  // Invoice type
  const invoiceType = fullText.includes('增值税专用发票')
    ? '电子发票（增值税专用发票）'
    : '电子发票（普通发票）';

  // Tax IDs (18-char Unified Social Credit Code)
  const taxIds = Array.from(new Set(fullText.match(/\b[0-9A-HJ-NPQRTUWXY]{18}\b/g) || []));
  const buyerTaxId = taxIds[0] || '';
  const sellerTaxId = taxIds[1] || '';

  // Buyer & Seller names: line immediately before or matching hospital/company patterns
  const buyerIdx = buyerTaxId ? extractedLines.findIndex(l => l.includes(buyerTaxId)) : -1;
  const sellerIdx = sellerTaxId ? extractedLines.findIndex(l => l.includes(sellerTaxId)) : -1;
  const buyerName =
    (buyerIdx > 0 && /[\u4e00-\u9fa5]{3,}/.test(extractedLines[buyerIdx - 1])
      ? extractedLines[buyerIdx - 1].replace(/^名称[：:\s]*/, '').trim()
      : '') || '';
  const sellerName =
    (sellerIdx > 0 && /[\u4e00-\u9fa5]{3,}/.test(extractedLines[sellerIdx - 1])
      ? extractedLines[sellerIdx - 1].replace(/^名称[：:\s]*/, '').trim()
      : '') || '';

  // Item name (*类别*名称)
  const itemLine = extractedLines.find(l => /^\*[^*]+\*.+/.test(l)) || '';

  // Tax rate (e.g. 6%, 13%, 3%, 1%)
  const rateMatch = fullText.match(/\b(\d{1,2})%/);
  const taxRate = rateMatch ? Number((Number(rateMatch[1]) / 100).toFixed(2)) : 0.06;

  // Monetary amounts (e.g. 20660.38, 1239.62, 21900.00)
  const moneyTokens = Array.from(fullText.matchAll(/(?:¥|￥)?\s*(\d+\.\d{2})\b/g))
    .map(r => Number(r[1]))
    .filter(n => Number.isFinite(n) && n > 0);

  let amountWithoutTax = 0;
  let taxAmount = 0;
  let totalAmount = 0;

  // Find exact triple (a + b = c) among extracted decimals
  const uniqueMoney = Array.from(new Set(moneyTokens)).sort((a, b) => b - a);
  outer: for (let i = 0; i < uniqueMoney.length; i++) {
    const c = uniqueMoney[i];
    for (let j = i + 1; j < uniqueMoney.length; j++) {
      const a = uniqueMoney[j];
      for (let k = j + 1; k < uniqueMoney.length; k++) {
        const b = uniqueMoney[k];
        if (Math.abs(a + b - c) <= 0.02) {
          totalAmount = c;
          amountWithoutTax = Math.max(a, b);
          taxAmount = Math.min(a, b);
          break outer;
        }
      }
    }
  }

  // Chinese currency uppercase
  const chineseAmtMatch = fullText.match(/[零壹贰叁肆伍陆柒捌玖拾佰仟万亿]+圆(?:[零壹贰叁肆伍陆柒捌玖角分整]+)/);
  const totalAmountChinese = chineseAmtMatch ? chineseAmtMatch[0] : '';

  // Remarks
  const remarkLines = extractedLines.filter(
    l =>
      l.startsWith('备注') ||
      l.includes('购买方地址') ||
      l.includes('销售方地址') ||
      l.includes('检测费用') ||
      l.includes('维修')
  );
  const explicitRemark = extractedLines.find(l => l.startsWith('备注：') || l.startsWith('备注:'));
  const remarks = explicitRemark
    ? explicitRemark.replace(/^备注[：:\s]*/, '').trim()
    : remarkLines.slice(-1)[0] || '';

  // Buyer/Seller bank & address
  const buyerAddrLine = extractedLines.find(l => l.includes('购买方地址'));
  const buyerBankLine = extractedLines.find(l => l.includes('购方开户银行'));
  const sellerAddrLine = extractedLines.find(l => l.includes('销售方地址'));
  const sellerBankLine = extractedLines.find(l => l.includes('销方开户银行'));

  // Issuer (short Chinese name after 开票人 or standalone 2-4 char name near end)
  const issuerLine = extractedLines.find(l => /^开票人[：:\s]*.+/.test(l));
  let issuer = issuerLine ? issuerLine.replace(/^开票人[：:\s]*/, '').trim() : '';
  if (!issuer) {
    const idxYuan = extractedLines.findIndex(l => l === totalAmountChinese);
    if (idxYuan >= 0) {
      const candidate = extractedLines
        .slice(idxYuan + 1, idxYuan + 6)
        .find(l => /^[\u4e00-\u9fa5]{2,4}$/.test(l) && !/^(次|套|台|项|件|个|元|圆|合计|小写|备注|开票人)$/.test(l));
      if (candidate) issuer = candidate;
    }
  }

  // Must have at least invoiceNumber AND totalAmount to consider local deterministic parse valid
  if (!invoiceNumber || totalAmount <= 0) {
    return null;
  }

  return {
    invoiceType,
    invoiceCode: '',
    invoiceNumber,
    invoiceDate,
    buyerName,
    buyerTaxId,
    buyerAddressPhone: buyerAddrLine || undefined,
    buyerBankAccount: buyerBankLine || undefined,
    sellerName,
    sellerTaxId,
    sellerAddressPhone: sellerAddrLine || undefined,
    sellerBankAccount: sellerBankLine || undefined,
    itemName: itemLine || undefined,
    unit: extractedLines.includes('次') ? '次' : undefined,
    quantity: 1,
    unitPrice: amountWithoutTax || undefined,
    amountWithoutTax,
    taxRate,
    taxAmount,
    totalAmount,
    totalAmountChinese: totalAmountChinese || undefined,
    issuer: issuer || undefined,
    remarks: remarks || undefined
  };
}
