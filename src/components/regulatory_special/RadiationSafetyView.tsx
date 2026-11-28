import React, { useMemo, useState } from 'react';
import {
  Search,
  Plus,
  Download,
  CheckCircle2,
  AlertTriangle,
  ExternalLink,
  ClipboardCheck,
  ShieldCheck,
  X
} from 'lucide-react';
import {
  MedicalEquipment,
  RadiationDeviceClass,
  RadiationDeviceProfile,
  RadiationLicenseRecord,
  RadiationRoomRecord,
  RadiationStaffDoseRecord
} from '../../types';
import {
  loadRadiationDevices,
  saveRadiationDevices,
  loadRadiationRooms,
  saveRadiationRooms,
  loadRadiationLicenses,
  saveRadiationLicenses,
  loadRadiationStaffDoses,
  saveRadiationStaffDoses,
  mergeLinkedRadiationDevices,
  getDueStatus,
  addMonthsToDate,
  exportRowsToCsv
} from '../../utils/specialRegulatoryStore';
import { Pagination } from '../Pagination';

interface RadiationSafetyViewProps {
  equipmentList: MedicalEquipment[];
  onSelectDeviceDetail: (device: MedicalEquipment) => void;
  onShowToast?: (message: string, type?: 'success' | 'warning' | 'error' | 'info') => void;
}

type RadiationSubTab = 'devices' | 'rooms' | 'licenses' | 'staff_doses';

export const RadiationSafetyView: React.FC<RadiationSafetyViewProps> = ({
  equipmentList,
  onSelectDeviceDetail,
  onShowToast
}) => {
  const [subTab, setSubTab] = useState<RadiationSubTab>('devices');
  const [savedDevices, setSavedDevices] = useState<RadiationDeviceProfile[]>(() => loadRadiationDevices());
  const [rooms, setRooms] = useState<RadiationRoomRecord[]>(() => loadRadiationRooms());
  const [licenses, setLicenses] = useState<RadiationLicenseRecord[]>(() => loadRadiationLicenses());
  const [staffDoses, setStaffDoses] = useState<RadiationStaffDoseRecord[]>(() => loadRadiationStaffDoses());

  const [keyword, setKeyword] = useState('');
  const [classFilter, setClassFilter] = useState<'all' | RadiationDeviceClass>('all');
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);

  // Stability test modal
  const [testDevice, setTestDevice] = useState<RadiationDeviceProfile | null>(null);
  const [testDate, setTestDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [testConclusion, setTestConclusion] = useState<RadiationDeviceProfile['stabilityConclusion']>('合格');
  const [testRoomName, setTestRoomName] = useState('');
  const [testClass, setTestClass] = useState<RadiationDeviceClass>('III类射线装置');

  // Add room modal
  const [isAddRoomOpen, setIsAddRoomOpen] = useState(false);
  const [roomCode, setRoomCode] = useState('');
  const [roomName, setRoomName] = useState('');
  const [roomFloor, setRoomFloor] = useState('');
  const [roomDept, setRoomDept] = useState('医学影像科');
  const [roomType, setRoomType] = useState('DR 摄影机房');
  const [roomLead, setRoomLead] = useState('2.0 mmPb');
  const [roomEia, setRoomEia] = useState('');

  // Room shielding test modal
  const [shieldRoom, setShieldRoom] = useState<RadiationRoomRecord | null>(null);
  const [shieldDate, setShieldDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [shieldConclusion, setShieldConclusion] = useState<RadiationRoomRecord['shieldingConclusion']>('合格');

  // License edit modal
  const [editLicense, setEditLicense] = useState<RadiationLicenseRecord | null>(null);
  const [licNo, setLicNo] = useState('');
  const [licExpiry, setLicExpiry] = useState('');
  const [licScope, setLicScope] = useState('');

  // Staff dose modal
  const [isAddDoseOpen, setIsAddDoseOpen] = useState(false);
  const [doseStaffName, setDoseStaffName] = useState('');
  const [doseDept, setDoseDept] = useState('医学影像科');
  const [doseRole, setDoseRole] = useState('放射技师');
  const [doseCertNo, setDoseCertNo] = useState('');
  const [doseQuarterVal, setDoseQuarterVal] = useState('0.15');
  const [doseAnnualVal, setDoseAnnualVal] = useState('0.45');
  const [doseNextHealth, setDoseNextHealth] = useState(() => addMonthsToDate(new Date().toISOString().slice(0, 10), 24));

  const equipmentMap = useMemo(() => {
    const map = new Map<string, MedicalEquipment>();
    equipmentList.forEach(eq => map.set(eq.id, eq));
    return map;
  }, [equipmentList]);

  const mergedDevices = useMemo(
    () => mergeLinkedRadiationDevices(equipmentList, savedDevices, rooms),
    [equipmentList, savedDevices, rooms]
  );

  const metrics = useMemo(() => {
    const classIICount = mergedDevices.filter(d => d.deviceClass === 'II类射线装置').length;
    const deviceWarnCount = mergedDevices.filter(d => getDueStatus(d.nextStabilityTestDate, 30).level !== 'normal').length;
    const roomWarnCount = rooms.filter(r => getDueStatus(r.nextShieldingTestDate, 30).level !== 'normal' || r.interlockStatus !== '正常').length;
    const licenseWarnCount = licenses.filter(l => getDueStatus(l.expiryDate, 60).level !== 'normal').length;
    const doseWarnCount = staffDoses.filter(s => s.annualCumulativeDoseMsV >= 5 || getDueStatus(s.nextHealthExamDate, 60).level !== 'normal').length;
    return { classIICount, deviceWarnCount, roomWarnCount, licenseWarnCount, doseWarnCount };
  }, [mergedDevices, rooms, licenses, staffDoses]);

  const filteredDevices = useMemo(() => {
    const q = keyword.trim().toLowerCase();
    return mergedDevices.filter(d => {
      if (classFilter !== 'all' && d.deviceClass !== classFilter) return false;
      if (q) {
        return `${d.deviceName} ${d.model} ${d.sn} ${d.department} ${d.roomName} ${d.stabilityTestStandard}`.toLowerCase().includes(q);
      }
      return true;
    });
  }, [mergedDevices, classFilter, keyword]);

  const filteredRooms = useMemo(() => {
    const q = keyword.trim().toLowerCase();
    return rooms.filter(r => {
      if (!q) return true;
      return `${r.roomCode} ${r.roomName} ${r.department} ${r.buildingFloor} ${r.eiaApprovalNo}`.toLowerCase().includes(q);
    });
  }, [rooms, keyword]);

  const filteredDoses = useMemo(() => {
    const q = keyword.trim().toLowerCase();
    return staffDoses.filter(s => {
      if (!q) return true;
      return `${s.staffName} ${s.department} ${s.roleTitle} ${s.radiologyCertNo}`.toLowerCase().includes(q);
    });
  }, [staffDoses, keyword]);

  const activeTotalCount =
    subTab === 'devices'
      ? filteredDevices.length
      : subTab === 'rooms'
      ? filteredRooms.length
      : subTab === 'staff_doses'
      ? filteredDoses.length
      : licenses.length;

  const pageStart = (currentPage - 1) * pageSize;
  const pageEnd = currentPage * pageSize;

  const upsertSavedDevice = (updated: RadiationDeviceProfile) => {
    const next = [...savedDevices];
    const idx = next.findIndex(
      d => d.id === updated.id || (updated.linkedEquipmentId && d.linkedEquipmentId === updated.linkedEquipmentId)
    );
    if (idx >= 0) next[idx] = updated;
    else next.unshift(updated);
    setSavedDevices(next);
    saveRadiationDevices(next);
  };

  const handleSaveStabilityTest = (e: React.FormEvent) => {
    e.preventDefault();
    if (!testDevice) return;
    const nextDue = addMonthsToDate(testDate, 12);
    const updated: RadiationDeviceProfile = {
      ...testDevice,
      deviceClass: testClass,
      roomName: testRoomName.trim() || testDevice.roomName,
      lastStabilityTestDate: testDate,
      nextStabilityTestDate: nextDue,
      stabilityConclusion: testConclusion
    };
    upsertSavedDevice(updated);
    setTestDevice(null);
    onShowToast?.(`已更新「${updated.deviceName}」稳定性检测，下次复测：${nextDue}`, 'success');
  };

  const handleCreateRoom = (e: React.FormEvent) => {
    e.preventDefault();
    if (!roomName.trim()) return;
    const today = new Date().toISOString().slice(0, 10);
    const created: RadiationRoomRecord = {
      id: `RAD-RM-${Date.now().toString().slice(-5)}`,
      roomCode: roomCode.trim() || `FS-${Date.now().toString().slice(-3)}`,
      roomName: roomName.trim(),
      buildingFloor: roomFloor.trim() || '门诊医技楼 1F',
      department: roomDept.trim() || '医学影像科',
      roomType: roomType.trim() || '放射诊断机房',
      leadEquivalentWall: roomLead.trim() || '2.0 mmPb',
      leadEquivalentDoor: roomLead.trim() || '2.0 mmPb',
      leadEquivalentWindow: `${roomLead.trim() || '2.0 mmPb'} 铅玻璃`,
      eiaApprovalNo: roomEia.trim() || '待录入环评批复号',
      lastShieldingTestDate: today,
      nextShieldingTestDate: addMonthsToDate(today, 12),
      shieldingAgency: '山东省职业卫生与放射防护检测中心',
      shieldingConclusion: '合格',
      interlockCheckedDate: today,
      interlockStatus: '正常'
    };
    const nextList = [created, ...rooms];
    setRooms(nextList);
    saveRadiationRooms(nextList);
    setIsAddRoomOpen(false);
    setRoomCode('');
    setRoomName('');
    setRoomFloor('');
    setRoomEia('');
    onShowToast?.(`已新增辐射场所「${created.roomName}」`, 'success');
  };

  const handleSaveRoomShielding = (e: React.FormEvent) => {
    e.preventDefault();
    if (!shieldRoom) return;
    const nextDue = addMonthsToDate(shieldDate, 12);
    const nextList = rooms.map(r =>
      r.id === shieldRoom.id
        ? { ...r, lastShieldingTestDate: shieldDate, nextShieldingTestDate: nextDue, shieldingConclusion: shieldConclusion, interlockCheckedDate: shieldDate, interlockStatus: '正常' as const }
        : r
    );
    setRooms(nextList);
    saveRadiationRooms(nextList);
    setShieldRoom(null);
    onShowToast?.(`已登记机房「${shieldRoom.roomName}」年度屏蔽防护检测`, 'success');
  };

  const handleSaveLicense = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editLicense) return;
    const due = getDueStatus(licExpiry, 60);
    const nextList = licenses.map(l =>
      l.id === editLicense.id
        ? {
            ...l,
            licenseNo: licNo.trim() || l.licenseNo,
            expiryDate: licExpiry || l.expiryDate,
            scopeSummary: licScope.trim() || l.scopeSummary,
            status: (due.level === 'overdue' ? '已过期' : due.level === 'due_soon' ? '临期延续' : '有效') as RadiationLicenseRecord['status']
          }
        : l
    );
    setLicenses(nextList);
    saveRadiationLicenses(nextList);
    setEditLicense(null);
    onShowToast?.(`已更新${editLicense.licenseName}档案信息`, 'success');
  };

  const handleCreateDose = (e: React.FormEvent) => {
    e.preventDefault();
    if (!doseStaffName.trim()) return;
    const annual = Number(doseAnnualVal) || 0;
    const created: RadiationStaffDoseRecord = {
      id: `DOSE-${Date.now().toString().slice(-5)}`,
      staffName: doseStaffName.trim(),
      employeeNo: `WL-FS-${Date.now().toString().slice(-3)}`,
      department: doseDept.trim() || '医学影像科',
      roleTitle: doseRole.trim() || '放射技师',
      radiologyCertNo: doseCertNo.trim() || '待补充证号',
      lastHealthExamDate: new Date().toISOString().slice(0, 10),
      nextHealthExamDate: doseNextHealth,
      latestQuarter: '2026年Q4',
      quarterDoseMsV: Number(doseQuarterVal) || 0,
      annualCumulativeDoseMsV: annual,
      annualLimitMsV: 20,
      status: annual >= 5 ? '关注(超调查水平)' : '正常'
    };
    const nextList = [created, ...staffDoses];
    setStaffDoses(nextList);
    saveRadiationStaffDoses(nextList);
    setIsAddDoseOpen(false);
    setDoseStaffName('');
    setDoseCertNo('');
    onShowToast?.(`已登记放射工作人员「${created.staffName}」剂量与体检档案`, 'success');
  };

  const handleExportCsv = () => {
    if (subTab === 'devices') {
      exportRowsToCsv(
        `射线装置合规台账_${new Date().toISOString().slice(0, 10)}.csv`,
        ['射线装置名称', '类别', '规格型号', '出厂编号', '所属科室', '所在辐射场所', '最大管电压(kV)', '最大管电流(mA)', '生态备案状态', '检测标准', '下次稳定性检测到期', '结论'],
        filteredDevices.map(d => [
          d.deviceName, d.deviceClass, d.model, d.sn, d.department, d.roomName,
          d.maxVoltageKv, d.maxCurrentMa, d.ecoFilingStatus, d.stabilityTestStandard,
          d.nextStabilityTestDate, d.stabilityConclusion
        ])
      );
    } else if (subTab === 'rooms') {
      exportRowsToCsv(
        `放射机房与辐射场所台账_${new Date().toISOString().slice(0, 10)}.csv`,
        ['场所编码', '机房名称', '楼宇位置', '所属科室', '墙体铅当量', '防护门铅当量', '环评/三同时批复号', '上次防护检测', '下次检测到期', '门机联锁状态'],
        filteredRooms.map(r => [
          r.roomCode, r.roomName, r.buildingFloor, r.department, r.leadEquivalentWall,
          r.leadEquivalentDoor, r.eiaApprovalNo, r.lastShieldingTestDate, r.nextShieldingTestDate, r.interlockStatus
        ])
      );
    } else {
      exportRowsToCsv(
        `放射工作人员个人剂量与体检台账_${new Date().toISOString().slice(0, 10)}.csv`,
        ['姓名', '科室', '岗位', '放射工作人员证号', '最近监测季度', '本季剂量(mSv)', '年累计剂量(mSv)', '年限值(mSv)', '职业体检到期日'],
        filteredDoses.map(s => [
          s.staffName, s.department, s.roleTitle, s.radiologyCertNo, s.latestQuarter,
          s.quarterDoseMsV, s.annualCumulativeDoseMsV, s.annualLimitMsV, s.nextHealthExamDate
        ])
      );
    }
    onShowToast?.('已导出射线装置与辐射场所迎检清单 CSV', 'success');
  };

  return (
    <div className="flex-1 min-h-0 h-full w-full flex flex-col gap-3.5 overflow-hidden">
      {/* 顶部监管概览与KPI带 */}
      <div className="bg-[var(--app-surface)] rounded-2xl border border-[var(--app-border)] p-4 shrink-0 flex flex-col gap-3">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="flex items-center gap-2.5 flex-wrap">
              <h2 className="text-base font-semibold text-[var(--app-text)] tracking-tight">
                射线装置与辐射场所监管中心
              </h2>
              <span className="text-xs text-[var(--app-text-muted)]">
                生态环境部 & 卫健委放射卫生双口径 · 影像医械主档自动联动
              </span>
            </div>
            <p className="text-xs text-[var(--app-text-secondary)] mt-1">
              覆盖 II/III 类射线装置（自动联动 CT/DR/DSA/C臂/CBCT 等医疗器械）、放射诊疗机房屏蔽防护、辐射与放射双许可证及放射人员个人剂量监测。
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0 flex-wrap">
            <button
              type="button"
              onClick={handleExportCsv}
              className="px-3 py-1.5 text-xs font-medium text-[var(--app-text)] border border-[var(--app-border)] rounded-lg hover:bg-[var(--app-surface-subtle)] cursor-pointer flex items-center gap-1.5"
            >
              <Download className="w-3.5 h-3.5" />
              <span>导出迎检清单</span>
            </button>
            <button
              type="button"
              onClick={() => {
                if (subTab === 'staff_doses') setIsAddDoseOpen(true);
                else setIsAddRoomOpen(true);
              }}
              className="px-3.5 py-1.5 text-xs font-semibold text-white bg-[var(--app-accent-solid)] rounded-lg hover:opacity-92 cursor-pointer flex items-center gap-1.5"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>{subTab === 'staff_doses' ? '登记放射人员剂量' : '新增辐射机房/场所'}</span>
            </button>
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 pt-2.5 border-t border-[var(--app-border-subtle)]">
          <div>
            <div className="text-xs text-[var(--app-text-muted)]">联动射线装置</div>
            <div className="text-xl font-semibold text-[var(--app-text)] font-mono tabular-nums mt-0.5">
              {mergedDevices.length}
              <span className="text-xs font-normal text-[var(--app-text-muted)] ml-1">台 (II类 {metrics.classIICount})</span>
            </div>
          </div>
          <div>
            <div className="text-xs text-[var(--app-text-muted)]">在管放射机房场所</div>
            <div className="text-xl font-semibold text-[var(--app-text)] font-mono tabular-nums mt-0.5">
              {rooms.length}
              <span className="text-xs font-normal text-[var(--app-text-muted)] ml-1">间</span>
            </div>
          </div>
          <div>
            <div className="text-xs text-[var(--app-text-muted)]">稳定性检测临期/超期</div>
            <div className={`text-xl font-semibold font-mono tabular-nums mt-0.5 ${metrics.deviceWarnCount > 0 ? 'text-rose-600' : 'text-emerald-600'}`}>
              {metrics.deviceWarnCount}
              <span className="text-xs font-normal text-[var(--app-text-muted)] ml-1">台</span>
            </div>
          </div>
          <div>
            <div className="text-xs text-[var(--app-text-muted)]">场所防护/双证预警</div>
            <div className={`text-xl font-semibold font-mono tabular-nums mt-0.5 ${metrics.roomWarnCount + metrics.licenseWarnCount > 0 ? 'text-amber-600' : 'text-emerald-600'}`}>
              {metrics.roomWarnCount + metrics.licenseWarnCount}
              <span className="text-xs font-normal text-[var(--app-text-muted)] ml-1">项</span>
            </div>
          </div>
          <div>
            <div className="text-xs text-[var(--app-text-muted)]">人员剂量/体检关注</div>
            <div className={`text-xl font-semibold font-mono tabular-nums mt-0.5 ${metrics.doseWarnCount > 0 ? 'text-amber-600' : 'text-emerald-600'}`}>
              {metrics.doseWarnCount}
              <span className="text-xs font-normal text-[var(--app-text-muted)] ml-1">人</span>
            </div>
          </div>
        </div>
      </div>

      {/* 主数据区域 */}
      <div className="bg-[var(--app-surface)] rounded-2xl border border-[var(--app-border)] flex-1 min-h-0 flex flex-col overflow-hidden">
        <div className="px-4 py-3 border-b border-[var(--app-border-subtle)] flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 shrink-0">
          <div className="flex items-center gap-1 p-1 bg-[var(--app-surface-subtle)] rounded-xl overflow-x-auto no-scrollbar">
            {[
              { key: 'devices', label: `射线装置台账 (${mergedDevices.length})` },
              { key: 'rooms', label: `放射机房与场所 (${rooms.length})` },
              { key: 'licenses', label: `核心双证照 (${licenses.length})` },
              { key: 'staff_doses', label: `放射人员剂量与体检 (${staffDoses.length})` }
            ].map(tab => (
              <button
                key={tab.key}
                type="button"
                onClick={() => { setSubTab(tab.key as RadiationSubTab); setCurrentPage(1); }}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium transition cursor-pointer whitespace-nowrap ${
                  subTab === tab.key
                    ? 'bg-[var(--app-surface)] text-[var(--app-accent)] font-semibold shadow-2xs'
                    : 'text-[var(--app-text-secondary)] hover:text-[var(--app-text)]'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          {subTab !== 'licenses' && (
            <div className="flex items-center gap-2">
              {subTab === 'devices' && (
                <select
                  value={classFilter}
                  onChange={e => { setClassFilter(e.target.value as 'all' | RadiationDeviceClass); setCurrentPage(1); }}
                  className="px-2.5 py-1.5 text-xs bg-[var(--app-surface-subtle)] border border-[var(--app-border)] rounded-lg text-[var(--app-text)] cursor-pointer"
                >
                  <option value="all">全部射线装置类别</option>
                  <option value="II类射线装置">II 类射线装置</option>
                  <option value="III类射线装置">III 类射线装置</option>
                </select>
              )}
              <div className="relative min-w-[200px]">
                <Search className="w-3.5 h-3.5 text-[var(--app-text-muted)] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  value={keyword}
                  onChange={e => { setKeyword(e.target.value); setCurrentPage(1); }}
                  placeholder="检索装置、机房、科室或批复号..."
                  className="w-full pl-8 pr-3 py-1.5 text-xs bg-[var(--app-surface-subtle)] border border-[var(--app-border)] rounded-lg text-[var(--app-text)]"
                />
              </div>
            </div>
          )}
        </div>

        {/* 独立滚动内容区 */}
        <div className="flex-1 min-h-0 overflow-auto relative panoramic-scrollbar">
          {subTab === 'devices' && (
            <table className="w-full text-left text-xs border-collapse min-w-[1080px]">
              <thead className="sticky top-0 z-10">
                <tr>
                  <th className="py-2.5 px-4 whitespace-nowrap">射线装置名称 / 型号 SN</th>
                  <th className="py-2.5 px-3 whitespace-nowrap">射线类别 / 管压管流</th>
                  <th className="py-2.5 px-3 whitespace-nowrap">所属科室与安装机房</th>
                  <th className="py-2.5 px-3 whitespace-nowrap">生态环境备案与质控规范</th>
                  <th className="py-2.5 px-3 whitespace-nowrap">稳定性检测到期</th>
                  <th className="py-2.5 px-3 whitespace-nowrap">结论</th>
                  <th className="py-2.5 px-4 text-right whitespace-nowrap">操作</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--app-border-subtle)]">
                {filteredDevices.slice(pageStart, pageEnd).map(d => {
                  const due = getDueStatus(d.nextStabilityTestDate, 30);
                  const linkedEq = d.linkedEquipmentId ? equipmentMap.get(d.linkedEquipmentId) : undefined;
                  return (
                    <tr key={d.id} className="hover:bg-[var(--app-surface-subtle)]/70 transition-colors">
                      <td className="py-3 px-4 max-w-[280px]">
                        <div className="font-medium text-[var(--app-text)] truncate" title={d.deviceName}>{d.deviceName}</div>
                        <div className="text-[11px] text-[var(--app-text-muted)] font-mono tabular-nums mt-0.5 truncate">
                          {d.model} · SN: {d.sn}
                        </div>
                      </td>
                      <td className="py-3 px-3 whitespace-nowrap">
                        <div className={`font-semibold ${d.deviceClass === 'II类射线装置' ? 'text-amber-600' : 'text-[var(--app-text)]'}`}>
                          {d.deviceClass}
                        </div>
                        <div className="text-[11px] text-[var(--app-text-muted)] font-mono tabular-nums mt-0.5">
                          {d.maxVoltageKv} kV / {d.maxCurrentMa} mA
                        </div>
                      </td>
                      <td className="py-3 px-3">
                        <div className="text-[var(--app-text)] whitespace-nowrap">{d.department}</div>
                        <div className="text-[11px] text-[var(--app-text-muted)] truncate max-w-[190px] mt-0.5">{d.roomName}</div>
                      </td>
                      <td className="py-3 px-3">
                        <div className="text-[var(--app-text)] whitespace-nowrap">{d.ecoFilingStatus}</div>
                        <div className="text-[11px] text-[var(--app-text-muted)] truncate max-w-[190px] mt-0.5">{d.stabilityTestStandard}</div>
                      </td>
                      <td className="py-3 px-3 whitespace-nowrap">
                        <div className="font-mono tabular-nums text-[var(--app-text)]">{d.nextStabilityTestDate}</div>
                        <div className={`text-[11px] font-medium flex items-center gap-1 mt-0.5 ${due.level === 'overdue' ? 'text-rose-600' : due.level === 'due_soon' ? 'text-amber-600' : 'text-emerald-600'}`}>
                          {due.level === 'normal' ? <CheckCircle2 className="w-3 h-3" /> : <AlertTriangle className="w-3 h-3" />}
                          <span>{due.label}</span>
                        </div>
                      </td>
                      <td className="py-3 px-3 whitespace-nowrap">
                        <span className={`font-semibold ${d.stabilityConclusion === '合格' ? 'text-emerald-600' : 'text-rose-600'}`}>
                          {d.stabilityConclusion}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-2.5">
                          <button
                            type="button"
                            onClick={() => {
                              setTestDevice(d);
                              setTestDate(new Date().toISOString().slice(0, 10));
                              setTestConclusion(d.stabilityConclusion);
                              setTestRoomName(d.roomName);
                              setTestClass(d.deviceClass);
                            }}
                            className="text-xs font-medium text-[var(--app-accent)] hover:underline cursor-pointer inline-flex items-center gap-1"
                          >
                            <ClipboardCheck className="w-3.5 h-3.5" />
                            <span>登记检测</span>
                          </button>
                          {linkedEq && (
                            <button
                              type="button"
                              onClick={() => onSelectDeviceDetail(linkedEq)}
                              className="text-xs font-medium text-[var(--app-text-secondary)] hover:text-[var(--app-text)] cursor-pointer inline-flex items-center gap-1"
                              title="穿透查看医疗器械主台账档案"
                            >
                              <span>医械主档</span>
                              <ExternalLink className="w-3 h-3" />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}

          {subTab === 'rooms' && (
            <table className="w-full text-left text-xs border-collapse min-w-[1040px]">
              <thead className="sticky top-0 z-10">
                <tr>
                  <th className="py-2.5 px-4 whitespace-nowrap">机房编号 / 辐射场所名称</th>
                  <th className="py-2.5 px-3 whitespace-nowrap">科室与物理位置</th>
                  <th className="py-2.5 px-3 whitespace-nowrap">铅当量屏蔽参数 (墙/门/窗)</th>
                  <th className="py-2.5 px-3 whitespace-nowrap">环评 / 三同时验收文号</th>
                  <th className="py-2.5 px-3 whitespace-nowrap">年度场所防护检测</th>
                  <th className="py-2.5 px-3 whitespace-nowrap">门机联锁巡检</th>
                  <th className="py-2.5 px-4 text-right whitespace-nowrap">操作</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--app-border-subtle)]">
                {filteredRooms.slice(pageStart, pageEnd).map(r => {
                  const due = getDueStatus(r.nextShieldingTestDate, 30);
                  return (
                    <tr key={r.id} className="hover:bg-[var(--app-surface-subtle)]/70 transition-colors">
                      <td className="py-3 px-4">
                        <div className="font-medium text-[var(--app-text)]">{r.roomName}</div>
                        <div className="text-[11px] text-[var(--app-text-muted)] font-mono tabular-nums mt-0.5">
                          {r.roomCode} · {r.roomType}
                        </div>
                      </td>
                      <td className="py-3 px-3">
                        <div className="text-[var(--app-text)] whitespace-nowrap">{r.department}</div>
                        <div className="text-[11px] text-[var(--app-text-muted)] mt-0.5">{r.buildingFloor}</div>
                      </td>
                      <td className="py-3 px-3 whitespace-nowrap font-mono tabular-nums">
                        <div className="text-[var(--app-text)]">墙 {r.leadEquivalentWall} / 门 {r.leadEquivalentDoor}</div>
                        <div className="text-[11px] text-[var(--app-text-muted)] mt-0.5">观察窗 {r.leadEquivalentWindow}</div>
                      </td>
                      <td className="py-3 px-3 whitespace-nowrap font-mono tabular-nums text-[var(--app-text)]">
                        {r.eiaApprovalNo}
                      </td>
                      <td className="py-3 px-3 whitespace-nowrap">
                        <div className="font-mono tabular-nums text-[var(--app-text)]">{r.nextShieldingTestDate}</div>
                        <div className={`text-[11px] font-medium mt-0.5 ${due.level === 'overdue' ? 'text-rose-600' : due.level === 'due_soon' ? 'text-amber-600' : 'text-emerald-600'}`}>
                          {due.label} · {r.shieldingConclusion}
                        </div>
                      </td>
                      <td className="py-3 px-3 whitespace-nowrap">
                        <div className={`font-medium ${r.interlockStatus === '正常' ? 'text-emerald-600' : 'text-rose-600'}`}>
                          {r.interlockStatus}
                        </div>
                        <div className="text-[11px] text-[var(--app-text-muted)] font-mono tabular-nums">{r.interlockCheckedDate}</div>
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => {
                            setShieldRoom(r);
                            setShieldDate(new Date().toISOString().slice(0, 10));
                            setShieldConclusion('合格');
                          }}
                          className="text-xs font-medium text-[var(--app-accent)] hover:underline cursor-pointer"
                        >
                          登记防护检测
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}

          {subTab === 'licenses' && (
            <div className="p-5 grid grid-cols-1 lg:grid-cols-2 gap-4">
              {licenses.map(lic => {
                const expDue = getDueStatus(lic.expiryDate, 60);
                return (
                  <div key={lic.id} className="rounded-2xl border border-[var(--app-border)] bg-[var(--app-surface-subtle)]/40 p-5 flex flex-col justify-between gap-4">
                    <div className="space-y-2.5">
                      <div className="flex items-start justify-between gap-3">
                        <div className="flex items-center gap-2.5">
                          <ShieldCheck className="w-5 h-5 text-[var(--app-accent)] shrink-0" />
                          <div>
                            <h3 className="text-sm font-semibold text-[var(--app-text)]">{lic.licenseName}</h3>
                            <div className="text-xs text-[var(--app-text-muted)] font-mono tabular-nums mt-0.5">{lic.licenseNo}</div>
                          </div>
                        </div>
                        <span className={`text-xs font-semibold whitespace-nowrap ${expDue.level === 'overdue' ? 'text-rose-600' : expDue.level === 'due_soon' ? 'text-amber-600' : 'text-emerald-600'}`}>
                          {expDue.label}
                        </span>
                      </div>

                      <div className="text-xs text-[var(--app-text-secondary)] leading-relaxed pt-2 border-t border-[var(--app-border-subtle)]">
                        <div><span className="text-[var(--app-text-muted)]">发证机关：</span>{lic.issuingAuthority}</div>
                        <div className="mt-1.5"><span className="text-[var(--app-text-muted)]">许可范围：</span>{lic.scopeSummary}</div>
                        {lic.notes && <div className="mt-1.5 text-[var(--app-text-muted)]">备注：{lic.notes}</div>}
                      </div>

                      <div className="grid grid-cols-3 gap-2 pt-2 text-xs font-mono tabular-nums">
                        <div>
                          <div className="text-[11px] text-[var(--app-text-muted)]">发证日期</div>
                          <div className="text-[var(--app-text)] font-medium mt-0.5">{lic.issueDate}</div>
                        </div>
                        <div>
                          <div className="text-[11px] text-[var(--app-text-muted)]">有效期至</div>
                          <div className="text-[var(--app-text)] font-semibold mt-0.5">{lic.expiryDate}</div>
                        </div>
                        <div>
                          <div className="text-[11px] text-[var(--app-text-muted)]">下次年度评估</div>
                          <div className="text-[var(--app-text)] font-medium mt-0.5">{lic.nextAnnualCheckDate}</div>
                        </div>
                      </div>
                    </div>

                    <div className="flex justify-end pt-3 border-t border-[var(--app-border-subtle)]">
                      <button
                        type="button"
                        onClick={() => {
                          setEditLicense(lic);
                          setLicNo(lic.licenseNo);
                          setLicExpiry(lic.expiryDate);
                          setLicScope(lic.scopeSummary);
                        }}
                        className="px-3.5 py-1.5 text-xs font-medium text-[var(--app-accent)] border border-[var(--app-border)] bg-[var(--app-surface)] hover:bg-[var(--app-surface-subtle)] rounded-lg cursor-pointer"
                      >
                        更新证照 / 延续效期
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {subTab === 'staff_doses' && (
            <table className="w-full text-left text-xs border-collapse min-w-[960px]">
              <thead className="sticky top-0 z-10">
                <tr>
                  <th className="py-2.5 px-4 whitespace-nowrap">姓名 / 工号</th>
                  <th className="py-2.5 px-3 whitespace-nowrap">科室与放射岗位</th>
                  <th className="py-2.5 px-3 whitespace-nowrap">放射工作人员证号</th>
                  <th className="py-2.5 px-3 whitespace-nowrap">最近季度个人剂量</th>
                  <th className="py-2.5 px-3 whitespace-nowrap">年累计剂量 / 国家限值</th>
                  <th className="py-2.5 px-3 whitespace-nowrap">职业健康体检到期</th>
                  <th className="py-2.5 px-4 text-right whitespace-nowrap">监测状态</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--app-border-subtle)]">
                {filteredDoses.slice(pageStart, pageEnd).map(s => {
                  const healthDue = getDueStatus(s.nextHealthExamDate, 60);
                  const overInvestigate = s.annualCumulativeDoseMsV >= 5;
                  return (
                    <tr key={s.id} className="hover:bg-[var(--app-surface-subtle)]/70 transition-colors">
                      <td className="py-3 px-4 whitespace-nowrap">
                        <div className="font-medium text-[var(--app-text)]">{s.staffName}</div>
                        <div className="text-[11px] text-[var(--app-text-muted)] font-mono tabular-nums">{s.employeeNo}</div>
                      </td>
                      <td className="py-3 px-3">
                        <div className="text-[var(--app-text)]">{s.department}</div>
                        <div className="text-[11px] text-[var(--app-text-muted)]">{s.roleTitle}</div>
                      </td>
                      <td className="py-3 px-3 font-mono tabular-nums text-[var(--app-text)] whitespace-nowrap">{s.radiologyCertNo}</td>
                      <td className="py-3 px-3 font-mono tabular-nums whitespace-nowrap">
                        <div className="text-[var(--app-text)]">{s.quarterDoseMsV.toFixed(2)} mSv</div>
                        <div className="text-[11px] text-[var(--app-text-muted)]">{s.latestQuarter}</div>
                      </td>
                      <td className="py-3 px-3 font-mono tabular-nums whitespace-nowrap">
                        <span className={`font-semibold ${overInvestigate ? 'text-amber-600' : 'text-[var(--app-text)]'}`}>
                          {s.annualCumulativeDoseMsV.toFixed(2)} mSv
                        </span>
                        <span className="text-[var(--app-text-muted)]"> / {s.annualLimitMsV} mSv</span>
                      </td>
                      <td className="py-3 px-3 whitespace-nowrap">
                        <div className="font-mono tabular-nums text-[var(--app-text)]">{s.nextHealthExamDate}</div>
                        <div className={`text-[11px] font-medium mt-0.5 ${healthDue.level === 'overdue' ? 'text-rose-600' : healthDue.level === 'due_soon' ? 'text-amber-600' : 'text-emerald-600'}`}>
                          {healthDue.label}
                        </div>
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        <span className={`font-semibold ${overInvestigate || healthDue.level !== 'normal' ? 'text-amber-600' : 'text-emerald-600'}`}>
                          {overInvestigate ? '超院内调查水平' : healthDue.level !== 'normal' ? '体检临期提醒' : '监测正常'}
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>

        {subTab !== 'licenses' && (
          <Pagination
            currentPage={currentPage}
            pageSize={pageSize}
            totalCount={activeTotalCount}
            onPageChange={setCurrentPage}
            onPageSizeChange={size => { setPageSize(size); setCurrentPage(1); }}
          />
        )}
      </div>

      {/* 射线装置稳定性检测登记弹窗 */}
      {testDevice && (
        <div className="fixed inset-0 z-50 bg-black/45 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-[var(--app-surface)] border border-[var(--app-border)] rounded-2xl w-full max-w-md overflow-hidden shadow-xl">
            <div className="px-5 py-3.5 border-b border-[var(--app-border)] flex items-center justify-between">
              <h3 className="text-sm font-semibold text-[var(--app-text)]">登记射线装置稳定性检测与场所关联</h3>
              <button type="button" onClick={() => setTestDevice(null)} className="p-1 text-[var(--app-text-muted)] cursor-pointer"><X className="w-4 h-4" /></button>
            </div>
            <form onSubmit={handleSaveStabilityTest} className="p-5 space-y-3 text-xs">
              <div className="font-medium text-[var(--app-text)]">{testDevice.deviceName}</div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[var(--app-text-secondary)] mb-1">射线装置类别</label>
                  <select value={testClass} onChange={e => setTestClass(e.target.value as RadiationDeviceClass)} className="w-full px-3 py-2 rounded-lg border border-[var(--app-border)] bg-[var(--app-surface-subtle)] text-[var(--app-text)]">
                    <option value="II类射线装置">II 类射线装置</option>
                    <option value="III类射线装置">III 类射线装置</option>
                  </select>
                </div>
                <div>
                  <label className="block text-[var(--app-text-secondary)] mb-1">本次检测日期</label>
                  <input type="date" required value={testDate} onChange={e => setTestDate(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-[var(--app-border)] bg-[var(--app-surface-subtle)] text-[var(--app-text)] font-mono" />
                </div>
              </div>
              <div>
                <label className="block text-[var(--app-text-secondary)] mb-1">关联辐射机房/场所</label>
                <input value={testRoomName} onChange={e => setTestRoomName(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-[var(--app-border)] bg-[var(--app-surface-subtle)] text-[var(--app-text)]" />
              </div>
              <div>
                <label className="block text-[var(--app-text-secondary)] mb-1">稳定性检测结论</label>
                <select value={testConclusion} onChange={e => setTestConclusion(e.target.value as RadiationDeviceProfile['stabilityConclusion'])} className="w-full px-3 py-2 rounded-lg border border-[var(--app-border)] bg-[var(--app-surface-subtle)] text-[var(--app-text)]">
                  <option value="合格">合格</option>
                  <option value="需复测">需复测</option>
                  <option value="超期停用">超期停用</option>
                </select>
              </div>
              <div className="pt-2 border-t border-[var(--app-border)] flex justify-end gap-2">
                <button type="button" onClick={() => setTestDevice(null)} className="px-3.5 py-1.5 rounded-lg border border-[var(--app-border)] text-[var(--app-text-secondary)] cursor-pointer">取消</button>
                <button type="submit" className="px-4 py-1.5 rounded-lg bg-[var(--app-accent-solid)] text-white font-semibold cursor-pointer">保存更新</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* 新增放射机房/辐射场所弹窗 */}
      {isAddRoomOpen && (
        <div className="fixed inset-0 z-50 bg-black/45 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-[var(--app-surface)] border border-[var(--app-border)] rounded-2xl w-full max-w-lg overflow-hidden shadow-xl">
            <div className="px-5 py-3.5 border-b border-[var(--app-border)] flex items-center justify-between">
              <h3 className="text-sm font-semibold text-[var(--app-text)]">新增放射机房与辐射场所档案</h3>
              <button type="button" onClick={() => setIsAddRoomOpen(false)} className="p-1 text-[var(--app-text-muted)] cursor-pointer"><X className="w-4 h-4" /></button>
            </div>
            <form onSubmit={handleCreateRoom} className="p-5 space-y-3 text-xs">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[var(--app-text-secondary)] mb-1">场所编号</label>
                  <input value={roomCode} onChange={e => setRoomCode(e.target.value)} placeholder="如 FS-CT-02" className="w-full px-3 py-2 rounded-lg border border-[var(--app-border)] bg-[var(--app-surface-subtle)] text-[var(--app-text)] font-mono" />
                </div>
                <div>
                  <label className="block text-[var(--app-text-secondary)] mb-1">所属科室</label>
                  <input value={roomDept} onChange={e => setRoomDept(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-[var(--app-border)] bg-[var(--app-surface-subtle)] text-[var(--app-text)]" />
                </div>
                <div className="col-span-2">
                  <label className="block text-[var(--app-text-secondary)] mb-1">辐射场所/机房名称 *</label>
                  <input required value={roomName} onChange={e => setRoomName(e.target.value)} placeholder="如：急诊楼 1F 急诊CT机房" className="w-full px-3 py-2 rounded-lg border border-[var(--app-border)] bg-[var(--app-surface-subtle)] text-[var(--app-text)]" />
                </div>
                <div>
                  <label className="block text-[var(--app-text-secondary)] mb-1">楼宇楼层</label>
                  <input value={roomFloor} onChange={e => setRoomFloor(e.target.value)} placeholder="如：急诊楼 1F 西侧" className="w-full px-3 py-2 rounded-lg border border-[var(--app-border)] bg-[var(--app-surface-subtle)] text-[var(--app-text)]" />
                </div>
                <div>
                  <label className="block text-[var(--app-text-secondary)] mb-1">场所类型</label>
                  <input value={roomType} onChange={e => setRoomType(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-[var(--app-border)] bg-[var(--app-surface-subtle)] text-[var(--app-text)]" />
                </div>
                <div>
                  <label className="block text-[var(--app-text-secondary)] mb-1">设计铅当量 (墙/门/窗)</label>
                  <input value={roomLead} onChange={e => setRoomLead(e.target.value)} placeholder="如 3.0 mmPb" className="w-full px-3 py-2 rounded-lg border border-[var(--app-border)] bg-[var(--app-surface-subtle)] text-[var(--app-text)] font-mono" />
                </div>
                <div>
                  <label className="block text-[var(--app-text-secondary)] mb-1">环评/三同时验收文号</label>
                  <input value={roomEia} onChange={e => setRoomEia(e.target.value)} placeholder="如 日环审(五)〔2025〕xx号" className="w-full px-3 py-2 rounded-lg border border-[var(--app-border)] bg-[var(--app-surface-subtle)] text-[var(--app-text)] font-mono" />
                </div>
              </div>
              <div className="pt-2 border-t border-[var(--app-border)] flex justify-end gap-2">
                <button type="button" onClick={() => setIsAddRoomOpen(false)} className="px-3.5 py-1.5 rounded-lg border border-[var(--app-border)] text-[var(--app-text-secondary)] cursor-pointer">取消</button>
                <button type="submit" className="px-4 py-1.5 rounded-lg bg-[var(--app-accent-solid)] text-white font-semibold cursor-pointer">保存场所</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* 机房屏蔽防护检测弹窗 */}
      {shieldRoom && (
        <div className="fixed inset-0 z-50 bg-black/45 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-[var(--app-surface)] border border-[var(--app-border)] rounded-2xl w-full max-w-sm overflow-hidden shadow-xl">
            <div className="px-5 py-3.5 border-b border-[var(--app-border)] flex items-center justify-between">
              <h3 className="text-sm font-semibold text-[var(--app-text)]">登记机房年度防护检测</h3>
              <button type="button" onClick={() => setShieldRoom(null)} className="p-1 text-[var(--app-text-muted)] cursor-pointer"><X className="w-4 h-4" /></button>
            </div>
            <form onSubmit={handleSaveRoomShielding} className="p-5 space-y-3 text-xs">
              <div className="font-medium text-[var(--app-text)]">{shieldRoom.roomName}</div>
              <div>
                <label className="block text-[var(--app-text-secondary)] mb-1">检测日期</label>
                <input type="date" required value={shieldDate} onChange={e => setShieldDate(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-[var(--app-border)] bg-[var(--app-surface-subtle)] text-[var(--app-text)] font-mono" />
              </div>
              <div>
                <label className="block text-[var(--app-text-secondary)] mb-1">场所防护检测结论</label>
                <select value={shieldConclusion} onChange={e => setShieldConclusion(e.target.value as RadiationRoomRecord['shieldingConclusion'])} className="w-full px-3 py-2 rounded-lg border border-[var(--app-border)] bg-[var(--app-surface-subtle)] text-[var(--app-text)]">
                  <option value="合格">合格 (联锁与铅屏蔽达标)</option>
                  <option value="限期整改">限期整改</option>
                  <option value="超期">超期</option>
                </select>
              </div>
              <div className="pt-2 border-t border-[var(--app-border)] flex justify-end gap-2">
                <button type="button" onClick={() => setShieldRoom(null)} className="px-3.5 py-1.5 rounded-lg border border-[var(--app-border)] text-[var(--app-text-secondary)] cursor-pointer">取消</button>
                <button type="submit" className="px-4 py-1.5 rounded-lg bg-[var(--app-accent-solid)] text-white font-semibold cursor-pointer">保存结论</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* 更新双许可证弹窗 */}
      {editLicense && (
        <div className="fixed inset-0 z-50 bg-black/45 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-[var(--app-surface)] border border-[var(--app-border)] rounded-2xl w-full max-w-md overflow-hidden shadow-xl">
            <div className="px-5 py-3.5 border-b border-[var(--app-border)] flex items-center justify-between">
              <h3 className="text-sm font-semibold text-[var(--app-text)]">更新{editLicense.licenseName}</h3>
              <button type="button" onClick={() => setEditLicense(null)} className="p-1 text-[var(--app-text-muted)] cursor-pointer"><X className="w-4 h-4" /></button>
            </div>
            <form onSubmit={handleSaveLicense} className="p-5 space-y-3 text-xs">
              <div>
                <label className="block text-[var(--app-text-secondary)] mb-1">许可证编号</label>
                <input value={licNo} onChange={e => setLicNo(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-[var(--app-border)] bg-[var(--app-surface-subtle)] text-[var(--app-text)] font-mono" />
              </div>
              <div>
                <label className="block text-[var(--app-text-secondary)] mb-1">有效期至</label>
                <input type="date" value={licExpiry} onChange={e => setLicExpiry(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-[var(--app-border)] bg-[var(--app-surface-subtle)] text-[var(--app-text)] font-mono" />
              </div>
              <div>
                <label className="block text-[var(--app-text-secondary)] mb-1">许可种类与范围</label>
                <textarea rows={3} value={licScope} onChange={e => setLicScope(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-[var(--app-border)] bg-[var(--app-surface-subtle)] text-[var(--app-text)]" />
              </div>
              <div className="pt-2 border-t border-[var(--app-border)] flex justify-end gap-2">
                <button type="button" onClick={() => setEditLicense(null)} className="px-3.5 py-1.5 rounded-lg border border-[var(--app-border)] text-[var(--app-text-secondary)] cursor-pointer">取消</button>
                <button type="submit" className="px-4 py-1.5 rounded-lg bg-[var(--app-accent-solid)] text-white font-semibold cursor-pointer">保存证照</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* 登记放射人员剂量弹窗 */}
      {isAddDoseOpen && (
        <div className="fixed inset-0 z-50 bg-black/45 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-[var(--app-surface)] border border-[var(--app-border)] rounded-2xl w-full max-w-md overflow-hidden shadow-xl">
            <div className="px-5 py-3.5 border-b border-[var(--app-border)] flex items-center justify-between">
              <h3 className="text-sm font-semibold text-[var(--app-text)]">登记放射人员个人剂量与体检</h3>
              <button type="button" onClick={() => setIsAddDoseOpen(false)} className="p-1 text-[var(--app-text-muted)] cursor-pointer"><X className="w-4 h-4" /></button>
            </div>
            <form onSubmit={handleCreateDose} className="p-5 space-y-3 text-xs">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[var(--app-text-secondary)] mb-1">姓名 *</label>
                  <input required value={doseStaffName} onChange={e => setDoseStaffName(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-[var(--app-border)] bg-[var(--app-surface-subtle)] text-[var(--app-text)]" />
                </div>
                <div>
                  <label className="block text-[var(--app-text-secondary)] mb-1">所属科室</label>
                  <input value={doseDept} onChange={e => setDoseDept(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-[var(--app-border)] bg-[var(--app-surface-subtle)] text-[var(--app-text)]" />
                </div>
                <div>
                  <label className="block text-[var(--app-text-secondary)] mb-1">放射岗位</label>
                  <input value={doseRole} onChange={e => setDoseRole(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-[var(--app-border)] bg-[var(--app-surface-subtle)] text-[var(--app-text)]" />
                </div>
                <div>
                  <label className="block text-[var(--app-text-secondary)] mb-1">放射工作人员证号</label>
                  <input value={doseCertNo} onChange={e => setDoseCertNo(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-[var(--app-border)] bg-[var(--app-surface-subtle)] text-[var(--app-text)] font-mono" />
                </div>
                <div>
                  <label className="block text-[var(--app-text-secondary)] mb-1">本季剂量 (mSv)</label>
                  <input type="number" step="0.01" value={doseQuarterVal} onChange={e => setDoseQuarterVal(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-[var(--app-border)] bg-[var(--app-surface-subtle)] text-[var(--app-text)] font-mono" />
                </div>
                <div>
                  <label className="block text-[var(--app-text-secondary)] mb-1">年累计剂量 (mSv)</label>
                  <input type="number" step="0.01" value={doseAnnualVal} onChange={e => setDoseAnnualVal(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-[var(--app-border)] bg-[var(--app-surface-subtle)] text-[var(--app-text)] font-mono" />
                </div>
                <div className="col-span-2">
                  <label className="block text-[var(--app-text-secondary)] mb-1">下次职业健康体检到期日</label>
                  <input type="date" value={doseNextHealth} onChange={e => setDoseNextHealth(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-[var(--app-border)] bg-[var(--app-surface-subtle)] text-[var(--app-text)] font-mono" />
                </div>
              </div>
              <div className="pt-2 border-t border-[var(--app-border)] flex justify-end gap-2">
                <button type="button" onClick={() => setIsAddDoseOpen(false)} className="px-3.5 py-1.5 rounded-lg border border-[var(--app-border)] text-[var(--app-text-secondary)] cursor-pointer">取消</button>
                <button type="submit" className="px-4 py-1.5 rounded-lg bg-[var(--app-accent-solid)] text-white font-semibold cursor-pointer">保存档案</button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
