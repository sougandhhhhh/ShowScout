import fs from 'node:fs';
import path from 'node:path';
import config from '../config/index.js';
import { getDb, platformIdByCode } from '../database/index.js';
import { fetchWithTimeout, RateLimiter } from '../lib/http.js';
import { normalizeTime } from '../lib/normalize.js';
import logger from '../lib/logger.js';
import { resolveFormatSlug } from '../models/formats.js';
import { deriveDistrict } from '../models/keralaDistrictMap.js';
import { BMS_KERALA_DISTRICTS, resolveBmsDistrictEntries } from '../models/bmsKeralaRegions.js';
import { collectBmsMonitor } from './bmsMonitor.js';
import {
  BMS_ORIGIN,
  extractCinemaLinks,
  extractMovieLinks,
  extractVenueShowtimes,
  looksChallenged,
  parseInitialState,
  venueNameFromTitle,
  venueShowtimesToFeedItems,
} from './bmsLive.js';
import { keralaToday } from './demoFeed.js';
import { isPathAllowed, loadRobots } from './robots.js';

const AVAIL_CODE_MAP = {
  '0': 'SOLD OUT',
  '1': 'ALMOST FULL',
  '2': 'FILLING FAST',
  '3': 'AVAILABLE',
};

const DATE_CHIP_STYLE = {
  'date-selected': 'BOOKABLE',
  'date-default': 'BOOKABLE',
  'date-disabled': 'NOT_OPEN',
};

const DEFAULT_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function addDays(isoDate, offset) {
  const date = new Date(`${isoDate}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + offset);
  return date.toISOString().slice(0, 10);
}

function normalizeDateCode(raw) {
  const s = String(raw ?? '').trim();
  const compact = /^(\d{4})(\d{2})(\d{2})$/.exec(s);
  if (compact) return `${compact[1]}-${compact[2]}-${compact[3]}`;
  const iso = /^(\d{4})-(\d{2})-(\d{2})/.exec(s);
  return iso ? `${iso[1]}-${iso[2]}-${iso[3]}` : null;
}

function titleFromSlug(slug) {
  return String(slug ?? '')
    .split('-')
    .filter(Boolean)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(' ');
}

function normalizeFormatAndLanguage(screenAttrRaw, langRaw) {
  const rawFormat = String(screenAttrRaw ?? '').trim() || '2D';
  const fmt = resolveFormatSlug(rawFormat);
  const language = String(langRaw ?? '').split(/[•|·]/)[0].trim() || null;
  return {
    format: fmt.formatSlug || rawFormat,
    formatRaw: rawFormat,
    formatSlug: fmt.formatSlug,
    language,
  };
}

/**
 * Parses BookMyShow `/api/movies-data/v4/showtimes-by-event/primary-dynamic` JSON
 * response cleanly, extracting movie metadata, bookable dates, sibling format
 * ET codes, venues, showtimes, category pricing, and categorical availability.
 */
export function parsePrimaryDynamicResponse(
  payload,
  {
    eventCode,
    movieTitleFallback = '',
    city,
    district,
    bookingUrl = null,
    sourceUpdatedAt = new Date().toISOString(),
    fetchedAt = new Date().toISOString(),
  },
) {
  const data = payload?.data || {};
  let movieName = movieTitleFallback;
  let languageHint = '';

  for (const w of data.topStickyWidgets || []) {
    if (w?.type === 'horizontal-text-list') {
      for (const item of w.data || []) {
        for (const row of item?.leftText?.data || []) {
          for (const c of row?.components || []) {
            if (String(c?.text || '').includes('•')) {
              languageHint = String(c.text).trim();
            }
          }
        }
      }
    }
  }

  const bs = data.bottomSheetData || {};
  for (const w of bs?.['format-selector']?.widgets || []) {
    if (w?.type === 'vertical-text-list') {
      for (const item of w.data || []) {
        if (item?.styleId === 'bottomsheet-subtitle' && item?.text) {
          movieName = String(item.text).trim();
        }
      }
    }
  }

  const dates = [];
  for (const w of data.topStickyWidgets || []) {
    if (w?.type !== 'horizontal-block-list') continue;
    for (const item of w.data || []) {
      const code = String(item?.id ?? '');
      if (/^20\d{6}$/.test(code)) {
        dates.push({
          dateCode: code,
          status: DATE_CHIP_STYLE[item?.styleId || ''] || 'UNKNOWN',
        });
      }
    }
  }

  const siblingFormats = [];
  const bsRaw = JSON.stringify(bs || {});
  const seenSiblingCodes = new Set();
  for (const m of bsRaw.matchAll(/ET\d{8}/g)) {
    const code = m[0].toUpperCase();
    if (code !== eventCode && !seenSiblingCodes.has(code)) {
      seenSiblingCodes.add(code);
      siblingFormats.push({ eventCode: code, format: '', language: '' });
    }
  }

  const discoveredVenues = [];
  const shows = [];

  for (const w of data.showtimeWidgets || []) {
    if (w?.type !== 'groupList') continue;
    const cards = [];
    for (const item of w.data || []) {
      if (item?.type === 'venueGroup') {
        for (const sub of item.data || []) {
          if (sub?.type === 'venue-card') cards.push(sub);
        }
      } else if (item?.type === 'venue-card') {
        cards.push(item);
      }
    }

    for (const card of cards) {
      const ad = card.additionalData || {};
      const venueCode = String(ad.venueCode || ad.VenueCode || '').trim();
      let venueName = String(ad.venueName || '').trim();
      if (!venueName) {
        const titleWidget = (card?.header?.data?.leftComponents || []).find((c) => c?.type === 'text');
        venueName = String(titleWidget?.text || '').trim();
      }
      if (!venueName) continue;

      const geo = deriveDistrict({
        address: `${venueName}, ${city}, Kerala`,
        sourceHub: city,
      });
      const canonicalDistrict = geo.districtSlug !== 'unassigned' ? geo.district : district;
      const canonicalSlug =
        geo.districtSlug !== 'unassigned'
          ? geo.districtSlug
          : district.toLowerCase().replace(/[^a-z0-9]+/g, '-');

      discoveredVenues.push({
        externalTheatreId: venueCode || `bms:${canonicalSlug}:${venueName.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`,
        venueCode: venueCode || null,
        rawName: venueName,
        city,
        district: canonicalDistrict,
        districtSlug: canonicalSlug,
        locationRaw: `${city}, Kerala`,
      });

      const showtimeEntries = Array.isArray(card.showtimes)
        ? card.showtimes
        : (card.body?.data || [])
            .filter((item) => item?.type === 'showtime-pills')
            .flatMap((pillGroup) => pillGroup.data || []);

      for (const st of showtimeEntries) {
        const sAd = st.additionalData || {};
        const cutOffDate = /^\d{8}/.test(String(sAd.cutOffDateTime || '')) ? String(sAd.cutOffDateTime).slice(0, 8) : '';
        const rawDate = normalizeDateCode(sAd.showDateCode || sAd.dateCode || cutOffDate || data.selectedDate);
        const time24 = normalizeTime(st.title || sAd.showTime || sAd.showTimeCode);
        if (!rawDate || !time24) continue;

        const cats = Array.isArray(sAd.categories) ? sAd.categories : [];
        const prices = cats
          .map((c) => Number.parseFloat(String(c?.curPrice ?? c?.price ?? '').replace(/[^\d.]/g, '')))
          .filter((n) => Number.isFinite(n) && n > 0);
        const lowestPrice = prices.length ? Math.min(...prices) : null;

        const codes = cats.map((c) => String(c?.availStatus ?? c?.status ?? '').trim()).filter(Boolean);
        let seatAvailability = null;
        if (codes.length) {
          if (codes.every((c) => c === '0')) seatAvailability = 'SOLD OUT';
          else if (codes.some((c) => c === '3')) seatAvailability = 'AVAILABLE';
          else if (codes.some((c) => c === '2')) seatAvailability = 'FILLING FAST';
          else if (codes.some((c) => c === '1')) seatAvailability = 'ALMOST FULL';
          else seatAvailability = AVAIL_CODE_MAP[codes[0]] || null;
        }

        const fmtLang = normalizeFormatAndLanguage(
          st.screenAttr || sAd.attributes || sAd.screenAttr || sAd.format || st.subtitle || '2D',
          languageHint,
        );

        shows.push({
          provider: 'bookmyshow',
          sourceType: 'bms_primary_dynamic',
          sourceUpdatedAt,
          fetchedAt,
          movie: movieName || eventCode,
          movieId: eventCode,
          theatre: venueName,
          theatreId: venueCode || null,
          city,
          district: canonicalDistrict,
          date: rawDate,
          time: time24,
          language: fmtLang.language || 'Malayalam',
          format: fmtLang.format,
          formatRaw: fmtLang.formatRaw,
          formatSlug: fmtLang.formatSlug,
          screen: sAd.audi || sAd.screenName || null,
          price: lowestPrice,
          availability: seatAvailability,
          bookingUrl: bookingUrl || `${BMS_ORIGIN}/movies/${city.toLowerCase()}/buytickets/${eventCode}`,
          showId: sAd.sessionId ? String(sAd.sessionId) : null,
        });
      }
    }
  }

  return {
    movieName: movieName || movieTitleFallback || eventCode,
    languageHint,
    dates,
    siblingFormats,
    venues: discoveredVenues,
    shows,
  };
}

function buildPrimaryDynamicHeaders(entry, eventCode) {
  return {
    'User-Agent': DEFAULT_UA,
    Accept: 'application/json, text/plain, */*',
    'Accept-Language': 'en-IN,en;q=0.9',
    Referer: `${BMS_ORIGIN}/movies/${entry.primarySlug}/buytickets/${eventCode}/`,
    'x-app-code': 'WEB',
    'x-region-code': entry.primaryRegionCode,
    'x-region-slug': entry.primarySlug,
    'x-geohash': entry.geohash || '',
    'x-latitude': String(entry.lat ?? 0),
    'x-longitude': String(entry.lng ?? 0),
    'x-location-selection': 'manual',
    'x-lsid': '',
  };
}

/** Polite single-shot fetch with transient-only backoff; never retries 403/429 challenges. */
async function politeFetch(url, { headers = {}, timeoutMs = 15000, maxTransientRetries = 1, fetchFn = fetch, limiter } = {}) {
  let attempt = 0;
  while (attempt <= maxTransientRetries) {
    if (attempt > 0) await sleep(800 * 2 ** (attempt - 1));
    attempt += 1;
    const exec = async () => {
      const resp = await fetchFn(url, {
        headers: { 'user-agent': DEFAULT_UA, 'accept-language': 'en-IN,en;q=0.9', ...headers },
        signal: typeof AbortSignal?.timeout === 'function' ? AbortSignal.timeout(timeoutMs) : undefined,
      });
      const text = await resp.text();
      const ct = resp.headers?.get?.('content-type') || '';
      const challenged = looksChallenged(resp.status, text) || resp.status === 503;
      return { status: resp.status, ok: resp.ok, ct, text, challenged };
    };
    try {
      const out = limiter ? await limiter.schedule(exec) : await exec();
      if (out.challenged || out.status === 401 || out.status === 403 || out.status === 429) {
        return { ...out, blocked: true };
      }
      if (out.status >= 500 && attempt <= maxTransientRetries) continue;
      return { ...out, blocked: false };
    } catch (err) {
      if (attempt > maxTransientRetries) {
        return { status: null, ok: false, ct: '', text: '', challenged: false, blocked: false, error: err.message };
      }
    }
  }
  return { status: null, ok: false, ct: '', text: '', challenged: false, blocked: false, error: 'Request exhausted retries' };
}

function upsertMovieRegistry(database, movie, nowIso) {
  const existing = database
    .prepare('SELECT event_code FROM bms_movie_registry WHERE event_code = ?')
    .get(movie.eventCode);
  database
    .prepare(
      `INSERT INTO bms_movie_registry (
         event_code, title, slug, language, formats_json, discovery_source, status, first_seen_at, last_seen_at
       ) VALUES (?, ?, ?, ?, ?, ?, 'active', ?, ?)
       ON CONFLICT(event_code) DO UPDATE SET
         title = COALESCE(NULLIF(excluded.title, ''), bms_movie_registry.title),
         slug = COALESCE(NULLIF(excluded.slug, ''), bms_movie_registry.slug),
         language = COALESCE(NULLIF(excluded.language, ''), bms_movie_registry.language),
         formats_json = CASE WHEN excluded.formats_json <> '[]' THEN excluded.formats_json ELSE bms_movie_registry.formats_json END,
         discovery_source = excluded.discovery_source,
         status = 'active',
         last_seen_at = excluded.last_seen_at`,
    )
    .run(
      movie.eventCode,
      movie.title || movie.eventCode,
      movie.slug || '',
      movie.language || null,
      JSON.stringify(movie.formats || []),
      movie.discoverySource || 'bms',
      nowIso,
      nowIso,
    );
  return !existing;
}

function upsertTheatreRegistry(database, theatre, nowIso) {
  const existing = database
    .prepare('SELECT external_theatre_id FROM bms_theatre_registry WHERE external_theatre_id = ?')
    .get(theatre.externalTheatreId);
  database
    .prepare(
      `INSERT INTO bms_theatre_registry (
         external_theatre_id, raw_name, city, district, district_slug, location_raw, discovery_source, status, first_seen_at, last_seen_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, 'active', ?, ?)
       ON CONFLICT(external_theatre_id) DO UPDATE SET
         raw_name = excluded.raw_name,
         city = COALESCE(NULLIF(excluded.city, ''), bms_theatre_registry.city),
         district = COALESCE(NULLIF(excluded.district, ''), bms_theatre_registry.district),
         district_slug = COALESCE(NULLIF(excluded.district_slug, ''), bms_theatre_registry.district_slug),
         location_raw = COALESCE(NULLIF(excluded.location_raw, ''), bms_theatre_registry.location_raw),
         discovery_source = excluded.discovery_source,
         status = 'active',
         last_seen_at = excluded.last_seen_at`,
    )
    .run(
      theatre.externalTheatreId,
      theatre.rawName,
      theatre.city || null,
      theatre.district || null,
      theatre.districtSlug || null,
      theatre.locationRaw || null,
      theatre.discoverySource || 'bms',
      nowIso,
      nowIso,
    );
  return !existing;
}

/**
 * Automatic BMS Movie Discovery across Kerala locations without TMDB/District ID substitution.
 * Reads:
 * 1) BookMyShow public movie sitemaps (if accessible & allowed by robots.txt)
 * 2) District HTML `/explore/movies-<slug>` pages (if not Cloudflare-challenged)
 * 3) Authorized BookMyShow-Monitor `/api/v1/dataset`, `/api/v1/watches`, `/api/v1/movies/search`
 * 4) Existing active ET codes in `bms_movie_registry` / local BMS Monitor DB (when present)
 */
export async function discoverBmsMovies({
  database = getDb(),
  entries = BMS_KERALA_DISTRICTS,
  apiUrl = process.env.BMS_API_URL || config.connectors.bms.apiUrl || '',
  apiKey = process.env.BMS_API_KEY || config.connectors.bms.apiKey || '',
  robots = null,
  rateLimitMs = 2000,
  limiter = new RateLimiter(rateLimitMs),
  timeoutMs = 15000,
  fetchFn = fetch,
  sampleDiscoveryDistricts = 4,
} = {}) {
  const nowIso = new Date().toISOString();
  const discovered = new Map();
  const sourcesTried = [];
  const errors = [];
  let htmlBlocked = false;
  let newCount = 0;

  const addMovie = (eventCode, info) => {
    const code = String(eventCode || '').trim().toUpperCase();
    if (!/^ET\d{4,}$/.test(code)) return;
    const prev = discovered.get(code) || { eventCode: code, title: '', slug: '', language: null, formats: [], discoverySource: '' };
    discovered.set(code, {
      eventCode: code,
      title: info.title || prev.title || titleFromSlug(info.slug) || code,
      slug: info.slug || prev.slug || '',
      language: info.language || prev.language || null,
      formats: Array.from(new Set([...(prev.formats || []), ...(info.formats || [])])),
      discoverySource: prev.discoverySource || info.discoverySource,
    });
  };

  // Source A: Public BookMyShow sitemaps from robots.txt
  const movieSitemaps = [`${BMS_ORIGIN}/sitemap/movies.xml`, `${BMS_ORIGIN}/sitemap/upcoming-movies.xml`];
  for (const smUrl of movieSitemaps) {
    if (robots && !isPathAllowed(smUrl, robots.rules)) {
      sourcesTried.push({ source: smUrl, status: 'disallowed_by_robots', count: 0 });
      continue;
    }
    const res = await politeFetch(smUrl, { headers: { accept: 'application/xml,text/xml' }, timeoutMs, fetchFn, limiter });
    if (res.blocked) {
      htmlBlocked = true;
      sourcesTried.push({ source: smUrl, status: 'blocked', httpStatus: res.status, count: 0 });
      errors.push({ stage: 'movie_discovery', message: `BookMyShow sitemap blocked by Cloudflare (HTTP ${res.status})` });
      break;
    }
    if (res.ok && res.text.includes('<loc>')) {
      const links = extractMovieLinks(res.text);
      for (const m of res.text.matchAll(/\/movies\/(?:[a-z0-9-]+\/)?([a-z0-9-]+)\/(ET\d{4,})/g)) {
        if (!links.some((l) => l.code === m[2])) links.push({ code: m[2], slug: m[1] });
      }
      for (const l of links) addMovie(l.code, { slug: l.slug, discoverySource: 'bms_sitemap' });
      sourcesTried.push({ source: smUrl, status: 'ok', count: links.length });
    } else {
      sourcesTried.push({ source: smUrl, status: 'empty_or_error', httpStatus: res.status, count: 0 });
    }
  }

  // Source B: HTML `/explore/movies-<slug>` across sample Kerala hubs (stops immediately on WAF block)
  if (!htmlBlocked) {
    for (const entry of entries.slice(0, sampleDiscoveryDistricts)) {
      const listUrl = `${BMS_ORIGIN}/explore/movies-${entry.primarySlug}`;
      if (robots && !isPathAllowed(listUrl, robots.rules)) continue;
      const res = await politeFetch(listUrl, { headers: { accept: 'text/html' }, timeoutMs, fetchFn, limiter });
      if (res.blocked) {
        htmlBlocked = true;
        sourcesTried.push({ source: listUrl, status: 'blocked', httpStatus: res.status, count: 0 });
        errors.push({ stage: 'movie_discovery', message: `BookMyShow explore listing blocked for ${entry.district} (HTTP ${res.status})` });
        break;
      }
      if (res.ok) {
        const links = extractMovieLinks(res.text);
        for (const l of links) addMovie(l.code, { slug: l.slug, discoverySource: `bms_html:${entry.primarySlug}` });
        sourcesTried.push({ source: listUrl, status: links.length ? 'ok' : 'no_links', count: links.length });
      }
    }
  }

  // Source C: Authorized BookMyShow-Monitor API (`/api/v1/watches` & `/api/v1/dataset`)
  const cleanApiUrl = String(apiUrl || '').trim().replace(/\/+$/, '');
  if (cleanApiUrl) {
    const authHeaders = apiKey ? { authorization: `Bearer ${apiKey}` } : {};
    for (const endpoint of ['/api/v1/watches', '/api/v1/dataset']) {
      try {
        const r = await politeFetch(`${cleanApiUrl}${endpoint}`, {
          headers: { accept: 'application/json', ...authHeaders },
          timeoutMs: 8000,
          fetchFn,
        });
        if (r.ok) {
          const parsed = JSON.parse(r.text || '[]');
          const arr = Array.isArray(parsed) ? parsed : [];
          let added = 0;
          for (const row of arr) {
            const code = row.event_code || row.eventCode;
            if (code) {
              addMovie(code, {
                title: row.title || row.movie || '',
                slug: row.slug || '',
                language: row.language ? String(row.language).split(/[•|·]/)[0].trim() : null,
                formats: row.screen_attr ? [row.screen_attr] : [],
                discoverySource: `monitor_api:${endpoint}`,
              });
              added += 1;
            }
          }
          sourcesTried.push({ source: `${cleanApiUrl}${endpoint}`, status: 'ok', count: added });
        } else {
          sourcesTried.push({ source: `${cleanApiUrl}${endpoint}`, status: `http_${r.status}`, count: 0 });
        }
      } catch (err) {
        sourcesTried.push({ source: `${cleanApiUrl}${endpoint}`, status: 'error', error: err.message, count: 0 });
      }
    }
  }

  // Source D: Previously confirmed active BMS ET codes in SQLite `bms_movie_registry` & `showtimes`
  const dbRows = database
    .prepare(
      `SELECT event_code, title, slug, language, formats_json FROM bms_movie_registry WHERE status = 'active'`,
    )
    .all();
  for (const row of dbRows) {
    addMovie(row.event_code, {
      title: row.title,
      slug: row.slug,
      language: row.language,
      formats: (() => { try { return JSON.parse(row.formats_json || '[]'); } catch { return []; } })(),
      discoverySource: 'bms_movie_registry',
    });
  }

  // Persist discovered movies to bms_movie_registry and mark undetected ones removed ONLY when live discovery succeeded cleanly
  for (const movie of discovered.values()) {
    if (upsertMovieRegistry(database, movie, nowIso)) newCount += 1;
  }

  const discoveryHealth =
    discovered.size === 0 && htmlBlocked
      ? 'blocked'
      : discovered.size > 0 && htmlBlocked
        ? 'partial'
        : discovered.size > 0
          ? 'operational'
          : 'empty';

  return {
    movies: [...discovered.values()],
    newMoviesCount: newCount,
    discoveryStatus: discoveryHealth,
    htmlBlocked,
    sourcesTried,
    errors,
  };
}

/** Marks BMS showtimes strictly before Kerala today as stale without touching District rows. */
export function expireOutdatedBmsShowtimes(database = getDb(), today = keralaToday()) {
  const bmsId = platformIdByCode('bms', database);
  const res = database
    .prepare(`UPDATE showtimes SET status = 'stale' WHERE platform_id = ? AND status = 'active' AND show_date < ?`)
    .run(bmsId, today);
  return res.changes;
}

/**
 * Full 14-district BookMyShow Kerala collector orchestration.
 * Executes movie discovery -> district-by-district theatre & showtime retrieval ->
 * SQLite persistence -> expired cleanup -> 14-district operational status report.
 */
export async function collectBmsKeralaAllDistricts({
  database = getDb(),
  districts = [],
  apiUrl = process.env.BMS_API_URL || config.connectors.bms.apiUrl || '',
  apiKey = process.env.BMS_API_KEY || config.connectors.bms.apiKey || '',
  maxMoviesPerDistrict = Number(process.env.BMS_LIVE_MAX_MOVIES || 6),
  maxCinemasPerDistrict = Number(process.env.BMS_LIVE_MAX_CINEMAS || 15),
  dateWindowDays = Number(process.env.BMS_LIVE_DATE_WINDOW_DAYS || 2),
  rateLimitMs = Number(process.env.BMS_LIVE_DELAY_MS || 2200),
  timeoutMs = Number(process.env.BMS_TIMEOUT_MS || 15000),
  userAgent = DEFAULT_UA,
  fetchFn = fetch,
  today = keralaToday(),
  enableMonitorBridge = true,
  reportPath = config.paths?.reportsDir ? path.join(config.paths.reportsDir, 'bms-14-districts-latest.json') : null,
} = {}) {
  const startedAt = new Date().toISOString();
  const entries = resolveBmsDistrictEntries(districts);
  const limiter = new RateLimiter(rateLimitMs);
  const robots = await loadRobots(BMS_ORIGIN, { timeoutMs, userAgent }).catch(() => ({ rules: [], error: 'unreadable' }));
  const seenRequests = new Set();
  const errors = [];
  const warnings = [];
  let globalWafBlocked = false;

  // 1) Automatic movie discovery
  const discovery = await discoverBmsMovies({
    database,
    entries,
    apiUrl,
    apiKey,
    robots,
    limiter,
    timeoutMs,
    fetchFn,
  });
  errors.push(...discovery.errors);

  // 2) Pull authorized BookMyShow-Monitor dataset rows if configured and reachable
  let monitorItems = [];
  if (enableMonitorBridge && apiUrl) {
    const mon = await collectBmsMonitor({ apiUrl, apiKey, timeoutMs, maxRetries: 1, fetchFn });
    monitorItems = mon.items || [];
    if (mon.errors?.length) errors.push(...mon.errors);
  }

  // Group Monitor items by districtSlug
  const monitorByDistrict = new Map();
  for (const item of monitorItems) {
    const geo = deriveDistrict({ address: `${item.city}, Kerala`, sourceHub: item.city });
    const dSlug = geo.districtSlug !== 'unassigned' ? geo.districtSlug : 'ernakulam';
    if (!monitorByDistrict.has(dSlug)) monitorByDistrict.set(dSlug, []);
    monitorByDistrict.get(dSlug).push(item);
  }

  const allShows = [];
  const allTheatres = new Map();
  const districtReports = [];
  const maxDate = addDays(today, Math.max(0, dateWindowDays));
  const nowIso = new Date().toISOString();

  // 3) District-wise -> movie-wise -> theatre-wise collection across all 14 districts
  for (const entry of entries) {
    const attemptAt = new Date().toISOString();
    const districtShows = [];
    const districtVenues = new Map();
    const districtMoviesSeen = new Set();
    let districtBlocked = false;
    let districtError = null;
    let partialWarnings = 0;

    // Include valid Monitor-API items for this district
    const monDistrictShows = monitorByDistrict.get(entry.districtSlug) || [];
    for (const s of monDistrictShows) {
      districtShows.push(s);
      if (s.movieId) districtMoviesSeen.add(s.movieId);
      const tId = s.theatreId || `bms:${entry.districtSlug}:${s.theatre.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`;
      if (!districtVenues.has(tId)) {
        districtVenues.set(tId, {
          externalTheatreId: tId,
          externalId: tId,
          name: s.theatre,
          rawName: s.theatre,
          city: s.city || entry.city,
          district: entry.district,
          districtSlug: entry.districtSlug,
          locationRaw: `${s.city || entry.city}, Kerala`,
          sourceUrl: s.bookingUrl || `${BMS_ORIGIN}/explore/movies-${entry.primarySlug}`,
          discoverySource: 'monitor_api',
        });
      }
    }

    // Attempt direct BMS collection for this district unless global WAF block tripped cleanly
    if (!globalWafBlocked && discovery.movies.length > 0) {
      const targetMovies = discovery.movies.slice(0, maxMoviesPerDistrict);
      for (const movie of targetMovies) {
        if (districtBlocked || globalWafBlocked) break;
        const reqKey = `dyn::${movie.eventCode}::${entry.primaryRegionCode}::default`;
        if (seenRequests.has(reqKey)) continue;
        seenRequests.add(reqKey);

        const qs = new URLSearchParams({
          eventCode: movie.eventCode,
          dateCode: '',
          isDesktop: 'true',
          regionCode: entry.primaryRegionCode,
          xLocationShared: 'false',
          memberId: '',
          lsId: '',
          subCode: '',
          lat: String(entry.lat),
          lon: String(entry.lng),
        });
        const url = `${BMS_ORIGIN}/api/movies-data/v4/showtimes-by-event/primary-dynamic?${qs.toString()}`;
        const res = await politeFetch(url, {
          headers: buildPrimaryDynamicHeaders(entry, movie.eventCode),
          timeoutMs,
          fetchFn,
          limiter,
        });

        if (res.blocked) {
          districtBlocked = true;
          globalWafBlocked = true;
          districtError = `Cloudflare challenge HTTP ${res.status || 'blocked'} on BMS primary-dynamic (${entry.primaryRegionCode}). Halted without evasion.`;
          errors.push({ stage: `district:${entry.districtSlug}`, message: districtError });
          break;
        }
        if (!res.ok) {
          partialWarnings += 1;
          districtError = res.error || `HTTP ${res.status} querying ${movie.eventCode}`;
          continue;
        }

        try {
          const payload = JSON.parse(res.text);
          const parsed = parsePrimaryDynamicResponse(payload, {
            eventCode: movie.eventCode,
            movieTitleFallback: movie.title,
            city: entry.city,
            district: entry.district,
            sourceUpdatedAt: nowIso,
            fetchedAt: nowIso,
          });
          for (const v of parsed.venues) {
            districtVenues.set(v.externalTheatreId, {
              ...v,
              name: v.rawName,
              externalId: v.externalTheatreId,
              sourceUrl: `${BMS_ORIGIN}/movies/${entry.primarySlug}/buytickets/${movie.eventCode}`,
              discoverySource: `bms_api:${entry.primaryRegionCode}`,
            });
          }
          for (const sib of parsed.siblingFormats || []) {
            upsertMovieRegistry(database, {
              eventCode: sib.eventCode,
              title: parsed.movieName || movie.title,
              language: sib.language || movie.language,
              formats: sib.format ? [sib.format] : [],
              discoverySource: 'bms_format_picker',
            }, nowIso);
          }
          if (parsed.shows.length) {
            districtMoviesSeen.add(movie.eventCode);
            districtShows.push(...parsed.shows);
          }

          // Paginate remaining BOOKABLE dates up to dateWindowDays
          const extraDates = parsed.dates
            .filter((d) => d.status === 'BOOKABLE')
            .map((d) => normalizeDateCode(d.dateCode))
            .filter((iso) => iso && iso >= today && iso <= maxDate)
            .slice(1, Math.max(1, dateWindowDays));

          for (const isoDate of extraDates) {
            if (districtBlocked || globalWafBlocked) break;
            const dateCode = isoDate.replace(/-/g, '');
            const dKey = `dyn::${movie.eventCode}::${entry.primaryRegionCode}::${dateCode}`;
            if (seenRequests.has(dKey)) continue;
            seenRequests.add(dKey);
            const dQs = new URLSearchParams({ ...Object.fromEntries(qs), dateCode });
            const dRes = await politeFetch(`${BMS_ORIGIN}/api/movies-data/v4/showtimes-by-event/primary-dynamic?${dQs.toString()}`, {
              headers: buildPrimaryDynamicHeaders(entry, movie.eventCode),
              timeoutMs,
              fetchFn,
              limiter,
            });
            if (dRes.blocked) {
              districtBlocked = true;
              globalWafBlocked = true;
              districtError = `Cloudflare challenge HTTP ${dRes.status} during date pagination (${isoDate}).`;
              break;
            }
            if (dRes.ok) {
              const dParsed = parsePrimaryDynamicResponse(JSON.parse(dRes.text), {
                eventCode: movie.eventCode,
                movieTitleFallback: movie.title,
                city: entry.city,
                district: entry.district,
                sourceUpdatedAt: nowIso,
                fetchedAt: nowIso,
              });
              for (const v of dParsed.venues) {
                districtVenues.set(v.externalTheatreId, {
                  ...v,
                  name: v.rawName,
                  externalId: v.externalTheatreId,
                  sourceUrl: `${BMS_ORIGIN}/movies/${entry.primarySlug}/buytickets/${movie.eventCode}/${dateCode}`,
                  discoverySource: `bms_api:${entry.primaryRegionCode}`,
                });
              }
              if (dParsed.shows.length) {
                districtMoviesSeen.add(movie.eventCode);
                districtShows.push(...dParsed.shows);
              }
            }
          }
        } catch (err) {
          partialWarnings += 1;
          districtError = `JSON parse failed for ${movie.eventCode}: ${err.message}`;
        }
      }
    }

    // Secondary HTML path if JSON yielded 0 venues and WAF not already tripped
    if (!districtShows.length && !districtBlocked && !globalWafBlocked && !discovery.htmlBlocked) {
      const listUrl = `${BMS_ORIGIN}/explore/movies-${entry.primarySlug}`;
      if (!robots || isPathAllowed(listUrl, robots.rules)) {
        const htmlRes = await politeFetch(listUrl, { headers: { accept: 'text/html' }, timeoutMs, fetchFn, limiter });
        if (htmlRes.blocked) {
          districtBlocked = true;
          globalWafBlocked = true;
          districtError = `Cloudflare challenge HTTP ${htmlRes.status} on ${listUrl}.`;
        } else if (htmlRes.ok) {
          const moviesOnPage = extractMovieLinks(htmlRes.text).slice(0, maxMoviesPerDistrict);
          const cinemas = new Map();
          for (const mv of moviesOnPage) {
            upsertMovieRegistry(database, { eventCode: mv.code, slug: mv.slug, title: titleFromSlug(mv.slug), discoverySource: `bms_html:${entry.primarySlug}` }, nowIso);
            const mvUrl = `${BMS_ORIGIN}/movies/${entry.primarySlug}/${mv.slug}/${mv.code}`;
            const mvRes = await politeFetch(mvUrl, { headers: { accept: 'text/html' }, timeoutMs, fetchFn, limiter });
            if (mvRes.blocked) {
              districtBlocked = true;
              globalWafBlocked = true;
              districtError = `Cloudflare challenge HTTP ${mvRes.status} on ${mvUrl}.`;
              break;
            }
            if (mvRes.ok) {
              for (const c of extractCinemaLinks(mvRes.text, entry.primarySlug)) cinemas.set(c.code, c);
            }
          }
          for (const cinema of [...cinemas.values()].slice(0, maxCinemasPerDistrict)) {
            if (districtBlocked || globalWafBlocked) break;
            const cUrl = `${BMS_ORIGIN}/cinemas/${entry.primarySlug}/${cinema.slug}/buytickets/${cinema.code}/${today.replace(/-/g, '')}`;
            const cRes = await politeFetch(cUrl, { headers: { accept: 'text/html' }, timeoutMs, fetchFn, limiter });
            if (cRes.blocked) {
              districtBlocked = true;
              globalWafBlocked = true;
              districtError = `Cloudflare challenge HTTP ${cRes.status} on ${cUrl}.`;
              break;
            }
            if (cRes.ok) {
              const showtimes = extractVenueShowtimes(parseInitialState(cRes.text));
              if (!showtimes) continue;
              const name = venueNameFromTitle(cRes.text) || titleFromSlug(cinema.slug);
              districtVenues.set(cinema.code, {
                externalTheatreId: cinema.code,
                externalId: cinema.code,
                name,
                rawName: name,
                city: entry.city,
                district: entry.district,
                districtSlug: entry.districtSlug,
                locationRaw: `${entry.city}, Kerala`,
                sourceUrl: cUrl,
                discoverySource: `bms_html:${entry.primarySlug}`,
              });
              const feedItems = venueShowtimesToFeedItems({
                showtimes,
                cinema: { name, code: cinema.code },
                city: entry.city,
                district: entry.district,
                sourceUrl: cUrl,
                today,
                maxDate,
              });
              for (const fi of feedItems) {
                districtMoviesSeen.add(fi.movieExternalId || fi.movieName);
                for (const st of fi.showtimes || []) {
                  districtShows.push({
                    provider: 'bookmyshow',
                    sourceType: 'bms_html',
                    sourceUpdatedAt: nowIso,
                    fetchedAt: nowIso,
                    movie: fi.movieName,
                    movieId: fi.movieExternalId || null,
                    theatre: name,
                    theatreId: cinema.code,
                    city: entry.city,
                    district: entry.district,
                    date: st.showDate,
                    time: st.showTime,
                    language: fi.language,
                    format: fi.format,
                    formatRaw: fi.formatRaw || fi.format,
                    formatSlug: resolveFormatSlug(fi.format).formatSlug,
                    price: st.price,
                    availability: st.seatAvailability ?? null,
                    bookingUrl: cUrl,
                  });
                }
              }
            }
          }
        }
      }
    } else if (!districtShows.length && (globalWafBlocked || discovery.htmlBlocked) && !districtError) {
      districtBlocked = true;
      districtError = 'Skipped remote fetch because BookMyShow upstream is serving Cloudflare bot challenge.';
    }

    // Persist discovered theatres into bms_theatre_registry
    for (const venue of districtVenues.values()) {
      allTheatres.set(venue.externalTheatreId, venue);
      upsertTheatreRegistry(database, venue, attemptAt);
    }

    allShows.push(...districtShows);

    // Determine honest operational status strictly from real collected results
    let districtStatus;
    if (districtShows.length > 0 && !districtBlocked && !globalWafBlocked && partialWarnings === 0) {
      districtStatus = 'operational';
    } else if (districtShows.length > 0) {
      districtStatus = 'partially_operational';
      if (globalWafBlocked && !districtError) {
        districtError = 'Partial data from authorized monitor dataset; live BMS primary-dynamic check skipped due to Cloudflare HTTP 403 block.';
      }
    } else if (districtVenues.size > 0) {
      districtStatus = 'partially_operational';
    } else if (districtBlocked || globalWafBlocked) {
      districtStatus = 'source_unavailable';
    } else if (discovery.movies.length === 0 && discovery.htmlBlocked) {
      districtStatus = 'source_unavailable';
    } else {
      districtStatus = 'no_data';
    }

    const lastSuccess = districtShows.length > 0 ? attemptAt : null;

    // Update bms_district_coverage without erasing prior last_success_at if this run got blocked/0
    database
      .prepare(
        `UPDATE bms_district_coverage
         SET status = ?,
             movies_discovered = CASE WHEN ? > 0 THEN ? ELSE movies_discovered END,
             theatres_discovered = CASE WHEN ? > 0 THEN ? ELSE theatres_discovered END,
             showtimes_collected = CASE WHEN ? > 0 THEN ? ELSE showtimes_collected END,
             last_attempt_at = ?,
             last_success_at = COALESCE(?, last_success_at),
             source_updated_at = COALESCE(?, source_updated_at),
             last_error = ?
         WHERE district_slug = ?`,
      )
      .run(
        districtStatus,
        districtMoviesSeen.size,
        districtMoviesSeen.size,
        districtVenues.size,
        districtVenues.size,
        districtShows.length,
        districtShows.length,
        attemptAt,
        lastSuccess,
        lastSuccess,
        districtError,
        entry.districtSlug,
      );

    districtReports.push({
      district: entry.district,
      districtSlug: entry.districtSlug,
      city: entry.city,
      regionCode: entry.primaryRegionCode,
      status: districtStatus,
      moviesDiscovered: districtMoviesSeen.size,
      theatresDiscovered: districtVenues.size,
      showtimesCollected: districtShows.length,
      lastAttemptAt: attemptAt,
      lastSuccessAt: lastSuccess,
      error: districtError,
    });
  }

  // Expire old BMS showtimes cleanly without touching District rows
  const expiredMarked = expireOutdatedBmsShowtimes(database, today);
  const finishedAt = new Date().toISOString();

  const summaryReport = {
    provider: 'bookmyshow',
    startedAt,
    finishedAt,
    discoveryStatus: discovery.discoveryStatus,
    discoveredMoviesCount: discovery.movies.length,
    newMoviesCount: discovery.newMoviesCount,
    discoveredTheatresCount: allTheatres.size,
    totalShowtimesCollected: allShows.length,
    expiredShowtimesMarked: expiredMarked,
    operationalDistrictsCount: districtReports.filter((d) => d.status === 'operational').length,
    partialDistrictsCount: districtReports.filter((d) => d.status === 'partially_operational').length,
    unavailableDistrictsCount: districtReports.filter((d) => d.status === 'source_unavailable').length,
    noDataDistrictsCount: districtReports.filter((d) => d.status === 'no_data').length,
    globalWafBlocked,
    discoverySourcesTried: discovery.sourcesTried,
    districts: districtReports,
    errors,
    warnings,
  };

  if (reportPath) {
    try {
      fs.mkdirSync(path.dirname(reportPath), { recursive: true });
      fs.writeFileSync(reportPath, JSON.stringify(summaryReport, null, 2));
    } catch (err) {
      logger.warn('bms.report.write_failed', { message: err.message });
    }
  }

  return {
    items: allShows,
    theatres: [...allTheatres.values()],
    source: `${BMS_ORIGIN} (14 Kerala districts multi-strategy collector)`,
    collectedAt: finishedAt,
    isDemo: false,
    errors,
    warnings,
    report: summaryReport,
  };
}

export default {
  parsePrimaryDynamicResponse,
  discoverBmsMovies,
  expireOutdatedBmsShowtimes,
  collectBmsKeralaAllDistricts,
};
