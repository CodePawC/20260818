import React, { useEffect, useState } from 'react';
import {
  X,
  Wrench,
  AlertOctagon,
  CheckCircle2,
  ClipboardCheck,
  AlertTriangle
} from 'lucide-react';
import { MedicalEquipment, LaminarTopologyRoom } from '../types';
import { getLaminarUnitRole, getLaminarUnitRoleLabel } from '../utils/laminarFilterUtils';

export type UnitEventMode = 'fault' | 'pm' | 'restore';

interface LaminarUnitEventModalProps {
  isOpen: boolean;
  onClose: () => void;
  unit: MedicalEquipment | null;
  mode: UnitEventMode;
  affectedRooms: LaminarTopologyRoom[];
  onCompleted: (updatedUnit: MedicalEquipment, message: string) => void;
}

export const LaminarUnitEventModal: React.FC<LaminarUnitEventModalProps> = ({
  isOpen,
  onClose,
  unit,
  mode,
  affectedRooms,
  onCompleted
}) => {
  const [description, setDescription] = useState<string>('');
  const [engineerName, setEngineerName] = useState<string>('张工 (洁净净化专管)');
  const [engineerPhone, setEngineerPhone] = useState<string>('13863372208');
  const [partsReplaced, setPartsReplaced] = useState<string>('');
  const [costYuan, setCostYuan] = useState<string>('0');
  const [faultDate, setFaultDate] = useState<string>(() => new Date().toISOString().split('T')[0]);
  const [restoreToNormal, setRestoreToNormal] = useState<boolean>(true);
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string>('');

  useEffect(() => {
    if (!isOpen || !unit) return;
    setErrorMsg('');
    setFaultDate(new Date().toISOString().split('T')[0]);
    setCostYuan('0');
    setRestoreToNormal(mode === 'restore' || unit.status !== '正常运行');

    if (mode === 'fault') {
      setDescription('');
      setPartsReplaced('');
    } else if (mode === 'pm') {
      setDescription('例行风柜内壁清洁消毒、皮带张紧度复核、压差传感器零点校准及加湿水盘排水疏通。');
      setPartsReplaced('日常保养耗材');
    } else {
      setDescription('已完成机组故障部件检修并试机运行30分钟，风量与静压稳定达标，解除联动停机预警。');
      setPartsReplaced('');
    }
  }, [isOpen, unit?.id, mode]);

  if (!isOpen || !unit) return null;

  const roleLabel = getLaminarUnitRoleLabel(getLaminarUnitRole(unit));
  const roomNamesStr = affectedRooms.map(r => r.roomName).join('、');

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!description.trim()) {
      setErrorMsg(mode === 'fault' ? '请填写故障现象描述' : '请填写保养/修复作业内容');
      return;
    }

    setIsSubmitting(true);
    setErrorMsg('');
    try {
      const isFault = mode === 'fault';
      const isRestore = mode === 'restore';
      const shouldUpdateStatus =
        isFault || isRestore || (mode === 'pm' && unit.status !== '正常运行' && restoreToNormal);
      const nextStatus = isFault ? '故障待修' : '正常运行';

      const res = await fetch(`/api/equipment/${encodeURIComponent(unit.id)}/repair`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          repairType: isFault
            ? '紧急故障维修'
            : isRestore
              ? '故障修复恢复'
              : '定期预防性保养',
          faultDate,
          faultDescription: description.trim(),
          technician: engineerName.trim() || '张工',
          reporterName: engineerName.trim() || '张工',
          reporterPhone: engineerPhone.trim(),
          partsReplaced: partsReplaced.trim() || '无',
          cost: Number(costYuan) || 0,
          resolution: isFault
            ? `已登记机组故障并进入处置闭环，${affectedRooms.length > 0 ? `受影响手术室：${roomNamesStr}` : '待排查修复'}`
            : description.trim(),
          status: isFault ? '处理中' : '已完成',
          priority: isFault ? 'P1_CRITICAL' : 'P3_NORMAL',
          updateEquipmentStatus: shouldUpdateStatus,
          newEquipmentStatus: nextStatus
        })
      });

      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json.error || '提交失败');
      }

      const impactSummary =
        affectedRooms.length > 0
          ? `，已同步联动 ${affectedRooms.length} 间手术室（${affectedRooms.map(r => r.shortLabel || r.roomName).join('、')}）`
          : '';

      const msg = isFault
        ? `已在「${unit.name}」登记故障并置为故障待修${impactSummary}`
        : isRestore
          ? `已完成「${unit.name}」故障修复并恢复正常运行${impactSummary}`
          : `已在「${unit.name}」归档预防性保养记录${impactSummary}`;

      onCompleted(json.data, msg);
      onClose();
    } catch (err: any) {
      setErrorMsg(err?.message || '网络异常，提交失败');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-[2px] flex items-center justify-center p-3">
      <div className="bg-white border border-slate-200 rounded-xl shadow-2xl w-full max-w-lg overflow-hidden">
        {/* Header */}
        <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between bg-slate-50/70">
          <div className="flex items-center gap-2.5 min-w-0">
            {mode === 'fault' ? (
              <AlertOctagon className="w-5 h-5 text-red-600 shrink-0" />
            ) : mode === 'restore' ? (
              <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0" />
            ) : (
              <ClipboardCheck className="w-5 h-5 text-cyan-700 shrink-0" />
            )}
            <div className="min-w-0">
              <h3 className="text-sm font-bold text-slate-900 truncate">
                {mode === 'fault'
                  ? '登记物理机组故障（联动手术室红警）'
                  : mode === 'restore'
                    ? '确认故障排除并恢复供风保障'
                    : '记录机组预防性保养 / 巡检履历'}
              </h3>
              <p className="text-[11px] text-slate-500 font-mono truncate mt-0.5">
                {roleLabel} · {unit.id} · {unit.name}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="p-1.5 text-slate-400 hover:text-slate-700 hover:bg-slate-200/70 rounded-lg cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-4">
          {/* Impact Scope Notice */}
          <div
            className={`px-3.5 py-2.5 rounded-lg border text-xs ${
              mode === 'fault'
                ? 'bg-red-50/70 border-red-200 text-red-800'
                : 'bg-slate-50 border-slate-200 text-slate-700'
            }`}
          >
            <div className="font-semibold">
              {affectedRooms.length > 0
                ? `联动影响范围：${affectedRooms.length} 间手术室`
                : '当前机组暂未绑定下游手术室'}
            </div>
            {affectedRooms.length > 0 && (
              <div className="mt-1 text-[11px] opacity-90">
                {roomNamesStr}
              </div>
            )}
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              {mode === 'fault' ? '故障现象与报警详情' : mode === 'restore' ? '维修排除方案与验收结论' : '维保作业内容与巡检实测'}
            </label>
            <textarea
              rows={3}
              value={description}
              onChange={e => setDescription(e.target.value)}
              placeholder={
                mode === 'fault'
                  ? '例如：风机变频器报过流代码 E-04 停机，风压压差归零'
                  : '请输入详细作业内容、更换配件或风速温湿度核验结果...'
              }
              className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-slate-400"
              required
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">作业日期</label>
              <input
                type="date"
                value={faultDate}
                onChange={e => setFaultDate(e.target.value)}
                className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded-lg font-mono tabular-nums"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">责任工程师</label>
              <input
                type="text"
                value={engineerName}
                onChange={e => setEngineerName(e.target.value)}
                className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded-lg"
                required
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">联系电话</label>
              <input
                type="text"
                value={engineerPhone}
                onChange={e => setEngineerPhone(e.target.value)}
                className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded-lg font-mono tabular-nums"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">更换配件 / 耗材清单</label>
              <input
                type="text"
                value={partsReplaced}
                onChange={e => setPartsReplaced(e.target.value)}
                placeholder="例如：传动皮带、压差开关"
                className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">维护支出费用 (元)</label>
              <input
                type="number"
                min={0}
                value={costYuan}
                onChange={e => setCostYuan(e.target.value)}
                className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded-lg font-mono tabular-nums"
              />
            </div>
          </div>

          {mode === 'pm' && unit.status !== '正常运行' && (
            <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={restoreToNormal}
                onChange={e => setRestoreToNormal(e.target.checked)}
                className="rounded border-slate-300 text-emerald-600"
              />
              <span>保养完成后同步将机组状态恢复为「正常运行」</span>
            </label>
          )}

          {errorMsg && (
            <div className="px-3 py-2 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700 flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              <span>{errorMsg}</span>
            </div>
          )}

          <div className="pt-2 border-t border-slate-100 flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold cursor-pointer"
            >
              取消
            </button>
            <button
              type="submit"
              disabled={isSubmitting}
              className={`px-4 py-2 rounded-lg text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer disabled:opacity-50 ${
                mode === 'fault'
                  ? 'bg-red-600 hover:bg-red-700'
                  : mode === 'restore'
                    ? 'bg-emerald-700 hover:bg-emerald-800'
                    : 'bg-slate-900 hover:bg-slate-800'
              }`}
            >
              <Wrench className="w-3.5 h-3.5" />
              <span>
                {isSubmitting
                  ? '正在写入台账...'
                  : mode === 'fault'
                    ? '确认登记故障并同步手术室'
                    : mode === 'restore'
                      ? '确认修复恢复运行'
                      : '保存维保记录'}
              </span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
