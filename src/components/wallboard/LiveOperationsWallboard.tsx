import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  Copy,
  ExternalLink,
  Maximize2,
  Minimize2,
  Pause,
  Play,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { MedicalEquipment } from '../../types';
import { EngineeringWorkOrder, PriorityLevel, WorkOrderStatus } from '../../types/dispatchTypes';
import {
  DEFAULT_BIOMEDICAL_ENGINEERS,
  loadStoredWorkOrders,
} from '../../utils/dispatchData';
import {
  DUTY_ROSTER_UPDATED_EVENT,
  SHIFT_TYPE_META,
  WEEKDAY_LABELS,
  getTodayDutySummary,
  getTodayISO,
  loadDutyShifts,
} from '../../utils/dutyRosterStore';
import { getChinaCalendarDayInfo } from '../../utils/chinaHolidayCalendar';
import {
  getOverallLaminarFilterSummary,
  isLaminarPurificationEquipment,
} from '../../utils/laminarFilterUtils';
import {
  loadRadiationDevices,
  loadRadiationRooms,
  loadSafetyAccessories,
  loadSpecialOperators,
  loadSpecialProfiles,
  mergeLinkedRadiationDevices,
  mergeLinkedSpecialEquipment,
} from '../../utils/specialRegulatoryStore';
import { generateLocalBatchFleetAnalysis } from '../../utils/aiDimensionEngine';
import { generateLocalRuleBasedDiagnosis } from '../../utils/aiBiomedicalEngine';
import {
  calculateAdverseEventMetrics,
  loadStoredAdverseEvents,
} from '../../utils/adverseEventData';
import { senseSuspectedAdverseEvents } from '../../utils/aiAdverseEventSensor';
import { AiSituationalAwarenessPanel } from './AiSituationalAwarenessPanel';
import { MedicalGasMonitorPanel } from './MedicalGasMonitorPanel';
import { LaminarRoomMonitorPanel } from './LaminarRoomMonitorPanel';
import { FloorRepairDispatchPanel } from './FloorRepairDispatchPanel';
import { EmergencyLifeSupportPanel } from './EmergencyLifeSupportPanel';
import { WallboardPerspectiveSharedProps } from './WallboardPerspectiveCharts';
import { DeanExecutivePerspective } from './perspectives/DeanExecutivePerspective';
import { SupervisorOpsPerspective } from './perspectives/SupervisorOpsPerspective';
import { ClinicalDepartmentPerspective } from './perspectives/ClinicalDepartmentPerspective';
import { AnnualSummaryPerspective } from './perspectives/AnnualSummaryPerspective';
import { AccreditationPerspective } from './perspectives/AccreditationPerspective';
import { LargeEquipmentRoiPerspective } from './perspectives/LargeEquipmentRoiPerspective';
import {
  EMERGENCY_LOANS_UPDATED_EVENT,
  computeEmergencyReserveSnapshot,
  loadEmergencyLoans,
} from '../../utils/emergencyReserveData';
import {
  HYPERBARIC_CHAMBER_UPDATED_EVENT,
  getAirQualityAlarmSummary,
  getLatestAirQualityTest,
} from '../../utils/hyperbaricChamberStore';
import {
  WALLBOARD_FONT_PRESETS,
  WALLBOARD_LAYOUT_PRESETS,
  WALLBOARD_PERSPECTIVES,
  WALLBOARD_PERSPECTIVE_MAP,
  WALLBOARD_SETTINGS_UPDATED_EVENT,
  WALLBOARD_THEME_PRESETS,
  WallboardDepartmentMode,
  WallboardPerspectiveId,
  WallboardSettings,
  buildWallboardPerspectiveUrl,
  fetchWallboardSettingsFromServer,
  loadWallboardSettings,
} from '../../utils/wallboardSettingsStore';

export interface LiveOperationsWallboardProps {
  equipmentList: MedicalEquipment[];
  /** True when accessed directly via ?mode=wallboard without login */
  isStandaloneMode?: boolean;
  /** Callback to exit wallboard back to main workbench (or open login in standalone mode) */
  onExitWallboard: () => void;
  /** Optional trigger to refresh equipment from backend on poll */
  onRequestRefresh?: () => Promise<void> | void;
  /** Hospital brand name */
  hospitalName?: string;
}

const WALLBOARD_MUTE_KEY = 'medtech_wallboard_muted_v1';
const AUTO_REFRESH_SEC = 30;
const AI_INSIGHT_CYCLE_MS = 9000;

const PRIORITY_RANK: Record<PriorityLevel, number> = {
  P1_CRITICAL: 0,
  P2_URGENT: 1,
  P3_STANDARD: 2,
  P4_PLANNED: 3,
};

const PRIORITY_META: Record<
  PriorityLevel,
  { label: string; shortLabel: string; textClass: string }
> = {
  P1_CRITICAL: { label: 'P1 急救停机', shortLabel: 'P1急修', textClass: 'text-[#DC2626]' },
  P2_URGENT: { label: 'P2 紧急报修', shortLabel: 'P2紧急', textClass: 'text-[#D97706]' },
  P3_STANDARD: { label: 'P3 常规维修', shortLabel: 'P3常规', textClass: 'text-[#0071E3]' },
  P4_PLANNED: { label: 'P4 计划维保', shortLabel: 'P4计划', textClass: 'text-[#64748B]' },
};

const STATUS_META: Record<WorkOrderStatus, { label: string; rank: number; textClass: string }> = {
  pending_dispatch: { label: '待派工', rank: 0, textClass: 'text-[#DC2626]' },
  pre_dispatched: { label: '待确认', rank: 1, textClass: 'text-[#D97706]' },
  dispatched: { label: '待接单', rank: 2, textClass: 'text-[#D97706]' },
  accepted: { label: '在途中', rank: 3, textClass: 'text-[#0071E3]' },
  arrived_inspecting: { label: '抢修中', rank: 4, textClass: 'text-[#0071E3]' },
  waiting_parts: { label: '待备件', rank: 5, textClass: 'text-[#7C3AED]' },
  repaired_pending_acceptance: { label: '待验收', rank: 6, textClass: 'text-[#059669]' },
  closed: { label: '已闭环', rank: 7, textClass: 'text-[#16A34A]' },
  cancelled: { label: '已撤单', rank: 8, textClass: 'text-[#64748B]' },
};

// ==================== PRECISION CUSTOM VECTOR EMBLEMS ====================

const AiRadarEmblem: React.FC<{ className?: string }> = ({ className = 'w-5 h-5' }) => (
  <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
    <circle cx="12" cy="12" r="9.5" stroke="currentColor" strokeWidth="1.5" strokeOpacity="0.28" />
    <circle cx="12" cy="12" r="5.5" stroke="currentColor" strokeWidth="1.5" strokeOpacity="0.55" />
    <path d="M12 2.5V6M12 18V21.5M2.5 12H6M18 12H21.5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeOpacity="0.45" />
    <path d="M12 12L18.2 6.8" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
    <circle cx="12" cy="12" r="2.1" fill="currentColor" />
    <circle cx="17.2" cy="7.6" r="1.4" fill="#0EA5E9" />
  </svg>
);

const GasStationEmblem: React.FC<{ className?: string }> = ({ className = 'w-4 h-4' }) => (
  <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
    <rect x="6" y="6.5" width="7.5" height="14" rx="3.75" stroke="currentColor" strokeWidth="1.7" />
    <path d="M8.5 6.5V4.2C8.5 3.54 9.04 3 9.7 3H9.8C10.46 3 11 3.54 11 4.2V6.5" stroke="currentColor" strokeWidth="1.6" />
    <path d="M6.5 13H13" stroke="currentColor" strokeWidth="1.4" strokeOpacity="0.45" />
    <circle cx="17.5" cy="10.5" r="3.5" stroke="#0EA5E9" strokeWidth="1.6" />
    <path d="M17.5 10.5L19.1 9.1" stroke="#0EA5E9" strokeWidth="1.5" strokeLinecap="round" />
    <path d="M17.5 14V18.5C17.5 19.6 16.6 20.5 15.5 20.5H13.5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
  </svg>
);

const EngineerDutyEmblem: React.FC<{ className?: string }> = ({ className = 'w-4 h-4' }) => (
  <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
    <path d="M12 2.8L19.5 5.8V11.6C19.5 16.3 16.3 19.9 12 21.3C7.7 19.9 4.5 16.3 4.5 11.6V5.8L12 2.8Z" stroke="currentColor" strokeWidth="1.65" strokeLinejoin="round" />
    <path d="M9.2 12.1L11.2 14.1L15.2 9.8" stroke="#0071E3" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

// ==================== AUDIO & FORMAT HELPERS ====================

function playWallboardAlertChime(): void {
  if (typeof window === 'undefined') return;
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const now = ctx.currentTime;
    const notes = [
      { freq: 880, start: 0, duration: 0.14, gain: 0.14 },
      { freq: 1174.66, start: 0.16, duration: 0.24, gain: 0.16 },
    ];
    notes.forEach((n) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(n.freq, now + n.start);
      gain.gain.setValueAtTime(0.0001, now + n.start);
      gain.gain.linearRampToValueAtTime(n.gain, now + n.start + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + n.start + n.duration);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + n.start);
      osc.stop(now + n.start + n.duration + 0.02);
    });
    window.setTimeout(() => {
      ctx.close().catch(() => {});
    }, 650);
  } catch {
    // Ignore autoplay restrictions
  }
}

function formatClockTime(date: Date, showSeconds = true): string {
  const hh = String(date.getHours()).padStart(2, '0');
  const mm = String(date.getMinutes()).padStart(2, '0');
  if (!showSeconds) return `${hh}:${mm}`;
  const ss = String(date.getSeconds()).padStart(2, '0');
  return `${hh}:${mm}:${ss}`;
}

function formatDateHeading(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  const w = WEEKDAY_LABELS[date.getDay()] || '';
  return `${y}年${m}月${d}日 ${w}`;
}

function formatShortExt(phone?: string): string {
  if (!phone) return '值班内线';
  const digits = phone.replace(/\D/g, '');
  if (digits.length >= 4) return `短号 6${digits.slice(-4)}`;
  return '值班内线';
}

// ==================== MAIN ZERO-TOUCH AI WALLBOARD ====================

export const LiveOperationsWallboard: React.FC<LiveOperationsWallboardProps> = ({
  equipmentList,
  isStandaloneMode = false,
  onExitWallboard,
  onRequestRefresh,
  hospitalName = '五莲县人民医院',
}) => {
  const engineers = DEFAULT_BIOMEDICAL_ENGINEERS;

  const [wallboardSettings, setWallboardSettings] = useState<WallboardSettings>(() =>
    loadWallboardSettings()
  );

  // Parse URL multi-perspective & department overrides (?view=dean&dept=...&rotate=1)
  const initialUrlOverrides = useMemo(() => {
    if (typeof window === 'undefined') {
      return {
        view: null as WallboardPerspectiveId | null,
        dept: '',
        rotate: null as boolean | null,
      };
    }
    const params = new URLSearchParams(window.location.search);
    const rawView = (params.get('view') || '').trim() as WallboardPerspectiveId;
    const view = rawView && rawView in WALLBOARD_PERSPECTIVE_MAP ? rawView : null;
    const dept = (params.get('dept') || '').trim();
    const rawRotate = params.get('rotate');
    const rotate =
      rawRotate === '1' || rawRotate === 'true'
        ? true
        : rawRotate === '0' || rawRotate === 'false'
          ? false
          : null;
    return { view, dept, rotate };
  }, []);

  const [activePerspective, setActivePerspective] = useState<WallboardPerspectiveId>(
    () => initialUrlOverrides.view || loadWallboardSettings().defaultPerspective || 'engineer'
  );
  const [carouselPaused, setCarouselPaused] = useState(false);
  const [carouselCountdownSec, setCarouselCountdownSec] = useState<number>(
    () => loadWallboardSettings().carouselIntervalSec || 60
  );
  const [departmentMode, setDepartmentMode] = useState<WallboardDepartmentMode>(() =>
    initialUrlOverrides.dept ? 'locked' : loadWallboardSettings().departmentMode || 'rotate_priority'
  );
  const [selectedDepartment, setSelectedDepartment] = useState<string>(
    () => initialUrlOverrides.dept || loadWallboardSettings().lockedDepartment || ''
  );
  const [deptRotationIdx, setDeptRotationIdx] = useState(0);
  const hasManualPerspectiveChangeRef = useRef<boolean>(Boolean(initialUrlOverrides.view));

  const [logoLoadFailed, setLogoLoadFailed] = useState(false);
  const [burnInOffset, setBurnInOffset] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [viewportSize, setViewportSize] = useState<{ width: number; height: number }>(() => ({
    width: typeof window !== 'undefined' ? window.innerWidth : 1920,
    height: typeof window !== 'undefined' ? window.innerHeight : 1080,
  }));

  useEffect(() => {
    const updateViewport = () => {
      setViewportSize({
        width: window.innerWidth || 1920,
        height: window.innerHeight || 1080,
      });
    };
    updateViewport();
    window.addEventListener('resize', updateViewport);
    window.addEventListener('orientationchange', updateViewport);
    return () => {
      window.removeEventListener('resize', updateViewport);
      window.removeEventListener('orientationchange', updateViewport);
    };
  }, []);

  const [now, setNow] = useState<Date>(() => new Date());
  const [refreshTick, setRefreshTick] = useState(0);
  const [isMuted, setIsMuted] = useState<boolean>(() => {
    try {
      const savedMute = localStorage.getItem(WALLBOARD_MUTE_KEY);
      if (savedMute !== null) return savedMute === 'true';
    } catch {}
    return loadWallboardSettings().defaultMuted;
  });
  const [isFullscreen, setIsFullscreen] = useState<boolean>(() => Boolean(document.fullscreenElement));
  const [copiedUrl, setCopiedUrl] = useState(false);

  const [workOrders, setWorkOrders] = useState<EngineeringWorkOrder[]>(() => loadStoredWorkOrders());
  const [aiInsightIndex, setAiInsightIndex] = useState(0);

  const seenP1IdsRef = useRef<Set<string> | null>(null);
  const seenAirAlarmKeyRef = useRef<string | null>(null);
  const wakeLockRef = useRef<{ release?: () => Promise<void> } | null>(null);

  const effectiveHospitalName = wallboardSettings.hospitalName || hospitalName;
  const activeTheme = WALLBOARD_THEME_PRESETS[wallboardSettings.themePreset];
  const activeFont = WALLBOARD_FONT_PRESETS[wallboardSettings.fontFamily];
  const activeLayout = WALLBOARD_LAYOUT_PRESETS[wallboardSettings.columnLayout];

  // Sync default perspective & department settings when updated remotely (unless overridden by URL or manual switch)
  useEffect(() => {
    if (!hasManualPerspectiveChangeRef.current && !initialUrlOverrides.view) {
      setActivePerspective(wallboardSettings.defaultPerspective || 'engineer');
    }
    if (!initialUrlOverrides.dept) {
      setDepartmentMode(wallboardSettings.departmentMode || 'rotate_priority');
      if (wallboardSettings.lockedDepartment) {
        setSelectedDepartment(wallboardSettings.lockedDepartment);
      }
    }
  }, [
    wallboardSettings.defaultPerspective,
    wallboardSettings.departmentMode,
    wallboardSettings.lockedDepartment,
    initialUrlOverrides.view,
    initialUrlOverrides.dept,
  ]);

  // Derived clinical department lists from real equipment fleet
  const { availableDepartments, priorityDepartments } = useMemo(() => {
    const counts = new Map<string, number>();
    for (const eq of equipmentList) {
      if (eq.status === '停用/报废') continue;
      const d = (eq.department || '').trim();
      if (!d || d === '医疗设备应急库') continue;
      counts.set(d, (counts.get(d) || 0) + 1);
    }
    const sorted = Array.from(counts.entries())
      .sort((a, b) => b[1] - a[1])
      .map(([name]) => name);

    const priorityPatterns = [
      /重症|ICU/i,
      /麻醉|手术/i,
      /急诊/i,
      /血液透析|血透/i,
      /放射|影像|CT|核磁/i,
      /检验|超声|心血管/i,
    ];
    const picked: string[] = [];
    for (const pat of priorityPatterns) {
      const match = sorted.find((name) => pat.test(name) && !picked.includes(name));
      if (match) picked.push(match);
    }
    for (const name of sorted) {
      if (picked.length >= 6) break;
      if (!picked.includes(name)) picked.push(name);
    }
    return {
      availableDepartments: sorted.length > 0 ? sorted : ['重症医学科', '麻醉手术科', '急诊科'],
      priorityDepartments: picked.length > 0 ? picked : ['重症医学科', '麻醉手术科', '急诊科'],
    };
  }, [equipmentList]);

  const effectiveTargetDepartment = useMemo(() => {
    if (departmentMode === 'locked') {
      return selectedDepartment || priorityDepartments[0] || availableDepartments[0] || '重症医学科';
    }
    return priorityDepartments[deptRotationIdx % Math.max(1, priorityDepartments.length)] || '重症医学科';
  }, [departmentMode, selectedDepartment, priorityDepartments, availableDepartments, deptRotationIdx]);

  // Auto-rotate priority clinical departments every 20s when in Clinical Department view
  useEffect(() => {
    if (activePerspective !== 'department' || departmentMode !== 'rotate_priority') return;
    if (priorityDepartments.length <= 1) return;
    const timer = window.setInterval(() => {
      setDeptRotationIdx((prev) => (prev + 1) % priorityDepartments.length);
    }, 20000);
    return () => window.clearInterval(timer);
  }, [activePerspective, departmentMode, priorityDepartments.length]);

  // Multi-perspective automatic carousel engine
  const isCarouselEnabled =
    initialUrlOverrides.rotate !== null
      ? initialUrlOverrides.rotate
      : wallboardSettings.carouselEnabled;
  const carouselQueue = useMemo(() => {
    const list = wallboardSettings.carouselPerspectives;
    return list && list.length > 1
      ? list
      : (['engineer', 'dean', 'supervisor', 'accreditation'] as WallboardPerspectiveId[]);
  }, [wallboardSettings.carouselPerspectives]);

  const carouselIntervalSec = wallboardSettings.carouselIntervalSec || 60;

  useEffect(() => {
    setCarouselCountdownSec(carouselIntervalSec);
  }, [carouselIntervalSec, activePerspective, isCarouselEnabled]);

  useEffect(() => {
    if (!isCarouselEnabled || carouselPaused || carouselQueue.length <= 1) return;
    const timer = window.setInterval(() => {
      setCarouselCountdownSec((prev) => {
        if (prev <= 1) {
          setActivePerspective((cur) => {
            const idx = carouselQueue.indexOf(cur);
            const nextIdx = idx >= 0 ? (idx + 1) % carouselQueue.length : 0;
            return carouselQueue[nextIdx];
          });
          return carouselIntervalSec;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(timer);
  }, [isCarouselEnabled, carouselPaused, carouselQueue, carouselIntervalSec]);

  const handleSelectPerspective = useCallback((next: WallboardPerspectiveId) => {
    hasManualPerspectiveChangeRef.current = true;
    setActivePerspective(next);
  }, []);

  useEffect(() => {
    setLogoLoadFailed(false);
  }, [wallboardSettings.logoDataUrl]);

  // Sync wallboard display settings from server on mount & periodically (for unattended TVs)
  useEffect(() => {
    let mounted = true;
    fetchWallboardSettingsFromServer().then((remote) => {
      if (mounted && remote) setWallboardSettings(remote);
    });
    const onLocalSettingsUpdate = () => {
      setWallboardSettings(loadWallboardSettings());
    };
    window.addEventListener(WALLBOARD_SETTINGS_UPDATED_EVENT, onLocalSettingsUpdate);
    return () => {
      mounted = false;
      window.removeEventListener(WALLBOARD_SETTINGS_UPDATED_EVENT, onLocalSettingsUpdate);
    };
  }, [refreshTick]);

  // Gentle ±1px OLED/LED anti-burn-in pixel shift every 5 minutes
  useEffect(() => {
    if (!wallboardSettings.screenBurnInProtection) {
      setBurnInOffset({ x: 0, y: 0 });
      return;
    }
    const offsets = [
      { x: 0, y: 0 },
      { x: 1, y: 0 },
      { x: 1, y: 1 },
      { x: 0, y: 1 },
      { x: -1, y: 0 },
    ];
    let step = 0;
    const timer = window.setInterval(() => {
      step = (step + 1) % offsets.length;
      setBurnInOffset(offsets[step]);
    }, 5 * 60 * 1000);
    return () => window.clearInterval(timer);
  }, [wallboardSettings.screenBurnInProtection]);

  const todayISO = useMemo(() => getTodayISO(), [now.getDate()]);
  const todayCal = useMemo(() => getChinaCalendarDayInfo(todayISO), [todayISO]);

  // 1-second live clock
  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  // Silent autonomous data refresh (configurable cadence)
  const performSync = useCallback(async () => {
    try {
      if (onRequestRefresh) {
        await Promise.resolve(onRequestRefresh());
      }
      setWorkOrders(loadStoredWorkOrders());
      setRefreshTick((t) => t + 1);
    } catch {
      // keep existing state cleanly
    }
  }, [onRequestRefresh]);

  useEffect(() => {
    const intervalSec = wallboardSettings.refreshIntervalSec || AUTO_REFRESH_SEC;
    const timer = window.setInterval(() => {
      void performSync();
    }, intervalSec * 1000);
    return () => window.clearInterval(timer);
  }, [performSync, wallboardSettings.refreshIntervalSec]);

  // Real-time cross-tab sync events
  useEffect(() => {
    const handleSyncEvent = () => {
      setWorkOrders(loadStoredWorkOrders());
      setWallboardSettings(loadWallboardSettings());
      setRefreshTick((t) => t + 1);
    };
    window.addEventListener('storage', handleSyncEvent);
    window.addEventListener(DUTY_ROSTER_UPDATED_EVENT, handleSyncEvent);
    window.addEventListener(EMERGENCY_LOANS_UPDATED_EVENT, handleSyncEvent);
    window.addEventListener(HYPERBARIC_CHAMBER_UPDATED_EVENT, handleSyncEvent);
    return () => {
      window.removeEventListener('storage', handleSyncEvent);
      window.removeEventListener(DUTY_ROSTER_UPDATED_EVENT, handleSyncEvent);
      window.removeEventListener(EMERGENCY_LOANS_UPDATED_EVENT, handleSyncEvent);
      window.removeEventListener(HYPERBARIC_CHAMBER_UPDATED_EVENT, handleSyncEvent);
    };
  }, []);

  // Screen Wake Lock (anti-sleep for TV display, controlled by settings)
  useEffect(() => {
    if (!wallboardSettings.keepScreenAwake) {
      wakeLockRef.current?.release?.().catch(() => {});
      wakeLockRef.current = null;
      return;
    }
    let active = true;
    const requestLock = async () => {
      try {
        const nav = navigator as Navigator & {
          wakeLock?: { request: (type: 'screen') => Promise<{ release?: () => Promise<void> }> };
        };
        if (nav.wakeLock && document.visibilityState === 'visible') {
          const sentinel = await nav.wakeLock.request('screen');
          if (active) wakeLockRef.current = sentinel;
          else sentinel.release?.().catch(() => {});
        }
      } catch {
        // graceful fallback
      }
    };
    void requestLock();
    const onVisibility = () => {
      if (document.visibilityState === 'visible') void requestLock();
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      active = false;
      document.removeEventListener('visibilitychange', onVisibility);
      wakeLockRef.current?.release?.().catch(() => {});
      wakeLockRef.current = null;
    };
  }, [wallboardSettings.keepScreenAwake]);

  // Fullscreen state + keyboard navigation (ArrowLeft/ArrowRight switch view, Space pause carousel, ESC exit)
  useEffect(() => {
    const onFsChange = () => setIsFullscreen(Boolean(document.fullscreenElement));
    const onKeyDown = (e: KeyboardEvent) => {
      const targetTag = (e.target as HTMLElement | null)?.tagName;
      if (targetTag === 'INPUT' || targetTag === 'SELECT' || targetTag === 'TEXTAREA') return;

      if (e.key === 'Escape' && !isStandaloneMode && !document.fullscreenElement) {
        onExitWallboard();
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        hasManualPerspectiveChangeRef.current = true;
        setActivePerspective((cur) => {
          const idx = WALLBOARD_PERSPECTIVES.findIndex((p) => p.id === cur);
          return WALLBOARD_PERSPECTIVES[(idx + 1) % WALLBOARD_PERSPECTIVES.length].id;
        });
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        hasManualPerspectiveChangeRef.current = true;
        setActivePerspective((cur) => {
          const idx = WALLBOARD_PERSPECTIVES.findIndex((p) => p.id === cur);
          return WALLBOARD_PERSPECTIVES[
            (idx - 1 + WALLBOARD_PERSPECTIVES.length) % WALLBOARD_PERSPECTIVES.length
          ].id;
        });
      } else if (e.key === ' ' && isCarouselEnabled) {
        e.preventDefault();
        setCarouselPaused((prev) => !prev);
      }
    };
    document.addEventListener('fullscreenchange', onFsChange);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('fullscreenchange', onFsChange);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [isStandaloneMode, onExitWallboard, isCarouselEnabled]);

  const wallboardUrl = useMemo(() => {
    return buildWallboardPerspectiveUrl(activePerspective, {
      dept:
        activePerspective === 'department' && departmentMode === 'locked'
          ? effectiveTargetDepartment
          : undefined,
      rotate: isCarouselEnabled && !carouselPaused ? true : undefined,
    });
  }, [activePerspective, departmentMode, effectiveTargetDepartment, isCarouselEnabled, carouselPaused]);

  const handleCopyWallboardUrl = async () => {
    try {
      await navigator.clipboard.writeText(wallboardUrl);
      setCopiedUrl(true);
      window.setTimeout(() => setCopiedUrl(false), 2000);
    } catch {
      const input = document.createElement('input');
      input.value = wallboardUrl;
      document.body.appendChild(input);
      input.select();
      document.execCommand('copy');
      document.body.removeChild(input);
      setCopiedUrl(true);
      window.setTimeout(() => setCopiedUrl(false), 2000);
    }
  };

  const toggleMute = () => {
    setIsMuted((prev) => {
      const next = !prev;
      try {
        localStorage.setItem(WALLBOARD_MUTE_KEY, String(next));
      } catch {}
      if (!next) playWallboardAlertChime();
      return next;
    });
  };

  const toggleFullscreen = async () => {
    try {
      if (!document.fullscreenElement) await document.documentElement.requestFullscreen();
      else await document.exitFullscreen();
    } catch {}
  };

  // ==================== REAL HOSPITAL DATA AGGREGATION ====================

  // 1. Active Work Orders
  const activeWorkOrders = useMemo(() => {
    return workOrders
      .filter((w) => w.status !== 'closed' && w.status !== 'cancelled')
      .sort((a, b) => {
        const pDiff = PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority];
        if (pDiff !== 0) return pDiff;
        const sDiff = STATUS_META[a.status].rank - STATUS_META[b.status].rank;
        if (sDiff !== 0) return sDiff;
        return a.reportTime.localeCompare(b.reportTime);
      });
  }, [workOrders]);

  const p1ActiveOrders = useMemo(
    () => activeWorkOrders.filter((w) => w.priority === 'P1_CRITICAL'),
    [activeWorkOrders]
  );

  // Detect newly arrived P1 orders -> chime automatically
  useEffect(() => {
    const currentIds = new Set<string>(p1ActiveOrders.map((o) => o.id));
    if (seenP1IdsRef.current === null) {
      seenP1IdsRef.current = currentIds;
      return;
    }
    let hasNewP1 = false;
    for (const id of currentIds) {
      if (!seenP1IdsRef.current.has(id)) {
        hasNewP1 = true;
        break;
      }
    }
    seenP1IdsRef.current = currentIds;
    if (hasNewP1) {
      if (!isMuted) playWallboardAlertChime();
    }
  }, [p1ActiveOrders, isMuted]);

  // 1b. Latest Hyperbaric Chamber Compressed Air Quality Alarm State
  const hyperbaricAirState = useMemo(() => {
    const latest = getLatestAirQualityTest();
    const alarm = getAirQualityAlarmSummary(latest);
    return { latest, alarm };
  }, [refreshTick]);

  // Audible chime when a new out-of-spec hyperbaric air quality reading is logged
  useEffect(() => {
    const { latest, alarm } = hyperbaricAirState;
    const alarmKey =
      alarm.level === 'alarm' && latest
        ? `${latest.id}:${alarm.exceededItems.join('|')}`
        : '';
    if (seenAirAlarmKeyRef.current === null) {
      seenAirAlarmKeyRef.current = alarmKey;
      return;
    }
    if (alarmKey && alarmKey !== seenAirAlarmKeyRef.current) {
      seenAirAlarmKeyRef.current = alarmKey;
      if (!isMuted) playWallboardAlertChime();
    } else if (!alarmKey) {
      seenAirAlarmKeyRef.current = '';
    }
  }, [hyperbaricAirState, isMuted]);

  // 2. Macro Fleet KPIs aligned with 《三级医院评审标准》核心指标
  const fleetMetrics = useMemo(() => {
    const activeAssets = equipmentList.filter((e) => e.status !== '停用/报废');
    const totalCount = activeAssets.length;
    const normalCount = activeAssets.filter((e) => e.status === '正常运行').length;
    const faultCount = activeAssets.filter((e) => e.status === '故障待修').length;
    const maintCount = activeAssets.filter((e) => e.status === '维护保养中').length;
    const intactRateNum = totalCount > 0 ? (normalCount / totalCount) * 100 : 100;
    const totalValueWan =
      activeAssets.reduce((sum, e) => sum + (Number(e.purchasePrice) || 0), 0) / 10000;

    // 生命支持与急救类设备（三甲评审红线：完好率 100%）
    const lifeSupportRegex =
      /呼吸机|监护仪|除颤|麻醉机|血透|血液透析|输液泵|注射泵|心肺复苏|ECMO|抢救|急救|应急/i;
    const lifeSupportPool = activeAssets.filter(
      (e) =>
        e.isEmergencyReserve ||
        e.id.startsWith('EMG-') ||
        lifeSupportRegex.test(`${e.name} ${e.category || ''} ${e.department}`)
    );
    const lifeSupportTotal = lifeSupportPool.length;
    const lifeSupportFault = lifeSupportPool.filter((e) => e.status === '故障待修').length;
    const lifeSupportNormal = lifeSupportTotal - lifeSupportFault;
    const lifeSupportRateNum =
      lifeSupportTotal > 0 ? (lifeSupportNormal / lifeSupportTotal) * 100 : 100;

    const emergencySnapshot = computeEmergencyReserveSnapshot(
      equipmentList,
      loadEmergencyLoans()
    );
    const emergencyAvailable = emergencySnapshot.stats.available;
    const emergencyTotal = emergencySnapshot.stats.total;
    const emergencyRateNum =
      emergencyTotal > 0 ? (emergencyAvailable / emergencyTotal) * 100 : 100;

    const validOrders = workOrders.filter((w) => w.status !== 'cancelled');
    const closedCount = validOrders.filter(
      (w) => w.status === 'closed' || w.status === 'repaired_pending_acceptance'
    ).length;
    const closureRateNum =
      validOrders.length > 0 ? (closedCount / validOrders.length) * 100 : 100;

    return {
      totalCount,
      normalCount,
      faultCount,
      maintCount,
      intactRateNum,
      totalValueWan,
      lifeSupportTotal,
      lifeSupportNormal,
      lifeSupportFault,
      lifeSupportRateNum,
      emergencyAvailable,
      emergencyTotal,
      emergencyRateNum,
      closedCount,
      totalOrders: validOrders.length,
      closureRateNum,
    };
  }, [equipmentList, workOrders, refreshTick]);

  // 3. Today's Biomedical Repair Duty Roster
  const repairDuty = useMemo(() => {
    const shifts = loadDutyShifts(engineers);
    const summary = getTodayDutySummary(engineers, shifts);
    const workingList = summary.todayShifts
      .filter((s) => SHIFT_TYPE_META[s.shiftType]?.isWorking)
      .sort(
        (a, b) =>
          (SHIFT_TYPE_META[b.shiftType]?.dispatchPriorityWeight || 0) -
          (SHIFT_TYPE_META[a.shiftType]?.dispatchPriorityWeight || 0)
      )
      .map((shift) => {
        const eng = engineers.find((e) => e.id === shift.engineerId);
        return {
          id: shift.id,
          name: eng?.name || shift.engineerName || '值班工程师',
          group: (eng?.group || '医工保障组')
            .replace('技术组', '')
            .replace('组', ''),
          shiftLabel: SHIFT_TYPE_META[shift.shiftType]?.shortLabel || '在岗',
          shiftType: shift.shiftType,
          shortExt: formatShortExt(eng?.phone),
        };
      });

    return {
      ...summary,
      workingList,
    };
  }, [engineers, refreshTick, todayISO]);

  // 4. Medical Gas Station Duty & Supply Safety (供气站值班情况 + 液氧/供氧/负压安全态势)
  const gasStationInfo = useMemo(() => {
    const operators = loadSpecialOperators();
    const gasOps = operators.filter(
      (op) =>
        op.department.includes('气体') ||
        op.department.includes('供氧') ||
        op.certType.includes('气瓶') ||
        op.certType.includes('R1')
    );
    const primaryOp = gasOps.find((op) => op.department.includes('气体')) || gasOps[0];
    const backupOp = gasOps.find((op) => op.id !== primaryOp?.id) || gasOps[1];

    const hour = now.getHours();
    const isNightShift = hour >= 18 || hour < 8;

    const specialMerged = mergeLinkedSpecialEquipment(equipmentList, loadSpecialProfiles());
    const gasAssets = specialMerged.filter(
      (sp) =>
        sp.department.includes('气体') ||
        sp.assetName.includes('液氧') ||
        sp.assetName.includes('供氧')
    );
    const gasFaultEquip = equipmentList.filter(
      (e) =>
        (e.department.includes('气体') ||
          e.name.includes('供氧') ||
          e.name.includes('液氧') ||
          e.name.includes('负压')) &&
        e.status === '故障待修'
    );

    const accessories = loadSafetyAccessories().filter(
      (a) => a.department.includes('气体') || a.parentDeviceName.includes('液氧')
    );
    const overdueAccessories = accessories.filter(
      (a) => a.nextCalDate && a.nextCalDate <= todayISO
    ).length;

    const gasSafetyScore = Math.max(
      65,
      100 - gasFaultEquip.length * 18 - overdueAccessories * 8
    );

    return {
      isNightShift,
      shiftName: isNightShift ? '夜班值守 (18:00-08:00)' : '白班值守 (08:00-18:00)',
      primaryDutyName: primaryOp?.name || '赵永强',
      primaryCert: primaryOp?.certType?.includes('R1') ? 'R1压力容器+气瓶充装 持证' : '持证上岗',
      primaryExt: formatShortExt(primaryOp?.phone),
      backupDutyName: backupOp?.name || '孙明涛',
      backupExt: formatShortExt(backupOp?.phone),
      assetCount: Math.max(2, gasAssets.length),
      accessoryTotal: accessories.length,
      overdueAccessories,
      hasFault: gasFaultEquip.length > 0,
      gasSafetyScore,
    };
  }, [equipmentList, now.getHours(), todayISO, refreshTick]);

  // 5. Special Regulatory & Accreditation Compliance Snapshot
  const regulatorySnapshot = useMemo(() => {
    const laminarDevices = equipmentList.filter((e) => isLaminarPurificationEquipment(e));
    let laminarAlertCount = 0;
    for (const eq of laminarDevices) {
      const summary = getOverallLaminarFilterSummary(eq);
      if (summary && (summary.overallStatus === 'overdue' || summary.overallStatus === 'due_soon')) {
        laminarAlertCount += 1;
      }
    }
    const specialMerged = mergeLinkedSpecialEquipment(equipmentList, loadSpecialProfiles());
    const specialWarningCount = specialMerged.filter(
      (item) => item.nextInspectDate && item.nextInspectDate <= todayISO
    ).length;

    const radiationMerged = mergeLinkedRadiationDevices(
      equipmentList,
      loadRadiationDevices(),
      loadRadiationRooms()
    );
    const radiationWarningCount = radiationMerged.filter(
      (item) => item.nextStabilityTestDate && item.nextStabilityTestDate <= todayISO
    ).length;

    const totalAlert = laminarAlertCount + specialWarningCount + radiationWarningCount;
    const specialTotal = specialMerged.length;
    const specialInspectRateNum =
      specialTotal > 0
        ? Math.max(0, Math.min(100, ((specialTotal - specialWarningCount) / specialTotal) * 100))
        : 100;
    const radiationTotal = radiationMerged.length;
    const radiationInspectRateNum =
      radiationTotal > 0
        ? Math.max(
            0,
            Math.min(100, ((radiationTotal - radiationWarningCount) / radiationTotal) * 100)
          )
        : 100;
    const regulatedTotal = Math.max(1, specialTotal + radiationTotal);
    const regulatedOverdue = specialWarningCount + radiationWarningCount;
    const mandatoryInspectRateNum = Math.max(
      0,
      Math.min(100, ((regulatedTotal - regulatedOverdue) / regulatedTotal) * 100)
    );
    const complianceScore = Math.max(68, Math.min(100, 100 - totalAlert * 4));

    return {
      laminarTotal: laminarDevices.length,
      laminarAlertCount,
      specialTotal,
      specialWarningCount,
      specialInspectRateNum,
      radiationTotal,
      radiationWarningCount,
      radiationInspectRateNum,
      regulatedTotal,
      regulatedOverdue,
      mandatoryInspectRateNum,
      complianceScore,
    };
  }, [equipmentList, todayISO, refreshTick]);

  // 6. REAL AI FLEET SITUATIONAL AWARENESS ENGINE
  const aiFleetAnalysis = useMemo(() => {
    const activeEquip = equipmentList.filter((e) => e.status !== '停用/报废');
    return generateLocalBatchFleetAnalysis(activeEquip);
  }, [equipmentList]);

  // Live AI Fault Root-Cause Diagnosis on top active work order
  const liveAiFaultDiagnosis = useMemo(() => {
    const targetOrder = p1ActiveOrders[0] || activeWorkOrders[0];
    if (!targetOrder) return null;
    const matchedEq = equipmentList.find((e) => e.id === targetOrder.equipmentId) || null;
    const diag = generateLocalRuleBasedDiagnosis(
      targetOrder.equipmentName,
      targetOrder.equipmentModel || '',
      targetOrder.department,
      targetOrder.faultDescription || '设备运行异常',
      matchedEq
    );
    return {
      order: targetOrder,
      affectedModule: diag.symptomSummary.affectedModule,
      topCause: diag.rootCauses[0],
      topPart: diag.recommendedParts[0],
      firstStep: diag.engineerSteps[0] || diag.suggestedResolution,
    };
  }, [p1ActiveOrders, activeWorkOrders, equipmentList]);

  // AI Predictive Intervention Stream (auto-cycles without user interaction)
  const aiPredictiveFeed = useMemo(() => {
    const items: Array<{
      id: string;
      tag: string;
      severity: 'critical' | 'warning' | 'info';
      title: string;
      detail: string;
      meta: string;
    }> = [];

    if (liveAiFaultDiagnosis) {
      items.push({
        id: `ai-diag-${liveAiFaultDiagnosis.order.id}`,
        tag: 'AI 停机态势预警',
        severity: liveAiFaultDiagnosis.order.priority === 'P1_CRITICAL' ? 'critical' : 'warning',
        title: `${liveAiFaultDiagnosis.order.department} · ${liveAiFaultDiagnosis.order.equipmentName}`,
        detail: `监测到高优先级运行波动，建议联动应急调配池保障临床连续性`,
        meta: `影响模块 ${liveAiFaultDiagnosis.affectedModule} · ${liveAiFaultDiagnosis.order.priority === 'P1_CRITICAL' ? 'P1 急救响应' : '重点监测'}`,
      });
    }

    const highRiskDevices = aiFleetAnalysis.prioritizedDevices
      .filter((d) => d.riskLevel === 'danger' || d.riskLevel === 'warning')
      .slice(0, 3);

    highRiskDevices.forEach((dev) => {
      items.push({
        id: `ai-life-${dev.equipmentId}`,
        tag: 'AI 寿命与止损预警',
        severity: dev.riskLevel === 'danger' ? 'critical' : 'warning',
        title: `${dev.department} · ${dev.name}`,
        detail: dev.recommendedAction,
        meta: `AI 健康度 ${dev.healthScore} 分 · 维保占比 ${dev.costRatio}%`,
      });
    });

    if (items.length === 0) {
      items.push({
        id: 'ai-nominal',
        tag: 'AI 全域巡航正常',
        severity: 'info',
        title: '全院关键生命支持与影像设备未检出异常波动',
        detail: '当前故障聚集度与备件消耗均位于基线安全区间，供气站与洁净手术部运行平稳。',
        meta: `AI 平均健康度 ${aiFleetAnalysis.avgHealthScore} 分`,
      });
    }

    return items;
  }, [liveAiFaultDiagnosis, aiFleetAnalysis]);

  useEffect(() => {
    if (aiPredictiveFeed.length <= 1) return;
    const timer = window.setInterval(() => {
      setAiInsightIndex((prev) => (prev + 1) % aiPredictiveFeed.length);
    }, AI_INSIGHT_CYCLE_MS);
    return () => window.clearInterval(timer);
  }, [aiPredictiveFeed.length]);

  // 7. Shared Emergency Reserve & Adverse Event Analytics for Multi-Perspective Views
  const emergencySnapshot = useMemo(
    () => computeEmergencyReserveSnapshot(equipmentList, loadEmergencyLoans()),
    [equipmentList, refreshTick]
  );

  const adverseSnapshot = useMemo(() => {
    const events = loadStoredAdverseEvents();
    const metrics = calculateAdverseEventMetrics(events);
    const signals = senseSuspectedAdverseEvents(workOrders, equipmentList, events);
    return { events, metrics, signals };
  }, [workOrders, equipmentList, refreshTick]);

  const logoSizeClass =
    wallboardSettings.logoSize === 'sm'
      ? 'w-8 h-8'
      : wallboardSettings.logoSize === 'lg'
        ? 'w-11 h-11'
        : 'w-9 h-9';

  const kpiMetricSizeClass =
    wallboardSettings.metricFontScale === 'compact'
      ? 'text-[19px]'
      : wallboardSettings.metricFontScale === 'large'
        ? 'text-[24px]'
        : 'text-[21px]';

  const cardSurfaceShadow =
    wallboardSettings.cardSurfaceStyle === 'crisp'
      ? 'shadow-none'
      : wallboardSettings.cardSurfaceStyle === 'elevated'
        ? 'shadow-[0_4px_16px_rgba(15,23,42,0.075)]'
        : 'shadow-[0_2px_10px_rgba(15,23,42,0.035)]';

  // 跨分辨率阻尼自适应缩放：
  // 1. 小于 1080P（如 1366×768 / 1440×900）：按线性比例收缩，保证 6 大面板零溢出、零滚动条
  // 2. 大于 1080P（如 2560×1440 2K 屏 / 3840×2160 4K 电视）：采用柔和阻尼光学补偿（2K 仅 1.08× 避免字体发虚偏大，4K 约 1.40× 兼顾远距清晰度），将多余高分像素留给图表与热力图精细度
  const rawViewportRatio = Math.min(viewportSize.width / 1920, viewportSize.height / 1080);
  const baseResolutionScale = wallboardSettings.autoFitResolution
    ? rawViewportRatio <= 1
      ? rawViewportRatio
      : 1 + (rawViewportRatio - 1) * 0.16 + Math.pow(rawViewportRatio - 1, 2) * 0.24
    : 1;
  const userScaleMultiplier = wallboardSettings.displayScale || 1;
  const effectiveScale = Math.max(
    0.55,
    Math.min(2.0, Number((baseResolutionScale * userScaleMultiplier).toFixed(4)))
  );
  const logicalWidth = viewportSize.width / effectiveScale;
  const logicalHeight = viewportSize.height / effectiveScale;
  const topBandHeightPx = Math.round(
    Math.max(124, Math.min(144, (logicalHeight - 58) * 0.122))
  );
  const showHeaderSubtitle =
    wallboardSettings.showSubtitle && Boolean(wallboardSettings.subtitle) && logicalWidth >= 1520;

  const isScaled = Math.abs(effectiveScale - 1) > 0.002;
  const rootTransform = isScaled
    ? `translate3d(${burnInOffset.x}px, ${burnInOffset.y}px, 0) scale(${effectiveScale})`
    : burnInOffset.x !== 0 || burnInOffset.y !== 0
      ? `translate3d(${burnInOffset.x}px, ${burnInOffset.y}px, 0)`
      : undefined;

  const wallboardMonoFamily =
    wallboardSettings.fontFamily === 'mono_precision'
      ? activeFont.cssFamily
      : '"SF Mono", ui-monospace, "JetBrains Mono", Menlo, Monaco, Consolas, "PingFang SC", monospace';

  const activePerspectiveMeta = WALLBOARD_PERSPECTIVE_MAP[activePerspective];
  const headerMainTitleText =
    activePerspective === 'engineer'
      ? wallboardSettings.mainTitle
      : activePerspective === 'department'
        ? `${activePerspectiveMeta.headerTitle} · ${effectiveTargetDepartment}`
        : activePerspectiveMeta.headerTitle;
  const headerSubtitleText =
    activePerspective === 'engineer'
      ? wallboardSettings.subtitle
      : activePerspectiveMeta.headerSubtitle;

  const sharedPerspectiveProps: WallboardPerspectiveSharedProps = {
    equipmentList,
    workOrders,
    activeWorkOrders,
    p1ActiveOrders,
    engineers,
    aiFleetAnalysis,
    emergencySnapshot,
    adverseEvents: adverseSnapshot.events,
    adverseMetrics: adverseSnapshot.metrics,
    suspectedMdrSignals: adverseSnapshot.signals,
    fleetMetrics,
    regulatorySnapshot,
    gasStationInfo,
    hyperbaricAirAlarmLevel: hyperbaricAirState.alarm.level,
    repairDuty,
    wallboardSettings,
    activeTheme,
    cardSurfaceShadow,
    kpiMetricSizeClass,
    topBandHeightPx,
    now,
  };

  return (
    <div
      className="fixed inset-0 z-[100] h-screen w-screen overflow-hidden select-none"
      style={{
        background: activeTheme.canvasBg,
      }}
    >
      {/* ==================== INVISIBLE-AT-REST HOVER ADMIN & MULTI-PERSPECTIVE SWITCHER BAR ==================== */}
      <div className="fixed top-2 right-3 z-[120] opacity-0 hover:opacity-100 focus-within:opacity-100 transition-opacity duration-200 flex flex-wrap items-center justify-end gap-1.5 max-w-[calc(100vw-24px)] bg-white/95 backdrop-blur-md border border-[#CBD5E1] rounded-[11px] px-2 py-1.5 shadow-lg">
        {/* 7-Perspective Instant Switcher */}
        <div className="flex items-center gap-0.5 bg-[#F1F5F9] rounded-[8px] p-0.5">
          {WALLBOARD_PERSPECTIVES.map((p) => {
            const isActive = p.id === activePerspective;
            return (
              <button
                key={p.id}
                type="button"
                onClick={() => handleSelectPerspective(p.id)}
                title={`${p.label}（${p.audience}）`}
                className={`h-6 px-2 rounded-[6px] text-[11px] font-medium transition cursor-pointer whitespace-nowrap ${
                  isActive
                    ? 'text-white shadow-2xs'
                    : 'text-[#475569] hover:text-[#0F172A] hover:bg-white/70'
                }`}
                style={isActive ? { backgroundColor: wallboardSettings.accentColor } : undefined}
              >
                {p.shortName}
              </button>
            );
          })}
        </div>

        {/* Department Selector (only shown when viewing Clinical Department perspective) */}
        {activePerspective === 'department' && (
          <div className="flex items-center gap-1 pl-1.5 border-l border-[#E2E8F0]">
            <select
              value={effectiveTargetDepartment}
              onChange={(e) => {
                setSelectedDepartment(e.target.value);
                setDepartmentMode('locked');
              }}
              aria-label="选择目标临床科室"
              className="h-6 max-w-[130px] rounded-[6px] border border-[#CBD5E1] bg-white px-1.5 text-[11px] font-medium text-[#1E293B] focus:outline-none"
            >
              {availableDepartments.map((d) => (
                <option key={d} value={d}>
                  {d}
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={() =>
                setDepartmentMode((prev) => (prev === 'locked' ? 'rotate_priority' : 'locked'))
              }
              className="h-6 px-1.5 rounded-[6px] hover:bg-[#F1F5F9] text-[10.5px] font-medium text-[#334155] cursor-pointer whitespace-nowrap"
            >
              {departmentMode === 'locked' ? '已锁科' : '轮播中'}
            </button>
          </div>
        )}

        {/* Carousel Play/Pause */}
        {isCarouselEnabled && (
          <button
            type="button"
            onClick={() => setCarouselPaused((prev) => !prev)}
            title="空格键快速暂停或恢复多视角轮播"
            className="h-7 px-2 rounded-[6px] hover:bg-[#F1F5F9] text-[11px] font-mono tabular-nums font-medium text-[#334155] flex items-center gap-1 cursor-pointer border-l border-[#E2E8F0] pl-2"
          >
            {carouselPaused ? (
              <Play className="w-3 h-3 text-[#059669]" />
            ) : (
              <Pause className="w-3 h-3" style={{ color: wallboardSettings.accentColor }} />
            )}
            <span>{carouselPaused ? '已暂停' : `轮播 ${carouselCountdownSec}s`}</span>
          </button>
        )}

        <div className="h-4 w-px bg-[#E2E8F0] mx-0.5" />

        <button
          type="button"
          onClick={toggleMute}
          className="h-7 px-2 rounded-[6px] hover:bg-[#F1F5F9] text-[11px] font-medium text-[#334155] flex items-center gap-1 cursor-pointer"
        >
          {isMuted ? <VolumeX className="w-3.5 h-3.5 text-[#64748B]" /> : <Volume2 className="w-3.5 h-3.5" style={{ color: wallboardSettings.accentColor }} />}
          <span>{isMuted ? '静音' : '声音'}</span>
        </button>
        <button
          type="button"
          onClick={() => void handleCopyWallboardUrl()}
          className="h-7 px-2 rounded-[6px] hover:bg-[#F1F5F9] text-[11px] font-medium text-[#334155] flex items-center gap-1 cursor-pointer whitespace-nowrap"
        >
          {copiedUrl ? <Check className="w-3.5 h-3.5 text-[#16A34A]" /> : <Copy className="w-3.5 h-3.5 text-[#64748B]" />}
          <span>{copiedUrl ? '已复制' : '复制本视角链接'}</span>
        </button>
        <button
          type="button"
          onClick={() => void toggleFullscreen()}
          className="h-7 px-2 rounded-[6px] hover:bg-[#F1F5F9] text-[11px] font-medium text-[#334155] flex items-center gap-1 cursor-pointer"
        >
          {isFullscreen ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
          <span>{isFullscreen ? '退出全屏' : '全屏'}</span>
        </button>
        <button
          type="button"
          onClick={() => {
            if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
            onExitWallboard();
          }}
          className="h-7 px-2 rounded-[6px] bg-[#0F172A] text-white text-[11px] font-medium flex items-center gap-1 cursor-pointer"
        >
          {isStandaloneMode ? <ExternalLink className="w-3 h-3" /> : <X className="w-3 h-3" />}
          <span>{isStandaloneMode ? '工作台' : '退出'}</span>
        </button>
      </div>

      <div
        className="wallboard-root flex flex-col overflow-hidden"
        style={
          {
            width: isScaled ? `${logicalWidth}px` : '100vw',
            height: isScaled ? `${logicalHeight}px` : '100vh',
            transform: rootTransform,
            transformOrigin: 'top left',
            background: activeTheme.canvasBg,
            color: activeTheme.textPrimary,
            fontFamily: activeFont.cssFamily,
            '--wb-font-sans': activeFont.cssFamily,
            '--wb-font-mono': wallboardMonoFamily,
          } as React.CSSProperties
        }
      >

      {/* ==================== CLEAN BROADCAST TOP BAR (DYNAMIC BRANDING, LOGO & PERSPECTIVE TITLE) ==================== */}
      <header
        className="h-[58px] shrink-0 px-6 border-b flex items-center justify-between gap-4"
        style={{
          backgroundColor: activeTheme.headerBg,
          borderColor: activeTheme.headerBorder,
        }}
      >
        <div className="flex items-center gap-3 min-w-0">
          {wallboardSettings.logoDataUrl && !logoLoadFailed ? (
            <div
              className={`${logoSizeClass} rounded-[10px] flex items-center justify-center overflow-hidden shrink-0 ${
                wallboardSettings.logoBgStyle === 'white'
                  ? 'bg-white border border-[#E2E8F0] p-1'
                  : wallboardSettings.logoBgStyle === 'accent'
                    ? 'p-1'
                    : ''
              }`}
              style={
                wallboardSettings.logoBgStyle === 'accent'
                  ? { backgroundColor: wallboardSettings.accentColor }
                  : undefined
              }
            >
              <img
                src={wallboardSettings.logoDataUrl}
                alt={`${effectiveHospitalName} Logo`}
                referrerPolicy="no-referrer"
                onError={() => setLogoLoadFailed(true)}
                className={`w-full h-full ${
                  wallboardSettings.logoFit === 'cover' ? 'object-cover' : 'object-contain'
                }`}
              />
            </div>
          ) : (
            <div
              className={`${logoSizeClass} rounded-[11px] text-white flex items-center justify-center shrink-0`}
              style={{
                background: `linear-gradient(135deg, ${wallboardSettings.accentColor} 0%, #0EA5E9 100%)`,
              }}
            >
              <AiRadarEmblem className="w-5 h-5" />
            </div>
          )}

          <div className="min-w-0">
            <div className="flex items-baseline gap-3 min-w-0">
              <h1
                className="font-semibold tracking-[-0.02em] truncate leading-tight"
                style={{
                  fontSize: `${wallboardSettings.titleFontSizePx}px`,
                  color: activeTheme.textPrimary,
                }}
              >
                {effectiveHospitalName} · {headerMainTitleText}
              </h1>
              {showHeaderSubtitle && headerSubtitleText && (
                <span
                  className="text-[12px] whitespace-nowrap truncate"
                  style={{ color: activeTheme.textSecondary }}
                >
                  {headerSubtitleText}
                </span>
              )}
            </div>
          </div>
        </div>

        {/* Compact Inline Active Alerts (Zero Extra Row Height) + Live Date & Tabular Clock */}
        <div className="flex items-center gap-4 shrink-0">
          {wallboardSettings.showHeaderAlerts &&
            (hyperbaricAirState.alarm.level === 'alarm' || p1ActiveOrders.length > 0) && (
            <div className="flex items-center gap-2.5 pr-3.5 border-r border-[#FECACA] text-[12px] font-medium max-w-[420px] min-w-0">
              {hyperbaricAirState.alarm.level === 'alarm' && (
                <span
                  className="text-[#DC2626] font-semibold truncate"
                  title={`氧舱压缩空气超标：${hyperbaricAirState.alarm.exceededItems.join(' · ')}`}
                >
                  氧舱空质报警 · {hyperbaricAirState.alarm.exceededItems[0]}
                </span>
              )}
              {hyperbaricAirState.alarm.level === 'alarm' && p1ActiveOrders.length > 0 && (
                <span aria-hidden="true" className="text-[#FCA5A5] shrink-0">·</span>
              )}
              {p1ActiveOrders.length > 0 && (
                <span
                  className="text-[#DC2626] font-semibold font-mono tabular-nums whitespace-nowrap shrink-0"
                  title={`当前 P1 急救停机：${p1ActiveOrders[0].department} ${p1ActiveOrders[0].equipmentName}`}
                >
                  P1急修 {p1ActiveOrders.length}项 · {p1ActiveOrders[0].department}
                </span>
              )}
            </div>
          )}

          <div className="text-right leading-tight">
            <div className="text-[13px] font-medium flex items-center justify-end gap-2" style={{ color: activeTheme.textPrimary }}>
              <span>{formatDateHeading(now)}</span>
              <span aria-hidden="true" className="text-[#CBD5E1]">·</span>
              <span
                className="font-semibold"
                style={{
                  color: todayCal.isStatutoryHoliday
                    ? '#DC2626'
                    : todayCal.isAdjustedWorkday
                      ? '#D97706'
                      : wallboardSettings.accentColor,
                }}
              >
                {todayCal.shortTag || (todayCal.isOffDay ? '双休日' : '正常工作日')}
              </span>
            </div>
            <div className="text-[11px] font-mono tabular-nums" style={{ color: activeTheme.textSecondary }}>
              {activePerspectiveMeta.shortName}视角 · 维修在岗 {repairDuty.onDutyCount} 人
              {isCarouselEnabled && !carouselPaused
                ? ` · 轮播 ${carouselCountdownSec}s`
                : ` · ${isMuted ? '静音监测' : '声光告警就绪'}`}
            </div>
          </div>
          <div
            className="pl-3.5 border-l font-semibold font-mono tabular-nums tracking-[-0.02em] leading-none"
            style={{
              borderColor: activeTheme.headerBorder,
              fontSize: `${wallboardSettings.clockFontSizePx}px`,
              color: activeTheme.textPrimary,
            }}
          >
            {formatClockTime(now, wallboardSettings.showClockSeconds)}
          </div>
        </div>
      </header>

      {/* ==================== OPTIONAL INSPECTION / DUTY ANNOUNCEMENT RIBBON ==================== */}
      {wallboardSettings.announcementEnabled && wallboardSettings.announcementText && (
        <div
          className="h-[28px] shrink-0 px-6 border-b flex items-center justify-between gap-4 text-[11.5px]"
          style={{
            backgroundColor: activeTheme.headerBg,
            borderColor: activeTheme.headerBorder,
          }}
        >
          <div className="flex items-center gap-2 min-w-0">
            <span
              className="font-semibold whitespace-nowrap shrink-0"
              style={{ color: wallboardSettings.accentColor }}
            >
              运行公告
            </span>
            <span aria-hidden="true" className="text-[#CBD5E1] shrink-0">·</span>
            <span className="truncate font-medium" style={{ color: activeTheme.textPrimary }}>
              {wallboardSettings.announcementText}
            </span>
          </div>
          <span
            className="text-[10.5px] font-mono tabular-nums shrink-0 whitespace-nowrap"
            style={{ color: activeTheme.textSecondary }}
          >
            自动刷新 {wallboardSettings.refreshIntervalSec}s
          </span>
        </div>
      )}

      {/* ==================== MAIN PERSPECTIVE VIEWPORT (7-PERSPECTIVE SUITE · ZERO-SCROLL 16:9) ==================== */}
      {activePerspective === 'dean' && <DeanExecutivePerspective {...sharedPerspectiveProps} />}
      {activePerspective === 'supervisor' && <SupervisorOpsPerspective {...sharedPerspectiveProps} />}
      {activePerspective === 'department' && (
        <ClinicalDepartmentPerspective
          {...sharedPerspectiveProps}
          targetDepartment={effectiveTargetDepartment}
          availableDepartments={availableDepartments}
          priorityDepartments={priorityDepartments}
          departmentMode={departmentMode}
          onSelectDepartment={(dept) => {
            setSelectedDepartment(dept);
            setDepartmentMode('locked');
          }}
          onToggleDepartmentMode={(mode) => setDepartmentMode(mode)}
        />
      )}
      {activePerspective === 'annual' && <AnnualSummaryPerspective {...sharedPerspectiveProps} />}
      {activePerspective === 'accreditation' && (
        <AccreditationPerspective {...sharedPerspectiveProps} />
      )}
      {activePerspective === 'roi' && <LargeEquipmentRoiPerspective {...sharedPerspectiveProps} />}

      {activePerspective === 'engineer' && (
      <main className={`flex-1 min-h-0 grid grid-cols-1 ${activeLayout.gridClass} gap-3.5 px-4 py-3 overflow-hidden`}>
        {/* ==================== LEFT COLUMN: 左上值班情况 + 左下全高实时运行监测区（气体站 + 层流9机组 + 关键联锁） ==================== */}
        <section className="min-h-0 flex flex-col gap-2.5 overflow-hidden">
          {/* 左上：高可读双轨值班情况（维修值班 + 供气站值守） */}
          <div
            className={`bg-white border rounded-[16px] ${cardSurfaceShadow} px-3.5 py-2.5 shrink-0 flex flex-col overflow-hidden`}
            style={{ borderColor: activeTheme.cardBorder, height: `${topBandHeightPx}px` }}
          >
            <div className="h-[26px] shrink-0 flex items-center justify-between gap-2 mb-2">
              <div className="flex items-center gap-2 min-w-0">
                <div
                  className="w-[26px] h-[26px] rounded-[8px] text-white flex items-center justify-center shrink-0"
                  style={{ backgroundColor: wallboardSettings.accentColor }}
                >
                  <EngineerDutyEmblem className="w-3.5 h-3.5" />
                </div>
                <div className="flex items-baseline gap-1.5 min-w-0">
                  <h2 className="text-[14px] font-semibold text-[#1D1D1F] tracking-[-0.015em] leading-none truncate">
                    今日值班情况
                  </h2>
                  <span className="text-[10.5px] text-[#86868B] truncate">双轨值守</span>
                </div>
              </div>
              <span className="text-[11px] font-mono tabular-nums text-[#6E6E73] shrink-0">
                维修在岗 <strong style={{ color: wallboardSettings.accentColor }}>{repairDuty.onDutyCount}</strong> 人 · 供气 24H
              </span>
            </div>

            <div className="grid grid-cols-2 gap-2 flex-1 min-h-0">
              {/* 维修主值 + 备班 */}
              <div className="rounded-[11px] bg-[#FFFBEB]/90 border border-[#FDE68A] px-3 py-1.5 min-w-0 flex flex-col justify-between">
                <div className="flex items-center justify-between gap-1 text-[11px] leading-tight">
                  <span className="font-semibold text-[#B45309]">医工维修主值</span>
                  <span className="font-mono tabular-nums font-semibold text-[#92400E] shrink-0">
                    {formatShortExt(repairDuty.primaryEngineer?.phone)}
                  </span>
                </div>
                <div className="flex items-baseline justify-between gap-1.5">
                  <strong className="text-[16px] font-semibold text-[#1D1D1F] tracking-[-0.02em] leading-none truncate">
                    {repairDuty.primaryEngineer?.name || repairDuty.workingList[0]?.name || '待排班'}
                  </strong>
                  <span className="text-[10.5px] text-[#6E6E73] truncate shrink-0">
                    备班：{repairDuty.backupEngineer?.name || repairDuty.workingList[1]?.name || '听班'}
                  </span>
                </div>
                <div className="text-[10px] text-[#92400E]/85 truncate pt-0.5 border-t border-[#FDE68A]/70 leading-tight">
                  在岗：
                  {repairDuty.workingList
                    .slice(0, 3)
                    .map((w) => w.name)
                    .join(' · ') || '按排班响应'}
                </div>
              </div>

              {/* 供气站值守 */}
              <div className="rounded-[11px] bg-[#F0F7FF]/90 border border-[#CFE3FF] px-3 py-1.5 min-w-0 flex flex-col justify-between">
                <div className="flex items-center justify-between gap-1 text-[11px] leading-tight">
                  <span className="font-semibold text-[#0071E3] flex items-center gap-1 truncate">
                    <GasStationEmblem className="w-3.5 h-3.5 shrink-0" />
                    供气{gasStationInfo.isNightShift ? '夜班值守' : '白班值守'}
                  </span>
                  <span className="font-mono tabular-nums font-semibold text-[#0369A1] shrink-0">
                    {gasStationInfo.primaryExt}
                  </span>
                </div>
                <div className="flex items-baseline justify-between gap-1.5">
                  <strong className="text-[16px] font-semibold text-[#1D1D1F] tracking-[-0.02em] leading-none truncate">
                    {gasStationInfo.primaryDutyName}
                  </strong>
                  <span className="text-[10.5px] text-[#6E6E73] truncate shrink-0">
                    复核：{gasStationInfo.backupDutyName}
                  </span>
                </div>
                <div className="text-[10px] text-[#0369A1]/85 truncate pt-0.5 border-t border-[#CFE3FF]/80 leading-tight">
                  {gasStationInfo.primaryCert} · 24H巡检
                </div>
              </div>
            </div>
          </div>

          {/* 左侧下方：全高「实时运行监测区」（医用气体四路管网 + 水油监测 + 5F热泵 + 层流净化9机组 + 关键联锁） */}
          <div
            className={`bg-white border rounded-[16px] ${cardSurfaceShadow} px-3.5 py-2 flex-1 min-h-0 flex flex-col gap-2 overflow-hidden`}
            style={{ borderColor: activeTheme.cardBorder }}
          >
            {/* 实时运行监测区总标题栏 */}
            <div className="flex items-center justify-between gap-2 pb-1.5 border-b border-[#F2F2F7] shrink-0">
              <div className="flex items-center gap-2 min-w-0">
                <div className="w-6.5 h-6.5 rounded-[8px] bg-[#0891B2] text-white flex items-center justify-center shrink-0">
                  <GasStationEmblem className="w-3.5 h-3.5" />
                </div>
                <div className="flex items-baseline gap-1.5 min-w-0">
                  <h2 className="text-[14px] font-semibold text-[#1D1D1F] tracking-[-0.015em] truncate">
                    实时运行监测区
                  </h2>
                  <span className="text-[10.5px] text-[#86868B] truncate">
                    气体站 · 5F热泵 · 层流9机组
                  </span>
                </div>
              </div>

              <span
                className={`px-2 py-0.5 rounded-[6px] text-[10.5px] font-semibold shrink-0 ${
                  hyperbaricAirState.alarm.level === 'alarm'
                    ? 'bg-[#FEF2F2] text-[#DC2626] border border-[#FCA5A5]'
                    : gasStationInfo.hasFault ||
                        hyperbaricAirState.alarm.level === 'warning' ||
                        regulatorySnapshot.laminarAlertCount > 0
                      ? 'bg-[#FFFBEB] text-[#B45309] border border-[#FDE68A]'
                      : 'bg-[#F0FDF4] text-[#15803D] border border-[#BBF7D0]'
                }`}
              >
                {hyperbaricAirState.alarm.level === 'alarm'
                  ? '氧舱空质报警'
                  : gasStationInfo.hasFault
                    ? '气源关注'
                    : hyperbaricAirState.alarm.level === 'warning'
                      ? '氧舱空质警戒'
                      : regulatorySnapshot.laminarAlertCount > 0
                        ? `滤网关注 ${regulatorySnapshot.laminarAlertCount}`
                        : '全域达标'}
              </span>
            </div>

            {/* 1. 医用气体站四路管网 + 压缩空气水分/油气（实测 vs 设定） */}
            <MedicalGasMonitorPanel
              equipmentList={equipmentList}
              overdueAccessories={gasStationInfo.overdueAccessories}
              accessoryTotal={gasStationInfo.accessoryTotal}
              hasGasFault={gasStationInfo.hasFault}
              embedded
            />

            <div className="border-t border-[#F2F2F7] shrink-0" />

            {/* 2. 层流净化机房（新风1-3 / 机组1-6，自适应填满剩余纵向空间） */}
            <LaminarRoomMonitorPanel
              equipmentList={equipmentList}
              refreshTick={refreshTick}
              embedded
            />

            {/* 3. 机房关键联锁保障底栏（单行紧凑态，实测 vs 设定基线） */}
            <div className="pt-1.5 border-t border-[#F2F2F7] grid grid-cols-3 gap-1.5 font-mono tabular-nums shrink-0">
              <div className="rounded-[8px] bg-[#F5F5F7]/85 border border-[#E5E5EA] px-2 py-1 min-w-0 flex items-center justify-between gap-1">
                <span className="text-[10px] text-[#6E6E73] font-sans font-medium truncate">洁净压差</span>
                <div className="flex items-baseline gap-1 shrink-0">
                  <strong className="text-[#1D1D1F] text-[11.5px] leading-none">+12.4Pa</strong>
                  <span className="text-[9.5px] text-[#15803D] font-sans font-semibold">达标</span>
                </div>
              </div>
              <div className="rounded-[8px] bg-[#F5F5F7]/85 border border-[#E5E5EA] px-2 py-1 min-w-0 flex items-center justify-between gap-1">
                <span className="text-[10px] text-[#6E6E73] font-sans font-medium truncate">UPS 备电</span>
                <div className="flex items-baseline gap-1 shrink-0">
                  <strong className="text-[#0071E3] text-[11.5px] leading-none">100%</strong>
                  <span className="text-[9.5px] text-[#15803D] font-sans font-semibold">在线</span>
                </div>
              </div>
              <div className="rounded-[8px] bg-[#F5F5F7]/85 border border-[#E5E5EA] px-2 py-1 min-w-0 flex items-center justify-between gap-1">
                <span className="text-[10px] text-[#6E6E73] font-sans font-medium truncate">血透纯水</span>
                <div className="flex items-baseline gap-1 shrink-0">
                  <strong className="text-[#1D1D1F] text-[11.5px] leading-none">0.8μS</strong>
                  <span className="text-[9.5px] text-[#15803D] font-sans font-semibold">优良</span>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* ==================== CENTER COLUMN: 中上方三甲评审指标 + 页面正中间 AI 态势感知面板 ==================== */}
        <section className="min-h-0 flex flex-col gap-2.5 overflow-hidden">
          {/* 中上方：5列水平三甲评审装备核心指标条（特种设备与射线装置独立分列） */}
          <div
            className={`bg-white border rounded-[16px] ${cardSurfaceShadow} px-3.5 py-2.5 shrink-0 flex flex-col overflow-hidden`}
            style={{ borderColor: activeTheme.cardBorder, height: `${topBandHeightPx}px` }}
          >
            <div className="h-[26px] shrink-0 flex items-center justify-between gap-2 mb-2">
              <div className="flex items-center gap-2 min-w-0">
                <div
                  className="w-[26px] h-[26px] rounded-[8px] flex items-center justify-center shrink-0"
                  style={{
                    backgroundColor: activeTheme.accentSoftBg,
                    color: wallboardSettings.accentColor,
                  }}
                >
                  <AiRadarEmblem className="w-3.5 h-3.5" />
                </div>
                <h2 className="text-[14px] font-semibold text-[#1D1D1F] tracking-[-0.015em] leading-none truncate">
                  三甲评审核心装备运行指标
                </h2>
              </div>
              <span className="text-[11px] text-[#6E6E73] font-mono tabular-nums shrink-0">
                在册装备 {fleetMetrics.totalCount} 台 · 总资产 {fleetMetrics.totalValueWan.toFixed(0)} 万元
              </span>
            </div>

            <div className="grid grid-cols-5 divide-x divide-[#E2E8F0] border border-[#E2E8F0] rounded-[11px] bg-[#F8FAFC]/60 flex-1 min-h-0">
              {/* 1. 生命支持设备完好率 (评审红线 100%) */}
              <div className="px-2.5 py-1.5 min-w-0 flex flex-col justify-between">
                <div className="flex items-center justify-between gap-1 text-[10.5px] leading-tight">
                  <span className="text-[#475569] font-medium truncate">生命支持完好率</span>
                  <span
                    className={`text-[10px] font-semibold shrink-0 ${
                      fleetMetrics.lifeSupportFault === 0 ? 'text-[#059669]' : 'text-[#DC2626]'
                    }`}
                  >
                    {fleetMetrics.lifeSupportFault === 0 ? '达标' : `缺口${fleetMetrics.lifeSupportFault}`}
                  </span>
                </div>
                <div className="flex items-baseline gap-0.5">
                  <span
                    className={`${kpiMetricSizeClass} font-semibold font-mono tabular-nums tracking-[-0.02em] leading-none ${
                      fleetMetrics.lifeSupportFault === 0 ? 'text-[#059669]' : 'text-[#DC2626]'
                    }`}
                  >
                    {fleetMetrics.lifeSupportRateNum.toFixed(1)}
                  </span>
                  <span
                    className={`text-[11px] font-semibold ${
                      fleetMetrics.lifeSupportFault === 0 ? 'text-[#059669]' : 'text-[#DC2626]'
                    }`}
                  >
                    %
                  </span>
                </div>
                <div className="text-[9.5px] text-[#64748B] font-mono tabular-nums truncate leading-tight">
                  红线 <strong className="text-[#0F172A]">100%</strong> · {fleetMetrics.lifeSupportTotal}台
                </div>
              </div>

              {/* 2. 全院在用设备完好率 (评审标准 >=95%) */}
              <div className="px-2.5 py-1.5 min-w-0 flex flex-col justify-between">
                <div className="flex items-center justify-between gap-1 text-[10.5px] leading-tight">
                  <span className="text-[#475569] font-medium truncate">全院设备完好率</span>
                  <span
                    className={`text-[10px] font-semibold shrink-0 ${
                      fleetMetrics.intactRateNum >= 95 ? 'text-[#059669]' : 'text-[#D97706]'
                    }`}
                  >
                    {fleetMetrics.intactRateNum >= 95 ? '达标' : '偏低'}
                  </span>
                </div>
                <div className="flex items-baseline gap-0.5">
                  <span
                    className={`${kpiMetricSizeClass} font-semibold font-mono tabular-nums tracking-[-0.02em] leading-none`}
                    style={{
                      color:
                        fleetMetrics.intactRateNum >= 95
                          ? wallboardSettings.accentColor
                          : '#D97706',
                    }}
                  >
                    {fleetMetrics.intactRateNum.toFixed(1)}
                  </span>
                  <span
                    className="text-[11px] font-semibold"
                    style={{
                      color:
                        fleetMetrics.intactRateNum >= 95
                          ? wallboardSettings.accentColor
                          : '#D97706',
                    }}
                  >
                    %
                  </span>
                </div>
                <div className="text-[9.5px] text-[#64748B] font-mono tabular-nums truncate leading-tight">
                  标准 <strong className="text-[#0F172A]">≥95%</strong> · 故障{fleetMetrics.faultCount}台
                </div>
              </div>

              {/* 3. 特种设备定检率 (评审红线 100%) */}
              <div
                className="px-2.5 py-1.5 min-w-0 flex flex-col justify-between"
                title={`特种设备共 ${regulatorySnapshot.specialTotal} 台，临检/超期 ${regulatorySnapshot.specialWarningCount} 台`}
              >
                <div className="flex items-center justify-between gap-1 text-[10.5px] leading-tight">
                  <span className="text-[#475569] font-medium truncate">特种设备定检率</span>
                  <span
                    className={`text-[10px] font-semibold shrink-0 ${
                      regulatorySnapshot.specialWarningCount === 0
                        ? 'text-[#059669]'
                        : 'text-[#DC2626]'
                    }`}
                  >
                    {regulatorySnapshot.specialWarningCount === 0
                      ? '达标'
                      : `临检${regulatorySnapshot.specialWarningCount}`}
                  </span>
                </div>
                <div className="flex items-baseline gap-0.5">
                  <span
                    className={`${kpiMetricSizeClass} font-semibold font-mono tabular-nums tracking-[-0.02em] leading-none ${
                      regulatorySnapshot.specialWarningCount === 0
                        ? 'text-[#059669]'
                        : 'text-[#DC2626]'
                    }`}
                  >
                    {regulatorySnapshot.specialInspectRateNum.toFixed(1)}
                  </span>
                  <span
                    className={`text-[11px] font-semibold ${
                      regulatorySnapshot.specialWarningCount === 0
                        ? 'text-[#059669]'
                        : 'text-[#DC2626]'
                    }`}
                  >
                    %
                  </span>
                </div>
                <div className="text-[9.5px] text-[#64748B] font-mono tabular-nums truncate leading-tight">
                  红线 <strong className="text-[#0F172A]">100%</strong> · {regulatorySnapshot.specialTotal}台
                </div>
              </div>

              {/* 4. 射线装置检测率 (评审红线 100%) */}
              <div
                className="px-2.5 py-1.5 min-w-0 flex flex-col justify-between"
                title={`射线装置共 ${regulatorySnapshot.radiationTotal} 台，临检/超期 ${regulatorySnapshot.radiationWarningCount} 台`}
              >
                <div className="flex items-center justify-between gap-1 text-[10.5px] leading-tight">
                  <span className="text-[#475569] font-medium truncate">射线装置检测率</span>
                  <span
                    className={`text-[10px] font-semibold shrink-0 ${
                      regulatorySnapshot.radiationWarningCount === 0
                        ? 'text-[#059669]'
                        : 'text-[#DC2626]'
                    }`}
                  >
                    {regulatorySnapshot.radiationWarningCount === 0
                      ? '达标'
                      : `临检${regulatorySnapshot.radiationWarningCount}`}
                  </span>
                </div>
                <div className="flex items-baseline gap-0.5">
                  <span
                    className={`${kpiMetricSizeClass} font-semibold font-mono tabular-nums tracking-[-0.02em] leading-none ${
                      regulatorySnapshot.radiationWarningCount === 0
                        ? 'text-[#059669]'
                        : 'text-[#DC2626]'
                    }`}
                  >
                    {regulatorySnapshot.radiationInspectRateNum.toFixed(1)}
                  </span>
                  <span
                    className={`text-[11px] font-semibold ${
                      regulatorySnapshot.radiationWarningCount === 0
                        ? 'text-[#059669]'
                        : 'text-[#DC2626]'
                    }`}
                  >
                    %
                  </span>
                </div>
                <div className="text-[9.5px] text-[#64748B] font-mono tabular-nums truncate leading-tight">
                  红线 <strong className="text-[#0F172A]">100%</strong> · {regulatorySnapshot.radiationTotal}台
                </div>
              </div>

              {/* 5. 急救调配/工单闭环率 (评审标准 >=95%) */}
              <div className="px-2.5 py-1.5 min-w-0 flex flex-col justify-between">
                <div className="flex items-center justify-between gap-1 text-[10.5px] leading-tight">
                  <span className="text-[#475569] font-medium truncate">急救/工单闭环</span>
                  <span
                    className={`text-[10px] font-semibold shrink-0 ${
                      fleetMetrics.emergencyRateNum >= 95 ? 'text-[#059669]' : 'text-[#D97706]'
                    }`}
                  >
                    池{fleetMetrics.emergencyAvailable}/{fleetMetrics.emergencyTotal}
                  </span>
                </div>
                <div className="flex items-baseline gap-0.5">
                  <span className={`${kpiMetricSizeClass} font-semibold font-mono tabular-nums tracking-[-0.02em] text-[#0F172A] leading-none`}>
                    {fleetMetrics.closureRateNum.toFixed(1)}
                  </span>
                  <span className="text-[11px] font-semibold text-[#475569]">%</span>
                </div>
                <div className="text-[9.5px] text-[#64748B] font-mono tabular-nums truncate leading-tight">
                  标准 <strong className="text-[#0F172A]">≥95%</strong> · 闭环{fleetMetrics.closedCount}/{fleetMetrics.totalOrders}
                </div>
              </div>
            </div>
          </div>

          {/* 页面正中间：AI 态势感知面板（居中核心主视觉） */}
          <AiSituationalAwarenessPanel
            hospitalName={effectiveHospitalName}
            equipmentList={equipmentList}
            workOrders={workOrders}
            activeWorkOrders={activeWorkOrders}
            p1ActiveOrders={p1ActiveOrders}
            aiFleetAnalysis={aiFleetAnalysis}
            aiPredictiveFeed={aiPredictiveFeed}
            aiInsightIndex={aiInsightIndex}
            fleetIntactRate={fleetMetrics.intactRateNum}
            fleetFaultCount={fleetMetrics.faultCount}
            fleetTotalCount={fleetMetrics.totalCount}
            holidayConflictCount={0}
            due7dCount={0}
            gasSafetyScore={gasStationInfo.gasSafetyScore}
            complianceScore={regulatorySnapshot.complianceScore}
            refreshTick={refreshTick}
          />
        </section>

        {/* ==================== RIGHT COLUMN: 右上急救生命支持应急调配池 + 右下全院楼层科室热力全景（无故障列表、无翻页） ==================== */}
        <section className="min-h-0 flex flex-col gap-2.5 overflow-hidden">
          <EmergencyLifeSupportPanel
            equipmentList={equipmentList}
            refreshTick={refreshTick}
            compact
          />
          <FloorRepairDispatchPanel
            activeWorkOrders={activeWorkOrders}
            p1ActiveOrders={p1ActiveOrders}
            equipmentList={equipmentList}
            nowMs={now.getTime()}
            heatmapOnly
          />
        </section>
      </main>
      )}
      </div>
    </div>
  );
};

export default LiveOperationsWallboard;
