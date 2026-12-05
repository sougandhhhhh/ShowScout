import type { Movie } from '@showscout/shared';
import { imdbIdForTitle } from './imdbIds';
import { candidateTitles, normalizeTitle } from './tmdbPosters';

/**
 * Orca MCP provider for movie posters, ratings (IMDb / TMDB), and metadata.
 * Uses the Streamable HTTP MCP endpoint at https://orca-mcp.mmdju.workers.dev/mcp
 * via `movies_search` and `movies_details`.
 */

const DEFAULT_ORCA_MCP_URL = 'https://orca-mcp.mmdju.workers.dev/mcp';
// Cinemeta mirrors IMDb ratings; used when Orca has no record for a title (brand
// new releases often are not in TMDB yet, which Orca is built on).
// cinemeta-live is where v3-cinemeta redirects every request, so talk to it
// directly and skip a redirect round trip per lookup.
const CINEMETA_BASE = 'https://cinemeta-live.strem.io';
const CACHE_TTL_MS = 24 * 3_600_000;
const MISS_TTL_MS = 10 * 60_000;
const LOOKUP_CONCURRENCY = 10;

export type OrcaCastMember = {
  name: string;
  character?: string;
};

export type OrcaMovieInfo = {
  tmdbId: number;
  posterUrl: string | null;
  rating: number | null;
  ratingSource: 'imdb' | 'tmdb';
  voteCount: number | null;
  synopsis: string;
  genres: string[];
  runtimeMinutes: number | null;
  releaseYear: number | null;
  backdropUrl?: string | null;
  tagline?: string | null;
  director?: string | null;
  cast?: OrcaCastMember[];
  trailerUrl?: string | null;
  rottenTomatoes?: number | string | null;
  metacritic?: number | string | null;
  awards?: string | null;
  imdbId?: string | null;
  tmdbRating?: number | null;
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
    signal: AbortSignal.timeout(5000),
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
  tagline?: string | null;
  genres?: string[];
  rating?: number | null;
  votes?: number | null;
  imdb_id?: string | null;
  imdb_rating?: number | null;
  imdb_votes?: number | null;
  rotten_tomatoes?: number | string | null;
  metacritic?: number | string | null;
  awards?: string | null;
  director?: string | null;
  cast?: Array<{ name?: string; character?: string }>;
  trailer?: string | null;
  backdrop?: string | null;
  poster?: string | null;
  runtime_min?: number | null;
};

async function fetchImdbFallbackRating(imdbId: string | null | undefined, fetcher: typeof fetch): Promise<number | null> {
  if (!imdbId || !/^tt\d+$/i.test(imdbId)) return null;
  return cinemetaRating(await fetchCinemetaMeta(imdbId, fetcher));
}

/** Current IMDb score for a known IMDb id, or null while the mirror lacks it. */
export async function fetchImdbRatingById(imdbId: string, fetcher: typeof fetch = fetch): Promise<number | null> {
  return fetchImdbFallbackRating(imdbId, fetcher);
}

type CinemetaMeta = { id?: string; name?: string; releaseInfo?: string; imdbRating?: string | number };

function cinemetaYear(meta: CinemetaMeta): number | null {
  const parsed = Number.parseInt(String(meta.releaseInfo ?? '').slice(0, 4), 10);
  return Number.isFinite(parsed) ? parsed : null;
}

function cinemetaRating(meta: CinemetaMeta | null | undefined): number | null {
  const parsed = Number.parseFloat(String(meta?.imdbRating ?? ''));
  return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
}

async function fetchCinemetaMeta(imdbId: string, fetcher: typeof fetch, attempts = 4): Promise<CinemetaMeta | null> {
  let last: CinemetaMeta | null = null;
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    try {
      // Cinemeta sits behind an edge cache that can serve a film's record
      // without its rating; a unique query string forces a fresh copy.
      const res = await fetcher(`${CINEMETA_BASE}/meta/movie/${encodeURIComponent(imdbId)}.json?t=${Date.now()}`, {
        signal: AbortSignal.timeout(5000),
        cache: 'no-store',
      });
      if (res.ok) {
        const data = (await res.json()) as { meta?: CinemetaMeta };
        if (data?.meta) {
          last = data.meta;
          // The first reply for a film comes from a cold replica that leaves
          // imdbRating out; repeat until a warmed replica answers.
          if (cinemetaRating(data.meta)) return data.meta;
        }
      }
    } catch {
      // Retry: Cinemeta occasionally fails or rate-limits bursts.
    }
    if (attempt < attempts - 1) await new Promise((resolve) => setTimeout(resolve, 400));
  }
  return last;
}

/**
 * IMDb rating for a title Orca does not know, straight from Cinemeta's IMDb
 * mirror. Only an exact normalised title match is accepted, so another film's
 * score is never borrowed.
 */
function cinemetaYearAcceptable(year: number | null, targetYear: number | null, currentYear: number): boolean {
  if (!year) return false;
  if (targetYear) return Math.abs(year - targetYear) <= 2;
  // No known release year: only a current release may supply a score, so a
  // same-named film from an earlier year cannot lend its rating to this week's
  // listing ("Mayan" 2024 must never score "Mayan: Beyond the Shadows" 2026).
  return year >= currentYear - 1;
}

async function searchCinemeta(
  title: string,
  fetcher: typeof fetch,
  targetYear: number | null = null,
  exactOnly = false,
): Promise<{ rating: number; year: number | null } | null> {
  const queries = exactOnly ? [title] : candidateTitles(title);
  const wanted = queries.map((query) => normalizeTitle(query));
  const currentYear = new Date().getUTCFullYear();
  for (const query of queries) {
    try {
      // Cinemeta's search occasionally answers 200 with no metas, so retry it
      // before giving up on the title.
      let metas: CinemetaMeta[] = [];
      for (let attempt = 0; attempt < 3 && !metas.length; attempt += 1) {
        const res = await fetcher(`${CINEMETA_BASE}/catalog/movie/top/search=${encodeURIComponent(query)}.json?t=${Date.now()}`, {
          signal: AbortSignal.timeout(5000),
          cache: 'no-store',
        });
        if (res.ok) {
          metas = ((await res.json()) as { metas?: CinemetaMeta[] })?.metas ?? [];
        }
        if (!metas.length) await new Promise((resolve) => setTimeout(resolve, 500 * (attempt + 1)));
      }
      if (!metas.length) continue;
      const exact = metas
        .filter(
          (meta) =>
            wanted.includes(normalizeTitle(meta.name)) &&
            cinemetaYearAcceptable(cinemetaYear(meta), targetYear, currentYear),
        )
        // Newest first: a 2026 release must win over an older film that happens
        // to share the title ("Hail Mary" 2026 vs 2023).
        .sort((left, right) => (cinemetaYear(right) ?? 0) - (cinemetaYear(left) ?? 0));
      for (const meta of exact) {
        const rating = cinemetaRating(meta);
        if (rating) return { rating, year: cinemetaYear(meta) };
      }
      for (const meta of exact) {
        if (!meta.id || !/^tt\d+$/i.test(meta.id)) continue;
        const detail = await fetchCinemetaMeta(meta.id, fetcher);
        const rating = cinemetaRating(detail);
        if (rating && cinemetaYearAcceptable(cinemetaYear(detail ?? meta), targetYear, currentYear)) {
          return { rating, year: cinemetaYear(detail ?? meta) };
        }
      }
    } catch {
      // Try the next candidate title.
    }
  }
  return null;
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

function releaseYearOf(movie: Movie): number | null {
  const parsed = Number.parseInt(String(movie.releaseDate ?? '').slice(0, 4), 10);
  return Number.isFinite(parsed) && parsed > 1900 ? parsed : null;
}

async function lookupOrca(
  title: string,
  fetcher: typeof fetch,
  targetYear: number | null = null,
  exactOnly = false,
): Promise<OrcaMovieInfo | null> {
  const candidates = exactOnly ? [title] : candidateTitles(title);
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

  if (!matched.length) {
    // A pinned IMDb id is authoritative even when the title search misses.
    const pinnedMeta = imdbIdForTitle(title) ? await fetchCinemetaMeta(imdbIdForTitle(title) as string, fetcher) : null;
    const pinnedRating = cinemetaRating(pinnedMeta);
    if (pinnedRating) {
      return {
        tmdbId: 0,
        posterUrl: null,
        rating: pinnedRating,
        ratingSource: 'imdb',
        voteCount: null,
        synopsis: '',
        genres: [],
        runtimeMinutes: null,
        releaseYear: cinemetaYear(pinnedMeta as CinemetaMeta),
      };
    }
    const cinemeta = await searchCinemeta(title, fetcher, targetYear, exactOnly);
    if (!cinemeta) return null;
    return {
      tmdbId: 0,
      posterUrl: null,
      rating: cinemeta.rating,
      ratingSource: 'imdb',
      voteCount: null,
      synopsis: '',
      genres: [],
      runtimeMinutes: null,
      releaseYear: cinemeta.year,
    };
  }
  const best = matched.sort(
    (left, right) => scoreOrcaItem(right, matchedWanted, currentYear) - scoreOrcaItem(left, matchedWanted, currentYear),
  )[0];

  const details = await callOrcaTool<OrcaDetails>(
    'movies_details',
    { id: best.id, media: 'movie', language: 'en-IN' },
    fetcher,
  ).catch(() => null);

  // A search hit can come from an alias ("Mayan" for "Mayan: Beyond the
  // Shadows", "Aakasamlo Oka Tara" for "AOT"), and the alias may name an
  // older, different film. Only a current release may supply the score, so a
  // decades-old film never lends its rating to this week's listing.
  const bestYear = typeof best.year === 'number' ? best.year : null;
  const recentMatch = bestYear !== null && bestYear >= currentYear - 1;
  const orcaImdbRating = typeof details?.imdb_rating === 'number' && details.imdb_rating > 0 ? details.imdb_rating : null;
  // A pinned IMDb id comes first: Orca matches on TMDB titles, and an alias can
  // land on a different film of the same name, whose IMDb score is not ours.
  // Orca otherwise fills imdb_rating only for films it has joined to IMDb, and
  // its IMDb-sourced id may not have a score yet, so search Cinemeta directly
  // before falling back to the TMDB estimate.
  const imdbRating =
    (await fetchImdbFallbackRating(imdbIdForTitle(title), fetcher)) ??
    orcaImdbRating ??
    (await fetchImdbFallbackRating(details?.imdb_id, fetcher)) ??
    (await searchCinemeta(title, fetcher, targetYear, exactOnly))?.rating ??
    null;
  const tmdbRating =
    typeof details?.rating === 'number' && details.rating > 0
      ? details.rating
      : typeof best.rating === 'number' && best.rating > 0
        ? best.rating
        : null;

  const cast = Array.isArray(details?.cast)
    ? details.cast
        .filter((member): member is { name: string; character?: string } => Boolean(member?.name))
        .slice(0, 12)
        .map((member) => ({ name: member.name, ...(member.character ? { character: member.character } : {}) }))
    : [];

  return {
    tmdbId: best.id,
    posterUrl: details?.poster ?? best.poster ?? null,
    // An IMDb score stands on its own (its film was verified by id), while a
    // TMDB estimate is only trusted for a current release.
    rating: imdbRating ?? (recentMatch ? tmdbRating : null),
    ratingSource: imdbRating ? 'imdb' : 'tmdb',
    voteCount: details?.imdb_votes ?? details?.votes ?? best.votes ?? null,
    synopsis: details?.overview || best.overview || '',
    genres: details?.genres ?? [],
    runtimeMinutes: details?.runtime_min ?? null,
    releaseYear: details?.year ?? best.year ?? null,
    backdropUrl: details?.backdrop ?? null,
    tagline: details?.tagline ?? null,
    director: details?.director ?? null,
    cast,
    trailerUrl: details?.trailer ?? null,
    rottenTomatoes: details?.rotten_tomatoes ?? null,
    metacritic: details?.metacritic ?? null,
    awards: details?.awards ?? null,
    imdbId: details?.imdb_id ?? imdbIdForTitle(title) ?? null,
    tmdbRating: recentMatch ? tmdbRating : null,
  };
}

function cachedOrcaLookup(
  title: string,
  fetcher: typeof fetch,
  targetYear: number | null = null,
): Promise<OrcaMovieInfo | null> {
  const key = `${normalizeTitle(title)}|${targetYear ?? ''}`;
  const hit = orcaCache.get(key);
  if (hit && hit.expiresAt > Date.now()) return Promise.resolve(hit.value);
  const pending = orcaInFlight.get(key);
  if (pending) return pending;

  const request = lookupOrca(title, fetcher, targetYear)
    .catch(() => null)
    .then((value) => {
      // A miss is often a timed-out upstream rather than "no such film", so it
      // is retried soon instead of being remembered for a day.
      const ttl = value?.rating ? CACHE_TTL_MS : MISS_TTL_MS;
      orcaCache.set(key, { value, expiresAt: Date.now() + ttl });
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
    // An IMDb score always wins; TMDB's estimate only fills a gap, so it cannot
    // undo a rating already resolved from IMDb (baked into the snapshot).
    ...(typeof info.rating === 'number' &&
    info.rating > 0 &&
    (info.ratingSource === 'imdb' || !(typeof movie.voteAverage === 'number' && movie.voteAverage > 0))
      ? {
          voteAverage: info.rating,
          ratingSource: info.ratingSource,
          ...(typeof info.voteCount === 'number' && info.voteCount > 0 ? { voteCount: info.voteCount } : {}),
        }
      : {}),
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
  concurrency = LOOKUP_CONCURRENCY,
): Promise<Movie[]> {
  if (!movies.length) return movies;
  if (fetcher === fetch && typeof process !== 'undefined' && process.env.VITEST) return movies;
  // Every film is looked up: the snapshot's score comes from TMDB, and IMDb is
  // the preferred display value, so a film that already has a rating still
  // needs its IMDb score checked.
  const targets = movies;

  const info = new Map<string, OrcaMovieInfo | null>();
  for (let index = 0; index < targets.length; index += concurrency) {
    const chunk = targets.slice(index, index + concurrency);
    const settled = await Promise.all(
      chunk.map(async (movie) => [movie.id, await cachedOrcaLookup(movie.title, fetcher, releaseYearOf(movie))] as const),
    );
    for (const [id, value] of settled) info.set(id, value);
  }

  return movies.map((movie) => {
    const found = info.get(movie.id);
    return found ? mergeOrcaMovie(movie, found) : movie;
  });
}

/**
 * Fetches rich film metadata (backdrop, tagline, director, cast, trailer,
 * ratings) for a single movie detail view. Skips network during Vitest runs.
 */
export async function fetchOrcaMovieDetails(
  title: string,
  targetYear: number | null = null,
  fetcher: typeof fetch = fetch,
): Promise<OrcaMovieInfo | null> {
  if (!title.trim()) return null;
  if (fetcher === fetch && typeof process !== 'undefined' && process.env.VITEST) return null;
  return cachedOrcaLookup(title, fetcher, targetYear).catch(() => null);
}

