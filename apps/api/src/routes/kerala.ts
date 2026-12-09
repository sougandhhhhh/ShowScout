import { Hono } from 'hono';
import type { Movie } from '../../../../packages/shared/src/index';
import type { Env } from '../../../../packages/db/types';
import { enrichMoviesWithTmdb, resolveTmdbKey } from '../../../../packages/providers/src/tmdbPosters';
import {
  getKeralaDistrictDetail,
  getKeralaDistricts,
  getKeralaHealth,
  getKeralaMovieDetail,
  getKeralaMovies,
  getKeralaShowtimes,
  getKeralaTheatreDetail,
  getKeralaTheatres,
  normalizeDistrictSlug,
} from '../keralaData';

const keralaRoute = new Hono<{ Bindings: Env }>();

async function enrichMoviePosters<T extends {
  id: string | number;
  title: string;
  slug: string;
  synopsis?: string | null;
  languages?: string[];
  language?: string;
  genres?: string[];
  posterUrl?: string | null;
  releaseYear?: number | null;
  releaseDate?: string | null;
  activeShowtimesCount?: number;
  status?: string;
  dataQuality?: string;
  source?: string;
  lastUpdatedAt?: string | null;
}>(c: { env: Env }, movies: T[], lastUpdatedAt?: string): Promise<T[]> {
  const apiKey = resolveTmdbKey(c.env as unknown as Record<string, unknown>);
  if (!apiKey || !movies.length) return movies;

  const enriched = await enrichMoviesWithTmdb(
    movies.map((movie): Movie => ({
      id: String(movie.id),
      title: movie.title,
      slug: movie.slug,
      synopsis: movie.synopsis ?? '',
      languages: movie.languages?.length ? movie.languages : [movie.language].filter((value): value is string => Boolean(value)),
      genres: movie.genres ?? [],
      ...(movie.posterUrl ? { posterUrl: movie.posterUrl } : {}),
      ...(movie.releaseDate ? { releaseDate: movie.releaseDate } : {}),
      ...(movie.releaseYear ? { releaseYear: movie.releaseYear } : {}),
      status: movie.status === 'upcoming' ? 'upcoming' : Number(movie.activeShowtimesCount) > 0 ? 'now_showing' : 'upcoming',
      dataQuality: 'live',
      source: movie.source ?? 'kerala-live',
      lastUpdatedAt: movie.lastUpdatedAt ?? lastUpdatedAt ?? new Date().toISOString(),
    })),
    apiKey,
  );
  const posterById = new Map(enriched.map((movie) => [movie.id, movie.posterUrl]));
  return movies.map((movie) => ({
    ...movie,
    posterUrl: movie.posterUrl || posterById.get(String(movie.id)) || null,
  }));
}

function parsePositiveInt(value: string | undefined, fallback: number): number {
  if (!value) return fallback;
  const parsed = Number.parseInt(value, 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

function validateDateParam(dateParam: string | undefined): string | null {
  if (!dateParam) return null;
  if (/^(today|tomorrow|all|\d{4}-\d{2}-\d{2})$/i.test(dateParam.trim())) {
    return null;
  }
  return 'Invalid date parameter. Use today, tomorrow, all, or YYYY-MM-DD.';
}

function parseShowtimeQuery(c: any, overrides: { district?: string; date?: string } = {}) {
  const dateParam = overrides.date ?? c.req.query('date');
  const dateErr = validateDateParam(dateParam);
  if (dateErr) return { error: dateErr };

  const includeExpiredRaw = c.req.query('includeExpired');
  return {
    query: {
      district: overrides.district ?? c.req.query('district'),
      city: c.req.query('city'),
      theatre: c.req.query('theatre'),
      movie: c.req.query('movie'),
      date: dateParam,
      platform: c.req.query('platform'),
      language: c.req.query('language'),
      format: c.req.query('format'),
      q: c.req.query('q'),
      sort: c.req.query('sort') ?? 'earliest',
      page: parsePositiveInt(c.req.query('page'), 1),
      limit: parsePositiveInt(c.req.query('limit'), 50),
      includeExpired: includeExpiredRaw === 'true' || includeExpiredRaw === '1',
    },
  };
}

keralaRoute.use('*', async (c, next) => {
  await next();
  c.header('Cache-Control', 'public, max-age=30, stale-while-revalidate=30');
});

keralaRoute.get('/health', async (c) => {
  const health = await getKeralaHealth();
  return c.json(health);
});

keralaRoute.get('/districts', async (c) => {
  const result = await getKeralaDistricts();
  return c.json(result);
});

keralaRoute.get('/districts/:district', async (c) => {
  const district = c.req.param('district');
  const parsed = parseShowtimeQuery(c, { district });
  if ('error' in parsed) {
    return c.json({ error: { code: 'VALIDATION_ERROR', message: parsed.error } }, 400);
  }
  const result = await getKeralaDistrictDetail(district, parsed.query);
  if (!result) {
    return c.json({ error: { code: 'NOT_FOUND', message: `Unknown Kerala district: ${district}` } }, 404);
  }
  result.data.movies = await enrichMoviePosters(c, result.data.movies, result.meta?.lastUpdatedAt);
  return c.json(result);
});

keralaRoute.get('/districts/:district/theatres', async (c) => {
  const district = c.req.param('district');
  const slug = normalizeDistrictSlug(district);
  const districts = await getKeralaDistricts();
  if (!districts.data.some((d) => d.slug === slug)) {
    return c.json({ error: { code: 'NOT_FOUND', message: `Unknown Kerala district: ${district}` } }, 404);
  }
  const result = await getKeralaTheatres({
    district: slug ?? district,
    city: c.req.query('city'),
    platform: c.req.query('platform'),
    format: c.req.query('format'),
    q: c.req.query('q'),
    page: parsePositiveInt(c.req.query('page'), 1),
    limit: parsePositiveInt(c.req.query('limit'), 50),
    includeExpired: c.req.query('includeExpired') === 'true',
  });
  return c.json(result);
});

keralaRoute.get('/districts/:district/movies', async (c) => {
  const district = c.req.param('district');
  const slug = normalizeDistrictSlug(district);
  const districts = await getKeralaDistricts();
  if (!districts.data.some((d) => d.slug === slug)) {
    return c.json({ error: { code: 'NOT_FOUND', message: `Unknown Kerala district: ${district}` } }, 404);
  }
  const result = await getKeralaMovies({
    district: slug ?? district,
    language: c.req.query('language'),
    format: c.req.query('format'),
    platform: c.req.query('platform'),
    q: c.req.query('q'),
    page: parsePositiveInt(c.req.query('page'), 1),
    limit: parsePositiveInt(c.req.query('limit'), 50),
    includeExpired: c.req.query('includeExpired') === 'true',
  });
  result.data = await enrichMoviePosters(c, result.data, result.meta.lastUpdatedAt);
  return c.json(result);
});

keralaRoute.get('/districts/:district/showtimes', async (c) => {
  const district = c.req.param('district');
  const slug = normalizeDistrictSlug(district);
  const districts = await getKeralaDistricts();
  if (!districts.data.some((d) => d.slug === slug)) {
    return c.json({ error: { code: 'NOT_FOUND', message: `Unknown Kerala district: ${district}` } }, 404);
  }
  const parsed = parseShowtimeQuery(c, { district: slug ?? district });
  if ('error' in parsed) {
    return c.json({ error: { code: 'VALIDATION_ERROR', message: parsed.error } }, 400);
  }
  const result = await getKeralaShowtimes(parsed.query);
  return c.json(result);
});

keralaRoute.get('/movies', async (c) => {
  const result = await getKeralaMovies({
    district: c.req.query('district'),
    language: c.req.query('language'),
    format: c.req.query('format'),
    platform: c.req.query('platform'),
    q: c.req.query('q'),
    page: parsePositiveInt(c.req.query('page'), 1),
    limit: parsePositiveInt(c.req.query('limit'), 50),
    includeExpired: c.req.query('includeExpired') === 'true',
  });
  result.data = await enrichMoviePosters(c, result.data, result.meta.lastUpdatedAt);
  return c.json(result);
});

keralaRoute.get('/movies/:movieId', async (c) => {
  const movieId = c.req.param('movieId');
  const parsed = parseShowtimeQuery(c);
  if ('error' in parsed) {
    return c.json({ error: { code: 'VALIDATION_ERROR', message: parsed.error } }, 400);
  }
  const result = await getKeralaMovieDetail(movieId, parsed.query);
  if (!result) {
    return c.json({ error: { code: 'NOT_FOUND', message: `Movie not found: ${movieId}` } }, 404);
  }
  result.data = await enrichMoviePosters(c, [result.data], result.meta?.lastUpdatedAt)
    .then(([movie]) => movie);
  return c.json(result);
});

keralaRoute.get('/theatres', async (c) => {
  const result = await getKeralaTheatres({
    district: c.req.query('district'),
    city: c.req.query('city'),
    platform: c.req.query('platform'),
    format: c.req.query('format'),
    q: c.req.query('q'),
    page: parsePositiveInt(c.req.query('page'), 1),
    limit: parsePositiveInt(c.req.query('limit'), 50),
    includeExpired: c.req.query('includeExpired') === 'true',
  });
  return c.json(result);
});

keralaRoute.get('/theatres/:theatreId', async (c) => {
  const theatreId = c.req.param('theatreId');
  const parsed = parseShowtimeQuery(c);
  if ('error' in parsed) {
    return c.json({ error: { code: 'VALIDATION_ERROR', message: parsed.error } }, 400);
  }
  const result = await getKeralaTheatreDetail(theatreId, parsed.query);
  if (!result) {
    return c.json({ error: { code: 'NOT_FOUND', message: `Theatre not found: ${theatreId}` } }, 404);
  }
  return c.json(result);
});

keralaRoute.get('/showtimes/today', async (c) => {
  const parsed = parseShowtimeQuery(c, { date: 'today' });
  if ('error' in parsed) {
    return c.json({ error: { code: 'VALIDATION_ERROR', message: parsed.error } }, 400);
  }
  const result = await getKeralaShowtimes(parsed.query);
  return c.json(result);
});

keralaRoute.get('/showtimes/tomorrow', async (c) => {
  const parsed = parseShowtimeQuery(c, { date: 'tomorrow' });
  if ('error' in parsed) {
    return c.json({ error: { code: 'VALIDATION_ERROR', message: parsed.error } }, 400);
  }
  const result = await getKeralaShowtimes(parsed.query);
  return c.json(result);
});

keralaRoute.get('/showtimes', async (c) => {
  const parsed = parseShowtimeQuery(c);
  if ('error' in parsed) {
    return c.json({ error: { code: 'VALIDATION_ERROR', message: parsed.error } }, 400);
  }
  const result = await getKeralaShowtimes(parsed.query);
  return c.json(result);
});

export default keralaRoute;
