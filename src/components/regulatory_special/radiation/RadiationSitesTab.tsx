import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ClipboardCheck,
  Download,
  ExternalLink,
  Plus,
  Search,
  Shield,
  X
} from 'lucide-react';
import type { MedicalEquipment, RadiationDeviceClass, RadiationDeviceProfile } from '../../../types';
import type {
  RadiationProtectiveGearItem,
  RadiationSiteRoom
} from '../../../types/radiationSafetyTypes';
import {
  getDueStatus,
  loadRadiationDevices,
  mergeLinkedRadiationDevices,
  saveRadiationDevices,
  addMonthsToDate
} from '../../../utils/specialRegulatoryStore';

interface RadiationSitesTabProps {
  rooms: RadiationSiteRoom[];
  protectiveGear: RadiationProtectiveGearItem[];
  deviceProfiles?: RadiationDeviceProfile[];
  equipmentList: MedicalEquipment[];
  canManage: boolean;
  onSelectDeviceDetail: (device: MedicalEquipment) => void;
  onRefresh: () => Promise<void>;
  showToast?: (message: string, type?: 'success' | 'warning' | 'error' | 'info') => void;
}

const neutralizeCsvCell = (value: unknown): string => {
  const s = String(value ?? '');
  const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
  return `"${safe.replace(/"/g, '""')}"`;
};

export const RadiationSitesTab: React.FC<RadiationSitesTabProps> = ({
  rooms,
  protectiveGear,
  deviceProfiles = [],
  equipmentList,
  canManage,
  onSelectDeviceDetail,
  onRefresh,
  showToast
}) => {
  const [section, setSection] = useState<'rooms' | 'gear' | 'devices'>('rooms');
  const [keyword, setKeyword] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  // 射线装置稳定性台账（服务端优先 + 医疗器械主档自动联动）
  const [localFallbackDevices] = useState<RadiationDeviceProfile[]>(() => loadRadiationDevices());
  const effectiveSavedDevices = useMemo(() => {
    const byKey = new Map<string, RadiationDeviceProfile>();
    for (const d of localFallbackDevices) {
      byKey.set(d.linkedEquipmentId || d.id, d);
    }
    for (const d of deviceProfiles) {
      byKey.set(d.linkedEquipmentId || d.id, d);
    }
    return Array.from(byKey.values());
  }, [localFallbackDevices, deviceProfiles]);
  const [classFilter, setClassFilter] = useState<'all' | RadiationDeviceClass>('all');
  const [testDevice, setTestDevice] = useState<RadiationDeviceProfile | null>(null);
  const [testDate, setTestDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [testConclusion, setTestConclusion] = useState<RadiationDeviceProfile['stabilityConclusion']>('合格');
  const [testRoomName, setTestRoomName] = useState('');
  const [testClass, setTestClass] = useState<RadiationDeviceClass>('III类射线装置');

  // 新增放射机房弹窗
  const [isAddRoomOpen, setIsAddRoomOpen] = useState(false);
  const [roomCode, setRoomCode] = useState('');
  const [roomName, setRoomName] = useState('');
  const [roomFloor, setRoomFloor] = useState('');
  const [roomDept, setRoomDept] = useState('医学影像科');
  const [roomType, setRoomType] = useState('DR 摄影机房');
  const [roomLead, setRoomLead] = useState('2.0 mmPb');
  const [roomEia, setRoomEia] = useState('');

  // 机房防护检测与联锁核查弹窗
  const [inspectRoom, setInspectRoom] = useState<RadiationSiteRoom | null>(null);
  const [inspectMode, setInspectMode] = useState<'shielding' | 'interlock'>('shielding');
  const [inspectDate, setInspectDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [inspectConclusion, setInspectConclusion] = useState<'合格' | '需整改'>('合格');
  const [inspectInterlock, setInspectInterlock] = useState<'正常' | '异常待修'>('正常');
  const [inspectLight, setInspectLight] = useState<'正常' | '异常'>('正常');
  const [inspectVent, setInspectVent] = useState<'正常' | '异常'>('正常');
  const [inspectNotes, setInspectNotes] = useState('');

  // 新增防护用品弹窗
  const [isAddGearOpen, setIsAddGearOpen] = useState(false);
  const [gearRoomId, setGearRoomId] = useState(rooms[0]?.id || '');
  const [gearName, setGearName] = useState('');
  const [gearLead, setGearLead] = useState('0.50 mmPb');
  const [gearQty, setGearQty] = useState('4');
  const [gearNotes, setGearNotes] = useState('');

  // 防护用品抽检弹窗
  const [inspectGear, setInspectGear] = useState<RadiationProtectiveGearItem | null>(null);
  const [gearInspectDate, setGearInspectDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [gearCondition, setGearCondition] = useState<RadiationProtectiveGearItem['condition']>('完好');
  const [gearInspectNotes, setGearInspectNotes] = useState('');

  const equipmentMap = useMemo(() => {
    const map = new Map<string, MedicalEquipment>();
    equipmentList.forEach(eq => map.set(eq.id, eq));
    return map;
  }, [equipmentList]);

  const mergedDevices = useMemo(
    () =>
      mergeLinkedRadiationDevices(
        equipmentList,
        effectiveSavedDevices,
        rooms.map(r => ({ ...r }))
      ),
    [equipmentList, effectiveSavedDevices, rooms]
  );

  const filteredRooms = useMemo(() => {
    const q = keyword.trim().toLowerCase();
    return rooms.filter(r => {
      if (!q) return true;
      return `${r.roomCode} ${r.roomName} ${r.department} ${r.buildingFloor} ${r.eiaApprovalNo}`.toLowerCase().includes(q);
    });
  }, [rooms, keyword]);

  const filteredGear = useMemo(() => {
    const q = keyword.trim().toLowerCase();
    return protectiveGear.filter(g => {
      if (!q) return true;
      return `${g.gearName} ${g.roomName} ${g.department} ${g.leadEquivalent}`.toLowerCase().includes(q);
    });
  }, [protectiveGear, keyword]);

  const filteredDevices = useMemo(() => {
    const q = keyword.trim().toLowerCase();
    return mergedDevices.filter(d => {
      if (classFilter !== 'all' && d.deviceClass !== classFilter) return false;
      if (q) {
        return `${d.deviceName} ${d.model} ${d.sn} ${d.department} ${d.roomName}`.toLowerCase().includes(q);
      }
      return true;
    });
  }, [mergedDevices, classFilter, keyword]);

  const handleCreateRoom = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!roomName.trim()) return;
    setIsSubmitting(true);
    try {
      const res = await fetch('/api/radiation-safety/rooms', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          roomCode: roomCode.trim() || undefined,
          roomName: roomName.trim(),
          buildingFloor: roomFloor.trim() || undefined,
          department: roomDept.trim() || undefined,
          roomType: roomType.trim() || undefined,
          leadEquivalentWall: roomLead.trim() || '2.0 mmPb',
          eiaApprovalNo: roomEia.trim() || undefined
        })
      });
      const json = await res.json();
      if (!res.ok || !json?.success) throw new Error(json?.error || '新增场所失败');
      setIsAddRoomOpen(false);
      setRoomCode('');
      setRoomName('');
      setRoomFloor('');
      setRoomEia('');
      showToast?.(`已新增辐射诊疗场所「${json.data.roomName}」`, 'success');
      await onRefresh();
    } catch (err: any) {
      showToast?.(err?.message || '新增失败', 'error');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleSaveRoomInspect = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!inspectRoom) return;
    setIsSubmitting(true);
    try {
      const res = await fetch(`/api/radiation-safety/rooms/${encodeURIComponent(inspectRoom.id)}/inspect`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mode: inspectMode,
          checkDate: inspectDate,
          shieldingConclusion: inspectConclusion,
          interlockStatus: inspectInterlock,
          warningLightStatus: inspectLight,
          ventilationStatus: inspectVent,
          notes: inspectNotes.trim()
        })
      });
      const json = await res.json();
      if (!res.ok || !json?.success) throw new Error(json?.error || '保存场所巡检失败');
      setInspectRoom(null);
      showToast?.(`已更新机房「${inspectRoom.roomName}」防护与安全联锁状态`, 'success');
      await onRefresh();
    } catch (err: any) {
      showToast?.(err?.message || '保存失败', 'error');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleCreateGear = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!gearName.trim()) return;
    setIsSubmitting(true);
    try {
      const res = await fetch('/api/radiation-safety/protective-gear', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          roomId: gearRoomId || rooms[0]?.id,
          gearName: gearName.trim(),
          leadEquivalent: gearLead.trim(),
          quantity: Number(gearQty) || 1,
          notes: gearNotes.trim()
        })
      });
      const json = await res.json();
      if (!res.ok || !json?.success) throw new Error(json?.error || '新增防护用品失败');
      setIsAddGearOpen(false);
      setGearName('');
      setGearNotes('');
      showToast?.(`已登记防护用品「${json.data.gearName}」`, 'success');
      await onRefresh();
    } catch (err: any) {
      showToast?.(err?.message || '保存失败', 'error');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleSaveGearInspect = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!inspectGear) return;
    setIsSubmitting(true);
    try {
      const res = await fetch(`/api/radiation-safety/protective-gear/${encodeURIComponent(inspectGear.id)}/inspect`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          inspectDate: gearInspectDate,
          condition: gearCondition,
          notes: gearInspectNotes.trim()
        })
      });
      const json = await res.json();
      if (!res.ok || !json?.success) throw new Error(json?.error || '保存抽检失败');
      setInspectGear(null);
      showToast?.(`已更新「${inspectGear.gearName}」年度透视完好抽检记录`, 'success');
      await onRefresh();
    } catch (err: any) {
      showToast?.(err?.message || '保存失败', 'error');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleSaveStabilityTest = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!testDevice) return;
    const nextDue = addMonthsToDate(testDate, 12);
    const targetKey = testDevice.linkedEquipmentId || testDevice.id;
    setIsSubmitting(true);
    try {
      const res = await fetch(`/api/radiation-safety/devices/${encodeURIComponent(targetKey)}/test`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: testDevice.id,
          linkedEquipmentId: testDevice.linkedEquipmentId,
          isDualTrackMedical: testDevice.isDualTrackMedical,
          deviceName: testDevice.deviceName,
          model: testDevice.model,
          sn: testDevice.sn,
          manufacturer: testDevice.manufacturer,
          department: testDevice.department,
          roomName: testRoomName.trim() || testDevice.roomName,
          deviceClass: testClass,
          maxVoltageKv: testDevice.maxVoltageKv,
          maxCurrentMa: testDevice.maxCurrentMa,
          ecoFilingStatus: testDevice.ecoFilingStatus,
          stabilityTestStandard: testDevice.stabilityTestStandard,
          stabilityAgency: testDevice.stabilityAgency,
          lastStabilityTestDate: testDate,
          nextStabilityTestDate: nextDue,
          stabilityConclusion: testConclusion,
          status: testDevice.status
        })
      });
      const json = await res.json();
      if (!res.ok || !json?.success) throw new Error(json?.error || '保存射线装置稳定性检测失败');
      saveRadiationDevices(
        effectiveSavedDevices.some(d => (d.linkedEquipmentId || d.id) === targetKey)
          ? effectiveSavedDevices.map(d => ((d.linkedEquipmentId || d.id) === targetKey ? json.data : d))
          : [json.data, ...effectiveSavedDevices]
      );
      setTestDevice(null);
      showToast?.(`已登记射线装置「${testDevice.deviceName}」稳定性检测并同步服务端，下次复测 ${nextDue}`, 'success');
      await onRefresh();
    } catch (err: any) {
      showToast?.(err?.message || '保存检测记录失败', 'error');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleExportCsv = () => {
    const headers = [
      '场所编号', '机房名称', '楼宇楼层', '所属科室', '场所类型',
      '墙体铅当量', '防护门铅当量', '环评/三同时文号', '下次防护检测到期',
      '防护结论', '门机联锁', '警示灯', '排风系统'
    ];
    const rows = filteredRooms.map(r => [
      r.roomCode, r.roomName, r.buildingFloor, r.department, r.roomType,
      r.leadEquivalentWall, r.leadEquivalentDoor, r.eiaApprovalNo, r.nextShieldingTestDate,
      r.shieldingConclusion, r.interlockStatus, r.warningLightStatus, r.ventilationStatus
    ]);
    const csv = '\uFEFF' + [headers, ...rows].map(r => r.map(neutralizeCsvCell).join(',')).join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `辐射诊疗场所与防护设施台账_${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    showToast?.('已导出辐射场所与防护设施台账 CSV', 'success');
  };

  return (
    <div className="space-y-3.5">
      {/* 二级切换与工具条 */}
      <div className="px-4 pt-3 flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
            <button
              type="button"
              onClick={() => setSection('rooms')}
              className={`px-3 py-1 text-xs font-semibold rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                section === 'rooms' ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              辐射机房与联锁 ({rooms.length})
            </button>
            <button
              type="button"
              onClick={() => setSection('gear')}
              className={`px-3 py-1 text-xs font-semibold rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                section === 'gear' ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              个人防护用品 ({protectiveGear.length})
            </button>
            <button
              type="button"
              onClick={() => setSection('devices')}
              className={`px-3 py-1 text-xs font-semibold rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                section === 'devices' ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              联动射线装置 ({mergedDevices.length})
            </button>
          </div>

          {section === 'devices' && (
            <select
              value={classFilter}
              onChange={e => setClassFilter(e.target.value as 'all' | RadiationDeviceClass)}
              className="px-2.5 py-1.5 text-xs bg-white border border-slate-200 rounded-lg text-slate-700 cursor-pointer"
            >
              <option value="all">全部装置类别</option>
              <option value="II类射线装置">II 类射线装置</option>
              <option value="III类射线装置">III 类射线装置</option>
            </select>
          )}

          <div className="relative min-w-[200px]">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={keyword}
              onChange={e => setKeyword(e.target.value)}
              placeholder="搜索机房、防护用品、装置或批复号..."
              className="w-full pl-8 pr-3 py-1.5 text-xs bg-white border border-slate-200 rounded-lg text-slate-800 focus:outline-none focus:border-blue-500"
            />
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={handleExportCsv}
            className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-white hover:bg-slate-50 border border-slate-200 rounded-lg inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            导出场所台账
          </button>
          {canManage && section === 'rooms' && (
            <button
              type="button"
              onClick={() => setIsAddRoomOpen(true)}
              className="px-3 py-1.5 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              新增辐射机房
            </button>
          )}
          {canManage && section === 'gear' && (
            <button
              type="button"
              onClick={() => {
                setGearRoomId(rooms[0]?.id || '');
                setIsAddGearOpen(true);
              }}
              className="px-3 py-1.5 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              新增防护用品
            </button>
          )}
        </div>
      </div>

      {/* 子区 1：辐射机房与联锁设施 */}
      {section === 'rooms' && (
        <div className="overflow-x-auto border-t border-slate-200">
          <table className="w-full text-xs text-left border-collapse min-w-[1120px]">
            <thead className="bg-slate-50 text-slate-600 font-semibold border-b border-slate-200">
              <tr>
                <th className="py-2.5 px-4 whitespace-nowrap">机房编号 / 辐射场所名称</th>
                <th className="py-2.5 px-3 whitespace-nowrap">科室与楼宇位置</th>
                <th className="py-2.5 px-3 whitespace-nowrap">铅当量屏蔽 (墙/门/窗)</th>
                <th className="py-2.5 px-3 whitespace-nowrap">环评 / 三同时文号</th>
                <th className="py-2.5 px-3 whitespace-nowrap">年度场所防护检测</th>
                <th className="py-2.5 px-3 whitespace-nowrap">门机联锁 / 警示灯 / 排风</th>
                <th className="py-2.5 px-4 text-right whitespace-nowrap">操作</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {filteredRooms.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-12 text-center text-slate-400">暂无辐射机房记录</td>
                </tr>
              ) : (
                filteredRooms.map(r => {
                  const due = getDueStatus(r.nextShieldingTestDate, 30);
                  const allSafetyOk =
                    r.interlockStatus === '正常' &&
                    r.warningLightStatus === '正常' &&
                    r.ventilationStatus === '正常';

                  return (
                    <tr key={r.id} className="hover:bg-slate-50/70 transition-colors">
                      <td className="py-3 px-4">
                        <div className="font-semibold text-slate-900">{r.roomName}</div>
                        <div className="text-[11px] text-slate-500 font-mono tabular-nums mt-0.5">
                          {r.roomCode} · {r.roomType}
                        </div>
                      </td>
                      <td className="py-3 px-3">
                        <div className="text-slate-900">{r.department}</div>
                        <div className="text-[11px] text-slate-500 mt-0.5">{r.buildingFloor}</div>
                      </td>
                      <td className="py-3 px-3 whitespace-nowrap font-mono tabular-nums">
                        <div className="text-slate-800">墙 {r.leadEquivalentWall} / 门 {r.leadEquivalentDoor}</div>
                        <div className="text-[11px] text-slate-500 mt-0.5">窗 {r.leadEquivalentWindow}</div>
                      </td>
                      <td className="py-3 px-3 whitespace-nowrap font-mono tabular-nums text-slate-800">
                        {r.eiaApprovalNo}
                      </td>
                      <td className="py-3 px-3 whitespace-nowrap">
                        <div className="font-mono tabular-nums text-slate-900">{r.nextShieldingTestDate}</div>
                        <div
                          className={`text-[11px] font-medium mt-0.5 ${
                            due.level === 'overdue' || r.shieldingConclusion !== '合格'
                              ? 'text-rose-600'
                              : due.level === 'due_soon'
                              ? 'text-amber-700'
                              : 'text-emerald-700'
                          }`}
                        >
                          {due.label} · {r.shieldingConclusion}
                        </div>
                      </td>
                      <td className="py-3 px-3 whitespace-nowrap">
                        <div className={`font-semibold ${allSafetyOk ? 'text-emerald-700' : 'text-rose-600'}`}>
                          联锁 {r.interlockStatus} · 警示灯 {r.warningLightStatus} · 排风 {r.ventilationStatus}
                        </div>
                        <div className="text-[11px] text-slate-400 font-mono tabular-nums mt-0.5">
                          最近巡检 {r.interlockCheckedDate}
                        </div>
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        {canManage ? (
                          <button
                            type="button"
                            onClick={() => {
                              setInspectRoom(r);
                              setInspectMode('shielding');
                              setInspectDate(new Date().toISOString().slice(0, 10));
                              setInspectConclusion(r.shieldingConclusion);
                              setInspectInterlock(r.interlockStatus);
                              setInspectLight(r.warningLightStatus);
                              setInspectVent(r.ventilationStatus);
                              setInspectNotes(r.notes || '');
                            }}
                            className="text-xs font-semibold text-blue-700 hover:underline cursor-pointer"
                          >
                            检测与联锁巡检
                          </button>
                        ) : (
                          <span className="text-[11px] text-slate-400">查看模式</span>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      )}

      {/* 子区 2：个人防护用品台账（铅衣/铅围脖/铅眼镜/铅屏风） */}
      {section === 'gear' && (
        <div className="overflow-x-auto border-t border-slate-200">
          <table className="w-full text-xs text-left border-collapse min-w-[980px]">
            <thead className="bg-slate-50 text-slate-600 font-semibold border-b border-slate-200">
              <tr>
                <th className="py-2.5 px-4 whitespace-nowrap">防护用品名称</th>
                <th className="py-2.5 px-3 whitespace-nowrap">配属机房与科室</th>
                <th className="py-2.5 px-3 whitespace-nowrap">标称铅当量 / 数量</th>
                <th className="py-2.5 px-3 whitespace-nowrap">年度透视完整性抽检</th>
                <th className="py-2.5 px-3 whitespace-nowrap">完好状态</th>
                <th className="py-2.5 px-4 text-right whitespace-nowrap">操作</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {filteredGear.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-12 text-center text-slate-400">暂无个人辐射防护用品台账</td>
                </tr>
              ) : (
                filteredGear.map(g => {
                  const due = getDueStatus(g.nextInspectDate, 30);
                  return (
                    <tr key={g.id} className="hover:bg-slate-50/70 transition-colors">
                      <td className="py-3 px-4">
                        <div className="font-semibold text-slate-900">{g.gearName}</div>
                        {g.notes && <div className="text-[11px] text-slate-500 mt-0.5">{g.notes}</div>}
                      </td>
                      <td className="py-3 px-3">
                        <div className="text-slate-900">{g.roomName}</div>
                        <div className="text-[11px] text-slate-500 mt-0.5">{g.department}</div>
                      </td>
                      <td className="py-3 px-3 font-mono tabular-nums whitespace-nowrap">
                        <span className="font-semibold text-slate-900">{g.leadEquivalent}</span>
                        <span className="text-slate-500"> · {g.quantity} 件/套</span>
                      </td>
                      <td className="py-3 px-3 whitespace-nowrap">
                        <div className="font-mono tabular-nums text-slate-800">下次 {g.nextInspectDate}</div>
                        <div className={`text-[11px] mt-0.5 ${due.level === 'overdue' ? 'text-rose-600' : due.level === 'due_soon' ? 'text-amber-700' : 'text-emerald-700'}`}>
                          上次 {g.lastInspectDate} · {due.label}
                        </div>
                      </td>
                      <td className="py-3 px-3 whitespace-nowrap">
                        <span className={`font-semibold ${g.condition === '完好' ? 'text-emerald-700' : g.condition === '破损停用' ? 'text-rose-600' : 'text-amber-700'}`}>
                          {g.condition}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        {canManage ? (
                          <button
                            type="button"
                            onClick={() => {
                              setInspectGear(g);
                              setGearInspectDate(new Date().toISOString().slice(0, 10));
                              setGearCondition(g.condition);
                              setGearInspectNotes(g.notes || '');
                            }}
                            className="text-xs font-semibold text-blue-700 hover:underline inline-flex items-center gap-1 cursor-pointer"
                          >
                            <Shield className="w-3.5 h-3.5" />
                            登记透视抽检
                          </button>
                        ) : (
                          <span className="text-[11px] text-slate-400">查看模式</span>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      )}

      {/* 子区 3：联动射线装置台账 */}
      {section === 'devices' && (
        <div className="overflow-x-auto border-t border-slate-200">
          <table className="w-full text-xs text-left border-collapse min-w-[1060px]">
            <thead className="bg-slate-50 text-slate-600 font-semibold border-b border-slate-200">
              <tr>
                <th className="py-2.5 px-4 whitespace-nowrap">射线装置名称 / 型号 SN</th>
                <th className="py-2.5 px-3 whitespace-nowrap">射线类别 / 管压管流</th>
                <th className="py-2.5 px-3 whitespace-nowrap">所属科室与所在机房</th>
                <th className="py-2.5 px-3 whitespace-nowrap">稳定性检测到期</th>
                <th className="py-2.5 px-3 whitespace-nowrap">检测结论</th>
                <th className="py-2.5 px-4 text-right whitespace-nowrap">操作</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {filteredDevices.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-12 text-center text-slate-400">暂无关联射线装置</td>
                </tr>
              ) : (
                filteredDevices.map(d => {
                  const due = getDueStatus(d.nextStabilityTestDate, 30);
                  const linkedEq = d.linkedEquipmentId ? equipmentMap.get(d.linkedEquipmentId) : undefined;
                  return (
                    <tr key={d.id} className="hover:bg-slate-50/70 transition-colors">
                      <td className="py-3 px-4 max-w-[280px]">
                        <div className="font-semibold text-slate-900 truncate" title={d.deviceName}>{d.deviceName}</div>
                        <div className="text-[11px] text-slate-500 font-mono tabular-nums mt-0.5 truncate">
                          {d.model} · SN: {d.sn}
                        </div>
                      </td>
                      <td className="py-3 px-3 whitespace-nowrap">
                        <div className={`font-semibold ${d.deviceClass === 'II类射线装置' ? 'text-amber-700' : 'text-slate-900'}`}>
                          {d.deviceClass}
                        </div>
                        <div className="text-[11px] text-slate-500 font-mono tabular-nums mt-0.5">
                          {d.maxVoltageKv} kV / {d.maxCurrentMa} mA
                        </div>
                      </td>
                      <td className="py-3 px-3">
                        <div className="text-slate-900">{d.department}</div>
                        <div className="text-[11px] text-slate-500 mt-0.5">{d.roomName}</div>
                      </td>
                      <td className="py-3 px-3 whitespace-nowrap">
                        <div className="font-mono tabular-nums text-slate-900">{d.nextStabilityTestDate}</div>
                        <div className={`text-[11px] font-medium inline-flex items-center gap-1 mt-0.5 ${due.level === 'overdue' ? 'text-rose-600' : due.level === 'due_soon' ? 'text-amber-700' : 'text-emerald-700'}`}>
                          {due.level === 'normal' ? <CheckCircle2 className="w-3 h-3" /> : <AlertTriangle className="w-3 h-3" />}
                          <span>{due.label}</span>
                        </div>
                      </td>
                      <td className="py-3 px-3 whitespace-nowrap">
                        <span className={`font-semibold ${d.stabilityConclusion === '合格' ? 'text-emerald-700' : 'text-rose-600'}`}>
                          {d.stabilityConclusion}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-2.5">
                          {canManage && (
                            <button
                              type="button"
                              onClick={() => {
                                setTestDevice(d);
                                setTestDate(new Date().toISOString().slice(0, 10));
                                setTestConclusion(d.stabilityConclusion);
                                setTestRoomName(d.roomName);
                                setTestClass(d.deviceClass);
                              }}
                              className="text-xs font-semibold text-blue-700 hover:underline inline-flex items-center gap-1 cursor-pointer"
                            >
                              <ClipboardCheck className="w-3.5 h-3.5" />
                              登记检测
                            </button>
                          )}
                          {linkedEq && (
                            <button
                              type="button"
                              onClick={() => onSelectDeviceDetail(linkedEq)}
                              className="text-xs font-medium text-slate-600 hover:text-slate-900 inline-flex items-center gap-1 cursor-pointer"
                            >
                              医械主档
                              <ExternalLink className="w-3 h-3" />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      )}

      {/* 弹窗：新增辐射机房 */}
      {isAddRoomOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/45 backdrop-blur-[1px] flex items-center justify-center p-4">
          <div className="bg-white rounded-xl border border-slate-200 max-w-lg w-full p-5 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <h3 className="text-sm font-bold text-slate-900">新增辐射诊疗场所/机房档案</h3>
              <button type="button" onClick={() => setIsAddRoomOpen(false)} className="text-slate-400 hover:text-slate-700 cursor-pointer"><X className="w-4 h-4" /></button>
            </div>
            <form onSubmit={handleCreateRoom} className="space-y-3 text-xs">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-medium text-slate-700 mb-1">场所编号</label>
                  <input value={roomCode} onChange={e => setRoomCode(e.target.value)} placeholder="如 FS-CT-02" className="w-full p-2 border border-slate-300 rounded-lg font-mono" />
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">所属科室</label>
                  <input value={roomDept} onChange={e => setRoomDept(e.target.value)} className="w-full p-2 border border-slate-300 rounded-lg" />
                </div>
                <div className="col-span-2">
                  <label className="block font-medium text-slate-700 mb-1">辐射机房/场所名称 *</label>
                  <input required value={roomName} onChange={e => setRoomName(e.target.value)} placeholder="如：急诊楼 1F 急诊CT机房" className="w-full p-2 border border-slate-300 rounded-lg" />
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">楼宇楼层</label>
                  <input value={roomFloor} onChange={e => setRoomFloor(e.target.value)} placeholder="如：急诊楼 1F 西侧" className="w-full p-2 border border-slate-300 rounded-lg" />
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">场所类型</label>
                  <input value={roomType} onChange={e => setRoomType(e.target.value)} className="w-full p-2 border border-slate-300 rounded-lg" />
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">设计屏蔽铅当量</label>
                  <input value={roomLead} onChange={e => setRoomLead(e.target.value)} placeholder="如 3.0 mmPb" className="w-full p-2 border border-slate-300 rounded-lg font-mono" />
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">环评 / 三同时验收文号</label>
                  <input value={roomEia} onChange={e => setRoomEia(e.target.value)} placeholder="如 日环审(五)〔2025〕xx号" className="w-full p-2 border border-slate-300 rounded-lg font-mono" />
                </div>
              </div>
              <div className="flex justify-end gap-2 pt-3 border-t border-slate-200">
                <button type="button" onClick={() => setIsAddRoomOpen(false)} className="px-3.5 py-1.5 border border-slate-200 rounded-lg text-slate-600 cursor-pointer">取消</button>
                <button type="submit" disabled={isSubmitting} className="px-4 py-1.5 bg-slate-900 hover:bg-slate-800 text-white rounded-lg font-semibold cursor-pointer disabled:opacity-50">
                  {isSubmitting ? '保存中...' : '确认新增'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* 弹窗：机房防护检测与门机联锁核查 */}
      {inspectRoom && (
        <div className="fixed inset-0 z-50 bg-slate-900/45 backdrop-blur-[1px] flex items-center justify-center p-4">
          <div className="bg-white rounded-xl border border-slate-200 max-w-md w-full p-5 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <h3 className="text-sm font-bold text-slate-900">场所防护检测与安全联锁核查 · {inspectRoom.roomName}</h3>
              <button type="button" onClick={() => setInspectRoom(null)} className="text-slate-400 hover:text-slate-700 cursor-pointer"><X className="w-4 h-4" /></button>
            </div>
            <form onSubmit={handleSaveRoomInspect} className="space-y-3 text-xs">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-medium text-slate-700 mb-1">核查类型</label>
                  <select value={inspectMode} onChange={e => setInspectMode(e.target.value as 'shielding' | 'interlock')} className="w-full p-2 border border-slate-300 rounded-lg bg-white">
                    <option value="shielding">年度屏蔽防护检测 + 联锁</option>
                    <option value="interlock">日常门机联锁 / 警示灯巡检</option>
                  </select>
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">检测/巡检日期</label>
                  <input type="date" required value={inspectDate} onChange={e => setInspectDate(e.target.value)} className="w-full p-2 border border-slate-300 rounded-lg font-mono" />
                </div>
              </div>
              {inspectMode === 'shielding' && (
                <div>
                  <label className="block font-medium text-slate-700 mb-1">年度防护检测结论</label>
                  <select value={inspectConclusion} onChange={e => setInspectConclusion(e.target.value as '合格' | '需整改')} className="w-full p-2 border border-slate-300 rounded-lg bg-white">
                    <option value="合格">合格（有效期自动顺延 12 个月）</option>
                    <option value="需整改">需整改（存在漏线超标风险）</option>
                  </select>
                </div>
              )}
              <div className="grid grid-cols-3 gap-2">
                <div>
                  <label className="block font-medium text-slate-700 mb-1">门机联锁</label>
                  <select value={inspectInterlock} onChange={e => setInspectInterlock(e.target.value as '正常' | '异常待修')} className="w-full p-2 border border-slate-300 rounded-lg bg-white">
                    <option value="正常">正常</option>
                    <option value="异常待修">异常待修</option>
                  </select>
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">电离警示灯</label>
                  <select value={inspectLight} onChange={e => setInspectLight(e.target.value as '正常' | '异常')} className="w-full p-2 border border-slate-300 rounded-lg bg-white">
                    <option value="正常">正常</option>
                    <option value="异常">异常</option>
                  </select>
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">动力排风</label>
                  <select value={inspectVent} onChange={e => setInspectVent(e.target.value as '正常' | '异常')} className="w-full p-2 border border-slate-300 rounded-lg bg-white">
                    <option value="正常">正常</option>
                    <option value="异常">异常</option>
                  </select>
                </div>
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">核查说明</label>
                <textarea rows={2} value={inspectNotes} onChange={e => setInspectNotes(e.target.value)} className="w-full p-2 border border-slate-300 rounded-lg" />
              </div>
              <div className="flex justify-end gap-2 pt-3 border-t border-slate-200">
                <button type="button" onClick={() => setInspectRoom(null)} className="px-3.5 py-1.5 border border-slate-200 rounded-lg text-slate-600 cursor-pointer">取消</button>
                <button type="submit" disabled={isSubmitting} className="px-4 py-1.5 bg-slate-900 hover:bg-slate-800 text-white rounded-lg font-semibold cursor-pointer disabled:opacity-50">
                  {isSubmitting ? '保存中...' : '保存核查记录'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* 弹窗：新增个人防护用品 */}
      {isAddGearOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/45 backdrop-blur-[1px] flex items-center justify-center p-4">
          <div className="bg-white rounded-xl border border-slate-200 max-w-md w-full p-5 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <h3 className="text-sm font-bold text-slate-900">新增场所个人防护用品</h3>
              <button type="button" onClick={() => setIsAddGearOpen(false)} className="text-slate-400 hover:text-slate-700 cursor-pointer"><X className="w-4 h-4" /></button>
            </div>
            <form onSubmit={handleCreateGear} className="space-y-3 text-xs">
              <div>
                <label className="block font-medium text-slate-700 mb-1">配属辐射场所</label>
                <select value={gearRoomId} onChange={e => setGearRoomId(e.target.value)} className="w-full p-2 border border-slate-300 rounded-lg bg-white">
                  {rooms.map(r => (
                    <option key={r.id} value={r.id}>[{r.department}] {r.roomName}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">防护用品名称 *</label>
                <input required value={gearName} onChange={e => setGearName(e.target.value)} placeholder="如：连体式防辐射铅橡胶围裙" className="w-full p-2 border border-slate-300 rounded-lg" />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-medium text-slate-700 mb-1">铅当量</label>
                  <input value={gearLead} onChange={e => setGearLead(e.target.value)} className="w-full p-2 border border-slate-300 rounded-lg font-mono" />
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">配备数量</label>
                  <input type="number" min={1} value={gearQty} onChange={e => setGearQty(e.target.value)} className="w-full p-2 border border-slate-300 rounded-lg font-mono" />
                </div>
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">备注</label>
                <input value={gearNotes} onChange={e => setGearNotes(e.target.value)} className="w-full p-2 border border-slate-300 rounded-lg" />
              </div>
              <div className="flex justify-end gap-2 pt-3 border-t border-slate-200">
                <button type="button" onClick={() => setIsAddGearOpen(false)} className="px-3.5 py-1.5 border border-slate-200 rounded-lg text-slate-600 cursor-pointer">取消</button>
                <button type="submit" disabled={isSubmitting} className="px-4 py-1.5 bg-slate-900 hover:bg-slate-800 text-white rounded-lg font-semibold cursor-pointer disabled:opacity-50">
                  {isSubmitting ? '保存中...' : '确认新增'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* 弹窗：防护用品透视抽检 */}
      {inspectGear && (
        <div className="fixed inset-0 z-50 bg-slate-900/45 backdrop-blur-[1px] flex items-center justify-center p-4">
          <div className="bg-white rounded-xl border border-slate-200 max-w-md w-full p-5 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <h3 className="text-sm font-bold text-slate-900">防护用品 DR 透视完好抽检 · {inspectGear.gearName}</h3>
              <button type="button" onClick={() => setInspectGear(null)} className="text-slate-400 hover:text-slate-700 cursor-pointer"><X className="w-4 h-4" /></button>
            </div>
            <form onSubmit={handleSaveGearInspect} className="space-y-3 text-xs">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-medium text-slate-700 mb-1">抽检日期</label>
                  <input type="date" required value={gearInspectDate} onChange={e => setGearInspectDate(e.target.value)} className="w-full p-2 border border-slate-300 rounded-lg font-mono" />
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">透视抽检结论</label>
                  <select value={gearCondition} onChange={e => setGearCondition(e.target.value as RadiationProtectiveGearItem['condition'])} className="w-full p-2 border border-slate-300 rounded-lg bg-white">
                    <option value="完好">完好（无折裂漏线）</option>
                    <option value="轻微折痕关注">轻微折痕关注</option>
                    <option value="破损停用">破损停用（需报废更换）</option>
                  </select>
                </div>
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">抽检备注</label>
                <textarea rows={2} value={gearInspectNotes} onChange={e => setGearInspectNotes(e.target.value)} className="w-full p-2 border border-slate-300 rounded-lg" />
              </div>
              <div className="flex justify-end gap-2 pt-3 border-t border-slate-200">
                <button type="button" onClick={() => setInspectGear(null)} className="px-3.5 py-1.5 border border-slate-200 rounded-lg text-slate-600 cursor-pointer">取消</button>
                <button type="submit" disabled={isSubmitting} className="px-4 py-1.5 bg-slate-900 hover:bg-slate-800 text-white rounded-lg font-semibold cursor-pointer disabled:opacity-50">
                  {isSubmitting ? '保存中...' : '确认保存'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* 弹窗：射线装置稳定性检测 */}
      {testDevice && (
        <div className="fixed inset-0 z-50 bg-slate-900/45 backdrop-blur-[1px] flex items-center justify-center p-4">
          <div className="bg-white rounded-xl border border-slate-200 max-w-md w-full p-5 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <h3 className="text-sm font-bold text-slate-900">登记射线装置稳定性检测 · {testDevice.deviceName}</h3>
              <button type="button" onClick={() => setTestDevice(null)} className="text-slate-400 hover:text-slate-700 cursor-pointer"><X className="w-4 h-4" /></button>
            </div>
            <form onSubmit={handleSaveStabilityTest} className="space-y-3 text-xs">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-medium text-slate-700 mb-1">射线装置类别</label>
                  <select value={testClass} onChange={e => setTestClass(e.target.value as RadiationDeviceClass)} className="w-full p-2 border border-slate-300 rounded-lg bg-white">
                    <option value="II类射线装置">II 类射线装置</option>
                    <option value="III类射线装置">III 类射线装置</option>
                  </select>
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">检测日期</label>
                  <input type="date" required value={testDate} onChange={e => setTestDate(e.target.value)} className="w-full p-2 border border-slate-300 rounded-lg font-mono" />
                </div>
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">所在辐射场所</label>
                <input value={testRoomName} onChange={e => setTestRoomName(e.target.value)} className="w-full p-2 border border-slate-300 rounded-lg" />
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">稳定性检测结论</label>
                <select value={testConclusion} onChange={e => setTestConclusion(e.target.value as RadiationDeviceProfile['stabilityConclusion'])} className="w-full p-2 border border-slate-300 rounded-lg bg-white">
                  <option value="合格">合格</option>
                  <option value="需复测">需复测</option>
                  <option value="超期停用">超期停用</option>
                </select>
              </div>
              <div className="flex justify-end gap-2 pt-3 border-t border-slate-200">
                <button type="button" onClick={() => setTestDevice(null)} className="px-3.5 py-1.5 border border-slate-200 rounded-lg text-slate-600 cursor-pointer">取消</button>
                <button type="submit" className="px-4 py-1.5 bg-slate-900 hover:bg-slate-800 text-white rounded-lg font-semibold cursor-pointer">保存更新</button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
