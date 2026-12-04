import React, { useEffect, useMemo, useState } from 'react';
import {
  Monitor,
  Smartphone,
  Server,
  Cpu,
  Laptop,
  Printer,
  QrCode,
  RefreshCw,
  Plus,
  Search,
  Download,
  Edit3,
  Trash2,
  Eye,
  X,
  CheckCircle2,
  AlertTriangle,
  ExternalLink,
  ShieldCheck,
  Sparkles,
  Check,
  ArrowRightLeft,
  HandHelping,
  RotateCcw,
  Clock,
  FileText,
  UploadCloud
} from 'lucide-react';
import {
  MedicalEquipment,
  TerminalActiveLoan,
  TerminalAssetRecord,
  TerminalCirculationLog,
  TerminalDeviceType,
  TerminalStatus
} from '../../types';
import { DepartmentIndexedSelect } from '../common/DepartmentIndexedSelect';
import { Pagination } from '../Pagination';
import { QrLabelModal } from '../QrLabelModal';
import { exportRowsToCsv } from '../../utils/specialRegulatoryStore';
import {
  TerminalCirculationModal,
  TerminalCirculationMode
} from './TerminalCirculationModal';
import { TerminalVoucherPrintModal } from './TerminalVoucherPrintModal';

interface TerminalManagementViewProps {
  departmentOptions: string[];
  canEdit?: boolean;
  onShowToast?: (message: string, type?: 'success' | 'warning' | 'error' | 'info') => void;
}

const TERMINAL_TYPE_META: Record<
  TerminalDeviceType,
  { label: string; shortLabel: string }
> = {
  desktop_pc: { label: '台式计算机', shortLabel: '台式机' },
  handheld_pda: { label: '手持终端 / PDA', shortLabel: '手持PDA' },
  workstation: { label: '临床工作站', shortLabel: '工作站' },
  server: { label: '院内服务器', shortLabel: '服务器' },
  mobile_cart: { label: '笔记本 / 查房车', shortLabel: '移动终端' },
  kiosk_other: { label: '自助 / 打印终端', shortLabel: '自助终端' }
};

const TERMINAL_STATUS_OPTIONS: TerminalStatus[] = [
  '在用正常',
  '借用中',
  '备用库房',
  '故障待修',
  '停用/待报废'
];

const QUICK_EDITABLE_STATUS_OPTIONS: TerminalStatus[] = [
  '在用正常',
  '备用库房',
  '故障待修',
  '停用/待报废'
];

const HOST_LEVEL_OPTIONS = ['A', 'B', 'C', '手持移动终端', '核心业务主机'];
const DISPLAY_INTERFACE_OPTIONS = ['VGA-HDMI', 'VGA', 'HDMI', 'DP', 'HDMI-DP', '内置触控屏'];

function hasCaoliaoCode(t: TerminalAssetRecord): boolean {
  return /^\d{5,20}$/.test(String(t.codeId || '').trim()) || Boolean(t.caoliaoUrl && /^https?:\/\//i.test(t.caoliaoUrl));
}

function getLoanOverdueDays(loan?: TerminalActiveLoan | null): number {
  if (!loan?.expectedReturnDate) return 0;
  const today = new Date().toISOString().slice(0, 10);
  if (loan.expectedReturnDate >= today) return 0;
  const diffMs = new Date(today).getTime() - new Date(loan.expectedReturnDate).getTime();
  return Math.max(1, Math.floor(diffMs / 86400000));
}

function getCirculationActionLabel(action: TerminalCirculationLog['action']): string {
  switch (action) {
    case 'transfer':
      return '永久调拨';
    case 'borrow':
      return '临时借用';
    case 'return':
      return '借用归还';
    case 'fault_replace':
      return '故障顶替';
    case 'status_change':
      return '状态变更';
    case 'create':
      return '入账建档';
  }
}

function terminalToQrModalEquipment(t: TerminalAssetRecord): MedicalEquipment {
  const mapped: MedicalEquipment & Record<string, unknown> = {
    id: t.id,
    name: t.name,
    model: t.model || '-',
    sn: t.sn || '-',
    assetNo: t.serialFlowNo || t.id,
    internalNo: t.serialFlowNo || undefined,
    category: '电脑及终端',
    categoryNo: '99',
    department: t.department || '未分配科室',
    manager: t.custodian || '信息科/医工科',
    status: t.status === '故障待修' ? '故障待修' : t.status === '停用/待报废' ? '停用/报废' : '正常运行',
    purchaseDate: t.enableDate || '',
    enableDate: t.enableDate || '',
    purchasePrice: 0,
    manufacturer: t.manufacturer || TERMINAL_TYPE_META[t.terminalType]?.label || '信息终端',
    supplier: '',
    warrantyUntil: '',
    lastMaintenanceDate: '',
    nextMaintenanceDate: '',
    location: t.location || t.department || '-',
    usageLocation: t.location || undefined,
    repairCount: 0,
    repairRecords: [],
    statusLogs: [],
    codeId: t.codeId,
    caoliaoUrl: t.caoliaoUrl,
    caoliaoCodeName: t.caoliaoCodeName || t.name,
    caoliaoTemplateName: t.caoliaoTemplateName || '电脑及终端',
    caoliaoStatus: t.caoliaoStatus || '正常',
    assetCategoryType: 'non_medical_special',
    // 透传终端专属硬件与网络字段，供 B32 自定义模板任意字段插入使用
    terminalTypeLabel: TERMINAL_TYPE_META[t.terminalType]?.label || t.terminalType,
    serialFlowNo: t.serialFlowNo || '-',
    ipAddress: t.ipAddress || '-',
    hostname: t.hostname || '-',
    cpuSpec: t.cpuSpec || '-',
    hostLevel: t.hostLevel || '-',
    displayInterface: t.displayInterface || '-',
    osVersion: t.osVersion || '-',
    notes: t.notes || ''
  };
  return mapped;
}

async function safeParseJson(res: Response) {
  const txt = await res.text();
  try {
    return JSON.parse(txt);
  } catch {
    throw new Error(`服务端返回非 JSON 响应 (HTTP ${res.status})`);
  }
}

export const TerminalManagementView: React.FC<TerminalManagementViewProps> = ({
  departmentOptions,
  canEdit = true,
  onShowToast
}) => {
  const [terminals, setTerminals] = useState<TerminalAssetRecord[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  // Filters
  const [typeFilter, setTypeFilter] = useState<'all' | TerminalDeviceType>('all');
  const [codeFilter, setCodeFilter] = useState<'all' | 'coded' | 'uncoded' | 'loaned' | 'overdue' | 'standby' | 'fault'>('all');
  const [deptFilter, setDeptFilter] = useState<string>('all');
  const [keyword, setKeyword] = useState('');
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);

  // Multi-select & batch operations
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [isSyncingCaoliao, setIsSyncingCaoliao] = useState(false);
  const [isSyncingSingleFields, setIsSyncingSingleFields] = useState(false);
  const [isPrevalidating, setIsPrevalidating] = useState(false);
  const [isMinting, setIsMinting] = useState(false);
  const [prevalidateInfo, setPrevalidateInfo] = useState<any | null>(null);
  const [banner, setBanner] = useState<{ type: 'success' | 'error' | 'info'; text: string } | null>(null);

  // Detail drawer
  const [detailTerminal, setDetailTerminal] = useState<TerminalAssetRecord | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [isUpdatingStatus, setIsUpdatingStatus] = useState(false);

  // Transfer / Borrow / Return modal & Voucher print modal
  const [circulationModal, setCirculationModal] = useState<{
    isOpen: boolean;
    mode: TerminalCirculationMode;
    targets: TerminalAssetRecord[];
  }>({ isOpen: false, mode: 'transfer', targets: [] });
  const [voucherModal, setVoucherModal] = useState<{
    isOpen: boolean;
    log: TerminalCirculationLog | null;
    terminals: TerminalAssetRecord[];
  }>({ isOpen: false, log: null, terminals: [] });

  // Add / Edit modal
  const [isFormOpen, setIsFormOpen] = useState(false);
  const [editingTerminal, setEditingTerminal] = useState<TerminalAssetRecord | null>(null);
  const [isSavingForm, setIsSavingForm] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const [formName, setFormName] = useState('');
  const [formType, setFormType] = useState<TerminalDeviceType>('desktop_pc');
  const [formModel, setFormModel] = useState('');
  const [formSn, setFormSn] = useState('');
  const [formDepartment, setFormDepartment] = useState('');
  const [formLocation, setFormLocation] = useState('');
  const [formSerialFlowNo, setFormSerialFlowNo] = useState('');
  const [formEnableDate, setFormEnableDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [formIpAddress, setFormIpAddress] = useState('');
  const [formHostname, setFormHostname] = useState('');
  const [formCpuSpec, setFormCpuSpec] = useState('');
  const [formHostLevel, setFormHostLevel] = useState('');
  const [formDisplayInterface, setFormDisplayInterface] = useState('');
  const [formManufacturer, setFormManufacturer] = useState('');
  const [formCustodian, setFormCustodian] = useState('');
  const [formOsVersion, setFormOsVersion] = useState('');
  const [formStatus, setFormStatus] = useState<TerminalStatus>('在用正常');
  const [formNotes, setFormNotes] = useState('');

  // QR label print modal
  const [qrModalTargets, setQrModalTargets] = useState<TerminalAssetRecord[]>([]);
  const [isQrModalOpen, setIsQrModalOpen] = useState(false);

  const notify = (text: string, type: 'success' | 'warning' | 'error' | 'info' = 'info') => {
    setBanner({ type: type === 'warning' ? 'info' : type, text });
    if (onShowToast) onShowToast(text, type);
  };

  const fetchTerminals = async () => {
    setIsLoading(true);
    setLoadError(null);
    try {
      const res = await fetch('/api/terminals');
      const json = await safeParseJson(res);
      if (!res.ok || !json.success) {
        throw new Error(json.error || '加载终端台账失败');
      }
      setTerminals(Array.isArray(json.data) ? json.data : []);
    } catch (err: any) {
      setLoadError(err.message || '网络异常，无法加载终端台账');
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    fetchTerminals();
  }, []);

  const stats = useMemo(() => {
    const total = terminals.length;
    const coded = terminals.filter(hasCaoliaoCode).length;
    const uncoded = total - coded;
    const desktop = terminals.filter((t) => t.terminalType === 'desktop_pc').length;
    const handheld = terminals.filter((t) => t.terminalType === 'handheld_pda').length;
    const wsServer = terminals.filter((t) => t.terminalType === 'workstation' || t.terminalType === 'server').length;
    const fault = terminals.filter((t) => t.status === '故障待修').length;
    const loaned = terminals.filter((t) => t.status === '借用中').length;
    const overdue = terminals.filter(
      (t) => t.status === '借用中' && getLoanOverdueDays(t.activeLoan) > 0
    ).length;
    const standby = terminals.filter((t) => t.status === '备用库房').length;
    const rate = total > 0 ? Math.round((coded / total) * 100) : 0;
    return { total, coded, uncoded, desktop, handheld, wsServer, fault, loaned, overdue, standby, rate };
  }, [terminals]);

  const availableDepts = useMemo(() => {
    const set = new Set<string>(departmentOptions);
    terminals.forEach((t) => {
      if (t.department) set.add(t.department);
      if (t.activeLoan?.borrowDepartment) set.add(t.activeLoan.borrowDepartment);
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'zh-CN'));
  }, [departmentOptions, terminals]);

  const filteredTerminals = useMemo(() => {
    const q = keyword.trim().toLowerCase();
    return terminals.filter((t) => {
      if (typeFilter !== 'all' && t.terminalType !== typeFilter) return false;
      if (codeFilter === 'coded' && !hasCaoliaoCode(t)) return false;
      if (codeFilter === 'uncoded' && hasCaoliaoCode(t)) return false;
      if (codeFilter === 'loaned' && t.status !== '借用中') return false;
      if (codeFilter === 'overdue' && !(t.status === '借用中' && getLoanOverdueDays(t.activeLoan) > 0)) return false;
      if (codeFilter === 'standby' && t.status !== '备用库房') return false;
      if (codeFilter === 'fault' && t.status !== '故障待修') return false;
      if (deptFilter !== 'all' && t.department !== deptFilter && t.activeLoan?.borrowDepartment !== deptFilter) return false;
      if (q) {
        const hay = [
          t.name,
          t.model,
          t.sn,
          t.department,
          t.location,
          t.serialFlowNo,
          t.ipAddress,
          t.hostname,
          t.cpuSpec,
          t.hostLevel,
          t.codeId,
          t.custodian,
          t.activeLoan?.borrowDepartment,
          t.activeLoan?.borrowerName,
          t.activeLoan?.loanNo
        ]
          .filter(Boolean)
          .join(' ')
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [terminals, typeFilter, codeFilter, deptFilter, keyword]);

  const pagedTerminals = useMemo(() => {
    const start = (currentPage - 1) * pageSize;
    return filteredTerminals.slice(start, start + pageSize);
  }, [filteredTerminals, currentPage, pageSize]);

  useEffect(() => {
    setCurrentPage(1);
  }, [typeFilter, codeFilter, deptFilter, keyword]);

  const selectedTerminals = useMemo(
    () => terminals.filter((t) => selectedIds.has(t.id)),
    [terminals, selectedIds]
  );

  const selectedUncoded = useMemo(
    () => selectedTerminals.filter((t) => !hasCaoliaoCode(t)),
    [selectedTerminals]
  );

  const toggleSelectRow = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else {
        if (next.size >= 100) {
          notify('单次批量操作上限为 100 台终端', 'info');
          return prev;
        }
        next.add(id);
      }
      return next;
    });
    setPrevalidateInfo(null);
  };

  const toggleSelectPage = () => {
    const pageIds = pagedTerminals.map((t) => t.id);
    const allSelected = pageIds.length > 0 && pageIds.every((id) => selectedIds.has(id));
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (allSelected) {
        pageIds.forEach((id) => next.delete(id));
      } else {
        for (const id of pageIds) {
          if (next.size >= 100) break;
          next.add(id);
        }
      }
      return next;
    });
    setPrevalidateInfo(null);
  };

  const openAddModal = (presetType?: TerminalDeviceType) => {
    setEditingTerminal(null);
    setFormError(null);
    setFormName('');
    setFormType(presetType || 'desktop_pc');
    setFormModel('');
    setFormSn('');
    setFormDepartment('');
    setFormLocation('');
    setFormSerialFlowNo('');
    setFormEnableDate(new Date().toISOString().slice(0, 10));
    setFormIpAddress('');
    setFormHostname('');
    setFormCpuSpec('');
    setFormHostLevel(presetType === 'handheld_pda' ? '手持移动终端' : '');
    setFormDisplayInterface(presetType === 'handheld_pda' ? '内置触控屏' : '');
    setFormManufacturer('');
    setFormCustodian('');
    setFormOsVersion(presetType === 'handheld_pda' ? 'Android' : 'Windows 10');
    setFormStatus('在用正常');
    setFormNotes('');
    setIsFormOpen(true);
  };

  const openEditModal = (t: TerminalAssetRecord) => {
    setEditingTerminal(t);
    setFormError(null);
    setFormName(t.name || '');
    setFormType(t.terminalType || 'desktop_pc');
    setFormModel(t.model === '-' ? '' : t.model || '');
    setFormSn(t.sn === '-' ? '' : t.sn || '');
    setFormDepartment(t.department || '');
    setFormLocation(t.location || '');
    setFormSerialFlowNo(t.serialFlowNo || '');
    setFormEnableDate(t.enableDate || '');
    setFormIpAddress(t.ipAddress || '');
    setFormHostname(t.hostname || '');
    setFormCpuSpec(t.cpuSpec || '');
    setFormHostLevel(t.hostLevel || '');
    setFormDisplayInterface(t.displayInterface || '');
    setFormManufacturer(t.manufacturer || '');
    setFormCustodian(t.custodian || '');
    setFormOsVersion(t.osVersion || '');
    setFormStatus(t.status || '在用正常');
    setFormNotes(t.notes || '');
    setIsFormOpen(true);
  };

  const handleSaveTerminal = async (autoMintAndPrint: boolean = false) => {
    if (!formName.trim()) {
      setFormError('请填写终端名称（如：联想台式计算机 / 优博讯移动护理PDA）');
      return;
    }
    setIsSavingForm(true);
    setFormError(null);

    const payload = {
      name: formName.trim(),
      terminalType: formType,
      model: formModel.trim() || '-',
      sn: formSn.trim() || '-',
      department: formDepartment.trim() || '信息科',
      location: formLocation.trim(),
      serialFlowNo: formSerialFlowNo.trim(),
      enableDate: formEnableDate.trim(),
      ipAddress: formIpAddress.trim(),
      hostname: formHostname.trim(),
      cpuSpec: formCpuSpec.trim(),
      hostLevel: formHostLevel.trim(),
      displayInterface: formDisplayInterface.trim(),
      manufacturer: formManufacturer.trim(),
      custodian: formCustodian.trim(),
      osVersion: formOsVersion.trim(),
      status: formStatus,
      notes: formNotes.trim()
    };

    try {
      const isEdit = Boolean(editingTerminal);
      const url = isEdit ? `/api/terminals/${editingTerminal!.id}` : '/api/terminals';
      const res = await fetch(url, {
        method: isEdit ? 'PUT' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
      const json = await safeParseJson(res);
      if (!res.ok || !json.success) {
        setFormError(json.error || '保存终端台账失败');
        return;
      }

      const saved: TerminalAssetRecord = json.data;
      setTerminals((prev) =>
        isEdit ? prev.map((item) => (item.id === saved.id ? saved : item)) : [saved, ...prev]
      );
      if (detailTerminal && detailTerminal.id === saved.id) {
        setDetailTerminal(saved);
      }
      setIsFormOpen(false);

      if (!isEdit && autoMintAndPrint) {
        notify(`终端「${saved.name}」已建档，正在调用草料「电脑及终端」目录正式生码...`, 'info');
        const minted = await executeMintTerminals([saved], false);
        const finalTarget = minted[0] || saved;
        setQrModalTargets([finalTarget]);
        setIsQrModalOpen(true);
      } else {
        notify(isEdit ? `已更新终端「${saved.name}」档案` : `已新增终端「${saved.name}」至台账`, 'success');
      }
    } catch (err: any) {
      setFormError(err.message || '网络异常，保存失败');
    } finally {
      setIsSavingForm(false);
    }
  };

  const handleSyncFromCaoliao = async () => {
    setIsSyncingCaoliao(true);
    setBanner(null);
    try {
      const res = await fetch('/api/terminals/sync-caoliao', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' }
      });
      const json = await safeParseJson(res);
      if (!res.ok || !json.success) {
        notify(json.error || '同步草料「电脑及终端」目录失败', 'error');
        return;
      }
      if (Array.isArray(json.data)) {
        setTerminals(json.data);
      }
      notify(json.message || '已从草料「电脑及终端」活码目录同步完成', 'success');
    } catch (err: any) {
      notify(err.message || '同步草料目录请求异常', 'error');
    } finally {
      setIsSyncingCaoliao(false);
    }
  };

  const handlePrevalidateSelected = async () => {
    const targets = selectedUncoded.length > 0 ? selectedUncoded : selectedTerminals;
    if (targets.length === 0) {
      notify('请先勾选至少 1 台终端执行预校验', 'error');
      return;
    }
    setIsPrevalidating(true);
    setPrevalidateInfo(null);
    try {
      const res = await fetch('/api/terminals/prevalidate-caoliao', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          terminalIds: targets.map((t) => t.id),
          templateId: '362574628'
        })
      });
      const json = await safeParseJson(res);
      if (!res.ok || !json.success) {
        notify(json.error || '预校验未通过', 'error');
        return;
      }
      setPrevalidateInfo(json.data);
      notify(
        `预校验通过（零写入）：${targets.length} 台终端已对齐草料「${json.data.templateName}」模板字段，可直接正式生码。`,
        'success'
      );
    } catch (err: any) {
      notify(err.message || '预校验请求异常', 'error');
    } finally {
      setIsPrevalidating(false);
    }
  };

  const executeMintTerminals = async (
    targets: TerminalAssetRecord[],
    usePlanId: boolean = true
  ): Promise<TerminalAssetRecord[]> => {
    if (targets.length === 0) return [];
    setIsMinting(true);
    try {
      const res = await fetch('/api/terminals/mint-caoliao', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          terminalIds: targets.map((t) => t.id),
          templateId: '362574628',
          planId: usePlanId && prevalidateInfo?.planId ? prevalidateInfo.planId : undefined
        })
      });
      const json = await safeParseJson(res);
      if (!res.ok || !json.success) {
        notify(json.error || '草料正式生码失败', 'error');
        return [];
      }
      const updatedList: TerminalAssetRecord[] = Array.isArray(json.data?.updatedTerminals)
        ? json.data.updatedTerminals
        : [];
      if (updatedList.length > 0) {
        const map = new Map(updatedList.map((u) => [u.id, u]));
        setTerminals((prev) => prev.map((t) => map.get(t.id) || t));
        if (detailTerminal && map.has(detailTerminal.id)) {
          setDetailTerminal(map.get(detailTerminal.id)!);
        }
      }
      setPrevalidateInfo(null);
      notify(json.message || `已成功生成 ${updatedList.length} 个草料活码并回绑台账`, 'success');
      return updatedList;
    } catch (err: any) {
      notify(err.message || '生码请求异常', 'error');
      return [];
    } finally {
      setIsMinting(false);
    }
  };

  const handleBatchMintAndPrint = async () => {
    const targets = selectedUncoded.length > 0 ? selectedUncoded : selectedTerminals;
    if (targets.length === 0) {
      notify('请先勾选需要生码的终端', 'error');
      return;
    }
    const updated = await executeMintTerminals(targets, true);
    if (updated.length > 0) {
      setQrModalTargets(updated);
      setIsQrModalOpen(true);
    }
  };

  const handleQuickStatusUpdate = async (t: TerminalAssetRecord, newStatus: TerminalStatus) => {
    if (t.status === newStatus) return;
    setIsUpdatingStatus(true);
    try {
      const res = await fetch(`/api/terminals/${t.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status: newStatus })
      });
      const json = await safeParseJson(res);
      if (!res.ok || !json.success) {
        notify(json.error || '状态更新失败', 'error');
        return;
      }
      const updated: TerminalAssetRecord = json.data;
      setTerminals((prev) => prev.map((item) => (item.id === updated.id ? updated : item)));
      if (detailTerminal && detailTerminal.id === updated.id) {
        setDetailTerminal(updated);
      }
      notify(`已将「${updated.name}」状态更新为「${newStatus}」`, 'success');
    } catch (err: any) {
      notify(err.message || '状态更新请求异常', 'error');
    } finally {
      setIsUpdatingStatus(false);
    }
  };

  const handleDeleteTerminal = async (id: string) => {
    try {
      const res = await fetch(`/api/terminals/${id}`, { method: 'DELETE' });
      const json = await safeParseJson(res);
      if (!res.ok || !json.success) {
        notify(json.error || '删除终端记录失败', 'error');
        return;
      }
      setTerminals((prev) => prev.filter((t) => t.id !== id));
      setSelectedIds((prev) => {
        const next = new Set(prev);
        next.delete(id);
        return next;
      });
      if (detailTerminal?.id === id) setDetailTerminal(null);
      setConfirmDeleteId(null);
      notify('已删除该终端台账记录', 'success');
    } catch (err: any) {
      notify(err.message || '删除请求异常', 'error');
    }
  };

  const handleExportCsv = () => {
    const headers = [
      '名称',
      '终端类型',
      '产品型号',
      'SN',
      '归属科室',
      '当前所在位置',
      '流水号',
      '投用日期',
      'IP地址',
      '主机名',
      'CPU',
      '当前主机等级',
      '显示接口',
      '运行状态',
      '草料活码ID',
      '草料扫码链接'
    ];
    const rows = filteredTerminals.map((t) => [
      t.name,
      TERMINAL_TYPE_META[t.terminalType]?.label || t.terminalType,
      t.model || '',
      t.sn || '',
      t.department || '',
      t.location || '',
      t.serialFlowNo || '',
      t.enableDate || '',
      t.ipAddress || '',
      t.hostname || '',
      t.cpuSpec || '',
      t.hostLevel || '',
      t.displayInterface || '',
      t.status,
      t.codeId || '',
      t.caoliaoUrl || ''
    ]);
    exportRowsToCsv(`全院电脑与手持终端台账_${new Date().toISOString().slice(0, 10)}.csv`, headers, rows);
    notify(`已导出 ${filteredTerminals.length} 条终端台账 CSV`, 'success');
  };

  const openPrintForTerminals = (items: TerminalAssetRecord[]) => {
    if (items.length === 0) return;
    setQrModalTargets(items);
    setIsQrModalOpen(true);
  };

  const handleTopBatchPrint = () => {
    if (selectedTerminals.length > 0) {
      openPrintForTerminals(selectedTerminals);
      return;
    }
    if (filteredTerminals.length === 0) {
      notify('当前筛选条件下暂无可打印的终端设备', 'warning');
      return;
    }
    const batch = filteredTerminals.slice(0, 100);
    if (filteredTerminals.length > 100) {
      notify('已载入当前筛选前 100 台终端进入批量打印（如需指定设备可先勾选）', 'info');
    }
    openPrintForTerminals(batch);
  };

  const handleSelectAllFilteredTerminals = () => {
    const ids = filteredTerminals.slice(0, 100).map((t) => t.id);
    setSelectedIds(new Set(ids));
    setPrevalidateInfo(null);
    if (filteredTerminals.length > 100) {
      notify('已勾选当前筛选前 100 台终端（单次批量上限 100 台）', 'info');
    }
  };

  const getTypeIcon = (type: TerminalDeviceType) => {
    switch (type) {
      case 'handheld_pda':
        return Smartphone;
      case 'server':
        return Server;
      case 'workstation':
        return Cpu;
      case 'mobile_cart':
        return Laptop;
      case 'kiosk_other':
        return Printer;
      default:
        return Monitor;
    }
  };

  const openCirculation = (mode: TerminalCirculationMode, targets: TerminalAssetRecord[]) => {
    if (targets.length === 0) return;
    if (mode === 'transfer') {
      const loaned = targets.find((t) => t.status === '借用中');
      if (loaned) {
        notify(`终端「${loaned.name}」当前处于借用中，请先办理归还后再调拨`, 'warning');
        return;
      }
    }
    setCirculationModal({ isOpen: true, mode, targets });
  };

  const handleCirculationCompleted = (result: {
    updatedTerminals: TerminalAssetRecord[];
    log?: TerminalCirculationLog;
    message: string;
    voucherTerminals: TerminalAssetRecord[];
    openVoucherAfter?: boolean;
  }) => {
    if (result.updatedTerminals.length > 0) {
      const map = new Map<string, TerminalAssetRecord>(
        result.updatedTerminals.map((u) => [u.id, u])
      );
      setTerminals((prev) => prev.map((t) => map.get(t.id) || t));
      if (detailTerminal && map.has(detailTerminal.id)) {
        setDetailTerminal(map.get(detailTerminal.id)!);
      }
    }
    setSelectedIds(new Set());
    notify(result.message, 'success');
    if (result.openVoucherAfter && result.log) {
      setVoucherModal({
        isOpen: true,
        log: result.log,
        terminals: result.voucherTerminals
      });
    }
  };

  const handleSyncSingleTerminalFields = async (t: TerminalAssetRecord) => {
    if (!hasCaoliaoCode(t)) {
      notify('该终端尚未绑定草料活码，请先执行一键生码', 'warning');
      return;
    }
    setIsSyncingSingleFields(true);
    try {
      const res = await fetch(`/api/terminals/${t.id}/sync-caoliao-fields`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' }
      });
      const json = await safeParseJson(res);
      if (!res.ok || !json.success) {
        notify(json.error || json.message || '同步草料活码字段失败', 'error');
        return;
      }
      const updated: TerminalAssetRecord = json.data;
      setTerminals((prev) => prev.map((item) => (item.id === updated.id ? updated : item)));
      if (detailTerminal && detailTerminal.id === updated.id) {
        setDetailTerminal(updated);
      }
      notify(json.message || '已同步刷新草料活码云端字段', 'success');
    } catch (err: any) {
      notify(err.message || '同步请求异常', 'error');
    } finally {
      setIsSyncingSingleFields(false);
    }
  };

  const getStatusTextClass = (status: TerminalStatus) => {
    switch (status) {
      case '在用正常':
        return 'text-emerald-700 font-medium';
      case '借用中':
        return 'text-blue-700 font-semibold';
      case '备用库房':
        return 'text-slate-600 font-medium';
      case '故障待修':
        return 'text-rose-700 font-semibold';
      case '停用/待报废':
        return 'text-amber-700 font-medium';
    }
  };

  const allPageSelected =
    pagedTerminals.length > 0 && pagedTerminals.every((t) => selectedIds.has(t.id));

  return (
    <div className="space-y-6 pb-10">
      {/* 顶部标题与主操作栏 */}
      <div className="bg-white border border-slate-200 rounded-xl px-6 py-5 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
        <div className="min-w-0">
          <h2 className="text-xl font-bold text-slate-900 tracking-tight">
            全院计算机与手持终端管理
          </h2>
          <p className="mt-1 text-xs text-slate-500 flex flex-wrap items-center gap-x-2 gap-y-1">
            <span>直连草料活码目录：电脑及终端</span>
            <span aria-hidden="true">·</span>
            <span className="font-mono tabular-nums">模板 ID 362574628</span>
            <span aria-hidden="true">·</span>
            <span>支持院内台式电脑、手持 PDA、临床工作站及服务器建档生码与打印贴码</span>
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={handleTopBatchPrint}
            disabled={filteredTerminals.length === 0 && selectedTerminals.length === 0}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-800 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Printer className="w-3.5 h-3.5" />
            {selectedTerminals.length > 0
              ? `批量打印 (${selectedTerminals.length}台)`
              : '批量打印标牌'}
          </button>

          <button
            type="button"
            onClick={handleExportCsv}
            disabled={filteredTerminals.length === 0}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0"
          >
            <Download className="w-3.5 h-3.5" />
            导出 CSV
          </button>

          {canEdit && (
            <button
              type="button"
              onClick={handleSyncFromCaoliao}
              disabled={isSyncingCaoliao}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 disabled:opacity-60 transition-colors whitespace-nowrap shrink-0"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isSyncingCaoliao ? 'animate-spin' : ''}`} />
              {isSyncingCaoliao ? '同步草料目录中...' : '同步草料「电脑及终端」'}
            </button>
          )}

          {canEdit && (
            <button
              type="button"
              onClick={() => openAddModal()}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
            >
              <Plus className="w-3.5 h-3.5" />
              新增终端建档
            </button>
          )}
        </div>
      </div>

      {/* 4列紧凑指标带（单一平面，无嵌套卡片） */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <button
          type="button"
          onClick={() => {
            setTypeFilter('all');
            setCodeFilter('all');
          }}
          className="text-left bg-white border border-slate-200 rounded-xl px-5 py-4 hover:border-slate-300 transition-colors"
        >
          <div className="text-xs text-slate-500">在册终端总数</div>
          <div className="mt-1.5 text-2xl font-bold text-slate-900 font-mono tabular-nums">
            {stats.total}
            <span className="ml-1 text-xs font-normal text-slate-500 font-sans">台</span>
          </div>
          <div className="mt-1.5 text-xs text-slate-500 tabular-nums truncate">
            台式机 {stats.desktop} · 手持PDA {stats.handheld} · 备机库 {stats.standby}
          </div>
        </button>

        <button
          type="button"
          onClick={() => setCodeFilter(stats.uncoded > 0 ? 'uncoded' : 'coded')}
          className="text-left bg-white border border-slate-200 rounded-xl px-5 py-4 hover:border-slate-300 transition-colors"
        >
          <div className="text-xs text-slate-500">草料活码覆盖</div>
          <div className="mt-1.5 text-2xl font-bold text-emerald-700 font-mono tabular-nums">
            {stats.coded}
            <span className="ml-1.5 text-xs font-medium text-slate-500 font-mono">
              ({stats.rate}%)
            </span>
          </div>
          <div className="mt-1.5 text-xs text-slate-500 tabular-nums truncate">
            待生码 {stats.uncoded} 台 · 调拨借用可云端直刷码面内容
          </div>
        </button>

        <button
          type="button"
          onClick={() => setCodeFilter(stats.overdue > 0 ? 'overdue' : 'loaned')}
          className="text-left bg-white border border-slate-200 rounded-xl px-5 py-4 hover:border-slate-300 transition-colors"
        >
          <div className="text-xs text-slate-500">当前在借 / 超期预警</div>
          <div className="mt-1.5 flex items-baseline gap-2 font-mono tabular-nums">
            <span className="text-2xl font-bold text-blue-700">
              {stats.loaned}
              <span className="ml-1 text-xs font-normal text-slate-500 font-sans">台在借</span>
            </span>
            {stats.overdue > 0 && (
              <span className="text-xs font-semibold text-rose-700">
                · 超期 {stats.overdue} 台
              </span>
            )}
          </div>
          <div className="mt-1.5 text-xs text-slate-500 truncate">
            {stats.overdue > 0
              ? '存在超期未还终端，点击立即催还与验收'
              : '支持故障备机顶替、配件核验与交接单打印'}
          </div>
        </button>

        <button
          type="button"
          onClick={() => setCodeFilter('fault')}
          className="text-left bg-white border border-slate-200 rounded-xl px-5 py-4 hover:border-slate-300 transition-colors"
        >
          <div className="text-xs text-slate-500">故障待修终端</div>
          <div className="mt-1.5 text-2xl font-bold text-rose-700 font-mono tabular-nums">
            {stats.fault}
            <span className="ml-1 text-xs font-normal text-slate-500 font-sans">台</span>
          </div>
          <div className="mt-1.5 text-xs text-slate-500 truncate">
            可一键派发备机顶替并关联故障处置留痕
          </div>
        </button>
      </div>

      {/* 顶部状态反馈条 */}
      {banner && (
        <div
          className={`flex items-center justify-between gap-3 px-4 py-3 rounded-xl border text-xs ${
            banner.type === 'success'
              ? 'bg-emerald-50/70 border-emerald-200 text-emerald-900'
              : banner.type === 'error'
                ? 'bg-rose-50/70 border-rose-200 text-rose-900'
                : 'bg-slate-50 border-slate-200 text-slate-700'
          }`}
        >
          <div className="flex items-center gap-2 min-w-0">
            {banner.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
            ) : banner.type === 'error' ? (
              <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
            ) : (
              <ShieldCheck className="w-4 h-4 text-slate-600 shrink-0" />
            )}
            <span className="truncate">{banner.text}</span>
          </div>
          <button
            type="button"
            onClick={() => setBanner(null)}
            className="text-slate-500 hover:text-slate-800 p-1 shrink-0"
            aria-label="关闭提示"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* 主表格容器（筛选工具栏 + 批量操作条 + 数据表） */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        {/* 筛选与检索行 */}
        <div className="px-5 py-4 border-b border-slate-200 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            {/* 终端类型分段选择器 */}
            <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg overflow-x-auto max-w-full">
              {(
                [
                  ['all', '全部终端'],
                  ['desktop_pc', '台式计算机'],
                  ['handheld_pda', '手持终端 / PDA'],
                  ['workstation', '工作站'],
                  ['server', '服务器'],
                  ['mobile_cart', '笔记本 / 推车'],
                  ['kiosk_other', '自助 / 其他']
                ] as const
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setTypeFilter(key)}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                    typeFilter === key
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            {/* 活码与流转状态分段选择器 */}
            <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg overflow-x-auto max-w-full shrink-0">
              {(
                [
                  ['all', '全部'],
                  ['coded', '已生码'],
                  ['uncoded', '待生码'],
                  ['loaned', `借用中${stats.loaned > 0 ? ` (${stats.loaned})` : ''}`],
                  ['overdue', `超期未还${stats.overdue > 0 ? ` (${stats.overdue})` : ''}`],
                  ['standby', '备用库房'],
                  ['fault', '故障待修']
                ] as const
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setCodeFilter(key)}
                  className={`px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                    codeFilter === key
                      ? 'bg-white text-slate-900 shadow-xs'
                      : key === 'overdue' && stats.overdue > 0
                        ? 'text-rose-700 hover:text-rose-900'
                        : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={keyword}
                onChange={(e) => setKeyword(e.target.value)}
                placeholder="检索终端名称、型号、SN、IP地址、主机名、流水号、归属科室、位置或草料ID..."
                className="w-full pl-9 pr-8 py-2 text-xs bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-slate-900/10 focus:border-slate-400"
              />
              {keyword && (
                <button
                  type="button"
                  onClick={() => setKeyword('')}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700"
                  aria-label="清空搜索"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            <div className="w-full sm:w-56 shrink-0">
              <DepartmentIndexedSelect
                value={deptFilter}
                onChange={(val) => setDeptFilter(val || 'all')}
                options={availableDepts}
                allValue="all"
                allLabel="全部归属科室"
                ariaLabel="按归属科室筛选终端"
                className="w-full"
              />
            </div>

            <div className="text-xs text-slate-500 font-mono tabular-nums whitespace-nowrap shrink-0 self-center">
              共 {filteredTerminals.length} 台
            </div>
          </div>
        </div>

        {/* 批量操作条（勾选终端后出现） */}
        {selectedIds.size > 0 && (
          <div className="px-5 py-3 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
            <div className="text-xs text-slate-700 font-medium tabular-nums flex flex-wrap items-center gap-x-2 gap-y-1">
              <span>
                已勾选 <span className="font-mono font-bold text-slate-900">{selectedIds.size}</span> 台终端
              </span>
              <span className="text-slate-300">/</span>
              <span>
                待生码 <span className="font-mono font-semibold text-amber-700">{selectedUncoded.length}</span> 台
              </span>
              <span className="text-slate-300">/</span>
              <span>
                已生码 <span className="font-mono font-semibold text-emerald-700">{selectedIds.size - selectedUncoded.length}</span> 台
              </span>
              {filteredTerminals.length > selectedIds.size && (
                <>
                  <span className="text-slate-300">·</span>
                  <button
                    type="button"
                    onClick={handleSelectAllFilteredTerminals}
                    className="text-blue-700 hover:underline font-medium cursor-pointer whitespace-nowrap"
                  >
                    全选当前筛选 ({Math.min(filteredTerminals.length, 100)} 台)
                  </button>
                </>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {canEdit && (
                <>
                  <button
                    type="button"
                    onClick={() => openCirculation('transfer', selectedTerminals)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 whitespace-nowrap shrink-0"
                  >
                    <ArrowRightLeft className="w-3.5 h-3.5" />
                    批量调拨流转
                  </button>

                  <button
                    type="button"
                    onClick={handlePrevalidateSelected}
                    disabled={isPrevalidating}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-100 disabled:opacity-60 whitespace-nowrap shrink-0"
                  >
                    <ShieldCheck className="w-3.5 h-3.5" />
                    {isPrevalidating ? '校验中...' : '① 预校验字段'}
                  </button>

                  <button
                    type="button"
                    onClick={handleBatchMintAndPrint}
                    disabled={isMinting}
                    className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-white bg-emerald-600 rounded-lg hover:bg-emerald-700 disabled:opacity-60 whitespace-nowrap shrink-0"
                  >
                    <Sparkles className="w-3.5 h-3.5" />
                    {isMinting ? '调用草料生码中...' : '② 调用草料正式生码'}
                  </button>
                </>
              )}

              <button
                type="button"
                onClick={() => openPrintForTerminals(selectedTerminals)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-800 bg-white border border-slate-200 rounded-lg hover:bg-slate-100 whitespace-nowrap shrink-0"
              >
                <Printer className="w-3.5 h-3.5" />
                ③ 批量打印/导出贴码
              </button>

              <button
                type="button"
                onClick={() => {
                  setSelectedIds(new Set());
                  setPrevalidateInfo(null);
                }}
                className="text-xs text-slate-500 hover:text-slate-800 px-2 py-1 whitespace-nowrap shrink-0"
              >
                取消勾选
              </button>
            </div>
          </div>
        )}

        {/* 预校验通过摘要条 */}
        {prevalidateInfo && (
          <div className="px-5 py-3 bg-emerald-50/50 border-b border-emerald-200 text-xs text-emerald-900 flex flex-wrap items-center justify-between gap-2">
            <div>
              预校验已通过 · 目标模板「{prevalidateInfo.templateName}」({prevalidateInfo.templateId}) · 校验方案号{' '}
              <span className="font-mono">{prevalidateInfo.planId || '已生成'}</span> · 共对齐{' '}
              <span className="font-mono font-semibold">{prevalidateInfo.mappedPreview?.length || 0}</span> 台终端字段
            </div>
            <button
              type="button"
              onClick={() => setPrevalidateInfo(null)}
              className="text-emerald-700 hover:text-emerald-900"
            >
              收起
            </button>
          </div>
        )}

        {/* 数据表主体 */}
        {isLoading ? (
          <div className="divide-y divide-slate-100">
            {Array.from({ length: 6 }).map((_, idx) => (
              <div key={idx} className="px-5 py-3.5 flex items-center gap-4 animate-pulse">
                <div className="w-4 h-4 bg-slate-200 rounded" />
                <div className="h-4 bg-slate-200 rounded w-44" />
                <div className="h-4 bg-slate-100 rounded w-28" />
                <div className="h-4 bg-slate-100 rounded w-32" />
                <div className="h-4 bg-slate-100 rounded w-28 ml-auto" />
              </div>
            ))}
          </div>
        ) : loadError ? (
          <div className="px-6 py-14 text-center">
            <AlertTriangle className="w-8 h-8 text-rose-500 mx-auto mb-3" />
            <div className="text-sm font-medium text-slate-800">{loadError}</div>
            <button
              type="button"
              onClick={fetchTerminals}
              className="mt-4 inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-slate-900 rounded-lg hover:bg-slate-800"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              重新加载
            </button>
          </div>
        ) : filteredTerminals.length === 0 ? (
          <div className="px-6 py-16 text-center">
            <Monitor className="w-9 h-9 text-slate-300 mx-auto mb-3" />
            <div className="text-sm font-semibold text-slate-800">
              {terminals.length === 0
                ? '暂未加载到终端设备记录'
                : '当前筛选条件下没有匹配的计算机或手持终端'}
            </div>
            <p className="mt-1 text-xs text-slate-500 max-w-md mx-auto">
              {terminals.length === 0
                ? '您可以一键同步草料「电脑及终端」活码目录中的现有记录，或直接新增院内计算机与手持 PDA 终端建档并生成活码。'
                : '请尝试清空搜索关键词或切换终端类型与科室筛选条件。'}
            </p>
            <div className="mt-5 flex flex-wrap items-center justify-center gap-2.5">
              {canEdit && (
                <>
                  <button
                    type="button"
                    onClick={handleSyncFromCaoliao}
                    disabled={isSyncingCaoliao}
                    className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${isSyncingCaoliao ? 'animate-spin' : ''}`} />
                    同步草料「电脑及终端」目录
                  </button>
                  <button
                    type="button"
                    onClick={() => openAddModal()}
                    className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    新增终端建档
                  </button>
                </>
              )}
              {terminals.length > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    setTypeFilter('all');
                    setCodeFilter('all');
                    setDeptFilter('all');
                    setKeyword('');
                  }}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-slate-700 bg-slate-100 rounded-lg hover:bg-slate-200"
                >
                  重置全部筛选
                </button>
              )}
            </div>
          </div>
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50/70 text-[11px] font-semibold text-slate-500">
                    <th className="py-2.5 pl-4 pr-2 w-10">
                      <input
                        type="checkbox"
                        checked={allPageSelected}
                        onChange={toggleSelectPage}
                        aria-label="全选本页终端"
                        className="rounded border-slate-300 text-slate-900 focus:ring-slate-900"
                      />
                    </th>
                    <th className="py-2.5 px-3">终端名称与产品型号</th>
                    <th className="py-2.5 px-3">类型与硬件配置</th>
                    <th className="py-2.5 px-3">归属科室 / 当前所在位置</th>
                    <th className="py-2.5 px-3">IP地址 / 主机名</th>
                    <th className="py-2.5 px-3">SN / 流水号</th>
                    <th className="py-2.5 px-3">草料活码</th>
                    <th className="py-2.5 px-3">状态</th>
                    <th className="py-2.5 pl-3 pr-4 text-right">操作</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-xs">
                  {pagedTerminals.map((t) => {
                    const coded = hasCaoliaoCode(t);
                    const TypeIcon = getTypeIcon(t.terminalType);
                    const isChecked = selectedIds.has(t.id);
                    return (
                      <tr
                        key={t.id}
                        className={`hover:bg-slate-50/80 transition-colors ${
                          isChecked ? 'bg-slate-50' : ''
                        }`}
                      >
                        <td className="py-2.5 pl-4 pr-2 align-middle">
                          <input
                            type="checkbox"
                            checked={isChecked}
                            onChange={() => toggleSelectRow(t.id)}
                            aria-label={`勾选 ${t.name}`}
                            className="rounded border-slate-300 text-slate-900 focus:ring-slate-900"
                          />
                        </td>

                        <td className="py-2.5 px-3 align-middle max-w-[240px]">
                          <button
                            type="button"
                            onClick={() => setDetailTerminal(t)}
                            className="text-left group block w-full"
                          >
                            <div className="font-semibold text-slate-900 group-hover:text-blue-700 truncate">
                              {t.name}
                            </div>
                            <div className="text-[11px] text-slate-500 truncate mt-0.5">
                              {t.model && t.model !== '-' ? t.model : '型号待补录'}
                              {t.manufacturer ? ` · ${t.manufacturer}` : ''}
                            </div>
                          </button>
                        </td>

                        <td className="py-2.5 px-3 align-middle max-w-[200px]">
                          <div className="flex items-center gap-1.5 text-slate-800 font-medium">
                            <TypeIcon className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                            <span className="truncate">
                              {TERMINAL_TYPE_META[t.terminalType]?.shortLabel || '终端'}
                            </span>
                            {t.hostLevel && (
                              <span className="text-slate-400 font-normal truncate">
                                · {t.hostLevel}
                              </span>
                            )}
                          </div>
                          <div className="text-[11px] text-slate-500 truncate mt-0.5">
                            {[t.cpuSpec, t.displayInterface].filter(Boolean).join(' / ') || '配置待完善'}
                          </div>
                        </td>

                        <td className="py-2.5 px-3 align-middle max-w-[200px]">
                          <div className="text-slate-800 font-medium truncate">
                            {t.department || '未分配科室'}
                          </div>
                          {t.status === '借用中' && t.activeLoan ? (
                            <div
                              className={`text-[11px] truncate mt-0.5 ${
                                getLoanOverdueDays(t.activeLoan) > 0
                                  ? 'text-rose-700 font-medium'
                                  : 'text-blue-700'
                              }`}
                              title={`借用至 ${t.activeLoan.borrowDepartment} · ${t.activeLoan.borrowerName}，预计 ${t.activeLoan.expectedReturnDate} 归还`}
                            >
                              借至 {t.activeLoan.borrowDepartment} · {t.activeLoan.borrowerName}
                              {getLoanOverdueDays(t.activeLoan) > 0
                                ? ` · 超期${getLoanOverdueDays(t.activeLoan)}天`
                                : ` · ${t.activeLoan.expectedReturnDate}还`}
                            </div>
                          ) : (
                            <div className="text-[11px] text-slate-500 truncate mt-0.5">
                              {t.location || '位置未登记'}
                            </div>
                          )}
                        </td>

                        <td className="py-2.5 px-3 align-middle whitespace-nowrap">
                          <div className="font-mono tabular-nums text-slate-800">
                            {t.ipAddress || '-'}
                          </div>
                          <div className="text-[11px] font-mono text-slate-500 truncate max-w-[150px] mt-0.5">
                            {t.hostname || '-'}
                          </div>
                        </td>

                        <td className="py-2.5 px-3 align-middle whitespace-nowrap">
                          <div className="font-mono tabular-nums text-slate-800 truncate max-w-[140px]">
                            {t.sn && t.sn !== '-' ? t.sn : '-'}
                          </div>
                          <div className="text-[11px] font-mono tabular-nums text-slate-500 mt-0.5">
                            {t.serialFlowNo ? `流水 ${t.serialFlowNo}` : t.enableDate || '-'}
                          </div>
                        </td>

                        <td className="py-2.5 px-3 align-middle whitespace-nowrap">
                          {coded ? (
                            <div>
                              <div className="text-emerald-700 font-medium">已绑活码</div>
                              <div className="text-[11px] font-mono tabular-nums text-slate-500 mt-0.5">
                                {t.codeId || t.caoliaoCoding}
                              </div>
                            </div>
                          ) : (
                            <div className="text-amber-700 font-medium">待生码</div>
                          )}
                        </td>

                        <td className="py-2.5 px-3 align-middle whitespace-nowrap">
                          <div className={getStatusTextClass(t.status)}>{t.status}</div>
                          {t.status === '借用中' && getLoanOverdueDays(t.activeLoan) > 0 && (
                            <div className="text-[11px] font-mono tabular-nums text-rose-700 mt-0.5">
                              超期 {getLoanOverdueDays(t.activeLoan)} 天
                            </div>
                          )}
                        </td>

                        <td className="py-2.5 pl-3 pr-4 align-middle text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1">
                            {canEdit &&
                              (t.status === '借用中' ? (
                                <button
                                  type="button"
                                  onClick={() => openCirculation('return', [t])}
                                  className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-semibold text-blue-700 hover:bg-blue-50 rounded-md transition-colors whitespace-nowrap"
                                  title="办理终端借用归还验收"
                                >
                                  <RotateCcw className="w-3.5 h-3.5" />
                                  归还
                                </button>
                              ) : (
                                <>
                                  <button
                                    type="button"
                                    onClick={() => openCirculation('borrow', [t])}
                                    disabled={t.status === '停用/待报废'}
                                    className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-40 rounded-md transition-colors whitespace-nowrap"
                                    title="登记临时借用或备机顶替"
                                  >
                                    <HandHelping className="w-3.5 h-3.5" />
                                    借用
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => openCirculation('transfer', [t])}
                                    className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-100 rounded-md transition-colors whitespace-nowrap"
                                    title="永久调拨流转至其他科室"
                                  >
                                    <ArrowRightLeft className="w-3.5 h-3.5" />
                                    调拨
                                  </button>
                                </>
                              ))}

                            <button
                              type="button"
                              onClick={() => openPrintForTerminals([t])}
                              className={`inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                                coded
                                  ? 'text-slate-800 hover:bg-slate-100'
                                  : 'text-emerald-700 hover:bg-emerald-50 font-semibold'
                              }`}
                              title={coded ? '单台打印/导出终端标牌（支持 B32 / 标签机 / A4）' : '一键调用草料生码并单台打印'}
                            >
                              {coded ? (
                                <Printer className="w-3.5 h-3.5" />
                              ) : (
                                <QrCode className="w-3.5 h-3.5" />
                              )}
                              {coded ? '打印' : '生码打印'}
                            </button>

                            <button
                              type="button"
                              onClick={() => setDetailTerminal(t)}
                              className="p-1.5 text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded-md transition-colors"
                              title="查看终端详情与流转履历"
                              aria-label="查看终端详情"
                            >
                              <Eye className="w-3.5 h-3.5" />
                            </button>

                            {canEdit && (
                              <button
                                type="button"
                                onClick={() => openEditModal(t)}
                                className="p-1.5 text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded-md transition-colors"
                                title="编辑终端档案"
                                aria-label="编辑终端档案"
                              >
                                <Edit3 className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {filteredTerminals.length > pageSize && (
              <Pagination
                currentPage={currentPage}
                totalCount={filteredTerminals.length}
                pageSize={pageSize}
                onPageChange={setCurrentPage}
                onPageSizeChange={(size) => {
                  setPageSize(size);
                  setCurrentPage(1);
                }}
              />
            )}
          </>
        )}
      </div>

      {/* 右侧详情抽屉 */}
      {detailTerminal && (
        <div className="fixed inset-0 z-50 flex justify-end bg-slate-900/40 backdrop-blur-[1px]">
          <div className="bg-white w-full max-w-xl h-full flex flex-col border-l border-slate-200 shadow-xl">
            <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between gap-3">
              <div className="min-w-0">
                <h3 className="text-base font-bold text-slate-900 truncate">
                  {detailTerminal.name}
                </h3>
                <div className="text-xs text-slate-500 mt-0.5 flex items-center gap-2">
                  <span>{TERMINAL_TYPE_META[detailTerminal.terminalType]?.label}</span>
                  <span aria-hidden="true">·</span>
                  <span>{detailTerminal.department || '未分配科室'}</span>
                  {detailTerminal.codeId && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono tabular-nums">草料 ID {detailTerminal.codeId}</span>
                    </>
                  )}
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  setDetailTerminal(null);
                  setConfirmDeleteId(null);
                }}
                className="p-1.5 text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded-lg"
                aria-label="关闭详情"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto px-6 py-5 space-y-6">
              {/* 外观展示（若有草料实拍图） */}
              {detailTerminal.photoUrl && (
                <div className="rounded-lg border border-slate-200 overflow-hidden bg-slate-50">
                  <img
                    src={detailTerminal.photoUrl}
                    alt={`${detailTerminal.name} 外观展示`}
                    referrerPolicy="no-referrer"
                    className="w-full max-h-52 object-cover"
                    onError={(e) => {
                      (e.currentTarget as HTMLImageElement).style.display = 'none';
                    }}
                  />
                </div>
              )}

              {/* 当前在借状态横幅 */}
              {detailTerminal.status === '借用中' && detailTerminal.activeLoan && (
                <div
                  className={`rounded-lg border px-4 py-3.5 text-xs space-y-2 ${
                    getLoanOverdueDays(detailTerminal.activeLoan) > 0
                      ? 'bg-rose-50/70 border-rose-200'
                      : 'bg-blue-50/60 border-blue-200'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-slate-900">
                      正在借用中 · 单号{' '}
                      <span className="font-mono">{detailTerminal.activeLoan.loanNo}</span>
                    </span>
                    {getLoanOverdueDays(detailTerminal.activeLoan) > 0 ? (
                      <span className="inline-flex items-center gap-1 text-rose-700 font-semibold font-mono tabular-nums">
                        <Clock className="w-3.5 h-3.5" />
                        超期 {getLoanOverdueDays(detailTerminal.activeLoan)} 天
                      </span>
                    ) : (
                      <span className="text-blue-700 font-mono tabular-nums">
                        预计 {detailTerminal.activeLoan.expectedReturnDate} 归还
                      </span>
                    )}
                  </div>
                  <div className="text-slate-700 space-y-0.5">
                    <div>
                      借用科室：{detailTerminal.activeLoan.borrowDepartment} · 借用人：
                      {detailTerminal.activeLoan.borrowerName}
                      {detailTerminal.activeLoan.borrowerPhone
                        ? ` (${detailTerminal.activeLoan.borrowerPhone})`
                        : ''}
                    </div>
                    <div className="text-slate-600">
                      事由：{detailTerminal.activeLoan.loanReason}
                      {detailTerminal.activeLoan.accessories &&
                      detailTerminal.activeLoan.accessories.length > 0
                        ? ` · 随行配件：${detailTerminal.activeLoan.accessories.join('、')}`
                        : ''}
                    </div>
                  </div>
                  <div className="pt-1 flex flex-wrap items-center gap-2">
                    {canEdit && (
                      <button
                        type="button"
                        onClick={() => openCirculation('return', [detailTerminal])}
                        className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold text-white bg-slate-900 rounded-md hover:bg-slate-800 whitespace-nowrap"
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                        立即办理归还验收
                      </button>
                    )}
                    {detailTerminal.circulationLogs?.[0] && (
                      <button
                        type="button"
                        onClick={() =>
                          setVoucherModal({
                            isOpen: true,
                            log: detailTerminal.circulationLogs![0],
                            terminals: [detailTerminal]
                          })
                        }
                        className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-md hover:bg-slate-50 whitespace-nowrap"
                      >
                        <FileText className="w-3.5 h-3.5" />
                        打印借用单
                      </button>
                    )}
                  </div>
                </div>
              )}

              {/* 流转与草料云端同步快捷操作条 */}
              {canEdit && (
                <div className="flex flex-wrap items-center gap-2">
                  {detailTerminal.status === '借用中' ? (
                    <button
                      type="button"
                      onClick={() => openCirculation('return', [detailTerminal])}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-blue-700 bg-white border border-blue-200 rounded-lg hover:bg-blue-50 whitespace-nowrap"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      办理归还
                    </button>
                  ) : (
                    <>
                      <button
                        type="button"
                        onClick={() => openCirculation('transfer', [detailTerminal])}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-800 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 whitespace-nowrap"
                      >
                        <ArrowRightLeft className="w-3.5 h-3.5" />
                        永久调拨流转
                      </button>
                      <button
                        type="button"
                        disabled={detailTerminal.status === '停用/待报废'}
                        onClick={() => openCirculation('borrow', [detailTerminal])}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-800 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 disabled:opacity-40 whitespace-nowrap"
                      >
                        <HandHelping className="w-3.5 h-3.5" />
                        临时借用登记
                      </button>
                    </>
                  )}

                  {hasCaoliaoCode(detailTerminal) && (
                    <button
                      type="button"
                      disabled={isSyncingSingleFields}
                      onClick={() => handleSyncSingleTerminalFields(detailTerminal)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-emerald-700 bg-white border border-emerald-200 rounded-lg hover:bg-emerald-50 disabled:opacity-60 whitespace-nowrap"
                    >
                      <UploadCloud className="w-3.5 h-3.5" />
                      {isSyncingSingleFields ? '同步中...' : '同步最新字段至草料码'}
                    </button>
                  )}
                </div>
              )}

              {/* 状态快捷切换（非借用锁定态可用） */}
              {canEdit && detailTerminal.status !== '借用中' && (
                <div>
                  <div className="text-xs font-medium text-slate-500 mb-2">运行状态快捷更新</div>
                  <div className="grid grid-cols-4 gap-1.5 p-1 bg-slate-100 rounded-lg">
                    {QUICK_EDITABLE_STATUS_OPTIONS.map((st) => (
                      <button
                        key={st}
                        type="button"
                        disabled={isUpdatingStatus}
                        onClick={() => handleQuickStatusUpdate(detailTerminal, st)}
                        className={`py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                          detailTerminal.status === st
                            ? 'bg-white text-slate-900 shadow-xs'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        {st}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* 草料「电脑及终端」12项标准技术参数 */}
              <div>
                <h4 className="text-xs font-semibold text-slate-900 pb-2 border-b border-slate-200">
                  草料「电脑及终端」档案字段
                </h4>
                <dl className="mt-3 grid grid-cols-2 gap-x-6 gap-y-3 text-xs">
                  <div>
                    <dt className="text-slate-500">产品型号</dt>
                    <dd className="mt-0.5 font-medium text-slate-900">{detailTerminal.model || '-'}</dd>
                  </div>
                  <div>
                    <dt className="text-slate-500">SN 序列号</dt>
                    <dd className="mt-0.5 font-mono tabular-nums text-slate-900">{detailTerminal.sn || '-'}</dd>
                  </div>
                  <div>
                    <dt className="text-slate-500">归属科室</dt>
                    <dd className="mt-0.5 font-medium text-slate-900">{detailTerminal.department || '-'}</dd>
                  </div>
                  <div>
                    <dt className="text-slate-500">当前所在位置</dt>
                    <dd className="mt-0.5 font-medium text-slate-900">{detailTerminal.location || '-'}</dd>
                  </div>
                  <div>
                    <dt className="text-slate-500">流水号</dt>
                    <dd className="mt-0.5 font-mono tabular-nums text-slate-900">{detailTerminal.serialFlowNo || '-'}</dd>
                  </div>
                  <div>
                    <dt className="text-slate-500">投用日期</dt>
                    <dd className="mt-0.5 font-mono tabular-nums text-slate-900">{detailTerminal.enableDate || '-'}</dd>
                  </div>
                  <div>
                    <dt className="text-slate-500">IP 地址</dt>
                    <dd className="mt-0.5 font-mono tabular-nums text-slate-900">{detailTerminal.ipAddress || '-'}</dd>
                  </div>
                  <div>
                    <dt className="text-slate-500">主机名</dt>
                    <dd className="mt-0.5 font-mono text-slate-900">{detailTerminal.hostname || '-'}</dd>
                  </div>
                  <div>
                    <dt className="text-slate-500">CPU 处理器</dt>
                    <dd className="mt-0.5 text-slate-900">{detailTerminal.cpuSpec || '-'}</dd>
                  </div>
                  <div>
                    <dt className="text-slate-500">当前主机等级</dt>
                    <dd className="mt-0.5 text-slate-900">{detailTerminal.hostLevel || '-'}</dd>
                  </div>
                  <div>
                    <dt className="text-slate-500">显示接口</dt>
                    <dd className="mt-0.5 text-slate-900">{detailTerminal.displayInterface || '-'}</dd>
                  </div>
                  <div>
                    <dt className="text-slate-500">品牌 / 厂商</dt>
                    <dd className="mt-0.5 text-slate-900">{detailTerminal.manufacturer || '-'}</dd>
                  </div>
                  <div>
                    <dt className="text-slate-500">使用人 / 责任人</dt>
                    <dd className="mt-0.5 text-slate-900">{detailTerminal.custodian || '-'}</dd>
                  </div>
                  <div>
                    <dt className="text-slate-500">操作系统</dt>
                    <dd className="mt-0.5 text-slate-900">{detailTerminal.osVersion || '-'}</dd>
                  </div>
                </dl>
              </div>

              {/* 草料活码直连信息 */}
              <div>
                <h4 className="text-xs font-semibold text-slate-900 pb-2 border-b border-slate-200">
                  草料活码绑定状态
                </h4>
                <div className="mt-3 space-y-2 text-xs">
                  <div className="flex items-center justify-between">
                    <span className="text-slate-500">活码目录 / 模板</span>
                    <span className="text-slate-900 font-medium">
                      {detailTerminal.caoliaoTemplateName || '电脑及终端'} (362574628)
                    </span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-slate-500">草料数字 code_id</span>
                    <span className="font-mono tabular-nums text-slate-900">
                      {detailTerminal.codeId || '尚未生码'}
                    </span>
                  </div>
                  {detailTerminal.caoliaoUrl && (
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-slate-500 shrink-0">扫码直达链接</span>
                      <a
                        href={detailTerminal.caoliaoUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 text-blue-700 hover:underline font-mono truncate"
                      >
                        {detailTerminal.caoliaoUrl}
                        <ExternalLink className="w-3 h-3 shrink-0" />
                      </a>
                    </div>
                  )}
                  {detailTerminal.lastCaoliaoSyncAt && (
                    <div className="flex items-center justify-between">
                      <span className="text-slate-500">最近同步时间</span>
                      <span className="font-mono tabular-nums text-slate-600">
                        {detailTerminal.lastCaoliaoSyncAt}
                      </span>
                    </div>
                  )}
                </div>
              </div>

              {detailTerminal.notes && (
                <div>
                  <h4 className="text-xs font-semibold text-slate-900 pb-2 border-b border-slate-200">
                    备注说明
                  </h4>
                  <p className="mt-2 text-xs text-slate-700 whitespace-pre-wrap leading-relaxed">
                    {detailTerminal.notes}
                  </p>
                </div>
              )}

              {/* 流转与借用履历时间轴 */}
              <div>
                <div className="flex items-center justify-between pb-2 border-b border-slate-200">
                  <h4 className="text-xs font-semibold text-slate-900">
                    流转与借用履历时间轴
                  </h4>
                  <span className="text-[11px] text-slate-500 font-mono tabular-nums">
                    共 {detailTerminal.circulationLogs?.length || 0} 条记录
                  </span>
                </div>

                {detailTerminal.circulationLogs && detailTerminal.circulationLogs.length > 0 ? (
                  <div className="mt-3 space-y-3">
                    {detailTerminal.circulationLogs.map((log) => (
                      <div
                        key={log.id}
                        className="rounded-lg border border-slate-200 px-3.5 py-2.5 text-xs space-y-1.5"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-2 min-w-0">
                            <span className="font-semibold text-slate-900">
                              {getCirculationActionLabel(log.action)}
                            </span>
                            <span className="font-mono text-[11px] text-slate-500 truncate">
                              {log.voucherNo}
                            </span>
                          </div>
                          <div className="flex items-center gap-2 shrink-0">
                            <span className="font-mono text-[11px] text-slate-500 tabular-nums">
                              {log.timestamp}
                            </span>
                            {(log.action === 'transfer' ||
                              log.action === 'borrow' ||
                              log.action === 'return' ||
                              log.action === 'fault_replace') && (
                              <button
                                type="button"
                                onClick={() =>
                                  setVoucherModal({
                                    isOpen: true,
                                    log,
                                    terminals: [detailTerminal]
                                  })
                                }
                                className="text-[11px] text-blue-700 hover:underline whitespace-nowrap"
                              >
                                打印凭证
                              </button>
                            )}
                          </div>
                        </div>

                        {(log.fromDepartment || log.toDepartment) && (
                          <div className="text-slate-700">
                            {log.fromDepartment || '-'} → {log.toDepartment || '-'}
                            {log.toLocation ? `（${log.toLocation}）` : ''}
                          </div>
                        )}

                        <div className="text-[11px] text-slate-500 flex flex-wrap items-center gap-x-2 gap-y-0.5">
                          <span>经办：{log.operatorName}</span>
                          {log.borrowerName && <span>· 借用人：{log.borrowerName}</span>}
                          {log.expectedReturnDate && (
                            <span className="font-mono tabular-nums">
                              · 预计还：{log.expectedReturnDate}
                            </span>
                          )}
                          {log.returnCondition && <span>· 验收：{log.returnCondition}</span>}
                          {log.reason && <span>· {log.reason}</span>}
                        </div>

                        {log.accessories && log.accessories.length > 0 && (
                          <div className="text-[11px] text-slate-500">
                            随行配件：{log.accessories.join('、')}
                          </div>
                        )}

                        {log.caoliaoSyncNote && (
                          <div
                            className={`text-[11px] ${
                              log.caoliaoSynced ? 'text-emerald-700' : 'text-slate-400'
                            }`}
                          >
                            草料活码：{log.caoliaoSyncNote}
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="mt-3 text-xs text-slate-400 py-3">
                    暂无调拨或借用流转记录，可通过上方「永久调拨流转」或「临时借用登记」发起。
                  </div>
                )}
              </div>
            </div>

            <div className="px-6 py-4 border-t border-slate-200 bg-slate-50 flex items-center justify-between gap-2">
              {canEdit ? (
                confirmDeleteId === detailTerminal.id ? (
                  <div className="flex items-center gap-2 text-xs">
                    <span className="text-rose-700 font-medium">确认删除？</span>
                    <button
                      type="button"
                      onClick={() => handleDeleteTerminal(detailTerminal.id)}
                      className="px-2.5 py-1 text-white bg-rose-600 rounded-md hover:bg-rose-700 font-medium"
                    >
                      确认
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteId(null)}
                      className="px-2 py-1 text-slate-600 hover:text-slate-900"
                    >
                      取消
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => setConfirmDeleteId(detailTerminal.id)}
                    className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-rose-700 hover:bg-rose-50 rounded-lg transition-colors"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    删除
                  </button>
                )
              ) : (
                <div />
              )}

              <div className="flex items-center gap-2">
                {canEdit && (
                  <button
                    type="button"
                    onClick={() => openEditModal(detailTerminal)}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-100 whitespace-nowrap"
                  >
                    <Edit3 className="w-3.5 h-3.5" />
                    编辑资料
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => openPrintForTerminals([detailTerminal])}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 whitespace-nowrap"
                >
                  <Printer className="w-3.5 h-3.5" />
                  {hasCaoliaoCode(detailTerminal) ? '打印 / 导出标牌' : '一键生码并打印'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* 新增 / 编辑终端建档弹窗 */}
      {isFormOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-[1px]">
          <div className="bg-white border border-slate-200 rounded-xl w-full max-w-3xl max-h-[90vh] flex flex-col shadow-xl overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
              <div>
                <h3 className="text-base font-bold text-slate-900">
                  {editingTerminal ? '编辑终端档案' : '新增全院计算机 / 手持终端建档'}
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  字段已对齐草料「电脑及终端」活码模板 (362574628)，新建后可直接生码并打印贴码
                </p>
              </div>
              <button
                type="button"
                onClick={() => setIsFormOpen(false)}
                className="p-1.5 text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded-lg"
                aria-label="关闭弹窗"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto px-6 py-5 space-y-5">
              {formError && (
                <div className="px-3.5 py-2.5 rounded-lg bg-rose-50 border border-rose-200 text-xs text-rose-800 flex items-center gap-2">
                  <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
                  <span>{formError}</span>
                </div>
              )}

              {/* 终端类型快选 */}
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1.5">
                  终端类别
                </label>
                <div className="grid grid-cols-3 sm:grid-cols-6 gap-1.5 p-1 bg-slate-100 rounded-lg">
                  {(Object.keys(TERMINAL_TYPE_META) as TerminalDeviceType[]).map((key) => (
                    <button
                      key={key}
                      type="button"
                      onClick={() => {
                        setFormType(key);
                        if (key === 'handheld_pda') {
                          if (!formDisplayInterface) setFormDisplayInterface('内置触控屏');
                          if (!formHostLevel) setFormHostLevel('手持移动终端');
                        }
                      }}
                      className={`py-1.5 px-2 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                        formType === key
                          ? 'bg-white text-slate-900 shadow-xs'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      {TERMINAL_TYPE_META[key].shortLabel}
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    名称 <span className="text-rose-600">*</span>
                  </label>
                  <input
                    type="text"
                    value={formName}
                    onChange={(e) => setFormName(e.target.value)}
                    placeholder="如：Lenovo微型计算机 / 优博讯移动护理PDA"
                    className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg focus:outline-none focus:border-slate-500"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    产品型号
                  </label>
                  <input
                    type="text"
                    value={formModel}
                    onChange={(e) => setFormModel(e.target.value)}
                    placeholder="如：启天M435 / OptiPlex 7090 / DT50"
                    className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg focus:outline-none focus:border-slate-500"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    归属科室
                  </label>
                  <DepartmentIndexedSelect
                    value={formDepartment}
                    onChange={setFormDepartment}
                    options={availableDepts}
                    allValue=""
                    allLabel="请选择归属科室"
                    placeholder="选择或检索归属科室"
                    ariaLabel="选择终端归属科室"
                    className="w-full"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    当前所在位置
                  </label>
                  <input
                    type="text"
                    value={formLocation}
                    onChange={(e) => setFormLocation(e.target.value)}
                    placeholder="如：门诊楼3楼护士站 / 住院部7楼西病区"
                    className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg focus:outline-none focus:border-slate-500"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    SN（出厂序列号）
                  </label>
                  <input
                    type="text"
                    value={formSn}
                    onChange={(e) => setFormSn(e.target.value)}
                    placeholder="机身条码 SN"
                    className="w-full px-3 py-2 text-xs font-mono border border-slate-200 rounded-lg focus:outline-none focus:border-slate-500"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    流水号
                  </label>
                  <input
                    type="text"
                    value={formSerialFlowNo}
                    onChange={(e) => setFormSerialFlowNo(e.target.value)}
                    placeholder="院内流水号或资产贴标编号"
                    className="w-full px-3 py-2 text-xs font-mono border border-slate-200 rounded-lg focus:outline-none focus:border-slate-500"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    IP 地址
                  </label>
                  <input
                    type="text"
                    value={formIpAddress}
                    onChange={(e) => setFormIpAddress(e.target.value)}
                    placeholder="如：192.168.10.52"
                    className="w-full px-3 py-2 text-xs font-mono border border-slate-200 rounded-lg focus:outline-none focus:border-slate-500"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    主机名
                  </label>
                  <input
                    type="text"
                    value={formHostname}
                    onChange={(e) => setFormHostname(e.target.value)}
                    placeholder="如：WL-ICU-PC01 / PDA-N7-03"
                    className="w-full px-3 py-2 text-xs font-mono border border-slate-200 rounded-lg focus:outline-none focus:border-slate-500"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    CPU 处理器
                  </label>
                  <input
                    type="text"
                    value={formCpuSpec}
                    onChange={(e) => setFormCpuSpec(e.target.value)}
                    placeholder="如：Intel Core i5-12400 / 骁龙662"
                    className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg focus:outline-none focus:border-slate-500"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    当前主机等级
                  </label>
                  <input
                    type="text"
                    list="terminal-host-levels"
                    value={formHostLevel}
                    onChange={(e) => setFormHostLevel(e.target.value)}
                    placeholder="如：二级主机 / 手持移动终端"
                    className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg focus:outline-none focus:border-slate-500"
                  />
                  <datalist id="terminal-host-levels">
                    {HOST_LEVEL_OPTIONS.map((opt) => (
                      <option key={opt} value={opt} />
                    ))}
                  </datalist>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    显示接口
                  </label>
                  <input
                    type="text"
                    list="terminal-display-interfaces"
                    value={formDisplayInterface}
                    onChange={(e) => setFormDisplayInterface(e.target.value)}
                    placeholder="如：HDMI / VGA / DP / 内置触控屏"
                    className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg focus:outline-none focus:border-slate-500"
                  />
                  <datalist id="terminal-display-interfaces">
                    {DISPLAY_INTERFACE_OPTIONS.map((opt) => (
                      <option key={opt} value={opt} />
                    ))}
                  </datalist>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    投用日期
                  </label>
                  <input
                    type="date"
                    value={formEnableDate}
                    onChange={(e) => setFormEnableDate(e.target.value)}
                    className="w-full px-3 py-2 text-xs font-mono border border-slate-200 rounded-lg focus:outline-none focus:border-slate-500"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    品牌 / 生产厂商
                  </label>
                  <input
                    type="text"
                    value={formManufacturer}
                    onChange={(e) => setFormManufacturer(e.target.value)}
                    placeholder="如：联想 / DELL / 优博讯 / 斑马"
                    className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg focus:outline-none focus:border-slate-500"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    使用人 / 责任人
                  </label>
                  <input
                    type="text"
                    value={formCustodian}
                    onChange={(e) => setFormCustodian(e.target.value)}
                    placeholder="科室使用人或保管人姓名"
                    className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg focus:outline-none focus:border-slate-500"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    操作系统
                  </label>
                  <input
                    type="text"
                    value={formOsVersion}
                    onChange={(e) => setFormOsVersion(e.target.value)}
                    placeholder="如：Windows 10 / 银河麒麟 / Android 12"
                    className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg focus:outline-none focus:border-slate-500"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    运行状态
                  </label>
                  <select
                    value={formStatus}
                    onChange={(e) => setFormStatus(e.target.value as TerminalStatus)}
                    className="w-full px-3 py-2 text-xs bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-slate-500"
                  >
                    {TERMINAL_STATUS_OPTIONS.map((st) => (
                      <option key={st} value={st}>
                        {st}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  备注（外设/底座电池/绑定无线AP等补充信息）
                </label>
                <textarea
                  rows={2}
                  value={formNotes}
                  onChange={(e) => setFormNotes(e.target.value)}
                  placeholder="可选填写..."
                  className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg focus:outline-none focus:border-slate-500"
                />
              </div>
            </div>

            <div className="px-6 py-4 border-t border-slate-200 bg-slate-50 flex flex-wrap items-center justify-end gap-2.5">
              <button
                type="button"
                onClick={() => setIsFormOpen(false)}
                className="px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-100 whitespace-nowrap"
              >
                取消
              </button>

              <button
                type="button"
                disabled={isSavingForm}
                onClick={() => handleSaveTerminal(false)}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-slate-900 bg-white border border-slate-300 rounded-lg hover:bg-slate-100 disabled:opacity-60 whitespace-nowrap"
              >
                <Check className="w-3.5 h-3.5" />
                {isSavingForm ? '保存中...' : editingTerminal ? '保存修改' : '仅保存建档'}
              </button>

              {!editingTerminal && (
                <button
                  type="button"
                  disabled={isSavingForm}
                  onClick={() => handleSaveTerminal(true)}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-emerald-600 rounded-lg hover:bg-emerald-700 disabled:opacity-60 whitespace-nowrap"
                >
                  <QrCode className="w-3.5 h-3.5" />
                  保存并生成草料码 · 打印贴码
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* 复用统一草料标牌打印弹窗（绑定「电脑及终端」模板 362574628 与终端生码路由） */}
      <QrLabelModal
        isOpen={isQrModalOpen}
        onClose={() => setIsQrModalOpen(false)}
        equipmentList={qrModalTargets.map(terminalToQrModalEquipment)}
        caoliaoTemplateId="362574628"
        mintEndpoint="/api/terminals/mint-caoliao"
        mintPayloadKey="terminalIds"
        onEquipmentUpdated={(updatedItems) => {
          const map = new Map<string, MedicalEquipment>(updatedItems.map((u) => [u.id, u]));
          setTerminals((prev) =>
            prev.map((t) => {
              const u = map.get(t.id);
              if (!u) return t;
              return {
                ...t,
                codeId: u.codeId || t.codeId,
                caoliaoUrl: u.caoliaoUrl || t.caoliaoUrl,
                caoliaoCodeName: u.caoliaoCodeName || t.caoliaoCodeName,
                caoliaoTemplateId: '362574628',
                caoliaoTemplateName: '电脑及终端',
                caoliaoStatus: '正常'
              };
            })
          );
        }}
      />
      {/* 终端调拨 / 借用 / 归还闭环弹窗 */}
      <TerminalCirculationModal
        isOpen={circulationModal.isOpen}
        mode={circulationModal.mode}
        targets={circulationModal.targets}
        allTerminals={terminals}
        departmentOptions={availableDepts}
        onClose={() => setCirculationModal((prev) => ({ ...prev, isOpen: false }))}
        onCompleted={handleCirculationCompleted}
      />

      {/* 终端调拨 / 借用 / 归还 A4 纸面交接单打印弹窗 */}
      <TerminalVoucherPrintModal
        isOpen={voucherModal.isOpen}
        onClose={() => setVoucherModal((prev) => ({ ...prev, isOpen: false }))}
        log={voucherModal.log}
        terminals={voucherModal.terminals}
      />
    </div>
  );
};
