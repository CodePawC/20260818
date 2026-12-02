import React, { useRef } from 'react';
import { X, Printer } from 'lucide-react';
import { TerminalAssetRecord, TerminalCirculationLog } from '../../types';

interface TerminalVoucherPrintModalProps {
  isOpen: boolean;
  onClose: () => void;
  log: TerminalCirculationLog | null;
  terminals: TerminalAssetRecord[];
}

function escapeHtml(val?: string | null): string {
  return String(val ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function getActionMeta(action: TerminalCirculationLog['action']) {
  switch (action) {
    case 'transfer':
      return {
        docTitle: '计算机与手持终端调拨流转交接单',
        badge: '永久调拨',
        leftLabel: '调出科室',
        rightLabel: '调入科室',
        signA: '调出/经办人签字',
        signB: '调入接收人签字'
      };
    case 'borrow':
      return {
        docTitle: '计算机与手持终端临时借用单',
        badge: '临时借用',
        leftLabel: '原归属科室',
        rightLabel: '借用科室',
        signA: '借出经办人签字',
        signB: '借用领用人签字'
      };
    case 'return':
      return {
        docTitle: '计算机与手持终端借用归还验收单',
        badge: '归还验收',
        leftLabel: '归还科室',
        rightLabel: '入库/归属科室',
        signA: '归还移交人签字',
        signB: '信息/医工验收人签字'
      };
    case 'fault_replace':
      return {
        docTitle: '计算机与手持终端故障备机顶替记录单',
        badge: '故障顶替',
        leftLabel: '原科室',
        rightLabel: '目标科室',
        signA: '经办人签字',
        signB: '科室确认人签字'
      };
    default:
      return {
        docTitle: '计算机与手持终端流转交接单',
        badge: '流转记录',
        leftLabel: '原科室',
        rightLabel: '目标科室',
        signA: '经办人签字',
        signB: '接收人签字'
      };
  }
}

export const TerminalVoucherPrintModal: React.FC<TerminalVoucherPrintModalProps> = ({
  isOpen,
  onClose,
  log,
  terminals
}) => {
  const iframeRef = useRef<HTMLIFrameElement | null>(null);

  if (!isOpen || !log) return null;

  const meta = getActionMeta(log.action);

  const handlePrint = () => {
    const iframe = iframeRef.current;
    if (!iframe) return;
    const doc = iframe.contentDocument || iframe.contentWindow?.document;
    if (!doc) return;

    const rowsHtml = terminals
      .map(
        (t, idx) => `
          <tr>
            <td class="mono center">${idx + 1}</td>
            <td>${escapeHtml(t.name)}</td>
            <td>${escapeHtml(t.model || '-')}</td>
            <td class="mono">${escapeHtml(t.sn || '-')}</td>
            <td class="mono">${escapeHtml(t.serialFlowNo || t.id)}</td>
            <td class="mono">${escapeHtml(t.codeId || '未绑码')}</td>
          </tr>
        `
      )
      .join('');

    const html = `<!DOCTYPE html>
<html lang="zh-CN">
<head>
  <meta charset="UTF-8" />
  <title>${escapeHtml(meta.docTitle)} - ${escapeHtml(log.voucherNo)}</title>
  <style>
    @page { size: A4 portrait; margin: 16mm; }
    body { font-family: "Microsoft YaHei", "PingFang SC", sans-serif; color: #0f172a; font-size: 12px; line-height: 1.55; margin: 0; }
    .header { text-align: center; border-bottom: 2px solid #0f172a; padding-bottom: 10px; margin-bottom: 14px; }
    .hospital { font-size: 13px; color: #334155; letter-spacing: 1px; }
    .title { font-size: 19px; font-weight: 700; margin-top: 4px; }
    .meta-bar { display: flex; justify-content: space-between; font-size: 11px; color: #475569; margin-bottom: 12px; }
    .mono { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; }
    .center { text-align: center; }
    table { width: 100%; border-collapse: collapse; margin-bottom: 14px; }
    th, td { border: 1px solid #cbd5e1; padding: 6px 8px; text-align: left; vertical-align: top; }
    th { background: #f8fafc; font-weight: 600; color: #334155; width: 16%; }
    .asset-table th { width: auto; font-size: 11px; }
    .sign-grid { display: grid; grid-template-columns: repeat(3, 1fr); gap: 16px; margin-top: 28px; }
    .sign-box { border-top: 1px solid #94a3b8; padding-top: 8px; font-size: 11px; color: #334155; }
    .sign-line { height: 28px; }
    .footer-note { margin-top: 18px; font-size: 10px; color: #64748b; display: flex; justify-content: space-between; }
  </style>
</head>
<body>
  <div class="header">
    <div class="hospital">五莲县人民医院 · 医学工程与信息终端资产管理</div>
    <div class="title">${escapeHtml(meta.docTitle)}</div>
  </div>

  <div class="meta-bar">
    <span>交接单号：<strong class="mono">${escapeHtml(log.voucherNo)}</strong></span>
    <span>业务类型：${escapeHtml(meta.badge)}</span>
    <span>办理时间：<span class="mono">${escapeHtml(log.timestamp)}</span></span>
  </div>

  <table>
    <tbody>
      <tr>
        <th>${escapeHtml(meta.leftLabel)}</th>
        <td>${escapeHtml(log.fromDepartment || '-')}</td>
        <th>${escapeHtml(meta.rightLabel)}</th>
        <td>${escapeHtml(log.toDepartment || '-')}</td>
      </tr>
      <tr>
        <th>原所在位置</th>
        <td>${escapeHtml(log.fromLocation || '-')}</td>
        <th>现所在位置</th>
        <td>${escapeHtml(log.toLocation || '-')}</td>
      </tr>
      ${
        log.borrowerName || log.toCustodian
          ? `<tr>
        <th>${log.action === 'transfer' ? '接收/责任人' : '借用/移交人'}</th>
        <td>${escapeHtml(log.borrowerName || log.toCustodian || '-')}</td>
        <th>联系电话</th>
        <td class="mono">${escapeHtml(log.borrowerPhone || '-')}</td>
      </tr>`
          : ''
      }
      ${
        log.expectedReturnDate || log.actualReturnDate || log.returnCondition
          ? `<tr>
        <th>预计归还日期</th>
        <td class="mono">${escapeHtml(log.expectedReturnDate || '-')}</td>
        <th>${log.actualReturnDate ? '实际归还 / 验收' : '流转经办人'}</th>
        <td>${
          log.actualReturnDate
            ? `<span class="mono">${escapeHtml(log.actualReturnDate)}</span> / ${escapeHtml(log.returnCondition || '完好齐全')}`
            : escapeHtml(log.operatorName || '-')
        }</td>
      </tr>`
          : ''
      }
      <tr>
        <th>流转事由</th>
        <td colspan="3">${escapeHtml(log.reason || '-')}</td>
      </tr>
      ${
        log.accessories && log.accessories.length > 0
          ? `<tr>
        <th>随行配件清单</th>
        <td colspan="3">${escapeHtml(log.accessories.join('、'))}</td>
      </tr>`
          : ''
      }
      ${
        log.notes
          ? `<tr>
        <th>备注说明</th>
        <td colspan="3">${escapeHtml(log.notes)}</td>
      </tr>`
          : ''
      }
    </tbody>
  </table>

  <table class="asset-table">
    <thead>
      <tr>
        <th class="center" style="width: 36px;">序号</th>
        <th>终端名称</th>
        <th>产品型号</th>
        <th>SN 序列号</th>
        <th>院内流水号</th>
        <th>草料活码 ID</th>
      </tr>
    </thead>
    <tbody>
      ${rowsHtml}
    </tbody>
  </table>

  <div class="sign-grid">
    <div class="sign-box">
      <div>${escapeHtml(meta.signA)}：</div>
      <div class="sign-line"></div>
      <div>日期：____年__月__日</div>
    </div>
    <div class="sign-box">
      <div>${escapeHtml(meta.signB)}：</div>
      <div class="sign-line"></div>
      <div>日期：____年__月__日</div>
    </div>
    <div class="sign-box">
      <div>科室负责人 / 信息科复核：</div>
      <div class="sign-line"></div>
      <div>日期：____年__月__日</div>
    </div>
  </div>

  <div class="footer-note">
    <span>草料云端活码同步：${escapeHtml(log.caoliaoSynced ? '已同步刷新云端位置/科室' : log.caoliaoSyncNote || '仅本地留档')}</span>
    <span>本单据一式两份，信息/医工科与使用科室各执一份存档</span>
  </div>
</body>
</html>`;

    doc.open();
    doc.write(html);
    doc.close();
    setTimeout(() => {
      iframe.contentWindow?.focus();
      iframe.contentWindow?.print();
    }, 150);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-[1px]">
      <div className="bg-white border border-slate-200 rounded-xl w-full max-w-3xl max-h-[90vh] flex flex-col shadow-xl overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between gap-3">
          <div>
            <h3 className="text-base font-bold text-slate-900">{meta.docTitle}</h3>
            <p className="text-xs text-slate-500 mt-0.5 font-mono tabular-nums">
              单号 {log.voucherNo} · {log.timestamp}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded-lg"
            aria-label="关闭打印预览"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* 纸面预览区 */}
        <div className="flex-1 overflow-y-auto p-6 bg-slate-50">
          <div className="bg-white border border-slate-200 rounded-lg p-6 space-y-4 text-xs text-slate-800">
            <div className="text-center border-b-2 border-slate-900 pb-3">
              <div className="text-[11px] text-slate-500 tracking-wide">
                五莲县人民医院 · 医学工程与信息终端资产管理
              </div>
              <div className="text-lg font-bold text-slate-900 mt-1">{meta.docTitle}</div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-600">
              <span>
                交接单号：<strong className="font-mono text-slate-900">{log.voucherNo}</strong>
              </span>
              <span>业务类型：{meta.badge}</span>
              <span className="font-mono tabular-nums">办理时间：{log.timestamp}</span>
            </div>

            <div className="grid grid-cols-2 border border-slate-200 divide-x divide-y divide-slate-200">
              <div className="px-3 py-2">
                <span className="text-slate-500">{meta.leftLabel}：</span>
                <span className="font-medium text-slate-900">{log.fromDepartment || '-'}</span>
              </div>
              <div className="px-3 py-2">
                <span className="text-slate-500">{meta.rightLabel}：</span>
                <span className="font-medium text-slate-900">{log.toDepartment || '-'}</span>
              </div>
              <div className="px-3 py-2">
                <span className="text-slate-500">原位置：</span>
                <span>{log.fromLocation || '-'}</span>
              </div>
              <div className="px-3 py-2">
                <span className="text-slate-500">现位置：</span>
                <span>{log.toLocation || '-'}</span>
              </div>
              {(log.borrowerName || log.toCustodian) && (
                <>
                  <div className="px-3 py-2">
                    <span className="text-slate-500">
                      {log.action === 'transfer' ? '接收人：' : '借用/移交人：'}
                    </span>
                    <span className="font-medium text-slate-900">
                      {log.borrowerName || log.toCustodian}
                    </span>
                  </div>
                  <div className="px-3 py-2">
                    <span className="text-slate-500">联系电话：</span>
                    <span className="font-mono tabular-nums">{log.borrowerPhone || '-'}</span>
                  </div>
                </>
              )}
              {(log.expectedReturnDate || log.actualReturnDate) && (
                <>
                  <div className="px-3 py-2">
                    <span className="text-slate-500">预计归还日期：</span>
                    <span className="font-mono tabular-nums">{log.expectedReturnDate || '-'}</span>
                  </div>
                  <div className="px-3 py-2">
                    <span className="text-slate-500">
                      {log.actualReturnDate ? '实际归还 / 验收：' : '经办人：'}
                    </span>
                    <span>
                      {log.actualReturnDate
                        ? `${log.actualReturnDate} · ${log.returnCondition || '完好齐全'}`
                        : log.operatorName}
                    </span>
                  </div>
                </>
              )}
              <div className="px-3 py-2 col-span-2">
                <span className="text-slate-500">流转事由：</span>
                <span>{log.reason || '-'}</span>
              </div>
              {log.accessories && log.accessories.length > 0 && (
                <div className="px-3 py-2 col-span-2">
                  <span className="text-slate-500">随行配件：</span>
                  <span>{log.accessories.join('、')}</span>
                </div>
              )}
              {log.notes && (
                <div className="px-3 py-2 col-span-2">
                  <span className="text-slate-500">备注说明：</span>
                  <span>{log.notes}</span>
                </div>
              )}
            </div>

            {/* 资产清单表 */}
            <div className="overflow-x-auto border border-slate-200 rounded">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-[11px] text-slate-600">
                    <th className="py-2 px-2.5 text-center w-10">序</th>
                    <th className="py-2 px-2.5">终端名称</th>
                    <th className="py-2 px-2.5">型号</th>
                    <th className="py-2 px-2.5">SN 序列号</th>
                    <th className="py-2 px-2.5">流水号</th>
                    <th className="py-2 px-2.5">草料活码 ID</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {terminals.map((t, idx) => (
                    <tr key={t.id}>
                      <td className="py-2 px-2.5 text-center font-mono text-slate-500">{idx + 1}</td>
                      <td className="py-2 px-2.5 font-medium text-slate-900">{t.name}</td>
                      <td className="py-2 px-2.5 text-slate-600">{t.model || '-'}</td>
                      <td className="py-2 px-2.5 font-mono tabular-nums">{t.sn || '-'}</td>
                      <td className="py-2 px-2.5 font-mono tabular-nums">{t.serialFlowNo || t.id}</td>
                      <td className="py-2 px-2.5 font-mono tabular-nums text-slate-600">
                        {t.codeId || '未绑码'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* 签字栏 */}
            <div className="grid grid-cols-3 gap-4 pt-6 text-[11px] text-slate-600">
              <div className="border-t border-slate-300 pt-2">
                <div>{meta.signA}：</div>
                <div className="h-6" />
                <div>日期：____年__月__日</div>
              </div>
              <div className="border-t border-slate-300 pt-2">
                <div>{meta.signB}：</div>
                <div className="h-6" />
                <div>日期：____年__月__日</div>
              </div>
              <div className="border-t border-slate-300 pt-2">
                <div>科室负责人 / 信息科复核：</div>
                <div className="h-6" />
                <div>日期：____年__月__日</div>
              </div>
            </div>
          </div>
        </div>

        <iframe
          ref={iframeRef}
          title="终端交接单打印视图"
          className="hidden"
        />

        <div className="px-6 py-4 border-t border-slate-200 bg-slate-50 flex items-center justify-end gap-2.5">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-100 whitespace-nowrap"
          >
            关闭
          </button>
          <button
            type="button"
            onClick={handlePrint}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 whitespace-nowrap"
          >
            <Printer className="w-3.5 h-3.5" />
            打印 A4 交接单
          </button>
        </div>
      </div>
    </div>
  );
};
