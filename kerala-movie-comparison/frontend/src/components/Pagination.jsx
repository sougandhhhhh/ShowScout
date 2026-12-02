import { ChevronLeft, ChevronRight } from 'lucide-react';
import { formatNumber } from '../services/format.js';

export default function Pagination({ pagination, onPage, onPageSize, pageSizes = [10, 25, 50, 100] }) {
  if (!pagination) return null;
  const { page, pageSize, total, totalPages } = pagination;
  const start = total === 0 ? 0 : (page - 1) * pageSize + 1;
  const end = Math.min(total, page * pageSize);

  return (
    <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line-soft px-4 py-3 text-[11px] text-muted">
      <p>
        Showing <span className="font-medium text-ink-text">{formatNumber(start)}</span>–
        <span className="font-medium text-ink-text">{formatNumber(end)}</span> of{' '}
        <span className="font-medium text-ink-text">{formatNumber(total)}</span> rows
      </p>
      <div className="flex flex-wrap items-center gap-2">
        {onPageSize && (
          <label className="flex items-center gap-1.5">
            <span className="uppercase">Rows</span>
            <select
              className="select w-auto py-1"
              value={pageSize}
              onChange={(event) => onPageSize(Number(event.target.value))}
              aria-label="Rows per page"
            >
              {pageSizes.map((size) => (
                <option key={size} value={size}>
                  {size}
                </option>
              ))}
            </select>
          </label>
        )}
        <button type="button" className="btn px-2 py-1" disabled={page <= 1} onClick={() => onPage(page - 1)} aria-label="Previous page">
          <ChevronLeft className="size-3.5" aria-hidden="true" />
        </button>
        <span className="font-mono text-ink-text">
          {page} / {totalPages}
        </span>
        <button
          type="button"
          className="btn px-2 py-1"
          disabled={page >= totalPages}
          onClick={() => onPage(page + 1)}
          aria-label="Next page"
        >
          <ChevronRight className="size-3.5" aria-hidden="true" />
        </button>
      </div>
    </div>
  );
}
