import React, { useState, useRef, useEffect, useMemo, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { Search, ChevronDown, Check, X, Building2 } from 'lucide-react';
import {
  ALPHABET_LETTERS,
  groupByPinyinInitial,
  matchesPinyinSearch,
} from '../../utils/pinyinIndex';

export interface DepartmentIndexedOption {
  value: string;
  label: string;
  sublabel?: string;
  count?: number;
}

export interface DepartmentIndexedSelectProps {
  value: string;
  onChange: (value: string) => void;
  options: ReadonlyArray<string | DepartmentIndexedOption>;
  /** Value representing "all departments" (default: '') */
  allValue?: string;
  /** Label for the "all departments" item (default: '全部科室') */
  allLabel?: string;
  /** Hide the pinned "all" option (e.g., for required department pickers) */
  hideAllOption?: boolean;
  /** Placeholder when nothing matches */
  placeholder?: string;
  disabled?: boolean;
  /** Extra classes for the trigger button */
  className?: string;
  /** Compact height preset for dense toolbars */
  size?: 'xs' | 'sm' | 'md';
  /** Show subtle building icon inside trigger */
  showIcon?: boolean;
  /** Show clear button when a specific department is selected */
  allowClear?: boolean;
  /** Accessible label */
  ariaLabel?: string;
  /** Optional custom popover width in px */
  popoverWidth?: number;
}

const ALL_SENTINEL_LABELS = new Set([
  '全部',
  '全部科室',
  '全院科室',
  '全院所有科室',
  '全院所有临床科室',
  '全部临床科室',
  '全部使用科室',
  '全部流转科室',
  '全部发生科室',
  '全部所属科室',
  '全部责任科室',
  '全部归属科室',
  '所有科室',
  '所有科室 (全部)',
]);

export const DepartmentIndexedSelect: React.FC<DepartmentIndexedSelectProps> = ({
  value,
  onChange,
  options,
  allValue = '',
  allLabel = '全部科室',
  hideAllOption = false,
  placeholder,
  disabled = false,
  className = '',
  size = 'sm',
  showIcon = false,
  allowClear = true,
  ariaLabel = '科室筛选',
  popoverWidth = 316,
}) => {
  const [open, setOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [activeLetter, setActiveLetter] = useState<string | null>(null);
  const [coords, setCoords] = useState<{
    top: number;
    left: number;
    width: number;
    openUpward: boolean;
  } | null>(null);

  const triggerRef = useRef<HTMLButtonElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const listContainerRef = useRef<HTMLDivElement>(null);
  const sectionRefs = useRef<Record<string, HTMLDivElement | null>>({});

  // Normalize options and deduplicate / strip redundant "all" entries
  const normalizedOptions = useMemo<DepartmentIndexedOption[]>(() => {
    const seen = new Set<string>();
    const result: DepartmentIndexedOption[] = [];

    for (const opt of options) {
      const item: DepartmentIndexedOption =
        typeof opt === 'string' ? { value: opt, label: opt } : opt;

      const trimmedVal = (item.value ?? '').trim();
      const trimmedLabel = (item.label ?? '').trim();
      if (!trimmedLabel) continue;

      // Skip entries that duplicate the configured all option
      if (!hideAllOption) {
        if (trimmedVal === allValue || trimmedLabel === allLabel) continue;
        if (
          ALL_SENTINEL_LABELS.has(trimmedLabel) &&
          (trimmedVal === '' ||
            trimmedVal.toLowerCase() === 'all' ||
            ALL_SENTINEL_LABELS.has(trimmedVal))
        ) {
          continue;
        }
      }

      if (seen.has(trimmedVal)) continue;
      seen.add(trimmedVal);
      result.push({
        ...item,
        value: trimmedVal,
        label: trimmedLabel,
      });
    }

    return result;
  }, [options, allValue, allLabel, hideAllOption]);

  // All groups (used to determine which A-Z letters exist in the full dataset)
  const allGroups = useMemo(
    () =>
      groupByPinyinInitial<DepartmentIndexedOption>(
        normalizedOptions,
        (item) => item.label
      ),
    [normalizedOptions]
  );

  const availableLetters = useMemo(() => {
    const set = new Set<string>();
    for (const g of allGroups) set.add(g.letter);
    return set;
  }, [allGroups]);

  const hasHashBucket = availableLetters.has('#');

  // Filtered options based on search query (Chinese or pinyin initials)
  const filteredGroups = useMemo(() => {
    const q = searchQuery.trim();
    if (!q) return allGroups;
    const matched = normalizedOptions.filter(
      (opt) =>
        matchesPinyinSearch(opt.label, q) ||
        (opt.sublabel ? matchesPinyinSearch(opt.sublabel, q) : false)
    );
    return groupByPinyinInitial<DepartmentIndexedOption>(
      matched,
      (item) => item.label
    );
  }, [allGroups, normalizedOptions, searchQuery]);

  const flatFilteredItems = useMemo(
    () => filteredGroups.flatMap((g) => g.items),
    [filteredGroups]
  );

  const isAllSelected =
    !hideAllOption &&
    (value === allValue ||
      value === '' ||
      (allValue === 'all' && value === 'ALL') ||
      (allValue === 'ALL' && value === 'all'));

  const selectedOption = useMemo(() => {
    if (isAllSelected) return null;
    return normalizedOptions.find((opt) => opt.value === value) || null;
  }, [isAllSelected, normalizedOptions, value]);

  const displayLabel = isAllSelected
    ? allLabel
    : selectedOption?.label || value || placeholder || allLabel;

  // Calculate viewport-aware popover coordinates
  const updatePosition = useCallback(() => {
    const trigger = triggerRef.current;
    if (!trigger) return;
    const rect = trigger.getBoundingClientRect();
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const targetWidth = Math.min(Math.max(popoverWidth, rect.width), vw - 16);
    const estimatedHeight = 400;

    const spaceBelow = vh - rect.bottom - 10;
    const spaceAbove = rect.top - 10;
    const openUpward = spaceBelow < 290 && spaceAbove > spaceBelow;

    let left = rect.left;
    if (left + targetWidth > vw - 8) {
      left = Math.max(8, vw - targetWidth - 8);
    }
    if (left < 8) left = 8;

    const top = openUpward
      ? Math.max(8, rect.top - Math.min(estimatedHeight, spaceAbove) - 6)
      : rect.bottom + 6;

    setCoords({ top, left, width: targetWidth, openUpward });
  }, [popoverWidth]);

  useEffect(() => {
    if (!open) return;
    updatePosition();

    // Focus search input cleanly on open
    const focusTimer = window.setTimeout(() => {
      searchInputRef.current?.focus({ preventScroll: true });
    }, 10);

    const handleClickOutside = (e: MouseEvent) => {
      const target = e.target as Node | null;
      if (
        triggerRef.current?.contains(target) ||
        popoverRef.current?.contains(target)
      ) {
        return;
      }
      setOpen(false);
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpen(false);
        triggerRef.current?.focus();
      }
    };

    const handleResize = () => updatePosition();

    const handleScroll = (e: Event) => {
      const target = e.target as Node | null;
      if (popoverRef.current && target && popoverRef.current.contains(target)) {
        return;
      }
      updatePosition();
    };

    document.addEventListener('mousedown', handleClickOutside, true);
    document.addEventListener('keydown', handleKeyDown);
    window.addEventListener('resize', handleResize);
    window.addEventListener('scroll', handleScroll, true);

    return () => {
      window.clearTimeout(focusTimer);
      document.removeEventListener('mousedown', handleClickOutside, true);
      document.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('resize', handleResize);
      window.removeEventListener('scroll', handleScroll, true);
    };
  }, [open, updatePosition]);

  // Reset search when closed
  useEffect(() => {
    if (!open) {
      setSearchQuery('');
      setActiveLetter(null);
    }
  }, [open]);

  const handleSelect = useCallback(
    (nextVal: string) => {
      onChange(nextVal);
      setOpen(false);
    },
    [onChange]
  );

  const handleLetterClick = useCallback(
    (letter: string) => {
      if (!availableLetters.has(letter)) return;
      // Clear search query if user clicks an A-Z index letter so the section is visible
      if (searchQuery) {
        setSearchQuery('');
      }
      setActiveLetter(letter);
      window.requestAnimationFrame(() => {
        const container = listContainerRef.current;
        const sectionEl = sectionRefs.current[letter];
        if (container && sectionEl) {
          const containerRect = container.getBoundingClientRect();
          const sectionRect = sectionEl.getBoundingClientRect();
          const targetTop =
            container.scrollTop + (sectionRect.top - containerRect.top);
          container.scrollTo({ top: Math.max(0, targetTop), behavior: 'smooth' });
        }
      });
    },
    [availableLetters, searchQuery]
  );

  const handleSearchKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter' && flatFilteredItems.length > 0) {
      e.preventDefault();
      handleSelect(flatFilteredItems[0].value);
    }
  };

  const sizeClasses =
    size === 'xs'
      ? 'h-7 px-2 text-[11px] rounded-md'
      : size === 'md'
        ? 'h-9 px-3 text-xs rounded-xl'
        : 'h-[30px] px-2.5 text-xs rounded-lg';

  const lettersToRender: string[] = hasHashBucket
    ? [...ALPHABET_LETTERS, '#']
    : [...ALPHABET_LETTERS];

  const popoverNode =
    open && coords
      ? createPortal(
          <div
            ref={popoverRef}
            role="listbox"
            aria-label={ariaLabel}
            style={{
              position: 'fixed',
              top: coords.top,
              left: coords.left,
              width: coords.width,
              zIndex: 9999,
              background: 'var(--apple-sheet-bg, var(--app-surface))',
              borderColor: 'var(--apple-sheet-border, var(--app-border-strong))',
              boxShadow:
                'var(--apple-sheet-shadow, 0 20px 50px -12px rgba(15, 23, 42, 0.22))',
              backdropFilter: 'blur(24px) saturate(180%)',
              WebkitBackdropFilter: 'blur(24px) saturate(180%)',
              borderRadius: 'var(--apple-popover-radius, 14px)',
            }}
            className="border overflow-hidden flex flex-col select-none animate-in fade-in zoom-in-95 duration-100"
          >
            {/* Search Box */}
            <div
              className="p-2 border-b"
              style={{ borderColor: 'var(--app-border)' }}
            >
              <div
                className="flex items-center gap-1.5 px-2.5 h-8 rounded-lg border transition-colors"
                style={{
                  background: 'var(--app-surface-subtle)',
                  borderColor: 'var(--app-border)',
                }}
              >
                <Search
                  className="w-3.5 h-3.5 shrink-0"
                  style={{ color: 'var(--app-text-muted)' }}
                />
                <input
                  ref={searchInputRef}
                  type="text"
                  value={searchQuery}
                  onChange={(e) => {
                    setSearchQuery(e.target.value);
                    setActiveLetter(null);
                  }}
                  onKeyDown={handleSearchKeyDown}
                  placeholder="搜索科室 / 拼音首字母 (如 jzk、icu)"
                  className="w-full bg-transparent text-xs outline-none placeholder:opacity-65"
                  style={{ color: 'var(--app-text)' }}
                />
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => {
                      setSearchQuery('');
                      searchInputRef.current?.focus();
                    }}
                    className="p-0.5 rounded hover:opacity-80"
                    style={{ color: 'var(--app-text-muted)' }}
                    aria-label="清除搜索"
                  >
                    <X className="w-3 h-3" />
                  </button>
                )}
              </div>
            </div>

            {/* A-Z Initial Index Grid */}
            {normalizedOptions.length > 0 && (
              <div
                className="px-2 py-1.5 border-b"
                style={{
                  borderColor: 'var(--app-border)',
                  background: 'var(--app-surface-subtle)',
                }}
              >
                <div className="flex flex-wrap gap-[3px]">
                  {lettersToRender.map((letter) => {
                    const hasItems = availableLetters.has(letter);
                    const isActive = activeLetter === letter && !searchQuery;
                    return (
                      <button
                        key={letter}
                        type="button"
                        disabled={!hasItems}
                        onClick={() => handleLetterClick(letter)}
                        title={hasItems ? `定位到 ${letter} 开头科室` : undefined}
                        className={`w-[20px] h-[20px] rounded-[5px] text-[10px] font-semibold flex items-center justify-center transition-all ${
                          hasItems
                            ? 'cursor-pointer hover:scale-105'
                            : 'cursor-default opacity-25'
                        }`}
                        style={
                          isActive
                            ? {
                                background: 'var(--app-accent)',
                                color: '#ffffff',
                              }
                            : hasItems
                              ? {
                                  background: 'var(--app-surface)',
                                  color: 'var(--app-text)',
                                  border: '1px solid var(--app-border)',
                                }
                              : {
                                  color: 'var(--app-text-muted)',
                                }
                        }
                      >
                        {letter}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Scrollable Department List */}
            <div
              ref={listContainerRef}
              className="overflow-y-auto overscroll-contain py-1"
              style={{ maxHeight: 268 }}
            >
              {/* Pinned "All" option */}
              {!hideAllOption && !searchQuery.trim() && (
                <button
                  type="button"
                  onClick={() => handleSelect(allValue)}
                  className="w-full px-3 py-1.5 text-left text-xs flex items-center justify-between gap-2 transition-colors"
                  style={{
                    background: isAllSelected
                      ? 'var(--app-accent-soft)'
                      : 'transparent',
                    color: isAllSelected
                      ? 'var(--app-accent)'
                      : 'var(--app-text)',
                    fontWeight: isAllSelected ? 600 : 500,
                  }}
                >
                  <span className="truncate">{allLabel}</span>
                  <span className="flex items-center gap-1.5 shrink-0">
                    <span
                      className="text-[10px] tabular-nums"
                      style={{ color: 'var(--app-text-muted)' }}
                    >
                      {normalizedOptions.length}
                    </span>
                    {isAllSelected && <Check className="w-3.5 h-3.5" />}
                  </span>
                </button>
              )}

              {/* Grouped sections by A-Z initial */}
              {filteredGroups.length > 0 ? (
                filteredGroups.map((group) => (
                  <div
                    key={group.letter}
                    ref={(el) => {
                      sectionRefs.current[group.letter] = el;
                    }}
                  >
                    <div
                      className="sticky top-0 z-10 px-3 py-1 text-[10px] font-bold tracking-wider flex items-center justify-between backdrop-blur-md"
                      style={{
                        background:
                          activeLetter === group.letter
                            ? 'var(--app-accent-soft)'
                            : 'var(--app-surface-subtle)',
                        color:
                          activeLetter === group.letter
                            ? 'var(--app-accent)'
                            : 'var(--app-text-muted)',
                        borderTop: '1px solid var(--app-border)',
                        borderBottom: '1px solid var(--app-border)',
                      }}
                    >
                      <span>{group.letter}</span>
                      <span className="font-normal tabular-nums opacity-75">
                        {group.items.length}
                      </span>
                    </div>
                    <div className="py-0.5">
                      {group.items.map((opt) => {
                        const isSelected = !isAllSelected && value === opt.value;
                        return (
                          <button
                            key={opt.value}
                            type="button"
                            onClick={() => handleSelect(opt.value)}
                            className="w-full px-3 py-1.5 text-left text-xs flex items-center justify-between gap-2 transition-colors hover:bg-black/[0.04] dark:hover:bg-white/[0.06]"
                            style={{
                              background: isSelected
                                ? 'var(--app-accent-soft)'
                                : undefined,
                              color: isSelected
                                ? 'var(--app-accent)'
                                : 'var(--app-text)',
                              fontWeight: isSelected ? 600 : 400,
                            }}
                          >
                            <span className="truncate flex items-center gap-1.5 min-w-0">
                              <span className="truncate">{opt.label}</span>
                              {opt.sublabel && (
                                <span
                                  className="text-[10px] truncate opacity-60"
                                  style={{ color: 'var(--app-text-muted)' }}
                                >
                                  {opt.sublabel}
                                </span>
                              )}
                            </span>
                            <span className="flex items-center gap-1.5 shrink-0">
                              {typeof opt.count === 'number' && (
                                <span
                                  className="text-[10px] tabular-nums"
                                  style={{ color: 'var(--app-text-muted)' }}
                                >
                                  {opt.count}
                                </span>
                              )}
                              {isSelected && <Check className="w-3.5 h-3.5" />}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                ))
              ) : (
                <div
                  className="py-8 text-center text-xs"
                  style={{ color: 'var(--app-text-muted)' }}
                >
                  未找到匹配科室
                </div>
              )}
            </div>
          </div>,
          document.body
        )
      : null;

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        disabled={disabled}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={ariaLabel}
        onClick={() => {
          if (disabled) return;
          setOpen((prev) => !prev);
        }}
        className={`inline-flex items-center justify-between gap-1.5 border transition-colors text-left outline-none shrink-0 ${sizeClasses} ${
          disabled ? 'opacity-55 cursor-not-allowed' : 'cursor-pointer'
        } ${className}`}
        style={{
          background: !isAllSelected
            ? 'var(--app-accent-soft)'
            : 'var(--app-surface)',
          borderColor: open
            ? 'var(--app-accent)'
            : !isAllSelected
              ? 'var(--app-accent-border, var(--app-accent))'
              : 'var(--app-border-strong, var(--app-border))',
          color: !isAllSelected ? 'var(--app-accent)' : 'var(--app-text)',
          fontWeight: !isAllSelected ? 600 : 500,
        }}
      >
        <span className="flex items-center gap-1.5 min-w-0 truncate">
          {showIcon && (
            <Building2
              className="w-3.5 h-3.5 shrink-0 opacity-75"
              style={{
                color: !isAllSelected
                  ? 'var(--app-accent)'
                  : 'var(--app-text-muted)',
              }}
            />
          )}
          <span className="truncate">{displayLabel}</span>
        </span>
        <span className="flex items-center gap-0.5 shrink-0">
          {allowClear && !hideAllOption && !isAllSelected && !disabled && (
            <span
              role="button"
              tabIndex={-1}
              title={`重置为${allLabel}`}
              onClick={(e) => {
                e.stopPropagation();
                onChange(allValue);
              }}
              className="p-0.5 rounded hover:bg-black/10 dark:hover:bg-white/10 transition-colors"
            >
              <X className="w-3 h-3" />
            </span>
          )}
          <ChevronDown
            className={`w-3.5 h-3.5 transition-transform duration-150 ${
              open ? 'rotate-180' : ''
            }`}
            style={{
              color: !isAllSelected
                ? 'var(--app-accent)'
                : 'var(--app-text-muted)',
            }}
          />
        </span>
      </button>
      {popoverNode}
    </>
  );
};

export default DepartmentIndexedSelect;
