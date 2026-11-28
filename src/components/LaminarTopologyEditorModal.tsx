import React, { useEffect, useMemo, useState } from 'react';
import {
  X,
  Wind,
  GitBranch,
  Plus,
  Check,
  Building2,
  Sliders,
  AlertTriangle,
  Layers
} from 'lucide-react';
import {
  MedicalEquipment,
  LaminarTopologyRoom,
  LaminarUnitRole,
  LaminarFilterStageKey,
  LaminarFilterConfig
} from '../types';
import {
  getLaminarUnitRole,
  isStageEnabled
} from '../utils/laminarFilterUtils';

interface LaminarTopologyEditorModalProps {
  isOpen: boolean;
  onClose: () => void;
  equipmentList: MedicalEquipment[];
  rooms: LaminarTopologyRoom[];
  onSaved: (rooms: LaminarTopologyRoom[], updatedEquipmentList: MedicalEquipment[], message: string) => void;
  onUnitCreated: (unit: MedicalEquipment, updatedEquipmentList: MedicalEquipment[], updatedRooms: LaminarTopologyRoom[], message: string) => void;
}

interface UnitDraftPatch {
  id: string;
  upstreamUnitId: string;
  enabledStages: Record<LaminarFilterStageKey, boolean>;
  cycleMonths: Record<LaminarFilterStageKey, number>;
}

export const LaminarTopologyEditorModal: React.FC<LaminarTopologyEditorModalProps> = ({
  isOpen,
  onClose,
  equipmentList,
  rooms,
  onSaved,
  onUnitCreated
}) => {
  const [draftRooms, setDraftRooms] = useState<LaminarTopologyRoom[]>([]);
  const [unitDrafts, setUnitDrafts] = useState<Record<string, UnitDraftPatch>>({});
  const [selectedMauId, setSelectedMauId] = useState<string>('');
  const [selectedRcuId, setSelectedRcuId] = useState<string>('');
  const [isSaving, setIsSaving] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string>('');

  // Quick Add New Unit Form
  const [showAddUnitForm, setShowAddUnitForm] = useState<boolean>(false);
  const [newUnitRole, setNewUnitRole] = useState<LaminarUnitRole>('circulating');
  const [newUnitName, setNewUnitName] = useState<string>('');
  const [newUnitModel, setNewUnitModel] = useState<string>('');
  const [newUnitUpstreamId, setNewUnitUpstreamId] = useState<string>('');
  const [newUnitGrade, setNewUnitGrade] = useState<LaminarFilterConfig['cleanlinessGrade']>('千级(II级)');
  const [newUnitVolume, setNewUnitVolume] = useState<string>('12000');
  const [isCreatingUnit, setIsCreatingUnit] = useState<boolean>(false);

  // Quick Add Room Form
  const [showAddRoomForm, setShowAddRoomForm] = useState<boolean>(false);
  const [newRoomName, setNewRoomName] = useState<string>('');
  const [newRoomShortLabel, setNewRoomShortLabel] = useState<string>('');
  const [newRoomGrade, setNewRoomGrade] = useState<LaminarFilterConfig['cleanlinessGrade']>('千级(II级)');
  const [newRoomRcuId, setNewRoomRcuId] = useState<string>('');

  const laminarUnits = useMemo(
    () => equipmentList.filter(e => Boolean(e.laminarFilterConfig)),
    [equipmentList]
  );

  const mauUnits = useMemo(
    () => laminarUnits.filter(u => getLaminarUnitRole(u) === 'fresh_air'),
    [laminarUnits]
  );

  const rcuUnits = useMemo(
    () => laminarUnits.filter(u => getLaminarUnitRole(u) === 'circulating'),
    [laminarUnits]
  );

  const terminalUnits = useMemo(
    () => laminarUnits.filter(u => getLaminarUnitRole(u) === 'room_terminal'),
    [laminarUnits]
  );

  useEffect(() => {
    if (!isOpen) return;
    setErrorMsg('');
    setDraftRooms(rooms.map(r => ({ ...r })));

    const patches: Record<string, UnitDraftPatch> = {};
    laminarUnits.forEach(u => {
      const cfg = u.laminarFilterConfig!;
      patches[u.id] = {
        id: u.id,
        upstreamUnitId: cfg.upstreamUnitId || '',
        enabledStages: {
          coarse: isStageEnabled(cfg.coarse),
          medium: isStageEnabled(cfg.medium),
          hepa: isStageEnabled(cfg.hepa)
        },
        cycleMonths: {
          coarse: cfg.coarse.cycleMonths || 1,
          medium: cfg.medium.cycleMonths || 3,
          hepa: cfg.hepa.cycleMonths || 12
        }
      };
    });
    setUnitDrafts(patches);

    if (mauUnits.length > 0) {
      setSelectedMauId(prev => (mauUnits.some(m => m.id === prev) ? prev : mauUnits[0].id));
    }
    if (rcuUnits.length > 0) {
      const sharedRcu = rcuUnits.find(u => rooms.filter(r => r.circulatingUnitId === u.id).length > 1);
      setSelectedRcuId(prev => (rcuUnits.some(r => r.id === prev) ? prev : (sharedRcu || rcuUnits[0]).id));
    }
  }, [isOpen, rooms, laminarUnits]);

  if (!isOpen) return null;

  const selectedRcuUnit = rcuUnits.find(u => u.id === selectedRcuId) || rcuUnits[0];
  const selectedRcuDraft = selectedRcuUnit ? unitDrafts[selectedRcuUnit.id] : undefined;

  const updateRoomBinding = (roomId: string, circulatingUnitId: string) => {
    setDraftRooms(prev =>
      prev.map(r => (r.id === roomId ? { ...r, circulatingUnitId } : r))
    );
  };

  const updateUnitDraft = (unitId: string, updater: (prev: UnitDraftPatch) => UnitDraftPatch) => {
    setUnitDrafts(prev => {
      const current = prev[unitId];
      if (!current) return prev;
      return { ...prev, [unitId]: updater(current) };
    });
  };

  const handleSaveTopology = async () => {
    setIsSaving(true);
    setErrorMsg('');
    try {
      const unitUpdates = Object.values(unitDrafts);
      const res = await fetch('/api/laminar/topology', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          rooms: draftRooms,
          unitUpdates
        })
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json.error || '拓扑关系保存失败');
      }
      onSaved(
        json.rooms,
        json.equipment,
        `已更新三维层流拓扑配置（${json.rooms.length} 间手术室 · ${rcuUnits.length} 台循环机组 · ${mauUnits.length} 台新风机组）`
      );
      onClose();
    } catch (err: any) {
      setErrorMsg(err?.message || '网络异常，保存失败');
    } finally {
      setIsSaving(false);
    }
  };

  const handleCreateUnit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newUnitName.trim()) {
      setErrorMsg('请输入新风或循环机组名称');
      return;
    }
    setIsCreatingUnit(true);
    setErrorMsg('');
    try {
      const res = await fetch('/api/laminar/units', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: newUnitName.trim(),
          role: newUnitRole,
          model: newUnitModel.trim() || undefined,
          cleanlinessGrade: newUnitGrade,
          airVolumeM3h: Number(newUnitVolume) || 12000,
          upstreamUnitId: newUnitRole === 'circulating' ? (newUnitUpstreamId || mauUnits[0]?.id) : undefined
        })
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json.error || '创建机组失败');
      }
      onUnitCreated(
        json.unit,
        json.equipment,
        json.rooms,
        `已新增「${json.unit.name}」并纳入非医特殊设备与层流拓扑台账`
      );
      setNewUnitName('');
      setNewUnitModel('');
      setShowAddUnitForm(false);
    } catch (err: any) {
      setErrorMsg(err?.message || '创建失败');
    } finally {
      setIsCreatingUnit(false);
    }
  };

  const handleAddRoom = () => {
    if (!newRoomName.trim()) {
      setErrorMsg('请输入手术室或洁净区域名称');
      return;
    }
    const nextIdx = draftRooms.length + 1;
    const newId = `OR-${String(nextIdx).padStart(2, '0')}-${Date.now().toString().slice(-3)}`;
    const targetRcu = newRoomRcuId || selectedRcuId || rcuUnits[0]?.id || '';
    setDraftRooms(prev => [
      ...prev,
      {
        id: newId,
        roomName: newRoomName.trim(),
        shortLabel: newRoomShortLabel.trim() || `${nextIdx}间`,
        floor: '4F',
        cleanlinessGrade: newRoomGrade,
        circulatingUnitId: targetRcu,
        notes: '通过拓扑绑定编辑器新增'
      }
    ]);
    setNewRoomName('');
    setNewRoomShortLabel('');
    setShowAddRoomForm(false);
    setErrorMsg('');
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-[2px] flex items-center justify-center p-2 sm:p-4">
      <div className="bg-white border border-slate-200 rounded-xl shadow-2xl w-full max-w-6xl max-h-[92vh] flex flex-col overflow-hidden">
        {/* Header */}
        <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between gap-3 bg-slate-50/70 shrink-0">
          <div className="min-w-0 flex items-center gap-3">
            <div className="w-9 h-9 rounded-lg bg-slate-900 text-white flex items-center justify-center shrink-0">
              <GitBranch className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h2 className="text-sm sm:text-base font-bold text-slate-900 truncate">
                层流供风三级拓扑绑定编辑器（新风机组 → 循环机组 → 手术室）
              </h2>
              <p className="text-xs text-slate-500 mt-0.5 truncate">
                支持 1 台新风机组带多台循环机组、1 台循环机组共用服务多间手术室（如 7 间与 8 间共用），调整后实时同步看板联动
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setShowAddUnitForm(prev => !prev)}
              className="px-3 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold flex items-center gap-1 cursor-pointer whitespace-nowrap"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>新增新风/循环机组</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 text-slate-400 hover:text-slate-700 hover:bg-slate-200/70 rounded-lg transition-colors cursor-pointer"
              title="关闭"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Optional Quick Create Unit Drawer */}
        {showAddUnitForm && (
          <form
            onSubmit={handleCreateUnit}
            className="px-5 py-3.5 bg-slate-50 border-b border-slate-200 grid grid-cols-1 sm:grid-cols-6 gap-2.5 items-end shrink-0"
          >
            <div>
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">机组层级角色</label>
              <select
                value={newUnitRole}
                onChange={e => setNewUnitRole(e.target.value as LaminarUnitRole)}
                className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded-lg"
              >
                <option value="circulating">循环机组 (RCU/AHU)</option>
                <option value="fresh_air">新风机组 (MAU/FAU)</option>
              </select>
            </div>
            <div className="sm:col-span-2">
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">机组名称</label>
              <input
                type="text"
                value={newUnitName}
                onChange={e => setNewUnitName(e.target.value)}
                placeholder="例如：9# 循环净化机组 RCU-09"
                className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded-lg"
                required
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">上级新风机组</label>
              <select
                value={newUnitUpstreamId || mauUnits[0]?.id || ''}
                onChange={e => setNewUnitUpstreamId(e.target.value)}
                disabled={newUnitRole === 'fresh_air'}
                className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded-lg disabled:opacity-50"
              >
                {mauUnits.map(m => (
                  <option key={m.id} value={m.id}>
                    {m.id} · {m.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">风量 (m³/h)</label>
              <input
                type="number"
                value={newUnitVolume}
                onChange={e => setNewUnitVolume(e.target.value)}
                className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded-lg font-mono tabular-nums"
              />
            </div>
            <div className="flex items-center gap-2">
              <button
                type="submit"
                disabled={isCreatingUnit}
                className="flex-1 py-1.5 px-3 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold cursor-pointer disabled:opacity-50 whitespace-nowrap"
              >
                {isCreatingUnit ? '创建中...' : '建档入库'}
              </button>
              <button
                type="button"
                onClick={() => setShowAddUnitForm(false)}
                className="py-1.5 px-2.5 rounded-lg border border-slate-200 bg-white text-slate-600 text-xs cursor-pointer"
              >
                取消
              </button>
            </div>
          </form>
        )}

        {/* 3-Column Topology Workspace */}
        <div className="flex-1 overflow-y-auto p-5">
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 items-start">
            {/* Column 1: Fresh Air Units (MAU) */}
            <div className="border border-slate-200 rounded-xl bg-white overflow-hidden">
              <div className="px-4 py-3 border-b border-slate-200 bg-slate-50/70 flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Wind className="w-4 h-4 text-teal-700" />
                  <h3 className="text-xs font-bold text-slate-900">1. 新风机组 (MAU 源头供风)</h3>
                </div>
                <span className="text-[11px] font-mono tabular-nums text-slate-500">
                  {mauUnits.length} 台
                </span>
              </div>

              <div className="divide-y divide-slate-100">
                {mauUnits.map(mau => {
                  const childRcus = rcuUnits.filter(
                    r => (unitDrafts[r.id]?.upstreamUnitId ?? r.laminarFilterConfig?.upstreamUnitId) === mau.id
                  );
                  const childRcuIds = new Set(childRcus.map(c => c.id));
                  const coveredRoomsCount = draftRooms.filter(
                    rm => rm.circulatingUnitId && childRcuIds.has(rm.circulatingUnitId)
                  ).length;
                  const active = selectedMauId === mau.id;

                  return (
                    <button
                      key={mau.id}
                      type="button"
                      onClick={() => setSelectedMauId(mau.id)}
                      className={`w-full text-left px-4 py-3 transition-colors cursor-pointer ${
                        active ? 'bg-slate-50' : 'hover:bg-slate-50/60'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="text-xs font-bold text-slate-900 truncate">{mau.name}</div>
                          <div className="text-[11px] font-mono tabular-nums text-slate-500 mt-0.5">
                            {mau.id} · 活码 {mau.codeId || '-'}
                          </div>
                        </div>
                        <span className="text-[11px] font-mono tabular-nums font-semibold text-teal-800 shrink-0">
                          带 {childRcus.length} 循环 / {coveredRoomsCount} 间
                        </span>
                      </div>

                      {childRcus.length > 0 && (
                        <div className="mt-2 text-[11px] text-slate-600 leading-relaxed">
                          下游循环：{childRcus.map(c => c.id).join(' · ')}
                        </div>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Column 2: Circulating Units (RCU) + Upstream MAU & Stage Config */}
            <div className="border border-slate-200 rounded-xl bg-white overflow-hidden">
              <div className="px-4 py-3 border-b border-slate-200 bg-slate-50/70 flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Layers className="w-4 h-4 text-cyan-700" />
                  <h3 className="text-xs font-bold text-slate-900">2. 循环机组 (RCU 1对多带手术室)</h3>
                </div>
                <span className="text-[11px] font-mono tabular-nums text-slate-500">
                  {rcuUnits.length} 台
                </span>
              </div>

              <div className="divide-y divide-slate-100 max-h-[280px] overflow-y-auto">
                {rcuUnits.map(rcu => {
                  const boundRooms = draftRooms.filter(r => r.circulatingUnitId === rcu.id);
                  const upMauId = unitDrafts[rcu.id]?.upstreamUnitId ?? rcu.laminarFilterConfig?.upstreamUnitId ?? '';
                  const active = selectedRcuId === rcu.id;

                  return (
                    <button
                      key={rcu.id}
                      type="button"
                      onClick={() => setSelectedRcuId(rcu.id)}
                      className={`w-full text-left px-4 py-2.5 transition-colors cursor-pointer ${
                        active ? 'bg-cyan-50/50' : 'hover:bg-slate-50/60'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-bold text-slate-900 truncate">{rcu.name}</span>
                        <span
                          className={`text-[11px] font-mono tabular-nums font-semibold shrink-0 ${
                            boundRooms.length > 1
                              ? 'text-cyan-800'
                              : boundRooms.length === 0
                                ? 'text-slate-400'
                                : 'text-slate-600'
                          }`}
                        >
                          服务 {boundRooms.length} 间
                        </span>
                      </div>
                      <div className="mt-1 flex items-center justify-between text-[11px] text-slate-500 font-mono tabular-nums">
                        <span>{rcu.id} · 上级 {upMauId || '独立'}</span>
                        <span className="truncate max-w-[150px] font-sans">
                          {boundRooms.length > 0 ? boundRooms.map(b => b.shortLabel || b.roomName).join('+') : '未绑定手术间'}
                        </span>
                      </div>
                    </button>
                  );
                })}
              </div>

              {/* Selected RCU Settings */}
              {selectedRcuUnit && selectedRcuDraft && (
                <div className="border-t border-slate-200 p-4 bg-slate-50/60 space-y-3">
                  <div className="flex items-center gap-1.5 text-xs font-bold text-slate-800">
                    <Sliders className="w-3.5 h-3.5 text-cyan-700" />
                    <span className="truncate">配置：{selectedRcuUnit.name}</span>
                  </div>

                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                      所属上级新风机组 (MAU)
                    </label>
                    <select
                      value={selectedRcuDraft.upstreamUnitId}
                      onChange={e =>
                        updateUnitDraft(selectedRcuUnit.id, prev => ({
                          ...prev,
                          upstreamUnitId: e.target.value
                        }))
                      }
                      className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded-lg"
                    >
                      <option value="">不挂载新风机组（独立新风）</option>
                      {mauUnits.map(m => (
                        <option key={m.id} value={m.id}>
                          {m.id} · {m.name}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <div className="text-[11px] font-semibold text-slate-600 mb-1.5">
                      本循环机组内置过滤器级次与周期 (月)
                    </div>
                    <div className="space-y-1.5">
                      {([
                        { key: 'coarse' as const, label: '初效 (G4)' },
                        { key: 'medium' as const, label: '中效 (F8)' },
                        { key: 'hepa' as const, label: '机组内置高效 (HEPA)' }
                      ]).map(st => {
                        const enabled = selectedRcuDraft.enabledStages[st.key];
                        const months = selectedRcuDraft.cycleMonths[st.key];
                        return (
                          <div key={st.key} className="flex items-center justify-between gap-2 text-xs">
                            <label className="flex items-center gap-2 cursor-pointer text-slate-700">
                              <input
                                type="checkbox"
                                checked={enabled}
                                onChange={e =>
                                  updateUnitDraft(selectedRcuUnit.id, prev => ({
                                    ...prev,
                                    enabledStages: {
                                      ...prev.enabledStages,
                                      [st.key]: e.target.checked
                                    }
                                  }))
                                }
                                className="rounded border-slate-300 text-cyan-700"
                              />
                              <span>{st.label}</span>
                            </label>
                            <div className="flex items-center gap-1">
                              <input
                                type="number"
                                min={1}
                                max={60}
                                disabled={!enabled}
                                value={months}
                                onChange={e =>
                                  updateUnitDraft(selectedRcuUnit.id, prev => ({
                                    ...prev,
                                    cycleMonths: {
                                      ...prev.cycleMonths,
                                      [st.key]: Math.max(1, Number(e.target.value) || 1)
                                    }
                                  }))
                                }
                                className="w-14 px-2 py-1 text-right text-xs bg-white border border-slate-300 rounded font-mono tabular-nums disabled:opacity-40"
                              />
                              <span className="text-[11px] text-slate-500">月</span>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                </div>
              )}
            </div>

            {/* Column 3: Operating Rooms (OR) */}
            <div className="border border-slate-200 rounded-xl bg-white overflow-hidden">
              <div className="px-4 py-3 border-b border-slate-200 bg-slate-50/70 flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Building2 className="w-4 h-4 text-slate-700" />
                  <h3 className="text-xs font-bold text-slate-900">3. 手术室绑定归属 ({draftRooms.length} 间)</h3>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setNewRoomRcuId(selectedRcuId || rcuUnits[0]?.id || '');
                    setShowAddRoomForm(prev => !prev);
                  }}
                  className="text-[11px] font-semibold text-cyan-700 hover:text-cyan-900 flex items-center gap-1 cursor-pointer"
                >
                  <Plus className="w-3 h-3" />
                  <span>新增手术间</span>
                </button>
              </div>

              {showAddRoomForm && (
                <div className="p-3 bg-slate-50 border-b border-slate-200 space-y-2">
                  <div className="grid grid-cols-3 gap-2">
                    <input
                      type="text"
                      value={newRoomName}
                      onChange={e => setNewRoomName(e.target.value)}
                      placeholder="手术室名称（如 洁净手术9间）"
                      className="col-span-2 px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded-lg"
                    />
                    <input
                      type="text"
                      value={newRoomShortLabel}
                      onChange={e => setNewRoomShortLabel(e.target.value)}
                      placeholder="简称(9间)"
                      className="px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded-lg"
                    />
                  </div>
                  <div className="flex items-center gap-2">
                    <select
                      value={newRoomGrade}
                      onChange={e => setNewRoomGrade(e.target.value as LaminarFilterConfig['cleanlinessGrade'])}
                      className="px-2 py-1.5 text-xs bg-white border border-slate-300 rounded-lg"
                    >
                      <option value="百级(I级)">百级(I级)</option>
                      <option value="千级(II级)">千级(II级)</option>
                      <option value="万级(III级)">万级(III级)</option>
                    </select>
                    <select
                      value={newRoomRcuId}
                      onChange={e => setNewRoomRcuId(e.target.value)}
                      className="flex-1 px-2 py-1.5 text-xs bg-white border border-slate-300 rounded-lg"
                    >
                      {rcuUnits.map(r => (
                        <option key={r.id} value={r.id}>{r.name}</option>
                      ))}
                    </select>
                    <button
                      type="button"
                      onClick={handleAddRoom}
                      className="px-3 py-1.5 rounded-lg bg-slate-900 text-white text-xs font-semibold cursor-pointer whitespace-nowrap"
                    >
                      添加
                    </button>
                  </div>
                </div>
              )}

              <div className="divide-y divide-slate-100 max-h-[430px] overflow-y-auto">
                {draftRooms.map(room => {
                  const siblingsCount = draftRooms.filter(
                    r => r.circulatingUnitId && r.circulatingUnitId === room.circulatingUnitId
                  ).length;
                  const isHighlighted = Boolean(selectedRcuId && room.circulatingUnitId === selectedRcuId);
                  const boundTerminal = terminalUnits.find(t => t.id === room.terminalEquipmentId);

                  return (
                    <div
                      key={room.id}
                      className={`px-4 py-3 space-y-2 ${isHighlighted ? 'bg-cyan-50/35' : ''}`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="min-w-0">
                          <div className="text-xs font-bold text-slate-900 truncate">{room.roomName}</div>
                          <div className="text-[11px] text-slate-500 flex items-center gap-1.5 mt-0.5">
                            <span>{room.cleanlinessGrade}</span>
                            {boundTerminal && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span className="font-mono">末端 {boundTerminal.id}</span>
                              </>
                            )}
                            {siblingsCount > 1 && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span className="text-cyan-800 font-semibold">共享循环 ({siblingsCount}间共用)</span>
                              </>
                            )}
                          </div>
                        </div>
                      </div>

                      <div>
                        <select
                          value={room.circulatingUnitId || ''}
                          onChange={e => updateRoomBinding(room.id, e.target.value)}
                          className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded-lg text-slate-800 focus:outline-none focus:ring-2 focus:ring-cyan-600"
                        >
                          <option value="">未绑定循环机组</option>
                          {rcuUnits.map(rcu => (
                            <option key={rcu.id} value={rcu.id}>
                              {rcu.id} · {rcu.name}
                            </option>
                          ))}
                        </select>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>

          {errorMsg && (
            <div className="mt-4 px-3.5 py-2.5 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700 flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              <span>{errorMsg}</span>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-5 py-3.5 border-t border-slate-200 bg-slate-50/70 flex flex-wrap items-center justify-between gap-3 shrink-0">
          <div className="text-xs text-slate-500">
            共享同一循环机组的手术室（例如 7 间与 8 间共用 <span className="font-mono text-slate-800">NMS-RCU-0708</span>），在扫码换网或故障登记后状态将同步变化。
          </div>
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold cursor-pointer"
            >
              取消
            </button>
            <button
              type="button"
              onClick={handleSaveTopology}
              disabled={isSaving}
              className="px-4 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              <Check className="w-4 h-4" />
              <span>{isSaving ? '保存联动拓扑中...' : '保存绑定关系并实时生效'}</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
