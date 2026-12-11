import type { MedicalEquipment } from '../../types';
import type { BadgeSizePresetId } from '../../utils/badgePrintEngine';
import type { B32LabelTemplate } from '../../utils/niimbotB32Sdk';

type B32TemplateElementItem = B32LabelTemplate['elements'][number];

export interface CustomLabelEntry {
  id: string;
  header: string;
  title: string;
  line1: string;
  line2: string;
  line3: string;
  footer: string;
  includeQr: boolean;
  qrContent: string;
}

export interface CustomLabelPreset {
  id: string;
  label: string;
  desc: string;
  draft: Omit<CustomLabelEntry, 'id'>;
}

const todayStr = () => new Date().toISOString().slice(0, 10);

export const HOSPITAL_CUSTOM_LABEL_PRESETS: CustomLabelPreset[] = [
  {
    id: 'fault_out_of_service',
    label: '故障停用待修',
    desc: '临床故障机挂牌警示，防止误用',
    draft: {
      header: '五莲县人民医院 · 设备状态警示',
      title: '故障停用 · 待维修',
      line1: '报修科室：重症医学科(ICU)',
      line2: '故障现象：屏幕异常 / 待工程师排查',
      line3: `报修日期：${todayStr()}`,
      footer: '医疗设备科 · 未经修复严禁临床使用',
      includeQr: false,
      qrContent: ''
    }
  },
  {
    id: 'spare_parts_bin',
    label: '备件库货位贴',
    desc: '配件盒、库房层架位编号与扫码核销',
    draft: {
      header: '医学工程科 · 备品配件库',
      title: 'A区-01层-01位',
      line1: '备件名称：血氧探头（成人指夹式）',
      line2: '适用机型：迈瑞 ePM / iPM 系列',
      line3: '安全库存：不少于 5 条',
      footer: '领用请登记或扫码核销',
      includeQr: true,
      qrContent: 'SPARE-BIN:A-01-01'
    }
  },
  {
    id: 'cable_port_tag',
    label: '线缆/端口标识',
    desc: '网线、电源线、核心交换机端口贴',
    draft: {
      header: '信息科 / 设备科 · 线缆标识',
      title: 'ICU-内网端口-01',
      line1: '起始端：1号楼3F弱电间 配线架A-01',
      line2: '目标端：ICU 护士站 1号主工作站',
      line3: '网段/备注：医疗内网 VLAN12',
      footer: '重要业务链路 · 请勿随意拔插',
      includeQr: false,
      qrContent: ''
    }
  },
  {
    id: 'metrology_pass',
    label: '计量准用标识',
    desc: '法定强检/周期校准合格或准用贴纸',
    draft: {
      header: '五莲县人民医院 · 计量校准标识',
      title: '准用 · 检定合格',
      line1: `检定日期：${todayStr()}`,
      line2: '有效期至：2027-12-09',
      line3: '证书编号：WL-JL-2026-001',
      footer: '计量管理岗 · 超期自动停用',
      includeQr: false,
      qrContent: ''
    }
  },
  {
    id: 'emergency_seal',
    label: '应急库完好封条',
    desc: '生命支持应急调配设备待命状态贴',
    draft: {
      header: '全院医疗设备应急调配库',
      title: '质控完好 · 24H 待命',
      line1: `检测日期：${todayStr()}`,
      line2: '检测结论：开机自检/满电/附件齐备',
      line3: '核验工程师：设备科值班组',
      footer: '紧急借调启封后请扫码登记',
      includeQr: true,
      qrContent: 'EMERGENCY-READY'
    }
  },
  {
    id: 'blank_freeform',
    label: '空白自由贴纸',
    desc: '清空全部字段，自由编排任意文字或二维码',
    draft: {
      header: '',
      title: '自定义标签标题',
      line1: '',
      line2: '',
      line3: '',
      footer: '',
      includeQr: false,
      qrContent: ''
    }
  }
];

export function createCustomLabelId(prefix = 'CUSTOM'): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`;
}

export interface SequentialBatchOptions {
  prefix: string;
  suffix: string;
  startNo: number;
  count: number;
  padDigits: number;
  header: string;
  line1Template: string;
  line2Template: string;
  line3Template: string;
  footer: string;
  includeQr: boolean;
  qrTemplate: string;
}

/**
 * 批量连号自定义标签生成器（支持 {no} 与 {code} 占位符）
 */
export function generateSequentialCustomLabels(
  opts: SequentialBatchOptions
): CustomLabelEntry[] {
  const safeCount = Math.max(1, Math.min(200, Math.floor(opts.count || 1)));
  const safeStart = Math.max(0, Math.floor(opts.startNo || 1));
  const safePad = Math.max(1, Math.min(8, Math.floor(opts.padDigits || 2)));
  const prefix = opts.prefix || '';
  const suffix = opts.suffix || '';

  const replaceTokens = (tpl: string, numStr: string, fullCode: string): string => {
    if (!tpl) return '';
    return tpl.replace(/\{no\}/gi, numStr).replace(/\{code\}/gi, fullCode);
  };

  const results: CustomLabelEntry[] = [];
  for (let i = 0; i < safeCount; i++) {
    const rawNum = safeStart + i;
    const numStr = String(rawNum).padStart(safePad, '0');
    const fullCode = `${prefix}${numStr}${suffix}`;
    const qrText = opts.includeQr
      ? replaceTokens(opts.qrTemplate || '{code}', numStr, fullCode)
      : '';
    results.push({
      id: createCustomLabelId('SEQ'),
      header: replaceTokens(opts.header, numStr, fullCode),
      title: fullCode,
      line1: replaceTokens(opts.line1Template, numStr, fullCode),
      line2: replaceTokens(opts.line2Template, numStr, fullCode),
      line3: replaceTokens(opts.line3Template, numStr, fullCode),
      footer: replaceTokens(opts.footer, numStr, fullCode),
      includeQr: opts.includeQr,
      qrContent: qrText
    });
  }
  return results;
}

/**
 * 解析 Excel 多列粘贴或逐行自由文本为自定义标签列表
 * 列顺序：主标题 [, 明细行1] [, 明细行2] [, 明细行3] [, 二维码内容]
 */
export function parseFreeformPasteLines(
  rawText: string,
  defaults: { header?: string; footer?: string; includeQr?: boolean }
): CustomLabelEntry[] {
  const lines = String(rawText || '')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  const items: CustomLabelEntry[] = [];
  for (const line of lines) {
    const parts = line.includes('\t')
      ? line.split('\t').map((s) => s.trim())
      : line.split(/[,，;；]/).map((s) => s.trim());

    const title = parts[0] || '';
    if (!title) continue;
    // 跳过常见表头
    if (/^(标题|主标题|名称|标签名称|title|name)$/i.test(title)) continue;

    const line1 = parts[1] || '';
    const line2 = parts[2] || '';
    const line3 = parts[3] || '';
    const explicitQr = parts[4] || '';
    const includeQr = Boolean(explicitQr) || Boolean(defaults.includeQr);

    items.push({
      id: createCustomLabelId('PASTE'),
      header: (defaults.header || '').trim(),
      title,
      line1,
      line2,
      line3,
      footer: (defaults.footer || '').trim(),
      includeQr,
      qrContent: explicitQr || (includeQr ? title : '')
    });
  }
  return items;
}

/**
 * 将自由自定义标签项适配为统一打印引擎可读对象（透传 custom* 变量并兼容标准模板字段）
 */
export function adaptCustomLabelToPrintableEquipment(
  entry: CustomLabelEntry
): MedicalEquipment {
  const mapped: MedicalEquipment & Record<string, unknown> = {
    id: entry.id,
    name: entry.title || '自定义标签',
    model: entry.line1 || '-',
    sn: entry.line2 || '-',
    department: entry.line3 || entry.header || '-',
    registrationNo: entry.footer || '-',
    assetNo: entry.title || entry.id,
    category: entry.header || '自定义标签',
    categoryNo: '99',
    manager: '',
    status: '正常运行',
    purchaseDate: '',
    enableDate: '',
    purchasePrice: 0,
    manufacturer: entry.header || '',
    supplier: '',
    warrantyUntil: '',
    lastMaintenanceDate: '',
    nextMaintenanceDate: '',
    location: entry.line1 || '',
    repairCount: 0,
    repairRecords: [],
    statusLogs: [],
    // 自由自定义专属字段（供自适应自由排版模板与自定义模板 {{custom*}} 占位符读取）
    customHeader: entry.header || '',
    customTitle: entry.title || '',
    customLine1: entry.line1 || '',
    customLine2: entry.line2 || '',
    customLine3: entry.line3 || '',
    customFooter: entry.footer || '',
    customQrPayload: entry.includeQr ? (entry.qrContent || entry.title || entry.id) : ''
  };
  return mapped;
}

/**
 * 为自由自定义标签实时生成自适应 B32 / 驱动 / A4 矢量排版模板：
 * - 自动适配当前纸张宽高（60×40、50×30、50×25、70×40 等）
 * - 仅显示用户实际填写的字段，绝不出现无关的“产品型号/注册证号”占位字样
 * - 关闭二维码时文字自动扩展占满整幅宽度
 */
export function buildAdaptiveCustomB32Template(params: {
  sizePreset: BadgeSizePresetId;
  widthMm: number;
  heightMm: number;
  paperColor?: 'white' | 'yellow';
  sample: CustomLabelEntry;
}): B32LabelTemplate {
  const widthMm = Math.max(20, Number(params.widthMm) || 60);
  const heightMm = Math.max(15, Number(params.heightMm) || 40);
  const sample = params.sample;
  const padX = Math.max(1.8, Math.min(3, widthMm * 0.04));
  const padY = Math.max(1.5, Math.min(2.6, heightMm * 0.05));
  const innerW = widthMm - padX * 2;
  const hasHeader = Boolean(sample.header.trim());
  const hasFooter = Boolean(sample.footer.trim());
  const activeLines: Array<{ id: string; label: string; key: string }> = [];
  if (sample.line1.trim()) activeLines.push({ id: 'custom_line1', label: '明细行 1', key: 'customLine1' });
  if (sample.line2.trim()) activeLines.push({ id: 'custom_line2', label: '明细行 2', key: 'customLine2' });
  if (sample.line3.trim()) activeLines.push({ id: 'custom_line3', label: '明细行 3', key: 'customLine3' });

  const hasQr = Boolean(sample.includeQr && (sample.qrContent.trim() || sample.title.trim()));
  const qrSize = hasQr
    ? Math.max(10, Math.min(heightMm * 0.44, widthMm * 0.28, 18))
    : 0;

  const elements: B32TemplateElementItem[] = [
    {
      id: 'outer_frame',
      label: '外框边框',
      type: 'graph',
      visible: true,
      x: Number((padX * 0.5).toFixed(1)),
      y: Number((padY * 0.5).toFixed(1)),
      width: Number((widthMm - padX).toFixed(1)),
      height: Number((heightMm - padY).toFixed(1)),
      rotate: 0,
      lineWidth: 0.3,
      lineType: 1,
      graphType: 3
    }
  ];

  let cursorY = padY + 0.4;
  const headerH = hasHeader ? Math.max(4.0, Math.min(5.8, heightMm * 0.145)) : 0;
  const footerH = hasFooter ? Math.max(3.6, Math.min(5.0, heightMm * 0.125)) : 0;

  if (hasHeader) {
    elements.push({
      id: 'custom_header',
      label: '抬头文字',
      type: 'text',
      visible: true,
      x: Number(padX.toFixed(1)),
      y: Number(cursorY.toFixed(1)),
      width: Number(innerW.toFixed(1)),
      height: Number(headerH.toFixed(1)),
      rotate: 0,
      textTemplate: '{{customHeader}}',
      fontSize: Number(Math.max(2.1, Math.min(2.9, heightMm * 0.068)).toFixed(2)),
      bold: true,
      alignH: 1,
      alignV: 1
    });
    cursorY += headerH + 0.5;
    elements.push({
      id: 'custom_header_line',
      label: '抬头分隔线',
      type: 'line',
      visible: true,
      x: Number(padX.toFixed(1)),
      y: Number(cursorY.toFixed(1)),
      width: Number(innerW.toFixed(1)),
      height: 0.3,
      rotate: 0,
      lineType: 1
    });
    cursorY += 0.9;
  }

  const bodyBottom = heightMm - padY - (hasFooter ? footerH + 1.0 : 0.4);
  const bodyHeight = Math.max(8, bodyBottom - cursorY);
  const textAreaW = hasQr ? Math.max(16, innerW - qrSize - 1.8) : innerW;

  // 主标题（有明细行时居上，只有主标题时上下居中放大）
  const onlyTitle = activeLines.length === 0;
  const titleH = onlyTitle
    ? bodyHeight
    : Math.max(5.2, Math.min(bodyHeight * 0.38, heightMm * 0.22));
  const titleFontSize = onlyTitle
    ? Math.max(3.2, Math.min(5.2, heightMm * 0.13))
    : Math.max(2.8, Math.min(4.2, heightMm * 0.1));

  elements.push({
    id: 'custom_title',
    label: '主标题',
    type: 'text',
    visible: true,
    x: Number(padX.toFixed(1)),
    y: Number(cursorY.toFixed(1)),
    width: Number(textAreaW.toFixed(1)),
    height: Number(titleH.toFixed(1)),
    rotate: 0,
    textTemplate: '{{customTitle}}',
    fontSize: Number(titleFontSize.toFixed(2)),
    bold: true,
    alignH: hasQr ? 0 : 1,
    alignV: 1
  });

  if (activeLines.length > 0) {
    const linesTop = cursorY + titleH + 0.6;
    const availH = Math.max(4, bodyBottom - linesTop);
    const eachH = availH / activeLines.length;
    const lineFontSize = Math.max(2.0, Math.min(2.75, eachH * 0.56));

    activeLines.forEach((ln, idx) => {
      elements.push({
        id: ln.id,
        label: ln.label,
        type: 'text',
        visible: true,
        x: Number(padX.toFixed(1)),
        y: Number((linesTop + idx * eachH).toFixed(1)),
        width: Number(textAreaW.toFixed(1)),
        height: Number(Math.max(3.0, eachH).toFixed(1)),
        rotate: 0,
        textTemplate: `{{${ln.key}}}`,
        fontSize: Number(lineFontSize.toFixed(2)),
        bold: false,
        alignH: hasQr ? 0 : 0,
        alignV: 1
      });
    });
  }

  if (hasQr) {
    const qrX = widthMm - padX - qrSize;
    const qrY = cursorY + Math.max(0, (bodyHeight - qrSize) / 2);
    elements.push({
      id: 'qr_code',
      label: '自定义二维码',
      type: 'qrCode',
      visible: true,
      x: Number(qrX.toFixed(1)),
      y: Number(qrY.toFixed(1)),
      width: Number(qrSize.toFixed(1)),
      height: Number(qrSize.toFixed(1)),
      rotate: 0
    });
  }

  if (hasFooter) {
    const footerLineY = heightMm - padY - footerH - 0.6;
    elements.push({
      id: 'custom_footer_line',
      label: '底部分隔线',
      type: 'line',
      visible: true,
      x: Number(padX.toFixed(1)),
      y: Number(footerLineY.toFixed(1)),
      width: Number(innerW.toFixed(1)),
      height: 0.25,
      rotate: 0,
      lineType: 2
    });
    elements.push({
      id: 'custom_footer',
      label: '底部说明',
      type: 'text',
      visible: true,
      x: Number(padX.toFixed(1)),
      y: Number((footerLineY + 0.5).toFixed(1)),
      width: Number(innerW.toFixed(1)),
      height: Number(footerH.toFixed(1)),
      rotate: 0,
      textTemplate: '{{customFooter}}',
      fontSize: Number(Math.max(1.85, Math.min(2.35, heightMm * 0.056)).toFixed(2)),
      bold: false,
      alignH: 1,
      alignV: 1
    });
  }

  return {
    sizePreset: params.sizePreset,
    widthMm,
    heightMm,
    paperColor: params.paperColor || 'white',
    elements
  };
}
