import { useState } from 'react';
import {
  AlertCircle,
  Cable,
  CheckCircle2,
  ClipboardPaste,
  Clock3,
  Globe,
  RefreshCw,
  ShieldAlert,
  Upload,
  XCircle,
} from 'lucide-react';
import PageHeader from '../components/PageHeader.jsx';
import { Badge } from '../components/Badge.jsx';
import { ErrorBlock, InlineSpinner, LoadingBlock } from '../components/States.jsx';
import { useApi } from '../hooks/useApi.js';
import { api } from '../services/api.js';
import { formatDateTime, formatNumber } from '../services/format.js';

const AVAILABILITY = {
  available: { tone: 'success', label: 'Available' },
  blocked: { tone: 'danger', label: 'Blocked' },
  demo: { tone: 'warning', label: 'Demo fixtures' },
  configured: { tone: 'neutral', label: 'Configured' },
};

function PlatformCard({ platform }) {
  const availability = AVAILABILITY[platform.availability] || AVAILABILITY.configured;
  const probe = platform.probe || {};
  const robots = platform.robots || {};

  return (
    <section className="card">
      <div className="card-header">
        <div>
          <h2 className="card-title flex items-center gap-2">
            <Globe className="size-4 text-brand" aria-hidden="true" /> {platform.name}
          </h2>
          <p className="card-subtitle mt-0.5">
            Method <span className="font-mono text-ink-text">{platform.method}</span>
            {platform.cities ? ` · ${platform.cities.length} Kerala cities` : ''}
          </p>
        </div>
        <Badge tone={availability.tone}>{availability.label}</Badge>
      </div>

      <div className="space-y-3 p-4">
        <p className="rounded-lg border border-line-soft bg-panel-2/40 px-3 py-2 text-[11px] leading-relaxed text-muted">
          {platform.note}
        </p>

        <ul className="space-y-1.5 text-[11px]">
          <li className="flex items-start justify-between gap-3">
            <span className="text-muted">Last probe</span>
            <span className={probe.available ? 'text-positive' : 'text-negative'}>
              {probe.status ? `HTTP ${probe.status}` : 'unreachable'}
              {probe.challenged ? ' · bot challenge' : ''}
              {probe.cached ? ' · cached' : ''}
            </span>
          </li>
          <li className="flex items-start justify-between gap-3">
            <span className="text-muted">Robots.txt</span>
            <span className={robots.error ? 'text-amber-300' : 'text-positive'}>
              {robots.error ? robots.error : `${robots.disallowCount} disallow rules`}
              {probe.robotsAllowed === false ? ' · path disallowed' : ''}
            </span>
          </li>
          <li className="flex items-start justify-between gap-3">
            <span className="text-muted">Last run</span>
            <span className="text-right text-ink-text">
              {platform.lastRun
                ? `#${platform.lastRun.id} · ${platform.lastRun.status} · ${formatNumber(platform.lastRun.records_fetched)} rows`
                : 'none yet'}
              {platform.lastRun?.finished_at && (
                <span className="block text-[10.5px] text-muted-2">{formatDateTime(platform.lastRun.finished_at)}</span>
              )}
            </span>
          </li>
        </ul>

        <p className="text-[10.5px] leading-relaxed text-muted-2">{probe.detail}</p>
      </div>
    </section>
  );
}

export default function Sources() {
  const { data, loading, error, refresh } = useApi((options) => api.sources(options), []);
  const [form, setForm] = useState({ platform: 'bms', format: 'csv', content: '' });
  const [preview, setPreview] = useState(null);
  const [busy, setBusy] = useState('');
  const [message, setMessage] = useState(null);

  const runPreview = async () => {
    setBusy('preview');
    setMessage(null);
    setPreview(null);
    try {
      const result = await api.importPreview(form);
      setPreview(result);
      if (!result.committable) setMessage({ type: 'error', text: 'No usable rows found. Check the errors below.' });
    } catch (previewError) {
      setMessage({ type: 'error', text: previewError.message });
    } finally {
      setBusy('');
    }
  };

  const runCommit = async () => {
    setBusy('commit');
    setMessage(null);
    try {
      const result = await api.importCommit(form);
      setPreview(null);
      setForm({ ...form, content: '' });
      setMessage({
        type: 'success',
        text: `Imported ${formatNumber(result.shows)} shows (${formatNumber(result.inserted)} new, ${formatNumber(result.updated)} updated) as run #${result.runId}.`,
      });
      refresh();
    } catch (commitError) {
      setMessage({ type: 'error', text: commitError.message });
    } finally {
      setBusy('');
    }
  };

  if (loading) {
    return (
      <>
        <PageHeader title="Sources & import" description="Checking both providers…" />
        <div className="grid gap-4 lg:grid-cols-2">
          <div className="card h-64">
            <LoadingBlock rows={4} />
          </div>
          <div className="card h-64">
            <LoadingBlock rows={4} />
          </div>
        </div>
      </>
    );
  }

  if (error) {
    return (
      <>
        <PageHeader title="Sources & import" />
        <div className="card">
          <ErrorBlock error={error} onRetry={refresh} />
        </div>
      </>
    );
  }

  return (
    <>
      <PageHeader
        title="Sources & import"
        description="What each provider exposes to this collector right now, and the manual import for anything it does not. Probes are read-only and cached for ten minutes."
        actions={
          <button type="button" className="btn" onClick={refresh}>
            <RefreshCw className="size-3.5" aria-hidden="true" /> Re-check sources
          </button>
        }
      />

      <div className="grid gap-4 lg:grid-cols-2">
        {data.platforms.map((platform) => (
          <PlatformCard key={platform.code} platform={platform} />
        ))}
      </div>

      <section className="card mt-4">
        <div className="card-header">
          <div>
            <h2 className="card-title flex items-center gap-2">
              <ClipboardPaste className="size-4 text-brand" aria-hidden="true" /> Manual import
            </h2>
            <p className="card-subtitle mt-0.5">
              Paste rows you can see in a normal browsing session. Every row is validated against the Kerala geography;
              nothing is filled in for you.
            </p>
          </div>
          <Badge tone="neutral">{data.import.formats.join(' / ')}</Badge>
        </div>

        <div className="p-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block">
              <span className="label">Platform</span>
              <select className="select" value={form.platform} onChange={(event) => setForm({ ...form, platform: event.target.value })}>
                <option value="bms">BookMyShow</option>
                <option value="district">District</option>
              </select>
            </label>
            <label className="block">
              <span className="label">Format</span>
              <select className="select" value={form.format} onChange={(event) => setForm({ ...form, format: event.target.value })}>
                <option value="csv">CSV (one row per show)</option>
                <option value="json">JSON (feed shape)</option>
              </select>
            </label>
          </div>

          <label className="mt-3 block">
            <span className="label">Rows</span>
            <textarea
              className="textarea font-mono text-[11px]"
              rows={8}
              value={form.content}
              onChange={(event) => setForm({ ...form, content: event.target.value })}
              placeholder={form.format === 'csv' ? data.import.template : '[{"movie":"…","theatre":"…","city":"…","date":"2026-12-05","showtimes":[{"time":"18:30","price":210}]}]'}
              spellCheck="false"
            />
          </label>

          <div className="mt-3 flex flex-wrap items-center gap-2">
            <button type="button" className="btn btn-primary" disabled={busy !== '' || !form.content.trim()} onClick={runPreview}>
              <ClipboardPaste className="size-3.5" aria-hidden="true" /> Preview
            </button>
            <button type="button" className="btn" disabled={!preview?.committable || busy !== ''} onClick={runCommit}>
              <Upload className="size-3.5" aria-hidden="true" /> Commit import
            </button>
            <button type="button" className="btn btn-ghost" onClick={() => setForm({ ...form, content: data.import.template })}>
              Use CSV template
            </button>
            {busy && <InlineSpinner label={busy === 'commit' ? 'Importing…' : 'Checking rows…'} />}
          </div>

          <p className="mt-2 text-[11px] leading-relaxed text-muted-2">
            CSV columns: <span className="font-mono">{data.import.columns.join(', ')}</span>. Dates accept
            YYYY-MM-DD or DD/MM/YYYY; times accept 18:30 or 6:30 PM; prices accept ₹210. District is inferred from the
            city when omitted.
          </p>

          {message && (
            <p
              className={`mt-3 flex items-start gap-2 rounded-lg border px-3 py-2 text-[11px] ${
                message.type === 'error'
                  ? 'border-negative/30 bg-negative/10 text-negative'
                  : 'border-positive/30 bg-positive/10 text-positive'
              }`}
              role="status"
            >
              {message.type === 'error' ? (
                <AlertCircle className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
              ) : (
                <CheckCircle2 className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
              )}
              {message.text}
            </p>
          )}

          {preview && (
            <div className="mt-4 overflow-x-auto rounded-xl border border-line">
              <table className="min-w-full text-left text-[11px]">
                <thead className="bg-panel-2/60 text-[10.5px] tracking-wide text-muted uppercase">
                  <tr>
                    <th className="px-3 py-2">Movie</th>
                    <th className="px-3 py-2">Theatre</th>
                    <th className="px-3 py-2">City / district</th>
                    <th className="px-3 py-2">Date</th>
                    <th className="px-3 py-2">Format</th>
                    <th className="px-3 py-2">Shows</th>
                    <th className="px-3 py-2">Prices</th>
                  </tr>
                </thead>
                <tbody>
                  {preview.preview.map((row, index) => (
                    <tr key={`${row.movie}-${row.theatre}-${row.date}-${index}`} className="border-t border-line-soft">
                      <td className="px-3 py-2 text-ink-text">{row.movie}</td>
                      <td className="px-3 py-2 text-muted">{row.theatre}</td>
                      <td className="px-3 py-2 text-muted">
                        {row.city} · {row.district}
                      </td>
                      <td className="px-3 py-2 font-mono">{row.date}</td>
                      <td className="px-3 py-2">{row.format || '—'}</td>
                      <td className="px-3 py-2">{row.showtimes}</td>
                      <td className="px-3 py-2 font-mono">{row.prices.length ? row.prices.join(', ') : '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <div className="flex flex-wrap items-center gap-3 border-t border-line bg-panel-2/30 px-3 py-2 text-[11px] text-muted">
                <span className="flex items-center gap-1">
                  <CheckCircle2 className="size-3.5 text-positive" aria-hidden="true" />
                  {formatNumber(preview.items)} items · {formatNumber(preview.showtimes)} showtimes from {formatNumber(preview.rows)} rows
                </span>
                {preview.errors.length > 0 && (
                  <span className="flex items-center gap-1 text-negative">
                    <XCircle className="size-3.5" aria-hidden="true" />
                    {formatNumber(preview.errors.length)} rejected
                  </span>
                )}
              </div>
              {preview.errors.length > 0 && (
                <ul className="space-y-1 border-t border-line bg-negative/5 px-3 py-2 text-[11px] text-negative">
                  {preview.errors.slice(0, 8).map((entry, index) => (
                    <li key={index}>{entry.message}</li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </div>
      </section>

      <section className="card mt-4">
        <div className="card-header">
          <div>
            <h2 className="card-title flex items-center gap-2">
              <ShieldAlert className="size-4 text-amber-300" aria-hidden="true" /> What this collector will not do
            </h2>
            <p className="card-subtitle mt-0.5">These limits are enforced in code, not just documented.</p>
          </div>
        </div>
        <ul className="grid gap-2 p-4 text-[11px] leading-relaxed text-muted md:grid-cols-2">
          <li className="rounded-lg border border-line-soft bg-panel-2/30 px-3 py-2">
            <span className="font-semibold text-ink-text">No challenge solving.</span> A bot challenge or CAPTCHA ends
            the run with a recorded reason.
          </li>
          <li className="rounded-lg border border-line-soft bg-panel-2/30 px-3 py-2">
            <span className="font-semibold text-ink-text">No impersonation or proxies.</span> Requests use one honest user
            agent from this server, with a delay between pages.
          </li>
          <li className="rounded-lg border border-line-soft bg-panel-2/30 px-3 py-2">
            <span className="font-semibold text-ink-text">No bookmarklets or desktop automation.</span> Nothing drives a
            signed-in browser session.
          </li>
          <li className="rounded-lg border border-line-soft bg-panel-2/30 px-3 py-2">
            <span className="font-semibold text-ink-text">No invented values.</span> A missing price, seat count or format
            is stored as NULL and shown as “—”.
          </li>
        </ul>
        <div className="flex items-center gap-2 border-t border-line-soft px-4 py-3 text-[11px] text-muted-2">
          <Clock3 className="size-3.5" aria-hidden="true" />
          Probes cached 10 minutes · collection runs every {data.dataMode === 'live' ? '2' : '2'} hours (configurable in
          Settings)
          <Cable className="ml-auto size-3.5" aria-hidden="true" />
        </div>
      </section>
    </>
  );
}
