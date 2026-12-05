import { fetchWithTimeout, HttpError, RateLimiter } from '../lib/http.js';
import { assertRobotsAllowed, isPathAllowed, loadRobots } from './robots.js';
import { resolveGeography } from '../models/geography.js';
import { keralaToday } from './demoFeed.js';
import bmsConfig from '../connectors/bms/config.js';
import logger from '../lib/logger.js';

/**
 * BookMyShow live retrieval.
 *
 * BookMyShow renders its city listing pages and its cinema showtime pages on the
 * server, and those pages are readable by an ordinary HTTP client:
 *
 *   /explore/movies-<city>                                  -> the city's movie cards
 *   /movies/<city>/<slug>/<EVENTCODE>                        -> cinemas showing that movie
 *   /cinemas/<city>/<slug>/buytickets/<VENUECODE>/<YYYYMMDD>  -> every show at that cinema
 *
 * The last page embeds a `window.__INITIAL_STATE__` payload whose
 * `showDetailsTransformed.Event[].ChildEvents[].ShowTimes[]` entries carry the
 * movie, language, format, time and lowest price of each show. That is what this
 * collector reads - the same markup a browser receives, parsed once per page.
 *
 * Cloudflare in front of BookMyShow sometimes answers with a bot challenge
 * ("Just a moment..."). A challenged page is reported and skipped: the collector
 * never retries a block, never rotates identity or proxies and never treats a
 * challenge page as content. Missing values stay null rather than estimated.
 */

export const BMS_ORIGIN = 'https://in.bookmyshow.com';

/** Public pages the collector reads (also shown on the Sources page). */
export const BMS_PUBLIC_URLS = [
  `${BMS_ORIGIN}/explore/movies-kochi`,
  `${BMS_ORIGIN}/cinemas/kochi/pan-cinemas-nucleus-mall-4k-atmos/buytickets/PCNM`,
];

/** Kerala cities BookMyShow publishes a movie hub for, with the district mapping. */
export const BMS_CITIES = [
  { slug: 'kochi', city: 'Kochi', district: 'Ernakulam' },
  { slug: 'trivandrum', city: 'Thiruvananthapuram', district: 'Thiruvananthapuram' },
  { slug: 'kozhikode', city: 'Kozhikode', district: 'Kozhikode' },
  { slug: 'thrissur', city: 'Thrissur', district: 'Thrissur' },
  { slug: 'kollam', city: 'Kollam', district: 'Kollam' },
  { slug: 'alappuzha', city: 'Alappuzha', district: 'Alappuzha' },
  { slug: 'kannur', city: 'Kannur', district: 'Kannur' },
  { slug: 'malappuram', city: 'Malappuram', district: 'Malappuram' },
];

export function cityEntries(slugs) {
  const requested = (slugs || []).map((value) => String(value).trim().toLowerCase()).filter(Boolean);
  if (!requested.length) return BMS_CITIES;
  return BMS_CITIES.filter((entry) => requested.includes(entry.slug) || requested.includes(entry.city.toLowerCase()));
}

const CHALLENGE_PATTERNS = [/just a moment/i, /cf-chl/i, /challenge-platform/i, /attention required/i, /enable javascript and cookies/i, /you have been blocked/i];

export function looksChallenged(status, body) {
  if (status === 403 || status === 429) return true;
  return CHALLENGE_PATTERNS.some((pattern) => pattern.test(String(body ?? '')));
}

/** Extracts and parses the JSON assigned to `window.__INITIAL_STATE__`. */
export function parseInitialState(html) {
  const source = String(html ?? '');
  const marker = source.indexOf('window.__INITIAL_STATE__');
  if (marker < 0) return null;
  const start = source.indexOf('{', marker);
  if (start < 0) return null;

  let depth = 0;
  let inString = false;
  let escaped = false;
  for (let index = start; index < source.length; index += 1) {
    const char = source[index];
    if (inString) {
      if (escaped) escaped = false;
      else if (char === '\\') escaped = true;
      else if (char === '"') inString = false;
      continue;
    }
    if (char === '"') inString = true;
    else if (char === '{') depth += 1;
    else if (char === '}') {
      depth -= 1;
      if (depth === 0) {
        try {
          return JSON.parse(source.slice(start, index + 1));
        } catch {
          return null;
        }
      }
    }
  }
  return null;
}

/** Movie cards linked from a city movie listing. */
export function extractMovieLinks(html) {
  const byCode = new Map();
  const pattern = /\/movies\/([a-z0-9-]+)\/(ET\d{4,})/g;
  for (const match of String(html ?? '').matchAll(pattern)) {
    if (!byCode.has(match[2])) byCode.set(match[2], { code: match[2], slug: match[1] });
  }
  return [...byCode.values()];
}

/** Cinema links shown on a city-scoped movie page. */
export function extractCinemaLinks(html, citySlug) {
  const byCode = new Map();
  const pattern = /\/cinemas\/([a-z-]+)\/([a-z0-9-]+)\/([A-Z0-9]{2,8})(?![\w-])/g;
  for (const match of String(html ?? '').matchAll(pattern)) {
    const [, city, slug, code] = match;
    if (citySlug && city !== citySlug) continue;
    if (!byCode.has(code)) byCode.set(code, { code, slug, city });
  }
  return [...byCode.values()];
}

/** The `showDetailsTransformed` block of a cinema showtime page. */
export function extractVenueShowtimes(state) {
  const queries = state?.venueShowtimesFunctionalApi?.queries;
  if (!queries || typeof queries !== 'object') return null;
  for (const entry of Object.values(queries)) {
    const transformed = entry?.data?.showDetailsTransformed;
    if (transformed && Array.isArray(transformed.Event)) {
      return { date: transformed.Date ? String(transformed.Date) : null, events: transformed.Event };
    }
  }
  return null;
}

/** "YYYYMMDDHHmm" -> { date: "YYYY-MM-DD", time: "HH:MM" }. */
export function parseShowDateTime(value) {
  const match = /^(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})$/.exec(String(value ?? '').replace(/\s+/g, ''));
  if (!match) return null;
  return { date: `${match[1]}-${match[2]}-${match[3]}`, time: `${match[4]}:${match[5]}` };
}

/** Lowest listed seat-class price for a show, or null when BMS publishes none. */
export function lowestPrice(showTime) {
  const prices = [showTime?.MinPrice, ...(showTime?.Categories || []).map((category) => category?.CurPrice)]
    .map((value) => Number.parseFloat(String(value ?? '').replace(/[^\d.]/g, '')))
    .filter((value) => Number.isFinite(value) && value >= 0);
  if (!prices.length) return null;
  return Math.min(...prices);
}

/** Cinema name from the page title ("<name> | Movie Showtimes ..."). */
export function venueNameFromTitle(html) {
  const match = /<title>([^<]*)<\/title>/i.exec(String(html ?? ''));
  if (!match) return null;
  const name = match[1].split('|')[0].replace(/&amp;/g, '&').trim();
  return name || null;
}

/**
 * Converts one cinema page into feed items (one per movie/format/language/date).
 * Times and prices come from the page; availability is left null because the
 * venue page publishes a status code, not a seat count.
 */
export function venueShowtimesToFeedItems({ showtimes, cinema, city, district, sourceUrl, today, maxDate }) {
  const events = showtimes?.events || [];
  const groups = new Map();

  for (const event of events) {
    const movieTitle = String(event?.EventTitle ?? '').trim();
    if (!movieTitle) continue;

    for (const child of event?.ChildEvents || []) {
      const language = child?.EventLanguage ? String(child.EventLanguage).trim() : null;
      const format = child?.EventDimension ? String(child.EventDimension).trim() : null;
      const movieId = child?.EventCode ? String(child.EventCode) : null;

      for (const showTime of child?.ShowTimes || []) {
        const parsed = parseShowDateTime(showTime?.ShowDateTime);
        if (!parsed) continue;
        if (today && parsed.date < today) continue;
        if (maxDate && parsed.date > maxDate) continue;

        const key = [movieTitle, movieId || '', format || '', language || '', parsed.date].join('|');
        if (!groups.has(key)) {
          groups.set(key, {
            movie: movieTitle,
            movieId,
            theatre: cinema.name,
            theatreId: cinema.code,
            city,
            district,
            language,
            format,
            date: parsed.date,
            showtimes: [],
          });
        }
        groups.get(key).showtimes.push({
          time: parsed.time,
          price: lowestPrice(showTime),
          availability: null,
          bookingUrl: sourceUrl || null,
        });
      }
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
    const body = await response.text();
    if (looksChallenged(response.status, body)) {
      // A block is reported, never retried: no second request is made for this page.
      throw new HttpError(`Bot challenge (HTTP ${response.status})`, { status: response.status, url, retryable: false });
    }
    if (!response.ok) {
      throw new HttpError(`Page responded ${response.status}`, { status: response.status, url, retryable: false });
    }
    return body;
  });
}

/**
 * Collects the public showtimes BookMyShow serves for the configured cities.
 * @returns {Promise<{items: object[], source: string, collectedAt: string, isDemo: boolean, warnings: string[], stats: object}>}
 */
export async function collectBmsLive({
  cities,
  maxMoviesPerCity = bmsConfig.liveMaxMoviesPerCity,
  maxCinemasPerCity = bmsConfig.liveMaxCinemasPerCity,
  dateWindowDays = bmsConfig.liveDateWindowDays,
  timeoutMs = bmsConfig.requestTimeoutMs,
  rateLimitMs = bmsConfig.liveDelayMs,
  userAgent = bmsConfig.userAgent,
  today = keralaToday(),
} = {}) {
  const entries = cityEntries(cities);
  const maxDate = addDays(today, Math.max(0, Number(dateWindowDays) || 0));
  const warnings = [];
  const stats = { cities: 0, cinemasListed: 0, cinemasRead: 0, sessions: 0, items: 0 };

  const robots = await loadRobots(BMS_ORIGIN, { timeoutMs, userAgent });
  if (robots.error) warnings.push(`robots.txt unreadable (${robots.error}); collection continued without rules`);
  const limiter = new RateLimiter(rateLimitMs || 0);

  const items = [];
  for (const entry of entries) {
    const listingUrl = `${BMS_ORIGIN}/explore/movies-${entry.slug}`;
    let movies;
    try {
      movies = extractMovieLinks(await readPage(listingUrl, { limiter, robots, timeoutMs, userAgent }));
    } catch (error) {
      warnings.push(`${entry.city}: ${error.message}`);
      logger.warn('bms.live.city.failed', { city: entry.city, message: error.message });
      continue;
    }
    if (!movies.length) {
      warnings.push(`${entry.city}: listing had no movie links`);
      continue;
    }

    stats.cities += 1;
    const limitedMovies = maxMoviesPerCity > 0 ? movies.slice(0, maxMoviesPerCity) : movies;
    const cinemas = new Map();
    for (const movie of limitedMovies) {
      const movieUrl = `${BMS_ORIGIN}/movies/${entry.slug}/${movie.slug}/${movie.code}`;
      try {
        const html = await readPage(movieUrl, { limiter, robots, timeoutMs, userAgent });
        for (const cinema of extractCinemaLinks(html, entry.slug)) {
          if (!cinemas.has(cinema.code)) cinemas.set(cinema.code, cinema);
        }
      } catch (error) {
        warnings.push(`${entry.city}/${movie.code}: ${error.message}`);
        logger.warn('bms.live.movie.failed', { city: entry.city, movie: movie.code, message: error.message });
      }
    }

    stats.cinemasListed += cinemas.size;
    const geo = resolveGeography({ city: entry.city }) || { city: entry.city, district: entry.district, state: 'Kerala' };
    const limitedCinemas = [...cinemas.values()].slice(0, maxCinemasPerCity > 0 ? maxCinemasPerCity : undefined);
    const days = [];
    for (let offset = 0; offset <= Math.max(0, Number(dateWindowDays) || 0); offset += 1) days.push(addDays(today, offset));

    for (const cinema of limitedCinemas) {
      for (const date of days) {
        const url = `${BMS_ORIGIN}/cinemas/${entry.slug}/${cinema.slug}/buytickets/${cinema.code}/${date.replace(/-/g, '')}`;
        try {
          const html = await readPage(url, { limiter, robots, timeoutMs, userAgent });
          const showtimes = extractVenueShowtimes(parseInitialState(html));
          if (!showtimes) {
            warnings.push(`${cinema.code} ${date}: page had no showtime payload`);
            continue;
          }
          const name = venueNameFromTitle(html) || cinema.slug.replace(/-/g, ' ');
          const cinemaItems = venueShowtimesToFeedItems({
            showtimes,
            cinema: { name, code: cinema.code },
            city: geo.city,
            district: geo.district,
            sourceUrl: url,
            today,
            maxDate,
          });
          stats.cinemasRead += 1;
          stats.sessions += cinemaItems.reduce((total, item) => total + item.showtimes.length, 0);
          items.push(...cinemaItems);
        } catch (error) {
          warnings.push(`${cinema.code} ${date}: ${error.message}`);
          logger.warn('bms.live.cinema.failed', { cinema: cinema.code, date, message: error.message });
        }
      }
    }
  }

  stats.items = items.length;

  if (!items.length) {
    const detail = warnings.slice(0, 5).join('; ');
    throw new Error(
      `BookMyShow live collection returned no showtimes. The pages may have changed, the date window may be empty, or the provider may be serving its bot challenge.${detail ? ` Details: ${detail}` : ''}`,
    );
  }
  if (warnings.length) logger.warn('bms.live.warnings', { count: warnings.length, sample: warnings.slice(0, 3) });

  return {
    items,
    source: `${BMS_ORIGIN} (${entries.length} Kerala cities, server-rendered cinema pages)`,
    collectedAt: new Date().toISOString(),
    isDemo: false,
    warnings,
    stats,
  };
}

/** Cheap read-only availability probe used by the sources status endpoint. */
export async function probeBmsAccess({ timeoutMs = 10000, userAgent = bmsConfig.userAgent } = {}) {
  const url = `${BMS_ORIGIN}/explore/movies-kochi`;
  const checkedAt = new Date().toISOString();
  const robots = await loadRobots(BMS_ORIGIN, { timeoutMs, userAgent });

  try {
    const response = await fetchWithTimeout(url, {
      timeoutMs,
      headers: { accept: 'text/html', 'accept-language': 'en-IN,en;q=0.9', 'user-agent': userAgent },
    });
    const body = await response.text();
    const challenged = looksChallenged(response.status, body);
    const movies = challenged ? 0 : extractMovieLinks(body).length;
    return {
      available: response.ok && !challenged && movies > 0,
      status: response.status,
      challenged,
      structured: movies > 0,
      movies,
      robotsAllowed: isPathAllowed(url, robots.rules),
      robotsReadable: !robots.error,
      url,
      detail: challenged
        ? `HTTP ${response.status} bot challenge (this request was not served listing content; collection backs off rather than retrying).`
        : movies
          ? `HTTP ${response.status} with ${movies} listed movies.`
          : `HTTP ${response.status} without movie listings.`,
      checkedAt,
    };
  } catch (error) {
    return {
      available: false,
      status: null,
      challenged: false,
      structured: false,
      movies: 0,
      robotsAllowed: isPathAllowed(url, robots.rules),
      robotsReadable: !robots.error,
      url,
      detail: error.message,
      checkedAt,
    };
  }
}

export default { collectBmsLive, probeBmsAccess };
