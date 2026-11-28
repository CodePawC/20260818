import React, { useState } from 'react';

interface PaginationProps {
  currentPage: number;
  pageSize: number;
  totalCount: number;
  onPageChange: (page: number) => void;
  onPageSizeChange: (size: number) => void;
}

export const Pagination: React.FC<PaginationProps> = ({
  currentPage,
  pageSize,
  totalCount,
  onPageChange,
  onPageSizeChange,
}) => {
  const totalPages = Math.max(1, Math.ceil(totalCount / pageSize));
  const [jumpPageInput, setJumpPageInput] = useState(currentPage.toString());

  const startEntry = totalCount === 0 ? 0 : (currentPage - 1) * pageSize + 1;
  const endEntry = Math.min(currentPage * pageSize, totalCount);

  const handleJumpPage = (e: React.FormEvent) => {
    e.preventDefault();
    const parsed = parseInt(jumpPageInput, 10);
    if (!isNaN(parsed) && parsed >= 1 && parsed <= totalPages) {
      onPageChange(parsed);
    } else {
      setJumpPageInput(currentPage.toString());
    }
  };

  const getPageNumbers = () => {
    const pages: (number | string)[] = [];
    if (totalPages <= 5) {
      for (let i = 1; i <= totalPages; i++) pages.push(i);
    } else {
      pages.push(1);
      if (currentPage > 3) pages.push('...');
      const start = Math.max(2, currentPage - 1);
      const end = Math.min(totalPages - 1, currentPage + 1);
      for (let i = start; i <= end; i++) {
        if (!pages.includes(i)) pages.push(i);
      }
      if (currentPage < totalPages - 2) pages.push('...');
      if (!pages.includes(totalPages)) pages.push(totalPages);
    }
    return pages;
  };

  return (
    <div className="px-4 py-2.5 border-t border-[var(--app-border)] flex flex-wrap items-center justify-between gap-3 bg-[var(--app-surface)] shrink-0 text-[0.8rem] text-[var(--app-text-secondary)]">
      {/* Left: Summary & Page Size Selection */}
      <div className="flex items-center gap-3">
        <span className="font-normal text-[var(--app-text-secondary)] font-mono tabular-nums">
          显示 <strong className="text-[var(--app-text)] font-semibold">{startEntry}</strong> - <strong className="text-[var(--app-text)] font-semibold">{endEntry}</strong> / 共 <strong className="text-[var(--app-text)] font-semibold">{totalCount}</strong> 条
        </span>
        <div className="flex items-center gap-1.5 ml-1">
          <span className="text-[var(--app-text-muted)] text-[0.78rem]">每页</span>
          <select
            value={pageSize}
            onChange={(e) => onPageSizeChange(Number(e.target.value))}
            className="px-2.5 py-1 bg-[var(--app-surface-subtle)] border border-[var(--app-border)] rounded-lg text-[0.78rem] font-medium text-[var(--app-text)] focus:outline-hidden cursor-pointer"
          >
            <option value={10}>10 条/页</option>
            <option value={20}>20 条/页</option>
            <option value={50}>50 条/页</option>
            <option value={100}>100 条/页</option>
          </select>
        </div>
      </div>

      {/* Right: Page Buttons & Jump Form */}
      <div className="flex items-center gap-3">
        <div className="flex items-center gap-1">
          <button
            disabled={currentPage === 1}
            onClick={() => {
              onPageChange(currentPage - 1);
              setJumpPageInput((currentPage - 1).toString());
            }}
            className="px-3 py-1 border border-[var(--app-border)] rounded-lg text-[0.78rem] font-medium text-[var(--app-text-secondary)] bg-[var(--app-surface)] hover:bg-[var(--app-surface-subtle)] hover:text-[var(--app-text)] disabled:opacity-40 transition cursor-pointer disabled:cursor-not-allowed"
          >
            上一页
          </button>

          {getPageNumbers().map((p, idx) => {
            if (p === '...') {
              return (
                <span key={`dots-${idx}`} className="px-2 py-1 text-[var(--app-text-muted)] text-[0.78rem]">
                  ...
                </span>
              );
            }
            const isCurrent = p === currentPage;
            return (
              <button
                key={`page-${p}`}
                onClick={() => {
                  onPageChange(p as number);
                  setJumpPageInput((p as number).toString());
                }}
                className={`min-w-[32px] h-8 px-2.5 border rounded-lg text-[0.78rem] font-semibold font-mono tabular-nums transition cursor-pointer flex items-center justify-center ${
                  isCurrent
                    ? 'border-[var(--app-accent-solid)] bg-[var(--app-accent-solid)] text-white shadow-2xs'
                    : 'border-[var(--app-border)] bg-[var(--app-surface)] text-[var(--app-text-secondary)] hover:bg-[var(--app-surface-subtle)] hover:text-[var(--app-text)]'
                }`}
              >
                {p}
              </button>
            );
          })}

          <button
            disabled={currentPage === totalPages}
            onClick={() => {
              onPageChange(currentPage + 1);
              setJumpPageInput((currentPage + 1).toString());
            }}
            className="px-3 py-1 border border-[var(--app-border)] rounded-lg text-[0.78rem] font-medium text-[var(--app-text-secondary)] bg-[var(--app-surface)] hover:bg-[var(--app-surface-subtle)] hover:text-[var(--app-text)] disabled:opacity-40 transition cursor-pointer disabled:cursor-not-allowed"
          >
            下一页
          </button>
        </div>

        <form onSubmit={handleJumpPage} className="flex items-center gap-1.5 text-[var(--app-text-muted)] text-[0.78rem]">
          <span>跳至</span>
          <input
            type="text"
            value={jumpPageInput}
            onChange={(e) => setJumpPageInput(e.target.value)}
            className="w-11 px-1.5 py-1 text-center border border-[var(--app-border)] rounded-lg bg-[var(--app-surface-subtle)] text-[0.78rem] font-semibold text-[var(--app-text)] focus:outline-hidden font-mono tabular-nums"
          />
          <span>页</span>
        </form>
      </div>
    </div>
  );
};
