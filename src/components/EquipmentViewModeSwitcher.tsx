import React from 'react';
import { Table2, LayoutGrid, Images, Activity, Building2 } from 'lucide-react';
import { EquipmentViewMode } from '../types';

interface EquipmentViewModeSwitcherProps {
  viewMode: EquipmentViewMode;
  onChangeViewMode: (mode: EquipmentViewMode) => void;
  className?: string;
  showTitlePrefix?: boolean;
}

export const EquipmentViewModeSwitcher: React.FC<EquipmentViewModeSwitcherProps> = ({
  viewMode,
  onChangeViewMode,
  className = '',
  showTitlePrefix = true,
}) => {
  const options: Array<{
    id: EquipmentViewMode;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
    tooltip: string;
    badge?: string;
  }> = [
    {
      id: 'compact_table',
      label: '紧凑表格',
      icon: Table2,
      tooltip: '紧凑表格模式：高密度行列网格，适合全量字段排查与批量高通量数据审核',
    },
    {
      id: 'group_by_status',
      label: '状态聚合卡片',
      icon: Activity,
      tooltip: '状态聚合卡片模式：按设备运行状态（正常/维护/待修/报废）动态聚合并分栏展示卡片组',
      badge: '聚合',
    },
    {
      id: 'group_by_department',
      label: '科室聚合卡片',
      icon: Building2,
      tooltip: '科室聚合卡片模式：按所属临床科室动态聚类并分栏展示各科在册设备卡片组',
      badge: '聚合',
    },
    {
      id: 'card_grid',
      label: '大卡片平铺',
      icon: LayoutGrid,
      tooltip: '大卡片平铺模式：多维结构化卡片，展示资产全貌、健康指标、计量周期与预算画像',
    },
    {
      id: 'photo_stream',
      label: '设备照片流',
      icon: Images,
      tooltip: '设备照片流模式：可视化照片画廊流，聚焦实物存证、铭牌外观与现场巡检核验',
      badge: '图库',
    },
  ];

  return (
    <div
      className={`inline-flex items-center gap-0.5 bg-[var(--app-surface-subtle)] p-0.5 rounded-xl border border-[var(--app-border)] ${className}`}
      role="group"
      aria-label="台账视图模式切换"
    >
      {showTitlePrefix && (
        <span className="text-[0.74rem] text-[var(--app-text-muted)] font-medium px-2 hidden xl:inline-flex items-center select-none">
          视图
        </span>
      )}
      {options.map((opt) => {
        const Icon = opt.icon;
        const isActive = viewMode === opt.id;
        return (
          <button
            key={opt.id}
            type="button"
            onClick={() => onChangeViewMode(opt.id)}
            className={`px-2.5 py-1 rounded-lg text-[0.76rem] font-medium transition-all duration-150 flex items-center gap-1.5 cursor-pointer select-none whitespace-nowrap ${
              isActive
                ? 'bg-[var(--app-surface)] text-[var(--app-accent)] shadow-2xs font-semibold'
                : 'text-[var(--app-text-secondary)] hover:text-[var(--app-text)]'
            }`}
            title={opt.tooltip}
          >
            <Icon className={`w-3.5 h-3.5 shrink-0 ${isActive ? 'text-[var(--app-accent)]' : 'text-[var(--app-text-muted)]'}`} />
            <span>{opt.label}</span>
          </button>
        );
      })}
    </div>
  );
};
