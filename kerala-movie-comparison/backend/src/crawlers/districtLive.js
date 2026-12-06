import path from 'node:path';
import { PoliteHttpClient, fetchWithTimeout, HttpError, RateLimiter } from '../lib/http.js';
import { assertRobotsAllowed, isPathAllowed, loadRobots, preflightRobots } from './robots.js';
import { normalizeTime } from '../lib/normalize.js';
import { resolveFormatSlug } from '../models/formats.js';
import { deriveDistrict, extractPinCode, isKeralaEvidence, isNonKeralaLocation } from '../models/keralaDistrictMap.js';
import {
  DISTRICT_ORIGIN,
  DISTRICT_CINEMA_SITEMAP,
  discoverKeralaHubs,
  extractHubCinemas,
  extractNextData,
} from './districtHubs.js';
import districtConfig from '../connectors/district/config.js';
import config from '../config/index.js';
import logger from '../lib/logger.js';

export { DISTRICT_ORIGIN, DISTRICT_CINEMA_SITEMAP };

/**
 * Fallback reference list kept only for backwards compatibility; live collection
 * discovers hubs dynamically from District's public sitemaps into kerala_hubs.json.
 */
export const DISTRICT_CITIES = [
  { slug: 'kochi', city: 'Kochi', district: 'Ernakulam' },
  { slug: 'trivandrum', city: 'Thiruvananthapuram', district: 'Thiruvananthapuram' },
  { slug: 'kozhikode', city: 'Kozhikode', district: 'Kozhikode' },
  { slug: 'thrissur', city: 'Thrissur', district: 'Thrissur' },
  { slug: 'kannur', city: 'Kannur', district: 'Kannur' },
  { slug: 'kollam', city: 'Kollam', district: 'Kollam' },
  { slug: 'alappuzha', city: 'Alappuzha', district: 'Alappuzha' },
  { slug: 'malappuram', city: 'Malappuram', district: 'Malappuram' },
];

/** Extracts and parses the Next.js data payload embedded in the page. */
export function parseNextData(html) {
  return extractNextData(html);
}

/** Cinema ids + names from a hub listing page. */
export function extractCinemas(nextData) {
  return extractHubCinemas(nextData);
}

/** Finds the session-bearing section of a cinema detail page. */
export function extractCinemaPage(nextData) {
  const state = nextData?.props?.pageProps?.data?.serverState;
  if (!state || typeof state !== 'object') return null;
  for (const value of Object.values(state)) {
    if (value && Array.isArray(value.arrangedSessions)) {
      return {
        cinema: value.meta?.cinema || null,
        sessionDates: value.data?.sessionDates || [],
        arrangements: value.arrangedSessions,
      };
    }
  }
  return null;
}

export function extractCinemaUrlsFromSitemap(xml) {
  const map = new Map();
  for (const match of String(xml ?? '').matchAll(/<loc>\s*([^<\s]+)\s*<\/loc>/g)) {
    const url = match[1];
    const idMatch = /-CD(\d+)$/.exec(url);
    if (idMatch) map.set(idMatch[1], url);
  }
  return map;
}

/** Local (IST) show time from a District session. */
export function sessionTime(session) {
  const iso = /T(\d{2}):(\d{2})/.exec(String(session?.showTimeISO || session?.showTimeLocal || ''));
  if (iso) return `${iso[1]}:${iso[2]}`;
  return normalizeTime(session?.showTimeText);
}

/** Lowest listed seat-class price for a session, or null when unpublished. */
export function lowestPrice(session) {
  const prices = (session?.areas || [])
    .map((area) => Number(area?.price))
    .filter((value) => Number.isFinite(value) && value >= 0);
  if (!prices.length) return null;
  return Math.min(...prices);
}

/** Publishes "available/total" only when District exposes both numbers. */
export function seatAvailability(session) {
  const available = Number(session?.avail);
  const total = Number(session?.total);
  if (!Number.isFinite(available) || !Number.isFinite(total) || total <= 0) return null;
  return `${available}/${total}`;
}

/**
 * Extracts factual cinema metadata from a cinema detail page + hub listing,
 * excluding any District descriptions, ratings, or imagery.
 */
export function extractTheatreDetails({ page, cinema, sourceHub, sourceHubs = [], sourceUrl, fetchedAt }) {
  const venue = page?.cinema || cinema || {};
  const id = venue.id ? String(venue.id) : cinema?.id ? String(cinema.id) : null;
  const name = String(venue.name || venue.label || cinema?.name || '').trim();
  const address = String(venue.address || cinema?.address || '').trim();
  const pin = extractPinCode(address);
  const lat = Number.isFinite(Number(venue.lat))
    ? Number(venue.lat)
    : Number.isFinite(Number(cinema?.latitude))
      ? Number(cinema.latitude)
      : null;
  const lng = Number.isFinite(Number(venue.lon))
    ? Number(venue.lon)
    : Number.isFinite(Number(cinema?.longitude))
      ? Number(cinema.longitude)
      : null;

  const districtInfo = deriveDistrict({
    address,
    name,
    state: venue.state || '',
    pin,
    lat,
    lng,
  });

  const screenSet = new Set();
  const rawFormatSet = new Set();
  const formatSlugSet = new Set();
  for (const arrangement of page?.arrangements || []) {
    for (const fmt of arrangement?.data?.scrnFmt || []) {
      if (fmt) rawFormatSet.add(String(fmt).trim());
    }
    for (const session of arrangement?.sessions || []) {
      if (session?.audi) screenSet.add(String(session.audi).trim());
      if (session?.scrnFmt) rawFormatSet.add(String(session.scrnFmt).trim());
    }
  }
  for (const rawFmt of rawFormatSet) {
    const resolved = resolveFormatSlug(rawFmt);
    if (resolved.formatSlug) formatSlugSet.add(resolved.formatSlug);
  }

  return {
    externalId: id,
    name,
    address: address || null,
    pin,
    lat,
    lng,
    state: venue.state ? String(venue.state).trim() : null,
    district: districtInfo.district,
    districtSlug: districtInfo.districtSlug,
    districtConfidence: districtInfo.confidence,
    districtReason: districtInfo.reason,
    city: String(venue.city || districtInfo.district || sourceHub || '').trim() || 'Kerala',
    sourceHub: sourceHub || null,
    sourceHubs: sourceHubs.length ? sourceHubs : sourceHub ? [sourceHub] : [],
    sourceUrl: sourceUrl || null,
    screensCount: screenSet.size || null,
    screensList: [...screenSet].sort(),
    formatsRaw: [...rawFormatSet].sort(),
    formats: [...formatSlugSet].sort(),
    sessionDates: Array.isArray(page?.sessionDates) ? [...page.sessionDates] : [],
    lastSeen: fetchedAt || new Date().toISOString(),
  };
}

/**
 * Converts one cinema page into feed items (one per movie/date/format/language).
 * When `today` and `maxDate` are omitted/null, every date offered on the page is kept.
 * Nothing is inferred: missing prices or seat counts stay null.
 */
export function cinemaPageToFeedItems({
  page,
  cinema,
  city,
  district,
  districtConfidence = null,
  sourceHub = null,
  theatreMeta = null,
  sourceUrl,
  today = null,
  maxDate = null,
  fetchedAt = null,
}) {
  if (!page || !Array.isArray(page.arrangements)) return [];
  const venue = page.cinema || cinema || {};
  const theatreName = String(venue.name || venue.label || cinema?.name || '').trim();
  const theatreId = venue.id ? String(venue.id) : cinema?.id ? String(cinema.id) : null;
  if (!theatreName) return [];

  const groups = new Map();
  for (const arrangement of page.arrangements) {
    const movie = arrangement?.data || {};
    const rawMovieName = String(movie.name || arrangement?.entityName || '').trim();
    const labelMovieName = movie.label ? String(movie.label).trim() : rawMovieName;
    if (!rawMovieName) continue;
    const movieId = movie.contentId
      ? String(movie.contentId)
      : arrangement?.entityCode
        ? String(arrangement.entityCode)
        : null;
    const releaseYearMatch = /^(\d{4})/.exec(String(movie.releaseDate || ''));
    const releaseYear = releaseYearMatch ? Number.parseInt(releaseYearMatch[1], 10) : null;

    for (const session of arrangement?.sessions || []) {
      const date = String(session?.showDate || '').trim();
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) continue;
      if (today && date < today) continue;
      if (maxDate && date > maxDate) continue;

      const time = sessionTime(session);
      if (!time) continue;

      const rawFormat = session?.scrnFmt || (Array.isArray(movie.scrnFmt) ? movie.scrnFmt[0] : null) || null;
      const formatInfo = resolveFormatSlug(rawFormat);
      const language = session?.lang || movie.lang || null;
      const screen = session?.audi ? String(session.audi).trim() : null;
      const key = [movieId || rawMovieName, formatInfo.formatRaw || '', language || '', date].join('|');

      if (!groups.has(key)) {
        groups.set(key, {
          movie: rawMovieName,
          rawTitle: labelMovieName || rawMovieName,
          movieId,
          releaseYear,
          theatre: theatreName,
          theatreId,
          city,
          district,
          districtConfidence,
          sourceHub,
          sourceUrl: sourceUrl || null,
          theatreMeta,
          language,
          format: formatInfo.formatRaw,
          formatRaw: formatInfo.formatRaw,
          formatSlug: formatInfo.formatSlug,
          formatMapped: formatInfo.mapped,
          date,
          fetchedAt: fetchedAt || new Date().toISOString(),
          showtimes: [],
        });
      }

      groups.get(key).showtimes.push({
        time,
        price: lowestPrice(session),
        currency: session?.currencyCode || 'INR',
        availability: seatAvailability(session),
        screen,
        bookingUrl: sourceUrl || null,
      });
    }
  }

  return [...groups.values()]
    .map((item) => ({
      ...item,
      showtimes: item.showtimes.sort((left, right) => left.time.localeCompare(right.time)),
    }))
    .sort((left, right) =>
      [left.movie, left.date, left.format || '', left.language || ''].join('|').localeCompare(
        [right.movie, right.date, right.format || '', right.language || ''].join('|'),
      ),
    );
}

function addDays(date, days) {
  const value = new Date(`${date}T00:00:00Z`);
  value.setUTCDate(value.getUTCDate() + days);
  return value.toISOString().slice(0, 10);
}

/**
 * Collects every public showtime District serves for Kerala across all discovered hubs.
 * Uncapped by default (`maxCinemasPerCity = 0`, `dateWindowDays = 0`).
 */
export async function collectDistrictLive({
  cities = /** @type {string[]} */ ([]),
  maxCinemasPerCity = districtConfig.liveMaxCinemasPerCity ?? 0,
  dateWindowDays = districtConfig.liveDateWindowDays ?? 0,
  timeoutMs = districtConfig.requestTimeoutMs,
  rateLimitMs = districtConfig.liveDelayMs,
  maxConcurrency = districtConfig.liveMaxConcurrency ?? 2,
  userAgent = districtConfig.userAgent,
  today = null,
  fullRescan = false,
  cacheDir = config.paths?.cacheDir ? path.join(config.paths.cacheDir, 'http') : null,
  hubsFile = config.paths?.hubsFile || path.join(config.paths.dataDir, 'kerala_hubs.json'),
  classificationCacheFile = config.paths?.hubClassificationFile ||
    path.join(config.paths.dataDir, 'district-hub-classification.json'),
  fetcher = null,
  enforceMinLiveDelay = true,
} = {}) {
  const startedAt = new Date().toISOString();
  const warnings = [];
  const errors = [];
  const unmappedFormats = new Set();
  const unassignedDistricts = [];
  const hubResults = [];
  const cinemasMetadata = [];

  // Step 1: Mandatory fresh robots.txt preflight
  const robots = await preflightRobots(DISTRICT_ORIGIN, { timeoutMs, userAgent, fetcher });
  if (!robots.ok) {
    throw new Error(`District preflight aborted: ${robots.reason}`);
  }

  const http = new PoliteHttpClient({
    cacheDir,
    userAgent,
    timeoutMs,
    minDelayMs: rateLimitMs || 1000,
    jitterMs: enforceMinLiveDelay ? 350 : 0,
    maxConcurrency: Math.min(2, Math.max(1, Number(maxConcurrency) || 2)),
    maxRetries: config.collection?.maxRetries ?? 3,
    retryBaseMs: config.collection?.retryBaseMs ?? 1200,
    enforceMinLiveDelay,
    fetcher,
  });

  // Step 2: Discover all Kerala hubs from hubs.xml + sitemap-movies.xml
  const onlySlugs = (cities || []).map((c) => String(c).trim().toLowerCase()).filter(Boolean);
  const discovery = await discoverKeralaHubs({
    http,
    robots,
    hubsFile,
    classificationCacheFile,
    onlySlugs,
    fullRescan,
  });

  for (const failedHub of discovery.failedHubs) {
    warnings.push({
      type: 'hub_failed',
      hubSlug: failedHub.slug,
      url: failedHub.url,
      message: `${failedHub.slug}: ${failedHub.error}`,
    });
    hubResults.push({
      slug: failedHub.slug,
      url: failedHub.url,
      status: 'failed',
      error: failedHub.error,
      cinemasListed: 0,
      cinemasStored: 0,
      cinemasWarned: 0,
    });
  }

  // Deduplicate cinemas across all Kerala hubs while retaining all `source_hubs`
  const cinemaQueue = new Map(); // cinemaId -> { cinema, sourceHubs: Set, hubUrls: Set }
  const hubStatsMap = new Map();

  for (const hub of discovery.keralaHubs) {
    const cap = maxCinemasPerCity > 0 ? Number(maxCinemasPerCity) : 0;
    const listedCinemas = cap > 0 ? hub.cinemas.slice(0, cap) : hub.cinemas;
    hubStatsMap.set(hub.slug, {
      slug: hub.slug,
      name: hub.name,
      url: hub.url,
      status: 'ok',
      cinemasListed: listedCinemas.length,
      cinemasStored: 0,
      cinemasWarned: 0,
    });

    for (const cinema of listedCinemas) {
      if (!cinemaQueue.has(cinema.id)) {
        cinemaQueue.set(cinema.id, {
          cinema,
          primaryHub: hub.slug,
          sourceHubs: new Set([hub.slug]),
          hubUrls: new Set([hub.url]),
        });
      } else {
        const existing = cinemaQueue.get(cinema.id);
        existing.sourceHubs.add(hub.slug);
        existing.hubUrls.add(hub.url);
      }
    }
  }

  // Include extra Kerala-slug cinemas directly from sitemap-cinema-detail-pages.xml if not covered by any hub
  for (const extra of discovery.extraSitemapCinemaUrls || []) {
    if (!cinemaQueue.has(extra.cinemaId)) {
      cinemaQueue.set(extra.cinemaId, {
        cinema: { id: extra.cinemaId, name: '', address: null, latitude: null, longitude: null },
        primaryHub: 'sitemap-cinema-detail',
        sourceHubs: new Set(['sitemap-cinema-detail']),
        hubUrls: new Set([extra.url]),
      });
    }
  }

  const maxDate = today && dateWindowDays > 0 ? addDays(today, Number(dateWindowDays)) : null;
  const items = [];
  let cinemasRead = 0;
  let cinemasStored = 0;
  let cinemasWarned = 0;
  let sessionsTotal = 0;

  const tasks = [...cinemaQueue.entries()];

  // Process with bounded concurrency <= 2 inside PoliteHttpClient
  const worker = async ([cinemaId, entry]) => {
    const url = discovery.cinemaUrls.get(cinemaId);
    const hubStat = hubStatsMap.get(entry.primaryHub);
    if (!url) {
      cinemasWarned += 1;
      if (hubStat) hubStat.cinemasWarned += 1;
      const msg = `${entry.primaryHub}: no public sitemap page found for cinema ${cinemaId} (${entry.cinema.name})`;
      warnings.push({
        type: 'missing_cinema_page',
        cinemaId,
        cinemaName: entry.cinema.name,
        hubSlug: entry.primaryHub,
        hubUrl: [...entry.hubUrls][0],
        message: msg,
      });
      return;
    }

    try {
      assertRobotsAllowed(url, robots);
      const res = await http.fetchText(url, {
        beforeRequest: (u) => assertRobotsAllowed(u, robots),
      });
      const fetchedAt = new Date().toISOString();
      const page = extractCinemaPage(parseNextData(res.text));
      if (!page) {
        cinemasWarned += 1;
        if (hubStat) hubStat.cinemasWarned += 1;
        const msg = `${entry.cinema.name || cinemaId}: page had no session payload (${url})`;
        warnings.push({
          type: 'empty_cinema_payload',
          cinemaId,
          cinemaName: entry.cinema.name,
          url,
          hubSlug: entry.primaryHub,
          message: msg,
        });
        return;
      }

      const theatreMeta = extractTheatreDetails({
        page,
        cinema: entry.cinema,
        sourceHub: entry.primaryHub,
        sourceHubs: [...entry.sourceHubs],
        sourceUrl: url,
        fetchedAt,
      });

      // Skip cinemas outside Kerala (border spillover from hubs near TN/Karnataka)
      if (isNonKeralaLocation({
        address: theatreMeta.address,
        state: theatreMeta.state,
        pin: theatreMeta.pin,
        lat: theatreMeta.lat,
        lng: theatreMeta.lng,
      }) || (!isKeralaEvidence({
        address: theatreMeta.address,
        state: theatreMeta.state,
        pin: theatreMeta.pin,
        lat: theatreMeta.lat,
        lng: theatreMeta.lng,
      }) && theatreMeta.district === 'unassigned')) {
        warnings.push({
          type: 'non_kerala_cinema_skipped',
          cinemaId,
          cinemaName: theatreMeta.name,
          address: theatreMeta.address,
          state: theatreMeta.state,
          hubSlug: entry.primaryHub,
          url,
          message: `Skipped non-Kerala venue listed near hub ${entry.primaryHub}: ${theatreMeta.name} (${theatreMeta.address || theatreMeta.state || 'unknown state'})`,
        });
        return;
      }

      if (theatreMeta.district === 'unassigned') {
        unassignedDistricts.push({
          cinemaId,
          name: theatreMeta.name,
          address: theatreMeta.address,
          pin: theatreMeta.pin,
          lat: theatreMeta.lat,
          lng: theatreMeta.lng,
          sourceHub: theatreMeta.sourceHub,
          sourceUrl: url,
          reason: theatreMeta.districtReason,
        });
        warnings.push({
          type: 'unassigned_district',
          cinemaId,
          cinemaName: theatreMeta.name,
          url,
          hubSlug: entry.primaryHub,
          message: `${theatreMeta.name}: could not assign Kerala district cleanly (${theatreMeta.districtReason})`,
        });
      }

      cinemasMetadata.push(theatreMeta);
      cinemasRead += 1;

      const cinemaItems = cinemaPageToFeedItems({
        page,
        cinema: entry.cinema,
        city: theatreMeta.city,
        district: theatreMeta.district,
        districtConfidence: theatreMeta.districtConfidence,
        sourceHub: theatreMeta.sourceHub,
        theatreMeta,
        sourceUrl: url,
        today,
        maxDate,
        fetchedAt,
      });

      for (const item of cinemaItems) {
        if (!item.formatMapped && item.formatRaw) {
          unmappedFormats.add(item.formatRaw);
        }
      }

      const showCount = cinemaItems.reduce((sum, item) => sum + item.showtimes.length, 0);
      sessionsTotal += showCount;
      cinemasStored += 1;
      if (hubStat) hubStat.cinemasStored += 1;
      items.push(...cinemaItems);
    } catch (error) {
      if (error?.name === 'RepeatedBlockError') throw error;
      cinemasWarned += 1;
      if (hubStat) hubStat.cinemasWarned += 1;
      const msg = `${entry.cinema.name || cinemaId} (${url}): ${error.message}`;
      errors.push({ stage: 'cinema_fetch', url, cinemaId, message: msg });
      warnings.push({ type: 'cinema_fetch_failed', cinemaId, cinemaName: entry.cinema.name, url, message: msg });
      logger.warn('district.live.cinema.failed', { cinema: entry.cinema.name || cinemaId, url, message: error.message });
    }
  };

  // Run with max concurrency 2 (PoliteHttpClient enforces concurrency <= 2 as well)
  const queueCopy = [...tasks];
  const poolSize = Math.min(2, Math.max(1, Number(maxConcurrency) || 2));
  await Promise.all(
    Array.from({ length: poolSize }, async () => {
      while (queueCopy.length > 0) {
        const nextTask = queueCopy.shift();
        if (!nextTask) break;
        await worker(nextTask);
      }
    }),
  );

  for (const stat of hubStatsMap.values()) hubResults.push(stat);
  const finishedAt = new Date().toISOString();

  if (!items.length && !cinemasMetadata.length) {
    const detail = warnings.slice(0, 5).map((w) => w.message || w).join('; ');
    throw new Error(
      `District live collection returned no cinemas or showtimes.${detail ? ` Details: ${detail}` : ''}`,
    );
  }

  return {
    items,
    theatres: cinemasMetadata,
    source: `${DISTRICT_ORIGIN}/movies (${discovery.keralaHubs.length} discovered Kerala hubs, server-rendered pages)`,
    collectedAt: finishedAt,
    isDemo: false,
    warnings: warnings.map((w) => (typeof w === 'string' ? w : w.message)),
    structuredWarnings: warnings,
    errors,
    unmappedFormats: [...unmappedFormats].sort(),
    unassignedDistricts,
    hubResults,
    hubsReport: discovery.hubsReport,
    robotsPreflight: {
      ok: robots.ok,
      url: robots.url,
      status: robots.status,
      fetchedAt: robots.fetchedAt,
      sitemaps: robots.sitemaps,
    },
    httpStats: http.stats,
    timing: {
      startedAt,
      finishedAt,
      requestsMade: http.stats.requestsMade,
      cacheHits: http.stats.cacheHits,
      conditional304s: http.stats.conditional304s,
      retries: http.stats.retries,
      blocks: http.stats.blocks,
    },
    stats: {
      hubsDiscovered: discovery.keralaHubs.length,
      hubsFailed: discovery.failedHubs.length,
      cinemasListedUnique: cinemaQueue.size,
      cinemasRead,
      cinemasStored,
      cinemasWarned,
      sessions: sessionsTotal,
      items: items.length,
    },
  };
}

/** Cheap read-only availability probe used by the sources status endpoint. */
export async function probeDistrictAccess({ timeoutMs = 10000, userAgent = districtConfig.userAgent } = {}) {
  const url = `${DISTRICT_ORIGIN}/movies/cinemas-in-kochi`;
  const checkedAt = new Date().toISOString();
  const robots = await loadRobots(DISTRICT_ORIGIN, { timeoutMs, userAgent });
  try {
    const response = await fetchWithTimeout(url, {
      timeoutMs,
      headers: { accept: 'text/html', 'accept-language': 'en-IN,en;q=0.9', 'user-agent': userAgent },
    });
    const body = await response.text();
    const structured = body.includes('__NEXT_DATA__');
    return {
      available: response.ok && structured,
      status: response.status,
      structured,
      robotsAllowed: isPathAllowed(url, robots.rules),
      url,
      detail:
        response.ok && structured
          ? 'Public server-rendered listings are readable and robots.txt allows this path.'
          : `Responded ${response.status}${structured ? '' : ' without a structured payload'}.`,
      checkedAt,
    };
  } catch (error) {
    return { available: false, status: null, structured: false, robotsAllowed: isPathAllowed(url, robots.rules), url, detail: error.message, checkedAt };
  }
}
