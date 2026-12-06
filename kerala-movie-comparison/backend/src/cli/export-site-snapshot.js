#!/usr/bin/env node
/**
 * Exports the collected District showtimes from this app's SQLite database into
 * the ShowScout site's provider snapshot.
 *
 *   npm run snapshot:site
 *   npm run snapshot:site -- --out ../../packages/providers/src/data/district-snapshot.json
 *
 * The site is deployed as static assets plus a serverless API with no writable
 * database, so its live catalogue is served from this committed snapshot. Run
 * this after a collection and commit the regenerated JSON.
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
import { fetchWithTimeout } from '../lib/http.js';
import { loadRobots } from '../crawlers/robots.js';
import { DISTRICT_ORIGIN, DISTRICT_CITIES, extractCinemas, parseNextData } from '../crawlers/districtLive.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const defaultOut = path.resolve(here, '../../../../packages/providers/src/data/district-snapshot.json');
const repoRoot = path.resolve(here, '../../../..');

// The TMDB key lives in the site's root .env; read it without overriding the
// backend's own environment.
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

// ---------------------------------------------------------------------------
// TMDB posters and film metadata
// ---------------------------------------------------------------------------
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

/**
 * Matches each collected movie to TMDB by exact normalised title only, so a
 * missing or ambiguous title gets no poster instead of the wrong film's.
 */
async function fetchTmdbDetails(movies, apiKey, delayMs = 150) {
  const details = new Map();
  for (const movie of movies) {
    const wanted = normalizeTitle(movie.title);
    if (!wanted) continue;
    try {
      if (delayMs) await sleep(delayMs);
      const search = await tmdbGet(
        `/search/movie?query=${encodeURIComponent(movie.title)}&language=en-IN&include_adult=false`,
        apiKey,
      );
      const candidates = (search.results ?? []).filter(
        (row) => normalizeTitle(row.title) === wanted || normalizeTitle(row.original_title) === wanted,
      );
      if (!candidates.length) {
        console.warn(`[snapshot] tmdb: no exact title match for "${movie.title}"`);
        continue;
      }
      const best = candidates.sort((left, right) => (right.popularity ?? 0) - (left.popularity ?? 0))[0];
      if (delayMs) await sleep(delayMs);
      const film = await tmdbGet(`/movie/${best.id}?language=en-IN`, apiKey);
      details.set(movie.id, {
        tmdbId: best.id,
        posterUrl: best.poster_path ? `${TMDB_POSTER_BASE}${best.poster_path}` : null,
        synopsis: film.overview || '',
        genres: (film.genres ?? []).map((genre) => genre.name),
        runtimeMinutes: film.runtime ?? null,
        releaseDate: film.release_date || null,
        voteAverage: typeof film.vote_average === 'number' ? film.vote_average : null,
        voteCount: film.vote_count ?? null,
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
    if (found.genres.length) movie.genres = found.genres;
    if (found.releaseDate) movie.releaseDate = found.releaseDate;
    if (found.runtimeMinutes) movie.runtimeMinutes = found.runtimeMinutes;
    if (found.voteAverage !== null) movie.voteAverage = found.voteAverage;
    if (found.voteCount !== null) movie.voteCount = found.voteCount;
    movie.tmdbId = found.tmdbId;
  }
  snapshot.stats.tmdbMatched = details.size;
  snapshot.stats.posters = snapshot.movies.filter((movie) => movie.posterUrl).length;
}

/** cinema id -> listing metadata, read from the public city pages. */
async function loadCinemaDirectory({ userAgent, timeoutMs, delayMs }) {
  const robots = await loadRobots(DISTRICT_ORIGIN, { timeoutMs, userAgent });
  const directory = new Map();

  for (const entry of DISTRICT_CITIES) {
    const url = `${DISTRICT_ORIGIN}/movies/cinemas-in-${entry.slug}`;
    try {
      if (delayMs) await sleep(delayMs);
      const response = await fetchWithTimeout(url, {
        timeoutMs,
        headers: { accept: 'text/html', 'accept-language': 'en-IN,en;q=0.9', 'user-agent': userAgent },
      });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const cinemas = extractCinemas(parseNextData(await response.text()));
      for (const cinema of cinemas) directory.set(String(cinema.id), cinema);
      console.log(`[snapshot] ${entry.city}: ${cinemas.length} cinemas`);
    } catch (error) {
      console.warn(`[snapshot] ${entry.city}: ${error.message} (falling back to district centre for unmatched cinemas)`);
    }
  }

  if (robots.error) console.warn(`[snapshot] robots.txt: ${robots.error}`);
  return directory;
}

function readShows(database) {
  return database
    .prepare(
      `SELECT s.id, s.show_date, s.show_time, s.language, s.format, s.price, s.seat_availability, s.last_seen_at,
              m.id AS movie_db_id, m.name AS movie_name, m.language AS movie_language,
              t.id AS theatre_db_id, t.name AS theatre_name,
              ta.external_id AS cinema_external_id,
              c.name AS city_name, d.name AS district_name
       FROM showtimes s
       JOIN platforms p ON p.id = s.platform_id AND p.code = 'district'
       JOIN movies m ON m.id = s.movie_id
       JOIN theatres t ON t.id = s.theatre_id
       JOIN cities c ON c.id = s.city_id
       JOIN districts d ON d.id = s.district_id
       LEFT JOIN theatre_aliases ta ON ta.theatre_id = t.id AND ta.platform_id = s.platform_id
       WHERE s.show_date >= date('now', 'localtime')
       ORDER BY d.name, t.name, s.show_date, s.show_time`,
    )
    .all();
}

function buildSnapshot({ shows, directory, generatedAt, existingLocations = new Map() }) {
  const cityCentres = new Map();
  for (const entry of DISTRICT_CITIES) {
    const districtSlug = slugify(entry.district);
    if (!cityCentres.has(districtSlug)) {
      cityCentres.set(districtSlug, { slug: districtSlug, name: entry.district, district: entry.district, aliases: [] });
    }
  }
  const aliasesByDistrict = { ernakulam: ['kochi'], thiruvananthapuram: ['trivandrum'] };
  for (const city of cityCentres.values()) {
    city.citySlugs = aliasesByDistrict[city.slug] || [];
  }

  const usedMovieSlugs = new Map();
  const movies = new Map();
  const theatres = new Map();
  const usedTheatreSlugs = new Map();

  for (const row of shows) {
    const districtSlug = slugify(row.district_name);
    if (!cityCentres.has(districtSlug)) {
      cityCentres.set(districtSlug, {
        slug: districtSlug,
        name: row.district_name,
        district: row.district_name,
        aliases: [],
        citySlugs: [],
      });
    }

    // --- movie -------------------------------------------------------------
    const movieId = `dist-mov-${row.movie_db_id}`;
    if (!movies.has(movieId)) {
      let slug = slugify(row.movie_name) || `movie-${row.movie_db_id}`;
      const collision = usedMovieSlugs.get(slug);
      if (collision && collision !== movieId) slug = `${slug}-${row.movie_db_id}`;
      usedMovieSlugs.set(slug, movieId);
      movies.set(movieId, {
        id: movieId,
        title: row.movie_name,
        slug,
        synopsis: '',
        languages: row.movie_language ? [row.movie_language] : [],
        genres: [],
        status: 'now_showing',
        dataQuality: 'live',
        source: 'district',
        lastUpdatedAt: generatedAt,
      });
    }

    // --- theatre -----------------------------------------------------------
    const cinemaKey = String(row.cinema_external_id || row.theatre_db_id);
    const theatreId = `dist-thr-${cinemaKey}`;
    if (!theatres.has(theatreId)) {
      const listing = directory.get(cinemaKey);
      const centreFallback = { lat: 0, lng: 0 };
      const previousLocation = existingLocations.get(theatreId);
      const preserveVerifiedLocation = previousLocation?.locationVerificationStatus === 'verified' &&
        Boolean(previousLocation.locationSource && previousLocation.lastLocationVerifiedAt) &&
        Number.isFinite(previousLocation.lat) && previousLocation.lat >= 7 && previousLocation.lat <= 13.5 &&
        Number.isFinite(previousLocation.lng) && previousLocation.lng >= 74 && previousLocation.lng <= 78.5;
      const hasListingCoordinates = Number.isFinite(listing?.latitude) && Number.isFinite(listing?.longitude);
      let slug = slugify(row.theatre_name) || `cinema-${cinemaKey}`;
      const collision = usedTheatreSlugs.get(slug);
      if (collision && collision !== theatreId) slug = `${slug}-${cinemaKey}`;
      usedTheatreSlugs.set(slug, theatreId);

      theatres.set(theatreId, {
        id: theatreId,
        name: listing?.name || row.theatre_name,
        slug,
        address: preserveVerifiedLocation
          ? previousLocation.address
          : listing?.address || `${row.city_name}, ${row.district_name}, Kerala`,
        districtSlug,
        cityName: row.city_name,
        lat: preserveVerifiedLocation ? previousLocation.lat : hasListingCoordinates ? listing.latitude : centreFallback.lat,
        lng: preserveVerifiedLocation ? previousLocation.lng : hasListingCoordinates ? listing.longitude : centreFallback.lng,
        mapLocationVerified: preserveVerifiedLocation,
        locationSource: preserveVerifiedLocation
          ? previousLocation.locationSource
          : hasListingCoordinates ? 'District public listing (unverified)' : null,
        locationVerificationStatus: preserveVerifiedLocation ? 'verified' : 'unverified',
        lastLocationVerifiedAt: preserveVerifiedLocation ? previousLocation.lastLocationVerifiedAt : null,
        formats: new Set(),
        shows: [],
      });
    }

    const theatre = theatres.get(theatreId);
    if (row.format) theatre.formats.add(row.format);

    const pricePaise = row.price === null || row.price === undefined ? null : Math.round(Number(row.price) * 100);
    const seats = /^(\d+)\/(\d+)$/.exec(String(row.seat_availability || ''));
    const available = seats ? Number(seats[1]) : null;

    theatre.shows.push({
      id: `dist-show-${row.id}`,
      movieId,
      startsAt: `${row.show_date}T${row.show_time}:00+05:30`,
      language: row.language || (row.movie_language ?? 'Malayalam'),
      format: row.format || '2D',
      status: available === 0 ? 'sold_out' : 'selling',
      priceFromPaise: pricePaise ?? 0,
      availableSeats: available,
      source: 'district',
      dataQuality: 'live',
      lastUpdatedAt: row.last_seen_at || generatedAt,
    });
  }

  const cityList = [...cityCentres.values()].map((city) => ({
    slug: city.slug,
    name: city.name,
    district: city.district,
    aliases: city.aliases || [],
    citySlugs: city.citySlugs || [],
  }));

  const theatreList = [...theatres.values()].map((theatre) => ({
    ...theatre,
    formats: [...theatre.formats].sort(),
  }));

  return {
    generatedAt,
    source: 'district',
    attribution: 'Showtimes, formats and prices from District (district.in) public listings.',
    locationAttribution: 'Location data © OpenStreetMap contributors; unverified locations are not pinned.',
    cities: cityList,
    movies: [...movies.values()],
    theatres: theatreList,
    stats: {
      cities: cityList.length,
      movies: movies.size,
      theatres: theatreList.length,
      shows: theatreList.reduce((total, theatre) => total + theatre.shows.length, 0),
      pricedShows: theatreList.reduce(
        (total, theatre) => total + theatre.shows.filter((show) => show.priceFromPaise > 0).length,
        0,
      ),
    },
  };
}

const args = parseArgs(process.argv.slice(2));
const outPath = args.out ? path.resolve(process.cwd(), String(args.out)) : defaultOut;
const databaseFile = args.db ? path.resolve(String(args.db)) : config.database.file;

if (!fs.existsSync(databaseFile)) {
  console.error(`[snapshot] database not found: ${databaseFile}. Run the collector first.`);
  process.exit(1);
}

const database = new Database(databaseFile, { readonly: true });
const shows = readShows(database);
database.close();

if (!shows.length) {
  console.error('[snapshot] no District showtimes in the database. Run `npm run collect -- --platform district` first.');
  process.exit(1);
}

const directory = await loadCinemaDirectory({
  userAgent: config.connectors.district.userAgent,
  timeoutMs: config.connectors.district.requestTimeoutMs,
  delayMs: 600,
});

const generatedAt = new Date().toISOString();
const existingSnapshot = fs.existsSync(outPath) ? JSON.parse(fs.readFileSync(outPath, 'utf8')) : null;
const existingLocations = new Map((existingSnapshot?.theatres ?? []).map((theatre) => [theatre.id, theatre]));
const snapshot = buildSnapshot({ shows, directory, generatedAt, existingLocations });

const tmdbKey = String(args['tmdb-key'] || process.env.TMDB_API_KEY || '').trim();
if (args['skip-tmdb']) {
  console.log('[snapshot] TMDB enrichment skipped (--skip-tmdb)');
} else if (!tmdbKey) {
  console.warn('[snapshot] TMDB_API_KEY is not set: writing posters-less snapshot. Set it in the site .env or pass --tmdb-key.');
} else {
  const details = await fetchTmdbDetails(snapshot.movies, tmdbKey);
  applyTmdbDetails(snapshot, details);
  console.log(`[snapshot] tmdb matched ${details.size}/${snapshot.movies.length} movies · ${snapshot.stats.posters} posters`);
}

fs.mkdirSync(path.dirname(outPath), { recursive: true });
fs.writeFileSync(outPath, `${JSON.stringify(snapshot, null, 2)}\n`, 'utf8');

console.log(`[snapshot] wrote ${outPath}`);
console.log(`[snapshot] ${snapshot.stats.movies} movies · ${snapshot.stats.theatres} theatres · ${snapshot.stats.shows} shows across ${snapshot.stats.cities} districts${snapshot.stats.posters ? ` · ${snapshot.stats.posters} posters` : ''}`);
