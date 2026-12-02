import React, { useEffect, useState } from 'react';
import {
  Save,
  Play,
  RefreshCw,
  CheckCircle2,
  AlertTriangle,
  Database,
  Layers,
  Plus,
  Trash2
} from 'lucide-react';
import {
  CaoliaoFieldMappingItem,
  CaoliaoScenarioRouteConfig,
  CaoliaoWritebackChannel,
  CaoliaoWritebackScenario
} from '../types/caoliaoBidirectionalTypes';
import {
  SCENARIO_META,
  WRITEBACK_CHANNEL_LABEL,
  fetchCaoliaoTemplateSchema,
  runScenarioWritebackTest,
  saveBidirectionalConfig
} from '../utils/caoliaoWritebackClient';
import {
  bootstrapCaoliaoDispatchForm,
  fetchCaoliaoFormFields,
  fetchCaoliaoRemoteForms
} from '../utils/caoliaoMemberClient';
import type { CaoliaoRemoteFormSummary } from '../types/caoliaoMemberTypes';

interface CaoliaoScenarioRoutingPanelProps {
  scenarioRoutes: CaoliaoScenarioRouteConfig[];
  scenarioStats?: Record<CaoliaoWritebackScenario, { total: number; succeeded: number; failed: number }>;
  onSaved?: (nextRoutes: CaoliaoScenarioRouteConfig[]) => void;
  onShowToast?: (type: 'success' | 'error', text: string) => void;
}

const ORDERED_SCENARIOS: CaoliaoWritebackScenario[] = [
  'approval',
  'work_order',
  'equipment_ledger',
  'inspection_pm',
  'loan_scrap'
];

export const CaoliaoScenarioRoutingPanel: React.FC<CaoliaoScenarioRoutingPanelProps> = ({
  scenarioRoutes,
  scenarioStats,
  onSaved,
  onShowToast
}) => {
  const [draftRoutes, setDraftRoutes] = useState<CaoliaoScenarioRouteConfig[]>(scenarioRoutes);
  const [selectedKey, setSelectedKey] = useState<CaoliaoWritebackScenario>('approval');
  const [isSaving, setIsSaving] = useState(false);
  const [isTesting, setIsTesting] = useState(false);
  const [isLoadingSchema, setIsLoadingSchema] = useState(false);
  const [schemaFields, setSchemaFields] = useState<{ id: string; name: string; type?: string }[]>([]);
  const [schemaNote, setSchemaNote] = useState<string | null>(null);
  const [hasUnsavedChanges, setHasUnsavedChanges] = useState(false);
  const [remoteForms, setRemoteForms] = useState<CaoliaoRemoteFormSummary[]>([]);
  const [isLoadingForms, setIsLoadingForms] = useState(false);
  const [isBootstrappingDispatchForm, setIsBootstrappingDispatchForm] = useState(false);

  useEffect(() => {
    setDraftRoutes(scenarioRoutes);
    setHasUnsavedChanges(false);
  }, [scenarioRoutes]);

  const currentRoute =
    draftRoutes.find((r) => r.scenarioKey === selectedKey) || draftRoutes[0];

  const updateCurrentRoute = (updater: (route: CaoliaoScenarioRouteConfig) => CaoliaoScenarioRouteConfig) => {
    setDraftRoutes((prev) =>
      prev.map((item) => (item.scenarioKey === selectedKey ? updater(item) : item))
    );
    setHasUnsavedChanges(true);
  };

  const updateMapping = (index: number, patch: Partial<CaoliaoFieldMappingItem>) => {
    updateCurrentRoute((route) => ({
      ...route,
      fieldMappings: route.fieldMappings.map((m, i) => (i === index ? { ...m, ...patch } : m))
    }));
  };

  const addCustomMapping = () => {
    updateCurrentRoute((route) => ({
      ...route,
      fieldMappings: [
        ...route.fieldMappings,
        {
          sourceField: 'customNote',
          sourceLabel: '自定义附加字段',
          targetFieldId: `field_custom_${route.fieldMappings.length + 1}`,
          targetFieldName: '附加备注',
          fieldType: 'text',
          enabled: true
        }
      ]
    }));
  };

  const removeMapping = (index: number) => {
    updateCurrentRoute((route) => ({
      ...route,
      fieldMappings: route.fieldMappings.filter((_, i) => i !== index)
    }));
  };

  const handleSaveAll = async () => {
    setIsSaving(true);
    try {
      const result = await saveBidirectionalConfig({ scenarioRoutes: draftRoutes });
      setDraftRoutes(result.scenarioRoutes);
      setHasUnsavedChanges(false);
      onSaved?.(result.scenarioRoutes);
      onShowToast?.('success', result.message || '五大场景写回路由与字段映射已保存');
    } catch (err: any) {
      onShowToast?.('error', err?.message || '保存场景路由失败');
    } finally {
      setIsSaving(false);
    }
  };

  const handleTestScenario = async (mode: 'dry_run' | 'live') => {
    if (!currentRoute) return;
    setIsTesting(true);
    try {
      if (hasUnsavedChanges) {
        await saveBidirectionalConfig({ scenarioRoutes: draftRoutes });
        setHasUnsavedChanges(false);
      }
      const res = await runScenarioWritebackTest({
        scenario: currentRoute.scenarioKey,
        forceMode: mode
      });
      onShowToast?.('success', res.message || `场景「${currentRoute.shortTitle}」验证已执行`);
    } catch (err: any) {
      onShowToast?.('error', err?.message || '场景写回测试失败');
    } finally {
      setIsTesting(false);
    }
  };

  const handleProbeTemplateSchema = async () => {
    const tplId = currentRoute?.targetTemplateId?.trim() || '131886095';
    setIsLoadingSchema(true);
    setSchemaNote(null);
    try {
      const data = await fetchCaoliaoTemplateSchema(tplId);
      const rawFields = Array.isArray(data?.fields)
        ? data.fields
        : Array.isArray(data?.schema?.fields)
          ? data.schema.fields
          : [];
      const normalized = rawFields
        .map((f: any) => ({
          id: String(f.field_id ?? f.id ?? f.key ?? ''),
          name: String(f.name ?? f.title ?? f.label ?? '未命名字段'),
          type: String(f.type ?? f.field_type ?? '')
        }))
        .filter((f: any) => f.id);
      setSchemaFields(normalized);
      setSchemaNote(
        normalized.length > 0
          ? `已从草料模板 ${tplId} 读取到 ${normalized.length} 个可写字段 ID`
          : `模板 ${tplId} 已连通，未返回额外动态字段（可手动填写草料表单字段 ID）`
      );
    } catch (err: any) {
      setSchemaFields([]);
      setSchemaNote(err?.message || '未配置草料 API Key 或模板暂不可访问，请先在同步设置中核验密钥');
    } finally {
      setIsLoadingSchema(false);
    }
  };

  const handleLoadRemoteForms = async () => {
    setIsLoadingForms(true);
    try {
      const list = await fetchCaoliaoRemoteForms();
      setRemoteForms(list);
      onShowToast?.('success', `已拉取草料账号下 ${list.length} 张可用表单，可直接点选绑定 tpl_id`);
    } catch (err: any) {
      onShowToast?.('error', err?.message || '拉取草料表单列表失败');
    } finally {
      setIsLoadingForms(false);
    }
  };

  const handleProbeFormFields = async (tplIdInput?: string) => {
    const tid = (tplIdInput ?? currentRoute?.targetTplId ?? '').trim();
    if (!/^\d{2,20}$/.test(tid)) {
      onShowToast?.('error', '请先选择或填写数字格式的草料表单 tpl_id');
      return;
    }
    setIsLoadingSchema(true);
    setSchemaNote(null);
    try {
      const res = await fetchCaoliaoFormFields(tid);
      const normalized = (res.fields || []).map((f) => ({
        id: f.fieldId,
        name: f.name,
        type: f.fieldType
      }));
      setSchemaFields(normalized);
      setSchemaNote(
        normalized.length > 0
          ? `已从草料表单「${res.name}」(${tid}) 读取到 ${normalized.length} 个组件 field_id，可直接复制到下方映射表`
          : `表单 ${tid} 已连通，暂未返回字段组件`
      );
    } catch (err: any) {
      setSchemaFields([]);
      setSchemaNote(err?.message || '拉取表单字段失败，请确认 API Key 有效且对该表单有权限');
    } finally {
      setIsLoadingSchema(false);
    }
  };

  if (!currentRoute) return null;

  return (
    <div className="space-y-4">
      {/* 顶部保存与状态栏 */}
      <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl">
        <div className="min-w-0">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            五大业务场景写回路由与字段映射配置
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            主库数据变更后，按场景路由至草料动态记录表单（record/addRecord）或设备子码属性（qrcodeChildren/edit），并自动执行等保隐私脱敏。
          </p>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          {hasUnsavedChanges && (
            <span className="text-xs text-amber-700 dark:text-amber-400 font-medium">
              有未保存更改
            </span>
          )}
          <button
            type="button"
            onClick={handleSaveAll}
            disabled={isSaving}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white text-xs font-semibold transition-colors"
          >
            <Save className="w-3.5 h-3.5" />
            {isSaving ? '保存中...' : '保存全部路由策略'}
          </button>
        </div>
      </div>

      {/* 左右分栏：左侧场景清单 + 右侧详情配置 */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
        {/* 左侧场景列表 */}
        <div className="lg:col-span-4 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden divide-y divide-slate-100 dark:divide-slate-800">
          {ORDERED_SCENARIOS.map((key) => {
            const route = draftRoutes.find((r) => r.scenarioKey === key);
            if (!route) return null;
            const stat = scenarioStats?.[key] || { total: 0, succeeded: 0, failed: 0 };
            const isSelected = selectedKey === key;
            return (
              <button
                key={key}
                type="button"
                onClick={() => {
                  setSelectedKey(key);
                  setSchemaFields([]);
                  setSchemaNote(null);
                }}
                className={`w-full text-left px-4 py-3.5 transition-colors ${
                  isSelected
                    ? 'bg-blue-50/70 dark:bg-blue-950/30'
                    : 'hover:bg-slate-50 dark:hover:bg-slate-800/50'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span
                    className={`text-sm font-semibold ${
                      isSelected ? 'text-blue-700 dark:text-blue-300' : 'text-slate-900 dark:text-slate-100'
                    }`}
                  >
                    {route.shortTitle}
                  </span>
                  <span
                    className={`text-xs font-medium ${
                      route.enabled
                        ? 'text-emerald-700 dark:text-emerald-400'
                        : 'text-slate-400 dark:text-slate-500'
                    }`}
                  >
                    {route.enabled ? '已启用' : '已暂停'}
                  </span>
                </div>
                <div className="mt-1 text-xs text-slate-500 dark:text-slate-400 line-clamp-1">
                  {SCENARIO_META[key].description}
                </div>
                <div className="mt-2 text-[11px] text-slate-500 dark:text-slate-400 font-mono tabular-nums flex items-center gap-2">
                  <span>累计 {stat.total}</span>
                  <span>·</span>
                  <span className="text-emerald-700 dark:text-emerald-400">通过 {stat.succeeded}</span>
                  {stat.failed > 0 && (
                    <>
                      <span>·</span>
                      <span className="text-rose-600 dark:text-rose-400">失败 {stat.failed}</span>
                    </>
                  )}
                </div>
              </button>
            );
          })}
        </div>

        {/* 右侧路由编辑器 */}
        <div className="lg:col-span-8 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-5">
          {/* 场景标题与开关 */}
          <div className="flex flex-wrap items-start justify-between gap-3 pb-4 border-b border-slate-100 dark:border-slate-800">
            <div>
              <h4 className="text-base font-bold text-slate-900 dark:text-slate-100">
                {currentRoute.title}
              </h4>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                {currentRoute.description}
              </p>
              <div className="mt-2 text-[11px] text-slate-500 dark:text-slate-400">
                触发节点：{currentRoute.triggerEvents.join(' · ')}
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 dark:text-slate-200 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={currentRoute.enabled}
                  onChange={(e) =>
                    updateCurrentRoute((r) => ({ ...r, enabled: e.target.checked }))
                  }
                  className="w-4 h-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                />
                启用该场景写回
              </label>
            </div>
          </div>

          {currentRoute.scenarioKey === 'work_order' && (
            <div className="p-3 rounded-lg bg-blue-50/80 dark:bg-blue-950/30 border border-blue-200 dark:border-blue-800/70 flex flex-wrap items-center justify-between gap-3">
              <div className="text-xs text-blue-950 dark:text-blue-100 space-y-0.5 flex-1 min-w-[240px]">
                <div className="font-bold">让工程师手机微信真正收到草料派工提醒（一键初始化）</div>
                <div className="text-[11px] text-blue-800 dark:text-blue-200/90 leading-relaxed">
                  草料原有「医疗设备维保记录 (429792)」含必填拍照和科室签字，无法用于派工阶段写回。点击右侧按钮可直接在您的草料账号创建专用《医疗设备派工与进度通知单》、自动绑定真实数字字段 ID 并切换为【实网写回】；随后在草料后台该表单开启「消息提醒」即可推送到工程师微信。
                </div>
              </div>
              <button
                type="button"
                disabled={isBootstrappingDispatchForm}
                onClick={async () => {
                  setIsBootstrappingDispatchForm(true);
                  try {
                    const res = await bootstrapCaoliaoDispatchForm();
                    if (Array.isArray(res.data?.scenarioRoutes)) {
                      setDraftRoutes(res.data.scenarioRoutes);
                      setHasUnsavedChanges(false);
                      onSaved?.(res.data.scenarioRoutes);
                    }
                    onShowToast?.('success', res.message);
                  } catch (err: any) {
                    onShowToast?.('error', err?.message || '一键创建草料派工通知表单失败');
                  } finally {
                    setIsBootstrappingDispatchForm(false);
                  }
                }}
                className="px-3.5 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer shrink-0 transition"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${isBootstrappingDispatchForm ? 'animate-spin' : ''}`} />
                <span>{isBootstrappingDispatchForm ? '正在草料建表并绑定...' : '一键创建派工表单并开启实网写回'}</span>
              </button>
            </div>
          )}

          {/* 通道与草料目标表单配置 */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                OpenAPI V2 写入通道
              </label>
              <select
                value={currentRoute.writeChannel}
                onChange={(e) =>
                  updateCurrentRoute((r) => ({
                    ...r,
                    writeChannel: e.target.value as CaoliaoWritebackChannel
                  }))
                }
                className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500/30"
              >
                <option value="record_add">{WRITEBACK_CHANNEL_LABEL.record_add}</option>
                <option value="subcode_edit">{WRITEBACK_CHANNEL_LABEL.subcode_edit}</option>
                <option value="dual">{WRITEBACK_CHANNEL_LABEL.dual}</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                目标草料记录表单名称
              </label>
              <input
                type="text"
                value={currentRoute.targetFormName}
                onChange={(e) =>
                  updateCurrentRoute((r) => ({ ...r, targetFormName: e.target.value }))
                }
                placeholder="例如：院内审批流转记录表"
                className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500/30"
              />
            </div>

            <div>
              <div className="flex items-center justify-between gap-2 mb-1.5">
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                  草料记录表单 ID（tpl_id，实网写回与微信通知触发）
                </label>
                <button
                  type="button"
                  onClick={handleLoadRemoteForms}
                  disabled={isLoadingForms}
                  className="text-[11px] font-semibold text-blue-600 hover:text-blue-700 cursor-pointer disabled:opacity-50"
                >
                  {isLoadingForms ? '拉取中...' : '拉取草料表单清单'}
                </button>
              </div>
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  value={currentRoute.targetTplId}
                  onChange={(e) =>
                    updateCurrentRoute((r) => ({ ...r, targetTplId: e.target.value.trim() }))
                  }
                  placeholder="如 429792（医疗设备维保记录）"
                  className="flex-1 px-3 py-2 text-xs font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500/30"
                />
                <button
                  type="button"
                  onClick={() => handleProbeFormFields()}
                  disabled={isLoadingSchema || !currentRoute.targetTplId}
                  className="px-2.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap shrink-0 disabled:opacity-40 cursor-pointer"
                >
                  读取表单字段
                </button>
              </div>
              {remoteForms.length > 0 && (
                <select
                  value=""
                  onChange={(e) => {
                    const picked = remoteForms.find((f) => f.tplId === e.target.value);
                    if (picked) {
                      updateCurrentRoute((r) => ({
                        ...r,
                        targetTplId: picked.tplId,
                        targetFormName: picked.name
                      }));
                    }
                  }}
                  className="mt-1.5 w-full px-2.5 py-1.5 text-[11px] rounded-lg border border-blue-200 dark:border-blue-800 bg-blue-50/60 dark:bg-blue-950/30 text-slate-800 dark:text-slate-200"
                >
                  <option value="">— 从已拉取的 {remoteForms.length} 张草料表单中一键绑定 —</option>
                  {remoteForms.map((f) => (
                    <option key={f.tplId} value={f.tplId}>
                      [{f.tplId}]{f.number ? ` (${f.number})` : ''} {f.name}
                    </option>
                  ))}
                </select>
              )}
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                关联设备母码模板 ID（用于子码属性更新与 Schema 探测）
              </label>
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  value={currentRoute.targetTemplateId || '131886095'}
                  onChange={(e) =>
                    updateCurrentRoute((r) => ({ ...r, targetTemplateId: e.target.value.trim() }))
                  }
                  placeholder="默认 131886095"
                  className="flex-1 px-3 py-2 text-xs font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500/30"
                />
                <button
                  type="button"
                  onClick={handleProbeTemplateSchema}
                  disabled={isLoadingSchema}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
                >
                  <Database className={`w-3.5 h-3.5 ${isLoadingSchema ? 'animate-spin' : ''}`} />
                  探测模板字段
                </button>
              </div>
            </div>
          </div>

          {schemaNote && (
            <div className="px-3.5 py-2.5 rounded-lg bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 text-xs text-slate-600 dark:text-slate-300 space-y-2">
              <div className="flex items-center gap-1.5 font-medium">
                {schemaFields.length > 0 ? (
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                ) : (
                  <AlertTriangle className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                )}
                <span>{schemaNote}</span>
              </div>
              {schemaFields.length > 0 && (
                <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400 leading-relaxed">
                  可用字段参考：
                  {schemaFields.slice(0, 14).map((f) => `${f.name}(${f.id})`).join(' · ')}
                </div>
              )}
            </div>
          )}

          {/* 字段映射表 */}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Layers className="w-4 h-4 text-slate-500" />
                <span className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                  主库字段 → 草料字段映射表（{currentRoute.fieldMappings.filter((m) => m.enabled).length}/{currentRoute.fieldMappings.length} 已启用）
                </span>
              </div>
              <button
                type="button"
                onClick={addCustomMapping}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-slate-200 dark:border-slate-700 text-xs text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors"
              >
                <Plus className="w-3 h-3" />
                新增字段映射
              </button>
            </div>

            <div className="overflow-x-auto border border-slate-200 dark:border-slate-800 rounded-lg">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-slate-50 dark:bg-slate-800/70 border-b border-slate-200 dark:border-slate-800 text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                    <th className="py-2 px-3 w-12">启用</th>
                    <th className="py-2 px-3">主库来源字段</th>
                    <th className="py-2 px-3">草料目标字段 ID</th>
                    <th className="py-2 px-3">扫码展示标题</th>
                    <th className="py-2 px-3 w-24">类型</th>
                    <th className="py-2 px-2 w-10"></th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
                  {currentRoute.fieldMappings.map((mapping, idx) => (
                    <tr key={`${mapping.sourceField}-${idx}`} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                      <td className="py-2 px-3">
                        <input
                          type="checkbox"
                          checked={mapping.enabled}
                          onChange={(e) => updateMapping(idx, { enabled: e.target.checked })}
                          className="w-3.5 h-3.5 rounded border-slate-300 text-blue-600"
                        />
                      </td>
                      <td className="py-2 px-3">
                        <div className="font-medium text-slate-800 dark:text-slate-200">{mapping.sourceLabel}</div>
                        <div className="text-[11px] font-mono text-slate-400">{mapping.sourceField}</div>
                      </td>
                      <td className="py-2 px-3">
                        <input
                          type="text"
                          value={mapping.targetFieldId}
                          onChange={(e) => updateMapping(idx, { targetFieldId: e.target.value })}
                          className="w-full px-2 py-1 text-xs font-mono rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-200"
                        />
                      </td>
                      <td className="py-2 px-3">
                        <input
                          type="text"
                          value={mapping.targetFieldName}
                          onChange={(e) => updateMapping(idx, { targetFieldName: e.target.value })}
                          className="w-full px-2 py-1 text-xs rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-200"
                        />
                      </td>
                      <td className="py-2 px-3">
                        <select
                          value={mapping.fieldType}
                          onChange={(e) =>
                            updateMapping(idx, {
                              fieldType: e.target.value as CaoliaoFieldMappingItem['fieldType']
                            })
                          }
                          className="w-full px-1.5 py-1 text-xs rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200"
                        >
                          <option value="text">文本</option>
                          <option value="textarea">多行</option>
                          <option value="status">状态</option>
                          <option value="date">日期</option>
                          <option value="number">数值</option>
                        </select>
                      </td>
                      <td className="py-2 px-2 text-center">
                        {!mapping.required && (
                          <button
                            type="button"
                            onClick={() => removeMapping(idx)}
                            className="p-1 text-slate-400 hover:text-rose-600 transition-colors"
                            title="删除映射"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* 底部单场景联调验证 */}
          <div className="pt-3 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs text-slate-500 dark:text-slate-400">
              验证将自动选取一台已绑码的真实在册设备执行等保脱敏、字段组装与队列落盘。
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => handleTestScenario('dry_run')}
                disabled={isTesting}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors"
              >
                {isTesting ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <Play className="w-3.5 h-3.5" />}
                干跑演练测试
              </button>
              <button
                type="button"
                onClick={() => handleTestScenario('live')}
                disabled={isTesting}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 hover:opacity-90 text-xs font-medium transition-opacity"
              >
                实网联调验证
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
