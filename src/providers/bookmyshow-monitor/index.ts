import { BmsMonitorClient, BmsMonitorError, type FetchLike } from './client';
import { buildCrossPlatformComparison, type DistrictComparisonInputMovie, type DistrictComparisonInputTheatre } from './compare';
import { loadBmsConfig } from './config';
import { KERALA_DISTRICT_DEFS } from './mappers';
import { normalizeBmsPayload } from './normalizer';
import { isExpiredShowtime } from './showtimeParser';
import type {
  BmsCompareReport,
  BmsConfig,
  BmsConnectionStatus,
  BmsDatasetSnapshot,
  BmsDistrictCoverageEntry,
  BmsMonitorDatasetItem,
  BmsProviderStatus,
  NormalizedBmsShow,
} from './types';

export * from './types';
export * from './config';
export * from './availabilityParser';
export * from './showtimeParser';
export * from './mappers';
export * from './client';
export * from './normalizer';
export * from './compare';

export function parseCsvToBmsItems(csvText: string): BmsMonitorDatasetItem[] {
  const lines = String(csvText ?? '').trim().split(/\r?\n/).filter((l) => l.trim());
  if (lines.length < 2) return [];
  const headers = lines[0].split(',').map((h) => h.trim().toLowerCase());
  const out: BmsMonitorDatasetItem[] = [];
  for (let i = 1; i < lines.length; i += 1) {
    const cols = lines[i].split(',').map((c) => c.trim());
    const row: Record<string, string> = {};
    headers.forEach((h, idx) => {
      row[h] = cols[idx] ?? '';
    });
    const movie = row.movie || row.movie_name || row.title || '';
    const venue = row.theatre || row.venue || row.venue_name || row.theatre_name || '';
    if (!movie || !venue) continue;
    out.push({
      movie,
      event_code: row.event_code || row.external_movie_id || undefined,
      venue_name: venue,
      venue_code: row.venue_code || row.external_theatre_id || undefined,
      city: row.city || row.district || '',
      district: row.district || undefined,
      date_code: row.date || row.show_date || row.date_code || '',
      time: row.time || row.show_time || '',
      language: row.language || '',
      screen_attr: row.format || row.screen_attr || '2D',
      price: row.price ? Number(row.price) : null,
      booking_url: row.booking_url || undefined,
    });
  }
  return out;
}

export class BookMyShowMonitorService {
  private config: BmsConfig;
  private client: BmsMonitorClient;
  private snapshot: BmsDatasetSnapshot | null = null;
  private connectionStatus: BmsConnectionStatus;
  private lastAttemptAt: string | null = null;
  private lastSuccessAt: string | null = null;
  private failedRequests = 0;
  private consecutiveFailures = 0;
  private duplicateSkips = 0;
  private expiredCleaned = 0;
  private lastError: string | null = null;
  private recentErrors: Array<{ at: string; stage: string; message: string }> = [];
  private syncInProgress = false;
  private timer: ReturnType<typeof setInterval> | null = null;

  constructor(options: { config?: BmsConfig; fetchFn?: FetchLike } = {}) {
    this.config = options.config ?? loadBmsConfig();
    this.client = new BmsMonitorClient(this.config, options.fetchFn);
    this.connectionStatus = !this.config.enabled || this.config.method === 'disabled'
      ? 'disabled'
      : this.config.method === 'manual'
        ? 'manual_only'
        : this.config.apiUrl
          ? 'configured'
          : 'manual_only';
  }

  private pushError(stage: string, message: string): void {
    const clean = String(message).slice(0, 400);
    this.lastError = clean;
    this.recentErrors.unshift({ at: new Date().toISOString(), stage, message: clean });
    if (this.recentErrors.length > 20) this.recentErrors.length = 20;
  }

  /** Removes expired showtimes from in-memory snapshot without altering valid shows. */
  pruneExpired(nowMs = Date.now()): number {
    if (!this.snapshot) return 0;
    const before = this.snapshot.shows.length;
    const activeShows = this.snapshot.shows.filter((s) => !isExpiredShowtime(s.startsAt, nowMs));
    const removed = before - activeShows.length;
    if (removed > 0) {
      this.expiredCleaned += removed;
      const activeMovieIds = new Set(activeShows.map((s) => s.externalMovieId));
      const activeTheatreKeys = new Set(activeShows.map((s) => `${s.districtSlug}::${s.normalizedTheatreName}`));
      this.snapshot = {
        ...this.snapshot,
        shows: activeShows,
        movies: this.snapshot.movies.filter((m) => activeMovieIds.has(m.externalMovieId)),
        theatres: this.snapshot.theatres.filter((t) => activeTheatreKeys.has(`${t.districtSlug}::${t.normalizedName}`)),
      };
    }
    return removed;
  }

  getActiveShows(nowMs = Date.now()): NormalizedBmsShow[] {
    this.pruneExpired(nowMs);
    return this.snapshot?.shows ?? [];
  }

  getSnapshot(nowMs = Date.now()): BmsDatasetSnapshot | null {
    this.pruneExpired(nowMs);
    return this.snapshot;
  }

  async syncNow(options: { nowMs?: number } = {}): Promise<{
    ok: boolean;
    status: BmsConnectionStatus;
    duplicate?: boolean;
    fetched: number;
    expiredRemoved: number;
    error?: string;
  }> {
    if (!this.config.enabled || this.config.method === 'disabled') {
      this.connectionStatus = 'disabled';
      return { ok: false, status: 'disabled', fetched: 0, expiredRemoved: 0, error: 'BookMyShow Monitor is disabled (BMS_ENABLED=false).' };
    }
    if (this.config.method === 'manual') {
      this.connectionStatus = 'manual_only';
      return { ok: false, status: 'manual_only', fetched: 0, expiredRemoved: 0, error: 'Manual mode active (BMS_METHOD=manual). Use authorized import.' };
    }
    if (this.syncInProgress) {
      return { ok: false, status: this.connectionStatus, fetched: 0, expiredRemoved: 0, error: 'Synchronization already in progress.' };
    }

    this.syncInProgress = true;
    const nowMs = options.nowMs ?? Date.now();
    this.lastAttemptAt = new Date(nowMs).toISOString();

    try {
      let rawPayload: unknown;
      let watchesBlocked = false;
      if (this.config.method === 'feed') {
        rawPayload = await this.client.fetchAuthorizedFeed();
      } else {
        // Query BookMyShow-Monitor /api/v1/dataset (primary) or fallback to /api/v1/watches
        const dataset = await this.client.fetchDataset();
        if (dataset.length) {
          rawPayload = dataset;
        } else {
          const watches = await this.client.fetchWatches();
          watchesBlocked = watches.some((w) => w.status === 'blocked' || w.last_result?.status === 'blocked');
          rawPayload = watches;
        }
      }

      const normalized = normalizeBmsPayload(rawPayload, {
        sourceType: this.config.method === 'feed' ? 'authorized_feed' : 'monitor_api',
        nowMs,
        pruneExpired: true,
      });

      this.expiredCleaned += normalized.expiredRemoved;

      // Never claim successful synchronization when zero usable records were retrieved.
      if (normalized.shows.length === 0) {
        this.failedRequests += 1;
        this.consecutiveFailures += 1;
        if (watchesBlocked) {
          this.connectionStatus = 'blocked';
          const errMsg = 'BookMyShow-Monitor watches report upstream Cloudflare blocking (0 shows retrieved).';
          this.pushError('blocked', errMsg);
          return { ok: false, status: 'blocked', fetched: 0, expiredRemoved: normalized.expiredRemoved, error: errMsg };
        }
        this.connectionStatus = 'configured';
        const errMsg =
          normalized.rejectedCount > 0
            ? `Retrieved 0 usable showtimes (${normalized.rejectedCount} entries rejected or incomplete).`
            : 'BookMyShow-Monitor returned 0 showtime records (empty dataset / no active watches).';
        this.pushError('empty_dataset', errMsg);
        return { ok: false, status: 'configured', duplicate: false, fetched: 0, expiredRemoved: normalized.expiredRemoved, error: errMsg };
      }

      this.consecutiveFailures = 0;
      this.connectionStatus = 'connected';
      this.lastSuccessAt = normalized.fetchedAt;
      this.lastError = null;

      if (this.snapshot && this.snapshot.snapshotHash === normalized.snapshotHash && this.snapshot.shows.length > 0) {
        this.duplicateSkips += 1;
        this.snapshot = {
          ...this.snapshot,
          fetchedAt: normalized.fetchedAt,
          sourceUpdatedAt: normalized.sourceUpdatedAt,
        };
        return {
          ok: true,
          status: 'connected',
          duplicate: true,
          fetched: normalized.shows.length,
          expiredRemoved: normalized.expiredRemoved,
        };
      }

      this.snapshot = normalized;
      return {
        ok: true,
        status: 'connected',
        duplicate: false,
        fetched: normalized.shows.length,
        expiredRemoved: normalized.expiredRemoved,
      };
    } catch (err) {
      this.failedRequests += 1;
      this.consecutiveFailures += 1;
      if (err instanceof BmsMonitorError) {
        this.connectionStatus =
          err.code === 'BLOCKED'
            ? 'blocked'
            : err.code === 'UNAUTHORIZED'
              ? 'unauthorized'
              : err.code === 'DISABLED'
                ? 'disabled'
                : 'error';
        this.pushError(err.code.toLowerCase(), err.message);
        return { ok: false, status: this.connectionStatus, fetched: 0, expiredRemoved: 0, error: err.message };
      }
      const msg = err instanceof Error ? err.message : 'Unknown error syncing BMS Monitor';
      this.connectionStatus = 'error';
      this.pushError('sync', msg);
      return { ok: false, status: 'error', fetched: 0, expiredRemoved: 0, error: msg };
    } finally {
      this.syncInProgress = false;
    }
  }

  /**
   * Authorized-feed / manual import fallback when direct BMS access is Cloudflare-blocked.
   * Accepts BMS Monitor /api/v1/dataset JSON, /api/v1/run-sync JSON, watches JSON, or CSV text.
   */
  importAuthorizedPayload(
    input: unknown,
    options: { format?: 'json' | 'csv'; sourceType?: 'authorized_feed' | 'manual_import'; nowMs?: number } = {},
  ): BmsDatasetSnapshot {
    const nowMs = options.nowMs ?? Date.now();
    const raw = options.format === 'csv' && typeof input === 'string'
      ? parseCsvToBmsItems(input)
      : typeof input === 'string'
        ? JSON.parse(input)
        : input;

    const normalized = normalizeBmsPayload(raw, {
      sourceType: options.sourceType ?? 'manual_import',
      nowMs,
      pruneExpired: true,
    });

    this.expiredCleaned += normalized.expiredRemoved;
    this.lastAttemptAt = normalized.fetchedAt;
    if (normalized.shows.length === 0) {
      const msg =
        normalized.rejectedCount > 0
          ? `Manual import rejected all ${normalized.rejectedCount} entries (0 usable showtimes).`
          : 'Manual import contained 0 usable showtime records.';
      this.pushError('manual_import_empty', msg);
      return normalized;
    }
    this.snapshot = normalized;
    this.lastSuccessAt = normalized.fetchedAt;
    if (this.connectionStatus === 'disabled' || this.connectionStatus === 'error' || this.connectionStatus === 'blocked') {
      this.connectionStatus = 'manual_only';
    }
    this.lastError = null;
    return normalized;
  }

  compareWithDistrict(params: {
    districtTheatres: DistrictComparisonInputTheatre[];
    districtMovies: DistrictComparisonInputMovie[];
    districtLastUpdatedAt: string | null;
    movieTitleFilter?: string;
    districtSlugFilter?: string;
  }): BmsCompareReport {
    const activeShows = this.getActiveShows();
    return buildCrossPlatformComparison({
      districtTheatres: params.districtTheatres,
      districtMovies: params.districtMovies,
      bmsShows: activeShows,
      bmsStatus: this.connectionStatus,
      bmsSourceType: this.snapshot?.sourceType ?? null,
      bmsLastUpdatedAt: this.lastSuccessAt,
      bmsSourceUpdatedAt: this.snapshot?.sourceUpdatedAt ?? this.lastSuccessAt,
      districtLastUpdatedAt: params.districtLastUpdatedAt,
      movieTitleFilter: params.movieTitleFilter,
      districtSlugFilter: params.districtSlugFilter,
    });
  }

  getDistrictCoverage(): BmsDistrictCoverageEntry[] {
    const shows = this.getActiveShows();
    return KERALA_DISTRICT_DEFS.map((def) => {
      const inDist = shows.filter((s) => s.districtSlug === def.slug);
      const operationalStatus =
        inDist.length > 0
          ? this.connectionStatus === 'blocked'
            ? 'partially_operational'
            : 'operational'
          : this.connectionStatus === 'blocked' || this.connectionStatus === 'error' || this.connectionStatus === 'unauthorized'
            ? 'source_unavailable'
            : this.lastAttemptAt !== null
              ? 'no_data'
              : 'not_tested';
      return {
        district: def.district,
        slug: def.slug,
        nativeBmsSupport: def.nativeBmsSupport,
        operationalStatus,
        theatresCount: new Set(inDist.map((s) => s.normalizedTheatreName)).size,
        moviesCount: new Set(inDist.map((s) => s.normalizedMovieTitle)).size,
        showtimesCount: inDist.length,
      };
    });
  }

  getStatus(nowMs = Date.now()): BmsProviderStatus {
    const shows = this.getActiveShows(nowMs);
    const freshnessMin = this.lastSuccessAt
      ? Math.max(0, Math.round((nowMs - Date.parse(this.lastSuccessAt)) / 60_000))
      : null;

    const coverage = this.getDistrictCoverage();
    return {
      enabled: this.config.enabled,
      method: this.config.method,
      connectionStatus: this.connectionStatus,
      sourceAttribution: 'BookMyShow (via BookMyShow-Monitor)',
      sourceType: this.snapshot?.sourceType ?? null,
      apiUrlConfigured: Boolean(this.config.apiUrl),
      apiKeyConfigured: Boolean(this.config.apiKey),
      refreshIntervalSec: this.config.refreshIntervalSec,
      lastAttemptAt: this.lastAttemptAt,
      lastSuccessAt: this.lastSuccessAt,
      sourceUpdatedAt: this.snapshot?.sourceUpdatedAt ?? null,
      dataFreshnessMinutes: freshnessMin,
      moviesCount: this.snapshot?.movies.length ?? 0,
      theatresCount: this.snapshot?.theatres.length ?? 0,
      showtimesCount: shows.length,
      operationalDistrictsCount: coverage.filter((d) => d.operationalStatus === 'operational').length,
      partialDistrictsCount: coverage.filter((d) => d.operationalStatus === 'partially_operational').length,
      unavailableDistrictsCount: coverage.filter((d) => d.operationalStatus === 'source_unavailable').length,
      noDataDistrictsCount: coverage.filter((d) => d.operationalStatus === 'no_data').length,
      notTestedDistrictsCount: coverage.filter((d) => d.operationalStatus === 'not_tested').length,
      movieDiscoveryStatus:
        (this.snapshot?.movies.length ?? 0) > 0
          ? 'operational'
          : this.connectionStatus === 'blocked'
            ? 'source_unavailable'
            : this.lastAttemptAt
              ? 'no_data'
              : 'not_tested',
      theatreDiscoveryStatus:
        (this.snapshot?.theatres.length ?? 0) > 0
          ? 'operational'
          : this.connectionStatus === 'blocked'
            ? 'source_unavailable'
            : this.lastAttemptAt
              ? 'no_data'
              : 'not_tested',
      failedRequests: this.failedRequests,
      consecutiveFailures: this.consecutiveFailures,
      duplicateSkips: this.duplicateSkips,
      expiredCleaned: this.expiredCleaned,
      lastError: this.lastError,
      recentErrors: [...this.recentErrors],
      districtCoverage: coverage,
      nativeKeralaCities: KERALA_DISTRICT_DEFS.filter((d) => d.nativeBmsSupport).map((d) => d.district),
      syncInProgress: this.syncInProgress,
    };
  }

  startScheduler(options: { runImmediately?: boolean } = {}): boolean {
    this.stopScheduler();
    if (!this.config.enabled || this.config.method === 'disabled' || this.config.method === 'manual') {
      return false;
    }
    if (options.runImmediately) {
      this.syncNow().catch(() => {});
    }
    this.timer = setInterval(() => {
      this.syncNow().catch(() => {});
    }, this.config.refreshIntervalSec * 1000);
    if (typeof this.timer.unref === 'function') this.timer.unref();
    return true;
  }

  stopScheduler(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }
}

export const defaultBmsMonitorService = new BookMyShowMonitorService();
