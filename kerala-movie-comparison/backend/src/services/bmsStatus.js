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
    discoveredMoviesCount: Number(moviesRow?.active_count || 0),
    discoveredTheatresCount: Number(theatresRow?.active_count || 0),
    collectedShowtimesCount: Number(showTotals?.active_count || 0),
    staleShowtimesCount: Number(showTotals?.stale_count || 0),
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
    lastSuccessfulSyncAt: lastSuccessRun?.finished_at || null,
    lastRun: lastRun || null,
    failedAttemptsCount: recentErrors.length,
    recentErrors,
    districts,
  };
}

export default { getBmsOperationalStatus };
