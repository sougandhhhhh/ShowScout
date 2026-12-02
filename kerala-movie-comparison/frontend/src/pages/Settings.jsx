import { useEffect, useState } from 'react';
import {
  Building2,
  Cable,
  Check,
  Clock3,
  KeyRound,
  Link2,
  MapPinned,
  Merge,
  Plus,
  Save,
  Search,
  ShieldCheck,
  Split,
  Trash2,
} from 'lucide-react';
import PageHeader from '../components/PageHeader.jsx';
import { Badge } from '../components/Badge.jsx';
import { ErrorBlock, InlineSpinner, LoadingBlock } from '../components/States.jsx';
import { useApi } from '../hooks/useApi.js';
import { clearMetaCache } from '../hooks/useMeta.js';
import { api, getAdminKey, setAdminKey } from '../services/api.js';
import { formatNumber } from '../services/format.js';

const METHODS = [
  { value: 'live', label: 'Live public pages (district: supported, bms: blocked)' },
  { value: 'demo', label: 'Demo fixtures (fictional)' },
  { value: 'json', label: 'Authorized JSON feed' },
  { value: 'html', label: 'Authorized static HTML (Cheerio)' },
  { value: 'browser', label: 'Authorized rendered page (Playwright)' },
  { value: 'crawlee', label: 'Authorized crawl (Crawlee)' },
];

function Toast({ message }) {
  if (!message) return null;
  return (
    <p
      className={`mb-4 flex items-start gap-2 rounded-xl border px-3 py-2 text-[11px] ${
        message.type === 'error' ? 'border-negative/30 bg-negative/10 text-negative' : 'border-positive/30 bg-positive/10 text-positive'
      }`}
      role="status"
    >
      <Check className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
      {message.text}
    </p>
  );
}

function AliasManager({ onChanged, notify }) {
  const [kind, setKind] = useState('theatre');
  const [busy, setBusy] = useState('');
  const [manual, setManual] = useState({ platform: 'district', rawName: '', search: '', city: '', targetId: '' });

  const pending = useApi((options) => api.aliases({ kind, pending: '1' }, options), [kind]);
  const candidates = useApi(
    (options) => api.aliasCandidates({ kind, search: manual.search, city: manual.city || undefined }, options),
    [manual.search, manual.city, kind],
    { enabled: manual.search.trim().length >= 2 },
  );

  const confirm = async (alias, targetId) => {
    setBusy(`confirm-${alias.id}`);
    try {
      await api.confirmAlias({ aliasId: alias.id, targetId, kind });
      pending.refresh();
      onChanged?.();
      notify({ type: 'success', text: 'Alias updated. Showtimes were re-pointed where possible.' });
    } catch (error) {
      notify({ type: 'error', text: error.message });
    } finally {
      setBusy('');
    }
  };

  const remove = async (alias) => {
    setBusy(`delete-${alias.id}`);
    try {
      await api.deleteAlias(alias.id, kind);
      pending.refresh();
      onChanged?.();
      notify({ type: 'success', text: 'Alias deleted.' });
    } catch (error) {
      notify({ type: 'error', text: error.message });
    } finally {
      setBusy('');
    }
  };

  const link = async (event) => {
    event.preventDefault();
    if (!manual.targetId) {
      notify({ type: 'error', text: 'Choose a target record from the search results first.' });
      return;
    }
    setBusy('link');
    try {
      await api.createAlias({
        kind,
        platform: manual.platform,
        rawName: manual.rawName,
        targetId: Number(manual.targetId),
        city: manual.city || null,
      });
      setManual({ ...manual, rawName: '', search: '', targetId: '' });
      pending.refresh();
      onChanged?.();
      notify({ type: 'success', text: 'Alias linked manually.' });
    } catch (error) {
      notify({ type: 'error', text: error.message });
    } finally {
      setBusy('');
    }
  };

  return (
    <section className="card">
      <div className="card-header">
        <div>
          <h2 className="card-title flex items-center gap-2">
            <Merge className="size-4 text-brand" aria-hidden="true" /> Alias management
          </h2>
          <p className="card-subtitle mt-0.5">
            Uncertain matches are never merged automatically. Confirm a merge here, or keep the records separate.
          </p>
        </div>
        <div className="flex gap-1">
          <button type="button" className={`btn ${kind === 'theatre' ? 'btn-primary' : ''}`} onClick={() => setKind('theatre')}>
            Theatres
          </button>
          <button type="button" className={`btn ${kind === 'movie' ? 'btn-primary' : ''}`} onClick={() => setKind('movie')}>
            Movies
          </button>
        </div>
      </div>

      <div className="p-4">
        {pending.loading && <LoadingBlock rows={3} />}
        {pending.error && <ErrorBlock error={pending.error} onRetry={pending.refresh} />}

        {pending.data && !pending.data.items.length && (
          <p className="rounded-lg border border-line-soft bg-panel-2/50 px-3 py-3 text-[11px] text-muted">
            No pending {kind} matches. Fuzzy candidates below the auto-merge threshold appear here for review.
          </p>
        )}

        {pending.data?.items?.length > 0 && (
          <div className="space-y-2">
            {pending.data.items.map((alias) => (
              <div key={alias.id} className="rounded-xl border border-line bg-panel-2/40 p-3">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <p className="text-xs font-medium text-ink-text">
                      {alias.rawName}{' '}
                      <Badge tone={alias.platform === 'bms' ? 'bms' : 'district'}>{alias.platform === 'bms' ? 'BMS' : 'District'}</Badge>
                      <span className="ml-1 font-mono text-[11px] text-amber-300">{Math.round(alias.confidence * 100)}%</span>
                    </p>
                    <p className="mt-1 text-[11px] text-muted">
                      Stored as “{alias.matchedName}”
                      {alias.matchedCity ? ` · ${alias.matchedCity}` : ''}
                      {alias.matchedLanguage ? ` · ${alias.matchedLanguage}` : ''}
                    </p>
                    {alias.suggestedName && (
                      <p className="mt-1 text-[11px] text-muted">
                        Suggested match: <span className="text-ink-text">{alias.suggestedName}</span>
                        {alias.suggestedCity ? ` · ${alias.suggestedCity}` : ''}
                      </p>
                    )}
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    {alias.suggestedId && (
                      <button
                        type="button"
                        className="btn btn-primary"
                        disabled={busy === `confirm-${alias.id}`}
                        onClick={() => confirm(alias, alias.suggestedId)}
                      >
                        <Merge className="size-3.5" aria-hidden="true" /> Merge into suggestion
                      </button>
                    )}
                    <button
                      type="button"
                      className="btn"
                      disabled={busy === `confirm-${alias.id}`}
                      onClick={() => confirm(alias, alias.entityId)}
                    >
                      <Split className="size-3.5" aria-hidden="true" /> Keep separate
                    </button>
                    <button
                      type="button"
                      className="btn btn-danger"
                      disabled={busy === `delete-${alias.id}`}
                      onClick={() => remove(alias)}
                      aria-label={`Delete alias ${alias.rawName}`}
                    >
                      <Trash2 className="size-3.5" aria-hidden="true" />
                    </button>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}

        <form className="mt-5 border-t border-line-soft pt-4" onSubmit={link}>
          <p className="mb-2 flex items-center gap-1.5 text-[11px] font-semibold tracking-wide text-muted uppercase">
            <Link2 className="size-3.5" aria-hidden="true" /> Link a {kind} name manually
          </p>
          <div className="grid gap-3 md:grid-cols-4">
            <label className="block">
              <span className="label">Platform</span>
              <select className="select" value={manual.platform} onChange={(event) => setManual({ ...manual, platform: event.target.value })}>
                <option value="district">District</option>
                <option value="bms">BookMyShow</option>
              </select>
            </label>
            <label className="block">
              <span className="label">Platform name (as listed)</span>
              <input
                className="input"
                value={manual.rawName}
                onChange={(event) => setManual({ ...manual, rawName: event.target.value })}
                placeholder={kind === 'theatre' ? 'e.g. Lulu PVR' : 'e.g. Movie title variant'}
                required
              />
            </label>
            <label className="block">
              <span className="label">Find canonical record</span>
              <span className="relative block">
                <Search className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-2" aria-hidden="true" />
                <input
                  className="input pl-8"
                  value={manual.search}
                  onChange={(event) => setManual({ ...manual, search: event.target.value })}
                  placeholder="Type at least 2 characters"
                />
              </span>
            </label>
            <label className="block">
              <span className="label">Target</span>
              <select className="select" value={manual.targetId} onChange={(event) => setManual({ ...manual, targetId: event.target.value })}>
                <option value="">Select a record</option>
                {(candidates.data?.items || []).map((candidate) => (
                  <option key={candidate.id} value={candidate.id}>
                    {candidate.name}
                    {candidate.city ? ` · ${candidate.city}` : ''}
                    {candidate.language ? ` · ${candidate.language}` : ''}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <div className="mt-3 flex items-center gap-2">
            <button type="submit" className="btn btn-primary" disabled={busy === 'link'}>
              <Save className="size-3.5" aria-hidden="true" /> Save alias
            </button>
            {busy === 'link' && <InlineSpinner label="Saving…" />}
            {manual.search.trim().length >= 2 && !candidates.data?.items?.length && (
              <span className="text-[11px] text-muted">No canonical {kind} matches that search.</span>
            )}
          </div>
        </form>
      </div>
    </section>
  );
}

export default function Settings() {
  const { data, loading, error, refresh } = useApi((options) => api.settings(options), []);
  const [form, setForm] = useState(null);
  const [message, setMessage] = useState(null);
  const [busy, setBusy] = useState('');
  const [adminKey, setAdminKeyState] = useState(getAdminKey());
  const [city, setCity] = useState({ name: '', district: '' });

  useEffect(() => {
    if (!data) return;
    setForm({
      intervalHours: data.settings.collectionIntervalHours,
      paused: data.settings.schedulerPaused,
      bmsMethod: data.settings.connectorBmsMethod,
      districtMethod: data.settings.connectorDistrictMethod,
      autoMerge: data.settings.matchingAutoMergeThreshold,
      suggestion: data.settings.matchingSuggestionThreshold,
    });
    setCity((previous) => ({ ...previous, district: previous.district || data.districts?.[0]?.name || '' }));
  }, [data]);

  const save = async (patch, successText) => {
    setBusy('save');
    setMessage(null);
    try {
      await api.updateSettings(patch);
      clearMetaCache();
      refresh();
      setMessage({ type: 'success', text: successText });
    } catch (saveError) {
      setMessage({ type: 'error', text: saveError.message });
    } finally {
      setBusy('');
    }
  };

  const addCity = async (event) => {
    event.preventDefault();
    setBusy('city');
    setMessage(null);
    try {
      await api.addCity({ name: city.name, district: city.district });
      setCity({ ...city, name: '' });
      clearMetaCache();
      refresh();
      setMessage({ type: 'success', text: 'City mapping added.' });
    } catch (cityError) {
      setMessage({ type: 'error', text: cityError.message });
    } finally {
      setBusy('');
    }
  };

  if (loading) {
    return (
      <>
        <PageHeader title="Settings" description="Loading schedule, connectors and geography…" />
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
        <PageHeader title="Settings" />
        <div className="card">
          <ErrorBlock error={error} onRetry={refresh} />
        </div>
      </>
    );
  }

  const scheduler = data.scheduler;

  return (
    <>
      <PageHeader
        title="Settings"
        description="Scheduling, connector configuration, Kerala geography and manual alias management. All writes require an admin key outside localhost."
        actions={<Badge tone={data.security.adminKeyConfigured ? 'success' : 'warning'}>
          {data.security.adminKeyConfigured ? 'Admin key configured' : 'Loopback-only admin'}
        </Badge>}
      />

      <Toast message={message} />

      <div className="grid gap-4 xl:grid-cols-2">
        <section className="card">
          <div className="card-header">
            <div>
              <h2 className="card-title flex items-center gap-2">
                <KeyRound className="size-4 text-brand" aria-hidden="true" /> Admin key
              </h2>
              <p className="card-subtitle mt-0.5">Stored in this browser session only. Never sent to any other origin.</p>
            </div>
          </div>
          <div className="p-4">
            <label className="block">
              <span className="label">ADMIN_API_KEY</span>
              <input
                type="password"
                className="input"
                value={adminKey}
                onChange={(event) => setAdminKeyState(event.target.value)}
                placeholder="Paste the key configured on the server"
                autoComplete="off"
              />
            </label>
            <div className="mt-3 flex items-center gap-2">
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => {
                  setAdminKey(adminKey.trim());
                  setMessage({ type: 'success', text: adminKey.trim() ? 'Admin key stored for this session.' : 'Admin key cleared.' });
                }}
              >
                <ShieldCheck className="size-3.5" aria-hidden="true" /> Use key
              </button>
              <button
                type="button"
                className="btn"
                onClick={() => {
                  setAdminKey('');
                  setAdminKeyState('');
                  setMessage({ type: 'success', text: 'Admin key cleared.' });
                }}
              >
                Clear
              </button>
            </div>
            <p className="mt-3 text-[11px] leading-relaxed text-muted">
              {data.security.localAdminAllowed
                ? 'Local development: loopback requests are accepted without a key. Set ADMIN_API_KEY before exposing the API.'
                : 'This server requires ADMIN_API_KEY for every administrative write.'}
            </p>
          </div>
        </section>

        <section className="card">
          <div className="card-header">
            <div>
              <h2 className="card-title flex items-center gap-2">
                <Clock3 className="size-4 text-brand" aria-hidden="true" /> Collection schedule
              </h2>
              <p className="card-subtitle mt-0.5">
                {scheduler.cronExpression} · {scheduler.timezone} · next {scheduler.nextRunAt ? new Date(scheduler.nextRunAt).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' }) : 'paused'}
              </p>
            </div>
            <Badge tone={scheduler.paused ? 'warning' : 'success'}>{scheduler.paused ? 'Paused' : 'Active'}</Badge>
          </div>
          <div className="p-4">
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="block">
                <span className="label">Interval (hours)</span>
                <select
                  className="select"
                  value={form?.intervalHours ?? 2}
                  onChange={(event) => setForm({ ...form, intervalHours: Number(event.target.value) })}
                >
                  {[1, 2, 3, 4, 6, 8, 12, 24].map((hours) => (
                    <option key={hours} value={hours}>
                      Every {hours} hour{hours === 1 ? '' : 's'}
                    </option>
                  ))}
                </select>
              </label>
              <label className="block">
                <span className="label">Auto-merge threshold</span>
                <select
                  className="select"
                  value={form?.autoMerge ?? 0.92}
                  onChange={(event) => setForm({ ...form, autoMerge: Number(event.target.value) })}
                >
                  {[0.8, 0.85, 0.9, 0.92, 0.95, 0.98, 1].map((value) => (
                    <option key={value} value={value}>
                      {Math.round(value * 100)}% confidence
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <button
                type="button"
                className="btn btn-primary"
                disabled={busy === 'save'}
                onClick={() => save({ collectionIntervalHours: form.intervalHours, matchingAutoMergeThreshold: form.autoMerge }, 'Schedule updated.')}
              >
                <Save className="size-3.5" aria-hidden="true" /> Save schedule
              </button>
              <button
                type="button"
                className="btn"
                disabled={busy === 'save'}
                onClick={() => save({ schedulerPaused: !scheduler.paused }, scheduler.paused ? 'Schedule resumed.' : 'Schedule paused.')}
              >
                {scheduler.paused ? 'Resume' : 'Pause'}
              </button>
              {busy === 'save' && <InlineSpinner label="Saving…" />}
            </div>
            <p className="mt-3 text-[11px] leading-relaxed text-muted">
              Runs never overlap: a platform already collecting is skipped. Failures retry with exponential backoff before a run is
              marked failed, and identical snapshots are not re-ingested.
            </p>
          </div>
        </section>
      </div>

      <section className="card mt-4">
        <div className="card-header">
          <div>
            <h2 className="card-title flex items-center gap-2">
              <Cable className="size-4 text-brand" aria-hidden="true" /> Platform connectors
            </h2>
            <p className="card-subtitle mt-0.5">
              Each connector retrieves data independently. Endpoints and selectors are operator-supplied — nothing is guessed or bypassed.
            </p>
          </div>
        </div>
        <div className="grid gap-4 p-4 lg:grid-cols-2">
          {data.connectors.map((connector) => (
            <div key={connector.platform} className="rounded-xl border border-line bg-panel-2/40 p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs font-semibold text-ink-text">{connector.name}</p>
                <Badge tone={connector.mode === 'demo' ? 'warning' : 'success'}>{connector.mode === 'demo' ? 'DEMO' : 'LIVE'}</Badge>
              </div>
              <label className="mt-3 block">
                <span className="label">Retrieval method</span>
                <select
                  className="select"
                  value={connector.platform === 'bms' ? form?.bmsMethod : form?.districtMethod}
                  onChange={(event) =>
                    setForm(
                      connector.platform === 'bms'
                        ? { ...form, bmsMethod: event.target.value }
                        : { ...form, districtMethod: event.target.value },
                    )
                  }
                >
                  {METHODS.map((method) => (
                    <option key={method.value} value={method.value}>
                      {method.label}
                    </option>
                  ))}
                </select>
              </label>
              <ul className="mt-3 space-y-1 text-[11px] text-muted">
                <li className="flex items-center justify-between">
                  <span>JSON feed URL</span>
                  <span className={connector.details.feedUrlConfigured ? 'text-positive' : 'text-muted-2'}>
                    {connector.details.feedUrlConfigured ? 'configured' : 'not set'}
                  </span>
                </li>
                <li className="flex items-center justify-between">
                  <span>Local export file</span>
                  <span className={connector.details.feedFileConfigured ? 'text-positive' : 'text-muted-2'}>
                    {connector.details.feedFileConfigured ? 'configured' : 'not set'}
                  </span>
                </li>
                <li className="flex items-center justify-between">
                  <span>HTML selector</span>
                  <span className={connector.details.htmlSelectorConfigured ? 'text-positive' : 'text-muted-2'}>
                    {connector.details.htmlSelectorConfigured ? 'configured' : 'not set'}
                  </span>
                </li>
                <li className="flex items-center justify-between">
                  <span>Rate limit / timeout</span>
                  <span className="font-mono">
                    {connector.details.rateLimitMs} ms / {connector.details.timeoutMs} ms
                  </span>
                </li>
              </ul>
            </div>
          ))}
        </div>
        <div className="border-t border-line-soft px-4 py-3">
          <button
            type="button"
            className="btn btn-primary"
            disabled={busy === 'save'}
            onClick={() =>
              save(
                { connectorBmsMethod: form.bmsMethod, connectorDistrictMethod: form.districtMethod },
                'Connector methods updated. The next collection run uses them.',
              )
            }
          >
            <Save className="size-3.5" aria-hidden="true" /> Save connectors
          </button>
          <p className="mt-2 text-[11px] leading-relaxed text-muted">
            html / browser / crawlee require the authorized URL and selector to be set in <span className="font-mono">backend/.env</span>.
            Switching to a method without configuration makes that platform's run fail visibly in the collection history — it never
            fabricates data.
          </p>
        </div>
      </section>

      <section className="card mt-4">
        <div className="card-header">
          <div>
            <h2 className="card-title flex items-center gap-2">
              <MapPinned className="size-4 text-brand" aria-hidden="true" /> Districts and cities
            </h2>
            <p className="card-subtitle mt-0.5">City and district are stored separately. The base mapping lives in config/kerala.json.</p>
          </div>
          <Badge tone="neutral">{formatNumber(data.districts.length)} districts</Badge>
        </div>
        <div className="grid gap-4 p-4 lg:grid-cols-[1.2fr_1fr]">
          <div className="max-h-64 space-y-1 overflow-y-auto scrollbar-thin pr-1">
            {data.districts.map((district) => (
              <div key={district.name} className="flex items-center justify-between rounded-lg border border-line-soft bg-panel-2/30 px-3 py-2">
                <span className="flex items-center gap-2 text-[11px] font-medium text-ink-text">
                  <Building2 className="size-3.5 text-muted" aria-hidden="true" /> {district.name}
                </span>
                <span className="text-[11px] text-muted">{district.cities.length} cities</span>
              </div>
            ))}
          </div>
          <form onSubmit={addCity} className="rounded-xl border border-line bg-panel-2/40 p-3">
            <p className="mb-2 text-[11px] font-semibold tracking-wide text-muted uppercase">Add a city mapping</p>
            <label className="block">
              <span className="label">District</span>
              <select className="select" value={city.district} onChange={(event) => setCity({ ...city, district: event.target.value })}>
                {data.districts.map((district) => (
                  <option key={district.name} value={district.name}>
                    {district.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="mt-2 block">
              <span className="label">City / town</span>
              <input
                className="input"
                value={city.name}
                onChange={(event) => setCity({ ...city, name: event.target.value })}
                placeholder="e.g. Chavakkad"
                required
              />
            </label>
            <button type="submit" className="btn btn-primary mt-3 w-full" disabled={busy === 'city'}>
              <Plus className="size-3.5" aria-hidden="true" /> Add city
            </button>
          </form>
        </div>
      </section>

      <div className="mt-4">
        <AliasManager onChanged={refresh} notify={setMessage} />
      </div>
    </>
  );
}
