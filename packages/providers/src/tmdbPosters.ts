import type { Movie } from '@showscout/shared';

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

async function lookup(title: string, apiKey: string, fetcher: typeof fetch): Promise<TmdbMovieInfo | null> {
  const wanted = normalizeTitle(title);
  if (!wanted) return null;

  const search = await tmdbGet(
    `/search/movie?query=${encodeURIComponent(title)}&language=en-IN&include_adult=false`,
    apiKey,
    fetcher,
  );
  const results = (search.results ?? []) as Array<Record<string, any>>;
  const matches = results.filter(
    (row) => normalizeTitle(row.title) === wanted || normalizeTitle(row.original_title) === wanted,
  );
  if (!matches.length) return null;

  const best = matches.sort((left, right) => (right.popularity ?? 0) - (left.popularity ?? 0))[0];
  const film = await tmdbGet(`/movie/${best.id}?language=en-IN`, apiKey, fetcher);

  return {
    tmdbId: best.id,
    posterUrl: best.poster_path ? `${TMDB_POSTER_BASE}${best.poster_path}` : null,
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
    ...(typeof info.voteAverage === 'number' ? { voteAverage: info.voteAverage } : {}),
    ...(typeof info.voteCount === 'number' ? { voteCount: info.voteCount } : {}),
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
