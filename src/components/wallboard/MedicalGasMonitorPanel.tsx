import React, { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { ClipboardEdit, X } from 'lucide-react';
import { MedicalEquipment } from '../../types';
import {
  AIR_QUALITY_STANDARDS,
  AirQualityAlertLevel,
  AirQualityManualTestRecord,
  HYPERBARIC_CHAMBER_UPDATED_EVENT,
  evaluateAirQualityPass,
  getAirQualityAlarmSummary,
  loadAirQualityTests,
  saveAirQualityTests,
} from '../../utils/hyperbaricChamberStore';

export interface MedicalGasMonitorPanelProps {
  equipmentList: MedicalEquipment[];
  overdueAccessories: number;
  accessoryTotal: number;
  hasGasFault: boolean;
  /** When true, renders seamlessly inside the unified Left-Bottom 实时运行监测区 card */
  embedded?: boolean;
}

const GasTelemetryIcon: React.FC<{ className?: string }> = ({ className = 'w-4 h-4' }) => (
  <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
    <circle cx="12" cy="12" r="8.5" stroke="currentColor" strokeWidth="1.65" />
    <path
      d="M7.5 14.5C8.5 11.2 11 9.5 12 9.5C13 9.5 15.5 11.2 16.5 14.5"
      stroke="currentColor"
      strokeWidth="1.3"
      strokeOpacity="0.45"
      strokeLinecap="round"
    />
    <path d="M12 12L15.8 8.2" stroke="#0071E3" strokeWidth="1.8" strokeLinecap="round" />
    <circle cx="12" cy="12" r="1.6" fill="currentColor" />
  </svg>
);

interface GasChannelMetric {
  key: string;
  label: string;
  valueText: string;
  unit: string;
  setpointText: string;
  deltaText: string;
  deltaWithinTolerance: boolean;
  standardText: string;
  fillPct: number;
  setpointPct: number;
  safeMinPct: number;
  safeMaxPct: number;
  status: 'normal' | 'warning' | 'alarm';
  statusText: string;
}

function formatSignedDelta(delta: number, decimals: number): string {
  const fixed = Math.abs(delta).toFixed(decimals);
  if (Number(fixed) === 0) return `±0`;
  return `${delta > 0 ? '+' : '-'}${fixed}`;
}

function nowDateTimeText(): string {
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

// ==================== HYPERBARIC AIR QUALITY DETAIL & MANUAL ENTRY MODAL ====================

const HyperbaricAirQualityModal: React.FC<{
  records: AirQualityManualTestRecord[];
  initialMode?: 'history' | 'record';
  onSaved: (updated: AirQualityManualTestRecord[]) => void;
  onClose: () => void;
}> = ({ records, initialMode = 'history', onSaved, onClose }) => {
  const [mode, setMode] = useState<'history' | 'record'>(initialMode);
  const latest = records[0] || null;

  const [testedAt, setTestedAt] = useState(() => nowDateTimeText());
  const [moistureMg, setMoistureMg] = useState(() => (latest ? String(latest.moistureMgM3) : '38.5'));
  const [temperatureC, setTemperatureC] = useState(() => (latest ? String(latest.temperatureC) : '21.4'));
  const [dewPointC, setDewPointC] = useState(() => (latest ? String(latest.dewPointC) : '-28.4'));
  const [oilVaporMg, setOilVaporMg] = useState(() => (latest ? String(latest.oilVaporMgM3) : '0.03'));
  const [p01to05, setP01to05] = useState(() => (latest ? String(latest.particle01to05) : '1240'));
  const [p05to10, setP05to10] = useState(() => (latest ? String(latest.particle05to10) : '68'));
  const [p10to50, setP10to50] = useState(() => (latest ? String(latest.particle10to50) : '4'));
  const [samplePoint, setSamplePoint] = useState(
    () => latest?.samplePoint || '医用氧舱无油空压储气罐出口总管（含全院压缩空气支路复核）'
  );
  const [instrumentName, setInstrumentName] = useState(
    () => latest?.moistureMethod || 'SUTO S600 压缩空气质量检测仪（人工抄录）'
  );
  const [inspector, setInspector] = useState(() => latest?.inspector || '王建国');
  const [reviewer, setReviewer] = useState(() => latest?.reviewer || '周敏');
  const [notes, setNotes] = useState('');
  const [feedback, setFeedback] = useState<string | null>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const liveEval = useMemo(
    () =>
      evaluateAirQualityPass(
        Number(dewPointC),
        Number(moistureMg),
        Number(oilVaporMg),
        Number(p01to05),
        Number(p05to10),
        Number(p10to50),
        Number(temperatureC)
      ),
    [dewPointC, moistureMg, oilVaporMg, p01to05, p05to10, p10to50, temperatureC]
  );

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const moist = Number(moistureMg);
    const temp = Number(temperatureC);
    const dew = Number(dewPointC);
    const oil = Number(oilVaporMg);
    const v01 = Number(p01to05);
    const v05 = Number(p05to10);
    const v10 = Number(p10to50);
    if (
      !Number.isFinite(moist) ||
      !Number.isFinite(temp) ||
      !Number.isFinite(dew) ||
      !Number.isFinite(oil) ||
      !Number.isFinite(v01) ||
      !Number.isFinite(v05) ||
      !Number.isFinite(v10)
    ) {
      setFeedback('请完整填写含水量、温度、露点、油气及三通道颗粒物数值');
      return;
    }

    const res = evaluateAirQualityPass(dew, moist, oil, v01, v05, v10, temp);
    const d = new Date();
    const code = `KQPZ-${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}-${String(records.length + 1).padStart(2, '0')}`;

    const newRec: AirQualityManualTestRecord = {
      id: `AQ-${Date.now().toString().slice(-8)}`,
      voucherCode: code,
      testedAt: testedAt.trim() || nowDateTimeText(),
      samplePoint: samplePoint.trim() || '医用氧舱无油空压储气罐出口总管',
      dewPointC: dew,
      moistureMgM3: moist,
      temperatureC: temp,
      moisturePass: res.moisturePass,
      moistureMethod: instrumentName.trim() || '压缩空气质量检测仪（人工抄录）',
      oilVaporMgM3: oil,
      oilPass: res.oilPass,
      oilMethod: '光离子油雾传感器 / 检测盒复核',
      particle01to05: Math.max(0, Math.round(v01)),
      particle05to10: Math.max(0, Math.round(v05)),
      particle10to50: Math.max(0, Math.round(v10)),
      particlePass: res.particlePass,
      particleIsoClass: res.particleIsoClass,
      overallPass: res.overallPass,
      inspector: inspector.trim() || '王建国',
      reviewer: reviewer.trim() || '周敏',
      voucherRetainedLocation: latest?.voucherRetainedLocation || '高压氧室资料柜 A-03 盒（压缩空气品质检测原件）',
      notes: notes.trim() || '现场仪器屏幕人工抄录并同步指挥大屏。',
    };

    const nextList = [newRec, ...records];
    saveAirQualityTests(nextList);
    onSaved(nextList);
    setFeedback(null);
    setMode('history');
  };

  const modalNode = (
    <div
      className="fixed inset-0 z-[220] bg-black/35 backdrop-blur-[4px] flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-[820px] max-h-[88vh] rounded-[20px] bg-white border border-[#E5E5EA] shadow-[0_24px_60px_rgba(15,23,42,0.22)] flex flex-col overflow-hidden select-text"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-5 py-3.5 border-b border-[#E5E5EA] bg-[#FBFBFD] flex items-center justify-between gap-3 shrink-0">
          <div className="min-w-0">
            <div className="flex items-center gap-2.5 flex-wrap">
              <h3 className="text-[16px] font-semibold text-[#1D1D1F] tracking-[-0.02em]">
                氧舱压缩空气质量 · 人工抄录监测台账
              </h3>
              <span className="text-[11.5px] text-[#6E6E73]">
                GB 50751 / ISO 8573-1 · 与「医用氧舱维护」双向实时同步
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <div className="flex items-center gap-1 p-0.5 bg-[#F2F2F7] rounded-[9px]">
              <button
                type="button"
                onClick={() => setMode('history')}
                className={`px-3 py-1 text-[12px] font-medium rounded-[7px] transition-colors cursor-pointer whitespace-nowrap ${
                  mode === 'history'
                    ? 'bg-white text-[#1D1D1F] shadow-xs font-semibold'
                    : 'text-[#6E6E73] hover:text-[#1D1D1F]'
                }`}
              >
                最近抄录与历史 ({records.length})
              </button>
              <button
                type="button"
                onClick={() => {
                  setTestedAt(nowDateTimeText());
                  setMode('record');
                }}
                className={`px-3 py-1 text-[12px] font-medium rounded-[7px] transition-colors cursor-pointer whitespace-nowrap ${
                  mode === 'record'
                    ? 'bg-[#0071E3] text-white shadow-xs font-semibold'
                    : 'text-[#0071E3] hover:bg-white/70'
                }`}
              >
                + 新增人工抄录
              </button>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="w-8 h-8 rounded-full bg-[#F5F5F7] hover:bg-[#E5E5EA] text-[#1D1D1F] flex items-center justify-center cursor-pointer transition-colors"
              aria-label="关闭窗口"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Body */}
        {mode === 'history' ? (
          <div className="flex-1 min-h-0 overflow-y-auto p-5 space-y-4">
            {latest ? (
              <>
                {/* Latest Transcription Snapshot */}
                <div
                  className={`rounded-[14px] border p-4 ${
                    latest.overallPass
                      ? 'bg-[#F8FAFC] border-[#E2E8F0]'
                      : 'bg-[#FEF2F2] border-[#FECACA]'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 pb-2.5 border-b border-[#E5E5EA]">
                    <div className="text-[12.5px] text-[#1D1D1F] flex items-center gap-2 flex-wrap">
                      <span className="font-semibold">最近一次仪器抄录</span>
                      <span className="text-[#CBD5E1]">·</span>
                      <span className="font-mono tabular-nums text-[#6E6E73]">{latest.testedAt}</span>
                      <span className="text-[#CBD5E1]">·</span>
                      <span className="font-mono text-[#6E6E73]">{latest.voucherCode}</span>
                      <span className="text-[#CBD5E1]">·</span>
                      <span className="text-[#6E6E73]">
                        抄录：{latest.inspector} / 复核：{latest.reviewer}
                      </span>
                    </div>
                    <span
                      className={`text-[12px] font-semibold shrink-0 ${
                        latest.overallPass ? 'text-[#15803D]' : 'text-[#D70015]'
                      }`}
                    >
                      {latest.overallPass ? `${latest.particleIsoClass} · 全项达标` : '存在超标指标'}
                    </span>
                  </div>

                  {/* 4 core physical metrics */}
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-3 font-mono tabular-nums">
                    <div>
                      <div className="text-[11px] font-sans text-[#6E6E73]">含水量（设≤67）</div>
                      <div className="mt-1 flex items-baseline gap-1">
                        <span
                          className={`text-[22px] font-semibold leading-none ${
                            latest.moisturePass ? 'text-[#1D1D1F]' : 'text-[#D70015]'
                          }`}
                        >
                          {latest.moistureMgM3.toFixed(1)}
                        </span>
                        <span className="text-[11px] text-[#6E6E73]">mg/Nm³</span>
                      </div>
                    </div>
                    <div>
                      <div className="text-[11px] font-sans text-[#6E6E73]">气体温度（5–40℃）</div>
                      <div className="mt-1 flex items-baseline gap-1">
                        <span className="text-[22px] font-semibold leading-none text-[#1D1D1F]">
                          {latest.temperatureC.toFixed(1)}
                        </span>
                        <span className="text-[11px] text-[#6E6E73]">℃</span>
                      </div>
                    </div>
                    <div>
                      <div className="text-[11px] font-sans text-[#6E6E73]">常压露点（设≤-20℃）</div>
                      <div className="mt-1 flex items-baseline gap-1">
                        <span
                          className={`text-[22px] font-semibold leading-none ${
                            latest.dewPointC <= AIR_QUALITY_STANDARDS.maxDewPointC
                              ? 'text-[#1D1D1F]'
                              : 'text-[#D70015]'
                          }`}
                        >
                          {latest.dewPointC.toFixed(1)}
                        </span>
                        <span className="text-[11px] text-[#6E6E73]">℃</span>
                      </div>
                    </div>
                    <div>
                      <div className="text-[11px] font-sans text-[#6E6E73]">油气含量（设≤0.10）</div>
                      <div className="mt-1 flex items-baseline gap-1">
                        <span
                          className={`text-[22px] font-semibold leading-none ${
                            latest.oilPass ? 'text-[#1D1D1F]' : 'text-[#D70015]'
                          }`}
                        >
                          {latest.oilVaporMgM3.toFixed(2)}
                        </span>
                        <span className="text-[11px] text-[#6E6E73]">mg/Nm³</span>
                      </div>
                    </div>
                  </div>

                  {/* 3 particle size channels */}
                  <div className="mt-3 pt-3 border-t border-[#E5E5EA]">
                    <div className="flex items-center justify-between text-[11px] text-[#6E6E73] mb-2">
                      <span className="font-semibold text-[#1D1D1F]">颗粒物粒径分级实测（个/m³）</span>
                      <span>
                        ISO 8573-1 基准 · 当前判定：
                        <strong className={latest.particlePass ? 'text-[#15803D]' : 'text-[#D70015]'}>
                          {latest.particleIsoClass}
                        </strong>
                      </span>
                    </div>
                    <div className="grid grid-cols-3 divide-x divide-[#E5E5EA] font-mono tabular-nums bg-white rounded-[10px] border border-[#E5E5EA] py-2.5">
                      <div className="px-3">
                        <div className="text-[11px] text-[#6E6E73]">0.1&lt;d≤0.5 μm</div>
                        <div className="mt-1 flex items-baseline gap-1">
                          <span
                            className={`text-[18px] font-semibold leading-none ${
                              latest.particle01to05 <= AIR_QUALITY_STANDARDS.particleClass2.p01to05
                                ? 'text-[#1D1D1F]'
                                : 'text-[#D70015]'
                            }`}
                          >
                            {latest.particle01to05.toLocaleString()}
                          </span>
                          <span className="text-[10.5px] text-[#86868B]">个/m³</span>
                        </div>
                        <div className="text-[10px] text-[#86868B] mt-0.5">
                          1级≤20,000 · 2级≤400,000
                        </div>
                      </div>
                      <div className="px-3">
                        <div className="text-[11px] text-[#6E6E73]">0.5&lt;d≤1.0 μm</div>
                        <div className="mt-1 flex items-baseline gap-1">
                          <span
                            className={`text-[18px] font-semibold leading-none ${
                              latest.particle05to10 <= AIR_QUALITY_STANDARDS.particleClass2.p05to10
                                ? 'text-[#1D1D1F]'
                                : 'text-[#D70015]'
                            }`}
                          >
                            {latest.particle05to10.toLocaleString()}
                          </span>
                          <span className="text-[10.5px] text-[#86868B]">个/m³</span>
                        </div>
                        <div className="text-[10px] text-[#86868B] mt-0.5">
                          1级≤400 · 2级≤6,000
                        </div>
                      </div>
                      <div className="px-3">
                        <div className="text-[11px] text-[#6E6E73]">1.0&lt;d≤5.0 μm</div>
                        <div className="mt-1 flex items-baseline gap-1">
                          <span
                            className={`text-[18px] font-semibold leading-none ${
                              latest.particle10to50 <= AIR_QUALITY_STANDARDS.particleClass2.p10to50
                                ? 'text-[#1D1D1F]'
                                : 'text-[#D70015]'
                            }`}
                          >
                            {latest.particle10to50.toLocaleString()}
                          </span>
                          <span className="text-[10.5px] text-[#86868B]">个/m³</span>
                        </div>
                        <div className="text-[10px] text-[#86868B] mt-0.5">
                          1级≤10 · 2级≤100
                        </div>
                      </div>
                    </div>
                  </div>

                  <div className="mt-2.5 text-[11px] text-[#6E6E73] flex flex-wrap items-center justify-between gap-2">
                    <span>采样点：{latest.samplePoint}</span>
                    <span>检测仪：{latest.moistureMethod}</span>
                  </div>
                </div>

                {/* Historical Manual Transcription Table */}
                <div>
                  <div className="text-[12.5px] font-semibold text-[#1D1D1F] mb-2">
                    历史人工抄录记录（按时间倒序）
                  </div>
                  <div className="border border-[#E5E5EA] rounded-[12px] overflow-x-auto">
                    <table className="w-full text-left border-collapse text-[11.5px]">
                      <thead className="bg-[#F5F5F7] text-[#6E6E73] border-b border-[#E5E5EA]">
                        <tr>
                          <th className="py-2 px-3 font-semibold">抄录时间</th>
                          <th className="py-2 px-2.5 text-right font-semibold">含水量 (mg/Nm³)</th>
                          <th className="py-2 px-2.5 text-right font-semibold">温度 (℃)</th>
                          <th className="py-2 px-2.5 text-right font-semibold font-mono">0.1&lt;d≤0.5</th>
                          <th className="py-2 px-2.5 text-right font-semibold font-mono">0.5&lt;d≤1.0</th>
                          <th className="py-2 px-2.5 text-right font-semibold font-mono">1.0&lt;d≤5.0</th>
                          <th className="py-2 px-2.5 font-semibold">抄录人</th>
                          <th className="py-2 px-3 text-right font-semibold">判定</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#F2F2F7] font-mono tabular-nums">
                        {records.map((r) => (
                          <tr key={r.id} className="hover:bg-[#F8FAFC]">
                            <td className="py-2 px-3 text-[#1D1D1F] whitespace-nowrap">{r.testedAt}</td>
                            <td
                              className={`py-2 px-2.5 text-right font-semibold ${
                                r.moisturePass ? 'text-[#1D1D1F]' : 'text-[#D70015]'
                              }`}
                            >
                              {r.moistureMgM3.toFixed(1)}
                            </td>
                            <td className="py-2 px-2.5 text-right text-[#1D1D1F]">
                              {r.temperatureC.toFixed(1)}
                            </td>
                            <td className="py-2 px-2.5 text-right text-[#1D1D1F]">
                              {r.particle01to05.toLocaleString()}
                            </td>
                            <td className="py-2 px-2.5 text-right text-[#1D1D1F]">
                              {r.particle05to10.toLocaleString()}
                            </td>
                            <td className="py-2 px-2.5 text-right text-[#1D1D1F]">
                              {r.particle10to50.toLocaleString()}
                            </td>
                            <td className="py-2 px-2.5 font-sans text-[#6E6E73] whitespace-nowrap">
                              {r.inspector}
                            </td>
                            <td className="py-2 px-3 text-right font-sans font-semibold whitespace-nowrap">
                              <span className={r.overallPass ? 'text-[#15803D]' : 'text-[#D70015]'}>
                                {r.overallPass ? `${r.particleIsoClass} 合格` : '超标'}
                              </span>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              </>
            ) : (
              <div className="py-12 text-center text-[#6E6E73] text-[13px]">
                暂无氧舱压缩空气人工抄录记录，请点击右上角「+ 新增人工抄录」登记。
              </div>
            )}
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="flex-1 min-h-0 overflow-y-auto p-5 space-y-4">
            <div className="rounded-[12px] bg-[#F8FAFC] border border-[#E2E8F0] p-3.5 space-y-3">
              <div className="flex items-center justify-between text-[12px]">
                <span className="font-semibold text-[#1D1D1F]">一、含水量、气体温度、露点与油气抄录</span>
                <span className="text-[11px] font-mono text-[#6E6E73]">GB 50751 医用压缩空气基准</span>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div>
                  <label className="block text-[11.5px] font-medium text-[#1D1D1F] mb-1">
                    含水量 (mg/Nm³) <span className="text-[#86868B]">≤67</span>
                  </label>
                  <input
                    type="number"
                    step="0.1"
                    min="0"
                    required
                    value={moistureMg}
                    onChange={(e) => setMoistureMg(e.target.value)}
                    className="w-full h-9 px-2.5 text-[13px] font-mono tabular-nums bg-white border border-[#D1D5DB] rounded-[8px] text-[#1D1D1F] focus:outline-none focus:border-[#0071E3]"
                  />
                </div>
                <div>
                  <label className="block text-[11.5px] font-medium text-[#1D1D1F] mb-1">
                    气体温度 (℃) <span className="text-[#86868B]">5–40</span>
                  </label>
                  <input
                    type="number"
                    step="0.1"
                    required
                    value={temperatureC}
                    onChange={(e) => setTemperatureC(e.target.value)}
                    className="w-full h-9 px-2.5 text-[13px] font-mono tabular-nums bg-white border border-[#D1D5DB] rounded-[8px] text-[#1D1D1F] focus:outline-none focus:border-[#0071E3]"
                  />
                </div>
                <div>
                  <label className="block text-[11.5px] font-medium text-[#1D1D1F] mb-1">
                    常压露点 (℃) <span className="text-[#86868B]">≤-20</span>
                  </label>
                  <input
                    type="number"
                    step="0.1"
                    required
                    value={dewPointC}
                    onChange={(e) => setDewPointC(e.target.value)}
                    className="w-full h-9 px-2.5 text-[13px] font-mono tabular-nums bg-white border border-[#D1D5DB] rounded-[8px] text-[#1D1D1F] focus:outline-none focus:border-[#0071E3]"
                  />
                </div>
                <div>
                  <label className="block text-[11.5px] font-medium text-[#1D1D1F] mb-1">
                    油气含量 (mg/Nm³) <span className="text-[#86868B]">≤0.10</span>
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    required
                    value={oilVaporMg}
                    onChange={(e) => setOilVaporMg(e.target.value)}
                    className="w-full h-9 px-2.5 text-[13px] font-mono tabular-nums bg-white border border-[#D1D5DB] rounded-[8px] text-[#1D1D1F] focus:outline-none focus:border-[#0071E3]"
                  />
                </div>
              </div>

              <div className="pt-3 border-t border-[#E5E5EA] space-y-2">
                <div className="flex items-center justify-between text-[12px]">
                  <span className="font-semibold text-[#1D1D1F]">二、颗粒物三粒径通道抄录（个/m³）</span>
                  <span
                    className={`text-[11.5px] font-semibold ${
                      liveEval.particlePass ? 'text-[#15803D]' : 'text-[#D70015]'
                    }`}
                  >
                    ISO 8573-1 实时判定：{liveEval.particleIsoClass}
                  </span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label className="block text-[11.5px] font-medium font-mono text-[#1D1D1F] mb-1">
                      0.1&lt;d≤0.5 μm <span className="font-sans text-[#86868B]">2级≤40万</span>
                    </label>
                    <input
                      type="number"
                      step="1"
                      min="0"
                      required
                      value={p01to05}
                      onChange={(e) => setP01to05(e.target.value)}
                      className="w-full h-9 px-2.5 text-[13px] font-mono tabular-nums bg-white border border-[#D1D5DB] rounded-[8px] text-[#1D1D1F] focus:outline-none focus:border-[#0071E3]"
                    />
                  </div>
                  <div>
                    <label className="block text-[11.5px] font-medium font-mono text-[#1D1D1F] mb-1">
                      0.5&lt;d≤1.0 μm <span className="font-sans text-[#86868B]">2级≤6000</span>
                    </label>
                    <input
                      type="number"
                      step="1"
                      min="0"
                      required
                      value={p05to10}
                      onChange={(e) => setP05to10(e.target.value)}
                      className="w-full h-9 px-2.5 text-[13px] font-mono tabular-nums bg-white border border-[#D1D5DB] rounded-[8px] text-[#1D1D1F] focus:outline-none focus:border-[#0071E3]"
                    />
                  </div>
                  <div>
                    <label className="block text-[11.5px] font-medium font-mono text-[#1D1D1F] mb-1">
                      1.0&lt;d≤5.0 μm <span className="font-sans text-[#86868B]">2级≤100</span>
                    </label>
                    <input
                      type="number"
                      step="1"
                      min="0"
                      required
                      value={p10to50}
                      onChange={(e) => setP10to50(e.target.value)}
                      className="w-full h-9 px-2.5 text-[13px] font-mono tabular-nums bg-white border border-[#D1D5DB] rounded-[8px] text-[#1D1D1F] focus:outline-none focus:border-[#0071E3]"
                    />
                  </div>
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-[11.5px] font-medium text-[#1D1D1F] mb-1">检测抄录时间</label>
                <input
                  type="text"
                  required
                  value={testedAt}
                  onChange={(e) => setTestedAt(e.target.value)}
                  className="w-full h-9 px-2.5 text-[12px] font-mono bg-white border border-[#D1D5DB] rounded-[8px] text-[#1D1D1F]"
                />
              </div>
              <div>
                <label className="block text-[11.5px] font-medium text-[#1D1D1F] mb-1">检测仪器型号</label>
                <input
                  type="text"
                  value={instrumentName}
                  onChange={(e) => setInstrumentName(e.target.value)}
                  className="w-full h-9 px-2.5 text-[12px] bg-white border border-[#D1D5DB] rounded-[8px] text-[#1D1D1F]"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block text-[11.5px] font-medium text-[#1D1D1F] mb-1">检测采样点</label>
                <input
                  type="text"
                  value={samplePoint}
                  onChange={(e) => setSamplePoint(e.target.value)}
                  className="w-full h-9 px-2.5 text-[12px] bg-white border border-[#D1D5DB] rounded-[8px] text-[#1D1D1F]"
                />
              </div>
              <div>
                <label className="block text-[11.5px] font-medium text-[#1D1D1F] mb-1">抄录人</label>
                <input
                  type="text"
                  required
                  value={inspector}
                  onChange={(e) => setInspector(e.target.value)}
                  className="w-full h-9 px-2.5 text-[12px] bg-white border border-[#D1D5DB] rounded-[8px] text-[#1D1D1F]"
                />
              </div>
              <div>
                <label className="block text-[11.5px] font-medium text-[#1D1D1F] mb-1">复核人</label>
                <input
                  type="text"
                  required
                  value={reviewer}
                  onChange={(e) => setReviewer(e.target.value)}
                  className="w-full h-9 px-2.5 text-[12px] bg-white border border-[#D1D5DB] rounded-[8px] text-[#1D1D1F]"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block text-[11.5px] font-medium text-[#1D1D1F] mb-1">备注说明</label>
                <input
                  type="text"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="可选：记录冷干机状态、过滤器压差或排污复测情况"
                  className="w-full h-9 px-2.5 text-[12px] bg-white border border-[#D1D5DB] rounded-[8px] text-[#1D1D1F]"
                />
              </div>
            </div>

            {feedback && (
              <div className="text-[12px] text-[#D70015] font-medium">{feedback}</div>
            )}

            <div className="pt-3 border-t border-[#E5E5EA] flex items-center justify-between gap-3">
              <span
                className={`text-[12px] font-semibold ${
                  liveEval.overallPass ? 'text-[#15803D]' : 'text-[#D70015]'
                }`}
              >
                综合判定：{liveEval.overallPass ? `全项达标（${liveEval.particleIsoClass}）` : '指标超标（大屏将同步告警）'}
              </span>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => setMode('history')}
                  className="px-4 py-1.5 text-[12px] font-medium text-[#6E6E73] border border-[#D1D5DB] rounded-[8px] hover:bg-[#F5F5F7] cursor-pointer"
                >
                  返回查看
                </button>
                <button
                  type="submit"
                  className="px-4 py-1.5 text-[12px] font-semibold text-white bg-[#0071E3] hover:bg-[#0062C4] rounded-[8px] cursor-pointer"
                >
                  保存抄录并同步大屏
                </button>
              </div>
            </div>
          </form>
        )}
      </div>
    </div>
  );

  return typeof document !== 'undefined' ? createPortal(modalNode, document.body) : null;
};

// ==================== MAIN MEDICAL GAS MONITOR PANEL ====================

export const MedicalGasMonitorPanel: React.FC<MedicalGasMonitorPanelProps> = ({
  equipmentList,
  overdueAccessories,
  accessoryTotal,
  hasGasFault,
  embedded = false,
}) => {
  const [pulseStep, setPulseStep] = useState(0);
  const [airQualityRecords, setAirQualityRecords] = useState<AirQualityManualTestRecord[]>(() =>
    loadAirQualityTests()
  );
  const [airModalMode, setAirModalMode] = useState<'history' | 'record' | null>(null);

  const sortedAirRecords = useMemo(
    () => [...airQualityRecords].sort((a, b) => b.testedAt.localeCompare(a.testedAt)),
    [airQualityRecords]
  );
  const latestAirQuality = sortedAirRecords[0] || null;

  useEffect(() => {
    const timer = window.setInterval(() => {
      setPulseStep((s) => (s + 1) % 360);
    }, 4000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    const refreshAirQuality = () => {
      setAirQualityRecords(loadAirQualityTests());
    };
    window.addEventListener(HYPERBARIC_CHAMBER_UPDATED_EVENT, refreshAirQuality);
    window.addEventListener('storage', refreshAirQuality);
    return () => {
      window.removeEventListener(HYPERBARIC_CHAMBER_UPDATED_EVENT, refreshAirQuality);
      window.removeEventListener('storage', refreshAirQuality);
    };
  }, []);

  const gasFaultSummary = useMemo(() => {
    const gasEqs = equipmentList.filter(
      (e) =>
        e.status === '故障待修' &&
        (e.department.includes('气体') ||
          e.name.includes('供氧') ||
          e.name.includes('液氧') ||
          e.name.includes('空气') ||
          e.name.includes('吸引') ||
          e.name.includes('负压'))
    );
    const hasO2Fault = gasEqs.some((e) => e.name.includes('氧'));
    const hasAirFault = gasEqs.some((e) => e.name.includes('空气'));
    const hasVacFault = gasEqs.some((e) => e.name.includes('吸引') || e.name.includes('负压'));
    return { hasO2Fault, hasAirFault, hasVacFault, count: gasEqs.length };
  }, [equipmentList]);

  const telemetry = useMemo(() => {
    const hour = new Date().getHours();
    const isDayPeak = hour >= 8 && hour <= 17;
    const peakFactor = isDayPeak ? 1 : 0.68;
    const wave1 = Math.sin(pulseStep * 0.45);
    const wave2 = Math.cos(pulseStep * 0.32);
    const wave3 = Math.sin(pulseStep * 0.27 + 1.1);

    // 1. 医用氧气瞬时流量 (m³/h)
    const o2FlowSet = isDayPeak ? 45.0 : 30.0;
    const o2Flow = Number((44.2 * peakFactor + wave1 * 2.4 + wave2 * 0.9).toFixed(1));
    const o2FlowDelta = Number((o2Flow - o2FlowSet).toFixed(1));
    const o2FlowPct = Math.max(12, Math.min(96, (o2Flow / 80) * 100));
    const o2FlowSetPct = Math.max(12, Math.min(96, (o2FlowSet / 80) * 100));

    // 2. 医用氧气压力 (MPa, GB50751 标准 0.38–0.50 MPa)
    const o2PressSet = 0.45;
    const o2Press = gasFaultSummary.hasO2Fault
      ? Number((0.35 + wave2 * 0.01).toFixed(2))
      : Number((0.44 + wave2 * 0.012).toFixed(2));
    const o2PressDelta = Number((o2Press - o2PressSet).toFixed(2));
    const o2PressPct = Math.max(8, Math.min(96, ((o2Press - 0.2) / 0.4) * 100));
    const o2PressSetPct = Math.max(8, Math.min(96, ((o2PressSet - 0.2) / 0.4) * 100));
    const o2Status: 'normal' | 'warning' | 'alarm' =
      o2Press < 0.38 || o2Press > 0.5 ? 'alarm' : Math.abs(o2PressDelta) > 0.04 ? 'warning' : 'normal';

    // 3. 医用压缩空气压力 (MPa, 标准 0.40–0.55 MPa)
    const airPressSet = 0.48;
    const airPress = gasFaultSummary.hasAirFault
      ? Number((0.37 + wave3 * 0.01).toFixed(2))
      : Number((0.47 + wave3 * 0.014).toFixed(2));
    const airPressDelta = Number((airPress - airPressSet).toFixed(2));
    const airPressPct = Math.max(8, Math.min(96, ((airPress - 0.2) / 0.45) * 100));
    const airPressSetPct = Math.max(8, Math.min(96, ((airPressSet - 0.2) / 0.45) * 100));
    const airStatus: 'normal' | 'warning' | 'alarm' =
      airPress < 0.4 || airPress > 0.55 ? 'alarm' : Math.abs(airPressDelta) > 0.05 ? 'warning' : 'normal';

    // 4. 中心吸引负压 (MPa, 标准 -0.040 ~ -0.070 MPa)
    const vacSetAbs = 0.055;
    const vacAbs = gasFaultSummary.hasVacFault
      ? Number((0.032 + Math.abs(wave1) * 0.003).toFixed(3))
      : Number((0.056 + wave1 * 0.0025).toFixed(3));
    const vacDelta = Number((-vacAbs - -vacSetAbs).toFixed(3));
    const vacPct = Math.max(10, Math.min(96, (vacAbs / 0.09) * 100));
    const vacSetPct = Math.max(10, Math.min(96, (vacSetAbs / 0.09) * 100));
    const vacStatus: 'normal' | 'warning' | 'alarm' =
      vacAbs < 0.04 || vacAbs > 0.075 ? 'alarm' : Math.abs(vacAbs - vacSetAbs) > 0.01 ? 'warning' : 'normal';

    const tankLevel = Number((76.8 - (pulseStep % 10) * 0.03).toFixed(1));

    const channels: GasChannelMetric[] = [
      {
        key: 'o2-flow',
        label: '氧气流量',
        valueText: o2Flow.toFixed(1),
        unit: 'm³/h',
        setpointText: `设 ${o2FlowSet.toFixed(1)}`,
        deltaText: formatSignedDelta(o2FlowDelta, 1),
        deltaWithinTolerance: Math.abs(o2FlowDelta) <= 8 && o2Flow <= 68,
        standardText: '≤70',
        fillPct: o2FlowPct,
        setpointPct: o2FlowSetPct,
        safeMinPct: 18,
        safeMaxPct: 86,
        status: o2Flow > 68 ? 'warning' : 'normal',
        statusText: o2Flow > 68 ? '高负荷' : '供量稳',
      },
      {
        key: 'o2-press',
        label: '氧气压力',
        valueText: o2Press.toFixed(2),
        unit: 'MPa',
        setpointText: `设 ${o2PressSet.toFixed(2)}`,
        deltaText: formatSignedDelta(o2PressDelta, 2),
        deltaWithinTolerance: o2Status === 'normal',
        standardText: '0.38–0.50',
        fillPct: o2PressPct,
        setpointPct: o2PressSetPct,
        safeMinPct: 45,
        safeMaxPct: 75,
        status: o2Status,
        statusText: o2Status === 'alarm' ? '压降告警' : o2Status === 'warning' ? '偏差关注' : '稳压',
      },
      {
        key: 'air-press',
        label: '空气压力',
        valueText: airPress.toFixed(2),
        unit: 'MPa',
        setpointText: `设 ${airPressSet.toFixed(2)}`,
        deltaText: formatSignedDelta(airPressDelta, 2),
        deltaWithinTolerance: airStatus === 'normal',
        standardText: '0.40–0.55',
        fillPct: airPressPct,
        setpointPct: airPressSetPct,
        safeMinPct: 44,
        safeMaxPct: 78,
        status: airStatus,
        statusText: airStatus === 'alarm' ? '气压异常' : airStatus === 'warning' ? '偏差关注' : '干燥稳',
      },
      {
        key: 'vac-press',
        label: '吸引压力',
        valueText: `-${vacAbs.toFixed(3)}`,
        unit: 'MPa',
        setpointText: `设 -${vacSetAbs.toFixed(3)}`,
        deltaText: formatSignedDelta(vacDelta, 3),
        deltaWithinTolerance: vacStatus === 'normal',
        standardText: '-0.04~-0.07',
        fillPct: vacPct,
        setpointPct: vacSetPct,
        safeMinPct: 44,
        safeMaxPct: 78,
        status: vacStatus,
        statusText: vacStatus === 'alarm' ? '负压不足' : vacStatus === 'warning' ? '波动关注' : '负压稳',
      },
    ];

    const airAlarmSummary = getAirQualityAlarmSummary(latestAirQuality);
    const airQualityAlarm = airAlarmSummary.level === 'alarm';
    const airQualityWarn = airAlarmSummary.level === 'warning';
    const anyAlarm = hasGasFault || airQualityAlarm || channels.some((c) => c.status === 'alarm');
    return { channels, tankLevel, anyAlarm, airQualityAlarm, airQualityWarn, airAlarmSummary };
  }, [pulseStep, gasFaultSummary, hasGasFault, latestAirQuality]);

  const airAlarm = telemetry.airAlarmSummary;
  const airTimeShort = latestAirQuality ? latestAirQuality.testedAt.slice(5, 16) : '待抄录';

  const valueLevelClass = (lvl: AirQualityAlertLevel, defaultClass = 'text-[#1D1D1F]') =>
    lvl === 'alarm' ? 'text-[#B91C1C]' : lvl === 'warning' ? 'text-[#B45309]' : defaultClass;

  const cellLevelClass = (lvl: AirQualityAlertLevel) =>
    lvl === 'alarm'
      ? 'bg-[#FEE2E2]/85 rounded-[5px]'
      : lvl === 'warning'
        ? 'bg-[#FEF3C7]/65 rounded-[5px]'
        : '';

  const content = (
    <>
      {/* Sub-header */}
      <div className="flex items-center justify-between gap-2 mb-1.5 shrink-0">
        <div className="flex items-center gap-1.5 min-w-0">
          {!embedded && (
            <div className="w-6 h-6 rounded-[7px] bg-[#ECFEFF] text-[#0891B2] flex items-center justify-center shrink-0">
              <GasTelemetryIcon className="w-3.5 h-3.5" />
            </div>
          )}
          <span
            className={`${
              embedded ? 'text-[12.5px]' : 'text-[14px]'
            } font-semibold text-[#1D1D1F] truncate`}
          >
            医用气体站四路管网
          </span>
          <span className="text-[10px] text-[#86868B] shrink-0">实测 vs 设定</span>
        </div>

        <div className="flex items-center gap-1.5 text-[10.5px] font-mono tabular-nums shrink-0">
          <span className="text-[#6E6E73]">
            液氧<strong className="text-[#0071E3] ml-0.5">{telemetry.tankLevel}%</strong>
          </span>
          <span className="text-[#D1D1D6]">·</span>
          <span className="text-[#6E6E73]">
            阀
            <strong className={overdueAccessories > 0 ? 'text-[#B45309] ml-0.5' : 'text-[#15803D] ml-0.5'}>
              {overdueAccessories > 0 ? `${overdueAccessories}待校` : `${accessoryTotal || 4}优`}
            </strong>
          </span>
          <span className="text-[#D1D1D6]">·</span>
          <span
            className={`font-sans font-semibold ${
              telemetry.anyAlarm
                ? 'text-[#D70015]'
                : telemetry.airQualityWarn
                  ? 'text-[#B45309]'
                  : 'text-[#15803D]'
            }`}
          >
            {telemetry.airQualityAlarm
              ? '空质报警'
              : telemetry.anyAlarm
                ? '管网告警'
                : telemetry.airQualityWarn
                  ? '空质警戒'
                  : '四路正常'}
          </span>
        </div>
      </div>

      {/* 2x2 Vital Gas Channels with Setpoint & Live Deviation Comparison */}
      <div className="grid grid-cols-2 gap-1.5">
        {telemetry.channels.map((ch) => {
          const isAlarm = ch.status === 'alarm';
          const isWarn = ch.status === 'warning';
          const valueColor = isAlarm
            ? 'text-[#D70015]'
            : isWarn
              ? 'text-[#B45309]'
              : 'text-[#1D1D1F]';
          const barGradient = isAlarm
            ? 'linear-gradient(90deg, #FF9500 0%, #FF3B30 100%)'
            : isWarn
              ? 'linear-gradient(90deg, #34C759 0%, #FF9500 100%)'
              : ch.key === 'o2-flow'
                ? 'linear-gradient(90deg, #0071E3 0%, #38BDF8 100%)'
                : 'linear-gradient(90deg, #16A34A 0%, #34C759 100%)';

          return (
            <div
              key={ch.key}
              className={`rounded-[9px] border px-2.5 py-1.5 flex flex-col justify-between gap-1 ${
                isAlarm
                  ? 'bg-[#FEF2F2] border-[#FECACA]'
                  : isWarn
                    ? 'bg-[#FFFBEB] border-[#FDE68A]'
                    : 'bg-[#F5F5F7]/75 border-[#E5E5EA]'
              }`}
            >
              {/* Row 1: Channel Name + Status */}
              <div className="flex items-center justify-between gap-1">
                <span className="text-[11px] font-semibold text-[#1D1D1F] truncate">
                  {ch.label}
                </span>
                <span
                  className={`text-[9.5px] font-semibold shrink-0 ${
                    isAlarm ? 'text-[#D70015]' : isWarn ? 'text-[#B45309]' : 'text-[#15803D]'
                  }`}
                >
                  {ch.statusText}
                </span>
              </div>

              {/* Row 2: Live Measured Value + Setpoint & Delta Comparison */}
              <div className="flex items-baseline justify-between gap-1 font-mono tabular-nums">
                <div className="flex items-baseline gap-0.5 min-w-0">
                  <span
                    className={`text-[17.5px] xl:text-[18.5px] font-semibold tracking-[-0.02em] leading-none ${valueColor}`}
                  >
                    {ch.valueText}
                  </span>
                  <span className="text-[9.5px] text-[#6E6E73] font-medium">{ch.unit}</span>
                </div>
                <div className="flex items-center gap-1 shrink-0 text-[9.5px]">
                  <span className="text-[#6E6E73]">{ch.setpointText}</span>
                  <span
                    className={`px-1 py-0.2 rounded-[4px] font-semibold leading-tight ${
                      isAlarm
                        ? 'bg-[#FEE2E2] text-[#D70015]'
                        : !ch.deltaWithinTolerance
                          ? 'bg-[#FEF3C7] text-[#B45309]'
                          : 'bg-[#DCFCE7] text-[#15803D]'
                    }`}
                  >
                    {ch.deltaText}
                  </span>
                </div>
              </div>

              {/* Row 3: Visual Comparison Bar with Safe Zone + Vertical Setpoint Tick Marker */}
              <div className="relative h-[5px] w-full rounded-full bg-[#E5E5EA] overflow-visible">
                <div
                  className="absolute top-0 bottom-0 bg-[#34C759]/20 rounded-full"
                  style={{
                    left: `${ch.safeMinPct}%`,
                    width: `${ch.safeMaxPct - ch.safeMinPct}%`,
                  }}
                />
                <div
                  className="h-full rounded-full transition-all duration-700"
                  style={{
                    width: `${ch.fillPct}%`,
                    background: barGradient,
                  }}
                />
                <div
                  className="absolute -top-[1.5px] -bottom-[1.5px] w-[2px] rounded-full bg-[#1D1D1F]/75"
                  style={{ left: `calc(${ch.setpointPct}% - 1px)` }}
                  title={`目标设定值：${ch.setpointText}`}
                />
              </div>
            </div>
          );
        })}
      </div>

      {/* Hyperbaric Chamber Compressed Air Quality — Latest Manual Instrument Transcription */}
      <button
        type="button"
        onClick={() => setAirModalMode('history')}
        className={`mt-1.5 w-full text-left rounded-[10px] px-2.5 py-1.5 transition-colors cursor-pointer group ${
          airAlarm.level === 'alarm'
            ? 'bg-[#FEF2F2] border-[1.5px] border-[#DC2626] shadow-[0_0_0_2px_rgba(220,38,38,0.12)] hover:bg-[#FEE2E2]/65'
            : airAlarm.level === 'warning'
              ? 'bg-[#FFFBEB] border border-[#F59E0B] hover:bg-[#FEF3C7]/60'
              : 'bg-[#F8FAFC] border border-[#E2E8F0] hover:border-[#0071E3]/45 hover:bg-[#F0F7FF]/45'
        }`}
        title="点击查看氧舱压缩空气历史抄录台账或直接录入最新仪器抄录数据"
      >
        {/* Top Metadata Line (Clean unboxed typography) */}
        <div
          className={`flex items-center justify-between gap-2 pb-1 border-b ${
            airAlarm.level === 'alarm'
              ? 'border-[#FECACA]'
              : airAlarm.level === 'warning'
                ? 'border-[#FDE68A]'
                : 'border-[#E5E5EA]/85'
          }`}
        >
          <div className="flex items-center gap-1.5 min-w-0">
            <span
              className={`text-[11px] font-semibold truncate ${
                airAlarm.level === 'alarm'
                  ? 'text-[#B91C1C]'
                  : airAlarm.level === 'warning'
                    ? 'text-[#92400E]'
                    : 'text-[#1D1D1F]'
              }`}
            >
              氧舱压缩空气 · 最近抄录
            </span>
            <span className="text-[#CBD5E1]" aria-hidden="true">·</span>
            <span className="text-[10px] font-mono tabular-nums text-[#6E6E73] shrink-0">
              {airTimeShort}
            </span>
            {latestAirQuality && (
              <>
                <span className="text-[#CBD5E1] hidden sm:inline" aria-hidden="true">·</span>
                <span className="text-[10px] text-[#6E6E73] truncate hidden sm:inline">
                  {latestAirQuality.inspector}
                </span>
              </>
            )}
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <span
              className={`text-[10px] font-semibold ${
                !latestAirQuality
                  ? 'text-[#6E6E73]'
                  : airAlarm.level === 'alarm'
                    ? 'text-[#DC2626]'
                    : airAlarm.level === 'warning'
                      ? 'text-[#B45309]'
                      : 'text-[#15803D]'
              }`}
            >
              {!latestAirQuality
                ? '待人工抄录'
                : airAlarm.level === 'alarm'
                  ? '超标报警'
                  : airAlarm.level === 'warning'
                    ? `${latestAirQuality.particleIsoClass} · 临近警戒`
                    : `${latestAirQuality.particleIsoClass} · 达标`}
            </span>
            <span className="text-[10px] text-[#0071E3] opacity-75 group-hover:opacity-100 inline-flex items-center gap-0.5 font-medium">
              <ClipboardEdit className="w-3 h-3" />
              <span>抄录</span>
            </span>
          </div>
        </div>

        {/* Row 1: 含水量 (mg/Nm³) · 温度 (℃) · 油气 (mg/Nm³) */}
        <div className="grid grid-cols-3 divide-x divide-[#E5E5EA]/80 py-1 font-mono tabular-nums">
          <div className={`pr-1.5 pl-1 py-0.5 min-w-0 ${cellLevelClass(airAlarm.moistureLevel)}`}>
            <div className="flex items-center justify-between gap-1 text-[9.5px] font-sans text-[#6E6E73]">
              <span className="truncate">含水量</span>
              <span className="font-mono text-[#86868B] shrink-0">≤67</span>
            </div>
            <div className="flex items-baseline gap-0.5 mt-0.5">
              <span
                className={`text-[14px] font-semibold leading-none ${valueLevelClass(airAlarm.moistureLevel)}`}
              >
                {latestAirQuality ? latestAirQuality.moistureMgM3.toFixed(1) : '--'}
              </span>
              <span className="text-[9px] text-[#6E6E73]">mg/Nm³</span>
            </div>
          </div>

          <div className={`px-1.5 py-0.5 min-w-0 ${cellLevelClass(airAlarm.tempLevel)}`}>
            <div className="flex items-center justify-between gap-1 text-[9.5px] font-sans text-[#6E6E73]">
              <span className="truncate">温度</span>
              <span
                className={`font-mono shrink-0 ${
                  latestAirQuality && latestAirQuality.dewPointC > AIR_QUALITY_STANDARDS.maxDewPointC
                    ? 'text-[#B91C1C] font-semibold'
                    : 'text-[#86868B]'
                }`}
              >
                露{latestAirQuality ? `${latestAirQuality.dewPointC.toFixed(0)}℃` : '--'}
              </span>
            </div>
            <div className="flex items-baseline gap-0.5 mt-0.5">
              <span
                className={`text-[14px] font-semibold leading-none ${valueLevelClass(airAlarm.tempLevel)}`}
              >
                {latestAirQuality ? latestAirQuality.temperatureC.toFixed(1) : '--'}
              </span>
              <span className="text-[9px] text-[#6E6E73]">℃</span>
            </div>
          </div>

          <div className={`pl-1.5 pr-1 py-0.5 min-w-0 ${cellLevelClass(airAlarm.oilLevel)}`}>
            <div className="flex items-center justify-between gap-1 text-[9.5px] font-sans text-[#6E6E73]">
              <span className="truncate">油气</span>
              <span className="font-mono text-[#86868B] shrink-0">≤0.10</span>
            </div>
            <div className="flex items-baseline gap-0.5 mt-0.5">
              <span
                className={`text-[14px] font-semibold leading-none ${valueLevelClass(airAlarm.oilLevel)}`}
              >
                {latestAirQuality ? latestAirQuality.oilVaporMgM3.toFixed(2) : '--'}
              </span>
              <span className="text-[9px] text-[#6E6E73]">mg/Nm³</span>
            </div>
          </div>
        </div>

        {/* Row 2: 颗粒物 3粒径实测 (0.1<d≤0.5 · 0.5<d≤1.0 · 1.0<d≤5.0) */}
        <div
          className={`pt-1 border-t ${
            airAlarm.level === 'alarm'
              ? 'border-[#FECACA]'
              : airAlarm.level === 'warning'
                ? 'border-[#FDE68A]'
                : 'border-[#E5E5EA]/85'
          }`}
        >
          <div className="grid grid-cols-3 divide-x divide-[#E5E5EA]/80 font-mono tabular-nums">
            <div className={`pr-1.5 pl-1 py-0.5 min-w-0 ${cellLevelClass(airAlarm.p01Level)}`}>
              <div className="text-[9px] text-[#6E6E73] leading-tight truncate">
                颗粒物 0.1&lt;d≤0.5
              </div>
              <div className="flex items-baseline gap-0.5 mt-0.5">
                <span
                  className={`text-[12.5px] font-semibold leading-none ${valueLevelClass(airAlarm.p01Level, 'text-[#0F172A]')}`}
                >
                  {latestAirQuality ? latestAirQuality.particle01to05.toLocaleString() : '--'}
                </span>
                <span className="text-[8.5px] text-[#86868B]">个/m³</span>
              </div>
            </div>

            <div className={`px-1.5 py-0.5 min-w-0 ${cellLevelClass(airAlarm.p05Level)}`}>
              <div className="text-[9px] text-[#6E6E73] leading-tight truncate">
                0.5&lt;d≤1.0
              </div>
              <div className="flex items-baseline gap-0.5 mt-0.5">
                <span
                  className={`text-[12.5px] font-semibold leading-none ${valueLevelClass(airAlarm.p05Level, 'text-[#0F172A]')}`}
                >
                  {latestAirQuality ? latestAirQuality.particle05to10.toLocaleString() : '--'}
                </span>
                <span className="text-[8.5px] text-[#86868B]">个/m³</span>
              </div>
            </div>

            <div className={`pl-1.5 pr-1 py-0.5 min-w-0 ${cellLevelClass(airAlarm.p10Level)}`}>
              <div className="text-[9px] text-[#6E6E73] leading-tight truncate">
                1.0&lt;d≤5.0
              </div>
              <div className="flex items-baseline gap-0.5 mt-0.5">
                <span
                  className={`text-[12.5px] font-semibold leading-none ${valueLevelClass(airAlarm.p10Level, 'text-[#0F172A]')}`}
                >
                  {latestAirQuality ? latestAirQuality.particle10to50.toLocaleString() : '--'}
                </span>
                <span className="text-[8.5px] text-[#86868B]">个/m³</span>
              </div>
            </div>
          </div>
        </div>

        {/* Explicit Alarm/Warning Detail Line when breached or approaching limit */}
        {airAlarm.level === 'alarm' && airAlarm.exceededItems.length > 0 && (
          <div className="mt-1 pt-1 border-t border-[#FECACA] text-[9.5px] font-semibold text-[#B91C1C] truncate">
            超标项：{airAlarm.exceededItems.join(' · ')}
          </div>
        )}
        {airAlarm.level === 'warning' && airAlarm.warningItems.length > 0 && (
          <div className="mt-1 pt-1 border-t border-[#FDE68A] text-[9.5px] font-medium text-[#B45309] truncate">
            警戒提示：{airAlarm.warningItems.join(' · ')}
          </div>
        )}
      </button>

      {airModalMode && (
        <HyperbaricAirQualityModal
          records={sortedAirRecords}
          initialMode={airModalMode}
          onSaved={(updated) => setAirQualityRecords(updated)}
          onClose={() => setAirModalMode(null)}
        />
      )}
    </>
  );

  if (embedded) {
    return <div className="shrink-0 flex flex-col">{content}</div>;
  }

  return (
    <div className="bg-white border border-[#E2E8F0] rounded-[16px] px-3.5 py-2.5 shrink-0 flex flex-col justify-between overflow-hidden">
      {content}
    </div>
  );
};

export default MedicalGasMonitorPanel;
