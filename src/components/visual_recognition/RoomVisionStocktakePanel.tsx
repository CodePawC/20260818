import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Camera,
  CheckCircle2,
  ClipboardCheck,
  AlertTriangle,
  AlertCircle,
  Sparkles,
  Building2,
  MapPin,
  ChevronDown,
  ChevronUp,
  CheckSquare,
  Download,
  RotateCcw,
  ListChecks
} from 'lucide-react';
import type { DepartmentMaster, MedicalEquipment } from '../../types';
import type { StocktakeCampaign, StocktakeCampaignSummary, StocktakeItemStatus } from '../../types/stocktakeTypes';
import type {
  RoomDetectedDevice,
  RoomVisionStocktakeResponse
} from '../../types/visualRecognitionTypes';
import {
  VisualPhotoCaptureZone,
  type CapturedPhotoItem
} from './VisualPhotoCaptureZone';
import { parseApiJsonResponse } from '../../utils/safeApiJson';

type EnrichedCampaign = StocktakeCampaign & { summary: StocktakeCampaignSummary };

interface RoomVisionStocktakePanelProps {
  departments: DepartmentMaster[];
  equipmentList: MedicalEquipment[];
  initialCampaignId?: string;
  initialDepartment?: string;
  onStocktakeCommitted?: (updatedCampaign?: EnrichedCampaign) => void;
}

interface ReviewMatchRow {
  tempId: string;
  checked: boolean;
  equipmentId: string;
  detectedName: string;
  locationInFrame: string;
  confidence: 'high' | 'medium' | 'low';
  matchReason: string;
}

interface ReviewSurplusRow {
  tempId: string;
  checked: boolean;
  name: string;
  model: string;
  location: string;
  remark: string;
  estimatedCount: number;
}

const ITEM_STATUS_LABEL: Record<StocktakeItemStatus, { label: string; cls: string }> = {
  unverified: { label: '待核验', cls: 'text-[var(--app-text-muted)] bg-[var(--app-surface-subtle)] border-[var(--app-border)]' },
  matched: { label: '在位相符', cls: 'text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-900' },
  relocated: { label: '移位差异', cls: 'text-amber-800 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/40 border-amber-200 dark:border-amber-900' },
  missing: { label: '盘亏待查', cls: 'text-rose-700 dark:text-rose-300 bg-rose-50 dark:bg-rose-950/40 border-rose-200 dark:border-rose-900' }
};

export const RoomVisionStocktakePanel: React.FC<RoomVisionStocktakePanelProps> = ({
  departments,
  equipmentList,
  initialCampaignId = '',
  initialDepartment = '',
  onStocktakeCommitted
}) => {
  const [campaigns, setCampaigns] = useState<EnrichedCampaign[]>([]);
  const [selectedCampaignId, setSelectedCampaignId] = useState(initialCampaignId);
  const [department, setDepartment] = useState(initialDepartment);
  const [roomLocation, setRoomLocation] = useState('');
  const [photos, setPhotos] = useState<CapturedPhotoItem[]>([]);
  const [bookSearch, setBookSearch] = useState('');

  const [scanning, setScanning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<RoomVisionStocktakeResponse | null>(null);

  const [matchRows, setMatchRows] = useState<ReviewMatchRow[]>([]);
  const [surplusRows, setSurplusRows] = useState<ReviewSurplusRow[]>([]);
  const [showMissingBook, setShowMissingBook] = useState(false);

  const [committing, setCommitting] = useState(false);
  const [commitResult, setCommitResult] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const loadCampaigns = useCallback(async () => {
    try {
      const res = await fetch('/api/stocktake/campaigns');
      const json = await parseApiJsonResponse(res, '加载盘点批次失败');
      if (res.ok && json.success && Array.isArray(json.data)) {
        const list = json.data as EnrichedCampaign[];
        setCampaigns(list);
        setSelectedCampaignId(prev => {
          if (prev && list.some(c => c.id === prev)) return prev;
          const active = list.find(c => c.status !== 'completed') || list[0];
          return active?.id || '';
        });
      }
    } catch {
      // ignore
    }
  }, []);

  useEffect(() => {
    void loadCampaigns();
  }, [loadCampaigns]);

  const deptOptions = useMemo(() => {
    const set = new Set<string>();
    departments.forEach(d => d.name && set.add(d.name));
    equipmentList.forEach(e => e.department && set.add(e.department));
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'zh-CN'));
  }, [departments, equipmentList]);

  useEffect(() => {
    if (!department && deptOptions.length > 0) {
      setDepartment(deptOptions[0]);
    }
  }, [department, deptOptions]);

  const activeCampaign = useMemo(
    () => campaigns.find(c => c.id === selectedCampaignId) || null,
    [campaigns, selectedCampaignId]
  );

  const campaignStatusByEqId = useMemo(() => {
    const map = new Map<string, StocktakeItemStatus>();
    if (activeCampaign) {
      activeCampaign.items.forEach(it => map.set(it.equipmentId, it.status));
    }
    return map;
  }, [activeCampaign]);

  const deptEquipment = useMemo(
    () => equipmentList.filter(e => e.status !== '停用/报废' && e.department === department),
    [equipmentList, department]
  );

  const filteredDeptBook = useMemo(() => {
    const kw = bookSearch.trim().toLowerCase();
    if (!kw) return deptEquipment;
    return deptEquipment.filter(e =>
      `${e.name} ${e.model || ''} ${e.assetNo || ''} ${e.sn || ''} ${e.location || e.usageLocation || ''}`
        .toLowerCase()
        .includes(kw)
    );
  }, [deptEquipment, bookSearch]);

  const deptVerifiedCount = useMemo(() => {
    return deptEquipment.filter(e => campaignStatusByEqId.get(e.id) === 'matched').length;
  }, [deptEquipment, campaignStatusByEqId]);

  const eqMap = useMemo(() => {
    const map = new Map<string, MedicalEquipment>();
    equipmentList.forEach(e => map.set(e.id, e));
    return map;
  }, [equipmentList]);

  const buildReviewRowsFromResult = (data: RoomVisionStocktakeResponse) => {
    const matches: ReviewMatchRow[] = [];
    const surpluses: ReviewSurplusRow[] = [];
    const usedEqIds = new Set<string>();

    (data.detectedDevices || []).forEach((det: RoomDetectedDevice) => {
      if (det.suggestedStatus === 'matched' && det.matchedEquipmentIds.length > 0) {
        det.matchedEquipmentIds.forEach((eqId, idx) => {
          if (usedEqIds.has(eqId)) return;
          usedEqIds.add(eqId);
          matches.push({
            tempId: `${det.tempId}-M${idx}`,
            checked: det.confidence !== 'low',
            equipmentId: eqId,
            detectedName: det.detectedName,
            locationInFrame: det.locationInFrame,
            confidence: det.confidence,
            matchReason: det.matchReason || det.visualFeatures || '全景画面视觉外观吻合'
          });
        });
      } else {
        surpluses.push({
          tempId: det.tempId,
          checked: false,
          name: det.detectedName,
          model: det.brandOrModelCue || '待现场复核型号',
          location: roomLocation.trim()
            ? `${roomLocation.trim()}（${det.locationInFrame}）`
            : det.locationInFrame,
          remark: `房间全景视觉盘点识别约 ${det.estimatedCount} 台；外观依据：${det.visualFeatures || det.category}`,
          estimatedCount: det.estimatedCount
        });
      }
    });

    setMatchRows(matches);
    setSurplusRows(surpluses);
  };

  const handleAnalyzeRoom = async () => {
    if (!department) {
      setError('请先选择目标使用科室');
      return;
    }
    if (photos.length === 0) {
      setError('请先拍摄或上传 1~4 张房间全景照片');
      return;
    }
    setScanning(true);
    setError(null);
    setCommitResult(null);
    try {
      const res = await fetch('/api/visual-recognition/room-stocktake', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          images: photos.map(p => p.dataUrl),
          department,
          roomLocation: roomLocation.trim() || undefined,
          campaignId: selectedCampaignId || undefined
        })
      });
      const json = await parseApiJsonResponse(res, '房间全景视觉盘点识别失败');
      if (!res.ok || !json.success) {
        throw new Error(json.error || '房间全景视觉盘点识别失败');
      }
      const data = json.data as RoomVisionStocktakeResponse;
      setResult(data);
      buildReviewRowsFromResult(data);
    } catch (err: any) {
      setError(err?.message || '房间全景识别失败，请稍后重试');
    } finally {
      setScanning(false);
    }
  };

  const handleExportVisionChecklistCsv = () => {
    if (!result) return;
    const esc = (v: unknown) => {
      const s = String(v ?? '').replace(/\r?\n/g, ' ');
      return `"${(/^[=+\-@\t\r]/.test(s) ? `'${s}` : s).replace(/"/g, '""')}"`;
    };
    const headers = ['分类', '画面识别名称', '对应账面设备', '资产编号', '画面位置', '状态/勾选', '说明'];
    const rows: string[][] = [];
    matchRows.forEach(r => {
      const eq = eqMap.get(r.equipmentId);
      rows.push(['已匹配账面', r.detectedName, eq?.name || r.equipmentId, eq?.assetNo || '', r.locationInFrame, r.checked ? '已勾选在位' : '未勾选', r.matchReason]);
    });
    surplusRows.forEach(s => {
      rows.push(['疑似盘盈', s.name, '账外/待核', '', s.location, s.checked ? '已勾选盘盈' : '未勾选', s.remark]);
    });
    result.missingBookItems.forEach(m => {
      rows.push(['账面未入镜', '未拍到', m.name, m.assetNo, m.bookLocation, '待补拍核实', m.status]);
    });
    const csv = '\uFEFF' + [headers, ...rows].map(r => r.map(esc).join(',')).join('\r\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `房间全景视觉盘点核对单_${department}_${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const selectedMatchCount = matchRows.filter(r => r.checked && r.equipmentId).length;
  const selectedSurplusCount = surplusRows.filter(r => r.checked && r.name.trim()).length;

  const handleCommitToStocktake = async () => {
    if (!selectedCampaignId) {
      setCommitResult({ type: 'error', text: '请先选择一个进行中的年度盘点批次，再执行结果落库。' });
      return;
    }
    if (selectedMatchCount === 0 && selectedSurplusCount === 0) {
      setCommitResult({ type: 'error', text: '请至少勾选 1 条已匹配在位设备或疑似盘盈设备后再确认写入。' });
      return;
    }

    setCommitting(true);
    setCommitResult(null);
    let verifiedOk = 0;
    let surplusOk = 0;
    const failures: string[] = [];
    let latestCampaign: EnrichedCampaign | undefined;

    try {
      for (const row of matchRows) {
        if (!row.checked || !row.equipmentId) continue;
        const res = await fetch(`/api/stocktake/campaigns/${encodeURIComponent(selectedCampaignId)}/verify-item`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            equipmentId: row.equipmentId,
            status: 'matched',
            verifyMethod: 'manual_check',
            discrepancyNote: `全景视觉盘点人工确认在位（位置：${roomLocation || row.locationInFrame}）`
          })
        });
        const json = await parseApiJsonResponse(res, '核对盘点项写入失败');
        if (res.ok && json.success) {
          verifiedOk++;
          if (json.data) latestCampaign = json.data;
        } else {
          const eqName = eqMap.get(row.equipmentId)?.name || row.equipmentId;
          failures.push(`${eqName}：${json.error || '写入失败'}`);
        }
      }

      for (const sp of surplusRows) {
        if (!sp.checked || !sp.name.trim()) continue;
        const res = await fetch(`/api/stocktake/campaigns/${encodeURIComponent(selectedCampaignId)}/surplus`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            name: sp.name.trim(),
            model: sp.model.trim() || '待现场复核型号',
            foundDepartment: department,
            foundLocation: sp.location.trim() || roomLocation || '全景视觉发现位置',
            estimatedValue: 0,
            remark: sp.remark.trim()
          })
        });
        const json = await parseApiJsonResponse(res, '盘盈登记写入失败');
        if (res.ok && json.success) {
          surplusOk++;
          if (json.data) latestCampaign = json.data;
        } else {
          failures.push(`盘盈【${sp.name}】：${json.error || '写入失败'}`);
        }
      }

      if (latestCampaign) {
        setCampaigns(prev => prev.map(c => (c.id === latestCampaign!.id ? latestCampaign! : c)));
        onStocktakeCommitted?.(latestCampaign);
      }

      if (failures.length > 0) {
        setCommitResult({
          type: 'error',
          text: `已写入 ${verifiedOk} 台在位核销、${surplusOk} 条盘盈登记；另有 ${failures.length} 条未写入：${failures.slice(0, 3).join('；')}`
        });
      } else {
        setCommitResult({
          type: 'success',
          text: `人工复核落库成功：已写入 ${verifiedOk} 台「在位相符」核销与 ${surplusOk} 条「盘盈账外实物」记录。`
        });
      }
    } catch (err: any) {
      setCommitResult({ type: 'error', text: err?.message || '批量写入盘点批次失败' });
    } finally {
      setCommitting(false);
    }
  };

  return (
    <div className="grid grid-cols-1 xl:grid-cols-12 gap-3 items-start">
      {/* Left Column: Compact Scope & Panoramic Photo Capture */}
      <div className="xl:col-span-5 rounded-xl border border-[var(--app-border)] bg-[var(--app-surface)] p-3.5 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 min-w-0">
            <Camera className="w-4 h-4 text-[var(--app-accent)] shrink-0" />
            <h3 className="text-xs font-semibold text-[var(--app-text)] truncate">
              房间全景视觉盘点 · 一拍清点多台设备
            </h3>
          </div>
          {result && (
            <button
              type="button"
              onClick={() => {
                setResult(null);
                setMatchRows([]);
                setSurplusRows([]);
                setCommitResult(null);
              }}
              className="text-[11px] text-[var(--app-text-muted)] hover:text-[var(--app-text)] inline-flex items-center gap-1 cursor-pointer shrink-0"
            >
              <RotateCcw className="w-3 h-3" />
              <span>返回底账</span>
            </button>
          )}
        </div>

        <div className="space-y-2">
          <div>
            <label className="text-[11px] font-medium text-[var(--app-text-secondary)] flex items-center gap-1 mb-1">
              <ClipboardCheck className="w-3 h-3 text-[var(--app-text-muted)]" />
              <span>关联盘点批次</span>
            </label>
            <select
              value={selectedCampaignId}
              onChange={(e) => setSelectedCampaignId(e.target.value)}
              disabled={scanning || committing}
              className="w-full px-2.5 py-1.5 rounded-lg border border-[var(--app-border)] bg-[var(--app-surface-subtle)] text-[var(--app-text)] text-xs"
            >
              <option value="">暂不关联批次（仅清点预核）</option>
              {campaigns.map(c => (
                <option key={c.id} value={c.id} disabled={c.status === 'completed'}>
                  {c.title} {c.status === 'completed' ? '（已归档）' : `(${c.summary.verifiedCount}/${c.summary.totalBookCount})`}
                </option>
              ))}
            </select>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="text-[11px] font-medium text-[var(--app-text-secondary)] flex items-center gap-1 mb-1">
                <Building2 className="w-3 h-3 text-[var(--app-text-muted)]" />
                <span>盘点科室 *</span>
              </label>
              <select
                value={department}
                onChange={(e) => setDepartment(e.target.value)}
                disabled={scanning || committing}
                className="w-full px-2 py-1.5 rounded-lg border border-[var(--app-border)] bg-[var(--app-surface-subtle)] text-[var(--app-text)] text-xs"
              >
                {deptOptions.map(d => (
                  <option key={d} value={d}>{d}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="text-[11px] font-medium text-[var(--app-text-secondary)] flex items-center gap-1 mb-1">
                <MapPin className="w-3 h-3 text-[var(--app-text-muted)]" />
                <span>具体房间/病区</span>
              </label>
              <input
                type="text"
                value={roomLocation}
                onChange={(e) => setRoomLocation(e.target.value)}
                disabled={scanning || committing}
                placeholder="如：手术室3号间"
                className="w-full px-2 py-1.5 rounded-lg border border-[var(--app-border)] bg-[var(--app-surface-subtle)] text-[var(--app-text)] text-xs"
              />
            </div>
          </div>
        </div>

        <VisualPhotoCaptureZone
          photos={photos}
          onChange={setPhotos}
          maxPhotos={4}
          compact={true}
          title="采集房间全景照片（1~4 张多视角自动去重）"
          subtitle="沿对角线拍摄 2~3 张覆盖推车、床旁吊塔与角落设备"
          disabled={scanning || committing}
        />

        {error && (
          <div className="p-2.5 rounded-lg border border-rose-200 dark:border-rose-900/60 bg-rose-50 dark:bg-rose-950/30 text-rose-700 dark:text-rose-300 text-xs flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        <button
          type="button"
          disabled={scanning || photos.length === 0 || !department}
          onClick={() => void handleAnalyzeRoom()}
          className="w-full py-2 px-4 rounded-xl bg-[var(--app-accent-solid)] hover:bg-[var(--app-accent-hover)] disabled:opacity-50 text-white text-xs font-semibold flex items-center justify-center gap-2 cursor-pointer"
        >
          {scanning ? (
            <>
              <Sparkles className="w-3.5 h-3.5 animate-spin" />
              <span>正在识别全景设备并核对本科账目...</span>
            </>
          ) : (
            <>
              <Sparkles className="w-3.5 h-3.5" />
              <span>开始 AI 房间全景视觉清点</span>
            </>
          )}
        </button>
      </div>

      {/* Right Column: Live Department Book Preview BEFORE scan OR Interactive Review Checklist AFTER scan */}
      <div className="xl:col-span-7 space-y-3">
        {!result ? (
          <div className="rounded-xl border border-[var(--app-border)] bg-[var(--app-surface)] overflow-hidden">
            <div className="px-3.5 py-2.5 border-b border-[var(--app-border)] bg-[var(--app-surface-subtle)] flex items-center justify-between gap-2 flex-wrap">
              <div className="flex items-center gap-2">
                <ListChecks className="w-4 h-4 text-[var(--app-accent)]" />
                <span className="text-xs font-semibold text-[var(--app-text)]">
                  {department || '科室'} · 账面待盘点设备底账预览
                </span>
                <span className="text-[11px] font-mono tabular-nums text-[var(--app-text-muted)]">
                  在位 {deptVerifiedCount}/{deptEquipment.length} 台
                </span>
              </div>
              <input
                type="text"
                value={bookSearch}
                onChange={e => setBookSearch(e.target.value)}
                placeholder="检索本科室在账设备..."
                className="px-2.5 py-1 rounded-lg border border-[var(--app-border)] bg-[var(--app-surface)] text-[11px] text-[var(--app-text)] w-44"
              />
            </div>

            {/* Department Progress Bar */}
            <div className="px-3.5 py-2 border-b border-[var(--app-border)] bg-[var(--app-surface)] flex items-center gap-3 text-[11px]">
              <span className="text-[var(--app-text-muted)] shrink-0">本科当前盘点进度</span>
              <div className="flex-1 h-1.5 rounded-full bg-[var(--app-surface-subtle)] overflow-hidden">
                <div
                  className="h-full bg-[var(--app-accent-solid)] transition-all"
                  style={{
                    width: `${deptEquipment.length > 0 ? Math.round((deptVerifiedCount / deptEquipment.length) * 100) : 0}%`
                  }}
                />
              </div>
              <span className="font-mono tabular-nums font-semibold text-[var(--app-text)] shrink-0">
                {deptEquipment.length > 0 ? Math.round((deptVerifiedCount / deptEquipment.length) * 100) : 0}%
              </span>
            </div>

            <div className="max-h-[430px] overflow-y-auto divide-y divide-[var(--app-border)]">
              {filteredDeptBook.length === 0 ? (
                <div className="p-6 text-center text-xs text-[var(--app-text-muted)]">
                  当前科室暂无在用账面设备
                </div>
              ) : (
                filteredDeptBook.slice(0, 60).map(eq => {
                  const st = campaignStatusByEqId.get(eq.id) || 'unverified';
                  const stMeta = ITEM_STATUS_LABEL[st];
                  return (
                    <div key={eq.id} className="px-3.5 py-2 flex items-center justify-between gap-2 text-xs hover:bg-[var(--app-surface-subtle)]">
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2">
                          <span className="font-medium text-[var(--app-text)] truncate">{eq.name}</span>
                          <span className="text-[10px] font-mono text-[var(--app-text-muted)] truncate">
                            {eq.model || '—'}
                          </span>
                        </div>
                        <div className="text-[10px] text-[var(--app-text-muted)] font-mono truncate">
                          资产号:{eq.assetNo || eq.id} · 位置:{eq.location || eq.usageLocation || '科室库房'}
                        </div>
                      </div>
                      <span className={`px-1.5 py-0.5 rounded border text-[10px] font-medium shrink-0 ${stMeta.cls}`}>
                        {stMeta.label}
                      </span>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        ) : (
          <div className="space-y-3">
            {/* Compact KPI Strip */}
            <div className="grid grid-cols-4 gap-2">
              <div className="px-3 py-2 rounded-xl border border-[var(--app-border)] bg-[var(--app-surface)]">
                <div className="text-[10px] text-[var(--app-text-muted)]">可见设备总计</div>
                <div className="text-base font-bold font-mono tabular-nums text-[var(--app-text)]">
                  {result.totalDetectedUnits}
                </div>
              </div>
              <div className="px-3 py-2 rounded-xl border border-[var(--app-border)] bg-[var(--app-surface)]">
                <div className="text-[10px] text-[var(--app-text-muted)]">匹配账面候选</div>
                <div className="text-base font-bold font-mono tabular-nums text-emerald-600 dark:text-emerald-400">
                  {matchRows.length}
                </div>
              </div>
              <div className="px-3 py-2 rounded-xl border border-[var(--app-border)] bg-[var(--app-surface)]">
                <div className="text-[10px] text-[var(--app-text-muted)]">疑似盘盈/账外</div>
                <div className="text-base font-bold font-mono tabular-nums text-amber-600 dark:text-amber-400">
                  {surplusRows.length}
                </div>
              </div>
              <div className="px-3 py-2 rounded-xl border border-[var(--app-border)] bg-[var(--app-surface)]">
                <div className="text-[10px] text-[var(--app-text-muted)]">账面未入镜</div>
                <div className="text-base font-bold font-mono tabular-nums text-[var(--app-text-secondary)]">
                  {result.missingBookItems.length}
                </div>
              </div>
            </div>

            <div className="px-3 py-2 rounded-xl border border-[var(--app-border)] bg-[var(--app-surface-subtle)] text-xs text-[var(--app-text-secondary)] flex items-center justify-between gap-2">
              <span className="truncate"><strong className="text-[var(--app-text)]">AI 全景综述：</strong>{result.roomSummary}</span>
              <button
                type="button"
                onClick={handleExportVisionChecklistCsv}
                className="px-2 py-1 rounded-md border border-[var(--app-border)] bg-[var(--app-surface)] hover:bg-[var(--app-surface-hover)] text-[11px] text-[var(--app-text)] inline-flex items-center gap-1 shrink-0 cursor-pointer"
              >
                <Download className="w-3 h-3" />
                <span>导出核对单</span>
              </button>
            </div>

            {/* Group A: Matched Book Equipment */}
            <div className="rounded-xl border border-[var(--app-border)] bg-[var(--app-surface)] overflow-hidden">
              <div className="px-3.5 py-2 border-b border-[var(--app-border)] bg-[var(--app-surface-subtle)] flex items-center justify-between gap-2 text-xs">
                <span className="font-semibold text-[var(--app-text)] flex items-center gap-1.5">
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                  <span>一、已匹配账面设备核对（勾选后确认在位）</span>
                </span>
                <span className="font-mono tabular-nums text-[11px] text-[var(--app-text-muted)]">
                  已选 {selectedMatchCount}/{matchRows.length}
                </span>
              </div>
              {matchRows.length === 0 ? (
                <div className="p-4 text-center text-xs text-[var(--app-text-muted)]">
                  未自动匹配到本科室账面设备，请在下方疑似清单检查。
                </div>
              ) : (
                <div className="divide-y divide-[var(--app-border)] max-h-56 overflow-y-auto">
                  {matchRows.map(row => (
                    <div key={row.tempId} className="p-2.5 flex flex-col sm:flex-row sm:items-center gap-2">
                      <label className="flex items-start gap-2 flex-1 min-w-0 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={row.checked}
                          onChange={(e) =>
                            setMatchRows(prev =>
                              prev.map(r => (r.tempId === row.tempId ? { ...r, checked: e.target.checked } : r))
                            )
                          }
                          className="mt-0.5 rounded border-[var(--app-border)]"
                        />
                        <div className="min-w-0">
                          <div className="text-xs font-semibold text-[var(--app-text)] flex items-center gap-1.5 flex-wrap">
                            <span>{row.detectedName}</span>
                            <span className="text-[10px] font-normal px-1.5 py-0.2 rounded border border-[var(--app-border)] bg-[var(--app-surface-subtle)] text-[var(--app-text-secondary)]">
                              {row.locationInFrame}
                            </span>
                          </div>
                          <p className="text-[10px] text-[var(--app-text-muted)] truncate">{row.matchReason}</p>
                        </div>
                      </label>
                      <select
                        value={row.equipmentId}
                        onChange={(e) =>
                          setMatchRows(prev =>
                            prev.map(r => (r.tempId === row.tempId ? { ...r, equipmentId: e.target.value } : r))
                          )
                        }
                        className="sm:w-56 px-2 py-1 rounded-lg border border-[var(--app-border)] bg-[var(--app-surface-subtle)] text-[11px] text-[var(--app-text)]"
                      >
                        {deptEquipment.map(eq => (
                          <option key={eq.id} value={eq.id}>
                            {eq.name}（{eq.model || eq.assetNo}）
                          </option>
                        ))}
                      </select>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Group B: Suspected Surplus */}
            {surplusRows.length > 0 && (
              <div className="rounded-xl border border-[var(--app-border)] bg-[var(--app-surface)] overflow-hidden">
                <div className="px-3.5 py-2 border-b border-[var(--app-border)] bg-[var(--app-surface-subtle)] flex items-center justify-between text-xs">
                  <span className="font-semibold text-[var(--app-text)] flex items-center gap-1.5">
                    <AlertTriangle className="w-3.5 h-3.5 text-amber-600" />
                    <span>二、疑似账外 / 盘盈设备（勾选后登记盘盈）</span>
                  </span>
                  <span className="font-mono tabular-nums text-[11px] text-[var(--app-text-muted)]">
                    已选 {selectedSurplusCount}/{surplusRows.length}
                  </span>
                </div>
                <div className="divide-y divide-[var(--app-border)] max-h-44 overflow-y-auto">
                  {surplusRows.map(sp => (
                    <div key={sp.tempId} className="p-2.5 grid grid-cols-1 sm:grid-cols-12 gap-2 items-center">
                      <label className="sm:col-span-5 flex items-center gap-2 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={sp.checked}
                          onChange={(e) =>
                            setSurplusRows(prev =>
                              prev.map(r => (r.tempId === sp.tempId ? { ...r, checked: e.target.checked } : r))
                            )
                          }
                          className="rounded border-[var(--app-border)]"
                        />
                        <input
                          type="text"
                          value={sp.name}
                          onChange={(e) =>
                            setSurplusRows(prev =>
                              prev.map(r => (r.tempId === sp.tempId ? { ...r, name: e.target.value } : r))
                            )
                          }
                          className="flex-1 px-2 py-1 rounded border border-[var(--app-border)] bg-[var(--app-surface-subtle)] text-[11px] text-[var(--app-text)] font-medium"
                        />
                      </label>
                      <input
                        type="text"
                        value={sp.model}
                        onChange={(e) =>
                          setSurplusRows(prev =>
                            prev.map(r => (r.tempId === sp.tempId ? { ...r, model: e.target.value } : r))
                          )
                        }
                        placeholder="型号线索"
                        className="sm:col-span-3 px-2 py-1 rounded border border-[var(--app-border)] bg-[var(--app-surface-subtle)] text-[11px] text-[var(--app-text)]"
                      />
                      <input
                        type="text"
                        value={sp.location}
                        onChange={(e) =>
                          setSurplusRows(prev =>
                            prev.map(r => (r.tempId === sp.tempId ? { ...r, location: e.target.value } : r))
                          )
                        }
                        placeholder="发现位置"
                        className="sm:col-span-4 px-2 py-1 rounded border border-[var(--app-border)] bg-[var(--app-surface-subtle)] text-[11px] text-[var(--app-text)]"
                      />
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Group C: Missing Book Items */}
            {result.missingBookItems.length > 0 && (
              <div className="rounded-xl border border-[var(--app-border)] bg-[var(--app-surface)] overflow-hidden">
                <button
                  type="button"
                  onClick={() => setShowMissingBook(prev => !prev)}
                  className="w-full px-3.5 py-2 bg-[var(--app-surface-subtle)] flex items-center justify-between text-xs font-semibold text-[var(--app-text)] cursor-pointer"
                >
                  <span>三、本科账面未入镜提醒（{result.missingBookItems.length} 台，可能在柜内或外借）</span>
                  {showMissingBook ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                </button>
                {showMissingBook && (
                  <div className="px-3.5 py-2 max-h-40 overflow-y-auto divide-y divide-[var(--app-border)] text-[11px]">
                    {result.missingBookItems.map(item => (
                      <div key={item.equipmentId} className="py-1.5 flex items-center justify-between gap-2">
                        <span className="text-[var(--app-text)] truncate">{item.name} · <span className="font-mono text-[var(--app-text-muted)]">{item.assetNo}</span></span>
                        <span className="text-[var(--app-text-muted)] shrink-0">{item.bookLocation}</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* Confirmation Commit Bar */}
            <div className="rounded-xl border border-[var(--app-accent-border)] bg-[var(--app-surface)] p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
              <div className="text-xs text-[var(--app-text)] flex items-center gap-1.5">
                <CheckSquare className="w-4 h-4 text-[var(--app-accent)] shrink-0" />
                <span>
                  已选 <strong className="font-mono tabular-nums">{selectedMatchCount}</strong> 台在位 +{' '}
                  <strong className="font-mono tabular-nums">{selectedSurplusCount}</strong> 项盘盈（人工确认后落库）
                </span>
              </div>
              <button
                type="button"
                disabled={committing || !selectedCampaignId || (selectedMatchCount === 0 && selectedSurplusCount === 0)}
                onClick={() => void handleCommitToStocktake()}
                className="px-3.5 py-1.5 rounded-lg bg-[var(--app-accent-solid)] hover:bg-[var(--app-accent-hover)] disabled:opacity-50 text-white text-xs font-semibold cursor-pointer whitespace-nowrap"
              >
                {committing ? '正在写入...' : '确认并批量写入盘点批次'}
              </button>
            </div>

            {commitResult && (
              <div
                className={`px-3 py-2 rounded-xl border text-xs flex items-center gap-2 ${
                  commitResult.type === 'success'
                    ? 'border-emerald-200 dark:border-emerald-900/60 bg-emerald-50 dark:bg-emerald-950/30 text-emerald-700 dark:text-emerald-300'
                    : 'border-rose-200 dark:border-rose-900/60 bg-rose-50 dark:bg-rose-950/30 text-rose-700 dark:text-rose-300'
                }`}
              >
                {commitResult.type === 'success' ? (
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                ) : (
                  <AlertCircle className="w-4 h-4 shrink-0" />
                )}
                <span>{commitResult.text}</span>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
