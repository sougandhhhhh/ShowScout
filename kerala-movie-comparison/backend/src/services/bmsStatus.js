import fs from 'node:fs';
import path from 'node:path';
import config from '../config/index.js';
import { getDb, platformIdByCode } from '../database/index.js';
import { BMS_KERALA_DISTRICTS } from '../models/bmsKeralaRegions.js';

/**
 * Computes honest operational monitoring telemetry for BookMyShow across all 14
 * Kerala districts from SQLite (`bms_district_coverage`, `bms_movie_registry`,
 * `bms_theatre_registry`, `showtimes`, `collection_runs`, `collection_errors`).
 */
export function getBmsOperationalStatus(database = getDb()) {
  const bmsId = platformIdByCode('bms', database);

  const districtRows = database
    .prepare(
      `SELECT district_slug, district_name, city_slug, region_codes_json, configured, status,
              movies_discovered, theatres_discovered, showtimes_collected,
              last_attempt_at, last_success_at, source_updated_at, last_error
       FROM bms_district_coverage`,
    )
    .all();

  const dbShowCountsByDistrict = database
    .prepare(
      `SELECT d.slug AS district_slug,
              COUNT(DISTINCT s.movie_id) AS active_movies,
              COUNT(DISTINCT s.theatre_id) AS active_theatres,
              SUM(CASE WHEN s.status = 'active' THEN 1 ELSE 0 END) AS active_showtimes,
              SUM(CASE WHEN s.status = 'stale' THEN 1 ELSE 0 END) AS stale_showtimes,
              MAX(s.fetched_at) AS latest_fetched_at
       FROM districts d
       LEFT JOIN showtimes s ON s.district_id = d.id AND s.platform_id = ?
       GROUP BY d.slug`,
    )
    .all(bmsId);

  const dbCountsMap = new Map(dbShowCountsByDistrict.map((r) => [r.district_slug, r]));
  const rowBySlug = new Map(districtRows.map((r) => [r.district_slug, r]));

  const districts = BMS_KERALA_DISTRICTS.map((cfg) => {
    const cov = rowBySlug.get(cfg.districtSlug);
    const liveCounts = dbCountsMap.get(cfg.districtSlug);
    const activeShowtimes = Number(liveCounts?.active_showtimes || 0);
    const activeTheatres = Number(liveCounts?.active_theatres || 0);
    const activeMovies = Number(liveCounts?.active_movies || 0);

    // Derive honest status (never operational unless real BMS records exist or explicit DB status matches)
    let status = cov?.status || 'not_tested';
    if (activeShowtimes > 0 && status === 'not_tested') status = 'operational';
    if (status === 'operational' && activeShowtimes === 0 && (cov?.showtimes_collected || 0) === 0) {
      status = 'no_data';
    }

    return {
      district: cfg.district,
      districtSlug: cfg.districtSlug,
      city: cfg.city,
      citySlug: cfg.primarySlug,
      regionCodes: cfg.regionCodes,
      nativeMonitorSupport: cfg.nativeMonitorSupport,
      status,
      moviesDiscovered: Math.max(activeMovies, Number(cov?.movies_discovered || 0)),
      theatresDiscovered: Math.max(activeTheatres, Number(cov?.theatres_discovered || 0)),
      showtimesCollected: activeShowtimes || Number(cov?.showtimes_collected || 0),
      staleShowtimes: Number(liveCounts?.stale_showtimes || 0),
      lastAttemptAt: cov?.last_attempt_at || null,
      lastSuccessAt: cov?.last_success_at || liveCounts?.latest_fetched_at || null,
      sourceUpdatedAt: cov?.source_updated_at || null,
      lastError: cov?.last_error || null,
    };
  });

  const moviesRow = database
    .prepare(
      `SELECT COUNT(*) AS total,
              SUM(CASE WHEN status = 'active' THEN 1 ELSE 0 END) AS active_count,
              MAX(last_seen_at) AS last_seen_at
       FROM bms_movie_registry`,
    )
    .get();

  const theatresRow = database
    .prepare(
      `SELECT COUNT(*) AS total,
              SUM(CASE WHEN status = 'active' THEN 1 ELSE 0 END) AS active_count,
              MAX(last_seen_at) AS last_seen_at
       FROM bms_theatre_registry`,
    )
    .get();

  const showTotals = database
    .prepare(
      `SELECT COUNT(*) AS total,
              SUM(CASE WHEN status = 'active' THEN 1 ELSE 0 END) AS active_count,
              SUM(CASE WHEN status = 'stale' THEN 1 ELSE 0 END) AS stale_count
       FROM showtimes
       WHERE platform_id = ?`,
    )
    .get(bmsId);

  const lastRun = database
    .prepare(
      `SELECT id, trigger, status, data_mode, started_at, finished_at, records_fetched, records_inserted, records_updated, error_summary
       FROM collection_runs
       WHERE platform_id = ?
       ORDER BY id DESC
       LIMIT 1`,
    )
    .get(bmsId);

  const lastSuccessRun = database
    .prepare(
      `SELECT id, finished_at, records_fetched
       FROM collection_runs
       WHERE platform_id = ? AND status IN ('success', 'partial') AND records_fetched > 0
       ORDER BY id DESC
       LIMIT 1`,
    )
    .get(bmsId);

  const recentErrors = database
    .prepare(
      `SELECT stage, message, created_at
       FROM collection_errors
       WHERE platform_id = ?
       ORDER BY id DESC
       LIMIT 15`,
    )
    .all(bmsId);

  let scraperJobs = [];
  let scraperErrors = [];
  let currentJob = null;
  let requestAgg = { ok: 0, fail: 0, retries: 0, blocked: 0, parse_errors: 0 };
  let enrichedMetadataCount = 0;
  let theatresWithCoordsCount = 0;
  try {
    scraperJobs = database.prepare('SELECT * FROM scraper_jobs ORDER BY id DESC LIMIT 10').all();
    scraperErrors = database.prepare('SELECT * FROM scraper_errors ORDER BY id DESC LIMIT 25').all();
    currentJob = scraperJobs[0] || null;
    if (currentJob) {
      requestAgg = {
        ok: Number(currentJob.requests_ok || 0),
        fail: Number(currentJob.requests_failed || 0),
        retries: Number(currentJob.retries || 0),
        blocked: Number(currentJob.blocked_count || 0),
        parse_errors: Number(currentJob.parse_errors || 0),
      };
    }
    enrichedMetadataCount = Number(
      database.prepare('SELECT COUNT(*) AS c FROM movie_metadata WHERE poster_url IS NOT NULL OR synopsis IS NOT NULL').get().c || 0,
    );
    theatresWithCoordsCount = Number(
      database
        .prepare(
          `SELECT COUNT(*) AS c FROM theatres t JOIN bms_theatre_registry r ON r.theatre_id = t.id WHERE t.lat IS NOT NULL AND t.lng IS NOT NULL`,
        )
        .get().c || 0,
    );
  } catch {
    // Tables optional prior to scraper run
  }

  let latestReport = null;
  try {
    const rp = config.paths?.reportsDir && path.join(config.paths.reportsDir, 'bms-14-districts-latest.json');
    if (rp && fs.existsSync(rp)) {
      latestReport = JSON.parse(fs.readFileSync(rp, 'utf8'));
    }
  } catch {
    latestReport = null;
  }

  return {
    provider: 'bookmyshow',
    totalConfiguredDistricts: BMS_KERALA_DISTRICTS.length,
    operationalDistrictsCount: districts.filter((d) => d.status === 'operational').length,
    partialDistrictsCount: districts.filter((d) => d.status === 'partially_operational').length,
    unavailableDistrictsCount: districts.filter((d) => d.status === 'source_unavailable').length,
    noDataDistrictsCount: districts.filter((d) => d.status === 'no_data').length,
    notTestedDistrictsCount: districts.filter((d) => d.status === 'not_tested').length,
    incompleteDistricts: districts.filter((d) => d.status !== 'operational').map((d) => d.districtSlug),
    discoveredMoviesCount: Number(moviesRow?.active_count || 0),
    enrichedMetadataCount,
    discoveredTheatresCount: Number(theatresRow?.active_count || 0),
    theatresWithCoordsCount,
    collectedShowtimesCount: Number(showTotals?.active_count || 0),
    staleShowtimesCount: Number(showTotals?.stale_count || 0),
    successfulRequests: requestAgg.ok,
    failedRequests: requestAgg.fail,
    retries: requestAgg.retries,
    blockedRequests: requestAgg.blocked,
    parseErrors: requestAgg.parse_errors,
    movieDiscoveryStatus:
      latestReport?.discoveryStatus ||
      (Number(moviesRow?.active_count || 0) > 0 ? 'operational' : lastRun ? 'empty' : 'not_tested'),
    theatreDiscoveryStatus:
      Number(theatresRow?.active_count || 0) > 0
        ? 'operational'
        : recentErrors.some((e) => /cloudflare|403|blocked/i.test(e.message))
          ? 'source_unavailable'
          : lastRun
            ? 'empty'
            : 'not_tested',
    lastSuccessfulSyncAt:
      (currentJob?.status === 'completed' || currentJob?.status === 'partial') && currentJob?.showtimes_count > 0
        ? currentJob.finished_at
        : lastSuccessRun?.finished_at || null,
    lastRun: lastRun || null,
    currentJob,
    recentJobs: scraperJobs,
    failedAttemptsCount: recentErrors.length + scraperErrors.length,
    lastError: scraperErrors[0]?.message || recentErrors[0]?.message || currentJob?.last_error || null,
    recentErrors: scraperErrors.length ? scraperErrors : recentErrors,
    districts,
  };
}

export default { getBmsOperationalStatus };
