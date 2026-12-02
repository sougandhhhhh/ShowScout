import { keralaToday } from '../crawlers/demoFeed.js';
import { getSettings } from '../services/settings.js';
import { movieTotals, moviesByLanguage } from './movies.js';
import { showtimeStatusCounts } from './showtimes.js';
import { theatreCoverageByCity, theatreTotals } from './theatres.js';

function platformStats(database, today) {
  return database
    .prepare(
      `SELECT p.code, p.name, p.adapter,
              COUNT(DISTINCT s.movie_id)    AS movies,
              COUNT(DISTINCT s.theatre_id)  AS theatres,
              COUNT(DISTINCT s.city_id)     AS cities,
              COUNT(s.id)                   AS showtimes
       FROM platforms p
       LEFT JOIN showtimes s ON s.platform_id = p.id AND s.show_date >= ?
       GROUP BY p.id
       ORDER BY p.code ASC`,
    )
    .all(today);
}

function cityListings(database, today) {
  return database
    .prepare(
      `SELECT c.name AS city, d.name AS district,
              SUM(CASE WHEN p.code = 'bms' THEN 1 ELSE 0 END)      AS bms,
              SUM(CASE WHEN p.code = 'district' THEN 1 ELSE 0 END) AS district,
              COUNT(*) AS total
       FROM showtimes s
       JOIN platforms p ON p.id = s.platform_id
       JOIN cities c ON c.id = s.city_id
       JOIN districts d ON d.id = s.district_id
       WHERE s.show_date >= ?
       GROUP BY c.id
       ORDER BY total DESC, c.name ASC
       LIMIT 12`,
    )
    .all(today);
}

function lastRuns(database) {
  return database
    .prepare(
      `SELECT r.id, p.code AS platform, r.status, r.trigger, r.data_mode, r.started_at, r.finished_at,
              r.records_fetched, r.records_inserted, r.records_updated, r.records_skipped,
              r.records_failed, r.error_summary, r.duration_ms
       FROM collection_runs r
       JOIN platforms p ON p.id = r.platform_id
       ORDER BY r.started_at DESC, r.id DESC
       LIMIT 10`,
    )
    .all();
}

function lastSuccess(database) {
  const rows = database
    .prepare(
      `SELECT p.code AS platform,
              MAX(CASE WHEN r.status IN ('success', 'partial') THEN r.finished_at END) AS last_success,
              MAX(r.finished_at) AS last_attempt
       FROM platforms p
       LEFT JOIN collection_runs r ON r.platform_id = p.id
       GROUP BY p.id`,
    )
    .all();
  const result = {};
  for (const row of rows) result[row.platform] = { lastSuccess: row.last_success || null, lastAttempt: row.last_attempt || null };
  return result;
}

export function dashboardSummary(database, { scheduler = null } = {}) {
  const today = keralaToday();
  const settings = getSettings(database);

  const theatreCounts = theatreTotals(database);
  const movieCounts = movieTotals(database);
  const showtimeCounts = showtimeStatusCounts(database, { date: 'upcoming' });

  const totals = database
    .prepare(
      `SELECT
         (SELECT COUNT(*) FROM showtimes WHERE show_date >= ?) AS showtimes,
         (SELECT COUNT(*) FROM cities) AS cities,
         (SELECT COUNT(*) FROM districts) AS districts,
         (SELECT COUNT(*) FROM price_history) AS price_observations,
         (SELECT COUNT(*) FROM theatre_aliases WHERE confirmed = 0) AS pending_theatre_aliases,
         (SELECT COUNT(*) FROM movie_aliases WHERE confirmed = 0) AS pending_movie_aliases,
         (SELECT COUNT(*) FROM collection_runs) AS collection_runs,
         (SELECT COUNT(*) FROM collection_errors WHERE created_at >= datetime('now', '-1 day')) AS errors_24h`,
    )
    .get(today);

  const schedulerState = scheduler?.state ? scheduler.state() : null;

  return {
    generatedAt: new Date().toISOString(),
    today,
    dataMode: settings.demoMode ? 'demo' : 'live',
    dataNotice:
      settings.demoMode
        ? 'DEMO DATA: fictional fixtures shipped with the project. No live BookMyShow or District listing is displayed.'
        : 'LIVE DATA — District public listings are collected automatically; BookMyShow rows arrive through the manual import.',
    totals: {
      movies: movieCounts.total,
      theatres: theatreCounts.total,
      showtimes: totals.showtimes || 0,
      cities: totals.cities || 0,
      districts: totals.districts || 0,
      priceObservations: totals.price_observations || 0,
      collectionRuns: totals.collection_runs || 0,
      errors24h: totals.errors_24h || 0,
    },
    theatres: theatreCounts,
    movies: movieCounts,
    showtimes: showtimeCounts,
    platforms: platformStats(database, today),
    lastUpdates: lastSuccess(database),
    scheduler: schedulerState,
    recentRuns: lastRuns(database),
    charts: {
      platformCoverage: platformStats(database, today).map((row) => ({
        platform: row.code === 'bms' ? 'BookMyShow' : 'District',
        code: row.code,
        theatres: row.theatres,
        movies: row.movies,
        showtimes: row.showtimes,
      })),
      cityListings: cityListings(database, today),
      theatreCoverage: theatreCoverageByCity(database),
      languages: moviesByLanguage(database),
    },
    pendingAliases: {
      theatres: totals.pending_theatre_aliases || 0,
      movies: totals.pending_movie_aliases || 0,
    },
  };
}

export default { dashboardSummary };
