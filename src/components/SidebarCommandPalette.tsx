import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Search, Star, CornerDownLeft, X, Clock } from 'lucide-react';
import type { ActiveTab } from '../types';

export interface CommandPaletteNavEntry {
  key: ActiveTab;
  targetTab: ActiveTab;
  label: string;
  groupTitle: string;
  description: string;
  keywords?: string[];
  icon: React.ComponentType<{ className?: string; strokeWidth?: number }>;
  badgeCount?: number;
  badgeTextColor?: string;
}

interface SidebarCommandPaletteProps {
  isOpen: boolean;
  onClose: () => void;
  entries: CommandPaletteNavEntry[];
  activeTab: ActiveTab;
  pinnedTabs: ActiveTab[];
  recentTabs: ActiveTab[];
  onSelectTab: (tab: ActiveTab) => void;
  onTogglePin: (tab: ActiveTab) => void;
}

export const SidebarCommandPalette: React.FC<SidebarCommandPaletteProps> = ({
  isOpen,
  onClose,
  entries,
  activeTab,
  pinnedTabs,
  recentTabs,
  onSelectTab,
  onTogglePin
}) => {
  const [query, setQuery] = useState('');
  const [selectedIndex, setSelectedIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!isOpen) {
      setQuery('');
      setSelectedIndex(0);
      return;
    }
    const timer = window.setTimeout(() => {
      inputRef.current?.focus();
    }, 20);
    return () => window.clearTimeout(timer);
  }, [isOpen]);

  const filteredEntries = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) {
      // 未输入关键词时：优先展示最近访问 -> 常用收藏 -> 全量功能
      const pinnedSet = new Set(pinnedTabs);
      const recentRank = new Map<ActiveTab, number>();
      recentTabs.forEach((tab, idx) => recentRank.set(tab, idx));

      return [...entries].sort((a, b) => {
        const aRecent = recentRank.has(a.key) ? recentRank.get(a.key)! : 999;
        const bRecent = recentRank.has(b.key) ? recentRank.get(b.key)! : 999;
        if (aRecent !== bRecent) return aRecent - bRecent;
        const aPin = pinnedSet.has(a.key) ? 0 : 1;
        const bPin = pinnedSet.has(b.key) ? 0 : 1;
        return aPin - bPin;
      });
    }

    return entries.filter(entry => {
      const haystack = [
        entry.label,
        entry.groupTitle,
        entry.description,
        ...(entry.keywords || [])
      ]
        .join(' ')
        .toLowerCase();
      return q.split(/\s+/).every(token => haystack.includes(token));
    });
  }, [entries, query, pinnedTabs, recentTabs]);

  useEffect(() => {
    setSelectedIndex(0);
  }, [query, filteredEntries.length]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        setSelectedIndex(prev =>
          filteredEntries.length === 0 ? 0 : (prev + 1) % filteredEntries.length
        );
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        setSelectedIndex(prev =>
          filteredEntries.length === 0
            ? 0
            : (prev - 1 + filteredEntries.length) % filteredEntries.length
        );
      } else if (e.key === 'Enter') {
        const current = filteredEntries[selectedIndex];
        if (current) {
          e.preventDefault();
          onSelectTab(current.targetTab);
          onClose();
        }
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, filteredEntries, selectedIndex, onSelectTab, onClose]);

  useEffect(() => {
    const activeEl = listRef.current?.querySelector<HTMLElement>(
      `[data-cmd-index="${selectedIndex}"]`
    );
    activeEl?.scrollIntoView({ block: 'nearest' });
  }, [selectedIndex]);

  if (!isOpen) return null;

  const recentSet = new Set(recentTabs);
  const pinnedSet = new Set(pinnedTabs);

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center pt-[10vh] px-4 bg-black/45 backdrop-blur-[2px]"
      onMouseDown={e => {
        if (e.target === e.currentTarget) onClose();
      }}
      role="dialog"
      aria-modal="true"
      aria-label="快捷导航搜索"
    >
      <div className="w-full max-w-xl rounded-xl border border-[var(--app-border-strong)] bg-[var(--app-surface)] text-[var(--app-text)] shadow-2xl overflow-hidden">
        {/* 搜索输入栏 */}
        <div className="flex items-center gap-2.5 px-4 h-12 border-b border-[var(--app-border)]">
          <Search className="w-4 h-4 text-[var(--app-text-muted)] shrink-0" strokeWidth={1.85} />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={e => setQuery(e.target.value)}
            placeholder="搜索菜单模块或业务关键词（如：剂量、发票、报修、ROI、层流、草料）..."
            className="flex-1 min-w-0 bg-transparent text-[0.875rem] text-[var(--app-text)] placeholder:text-[var(--app-text-muted)] focus:outline-none"
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery('')}
              className="p-1 rounded-md text-[var(--app-text-muted)] hover:text-[var(--app-text)] hover:bg-[var(--app-surface-hover)] cursor-pointer"
              aria-label="清空搜索"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            className="text-[0.6875rem] font-mono text-[var(--app-text-muted)] hover:text-[var(--app-text)] px-1.5 py-0.5 border border-[var(--app-border)] rounded cursor-pointer"
          >
            ESC
          </button>
        </div>

        {/* 候选结果列表 */}
        <div ref={listRef} className="max-h-[56vh] overflow-y-auto py-2 px-2">
          {filteredEntries.length === 0 ? (
            <div className="py-10 text-center space-y-1">
              <div className="text-[0.875rem] font-medium text-[var(--app-text-secondary)]">
                未找到匹配的菜单项
              </div>
              <div className="text-[0.75rem] text-[var(--app-text-muted)]">
                请尝试输入模块简称或业务关键词（如“台账”“强检”“辐射”“报废”）
              </div>
            </div>
          ) : (
            <div className="space-y-0.5">
              {filteredEntries.map((entry, idx) => {
                const Icon = entry.icon;
                const isSelected = idx === selectedIndex;
                const isCurrent = entry.targetTab === activeTab || entry.key === activeTab;
                const isPinned = pinnedSet.has(entry.key);
                const isRecent = !query.trim() && recentSet.has(entry.key);

                return (
                  <div
                    key={`${entry.key}-${entry.label}`}
                    data-cmd-index={idx}
                    onMouseEnter={() => setSelectedIndex(idx)}
                    className={`group flex items-center gap-3 px-3 py-2.5 rounded-lg transition-colors duration-100 cursor-pointer ${
                      isSelected
                        ? 'bg-[var(--app-accent-soft)] text-[var(--app-text)]'
                        : 'hover:bg-[var(--app-surface-hover)] text-[var(--app-text)]'
                    }`}
                    onClick={() => {
                      onSelectTab(entry.targetTab);
                      onClose();
                    }}
                  >
                    <div
                      className={`w-7 h-7 rounded-md flex items-center justify-center shrink-0 ${
                        isSelected || isCurrent
                          ? 'text-[var(--app-accent)]'
                          : 'text-[var(--app-text-muted)]'
                      }`}
                    >
                      <Icon className="w-4 h-4" strokeWidth={1.85} />
                    </div>

                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <span className="text-[0.875rem] font-semibold truncate">
                          {entry.label}
                        </span>
                        <span className="text-[0.75rem] text-[var(--app-text-muted)] whitespace-nowrap shrink-0">
                          · {entry.groupTitle}
                        </span>
                        {isRecent && (
                          <span className="inline-flex items-center gap-1 text-[0.6875rem] text-[var(--app-text-muted)] whitespace-nowrap shrink-0">
                            <Clock className="w-3 h-3" />
                            最近
                          </span>
                        )}
                        {isCurrent && (
                          <span className="text-[0.6875rem] font-medium text-[var(--app-accent)] whitespace-nowrap shrink-0">
                            当前所在
                          </span>
                        )}
                      </div>
                      <div className="text-[0.75rem] text-[var(--app-text-muted)] truncate mt-0.5">
                        {entry.description}
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      {entry.badgeCount && entry.badgeCount > 0 ? (
                        <span
                          className={`text-[0.75rem] font-mono tabular-nums font-semibold ${
                            entry.badgeTextColor || 'text-[var(--app-accent)]'
                          }`}
                        >
                          {entry.badgeCount}
                        </span>
                      ) : null}

                      <button
                        type="button"
                        onClick={e => {
                          e.stopPropagation();
                          onTogglePin(entry.key);
                        }}
                        title={isPinned ? '取消常用收藏' : '收藏到常用菜单'}
                        aria-label={isPinned ? '取消常用收藏' : '收藏到常用菜单'}
                        className={`p-1 rounded-md transition-colors cursor-pointer ${
                          isPinned
                            ? 'text-amber-500 hover:bg-[var(--app-surface-hover)]'
                            : 'text-[var(--app-text-muted)] opacity-0 group-hover:opacity-100 hover:text-[var(--app-text)]'
                        }`}
                      >
                        <Star
                          className="w-3.5 h-3.5"
                          fill={isPinned ? 'currentColor' : 'none'}
                          strokeWidth={1.8}
                        />
                      </button>

                      {isSelected && (
                        <CornerDownLeft className="w-3.5 h-3.5 text-[var(--app-accent)]" />
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* 底部快捷键说明栏 */}
        <div className="px-4 py-2 border-t border-[var(--app-border)] flex items-center justify-between text-[0.75rem] text-[var(--app-text-muted)]">
          <div className="flex items-center gap-3">
            <span>
              <kbd className="font-mono">↑↓</kbd> 选择
            </span>
            <span>
              <kbd className="font-mono">Enter</kbd> 进入
            </span>
            <span>
              <kbd className="font-mono">Esc</kbd> 关闭
            </span>
          </div>
          <span className="font-mono tabular-nums">
            共 {filteredEntries.length} 项可访问功能
          </span>
        </div>
      </div>
    </div>
  );
};
