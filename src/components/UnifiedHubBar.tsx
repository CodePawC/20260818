import React from 'react';
import { ActiveTab } from '../types';

export interface UnifiedHubTabItem {
  key: ActiveTab;
  label: string;
  count?: number;
  countTone?: 'default' | 'danger' | 'warning';
}

export interface UnifiedHubActionLink {
  label: string;
  onClick: () => void;
}

interface UnifiedHubBarProps {
  hubTitle: string;
  hubSubtitle?: string;
  tabs: UnifiedHubTabItem[];
  activeTab: ActiveTab;
  onSelectTab: (tab: ActiveTab) => void;
  actionLink?: UnifiedHubActionLink;
}

export const UnifiedHubBar: React.FC<UnifiedHubBarProps> = ({
  hubTitle,
  hubSubtitle,
  tabs,
  activeTab,
  onSelectTab,
  actionLink
}) => {
  if (tabs.length <= 1) return null;

  return (
    <div className="mb-3 pb-2.5 border-b border-[var(--app-border)] flex flex-wrap items-center justify-between gap-3 shrink-0 print:hidden">
      <div className="flex items-center gap-3 min-w-0 flex-wrap">
        <div className="flex items-baseline gap-2 min-w-0">
          <span className="text-[0.8125rem] font-semibold text-[var(--app-text)] whitespace-nowrap shrink-0">
            {hubTitle}
          </span>
          {hubSubtitle && (
            <>
              <span aria-hidden="true" className="text-[var(--app-text-muted)] text-xs hidden sm:inline">
                /
              </span>
              <span className="text-[0.75rem] text-[var(--app-text-muted)] truncate hidden sm:inline">
                {hubSubtitle}
              </span>
            </>
          )}
        </div>

        <div
          role="tablist"
          aria-label={hubTitle}
          className="inline-flex items-center gap-1 p-1 rounded-[10px] bg-[var(--app-surface-muted)] border border-[var(--app-border)] overflow-x-auto max-w-full"
        >
          {tabs.map(tab => {
            const isActive = activeTab === tab.key;
            const countColor =
              tab.countTone === 'danger'
                ? 'text-[#D70015] dark:text-[#FF6961]'
                : tab.countTone === 'warning'
                ? 'text-[#B25000] dark:text-[#FBBF24]'
                : 'text-[var(--app-text-muted)]';

            return (
              <button
                key={tab.key}
                type="button"
                role="tab"
                aria-selected={isActive}
                onClick={() => onSelectTab(tab.key)}
                className={`px-3 py-1.5 rounded-[7px] text-[0.8125rem] leading-none transition-all duration-150 cursor-pointer whitespace-nowrap shrink-0 inline-flex items-center gap-1.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--app-accent)]/40 ${
                  isActive
                    ? 'bg-[var(--app-surface)] text-[var(--app-text)] font-semibold shadow-xs ring-1 ring-[var(--app-border)]'
                    : 'text-[var(--app-text-muted)] font-medium hover:text-[var(--app-text)]'
                }`}
              >
                <span>{tab.label}</span>
                {typeof tab.count === 'number' && tab.count > 0 && (
                  <span className={`text-[0.75rem] font-semibold tabular-nums ${isActive ? 'text-[var(--app-accent)]' : countColor}`}>
                    {tab.count}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </div>

      {actionLink && (
        <button
          type="button"
          onClick={actionLink.onClick}
          className="text-[0.8125rem] font-medium text-[var(--app-accent)] hover:underline underline-offset-4 whitespace-nowrap shrink-0 cursor-pointer transition-colors"
        >
          {actionLink.label} →
        </button>
      )}
    </div>
  );
};
