import React, {
  createContext,
  forwardRef,
  useCallback,
  useContext,
  useImperativeHandle,
  useMemo,
  useState
} from 'react';
import type { MedicalEquipment, TerminalAssetRecord } from '../../types';
import { QrLabelModal } from '../../components/QrLabelModal';
import { adaptTerminalToPrintableEquipment, getPrintDomainConfig } from './adapters';
import type {
  OpenPrintModalOptions,
  PrintCenterContextValue,
  PrintableAssetDomain
} from './types';

interface ActivePrintJob {
  domain: PrintableAssetDomain;
  items: MedicalEquipment[];
  title?: string;
  onUpdated?: (updatedItems: MedicalEquipment[]) => void;
}

const PrintCenterContext = createContext<PrintCenterContextValue | null>(null);

export interface PrintCenterProviderProps {
  children: React.ReactNode;
  /** 全局医疗/非医设备状态同步回调（打印窗口内一键生码回写台账） */
  onGlobalEquipmentUpdated?: (updatedItems: MedicalEquipment[]) => void;
  /** 跳转到独立全页面标牌打印中心的路由回调 */
  onNavigateToPrintCenter?: (domain?: PrintableAssetDomain) => void;
}

export const PrintCenterProvider = forwardRef<PrintCenterContextValue, PrintCenterProviderProps>(
  function PrintCenterProvider(
    { children, onGlobalEquipmentUpdated, onNavigateToPrintCenter },
    ref
  ) {
    const [activeJob, setActiveJob] = useState<ActivePrintJob | null>(null);

    const openEquipmentPrint = useCallback(
      (items: MedicalEquipment[], options?: OpenPrintModalOptions) => {
        if (!items || items.length === 0) return;
        setActiveJob({
          domain: options?.domain || 'medical',
          items,
          title: options?.title,
          onUpdated: options?.onUpdated
        });
      },
      []
    );

    const openTerminalPrint = useCallback(
      (
        terminals: TerminalAssetRecord[],
        onUpdated?: (updatedEquipmentItems: MedicalEquipment[]) => void
      ) => {
        if (!terminals || terminals.length === 0) return;
        const mapped = terminals.map(adaptTerminalToPrintableEquipment);
        setActiveJob({
          domain: 'terminal',
          items: mapped,
          title: `电脑及 PDA 终端生码与标牌打印 (${mapped.length} 台)`,
          onUpdated
        });
      },
      []
    );

    const openPrintCenterPage = useCallback(
      (domain?: PrintableAssetDomain) => {
        setActiveJob(null);
        onNavigateToPrintCenter?.(domain);
      },
      [onNavigateToPrintCenter]
    );

    const closePrintModal = useCallback(() => {
      setActiveJob(null);
    }, []);

    const value = useMemo<PrintCenterContextValue>(
      () => ({
        openEquipmentPrint,
        openTerminalPrint,
        openPrintCenterPage,
        closePrintModal
      }),
      [openEquipmentPrint, openTerminalPrint, openPrintCenterPage, closePrintModal]
    );

    useImperativeHandle(ref, () => value, [value]);

    const domainCfg = activeJob ? getPrintDomainConfig(activeJob.domain) : null;

    return (
      <PrintCenterContext.Provider value={value}>
        {children}
        {activeJob && domainCfg && (
          <QrLabelModal
            isOpen={true}
            onClose={closePrintModal}
            equipmentList={activeJob.items}
            headerTitle={activeJob.title}
            caoliaoTemplateId={domainCfg.caoliaoTemplateId}
            mintEndpoint={domainCfg.mintEndpoint}
            mintPayloadKey={domainCfg.mintPayloadKey}
            onEquipmentUpdated={(updatedItems) => {
              const byId = new Map(updatedItems.map((item) => [item.id, item]));
              setActiveJob((prev) =>
                prev
                  ? {
                      ...prev,
                      items: prev.items.map((item) => byId.get(item.id) || item)
                    }
                  : null
              );
              if (activeJob.domain !== 'terminal') {
                onGlobalEquipmentUpdated?.(updatedItems);
              }
              activeJob.onUpdated?.(updatedItems);
            }}
          />
        )}
      </PrintCenterContext.Provider>
    );
  }
);

export function usePrintCenter(): PrintCenterContextValue {
  const ctx = useContext(PrintCenterContext);
  if (!ctx) {
    throw new Error('usePrintCenter must be used inside <PrintCenterProvider>');
  }
  return ctx;
}

export function useOptionalPrintCenter(): PrintCenterContextValue | null {
  return useContext(PrintCenterContext);
}
