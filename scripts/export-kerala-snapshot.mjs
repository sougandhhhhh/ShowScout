#!/usr/bin/env node
/**
 * Exports unified live Kerala cinema data (BookMyShow + District by Zomato)
 * from `kerala-movie-comparison/data/database/kerala-movies.sqlite` into
 * `packages/providers/src/data/kerala-live-snapshot.json`.
 *
 * Uses Node's built-in `node:sqlite` (Node 22.5+ / 24+) with zero extra deps.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';

const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(here, '..');
const dbPath = path.join(repoRoot, 'kerala-movie-comparison', 'data', 'database', 'kerala-movies.sqlite');
const outPath = path.join(repoRoot, 'packages', 'providers', 'src', 'data', 'kerala-live-snapshot.json');

const SOUND_PATTERNS = [
  [/dolby\s*atmos/i, 'Dolby Atmos'],
  [/dts\s*:?\s*x/i, 'DTS:X'],
  [/auro\s*11\.1/i, 'Auro 11.1'],
  [/dolby\s*7\.1/i, 'Dolby 7.1'],
  [/dolby\s*5\.1/i, 'Dolby 5.1'],
  [/dolby\s*digital/i, 'Dolby Digital'],
  [/imax\s*sound/i, 'IMAX Sound'],
];

const FORMAT_ONLY_TOKENS = new Set([
  '2d', '3d', 'imax', 'imax 2d', 'imax 3d', '4dx', '4dx 3d', 'epiq', 'ice', 'mx4d',
  '2k', '4k', '4k rgb laser', '2k dolby atmos', 'dolby atmos', 'dts:x', 'auro 11.1',
  'dolby 7.1', 'dolby 5.1', 'dolby vision', 'screenx',
]);

function normalizeScreen(rawScreen) {
  if (!rawScreen) return { screen: null, status: 'unavailable' };
  const trimmed = String(rawScreen).trim();
  if (!trimmed) return { screen: null, status: 'unavailable' };
  if (FORMAT_ONLY_TOKENS.has(trimmed.toLowerCase())) {
    return { screen: null, status: 'unavailable' };
  }
  return { screen: trimmed, status: 'available' };
}

function splitFormatAndSound(rawFormat, rawSound) {
  const fmtRaw = String(rawFormat || '2D').trim();
  let sound = rawSound ? String(rawSound).trim() : null;
  let fmt = fmtRaw;
  for (const [re, label] of SOUND_PATTERNS) {
    if (re.test(fmt)) {
      if (!sound) sound = label;
      fmt = fmt.replace(re, '').replace(/\s+/g, ' ').trim();
    }
  }
  if (!fmt) fmt = '2D';
  return { format: fmt, formatRaw: fmtRaw, soundFormat: sound };
}

function safeJsonParse(raw, fallback) {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw);
  } catch {
    return fallback;
  }
}

function validHttpUrl(url) {
  if (!url) return null;
  const s = String(url).trim();
  return s.startsWith('https://') || s.startsWith('http://') ? s : null;
}

function normalizeLocationKey(value) {
  return String(value || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim().replace(/\s+/g, ' ');
}

function theatreLocationKey(theatre) {
  return `${normalizeLocationKey(theatre.districtSlug)}|${normalizeLocationKey(theatre.name)}`;
}

function isVerifiedTheatreLocation(theatre) {
  return theatre?.locationVerificationStatus === 'verified' &&
    theatre.mapLocationVerified === true &&
    Boolean(theatre.locationSource && String(theatre.locationSource).trim()) &&
    Boolean(theatre.lastLocationVerifiedAt && Number.isFinite(Date.parse(theatre.lastLocationVerifiedAt))) &&
    Number.isFinite(theatre.lat) && Number.isFinite(theatre.lng);
}

function distanceMeters(left, right) {
  const radians = (degrees) => degrees * Math.PI / 180;
  const lat1 = radians(left.lat);
  const lat2 = radians(right.lat);
  const dLat = lat2 - lat1;
  const dLng = radians(right.lng - left.lng);
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLng / 2) ** 2;
  return 6_371_000 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function mergeVerifiedTheatreLocations(snapshot, previous, districtSnapshot) {
  const previousByKey = new Map((previous?.theatres ?? []).map((theatre) => [
    `${String(theatre.id)}|${theatreLocationKey(theatre)}`,
    theatre,
  ]));
  const districtByKey = new Map((districtSnapshot?.theatres ?? [])
    .filter(isVerifiedTheatreLocation)
    .map((theatre) => [theatreLocationKey(theatre), theatre]));

  for (const theatre of snapshot.theatres) {
    const key = theatreLocationKey(theatre);
    const prior = previousByKey.get(`${String(theatre.id)}|${key}`);
    const district = districtByKey.get(key);
    const verifiedPrior = isVerifiedTheatreLocation(prior);
    const verifiedDistrict = isVerifiedTheatreLocation(district);
    const location = verifiedPrior ? prior : verifiedDistrict ? district : null;
    if (!location) {
      if (prior?.locationVerificationStatus) {
        Object.assign(theatre, {
          mapLocationVerified: false,
          locationSource: prior.locationSource ?? null,
          locationVerificationStatus: prior.locationVerificationStatus,
          lastLocationVerifiedAt: prior.lastLocationVerifiedAt ?? null,
        });
      }
      continue;
    }

    Object.assign(theatre, {
      lat: location.lat,
      lng: location.lng,
      mapLocationVerified: true,
      locationSource: location.locationSource,
      locationVerificationStatus: 'verified',
      lastLocationVerifiedAt: location.lastLocationVerifiedAt,
    });

    if (verifiedPrior && verifiedDistrict && distanceMeters(prior, district) > 100) {
      theatre.mapLocationVerified = false;
      theatre.locationVerificationStatus = 'needs_review';
    }
  }
  snapshot.locationAttribution = 'Verified theatre coordinates retain source and verification time; original theatre addresses are preserved.';
  return snapshot;
}

const MONTHS = {
  jan: '01', feb: '02', mar: '03', apr: '04', may: '05', jun: '06',
  jul: '07', aug: '08', sep: '09', oct: '10', nov: '11', dec: '12',
};

function normalizeReleaseDate(raw) {
  if (!raw) return null;
  const s = String(raw).trim();
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10);
  const m = s.match(/^(\d{1,2})\s+([A-Za-z]{3,9}),?\s+(\d{4})$/);
  if (m) {
    const mon = MONTHS[m[2].slice(0, 3).toLowerCase()];
    if (mon) return `${m[3]}-${mon}-${m[1].padStart(2, '0')}`;
  }
  return null;
}

export function buildKeralaSnapshotFromDb(sqlitePath = dbPath) {
  const db = new DatabaseSync(sqlitePath, { readOnly: true });

  const districtsRows = db.prepare(`
    SELECT d.id, d.name, d.slug,
           c.status AS coverage_status,
           c.last_success_at,
           c.source_updated_at
    FROM districts d
    LEFT JOIN bms_district_coverage c ON c.district_slug = d.slug
    ORDER BY d.name ASC
  `).all();

  const movieRows = db.prepare(`
    SELECT m.id, m.name, m.normalized_name, m.language, m.canonical_key,
           m.poster_url, m.synopsis, m.genres_json, m.certification, m.runtime_minutes,
           m.release_year,
           mm.event_code, mm.poster_url AS mm_poster_url, mm.banner_url, mm.synopsis AS mm_synopsis,
           mm.censor_rating, mm.rating_score, mm.rating_votes, mm.genres_json AS mm_genres_json,
           mm.languages_json AS mm_languages_json, mm.release_date AS mm_release_date, mm.detail_url AS mm_detail_url, mm.updated_at AS mm_updated_at
    FROM movies m
    LEFT JOIN movie_metadata mm ON mm.rowid = (
      SELECT mm2.rowid FROM movie_metadata mm2
      WHERE mm2.movie_id = m.id
      ORDER BY (mm2.poster_url IS NOT NULL) DESC, mm2.updated_at DESC
      LIMIT 1
    )
    WHERE m.is_active = 1
    ORDER BY m.name ASC
  `).all();

  const theatreRows = db.prepare(`
    SELECT t.id, t.name, t.normalized_name, t.district_id, d.slug AS district_slug, d.name AS district_name,
           c.name AS city_name, t.address, t.chain, t.lat, t.lng, t.pin, t.formats_json,
           t.source_url, t.detail_url, t.last_seen, t.updated_at
    FROM theatres t
    JOIN districts d ON d.id = t.district_id
    LEFT JOIN cities c ON c.id = t.city_id
    WHERE t.is_active = 1
    ORDER BY d.name ASC, t.name ASC
  `).all();

  const showRows = db.prepare(`
    SELECT s.id, s.platform_id, p.code AS platform_code, p.name AS platform_name,
           s.movie_id, s.theatre_id, s.district_id, d.slug AS district_slug, d.name AS district_name,
           s.show_date, s.show_time, s.language, s.format, s.format_raw, s.sound_format,
           s.screen, s.screen_information_status, s.price, s.price_max, s.currency,
           s.seat_availability, s.booking_url, s.external_show_id,
           s.source_updated_at, s.fetched_at, s.last_seen_at
    FROM showtimes s
    JOIN platforms p ON p.id = s.platform_id
    JOIN districts d ON d.id = s.district_id
    JOIN movies m ON m.id = s.movie_id
    JOIN theatres t ON t.id = s.theatre_id
    WHERE s.status = 'active' AND m.is_active = 1 AND t.is_active = 1
    ORDER BY s.show_date ASC, s.show_time ASC, s.id ASC
  `).all();

  const bmsLatest = db.prepare(`
    SELECT MAX(COALESCE(last_success_at, source_updated_at)) AS ts FROM bms_district_coverage
  `).get();
  const districtLatest = db.prepare(`
    SELECT MAX(COALESCE(finished_at, started_at)) AS ts FROM collection_runs WHERE platform_id = 2 AND status = 'success'
  `).get();
  const showLatestByPlatform = db.prepare(`
    SELECT platform_id, MAX(COALESCE(source_updated_at, fetched_at, last_seen_at)) AS ts
    FROM showtimes WHERE status = 'active'
    GROUP BY platform_id
  `).all();

  const latestMap = new Map(showLatestByPlatform.map((r) => [r.platform_id, r.ts]));
  const bmsUpdatedAt = bmsLatest?.ts || latestMap.get(1) || null;
  const districtUpdatedAt = districtLatest?.ts || latestMap.get(2) || null;

  const movies = movieRows.map((m) => {
    const langs = safeJsonParse(m.mm_languages_json, []);
    const primaryLang = m.language || (Array.isArray(langs) && langs[0]) || 'Malayalam';
    const languages = Array.from(new Set([primaryLang, ...(Array.isArray(langs) ? langs : [])].filter(Boolean)));
    const genres = safeJsonParse(m.mm_genres_json || m.genres_json, []);
    return {
      id: m.id,
      slug: m.canonical_key || m.normalized_name?.replace(/[^a-z0-9]+/g, '-') || `movie-${m.id}`,
      title: m.name,
      language: primaryLang,
      languages,
      genres: Array.isArray(genres) ? genres : [],
      posterUrl: validHttpUrl(m.mm_poster_url || m.poster_url),
      bannerUrl: validHttpUrl(m.banner_url),
      synopsis: m.mm_synopsis || m.synopsis || null,
      certification: m.censor_rating || m.certification || null,
      runtimeMinutes: m.runtime_minutes ?? null,
      ratingScore: m.rating_score ?? null,
      ratingVotes: m.rating_votes ?? null,
      releaseYear: m.release_year ?? null,
      releaseDate: normalizeReleaseDate(m.mm_release_date),
      eventCode: m.event_code || null,
      detailUrl: validHttpUrl(m.mm_detail_url),
    };
  });

  const theatres = theatreRows.map((t) => ({
    id: t.id,
    slug: `${t.district_slug}-${String(t.normalized_name || t.name).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')}`,
    name: t.name,
    districtId: t.district_id,
    districtSlug: t.district_slug,
    districtName: t.district_name,
    city: t.city_name || t.district_name,
    address: t.address || null,
    chain: t.chain || null,
    lat: t.lat ?? null,
    lng: t.lng ?? null,
    pin: t.pin || null,
    formats: safeJsonParse(t.formats_json, []),
    detailUrl: validHttpUrl(t.detail_url || t.source_url),
    lastSeen: t.last_seen || t.updated_at || null,
  }));

  const showtimes = showRows.map((s) => {
    const { screen, status: screenStatus } = normalizeScreen(s.screen);
    const { format, formatRaw, soundFormat } = splitFormatAndSound(s.format_raw || s.format, s.sound_format);
    const platformCode = s.platform_code === 'bms' ? 'bms' : 'district';
    const platformName = platformCode === 'bms' ? 'BookMyShow' : 'District';
    return {
      id: s.id,
      platform: platformCode,
      platformName,
      movieId: s.movie_id,
      theatreId: s.theatre_id,
      districtId: s.district_id,
      districtSlug: s.district_slug,
      districtName: s.district_name,
      showDate: s.show_date,
      showTime: s.show_time,
      language: s.language || 'Malayalam',
      format,
      formatRaw,
      soundFormat,
      screen,
      screenInformationStatus: screenStatus,
      price: s.price != null ? Number(s.price) : null,
      priceMax: s.price_max != null ? Number(s.price_max) : null,
      currency: s.currency || 'INR',
      seatAvailability: s.seat_availability || null,
      bookingUrl: validHttpUrl(s.booking_url),
      lastUpdatedAt: s.source_updated_at || s.fetched_at || s.last_seen_at || null,
    };
  });

  const districts = districtsRows.map((d) => ({
    id: d.id,
    name: d.name,
    slug: d.slug,
    status: d.coverage_status || 'operational',
    lastUpdatedAt: d.last_success_at || d.source_updated_at || bmsUpdatedAt || districtUpdatedAt,
  }));

  const generatedAt = new Date().toISOString();
  db.close();

  return {
    generatedAt,
    timezone: 'Asia/Kolkata',
    sources: {
      bookmyshow: {
        name: 'BookMyShow',
        code: 'bms',
        lastUpdatedAt: bmsUpdatedAt,
      },
      district: {
        name: 'District by Zomato',
        code: 'district',
        lastUpdatedAt: districtUpdatedAt,
      },
    },
    districts,
    movies,
    theatres,
    showtimes,
  };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const snapshot = buildKeralaSnapshotFromDb();
  const previous = fs.existsSync(outPath) ? JSON.parse(fs.readFileSync(outPath, 'utf8')) : null;
  const districtPath = path.join(repoRoot, 'packages', 'providers', 'src', 'data', 'district-snapshot.json');
  const districtSnapshot = fs.existsSync(districtPath) ? JSON.parse(fs.readFileSync(districtPath, 'utf8')) : null;
  mergeVerifiedTheatreLocations(snapshot, previous, districtSnapshot);
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, JSON.stringify(snapshot));
  const sizeKb = Math.round(fs.statSync(outPath).size / 1024);
  console.log(
    `Exported kerala-live-snapshot.json (${sizeKb} KB): ` +
    `${snapshot.districts.length} districts, ${snapshot.movies.length} movies, ` +
    `${snapshot.theatres.length} theatres, ${snapshot.showtimes.length} active showtimes`
  );
}
