#!/usr/bin/env node
/**
 * Exports collected District showtimes, theatres, films, 14-district coverage,
 * and nearest-theatre fallbacks from SQLite into ShowScout's static snapshot:
 * `packages/providers/src/data/district-snapshot.json`.
 *
 *   npm run snapshot:site
 *   npm run snapshot:site -- --out ../../packages/providers/src/data/district-snapshot.json
 *
 * The site is deployed as static assets plus a serverless API with no writable
 * database, so its live catalogue is served from this committed snapshot.
 * Enforces publish gates: if the latest live run failed a gate (unless `--force`
 * is passed), the previous live snapshot is preserved unchanged.
 *
 * District listing coordinates are provisional only. Verified OSM location
 * records from an earlier snapshot are preserved instead of being overwritten
 * by a listing refresh.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import Database from 'better-sqlite3';
import dotenv from 'dotenv';
import config from '../config/index.js';
import { KERALA_DISTRICTS, nearestTheatresForDistrict } from '../models/keralaDistrictMap.js';
import { resolveFormatSlug } from '../models/formats.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const defaultOut = path.resolve(here, '../../../../packages/providers/src/data/district-snapshot.json');
const repoRoot = path.resolve(here, '../../../..');

dotenv.config({ path: path.join(repoRoot, '.env') });

function parseArgs(argv) {
  const args = {};
  for (let index = 0; index < argv.length; index += 1) {
    const token = argv[index];
    if (!token.startsWith('--')) continue;
    const key = token.slice(2);
    const next = argv[index + 1];
    if (next && !next.startsWith('--')) {
      args[key] = next;
      index += 1;
    } else {
      args[key] = true;
    }
  }
  return args;
}

const slugify = (value) =>
  String(value ?? '')
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const TMDB_API = 'https://api.themoviedb.org/3';
const TMDB_POSTER_BASE = 'https://image.tmdb.org/t/p/w500';

function normalizeTitle(value) {
  return String(value ?? '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

async function tmdbGet(pathname, apiKey) {
  const url = new URL(`${TMDB_API}${pathname}`);
  url.searchParams.set('api_key', apiKey);
  const response = await fetch(url, { headers: { accept: 'application/json', authorization: `Bearer ${apiKey}` } });
  if (!response.ok) throw new Error(`TMDB ${response.status} ${url.pathname}`);
  return response.json();
}

function extractIndiaCertification(releaseDatesPayload) {
  const results = releaseDatesPayload?.results ?? [];
  const inEntry = results.find((r) => r.iso_3166_1 === 'IN');
  const cert = inEntry?.release_dates?.find((d) => d.certification)?.certification;
  if (!cert) return null;
  const clean = String(cert).trim().toUpperCase();
  if (clean.includes('UA') || clean.includes('U/A')) return 'UA';
  if (clean === 'U' || clean === 'A') return clean;
  return clean;
}

/**
 * Matches each collected movie to TMDB by exact normalised title (+ year/language
 * disambiguation when available). Never copies District descriptions/images/ratings.
 */
async function fetchTmdbDetails(movies, apiKey, delayMs = 150) {
  const details = new Map();
  for (const movie of movies) {
    const wanted = normalizeTitle(movie.title);
    if (!wanted) continue;
    try {
      if (delayMs) await sleep(delayMs);
      const yearQuery = movie.releaseYear ? `&year=${movie.releaseYear}` : '';
      const search = await tmdbGet(
        `/search/movie?query=${encodeURIComponent(movie.title)}&language=en-IN&include_adult=false${yearQuery}`,
        apiKey,
      );
      let candidates = (search.results ?? []).filter(
        (row) => normalizeTitle(row.title) === wanted || normalizeTitle(row.original_title) === wanted,
      );
      if (!candidates.length && yearQuery) {
        const retrySearch = await tmdbGet(
          `/search/movie?query=${encodeURIComponent(movie.title)}&language=en-IN&include_adult=false`,
          apiKey,
        );
        candidates = (retrySearch.results ?? []).filter(
          (row) => normalizeTitle(row.title) === wanted || normalizeTitle(row.original_title) === wanted,
        );
      }
      if (!candidates.length) {
        console.warn(`[snapshot] tmdb: no exact title match for "${movie.title}"`);
        continue;
      }
      const best = candidates.sort((left, right) => (right.popularity ?? 0) - (left.popularity ?? 0))[0];
      if (delayMs) await sleep(delayMs);
      const film = await tmdbGet(`/movie/${best.id}?language=en-IN&append_to_response=credits,release_dates`, apiKey);
      const cast = (film.credits?.cast ?? [])
        .slice(0, 8)
        .map((c) => ({ name: c.name, character: c.character || '' }))
        .filter((c) => c.name);
      const certification = extractIndiaCertification(film.release_dates);

      details.set(movie.id, {
        tmdbId: best.id,
        posterUrl: best.poster_path ? `${TMDB_POSTER_BASE}${best.poster_path}` : null,
        synopsis: film.overview || '',
        genres: (film.genres ?? []).map((genre) => genre.name),
        certification,
        runtimeMinutes: film.runtime ?? null,
        releaseDate: film.release_date || null,
        voteAverage: typeof film.vote_average === 'number' ? film.vote_average : null,
        voteCount: film.vote_count ?? null,
        cast,
      });
      console.log(`[snapshot] tmdb: "${movie.title}" -> "${best.title}"${best.poster_path ? '' : ' (no poster on TMDB)'}`);
    } catch (error) {
      console.warn(`[snapshot] tmdb: "${movie.title}": ${error.message}`);
    }
  }
  return details;
}

function applyTmdbDetails(snapshot, details) {
  for (const movie of snapshot.movies) {
    const found = details.get(movie.id);
    if (!found) continue;
    if (found.posterUrl) movie.posterUrl = found.posterUrl;
    if (found.synopsis) movie.synopsis = found.synopsis;
    if (found.genres?.length) movie.genres = found.genres;
    if (found.certification) movie.certification = found.certification;
    if (found.releaseDate) movie.releaseDate = found.releaseDate;
    if (found.runtimeMinutes) movie.runtimeMinutes = found.runtimeMinutes;
    if (found.voteAverage !== null) movie.voteAverage = found.voteAverage;
    if (found.voteCount !== null) movie.voteCount = found.voteCount;
    if (found.cast?.length) movie.cast = found.cast;
    movie.tmdbId = found.tmdbId;
  }
  snapshot.stats.tmdbMatched = details.size;
  snapshot.stats.posters = snapshot.movies.filter((movie) => movie.posterUrl).length;
}

function parseJsonSafe(raw, fallback) {
  try {
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
}

function readShows(database) {
  return database
    .prepare(
      `SELECT s.id, s.show_date, s.show_time, s.language, s.format, s.format_raw, s.format_slug,
              s.screen, s.price, s.currency, s.seat_availability, s.booking_url,
              s.status AS show_status, COALESCE(s.fetched_at, s.last_seen_at) AS fetched_at,
              m.id AS movie_db_id, m.name AS movie_name, m.language AS movie_language,
              m.raw_titles_json, m.release_year, m.last_seen AS movie_last_seen,
              t.id AS theatre_db_id, t.name AS theatre_name, t.address AS theatre_address,
              t.pin AS theatre_pin, t.lat AS theatre_lat, t.lng AS theatre_lng,
              t.district_confidence, t.source_hub, t.source_hubs_json, t.source_url AS theatre_source_url,
              t.screens_count, t.screens_json, t.formats_json AS theatre_formats_json,
              t.session_dates_json, t.last_seen AS theatre_last_seen,
              ta.external_id AS cinema_external_id,
              c.name AS city_name, d.name AS district_name, d.slug AS district_slug
       FROM showtimes s
       JOIN platforms p ON p.id = s.platform_id AND p.code = 'district'
       JOIN movies m ON m.id = s.movie_id
       JOIN theatres t ON t.id = s.theatre_id
       JOIN cities c ON c.id = s.city_id
       JOIN districts d ON d.id = s.district_id
       LEFT JOIN theatre_aliases ta ON ta.theatre_id = t.id AND ta.platform_id = s.platform_id
       WHERE s.show_date >= date('now', 'localtime', '-1 day')
       ORDER BY d.name, t.name, s.show_date, s.show_time`,
    )
    .all();
}

function readMetadataTheatres(database) {
  return database
    .prepare(
      `SELECT t.id AS theatre_db_id, t.name AS theatre_name, t.address AS theatre_address,
              t.pin AS theatre_pin, t.lat AS theatre_lat, t.lng AS theatre_lng,
              t.district_confidence, t.source_hub, t.source_hubs_json, t.source_url AS theatre_source_url,
              t.screens_count, t.screens_json, t.formats_json AS theatre_formats_json,
              t.session_dates_json, t.last_seen AS theatre_last_seen,
              ta.external_id AS cinema_external_id,
              c.name AS city_name, d.name AS district_name, d.slug AS district_slug
       FROM theatres t
       JOIN theatre_aliases ta ON ta.theatre_id = t.id
       JOIN platforms p ON p.id = ta.platform_id AND p.code = 'district'
       JOIN cities c ON c.id = t.city_id
       JOIN districts d ON d.id = t.district_id
       WHERE t.source_url IS NOT NULL AND t.source_url != ''
       ORDER BY d.name, t.name`,
    )
    .all();
}

function readLatestLiveRun(database) {
  return database
    .prepare(
      `SELECT r.* FROM collection_runs r
       JOIN platforms p ON p.id = r.platform_id AND p.code = 'district'
       WHERE r.data_mode = 'live' AND r.status IN ('success', 'partial')
       ORDER BY r.id DESC LIMIT 1`,
    )
    .get();
}

export function buildSnapshot({ shows, metadataTheatres = [], latestRun = null, hubsReport = null, generatedAt, existingLocations = new Map() }) {
  const usedMovieSlugs = new Map();
  const movies = new Map();
  const theatres = new Map();
  const usedTheatreSlugs = new Map();

  const ensureTheatreEntry = (row) => {
    const cinemaKey = String(row.cinema_external_id || row.theatre_db_id);
    const theatreId = `dist-thr-${cinemaKey}`;
    if (theatres.has(theatreId)) return theatres.get(theatreId);

    const districtSlug = slugify(row.district_slug || row.district_name || 'unassigned');
    const districtName = row.district_name || 'unassigned';
    const hasCoords = Number.isFinite(row.theatre_lat) && Number.isFinite(row.theatre_lng) && row.theatre_lat !== 0 && row.theatre_lng !== 0;

    const previousLocation = existingLocations.get(theatreId);
    const preserveVerifiedLocation = previousLocation?.locationVerificationStatus === 'verified' &&
      Boolean(previousLocation.locationSource && previousLocation.lastLocationVerifiedAt) &&
      Number.isFinite(previousLocation.lat) && previousLocation.lat >= 7 && previousLocation.lat <= 13.5 &&
      Number.isFinite(previousLocation.lng) && previousLocation.lng >= 74 && previousLocation.lng <= 78.5;

    let slug = slugify(row.theatre_name) || `cinema-${cinemaKey}`;
    const collision = usedTheatreSlugs.get(slug);
    if (collision && collision !== theatreId) slug = `${slug}-${cinemaKey}`;
    usedTheatreSlugs.set(slug, theatreId);

    const entry = {
      id: theatreId,
      name: row.theatre_name,
      slug,
      address: preserveVerifiedLocation
        ? previousLocation.address
        : row.theatre_address || `${row.city_name}, ${districtName}, Kerala`,
      pin: row.theatre_pin || null,
      district: districtName,
      districtSlug,
      districtConfidence: row.district_confidence || null,
      sourceHub: row.source_hub || null,
      sourceHubs: parseJsonSafe(row.source_hubs_json, row.source_hub ? [row.source_hub] : []),
      sourceUrl: row.theatre_source_url || null,
      cityName: row.city_name,
      lat: preserveVerifiedLocation ? previousLocation.lat : hasCoords ? row.theatre_lat : 0,
      lng: preserveVerifiedLocation ? previousLocation.lng : hasCoords ? row.theatre_lng : 0,
      mapLocationVerified: preserveVerifiedLocation,
      locationSource: preserveVerifiedLocation
        ? previousLocation.locationSource
        : hasCoords ? 'District public listing (unverified)' : null,
      locationVerificationStatus: preserveVerifiedLocation ? 'verified' : 'unverified',
      lastLocationVerifiedAt: preserveVerifiedLocation ? previousLocation.lastLocationVerifiedAt : null,
      screensCount: row.screens_count ?? null,
      screens: parseJsonSafe(row.screens_json, []),
      sessionDates: parseJsonSafe(row.session_dates_json, []),
      lastSeen: row.theatre_last_seen || generatedAt,
      formats: new Set(parseJsonSafe(row.theatre_formats_json, [])),
      shows: [],
    };
    theatres.set(theatreId, entry);
    return entry;
  };

  for (const tRow of metadataTheatres) {
    ensureTheatreEntry(tRow);
  }

  for (const row of shows) {
    const movieId = `dist-mov-${row.movie_db_id}`;
    if (!movies.has(movieId)) {
      let slug = slugify(row.movie_name) || `movie-${row.movie_db_id}`;
      const collision = usedMovieSlugs.get(slug);
      if (collision && collision !== movieId) slug = `${slug}-${row.movie_db_id}`;
      usedMovieSlugs.set(slug, movieId);
      const rawTitles = parseJsonSafe(row.raw_titles_json, [row.movie_name]);
      movies.set(movieId, {
        id: movieId,
        title: row.movie_name,
        rawTitles: rawTitles.length ? rawTitles : [row.movie_name],
        slug,
        synopsis: '',
        languages: row.movie_language ? [row.movie_language] : [],
        genres: [],
        year: row.release_year ?? null,
        releaseYear: row.release_year ?? null,
        status: 'now_showing',
        dataQuality: 'live',
        source: 'district',
        lastUpdatedAt: row.movie_last_seen || generatedAt,
      });
    } else if (row.language) {
      const m = movies.get(movieId);
      if (!m.languages.includes(row.language)) m.languages.push(row.language);
    }

    const theatre = ensureTheatreEntry(row);
    const fmtInfo = resolveFormatSlug(row.format_raw || row.format);
    const resolvedSlug = row.format_slug || fmtInfo.formatSlug;
    if (resolvedSlug) theatre.formats.add(resolvedSlug);
    else if (row.format_raw || row.format) theatre.formats.add(row.format_raw || row.format);

    const pricePaise = row.price === null || row.price === undefined ? null : Math.round(Number(row.price) * 100);
    const seats = /^(\d+)\/(\d+)$/.exec(String(row.seat_availability || ''));
    const available = seats ? Number(seats[1]) : null;
    const isStale = row.show_status === 'stale';

    theatre.shows.push({
      id: `dist-show-${row.id}`,
      movieId,
      startsAt: `${row.show_date}T${row.show_time}:00+05:30`,
      date: row.show_date,
      time: row.show_time,
      language: row.language || row.movie_language || 'Malayalam',
      format: row.format_raw || row.format || '2D',
      formatRaw: row.format_raw || row.format || null,
      formatSlug: resolvedSlug || null,
      screen: row.screen || null,
      status: isStale ? 'stale' : available === 0 ? 'sold_out' : 'selling',
      listingStatus: isStale ? 'stale' : 'active',
      priceFromPaise: pricePaise ?? 0,
      lowestPrice: row.price ?? null,
      currency: row.currency || 'INR',
      availableSeats: available,
      bookingUrl: row.booking_url || theatre.sourceUrl || null,
      source: 'district',
      dataQuality: 'live',
      fetchedAt: row.fetched_at || generatedAt,
      lastUpdatedAt: row.fetched_at || generatedAt,
    });
  }

  const theatreList = [...theatres.values()].map((theatre) => ({
    ...theatre,
    formats: [...theatre.formats].sort(),
  }));

  const aliasesByDistrict = { ernakulam: ['kochi'], thiruvananthapuram: ['trivandrum'], kozhikode: ['calicut'] };
  const cityList = KERALA_DISTRICTS.map((d) => {
    const distTheatres = theatreList.filter((t) => t.districtSlug === d.slug);
    const filmIds = new Set(distTheatres.flatMap((t) => t.shows.map((s) => s.movieId)));
    const activeShows = distTheatres.reduce((sum, t) => sum + t.shows.filter((s) => s.listingStatus === 'active').length, 0);
    const nearest = distTheatres.length === 0
      ? nearestTheatresForDistrict(d.slug, theatreList, 6).map((t) => ({
          id: t.id,
          name: t.name,
          slug: t.slug,
          address: t.address,
          district: t.district,
          districtSlug: t.districtSlug,
          distanceKm: t.distanceKm,
          sourceUrl: t.sourceUrl,
        }))
      : [];
    return {
      slug: d.slug,
      name: d.name,
      district: d.name,
      aliases: aliasesByDistrict[d.slug] || [],
      citySlugs: aliasesByDistrict[d.slug] || [],
      theatresCount: distTheatres.length,
      filmsCount: filmIds.size,
      showsCount: distTheatres.reduce((sum, t) => sum + t.shows.length, 0),
      activeShowsCount: activeShows,
      nearestTheatres: nearest,
    };
  });

  const runReport = parseJsonSafe(latestRun?.report_json, null);
  const allShows = theatreList.flatMap((t) => t.shows);

  return {
    generatedAt,
    source: 'district',
    attribution: 'Showtimes, formats and lowest ticket prices from District by Zomato public listings. District lists selected chains and multiplexes, not every theatre in Kerala.',
    locationAttribution: 'Location data © OpenStreetMap contributors; unverified locations are not pinned.',
    coverage: {
      hubsDiscovered: runReport?.hubs?.discovered ?? hubsReport?.keralaHubCount ?? 0,
      hubsRead: runReport?.hubs?.read ?? hubsReport?.keralaHubCount ?? 0,
      hubsFailed: runReport?.hubs?.failed ?? hubsReport?.failedHubs?.length ?? 0,
      theatres: theatreList.length,
      films: movies.size,
      shows: allShows.length,
      activeShows: allShows.filter((s) => s.listingStatus === 'active').length,
      staleShows: allShows.filter((s) => s.listingStatus === 'stale').length,
      lastRunAt: latestRun?.finished_at || generatedAt,
      unmappedFormats: runReport?.problems?.unmappedFormats || [],
      unassignedDistrictsCount: theatreList.filter((t) => t.districtSlug === 'unassigned').length,
      gatesPassed: latestRun?.gates_passed === 1,
    },
    cities: cityList,
    movies: [...movies.values()],
    theatres: theatreList,
    stats: {
      cities: cityList.length,
      districtsCovered: cityList.filter((c) => c.theatresCount > 0).length,
      movies: movies.size,
      theatres: theatreList.length,
      shows: allShows.length,
      activeShows: allShows.filter((s) => s.listingStatus === 'active').length,
      staleShows: allShows.filter((s) => s.listingStatus === 'stale').length,
      pricedShows: allShows.filter((show) => show.priceFromPaise > 0).length,
    },
  };
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const outPath = args.out ? path.resolve(process.cwd(), String(args.out)) : defaultOut;
  const databaseFile = args.db ? path.resolve(String(args.db)) : config.database.file;

  if (!fs.existsSync(databaseFile)) {
    console.error(`[snapshot] database not found: ${databaseFile}. Run the collector first.`);
    process.exit(1);
  }

  const database = new Database(databaseFile, { readonly: true });
  const latestRun = readLatestLiveRun(database);
  if (latestRun && latestRun.gates_passed === 0 && !args.force) {
    database.close();
    console.error(`[snapshot] latest run #${latestRun.id} failed publish gates; preserving existing live snapshot at ${outPath}. Pass --force to override.`);
    process.exit(1);
  }

  const shows = readShows(database);
  const metadataTheatres = readMetadataTheatres(database);
  database.close();

  if (!shows.length && !metadataTheatres.length) {
    console.error('[snapshot] no District data in the database. Run `npm run collect -- --platform district --method live` first.');
    process.exit(1);
  }

  let hubsReport = null;
  if (config.paths?.hubsFile && fs.existsSync(config.paths.hubsFile)) {
    hubsReport = parseJsonSafe(fs.readFileSync(config.paths.hubsFile, 'utf8'), null);
  }

  const generatedAt = new Date().toISOString();
  const existingSnapshot = fs.existsSync(outPath) ? parseJsonSafe(fs.readFileSync(outPath, 'utf8'), null) : null;
  const existingLocations = new Map((existingSnapshot?.theatres ?? []).map((theatre) => [theatre.id, theatre]));
  const snapshot = buildSnapshot({ shows, metadataTheatres, latestRun, hubsReport, generatedAt, existingLocations });

  const tmdbKey = String(args['tmdb-key'] || process.env.TMDB_API_KEY || '').trim();
  if (args['skip-tmdb']) {
    console.log('[snapshot] TMDB enrichment skipped (--skip-tmdb)');
  } else if (!tmdbKey) {
    console.warn('[snapshot] TMDB_API_KEY is not set: writing posters-less snapshot.');
  } else {
    const details = await fetchTmdbDetails(snapshot.movies, tmdbKey);
    applyTmdbDetails(snapshot, details);
    console.log(`[snapshot] tmdb matched ${details.size}/${snapshot.movies.length} movies · ${snapshot.stats.posters} posters`);
  }

  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  const tmpPath = `${outPath}.tmp`;
  fs.writeFileSync(tmpPath, `${JSON.stringify(snapshot, null, 2)}\n`, 'utf8');
  fs.renameSync(tmpPath, outPath);

  console.log(`[snapshot] wrote ${outPath}`);
  console.log(`[snapshot] ${snapshot.stats.movies} movies · ${snapshot.stats.theatres} theatres · ${snapshot.stats.shows} shows (${snapshot.stats.activeShows} active, ${snapshot.stats.staleShows} stale) across ${snapshot.stats.districtsCovered}/14 districts`);
}

if (import.meta.url === `file://${process.argv[1]}` || process.argv[1]?.endsWith('export-site-snapshot.js')) {
  await main();
}
