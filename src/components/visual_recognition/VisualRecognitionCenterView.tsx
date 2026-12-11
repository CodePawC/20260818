import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ScanLine,
  Camera,
  ScanText,
  Images,
  Search,
  RefreshCw,
  Eye,
  ChevronRight
} from 'lucide-react';
import type {
  AuthUser,
  DepartmentMaster,
  MedicalEquipment,
  NmpaCategoryMasterItem
} from '../../types';
import {
  VISUAL_ANGLE_LABELS,
  type VisualActivityLogEntry,
  type VisualLibraryOverviewItem
} from '../../types/visualRecognitionTypes';
import { canEditEquipment } from '../../utils/authUtils';
import { VisualSearchPanel } from './VisualSearchPanel';
import { RoomVisionStocktakePanel } from './RoomVisionStocktakePanel';
import {
  NameplateVisualIntakePanel,
  type NameplateApplyPayload
} from './NameplateVisualIntakePanel';
import { EquipmentVisualGallerySection } from './EquipmentVisualGallerySection';
import { parseApiJsonResponse } from '../../utils/safeApiJson';

export type VisualCenterTab = 'search' | 'room_stocktake' | 'nameplate_intake' | 'visual_library';
type LibraryFilterMode = 'all' | 'small_instruments' | 'missing_refs' | 'has_refs';

interface VisualRecognitionCenterViewProps {
  currentUser: AuthUser | null;
  equipmentList: MedicalEquipment[];
  departments: DepartmentMaster[];
  categoryMaster?: NmpaCategoryMasterItem[];
  initialTab?: VisualCenterTab;
  onInspectEquipment: (equipment: MedicalEquipment) => void;
  onReportRepair: (equipment: MedicalEquipment) => void;
  onCreateEquipmentWithVisuals: (payload: NameplateApplyPayload) => Promise<void>;
  onSyncEquipmentMainPhoto?: (equipmentId: string, newImageUrl: string) => void;
}

export const VisualRecognitionCenterView: React.FC<VisualRecognitionCenterViewProps> = ({
  currentUser,
  equipmentList,
  departments,
  categoryMaster,
  initialTab = 'search',
  onInspectEquipment,
  onReportRepair,
  onCreateEquipmentWithVisuals,
  onSyncEquipmentMainPhoto
}) => {
  const [activeTab, setActiveTab] = useState<VisualCenterTab>(initialTab);

  // Shared visual library overview + recent logs (eliminates empty states across tabs)
  const [libraryItems, setLibraryItems] = useState<VisualLibraryOverviewItem[]>([]);
  const [recentLogs, setRecentLogs] = useState<VisualActivityLogEntry[]>([]);
  const [libraryStats, setLibraryStats] = useState({
    totalEquipment: 0,
    totalWithRefs: 0,
    totalReferences: 0,
    totalWithProfile: 0
  });
  const [libLoading, setLibLoading] = useState(false);
  const [libKeyword, setLibKeyword] = useState('');
  const [libDept, setLibDept] = useState('');
  const [libFilterMode, setLibFilterMode] = useState<LibraryFilterMode>('all');
  const [selectedLibraryEqId, setSelectedLibraryEqId] = useState<string | null>(null);

  const allowManageLibrary = currentUser ? canEditEquipment(currentUser) : true;

  const fetchLibraryAndLogs = useCallback(async () => {
    setLibLoading(true);
    try {
      const [overviewRes, logsRes] = await Promise.all([
        fetch('/api/visual-recognition/library/overview'),
        fetch('/api/visual-recognition/recent-logs')
      ]);
      const overviewJson = await parseApiJsonResponse(overviewRes, '加载视觉参考图库总览失败');
      if (overviewRes.ok && overviewJson.success) {
        setLibraryItems(Array.isArray(overviewJson.data) ? overviewJson.data : []);
        if (overviewJson.stats) setLibraryStats(overviewJson.stats);
      }
      const logsJson = await parseApiJsonResponse(logsRes, '加载视觉识别记录失败');
      if (logsRes.ok && logsJson.success && Array.isArray(logsJson.data)) {
        setRecentLogs(logsJson.data);
      }
    } catch {
      // ignore transient
    } finally {
      setLibLoading(false);
    }
  }, []);

  useEffect(() => {
    void fetchLibraryAndLogs();
  }, [fetchLibraryAndLogs]);

  const deptOptions = useMemo(() => {
    const set = new Set<string>();
    departments.forEach(d => d.name && set.add(d.name));
    equipmentList.forEach(e => e.department && set.add(e.department));
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'zh-CN'));
  }, [departments, equipmentList]);

  const eqMap = useMemo(() => {
    const map = new Map<string, MedicalEquipment>();
    equipmentList.forEach(e => map.set(e.id, e));
    return map;
  }, [equipmentList]);

  const filteredLibraryItems = useMemo(() => {
    const kw = libKeyword.trim().toLowerCase();
    return libraryItems.filter(item => {
      if (libDept && item.department !== libDept) return false;
      if (libFilterMode === 'has_refs' && item.referenceCount === 0) return false;
      if (libFilterMode === 'missing_refs' && item.referenceCount > 0) return false;
      if (
        libFilterMode === 'small_instruments' &&
        !/视管|内镜|内窥镜|关节镜|腹腔镜|宫腔镜|镜头|探头|电刀|器械|手柄/.test(
          `${item.name} ${item.category} ${item.profile?.instrumentType || ''}`
        )
      ) {
        return false;
      }
      if (kw) {
        const hay = `${item.name} ${item.model} ${item.sn} ${item.assetNo} ${item.department} ${item.profile?.colorRing || ''} ${item.profile?.scopeAngle || ''}`.toLowerCase();
        if (!hay.includes(kw)) return false;
      }
      return true;
    });
  }, [libraryItems, libDept, libFilterMode, libKeyword]);

  // Auto-select first item so the Visual Library right panel is NEVER blank
  useEffect(() => {
    if (filteredLibraryItems.length === 0) return;
    if (!selectedLibraryEqId || !filteredLibraryItems.some(i => i.equipmentId === selectedLibraryEqId)) {
      setSelectedLibraryEqId(filteredLibraryItems[0].equipmentId);
    }
  }, [filteredLibraryItems, selectedLibraryEqId]);

  const selectedLibraryEq = selectedLibraryEqId ? eqMap.get(selectedLibraryEqId) || null : null;

  const handleJumpNextMissing = () => {
    const missing = filteredLibraryItems.filter(i => i.referenceCount === 0);
    if (missing.length === 0) return;
    const currIdx = missing.findIndex(i => i.equipmentId === selectedLibraryEqId);
    const nextItem = missing[(currIdx + 1) % missing.length];
    if (nextItem) setSelectedLibraryEqId(nextItem.equipmentId);
  };

  const coveragePct =
    libraryStats.totalEquipment > 0
      ? Math.round((libraryStats.totalWithRefs / libraryStats.totalEquipment) * 100)
      : 0;

  const tabs: Array<{ key: VisualCenterTab; label: string; icon: React.ComponentType<{ className?: string }> }> = [
    { key: 'search', label: '以图识物', icon: ScanLine },
    { key: 'room_stocktake', label: '房间全景盘点', icon: Camera },
    { key: 'nameplate_intake', label: '铭牌视觉建档', icon: ScanText },
    { key: 'visual_library', label: '视觉参考图库', icon: Images }
  ];

  return (
    <div className="h-full flex flex-col bg-[var(--app-bg)] overflow-hidden">
      {/* Compact Single-Row Workbench Header Bar */}
      <div className="px-4 py-2.5 border-b border-[var(--app-border)] bg-[var(--app-surface)] shrink-0 flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex items-center gap-3 flex-wrap min-w-0">
          <div className="flex items-center gap-2 shrink-0">
            <div className="w-7 h-7 rounded-lg bg-[var(--app-accent-soft)] border border-[var(--app-accent-border)] text-[var(--app-accent)] flex items-center justify-center">
              <ScanLine className="w-4 h-4" />
            </div>
            <div>
              <h1 className="text-sm font-bold text-[var(--app-text)] leading-tight">
                视觉识物工作台
              </h1>
            </div>
          </div>

          {/* Segmented Tab Switcher */}
          <div className="inline-flex items-center p-0.5 rounded-xl border border-[var(--app-border)] bg-[var(--app-surface-subtle)] gap-0.5 flex-wrap">
            {tabs.map(tab => {
              const Icon = tab.icon;
              const active = activeTab === tab.key;
              return (
                <button
                  key={tab.key}
                  type="button"
                  onClick={() => setActiveTab(tab.key)}
                  className={`px-2.5 py-1.5 rounded-lg text-xs font-medium transition flex items-center gap-1.5 cursor-pointer whitespace-nowrap ${
                    active
                      ? 'bg-[var(--app-surface)] text-[var(--app-accent)] shadow-2xs border border-[var(--app-border)] font-semibold'
                      : 'text-[var(--app-text-secondary)] hover:text-[var(--app-text)] border border-transparent'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  <span>{tab.label}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Inline Compact KPI Strip */}
        <div className="flex items-center gap-2 text-[11px] flex-wrap">
          <div className="px-2.5 py-1 rounded-lg border border-[var(--app-border)] bg-[var(--app-surface-subtle)] flex items-center gap-1.5">
            <span className="text-[var(--app-text-muted)]">已建图库</span>
            <strong className="font-mono tabular-nums text-[var(--app-text)]">
              {libraryStats.totalWithRefs}/{libraryStats.totalEquipment || equipmentList.length}
            </strong>
            <span className="text-[var(--app-accent)] font-mono tabular-nums">({coveragePct}%)</span>
          </div>
          <div className="px-2.5 py-1 rounded-lg border border-[var(--app-border)] bg-[var(--app-surface-subtle)] flex items-center gap-1">
            <span className="text-[var(--app-text-muted)]">参考照</span>
            <strong className="font-mono tabular-nums text-[var(--app-text)]">{libraryStats.totalReferences}</strong>
            <span className="text-[var(--app-text-muted)]">张</span>
          </div>
          <div className="px-2.5 py-1 rounded-lg border border-[var(--app-border)] bg-[var(--app-surface-subtle)] flex items-center gap-1">
            <span className="text-[var(--app-text-muted)]">AI指纹</span>
            <strong className="font-mono tabular-nums text-[var(--app-accent)]">{libraryStats.totalWithProfile}</strong>
            <span className="text-[var(--app-text-muted)]">台</span>
          </div>
        </div>
      </div>

      {/* Main Dense Content Area */}
      <div className="flex-1 overflow-y-auto p-3 sm:p-4">
        {activeTab === 'search' && (
          <VisualSearchPanel
            equipmentList={equipmentList}
            departments={departments}
            libraryOverview={libraryItems}
            recentLogs={recentLogs}
            onInspectEquipment={onInspectEquipment}
            onReportRepair={onReportRepair}
            onManageEquipmentLibrary={(eqId) => {
              setSelectedLibraryEqId(eqId);
              setActiveTab('visual_library');
            }}
            onLibraryChanged={() => void fetchLibraryAndLogs()}
          />
        )}

        {activeTab === 'room_stocktake' && (
          <RoomVisionStocktakePanel
            departments={departments}
            equipmentList={equipmentList}
            onStocktakeCommitted={() => void fetchLibraryAndLogs()}
          />
        )}

        {activeTab === 'nameplate_intake' && (
          <NameplateVisualIntakePanel
            departments={departments}
            categoryMaster={categoryMaster}
            mode="standalone"
            onCreateEquipmentWithVisuals={async (payload) => {
              await onCreateEquipmentWithVisuals(payload);
              void fetchLibraryAndLogs();
            }}
            onInspectExistingEquipment={(eqId) => {
              const found = eqMap.get(eqId);
              if (found) onInspectEquipment(found);
            }}
          />
        )}

        {activeTab === 'visual_library' && (
          <div className="grid grid-cols-1 xl:grid-cols-12 gap-3 items-start">
            {/* Left Directory */}
            <div className="xl:col-span-5 rounded-xl border border-[var(--app-border)] bg-[var(--app-surface)] overflow-hidden">
              <div className="p-3 border-b border-[var(--app-border)] bg-[var(--app-surface-subtle)] space-y-2">
                <div className="flex items-center gap-2">
                  <div className="relative flex-1 min-w-[140px]">
                    <Search className="w-3.5 h-3.5 text-[var(--app-text-muted)] absolute left-2.5 top-2" />
                    <input
                      type="text"
                      value={libKeyword}
                      onChange={(e) => setLibKeyword(e.target.value)}
                      placeholder="搜索名称、型号、色环、角度..."
                      className="w-full pl-8 pr-2.5 py-1.5 rounded-lg border border-[var(--app-border)] bg-[var(--app-surface)] text-xs text-[var(--app-text)]"
                    />
                  </div>
                  <select
                    value={libDept}
                    onChange={(e) => setLibDept(e.target.value)}
                    className="px-2 py-1.5 rounded-lg border border-[var(--app-border)] bg-[var(--app-surface)] text-xs text-[var(--app-text)] max-w-[130px]"
                  >
                    <option value="">全部科室</option>
                    {deptOptions.map(d => (
                      <option key={d} value={d}>{d}</option>
                    ))}
                  </select>
                  <button
                    type="button"
                    onClick={() => void fetchLibraryAndLogs()}
                    className="p-1.5 rounded-lg border border-[var(--app-border)] bg-[var(--app-surface)] hover:bg-[var(--app-surface-hover)] text-[var(--app-text-secondary)] cursor-pointer shrink-0"
                    title="刷新图库"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${libLoading ? 'animate-spin' : ''}`} />
                  </button>
                </div>

                {/* Quick Filter Chips */}
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <div className="flex items-center gap-1 flex-wrap">
                    {(
                      [
                        { key: 'all', label: '全部' },
                        { key: 'small_instruments', label: '光学视管/小器械' },
                        { key: 'missing_refs', label: '待补图' },
                        { key: 'has_refs', label: '已建图库' }
                      ] as Array<{ key: LibraryFilterMode; label: string }>
                    ).map(opt => (
                      <button
                        key={opt.key}
                        type="button"
                        onClick={() => setLibFilterMode(opt.key)}
                        className={`px-2 py-0.5 rounded-md text-[11px] border transition cursor-pointer ${
                          libFilterMode === opt.key
                            ? 'border-[var(--app-accent-border)] bg-[var(--app-accent-soft)] text-[var(--app-accent)] font-medium'
                            : 'border-[var(--app-border)] bg-[var(--app-surface)] text-[var(--app-text-secondary)] hover:bg-[var(--app-surface-hover)]'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                  <span className="text-[11px] font-mono tabular-nums text-[var(--app-text-muted)]">
                    {filteredLibraryItems.length} 台
                  </span>
                </div>
              </div>

              <div className="divide-y divide-[var(--app-border)] max-h-[600px] overflow-y-auto">
                {filteredLibraryItems.length === 0 ? (
                  <div className="p-6 text-center text-xs text-[var(--app-text-muted)]">
                    未找到符合条件的设备记录
                  </div>
                ) : (
                  filteredLibraryItems.slice(0, 150).map(item => {
                    const selected = selectedLibraryEqId === item.equipmentId;
                    const fullEq = eqMap.get(item.equipmentId);
                    return (
                      <div
                        key={item.equipmentId}
                        onClick={() => setSelectedLibraryEqId(item.equipmentId)}
                        className={`px-3 py-2.5 flex items-center gap-2.5 cursor-pointer transition ${
                          selected
                            ? 'bg-[var(--app-accent-soft)]'
                            : 'hover:bg-[var(--app-surface-subtle)]'
                        }`}
                      >
                        <div className="w-11 h-11 rounded-lg border border-[var(--app-border)] bg-[var(--app-surface-subtle)] overflow-hidden shrink-0 flex items-center justify-center">
                          {item.primaryImageUrl ? (
                            <img src={item.primaryImageUrl} alt={item.name} className="w-full h-full object-contain" />
                          ) : (
                            <Camera className="w-3.5 h-3.5 text-[var(--app-text-muted)] opacity-50" />
                          )}
                        </div>
                        <div className="min-w-0 flex-1 space-y-0.5">
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-xs font-semibold text-[var(--app-text)] truncate">
                              {item.name}
                            </span>
                            <span className={`text-[10px] font-mono tabular-nums shrink-0 ${item.referenceCount > 0 ? 'text-[var(--app-accent)] font-semibold' : 'text-[var(--app-text-muted)]'}`}>
                              {item.referenceCount} 图
                            </span>
                          </div>
                          <div className="text-[10px] text-[var(--app-text-muted)] truncate font-mono">
                            {item.department} · {item.model || '—'} · SN:{item.sn || '无'}
                          </div>
                          {(item.profile?.colorRing || item.profile?.scopeAngle || item.angles.length > 0) && (
                            <div className="flex items-center gap-1 flex-wrap">
                              {item.profile?.colorRing && (
                                <span className="px-1 rounded border border-[var(--app-border)] bg-[var(--app-surface)] text-[10px] text-[var(--app-text-secondary)]">
                                  {item.profile.colorRing}
                                </span>
                              )}
                              {item.profile?.scopeAngle && (
                                <span className="px-1 rounded border border-[var(--app-border)] bg-[var(--app-surface)] text-[10px] font-mono text-[var(--app-text-secondary)]">
                                  {item.profile.scopeAngle}
                                </span>
                              )}
                              {item.angles.slice(0, 3).map(a => (
                                <span key={a} className="text-[10px] text-[var(--app-text-muted)]">
                                  {VISUAL_ANGLE_LABELS[a]}
                                </span>
                              ))}
                            </div>
                          )}
                        </div>
                        {fullEq && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onInspectEquipment(fullEq);
                            }}
                            className="p-1.5 rounded-lg border border-[var(--app-border)] bg-[var(--app-surface)] hover:bg-[var(--app-surface-hover)] text-[var(--app-text-secondary)] shrink-0 cursor-pointer"
                            title="打开设备完整档案"
                          >
                            <Eye className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    );
                  })
                )}
              </div>
            </div>

            {/* Right Selected Device Multi-Angle Manager (auto-selected, never blank!) */}
            <div className="xl:col-span-7 space-y-3">
              {selectedLibraryEq ? (
                <>
                  <div className="rounded-xl border border-[var(--app-border)] bg-[var(--app-surface)] px-3.5 py-2.5 flex items-center justify-between gap-2 flex-wrap">
                    <div className="min-w-0">
                      <div className="text-xs font-bold text-[var(--app-text)] truncate">
                        {selectedLibraryEq.name}
                      </div>
                      <div className="text-[11px] text-[var(--app-text-muted)] font-mono">
                        {selectedLibraryEq.department} · {selectedLibraryEq.model || '—'} · 资产号 {selectedLibraryEq.assetNo || selectedLibraryEq.id} · SN:{selectedLibraryEq.sn || '无'}
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={handleJumpNextMissing}
                        className="px-2.5 py-1 rounded-lg border border-[var(--app-accent-border)] bg-[var(--app-accent-soft)] text-[var(--app-accent)] text-[11px] font-medium hover:opacity-90 inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
                        title="连续建库模式：快速切换到下一台尚未录入参考图的设备"
                      >
                        <span>下一台待补图</span>
                        <ChevronRight className="w-3 h-3" />
                      </button>
                      <button
                        type="button"
                        onClick={() => onInspectEquipment(selectedLibraryEq)}
                        className="px-2.5 py-1 rounded-lg border border-[var(--app-border)] bg-[var(--app-surface-subtle)] hover:bg-[var(--app-surface-hover)] text-[var(--app-text)] text-[11px] font-medium inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
                      >
                        <Eye className="w-3 h-3" />
                        <span>设备档案</span>
                      </button>
                    </div>
                  </div>

                  <EquipmentVisualGallerySection
                    equipmentId={selectedLibraryEq.id}
                    equipmentName={selectedLibraryEq.name}
                    canEdit={allowManageLibrary}
                    onMainPhotoSynced={(imgUrl) => onSyncEquipmentMainPhoto?.(selectedLibraryEq.id, imgUrl)}
                    onLibraryChanged={() => void fetchLibraryAndLogs()}
                  />
                </>
              ) : (
                <div className="rounded-xl border border-[var(--app-border)] bg-[var(--app-surface)] p-6 text-center text-xs text-[var(--app-text-muted)]">
                  当前筛选条件下暂无可展示的设备，请调整左侧筛选条件。
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
