import React, { useMemo, useState } from 'react';
import {
  Wind,
  Plus,
  Download,
  CheckCircle2,
  AlertTriangle,
  Search,
  ClipboardCheck,
  X
} from 'lucide-react';
import {
  LaminarAnnualInspectionRecord,
  LaminarFilterStageKey,
  LaminarTopologyRoom,
  MedicalEquipment
} from '../../types';
import { LaminarAirflowHealthDashboard } from '../LaminarAirflowHealthDashboard';
import {
  deriveLaminarTopologyRooms,
  evaluateOperatingRoomsTopologyHealth
} from '../../utils/laminarFilterUtils';
import {
  loadLaminarAnnualInspections,
  saveLaminarAnnualInspections,
  getDueStatus,
  addMonthsToDate,
  exportRowsToCsv
} from '../../utils/specialRegulatoryStore';
import { Pagination } from '../Pagination';

interface LaminarManagementViewProps {
  equipmentList: MedicalEquipment[];
  laminarRooms?: LaminarTopologyRoom[];
  onOpenFilterScan?: (device: MedicalEquipment, preselectedStages?: LaminarFilterStageKey[]) => void;
  onOpenExportQr?: () => void;
  onSelectDeviceDetail?: (device: MedicalEquipment, initialTab?: 'laminar_filters' | 'basic') => void;
  onNavigateToNonMedicalLedger?: () => void;
  onTopologySaved?: (rooms: LaminarTopologyRoom[], updatedEquipmentList: MedicalEquipment[], message: string) => void;
  onUnitCreated?: (unit: MedicalEquipment, updatedEquipmentList: MedicalEquipment[], updatedRooms: LaminarTopologyRoom[], message: string) => void;
  onUnitEquipmentUpdated?: (updatedUnit: MedicalEquipment, message: string) => void;
  onShowToast?: (message: string, type?: 'success' | 'warning' | 'error' | 'info') => void;
}

type LaminarSubTab = 'filter_health' | 'room_ledger' | 'annual_inspection';

export const LaminarManagementView: React.FC<LaminarManagementViewProps> = ({
  equipmentList,
  laminarRooms,
  onOpenFilterScan,
  onOpenExportQr,
  onSelectDeviceDetail,
  onNavigateToNonMedicalLedger,
  onTopologySaved,
  onUnitCreated,
  onUnitEquipmentUpdated,
  onShowToast
}) => {
  const [subTab, setSubTab] = useState<LaminarSubTab>('filter_health');
  const [inspections, setInspections] = useState<LaminarAnnualInspectionRecord[]>(() => loadLaminarAnnualInspections());
  const [keyword, setKeyword] = useState('');
  const [gradeFilter, setGradeFilter] = useState<string>('all');
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);

  // Inspection creation modal
  const [isAddInspOpen, setIsAddInspOpen] = useState(false);
  const [inspRoomName, setInspRoomName] = useState('');
  const [inspDept, setInspDept] = useState('麻醉手术科');
  const [inspGrade, setInspGrade] = useState<LaminarAnnualInspectionRecord['cleanlinessGrade']>('千级(II级)');
  const [inspDate, setInspDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [inspAgency, setInspAgency] = useState('山东省建筑工程质量检验检测中心 (CMA)');
  const [inspReportNo, setInspReportNo] = useState('');
  const [inspPressure, setInspPressure] = useState('11.5');
  const [inspTemp, setInspTemp] = useState('22.5 ℃');
  const [inspHumidity, setInspHumidity] = useState('50 %');
  const [inspAirRate, setInspAirRate] = useState('30 次/h');
  const [inspConclusion, setInspConclusion] = useState<LaminarAnnualInspectionRecord['conclusion']>('合格');
  const [inspNotes, setInspNotes] = useState('');

  const effectiveRooms = useMemo(
    () => deriveLaminarTopologyRooms(equipmentList, laminarRooms),
    [equipmentList, laminarRooms]
  );

  const roomHealthList = useMemo(
    () => evaluateOperatingRoomsTopologyHealth(effectiveRooms, equipmentList),
    [effectiveRooms, equipmentList]
  );

  const inspectionAlertCount = useMemo(() => {
    return inspections.filter(r => {
      const due = getDueStatus(r.nextDueDate, 30);
      return due.level === 'overdue' || due.level === 'due_soon' || r.conclusion !== '合格';
    }).length;
  }, [inspections]);

  const filteredRooms = useMemo(() => {
    const q = keyword.trim().toLowerCase();
    return roomHealthList.filter(item => {
      if (gradeFilter !== 'all' && item.room.cleanlinessGrade !== gradeFilter) return false;
      if (q) {
        const hay = `${item.room.roomName} ${item.room.floor || ''} ${item.room.cleanlinessGrade} ${item.circulatingUnit?.name || ''} ${item.freshAirUnit?.name || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [roomHealthList, gradeFilter, keyword]);

  const filteredInspections = useMemo(() => {
    const q = keyword.trim().toLowerCase();
    return inspections.filter(r => {
      if (gradeFilter !== 'all' && r.cleanlinessGrade !== gradeFilter) return false;
      if (q) {
        const hay = `${r.roomName} ${r.department} ${r.reportNo} ${r.agencyName} ${r.conclusion}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [inspections, gradeFilter, keyword]);

  const pagedRooms = useMemo(() => {
    const start = (currentPage - 1) * pageSize;
    return filteredRooms.slice(start, start + pageSize);
  }, [filteredRooms, currentPage, pageSize]);

  const pagedInspections = useMemo(() => {
    const start = (currentPage - 1) * pageSize;
    return filteredInspections.slice(start, start + pageSize);
  }, [filteredInspections, currentPage, pageSize]);

  const handleSaveInspection = (e: React.FormEvent) => {
    e.preventDefault();
    if (!inspRoomName.trim()) return;
    const nextDue = addMonthsToDate(inspDate, 12);
    const newRec: LaminarAnnualInspectionRecord = {
      id: `LAM-INSP-${Date.now().toString().slice(-5)}`,
      roomId: `RM-${Date.now().toString().slice(-4)}`,
      roomName: inspRoomName.trim(),
      department: inspDept.trim() || '麻醉手术科',
      cleanlinessGrade: inspGrade,
      testDate: inspDate,
      nextDueDate: nextDue,
      agencyName: inspAgency.trim() || 'CMA第三方检测机构',
      reportNo: inspReportNo.trim() || `CMA-${inspDate.replace(/-/g, '')}`,
      pressureDiffPa: Number(inspPressure) || 10,
      temperatureRange: inspTemp.trim() || '22.5 ℃',
      humidityRange: inspHumidity.trim() || '50 %',
      airChangeRate: inspAirRate.trim() || '28 次/h',
      particleResult: inspConclusion === '不合格' ? '不合格' : '合格',
      settlingBacteriaResult: inspConclusion === '不合格' ? '不合格' : '合格',
      conclusion: inspConclusion,
      notes: inspNotes.trim() || undefined
    };
    const nextList = [newRec, ...inspections];
    setInspections(nextList);
    saveLaminarAnnualInspections(nextList);
    setIsAddInspOpen(false);
    setInspRoomName('');
    setInspReportNo('');
    setInspNotes('');
    onShowToast?.(`已登记「${newRec.roomName}」年度洁净室综合检测报告`, 'success');
  };

  const handleExportInspections = () => {
    exportRowsToCsv(
      `层流洁净室年度检测台账_${new Date().toISOString().slice(0, 10)}.csv`,
      ['洁净室/手术间', '所属科室', '洁净等级', '检测日期', '下次复检到期', '检测机构', '报告编号', '静压差(Pa)', '温度', '湿度', '换气/风速', '尘埃粒子', '沉降菌', '综合结论'],
      filteredInspections.map(r => [
        r.roomName,
        r.department,
        r.cleanlinessGrade,
        r.testDate,
        r.nextDueDate,
        r.agencyName,
        r.reportNo,
        r.pressureDiffPa,
        r.temperatureRange,
        r.humidityRange,
        r.airChangeRate,
        r.particleResult,
        r.settlingBacteriaResult,
        r.conclusion
      ])
    );
    onShowToast?.(`已导出 ${filteredInspections.length} 条洁净室检测台账`, 'success');
  };

  return (
    <div className="flex-1 min-h-0 h-full w-full flex flex-col gap-3 overflow-hidden">
      {/* 顶层三合一导航切换条 */}
      <div className="bg-[var(--app-surface)] rounded-2xl border border-[var(--app-border)] px-4 py-3 shrink-0 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-8 h-8 rounded-xl bg-[var(--app-surface-subtle)] border border-[var(--app-border-subtle)] flex items-center justify-center text-[var(--app-accent)] shrink-0">
            <Wind className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h2 className="text-sm font-semibold text-[var(--app-text)] tracking-tight">
                层流净化手术间与洁净区域专项管理
              </h2>
              <span className="text-xs text-[var(--app-text-muted)] hidden sm:inline">
                GB 50333 非医专项设施独立监管
              </span>
            </div>
          </div>
        </div>

        <div className="flex items-center gap-1 p-1 bg-[var(--app-surface-subtle)] rounded-xl">
          <button
            type="button"
            onClick={() => setSubTab('filter_health')}
            className={`px-3 py-1.5 rounded-lg text-xs font-medium transition cursor-pointer whitespace-nowrap ${
              subTab === 'filter_health'
                ? 'bg-[var(--app-surface)] text-[var(--app-accent)] font-semibold shadow-2xs'
                : 'text-[var(--app-text-secondary)] hover:text-[var(--app-text)]'
            }`}
          >
            滤网健康看板与扫码更换
          </button>
          <button
            type="button"
            onClick={() => { setSubTab('room_ledger'); setCurrentPage(1); }}
            className={`px-3 py-1.5 rounded-lg text-xs font-medium transition cursor-pointer whitespace-nowrap ${
              subTab === 'room_ledger'
                ? 'bg-[var(--app-surface)] text-[var(--app-accent)] font-semibold shadow-2xs'
                : 'text-[var(--app-text-secondary)] hover:text-[var(--app-text)]'
            }`}
          >
            洁净手术间台账 ({roomHealthList.length})
          </button>
          <button
            type="button"
            onClick={() => { setSubTab('annual_inspection'); setCurrentPage(1); }}
            className={`px-3 py-1.5 rounded-lg text-xs font-medium transition cursor-pointer whitespace-nowrap ${
              subTab === 'annual_inspection'
                ? 'bg-[var(--app-surface)] text-[var(--app-accent)] font-semibold shadow-2xs'
                : 'text-[var(--app-text-secondary)] hover:text-[var(--app-text)]'
            }`}
          >
            压差与洁净度检测 ({inspections.length}
            {inspectionAlertCount > 0 ? ` · ${inspectionAlertCount}预警` : ''})
          </button>
        </div>
      </div>

      {/* 子视图 1: 完整保留原有滤网健康看板、拓扑与扫码存证工作台 */}
      {subTab === 'filter_health' && (
        <div className="flex-1 min-h-0 overflow-y-auto panoramic-scrollbar pr-0.5">
          <LaminarAirflowHealthDashboard
            equipmentList={equipmentList}
            laminarRooms={laminarRooms}
            onOpenFilterScan={onOpenFilterScan}
            onOpenExportQr={onOpenExportQr}
            onSelectDeviceDetail={onSelectDeviceDetail}
            onNavigateToLedger={onNavigateToNonMedicalLedger}
            onTopologySaved={onTopologySaved}
            onUnitCreated={onUnitCreated}
            onUnitEquipmentUpdated={onUnitEquipmentUpdated}
            compactHeader
          />
        </div>
      )}

      {/* 子视图 2: 洁净手术间与区域独立台账 */}
      {subTab === 'room_ledger' && (
        <div className="bg-[var(--app-surface)] rounded-2xl border border-[var(--app-border)] flex-1 min-h-0 flex flex-col overflow-hidden">
          <div className="px-4 py-3 border-b border-[var(--app-border-subtle)] flex flex-wrap items-center justify-between gap-2.5 shrink-0">
            <div className="flex items-center gap-2.5 flex-wrap flex-1">
              <div className="relative min-w-[220px] max-w-sm flex-1">
                <Search className="w-4 h-4 text-[var(--app-text-muted)] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  value={keyword}
                  onChange={e => { setKeyword(e.target.value); setCurrentPage(1); }}
                  placeholder="检索手术间名称、楼层或关联循环/新风机组..."
                  className="w-full pl-9 pr-3 py-1.5 text-xs bg-[var(--app-surface-subtle)] border border-[var(--app-border)] rounded-lg text-[var(--app-text)]"
                />
              </div>
              <select
                value={gradeFilter}
                onChange={e => { setGradeFilter(e.target.value); setCurrentPage(1); }}
                className="px-2.5 py-1.5 text-xs bg-[var(--app-surface-subtle)] border border-[var(--app-border)] rounded-lg text-[var(--app-text)] cursor-pointer"
              >
                <option value="all">全部洁净等级</option>
                <option value="百级(I级)">百级 (I级)</option>
                <option value="千级(II级)">千级 (II级)</option>
                <option value="万级(III级)">万级 (III级)</option>
                <option value="十万级(IV级)">十万级 (IV级)</option>
              </select>
            </div>
            <button
              type="button"
              onClick={() => {
                setInspRoomName(filteredRooms[0]?.room.roomName || '');
                setIsAddInspOpen(true);
              }}
              className="px-3 py-1.5 text-xs font-semibold text-white bg-[var(--app-accent-solid)] rounded-lg hover:opacity-92 cursor-pointer flex items-center gap-1.5"
            >
              <ClipboardCheck className="w-3.5 h-3.5" />
              <span>登记年度检测</span>
            </button>
          </div>

          <div className="flex-1 min-h-0 overflow-auto relative panoramic-scrollbar">
            <table className="w-full text-left text-xs border-collapse min-w-[960px]">
              <thead className="sticky top-0 z-10">
                <tr>
                  <th className="py-2.5 px-4 whitespace-nowrap">手术间 / 洁净区域</th>
                  <th className="py-2.5 px-3 whitespace-nowrap">洁净等级</th>
                  <th className="py-2.5 px-3 whitespace-nowrap">关联新风机组 (MAU)</th>
                  <th className="py-2.5 px-3 whitespace-nowrap">关联循环机组 (RCU)</th>
                  <th className="py-2.5 px-3 whitespace-nowrap">最近滤网到期</th>
                  <th className="py-2.5 px-3 whitespace-nowrap">年度综合检测</th>
                  <th className="py-2.5 px-4 text-right whitespace-nowrap">操作</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--app-border-subtle)]">
                {pagedRooms.map(item => {
                  const latestInsp = inspections.find(r => r.roomName.includes(item.room.roomName) || item.room.roomName.includes(r.roomName.slice(0, 3)));
                  const targetUnit = item.circulatingUnit || item.terminalUnit || item.freshAirUnit;
                  return (
                    <tr key={item.room.id} className="hover:bg-[var(--app-surface-subtle)]/70 transition-colors">
                      <td className="py-3 px-4">
                        <div className="font-medium text-[var(--app-text)]">{item.room.roomName}</div>
                        <div className="text-[11px] text-[var(--app-text-muted)] mt-0.5">
                          {item.room.floor || '外科大楼 5F 洁净手术部'} · {item.room.notes || '正压洁净控制'}
                        </div>
                      </td>
                      <td className="py-3 px-3 whitespace-nowrap font-medium text-[var(--app-text)]">
                        {item.room.cleanlinessGrade}
                      </td>
                      <td className="py-3 px-3">
                        <div className="text-[var(--app-text)] truncate max-w-[180px]">{item.freshAirUnit?.name || '共享主新风'}</div>
                      </td>
                      <td className="py-3 px-3">
                        <div className="text-[var(--app-text)] truncate max-w-[180px]">{item.circulatingUnit?.name || '独立末端机组'}</div>
                      </td>
                      <td className="py-3 px-3 whitespace-nowrap">
                        <span
                          className={`font-medium font-mono tabular-nums ${
                            item.healthLevel === 'red'
                              ? 'text-rose-600'
                              : item.healthLevel === 'yellow'
                              ? 'text-amber-600'
                              : 'text-emerald-600'
                          }`}
                        >
                          {item.healthLevel === 'red' ? '红警需立即处置' : item.healthLevel === 'yellow' ? '30天内待更换' : '三级滤网正常'}
                        </span>
                      </td>
                      <td className="py-3 px-3 whitespace-nowrap">
                        {latestInsp ? (
                          <div>
                            <div className="text-[var(--app-text)] font-mono tabular-nums">
                              压差 {latestInsp.pressureDiffPa} Pa · {latestInsp.conclusion}
                            </div>
                            <div className="text-[11px] text-[var(--app-text-muted)] font-mono tabular-nums">
                              复检到期: {latestInsp.nextDueDate}
                            </div>
                          </div>
                        ) : (
                          <span className="text-[var(--app-text-muted)]">待补充第三方报告</span>
                        )}
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-2.5">
                          {targetUnit && onOpenFilterScan && (
                            <button
                              type="button"
                              onClick={() => onOpenFilterScan(targetUnit)}
                              className="text-xs font-medium text-[var(--app-accent)] hover:underline cursor-pointer"
                            >
                              更换滤网
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => {
                              setInspRoomName(item.room.roomName);
                              setInspGrade(item.room.cleanlinessGrade);
                              setIsAddInspOpen(true);
                            }}
                            className="text-xs font-medium text-[var(--app-text-secondary)] hover:text-[var(--app-text)] cursor-pointer"
                          >
                            登记检测
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          <Pagination
            currentPage={currentPage}
            pageSize={pageSize}
            totalCount={filteredRooms.length}
            onPageChange={setCurrentPage}
            onPageSizeChange={size => { setPageSize(size); setCurrentPage(1); }}
          />
        </div>
      )}

      {/* 子视图 3: 压差/温湿度/尘埃粒子/沉降菌年度第三方检测台账 */}
      {subTab === 'annual_inspection' && (
        <div className="bg-[var(--app-surface)] rounded-2xl border border-[var(--app-border)] flex-1 min-h-0 flex flex-col overflow-hidden">
          <div className="px-4 py-3 border-b border-[var(--app-border-subtle)] flex flex-wrap items-center justify-between gap-2.5 shrink-0">
            <div className="flex items-center gap-2.5 flex-wrap flex-1">
              <div className="relative min-w-[220px] max-w-sm flex-1">
                <Search className="w-4 h-4 text-[var(--app-text-muted)] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  value={keyword}
                  onChange={e => { setKeyword(e.target.value); setCurrentPage(1); }}
                  placeholder="检索洁净室、报告编号、检测机构..."
                  className="w-full pl-9 pr-3 py-1.5 text-xs bg-[var(--app-surface-subtle)] border border-[var(--app-border)] rounded-lg text-[var(--app-text)]"
                />
              </div>
              <select
                value={gradeFilter}
                onChange={e => { setGradeFilter(e.target.value); setCurrentPage(1); }}
                className="px-2.5 py-1.5 text-xs bg-[var(--app-surface-subtle)] border border-[var(--app-border)] rounded-lg text-[var(--app-text)] cursor-pointer"
              >
                <option value="all">全部洁净等级</option>
                <option value="百级(I级)">百级 (I级)</option>
                <option value="千级(II级)">千级 (II级)</option>
                <option value="万级(III级)">万级 (III级)</option>
                <option value="十万级(IV级)">十万级 (IV级)</option>
              </select>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleExportInspections}
                className="px-3 py-1.5 text-xs font-medium text-[var(--app-text)] border border-[var(--app-border)] rounded-lg hover:bg-[var(--app-surface-subtle)] cursor-pointer flex items-center gap-1.5"
              >
                <Download className="w-3.5 h-3.5" />
                <span>导出检测台账</span>
              </button>
              <button
                type="button"
                onClick={() => setIsAddInspOpen(true)}
                className="px-3 py-1.5 text-xs font-semibold text-white bg-[var(--app-accent-solid)] rounded-lg hover:opacity-92 cursor-pointer flex items-center gap-1.5"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>新增年度检测报告</span>
              </button>
            </div>
          </div>

          <div className="flex-1 min-h-0 overflow-auto relative panoramic-scrollbar">
            <table className="w-full text-left text-xs border-collapse min-w-[1040px]">
              <thead className="sticky top-0 z-10">
                <tr>
                  <th className="py-2.5 px-4 whitespace-nowrap">洁净手术间 / 区域</th>
                  <th className="py-2.5 px-3 whitespace-nowrap">等级 / 科室</th>
                  <th className="py-2.5 px-3 whitespace-nowrap">静压差 / 换气风速</th>
                  <th className="py-2.5 px-3 whitespace-nowrap">温湿度实测</th>
                  <th className="py-2.5 px-3 whitespace-nowrap">粒子 / 沉降菌</th>
                  <th className="py-2.5 px-3 whitespace-nowrap">CMA检测机构 / 报告号</th>
                  <th className="py-2.5 px-3 whitespace-nowrap">复检到期倒计时</th>
                  <th className="py-2.5 px-4 text-right whitespace-nowrap">结论</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--app-border-subtle)]">
                {pagedInspections.map(rec => {
                  const due = getDueStatus(rec.nextDueDate, 30);
                  return (
                    <tr key={rec.id} className="hover:bg-[var(--app-surface-subtle)]/70 transition-colors">
                      <td className="py-3 px-4">
                        <div className="font-medium text-[var(--app-text)]">{rec.roomName}</div>
                        {rec.notes && <div className="text-[11px] text-[var(--app-text-muted)] mt-0.5 truncate max-w-[240px]">{rec.notes}</div>}
                      </td>
                      <td className="py-3 px-3 whitespace-nowrap">
                        <div className="font-medium text-[var(--app-text)]">{rec.cleanlinessGrade}</div>
                        <div className="text-[11px] text-[var(--app-text-muted)]">{rec.department}</div>
                      </td>
                      <td className="py-3 px-3 whitespace-nowrap font-mono tabular-nums">
                        <div className="text-[var(--app-text)]">+{rec.pressureDiffPa} Pa</div>
                        <div className="text-[11px] text-[var(--app-text-muted)]">{rec.airChangeRate}</div>
                      </td>
                      <td className="py-3 px-3 whitespace-nowrap font-mono tabular-nums text-[var(--app-text)]">
                        {rec.temperatureRange} / {rec.humidityRange}
                      </td>
                      <td className="py-3 px-3 whitespace-nowrap">
                        <span className="text-emerald-600 font-medium">
                          粒子:{rec.particleResult} · 菌落:{rec.settlingBacteriaResult}
                        </span>
                      </td>
                      <td className="py-3 px-3">
                        <div className="text-[var(--app-text)] truncate max-w-[200px]">{rec.agencyName}</div>
                        <div className="text-[11px] text-[var(--app-text-muted)] font-mono tabular-nums">{rec.reportNo} · {rec.testDate}</div>
                      </td>
                      <td className="py-3 px-3 whitespace-nowrap">
                        <div className="font-mono tabular-nums text-[var(--app-text)]">{rec.nextDueDate}</div>
                        <div
                          className={`text-[11px] font-medium flex items-center gap-1 mt-0.5 ${
                            due.level === 'overdue' ? 'text-rose-600' : due.level === 'due_soon' ? 'text-amber-600' : 'text-emerald-600'
                          }`}
                        >
                          {due.level === 'overdue' || due.level === 'due_soon' ? (
                            <AlertTriangle className="w-3 h-3" />
                          ) : (
                            <CheckCircle2 className="w-3 h-3" />
                          )}
                          <span>{due.label}</span>
                        </div>
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        <span
                          className={`font-semibold ${
                            rec.conclusion === '合格' ? 'text-emerald-600' : rec.conclusion === '限期整改' ? 'text-amber-600' : 'text-rose-600'
                          }`}
                        >
                          {rec.conclusion}
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          <Pagination
            currentPage={currentPage}
            pageSize={pageSize}
            totalCount={filteredInspections.length}
            onPageChange={setCurrentPage}
            onPageSizeChange={size => { setPageSize(size); setCurrentPage(1); }}
          />
        </div>
      )}

      {/* 新增洁净室第三方检测记录弹窗 */}
      {isAddInspOpen && (
        <div className="fixed inset-0 z-50 bg-black/45 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-[var(--app-surface)] border border-[var(--app-border)] rounded-2xl w-full max-w-lg overflow-hidden shadow-xl">
            <div className="px-5 py-3.5 border-b border-[var(--app-border)] flex items-center justify-between">
              <h3 className="text-sm font-semibold text-[var(--app-text)]">登记洁净室压差与综合性能检测报告</h3>
              <button type="button" onClick={() => setIsAddInspOpen(false)} className="p-1 text-[var(--app-text-muted)] hover:text-[var(--app-text)] cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleSaveInspection} className="p-5 space-y-3 text-xs">
              <div className="grid grid-cols-2 gap-3">
                <div className="col-span-2">
                  <label className="block text-[var(--app-text-secondary)] mb-1">洁净手术间/区域名称 *</label>
                  <input
                    required
                    value={inspRoomName}
                    onChange={e => setInspRoomName(e.target.value)}
                    placeholder="如：4号千级洁净手术间"
                    className="w-full px-3 py-2 rounded-lg border border-[var(--app-border)] bg-[var(--app-surface-subtle)] text-[var(--app-text)]"
                  />
                </div>
                <div>
                  <label className="block text-[var(--app-text-secondary)] mb-1">所属科室</label>
                  <input
                    value={inspDept}
                    onChange={e => setInspDept(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-[var(--app-border)] bg-[var(--app-surface-subtle)] text-[var(--app-text)]"
                  />
                </div>
                <div>
                  <label className="block text-[var(--app-text-secondary)] mb-1">洁净等级</label>
                  <select
                    value={inspGrade}
                    onChange={e => setInspGrade(e.target.value as LaminarAnnualInspectionRecord['cleanlinessGrade'])}
                    className="w-full px-3 py-2 rounded-lg border border-[var(--app-border)] bg-[var(--app-surface-subtle)] text-[var(--app-text)]"
                  >
                    <option value="百级(I级)">百级(I级)</option>
                    <option value="千级(II级)">千级(II级)</option>
                    <option value="万级(III级)">万级(III级)</option>
                    <option value="十万级(IV级)">十万级(IV级)</option>
                  </select>
                </div>
                <div>
                  <label className="block text-[var(--app-text-secondary)] mb-1">检测日期 *</label>
                  <input
                    type="date"
                    required
                    value={inspDate}
                    onChange={e => setInspDate(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-[var(--app-border)] bg-[var(--app-surface-subtle)] text-[var(--app-text)] font-mono"
                  />
                </div>
                <div>
                  <label className="block text-[var(--app-text-secondary)] mb-1">静压差实测 (Pa)</label>
                  <input
                    type="number"
                    step="0.1"
                    value={inspPressure}
                    onChange={e => setInspPressure(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-[var(--app-border)] bg-[var(--app-surface-subtle)] text-[var(--app-text)] font-mono"
                  />
                </div>
                <div>
                  <label className="block text-[var(--app-text-secondary)] mb-1">实测温度 / 湿度</label>
                  <div className="flex gap-2">
                    <input value={inspTemp} onChange={e => setInspTemp(e.target.value)} className="w-1/2 px-2.5 py-2 rounded-lg border border-[var(--app-border)] bg-[var(--app-surface-subtle)] text-[var(--app-text)] font-mono" />
                    <input value={inspHumidity} onChange={e => setInspHumidity(e.target.value)} className="w-1/2 px-2.5 py-2 rounded-lg border border-[var(--app-border)] bg-[var(--app-surface-subtle)] text-[var(--app-text)] font-mono" />
                  </div>
                </div>
                <div>
                  <label className="block text-[var(--app-text-secondary)] mb-1">换气次数 / 截面风速</label>
                  <input value={inspAirRate} onChange={e => setInspAirRate(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-[var(--app-border)] bg-[var(--app-surface-subtle)] text-[var(--app-text)] font-mono" />
                </div>
                <div className="col-span-2">
                  <label className="block text-[var(--app-text-secondary)] mb-1">CMA 第三方检测机构</label>
                  <input value={inspAgency} onChange={e => setInspAgency(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-[var(--app-border)] bg-[var(--app-surface-subtle)] text-[var(--app-text)]" />
                </div>
                <div>
                  <label className="block text-[var(--app-text-secondary)] mb-1">报告编号</label>
                  <input value={inspReportNo} onChange={e => setInspReportNo(e.target.value)} placeholder="如 SDJZ-JJ-2026-xxxx" className="w-full px-3 py-2 rounded-lg border border-[var(--app-border)] bg-[var(--app-surface-subtle)] text-[var(--app-text)] font-mono" />
                </div>
                <div>
                  <label className="block text-[var(--app-text-secondary)] mb-1">综合判定结论</label>
                  <select
                    value={inspConclusion}
                    onChange={e => setInspConclusion(e.target.value as LaminarAnnualInspectionRecord['conclusion'])}
                    className="w-full px-3 py-2 rounded-lg border border-[var(--app-border)] bg-[var(--app-surface-subtle)] text-[var(--app-text)]"
                  >
                    <option value="合格">合格</option>
                    <option value="限期整改">限期整改</option>
                    <option value="不合格">不合格</option>
                  </select>
                </div>
                <div className="col-span-2">
                  <label className="block text-[var(--app-text-secondary)] mb-1">备注说明</label>
                  <input value={inspNotes} onChange={e => setInspNotes(e.target.value)} placeholder="选填" className="w-full px-3 py-2 rounded-lg border border-[var(--app-border)] bg-[var(--app-surface-subtle)] text-[var(--app-text)]" />
                </div>
              </div>
              <div className="pt-3 border-t border-[var(--app-border)] flex justify-end gap-2">
                <button type="button" onClick={() => setIsAddInspOpen(false)} className="px-3.5 py-1.5 rounded-lg border border-[var(--app-border)] text-[var(--app-text-secondary)] cursor-pointer">
                  取消
                </button>
                <button type="submit" className="px-4 py-1.5 rounded-lg bg-[var(--app-accent-solid)] text-white font-semibold cursor-pointer">
                  保存报告
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
