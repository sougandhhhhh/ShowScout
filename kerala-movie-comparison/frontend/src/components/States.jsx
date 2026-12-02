import { AlertTriangle, Inbox, Loader2, RefreshCw } from 'lucide-react';

export function LoadingBlock({ rows = 5, className = '' }) {
  return (
    <div className={`space-y-2 p-4 ${className}`} role="status" aria-live="polite">
      <span className="sr-only">Loading data</span>
      {Array.from({ length: rows }).map((_, index) => (
        <div key={index} className="skeleton h-8 w-full" style={{ opacity: 1 - index * 0.12 }} />
      ))}
    </div>
  );
}

export function ErrorBlock({ error, onRetry }) {
  const message = error?.message || 'Something went wrong while loading data.';
  return (
    <div className="flex flex-col items-start gap-3 p-6" role="alert">
      <div className="flex items-center gap-2 text-sm font-medium text-negative">
        <AlertTriangle className="size-4" aria-hidden="true" />
        Could not load data
      </div>
      <p className="text-xs leading-relaxed text-muted">{message}</p>
      {onRetry && (
        <button type="button" className="btn" onClick={onRetry}>
          <RefreshCw className="size-3.5" aria-hidden="true" />
          Try again
        </button>
      )}
    </div>
  );
}

export function EmptyBlock({ message = 'Nothing to show yet.', hint }) {
  return (
    <div className="flex flex-col items-center gap-2 px-6 py-12 text-center">
      <span className="flex size-10 items-center justify-center rounded-full border border-line bg-panel-2 text-muted">
        <Inbox className="size-4" aria-hidden="true" />
      </span>
      <p className="text-xs font-medium text-ink-text">{message}</p>
      {hint && <p className="max-w-md text-[11px] leading-relaxed text-muted">{hint}</p>}
    </div>
  );
}

export function InlineSpinner({ label = 'Working…' }) {
  return (
    <span className="inline-flex items-center gap-2 text-xs text-muted">
      <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
      {label}
    </span>
  );
}

export default LoadingBlock;
