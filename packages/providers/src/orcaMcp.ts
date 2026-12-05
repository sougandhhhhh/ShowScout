import type { Movie } from '@showscout/shared';
import { candidateTitles, normalizeTitle } from './tmdbPosters';

/**
 * Orca MCP provider for movie posters, ratings (IMDb / TMDB), and metadata.
 * Uses the Streamable HTTP MCP endpoint at https://orca-mcp.mmdju.workers.dev/mcp
 * via `movies_search` and `movies_details`.
 */

const DEFAULT_ORCA_MCP_URL = 'https://orca-mcp.mmdju.workers.dev/mcp';
const CACHE_TTL_MS = 24 * 3_600_000;
const LOOKUP_CONCURRENCY = 5;

export type OrcaMovieInfo = {
  tmdbId: number;
  posterUrl: string | null;
  rating: number | null;
  voteCount: number | null;
  synopsis: string;
  genres: string[];
  runtimeMinutes: number | null;
  releaseYear: number | null;
};

type CacheEntry = { value: OrcaMovieInfo | null; expiresAt: number };
const orcaCache = new Map<string, CacheEntry>();
const orcaInFlight = new Map<string, Promise<OrcaMovieInfo | null>>();

function getOrcaUrl(): string {
  const configured = typeof process !== 'undefined' ? process.env.ORCA_MCP_URL?.trim() : '';
  return configured || DEFAULT_ORCA_MCP_URL;
}

function parseMcpToolText<T>(raw: string): T | null {
  const trimmed = raw.trim();
  const dataLines = trimmed
    .split(/\r?\n/)
    .filter((line) => line.startsWith('data:'))
    .map((line) => line.slice(5).trim())
    .filter(Boolean);
  const payloadStr = dataLines.length ? dataLines[dataLines.length - 1] : trimmed;
  const envelope = JSON.parse(payloadStr) as {
    result?: { content?: Array<{ type?: string; text?: string }>; isError?: boolean };
    error?: { message?: string };
  };
  if (envelope.error || envelope.result?.isError) return null;
  const text = envelope.result?.content?.find((item) => typeof item.text === 'string')?.text;
  if (!text) return null;
  return JSON.parse(text) as T;
}

async function callOrcaTool<T>(
  name: string,
  args: Record<string, unknown>,
  fetcher: typeof fetch,
): Promise<T | null> {
  const response = await fetcher(getOrcaUrl(), {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      accept: 'application/json, text/event-stream',
    },
    body: JSON.stringify({
      jsonrpc: '2.0',
      id: Date.now(),
      method: 'tools/call',
      params: { name, arguments: args },
    }),
    signal: AbortSignal.timeout(4000),
  });
  if (!response.ok) return null;
  const raw = await response.text();
  return parseMcpToolText<T>(raw);
}

type OrcaSearchItem = {
  id: number;
  title?: string;
  year?: number | null;
  rating?: number | null;
  votes?: number | null;
  overview?: string;
  poster?: string | null;
};

type OrcaDetails = {
  id: number;
  title?: string;
  year?: number | null;
  overview?: string;
  genres?: string[];
  rating?: number | null;
  votes?: number | null;
  imdb_id?: string | null;
  imdb_rating?: number | null;
  imdb_votes?: number | null;
  poster?: string | null;
  runtime_min?: number | null;
};

async function fetchImdbFallbackRating(imdbId: string | null | undefined, fetcher: typeof fetch): Promise<number | null> {
  if (!imdbId || !/^tt\d+$/i.test(imdbId)) return null;
  try {
    const res = await fetcher(`https://v3-cinemeta.strem.io/meta/movie/${encodeURIComponent(imdbId)}.json`, {
      signal: AbortSignal.timeout(2500),
    });
    if (!res.ok) return null;
    const data = (await res.json()) as { meta?: { imdbRating?: string | number } };
    const parsed = Number.parseFloat(String(data?.meta?.imdbRating ?? ''));
    return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
  } catch {
    return null;
  }
}

function scoreOrcaItem(item: OrcaSearchItem, wanted: string, currentYear: number): number {
  const norm = normalizeTitle(item.title);
  const exactBonus = norm === wanted ? 500 : norm.startsWith(`${wanted} `) ? 250 : 0;
  const year = typeof item.year === 'number' ? item.year : 0;
  const recencyBonus = year >= currentYear - 2 ? 1000 : year >= currentYear - 5 ? 300 : 0;
  const posterBonus = item.poster ? 200 : 0;
  const ratingBonus = typeof item.rating === 'number' && item.rating > 0 ? 50 : 0;
  return exactBonus + recencyBonus + posterBonus + ratingBonus + (Number(item.votes) || 0) * 0.01;
}

async function lookupOrca(title: string, fetcher: typeof fetch): Promise<OrcaMovieInfo | null> {
  const candidates = candidateTitles(title);
  if (!candidates.length) return null;
  const currentYear = new Date().getUTCFullYear();

  let matched: OrcaSearchItem[] = [];
  let matchedWanted = normalizeTitle(title);

  for (const queryTitle of candidates) {
    const wanted = normalizeTitle(queryTitle);
    const search = await callOrcaTool<{ items?: OrcaSearchItem[] }>(
      'movies_search',
      { query: queryTitle, type: 'movie', language: 'en-IN', limit: 10 },
      fetcher,
    ).catch(() => null);

    const items = search?.items ?? [];
    const eligible = items.filter((item) => {
      const norm = normalizeTitle(item.title);
      const titleMatch = norm === wanted || norm.startsWith(`${wanted} `);
      const yearOk = typeof item.year !== 'number' || item.year >= currentYear - 10;
      return titleMatch && yearOk;
    });

    if (eligible.length) {
      matched = eligible;
      matchedWanted = wanted;
      break;
    }
  }

  if (!matched.length) return null;
  const best = matched.sort(
    (left, right) => scoreOrcaItem(right, matchedWanted, currentYear) - scoreOrcaItem(left, matchedWanted, currentYear),
  )[0];

  const details = await callOrcaTool<OrcaDetails>(
    'movies_details',
    { id: best.id, media: 'movie', language: 'en-IN' },
    fetcher,
  ).catch(() => null);

  const orcaImdbRating = typeof details?.imdb_rating === 'number' && details.imdb_rating > 0 ? details.imdb_rating : null;
  const imdbRating = orcaImdbRating ?? (await fetchImdbFallbackRating(details?.imdb_id, fetcher));
  const tmdbRating =
    typeof details?.rating === 'number' && details.rating > 0
      ? details.rating
      : typeof best.rating === 'number' && best.rating > 0
        ? best.rating
        : null;

  return {
    tmdbId: best.id,
    posterUrl: details?.poster ?? best.poster ?? null,
    rating: imdbRating ?? tmdbRating,
    voteCount: details?.imdb_votes ?? details?.votes ?? best.votes ?? null,
    synopsis: details?.overview || best.overview || '',
    genres: details?.genres ?? [],
    runtimeMinutes: details?.runtime_min ?? null,
    releaseYear: details?.year ?? best.year ?? null,
  };
}

function cachedOrcaLookup(title: string, fetcher: typeof fetch): Promise<OrcaMovieInfo | null> {
  const key = normalizeTitle(title);
  const hit = orcaCache.get(key);
  if (hit && hit.expiresAt > Date.now()) return Promise.resolve(hit.value);
  const pending = orcaInFlight.get(key);
  if (pending) return pending;

  const request = lookupOrca(title, fetcher)
    .catch(() => null)
    .then((value) => {
      orcaCache.set(key, { value, expiresAt: Date.now() + CACHE_TTL_MS });
      orcaInFlight.delete(key);
      return value;
    });
  orcaInFlight.set(key, request);
  return request;
}

function mergeOrcaMovie(movie: Movie, info: OrcaMovieInfo): Movie {
  return {
    ...movie,
    ...(info.posterUrl && !movie.posterUrl ? { posterUrl: info.posterUrl } : {}),
    ...(info.synopsis && !movie.synopsis ? { synopsis: info.synopsis } : {}),
    ...(info.genres.length && !movie.genres.length ? { genres: info.genres } : {}),
    ...(info.runtimeMinutes && !movie.runtimeMinutes ? { runtimeMinutes: info.runtimeMinutes } : {}),
    ...(typeof info.rating === 'number' && info.rating > 0 ? { voteAverage: info.rating } : {}),
    ...(typeof info.voteCount === 'number' && info.voteCount > 0 ? { voteCount: info.voteCount } : {}),
    ...(!movie.releaseDate && info.releaseYear ? { releaseDate: String(info.releaseYear) } : {}),
  };
}

/**
 * Enriches movies with posters and ratings (preferring IMDb, falling back to TMDB)
 * via the Orca MCP server. Failures are swallowed so callers keep base data intact.
 */
export async function enrichMoviesWithOrca(
  movies: Movie[],
  fetcher: typeof fetch = fetch,
): Promise<Movie[]> {
  if (!movies.length) return movies;
  if (fetcher === fetch && typeof process !== 'undefined' && process.env.VITEST) return movies;
  const targets = movies.filter((movie) => !movie.posterUrl || !movie.voteAverage || movie.voteAverage <= 0);
  if (!targets.length) return movies;

  const info = new Map<string, OrcaMovieInfo | null>();
  for (let index = 0; index < targets.length; index += LOOKUP_CONCURRENCY) {
    const chunk = targets.slice(index, index + LOOKUP_CONCURRENCY);
    const settled = await Promise.all(
      chunk.map(async (movie) => [movie.id, await cachedOrcaLookup(movie.title, fetcher)] as const),
    );
    for (const [id, value] of settled) info.set(id, value);
  }

  return movies.map((movie) => {
    const found = info.get(movie.id);
    return found ? mergeOrcaMovie(movie, found) : movie;
  });
}
