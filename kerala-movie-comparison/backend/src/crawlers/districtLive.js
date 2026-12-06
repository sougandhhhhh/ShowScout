import { fetchWithTimeout, HttpError, RateLimiter } from '../lib/http.js';
import { assertRobotsAllowed, isPathAllowed, loadRobots } from './robots.js';
import { normalizeTime } from '../lib/normalize.js';
import { resolveGeography } from '../models/geography.js';
import { keralaToday } from './demoFeed.js';
import districtConfig from '../connectors/district/config.js';
import logger from '../lib/logger.js';

/**
 * Live District (district.in) collector.
 *
 * District serves its movie/cinema pages as server-rendered HTML with a
 * `__NEXT_DATA__` payload, and its robots.txt allows these paths for `*`
 * (it disallows query strings, which this collector never sends). The pages are
 * read once each, with a configurable delay between requests, and nothing is
 * brute-forced, retried aggressively or authenticated.
 *
 * Flow per city:
 *   1. /movies/cinemas-in-<city>        -> cinema ids listed for that city
 *   2. cinema-detail sitemap            -> public slug for each cinema id
 *   3. /movies/<cinema-slug>-CD<id>     -> sessions, prices, formats, seats
 */

export const DISTRICT_ORIGIN = 'https://www.district.in';
export const DISTRICT_CINEMA_SITEMAP = 'https://cdn.district.in/sitemap/sitemap-cinema-detail-pages.xml';

/** Kerala cities District publishes a movie hub for, with the district mapping. */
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

export function cityEntries(slugs) {
  const requested = (slugs || []).map((value) => String(value).trim().toLowerCase()).filter(Boolean);
  if (!requested.length) return DISTRICT_CITIES;
  return DISTRICT_CITIES.filter((entry) => requested.includes(entry.slug) || requested.includes(entry.city.toLowerCase()));
}

/** Extracts and parses the Next.js data payload embedded in the page. */
export function parseNextData(html) {
  const match = /<script id="__NEXT_DATA__" type="application\/json">([\s\S]*?)<\/script>/.exec(String(html ?? ''));
  if (!match) return null;
  try {
    return JSON.parse(match[1]);
  } catch {
    return null;
  }
}

/** Cinema ids + names from a city cinema-listing page. */
export function extractCinemas(nextData) {
  const rails = nextData?.props?.pageProps?.data?.serverState?.EDSResponse?.rails;
  if (!Array.isArray(rails)) return [];

  const byId = new Map();
  for (const rail of rails) {
    for (const item of rail?.items || []) {
      const cinema = item?.ItemDetails?.CinemaData;
      if (!cinema?.cinema_id) continue;
      const id = String(cinema.cinema_id);
      if (byId.has(id)) continue;
      byId.set(id, {
        id,
        name: String(cinema.cinema_name || '').trim(),
        address: cinema.address ? String(cinema.address).trim() : null,
        chain: cinema.chain ? String(cinema.chain).trim() : null,
        cityId: cinema.p_city_id ?? null,
        latitude: Number.isFinite(Number(cinema.lat)) ? Number(cinema.lat) : null,
        longitude: Number.isFinite(Number(cinema.lon)) ? Number(cinema.lon) : null,
      });
    }
  }
  return [...byId.values()];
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
 * Converts one cinema page into feed items (one per movie/date/format/language),
 * dropping sessions outside the date window. Nothing is inferred: missing prices
 * or seat counts stay null.
 */
export function cinemaPageToFeedItems({ page, cinema, city, district, sourceUrl, today, maxDate }) {
  if (!page || !Array.isArray(page.arrangements)) return [];
  const venue = page.cinema || cinema || {};
  const theatreName = String(venue.name || venue.label || cinema?.name || '').trim();
  const theatreId = venue.id ? String(venue.id) : cinema?.id ? String(cinema.id) : null;
  if (!theatreName) return [];

  const groups = new Map();
  for (const arrangement of page.arrangements) {
    const movie = arrangement?.data || {};
    const movieName = String(movie.name || arrangement?.entityName || '').trim();
    if (!movieName) continue;
    const movieId = movie.contentId ? String(movie.contentId) : arrangement?.entityCode ? String(arrangement.entityCode) : null;

    for (const session of arrangement?.sessions || []) {
      const date = String(session?.showDate || '').trim();
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) continue;
      if (today && date < today) continue;
      if (maxDate && date > maxDate) continue;

      const time = sessionTime(session);
      if (!time) continue;

      const format = session?.scrnFmt || (Array.isArray(movie.scrnFmt) ? movie.scrnFmt[0] : null) || null;
      const language = session?.lang || movie.lang || null;
      const key = [movieId || movieName, format || '', language || '', date].join('|');

      if (!groups.has(key)) {
        groups.set(key, {
          movie: movieName,
          movieId,
          theatre: theatreName,
          theatreId,
          city,
          district,
          language,
          format,
          date,
          showtimes: [],
        });
      }

      groups.get(key).showtimes.push({
        time,
        price: lowestPrice(session),
        availability: seatAvailability(session),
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

async function readPage(url, { limiter, robots, timeoutMs, userAgent }) {
  return limiter.schedule(async () => {
    assertRobotsAllowed(url, robots);
    const response = await fetchWithTimeout(url, {
      timeoutMs,
      headers: {
        accept: 'text/html,application/xhtml+xml',
        'accept-language': 'en-IN,en;q=0.9',
        'user-agent': userAgent,
      },
    });
    if (!response.ok) {
      throw new HttpError(`Page responded ${response.status}`, { status: response.status, url, retryable: false });
    }
    return response.text();
  });
}

/**
 * Collects every public showtime District serves for the configured cities.
 * @returns {Promise<{items: object[], source: string, collectedAt: string, isDemo: boolean, warnings: string[], stats: object}>}
 */
export async function collectDistrictLive({
  cities = /** @type {string[]} */ ([]),
  maxCinemasPerCity = districtConfig.liveMaxCinemasPerCity,
  dateWindowDays = districtConfig.liveDateWindowDays,
  timeoutMs = districtConfig.requestTimeoutMs,
  rateLimitMs = districtConfig.liveDelayMs,
  userAgent = districtConfig.userAgent,
  today = keralaToday(),
} = {}) {
  const entries = cityEntries(cities);
  const maxDate = addDays(today, Math.max(0, Number(dateWindowDays) || 0));
  const warnings = [];
  const stats = { cities: 0, cinemasListed: 0, cinemasRead: 0, sessions: 0, items: 0 };

  const robots = await loadRobots(DISTRICT_ORIGIN, { timeoutMs, userAgent });
  const limiter = new RateLimiter(rateLimitMs || 0);

  let cinemaUrls = new Map();
  try {
    const sitemapRobots = await loadRobots(new URL(DISTRICT_CINEMA_SITEMAP).origin, { timeoutMs, userAgent });
    cinemaUrls = extractCinemaUrlsFromSitemap(
      await readPage(DISTRICT_CINEMA_SITEMAP, { limiter, robots: sitemapRobots, timeoutMs, userAgent }),
    );
  } catch (error) {
    warnings.push(`Cinema sitemap unavailable: ${error.message}`);
    logger.warn('district.live.sitemap.failed', { message: error.message });
  }

  const items = [];
  for (const entry of entries) {
    const listingUrl = `${DISTRICT_ORIGIN}/movies/cinemas-in-${entry.slug}`;
    let cinemas;
    try {
      const listing = parseNextData(await readPage(listingUrl, { limiter, robots, timeoutMs, userAgent }));
      cinemas = extractCinemas(listing);
    } catch (error) {
      warnings.push(`${entry.city}: ${error.message}`);
      logger.warn('district.live.city.failed', { city: entry.city, message: error.message });
      continue;
    }

    stats.cities += 1;
    stats.cinemasListed += cinemas.length;
    const geo = resolveGeography({ city: entry.city }) || { city: entry.city, district: entry.district, state: 'Kerala' };
    const limited = maxCinemasPerCity > 0 ? cinemas.slice(0, maxCinemasPerCity) : cinemas;

    for (const cinema of limited) {
      const url = cinemaUrls.get(cinema.id);
      if (!url) {
        warnings.push(`${entry.city}: no public page found for cinema ${cinema.id} (${cinema.name})`);
        continue;
      }
      try {
        const page = extractCinemaPage(parseNextData(await readPage(url, { limiter, robots, timeoutMs, userAgent })));
        if (!page) {
          warnings.push(`${cinema.name}: page had no session payload`);
          continue;
        }
        const cinemaItems = cinemaPageToFeedItems({
          page,
          cinema,
          city: geo.city,
          district: geo.district,
          sourceUrl: url,
          today,
          maxDate,
        });
        stats.cinemasRead += 1;
        stats.sessions += (page.arrangements || []).reduce((total, entry) => total + (entry.sessions?.length || 0), 0);
        items.push(...cinemaItems);
      } catch (error) {
        warnings.push(`${cinema.name}: ${error.message}`);
        logger.warn('district.live.cinema.failed', { cinema: cinema.name, message: error.message });
      }
    }
  }

  stats.items = items.length;

  if (!items.length) {
    const detail = warnings.slice(0, 5).join('; ');
    throw new Error(
      `District live collection returned no showtimes. It may have changed its page structure, or the date window is empty.${
        detail ? ` Details: ${detail}` : ''
      }`,
    );
  }

  if (warnings.length) logger.warn('district.live.warnings', { count: warnings.length, sample: warnings.slice(0, 3) });

  return {
    items,
    source: `${DISTRICT_ORIGIN}/movies (${entries.length} Kerala cities, server-rendered pages)`,
    collectedAt: new Date().toISOString(),
    isDemo: false,
    warnings,
    stats,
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
