import { useState } from 'react';
import { AlertCircle, Play, Pause, RefreshCw, ShieldCheck } from 'lucide-react';
import PageHeader from '../components/PageHeader.jsx';
import DataTable from '../components/DataTable.jsx';
import Pagination from '../components/Pagination.jsx';
import ExportButtons from '../components/ExportButtons.jsx';
import { Badge, StatusBadge } from '../components/Badge.jsx';
import { InlineSpinner } from '../components/States.jsx';
import { useApi } from '../hooks/useApi.js';
import { api, getAdminKey } from '../services/api.js';
import { formatDateTime, formatNumber } from '../services/format.js';

const STATUS_OPTIONS = ['', 'success', 'partial', 'failed', 'duplicate', 'running'];

export default function History() {
  const [platform, setPlatform] = useState('');
  const [status, setStatus] = useState('');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);
  const [busy, setBusy] = useState('');
  const [message, setMessage] = useState(null);

  const { data, loading, error, refresh } = useApi(
    (options) => api.history({ platform, status, page, pageSize }, options),
    [platform, status, page, pageSize],
  );

  const runAction = async (label, action) => {
    setBusy(label);
    setMessage(null);
    try {
      const result = await action();
      setMessage({ type: 'success', text: result?.message || `${label} completed.` });
      refresh();
    } catch (actionError) {
      setMessage({ type: 'error', text: actionError.message });
    } finally {
      setBusy('');
    }
  };

  const columns = [
    {
      key: 'startedAt',
      header: 'Started',
      render: (row) => (
        <div>
          <p className="whitespace-nowrap">{formatDateTime(row.startedAt)}</p>
          <p className="text-[11px] text-muted-2">run #{row.id} · {row.trigger}{row.dataMode === 'demo' ? ' · demo' : ''}</p>
        </div>
      ),
    },
    {
      key: 'platform',
      header: 'Platform',
      render: (row) => <Badge tone={row.platform === 'bms' ? 'bms' : 'district'}>{row.platformName}</Badge>,
    },
    {
      key: 'finishedAt',
      header: 'Finished',
      render: (row) => (
        <div>
          <p className="whitespace-nowrap">{row.finishedAt ? formatDateTime(row.finishedAt) : '—'}</p>
          <p className="text-[11px] text-muted-2">{row.durationMs !== null ? `${formatNumber(row.durationMs)} ms` : '—'}</p>
        </div>
      ),
    },
    { key: 'status', header: 'Status', render: (row) => <StatusBadge status={row.status} /> },
    {
      key: 'records',
      header: 'Records',
      render: (row) => (
        <span className="font-mono text-[11px] text-muted">
          {formatNumber(row.fetched)} fetched · {formatNumber(row.inserted)} new · {formatNumber(row.updated)} upd ·{' '}
          {formatNumber(row.skipped)} skip · <span className={row.failed ? 'text-negative' : ''}>{formatNumber(row.failed)} failed</span>
        </span>
      ),
    },
    {
      key: 'errors',
      header: 'Errors',
      render: (row) =>
        row.errors.length || row.errorSummary ? (
          <details className="group">
            <summary className="cursor-pointer text-[11px] text-amber-300 hover:underline">
              {row.errors.length} error{row.errors.length === 1 ? '' : 's'}
            </summary>
            <div className="mt-2 max-w-md space-y-2 text-[11px] leading-relaxed text-muted">
              {row.errorSummary && <p className="text-amber-200/90">{row.errorSummary}</p>}
              {row.errors.slice(0, 5).map((entry) => (
                <p key={entry.id} className="rounded border border-line-soft bg-ink/60 p-2">
                  <span className="font-mono text-[10px] tracking-wide text-muted-2 uppercase">{entry.stage}</span>
                  <br />
                  {entry.message}
                </p>
              ))}
              {row.errors.length > 5 && <p className="text-muted-2">+{row.errors.length - 5} more in the API response</p>}
            </div>
          </details>
        ) : (
          <span className="text-muted-2">None</span>
        ),
    },
  ];

  const schedulerState = data?.scheduler;
  const adminKeySet = Boolean(getAdminKey());

  return (
    <>
      <PageHeader
        title="Collection history"
        description="Every collection run is recorded per platform with start/finish times, record counts and errors. A failed platform never blocks the other."
        actions={<ExportButtons dataset="history" params={{ platform, status }} disabled={!data?.items?.length} />}
      />

      <div className="card mb-4 p-4">
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" className="btn btn-primary" disabled={busy === 'manual'} onClick={() => runAction('manual', () => api.runCollection({}))}>
            <Play className="size-3.5" aria-hidden="true" /> Run collection now
          </button>
          <button
            type="button"
            className="btn"
            disabled={busy === 'bms'}
            onClick={() => runAction('bms', () => api.runCollection({ platform: 'bms' }))}
          >
            <RefreshCw className="size-3.5" aria-hidden="true" /> BMS only
          </button>
          <button
            type="button"
            className="btn"
            disabled={busy === 'district'}
            onClick={() => runAction('district', () => api.runCollection({ platform: 'district' }))}
          >
            <RefreshCw className="size-3.5" aria-hidden="true" /> District only
          </button>
          {schedulerState?.paused ? (
            <button type="button" className="btn" disabled={busy === 'resume'} onClick={() => runAction('resume', () => api.resumeCollection())}>
              <Play className="size-3.5" aria-hidden="true" /> Resume schedule
            </button>
          ) : (
            <button type="button" className="btn" disabled={busy === 'pause'} onClick={() => runAction('pause', () => api.pauseCollection())}>
              <Pause className="size-3.5" aria-hidden="true" /> Pause schedule
            </button>
          )}
          <button type="button" className="btn btn-ghost" onClick={refresh}>
            <RefreshCw className="size-3.5" aria-hidden="true" /> Refresh
          </button>
          {busy && <InlineSpinner label="Running…" />}
          <div className="ml-auto flex flex-wrap items-center gap-2 text-[11px] text-muted">
            <ShieldCheck className="size-3.5" aria-hidden="true" />
            {adminKeySet ? 'Admin key loaded from this session' : 'Admin actions need ADMIN_API_KEY outside localhost'}
          </div>
        </div>

        {message && (
          <p
            className={`mt-3 flex items-start gap-2 rounded-lg border px-3 py-2 text-[11px] ${
              message.type === 'error'
                ? 'border-negative/30 bg-negative/10 text-negative'
                : 'border-positive/30 bg-positive/10 text-positive'
            }`}
            role="status"
          >
            <AlertCircle className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
            {message.text}
          </p>
        )}

        <div className="mt-3 flex flex-wrap items-center gap-2">
          <select className="select w-auto" value={platform} onChange={(event) => { setPlatform(event.target.value); setPage(1); }} aria-label="Filter by platform">
            <option value="">All platforms</option>
            <option value="bms">BookMyShow</option>
            <option value="district">District</option>
          </select>
          <select className="select w-auto" value={status} onChange={(event) => { setStatus(event.target.value); setPage(1); }} aria-label="Filter by status">
            {STATUS_OPTIONS.map((value) => (
              <option key={value || 'all'} value={value}>
                {value ? value[0].toUpperCase() + value.slice(1) : 'All statuses'}
              </option>
            ))}
          </select>
          {schedulerState && (
            <span className="badge badge-neutral">
              Every {schedulerState.intervalHours}h · {schedulerState.paused ? 'paused' : 'active'} · next{' '}
              {schedulerState.nextRunAt ? formatDateTime(schedulerState.nextRunAt) : '—'}
            </span>
          )}
          {data?.statusCounts &&
            Object.entries(data.statusCounts).map(([key, value]) => (
              <Badge key={key} tone={key === 'failed' ? 'danger' : key === 'partial' ? 'warning' : key === 'success' ? 'success' : 'neutral'}>
                {key} {value}
              </Badge>
            ))}
        </div>
      </div>

      <div className="card overflow-hidden">
        <div className="card-header">
          <div>
            <h2 className="card-title">Runs</h2>
            <p className="card-subtitle mt-0.5">Newest first. Duplicate snapshots are logged without writing new history.</p>
          </div>
        </div>
        <DataTable
          columns={columns}
          rows={data?.items || []}
          loading={loading}
          error={error}
          onRetry={refresh}
          rowKey={(row) => row.id}
          emptyMessage="No collection runs recorded yet."
        />
        <Pagination
          pagination={data?.pagination}
          onPage={setPage}
          onPageSize={(size) => {
            setPageSize(size);
            setPage(1);
          }}
        />
      </div>
    </>
  );
}
