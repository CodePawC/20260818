import React, { useState, useMemo, useEffect, useCallback } from 'react';
import {
  MedicalEquipment,
  AuthUser,
  ActiveTab,
  MobileInspectionAuditRecord
} from '../types';
import { DepartmentIndexedSelect } from './common/DepartmentIndexedSelect';
import { Pagination } from './Pagination';
import {
  Wrench,
  ShieldCheck,
  ClipboardCheck,
  Gauge,
  ArrowLeftRight,
  QrCode,
  Calendar,
  Search,
  RotateCcw,
  Download,
  Printer,
  Table2,
  ListTree,
  ExternalLink,
  X,
  RefreshCw,
  Loader2,
  AlertCircle,
  ChevronRight,
  FileText
} from 'lucide-react';
import {
  isDepartmentRestricted,
  getUserDepartment
} from '../utils/authUtils';
import { matchesDepartment } from '../utils/masterData';
import {
  getMonthlyFrameworkBatches,
  hydrateMonthlyFrameworkBatchesFromServer,
  MONTHLY_FRAMEWORK_UPDATED_EVENT
} from '../utils/monthlyFrameworkData';
import { EngineeringWorkOrder } from '../types/dispatchTypes';
import { sortWorkOrdersNewestFirst } from '../utils/dispatchData';
import {
  fetchCaoliaoRemoteForms,
  fetchCaoliaoFormRecords,
  CaoliaoOnlineFormRecord
} from '../utils/caoliaoMemberClient';
import type { CaoliaoRemoteFormSummary } from '../types/caoliaoMemberTypes';

export type FormRecordCategoryKey =
  | 'repairs'
  | 'pm_maintenance'
  | 'inspection'
  | 'metrology_qc'
  | 'loan_return'
  | 'caoliao_online';

type DatePresetKey = 'ALL' | 'TODAY' | '7D' | 'MONTH' | 'QUARTER' | 'YEAR' | 'CUSTOM';
type DisplayMode = 'table' | 'timeline';

interface UnifiedFormRecord {
  id: string;
  category: FormRecordCategoryKey;
  formName: string;
  recordNo: string;
  date: string; // YYYY-MM-DD
  timestamp: string; // YYYY-MM-DD HH:mm or YYYY-MM-DD
  department: string;
  equipmentId?: string;
  equipmentName: string;
  equipmentModel?: string;
  equipmentSn?: string;
  codeId?: string;
  operator: string;
  status: string;
  statusTone: 'completed' | 'active' | 'warning' | 'neutral';
  summary: string;
  cost?: number;
  sourceLabel: string;
  equipment?: MedicalEquipment;
  detailFields: Array<{ label: string; value: string }>;
}

interface FormRecordsCenterViewProps {
  equipmentList: MedicalEquipment[];
  currentUser?: AuthUser;
  onViewEquipmentDetails?: (item: MedicalEquipment, initialTab?: string) => void;
  onNavigateToTab?: (tab: ActiveTab) => void;
}

const CATEGORY_TABS: Array<{
  key: FormRecordCategoryKey;
  label: string;
  shortDesc: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { key: 'repairs', label: '故障维修单', shortDesc: '全院故障报修、现场工单与外协零修记录', icon: Wrench },
  { key: 'pm_maintenance', label: '预防性维保 (PM)', shortDesc: '定期保养、预防性维护与维保排程记录', icon: ShieldCheck },
  { key: 'inspection', label: '巡检与点检记录', shortDesc: '临床巡检、扫码在位盘点与设备状态变更', icon: ClipboardCheck },
  { key: 'metrology_qc', label: '计量强检与质控', shortDesc: '法定计量检定、周期校准与超期准用评估', icon: Gauge },
  { key: 'loan_return', label: '设备借用与归还', shortDesc: '应急调配借出、跨科借调与归还交接记录', icon: ArrowLeftRight },
  { key: 'caoliao_online', label: '草料在线表单', shortDesc: '直连草料实时按日期查询任意院内扫码表单', icon: QrCode }
];

const WEEKDAYS_CN = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];

function normalizeYmd(raw?: string): string {
  if (!raw) return '';
  const m = String(raw).trim().match(/(\d{4})[-/.年](\d{1,2})[-/.月](\d{1,2})/);
  if (!m) return '';
  return `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`;
}

function formatWeekday(ymd: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(ymd)) return '';
  const [y, m, d] = ymd.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  return Number.isNaN(dt.getTime()) ? '' : WEEKDAYS_CN[dt.getDay()];
}

function sanitizeCsvCell(val: unknown): string {
  const raw = String(val ?? '').replace(/\r?\n/g, ' ').trim();
  const safe = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  return `"${safe.replace(/"/g, '""')}"`;
}

function resolveStatusTone(status: string): 'completed' | 'active' | 'warning' | 'neutral' {
  const s = (status || '').trim();
  if (/已完成|已归还|正常|合格|通过|已验收|已闭环|已备案|准用|已核销/.test(s)) return 'completed';
  if (/待配件|超期|异常|故障|停机|未通过|紧急|逾期|待签/.test(s)) return 'warning';
  if (/处理中|维修中|进行中|借用中|在借|待派工|已派工|审核中|待验收|待检/.test(s)) return 'active';
  return 'neutral';
}

function statusTextClass(tone: UnifiedFormRecord['statusTone']): string {
  switch (tone) {
    case 'completed':
      return 'text-emerald-700 dark:text-emerald-400';
    case 'warning':
      return 'text-rose-700 dark:text-rose-400';
    case 'active':
      return 'text-amber-700 dark:text-amber-400';
    default:
      return 'text-slate-600 dark:text-slate-400';
  }
}

export const FormRecordsCenterView: React.FC<FormRecordsCenterViewProps> = ({
  equipmentList,
  currentUser,
  onViewEquipmentDetails,
  onNavigateToTab
}) => {
  const deptRestricted = isDepartmentRestricted(currentUser);
  const userDept = getUserDepartment(currentUser);

  const [activeCategory, setActiveCategory] = useState<FormRecordCategoryKey>('repairs');
  const [displayMode, setDisplayMode] = useState<DisplayMode>('table');
  const [datePreset, setDatePreset] = useState<DatePresetKey>('ALL');
  const [dateFrom, setDateFrom] = useState<string>('');
  const [dateTo, setDateTo] = useState<string>('');
  const [selectedDept, setSelectedDept] = useState<string>('ALL');
  const [selectedStatus, setSelectedStatus] = useState<string>('ALL');
  const [searchKey, setSearchKey] = useState<string>('');
  const [currentPage, setCurrentPage] = useState<number>(1);
  const [pageSize, setPageSize] = useState<number>(20);
  const [inspectRecord, setInspectRecord] = useState<UnifiedFormRecord | null>(null);

  // Live backend work orders (for repairs category)
  const [liveWorkOrders, setLiveWorkOrders] = useState<EngineeringWorkOrder[]>([]);
  useEffect(() => {
    let active = true;
    fetch('/api/work-orders')
      .then((r) => r.json())
      .then((json) => {
        if (active && json?.success && Array.isArray(json.data)) {
          setLiveWorkOrders(sortWorkOrdersNewestFirst(json.data));
        }
      })
      .catch(() => {
        // non-fatal fallback to equipment repairHistory
      });
    return () => {
      active = false;
    };
  }, []);

  // Live backend mobile inspection audit records (for inspection category)
  const [liveMobileInspections, setLiveMobileInspections] = useState<MobileInspectionAuditRecord[]>([]);
  useEffect(() => {
    let active = true;
    const loadInspections = () => {
      fetch('/api/inspections')
        .then((r) => (r.ok ? r.json() : null))
        .then((json) => {
          if (!active) return;
          if (json?.success && Array.isArray(json.data) && json.data.length > 0) {
            setLiveMobileInspections(json.data);
            return;
          }
          try {
            const raw = localStorage.getItem('hospital-mobile-inspection-audits');
            if (raw) {
              const parsed = JSON.parse(raw);
              if (Array.isArray(parsed)) setLiveMobileInspections(parsed);
            }
          } catch {}
        })
        .catch(() => {
          try {
            const raw = localStorage.getItem('hospital-mobile-inspection-audits');
            if (raw && active) {
              const parsed = JSON.parse(raw);
              if (Array.isArray(parsed)) setLiveMobileInspections(parsed);
            }
          } catch {}
        });
    };
    loadInspections();
    window.addEventListener('medtech:inspections-updated', loadInspections);
    return () => {
      active = false;
      window.removeEventListener('medtech:inspections-updated', loadInspections);
    };
  }, []);

  // Keep monthly framework sporadic repairs synced with backend updates
  const [frameworkRevision, setFrameworkRevision] = useState<number>(0);
  useEffect(() => {
    let active = true;
    void hydrateMonthlyFrameworkBatchesFromServer();
    const bump = () => {
      if (active) setFrameworkRevision((n) => n + 1);
    };
    window.addEventListener(MONTHLY_FRAMEWORK_UPDATED_EVENT, bump);
    return () => {
      active = false;
      window.removeEventListener(MONTHLY_FRAMEWORK_UPDATED_EVENT, bump);
    };
  }, []);

  // Caoliao online forms selector & live records
  const [caoliaoForms, setCaoliaoForms] = useState<CaoliaoRemoteFormSummary[]>([]);
  const [caoliaoFormsLoading, setCaoliaoFormsLoading] = useState<boolean>(false);
  const [selectedCaoliaoTplId, setSelectedCaoliaoTplId] = useState<string>('429307');
  const [caoliaoFormSearch, setCaoliaoFormSearch] = useState<string>('');
  const [caoliaoRecords, setCaoliaoRecords] = useState<CaoliaoOnlineFormRecord[]>([]);
  const [caoliaoTotal, setCaoliaoTotal] = useState<number>(0);
  const [caoliaoHasMore, setCaoliaoHasMore] = useState<boolean>(false);
  const [caoliaoNextToken, setCaoliaoNextToken] = useState<string | undefined>(undefined);
  const [caoliaoLoading, setCaoliaoLoading] = useState<boolean>(false);
  const [caoliaoError, setCaoliaoError] = useState<string | null>(null);

  // Load Caoliao form catalog when entering caoliao_online tab
  useEffect(() => {
    if (activeCategory !== 'caoliao_online' || caoliaoForms.length > 0) return;
    let active = true;
    setCaoliaoFormsLoading(true);
    fetchCaoliaoRemoteForms()
      .then((forms) => {
        if (!active) return;
        setCaoliaoForms(forms);
        if (forms.length > 0 && !forms.some((f) => f.tplId === selectedCaoliaoTplId)) {
          setSelectedCaoliaoTplId(forms[0].tplId);
        }
      })
      .catch(() => {
        // fallback handled by server default list
      })
      .finally(() => {
        if (active) setCaoliaoFormsLoading(false);
      });
    return () => {
      active = false;
    };
  }, [activeCategory, caoliaoForms.length, selectedCaoliaoTplId]);

  const loadCaoliaoRecords = useCallback(
    async (append: boolean = false) => {
      if (!selectedCaoliaoTplId) return;
      setCaoliaoLoading(true);
      setCaoliaoError(null);
      try {
        const res = await fetchCaoliaoFormRecords(selectedCaoliaoTplId, {
          startDate: dateFrom || undefined,
          endDate: dateTo || undefined,
          searchKey: searchKey.trim() || undefined,
          pageSize: 50,
          pageToken: append ? caoliaoNextToken : undefined
        });
        setCaoliaoTotal(res.total);
        setCaoliaoHasMore(res.hasMore);
        setCaoliaoNextToken(res.nextPageToken);
        setCaoliaoRecords((prev) => (append ? [...prev, ...res.data] : res.data));
      } catch (err: any) {
        setCaoliaoError(err?.message || '拉取草料在线表单记录失败');
        if (!append) setCaoliaoRecords([]);
      } finally {
        setCaoliaoLoading(false);
      }
    },
    [selectedCaoliaoTplId, dateFrom, dateTo, searchKey, caoliaoNextToken]
  );

  useEffect(() => {
    if (activeCategory !== 'caoliao_online') return;
    const timer = setTimeout(() => {
      loadCaoliaoRecords(false);
    }, 180);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeCategory, selectedCaoliaoTplId, dateFrom, dateTo]);

  // Quick date preset handler
  const applyDatePreset = (preset: Exclude<DatePresetKey, 'CUSTOM'>) => {
    setDatePreset(preset);
    if (preset === 'ALL') {
      setDateFrom('');
      setDateTo('');
      return;
    }
    const now = new Date();
    const fmt = (d: Date) =>
      `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    const today = fmt(now);
    if (preset === 'TODAY') {
      setDateFrom(today);
      setDateTo(today);
    } else if (preset === '7D') {
      const start = new Date(now);
      start.setDate(now.getDate() - 6);
      setDateFrom(fmt(start));
      setDateTo(today);
    } else if (preset === 'MONTH') {
      setDateFrom(`${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-01`);
      setDateTo(today);
    } else if (preset === 'QUARTER') {
      const qMonth = Math.floor(now.getMonth() / 3) * 3 + 1;
      setDateFrom(`${now.getFullYear()}-${String(qMonth).padStart(2, '0')}-01`);
      setDateTo(today);
    } else if (preset === 'YEAR') {
      setDateFrom(`${now.getFullYear()}-01-01`);
      setDateTo(today);
    }
  };

  // Lookup maps for fast equipment association
  const equipmentById = useMemo(() => {
    const map = new Map<string, MedicalEquipment>();
    for (const eq of equipmentList) {
      map.set(eq.id, eq);
      if (eq.codeId) map.set(`code:${String(eq.codeId)}`, eq);
    }
    return map;
  }, [equipmentList]);

  const departments = useMemo(() => {
    const set = new Set<string>();
    for (const eq of equipmentList) {
      if (eq.department && eq.department.trim()) set.add(eq.department.trim());
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'zh-CN'));
  }, [equipmentList]);

  // Aggregate all local/hospital records by category
  const aggregatedByCategory = useMemo(() => {
    const repairs: UnifiedFormRecord[] = [];
    const pm: UnifiedFormRecord[] = [];
    const inspection: UnifiedFormRecord[] = [];
    const metrology: UnifiedFormRecord[] = [];
    const loans: UnifiedFormRecord[] = [];

    const seenRepairKeys = new Set<string>();

    // 1) Live work orders -> repairs
    for (const wo of liveWorkOrders) {
      if (deptRestricted && userDept && !matchesDepartment(wo.department || '', userDept)) continue;
      const eq =
        (wo.equipmentId ? equipmentById.get(wo.equipmentId) : undefined) ||
        (wo.codeId ? equipmentById.get(`code:${String(wo.codeId)}`) : undefined);
      const ymd = normalizeYmd(wo.reportTime || wo.createdAt || wo.dispatchTime);
      const recordNo = wo.caoliaoRecordNo || wo.id;
      const dedupKey = `${recordNo}|${wo.equipmentName}|${ymd}`;
      seenRepairKeys.add(dedupKey);
      if (wo.caoliaoRecordNo) seenRepairKeys.add(`cl:${wo.caoliaoRecordNo}`);

      const statusMap: Record<string, string> = {
        pending_dispatch: '待派工',
        dispatched: '已派工',
        in_progress: '维修中',
        pending_parts: '待配件',
        pending_acceptance: '待临床验收',
        completed: '已完成',
        cancelled: '已取消'
      };
      const statusText = statusMap[wo.status] || wo.status || '处理中';
      const detailFields: Array<{ label: string; value: string }> = [
        { label: '工单编号', value: wo.id },
        { label: '草料单号', value: wo.caoliaoRecordNo || '-' },
        { label: '报修时间', value: wo.reportTime || ymd || '-' },
        { label: '使用科室', value: wo.department || eq?.department || '-' },
        { label: '设备名称', value: wo.equipmentName || eq?.name || '-' },
        { label: '规格型号', value: wo.equipmentModel || eq?.model || '-' },
        { label: '出厂编号 (SN)', value: wo.equipmentSn || eq?.sn || '-' },
        { label: '报修人', value: [wo.reporterName, wo.reporterPhone].filter(Boolean).join(' ') || '-' },
        { label: '维保执行人', value: wo.assignedEngineerName || '待派工' },
        { label: '故障现象', value: wo.faultDescription || '-' },
        { label: '处置进展', value: wo.resolutionNotes || wo.dispatchNote || '-' },
        { label: '维修费用', value: wo.actualCost ? `¥${wo.actualCost.toLocaleString('zh-CN')}` : wo.estimatedCost ? `预估 ¥${wo.estimatedCost.toLocaleString('zh-CN')}` : '¥0' }
      ];

      repairs.push({
        id: `wo_${wo.id}`,
        category: 'repairs',
        formName: '故障报修工单',
        recordNo,
        date: ymd,
        timestamp: wo.reportTime || ymd,
        department: wo.department || eq?.department || '未标注科室',
        equipmentId: eq?.id || wo.equipmentId,
        equipmentName: wo.equipmentName || eq?.name || '未命名设备',
        equipmentModel: wo.equipmentModel || eq?.model,
        equipmentSn: wo.equipmentSn || eq?.sn,
        codeId: wo.codeId || (eq?.codeId ? String(eq.codeId) : undefined),
        operator: wo.assignedEngineerName || wo.reporterName || '待派工',
        status: statusText,
        statusTone: resolveStatusTone(statusText),
        summary: wo.faultDescription || '临床故障报修',
        cost: Number(wo.actualCost ?? wo.estimatedCost ?? 0) || 0,
        sourceLabel: wo.caoliaoRecordNo ? '草料实时报修' : '院内派工单',
        equipment: eq,
        detailFields
      });
    }

    // 2) Monthly framework sporadic repair items -> repairs
    try {
      const batches = getMonthlyFrameworkBatches();
      for (const batch of batches) {
        for (const item of batch.items || []) {
          if (deptRestricted && userDept && !matchesDepartment(item.department || '', userDept)) continue;
          const ymd = normalizeYmd(item.serviceDate);
          const recNo = item.workOrderNo || item.id;
          const dedupKey = `${recNo}|${item.itemName}|${ymd}`;
          if (seenRepairKeys.has(dedupKey)) continue;
          seenRepairKeys.add(dedupKey);
          const statusText =
            item.clinicalReceiveStatus === 'SIGNED'
              ? '已完成（已验签）'
              : item.clinicalReceiveStatus === 'RECEIVED'
                ? '待验签'
                : item.status === 'PENDING'
                  ? '处理中'
                  : '已完成';
          const vendorLabel = batch.vendorName || item.engineerName || item.technician || '签约外协单位';
          const priceVal = Number(item.hospitalApprovedPrice ?? item.totalPrice ?? 0);
          repairs.push({
            id: `fw_${item.id}`,
            category: 'repairs',
            formName: item.auditTag ? `外协零修·${item.auditTag}` : '外协零星维保单',
            recordNo: recNo,
            date: ymd,
            timestamp: ymd,
            department: item.department || '未标注科室',
            equipmentName: item.itemName || '外协零修项目',
            operator: item.engineerName || item.technician || vendorLabel,
            status: statusText,
            statusTone: resolveStatusTone(statusText),
            summary: item.notes || `${item.itemName}（${item.quantity}${item.unit || '项'}）`,
            cost: priceVal,
            sourceLabel: '月度框架零修',
            detailFields: [
              { label: '零修单号', value: recNo },
              { label: '所属结算批次', value: batch.batchTitle || '-' },
              { label: '施工日期', value: ymd || '-' },
              { label: '发生科室', value: item.department || '-' },
              { label: '维修项目名称', value: item.itemName || '-' },
              { label: '数量 / 单位', value: `${item.quantity} ${item.unit || '项'}` },
              { label: '维保服务商', value: batch.vendorName || '-' },
              { label: '施工工程师', value: item.engineerName || item.technician || '-' },
              { label: '单据备注', value: item.notes || '-' },
              { label: '结算金额', value: `¥${priceVal.toLocaleString('zh-CN')}` },
              { label: '临床验签状态', value: `${statusText}${item.clinicalSignee ? `（${item.clinicalSignee}）` : ''}` }
            ]
          });
        }
      }
    } catch {
      // ignore local framework storage error
    }

    // 3) Traverse equipmentList for repairHistory, PM, inspection, metrology, loans
    for (const eq of equipmentList) {
      const dept = eq.department || '未标注科室';

      // repairHistory split across repairs / PM / inspection / metrology
      for (const r of eq.repairHistory || []) {
        const ymd = normalizeYmd(r.faultDate || r.completionDate);
        const typeStr = String(r.repairType || '');
        const recNo = r.recordNo || r.id;

        if (/计量|校准|强检|检定|质控/.test(typeStr)) {
          metrology.push({
            id: `met_rh_${eq.id}_${r.id}`,
            category: 'metrology_qc',
            formName: typeStr || '计量校准记录',
            recordNo: recNo,
            date: ymd,
            timestamp: r.faultDate || ymd,
            department: dept,
            equipmentId: eq.id,
            equipmentName: eq.name,
            equipmentModel: eq.model,
            equipmentSn: eq.sn,
            codeId: eq.codeId ? String(eq.codeId) : undefined,
            operator: r.technician || eq.calibrationAgency || '计量检定机构',
            status: r.status || '已完成',
            statusTone: resolveStatusTone(r.status || '已完成'),
            summary: r.resolution || r.faultDescription || '周期计量检定与质控校准',
            cost: Number(r.cost || 0),
            sourceLabel: '设备检定日志',
            equipment: eq,
            detailFields: [
              { label: '记录编号', value: recNo },
              { label: '检定/校准日期', value: ymd || '-' },
              { label: '使用科室', value: dept },
              { label: '设备名称', value: eq.name },
              { label: '型号 / SN', value: `${eq.model || '-'} / ${eq.sn || '-'}` },
              { label: '作业类型', value: typeStr || '计量校准' },
              { label: '检定人员/机构', value: r.technician || eq.calibrationAgency || '-' },
              { label: '检定结论', value: r.resolution || r.faultDescription || '-' },
              { label: '费用', value: `¥${Number(r.cost || 0).toLocaleString('zh-CN')}` }
            ]
          });
          continue;
        }

        if (/保养|预防性|PM|维保/i.test(typeStr) && !/故障|紧急|抢修/.test(typeStr)) {
          pm.push({
            id: `pm_rh_${eq.id}_${r.id}`,
            category: 'pm_maintenance',
            formName: typeStr || '预防性维保 (PM)',
            recordNo: recNo,
            date: ymd,
            timestamp: r.faultDate || ymd,
            department: dept,
            equipmentId: eq.id,
            equipmentName: eq.name,
            equipmentModel: eq.model,
            equipmentSn: eq.sn,
            codeId: eq.codeId ? String(eq.codeId) : undefined,
            operator: r.technician || '医学工程科',
            status: r.status || '已完成',
            statusTone: resolveStatusTone(r.status || '已完成'),
            summary: r.resolution || r.faultDescription || '定期预防性保养与安全核查',
            cost: Number(r.cost || 0),
            sourceLabel: r.source === 'caoliao' ? '草料维保表单' : '院内PM记录',
            equipment: eq,
            detailFields: [
              { label: '维保单号', value: recNo },
              { label: '维保日期', value: ymd || '-' },
              { label: '使用科室', value: dept },
              { label: '设备名称', value: eq.name },
              { label: '型号 / SN', value: `${eq.model || '-'} / ${eq.sn || '-'}` },
              { label: '维保类型', value: typeStr || '定期预防性保养' },
              { label: '执行工程师', value: r.technician || '-' },
              { label: '保养内容', value: r.faultDescription || '-' },
              { label: '更换耗材/配件', value: r.partsReplaced || '无' },
              { label: '维保结论', value: r.resolution || '-' },
              { label: '维保费用', value: `¥${Number(r.cost || 0).toLocaleString('zh-CN')}` }
            ]
          });
          continue;
        }

        if (/巡检|点检/.test(typeStr)) {
          inspection.push({
            id: `insp_rh_${eq.id}_${r.id}`,
            category: 'inspection',
            formName: typeStr || '临床巡检记录',
            recordNo: recNo,
            date: ymd,
            timestamp: r.faultDate || ymd,
            department: dept,
            equipmentId: eq.id,
            equipmentName: eq.name,
            equipmentModel: eq.model,
            equipmentSn: eq.sn,
            codeId: eq.codeId ? String(eq.codeId) : undefined,
            operator: r.technician || '巡检工程师',
            status: r.status || '已完成',
            statusTone: resolveStatusTone(r.status || '已完成'),
            summary: r.resolution || r.faultDescription || '临床巡检运行正常',
            cost: Number(r.cost || 0),
            sourceLabel: '巡检记录',
            equipment: eq,
            detailFields: [
              { label: '巡检单号', value: recNo },
              { label: '巡检日期', value: ymd || '-' },
              { label: '使用科室', value: dept },
              { label: '设备名称', value: eq.name },
              { label: '巡检人员', value: r.technician || '-' },
              { label: '检查项说明', value: r.faultDescription || '-' },
              { label: '巡检结果', value: r.resolution || r.status || '-' }
            ]
          });
          continue;
        }

        // Standard repair record
        if (r.recordNo && seenRepairKeys.has(`cl:${r.recordNo}`)) continue;
        const dedupKey = `${recNo}|${eq.name}|${ymd}`;
        if (seenRepairKeys.has(dedupKey)) continue;
        seenRepairKeys.add(dedupKey);

        repairs.push({
          id: `rep_rh_${eq.id}_${r.id}`,
          category: 'repairs',
          formName: typeStr || '设备故障维修单',
          recordNo: recNo,
          date: ymd,
          timestamp: r.faultDate || ymd,
          department: dept,
          equipmentId: eq.id,
          equipmentName: eq.name,
          equipmentModel: eq.model,
          equipmentSn: eq.sn,
          codeId: eq.codeId ? String(eq.codeId) : undefined,
          operator: r.technician || r.reporterName || '医学工程科',
          status: r.status || '已完成',
          statusTone: resolveStatusTone(r.status || '已完成'),
          summary: r.faultDescription || r.resolution || '设备故障维修',
          cost: Number(r.cost || 0),
          sourceLabel: r.source === 'caoliao' || r.recordNo ? '草料同步记录' : '设备维修履历',
          equipment: eq,
          detailFields: [
            { label: '记录/单号', value: recNo },
            { label: '报修日期', value: ymd || '-' },
            { label: '完工日期', value: normalizeYmd(r.completionDate) || '-' },
            { label: '使用科室', value: dept },
            { label: '设备名称', value: eq.name },
            { label: '规格型号', value: eq.model || '-' },
            { label: '出厂编号 (SN)', value: eq.sn || '-' },
            { label: '维修类型', value: typeStr || '故障维修' },
            { label: '执行人', value: r.technician || '-' },
            { label: '故障描述', value: r.faultDescription || '-' },
            { label: '处理结果', value: r.resolution || '-' },
            { label: '更换配件', value: r.partsReplaced || '无' },
            { label: '维修费用', value: `¥${Number(r.cost || 0).toLocaleString('zh-CN')}` }
          ]
        });
      }

      // Equipment PM schedule record (lastMaintenanceDate)
      const lastPmYmd = normalizeYmd(eq.lastMaintenanceDate);
      if (lastPmYmd) {
        pm.push({
          id: `pm_eq_${eq.id}`,
          category: 'pm_maintenance',
          formName: '设备PM维保档案',
          recordNo: `PM-${eq.internalNo || eq.id}`,
          date: lastPmYmd,
          timestamp: lastPmYmd,
          department: dept,
          equipmentId: eq.id,
          equipmentName: eq.name,
          equipmentModel: eq.model,
          equipmentSn: eq.sn,
          codeId: eq.codeId ? String(eq.codeId) : undefined,
          operator: eq.manager || '医学工程科',
          status: eq.nextMaintenanceDate ? `下次 ${normalizeYmd(eq.nextMaintenanceDate)}` : '已完成',
          statusTone: 'completed',
          summary: `最近维保 ${lastPmYmd}${eq.nextMaintenanceDate ? ` · 计划下次维保 ${normalizeYmd(eq.nextMaintenanceDate)}` : ''}`,
          cost: 0,
          sourceLabel: '设备台账维保档案',
          equipment: eq,
          detailFields: [
            { label: '设备名称', value: eq.name },
            { label: '使用科室', value: dept },
            { label: '型号 / SN', value: `${eq.model || '-'} / ${eq.sn || '-'}` },
            { label: '上次维保日期', value: lastPmYmd },
            { label: '下次计划维保', value: normalizeYmd(eq.nextMaintenanceDate) || '-' },
            { label: '当前设备状态', value: eq.status || '-' },
            { label: '保管责任人', value: eq.manager || '-' }
          ]
        });
      }

      // Equipment statusLogs -> inspection & change logs
      for (const log of eq.statusLogs || []) {
        const ymd = normalizeYmd(log.date);
        inspection.push({
          id: `slog_${eq.id}_${log.id}`,
          category: 'inspection',
          formName: '状态核查与变更单',
          recordNo: log.id,
          date: ymd,
          timestamp: log.date || ymd,
          department: dept,
          equipmentId: eq.id,
          equipmentName: eq.name,
          equipmentModel: eq.model,
          equipmentSn: eq.sn,
          codeId: eq.codeId ? String(eq.codeId) : undefined,
          operator: log.operator || '系统记录',
          status: `${log.fromStatus} → ${log.toStatus}`,
          statusTone: resolveStatusTone(log.toStatus),
          summary: log.reason || `${log.fromStatus} 变更为 ${log.toStatus}`,
          cost: 0,
          sourceLabel: '台账状态核查',
          equipment: eq,
          detailFields: [
            { label: '记录号', value: log.id },
            { label: '变更日期', value: log.date || ymd || '-' },
            { label: '使用科室', value: dept },
            { label: '设备名称', value: eq.name },
            { label: '状态变化', value: `${log.fromStatus} → ${log.toStatus}` },
            { label: '操作人', value: log.operator || '-' },
            { label: '核查说明', value: log.reason || '-' }
          ]
        });
      }

      // Equipment calibration & overdue safety filing -> metrology_qc
      const lastCalYmd = normalizeYmd(eq.lastCalibrationDate);
      if (lastCalYmd) {
        const nextCalYmd = normalizeYmd(eq.nextCalibrationDate);
        const todayStr = new Date().toISOString().slice(0, 10);
        const isExpired = Boolean(nextCalYmd && nextCalYmd < todayStr);
        const calStatus = isExpired ? '检定已超期' : '检定有效';
        metrology.push({
          id: `cal_eq_${eq.id}`,
          category: 'metrology_qc',
          formName: eq.isMandatoryCalibration ? '国家法定强检记录' : '周期计量校准记录',
          recordNo: eq.calibrationCertNo || `CAL-${eq.internalNo || eq.id}`,
          date: lastCalYmd,
          timestamp: lastCalYmd,
          department: dept,
          equipmentId: eq.id,
          equipmentName: eq.name,
          equipmentModel: eq.model,
          equipmentSn: eq.sn,
          codeId: eq.codeId ? String(eq.codeId) : undefined,
          operator: eq.calibrationAgency || '法定计量检定机构',
          status: calStatus,
          statusTone: isExpired ? 'warning' : 'completed',
          summary: `证书号 ${eq.calibrationCertNo || '未录'} · 有效期至 ${nextCalYmd || '未设'}`,
          cost: 0,
          sourceLabel: eq.isMandatoryCalibration ? '法定强检档案' : '周期校准档案',
          equipment: eq,
          detailFields: [
            { label: '证书编号', value: eq.calibrationCertNo || '-' },
            { label: '检定日期', value: lastCalYmd },
            { label: '有效期至', value: nextCalYmd || '-' },
            { label: '使用科室', value: dept },
            { label: '设备名称', value: eq.name },
            { label: '型号 / SN', value: `${eq.model || '-'} / ${eq.sn || '-'}` },
            { label: '检定机构', value: eq.calibrationAgency || '-' },
            { label: '是否强检', value: eq.isMandatoryCalibration ? '国家法定强检器具' : '院内周期校准' }
          ]
        });
      }

      if (eq.overdueFiling) {
        const filingYmd = normalizeYmd(eq.overdueFiling.filingDate);
        metrology.push({
          id: `ovf_${eq.id}_${eq.overdueFiling.filingNo}`,
          category: 'metrology_qc',
          formName: '超期设备安全准用评估单',
          recordNo: eq.overdueFiling.filingNo,
          date: filingYmd,
          timestamp: filingYmd,
          department: dept,
          equipmentId: eq.id,
          equipmentName: eq.name,
          equipmentModel: eq.model,
          equipmentSn: eq.sn,
          codeId: eq.codeId ? String(eq.codeId) : undefined,
          operator: eq.overdueFiling.approver || eq.overdueFiling.applicant || '医工评估组',
          status: eq.overdueFiling.safetyStatus || '已评估备案',
          statusTone: resolveStatusTone(eq.overdueFiling.safetyStatus || '已备案'),
          summary: `${eq.overdueFiling.safetyStatus} · 延用有效期至 ${eq.overdueFiling.validUntil || '-'}`,
          cost: 0,
          sourceLabel: '超期安全备案',
          equipment: eq,
          detailFields: [
            { label: '备案编号', value: eq.overdueFiling.filingNo },
            { label: '评估日期', value: filingYmd || '-' },
            { label: '延用有效期至', value: eq.overdueFiling.validUntil || '-' },
            { label: '安全结论', value: eq.overdueFiling.safetyStatus || '-' },
            { label: '申请人 / 审批人', value: `${eq.overdueFiling.applicant || '-'} / ${eq.overdueFiling.approver || '-'}` },
            { label: '评估说明', value: eq.overdueFiling.clinicalBenefitNote || eq.overdueFiling.riskAssessment || '-' }
          ]
        });
      }

      // Loan & Return records
      const loanList = [
        ...(eq.currentLoan ? [eq.currentLoan] : []),
        ...(eq.loanHistory || [])
      ];
      const seenLoanIds = new Set<string>();
      for (const ln of loanList) {
        if (!ln || seenLoanIds.has(ln.id)) continue;
        seenLoanIds.add(ln.id);
        const ymd = normalizeYmd(ln.borrowDate);
        const statusText =
          ln.loanStatus === 'returned'
            ? '已归还'
            : ln.loanStatus === 'overdue'
              ? '借用逾期'
              : '借用中';
        loans.push({
          id: `loan_${eq.id}_${ln.id}`,
          category: 'loan_return',
          formName: '应急设备借用归还单',
          recordNo: ln.id,
          date: ymd,
          timestamp: ln.borrowDate || ymd,
          department: ln.borrowingDepartment || dept,
          equipmentId: eq.id,
          equipmentName: eq.name,
          equipmentModel: eq.model,
          equipmentSn: eq.sn,
          codeId: eq.codeId ? String(eq.codeId) : undefined,
          operator: ln.borrowerName || ln.approvedBy || '借用经办人',
          status: statusText,
          statusTone: resolveStatusTone(statusText),
          summary: `${ln.borrowingDepartment || dept} 借用${ln.actualReturnDate ? ` · 已于 ${normalizeYmd(ln.actualReturnDate)} 归还` : ` · 预计 ${normalizeYmd(ln.expectedReturnDate) || '待定'} 归还`}`,
          cost: 0,
          sourceLabel: '应急调配借还单',
          equipment: eq,
          detailFields: [
            { label: '借用单号', value: ln.id },
            { label: '借出日期', value: ln.borrowDate || '-' },
            { label: '预计归还', value: ln.expectedReturnDate || '-' },
            { label: '实际归还', value: ln.actualReturnDate || '尚未归还' },
            { label: '借入科室', value: ln.borrowingDepartment || '-' },
            { label: '原属科室', value: eq.ownerDepartment || dept },
            { label: '借用人', value: [ln.borrowerName, ln.borrowerPhone].filter(Boolean).join(' ') || '-' },
            { label: '归还经办人', value: ln.returnerName || '-' },
            { label: '交接机况', value: ln.returnCondition || ln.borrowCondition || '-' },
            { label: '借用事由', value: ln.purpose || '-' }
          ]
        });
      }
    }

    // 4) Persisted mobile scan inspection audits -> inspection
    const resultLabelMap: Record<string, string> = {
      normal_present: '正常在位',
      location_mismatch: '位置变动已纠偏',
      fault_reported: '现场故障已报修',
      missing_or_idle: '闲置/未见异常'
    };
    for (const rec of liveMobileInspections) {
      if (deptRestricted && userDept && !matchesDepartment(rec.department || '', userDept)) continue;
      const eq = rec.equipmentId ? equipmentById.get(rec.equipmentId) : undefined;
      const ymd = normalizeYmd(rec.inspectionTime);
      const statusText = resultLabelMap[rec.result] || rec.statusSnapshot || '已巡检';
      inspection.push({
        id: `mob_insp_${rec.id}`,
        category: 'inspection',
        formName: '移动扫码巡检与在位盘点单',
        recordNo: rec.id,
        date: ymd,
        timestamp: rec.inspectionTime || ymd,
        department: rec.department || eq?.department || '未分配科室',
        equipmentId: rec.equipmentId,
        equipmentName: rec.equipmentName || eq?.name || '未命名设备',
        equipmentModel: rec.equipmentModel || eq?.model,
        equipmentSn: eq?.sn,
        codeId: eq?.codeId ? String(eq.codeId) : undefined,
        operator: rec.inspectorName || '现场巡检员',
        status: statusText,
        statusTone: resolveStatusTone(statusText),
        summary:
          rec.remarks ||
          `${statusText} · 外观${rec.appearanceCondition} / 电气${rec.electricalSafe ? '正常' : '异常'} / 附件${rec.accessoriesComplete ? '齐全' : '缺件'}`,
        cost: 0,
        sourceLabel: '移动扫码巡检',
        equipment: eq,
        detailFields: [
          { label: '巡检单号', value: rec.id },
          { label: '巡检时间', value: rec.inspectionTime || '-' },
          { label: '巡检人员', value: [rec.inspectorName, rec.inspectorRole].filter(Boolean).join(' · ') || '-' },
          { label: '巡检结论', value: statusText },
          { label: '系统登记位置', value: rec.recordedLocation || '-' },
          { label: '现场核查位置', value: rec.actualLocation || '-' },
          { label: '位置核对', value: rec.locationMatched ? '位置相符' : '存在偏差/已纠偏' },
          { label: '外观与清洁', value: `${rec.appearanceCondition} / ${rec.cleanliness}` },
          { label: '电气与附件', value: `电源接地${rec.electricalSafe ? '正常' : '异常'} / 附件${rec.accessoriesComplete ? '齐全' : '缺件'}` },
          ...(rec.batteryCondition ? [{ label: '电池状态', value: rec.batteryCondition }] : []),
          ...(rec.repairRequestId ? [{ label: '联动报修单号', value: rec.repairRequestId }] : []),
          ...(rec.remarks ? [{ label: '现场备注', value: rec.remarks }] : [])
        ]
      });
    }

    const sortByDateDesc = (arr: UnifiedFormRecord[]) =>
      arr.sort((a, b) => (b.timestamp || b.date || '').localeCompare(a.timestamp || a.date || ''));

    return {
      repairs: sortByDateDesc(repairs),
      pm_maintenance: sortByDateDesc(pm),
      inspection: sortByDateDesc(inspection),
      metrology_qc: sortByDateDesc(metrology),
      loan_return: sortByDateDesc(loans)
    };
  }, [equipmentList, liveWorkOrders, liveMobileInspections, frameworkRevision, equipmentById, deptRestricted, userDept]);

  // Convert live Caoliao records into UnifiedFormRecord
  const caoliaoUnifiedRecords = useMemo<UnifiedFormRecord[]>(() => {
    return caoliaoRecords
      .map((rec) => {
        const eq = rec.codeId ? equipmentById.get(`code:${rec.codeId}`) : undefined;
        const deptFromFields = rec.fields.find((f) => /科室|部门/.test(f.label) && f.value)?.value;
        const dept = eq?.department || deptFromFields || '草料在线记录';
        const statusText = rec.processStatus || rec.auditStatus || '已提交';
        return {
          id: `cl_${rec.tplId}_${rec.recordId}`,
          category: 'caoliao_online' as const,
          formName: rec.formName,
          recordNo: rec.recordNo || rec.recordId,
          date: rec.submitDate,
          timestamp: rec.submitTime || rec.submitDate,
          department: dept,
          equipmentId: eq?.id,
          equipmentName: eq?.name || rec.codeName || '关联活码记录',
          equipmentModel: eq?.model,
          equipmentSn: eq?.sn,
          codeId: rec.codeId,
          operator: rec.submitterName || '扫码填报人',
          status: statusText,
          statusTone: resolveStatusTone(statusText),
          summary: rec.summary,
          cost: 0,
          sourceLabel: `草料表单 #${rec.tplId}`,
          equipment: eq,
          detailFields: [
            { label: '表单名称', value: `${rec.formName} (#${rec.tplId})` },
            { label: '草料记录号', value: rec.recordNo || rec.recordId },
            { label: '提交时间', value: rec.submitTime || rec.submitDate || '-' },
            { label: '关联活码', value: rec.codeName ? `${rec.codeName}${rec.codeId ? ` (${rec.codeId})` : ''}` : rec.codeId || '-' },
            { label: '填报人', value: rec.submitterName || '-' },
            { label: '处理/审核状态', value: [rec.processStatus, rec.auditStatus].filter(Boolean).join(' · ') || '已提交' },
            ...rec.fields
              .filter((f) => f.value)
              .map((f) => ({ label: f.label, value: f.value }))
          ]
        };
      })
      .filter((r) => !deptRestricted || !userDept || matchesDepartment(r.department, userDept));
  }, [caoliaoRecords, equipmentById, deptRestricted, userDept]);

  // Active raw list before filters
  const rawCategoryRecords = useMemo<UnifiedFormRecord[]>(() => {
    if (activeCategory === 'caoliao_online') return caoliaoUnifiedRecords;
    return aggregatedByCategory[activeCategory] || [];
  }, [activeCategory, caoliaoUnifiedRecords, aggregatedByCategory]);

  // Status options for current category
  const availableStatuses = useMemo(() => {
    const set = new Set<string>();
    for (const r of rawCategoryRecords) {
      if (r.status) set.add(r.status);
    }
    return Array.from(set).slice(0, 20);
  }, [rawCategoryRecords]);

  // Filtered records
  const filteredRecords = useMemo(() => {
    const q = searchKey.trim().toLowerCase();
    return rawCategoryRecords.filter((r) => {
      if (dateFrom || dateTo) {
        const d = normalizeYmd(r.date || r.timestamp);
        if (!d) return false;
        if (dateFrom && d < dateFrom) return false;
        if (dateTo && d > dateTo) return false;
      }
      if (!deptRestricted && selectedDept !== 'ALL') {
        if (!matchesDepartment(r.department, selectedDept)) return false;
      }
      if (selectedStatus !== 'ALL' && r.status !== selectedStatus) {
        return false;
      }
      if (q) {
        const hay = [
          r.recordNo,
          r.formName,
          r.equipmentName,
          r.equipmentModel,
          r.equipmentSn,
          r.department,
          r.operator,
          r.status,
          r.summary,
          r.sourceLabel
        ]
          .filter(Boolean)
          .join(' ')
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [rawCategoryRecords, dateFrom, dateTo, deptRestricted, selectedDept, selectedStatus, searchKey]);

  // Reset page & status when switching category or filters
  useEffect(() => {
    setSelectedStatus('ALL');
    setCurrentPage(1);
  }, [activeCategory]);

  useEffect(() => {
    setCurrentPage(1);
  }, [dateFrom, dateTo, selectedDept, selectedStatus, searchKey, displayMode]);

  // KPI metrics
  const kpis = useMemo(() => {
    const total = filteredRecords.length;
    const eqSet = new Set(filteredRecords.map((r) => r.equipmentId || r.codeId || r.equipmentName).filter(Boolean));
    const completed = filteredRecords.filter((r) => r.statusTone === 'completed').length;
    const warning = filteredRecords.filter((r) => r.statusTone === 'warning').length;
    const totalCost = filteredRecords.reduce((sum, r) => sum + (r.cost || 0), 0);
    return {
      total,
      equipmentCount: eqSet.size,
      completed,
      warning,
      activeCount: Math.max(0, total - completed - warning),
      totalCost
    };
  }, [filteredRecords]);

  // Paginated records for table view
  const paginatedRecords = useMemo(() => {
    const start = (currentPage - 1) * pageSize;
    return filteredRecords.slice(start, start + pageSize);
  }, [filteredRecords, currentPage, pageSize]);

  // Grouped by date for timeline view
  const groupedByDate = useMemo(() => {
    const map = new Map<string, UnifiedFormRecord[]>();
    for (const r of filteredRecords) {
      const key = normalizeYmd(r.date || r.timestamp) || '未标注日期';
      const arr = map.get(key) || [];
      arr.push(r);
      map.set(key, arr);
    }
    return Array.from(map.entries()).sort((a, b) => {
      if (a[0] === '未标注日期') return 1;
      if (b[0] === '未标注日期') return -1;
      return b[0].localeCompare(a[0]);
    });
  }, [filteredRecords]);

  const hasActiveFilters =
    dateFrom !== '' ||
    dateTo !== '' ||
    (!deptRestricted && selectedDept !== 'ALL') ||
    selectedStatus !== 'ALL' ||
    searchKey.trim() !== '';

  const handleResetFilters = () => {
    setDatePreset('ALL');
    setDateFrom('');
    setDateTo('');
    setSelectedDept('ALL');
    setSelectedStatus('ALL');
    setSearchKey('');
  };

  // Filtered Caoliao form list for picker
  const filteredCaoliaoForms = useMemo(() => {
    const q = caoliaoFormSearch.trim().toLowerCase();
    if (!q) return caoliaoForms;
    return caoliaoForms.filter((f) =>
      `${f.tplId} ${f.name} ${f.number || ''}`.toLowerCase().includes(q)
    );
  }, [caoliaoForms, caoliaoFormSearch]);

  // Export CSV (UTF-8 BOM, Excel compatible, formula injection guarded)
  const handleExportCsv = () => {
    const catMeta = CATEGORY_TABS.find((t) => t.key === activeCategory);
    const headers = ['日期', '表单类型', '单据编号', '科室', '设备名称', '型号', '出厂编号', '执行/填报人', '状态', '金额(元)', '内容摘要', '数据来源'];
    const rows = filteredRecords.map((r) => [
      r.timestamp || r.date,
      r.formName,
      r.recordNo,
      r.department,
      r.equipmentName,
      r.equipmentModel || '',
      r.equipmentSn || '',
      r.operator,
      r.status,
      r.cost ? String(r.cost) : '0',
      r.summary,
      r.sourceLabel
    ]);
    const csvLines = [
      headers.map(sanitizeCsvCell).join(','),
      ...rows.map((row) => row.map(sanitizeCsvCell).join(','))
    ];
    const blob = new Blob(['\uFEFF' + csvLines.join('\r\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    const rangeTag = dateFrom || dateTo ? `_${dateFrom || '起'}_${dateTo || '止'}` : '';
    a.href = url;
    a.download = `${catMeta?.label || '表单记录'}${rangeTag}_${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const activeCategoryMeta = CATEGORY_TABS.find((t) => t.key === activeCategory) || CATEGORY_TABS[0];

  return (
    <div className="flex-1 min-h-0 flex flex-col bg-white dark:bg-slate-900 rounded-md border border-slate-200 dark:border-slate-800 overflow-hidden">
      {/* Header Bar */}
      <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex flex-col lg:flex-row lg:items-center justify-between gap-2.5 flex-none">
        <div className="min-w-0">
          <div className="flex items-center gap-2.5 flex-wrap">
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100 tracking-tight whitespace-nowrap">
              {deptRestricted && userDept ? `【${userDept}】表单记录中心` : '全院表单记录中心'}
            </h2>
            <span className="text-xs text-slate-500 dark:text-slate-400">
              跨设备按表单类型与日期垂直汇总查询
            </span>
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 truncate">
            {activeCategoryMeta.shortDesc}
          </p>
        </div>

        <div className="flex items-center gap-2 flex-wrap shrink-0">
          <div className="inline-flex items-center bg-slate-100 dark:bg-slate-800 p-0.5 rounded-md border border-slate-200 dark:border-slate-700">
            <button
              type="button"
              onClick={() => setDisplayMode('table')}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded text-xs font-medium transition cursor-pointer whitespace-nowrap shrink-0 ${
                displayMode === 'table'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-2xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              <Table2 className="w-3.5 h-3.5" />
              <span>明细表格</span>
            </button>
            <button
              type="button"
              onClick={() => setDisplayMode('timeline')}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded text-xs font-medium transition cursor-pointer whitespace-nowrap shrink-0 ${
                displayMode === 'timeline'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-2xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              <ListTree className="w-3.5 h-3.5" />
              <span>按日期分组</span>
            </button>
          </div>

          <button
            type="button"
            onClick={handleExportCsv}
            disabled={filteredRecords.length === 0}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-40 text-xs font-medium text-slate-700 dark:text-slate-200 transition cursor-pointer whitespace-nowrap shrink-0"
          >
            <Download className="w-3.5 h-3.5 text-slate-500" />
            <span>导出 CSV</span>
          </button>

          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-medium text-slate-700 dark:text-slate-200 transition cursor-pointer whitespace-nowrap shrink-0"
          >
            <Printer className="w-3.5 h-3.5 text-slate-500" />
            <span>打印台账</span>
          </button>
        </div>
      </div>

      {/* Category Switcher Tabs */}
      <div className="px-4 border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/60 flex items-center gap-1 overflow-x-auto flex-none">
        {CATEGORY_TABS.map((tab) => {
          const Icon = tab.icon;
          const isActive = activeCategory === tab.key;
          const count =
            tab.key === 'caoliao_online'
              ? caoliaoTotal || caoliaoUnifiedRecords.length
              : aggregatedByCategory[tab.key]?.length ?? 0;

          return (
            <button
              key={tab.key}
              type="button"
              onClick={() => setActiveCategory(tab.key)}
              className={`relative inline-flex items-center gap-1.5 px-3 py-2.5 text-xs font-medium transition cursor-pointer whitespace-nowrap shrink-0 border-b-2 ${
                isActive
                  ? 'border-blue-600 text-blue-700 dark:text-blue-400 font-semibold'
                  : 'border-transparent text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              <span>{tab.label}</span>
              <span className="font-mono tabular-nums text-[11px] text-slate-400 dark:text-slate-500">
                {tab.key === 'caoliao_online' && count === 0 ? '实时' : count}
              </span>
            </button>
          );
        })}
      </div>

      {/* Caoliao Online Form Selector Bar (only when caoliao_online active) */}
      {activeCategory === 'caoliao_online' && (
        <div className="px-4 py-2.5 border-b border-slate-200 dark:border-slate-800 bg-blue-50/40 dark:bg-blue-950/20 flex flex-wrap items-center justify-between gap-2 text-xs flex-none">
          <div className="flex items-center gap-2 flex-wrap flex-1 min-w-0">
            <span className="font-medium text-slate-700 dark:text-slate-200 whitespace-nowrap shrink-0">
              选择草料表单
            </span>
            <input
              type="text"
              value={caoliaoFormSearch}
              onChange={(e) => setCaoliaoFormSearch(e.target.value)}
              placeholder="过滤表单名称/编号..."
              className="w-40 px-2 py-1 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded text-xs text-slate-700 dark:text-slate-200 focus:outline-hidden focus:border-blue-500"
            />
            <select
              value={selectedCaoliaoTplId}
              onChange={(e) => setSelectedCaoliaoTplId(e.target.value)}
              aria-label="选择要查询的草料表单"
              className="px-2.5 py-1 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded text-xs text-slate-800 dark:text-slate-100 focus:outline-hidden focus:border-blue-500 max-w-[320px]"
            >
              {filteredCaoliaoForms.length === 0 ? (
                <option value={selectedCaoliaoTplId}>
                  {caoliaoFormsLoading ? '正在加载草料表单清单...' : `表单 #${selectedCaoliaoTplId}`}
                </option>
              ) : (
                filteredCaoliaoForms.map((f) => (
                  <option key={f.tplId} value={f.tplId}>
                    {f.name}{f.number ? ` (${f.number})` : ''} · #{f.tplId}
                  </option>
                ))
              )}
            </select>
            <span className="text-slate-500 dark:text-slate-400 font-mono tabular-nums whitespace-nowrap">
              共 {caoliaoForms.length || 2} 张可选表单
            </span>
          </div>

          <button
            type="button"
            onClick={() => loadCaoliaoRecords(false)}
            disabled={caoliaoLoading}
            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded border border-blue-200 dark:border-blue-800 bg-white dark:bg-slate-900 hover:bg-blue-50 dark:hover:bg-blue-950/40 text-blue-700 dark:text-blue-300 font-medium transition cursor-pointer whitespace-nowrap shrink-0"
          >
            {caoliaoLoading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <RefreshCw className="w-3.5 h-3.5" />}
            <span>实时拉取记录</span>
          </button>
        </div>
      )}

      {/* Unified Filter Bar (Date Presets + Date Range + Dept + Status + Search) */}
      <div className="px-4 py-2.5 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex flex-wrap items-center justify-between gap-2 text-xs flex-none">
        {/* Date Controls */}
        <div className="flex items-center gap-2 flex-wrap">
          <span className="inline-flex items-center gap-1 text-slate-500 dark:text-slate-400 font-medium whitespace-nowrap shrink-0">
            <Calendar className="w-3.5 h-3.5" />
            <span>日期</span>
          </span>
          <div className="flex items-center gap-0.5 bg-slate-50 dark:bg-slate-800 p-0.5 rounded-md border border-slate-200 dark:border-slate-700">
            {(
              [
                { key: 'ALL', label: '全部' },
                { key: 'TODAY', label: '今天' },
                { key: '7D', label: '近7天' },
                { key: 'MONTH', label: '本月' },
                { key: 'QUARTER', label: '本季度' },
                { key: 'YEAR', label: '今年' }
              ] as const
            ).map((opt) => (
              <button
                key={opt.key}
                type="button"
                onClick={() => applyDatePreset(opt.key)}
                className={`px-2 py-0.5 rounded text-xs font-medium transition cursor-pointer whitespace-nowrap shrink-0 ${
                  datePreset === opt.key
                    ? 'bg-slate-800 dark:bg-slate-100 text-white dark:text-slate-900'
                    : 'text-slate-600 dark:text-slate-300 hover:bg-white dark:hover:bg-slate-700'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-1.5">
            <input
              type="date"
              value={dateFrom}
              aria-label="开始日期"
              onChange={(e) => {
                setDateFrom(e.target.value);
                setDatePreset(e.target.value || dateTo ? 'CUSTOM' : 'ALL');
              }}
              className="px-2 py-1 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded text-xs font-mono tabular-nums text-slate-700 dark:text-slate-200 focus:outline-hidden focus:border-blue-500"
            />
            <span className="text-slate-400">至</span>
            <input
              type="date"
              value={dateTo}
              aria-label="结束日期"
              onChange={(e) => {
                setDateTo(e.target.value);
                setDatePreset(dateFrom || e.target.value ? 'CUSTOM' : 'ALL');
              }}
              className="px-2 py-1 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded text-xs font-mono tabular-nums text-slate-700 dark:text-slate-200 focus:outline-hidden focus:border-blue-500"
            />
          </div>
        </div>

        {/* Dept + Status + Search */}
        <div className="flex items-center gap-2 flex-wrap">
          {!deptRestricted && (
            <DepartmentIndexedSelect
              value={selectedDept}
              onChange={setSelectedDept}
              options={departments}
              allValue="ALL"
              allLabel="全院科室"
              size="xs"
              ariaLabel="按科室筛选表单记录"
              className="max-w-[150px]"
            />
          )}

          <select
            value={selectedStatus}
            onChange={(e) => setSelectedStatus(e.target.value)}
            aria-label="按状态筛选"
            className="px-2 py-1 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded text-xs text-slate-700 dark:text-slate-200 focus:outline-hidden focus:border-blue-500 max-w-[140px]"
          >
            <option value="ALL">全部状态</option>
            {availableStatuses.map((st) => (
              <option key={st} value={st}>
                {st}
              </option>
            ))}
          </select>

          <div className="relative w-48 sm:w-56">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchKey}
              onChange={(e) => setSearchKey(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && activeCategory === 'caoliao_online') {
                  loadCaoliaoRecords(false);
                }
              }}
              placeholder="搜单号/设备/SN/人员/摘要..."
              className="w-full pl-7 pr-2.5 py-1 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded text-xs text-slate-700 dark:text-slate-200 focus:outline-hidden focus:border-blue-500"
            />
          </div>

          {hasActiveFilters && (
            <button
              type="button"
              onClick={handleResetFilters}
              className="inline-flex items-center gap-1 px-2 py-1 text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 rounded transition cursor-pointer whitespace-nowrap"
              title="重置全部筛选条件"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>重置</span>
            </button>
          )}
        </div>
      </div>

      {/* KPI Strip (Single-Elevation, Tabular Figures, Zero Pills) */}
      <div className="grid grid-cols-2 lg:grid-cols-4 divide-y lg:divide-y-0 divide-x divide-slate-200 dark:divide-slate-800 border-b border-slate-200 dark:border-slate-800 bg-slate-50/40 dark:bg-slate-950/30 flex-none">
        <div className="px-4 py-2.5">
          <div className="text-[11px] text-slate-500 dark:text-slate-400">当前筛选记录数</div>
          <div className="mt-0.5 flex items-baseline gap-2">
            <span className="text-lg font-semibold font-mono tabular-nums text-slate-900 dark:text-slate-100">
              {kpis.total.toLocaleString('zh-CN')}
            </span>
            <span className="text-[11px] text-slate-500 dark:text-slate-400">
              {dateFrom || dateTo ? `${dateFrom || '不限'} ~ ${dateTo || '至今'}` : '全部历史日期'}
            </span>
          </div>
        </div>

        <div className="px-4 py-2.5">
          <div className="text-[11px] text-slate-500 dark:text-slate-400">覆盖设备台数</div>
          <div className="mt-0.5 flex items-baseline gap-2">
            <span className="text-lg font-semibold font-mono tabular-nums text-slate-900 dark:text-slate-100">
              {kpis.equipmentCount.toLocaleString('zh-CN')}
            </span>
            <span className="text-[11px] text-slate-500 dark:text-slate-400">台/码</span>
          </div>
        </div>

        <div className="px-4 py-2.5">
          <div className="text-[11px] text-slate-500 dark:text-slate-400">状态分布</div>
          <div className="mt-0.5 flex items-baseline gap-2.5 text-xs font-mono tabular-nums">
            <span className="text-emerald-700 dark:text-emerald-400 font-semibold">
              已闭环 {kpis.completed}
            </span>
            <span className="text-slate-300 dark:text-slate-700">·</span>
            <span className="text-amber-700 dark:text-amber-400">进行中 {kpis.activeCount}</span>
            {kpis.warning > 0 && (
              <>
                <span className="text-slate-300 dark:text-slate-700">·</span>
                <span className="text-rose-700 dark:text-rose-400 font-semibold">关注 {kpis.warning}</span>
              </>
            )}
          </div>
        </div>

        <div className="px-4 py-2.5">
          <div className="text-[11px] text-slate-500 dark:text-slate-400">
            {activeCategory === 'caoliao_online' ? '草料云端匹配总数' : '筛选区间累计费用'}
          </div>
          <div className="mt-0.5 flex items-baseline gap-2">
            {activeCategory === 'caoliao_online' ? (
              <>
                <span className="text-lg font-semibold font-mono tabular-nums text-slate-900 dark:text-slate-100">
                  {caoliaoTotal.toLocaleString('zh-CN')}
                </span>
                <span className="text-[11px] text-slate-500 dark:text-slate-400">
                  已加载 {caoliaoRecords.length} 条
                </span>
              </>
            ) : (
              <>
                <span className="text-lg font-semibold font-mono tabular-nums text-slate-900 dark:text-slate-100">
                  ¥{kpis.totalCost.toLocaleString('zh-CN')}
                </span>
                <span className="text-[11px] text-slate-500 dark:text-slate-400">元</span>
              </>
            )}
          </div>
        </div>
      </div>

      {/* Main Content Area */}
      <div className="flex-1 min-h-0 overflow-auto">
        {activeCategory === 'caoliao_online' && caoliaoError && (
          <div className="m-4 px-4 py-3 rounded-md border border-rose-200 dark:border-rose-900 bg-rose-50/60 dark:bg-rose-950/30 flex items-center justify-between gap-3 text-xs text-rose-700 dark:text-rose-300">
            <div className="flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{caoliaoError}</span>
            </div>
            <button
              type="button"
              onClick={() => loadCaoliaoRecords(false)}
              className="px-2.5 py-1 rounded border border-rose-300 dark:border-rose-700 bg-white dark:bg-slate-900 hover:bg-rose-50 text-rose-700 dark:text-rose-300 font-medium cursor-pointer whitespace-nowrap"
            >
              重试
            </button>
          </div>
        )}

        {activeCategory === 'caoliao_online' && caoliaoLoading && caoliaoRecords.length === 0 ? (
          <div className="h-full flex flex-col items-center justify-center py-20 text-slate-500 dark:text-slate-400 gap-2">
            <Loader2 className="w-6 h-6 animate-spin text-blue-600" />
            <p className="text-xs">正在从草料开放平台实时拉取表单记录…</p>
          </div>
        ) : filteredRecords.length === 0 ? (
          <div className="h-full flex flex-col items-center justify-center py-20 px-4 text-center">
            <FileText className="w-8 h-8 text-slate-300 dark:text-slate-600 mb-2" />
            <p className="text-sm font-medium text-slate-700 dark:text-slate-200">
              当前条件下暂无「{activeCategoryMeta.label}」记录
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
              可调整起止日期范围、切换表单类别或清除关键词后重新检索
            </p>
            {hasActiveFilters && (
              <button
                type="button"
                onClick={handleResetFilters}
                className="mt-3 px-3 py-1.5 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-medium text-slate-700 dark:text-slate-200 cursor-pointer"
              >
                清除全部筛选
              </button>
            )}
          </div>
        ) : displayMode === 'table' ? (
          <table className="w-full text-left border-collapse">
            <thead className="sticky top-0 z-10 bg-slate-50 dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 text-[11px] font-semibold text-slate-500 dark:text-slate-400 uppercase tracking-wider">
              <tr>
                <th className="py-2.5 pl-4 pr-3 whitespace-nowrap">日期 / 时间</th>
                <th className="py-2.5 px-3 whitespace-nowrap">单号 · 表单类型</th>
                <th className="py-2.5 px-3 whitespace-nowrap">设备与所属科室</th>
                <th className="py-2.5 px-3">表单内容摘要</th>
                <th className="py-2.5 px-3 whitespace-nowrap">执行/填报人</th>
                <th className="py-2.5 px-3 whitespace-nowrap">状态</th>
                {activeCategory !== 'caoliao_online' && activeCategory !== 'loan_return' && (
                  <th className="py-2.5 px-3 text-right whitespace-nowrap">费用</th>
                )}
                <th className="py-2.5 pl-3 pr-4 text-right whitespace-nowrap">操作</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80 text-xs">
              {paginatedRecords.map((rec) => (
                <tr
                  key={rec.id}
                  onClick={() => setInspectRecord(rec)}
                  className="hover:bg-slate-50/90 dark:hover:bg-slate-800/50 transition-colors cursor-pointer"
                >
                  <td className="py-2.5 pl-4 pr-3 font-mono tabular-nums text-slate-700 dark:text-slate-300 whitespace-nowrap align-top">
                    <div>{rec.date || '-'}</div>
                    {rec.timestamp && rec.timestamp.length > 10 && (
                      <div className="text-[11px] text-slate-400">{rec.timestamp.slice(11, 16)}</div>
                    )}
                  </td>
                  <td className="py-2.5 px-3 align-top whitespace-nowrap">
                    <div className="font-mono tabular-nums font-medium text-slate-900 dark:text-slate-100">
                      {rec.recordNo}
                    </div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400">
                      {rec.formName} · {rec.sourceLabel}
                    </div>
                  </td>
                  <td className="py-2.5 px-3 align-top max-w-[240px]">
                    <div className="font-medium text-slate-900 dark:text-slate-100 truncate" title={rec.equipmentName}>
                      {rec.equipmentName}
                    </div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                      {rec.department}
                      {rec.equipmentModel ? ` · ${rec.equipmentModel}` : ''}
                      {rec.equipmentSn && rec.equipmentSn !== '-' ? ` · SN:${rec.equipmentSn}` : ''}
                    </div>
                  </td>
                  <td className="py-2.5 px-3 align-top max-w-[340px]">
                    <p className="text-slate-700 dark:text-slate-300 line-clamp-2 leading-relaxed">
                      {rec.summary}
                    </p>
                  </td>
                  <td className="py-2.5 px-3 align-top whitespace-nowrap text-slate-700 dark:text-slate-300">
                    {rec.operator}
                  </td>
                  <td className="py-2.5 px-3 align-top whitespace-nowrap">
                    <span className={`font-medium ${statusTextClass(rec.statusTone)}`}>
                      {rec.status}
                    </span>
                  </td>
                  {activeCategory !== 'caoliao_online' && activeCategory !== 'loan_return' && (
                    <td className="py-2.5 px-3 align-top text-right font-mono tabular-nums text-slate-700 dark:text-slate-300 whitespace-nowrap">
                      {rec.cost && rec.cost > 0 ? `¥${rec.cost.toLocaleString('zh-CN')}` : '—'}
                    </td>
                  )}
                  <td
                    className="py-2.5 pl-3 pr-4 align-top text-right whitespace-nowrap"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <div className="inline-flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setInspectRecord(rec)}
                        className="text-blue-600 dark:text-blue-400 hover:underline font-medium cursor-pointer"
                      >
                        详情
                      </button>
                      {rec.equipment && onViewEquipmentDetails && (
                        <button
                          type="button"
                          onClick={() =>
                            onViewEquipmentDetails(
                              rec.equipment!,
                              activeCategory === 'repairs' ? 'repairs' : activeCategory === 'loan_return' ? 'loans' : 'basic'
                            )
                          }
                          className="text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 inline-flex items-center gap-0.5 cursor-pointer"
                          title="跳转查看该设备完整技术档案"
                        >
                          <span>设备</span>
                          <ExternalLink className="w-3 h-3" />
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          /* Grouped-by-Date Vertical Timeline View */
          <div className="divide-y divide-slate-200 dark:divide-slate-800">
            {groupedByDate.map(([dateKey, items]) => {
              const dayCost = items.reduce((s, x) => s + (x.cost || 0), 0);
              const weekday = formatWeekday(dateKey);
              return (
                <section key={dateKey}>
                  <div className="sticky top-0 z-10 px-4 py-2 bg-slate-50 dark:bg-slate-900/95 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between text-xs">
                    <div className="flex items-center gap-2">
                      <span className="font-mono tabular-nums font-semibold text-slate-900 dark:text-slate-100">
                        {dateKey}
                      </span>
                      {weekday && (
                        <span className="text-slate-500 dark:text-slate-400">{weekday}</span>
                      )}
                    </div>
                    <div className="font-mono tabular-nums text-slate-500 dark:text-slate-400">
                      {items.length} 条记录
                      {dayCost > 0 ? ` · 合计 ¥${dayCost.toLocaleString('zh-CN')}` : ''}
                    </div>
                  </div>
                  <div className="divide-y divide-slate-100 dark:divide-slate-800/70">
                    {items.map((rec) => (
                      <div
                        key={rec.id}
                        onClick={() => setInspectRecord(rec)}
                        className="px-4 py-2.5 hover:bg-slate-50 dark:hover:bg-slate-800/40 transition-colors cursor-pointer flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
                      >
                        <div className="min-w-0 flex-1 space-y-0.5">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="font-semibold text-slate-900 dark:text-slate-100">
                              {rec.equipmentName}
                            </span>
                            <span className="text-slate-300 dark:text-slate-700">·</span>
                            <span className="text-slate-600 dark:text-slate-300">{rec.department}</span>
                            <span className="text-slate-300 dark:text-slate-700">·</span>
                            <span className="font-mono tabular-nums text-slate-500 dark:text-slate-400">
                              {rec.recordNo}
                            </span>
                            <span className="text-slate-300 dark:text-slate-700">·</span>
                            <span className="text-slate-500 dark:text-slate-400">{rec.formName}</span>
                          </div>
                          <p className="text-slate-600 dark:text-slate-300 truncate">{rec.summary}</p>
                        </div>

                        <div className="flex items-center gap-3 shrink-0 font-mono tabular-nums">
                          <span className="text-slate-500 dark:text-slate-400 font-sans">{rec.operator}</span>
                          <span className={`font-sans font-medium ${statusTextClass(rec.statusTone)}`}>
                            {rec.status}
                          </span>
                          {rec.cost && rec.cost > 0 ? (
                            <span className="text-slate-800 dark:text-slate-200 font-medium">
                              ¥{rec.cost.toLocaleString('zh-CN')}
                            </span>
                          ) : null}
                          <ChevronRight className="w-3.5 h-3.5 text-slate-400" />
                        </div>
                      </div>
                    ))}
                  </div>
                </section>
              );
            })}
          </div>
        )}
      </div>

      {/* Footer Pagination / Load More */}
      <div className="px-4 py-2 border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex flex-wrap items-center justify-between gap-2 flex-none">
        {activeCategory === 'caoliao_online' && caoliaoHasMore ? (
          <div className="flex items-center justify-between w-full text-xs">
            <span className="text-slate-500 dark:text-slate-400 font-mono tabular-nums">
              当前已加载 {caoliaoRecords.length} / {caoliaoTotal} 条草料在线记录
            </span>
            <button
              type="button"
              onClick={() => loadCaoliaoRecords(true)}
              disabled={caoliaoLoading}
              className="inline-flex items-center gap-1.5 px-3 py-1 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 font-medium cursor-pointer"
            >
              {caoliaoLoading && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              <span>加载下一页草料记录</span>
            </button>
          </div>
        ) : displayMode === 'table' && filteredRecords.length > 0 ? (
          <div className="w-full">
            <Pagination
              currentPage={currentPage}
              totalItems={filteredRecords.length}
              pageSize={pageSize}
              onPageChange={setCurrentPage}
              onPageSizeChange={(size) => {
                setPageSize(size);
                setCurrentPage(1);
              }}
            />
          </div>
        ) : (
          <div className="w-full flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
            <span className="font-mono tabular-nums">
              共 {groupedByDate.length} 个日期分组 · {filteredRecords.length} 条记录
            </span>
            {onNavigateToTab && activeCategory === 'repairs' && (
              <button
                type="button"
                onClick={() => onNavigateToTab('repairs')}
                className="text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
              >
                前往「临床报修处置」进行派工与验签 →
              </button>
            )}
          </div>
        )}
      </div>

      {/* Record Detail Inspection Drawer/Modal */}
      {inspectRecord && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/45 flex items-center justify-end"
          onClick={() => setInspectRecord(null)}
        >
          <div
            className="w-full max-w-xl h-full bg-white dark:bg-slate-900 border-l border-slate-200 dark:border-slate-800 flex flex-col shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-start justify-between gap-3 flex-none">
              <div className="min-w-0">
                <div className="text-xs text-slate-500 dark:text-slate-400">
                  {inspectRecord.formName} · {inspectRecord.sourceLabel}
                </div>
                <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100 mt-0.5 truncate">
                  {inspectRecord.equipmentName}
                </h3>
                <div className="mt-1 flex items-center gap-2 text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400 flex-wrap">
                  <span>{inspectRecord.recordNo}</span>
                  <span>·</span>
                  <span>{inspectRecord.timestamp || inspectRecord.date || '-'}</span>
                  <span>·</span>
                  <span className={`font-sans font-medium ${statusTextClass(inspectRecord.statusTone)}`}>
                    {inspectRecord.status}
                  </span>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setInspectRecord(null)}
                className="p-1.5 rounded-md text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                aria-label="关闭表单详情"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex-1 min-h-0 overflow-y-auto px-5 py-4">
              <dl className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
                {inspectRecord.detailFields.map((field, idx) => (
                  <div key={`${field.label}_${idx}`} className="py-2.5 grid grid-cols-3 gap-3">
                    <dt className="text-slate-500 dark:text-slate-400 font-medium break-words">
                      {field.label}
                    </dt>
                    <dd className="col-span-2 text-slate-900 dark:text-slate-100 break-words whitespace-pre-wrap leading-relaxed">
                      {field.value || '—'}
                    </dd>
                  </div>
                ))}
              </dl>
            </div>

            <div className="px-5 py-3 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2 flex-none">
              <button
                type="button"
                onClick={() => setInspectRecord(null)}
                className="px-3 py-1.5 rounded-md border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
              >
                关闭
              </button>
              {inspectRecord.equipment && onViewEquipmentDetails && (
                <button
                  type="button"
                  onClick={() => {
                    const targetEq = inspectRecord.equipment!;
                    const targetTab =
                      inspectRecord.category === 'repairs'
                        ? 'repairs'
                        : inspectRecord.category === 'loan_return'
                          ? 'loans'
                          : 'basic';
                    setInspectRecord(null);
                    onViewEquipmentDetails(targetEq, targetTab);
                  }}
                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-md bg-blue-600 hover:bg-blue-700 text-white text-xs font-medium transition cursor-pointer"
                >
                  <span>打开该设备完整档案</span>
                  <ExternalLink className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
