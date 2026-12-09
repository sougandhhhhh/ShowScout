import keralaSnapshotJson from '../../../packages/providers/src/data/kerala-live-snapshot.json';
import { isMovieCatalogEntry } from '../../../packages/providers/src/movieClassification';

export type KeralaPlatform = 'bms' | 'district';

export interface KeralaDistrictRecord {
  id: number;
  name: string;
  slug: string;
  status: string;
  lastUpdatedAt: string | null;
}

export interface KeralaMovieRecord {
  id: number;
  slug: string;
  title: string;
  language: string;
  languages: string[];
  genres: string[];
  posterUrl: string | null;
  bannerUrl: string | null;
  synopsis: string | null;
  certification: string | null;
  runtimeMinutes: number | null;
  ratingScore: number | null;
  ratingVotes: number | null;
  releaseYear: number | null;
  releaseDate?: string | null;
  eventCode: string | null;
  detailUrl: string | null;
}

export interface KeralaTheatreRecord {
  id: number;
  slug: string;
  name: string;
  districtId: number;
  districtSlug: string;
  districtName: string;
  city: string;
  address: string | null;
  chain: string | null;
  lat: number | null;
  lng: number | null;
  pin: string | null;
  formats: string[];
  detailUrl: string | null;
  lastSeen: string | null;
}

export interface KeralaShowtimeRecord {
  id: number;
  platform: KeralaPlatform;
  platformName: string;
  movieId: number;
  theatreId: number;
  districtId: number;
  districtSlug: string;
  districtName: string;
  showDate: string;
  showTime: string;
  language: string;
  format: string;
  formatRaw: string;
  soundFormat: string | null;
  screen: string | null;
  screenInformationStatus: 'available' | 'unavailable';
  price: number | null;
  priceMax: number | null;
  currency: string;
  seatAvailability: string | null;
  bookingUrl: string | null;
  lastUpdatedAt: string | null;
}

export interface KeralaDataset {
  generatedAt: string;
  timezone: 'Asia/Kolkata';
  backendMode: 'sqlite-live' | 'snapshot-live';
  sources: {
    bookmyshow: { name: string; code: 'bms'; lastUpdatedAt: string | null };
    district: { name: string; code: 'district'; lastUpdatedAt: string | null };
  };
  districts: KeralaDistrictRecord[];
  movies: KeralaMovieRecord[];
  theatres: KeralaTheatreRecord[];
  showtimes: KeralaShowtimeRecord[];
}

export function isMovieCatalogRecord(movie: Pick<KeralaMovieRecord, 'title' | 'detailUrl'>): boolean {
  return isMovieCatalogEntry(movie);
}

const DISTRICT_ALIASES: Record<string, string> = {
  kochi: 'ernakulam',
  cochin: 'ernakulam',
  triv: 'thiruvananthapuram',
  trivandrum: 'thiruvananthapuram',
  thodupuzha: 'idukki',
  calicut: 'kozhikode',
  trichur: 'thrissur',
  alleppey: 'alappuzha',
  quilon: 'kollam',
  palghat: 'palakkad',
  cannanore: 'kannur',
};

const SOUND_PATTERNS: Array<[RegExp, string]> = [
  [/dolby\s*atmos/i, 'Dolby Atmos'],
  [/dts\s*:?\s*x/i, 'DTS:X'],
  [/auro\s*11\.1/i, 'Auro 11.1'],
  [/dolby\s*7\.1/i, 'Dolby 7.1'],
  [/dolby\s*5\.1/i, 'Dolby 5.1'],
  [/dolby\s*digital/i, 'Dolby Digital'],
  [/imax\s*sound/i, 'IMAX Sound'],
];

const FORMAT_ONLY_TOKENS = new Set([
  '2d', '3d', 'imax', 'imax 2d', 'imax 3d', '4dx', '4dx 3d', 'epiq', 'ice', 'mx4d',
  '2k', '4k', '4k rgb laser', '2k dolby atmos', 'dolby atmos', 'dts:x', 'auro 11.1',
  'dolby 7.1', 'dolby 5.1', 'dolby vision', 'screenx',
]);

function normalizeScreen(rawScreen: unknown): { screen: string | null; status: 'available' | 'unavailable' } {
  if (!rawScreen) return { screen: null, status: 'unavailable' };
  const trimmed = String(rawScreen).trim();
  if (!trimmed || FORMAT_ONLY_TOKENS.has(trimmed.toLowerCase())) {
    return { screen: null, status: 'unavailable' };
  }
  return { screen: trimmed, status: 'available' };
}

function splitFormatAndSound(rawFormat: unknown, rawSound: unknown) {
  const fmtRaw = String(rawFormat || '2D').trim();
  let sound = rawSound ? String(rawSound).trim() : null;
  let fmt = fmtRaw;
  for (const [re, label] of SOUND_PATTERNS) {
    if (re.test(fmt)) {
      if (!sound) sound = label;
      fmt = fmt.replace(re, '').replace(/\s+/g, ' ').trim();
    }
  }
  if (!fmt) fmt = '2D';
  return { format: fmt, formatRaw: fmtRaw, soundFormat: sound };
}

function safeJsonParse<T>(raw: unknown, fallback: T): T {
  if (!raw || typeof raw !== 'string') return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function validHttpUrl(url: unknown): string | null {
  if (!url) return null;
  const s = String(url).trim();
  return s.startsWith('https://') || s.startsWith('http://') ? s : null;
}

const MONTHS_MAP: Record<string, string> = {
  jan: '01', feb: '02', mar: '03', apr: '04', may: '05', jun: '06',
  jul: '07', aug: '08', sep: '09', oct: '10', nov: '11', dec: '12',
};

function normalizeReleaseDate(raw: unknown): string | null {
  if (!raw) return null;
  const s = String(raw).trim();
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10);
  const m = s.match(/^(\d{1,2})\s+([A-Za-z]{3,9}),?\s+(\d{4})$/);
  if (m) {
    const mon = MONTHS_MAP[m[2].slice(0, 3).toLowerCase()];
    if (mon) return `${m[3]}-${mon}-${m[1].padStart(2, '0')}`;
  }
  return null;
}

export function deriveMovieBookingStatus(
  releaseDate: string | null | undefined,
  minShowDate: string | null | undefined,
  activeShowtimesCount: number,
  todayDate: string,
): 'now_showing' | 'advance_booking' | 'upcoming' {
  const isUnreleased = Boolean((releaseDate && releaseDate > todayDate) || (minShowDate && minShowDate > todayDate));
  if (!isUnreleased) return 'now_showing';
  return activeShowtimesCount > 0 ? 'advance_booking' : 'upcoming';
}

export function getIstNow(): { todayDate: string; tomorrowDate: string; currentTimeHHMM: string } {
  const now = new Date();
  const dateFmt = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });
  const timeFmt = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Kolkata',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
  const todayDate = dateFmt.format(now);
  const tomorrowDate = dateFmt.format(new Date(now.getTime() + 86_400_000));
  const currentTimeHHMM = timeFmt.format(now);
  return { todayDate, tomorrowDate, currentTimeHHMM };
}

export function normalizeDistrictSlug(value?: string | null): string | null {
  if (!value) return null;
  const key = value.trim().toLowerCase().replace(/\s+/g, '-');
  return DISTRICT_ALIASES[key] ?? key;
}

let cachedDataset: { data: KeralaDataset; expiresAt: number; istDate: string } | null = null;

export function clearKeralaDataCache(): void {
  cachedDataset = null;
}

async function tryLoadFromSqlite(): Promise<KeralaDataset | null> {
  if (typeof process === 'undefined' || !process.versions?.node) return null;
  try {
    const [fsMod, pathMod, sqliteMod] = await Promise.all([
      import('node:fs'),
      import('node:path'),
      import('node:sqlite').catch(() => null),
    ]);
    if (!sqliteMod?.DatabaseSync) return null;

    const candidates = [
      pathMod.resolve(process.cwd(), 'kerala-movie-comparison', 'data', 'database', 'kerala-movies.sqlite'),
      pathMod.resolve(process.cwd(), 'data', 'database', 'kerala-movies.sqlite'),
    ];
    const dbPath = candidates.find((p) => fsMod.existsSync(p));
    if (!dbPath) return null;

    const db = new sqliteMod.DatabaseSync(dbPath, { readOnly: true });
    try {
      const districtsRows = db.prepare(`
        SELECT d.id, d.name, d.slug, c.status AS coverage_status, c.last_success_at, c.source_updated_at
        FROM districts d
        LEFT JOIN bms_district_coverage c ON c.district_slug = d.slug
        ORDER BY d.name ASC
      `).all() as any[];

      const movieRows = db.prepare(`
        SELECT m.id, m.name, m.normalized_name, m.language, m.canonical_key,
               m.poster_url, m.synopsis, m.genres_json, m.certification, m.runtime_minutes,
               m.release_year,
               mm.event_code, mm.poster_url AS mm_poster_url, mm.banner_url, mm.synopsis AS mm_synopsis,
               mm.censor_rating, mm.rating_score, mm.rating_votes, mm.genres_json AS mm_genres_json,
               mm.languages_json AS mm_languages_json, mm.release_date AS mm_release_date, mm.detail_url AS mm_detail_url
        FROM movies m
        LEFT JOIN movie_metadata mm ON mm.rowid = (
          SELECT mm2.rowid FROM movie_metadata mm2
          WHERE mm2.movie_id = m.id
          ORDER BY (mm2.poster_url IS NOT NULL) DESC, mm2.updated_at DESC
          LIMIT 1
        )
        WHERE m.is_active = 1
        ORDER BY m.name ASC
      `).all() as any[];

      const theatreRows = db.prepare(`
        SELECT t.id, t.name, t.normalized_name, t.district_id, d.slug AS district_slug, d.name AS district_name,
               c.name AS city_name, t.address, t.chain, t.lat, t.lng, t.pin, t.formats_json,
               t.source_url, t.detail_url, t.last_seen, t.updated_at
        FROM theatres t
        JOIN districts d ON d.id = t.district_id
        LEFT JOIN cities c ON c.id = t.city_id
        WHERE t.is_active = 1
        ORDER BY d.name ASC, t.name ASC
      `).all() as any[];

      const showRows = db.prepare(`
        SELECT s.id, p.code AS platform_code,
               s.movie_id, s.theatre_id, s.district_id, d.slug AS district_slug, d.name AS district_name,
               s.show_date, s.show_time, s.language, s.format, s.format_raw, s.sound_format,
               s.screen, s.price, s.price_max, s.currency,
               s.seat_availability, s.booking_url,
               s.source_updated_at, s.fetched_at, s.last_seen_at
        FROM showtimes s
        JOIN platforms p ON p.id = s.platform_id
        JOIN districts d ON d.id = s.district_id
        JOIN movies m ON m.id = s.movie_id
        JOIN theatres t ON t.id = s.theatre_id
        WHERE s.status = 'active' AND m.is_active = 1 AND t.is_active = 1
        ORDER BY s.show_date ASC, s.show_time ASC, s.id ASC
      `).all() as any[];

      const bmsLatest = db.prepare(`SELECT MAX(COALESCE(last_success_at, source_updated_at)) AS ts FROM bms_district_coverage`).get() as any;
      const districtLatest = db.prepare(`SELECT MAX(COALESCE(finished_at, started_at)) AS ts FROM collection_runs WHERE platform_id = 2 AND status = 'success'`).get() as any;
      const showLatest = db.prepare(`SELECT platform_id, MAX(COALESCE(source_updated_at, fetched_at, last_seen_at)) AS ts FROM showtimes WHERE status='active' GROUP BY platform_id`).all() as any[];
      const latestMap = new Map(showLatest.map((r) => [r.platform_id, r.ts]));
      const bmsUpdatedAt = bmsLatest?.ts || latestMap.get(1) || null;
      const districtUpdatedAt = districtLatest?.ts || latestMap.get(2) || null;

      return {
        generatedAt: new Date().toISOString(),
        timezone: 'Asia/Kolkata',
        backendMode: 'sqlite-live',
        sources: {
          bookmyshow: { name: 'BookMyShow', code: 'bms', lastUpdatedAt: bmsUpdatedAt },
          district: { name: 'District by Zomato', code: 'district', lastUpdatedAt: districtUpdatedAt },
        },
        districts: districtsRows.map((d) => ({
          id: Number(d.id),
          name: String(d.name),
          slug: String(d.slug),
          status: String(d.coverage_status || 'operational'),
          lastUpdatedAt: d.last_success_at || d.source_updated_at || bmsUpdatedAt || districtUpdatedAt,
        })),
        movies: movieRows.map((m) => {
          const langs = safeJsonParse<string[]>(m.mm_languages_json, []);
          const primaryLang = m.language || langs[0] || 'Malayalam';
          const languages = Array.from(new Set([primaryLang, ...langs].filter(Boolean)));
          const genres = safeJsonParse<string[]>(m.mm_genres_json || m.genres_json, []);
          return {
            id: Number(m.id),
            slug: String(m.canonical_key || m.normalized_name?.replace(/[^a-z0-9]+/g, '-') || `movie-${m.id}`),
            title: String(m.name),
            language: String(primaryLang),
            languages,
            genres,
            posterUrl: validHttpUrl(m.mm_poster_url || m.poster_url),
            bannerUrl: validHttpUrl(m.banner_url),
            synopsis: m.mm_synopsis || m.synopsis || null,
            certification: m.censor_rating || m.certification || null,
            runtimeMinutes: m.runtime_minutes != null ? Number(m.runtime_minutes) : null,
            ratingScore: m.rating_score != null ? Number(m.rating_score) : null,
            ratingVotes: m.rating_votes != null ? Number(m.rating_votes) : null,
            releaseYear: m.release_year != null ? Number(m.release_year) : null,
            releaseDate: normalizeReleaseDate(m.mm_release_date),
            eventCode: m.event_code || null,
            detailUrl: validHttpUrl(m.mm_detail_url),
          };
        }),
        theatres: theatreRows.map((t) => ({
          id: Number(t.id),
          slug: `${t.district_slug}-${String(t.normalized_name || t.name).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')}`,
          name: String(t.name),
          districtId: Number(t.district_id),
          districtSlug: String(t.district_slug),
          districtName: String(t.district_name),
          city: String(t.city_name || t.district_name),
          address: t.address || null,
          chain: t.chain || null,
          lat: t.lat != null ? Number(t.lat) : null,
          lng: t.lng != null ? Number(t.lng) : null,
          pin: t.pin || null,
          formats: safeJsonParse<string[]>(t.formats_json, []),
          detailUrl: validHttpUrl(t.detail_url || t.source_url),
          lastSeen: t.last_seen || t.updated_at || null,
        })),
        showtimes: showRows.map((s) => {
          const { screen, status } = normalizeScreen(s.screen);
          const { format, formatRaw, soundFormat } = splitFormatAndSound(s.format_raw || s.format, s.sound_format);
          const platform: KeralaPlatform = s.platform_code === 'bms' ? 'bms' : 'district';
          return {
            id: Number(s.id),
            platform,
            platformName: platform === 'bms' ? 'BookMyShow' : 'District',
            movieId: Number(s.movie_id),
            theatreId: Number(s.theatre_id),
            districtId: Number(s.district_id),
            districtSlug: String(s.district_slug),
            districtName: String(s.district_name),
            showDate: String(s.show_date),
            showTime: String(s.show_time),
            language: String(s.language || 'Malayalam'),
            format,
            formatRaw,
            soundFormat,
            screen,
            screenInformationStatus: status,
            price: s.price != null ? Number(s.price) : null,
            priceMax: s.price_max != null ? Number(s.price_max) : null,
            currency: String(s.currency || 'INR'),
            seatAvailability: s.seat_availability || null,
            bookingUrl: validHttpUrl(s.booking_url),
            lastUpdatedAt: s.source_updated_at || s.fetched_at || s.last_seen_at || null,
          };
        }),
      };
    } finally {
      db.close();
    }
  } catch {
    return null;
  }
}

export async function getKeralaDataset(): Promise<KeralaDataset> {
  const { todayDate } = getIstNow();
  if (cachedDataset && cachedDataset.expiresAt > Date.now() && cachedDataset.istDate === todayDate) {
    return cachedDataset.data;
  }
  const sqliteData = await tryLoadFromSqlite();
  const raw = keralaSnapshotJson as unknown as Omit<KeralaDataset, 'backendMode'>;
  const loadedData: KeralaDataset = sqliteData ?? {
    ...raw,
    backendMode: 'snapshot-live',
  };
  const movies = loadedData.movies.filter(isMovieCatalogRecord);
  const movieIds = new Set(movies.map((movie) => movie.id));
  const data: KeralaDataset = {
    ...loadedData,
    movies,
    showtimes: loadedData.showtimes.filter((showtime) => movieIds.has(showtime.movieId)),
  };
  cachedDataset = {
    data,
    expiresAt: Date.now() + (sqliteData ? 30_000 : 300_000),
    istDate: todayDate,
  };
  return data;
}

function computeFreshness(dataset: KeralaDataset) {
  const timestamps = [
    dataset.sources.bookmyshow.lastUpdatedAt,
    dataset.sources.district.lastUpdatedAt,
    dataset.generatedAt,
  ]
    .filter((v): v is string => Boolean(v))
    .map((v) => Date.parse(v))
    .filter((ms) => Number.isFinite(ms));
  const latestMs = timestamps.length ? Math.max(...timestamps) : Date.now();
  const ageMinutes = Math.max(0, Math.round((Date.now() - latestMs) / 60_000));
  return {
    lastUpdatedAt: new Date(latestMs).toISOString(),
    ageMinutes,
    status: ageMinutes > 60 ? ('stale' as const) : ('fresh' as const),
  };
}

function isExpiredTodayShowtime(show: KeralaShowtimeRecord, todayDate: string, currentTimeHHMM: string): boolean {
  if (show.showDate < todayDate) return true;
  if (show.showDate > todayDate) return false;
  // Normalize "HH:MM"
  const st = show.showTime.trim().slice(0, 5);
  if (!/^\d{2}:\d{2}$/.test(st)) return false;
  return st < currentTimeHHMM;
}

function paginate<T>(items: T[], page = 1, limit = 50) {
  const safeLimit = Math.min(200, Math.max(1, Number.isFinite(limit) ? Math.floor(limit) : 50));
  const total = items.length;
  const totalPages = Math.max(1, Math.ceil(total / safeLimit));
  const safePage = Math.min(totalPages, Math.max(1, Number.isFinite(page) ? Math.floor(page) : 1));
  const start = (safePage - 1) * safeLimit;
  return {
    items: items.slice(start, start + safeLimit),
    pagination: {
      page: safePage,
      limit: safeLimit,
      total,
      totalPages,
    },
  };
}

export interface ShowtimeQuery {
  district?: string;
  city?: string;
  theatre?: string;
  movie?: string;
  date?: string;
  platform?: string;
  language?: string;
  format?: string;
  q?: string;
  sort?: string;
  page?: number;
  limit?: number;
  includeExpired?: boolean;
}

function buildLookupMaps(dataset: KeralaDataset) {
  const moviesById = new Map(dataset.movies.map((m) => [m.id, m]));
  const theatresById = new Map(dataset.theatres.map((t) => [t.id, t]));
  const districtsBySlug = new Map(dataset.districts.map((d) => [d.slug, d]));
  return { moviesById, theatresById, districtsBySlug };
}

export async function getKeralaHealth() {
  const dataset = await getKeralaDataset();
  const { todayDate, tomorrowDate, currentTimeHHMM } = getIstNow();
  const activeShows = dataset.showtimes.filter((s) => !isExpiredTodayShowtime(s, todayDate, currentTimeHHMM));
  const todayShows = activeShows.filter((s) => s.showDate === todayDate);
  const tomorrowShows = activeShows.filter((s) => s.showDate === tomorrowDate);
  const bmsShows = activeShows.filter((s) => s.platform === 'bms');
  const districtShows = activeShows.filter((s) => s.platform === 'district');
  const activeDistrictSlugs = new Set(activeShows.map((s) => s.districtSlug));
  const freshness = computeFreshness(dataset);

  return {
    ok: true,
    backendMode: dataset.backendMode,
    timezone: dataset.timezone,
    todayDate,
    tomorrowDate,
    counts: {
      districtsConfigured: dataset.districts.length,
      districtsCovered: activeDistrictSlugs.size,
      activeMovies: new Set(activeShows.map((s) => s.movieId)).size,
      totalMovies: dataset.movies.length,
      activeTheatres: new Set(activeShows.map((s) => s.theatreId)).size,
      totalTheatres: dataset.theatres.length,
      activeShowtimes: activeShows.length,
      todayShowtimes: todayShows.length,
      tomorrowShowtimes: tomorrowShows.length,
      bmsShowtimes: bmsShows.length,
      districtShowtimes: districtShows.length,
    },
    sources: dataset.sources,
    dataFreshness: freshness,
  };
}

export async function getKeralaDistricts() {
  const dataset = await getKeralaDataset();
  const { todayDate, tomorrowDate, currentTimeHHMM } = getIstNow();
  const freshness = computeFreshness(dataset);
  const activeShows = dataset.showtimes.filter((s) => !isExpiredTodayShowtime(s, todayDate, currentTimeHHMM));

  const data = dataset.districts.map((d) => {
    const distShows = activeShows.filter((s) => s.districtSlug === d.slug);
    const distTheatres = new Set(distShows.map((s) => s.theatreId));
    const distMovies = new Set(distShows.map((s) => s.movieId));
    return {
      ...d,
      theatresCount: distTheatres.size,
      moviesCount: distMovies.size,
      showtimesCount: distShows.length,
      todayShowtimesCount: distShows.filter((s) => s.showDate === todayDate).length,
      tomorrowShowtimesCount: distShows.filter((s) => s.showDate === tomorrowDate).length,
      bmsShowtimesCount: distShows.filter((s) => s.platform === 'bms').length,
      districtShowtimesCount: distShows.filter((s) => s.platform === 'district').length,
    };
  });

  return {
    data,
    meta: {
      totalDistricts: data.length,
      operationalDistricts: data.filter((d) => d.showtimesCount > 0).length,
      sources: dataset.sources,
      lastUpdatedAt: freshness.lastUpdatedAt,
      dataFreshness: freshness,
      todayDate,
      tomorrowDate,
      timezone: dataset.timezone,
      backendMode: dataset.backendMode,
    },
  };
}

export async function getKeralaShowtimes(query: ShowtimeQuery) {
  const dataset = await getKeralaDataset();
  const { todayDate, tomorrowDate, currentTimeHHMM } = getIstNow();
  const { moviesById, theatresById } = buildLookupMaps(dataset);
  const freshness = computeFreshness(dataset);

  const districtSlug = normalizeDistrictSlug(query.district);
  const cityFilter = query.city?.trim().toLowerCase();
  const theatreFilter = query.theatre?.trim().toLowerCase();
  const movieFilter = query.movie?.trim().toLowerCase();
  const platformFilter = query.platform?.trim().toLowerCase();
  const languageFilter = query.language?.trim().toLowerCase();
  const formatFilter = query.format?.trim().toLowerCase();
  const searchFilter = query.q?.trim().toLowerCase();

  let targetDate: string | null = null;
  if (query.date && query.date.toLowerCase() !== 'all') {
    const dLower = query.date.trim().toLowerCase();
    if (dLower === 'today') targetDate = todayDate;
    else if (dLower === 'tomorrow') targetDate = tomorrowDate;
    else targetDate = query.date.trim();
  }

  const enriched = [];
  for (const s of dataset.showtimes) {
    if (!query.includeExpired && isExpiredTodayShowtime(s, todayDate, currentTimeHHMM)) continue;
    if (districtSlug && s.districtSlug !== districtSlug) continue;
    if (targetDate && s.showDate !== targetDate) continue;
    if (platformFilter && platformFilter !== 'all') {
      const normalizedPlat = platformFilter === 'bookmyshow' ? 'bms' : platformFilter;
      if (s.platform !== normalizedPlat) continue;
    }
    if (languageFilter && languageFilter !== 'all' && s.language.toLowerCase() !== languageFilter) continue;
    if (
      formatFilter &&
      formatFilter !== 'all' &&
      s.format.toLowerCase() !== formatFilter &&
      s.formatRaw.toLowerCase() !== formatFilter
    ) {
      continue;
    }

    const movie = moviesById.get(s.movieId);
    const theatre = theatresById.get(s.theatreId);
    if (!movie || !theatre) continue;

    if (cityFilter && !theatre.city.toLowerCase().includes(cityFilter) && !theatre.districtName.toLowerCase().includes(cityFilter)) {
      continue;
    }
    if (
      theatreFilter &&
      String(theatre.id) !== theatreFilter &&
      theatre.slug.toLowerCase() !== theatreFilter &&
      !theatre.name.toLowerCase().includes(theatreFilter)
    ) {
      continue;
    }
    if (
      movieFilter &&
      String(movie.id) !== movieFilter &&
      movie.slug.toLowerCase() !== movieFilter &&
      !movie.title.toLowerCase().includes(movieFilter)
    ) {
      continue;
    }
    if (
      searchFilter &&
      !movie.title.toLowerCase().includes(searchFilter) &&
      !theatre.name.toLowerCase().includes(searchFilter) &&
      !(theatre.address ?? '').toLowerCase().includes(searchFilter)
    ) {
      continue;
    }

    enriched.push({
      ...s,
      movieTitle: movie.title,
      movieSlug: movie.slug,
      moviePosterUrl: movie.posterUrl,
      theatreName: theatre.name,
      theatreSlug: theatre.slug,
      theatreAddress: theatre.address,
      theatreCity: theatre.city,
      screenDisplay: s.screen ?? 'Not provided by source',
    });
  }

  const sortBy = (query.sort || 'earliest').toLowerCase();
  enriched.sort((a, b) => {
    if (sortBy === 'latest') {
      return `${b.showDate} ${b.showTime}`.localeCompare(`${a.showDate} ${a.showTime}`);
    }
    if (sortBy === 'price_asc') {
      return (a.price ?? 999999) - (b.price ?? 999999) || `${a.showDate} ${a.showTime}`.localeCompare(`${b.showDate} ${b.showTime}`);
    }
    if (sortBy === 'price_desc') {
      return (b.price ?? -1) - (a.price ?? -1) || `${a.showDate} ${a.showTime}`.localeCompare(`${b.showDate} ${b.showTime}`);
    }
    if (sortBy === 'movie') {
      return a.movieTitle.localeCompare(b.movieTitle) || `${a.showDate} ${a.showTime}`.localeCompare(`${b.showDate} ${b.showTime}`);
    }
    if (sortBy === 'theatre') {
      return a.theatreName.localeCompare(b.theatreName) || `${a.showDate} ${a.showTime}`.localeCompare(`${b.showDate} ${b.showTime}`);
    }
    return `${a.showDate} ${a.showTime}`.localeCompare(`${b.showDate} ${b.showTime}`);
  });

  const withScreenCount = enriched.filter((s) => s.screenInformationStatus === 'available').length;
  const languages = Array.from(new Set(enriched.map((s) => s.language))).sort();
  const formats = Array.from(new Set(enriched.map((s) => s.format))).sort();
  const dates = Array.from(new Set(enriched.map((s) => s.showDate))).sort();

  const { items, pagination } = paginate(enriched, query.page, query.limit);

  return {
    data: items,
    pagination,
    facets: {
      languages,
      formats,
      dates,
    },
    meta: {
      source: platformFilter === 'bms' ? 'BookMyShow' : platformFilter === 'district' ? 'District by Zomato' : 'BookMyShow + District by Zomato',
      sources: dataset.sources,
      lastUpdatedAt: freshness.lastUpdatedAt,
      dataFreshness: freshness,
      todayDate,
      tomorrowDate,
      timezone: dataset.timezone,
      screenInformationStatus: withScreenCount > 0 ? 'partial' : 'unavailable',
      withScreenCount,
      backendMode: dataset.backendMode,
    },
  };
}

export async function getKeralaMovies(query: {
  district?: string;
  language?: string;
  format?: string;
  platform?: string;
  q?: string;
  page?: number;
  limit?: number;
  includeExpired?: boolean;
}) {
  const dataset = await getKeralaDataset();
  const { todayDate, tomorrowDate, currentTimeHHMM } = getIstNow();
  const freshness = computeFreshness(dataset);
  const districtSlug = normalizeDistrictSlug(query.district);
  const langFilter = query.language?.trim().toLowerCase();
  const fmtFilter = query.format?.trim().toLowerCase();
  const platFilter = query.platform?.trim().toLowerCase();
  const qFilter = query.q?.trim().toLowerCase();
  const requiresMatchingShowtime = Boolean(
    (langFilter && langFilter !== 'all') ||
    (fmtFilter && fmtFilter !== 'all') ||
    (platFilter && platFilter !== 'all'),
  );

  const movieStats = new Map<
    number,
    {
      districts: Set<string>;
      theatres: Set<number>;
      showtimes: number;
      bmsShowtimes: number;
      districtShowtimes: number;
      formats: Set<string>;
      languages: Set<string>;
      minPrice: number | null;
      minShowDate: string | null;
      maxShowDate: string | null;
    }
  >();

  for (const s of dataset.showtimes) {
    if (!query.includeExpired && isExpiredTodayShowtime(s, todayDate, currentTimeHHMM)) continue;
    if (districtSlug && s.districtSlug !== districtSlug) continue;
    if (platFilter && platFilter !== 'all') {
      const norm = platFilter === 'bookmyshow' ? 'bms' : platFilter;
      if (s.platform !== norm) continue;
    }
    if (langFilter && langFilter !== 'all' && s.language.toLowerCase() !== langFilter) continue;
    if (fmtFilter && fmtFilter !== 'all' && s.format.toLowerCase() !== fmtFilter && s.formatRaw.toLowerCase() !== fmtFilter) continue;

    let st = movieStats.get(s.movieId);
    if (!st) {
      st = {
        districts: new Set(),
        theatres: new Set(),
        showtimes: 0,
        bmsShowtimes: 0,
        districtShowtimes: 0,
        formats: new Set(),
        languages: new Set(),
        minPrice: null,
        minShowDate: null,
        maxShowDate: null,
      };
      movieStats.set(s.movieId, st);
    }
    st.districts.add(s.districtSlug);
    st.theatres.add(s.theatreId);
    st.showtimes += 1;
    if (s.platform === 'bms') st.bmsShowtimes += 1;
    else st.districtShowtimes += 1;
    st.formats.add(s.format);
    st.languages.add(s.language);
    if (s.price != null && (st.minPrice === null || s.price < st.minPrice)) {
      st.minPrice = s.price;
    }
    if (!st.minShowDate || s.showDate < st.minShowDate) st.minShowDate = s.showDate;
    if (!st.maxShowDate || s.showDate > st.maxShowDate) st.maxShowDate = s.showDate;
  }

  const enriched = dataset.movies
    .filter((m) => {
      const st = movieStats.get(m.id);
      if (requiresMatchingShowtime && (!st || st.showtimes === 0)) return false;
      if (qFilter && !m.title.toLowerCase().includes(qFilter)) return false;
      return true;
    })
    .map((m) => {
      const st = movieStats.get(m.id) ?? {
        districts: new Set<string>(),
        theatres: new Set<number>(),
        showtimes: 0,
        bmsShowtimes: 0,
        districtShowtimes: 0,
        formats: new Set<string>(),
        languages: new Set<string>(),
        minPrice: null as number | null,
        minShowDate: null as string | null,
        maxShowDate: null as string | null,
      };
      const status = deriveMovieBookingStatus(m.releaseDate, st.minShowDate, st.showtimes, todayDate);
      return {
        ...m,
        status,
        minShowDate: st.minShowDate,
        maxShowDate: st.maxShowDate,
        languages: Array.from(new Set([...m.languages, ...st.languages])),
        formats: Array.from(st.formats).sort(),
        activeDistrictsCount: st.districts.size,
        activeTheatresCount: st.theatres.size,
        activeShowtimesCount: st.showtimes,
        bmsShowtimesCount: st.bmsShowtimes,
        districtShowtimesCount: st.districtShowtimes,
        minPrice: st.minPrice,
      };
    })
    .sort((a, b) => b.activeShowtimesCount - a.activeShowtimesCount || a.title.localeCompare(b.title));

  const { items, pagination } = paginate(enriched, query.page, query.limit);

  return {
    data: items,
    pagination,
    meta: {
      sources: dataset.sources,
      lastUpdatedAt: freshness.lastUpdatedAt,
      dataFreshness: freshness,
      todayDate,
      tomorrowDate,
      timezone: dataset.timezone,
      backendMode: dataset.backendMode,
    },
  };
}

export async function getKeralaMovieDetail(movieIdOrSlug: string, query: ShowtimeQuery) {
  const dataset = await getKeralaDataset();
  const key = movieIdOrSlug.trim().toLowerCase();
  const movie = dataset.movies.find(
    (m) => String(m.id) === key || m.slug.toLowerCase() === key || m.title.toLowerCase() === key,
  );
  if (!movie) return null;

  const showtimesResult = await getKeralaShowtimes({ ...query, movie: String(movie.id), limit: query.limit ?? 200 });
  const activeDistricts = Array.from(new Set(showtimesResult.data.map((s) => s.districtName))).sort();
  const activeTheatres = Array.from(new Set(showtimesResult.data.map((s) => s.theatreId))).length;
  const dates = showtimesResult.data.map((s) => s.showDate).sort();
  const status = deriveMovieBookingStatus(
    movie.releaseDate,
    dates[0] ?? null,
    showtimesResult.pagination.total,
    showtimesResult.meta.todayDate,
  );

  return {
    data: {
      ...movie,
      status,
      minShowDate: dates[0] ?? null,
      maxShowDate: dates[dates.length - 1] ?? null,
      activeDistricts,
      activeTheatresCount: activeTheatres,
      showtimes: showtimesResult.data,
    },
    pagination: showtimesResult.pagination,
    facets: showtimesResult.facets,
    meta: showtimesResult.meta,
  };
}

export async function getKeralaTheatres(query: {
  district?: string;
  city?: string;
  platform?: string;
  format?: string;
  q?: string;
  page?: number;
  limit?: number;
  includeExpired?: boolean;
}) {
  const dataset = await getKeralaDataset();
  const { todayDate, tomorrowDate, currentTimeHHMM } = getIstNow();
  const freshness = computeFreshness(dataset);
  const districtSlug = normalizeDistrictSlug(query.district);
  const cityFilter = query.city?.trim().toLowerCase();
  const platFilter = query.platform?.trim().toLowerCase();
  const fmtFilter = query.format?.trim().toLowerCase();
  const qFilter = query.q?.trim().toLowerCase();
  const requiresMatchingShowtime = Boolean(
    (platFilter && platFilter !== 'all') ||
    (fmtFilter && fmtFilter !== 'all'),
  );

  const theatreStats = new Map<
    number,
    { movies: Set<number>; showtimes: number; bmsShowtimes: number; districtShowtimes: number; formats: Set<string> }
  >();

  for (const s of dataset.showtimes) {
    if (!query.includeExpired && isExpiredTodayShowtime(s, todayDate, currentTimeHHMM)) continue;
    if (districtSlug && s.districtSlug !== districtSlug) continue;
    if (platFilter && platFilter !== 'all') {
      const norm = platFilter === 'bookmyshow' ? 'bms' : platFilter;
      if (s.platform !== norm) continue;
    }
    if (fmtFilter && fmtFilter !== 'all' && s.format.toLowerCase() !== fmtFilter && s.formatRaw.toLowerCase() !== fmtFilter) continue;

    let st = theatreStats.get(s.theatreId);
    if (!st) {
      st = { movies: new Set(), showtimes: 0, bmsShowtimes: 0, districtShowtimes: 0, formats: new Set() };
      theatreStats.set(s.theatreId, st);
    }
    st.movies.add(s.movieId);
    st.showtimes += 1;
    if (s.platform === 'bms') st.bmsShowtimes += 1;
    else st.districtShowtimes += 1;
    st.formats.add(s.format);
  }

  const enriched = dataset.theatres
    .filter((t) => {
      if (districtSlug && t.districtSlug !== districtSlug) return false;
      if (cityFilter && !t.city.toLowerCase().includes(cityFilter) && !t.districtName.toLowerCase().includes(cityFilter)) return false;
      if (qFilter && !t.name.toLowerCase().includes(qFilter) && !(t.address ?? '').toLowerCase().includes(qFilter)) return false;
      const st = theatreStats.get(t.id);
      return !requiresMatchingShowtime || Boolean(st && st.showtimes > 0);
    })
    .map((t) => {
      const st = theatreStats.get(t.id) ?? {
        movies: new Set<number>(),
        showtimes: 0,
        bmsShowtimes: 0,
        districtShowtimes: 0,
        formats: new Set<string>(),
      };
      return {
        ...t,
        formats: Array.from(new Set([...t.formats, ...st.formats])).sort(),
        activeMoviesCount: st.movies.size,
        activeShowtimesCount: st.showtimes,
        bmsShowtimesCount: st.bmsShowtimes,
        districtShowtimesCount: st.districtShowtimes,
      };
    })
    .sort((a, b) => b.activeShowtimesCount - a.activeShowtimesCount || a.name.localeCompare(b.name));

  const { items, pagination } = paginate(enriched, query.page, query.limit);

  return {
    data: items,
    pagination,
    meta: {
      sources: dataset.sources,
      lastUpdatedAt: freshness.lastUpdatedAt,
      dataFreshness: freshness,
      todayDate,
      tomorrowDate,
      timezone: dataset.timezone,
      backendMode: dataset.backendMode,
    },
  };
}

export async function getKeralaTheatreDetail(theatreIdOrSlug: string, query: ShowtimeQuery) {
  const dataset = await getKeralaDataset();
  const key = theatreIdOrSlug.trim().toLowerCase();
  const theatre = dataset.theatres.find(
    (t) => String(t.id) === key || t.slug.toLowerCase() === key || t.name.toLowerCase() === key,
  );
  if (!theatre) return null;

  const showtimesResult = await getKeralaShowtimes({ ...query, theatre: String(theatre.id), limit: query.limit ?? 200 });
  const activeMovies = Array.from(new Set(showtimesResult.data.map((s) => s.movieId))).length;

  return {
    data: {
      ...theatre,
      activeMoviesCount: activeMovies,
      showtimes: showtimesResult.data,
    },
    pagination: showtimesResult.pagination,
    facets: showtimesResult.facets,
    meta: showtimesResult.meta,
  };
}

export async function getKeralaDistrictDetail(districtParam: string, query: ShowtimeQuery) {
  const dataset = await getKeralaDataset();
  const slug = normalizeDistrictSlug(districtParam);
  const district = dataset.districts.find((d) => d.slug === slug || d.name.toLowerCase() === districtParam.trim().toLowerCase());
  if (!district) return null;

  const [moviesRes, theatresRes, showtimesRes] = await Promise.all([
    getKeralaMovies({ ...query, district: district.slug, limit: 100 }),
    getKeralaTheatres({ ...query, district: district.slug, limit: 100 }),
    getKeralaShowtimes({ ...query, district: district.slug, limit: query.limit ?? 100 }),
  ]);

  return {
    data: {
      district,
      movies: moviesRes.data,
      theatres: theatresRes.data,
      showtimes: showtimesRes.data,
    },
    pagination: showtimesRes.pagination,
    facets: showtimesRes.facets,
    meta: showtimesRes.meta,
  };
}
