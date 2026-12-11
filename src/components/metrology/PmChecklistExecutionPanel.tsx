import React, { useState, useEffect, useMemo, useCallback } from 'react';
import {
  ClipboardCheck,
  RefreshCw,
  Zap,
  CheckCircle2,
  Clock,
  FileText,
  X,
  Search
} from 'lucide-react';
import type { AuthUser } from '../../types';
import type {
  PmChecklistItemResult,
  PmChecklistTemplate,
  PmExecutionOrder
} from '../../types/enterpriseExtensionTypes';
import { canExecuteFieldRepairByPolicy, canManageMasterDataByPolicy } from '../../utils/rbacPolicy';

interface PmChecklistExecutionPanelProps {
  currentUser?: AuthUser | null;
  onShowToast?: (message: string) => void;
}

const CONCLUSION_LABELS: Record<NonNullable<PmExecutionOrder['conclusion']>, { label: string; color: string }> = {
  pass: { label: '全项合格放行', color: 'text-emerald-700' },
  pass_with_watch: { label: '带关注指标放行', color: 'text-amber-700' },
  fail_to_repair: { label: '异常停机转报修', color: 'text-rose-600' }
};

export const PmChecklistExecutionPanel: React.FC<PmChecklistExecutionPanelProps> = ({
  currentUser,
  onShowToast
}) => {
  const canExecute = useMemo(
    () => canExecuteFieldRepairByPolicy(currentUser) || canManageMasterDataByPolicy(currentUser),
    [currentUser]
  );

  const [templates, setTemplates] = useState<PmChecklistTemplate[]>([]);
  const [orders, setOrders] = useState<PmExecutionOrder[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [horizonDays, setHorizonDays] = useState<number>(30);
  const [generating, setGenerating] = useState<boolean>(false);
  const [statusFilter, setStatusFilter] = useState<'all' | 'pending' | 'completed'>('all');
  const [keyword, setKeyword] = useState<string>('');
  const [showTemplates, setShowTemplates] = useState<boolean>(false);

  // 执行签字弹窗
  const [activeOrder, setActiveOrder] = useState<PmExecutionOrder | null>(null);
  const [checklistDraft, setChecklistDraft] = useState<PmChecklistItemResult[]>([]);
  const [groundOhm, setGroundOhm] = useState<string>('0.06');
  const [leakageMa, setLeakageMa] = useState<string>('0.18');
  const [conclusion, setConclusion] = useState<'pass' | 'pass_with_watch' | 'fail_to_repair'>('pass');
  const [summaryNotes, setSummaryNotes] = useState<string>('');
  const [submitting, setSubmitting] = useState<boolean>(false);

  const fetchData = useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const [tRes, oRes] = await Promise.all([
        fetch('/api/enterprise/pm-templates'),
        fetch('/api/enterprise/pm-executions')
      ]);
      const [tJson, oJson] = await Promise.all([tRes.json(), oRes.json()]);
      if (!tRes.ok || !tJson?.success) throw new Error(tJson?.error || '读取标准 PM 模板失败');
      if (!oRes.ok || !oJson?.success) throw new Error(oJson?.error || '读取 PM 执行工单失败');
      setTemplates(tJson.data || []);
      setOrders(oJson.data || []);
    } catch (err: any) {
      setErrorMsg(err?.message || '加载 PM 标准化作业数据失败');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void fetchData();
  }, [fetchData]);

  const handleAutoGenerate = async () => {
    setGenerating(true);
    try {
      const res = await fetch('/api/enterprise/pm-executions/auto-generate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ horizonDays })
      });
      const json = await res.json();
      if (!res.ok || !json?.success) throw new Error(json?.error || '批量派发 PM 工单失败');
      setOrders(json.data || []);
      const cnt = Number(json.generatedCount || 0);
      onShowToast?.(
        cnt > 0
          ? `已按未来 ${horizonDays} 天到期窗口批量派发 ${cnt} 份标准 PM 质控工单`
          : `未来 ${horizonDays} 天内暂无新增待派发 PM 设备`
      );
    } catch (err: any) {
      onShowToast?.(err?.message || '批量派发 PM 工单失败');
    } finally {
      setGenerating(false);
    }
  };

  const openExecuteModal = (order: PmExecutionOrder) => {
    setActiveOrder(order);
    setChecklistDraft(order.checklistResults.map(it => ({ ...it })));
    setGroundOhm(order.electricalGroundOhm || '0.06');
    setLeakageMa(order.leakageCurrentMa || '0.18');
    setConclusion(order.conclusion || 'pass');
    setSummaryNotes(order.summaryNotes || '');
  };

  const handleCompleteOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeOrder) return;
    setSubmitting(true);
    try {
      const res = await fetch(`/api/enterprise/pm-executions/${encodeURIComponent(activeOrder.id)}/complete`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          checklistResults: checklistDraft,
          electricalGroundOhm: groundOhm.trim(),
          leakageCurrentMa: leakageMa.trim(),
          conclusion,
          summaryNotes: summaryNotes.trim()
        })
      });
      const json = await res.json();
      if (!res.ok || !json?.success) throw new Error(json?.error || '签字完工失败');
      setActiveOrder(null);
      window.dispatchEvent(new Event('medical_equipment_updated'));
      window.dispatchEvent(new Event('medtech:equipment-updated'));
      if (json.autoRepairWorkOrderId) {
        window.dispatchEvent(new Event('medtech:workorders-updated'));
        onShowToast?.(
          `检测到 PM 质控异常，已自动生成紧急维修派工单 ${json.autoRepairWorkOrderId} 并同步至调度中心`
        );
      } else {
        onShowToast?.(
          `已完成 ${activeOrder.equipmentName} 标准 PM 质控签字，下次保养日更新至 ${json.data?.nextDueDate || ''}`
        );
      }
      await fetchData();
    } catch (err: any) {
      onShowToast?.(err?.message || '提交 PM 质控报告失败');
    } finally {
      setSubmitting(false);
    }
  };

  const filteredOrders = useMemo(() => {
    const q = keyword.trim().toLowerCase();
    return orders.filter(o => {
      if (statusFilter !== 'all' && o.status !== statusFilter) return false;
      if (q) {
        const hay = `${o.orderNo} ${o.equipmentName} ${o.assetNo} ${o.department} ${o.templateName}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [orders, statusFilter, keyword]);

  const stats = useMemo(() => {
    const pending = orders.filter(o => o.status === 'pending').length;
    const completed = orders.filter(o => o.status === 'completed').length;
    const passCount = orders.filter(o => o.status === 'completed' && o.conclusion !== 'fail_to_repair').length;
    return { pending, completed, passCount };
  }, [orders]);

  return (
    <div className="p-4 space-y-4">
      {/* 顶部控制条 + 一键扫描派发 */}
      <div className="flex flex-wrap items-center justify-between gap-3 bg-slate-50 rounded-xl border border-slate-200 p-3.5">
        <div className="flex flex-wrap items-center gap-3 text-xs">
          <div className="font-semibold text-slate-900 inline-flex items-center gap-1.5">
            <ClipboardCheck className="w-4 h-4 text-blue-600" />
            <span>预防性维护 (PM) 标准化作业工单闭环</span>
          </div>
          <span className="text-slate-300">|</span>
          <span className="font-mono tabular-nums text-slate-600">
            待执行 <strong className="text-amber-700">{stats.pending}</strong> · 已完工{' '}
            <strong className="text-emerald-700">{stats.completed}</strong> · 内置国标作业模板{' '}
            <strong className="text-slate-900">{templates.length}</strong> 套
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setShowTemplates(v => !v)}
            className="px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-white hover:bg-slate-100 border border-slate-300 rounded-lg inline-flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <FileText className="w-3.5 h-3.5" />
            {showTemplates ? '收起作业模板库' : `查看标准作业模板 (${templates.length})`}
          </button>

          {canExecute && (
            <>
              <select
                value={horizonDays}
                onChange={e => setHorizonDays(Number(e.target.value))}
                className="px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg bg-white text-slate-700"
              >
                <option value={30}>扫描 30 天内到期</option>
                <option value={60}>扫描 60 天内到期</option>
                <option value={90}>扫描 90 天内到期</option>
              </select>
              <button
                type="button"
                disabled={generating}
                onClick={() => void handleAutoGenerate()}
                className="px-3 py-1.5 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg inline-flex items-center gap-1.5 disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Zap className="w-3.5 h-3.5 text-amber-300" />
                {generating ? '扫描派单中...' : '一键批量派发 PM 工单'}
              </button>
            </>
          )}
        </div>
      </div>

      {/* 可展开标准 PM 模板库 */}
      {showTemplates && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {templates.map(t => (
            <div key={t.id} className="bg-white rounded-xl border border-slate-200 p-4 space-y-2 text-xs">
              <div className="flex items-center justify-between gap-2">
                <div className="font-bold text-slate-900">{t.categoryName}</div>
                <span className="font-mono text-[11px] text-slate-500">默认周期 {t.defaultCycleDays} 天</span>
              </div>
              <div className="text-[11px] text-slate-500">
                依据规范：{t.standardRef} · 匹配关键词：{t.matchKeywords.join(' / ')}
              </div>
              <div className="border-t border-slate-100 pt-2 space-y-1">
                {t.items.map((it, idx) => (
                  <div key={it.id} className="flex items-center justify-between gap-2 text-[11px]">
                    <span className="text-slate-700">
                      {idx + 1}. [{it.section}] {it.label}
                    </span>
                    <span className="text-slate-400 shrink-0 font-mono">{it.standardSpec}</span>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      )}

      {/* 筛选条 */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <div className="inline-flex rounded-lg border border-slate-200 p-0.5 bg-slate-50">
            {(['all', 'pending', 'completed'] as const).map(st => (
              <button
                key={st}
                type="button"
                onClick={() => setStatusFilter(st)}
                className={`px-3 py-1 text-xs font-medium rounded-md cursor-pointer ${
                  statusFilter === st ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
                }`}
              >
                {st === 'all' ? `全部 (${orders.length})` : st === 'pending' ? `待执行 (${stats.pending})` : `已完工 (${stats.completed})`}
              </button>
            ))}
          </div>
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={keyword}
              onChange={e => setKeyword(e.target.value)}
              placeholder="搜索 PM 单号/设备名/科室..."
              className="pl-8 pr-3 py-1.5 text-xs border border-slate-300 rounded-lg w-56 bg-white"
            />
          </div>
        </div>
        <button
          type="button"
          onClick={() => void fetchData()}
          className="px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-white hover:bg-slate-50 border border-slate-300 rounded-lg inline-flex items-center gap-1 cursor-pointer"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          刷新
        </button>
      </div>

      {errorMsg && (
        <div className="p-3 rounded-lg bg-rose-50 border border-rose-200 text-xs text-rose-700">{errorMsg}</div>
      )}

      {/* PM 执行工单队列 */}
      <div className="bg-white rounded-xl border border-slate-200 overflow-x-auto">
        <table className="w-full text-left border-collapse text-xs">
          <thead>
            <tr className="border-b border-slate-200 bg-slate-50 text-slate-600">
              <th className="py-2.5 px-3 font-semibold">PM 工单号 / 模板</th>
              <th className="py-2.5 px-3 font-semibold">设备信息与科室</th>
              <th className="py-2.5 px-3 font-semibold">计划到期日</th>
              <th className="py-2.5 px-3 font-semibold">安规实测与质控结论</th>
              <th className="py-2.5 px-3 font-semibold">状态 / 工程师</th>
              <th className="py-2.5 px-3 font-semibold text-right">操作</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {loading && orders.length === 0 ? (
              <tr>
                <td colSpan={6} className="py-10 text-center text-slate-400">
                  正在加载标准 PM 执行队列...
                </td>
              </tr>
            ) : filteredOrders.length === 0 ? (
              <tr>
                <td colSpan={6} className="py-10 text-center text-slate-400">
                  暂无 PM 执行工单，点击上方「一键批量派发 PM 工单」自动扫描到期设备。
                </td>
              </tr>
            ) : (
              filteredOrders.map(o => (
                <tr key={o.id} className="hover:bg-slate-50/70 align-top">
                  <td className="py-3 px-3 whitespace-nowrap">
                    <div className="font-mono font-semibold text-slate-900">{o.orderNo}</div>
                    <div className="text-[11px] text-blue-700 mt-0.5">{o.templateName}</div>
                  </td>
                  <td className="py-3 px-3">
                    <div className="font-semibold text-slate-900">{o.equipmentName}</div>
                    <div className="text-[11px] text-slate-500 mt-0.5 font-mono">
                      {o.department} · 资产号 {o.assetNo} · SN {o.sn}
                    </div>
                  </td>
                  <td className="py-3 px-3 font-mono tabular-nums whitespace-nowrap">
                    <div className="font-semibold text-slate-800">{o.dueDate}</div>
                    {o.nextDueDate && (
                      <div className="text-[11px] text-emerald-700 mt-0.5">下次：{o.nextDueDate}</div>
                    )}
                  </td>
                  <td className="py-3 px-3">
                    {o.status === 'completed' ? (
                      <div>
                        <div className={`font-semibold ${o.conclusion ? CONCLUSION_LABELS[o.conclusion].color : 'text-emerald-700'}`}>
                          {o.conclusion ? CONCLUSION_LABELS[o.conclusion].label : '已完成'}
                        </div>
                        <div className="text-[11px] text-slate-500 font-mono mt-0.5">
                          接地 {o.electricalGroundOhm || '-'}Ω · 漏电流 {o.leakageCurrentMa || '-'}mA
                        </div>
                      </div>
                    ) : (
                      <span className="text-slate-400">共 {o.checklistResults.length} 项标准检查点待填报</span>
                    )}
                  </td>
                  <td className="py-3 px-3 whitespace-nowrap">
                    {o.status === 'completed' ? (
                      <div>
                        <span className="inline-flex items-center gap-1 font-semibold text-emerald-700">
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          已完工签字
                        </span>
                        <div className="text-[11px] text-slate-400 font-mono mt-0.5">
                          {o.engineerName} · {o.completedAt?.slice(0, 10)}
                        </div>
                      </div>
                    ) : (
                      <span className="inline-flex items-center gap-1 font-semibold text-amber-700">
                        <Clock className="w-3.5 h-3.5" />
                        待现场执行
                      </span>
                    )}
                  </td>
                  <td className="py-3 px-3 text-right whitespace-nowrap">
                    {o.status === 'pending' && canExecute ? (
                      <button
                        type="button"
                        onClick={() => openExecuteModal(o)}
                        className="px-2.5 py-1 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded cursor-pointer"
                      >
                        填写检项并签字完工
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => openExecuteModal(o)}
                        className="px-2.5 py-1 text-xs font-medium text-slate-700 bg-white hover:bg-slate-100 border border-slate-300 rounded cursor-pointer"
                      >
                        查看质控记录
                      </button>
                    )}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {/* PM 标准化作业清单执行/查看弹窗 */}
      {activeOrder && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-xl border border-slate-200 max-w-2xl w-full max-h-[90vh] flex flex-col">
            <div className="flex items-center justify-between px-6 py-4 border-b border-slate-100 shrink-0">
              <div>
                <h3 className="text-base font-bold text-slate-900">
                  {activeOrder.status === 'pending' ? '执行标准 PM 作业清单并签字完工' : '标准 PM 预防性维护质控报告'}
                </h3>
                <div className="text-xs text-slate-500 font-mono mt-0.5">
                  {activeOrder.orderNo} · {activeOrder.equipmentName} ({activeOrder.department}) · {activeOrder.templateName}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setActiveOrder(null)}
                className="text-slate-400 hover:text-slate-600 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleCompleteOrder} className="p-6 space-y-4 text-xs overflow-y-auto">
              {/* 逐项检查表 */}
              <div className="border border-slate-200 rounded-lg overflow-hidden">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="bg-slate-50 border-b border-slate-200 text-slate-600">
                      <th className="py-2 px-3 font-semibold">分项 / 作业内容与合格标准</th>
                      <th className="py-2 px-3 font-semibold w-28">实测值</th>
                      <th className="py-2 px-3 font-semibold w-32">判定结果</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {checklistDraft.map((item, idx) => (
                      <tr key={item.itemId}>
                        <td className="py-2.5 px-3">
                          <div className="font-medium text-slate-900">
                            <span className="text-slate-400 mr-1">[{item.section}]</span>
                            {item.label}
                          </div>
                          <div className="text-[11px] text-slate-400 mt-0.5">标准：{item.standardSpec}</div>
                        </td>
                        <td className="py-2.5 px-3">
                          <input
                            type="text"
                            disabled={activeOrder.status === 'completed'}
                            value={item.measuredValue || ''}
                            onChange={e => {
                              const next = [...checklistDraft];
                              next[idx] = { ...next[idx], measuredValue: e.target.value };
                              setChecklistDraft(next);
                            }}
                            placeholder="选填实测"
                            className="w-full px-2 py-1 border border-slate-300 rounded font-mono text-xs disabled:bg-slate-50"
                          />
                        </td>
                        <td className="py-2.5 px-3">
                          <select
                            disabled={activeOrder.status === 'completed'}
                            value={item.result}
                            onChange={e => {
                              const next = [...checklistDraft];
                              next[idx] = { ...next[idx], result: e.target.value as 'pass' | 'fail' | 'na' };
                              setChecklistDraft(next);
                            }}
                            className="w-full px-2 py-1 border border-slate-300 rounded bg-white text-xs disabled:bg-slate-50"
                          >
                            <option value="pass">合格 (Pass)</option>
                            <option value="fail">异常 (Fail)</option>
                            <option value="na">不适用 (N/A)</option>
                          </select>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {/* GB 9706.1 电气安全实测与综合结论 */}
              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block font-medium text-slate-700 mb-1">保护接地电阻 (Ω, ≤0.1)</label>
                  <input
                    type="text"
                    disabled={activeOrder.status === 'completed'}
                    value={groundOhm}
                    onChange={e => setGroundOhm(e.target.value)}
                    className="w-full p-2 border border-slate-300 rounded-lg font-mono disabled:bg-slate-50"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">对地漏电流 (mA, ≤0.5)</label>
                  <input
                    type="text"
                    disabled={activeOrder.status === 'completed'}
                    value={leakageMa}
                    onChange={e => setLeakageMa(e.target.value)}
                    className="w-full p-2 border border-slate-300 rounded-lg font-mono disabled:bg-slate-50"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">综合质控结论</label>
                  <select
                    disabled={activeOrder.status === 'completed'}
                    value={conclusion}
                    onChange={e => setConclusion(e.target.value as any)}
                    className="w-full p-2 border border-slate-300 rounded-lg bg-white disabled:bg-slate-50"
                  >
                    <option value="pass">全项合格，同意继续临床使用</option>
                    <option value="pass_with_watch">带关注指标放行，限期复测</option>
                    <option value="fail_to_repair">检测异常，立即停机转报修</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block font-medium text-slate-700 mb-1">保养摘要与配件耗材说明</label>
                <textarea
                  rows={2}
                  disabled={activeOrder.status === 'completed'}
                  value={summaryNotes}
                  onChange={e => setSummaryNotes(e.target.value)}
                  placeholder="如：清洗进气滤网、校验氧浓度传感器，安规复测正常。"
                  className="w-full p-2 border border-slate-300 rounded-lg disabled:bg-slate-50"
                />
              </div>

              <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setActiveOrder(null)}
                  className="px-3.5 py-2 text-xs font-medium text-slate-600 bg-white border border-slate-300 rounded-lg cursor-pointer"
                >
                  关闭
                </button>
                {activeOrder.status === 'pending' && canExecute && (
                  <button
                    type="submit"
                    disabled={submitting}
                    className="px-4 py-2 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg disabled:opacity-50 cursor-pointer"
                  >
                    {submitting ? '提交中...' : '工程师签字完工并刷新下次 PM 日期'}
                  </button>
                )}
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
