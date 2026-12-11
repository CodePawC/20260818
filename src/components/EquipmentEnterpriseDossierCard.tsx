import React, { useEffect, useState } from 'react';
import {
  ShieldCheck,
  Award,
  ArrowRightLeft,
  ClipboardCheck,
  TrendingUp,
  RefreshCw
} from 'lucide-react';
import type {
  AssetChangeOrder,
  AssetChangeType,
  LargeDeviceAllocationPermit,
  MaintenanceCoverageType,
  MaintenanceServiceContract,
  PmExecutionOrder,
  RoiMonthlyRevenueRecord
} from '../types/enterpriseExtensionTypes';

interface EquipmentDossierPayload {
  equipmentId: string;
  activeContracts: MaintenanceServiceContract[];
  allContractsCount: number;
  allocationPermit: LargeDeviceAllocationPermit | null;
  changeOrders: AssetChangeOrder[];
  pmOrders: PmExecutionOrder[];
  latestRoi: RoiMonthlyRevenueRecord | null;
  roiMonthsCount: number;
}

const COVERAGE_LABELS: Record<MaintenanceCoverageType, string> = {
  full_warranty: '全保（含人工及常规备件）',
  tube_included: '顶级全保（含球管/探头等大件）',
  tech_support: '技术保（人工+PM保养）',
  labor_only: '人工保（现场人工及巡检）'
};

const CHANGE_TYPE_LABELS: Record<AssetChangeType, string> = {
  department_transfer: '跨科永久调拨',
  value_upgrade: '升级增资调值',
  seal_unseal: '闲置封存/启封',
  ownership_change: '资产产权变更'
};

export const EquipmentEnterpriseDossierCard: React.FC<{ equipmentId: string }> = ({
  equipmentId
}) => {
  const [data, setData] = useState<EquipmentDossierPayload | null>(null);
  const [loading, setLoading] = useState<boolean>(true);

  useEffect(() => {
    if (!equipmentId) return;
    let cancelled = false;
    setLoading(true);
    fetch(`/api/enterprise/equipment-dossier/${encodeURIComponent(equipmentId)}`)
      .then(r => (r.ok ? r.json() : null))
      .then(json => {
        if (!cancelled && json?.success && json.data) {
          setData(json.data);
        }
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [equipmentId]);

  if (loading && !data) {
    return (
      <div className="bg-white border border-slate-200 rounded-xl p-4 text-xs text-slate-400 flex items-center gap-2">
        <RefreshCw className="w-3.5 h-3.5 animate-spin text-slate-400" />
        <span>正在聚合单机维保合同、配置许可证、资产变动单、PM 质控及月度效益实绩...</span>
      </div>
    );
  }

  if (!data) return null;

  const topContract = data.activeContracts[0] || null;
  const latestChange = data.changeOrders[0] || null;
  const latestPm = data.pmOrders[0] || null;
  const permit = data.allocationPermit;
  const roi = data.latestRoi;

  return (
    <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
      <div className="px-4 py-2.5 bg-slate-50 border-b border-slate-200 flex items-center justify-between gap-2">
        <div className="text-xs font-bold text-slate-800">
          全周期进阶联动档案（维保合同 / 配置证 / 变动单 / PM 质控 / HIS 实绩）
        </div>
        <span className="text-[11px] text-slate-500 font-mono tabular-nums">
          实时联动聚合 · ID {equipmentId}
        </span>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 divide-y sm:divide-y-0 sm:divide-x divide-slate-100 text-xs">
        {/* 1. 在保维保服务合同 */}
        <div className="p-3 space-y-1">
          <div className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-500">
            <ShieldCheck className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
            <span>在保维保合同</span>
          </div>
          {topContract ? (
            <>
              <div className="font-semibold text-emerald-700 truncate" title={topContract.vendorName}>
                {topContract.vendorName}
              </div>
              <div className="text-[11px] text-slate-600 font-mono truncate">
                {topContract.contractNo}
              </div>
              <div className="text-[11px] text-slate-500">
                {COVERAGE_LABELS[topContract.coverageType]} · 至 {topContract.endDate}
              </div>
            </>
          ) : (
            <div className="text-[11px] text-slate-400 pt-1">
              当前无生效维保服务合同（历史 {data.allContractsCount} 份）
            </div>
          )}
        </div>

        {/* 2. 甲/乙类大型设备配置许可证 */}
        <div className="p-3 space-y-1">
          <div className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-500">
            <Award className="w-3.5 h-3.5 text-blue-600 shrink-0" />
            <span>大型设备配置证</span>
          </div>
          {permit ? (
            <>
              <div className="font-semibold text-slate-900">
                {permit.permitLevel === 'class_a' ? '甲类配置证' : '乙类配置证'} ·{' '}
                <span
                  className={
                    permit.status === 'expired'
                      ? 'text-rose-600'
                      : permit.status === 'expiring_soon'
                        ? 'text-amber-700'
                        : 'text-emerald-700'
                  }
                >
                  {permit.status === 'expired'
                    ? '已超期'
                    : permit.status === 'expiring_soon'
                      ? '临期'
                      : '有效'}
                </span>
              </div>
              <div className="text-[11px] font-mono text-slate-600 truncate" title={permit.permitNo}>
                {permit.permitNo}
              </div>
              <div className="text-[11px] text-slate-500 font-mono">
                有效期至 {permit.validUntil}
              </div>
            </>
          ) : (
            <div className="text-[11px] text-slate-400 pt-1">
              未关联甲/乙类大型医用设备配置许可证
            </div>
          )}
        </div>

        {/* 3. 正式固定资产变动单 */}
        <div className="p-3 space-y-1">
          <div className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-500">
            <ArrowRightLeft className="w-3.5 h-3.5 text-indigo-600 shrink-0" />
            <span>资产变动单 ({data.changeOrders.length})</span>
          </div>
          {latestChange ? (
            <>
              <div className="font-semibold text-slate-900 truncate">
                {CHANGE_TYPE_LABELS[latestChange.changeType]}
              </div>
              <div className="text-[11px] font-mono text-slate-600 truncate">
                {latestChange.orderNo} ·{' '}
                {latestChange.status === 'approved'
                  ? '已执行'
                  : latestChange.status === 'rejected'
                    ? '已驳回'
                    : '待审批'}
              </div>
              <div className="text-[11px] text-slate-500 truncate" title={latestChange.reason}>
                {latestChange.reason}
              </div>
            </>
          ) : (
            <div className="text-[11px] text-slate-400 pt-1">暂无调拨/增资/封存变动单记录</div>
          )}
        </div>

        {/* 4. 标准 PM 预防性维护 */}
        <div className="p-3 space-y-1">
          <div className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-500">
            <ClipboardCheck className="w-3.5 h-3.5 text-teal-600 shrink-0" />
            <span>标准 PM 质控 ({data.pmOrders.length})</span>
          </div>
          {latestPm ? (
            <>
              <div className="font-semibold text-slate-900">
                {latestPm.status === 'pending'
                  ? '待执行 PM'
                  : latestPm.conclusion === 'fail_to_repair'
                    ? '异常已转修'
                    : latestPm.conclusion === 'pass_with_watch'
                      ? '观察放行'
                      : 'PM 质控合格'}
              </div>
              <div className="text-[11px] font-mono text-slate-600 truncate">
                {latestPm.orderNo}
              </div>
              <div className="text-[11px] text-slate-500 font-mono">
                {latestPm.nextDueDate ? `下次 ${latestPm.nextDueDate}` : `计划 ${latestPm.dueDate}`}
              </div>
            </>
          ) : (
            <div className="text-[11px] text-slate-400 pt-1">尚未生成标准化 PM 作业单</div>
          )}
        </div>

        {/* 5. 最新月度 HIS/PACS 效益实绩 */}
        <div className="p-3 space-y-1">
          <div className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-500">
            <TrendingUp className="w-3.5 h-3.5 text-amber-600 shrink-0" />
            <span>月度实绩 ROI ({data.roiMonthsCount}月)</span>
          </div>
          {roi ? (
            <>
              <div className="font-semibold font-mono tabular-nums text-slate-900">
                ¥{roi.grossRevenue.toLocaleString('zh-CN')}
              </div>
              <div className="text-[11px] text-slate-600 font-mono tabular-nums">
                {roi.month} · {roi.examCount.toLocaleString()} 人次
              </div>
              <div className="text-[11px] text-slate-500 font-mono tabular-nums">
                开机 {roi.operatingHours}h · 专耗 ¥{roi.consumableCost.toLocaleString('zh-CN')}
              </div>
            </>
          ) : (
            <div className="text-[11px] text-slate-400 pt-1">暂无单机月度 HIS/PACS 实绩</div>
          )}
        </div>
      </div>
    </div>
  );
};
