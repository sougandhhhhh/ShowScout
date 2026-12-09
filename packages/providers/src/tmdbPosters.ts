import type { Movie } from '@showscout/shared';
import imdbIdsJson from './data/imdb-ids.json';

/**
 * TMDB poster and film metadata for the live District catalogue.
 *
 * District publishes titles, languages and showtimes but no artwork, so posters
 * (and overview, genres, runtime, rating) come from TMDB. Only an exact
 * normalised title match is accepted: when TMDB has nothing with that title the
 * movie keeps no poster rather than borrowing another film's.
 *
 * Results are cached per runtime instance for a day, so the first request per
 * cold start pays for the lookups and later ones do not.
 */

export type TmdbMovieInfo = {
  tmdbId: number;
  posterUrl: string | null;
  trailerUrl: string | null;
  synopsis: string;
  genres: string[];
  runtimeMinutes: number | null;
  releaseDate: string | null;
  voteAverage: number | null;
  voteCount: number | null;
};

const TMDB_API = 'https://api.themoviedb.org/3';
const TMDB_POSTER_BASE = 'https://image.tmdb.org/t/p/w500';
const CACHE_TTL_MS = 24 * 3_600_000;
const LOOKUP_CONCURRENCY = 5;
const INDIAN_LANGS = new Set(['ml', 'hi', 'ta', 'te', 'kn']);
const PINNED_IMDB_IDS = new Map<string, string>(
  Object.entries(imdbIdsJson as Record<string, string>).map(([title, id]) => [normalizeTitle(title), id]),
);

const TITLE_SEARCH_ALIASES: Record<string, string[]> = {
  aot: ['AOT', 'Aakasamlo Oka Tara'],
  'mayan beyond the shadows': ['Mayan: Beyond the Shadows', 'Mayan - Chapter 1', 'Mayan'],
  ramayana: ['Ramayana: Rise of a Legend', 'Ramayana: Part 1', 'Ramayana: Part I', 'Ramayana: Part One', 'Ramayana'],
};

type CacheEntry = { value: TmdbMovieInfo | null; expiresAt: number };
const cache = new Map<string, CacheEntry>();
const inFlight = new Map<string, Promise<TmdbMovieInfo | null>>();

export function normalizeTitle(value: string | undefined): string {
  return String(value ?? '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

/** TMDB key from Worker bindings, falling back to the Node function's environment. */
export function resolveTmdbKey(env?: Record<string, unknown>): string {
  const bound = env && typeof env.TMDB_API_KEY === 'string' ? (env.TMDB_API_KEY as string).trim() : '';
  if (bound) return bound;
  return typeof process !== 'undefined' ? (process.env.TMDB_API_KEY ?? '').trim() : '';
}

async function tmdbGet(pathname: string, apiKey: string, fetcher: typeof fetch): Promise<any> {
  const url = new URL(`${TMDB_API}${pathname}`);
  url.searchParams.set('api_key', apiKey);
  const response = await fetcher(url, { headers: { accept: 'application/json', authorization: `Bearer ${apiKey}` } });
  if (!response.ok) throw new Error(`TMDB ${response.status}`);
  return response.json();
}

export function candidateTitles(title: string): string[] {
  const wanted = normalizeTitle(title);
  if (!wanted) return [];
  const aliases = TITLE_SEARCH_ALIASES[wanted];
  if (aliases) return aliases;
  const withoutYear = title.replace(/\s*\(\d{4}\)\s*$/, '').trim();
  const list = withoutYear === title ? [title] : [title, withoutYear];
  const colonIdx = title.indexOf(':');
  if (colonIdx > 3) list.push(title.slice(0, colonIdx).trim());
  return [...new Set(list)];
}

function scoreTmdbMatch(row: Record<string, any>): number {
  const year = Number.parseInt(String(row.release_date ?? '').slice(0, 4), 10);
  const currentYear = new Date().getUTCFullYear();
  const recencyBonus = Number.isFinite(year) && year >= currentYear - 2 ? 1000 : Number.isFinite(year) && year >= currentYear - 5 ? 300 : 0;
  const posterBonus = row.poster_path ? 200 : 0;
  const langBonus = INDIAN_LANGS.has(String(row.original_language ?? '').toLowerCase()) ? 100 : 0;
  return recencyBonus + posterBonus + langBonus + (Number(row.popularity) || 0);
}

function officialYouTubeTrailer(videos: unknown): string | null {
  if (!videos || typeof videos !== 'object') return null;
  const results = (videos as { results?: Array<Record<string, unknown>> }).results;
  if (!Array.isArray(results)) return null;
  const trailer = results.find(
    (video) => video.site === 'YouTube' && video.type === 'Trailer' && video.official === true && typeof video.key === 'string' && video.key.trim(),
  );
  return trailer ? `https://www.youtube.com/watch?v=${encodeURIComponent(trailer.key as string)}` : null;
}

async function lookup(title: string, apiKey: string, fetcher: typeof fetch): Promise<TmdbMovieInfo | null> {
  const candidates = candidateTitles(title);
  if (!candidates.length) return null;

  const currentYear = new Date().getUTCFullYear();
  let matches: Array<Record<string, any>> = [];
  let pinnedMatch = false;
  const imdbId = PINNED_IMDB_IDS.get(normalizeTitle(title));
  if (imdbId) {
    const pinned = await tmdbGet(
      `/find/${encodeURIComponent(imdbId)}?external_source=imdb_id&language=en-IN`,
      apiKey,
      fetcher,
    );
    matches = ((pinned.movie_results ?? []) as Array<Record<string, any>>).filter((row) => row.poster_path);
    pinnedMatch = matches.length > 0;
  }

  for (const queryTitle of pinnedMatch ? [] : candidates) {
    const wanted = normalizeTitle(queryTitle);
    const search = await tmdbGet(
      `/search/movie?query=${encodeURIComponent(queryTitle)}&language=en-IN&include_adult=false`,
      apiKey,
      fetcher,
    );
    const results = (search.results ?? []) as Array<Record<string, any>>;
    const exact = results.filter(
      (row) => normalizeTitle(row.title) === wanted || normalizeTitle(row.original_title) === wanted,
    );
    const hasRecent = exact.some((row) => Number.parseInt(String(row.release_date ?? '').slice(0, 4), 10) >= currentYear - 2);
    if (!hasRecent) {
      const recentSearch = await tmdbGet(
        `/search/movie?query=${encodeURIComponent(queryTitle)}&primary_release_year=${currentYear}&language=en-IN&include_adult=false`,
        apiKey,
        fetcher,
      ).catch(() => ({ results: [] }));
      const recentResults = (recentSearch.results ?? []) as Array<Record<string, any>>;
      const recentExact = recentResults.filter(
        (row) => normalizeTitle(row.title) === wanted || normalizeTitle(row.original_title) === wanted,
      );
      if (recentExact.length) {
        exact.push(...recentExact);
      } else {
        const recentIndianPrefix = recentResults.filter(
          (row) =>
            INDIAN_LANGS.has(String(row.original_language ?? '').toLowerCase()) &&
            (normalizeTitle(row.title).startsWith(`${wanted} `) || normalizeTitle(row.original_title).startsWith(`${wanted} `)),
        );
        if (recentIndianPrefix.length) exact.push(...recentIndianPrefix);
      }
    }
    if (exact.length) {
      matches = exact;
      break;
    }
  }
  if (!matches.length) return null;

  const recentMatches = matches.filter((row) => {
    const year = Number.parseInt(String(row.release_date ?? '').slice(0, 4), 10);
    return !Number.isFinite(year) || year >= currentYear - 10;
  });
  const eligibleMatches = pinnedMatch ? matches : recentMatches;
  if (!eligibleMatches.length) return null;

  const best = eligibleMatches.sort((left, right) => scoreTmdbMatch(right) - scoreTmdbMatch(left))[0];
  const film = await tmdbGet(`/movie/${best.id}?language=en-IN&append_to_response=videos`, apiKey, fetcher);

  return {
    tmdbId: best.id,
    posterUrl: best.poster_path ? `${TMDB_POSTER_BASE}${best.poster_path}` : null,
    trailerUrl: officialYouTubeTrailer(film.videos),
    synopsis: film.overview || '',
    genres: ((film.genres ?? []) as Array<{ name: string }>).map((genre) => genre.name),
    runtimeMinutes: film.runtime ?? null,
    releaseDate: film.release_date || null,
    voteAverage: typeof film.vote_average === 'number' ? film.vote_average : null,
    voteCount: film.vote_count ?? null,
  };
}

function cachedLookup(title: string, apiKey: string, fetcher: typeof fetch): Promise<TmdbMovieInfo | null> {
  const key = normalizeTitle(title);
  const hit = cache.get(key);
  if (hit && hit.expiresAt > Date.now()) return Promise.resolve(hit.value);
  const pending = inFlight.get(key);
  if (pending) return pending;

  const request = lookup(title, apiKey, fetcher)
    .catch(() => null)
    .then((value) => {
      cache.set(key, { value, expiresAt: Date.now() + CACHE_TTL_MS });
      inFlight.delete(key);
      return value;
    });
  inFlight.set(key, request);
  return request;
}

function mergeMovie(movie: Movie, info: TmdbMovieInfo): Movie {
  return {
    ...movie,
    ...(info.posterUrl ? { posterUrl: info.posterUrl } : {}),
    ...(info.synopsis && !movie.synopsis ? { synopsis: info.synopsis } : {}),
    ...(info.genres.length && !movie.genres.length ? { genres: info.genres } : {}),
    ...(info.runtimeMinutes ? { runtimeMinutes: info.runtimeMinutes } : {}),
    ...(info.releaseDate ? { releaseDate: info.releaseDate } : {}),
    // TMDB only fills a missing score: the IMDb rating resolved earlier is the
    // one the site displays, and TMDB's own few-vote score must not replace it.
    ...(typeof info.voteAverage === 'number' && !(typeof movie.voteAverage === 'number' && movie.voteAverage > 0)
      ? {
          voteAverage: info.voteAverage,
          ratingSource: 'tmdb' as const,
          ...(typeof info.voteCount === 'number' ? { voteCount: info.voteCount } : {}),
        }
      : {}),
  };
}

/**
 * Fills in TMDB artwork/metadata for movies that lack a poster. Without a key
 * (or when TMDB is unreachable) the input is returned unchanged.
 */
export async function enrichMoviesWithTmdb(
  movies: Movie[],
  apiKey: string,
  fetcher: typeof fetch = fetch,
): Promise<Movie[]> {
  if (!apiKey || !movies.length) return movies;

  const targets = movies.filter((movie) => !movie.posterUrl);
  if (!targets.length) return movies;

  const info = new Map<string, TmdbMovieInfo | null>();
  for (let index = 0; index < targets.length; index += LOOKUP_CONCURRENCY) {
    const chunk = targets.slice(index, index + LOOKUP_CONCURRENCY);
    const settled = await Promise.all(chunk.map(async (movie) => [movie.id, await cachedLookup(movie.title, apiKey, fetcher)] as const));
    for (const [id, value] of settled) info.set(id, value);
  }

  return movies.map((movie) => {
    const found = info.get(movie.id);
    return found ? mergeMovie(movie, found) : movie;
  });
}

export async function fetchTmdbTrailerUrl(
  title: string,
  apiKey: string,
  fetcher: typeof fetch = fetch,
): Promise<string | null> {
  if (!apiKey || !normalizeTitle(title)) return null;
  return (await cachedLookup(title, apiKey, fetcher))?.trailerUrl ?? null;
}
