import React, { useMemo, useState } from 'react';
import {
  Search,
  Plus,
  Download,
  CheckCircle2,
  AlertTriangle,
  ExternalLink,
  ClipboardCheck,
  X
} from 'lucide-react';
import {
  MedicalEquipment,
  SafetyAccessoryItem,
  SpecialEquipmentCategory,
  SpecialEquipmentOperator,
  SpecialEquipmentProfile,
  SpecialInspectionRectificationLog
} from '../../types';
import {
  loadSpecialProfiles,
  saveSpecialProfiles,
  loadSafetyAccessories,
  saveSafetyAccessories,
  loadSpecialOperators,
  saveSpecialOperators,
  loadSpecialLogs,
  saveSpecialLogs,
  mergeLinkedSpecialEquipment,
  getDueStatus,
  addMonthsToDate,
  exportRowsToCsv
} from '../../utils/specialRegulatoryStore';
import { Pagination } from '../Pagination';
import { LargeDevicePermitsPanel } from './LargeDevicePermitsPanel';

interface SpecialEquipmentViewProps {
  equipmentList: MedicalEquipment[];
  onSelectDeviceDetail: (device: MedicalEquipment) => void;
  onShowToast?: (message: string, type?: 'success' | 'warning' | 'error' | 'info') => void;
}

type SpecialSubTab = 'devices' | 'accessories' | 'operators' | 'logs' | 'large_permits';

const CATEGORY_LABELS: Record<SpecialEquipmentCategory, string> = {
  sterilizer_vessel: '医用承压灭菌器',
  hyperbaric_chamber: '医用高压氧舱',
  pressure_vessel: '液氧/压力容器',
  pressure_pipeline: '医用气体压力管道',
  elevator: '医用病床梯/电梯'
};

export const SpecialEquipmentView: React.FC<SpecialEquipmentViewProps> = ({
  equipmentList,
  onSelectDeviceDetail,
  onShowToast
}) => {
  const [subTab, setSubTab] = useState<SpecialSubTab>('devices');
  const [savedProfiles, setSavedProfiles] = useState<SpecialEquipmentProfile[]>(() => loadSpecialProfiles());
  const [accessories, setAccessories] = useState<SafetyAccessoryItem[]>(() => loadSafetyAccessories());
  const [operators, setOperators] = useState<SpecialEquipmentOperator[]>(() => loadSpecialOperators());
  const [logs, setLogs] = useState<SpecialInspectionRectificationLog[]>(() => loadSpecialLogs());

  const [keyword, setKeyword] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<'all' | SpecialEquipmentCategory>('all');
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);

  // Modals
  const [inspectProfile, setInspectProfile] = useState<SpecialEquipmentProfile | null>(null);
  const [inspDate, setInspDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [inspCycleMonths, setInspCycleMonths] = useState(12);
  const [inspReportNo, setInspReportNo] = useState('');
  const [inspConclusion, setInspConclusion] = useState<SpecialEquipmentProfile['inspectConclusion']>('合格');
  const [inspSummary, setInspSummary] = useState('');

  const [isAddDeviceOpen, setIsAddDeviceOpen] = useState(false);
  const [newDevName, setNewDevName] = useState('');
  const [newDevCat, setNewDevCat] = useState<SpecialEquipmentCategory>('pressure_vessel');
  const [newDevModel, setNewDevModel] = useState('');
  const [newDevSn, setNewDevSn] = useState('');
  const [newDevDept, setNewDevDept] = useState('消毒供应中心');
  const [newDevRegCert, setNewDevRegCert] = useState('');
  const [newDevNextDate, setNewDevNextDate] = useState(() => addMonthsToDate(new Date().toISOString().slice(0, 10), 12));

  const [calAccessory, setCalAccessory] = useState<SafetyAccessoryItem | null>(null);
  const [calDate, setCalDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [calCertNo, setCalCertNo] = useState('');

  const [isAddAccessoryOpen, setIsAddAccessoryOpen] = useState(false);
  const [newAccType, setNewAccType] = useState<'safety_valve' | 'pressure_gauge'>('safety_valve');
  const [newAccParent, setNewAccParent] = useState('');
  const [newAccDept, setNewAccDept] = useState('消毒供应中心');
  const [newAccCode, setNewAccCode] = useState('');
  const [newAccSpec, setNewAccSpec] = useState('');
  const [newAccRange, setNewAccRange] = useState('');

  const [isAddOperatorOpen, setIsAddOperatorOpen] = useState(false);
  const [newOpName, setNewOpName] = useState('');
  const [newOpDept, setNewOpDept] = useState('消毒供应中心');
  const [newOpCertType, setNewOpCertType] = useState('快开门式压力容器操作 (R1)');
  const [newOpCertNo, setNewOpCertNo] = useState('');
  const [newOpReviewDate, setNewOpReviewDate] = useState(() => addMonthsToDate(new Date().toISOString().slice(0, 10), 48));
  const [newOpPhone, setNewOpPhone] = useState('');

  const equipmentMap = useMemo(() => {
    const map = new Map<string, MedicalEquipment>();
    equipmentList.forEach(eq => map.set(eq.id, eq));
    return map;
  }, [equipmentList]);

  const mergedProfiles = useMemo(
    () => mergeLinkedSpecialEquipment(equipmentList, savedProfiles),
    [equipmentList, savedProfiles]
  );

  const metrics = useMemo(() => {
    const dualTrackCount = mergedProfiles.filter(p => p.isDualTrackMedical).length;
    const overdueDevices = mergedProfiles.filter(p => getDueStatus(p.nextInspectDate, 30).level !== 'normal').length;
    const overdueAccessories = accessories.filter(a => getDueStatus(a.nextCalDate, 30).level !== 'normal').length;
    const reviewOperators = operators.filter(o => getDueStatus(o.nextReviewDate, 60).level !== 'normal').length;
    return { dualTrackCount, overdueDevices, overdueAccessories, reviewOperators };
  }, [mergedProfiles, accessories, operators]);

  const filteredDevices = useMemo(() => {
    const q = keyword.trim().toLowerCase();
    return mergedProfiles.filter(p => {
      if (categoryFilter !== 'all' && p.category !== categoryFilter) return false;
      if (q) {
        const hay = `${p.assetName} ${p.model} ${p.sn} ${p.department} ${p.regCertNo} ${p.registrationCode} ${p.location}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [mergedProfiles, categoryFilter, keyword]);

  const filteredAccessories = useMemo(() => {
    const q = keyword.trim().toLowerCase();
    return accessories.filter(a => {
      if (!q) return true;
      return `${a.parentDeviceName} ${a.codeNo} ${a.specModel} ${a.department} ${a.certNo}`.toLowerCase().includes(q);
    });
  }, [accessories, keyword]);

  const filteredOperators = useMemo(() => {
    const q = keyword.trim().toLowerCase();
    return operators.filter(o => {
      if (!q) return true;
      return `${o.name} ${o.department} ${o.certType} ${o.certNo} ${o.employeeNo}`.toLowerCase().includes(q);
    });
  }, [operators, keyword]);

  const filteredLogs = useMemo(() => {
    const q = keyword.trim().toLowerCase();
    return logs.filter(l => {
      if (!q) return true;
      return `${l.deviceName} ${l.department} ${l.reportNo} ${l.summary}`.toLowerCase().includes(q);
    });
  }, [logs, keyword]);

  const activeTotalCount =
    subTab === 'devices'
      ? filteredDevices.length
      : subTab === 'accessories'
      ? filteredAccessories.length
      : subTab === 'operators'
      ? filteredOperators.length
      : filteredLogs.length;

  const pageStart = (currentPage - 1) * pageSize;
  const pageEnd = currentPage * pageSize;

  const upsertSavedProfile = (updated: SpecialEquipmentProfile) => {
    const next = [...savedProfiles];
    const idx = next.findIndex(
      p => p.id === updated.id || (updated.linkedEquipmentId && p.linkedEquipmentId === updated.linkedEquipmentId)
    );
    if (idx >= 0) next[idx] = updated;
    else next.unshift(updated);
    setSavedProfiles(next);
    saveSpecialProfiles(next);
  };

  const handleSaveInspection = (e: React.FormEvent) => {
    e.preventDefault();
    if (!inspectProfile) return;
    const nextDate = addMonthsToDate(inspDate, inspCycleMonths);
    const updatedProfile: SpecialEquipmentProfile = {
      ...inspectProfile,
      lastInspectDate: inspDate,
      nextInspectDate: nextDate,
      inspectConclusion: inspConclusion,
      status: inspConclusion === '停用' ? '停用待检' : '在用'
    };
    upsertSavedProfile(updatedProfile);

    const newLog: SpecialInspectionRectificationLog = {
      id: `SPLOG-${Date.now().toString().slice(-5)}`,
      profileId: updatedProfile.id,
      deviceName: updatedProfile.assetName,
      department: updatedProfile.department,
      inspectDate: inspDate,
      agencyName: updatedProfile.inspectionAgency,
      reportNo: inspReportNo.trim() || `RZ-TJJY-${inspDate.replace(/-/g, '')}`,
      findingType: '定期全面检验',
      conclusion: inspConclusion === '合格' ? '合格' : '整改进行中',
      summary: inspSummary.trim() || '特检院定期检验完成，检验结论已归档并同步刷新下次定检到期日。',
      operatorName: updatedProfile.safetyManager || '王建国'
    };
    const nextLogs = [newLog, ...logs];
    setLogs(nextLogs);
    saveSpecialLogs(nextLogs);

    setInspectProfile(null);
    setInspReportNo('');
    setInspSummary('');
    onShowToast?.(`已登记「${updatedProfile.assetName}」特检院定检结论，下次到期：${nextDate}`, 'success');
  };

  const handleCreateDevice = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newDevName.trim()) return;
    const today = new Date().toISOString().slice(0, 10);
    const created: SpecialEquipmentProfile = {
      id: `SP-${Date.now().toString().slice(-6)}`,
      isDualTrackMedical: newDevCat === 'sterilizer_vessel' || newDevCat === 'hyperbaric_chamber',
      assetName: newDevName.trim(),
      model: newDevModel.trim() || '-',
      sn: newDevSn.trim() || `SN-${Date.now().toString().slice(-5)}`,
      manufacturer: '待完善厂家',
      department: newDevDept.trim() || '后勤保障/特种设备组',
      location: newDevDept.trim() || '-',
      category: newDevCat,
      registrationCode: `2110371121${Date.now().toString().slice(-10)}`,
      regCertNo: newDevRegCert.trim() || '待录入使用登记证号',
      inspectionAgency: '日照市特种设备检验科学研究院',
      lastInspectDate: today,
      nextInspectDate: newDevNextDate || addMonthsToDate(today, 12),
      inspectConclusion: '合格',
      safetyManager: '王建国',
      status: '在用'
    };
    upsertSavedProfile(created);
    setIsAddDeviceOpen(false);
    setNewDevName('');
    setNewDevModel('');
    setNewDevSn('');
    setNewDevRegCert('');
    onShowToast?.(`已新增特种设备「${created.assetName}」`, 'success');
  };

  const handleCalibrateAccessory = (e: React.FormEvent) => {
    e.preventDefault();
    if (!calAccessory) return;
    const months = calAccessory.accessoryType === 'pressure_gauge' ? 6 : 12;
    const nextDue = addMonthsToDate(calDate, months);
    const nextList = accessories.map(a =>
      a.id === calAccessory.id
        ? { ...a, lastCalDate: calDate, nextCalDate: nextDue, certNo: calCertNo.trim() || a.certNo, status: '有效' as const }
        : a
    );
    setAccessories(nextList);
    saveSafetyAccessories(nextList);
    setCalAccessory(null);
    onShowToast?.(`已登记安全附件「${calAccessory.codeNo}」校验，下次到期：${nextDue}`, 'success');
  };

  const handleCreateAccessory = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newAccCode.trim()) return;
    const today = new Date().toISOString().slice(0, 10);
    const months = newAccType === 'pressure_gauge' ? 6 : 12;
    const created: SafetyAccessoryItem = {
      id: `ACC-${Date.now().toString().slice(-5)}`,
      parentProfileId: '',
      parentDeviceName: newAccParent.trim() || '承压特种设备',
      department: newAccDept.trim() || '消毒供应中心',
      accessoryType: newAccType,
      codeNo: newAccCode.trim(),
      specModel: newAccSpec.trim() || '-',
      setPressureOrRange: newAccRange.trim() || (newAccType === 'safety_valve' ? '整定压力 0.25 MPa' : '0 ~ 0.6 MPa'),
      calibrationAgency: newAccType === 'safety_valve' ? '日照市特种设备检验科学研究院' : '日照市计量科学研究院',
      lastCalDate: today,
      nextCalDate: addMonthsToDate(today, months),
      certNo: `CAL-${today.replace(/-/g, '')}`,
      status: '有效'
    };
    const nextList = [created, ...accessories];
    setAccessories(nextList);
    saveSafetyAccessories(nextList);
    setIsAddAccessoryOpen(false);
    setNewAccCode('');
    setNewAccParent('');
    setNewAccSpec('');
    setNewAccRange('');
    onShowToast?.(`已新增安全附件「${created.codeNo}」`, 'success');
  };

  const handleCreateOperator = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newOpName.trim() || !newOpCertNo.trim()) return;
    const created: SpecialEquipmentOperator = {
      id: `OP-${Date.now().toString().slice(-5)}`,
      name: newOpName.trim(),
      employeeNo: `WL-${Date.now().toString().slice(-4)}`,
      department: newOpDept.trim() || '消毒供应中心',
      certType: newOpCertType.trim(),
      certNo: newOpCertNo.trim(),
      issuingAuthority: '日照市市场监督管理局',
      issueDate: new Date().toISOString().slice(0, 10),
      nextReviewDate: newOpReviewDate,
      phone: newOpPhone.trim() || '-',
      status: '持证上岗'
    };
    const nextList = [created, ...operators];
    setOperators(nextList);
    saveSpecialOperators(nextList);
    setIsAddOperatorOpen(false);
    setNewOpName('');
    setNewOpCertNo('');
    setNewOpPhone('');
    onShowToast?.(`已登记特种作业人员「${created.name}」持证档案`, 'success');
  };

  const handleExportCurrent = () => {
    if (subTab === 'devices') {
      exportRowsToCsv(
        `特种设备监管总台账_${new Date().toISOString().slice(0, 10)}.csv`,
        ['设备名称', '监管属性', '特种设备类别', '规格型号', '出厂编号', '所属科室', '使用登记证编号', '20位设备代码', '检验机构', '上次检验', '下次定检到期', '检验结论'],
        filteredDevices.map(p => [
          p.assetName,
          p.isDualTrackMedical ? '医械+特种双轨联动' : '纯非医特种设备',
          CATEGORY_LABELS[p.category],
          p.model,
          p.sn,
          p.department,
          p.regCertNo,
          p.registrationCode,
          p.inspectionAgency,
          p.lastInspectDate,
          p.nextInspectDate,
          p.inspectConclusion
        ])
      );
    } else if (subTab === 'accessories') {
      exportRowsToCsv(
        `特种设备安全附件校验台账_${new Date().toISOString().slice(0, 10)}.csv`,
        ['附件编号', '附件类型', '所属主设备', '所属科室', '规格型号', '整定压力/量程', '校验机构', '证书编号', '上次校验', '下次到期'],
        filteredAccessories.map(a => [
          a.codeNo,
          a.accessoryType === 'safety_valve' ? '安全阀' : '压力表',
          a.parentDeviceName,
          a.department,
          a.specModel,
          a.setPressureOrRange,
          a.calibrationAgency,
          a.certNo,
          a.lastCalDate,
          a.nextCalDate
        ])
      );
    } else if (subTab === 'operators') {
      exportRowsToCsv(
        `特种设备作业人员持证台账_${new Date().toISOString().slice(0, 10)}.csv`,
        ['姓名', '工号', '科室', '作业项目/资格类别', '证书编号', '发证机关', '复审到期日', '联系电话'],
        filteredOperators.map(o => [o.name, o.employeeNo, o.department, o.certType, o.certNo, o.issuingAuthority, o.nextReviewDate, o.phone])
      );
    } else {
      exportRowsToCsv(
        `特种设备定检与整改台账_${new Date().toISOString().slice(0, 10)}.csv`,
        ['检验日期', '设备名称', '科室', '检验类别', '检验机构', '报告编号', '结论', '情况说明'],
        filteredLogs.map(l => [l.inspectDate, l.deviceName, l.department, l.findingType, l.agencyName, l.reportNo, l.conclusion, l.summary])
      );
    }
    onShowToast?.('已导出当前特种设备迎检台账 CSV', 'success');
  };

  return (
    <div className="flex-1 min-h-0 h-full w-full flex flex-col gap-3.5 overflow-hidden">
      {/* 顶部监管概览与KPI带 */}
      <div className="bg-[var(--app-surface)] rounded-2xl border border-[var(--app-border)] p-4 shrink-0 flex flex-col gap-3">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="flex items-center gap-2.5 flex-wrap">
              <h2 className="text-base font-semibold text-[var(--app-text)] tracking-tight">
                特种设备专项安全监管中心
              </h2>
              <span className="text-xs text-[var(--app-text-muted)]">
                市场监管总局 / 特检院迎检口径 · 医械双轨自动联动
              </span>
            </div>
            <p className="text-xs text-[var(--app-text-secondary)] mt-1">
              覆盖承压灭菌器、高压氧舱（与医疗器械主档双向联动）、液氧储罐、医用气体压力管道、医用电梯及安全阀/压力表/作业人员证。
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0 flex-wrap">
            <button
              type="button"
              onClick={handleExportCurrent}
              className="px-3 py-1.5 text-xs font-medium text-[var(--app-text)] border border-[var(--app-border)] rounded-lg hover:bg-[var(--app-surface-subtle)] cursor-pointer flex items-center gap-1.5"
            >
              <Download className="w-3.5 h-3.5" />
              <span>导出迎检清单</span>
            </button>
            <button
              type="button"
              onClick={() => {
                if (subTab === 'accessories') setIsAddAccessoryOpen(true);
                else if (subTab === 'operators') setIsAddOperatorOpen(true);
                else setIsAddDeviceOpen(true);
              }}
              className="px-3.5 py-1.5 text-xs font-semibold text-white bg-[var(--app-accent-solid)] rounded-lg hover:opacity-92 cursor-pointer flex items-center gap-1.5"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>
                {subTab === 'accessories' ? '新增安全附件' : subTab === 'operators' ? '登记持证人员' : '新增特种设备'}
              </span>
            </button>
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 pt-2.5 border-t border-[var(--app-border-subtle)]">
          <div>
            <div className="text-xs text-[var(--app-text-muted)]">在管特种设备</div>
            <div className="text-xl font-semibold text-[var(--app-text)] font-mono tabular-nums mt-0.5">
              {mergedProfiles.length}
              <span className="text-xs font-normal text-[var(--app-text-muted)] ml-1">台/套</span>
            </div>
          </div>
          <div>
            <div className="text-xs text-[var(--app-text-muted)]">医械双轨联动</div>
            <div className="text-xl font-semibold text-[var(--app-accent)] font-mono tabular-nums mt-0.5">
              {metrics.dualTrackCount}
              <span className="text-xs font-normal text-[var(--app-text-muted)] ml-1">台</span>
            </div>
          </div>
          <div>
            <div className="text-xs text-[var(--app-text-muted)]">主体定检临期/超期</div>
            <div className={`text-xl font-semibold font-mono tabular-nums mt-0.5 ${metrics.overdueDevices > 0 ? 'text-rose-600' : 'text-emerald-600'}`}>
              {metrics.overdueDevices}
              <span className="text-xs font-normal text-[var(--app-text-muted)] ml-1">台</span>
            </div>
          </div>
          <div>
            <div className="text-xs text-[var(--app-text-muted)]">安全阀/压力表预警</div>
            <div className={`text-xl font-semibold font-mono tabular-nums mt-0.5 ${metrics.overdueAccessories > 0 ? 'text-amber-600' : 'text-emerald-600'}`}>
              {metrics.overdueAccessories}
              <span className="text-xs font-normal text-[var(--app-text-muted)] ml-1">件</span>
            </div>
          </div>
          <div>
            <div className="text-xs text-[var(--app-text-muted)]">作业人员待复审</div>
            <div className={`text-xl font-semibold font-mono tabular-nums mt-0.5 ${metrics.reviewOperators > 0 ? 'text-amber-600' : 'text-emerald-600'}`}>
              {metrics.reviewOperators}
              <span className="text-xs font-normal text-[var(--app-text-muted)] ml-1">人</span>
            </div>
          </div>
        </div>
      </div>

      {/* 主表格卡片 */}
      <div className="bg-[var(--app-surface)] rounded-2xl border border-[var(--app-border)] flex-1 min-h-0 flex flex-col overflow-hidden">
        {/* 子标签 + 搜索 */}
        <div className="px-4 py-3 border-b border-[var(--app-border-subtle)] flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 shrink-0">
          <div className="flex items-center gap-1 p-1 bg-[var(--app-surface-subtle)] rounded-xl overflow-x-auto no-scrollbar">
            {[
              { key: 'devices', label: `特种设备总台账 (${mergedProfiles.length})` },
              { key: 'large_permits', label: '甲/乙类大型设备配置许可证' },
              { key: 'accessories', label: `安全阀与压力表 (${accessories.length})` },
              { key: 'operators', label: `作业人员持证 (${operators.length})` },
              { key: 'logs', label: `定检与整改记录 (${logs.length})` }
            ].map(tab => (
              <button
                key={tab.key}
                type="button"
                onClick={() => { setSubTab(tab.key as SpecialSubTab); setCurrentPage(1); }}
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

          <div className="flex items-center gap-2">
            {subTab === 'devices' && (
              <select
                value={categoryFilter}
                onChange={e => { setCategoryFilter(e.target.value as 'all' | SpecialEquipmentCategory); setCurrentPage(1); }}
                className="px-2.5 py-1.5 text-xs bg-[var(--app-surface-subtle)] border border-[var(--app-border)] rounded-lg text-[var(--app-text)] cursor-pointer"
              >
                <option value="all">全部特种类别</option>
                {(Object.keys(CATEGORY_LABELS) as SpecialEquipmentCategory[]).map(k => (
                  <option key={k} value={k}>{CATEGORY_LABELS[k]}</option>
                ))}
              </select>
            )}
            <div className="relative min-w-[200px]">
              <Search className="w-3.5 h-3.5 text-[var(--app-text-muted)] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                value={keyword}
                onChange={e => { setKeyword(e.target.value); setCurrentPage(1); }}
                placeholder="检索名称、登记证号、科室..."
                className="w-full pl-8 pr-3 py-1.5 text-xs bg-[var(--app-surface-subtle)] border border-[var(--app-border)] rounded-lg text-[var(--app-text)]"
              />
            </div>
          </div>
        </div>

        {/* 独立滚动表体 */}
        <div className="flex-1 min-h-0 overflow-auto relative panoramic-scrollbar">
          {subTab === 'large_permits' && (
            <LargeDevicePermitsPanel equipmentList={equipmentList} onShowToast={onShowToast} />
          )}

          {subTab === 'devices' && (
            <table className="w-full text-left text-xs border-collapse min-w-[1060px]">
              <thead className="sticky top-0 z-10">
                <tr>
                  <th className="py-2.5 px-4 whitespace-nowrap">特种设备名称 / 规格型号</th>
                  <th className="py-2.5 px-3 whitespace-nowrap">监管口径与类别</th>
                  <th className="py-2.5 px-3 whitespace-nowrap">使用登记证 / 20位设备代码</th>
                  <th className="py-2.5 px-3 whitespace-nowrap">使用科室与场所</th>
                  <th className="py-2.5 px-3 whitespace-nowrap">法定定检到期日</th>
                  <th className="py-2.5 px-3 whitespace-nowrap">检验结论</th>
                  <th className="py-2.5 px-4 text-right whitespace-nowrap">操作</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--app-border-subtle)]">
                {filteredDevices.slice(pageStart, pageEnd).map(p => {
                  const due = getDueStatus(p.nextInspectDate, 30);
                  const linkedEq = p.linkedEquipmentId ? equipmentMap.get(p.linkedEquipmentId) : undefined;
                  return (
                    <tr key={p.id} className="hover:bg-[var(--app-surface-subtle)]/70 transition-colors">
                      <td className="py-3 px-4 max-w-[270px]">
                        <div className="font-medium text-[var(--app-text)] truncate" title={p.assetName}>{p.assetName}</div>
                        <div className="text-[11px] text-[var(--app-text-muted)] font-mono tabular-nums mt-0.5 truncate">
                          {p.model} · SN: {p.sn}
                        </div>
                      </td>
                      <td className="py-3 px-3 whitespace-nowrap">
                        <div className="font-medium text-[var(--app-text)]">{CATEGORY_LABELS[p.category]}</div>
                        <div className={`text-[11px] mt-0.5 ${p.isDualTrackMedical ? 'text-[var(--app-accent)] font-medium' : 'text-[var(--app-text-muted)]'}`}>
                          {p.isDualTrackMedical ? '医械+特种 双轨联动' : '纯非医特种设施'}
                        </div>
                      </td>
                      <td className="py-3 px-3 whitespace-nowrap font-mono tabular-nums">
                        <div className="text-[var(--app-text)]">{p.regCertNo}</div>
                        <div className="text-[11px] text-[var(--app-text-muted)] mt-0.5">{p.registrationCode}</div>
                      </td>
                      <td className="py-3 px-3">
                        <div className="text-[var(--app-text)] whitespace-nowrap">{p.department}</div>
                        <div className="text-[11px] text-[var(--app-text-muted)] truncate max-w-[170px] mt-0.5">{p.location}</div>
                      </td>
                      <td className="py-3 px-3 whitespace-nowrap">
                        <div className="font-mono tabular-nums text-[var(--app-text)]">{p.nextInspectDate}</div>
                        <div
                          className={`text-[11px] font-medium flex items-center gap-1 mt-0.5 ${
                            due.level === 'overdue' ? 'text-rose-600' : due.level === 'due_soon' ? 'text-amber-600' : 'text-emerald-600'
                          }`}
                        >
                          {due.level === 'normal' ? <CheckCircle2 className="w-3 h-3" /> : <AlertTriangle className="w-3 h-3" />}
                          <span>{due.label}</span>
                        </div>
                      </td>
                      <td className="py-3 px-3 whitespace-nowrap">
                        <span
                          className={`font-semibold ${
                            p.inspectConclusion === '合格'
                              ? 'text-emerald-600'
                              : p.inspectConclusion === '停用'
                              ? 'text-rose-600'
                              : 'text-amber-600'
                          }`}
                        >
                          {p.inspectConclusion}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-2.5">
                          <button
                            type="button"
                            onClick={() => {
                              setInspectProfile(p);
                              setInspDate(new Date().toISOString().slice(0, 10));
                              setInspConclusion('合格');
                            }}
                            className="text-xs font-medium text-[var(--app-accent)] hover:underline cursor-pointer inline-flex items-center gap-1"
                          >
                            <ClipboardCheck className="w-3.5 h-3.5" />
                            <span>登记定检</span>
                          </button>
                          {linkedEq && (
                            <button
                              type="button"
                              onClick={() => onSelectDeviceDetail(linkedEq)}
                              className="text-xs font-medium text-[var(--app-text-secondary)] hover:text-[var(--app-text)] cursor-pointer inline-flex items-center gap-1"
                              title="穿透查看设备技术台账主档案"
                            >
                              <span>主档</span>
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

          {subTab === 'accessories' && (
            <table className="w-full text-left text-xs border-collapse min-w-[960px]">
              <thead className="sticky top-0 z-10">
                <tr>
                  <th className="py-2.5 px-4 whitespace-nowrap">安全附件编号 / 类型</th>
                  <th className="py-2.5 px-3 whitespace-nowrap">所属主设备与科室</th>
                  <th className="py-2.5 px-3 whitespace-nowrap">规格型号 / 整定压力量程</th>
                  <th className="py-2.5 px-3 whitespace-nowrap">校验机构与证书号</th>
                  <th className="py-2.5 px-3 whitespace-nowrap">下次校验到期</th>
                  <th className="py-2.5 px-4 text-right whitespace-nowrap">操作</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--app-border-subtle)]">
                {filteredAccessories.slice(pageStart, pageEnd).map(a => {
                  const due = getDueStatus(a.nextCalDate, 30);
                  return (
                    <tr key={a.id} className="hover:bg-[var(--app-surface-subtle)]/70 transition-colors">
                      <td className="py-3 px-4 whitespace-nowrap">
                        <div className="font-medium font-mono tabular-nums text-[var(--app-text)]">{a.codeNo}</div>
                        <div className="text-[11px] text-[var(--app-text-muted)] mt-0.5">
                          {a.accessoryType === 'safety_valve' ? '安全阀 (1年/次)' : '压力表 (6个月/次)'}
                        </div>
                      </td>
                      <td className="py-3 px-3">
                        <div className="font-medium text-[var(--app-text)]">{a.parentDeviceName}</div>
                        <div className="text-[11px] text-[var(--app-text-muted)] mt-0.5">{a.department}</div>
                      </td>
                      <td className="py-3 px-3 whitespace-nowrap font-mono tabular-nums">
                        <div className="text-[var(--app-text)]">{a.specModel}</div>
                        <div className="text-[11px] text-[var(--app-text-muted)] mt-0.5">{a.setPressureOrRange}</div>
                      </td>
                      <td className="py-3 px-3">
                        <div className="text-[var(--app-text)]">{a.calibrationAgency}</div>
                        <div className="text-[11px] text-[var(--app-text-muted)] font-mono tabular-nums mt-0.5">证号: {a.certNo}</div>
                      </td>
                      <td className="py-3 px-3 whitespace-nowrap">
                        <div className="font-mono tabular-nums text-[var(--app-text)]">{a.nextCalDate}</div>
                        <div className={`text-[11px] font-medium mt-0.5 ${due.level === 'overdue' ? 'text-rose-600' : due.level === 'due_soon' ? 'text-amber-600' : 'text-emerald-600'}`}>
                          {due.label}
                        </div>
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => {
                            setCalAccessory(a);
                            setCalDate(new Date().toISOString().slice(0, 10));
                            setCalCertNo(a.certNo);
                          }}
                          className="text-xs font-medium text-[var(--app-accent)] hover:underline cursor-pointer"
                        >
                          登记校验
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}

          {subTab === 'operators' && (
            <table className="w-full text-left text-xs border-collapse min-w-[920px]">
              <thead className="sticky top-0 z-10">
                <tr>
                  <th className="py-2.5 px-4 whitespace-nowrap">姓名 / 工号</th>
                  <th className="py-2.5 px-3 whitespace-nowrap">所属科室</th>
                  <th className="py-2.5 px-3 whitespace-nowrap">持证作业项目</th>
                  <th className="py-2.5 px-3 whitespace-nowrap">作业人员证号 / 发证机关</th>
                  <th className="py-2.5 px-3 whitespace-nowrap">复审到期日</th>
                  <th className="py-2.5 px-4 text-right whitespace-nowrap">状态</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--app-border-subtle)]">
                {filteredOperators.slice(pageStart, pageEnd).map(o => {
                  const due = getDueStatus(o.nextReviewDate, 60);
                  return (
                    <tr key={o.id} className="hover:bg-[var(--app-surface-subtle)]/70 transition-colors">
                      <td className="py-3 px-4 whitespace-nowrap">
                        <div className="font-medium text-[var(--app-text)]">{o.name}</div>
                        <div className="text-[11px] text-[var(--app-text-muted)] font-mono tabular-nums">{o.employeeNo} · {o.phone}</div>
                      </td>
                      <td className="py-3 px-3 whitespace-nowrap text-[var(--app-text)]">{o.department}</td>
                      <td className="py-3 px-3 font-medium text-[var(--app-text)]">{o.certType}</td>
                      <td className="py-3 px-3 whitespace-nowrap">
                        <div className="font-mono tabular-nums text-[var(--app-text)]">{o.certNo}</div>
                        <div className="text-[11px] text-[var(--app-text-muted)]">{o.issuingAuthority}</div>
                      </td>
                      <td className="py-3 px-3 whitespace-nowrap">
                        <div className="font-mono tabular-nums text-[var(--app-text)]">{o.nextReviewDate}</div>
                        <div className={`text-[11px] font-medium mt-0.5 ${due.level === 'overdue' ? 'text-rose-600' : due.level === 'due_soon' ? 'text-amber-600' : 'text-emerald-600'}`}>
                          {due.label}
                        </div>
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        <span className={`font-semibold ${due.level === 'overdue' ? 'text-rose-600' : due.level === 'due_soon' ? 'text-amber-600' : 'text-emerald-600'}`}>
                          {due.level === 'overdue' ? '超期停岗' : due.level === 'due_soon' ? '临期复审' : '持证有效'}
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}

          {subTab === 'logs' && (
            <table className="w-full text-left text-xs border-collapse min-w-[920px]">
              <thead className="sticky top-0 z-10">
                <tr>
                  <th className="py-2.5 px-4 whitespace-nowrap">检验日期</th>
                  <th className="py-2.5 px-3 whitespace-nowrap">设备名称与科室</th>
                  <th className="py-2.5 px-3 whitespace-nowrap">检验类别 / 报告号</th>
                  <th className="py-2.5 px-3 whitespace-nowrap">检验机构</th>
                  <th className="py-2.5 px-3 whitespace-nowrap">情况说明与整改摘要</th>
                  <th className="py-2.5 px-4 text-right whitespace-nowrap">结论</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--app-border-subtle)]">
                {filteredLogs.slice(pageStart, pageEnd).map(l => (
                  <tr key={l.id} className="hover:bg-[var(--app-surface-subtle)]/70 transition-colors">
                    <td className="py-3 px-4 whitespace-nowrap font-mono tabular-nums text-[var(--app-text)]">{l.inspectDate}</td>
                    <td className="py-3 px-3">
                      <div className="font-medium text-[var(--app-text)]">{l.deviceName}</div>
                      <div className="text-[11px] text-[var(--app-text-muted)]">{l.department} · 经办: {l.operatorName}</div>
                    </td>
                    <td className="py-3 px-3 whitespace-nowrap">
                      <div className="text-[var(--app-text)]">{l.findingType}</div>
                      <div className="text-[11px] text-[var(--app-text-muted)] font-mono tabular-nums">{l.reportNo}</div>
                    </td>
                    <td className="py-3 px-3 text-[var(--app-text)]">{l.agencyName}</td>
                    <td className="py-3 px-3 max-w-[300px] text-[var(--app-text-secondary)]">{l.summary}</td>
                    <td className="py-3 px-4 text-right whitespace-nowrap font-semibold text-emerald-600">{l.conclusion}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>

        <Pagination
          currentPage={currentPage}
          pageSize={pageSize}
          totalCount={activeTotalCount}
          onPageChange={setCurrentPage}
          onPageSizeChange={size => { setPageSize(size); setCurrentPage(1); }}
        />
      </div>

      {/* 登记特检院定检弹窗 */}
      {inspectProfile && (
        <div className="fixed inset-0 z-50 bg-black/45 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-[var(--app-surface)] border border-[var(--app-border)] rounded-2xl w-full max-w-md overflow-hidden shadow-xl">
            <div className="px-5 py-3.5 border-b border-[var(--app-border)] flex items-center justify-between">
              <h3 className="text-sm font-semibold text-[var(--app-text)]">登记特种设备定期检验结论</h3>
              <button type="button" onClick={() => setInspectProfile(null)} className="p-1 text-[var(--app-text-muted)] cursor-pointer"><X className="w-4 h-4" /></button>
            </div>
            <form onSubmit={handleSaveInspection} className="p-5 space-y-3 text-xs">
              <div className="font-medium text-[var(--app-text)]">{inspectProfile.assetName}</div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[var(--app-text-secondary)] mb-1">检验日期</label>
                  <input type="date" required value={inspDate} onChange={e => setInspDate(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-[var(--app-border)] bg-[var(--app-surface-subtle)] text-[var(--app-text)] font-mono" />
                </div>
                <div>
                  <label className="block text-[var(--app-text-secondary)] mb-1">下次定检周期</label>
                  <select value={inspCycleMonths} onChange={e => setInspCycleMonths(Number(e.target.value))} className="w-full px-3 py-2 rounded-lg border border-[var(--app-border)] bg-[var(--app-surface-subtle)] text-[var(--app-text)]">
                    <option value={12}>12 个月 (年度定检)</option>
                    <option value={36}>36 个月 (三年全面检验)</option>
                  </select>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[var(--app-text-secondary)] mb-1">特检报告编号</label>
                  <input value={inspReportNo} onChange={e => setInspReportNo(e.target.value)} placeholder="如 RZ-TJJY-2026-xxxx" className="w-full px-3 py-2 rounded-lg border border-[var(--app-border)] bg-[var(--app-surface-subtle)] text-[var(--app-text)] font-mono" />
                </div>
                <div>
                  <label className="block text-[var(--app-text-secondary)] mb-1">检验结论</label>
                  <select value={inspConclusion} onChange={e => setInspConclusion(e.target.value as SpecialEquipmentProfile['inspectConclusion'])} className="w-full px-3 py-2 rounded-lg border border-[var(--app-border)] bg-[var(--app-surface-subtle)] text-[var(--app-text)]">
                    <option value="合格">合格</option>
                    <option value="监督运行">监督运行</option>
                    <option value="限期整改">限期整改</option>
                    <option value="停用">停用</option>
                  </select>
                </div>
              </div>
              <div>
                <label className="block text-[var(--app-text-secondary)] mb-1">检验情况与整改记录</label>
                <textarea rows={2} value={inspSummary} onChange={e => setInspSummary(e.target.value)} placeholder="记录联锁装置、壁厚测厚、安全附件核验情况" className="w-full px-3 py-2 rounded-lg border border-[var(--app-border)] bg-[var(--app-surface-subtle)] text-[var(--app-text)]" />
              </div>
              <div className="pt-2 border-t border-[var(--app-border)] flex justify-end gap-2">
                <button type="button" onClick={() => setInspectProfile(null)} className="px-3.5 py-1.5 rounded-lg border border-[var(--app-border)] text-[var(--app-text-secondary)] cursor-pointer">取消</button>
                <button type="submit" className="px-4 py-1.5 rounded-lg bg-[var(--app-accent-solid)] text-white font-semibold cursor-pointer">保存定检记录</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* 新增特种设备弹窗 */}
      {isAddDeviceOpen && (
        <div className="fixed inset-0 z-50 bg-black/45 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-[var(--app-surface)] border border-[var(--app-border)] rounded-2xl w-full max-w-lg overflow-hidden shadow-xl">
            <div className="px-5 py-3.5 border-b border-[var(--app-border)] flex items-center justify-between">
              <h3 className="text-sm font-semibold text-[var(--app-text)]">新增特种设备监管建档</h3>
              <button type="button" onClick={() => setIsAddDeviceOpen(false)} className="p-1 text-[var(--app-text-muted)] cursor-pointer"><X className="w-4 h-4" /></button>
            </div>
            <form onSubmit={handleCreateDevice} className="p-5 space-y-3 text-xs">
              <div className="grid grid-cols-2 gap-3">
                <div className="col-span-2">
                  <label className="block text-[var(--app-text-secondary)] mb-1">设备名称 *</label>
                  <input required value={newDevName} onChange={e => setNewDevName(e.target.value)} placeholder="如：门诊楼 2# 医用无障碍直梯 / 供应室 3# 承压灭菌器" className="w-full px-3 py-2 rounded-lg border border-[var(--app-border)] bg-[var(--app-surface-subtle)] text-[var(--app-text)]" />
                </div>
                <div>
                  <label className="block text-[var(--app-text-secondary)] mb-1">特种设备类别</label>
                  <select value={newDevCat} onChange={e => setNewDevCat(e.target.value as SpecialEquipmentCategory)} className="w-full px-3 py-2 rounded-lg border border-[var(--app-border)] bg-[var(--app-surface-subtle)] text-[var(--app-text)]">
                    {(Object.keys(CATEGORY_LABELS) as SpecialEquipmentCategory[]).map(k => (
                      <option key={k} value={k}>{CATEGORY_LABELS[k]}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-[var(--app-text-secondary)] mb-1">所属科室</label>
                  <input value={newDevDept} onChange={e => setNewDevDept(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-[var(--app-border)] bg-[var(--app-surface-subtle)] text-[var(--app-text)]" />
                </div>
                <div>
                  <label className="block text-[var(--app-text-secondary)] mb-1">规格型号</label>
                  <input value={newDevModel} onChange={e => setNewDevModel(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-[var(--app-border)] bg-[var(--app-surface-subtle)] text-[var(--app-text)]" />
                </div>
                <div>
                  <label className="block text-[var(--app-text-secondary)] mb-1">出厂编号</label>
                  <input value={newDevSn} onChange={e => setNewDevSn(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-[var(--app-border)] bg-[var(--app-surface-subtle)] text-[var(--app-text)] font-mono" />
                </div>
                <div>
                  <label className="block text-[var(--app-text-secondary)] mb-1">使用登记证编号</label>
                  <input value={newDevRegCert} onChange={e => setNewDevRegCert(e.target.value)} placeholder="如 容17鲁L00xxx(26)" className="w-full px-3 py-2 rounded-lg border border-[var(--app-border)] bg-[var(--app-surface-subtle)] text-[var(--app-text)] font-mono" />
                </div>
                <div>
                  <label className="block text-[var(--app-text-secondary)] mb-1">下次法定定检到期日</label>
                  <input type="date" value={newDevNextDate} onChange={e => setNewDevNextDate(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-[var(--app-border)] bg-[var(--app-surface-subtle)] text-[var(--app-text)] font-mono" />
                </div>
              </div>
              <div className="pt-2 border-t border-[var(--app-border)] flex justify-end gap-2">
                <button type="button" onClick={() => setIsAddDeviceOpen(false)} className="px-3.5 py-1.5 rounded-lg border border-[var(--app-border)] text-[var(--app-text-secondary)] cursor-pointer">取消</button>
                <button type="submit" className="px-4 py-1.5 rounded-lg bg-[var(--app-accent-solid)] text-white font-semibold cursor-pointer">保存建档</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* 安全附件登记校验弹窗 */}
      {calAccessory && (
        <div className="fixed inset-0 z-50 bg-black/45 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-[var(--app-surface)] border border-[var(--app-border)] rounded-2xl w-full max-w-sm overflow-hidden shadow-xl">
            <div className="px-5 py-3.5 border-b border-[var(--app-border)] flex items-center justify-between">
              <h3 className="text-sm font-semibold text-[var(--app-text)]">登记安全附件校验</h3>
              <button type="button" onClick={() => setCalAccessory(null)} className="p-1 text-[var(--app-text-muted)] cursor-pointer"><X className="w-4 h-4" /></button>
            </div>
            <form onSubmit={handleCalibrateAccessory} className="p-5 space-y-3 text-xs">
              <div className="font-medium text-[var(--app-text)]">{calAccessory.codeNo} · {calAccessory.parentDeviceName}</div>
              <div>
                <label className="block text-[var(--app-text-secondary)] mb-1">本次校验日期</label>
                <input type="date" required value={calDate} onChange={e => setCalDate(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-[var(--app-border)] bg-[var(--app-surface-subtle)] text-[var(--app-text)] font-mono" />
              </div>
              <div>
                <label className="block text-[var(--app-text-secondary)] mb-1">校验/检定证书编号</label>
                <input value={calCertNo} onChange={e => setCalCertNo(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-[var(--app-border)] bg-[var(--app-surface-subtle)] text-[var(--app-text)] font-mono" />
              </div>
              <div className="pt-2 border-t border-[var(--app-border)] flex justify-end gap-2">
                <button type="button" onClick={() => setCalAccessory(null)} className="px-3.5 py-1.5 rounded-lg border border-[var(--app-border)] text-[var(--app-text-secondary)] cursor-pointer">取消</button>
                <button type="submit" className="px-4 py-1.5 rounded-lg bg-[var(--app-accent-solid)] text-white font-semibold cursor-pointer">确认更新</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* 新增安全附件弹窗 */}
      {isAddAccessoryOpen && (
        <div className="fixed inset-0 z-50 bg-black/45 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-[var(--app-surface)] border border-[var(--app-border)] rounded-2xl w-full max-w-md overflow-hidden shadow-xl">
            <div className="px-5 py-3.5 border-b border-[var(--app-border)] flex items-center justify-between">
              <h3 className="text-sm font-semibold text-[var(--app-text)]">新增安全阀 / 压力表台账</h3>
              <button type="button" onClick={() => setIsAddAccessoryOpen(false)} className="p-1 text-[var(--app-text-muted)] cursor-pointer"><X className="w-4 h-4" /></button>
            </div>
            <form onSubmit={handleCreateAccessory} className="p-5 space-y-3 text-xs">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[var(--app-text-secondary)] mb-1">附件类型</label>
                  <select value={newAccType} onChange={e => setNewAccType(e.target.value as 'safety_valve' | 'pressure_gauge')} className="w-full px-3 py-2 rounded-lg border border-[var(--app-border)] bg-[var(--app-surface-subtle)] text-[var(--app-text)]">
                    <option value="safety_valve">安全阀 (1年一校)</option>
                    <option value="pressure_gauge">压力表 (半年一检)</option>
                  </select>
                </div>
                <div>
                  <label className="block text-[var(--app-text-secondary)] mb-1">附件编号 *</label>
                  <input required value={newAccCode} onChange={e => setNewAccCode(e.target.value)} placeholder="如 AQF-550-01" className="w-full px-3 py-2 rounded-lg border border-[var(--app-border)] bg-[var(--app-surface-subtle)] text-[var(--app-text)] font-mono" />
                </div>
                <div className="col-span-2">
                  <label className="block text-[var(--app-text-secondary)] mb-1">所属特种设备名称</label>
                  <input value={newAccParent} onChange={e => setNewAccParent(e.target.value)} placeholder="如：脉动真空压力蒸汽灭菌器 (2#)" className="w-full px-3 py-2 rounded-lg border border-[var(--app-border)] bg-[var(--app-surface-subtle)] text-[var(--app-text)]" />
                </div>
                <div>
                  <label className="block text-[var(--app-text-secondary)] mb-1">科室</label>
                  <input value={newAccDept} onChange={e => setNewAccDept(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-[var(--app-border)] bg-[var(--app-surface-subtle)] text-[var(--app-text)]" />
                </div>
                <div>
                  <label className="block text-[var(--app-text-secondary)] mb-1">规格型号</label>
                  <input value={newAccSpec} onChange={e => setNewAccSpec(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-[var(--app-border)] bg-[var(--app-surface-subtle)] text-[var(--app-text)]" />
                </div>
                <div className="col-span-2">
                  <label className="block text-[var(--app-text-secondary)] mb-1">整定压力 / 量程</label>
                  <input value={newAccRange} onChange={e => setNewAccRange(e.target.value)} placeholder="如：整定压力 0.25 MPa 或 0~0.6 MPa" className="w-full px-3 py-2 rounded-lg border border-[var(--app-border)] bg-[var(--app-surface-subtle)] text-[var(--app-text)] font-mono" />
                </div>
              </div>
              <div className="pt-2 border-t border-[var(--app-border)] flex justify-end gap-2">
                <button type="button" onClick={() => setIsAddAccessoryOpen(false)} className="px-3.5 py-1.5 rounded-lg border border-[var(--app-border)] text-[var(--app-text-secondary)] cursor-pointer">取消</button>
                <button type="submit" className="px-4 py-1.5 rounded-lg bg-[var(--app-accent-solid)] text-white font-semibold cursor-pointer">保存附件</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* 新增持证人员弹窗 */}
      {isAddOperatorOpen && (
        <div className="fixed inset-0 z-50 bg-black/45 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-[var(--app-surface)] border border-[var(--app-border)] rounded-2xl w-full max-w-md overflow-hidden shadow-xl">
            <div className="px-5 py-3.5 border-b border-[var(--app-border)] flex items-center justify-between">
              <h3 className="text-sm font-semibold text-[var(--app-text)]">登记特种设备作业人员持证</h3>
              <button type="button" onClick={() => setIsAddOperatorOpen(false)} className="p-1 text-[var(--app-text-muted)] cursor-pointer"><X className="w-4 h-4" /></button>
            </div>
            <form onSubmit={handleCreateOperator} className="p-5 space-y-3 text-xs">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[var(--app-text-secondary)] mb-1">姓名 *</label>
                  <input required value={newOpName} onChange={e => setNewOpName(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-[var(--app-border)] bg-[var(--app-surface-subtle)] text-[var(--app-text)]" />
                </div>
                <div>
                  <label className="block text-[var(--app-text-secondary)] mb-1">所属科室</label>
                  <input value={newOpDept} onChange={e => setNewOpDept(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-[var(--app-border)] bg-[var(--app-surface-subtle)] text-[var(--app-text)]" />
                </div>
                <div className="col-span-2">
                  <label className="block text-[var(--app-text-secondary)] mb-1">作业资格项目</label>
                  <input value={newOpCertType} onChange={e => setNewOpCertType(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-[var(--app-border)] bg-[var(--app-surface-subtle)] text-[var(--app-text)]" />
                </div>
                <div>
                  <label className="block text-[var(--app-text-secondary)] mb-1">作业人员证号 *</label>
                  <input required value={newOpCertNo} onChange={e => setNewOpCertNo(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-[var(--app-border)] bg-[var(--app-surface-subtle)] text-[var(--app-text)] font-mono" />
                </div>
                <div>
                  <label className="block text-[var(--app-text-secondary)] mb-1">复审到期日</label>
                  <input type="date" value={newOpReviewDate} onChange={e => setNewOpReviewDate(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-[var(--app-border)] bg-[var(--app-surface-subtle)] text-[var(--app-text)] font-mono" />
                </div>
                <div className="col-span-2">
                  <label className="block text-[var(--app-text-secondary)] mb-1">联系电话</label>
                  <input value={newOpPhone} onChange={e => setNewOpPhone(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-[var(--app-border)] bg-[var(--app-surface-subtle)] text-[var(--app-text)] font-mono" />
                </div>
              </div>
              <div className="pt-2 border-t border-[var(--app-border)] flex justify-end gap-2">
                <button type="button" onClick={() => setIsAddOperatorOpen(false)} className="px-3.5 py-1.5 rounded-lg border border-[var(--app-border)] text-[var(--app-text-secondary)] cursor-pointer">取消</button>
                <button type="submit" className="px-4 py-1.5 rounded-lg bg-[var(--app-accent-solid)] text-white font-semibold cursor-pointer">保存持证档案</button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
