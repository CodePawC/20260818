import React from 'react';
import { X, ScanLine } from 'lucide-react';
import type { DepartmentMaster, MedicalEquipment } from '../../types';
import { VisualSearchPanel } from './VisualSearchPanel';

interface VisualSearchQuickModalProps {
  isOpen: boolean;
  onClose: () => void;
  equipmentList: MedicalEquipment[];
  departments: DepartmentMaster[];
  defaultDepartment?: string;
  onInspectEquipment: (equipment: MedicalEquipment) => void;
  onReportRepair: (equipment: MedicalEquipment) => void;
}

export const VisualSearchQuickModal: React.FC<VisualSearchQuickModalProps> = ({
  isOpen,
  onClose,
  equipmentList,
  departments,
  defaultDepartment,
  onInspectEquipment,
  onReportRepair
}) => {
  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-[105] bg-black/55 backdrop-blur-[2px] flex items-center justify-center p-3 sm:p-5"
      onClick={onClose}
    >
      <div
        className="w-full max-w-5xl max-h-[90vh] rounded-2xl border border-[var(--app-border)] bg-[var(--app-bg)] shadow-2xl flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-5 py-3.5 border-b border-[var(--app-border)] bg-[var(--app-surface)] flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2">
            <ScanLine className="w-4 h-4 text-[var(--app-accent)]" />
            <h2 className="text-sm font-semibold text-[var(--app-text)]">
              以图识物快速检索（光学视管与小器械外观定位）
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg hover:bg-[var(--app-surface-subtle)] text-[var(--app-text-muted)] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 sm:p-5 overflow-y-auto flex-1">
          <VisualSearchPanel
            equipmentList={equipmentList}
            departments={departments}
            defaultDepartment={defaultDepartment}
            compact={true}
            onInspectEquipment={(eq) => {
              onClose();
              onInspectEquipment(eq);
            }}
            onReportRepair={(eq) => {
              onClose();
              onReportRepair(eq);
            }}
          />
        </div>
      </div>
    </div>
  );
};
