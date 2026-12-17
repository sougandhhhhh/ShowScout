import { getDb } from '@db/index';
import { getAllCities, getGeneratedAt, getShowsInRange } from '@db/queries';
import { movies, shows, theatres } from '@db/schema';
import { getTodayKeyIST } from '@lib/format';
import { addDays, parseDateRange } from '@lib/tickuttan-date';
import type { Intent } from '@lib/tickuttan-intent';
import { detectIntent } from '@lib/tickuttan-intent';
import { asc, eq, sql } from 'drizzle-orm';

const IST_TZ = 'Asia/Kolkata';

export interface DateRange {
  startKey: string;
  endKey: string;
}

export interface ContextResult {
  context: string;
  intent: Intent;
  dateRange: DateRange;
  lines: number;
}

function fuzzyMovieMatch(title: string, lowerMsg: string): boolean {
  const t = title.toLowerCase();
  if (lowerMsg.includes(t)) return true;
  if (t.length >= 4 && lowerMsg.includes(t.slice(0, 4))) return true;
  // word overlap
  const words = t.split(/\s+/).filter((w) => w.length >= 4);
  return words.some((w) => lowerMsg.includes(w));
}

function normalizeCitySlug(raw: string, allCities: { slug: string; name: string }[]): string {
  const s = (raw || '').trim().toLowerCase();
  if (!s) return '';
  if (allCities.some((c) => c.slug === s)) return s;
  const found = allCities.find((c) => c.name.toLowerCase() === s);
  return found ? found.slug : '';
}

export async function getContext(input: {
  message: string;
  city?: string;
  history?: { role: string; content: string }[];
}): Promise<ContextResult> {
  const nowMs = Date.now();
  const todayKey = getTodayKeyIST(nowMs);
  const maxKey = addDays(todayKey, 7);

  let dateRange = parseDateRange(input.message || '', nowMs);
  // clamp
  let startKey = dateRange.startKey;
  let endKey = dateRange.endKey;
  if (startKey > maxKey) {
    startKey = maxKey;
    endKey = maxKey;
  }
  if (endKey > maxKey) endKey = maxKey;
  if (startKey < todayKey) {
    startKey = todayKey;
    if (endKey < todayKey) endKey = todayKey;
  }
  if (startKey > endKey) endKey = startKey;
  dateRange = { startKey, endKey };

  try {
    const db = getDb();
    const allCities = await getAllCities(db);
    const cityByName = new Map(allCities.map((c) => [c.slug, c]));
    let citySlug = normalizeCitySlug(input.city || '', allCities);
    const lowerMsg = (input.message || '').toLowerCase();
    if (!citySlug) {
      const found = allCities.find(
        (c) => lowerMsg.includes(c.name.toLowerCase()) || lowerMsg.includes(c.slug),
      );
      if (found) citySlug = found.slug;
    }
    const _cityName = citySlug ? cityByName.get(citySlug)?.name || citySlug : '';

    // fetch movies & theatres for entity matching
    const allMoviesRows = await db
      .select({
        id: movies.id,
        slug: movies.slug,
        title: movies.title,
        languages: movies.languages,
        genres: movies.genres,
        status: movies.status,
        releaseDate: movies.releaseDate,
      })
      .from(movies);
    const allTheatresRows = await db
      .select({ id: theatres.id, slug: theatres.slug, name: theatres.name })
      .from(theatres);
    const movieTitles = allMoviesRows.map((m) => m.title);
    const theatreNames = allTheatresRows.map((t) => t.name);

    const intent = detectIntent(input.message || '', {
      movies: movieTitles,
      theatres: theatreNames,
    });

    // generated at
    const generatedAt = await getGeneratedAt(db);

    // release calendar: coming soon movies (all, not city-scoped)
    const comingSoonRows = await db
      .select()
      .from(movies)
      .where(eq(movies.status, 'coming_soon'))
      .orderBy(asc(movies.releaseDate), asc(movies.title));
    const comingSoon = comingSoonRows.map((m) => ({
      title: m.title,
      status: m.status,
      releaseDate: m.releaseDate,
      languages:
        typeof m.languages === 'string' ? JSON.parse(m.languages || '[]') : m.languages || [],
      genres: typeof m.genres === 'string' ? JSON.parse(m.genres || '[]') : m.genres || [],
    }));
    const sortedComing = [...comingSoon].sort((a, b) =>
      (a.releaseDate || '9999').localeCompare(b.releaseDate || '9999'),
    );

    // filter by language/genre if mentioned
    const mentionedLang = ['malayalam', 'tamil', 'hindi', 'telugu', 'english', 'kannada'].find(
      (l) => lowerMsg.includes(l),
    );
    const mentionedGenre = [
      'action',
      'comedy',
      'drama',
      'horror',
      'thriller',
      'romance',
      'fantasy',
      'adventure',
      'crime',
      'family',
    ].find((g) => lowerMsg.includes(g));

    // build release lines
    const releaseLines: string[] = [];
    for (const m of sortedComing) {
      const langs = Array.isArray(m.languages) ? m.languages.join(', ') : '';
      const genre = Array.isArray(m.genres) ? m.genres.join(', ') : '';
      if (mentionedLang && !langs.toLowerCase().includes(mentionedLang)) continue;
      if (mentionedGenre && !genre.toLowerCase().includes(mentionedGenre)) continue;
      const status = m.status === 'coming_soon' ? 'releasing soon' : 'now showing';
      const rd = m.releaseDate || 'TBA';
      releaseLines.push(`${m.title} | ${rd} | ${langs || '-'} | ${genre || '-'} | ${status}`);
      if (releaseLines.length >= 25) break;
    }

    // showtimes
    const showLines: string[] = [];
    let _totalShows = 0;
    if (intent.showtimes && citySlug) {
      const startIso = `${startKey}T00:00:00+05:30`;
      const endIso = `${endKey}T23:59:59.999+05:30`;
      const shows = await getShowsInRange(db, citySlug, startIso, endIso, 300);
      _totalShows = shows.length;
      // filter by movie/language/format/genre/theatre
      let filtered = shows;
      const movieHint = shows.find((s) => fuzzyMovieMatch(s.movieTitle, lowerMsg));
      if (movieHint) {
        filtered = shows.filter((s) => fuzzyMovieMatch(s.movieTitle, lowerMsg));
      } else {
        if (mentionedLang)
          filtered = shows.filter((s) => s.language.toLowerCase() === mentionedLang);
        const theatreHint = shows.find((s) => lowerMsg.includes(s.theatreName.toLowerCase()));
        if (theatreHint)
          filtered = shows.filter((s) => lowerMsg.includes(s.theatreName.toLowerCase()));
      }
      // format filter
      const formatMatch = lowerMsg.match(/\b(2d|3d|imax|4dx)\b/i);
      if (formatMatch) {
        const f = formatMatch[1].toUpperCase();
        filtered = filtered.filter((s) => s.format.toUpperCase().includes(f));
      }
      // genre filter via movie
      if (mentionedGenre) {
        const genreMovies = new Set(
          allMoviesRows
            .filter((m) =>
              (m.genres || []).some((g: string) => g.toLowerCase().includes(mentionedGenre)),
            )
            .map((m) => m.title.toLowerCase()),
        );
        if (genreMovies.size > 0) {
          filtered = filtered.filter((s) => genreMovies.has(s.movieTitle.toLowerCase()));
        }
      }

      const cheapest = /cheapest|lowest price|cheapest show/i.test(lowerMsg);
      const sorted = [...filtered].sort((a, b) => {
        if (cheapest) {
          const pa = a.minPriceInr ?? 999999;
          const pb = b.minPriceInr ?? 999999;
          if (pa !== pb) return pa - pb;
        }
        return a.startsAt.localeCompare(b.startsAt);
      });

      const displayed = sorted.slice(0, 40);
      for (const s of displayed) {
        const price =
          s.minPriceInr != null
            ? s.minPriceInr === s.maxPriceInr
              ? `₹${s.minPriceInr}`
              : `₹${s.minPriceInr}-₹${s.maxPriceInr}`
            : 'price N/A';
        const link = s.prices?.[0]?.bookingUrl ?? '';
        const dt = `${new Date(s.startsAt).toLocaleDateString('en-IN', { timeZone: IST_TZ, day: 'numeric', month: 'short' })} ${new Date(s.startsAt).toLocaleTimeString('en-IN', { timeZone: IST_TZ, hour: '2-digit', minute: '2-digit', hour12: true })}`;
        showLines.push(
          `${s.movieTitle} | ${s.theatreName}, ${s.cityName} | ${dt} | ${s.format} | ${s.language} | ${price}${link ? ` | ${link}` : ''}`,
        );
      }
      if (sorted.length > displayed.length) {
        showLines.push(`+${sorted.length - displayed.length} more shows`);
      }
    }

    // build context
    // compute actual min/max show dates from a quick query
    let coverageFirst = todayKey;
    let coverageLast = maxKey;
    try {
      const rows = await db
        .select({ mn: sql<string>`MIN(starts_at)`, mx: sql<string>`MAX(starts_at)` })
        .from(shows);
      if (rows[0]?.mn) coverageFirst = String(rows[0].mn).slice(0, 10);
      if (rows[0]?.mx) coverageLast = String(rows[0].mx).slice(0, 10);
    } catch {}

    const cityListStr = allCities.map((c) => c.name).join(', ');
    const linksCity = citySlug || 'kochi';
    const links = `Links: Movies: https://showscoutindia.vercel.app/movies?city=${linksCity}; Upcoming: https://showscoutindia.vercel.app/movies?city=${linksCity}&status=coming_soon; Movie detail: https://showscoutindia.vercel.app/movies/{slug}`;

    const parts: string[] = [];
    parts.push(
      `Data coverage: showtimes from ${coverageFirst} to ${coverageLast}; cities: ${cityListStr}; last updated ${generatedAt || 'N/A'}`,
    );
    parts.push(links);

    if (intent.upcoming && releaseLines.length > 0) {
      parts.push('RELEASE CALENDAR:');
      parts.push(...releaseLines);
    }
    if (intent.showtimes && showLines.length > 0) {
      parts.push('SHOWTIMES:');
      parts.push(...showLines);
    }
    // unclear: small showtimes today + top release calendar
    const _neither = !intent.upcoming && !detectIntent(input.message || '', {}).showtimes;
    // handle unclear: include small showtimes slice for today + top release calendar
    // We'll just ensure if no blocks added beyond coverage, add top 5 release lines and today showtimes
    if (!intent.upcoming && releaseLines.length === 0 && showLines.length === 0) {
      // nothing
    }

    // unclear handling: if message has no clear intent but city known, add small showtimes today + top release
    if (!intent.upcoming && !intent.showtimes && citySlug) {
      // add top 5 release lines if not already
      if (releaseLines.length === 0) {
        const top = sortedComing
          .slice(0, 5)
          .map(
            (m) =>
              `${m.title} | ${m.releaseDate || 'TBA'} | ${Array.isArray(m.languages) ? m.languages.join(', ') : ''} | ${Array.isArray(m.genres) ? m.genres.join(', ') : ''} | releasing soon`,
          );
        if (top.length) {
          parts.push('RELEASE CALENDAR:');
          parts.push(...top);
        }
      }
      // small showtimes today
      if (showLines.length === 0) {
        const todayShows = await getShowsInRange(
          db,
          citySlug,
          `${todayKey}T00:00:00+05:30`,
          `${todayKey}T23:59:59.999+05:30`,
          15,
        );
        const sl = todayShows.slice(0, 15).map((s) => {
          const price =
            s.minPriceInr != null
              ? s.minPriceInr === s.maxPriceInr
                ? `₹${s.minPriceInr}`
                : `₹${s.minPriceInr}-₹${s.maxPriceInr}`
              : 'price N/A';
          const dt = new Date(s.startsAt).toLocaleTimeString('en-IN', {
            timeZone: IST_TZ,
            hour: '2-digit',
            minute: '2-digit',
            hour12: true,
          });
          return `${s.movieTitle} | ${s.theatreName}, ${s.cityName} | ${dt} | ${s.format} | ${s.language} | ${price}`;
        });
        if (sl.length) {
          parts.push('SHOWTIMES:');
          parts.push(...sl);
        }
      }
    }

    // truncate to 4500 chars
    let text = parts.join('\n');
    if (text.length > 4500) {
      // remove showtime lines from end first
      // rebuild: keep coverage+links+release, trim showtimes
      // Simple: drop lines from the end of parts until under
      while (text.length > 4500 && parts.length > 2) {
        parts.pop();
        text = parts.join('\n');
      }
    }
    // ensure not cutting mid-line: already line-based

    const lineCount = text.split('\n').length;
    return { context: text, intent, dateRange, lines: lineCount };
  } catch (_e) {
    return {
      context: 'Data lookup failed',
      intent: { upcoming: false, showtimes: false },
      dateRange,
      lines: 1,
    };
  }
}
