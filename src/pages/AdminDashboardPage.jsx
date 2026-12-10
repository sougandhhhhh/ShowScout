import React, { useEffect, useState } from 'react';
import { ArrowRight, Check, Info, Zap } from 'lucide-react';
import { getBmsMonitorStatus, getBmsScraperLogs, getBmsScraperStatus, importBmsMonitorFeed, runBmsScraper, syncBmsMonitor } from '../api.ts';
import { minutesAgo } from '@showscout/shared';
import { districtLabel } from '../regions.js';
import { PUBLIC_CITIES } from '../seo.js';

function localLink(navigate, url) {
  return (event) => {
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    navigate(url);
  };
}

export default function AdminDashboardPage({ navigate, city, onOpenLocation, onOpenSearch, theme = 'light', mobileMenu, setMobileMenu, notify, toast, SiteHeader, SiteFooter }) {

  const [status, setStatus] = useState(null);
  const [scraperHealth, setScraperHealth] = useState(null);
  const [scraperLogs, setScraperLogs] = useState(null);
  const [showLogs, setShowLogs] = useState(false);
  const [selectedDistrict, setSelectedDistrict] = useState('thiruvananthapuram');
  const [adminSecret, setAdminSecret] = useState('');
  const [loading, setLoading] = useState(true);
  const [syncing, setSyncing] = useState(false);
  const [importing, setImporting] = useState(false);
  const [importFormat, setImportFormat] = useState('json');
  const [importText, setImportText] = useState('');
  const [message, setMessage] = useState('');

  async function refreshStatus(secretOverride = adminSecret) {
    setLoading(true);
    const authOpts = secretOverride ? { adminSecret: secretOverride } : {};
    try {
      const [monRes, scrRes] = await Promise.allSettled([
        getBmsMonitorStatus(authOpts),
        getBmsScraperStatus(authOpts),
      ]);
      if (monRes.status === 'fulfilled') {
        setStatus(monRes.value.data);
      }
      if (scrRes.status === 'fulfilled') {
        setScraperHealth(scrRes.value.data || null);
      }
      if (monRes.status === 'rejected' && scrRes.status === 'rejected') {
        throw monRes.reason;
      }
      setMessage('');
    } catch (err) {
      setMessage(err instanceof Error ? err.message : 'Failed to load BookMyShow Monitor status');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    refreshStatus('');
  }, []);

  async function handleScraperCollect(mode, districtSlug = null) {
    setSyncing(true);
    setMessage('');
    const authOpts = adminSecret ? { adminSecret } : {};
    try {
      const payload = districtSlug ? { mode, district: districtSlug } : { mode };
      const res = await runBmsScraper(payload, authOpts);
      if (res.data) setScraperHealth(res.data);
      await refreshStatus();
      const summaryMsg = districtSlug
        ? `BookMyShow ${mode} collection finished for ${districtSlug}`
        : `BookMyShow ${mode} collection completed`;
      setMessage(summaryMsg);
      notify(summaryMsg);
    } catch (err) {
      setMessage(err instanceof Error ? err.message : 'Scraper run failed (falling back to monitor if cloud-hosted)');
    } finally {
      setSyncing(false);
    }
  }

  async function handleToggleLogs() {
    if (showLogs) {
      setShowLogs(false);
      return;
    }
    try {
      const res = await getBmsScraperLogs(adminSecret ? { adminSecret } : {});
      setScraperLogs(res.data || { jobs: [], errors: [] });
      setShowLogs(true);
    } catch (err) {
      setMessage(err instanceof Error ? err.message : 'Failed to fetch scraper logs');
    }
  }

  async function handleManualSync() {
    setSyncing(true);
    setMessage('');
    try {
      const res = await syncBmsMonitor(adminSecret ? { adminSecret } : {});
      setStatus(res.data);
      if (res.sync?.ok) {
        const msg = res.sync.duplicate
          ? `BookMyShow synced (snapshot unchanged, ${res.sync.fetched} shows)`
          : `BookMyShow synced ${res.sync.fetched} shows`;
        setMessage(msg);
        notify(msg);
      } else {
        setMessage(res.sync?.error || `Sync status: ${res.sync?.status}`);
      }
    } catch (err) {
      setMessage(err instanceof Error ? err.message : 'Manual sync failed');
    } finally {
      setSyncing(false);
    }
  }

  async function handleImport(event) {
    event.preventDefault();
    if (!importText.trim()) return;
    setImporting(true);
    setMessage('');
    try {
      const res = await importBmsMonitorFeed(
        { format: importFormat, payload: importText },
        adminSecret ? { adminSecret } : {},
      );
      setStatus(res.data);
      if (res.imported.shows > 0) {
        const summary = `Imported ${res.imported.shows} BookMyShow shows across ${res.imported.theatres} theatres (${res.imported.movies} movies).`;
        setMessage(summary);
        notify('BookMyShow feed imported');
      } else {
        setMessage(`No usable BookMyShow shows imported (0 accepted, ${res.imported.rejectedCount} rejected).`);
      }
    } catch (err) {
      setMessage(err instanceof Error ? err.message : 'Import failed');
    } finally {
      setImporting(false);
    }
  }

  return (
    <div className={`app stitch-page admin-screen ${theme}`}>
      <SiteHeader path="/admin" navigate={navigate} city={city} onOpenLocation={onOpenLocation} onOpenSearch={onOpenSearch} resolved={theme} mobileMenu={mobileMenu} setMobileMenu={setMobileMenu} />
      <main className="stitch-main">
        <section className="stitch-shell">
          <div className="stitch-hero">
            <div className="stitch-hero-content">
              <span className="editorial-kicker">Provider administration</span>
              <h1>BookMyShow <em>Monitor</em> Admin.</h1>
              <p>Manage authorized BookMyShow-Monitor synchronization, inspect 14-district coverage, track failures, and upload manual authorized exports without bypassing Cloudflare.</p>
              <div className="movie-detail-actions" style={{ marginTop: 18, flexWrap: 'wrap', gap: 10 }}>
                <button type="button" className="primary-button" disabled={syncing} onClick={() => handleScraperCollect('full')}>
                  <Zap size={16} />
                  <span>{syncing ? 'Collectingâ€¦' : 'Start Full Collection (All 14)'}</span>
                </button>
                <button type="button" className="secondary-button" disabled={syncing} onClick={() => handleScraperCollect('showtimes')}>
                  <span>Refresh Showtimes</span>
                </button>
                <button type="button" className="secondary-button" disabled={syncing} onClick={() => handleScraperCollect('retry-failed')}>
                  <span>Retry Failed Jobs</span>
                </button>
                <button type="button" className="secondary-button" disabled={syncing} onClick={handleManualSync}>
                  <span>Sync Monitor API</span>
                </button>
                <button type="button" className="secondary-button" disabled={loading} onClick={() => refreshStatus()}>
                  <span>{loading ? 'Refreshingâ€¦' : 'Refresh Status'}</span>
                </button>
                <button type="button" className="secondary-button" onClick={handleToggleLogs}>
                  <span>{showLogs ? 'Hide Logs' : 'View Logs'}</span>
                </button>
              </div>
              <div style={{ display: 'flex', gap: 10, alignItems: 'center', marginTop: 12, flexWrap: 'wrap' }}>
                <select aria-label="Select district to refresh" value={selectedDistrict} onChange={(e) => setSelectedDistrict(e.target.value)}>
                  {(scraperHealth?.districts || PUBLIC_CITIES).map((d) => {
                    const slug = d.districtSlug || d.slug;
                    const label = d.district;
                    return <option key={slug} value={slug}>{label}</option>;
                  })}
                </select>
                <button type="button" className="secondary-button" disabled={syncing} onClick={() => handleScraperCollect('full', selectedDistrict)}>
                  <span>Refresh Selected District</span>
                </button>
              </div>
            </div>
          </div>
        </section>

        <section className="stitch-section">
          {message && (
            <div className="continue-banner" role="status" aria-live="polite" style={{ marginBottom: 18 }}>
              <div className="continue-banner-copy">
                <Info size={16} />
                <span>{message}</span>
              </div>
            </div>
          )}

          {scraperHealth && (
            <>
              <div className="admin-kpi-grid" style={{ marginBottom: 20 }}>
                <div className="movie-detail-panel">
                  <span className="editorial-kicker">14-District Scraper Status</span>
                  <h2 style={{ marginTop: 6 }}>{scraperHealth.currentJob?.status || 'idle'} Â· {scraperHealth.operationalDistrictsCount ?? 0}/14 operational</h2>
                  <p style={{ margin: '4px 0 0', fontSize: 13 }}>
                    Last successful collection: {scraperHealth.lastSuccessfulSyncAt ? minutesAgo(scraperHealth.lastSuccessfulSyncAt) : 'Never'}
                  </p>
                </div>
                <div className="movie-detail-panel">
                  <span className="editorial-kicker">SQLite Catalog Totals</span>
                  <h2 className="tabular-nums" style={{ marginTop: 6 }}>{scraperHealth.discoveredMoviesCount ?? 0} movies Â· {scraperHealth.discoveredTheatresCount ?? 0} theatres</h2>
                  <p className="tabular-nums" style={{ margin: '4px 0 0', fontSize: 13 }}>
                    {scraperHealth.collectedShowtimesCount ?? 0} active showtimes Â· {scraperHealth.enrichedMetadataCount ?? 0} metadata Â· {scraperHealth.theatresWithCoordsCount ?? 0} GPS coords
                  </p>
                </div>
                <div className="movie-detail-panel">
                  <span className="editorial-kicker">Request Telemetry</span>
                  <h2 className="tabular-nums" style={{ marginTop: 6 }}>{scraperHealth.successfulRequests ?? 0} ok Â· {scraperHealth.failedRequests ?? 0} failed</h2>
                  <p className="tabular-nums" style={{ margin: '4px 0 0', fontSize: 13 }}>
                    Retries: {scraperHealth.retries ?? 0} Â· Blocked: {scraperHealth.blockedRequests ?? 0} Â· Parse errors: {scraperHealth.parseErrors ?? 0}
                  </p>
                </div>
                <div className="movie-detail-panel">
                  <span className="editorial-kicker">Incomplete &amp; Errors</span>
                  <h2 className="tabular-nums" style={{ marginTop: 6 }}>{scraperHealth.incompleteDistricts?.length ?? 0} incomplete districts</h2>
                  <p style={{ margin: '4px 0 0', fontSize: 13 }}>
                    {scraperHealth.lastError ? `Last error: ${scraperHealth.lastError}` : 'No active scraper error recorded'}
                  </p>
                </div>
              </div>

              <div className="movie-detail-panel" style={{ marginBottom: 20 }}>
                <h2>Automated 14-District Scraper Coverage (SQLite Live)</h2>
                <p>
                  Configured: <strong>{scraperHealth.totalConfiguredDistricts ?? 14}</strong> Â· Operational: <strong>{scraperHealth.operationalDistrictsCount ?? 0}</strong> Â· Partial: <strong>{scraperHealth.partialDistrictsCount ?? 0}</strong> Â· Unavailable: <strong>{scraperHealth.unavailableDistrictsCount ?? 0}</strong> Â· Incomplete: <strong>{scraperHealth.incompleteDistricts?.join(', ') || 'None'}</strong>
                </p>
                <div className="district-coverage-table-wrap">
                  <table className="district-coverage-table">
                    <thead>
                      <tr><th>District</th><th>BMS Slug</th><th>Status</th><th>Movies</th><th>Theatres</th><th>Showtimes</th><th>Last Error / Sync</th></tr>
                    </thead>
                    <tbody>
                      {(scraperHealth.districts ?? []).map((d) => (
                        <tr key={d.districtSlug}>
                          <td><a href={`/cities/${d.districtSlug}`} onClick={localLink(navigate, `/cities/${d.districtSlug}`)}>{districtLabel(d.district)}</a></td>
                          <td><code>{d.bmsSlug}</code></td>
                          <td><code>{d.status}</code></td>
                          <td className="tabular-nums">{d.moviesDiscovered}</td>
                          <td className="tabular-nums">{d.theatresDiscovered}</td>
                          <td className="tabular-nums">{d.showtimesCollected}</td>
                          <td style={{ fontSize: 12 }}>{d.lastError || (d.lastSuccessAt ? minutesAgo(d.lastSuccessAt) : 'Not run')}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              {showLogs && scraperLogs && (
                <div className="movie-detail-panel" style={{ marginBottom: 20 }}>
                  <h2>Scraper Jobs &amp; Error Logs (Sanitized)</h2>
                  <p style={{ fontSize: 13 }}>Recent jobs: {scraperLogs.jobs?.length ?? 0} Â· Recent errors: {scraperLogs.errors?.length ?? 0}</p>
                  <ul style={{ margin: '8px 0 0', paddingLeft: 18 }}>
                    {(scraperLogs.jobs ?? []).slice(0, 6).map((j) => (
                      <li key={j.id} style={{ fontSize: 12, marginBottom: 4 }}>
                        <strong>Job #{j.id} [{j.job_type}]</strong> ({j.status}) Â· districts={j.districts_ok}/{j.districts_total} Â· movies={j.movies_count} Â· theatres={j.theatres_count} Â· showtimes={j.showtimes_count} Â· {j.started_at}
                      </li>
                    ))}
                    {(scraperLogs.errors ?? []).slice(0, 8).map((e) => (
                      <li key={e.id} style={{ fontSize: 12, marginBottom: 4, color: 'var(--accent-text)' }}>
                        <strong>[{e.district_slug || 'global'} Â· {e.stage} Â· {e.error_type}]</strong> {e.message} ({e.occurred_at})
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </>
          )}

          {status && (
            <>
              <div className="admin-kpi-grid">
                <div className="movie-detail-panel">
                  <span className="editorial-kicker">Connection status</span>
                  <h2 style={{ marginTop: 6 }}>{status.connectionStatus}</h2>
                  <p style={{ margin: '4px 0 0', fontSize: 13 }}>
                    Method: <code>{status.method}</code> Â· Provenance: <code>{status.sourceType || 'none'}</code> Â· Enabled: <strong>{status.enabled ? 'Yes' : 'No'}</strong>
                  </p>
                </div>
                <div className="movie-detail-panel">
                  <span className="editorial-kicker">Last successful sync</span>
                  <h2 style={{ marginTop: 6 }}>{status.lastSuccessAt ? minutesAgo(status.lastSuccessAt) : 'Never'}</h2>
                  <p style={{ margin: '4px 0 0', fontSize: 13 }}>
                    {status.sourceUpdatedAt ? `Source updated: ${status.sourceUpdatedAt} Â· ` : ''}
                    {status.dataFreshnessMinutes != null ? `Fetched: ${status.lastSuccessAt} (${status.dataFreshnessMinutes} min ago)` : 'Zero synced records retrieved yet'}
                  </p>
                </div>
                <div className="movie-detail-panel">
                  <span className="editorial-kicker">Catalog collected</span>
                  <h2 className="tabular-nums" style={{ marginTop: 6 }}>{status.moviesCount} movies Â· {status.theatresCount} theatres</h2>
                  <p className="tabular-nums" style={{ margin: '4px 0 0', fontSize: 13 }}>
                    {status.showtimesCount} active showtimes Â· {status.operationalDistrictsCount ?? 0}/14 operational districts
                  </p>
                </div>
                <div className="movie-detail-panel">
                  <span className="editorial-kicker">Reliability &amp; discovery</span>
                  <h2 className="tabular-nums" style={{ marginTop: 6 }}>{status.failedRequests} failed attempts</h2>
                  <p className="tabular-nums" style={{ margin: '4px 0 0', fontSize: 13 }}>
                    Movie discovery: <code>{status.movieDiscoveryStatus || 'not_tested'}</code> Â· Theatre discovery: <code>{status.theatreDiscoveryStatus || 'not_tested'}</code> Â· Interval: {Math.round((status.refreshIntervalSec || 900) / 60)}m
                  </p>
                </div>
              </div>

              <div className="movie-detail-panel" style={{ marginTop: 20 }}>
                <h2>14 Kerala District Coverage (Configured vs. Operational)</h2>
                <p>
                  Configured districts: <strong>{status.districtCoverage?.length ?? 14}</strong> Â· Operational: <strong>{status.operationalDistrictsCount ?? 0}</strong> Â· Partial: <strong>{status.partialDistrictsCount ?? 0}</strong> Â· Source unavailable: <strong>{status.unavailableDistrictsCount ?? 0}</strong> Â· No data: <strong>{status.noDataDistrictsCount ?? 0}</strong> Â· Not tested: <strong>{status.notTestedDistrictsCount ?? 0}</strong>
                </p>
                <div className="district-coverage-table-wrap">
                  <table className="district-coverage-table">
                    <thead>
                      <tr><th>District</th><th>Hub Config</th><th>Operational Status</th><th>Theatres</th><th>Movies</th><th>Showtimes</th></tr>
                    </thead>
                    <tbody>
                      {(status.districtCoverage ?? []).map((d) => {
                        const stLabel =
                          d.operationalStatus === 'operational'
                            ? 'Operational'
                            : d.operationalStatus === 'partially_operational'
                              ? 'Partially operational'
                              : d.operationalStatus === 'source_unavailable'
                                ? 'Source unavailable'
                                : d.operationalStatus === 'no_data'
                                  ? 'No data'
                                  : 'Not tested';
                        return (
                          <tr key={d.slug}>
                            <td><a href={`/cities/${d.slug}`} onClick={localLink(navigate, `/cities/${d.slug}`)}>{districtLabel(d.district)}</a></td>
                            <td>{d.nativeBmsSupport ? 'Kochi built-in' : 'Override / feed'}</td>
                            <td><code>{stLabel}</code></td>
                            <td className="tabular-nums">{d.theatresCount}</td>
                            <td className="tabular-nums">{d.moviesCount}</td>
                            <td className="tabular-nums">{d.showtimesCount}</td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>

              {status.recentErrors?.length > 0 && (
                <div className="movie-detail-panel" style={{ marginTop: 20 }}>
                  <h2>Recent Sync Errors</h2>
                  <ul style={{ margin: '8px 0 0', paddingLeft: 18 }}>
                    {status.recentErrors.slice(0, 8).map((err, i) => (
                      <li key={`${err.at}-${i}`} style={{ fontSize: 13, marginBottom: 4 }}>
                        <strong>[{err.stage}]</strong> {err.at}: {err.message}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </>
          )}

          <div className="movie-detail-panel" style={{ marginTop: 20 }}>
            <h2>Authorized Feed &amp; Manual Import Fallback</h2>
            <p>
              Paste JSON from BookMyShow-Monitor (<code>GET /api/v1/dataset</code> or <code>POST /api/v1/run-sync</code>) or CSV rows if direct sync is blocked by upstream protections.
            </p>
            <form onSubmit={handleImport} className="portal-form">
              <label>
                Admin Secret (optional in local dev)
                <input type="password" value={adminSecret} onChange={(e) => setAdminSecret(e.target.value)} placeholder="x-admin-secret if configured on server" />
              </label>
              <label>
                Format
                <select value={importFormat} onChange={(e) => setImportFormat(e.target.value)}>
                  <option value="json">BookMyShow-Monitor JSON (/api/v1/dataset or /run-sync)</option>
                  <option value="csv">CSV export</option>
                </select>
              </label>
              <label>
                Payload
                <textarea rows={5} value={importText} onChange={(e) => setImportText(e.target.value)} placeholder='[{"movie":"Ramayana","event_code":"ET00439706","venue_name":"PVR Lulu Mall","city":"Kochi","date_code":"20261209","time":"07:30 PM","language":"Malayalam","screen_attr":"2D","categories":[{"priceDesc":"PRIME","curPrice":"220","availStatus":"3"}]}]' />
              </label>
              <button type="submit" className="primary-button" disabled={importing}>
                {importing ? 'Importingâ€¦' : 'Import Authorized BMS Payload'} <ArrowRight size={15} />
              </button>
            </form>
          </div>
        </section>
        {toast && <div className="toast" role="status"><Check size={15} /> {toast}</div>}
      </main>
      <SiteFooter navigate={navigate} />
    </div>
  );
}
