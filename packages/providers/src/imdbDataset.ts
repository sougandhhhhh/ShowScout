import type { Movie } from '@showscout/shared';
import { candidateTitles, normalizeTitle } from './tmdbPosters';

/**
 * IMDb ratings from a self-hosted mcp-imdb instance
 * (https://github.com/openplayx/mcp-imdb), which serves IMDb's official
 * non-commercial datasets over HTTP.
 *
 * Only an exact normalised title match is accepted, so a film never borrows
 * another title's score. When the service is not configured nothing is
 * fetched and the existing ratings stay as they are.
 *
 * Configure `IMDB_MCP_URL` (instance base URL) and, when the instance uses
 * `API_TOKENS`, `IMDB_MCP_TOKEN`.
 */

export type ImdbDatasetConfig = { baseUrl: string; token: string };

export type ImdbTitleInfo = {
  imdbId: string;
  rating: number | null;
  votes: number | null;
  runtimeMinutes: number | null;
  genres: string[];
  releaseYear: number | null;
};

const CACHE_TTL_MS = 24 * 3_600_000;
const LOOKUP_CONCURRENCY = 5;
const REQUEST_TIMEOUT_MS = 2_500;

type CacheEntry = { value: ImdbTitleInfo | null; expiresAt: number };
const cache = new Map<string, CacheEntry>();
const inFlight = new Map<string, Promise<ImdbTitleInfo | null>>();

/** IMDb dataset config from Worker bindings, falling back to the Node environment. */
export function resolveImdbDatasetConfig(env?: Record<string, unknown>): ImdbDatasetConfig | null {
  const read = (key: 'IMDB_MCP_URL' | 'IMDB_MCP_TOKEN') => {
    const bound = env && typeof env[key] === 'string' ? String(env[key]).trim() : '';
    if (bound) return bound;
    return typeof process !== 'undefined' ? (process.env[key] ?? '').trim() : '';
  };
  const baseUrl = read('IMDB_MCP_URL').replace(/\/+$/, '');
  if (!baseUrl) return null;
  return { baseUrl, token: read('IMDB_MCP_TOKEN').replace(/^Bearer\s+/i, '') };
}

type ImdbRating = { value?: number | null; votes?: number | null } | null;

type ImdbSearchItem = {
  id?: string;
  type?: string;
  title?: string;
  original_title?: string;
  year?: number | null;
  runtime_minutes?: number | null;
  genres?: string[];
  rating?: ImdbRating;
};

async function imdbGet<T>(pathname: string, config: ImdbDatasetConfig, fetcher: typeof fetch): Promise<T | null> {
  try {
    const response = await fetcher(`${config.baseUrl}${pathname}`, {
      headers: {
        accept: 'application/json',
        ...(config.token ? { authorization: `Bearer ${config.token}` } : {}),
      },
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
    if (!response.ok) return null;
    return (await response.json()) as T;
  } catch {
    return null;
  }
}

function positive(value: unknown): number | null {
  const parsed = typeof value === 'number' ? value : Number.parseFloat(String(value ?? ''));
  return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
}

function toInfo(item: ImdbSearchItem): ImdbTitleInfo | null {
  const imdbId = typeof item.id === 'string' && /^tt\d+$/i.test(item.id) ? item.id.toLowerCase() : null;
  if (!imdbId) return null;
  return {
    imdbId,
    rating: positive(item.rating?.value),
    votes: positive(item.rating?.votes),
    runtimeMinutes: positive(item.runtime_minutes),
    genres: Array.isArray(item.genres) ? item.genres.filter((genre) => typeof genre === 'string') : [],
    releaseYear: typeof item.year === 'number' && item.year > 0 ? item.year : null,
  };
}

function scoreItem(item: ImdbSearchItem, wanted: Set<string>, targetYear: number | null): number {
  const names = [item.title, item.original_title].map((name) => normalizeTitle(name));
  if (!names.some((name) => wanted.has(name))) return -1;
  const year = typeof item.year === 'number' ? item.year : null;
  const exactTitle = wanted.has(normalizeTitle(item.title)) ? 400 : 0;
  let yearBonus = 0;
  if (targetYear && year) {
    const gap = Math.abs(year - targetYear);
    yearBonus = gap === 0 ? 600 : gap === 1 ? 300 : gap > 3 ? -300 : 0;
  }
  const recency = year && year >= new Date().getUTCFullYear() - 2 ? 120 : 0;
  return exactTitle + yearBonus + recency + Math.min(positive(item.rating?.votes) ?? 0, 5_000) * 0.01;
}

function releaseYearOf(movie: Movie): number | null {
  const parsed = Number.parseInt(String(movie.releaseDate ?? '').slice(0, 4), 10);
  return Number.isFinite(parsed) && parsed > 1900 ? parsed : null;
}

async function lookup(
  title: string,
  targetYear: number | null,
  config: ImdbDatasetConfig,
  fetcher: typeof fetch,
): Promise<ImdbTitleInfo | null> {
  const candidates = candidateTitles(title);
  if (!candidates.length) return null;
  // Aliases only widen the query; the film may still be listed under its own
  // title, so either form counts as a match (never a prefix of another title).
  const wanted = new Set([normalizeTitle(title), ...candidates.map((name) => normalizeTitle(name))].filter(Boolean));

  for (const queryTitle of candidates) {
    const search = await imdbGet<{ items?: ImdbSearchItem[] }>(
      `/api/v1/titles/search?q=${encodeURIComponent(queryTitle)}&type=movie&limit=10`,
      config,
      fetcher,
    );
    const items = Array.isArray(search?.items) ? search.items : [];
    const best = items
      .map((item) => ({ item, score: scoreItem(item, wanted, targetYear) }))
      .filter((entry) => entry.score >= 0)
      .sort((left, right) => right.score - left.score)[0]?.item;
    if (!best) continue;
    const info = toInfo(best);
    if (info) return info;
  }

  return null;
}

function cachedLookup(
  title: string,
  targetYear: number | null,
  config: ImdbDatasetConfig,
  fetcher: typeof fetch,
): Promise<ImdbTitleInfo | null> {
  const key = `${normalizeTitle(title)}|${targetYear ?? ''}`;
  const hit = cache.get(key);
  if (hit && hit.expiresAt > Date.now()) return Promise.resolve(hit.value);
  const pending = inFlight.get(key);
  if (pending) return pending;

  const request = lookup(title, targetYear, config, fetcher)
    .catch(() => null)
    .then((value) => {
      cache.set(key, { value, expiresAt: Date.now() + CACHE_TTL_MS });
      inFlight.delete(key);
      return value;
    });
  inFlight.set(key, request);
  return request;
}

function mergeImdbMovie(movie: Movie, info: ImdbTitleInfo): Movie {
  return {
    ...movie,
    ...(typeof info.rating === 'number' ? { voteAverage: info.rating } : {}),
    ...(typeof info.votes === 'number' ? { voteCount: info.votes } : {}),
    ...(info.runtimeMinutes && !movie.runtimeMinutes ? { runtimeMinutes: info.runtimeMinutes } : {}),
    ...(info.genres.length && !movie.genres?.length ? { genres: info.genres } : {}),
    ...(!movie.releaseDate && info.releaseYear ? { releaseDate: String(info.releaseYear) } : {}),
  };
}

/**
 * Applies IMDb ratings (and fills missing runtime/genres/year) from the mcp-imdb
 * dataset service. Call after the poster/metadata passes so IMDb wins on rating.
 * Failures are swallowed so callers keep their existing data.
 */
export async function enrichMoviesWithImdbDataset(
  movies: Movie[],
  fetcher: typeof fetch = fetch,
  config: ImdbDatasetConfig | null = resolveImdbDatasetConfig(),
): Promise<Movie[]> {
  if (!movies.length || !config) return movies;
  if (fetcher === fetch && typeof process !== 'undefined' && process.env.VITEST) return movies;

  const info = new Map<string, ImdbTitleInfo | null>();
  for (let index = 0; index < movies.length; index += LOOKUP_CONCURRENCY) {
    const chunk = movies.slice(index, index + LOOKUP_CONCURRENCY);
    const settled = await Promise.all(
      chunk.map(async (movie) => [movie.id, await cachedLookup(movie.title, releaseYearOf(movie), config, fetcher)] as const),
    );
    for (const [id, value] of settled) info.set(id, value);
  }

  return movies.map((movie) => {
    const found = info.get(movie.id);
    return found && found.rating !== null ? mergeImdbMovie(movie, found) : movie;
  });
}
