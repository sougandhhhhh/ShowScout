import { Hono } from 'hono';
import { cors } from 'hono/cors';
import { bodyLimit } from 'hono/body-limit';
import { streamSSE } from 'hono/streaming';
import { AlertSchema, CompareQuerySchema, CommunityReportSchema, CsvImportSchema, OperatorFeedSchema, OperatorLoginSchema, OperatorSignupSchema, TheatreClaimSchema } from '../../../packages/shared/src/index';
import type { Region } from '../../../packages/shared/src/index';
import type { Env } from '../../../packages/db/types';
import ingestRoute from './routes/ingest';
import catalogRoute from './routes/catalog';
import {
  deriveMovieBookingStatus,
  getIstNow,
} from './keralaData';
import keralaRoute from './routes/kerala';
import locationsRoute from './routes/locations';
import { createDemoTheatres, createDistrictTheatres, dailyRankedDemoMovies, demoMovies, demoRegion } from '../../../packages/providers/src/demo';
import { fetchOsmCinemas, fetchTmdbCatalog } from '../../../packages/providers/src/index';
import {
  SNAPSHOT_ATTRIBUTION,
  SNAPSHOT_GENERATED_AT,
  hasDistrictSnapshot,
  snapshotAllTheatres,
  snapshotCoverage,
  snapshotDistrictPage,
  snapshotMovies,
  snapshotShowById,
  snapshotTheatreBySlug,
  snapshotTheatresForMovie,
  snapshotTheatresForRegion,
} from '../../../packages/providers/src/districtSnapshot';
import { enrichMoviesWithOrca, fetchOrcaMovieDetails } from '../../../packages/providers/src/orcaMcp';
import { enrichMoviesWithTmdb, fetchTmdbTrailerUrl, resolveTmdbKey } from '../../../packages/providers/src/tmdbPosters';
import { sortTheatres, valueScore } from '../../../packages/scoring/src/index';
import { defaultBmsMonitorService } from '../../../src/providers/bookmyshow-monitor/index';
import { getBmsDistrictBrowse, getPythonScraperHealth, getPythonScraperLogs, runPythonScraperCli } from './routes/bmsScraperBridge';

const app = new Hono<{ Bindings: Env }>().basePath('/api/v1');
app.route('/ingest', ingestRoute);
app.route('/catalog', catalogRoute);
app.route('/kerala', keralaRoute);
app.route('/locations', locationsRoute);
const configuredOrigins = (typeof process !== 'undefined' ? process.env.ALLOWED_ORIGINS : '')?.split(',').map((value: string) => value.trim()).filter(Boolean) ?? [];
app.use('*', cors({
  origin: (origin) => {
    if (!origin) return '*';
    if (configuredOrigins.length > 0) return configuredOrigins.includes(origin) ? origin : configuredOrigins[0];
    return origin;
  }
}));
app.use('*', bodyLimit({ maxSize: 2_000_000 }));
app.use('*', async (c, next) => { await next(); c.header('X-Content-Type-Options', 'nosniff'); c.header('Referrer-Policy', 'strict-origin-when-cross-origin'); c.header('Permissions-Policy', 'geolocation=(self), microphone=()'); });
const reports: Array<{ id: string; theatreId: string; note: string; observedAt: string; status: 'pending' | 'published' }> = [];
const alerts: Array<{ id: string; email: string; showId: string; kind: string; createdAt: string }> = [];
const claims: Array<{ id: string; theatreId: string; operatorName: string; email: string; status: 'pending' | 'verified' }> = [];
const operators: Array<{ id: string; email: string; passwordHash: string; theatreId: string; claimVerified: boolean }> = [];
const operatorShows = new Map<string, Array<{ id: string; movieId: string; theatreId: string; startsAt: string; format: string; soundSystem?: string; language: string; status: 'selling'; priceFromPaise: number; availableSeats: number | null; source: string; lastUpdatedAt: string; dataQuality: 'operator_reported' }>>();
const sessions = new Map<string, { operatorId: string; expiresAt: number }>();
const rateBuckets = new Map<string, { count: number; resetAt: number }>();
const tmdbApiKey = typeof process !== 'undefined' ? process.env.TMDB_API_KEY ?? '' : '';
const adminSecret = typeof process !== 'undefined' ? process.env.ADMIN_SECRET ?? '' : '';
const keralaRegions: Region[] = [
  ['Alappuzha', 9.4981, 76.3388], ['Ernakulam', 9.9816, 76.2999], ['Idukki', 9.9189, 77.1025], ['Kannur', 11.8745, 75.3704], ['Kasaragod', 12.4996, 74.9869], ['Kollam', 8.8932, 76.6141], ['Kottayam', 9.5916, 76.5222], ['Kozhikode', 11.2588, 75.7804], ['Malappuram', 11.051, 76.0711], ['Palakkad', 10.7867, 76.6548], ['Pathanamthitta', 9.2648, 76.787], ['Thiruvananthapuram', 8.5241, 76.9366], ['Thrissur', 10.5276, 76.2144], ['Wayanad', 11.6854, 76.132],
].map(([district, lat, lng]) => ({ id: `reg-${String(district).toLowerCase()}`, state: 'Kerala', district: String(district), city: String(district), slug: String(district).toLowerCase().replaceAll(' ', '-'), lat: Number(lat), lng: Number(lng), isActive: true }));
const theatreCache = new Map<string, { theatres: Awaited<ReturnType<typeof fetchOsmCinemas>>; expiresAt: number }>();
function regionFor(value: string | undefined) {
  const normalized = (value ?? 'Ernakulam').trim().toLowerCase().replaceAll(' ', '-');
  if (normalized === 'kochi') return keralaRegions.find((region) => region.slug === 'ernakulam') ?? demoRegion;
  return keralaRegions.find((region) => region.slug === normalized || region.district.toLowerCase() === (value ?? '').trim().toLowerCase()) ?? demoRegion;
}
async function directoryTheatres(region: Region) { const cached = theatreCache.get(region.slug); if (cached && cached.expiresAt > Date.now()) return cached.theatres; try { const theatres = await fetchOsmCinemas(region); theatreCache.set(region.slug, { theatres, expiresAt: Date.now() + 15 * 60_000 }); return theatres; } catch { return []; } }
const movieCache = new Map<string, { movies: typeof demoMovies; dataQuality: string; source: string; expiresAt: number }>();
async function catalogMovies() {
  const dayKey = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
  const cached = movieCache.get(dayKey);
  if (cached && cached.expiresAt > Date.now()) return cached;
  const fallback = dailyRankedDemoMovies();
  // Live District listings take precedence over generated demo rows; posters and
  // film metadata are filled in from TMDB.
  const liveMovies = snapshotMovies();
  if (liveMovies.length) {
    const withBudget = <T,>(promise: Promise<T>, fallbackValue: T, ms = 1500): Promise<T> =>
      Promise.race([promise, new Promise<T>((resolve) => setTimeout(() => resolve(fallbackValue), ms))]);
    const orcaLive = await withBudget(enrichMoviesWithOrca(liveMovies).catch(() => liveMovies), liveMovies);
    const enrichedAll = await withBudget(enrichMoviesWithTmdb(orcaLive, tmdbApiKey).catch(() => orcaLive), orcaLive);
    const enrichedLive = enrichedAll.map((m) => {
      const screening = snapshotTheatresForMovie(m.slug || m.id);
      const minShow = screening.dates?.[0] ?? null;
      const computedStatus = deriveMovieBookingStatus(m.releaseDate ?? null, minShow, screening.theatres?.length ?? 0, dayKey);
      return { ...m, status: computedStatus };
    });
    let upcomingMovies: typeof demoMovies = [];
    if (tmdbApiKey) {
      try {
        const liveSlugs = new Set(enrichedAll.map((m) => m.slug.toLowerCase()));
        const liveTitles = new Set(enrichedAll.map((m) => m.title.toLowerCase().trim()));
        const tmdbList = await fetchTmdbCatalog(demoRegion, tmdbApiKey);
        upcomingMovies = tmdbList
          .filter((m) => m.status === 'upcoming' && Boolean(m.posterUrl) && !liveSlugs.has(m.slug.toLowerCase()) && !liveTitles.has(m.title.toLowerCase().trim()))
          .slice(0, 10);
        upcomingMovies = (await enrichMoviesWithOrca(upcomingMovies)).filter((m) => Boolean(m.posterUrl));
      } catch {
        upcomingMovies = [];
      }
    }
    const movies = [...enrichedLive, ...upcomingMovies];
    const entry = { movies, dataQuality: 'live', source: 'district', expiresAt: Date.now() + 6 * 3_600_000 };
    movieCache.clear();
    movieCache.set(dayKey, entry);
    return entry;
  }
  if (!tmdbApiKey) return { movies: fallback, dataQuality: 'demo', source: 'demo' };
  try {
    const movies = await fetchTmdbCatalog(demoRegion, tmdbApiKey);
    const entry = {
      movies: movies.length ? movies : fallback,
      dataQuality: movies.length ? 'live' : 'demo',
      source: movies.length ? 'tmdb' : 'demo',
      expiresAt: Date.now() + 6 * 3_600_000,
    };
    movieCache.clear();
    movieCache.set(dayKey, entry);
    return entry;
  } catch {
    return { movies: fallback, dataQuality: 'demo', source: 'demo' };
  }
}
const requestId = () => crypto.randomUUID();
const base64 = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes));
const fromBase64 = (value: string) => Uint8Array.from(atob(value), (character) => character.charCodeAt(0));
const jsonError = (c: any, code: string, message: string, status: 400 | 401 | 403 | 404 | 409 | 413 | 429 | 500 | 503, details?: unknown) => c.json({ error: { code, message, ...(details ? { details } : {}), requestId: requestId() } }, status);
async function passwordHash(password: string) { const salt = crypto.getRandomValues(new Uint8Array(16)); const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveBits']); const bits = new Uint8Array(await crypto.subtle.deriveBits({ name: 'PBKDF2', salt, iterations: 120_000, hash: 'SHA-256' }, key, 256)); return `pbkdf2$120000$${base64(salt)}$${base64(bits)}`; }
async function passwordMatches(password: string, stored: string) {
  const [, iterations, saltValue, hashValue] = stored.split('$');
  if (!iterations || !saltValue || !hashValue) return false;
  const salt = fromBase64(saltValue);
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveBits']);
  const bits = new Uint8Array(await crypto.subtle.deriveBits({ name: 'PBKDF2', salt, iterations: Number(iterations), hash: 'SHA-256' }, key, 256));
  const expected = fromBase64(hashValue);
  if (bits.length !== expected.length) return false;
  let diff = 0;
  for (let i = 0; i < bits.length; i += 1) diff |= bits[i] ^ expected[i];
  return diff === 0;
}
function pruneExpired(now = Date.now()) {
  if (rateBuckets.size > 500) {
    for (const [k, v] of rateBuckets) if (v.resetAt < now) rateBuckets.delete(k);
  }
  if (sessions.size > 500) {
    for (const [k, v] of sessions) if (v.expiresAt < now) sessions.delete(k);
  }
}
function limited(c: any, key: string, max = 20) {
  const now = Date.now();
  pruneExpired(now);
  const address = c.req.header('x-real-ip') ?? c.req.header('cf-connecting-ip') ?? c.req.header('x-forwarded-for')?.split(',')[0]?.trim() ?? 'local';
  const bucketKey = `${key}:${address}`;
  const bucket = rateBuckets.get(bucketKey);
  if (!bucket || bucket.resetAt < now) { rateBuckets.set(bucketKey, { count: 1, resetAt: now + 60_000 }); return false; }
  bucket.count += 1;
  return bucket.count > max;
}
function session(c: any) { const token = (c.req.header('Authorization') ?? '').replace(/^Bearer\s+/i, ''); const value = sessions.get(token); if (!value || value.expiresAt < Date.now()) { if (value) sessions.delete(token); return null; } return operators.find((operator) => operator.id === value.operatorId) ?? null; }
function isAdminOrOperatorAuthorized(c: any): boolean {
  if (session(c)) return true;
  if (adminSecret && c.req.header('x-admin-secret') === adminSecret) return true;
  if (!adminSecret) {
    const host = (c.req.header('host') ?? '').toLowerCase();
    let reqHostname = '';
    try {
      reqHostname = new URL(c.req.url).hostname.toLowerCase();
    } catch {
      reqHostname = '';
    }
    const checkHost = host || reqHostname;
    if (checkHost.startsWith('127.0.0.1') || checkHost.startsWith('localhost')) return true;
  }
  return false;
}
app.onError((error, c) => { const isValidation = error instanceof SyntaxError || error.name === 'ZodError'; return jsonError(c, isValidation ? 'VALIDATION_ERROR' : 'INTERNAL_ERROR', isValidation ? 'Request payload is invalid' : 'Unexpected server error', isValidation ? 400 : 500); });
app.notFound((c) => jsonError(c, 'NOT_FOUND', 'Route not found', 404));
app.get('/health', (c) => c.json({ ok: true, service: 'showscout-api', timestamp: new Date().toISOString() }));
app.get('/coverage', (c) => c.json({ data: { ...snapshotCoverage(), bookmyshow: defaultBmsMonitorService.getStatus() } }));
app.get('/districts/:slug', async (c) => {
  const slug = c.req.param('slug');
  const districtData = snapshotDistrictPage(slug);
  if (!districtData) return jsonError(c, 'NOT_FOUND', 'District not found', 404);
  const [orcaEnriched, bmsLive] = await Promise.all([
    districtData.movies.length ? enrichMoviesWithOrca(districtData.movies) : Promise.resolve([]),
    getBmsDistrictBrowse(slug, c.req.query('date') || undefined).catch(() => null),
  ]);
  if (orcaEnriched.length) {
    districtData.movies = await enrichMoviesWithTmdb(orcaEnriched, tmdbApiKey);
  }
  return c.json({
    data: { ...districtData, ...(bmsLive ? { bookmyshow: bmsLive } : {}) },
    meta: { source: 'district', dataQuality: 'live', lastUpdatedAt: SNAPSHOT_GENERATED_AT },
  });
});

app.get('/bms/showtimes', async (c) => {
  const district = c.req.query('district') || 'ernakulam';
  const dateParam = c.req.query('date');
  if (dateParam && !/^(today|tomorrow|\d{4}-\d{2}-\d{2})$/i.test(dateParam)) {
    return jsonError(c, 'VALIDATION_ERROR', 'date must be today, tomorrow, or YYYY-MM-DD', 400);
  }
  const regionMatch = keralaRegions.find(
    (r) => r.slug === district.toLowerCase() || r.district.toLowerCase() === district.toLowerCase() || (district.toLowerCase() === 'kochi' && r.slug === 'ernakulam') || (district.toLowerCase() === 'triv' && r.slug === 'thiruvananthapuram') || (district.toLowerCase() === 'thodupuzha' && r.slug === 'idukki'),
  );
  if (!regionMatch) {
    return jsonError(c, 'VALIDATION_ERROR', `Unknown Kerala district: ${district}`, 400);
  }
  const bmsLive = await getBmsDistrictBrowse(regionMatch.slug, dateParam || undefined);
  if (!bmsLive) return jsonError(c, 'UNAVAILABLE', 'Local BMS SQLite bridge unavailable on this host', 503);
  const theatreFilter = c.req.query('theatre')?.toLowerCase();
  const filtered = theatreFilter
    ? bmsLive.showtimes.filter((s: any) => s.theatreName.toLowerCase().includes(theatreFilter))
    : bmsLive.showtimes;
  return c.json({
    data: filtered,
    theatres: bmsLive.theatres,
    movies: bmsLive.movies,
    meta: {
      source: 'BookMyShow',
      district: bmsLive.district,
      districtSlug: bmsLive.districtSlug,
      todayDate: bmsLive.todayDate,
      tomorrowDate: bmsLive.tomorrowDate,
      lastUpdatedAt: bmsLive.lastUpdatedAt,
      screenInformationStatus: bmsLive.screenInformationStatus,
    },
  });
});

app.get('/bms/theatres', async (c) => {
  const district = c.req.query('district') || 'ernakulam';
  const bmsLive = await getBmsDistrictBrowse(district);
  if (!bmsLive) return jsonError(c, 'UNAVAILABLE', 'Local BMS SQLite bridge unavailable on this host', 503);
  return c.json({ data: bmsLive.theatres, meta: { source: 'BookMyShow', district: bmsLive.district, lastUpdatedAt: bmsLive.lastUpdatedAt } });
});

app.get('/bms/movies', async (c) => {
  const district = c.req.query('district') || 'ernakulam';
  const bmsLive = await getBmsDistrictBrowse(district);
  if (!bmsLive) return jsonError(c, 'UNAVAILABLE', 'Local BMS SQLite bridge unavailable on this host', 503);
  return c.json({ data: bmsLive.movies, meta: { source: 'BookMyShow', district: bmsLive.district, lastUpdatedAt: bmsLive.lastUpdatedAt } });
});
app.get('/regions', (c) => c.json({ data: keralaRegions, attribution: '© OpenStreetMap contributors' }));
app.get('/movies', async (c) => { const catalog = await catalogMovies(); return c.json({ data: catalog.movies, meta: { dataQuality: catalog.dataQuality, source: catalog.source, lastUpdatedAt: SNAPSHOT_GENERATED_AT || new Date().toISOString(), attribution: SNAPSHOT_ATTRIBUTION } }); });
app.get('/movies/:slug', async (c) => {
  const catalog = await catalogMovies();
  const slug = c.req.param('slug');
  const movie = catalog.movies.find((item) => item.slug === slug || item.id === slug);
  if (!movie) return jsonError(c, 'NOT_FOUND', 'Movie not found', 404);
  const year = movie.releaseDate ? Number.parseInt(String(movie.releaseDate).slice(0, 4), 10) : null;
  const [orcaDetails, screening, tmdbTrailerUrl] = await Promise.all([
    fetchOrcaMovieDetails(movie.title, Number.isFinite(year) ? year : null).catch(() => null),
    Promise.resolve().then(() => snapshotTheatresForMovie(movie.slug || movie.id)).catch(() => ({ dates: [], languages: [], theatres: [] })),
    fetchTmdbTrailerUrl(movie.title, resolveTmdbKey(c.env as unknown as Record<string, unknown>)),
  ]);
  const details = orcaDetails || tmdbTrailerUrl
    ? { ...orcaDetails, trailerUrl: tmdbTrailerUrl ?? orcaDetails?.trailerUrl ?? null }
    : null;
  const { todayDate } = getIstNow();
  const resolvedStatus = deriveMovieBookingStatus(
    movie.releaseDate ?? null,
    screening.dates?.[0] ?? null,
    screening.theatres.length,
    todayDate,
  );
  return c.json({
    data: { ...movie, status: movie.status === 'ended' ? 'ended' : resolvedStatus },
    details,
    dates: screening.dates,
    languages: screening.languages,
    theatres: screening.theatres,
    meta: { source: movie.source, lastUpdatedAt: movie.lastUpdatedAt, attribution: SNAPSHOT_ATTRIBUTION },
  });
});
app.get('/theatres', async (c) => {
  const requestedRegion = c.req.query('region') ?? c.req.query('district');
  if (requestedRegion !== undefined && requestedRegion.trim() !== '') {
    const norm = requestedRegion.trim().toLowerCase().replaceAll(' ', '-');
    const valid = norm === 'kochi' || keralaRegions.some((r) => r.slug === norm || r.district.toLowerCase() === requestedRegion.trim().toLowerCase());
    if (!valid) return jsonError(c, 'VALIDATION_ERROR', `Unknown Kerala district: ${requestedRegion}`, 400);
  }
  const region = regionFor(requestedRegion);
  if (hasDistrictSnapshot()) {
    const districtPage = snapshotDistrictPage(region.slug);
    const liveTheatres = districtPage?.theatres ?? [];
    return c.json({
      data: liveTheatres,
      region,
      nearestTheatres: districtPage?.nearestTheatres ?? [],
      meta: {
        dataQuality: 'live',
        source: 'district',
        lastUpdatedAt: SNAPSHOT_GENERATED_AT,
        emptyReason: liveTheatres.length === 0 ? 'no_district_listing' : undefined,
      },
      attribution: SNAPSHOT_ATTRIBUTION,
    });
  }
  const curated = createDistrictTheatres(region);
  const osmTheatres = await Promise.race([
    directoryTheatres(region),
    new Promise<Awaited<ReturnType<typeof directoryTheatres>>>((resolve) => setTimeout(() => resolve([]), 2500)),
  ]);
  const seen = new Set(curated.map((t) => t.name.toLowerCase().replace(/[^a-z0-9]/g, '')));
  const extraOsm = osmTheatres.filter((t) => !seen.has(t.name.toLowerCase().replace(/[^a-z0-9]/g, '')));
  const theatres = [...curated, ...extraOsm];
  return c.json({
    data: theatres,
    region,
    meta: {
      dataQuality: extraOsm.length ? 'directory' : 'demo',
      source: extraOsm.length ? 'curated+openstreetmap' : 'demo',
      lastUpdatedAt: new Date().toISOString(),
    },
    attribution: '© OpenStreetMap contributors',
  });
});
app.get('/theatres/:slug', (c) => { const theatre = snapshotTheatreBySlug(c.req.param('slug')) ?? createDemoTheatres().find((item) => item.slug === c.req.param('slug')); return theatre ? c.json({ data: theatre }) : jsonError(c, 'NOT_FOUND', 'Theatre not found', 404); });
app.get('/compare', async (c) => {
  const query = CompareQuerySchema.parse(c.req.query());
  const region = regionFor(query.region);
  const catalog = await catalogMovies();
  const movie = catalog.movies.find((item) => item.slug === query.movie || item.id === query.movie) ?? demoMovies.find((item) => item.slug === query.movie || item.id === query.movie);
  if (!movie) return jsonError(c, 'NOT_FOUND', 'Movie not found', 404);
  const liveSnapshotTheatres = movie.source === 'district' && hasDistrictSnapshot() ? snapshotTheatresForRegion(region.slug) : null;
  const baseTheatres = liveSnapshotTheatres !== null ? liveSnapshotTheatres : createDistrictTheatres(region);
  const districtView = movie.source === 'district' ? snapshotDistrictPage(region.slug) : null;
  const theatres = sortTheatres(baseTheatres.map((theatre) => {
    const extraShows = operatorShows.get(theatre.id) ?? [];
    const combinedShows = [...theatre.shows, ...extraShows];
    const isTmdbFallback = movie.id.startsWith('tmdb-') && !combinedShows.some((s) => s.movieId === movie.id);
    const targetMovieId = isTmdbFallback ? demoMovies[0].id : movie.id;
    return {
      ...theatre,
      shows: combinedShows.filter((show) =>
        show.movieId === targetMovieId &&
        (!query.date || show.startsAt.slice(0, 10) === query.date) &&
        (!query.language || show.language === query.language) &&
        (!query.format || show.format === query.format || ('formatRaw' in show && show.formatRaw === query.format) || ('formatSlug' in show && show.formatSlug === query.format)) &&
        (!query.sound || show.soundSystem === query.sound) &&
        (!query.maxPrice || show.priceFromPaise <= query.maxPrice)
      ),
    };
  }).filter((theatre) => liveSnapshotTheatres === null || theatre.shows.length > 0), query.sort, query.lat != null && query.lng != null ? { lat: query.lat, lng: query.lng } : undefined).map((theatre) => ({ ...theatre, valueScore: valueScore(theatre) }));
  const hasOperatorData = theatres.some((t) => t.shows.some((s) => s.dataQuality === 'operator_reported'));
  const hasLiveData = liveSnapshotTheatres !== null || theatres.some((t) => t.shows.some((s) => s.dataQuality === 'live'));
  const dataQuality = hasOperatorData ? 'operator_reported' : hasLiveData ? 'live' : 'demo';
  const source = hasOperatorData ? 'operator' : hasLiveData ? 'district' : 'demo';
  const districtLastUpdated = hasLiveData ? SNAPSHOT_GENERATED_AT : new Date().toISOString();
  const bmsActiveShows = defaultBmsMonitorService.getActiveShows();
  const liveDistrictTheatres =
    hasLiveData && movie.source !== 'demo'
      ? theatres.map((t) => ({
          id: t.id,
          name: t.name,
          district: region.district,
          districtSlug: region.slug,
          lastUpdatedAt: t.lastUpdatedAt,
          shows: t.shows,
        }))
      : [];
  const crossPlatform =
    bmsActiveShows.length > 0
      ? defaultBmsMonitorService.compareWithDistrict({
          districtTheatres: liveDistrictTheatres,
          districtMovies: catalog.movies.map((m) => ({ id: m.id, title: m.title, slug: m.slug })),
          districtLastUpdatedAt: hasLiveData ? districtLastUpdated : null,
          movieTitleFilter: movie.title,
          districtSlugFilter: region.slug,
        })
      : null;

  return c.json({
    data: {
      movie,
      region,
      theatres,
      nearestTheatres: districtView && !districtView.hasListedTheatres ? districtView.nearestTheatres : [],
      ...(crossPlatform && bmsActiveShows.length > 0 ? { crossPlatform } : {}),
    },
    meta: {
      dataQuality,
      source,
      lastUpdatedAt: districtLastUpdated,
      providers: {
        district: { active: theatres.length > 0, lastUpdatedAt: districtLastUpdated },
        bookmyshow: {
          active: bmsActiveShows.length > 0,
          status: defaultBmsMonitorService.getStatus().connectionStatus,
          lastUpdatedAt: defaultBmsMonitorService.getStatus().lastSuccessAt,
        },
      },
    },
  });
});
app.get('/search/suggest', async (c) => {
  const q = (c.req.query('q') ?? '').trim().toLowerCase();
  const catalog = await catalogMovies();
  const movies = catalog.movies.filter((movie) => movie.title.toLowerCase().includes(q)).map((movie) => ({ type: 'movie', title: movie.title, slug: movie.slug }));
  const theatrePool = hasDistrictSnapshot() ? snapshotAllTheatres() : createDemoTheatres();
  const theatres = theatrePool.filter((theatre) => theatre.name.toLowerCase().includes(q)).map((theatre) => ({ type: 'theatre', title: theatre.name, slug: theatre.slug }));
  return c.json({ data: [...movies, ...theatres].slice(0, 8) });
});
app.get('/shows/:id', (c) => {
  const liveShow = snapshotShowById(c.req.param('id'));
  if (liveShow) {
    return c.json({
      data: {
        ...liveShow.show,
        theatre: liveShow.theatre,
        priceBreakdown: { basePaise: liveShow.show.priceFromPaise, convenienceFeePaise: 0, taxPaise: 0, totalPaise: liveShow.show.priceFromPaise },
        seatMap: null,
      },
    });
  }
  const allTheatres = createDemoTheatres().map((t) => ({ ...t, shows: [...t.shows, ...(operatorShows.get(t.id) ?? [])] }));
  const show = allTheatres.flatMap((theatre) => theatre.shows.map((item) => ({ ...item, theatre }))).find((item) => item.id === c.req.param('id'));
  return show ? c.json({ data: { ...show, priceBreakdown: { basePaise: show.priceFromPaise, convenienceFeePaise: 0, taxPaise: 0, totalPaise: show.priceFromPaise }, seatMap: null } }) : jsonError(c, 'NOT_FOUND', 'Show not found', 404);
});
app.post('/feeds/:theatreId/shows', async (c) => {
  const operator = session(c);
  if (!operator) return jsonError(c, 'UNAUTHORIZED', 'A valid operator session is required', 401);
  if (operator.theatreId !== c.req.param('theatreId') || !operator.claimVerified) return jsonError(c, 'FORBIDDEN', 'Verified theatre ownership is required', 403);
  const theatre = createDemoTheatres().find((item) => item.id === c.req.param('theatreId'));
  if (!theatre) return jsonError(c, 'NOT_FOUND', 'Theatre not found', 404);
  const parsed = OperatorFeedSchema.safeParse(await c.req.json());
  if (!parsed.success) return jsonError(c, 'VALIDATION_ERROR', 'Feed did not match the operator schema', 400, parsed.error.flatten());
  const now = new Date().toISOString();
  const stored = parsed.data.shows.map((item, idx) => ({
    id: `op-show-${theatre.id}-${Date.now()}-${idx}`,
    movieId: item.movieId,
    theatreId: theatre.id,
    startsAt: item.startsAt,
    format: item.format,
    language: item.language,
    status: 'selling' as const,
    priceFromPaise: item.priceFromPaise,
    availableSeats: item.availableSeats ?? null,
    source: 'operator',
    lastUpdatedAt: now,
    dataQuality: 'operator_reported' as const,
  }));
  operatorShows.set(theatre.id, [...(operatorShows.get(theatre.id) ?? []), ...stored].slice(-200));
  return c.json({ data: { accepted: stored.length, theatreId: theatre.id, dataQuality: 'operator_reported', receivedAt: now } }, 202);
});
app.post('/community/reports', async (c) => { if (limited(c, 'reports')) return jsonError(c, 'RATE_LIMITED', 'Too many reports', 429); const parsed = CommunityReportSchema.safeParse(await c.req.json()); if (!parsed.success) return jsonError(c, 'VALIDATION_ERROR', 'Report did not match the community schema', 400, parsed.error.flatten()); const note = parsed.data.note.replace(/[<>]/g, ''); const report = { id: `report-${reports.length + 1}`, ...parsed.data, note, status: 'pending' as const }; reports.push(report); if (reports.length > 1000) reports.shift(); return c.json({ data: report, message: 'Report received for moderation' }, 202); });
app.get('/community/reports', (c) => c.json({ data: reports.map((report) => ({ ...report, dataQuality: 'community_reported' })) }));
app.get('/compare/stream', (c) => streamSSE(c, async (stream) => { await stream.writeSSE({ event: 'freshness', data: JSON.stringify({ source: 'demo', dataQuality: 'demo', updatedAt: new Date().toISOString() }) }); await stream.sleep(1000); await stream.writeSSE({ event: 'heartbeat', data: JSON.stringify({ ok: true }) }); }));
app.get('/export.json', (c) => c.json({ attribution: 'ShowScout demo dataset', dataQuality: 'demo', regions: [demoRegion], movies: demoMovies, theatres: createDemoTheatres() }));
app.get('/admin/data-quality', (c) => {
  if (!session(c)) return jsonError(c, 'UNAUTHORIZED', 'A valid operator session is required', 401);
  const theatres = createDemoTheatres();
  const demoShowsCount = theatres.reduce((sum, t) => sum + t.shows.length, 0);
  const opShowsCount = Array.from(operatorShows.values()).reduce((sum, list) => sum + list.length, 0);
  const totalShows = Math.max(1, demoShowsCount + opShowsCount);
  const operatorReportedPercent = Math.round((opShowsCount / totalShows) * 100);
  return c.json({
    data: {
      theatres: theatres.length,
      shows: demoShowsCount + opShowsCount,
      demoPercent: 100 - operatorReportedPercent,
      stalePercent: 0,
      operatorReportedPercent,
      providerHealth: [
        { provider: 'demo', status: 'healthy', lastRun: new Date().toISOString() },
        { provider: 'osm', status: theatreCache.size > 0 ? 'healthy' : 'ready', lastRun: theatreCache.size > 0 ? new Date().toISOString() : null },
        { provider: 'tmdb', status: tmdbApiKey ? 'healthy' : 'disabled', lastRun: tmdbApiKey ? new Date().toISOString() : null },
        { provider: 'bookmyshow', status: defaultBmsMonitorService.getStatus().connectionStatus, lastRun: defaultBmsMonitorService.getStatus().lastSuccessAt },
      ],
    },
  });
});
app.get('/admin/bms-monitor/status', (c) => {
  if (!isAdminOrOperatorAuthorized(c)) return jsonError(c, 'UNAUTHORIZED', 'Admin secret or valid operator session required', 401);
  return c.json({ data: defaultBmsMonitorService.getStatus() });
});
app.get('/admin/bms-scraper/status', async (c) => {
  if (!isAdminOrOperatorAuthorized(c)) return jsonError(c, 'UNAUTHORIZED', 'Admin secret or valid operator session required', 401);
  const scraper = await getPythonScraperHealth();
  return c.json({ data: scraper, fallback: defaultBmsMonitorService.getStatus() });
});
app.post('/admin/bms-scraper/collect', async (c) => {
  if (!isAdminOrOperatorAuthorized(c)) return jsonError(c, 'UNAUTHORIZED', 'Admin secret or valid operator session required', 401);
  const body = await c.req.json().catch(() => ({}));
  const mode = ['full', 'movies', 'showtimes', 'theatres', 'retry-failed'].includes(body?.mode) ? body.mode : 'full';
  const args = ['collect', '--mode', mode, '--json'];
  if (body?.district) args.push('--districts', String(body.district).trim());
  const result = await runPythonScraperCli(args);
  if (!result) return jsonError(c, 'UNAVAILABLE', 'Local Python BMS scraper runtime is not available on this host', 503);
  return c.json({ data: result.health ?? (await getPythonScraperHealth()), result }, 202);
});
app.get('/admin/bms-scraper/logs', async (c) => {
  if (!isAdminOrOperatorAuthorized(c)) return jsonError(c, 'UNAUTHORIZED', 'Admin secret or valid operator session required', 401);
  const logs = await getPythonScraperLogs();
  return c.json({ data: logs ?? { jobs: [], errors: [] } });
});
app.post('/admin/bms-monitor/sync', async (c) => {
  if (!isAdminOrOperatorAuthorized(c)) return jsonError(c, 'UNAUTHORIZED', 'Admin secret or valid operator session required', 401);
  const result = await defaultBmsMonitorService.syncNow();
  return c.json({ data: defaultBmsMonitorService.getStatus(), sync: result }, result.ok ? 200 : result.status === 'blocked' ? 503 : 200);
});
app.post('/admin/bms-monitor/import', async (c) => {
  if (!isAdminOrOperatorAuthorized(c)) return jsonError(c, 'UNAUTHORIZED', 'Admin secret or valid operator session required', 401);
  const body = await c.req.json().catch(() => null);
  if (!body || body.payload === undefined) {
    return jsonError(c, 'VALIDATION_ERROR', 'Provide { format?: "json" | "csv", payload }', 400);
  }
  const format = body.format === 'csv' ? 'csv' : 'json';
  const snapshot = defaultBmsMonitorService.importAuthorizedPayload(body.payload, { format, sourceType: 'manual_import' });
  return c.json({
    data: defaultBmsMonitorService.getStatus(),
    imported: {
      movies: snapshot.movies.length,
      theatres: snapshot.theatres.length,
      shows: snapshot.shows.length,
      expiredRemoved: snapshot.expiredRemoved,
      rejectedCount: snapshot.rejectedCount,
      rejectedReasons: snapshot.rejectedReasons.slice(0, 10),
    },
  }, 202);
});
app.post('/admin/claims/:theatreId/verify', (c) => {
  if (!adminSecret || c.req.header('x-admin-secret') !== adminSecret) return jsonError(c, 'FORBIDDEN', 'Admin verification secret required', 403);
  const theatreId = c.req.param('theatreId');
  let updated = 0;
  for (const op of operators) {
    if (op.theatreId === theatreId) { op.claimVerified = true; updated += 1; }
  }
  for (const claim of claims) {
    if (claim.theatreId === theatreId) claim.status = 'verified';
  }
  return c.json({ data: { theatreId, verifiedOperators: updated } });
});
app.post('/operator/signup', async (c) => { if (limited(c, 'signup')) return jsonError(c, 'RATE_LIMITED', 'Too many signup attempts', 429); const parsed = OperatorSignupSchema.safeParse(await c.req.json()); if (!parsed.success) return jsonError(c, 'VALIDATION_ERROR', 'Signup payload is invalid', 400, parsed.error.flatten()); if (operators.some((operator) => operator.email === parsed.data.email)) return jsonError(c, 'CONFLICT', 'An operator account already exists for this email', 409); const operator = { id: crypto.randomUUID(), email: parsed.data.email, passwordHash: await passwordHash(parsed.data.password), theatreId: parsed.data.theatreId, claimVerified: false }; operators.push(operator); return c.json({ data: { id: operator.id, email: operator.email, theatreId: operator.theatreId, claimStatus: 'pending' }, message: 'Account created. Verify ownership before publishing live data.' }, 201); });
app.post('/operator/login', async (c) => { if (limited(c, 'login')) return jsonError(c, 'RATE_LIMITED', 'Too many login attempts', 429); const parsed = OperatorLoginSchema.safeParse(await c.req.json()); if (!parsed.success) return jsonError(c, 'VALIDATION_ERROR', 'Login payload is invalid', 400, parsed.error.flatten()); const operator = operators.find((item) => item.email === parsed.data.email); if (!operator || !(await passwordMatches(parsed.data.password, operator.passwordHash))) return jsonError(c, 'UNAUTHORIZED', 'Invalid credentials', 401); const token = crypto.randomUUID(); sessions.set(token, { operatorId: operator.id, expiresAt: Date.now() + 86_400_000 }); return c.json({ data: { token, expiresAt: new Date(Date.now() + 86_400_000).toISOString(), operatorId: operator.id, theatreId: operator.theatreId, claimStatus: operator.claimVerified ? 'verified' : 'pending' } }); });
app.get('/operator/me', (c) => { const operator = session(c); return operator ? c.json({ data: { id: operator.id, email: operator.email, theatreId: operator.theatreId, claimStatus: operator.claimVerified ? 'verified' : 'pending' } }) : jsonError(c, 'UNAUTHORIZED', 'A valid operator session is required', 401); });
app.post('/operator/logout', (c) => { const token = (c.req.header('Authorization') ?? '').replace(/^Bearer\s+/i, ''); sessions.delete(token); return c.json({ data: { loggedOut: true } }); });
app.post('/portal/import', async (c) => {
  const operator = session(c);
  if (!operator) return jsonError(c, 'UNAUTHORIZED', 'A valid operator session is required', 401);
  if (!operator.claimVerified) return jsonError(c, 'FORBIDDEN', 'Verified theatre ownership is required', 403);
  const parsed = CsvImportSchema.safeParse(await c.req.json());
  if (!parsed.success) return jsonError(c, 'VALIDATION_ERROR', 'CSV payload is invalid', 400, parsed.error.flatten());
  const lines = parsed.data.csv.trim().split(/\r?\n/);
  const headerLine = lines.shift() ?? '';
  const headers = headerLine.split(',').map((h) => h.trim().toLowerCase());
  const required = ['movie_id', 'starts_at', 'format', 'language', 'price_paise'];
  const missing = required.filter((column) => !headers.includes(column));
  if (missing.length) return jsonError(c, 'VALIDATION_ERROR', `Missing columns: ${missing.join(', ')}`, 400);
  const now = new Date().toISOString();
  const imported: Array<{ id: string; movieId: string; theatreId: string; startsAt: string; format: string; language: string; status: 'selling'; priceFromPaise: number; availableSeats: number | null; source: string; lastUpdatedAt: string; dataQuality: 'operator_reported' }> = [];
  for (let i = 0; i < lines.length; i += 1) {
    const cols = lines[i].split(',').map((v) => v.trim());
    if (cols.length < required.length) continue;
    const row = Object.fromEntries(headers.map((h, idx) => [h, cols[idx] ?? '']));
    const price = Number(row.price_paise);
    if (!row.movie_id || !row.starts_at || !Number.isFinite(price) || price < 0) continue;
    imported.push({
      id: `csv-show-${operator.theatreId}-${Date.now()}-${i}`,
      movieId: row.movie_id,
      theatreId: operator.theatreId,
      startsAt: row.starts_at,
      format: row.format || '2D',
      language: row.language || 'Malayalam',
      status: 'selling',
      priceFromPaise: Math.round(price),
      availableSeats: row.available_seats ? Number(row.available_seats) : null,
      source: 'operator_csv',
      lastUpdatedAt: now,
      dataQuality: 'operator_reported',
    });
  }
  if (imported.length) {
    operatorShows.set(operator.theatreId, [...(operatorShows.get(operator.theatreId) ?? []), ...imported].slice(-200));
  }
  return c.json({ data: { accepted: imported.length, rejected: Math.max(0, lines.length - imported.length), dataQuality: 'operator_reported', source: 'operator_csv' } }, 202);
});
app.post('/alerts', async (c) => { if (limited(c, 'alerts')) return jsonError(c, 'RATE_LIMITED', 'Too many alert requests', 429); const parsed = AlertSchema.safeParse(await c.req.json()); if (!parsed.success) return jsonError(c, 'VALIDATION_ERROR', 'Alert payload is invalid', 400, parsed.error.flatten()); const alert = { id: `alert-${alerts.length + 1}`, ...parsed.data, createdAt: new Date().toISOString() }; alerts.push(alert); if (alerts.length > 1000) alerts.shift(); return c.json({ data: alert, message: 'Alert registered. Delivery is opt-in and provider-backed.' }, 201); });
app.get('/alerts', (c) => c.json({ data: alerts.map(({ email: _email, ...safe }) => safe) }));
app.post('/operator/claims', async (c) => { const parsed = TheatreClaimSchema.safeParse(await c.req.json()); if (!parsed.success) return c.json({ error: { code: 'VALIDATION_ERROR', message: 'Claim payload is invalid', details: parsed.error.flatten() } }, 400); const claim = { id: `claim-${claims.length + 1}`, ...parsed.data, status: 'pending' as const }; claims.push(claim); return c.json({ data: claim, message: 'Claim queued for email/phone verification.' }, 202); });
app.get('/out/:bookingLinkId', (c) => { const destination = c.req.query('provider') === 'district' ? 'https://www.district.in/' : c.req.query('provider') === 'bookmyshow' ? 'https://in.bookmyshow.com/' : null; if (!destination) return jsonError(c, 'NOT_FOUND', 'Booking link not found', 404); c.header('Cache-Control', 'no-store'); return c.redirect(destination, 302); });
app.get('/formats', (c) => c.json({
  data: [
    { key: 'imax', kind: 'picture', name: 'IMAX with Laser', verified: true, imageUrl: '/formats/imax.svg', bestFor: 'Giant curved screen & laser contrast · Cinepolis Kochi, PVR Lulu Trivandrum' },
    { key: 'dolby-vision', kind: 'picture', name: 'Dolby Vision', verified: true, imageUrl: '/formats/dolby-vision.svg', bestFor: 'Dual-laser HDR cinema projection · EVM Dolby Cinema Fort Kochi' },
    { key: 'epiq', kind: 'picture', name: 'EPIQ', verified: true, imageUrl: '/formats/epiq.png', bestFor: 'Qube 4K RGB Laser Premium Large Format · Palaxi Kozhikode & Thrissur' },
    { key: '4dx', kind: 'picture', name: '4DX', verified: false, imageUrl: '/formats/4dx.svg', bestFor: 'Motion seats & environmental effects · PVR Lulu Kochi' },
    { key: '4k-rgb-laser', kind: 'picture', name: '4K RGB Laser', verified: true, imageUrl: '/formats/4k-laser.png', bestFor: 'High-brightness 4K laser projection · Shenoys, Vanitha, Ariesplex' },
    { key: '3d', kind: 'picture', name: 'Laser 3D', verified: true, imageUrl: '/formats/reald-3d.svg', bestFor: 'High-lumen stereoscopic 3D projection across major multiplexes' },
    { key: '2k-digital', kind: 'picture', name: '2K Digital', verified: true, imageUrl: '/formats/2k-digital.svg', bestFor: 'Standard digital projection across regional screens' },
    { key: 'dolby-atmos', kind: 'sound', name: 'Dolby Atmos', verified: true, imageUrl: '/formats/dolby-atmos.svg', bestFor: 'Object-based 3D surround sound · PVR, Cinepolis, Ariesplex, EVM' },
    { key: 'dts-x', kind: 'sound', name: 'DTS:X', verified: true, imageUrl: '/formats/dts-x.png', bestFor: 'Multi-dimensional object audio · Padma, Vanitha Screen 4, Seema' },
    { key: 'auro-11-1', kind: 'sound', name: 'Auro 11.1', verified: true, imageUrl: '/formats/auro-11-1.png', bestFor: 'Barco 3-tier height surround · SP Cinemas, Dhanya, Ann Cinemas' },
    { key: 'dolby-7-1', kind: 'sound', name: 'Dolby 7.1', verified: true, imageUrl: '/formats/dolby-surround-7-1.svg', bestFor: '8-channel directional surround · standard modern & regional halls' },
    { key: 'dolby-5-1', kind: 'sound', name: 'Dolby 5.1', verified: true, imageUrl: '/formats/dolby-digital.svg', bestFor: '6-channel digital surround · classic single screens' },
  ],
}));
app.get('/openapi.json', (c) => c.json({ openapi: '3.0.3', info: { title: 'ShowScout API', version: '0.1.0' }, paths: { '/api/v1/compare': { get: { summary: 'Compare nearby showtimes and prices' } }, '/api/v1/movies': { get: { summary: 'List movies' } }, '/api/v1/theatres': { get: { summary: 'List theatres' } }, '/api/v1/feeds/{theatreId}/shows': { post: { summary: 'Operator show feed' } }, '/api/v1/community/reports': { post: { summary: 'Moderated community report' } } } }));

const rootApp = new Hono<{ Bindings: Env }>();
rootApp.use('*', cors({
  origin: (origin) => {
    if (!origin) return '*';
    if (configuredOrigins.length > 0) return configuredOrigins.includes(origin) ? origin : configuredOrigins[0];
    return origin;
  }
}));
rootApp.use('*', async (c, next) => { await next(); c.header('X-Content-Type-Options', 'nosniff'); c.header('Referrer-Policy', 'strict-origin-when-cross-origin'); c.header('Permissions-Policy', 'geolocation=(self), microphone=()'); });
rootApp.route('/api/kerala', keralaRoute);
rootApp.route('/', app);

export default rootApp;
